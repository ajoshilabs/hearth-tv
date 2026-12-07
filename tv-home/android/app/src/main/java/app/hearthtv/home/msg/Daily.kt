package app.hearthtv.home.msg

import android.content.Context
import android.util.Log
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * A Chanakya quote each day, for the message of the day to fall back on. Off unless someone switches
 * it on in Home settings.
 *
 * The quotes are Chanakya Niti, public-domain English, and ship inside the app ([ASSET]) so the line
 * works at once and with no network. A copy can also be hosted (at [HOST]); when the TV can reach it
 * that copy is used instead, so the set can grow without a new app. Either way the TV sends nothing
 * about the household: the one request names only the app.
 *
 * A fresh quote is picked whenever the line is switched on, and once each new day. Picking is local
 * and instant; only refreshing the hosted copy touches the network, on its own thread.
 */
object Daily {
    private const val TAG = "hearthdaily"
    private const val ASSET = "chanakya.json"
    private const val HOST = "https://ajoshilabs.github.io/tv-message/chanakya/chanakya.json"
    private const val AUTHOR = "Chanakya"
    // Short enough for the home's top line (about two lines). The longer verses stay in the hosted
    // and in-app sets for a reader, but are not shown as the daily line.
    private const val MAX_LEN = 180
    private const val POOL_TTL_MS = 7L * 24 * 60 * 60 * 1000
    private const val CONNECT_MS = 8000
    private const val READ_MS = 20000

    /** How often a running service asks again. A day's quote is kept, so this only matters at a day's turn. */
    const val EVERY_MS = 6L * 60 * 60 * 1000

    private val io = Executors.newSingleThreadExecutor()
    private val fetching = AtomicBoolean(false)

    /** Whether the daily line is switched on. */
    fun enabled(ctx: Context): Boolean = try {
        Store(ctx.applicationContext).dailyOn
    } catch (e: Exception) {
        false
    }

    /** Switches the daily line on or off; true once it is kept. */
    fun setEnabled(ctx: Context, on: Boolean): Boolean = try {
        Store(ctx.applicationContext).dailyOn = on
        true
    } catch (e: Exception) {
        false
    }

    /** The quote last picked, or "". */
    fun text(ctx: Context): String = try {
        Store(ctx.applicationContext).dailyText
    } catch (e: Exception) {
        ""
    }

    /**
     * The line was just switched on: show a fresh quote now, whatever day it is. Returns at once; the
     * pick is done on a background thread so a hosted-copy refresh can run first without blocking.
     */
    fun onSwitchedOn(ctx: Context) = background(ctx) { s ->
        ensurePool(s)
        pickNew(s)
    }

    /**
     * Picks today's quote, if the line is on and today's has not been picked yet. Returns at once.
     * Called as the app starts and every few hours, so the quote turns over each new day.
     */
    fun refresh(ctx: Context) = background(ctx) { s ->
        // Pick when the day turns over, and also once to replace a quote left by an older source
        // (the daily line used to come from a web service) with a Chanakya one.
        val migrate = s.dailyText.isNotEmpty() && s.dailyFrom != AUTHOR
        if (s.dailyFor == today() && !migrate) return@background
        ensurePool(s)
        pickNew(s)
    }

    private inline fun background(ctx: Context, crossinline work: (Store) -> Unit) {
        try {
            val s = Store(ctx.applicationContext)
            if (!s.dailyOn) return
            if (!fetching.compareAndSet(false, true)) return
            io.execute {
                try {
                    work(s)
                } catch (e: Exception) {
                    Log.w(TAG, "daily quote failed: $e")
                } finally {
                    fetching.set(false)
                }
            }
        } catch (e: Exception) {
            fetching.set(false)
            Log.w(TAG, "could not start the daily quote: $e")
        }
    }

    // Keep the hosted copy fresh, best effort. A failure leaves whatever we have (the app's own copy
    // on a fresh TV), so the line always has quotes to pick from.
    private fun ensurePool(s: Store) {
        val fresh = s.dailyPool.isNotEmpty() && System.currentTimeMillis() - s.dailyPoolAt < POOL_TTL_MS
        if (fresh) return
        try {
            val got = get()
            if (Wire.chanakyaQuotes(got, MAX_LEN).isNotEmpty()) {
                s.dailyPool = got
                s.dailyPoolAt = System.currentTimeMillis()
            }
        } catch (e: Exception) {
            Log.i(TAG, "no hosted quotes just now, using the app's own set: $e")
        }
    }

    private fun poolJson(s: Store): String =
        s.dailyPool.ifEmpty {
            try {
                s.ctx.assets.open(ASSET).bufferedReader(Charsets.UTF_8).use { it.readText() }
            } catch (e: Exception) {
                Log.w(TAG, "could not read the built-in quotes: $e")
                ""
            }
        }

    // A new quote, never the one showing now when there is any other to choose.
    private fun pickNew(s: Store) {
        val all = Wire.chanakyaQuotes(poolJson(s), MAX_LEN)
        if (all.isEmpty()) return
        val pool = all.filter { it != s.dailyText }.ifEmpty { all }
        s.dailyText = pool.random()
        s.dailyFrom = AUTHOR
        s.dailyFor = today()
    }

    private fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    // The one plain request for the hosted copy. Redirects are not followed.
    private fun get(): String {
        val c = URL(HOST).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = CONNECT_MS
            c.readTimeout = READ_MS
            c.instanceFollowRedirects = false
            c.setRequestProperty("User-Agent", "HearthTV/" + app.hearthtv.home.BuildConfig.VERSION_NAME + " (TV home screen)")
            c.setRequestProperty("Accept", "application/json")
            val code = c.responseCode
            if (code != HttpURLConnection.HTTP_OK) throw IOException("HTTP $code")
            return c.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            c.disconnect()
        }
    }
}
