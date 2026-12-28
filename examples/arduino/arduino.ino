// The smallest Open Engine Telemetry device: an Arduino Uno or Nano, USB serial, three channels. It says what it measures, then
// sends it. What it prints is already a log: save it to a file ending in .oet, or print the same lines to an SD card.
// On a card, print an empty line first and call flush() every second or two: a power cut can leave half a line at the end.
// A card can also stall for a moment: "When a link or card can't keep up" in SPEC.md says what to do.
// Put your tach reading in readRpm(). A0 is a wideband gauge's 0-5 V output, on a 5 V board.
// A1 is a sensor the format has no name for, here a knock module's 0-5 V output. Its name goes under a web domain you
// control, in place of example.com. To add another, describe it in the text below and print its reading in the same place in loop().
// With nothing wired to A1 its numbers mean nothing, so take it out of both.
#include <EEPROM.h>

// The description, but for the run number, which goes between these two.
const char kStart[] PROGMEM = "{\"oet\":\"0.3\",\"run\":";
const char kRest[] PROGMEM =
    ",\"device\":{\"make\":\"Example\",\"model\":\"Three-channel logger\"},"
    "\"streams\":[{\"id\":1,\"everyMs\":50,\"channels\":[{\"id\":\"engine.rpm\",\"unit\":\"rpm\"},"
    "{\"id\":\"input.voltage\",\"unit\":\"V\",\"name\":\"Wideband output\"},"
    "{\"id\":\"example.com/knock_level\",\"unit\":\"%\",\"name\":\"Knock level\",\"min\":0,\"max\":100}]}],"
    "\"calculated\":[{\"id\":\"mixture.lambda\",\"unit\":\"lambda\",\"from\":\"input.voltage\",\"points\":[[0.5,0.578],[4.5,1.224]]}]}";

unsigned long run, lastDescribed, lastSample;

// NAN is no reading. A stopped engine is 0.
float readRpm() { return NAN; }

void describe() {
  Serial.print((const __FlashStringHelper*)kStart);
  Serial.print(run);
  Serial.println((const __FlashStringHelper*)kRest);
  lastDescribed = millis();
}

// Arduino prints a missing number as "nan", which isn't JSON and would spoil the whole line.
void printReading(float v, int decimals) {
  Serial.print(',');
  if (isnan(v) || isinf(v)) Serial.print(F("null"));
  else Serial.print(v, decimals);
}

void setup() {
  // Another number each time the board starts, so a reader can tell a restart from a gap.
  EEPROM.get(0, run);
  EEPROM.put(0, ++run);
  Serial.begin(115200);
  Serial.println();
  describe();
}

void loop() {
  // Again every five seconds, and whenever a reader asks with a "?".
  if (Serial.read() == '?' || millis() - lastDescribed >= 5000) describe();
  if (millis() - lastSample < 50) return;
  lastSample = millis();
  Serial.print(F("[1,"));
  Serial.print(lastSample);
  printReading(readRpm(), 0);
  printReading(analogRead(A0) * 5.0 / 1023, 3);
  printReading(analogRead(A1) * 100.0 / 1023, 1);
  Serial.println(']');
}
