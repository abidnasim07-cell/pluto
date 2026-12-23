package app.pluto.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ContentCut
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshState
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.pluto.android.data.ClaimStatus
import app.pluto.android.data.Snapshot
import app.pluto.android.data.Store
import app.pluto.android.data.balance
import app.pluto.android.data.formatINR
import app.pluto.android.data.friendly
import app.pluto.android.data.greeting
import app.pluto.android.data.netAmount
import app.pluto.android.data.orgToday
import app.pluto.android.data.recap
import app.pluto.android.data.recentlyCut
import app.pluto.android.data.ref
import app.pluto.android.data.submitProblem
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.launch
import java.time.LocalTime
import java.time.YearMonth
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.abs

/** Pull down and the planet comes out to fetch the news. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Refreshable(store: Store, content: @Composable () -> Unit) {
    val scope = rememberCoroutineScope()
    val toaster = LocalToaster.current
    val sfx = LocalSfx.current
    var pulling by remember { mutableStateOf(false) }
    val state: PullToRefreshState = rememberPullToRefreshState()
    PullToRefreshBox(
        pulling, {
            pulling = true
            sfx.play(Sound.Refresh, Buzz.Click)
            scope.launch { store.sync().onFailure { toaster.fail(friendly(it)) }; pulling = false }
        },
        Modifier.fillMaxSize(), state,
        indicator = {
            val p = state.distanceFraction
            if (p > 0.02f || pulling) Planet(
                Modifier.align(Alignment.TopCenter).statusBarsPadding().size(54.dp).graphicsLayer {
                    translationY = (p.coerceAtMost(1.4f) * 62.dp.toPx()) - 54.dp.toPx() * (1 - p.coerceAtMost(1f))
                    val s = p.coerceIn(0f, 1f); scaleX = s; scaleY = s
                },
                spin = pulling, turn = p * 320f,
            )
        },
    ) { content() }
}

fun initials(name: String): String = name.split(' ', '.', '@').filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "?" }

/** How big the figure can be before it runs off a narrow phone. */
fun heroSize(text: String) = when { text.length <= 7 -> 76.sp; text.length <= 9 -> 64.sp; text.length <= 11 -> 54.sp; else -> 44.sp }

@Composable
fun HomeScreen(
    store: Store, data: Snapshot, syncing: Boolean, error: String?,
    onClaim: (String) -> Unit, onAll: () -> Unit, onRecap: () -> Unit, onAdd: () -> Unit, onYou: () -> Unit,
) {
    val c = LocalPalette.current
    val scope = rememberCoroutineScope()
    val toaster = LocalToaster.current
    val waiting = remember(data.claims) { data.claims.filter { it.status == ClaimStatus.Submitted } }
    val bal = remember(data) { balance(data) }
    val draft = remember(data.claims) { data.claims.firstOrNull { it.status == ClaimStatus.Draft && it.total > 0 } }
    val back = remember(data.claims) { data.claims.filter { it.status == ClaimStatus.Rejected } }
    val cuts = remember(data.claims) { recentlyCut(data.claims).take(3) }
    val categories = remember(data.items) { data.items.associate { it.claimId to it.category?.name } }
    val month = YearMonth.from(orgToday())
    val recap = remember(data.items, month) { recap(data, month) }
    var sending by remember { mutableStateOf(false) }
    val list = rememberLazyListState()

    // The figure climbs from the last one seen, so money landing is something you watch happen.
    var shown by remember { mutableStateOf(0L) }
    LaunchedEffect(bal.due) { shown = bal.due }

    Refreshable(store) {
        LazyColumn(Modifier.fillMaxSize(), list, PaddingValues(bottom = 130.dp)) {
            item("hero") {
                Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(c.skyDeep, c.sky)))) {
                    OrbitField(
                        waiting, { onClaim(it.id) },
                        Modifier.fillMaxWidth().padding(top = 178.dp).height(330.dp).graphicsLayer {
                            if (list.firstVisibleItemIndex == 0) { translationY = list.firstVisibleItemScrollOffset * 0.35f }
                        },
                        radius = (LocalConfiguration.current.screenWidthDp * 0.262f).coerceIn(80f, 118f), cx = 0.55f, cy = 0.50f,
                    )
                    Column(Modifier.statusBarsPadding().padding(horizontal = 20.dp)) {
                        Row(Modifier.fillMaxWidth().padding(top = 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                            val first = data.profile.fullName.orEmpty().trim().substringBefore(' ')
                            Text(greeting(LocalTime.now().hour) + if (first.isEmpty()) "" else ", $first", Modifier.weight(1f), style = Type.head, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Box(
                                Modifier.size(46.dp).press(onClick = onYou).semantics { contentDescription = "Your account" }.clip(CircleShape).background(c.ink),
                                Alignment.Center,
                            ) { Text(initials(data.profile.fullName.orEmpty()), style = Type.smallStrong, color = c.sky) }
                        }
                        Spacer(Modifier.height(18.dp))
                        Text(if (bal.due < 0) "Advance with you" else "Coming to you", style = Type.strong, color = c.muted)
                        val figure = formatINR(abs(shown))
                        Rolling(figure, Type.hero.copy(fontSize = heroSize(formatINR(abs(bal.due)))), c.ink, Modifier.offset(x = (-2).dp))
                    }
                    Text(
                        when {
                            waiting.isEmpty() -> "Nothing waiting for approval"
                            waiting.size == 1 -> "1 claim in orbit, ${formatINR(waiting.sumOf { it.total })} waiting"
                            else -> "${waiting.size} claims in orbit, ${formatINR(waiting.sumOf { it.total })} waiting"
                        },
                        Modifier.align(Alignment.BottomStart).padding(start = 20.dp, bottom = 14.dp), style = Type.smallStrong, color = c.muted,
                    )
                }
            }
            if (error != null) item("offline") {
                Row(Modifier.padding(horizontal = 20.dp, vertical = 8.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                    Icon(Icons.Rounded.CloudOff, null, Modifier.size(19.dp), c.amber)
                    Text("Showing your last saved figures. $error", style = Type.small, color = c.amber)
                }
            }
            if (draft != null) item("draft") {
                val items = data.items.filter { it.claimId == draft.id }
                val problem = submitProblem(items, data)
                Panel(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).animateItem()) {
                    Column(Modifier.press { onClaim(draft.id) }.padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 14.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("On the launch pad", style = Type.head)
                                Text(problem ?: "${items.size} ${if (items.size == 1) "expense" else "expenses"}, ready to go", style = Type.small, color = if (problem != null) c.red else c.muted)
                            }
                            Text(formatINR(draft.total), style = Type.title.copy(fontSize = 26.sp))
                        }
                    }
                    SlideToSend("Slide to send", sending, problem == null, {
                        sending = true
                        scope.launch {
                            store.submit(draft.id).onSuccess { toaster.say(if (items.size > 1) "Sent as ${items.size} claims, one for each expense" else "Sent for approval") }
                                .onFailure { toaster.fail(friendly(it)) }
                            sending = false
                        }
                    }, Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp))
                }
            }
            items(back, { "back-${it.id}" }) { cl -> Notice(Color(0xFFC4224A), Color.White, Icons.Rounded.Replay, "${cl.title} came back", cl.reviewComment?.ifBlank { null } ?: "Open it to fix and send again.", { onClaim(cl.id) }, Modifier.animateItem()) }
            items(cuts, { "cut-${it.id}" }) { cl ->
                Notice(Color(0xFFFFA25C), Color(0xFF0E1630), Icons.Rounded.ContentCut, "${formatINR(cl.netAmount)} of ${formatINR(cl.total)} approved", "${cl.ref}, ${cl.title}. See why.", { onClaim(cl.id) }, Modifier.animateItem())
            }
            if (recap.count > 0) item("recap") {
                Row(
                    Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().press(sound = Sound.Select, onClick = onRecap)
                        .clip(RoundedCornerShape(28.dp)).background(Brush.linearGradient(listOf(Color(0xFFF0572F), Color(0xFFD92F5B)))).padding(20.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Your ${month.month.getDisplayName(TextStyle.FULL, Locale.ENGLISH)} so far", style = Type.head, color = Color.White)
                        Text("${formatINR(recap.total)} across ${recap.count} ${if (recap.count == 1) "expense" else "expenses"}", style = Type.strong, color = Color.White)
                    }
                    Icon(Icons.AutoMirrored.Rounded.ArrowForward, null, Modifier.size(24.dp), Color.White)
                }
            }
            item("recent") {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 16.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                    Text("Recent", style = Type.head)
                    if (data.claims.isNotEmpty()) QuietButton("See all", onAll, color = c.action)
                }
            }
            if (data.claims.isEmpty()) item("empty") {
                Empty("Your first claim is a photo away", "Snap a receipt, type the amount, and slide it off.", action = { BigButton("Add an expense", onAdd, Modifier.padding(top = 12.dp)) })
            }
            else items(data.claims.filter { it.id != draft?.id }.take(6), { it.id }) { ClaimRow(it, categories[it.id], { onClaim(it.id) }, Modifier.animateItem()) }
        }
    }
}

@Composable
private fun Notice(bg: Color, fg: Color, icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().press(onClick = onClick).clip(RoundedCornerShape(24.dp)).background(bg).padding(18.dp),
        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(24.dp), fg)
        Column(Modifier.weight(1f)) {
            Text(title, style = Type.strong, color = fg)
            Text(text, style = Type.small, color = fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}
