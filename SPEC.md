# Open Engine Telemetry: the specification

**Version 0.3, draft.** How a device saves and sends an engine's readings, so that an app can use them without knowing who made the device. It works for any engine, and it's especially useful on carbureted and older ones, where there's no engine computer to ask.

| You make | Start from |
| --- | --- |
| A logger on USB or an SD card | [`examples/arduino/arduino.ino`](examples/arduino/arduino.ino) |
| A Bluetooth logger | [Streaming](#part-3-streaming), [`examples/description.json`](examples/description.json) |
| An app or an analysis tool | [`oet.mjs`](oet.mjs), both formats with no dependencies; [`examples/drive.oet`](examples/drive.oet) |
| Something the format has no name for | [Extending the format](#extending-the-format), [`examples/extensions.oet`](examples/extensions.oet) |
| Support for a device that already exists | [Devices that already exist](#devices-that-already-exist) |

![Sensors, such as a tach, an air-fuel sensor or any other, feed a logger. The logger says what it measures, then sends numbers. They go three ways: to a file ending in .oet, to keep; over USB, to a computer; or over Bluetooth, to a phone. Any app can use them, for gauges, charts and tuning tools.](site/connect.svg)

A device first sends [a description](#part-1-the-description) of what it measures, then the numbers. There are two formats for the numbers, and both use the same description:

| | Streaming | Logging |
| --- | --- | --- |
| Carried by | Bluetooth Low Energy | A text file, `.oet` |
| A sample | Packed numbers, 8 bytes and up | A line: `[1,1000,820,2.5]` |
| If something is lost | A sequence number shows it | Every whole line before the cut still reads |

**USB is the logging format, live.** What a device prints is already a log, so saving it to a file is all a recorder does. [Classic Bluetooth and Wi-Fi](#over-classic-bluetooth-or-wi-fi) carry the same text.

**You can support just one.** A device or app conforms to streaming, to logging, or to both, and should say which. Both need [the description](#part-1-the-description); neither needs the other.

"Must" marks what a conforming device or app has to do. The [glossary](#glossary) explains the words used here.

## What it is, and what it isn't

**It is** a way to write down an engine's readings and the car's setup, so that devices and apps from different makers can share them.

**It isn't:**

- an app, a logger or a cloud service. It is the format between them
- tuning advice. It carries what was measured, not what to do about it
- a way to control an engine or change a device's settings

## Part 1: The description

The description says what a device measures. An app needs it to make sense of the numbers. This one is for a logger with an engine speed input, a wideband and a knock sensor:

```json
{
  "oet": "0.3",
  "run": 41,
  "device": { "make": "Example", "model": "Two-sensor logger", "firmware": "1.0" },
  "streams": [
    { "id": 1, "everyMs": 50, "channels": [
      { "id": "engine.rpm", "unit": "rpm" },
      { "id": "input.voltage", "unit": "V", "name": "Wideband output" } ] },
    { "id": 2, "staleMs": 3000, "channels": [ { "id": "example.com/knock_level", "unit": "%", "name": "Knock level" } ] }
  ],
  "calculated": [
    { "id": "mixture.lambda", "unit": "lambda", "from": "input.voltage", "points": [[0.5, 0.578], [4.5, 1.224]] }
  ]
}
```

### Runs

`run` identifies one start of the device. It must be different every time the device starts, so that a restart is never mistaken for a gap. Use a number or a short text, such as a counter kept in memory that survives power-off, or 32 random bits.

Everything with the same `run` is on one clock. A device whose clock wraps back to zero starts a new run too.

### Streams

A stream is a group of channels sampled together. Give slow sensors a stream of their own, at their own pace.

**Say how long a reading stays good.** `"staleMs": 3000` on a stream means three seconds:

- The device must send a sample at least that often, even when nothing has changed.
- When none comes in that time, an app must stop showing the last one as current.

A steady stream needs only `everyMs`, the time between samples. It is stale after two seconds or five samples' time, whichever is longer. A stream with neither can't show that its sensor died, so give it one.

### Channels

A channel is one thing measured.

| Field | What it says |
| --- | --- |
| `id` | What is measured. See [Channel names](#channel-names) |
| `unit` | Its unit. Always send it, so an app can show a channel it has never heard of |
| `name` | What to call it, in your own words |
| `position` | Which one it is, in the registry's words: "left", "bank 1", "cylinder 3", "front primary". Say it any other way in `name` |
| `min`, `max` | The ends of a gauge, such as 0 and 6000 for `engine.rpm` |
| `source` | What measured it, such as "wideband over CAN" or "phone GPS" |
| `states` | Names for whole numbers, such as `{"0": "off", "1": "warming up"}` |

**`min` and `max` are only a hint for drawing a gauge.** A reading beyond them is still a reading, so don't clip or drop it. It isn't a warning either: that is what [limits](#limits) are for.

### Channel names

**Use the standard id when there is one.** `registry.json` lists them, each with one fixed unit. `intake.map` is always absolute kPa. An app can show inHg or psi if its driver wants, but the data never varies.

**Put your own channels under a domain you control,** such as `example.com/knock_level`. Nobody has to approve it, and it can't collide with anyone else's. Use the registry's units for them as well, such as `kPa` for any pressure. A unit it doesn't have goes under your domain, and so do positions, parts and events it doesn't have. See [Extending the format](#extending-the-format).

**A name without a domain must be in the registry.** This goes for channels, units, positions, parts and events. A checker rejects `engine.speed`, because the standard id is `engine.rpm`. A reader still shows it.

**Number a second sensor of the same kind:** `mixture.lambda`, then `mixture.lambda.2`. A number belongs to one input for good. If the first of two sensors is unplugged, the other is still `mixture.lambda.2`.

**You can say which registry you used.** The registry's `revision` goes up with each addition. With `"registry": 2` in a description, an older checker knows that a name it lacks may be new and not a mistake.

### Vacuum, lambda and throttle

- **Vacuum has two ids, by what the sensor reads.** One that reads absolute pressure sends `intake.map`. One that reads vacuum against the surrounding air sends `intake.vacuum`. An app can work out vacuum from `intake.map` and `ambient.pressure`.
- **Send lambda, not AFR.** AFR depends on the fuel: lambda 1.00 is 14.7 on pure gasoline and about 14.1 on E10. AFR is lambda times the fuel's ratio, which a log's setup has.
- **Calibrate an OBD-II throttle reading** before sending it as `intake.throttle`. It is usually a few percent when closed.

### Matching OBD-II and VSS

Where OBD-II measures the same thing, the registry uses its unit and lists its Mode 01 PID. `vss` is the matching signal in [COVESA VSS](https://github.com/COVESA/vehicle_signal_specification) 6.0. It is given only where the unit and meaning are the same, so the number copies straight across. Throttle has none, because of the calibration above.

### Calculated channels

A device often knows only a voltage. `calculated` says what the voltage means, by straight lines between points. In the example above, 0.5 V is lambda 0.578 and 4.5 V is lambda 1.224.

Calculated channels aren't sent. The raw volts stay in the log, so a sensor set up wrong can be put right afterwards. Beyond the points there is no reading, unless `outside` is `"clamp"`.

### No reading

**No reading is never zero.** A stopped engine is 0 rpm. A tach that isn't connected is no reading: `null` in a log, a reserved number in a stream.

Many microcontrollers print a failed reading as `nan`. That isn't JSON and spoils the whole line, so print `null`.

### Simulated readings

`"simulated": true` marks a demo or a bench source, and a reader must show it.

## Part 2: Logging

A log is a text file with one JSON value on each line. This is a short one:

```text
{"oet":"0.3","run":41,"streams":[{"id":1,"channels":[{"id":"engine.rpm","unit":"rpm"}, …
{"log":{"id":"3f0f6c1e-0f0b-4c56-9d6b-1f6a7f0f3a11","title":"Idle, then a pull"}}
{"setup":{"fuel":{"stoich":14.1},"carburetors":[{"model":"4150","parts":[{"part":"main_jet","position":"primary","size":"68"}]}]}}
[1,61000,820,2.5]
[2,61010,12]
[1,61050,835,null]
{"clock":{"t":61060,"utc":"2026-12-22T01:00:00Z"}}
{"event":{"t":61100,"type":"mark"}}
```

- The text is UTF-8, and each line ends in a newline.
- The file name ends in `.oet`, or `.oet.gz` when compressed.
- One drive is one log. A file can hold several, [one after another](#several-logs-in-one-file).

### What each line says

**A line starting with `[` is a sample.** It has the stream's id, the time in milliseconds on the device's clock, then a value for each of that stream's channels, in order. `[1,61000,820,2.5]` is stream 1, at 61,000 ms, with 820 rpm and 2.5 V.

**Any other line is an object with one key:**

| Key | What it says |
| --- | --- |
| `oet` | The description. It comes before any sample |
| `log` | About the log: its `id`, `title` and `app`. The `id` never changes, so a log opened twice is one log. The last value of each wins |
| `setup` | The car: vehicle, engine, fuel, weather, warning limits, and each carburetor's parts. See [Setup](#setup) |
| `clock` | What the real time was at `t`. Many loggers have no clock, so it can come at any point, whenever a phone or GPS supplies it. `estimated` marks a guess |
| `event` | A moment or a stretch of time: `mark`, `note`, `change`, `fault`, `pull`, or your own, such as `example.com/lap`. See [Events](#events) |
| `example.com/…` | [A line of your own](#an-event-or-a-line-of-your-own) |

### Writing a log

- **Write each line as it happens.** A device or app must not hold a log in memory until the end. Make sure each line reaches the card at least every few seconds (`flush`, `fsync`).
- **Before adding to a file that exists, write a newline.** The file may end in half a line, which would otherwise swallow the description after it.
- **Give a sample exactly its stream's values,** no more and no fewer.
- **Within a run, each stream's time rises.** Every sample is later than the stream's one before.
- **Leave a gap in time as a gap.** Don't fill it.

### Reading a log

- **Skip what isn't a whole line.** If the power went, the last line may be cut. Skip it and keep the rest. Skip lines starting with `#`, and any others that aren't JSON.
- **Skip a sample with too many or too few values,** because you can't tell which is missing.
- **Drop a sample that isn't later than the one before it** in its stream and run. If it is later than the one before that, the one before had the wrong time, and goes instead.
- **Another `run` is another start of the device,** on a new clock. A different description with the same `run` carries on with the same clock. The same description again changes nothing.
- **A description you can't use hides only what follows it.** Keep what came before, skip samples until the next description you can use, and say so. On a live link, an app can ask for it again.

### Several logs in one file

Logs joined end to end are a valid file, which is all a backup has to be. A `log` line with another `id` starts another log, so every log in such a file must have an `id`. Put the `log` line straight after the description.

### Setup

`setup` says what the car was. It has these sections: `vehicle`, `engine`, `fuel`, `ambient`, `limits`, `carburetors`, and [`ext`](#more-about-something-standard-ext) for your own. `schema/line.schema.json` lists the fields of each, with the unit in the name where there is one: `displacementCc`, `tempC`.

**A carburetor's part** has a `size` as marked on it ("68"), a `value` with a `unit`, or both. The registry has part names.

**A later line changes only the sections in it,** so putting the fuel right leaves the jets alone. `null` takes a section out. When a line applies depends on what it has:

| Line | Means |
| --- | --- |
| `{"setup":{"fuel":{"stoich":14.1}}}` | It was so for the whole of this run, and is for the runs after it |
| `{"setup":{"t":900000,"carburetors":[…]}}` | It was changed at that time: earlier samples keep what they had |
| `{"setup":{"run":41,"fuel":{"stoich":14.7}}}` | A correction to run 41 alone |

A new run starts with the setup the one before it ended with.

### Limits

`limits` says when a reading on this car needs a warning. They are in the setup because they belong to the engine, not to the sensor or its maker. Here, oil pressure below 100 kPa and coolant above 105 °C:

```json
{"setup":{"limits":{"engine.oil_pressure":{"below":100},"engine.coolant_temp":{"above":105}}}}
```

- Name each limit by a channel's id, and give it in that channel's unit. It has `below`, `above` or both.
- **They color a gauge or sound a warning, and nothing else.** They aren't tuning advice, and must not control the engine.
- **A `below` limit waits for a running engine.** Oil pressure is zero in a parked car, so an app that has `engine.rpm` ignores `below` while it is 0.
- No reading is neither below nor above. A limit for a channel the log doesn't have is ignored.
- The driver sets them. An app must not make them up, and should say where any it suggests came from.

### Events

An event is a moment, at `t`. One that lasts also has `durationMs`, and covers the time from `t` to `t` + `durationMs`. This pull lasted 8.2 seconds:

```json
{"event":{"t":61100,"type":"pull","durationMs":8200}}
```

- **Everything in a run is on one clock,** so the samples of that pull are the ones between those times. They need no label of their own.
- **Write the line when the event ends.** Its `t` is then earlier than the samples just before it, which is fine: only a stream's own samples must be in order.
- An event stays within one run.

### Over USB

A device sends the same lines as a log, at 115200 baud unless its maker says otherwise. So that an app can join at any time, it sends the description:

- at the start
- at least every five seconds after that
- at once when a `?` arrives

**A plain serial link can garble a line** and leave it looking right, so a device on one may end every line with a checksum. That is a `*`, then two hex digits: every byte before the `*` XORed together.

```text
[1,61000,820,2.5]*3F
```

If the description has one, every line after it must, and a reader skips a line whose checksum is wrong or missing. An app leaves checksums out of the log it saves. Native USB checks its own data and doesn't need this.

### Over classic Bluetooth or Wi-Fi

Any link that carries text both ways can carry the same lines, by the rules for USB: the description first, again every five seconds, and at once after a `?`.

- **Classic Bluetooth** acts as a serial cable (the Serial Port Profile), as the common Arduino modules do. The wire between the microcontroller and the module can garble a line, so a checksum helps there. iPhone apps can't use it unless the device is in Apple's accessory program (MFi). For phones, use [Bluetooth Low Energy](#part-3-streaming).
- **Wi-Fi** carries the lines over a TCP connection or a WebSocket. Each connection starts with the description, and a WebSocket message holds whole lines. If a connection can't keep up, [drop whole samples](#when-a-link-or-card-cant-keep-up). Anyone on the network can read them, so put a password on it. A web page opened over `https` usually can't connect to a device this way; an installed app can.

**Neither has been tried on a real device yet.** How an app finds a device on a network, and on which port, isn't settled. If you build one, tell us what worked.

### Location

Latitude and longitude show where someone lives. An app must leave them out of a log it shares unless the driver asks for them, and should leave out `device.serial`.

## Part 3: Streaming

Streaming sends live readings over Bluetooth Low Energy, which iPhone apps, Android and Chrome can use. A device advertises one service, and these are its parts. Numbers are little-endian.

| | UUID |
| --- | --- |
| Service, advertised | `af0f6710-90d1-4777-b219-2f6ac9ec0921` |
| Control (write, notify) | `86dbd266-d491-483f-9528-80163081ee17` |
| Live (notify) | `e7cb02a3-b05c-4bb5-9b0b-ac8c52c2061c` |
| Playback (notify), if the device stores drives | `3d1c0f52-6a0e-4b7d-9c55-0f4be2a71d36` |

An app asks for the description on [Control](#control), then subscribes to Live. Samples then arrive in [frames](#frames).

![The app asks the device: What do you measure? The device answers with the description, in chunks. The app asks: Send me live readings. The device sends sample 1, sample 2, sample 3, and so on.](site/connecting.svg)

### Frames

A frame is one notification: 8 bytes, then the stream's channels in order with nothing between them. For Bluetooth, the description also has a `layout` number, and says how each channel is packed:

```json
{ "id": "input.voltage", "unit": "V", "type": "u16", "scale": 0.001 }
```

The bytes of a frame:

| Byte | Type | Field |
| --- | --- | --- |
| 0 | u8 | stream id |
| 1 | u8 | layout |
| 2 | u16 | sequence, counting this stream's samples; wraps |
| 4 | u32 | milliseconds on the device's clock |
| 8 | | the channels |

The sample `[1,61000,820,2.5]` as a frame of 12 bytes, with both channels `u16` and the voltage scaled as above. The first 8 bytes are the header, and the shaded ones are the channels:

![Bytes 0 to 3: stream 01, which is 1; layout 01, which is 1; sequence 2A 00, which is 42. Bytes 4 to 7: time 48 EE 00 00, which is 61000 ms. Bytes 8 to 11: engine.rpm 34 03, which is 820 rpm; input.voltage C4 09, which is 2500 × 0.001 = 2.5 V.](site/frame.svg)

### Unpacking a reading

- **The reading is the number × `scale` + `offset`.** Types are `u8`, `i8`, `u16`, `i16`, `u32`, `i32` and `f32`.
- **One number in each type means no reading:** the largest for `u8`, `u16` and `u32`, the smallest for `i8`, `i16` and `i32`, and NaN for `f32`.
- **A stream with a number type you don't know can't be unpacked.** Leave that stream out and read the others.
- **A gap in the sequence is lost samples.** An app logs what arrived.

![The device sends samples 41, 42, 43 and 44, but sample 43 never arrives. The app gets 42, then 44, so it knows one is missing.](site/lost-sample.svg)

### Sending frames

- **A reading too big for its type** is sent as the nearest that fits.
- **A frame must fit one notification,** which is the link's MTU less 3 bytes. A device leaves out a stream that doesn't fit; it never cuts one. Keep the essential channels to 12 bytes, which fits any link.
- **A frame can carry several samples** if the stream has `everyMs`, which makes fast streams practical. The first has the frame's sequence and time. Each next one is one later in sequence and `everyMs` later in time.

### When the description changes

`layout` changes whenever anything else in the description does, except `run`. An app must not read a frame that has another layout: it asks for the description again.

There are only 256 layout numbers, so one can come round again. Ask for the description after every reconnect too, and never read frames by a description from an earlier connection.

### Control

An app writes commands to Control, and the device answers there. A command is 9 bytes: u8 op, u32 stored drive, u32 from.

| Op | Asks for | `from` |
| --- | --- | --- |
| 1 | The live description | byte offset |
| 2 | The stored drives: `{"logs":[{"id":7,"durationMs":1800000,"samples":45000}]}` | byte offset |
| 3 | A stored drive's description | byte offset |
| 4 | Play a stored drive | time in it, ms |
| 5 | Stop playing | |

**Ops 1 to 3 answer with JSON, in chunks.** Each chunk is u8 op, u32 offset, u32 total length, then the bytes. After a gap, ask again from the offset you need. The whole JSON is at most 65,536 bytes.

**Any other answer is a result:** u8 op + 128, then u8 result.

| Result | Means |
| --- | --- |
| 0 | Done. Playback ends with this |
| 1 | Not understood |
| 2 | No such drive |
| 3 | Busy |
| 4 | Failed |

### Stored drives

**A stored drive is played back as a stream:** the same frames, on Playback, as fast as the link takes them. How a device stores a drive is its own business, and none of it has to be published or fixed forever.

If the link drops, play again from the earliest of your streams' last times, and drop the samples you already have in each stream.

![The app asks: What did drive 7 measure? The device sends its description. The app asks: Play it from the start. The device sends the samples up to 61,000 ms. The link drops, then the app reconnects. It asks what drive 7 measured and gets its description again, then asks: Play it from 61,000 ms. The device sends the rest of the samples, then: Done.](site/resuming.svg)

### Pairing

A device may require pairing. Without it anyone nearby can read the samples.

## When a link or card can't keep up

A card can stop for a moment to tidy itself, and a phone can go out of range. The sensors carry on, so a device needs a plan.

- **Don't hold up a reading to wait for a card or a link.** Put samples in a buffer of a fixed size, and send or save them from there. How big it is depends on the device.
- **When the buffer is full, drop samples, the oldest first.** Drop whole ones: never part of a line or a frame. Keep the other lines, above all the description, because the samples can't be read without it.
- **The loss must show.** Over Bluetooth, number a sample when it is taken, not when it is sent, so that a gap in the sequence shows it. In a log or over USB, write one `fault` event for each stretch of lost samples, once there is room again:

```json
{"event":{"t":61500,"type":"fault","durationMs":400,"text":"The card fell behind: 8 samples lost"}}
```

**Playing back a stored drive is different.** Nothing is dropped: the device waits for the link, and the app can ask again.

## Extending the format

You can add anything the format doesn't have, without asking anyone. Every name of your own goes under a web domain you control, so it can't collide with anyone else's. Here, `example.com` stands for yours.

**Look in `registry.json` first.** A reading under a standard id works in every app; one under your domain only shows there as a number with a unit.

`examples/extensions.oet` is a whole log with each example below in it.

| To add | Do this | Needs agreement? |
| --- | --- | --- |
| A sensor nobody has thought of | [A channel](#a-channel-of-your-own) under your domain | No |
| A unit, position or carburetor part | [A name](#a-unit-position-or-part) under your domain | No |
| Something that happened | [An event type](#an-event-or-a-line-of-your-own) under your domain | No |
| More about something the format already has | [`ext`](#more-about-something-standard-ext), keyed by your domain | No |
| Any other data of your app's | `ext`, or [a log line](#an-event-or-a-line-of-your-own) of your own | No |
| A standard channel, unit, part, position or event | A line in `registry.json` | Yes; old apps still show it |
| Something a reader must understand to be right | A name in `requires` | Yes |

**A reader that doesn't know your additions must still read everything else right.** So they can add to what a standard name means, but not change it. The [rules for readers](#rules-for-readers) say what a reader does with one it doesn't know. It shows a channel by its name and unit. It ignores the rest, but keeps it if it writes the log out again.

### A channel of your own

```json
{ "id": "example.com/knock_level", "unit": "%", "name": "Knock level", "position": "bank 1", "min": 0, "max": 100 }
```

The id is your domain, a `/`, then a name in lowercase letters, digits and `_`, starting with a letter. Dots can group names, as in `example.com/knock.level`. Always give the channel a `name`, because that is what an app shows.

Everything else works as it does for a standard channel:

- A second one is `example.com/knock_level.2`.
- It can be [calculated](#calculated-channels).
- It can have a [limit](#limits).
- It is packed for Bluetooth the same way.

A limit for it, in the setup:

```json
{"setup":{"limits":{"example.com/knock_level":{"above":40}}}}
```

### A unit, position or part

Use the registry's word if it has one. If not, put yours under your domain, wherever the standard word would go:

```json
{ "id": "example.com/choke_setting", "unit": "example.com/notches", "name": "Choke setting" }
```

```json
{ "id": "intake.air_temp", "unit": "degC", "name": "Air in the carburetor spacer", "position": "example.com/spacer" }
```

```json
{"setup":{"carburetors":[{"model":"4150","parts":[{"part":"example.com/booster_insert","position":"primary","size":"B2"}]}]}}
```

A standard channel always keeps its standard unit. A unit of your own is only for a channel or part of your own.

### More about something standard: `ext`

`ext` holds extra facts about something the format already has. It is an object with a domain for each key, and what is inside a domain is up to its owner. It can go in the description, a channel, the `log` line, an `event`, the `setup`, a limit and a carburetor.

On a channel, here how its sensor counts:

```json
{ "id": "engine.rpm", "unit": "rpm", "ext": { "example.com": { "pulsesPerTurn": 4 } } }
```

In the setup, for facts about the car that the other sections have no place for. Two apps can each keep their own:

```json
{"setup":{"ext":{"example.com":{"axleRatio":3.55,"tireDiameterMm":660},"example.org":{"session":"Practice 2"}}}}
```

**In the setup, a later line replaces only the domains in it,** each as a whole. After this one, for bigger tires put on at 61200 ms, `example.org` still has its session. `axleRatio` is sent again because it would otherwise be gone:

```json
{"setup":{"t":61200,"ext":{"example.com":{"axleRatio":3.55,"tireDiameterMm":680}}}}
```

`ext` in a description is part of it, so over Bluetooth a change there changes `layout` too.

### An event or a line of your own

An event of your own has a time and a type, like any other, and `durationMs` if it [lasts](#events). `text` is what an app that doesn't know the type can show, and `ext` has the details for one that does:

```json
{"event":{"t":61100,"type":"example.com/lap","text":"Lap 2 starts","ext":{"example.com":{"lap":2}}}}
```

For anything else in a log, write a line of your own: an object with one key, a name under your domain. If it belongs to a moment, give it a `t` on the device's clock, as an event has:

```json
{"example.com/knock_map":{"t":61100,"rpm":[2000,3000,4000],"level":[8,13,21]}}
```

Events and lines are for logs and the links that carry their text. Bluetooth Low Energy carries only the description and samples, so there a device sends what changes as a channel.

### When it becomes standard

If other makers would measure it too, propose it for the registry. When a maker's own channel becomes standard, the registry lists its old ids under `was`, so an app can treat old logs the same.

After 1.0 nothing in the registry changes its meaning or unit. It gets a new id instead.

## Rules for readers

1. Check `oet` first. Before 1.0 every 0.x may differ, so refuse those you don't know. From 1.0, refuse only a higher first number.
2. Refuse a description whose `requires` names something you don't know, and say so.
3. Ignore keys and lines you don't know, but keep them if you write the log out again.
4. Show a channel you don't know by its `name` or id, and its unit. Don't guess what it means.
5. Treat every description and log as untrusted: limit its size, and show its text as text.

## Devices that already exist

A device with a format of its own doesn't have to change. An app can turn its readings into a description and samples as they arrive, and save them as a log. Put anything without a standard name under the maker's domain.

## Why it is this way

- **Text for logs, though binary is smaller.** One real 27-minute drive, 41,074 samples of 10 channels, is 2.5 MB, or 0.48 MB compressed. Anyone can read it in ten years with no library.
- **Binary for Bluetooth, though text is simpler.** As text with names, a sample of that drive is about 300 bytes, two packets on a phone. Packed it is a few dozen.
- **Not CSV for logs.** It has no place for the setup, units or two sampling rates. It is a good export, for spreadsheets and other log viewers.

Not in 0.3: changing a device's settings, deleting its stored drives, and crank-angle data.

### Why a new format

Good formats already exist for live data and for logs. We didn't find one that covers live readings, saved recordings and a carburetor's setup together, that a small microcontroller can write, and that anyone can extend without asking.

It doesn't have to replace what you use. A device or app can support this beside another format, and an app can [convert](#devices-that-already-exist) what an existing device sends.

## Glossary

| Word | Means |
| --- | --- |
| Channel | One thing measured, such as engine speed |
| Description | What a device says about itself first: its channels and their units |
| Frame | One Bluetooth message, with one or more samples packed in it |
| Lambda | Air-fuel ratio divided by the ratio that burns all the fuel with all the air. 1 is exactly that, below 1 is rich, above 1 is lean |
| Layout | A number that changes when a Bluetooth device's description does |
| Log | A file of readings, usually one drive |
| Registry | The list of standard names and units, `registry.json` |
| Run | One start of a device, from power on to power off |
| Sample | One reading of every channel in a stream, at one time |
| Setup | What the car was: its engine, fuel, jets and warning limits |
| Stream | Channels that are read together, at the same pace |
