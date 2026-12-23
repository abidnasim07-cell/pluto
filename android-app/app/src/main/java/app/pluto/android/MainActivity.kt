package app.pluto.android

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.runtime.mutableStateOf
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.lifecycleScope
import app.pluto.android.data.Gate
import app.pluto.android.ui.AddModel
import app.pluto.android.ui.Root
import kotlinx.coroutines.launch

class MainActivity : FragmentActivity() {
    private val app get() = application as PlutoApp
    private val add: AddModel by viewModels()

    /** What the app was opened to do: a shortcut ("snap", "add"). Cleared once done. */
    private val request = mutableStateOf<String?>(null)
    private val locked = mutableStateOf(false)
    private var leftAt = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        app.sfx // sounds load while the first screen draws
        locked.value = app.prefs.lock.value && app.store.data != null
        if (savedInstanceState == null) take(intent)
        setContent { Root(app, add, request, locked.value, ::unlock, ::canLock) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    override fun onStart() {
        super.onStart()
        if (leftAt > 0 && app.prefs.lock.value && System.currentTimeMillis() - leftAt > 60_000) locked.value = true
        if (app.store.state.value.gate is Gate.In || app.store.state.value.gate is Gate.Loading)
            lifecycleScope.launch { app.store.sync() }
    }

    override fun onStop() {
        super.onStop()
        leftAt = System.currentTimeMillis()
    }

    private fun take(i: Intent) {
        when (i.action) {
            Intent.ACTION_SEND -> IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri::class.java)?.let {
                add.shared(it); request.value = "add"
            }
            ACTION_SNAP -> request.value = "snap"
            ACTION_ADD -> request.value = "add"
        }
    }

    private fun canLock() = BiometricManager.from(this).canAuthenticate(LOCK) == BiometricManager.BIOMETRIC_SUCCESS

    private fun unlock() {
        // The screen lock was removed from the phone: there is nothing left to check against.
        if (!canLock()) { locked.value = false; return }
        BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { locked.value = false }
        }).authenticate(
            BiometricPrompt.PromptInfo.Builder().setTitle("Unlock Pluto").setAllowedAuthenticators(LOCK).build(),
        )
    }

    companion object {
        private const val LOCK = BIOMETRIC_WEAK or DEVICE_CREDENTIAL
        const val ACTION_SNAP = "app.pluto.android.SNAP"
        const val ACTION_ADD = "app.pluto.android.ADD"
    }
}
