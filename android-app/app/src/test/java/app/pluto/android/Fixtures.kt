package app.pluto.android

import app.pluto.android.data.Adjustment
import app.pluto.android.data.Category
import app.pluto.android.data.CategoryName
import app.pluto.android.data.Claim
import app.pluto.android.data.ClaimItem
import app.pluto.android.data.ClaimStatus
import app.pluto.android.data.Organization
import app.pluto.android.data.Payment
import app.pluto.android.data.Person
import app.pluto.android.data.Profile
import app.pluto.android.data.Snapshot
import app.pluto.android.data.orgToday

const val ME = "00000000-0000-0000-0000-000000000001"
const val OTHER = "00000000-0000-0000-0000-000000000002"

fun ago(days: Long) = orgToday().minusDays(days).toString()

fun claim(
    id: String, title: String, status: ClaimStatus, total: Long, days: Long = 1, approved: Long? = null,
    rc: Long? = null, prc: Long? = null, reversed: Boolean = false, comment: String? = null, revised: Boolean = false,
) = Claim(
    id, rc, prc, ME, title, status, total, approved ?: total.takeIf { status == ClaimStatus.Approved },
    if (revised) "${ago(0)}T06:00:00+00:00" else null, if (reversed) "${ago(0)}T06:00:00+00:00" else null,
    if (status == ClaimStatus.Draft) null else "${ago(days)}T06:00:00+00:00",
    if (status == ClaimStatus.Approved) "${ago(maxOf(0, days - 1))}T06:00:00+00:00" else null, comment, false, "${ago(days)}T05:00:00+00:00",
)

fun item(id: String, claim: String, what: String, amount: Long, cat: String?, days: Long = 1, receipt: String? = "cld:image:x.jpg", approved: Long? = null, cut: String? = null, source: String? = null) =
    ClaimItem(id, claim, ago(days), cat?.let { "cat-$it" }, what, source, amount, approved, cut, receipt, cat?.let { CategoryName(it) })

val categories = listOf("Food", "Fuel", "Hotel", "Office supplies", "Travel").map { Category("cat-$it", it, maxAmount = if (it == "Hotel") 500_000 else null) }

/** A busy, believable month for one user. */
fun sample() = Snapshot(
    ME, Profile("org", "Asha Verma", Organization("Test Organisation", "testorg")),
    claims = listOf(
        claim("c0", "Expenses", ClaimStatus.Draft, 184_000, 0),
        claim("c1", "Client visit taxi", ClaimStatus.Submitted, 124_050, 0, rc = 41),
        claim("c2", "Team lunch", ClaimStatus.Submitted, 368_000, 1, rc = 40),
        claim("c3", "Printer paper", ClaimStatus.Submitted, 64_500, 2, rc = 39),
        claim("c4", "Two nights in Pune", ClaimStatus.Approved, 480_000, 4, approved = 420_000, rc = 38, prc = 31),
        claim("c5", "Diesel, site visit", ClaimStatus.Approved, 265_000, 6, rc = 37, prc = 30),
        claim("c6", "Courier to Delhi", ClaimStatus.Rejected, 38_000, 7, rc = 36, comment = "The receipt is cut off at the bottom. Please attach the full one."),
        claim("c7", "Flight to Mumbai", ClaimStatus.Approved, 725_000, 38, rc = 20, prc = 18),
    ),
    items = listOf(
        item("i0", "c0", "Breakfast with vendor", 42_000, "Food", 0, receipt = null), item("i0b", "c0", "Airport cab", 142_000, "Travel", 0, source = "Rapid Cabs"),
        item("i1", "c1", "Client visit taxi", 124_050, "Travel", 0), item("i2", "c2", "Team lunch", 368_000, "Food", 1),
        item("i3", "c3", "Printer paper", 64_500, "Office supplies", 2), item("i4", "c4", "Two nights in Pune", 480_000, "Hotel", 4, approved = 420_000, cut = "Room service isn't covered"),
        item("i5", "c5", "Diesel, site visit", 265_000, "Fuel", 6, approved = 265_000), item("i6", "c6", "Courier to Delhi", 38_000, null, 7),
        item("i7", "c7", "Flight to Mumbai", 725_000, "Travel", 38, approved = 725_000),
    ),
    payments = listOf(Payment("p1", 12, ME, 700_000, ago(30), "UPI 4471", null, "${ago(30)}T06:00:00+00:00")),
    adjustments = listOf(Adjustment("a1", 3, ME, OTHER, 50_000, ago(12), "Shared cab", "${ago(12)}T06:00:00+00:00", Person("Asha Verma"), Person("Ravi Nair"))),
    categories = categories, syncedAt = 1,
)
