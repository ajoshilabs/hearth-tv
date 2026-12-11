# The message of the day, and the calendar

27 November 2026. The contract every piece is built against. Read this before changing any of it.

Two new things arrive over the mailbox that already carries messages, from the same send page, with
the same family passphrase and the same encryption. Nothing new is opened on the network.

- **The message of the day**: one short line that sits at the top right of the home screen until it
  runs out or is cleared. Not a popup; it does not interrupt anything.
- **The calendar**: the next few events, under the message of the day. The send page reads a file
  (`.ics`, `.csv`, `.md`/`.txt`) that the household picks, works out the events in the browser, and
  sends them. Nothing is linked to Google and nothing refreshes by itself: it is a snapshot. When it
  was last sent is not shown on the home screen itself (that would mean a date sitting on screen all
  the time); Home settings, Calendar still says it, for whoever wants to check.

## The wire

The payload is still `v: 1`, still sealed the same way. One optional field decides what it is:

```jsonc
// a message, exactly as now. "kind" absent means "message", so phones that have not been
// updated keep working untouched.
{"v":1,"id":"<16 hex>","t":1764200000000,"from":"Amit","text":"Dinner is ready","important":false}

// the message of the day
{"v":1,"id":"<16 hex>","t":1764200000000,"kind":"motd","from":"Amit",
 "text":"Bins go out tonight","until":1764243600000}

// the calendar
{"v":1,"id":"<16 hex>","t":1764200000000,"kind":"calendar","from":"Amit",
 "events":[{"t":1764243600000,"title":"Dentist"},{"t":1764330000000,"title":"School play"}]}
```

Rules, enforced on the TV and never trusted from the sender:

- `kind` is `"message"`, `"motd"` or `"calendar"`. Anything else is not readable and is dropped.
- `until` is milliseconds since 1970, or `0` meaning "until it is cleared". A `motd` whose `until`
  has already passed is dropped, not shown.
- `text` on a `motd`: cleaned like a message (one line, runs of spaces collapsed), at most
  **120** characters.
- `events`: at most **10**, each `{t, title}`. `title` is cleaned and cut to **60** characters.
  Events are sorted by `t` on the TV; ones already past are not shown.
- The same `id` rules and the same "too old" and "clock ahead" checks apply as for a message, so a
  replayed or stale payload is dropped exactly as one is now.

## What the TV keeps

In the same settings store the messages use:

- `motd_text`, `motd_from`, `motd_until`, `motd_at` (when it arrived).
- `cal_events` (the JSON array as received), `cal_at` (when it arrived).
- `cal_on` (the Calendar switch), `cal_count` (how many to show, 1 to 5, 3 by default).

## What the home screen shows

The top right, where the quick buttons used to be:

1. The message of the day, if there is one that has not run out: the line itself, small and quiet,
   with who it is from.
2. Under it, the next `cal_count` events that have not yet passed, each with its day and time. No
   "last updated" date is shown here; it is in Home settings, Calendar instead.

Both are drawn only when there is something to draw. With neither, the corner is empty.

## The bridge the page calls

On `TVOS`, all safe to call and never throwing:

| method | gives |
|---|---|
| `motd()` | `{"text":...,"from":...,"until":<ms>,"at":<ms>}` as JSON, or `{}` when there is none or it has run out |
| `clearMotd()` | `true` once it is gone |
| `calendar()` | `{"events":[{"t":<ms>,"title":...}],"at":<ms>}` as JSON, already sorted, already past-filtered, at most `calCount()`; `{}` when off or empty |
| `calendarOn()` / `setCalendarOn(on)` | the Calendar switch |
| `calCount()` / `setCalCount(n)` | how many events to show, 1 to 5 |
| `clearCalendar()` | `true` once it is gone |

The page asks for both when it draws and every 30 seconds after, so a new one appears without
anyone touching the TV.

## The send page

It lives at [send/index.html](../send/index.html) in this repository (see
[send/README.md](../send/README.md) for how it reaches a phone).

A section of its own, below the normal send, which is left exactly as it is.

- **Message of the day**: one box (120 characters), a choice of how long — *Today* (until midnight),
  *This week* (seven days), *Until I clear it* (`until: 0`) — a **Set** button, and a **Clear**
  button that sends an empty `motd`, which the TV reads as "take it down".
- **Calendar**: a file button taking `.ics`, `.csv`, `.md`, `.txt`. The file is read in the browser
  and never uploaded anywhere. It says how many events it found and how many it will send (the next
  10 that have not passed), then a **Send** button, and a **Clear** button that sends an empty
  `events` list.

File formats the page understands:

- **`.ics`** — unfold the folded lines first (a line starting with a space continues the one
  before), then each `BEGIN:VEVENT` block's `DTSTART` and `SUMMARY`. `DTSTART` may be
  `20261201T193000Z`, `20261201T193000`, `;VALUE=DATE:20261201`, or carry a `TZID`; a local time is
  read as the phone's own time, a date with no time as that day at 00:00.
- **`.csv`** — a header row naming the columns. Accept Google Calendar's own export names
  (`Subject`, `Start Date`, `Start Time`) and the plain ones (`title`/`subject`/`event`,
  `date`/`start date`, `time`/`start time`). Columns may be in any order; quoted fields with commas
  are handled.
- **`.md` / `.txt`** — one event a line: `YYYY-MM-DD HH:MM Title`, or `YYYY-MM-DD Title` for a whole
  day. Blank lines, `#` headings and leading `-` or `*` bullets are ignored.

Anything a parser cannot read is skipped with a count ("3 of 14 lines were not understood"), never
an error that loses the rest.

---

# Second round

Four additions, decided 27 November 2026.

## A quote each day

The message of the day can fill itself in, instead of waiting for someone to type one.

Wikipedia's "on this day" was tried first and dropped: it is reliably grim (the day it was tested,
the first entry was an assassination), which is not what a family wants greeting them. favqs gives
one quote a day with whoever said it, short enough for a single line.

- **Off unless switched on**, in Home settings. The TV makes no new connection until it is.
- Once a day it asks `https://favqs.com/api/qotd` and shows the quote with its author, cut to 120
  characters like any other message of the day.
- It sends nothing but the request: no identifier, no account, nothing about the household. Home
  settings names the host in plain words so it is never a surprise.
- A failure changes nothing: yesterday's line stays and it tries again tomorrow.

**Which line wins.** A message someone sent always beats the daily one, for as long as it is
showing. When there is no sent message, or it has run out, the daily line shows. So sending one
"covers" the daily line for its duration, then the daily line comes back by itself.

Stored: `daily_on` (false by default), `daily_text`, `daily_for` (the date it was fetched for, so it
is fetched once a day and not once an hour).

`motd()` keeps its shape and gains `"source"`: `"sent"` or `"daily"`, so the page can say where the
line came from.

## The message of the day on the art screen

While the art screensaver is up, the message of the day shows on it, in the place the quote line
already uses. A message beats the configured quote for as long as it is showing; with no message,
the quote comes back. Nothing else about the art changes.

## Several files at once, merged or replacing

The send page takes more than one file in one go, in any mix of the formats it already reads. It
parses them all, puts the events together, drops exact duplicates (same start time and same title),
sorts them and then asks:

- **Replace** what the TV has, or
- **Merge** with it.

The payload gains one optional field: `"merge": true`. Absent or false means replace, which is what
the first round already does, so nothing already sent changes meaning.

On the TV, a merge joins the new events to the stored ones, drops exact duplicates the same way,
sorts them, and keeps at most **100**. A payload still carries at most 10 events, so the page sends
several in a row when there are more: the first carries the household's choice, and the rest always
merge.

## A duration you choose

The send page's "How long" gains a fourth choice: a date and time you pick. It goes into `until`
exactly as the other three do, so the TV needs no change.

---

# Third round: real calendar files

A real school calendar (a Vertex42 spreadsheet export) showed three things the first round got
wrong. All of them are about files people actually have, rather than files we imagined.

## All-day events, and events that last several days

Most of a school calendar has no clock time at all: "First Day of School", "Thanksgiving Break".
The first round gave those midnight, so they showed a meaningless "12:00 am" and vanished one
minute into the day they were about.

The event gains two optional fields:

```jsonc
{"t":1764201600000,"title":"Thanksgiving Break","d":true,"e":1764547200000}
```

- `d: true` means all day: **no time is ever shown for it**, only the day.
- `e` is when it stops being current, in milliseconds. For a single all-day event that is the end
  of that same day. For a run of days it is the end of the last one.
- Absent `d` means a normal event with a time, exactly as now. Absent `e` means a normal event is
  past once its own time has passed.

An event is dropped as past when `e` (or, with no `e`, `t`) has gone by. So an all-day event stays
up all of its day, and a break stays up for all of its days.

On screen: a timed event reads as now, "Saturday 5 December, 7:30 pm". An all-day one reads
"Saturday 5 December". A run of days reads "Monday 23 – Friday 27 November".

## Finding the events in a spreadsheet

A calendar exported from a spreadsheet template is not a tidy table. In the real file the
`Date,Event` header sat on **row 7**, and those two columns were the **26th and 27th** of a
27-column sheet; the first 25 were the printable month grid.

So the CSV reader looks for its header **anywhere in the file**, not only on the first row, and
takes the columns it names wherever they are. It uses the first row that has both a date column and
a title column. Rows above it are ignored.

## Dates written the way people write them

The real file had `Aug 31`, `Nov 23-27`, `Dec 21 - Jan 1`, `Feb 22 - 26` — month names, ranges, and
no year at all.

The reader also accepts:

- `Mon D` — "Aug 31", "Sep 4". All day.
- `Mon D-D` — "Nov 23-27", "Feb 22 - 26". All day, from the first to the last.
- `Mon D - Mon D` — "Dec 21 - Jan 1". All day, across the month, and across the year end.

**The year.** When a date has no year, it is worked out from a school year found in the file (a
`2026-2027` anywhere in it): August to December belong to the first year, January to July to the
second. With a single year and no span, that year is used the same way. With no year at all in the
file, the page asks rather than guessing.

A range that runs backwards (`Dec 21 - Jan 1`) is read as crossing into the next year, which is the
only reading that makes sense.

**The page shows the worked-out dates before anything is sent**, so a date landing in the wrong year
is caught by the person, not discovered on the TV a month later.

## Which calendar an event came from

Merging puts events from different files beside each other, so "Thanksgiving Break" and "Dentist"
can sit in the same list with nothing to say which is which. Each event therefore carries the name
of the calendar it came from:

```jsonc
{"t":1764201600000,"title":"Thanksgiving Break","d":true,"e":1764547200000,"n":"ASD School Calendar"}
```

- `n` is the calendar's name, at most **40** characters, cleaned like any other text. It may be
  absent or empty, and then nothing is shown for it.
- It travels with the event, not with the payload, because a merged list holds events from several
  calendars at once.
- Two events are still the same event when their start and title match. The name does not come into
  it: the same event sent twice under two names is still one event, and the one already kept wins.

**On the send page**, a box next to the file picker holds the name, filled in from the file to start
with (its own title where it has one, otherwise its file name without the extension) and editable
before sending. It is remembered for next time, like the sender's name is.

**On the TV**, the name follows the title, quietly, in the same faded way a message shows who sent
it: "Monday 23 – Friday 27 November · Thanksgiving Break · ASD School Calendar".
