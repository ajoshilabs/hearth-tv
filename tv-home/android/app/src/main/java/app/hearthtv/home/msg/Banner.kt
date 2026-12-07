package app.hearthtv.home.msg

import android.content.Context
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * A message drawn over whatever is on screen. Two looks, from docs/mockups/popup-mockups.html:
 * the lower banner for everyday messages, the centre card (with the picture dimmed) for important
 * ones. Every size is a fraction of the screen width, as in the mockup. The colours come from the
 * style picked on the TV Message screen, and Opacity there sets how solid the card is.
 *
 * While it shows it takes the remote, which is how any button can dismiss it; that press goes no
 * further. Main thread only.
 */
class Banner(ctx: Context) {
    // How long the card stays after the voice has finished, so the last word is not cut off.
    private val TAIL_MS = 1200L
    private val app = ctx.applicationContext
    private val wm = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val main = Handler(Looper.getMainLooper())
    private val w = app.resources.displayMetrics.widthPixels.toFloat()

    private var root: FrameLayout? = null
    private var card: View? = null
    private var dim: View? = null
    private var line: View? = null
    private var onDone: (() -> Unit)? = null
    private var important = false
    private var style = Styles.ALL.first()
    private var opacity = Styles.DEFAULT_OPACITY
    private var leaving = false
    private var endsAt = 0L
    private var totalMs = 0L
    private var held = false

    val showing: Boolean get() = root != null
    /** The id of the message on screen, or null. */
    var shownId: String? = null
        private set

    fun canShow(): Boolean = Settings.canDrawOverlays(app)

    /** Shows [m] for [seconds] in [style], [opacity] percent solid, then removes it; [onDone] is called once, however it ends. */
    fun show(m: Msg, seconds: Int, style: Style, opacity: Int, onDone: () -> Unit) {
        hide()
        if (!canShow()) { onDone(); return }
        important = m.important
        this.style = style
        this.opacity = opacity
        val frame = FrameLayout(app).apply {
            isFocusable = true
            isFocusableInTouchMode = true
        }
        if (important) buildCentre(frame, m) else buildLower(frame, m)
        // any button dismisses: only a press that started while the message was up counts
        var pressed = false
        frame.setOnKeyListener { _, _, e ->
            if (e.action == KeyEvent.ACTION_DOWN) pressed = true
            else if (e.action == KeyEvent.ACTION_UP && pressed) leave()
            true
        }
        val lp = WindowManager.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT
        )
        try { wm.addView(frame, lp) } catch (e: Exception) { onDone(); return }
        root = frame
        shownId = m.id
        this.onDone = onDone
        leaving = false
        held = false
        frame.requestFocus()
        enter()
        totalMs = seconds * 1000L
        endsAt = SystemClock.uptimeMillis() + totalMs
        main.post(tick)
    }

    /**
     * Keeps the card up past its own time, for as long as something else still needs it: an
     * important message is read aloud, and the card going while the TV is still speaking looks
     * like a fault. [release] lets it go again.
     */
    fun hold() {
        if (root != null) held = true
    }

    /**
     * Lets the card go again. If its time has already passed it stays a moment longer, so the last
     * word is not cut off by the card vanishing on the same beat.
     */
    fun release() {
        if (!held) return
        held = false
        val soonest = SystemClock.uptimeMillis() + TAIL_MS
        if (endsAt < soonest) {
            endsAt = soonest
            if (totalMs < TAIL_MS) totalMs = TAIL_MS
        }
    }

    /** Takes the message away at once. Its onDone is not called: the caller is the one ending it. */
    fun hide() {
        main.removeCallbacks(tick)
        held = false
        onDone = null
        remove()
    }

    // The countdown line, drawn by hand rather than with an animator, so it still runs on a TV
    // that has animations switched off.
    private val tick = object : Runnable {
        override fun run() {
            val left = endsAt - SystemClock.uptimeMillis()
            line?.scaleX = (left.toFloat() / totalMs).coerceIn(0f, 1f)
            if (left <= 0 && !held) leave() else main.postDelayed(this, 33)
        }
    }

    private fun enter() {
        val c = card ?: return
        if (important) {
            dim?.alpha = 0f
            dim?.animate()?.alpha(1f)?.setDuration(500)?.start()
            c.alpha = 0f; c.scaleX = 0.86f; c.scaleY = 0.86f
            c.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(550).setInterpolator(OvershootInterpolator(1.2f)).start()
        } else {
            c.alpha = 0f; c.translationY = 0.16f * w
            c.animate().alpha(1f).translationY(0f).setDuration(600).setInterpolator(DecelerateInterpolator(2f)).start()
        }
    }

    private fun leave() {
        if (leaving || root == null) return
        leaving = true
        main.removeCallbacks(tick)
        val done = Runnable {
            val cb = onDone
            onDone = null
            remove()
            cb?.invoke()
        }
        val c = card
        if (c == null) { done.run(); return }
        dim?.animate()?.alpha(0f)?.setDuration(500)?.start()
        val out = c.animate().alpha(0f).setDuration(500)
        if (!important) out.translationY(0.16f * w)
        out.withEndAction(done).start()
    }

    private fun remove() {
        val r = root ?: return
        root = null; card = null; dim = null; line = null; shownId = null
        try { wm.removeViewImmediate(r) } catch (e: Exception) {}
    }

    // ---------------------------------------------------------------- look B: the lower banner

    private fun buildLower(frame: FrameLayout, m: Msg) {
        val box = FrameLayout(app).apply {
            background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, cardColours()).apply {
                cornerRadius = 0.016f * w
                setStroke(px(0.0012f).coerceAtLeast(1), style.stroke)
            }
            clipToOutline = true
            elevation = 0.01f * w
        }
        val row = LinearLayout(app).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(px(0.026f), px(0.02f), px(0.026f), px(0.024f))
        }
        row.addView(badge(m.from, 0.054f, 0.024f), LinearLayout.LayoutParams(px(0.054f), px(0.054f)))
        val words = LinearLayout(app).apply { orientation = LinearLayout.VERTICAL }
        words.addView(text("Message from ${m.from}".uppercase(), 0.015f, style.label, bold = true).apply {
            letterSpacing = 0.14f
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        })
        words.addView(text(m.text, 0.029f, style.text, bold = true).apply {
            maxLines = 3
            ellipsize = TextUtils.TruncateAt.END
            setLineSpacing(0f, 1.15f)
        })
        row.addView(words, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = px(0.02f) })
        box.addView(row, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        addCountdown(box)
        frame.addView(box, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM).apply {
            setMargins(px(0.05f), 0, px(0.05f), px(0.05f))
        })
        card = box
    }

    // ---------------------------------------------------------------- look C: the centre card

    private fun buildCentre(frame: FrameLayout, m: Msg) {
        val shade = View(app).apply { setBackgroundColor(0x8C04060A.toInt()) }
        frame.addView(shade, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        dim = shade
        val box = FrameLayout(app).apply {
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR, cardColours()).apply {
                cornerRadius = 0.024f * w
                setStroke(px(0.0014f).coerceAtLeast(1), style.stroke)
            }
            clipToOutline = true
            elevation = 0.015f * w
        }
        val col = LinearLayout(app).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(px(0.04f), px(0.034f), px(0.04f), px(0.038f))
        }
        col.addView(badge(m.from, 0.06f, 0.028f), LinearLayout.LayoutParams(px(0.06f), px(0.06f)))
        col.addView(text(m.from, 0.016f, style.label, bold = true).apply {
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = px(0.012f) })
        col.addView(text(m.text, 0.039f, style.text, bold = true).apply {
            gravity = Gravity.CENTER
            maxLines = 3
            ellipsize = TextUtils.TruncateAt.END
            setLineSpacing(0f, 1.15f)
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = px(0.008f) })
        box.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        addCountdown(box)
        frame.addView(box, FrameLayout.LayoutParams(px(0.62f), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        card = box
    }

    // ---------------------------------------------------------------- shared pieces

    /** The line along the card's bottom edge that drains from full to nothing over the show time. */
    private fun addCountdown(box: FrameLayout) {
        val h = px(0.0045f).coerceAtLeast(2)
        box.addView(View(app).apply { setBackgroundColor(style.stroke) },
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, h, Gravity.BOTTOM))
        val fill = View(app).apply {
            background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(style.lineStart, style.lineEnd))
            pivotX = 0f
        }
        box.addView(fill, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, h, Gravity.BOTTOM))
        line = fill
    }

    private fun badge(from: String, size: Float, textSize: Float): TextView = text(Wire.initial(from), textSize, style.badgeText, bold = true).apply {
        gravity = Gravity.CENTER
        includeFontPadding = false
        background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(style.badgeStart, style.badgeEnd)).apply {
            shape = GradientDrawable.OVAL
        }
        minimumWidth = px(size)
    }

    private fun text(s: String, size: Float, color: Int, bold: Boolean): TextView = TextView(app).apply {
        text = s
        setTextColor(color)
        setTextSize(TypedValue.COMPLEX_UNIT_PX, size * w)
        typeface = Typeface.create(if (bold) "sans-serif-medium" else "sans-serif", Typeface.NORMAL)
    }

    private fun cardColours() = intArrayOf(Styles.fill(style.start, opacity), Styles.fill(style.end, opacity))

    private fun px(fraction: Float): Int = (fraction * w).toInt()
}
