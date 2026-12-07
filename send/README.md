# The send page

`index.html` is the whole thing: one file, no build step, no libraries. A household opens it on
their phones, types a message, and it appears on the TV. It also sets the message of the day and
sends the calendar.

It holds no secrets. The family passphrase is typed on the phone and kept there, in that phone's own
browser storage; everything is sealed before it leaves. The page can be public, and is.

## Where it is published

The page is served from GitHub Pages at **https://ajoshilabs.github.io/tv-message/**, which is a
separate repository. **This folder is the source; that repository is where it is published.** To
put a change live, copy `index.html` there and push.

If you would rather have one place for everything, Pages can be pointed at this repository instead
and that second repository retired. Nothing in the page itself would change.

## The address on the TV

Home settings, Messages, Send page holds whatever address the household should open. Change it
there if the page ever moves.

## Checking it

`test.html` runs the page's own code against `../testdata/vector.json` — the same example the TV's
Kotlin tests open, so the two cannot drift apart without a test failing. WebCrypto only works on
localhost or https, so serve the repository root rather than opening the file directly:

```sh
python -m http.server 8765 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8765/send/test.html`. It should say PASS 18/18.

## What it sends

The wire format, the kinds (`motd`, `calendar`), the merge rule and the file parsers are all
written down in [docs/MOTD-AND-CALENDAR.md](../docs/MOTD-AND-CALENDAR.md). Read that before
changing any of it: the TV side is built to the same contract.
