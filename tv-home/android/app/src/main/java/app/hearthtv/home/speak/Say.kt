package app.hearthtv.home.speak

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import app.hearthtv.home.R

/**
 * Reading an important message aloud: a short chime with the words starting under it, over
 * whatever is playing.
 *
 * One speech engine for the whole app, started the first time it is needed and then kept, because
 * starting it takes a second or two and a message should not wait that long. Both the real messages
 * and the test message in Home settings come through here, so what the test does is what a real
 * important message will do.
 *
 * The caller shows the card at once and asks [whenReady] alongside it, so the voice starts as the
 * card appears. The engine is warmed as the app starts, so it is nearly always ready and nothing
 * waits at all; from cold, the card is already showing while the engine catches up.
 *
 * Nothing here can stop a message being shown: if the TV has no speech, or anything goes wrong, it
 * simply says nothing.
 */
object Say {
    private const val TAG = "hearthspeak"
    private const val WARM_MS = 15000L

    private val main = Handler(Looper.getMainLooper())
    private var speaker: Speaker? = null

    /**
     * Starts the TV's speech engine now, so it is ready when a message comes. On a Chromecast with
     * Google TV the engine takes seven seconds or more to start from cold, which is far longer than
     * a message should wait, so the app warms it up as it starts and when messages are switched on.
     * Does nothing if reading aloud is off.
     */
    fun warm(ctx: Context) {
        val app = ctx.applicationContext
        if (!SpeakStore.enabled(app)) return
        Thread {
            try {
                val s = engine(app) ?: return@Thread
                // Both halves are slow the first time: starting the engine, and loading the voice.
                if (s.ready() || s.awaitReady(WARM_MS)) s.prepare(SpeakStore.voiceId(app))
            } catch (e: Exception) {
                Log.w(TAG, "could not warm the speech engine: $e")
            }
        }.start()
    }

    /** True when a message could be spoken this instant, with no wait. */
    fun ready(ctx: Context): Boolean =
        SpeakStore.enabled(ctx.applicationContext) && speaker?.ready() == true

    /**
     * Calls [then] on the main thread with whether the message can be spoken, waiting up to
     * [waitMs] for a cold engine. The caller shows its card and calls [aloud] from inside [then],
     * so the words and the card begin together.
     */
    fun whenReady(ctx: Context, waitMs: Long, then: (Boolean) -> Unit) {
        val app = ctx.applicationContext
        if (!SpeakStore.enabled(app)) { main.post { then(false) }; return }
        if (speaker?.ready() == true) { main.post { then(true) }; return }
        Thread {
            val ok = try {
                engine(app)?.awaitReady(waitMs) ?: false
            } catch (e: Exception) {
                Log.w(TAG, "the speech engine would not start: $e")
                false
            }
            main.post { then(ok) }
        }.start()
    }

    /**
     * Reads out "Message from <from>. <text>", or just the text when there is no name, and calls
     * [then] once when the words have finished (or at once if nothing could be said). Main thread,
     * and only after [whenReady] said yes.
     */
    fun aloud(ctx: Context, from: String, text: String, then: () -> Unit) {
        val app = ctx.applicationContext
        val words = if (from.isBlank()) text else app.getString(R.string.spoken_message, from, text)
        val s = speaker
        if (words.isBlank() || s == null || !s.ready()) { then(); return }
        try {
            s.say(words, SpeakStore.voiceId(app)) { then() }
        } catch (e: Exception) {
            Log.w(TAG, "could not read the message aloud: $e")
            then()
        }
    }

    /** Stops whatever is being said. */
    fun hush() {
        try { speaker?.stop() } catch (e: Exception) { Log.w(TAG, "could not stop: $e") }
    }

    /** Lets the engine go. The next message starts it again. */
    fun close() {
        val s = synchronized(this) { val old = speaker; speaker = null; old } ?: return
        try { s.close() } catch (e: Exception) { Log.w(TAG, "could not close: $e") }
    }

    private fun engine(app: Context): Speaker? = synchronized(this) {
        speaker ?: try {
            Speaker(app).also { speaker = it }
        } catch (e: Exception) {
            Log.w(TAG, "could not start the speech engine: $e")
            null
        }
    }
}
