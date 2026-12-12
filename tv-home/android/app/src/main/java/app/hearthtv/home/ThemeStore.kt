package app.hearthtv.home

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.zip.ZipFile

/** Why a theme could not be fetched or installed. [code] is one of net, size, hash, bad, space, busy. */
class ThemeException(val code: String, detail: String = code) : Exception(detail)

/** One theme in the catalog. */
data class ThemeEntry(
    val id: String, val name: String, val sub: String, val version: Int,
    val size: Long, val sha256: String, val url: String, val preview: String,
    /** "look" (a whole film home page) or "style" (a Styles preset with its pictures). */
    val kind: String = "look", val category: String = "",
)

/**
 * The Theme Store (catalog v2, docs/THEME-STORE.md): packs of two kinds. A look is a film home
 * page kept in filesDir/themes/<id>; a style is a Styles preset plus its pictures (style.json, img/)
 * kept in filesDir/styles/<id>. Catalog v1 ({"themes":[...]}) is still read, all of it looks.
 *
 * Originally: film looks (whole pages under www/<id>/) that are not part of the app but are
 * downloaded from a catalog (themes.json, on a GitHub release) and kept in filesDir/themes/<id>.
 * Uninstalling deletes that folder, which is what frees the space. The catalog URL is
 * BuildConfig.THEME_STORE (-PthemeStore=<url>, empty hides the store), or a pref for testing.
 *
 * What is checked before a pack is trusted: it came over https (the catalog's own address too), it
 * is no larger than MAX_PACK and its SHA-256 is the one in the catalog, every name in it stays
 * inside its folder (no absolute path, "..", backslash, symlink), only page and picture file types
 * are unpacked, and its theme.json names the same id and it has an index.html. It is unpacked
 * beside its final place and renamed in, so a half install is never seen.
 *
 * The pure parts (parse, hash, unpack, install, uninstall) take plain folders, so they run in unit tests.
 */
object ThemeStore {
    const val MAX_PACK = 30L * 1024 * 1024
    private const val MAX_UNPACKED = 120L * 1024 * 1024
    private const val MAX_FILES = 2000
    private const val MAX_CATALOG = 256 * 1024
    private const val TIMEOUT_MS = 15_000
    private val ID = Regex("[a-z0-9][a-z0-9-]{0,31}")
    private val KINDS = setOf("look", "style")
    private val SHA = Regex("[0-9a-f]{64}")
    val ALLOWED = setOf("html", "js", "css", "json", "md", "txt", "png", "jpg", "jpeg", "webp", "gif",
        "woff", "woff2", "ttf", "svg", "ogg", "mp3", "wav")

    // ---------- pure parts ----------

    fun validId(id: String) = ID.matches(id)

    /** Catalog JSON to entries. A bad entry is skipped; a catalog that is not JSON throws. */
    fun parseCatalog(json: String): List<ThemeEntry> {
        val root = JSONObject(json)
        val arr = root.optJSONArray("packs") ?: root.optJSONArray("themes") ?: JSONArray()
        val out = ArrayList<ThemeEntry>()
        val seen = HashSet<String>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id")
            val sha = o.optString("sha256").lowercase()
            val size = o.optLong("size", -1)
            val url = o.optString("url")
            val prev = o.optString("preview")
            val ver = o.optInt("version", 0)
            if (!validId(id) || !SHA.matches(sha) || size <= 0 || size > MAX_PACK || ver < 1) continue
            if (!url.startsWith("https://") && !url.startsWith("http://")) continue
            val kind = o.optString("kind", "look").ifEmpty { "look" }
            if (kind !in KINDS || !seen.add(id)) continue
            out.add(ThemeEntry(id, o.optString("name", id).ifBlank { id }, o.optString("sub"), ver, size, sha, url,
                if (prev.startsWith("http")) prev else "", kind, o.optString("category")))
        }
        return out
    }

    /** True when version [a] is newer than [b]. */
    fun newer(a: Int, b: Int) = a > b

    fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { s ->
            val buf = ByteArray(64 * 1024)
            while (true) { val n = s.read(buf); if (n < 0) break; md.update(buf, 0, n) }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    fun extOk(name: String): Boolean = name.substringAfterLast('.', "").lowercase() in ALLOWED

    /** A name inside a pack that is safe to write under a folder, else false. */
    fun nameOk(name: String): Boolean {
        if (name.isEmpty() || name.startsWith("/") || name.contains('\\') || name.contains(':') || name.contains('\u0000')) return false
        return name.trimEnd('/').split('/').none { it.isEmpty() || it == "." || it == ".." || it.startsWith(".") }
    }

    /** Names the zip's own directory marks as symbolic links (Unix mode 0120000). */
    fun symlinks(zip: File): Set<String> {
        val out = HashSet<String>()
        RandomAccessFile(zip, "r").use { f ->
            val len = f.length()
            val tail = minOf(len, 66_000L).toInt()
            val b = ByteArray(tail)
            f.seek(len - tail); f.readFully(b)
            var e = tail - 22
            while (e >= 0 && le32(b, e) != 0x06054b50L) e--
            if (e < 0) throw ThemeException("bad", "no zip directory")
            val count = le16(b, e + 10)
            var p = le32(b, e + 16)
            repeat(count) {
                val h = ByteArray(46)
                f.seek(p); f.readFully(h)
                if (le32(h, 0) != 0x02014b50L) throw ThemeException("bad", "zip directory")
                val nameLen = le16(h, 28); val extra = le16(h, 30); val comment = le16(h, 32)
                val host = h[5].toInt() and 0xff
                val mode = (le32(h, 38) shr 16).toInt()
                val nb = ByteArray(nameLen); f.readFully(nb)
                if (host == 3 && (mode and 0xF000) == 0xA000) out.add(String(nb, Charsets.UTF_8))
                p += 46 + nameLen + extra + comment
            }
        }
        return out
    }

    private fun le16(b: ByteArray, o: Int) = (b[o].toInt() and 0xff) or ((b[o + 1].toInt() and 0xff) shl 8)
    private fun le32(b: ByteArray, o: Int) = le16(b, o).toLong() or (le16(b, o + 2).toLong() shl 16)

    /** Unpacks [zip] into the empty folder [dest]; throws ThemeException("bad") for anything unsafe. */
    fun unzip(zip: File, dest: File) {
        val links = symlinks(zip)
        val root = dest.canonicalFile
        dest.mkdirs()
        var total = 0L
        var files = 0
        ZipFile(zip).use { z ->
            val all = z.entries()
            while (all.hasMoreElements()) {
                val e = all.nextElement()
                if (!nameOk(e.name)) throw ThemeException("bad", "unsafe name: ${e.name}")
                if (e.name in links) throw ThemeException("bad", "link: ${e.name}")
                val target = File(root, e.name).canonicalFile
                if (!target.path.startsWith(root.path + File.separator)) throw ThemeException("bad", "outside: ${e.name}")
                if (e.isDirectory) { target.mkdirs(); continue }
                if (!extOk(e.name)) throw ThemeException("bad", "file type: ${e.name}")
                if (++files > MAX_FILES) throw ThemeException("bad", "too many files")
                target.parentFile?.mkdirs()
                z.getInputStream(e).use { ins ->
                    target.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = ins.read(buf)
                            if (n < 0) break
                            total += n
                            if (total > MAX_UNPACKED) throw ThemeException("bad", "too big when unpacked")
                            out.write(buf, 0, n)
                        }
                    }
                }
            }
        }
    }

    fun dirSize(d: File): Long = if (!d.exists()) 0 else d.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    /**
     * Checks [zip] against the catalog [e], unpacks it and puts it at [themes]/<id>, replacing an
     * older copy. Throws ThemeException; leaves nothing half done behind.
     */
    fun installZip(themes: File, zip: File, e: ThemeEntry) {
        val style = e.kind == "style"
        if (!validId(e.id)) throw ThemeException("bad", "id")
        if (zip.length() > MAX_PACK || zip.length() != e.size) throw ThemeException("size", "size ${zip.length()}")
        if (sha256(zip) != e.sha256) throw ThemeException("hash")
        themes.mkdirs()
        val tmp = File(themes, ".tmp-${e.id}")
        val old = File(themes, ".old-${e.id}")
        tmp.deleteRecursively(); old.deleteRecursively()
        try {
            unzip(zip, tmp)
            val metaName = if (style) "style.json" else "theme.json"
            val meta = try { JSONObject(File(tmp, metaName).readText()) } catch (x: Exception) { throw ThemeException("bad", metaName) }
            if (meta.optString("id") != e.id) throw ThemeException("bad", "$metaName id")
            if (style) {
                if (meta.optString("kind", "style") != "style") throw ThemeException("bad", "style.json kind")
                if (meta.optJSONArray("widgets") == null) throw ThemeException("bad", "style.json widgets")
            } else if (!File(tmp, "index.html").isFile) throw ThemeException("bad", "no index.html")
            val dest = File(themes, e.id)
            if (dest.exists() && !dest.renameTo(old)) throw ThemeException("busy", "could not move the old copy")
            if (!tmp.renameTo(dest)) {
                if (old.exists()) old.renameTo(dest)
                throw ThemeException("busy", "could not move into place")
            }
            old.deleteRecursively()
        } catch (x: Exception) {
            tmp.deleteRecursively()
            throw x
        }
    }

    /** Deletes the installed copy and returns the bytes freed (0 when it was not there). */
    fun uninstallDir(themes: File, id: String): Long {
        if (!validId(id)) return 0
        val d = File(themes, id)
        if (!d.exists()) return 0
        val n = dirSize(d)
        d.deleteRecursively()
        return if (d.exists()) 0 else n
    }

    /** id to style.json of every installed style pack. */
    fun installedStyles(styles: File): Map<String, JSONObject> {
        val out = LinkedHashMap<String, JSONObject>()
        for (d in styles.listFiles().orEmpty().sortedBy { it.name }) {
            if (!d.isDirectory || !validId(d.name)) continue
            val m = try { JSONObject(File(d, "style.json").readText()) } catch (x: Exception) { continue }
            if (m.optString("id") != d.name) continue
            out[d.name] = m
        }
        return out
    }

    /** The JSON the page gets for installed style packs: [{id, name, version, base}]. */
    fun stylePacksJson(styles: File, host: String): String {
        val a = JSONArray()
        installedStyles(styles).forEach { (id, m) ->
            val o = JSONObject().put("id", id).put("name", m.optString("name", id)).put("version", m.optInt("version", 1))
                .put("base", "http://$host/styles/$id/")
            wallpaper(styles, id, m)?.let { o.put("wallpaper", it.relativeTo(styles.canonicalFile).path.replace(File.separatorChar, '/')) }
            a.put(o)
        }
        return a.toString()
    }

    /** A pack's still wallpaper (style.json background.src, an image inside the pack), or null (an animated pack without a src has none). */
    fun wallpaper(styles: File, id: String, m: JSONObject): File? {
        val src = m.optJSONObject("background")?.optString("src", "").orEmpty()
        val f = if (src.isEmpty()) null else styleFile(styles, id, src)
        val ext = f?.name?.substringAfterLast('.', "")?.lowercase()
        return if (f != null && ext in listOf("jpg", "jpeg", "png", "webp")) f else null
    }

    /** A file inside an installed style pack, or null for anything that is not safely inside it. */
    fun styleFile(styles: File, id: String, rel: String): File? {
        if (!validId(id) || rel.isEmpty() || !nameOk(rel)) return null
        val root = File(styles, id).canonicalFile
        val f = File(root, rel).canonicalFile
        return if (f.path.startsWith(root.path + File.separator) && f.isFile && extOk(rel)) f else null
    }

    /** id to theme.json of every installed theme. */
    fun installedMeta(themes: File): Map<String, JSONObject> {
        val out = LinkedHashMap<String, JSONObject>()
        for (d in themes.listFiles().orEmpty().sortedBy { it.name }) {
            if (!d.isDirectory || !validId(d.name) || !File(d, "index.html").isFile) continue
            val m = try { JSONObject(File(d, "theme.json").readText()) } catch (x: Exception) { JSONObject() }
            out[d.name] = m
        }
        return out
    }

    /** Follows redirects (https only unless [allowHttp]) and reads at most [max] bytes into [dest]. */
    fun download(url: String, dest: File, max: Long, allowHttp: Boolean = false, onProgress: (Long, Long) -> Unit = { _, _ -> }) {
        var u = url
        try {
            for (hop in 0..5) {
                if (!u.startsWith("https://") && !(allowHttp && u.startsWith("http://"))) throw ThemeException("net", "not https")
                val c = URL(u).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = false
                c.connectTimeout = TIMEOUT_MS
                c.readTimeout = TIMEOUT_MS
                try {
                    val code = c.responseCode
                    if (code in 301..308) {
                        val to = c.getHeaderField("Location") ?: throw ThemeException("net", "redirect")
                        u = URL(URL(u), to).toString()
                        continue
                    }
                    if (code != 200) throw ThemeException("net", "HTTP $code")
                    val len = c.contentLengthLong
                    if (len > max) throw ThemeException("size", "too big: $len")
                    var got = 0L
                    c.inputStream.use { ins ->
                        dest.outputStream().use { out ->
                            val buf = ByteArray(32 * 1024)
                            while (true) {
                                val n = ins.read(buf)
                                if (n < 0) break
                                got += n
                                if (got > max) throw ThemeException("size", "too big")
                                out.write(buf, 0, n)
                                onProgress(got, len)
                            }
                        }
                    }
                    return
                } finally {
                    c.disconnect()
                }
            }
            throw ThemeException("net", "too many redirects")
        } catch (x: ThemeException) {
            dest.delete(); throw x
        } catch (x: IOException) {
            dest.delete(); throw ThemeException("net", x.toString())
        }
    }

    // ---------- the running store (state the page asks about) ----------

    private val io = Executors.newSingleThreadExecutor()
    private val fetcher = Executors.newSingleThreadExecutor()
    private lateinit var base: File
    private lateinit var cache: File
    private var urlNow: () -> String = { "" }
    private var allowHttp = false
    @Volatile private var installedStyleIds: Set<String> = emptySet()

    @Volatile private var catalog: List<ThemeEntry> = emptyList()
    @Volatile private var catState = "idle"
    @Volatile private var catError = ""
    @Volatile private var installed: Set<String> = emptySet()
    private val active = java.util.concurrent.ConcurrentHashMap<String, Pair<String, Int>>()   // id to (downloading|installing, progress)
    private val failed = java.util.concurrent.ConcurrentHashMap<String, String>()

    fun themesDir() = File(base, "themes")
    fun stylesDir() = File(base, "styles")

    /** [files] is the app's filesDir, [cacheDir] its cache, [url] the catalog address ("" = no store). */
    fun init(files: File, cacheDir: File, url: () -> String, allowHttpUrl: () -> Boolean = { false }) {
        base = files; cache = cacheDir; urlNow = url
        allowHttp = allowHttpUrl()
        themesDir().mkdirs()
        themesDir().listFiles().orEmpty().filter { it.name.startsWith(".") }.forEach { it.deleteRecursively() }
        stylesDir().mkdirs()
        stylesDir().listFiles().orEmpty().filter { it.name.startsWith(".") }.forEach { it.deleteRecursively() }
        installed = installedMeta(themesDir()).keys
        installedStyleIds = installedStyles(stylesDir()).keys
        try { catalog = parseCatalog(File(base, "themes-catalog.json").readText()) } catch (x: Exception) {}
    }

    fun installedIds(): Set<String> = installed
    fun installedStyleIds(): Set<String> = installedStyleIds
    fun stylePacks(host: String): String = stylePacksJson(stylesDir(), host)

    fun enabled() = urlNow().isNotEmpty()

    private fun refresh() {
        installed = installedMeta(themesDir()).keys
        installedStyleIds = installedStyles(stylesDir()).keys
    }

    private fun dirFor(e: ThemeEntry) = if (e.kind == "style") stylesDir() else themesDir()

    fun catalogJson(): String {
        val o = JSONObject().put("state", if (!enabled()) "off" else catState).put("error", catError)
        val a = JSONArray()
        catalog.forEach {
            a.put(JSONObject().put("id", it.id).put("name", it.name).put("sub", it.sub).put("version", it.version)
                .put("size", it.size).put("preview", it.preview).put("kind", it.kind).put("category", it.category))
        }
        return o.put("themes", a).toString()
    }

    /** Starts a fetch (unless one is running) and returns what is known now. */
    fun fetchCatalog(): String {
        val url = urlNow()
        if (url.isNotEmpty() && catState != "loading") {
            catState = "loading"; catError = ""
            fetcher.execute {
                try {
                    val tmp = File(cache, "themes-catalog.tmp")
                    download(url, tmp, MAX_CATALOG.toLong(), allowHttp)
                    val text = tmp.readText(); tmp.delete()
                    catalog = parseCatalog(text)
                    try { File(base, "themes-catalog.json").writeText(text) } catch (x: Exception) {}
                    catState = "ok"
                } catch (x: ThemeException) {
                    catState = "error"; catError = x.code
                } catch (x: Exception) {
                    catState = "error"; catError = "bad"
                }
            }
        }
        return catalogJson()
    }

    fun install(id: String): Boolean {
        val e = catalog.firstOrNull { it.id == id } ?: return false
        if (active.putIfAbsent(id, "downloading" to 0) != null) return true
        failed.remove(id)
        io.execute {
            val zip = File(cache, "theme-$id.zip")
            try {
                if (e.size * 3 > cache.usableSpace || e.size * 3 > base.usableSpace) throw ThemeException("space")
                download(e.url, zip, minOf(MAX_PACK, e.size), allowHttp) { got, _ ->
                    active[id] = "downloading" to (got * 100 / e.size).toInt().coerceIn(0, 99)
                }
                active[id] = "installing" to 100
                installZip(dirFor(e), zip, e)
                refresh()
            } catch (x: ThemeException) {
                failed[id] = x.code
            } catch (x: Exception) {
                failed[id] = "bad"
            } finally {
                zip.delete()
                active.remove(id)
            }
        }
        return true
    }

    fun status(id: String): String {
        val a = active[id]
        val o = JSONObject()
        when {
            a != null -> o.put("state", a.first).put("progress", a.second)
            failed[id] != null -> o.put("state", "error").put("error", failed[id])
            id in installed || id in installedStyleIds -> o.put("state", "installed").put("progress", 100)
            else -> o.put("state", "idle").put("progress", 0)
        }
        if (id in installed) o.put("version", installedMeta(themesDir())[id]?.optInt("version", 1) ?: 1)
        else if (id in installedStyleIds) o.put("version", installedStyles(stylesDir())[id]?.optInt("version", 1) ?: 1)
        return o.toString()
    }

    /** Frees the theme's space; returns the bytes freed. */
    fun uninstall(id: String): Long {
        if (active.containsKey(id)) return -1
        val n = uninstallDir(themesDir(), id) + uninstallDir(stylesDir(), id)
        failed.remove(id)
        refresh()
        return n
    }

    fun usedBytes(): Long = dirSize(themesDir()) + dirSize(stylesDir())
    fun freeBytes(): Long = try { base.usableSpace } catch (x: Exception) { 0 }
}
