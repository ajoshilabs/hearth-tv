package app.hearthtv.home

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build
import android.util.Log
import java.io.OutputStream
import kotlin.concurrent.thread

/**
 * Keeps the TV's Wi-Fi awake while a phone remote is connected.
 *
 * Measured on the Chromecast HD (Dec 2026): packets *to* the TV waited at the router for up to
 * 4 s because the TV's Wi-Fi dozes between packets (802.11 power save), while packets *from* the
 * TV went out in 2-40 ms. With the TV sending one tiny packet every 200 ms the delay to the TV fell
 * from a median of ~480 ms (worst 4.2 s) to ~85 ms (worst 135 ms). The physical remote is
 * Bluetooth, so it never sees this.
 *
 * Two parts, like Google's own TV remote (one long-lived session plus keep-alives):
 *  - [heartbeat]: per connection, a 9-byte WebSocket frame every [BEAT_MS] from the TV.
 *  - Wi-Fi locks (low latency + high perf) while at least one phone is connected, released when
 *    the last one goes. Android only honours them in some states; the heartbeat works regardless.
 */
class LinkKeeper(ctx: Context, private val tag: String) {
    companion object { const val BEAT_MS = 200L }

    private val wifi = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private var clients = 0
    private var locks: List<WifiManager.WifiLock> = emptyList()

    @Synchronized fun opened() {
        clients++
        if (clients == 1) acquire()
    }

    @Synchronized fun closed() {
        clients = (clients - 1).coerceAtLeast(0)
        if (clients == 0) release()
    }

    @Suppress("DEPRECATION")
    private fun acquire() {
        val w = wifi ?: return
        val made = ArrayList<WifiManager.WifiLock>()
        try {
            if (Build.VERSION.SDK_INT >= 29) made.add(w.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "$tag-lowlat"))
            made.add(w.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "$tag-perf"))
            for (l in made) { l.setReferenceCounted(false); l.acquire() }
            Log.i(tag, "wifi locks on")
        } catch (e: Throwable) { Log.i(tag, "wifi lock: ${e.message}") }
        locks = made
    }

    private fun release() {
        for (l in locks) try { if (l.isHeld) l.release() } catch (e: Throwable) {}
        locks = emptyList()
        Log.i(tag, "wifi locks off")
    }

    /** Sends a tiny frame from the TV every [BEAT_MS] until [alive] returns false or a write fails. */
    fun heartbeat(out: OutputStream, alive: () -> Boolean): Thread = thread(name = "$tag-beat", isDaemon = true) {
        val frame = WebSocketCodec.encode(WebSocketCodec.OP_TEXT, "{\"h\":1}".toByteArray())
        try {
            while (alive()) {
                synchronized(out) { out.write(frame); out.flush() }
                Thread.sleep(BEAT_MS)
            }
        } catch (e: Throwable) { /* socket closed: the reader loop ends the connection */ }
    }
}
