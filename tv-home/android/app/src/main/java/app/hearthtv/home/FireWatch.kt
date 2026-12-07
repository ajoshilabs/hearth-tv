package app.hearthtv.home

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.os.Bundle
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * The Home button watch. The TV's own home stays installed and switched on (switching it off can
 * leave a Google TV in a boot loop, see README "If your TV loops after a restart"), so on many TVs
 * the Home key, and the TV at power on, still open that home. This watcher sees the TV's own home
 * come on screen and puts Hearth TV back on top. The TV's home flashes up for a moment; without
 * root that is as good as Android allows.
 *
 * - Fire TV: Amazon's TVs start Amazon's launcher from the Home key by name.
 * - Google TV and Android TV: the Google home outranks the default-home setting.
 *
 * Off until a computer switches it on over ADB (tv-home/tools/apply.sh, or guest-tv's
 * `tools/tv_app.py home`). They also grant WRITE_SECURE_SETTINGS, because Android drops the
 * watcher whenever the app is stopped or updated: with that grant the app puts it back by itself
 * (at start, after an update, after a reboot). The undo takes both away. It only sees which window
 * came forward and reads no screen content.
 *
 * If Hearth TV itself keeps crashing (CrashGuard), the watch stands aside and leaves the TV's own
 * home on screen, so a broken Hearth TV can never hold the TV in a loop.
 */
class FireWatch : AccessibilityService() {
    private var last = 0L
    private val handler = Handler(Looper.getMainLooper())
    /** True while the latest window change this service saw was the TV's own home (events only, no screen reading). */
    private var stockInFront = false
    private var recheckPending = false
    private val recheck = Runnable {
        recheckPending = false
        if (stockInFront && !CrashGuard.standingAside(this)) bringBack()
    }

    override fun onInterrupt() {}

    override fun onServiceConnected() {
        connected = true
        instance = this
        homeClasses = homeActivitiesOf(this)
        Log.i("hearthtv.firewatch", "the Home button watch is connected")
        // The TV's own home can come up before this service is bound, and then its window event is
        // never seen (issue #44: Amazon's home sat on screen about 30 s at boot). The service has no
        // permission to read windows (that would be reading the screen), so it goes by the clock
        // instead: bound in the first minutes after a restart, nothing but the TV's own home can be
        // in front, so Hearth TV goes on top once. Fire OS only: a Google TV can start on an HDMI
        // input or live TV, and that must never be covered.
        if (android.os.Build.MANUFACTURER.equals("Amazon", ignoreCase = true) &&
            SystemClock.elapsedRealtime() < BOOT_WINDOW_MS && !CrashGuard.standingAside(this)) {
            Log.i("hearthtv.firewatch", "bound just after a restart: putting Hearth TV in front")
            runCatching { startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }

    override fun onUnbind(intent: Intent?): Boolean {
        connected = false
        if (instance === this) instance = null
        handler.removeCallbacks(recheck)
        recheckPending = false
        return super.onUnbind(intent)
    }

    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        if (e.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        stockInFront = isStockHome(e.packageName?.toString(), e.className?.toString())
        if (!stockInFront) return
        if (CrashGuard.standingAside(this)) return
        val wait = DEBOUNCE_MS - (System.currentTimeMillis() - last)
        if (wait > 0) {
            // Skipped as a repeat press. Some Google TVs (seen on a Xiaomi) keep the Google home as the
            // resolved home, so quick Home presses can leave it in front with no further window event
            // (issue #54): look once more when the debounce ends. One re-check at most, never a loop.
            if (!recheckPending) {
                recheckPending = true
                handler.postDelayed(recheck, wait + 50)
            }
            return
        }
        bringBack()
    }

    private fun bringBack() {
        last = System.currentTimeMillis()
        runCatching { startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    /** After an update or a reboot: put the watcher back if it was switched on. */
    class Restore : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            if (i.action == Intent.ACTION_MY_PACKAGE_REPLACED) CrashGuard.reset(c)   // a new version gets a fresh try
            runCatching { ensure(c) }
            runCatching { app.hearthtv.home.msg.MessageService.start(c) }   // listen again after a restart or an update
        }
    }

    companion object {
        /** Set while Android has this service bound. */
        @Volatile var connected = false
        /** The bound instance, while there is one - so [sendGlobalKey] has something to call. */
        @Volatile private var instance: FireWatch? = null
        private const val DEBOUNCE_MS = 1200L   // one jump per press, not one per event
        private const val BOOT_WINDOW_MS = 2 * 60_000L

        /**
         * The phone remote (RemoteServer.kt / MainActivity.sendKey): a D-pad or Back key, sent so it
         * reaches whatever is actually in front right now - Netflix, YouTube, anything - the same way
         * the real remote does. `AccessibilityService.performGlobalAction` has always worked this way
         * for Back and Home ("regardless of the current application", per Android's own docs); Android
         * 13 (API 33) extended it with the D-pad actions used here. This needs no permission beyond the
         * Home button watch already being switched on (apply.sh does this on every TV already, so there
         * is nothing extra to set up) - and unlike `INJECT_EVENTS`, no TV has been seen refusing it.
         * False if this service is not bound, the key has no global action, or the platform is too old
         * (API < 33): the caller falls back to driving only this app's own screen.
         */
        fun sendGlobalKey(code: Int): Boolean {
            if (android.os.Build.VERSION.SDK_INT < 33) return false
            val svc = instance ?: return false
            val action = when (code) {
                KeyEvent.KEYCODE_DPAD_UP -> AccessibilityService.GLOBAL_ACTION_DPAD_UP
                KeyEvent.KEYCODE_DPAD_DOWN -> AccessibilityService.GLOBAL_ACTION_DPAD_DOWN
                KeyEvent.KEYCODE_DPAD_LEFT -> AccessibilityService.GLOBAL_ACTION_DPAD_LEFT
                KeyEvent.KEYCODE_DPAD_RIGHT -> AccessibilityService.GLOBAL_ACTION_DPAD_RIGHT
                KeyEvent.KEYCODE_DPAD_CENTER -> AccessibilityService.GLOBAL_ACTION_DPAD_CENTER
                KeyEvent.KEYCODE_BACK -> AccessibilityService.GLOBAL_ACTION_BACK
                else -> return false
            }
            return runCatching { svc.performGlobalAction(action) }.getOrDefault(false)
        }

        /**
         * The phone remote's power button. There is no public API for a third-party app to actually
         * switch the TV off or on (that needs `android.permission.DEVICE_POWER`, signature-only, the
         * same story as INJECT_EVENTS) - `GLOBAL_ACTION_LOCK_SCREEN` (API 28+) is the one thing a
         * bound accessibility service can do that other TV launchers already use as a standby
         * substitute, with real reports of it putting the panel into standby on at least one TV. One
         * button, like the one on a real remote: it is a toggle, not a separate "on" and "off". Waking
         * the TV back up over the network depends on this app's own process still being reachable once
         * the TV is fully asleep, which standby itself may or may not allow - worth confirming on the
         * real TV in both directions.
         */
        fun sendPowerToggle(): Boolean {
            if (android.os.Build.VERSION.SDK_INT < 28) return false
            val svc = instance ?: return false
            return runCatching { svc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN) }.getOrDefault(false)
        }

        /**
         * The phone remote's voice/search box (docs/PHONE-REMOTE-PLAN.md): types [text] into whichever
         * field currently has input focus, in any app - a Netflix search box, a YouTube one, anything
         * a cursor could already be sitting in. Found with `findFocus(FOCUS_INPUT)`, the same lookup
         * Android's own accessibility tools use, and set with the standard `ACTION_SET_TEXT`, so this
         * behaves exactly like the app's own field accepting typed text - no key-by-key simulation,
         * no INJECT_EVENTS needed. False if nothing is focused (nothing to type into) or the field
         * refuses the action (not every view honours it).
         */
        fun setFocusedText(text: String): Boolean {
            val svc = instance ?: return false
            val node = runCatching { svc.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) }.getOrNull() ?: return false
            return runCatching {
                val args = Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
                }
                node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            }.getOrDefault(false)
        }

        /**
         * The watch listed as on in Settings but not bound (what a force-stop leaves behind, the same
         * blind spot as issue #37): take it out of the list and put it back so Android binds it.
         * Call a few seconds after the app starts, once Android has had its chance to bind it itself.
         */
        fun rebindIfUnbound(c: Context) {
            if (connected) return
            if (c.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") != PackageManager.PERMISSION_GRANTED) return
            Thread {
                runCatching {
                    val cr = c.contentResolver
                    val me = "${c.packageName}/${FireWatch::class.java.name}"
                    val list = (Settings.Secure.getString(cr, "enabled_accessibility_services") ?: "").split(':').filter { it.isNotEmpty() && it != "null" }
                    if (list.none { it == me || it == "${c.packageName}/.FireWatch" } || connected) return@runCatching
                    Log.i("hearthtv.firewatch", "listed but not bound: rebinding the Home button watch")
                    val rest = list.filter { it != me && it != "${c.packageName}/.FireWatch" }
                    Settings.Secure.putString(cr, "enabled_accessibility_services", rest.joinToString(":"))
                    Thread.sleep(2000)
                    Settings.Secure.putString(cr, "enabled_accessibility_services", (rest + me).joinToString(":"))
                }
            }.start()
        }

        const val AMAZON_HOME = "com.amazon.tv.launcher"
        const val GOOGLE_TV_HOME = "com.google.android.apps.tv.launcherx"
        const val ANDROID_TV_HOME = "com.google.android.tvlauncher"
        private val STOCK_HOMES = listOf(AMAZON_HOME, GOOGLE_TV_HOME, ANDROID_TV_HOME)

        /** The activities of the Google homes that the TV itself lists as a HOME screen (read when the service binds). */
        @Volatile var homeClasses: Set<String> = emptySet()

        /**
         * Google TV's home is not always `.home.HomeActivity`: a TCL on Android TV 11 starts
         * `.home.VanillaModeHomeActivity` (issue #51). Whatever the package declares as a HOME
         * activity is the home; its profile, account and setup screens are not HOME activities.
         */
        fun homeActivitiesOf(c: Context): Set<String> = runCatching {
            val q = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
            c.packageManager.queryIntentActivities(q, 0)
                .filter { it.activityInfo.packageName == GOOGLE_TV_HOME || it.activityInfo.packageName == ANDROID_TV_HOME }
                .map { it.activityInfo.name }.toSet()
        }.getOrDefault(emptySet())

        /**
         * The TV's own home screen, not its other screens. Amazon's launcher package also holds
         * Fire OS's Settings screens, and the Google TV home package holds profile, account and
         * setup screens: only the home itself is replaced.
         */
        fun isStockHome(pkg: String?, cls: String?, homes: Set<String> = homeClasses): Boolean = when (pkg) {
            AMAZON_HOME -> cls?.contains("Settings") != true
            GOOGLE_TV_HOME -> cls == "$GOOGLE_TV_HOME.home.HomeActivity" || cls == "$GOOGLE_TV_HOME.home.VanillaModeHomeActivity" || (cls != null && cls in homes)
            ANDROID_TV_HOME -> cls == "$ANDROID_TV_HOME.MainActivity" || (cls != null && cls in homes)
            else -> false
        }

        /** Puts the watcher back on, only where a computer granted secure settings and the TV has a stock home. */
        fun ensure(c: Context) {
            if (c.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") != PackageManager.PERMISSION_GRANTED) return
            if (STOCK_HOMES.none { p -> runCatching { c.packageManager.getPackageInfo(p, 0) }.isSuccess }) return
            runCatching {
                val cr = c.contentResolver
                val me = "${c.packageName}/${FireWatch::class.java.name}"
                val list = (Settings.Secure.getString(cr, "enabled_accessibility_services") ?: "").split(':').filter { it.isNotEmpty() && it != "null" }
                if (list.none { it == me || it == "${c.packageName}/.FireWatch" }) {
                    Settings.Secure.putString(cr, "enabled_accessibility_services", (list + me).joinToString(":"))
                    Log.i("hearthtv.firewatch", "switched the Home button watch back on")
                }
                Settings.Secure.putInt(cr, "accessibility_enabled", 1)
            }.onFailure { Log.w("hearthtv.firewatch", "could not switch the watch on: ${it.message}") }
        }
    }
}
