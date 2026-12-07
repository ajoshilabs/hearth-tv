package app.hearthtv.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class ThemeStoreTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun zipOf(vararg files: Pair<String, String>): ByteArray {
        val b = ByteArrayOutputStream()
        ZipOutputStream(b).use { z -> for ((n, c) in files) { z.putNextEntry(ZipEntry(n)); z.write(c.toByteArray()); z.closeEntry() } }
        return b.toByteArray()
    }

    private fun goodPack(id: String = "demo", version: Int = 1) = zipOf(
        "theme.json" to """{"id":"$id","name":"Demo","sub":"A demo","version":$version}""",
        "index.html" to "<html></html>", "img/a.jpg" to "jpgdata", "config.js" to "var x=1;")

    private fun entryFor(id: String, bytes: ByteArray, version: Int = 1) = ThemeEntry(
        id, "Demo", "A demo", version, bytes.size.toLong(), ThemeStore.sha256(tmp.newFile().also { it.writeBytes(bytes) }), "https://x/y.zip", "")

    private fun install(themes: File, id: String, bytes: ByteArray, version: Int = 1) {
        val zip = tmp.newFile().also { it.writeBytes(bytes) }
        ThemeStore.installZip(themes, zip, entryFor(id, bytes, version))
    }

    private fun expectBad(code: String, block: () -> Unit) {
        try { block(); fail("should have been refused") } catch (e: ThemeException) { assertEquals(code, e.code) }
    }

    @Test fun catalogParsesAndSkipsBadEntries() {
        val sha = "a".repeat(64)
        val json = """{"v":1,"themes":[
          {"id":"hogwarts","name":"Hogwarts","sub":"s","version":2,"size":1000,"sha256":"$sha","url":"https://h/z.zip","preview":"https://h/p.jpg"},
          {"id":"../evil","name":"x","version":1,"size":10,"sha256":"$sha","url":"https://h/z.zip"},
          {"id":"nohash","version":1,"size":10,"sha256":"zz","url":"https://h/z.zip"},
          {"id":"huge","version":1,"size":99999999,"sha256":"$sha","url":"https://h/z.zip"},
          {"id":"ftp","version":1,"size":10,"sha256":"$sha","url":"ftp://h/z.zip"}]}"""
        val list = ThemeStore.parseCatalog(json)
        assertEquals(listOf("hogwarts"), list.map { it.id })
        assertEquals(2, list[0].version)
        assertEquals("https://h/p.jpg", list[0].preview)
        assertTrue(ThemeStore.parseCatalog("""{"v":1}""").isEmpty())
    }

    @Test fun versionsCompare() {
        assertTrue(ThemeStore.newer(2, 1))
        assertFalse(ThemeStore.newer(1, 1))
        assertFalse(ThemeStore.newer(1, 3))
    }

    @Test fun shaMatchesTheKnownDigest() {
        val f = tmp.newFile().also { it.writeText("abc") }
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", ThemeStore.sha256(f))
    }

    @Test fun wrongHashOrSizeIsRefusedAndNothingIsLeft() {
        val themes = tmp.newFolder("themes")
        val bytes = goodPack()
        val zip = tmp.newFile().also { it.writeBytes(bytes) }
        val e = entryFor("demo", bytes)
        expectBad("hash") { ThemeStore.installZip(themes, zip, e.copy(sha256 = "0".repeat(64))) }
        expectBad("size") { ThemeStore.installZip(themes, zip, e.copy(size = e.size + 1)) }
        assertTrue(themes.listFiles().orEmpty().isEmpty())
    }

    @Test fun zipSlipNamesAreRefused() {
        for (bad in listOf("../evil.js", "a/../../evil.js", "/abs.js", "a\\b.js", "C:/x.js", "./x.js", ".hidden.js")) {
            val themes = tmp.newFolder()
            val bytes = zipOf("theme.json" to """{"id":"demo"}""", "index.html" to "x", bad to "boom")
            expectBad("bad") { install(themes, "demo", bytes) }
            assertFalse(File(themes, "demo").exists())
            assertTrue(themes.listFiles().orEmpty().isEmpty())
        }
        assertFalse(File(tmp.root, "evil.js").exists())
    }

    @Test fun symlinksAreRefused() {
        val bytes = zipOf("theme.json" to """{"id":"demo"}""", "index.html" to "x", "link.js" to "/etc/passwd")
        // mark link.js as a Unix symlink in the zip's directory: made-by host 3, mode 0120777
        val at = (0..bytes.size - 4).filter { bytes[it] == 0x50.toByte() && bytes[it + 1] == 0x4b.toByte() && bytes[it + 2] == 1.toByte() && bytes[it + 3] == 2.toByte() }
        for (p in at) {
            val name = String(bytes, p + 46, (bytes[p + 28].toInt() and 0xff))
            if (name == "link.js") {
                bytes[p + 5] = 3
                val attr = 0xA1FF shl 16
                for (i in 0..3) bytes[p + 38 + i] = (attr shr (8 * i)).toByte()
            }
        }
        val themes = tmp.newFolder()
        expectBad("bad") { install(themes, "demo", bytes) }
        assertTrue(themes.listFiles().orEmpty().isEmpty())
    }

    @Test fun onlyPageAndPictureFilesAreAllowed() {
        for (ok in listOf("a.html", "a.js", "a.css", "a.json", "a.md", "a.txt", "a.png", "a.JPG", "a.jpeg", "a.webp", "a.gif", "a.woff", "a.woff2", "a.ttf", "a.svg", "a.ogg", "a.mp3", "a.wav"))
            assertTrue(ok, ThemeStore.extOk(ok))
        for (no in listOf("a.exe", "a.apk", "a.sh", "a.dex", "a.so", "a", "a.html.exe"))
            assertFalse(no, ThemeStore.extOk(no))
        val themes = tmp.newFolder()
        val bytes = zipOf("theme.json" to """{"id":"demo"}""", "index.html" to "x", "run.exe" to "MZ")
        expectBad("bad") { install(themes, "demo", bytes) }
    }

    @Test fun packMustNameItsOwnIdAndHaveAnIndex() {
        val themes = tmp.newFolder()
        expectBad("bad") { install(themes, "demo", zipOf("theme.json" to """{"id":"other"}""", "index.html" to "x")) }
        expectBad("bad") { install(themes, "demo", zipOf("theme.json" to """{"id":"demo"}""", "a.js" to "x")) }
        expectBad("bad") { install(themes, "demo", zipOf("index.html" to "x")) }
        assertTrue(themes.listFiles().orEmpty().isEmpty())
    }

    @Test fun installThenUninstallRoundTrip() {
        val themes = File(tmp.root, "themes")
        install(themes, "demo", goodPack())
        assertTrue(File(themes, "demo/index.html").isFile)
        assertEquals("jpgdata", File(themes, "demo/img/a.jpg").readText())
        assertEquals(setOf("demo"), ThemeStore.installedMeta(themes).keys)
        assertEquals("A demo", ThemeStore.installedMeta(themes)["demo"]!!.getString("sub"))
        val size = ThemeStore.dirSize(File(themes, "demo"))
        assertTrue(size > 0)
        assertEquals(size, ThemeStore.uninstallDir(themes, "demo"))
        assertFalse(File(themes, "demo").exists())
        assertTrue(ThemeStore.installedMeta(themes).isEmpty())
        assertEquals(0L, ThemeStore.uninstallDir(themes, "demo"))
        assertEquals(0L, ThemeStore.uninstallDir(themes, "../x"))
    }

    @Test fun updateReplacesTheOldCopyWithoutLeavingJunk() {
        val themes = File(tmp.root, "themes")
        install(themes, "demo", zipOf("theme.json" to """{"id":"demo","version":1}""", "index.html" to "one", "old.js" to "x"))
        install(themes, "demo", zipOf("theme.json" to """{"id":"demo","version":2}""", "index.html" to "two"), 2)
        assertEquals("two", File(themes, "demo/index.html").readText())
        assertFalse(File(themes, "demo/old.js").exists())
        assertEquals(2, ThemeStore.installedMeta(themes)["demo"]!!.getInt("version"))
        assertEquals(listOf("demo"), themes.list()!!.toList())
    }

    private fun goodStyle(id: String = "demo-style", version: Int = 1) = zipOf(
        "style.json" to """{"kind":"style","id":"$id","version":$version,"name":"Demo Style","widgets":[{"type":"clock-big","x":1,"y":2,"w":3,"h":4}]}""",
        "img/bg.jpg" to "jpgdata", "CREDITS.md" to "credits")

    private fun styleEntry(id: String, bytes: ByteArray) = entryFor(id, bytes).copy(kind = "style")

    @Test fun catalogV2ReadsKindsAndKeepsV1Working() {
        val sha = "b".repeat(64)
        val v2 = """{"v":2,"packs":[
          {"id":"hogwarts","kind":"look","name":"Hogwarts","version":2,"size":1000,"sha256":"$sha","url":"https://h/a.zip","preview":"https://h/p.jpg"},
          {"id":"cinema","kind":"style","name":"Cinema","category":"Movies","version":1,"size":500,"sha256":"$sha","url":"https://h/c.zip","preview":null},
          {"id":"cinema","kind":"style","version":1,"size":500,"sha256":"$sha","url":"https://h/c2.zip"},
          {"id":"weird","kind":"plugin","version":1,"size":500,"sha256":"$sha","url":"https://h/w.zip"}]}"""
        val list = ThemeStore.parseCatalog(v2)
        assertEquals(listOf("hogwarts", "cinema"), list.map { it.id })
        assertEquals(listOf("look", "style"), list.map { it.kind })
        assertEquals("Movies", list[1].category)
        assertEquals("", list[1].preview)
        val v1 = ThemeStore.parseCatalog("""{"v":1,"themes":[{"id":"star-wars","version":1,"size":10,"sha256":"$sha","url":"https://h/s.zip"}]}""")
        assertEquals("look", v1[0].kind)
    }

    @Test fun stylePackInstallsAndUninstalls() {
        val styles = File(tmp.root, "styles")
        val bytes = goodStyle()
        val zip = tmp.newFile().also { it.writeBytes(bytes) }
        ThemeStore.installZip(styles, zip, styleEntry("demo-style", bytes))
        assertEquals("jpgdata", File(styles, "demo-style/img/bg.jpg").readText())
        assertEquals(setOf("demo-style"), ThemeStore.installedStyles(styles).keys)
        val json = org.json.JSONArray(ThemeStore.stylePacksJson(styles, "home.tvos.invalid"))
        assertEquals("http://home.tvos.invalid/styles/demo-style/", json.getJSONObject(0).getString("base"))
        assertEquals(1, json.getJSONObject(0).getInt("version"))
        assertTrue(ThemeStore.uninstallDir(styles, "demo-style") > 0)
        assertTrue(ThemeStore.installedStyles(styles).isEmpty())
    }

    @Test fun stylePackMustMatchIdAndHaveWidgets() {
        val styles = tmp.newFolder("styles")
        fun go(bytes: ByteArray, id: String = "demo-style") {
            val zip = tmp.newFile().also { it.writeBytes(bytes) }
            ThemeStore.installZip(styles, zip, styleEntry(id, bytes))
        }
        expectBad("bad") { go(goodStyle("other")) }
        expectBad("bad") { go(zipOf("style.json" to """{"kind":"style","id":"demo-style"}""")) }
        expectBad("bad") { go(zipOf("img/a.jpg" to "x")) }
        expectBad("bad") { go(zipOf("style.json" to """{"id":"demo-style","widgets":[]}""", "../x.json" to "{}")) }
        expectBad("bad") { go(zipOf("style.json" to """{"id":"demo-style","widgets":[]}""", "run.sh" to "x")) }
        assertTrue(styles.listFiles().orEmpty().isEmpty())
    }

    @Test fun styleFilesAreServedOnlyFromInsideThePack() {
        val styles = File(tmp.root, "styles")
        val bytes = goodStyle()
        ThemeStore.installZip(styles, tmp.newFile().also { it.writeBytes(bytes) }, styleEntry("demo-style", bytes))
        File(styles, "secret.json").writeText("{}")
        assertTrue(ThemeStore.styleFile(styles, "demo-style", "style.json") != null)
        assertTrue(ThemeStore.styleFile(styles, "demo-style", "img/bg.jpg") != null)
        assertEquals(null, ThemeStore.styleFile(styles, "demo-style", "../secret.json"))
        assertEquals(null, ThemeStore.styleFile(styles, "demo-style", "img/../../secret.json"))
        assertEquals(null, ThemeStore.styleFile(styles, "demo-style", "/etc/passwd"))
        assertEquals(null, ThemeStore.styleFile(styles, "..", "secret.json"))
        assertEquals(null, ThemeStore.styleFile(styles, "demo-style", "img"))
        assertEquals(null, ThemeStore.styleFile(styles, "demo-style", "missing.png"))
    }

    @Test fun downloadFollowsARedirectAndStopsAtTheLimit() {
        val body = goodPack()
        val server = java.net.ServerSocket(0, 10, java.net.InetAddress.getByName("127.0.0.1"))
        val t = Thread {
            try {
                while (true) {
                    val c = server.accept()
                    val path = c.getInputStream().bufferedReader().readLine().split(" ")[1]
                    val out = c.getOutputStream()
                    val crlf = "\r\n"
                    fun head(line: String, extra: String = "") = out.write((line + crlf + extra + "Connection: close" + crlf + crlf).toByteArray())
                    when (path) {
                        "/go" -> head("HTTP/1.1 302 Found", "Location: /real" + crlf + "Content-Length: 0" + crlf)
                        "/real" -> { head("HTTP/1.1 200 OK", "Content-Length: " + body.size + crlf); out.write(body) }
                        else -> head("HTTP/1.1 404 Not Found", "Content-Length: 0" + crlf)
                    }
                    out.flush(); c.close()
                }
            } catch (e: Exception) {}
        }
        t.isDaemon = true; t.start()
        try {
            val base = "http://127.0.0.1:${server.localPort}"
            val dest = File(tmp.root, "dl.zip")
            var last = 0L
            ThemeStore.download("$base/go", dest, 1_000_000, true) { got, _ -> last = got }
            assertEquals(body.size.toLong(), dest.length())
            assertEquals(body.size.toLong(), last)
            expectBad("size") { ThemeStore.download("$base/real", File(tmp.root, "small.zip"), 10, true) }
            assertFalse(File(tmp.root, "small.zip").exists())
            expectBad("net") { ThemeStore.download("$base/nope", File(tmp.root, "n.zip"), 1000, true) }
            expectBad("net") { ThemeStore.download("$base/go", File(tmp.root, "h.zip"), 1000, false) }   // http refused by default
        } finally {
            server.close()
        }
    }
}
