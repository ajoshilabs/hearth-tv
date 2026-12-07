package app.hearthtv.home.msg

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The encryption. The family passphrase is stretched once (PBKDF2), and the key comes out of that;
 * so does the mailbox's name (Passphrase.family).
 *
 * The stretching is done here with Mac rather than through SecretKeyFactory/PBEKeySpec on purpose.
 * PBEKeySpec takes characters, and it is the provider that decides how they become bytes: the JVM
 * this project's tests run on uses UTF-8, but Android's provider uses the low byte of each
 * character. A passphrase with an accent in it would then derive a different key on the TV than in
 * the phone's browser, every message would fail to open, and the TV would blame the phone. Taking
 * UTF-8 bytes ourselves removes the provider from the question, and makes the unit tests (which
 * run on the JVM) say something true about the TV.
 *
 * The send page (send/index.html) does the same; testdata/vector.json holds an example both open,
 * under a passphrase with a letter outside ASCII.
 */
object Crypto {
    private const val ROUNDS = 100_000
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128
    private val MASTER_SALT = "tv-message-v2".toByteArray(Charsets.UTF_8)
    private val KEY_LABEL = "tv-message-key-v2:".toByteArray(Charsets.UTF_8)
    private val random = SecureRandom()

    /** The stretched passphrase. Slow on purpose (100000 rounds): never call it on the main thread. */
    fun master(passphrase: String): ByteArray =
        pbkdf2(passphrase.toByteArray(Charsets.UTF_8), MASTER_SALT, ROUNDS, 32)

    /** The AES-256-GCM key for this family. */
    fun keyFrom(master: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(KEY_LABEL + master)

    fun seal(plain: String, key: ByteArray): String {
        val iv = ByteArray(IV_BYTES).also { random.nextBytes(it) }
        val sealed = cipher(Cipher.ENCRYPT_MODE, key, iv).doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.getUrlEncoder().withoutPadding().encodeToString(iv + sealed)
    }

    /** The message text, or null for anything not sealed with this key (wrong key, changed, junk). */
    fun open(payload: String, key: ByteArray): String? = try {
        val raw = Base64.getUrlDecoder().decode(payload)
        if (raw.size <= IV_BYTES + TAG_BITS / 8) null
        else String(cipher(Cipher.DECRYPT_MODE, key, raw.copyOfRange(0, IV_BYTES)).doFinal(raw, IV_BYTES, raw.size - IV_BYTES), Charsets.UTF_8)
    } catch (e: Exception) {
        null
    }

    /** PBKDF2-HMAC-SHA256 over bytes we chose ourselves, so no provider can encode them differently. */
    fun pbkdf2(password: ByteArray, salt: ByteArray, rounds: Int, bytes: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(password, "HmacSHA256")) }
        val out = ByteArray(bytes)
        var done = 0
        var block = 1
        while (done < bytes) {
            // U1 = HMAC(password, salt || block number, big endian)
            mac.update(salt)
            mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
            var u = mac.doFinal()
            val t = u.copyOf()
            for (i in 2..rounds) {
                u = mac.doFinal(u)
                for (j in t.indices) t[j] = (t[j].toInt() xor u[j].toInt()).toByte()
            }
            val take = minOf(t.size, bytes - done)
            System.arraycopy(t, 0, out, done, take)
            done += take
            block++
        }
        return out
    }

    private fun cipher(mode: Int, key: ByteArray, iv: ByteArray): Cipher =
        Cipher.getInstance("AES/GCM/NoPadding").apply { init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, iv)) }
}
