package app.hearthtv.home.msg

enum class Verdict { QUEUED, DROPPED_OLD, DROPPED_CLOCK, DROPPED_DUPLICATE, DROPPED_ASLEEP, DROPPED_FULL }

/**
 * Which messages get shown, and when. A message is shown only if the TV is awake, it was sent
 * within the last minute (by the phone's clock against the TV's), it has not been queued before,
 * and fewer than five are waiting. Messages come out oldest first, at least three seconds apart.
 * Not thread-safe: its one caller (MessageService) uses it on the main thread.
 */
class Inbox(val now: () -> Long) {
    private val waiting = ArrayDeque<Msg>()
    private val seen = ArrayDeque<String>()   // ids admitted before, newest last
    private var lastPoll = Long.MIN_VALUE / 2

    fun offer(m: Msg, awake: Boolean): Verdict {
        val v = admit(m.id, m.sentAt, awake, room = waiting.size < MAX_WAITING)
        if (v == Verdict.QUEUED) waiting.addLast(m)
        return v
    }

    /**
     * The checks every payload gets, a message or not: the clock, the age, and seen before. An id is
     * remembered only when it passes, so a payload dropped for lack of room, or while the TV was
     * asleep, can still come again.
     *
     * [needsAwake] is true for a message, which there would be nobody to read with the screen off.
     * It is false for the message of the day and the calendar: those are not shown and gone, they
     * sit on the home screen, so one set last thing at night must still be there in the morning.
     */
    fun admit(id: String, sentAt: Long, awake: Boolean, room: Boolean = true, needsAwake: Boolean = true): Verdict {
        val age = now() - sentAt
        return when {
            needsAwake && !awake -> Verdict.DROPPED_ASLEEP
            age < -MAX_AGE_MS -> Verdict.DROPPED_CLOCK   // "sent" over a minute from now: the clocks differ
            age > MAX_AGE_MS -> Verdict.DROPPED_OLD
            id in seen -> Verdict.DROPPED_DUPLICATE
            !room -> Verdict.DROPPED_FULL
            else -> {
                seen.addLast(id)
                if (seen.size > MAX_SEEN) seen.removeFirst()
                Verdict.QUEUED
            }
        }
    }

    /** The next message to show, or null when none is waiting or the last one came out under three seconds ago. */
    fun poll(): Msg? {
        if (waiting.isEmpty() || now() - lastPoll < GAP_MS) return null
        lastPoll = now()
        return waiting.removeFirst()
    }

    /** How many are waiting to be shown. */
    val size: Int get() = waiting.size

    fun clear() = waiting.clear()

    companion object {
        const val MAX_AGE_MS = 60_000L
        const val GAP_MS = 3_000L
        const val MAX_WAITING = 5
        private const val MAX_SEEN = 50
    }
}
