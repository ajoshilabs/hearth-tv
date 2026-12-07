# Fortnite themes: Version 1 (OG) and Version 2 (Chapter 2)

6 December 2026. The plan both theme builders work against. Read it fully before starting.

Two new film-style looks for Hearth TV, built the same way as the Hogwarts, Middle-earth and Star Wars
looks: each is a whole page of its own inside the app (`tv-home/android/app/src/main/assets/www/<id>/`),
opened by `TVOS.openLook(id)`, running through `../theme-shim.js` (the `TV.*` bridge).

Personal use on this household's TV only. Fortnite and its characters, art and names belong to Epic
Games. Nothing here is published or shared; every downloaded picture is listed with its source in the
theme's `CREDITS.md`.

## The two versions

| | **Version 1: Fortnite OG** (`fortnite-1`) | **Version 2: Fortnite Chapter 2** (`fortnite-2`) |
|---|---|---|
| Era | Chapter 1 (2017-2019): the original island | Chapter 2 (2019-2021): the flooded island, The Agency, Midas |
| Mood | Bright daytime, Battle Bus, Tilted Towers, storm | Gold and spy-thriller: Midas' vault, Ghost vs Shadow, water |
| Characters | Jonesy, Raven, Drift, Peely, Fishstick, Cuddle Team Leader, Skull Trooper, Black Knight | Midas, Meowscles, Skye, Brutus, TNTina, Maya, Kit, Agent Peely |
| Props / weapons | SCAR (gold), pump shotgun, rocket launcher, Chug Jug, Slurp Juice, shield potion, supply llama, chest, Battle Bus, glider, pickaxes | Midas' golden drum gun, golden pickaxe, motorboat, shark, fishing rod, spy gadgets (grappler), bananas, gold bars, Kit's rocket |
| Home scene | The Battle Bus crossing the sky over the island, the storm wall at the edges | Midas' golden vault / The Agency HQ, with water light and gold shimmer |
| App dock | An inventory hotbar: 6 slots with rarity colours (common grey, uncommon green, rare blue, epic purple, legendary gold); the focused slot lifts and glows like an equipped item | A Battle Pass row of reward cards (tier number, rarity frame); focus turns the card gold ("Midas touch") |
| Signature animation | Bus bob and balloon sway, storm shimmer, "Dropping in…" sky-dive transition when an app opens, chest-open glow | Gold sweep on focus, water caustics, a shark fin passing, a laser-grid sweep transition when an app opens |

If the household meant something else by "Version 1 / Version 2", only this table changes.

## Navigation (both versions)

Modelled on Fortnite's own menu: a tab bar across the top, driven entirely by the remote.

- **Tabs:** `LOBBY` · `LOCKER` · (V1: `LOOT` / V2: `MISSIONS`) · a gear for **Home settings**.
  Left/Right on the tab bar moves between tabs; Down goes into the tab's content; Up comes back.
- **LOBBY** (the home): the chosen character stands centre stage with an idle animation (breathing
  bob, rim light sweep), the clock and date styled as the game HUD (V1: storm timer box; V2: Agency
  mission clock), and the app dock (hotbar / Battle Pass row). OK on a dock app launches it.
- **LOCKER:** a grid of the theme's characters, plus a row of props (pickaxes, gliders, back blings).
  OK equips: the Lobby then shows that character and prop. Saved with `TV.saveConfig`, restored with
  `TV.loadConfig`.
- **V1 LOOT / V2 MISSIONS:** a showcase scene for the props and weapons. V1: a loot chest / supply
  llama that opens with the gold glow, weapons fanning out by rarity. V2: an Agency mission board
  (dossier cards for the characters, golden weapons in the vault). Display and animation only; Left/
  Right browses, nothing here launches anything.
- **Gear:** OK opens Hearth's Home settings (`TV.couchSettings()`), exactly as the other themes do.
- **Back:** inside a tab, goes up to the tab bar; on the tab bar, goes to LOBBY; on LOBBY, does nothing
  (the app's Back handling applies, as in the other themes).
- Focus is always visible (a bright Fortnite-yellow outline or glow). No mouse needed, no dead ends.

## Apps

The dock shows Hearth's own apps in Hearth's order: `TV.couchDock()` (fall back to `TV.apps()`), up to
8. Icons via `TV.icon(pkg)`; `TV.launch(pkg)` opens one. Read how `star-wars/index.html` does this and
follow it.

## Pictures

- **Find 4K or large official art**, then ship it at **1920×1080** (the TV is 1080p). Backgrounds as
  JPEG (quality ~85) or WebP; character and prop cut-outs as PNG/WebP with transparency, at most 1100 px
  tall.
- **Preferred sources:** Epic's own (fortnite.com, epicgames.com news and key art, Fortnite's
  official wallpapers), and `https://fortnite-api.com` (free, keyless): `v2/cosmetics/br/search?name=<n>`
  gives each outfit, pickaxe, glider and back bling with transparent renders under `data.images`
  (`featured`, else `icon`); loading screens (`type.value == "loadingscreen"`) are full-screen key art.
  Fan wallpaper sites only when an official picture is not available, and never anything that asks to
  install or run something.
- **Downloads are pictures only.** Save each into its own new folder in the scratchpad, check it is
  really an image (open it with Pillow) before using it, and never run anything downloaded.
- **Budget:** at most **12 MB** per theme folder in total (Star Wars is 7.8 MB).
- `CREDITS.md` in the theme folder: every picture, where it came from, what was done to it.

## Animation and performance

The Chromecast with Google TV HD is a modest device. CSS transforms and opacity only (no animated
blur, no huge box-shadows animating), at most a few things moving at once, `will-change` used
sparingly, `prefers-reduced-motion` respected. An idle Lobby should settle to small, slow loops. No
video files. Splash/opening animation at most 2.5 s, skippable with any key.

## Files and ownership

| Builder | Owns |
|---|---|
| Version 1 | `tv-home/android/app/src/main/assets/www/fortnite-1/` only |
| Version 2 | `tv-home/android/app/src/main/assets/www/fortnite-2/` only |
| Coordinator | registering both looks (`MainActivity.kt` `LOOK_PAGES`, `app.js` `isFilmLook` and `LOOK_IDS`, `i18n.js` `look_fortnite-1` / `look_fortnite-2` and their `_sub`), the shim's comment, the build and the install |

Each theme folder: `index.html`, `config.js` (its own defaults), `img/`, `CREDITS.md`, and `mock.js`
(development only: loaded only with `?mock=1`, defines a fake `window.TVOS` with a few apps, a fake
`icon` picture, and `loadConfig`/`saveConfig` kept in memory, so the page can be checked in a browser).

## Checking (each builder, then the coordinator)

Serve the `www` folder (so `../theme-shim.js` resolves) and open the theme at 1920×1080:

```
python -m http.server <port> --directory C:\Users\Amit\ClaudeProjects\hearth\tv-home\android\app\src\main\assets\www
http://127.0.0.1:<port>/fortnite-1/index.html?mock=1
```

Done means: every tab reachable and usable with arrow keys, OK and Back (Escape) only; Locker choice
survives a reload; dock apps call `launch`; the gear calls `couchSettings`; zero console errors with
and without `?mock=1`; the folder within budget; no picture without a credit line.
