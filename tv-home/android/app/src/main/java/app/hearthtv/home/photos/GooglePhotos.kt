package app.hearthtv.home.photos

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Background, "Your photos": a public Google Photos shared-album link. The album page is fetched
 * without any sign-in, the picture addresses are pulled out of it, and up to MAX_PHOTOS are saved
 * at 1920x1080 into the app's own photo folder as gp-N.jpg (served to the page like any own photo
 * by the /photo/ route). Looked at again once a day. Nothing is sent to Google but the page and the
 * pictures' own requests. Why no Google sign-in: docs/GOOGLE-PHOTOS.md.
 */
object GooglePhotos {
    const val MAX_PHOTOS = 50
    const val MAX_BYTES = 120L * 1024 * 1024
    private const val DAY_MS = 24L * 3600 * 1000
    private const val UA = "Mozilla/5.0 (Linux; Android 10; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"

    @Volatile private var working = false
    @Volatile private var lastError = ""

    // ---------------------------------------------------------------- pure helpers (unit tested)

    private val HOSTS = setOf("photos.app.goo.gl", "photos.google.com", "goo.gl", "g.co")

    /** The link as https, or null when it is not a Google Photos share link. */
    fun normalizeLink(raw: String): String? {
        var s = raw.trim()
        if (s.isEmpty() || s.length > 300 || s.any { it.isWhitespace() }) return null
        if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(s)) s = "https://$s"
        val u = try { java.net.URI(s) } catch (e: Exception) { return null }
        val host = (u.host ?: return null).lowercase()
        if (host !in HOSTS) return null
        if (host == "goo.gl" && !(u.path ?: "").startsWith("/photos")) return null
        if (host == "g.co" && !(u.path ?: "").startsWith("/photos")) return null
        return "https://" + host + (u.rawPath ?: "") + (if (u.rawQuery != null) "?" + u.rawQuery else "")
    }

    private val PHOTO = Regex("""https:(?:\\{1,2}/|/){2}lh3\.googleusercontent\.com(?:\\{1,2}/|/)pw(?:\\{1,2}/|/)([A-Za-z0-9_-]{40,})""")

    /** Base picture addresses (no size suffix) found in a shared album's page, in order, without repeats. */
    fun extractPhotoUrls(html: String): List<String> {
        val seen = LinkedHashSet<String>()
        for (m in PHOTO.findAll(html)) seen.add("https://lh3.googleusercontent.com/pw/" + m.groupValues[1])
        return seen.toList()
    }

    fun sized(base: String): String = "$base=w1920-h1080"

    // ---------------------------------------------------------------- state on disk

    private fun dir(ctx: Context) = File(ctx.filesDir, "photos").apply { mkdirs() }
    private fun index(ctx: Context) = File(ctx.filesDir, "gphotos.json")

    private fun read(ctx: Context): JSONObject =
        try { JSONObject(index(ctx).readText()) } catch (e: Exception) { JSONObject() }

    /** {state: none|working|ready|error, url, count, files:[...], updated, error}. */
    fun status(ctx: Context): String {
        val j = read(ctx)
        val files = j.optJSONArray("files") ?: JSONArray()
        val out = JSONObject()
        out.put("url", j.optString("url"))
        out.put("files", files)
        out.put("count", files.length())
        out.put("updated", j.optLong("updated"))
        val st = when {
            working -> "working"
            lastError.isNotEmpty() -> "error"
            j.optString("url").isNotEmpty() -> "ready"
            else -> "none"
        }
        out.put("state", st)
        out.put("error", lastError)
        return out.toString()
    }

    fun remove(ctx: Context) {
        for (n in (read(ctx).optJSONArray("files") ?: JSONArray()).let { a -> (0 until a.length()).map { a.getString(it) } })
            File(dir(ctx), n).delete()
        index(ctx).delete()
        lastError = ""
    }

    /** Called when the app starts: look again if the last look is over a day old. */
    fun refreshIfDue(ctx: Context) {
        val j = read(ctx)
        val url = j.optString("url")
        if (url.isNotEmpty() && System.currentTimeMillis() - j.optLong("updated") > DAY_MS) start(ctx.applicationContext, url, true)
    }

    // ---------------------------------------------------------------- the work

    /** Starts fetching in the background. False when the link is not a Google Photos share link. */
    fun start(ctx: Context, link: String, refresh: Boolean = false): Boolean {
        val url = normalizeLink(link) ?: return false
        synchronized(this) {
            if (working) return true
            working = true
            lastError = ""
        }
        val app = ctx.applicationContext
        Thread {
            try {
                sync(app, url)
            } catch (e: GpError) {
                lastError = e.code
            } catch (e: Exception) {
                lastError = "failed"
            } finally {
                // a failed daily refresh keeps yesterday's photos and says nothing
                if (refresh && lastError.isNotEmpty() && read(app).optJSONArray("files")?.length() ?: 0 > 0) lastError = ""
                working = false
            }
        }.start()
        return true
    }

    private class GpError(val code: String) : Exception(code)

    private fun get(u: String, max: Int): ByteArray {
        var c: HttpURLConnection? = null
        try {
            c = URL(u).openConnection() as HttpURLConnection
            c.connectTimeout = 15000; c.readTimeout = 30000
            c.instanceFollowRedirects = true
            c.setRequestProperty("User-Agent", UA)
            c.setRequestProperty("Accept-Language", "en")
            if (c.responseCode != 200) throw GpError(if (c.responseCode in 400..499) "bad_link" else "failed")
            val out = java.io.ByteArrayOutputStream()
            c.inputStream.use { i ->
                val buf = ByteArray(16384)
                while (true) {
                    val n = i.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > max) throw GpError("failed")
                }
            }
            return out.toByteArray()
        } catch (e: java.io.IOException) {
            throw GpError("no_net")
        } finally {
            c?.disconnect()
        }
    }

    private fun sync(ctx: Context, link: String) {
        val html = String(get(link, 8 * 1024 * 1024), Charsets.UTF_8)
        val urls = extractPhotoUrls(html).take(MAX_PHOTOS)
        if (urls.isEmpty()) throw GpError("no_photos")
        val old = read(ctx).optJSONArray("files")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
        val tag = System.currentTimeMillis().toString(36)
        val saved = ArrayList<String>()
        var total = 0L
        for ((i, u) in urls.withIndex()) {
            try {
                val b = get(sized(u), 12 * 1024 * 1024)
                // a real JPEG/PNG/WebP, not an error page
                val ok = b.size > 2000 && ((b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte()) || b[0] == 0x89.toByte() || (b[0] == 'R'.code.toByte() && b[1] == 'I'.code.toByte()))
                if (!ok) continue
                if (total + b.size > MAX_BYTES) break
                val name = "gp-$tag-$i.jpg"
                File(dir(ctx), name).writeBytes(b)
                saved.add(name)
                total += b.size
            } catch (e: GpError) {
                if (saved.isEmpty() && e.code == "no_net") throw e
            }
        }
        if (saved.isEmpty()) throw GpError("no_photos")
        old.forEach { File(dir(ctx), it).delete() }
        index(ctx).writeText(JSONObject().put("url", link).put("updated", System.currentTimeMillis()).put("files", JSONArray(saved)).toString())
    }
}
