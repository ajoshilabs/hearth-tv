package app.hearthtv.home.art

import android.content.Context
import android.provider.Settings
import app.hearthtv.home.ThemeStore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.LocalDate

/** The art screensaver's settings and photographs, for the Home settings page. Every function is safe to call and never throws. */
object Art {
    /** The screensaver component this app's dream is registered under. */
    private const val DREAM = "app.hearthtv.home/.art.ArtDream"
    private val picks = setOf("shuffle", "turn", "day")

    /** What to call the five photographs that ship inside the app. */
    private val builtInNames = mapOf(
        "01" to "Dawn", "02" to "Golden hour", "03" to "Waterline", "04" to "Fog", "05" to "Night")
    private val imageExts = listOf("jpg", "jpeg", "png", "webp")

    /** One photograph: an id like "asset:01.jpg" or "file:<name>", its display name, and where its bytes are. */
    private class Photo(val id: String, val name: String, val assetPath: String?, val file: File?)

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(Config.PREFS, Context.MODE_PRIVATE)

    private fun root(ctx: Context): File = ctx.getExternalFilesDir(null) ?: ctx.filesDir

    private fun isImage(name: String): Boolean {
        val ext = name.substringAfterLast('.', "").lowercase()
        return ext in imageExts && !name.startsWith(".")
    }

    private fun stem(name: String): String = name.substringBeforeLast('.')

    private fun write(block: () -> Boolean): Boolean = try { block() } catch (e: Exception) { false }

    fun enabled(ctx: Context): Boolean = try { Config.load(ctx).enabled } catch (e: Exception) { true }

    /**
     * Makes the TV agree with the setting. Art is on by default, but nothing had ever been written
     * to the TV until someone pressed the switch, so Home settings said "On" while the TV had no
     * screensaver at all. Called as the app starts, and after a TV update that put its own
     * screensaver back.
     */
    fun ensure(ctx: Context) {
        try {
            if (!Config.load(ctx).enabled) return
            val cr = ctx.contentResolver
            val now = Settings.Secure.getString(cr, "screensaver_components") ?: ""
            val on = Settings.Secure.getInt(cr, "screensaver_enabled", 0) == 1
            if (now == DREAM && on) return
            setEnabled(ctx, true)
        } catch (e: Exception) {
            // the TV would not have it; status() says so
        }
    }

    /** Turns art on or off. On: makes this app the TV's screensaver and sets the timers. Off: puts back the screensaver that was there before. */
    fun setEnabled(ctx: Context, on: Boolean): Boolean = try {
        val cr = ctx.contentResolver
        val p = prefs(ctx)
        val ok: Boolean
        if (on) {
            if (!p.getBoolean("prev_saved", false)) {
                val prev = try { Settings.Secure.getString(cr, "screensaver_components") } catch (e: Exception) { null } ?: ""
                p.edit().putBoolean("prev_saved", true).putString("prev_components", if (prev == DREAM) "" else prev).commit()
            }
            ok = write { Settings.Secure.putString(cr, "screensaver_components", DREAM) } &&
                write { Settings.Secure.putInt(cr, "screensaver_enabled", 1) } &&
                setTimers(ctx)
        } else {
            val prev = p.getString("prev_components", "") ?: ""
            ok = if (prev.isNotEmpty()) {
                write { Settings.Secure.putString(cr, "screensaver_components", prev) }
            } else {
                write { Settings.Secure.putInt(cr, "screensaver_enabled", 0) }
            }
            p.edit().putBoolean("prev_saved", false).remove("prev_components").commit()
        }
        p.edit().putBoolean("enabled", on).putBoolean("write_failed", !ok).commit()
        ok
    } catch (e: Exception) {
        false
    }

    /** Puts the screen-off and sleep timers from the saved settings. */
    private fun setTimers(ctx: Context): Boolean {
        val cfg = Config.load(ctx)
        val cr = ctx.contentResolver
        return write { Settings.System.putInt(cr, Settings.System.SCREEN_OFF_TIMEOUT, cfg.idleMinutes * 60_000) } &&
            write { Settings.Secure.putInt(cr, "sleep_timeout", cfg.sleepHours * 3_600_000) }
    }

    fun idleMinutes(ctx: Context): Int = try { Config.load(ctx).idleMinutes } catch (e: Exception) { 10 }

    fun setIdleMinutes(ctx: Context, n: Int): Boolean = try {
        val saved = prefs(ctx).edit().putInt("idle_minutes", n.coerceIn(1, 240)).commit()
        saved && (!enabled(ctx) || setTimers(ctx))
    } catch (e: Exception) {
        false
    }

    fun sleepHours(ctx: Context): Int = try { Config.load(ctx).sleepHours } catch (e: Exception) { 2 }

    fun setSleepHours(ctx: Context, n: Int): Boolean = try {
        val saved = prefs(ctx).edit().putInt("sleep_hours", n.coerceIn(1, 24)).commit()
        saved && (!enabled(ctx) || setTimers(ctx))
    } catch (e: Exception) {
        false
    }

    /** JSON list of every photograph: [{"id":...,"name":...,"on":true}]. */
    fun photos(ctx: Context): String = try {
        val off = offIds(ctx)
        val arr = JSONArray()
        for (ph in available(ctx)) {
            arr.put(JSONObject().put("id", ph.id).put("name", ph.name).put("on", ph.id !in off))
        }
        arr.toString()
    } catch (e: Exception) {
        "[]"
    }

    fun setPhoto(ctx: Context, id: String, on: Boolean): Boolean = try {
        val p = prefs(ctx)
        if (id.startsWith("pack:")) {   // a downloaded theme's wallpaper is off until ticked
            val onPacks = HashSet(p.getStringSet("on_packs", null) ?: emptySet())
            if (on) onPacks.add(id) else onPacks.remove(id)
            p.edit().putStringSet("on_packs", onPacks).commit()
        } else {
            val off = HashSet(p.getStringSet("off_photos", null) ?: emptySet())
            if (on) off.remove(id) else off.add(id)
            p.edit().putStringSet("off_photos", off).commit()
        }
    } catch (e: Exception) {
        false
    }

    fun pick(ctx: Context): String = try { Config.load(ctx).pick } catch (e: Exception) { "shuffle" }

    fun setPick(ctx: Context, mode: String): Boolean = try {
        mode in picks && prefs(ctx).edit().putString("pick", mode).commit()
    } catch (e: Exception) {
        false
    }

    /** One short line a person can read. */
    fun status(ctx: Context): String = try {
        when {
            !Config.load(ctx).enabled -> "Art is off"
            prefs(ctx).getBoolean("write_failed", false) -> "Not allowed to change the TV's screensaver."
            else -> "Showing your photographs"
        }
    } catch (e: Exception) {
        "Art is off"
    }

    /** The photograph's bytes, for the settings page. Null if the id is unknown. */
    fun thumbnail(ctx: Context, id: String): ByteArray? = try {
        val ph = available(ctx).firstOrNull { it.id == id } ?: return null
        ph.assetPath?.let { path -> ctx.assets.open(path).use { it.readBytes() } }
            ?: ph.file?.readBytes()
    } catch (e: Exception) {
        null
    }

    /**
     * The id of the photograph to show now, or null if there is none. Photographs switched off are
     * skipped, unless that would leave none, then all are used. "day" is one a day, "turn" the next
     * each time, "shuffle" any but the one shown last.
     */
    fun choose(ctx: Context, date: LocalDate): String? {
        return try {
            val all = available(ctx).map { it.id }
            if (all.isEmpty()) return null
            val cfg = Config.load(ctx)
            val off = offIds(ctx)
            val ids = all.filter { it !in off }.ifEmpty { all }
            val p = prefs(ctx)
            when (cfg.pick) {
                "day" -> DailyPick.pick(ids, date)
                "turn" -> {
                    val i = p.getInt("turn_index", 0)
                    p.edit().putInt("turn_index", (i + 1) and 0x3fffffff).commit()
                    ids[i % ids.size]
                }
                else -> {
                    val last = p.getString("last_photo", null)
                    val pool = ids.filter { it != last }.ifEmpty { ids }
                    val pickId = pool.random()
                    p.edit().putString("last_photo", pickId).commit()
                    pickId
                }
            }
        } catch (e: Exception) {
            null
        }
    }

    /** The photographs: the five built into the app, then the household's own in the photos folder. */
    private fun available(ctx: Context): List<Photo> {
        val out = ArrayList<Photo>()
        val built = ctx.assets.list("art/photos")?.filter { isImage(it) }?.sorted() ?: emptyList()
        for (n in built) out.add(Photo("asset:$n", builtInNames[stem(n)] ?: stem(n), "art/photos/$n", null))
        File(root(ctx), "photos").listFiles()
            ?.filter { it.isFile && isImage(it.name) }
            ?.sortedBy { it.name.lowercase() }
            ?.forEach { out.add(Photo("file:${it.name}", stem(it.name), null, it)) }
        // the wallpaper of every installed Theme Store style pack, already on the TV
        for ((id, m, f) in packWallpapers(ctx)) out.add(Photo("pack:$id", m.optString("name", id), null, f))
        return out
    }

    /** Photographs switched off: the ones ticked off, and every style pack wallpaper not ticked on. */
    private fun offIds(ctx: Context): Set<String> {
        val onPacks = prefs(ctx).getStringSet("on_packs", null) ?: emptySet()
        return Config.load(ctx).offPhotos + packWallpapers(ctx).map { "pack:" + it.first }.filter { it !in onPacks }
    }

    private fun stylesDir(ctx: Context) = File(ctx.filesDir, "styles")

    /** Installed style packs with a still wallpaper: (id, style.json, image). Animated packs only when style.json names a src. */
    private fun packWallpapers(ctx: Context): List<Triple<String, JSONObject, File>> = try {
        val dir = stylesDir(ctx)
        ThemeStore.installedStyles(dir).mapNotNull { (id, m) ->
            ThemeStore.wallpaper(dir, id, m)?.let { Triple(id, m, it) }
        }
    } catch (e: Exception) {
        emptyList()
    }

    /** The path under /styles/ (see ArtView) of a pack photograph's image, e.g. "<id>/img/bg.jpg", or null. */
    fun packPath(ctx: Context, id: String): String? = try {
        packWallpapers(ctx).firstOrNull { it.first == id }?.third
            ?.relativeTo(stylesDir(ctx).canonicalFile)?.path?.replace(File.separatorChar, '/')
    } catch (e: Exception) {
        null
    }
}
