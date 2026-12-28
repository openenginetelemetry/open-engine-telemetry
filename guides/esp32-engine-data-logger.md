# Build an ESP32 engine data logger

This sketch reads engine speed and a wideband 20 times a second and sends them over USB, as lines of text that any Open Engine Telemetry app can read. It needs no library beyond the ESP32 board package.

## What you need

- An ESP32 board with pins 27 and 34, such as an ESP32 DevKit
- A tach signal turned into clean 0 to 3.3 V pulses
- A wideband controller with a 0 to 5 V output, and two resistors: 20k and 10k

## Wire it

| From | To |
| --- | --- |
| Tach circuit's output | Pin 27 |
| Wideband output, through the 20k resistor | Pin 34 |
| The 10k resistor | Between pin 34 and ground |
| Wideband and tach circuit's ground | The board's ground |

**Never connect the ignition coil to the board.** Its wire can carry hundreds of volts. Use a tach adapter, or a circuit with an optocoupler, that gives 3.3 V pulses.

The resistors bring the wideband's 5 V down to about 1.7 V. An ESP32 pin can't take 5 V.

## The sketch

[esp32-usb.ino](esp32-usb/esp32-usb.ino)

**Not tried on a real board yet.** It compiles for an ESP32, and on a simulated one its output passes the checker. If you run it, [tell us how it went](https://github.com/openenginetelemetry/open-engine-telemetry/discussions).

## Make it yours

- **Pulses per turn:** set `kPulsesPerTurn` for your engine. A tach signal from a single coil has half as many pulses as the engine has cylinders.
- **Wideband:** the two `points` turn volts into lambda. Take them from your controller's manual.
- **More sensors:** add the channel to the text in `describe`, and print its value in the same place in `loop`. Use [a standard name](../registry.json) where there is one.

## Check it

1. Load the sketch, and open the serial monitor at 115200 baud. The first line starts with `{"oet"`.
2. Close the monitor and save what it prints to a file ending in `.oet`. [The starter's live view](../starter/README.md#try-it-with-nothing-wired) does that, and shows the readings while it saves.
3. Open the file in [Check a log](https://openenginetelemetry.org/check/). It should find no problems.

A line such as `[1,61000,820,2.5]` is stream 1, at 61,000 ms, with 820 rpm and 2.5 V.

## Next

- [Log to an SD card instead](esp32-sd-card-engine-logger.md)
- [Read the log in Python](read-engine-log-python.md)
- [Send readings over Bluetooth](esp32-bluetooth-engine-data.md)
