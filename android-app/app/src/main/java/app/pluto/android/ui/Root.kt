package app.pluto.android.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CurrencyRupee
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import app.pluto.android.data.ClaimStatus
import app.pluto.android.PlutoApp
import app.pluto.android.data.Gate
import app.pluto.android.data.Prefs
import app.pluto.android.data.Snapshot
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.launch

@Composable
fun Root(app: PlutoApp, add: AddModel, request: MutableState<String?>, locked: Boolean, unlock: () -> Unit, canLock: () -> Boolean) {
    val look by app.prefs.look.collectAsStateWithLifecycle()
    val dark = when (look) { Prefs.Look.Auto -> isSystemInDarkTheme(); Prefs.Look.Dark -> true; else -> false }
    val toaster = remember { Toaster() }
    val state by app.store.state.collectAsStateWithLifecycle()
    CompositionLocalProvider(LocalSfx provides app.sfx, LocalToaster provides toaster) {
        PlutoTheme(dark) {
            val c = LocalPalette.current
            if (state.gate !is Gate.In) SystemBars(dark)
            Box(Modifier.fillMaxSize().background(c.sky)) {
                val kind = when {
                    state.gate is Gate.In && locked -> "locked"
                    state.gate is Gate.In -> "in"
                    state.gate is Gate.Loading -> "loading"
                    state.gate is Gate.AdminBlocked -> "admin"
                    else -> "out"
                }
                AnimatedContent(kind, transitionSpec = { fadeIn(tween(320)) + scaleIn(tween(380), 0.96f) togetherWith fadeOut(tween(180)) }, label = "gate") { k ->
                    when (k) {
                        "in" -> (state.gate as? Gate.In)?.let { Main(app, add, it.data, state.syncing, state.error, request, canLock) }
                        "locked" -> LockScreen(unlock)
                        "loading" -> LoadingScreen(app.store, state.error)
                        "admin" -> AdminScreen(app.store::backToSignIn)
                        else -> SignInScreen(app.store, app.prefs, state.error)
                    }
                }
                ToastHost(toaster, Modifier.align(Alignment.TopCenter))
            }
        }
    }
}

@Composable
private fun SystemBars(dark: Boolean, topDark: Boolean = dark) {
    val view = androidx.compose.ui.platform.LocalView.current
    val window = (view.context as? android.app.Activity)?.window ?: return
    DisposableEffect(dark, topDark) {
        androidx.core.view.WindowCompat.getInsetsController(window, view).run { isAppearanceLightStatusBars = !topDark; isAppearanceLightNavigationBars = !dark }
        onDispose {}
    }
}

private enum class Tab(val route: String, val label: String, val icon: ImageVector) {
    Home("home", "Home", Icons.Rounded.Public),
    Claims("claims", "Claims", Icons.Rounded.Layers),
    Money("money", "Money", Icons.Rounded.CurrencyRupee),
    You("you", "You", Icons.Rounded.Person),
}

@Composable
private fun Main(app: PlutoApp, add: AddModel, data: Snapshot, syncing: Boolean, error: String?, request: MutableState<String?>, canLock: () -> Boolean) {
    val nav = rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val scope = rememberCoroutineScope()
    val toaster = LocalToaster.current
    var startCamera by remember { mutableStateOf(false) }

    fun open(r: String) = nav.navigate(r) { launchSingleTop = true }
    fun newExpense(camera: Boolean = false) { startCamera = camera; add.begin(data.userId); open("add") }

    // A receipt from before the phone closed the app is waiting: bring the person back to it.
    LaunchedEffect(Unit) { if (request.value == null && add.hasUnfinished(data.userId)) newExpense() }
    LaunchedEffect(request.value) {
        val r = request.value ?: return@LaunchedEffect
        request.value = null
        newExpense(camera = r == "snap")
    }

    // Clock and battery turn white over the deep-coloured screens.
    val status = data.claims.find { it.id == entry?.arguments?.getString("id") }?.status
    // Good news waits for a main tab, so it never lands under a thumb in the middle of a task.
    val showNews = data.news.isNotEmpty() && Tab.entries.any { it.route == route }
    val deep = route == "money" || route == "recap" || route == "receipt/{id}" || showNews ||
        (route == "claim/{id}" && status != null && status != ClaimStatus.Submitted)
    val dark = LocalPalette.current.dark
    SystemBars(dark, if (route == "claim/{id}" && status == ClaimStatus.Submitted) false else dark || deep)

    val quiet = LocalStill.current
    Box(Modifier.fillMaxSize()) {
        NavHost(
            nav, "home", Modifier.fillMaxSize().then(if (showNews) Modifier.clearAndSetSemantics { } else Modifier),
            enterTransition = { if (quiet) fadeIn(tween(0)) else if (targetState.isTab) fadeIn(tween(220)) + scaleIn(tween(260), 0.975f) else slideInHorizontally(spring(0.9f, 420f)) { it / 3 } + fadeIn(tween(180)) },
            exitTransition = { fadeOut(tween(140)) },
            popEnterTransition = { fadeIn(tween(220)) + scaleIn(tween(260), 0.965f) },
            popExitTransition = { slideOutHorizontally(tween(240)) { it / 3 } + fadeOut(tween(180)) },
        ) {
            composable("home") { HomeScreen(app.store, data, syncing, error, { open("claim/$it") }, { nav.tab("claims") }, { open("recap") }, { newExpense() }, { nav.tab("you") }) }
            composable("claims") { ClaimsScreen(app.store, data, syncing, { open("claim/$it") }, { newExpense() }) }
            composable("money") { MoneyScreen(app.store, data, syncing, { open("recap") }) }
            composable("you") { YouScreen(app, data, canLock) }
            composable("claim/{id}") { e ->
                ClaimScreen(
                    app.store, data, e.arguments?.getString("id").orEmpty(), nav::popBackStack,
                    onReceipt = { open("receipt/$it") }, onEdit = { startCamera = false; add.edit(data.userId, it); open("add") }, onAdd = { newExpense() },
                )
            }
            composable("receipt/{id}", enterTransition = { fadeIn() + scaleIn(initialScale = 0.9f) }, popExitTransition = { fadeOut() + scaleOut(targetScale = 0.9f) }) { e ->
                ReceiptScreen(app.store, data.items.find { it.id == e.arguments?.getString("id") }, nav::popBackStack)
            }
            composable("recap", enterTransition = { slideInVertically(spring(0.9f, 380f)) { it } }, popExitTransition = { slideOutVertically(tween(260)) { it } }) { RecapScreen(data, nav::popBackStack) }
            composable("add", enterTransition = { slideInVertically(spring(0.86f, 420f)) { it } }, popExitTransition = { slideOutVertically(tween(260)) { it } }) {
                AddScreen(app, add, data, startCamera, { startCamera = false }, onClose = nav::popBackStack, onReview = { id ->
                    nav.popBackStack()
                    if (nav.currentDestination?.route != "claim/{id}") open("claim/$id")
                })
            }
        }
        val tab = Tab.entries.find { it.route == route }
        AnimatedVisibility(
            tab != null && !showNews, Modifier.align(Alignment.BottomCenter),
            enter = slideInVertically(spring(0.7f, 360f)) { it } + fadeIn(), exit = slideOutVertically(tween(180)) { it } + fadeOut(),
        ) { Dock(tab ?: Tab.Home, { nav.tab(it.route) }, { newExpense() }) }

        if (showNews) NewsOverlay(data.news, onDone = { scope.launch { app.store.newsSeen() } }, onOpen = { id ->
            scope.launch { app.store.newsSeen() }
            if (data.claims.any { it.id == id }) open("claim/$id") else nav.tab("money")
        })
    }
}

private val androidx.navigation.NavBackStackEntry.isTab get() = Tab.entries.any { it.route == destination.route }

private fun NavHostController.tab(route: String) = navigate(route) {
    popUpTo("home") { saveState = true }
    launchSingleTop = true
    restoreState = true
}

/** The floating dock: four places on the left, and the one thing people come to do on the right. */
@Composable
private fun Dock(current: Tab, onTab: (Tab) -> Unit, onAdd: () -> Unit) {
    val c = LocalPalette.current
    val bar = if (c.dark) Color(0xFF242E54) else c.ink
    Row(Modifier.navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
        Row(Modifier.shadow(18.dp, CircleShape, spotColor = c.ink).clip(CircleShape).background(bar).padding(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Tab.entries.forEach { t ->
                val on = t == current
                val bg by animateColorAsState(if (on) Color(0xFFE2E9F6) else Color.Transparent, tween(200), label = "tab")
                val fg = if (on) Color(0xFF0E1630) else Color(0xFFC3CDEA)
                Row(
                    Modifier.press(sound = Sound.Select, role = Role.Tab) { if (!on) onTab(t) }.semantics { contentDescription = t.label }
                        .clip(CircleShape).background(bg).height(52.dp).padding(horizontal = 15.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(t.icon, null, Modifier.size(22.dp), fg)
                    AnimatedVisibility(on) { Text(t.label, Modifier.padding(start = 7.dp), style = Type.smallStrong, color = fg, maxLines = 1, softWrap = false) }
                }
            }
        }
        Box(
            Modifier.shadow(18.dp, CircleShape, spotColor = c.rust).size(64.dp).press(sound = Sound.Select, buzz = Buzz.Click, onClick = onAdd)
                .semantics { contentDescription = "Add expense" }.clip(CircleShape).background(Color(0xFFF0572F)),
            Alignment.Center,
        ) { Icon(Icons.Rounded.Add, null, Modifier.size(32.dp), Color(0xFF0E1630)) }
    }
}
