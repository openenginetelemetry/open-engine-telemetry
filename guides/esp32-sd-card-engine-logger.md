# Log RPM and a wideband to an SD card with an ESP32

This sketch writes engine speed and air-fuel readings to a card 20 times a second. Each time the board starts it makes a new file, such as `drive-0041.oet`, which any Open Engine Telemetry app can open.

## Wire it

Wire the tach and wideband as in [the ESP32 logger guide](esp32-engine-data-logger.md#wire-it), with its warning about the ignition coil. Then add a 3.3 V SD card module:

| Card module | ESP32 |
| --- | --- |
| CS | Pin 5 |
| SCK | Pin 18 |
| MISO | Pin 19 |
| MOSI | Pin 23 |
| 3.3 V and ground | 3.3 V and ground |

Format the card as FAT32.

## The sketch

[esp32-sd.ino](esp32-sd/esp32-sd.ino)

**Not tried on a real board yet.** It compiles for an ESP32, and on a simulated one the log it writes passes the checker. If you run it, [tell us how it went](https://github.com/openenginetelemetry/open-engine-telemetry/discussions).

## What happens when the power goes

Turning the key off cuts the power in the middle of writing. That's fine: every line is complete by itself, so an app skips the last half line and keeps the rest. The sketch makes sure that the readings reach the card every second, so about a second is the most you lose.

## How big the files get

About 20 bytes a line, 20 times a second, is roughly 1.5 MB an hour.

## Check it

Put the card in your computer and open the file in [Check a log](https://openenginetelemetry.org/check/). You'll see a chart of each reading and the line of any problem.

## Next

- [Read the log in Python](read-engine-log-python.md)
- [What to do when a card can't keep up](../SPEC.md#when-a-link-or-card-cant-keep-up)
- [Record the car's setup in the log](../SPEC.md#setup), such as its fuel and jets
