package app.hearthtv.home.speak

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

private const val TAG = "Speaker"

/**
 * Plays a short chime, then reads a message aloud with the TV's own speech engine.
 *
 * Framework only. Nothing thrown by the speech engine escapes. A TV with no speech
 * engine, or no English voice, reports ready() == false.
 *
 * All state changes run on the main thread. then() is called on the main thread,
 * exactly once per say(), including when something fails or stop() is called.
 * englishVoices() and awaitReady() may be called from any thread; awaitReady()
 * must not be called on the main thread (it would block the engine's callbacks).
 */
class Speaker(private val ctx: Context) {
    // How many voices to offer: a few of this TV's own country, fewer of each other one.
    private val PER_COUNTRY_HERE = 6
    private val PER_COUNTRY_OTHER = 3
    private val MOST_VOICES = 15
    private val main = Handler(Looper.getMainLooper())
    private val seq = AtomicInteger(0)
    private val initLatch = CountDownLatch(1)
    private val noFocusListener = AudioManager.OnAudioFocusChangeListener { }
    private val attrs: AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
    private val am: AudioManager? = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    @Volatile private var engineReady = false
    @Volatile private var closed = false
    @Volatile private var tts: TextToSpeech? = null
    private var current: Utterance? = null

    private val progress = object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) = Unit
        override fun onDone(utteranceId: String?) = onMain { finishFor(utteranceId) }
        override fun onError(utteranceId: String?) = onMain { finishFor(utteranceId) }
        override fun onError(utteranceId: String?, errorCode: Int) = onMain { finishFor(utteranceId) }
    }

    init {
        try {
            tts = TextToSpeech(ctx) { status -> main.post { onInit(status) } }
        } catch (e: Exception) {
            Log.w(TAG, "no speech engine on this TV", e)
            initLatch.countDown()
        }
    }

    /** True only once the engine has started and an English voice exists. */
    fun ready(): Boolean = engineReady

    /**
     * Blocks until the engine has started or [timeoutMs] passes, then returns ready().
     * For a background thread only.
     */
    fun awaitReady(timeoutMs: Long): Boolean {
        try {
            initLatch.await(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        return engineReady
    }

    /** English voices as id to a readable name, in a fixed order. Empty until the engine has started. */
    fun englishVoices(): List<Pair<String, String>> {
        val t = tts ?: return emptyList()
        return try {
            labelled(englishRaw(t))
        } catch (e: Exception) {
            Log.w(TAG, "could not list voices", e)
            emptyList()
        }
    }

    /**
     * Plays the chime, speaks [text] with the voice [voiceId] (or the default English
     * voice if blank or unknown), then calls [then] exactly once.
     */
    fun say(text: String, voiceId: String, then: () -> Unit) = onMain {
        val u = Utterance(text, voiceId, then)
        try {
            stopCurrent()
            if (closed || !engineReady) {
                u.finish()
                return@onMain
            }
            current = u
            u.start()
        } catch (e: Exception) {
            Log.w(TAG, "say failed", e)
            u.finish()
        }
    }

    /**
     * Gets the voice ready now, before any message needs it.
     *
     * The first time the engine uses a voice it has to load it, and on a Chromecast with Google TV
     * that took ten seconds: the chime played, the card came and went, and only then did the words
     * start. Saying one silent space ahead of time pays that cost while nobody is waiting. Safe to
     * call again; it stands aside while something is actually being said.
     */
    fun prepare(voiceId: String) = onMain {
        val t = tts
        if (t == null || closed || !engineReady || current != null) return@onMain
        try {
            pickVoice(t, voiceId)?.let { t.setVoice(it) }
            val silent = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 0f) }
            t.speak(" ", TextToSpeech.QUEUE_ADD, silent, "hearth-warm")
        } catch (e: Exception) {
            Log.w(TAG, "could not get the voice ready", e)
        }
    }

    /** Stops speech and the chime at once. The pending then() of the current say() is still called once. */
    fun stop() = onMain { stopCurrent() }

    /** Shuts the engine down. Safe to call more than once. */
    fun close() = onMain {
        if (closed) return@onMain
        closed = true
        engineReady = false
        stopCurrent()
        try {
            tts?.shutdown()
        } catch (e: Exception) {
            Log.w(TAG, "shutdown failed", e)
        }
    }

    private var initTries = 0

    private fun onInit(status: Int) {
        val t = tts
        if (t == null) {
            // The engine answered before the constructor handed the object back. Come round again
            // in a moment; after a few tries, give up and let whoever is waiting carry on.
            if (initTries++ < 20) {
                main.postDelayed({ onInit(status) }, 50L)
            } else {
                initLatch.countDown()
            }
            return
        }
        try {
            if (status == TextToSpeech.SUCCESS && !closed) {
                t.setAudioAttributes(attrs)
                t.setOnUtteranceProgressListener(progress)
                // Ready means the engine started and has English. Some engines have not listed
                // their voices yet at this moment, so a working English language counts too.
                engineReady = englishRaw(t).isNotEmpty() ||
                    t.isLanguageAvailable(java.util.Locale.ENGLISH) >= TextToSpeech.LANG_AVAILABLE
            }
        } catch (e: Exception) {
            Log.w(TAG, "speech engine failed to start", e)
            engineReady = false
        } finally {
            initLatch.countDown()
        }
    }

    private fun finishFor(id: String?) {
        val u = current ?: return
        if (u.id == id) u.finish()
    }

    private fun stopCurrent() {
        try {
            tts?.stop()
        } catch (e: Exception) {
            Log.w(TAG, "stop failed", e)
        }
        current?.finish()
    }

    private fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runSafely(block)
        } else {
            main.post { runSafely(block) }
        }
    }

    private fun runSafely(block: () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            Log.w(TAG, "speaker step failed", e)
        }
    }

    private fun englishRaw(t: TextToSpeech): List<Voice> =
        (t.voices ?: emptySet()).filter { it.locale?.language == "en" }.sortedBy { it.name }

    /**
     * Which voice actually speaks.
     *
     * The engine's own default on a Chromecast with Google TV is "en-us-x-iog-server": Google makes
     * those words on its servers, and on this TV that took about eight seconds, so the chime played
     * and the message was most of the way through its time before a word was said. A voice that the
     * TV can make itself starts at once. So unless a voice has been chosen by name, we take one
     * that needs no network, from the TV's own country where there is one.
     */
    private fun pickVoice(t: TextToSpeech, id: String): Voice? {
        val english = englishRaw(t)
        if (id.isNotBlank()) {
            english.firstOrNull { it.name == id }?.let { return it }
        }
        val onTv = english.filter { !it.isNetworkConnectionRequired }
        // Best of all is a voice the engine is already set up for: changing to a voice it has not
        // loaded cost ten seconds on this TV, which is longer than the message is on screen.
        val loaded = (t.defaultVoice ?: t.voice)?.locale?.country?.uppercase(Locale.ROOT)
        if (loaded != null) {
            onTv.firstOrNull { (it.locale?.country ?: "").uppercase(Locale.ROOT) == loaded }?.let { return it }
        }
        val here = Locale.getDefault().country.uppercase(Locale.ROOT)
        onTv.firstOrNull { (it.locale?.country ?: "").uppercase(Locale.ROOT) == here }?.let { return it }
        onTv.firstOrNull()?.let { return it }
        t.defaultVoice?.takeIf { it.locale?.language == "en" }?.let { return it }
        return english.firstOrNull()
    }

    /**
     * A short list a person can actually choose from. A TV's speech engine offers dozens of English
     * voices whose names are codes ("en-us-x-iom-local"), so showing them all is no help. We keep
     * the ones that work without the internet, put this TV's own country first, take a handful of
     * each, and call them "Voice 1", "Voice 2" and so on — the country only where it is not this
     * TV's own.
     */
    private fun labelled(voices: List<Voice>): List<Pair<String, String>> {
        val here = Locale.getDefault().country.uppercase(Locale.ROOT)
        val offline = voices.filter { !it.isNetworkConnectionRequired }.ifEmpty { voices }
        val byCountry = LinkedHashMap<String, MutableList<Voice>>()
        for (v in offline.sortedBy { it.name }) {
            val c = (v.locale?.country ?: "").uppercase(Locale.ROOT)
            byCountry.getOrPut(c) { ArrayList() }.add(v)
        }
        val order = byCountry.keys.sortedWith(compareBy({ if (it == here) 0 else 1 }, { it }))
        val out = ArrayList<Pair<String, String>>()
        for (c in order) {
            val mine = c == here
            val take = byCountry[c]!!.take(if (mine) PER_COUNTRY_HERE else PER_COUNTRY_OTHER)
            take.forEachIndexed { i, v ->
                val country = v.locale?.getDisplayCountry(Locale.ENGLISH) ?: ""
                val where = if (mine || country.isEmpty()) "" else "English ($country) · "
                out.add(v.name to (where + "Voice " + (i + 1)))
            }
            if (out.size >= MOST_VOICES) break
        }
        return out.take(MOST_VOICES)
    }


    private inner class Utterance(
        private val text: String,
        private val voiceId: String,
        private val then: () -> Unit,
    ) {
        val id = "hearth-speak-${seq.incrementAndGet()}"
        private val done = AtomicBoolean(false)
        private var spoke = false
        private var player: MediaPlayer? = null
        private var focusRequest: AudioFocusRequest? = null
        private var focusAsked = false

        fun start() {
            if (text.isBlank()) {
                finish()
                return
            }
            requestFocus()
            // the chime rings out under the first words instead of holding them back for 1.3 s
            playChime()
            speak()
        }

        private fun playChime(): Boolean = try {
            val afd = ctx.assets.openFd("chime.wav")
            try {
                val mp = MediaPlayer()
                player = mp
                mp.setAudioAttributes(attrs)
                mp.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
                mp.setOnCompletionListener { onMain { speak() } }
                mp.setOnErrorListener { _, _, _ ->
                    onMain { speak() }
                    true
                }
                mp.prepare()
                mp.start()
                true
            } finally {
                afd.close()
            }
        } catch (e: Exception) {
            Log.w(TAG, "chime failed, speaking without it", e)
            false
        }

        fun speak() {
            if (spoke || done.get()) return
            spoke = true
            try {
                val t = tts
                if (t == null || closed) {
                    finish()
                    return
                }
                val voice = pickVoice(t, voiceId)
                if (voice != null) {
                    Log.i(TAG, "speaking with " + voice.name +
                        (if (voice.isNetworkConnectionRequired) " (made on Google's servers: slow)" else " (made on the TV)"))
                    // setting the voice the engine already has can make it load the voice again
                    if (t.voice?.name != voice.name) t.setVoice(voice)
                } else {
                    t.setLanguage(Locale.US)
                }
                if (t.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) == TextToSpeech.ERROR) {
                    Log.w(TAG, "engine refused the text")
                    finish()
                }
            } catch (e: Exception) {
                Log.w(TAG, "speech failed", e)
                finish()
            }
        }

        private fun requestFocus() {
            val manager = am ?: return
            try {
                focusAsked = true
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(noFocusListener)
                        .build()
                    focusRequest = req
                    if (manager.requestAudioFocus(req) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                        Log.w(TAG, "audio focus not granted, speaking anyway")
                    }
                } else {
                    @Suppress("DEPRECATION")
                    manager.requestAudioFocus(
                        noFocusListener,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK,
                    )
                }
            } catch (e: Exception) {
                Log.w(TAG, "audio focus request failed", e)
            }
        }

        private fun releaseFocus() {
            if (!focusAsked) return
            focusAsked = false
            val manager = am ?: return
            try {
                val req = focusRequest
                focusRequest = null
                if (req != null) {
                    manager.abandonAudioFocusRequest(req)
                } else {
                    @Suppress("DEPRECATION")
                    manager.abandonAudioFocus(noFocusListener)
                }
            } catch (e: Exception) {
                Log.w(TAG, "audio focus release failed", e)
            }
        }

        /** Releases focus and the player, then calls then() once. Later calls do nothing. */
        fun finish() {
            if (!done.compareAndSet(false, true)) return
            if (current === this) current = null
            player?.let { mp ->
                try {
                    if (mp.isPlaying) mp.stop()
                } catch (e: Exception) {
                    // already stopped
                }
                try {
                    mp.release()
                } catch (e: Exception) {
                    Log.w(TAG, "player release failed", e)
                }
            }
            player = null
            releaseFocus()
            try {
                then()
            } catch (e: Exception) {
                Log.w(TAG, "then() threw", e)
            }
        }
    }
}
