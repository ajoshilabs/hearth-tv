# Hearth TV: one app — implementation plan

**Spec:** `docs/superpowers/specs/2026-11-16-hearth-one-app-design.md`

**Where the work happens:** a new folder, `C:\Users\Amit\ClaudeProjects\hearth`, seeded from
`HearthTV`. The four working folders are left alone, so the TV keeps working while this is built.

**Build tools:** `JAVA_HOME=C:\Users\Amit\ClaudeProjects\HearthTV\build\jdk\jdk-21.0.13+9`,
`ANDROID_HOME=C:\Users\Amit\ClaudeProjects\HearthTV\build\android-sdk`,
adb at `C:\Users\Amit\ClaudeProjects\HearthTV\build\platform-tools\adb.exe`.

## Rules for every task

- **Do only your task.** Do not tidy, rename or reformat anything outside the files you are given.
- **Do not touch `AndroidManifest.xml`, `build.gradle.kts` or `tv-home/web/app.js`** unless your
  task says so by name. Integration is done in one place, afterwards.
- Match the surrounding style: British spelling, comments that say *why*, not *what*.
- When you are done, report: the files you created or changed, and the one command you ran to
  check your work.

## The one contract everything agrees on

New Kotlin lives in `hearth/tv-home/android/app/src/main/java/app/hearthtv/home/`.
The page reaches native code through `window.TVOS` (the existing `Native` inner class).

These are the methods the settings page will call. Tasks 2, 3 and 4 provide them; task 6 calls
them. Nobody invents a different name.

```kotlin
// messages (task 2)
fun msgEnabled(): Boolean            fun setMsgEnabled(on: Boolean): Boolean
fun msgPassphrase(): String          fun setMsgPassphrase(p: String): Boolean   // "" when not set
fun msgSendPage(): String            fun setMsgSendPage(url: String): Boolean
fun msgSeconds(): Int                fun setMsgSeconds(n: Int): Boolean
fun msgStyle(): String               fun setMsgStyle(id: String): Boolean
fun msgOpacity(): Int                fun setMsgOpacity(n: Int): Boolean
fun msgStatus(): String              // the two lines under the rows, "\n" between them
fun msgStyles(): String              // JSON [{id,name}] from Styles.ALL
fun msgTest(important: Boolean): Boolean

// reading aloud (task 4)
fun speakEnabled(): Boolean          fun setSpeakEnabled(on: Boolean): Boolean
fun voices(): String                 // JSON [{id,name}], English only, "" id means the default
fun voice(): String                  fun setVoice(id: String): Boolean

// art (task 3)
fun artEnabled(): Boolean            fun setArtEnabled(on: Boolean): Boolean
fun artIdleMinutes(): Int            fun setArtIdleMinutes(n: Int): Boolean
fun tvSleepHours(): Int              fun setTvSleepHours(n: Int): Boolean
fun artStatus(): String
```

---

## Task 1 — Make the new project and take the old name out

**Alone. Nothing else may run while this does.**

1. Copy `C:\Users\Amit\ClaudeProjects\HearthTV` to `C:\Users\Amit\ClaudeProjects\hearth`, leaving
   out `.git`, `build`, `.gradle`, `.venv`, `dist`, `tvs`, `config.json`, `.superpowers`.
2. Move `tv-home/android/app/src/main/java/app/hearthtv/home/` to
   `tv-home/android/app/src/main/java/app/hearthtv/home/` and change every `package` and `import`
   line to match.
3. Replace throughout the tree (Kotlin, XML, Gradle, shell, Python, JS, Markdown):
   - `app.hearthtv.home` → `app.hearthtv.home`
   - `app.hearthtv.permission.READ_DOCK` → delete the whole `<permission>` block and any
     `uses-permission` of it (task 2 removes the code that used it)
   - `hearthtv.home` → `hearthtv.home`
   - `Hearth TV` → `Hearth TV` in anything a person reads; `hearthtv` → `hearthtv` in identifiers
   - the app label and `strings.xml` app name → `Hearth TV`
4. `namespace` and `applicationId` in `tv-home/android/app/build.gradle.kts` → `app.hearthtv.home`.
5. Leave `bridge/`, `on-tv/`, `remote/`, `samsung/`, `lg/`, `sync/`, `tests/` alone apart from the
   text replacements — they are not built here.

**Check:** `grep -ril hearthtv hearth/` returns nothing, and
`cd hearth/tv-home/android && ./gradlew.bat assembleRelease -PconfigJson=<any config> -PupdateRepo=`
builds.

---

## Task 2 — Bring the messages in

**New files only. Do not edit the manifest.**

From `C:\Users\Amit\ClaudeProjects\tv-message\tv\src\main\java\app\tvmessage\`, bring
`Crypto.kt`, `Passphrase.kt`, `Wire.kt`, `Inbox.kt`, `Pipeline.kt`, `Relay.kt`, `Styles.kt`,
`Store.kt`, `Banner.kt`, `MessageService.kt` into
`hearth/tv-home/android/app/src/main/java/app/hearthtv/home/msg/`, package `app.hearthtv.home.msg`.

Changes while moving:

- `Store.kt` keeps its own `SharedPreferences("tvmessage")` — the home's settings stay separate.
  Drop `importSetup`, `Setup.parse`, `Setup.Wanted` and `Status.SETUP_UNREADABLE`: there is no
  settings file any more, the passphrase is typed in Home settings. Keep `cleanUrl`, `shortUrl`,
  `SECONDS`, `nextSeconds`, the `Status` lines and the rest of `Store`.
- `MessageService.kt`: keep exactly as it is, including `startedWith` and `stopListening()` — that
  is the fix that makes a changed passphrase reconnect. Its notification icon becomes the home's
  `R.drawable.icon`.
- `Banner.kt`: unchanged.
- Delete `SettingsActivity.kt` and `Boot.kt` from the copy; the home has its own of both.

Then write `Messages.kt` in the same folder: an object with the bridge methods in the contract
above, each reading or writing `Store` and calling `MessageService.start(ctx)` when something
changes. `msgStatus()` returns the status line and the last-event line joined by "\n".
`msgTest(important)` shows a test banner, as `SettingsActivity` did.

**Bring the tests too**, to `hearth/tv-home/android/app/src/test/java/app/hearthtv/home/msg/`,
repackaged, and `testdata/vector.json` to `hearth/testdata/vector.json` (fix the path in the
tests). Drop `StoreTest`'s cases for the settings file.

**Check:** `./gradlew.bat :app:testDebugUnitTest` passes with the moved tests.

---

## Task 3 — Bring the art in

**New files only. Do not edit the manifest.**

1. From `C:\Users\Amit\ClaudeProjects\any-tv-art\tv\android\app\src\main\java\app\anytvart\`,
   bring `ArtView.kt`, `ArtController.kt`, `ArtDream.kt`, `Config.kt`, `Logic.kt` into
   `hearth/tv-home/android/app/src/main/java/app/hearthtv/home/art/`, package
   `app.hearthtv.home.art`. Leave `ArtActivity.kt` behind — the home opens the art itself.
2. Copy `any-tv-art/picture/template/print.html` to
   `hearth/tv-home/android/app/src/main/assets/art/print.html`, and any font or image it asks for
   (look at its `<link>`, `src` and `url(...)`) into the same folder, keeping relative paths.
3. Copy the five photographs from `C:\Users\Amit\ClaudeProjects\any-tv-art\photos\*.jpg` to
   `hearth/tv-home/android/app/src/main/assets/art/photos/` as `01.jpg` … `05.jpg`.
4. `ArtController`: where it lists `File(root, "photos")`, it must use the photos in the app's
   assets when that folder is empty or missing, so the art works with nothing pushed. Keep the
   folder working for photos the household adds later.
5. `Config.kt`: it is built from a settings file today. Make it read from
   `SharedPreferences("art")` instead, with the same fields, and add an `enabled` flag (default
   true), `idleMinutes` (10) and `sleepHours` (2).
6. Write `Art.kt`: an object with the art bridge methods in the contract above.
   `setArtEnabled(true)` makes this app's dream the TV's screensaver and sets the two timers,
   exactly as `any-tv-art`'s `apply` did over adb (`Settings.Secure` `screensaver_components`,
   `screensaver_enabled`, `screen_off_timeout`, `sleep_timeout`); `false` puts back what was there.
   The home already holds `WRITE_SECURE_SETTINGS`, so this works without adb.
   `app.hearthtv.home/.art.ArtDream` is the component name to set.

**Check:** `./gradlew.bat assembleRelease` builds and
`aapt2 dump xmltree --file AndroidManifest.xml <apk>` is unchanged from before your task.

---

## Task 4 — Read an important message aloud

**New files only. Do not edit the manifest.**

1. Write `hearth/tools/make_chime.py`: pure Python standard library, writes a WAV to
   `tv-home/android/app/src/main/assets/chime.wav` — two soft bell notes (a fifth apart, say 880
   and 1320 Hz), each a sine with a fast attack and a decay of about 0.6 s, the second starting
   0.18 s after the first, 44.1 kHz, 16-bit mono, under 1.5 s and under 150 KB. Run it and leave
   the WAV in place. No downloads: the sound is generated, so nothing is anyone else's.
2. Write `hearth/tv-home/android/app/src/main/java/app/hearthtv/home/msg/Speaker.kt`:

   ```kotlin
   class Speaker(ctx: Context) {
       fun ready(): Boolean                       // a speech engine exists and started
       fun englishVoices(): List<Pair<String, String>>   // id to a name a person can read
       fun say(text: String, voiceId: String, then: () -> Unit)
       fun stop()
       fun close()
   }
   ```

   - `say` plays `assets/chime.wav` first, then speaks `text`, then calls `then` once.
   - It holds audio focus (`AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`, usage
     `USAGE_ASSISTANCE_ACCESSIBILITY`) from the chime until the speech ends, so the film quietens
     and comes back.
   - A name a person can read is built from the `Voice`: its locale's display country and, where
     the id says `male` or `female`, that word, then a number to tell alike ones apart —
     "English (United States) · female · 2". Never show the raw id.
   - Everything is wrapped so that a TV with no speech engine simply returns `ready() == false`
     and never throws.
3. Add to `Store` (task 2's file, the only shared edit in this task): `speakImportant: Boolean`
   (default true) and `voiceId: String` (default ""), and the bridge methods for them from the
   contract. If task 2 has not finished, write them in a new file `SpeakStore.kt` instead and say
   so in your report.

**Check:** `./gradlew.bat :app:assembleRelease` builds, and `make_chime.py` run twice gives a
byte-identical file.

---

## Task 5 — The three themes become pages inside the app

**New files only. Do not edit `app.js`.**

1. For each theme, copy its prepared page into the app's assets:
   `tv-themes/hogwarts-tv-home/hogwarts-tv/app/src/main/assets/www/` →
   `hearth/tv-home/android/app/src/main/assets/www/hogwarts/`, and the same for
   `middle-earth-tv-home/lotr-tv` → `www/middle-earth` and `star-wars-tv-home/starwars-tv` →
   `www/star-wars`.
2. Write one shim, `hearth/tv-home/android/app/src/main/assets/www/theme-shim.js`, and add
   `<script src="../theme-shim.js"></script>` to each theme's `index.html` **before** its own
   scripts. The shim defines `window.TV` on top of `window.TVOS`:

   | the theme calls | the shim does |
   |---|---|
   | `TV.apps()` | `TVOS.apps()` |
   | `TV.has(pkg)` | looks in `TVOS.apps()` |
   | `TV.launch(target)` | `TVOS.launch(target)`; `input:` targets go to `TVOS.openInput` |
   | `TV.inputs()` | `TVOS.tvInputs()` |
   | `TV.icon(pkg)` | returns `"icon/" + pkg`, the address the app already serves icons at |
   | `TV.loadConfig()` / `TV.saveConfig(j)` | `TVOS.kept("theme.config")` / `TVOS.keep("theme.config", j)` |
   | `TV.couchDock()` | `TVOS.apps()` cut to the home's row — `TVOS.homeRow()` if task 6 added it, else `TVOS.apps()` |
   | `TV.couchSettings()` | `TVOS.openHomeSettings()` (task 6 adds it); return its result |
   | `TV.openFilm(url, pkg, title)` | `TVOS.openFilm(url, pkg, title)` |
   | anything else the page calls | a function that returns null and writes one line to the console |

3. Add `openFilm(url: String, pkg: String, title: String): Boolean` to the home's `Native` class
   (this is the one Kotlin file you may touch: `MainActivity.kt`). It opens `url` in `pkg` with an
   ordinary VIEW intent when `url` starts with `http`, and otherwise falls back to the TV's search
   for `title`. Copy the behaviour from
   `tv-themes/star-wars-tv-home/starwars-tv/.../MainActivity.java`'s `openFilm`.

**Check:** `./gradlew.bat assembleRelease` builds and the APK contains
`assets/www/hogwarts/index.html` (`unzip -l`).

---

## Task 6 — The settings screen

**Edits `tv-home/web/app.js` and `tv-home/web/i18n.js` only.**

1. **Look and scenes:** delete the whole `HOME SCREEN` section (`homeRows` and its strings) and
   instead put the three themes beside Night and Classic under `LOOK`: Night scenes, Classic,
   Hogwarts, Middle-earth, Star Wars. Choosing one sets `ST.look` as now.
2. **In `lookSetting()`'s reader**, a look of `hogwarts`, `middle-earth` or `star-wars` is valid.
   Where the page decides what to show, a theme look calls `TVOS.openLook(id)` (task 7 adds it)
   and nothing else; Night and Classic behave as now.
3. **A new `Messages` section**, using the message bridge methods: Messages on/off; Family
   passphrase (the text dialog, with a Clear button, as the old app had); Send page; Show each
   message; Style; Opacity; Read important messages aloud; Voice; Show a test message; Show an
   important test message. Underneath, the two status lines from `msgStatus()`.
4. **A new `Art` section:** Art on/off; Art starts after; TV sleeps after; the line from
   `artStatus()`.
5. Add `TVOS.openHomeSettings()` and `TVOS.homeRow()` to the page's side only if they are missing;
   do not add them to Kotlin.
6. All new words go in `i18n.js` under `en`, in the same style as the ones there.

**Check:** both files parse (`esprima`), and
`C:\Users\Amit\AppData\Local\Temp\...\jsvenv\Scripts\python -I -c "import esprima; ..."` is the
way the repo has been checking them.

---

## Task 7 — Wiring (me, not a subagent)

The manifest, the look system and anything the tasks above left dangling:

- `AndroidManifest.xml`: the `MessageService`, the `ArtDream` service with its
  `android.service.dreams` meta-data and `BIND_DREAM_SERVICE` permission, `FOREGROUND_SERVICE`,
  `FOREGROUND_SERVICE_DATA_SYNC`, `POST_NOTIFICATIONS`; delete the `DockShare` provider and the
  `READ_DOCK` permission.
- Delete `DockShare.kt` and, in `MainActivity.kt`, `openThemedHome`, `backToTheme`, `launchTheme`,
  `shareDock`, `homeThemes`, `homeTheme`, `setHomeTheme`, `openHomeTheme`, the `THEMES` map and
  the double-Home rule; and in `FireWatch.kt` the `putExtra("home", true)` added for it.
- `TVOS.openLook(id)`: loads `assets/www/<id>/index.html` through the same offline host, or the
  home page for `night`/`classic`.
- Start `MessageService` from the existing `Boot` receiver and from `MainActivity.onCreate`.

## Task 8 — Put it on the TV and check it (me, with Amit)

1. Build, then remove the six old apps and install the one.
2. Re-run `apply.sh`, re-enter the passphrase, arrange the apps.
3. Walk the spec's "Done when" list: five looks from the Home key, a message, an Important message
   read aloud over a film, the art after the idle time, one icon, no "Hearth TV" anywhere.
4. Switch debugging off.

## Order

```
Task 1 ─┬─ Task 2 ─┐
        ├─ Task 3 ─┼─ Task 6 ── Task 7 ── Task 8
        ├─ Task 4 ─┤
        └─ Task 5 ─┘
```

Tasks 2, 3, 4 and 5 touch no file in common and can run at the same time. Task 6 needs the bridge
names from 2, 3 and 4, which the contract above fixes in advance, so it can start as soon as they
are dispatched — but it is safer to let them land first.
