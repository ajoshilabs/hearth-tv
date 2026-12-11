package app.hearthtv.home.msg

import android.content.Context

/**
 * The choices for the show time, and the relay and web address. The passphrase is typed in the
 * app's own settings, and the relay is the public one unless it is changed there later.
 */
object Setup {
    val SECONDS = listOf(5, 10, 15, 20, 30, 60)
    const val DEFAULT_SECONDS = 10
    private val RELAY = Regex("https?://[^\\s/]+(/\\S*[^\\s/])?")   // http is for a relay at home later; no trailing slash
    private val SCHEME = Regex("^[A-Za-z][A-Za-z0-9+.-]*://")
    const val DEFAULT_RELAY = "https://ntfy.sh"
    const val CAL_MIN = 1
    const val CAL_MAX = 5
    const val CAL_DEFAULT = 3

    /**
     * A web address to keep, or null if it is not one. "https://" is put in front when it is left
     * out, and a trailing "/" dropped, so what the TV shows is short enough to read off a screen.
     */
    fun cleanUrl(input: String): String? {
        val raw = input.trim()
        if (raw.isEmpty()) return null
        // "://" alone is not a scheme: "https://" on its own must not become "https://https:"
        val s = (if (SCHEME.containsMatchIn(raw)) raw else "https://$raw").trimEnd('/')
        return if (RELAY.matches(s)) s else null
    }

    /** The address without its "https://", for showing on screen. */
    fun shortUrl(url: String): String = url.replace(Regex("^https?://"), "")

    /** The next (step +1) or previous (-1) show time, stopping at the ends; an unknown time counts as 10. */
    fun nextSeconds(current: Int, step: Int): Int {
        val i = SECONDS.indexOf(current)
        if (i < 0) return DEFAULT_SECONDS
        return SECONDS[(i + step).coerceIn(0, SECONDS.lastIndex)]
    }
}

/** What the screen says under the rows. One place, so the service and the screen use the same words. */
object Status {
    const val CONNECTED = "Connected to the mailbox"
    const val TRYING = "Not connected. Trying again."
    const val NOT_SET_UP = "Not set up yet. Choose a family passphrase above."
    const val OFF = "Messages are off"
    const val NO_OVERLAY = "Not allowed to show over other apps. Run tools/setup.py on the computer."
    const val UNREADABLE = "A message could not be read. Check the family passphrase on that phone."
    const val GARBLED = "A message opened but made no sense. That phone may have an older version of the send page."
    const val CLOCK = "A message was dropped: that phone's clock and the TV's are more than a minute apart."
    const val TOO_OLD = "A message arrived too late to show (it was over a minute old)."
    fun last(time: String, name: String) = "Last message $time from $name"
}

/** Everything the app remembers, in its private storage. */
class Store(val ctx: Context) : Keep {
    private val prefs = ctx.getSharedPreferences("tvmessage", Context.MODE_PRIVATE)

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", true)
        set(v) = prefs.edit().putBoolean("enabled", v).apply()

    var seconds: Int
        get() = prefs.getInt("seconds", Setup.DEFAULT_SECONDS).let { if (it in Setup.SECONDS) it else Setup.DEFAULT_SECONDS }
        set(v) = prefs.edit().putInt("seconds", v).apply()

    /** The card's design (Styles.kt) and how solid it is, in percent. */
    var style: String
        get() = Styles.byId(prefs.getString("style", null)).id
        set(v) = prefs.edit().putString("style", v).apply()

    var opacity: Int
        get() = prefs.getInt("opacity", Styles.DEFAULT_OPACITY).let { if (it in Styles.OPACITY) it else Styles.DEFAULT_OPACITY }
        set(v) = prefs.edit().putInt("opacity", v).apply()

    /** Where the family's send page lives, shown on screen so a phone can be set up from it. */
    var sendPage: String
        get() = prefs.getString("send_page", "") ?: ""
        set(v) = prefs.edit().putString("send_page", v).apply()

    val relay: String get() = prefs.getString("relay", null)?.ifEmpty { null } ?: Setup.DEFAULT_RELAY

    /**
     * The family passphrase. The mailbox is not kept beside it: it is worked out from the
     * passphrase when the service starts, off the main thread, because that takes a moment.
     */
    val secret: String get() = prefs.getString("secret", "") ?: ""
    val isSetUp: Boolean get() = secret.isNotEmpty()

    fun setPassphrase(passphrase: String) {
        prefs.edit().putString("secret", passphrase).apply()
    }

    var status: String
        get() = prefs.getString("status", "") ?: ""
        set(v) = prefs.edit().putString("status", v).apply()

    var lastEvent: String
        get() = prefs.getString("last_event", "") ?: ""
        set(v) = prefs.edit().putString("last_event", v).apply()

    /** The message of the day, as it arrived. Its id is not kept: nothing needs it once it is up. */
    var motdText: String
        get() = prefs.getString("motd_text", "") ?: ""
        set(v) = prefs.edit().putString("motd_text", v).apply()

    var motdFrom: String
        get() = prefs.getString("motd_from", "") ?: ""
        set(v) = prefs.edit().putString("motd_from", v).apply()

    /** When the message of the day runs out (ms since 1970), or 0 until it is cleared. */
    var motdUntil: Long
        get() = prefs.getLong("motd_until", 0L)
        set(v) = prefs.edit().putLong("motd_until", v).apply()

    /** When the message of the day arrived on this TV (ms since 1970). */
    var motdAt: Long
        get() = prefs.getLong("motd_at", 0L)
        set(v) = prefs.edit().putLong("motd_at", v).apply()

    /** The calendar's events, as the JSON array [Wire.eventsJson] writes. */
    var calEvents: String
        get() = prefs.getString("cal_events", "[]") ?: "[]"
        set(v) = prefs.edit().putString("cal_events", v).apply()

    /** When the calendar arrived on this TV (ms since 1970). */
    var calAt: Long
        get() = prefs.getLong("cal_at", 0L)
        set(v) = prefs.edit().putLong("cal_at", v).apply()

    /** Whether the calendar is shown on the home screen. */
    var calOn: Boolean
        get() = prefs.getBoolean("cal_on", true)
        set(v) = prefs.edit().putBoolean("cal_on", v).apply()

    /** How many events the calendar shows, from 1 to 5. */
    var calCount: Int
        get() = prefs.getInt("cal_count", Setup.CAL_DEFAULT).coerceIn(Setup.CAL_MIN, Setup.CAL_MAX)
        set(v) = prefs.edit().putInt("cal_count", v.coerceIn(Setup.CAL_MIN, Setup.CAL_MAX)).apply()

    /** The message of the day if one is up at this moment, or null (none, or it has run out). */
    fun motdNow(): Motd? {
        if (motdText.isEmpty()) return null
        val m = Motd("", motdAt, motdFrom, motdText, motdUntil)
        return if (m.showingAt(System.currentTimeMillis())) m else null
    }

    /** The message of the day the home shows, and where it came from ("sent" or "daily"); none is (null, ""). */
    fun motdShowing(): Pair<Motd?, String> =
        Wire.pickMotd(Motd("", motdAt, motdFrom, motdText, motdUntil), dailyOn, dailyText, dailyFrom, System.currentTimeMillis())

    /** Whether the quote of the day is switched on (Daily). Off unless someone switches it on. */
    var dailyOn: Boolean
        get() = prefs.getBoolean("daily_on", false)
        set(v) = prefs.edit().putBoolean("daily_on", v).apply()

    /** The quote last fetched, or "". */
    var dailyText: String
        get() = prefs.getString("daily_text", "") ?: ""
        set(v) = prefs.edit().putString("daily_text", v).apply()

    /** Whoever said the quote last fetched, or "". */
    var dailyFrom: String
        get() = prefs.getString("daily_from", "") ?: ""
        set(v) = prefs.edit().putString("daily_from", v).apply()

    /** The day (yyyy-MM-dd) the quote was last picked for, so it turns over once a day. */
    var dailyFor: String
        get() = prefs.getString("daily_for", "") ?: ""
        set(v) = prefs.edit().putString("daily_for", v).apply()

    /** The hosted quote set last fetched (raw JSON), or "" to use the copy built into the app. */
    var dailyPool: String
        get() = prefs.getString("daily_pool", "") ?: ""
        set(v) = prefs.edit().putString("daily_pool", v).apply()

    /** When the hosted set was last fetched, so it is refreshed only now and then. */
    var dailyPoolAt: Long
        get() = prefs.getLong("daily_pool_at", 0L)
        set(v) = prefs.edit().putLong("daily_pool_at", v).apply()

    /** The calendar events not yet past at [nowMs], soonest first, at most [calCount]; none when the calendar is off. */
    fun calendarNow(nowMs: Long): List<Event> =
        if (!calOn) emptyList() else Wire.upcoming(Wire.eventsFrom(calEvents), nowMs, Wire.MAX_SHOWN)

    override fun setMotd(m: Motd) {
        prefs.edit()
            .putString("motd_text", m.text)
            .putString("motd_from", m.from)
            .putLong("motd_until", m.until)
            .putLong("motd_at", System.currentTimeMillis())
            .apply()
    }

    override fun clearMotd() {
        prefs.edit()
            .putString("motd_text", "")
            .putString("motd_from", "")
            .putLong("motd_until", 0L)
            .putLong("motd_at", 0L)
            .apply()
    }

    override fun setCalendar(c: Calendar) {
        val now = System.currentTimeMillis()
        // a merge keeps only what is still to come, so the cap of 100 is spent on the future, not the past
        val events = if (c.merge) Wire.joinEvents(Wire.eventsFrom(calEvents).filterNot { Wire.isPast(it, now) }, c.events) else c.events
        prefs.edit()
            .putString("cal_events", Wire.eventsJson(events))
            .putLong("cal_at", now)
            .apply()
    }

    override fun clearCalendar() {
        prefs.edit()
            .putString("cal_events", "[]")
            .putLong("cal_at", 0L)
            .apply()
    }
}
