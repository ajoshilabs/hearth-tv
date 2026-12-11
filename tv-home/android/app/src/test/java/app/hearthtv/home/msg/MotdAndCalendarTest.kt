package app.hearthtv.home.msg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Test

/** Remembers what the pipeline asked to keep, in place of the TV's Store. */
class FakeKeep : Keep {
    var lastMotd: Motd? = null
    var motdCleared = false
    var lastCalendar: Calendar? = null
    var calendarCleared = false
    override fun setMotd(m: Motd) { lastMotd = m }
    override fun clearMotd() { lastMotd = null; motdCleared = true }
    override fun setCalendar(c: Calendar) { lastCalendar = c }
    override fun clearCalendar() { lastCalendar = null; calendarCleared = true }
}

class MotdAndCalendarTest {
    private val id = "0123456789abcdef"
    private val t = 1_794_700_000_000L

    // JSONObject.quote puts the quotes on and escapes what is inside, so a newline or a tab in the
    // text under test makes a real payload rather than broken JSON.
    private fun motdJson(text: String = "Bins go out tonight", until: Long = 0, id: String = this.id) =
        """{"v":1,"id":"$id","t":$t,"kind":"motd","from":"Amit","text":${JSONObject.quote(text)},"until":$until}"""

    private fun event(at: Long, title: String) = """{"t":$at,"title":${JSONObject.quote(title)}}"""

    private fun calendarJson(vararg events: String) =
        """{"v":1,"id":"$id","t":$t,"kind":"calendar","from":"Amit","events":[${events.joinToString(",")}]}"""

    // a phone that has not been updated sends no "kind" at all, and its messages must keep working
    @Test fun aPayloadWithNoKindStillParsesAsAMessage() {
        val json = """{"v":1,"id":"$id","t":$t,"from":"Priya","text":"Dinner is ready","important":false}"""
        assertEquals("message", Wire.kindOf(json))
        assertEquals(Msg(id, t, "Priya", "Dinner is ready", false), Wire.parse(json))
    }

    @Test fun aMotdIsNotAMessageButParsesAsOne() {
        val json = motdJson()
        assertEquals("motd", Wire.kindOf(json))
        assertNull(Wire.parse(json))
        assertEquals(Motd(id, t, "Amit", "Bins go out tonight", 0), Wire.parseMotd(json))
    }

    @Test fun aCalendarIsNotAMessageEither() {
        val json = calendarJson(event(t + 1000, "Dentist"))
        assertEquals("calendar", Wire.kindOf(json))
        assertNull(Wire.parse(json))
        assertEquals(1, Wire.parseCalendar(json)!!.events.size)
    }

    @Test fun anUnknownKindIsNothingAtAll() {
        val json = """{"v":1,"id":"$id","t":$t,"kind":"poll","from":"a","text":"b"}"""
        assertEquals("", Wire.kindOf(json))
        assertNull(Wire.parse(json))
        assertNull(Wire.parseMotd(json))
        assertNull(Wire.parseCalendar(json))
    }

    @Test fun aMotdWhoseUntilHasPassedIsNoLongerShowing() {
        val m = Wire.parseMotd(motdJson(until = t + 1000))!!
        assertTrue(m.showingAt(t))
        assertFalse(m.showingAt(t + 1000))
    }

    @Test fun untilZeroMeansItStaysUntilCleared() {
        assertTrue(Wire.parseMotd(motdJson(until = 0))!!.showingAt(Long.MAX_VALUE))
    }

    @Test fun anEmptyMotdIsKeptAsEmptySoItCanTakeTheOldOneDown() {
        assertEquals("", Wire.parseMotd(motdJson(text = "   "))!!.text)
    }

    @Test fun aMotdIsCleanedLikeAMessageAndCutAt120() {
        assertEquals("a b", Wire.parseMotd(motdJson(text = "  a\n\tb  "))!!.text)
        val long = Wire.parseMotd(motdJson(text = "x".repeat(500)))!!.text
        assertEquals(120, long.codePointCount(0, long.length))
    }

    @Test fun moreThanTenEventsAreCutToTheSoonestTenAndSorted() {
        val json = calendarJson(*(12 downTo 1).map { event(t + it * 1000L, "E$it") }.toTypedArray())
        assertEquals((1..10).map { t + it * 1000L }, Wire.parseCalendar(json)!!.events.map { it.at })
    }

    @Test fun aTitleLongerThan60IsCutAndNotMidEmoji() {
        val title = Wire.parseCalendar(calendarJson(event(t, "😀".repeat(70))))!!.events.single().title
        assertEquals(60, title.codePointCount(0, title.length))
        assertFalse(Character.isHighSurrogate(title.last()))
    }

    // one bad event must not lose the calendar: the good ones are kept
    @Test fun aBadEventAmongGoodOnesIsSkippedAndTheRestKept() {
        val json = calendarJson(
            event(t + 1, "First"),
            """{"t":"soon","title":"Bad time"}""",
            event(t + 2, "   "),
            event(t + 3, "Last")
        )
        assertEquals(listOf(Event(t + 1, "First"), Event(t + 3, "Last")), Wire.parseCalendar(json)!!.events)
    }

    @Test fun anEmptyCalendarIsKeptAsEmptySoItCanBeTakenDown() {
        assertEquals(emptyList<Event>(), Wire.parseCalendar(calendarJson())!!.events)
    }

    @Test fun pastEventsAreDroppedAndTheCountIsRespected() {
        val events = listOf(Event(t + 3000, "c"), Event(t - 1, "past"), Event(t + 1000, "a"), Event(t + 2000, "b"))
        assertEquals(listOf(Event(t + 1000, "a"), Event(t + 2000, "b")), Wire.upcoming(events, t, 2))
        assertEquals(listOf(Event(t + 1000, "a")), Wire.upcoming(events, t, 1))
        assertEquals(3, Wire.upcoming(events, t, 5).size)
    }

    @Test fun storedEventsComeBackTheSameAndAGarbledStoreShowsNone() {
        val events = listOf(Event(t, "Dentist \"quoted\", too"), Event(t + 1, "School play"))
        assertEquals(events, Wire.eventsFrom(Wire.eventsJson(events)))
        assertEquals(emptyList<Event>(), Wire.eventsFrom("not json"))
    }

    // the replay and staleness checks are the message ones, so a motd or calendar is dropped the same way
    private val key = Crypto.keyFrom(Crypto.master("the family passphrase"))
    private val keep = FakeKeep()
    private fun pipeline(awake: Boolean = true) = Pipeline(key, Inbox { t }, keep) { awake }
    private fun sealed(json: String) = Crypto.seal(json, key)

    @Test fun aMotdIsKept() {
        assertSame(Outcome.MotdSet, pipeline().accept(sealed(motdJson())))
        assertEquals("Bins go out tonight", keep.lastMotd!!.text)
    }

    @Test fun anEmptyMotdTakesTheOldOneDownWhateverItsUntil() {
        pipeline().accept(sealed(motdJson()))
        assertSame(Outcome.MotdSet, pipeline().accept(sealed(motdJson(text = "", until = t - 1, id = "0123456789abcdee"))))
        assertTrue(keep.motdCleared)
        assertNull(keep.lastMotd)
    }

    @Test fun aMotdWhoseUntilHasAlreadyPassedIsDropped() {
        assertSame(Outcome.Ignored, pipeline().accept(sealed(motdJson(until = t - 1))))
        assertNull(keep.lastMotd)
    }

    @Test fun aResentMotdIsNotAppliedTwice() {
        val payload = sealed(motdJson())
        val p = pipeline()
        assertSame(Outcome.MotdSet, p.accept(payload))
        keep.lastMotd = null
        assertSame(Outcome.Ignored, p.accept(payload))
        assertNull(keep.lastMotd)
    }

    @Test fun aStaleMotdIsDroppedLikeAStaleMessage() {
        assertSame(Outcome.TooOld, pipeline().accept(sealed(motdJson().replace("\"t\":$t", "\"t\":${t - 120_000}"))))
        assertNull(keep.lastMotd)
    }

    @Test fun aMotdAndAMessageShareTheSeenList() {
        val p = pipeline()
        p.accept(sealed("""{"v":1,"id":"$id","t":$t,"from":"P","text":"hi","important":false}"""))
        assertSame(Outcome.Ignored, p.accept(sealed(motdJson())))
    }

    @Test fun aCalendarIsKept() {
        assertSame(Outcome.CalendarSet, pipeline().accept(sealed(calendarJson(event(t + 1000, "Dentist")))))
        assertEquals(listOf(Event(t + 1000, "Dentist")), keep.lastCalendar!!.events)
    }

    @Test fun anEmptyCalendarTakesTheOldOneDown() {
        assertSame(Outcome.CalendarSet, pipeline().accept(sealed(calendarJson())))
        assertTrue(keep.calendarCleared)
    }

    @Test fun aCalendarWithAClockAheadIsReportedLikeAMessage() {
        val json = calendarJson(event(t + 1000, "Dentist")).replace("\"t\":$t", "\"t\":${t + 120_000}")
        assertSame(Outcome.ClockAhead, pipeline().accept(sealed(json)))
        assertNull(keep.lastCalendar)
    }

    // a merge is a flag on the calendar: absent or false replaces, as it always has
    @Test fun aCalendarMarkedMergeJoinsAndOneWithoutTheFlagReplaces() {
        val base = calendarJson(event(t + 1000, "Dentist"))
        assertTrue(Wire.parseCalendar(base.replace("\"kind\":\"calendar\"", "\"kind\":\"calendar\",\"merge\":true"))!!.merge)
        assertFalse(Wire.parseCalendar(base.replace("\"kind\":\"calendar\"", "\"kind\":\"calendar\",\"merge\":false"))!!.merge)
        assertFalse(Wire.parseCalendar(base)!!.merge)
    }

    @Test fun joiningDropsAnExactDuplicateButKeepsTwoAtTheSameTimeWithDifferentTitles() {
        val a = listOf(Event(t, "Dentist"), Event(t + 1000, "School"))
        val b = listOf(Event(t, "Dentist"), Event(t, "Haircut"))
        assertEquals(listOf(Event(t, "Dentist"), Event(t, "Haircut"), Event(t + 1000, "School")), Wire.joinEvents(a, b))
    }

    @Test fun joiningKeepsTwoWithTheSameTitleAtDifferentTimes() {
        assertEquals(
            listOf(Event(t, "Bins"), Event(t + 1000, "Bins")),
            Wire.joinEvents(listOf(Event(t, "Bins")), listOf(Event(t + 1000, "Bins")))
        )
    }

    @Test fun joiningSortsAndKeepsAtMostAHundred() {
        val a = (61..120).map { Event(t + it * 1000L, "B$it") }
        val b = (1..60).map { Event(t + it * 1000L, "A$it") }
        val joined = Wire.joinEvents(a, b)
        assertEquals(100, joined.size)
        assertEquals((1..100).map { t + it * 1000L }, joined.map { it.at })
    }

    @Test fun chanakyaQuotesReadsTextsAndDropsTheTooLong() {
        val json = """{"author":"Chanakya","quotes":[
            {"text":"  Fortune  favours\n the brave "},
            {"text":"${"x".repeat(200)}"},
            {"text":""},
            {"text":"A short maxim."}
        ]}"""
        val got = Wire.chanakyaQuotes(json, 180)
        // whitespace collapsed, the 200-char one dropped (over 180), the empty one dropped
        assertEquals(listOf("Fortune favours the brave", "A short maxim."), got)
        assertEquals(emptyList<String>(), Wire.chanakyaQuotes("not json", 180))
        assertEquals(emptyList<String>(), Wire.chanakyaQuotes("""{"quotes":[]}""", 180))
    }

    // the message of the day: a sent one still up beats the daily line; the daily line shows when none is
    private val sentNow = Motd(id, t, "Amit", "Bins go out tonight", 0)

    @Test fun aSentOneStillUpBeatsTheDailyLine() {
        assertEquals(sentNow to "sent", Wire.pickMotd(sentNow, true, "Be kind", "Someone Wise", t))
    }

    @Test fun aSentOneThatHasRunOutGivesWayToTheDailyLine() {
        val runOut = Motd(id, t, "Amit", "Bins", t + 1000)
        assertEquals(Motd("", 0L, "Someone Wise", "Be kind", 0L) to "daily", Wire.pickMotd(runOut, true, "Be kind", "Someone Wise", t + 1000))
    }

    @Test fun aSentOneThatIsEmptyDoesNotCoverTheDailyLine() {
        assertEquals("daily", Wire.pickMotd(Motd(id, t, "Amit", "", 0), true, "Be kind", "Someone Wise", t).second)
    }

    @Test fun withNoSentOneTheDailyLineShows() {
        assertEquals("daily", Wire.pickMotd(null, true, "Be kind", "Someone Wise", t).second)
    }

    @Test fun withTheDailyLineOffOrEmptyAndNoSentOneThereIsNothing() {
        assertEquals(null to "", Wire.pickMotd(null, false, "Be kind", "Someone Wise", t))
        assertEquals(null to "", Wire.pickMotd(null, true, "", "", t))
    }

    // all-day events and runs of days: an event is current until its end, not just its start
    private val day = 86_400_000L
    private val runStart = t
    private val runEnd = t + 3 * day - 1

    private fun eventWith(at: Long, title: String, extra: String) = """{"t":$at,"title":${JSONObject.quote(title)}$extra}"""

    @Test fun theAllDayAndEndFieldsParseWhenPresent() {
        val json = calendarJson(eventWith(runStart, "Thanksgiving Break", ",\"d\":true,\"e\":$runEnd"))
        assertEquals(listOf(Event(runStart, "Thanksgiving Break", true, runEnd)), Wire.parseCalendar(json)!!.events)
    }

    @Test fun anEventWithNeitherFieldParsesAsItDidBefore() {
        val e = Wire.parseCalendar(calendarJson(event(t + 1000, "Dentist")))!!.events.single()
        assertEquals(Event(t + 1000, "Dentist"), e)
        assertFalse(e.allDay)
        assertEquals(0L, e.endsAt)
    }

    @Test fun anEndBeforeTheStartIsIgnoredAndTheEventSurvives() {
        val json = calendarJson(eventWith(t + 1000, "Dentist", ",\"e\":$t"))
        assertEquals(listOf(Event(t + 1000, "Dentist")), Wire.parseCalendar(json)!!.events)
    }

    @Test fun aNonNumericEndIsIgnoredAndTheEventSurvives() {
        val json = calendarJson(eventWith(t + 1000, "Dentist", ",\"e\":\"soon\""))
        assertEquals(listOf(Event(t + 1000, "Dentist")), Wire.parseCalendar(json)!!.events)
    }

    @Test fun anAllDayEventIsCurrentDuringItsDayAndPastAfterItsEnd() {
        val dayEnd = runStart + day - 1
        val e = Event(runStart, "First Day of School", true, dayEnd)
        assertEquals(listOf(e), Wire.upcoming(listOf(e), runStart + 1000, 5))
        assertEquals(listOf(e), Wire.upcoming(listOf(e), dayEnd, 5))
        assertTrue(Wire.upcoming(listOf(e), dayEnd + 1, 5).isEmpty())
    }

    @Test fun aRunOfDaysStaysCurrentOnItsMiddleDaysAndGoesOnceTheLastIsOver() {
        val run = Event(runStart, "Thanksgiving Break", true, runEnd)
        assertEquals(listOf(run), Wire.upcoming(listOf(run), runStart + day + 12 * 3_600_000L, 5))
        assertEquals(listOf(run), Wire.upcoming(listOf(run), runStart + 2 * day, 5))
        assertTrue(Wire.upcoming(listOf(run), runEnd + 1, 5).isEmpty())
    }

    @Test fun aTimedEventWithNoEndIsPastOnceItsOwnTimeHasGone() {
        val timed = Event(t + 1000, "Dentist")
        assertEquals(listOf(timed), Wire.upcoming(listOf(timed), t + 1000, 5))
        assertTrue(Wire.upcoming(listOf(timed), t + 1001, 5).isEmpty())
    }

    @Test fun storedEventsKeepTheAllDayFlagAndTheEnd() {
        val events = listOf(Event(runStart, "Thanksgiving Break", true, runEnd), Event(t + 1000, "Dentist"))
        assertEquals(events, Wire.eventsFrom(Wire.eventsJson(events)))
    }

    @Test fun theOptionalFieldsAreLeftOutOfStorageWhenTheyAreTheDefaults() {
        val stored = JSONArray(Wire.eventsJson(listOf(Event(t + 1000, "Dentist")))).getJSONObject(0)
        assertFalse(stored.has("d"))
        assertFalse(stored.has("e"))
    }

    @Test fun anOldStoredCalendarWithOnlyTAndTitleStillReads() {
        assertEquals(listOf(Event(t + 1000, "Dentist", false, 0L)), Wire.eventsFrom("""[{"t":${t + 1000},"title":"Dentist"}]"""))
    }

    @Test fun joiningTreatsTheSameTimeAndTitleAsOneEvenIfTheExtraFieldsDiffer() {
        val timed = Event(runStart, "Thanksgiving Break")
        val allDay = Event(runStart, "Thanksgiving Break", true, runEnd)
        assertEquals(listOf(timed), Wire.joinEvents(listOf(timed), listOf(allDay)))
    }

    // Merging mixes calendars, so each event says which one it came from.
    @Test fun anEventCarriesTheNameOfItsCalendar() {
        val json = """{"v":1,"id":"$id","t":$t,"kind":"calendar","from":"Amit","events":[{"t":$t,"title":"Break","n":"ASD School Calendar"}]}"""
        assertEquals("ASD School Calendar", Wire.parseCalendar(json)!!.events[0].from)
    }

    @Test fun aCalendarNameIsCutAtForty() {
        val long = "C".repeat(80)
        val json = """{"v":1,"id":"$id","t":$t,"kind":"calendar","from":"Amit","events":[{"t":$t,"title":"Break","n":${JSONObject.quote(long)}}]}"""
        assertEquals(40, Wire.parseCalendar(json)!!.events[0].from.length)
    }

    @Test fun anEventWithNoCalendarNameIsStillFine() {
        val json = """{"v":1,"id":"$id","t":$t,"kind":"calendar","from":"Amit","events":[{"t":$t,"title":"Break"}]}"""
        assertEquals("", Wire.parseCalendar(json)!!.events[0].from)
    }

    @Test fun theCalendarNameSurvivesBeingStored() {
        val e = listOf(Event(t, "Break", true, t + 86_400_000L, "ASD School Calendar"))
        assertEquals(e, Wire.eventsFrom(Wire.eventsJson(e)))
    }

    // the same event under two names is still one event: the one already kept wins
    @Test fun theNameDoesNotMakeItADifferentEvent() {
        val a = listOf(Event(t, "Break", from = "School"))
        val b = listOf(Event(t, "Break", from = "Family"))
        val joined = Wire.joinEvents(a, b)
        assertEquals(1, joined.size)
        assertEquals("School", joined[0].from)
    }
}
