package app.pluto.android.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Receipt
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import app.pluto.android.data.Claim
import app.pluto.android.data.ClaimEvent
import app.pluto.android.data.ClaimItem
import app.pluto.android.data.ClaimRevision
import app.pluto.android.data.ClaimStatus
import app.pluto.android.data.Snapshot
import app.pluto.android.data.Store
import app.pluto.android.data.day
import app.pluto.android.data.formatDate
import app.pluto.android.data.formatINR
import app.pluto.android.data.friendly
import app.pluto.android.data.isCut
import app.pluto.android.data.isPartlyApproved
import app.pluto.android.data.netAmount
import app.pluto.android.data.receiptThreshold
import app.pluto.android.data.ref
import app.pluto.android.data.submitProblem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

private val monthName = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH)

/** True when a claim matches every word typed: title, number, category, source, note or amount. */
fun matches(c: Claim, items: List<ClaimItem>, query: String): Boolean {
    val hay = buildString {
        append(c.title, ' ', c.ref, ' ', c.claimNumber?.let { "RC-%04d".format(Locale.ROOT, it) }, ' ', formatINR(c.netAmount), ' ', c.netAmount / 100)
        items.forEach { append(' ', it.description, ' ', it.source, ' ', it.category?.name) }
    }.lowercase()
    return query.lowercase().split(' ').filter { it.isNotBlank() }.all { it in hay }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ClaimsScreen(store: Store, data: Snapshot, syncing: Boolean, onClaim: (String) -> Unit, onAdd: () -> Unit) {
    val c = LocalPalette.current
    var filter by rememberSaveable { mutableStateOf<ClaimStatus?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    val byClaim = remember(data.items) { data.items.groupBy { it.claimId } }
    val shown = remember(data.claims, byClaim, filter, query) {
        data.claims.filter { (filter == null || it.status == filter || (filter == ClaimStatus.Approved && it.status == ClaimStatus.Paid)) && matches(it, byClaim[it.id].orEmpty(), query) }
            .sortedByDescending { it.submittedAt ?: it.createdAt }
    }
    Refreshable(store) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 130.dp)) {
            item("top") {
                Column(Modifier.statusBarsPadding()) {
                    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 16.dp, top = 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                        Text("Claims", style = Type.big)
                        RoundButton(if (searching) Icons.Rounded.Close else Icons.Rounded.Search, if (searching) "Close search" else "Search claims", { searching = !searching; query = "" })
                    }
                    AnimatedVisibility(searching) {
                        Field("Search by name, number or amount", query, { query = it }, Modifier.padding(horizontal = 16.dp, vertical = 8.dp), KeyboardOptions(imeAction = ImeAction.Search))
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp), Arrangement.spacedBy(8.dp)) {
                        Chip("All", filter == null, { filter = null }, count = data.claims.size)
                        for (s in listOf(ClaimStatus.Submitted, ClaimStatus.Approved, ClaimStatus.Rejected, ClaimStatus.Draft)) {
                            val n = data.claims.count { it.status == s || (s == ClaimStatus.Approved && it.status == ClaimStatus.Paid) }
                            Chip(label(s), filter == s, { filter = s }, count = n)
                        }
                    }
                }
            }
            if (shown.isEmpty()) item("none") {
                if (data.claims.isEmpty()) Empty("No claims yet", "Everything you spend for work lands here.", action = { BigButton("Add an expense", onAdd, Modifier.padding(top = 12.dp)) })
                else if (query.isNotBlank()) Empty("Nothing matches “$query”", "Try a claim number, a category or an amount.")
                else Empty("Nothing here right now", "Claims marked “${filter?.let(::label)}” will show up in this list.")
            }
            shown.groupBy { YearMonth.from(it.day) }.forEach { (month, claims) ->
                stickyHeader(month.toString()) {
                    Row(Modifier.fillMaxWidth().background(c.sky).padding(horizontal = 20.dp, vertical = 8.dp), Arrangement.SpaceBetween) {
                        Text(monthName.format(month), style = Type.smallStrong, color = c.muted)
                        Text(formatINR(claims.sumOf { it.netAmount }), style = Type.smallStrong, color = c.muted)
                    }
                }
                items(claims, { it.id }) { ClaimRow(it, byClaim[it.id]?.firstOrNull()?.category?.name, { onClaim(it.id) }, Modifier.animateItem()) }
            }
        }
    }
}

@Composable
fun ClaimScreen(
    store: Store, data: Snapshot, id: String, onBack: () -> Unit,
    onReceipt: (String) -> Unit, onEdit: (ClaimItem) -> Unit, onAdd: () -> Unit,
) {
    val c = LocalPalette.current
    val scope = rememberCoroutineScope()
    val toaster = LocalToaster.current
    // Kept after a delete so the screen doesn't blink while it slides away.
    var last by remember { mutableStateOf<Claim?>(null) }
    val claim = data.claims.find { it.id == id } ?: last
    LaunchedEffect(claim) { last = claim }
    val items = data.items.filter { it.claimId == id }
    var busy by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<Confirm?>(null) }
    val history by produceState<Pair<List<ClaimEvent>, List<ClaimRevision>>?>(null, id, claim?.status, claim?.revisedAt, claim?.approvalReversedAt) {
        store.history(id).onSuccess { value = it }
    }
    if (claim == null) {
        Column(Modifier.fillMaxSize()) { BackBar(onBack); Empty("This claim is gone", "It may have been deleted on another device.") }
        return
    }
    fun run(done: String, leave: Boolean = false, block: suspend () -> Result<Unit>) {
        busy = true
        scope.launch {
            block().onSuccess { toaster.say(done); if (leave) onBack() }.onFailure { toaster.fail(friendly(it)) }
            busy = false
        }
    }
    val (bg, fg) = flood(claim.status)
    val draft = claim.status == ClaimStatus.Draft
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(bottomStart = 36.dp, bottomEnd = 36.dp)).background(bg)) {
                BackBar(onBack, claim.ref, container = fg.copy(alpha = 0.14f), content = fg) {
                    if (draft) RoundButton(Icons.Rounded.Delete, "Delete claim", {
                        confirm = Confirm("Delete this draft?", "Its ${items.size} ${if (items.size == 1) "expense" else "expenses"} and receipts will be gone for good.", "Delete") { run("Draft deleted", true) { store.deleteClaim(id) } }
                    }, container = fg.copy(alpha = 0.14f), content = fg)
                }
                Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 26.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(statusIcon(claim.status), null, Modifier.size(20.dp), fg)
                        Text(
                            when {
                                claim.approvalReversedAt != null -> "Approval reversed"
                                claim.autoApproved -> "Approved instantly"
                                claim.isPartlyApproved -> "Part approved"
                                claim.status == ClaimStatus.Submitted -> "Waiting for approval"
                                draft -> "Not sent yet"
                                else -> label(claim.status)
                            }, style = Type.strong, color = fg,
                        )
                    }
                    val f = formatINR(claim.netAmount)
                    Rolling(f, Type.hero.copy(fontSize = heroSize(f)), fg)
                    Text(if (draft) "${items.size} ${if (items.size == 1) "expense" else "expenses"} on the launch pad" else claim.title, style = Type.head, color = fg)
                    if (claim.netAmount != claim.total) Text("${formatINR(claim.total)} claimed", style = Type.strong, color = fg)
                    if (claim.status == ClaimStatus.Rejected && !claim.reviewComment.isNullOrBlank())
                        Text("“${claim.reviewComment}”", Modifier.padding(top = 12.dp), style = Type.body, color = fg)
                    if (claim.approvalReversedAt != null)
                        Text("Reversed on ${formatDate(claim.approvalReversedAt)}. Nothing is due for this claim.", Modifier.padding(top = 12.dp), style = Type.body, color = fg)
                }
            }
            history?.second.orEmpty().takeIf { it.isNotEmpty() }?.let { revs ->
                Text("Amount revised", Modifier.padding(start = 20.dp, top = 22.dp, bottom = 8.dp), style = Type.head)
                Panel(Modifier.padding(horizontal = 16.dp)) {
                    revs.forEach { r ->
                        Column(Modifier.padding(horizontal = 18.dp, vertical = 12.dp)) {
                            Text("${formatINR(r.oldTotal)} to ${formatINR(r.newTotal)}${if (r.reversedAt != null) " (undone)" else ""}", style = Type.strong)
                            r.lines.forEach { l -> Text("${l.description}: ${formatINR(l.old)} to ${formatINR(l.new)}. ${l.reason}", style = Type.small, color = c.muted) }
                            Text(listOfNotNull(formatDate(r.createdAt), r.comment?.ifBlank { null }).joinToString(" · "), style = Type.small, color = c.muted)
                        }
                    }
                }
            }
            Text(if (items.size == 1) "Expense" else "Expenses", Modifier.padding(start = 20.dp, top = 22.dp, bottom = 8.dp), style = Type.head)
            Panel(Modifier.padding(horizontal = 16.dp)) {
                items.forEach { item ->
                    ItemRow(
                        item, missing = draft && item.receiptPath == null && item.amount >= receiptThreshold(item.categoryId, data),
                        onReceipt = item.receiptPath?.let { { onReceipt(item.id) } }, onEdit = if (draft) ({ onEdit(item) }) else null,
                        onDelete = if (draft && items.size > 1) ({ confirm = Confirm("Delete this expense?", "${item.description}, ${formatINR(item.amount)}, and its receipt will be gone for good.", "Delete") { run("Expense deleted") { store.deleteExpense(item) } } }) else null,
                    )
                }
                if (items.isEmpty()) Text("No expenses in this claim.", Modifier.padding(20.dp), style = Type.body, color = c.muted)
                if (draft) Row(Modifier.fillMaxWidth().press(onClick = onAdd).padding(18.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Add, null, Modifier.size(22.dp), c.action)
                    Text("Add an expense", style = Type.strong, color = c.action)
                }
            }
            history?.first.orEmpty().takeIf { it.isNotEmpty() }?.let { events ->
                Text("Journey", Modifier.padding(start = 20.dp, top = 22.dp, bottom = 8.dp), style = Type.head)
                Panel(Modifier.padding(horizontal = 16.dp)) {
                    events.forEachIndexed { i, e ->
                        Row(
                            Modifier.fillMaxWidth().drawBehind {
                                val x = 28.dp.toPx(); val y = 23.dp.toPx()
                                if (i > 0) drawLine(c.line, Offset(x, 0f), Offset(x, y), 3.dp.toPx())
                                if (i < events.lastIndex) drawLine(c.line, Offset(x, y), Offset(x, size.height), 3.dp.toPx())
                                drawCircle(flood(e.toStatus).first, 7.dp.toPx(), Offset(x, y))
                            }.padding(start = 50.dp, end = 18.dp, top = 11.dp, bottom = 11.dp),
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(when (e.toStatus) { ClaimStatus.Submitted -> "Sent for approval"; ClaimStatus.Draft -> "Back to draft"; else -> label(e.toStatus) }, style = Type.strong)
                                if (!e.comment.isNullOrBlank()) Text(e.comment, style = Type.small, color = c.muted)
                                Text(listOfNotNull(formatDate(e.createdAt), e.actor?.fullName?.ifBlank { null }).joinToString(" · "), style = Type.small, color = c.muted)
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(24.dp).then(if (claim.status in listOf(ClaimStatus.Approved, ClaimStatus.Paid)) Modifier.navigationBarsPadding() else Modifier))
        }
        Box(Modifier.background(c.sky).navigationBarsPadding().padding(horizontal = 16.dp, vertical = if (claim.status in listOf(ClaimStatus.Approved, ClaimStatus.Paid)) 0.dp else 10.dp)) {
            when (claim.status) {
                ClaimStatus.Draft -> Column {
                    val problem = submitProblem(items, data)
                    if (problem != null) Text(problem, Modifier.padding(start = 6.dp, bottom = 8.dp), style = Type.smallStrong, color = c.red)
                    SlideToSend("Slide to send ${formatINR(claim.total)}", busy, problem == null, { run(if (items.size > 1) "Sent as ${items.size} claims, one for each expense" else "Sent for approval") { store.submit(id) } })
                }
                ClaimStatus.Submitted -> BigButton("Take it back to edit", {
                    confirm = Confirm("Take this claim back?", "It returns to your drafts. Send it again when it's ready.", "Take back") { run("Back in your drafts") { store.reopen(id) } }
                }, busy = busy, container = c.ink, content = c.sky)
                ClaimStatus.Rejected -> BigButton("Fix it and send again", { run("Back in your drafts. Fix it and send again.") { store.reopen(id) } }, busy = busy)
                else -> Unit
            }
        }
    }
    confirm?.let { q ->
        AlertDialog(
            { confirm = null }, containerColor = c.surface,
            title = { Text(q.title, style = Type.head) }, text = { Text(q.text, style = Type.body, color = c.muted) },
            confirmButton = { QuietButton(q.yes, { confirm = null; q.act() }, color = if (q.yes == "Delete") c.red else c.action) },
            dismissButton = { QuietButton("Cancel", { confirm = null }) },
        )
    }
}

private class Confirm(val title: String, val text: String, val yes: String, val act: () -> Unit)

@Composable
private fun ItemRow(item: ClaimItem, missing: Boolean, onReceipt: (() -> Unit)?, onEdit: (() -> Unit)?, onDelete: (() -> Unit)?) {
    val c = LocalPalette.current
    Column(Modifier.padding(18.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            Icon(iconFor(item.description, item.category?.name), null, Modifier.padding(top = 1.dp).size(22.dp), c.ink)
            Column(Modifier.weight(1f)) {
                Text(item.description, style = Type.strong)
                Text(listOfNotNull(item.category?.name ?: "Uncategorised", item.source?.ifBlank { null }, formatDate(item.date)).joinToString(" · "), style = Type.small, color = c.muted)
                if (missing) Text("Needs a receipt", style = Type.smallStrong, color = c.red)
                if (item.isCut && !item.cutReason.isNullOrBlank()) Text("Cut: ${item.cutReason}", style = Type.smallStrong, color = c.amber)
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(formatINR(if (item.isCut) item.approved!! else item.amount), style = Type.amount, color = if (item.isCut) c.amber else c.ink)
                if (item.isCut) Text(formatINR(item.amount), style = Type.small.copy(textDecoration = TextDecoration.LineThrough), color = c.muted)
            }
        }
        if (onReceipt != null || onEdit != null) Row(Modifier.padding(top = 10.dp, start = 34.dp), Arrangement.spacedBy(8.dp)) {
            if (onReceipt != null) Small(Icons.Rounded.Receipt, "Receipt", onReceipt)
            if (onEdit != null) Small(Icons.Rounded.Edit, "Edit", onEdit)
            if (onDelete != null) Small(Icons.Rounded.Delete, "Delete", onDelete)
        }
    }
}

@Composable
private fun Small(icon: androidx.compose.ui.graphics.vector.ImageVector, text: String, onClick: () -> Unit) {
    val c = LocalPalette.current
    Row(Modifier.press(onClick = onClick).clip(CircleShape).background(c.sunken).height(42.dp).padding(horizontal = 14.dp), Arrangement.spacedBy(7.dp), Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(17.dp), c.ink)
        Text(text, style = Type.smallStrong)
    }
}

// ---- Receipt viewer ----

private fun pages(f: File, pdf: Boolean): List<ImageBitmap> {
    if (!pdf) {
        val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, b)
        val o = BitmapFactory.Options().apply { inSampleSize = 1; while (maxOf(b.outWidth, b.outHeight) / inSampleSize > 4000) inSampleSize *= 2 }
        return listOf((BitmapFactory.decodeFile(f.path, o) ?: throw java.io.IOException("unreadable")).asImageBitmap())
    }
    ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
        PdfRenderer(fd).use { r ->
            return (0 until minOf(r.pageCount, 12)).map { i ->
                r.openPage(i).use { p ->
                    val w = 1400; val h = (w.toLong() * p.height / p.width).toInt().coerceIn(1, 4000)
                    Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.WHITE); p.render(this, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }.asImageBitmap()
                }
            }
        }
    }
}

@Composable
fun ReceiptScreen(store: Store, item: ClaimItem?, onBack: () -> Unit) {
    var attemptNo by remember { mutableStateOf(0) }
    val result by produceState<Result<List<ImageBitmap>>?>(null, item?.id, attemptNo) {
        value = null
        if (item == null) return@produceState
        value = store.receiptFile(item).mapCatching { f ->
            withContext(Dispatchers.IO) { pages(f, item.receiptPath.orEmpty().endsWith(".pdf", true)) }
        }
    }
    val zoom = remember { mutableStateOf(1f) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    val tf = rememberTransformableState { z, p, _ ->
        zoom.value = (zoom.value * z).coerceIn(1f, 6f)
        pan = if (zoom.value == 1f) Offset.Zero else pan + p
    }
    Box(Modifier.fillMaxSize().background(Color(0xFF06080F))) {
        val r = result
        when {
            r == null -> Planet(Modifier.align(Alignment.Center).size(110.dp))
            r.isFailure -> Column(Modifier.align(Alignment.Center).padding(32.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
                Text("The receipt didn't open", style = Type.head, color = Color.White)
                Text(friendly(r.exceptionOrNull()!!), style = Type.body, color = Color(0xFFC3CDEA), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                BigButton("Try again", { attemptNo++ }, Modifier.width(220.dp))
            }
            else -> {
                val list = r.getOrThrow()
                Box(
                    Modifier.fillMaxSize()
                        .pointerInput(Unit) { detectTapGestures(onDoubleTap = { if (zoom.value > 1f) { zoom.value = 1f; pan = Offset.Zero } else zoom.value = 2.5f }) }
                        .transformable(tf, canPan = { zoom.value > 1f })
                        .graphicsLayer { scaleX = zoom.value; scaleY = zoom.value; translationX = pan.x; translationY = pan.y },
                ) {
                    if (list.size == 1) Image(list[0], "Receipt", Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                    else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = 90.dp, bottom = 40.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        items(list) { Image(it, "Receipt page", Modifier.fillMaxWidth().aspectRatio(it.width / it.height.toFloat())) }
                    }
                }
            }
        }
        BackBar(onBack, item?.description.orEmpty(), container = Color(0x99101628), content = Color.White)
    }
}
