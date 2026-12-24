package app.pluto.android.data

import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.abs

/** The money and claim rules, matching the website (src/lib/reimbursement.ts and ledger.ts). */

val OrgZone: ZoneId = ZoneId.of("Asia/Kolkata")

/** Today in India: the same "today" the database checks expense dates against. */
fun orgToday(now: Instant = Instant.now()): LocalDate = now.atZone(OrgZone).toLocalDate()

// ---- Login ----

enum class LoginKind { User, Admin }

/** name@orgcode is a user, an email address is an admin, anything else is neither. */
fun loginKind(input: String): LoginKind? {
    val v = input.trim()
    if (v.any { it.isWhitespace() }) return null
    if (Regex("^[^@]+@[^@]+\\.pluto-login\\.app$", RegexOption.IGNORE_CASE).matches(v)) return LoginKind.User
    val at = v.indexOf('@')
    if (at > 0 && at < v.length - 1 && !v.substring(at + 1).contains('.')) return LoginKind.User
    return if (Regex("^[^@]+@[^@]+\\.[^@.]+$").matches(v)) LoginKind.Admin else null
}

/** Only accounts whose one role is "employee" may use this app. No readable role means no entry. */
fun mayUseApp(roles: List<String>): Boolean = roles.isNotEmpty() && roles.all { it == "employee" }

// ---- Money ----

/** 12485075 -> "₹1,24,850.75". Whole rupees leave the paise out. */
fun formatINR(paise: Paise): String {
    val p = abs(paise)
    val whole = (p / 100).toString()
    val head = whole.dropLast(3)
    val grouped = if (head.isEmpty()) whole
    else head.reversed().chunked(2).joinToString(",").reversed() + "," + whole.takeLast(3)
    val frac = p % 100
    return (if (paise < 0) "−" else "") + "₹" + grouped + if (frac > 0) ".%02d".format(Locale.ROOT, frac) else ""
}

/** Typed rupees to paise, or null when it is not an amount the server accepts. */
fun parseAmount(input: String): Paise? {
    val s = input.replace(Regex("[₹,\\s]"), "")
    if (!Regex("^\\d+(\\.\\d{0,2})?$").matches(s)) return null
    val (w, f) = s.split('.').let { it[0] to (it.getOrNull(1) ?: "") }
    if (w.length > 9) return null
    val p = w.toLong() * 100 + f.padEnd(2, '0').toLong()
    return p.takeIf { it > 0 && it < 1_000_000_000L }
}

/** What pressing a keypad key does to the typed amount. "<" is backspace. */
fun typeKey(current: String, key: Char): String = when {
    key == '<' -> current.dropLast(1)
    key == '.' -> if ('.' in current) current else current.ifEmpty { "0" } + "."
    '.' in current -> if (current.substringAfter('.').length >= 2) current else current + key
    current == "0" -> key.toString()
    current.length >= 7 -> current
    else -> current + key
}

// ---- Claims ----

val Claim.isApproved get() = status == ClaimStatus.Approved || status == ClaimStatus.Paid

/** What counts for a claim: the approved amount once approved, nothing if that was reversed. */
val Claim.netAmount: Paise
    get() = when {
        !isApproved -> total
        approvalReversedAt != null -> 0
        else -> approved ?: total
    }

val Claim.isPartlyApproved get() = isApproved && approved != null && approved < total

val Claim.ref: String
    get() = postedNumber?.let { "PRC-%04d".format(Locale.ROOT, it) }
        ?: claimNumber?.let { "RC-%04d".format(Locale.ROOT, it) } ?: "Draft"

val Claim.day: LocalDate get() = localDate(submittedAt ?: createdAt)

val ClaimItem.isCut get() = approved != null && approved < amount

data class Balance(val approved: Paise, val paid: Paise) {
    /** Positive: still owed to the person. Negative: they hold an advance. */
    val due: Paise get() = approved - paid
}

/** Due = approved - paid, with adjustments moving paid money between people. Same as the ledger. */
fun balance(s: Snapshot): Balance {
    val approved = s.claims.filter { it.userId == s.userId && it.isApproved }.sumOf { it.netAmount }
    val paid = s.payments.filter { it.employeeId == s.userId }.sumOf { it.amount } +
        s.adjustments.sumOf { a ->
            (if (a.toUser == s.userId) a.amount else 0) - (if (a.fromUser == s.userId) a.amount else 0)
        }
    return Balance(approved, paid)
}

fun receiptThreshold(categoryId: String?, s: Snapshot): Paise =
    s.categories.find { it.id == categoryId }?.receiptThreshold ?: s.profile.org?.receiptThreshold ?: 50_000

fun isRequired(field: String, s: Snapshot) = field in s.profile.org?.requiredFields.orEmpty()

/**
 * What the organisation asks for that this expense misses, in words, or null. An empty description is
 * saved as the category name (or "Expense"), so one that only repeats that counts as missing, as in
 * missing_required_field() in the database.
 */
fun missingField(categoryId: String?, description: String, source: String?, s: Snapshot): String? {
    val words = description.trim().lowercase()
    val category = s.categories.find { it.id == categoryId }?.name?.trim()?.lowercase()
    return when {
        isRequired("category", s) && categoryId == null -> "Choose a category"
        isRequired("description", s) && (words.isEmpty() || words == "expense" || words == category) -> "Add a description"
        isRequired("source", s) && source.isNullOrBlank() -> "Add a source"
        else -> null
    }
}

/** Why a draft can't be sent yet, or null when it can. Mirrors submit_claim() in the database. */
fun submitProblem(items: List<ClaimItem>, s: Snapshot): String? {
    if (items.isEmpty()) return "Add at least one expense first."
    val missing = items.count { it.receiptPath == null && it.amount >= receiptThreshold(it.categoryId, s) }
    if (missing > 0) return if (missing == 1) "One expense still needs a receipt." else "$missing expenses still need a receipt."
    for (i in items) {
        val c = s.categories.find { it.id == i.categoryId } ?: continue
        if (c.maxAmount != null && i.amount > c.maxAmount)
            return "${c.name} allows at most ${formatINR(c.maxAmount)} per expense."
    }
    for (i in items) missingField(i.categoryId, i.description, i.source, s)?.let {
        return if (items.size == 1) "$it before sending." else "$it ${if (it.endsWith("category")) "for" else "to"} every expense before sending."
    }
    return null
}

/** Claims cut or revised in the last 30 days, newest first. */
fun recentlyCut(claims: List<Claim>, now: Instant = Instant.now()): List<Claim> {
    fun at(c: Claim) = c.revisedAt ?: c.reviewedAt.takeIf { c.isPartlyApproved }
    val since = now.minusSeconds(30L * 86_400)
    return claims.filter { c -> c.isApproved && at(c)?.let { instant(it) >= since } == true }
        .sortedByDescending { instant(at(it)!!) }
}

/** What changed between two syncs that the person will want to hear about. */
fun newsBetween(old: Snapshot, new: Snapshot): List<News> {
    val before = old.claims.associateBy { it.id }
    val paidBefore = old.payments.mapTo(HashSet()) { it.id }
    val claims = new.claims.mapNotNull { c ->
        val was = before[c.id]?.status ?: return@mapNotNull null
        when {
            was != ClaimStatus.Submitted -> null
            c.isApproved && c.netAmount > 0 -> News(News.Kind.Approved, c.id, c.title, c.netAmount)
            c.status == ClaimStatus.Rejected -> News(News.Kind.SentBack, c.id, c.title, c.total)
            else -> null
        }
    }
    val paid = new.payments.filter { it.id !in paidBefore && it.employeeId == new.userId }
        .map { News(News.Kind.PaidOut, it.id, it.note?.ifBlank { null } ?: "Reimbursement", it.amount) }
    return paid + claims
}

// ---- Money in and out ----

data class MoneyLine(
    val id: String, val at: Instant, val title: String, val sub: String,
    val amount: Paise, val isAdjustment: Boolean,
)

fun moneyLines(s: Snapshot): List<MoneyLine> {
    val pays = s.payments.filter { it.employeeId == s.userId }.map { p ->
        MoneyLine(
            p.id, instant(p.createdAt), p.note?.ifBlank { null } ?: "Reimbursement",
            listOfNotNull("PAY-%04d".format(Locale.ROOT, p.number), formatDate(p.paidOn), p.reference?.ifBlank { null }).joinToString(" · "),
            p.amount, false,
        )
    }
    val adj = s.adjustments.filter { it.fromUser == s.userId || it.toUser == s.userId }.map { a ->
        val got = a.toUser == s.userId
        MoneyLine(
            a.id, instant(a.createdAt),
            if (got) "From ${a.from?.display ?: "another user"}" else "To ${a.to?.display ?: "another user"}",
            listOfNotNull("ADJ-%04d".format(Locale.ROOT, a.number), formatDate(a.adjustedOn), a.note?.ifBlank { null }).joinToString(" · "),
            if (got) a.amount else -a.amount, true,
        )
    }
    return (pays + adj).sortedByDescending { it.at }
}

// ---- Month recap ----

data class Recap(
    val month: YearMonth,
    val total: Paise,
    val count: Int,
    val byCategory: List<Pair<String, Paise>>,
    val biggest: ClaimItem?,
    val busiestDay: LocalDate?,
    val previousTotal: Paise,
)

/** What the person spent in a month, by expense date. Sent-back claims are left out. */
fun recap(s: Snapshot, month: YearMonth): Recap {
    val dropped = s.claims.filter { it.status == ClaimStatus.Rejected }.mapTo(HashSet()) { it.id }
    fun of(m: YearMonth) = s.items.filter { it.claimId !in dropped && YearMonth.from(LocalDate.parse(it.date)) == m }
    val items = of(month)
    return Recap(
        month, items.sumOf { it.amount }, items.size,
        items.groupBy { it.category?.name ?: "Uncategorised" }.map { (k, v) -> k to v.sumOf { it.amount } }
            .sortedByDescending { it.second },
        items.maxByOrNull { it.amount },
        items.groupBy { it.date }.filter { it.value.size > 1 }.maxByOrNull { it.value.size }?.key?.let(LocalDate::parse),
        of(month.minusMonths(1)).sumOf { it.amount },
    )
}

// ---- Dates ----

fun instant(v: String): Instant = runCatching { OffsetDateTime.parse(v).toInstant() }.getOrDefault(Instant.EPOCH)
fun localDate(v: String): LocalDate =
    if (v.length == 10) LocalDate.parse(v) else instant(v).atZone(OrgZone).toLocalDate()

private val dayMonth = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
private val dayMonthYear = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)

fun formatDate(v: String): String = formatDay(localDate(v))
fun formatDay(d: LocalDate, today: LocalDate = orgToday()): String = when {
    d == today -> "Today"
    d == today.minusDays(1) -> "Yesterday"
    d.year == today.year -> dayMonth.format(d)
    else -> dayMonthYear.format(d)
}

fun greeting(hour: Int): String = when (hour) {
    in 5..11 -> "Good morning"
    in 12..16 -> "Good afternoon"
    in 17..21 -> "Good evening"
    else -> "Hello"
}
