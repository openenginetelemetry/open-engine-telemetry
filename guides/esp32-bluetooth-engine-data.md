# Send engine data over Bluetooth from an ESP32

This sketch sends engine speed and manifold pressure over Bluetooth Low Energy, for a phone app, and over USB at the same time. The readings are made up, so you can try it with nothing wired.

## What you need

- An ESP32 board with Bluetooth Low Energy. Most have it, but the ESP32-S2 doesn't
- The Arduino IDE, with the ESP32 boards installed
- A phone, with a Bluetooth scanner app such as nRF Connect

## Add the library

1. In the Arduino IDE, choose Tools > Manage Libraries.
2. Search for `OpenEngineTelemetry`, and install it.

If it isn't listed, download [the library as a ZIP](https://github.com/openenginetelemetry/open-engine-telemetry-arduino/archive/refs/heads/main.zip), then choose Sketch > Include Library > Add .ZIP Library and pick that file.

[The library's own page](../arduino/README.md) lists everything it can do.

## The sketch

[BluetoothLogger.ino](../arduino/examples/BluetoothLogger/BluetoothLogger.ino)

If the sketch is too big for your board, choose "Huge APP" under Tools > Partition Scheme.

**Not tried with a phone yet.** This sketch compiles for an ESP32. The library it uses has sent simulated readings from a real one to a Mac. If you run it, [tell us how it went](https://github.com/openenginetelemetry/open-engine-telemetry/discussions).

## Check it

1. Open the serial monitor at 115200 baud. The first line starts with `{"oet"`, then a line follows for each sample.
2. Save what it prints to a file ending in `.oet`, and open it in [Check a log](https://openenginetelemetry.org/check/). It should find no problems.
3. In the scanner app, connect to "OET demo" and turn on notifications for the characteristic that starts with `e7cb02a3`. A packet of 12 bytes should arrive ten times a second.

The scanner shows bytes, not readings. [The specification](../SPEC.md#frames) says what each one is. To see the readings on a computer, use [the starter's live view](../starter/README.md#try-it-with-nothing-wired).

## Make it yours

- **Real readings:** replace `rpm` and `map` with your sensors, and take out `simulated()`. A sensor that isn't working is `NAN`, never 0.
- **More sensors:** add an `OetChannel`, and its reading in the same place in both `sample` calls. Use [a standard name](../registry.json) where there is one.
- **Privacy:** there is no pairing, so anyone nearby can read what it sends.

## Read it in an app

An app asks the board what it measures, then unpacks each packet by the answer. In JavaScript, [`oet.mjs`](https://openenginetelemetry.org/oet.mjs) has both: `command` and `DocumentReader` for the question and its answer, and `decodeFrame` for a packet. [Streaming](../SPEC.md#part-3-streaming) in the specification has every step.

## Next

- [Wire a tach and a wideband](esp32-engine-data-logger.md)
- [Start from a whole logger project](../starter/README.md), with USB, Bluetooth and an SD card
