package app.hearthtv.home.art

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.view.View
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import java.io.File
import java.io.FileInputStream

/** Serves the app's files dir under /files/, which the stock handlers cannot do for the external dir. */
class FilesHandler(private val root: File) {
    fun handle(path: String): WebResourceResponse? {
        val f = File(root, path).canonicalFile
        val base = root.canonicalFile.path + File.separator
        if (!f.path.startsWith(base) || !f.isFile) return null
        return WebResourceResponse(mimeFor(f.name), encodingFor(f.name), FileInputStream(f))
    }
}

private fun mimeFor(name: String): String {
    val ext = name.substringAfterLast('.', "").lowercase()
    return when (ext) {
        "html" -> "text/html"
        "css" -> "text/css"
        "js" -> "text/javascript"
        "ttf" -> "font/ttf"
        "otf" -> "font/otf"
        "woff" -> "font/woff"
        "woff2" -> "font/woff2"
        else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }
}

private fun encodingFor(name: String): String? = if (mimeFor(name).startsWith("text/")) "utf-8" else null

/** The one view both the dream and the activity host: the print template in a WebView, plus a black cover for the night cut-off. */
@SuppressLint("SetJavaScriptEnabled")
class ArtView(context: Context, filesRoot: File) : FrameLayout(context) {
    companion object {
        const val ORIGIN = "https://appassets.androidplatform.net"
        const val PAGE = "$ORIGIN/assets/art/print.html"
        const val FILES = "$ORIGIN/files/"
        const val HOST = "appassets.androidplatform.net"
    }

    private val web = WebView(context)
    private val cover = View(context)
    private val assets = context.assets
    private val files = FilesHandler(filesRoot)
    private val styles = FilesHandler(File(context.filesDir, "styles"))   // downloaded style packs' wallpapers
    private var loaded = false
    private var pendingJson: String? = null
    private var light = "{dim:0,warm:0}"

    /**
     * The page's own files come from the APK's assets under /assets/, the household's photos from
     * /files/. Anything else, and anything with "..", is refused.
     */
    private fun serve(uri: Uri): WebResourceResponse? {
        if (uri.host != HOST) return null
        val path = uri.path ?: return null
        if (path.contains("..")) return null
        return when {
            path.startsWith("/assets/") -> {
                val rel = path.removePrefix("/assets/")
                try {
                    WebResourceResponse(mimeFor(rel), encodingFor(rel), assets.open(rel))
                } catch (e: Exception) {
                    null
                }
            }
            path.startsWith("/files/") -> files.handle(path.removePrefix("/files/"))
            path.startsWith("/styles/") -> styles.handle(path.removePrefix("/styles/"))
            else -> null
        }
    }

    init {
        setBackgroundColor(Color.BLACK)
        web.setBackgroundColor(Color.BLACK)
        web.isFocusable = false
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.settings.mediaPlaybackRequiresUserGesture = true
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                serve(request.url)?.let { return it }
                // Nothing but our own origin ever loads in the page.
                return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), null)
            }
            override fun onPageFinished(view: WebView, url: String) {
                loaded = true
                flush()
            }
        }
        addView(web, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        cover.setBackgroundColor(Color.BLACK)
        cover.visibility = View.GONE
        addView(cover, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        web.loadUrl(PAGE)
    }

    private fun flush() {
        val j = pendingJson ?: return
        web.evaluateJavascript("setLight($light)", null)
        web.evaluateJavascript("render($j)", null)
    }

    fun render(json: String) {
        pendingJson = json
        if (loaded) flush()
    }

    fun setLight(dim: Double, warm: Double) {
        light = "{dim:$dim,warm:$warm}"
        if (loaded) web.evaluateJavascript("setLight($light)", null)
    }

    fun setBlack(black: Boolean) {
        cover.visibility = if (black) View.VISIBLE else View.GONE
    }

    fun release() {
        web.stopLoading()
        removeAllViews()
        web.destroy()
    }
}
