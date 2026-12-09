package app.hearthtv.home

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.Base64

/** Minimal RFC 6455 pieces: handshake accept key, client frame reader, server frame writer. No extensions. */
object WebSocketCodec {
    private const val GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

    const val OP_TEXT = 1
    const val OP_CLOSE = 8
    const val OP_PING = 9
    const val OP_PONG = 10

    class Frame(val opcode: Int, val payload: ByteArray)

    fun acceptKey(clientKey: String): String =
        Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((clientKey.trim() + GUID).toByteArray(Charsets.US_ASCII)))

    fun handshakeResponse(clientKey: String): ByteArray =
        ("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: ${acceptKey(clientKey)}\r\n\r\n").toByteArray(Charsets.US_ASCII)

    /** Unfragmented server->client frame (never masked). */
    fun encode(opcode: Int, payload: ByteArray): ByteArray {
        val o = ByteArrayOutputStream()
        o.write(0x80 or opcode)
        when {
            payload.size < 126 -> o.write(payload.size)
            payload.size < 65536 -> { o.write(126); o.write(payload.size shr 8); o.write(payload.size and 0xff) }
            else -> { o.write(127); for (i in 7 downTo 0) o.write(((payload.size.toLong() shr (8 * i)) and 0xff).toInt()) }
        }
        o.write(payload)
        return o.toByteArray()
    }

    private fun readFully(i: InputStream, n: Int): ByteArray {
        val b = ByteArray(n); var r = 0
        while (r < n) { val k = i.read(b, r, n - r); if (k < 0) throw java.io.EOFException(); r += k }
        return b
    }

    /** Reads one client frame (masked, small). Continuation frames are not used by our page; payloads over 64 KB are refused. */
    fun readFrame(i: InputStream): Frame {
        val h = readFully(i, 2)
        val opcode = h[0].toInt() and 0x0f
        val masked = (h[1].toInt() and 0x80) != 0
        var len = (h[1].toInt() and 0x7f).toLong()
        if (len == 126L) { val e = readFully(i, 2); len = (((e[0].toInt() and 0xff) shl 8) or (e[1].toInt() and 0xff)).toLong() }
        else if (len == 127L) { val e = readFully(i, 8); len = 0; for (x in e) len = (len shl 8) or (x.toLong() and 0xff) }
        if (len > 65536) throw java.io.IOException("frame too large")
        val mask = if (masked) readFully(i, 4) else null
        val p = readFully(i, len.toInt())
        if (mask != null) for (k in p.indices) p[k] = (p[k].toInt() xor mask[k % 4].toInt()).toByte()
        return Frame(opcode, p)
    }

    private val actionRe = Regex(""""a"\s*:\s*"([a-z]+)"""")
    private val downRe = Regex(""""d"\s*:\s*(\d|true|false)""")

    /** Parses {"a":"jump","d":1} -> ("jump", true); null if it is not a button event (e.g. a ping). */
    fun parseEvent(text: String): Pair<String, Boolean>? {
        val a = actionRe.find(text)?.groupValues?.get(1) ?: return null
        val d = downRe.find(text)?.groupValues?.get(1) ?: return null
        return a to (d == "1" || d == "true")
    }
}
