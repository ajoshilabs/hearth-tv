package app.hearthtv.home.photos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GooglePhotosTest {
    private val a = "AF1QipP" + "x".repeat(50)
    private val b = "AP1Gcz" + "y".repeat(50)
    // a made-up page: the two photo addresses appear plain and JSON-escaped, one twice, plus an avatar
    private val page = """<html><meta property="og:image" content="https://lh3.googleusercontent.com/pw/$a=w600-h315-p-k">
        <script>AF_initDataCallback({data:[["https:\/\/lh3.googleusercontent.com\/pw\/$a",4032,3024],
        ["https:\\/\\/lh3.googleusercontent.com\\/pw\\/$b",1920,1080],["https://lh3.googleusercontent.com/a/ACg8ocShort",96,96]]})</script></html>"""

    @Test fun extractsDistinctPhotosInOrder() {
        assertEquals(listOf("https://lh3.googleusercontent.com/pw/$a", "https://lh3.googleusercontent.com/pw/$b"),
            GooglePhotos.extractPhotoUrls(page))
    }

    @Test fun nothingInAnOtherPage() = assertTrue(GooglePhotos.extractPhotoUrls("<html>hello</html>").isEmpty())

    @Test fun sizeSuffix() = assertEquals("https://x/pw/Q=w1920-h1080", GooglePhotos.sized("https://x/pw/Q"))

    @Test fun links() {
        assertEquals("https://photos.app.goo.gl/AbCd123", GooglePhotos.normalizeLink(" photos.app.goo.gl/AbCd123 "))
        assertEquals("https://photos.google.com/share/AF1Q?key=k", GooglePhotos.normalizeLink("https://photos.google.com/share/AF1Q?key=k"))
        assertNull(GooglePhotos.normalizeLink("https://evil.example/photos.google.com"))
        assertNull(GooglePhotos.normalizeLink("http://169.254.169.254/"))
        assertNull(GooglePhotos.normalizeLink("goo.gl/maps/x"))
        assertNull(GooglePhotos.normalizeLink(""))
    }
}
