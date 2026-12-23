package app.pluto.android

import android.app.Application
import app.pluto.android.data.Api
import app.pluto.android.data.EncryptedSessionStore
import app.pluto.android.data.Prefs
import app.pluto.android.data.SessionStore
import app.pluto.android.data.Store
import app.pluto.android.fx.Sfx
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import java.io.File

open class PlutoApp : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val prefs by lazy { Prefs(this) }
    val sfx by lazy { Sfx(this, prefs) }
    val store by lazy {
        Store(Api(serverUrl(), BuildConfig.SUPABASE_KEY, uploadUrl(), sessionStore()), File(filesDir, "snapshot.json"), File(cacheDir, "receipts"), scope)
    }

    // Swapped out by tests.
    protected open fun serverUrl(): String = BuildConfig.SUPABASE_URL
    protected open fun uploadUrl(): String = BuildConfig.UPLOAD_URL
    protected open fun sessionStore(): SessionStore = EncryptedSessionStore(this)
}
