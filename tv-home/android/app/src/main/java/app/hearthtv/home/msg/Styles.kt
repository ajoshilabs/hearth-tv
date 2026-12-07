package app.hearthtv.home.msg

/**
 * One design for the message card. Colours are solid (0xFFrrggbb); how see-through the card is
 * comes from the Opacity setting, applied with [Styles.fill]. [start] to [end] is the card's
 * gradient, [lineStart] to [lineEnd] the countdown line's, [badgeStart] to [badgeEnd] the round
 * badge's. [stroke] is the card's thin edge, with its own alpha.
 */
data class Style(
    val id: String, val name: String,
    val start: Int, val end: Int,
    val text: Int, val label: Int,
    val lineStart: Int, val lineEnd: Int,
    val badgeStart: Int, val badgeEnd: Int, val badgeText: Int,
    val stroke: Int
)

/** The designs the TV Message screen offers, and the steps for Opacity. The first is the default. */
object Styles {
    private const val WHITE = 0xFFFFFFFF.toInt()
    private const val INK = 0xFF10131A.toInt()
    private const val EDGE_LIGHT = 0x29FFFFFF
    private const val EDGE_DARK = 0x29000000

    val ALL = listOf(
        Style("midnight", "Midnight", c(0x0E1118), c(0x1A1F2B), WHITE, c(0x9FD3FF), c(0x7CC4FF), c(0xB9A2FF), c(0xFFD27A), c(0xFF9D6C), INK, EDGE_LIGHT),
        Style("aurora", "Aurora", c(0x0B3B3C), c(0x2B1B5A), WHITE, c(0x8FF5D2), c(0x5EF0C0), c(0x6CB8FF), c(0x8FF5D2), c(0x5CC8FF), INK, EDGE_LIGHT),
        Style("sunset", "Sunset", c(0x4A1942), c(0xB5452C), WHITE, c(0xFFD9A0), c(0xFFC46B), c(0xFF7AA8), c(0xFFE08A), c(0xFF8F6B), INK, EDGE_LIGHT),
        Style("ocean", "Ocean", c(0x06283D), c(0x1363A0), WHITE, c(0xA8E6FF), c(0x47D7FF), c(0x7CF5E1), c(0xB8F1FF), c(0x5CB8FF), INK, EDGE_LIGHT),
        Style("forest", "Forest", c(0x0F2A1D), c(0x2E5A2A), WHITE, c(0xC9F5A8), c(0xA6E86B), c(0xF2E36B), c(0xE3F7A1), c(0x8FD46B), INK, EDGE_LIGHT),
        Style("royal", "Royal", c(0x1B1464), c(0x6A1B9A), WHITE, c(0xE3C8FF), c(0xC59BFF), c(0xFF8AD8), c(0xF6D1FF), c(0xB58CFF), INK, EDGE_LIGHT),
        Style("paper", "Paper", c(0xF4EFE6), c(0xE6DFD2), c(0x1B1D22), c(0x6A5F4B), c(0xC2843A), c(0x8A5A2B), c(0x2B2E36), c(0x4A4F5C), c(0xF4EFE6), EDGE_DARK)
    )

    val OPACITY = listOf(50, 60, 70, 80, 90, 100)
    const val DEFAULT_OPACITY = 90

    fun byId(id: String?): Style = ALL.firstOrNull { it.id == id } ?: ALL.first()

    /** The style after (step +1) or before (-1) this one, going round at the ends. */
    fun next(id: String, step: Int): Style {
        val i = ALL.indexOfFirst { it.id == id }
        if (i < 0) return ALL.first()
        return ALL[(i + step + ALL.size) % ALL.size]
    }

    /** The next (+1) or previous (-1) opacity, stopping at the ends; an unknown value counts as the default. */
    fun nextOpacity(current: Int, step: Int): Int {
        val i = OPACITY.indexOf(current)
        if (i < 0) return DEFAULT_OPACITY
        return OPACITY[(i + step).coerceIn(0, OPACITY.lastIndex)]
    }

    /** [color] made [percent] solid (100 = nothing shows through). */
    fun fill(color: Int, percent: Int): Int =
        (Math.round(percent.coerceIn(0, 100) * 255 / 100f) shl 24) or (color and 0x00FFFFFF)

    private fun c(rgb: Int): Int = 0xFF000000.toInt() or rgb
}
