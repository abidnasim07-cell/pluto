package app.pluto.android

import app.pluto.android.data.*
import app.pluto.android.ui.grouped
import app.pluto.android.ui.matches
import app.pluto.android.ui.passwordProblem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth

class RulesTest {
    @Test fun `login ids are users, emails are admins`() {
        assertEquals(LoginKind.User, loginKind("asha@testorg"))
        assertEquals(LoginKind.User, loginKind(" asha@testorg.pluto-login.app "))
        assertEquals(LoginKind.Admin, loginKind("boss@company.com"))
        for (bad in listOf("", "asha", "@org", "asha@", "a b@org", "a@b@c.com", "a@b.")) assertNull(bad, loginKind(bad))
    }

    @Test fun `only plain users may use the app`() {
        assertTrue(mayUseApp(listOf("employee")))
        for (r in listOf("approver", "admin", "super_admin")) {
            assertFalse(mayUseApp(listOf(r)))
            assertFalse(mayUseApp(listOf("employee", r)))
        }
        assertFalse("an account whose role can't be read stays out", mayUseApp(emptyList()))
    }

    @Test fun `rupees are grouped the Indian way`() {
        assertEquals("₹0", formatINR(0))
        assertEquals("₹999", formatINR(99_900))
        assertEquals("₹1,000", formatINR(100_000))
        assertEquals("₹1,24,850.75", formatINR(12_485_075))
        assertEquals("₹12,34,56,789.05", formatINR(12_345_678_905))
        assertEquals("−₹50.50", formatINR(-5_050))
        assertEquals("1,24,850.", grouped("124850."))
        assertEquals("0", grouped(""))
    }

    @Test fun `amounts parse exactly, within the server's limits`() {
        assertEquals(125_050L, parseAmount("₹1,250.5"))
        assertEquals(29L, parseAmount("0.29"))
        assertEquals(1_00L, parseAmount("1."))
        for (bad in listOf("", "0", "0.00", ".", "1.234", "abc", "-5", "10000000", "99999999999")) assertNull(bad, parseAmount(bad))
        assertEquals("1250.50", rupees(125_050))
        assertEquals("0.05", rupees(5))
    }

    @Test fun `the keypad only builds amounts that make sense`() {
        fun type(s: String) = s.fold("") { a, k -> typeKey(a, k) }
        assertEquals("120.45", type("120.459"))
        assertEquals("0.5", type(".5"))
        assertEquals("7", type("07"))
        assertEquals("1.2", type("1.2."))
        assertEquals("1234567", type("12345678"))
        assertEquals("12", type("123<"))
        assertEquals("", type("<"))
    }

    @Test fun `due follows the ledger`() {
        val b = balance(sample())
        // 4,200 after the cut + 2,650 + 7,250; paid 7,000 minus 500 passed to a colleague
        assertEquals(1_410_000L, b.approved)
        assertEquals(650_000L, b.paid)
        assertEquals(760_000L, b.due)
    }

    @Test fun `a reversed approval counts for nothing`() {
        val s = Snapshot(ME, Profile(), listOf(claim("x", "X", ClaimStatus.Approved, 100_000, reversed = true)), payments = emptyList())
        assertEquals(0L, balance(s).due)
    }

    @Test fun `someone else's rows never count`() {
        val s = sample().let { it.copy(payments = it.payments + it.payments[0].copy(id = "z", employeeId = OTHER)) }
        assertEquals(650_000L, balance(s).paid)
    }

    @Test fun `a draft must follow the receipt and cap rules`() {
        val s = sample()
        assertNull(submitProblem(s.items.filter { it.claimId == "c0" }, s))
        assertEquals("Add at least one expense first.", submitProblem(emptyList(), s))
        assertEquals("One expense still needs a receipt.", submitProblem(listOf(item("a", "c0", "x", 50_000, "Food", receipt = null)), s))
        assertNull(submitProblem(listOf(item("a", "c0", "x", 49_999, "Food", receipt = null)), s))
        assertEquals("Hotel allows at most ₹5,000 per expense.", submitProblem(listOf(item("a", "c0", "x", 500_100, "Hotel")), s))
        val strict = s.copy(categories = s.categories.map { if (it.name == "Food") it.copy(receiptThreshold = 0) else it })
        assertEquals("One expense still needs a receipt.", submitProblem(listOf(item("a", "c0", "x", 100, "Food", receipt = null)), strict))
    }

    @Test fun `news covers approvals, returns and payments once`() {
        val old = sample()
        val now = old.copy(
            claims = old.claims.map { when (it.id) { "c1" -> it.copy(status = ClaimStatus.Approved, approved = 100_000); "c2" -> it.copy(status = ClaimStatus.Rejected); else -> it } },
            payments = old.payments + Payment("p2", 13, ME, 200_000, ago(0), null, "December", "${ago(0)}T06:00:00+00:00"),
        )
        val n = newsBetween(old, now)
        assertEquals(listOf(News.Kind.PaidOut to 200_000L, News.Kind.Approved to 100_000L, News.Kind.SentBack to 368_000L), n.map { it.kind to it.amount })
        assertTrue(newsBetween(now, now).isEmpty())
    }

    @Test fun `recap adds up a month and skips returned claims`() {
        val day = LocalDate.of(2026, 11, 5)
        val s = sample().let { b -> b.copy(items = listOf("c2" to 100L, "c2" to 300L, "c6" to 5_000L).mapIndexed { i, (c, a) -> item("$i", c, "x", a, if (i == 0) "Food" else "Fuel").copy(date = day.toString()) }) }
        val r = recap(s, YearMonth.of(2026, 11))
        assertEquals(400L, r.total)
        assertEquals(listOf("Fuel" to 300L, "Food" to 100L), r.byCategory)
        assertEquals(day, r.busiestDay)
        assertEquals(400L, recap(s, YearMonth.of(2026, 12)).previousTotal)
    }

    @Test fun `today is India's today`() {
        assertEquals(LocalDate.of(2026, 12, 24), orgToday(Instant.parse("2026-12-23T18:31:00Z")))
        assertEquals(LocalDate.of(2026, 12, 23), orgToday(Instant.parse("2026-12-23T18:29:00Z")))
    }

    @Test fun `search finds claims by number, words and amount`() {
        val s = sample(); val c = s.claims.first { it.id == "c4" }; val i = s.items.filter { it.claimId == "c4" }
        for (q in listOf("prc-0031", "RC-0038", "pune hotel", "4200", "₹4,200")) assertTrue(q, matches(c, i, q))
        assertFalse(matches(c, i, "pune fuel"))
    }

    @Test fun `password rules match the website`() {
        assertNull(passwordProblem("oldpass12", "newpass12", "newpass12"))
        assertEquals("The new password needs at least 8 characters.", passwordProblem("a", "short", "short"))
        assertEquals("The new passwords don't match.", passwordProblem("a", "newpass12", "newpass13"))
    }

    @Test fun mandatoryFieldsStopASend() {
        val s = sample().let { it.copy(profile = it.profile.copy(org = it.profile.org!!.copy(requiredFields = listOf("category", "description", "source")))) }
        assertEquals(null, missingField(null, "", null, sample()))
        assertEquals("Choose a category", missingField(null, "Lunch", "Cafe", s))
        for (d in listOf("", " ", "Expense", "food")) assertEquals("Add a description", missingField("cat-Food", d, "Cafe", s))
        assertEquals("Add a source", missingField("cat-Food", "Lunch", " ", s))
        assertEquals(null, missingField("cat-Food", "Lunch", "Cafe", s))
        val one = listOf(item("x", "c0", "Lunch", 10_000, "Food"))
        assertEquals("Add a source before sending.", submitProblem(one, s))
        assertEquals(null, submitProblem(one, sample()))
    }
}
