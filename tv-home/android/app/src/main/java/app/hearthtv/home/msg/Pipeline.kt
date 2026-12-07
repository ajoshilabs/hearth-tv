package app.hearthtv.home.msg

/** What became of one payload from the mailbox. */
sealed class Outcome {
    data class Queued(val m: Msg) : Outcome()
    /** Not sealed with this family's passphrase: a phone with the wrong one. */
    object Unreadable : Outcome()
    /** It opened, so the passphrase is right, but what was inside was not a message. */
    object Garbled : Outcome()
    /** "Sent" more than a minute from now: that phone's clock is ahead of the TV's. */
    object ClockAhead : Outcome()
    /** Over a minute old. A slow clock, or the TV was off or asleep when it was sent. */
    object TooOld : Outcome()
    /** Dropped for a reason nobody needs telling: seen before, the TV asleep, too many waiting, or a message of the day already run out. */
    object Ignored : Outcome()
    /** The message of the day was kept, or taken down by an empty one. */
    object MotdSet : Outcome()
    /** The calendar was kept, or taken down by an empty one. */
    object CalendarSet : Outcome()
}

/** Where the message of the day and the calendar are kept: the TV's Store, or a fake in the tests. */
interface Keep {
    /** Keeps this message of the day, as it arrived. */
    fun setMotd(m: Motd)
    /** Takes the message of the day down. */
    fun clearMotd()
    /** Keeps this calendar, as it arrived. */
    fun setCalendar(c: Calendar)
    /** Takes the calendar down. */
    fun clearCalendar()
}

/** From a payload off the wire to what it asks for: a message to the inbox, or a message of the day or calendar to keep. */
class Pipeline(private val key: ByteArray, private val inbox: Inbox, private val keep: Keep, private val awake: () -> Boolean) {
    fun accept(payload: String): Outcome {
        val opened = Crypto.open(payload, key) ?: return Outcome.Unreadable
        return when (Wire.kindOf(opened)) {
            "message" -> message(opened)
            "motd" -> motd(opened)
            "calendar" -> calendar(opened)
            else -> Outcome.Garbled
        }
    }

    private fun message(json: String): Outcome {
        val m = Wire.parse(json) ?: return Outcome.Garbled
        val v = inbox.offer(m, awake())
        return if (v == Verdict.QUEUED) Outcome.Queued(m) else dropped(v)
    }

    // the same checks as a message, so a replayed or stale one is dropped the same way and never kept twice
    private fun motd(json: String): Outcome {
        val m = Wire.parseMotd(json) ?: return Outcome.Garbled
        val v = inbox.admit(m.id, m.sentAt, awake(), needsAwake = false)
        if (v != Verdict.QUEUED) return dropped(v)
        // an empty text is the send page's Clear, which takes the old one down whatever its "until" says
        if (m.text.isEmpty()) keep.clearMotd()
        else if (!m.showingAt(inbox.now())) return Outcome.Ignored
        else keep.setMotd(m)
        return Outcome.MotdSet
    }

    private fun calendar(json: String): Outcome {
        val c = Wire.parseCalendar(json) ?: return Outcome.Garbled
        val v = inbox.admit(c.id, c.sentAt, awake(), needsAwake = false)
        if (v != Verdict.QUEUED) return dropped(v)
        // an empty list that replaces takes the calendar down; an empty merge joins nothing, so it changes nothing
        if (c.events.isEmpty()) { if (!c.merge) keep.clearCalendar() } else keep.setCalendar(c)
        return Outcome.CalendarSet
    }

    // only worth saying when the TV was awake to have shown it: otherwise it is the ordinary "the TV was off" case
    private fun dropped(v: Verdict): Outcome = when (v) {
        Verdict.DROPPED_CLOCK -> Outcome.ClockAhead
        Verdict.DROPPED_OLD -> if (awake()) Outcome.TooOld else Outcome.Ignored
        else -> Outcome.Ignored
    }
}
