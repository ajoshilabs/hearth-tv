package app.hearthtv.home.msg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class PipelineTest {
    private var t = 1_794_700_000_000L
    private val key = Crypto.keyFrom(Crypto.master("the family passphrase"))
    private fun sealed(id: String = "0123456789abcdef", at: Long = t, text: String = "hi") =
        Crypto.seal("""{"v":1,"id":"$id","t":$at,"from":"Priya","text":"$text","important":false}""", key)
    private fun pipeline(awake: Boolean = true) = Pipeline(key, Inbox { t }, FakeKeep()) { awake }

    @Test fun aGoodPayloadIsQueued() {
        assertEquals("hi", (pipeline().accept(sealed()) as Outcome.Queued).m.text)
    }

    @Test fun aPayloadFromAnotherPassphraseIsUnreadable() {
        assertSame(Outcome.Unreadable, pipeline().accept(Crypto.seal("""{"v":1}""", Crypto.keyFrom(Crypto.master("another passphrase")))))
        assertSame(Outcome.Unreadable, pipeline().accept("junk"))
    }

    // the passphrase was right but the message was not one: a different version of the send page,
    // and telling that person to check their passphrase would send them the wrong way
    @Test fun aPayloadThatOpensButIsNotAMessageIsGarbledNotUnreadable() {
        assertSame(Outcome.Garbled, pipeline().accept(Crypto.seal("not json", key)))
        assertSame(Outcome.Garbled, pipeline().accept(Crypto.seal("""{"v":99,"id":"0123456789abcdef","t":5,"from":"a","text":"b"}""", key)))
    }

    @Test fun aPhoneWhoseClockIsAheadIsReportedSeparately() {
        assertSame(Outcome.ClockAhead, pipeline().accept(sealed(at = t + 120_000)))
    }

    // the other half of a clock that disagrees: this one must not be silent either
    @Test fun aMessageOverAMinuteOldIsReportedWhileTheTvIsAwake() {
        assertSame(Outcome.TooOld, pipeline().accept(sealed(at = t - 120_000)))
    }

    @Test fun anOldMessageIsNotWorthMentioningWhileTheTvIsAsleep() {
        assertSame(Outcome.Ignored, pipeline(awake = false).accept(sealed(at = t - 120_000)))
    }

    @Test fun duplicateAndAsleepAreIgnoredQuietly() {
        val p = pipeline()
        p.accept(sealed())
        assertSame(Outcome.Ignored, p.accept(sealed()))                                 // same id again
        assertSame(Outcome.Ignored, pipeline(awake = false).accept(sealed()))
    }
}
