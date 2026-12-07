# Styles: widget designs for the Night home

5 December 2026. The contract every piece is built against. Read this before changing any of it.

A **style** is a ready-made design laid over the Night look: its own background treatment, panel
style, font, corners, and 6 to 10 display-only widgets in the top part of the screen. Keep watching,
the apps dock, the people switch and the quick buttons stay exactly where and how they are, so the
remote works the same in every style. Styles are Hearth's own, lighter take on couch-tv 0.13's
Studio designs: no cloud, no codes, no accounts, only data Hearth already has.

Off by default. With no style chosen the home is exactly as it was.

## Who builds what

Two parts, built at the same time against this file. Each part touches only its own files.

| Part | Owns (may create or edit) | Must not edit |
|---|---|---|
| **A. Engine and integration** | `tv-home/web/styles.js` (new), `app.js`, `index.html`, `i18n.js`, `mock.js`, one clearly marked block at the end of `app.css` | B's files |
| **B. Widgets, looks and presets** | `tv-home/web/style-widgets.js` (new), `style-presets.js` (new), `styles.css` (new), `styles-gallery.html` (new, a development page), `fonts/` (add files only) | A's files, and the rest of `app.css` |

Nobody touches the Android code, runs Gradle, or talks to the TV. Everything is checked in a
browser on this computer.

## Screen and coordinates

- The home is designed on a 1920x1080 screen. `html { font-size: calc(100vw / 120) }`, so
  **1rem = 16px at 1920 wide**. Presets give positions in 1920x1080 pixels; the engine turns them
  into rem (`px / 16`), so everything scales with the screen.
- Widgets live in the **style area**: `y + h <= 600`. Below that, Keep watching starts at about
  640px and the dock sits at the bottom. The top-left corner (about 0-520 x 0-110) holds the people
  switch and the top-right (about 1500-1920 x 0-110) the quick buttons: presets keep clear of both.
- Widgets are display only: `pointer-events: none`, never focusable, never a remote focus zone.

## Load order (index.html)

```
i18n.js, config.js, smarthome.js, clearicon.js,
style-widgets.js, style-presets.js, styles.js,
app.js
```

and `styles.css` linked after `app.css`.

## The globals

```js
// style-widgets.js (B): one entry per widget type
window.HearthStyleWidgets = {
  "clock-big": {
    tick: "minute" | "second",          // optional, "minute" by default
    render: function (el, ctx, opts) {}  // fills el; called again on every update; must not throw
  },
  ...
};

// style-presets.js (B)
window.HearthStylePresets = [ { ...a preset, below... } ];

// styles.js (A)
window.HearthStyles = {
  list: function () {},          // the presets: [{ id, name, sub }]
  apply: function (id) {},       // "off" or a preset id; redraws at once, no reload
  update: function (part) {},    // part: "weather" | "calendar" | "motd" | "music" | "person" | "all"
  active: function () {}         // the id in use, or "off"
};
```

The engine calls `render` for every widget on `apply`, once a minute (once a second for any widget
with `tick: "second"`), and for the widgets that use a part when `update(part)` is called. A widget
type that is missing renders as a quiet placeholder box with its name, so A and B can each work
before the other is done.

## The ctx a widget gets

Built by the engine from what `app.js` already has. Every field may be missing or empty: a widget
shows a tidy empty state ("No events", a dash), **never made-up readings**. Only `?mock=1` fills
them with demo data.

```js
ctx = {
  now: Date,
  clock24: true | false,
  t: function (key, vars) {},          // i18n.js
  time: function (d) {},               // "7:30 pm" / "19:30", as the home's own clock
  day: function (d) {},                // "Saturday 5 December", as the home's own date
  weather: null | {
    temp: 24, code: 2, is_day: true, text: "Partly cloudy", place: "Sydney", unit: "C",
    icon: "<svg ...>",                  // the home's own icon for code/is_day
    iconFor: function (code, isDay) {}, // the same icons, for hourly and daily
    hourly: [{ t: ms, temp, code, is_day }],   // the next 12 hours, when known
    daily:  [{ t: ms, hi, lo, code }]          // today and the next 6 days, when known
  },
  calendar: [{ t, title, d, e, n, when }],     // upcoming only, soonest first, at most 5;
                                               // when = the home's own words ("Saturday 5 December, 7:30 pm")
  motd: null | { text, from },                 // the message of the day, as the home shows it
  music: null | { title, artist, cover, playing },
  person: null | { id, name },                 // whoever is picked
  photo: "backgrounds/scene-golden.jpg",       // the scene showing now, for a photo widget
  lighter: true | false                        // Lighter home: no blur, no motion
}
```

## A preset

```js
{
  id: "studio",                       // a-z and -
  name: "Studio",                     // shown in Home settings
  sub: "Glass panels over the scenes",
  background: { kind: "scene" },      // "scene": the Night scenes as now
                                      // "photo": { src: "backgrounds/...jpg", dim: 0.35 }
                                      // "black": pure black, OLED safe (the layer nudges 1-2px a minute)
                                      // "colour": { colour: "#1c1b22" }
  dim: 0.25,                          // optional extra darkening over the background, 0 to 0.8
  font: "inter",                      // inter | jost | nunito | cormorant | antonio
  panel: "glass",                     // glass | solid | tint | paper | bare
  corner: "soft",                     // square | soft | round | pill
  texture: null,                      // null | "paper" | "grain"
  accent: "#ffd27a",
  widgets: [
    { type: "clock-big", x: 96, y: 120, w: 620, h: 300, opts: { seconds: false } },
    ...
  ]
}
```

The engine sets on `<html>`: `has-style style-<id> st-panel-<panel> st-corner-<corner>
st-font-<font>` (and `st-tex-<texture>` when there is one), plus `--st-accent`. Each widget is
`<div class="sw sw-<type>">` placed absolutely in `#style-layer`. `styles.css` (B) does the look
from those classes.

## Widget types (B)

| type | shows | uses |
|---|---|---|
| `clock-big` | large digital time, optional seconds and date line | now |
| `clock-flip` | flip-card digits | now |
| `clock-analog` | analogue face, hands only, no numbers clutter | now |
| `clock-word` | the time in words ("It's half past seven") | now |
| `date` | weekday and date, optionally stacked | now |
| `greeting` | "Good evening, Amit" by time of day | now, person |
| `weather-now` | icon, temperature, words, place | weather |
| `weather-hourly` | the next 6-12 hours in a strip | weather.hourly |
| `weather-week` | 5-7 days, high and low | weather.daily |
| `agenda` | the next 3-5 calendar events, grouped by calendar name | calendar |
| `next-event` | the next event as a countdown ("Dentist · in 3 days") | calendar |
| `message` | the message of the day, or nothing | motd |
| `nowplaying` | cover, title, artist; hidden when nothing plays | music |
| `photo` | a framed photo (the current scene, or a given src) | photo |

English words go in `i18n.js` (A adds the keys B asks for; B uses `ctx.t`, with an English
fallback in the widget if a key is missing).

## The four presets (B)

1. **Studio**: clean glass over the scenes. Inter. Big glass clock top left, weather now and the
   hourly strip top right, agenda card, message line.
2. **Paper**: warm and editorial. Paper panels with a grain texture, Cormorant Garamond with Jost,
   a word clock, the week's forecast, agenda as a printed list, a framed photo. A warm photo
   background, dimmed.
3. **Midnight**: OLED safe. Pure black, thin Antonio digits, dim greys, no photos, no blur. Tall
   clock, a quiet agenda, today's weather in one line. The layer nudges against burn-in.
4. **Bento**: a grid of tinted rounded tiles in the spirit of phone widgets. Nunito. Analogue
   clock tile, a blue weather tile, a calendar tile, a countdown tile, Now playing, a photo tile,
   over a dimmed scene.

## Engine duties (A)

- **Which style:** `?style=<id>` (previews), then Home settings on this TV (`ST.style`, kept as
  `tvhome.style`), then `home.style` in config.json, else `"off"`. Only in the Night look; Classic
  and the film looks ignore it.
- **While a style is on:** hide the Night look's own scene clock, date and place line, the message
  of the day line (`#motdline`) and the calendar corner (`#msgcal`), since the style shows its own;
  hide the Now playing card (`#np`) only when the style has a `nowplaying` widget. The quick buttons,
  people, Keep watching and the dock stay.
- **Background:** `scene` leaves the scenes running; `black`, `photo` and `colour` stop showing them
  (and the video background) while the style is on.
- **Data:** build `ctx` from app.js's own state and call `HearthStyles.update(part)` wherever that
  state changes: weather refresh, the 30 s message of the day poll, the daily calendar check (and
  the Settings changes that redraw it), the 5 s music refresh, and a change of person.
- **Weather:** while a style is on, the direct Open-Meteo call also asks for
  `hourly=temperature_2m,weather_code,is_day` and
  `daily=weather_code,temperature_2m_max,temperature_2m_min` (7 days), in the unit the home uses,
  and keeps them on `data.weather`. With no style the call is exactly as now.
- **Home settings, Look and scenes:** a **Style** heading with choice rows: Off, then each preset
  (name, and `sub` under it). Choosing one saves and applies at once, no reload.
- **Mock (`?mock=1` only):** demo calendar (4 events, two calendars), a message of the day, a
  playing song, hourly and daily weather, a picked person. Never on the TV.
- **Lighter home** adds nothing heavy: `html.lighter` is set already, and `styles.css` drops blur
  and motion under it.

## Tiles, the message row, and Sports everywhere (6 December 2026)

- **The message of the day is a row** in every style: `{ type: "message", x: 520, y: 22, w: 900,
  h: 82, opts: { row: true } }`, in the top band between the people switch and the quick buttons.
  It shows the whole message (up to 120 characters), shrinking its words to fit rather than cutting
  them off, and hides itself when there is no message.
- **Every style has a `sports` tile.**
- **Tick to hide:** Home settings, Look and scenes, "Tiles in <style>", one tick per tile type.
  Kept per style as `ST.style_tiles = { "<style id>": ["photo", ...] }` (the types switched off).
  The engine leaves a hidden tile out and a neighbour grows into its room: first the tiles beside it
  in the same band (left, else right), else those above or below it in the same column; nothing
  grows into the message row's band. Tile names are `tile_<type>` keys in i18n.js.

## Sports (added 5 December 2026)

A `sports` widget type: the household's followed teams and players, each with the next game, a
live score while one is on, or the last result. Built as a third part, in its own files.

| Part | Owns | Must not edit |
|---|---|---|
| **C. Sports** | `tv-home/web/sports.js` (new), `sports.css` (new), `sports-preview.html` (new, a development page) | everyone else's files |

**Follows**, kept in Home settings as `ST.sports = { follows: [...] }`. With nothing saved, the
default is the Boston Celtics:

```js
{ sport: "basketball", league: "nba", team: { id: "2", abbr: "BOS", name: "Boston Celtics" } }
{ sport: "soccer", team: { id: "359", name: "Arsenal" } }                       // a club or national team
{ sport: "soccer", player: { id: "45843", name: "Lionel Messi" },
  team: { id: "20232", name: "Inter Miami CF" } }                              // a player: their club
{ sport: "cricket", team: { name: "India" } }                                  // matched by name
```

**Data:** ESPN's public JSON, free and keyless, all of it readable from a web page (checked
5 December 2026; unofficial, so every failure must leave a tidy empty state):

| what | address |
|---|---|
| NBA team schedule | `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/<id or abbr>/schedule` |
| NBA teams (for the picker) | `https://site.api.espn.com/apis/v2/sports/basketball/nba/standings` (the plain `/teams` list sends no CORS header) |
| Live NBA scores | `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard` |
| Soccer club fixtures, every competition | `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/<id>/schedule?fixture=true` |
| Soccer results | the same without `?fixture=true` is per league; use `soccer/<league>/teams/<id>/schedule` when the league is known |
| Search a team or player | `https://site.web.api.espn.com/apis/common/v3/search?query=<words>&limit=10` (items carry `type` "team"/"player", `sport`, `league`, `id`) |
| A player's club | `https://site.web.api.espn.com/apis/common/v3/sports/soccer/all/athletes/<id>` (`athlete.team.id`, `.displayName`) |
| Cricket, live and recent | `https://site.web.api.espn.com/apis/v2/scoreboard/header?sport=cricket&lang=en&region=in`, filtered by team name |

Schedules are fetched at most every 6 hours; while a followed game is live, or starts within 15
minutes, its scoreboard every 60 seconds. Only while a style showing `sports` is on screen. Times
show in the TV's own time zone with `ctx.time` / `ctx.day`.

**Globals (C):**

```js
window.HearthSports = {
  init: function (api) {},          // api: { get(): follows, set(follows), t, onChange(fn) }
  settingsRows: function (h) {},    // Home settings rows, built with app.js's own row helpers h
  demo: function (on) {}            // demo games, for ?mock=1 and the galleries
};
// and it registers the widget itself:
window.HearthStyleWidgets.sports = { render: function (el, ctx, opts) {} };   // opts: { max: 3 }
```

`sports.js` loads after `style-widgets.js` (it adds to the same object, creating it if missing).

**Home settings, Sports** (A calls `HearthSports.settingsRows`): the follows list (each with
Remove and move up/down), then Add: pick Basketball (NBA team list), Soccer (search a team or a
player by name), or Cricket (a list of national and big-league teams, or type a name). Typing works
with the TV keyboard and the phone remote's typing, the same way the weather town search does.

**Presets (B):** Studio and Bento include a `sports` widget; the others may.

## Checking it

Serve the folder and open it at 1920x1080:

```
python -m http.server <port> --directory C:\Users\Amit\ClaudeProjects\hearth\tv-home\web
http://127.0.0.1:<port>/index.html?mock=1&style=studio
http://127.0.0.1:<port>/styles-gallery.html
```

`styles-gallery.html` (B) shows every preset over its background with demo data, one under the
other at 1920x1080 scaled to fit, plus each widget type on its own, without needing app.js. It is a
development page: nothing links to it.

Done means: every preset draws with no console errors, with demo data and with every field empty;
the remote still moves through people, Keep watching and the dock exactly as before; switching
styles in Home settings redraws at once; "Off" puts the home back exactly as it was.
