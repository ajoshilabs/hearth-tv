package app.hearthtv.home.msg

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

class CryptoTest {
    private val vector = JSONObject(File("../../../testdata/vector.json").readText())

    /**
     * testdata/vector.json is shared with the send page, and its passphrase has a letter outside
     * ASCII on purpose: a PBKDF2 that turned the passphrase into bytes any other way (the low byte
     * of each character, as some providers do) would derive a different key here and every message
     * from a phone would be unreadable.
     */
    @Test fun derivesTheSharedVectorsKeyFromAPassphraseWithAnAccent() {
        val key = Crypto.master(vector.getString("passphrase")).let { Crypto.keyFrom(it) }
        assertEquals(vector.getString("key_hex"), key.joinToString("") { "%02x".format(it) })
    }

    @Test fun opensTheSharedVector() {
        val key = Crypto.keyFrom(Crypto.master(vector.getString("passphrase")))
        assertEquals(32, key.size)
        assertEquals(vector.getString("plain"), Crypto.open(vector.getString("payload"), key))
    }

    @Test fun sealThenOpenRoundTripsAndUsesAFreshIvEachTime() {
        val key = Crypto.keyFrom(Crypto.master("some family passphrase"))
        val a = Crypto.seal("héllo 😀", key)
        val b = Crypto.seal("héllo 😀", key)
        assertNotEquals(a, b)
        assertEquals("héllo 😀", Crypto.open(a, key))
    }

    @Test fun wrongKeyTamperingAndJunkAllReturnNull() {
        val key = Crypto.keyFrom(Crypto.master("some family passphrase"))
        val p = Crypto.seal("hi", key)
        assertNull(Crypto.open(p, Crypto.keyFrom(Crypto.master("another family passphrase"))))
        assertNull(Crypto.open(p.dropLast(2) + "AA", key))
        assertNull(Crypto.open("", key))
        assertNull(Crypto.open("!!!not base64!!!", key))
        assertNull(Crypto.open("AAAA", key))
    }

    /** Our own PBKDF2, against RFC 6070's sister vector for HMAC-SHA256 (password "password", salt "salt"). */
    @Test fun pbkdf2MatchesAKnownAnswer() {
        val out = Crypto.pbkdf2("password".toByteArray(), "salt".toByteArray(), 4096, 32)
        assertEquals("c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a", out.joinToString("") { "%02x".format(it) })
    }
}
