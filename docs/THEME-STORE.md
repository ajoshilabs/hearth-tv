# Theme Store

Home settings, Theme Store lists two kinds of downloads, grouped under Looks and Styles:

- **Looks**: the film homes (Hogwarts, Middle-earth, Star Wars, Fortnite OG, Fortnite Chapter 2).
- **Styles**: widget designs for the Night look (docs/STYLES.md, docs/GALLERY-PACKS.md), a
  `style.json` preset with its own pictures. They are listed by category, and once installed they
  join the Style list in Home settings, Look.

Install puts one on the TV; Uninstall deletes it and gives the space back. Packs live in the
repository itself (`packs/`); the TV reads one small file, the catalog.

## What the TV reads (catalog v2)

    https://raw.githubusercontent.com/ajoshilabs/hearth-tv/main/packs/catalog.json

Built into the app (`-PthemeStore=<url>` at build time changes it; `-PthemeStore=` empty hides the
store). For testing, the pref `theme_store_url` in the app's `home` prefs overrides it and may be plain `http`.

    {"v":2,"packs":[
      {"id":"hogwarts","kind":"look","name":"Hogwarts","sub":"...","category":"Film looks","version":2,
       "size":2690444,"sha256":"...","url":".../packs/looks/hogwarts-2.zip","preview":".../packs/previews/hogwarts.jpg"},
      {"id":"cinema","kind":"style","name":"Cinema","sub":"...","category":"Movies","version":1,
       "size":51234,"sha256":"...","url":".../packs/styles/cinema-1.zip","preview":null}]}

`kind` is `look` or `style`; `preview` may be null. The old catalog (`{"v":1,"themes":[...]}`, all
looks, from the `themes` GitHub release) is still understood by the app, and older app builds keep
reading that release, which is left as it is.

## How it works on the TV

- Install downloads the zip to the cache (no more than 30 MB, over https, redirects followed),
  checks its size and SHA-256 against the catalog, unpacks it to a `.tmp-<id>` folder and renames
  that into `files/themes/<id>` (a look) or `files/styles/<id>` (a style). Nothing half installed is ever shown.
- Refused: absolute paths, `..`, backslashes, symlinks, hidden names, and any file type other than
  html js css json md txt png jpg jpeg webp gif woff woff2 ttf svg ogg mp3 wav. A look's
  `theme.json` must carry the same id and it needs an `index.html`; a style's `style.json` must
  carry the same id and a `widgets` list.
- Uninstall deletes the folder. If a look was the home, Night scenes takes over; if a style was on,
  the style goes back to Off.
- A look is served from `files/themes/<id>/` first, then from the app. `theme-shim.js` always
  stays in the app.
- Installed styles reach the page as `TVOS.stylePacks()`, a list of `{id, version, base}`, where
  `base` is `http://home.tvos.invalid/styles/<id>/`. The app serves only files inside that pack's
  folder (no `..`, no other folders). `styles.js` fetches `base + "style.json"`, resolves the pack's
  relative paths (`background.src`, `opts.src`, `opts.photos[]`) against `base`, and adds the preset
  to the Style list.
- Themes and styles are left out of Android backups.

## Animated styles

A style whose `background` is `{ "kind": "anim", "anim": "<scene>" }` is drawn in code, not from a
photo (`tv-home/web/anim/anim.js`: `orbit`, `aurora`, `rain`, `meadow`, `waves`, `lava`). The scene code
ships in the app; the pack is only `style.json`, a `preview.jpg` and, for `orbit`, three pictures
(`background.src` the still picture, `overlay` the cabin with a clear window, `strip` the Earth strip, made
by `tools/make_orbit_scene.py`). Each scene draws on a 480x270 canvas (960x540 for orbit) that the page scales
up, at 10 to 30 frames a second, stops while the page is hidden (another app in front) and draws one still
frame when Lighter home is on. `anim/anim-widgets.js` adds the `hud-clock` tile (label, monospace time,
brackets, date and a place, weather, temperature line). The store tile uses the pack's `preview.jpg`
(taken from the real home: `index.html?mock=1&stylepack=/style-src/<id>/&animt=45`).

## Previewing a style while designing it

Serve the repository root and open the home in mock mode with the pack's source folder:

    python -m http.server 8871 --directory <repo>
    http://127.0.0.1:8871/tv-home/web/index.html?mock=1&stylepack=/style-src/<id>/

`stylepack` takes a comma separated list. With no `style=` in the address, the first pack is turned
on. It works in mock mode only.

## Making and publishing packs

1. Make the packs (after changing a look, bump its version first; a style's version is the
   `version` in its `style.json`: raise it when you change the style):

       .venv\Scripts\python.exe tools\make_theme_packs.py
       .venv\Scripts\python.exe tools\make_theme_packs.py --version-bump star-wars

   This writes `packs/`: `looks/<id>-<version>.zip` (from `assets/www/<id>`, versions kept in
   `tools/theme_versions.json`), `styles/<id>-<version>.zip` (from every `style-src/<id>/`:
   `style.json`, `img/`, `CREDITS.md`), `previews/<id>.jpg` (480x270; for a style, from
   `style-src/<id>/preview.jpg` when that file exists, else the catalog's `preview` is null) and
   `catalog.json`. The zips are deterministic: a rebuild with nothing changed gives the same
   SHA-256, so git shows no change. The script warns when a style pack is over its 6 MB budget.
   `--legacy` also writes the old `dist/themes/` and `themes.json` (catalog v1).
2. Publish with git. `packs/` is not ignored (`dist/` is):

       git add packs style-src
       git commit -m "packs: ..."
       git push

   The TV sees the new catalog the next time Theme Store is opened (raw.githubusercontent.com may
   cache a file for a few minutes). TVs show "Update to v2" for an installed pack whose version went up.
3. Check `https://raw.githubusercontent.com/ajoshilabs/hearth-tv/main/packs/catalog.json` opens in a browser.

## Shrinking the app

Today every theme is also built into the app, so the store shows them as "Built in" and they
cannot free space. Once the packs are published and the catalog opens, build with:

    ./gradlew :app:assembleRelease -PbundleThemes=false ...

That leaves the theme folders out of the app (about 17 MB smaller: 45.0 MB to 28.0 MB). From then on
a theme is only on the TV when installed from the store, and Uninstall frees its space. A TV that
had a look built in loses it on that update until it is installed again.

## Private or public

The repository is public, so anyone can download the packs. The looks hold Warner, Lucasfilm and
Epic Games artwork and are made for personal use. If that is not wanted, keep the repository
private: the TV cannot read a private repository, so you would have to host `catalog.json` and the
zips somewhere reachable by an https address and build with `-PthemeStore=<that url>`.
