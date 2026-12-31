# Changelog

Changes to the format and its reference code. Dates are year-month-day.

## Unreleased

- `starter/tools/simulator.py` turns a Mac or a Windows computer into a Bluetooth logger with made-up readings, for testing a phone app. It sends any standard sensor and your own, follows a made-up drive, sweeps every sensor through its range or replays a log, and can unplug a sensor, lose samples, vanish or restart. It also runs from WSL, and its page works with no internet. `--lan` opens that page to a phone on the same Wi-Fi. `--board` sends through an ESP32 on USB in place of the computer's Bluetooth, with a PIN if you give one, and `--load-board` puts the program for that on the board. A Mac needs it, because an Android phone could connect to one but apps didn't list it.
- A library for Arduino boards and the ESP32, in `arduino/`. It writes the text form for USB or a file, and streams over Bluetooth Low Energy from an ESP32. Tried on a real ESP32 over USB, and over Bluetooth to a Mac, not yet with a phone or a card.
- A starter project for an ESP32 logger board, in `starter/`: firmware for USB, Bluetooth and an SD card, what the board needs around the chip, and an `AGENTS.md` for coding agents. Its demo has run on a real ESP32 over USB, and over Bluetooth to a Mac, not yet with a phone or a card.
- Two fixes to the starter from that first run: the ESP32's own error messages stay out of the log, and a saved log starts at a whole description.
- `starter/tools/logger.py` shows a logger's readings live over USB or Bluetooth, and saves them, on Windows, Mac, WSL and Linux.
- The checker's results are in color in a terminal, and the tests run on Windows and Mac too. The guide's `read_oet.py` no longer leaves a blank line after each row on Windows.
- The home page has a short video about why a shared format helps, with captions. It says how the format is like OBD-II and how it differs, and so does the page.
- The site and guides point to `starter/tools/logger.py` for seeing and saving what a logger sends. The Bluetooth guide installs the library from the Library Manager.
- The library is in the Arduino IDE's Library Manager, as `OpenEngineTelemetry`.
- The library and the starter have repositories of their own, copied from here, and each says where to report a problem or send a fix. The starter's docs check a log on the site or with the npm package.
- The site counts visits with Vercel Web Analytics, without cookies, and says so at the foot of each page. A log opened on the Check a log page still stays on your device.
- The site's pages link to the file each one is made from, to suggest a change on GitHub.
- The site says that a real ESP32 has sent simulated readings, and that the CarbScope app has shown them live.
- The site points to the library and the starter, and its status page says how far each has been tested.
- The reference code is on npm as `open-engine-telemetry`, with the checker as a command: `npx open-engine-telemetry my-drive.oet`.
- "Extending the format" in the specification gathers the rules for data of your own, with an example of each kind, and `examples/extensions.oet` has them all in one log. The format is the same: the schema and reference code already worked this way. Two things they did weren't written down: where `ext` can go, and that a later setup line replaces only the `ext` domains in it.
- The Arduino example sends a channel of its own.
- The site and the specification say the format is for any engine, not only carbureted and older ones. No rule changed.
- How the text lines travel over classic Bluetooth and Wi-Fi. Neither has been tried on a real device yet. Nothing changes for USB or Bluetooth Low Energy.
- `durationMs` on an event, for one that lasts, and the standard event `pull`. Both are optional, and the registry is revision 4.
- What a device does when a card or a link can't keep up: drop whole samples, the oldest first, and show the loss.
- The specification now explains `source` and `states` on a channel, which the schema already had.
- Types for `Result`, `sampleBytes` and `problems` in the reference code.
- The Arduino example gives its pace, `everyMs`, so an app can tell when its readings are stale.
- The home page says how a device connects.
- The site has a page for every standard reading's name, unit, meaning, OBD-II code and an example value. They are in tables, one for each kind of reading, and each has its own link, such as `readings/#engine.rpm`.
- Guides with code: an ESP32 logger over USB, one that writes to an SD card, one that sends over Bluetooth, reading a log in Python, converting a CSV log, and using the format with a coding agent. The home page has a line to give an agent.
- The site is ready for search engines: a sitemap, a title and description for each page, and a page for wrong addresses.
- Code on the site has more colors, one for each kind of thing in it, and every block has a copy icon.
- The site can open and check a log in the browser, and draw its readings. The file isn't sent anywhere. There's a made-up drive to try it with, `examples/made-up-drive.oet`.
- The site is easier to get around on a phone: the menu fits one row on most phones, the specification's contents stay at the top, the search on the readings page does too, and tables stack. The specification marks the section you're in and links its example files.
- The site has two more pages: what works with the format, and what has been tested or tried on a real device.
- The specification says what the format is and isn't, and has a glossary and four more pictures: how everything connects, an app connecting, a lost sample and a stored drive that resumes after a dropped link. No rule changed.
- The checker reports a mistake in a description once, not again for each sample after it.
- The site takes its colors from a gauge, in light and in dark: black, white and grays, with orange. It was yellow by day and black by night.
- The site links to the project's other pages and gives an email address. Its icons are from Lucide.
- The home page shows the same readings three ways side by side: as sensor signals, as a log and on small gauges. It replaces the row of large gauges.
- The home page colors its JavaScript as well as its JSON.
- The home page asks what you're making and shows the first steps for an app, a board or a product. Each has its own link: `#app`, `#board` and `#product`. The rest of the page and the specification's introduction are shorter, and the specification's contents list every section. No rule changed.
- The specification is in shorter sections with headings of their own. It has tables of what a channel can say and of Bluetooth results, and the rules for sending are apart from those for reading. No rule changed.
- The specification has a picture of a Bluetooth frame, worked through byte by byte.
- The website colors its JSON, wraps long lines and has copy buttons. It also has `llms.txt`, which points agents to the files they need, and a switch between light and dark.

## 0.3.1 (draft), 2026-12-23

Additions only, all optional. A 0.3 device or log needs no change, and `oet` stays `"0.3"`.

- `staleMs` on a stream: how long its readings stay current. A steady stream goes by `everyMs`.
- `limits` in the setup: when a reading on this car needs a warning.
- `min` and `max` on a channel are now explained: the ends of a gauge.
- Standard channels `engine.hours`, `engine.coolant_pressure`, `vehicle.transmission_pressure` and `fuel.used`, with the units `h` and `L`. The registry is revision 3.
- `staleAfter` and `beyond` in the reference code.

## 0.3.0 (draft), 2026-12-22

From a review that tried to break 0.2. The reference reader still opens 0.2 logs.

Changed:

- A description must have `run`, different every time the device starts, so a restart is never missed.
- A `setup` line changes only the sections in it, and can say when something changed (`t`) or which run it corrects (`run`). Each run keeps its own setup.
- Within a run each stream's time must rise. The reader drops repeats and single wrong times.
- A sample with too few or too many values is skipped. It used to be read with its values in the wrong places.
- A damaged or newer description hides only what follows it. It used to stop the whole file from opening.
- Units, positions, part names and event types must be in the registry or under a domain, as channels must.
- A logger must write a newline before adding to an existing file. The reader also recovers a description that follows a cut-off line.

Added:

- The website, openenginetelemetry.org: a home page, and the specification built from `SPEC.md`.
- An optional checksum for each line on a plain serial link.
- `revision` in the registry, `registry` in a description, a list of positions, and a `turn` unit.
- Rules for unknown number types, reconnecting, resuming playback, sensor numbers that never move, and former names (`was`).

Fixed:

- OBD-II's throttle reading isn't 0 when closed, so it needs calibrating. It no longer claims a COVESA VSS match.

### Names

- The checker rejects a channel that is neither in the registry nor under a domain, such as `engine.speed`. Readers still show one.
- New standard channel `intake.vacuum`, for a sensor that reads vacuum rather than absolute pressure.
- The registry lists the matching COVESA VSS 6.0 signal for 14 channels, as `vss`.

## 0.2.0 (draft), 2026-12-22

The first version here.

- One description shared by two formats: logging (`.oet`, also over USB) and streaming over Bluetooth Low Energy.
- Channel registry, JSON Schema, reference reader and writer, checker, and an Arduino example.
