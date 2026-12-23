package app.pluto.android.ui

import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Backspace
import androidx.compose.material.icons.rounded.CalendarToday
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.PhotoCamera
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.pluto.android.PlutoApp
import app.pluto.android.data.ReceiptFile
import app.pluto.android.data.Snapshot
import app.pluto.android.data.formatDay
import app.pluto.android.data.formatINR
import app.pluto.android.data.friendly
import app.pluto.android.data.orgToday
import app.pluto.android.data.submitProblem
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.ZoneOffset

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddScreen(app: PlutoApp, m: AddModel, data: Snapshot, startCamera: Boolean, cameraStarted: () -> Unit, onClose: () -> Unit, onReview: (String) -> Unit) {
    val c = LocalPalette.current
    val sfx = LocalSfx.current
    val focus = LocalFocusManager.current
    var camera by remember { mutableStateOf(false) }
    var askDiscard by remember { mutableStateOf(false) }
    var pickDate by remember { mutableStateOf(false) }
    var typing by remember { mutableStateOf(false) }
    val photo = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { it?.let(m::pick) }
    val pdf = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let(m::pick) }
    val gallery = { photo.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }

    LaunchedEffect(startCamera) { if (startCamera) { camera = true; cameraStarted() } }

    fun close() { if (m.dirty && m.saved == null) askDiscard = true else { m.finish(); onClose() } }
    BackHandler(!camera) { close() }

    val short = LocalConfiguration.current.screenHeightDp < 700
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(c.skyDeep, c.sky)))) {
        AnimatedContent(m.saved, label = "saved") { saved ->
            if (saved != null) {
                SavedScreen(app, data, saved.first, saved.second, m.editing != null,
                    onAnother = { m.finish(); m.begin(data.userId) }, onDone = { m.finish(); onClose() }, onReview = { m.finish(); onReview(saved.first) })
                return@AnimatedContent
            }
            Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                    RoundButton(Icons.Rounded.Close, "Close", ::close, sound = Sound.Back)
                    Text(if (m.editing != null) "Edit expense" else "New expense", style = Type.head)
                    Row(
                        Modifier.press { pickDate = true }.semantics { contentDescription = "Expense date, ${formatDay(m.date)}" }
                            .clip(CircleShape).background(c.surface).height(46.dp).padding(horizontal = 14.dp),
                        Arrangement.spacedBy(7.dp), Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Rounded.CalendarToday, null, Modifier.size(16.dp), c.ink)
                        Text(formatDay(m.date), style = Type.smallStrong)
                    }
                }
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), Arrangement.SpaceEvenly) {
                    val text = "₹" + grouped(m.amount)
                    Box(Modifier.fillMaxWidth().padding(vertical = if (short) 0.dp else 10.dp), Alignment.Center) {
                        Rolling(text, Type.hero.copy(fontSize = when { short -> 52.sp; text.length <= 7 -> 84.sp; text.length <= 9 -> 70.sp; else -> 56.sp }), if (m.amount.isEmpty()) c.muted.copy(alpha = 0.55f) else c.ink)
                    }
                    ReceiptSlot(m.receipt, { focus.clearFocus(); camera = true }, gallery, { pdf.launch(arrayOf("application/pdf", "image/*")) }, m::retryReceipt, m::removeReceipt)
                    val recent = remember { app.prefs.recentCategories }
                    val cats = remember(data.categories) { data.categories.sortedBy { x -> recent.indexOf(x.id).let { if (it < 0) 99 else it } } }
                    LazyRow(Modifier.padding(top = 14.dp), contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(cats, { it.id }) { Chip(it.name, it.id == m.categoryId, { m.pickCategory(it.id) }, icon = categoryIcon(it.name)) }
                    }
                    Row(Modifier.padding(16.dp, 12.dp, 16.dp, 8.dp), Arrangement.spacedBy(8.dp)) {
                        val kb = KeyboardOptions(KeyboardCapitalization.Sentences, imeAction = ImeAction.Done)
                        val act = KeyboardActions { focus.clearFocus() }
                        Field("Note (optional)", m.note, m::setNoteText, Modifier.weight(1.35f), kb, act, onFocus = { typing = it })
                        Field("Source (optional)", m.source, m::setSourceText, Modifier.weight(1f), kb, act, maxLength = 120, onFocus = { typing = it })
                    }
                }
                AnimatedVisibility(!typing, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) { Keypad(m::key, m::clearAmount, if (short) 44.dp else 56.dp) }
                val block = m.blocker(data)
                Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 12.dp, top = 4.dp)) {
                    AnimatedVisibility(m.error != null) { Text(m.error.orEmpty(), Modifier.fillMaxWidth().padding(bottom = 10.dp), style = Type.smallStrong, color = c.red, textAlign = TextAlign.Center) }
                    BigButton(
                        block ?: if (m.editing != null) "Save changes" else "Save ${formatINR(m.value ?: 0)}",
                        { focus.clearFocus(); m.save(data) }, enabled = block == null, busy = m.saving, sound = null,
                    )
                }
            }
        }
        AnimatedVisibility(camera, enter = fadeIn(), exit = fadeOut()) {
            CameraScreen({ camera = false }, { camera = false; m.pick(it) }, { camera = false; gallery() })
        }
    }

    if (askDiscard) AlertDialog(
        { askDiscard = false }, containerColor = c.surface,
        title = { Text(if (m.editing != null) "Leave without saving?" else "Throw this expense away?", style = Type.head) },
        text = { Text(if (m.editing != null) "Your changes won't be kept." else "The amount and receipt you added will be gone.", style = Type.body, color = c.muted) },
        confirmButton = { QuietButton(if (m.editing != null) "Leave" else "Throw away", { askDiscard = false; m.discard(); onClose() }, color = c.red) },
        dismissButton = { QuietButton("Keep going", { askDiscard = false }) },
    )
    if (pickDate) {
        val future = data.profile.org?.allowFutureDates == true
        val st = rememberDatePickerState(
            m.date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long) = future || !Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC).toLocalDate().isAfter(orgToday())
                override fun isSelectableYear(year: Int) = future || year <= orgToday().year
            },
        )
        DatePickerDialog({ pickDate = false }, confirmButton = {
            QuietButton("Set date", {
                st.selectedDateMillis?.let { m.pickDate(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }
                pickDate = false; sfx.play(Sound.Select, Buzz.Click)
            }, color = c.action)
        }, dismissButton = { QuietButton("Cancel", { pickDate = false }) }) { DatePicker(st, showModeToggle = false) }
    }
}

/** What has been typed, with Indian commas, keeping a half-typed decimal as it is. */
fun grouped(typed: String): String {
    if (typed.isEmpty()) return "0"
    val whole = typed.substringBefore('.')
    val g = formatINR((whole.toLongOrNull() ?: 0) * 100).removePrefix("₹")
    return if ('.' in typed) g + "." + typed.substringAfter('.') else g
}

@Composable
private fun Keypad(onKey: (Char) -> Unit, onClear: () -> Unit, height: androidx.compose.ui.unit.Dp) {
    val c = LocalPalette.current
    Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), Arrangement.spacedBy(6.dp)) {
        for (row in listOf("123", "456", "789", ".0<")) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
            for (k in row) {
                val src = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
                val pop = remember { Animatable(0f) }
                val scope = rememberCoroutineScope()
                Box(
                    Modifier.weight(1f).height(height)
                        .drawBehind {
                            val r = androidx.compose.ui.geometry.CornerRadius(18.dp.toPx())
                            drawRoundRect(c.surface.copy(alpha = 0.62f), cornerRadius = r)
                            if (pop.value > 0) drawRoundRect(c.action.copy(alpha = 0.30f * pop.value), cornerRadius = r)
                        }
                        .combinedClickable(src, null, onLongClick = { if (k == '<') onClear() }) {
                            onKey(k)
                            scope.launch { pop.snapTo(1f); pop.animateTo(0f, androidx.compose.animation.core.tween(260)) }
                        }
                        .semantics { if (k == '<') contentDescription = "Delete last digit" }
                        .graphicsLayer { val s = 1f + 0.22f * pop.value; scaleX = s; scaleY = s },
                    Alignment.Center,
                ) {
                    if (k == '<') Icon(Icons.AutoMirrored.Rounded.Backspace, null, Modifier.size(24.dp), c.ink)
                    else Text(k.toString(), style = Type.title.copy(fontSize = 27.sp))
                }
            }
        }
    }
}

@Composable
private fun ReceiptSlot(r: Receipt, onCamera: () -> Unit, onGallery: () -> Unit, onPdf: () -> Unit, onRetry: () -> Unit, onRemove: () -> Unit) {
    val c = LocalPalette.current
    AnimatedContent(r == Receipt.None, Modifier.padding(horizontal = 16.dp), label = "receipt") { none ->
        if (none) Row(Modifier.height(76.dp), Arrangement.spacedBy(8.dp)) {
            Row(
                Modifier.weight(1f).height(76.dp).press(buzz = Buzz.Click, onClick = onCamera).clip(RoundedCornerShape(24.dp)).background(c.ink).padding(horizontal = 8.dp),
                Arrangement.spacedBy(9.dp, Alignment.CenterHorizontally), Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.PhotoCamera, null, Modifier.size(26.dp), c.sky)
                Text(if (LocalConfiguration.current.screenWidthDp < 350) "Snap" else "Snap receipt", style = Type.button, color = c.sky, maxLines = 1, softWrap = false)
            }
            Side(Icons.Rounded.Image, "Photos", onGallery)
            Side(Icons.Rounded.PictureAsPdf, "PDF", onPdf)
        }
        else Row(
            Modifier.fillMaxWidth().height(76.dp).clip(RoundedCornerShape(24.dp)).background(c.surface).drawBehind {
                val p = (r as? Receipt.Uploading)?.progress ?: 0f
                if (p > 0) drawRect(c.haze.copy(alpha = 0.35f), size = Size(size.width * p, size.height))
            }.padding(start = 10.dp, end = 8.dp),
            Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
        ) {
            val file = when (r) { is Receipt.Uploading -> r.file; is Receipt.Ready -> r.file; is Receipt.Failed -> r.file; else -> null }
            Thumb(file)
            Column(Modifier.weight(1f)) {
                Text(
                    when (r) {
                        is Receipt.Preparing -> "Reading receipt"
                        is Receipt.Uploading -> "Uploading ${(r.progress * 100).toInt()}%"
                        is Receipt.Ready -> "Receipt attached"
                        is Receipt.Failed -> "Receipt didn't upload"
                        else -> ""
                    }, style = Type.strong, color = when (r) { is Receipt.Ready -> c.green; is Receipt.Failed -> c.red; else -> c.ink },
                )
                if (r is Receipt.Failed) Text(r.why, style = Type.small, color = c.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (r is Receipt.Failed) RoundButton(Icons.Rounded.Replay, "Try again", onRetry, container = c.sunken)
            RoundButton(Icons.Rounded.Close, "Remove receipt", onRemove, container = c.sunken, sound = Sound.Back)
        }
    }
}

@Composable
private fun Side(icon: ImageVector, label: String, onClick: () -> Unit) {
    val c = LocalPalette.current
    Column(Modifier.size(66.dp, 76.dp).press(onClick = onClick).clip(RoundedCornerShape(24.dp)).background(c.surface), Arrangement.Center, Alignment.CenterHorizontally) {
        Icon(icon, null, Modifier.size(24.dp), c.ink)
        Text(label, style = Type.small)
    }
}

@Composable
private fun Thumb(file: ReceiptFile?) {
    val c = LocalPalette.current
    val bmp by produceState<ImageBitmap?>(null, file) {
        value = file?.takeIf { it.mime.startsWith("image/") }?.let { f ->
            withContext(Dispatchers.IO) { BitmapFactory.decodeFile(f.file.path, BitmapFactory.Options().apply { inSampleSize = 8 })?.asImageBitmap() }
        }
    }
    val s by animateFloatAsState(if (file != null) 1f else 0.7f, Bouncy, label = "thumb")
    Box(Modifier.size(56.dp).scale(s).clip(RoundedCornerShape(16.dp)).background(c.sunken), Alignment.Center) {
        val b = bmp
        if (b != null) Image(b, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Icon(if (file?.mime == "application/pdf") Icons.Rounded.PictureAsPdf else Icons.Rounded.Image, null, tint = c.muted)
    }
}

@Composable
private fun SavedScreen(app: PlutoApp, data: Snapshot, claimId: String, amount: Long, edited: Boolean, onAnother: () -> Unit, onDone: () -> Unit, onReview: () -> Unit) {
    val c = LocalPalette.current
    val scope = rememberCoroutineScope()
    val toaster = LocalToaster.current
    var sending by remember { mutableStateOf(false) }
    val items = data.items.filter { it.claimId == claimId }
    val total = items.sumOf { it.amount }
    val problem = submitProblem(items, data)
    val pop = remember { Animatable(0.4f) }
    LaunchedEffect(Unit) { pop.animateTo(1f, Bouncy) }
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), Arrangement.Center, Alignment.CenterHorizontally) {
            Box(contentAlignment = Alignment.Center) {
                Planet(Modifier.size(210.dp).scale(pop.value))
                Box(Modifier.align(Alignment.BottomEnd).padding(18.dp).size(56.dp).scale(pop.value).clip(CircleShape).background(Color(0xFF087A52)), Alignment.Center) {
                    Icon(Icons.Rounded.Check, null, Modifier.size(32.dp), Color.White)
                }
            }
            Spacer(Modifier.height(10.dp))
            Text(if (edited) "Changes saved" else "${formatINR(amount)} is in", style = Type.big, textAlign = TextAlign.Center)
            Text(
                "Your draft holds ${items.size} ${if (items.size == 1) "expense" else "expenses"}, ${formatINR(total)} in all.",
                Modifier.padding(top = 6.dp), style = Type.body, color = c.muted, textAlign = TextAlign.Center,
            )
            if (problem != null) Text(problem, Modifier.padding(top = 6.dp), style = Type.smallStrong, color = c.red, textAlign = TextAlign.Center)
        }
        SlideToSend("Slide to send", sending, problem == null, {
            sending = true
            scope.launch {
                app.store.submit(claimId).onSuccess { toaster.say(if (items.size > 1) "Sent as ${items.size} claims, one for each expense" else "Sent for approval"); onDone() }
                    .onFailure { toaster.fail(friendly(it)); sending = false }
            }
        }, Modifier.widthIn(max = 480.dp))
        Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(4.dp)) {
            QuietButton("Add another", onAnother, enabled = !sending)
            QuietButton("Review", onReview, enabled = !sending)
            QuietButton("Later", onDone, enabled = !sending)
        }
    }
}
