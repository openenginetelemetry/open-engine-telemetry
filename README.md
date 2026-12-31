<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/open-engine-telemetry-horizontal-white.svg">
  <img src="brand/open-engine-telemetry-horizontal-black.svg" alt="" width="480">
</picture>

# Open Engine Telemetry

An open format for the readings you tune an engine by: RPM, lambda, manifold pressure, battery, and any sensor you add. It works for any engine, and it's especially useful on carbureted and older ones, where there's no engine computer to ask. It's meant to let any logger feed any app, and any app open any log, without knowing the other's maker.

**Version 0.3, a draft.** Anything can change until 1.0. Try it and tell us what's missing, but don't ship a product on it yet.

A device says what it measures, then sends numbers:

```text
{"oet":"0.3","run":41,"streams":[{"id":1,"everyMs":50,"channels":[{"id":"engine.rpm","unit":"rpm"},{"id":"mixture.lambda","unit":"lambda"}]}]}
[1,61000,820,0.98]
[1,61050,835,0.97]
```

That is a complete log, and also what a device prints over USB. Classic Bluetooth and Wi-Fi can carry the same text. Over Bluetooth Low Energy the same readings travel as packed frames. **[Read the specification](SPEC.md).**

## Start here

| You make | Start from |
| --- | --- |
| A logger board of your own | [`starter/`](starter), ESP32 firmware for USB, Bluetooth and an SD card, with instructions for a coding agent |
| Something on an Arduino or ESP32 | [`arduino/`](arduino), a library. [`examples/arduino/arduino.ino`](examples/arduino/arduino.ino) does without one |
| A Bluetooth logger on another chip | [Streaming](SPEC.md#part-3-streaming), [`examples/description.json`](examples/description.json) |
| An app or an analysis tool | [`oet.mjs`](oet.mjs), [`examples/drive.oet`](examples/drive.oet), and [the simulator](#test-an-app-without-a-car) for live readings |
| Something the format has no name for | [Extending the format](SPEC.md#extending-the-format), [`examples/extensions.oet`](examples/extensions.oet) |
| Support for a device that already exists | [Devices that already exist](SPEC.md#devices-that-already-exist) |

`oet.mjs` is a reference reader and writer for Node and the browser, with no dependencies:

```js
import { readFileSync } from 'node:fs';
import { channel, readLog } from './oet.mjs';

const log = readLog(readFileSync('examples/drive.oet', 'utf8'));
const { timeMs, values } = channel(log.parts[0], 'engine.rpm');
```

It's also on npm. Run `npm install open-engine-telemetry`, then import from `'open-engine-telemetry'`.

## See it live

![A terminal showing the starter's demo over Bluetooth: engine speed, wideband output, battery and lambda, each with its value now, a bar, its lowest and highest, and a small graph of the last few seconds.](starter/tools/logger.png)

[`starter/tools/logger.py`](starter/tools/logger.py) shows what a logger sends, live in a terminal, and can save it as a log. It runs on **Mac, Windows, Linux and WSL**, over USB or Bluetooth Low Energy. It needs Python 3.9 or later and gets the rest itself:

```bash
python3 starter/tools/logger.py
```

On Windows, type `py` in place of `python3`. It should work with any logger that sends this format: over USB as text at 115200 baud, or over Bluetooth Low Energy. The picture shows the made-up readings of the [starter's](starter) demo.

## Test an app without a car

[`starter/tools/simulator.py`](starter/tools/simulator.py) turns a computer into a Bluetooth logger with made-up readings, for testing a phone app or a gauge. It runs on a **Mac, on Windows and from WSL**:

```bash
python3 starter/tools/simulator.py
```

It opens a page with a slider for each sensor. You can add any standard sensor or your own, run a made-up drive or replay a log, and see what your app does when a sensor is unplugged, samples get lost or the device vanishes. Everything it sends is marked as simulated. A spare ESP32 on USB can do the Bluetooth in the computer's place, with a PIN if you want one. **On a Mac you need that:** a phone could connect to our Mac, but apps didn't list it. [How to use it](starter/README.md#test-a-phone-app-or-a-gauge).

## Check your work

You need Node 22 or later.

```bash
npx open-engine-telemetry my-device.json my-drive.oet
```

It checks a device's description or a log against the format, and gives the line of each problem. The website's "Check a log" page does the same in a browser, without sending the file anywhere. In a copy of this repository, `npm ci` and then `npm run check` runs the examples and tests.

## What's here

| | |
| --- | --- |
| [`SPEC.md`](SPEC.md) | The specification, and why it is this way |
| [`registry.json`](registry.json) | Standard channels, units, positions, events and carburetor parts |
| [`schema/line.schema.json`](schema/line.schema.json) | JSON Schema for one line of a log |
| [`oet.mjs`](oet.mjs), [`oet.d.mts`](oet.d.mts) | Reference code, with types |
| [`arduino/`](arduino) | A library for Arduino boards and the ESP32 |
| [`starter/`](starter) | A logger's firmware to build on, for an ESP32. `npm run release` writes this and the library as projects that stand alone, for [the starter's](https://github.com/openenginetelemetry/open-engine-telemetry-starter) and [the library's](https://github.com/openenginetelemetry/open-engine-telemetry-arduino) own repositories |
| [`examples/`](examples) | A description, three logs, an Arduino sketch |
| [`guides/`](guides) | How-to guides with code: ESP32, SD card, Bluetooth, Python, CSV |
| [`site/`](site) | The website, openenginetelemetry.org. `npm run site` builds it |

## Taking part

You don't need permission to add a sensor: put it under a domain you own, such as `example.com/knock_level`. [Extending the format](SPEC.md#extending-the-format) shows how, for sensors and everything else. To propose a standard one, or a change to the format, see [CONTRIBUTING.md](CONTRIBUTING.md). Report a security problem [privately](SECURITY.md).

Started by the maker of [CarbScope](https://carbscope.com), a data logger for carbureted engines. The format isn't tied to it.

This project isn't connected with, or endorsed by, OpenTelemetry®, the Linux Foundation's project for monitoring software. Please write the name in full, as "Open Engine Telemetry".

## License

[Apache License 2.0](LICENSE), for the specification as well as the code. You can use it in closed and commercial products.
