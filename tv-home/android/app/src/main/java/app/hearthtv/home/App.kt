package app.hearthtv.home

import android.app.Application

/** Starts the crash guard before anything else in the app runs (CrashGuard.kt). */
class App : Application() {
    override fun onCreate() {
        super.onCreate()
        CrashGuard.install(this)
        // The phone remote listens from the moment the app runs, home screen or not (RemoteHub.kt).
        try { RemoteHub.ensure(this) } catch (e: Throwable) { android.util.Log.i("RemoteServer", "not started: ${e.message}") }
    }
}
