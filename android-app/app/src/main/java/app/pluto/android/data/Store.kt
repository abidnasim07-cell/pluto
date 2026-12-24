package app.pluto.android.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.File
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Where the person stands: signed out, turned away as an admin, or in. */
sealed interface Gate {
    data object SignedOut : Gate
    data object AdminBlocked : Gate
    /** Signed in, first download still running (or failed: see [AppState.error]). */
    data object Loading : Gate
    data class In(val data: Snapshot) : Gate
}

data class AppState(
    val gate: Gate,
    val email: String? = null,
    val syncing: Boolean = false,
    val error: String? = null,
)

/** One expense as typed, ready to save. */
data class ExpenseInput(
    val itemId: String,
    val claimId: String?,
    val amount: Paise,
    val date: LocalDate,
    val categoryId: String?,
    val description: String,
    val source: String?,
    val receiptPath: String?,
)

/** Everything the screens read and do. Holds the data in memory, on disk, and in step with the server. */
class Store(
    private val api: Api,
    private val cacheFile: File,
    private val receiptDir: File,
    private val scope: CoroutineScope,
) {
    private val _state = MutableStateFlow(initial())
    val state: StateFlow<AppState> = _state.asStateFlow()
    private val syncLock = Mutex()
    private val draftLock = Mutex()
    private val diskLock = Mutex()

    private fun initial(): AppState {
        val s = api.session ?: return AppState(Gate.SignedOut)
        val cached = runCatching { AppJson.decodeFromString(Snapshot.serializer(), cacheFile.readText()) }.getOrNull()
            ?.takeIf { it.userId == s.user.id }
        return AppState(if (cached != null) Gate.In(cached) else Gate.Loading, s.user.email)
    }

    val data: Snapshot? get() = (_state.value.gate as? Gate.In)?.data

    // ---- Signing in and out ----

    /** Signs in, but only lets a user account through. Admin accounts are signed straight out again. */
    suspend fun signIn(login: String, password: String): Result<Unit> = attempt {
        val s = try {
            api.signIn(login, password)
        } catch (e: ApiException) {
            val m = e.message.orEmpty().lowercase()
            throw when {
                "banned" in m || "deactivated" in m -> ApiException(400, null, "This account is deactivated. Ask your admin.")
                "invalid login" in m || "invalid credentials" in m ->
                    ApiException(400, null, "That password doesn't match this login ID.")
                e.status == 429 || "rate limit" in m -> ApiException(429, null, "Too many attempts. Wait a minute and try again.")
                else -> e
            }
        }
        val roles = try {
            api.rolesOf(s)
        } catch (e: Exception) {
            api.signOut(s)
            throw e
        }
        if (!mayUseApp(roles)) {
            api.signOut(s)
            _state.value = AppState(Gate.AdminBlocked)
            return@attempt
        }
        api.adopt(s)
        _state.value = AppState(Gate.Loading, s.user.email)
        scope.launch { sync() }
    }

    fun showAdminBlock() { _state.value = AppState(Gate.AdminBlocked) }
    fun backToSignIn() { _state.value = AppState(Gate.SignedOut) }

    suspend fun signOut() {
        val s = api.session
        leave(Gate.SignedOut)
        api.signOut(s)
    }

    private suspend fun leave(to: Gate, message: String? = null) {
        _state.value = AppState(to, error = message)
        diskLock.withLock {
            withContext(Dispatchers.IO) {
                cacheFile.delete()
                receiptDir.deleteRecursively()
            }
        }
    }

    suspend fun changePassword(current: String, next: String): Result<Unit> = attempt { api.changePassword(current, next) }

    // ---- Syncing ----

    /** Brings everything up to date. Safe to call often: calls wait their turn. */
    suspend fun sync(): Result<Unit> = syncLock.withLock {
        val user = api.session?.user ?: return@withLock Result.failure(SignedOutException())
        _state.update { it.copy(syncing = true, error = null) }
        val r = attempt { download(user.id) }
        // Signed out (or someone else signed in) while this was running: drop the result.
        if (api.session?.user?.id != user.id) {
            if (r.exceptionOrNull() is SignedOutException) leave(Gate.SignedOut, r.exceptionOrNull()?.message)
            return@withLock Result.failure(SignedOutException())
        }
        r.fold(
            onSuccess = { fresh ->
                if (fresh == null) {
                    api.signOut()
                    leave(Gate.AdminBlocked)
                } else {
                    val old = data
                    val news = if (old == null) emptyList() else (old.news + newsBetween(old, fresh)).distinctBy { it.id }
                    publish(fresh.copy(news = news))
                }
                Result.success(Unit)
            },
            onFailure = { e ->
                _state.update { it.copy(syncing = false, error = friendly(e)) }
                Result.failure(e)
            },
        )
    }

    /** Null when the account turns out not to be a plain user (an admin since the last visit). */
    private suspend fun download(uid: String): Snapshot? = coroutineScope {
        val roles = async { api.all(RoleRow.serializer(), "user_roles?select=role&user_id=eq.$uid&order=id") }
        val profile = async { api.all(Profile.serializer(), "profiles?select=$PROFILE&id=eq.$uid&order=id") }
        val claims = async { api.all(Claim.serializer(), "claims?select=*&user_id=eq.$uid&order=created_at.desc,id") }
        val items = async { api.all(ClaimItem.serializer(), "claim_items?select=*,expense_categories(name)&order=expense_date.desc,id") }
        val payments = async { api.all(Payment.serializer(), "employee_payments?select=*&employee_id=eq.$uid&reversed_at=is.null&order=created_at.desc,id") }
        val adjustments = async { api.all(Adjustment.serializer(), "user_adjustments?select=$ADJUSTMENT&reversed_at=is.null&order=created_at.desc,id") }
        val categories = async { api.all(Category.serializer(), "expense_categories?select=*&deleted_at=is.null&is_active=is.true&order=name,id") }
        if (!mayUseApp(roles.await().map { it.role })) {
            coroutineContext[kotlinx.coroutines.Job]?.children?.forEach { it.cancel() }
            return@coroutineScope null
        }
        val p = profile.await().firstOrNull()
        if (p?.orgId == null) throw ApiException(404, null, "This account isn't linked to an organisation yet. Ask your admin.")
        Snapshot(
            uid, p, claims.await(), items.await(), payments.await(), adjustments.await(), categories.await(),
            syncedAt = System.currentTimeMillis(),
        )
    }

    private suspend fun publish(s: Snapshot) {
        _state.update { it.copy(gate = Gate.In(s), syncing = false, error = null) }
        diskLock.withLock {
            withContext(Dispatchers.IO) {
                // Written beside the old copy, then swapped in, so a crash can't leave half a file.
                if (api.session?.user?.id != s.userId) return@withContext
                val tmp = File(cacheFile.path + ".tmp")
                tmp.writeText(AppJson.encodeToString(Snapshot.serializer(), s))
                tmp.renameTo(cacheFile)
            }
        }
    }

    suspend fun newsSeen() = syncLock.withLock { data?.let { publish(it.copy(news = emptyList())) } ?: Unit }

    // ---- Claims ----

    suspend fun history(claimId: String): Result<Pair<List<ClaimEvent>, List<ClaimRevision>>> = attempt {
        coroutineScope {
            val ev = async {
                api.all(ClaimEvent.serializer(), "claim_events?select=*,profiles!claim_events_actor_id_fkey(full_name,email)&claim_id=eq.$claimId&order=created_at.desc,id")
            }
            val rv = async { api.all(ClaimRevision.serializer(), "claim_revisions?select=*&claim_id=eq.$claimId&order=created_at.desc,id") }
            ev.await() to rv.await()
        }
    }

    /**
     * Sends a draft for approval. The server splits it into one claim per expense. If the answer
     * gets lost on the way, the claim is looked up again before calling it a failure.
     */
    suspend fun submit(claimId: String): Result<Unit> = act("submit_claim", claimId) { it != ClaimStatus.Draft }

    /** Takes a waiting or sent-back claim back to draft. */
    suspend fun reopen(claimId: String): Result<Unit> = act("reopen_claim", claimId) { it == ClaimStatus.Draft }

    private suspend fun act(fn: String, claimId: String, done: (ClaimStatus) -> Boolean): Result<Unit> {
        val r = attempt { api.rpc(fn, buildJsonObject { put("p_claim_id", claimId) }) }
        val synced = sync()
        if (r.isSuccess) return r
        val landed = synced.isSuccess && data?.claims?.find { it.id == claimId }?.let { done(it.status) } == true
        return if (landed) Result.success(Unit) else r
    }

    suspend fun deleteClaim(claimId: String): Result<Unit> = attempt {
        val paths = data?.items.orEmpty().filter { it.claimId == claimId }.mapNotNull { it.receiptPath }.filter { it.startsWith("cld:") }
        if (paths.isNotEmpty()) attempt { api.deleteReceipts(claimId, paths) }
        api.delete("claims", claimId)
    }.also { sync() }

    // ---- Expenses ----

    /** The open draft every new expense goes into; one is created when there is none. */
    suspend fun ensureDraft(): String = draftLock.withLock {
        val uid = api.session?.user?.id ?: throw SignedOutException()
        api.all(Claim.serializer(), "claims?select=*&user_id=eq.$uid&status=eq.draft&order=created_at.desc,id").firstOrNull()?.id ?: run {
            val month = orgToday().format(DateTimeFormatter.ofPattern("MMM yyyy", Locale.ENGLISH))
            val row = api.insert("claims", buildJsonObject { put("title", "Expenses – $month") }, returnRow = true)!!
            row.jsonArray.first().jsonObject.getValue("id").jsonPrimitive.content
        }
    }

    suspend fun addExpense(e: ExpenseInput): Result<String> = attempt {
        val claimId = e.claimId ?: ensureDraft()
        try {
            api.insert("claim_items", e.row(claimId))
        } catch (x: ApiException) {
            // Already saved by an earlier try whose answer got lost.
            if (x.code != "23505") throw x
        }
        claimId
    }.also { if (it.isSuccess) sync() }

    suspend fun updateExpense(e: ExpenseInput, previousReceipt: String?): Result<String> = attempt {
        val claimId = requireNotNull(e.claimId)
        if (api.update("claim_items", e.itemId, e.row(claimId)) == 0)
            throw ApiException(409, null, "This claim has already been sent, so it can't be changed.")
        if (previousReceipt != null && previousReceipt != e.receiptPath)
            attempt { api.deleteReceipts(claimId, listOf(previousReceipt)) }
        claimId
    }.also { if (it.isSuccess) sync() }

    suspend fun deleteExpense(item: ClaimItem): Result<Unit> = attempt {
        item.receiptPath?.takeIf { it.startsWith("cld:") }?.let { p -> attempt { api.deleteReceipts(item.claimId, listOf(p)) } }
        api.delete("claim_items", item.id)
    }.also { if (it.isSuccess) sync() }

    private fun ExpenseInput.row(claimId: String) = buildJsonObject {
        put("id", itemId)
        put("claim_id", claimId)
        put("expense_date", date.toString())
        put("category_id", categoryId?.let(::JsonPrimitive) ?: JsonNull)
        put("description", description)
        put("source", source?.let(::JsonPrimitive) ?: JsonNull)
        put("amount", rupees(amount))
        put("receipt_path", receiptPath?.let(::JsonPrimitive) ?: JsonNull)
    }

    // ---- Receipts ----

    /** Mobile networks drop, so an upload gets three goes. */
    suspend fun uploadReceipt(claimId: String, itemId: String, file: File, mime: String, onProgress: (Float) -> Unit): String {
        var last: Exception? = null
        repeat(3) { n ->
            attempt { api.uploadReceipt(claimId, itemId, file, mime, onProgress) }
                .onSuccess { return it }
                .onFailure { last = it as Exception; if (it is SignedOutException) throw it }
            kotlinx.coroutines.delay((n + 1) * 1200L)
        }
        throw last!!
    }

    fun dropReceipt(claimId: String, path: String) {
        scope.launch { attempt { api.deleteReceipts(claimId, listOf(path)) } }
    }

    /** A receipt's file, downloaded once and kept until sign-out. */
    suspend fun receiptFile(item: ClaimItem): Result<File> = attempt {
        val path = requireNotNull(item.receiptPath)
        withContext(Dispatchers.IO) {
            receiptDir.mkdirs()
            val f = File(receiptDir, Integer.toHexString(path.hashCode()) + "-" + path.takeLast(24).replace(Regex("[^A-Za-z0-9.]"), "_"))
            if (!f.exists()) api.fetchReceipt(item.claimId, path, f)
            f
        }
    }

    private companion object {
        const val PROFILE = "id,org_id,full_name,organizations(name,org_code,receipt_threshold,auto_approve_limit,allow_future_dates,required_fields)"
        const val ADJUSTMENT = "id,adjustment_number,from_user,to_user,amount,adjusted_on,note,created_at," +
            "from_p:profiles!user_adjustments_from_user_fkey(full_name,email),to_p:profiles!user_adjustments_to_user_fkey(full_name,email)"
    }
}
