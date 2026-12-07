package app.hearthtv.home.msg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class InboxTest {
    private var t = 1_000_000L
    private val inbox = Inbox { t }
    private fun msg(id: Int, sentAt: Long = t) = Msg("%016x".format(id), sentAt, "P", "hi", false)

    @Test fun aFreshMessageIsQueuedAndPolledOnce() {
        assertEquals(Verdict.QUEUED, inbox.offer(msg(1), awake = true))
        assertEquals(msg(1).id, inbox.poll()!!.id)
        assertNull(inbox.poll())
    }

    @Test fun asleepOldFutureAndDuplicateAreDropped() {
        assertEquals(Verdict.DROPPED_ASLEEP, inbox.offer(msg(1), awake = false))
        assertEquals(Verdict.DROPPED_OLD, inbox.offer(msg(2, t - 60_001), true))
        assertEquals(Verdict.QUEUED, inbox.offer(msg(3, t - 60_000), true))
        assertEquals(Verdict.DROPPED_CLOCK, inbox.offer(msg(4, t + 60_001), true))
        assertEquals(Verdict.DROPPED_DUPLICATE, inbox.offer(msg(3, t), true))
    }

    // the TV wakes and the sender tries again: a message dropped while asleep was never "seen"
    @Test fun aDroppedAsleepMessageIsNotRememberedAsSeen() {
        inbox.offer(msg(1), awake = false)
        assertEquals(Verdict.QUEUED, inbox.offer(msg(1), awake = true))
    }

    @Test fun holdsFiveInOrderAndDropsTheSixth() {
        (1..5).forEach { assertEquals(Verdict.QUEUED, inbox.offer(msg(it), true)) }
        assertEquals(Verdict.DROPPED_FULL, inbox.offer(msg(6), true))
        assertEquals(msg(1).id, inbox.poll()!!.id)
    }

    @Test fun atLeastThreeSecondsBetweenMessages() {
        inbox.offer(msg(1), true)
        inbox.offer(msg(2), true)
        assertNotNull(inbox.poll())
        t += 2_999
        assertNull(inbox.poll())
        t += 1
        assertEquals(msg(2).id, inbox.poll()!!.id)
    }

    // the service asks this to know whether to come back after the three second gap
    @Test fun sizeCountsWhatIsWaiting() {
        assertEquals(0, inbox.size)
        inbox.offer(msg(1), true)
        inbox.offer(msg(2), true)
        assertEquals(2, inbox.size)
        inbox.poll()
        assertEquals(1, inbox.size)
    }

    @Test fun clearEmptiesTheQueue() {
        inbox.offer(msg(1), true)
        inbox.clear()
        assertNull(inbox.poll())
    }
}
