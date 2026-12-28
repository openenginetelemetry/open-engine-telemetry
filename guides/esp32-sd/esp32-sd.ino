// Logs engine speed and a wideband to an SD card from an ESP32, 20 times a second, in Open Engine Telemetry format.
// Each start makes a new file, such as drive-0041.oet. Format: https://openenginetelemetry.org/llms.txt
#include <Preferences.h>
#include <SD.h>
#include <SPI.h>

const int kTachPin = 27;             // A clean 0 to 3.3 V pulse. Never the ignition coil itself.
const float kPulsesPerTurn = 4;      // Pulses each turn of the crankshaft: 4 for most V8s, 3 for a six, 2 for a four.
const int kWidebandPin = 34;         // The wideband's 0 to 5 V output, through the two resistors.
const float kDivider = 3;            // 20k above, 10k below: the pin sees a third of the voltage.
const int kCardPin = 5;              // The card's chip select. Its other pins are 18 (clock), 19 (MISO) and 23 (MOSI).
const unsigned long kEveryMs = 50;

volatile unsigned long lastPulse = 0, pulses = 0;
unsigned long run, lastFlush, lastSample;
File card;

void IRAM_ATTR onPulse() {
  unsigned long now = micros();
  if (now - lastPulse < 1000) return;  // Too soon to be real: electrical noise.
  lastPulse = now;
  pulses = pulses + 1;
}

// Engine speed from the pulses since the last call. 0 is a stopped engine. This can't tell that from a wire that fell off.
float readRpm() {
  static unsigned long before = 0;
  static float rpm = 0;
  static bool turning = false;
  noInterrupts();
  unsigned long count = pulses, last = lastPulse;
  pulses = 0;
  interrupts();
  if (count) {
    if (turning) rpm = 60e6 * count / (kPulsesPerTurn * (last - before));
    turning = true;
    before = last;
  } else if (micros() - last > 500000) {
    rpm = 0;
    turning = false;
  }
  return rpm;
}

float readWideband() { return analogReadMilliVolts(kWidebandPin) / 1000.0 * kDivider; }

// What this device measures. The points turn volts into lambda: take them from your wideband's manual.
void describe(Print& out) {
  out.print("{\"oet\":\"0.3\",\"run\":");
  out.print(run);
  out.println(
      ",\"device\":{\"make\":\"Example\",\"model\":\"ESP32 logger\"},"
      "\"streams\":[{\"id\":1,\"everyMs\":50,\"channels\":["
      "{\"id\":\"engine.rpm\",\"unit\":\"rpm\"},"
      "{\"id\":\"input.voltage\",\"unit\":\"V\",\"name\":\"Wideband output\"}]}],"
      "\"calculated\":[{\"id\":\"mixture.lambda\",\"unit\":\"lambda\",\"from\":\"input.voltage\","
      "\"points\":[[0.5,0.578],[4.5,1.224]]}]}");
}

// A missing reading is null, never 0 and never "nan", which would spoil the line.
void printReading(Print& out, float value, int decimals) {
  out.print(',');
  if (isnan(value) || isinf(value)) out.print("null");
  else out.print(value, decimals);
}

void setup() {
  Preferences saved;
  saved.begin("oet");
  run = saved.getULong("run", 0) + 1;  // Another number each start, so a restart never looks like a gap.
  saved.putULong("run", run);
  saved.end();
  pinMode(kTachPin, INPUT);
  attachInterrupt(digitalPinToInterrupt(kTachPin), onPulse, RISING);
  Serial.begin(115200);
  char name[24];
  snprintf(name, sizeof name, "/drive-%04lu.oet", run);
  if (SD.begin(kCardPin)) card = SD.open(name, FILE_WRITE);
  if (!card) {
    Serial.println("Can't write to the card. Check that it's in, formatted as FAT32 and wired as above.");
    return;
  }
  Serial.print("Logging to ");
  Serial.println(name);
  describe(card);
  card.flush();
}

void loop() {
  if (!card || millis() - lastSample < kEveryMs) return;
  lastSample = millis();
  card.print("[1,");
  card.print(lastSample);
  printReading(card, readRpm(), 0);
  printReading(card, readWideband(), 3);
  if (!card.println(']')) {
    Serial.println("The card is full or was taken out. Logging has stopped.");
    card.close();
    return;
  }
  // A power cut loses only what came after the last flush. A slow card can hold this up for a moment and miss a few samples:
  // their times are then missing from the log too, so an app can see the gap.
  if (millis() - lastFlush >= 1000) {
    card.flush();
    lastFlush = millis();
  }
}
