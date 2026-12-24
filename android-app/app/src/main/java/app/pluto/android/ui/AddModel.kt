package app.pluto.android.ui

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.pluto.android.PlutoApp
import app.pluto.android.data.ClaimItem
import app.pluto.android.data.ExpenseInput
import app.pluto.android.data.Paise
import app.pluto.android.data.PendingExpense
import app.pluto.android.data.ReceiptFile
import app.pluto.android.data.Snapshot
import app.pluto.android.data.attempt
import app.pluto.android.data.formatINR
import app.pluto.android.data.friendly
import app.pluto.android.data.missingField
import app.pluto.android.data.orgToday
import app.pluto.android.data.parseAmount
import app.pluto.android.data.prepareReceipt
import app.pluto.android.data.receiptThreshold
import app.pluto.android.data.rupees
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.Sound
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.File
import java.time.LocalDate
import java.util.UUID

sealed interface Receipt {
    data object None : Receipt
    data object Preparing : Receipt
    data class Uploading(val file: ReceiptFile, val progress: Float) : Receipt
    /** [file] is null for a receipt the expense already had before editing. */
    data class Ready(val file: ReceiptFile?, val claimId: String, val path: String) : Receipt
    data class Failed(val file: ReceiptFile?, val why: String) : Receipt
}

/**
 * The expense being typed. A receipt starts uploading the moment it is picked, so by the time the
 * amount is in, saving is instant. Everything survives the phone closing the app halfway.
 */
class AddModel(app: Application) : AndroidViewModel(app) {
    private val pluto = app as PlutoApp
    private val store get() = pluto.store
    private val prefs get() = pluto.prefs

    private var userId = ""
    private var itemId = UUID.randomUUID().toString()
    var editing by mutableStateOf<ClaimItem?>(null); private set
    var amount by mutableStateOf(""); private set
    var categoryId by mutableStateOf<String?>(null); private set
    var note by mutableStateOf(""); private set
    var source by mutableStateOf(""); private set
    var date by mutableStateOf<LocalDate>(orgToday()); private set
    var receipt by mutableStateOf<Receipt>(Receipt.None); private set
    var saving by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null)
    /** Set once saved: which claim it went into, and how much it was. */
    var saved by mutableStateOf<Pair<String, Paise>?>(null); private set
    private var active = false
    private var upload: Job? = null
    private var incoming: Uri? = null

    /** Something would be lost by leaving: anything typed on a new expense, any change on an existing one. */
    val dirty get() = editing?.let {
        parseAmount(amount) != it.amount || categoryId != it.categoryId || note != it.description || source != it.source.orEmpty() ||
            date.toString() != it.date || (receipt as? Receipt.Ready)?.path != it.receiptPath || receipt is Receipt.Failed
    } ?: (amount.isNotEmpty() || note.isNotEmpty() || source.isNotEmpty() || receipt != Receipt.None)
    val value: Paise? get() = parseAmount(amount)

    fun hasUnfinished(uid: String) = prefs.pending?.let { it.userId == uid && it.file != null } == true

    /** Something shared from another app; picked up when the add screen opens. */
    fun shared(uri: Uri) { incoming = uri }

    fun begin(uid: String) {
        if (!active || editing != null || saved != null || userId != uid) {
            reset(uid)
            val p = prefs.pending?.takeIf { it.userId == uid }
            if (p != null) restore(p)
            else categoryId = prefs.recentCategories.firstOrNull { id -> store.data?.categories?.any { it.id == id } == true }
        }
        active = true
        incoming?.let { incoming = null; pick(it) }
    }

    fun edit(uid: String, item: ClaimItem) {
        reset(uid)
        active = true
        editing = item
        itemId = item.id
        amount = rupees(item.amount).removeSuffix(".00")
        categoryId = item.categoryId
        note = item.description
        source = item.source.orEmpty()
        date = LocalDate.parse(item.date)
        receipt = item.receiptPath?.let { Receipt.Ready(null, item.claimId, it) } ?: Receipt.None
    }

    private fun reset(uid: String) {
        upload?.cancel(); upload = null
        userId = uid; itemId = UUID.randomUUID().toString(); editing = null
        amount = ""; note = ""; source = ""; categoryId = null; date = orgToday()
        receipt = Receipt.None; saving = false; error = null; saved = null
    }

    private fun restore(p: PendingExpense) {
        itemId = p.itemId; amount = p.amount; categoryId = p.categoryId; note = p.note; source = p.source
        date = LocalDate.parse(p.date)
        val f = p.file?.let(::File)?.takeIf { it.exists() } ?: return
        val rf = ReceiptFile(f, p.mime ?: "image/jpeg")
        if (p.receiptPath != null && p.claimId != null) receipt = Receipt.Ready(rf, p.claimId, p.receiptPath) else send(rf)
    }

    fun key(k: Char) {
        val next = app.pluto.android.data.typeKey(amount, k)
        pluto.sfx.run { if (next == amount) buzz(Buzz.Warn) else key(k) }
        amount = next; error = null; remember()
    }

    fun clearAmount() { amount = ""; pluto.sfx.play(Sound.Back, Buzz.Click); remember() }
    fun pickCategory(id: String) { categoryId = if (categoryId == id) null else id; error = null; remember() }
    fun setNoteText(v: String) { note = v; remember() }
    fun setSourceText(v: String) { source = v; remember() }
    fun pickDate(d: LocalDate) { date = d; error = null; remember() }

    private fun remember() {
        if (editing != null || saved != null) return
        val r = receipt
        val f = when (r) { is Receipt.Uploading -> r.file; is Receipt.Ready -> r.file; is Receipt.Failed -> r.file; else -> null }
        prefs.pending = if (!dirty) null else PendingExpense(
            userId, itemId, amount, categoryId, note, source, date.toString(), f?.file?.path, f?.mime,
            (r as? Receipt.Ready)?.claimId, (r as? Receipt.Ready)?.path, System.currentTimeMillis(),
        )
    }

    // ---- Receipt ----

    fun pick(uri: Uri) {
        dropCurrent()
        receipt = Receipt.Preparing
        error = null
        upload = viewModelScope.launch {
            attempt { prepareReceipt(getApplication(), uri) }.fold(
                { pluto.sfx.play(Sound.Attach, Buzz.Click); send(it) },
                { receipt = Receipt.Failed(null, friendly(it)); pluto.sfx.play(Sound.Error, Buzz.Warn) },
            )
        }
    }

    private fun send(f: ReceiptFile) {
        receipt = Receipt.Uploading(f, 0f)
        remember()
        val id = itemId
        // A fresh name for every upload, so replacing a receipt never overwrites the saved one.
        val uploadId = UUID.randomUUID().toString()
        upload = viewModelScope.launch {
            attempt {
                val claim = editing?.claimId ?: store.ensureDraft()
                claim to store.uploadReceipt(claim, uploadId, f.file, f.mime) { p ->
                    viewModelScope.launch { (receipt as? Receipt.Uploading)?.let { if (it.file == f && p > it.progress) receipt = it.copy(progress = p) } }
                }
            }.fold(
                { (claim, path) -> if (id == itemId) { receipt = Receipt.Ready(f, claim, path); remember() } },
                { receipt = Receipt.Failed(f, friendly(it)); remember() },
            )
        }
    }

    fun retryReceipt() { (receipt as? Receipt.Failed)?.let { r -> if (r.file != null) send(r.file) else receipt = Receipt.None } }

    fun removeReceipt() { dropCurrent(); receipt = Receipt.None; remember() }

    /** Stops an upload, and deletes one that already went up (never the receipt already saved). */
    private fun dropCurrent() {
        upload?.cancel(); upload = null
        val r = receipt
        if (r is Receipt.Ready && r.file != null) store.dropReceipt(r.claimId, r.path)
        when (r) { is Receipt.Uploading -> r.file; is Receipt.Ready -> r.file; is Receipt.Failed -> r.file; else -> null }?.file?.delete()
    }

    fun discard() { dropCurrent(); if (editing == null) prefs.pending = null; reset(userId); active = false }

    fun finish() { reset(userId); active = false }

    // ---- Saving ----

    /** What still stands in the way of saving, or null. */
    fun blocker(s: Snapshot): String? {
        val v = value ?: return "Enter an amount"
        val cat = s.categories.find { it.id == categoryId }
        val limit = receiptThreshold(categoryId, s)
        return when {
            cat?.maxAmount != null && v > cat.maxAmount -> "${cat.name} allows ${formatINR(cat.maxAmount)} at most"
            receipt is Receipt.None && v >= limit -> "Add a receipt (needed from ${formatINR(limit)})"
            receipt is Receipt.Failed -> "Fix the receipt first"
            receipt is Receipt.Preparing -> "Reading the receipt"
            receipt is Receipt.Uploading -> "Uploading receipt, ${((receipt as Receipt.Uploading).progress * 100).toInt()}%"
            else -> missingField(categoryId, note, source, s)
        }
    }

    fun save(s: Snapshot) {
        val v = value ?: return
        if (saving || blocker(s) != null) return
        if (date > orgToday() && s.profile.org?.allowFutureDates != true) { error = "The expense date can't be in the future."; return }
        saving = true; error = null
        val r = receipt as? Receipt.Ready
        val old = editing
        val input = ExpenseInput(
            itemId, old?.claimId ?: r?.claimId, v, date, categoryId,
            note.trim().ifEmpty { s.categories.find { it.id == categoryId }?.name ?: "Expense" }, source.trim().ifEmpty { null }, r?.path,
        )
        viewModelScope.launch {
            val done = if (old == null) store.addExpense(input) else store.updateExpense(input, old.receiptPath)
            done.fold(
                { claimId ->
                    categoryId?.let { id -> prefs.recentCategories = listOf(id) + prefs.recentCategories.filter { it != id } }
                    r?.file?.file?.delete()
                    if (old == null) prefs.pending = null
                    pluto.sfx.play(Sound.Added, Buzz.Success)
                    saved = claimId to v
                },
                { error = friendly(it); pluto.sfx.play(Sound.Error, Buzz.Warn) },
            )
            saving = false
        }
    }
}
