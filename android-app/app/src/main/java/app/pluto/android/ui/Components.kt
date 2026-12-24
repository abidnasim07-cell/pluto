package app.pluto.android.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import kotlinx.coroutines.Job
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import app.pluto.android.data.Claim
import app.pluto.android.data.ClaimStatus
import app.pluto.android.data.formatDay
import app.pluto.android.data.day
import app.pluto.android.data.formatINR
import app.pluto.android.data.isPartlyApproved
import app.pluto.android.data.netAmount
import app.pluto.android.data.ref
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

val Bouncy = spring<Float>(dampingRatio = 0.55f, stiffness = Spring.StiffnessMediumLow)

/** Tappable, with a springy squeeze, a sound and a touch tick. */
@Composable
fun Modifier.press(
    enabled: Boolean = true,
    sound: Sound? = Sound.Tap,
    buzz: Buzz? = Buzz.Tick,
    label: String? = null,
    role: Role = Role.Button,
    onClick: () -> Unit,
): Modifier {
    val sfx = LocalSfx.current
    val source = remember { MutableInteractionSource() }
    val down by source.collectIsPressedAsState()
    val s by animateFloatAsState(if (down && enabled) 0.95f else 1f, Bouncy, label = "press")
    return this.scale(s).clickable(source, null, enabled, label, role) {
        if (sound != null) sfx.play(sound, buzz) else if (buzz != null) sfx.buzz(buzz)
        onClick()
    }
}

/** Money whose digits roll when the figure changes. */
@Composable
fun Rolling(text: String, style: TextStyle, color: Color, modifier: Modifier = Modifier) {
    val still = LocalStill.current
    Row(modifier.clearAndSetSemantics { contentDescription = text }) {
        text.forEachIndexed { i, ch ->
            // Counted from the right, so units stay units when the number gets longer.
            androidx.compose.runtime.key(text.length - i) {
                AnimatedContent(
                    ch, label = "digit",
                    transitionSpec = {
                        val up = targetState >= initialState
                        if (still) fadeIn(tween(0)) togetherWith fadeOut(tween(0))
                        else (slideInVertically(spring(0.7f, 380f)) { if (up) it else -it } + fadeIn(tween(120)) togetherWith
                            slideOutVertically(spring(0.9f, 380f)) { if (up) -it else it } + fadeOut(tween(120)))
                            .using(SizeTransform(clip = false))
                    },
                ) { Text(it.toString(), style = style, color = color, maxLines = 1, softWrap = false) }
            }
        }
    }
}

@Composable
fun BigButton(
    text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false,
    container: Color = LocalPalette.current.action, content: Color = LocalPalette.current.onAction,
    icon: ImageVector? = null, sound: Sound? = Sound.Tap,
) {
    val c = LocalPalette.current
    val on = enabled && !busy
    Row(
        modifier.fillMaxWidth().press(on, sound, Buzz.Click, onClick = onClick)
            .clip(RoundedCornerShape(20.dp)).background(if (on || busy) container else c.sunken)
            .heightIn(min = 58.dp).padding(horizontal = 20.dp, vertical = 12.dp),
        Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), Alignment.CenterVertically,
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(22.dp), content, 2.5.dp)
        else {
            if (icon != null) Icon(icon, null, Modifier.size(21.dp), if (on) content else c.muted)
            Text(text, style = Type.button, color = if (on) content else c.muted)
        }
    }
}

@Composable
fun QuietButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = LocalPalette.current.ink, enabled: Boolean = true) {
    Box(
        modifier.press(enabled, onClick = onClick).heightIn(min = 48.dp).padding(horizontal = 16.dp),
        Alignment.Center,
    ) { Text(text, style = Type.strong, color = color) }
}

@Composable
fun RoundButton(
    icon: ImageVector, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, size: Dp = 46.dp,
    container: Color = LocalPalette.current.surface, content: Color = LocalPalette.current.ink, sound: Sound? = Sound.Tap,
) {
    Box(
        modifier.size(maxOf(size, 46.dp)).press(sound = sound, onClick = onClick).semantics { contentDescription = label }
            .clip(CircleShape).background(container),
        Alignment.Center,
    ) { Icon(icon, null, Modifier.size(22.dp), content) }
}

/** Top row of a screen that was opened from another one. */
@Composable
fun BackBar(onBack: () -> Unit, title: String = "", container: Color = LocalPalette.current.surface, content: Color = LocalPalette.current.ink, trailing: @Composable () -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp),
        Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
    ) {
        RoundButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back", onBack, container = container, content = content, sound = Sound.Back)
        Text(title, Modifier.weight(1f), style = Type.head, color = content, maxLines = 1, overflow = TextOverflow.Ellipsis)
        trailing()
    }
}

/**
 * Slide the planet across to send. A deliberate gesture for the one step that hands a claim over;
 * screen readers and switch users get it as a plain button.
 */
@Composable
fun SlideToSend(text: String, busy: Boolean, enabled: Boolean, onSend: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalPalette.current
    val sfx = LocalSfx.current
    val scope = rememberCoroutineScope()
    // Where the planet is. Plain state, not an animation: the finger and the animations take turns
    // writing it, and sending never waits for either of them.
    var x by remember { mutableFloatStateOf(0f) }
    var notch by remember { mutableFloatStateOf(0f) }
    var sent by remember { mutableStateOf(false) }
    var glide by remember { mutableStateOf<Job?>(null) }
    val working by rememberUpdatedState(busy)
    val send by rememberUpdatedState(onSend)
    fun glideTo(target: Float, spec: AnimationSpec<Float>) {
        glide?.cancel()
        glide = scope.launch { animate(x, target, animationSpec = spec) { v, _ -> x = v } }
    }
    LaunchedEffect(busy) { if (!busy) { sent = false; if (x > 0f) glideTo(0f, Bouncy) } }
    BoxWithConstraints(
        modifier.fillMaxWidth().height(66.dp).clip(CircleShape).background(if (enabled) c.action else c.sunken)
            .semantics(mergeDescendants = true) {
                role = Role.Button
                contentDescription = text
                if (!enabled || busy) disabled()
                onClick(text) { if (enabled && !busy) onSend(); enabled && !busy }
            },
    ) {
        val knob = 54.dp
        val end = with(LocalDensity.current) { (maxWidth - knob - 12.dp).toPx() }
        val flick = with(LocalDensity.current) { 700.dp.toPx() }
        // Read while drawing, never while composing, so a moving finger only repaints.
        fun p() = (x / end).coerceIn(0f, 1f)
        val roll by remember(end) { derivedStateOf { (p() * 20).roundToInt() / 20f } }
        val going = busy || sent
        fun go() {
            if (sent || working || !enabled) return
            sent = true
            sfx.play(Sound.Launch, Buzz.Thud)
            glideTo(end, tween(140))
            send()
            // If nothing started, come back rather than sit at the end looking sent.
            scope.launch { delay(900); if (sent && !working) { sent = false; glideTo(0f, Bouncy) } }
        }
        // The exhaust trail behind the planet
        Box(
            Modifier.padding(6.dp).height(knob).fillMaxWidth().drawBehind {
                drawRoundRect(c.rust, size = size.copy(width = size.height + x), cornerRadius = androidx.compose.ui.geometry.CornerRadius(size.height / 2), alpha = 0.55f * p())
            },
        )
        Text(
            if (going) "Sending" else text, Modifier.align(Alignment.Center).padding(horizontal = 60.dp).graphicsLayer { alpha = if (going) 1f else (1f - p() * 1.3f).coerceAtLeast(0f) },
            style = Type.button, color = if (enabled) c.onAction else c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
        // The whole track listens, so the thumb doesn't have to land on the planet, and passing
        // three quarters sends at once: nobody should have to reach the very corner.
        Box(
            Modifier.matchParentSize().draggable(
                rememberDraggableState { d ->
                    if (!sent) {
                        glide?.cancel()
                        x = (x + d).coerceIn(0f, end)
                        val n = ((x / end) * 8).toInt().toFloat()
                        if (n != notch) { notch = n; sfx.buzz(Buzz.Tick) }
                        if (x >= end * SEND_AT) go()
                    }
                },
                Orientation.Horizontal, enabled = enabled && !going,
                onDragStopped = { v ->
                    if (!sent) { if (x >= end * RELEASE_AT || (v > flick && x > end * 0.2f)) go() else glideTo(0f, Bouncy) }
                },
            ),
        ) {
            Box(Modifier.padding(6.dp).offset { IntOffset(x.roundToInt(), 0) }.size(knob), Alignment.Center) {
                if (busy) CircularProgressIndicator(Modifier.size(30.dp), c.onAction, 3.dp)
                else Planet(Modifier.size(knob).graphicsLayer { rotationZ = p() * 200f; alpha = if (enabled) 1f else 0.5f }, spin = false, turn = 180f + roll * 220f)
            }
        }
    }
}

/** How far along the track sends straight away, and how far is enough when the finger lifts. */
private const val SEND_AT = 0.75f
private const val RELEASE_AT = 0.5f

@Composable
fun Chip(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null, count: Int? = null) {
    val c = LocalPalette.current
    val bg by androidx.compose.animation.animateColorAsState(if (selected) c.ink else c.surface, tween(180), label = "chip")
    val fg by androidx.compose.animation.animateColorAsState(if (selected) c.sky else c.ink, tween(180), label = "chipText")
    Row(
        modifier.press(sound = Sound.Select, onClick = onClick).semantics { this.selected = selected }
            .clip(RoundedCornerShape(15.dp)).background(bg).heightIn(min = 46.dp).padding(horizontal = 14.dp),
        Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
    ) {
        if (icon != null) Icon(icon, null, Modifier.size(19.dp), fg)
        Text(text, style = Type.smallStrong, color = fg, maxLines = 1)
        if (count != null) Text("$count", style = Type.small, color = fg.copy(alpha = 0.7f))
    }
}

private var androidx.compose.ui.semantics.SemanticsPropertyReceiver.selected: Boolean
    get() = false
    set(v) { set(androidx.compose.ui.semantics.SemanticsProperties.Selected, v) }

/** A quiet field: the label sits above, so nothing disappears while typing. */
@Composable
fun Field(
    label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier,
    keyboard: KeyboardOptions = KeyboardOptions.Default, actions: KeyboardActions = KeyboardActions.Default,
    secret: Boolean = false, maxLength: Int = 200, style: TextStyle = Type.body, trailing: @Composable () -> Unit = {},
    container: Color = LocalPalette.current.surface, onFocus: (Boolean) -> Unit = {},
) {
    val c = LocalPalette.current
    var focused by remember { mutableStateOf(false) }
    val edge by androidx.compose.animation.animateColorAsState(if (focused) c.action else Color.Transparent, label = "edge")
    BasicTextField(
        value, { if (it.length <= maxLength) onChange(it) },
        modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused; onFocus(it.isFocused) }.semantics { contentDescription = label },
        textStyle = style.copy(color = c.ink), singleLine = true, cursorBrush = SolidColor(c.action),
        keyboardOptions = keyboard, keyboardActions = actions,
        visualTransformation = if (secret) androidx.compose.ui.text.input.PasswordVisualTransformation() else VisualTransformation.None,
        decorationBox = { inner ->
            Row(
                Modifier.clip(RoundedCornerShape(18.dp)).background(container)
                    .drawBehind { drawRect(edge, size = size.copy(height = 3.dp.toPx()), topLeft = androidx.compose.ui.geometry.Offset(0f, size.height - 3.dp.toPx())) }
                    .heightIn(min = 62.dp).padding(start = 18.dp, end = 8.dp, top = 9.dp, bottom = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(label, style = Type.small.copy(fontSize = Type.small.fontSize * 0.93f), color = if (focused) c.action else c.muted)
                    inner()
                }
                trailing()
            }
        },
    )
}

@Composable
fun Panel(modifier: Modifier = Modifier, container: Color = LocalPalette.current.surface, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(28.dp)).background(container), content = content)
}

@Composable
fun Empty(title: String, hint: String, modifier: Modifier = Modifier, action: @Composable () -> Unit = {}) {
    Column(modifier.fillMaxWidth().padding(32.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
        Planet(Modifier.size(96.dp))
        Spacer(Modifier.height(8.dp))
        Text(title, style = Type.head, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Text(hint, style = Type.small, color = LocalPalette.current.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        action()
    }
}

/** A picture for a category, guessed from its name (organisations name their own). */
fun categoryIcon(name: String?): ImageVector {
    val n = name.orEmpty().lowercase()
    fun has(vararg w: String) = w.any { it in n }
    return when {
        has("flight", "air") -> Icons.Rounded.Flight
        has("train ", "rail") -> Icons.Rounded.Train
        has("fuel", "petrol", "diesel") -> Icons.Rounded.LocalGasStation
        has("cab", "taxi", "travel", "convey", "transport", "auto", "vehicle") -> Icons.Rounded.LocalTaxi
        has("hotel", "stay", "lodg", "accom", "rent") -> Icons.Rounded.Hotel
        has("tea", "coffee", "snack", "refresh") -> Icons.Rounded.LocalCafe
        has("food", "meal", "lunch", "dinner", "restaurant") -> Icons.Rounded.Restaurant
        has("print", "station", "paper") -> Icons.Rounded.Print
        has("phone", "mobile", "recharge", "telephone") -> Icons.Rounded.Smartphone
        has("internet", "software", "subscription", "wifi", "cloud") -> Icons.Rounded.Wifi
        has("courier", "post", "delivery", "freight") -> Icons.Rounded.LocalShipping
        has("medic", "health", "doctor") -> Icons.Rounded.MedicalServices
        has("repair", "maint", "tool") -> Icons.Rounded.Build
        has("electric", "power", "utility") -> Icons.Rounded.Bolt
        has("clean", "house") -> Icons.Rounded.CleaningServices
        has("gift", "festival", "party", "entertain") -> Icons.Rounded.Celebration
        has("fee", "legal", "govt", "government", "tax", "bank") -> Icons.Rounded.AccountBalance
        has("training", "course", "book", "education") -> Icons.Rounded.School
        has("office", "supplies") -> Icons.Rounded.Inventory2
        has("salary", "wage", "labour") -> Icons.Rounded.Groups
        else -> Icons.AutoMirrored.Rounded.ReceiptLong
    }
}

/** The title says more than the category when it names something we know (a flight filed under Travel). */
fun iconFor(title: String, category: String?): ImageVector =
    categoryIcon(title).takeIf { it != categoryIcon(null) } ?: categoryIcon(category)

@Composable
fun ClaimRow(claim: Claim, category: String?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalPalette.current
    val (bg, fg) = flood(claim.status)
    Row(
        modifier.fillMaxWidth().press(onClick = onClick).padding(horizontal = 18.dp, vertical = 11.dp),
        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
    ) {
        Box(Modifier.size(46.dp).clip(CircleShape).background(bg), Alignment.Center) {
            Icon(iconFor(claim.title, category), null, Modifier.size(22.dp), fg)
        }
        Column(Modifier.weight(1f)) {
            Text(claim.title, style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${claim.ref} · ${formatDay(claim.day)}", style = Type.small, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(formatINR(claim.netAmount), style = Type.amount)
            Text(
                when {
                    claim.approvalReversedAt != null -> "Reversed"
                    claim.revisedAt != null -> "Revised"
                    claim.isPartlyApproved -> "Part approved"
                    else -> label(claim.status)
                },
                style = Type.smallStrong, color = if (claim.isPartlyApproved) c.amber else c.of(claim.status),
            )
        }
    }
}

// ---- Messages that drop in from the top ----

class Toaster {
    data class Msg(val text: String, val bad: Boolean, val id: Long = System.nanoTime())
    var current by mutableStateOf<Msg?>(null)
    fun say(text: String) { current = Msg(text, false) }
    fun fail(text: String) { current = Msg(text, true) }
}

val LocalToaster = staticCompositionLocalOf<Toaster> { error("No Toaster") }

@Composable
fun ToastHost(t: Toaster, modifier: Modifier = Modifier) {
    val c = LocalPalette.current
    val sfx = LocalSfx.current
    var shown by remember { mutableStateOf<Toaster.Msg?>(null) }
    LaunchedEffect(t.current?.id) {
        val m = t.current ?: return@LaunchedEffect
        shown = m
        if (m.bad) sfx.play(Sound.Error, Buzz.Warn)
        delay(if (m.bad) 4200 else 2600)
        t.current = null
    }
    AnimatedVisibility(
        t.current != null, modifier.statusBarsPadding().padding(12.dp),
        enter = slideInVertically(spring(0.65f, 320f)) { -it * 2 } + fadeIn(), exit = slideOutVertically { -it * 2 } + fadeOut(),
    ) {
        val m = shown ?: return@AnimatedVisibility
        Row(
            Modifier.widthIn(max = 460.dp).clip(RoundedCornerShape(20.dp)).background(if (m.bad) Color(0xFFC4224A) else c.ink)
                .press(sound = null) { t.current = null }
                .semantics { liveRegion = LiveRegionMode.Polite }.padding(horizontal = 18.dp, vertical = 14.dp),
            Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
        ) {
            val fg = if (m.bad) Color.White else c.sky
            Icon(if (m.bad) Icons.Rounded.PriorityHigh else Icons.Rounded.Check, null, Modifier.size(20.dp), fg)
            Text(m.text, style = Type.smallStrong, color = fg)
        }
    }
}

fun statusIcon(s: ClaimStatus): ImageVector = when (s) {
    ClaimStatus.Draft -> Icons.Rounded.Edit
    ClaimStatus.Submitted -> Icons.Rounded.Schedule
    ClaimStatus.Approved -> Icons.Rounded.Check
    ClaimStatus.Rejected -> Icons.Rounded.Replay
    ClaimStatus.Paid -> Icons.Rounded.Payments
}
