package app.hearthtv.home.msg

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class RelayTest {
    private val bodies = CopyOnWriteArrayList<String>()
    private val states = CopyOnWriteArrayList<Boolean>()
    private val release = CountDownLatch(1)   // lets go of every stream the fake relay is holding open
    private var server: ServerSocket? = null
    private val pool = Executors.newCachedThreadPool()
    private var relay: Relay? = null

    @After fun tearDown() {
        relay?.stop()
        release.countDown()
        server?.close()
        pool.shutdownNow()
    }

    // A stand-in for ntfy on a plain socket: every request is answered with `status`, then handed to
    // `stream`, which writes lines and returns to close the connection.
    private fun fakeRelay(status: String = "200 OK", stream: (n: Int, send: (String) -> Unit) -> Unit): String {
        val count = AtomicInteger()
        val s = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        server = s
        pool.execute {
            while (!s.isClosed) {
                val c: Socket = try { s.accept() } catch (e: Exception) { break }
                pool.execute {
                    try {
                        val reader = c.getInputStream().bufferedReader()
                        while (true) { val l = reader.readLine() ?: break; if (l.isEmpty()) break }   // the request's headers
                        val out = c.getOutputStream()
                        out.write("HTTP/1.1 $status\r\nContent-Type: application/x-ndjson\r\nConnection: close\r\n\r\n".toByteArray())
                        out.flush()
                        stream(count.incrementAndGet()) { line -> out.write((line + "\n").toByteArray()); out.flush() }
                    } catch (e: Exception) {
                    } finally {
                        runCatching { c.close() }
                    }
                }
            }
        }
        return "http://127.0.0.1:${s.localPort}"
    }

    private fun start(base: String, waits: List<Long> = listOf(50, 100)) {
        relay = Relay(base, "t", { bodies.add(it) }, { states.add(it) }, waits).also { it.start() }
    }

    private fun waitFor(ms: Long, what: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + ms
        while (System.currentTimeMillis() < end) { if (what()) return true; Thread.sleep(10) }
        return what()
    }

    private fun message(payload: String) = """{"id":"x","time":1,"event":"message","topic":"t","message":"$payload"}"""

    @Test fun bodyReadsOnlyMessageEvents() {
        assertEquals("PAYLOAD", Ntfy.body(message("PAYLOAD")))
        assertNull(Ntfy.body("""{"id":"x","time":1,"event":"open","topic":"t"}"""))
        assertNull(Ntfy.body("""{"id":"x","time":1,"event":"keepalive","topic":"t"}"""))
        assertNull(Ntfy.body(""))
        assertNull(Ntfy.body("garbage"))
        assertNull(Ntfy.body("""{"event":"message"}"""))
    }

    @Test fun deliversBodiesAndReportsConnected() {
        val base = fakeRelay { _, send ->
            send("""{"id":"o","time":1,"event":"open","topic":"t"}""")
            send(message("ONE"))
            send("""{"id":"k","time":2,"event":"keepalive","topic":"t"}""")
            send("junk that is not json")
            send(message("TWO"))
            release.await()
        }
        start(base)
        assertTrue(waitFor(3_000) { bodies.size == 2 })
        assertEquals(listOf("ONE", "TWO"), bodies.toList())
        assertEquals(listOf(true), states.toList())
    }

    @Test fun reconnectsAfterTheServerClosesTheStream() {
        val base = fakeRelay { n, send ->
            send(message("FROM$n"))
            if (n >= 2) release.await()   // the first stream ends straight away, the second stays up
        }
        start(base)
        assertTrue(waitFor(3_000) { bodies.size == 2 })
        assertEquals(listOf("FROM1", "FROM2"), bodies.toList())
        assertEquals(listOf(true, false, true), states.toList())
    }

    @Test fun keepsTryingWhenNothingAnswersAndGoesQuietAfterStop() {
        val closedPort = ServerSocket(0).use { it.localPort }
        start("http://127.0.0.1:$closedPort")
        assertTrue(waitFor(15_000) { states.size >= 3 })   // a refused connection takes a second or two on Windows
        assertFalse(states.contains(true))
        relay!!.stop()
        val after = states.size
        Thread.sleep(400)
        assertEquals(after, states.size)
        assertTrue(bodies.isEmpty())
    }

    @Test fun aQuickFailureDoesNotSpin() {
        // the relay answers 500 at once, every time: the waits (200 ms, then 400 ms) must still be honoured
        val hits = AtomicInteger()
        val base = fakeRelay("500 Internal Server Error") { _, _ -> hits.incrementAndGet() }
        start(base, waits = listOf(200, 400))
        Thread.sleep(1_000)   // attempts at about 0, 200, 600, 1000 ms
        assertTrue("attempts: ${hits.get()}", hits.get() in 2..5)
        assertFalse(states.contains(true))
    }

    @Test fun stopTwiceIsSafe() {
        val base = fakeRelay { _, _ -> release.await() }
        start(base)
        assertTrue(waitFor(3_000) { states.isNotEmpty() })
        relay!!.stop()
        relay!!.stop()
    }
}
