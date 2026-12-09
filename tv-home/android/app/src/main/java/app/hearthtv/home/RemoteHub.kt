package app.hearthtv.home

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.KeyEvent
import org.json.JSONArray
import org.json.JSONObject
import app.hearthtv.home.msg.Banner
import app.hearthtv.home.msg.Msg
import app.hearthtv.home.msg.Styles

/** What the phone remote needs from the app. The home screen is one; [BackgroundHost] the other. */
interface RemoteHost {
    fun remoteKey(name: String)
    fun remoteLaunch(pkg: String): Boolean
    fun remoteAppsJson(): String
    fun remoteAppBanner(pkg: String): ByteArray?
    fun remoteType(text: String): Boolean
    fun showPairingCode(code: String, onExpire: () -> Unit)
    fun hidePairingCode()
}

/**
 * The phone remote for the whole app, not just the home screen.
 *
 * It used to start and stop with the home screen, so whenever Android cleared Hearth from memory
 * while something else was on (a game, Netflix) the phone remote went quiet until someone pressed
 * Home. Now it starts with the app process itself ([App.onCreate]), which Android brings up at boot
 * and keeps up for Hearth's background services (the Home button watch, messages). The home screen
 * attaches itself as the [RemoteHost] while it exists; otherwise [BackgroundHost] carries keys out.
 *
 * Listening costs nothing while no phone is connected (one thread blocked in accept). The Wi-Fi
 * heartbeat and locks ([LinkKeeper]) only run while a phone is actually connected.
 */
object RemoteHub {
    private const val TAG = "RemoteServer"
    @Volatile private var server: RemoteServer? = null
    @Volatile private var background: BackgroundHost? = null

    /** Starts the phone remote if it is not running yet. Safe to call any number of times. */
    @Synchronized fun ensure(ctx: Context): RemoteServer {
        server?.let { it.start(); return it }
        val app = ctx.applicationContext
        val s = RemoteServer(app)
        background = s.host as? BackgroundHost
        server = s
        watchNetwork(app, s)
        s.start()
        Log.i(TAG, "phone remote started with the app")
        return s
    }

    /** The home screen takes the keys while it exists. */
    fun attach(ctx: Context, host: RemoteHost) { ensure(ctx).host = host }

    /** The home screen is going away: keys go back to the background host. */
    fun detach(host: RemoteHost) {
        val s = server ?: return
        if (s.host === host) background?.let { s.host = it }
    }

    private fun watchNetwork(app: Context, s: RemoteServer) {
        val cm = app.getSystemService(ConnectivityManager::class.java) ?: return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { s.stop(); s.start() }   // bind to the current Wi-Fi address
            override fun onLost(network: Network) { s.stop() }
        }
        try {
            if (Build.VERSION.SDK_INT >= 24) cm.registerDefaultNetworkCallback(cb)
            else cm.registerNetworkCallback(
                android.net.NetworkRequest.Builder().addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb)
        } catch (e: Exception) { Log.i(TAG, "network watch: ${e.message}") }
    }
}

/**
 * Carries out phone-remote keys while the home screen is not running. Everything here works from
 * the background: the D-pad and Back through the Home button watch's accessibility actions (the
 * same path the home screen uses first), volume through the system's audio service, app launches
 * and Home as ordinary activity starts (allowed from the background because Android binds Hearth's
 * accessibility service), the pairing code through the Messages banner.
 */
class BackgroundHost(ctx: Context) : RemoteHost {
    private val app = ctx.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private val pairingBanner by lazy { Banner(app) }

    override fun remoteKey(name: String) {
        when (name) {
            "home" -> openHome(false)
            "settings" -> openHome(true)
            "up" -> FireWatch.sendGlobalKey(KeyEvent.KEYCODE_DPAD_UP)
            "down" -> FireWatch.sendGlobalKey(KeyEvent.KEYCODE_DPAD_DOWN)
            "left" -> FireWatch.sendGlobalKey(KeyEvent.KEYCODE_DPAD_LEFT)
            "right" -> FireWatch.sendGlobalKey(KeyEvent.KEYCODE_DPAD_RIGHT)
            "ok" -> FireWatch.sendGlobalKey(KeyEvent.KEYCODE_DPAD_CENTER)
            "back" -> FireWatch.sendGlobalKey(KeyEvent.KEYCODE_BACK)
            "volup" -> volume(AudioManager.ADJUST_RAISE)
            "voldown" -> volume(AudioManager.ADJUST_LOWER)
            "mute" -> volume(AudioManager.ADJUST_TOGGLE_MUTE)
            "power" -> FireWatch.sendPowerToggle()
        }
    }

    private fun openHome(gear: Boolean) {
        val i = Intent(app, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        if (gear) i.putExtra("gear", true)
        start(i)
    }

    private fun volume(direction: Int) {
        val am = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI)
    }

    private fun start(i: Intent): Boolean = try {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        main.post { try { app.startActivity(i) } catch (e: Exception) { Log.i("RemoteServer", "start: ${e.message}") } }
        true
    } catch (e: Exception) { false }

    override fun remoteLaunch(pkg: String): Boolean {
        val pm = app.packageManager
        val i = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg) ?: return false
        return start(i)
    }

    /** The TV's apps, by name. The home screen's own list (its order, its hidden apps) is used when it is up. */
    override fun remoteAppsJson(): String {
        val pm = app.packageManager
        val seen = HashSet<String>()
        val out = JSONArray()
        val q = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
        @Suppress("DEPRECATION")
        val list = try { pm.queryIntentActivities(q, 0) } catch (e: Exception) { emptyList() }
        list.map { it to it.loadLabel(pm).toString() }
            .filter { it.first.activityInfo.packageName != app.packageName }
            .sortedBy { it.second.lowercase() }
            .forEach { (ri, label) ->
                val ai = ri.activityInfo
                if (!seen.add(ai.packageName)) return@forEach
                out.put(JSONObject().put("package", ai.packageName).put("label", label)
                    .put("hasBanner", bannerFile(ai.packageName) != null))
            }
        return out.toString()
    }

    /** The banner the home screen already drew and saved (filesDir/banners); null until it has. */
    override fun remoteAppBanner(pkg: String): ByteArray? = bannerFile(pkg)?.readBytes()

    private fun bannerFile(pkg: String): java.io.File? {
        val version = try { app.packageManager.getPackageInfo(pkg, 0).lastUpdateTime } catch (e: PackageManager.NameNotFoundException) { return null }
        return java.io.File(java.io.File(app.filesDir, "banners"), "$pkg-$version-v3.jpg").takeIf { it.exists() }
    }

    override fun remoteType(text: String): Boolean = FireWatch.setFocusedText(text)

    override fun showPairingCode(code: String, onExpire: () -> Unit) {
        main.post {
            val msg = Msg(
                id = "pairing", sentAt = System.currentTimeMillis(), from = "Hearth TV",
                text = "Pairing code: " + code.toCharArray().joinToString(" "), important = true
            )
            pairingBanner.show(msg, 120, Styles.ALL.first(), Styles.DEFAULT_OPACITY, onExpire)
        }
    }

    override fun hidePairingCode() { main.post { pairingBanner.hide() } }
}
