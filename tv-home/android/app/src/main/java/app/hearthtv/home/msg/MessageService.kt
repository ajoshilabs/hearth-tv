package app.hearthtv.home.msg

import app.hearthtv.home.R

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Listens to the mailbox while the TV is on and shows what arrives: relay -> pipeline (open, read,
 * inbox rules) -> banner, one message at a time. A foreground service, so the TV keeps it running;
 * started when the TV starts (Boot) and whenever the TV Message screen opens. "Messages: Off" on
 * that screen stops it altogether.
 */
class MessageService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var store: Store
    private lateinit var banner: Banner
    private val inbox = Inbox { System.currentTimeMillis() }
    private var relay: Relay? = null
    private var pipeline: Pipeline? = null
    private var begun = false
    private var startedWith: Pair<String, String>? = null   // the relay and passphrase this connection is for

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        banner = Banner(this)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "TV Message", NotificationManager.IMPORTANCE_LOW))
        val note = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.icon)
            .setContentTitle("TV Message")
            .setContentText("Listening for messages")
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else startForeground(1, note)
        // The TV's speech engine takes seconds to start: get it going now, not when a message lands.
        app.hearthtv.home.speak.Say.warm(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!store.enabled || !store.isSetUp) {
            stopSelf()
            return START_NOT_STICKY
        }
        // Someone changed the passphrase or the relay: that is a different mailbox, so let this
        // connection go and open the new one. Asking the service to stop and start again instead
        // does not work: Android may hand the new start to this same instance before the stop
        // takes effect, and then nothing reconnects and messages quietly go to the old mailbox.
        val wanted = store.relay to store.secret
        if (begun && startedWith != wanted) stopListening()
        if (!begun) begin()
        // the line from Wikipedia: asked for now, then every six hours; removed first so starts never stack loops
        main.removeCallbacks(dailyLater)
        dailyTick()
        return START_STICKY
    }

    /** Asks for the daily line (it does nothing unless that is on and not yet fetched today), then again later. */
    private val dailyLater = Runnable { dailyTick() }
    private fun dailyTick() {
        Daily.refresh(this)
        main.postDelayed(dailyLater, Daily.EVERY_MS)
    }

    /** Lets the current connection go, leaving the service itself running. */
    private fun stopListening() {
        begun = false
        startedWith = null
        main.removeCallbacks(pumpLater)
        relay?.stop()
        relay = null
        pipeline = null
        banner.hide()
        inbox.clear()
    }

    private fun begin() {
        begun = true
        val secret = store.secret
        val base = store.relay
        startedWith = base to secret
        store.status = Status.TRYING
        // stretching the passphrase into the key and the mailbox's name takes a moment on
        // this TV (100000 rounds): off the main thread
        Thread {
            val family = Passphrase.family(secret)
            main.post {
                if (!begun) return@post
                val power = getSystemService(PowerManager::class.java)
                pipeline = Pipeline(family.key, inbox, store) { power.isInteractive }
                relay = Relay(base, family.topic,
                    onBody = { body -> main.post { arrived(body) } },
                    onState = { up -> main.post { if (begun) store.status = if (up) Status.CONNECTED else Status.TRYING } }
                ).also { it.start() }
            }
        }.start()
    }

    private fun arrived(payload: String) {
        val p = pipeline ?: return
        when (p.accept(payload)) {
            is Outcome.Queued -> pump()
            Outcome.Unreadable -> store.lastEvent = Status.UNREADABLE
            Outcome.Garbled -> store.lastEvent = Status.GARBLED
            Outcome.ClockAhead -> store.lastEvent = Status.CLOCK
            Outcome.TooOld -> store.lastEvent = Status.TOO_OLD
            Outcome.Ignored -> Log.i(TAG, "a message was dropped (seen before, the TV asleep, or too many waiting)")
            // kept on the TV for the home screen to draw; nothing is shown from here
            Outcome.MotdSet, Outcome.CalendarSet -> Log.i(TAG, "the message of the day or the calendar was kept")
        }
    }

    /** Shows the next waiting message if nothing is showing; comes back by itself while any wait. */
    private val pumpLater = Runnable { pump() }
    private fun pump() {
        main.removeCallbacks(pumpLater)
        if (!begun || banner.showing) return   // the banner's onDone pumps again
        if (!banner.canShow()) { inbox.clear(); return }   // the screen says why (Status.NO_OVERLAY)
        val m = inbox.poll()
        if (m == null) {
            if (inbox.size > 0) main.postDelayed(pumpLater, Inbox.GAP_MS)   // inside the three second gap
            return
        }
        store.lastEvent = Status.last(SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date()), m.from)
        if (m.important) showSpoken(m) else banner.show(m, store.seconds, Styles.byId(store.style), store.opacity) { pump() }
    }

    /**
     * An important message: the card goes up at once and the voice starts alongside it, rather
     * than the card waiting for the speech engine. The card stays up until the TV has finished
     * speaking. A cold engine may take a moment; the card is already showing meanwhile.
     */
    private fun showSpoken(m: Msg) {
        banner.show(m, store.seconds, Styles.byId(store.style), store.opacity) { pump() }
        if (banner.shownId != m.id) return
        banner.hold()
        app.hearthtv.home.speak.Say.whenReady(this, READY_WAIT_MS) { canSpeak ->
            // dismissed or replaced while the engine was starting: say nothing for it
            if (!begun || banner.shownId != m.id) return@whenReady
            if (canSpeak) app.hearthtv.home.speak.Say.aloud(this, m.from, m.text) { banner.release() }
            else banner.release()
        }
    }

    override fun onDestroy() {
        begun = false
        app.hearthtv.home.speak.Say.hush()
        app.hearthtv.home.speak.Say.close()
        main.removeCallbacks(pumpLater)
        main.removeCallbacks(dailyLater)
        relay?.stop()
        relay = null
        banner.hide()
        inbox.clear()
        if (!store.enabled) store.status = Status.OFF
        super.onDestroy()
    }

    companion object {
        private const val TAG = "tvmessage"
        private const val CHANNEL = "messages"
        // How long a cold speech engine may hold a message back so the two start together.
        private const val READY_WAIT_MS = 2500L

        /** Starts listening, if messages are on and the TV has been set up. Safe to call any number of times. */
        fun start(ctx: Context) {
            val store = Store(ctx)
            if (!store.enabled || !store.isSetUp) return
            try { ctx.startForegroundService(Intent(ctx, MessageService::class.java)) } catch (e: Exception) { Log.w(TAG, "could not start: $e") }
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, MessageService::class.java))
        }
    }
}
