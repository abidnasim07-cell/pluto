package app.pluto.android.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import androidx.exifinterface.media.ExifInterface
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.io.IOException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.math.max
import kotlin.math.min

/** Keeps the sign-in encrypted with a key that never leaves the phone's secure storage. */
class EncryptedSessionStore(context: Context) : SessionStore {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build(),
            )
            generateKey()
        }
    }

    override fun load(): Session? = runCatching {
        val raw = Base64.decode(prefs.getString("s", null) ?: return null, Base64.NO_WRAP)
        val c = Cipher.getInstance(ALGO).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12)) }
        AppJson.decodeFromString(Session.serializer(), c.doFinal(raw, 12, raw.size - 12).decodeToString())
    }.getOrNull() // unreadable (restored to another phone, key wiped): sign in again

    override fun save(session: Session?) {
        if (session == null) return prefs.edit(commit = true) { clear() }
        // If the phone's key store is broken the sign-in simply lasts until the app closes.
        runCatching {
            val c = Cipher.getInstance(ALGO).apply { init(Cipher.ENCRYPT_MODE, key()) }
            val out = c.iv + c.doFinal(AppJson.encodeToString(Session.serializer(), session).encodeToByteArray())
            prefs.edit(commit = true) { putString("s", Base64.encodeToString(out, Base64.NO_WRAP)) }
        }
    }

    private companion object {
        const val ALIAS = "pluto-session"
        const val ALGO = "AES/GCM/NoPadding"
    }
}

/** The person's own choices, kept on this phone. */
class Prefs(context: Context) {
    private val p = context.getSharedPreferences("prefs", Context.MODE_PRIVATE)

    inner class Flag(private val name: String, default: Boolean) {
        private val f = MutableStateFlow(p.getBoolean(name, default))
        val flow: StateFlow<Boolean> = f
        val value get() = f.value
        fun set(v: Boolean) { f.value = v; p.edit { putBoolean(name, v) } }
    }

    val sound = Flag("sound", true)
    val haptics = Flag("haptics", true)
    val lock = Flag("lock", false)

    enum class Look { Auto, Light, Dark }
    private val lookFlow = MutableStateFlow(Look.entries.getOrElse(p.getInt("look", 0)) { Look.Auto })
    val look: StateFlow<Look> = lookFlow
    fun setLook(l: Look) { lookFlow.value = l; p.edit { putInt("look", l.ordinal) } }

    var lastLogin: String
        get() = p.getString("login", "").orEmpty()
        set(v) = p.edit { putString("login", v) }

    /** Categories used lately, newest first, so the usual one is a tap away. */
    var recentCategories: List<String>
        get() = p.getString("cats", "").orEmpty().split(',').filter { it.isNotEmpty() }
        set(v) = p.edit { putString("cats", v.take(6).joinToString(",")) }

    /** The expense being typed, so nothing is lost if the phone closes the app. */
    var pending: PendingExpense?
        get() = runCatching { AppJson.decodeFromString(PendingExpense.serializer(), p.getString("pending", null)!!) }
            .getOrNull()?.takeIf { System.currentTimeMillis() - it.savedAt < 24 * 3_600_000L }
        set(v) = p.edit(commit = true) {
            if (v == null) remove("pending") else putString("pending", AppJson.encodeToString(PendingExpense.serializer(), v))
        }

    fun forgetPerson() = p.edit { remove("cats"); remove("pending"); remove("lock") }.also { lock.set(false) }
}

@Serializable
data class PendingExpense(
    val userId: String,
    val itemId: String,
    val amount: String = "",
    val categoryId: String? = null,
    val note: String = "",
    val source: String = "",
    val date: String,
    val file: String? = null,
    val mime: String? = null,
    val claimId: String? = null,
    val receiptPath: String? = null,
    val savedAt: Long,
)

data class ReceiptFile(val file: File, val mime: String)

private const val MAX_BYTES = 10L * 1024 * 1024
private const val MAX_EDGE = 2000

/** Gets a photo or PDF ready to upload: photos come out upright, at most 2000px, as JPEG. */
suspend fun prepareReceipt(context: Context, uri: Uri): ReceiptFile = withContext(Dispatchers.IO) {
    val cr = context.contentResolver
    val name = runCatching {
        cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    }.getOrNull() ?: uri.lastPathSegment.orEmpty()
    val type = cr.getType(uri).orEmpty()
    val dir = File(context.filesDir, "pending").apply { mkdirs() }
    val out = File(dir, "receipt-${System.currentTimeMillis()}")

    if (type == "application/pdf" || name.endsWith(".pdf", ignoreCase = true)) {
        val f = File(out.path + ".pdf")
        (cr.openInputStream(uri) ?: throw IOException("Could not open that file.")).use { i -> f.outputStream().use { i.copyTo(it) } }
        if (f.length() > MAX_BYTES) { f.delete(); throw ApiException(0, null, "Receipts must be 10 MB or smaller.") }
        return@withContext ReceiptFile(f, "application/pdf")
    }

    val bitmap = try {
        decode(context, uri)
    } catch (e: Exception) {
        throw ApiException(0, null, "That file can't be read. Choose a photo or a PDF.")
    }
    val f = File(out.path + ".jpg")
    f.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 82, it) }
    bitmap.recycle()
    ReceiptFile(f, "image/jpeg")
}

/** Decodes at a reduced size, so a 50 megapixel photo never sits in memory in full. */
private fun decode(context: Context, uri: Uri): Bitmap {
    if (Build.VERSION.SDK_INT >= 28) {
        return ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { d, info, _ ->
            val s = min(1f, MAX_EDGE.toFloat() / max(info.size.width, info.size.height))
            d.setTargetSize(max(1, (info.size.width * s).toInt()), max(1, (info.size.height * s).toInt()))
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
    }
    val cr = context.contentResolver
    val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    cr.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, b) }
    val o = BitmapFactory.Options().apply {
        inSampleSize = 1
        while (max(b.outWidth, b.outHeight) / (inSampleSize * 2) >= MAX_EDGE) inSampleSize *= 2
    }
    val raw = cr.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, o) } ?: throw IOException("unreadable")
    val turn = cr.openInputStream(uri)!!.use { ExifInterface(it).rotationDegrees }
    val s = min(1f, MAX_EDGE.toFloat() / max(raw.width, raw.height))
    if (turn == 0 && s == 1f) return raw
    val m = Matrix().apply { postScale(s, s); postRotate(turn.toFloat()) }
    return Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, m, true)
}
