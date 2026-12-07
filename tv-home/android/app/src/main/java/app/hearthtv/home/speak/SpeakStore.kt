package app.hearthtv.home.speak

import android.content.Context
import android.content.Intent
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * The speech settings for this TV, in its own SharedPreferences("speak").
 * Never throws: a failure reads as the default.
 */
object SpeakStore {
    private const val TAG = "SpeakStore"
    private const val PREFS = "speak"
    private const val K_ENABLED = "enabled"
    private const val K_VOICE = "voice_id"
    private const val PROBE_MS = 6000L

    // Filled by a probe of the engine. Kept for the life of the process.
    @Volatile private var cachedVoices: String? = null
    @Volatile private var cachedAvailable: Boolean? = null
    @Volatile private var probing = false

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun enabled(ctx: Context): Boolean = try {
        prefs(ctx).getBoolean(K_ENABLED, true)
    } catch (e: Exception) {
        true
    }

    fun setEnabled(ctx: Context, on: Boolean): Boolean = try {
        prefs(ctx).edit().putBoolean(K_ENABLED, on).commit()
    } catch (e: Exception) {
        false
    }

    fun voiceId(ctx: Context): String = try {
        prefs(ctx).getString(K_VOICE, "") ?: ""
    } catch (e: Exception) {
        ""
    }

    fun setVoiceId(ctx: Context, id: String): Boolean = try {
        val saved = prefs(ctx).edit().putString(K_VOICE, id).commit()
        // Load it now, while nobody is waiting: the first use of a new voice is the slow one.
        if (saved) Say.warm(ctx)
        saved
    } catch (e: Exception) {
        false
    }

    /**
     * JSON array of {"id":..., "name":...}. The engine takes a moment to start, so the first
     * call on a background thread waits for it. On the main thread it returns "[]" at once
     * and fills in the cache in the background.
     */
    fun voices(ctx: Context): String = try {
        probe(ctx)
        cachedVoices ?: "[]"
    } catch (e: Exception) {
        "[]"
    }

    /** Whether this TV can speak at all. Same waiting rules as voices(). */
    fun available(ctx: Context): Boolean = try {
        probe(ctx)
        cachedAvailable ?: hasEngineService(ctx)
    } catch (e: Exception) {
        false
    }

    private fun probe(ctx: Context) {
        if (cachedVoices != null || probing) return
        val app = ctx.applicationContext
        if (Looper.myLooper() == Looper.getMainLooper()) {
            probeInBackground(app)
        } else {
            probing = true
            try { probeNow(app) } finally { probing = false }
        }
    }

    private fun probeInBackground(app: Context) {
        if (probing) return
        probing = true
        Thread {
            try {
                probeNow(app)
            } finally {
                probing = false
            }
        }.start()
    }

    private fun probeNow(app: Context) {
        val speaker = try {
            Speaker(app)
        } catch (e: Exception) {
            Log.w(TAG, "could not start a speaker to probe", e)
            null
        } ?: return
        try {
            val ready = speaker.awaitReady(PROBE_MS)
            val list = if (ready) speaker.englishVoices() else emptyList()
            val arr = JSONArray()
            // First, the engine's own pick, so there is always a way back to it.
            arr.put(JSONObject().put("id", "").put("name", "The TV's usual voice"))
            list.forEach { (id, name) ->
                arr.put(JSONObject().put("id", id).put("name", name))
            }
            // Only a probe that got there is worth keeping. A cold speech engine can take longer
            // than we waited, and remembering that as "this TV cannot speak" would be wrong for the
            // life of the app: leaving the answer empty means the next look asks again.
            if (ready) {
                cachedVoices = arr.toString()
                cachedAvailable = true
            }
        } catch (e: Exception) {
            Log.w(TAG, "voice probe failed", e)
        } finally {
            speaker.close()
        }
    }

    /** Fallback before the engine has been probed: is a speech engine installed at all? */
    private fun hasEngineService(ctx: Context): Boolean = try {
        ctx.packageManager
            .queryIntentServices(Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE), 0)
            .isNotEmpty()
    } catch (e: Exception) {
        false
    }
}
