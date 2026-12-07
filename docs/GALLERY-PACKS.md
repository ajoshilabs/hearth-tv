# Gallery packs: style designs in the Theme Store

7 December 2026. The contract the four builders work against. Read all of it first.

## Goal

The Couch TV Studio gallery (https://couchtv.joshuaseage.com/gallery/) has 20 home designs: widget
layouts over a background. Hearth gets the same kinds of designs as installable **style packs** in its
Theme Store, built on Hearth's own Styles engine (`docs/STYLES.md`): our own layouts, our own
pictures, and our own code. Nothing is copied from the gallery: look at a design for its idea (purpose,
widgets, mood), then make ours.

- **The 16 free starters:** make a close equivalent (same purpose, similar widget mix and mood).
- **The 4 paid designs** (Cosy Cabin, Space Station, Aquarium, Brick World, A$4.99 each): make our
  OWN design on the same theme idea, clearly different art and layout. Do not imitate a product he sells.

## Where packs live (publishing without GitHub releases)

Packs move from a GitHub release into the repo itself, so a `git push` publishes them:
`packs/` in the repo, read by the TV from `https://raw.githubusercontent.com/ajoshilabs/hearth-tv/main/packs/`
(checked: 200, CORS `*`).

```
packs/
  catalog.json                 # {"v":2,"packs":[{id,kind,name,sub,category,version,size,sha256,url,preview}]}
  looks/<id>-<v>.zip           # film looks (hogwarts, middle-earth, star-wars, fortnite-1, fortnite-2)
  styles/<id>-<v>.zip          # style packs (built from style-src/)
  previews/<id>.jpg            # 480x270
style-src/<id>/                # style pack SOURCES (designers write here)
  style.json                   # the preset (below)
  img/...                      # its pictures (JPEG/WebP, 1920x1080 max)
  CREDITS.md                   # every picture: source URL + licence + what was done
```

`kind` is `"look"` or `"style"`. `url`/`preview` are raw.githubusercontent URLs. Old
`dist/themes` + the `themes` release stay as they are for older app builds.

## Style pack format (`style-src/<id>/style.json`)

Exactly a `window.HearthStylePresets` entry (see `tv-home/web/style-presets.js` and STYLES.md) plus
pack fields:

```json
{ "kind": "style", "id": "family-photo-wall", "version": 1,
  "name": "Family Photo Wall", "sub": "Your photos taking turns, a big temperature and the day ahead",
  "category": "Family photos",
  "background": { "kind": "photo", "src": "img/bg.jpg", "dim": 0.3 },
  "dim": 0.1, "font": "nunito", "panel": "glass", "corner": "round", "texture": null, "accent": "#ffd27a",
  "widgets": [ { "type": "slideshow", "x": 96, "y": 120, "w": 980, "h": 480, "opts": {} } ] }
```

Paths inside a pack (`img/bg.jpg`, `opts.src`, `opts.photos[]`) are relative to the pack; the engine
resolves them to the pack's URL. Area rules from STYLES.md stand: widgets inside `y + h <= 600`, the
message row at `x 520, y 22, w 900, h 82` if used, clear of the people switch (top left) and quick
buttons (top right). Fonts: `inter | antonio | jost | nunito | cormorant`. Panels:
`glass | solid | tint | paper | bare`. Corners: `square | soft | round | pill`.

**Pack budget:** ≤ 6 MB each. **Pictures:** our existing backgrounds (`tv-home/web/backgrounds/`),
or free-licence photos (Wikimedia Commons public domain/CC0/CC-BY, Unsplash, Pexels) with a credit
line, or CSS/SVG art drawn by you. No AI-generated images are available here. Never the gallery's own
pictures.

## Widget types (existing + new)

Existing (style-widgets.js, sports.js): `clock-big clock-flip clock-analog clock-word date greeting
weather-now weather-hourly weather-week agenda next-event message nowplaying photo sports`.

New (Widgets agent), display only like the rest:

| type | shows | data |
|---|---|---|
| `big-temp` | one huge temperature + icon | ctx.weather |
| `world-clocks` | 2-4 cities' times | opts.zones (IANA), default from ctx |
| `month` | this month's calendar grid, today ringed, days with events dotted | now + ctx.calendar |
| `slideshow` | photos cross-fading (Ken Burns optional, lighter = fade only) | opts.photos[] (pack or `scenes`), else the home's scenes/your photos (ctx.photos) |
| `quote` | a quote with author | the daily quote / message of the day, else opts.text |
| `countdown` | days/sleeps to a date | opts.date + opts.label, else the next calendar event |
| `welcome` | "Welcome" / "Good evening, <name>" big type | ctx.person, opts.text |
| `keep-row` | Keep watching cards (title, art), display only | ctx.keep (Store agent adds it to ctx) |
| `uv` / `air` / `surf` | UV index, air quality, surf height | Open-Meteo air-quality + marine APIs (keyless, CORS) |
| `words` | big free text (a family note) | opts.text |
| `art-frame` | a framed picture with a caption | opts.src / opts.caption, or ctx.photo |
| `sun` | sunrise/sunset arc | Open-Meteo daily sunrise/sunset |

Not available (say so in the design, adapt): smart-home controls/camera/aircon (no Home Assistant
here), headlines/markets/commute (no keyless CORS source), game controller batteries, app grids or
folders (widgets cannot take focus; the home's own dock is always there).

## Who builds what

| Agent | Owns |
|---|---|
| **Store** | `ThemeStore.kt`, `MainActivity.kt` (TVOS methods), `tools/make_theme_packs.py` (→ builds `packs/` from `tv-home/android/app/src/main/assets/www/<look>` and `style-src/<id>`), `tv-home/web/styles.js` (installed style packs + pack-relative URLs + `?stylepack=` dev hook), `tv-home/web/app.js` + `i18n.js` (Theme Store UI showing Looks and Styles, Look → Style list includes installed packs, ctx.keep + ctx.photos), `docs/THEME-STORE.md`, unit tests |
| **Widgets** | `tv-home/web/style-widgets.js`, `tv-home/web/styles.css` (new widgets; English fallbacks in code, no i18n.js edits), `tv-home/web/styles-gallery.html` (show the new ones) |
| **Designers A / B** | `style-src/<id>/` for their designs only |

Designers A: couch-original (call ours "Hearth Original"), cinema, family-photo-wall, music-room,
packed-bento, art-frame, game-day, guest-welcome, bedside-standby, big-and-simple.
Designers B: morning-brief, kids-room, work-from-home, gamers-room (adapt), app-folders (adapt:
people + clock + a big app hint), smart-home (adapt: a "home status" design with weather/aircon-free
widgets, or skip with a reason), and our own takes: **log-cabin** (not "Cosy Cabin"),
**orbit-deck** (space), **reef-tank** (aquarium), **brickyard** (toy bricks).
Names: original ones (do not reuse the gallery's names except generic words); ids as listed.

## Dev testing

Serve the repo root and open the home with a pack straight from source:
`python -m http.server <port> --directory C:\Users\Amit\ClaudeProjects\hearth` →
`http://127.0.0.1:<port>/tv-home/web/index.html?mock=1&stylepack=/style-src/<id>/` (the Store agent
adds `?stylepack=`; until then use `styles-gallery.html` or a local preset). 1920x1080, `mute=1` if
anything plays, own browser tab (tabs_create), close it when done, stop your server. No adb, no TV,
no git (the coordinator commits and pushes).
