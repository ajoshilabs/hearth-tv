package app.hearthtv.home.msg

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PassphraseTest {
    private val vector = JSONObject(File("../../../testdata/vector.json").readText())

    @Test fun cleanTrimsAndAcceptsTwelveToAHundredCharacters() {
        assertEquals("blue-mango-river-42", Passphrase.clean("  blue-mango-river-42 \n"))
        assertEquals("twelve chars", Passphrase.clean("twelve chars"))          // spaces inside are kept
        assertNull(Passphrase.clean("eleven char"))
        assertNull(Passphrase.clean("           "))
        assertNull(Passphrase.clean(""))
        assertEquals(100, Passphrase.clean("x".repeat(100))!!.length)
        assertNull(Passphrase.clean("x".repeat(101)))
    }

    // "é" typed as one character on the TV and as e + accent on a phone must be the same passphrase
    @Test fun cleanMakesTheTwoWaysOfWritingAnAccentedLetterTheSame() {
        assertEquals(Passphrase.clean("café-au-lait-12"), Passphrase.clean("café-au-lait-12"))
    }

    /**
     * The mailbox's name comes out of the same stretched material as the key, so guessing it costs
     * as much as guessing the key. A plain hash of the passphrase would let anyone holding the
     * topic (the relay does, by design) test billions of guesses a second against it.
     */
    @Test fun topicComesFromTheStretchedPassphraseAndMatchesTheSharedVector() {
        val family = Passphrase.family(vector.getString("passphrase"))
        assertEquals(vector.getString("topic"), family.topic)
        assertTrue(Regex("tvm-[0-9a-f]{32}").matches(family.topic))
        assertNotEquals(family.topic, Passphrase.family(vector.getString("passphrase") + "!").topic)
    }

    @Test fun theFamilyCarriesTheKeyThatOpensTheSharedVector() {
        val family = Passphrase.family(vector.getString("passphrase"))
        assertEquals(vector.getString("plain"), Crypto.open(vector.getString("payload"), family.key))
    }
}
