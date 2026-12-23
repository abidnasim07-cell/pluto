package app.pluto.android.ui

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.pluto.android.BuildConfig
import app.pluto.android.data.LoginKind
import app.pluto.android.data.Prefs
import app.pluto.android.data.Store
import app.pluto.android.data.friendly
import app.pluto.android.data.loginKind
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Two steps: who you are, then the password. Admin emails are turned away before any password is asked. */
@Composable
fun SignInScreen(store: Store, prefs: Prefs, notice: String?) {
    val c = LocalPalette.current
    val sfx = LocalSfx.current
    val scope = rememberCoroutineScope()
    var login by rememberSaveable { mutableStateOf(prefs.lastLogin) }
    var password by remember { mutableStateOf("") }
    var askPassword by rememberSaveable { mutableStateOf(false) }
    var show by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf(notice) }
    val focus = remember { FocusRequester() }

    fun fail(m: String) { error = m; sfx.play(Sound.Error, Buzz.Warn) }
    fun next() {
        when (loginKind(login)) {
            null -> fail("Enter your full login ID, with the @ and your organisation code.")
            LoginKind.Admin -> { sfx.play(Sound.Back, Buzz.Click); store.showAdminBlock() }
            LoginKind.User -> { error = null; askPassword = true; sfx.play(Sound.Select, Buzz.Click) }
        }
    }
    fun enter() {
        if (busy) return
        if (password.isEmpty()) return fail("Enter your password.")
        busy = true; error = null
        scope.launch {
            store.signIn(login.trim(), password)
                .onSuccess { prefs.lastLogin = login.trim(); sfx.play(Sound.Added, Buzz.Success) }
                .onFailure { fail(friendly(it)) }
            busy = false
        }
    }
    BackHandler(askPassword) { askPassword = false; password = ""; error = null }

    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(c.skyDeep, c.sky)))) {
        OrbitField(emptyList(), {}, Modifier.fillMaxWidth().height(430.dp).offset(y = (-24).dp), radius = 170f, cx = 0.80f, cy = 0.42f)
        Column(
            Modifier.fillMaxSize().imePadding().navigationBarsPadding().statusBarsPadding().padding(20.dp).align(Alignment.BottomCenter).widthIn(max = 480.dp),
            Arrangement.Bottom,
        ) {
            AnimatedContent(
                askPassword, label = "step",
                transitionSpec = {
                    val d = if (targetState) 1 else -1
                    slideInHorizontally(spring(0.85f, 380f)) { it * d / 2 } + fadeIn() togetherWith slideOutHorizontally(tween(180)) { -it * d / 3 } + fadeOut(tween(120))
                },
            ) { second ->
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    if (!second) {
                        Text("Spend it.\nSnap it.\nGet it back.", style = Type.big)
                        Spacer(Modifier.height(2.dp))
                        Field(
                            "Login ID", login, { login = it.trim(); error = null },
                            keyboard = KeyboardOptions(KeyboardCapitalization.None, false, KeyboardType.Email, ImeAction.Next), actions = KeyboardActions { next() },
                        )
                    } else {
                        LaunchedEffect(Unit) { delay(180); focus.requestFocus() }
                        Text("Hello again,\n${login.substringBefore('@')}.", style = Type.big)
                        Spacer(Modifier.height(2.dp))
                        Field(
                            "Password", password, { password = it; error = null }, Modifier.focusRequester(focus), secret = !show,
                            keyboard = KeyboardOptions(KeyboardCapitalization.None, false, KeyboardType.Password, ImeAction.Go), actions = KeyboardActions { enter() },
                            trailing = { RoundButton(if (show) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, if (show) "Hide password" else "Show password", { show = !show }) },
                        )
                    }
                }
            }
            AnimatedVisibility(error != null) { Text(error.orEmpty(), Modifier.padding(top = 12.dp, start = 4.dp), style = Type.smallStrong, color = c.red) }
            Spacer(Modifier.height(14.dp))
            BigButton(if (askPassword) "Sign in" else "Continue", { if (askPassword) enter() else next() }, busy = busy, sound = null)
            if (askPassword) QuietButton("Use a different login ID", { askPassword = false; password = ""; error = null }, Modifier.align(Alignment.CenterHorizontally))
            else Spacer(Modifier.height(48.dp))
        }
    }
}

/** Admins and approvers work on a computer; this app is only for the people who spend. */
@Composable
fun AdminScreen(onBack: () -> Unit) {
    val ctx = LocalContext.current
    BackHandler(onBack = onBack)
    val c = LocalPalette.current
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(c.skyDeep, c.sky)))) {
        OrbitField(emptyList(), {}, Modifier.fillMaxWidth().height(430.dp).offset(y = (-24).dp), radius = 170f, cx = 0.20f, cy = 0.42f)
        Column(Modifier.align(Alignment.BottomCenter).widthIn(max = 480.dp).navigationBarsPadding().padding(20.dp), Arrangement.spacedBy(14.dp)) {
            Text("Admins sign in\non a computer.", style = Type.big)
            Text(
                "This app is for claiming expenses. Approvals, payments and reports need the bigger screen: open ${BuildConfig.WEB_URL.removePrefix("https://")} in your computer's browser.",
                style = Type.body, color = c.muted,
            )
            Spacer(Modifier.height(4.dp))
            BigButton("Send the link to my computer", {
                ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "${BuildConfig.WEB_URL}/login"), null))
            }, icon = Icons.Rounded.Share)
            QuietButton("I have a user login", onBack, Modifier.align(Alignment.CenterHorizontally))
        }
    }
}

@Composable
fun LoadingScreen(store: Store, error: String?) {
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().padding(32.dp), Arrangement.spacedBy(14.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
        Planet(Modifier.size(150.dp))
        Spacer(Modifier.height(4.dp))
        if (error == null) Text("Bringing your claims in", style = Type.head)
        else {
            Text("That didn't load", style = Type.head)
            Text(error, style = Type.body, color = LocalPalette.current.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            BigButton("Try again", { scope.launch { store.sync() } }, Modifier.widthIn(max = 280.dp))
            QuietButton("Sign out", { scope.launch { store.signOut() } })
        }
    }
}

@Composable
fun LockScreen(unlock: () -> Unit) {
    LaunchedEffect(Unit) { unlock() }
    Column(Modifier.fillMaxSize().padding(32.dp), Arrangement.spacedBy(14.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
        Planet(Modifier.size(150.dp))
        Text("Pluto is locked", style = Type.title)
        BigButton("Unlock", unlock, Modifier.widthIn(max = 280.dp), icon = Icons.Rounded.Lock)
    }
}
