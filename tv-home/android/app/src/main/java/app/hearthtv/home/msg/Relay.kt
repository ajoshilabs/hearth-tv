package app.hearthtv.home.msg

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** One line of ntfy's JSON stream. Only "message" events carry a payload; open and keepalive do not. */
object Ntfy {
    fun body(line: String): String? = try {
        val o = JSONObject(line)
        if (o.optString("event") == "message") o.optString("message").ifEmpty { null } else null
    } catch (e: Exception) {
        null
    }
}

/**
 * The one outgoing connection to the mailbox: GET {base}/{topic}/json, a stream that stays open.
 * Whatever goes wrong (no Wi-Fi, the relay down, the stream ending), it waits and tries again by
 * itself, a little longer each time, and starts from the short wait again only after a connection
 * that carried a real message. Resetting on any line would mean a relay that accepts and drops
 * straight away (how a throttled one behaves) is hammered every two seconds for ever, since ntfy
 * always sends an "open" line first. Callbacks arrive on its own thread.
 */
class Relay(
    private val base: String,
    private val topic: String,
    private val onBody: (String) -> Unit,
    private val onState: (connected: Boolean) -> Unit,
    private val waits: List<Long> = listOf(2_000, 4_000, 8_000, 16_000, 32_000, 60_000)
) {
    @Volatile private var running = false
    @Volatile private var conn: HttpURLConnection? = null
    private var thread: Thread? = null

    fun start() {
        if (running) return
        running = true
        thread = Thread({ loop() }, "tvmessage-relay").apply { isDaemon = true; start() }
    }

    fun stop() {
        running = false
        val t = thread ?: return
        thread = null
        // closing the stream from here is what ends a read that is waiting for the next line
        Thread { runCatching { conn?.disconnect() } }.start()
        t.interrupt()
    }

    private fun loop() {
        var wait = 0
        while (running) {
            val delivered = try { listen() } catch (e: Exception) { false }
            if (!running) return
            onState(false)
            wait = if (delivered) 0 else minOf(wait, waits.lastIndex)
            try { Thread.sleep(waits[wait]) } catch (e: InterruptedException) { return }
            if (!delivered) wait = minOf(wait + 1, waits.lastIndex)
        }
    }

    /** One connection, until it ends. True only if a real message came through it. */
    private fun listen(): Boolean {
        var delivered = false
        val c = URL("$base/$topic/json").openConnection() as HttpURLConnection
        conn = c
        try {
            c.connectTimeout = CONNECT_MS
            c.readTimeout = READ_MS   // ntfy sends a keepalive about every 45 seconds: quieter than this is a dead line
            if (c.responseCode != 200) return false
            if (running) onState(true)
            c.inputStream.bufferedReader().use { reader ->
                while (running) {
                    val line = reader.readLine() ?: break
                    val body = Ntfy.body(line) ?: continue   // "open" and keepalive lines are not messages
                    delivered = true
                    if (running) onBody(body)
                }
            }
        } finally {
            conn = null
            runCatching { c.disconnect() }
        }
        return delivered
    }

    companion object {
        private const val CONNECT_MS = 15_000
        private const val READ_MS = 90_000
    }
}
