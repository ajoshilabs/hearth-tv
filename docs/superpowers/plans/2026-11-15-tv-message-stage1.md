# TV Message (stage 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A family member types a message on a phone and it appears on the living room TV over whatever is playing, for a time set on the TV, then leaves by itself.

**Architecture:** Phones post an encrypted message to a secret topic on a relay (ntfy.sh). A small Android TV app holds one outgoing streaming connection to that topic, decrypts each message with the family key, and draws it as an overlay (a lower banner, or a centre card for "Important"). The phone side is one static web page. Nothing listens on the TV.

**Tech Stack:** Kotlin, Android SDK (compileSdk 35, targetSdk 34, minSdk 26), no third-party runtime libraries (`HttpURLConnection`, `org.json`, `javax.crypto`); JUnit 4 for JVM unit tests; one HTML file with inline JS using WebCrypto; Python 3 (standard library only) for the setup tool.

**Spec:** `C:\Users\Amit\ClaudeProjects\HearthTV\docs\superpowers\specs\2026-11-15-tv-message-design.md`. Visual reference for both looks: `C:\Users\Amit\ClaudeProjects\HearthTV\.superpowers\brainstorm\popup-mockups.html`.

## Global Constraints

- The project is its own folder and git repo: `C:\Users\Amit\ClaudeProjects\tv-message`. All paths below are relative to it.
- Android package and applicationId: `app.tvmessage`. App label: `TV Message`.
- `targetSdk 34` exactly (Android 15 restricts starting this kind of foreground service at boot; the TV runs Android 14).
- Build with the tools already on this PC: `JAVA_HOME=C:\Users\Amit\ClaudeProjects\HearthTV\build\jdk\jdk-21.0.13+9`, `ANDROID_HOME=C:\Users\Amit\ClaudeProjects\HearthTV\build\android-sdk`, adb at `C:\Users\Amit\ClaudeProjects\HearthTV\build\platform-tools\adb.exe`. Gradle wrapper 8.11.1, Android Gradle Plugin 8.7.3, Kotlin 2.0.21. This PC has no Node.js: nothing in the build or tests may need it.
- Every Gradle run and every install on the TV needs Amit's go-ahead in the chat first (auto mode blocks them otherwise). TV steps also need him to switch debugging on and read out the pairing code; switch debugging off again when a TV session ends.
- App permissions, and no others: `INTERNET`, `SYSTEM_ALERT_WINDOW`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `POST_NOTIFICATIONS`.
- The app only ever shows text. It opens no links, starts no other app, and has no exported component except the launcher activity (which reads no intent extras).
- Limits from the spec: text 200 characters; three lines on screen then "…"; show time default 10 s, choices 5, 10, 15, 20, 30, 60; a message is shown only if it is under 60 seconds old and the TV is awake; at most 5 waiting; at least 3 seconds between one message starting and the next; any remote button dismisses.
- The phone page only sends messages: no time setting, no pause or off control.
- Git on Windows: bash is Git Bash; set `MSYS_NO_PATHCONV=1` for any `adb shell` command with a `/sdcard/...` path. Commit after each task; never commit `setup/` (the family key lives there) or `local.properties`.

## Wire format (decided here; every task uses it)

- **Topic:** `tvm-` followed by 32 lowercase hex characters. **Family secret:** 32 random bytes, base64url without padding (43 characters). **Relay base:** `https://ntfy.sh` (a setting, no trailing slash).
- **Key:** PBKDF2-HMAC-SHA256, 100000 iterations, password = the secret's UTF-8 bytes, salt = UTF-8 of `tv-message-v1:` + topic, 32-byte output, used as an AES-256-GCM key.
- **Plaintext:** UTF-8 JSON `{"v":1,"id":"<16 hex chars>","t":<milliseconds since 1970>,"from":"<name>","text":"<message>","important":<true|false>}`.
- **Payload (the ntfy message body):** base64url without padding of `iv (12 random bytes) || AES-GCM ciphertext || 16-byte tag`. No associated data.
- **Send:** `POST {relay}/{topic}` with the payload as a `text/plain` body.
- **Receive:** `GET {relay}/{topic}/json` is a stream of one JSON object per line; only lines with `"event":"message"` carry a payload, in their `"message"` field. `open` and `keepalive` lines carry none.

## Status lines (exact copy for the TV screen)

| Situation | Text |
|---|---|
| Streaming | `Connected to the mailbox` |
| Stream down | `Not connected. Trying again.` |
| No setup values | `Not set up yet. Run tools/setup.py on the computer.` |
| Switched off | `Messages are off` |
| Overlay not allowed | `Not allowed to show over other apps. Run tools/setup.py on the computer.` |
| After a shown message | `Last message {h:mm a} from {name}` |
| Undecryptable payload | `A message could not be read. Check the family key on that phone.` |
| Clock difference | `A message was dropped: that phone's clock and the TV's differ by more than a minute.` |

## Review Focus

1. **A phone's clock is more than a minute off the TV's.** Every message from it would vanish silently. Expected: dropped, and the TV screen says why (the clock status line). Tests: Task 2 (`DROPPED_CLOCK`), Task 5 (status).
2. **A phone has the wrong family key.** Expected: nothing shown, no crash, and the TV screen says a message could not be read. Tests: Task 1 (`open` returns null), Task 5 (status).
3. **Awkward text: emoji, line breaks, one 300-character word, right-to-left script, 5,000 characters, an empty message, a missing or huge sender name.** Expected: no crash; line breaks become spaces; cut at 200 characters without splitting an emoji; an empty message is not shown; a blank name shows as `Someone`. Tests: Task 1 (`Wire.clean`, `Wire.parse`, `Wire.initial`).
4. **The Wi-Fi drops, the relay is unreachable, or the stream sends junk or goes quiet.** Expected: reconnect by itself with growing waits, never a tight loop, never a crash, the status line follows. Tests: Task 3.
5. **The TV restarts, or was set up without the overlay permission.** Expected: messages work after a restart with no action; without the permission the screen says so instead of failing silently. Tests: Task 5 (manual restart check), Task 4 (permission status).

---

### Task 1: Project, message format and encryption

**Files:**
- Create: `settings.gradle.kts`, `build.gradle.kts`, `gradle.properties`, `.gitignore`, `gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`, `gradle/wrapper/gradle-wrapper.properties` (copy the four wrapper files from `C:\Users\Amit\ClaudeProjects\HearthTV\tv-home\android`, they are Gradle 8.11.1)
- Create: `tv/build.gradle.kts`, `tv/src/main/AndroidManifest.xml` (application only, no components yet)
- Create: `tv/src/main/java/app/tvmessage/Wire.kt`, `tv/src/main/java/app/tvmessage/Crypto.kt`
- Create: `tools/make_vector.py`, `testdata/vector.json`
- Test: `tv/src/test/java/app/tvmessage/WireTest.kt`, `tv/src/test/java/app/tvmessage/CryptoTest.kt`

**Interfaces:**
- Produces:
  - `data class Msg(val id: String, val sentAt: Long, val from: String, val text: String, val important: Boolean)`
  - `object Wire { const val MAX_TEXT = 200; const val MAX_FROM = 24; fun parse(json: String): Msg?; fun clean(text: String): String; fun initial(from: String): String }`
  - `object Crypto { fun deriveKey(secret: String, topic: String): ByteArray; fun seal(plain: String, key: ByteArray): String; fun open(payload: String, key: ByteArray): String? }`
  - `testdata/vector.json`: `{"secret": ..., "topic": ..., "plain": ..., "payload": ...}`, one fixed example every implementation must open.

- [ ] **Step 1: Scaffold.** Root project `tv-message` with one module `:tv` (`com.android.application`, `org.jetbrains.kotlin.android`, namespace `app.tvmessage`, versions from Global Constraints, `versionName "0.1"`, release signed with the debug key, `testImplementation("junit:junit:4.13.2")`, `testImplementation("org.json:json:20240303")`). `.gitignore`: `build/`, `.gradle/`, `local.properties`, `setup/`, `*.apk`. `git init`.

- [ ] **Step 2: Write `tools/make_vector.py`** (standard library has no AES-GCM, so this one tool may `pip install cryptography` into a venv at `tools/.venv`, git-ignored). It writes `testdata/vector.json` using secret `AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8`, topic `tvm-000102030405060708090a0b0c0d0e0f`, iv = bytes 0..11, plain = `{"v":1,"id":"0123456789abcdef","t":1794700000000,"from":"Priya","text":"Dinner is ready, come down!","important":false}`. Run it; commit the JSON.

- [ ] **Step 3: Write the failing tests**

```kotlin
// WireTest.kt
@Test fun parsesAGoodMessage() {
    val m = Wire.parse("""{"v":1,"id":"0123456789abcdef","t":1794700000000,"from":"Priya","text":"Dinner is ready","important":true}""")!!
    assertEquals(Msg("0123456789abcdef", 1794700000000, "Priya", "Dinner is ready", true), m)
}
@Test fun rejectsWhatIsNotAMessage() {
    assertNull(Wire.parse("not json"))
    assertNull(Wire.parse("""{"v":2,"id":"0123456789abcdef","t":1,"from":"a","text":"b"}"""))      // unknown version
    assertNull(Wire.parse("""{"v":1,"id":"xyz","t":1,"from":"a","text":"b"}"""))                    // id is not 16 hex
    assertNull(Wire.parse("""{"v":1,"id":"0123456789abcdef","t":1,"from":"a","text":"   "}"""))     // empty after cleaning
    assertNull(Wire.parse("""{"v":1,"id":"0123456789abcdef","from":"a","text":"b"}"""))             // no time
}
@Test fun importantDefaultsToFalseAndBlankNameIsSomeone() {
    val m = Wire.parse("""{"v":1,"id":"0123456789abcdef","t":5,"from":"  ","text":"hi"}""")!!
    assertFalse(m.important); assertEquals("Someone", m.from)
}
@Test fun cleanCollapsesWhitespaceAndCutsAt200WithoutSplittingAnEmoji() {
    assertEquals("a b c", Wire.clean("  a\nb\r\n\tc  "))
    assertEquals(200, Wire.clean("x".repeat(5000)).codePointCount(0, Wire.clean("x".repeat(5000)).length))
    val emojis = "😀".repeat(250)
    val cut = Wire.clean(emojis)
    assertEquals(200, cut.codePointCount(0, cut.length))
    assertFalse(Character.isHighSurrogate(cut.last()))
}
@Test fun longNamesAreCutAt24AndInitialIsTheFirstLetterUppercased() {
    assertEquals(24, Wire.parse("""{"v":1,"id":"0123456789abcdef","t":5,"from":"${"n".repeat(90)}","text":"hi"}""")!!.from.length)
    assertEquals("P", Wire.initial("priya")); assertEquals("😀", Wire.initial("😀 mum")); assertEquals("?", Wire.initial(""))
}

// CryptoTest.kt  (reads ../testdata/vector.json relative to the module directory)
@Test fun opensTheSharedVector() {
    val v = JSONObject(File("../testdata/vector.json").readText())
    val key = Crypto.deriveKey(v.getString("secret"), v.getString("topic"))
    assertEquals(32, key.size)
    assertEquals(v.getString("plain"), Crypto.open(v.getString("payload"), key))
}
@Test fun sealThenOpenRoundTripsAndUsesAFreshIvEachTime() {
    val key = Crypto.deriveKey("s", "tvm-0")
    val a = Crypto.seal("héllo 😀", key); val b = Crypto.seal("héllo 😀", key)
    assertNotEquals(a, b); assertEquals("héllo 😀", Crypto.open(a, key))
}
@Test fun wrongKeyTamperingAndJunkAllReturnNull() {
    val key = Crypto.deriveKey("s", "tvm-0"); val p = Crypto.seal("hi", key)
    assertNull(Crypto.open(p, Crypto.deriveKey("other", "tvm-0")))
    assertNull(Crypto.open(p.dropLast(2) + "AA", key))
    assertNull(Crypto.open("", key)); assertNull(Crypto.open("!!!not base64!!!", key)); assertNull(Crypto.open("AAAA", key))
}
```

- [ ] **Step 4: Run and see them fail.** Run: `./gradlew.bat :tv:testDebugUnitTest --console=plain -q`. Expected: compilation fails, `Wire` and `Crypto` unresolved.

- [ ] **Step 5: Implement `Wire` and `Crypto`** to the signatures above and the Wire format section. `Wire.parse` applies `clean` to `text` and trims and cuts `from` to `MAX_FROM` code points.

- [ ] **Step 6: Run the tests.** Same command. Expected: all pass.

- [ ] **Step 7: Commit.** `git add -A && git commit -m "feat: message format and encryption with a shared test vector"`

---

### Task 2: Deciding what gets shown, and when

**Files:**
- Create: `tv/src/main/java/app/tvmessage/Inbox.kt`
- Test: `tv/src/test/java/app/tvmessage/InboxTest.kt`

**Interfaces:**
- Consumes: `Msg` (Task 1)
- Produces:
  - `enum class Verdict { QUEUED, DROPPED_OLD, DROPPED_CLOCK, DROPPED_DUPLICATE, DROPPED_ASLEEP, DROPPED_FULL }`
  - `class Inbox(private val now: () -> Long) { fun offer(m: Msg, awake: Boolean): Verdict; fun poll(): Msg?; fun clear() }`
  - Rules: `DROPPED_ASLEEP` if `!awake`; `DROPPED_CLOCK` if `m.sentAt` is more than 60000 ms in the future; `DROPPED_OLD` if more than 60000 ms in the past; `DROPPED_DUPLICATE` if this id was queued before (remember the last 50 queued ids; a dropped message's id is not remembered); `DROPPED_FULL` if 5 are already waiting; otherwise `QUEUED`. Checks in that order. `poll()` returns the oldest waiting message, or null if none is waiting or fewer than 3000 ms have passed since the previous non-null `poll()`.

- [ ] **Step 1: Write the failing tests**

```kotlin
private var t = 1_000_000L
private val inbox = Inbox { t }
private fun msg(id: Int, sentAt: Long = t) = Msg("%016x".format(id), sentAt, "P", "hi", false)

@Test fun aFreshMessageIsQueuedAndPolledOnce() {
    assertEquals(Verdict.QUEUED, inbox.offer(msg(1), awake = true))
    assertEquals(msg(1).id, inbox.poll()!!.id); assertNull(inbox.poll())
}
@Test fun asleepOldFutureAndDuplicateAreDropped() {
    assertEquals(Verdict.DROPPED_ASLEEP, inbox.offer(msg(1), awake = false))
    assertEquals(Verdict.DROPPED_OLD, inbox.offer(msg(2, t - 60_001), true))
    assertEquals(Verdict.QUEUED, inbox.offer(msg(3, t - 60_000), true))
    assertEquals(Verdict.DROPPED_CLOCK, inbox.offer(msg(4, t + 60_001), true))
    assertEquals(Verdict.DROPPED_DUPLICATE, inbox.offer(msg(3, t), true))
}
@Test fun aDroppedAsleepMessageIsNotRememberedAsSeen() {   // the TV wakes, the sender tries again
    inbox.offer(msg(1), awake = false)
    assertEquals(Verdict.QUEUED, inbox.offer(msg(1), awake = true))
}
@Test fun holdsFiveInOrderAndDropsTheSixth() {
    (1..5).forEach { assertEquals(Verdict.QUEUED, inbox.offer(msg(it), true)) }
    assertEquals(Verdict.DROPPED_FULL, inbox.offer(msg(6), true))
    assertEquals(msg(1).id, inbox.poll()!!.id)
}
@Test fun atLeastThreeSecondsBetweenMessages() {
    inbox.offer(msg(1), true); inbox.offer(msg(2), true)
    assertNotNull(inbox.poll()); t += 2_999; assertNull(inbox.poll()); t += 1; assertEquals(msg(2).id, inbox.poll()!!.id)
}
@Test fun clearEmptiesTheQueue() { inbox.offer(msg(1), true); inbox.clear(); assertNull(inbox.poll()) }
```

- [ ] **Step 2: Run and see them fail.** Run: `./gradlew.bat :tv:testDebugUnitTest --console=plain -q`. Expected: `Inbox` unresolved.
- [ ] **Step 3: Implement `Inbox`** to the rules above. Not thread-safe by itself; its one caller (Task 5) uses it on the main thread only.
- [ ] **Step 4: Run the tests.** Expected: all pass.
- [ ] **Step 5: Commit.** `git commit -am "feat: inbox rules (age, duplicates, queue of five, three second gap)"`

---

### Task 3: The connection to the mailbox

**Files:**
- Create: `tv/src/main/java/app/tvmessage/Relay.kt`
- Test: `tv/src/test/java/app/tvmessage/RelayTest.kt`

**Interfaces:**
- Produces:
  - `object Ntfy { fun body(line: String): String? }` returns the `message` field of a line whose `event` is `message`, else null (also for junk).
  - `class Relay(private val base: String, private val topic: String, private val onBody: (String) -> Unit, private val onState: (connected: Boolean) -> Unit, private val waits: List<Long> = listOf(2_000, 4_000, 8_000, 16_000, 32_000, 60_000)) { fun start(); fun stop() }`
  - Behaviour: `start()` runs one background thread that opens `GET {base}/{topic}/json` (connect timeout 15 s, read timeout 90 s; ntfy sends a keepalive about every 45 s), calls `onState(true)` on HTTP 200, feeds every `Ntfy.body` result to `onBody`, and on any failure or end of stream calls `onState(false)`, waits the next value in `waits` (staying on the last one), and tries again. A connection that delivered at least one line resets the wait to the first value. `stop()` ends the thread, closes the connection and is safe to call twice; after `stop()` no callback fires. Callbacks arrive on the background thread.

- [ ] **Step 1: Write the failing tests**

```kotlin
@Test fun bodyReadsOnlyMessageEvents() {
    assertEquals("PAYLOAD", Ntfy.body("""{"id":"x","time":1,"event":"message","topic":"t","message":"PAYLOAD"}"""))
    assertNull(Ntfy.body("""{"id":"x","time":1,"event":"open","topic":"t"}"""))
    assertNull(Ntfy.body("""{"id":"x","time":1,"event":"keepalive","topic":"t"}"""))
    assertNull(Ntfy.body("")); assertNull(Ntfy.body("garbage")); assertNull(Ntfy.body("""{"event":"message"}"""))
}
// The next three use com.sun.net.httpserver.HttpServer on 127.0.0.1 with a free port, and waits = listOf(50, 100).
@Test fun deliversBodiesAndReportsConnected()          // server sends open, one message, keepalive, junk, a second message, then holds the stream:
                                                        // expect onState(true) once and onBody called with exactly the two payloads, in order
@Test fun reconnectsAfterTheServerClosesTheStream()     // server closes after one message; a second request must arrive within 1 s;
                                                        // expect onState(false) between the two onState(true)
@Test fun keepsTryingWithGrowingWaitsWhenNothingAnswers() // base points at a closed port: within 400 ms expect at least 3 attempts' worth of
                                                        // onState(false) and never onState(true); then stop() and assert no callback in the next 300 ms
@Test fun stopTwiceIsSafe()
```

- [ ] **Step 2: Run and see them fail.** Expected: `Ntfy` and `Relay` unresolved.
- [ ] **Step 3: Implement `Ntfy` and `Relay`** with `HttpURLConnection`. The waiting must be interruptible so `stop()` returns promptly.
- [ ] **Step 4: Run the tests.** Expected: all pass, the whole class in under 10 seconds.
- [ ] **Step 5: Commit.** `git commit -am "feat: streaming connection to the relay with reconnect"`

---

### Task 4: The pop-up, the settings screen, and the first run on the real TV

**Files:**
- Create: `tv/src/main/java/app/tvmessage/Store.kt`, `tv/src/main/java/app/tvmessage/Banner.kt`, `tv/src/main/java/app/tvmessage/SettingsActivity.kt`
- Create: `tv/src/main/res/values/strings.xml`, `tv/src/main/res/values/styles.xml`, `tv/src/main/res/drawable/banner.xml` (the 320x180 app-row tile), `tv/src/main/res/drawable/icon.xml`
- Modify: `tv/src/main/AndroidManifest.xml` (permissions from Global Constraints; `SettingsActivity` exported with `MAIN` + `LEANBACK_LAUNCHER`; `android:banner`)
- Test: `tv/src/test/java/app/tvmessage/StoreTest.kt` (for the pure parts named below)

**Interfaces:**
- Consumes: `Msg`, `Wire.initial` (Task 1)
- Produces:
  - `class Store(ctx: Context)` over private `SharedPreferences("tvmessage")`: `var enabled: Boolean` (default true), `var seconds: Int` (default 10), `val relay: String`, `val topic: String`, `val secret: String` (all "" until set up), `val isSetUp: Boolean`, `var status: String`, `var lastEvent: String`, `fun importSetup(): Boolean`.
  - `importSetup()` looks for `setup.json` in `ctx.getExternalFilesDir(null)`; if it holds a valid `{"relay","topic","secret"}` (see `Setup.parse`) it saves the three values, deletes the file and returns true.
  - `object Setup { val SECONDS = listOf(5, 10, 15, 20, 30, 60); fun parse(json: String): Triple<String, String, String>?; fun nextSeconds(current: Int, step: Int): Int }`. `parse` accepts only a relay starting `https://` (or `http://` for a later Pi on the home network) with no trailing slash, a topic matching `tvm-[0-9a-f]{32}`, a 43-character base64url secret. `nextSeconds` moves along `SECONDS` by `step` (+1 or -1), stopping at the ends, and treats an unknown `current` as 10.
  - `class Banner(ctx: Context) { fun canShow(): Boolean; fun show(m: Msg, seconds: Int, onDone: () -> Unit); fun hide(); val showing: Boolean }`. `canShow()` is `Settings.canDrawOverlays`. `show` draws look B (`m.important == false`) or look C (`true`), runs the countdown line for `seconds`, then removes itself and calls `onDone` exactly once; any key-up removes it early and also calls `onDone`. Must be called on the main thread.

**The two looks** (all sizes are fractions of the screen width W, taken from the mockup; draw with Views, no WebView):
- **B, lower banner:** left and right margin 0.05 W, bottom margin 0.05 W; rounded rectangle radius 0.016 W, fill a left-to-right gradient `#EB0E1118` to `#B80E1118`, 1 px border `#24FFFFFF`; padding 0.02 W top, 0.026 W sides, 0.024 W bottom. Inside, a row: a round badge 0.054 W wide (gradient `#FFD27A` to `#FF9D6C`, the sender's `Wire.initial` in `#10131A` bold, 0.024 W), gap 0.02 W, then two lines: `MESSAGE FROM {NAME}` (upper case, `#9FD3FF`, 0.015 W, letter spacing 0.14) and the text (`#FFFFFF`, semibold, 0.029 W, max 3 lines, ellipsis at the end). Along the bottom inside edge, a line 0.0045 W tall, track `#24FFFFFF`, fill a gradient `#7CC4FF` to `#B9A2FF`, shrinking from full width to nothing, left-anchored, linearly over the show time. Enters by sliding up 0.16 W while fading in over 600 ms (decelerate); leaves by the reverse over 500 ms.
- **C, centre spotlight:** a full-screen dim `#8C04060A` fading in over 500 ms; a centred card 0.62 W wide, radius 0.024 W, fill `#E6141820`, 1 px border `#2EFFFFFF`, padding 0.034 W top, 0.04 W sides, 0.038 W bottom, contents centred: the badge at 0.06 W, the sender's name (`#B8FFFFFF`, semibold, 0.016 W), the text (`#FFFFFF`, semibold, 0.039 W, max 3 lines, ellipsis), and the same countdown line. Enters scaling from 0.86 to 1 with a fade over 550 ms (overshoot); leaves with a 500 ms fade.
- Window: `TYPE_APPLICATION_OVERLAY`, full screen, focusable (so it receives remote keys, the way Hearth TV's doorbell card does), translucent, `FLAG_LAYOUT_IN_SCREEN`. If the system's animator scale is 0, skip the enter and leave animations but keep the countdown.

**The settings screen** (dark, same family as the mockup page: background `#0E1116`, text `#E8ECF2`, dim `#9AA4B2`; focused row filled `#E8ECF2` with `#10131A` text). Title `TV Message`; four focusable rows, Up/Down to move, Left/Right or OK to change:
1. `Messages` — `On` / `Off`
2. `Show each message` — `{n} seconds`
3. `Show a test message` — OK shows `Msg("0000000000000000", now, "TV Message", "This is how a message looks.", false)` through `Banner`.
4. `Show an important test message` — the same with `important = true`. (Two rows, because while a message shows it has the remote: a second OK dismisses it.)
Below, three dim lines: `store.status`, then `store.lastEvent`, then `Family key: set · Mailbox: set` (or `not set` for each), with the hint `Changed from the computer`. On start and on resume the activity calls `store.importSetup()` and recomputes the status line from the table at the top (only the four it can know now: not set up, off, overlay not allowed, otherwise the stored status). Changing row 1 or 2 only writes `Store` in this task; Task 5 makes row 1 start and stop the service.

- [ ] **Step 1: Write the failing tests** for `Setup`

```kotlin
@Test fun parseAcceptsAGoodSetupAndNothingElse() {
    val good = """{"relay":"https://ntfy.sh","topic":"tvm-000102030405060708090a0b0c0d0e0f","secret":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"}"""
    assertEquals(Triple("https://ntfy.sh", "tvm-000102030405060708090a0b0c0d0e0f", "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"), Setup.parse(good))
    assertNull(Setup.parse(good.replace("https://ntfy.sh", "https://ntfy.sh/")))
    assertNull(Setup.parse(good.replace("https://", "ftp://")))
    assertNull(Setup.parse(good.replace("tvm-0001", "tvm-ZZ01")))
    assertNull(Setup.parse(good.replace("Hh8\"", "\"")))          // secret too short
    assertNull(Setup.parse("{}")); assertNull(Setup.parse("junk"))
}
@Test fun nextSecondsWalksTheListAndStopsAtTheEnds() {
    assertEquals(15, Setup.nextSeconds(10, +1)); assertEquals(5, Setup.nextSeconds(10, -1))
    assertEquals(5, Setup.nextSeconds(5, -1)); assertEquals(60, Setup.nextSeconds(60, +1)); assertEquals(10, Setup.nextSeconds(7, +1))
}
```

- [ ] **Step 2: Run and see them fail**, then implement `Setup`, `Store`, `Banner`, `SettingsActivity`, resources and manifest. Run the unit tests again: all pass.

- [ ] **Step 3: Build.** Run: `./gradlew.bat :tv:assembleRelease --console=plain -q`. Expected: `tv/build/outputs/apk/release/tv-release.apk` exists. Check with `aapt2 dump permissions` that the permissions are exactly the six in Global Constraints.

- [ ] **Step 4: First run on the TV (needs Amit: debugging on, pairing code).** Install with `adb install -r`, grant the overlay with `adb shell appops set app.tvmessage SYSTEM_ALERT_WINDOW allow`, open the app from Hearth TV's row. Verify, taking a screenshot of each with `adb exec-out screencap -p`:
  - The settings screen reads `Not set up yet. Run tools/setup.py on the computer.` and all four rows work with the remote.
  - The two test rows show look B and look C, each matching the mockup, each leaving after the set time; changing the time to 5 seconds changes it.
  - Revoke the overlay (`appops set app.tvmessage SYSTEM_ALERT_WINDOW default`), reopen: the status reads `Not allowed to show over other apps. Run tools/setup.py on the computer.` and the test row shows nothing and does not crash. Grant it again.

- [ ] **Step 5: The check the spec asks for early.** Temporarily (not committed) make the test row show its message 8 seconds after OK. Press it, then open in turn Netflix (a playing title), TiviMate (a live channel) and YouTube (a playing video), and for each record: did playback continue while the banner showed, did a remote press dismiss the banner, and did that press also reach the app. Then let one show during the art screensaver. **Pass:** playback is never paused or stopped and nothing crashes. If any app pauses or loses its place when the banner takes the remote, change the overlay to non-focusable for everyone (`FLAG_NOT_FOCUSABLE`: no early dismiss), record that in the spec under "Calls made", and tell Amit. Remove the temporary delay.

- [ ] **Step 6: Commit.** `git add -A && git commit -m "feat: the two message looks and the settings screen"`

---

### Task 5: The background service that ties it together

**Files:**
- Create: `tv/src/main/java/app/tvmessage/MessageService.kt`, `tv/src/main/java/app/tvmessage/Boot.kt`, `tv/src/main/java/app/tvmessage/Pipeline.kt`
- Modify: `tv/src/main/AndroidManifest.xml` (service with `android:foregroundServiceType="dataSync"`, not exported; `Boot` receiver for `BOOT_COMPLETED` and `MY_PACKAGE_REPLACED`, not exported beyond what those need), `tv/src/main/java/app/tvmessage/SettingsActivity.kt` (row 1 starts or stops the service; the two status lines refresh every second while the screen is open)
- Test: `tv/src/test/java/app/tvmessage/PipelineTest.kt`

**Interfaces:**
- Consumes: `Crypto.open`, `Wire.parse`, `Inbox`, `Verdict`, `Relay`, `Store`, `Banner`
- Produces:
  - `class Pipeline(private val key: ByteArray, private val inbox: Inbox, private val awake: () -> Boolean) { fun accept(payload: String): Outcome }` with `sealed class Outcome { data class Queued(val m: Msg) : Outcome(); object Unreadable : Outcome(); object ClockDiffers : Outcome(); object Ignored : Outcome() }`. `Unreadable` when `Crypto.open` or `Wire.parse` gives null; `ClockDiffers` for `DROPPED_CLOCK`; `Ignored` for every other drop; `Queued` otherwise.
  - `MessageService`: `companion object { fun start(ctx: Context); fun stop(ctx: Context) }`.

**Behaviour of `MessageService`:**
- `start` does nothing unless `store.enabled && store.isSetUp`. Runs as a foreground service with a minimal low-importance notification titled `TV Message` (channel `messages`, text `Listening for messages`). `START_STICKY`.
- Derives the key once, creates one `Inbox { System.currentTimeMillis() }`, one `Banner`, one `Relay(store.relay, store.topic, ...)`.
- Each payload from `Relay` is posted to the main thread and given to `Pipeline.accept` with `awake = PowerManager.isInteractive`. `Unreadable` and `ClockDiffers` set `store.lastEvent` to their lines from the status table. After any `Queued`, and whenever a banner finishes, it calls `inbox.poll()`; if that returns a message and no banner is showing, it shows it for `store.seconds` and sets `store.lastEvent` to `Last message {h:mm a} from {name}`. If `poll()` returned null because of the three-second gap while messages wait, it tries again 3 seconds later.
- If `banner.canShow()` is false it still listens but shows nothing, and `store.status` is the overlay line.
- `onState(true/false)` sets `store.status` to the connected or trying-again line.
- `stop` (and `store.enabled = false`) stops the relay, hides any banner, clears the inbox, sets `store.status` to `Messages are off`, and stops the service.
- `Boot` calls `MessageService.start`.

- [ ] **Step 1: Write the failing tests**

```kotlin
private var t = 1_794_700_000_000L
private val key = Crypto.deriveKey("s", "tvm-0")
private fun sealed(id: String = "0123456789abcdef", at: Long = t, text: String = "hi") =
    Crypto.seal("""{"v":1,"id":"$id","t":$at,"from":"Priya","text":"$text","important":false}""", key)
private fun pipeline(awake: Boolean = true) = Pipeline(key, Inbox { t }) { awake }

@Test fun aGoodPayloadIsQueued() { assertEquals("hi", (pipeline().accept(sealed()) as Outcome.Queued).m.text) }
@Test fun aPayloadFromAnotherKeyIsUnreadable() {
    assertSame(Outcome.Unreadable, pipeline().accept(Crypto.seal("""{"v":1}""", Crypto.deriveKey("other", "tvm-0"))))
    assertSame(Outcome.Unreadable, pipeline().accept("junk")); assertSame(Outcome.Unreadable, pipeline().accept(Crypto.seal("not json", key)))
}
@Test fun aPhoneWithAFastClockIsReportedAsClockDiffers() { assertSame(Outcome.ClockDiffers, pipeline().accept(sealed(at = t + 120_000))) }
@Test fun oldDuplicateAndAsleepAreIgnoredQuietly() {
    val p = pipeline(); p.accept(sealed())
    assertSame(Outcome.Ignored, p.accept(sealed()))                                 // same id again
    assertSame(Outcome.Ignored, p.accept(sealed(id = "aaaaaaaaaaaaaaaa", at = t - 120_000)))
    assertSame(Outcome.Ignored, pipeline(awake = false).accept(sealed()))
}
```

- [ ] **Step 2: Run and see them fail**, implement `Pipeline`, run again: all pass. Then implement `MessageService`, `Boot`, and the `SettingsActivity` changes.

- [ ] **Step 3: Build and install** (Amit's go-ahead; debugging still on from Task 4 or switched on again). Put a throwaway setup on the TV by hand for this task only: write `setup.json` with a made-up valid topic and secret, `adb push` it to `/sdcard/Android/data/app.tvmessage/files/setup.json`, open the app. Expected: status becomes `Connected to the mailbox` within a few seconds.

- [ ] **Step 4: Verify on the TV with a hand-made message.** On the PC, a Python one-off in `tools/.venv` seals a message for that throwaway topic and posts it to `https://ntfy.sh/<topic>`. Check each of these, with a screenshot where something is drawn:
  - It appears as the banner within 3 seconds, over Netflix playing; `Last message … from …` is right afterwards.
  - `"important":true` shows the centre look.
  - Three sent together show one after another.
  - One sealed with a different secret: nothing shows; the screen says `A message could not be read. Check the family key on that phone.`
  - One with `t` two minutes ahead: nothing shows; the screen shows the clock line.
  - `Messages: Off`: status `Messages are off`, a sent message does not show, `adb shell dumpsys activity services app.tvmessage` lists no running service. `On` again: connected again.
  - Put the TV to sleep, send one, wake the TV after 10 seconds: nothing shows.
  - Turn the router's Wi-Fi off for 30 seconds (or `adb shell svc wifi disable` then `enable`): status goes to `Not connected. Trying again.` and back to connected by itself; a message sent after that shows.
  - Restart the TV (`adb reboot`, then reconnect debugging): without opening the app, a message sent two minutes after it is back shows.
  - Leave it an hour with other apps in use, then send one: it shows (the service survived, or came back).

- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat: background service: relay to inbox to banner, start at boot, off switch"`

---

### Task 6: The phone's send page

**Files:**
- Create: `send/index.html` (one file: markup, CSS and JS inline, no external requests except the relay), `send/test.html`

**Interfaces:**
- Consumes: the Wire format section; `testdata/vector.json`
- Produces: `send/index.html`. In its script, these functions exist at top level so `test.html` can load the same file's logic (put them in a `<script id="core">` block that `test.html` fetches and evaluates): `async deriveKey(secret, topic) -> CryptoKey`, `async seal(plainText, key) -> string`, `async open(payload, key) -> string|null`, `cleanText(s) -> string` (same rules as `Wire.clean`: whitespace runs to one space, trim, cut at 200 code points), `newId() -> string` (16 hex chars from `crypto.getRandomValues`), `parseSetup(hash) -> {k,t,r}|null` (reads `#k=…&t=…&r=…`, same validity rules as `Setup.parse`, `r` defaulting to `https://ntfy.sh`).

**The page** (phone-first, one column, max width 480 px, follows the phone's light or dark setting; dark uses the mockup page's colours, the Send button uses the banner's `#7CC4FF` to `#B9A2FF` gradient with dark text):
- **First open, or no key saved:** heading `Message the TV`, text `Enter your name and the family key. You only do this once.`, fields `Your name` and `Family key` (a paste of the setup link or of its `k`/`t` parts), button `Save`. Opening the page with a setup link in the address (`#k=…&t=…`) fills the key by itself, asks only for the name, then removes the `#…` part from the address bar with `history.replaceState`. Name, key, topic and relay are kept in `localStorage`.
- **Normal:** heading `Message the TV`; a text area (placeholder `Type a message…`, `maxlength` 200, counter `0 / 200`); a checkbox `Important`; a button `Send`; a status line; at the bottom, small: `From: {name}` and a link `Change` that returns to the first screen with the fields filled.
- **Send:** disabled while the text is empty after `cleanText`, and while a send is in flight. It builds the plaintext JSON (`t` = `Date.now()`), seals it, and `POST`s it. Status line: `Sending…`, then `Sent ✓` (and the text area clears), or `Could not reach the mailbox. Check your connection and try again.` (the text stays). `Sent ✓` clears after 4 seconds. Enter in the text area sends; Shift+Enter does not add a line (line breaks are not shown on the TV).
- Nothing else: no time setting, no pause or off control, no history.
- `<meta name="viewport">`, a web app manifest inline as a data URL and an inline SVG icon, so "Add to Home Screen" gives a proper icon and a standalone window named `TV Message`.

- [ ] **Step 1: Write `send/test.html`,** a page that loads `index.html`'s core script and `../testdata/vector.json`, runs these checks and prints `PASS n/n` or the failing names into `<pre id="out">`:
  - `open(vector.payload, await deriveKey(vector.secret, vector.topic)) === vector.plain`
  - seal then open returns the same text for `héllo 😀`, and two seals of the same text differ
  - `open` returns null for a wrong key, a tampered payload, `""` and `"!!!"`
  - `cleanText("  a\nb\r\n\tc  ") === "a b c"`; `[...cleanText("😀".repeat(250))].length === 200`
  - `newId()` matches `/^[0-9a-f]{16}$/` and two calls differ
  - `parseSetup("#k=" + vector.secret + "&t=" + vector.topic)` gives `r === "https://ntfy.sh"`; a short key, a bad topic and an empty hash give null

- [ ] **Step 2: Run it and see it fail.** Serve the repo root with `python -m http.server 8765 --bind 127.0.0.1` (WebCrypto needs a secure context; localhost is one) and open `http://127.0.0.1:8765/send/test.html` in the browser pane. Expected: failures, because the core script does not exist yet.

- [ ] **Step 3: Write `send/index.html`.**

- [ ] **Step 4: Run `test.html` again.** Expected: `PASS 12/12` (or however many checks Step 1 ended with, all passing). Stop the server.

- [ ] **Step 5: Look at it.** Open `http://127.0.0.1:8765/send/index.html` at a 375 px wide viewport in light and dark; check the first-open screen, the normal screen, the counter, the disabled Send, and the failure text (point the relay at `http://127.0.0.1:1` through a setup link). Screenshot each.

- [ ] **Step 6: Commit.** `git add -A && git commit -m "feat: phone send page"`

---

### Task 7: Real keys, hosting, and the end-to-end check

**Files:**
- Create: `tools/setup.py`, `README.md`

**Interfaces:**
- Consumes: the built APK (Task 5), `send/index.html` (Task 6)
- Produces: `tools/setup.py` (standard library only) with three commands:
  - `python tools/setup.py new` creates `setup/setup.json` (`relay` `https://ntfy.sh`, a fresh random topic and secret in the Wire format) and refuses to overwrite an existing one unless given `--replace`.
  - `python tools/setup.py tv <tv address>` installs `tv/build/outputs/apk/release/tv-release.apk`, grants `SYSTEM_ALERT_WINDOW` and `POST_NOTIFICATIONS`, pushes `setup/setup.json` to `/sdcard/Android/data/app.tvmessage/files/setup.json`, starts `app.tvmessage/.SettingsActivity`, and prints what it did, one line per step. It uses adb at the path in Global Constraints, retrying each adb call once after `adb connect` (this TV's connection drops often).
  - `python tools/setup.py link <page address>` prints the setup link `{page address}/#k={secret}&t={topic}` (with `&r=` only when the relay is not ntfy.sh) for sharing with the family.

- [ ] **Step 1: Write `tools/setup.py` and `README.md`** (what it is, the three commands, how to turn it off, how to change the key after a lost phone: `new --replace`, `tv`, `link`, and re-open the link on each phone; how to move to a Pi: change `relay` in `setup/setup.json`, run `tv` and `link` again).
- [ ] **Step 2: `python tools/setup.py new`.** Expected: `setup/setup.json` exists and `git status` does not list it.
- [ ] **Step 3: Host the page (Amit).** He creates a free GitHub account if he has none, makes a public repository, uploads `send/index.html` through the website's "Add file" button, and switches on Pages for it (Settings, Pages, deploy from the main branch). The page holds no secrets. Record the resulting address in `README.md`. (Cloudflare Pages is an equal alternative if he prefers it: drag the `send` folder into a new Pages project.)
- [ ] **Step 4: `python tools/setup.py tv 10.0.0.29`** (Amit's go-ahead; debugging on). Expected: the TV's screen shows `Connected to the mailbox`.
- [ ] **Step 5: `python tools/setup.py link <address>`,** and Amit opens the link on his phone, enters his name, and adds the page to his home screen.
- [ ] **Step 6: The spec's "done when" check, with Amit watching the TV.** Phone on mobile data (Wi-Fi off): send `Dinner is ready` while Netflix plays: it appears as the banner within a few seconds. Tick Important and send: the centre look. Change the TV's time to 5 seconds: the next one leaves after 5. Switch Messages Off on the TV: a sent message does not appear; On again: the next one does. Second family phone: open the link, send one: it shows that person's name.
- [ ] **Step 7: Finish the TV session.** Switch debugging off (`settings put global adb_wifi_enabled 0`, `settings put global adb_enabled 0`), confirm port 5555 is closed with `HearthTV/scripts/check-tv.py 10.0.0.29`, and confirm one more message from the phone still shows.
- [ ] **Step 8: Commit.** `git add -A && git commit -m "feat: setup tool and README"`
