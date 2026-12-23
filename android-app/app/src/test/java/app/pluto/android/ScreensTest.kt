package app.pluto.android

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import app.pluto.android.data.Gate
import app.pluto.android.data.News
import app.pluto.android.data.Session
import app.pluto.android.data.SessionStore
import app.pluto.android.fx.LocalSfx
import app.pluto.android.ui.*
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

class TestApp : PlutoApp() {
    override fun serverUrl() = "http://127.0.0.1:9"
    override fun sessionStore() = object : SessionStore {
        override fun load(): Session? = null
        override fun save(session: Session?) = Unit
    }
}

/** Every screen draws, by day and night, on a small and a regular phone. -Pshots=dir also saves pictures. */
@RunWith(RobolectricTestRunner::class)
@Config(application = TestApp::class, sdk = [34], qualifiers = "w393dp-h852dp-xhdpi")
class ScreensTest {
    @get:Rule val ui = createComposeRule()
    private val app get() = ApplicationProvider.getApplicationContext<TestApp>()

    private fun show(name: String, dark: Boolean = false, after: () -> Unit = {}, content: @Composable () -> Unit) {
        ui.mainClock.autoAdvance = false
        lateinit var view: View
        ui.setContent {
            view = LocalView.current
            CompositionLocalProvider(LocalSfx provides app.sfx, LocalToaster provides remember { Toaster() }) {
                PlutoTheme(dark) { Box(Modifier.fillMaxSize().background(LocalPalette.current.sky)) { content() } }
            }
        }
        ui.mainClock.advanceTimeBy(2000)
        after()
        System.getProperty("pluto.shots").orEmpty().takeIf { it.isNotEmpty() }?.let { dir ->
            File(dir).mkdirs()
            File(dir, "$name.png").outputStream().use {
                ui.runOnUiThread {
                    val b = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
                    view.draw(Canvas(b)); b.compress(Bitmap.CompressFormat.PNG, 100, it)
                } }
        }
    }

    @Composable private fun Home() = HomeScreen(app.store, sample(), false, null, {}, {}, {}, {}, {})

    @Test fun signIn() = show("signin", after = {
        ui.onNodeWithContentDescription("Login ID").performTextInput("boss@company.com")
        ui.onNodeWithText("Continue").performClick()
        assertEquals("an email never gets as far as a password", Gate.AdminBlocked, app.store.state.value.gate)
    }) { SignInScreen(app.store, app.prefs, null) }
    @Test fun admin() = show("admin") { AdminScreen {} }
    @Test fun home() = show("home", after = { ui.onNodeWithText("3 claims in orbit, ₹5,565.50 waiting").assertExists() }) { Home() }
    @Test fun homeNight() = show("home-night", true) { Home() }
    @Test @Config(qualifiers = "w320dp-h568dp-xhdpi") fun homeSmall() = show("home-small") { Home() }
    @Test fun homeEmpty() = show("home-empty") { HomeScreen(app.store, sample().copy(claims = emptyList(), items = emptyList(), payments = emptyList(), adjustments = emptyList()), false, null, {}, {}, {}, {}, {}) }

    private fun adder(vararg keys: Char) = AddModel(app).apply { begin(ME); keys.forEach(::key) }
    @Test fun add() { val m = adder('1', '2', '4', '0', '.', '5'); show("add", after = { ui.onNodeWithText("Add a receipt (needed from ₹500)").assertExists() }) { AddScreen(app, m, sample(), false, {}, {}, {}) } }
    @Test @Config(qualifiers = "w320dp-h568dp-xhdpi") fun addSmall() { val m = adder('4', '5', '0'); show("add-small", after = { ui.onNodeWithText("Save ₹450").assertExists() }) { AddScreen(app, m, sample(), false, {}, {}, {}) } }
    @Test fun addNight() { val m = adder(); show("add-night", true) { AddScreen(app, m, sample(), false, {}, {}, {}) } }

    @Test fun claims() = show("claims") { ClaimsScreen(app.store, sample(), false, {}, {}) }
    @Test fun claimDraft() = show("claim-draft") { ClaimScreen(app.store, sample(), "c0", {}, {}, {}, {}) }
    @Test fun claimWaiting() = show("claim-waiting") { ClaimScreen(app.store, sample(), "c2", {}, {}, {}, {}) }
    @Test fun claimPart() = show("claim-part", after = { ui.onNodeWithText("Cut: Room service isn't covered").assertExists() }) { ClaimScreen(app.store, sample(), "c4", {}, {}, {}, {}) }
    @Test fun claimBack() = show("claim-back", true) { ClaimScreen(app.store, sample(), "c6", {}, {}, {}, {}) }
    @Test fun money() = show("money", after = { ui.onAllNodesWithText("−₹500").fetchSemanticsNodes().let { assertEquals(1, it.size) } }) { MoneyScreen(app.store, sample(), false) {} }
    @Test fun recap() = show("recap") { RecapScreen(sample()) {} }
    @Test fun recap2() = show("recap-2", after = { ui.mainClock.advanceTimeBy(7000) }) { RecapScreen(sample()) {} }
    @Test fun you() = show("you") { YouScreen(app, sample()) { true } }
    @Test fun paid() = show("paid", after = {}) { NewsOverlay(listOf(News(News.Kind.PaidOut, "p", "December claims", 760_000), News(News.Kind.Approved, "c", "Team lunch", 368_000)), {}, {}) }
}
