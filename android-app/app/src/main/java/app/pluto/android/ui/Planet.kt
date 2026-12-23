package app.pluto.android.ui

import android.graphics.BitmapShader
import android.graphics.Paint
import android.graphics.Shader
import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.exponentialDecay
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.pluto.android.R
import app.pluto.android.data.Claim
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.sin

/**
 * A real sphere: the surface map is wrapped over the visible half of a ball, so turning it moves
 * the plains and the heart around the edge the way they should.
 */
private class Sphere(texture: ImageBitmap) {
    private val rows = 28
    private val cols = 28
    private val n = (rows + 1) * (cols + 1)
    private val unit = FloatArray(n * 2)
    private val verts = FloatArray(n * 2)
    private val tex = FloatArray(n * 2)
    private val idx = ShortArray(rows * cols * 6)
    private val w = texture.width.toFloat()
    private val h = texture.height.toFloat()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        shader = BitmapShader(texture.asAndroidBitmap(), Shader.TileMode.REPEAT, Shader.TileMode.CLAMP)
    }

    init {
        var k = 0
        for (r in 0..rows) for (c in 0..cols) {
            // Even steps across the disc, not the angle: finer where the edge curves away.
            val y = sin((r / rows.toFloat() - 0.5f) * PI.toFloat())
            val a = (c / cols.toFloat() - 0.5f) * PI.toFloat()
            val ring = cos(asin(y))
            unit[k * 2] = ring * sin(a)
            unit[k * 2 + 1] = y
            tex[k * 2 + 1] = (0.5f + asin(y) / PI.toFloat()) * (h - 1)
            k++
        }
        k = 0
        for (r in 0 until rows) for (c in 0 until cols) {
            val a = (r * (cols + 1) + c).toShort(); val b = (a + 1).toShort()
            val d = (a + cols + 1).toShort(); val e = (d + 1).toShort()
            for (v in shortArrayOf(a, b, d, b, e, d)) idx[k++] = v
        }
    }

    fun draw(canvas: android.graphics.Canvas, cx: Float, cy: Float, radius: Float, turn: Float) {
        for (i in 0 until n) {
            verts[i * 2] = cx + unit[i * 2] * radius
            verts[i * 2 + 1] = cy + unit[i * 2 + 1] * radius
        }
        val base = ((turn % 360f) + 360f) % 360f
        var k = 0
        for (r in 0..rows) for (c in 0..cols) { tex[k * 2] = (base + (c / cols.toFloat() - 0.5f) * 180f) / 360f * w; k++ }
        canvas.drawVertices(
            android.graphics.Canvas.VertexMode.TRIANGLES, n * 2, verts, 0, tex, 0, null, 0, idx, 0, idx.size, paint,
        )
    }
}

@Composable
private fun rememberSphere(): Sphere {
    val texture = ImageBitmap.imageResource(R.drawable.planet)
    return remember(texture) { Sphere(texture) }
}

private const val TILT = -14f

private fun DrawScope.planet(sphere: Sphere, still: ImageBitmap?, center: Offset, r: Float, turn: Float, haze: Color) {
    // Atmosphere: Pluto's haze really is blue.
    drawCircle(Brush.radialGradient(0.70f to haze.copy(alpha = 0.55f), 0.80f to haze.copy(alpha = 0.22f), 1f to Color.Transparent, center = center, radius = r * 1.38f), r * 1.38f, center)
    if (still != null) drawImage(still, dstOffset = androidx.compose.ui.unit.IntOffset((center.x - r).toInt(), (center.y - r).toInt()), dstSize = androidx.compose.ui.unit.IntSize((r * 2).toInt(), (r * 2).toInt()))
    else rotate(TILT, center) { drawIntoCanvas { sphere.draw(it.nativeCanvas, center.x, center.y, r, turn) } }
    // Light from the upper left, night on the lower right.
    drawCircle(
        Brush.radialGradient(
            0f to Color(0x59FFF4E6), 0.35f to Color(0x00FFF4E6), 0.62f to Color(0x1A3A0F3F), 0.84f to Color(0x8C2A0C3A), 1f to Color(0xE6120A2A),
            center = center + Offset(-r * 0.42f, -r * 0.48f), radius = r * 1.72f,
        ), r + 0.75f, center,
    )
    drawCircle(Brush.linearGradient(listOf(haze.copy(alpha = 0.95f), Color.Transparent), center - Offset(r, r), center + Offset(r * 0.5f, r * 0.5f)), r, center, style = Stroke(r * 0.03f))
}

/** Below Android 10 a turning sphere can't be drawn on the graphics chip, so a still one is made once. */
@Composable
private fun rememberStill(sphere: Sphere, turn: Float): ImageBitmap? = remember(sphere) {
    if (Build.VERSION.SDK_INT >= 29) null else ImageBitmap(480, 480).also { b ->
        Canvas(b).nativeCanvas.apply { rotate(TILT, 240f, 240f); sphere.draw(this, 240f, 240f, 239f, turn) }
    }
}

/** Pluto on its own, for buttons, loading and empty places. */
@Composable
fun Planet(modifier: Modifier = Modifier, spin: Boolean = true, turn: Float = 180f) {
    val sphere = rememberSphere()
    val still = rememberStill(sphere, 180f)
    val haze = LocalPalette.current.haze
    var t by remember { mutableFloatStateOf(0f) }
    if (spin && !LocalStill.current) LaunchedEffect(Unit) {
        var last = withFrameNanos { it }
        while (true) withFrameNanos { now -> t += (now - last) / 1e9f * 26f; last = now }
    }
    Box(modifier.drawWithCache { onDrawBehind { planet(sphere, still, center, size.minDimension / 2 * 0.86f, turn + t, haze) } })
}

private data class Moon(val claim: Claim, val a: Float, val b: Float, val phase: Float, val speed: Float, val r: Float)

/**
 * The home screen's centrepiece. Every claim waiting for approval is a moon in orbit: tap one to
 * open it, spin the planet with a finger, tap the planet for a wobble.
 */
@Composable
fun OrbitField(waiting: List<Claim>, onMoon: (Claim) -> Unit, modifier: Modifier = Modifier, radius: Float = 112f, cx: Float = 0.5f, cy: Float = 0.52f) {
    val sphere = rememberSphere()
    val still = rememberStill(sphere, 180f)
    val c = LocalPalette.current
    val sfx = LocalSfx.current
    val frozen = LocalStill.current
    val scope = rememberCoroutineScope()
    var time by remember { mutableFloatStateOf(0f) }
    val turn = remember { Animatable(168f) }
    val bump = remember { Animatable(1f) }
    var held by remember { mutableStateOf(false) }
    val open by rememberUpdatedState(onMoon)
    val moons = remember(waiting) {
        waiting.sortedByDescending { it.total }.take(6).mapIndexed { i, cl ->
            val size = (4.2f + 2.6f * ln(1f + cl.total / 40_000f)).coerceIn(6f, 15f)
            Moon(cl, 1.36f + i * 0.155f, 0.34f + i * 0.055f, i * 2.3f + 0.6f, 0.34f - i * 0.034f, size)
        }
    }
    if (!frozen) LaunchedEffect(Unit) {
        var last = withFrameNanos { it }
        while (true) withFrameNanos { now -> time += ((now - last) / 1e9f).coerceAtMost(0.05f); last = now }
    }
    fun place(m: Moon, center: Offset, r: Float): Pair<Offset, Float> {
        val ang = m.phase + time * m.speed
        val x = cos(ang) * m.a * r; val y = sin(ang) * m.b * r
        val t = -0.30f
        return Offset(center.x + x * cos(t) - y * sin(t), center.y + x * sin(t) + y * cos(t)) to sin(ang)
    }
    Box(
        modifier
            .semantics { contentDescription = if (waiting.isEmpty()) "Pluto, no claims waiting" else "Pluto with ${waiting.size} claims waiting for approval in orbit" }
            .pointerInput(moons) {
                detectTapGestures { at ->
                    val r = radius.dp.toPx(); val o = Offset(size.width * cx, size.height * cy)
                    val hit = moons.map { it to place(it, o, r) }.filter { (_, p) -> p.second > -0.15f || (p.first - o).getDistance() > r }
                        .minByOrNull { (_, p) -> (p.first - at).getDistance() }
                    if (hit != null && (hit.second.first - at).getDistance() < 30.dp.toPx()) {
                        sfx.play(Sound.Select, Buzz.Click); open(hit.first.claim)
                    } else if (hypot(at.x - o.x, at.y - o.y) < r) scope.launch {
                        sfx.play(Sound.Refresh, Buzz.Thud)
                        launch { turn.animateTo(turn.value + 200f, androidx.compose.animation.core.spring(0.9f, 26f)) }
                        bump.animateTo(0.93f, androidx.compose.animation.core.tween(70)); bump.animateTo(1f, Bouncy)
                    }
                }
            }
            .pointerInput(Unit) {
                val v = VelocityTracker()
                detectHorizontalDragGestures(
                    onDragStart = { held = true; v.resetTracking() },
                    onDragCancel = { held = false },
                    onDragEnd = {
                        held = false
                        val speed = -v.calculateVelocity().x * 0.16f
                        scope.launch { turn.animateDecay(speed.coerceIn(-1400f, 1400f), exponentialDecay(0.45f)) }
                    },
                ) { change, d -> change.consume(); v.addPosition(change.uptimeMillis, change.position); scope.launch { turn.snapTo(turn.value - d * 0.32f) } }
            }
            .drawWithCache {
                val r = radius.dp.toPx(); val o = Offset(size.width * cx, size.height * cy)
                val rings = moons.map { m -> Path().apply { addOval(androidx.compose.ui.geometry.Rect(o.x - m.a * r, o.y - m.b * r, o.x + m.a * r, o.y + m.b * r)) } }
                val disc = Path().apply { addOval(androidx.compose.ui.geometry.Rect(o, r)) }
                val ringColor = c.ink.copy(alpha = if (c.dark) 0.20f else 0.16f)
                onDrawBehind {
                    val drift = time * 3.2f
                    fun moon(m: Moon, at: Offset, depth: Float) {
                        val s = m.r.dp.toPx() * (1f + depth * 0.18f)
                        drawCircle(Color(0xFFFFA25C).copy(alpha = 0.25f), s * 1.7f, at)
                        drawCircle(Brush.radialGradient(0f to Color(0xFFFFE6C9), 0.45f to Color(0xFFFFA25C), 1f to Color(0xFF8C3A1C), center = at - Offset(s * 0.4f, s * 0.45f), radius = s * 1.6f), s, at)
                    }
                    val placed = moons.map { it to place(it, o, r) }
                    rotate(-17.2f, o) { rings.forEach { drawPath(it, ringColor, style = Stroke(1.2.dp.toPx())) } }
                    placed.filter { it.second.second < 0 }.forEach { (m, p) -> moon(m, p.first, p.second) }
                    planet(sphere, still, o, r * bump.value, turn.value + drift, c.haze)
                    // The near half of each ring passes in front of the planet.
                    clipPath(disc) { rotate(-17.2f, o) { moons.forEach { m ->
                        drawArc(Color.White.copy(alpha = 0.34f), 0f, 180f, false, Offset(o.x - m.a * r, o.y - m.b * r), androidx.compose.ui.geometry.Size(m.a * r * 2, m.b * r * 2), style = Stroke(1.2.dp.toPx()))
                    } } }
                    placed.filter { it.second.second >= 0 }.forEach { (m, p) -> moon(m, p.first, p.second) }
                }
            },
    )
}
