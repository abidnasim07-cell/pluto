package app.pluto.android.ui

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Vibration
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pluto.android.BuildConfig
import app.pluto.android.PlutoApp
import app.pluto.android.data.Prefs
import app.pluto.android.data.Snapshot
import app.pluto.android.data.friendly
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.launch

@Composable
fun YouScreen(app: PlutoApp, data: Snapshot, canLock: () -> Boolean) {
    val c = LocalPalette.current
    val sfx = LocalSfx.current
    val toaster = LocalToaster.current
    val state by app.store.state.collectAsStateWithLifecycle()
    val sound by app.prefs.sound.flow.collectAsStateWithLifecycle()
    val touch by app.prefs.haptics.flow.collectAsStateWithLifecycle()
    val lock by app.prefs.lock.flow.collectAsStateWithLifecycle()
    val look by app.prefs.look.collectAsStateWithLifecycle()
    var password by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    val org = data.profile.org
    val loginId = state.email.orEmpty().let { if (it.endsWith(".pluto-login.app") && org != null) "${it.substringBefore('@')}@${org.code}" else it }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).statusBarsPadding().padding(horizontal = 16.dp).padding(bottom = 130.dp), Arrangement.spacedBy(12.dp)) {
        Row(Modifier.padding(4.dp, 18.dp, 4.dp, 10.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
            Box(Modifier.size(84.dp).clip(CircleShape).background(Color(0xFFF0572F)), Alignment.Center) { Text(initials(data.profile.fullName ?: loginId), style = Type.title, color = Color(0xFF0E1630)) }
            Column(Modifier.weight(1f)) {
                Text(data.profile.fullName?.ifBlank { null } ?: loginId, style = Type.title)
                Text(loginId, style = Type.small, color = c.muted)
                if (org != null) Text(org.name, style = Type.small, color = c.muted)
            }
        }
        Panel {
            Toggle(Icons.AutoMirrored.Rounded.VolumeUp, "Sounds", "Quiet when your phone is", sound) { app.prefs.sound.set(it); sfx.play(Sound.Added) }
            Toggle(Icons.Rounded.Vibration, "Touch feedback", "Small taps you can feel", touch) { app.prefs.haptics.set(it); sfx.buzz(Buzz.Success) }
            Toggle(Icons.Rounded.Fingerprint, "App lock", "Fingerprint or phone PIN", lock) {
                if (it && !canLock()) toaster.fail("Set up a screen lock on your phone first.") else app.prefs.lock.set(it)
            }
        }
        Panel {
            Text("Look", Modifier.padding(start = 18.dp, top = 16.dp), style = Type.strong)
            Row(Modifier.padding(12.dp), Arrangement.spacedBy(8.dp)) {
                for ((l, name) in listOf(Prefs.Look.Auto to "Same as phone", Prefs.Look.Light to "Day", Prefs.Look.Dark to "Night"))
                    Box(
                        Modifier.weight(if (l == Prefs.Look.Auto) 1.7f else 1f).press(sound = Sound.Select) { app.prefs.setLook(l) }
                            .clip(androidx.compose.foundation.shape.RoundedCornerShape(16.dp)).background(if (l == look) c.ink else c.sunken).height(48.dp),
                        Alignment.Center,
                    ) { Text(name, style = Type.smallStrong, color = if (l == look) c.sky else c.ink) }
            }
        }
        Panel {
            Line(Icons.Rounded.Key, "Change password", c.ink) { password = true }
            Line(Icons.AutoMirrored.Rounded.Logout, "Sign out", c.red) { leaving = true }
        }
        Text("Pluto ${BuildConfig.VERSION_NAME}", Modifier.align(Alignment.CenterHorizontally).padding(8.dp), style = Type.small, color = c.muted)
    }
    if (password) PasswordSheet(app) { password = false }
    if (leaving) AlertDialog(
        { leaving = false }, containerColor = c.surface,
        title = { Text("Sign out of Pluto?", style = Type.head) },
        text = { Text("Your claims stay safe on the server. An expense you haven't saved yet will be lost.", style = Type.body, color = c.muted) },
        confirmButton = { QuietButton("Sign out", { leaving = false; app.prefs.forgetPerson(); app.scope.launch { app.store.signOut() } }, color = c.red) },
        dismissButton = { QuietButton("Stay", { leaving = false }) },
    )
}

@Composable
private fun Toggle(icon: ImageVector, title: String, sub: String, on: Boolean, set: (Boolean) -> Unit) {
    val c = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().press(sound = Sound.Select, role = Role.Switch) { set(!on) }.semantics { toggleableState = ToggleableState(on) }
            .heightIn(min = 72.dp).padding(horizontal = 18.dp, vertical = 10.dp),
        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(24.dp), c.ink)
        Column(Modifier.weight(1f)) { Text(title, style = Type.strong); Text(sub, style = Type.small, color = c.muted) }
        val x by animateDpAsState(if (on) 24.dp else 0.dp, spring(0.6f, 500f), label = "knob")
        val track by androidx.compose.animation.animateColorAsState(if (on) c.action else c.muted.copy(alpha = 0.55f), label = "track")
        Box(Modifier.width(56.dp).height(32.dp).clip(CircleShape).background(track).padding(4.dp)) { Box(Modifier.offset(x = x).size(24.dp).clip(CircleShape).background(if (on) c.onAction else c.surface)) }
    }
}

@Composable
private fun Line(icon: ImageVector, title: String, color: Color, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().press(onClick = onClick).height(62.dp).padding(horizontal = 18.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(24.dp), color)
        Text(title, style = Type.strong, color = color)
    }
}

/** What is wrong with the typed passwords, or null. Same rules as the website. */
fun passwordProblem(current: String, next: String, again: String): String? = when {
    current.isEmpty() -> "Enter your current password."
    next.length < 8 -> "The new password needs at least 8 characters."
    next != again -> "The new passwords don't match."
    next == current -> "Choose a password that's different from the current one."
    else -> null
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PasswordSheet(app: PlutoApp, onClose: () -> Unit) {
    val c = LocalPalette.current
    val scope = rememberCoroutineScope()
    val sfx = LocalSfx.current
    val toaster = LocalToaster.current
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val kb = KeyboardOptions(KeyboardCapitalization.None, false, KeyboardType.Password, ImeAction.Next)
    ModalBottomSheet({ if (!busy) onClose() }, sheetState = rememberModalBottomSheetState(true), containerColor = c.sky) {
        Column(Modifier.imePadding().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp), Arrangement.spacedBy(10.dp)) {
            Text("Change password", style = Type.title)
            Spacer(Modifier.height(2.dp))
            Field("Current password", current, { current = it; error = null }, keyboard = kb, secret = true)
            Field("New password, 8 or more characters", next, { next = it; error = null }, keyboard = kb, secret = true)
            Field("New password again", again, { again = it; error = null }, keyboard = kb.copy(imeAction = ImeAction.Done), secret = true)
            error?.let { Text(it, style = Type.smallStrong, color = c.red) }
            BigButton("Change password", {
                val p = passwordProblem(current, next, again)
                if (p != null) { error = p; sfx.play(Sound.Error, Buzz.Warn) } else {
                    busy = true
                    scope.launch {
                        app.store.changePassword(current, next).onSuccess { toaster.say("Password changed"); onClose() }
                            .onFailure { error = friendly(it); sfx.play(Sound.Error, Buzz.Warn) }
                        busy = false
                    }
                }
            }, busy = busy, sound = null)
            Spacer(Modifier.height(16.dp))
        }
    }
}
