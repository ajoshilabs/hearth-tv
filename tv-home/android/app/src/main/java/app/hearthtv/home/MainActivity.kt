package app.hearthtv.home

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.media.tv.TvContract
import android.media.tv.TvInputInfo
import android.media.tv.TvInputManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.DisplayMetrics
import android.provider.Settings
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import app.hearthtv.home.msg.Event
import app.hearthtv.home.msg.Store
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.GridLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * The TV home screen. Shows the page the bridge serves at /tv/ full screen. If the bridge cannot be
 * reached, shows the saved copy of that page (scenes, clock, weather, apps), or the copy built
 * into the app, and keeps trying the bridge. With no bridge at all (option A) the built-in copy is
 * the home. A plain grid of the TV's apps is the last resort, so the TV is never stuck.
 */
class MainActivity : Activity() {

    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val banners = ConcurrentHashMap<String, ByteArray>()
    private val icons = ConcurrentHashMap<String, ByteArray>()

    private lateinit var root: FrameLayout
    private var web: WebView? = null
    private var fallback: View? = null
    private var pageReady = false
    private var loadFailed = false
    private var probing = false
    private var offline = false   // showing the saved copy because the computer is off
    private var resumed = false
    private val retry = Runnable { if (!pageReady || offline) connect() }

    private val prefs by lazy { getSharedPreferences("home", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        CrashGuard.install(this)
        try { app.hearthtv.home.photos.GooglePhotos.refreshIfDue(this) } catch (e: Exception) {}   // the shared album, once a day
        restoreTimeout()   // a press left the screen timeout short: put it back
        // apply.sh starting the home on purpose (new settings) is always a fresh try.
        if (intent?.hasExtra("bridge") == true || intent?.hasExtra("config_b64") == true) CrashGuard.reset(this)
        // Crashed twice in the last few minutes: stand aside for the TV's own home rather than
        // crash again, so the TV is never stuck going round (CrashGuard.kt). It tries again later.
        if (CrashGuard.standingAside(this) && CrashGuard.openStockHome(this)) {
            finish()
            return
        }
        CrashGuard.started(this)
        main.postDelayed({ CrashGuard.settled(this) }, CrashGuard.SETTLE_MS)
        // Lets a computer inspect the page over ADB (chrome://inspect). Only reachable with ADB access.
        // Right after power on the TV's WebView can still be getting ready: never crash over it.
        runCatching { WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG) }
        CrashGuard.install(this)   // the WebView puts its own crash handler in front: ours goes first again
        root = FrameLayout(this).apply { setBackgroundColor(GROUND) }
        setContentView(root)
        hideSystemBars()
        ThemeStore.init(filesDir, cacheDir, { themeStoreUrl() }, { !prefs.getString("theme_store_url", null).isNullOrEmpty() })
        intent?.let { readExtras(it) }
        io.execute { warmApps() }
        askWatchNextPermission()
        Doorbell.start(this)   // smart home (optional): nothing happens unless a doorbell is set up
        FireWatch.ensure(this)   // Fire TV only, and only once a computer has switched it on
        main.postDelayed({ FireWatch.rebindIfUnbound(applicationContext) }, 10_000L)   // listed but not bound after a force-stop
        // At power-on the page is often asked for before Wi-Fi is up: try again the moment it is.
        val netBack = object : android.net.ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: android.net.Network) {
                main.post { if (loadFailed || offline) connect() }
            }
        }
        val cm = getSystemService(android.net.ConnectivityManager::class.java)
        if (Build.VERSION.SDK_INT >= 24) cm?.registerDefaultNetworkCallback(netBack)
        else cm?.registerNetworkCallback(   // Android 6: no "default network" call, ask for any network with internet
            android.net.NetworkRequest.Builder().addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), netBack)
        // Load the last bridge that worked straight away; only probe the others if it fails.
        val saved = prefs.getString("bridge", null)
        if (lookPage() != null) showLookPage()
        else if (saved != null) showWeb(saved) else connect()
        // Started for the settings menu (the remote's gear): open it once the page is up.
        if (intent?.getBooleanExtra("gear", false) == true) gearPending = true
        // Messages: start listening, if the family passphrase has been entered and they are on.
        app.hearthtv.home.msg.MessageService.start(this)
        app.hearthtv.home.speak.Say.warm(this)   // the speech engine is slow from cold
        app.hearthtv.home.art.Art.ensure(this)   // the TV's screensaver matches the Art setting
        // The daily line refreshes with the messages service, which only runs when messages are on;
        // ask here too, so it still comes in for a household that uses the line but not the messages.
        app.hearthtv.home.msg.Daily.refresh(this)
        // the phone remote (docs/PHONE-REMOTE-PLAN.md) runs with the app (RemoteHub); while the home
        // screen exists it carries the keys out itself
        RemoteHub.attach(this, remoteHost)
    }

    /** The phone remote. A key reaches here already validated (paired, same Wi-Fi); see RemoteServer.kt. */
    private val remoteHost = object : RemoteHost {
        override fun remoteKey(name: String) = this@MainActivity.remoteKey(name)
        override fun remoteLaunch(pkg: String) = this@MainActivity.remoteLaunch(pkg)
        override fun remoteAppsJson() = this@MainActivity.remoteAppsJson()
        override fun remoteAppBanner(pkg: String) = this@MainActivity.remoteAppBanner(pkg)
        override fun remoteType(text: String) = this@MainActivity.remoteType(text)
        override fun showPairingCode(code: String, onExpire: () -> Unit) = this@MainActivity.showPairingCode(code, onExpire)
        override fun hidePairingCode() = this@MainActivity.hidePairingCode()
    }

    override fun onDestroy() {
        RemoteHub.detach(remoteHost)
        super.onDestroy()
    }

    fun remoteKey(name: String) {
        when (name) {
            // Home brings this task back to the front exactly as Android does for the real remote's
            // Home button (singleTask + clearTaskOnLaunch): onNewIntent then runs the same showLookPage()
            // / tv.home() it always does. This is already global - no app can stop another app coming
            // to the front this way - so it needs none of the below.
            "home" -> startActivity(Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
            "up" -> sendKey(KeyEvent.KEYCODE_DPAD_UP)
            "down" -> sendKey(KeyEvent.KEYCODE_DPAD_DOWN)
            "left" -> sendKey(KeyEvent.KEYCODE_DPAD_LEFT)
            "right" -> sendKey(KeyEvent.KEYCODE_DPAD_RIGHT)
            "ok" -> sendKey(KeyEvent.KEYCODE_DPAD_CENTER)
            "back" -> sendKey(KeyEvent.KEYCODE_BACK)
            "settings" -> sendKey(KeyEvent.KEYCODE_SETTINGS)
            // Volume is a system-wide stream, not something the foreground app owns, so these work
            // the same whether Hearth or Netflix or anything else is on screen right now.
            "volup" -> remoteVolume(android.media.AudioManager.ADJUST_RAISE)
            "voldown" -> remoteVolume(android.media.AudioManager.ADJUST_LOWER)
            "mute" -> remoteVolume(android.media.AudioManager.ADJUST_TOGGLE_MUTE)
            // Best-effort standby toggle; see FireWatch.sendPowerToggle for what this can and cannot do.
            "power" -> FireWatch.sendPowerToggle()
        }
    }

    /** The phone remote's voice/search box; see FireWatch.setFocusedText for how this reaches any app. */
    fun remoteType(text: String): Boolean = FireWatch.setFocusedText(text)

    private val instrumentation by lazy { android.app.Instrumentation() }
    private val hasInjectEvents: Boolean
        // Not a public SDK constant (it's a system-only permission): the literal string is the API.
        get() = checkSelfPermission("android.permission.INJECT_EVENTS") == PackageManager.PERMISSION_GRANTED

    /**
     * Sends [code] so it reaches whatever is actually in front right now - Hearth TV, Netflix,
     * YouTube, anything - the same way the key in the box does. Three tiers, each falling back to
     * the next:
     *  1. [FireWatch.sendGlobalKey] - the already-running Home button watch's accessibility global
     *     action. No extra permission, nothing new to grant, and (so far) no TV has refused it.
     *  2. `Instrumentation.sendKeySync`, when apply.sh's one-time ADB grant of INJECT_EVENTS is in
     *     place (docs/PHONE-REMOTE-PLAN.md) - kept as a second path for a TV where tier 1 is not
     *     available (API < 33, or the Home button watch switched off) but INJECT_EVENTS is granted.
     *     Blocks until the system has delivered the event, so it never runs on the main thread.
     *  3. [sendKeyLocal] - only reaches this app's own [dispatchKeyEvent]. Exactly what the phone
     *     remote could already do before either of the above existed.
     */
    private fun sendKey(code: Int) {
        if (FireWatch.sendGlobalKey(code)) {
            android.util.Log.i("RemoteServer", "sendKey($code): sent globally via FireWatch")
            return
        }
        if (!hasInjectEvents) {
            android.util.Log.i("RemoteServer", "sendKey($code): no FireWatch, no INJECT_EVENTS, going local only")
            sendKeyLocal(code); return
        }
        io.execute {
            try {
                val now = android.os.SystemClock.uptimeMillis()
                instrumentation.sendKeySync(KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0))
                instrumentation.sendKeySync(KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0))
                android.util.Log.i("RemoteServer", "sendKey($code): sent globally via Instrumentation")
            } catch (e: Exception) {
                android.util.Log.i("RemoteServer", "global key failed (${e.message}), falling back to local")
                main.post { sendKeyLocal(code) }
            }
        }
    }

    /** Down then up, exactly as a real remote's dpad arrives, through the same [dispatchKeyEvent] above. */
    private fun sendKeyLocal(code: Int) {
        val now = android.os.SystemClock.uptimeMillis()
        dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0))
        dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0))
    }

    private fun remoteVolume(direction: Int) {
        val am = getSystemService(AUDIO_SERVICE) as android.media.AudioManager
        am.adjustStreamVolume(android.media.AudioManager.STREAM_MUSIC, direction, android.media.AudioManager.FLAG_SHOW_UI)
    }

    /** The installed apps, same list and order the home's own app grid shows (Native.apps()). */
    fun remoteAppsJson(): String = Native().apps()

    /** An app's TV banner, for the remote's app-switch row; null if it has none. */
    fun remoteAppBanner(pkg: String): ByteArray? = bannerImage(pkg)

    /** Brings any installed app to the front - works from any state, same as the home's own app grid. */
    fun remoteLaunch(pkg: String): Boolean = launchPackage(pkg)

    // The pairing code (RemoteServer.kt) reuses the Messages feature's own banner (msg/Banner.kt)
    // rather than a window of its own: that one is already proven to draw above anything else on
    // every TV this app runs on, including the ones where a bare TYPE_APPLICATION_OVERLAY window
    // silently failed to composite at all - same permission, same mechanism, no new risk.
    private val pairingBanner by lazy { app.hearthtv.home.msg.Banner(this) }

    /** Shows a pairing code as the centre card (Banner's "important" look); main-thread only inside. */
    fun showPairingCode(code: String, onExpire: () -> Unit) {
        main.post {
            val msg = app.hearthtv.home.msg.Msg(
                id = "pairing", sentAt = System.currentTimeMillis(), from = "Hearth TV",
                text = "Pairing code: " + code.toCharArray().joinToString(" "), important = true
            )
            pairingBanner.show(msg, 120, app.hearthtv.home.msg.Styles.ALL.first(), app.hearthtv.home.msg.Styles.DEFAULT_OPACITY, onExpire)
        }
    }

    /** Takes the code down (it was typed correctly, or the server stopped). */
    fun hidePairingCode() { main.post { pairingBanner.hide() } }

    private var gearPending = false

    // A film home chosen in Look and scenes is a page of its own inside this app. Which one is
    // remembered here, not in the page, so that opening the settings can ask for Hearth's own page
    // without the film home opening itself again the moment that page loads.
    private var wantSettings = false

    // The looks that are a page of their own: the ones built into the app (assets/www/<id>/index.html,
    // none when built with -PbundleThemes=false) and the ones downloaded from the Theme Store.
    private val builtInLooks: Set<String> by lazy {
        try {
            (assets.list("www") ?: emptyArray()).filter { it != "tv" && assets.list("www/$it")?.contains("index.html") == true }.toSet()
        } catch (e: Exception) { emptySet() }
    }
    private fun lookPages(): Set<String> = builtInLooks + ThemeStore.installedIds()

    /** The Theme Store's catalog address: a pref for testing, else the one built in (empty hides the store). */
    private fun themeStoreUrl(): String =
        prefs.getString("theme_store_url", null)?.takeIf { it.isNotEmpty() } ?: BuildConfig.THEME_STORE

    private fun lookPage(): String? =
        prefs.getString("look_page", null)?.takeIf { it in lookPages() }

    /** True while a film home's own page is on screen (not Hearth's page). Main thread. */
    private fun showingLookPage(): Boolean {
        val url = web?.url ?: return false
        return lookPages().any { url.contains("/$it/") }
    }

    /** Hearth's own page: the bridge's when there is one, else the copy built into the app. */
    private fun loadHearthPage() {
        if (offline || prefs.getString("bridge", null) == null) showOffline() else connect()
    }

    /**
     * Back from a film home to Hearth TV's own page, with Home settings open. A film home's gear,
     * and the remote's gear key on a film home, both do this.
     */
    private fun homeSettingsFromLook() {
        gearPending = true     // the page opens the settings as soon as it is up
        wantSettings = true    // ... and this time Hearth's own page, not the film home
        main.post { loadHearthPage() }
    }

    /** Opens the film home that is the home now, unless we are on our way to the settings. */
    private fun showLookPage(): Boolean {
        if (wantSettings) { wantSettings = false; return false }
        val id = lookPage() ?: return false
        val w = webView() ?: return false
        loadFailed = false
        offline = true
        w.loadUrl("http://$OFFLINE_HOST/$id/index.html")
        return true
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.hasExtra("bridge") || intent.hasExtra("config_b64")) {
            readExtras(intent)
            pageReady = false
            offline = false
            connect()
            return
        }
        // The remote's gear button, caught by KeyWatch: open the gear menu (a moment's wait in case
        // we were just brought forward from another app and the page is still settling).
        if (intent.getBooleanExtra("gear", false)) {
            if (pageReady) main.postDelayed({ js("window.tv && tv.settingsKey && tv.settingsKey()") }, 250)
            else gearPending = true
            return
        }
        // HOME pressed while we are already in front: the film home that is the home, if there is
        // one, else back to the first tile of this page.
        if (showLookPage()) return
        js("window.tv && tv.home()")
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        restoreTimeout()   // back in front: the normal screen timeout goes back
        hideSystemBars()
        if (pageReady && offline && alone()) {
            js("window.tv && tv.resume()")   // option A: the built-in copy is the home, keep it fresh
        } else if (pageReady && !offline) {
            js("window.tv && tv.resume()")
            // the computer may have gone off while the page was open: then the saved copy takes over
            val base = prefs.getString("bridge", null)
            if (base != null && hasOffline()) io.execute {
                if (!reachable(base)) main.post { if (resumed && !offline) { showOffline(); later(OFFLINE_RETRY_MS) } }
            }
        } else if (offline || fallback != null) connect()
        io.execute { warmApps() }
        Updater.resumed(this)   // the daily look for a new release (Home settings, Updates)
    }

    override fun onPause() {
        super.onPause()
        resumed = false
        restoreTimeout(dream = true)   // the screensaver covered the home: timeout goes back
        js("window.tv && tv.pause && tv.pause()")   // the video background stops while an app is in front
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // Every kind of remote: game controller A, Select and the number pad's Enter count as OK,
        // controller B and Escape as BACK. The page then only has to know OK and BACK.
        val same = when (event.keyCode) {
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_BUTTON_SELECT, KeyEvent.KEYCODE_NUMPAD_ENTER -> KeyEvent.KEYCODE_DPAD_CENTER
            KeyEvent.KEYCODE_BUTTON_B, KeyEvent.KEYCODE_ESCAPE -> KeyEvent.KEYCODE_BACK
            else -> null
        }
        if (same != null) {
            return dispatchKeyEvent(KeyEvent(event.downTime, event.eventTime, event.action, same, event.repeatCount,
                event.metaState, event.deviceId, event.scanCode, event.flags, event.source))
        }
        // The remote's Settings/gear key: Hearth TV's own gear menu (Home settings or TV settings).
        // The WebView does not pass KEYCODE_SETTINGS on to the page, so it is caught here.
        if (event.keyCode == KeyEvent.KEYCODE_SETTINGS) {
            if (event.action == KeyEvent.ACTION_UP && event.repeatCount == 0) {
                // a film home's shim opens Home settings over it; an older page with no shim goes back
                // to Hearth's page with the settings open
                if (showingLookPage()) js("(window.tv && tv.settingsKey) ? tv.settingsKey() : (window.TVOS && TVOS.openHomeSettings())")
                else if (pageReady) js("window.tv && tv.settingsKey && tv.settingsKey()")
            }
            return true
        }
        // The home screen never exits on BACK; the page decides what BACK means.
        if (event.keyCode == KeyEvent.KEYCODE_BACK) {
            if (event.action == KeyEvent.ACTION_UP && pageReady) js("window.tv && tv.back()")
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    /**
     * What apply.sh tells the app: "bridge" (the bridge's address, or "none" for option A, no
     * computer), "config_b64" (the home's settings from config.json, base64 JSON, for the built-in
     * copy) and "tv" (which TV this is, for a house with more than one; none = the default TV).
     */
    private fun readExtras(i: Intent) {
        val e = prefs.edit()
        i.getStringExtra("bridge")?.trim()?.let {
            if (it.isEmpty() || it == "none") e.remove("bridge") else e.putString("bridge", it.trimEnd('/'))
        }
        i.getStringExtra("config_b64")?.let {
            try {
                val json = String(android.util.Base64.decode(it, android.util.Base64.DEFAULT), Charsets.UTF_8)
                // only keep it if it is real JSON, and keep org.json's own rewrite of it rather than
                // the text as sent, so nothing its lenient parser lets through reaches the page script
                e.putString("config", JSONObject(json).toString())
            } catch (x: Exception) {
                // a broken value keeps the settings the app already had
            }
        }
        i.getStringExtra("tv")?.trim()?.let {
            if (it.isEmpty()) e.remove("tv") else if (TV_NAME.matches(it)) e.putString("tv", it)
        }
        e.apply()
        HomeAssistant.readExtras(this, i)   // smart home ("ha_b64"), kept apart from the page's settings
    }

    // ---------------------------------------------------------------- finding the bridge

    /** No bridge anywhere (option A): the built-in copy is the home, and nothing to look for. */
    private fun alone() = prefs.getString("bridge", null) == null && BuildConfig.BRIDGES.isEmpty()

    private fun connect() {
        if (probing) return
        if (alone()) {
            if (!offline || web == null) showOffline()
            return
        }
        probing = true
        val saved = prefs.getString("bridge", null)
        val candidates = (listOfNotNull(saved) + BuildConfig.BRIDGES).distinct()
        io.execute {
            val found = candidates.firstOrNull { reachable(it) }
            main.post {
                probing = false
                if (found != null) {
                    prefs.edit().putString("bridge", found).apply()
                    // back from the saved copy only while the home is on screen, never during a show
                    if (offline && !resumed) return@post
                    showWeb(found)
                } else if (hasOffline()) {
                    if (!offline) showOffline()
                    later(OFFLINE_RETRY_MS)
                } else {
                    showFallback()
                    later(RETRY_MS)
                }
            }
        }
    }

    private fun later(ms: Long) {
        main.removeCallbacks(retry)
        main.postDelayed(retry, ms)
    }

    private fun reachable(base: String): Boolean = try {
        val c = URL("$base/api/health").openConnection() as HttpURLConnection
        c.connectTimeout = 1200
        c.readTimeout = 1500
        val ok = c.responseCode in 200..299
        c.disconnect()
        ok
    } catch (e: Exception) {
        false
    }

    // ---------------------------------------------------------------- the page

    /** The page's WebView, or null while the TV's WebView cannot start (then the app grid shows). */
    private fun webView(): WebView? = web ?: try {
        makeWebView().also { web = it; root.addView(it, 0, MATCH); CrashGuard.install(this) }
    } catch (e: Throwable) {
        android.util.Log.w("hearthtv", "WebView not ready, showing the app grid: ${e.message}")
        showFallback()
        later(RETRY_MS)
        null
    }

    private fun showWeb(base: String) {
        val w = webView() ?: return
        loadFailed = false
        offline = false
        pageReady = false
        val tv = prefs.getString("tv", null)
        w.loadUrl(if (tv.isNullOrEmpty()) "$base/tv/" else "$base/tv/?tv=$tv")
        // Never a blank screen: if the page is slow, show the app grid until it arrives.
        main.postDelayed({ if (!pageReady) showFallback() }, SLOW_MS)
    }

    private fun makeWebView(): WebView = WebView(this).apply {
        setBackgroundColor(GROUND)
        isFocusable = true
        isFocusableInTouchMode = true
        overScrollMode = View.OVER_SCROLL_NEVER
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.textZoom = 100
        addJavascriptInterface(Native(), "TVOS")
        addJavascriptInterface(HomeAssistant.Page(this@MainActivity, this), "TVHA")   // smart home, see HomeAssistant.kt
        addJavascriptInterface(Updater.Page(this@MainActivity, this), "TVUP")   // updates from GitHub releases, see Updater.kt
        // The page's own errors and warnings go to the TV's log (tag "HearthPage"), so a page that
        // stops half-way on the TV can be diagnosed without a debug build.
        webChromeClient = object : android.webkit.WebChromeClient() {
            override fun onConsoleMessage(m: android.webkit.ConsoleMessage): Boolean {
                if (m.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR ||
                    m.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.WARNING)
                    android.util.Log.w("HearthPage", "${m.message()} @${m.sourceId()?.substringAfterLast('/')}:${m.lineNumber()}")
                return true
            }
        }
        webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                if (!loadFailed && url.startsWith("http")) {
                    pageReady = true
                    removeFallback()
                    view.visibility = View.VISIBLE
                    view.requestFocus()
                    // asked for the settings menu (a theme's gear) before the page was up: open it now
                    if (gearPending) {
                        gearPending = false
                        main.postDelayed({ js("window.tv && tv.settingsKey && tv.settingsKey()") }, 400)
                    }
                    // the live page is up: bring the saved copy up to date if the page changed
                    if (!offline) prefs.getString("bridge", null)?.let { b -> io.execute { syncOffline(b) } }
                }
            }

            override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
                if (req.isForMainFrame) pageFailed()
            }

            override fun onReceivedHttpError(view: WebView, req: WebResourceRequest, res: WebResourceResponse) {
                if (req.isForMainFrame && res.statusCode >= 500) pageFailed()
            }

            // The page never navigates itself; the one exception is the Home settings layer a film
            // home opens over itself, our own page in a frame (theme-shim.js).
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest) =
                req.isForMainFrame || req.url.host != OFFLINE_HOST

            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
                val u = req.url
                if (u.host == OFFLINE_HOST) return offlineFile(u.path ?: "")
                if (u.host != "tvos.invalid") return null
                if (u.pathSegments.firstOrNull() == "artphoto") {
                    // a photograph the art can show, for the ticks in Home settings
                    val b = app.hearthtv.home.art.Art.thumbnail(this@MainActivity, u.lastPathSegment ?: "") ?: return null
                    return WebResourceResponse("image/jpeg", null, ByteArrayInputStream(b)).apply {
                        responseHeaders = mapOf("Cache-Control" to "max-age=86400")
                    }
                }
                if (u.pathSegments.firstOrNull() == "photo") {
                    // the household's own photos (Home settings), copied in by the file picker
                    val f = photoFile(u.lastPathSegment ?: "") ?: return null
                    return WebResourceResponse("image/jpeg", null, f.inputStream()).apply {
                        responseHeaders = mapOf("Cache-Control" to "max-age=86400")
                    }
                }
                if (u.pathSegments.firstOrNull() == "art") {
                    val b = watchNextArt(u.lastPathSegment ?: "") ?: return null
                    return WebResourceResponse("image/jpeg", null, ByteArrayInputStream(b)).apply {
                        responseHeaders = mapOf("Cache-Control" to "max-age=86400")
                    }
                }
                val pkg = u.lastPathSegment ?: return null
                val isIcon = u.pathSegments.firstOrNull() == "icon"
                val img = (if (isIcon) iconImage(pkg) else bannerImage(pkg)) ?: return null
                return WebResourceResponse(if (isIcon) "image/png" else "image/jpeg", null, ByteArrayInputStream(img)).apply {
                    // CORS: the page cuts each icon's glyph out on a canvas for Glass app icons
                    // (clearicon.js), and the page is served from another host
                    responseHeaders = mapOf("Cache-Control" to "max-age=86400", "Access-Control-Allow-Origin" to "*")
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // The page crashed or was killed for memory. Drop it and start again.
                root.removeView(view)
                view.destroy()
                web = null
                pageReady = false
                connect()
                return true
            }
        }
    }

    private fun pageFailed() {
        if (loadFailed) return
        loadFailed = true
        pageReady = false
        web?.visibility = View.INVISIBLE
        web?.stopLoading()
        if (!offline && hasOffline()) main.post { showOffline() } else showFallback()
        later(3000)
    }

    // ---------------------------------------------------------------- the saved copy 

    private val offlineDir get() = java.io.File(filesDir, "offline/web")

    private fun hasSynced() = java.io.File(offlineDir, "index.html").isFile

    /** The copy of the home built into the app (assets/www/tv, from tv-home/web at build time). */
    private val hasBundled by lazy {
        try { assets.list(BUNDLED)?.contains("index.html") == true } catch (e: Exception) { false }
    }

    private fun hasOffline() = hasSynced() || hasBundled

    /** The bridge's latest copy when there is a bridge, else the one built into the app. */
    private fun useSynced() = !alone() && hasSynced()

    /**
     * The home page with no computer: the copy last taken from the bridge (option B with the
     * computer off), or the copy built into the app (option A, or B before the bridge first answered).
     */
    private fun showOffline() {
        if (showLookPage()) return
        if (!hasOffline()) { showFallback(); return }
        val w = webView() ?: return
        loadFailed = false
        offline = true
        val tv = prefs.getString("tv", null)
        w.loadUrl("http://$OFFLINE_HOST/tv/index.html?offline=1" + (if (alone()) "&alone=1" else "") +
            if (tv.isNullOrEmpty()) "" else "&tv=$tv")
    }

    /** Copies the bridge's home page files when they changed (the bridge's fingerprint says so). */
    private fun syncOffline(base: String) {
        try {
            val m = JSONObject(fetchText("$base/tv/manifest.json"))
            val version = m.getString("version")
            if (version == prefs.getString("offline_version", null) && hasSynced()) return
            val tmp = java.io.File(filesDir, "offline/new").apply { deleteRecursively(); mkdirs() }
            val files = m.getJSONArray("files")
            for (i in 0 until files.length()) {
                val rel = files.getJSONObject(i).getString("path")
                if (rel.contains("..")) continue
                val out = java.io.File(tmp, rel).apply { parentFile?.mkdirs() }
                val c = URL("$base/tv/$rel").openConnection() as HttpURLConnection
                c.connectTimeout = 3000
                c.readTimeout = 15000
                try {
                    if (c.responseCode !in 200..299) return   // half a copy is no copy: keep the old one
                    c.inputStream.use { inp -> out.outputStream().use { inp.copyTo(it) } }
                } finally {
                    c.disconnect()
                }
            }
            offlineDir.deleteRecursively()
            if (tmp.renameTo(offlineDir)) prefs.edit().putString("offline_version", version).apply()
        } catch (e: Exception) {
            // try again the next time the live page loads
        }
    }

    private fun fetchText(url: String): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 3000
        c.readTimeout = 8000
        try {
            return c.inputStream.bufferedReader().readText()
        } finally {
            c.disconnect()
        }
    }

    private fun offlineFile(path: String): WebResourceResponse {
        val notFound = { WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0))) }
        if (path.contains("..")) return notFound()
        // an installed style pack (Theme Store): files/styles/<id>/..., read-only, nothing outside its folder
        if (path.startsWith("/styles/")) {
            val parts = path.removePrefix("/styles/").split("/", limit = 2)
            val f = ThemeStore.styleFile(ThemeStore.stylesDir(), parts[0], parts.getOrElse(1) { "" }) ?: return notFound()
            val mime = mimeFor(f.extension)
            val words = mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json")
            return WebResourceResponse(mime, if (words) "utf-8" else null, f.inputStream()).apply {
                // the home page may come from another host (the bridge): it reads these with fetch()
                responseHeaders = mapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "no-cache")
            }
        }
        // A film home: its whole page lives in this app, beside this one (assets/www/<look>). The
        // shim they all share sits one folder up, so the pages ask for it as "../theme-shim.js",
        // which arrives here as a plain "/theme-shim.js".
        val look = path.removePrefix("/").substringBefore("/")
        val shared = path.removePrefix("/")
        val fromWww = { want: String ->
            val mime = mimeFor(want.substringAfterLast('.', ""))
            val words = mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json")
            try {
                WebResourceResponse(mime, if (words) "utf-8" else null, assets.open("www/$want"))
            } catch (e: Exception) {
                null
            }
        }
        if (look in lookPages()) {
            val want = path.removePrefix("/$look/").ifEmpty { "index.html" }
            // a downloaded theme first (files/themes/<id>), then the copy built into the app
            if (look in ThemeStore.installedIds()) {
                val f = java.io.File(java.io.File(ThemeStore.themesDir(), look), want)
                if (f.isFile) {
                    val mime = mimeFor(want.substringAfterLast('.', ""))
                    val words = mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json")
                    return WebResourceResponse(mime, if (words) "utf-8" else null, f.inputStream())
                }
            }
            return fromWww("$look/$want") ?: fromWww(want) ?: notFound()
        }
        if (shared.isNotEmpty() && !shared.contains("/") && shared.substringBefore("?") != "tv") {
            fromWww(shared)?.let { return it }
        }
        val rel = path.removePrefix("/tv/").ifEmpty { "index.html" }
        val synced = useSynced()
        // The settings: the bridge's (in its copy) when there is a bridge, else what apply.sh
        // passed from config.json, else the defaults built into the app.
        val given = prefs.getString("config", null)
        if (rel == "config.js" && given != null && (!synced || !java.io.File(offlineDir, rel).isFile)) {
            val js = "window.COUCH_CONFIG = $given;\n".toByteArray()
            return WebResourceResponse("application/javascript", "utf-8", ByteArrayInputStream(js))
        }
        val type = mimeFor(rel.substringAfterLast('.', ""))
        val text = type.startsWith("text/") || type.endsWith("javascript") || type.endsWith("json")
        if (!synced) {
            return try {
                WebResourceResponse(type, if (text) "utf-8" else null, assets.open("$BUNDLED/$rel"))
            } catch (e: Exception) {
                notFound()
            }
        }
        val f = java.io.File(offlineDir, rel)
        if (!f.isFile) return notFound()
        return WebResourceResponse(type, if (text) "utf-8" else null, f.inputStream())
    }

    private fun mimeFor(ext: String): String {
        val type = when (ext.lowercase()) {
            "html" -> "text/html"
            "js" -> "application/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "svg" -> "image/svg+xml"
            "woff2" -> "font/woff2"
            else -> "application/octet-stream"
        }
        return type
    }

    private fun js(code: String) {
        web?.takeIf { pageReady }?.evaluateJavascript(code, null)
    }

    // ---------------------------------------------------------------- what the page can ask for

    inner class Native {
        @JavascriptInterface
        fun apps(): String {
            val out = JSONArray()
            for ((ri, label) in appList()) {
                val ai = ri.activityInfo
                out.put(JSONObject().apply {
                    put("package", ai.packageName)
                    put("label", label)
                    put("hasBanner", ai.banner != 0 || ai.applicationInfo.banner != 0)
                })
            }
            return out.toString()
        }

        @JavascriptInterface
        fun launch(pkg: String): Boolean = launchPackage(pkg)

        /**
         * Opens a film for the theme home pages (assets/www/theme-shim.js calls this as TVOS.openFilm). Those
         * pages were written for another app's bridge, which had this method. With a web link and an installed
         * app to play it, the link opens in that app; otherwise the TV's own search for the title. False if
         * neither could start.
         */
        @JavascriptInterface
        fun openFilm(url: String, pkg: String, title: String): Boolean {
            if ((url.startsWith("http://") || url.startsWith("https://")) && pkg.isNotEmpty() && hasPackage(pkg)) {
                if (start(Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(pkg))) return true
            }
            return start(Intent(Intent.ACTION_SEARCH).putExtra(android.app.SearchManager.QUERY, title))
        }

        /** Android's Watch Next list (what each app says you are in the middle of), as JSON. */
        @JavascriptInterface
        fun watchNext(): String = readWatchNext().toString()

        /** Opens one Watch Next item (its row id) in the app that owns it. */
        @JavascriptInterface
        fun openWatchNext(id: String): Boolean = openWatchNextItem(id)

        @JavascriptInterface
        fun openSettings(): Boolean = start(Intent(Settings.ACTION_SETTINGS))

        /** Holding OK on an app, "Uninstall": Android's own remove dialog. Never ourselves.
         *  On TVs with no remove dialog, falls back to the app's details screen (it has Uninstall).
         *  startActivity runs here with its own try/catch (start() posts async and can't report a
         *  miss), so a missing remove dialog falls back cleanly instead of throwing on the main thread. */
        @JavascriptInterface
        fun uninstall(pkg: String): Boolean {
            if (pkg.isBlank() || pkg == packageName) return false
            main.post {
                val del = Intent(Intent.ACTION_DELETE, Uri.parse("package:$pkg")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try {
                    startActivity(del)
                } catch (e: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (e2: Exception) {}
                }
            }
            return true
        }

        /** The navigation "tick": Android's own system sound effect, the same call other TV
         *  launchers make (AudioManager.playSoundEffect, Effect_Tick.ogg on most TVs).
         *  It follows the TV's "system sounds" switch. dir: 1 up, 2 down, 3 left, 4 right, 0 OK. */
        @JavascriptInterface
        fun tick(dir: Int): Boolean = try {
            val am = getSystemService(AUDIO_SERVICE) as android.media.AudioManager
            am.playSoundEffect(when (dir) {
                1 -> android.media.AudioManager.FX_FOCUS_NAVIGATION_UP
                2 -> android.media.AudioManager.FX_FOCUS_NAVIGATION_DOWN
                3 -> android.media.AudioManager.FX_FOCUS_NAVIGATION_LEFT
                4 -> android.media.AudioManager.FX_FOCUS_NAVIGATION_RIGHT
                else -> android.media.AudioManager.FX_KEY_CLICK
            })
            true
        } catch (e: Exception) {
            false
        }

        /** Holding OK on an app, "App info": Android's app details screen for that package. */
        @JavascriptInterface
        fun appInfo(pkg: String): Boolean {
            if (pkg.isBlank()) return false
            return start(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")))
        }

        /**
         * Start the page again (a new look, new settings). The WebView turns down every navigation
         * the page starts for itself (shouldOverrideUrlLoading), so the page cannot reload itself:
         * without this, a look chosen in Home settings only showed up the next time the TV started.
         */
        @JavascriptInterface
        fun reload(): Boolean {
            main.post { if (!showLookPage()) web?.reload() }
            return true
        }

        @JavascriptInterface
        fun version(): String = BuildConfig.VERSION_NAME

        // The TV's own input list (HDMI and the rest), for the Input quick button when there is no
        // bridge to press the TV_INPUT key. Only where the TV has a screen for it.
        @JavascriptInterface
        fun canOpenInputs(): Boolean = inputsIntent() != null || passthroughInputs().isNotEmpty()

        @JavascriptInterface
        fun openInputs(): Boolean = inputsIntent()?.let { start(it) } ?: false

        // The TV's screensaver: Google TV's Ambient mode, where the source and the Google Photos
        // albums are chosen. The dream service only lets the system start a dream, so the TV is
        // asked to nap in a few seconds instead and brings its own screensaver up.
        @JavascriptInterface
        fun canStartScreensaver(): Boolean = screensaverReady()

        @JavascriptInterface
        fun startScreensaver(): Boolean = startAmbientNow() || openAmbientSettings()

        /** Google TV's Ambient mode settings: the source, and the Google Photos albums. */
        @JavascriptInterface
        fun openAmbientSettings(): Boolean {
            val i = Intent(AMBIENT_SETTINGS)
            if (packageManager.resolveActivity(i, 0) == null) return false
            return start(i)
        }

        // Art: the TV's screensaver, the household's photographs in a mat (art/). Switched on and
        // off here with the two timers that go with it. Needs the secure-settings grant apply.sh gives.
        @JavascriptInterface
        fun artInstalled(): Boolean = true   // it is part of this app now

        @JavascriptInterface
        fun artOn(): Boolean = app.hearthtv.home.art.Art.enabled(this@MainActivity)

        @JavascriptInterface
        fun setArt(on: Boolean): Boolean = app.hearthtv.home.art.Art.setEnabled(this@MainActivity, on)

        /** Minutes with no button pressed before the screensaver (the art) comes up. */
        @JavascriptInterface
        fun artIdleMinutes(): Int = idleMinutes()

        @JavascriptInterface
        fun setArtIdleMinutes(minutes: Int): Boolean {
            app.hearthtv.home.art.Art.setIdleMinutes(this@MainActivity, minutes)
            return setIdleMinutes(minutes)   // the last word: this one keeps the quick button's saved timeout
        }

        /** Hours after the last button press before the TV goes to sleep; 0 = never. */
        @JavascriptInterface
        fun tvSleepHours(): Int = sleepHours()

        @JavascriptInterface
        fun setTvSleepHours(hours: Int): Boolean {
            app.hearthtv.home.art.Art.setSleepHours(this@MainActivity, hours)
            return setSleepHours(hours)
        }

        /** Every photograph the art can show: [{id, name, on}]. The five built in, then the household's own. */
        @JavascriptInterface
        fun artPhotos(): String = app.hearthtv.home.art.Art.photos(this@MainActivity)

        @JavascriptInterface
        fun setArtPhoto(id: String, on: Boolean): Boolean = app.hearthtv.home.art.Art.setPhoto(this@MainActivity, id, on)

        /** How it picks one: "shuffle", "turn" or "day". */
        @JavascriptInterface
        fun artPick(): String = app.hearthtv.home.art.Art.pick(this@MainActivity)

        @JavascriptInterface
        fun setArtPick(mode: String): Boolean = app.hearthtv.home.art.Art.setPick(this@MainActivity, mode)

        /** One short line about the art a person can read. */
        @JavascriptInterface
        fun artStatus(): String = app.hearthtv.home.art.Art.status(this@MainActivity)

        // Messages: the family's messages, shown over whatever is playing (msg/).
        @JavascriptInterface
        fun msgOn(): Boolean = app.hearthtv.home.msg.Messages.enabled(this@MainActivity)

        @JavascriptInterface
        fun setMsgOn(on: Boolean): Boolean = app.hearthtv.home.msg.Messages.setEnabled(this@MainActivity, on)

        @JavascriptInterface
        fun msgPassphrase(): String = app.hearthtv.home.msg.Messages.passphrase(this@MainActivity)

        @JavascriptInterface
        fun setMsgPassphrase(p: String): Boolean = app.hearthtv.home.msg.Messages.setPassphrase(this@MainActivity, p)

        @JavascriptInterface
        fun msgSendPage(): String = app.hearthtv.home.msg.Messages.sendPage(this@MainActivity)

        @JavascriptInterface
        fun setMsgSendPage(url: String): Boolean = app.hearthtv.home.msg.Messages.setSendPage(this@MainActivity, url)

        /** How long each message stays on screen, in seconds. */
        @JavascriptInterface
        fun msgSeconds(): Int = app.hearthtv.home.msg.Messages.seconds(this@MainActivity)

        @JavascriptInterface
        fun setMsgSeconds(n: Int): Boolean = app.hearthtv.home.msg.Messages.setSeconds(this@MainActivity, n)

        /** The designs a message can wear: [{id, name}]. */
        @JavascriptInterface
        fun msgStyles(): String = app.hearthtv.home.msg.Messages.styles()

        @JavascriptInterface
        fun msgStyle(): String = app.hearthtv.home.msg.Messages.style(this@MainActivity)

        @JavascriptInterface
        fun setMsgStyle(id: String): Boolean = app.hearthtv.home.msg.Messages.setStyle(this@MainActivity, id)

        @JavascriptInterface
        fun msgOpacity(): Int = app.hearthtv.home.msg.Messages.opacity(this@MainActivity)

        @JavascriptInterface
        fun setMsgOpacity(n: Int): Boolean = app.hearthtv.home.msg.Messages.setOpacity(this@MainActivity, n)

        /** Two lines: whether it is listening, and what happened last. */
        @JavascriptInterface
        fun msgStatus(): String = app.hearthtv.home.msg.Messages.status(this@MainActivity)

        /** Shows a test message now, as it would really look. */
        @JavascriptInterface
        fun msgTest(important: Boolean): Boolean = app.hearthtv.home.msg.Messages.test(this@MainActivity, important)

        // The message of the day and the calendar (msg/Store): the two things the home shows top right.
        // The store is read fresh each time, so a message that arrives is there at the next poll.
        private fun store() = Store(this@MainActivity)

        /** The message of the day as JSON, or {} when there is none or it has run out. "source" is "sent" or "daily". */
        @JavascriptInterface
        fun motd(): String = try {
            val (m, source) = store().motdShowing()
            if (m == null) "{}" else JSONObject().put("text", m.text).put("from", m.from)
                .put("until", m.until).put("at", m.sentAt).put("source", source).toString()
        } catch (e: Exception) {
            "{}"
        }

        /** Whether the line from Wikipedia each day is switched on (msg/Daily). */
        @JavascriptInterface
        fun dailyOn(): Boolean = app.hearthtv.home.msg.Daily.enabled(this@MainActivity)

        /** Switches the daily line on or off; switching it on shows a fresh quote straight away. */
        @JavascriptInterface
        fun setDailyOn(on: Boolean): Boolean {
            val ok = app.hearthtv.home.msg.Daily.setEnabled(this@MainActivity, on)
            if (ok && on) app.hearthtv.home.msg.Daily.onSwitchedOn(this@MainActivity)
            return ok
        }

        /** Takes the message of the day down; true once it is gone. */
        @JavascriptInterface
        fun clearMotd(): Boolean = try {
            store().clearMotd()
            true
        } catch (e: Exception) {
            false
        }

        /** The next calendar events as JSON, sorted and past ones left out, or {} when off or empty. */
        @JavascriptInterface
        fun calendar(): String = try {
            val s = store()
            // "at" is given even with no events left to show, so Home settings can still say when
            // a calendar was last sent and offer to clear it. Only a calendar nobody has ever sent
            // is nothing at all.
            if (s.calAt <= 0L) "{}" else {
                // Everything upcoming, ungrouped: the home groups it by calendar and shows calCount of each.
                val events: List<Event> = if (s.calOn) s.calendarNow(System.currentTimeMillis()) else emptyList()
                val list = JSONArray()
                // "d" and "e" only when set, so the page can tell an all-day event from a timed one
                for (e in events) list.put(JSONObject().put("t", e.at).put("title", e.title).apply {
                    if (e.allDay) put("d", true)
                    if (e.endsAt != 0L) put("e", e.endsAt)
                    if (e.from.isNotEmpty()) put("n", e.from)
                })
                JSONObject().put("events", list).put("at", s.calAt).toString()
            }
        } catch (e: Exception) {
            "{}"
        }

        /** Whether the calendar shows on the home. */
        @JavascriptInterface
        fun calendarOn(): Boolean = try { store().calOn } catch (e: Exception) { false }

        @JavascriptInterface
        fun setCalendarOn(on: Boolean): Boolean = try {
            store().calOn = on
            true
        } catch (e: Exception) {
            false
        }

        /** How many calendar events to show, 1 to 5 (3 by default). */
        @JavascriptInterface
        fun calCount(): Int = try { store().calCount } catch (e: Exception) { 3 }

        /** Sets how many calendar events to show; anything outside 1 to 5 is refused. */
        @JavascriptInterface
        fun setCalCount(n: Int): Boolean = try {
            if (n !in 1..5) false else {
                store().calCount = n
                true
            }
        } catch (e: Exception) {
            false
        }

        /** Takes the calendar down; true once it is gone. */
        @JavascriptInterface
        fun clearCalendar(): Boolean = try {
            store().clearCalendar()
            true
        } catch (e: Exception) {
            false
        }

        // Reading an important message aloud (speak/).
        /** False where the TV has no speech of its own; then the setting says so and messages stay silent. */
        @JavascriptInterface
        fun msgSpeakAvailable(): Boolean = app.hearthtv.home.speak.SpeakStore.available(this@MainActivity)

        @JavascriptInterface
        fun msgSpeak(): Boolean = app.hearthtv.home.speak.SpeakStore.enabled(this@MainActivity)

        @JavascriptInterface
        fun setMsgSpeak(on: Boolean): Boolean = app.hearthtv.home.speak.SpeakStore.setEnabled(this@MainActivity, on)

        /** The English voices this TV has: [{id, name}]. */
        @JavascriptInterface
        fun msgVoices(): String = app.hearthtv.home.speak.SpeakStore.voices(this@MainActivity)

        @JavascriptInterface
        fun msgVoice(): String = app.hearthtv.home.speak.SpeakStore.voiceId(this@MainActivity)

        @JavascriptInterface
        fun setMsgVoice(id: String): Boolean = app.hearthtv.home.speak.SpeakStore.setVoiceId(this@MainActivity, id)

        /**
         * A look that is a whole page of its own (the three film homes): load it in place of this
         * page. "night" and "classic" are this page's own looks, so they only need it loaded again.
         */
        @JavascriptInterface
        fun openLook(id: String): Boolean {
            val pages = lookPages()
            prefs.edit().putString("look_page", if (id in pages) id else "").apply()
            if (id !in pages) {
                // chosen in the settings over a film home: reloading would only bring the film back
                main.post { if (showingLookPage()) loadHearthPage() else web?.reload() }
                return true
            }
            main.post { web?.loadUrl("http://$OFFLINE_HOST/$id/index.html") }
            return true
        }

        /** Every film look this TV has: [{id, name, sub, source: "built-in"|"installed", version, bytes}]. */
        @JavascriptInterface
        fun looks(): String = try {
            val meta = ThemeStore.installedMeta(ThemeStore.themesDir())
            val a = JSONArray()
            for (id in (builtInLooks + meta.keys).sorted()) {
                val m = meta[id]
                val tidy = id.split('-').joinToString(" ") { it.replaceFirstChar { c -> c.uppercase() } }
                a.put(JSONObject().put("id", id).put("name", m?.optString("name")?.ifBlank { null } ?: tidy)
                    .put("sub", m?.optString("sub") ?: "").put("source", if (m != null) "installed" else "built-in")
                    .put("version", m?.optInt("version", 1) ?: 1)
                    .put("bytes", if (m != null) ThemeStore.dirSize(java.io.File(ThemeStore.themesDir(), id)) else 0L))
            }
            a.toString()
        } catch (e: Exception) { "[]" }

        /** The installed style packs: [{id, name, version, base}], base being a URL the page can load (base + "style.json"). */
        @JavascriptInterface
        fun stylePacks(): String = try { ThemeStore.stylePacks(OFFLINE_HOST) } catch (e: Exception) { "[]" }

        /** The Theme Store catalog (starts a fetch): {state: off|idle|loading|ok|error, error, themes: [...]}. */
        @JavascriptInterface
        fun themeCatalog(): String = try { ThemeStore.fetchCatalog() } catch (e: Exception) { """{"state":"error","error":"bad","themes":[]}""" }

        @JavascriptInterface
        fun themeInstall(id: String): Boolean = try { ThemeStore.install(id) } catch (e: Exception) { false }

        /** {state: idle|downloading|installing|installed|error, progress: 0-100, error, version}. */
        @JavascriptInterface
        fun themeStatus(id: String): String = try { ThemeStore.status(id) } catch (e: Exception) { """{"state":"error","error":"bad"}""" }

        /** Deletes a downloaded theme. If it was the home, Night scenes takes over. {ok, freed}. */
        @JavascriptInterface
        fun themeUninstall(id: String): String = try {
            val freed = ThemeStore.uninstall(id)
            if (prefs.getString("look_page", null) == id) {
                prefs.edit().putString("look_page", "").apply()
                main.post { if (showingLookPage()) loadHearthPage() }
            }
            JSONObject().put("ok", freed >= 0).put("freed", maxOf(freed, 0L)).toString()
        } catch (e: Exception) { """{"ok":false,"freed":0}""" }

        /** {used, free}: bytes the downloaded themes take, and what is left on the TV. */
        @JavascriptInterface
        fun themeStorage(): String = try {
            JSONObject().put("used", ThemeStore.usedBytes()).put("free", ThemeStore.freeBytes()).toString()
        } catch (e: Exception) { """{"used":0,"free":0}""" }

        /** Where a film home finds Home settings on its own, for the layer it shows over itself. */
        @JavascriptInterface
        fun settingsPage(): String {
            val tv = prefs.getString("tv", null)
            return "/tv/index.html?offline=1&overlay=1" + (if (alone()) "&alone=1" else "") +
                (if (tv.isNullOrEmpty()) "" else "&tv=$tv")
        }

        /**
         * Back from a film home to Hearth TV's own page, with Home settings open. A film home's gear
         * does this, so the gear means the same thing whichever look is on.
         */
        @JavascriptInterface
        fun openHomeSettings(): Boolean {
            homeSettingsFromLook()
            return true
        }

        /**
         * The app row the home page last worked out, saved so a film home shows the same apps in the
         * same order. JSON, as the page wrote it; "[]" before the home has ever drawn its row.
         */
        @JavascriptInterface
        fun homeRow(): String = prefs.getString("dock_row", null) ?: "[]"

        /** The home page hands us its app row, for the film homes to read back. */
        @JavascriptInterface
        fun shareDock(json: String) {
            try { JSONArray(json) } catch (e: Exception) { return }   // only ever a JSON list
            prefs.edit().putString("dock_row", json).apply()
        }

        /**
         * The TV's own inputs for Hearth TV's Input menu (#30): every HDMI port and other passthrough
         * input Android lists, with the TV's own name for it (a renamed port, or "HDMI 3 (eARC)" where
         * the maker labels it so) and, behind it, the devices HDMI-CEC found (a console's name). Android
         * has no public way to read ARC or eARC, so that shows only where the TV's own label says it.
         * JSON: [{id, label, type, devices: [..]}]. An empty list means the TV lists none.
         */
        @JavascriptInterface
        fun tvInputs(): String {
            val out = JSONArray()
            val all = passthroughInputs()
            val ports = all.filter { it.parentId == null }
            for (p in ports) {
                val devices = JSONArray()
                all.filter { it.parentId == p.id }.forEach { c -> inputLabel(c)?.let { devices.put(it) } }
                out.put(JSONObject().apply {
                    put("id", p.id)
                    put("label", inputLabel(p) ?: "")
                    put("type", when (p.type) {
                        TvInputInfo.TYPE_HDMI -> "hdmi"
                        TvInputInfo.TYPE_COMPONENT -> "component"
                        TvInputInfo.TYPE_COMPOSITE -> "composite"
                        TvInputInfo.TYPE_DISPLAY_PORT -> "displayport"
                        TvInputInfo.TYPE_VGA -> "vga"
                        TvInputInfo.TYPE_SVIDEO -> "svideo"
                        TvInputInfo.TYPE_SCART -> "scart"
                        TvInputInfo.TYPE_DVI -> "dvi"
                        else -> "other"
                    })
                    put("devices", devices)
                })
            }
            return out.toString()
        }

        /**
         * Switch the TV to one input: Android's passthrough channel for it, which the TV's own input
         * app plays. If nothing on this TV takes that, its input list screen instead (false: neither).
         */
        @JavascriptInterface
        fun openInput(id: String): Boolean {
            if (id.isBlank()) return false
            val view = Intent(Intent.ACTION_VIEW, TvContract.buildChannelUriForPassthroughInput(id))
            if (packageManager.resolveActivity(view, 0) != null) return start(view)
            return inputsIntent()?.let { start(it) } ?: false
        }

        /** The TV's Bluetooth or network settings, for the Input menu (falls back to all Settings). */
        @JavascriptInterface
        fun openSettingsScreen(which: String): Boolean {
            val actions = when (which) {
                "bluetooth" -> listOf(Settings.ACTION_BLUETOOTH_SETTINGS)
                "network" -> listOf(Settings.ACTION_WIFI_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)
                else -> emptyList()
            } + Settings.ACTION_SETTINGS
            val i = actions.asSequence().map { Intent(it) }.firstOrNull { packageManager.resolveActivity(it, 0) != null }
            return i?.let { start(it) } ?: false
        }

        // The saved copy has its own web storage, so the page keeps what it needs offline here.
        @JavascriptInterface
        fun keep(key: String, value: String) {
            getSharedPreferences("page", MODE_PRIVATE).edit().putString(key, value).apply()
        }

        @JavascriptInterface
        fun kept(key: String): String? = getSharedPreferences("page", MODE_PRIVATE).getString(key, null)

        // Home settings, "Your photos": the TV's own file picker, where it has one. Many Android TV
        // and Google TV builds ship without one, and then the page offers a web address instead.
        @JavascriptInterface
        fun canPickPhotos(): Boolean = pickIntent() != null

        @JavascriptInterface
        fun pickPhotos(): Boolean {
            val i = pickIntent() ?: return false
            main.post {
                try {
                    startActivityForResult(i, PICK_PHOTOS)
                } catch (e: Exception) {
                    js("window.tv && tv.photosAdded('[]')")
                }
            }
            return true
        }

        @JavascriptInterface
        fun removePhoto(name: String) {
            photoFile(name)?.delete()
        }

        // Your photos, a Google Photos shared-album link (photos/GooglePhotos.kt)
        @JavascriptInterface
        fun syncGoogleAlbum(link: String): Boolean = app.hearthtv.home.photos.GooglePhotos.start(this@MainActivity, link)

        @JavascriptInterface
        fun googleAlbumStatus(): String = app.hearthtv.home.photos.GooglePhotos.status(this@MainActivity)

        @JavascriptInterface
        fun removeGoogleAlbum() = app.hearthtv.home.photos.GooglePhotos.remove(this@MainActivity)
    }

    // ---------------------------------------------------------------- the household's own photos

    /** Android's "open a document" screen, else any app that hands out pictures. Null: none. */
    private fun pickIntent(): Intent? {
        val open = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/jpeg", "image/png", "image/webp"))
        if (packageManager.resolveActivity(open, 0) != null) return open
        val get = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        return if (packageManager.resolveActivity(get, 0) != null) get else null
    }

    private val photoDir get() = java.io.File(filesDir, "photos").apply { mkdirs() }

    /** Only names this app made (letters, numbers, dashes, .jpg), so a page cannot reach other files. */
    private fun photoFile(name: String): java.io.File? {
        if (!Regex("[A-Za-z0-9_-]{1,64}\\.jpg").matches(name)) return null
        return java.io.File(photoDir, name).takeIf { it.isFile }
    }

    // The framework's own result callback (this app has no AndroidX, so no result API).
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != PICK_PHOTOS) return
        val uris = mutableListOf<android.net.Uri>()
        if (resultCode == RESULT_OK && data != null) {
            data.clipData?.let { c -> for (k in 0 until c.itemCount) uris.add(c.getItemAt(k).uri) }
            if (uris.isEmpty()) data.data?.let { uris.add(it) }
        }
        io.execute {
            val names = JSONArray()
            for (u in uris.take(20)) copyPhoto(u)?.let { names.put(it) }
            main.post { js("window.tv && tv.photosAdded(" + JSONObject.quote(names.toString()) + ")") }
        }
    }

    /**
     * One chosen photo, copied into the app: turned the right way up (the camera's EXIF note) and made
     * no bigger than it needs to be to fill a 1920x1080 screen, as a JPEG. Returns its file name.
     */
    private fun copyPhoto(uri: android.net.Uri): String? {
        try {
            val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
            contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it, null, bounds) }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= 1920 && bounds.outHeight / (sample * 2) >= 1080) sample *= 2
            val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
            val raw = contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it, null, opts) } ?: return null
            val turn = try {
                contentResolver.openInputStream(uri)?.use {
                    val exif = if (Build.VERSION.SDK_INT >= 24) android.media.ExifInterface(it) else {
                        // Android 6: ExifInterface only reads a file path, so use a short lived copy
                        val tmp = java.io.File.createTempFile("exif", ".jpg", cacheDir)
                        try { tmp.outputStream().use { o -> it.copyTo(o) }; android.media.ExifInterface(tmp.path) } finally { tmp.delete() }
                    }
                    when (exif.getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1)) {
                        6 -> 90f; 3 -> 180f; 8 -> 270f; else -> 0f
                    }
                } ?: 0f
            } catch (e: Exception) { 0f }
            val w = if (turn == 90f || turn == 270f) raw.height else raw.width
            val h = if (turn == 90f || turn == 270f) raw.width else raw.height
            val scale = minOf(1f, maxOf(1920f / w, 1080f / h))
            val m = android.graphics.Matrix().apply { postRotate(turn); postScale(scale, scale) }
            val bmp = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, m, true)
            val name = "p" + System.currentTimeMillis().toString(36) + "-" + (1000 + (Math.random() * 9000).toInt()) + ".jpg"
            java.io.File(photoDir, name).outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 88, it) }
            if (bmp !== raw) bmp.recycle()
            raw.recycle()
            return name
        } catch (e: Exception) {
            return null   // not a picture, or the drive went away: skipped
        }
    }

    /**
     * An input list screen, if this TV has one. Makers name it differently, so each guess is checked
     * with resolveActivity: a wrong guess is skipped and, with none left, the Input button is hidden.
     */
    private fun inputsIntent(): Intent? = INPUT_ACTIONS.asSequence()
        .map { Intent(it) }
        .firstOrNull { packageManager.resolveActivity(it, 0) != null }

    /** HDMI and the other passthrough inputs Android lists, minus any the TV's owner hid. */
    private fun passthroughInputs(): List<TvInputInfo> = try {
        val tim = getSystemService(TV_INPUT_SERVICE) as? TvInputManager
        tim?.tvInputList.orEmpty().filter { it.isPassthroughInput && (Build.VERSION.SDK_INT < 24 || !it.isHidden(this)) }
    } catch (e: Exception) {
        emptyList()
    }

    /** The name the TV gives an input: the one its owner set, else the TV's own. */
    private fun inputLabel(i: TvInputInfo): String? = try {
        ((if (Build.VERSION.SDK_INT >= 24) i.loadCustomLabel(this) else null) ?: i.loadLabel(this))?.toString()?.trim()?.takeIf { it.isNotEmpty() }
    } catch (e: Exception) {
        null
    }


    /**
     * Resets the TV's idle timer, so the short screen timeout just set is the one that counts: the
     * power manager only re-reads it when user activity comes in. userActivity() is hidden from
     * the SDK, so it is called by reflection.
     */
    private fun resetIdleTimer() {
        val pm = getSystemService(android.os.PowerManager::class.java) ?: return
        try {
            pm.javaClass.getMethod("userActivity", java.lang.Long.TYPE, java.lang.Boolean.TYPE)
                .invoke(pm, android.os.SystemClock.uptimeMillis(), false)
        } catch (e: Exception) {
            android.util.Log.w("Hearth TV", "userActivity refused: " + e)
        }
    }

    /**
     * Whether the button can work here: apply.sh granted "modify system settings", and the TV has a
     * screensaver switched on whose app is installed and enabled. Without one, a short timeout
     * only puts the TV to sleep (apply.sh switches Google TV's ambient mode off unless KEEP_AMBIENT=1).
     */
    private fun screensaverReady(): Boolean {
        if (!Settings.System.canWrite(this)) return false
        val cr = contentResolver
        if (Settings.Secure.getInt(cr, "screensaver_enabled", 1) == 0) return false
        val dream = Settings.Secure.getString(cr, "screensaver_components")
            ?.split(",")?.firstOrNull()?.let { android.content.ComponentName.unflattenFromString(it) }
            ?: return false
        return try {
            packageManager.getApplicationInfo(dream.packageName, 0).enabled
        } catch (e: Exception) {
            false
        }
    }

    /**
     * Asks the TV to start its own screensaver. Only the system may start a dream on this build
     * (WRITE_DREAM_STATE is signature only, and even `cmd dreams` wants root), so the screen
     * timeout is cut to a few seconds for a moment and the idle timer reset again and again: the
     * TV then naps by itself and Ambient mode (the Google Photos albums) comes up. The timeout goes
     * back the moment this activity pauses, which is what the screensaver covering it does.
     *
     * The timeout kept to put back is the one the TV had before the first press: a second press
     * while the TV is already napping must never save the five seconds it is set to, or the TV
     * would keep five seconds for good (seen on a Thomson).
     */
    private fun startAmbientNow(): Boolean {
        val now = try {
            Settings.System.getInt(contentResolver, Settings.System.SCREEN_OFF_TIMEOUT)
        } catch (e: Exception) {
            return false
        }
        pressPending = true
        if (prefs.getInt("timeout_saved", -1) <= 0) {
            prefs.edit().putInt("timeout_saved", if (now > SHORT_MS) now else AMBIENT_RESTORE_MS).apply()
        }
        return try {
            Settings.System.putInt(contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, AMBIENT_DELAY_MS)
            android.util.Log.i("Hearth TV", "screensaver: timeout " + now + " -> " + AMBIENT_DELAY_MS)
            main.removeCallbacks(idleTick)
            idleShots = 0
            main.postDelayed(idleTick, 700)
            main.postDelayed({ restoreTimeout() }, AMBIENT_WINDOW_MS)
            true
        } catch (e: Exception) {
            android.util.Log.w("Hearth TV", "screensaver refused: " + e)
            restoreTimeout()
            false
        }
    }

    /** Puts back the screen timeout the TV had before the screensaver button shortened it. */
    private fun restoreTimeout(dream: Boolean = false) {
        val saved = prefs.getInt("timeout_saved", -1)
        if (saved <= 0) return
        val pressed = pressPending
        pressPending = false
        prefs.edit().remove("timeout_saved").apply()
        main.removeCallbacks(idleTick)
        val back = if (saved > SHORT_MS) saved else AMBIENT_RESTORE_MS
        android.util.Log.i("Hearth TV", "screensaver: timeout back to " + back + (if (dream) " (dream up)" else " (deadline)"))
        if (pressed && !dream) js("window.tv && window.tv.noDream && window.tv.noDream()")   // the TV refused
        try { Settings.System.putInt(contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, back) } catch (e: Exception) {}
    }

    // Holds the short timeout in place and nudges the idle timer until the TV naps by itself: the
    // power manager may keep the old value for a moment, and it only re-reads it on user activity.
    private var pressPending = false
    private var idleShots = 0
    private val idleTick = object : Runnable {
        override fun run() {
            if (prefs.getInt("timeout_saved", -1) <= 0) return
            try {
                if (Settings.System.getInt(contentResolver, Settings.System.SCREEN_OFF_TIMEOUT) != AMBIENT_DELAY_MS) {
                    Settings.System.putInt(contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, AMBIENT_DELAY_MS)
                }
            } catch (e: Exception) {}
            resetIdleTimer()
            if (++idleShots < 40) main.postDelayed(this, 600)
        }
    }

    private fun hasPackage(pkg: String): Boolean = try {
        packageManager.getApplicationInfo(pkg, 0).enabled
    } catch (e: Exception) {
        false
    }


    // While the screensaver button has the timeout cut short, the real one is the one kept to put back.
    private fun idleMinutes(): Int {
        val kept = prefs.getInt("timeout_saved", -1)
        val ms = if (kept > 0) kept else Settings.System.getInt(contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, 600_000)
        return maxOf(1, ms / 60_000)
    }

    private fun setIdleMinutes(minutes: Int): Boolean = try {
        val ms = minutes.coerceIn(1, 240) * 60_000
        if (prefs.getInt("timeout_saved", -1) > 0) prefs.edit().putInt("timeout_saved", ms).apply()
        else Settings.System.putInt(contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, ms)
        true
    } catch (e: Exception) {
        android.util.Log.w("Hearth TV", "idle time refused: " + e)
        false
    }

    // Android's sleep_timeout: sleep this long after the last press, never while a film holds the screen on.
    private fun sleepHours(): Int {
        val ms = Settings.Secure.getInt(contentResolver, "sleep_timeout", -1)
        return if (ms <= 0) 0 else maxOf(1, ms / 3_600_000)
    }

    private fun setSleepHours(hours: Int): Boolean = try {
        Settings.Secure.putInt(contentResolver, "sleep_timeout", if (hours <= 0) -1 else hours.coerceAtMost(24) * 3_600_000)
        true
    } catch (e: Exception) {
        android.util.Log.w("Hearth TV", "sleep time refused: " + e)
        false
    }

    @Volatile private var appCache: List<Pair<ResolveInfo, String>>? = null

    /** The TV's apps with their labels. Cached: reading labels for 30 apps is slow on this TV. */
    private fun tvApps(): List<ResolveInfo> = appList().map { it.first }

    private fun appList(): List<Pair<ResolveInfo, String>> = appCache ?: synchronized(this) {
        appCache ?: run {
            val q = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
            packageManager.queryIntentActivities(q, 0)
                .filter { it.activityInfo.packageName != packageName }
                .distinctBy { it.activityInfo.packageName }
                .map { it to it.loadLabel(packageManager).toString() }
                .sortedBy { it.second.lowercase() }
                .also { appCache = it }
        }
    }

    /** Builds the app list and every banner ahead of time, so the page never waits for them. */
    private fun warmApps() {
        appCache = null
        appList().forEach { bannerImage(it.first.activityInfo.packageName) }
    }

    /** The app's TV banner as a JPEG: memory, then disk, then drawn fresh. */
    private fun bannerImage(pkg: String): ByteArray? {
        banners[pkg]?.let { return it }
        val ri = tvApps().firstOrNull { it.activityInfo.packageName == pkg } ?: return null
        val version = try { packageManager.getPackageInfo(pkg, 0).lastUpdateTime } catch (e: Exception) { 0L }
        val file = java.io.File(java.io.File(filesDir, "banners").apply { mkdirs() }, "$pkg-$version-v3.jpg")
        val bytes = if (file.exists()) file.readBytes() else bannerBytes(ri)?.also { file.writeBytes(it) }
        if (bytes != null) banners[pkg] = bytes
        return bytes
    }

    // ------------------------------------------------------------ Watch Next (keep watching with no computer)

    private val WATCH_NEXT = android.net.Uri.parse("content://android.media.tv/watch_next_program")
    private val READ_TV = "android.permission.READ_TV_LISTINGS"
    /** The picture addresses the Watch Next list gave us: the only ones the art route will fetch. */
    private val watchNextArtSeen = java.util.Collections.synchronizedSet(HashSet<String>())

    /** Asks once. Without it Android answers the Watch Next query with nothing. */
    private fun askWatchNextPermission() {
        if (checkSelfPermission(READ_TV) == PackageManager.PERMISSION_GRANTED) return
        if (prefs.getBoolean("askedWatchNext", false)) return
        prefs.edit().putBoolean("askedWatchNext", true).apply()
        try { requestPermissions(arrayOf(READ_TV), 77) } catch (e: Exception) {}
    }

    private fun readWatchNext(): JSONArray {
        val out = JSONArray()
        if (checkSelfPermission(READ_TV) != PackageManager.PERMISSION_GRANTED) {
            android.util.Log.i("Hearth TV", "watch next: not allowed to read the TV listings yet")
            return out
        }
        // every row the query gave, counted before the caps below, for the diagnostic line at the end
        val rowsByApp = HashMap<String, Int>()
        var rows = 0
        try {
            val cols = arrayOf("_id", "package_name", "title", "episode_title", "season_display_number",
                "episode_display_number", "poster_art_uri", "thumbnail_uri", "last_playback_position_millis",
                "duration_millis", "last_engagement_time_utc_millis")
            contentResolver.query(WATCH_NEXT, cols, null, null, "last_engagement_time_utc_millis DESC")?.use { c ->
                val perApp = HashMap<String, Int>()
                if (c.moveToFirst()) {
                    do {
                        rows++
                        val app = c.getString(1) ?: "(no package)"
                        rowsByApp[app] = (rowsByApp[app] ?: 0) + 1
                    } while (c.moveToNext())
                }
                c.moveToPosition(-1)   // back before the first row, for the loop below
                while (c.moveToNext() && out.length() < 12) {
                    val pkg = c.getString(1) ?: continue
                    if (pkg == packageName) continue
                    val n = (perApp[pkg] ?: 0) + 1
                    if (n > 4) continue
                    perApp[pkg] = n
                    val art = c.getString(7)?.takeIf { it.isNotBlank() } ?: c.getString(6)?.takeIf { it.isNotBlank() }
                    if (art != null) watchNextArtSeen.add(art)
                    val label = try {
                        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
                    } catch (e: Exception) { pkg }
                    val pos = c.getLong(8)
                    val dur = c.getLong(9)
                    out.put(JSONObject().apply {
                        put("id", c.getLong(0).toString())
                        put("wn", true)
                        put("title", c.getString(2) ?: label)
                        put("episode_title", c.getString(3) ?: "")
                        put("season", c.getString(4) ?: "")
                        put("episode", c.getString(5) ?: "")
                        if (art != null) put("backdrop", "http://tvos.invalid/art/" + android.util.Base64.encodeToString(
                            art.toByteArray(), android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING))
                        if (dur > 0 && pos > 0) put("progress", (pos.toDouble() / dur).coerceIn(0.0, 1.0))
                        put("app", JSONObject().put("package", pkg).put("name", label))
                        // for the bridge (POST /api/watch-next): which app, and when it was last watched,
                        // to name a play the app itself gave no title for (Netflix, issue #23)
                        put("package", pkg)
                        put("engaged", c.getLong(10))
                    })
                }
            }
        } catch (e: Exception) {
            // no provider or no permission: an empty row, never a crash
        }
        // Only package names and counts, never titles: says whether the list holds other apps' rows
        val byApp = rowsByApp.entries.sortedByDescending { it.value }.joinToString(", ") { "${it.key} x${it.value}" }
        android.util.Log.i("Hearth TV", "watch next: $rows rows" + (if (byApp.isEmpty()) "" else " from $byApp"))
        return out
    }

    private fun openWatchNextItem(id: String): Boolean {
        if (!Regex("[0-9]{1,18}").matches(id)) return false
        try {
            val cols = arrayOf("package_name", "intent_uri")
            val uri = android.content.ContentUris.withAppendedId(WATCH_NEXT, id.toLong())
            contentResolver.query(uri, cols, null, null, null)?.use { c ->
                if (!c.moveToFirst()) return false
                val pkg = c.getString(0) ?: return false
                val raw = c.getString(1)
                if (raw != null) {
                    try {
                        val i = Intent.parseUri(raw, Intent.URI_INTENT_SCHEME)
                        // only ever open something in the app that owns the item
                        if (i.component != null && i.component!!.packageName != pkg) i.component = null
                        i.`package` = pkg
                        i.selector = null
                        if (i.resolveActivity(packageManager) != null && start(i)) return true
                    } catch (e: Exception) {}
                }
                return launchPackage(pkg)
            }
        } catch (e: Exception) {}
        return false
    }

    /** The picture behind a Watch Next card: a web address or a content address the page cannot read itself. */
    private fun watchNextArt(token: String): ByteArray? {
        return try {
            val raw = String(android.util.Base64.decode(token, android.util.Base64.URL_SAFE))
            if (raw !in watchNextArtSeen) return null
            val u = android.net.Uri.parse(raw)
            when (u.scheme) {
                "http", "https" -> {
                    val c = URL(raw).openConnection() as HttpURLConnection
                    c.connectTimeout = 6000; c.readTimeout = 8000
                    c.inputStream.use { it.readBytes() }
                }
                "content", "android.resource" -> contentResolver.openInputStream(u)?.use { it.readBytes() }
                else -> null
            }
        } catch (e: Exception) { null }
    }

    private fun launchPackage(pkg: String): Boolean {
        val i = packageManager.getLeanbackLaunchIntentForPackage(pkg)
            ?: packageManager.getLaunchIntentForPackage(pkg)
            ?: return false
        return start(i)
    }

    private fun start(i: Intent): Boolean = try {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        main.post { startActivity(i) }
        true
    } catch (e: Exception) {
        false
    }

    /** An app's drawable at the highest density it ships (null if it has none we can read). */
    private fun sharp(pkg: String, res: Int): android.graphics.drawable.Drawable? {
        if (res == 0) return null
        return try {
            packageManager.getResourcesForApplication(pkg).getDrawableForDensity(res, DisplayMetrics.DENSITY_XXXHIGH, null)
        } catch (e: Exception) { null }
    }

    private fun bannerBytes(ri: ResolveInfo): ByteArray? {
        val banner = sharp(ri.activityInfo.packageName, ri.activityInfo.bannerResource)
            ?: ri.activityInfo.loadBanner(packageManager)
            ?: ri.activityInfo.applicationInfo.loadBanner(packageManager)
        val bmp = Bitmap.createBitmap(640, 360, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(FLAP)
        if (banner != null) {
            banner.setBounds(0, 0, 640, 360)
            banner.draw(c)
        } else {
            iconTile(sharp(ri.activityInfo.packageName, ri.activityInfo.iconResource) ?: ri.loadIcon(packageManager), c)
        }
        return ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.JPEG, 90, it); bmp.recycle() }.toByteArray()
    }

    /**
     * Apps with no TV banner still get a full-bleed tile, so the grid reads as one design: the
     * icon's own background fills the tile and its logo sits in the middle.
     */
    private fun iconTile(icon: Drawable, c: Canvas) {
        // the icon as a plain square, without the launcher's round mask
        val n = 432
        val sq = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888)
        val sc = Canvas(sq)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && icon is android.graphics.drawable.AdaptiveIconDrawable) {
            icon.background?.apply { setBounds(0, 0, n, n); draw(sc) }
            icon.foreground?.apply { setBounds(0, 0, n, n); draw(sc) }
        } else {
            icon.setBounds(0, 0, n, n)
            icon.draw(sc)
        }
        // find the logo: everything that differs from the icon's edge colour
        val edge = sq.getPixel(2, n / 2)
        var l = n; var t = n; var r = 0; var b = 0
        for (y in 0 until n step 2) for (x in 0 until n step 2) {
            val px = sq.getPixel(x, y)
            val d = Math.abs(Color.red(px) - Color.red(edge)) + Math.abs(Color.green(px) - Color.green(edge)) +
                Math.abs(Color.blue(px) - Color.blue(edge))
            if (d > 60 && Color.alpha(px) > 128) { l = minOf(l, x); t = minOf(t, y); r = maxOf(r, x); b = maxOf(b, y) }
        }
        if (r <= l || b <= t) { l = n / 4; t = n / 4; r = n * 3 / 4; b = n * 3 / 4 }
        // every logo about the same size: 150 px tall at most, 440 px wide at most
        val s = minOf(150f / (b - t), 440f / (r - l)).coerceIn(0.5f, 3f)
        val size = (n * s).toInt()
        val left = (320 - (l + r) / 2f * s).toInt()
        val top = (180 - (t + b) / 2f * s).toInt()
        // fill any gap with the icon's own edge colour, stretched, so the tile has no join
        c.drawColor(edge)
        val p = android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG)
        val rect = { a: Int, bb: Int, cc: Int, dd: Int -> android.graphics.Rect(a, bb, cc, dd) }
        if (left > 0) c.drawBitmap(sq, rect(1, 0, 2, n), rect(0, top, left, top + size), p)
        if (left + size < 640) c.drawBitmap(sq, rect(n - 2, 0, n - 1, n), rect(left + size, top, 640, top + size), p)
        if (top > 0) c.drawBitmap(sq, rect(0, 1, n, 2), rect(left, 0, left + size, top), p)
        if (top + size < 360) c.drawBitmap(sq, rect(0, n - 2, n, n - 1), rect(left, top + size, left + size, 360), p)
        c.drawBitmap(sq, null, rect(left, top, left + size, top + size), p)
        sq.recycle()
    }

    /** The app's square icon as a PNG, for the small badge on Keep watching tiles. */
    private fun iconImage(pkg: String): ByteArray? {
        icons[pkg]?.let { return it }
        val ri = tvApps().firstOrNull { it.activityInfo.packageName == pkg }
        // At 256 px from the sharpest icon the app ships: at the TV's own xhdpi most icons are 96 px
        // and looked soft on a big 4K screen (issue #17).
        val d = ri?.let { sharp(pkg, it.activityInfo.iconResource) } ?: ri?.loadIcon(packageManager)
            ?: try { packageManager.getApplicationIcon(pkg) } catch (e: Exception) { return null }
        val bmp = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888)
        d.setBounds(0, 0, 256, 256)
        d.draw(Canvas(bmp))
        val bytes = ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.PNG, 100, it); bmp.recycle() }.toByteArray()
        icons[pkg] = bytes
        return bytes
    }

    // ---------------------------------------------------------------- never stuck: the native grid

    private fun showFallback() {
        if (fallback != null) return
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()

        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(48), px(28), px(48), px(28))
        }
        column.addView(TextView(this).apply {
            text = "Home"
            setTextColor(CREAM)
            textSize = 34f
            typeface = Typeface.create("sans-serif-condensed", Typeface.BOLD)
        })
        column.addView(TextView(this).apply {
            text = "The bridge isn't answering, so shows and picks are hidden. Your apps still work."
            setTextColor(CREAM_2)
            textSize = 17f
            setPadding(0, px(4), 0, px(18))
        })
        val grid = GridLayout(this).apply { columnCount = 5 }
        val tiles = tvApps().map { ri -> ri.activityInfo.packageName to ri } + listOf("settings" to null)
        for ((pkg, ri) in tiles) {
            val tile = FrameLayout(this).apply {
                isFocusable = true
                isClickable = true
                background = GradientDrawable().apply { setColor(FLAP); cornerRadius = px(4).toFloat() }
                foreground = GradientDrawable().apply { cornerRadius = px(6).toFloat() }
                setOnFocusChangeListener { v, has ->
                    v.animate().scaleX(if (has) 1.08f else 1f).scaleY(if (has) 1.08f else 1f).setDuration(150).start()
                    (v.foreground as GradientDrawable).setStroke(if (has) px(3) else 0, AMBER)
                    v.elevation = if (has) px(8).toFloat() else 0f
                }
                setOnClickListener { if (ri == null) start(Intent(Settings.ACTION_SETTINGS)) else launchPackage(pkg) }
            }
            if (ri != null) {
                tile.addView(ImageView(this).apply {
                    val ai = ri.activityInfo
                    val b = ai.loadBanner(packageManager) ?: ai.applicationInfo.loadBanner(packageManager)
                    if (b != null) {
                        setImageDrawable(b); scaleType = ImageView.ScaleType.CENTER_CROP
                    } else {
                        setImageDrawable(ri.loadIcon(packageManager)); scaleType = ImageView.ScaleType.CENTER_INSIDE
                        setPadding(px(30), px(18), px(30), px(30))
                    }
                }, MATCH)
                if (ri.activityInfo.loadBanner(packageManager) == null && ri.activityInfo.applicationInfo.loadBanner(packageManager) == null) {
                    tile.addView(label(ri.loadLabel(packageManager).toString(), px(8)))
                }
            } else {
                tile.addView(label("Settings", px(8)))
            }
            grid.addView(tile, GridLayout.LayoutParams().apply {
                width = px(160); height = px(90)
                setMargins(px(9), px(9), px(9), px(9))
            })
        }
        column.addView(grid)
        val scroll = ScrollView(this).apply { isFillViewport = true; addView(column) }
        fallback = scroll
        root.addView(scroll, MATCH)
        grid.getChildAt(0)?.requestFocus()
    }

    private fun label(text: String, pad: Int) = TextView(this).apply {
        this.text = text
        setTextColor(CREAM)
        textSize = 15f
        gravity = Gravity.BOTTOM or Gravity.START
        setPadding(pad, pad, pad, pad)
        layoutParams = FrameLayout.LayoutParams(MATCH_W, MATCH_W)
    }

    private fun removeFallback() {
        fallback?.let { root.removeView(it) }
        fallback = null
    }

    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.decorView.windowInsetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                View.SYSTEM_UI_FLAG_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            )
        }
    }

    companion object {
        /** A TV's name, as apply.sh passes it: small letters, digits and dashes. */
        private val TV_NAME = Regex("[a-z0-9-]{1,32}")

        private val INPUT_ACTIONS = listOf(
            "android.settings.TV_INPUT_SETTINGS",           // some Android TV builds
            "com.android.tv.action.VIEW_INPUTS",            // the Live Channels input picker
            "com.google.android.tv.action.VIEW_INPUTS",
            "android.media.tv.action.SETUP_INPUTS"          // the system list of TV inputs
        )
        private const val RETRY_MS = 15_000L
        private const val OFFLINE_RETRY_MS = 60_000L   // looking for the bridge while the saved copy shows
        private const val OFFLINE_HOST = "home.tvos.invalid"
        private const val BUNDLED = "www/tv"   // the built-in copy, in the app's assets
        private const val SLOW_MS = 2_500L
        private const val PICK_PHOTOS = 41
        // The screensaver: Google TV's Ambient mode settings (source and the Google Photos albums),
        // the short screen timeout the home sets for a moment, and what to put back afterwards.
        private const val AMBIENT_SETTINGS = "dreamx.two.panel.SETTINGS"
        private const val AMBIENT_DELAY_MS = 5000
        private const val SHORT_MS = 15_000
        private const val AMBIENT_RESTORE_MS = 600_000
        private const val AMBIENT_WINDOW_MS = 25_000L
        private const val MATCH_W = ViewGroup.LayoutParams.MATCH_PARENT
        private val MATCH = FrameLayout.LayoutParams(MATCH_W, MATCH_W)
        private val GROUND = Color.parseColor("#0D1E19")
        private val FLAP = Color.parseColor("#131614")
        private val CREAM = Color.parseColor("#F2EAD8")
        private val CREAM_2 = Color.parseColor("#BDB6A7")
        private val AMBER = Color.parseColor("#FFB52E")
    }
}
