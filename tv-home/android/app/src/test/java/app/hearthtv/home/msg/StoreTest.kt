package app.hearthtv.home.msg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StoreTest {
    // the send page's own address, shown on the TV so anyone can read it off and open it on a phone
    @Test fun cleanUrlAcceptsAWebAddressAndTidiesIt() {
        assertEquals("https://example.github.io/tv-message", Setup.cleanUrl("  https://example.github.io/tv-message/  "))
        assertEquals("https://example.github.io/tv-message", Setup.cleanUrl("example.github.io/tv-message"))   // https assumed
        assertEquals("http://192.168.1.20:8080/send", Setup.cleanUrl("http://192.168.1.20:8080/send"))
        assertNull(Setup.cleanUrl(""))
        assertNull(Setup.cleanUrl("   "))
        assertNull(Setup.cleanUrl("ftp://example.com"))
        assertNull(Setup.cleanUrl("not a web address"))
        assertNull(Setup.cleanUrl("https://"))
    }

    @Test fun shortUrlDropsTheSchemeSoItCanBeReadOffTheScreen() {
        assertEquals("example.github.io/tv-message", Setup.shortUrl("https://example.github.io/tv-message"))
        assertEquals("192.168.1.20:8080/send", Setup.shortUrl("http://192.168.1.20:8080/send"))
        assertEquals("", Setup.shortUrl(""))
    }

    @Test fun nextSecondsWalksTheListAndStopsAtTheEnds() {
        assertEquals(15, Setup.nextSeconds(10, +1))
        assertEquals(5, Setup.nextSeconds(10, -1))
        assertEquals(5, Setup.nextSeconds(5, -1))
        assertEquals(60, Setup.nextSeconds(60, +1))
        assertEquals(10, Setup.nextSeconds(7, +1))
    }
}
