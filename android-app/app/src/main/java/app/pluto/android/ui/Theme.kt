package app.pluto.android.ui

import android.provider.Settings
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.pluto.android.R
import app.pluto.android.data.ClaimStatus

/**
 * Colours taken from Pluto itself: the blue haze of its sky, the rust and rose of its plains and
 * the ivory of its heart, over the ink of space.
 */
@Immutable
data class Palette(
    val dark: Boolean,
    val sky: Color, val skyDeep: Color, val surface: Color, val sunken: Color,
    val ink: Color, val muted: Color, val line: Color,
    val action: Color, val onAction: Color,
    val rust: Color, val haze: Color,
    val green: Color, val amber: Color, val red: Color, val slate: Color,
)

private val Day = Palette(
    dark = false,
    sky = Color(0xFFE2E9F6), skyDeep = Color(0xFFC3D2EF), surface = Color(0xFFFAFBFF), sunken = Color(0xFFD5DFF1),
    ink = Color(0xFF0E1630), muted = Color(0xFF505B7A), line = Color(0x1A0E1630),
    action = Color(0xFF2532E2), onAction = Color.White,
    rust = Color(0xFFF0572F), haze = Color(0xFF7FA6F5),
    green = Color(0xFF05734B), amber = Color(0xFFA34A06), red = Color(0xFFBF1D3E), slate = Color(0xFF45517A),
)
private val Night = Palette(
    dark = true,
    sky = Color(0xFF090D1C), skyDeep = Color(0xFF16204A), surface = Color(0xFF1B2442), sunken = Color(0xFF283358),
    ink = Color(0xFFEFF2FF), muted = Color(0xFF9DA9CC), line = Color(0x1FEFF2FF),
    action = Color(0xFF95A3FF), onAction = Color(0xFF090D1C),
    rust = Color(0xFFFF7A52), haze = Color(0xFF5B82E0),
    green = Color(0xFF55D8A4), amber = Color(0xFFFFB06A), red = Color(0xFFFF8197), slate = Color(0xFFA9B5DC),
)

val LocalPalette = staticCompositionLocalOf { Day }
/** True when the phone has animations turned off: things then appear in place instead of moving. */
val LocalStill = staticCompositionLocalOf { false }

/** The colour a claim floods its screen with, and what is written on it. */
fun flood(status: ClaimStatus): Pair<Color, Color> = when (status) {
    ClaimStatus.Draft -> Color(0xFF2B3563) to Color.White
    ClaimStatus.Submitted -> Color(0xFFFFA25C) to Color(0xFF0E1630)
    ClaimStatus.Approved, ClaimStatus.Paid -> Color(0xFF087A52) to Color.White
    ClaimStatus.Rejected -> Color(0xFFC4224A) to Color.White
}

fun Palette.of(status: ClaimStatus): Color = when (status) {
    ClaimStatus.Draft -> slate
    ClaimStatus.Submitted -> amber
    ClaimStatus.Approved, ClaimStatus.Paid -> green
    ClaimStatus.Rejected -> red
}

fun label(status: ClaimStatus) = when (status) {
    ClaimStatus.Draft -> "Draft"
    ClaimStatus.Submitted -> "Waiting"
    ClaimStatus.Approved -> "Approved"
    ClaimStatus.Rejected -> "Sent back"
    ClaimStatus.Paid -> "Paid"
}

@OptIn(ExperimentalTextApi::class)
private fun bricolage(w: Int) = Font(
    R.font.bricolage, FontWeight(w),
    variationSettings = FontVariation.Settings(FontVariation.weight(w), FontVariation.width(78f), FontVariation.Setting("opsz", 72f)),
)

@OptIn(ExperimentalTextApi::class)
private fun figtree(w: Int) = Font(R.font.figtree, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))

/** Display: narrow and heavy, so big rupee amounts fit and still shout. */
val Display = FontFamily(bricolage(500), bricolage(700), bricolage(800))
val Body = FontFamily(figtree(400), figtree(500), figtree(600), figtree(700))

object Type {
    private fun d(size: Int, w: Int = 800, lh: Float = 1f) = TextStyle(
        fontFamily = Display, fontWeight = FontWeight(w), fontSize = size.sp, lineHeight = lh.em,
        letterSpacing = (-0.02).em, fontFeatureSettings = "tnum",
    )
    private fun b(size: Int, w: Int, lh: Float = 1.35f) =
        TextStyle(fontFamily = Body, fontWeight = FontWeight(w), fontSize = size.sp, lineHeight = lh.em)

    val hero = d(68)
    val big = d(44)
    val title = d(30, lh = 1.05f)
    val head = d(21, 700, 1.15f)
    val amount = d(19, 700).copy(letterSpacing = (-0.005).em)
    val body = b(16, 500)
    val strong = b(16, 600)
    val small = b(14, 500)
    val smallStrong = b(14, 600)
    val button = b(17, 700, 1.1f)
}

@Composable
fun PlutoTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val c = if (dark) Night else Day
    val ctx = LocalContext.current
    val still = remember { Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    val scheme = (if (dark) darkColorScheme() else lightColorScheme()).copy(
        primary = c.action, onPrimary = c.onAction, background = c.sky, onBackground = c.ink,
        surface = c.surface, onSurface = c.ink, onSurfaceVariant = c.muted,
        surfaceContainerHigh = c.surface, surfaceContainerHighest = c.sunken, surfaceContainer = c.surface,
        secondaryContainer = c.sunken, onSecondaryContainer = c.ink, outline = c.muted, error = c.red,
    )
    MaterialTheme(colorScheme = scheme) {
        CompositionLocalProvider(
            LocalPalette provides c, LocalStill provides still,
            LocalContentColor provides c.ink, LocalTextStyle provides Type.body, content = content,
        )
    }
}
