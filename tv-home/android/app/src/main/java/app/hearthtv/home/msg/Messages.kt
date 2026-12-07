package app.hearthtv.home.msg

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import app.hearthtv.home.speak.Say
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * The bridge the app's web page calls for the TV Message settings. Every method takes the
 * Context first and never throws: anything that goes wrong gives a safe default instead.
 * Settings are stored in the same place the TV Message screen uses (Store), so the two agree.
 */
object Messages {
    private const val TAG = "hearthmsg"
    // How long a cold speech engine may hold the card back so the two start together.
    private const val READY_WAIT_MS = 2500L
    private val main = Handler(Looper.getMainLooper())

    fun enabled(ctx: Context): Boolean = safe(false) { Store(ctx).enabled }

    fun setEnabled(ctx: Context, on: Boolean): Boolean = safe(false) {
        Store(ctx).enabled = on
        if (on) MessageService.start(ctx) else MessageService.stop(ctx)
        true
    }

    fun passphrase(ctx: Context): String = safe("") { Store(ctx).secret }

    fun setPassphrase(ctx: Context, p: String): Boolean = safe(false) {
        val clean = Passphrase.clean(p) ?: return@safe false
        val store = Store(ctx)
        if (clean != store.secret) {
            store.setPassphrase(clean)
            MessageService.start(ctx)   // it sees the passphrase changed and opens the new mailbox
        }
        true
    }

    fun sendPage(ctx: Context): String = safe("") { Store(ctx).sendPage }

    /** "" clears the send page; anything else must be a web address. */
    fun setSendPage(ctx: Context, url: String): Boolean = safe(false) {
        val store = Store(ctx)
        if (url.isBlank()) {
            store.sendPage = ""
            true
        } else {
            val clean = Setup.cleanUrl(url) ?: return@safe false
            store.sendPage = clean
            true
        }
    }

    fun seconds(ctx: Context): Int = safe(Setup.DEFAULT_SECONDS) { Store(ctx).seconds }

    fun setSeconds(ctx: Context, n: Int): Boolean = safe(false) {
        if (n !in Setup.SECONDS) false else { Store(ctx).seconds = n; true }
    }

    fun style(ctx: Context): String = safe(Styles.ALL.first().id) { Store(ctx).style }

    fun setStyle(ctx: Context, id: String): Boolean = safe(false) {
        if (Styles.ALL.none { it.id == id }) false else { Store(ctx).style = id; true }
    }

    fun opacity(ctx: Context): Int = safe(Styles.DEFAULT_OPACITY) { Store(ctx).opacity }

    fun setOpacity(ctx: Context, n: Int): Boolean = safe(false) {
        if (n !in Styles.OPACITY) false else { Store(ctx).opacity = n; true }
    }

    /** JSON array [{"id":...,"name":...}] for the designs (Styles.ALL). */
    fun styles(): String = safe("[]") {
        val arr = JSONArray()
        for (s in Styles.ALL) arr.put(JSONObject().put("id", s.id).put("name", s.name))
        arr.toString()
    }

    /** The connection status and the last event, one per line. */
    fun status(ctx: Context): String = safe("") {
        val store = Store(ctx)
        store.status + "\n" + store.lastEvent
    }

    /** Shows a test message now, with the chosen show time, style and opacity. */
    fun test(ctx: Context, important: Boolean): Boolean = safe(false) {
        val app = ctx.applicationContext
        if (!Settings.canDrawOverlays(app)) return@safe false
        val store = Store(app)
        val msg = Msg("0000000000000000", System.currentTimeMillis(), "Hearth TV", "This is how a message looks.", important)
        val seconds = store.seconds
        val style = Styles.byId(store.style)
        val opacity = store.opacity
        // The banner is drawn on the main thread; the page calls us from its own thread. An
        // important test is read aloud too, the same way a real one is: the card goes up at once,
        // the voice starts alongside it, and the card waits for the voice to finish.
        val banner = Banner(app)
        main.post {
            safe(Unit) {
                banner.show(msg, seconds, style, opacity) {}
                if (important && banner.shownId == msg.id) {
                    banner.hold()
                    Say.whenReady(app, READY_WAIT_MS) { canSpeak ->
                        safe(Unit) {
                            if (banner.shownId != msg.id) return@safe
                            if (canSpeak) Say.aloud(app, msg.from, msg.text) { banner.release() } else banner.release()
                        }
                    }
                }
            }
        }
        true
    }

    /** Runs [block]; if it throws, logs it and gives [default] instead. */
    private inline fun <T> safe(default: T, block: () -> T): T = try {
        block()
    } catch (e: Exception) {
        Log.w(TAG, "bridge call failed: $e")
        default
    }
}
