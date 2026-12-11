package app.hearthtv.home.msg

import org.json.JSONArray
import org.json.JSONObject

/** One message, as the sender wrote it (after cleaning). */
data class Msg(val id: String, val sentAt: Long, val from: String, val text: String, val important: Boolean)

/** The message of the day. An empty [text] means "take it down"; [until] of 0 means "until it is cleared". */
data class Motd(val id: String, val sentAt: Long, val from: String, val text: String, val until: Long) {
    /** Whether it is still up at [nowMs]. */
    fun showingAt(nowMs: Long): Boolean = until == 0L || until > nowMs
}

/**
 * One calendar entry: when it starts (ms since 1970) and its title. [allDay] means only the day is
 * shown, never a time. [endsAt] is when it stops being current (ms since 1970), or 0 for no end given.
 */
/**
 * One calendar entry: when it starts, what it is, whether it lasts all day, when it stops counting,
 * and the name of the calendar it came from (merging mixes several, so an event has to say).
 */
data class Event(
    val at: Long,
    val title: String,
    val allDay: Boolean = false,
    val endsAt: Long = 0L,
    val from: String = "",
)

/**
 * The calendar the sender last sent. An empty [events] list means "take it down". [merge] means the
 * events join the ones already kept, rather than replacing them.
 */
data class Calendar(val id: String, val sentAt: Long, val from: String, val events: List<Event>, val merge: Boolean = false)

/**
 * The message inside the encrypted payload:
 * {"v":1,"id":"<16 hex>","t":<ms since 1970>,"from":"<name>","text":"<message>","important":<bool>}.
 * Anything that is not exactly that is not a message (null), never an error.
 *
 * The message of the day and the calendar come in the same envelope, marked by "kind". A payload
 * with no "kind" is a message, as every phone sent before there were other kinds.
 */
object Wire {
    const val MAX_TEXT = 200
    const val MAX_FROM = 24
    const val MAX_MOTD = 120
    const val MAX_EVENTS = 10
    const val MAX_TITLE = 60
    const val MAX_CAL_NAME = 40
    /** The most calendar events the TV keeps, whether a send replaced them or merged into them. */
    const val MAX_STORED_EVENTS = 100
    const val MAX_SHOWN = 24   // how many upcoming events the home may draw, before it groups them by calendar
    private val KINDS = setOf("message", "motd", "calendar")
    private val ID = Regex("[0-9a-f]{16}")
    private val SPACES = Regex("\\s+")

    /** "message", "motd" or "calendar"; "" when the payload is unreadable or of a kind nobody knows. */
    fun kindOf(json: String): String = try {
        kindIn(JSONObject(json)).takeIf { it in KINDS } ?: ""
    } catch (e: Exception) {
        ""
    }

    /** A message, or null: anything else, including a message of the day or a calendar, is not one. */
    fun parse(json: String): Msg? = try {
        val o = JSONObject(json)
        val id = o.optString("id")
        val text = clean(o.optString("text"))
        if (kindIn(o) != "message" || o.optInt("v") != 1 || !ID.matches(id) || !o.has("t") || text.isEmpty()) null
        else Msg(id, o.getLong("t"), cut(o.optString("from").trim(), MAX_FROM).ifEmpty { "Someone" }, text, o.optBoolean("important", false))
    } catch (e: Exception) {
        null
    }

    /** The message of the day, or null. An empty text is kept: it is the sender taking the last one down. */
    fun parseMotd(json: String): Motd? = try {
        val o = JSONObject(json)
        val id = o.optString("id")
        val until = o.optLong("until", -1L)
        if (kindIn(o) != "motd" || o.optInt("v") != 1 || !ID.matches(id) || !o.has("t") || until < 0) null
        else Motd(id, o.getLong("t"), sender(o), cleanTo(o.optString("text"), MAX_MOTD), until)
    } catch (e: Exception) {
        null
    }

    /** The calendar, or null. Events that cannot be read are left out; the rest are kept. */
    fun parseCalendar(json: String): Calendar? = try {
        val o = JSONObject(json)
        val id = o.optString("id")
        if (kindIn(o) != "calendar" || o.optInt("v") != 1 || !ID.matches(id) || !o.has("t")) null
        else Calendar(id, o.getLong("t"), sender(o), readEvents(o.getJSONArray("events")), o.optBoolean("merge", false))
    } catch (e: Exception) {
        null
    }

    /** The events not yet past at [nowMs], soonest first, at most [count]. */
    fun upcoming(events: List<Event>, nowMs: Long, count: Int): List<Event> =
        events.filterNot { isPast(it, nowMs) }.sortedBy { it.at }.take(count)

    /** Whether [e] has gone by at [nowMs]: its end once it has one, otherwise its start. */
    fun isPast(e: Event, nowMs: Long): Boolean = (if (e.endsAt > 0L) e.endsAt else e.at) < nowMs

    /**
     * Both lists together, soonest first: an exact duplicate (same time and same title, whatever
     * else it carries) is kept once, and at most [MAX_STORED_EVENTS] are kept.
     */
    fun joinEvents(a: List<Event>, b: List<Event>): List<Event> =
        (a + b).distinctBy { it.at to it.title }.sortedBy { it.at }.take(MAX_STORED_EVENTS)

    /**
     * The message of the day the home shows, and where it came from: a sent one still up ("sent"),
     * else the daily line when it is on and not empty ("daily", with no sender and no end), else none.
     */
    fun pickMotd(sent: Motd?, dailyOn: Boolean, daily: String, dailyFrom: String, nowMs: Long): Pair<Motd?, String> = when {
        sent != null && sent.text.isNotEmpty() && sent.showingAt(nowMs) -> sent to "sent"
        dailyOn && daily.isNotEmpty() -> Motd("", 0L, dailyFrom, daily, 0L) to "daily"
        else -> null to ""
    }

    /**
     * The Chanakya quotes short enough for the home's top line: each `quotes[].text` in the file,
     * cleaned, of at most [maxLen] characters. The longer verses stay in the set for a reader but
     * are not offered as the daily line, which is one or two lines at the top of the screen.
     *
     * The file is `{"author":"Chanakya","quotes":[{"text":"..."}, ...]}`; anything else gives an
     * empty list, never an error.
     */
    fun chanakyaQuotes(json: String, maxLen: Int): List<String> = try {
        val arr = JSONObject(json).getJSONArray("quotes")
        (0 until arr.length()).mapNotNull { i ->
            val t = clean(arr.optJSONObject(i)?.optString("text") ?: "")
            if (t.isNotEmpty() && t.length <= maxLen) t else null
        }
    } catch (e: Exception) {
        emptyList()
    }

    /** The events as the TV keeps them: a JSON array of {"t":...,"title":...}, with "d" and "e" only when set. */
    fun eventsJson(events: List<Event>): String =
        JSONArray().also { a -> events.forEach { a.put(eventJson(it)) } }.toString()

    /** The events [eventsJson] wrote, or none if they cannot be read. */
    fun eventsFrom(json: String): List<Event> = try {
        readEvents(JSONArray(json))
    } catch (e: Exception) {
        emptyList()
    }

    /** Line breaks and runs of spaces become one space; at most 200 characters, never half an emoji. */
    fun clean(text: String): String = cleanTo(text, MAX_TEXT)

    /** [clean], but cut to [max] characters instead. */
    fun cleanTo(text: String, max: Int): String = cut(SPACES.replace(text, " ").trim(), max)

    /** The letter in the sender's round badge. */
    fun initial(from: String): String {
        val name = from.trim()
        if (name.isEmpty()) return "?"
        return String(Character.toChars(name.codePointAt(0))).uppercase()
    }

    // the kind as sent, or "message" when there is none
    private fun kindIn(o: JSONObject): String = if (o.has("kind")) o.optString("kind") else "message"

    private fun sender(o: JSONObject): String = cut(o.optString("from").trim(), MAX_FROM).ifEmpty { "Someone" }

    // the optional fields are left out when they are the defaults, so a stored calendar stays small
    private fun eventJson(e: Event): JSONObject = JSONObject().put("t", e.at).put("title", e.title).apply {
        if (e.allDay) put("d", true)
        if (e.endsAt != 0L) put("e", e.endsAt)
        if (e.from.isNotEmpty()) put("n", e.from)
    }

    // sorted, so that when there are more than the most we keep, the soonest ones are the ones kept
    private fun readEvents(arr: JSONArray): List<Event> =
        (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val at = try {
                o.getLong("t")
            } catch (e: Exception) {
                return@mapNotNull null
            }
            val title = cleanTo(o.optString("title"), MAX_TITLE)
            if (title.isEmpty()) null
            else Event(at, title, o.optBoolean("d", false), endOf(o, at), cleanTo(o.optString("n"), MAX_CAL_NAME))
        }.sortedBy { it.at }.take(MAX_EVENTS)

    // an end before the start, or one that is not a number, is no end at all, so the event still shows
    private fun endOf(o: JSONObject, at: Long): Long {
        val e = o.optLong("e", 0L)
        return if (e >= at) e else 0L
    }

    // by code points, so a character outside the basic plane is kept whole or dropped whole
    private fun cut(s: String, max: Int): String =
        if (s.codePointCount(0, s.length) <= max) s else s.substring(0, s.offsetByCodePoints(0, max))
}
