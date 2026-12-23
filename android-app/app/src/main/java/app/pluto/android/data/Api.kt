package app.pluto.android.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.Buffer
import okio.BufferedSink
import okio.ForwardingSink
import okio.buffer
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

@Serializable
data class Session(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String,
    /** Seconds since 1970. */
    @SerialName("expires_at") val expiresAt: Long = 0,
    @SerialName("expires_in") val expiresIn: Long = 3600,
    val user: AuthUser,
)

@Serializable
data class AuthUser(val id: String, val email: String? = null)

/** Where the sign-in is kept between launches. */
interface SessionStore {
    fun load(): Session?
    fun save(session: Session?)
}

class ApiException(val status: Int, val code: String?, message: String) : IOException(message)

/** The sign-in is gone for good (signed out elsewhere, account deactivated): sign in again. */
class SignedOutException : IOException("Your sign-in has ended. Please sign in again.")

/** Words a person can act on. */
fun friendly(e: Throwable): String = when (e) {
    is SignedOutException -> e.message!!
    is ApiException -> when {
        "expense_date_check" in e.message.orEmpty() || "in the future" in e.message.orEmpty() ->
            "The expense date can't be in the future."
        "violates check constraint" in e.message.orEmpty() -> "Some details aren't allowed. Check the date and amount."
        "violates" in e.message.orEmpty() -> "Something this needs has changed. Pull down to refresh and try again."
        e.status >= 500 -> "Pluto's server had a hiccup. Try again in a moment."
        else -> e.message.orEmpty().ifBlank { "Something went wrong. Try again." }
    }
    is IOException -> "No connection. Check your internet and try again."
    else -> e.message ?: "Something went wrong. Try again."
}

/** A small, direct client for the parts of Supabase the app uses. */
class Api(
    private val baseUrl: String,
    private val key: String,
    private val uploadUrl: String,
    private val store: SessionStore,
    private val now: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    @Volatile
    var session: Session? = store.load()
        private set
    private val refreshing = Mutex()

    private fun keep(s: Session?) {
        val stamped = s?.let { if (it.expiresAt == 0L) it.copy(expiresAt = now() + it.expiresIn) else it }
        store.save(stamped)
        session = stamped
    }

    // ---- Sign in ----

    /** Signs in without keeping the session: the caller checks the role first, then calls [adopt]. */
    suspend fun signIn(login: String, password: String): Session {
        val email = if (login.contains('.') && login.substringAfter('@').contains('.')) login.trim()
        // An unknown ID still goes through sign-in, so the answer never reveals which IDs exist.
        else resolveLogin(login) ?: "unknown@pluto-login.app"
        return passwordGrant(email, password)
    }

    private suspend fun resolveLogin(login: String): String? {
        val r = send(request("/rest/v1/rpc/resolve_login", key).post(json { put("p_login", login.trim()) }).build())
        return (AppJson.parseToJsonElement(r) as? JsonPrimitive)?.contentOrNull
    }

    private suspend fun passwordGrant(email: String, password: String): Session {
        val r = send(
            request("/auth/v1/token?grant_type=password", key)
                .post(json { put("email", email); put("password", password) }).build(),
        )
        return AppJson.decodeFromString(Session.serializer(), r)
    }

    fun adopt(s: Session) = keep(s)

    suspend fun rolesOf(s: Session): List<String> {
        val r = send(request("/rest/v1/user_roles?select=role&user_id=eq.${s.user.id}", s.accessToken).get().build())
        return AppJson.decodeFromString(ListSerializer(RoleRow.serializer()), r).map { it.role }
    }

    suspend fun signOut(s: Session? = session) {
        if (s == null || s.accessToken == session?.accessToken) keep(null)
        if (s != null) runCatching {
            send(request("/auth/v1/logout?scope=local", s.accessToken).post(json {}).build())
        }
    }

    suspend fun changePassword(current: String, next: String) {
        val email = session?.user?.email ?: throw SignedOutException()
        try {
            keep(passwordGrant(email, current))
        } catch (e: ApiException) {
            throw if ("invalid login" in e.message.orEmpty().lowercase()) ApiException(400, null, "Your current password is wrong.") else e
        }
        authed { t -> request("/auth/v1/user", t).put(json { put("password", next) }) }
    }

    /** A token that is good for the next minute, renewing it when needed. */
    private suspend fun token(rejected: String? = null): String {
        val s = session ?: throw SignedOutException()
        if (s.accessToken != rejected && s.expiresAt > now() + 60) return s.accessToken
        return refreshing.withLock {
            // Another call may have renewed it while this one waited.
            val cur = session ?: throw SignedOutException()
            if (cur.accessToken != rejected && cur.expiresAt > now() + 60) return@withLock cur.accessToken
            try {
                val r = send(
                    request("/auth/v1/token?grant_type=refresh_token", key)
                        .post(json { put("refresh_token", cur.refreshToken) }).build(),
                )
                val renewed = AppJson.decodeFromString(Session.serializer(), r)
                if (session?.refreshToken != cur.refreshToken) throw SignedOutException()
                keep(renewed)
                renewed.accessToken
            } catch (e: ApiException) {
                // 400/401/403: this sign-in can't be renewed. Anything else is a passing problem.
                if (e.status in listOf(400, 401, 403)) {
                    keep(null)
                    throw SignedOutException()
                }
                throw e
            }
        }
    }

    private suspend fun authed(build: (String) -> Request.Builder): String {
        val t = token()
        return try {
            send(build(t).build())
        } catch (e: ApiException) {
            if (e.status != 401) throw e
            send(build(token(rejected = t)).build())
        }
    }

    // ---- Tables ----

    /** Every row of a query, a page at a time. The query needs a stable order. */
    suspend fun <T> all(serializer: KSerializer<T>, pathAndQuery: String): List<T> {
        val out = ArrayList<T>()
        while (true) {
            val r = authed { request("/rest/v1/$pathAndQuery&limit=$PAGE&offset=${out.size}", it).get() }
            val page = AppJson.decodeFromString(ListSerializer(serializer), r)
            out += page
            if (page.size < PAGE) return out
        }
    }

    suspend fun insert(table: String, row: JsonObject, returnRow: Boolean = false): JsonElement? {
        val r = authed {
            request("/rest/v1/$table", it).header("Prefer", if (returnRow) "return=representation" else "return=minimal")
                .post(row.toString().toRequestBody(JSON))
        }
        return if (returnRow) AppJson.parseToJsonElement(r) else null
    }

    suspend fun update(table: String, id: String, row: JsonObject): Int =
        (AppJson.parseToJsonElement(
            authed {
                request("/rest/v1/$table?id=eq.$id&select=id", it).header("Prefer", "return=representation")
                    .patch(row.toString().toRequestBody(JSON))
            },
        ) as kotlinx.serialization.json.JsonArray).size

    suspend fun delete(table: String, id: String) {
        authed { request("/rest/v1/$table?id=eq.$id", it).delete() }
    }

    suspend fun rpc(name: String, args: JsonObject) {
        authed { request("/rest/v1/rpc/$name", it).post(args.toString().toRequestBody(JSON)) }
    }

    // ---- Receipts (Cloudinary, signed by the receipt-media function) ----

    private suspend fun media(body: JsonObject): JsonObject {
        val r = authed { request("/functions/v1/receipt-media", it).post(body.toString().toRequestBody(JSON)) }
        return AppJson.parseToJsonElement(r).jsonObject
    }

    /** Uploads a receipt and returns the path to store on the expense. */
    suspend fun uploadReceipt(claimId: String, itemId: String, file: File, mime: String, onProgress: (Float) -> Unit): String {
        val sig = media(buildJsonObject { put("action", "sign-upload"); put("claimId", claimId); put("itemId", itemId) })
        fun s(k: String) = sig.getValue(k).jsonPrimitive.content
        val body = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("api_key", s("apiKey"))
            .addFormDataPart("timestamp", s("timestamp"))
            .addFormDataPart("signature", s("signature"))
            .addFormDataPart("public_id", s("public_id"))
            .addFormDataPart("type", s("type"))
            .addFormDataPart("overwrite", s("overwrite"))
            .addFormDataPart("file", file.name, file.asRequestBody(mime.toMediaType()))
            .build()
        val r = send(
            Request.Builder().url("$uploadUrl/v1_1/${s("cloud")}/auto/upload").post(CountingBody(body, onProgress)).build(),
        )
        val j = AppJson.parseToJsonElement(r).jsonObject
        val type = j.getValue("resource_type").jsonPrimitive.content
        val publicId = j.getValue("public_id").jsonPrimitive.content
        val format = j["format"]?.jsonPrimitive?.contentOrNull ?: if (mime == "application/pdf") "pdf" else "jpg"
        return "cld:$type:$publicId.$format"
    }

    suspend fun deleteReceipts(claimId: String, paths: List<String>) {
        media(buildJsonObject {
            put("action", "delete"); put("claimId", claimId)
            putJsonArray("paths") { paths.forEach { add(JsonPrimitive(it)) } }
        })
    }

    /** Downloads a receipt into [into]. */
    suspend fun fetchReceipt(claimId: String, path: String, into: File) {
        val req = when {
            // PDFs can't be linked to directly, so their bytes come through the function.
            path.startsWith("cld:") && path.endsWith(".pdf", ignoreCase = true) -> {
                val body = buildJsonObject { put("action", "file"); put("claimId", claimId); put("path", path) }
                request("/functions/v1/receipt-media", token()).post(body.toString().toRequestBody(JSON)).build()
            }
            path.startsWith("cld:") -> {
                val j = media(buildJsonObject { put("action", "sign-url"); put("claimId", claimId); put("path", path) })
                Request.Builder().url(j.getValue("url").jsonPrimitive.content).build()
            }
            // Receipts from before Cloudinary live in Supabase storage.
            else -> request("/storage/v1/object/authenticated/receipts/$path", token()).get().build()
        }
        call(req) { res ->
            val tmp = File(into.path + ".part")
            tmp.outputStream().use { out -> res.body.byteStream().copyTo(out) }
            if (!tmp.renameTo(into)) throw IOException("Could not save the receipt")
        }
    }

    // ---- Plumbing ----

    private fun request(path: String, bearer: String) = Request.Builder()
        .url((baseUrl + path).toHttpUrl())
        .header("apikey", key)
        .header("Authorization", "Bearer $bearer")

    private fun json(build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit): RequestBody =
        buildJsonObject(build).toString().toRequestBody(JSON)

    private suspend fun send(req: Request): String = call(req) { it.body.string() }

    private suspend fun <T> call(req: Request, read: (Response) -> T): T = withContext(Dispatchers.IO) {
        val res = suspendCancellableCoroutine { cont ->
            val c = http.newCall(req)
            cont.invokeOnCancellation { c.cancel() }
            c.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = cont.resumeWithException(e)
                override fun onResponse(call: Call, response: Response) =
                    cont.resume(response) { _, r, _ -> r.close() }
            })
        }
        res.use {
            if (!it.isSuccessful) throw error(it.code, runCatching { it.body.string() }.getOrDefault(""))
            read(it)
        }
    }

    /** Each Supabase service words its errors differently. */
    private fun error(status: Int, body: String): ApiException {
        val j = runCatching { AppJson.parseToJsonElement(body).jsonObject }.getOrNull()
        fun s(k: String) = (j?.get(k) as? JsonPrimitive)?.contentOrNull
        val nested = (j?.get("error") as? JsonObject)?.get("message")?.jsonPrimitive?.contentOrNull
        val msg = s("message") ?: s("msg") ?: s("error_description") ?: nested ?: s("error") ?: "Something went wrong ($status)"
        return ApiException(status, s("code") ?: s("error_code"), msg)
    }

    private companion object {
        const val PAGE = 1000
        val JSON = "application/json".toMediaType()
    }
}

private class CountingBody(private val inner: RequestBody, private val onProgress: (Float) -> Unit) : RequestBody() {
    override fun contentType(): MediaType? = inner.contentType()
    override fun contentLength() = inner.contentLength()
    override fun writeTo(sink: BufferedSink) {
        val total = contentLength().coerceAtLeast(1)
        var sent = 0L
        val counting = object : ForwardingSink(sink) {
            override fun write(source: Buffer, byteCount: Long) {
                super.write(source, byteCount)
                sent += byteCount
                // Held just short of full until the server confirms, so full always means finished.
                onProgress((sent.toFloat() / total).coerceAtMost(0.98f))
            }
        }.buffer()
        inner.writeTo(counting)
        counting.flush()
    }
}

/** runCatching that lets coroutine cancellation through. */
suspend inline fun <T> attempt(block: () -> T): Result<T> = try {
    Result.success(block())
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    Result.failure(e)
}
