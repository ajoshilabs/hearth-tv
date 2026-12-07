package app.hearthtv.home.art

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** Settings for the art screensaver, read from SharedPreferences("art") on each start. Missing keys take defaults, a bad value is ignored. */
data class Config(
    val configured: Boolean = true,
    val mode: String = "alone",
    val bridgeUrl: String = "",
    val placeName: String = "",
    val latitude: Double? = null,
    val longitude: Double? = null,
    val timezone: String = "",
    val look: JSONObject? = null,
    val screen: JSONObject? = null,
    val safe: JSONObject? = null,
    val quoteLines: List<String> = emptyList(),
    val dateOrder: String = "day-month",
    val units: String = "celsius",
    val oled: Boolean = false,
    val enabled: Boolean = true,
    val idleMinutes: Int = 10,
    val sleepHours: Int = 2,
    val pick: String = "shuffle",
    val offPhotos: Set<String> = emptySet(),
) {
    companion object {
        const val PREFS = "art"

        fun load(ctx: Context): Config = try {
            read(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE))
        } catch (e: Exception) {
            Config()
        }

        private fun read(p: SharedPreferences): Config {
            val lines = ArrayList<String>()
            val arr = jsonArray(p, "quote_lines")
            if (arr != null) for (i in 0 until arr.length()) arr.optString(i, "").trim().takeIf { it.isNotEmpty() }?.let { lines.add(it) }
            val mode = p.getString("mode", "alone").let { if (it == "bridge") "bridge" else "alone" }
            val pick = p.getString("pick", "shuffle").let { if (it == "turn" || it == "day") it else "shuffle" }
            return Config(
                configured = true,
                mode = mode,
                bridgeUrl = p.getString("bridge_url", "")!!.trim().trimEnd('/'),
                placeName = p.getString("place_name", "") ?: "",
                latitude = p.getString("latitude", null)?.toDoubleOrNull(),
                longitude = p.getString("longitude", null)?.toDoubleOrNull(),
                timezone = p.getString("timezone", "") ?: "",
                look = jsonObject(p, "look"),
                screen = jsonObject(p, "screen"),
                safe = jsonObject(p, "safe"),
                quoteLines = lines,
                dateOrder = if (p.getString("date_order", null) == "month-day") "month-day" else "day-month",
                units = if (p.getString("units", null) == "fahrenheit") "fahrenheit" else "celsius",
                oled = p.getBoolean("oled", false),
                enabled = p.getBoolean("enabled", true),
                idleMinutes = p.getInt("idle_minutes", 10).coerceIn(1, 240),
                sleepHours = p.getInt("sleep_hours", 2).coerceIn(1, 24),
                pick = pick,
                offPhotos = p.getStringSet("off_photos", null)?.toSet() ?: emptySet(),
            )
        }

        private fun jsonObject(p: SharedPreferences, key: String): JSONObject? =
            p.getString(key, null)?.let { try { JSONObject(it) } catch (e: Exception) { null } }

        private fun jsonArray(p: SharedPreferences, key: String): JSONArray? =
            p.getString(key, null)?.let { try { JSONArray(it) } catch (e: Exception) { null } }
    }
}
