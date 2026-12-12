# Plan: settings reshuffle, world clocks, animated themes, space scene, Google Photos (12 Dec 2026)

Everything local: built and tested on the computer, NOT installed on the TV until the owner says deploy.
Usage cap: stop before 90% of the weekly Claude plan.

Four Sonnet agents, each on its own git worktree and branch of this repo, merged by the lead.

| Agent | Branch | Items | Main files |
|---|---|---|---|
| A Settings | feat/settings-layout | 2 Look/Style/Theme pickers as dropdowns · 3 Clock, Weather, Font, Colour under System · 4 font colour option in System · 5 Background inside Look · 7 Theme Store as big preview tiles · 10 separate "Edit theme" tab | app.js (settings), app.css, i18n.js |
| B Clocks | feat/world-clocks | 1 up to 4 clocks side by side (own label + time zone each), set up under the Clock section | new clocks.js, small hooks in app.js / style-widgets.js, styles.css |
| C Themes | feat/animated-themes | 9 at least 4 animated themes in the Theme Store · 8 replace the NASA photo with an original "space-station window" scene like the owner's reference (porthole, Earth limb, stars, cabin) made by us | new files under web/anim/ + scene assets, small store hook |
| D Photos | feat/google-photos | 6 Background, Your photos: Google Photos album link (+ sign-in if Google allows it on a TV) | Kotlin side + app.js rows for Your photos |

Rules for every agent: no installs on the TV, no commits to main, never commit config.json/.env, keep
Chromecast HD performance in mind (animations cheap, ~30 fps, pause when an app is in front),
run the unit tests and test the page in a local browser, keep the existing dropdown pattern
(kind "drop" + opt rows, Back closes) used by the Voice picker.

Merge order: A first (it moves sections), then B, C, D adapt their settings rows to A's layout.
