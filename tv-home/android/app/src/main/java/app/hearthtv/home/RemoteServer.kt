package app.hearthtv.home

import android.content.Context
import android.net.wifi.WifiManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.SecureRandom
import kotlin.concurrent.thread

/**
 * The phone remote (docs/PHONE-REMOTE-PLAN.md): a tiny web server, embedded in this app, so a
 * phone on the same Wi-Fi can drive the TV with no computer and nothing to install from an app
 * store. It never leaves this network by design:
 *
 *  - It only binds to the TV's own Wi-Fi address, never every interface, so it is not reachable
 *    from outside the house even by accident (same rule the old couch-tv bridge docs gave).
 *  - Every request is checked against the TV's own Wi-Fi subnet mask before anything else runs.
 *    A phone that is not actually on this Wi-Fi right now is refused, even if it once knew the
 *    TV's address (home-again after being on mobile data, a guest network, a VPN).
 *  - A phone must be paired once: the TV shows a 4-digit code, through the Messages feature's own
 *    banner ([MainActivity.showPairingCode] - proven to draw above anything else on every TV this
 *    runs on), and the phone types it in. Paired phones are remembered by a random token (not by
 *    IP, which changes), kept in [pairFile] until "Forget this phone" removes it.
 *
 * A key press reaches [MainActivity.remoteKey] as one of the names in [Keys.NAMES] and turns into
 * the exact same `KeyEvent` a physical remote sends (or, for Home, the same task-to-front call the
 * gear and Back already rely on), so the phone can never behave differently from the real remote.
 * Volume is the one thing that is NOT routed through the activity at all: Android's volume stream
 * is system-wide, not owned by whichever app is in front, so turning it up or down (or muting)
 * works identically whether Hearth, Netflix or anything else is on screen.
 *
 * Switching apps (Netflix, YouTube, anything installed) reuses [MainActivity.remoteAppsJson] /
 * [MainActivity.remoteLaunch] - the exact same list and launch path the home's own app grid uses,
 * so a phone can bring any app to the front regardless of what is currently showing.
 */
class RemoteServer(context: Context) {
    private val ctx: Context = context.applicationContext
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    /** Who carries out a key: the home screen while it exists, else the background one (RemoteHub.kt). */
    @Volatile var host: RemoteHost = BackgroundHost(ctx)
    companion object {
        const val PORT = 5600
        private const val TAG = "RemoteServer"
        private const val CODE_TTL_MS = 120_000L
    }

    @Volatile private var server: ServerSocket? = null
    private val pairFile = File(ctx.filesDir, "remote/pairs.json").apply { parentFile?.mkdirs() }
    private val rng = SecureRandom()

    @Volatile private var pendingCode: String? = null
    @Volatile private var pendingExpires: Long = 0

    /** Starts listening on the TV's own Wi-Fi address only. A no-op if already running or there is no Wi-Fi. */
    @Synchronized fun start() {
        if (server != null || starting) return
        val addr = wifiAddress() ?: return
        starting = true
        thread(name = "RemoteServer") {
            var mine: ServerSocket? = null
            try {
                val s = ServerSocket()
                s.reuseAddress = true
                s.bind(java.net.InetSocketAddress(addr, PORT), 16)
                mine = s
                server = s
                starting = false
                Log.i(TAG, "listening on ${addr.hostAddress}:$PORT")
                while (true) {
                    val sock = try { s.accept() } catch (e: Exception) { break }
                    thread(name = "RemoteServer-conn") { handle(sock) }
                }
            } catch (e: Exception) {
                Log.i(TAG, "not started: ${e.message}")
            } finally {
                starting = false
                // the socket died on its own (Wi-Fi dropped): forget it so the next start() binds again
                synchronized(this@RemoteServer) { if (server === mine) server = null }
                try { mine?.close() } catch (e: Exception) {}
            }
        }
    }

    @Volatile private var starting = false

    @Synchronized fun stop() {
        try { server?.close() } catch (e: Exception) {}
        server = null
        pendingCode = null
        host.hidePairingCode()
    }

    /** Removes every paired phone (Home settings, "Forget all phones"). */
    fun forgetAll() {
        synchronized(pairFile) { pairFile.writeText("[]") }
    }

    @Suppress("DEPRECATION")
    private fun wifiAddress(): InetAddress? {
        val wifi = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return null
        val ip = wifi.connectionInfo?.ipAddress ?: 0
        if (ip == 0) return null
        val bytes = byteArrayOf((ip and 0xff).toByte(), (ip shr 8 and 0xff).toByte(), (ip shr 16 and 0xff).toByte(), (ip shr 24 and 0xff).toByte())
        return InetAddress.getByAddress(bytes)
    }

    /** True if [remote] is on the same Wi-Fi subnet as this TV right now (your "same Wi-Fi" rule). */
    private fun onSameSubnet(remote: InetAddress): Boolean {
        val wifi = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return false
        @Suppress("DEPRECATION")
        val dhcp = wifi.dhcpInfo ?: return false
        val mask = dhcp.netmask
        val mine = dhcp.ipAddress
        val theirs = remote.address.let { b ->
            (b[0].toInt() and 0xff) or ((b[1].toInt() and 0xff) shl 8) or
                ((b[2].toInt() and 0xff) shl 16) or ((b[3].toInt() and 0xff) shl 24)
        }
        return (mine and mask) == (theirs and mask)
    }

    // ------------------------------------------------------------------ one connection

    private fun handle(sock: Socket) {
        var upgraded = false
        try {
            sock.tcpNoDelay = true
            sock.soTimeout = 5000
            val remote = sock.inetAddress
            val input = java.io.BufferedInputStream(sock.getInputStream())
            val requestLine = readLine(input) ?: return
            val parts = requestLine.split(" ")
            if (parts.size < 2) return
            val method = parts[0]
            val path = parts[1]
            val headers = HashMap<String, String>()
            while (true) {
                val line = readLine(input) ?: break
                if (line.isEmpty()) break
                val i = line.indexOf(':')
                if (i > 0) headers[line.substring(0, i).trim().lowercase()] = line.substring(i + 1).trim()
            }
            val contentLength = headers["content-length"]?.toIntOrNull() ?: 0
            val body = if (contentLength in 1..65536) String(readN(input, contentLength), Charsets.UTF_8) else ""

            val out = sock.getOutputStream()
            if (!onSameSubnet(remote)) { respond(out, 403, "text/plain", "Not on this Wi-Fi"); return }
            if (method == "GET" && path.substringBefore('?') == "/ws" && headers["upgrade"]?.lowercase() == "websocket") {
                upgraded = true
                websocket(sock, input, out, path, headers["sec-websocket-key"])
                return
            }
            route(method, path, body, out)
        } catch (e: SocketTimeoutException) {
            // a stalled client: just drop it
        } catch (e: Exception) {
            if (!upgraded) Log.i(TAG, "connection error: ${e.message}")
        } finally {
            try { sock.close() } catch (e: Exception) {}
        }
    }

    private fun readLine(i: java.io.InputStream): String? {
        val sb = StringBuilder()
        while (true) {
            val c = i.read()
            if (c < 0) return if (sb.isEmpty()) null else sb.toString()
            if (c == '\n'.code) return sb.toString().trimEnd('\r')
            if (sb.length > 8192) throw java.io.IOException("line too long")
            sb.append(c.toChar())
        }
    }

    private fun readN(i: java.io.InputStream, n: Int): ByteArray {
        val b = ByteArray(n); var r = 0
        while (r < n) { val k = i.read(b, r, n - r); if (k < 0) break; r += k }
        return if (r == n) b else b.copyOf(r)
    }

    // ------------------------------------------------------------------ the live key channel

    private val keeper by lazy { LinkKeeper(ctx, TAG) }
    private val keyRe = Regex(""""k"\s*:\s*"([a-z]+)"""")

    /**
     * One long-lived connection per phone, the way Google's own TV remote works: a press is one
     * small frame on a socket that is already open, instead of a new TCP connection and HTTP
     * request (several trips to the TV) per press. While it is open the TV sends a heartbeat every
     * 200 ms and holds Wi-Fi low-latency locks ([LinkKeeper]) so its Wi-Fi does not doze and make
     * the next press wait at the router. The page closes it when the phone screen goes off.
     */
    private fun websocket(sock: Socket, input: java.io.InputStream, out: OutputStream, path: String, key: String?) {
        if (key == null || !isPaired(tokenOf(path))) { respond(out, 401, "text/plain", "Not paired"); return }
        synchronized(out) { out.write(WebSocketCodec.handshakeResponse(key)); out.flush() }
        sock.soTimeout = 20_000   // the page pings every 5 s; 20 s of silence means the phone is gone
        val open = java.util.concurrent.atomic.AtomicBoolean(true)
        keeper.opened()
        keeper.heartbeat(out) { open.get() && !sock.isClosed }
        Log.i(TAG, "live channel: phone connected")
        try {
            while (true) {
                val f = WebSocketCodec.readFrame(input)
                when (f.opcode) {
                    WebSocketCodec.OP_TEXT -> {
                        val k = keyRe.find(String(f.payload, Charsets.UTF_8))?.groupValues?.get(1) ?: continue
                        if (k in Keys.NAMES) main.post { host.remoteKey(k) }
                    }
                    WebSocketCodec.OP_PING -> synchronized(out) { out.write(WebSocketCodec.encode(WebSocketCodec.OP_PONG, f.payload)); out.flush() }
                    WebSocketCodec.OP_CLOSE -> return
                }
            }
        } catch (e: Throwable) {
            // closed or timed out
        } finally {
            open.set(false)
            keeper.closed()
            Log.i(TAG, "live channel: phone disconnected")
        }
    }

    private fun route(method: String, path: String, body: String, out: OutputStream) {
        val p = path.substringBefore('?')
        when {
            method == "GET" && p == "/" -> respond(out, 200, "text/html; charset=utf-8", Assets.text(ctx, "remote/index.html"))
            method == "GET" && (p == "/hub" || p == "/all") -> respond(out, 200, "text/html; charset=utf-8", Assets.text(ctx, "remote/hub.html"))
            method == "GET" && p == "/remote.css" -> respond(out, 200, "text/css; charset=utf-8", Assets.text(ctx, "remote/remote.css"))
            method == "GET" && p == "/remote.js" -> respond(out, 200, "application/javascript; charset=utf-8", Assets.text(ctx, "remote/remote.js"))
            method == "GET" && p == "/icon-192.png" -> respondBytes(out, 200, "image/png", Icon.png(ctx, 192))
            method == "GET" && p == "/api/state" -> apiState(out, path)
            method == "POST" && p == "/api/pair" -> apiPair(out, body)
            method == "POST" && p == "/api/key" -> apiKey(out, body)
            method == "GET" && p == "/api/apps" -> apiApps(out, path)
            method == "GET" && p == "/api/app-icon" -> apiAppIcon(out, path)
            method == "POST" && p == "/api/launch" -> apiLaunch(out, body)
            method == "POST" && p == "/api/type" -> apiType(out, body)
            else -> respond(out, 404, "text/plain", "Not found")
        }
    }

    // ------------------------------------------------------------------ pairing

    private fun tokenOf(path: String): String? = queryParam(path, "token")

    private fun queryParam(path: String, name: String): String? {
        val query = path.substringAfter('?', "")
        for (pair in query.split('&')) {
            val i = pair.indexOf('=')
            if (i > 0 && pair.substring(0, i) == name) return java.net.URLDecoder.decode(pair.substring(i + 1), "UTF-8")
        }
        return null
    }

    private fun isPaired(token: String?): Boolean {
        if (token.isNullOrEmpty()) return false
        val arr = readPairs()
        for (i in 0 until arr.length()) if (arr.getJSONObject(i).optString("token") == token) return true
        return false
    }

    private fun readPairs(): JSONArray = synchronized(pairFile) {
        if (!pairFile.exists()) return JSONArray()
        return try { JSONArray(pairFile.readText()) } catch (e: Exception) { JSONArray() }
    }

    private fun addPair(token: String) {
        synchronized(pairFile) {
            val arr = readPairs()
            arr.put(JSONObject().put("token", token).put("pairedAt", System.currentTimeMillis()))
            pairFile.writeText(arr.toString())
        }
    }

    /** Shows a fresh 4-digit code on the TV, replacing any that is already up. Main-thread hop inside. */
    private fun ensureCodeShown() {
        val now = System.currentTimeMillis()
        if (pendingCode != null && now < pendingExpires) {
            Log.i(TAG, "code already pending, not re-showing")
            return
        }
        val code = (1000 + rng.nextInt(9000)).toString()
        pendingCode = code
        pendingExpires = now + CODE_TTL_MS
        Log.i(TAG, "asking the message banner to show a fresh code")
        host.showPairingCode(code) { pendingCode = null }
    }

    private fun apiState(out: OutputStream, path: String) {
        val token = tokenOf(path)
        val paired = isPaired(token)
        if (!paired) ensureCodeShown()
        respond(out, 200, "application/json", JSONObject().put("paired", paired).toString())
    }

    private fun apiPair(out: OutputStream, body: String) {
        val code = try { JSONObject(body).optString("code") } catch (e: Exception) { "" }
        val now = System.currentTimeMillis()
        if (pendingCode == null || now > pendingExpires || code != pendingCode) {
            Log.i(TAG, "pairing failed: sent='$code' pending='$pendingCode' expired=${pendingCode != null && now > pendingExpires}")
            respond(out, 401, "application/json", JSONObject().put("ok", false).toString())
            return
        }
        pendingCode = null
        host.hidePairingCode()
        val token = ByteArray(18).also { rng.nextBytes(it) }.joinToString("") { "%02x".format(it) }
        addPair(token)
        Log.i(TAG, "paired: token=${token.take(8)}...")
        respond(out, 200, "application/json", JSONObject().put("ok", true).put("token", token).toString())
    }

    private fun apiKey(out: OutputStream, body: String) {
        val json = try { JSONObject(body) } catch (e: Exception) { JSONObject() }
        val token = json.optString("token")
        val key = json.optString("key")
        if (!isPaired(token)) {
            Log.i(TAG, "key '$key' rejected: token not paired (token='${token.take(8)}')")
            respond(out, 401, "application/json", JSONObject().put("ok", false).toString()); return
        }
        Log.i(TAG, "key '$key' accepted, sending to MainActivity.remoteKey")
        if (key in Keys.NAMES) main.post { host.remoteKey(key) }
        respond(out, 200, "application/json", JSONObject().put("ok", true).toString())
    }

    private fun apiApps(out: OutputStream, path: String) {
        if (!isPaired(tokenOf(path))) { respond(out, 401, "application/json", JSONObject().put("ok", false).toString()); return }
        respond(out, 200, "application/json", host.remoteAppsJson())
    }

    private fun apiAppIcon(out: OutputStream, path: String) {
        if (!isPaired(tokenOf(path))) { respond(out, 401, "image/png", ""); return }
        val pkg = queryParam(path, "pkg")
        val bytes = pkg?.let { host.remoteAppBanner(it) }
        if (bytes == null) respond(out, 404, "text/plain", "") else respondBytes(out, 200, "image/jpeg", bytes)
    }

    private fun apiLaunch(out: OutputStream, body: String) {
        val json = try { JSONObject(body) } catch (e: Exception) { JSONObject() }
        if (!isPaired(json.optString("token"))) { respond(out, 401, "application/json", JSONObject().put("ok", false).toString()); return }
        val ok = host.remoteLaunch(json.optString("package"))
        respond(out, 200, "application/json", JSONObject().put("ok", ok).toString())
    }

    /** The phone remote's voice/search box: types into whatever field is focused, in any app. */
    private fun apiType(out: OutputStream, body: String) {
        val json = try { JSONObject(body) } catch (e: Exception) { JSONObject() }
        if (!isPaired(json.optString("token"))) { respond(out, 401, "application/json", JSONObject().put("ok", false).toString()); return }
        val text = json.optString("text")
        if (text.isNotEmpty()) main.post { host.remoteType(text) }
        respond(out, 200, "application/json", JSONObject().put("ok", true).toString())
    }

    private fun respond(out: OutputStream, status: Int, contentType: String, body: String) =
        respondBytes(out, status, contentType, body.toByteArray(Charsets.UTF_8))

    private fun respondBytes(out: OutputStream, status: Int, contentType: String, body: ByteArray) {
        val statusText = if (status == 200) "OK" else if (status == 401) "Unauthorized" else if (status == 403) "Forbidden" else "Not Found"
        out.write("HTTP/1.1 $status $statusText\r\n".toByteArray())
        out.write("Content-Type: $contentType\r\n".toByteArray())
        out.write("Content-Length: ${body.size}\r\n".toByteArray())
        out.write("Connection: close\r\n\r\n".toByteArray())
        out.write(body)
        out.flush()
    }
}

/** The handful of keys the phone remote is allowed to send; see [MainActivity.remoteKey] for what each does. */
object Keys {
    val NAMES = setOf("up", "down", "left", "right", "ok", "back", "home", "settings", "volup", "voldown", "mute", "power")
}

/** Reads a file out of assets/ as text, with no caching beyond the OS's own file cache: these pages are tiny. */
private object Assets {
    fun text(ctx: Context, path: String): String =
        ctx.assets.open(path).bufferedReader(Charsets.UTF_8).use { it.readText() }
}

/** Renders the app's own launcher icon (res/drawable/icon.xml) to a PNG, for the Home-Screen icon. */
private object Icon {
    @Volatile private var cached: ByteArray? = null

    fun png(ctx: Context, size: Int): ByteArray {
        cached?.let { return it }
        val d = ctx.getDrawable(R.drawable.icon)
        val bmp = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888)
        val canvas = android.graphics.Canvas(bmp)
        d?.setBounds(0, 0, size, size)
        d?.draw(canvas)
        val out = java.io.ByteArrayOutputStream()
        bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
        return out.toByteArray().also { cached = it }
    }
}
