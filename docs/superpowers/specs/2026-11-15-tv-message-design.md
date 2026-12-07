# TV Message: design

15 November 2026. Status: approved by Amit (the phone sends messages only: no pause or off control on the phone).

## What it is, and why

A family member types (or later, says) a short message, and it appears on the living room TV over
whatever is playing, for a few seconds, then goes away by itself. "Dinner is ready, come down!"
without shouting up the stairs or phoning someone who is watching TV.

Who uses it: the family. Anyone in the family can send, from their phone, at home or away. Stage 2
adds Alexa ("say it out loud in the kitchen").

## Goals

- A message sent from a phone shows on the TV within a few seconds, over any app or home screen.
- It shows for a set time (10 seconds by default, set on the TV) and removes itself.
- It works when the sender is not on the home Wi-Fi.
- It can be turned off entirely.
- The pop-up looks designed, not like a debug toast: the two looks Amit picked from the mockups.
- Nothing at home is exposed to the internet: no router port forwarding, no open port on the TV.

## Not in scope

- Replies from the TV, message history, pictures, sounds or text-to-speech.
- More than one TV (the design does not block it, but nothing is built for it).
- Waking a sleeping TV, or delivering a message later.
- Per-message display time from the phone (Amit: the time is set on the TV only).

## What would make it a failure even if it "works"

- A stranger can put text on the TV, or the app can be made to do anything other than show text.
- It gets in the way: pop-ups that cannot be dismissed, stale messages appearing when the TV is
  switched on, or the app breaking the home screen or themes.
- It needs a computer left on, or regular fiddling, to keep working.

## Constraints (from this household's setup)

- The TV is a Chromecast with Google TV HD (Android 14, 1.4 GB memory, 1080p). It kills background
  apps when memory is short.
- There is no always-on computer today. A Raspberry Pi may come later, and moving to it must be a
  settings change, not a rewrite.
- The build tools already exist on this PC (`CouchTV/build`: JDK 21, Android SDK 34 and 35, adb).
  This PC has no Node.js.
- Debugging on the TV is switched off. Installing needs it switched on briefly (Amit does the
  pairing step on the TV), and switched off again afterwards.
- Android TV has no settings screen for "display over other apps": the permission is granted once
  over ADB at install (`appops set <package> SYSTEM_ALERT_WINDOW allow`), the way Hearth TV's
  doorbell card does it.
- Alexa cannot reach a device on the home network. Anything said to Alexa goes through Amazon.

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **A. A public relay, ntfy.sh (picked)** | Phones post to a secret "mailbox" on ntfy.sh; the TV app holds one outgoing connection to it. | Nothing to buy or run; depends on a free third-party service. Messages are scrambled, so the relay holds only gibberish. |
| B. Own relay on Cloudflare's free tier | Same shape, relay written by us. | Full control, but an account, a deployment and upkeep; the TV would poll, so slower. |
| C. Home Wi-Fi only, VPN for away | Phone talks straight to the TV. | Nothing on the internet, but no Alexa free text, and every sender must switch a VPN on first. |
| D. Raspberry Pi as the relay | A Pi at home runs the relay behind a tunnel. | No third party holds messages; costs a Pi and upkeep. |

Amit picked **A now, with a Pi (D) possible later**. The relay address is therefore a setting on
both the TV app and the send page, never hard-coded in more than one place each.

Router port forwarding was ruled out: it exposes the TV to the whole internet.

## How it works

```
 phone (send page, https)                         TV (TV Message app)
   type message ── scramble with family key ──►  ntfy.sh mailbox  ◄── one outgoing connection
                                                     (gibberish)       unscramble ─► show banner
 Alexa (stage 2) ─► Amazon ─► small cloud function ──┘
```

Three parts:

### 1. The TV app ("TV Message", its own small Android TV app)

Separate from Hearth TV, so it works with any home screen or theme and survives Hearth TV rebuilds.

**Receiving.** A background service starts when the TV starts and keeps one outgoing connection to
the mailbox (ntfy's streaming subscription). It reconnects by itself when the Wi-Fi drops, waiting
a little longer each time it fails. It runs as an Android foreground service so the TV does not
kill it; if the TV kills it anyway, Android restarts it.

**Showing.** Each message is drawn over whatever is on screen:

- **Everyday (look B, lower banner):** across the bottom, sender's initial in a round badge,
  "MESSAGE FROM <NAME>", the message in large type, a countdown line along the bottom edge. Slides
  up to appear, slides down to leave.
- **Important (look C, centre spotlight):** the picture dims, a large card in the middle with the
  sender and the message, the same countdown line. Scales in, fades out.

The reference for both looks is `.superpowers/brainstorm/popup-mockups.html` (sizes there are
fractions of the screen width, so they carry straight to 1920x1080).

Behaviour:

- Shown for the time set on the TV: 10 seconds by default.
- Any remote button dismisses it early. While it shows, it takes the remote (that is how it sees
  the button); the press that dismisses it is not passed on to the app underneath.
- Long text wraps to three lines, then ends with "…". Text is shown as plain text only.
- Messages that arrive together show one after another, in arrival order. At most 5 wait; more are
  dropped.
- A message is only shown if the TV is awake and the message is under 60 seconds old. Otherwise it
  is dropped silently. It never wakes the TV.
- The video underneath keeps playing; nothing is paused.

**Its one screen** (opened from the app row, like any app), driven with the remote:

```
 TV Message
 ─────────────────────────────────────────
 Messages             On  ◄ ►   (On / Off)
 Show each message    10 seconds ◄ ►   (5, 10, 15, 20, 30, 60)
 Show a test message  ▶
 ─────────────────────────────────────────
 Connected to the mailbox · last message 7:42 pm from Priya
 Family key: set    Mailbox: set    (changed from the computer)
```

- **Messages: Off** is the "turn it off entirely" switch: the app disconnects from the mailbox,
  stops its background service and shows nothing until it is switched on again here.
- The status line says whether it is connected, so "why did nothing appear" has an answer.

**Setup values** (mailbox name, family key, relay address) are put on the TV from this PC over ADB
at install, not typed with the remote. They are kept in the app's private storage.

### 2. The send page (one small web page, saved to each phone's home screen)

```
┌──────────────────────────────┐
│  Message the TV              │
│ ┌──────────────────────────┐ │
│ │ Dinner is ready…         │ │
│ └──────────────────────────┘ │
│  [ ] Important               │
│         [  Send  ]           │
│  Sent ✓                      │
│  ──────────────────────────  │
│  From: Priya                 │
└──────────────────────────────┘
```

- First open on each phone: enter your name and the family key once, or open a setup link that
  carries them after the `#` in the address (that part never leaves the phone, so the host of the
  page never sees the key). The phone remembers both.
- Type, optionally tick **Important**, tap **Send**. A character counter stops at 200.
- **"Sent ✓" means the mailbox took it**, not that the TV showed it: messages go one way, and the
  phone cannot see the TV. If the TV is off, asleep, or has messages switched off, nothing appears.
- **Nothing else on the page.** The phone only sends messages: no time setting and no pause or off
  control (Amit's decision). Turning messages off is done on the TV.
- It always sends through the mailbox, at home or away: one path, and the TV needs no open port.
- It is a single static file with no secrets in it, hosted free (GitHub Pages or Cloudflare Pages)
  under an account Amit creates.

### 3. Alexa (stage 2, after the phone path works)

- A private Alexa skill that stays in "development" on Amit's own Amazon account, so it works on
  the household's Echos and nobody else's.
- "Alexa, tell TV message, dinner is ready" → Amazon hands the words to a small cloud function
  (AWS Lambda, free tier) → it scrambles them with the family key and posts to the same mailbox.
- Shows as an everyday banner from "Alexa". "Important" by voice is not in stage 2.
- Needs two free accounts in Amit's name (Amazon developer, AWS). Amit creates them; the skill
  definition and function code come from this project.

## Turning it off

| Level | Where | What it does |
|---|---|---|
| **Off** | The TV app's screen | Fully off: disconnected, no background service, nothing shown. Only the TV can switch it back on. |
| **Remove** | Uninstall the app | Everything gone. Nothing else on the TV depends on it. |


## Safety and privacy

- **The family key.** One long random secret, shared by the family. Messages are scrambled on the
  phone and unscrambled on the TV with it (AES-GCM, key derived from the secret). The relay, and
  anyone who learns only the mailbox name, sees gibberish and cannot forge a message: the TV drops
  anything that does not unscramble correctly.
- **The mailbox name** is also long and random (unguessable), and is not the family key.
- **Replay.** Each message carries its send time inside the scrambled part; the TV drops anything
  older than 60 seconds and anything it has already shown.
- **Flooding.** The TV shows at most one message every 3 seconds and queues at most 5.
- **What the app can do:** show text, and nothing else. No links opened, nothing installed or run.
  Its permissions: internet, display over other apps, start at boot, run a foreground service.
- **Who sees what.** ntfy.sh sees scrambled text and the home's internet address. With Alexa,
  Amazon hears what is said, and the cloud function holds the family key (in Amit's own AWS
  account).
- **If the key leaks** (a lost phone): set a new key on the TV from the PC and re-enter it on each
  phone.
- **Senders' names are not verified.** Anyone with the family key can type any name. Fine for a
  family.

## Moving to a Raspberry Pi later

Run ntfy on the Pi behind a tunnel, then change the relay address in two places (the TV app's
setup values, the send page's setup). Nothing else changes.

## Build stages

1. **TV app + send page + ntfy.** Done when: a message typed on a phone that is on mobile data
   appears on the TV over Netflix in the banner look, the Important look works, Off works, and the time setting on the TV changes how long it shows.
2. **Alexa.** Done when: "Alexa, tell TV message, …" shows the words on the TV.

Stage 2 is its own plan after stage 1 is in use.

## Left to the builder

- The exact wire format of a message (fields, encoding), as long as it carries: text, sender name,
  important or not, send time, all inside the scrambled part.
- How the key is derived from the family secret, as long as phone, TV and Lambda agree.
- To check early on the real TV, because it decides the overlay approach: taking the remote while
  a message shows must not pause or disturb the app underneath (Netflix, TiviMate, YouTube), and a
  message arriving during the art screensaver must not misbehave. If taking the remote disturbs an
  app, fall back to a message that cannot be dismissed early and say so.
- Android details: the foreground service type and its notification, restart-at-boot, reconnect
  timings, drawing the looks natively vs in a WebView (native preferred: this TV is short of memory).
- Fonts and exact colours, staying faithful to the mockup.
- The project lives in its own folder, `ClaudeProjects/tv-message` (TV app, send page, later the
  Alexa function), built with the tools in `CouchTV/build`.

## Calls made without asking (check these)

1. The phone always sends through the relay, even at home (so: no open port on the TV at all,
   although Amit said a port would be fine).
2. The TV app is separate from Hearth TV.
3. Only the TV can switch messages off; the phone has no such control (decided by Amit).
4. Messages never wake the TV and are dropped after 60 seconds.
5. 200 characters, three lines, queue of five.
6. Any remote button dismisses a message, and that press is swallowed.
7. Setup values go onto the TV from the PC over ADB, not typed with the remote.
8. "Important" is phone-only in stage 2; Alexa messages are everyday banners.
