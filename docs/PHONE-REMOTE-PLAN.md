# Plan: a phone remote for Hearth TV (no computer needed)

## Why this is new work, not a fix

`bridge/` and `docs/REMOTE.md` are leftover from the old couch-tv (option B: a computer at home
runs a bridge, serves the remote). Hearth TV replaced that with **one self-contained app** —
there is no computer process, and Windows never supported the old bridge anyway. Today Hearth TV's
eleven Home-settings sections (Messages, Art, Calendar, MOTD, People, Apps...) have no remote at
all. This plan builds the old option C from scratch, inside the Hearth TV app itself: the TV serves
its own tiny web page, the phone's browser talks straight to the TV, nothing else has to stay on.

## What it feels like (Roku / Google TV remote app as the reference)

Both of those apps: open the app (or page), it finds your TV on the same Wi-Fi automatically, you
tap it once, and from then on a D-pad with a centre OK button, Back, Home and volume keys just
works — no typing an IP address every time. That's the bar:

- **First time**: open a page on the phone (from a QR code shown on the TV, or a typed address),
  the TV shows a 4-digit code, you type it once on the phone. Paired.
- **Every time after**: open the Home-Screen icon, it reconnects by itself, D-pad appears.
- Same Wi-Fi only, by construction (see below) — there is no "away from home" mode in v1, same as
  couch-tv's phone remote.

## Architecture

```
 Phone (Safari/Chrome, Home-Screen icon)              Hearth TV app (MainActivity)
 ┌────────────────────────────┐   HTTP, same LAN     ┌──────────────────────────────┐
 │ remote.html (served BY the │ ───────────────────▶ │ RemoteServer.kt              │
 │ TV, not bundled in a repo) │ ◀─────────────────── │  - raw ServerSocket, no libs  │
 │  D-pad + OK + Back + Home  │   JSON press/release  │  - same LAN / subnet check   │
 └────────────────────────────┘                       │  - pairing PIN, once         │
                                                       │  - turns a press into a real │
                                                       │    KeyEvent via the EXISTING │
                                                       │    dispatchKeyEvent() path   │
                                                       └──────────────────────────────┘
```

The key decision: **don't invent a second way to move focus.** `MainActivity.dispatchKeyEvent()`
(line 200) already is the one place that turns a key into page behaviour — controller buttons,
Settings, Back all funnel through it today. A phone button press becomes a real
`KeyEvent(ACTION_DOWN, DPAD_UP)` + `KeyEvent(ACTION_UP, DPAD_UP)` fed into that same function on the
UI thread. The remote can never drift out of sync with how the physical remote behaves, because it
*is* the physical remote's code path.

## New files

- `tv-home/android/app/src/main/java/app/hearthtv/home/RemoteServer.kt` — the embedded server.
  Plain `ServerSocket` on a background thread, minimal hand-parsed HTTP (this codebase avoids
  external libraries; a GET/POST-only HTTP/1.1 parser is ~150 lines and keeps minSdk 23, where
  `com.sun.net.httpserver.HttpServer` isn't guaranteed available).
- `tv-home/android/app/src/main/assets/remote/index.html` (+ a small `.js`/`.css`) — the page the
  server hands back. Built once, not downloaded from anywhere, so it works the instant the TV
  answers.
- `docs/PHONE-REMOTE.md` — end-user instructions, replacing the stale `docs/REMOTE.md` /
  `REMOTES.md` once this ships (that pair gets a note pointing here, or is retired).

## Network rule: same Wi-Fi only (your requirement)

Two layers, not one, because a 4-digit PIN alone can be shoulder-surfed:

1. **No port forwarding, no public exposure, ever** — the server binds only to the TV's own Wi-Fi
   interface address (from `WifiManager.connectionInfo`), never `0.0.0.0`/all-interfaces. A device
   not on that Wi-Fi physically cannot route to it; this is the same guarantee couch-tv's bridge
   docs rely on ("never expose on the public internet").
2. **Subnet check on every request** — before anything else, `RemoteServer` compares the connecting
   socket's remote address against the TV's own IP + the DHCP subnet mask
   (`WifiManager.dhcpInfo.netmask`). A request from outside that subnet (a guest VLAN, a phone on
   mobile data that somehow reached the address, a VPN) is dropped before it is even parsed. This
   is the literal "TV Wi-Fi and phone Wi-Fi must be the same" check you asked for, and it is
   enforced on the TV side so a phone can't bypass it by lying about where it is.
3. If the TV's Wi-Fi drops, the server stops listening (tied to Android's `NetworkCallback`), so
   there's no stale window where it's reachable on an old address.

No VPN/HTTPS/"away from home" story in v1 — deliberately out of scope, same as the old docs flagged
it as optional and risky to get wrong.

## Pairing (first run only)

- First open of `http://<tv-ip>:<port>/` shows a "Pair with your TV" screen instead of the D-pad.
- The TV displays a 4-digit code as a small on-screen banner (reusing the Message banner's visual
  style) the moment it sees an unpaired client connect.
- Phone types the 4 digits, POSTs them; the server marks that client (by a random token stored in
  the phone's `localStorage`, not by IP, so it survives DHCP lease changes) as paired. Paired
  tokens are kept in `data/remote-pairs.json` on the TV (git-ignored, like `bridge/data/`).
- Home settings gets a twelfth section, **Remote**, with: the QR code / address to add the phone
  icon from, a list of paired phones with a name you can give them, and "Forget this phone".

## The D-pad page itself

- Big circular D-pad (up/down/left/right) with OK in the middle — visually modelled on the Google
  TV remote app's main screen, which is simpler than Roku's (Roku adds a lot of chrome for channel
  shortcuts that doesn't apply here).
- Below it: Back, Home, Settings — matching exactly the three extra keys `docs/REMOTES.md` already
  documents (nothing new to teach the TV side).
- A press sends `POST /key/down?dir=up` type as `keydown`, then on release `POST /key/up`, over
  plain `fetch()` — no WebSocket needed for something this low-frequency, and it keeps the server
  trivial. Swallow double-taps/long-press the same way `MainActivity` already debounces hold-OK.
- Page is added to the Home Screen exactly like the old `docs/REMOTE.md` iPhone steps (Safari →
  Share → Add to Home Screen) — that instructions file is still correct for *that* part and will be
  reused almost verbatim in the new `docs/PHONE-REMOTE.md`.

## Rollout, respecting "don't touch the TV right now"

1. Build `RemoteServer.kt` + the remote page + Home settings' Remote section, all buildable and
   testable with the Android emulator / a browser pointed at a local build — no real TV needed to
   get this compiling and unit-tested.
2. One offline test pass: start the server in a plain JVM test (or an emulator), hit it with
   `curl`/Playwright from a second process on the same loopback, confirm pairing + key dispatch +
   subnet rejection logic all behave, same spirit as `tests/keep_watching_sim_bridge.py`.
3. Only once you say so: install the rebuilt APK on the living-room TV, pair a real phone, and
   verify the D-pad actually drives the Hearth TV home.

## Decisions

- **Port**: `5600`.
- **Single TV only** — the remote always talks to the one Hearth TV it's running on; no TV picker.
- **Icon**: reuse the existing Hearth TV icon for the Home-Screen remote icon.

## Reaching Netflix, YouTube, or whatever is actually in front

The first build only drove Hearth TV's own home screen (D-pad/OK/Back only did something while
Hearth itself was on screen) - the same limit the plan originally flagged. Fixed the same way this
project already handles every other signature-level permission (`WRITE_SECURE_SETTINGS` for the
Home button watch): `apply.sh` now also grants `android.permission.INJECT_EVENTS` once over ADB
(`undo.sh` takes it back). With it granted, `MainActivity.sendKey()` uses
`Instrumentation.sendKeySync()` to inject the key system-wide - it lands wherever Android's input
system would deliver a press from the remote in the box, Netflix and YouTube included, not just
Hearth TV. Volume/mute, Home, and launching another app never needed this (they're already global
OS actions); this grant is only for D-pad/OK/Back/Settings reaching another app's own screen.

Two things to know:
- **Best-effort.** Some TV makers lock this down even against an ADB grant; we'll find out for real
  the first time this runs on the living-room TV. If it's refused, the phone remote quietly falls
  back to driving Hearth TV's own home only - nothing breaks, it just can't reach into Netflix.
- **No new setup burden.** The TV already needs ADB/Developer options on for `apply.sh` to install
  Hearth TV in the first place, so this is one more line in a script that already runs, not an extra
  step for you.
