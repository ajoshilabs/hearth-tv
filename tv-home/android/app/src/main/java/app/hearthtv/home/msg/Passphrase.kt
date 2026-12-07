package app.hearthtv.home.msg

import java.security.MessageDigest
import java.text.Normalizer

/** What one family passphrase works out to: the key its messages are sealed with, and its mailbox. */
data class Family(val key: ByteArray, val topic: String) {
    override fun equals(other: Any?) = other is Family && topic == other.topic && key.contentEquals(other.key)
    override fun hashCode() = 31 * topic.hashCode() + key.contentHashCode()
}

/**
 * The family passphrase: the one thing the TV and every phone share. The key and the mailbox's
 * name both come out of one stretch of it (Crypto.master), so guessing the mailbox costs as much
 * as guessing the key. A plain hash of the passphrase would not: the relay holds the mailbox's
 * name by design, and anyone with it could test billions of guesses a second against that one
 * string, without needing a single message.
 *
 * The send page (send/index.html) does the same; testdata/vector.json holds an example.
 */
object Passphrase {
    const val MIN = 12
    const val MAX = 100
    private val TOPIC_LABEL = "tv-message-topic-v2:".toByteArray(Charsets.UTF_8)

    /**
     * The passphrase as it is used: trimmed, and in one Unicode form (NFC), so "é" typed as one
     * character on the TV and as e + accent on a phone are the same. Null unless it is 12 to 100
     * characters.
     */
    fun clean(input: String): String? {
        val p = Normalizer.normalize(input.trim(), Normalizer.Form.NFC)
        return if (p.codePointCount(0, p.length) in MIN..MAX) p else null
    }

    /** Stretches the passphrase once and returns both halves. Slow: never call it on the main thread. */
    fun family(passphrase: String): Family {
        val master = Crypto.master(passphrase)
        val topic = "tvm-" + MessageDigest.getInstance("SHA-256").digest(TOPIC_LABEL + master)
            .joinToString("") { "%02x".format(it) }.take(32)
        return Family(Crypto.keyFrom(master), topic)
    }
}
