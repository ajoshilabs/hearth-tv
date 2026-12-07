package app.hearthtv.home.msg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.pow

class StylesTest {
    @Test fun theDefaultIsMidnightAndAnUnknownIdFallsBackToIt() {
        assertEquals("midnight", Styles.ALL.first().id)
        assertEquals("midnight", Styles.byId("no-such-style").id)
        assertEquals("midnight", Styles.byId("").id)
        assertEquals("sunset", Styles.byId("sunset").id)
    }

    @Test fun idsAndNamesAreUnique() {
        assertEquals(Styles.ALL.size, Styles.ALL.map { it.id }.toSet().size)
        assertEquals(Styles.ALL.size, Styles.ALL.map { it.name }.toSet().size)
        assertTrue(Styles.ALL.size >= 6)
    }

    @Test fun nextWalksTheListAndWrapsRoundBothWays() {
        val first = Styles.ALL.first().id
        val last = Styles.ALL.last().id
        assertEquals(Styles.ALL[1].id, Styles.next(first, +1).id)
        assertEquals(first, Styles.next(last, +1).id)
        assertEquals(last, Styles.next(first, -1).id)
        assertEquals(first, Styles.next("no-such-style", +1).id)
    }

    @Test fun nextOpacityStopsAtTheEndsAndAnUnknownValueIsTheDefault() {
        assertEquals(listOf(50, 60, 70, 80, 90, 100), Styles.OPACITY)
        assertEquals(100, Styles.nextOpacity(90, +1))
        assertEquals(100, Styles.nextOpacity(100, +1))
        assertEquals(50, Styles.nextOpacity(50, -1))
        assertEquals(80, Styles.nextOpacity(90, -1))
        assertEquals(Styles.DEFAULT_OPACITY, Styles.nextOpacity(77, +1))
        assertEquals(90, Styles.DEFAULT_OPACITY)
    }

    @Test fun fillKeepsTheColourAndSetsHowSolidItIs() {
        assertEquals(0xFF0E1118.toInt(), Styles.fill(0xFF0E1118.toInt(), 100))
        assertEquals(0x800E1118.toInt(), Styles.fill(0xFF0E1118.toInt(), 50))
        assertEquals(0xE60E1118.toInt(), Styles.fill(0xFF0E1118.toInt(), 90))
        assertEquals(0xFF0E1118.toInt(), Styles.fill(0x000E1118, 100))   // whatever alpha came in is replaced
    }

    // Read from a sofa: the message and the sender line must stand out from both ends of the card's
    // gradient (WCAG contrast, 4.5 for the message, 3 for the smaller coloured label).
    @Test fun everyStyleKeepsItsTextReadable() {
        for (s in Styles.ALL) {
            for (bg in listOf(s.start, s.end)) {
                assertTrue("${s.id}: message text on its card", contrast(s.text, bg) >= 4.5)
                assertTrue("${s.id}: sender label on its card", contrast(s.label, bg) >= 3.0)
            }
            assertTrue("${s.id}: the letter in the badge", contrast(s.badgeText, s.badgeStart) >= 4.5 && contrast(s.badgeText, s.badgeEnd) >= 4.5)
        }
    }

    private fun contrast(a: Int, b: Int): Double {
        val (hi, lo) = listOf(luminance(a), luminance(b)).sortedDescending()
        return (hi + 0.05) / (lo + 0.05)
    }

    private fun luminance(c: Int): Double {
        fun ch(v: Int): Double { val x = v / 255.0; return if (x <= 0.03928) x / 12.92 else ((x + 0.055) / 1.055).pow(2.4) }
        return 0.2126 * ch(c shr 16 and 0xFF) + 0.7152 * ch(c shr 8 and 0xFF) + 0.0722 * ch(c and 0xFF)
    }
}
