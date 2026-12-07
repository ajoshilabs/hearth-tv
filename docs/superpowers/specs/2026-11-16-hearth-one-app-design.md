# Hearth TV: one app

16 November 2026. Status: waiting for Amit's approval.

## What changes

Six apps become one. Today the TV has `app.hearthtv.home` (the home), `app.tvmessage`,
`app.anytvart` and three themed homes. After this there is one app, **Hearth TV**
(`app.hearthtv.home`), with one icon, one settings screen, and no trace of the name "Hearth TV".

Amit's three asks, and what each means:

1. **TV Message and Art stop being separate apps** and become parts of Hearth TV, set up from its
   own settings.
2. **An Important message is read aloud** in English, after a short chime, in a voice chosen in
   settings.
3. **One app**, including the three film themes, which become looks alongside Night and Classic.

## Why this makes the code smaller, not bigger

Most of what was built to make six apps cooperate exists only because they were separate:

- `DockShare.kt`, the `READ_DOCK` signature permission, and `couchDock` in each theme — all so the
  themes could see the home's app row. One app: they read it directly. **Deleted.**
- `couchSettings` in each theme, to open another app's settings. **Deleted.**
- `openThemedHome`, `launchTheme`, the `THEMES` map, the loop guard and the "press Home twice to
  escape" rule — all so one app could hand the Home key to another. A look change is now just a
  look change. **Deleted.**
- The art's own `Config`/settings file pushed over adb, and the permission problem that came with
  it (adb makes the photo folder as the shell user and the app cannot read it). **Deleted:** the
  five scenes ship inside the app, and photos added in Home settings go in the same folder.

## Decisions

**One process, not two.** The message listener, the screensaver and the home all run in Hearth
TV's single process. Separate processes would isolate a crash, but Android gives each process its
own copy of the settings, so the settings screen and the listener would stop agreeing with each
other — the cure is worse. The home already has `CrashGuard`, which stands aside for the TV's own
home if Hearth keeps crashing, and that stays.

**The app id changes** to `app.hearthtv.home`. Android treats that as a new app, so this costs one
reset: the old apps are removed, and the settings, app order and family passphrase are entered
again. Amit chose this over keeping `app.hearthtv.home` hidden inside.

**The five scenes ship inside the app.** The art then works the moment it is installed, with
nothing pushed over adb. Photos added in Home settings go to the same folder and join the rotation.

**Reading aloud is for Important messages only**, and ducks whatever is playing while it speaks
(audio focus, "transient, may duck"), so the words can be heard over a film. Everyday messages are
silent, as now.

**The themes become looks.** Hearth already serves its own page from `assets/www/tv` against a
made-up host; the theme pages go in beside it at `assets/www/hogwarts`, `.../middle-earth`,
`.../star-wars` and are loaded the same way. Their pages call ten `TV.*` methods; a small
JavaScript shim maps those onto the ones Hearth's bridge already has, so almost no Kotlin is
needed. Only `openFilm(url, pkg, title)` has no equivalent and gets a small native addition.

## What the settings screen becomes

One **Home settings**, with the sections it has now plus two:

```
Language   Location   Weather   Look and scenes   Apps   People   Quick buttons   Messages   Art   About
```

- **Look and scenes** gains the three themes beside Night and Classic. The separate "Home screen"
  section goes: a theme is a look.
- **Messages** (from TV Message): on/off, family passphrase, send page address, how long each
  shows, style, opacity, read important ones aloud, which voice, and the two test messages.
- **Art**: on/off, how long the TV waits, when it sleeps, and the photos it shows.

## What is not changing

- The wire format, the family passphrase and the send page. Phones carry on working untouched.
- The looks themselves, the scenes, the quick buttons, Keep watching, the weather.
- `apply.sh` and the undo. The TV's own home and setup app are still never switched off.
- Nothing new is asked of the network: Open-Meteo and ntfy.sh, as before.

## What it costs

- **One reset of the TV**, about ten minutes, driven from the computer: remove six apps, install
  one, re-run `apply.sh`, re-enter the passphrase and arrange the apps once.
- **The film themes move into the one app**, so its APK grows by roughly 13 MB of artwork. That
  also means the artwork is no longer in apps that could be installed separately, which matters if
  this is ever published (see CREDITS.md).
- **Reading aloud depends on the TV's speech engine.** A Chromecast with Google TV has Google's,
  with several English voices. If a TV has none, the setting says so and messages stay silent.

## Done when

On the real TV, with one app installed and nothing else:

1. Home, Night and Classic, and each of the three themes chosen from Look and scenes, all work
   from the Home key.
2. A message from the phone shows as before; an Important one chimes and is read aloud in the
   chosen voice, ducking the show.
3. The art appears after the idle time with the five scenes, having pushed nothing over adb.
4. The app list shows one icon, "Hearth TV", and no app anywhere says Hearth TV.
