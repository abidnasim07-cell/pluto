package app.pluto.android.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CurrencyRupee
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.pluto.android.data.ClaimStatus
import app.pluto.android.data.News
import app.pluto.android.data.Snapshot
import app.pluto.android.data.Store
import app.pluto.android.data.balance
import app.pluto.android.data.formatDate
import app.pluto.android.data.formatINR
import app.pluto.android.data.moneyLines
import app.pluto.android.data.orgToday
import app.pluto.android.data.recap
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.launch
import java.time.YearMonth
import java.time.format.TextStyle
import java.util.Locale

/** Where every rupee stands: approved, paid, still coming, and each payment behind it. */
@Composable
fun MoneyScreen(store: Store, data: Snapshot, syncing: Boolean, onRecap: () -> Unit) {
    val c = LocalPalette.current
    val lines = remember(data) { moneyLines(data) }
    val b = remember(data) { balance(data) }
    val part by animateFloatAsState(if (b.approved > 0) (b.paid.toFloat() / b.approved).coerceIn(0f, 1f) else 0f, spring(0.8f, 60f), label = "paid")
    Refreshable(store) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 130.dp)) {
            item("head") {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(bottomStart = 36.dp, bottomEnd = 36.dp)).background(Color(0xFF087A52)).statusBarsPadding().padding(20.dp)) {
                    Text("Paid to you", Modifier.padding(top = 6.dp), style = Type.strong, color = Color.White)
                    val f = formatINR(b.paid)
                    Rolling(f, Type.hero.copy(fontSize = heroSize(f)), Color.White, Modifier.offset(x = (-2).dp))
                    Spacer(Modifier.height(16.dp))
                    Box(Modifier.fillMaxWidth().height(18.dp).clip(CircleShape).background(Color(0x40FFFFFF))) {
                        Box(Modifier.fillMaxWidth(part).fillMaxHeight().clip(CircleShape).background(Color(0xFFFFF1E2)))
                    }
                    Row(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 4.dp), Arrangement.SpaceBetween) {
                        Column {
                            Text("Approved in all", style = Type.small, color = Color.White)
                            Text(formatINR(b.approved), style = Type.amount, color = Color.White)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(if (b.due < 0) "Advance with you" else "Still coming", style = Type.small, color = Color.White)
                            Text(formatINR(kotlin.math.abs(b.due)), style = Type.amount, color = Color.White)
                        }
                    }
                }
            }
            item("t") {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 16.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                    Text("Payments", style = Type.head)
                    if (data.items.isNotEmpty()) QuietButton("Month recap", onRecap, color = c.action)
                }
            }
            if (lines.isEmpty()) item("none") { Empty("No payments yet", "When your organisation pays you back, you'll see it here first.") }
            items(lines, { it.id }) { l ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 11.dp).animateItem(), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
                    Box(Modifier.size(46.dp).clip(CircleShape).background(if (l.isAdjustment) c.sunken else Color(0xFF087A52)), Alignment.Center) {
                        Icon(if (l.isAdjustment) Icons.Rounded.SwapHoriz else Icons.Rounded.CurrencyRupee, null, Modifier.size(22.dp), if (l.isAdjustment) c.ink else Color.White)
                    }
                    Column(Modifier.weight(1f)) {
                        Text(l.title, style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(l.sub, style = Type.small, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Text((if (l.amount > 0) "+" else "") + formatINR(l.amount), style = Type.amount, color = if (l.amount > 0) c.green else c.amber)
                }
            }
        }
    }
}

// ---- The month, told as a short story ----

@Composable
fun RecapScreen(data: Snapshot, onClose: () -> Unit) {
    val sfx = LocalSfx.current
    val thisMonth = YearMonth.from(orgToday())
    // Early in a month there may be nothing yet: tell last month's story instead.
    val r = remember(data) { recap(data, thisMonth).takeIf { it.count > 0 } ?: recap(data, thisMonth.minusMonths(1)) }
    val name = r.month.month.getDisplayName(TextStyle.FULL, Locale.ENGLISH)
    val cards = remember(r) {
        buildList<Triple<Color, Color, @Composable ColumnScope.() -> Unit>> {
            add(Triple(Color(0xFF2532E2), Color.White, {
                Text("In $name you spent", style = Type.head)
                Count(r.total)
                Text("across ${r.count} ${if (r.count == 1) "expense" else "expenses"}.", style = Type.head)
                if (r.previousTotal > 0) {
                    val d = r.total - r.previousTotal
                    Text(if (d == 0L) "The same as the month before." else "${formatINR(kotlin.math.abs(d))} ${if (d > 0) "more" else "less"} than the month before.", Modifier.padding(top = 18.dp), style = Type.body)
                }
            }))
            if (r.byCategory.isNotEmpty()) add(Triple(Color(0xFFFFA25C), Color(0xFF0E1630), {
                Text("Most of it went on", style = Type.head)
                Text(r.byCategory.first().first, style = Type.big)
                Spacer(Modifier.height(18.dp))
                r.byCategory.take(5).forEachIndexed { i, (n, v) -> Bar(n, v, v.toFloat() / r.byCategory.first().second, i) }
            }))
            r.biggest?.let { b ->
                add(Triple(Color(0xFFC4224A), Color.White, {
                    Text("The big one", style = Type.head)
                    Count(b.amount)
                    Text(b.description, style = Type.title)
                    Text(listOfNotNull(b.category?.name, formatDate(b.date)).joinToString(" · "), Modifier.padding(top = 6.dp), style = Type.body)
                }))
            }
            add(Triple(Color(0xFF087A52), Color.White, {
                val ids = data.items.filter { YearMonth.from(java.time.LocalDate.parse(it.date)) == r.month }.map { it.claimId }.toSet()
                val claims = data.claims.filter { it.id in ids }
                val ok = claims.count { it.status == ClaimStatus.Approved || it.status == ClaimStatus.Paid }
                val wait = claims.count { it.status == ClaimStatus.Submitted }
                Text("So far", style = Type.head)
                Text(if (ok == claims.size && ok > 0) "Every claim approved." else "$ok approved,\n$wait in orbit.", style = Type.big)
                val left = claims.count { it.status == ClaimStatus.Draft }
                Text(if (left > 0) "There's a draft on the launch pad. Slide it off." else "Nothing left to send.", Modifier.padding(top = 14.dp), style = Type.body)
            }))
        }
    }
    var page by remember { mutableIntStateOf(0) }
    var held by remember { mutableStateOf(false) }
    val progress = remember { Animatable(0f) }
    fun go(to: Int) {
        if (to >= cards.size) onClose() else if (to >= 0) { sfx.play(Sound.Select, Buzz.Tick, rate = 1f + to * 0.12f); page = to }
    }
    LaunchedEffect(page) { progress.snapTo(0f) }
    LaunchedEffect(page, held) {
        if (held) return@LaunchedEffect
        progress.animateTo(1f, tween(((1f - progress.value) * 6500).toInt(), easing = LinearEasing))
        if (page < cards.lastIndex) go(page + 1)
    }
    val still = LocalStill.current
    val (bg, fg, body) = cards[page]
    val bgA by androidx.compose.animation.animateColorAsState(bg, tween(380), label = "bg")
    Box(
        Modifier.fillMaxSize().background(bgA)
            .semantics { contentDescription = "Month recap, page ${page + 1} of ${cards.size}"; onClick("Next") { go(page + 1); true } }
            .pointerInput(cards.size) {
                detectTapGestures(
                    onPress = { held = true; tryAwaitRelease(); held = false },
                    onLongPress = {}, onTap = { if (it.x < size.width * 0.32f) go(page - 1) else go(page + 1) },
                )
            },
    ) {
        Planet(Modifier.align(Alignment.BottomEnd).offset(110.dp, 90.dp).size(390.dp), turn = page * 70f + 120f)
        Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(20.dp)) {
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
                cards.indices.forEach { i ->
                    Box(Modifier.weight(1f).height(5.dp).clip(CircleShape).background(fg.copy(alpha = 0.3f))) {
                        Box(Modifier.fillMaxHeight().fillMaxWidth(if (i < page) 1f else if (i == page) progress.value else 0f).background(fg))
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 14.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Text("$name ${r.month.year}", style = Type.strong, color = fg)
                RoundButton(Icons.Rounded.Close, "Close recap", onClose, container = fg.copy(alpha = 0.16f), content = fg, sound = Sound.Back)
            }
            androidx.compose.runtime.key(page) {
                val inn = remember { Animatable(if (still) 1f else 0f) }
                LaunchedEffect(Unit) { inn.animateTo(1f, spring(0.75f, 180f)) }
                androidx.compose.runtime.CompositionLocalProvider(androidx.compose.material3.LocalContentColor provides fg) {
                    Column(Modifier.padding(top = 44.dp).graphicsLayer { alpha = inn.value.coerceIn(0f, 1f); translationY = (1 - inn.value) * 60.dp.toPx() }, content = body)
                }
            }
        }
    }
}

@Composable
private fun Count(v: Long) {
    var shown by remember { mutableStateOf(0L) }
    LaunchedEffect(v) { shown = v }
    val f = formatINR(shown)
    Rolling(f, Type.hero.copy(fontSize = heroSize(formatINR(v))), androidx.compose.material3.LocalContentColor.current)
}

@Composable
private fun Bar(name: String, v: Long, part: Float, i: Int) {
    val still = LocalStill.current
    val w = remember { Animatable(if (still) part else 0f) }
    LaunchedEffect(Unit) { kotlinx.coroutines.delay(140L * i); w.animateTo(part, spring(0.7f, 120f)) }
    val fg = androidx.compose.material3.LocalContentColor.current
    Column(Modifier.fillMaxWidth(0.86f).padding(vertical = 5.dp)) {
        Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
            Text(name, Modifier.weight(1f), style = Type.strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(formatINR(v), style = Type.amount)
        }
        Box(Modifier.padding(top = 4.dp).fillMaxWidth(w.value.coerceIn(0.03f, 1f)).height(12.dp).clip(CircleShape).background(fg))
    }
}

// ---- What happened while the person was away ----

@Composable
fun NewsOverlay(news: List<News>, onDone: () -> Unit, onOpen: (String) -> Unit) {
    val sfx = LocalSfx.current
    val scope = rememberCoroutineScope()
    val good = news.filter { it.kind != News.Kind.SentBack }
    val paid = news.filter { it.kind == News.Kind.PaidOut }
    val lead = paid.ifEmpty { good.ifEmpty { news } }
    val kind = lead.first().kind
    val pop = remember { Animatable(0f) }
    val away = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        when (kind) {
            News.Kind.PaidOut -> sfx.play(Sound.Money, Buzz.Success)
            News.Kind.Approved -> sfx.play(Sound.Approved, Buzz.Success)
            News.Kind.SentBack -> sfx.play(Sound.Error, Buzz.Warn)
        }
        pop.animateTo(1f, spring(0.6f, 160f))
    }
    val (bg, fg) = if (kind == News.Kind.SentBack) flood(ClaimStatus.Rejected) else flood(ClaimStatus.Approved)
    fun leave(then: () -> Unit) { scope.launch { away.animateTo(1f, tween(200)); then() } }
    androidx.activity.compose.BackHandler { leave(onDone) }
    Box(Modifier.fillMaxSize().graphicsLayer { alpha = (pop.value * 2).coerceIn(0f, 1f) * (1 - away.value); translationY = away.value * 80.dp.toPx() }.background(bg).pointerInput(Unit) { detectTapGestures {} }) {
        Burst(kind != News.Kind.SentBack)
        Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Column(Modifier.weight(1f), Arrangement.Center, Alignment.CenterHorizontally) {
                Planet(Modifier.size(200.dp).scale(0.4f + 0.6f * pop.value))
                Spacer(Modifier.height(14.dp))
                Text(when (kind) { News.Kind.PaidOut -> "You've been paid"; News.Kind.Approved -> "Approved"; News.Kind.SentBack -> "Sent back to you" }, style = Type.head, color = fg)
                var shown by remember { mutableStateOf(0L) }
                val total = lead.sumOf { it.amount }
                LaunchedEffect(Unit) { kotlinx.coroutines.delay(160); shown = total }
                Rolling(formatINR(shown), Type.hero.copy(fontSize = heroSize(formatINR(total))), fg)
                news.take(4).forEach {
                    Text(
                        "${it.title}, ${formatINR(it.amount)}" + if (it.kind != kind) when (it.kind) { News.Kind.Approved -> " approved"; News.Kind.PaidOut -> " paid"; News.Kind.SentBack -> " sent back" } else "",
                        Modifier.padding(top = 4.dp), style = Type.body, color = fg, textAlign = TextAlign.Center,
                    )
                }
                if (news.size > 4) Text("and ${news.size - 4} more", Modifier.padding(top = 4.dp), style = Type.body, color = fg)
            }
            BigButton(if (kind == News.Kind.PaidOut) "See my money" else "Open claim", { leave { onOpen(lead.first().id) } }, container = fg, content = bg)
            QuietButton("Close", { leave(onDone) }, color = fg)
        }
    }
}

/** Receipts-turned-confetti, thrown once from the planet. */
@Composable
private fun Burst(on: Boolean) {
    if (!on || LocalStill.current) return
    val t = remember { Animatable(0f) }
    LaunchedEffect(Unit) { t.animateTo(1f, tween(2600, easing = LinearEasing)) }
    val bits = remember { val r = java.util.Random(4); List(64) { floatArrayOf(r.nextFloat() * 6.283f, 0.35f + r.nextFloat(), r.nextFloat() * 720 - 360, 6f + r.nextFloat() * 9, r.nextInt(4).toFloat()) } }
    val cols = listOf(Color(0xFFFFF1E2), Color(0xFFFFA25C), Color(0xFFF0572F), Color(0xFF9DBBFF))
    androidx.compose.foundation.Canvas(Modifier.fillMaxSize()) {
        val s = t.value * 2.6f
        val o = androidx.compose.ui.geometry.Offset(size.width / 2, size.height * 0.34f)
        for (b in bits) {
            val v = b[1] * 420.dp.toPx(); val drag = 1 - kotlin.math.exp(-2.2f * s)
            val at = o + androidx.compose.ui.geometry.Offset(kotlin.math.cos(b[0]) * v * drag, kotlin.math.sin(b[0]) * v * drag * 0.8f + 150.dp.toPx() * s * s * 0.55f)
            val w = b[3].dp.toPx()
            rotate(b[2] * s, at) { drawRect(cols[b[4].toInt()].copy(alpha = (2.4f - s).coerceIn(0f, 1f)), at, androidx.compose.ui.geometry.Size(w * 0.62f, w)) }
        }
    }
}
