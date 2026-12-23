package app.pluto.android

import app.pluto.android.data.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.ConcurrentLinkedQueue

/** The sign-in rules and syncing, against a stand-in server. */
class StoreTest {
    @get:Rule val tmp = TemporaryFolder()
    private val server = MockWebServer()
    private val seen = ConcurrentLinkedQueue<String>()
    private var roles = """[{"role":"employee"}]"""
    private var validToken = "t1"
    private var renewStatus = 200
    private var override: (RecordedRequest) -> MockResponse? = { null }
    private var claims = "[]"

    private class Memory(var s: Session? = null) : SessionStore {
        override fun load() = s
        override fun save(session: Session?) { s = session }
    }
    private val memory = Memory()

    private fun ok(body: String) = MockResponse(200, body = body)

    @Before fun start() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.url.encodedPath
                val q = request.url.query.orEmpty()
                seen += "${request.method} $path $q"
                override(request)?.let { return it }
                if (path == "/auth/v1/token" && "refresh_token" in q) {
                    if (renewStatus != 200) return MockResponse(renewStatus, body = """{"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}""")
                    validToken = "t2"; return ok(session("t2"))
                }
                if (path == "/auth/v1/token") return if ("right-password" in request.body!!.utf8()) ok(session("t1"))
                else MockResponse(400, body = """{"error_code":"invalid_credentials","msg":"Invalid login credentials"}""")
                if (path == "/rest/v1/rpc/resolve_login") return ok(""""asha@testorg.pluto-login.app"""")
                if (path == "/auth/v1/logout") return MockResponse(204)
                if (request.headers["Authorization"] != "Bearer $validToken") return MockResponse(401, body = """{"code":"PGRST301","message":"JWT expired"}""")
                return when (path.removePrefix("/rest/v1/")) {
                    "user_roles" -> ok(roles)
                    "profiles" -> ok("""[{"id":"$ME","org_id":"o","full_name":"Asha","organizations":{"name":"T","org_code":"testorg","receipt_threshold":500,"auto_approve_limit":0,"allow_future_dates":null}}]""")
                    "claims" -> ok(claims)
                    else -> ok("[]")
                }
            }
        }
        server.start()
    }
    @After fun stop() = server.close()

    private fun session(token: String, expiresAt: Long = System.currentTimeMillis() / 1000 + 3600) =
        """{"access_token":"$token","refresh_token":"r-$token","expires_in":3600,"expires_at":$expiresAt,"user":{"id":"$ME","email":"asha@testorg.pluto-login.app"}}"""

    private val cache get() = File(tmp.root, "snapshot.json")
    private fun store() = Store(Api(server.url("").toString().trimEnd('/'), "k", server.url("").toString().trimEnd('/'), memory), cache, File(tmp.root, "r"), CoroutineScope(SupervisorJob() + Dispatchers.IO))
    private fun signedIn(token: String = "t1") { memory.s = AppJson.decodeFromString(Session.serializer(), session(token)) }
    private fun claimJson(status: String) = """[{"id":"c1","user_id":"$ME","title":"Taxi","status":"$status","total_amount":1250.5,"approved_amount":null,"claim_number":4,"created_at":"2026-12-01T05:00:00+00:00"}]"""

    @Test fun `a user gets in and their data loads`() = runBlocking {
        claims = claimJson("submitted")
        val s = store()
        assertTrue(s.signIn("asha@testorg", "right-password").isSuccess)
        assertTrue(s.sync().isSuccess)
        assertEquals(125_050L, s.data!!.claims.single().total)
        assertNotNull(memory.s)
        assertTrue(cache.exists())
        assertEquals("a fresh start shows the saved copy", 1, store().data!!.claims.size)
    }

    @Test fun `every admin role is turned away and nothing is kept`() = runBlocking {
        for (r in listOf("approver", "admin", "super_admin")) {
            roles = """[{"role":"$r"}]"""; seen.clear()
            val s = store()
            s.signIn("boss@company.com", "right-password")
            assertEquals(r, Gate.AdminBlocked, s.state.value.gate)
            assertNull(memory.s)
            assertTrue("signed out on the server too", seen.any { "/auth/v1/logout" in it })
            assertFalse("no claims were ever asked for", seen.any { "/rest/v1/claims" in it })
        }
    }

    @Test fun `an unreadable role keeps the person out`() = runBlocking {
        override = { if (it.url.encodedPath.endsWith("user_roles")) MockResponse(500, body = "{}") else null }
        val s = store()
        assertTrue(s.signIn("asha@testorg", "right-password").isFailure)
        assertNull(memory.s)
        assertEquals(Gate.SignedOut, s.state.value.gate)
    }

    @Test fun `a user made admin later is locked out at the next sync`() = runBlocking {
        signedIn()
        val s = store()
        assertTrue(s.sync().isSuccess)
        roles = """[{"role":"admin"}]"""
        s.sync()
        assertEquals(Gate.AdminBlocked, s.state.value.gate)
        assertNull(memory.s)
        assertFalse(cache.exists())
    }

    @Test fun `a wrong password says so plainly`() = runBlocking {
        val r = store().signIn("asha@testorg", "nope")
        assertEquals("That password doesn't match this login ID.", friendly(r.exceptionOrNull()!!))
    }

    @Test fun `an expired token is renewed once for all calls`() = runBlocking {
        signedIn("old")
        val s = store()
        assertTrue(s.sync().isSuccess)
        assertEquals("t2", memory.s!!.accessToken)
        assertEquals(1, seen.count { "refresh_token" in it })
    }

    @Test fun `an ended sign-in goes back to the sign-in screen`() = runBlocking {
        signedIn("old"); renewStatus = 400
        val s = store()
        s.sync()
        assertEquals(Gate.SignedOut, s.state.value.gate)
        assertNull(memory.s)
    }

    @Test fun `a server hiccup never signs anyone out`() = runBlocking {
        signedIn()
        val s = store()
        assertTrue(s.sync().isSuccess)
        override = { MockResponse(503, body = "") }
        assertTrue(s.sync().isFailure)
        assertNotNull(memory.s)
        assertNotNull("the last figures stay on screen", s.data)
        assertNotNull(s.state.value.error)
    }

    @Test fun `long histories load past one page`() = runBlocking {
        signedIn()
        fun page(n: Int, from: Int) = (0 until n).joinToString(",", "[", "]") { """{"id":"i${from + it}","claim_id":"c","expense_date":"2026-12-01","description":"x","amount":1}""" }
        override = { r -> if (r.url.encodedPath.endsWith("claim_items")) ok(if (r.url.queryParameter("offset") == "0") page(1000, 0) else page(3, 1000)) else null }
        val s = store(); s.sync()
        assertEquals(1003, s.data!!.items.size)
    }

    private val input = ExpenseInput("i1", "c1", 125_050, orgToday(), null, "Taxi", null, null)

    @Test fun `saving twice after a lost answer is still one success`() = runBlocking {
        signedIn()
        override = { if (it.method == "POST" && it.url.encodedPath.endsWith("claim_items")) MockResponse(409, body = """{"code":"23505","message":"duplicate key value"}""") else null }
        assertEquals("c1", store().addExpense(input).getOrThrow())
    }

    @Test fun `the amount goes to the server exactly`() = runBlocking {
        signedIn()
        var sent = ""
        override = { if (it.method == "POST") { sent = it.body!!.utf8(); MockResponse(201) } else null }
        store().addExpense(input)
        assertTrue(sent, """"amount":"1250.50"""" in sent)
    }

    @Test fun `a sent claim whose answer got lost counts as sent`() = runBlocking {
        signedIn(); claims = claimJson("submitted")
        override = { if ("submit_claim" in it.url.encodedPath) MockResponse(502, body = "") else null }
        assertTrue(store().submit("c1").isSuccess)
        claims = claimJson("draft")
        assertTrue(store().submit("c1").isFailure)
    }

    @Test fun `editing a claim that was already sent is refused`() = runBlocking {
        signedIn()
        override = { if (it.method == "PATCH") ok("[]") else null }
        assertTrue(store().updateExpense(input, null).isFailure)
    }

    @Test fun `signing out wipes the phone's copy`() = runBlocking {
        signedIn(); val s = store(); s.sync()
        s.signOut()
        assertFalse(cache.exists()); assertNull(memory.s); assertEquals(Gate.SignedOut, s.state.value.gate)
    }
}
