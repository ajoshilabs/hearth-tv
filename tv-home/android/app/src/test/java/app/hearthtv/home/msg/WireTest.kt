package app.hearthtv.home.msg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class WireTest {
    @Test fun parsesAGoodMessage() {
        val m = Wire.parse("""{"v":1,"id":"0123456789abcdef","t":1794700000000,"from":"Priya","text":"Dinner is ready","important":true}""")!!
        assertEquals(Msg("0123456789abcdef", 1794700000000, "Priya", "Dinner is ready", true), m)
    }

    @Test fun rejectsWhatIsNotAMessage() {
        assertNull(Wire.parse("not json"))
        assertNull(Wire.parse("""{"v":2,"id":"0123456789abcdef","t":1,"from":"a","text":"b"}"""))      // unknown version
        assertNull(Wire.parse("""{"v":1,"id":"xyz","t":1,"from":"a","text":"b"}"""))                    // id is not 16 hex
        assertNull(Wire.parse("""{"v":1,"id":"0123456789abcdef","t":1,"from":"a","text":"   "}"""))     // empty after cleaning
        assertNull(Wire.parse("""{"v":1,"id":"0123456789abcdef","from":"a","text":"b"}"""))             // no time
    }

    @Test fun importantDefaultsToFalseAndBlankNameIsSomeone() {
        val m = Wire.parse("""{"v":1,"id":"0123456789abcdef","t":5,"from":"  ","text":"hi"}""")!!
        assertFalse(m.important)
        assertEquals("Someone", m.from)
    }

    @Test fun cleanCollapsesWhitespaceAndCutsAt200WithoutSplittingAnEmoji() {
        assertEquals("a b c", Wire.clean("  a\nb\r\n\tc  "))
        val long = Wire.clean("x".repeat(5000))
        assertEquals(200, long.codePointCount(0, long.length))
        val cut = Wire.clean("😀".repeat(250))
        assertEquals(200, cut.codePointCount(0, cut.length))
        assertFalse(Character.isHighSurrogate(cut.last()))
    }

    @Test fun longNamesAreCutAt24AndInitialIsTheFirstLetterUppercased() {
        assertEquals(24, Wire.parse("""{"v":1,"id":"0123456789abcdef","t":5,"from":"${"n".repeat(90)}","text":"hi"}""")!!.from.length)
        assertEquals("P", Wire.initial("priya"))
        assertEquals("😀", Wire.initial("😀 mum"))
        assertEquals("?", Wire.initial(""))
    }
}
