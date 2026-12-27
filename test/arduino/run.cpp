// Runs a sketch for 12 seconds on a made-up engine: 3,000 rpm, four pulses a turn, and a wideband at 2.5 V. It stops at 10 seconds.
#include "Arduino.h"
unsigned long nowUs = 300000;
void (*pulse)() = nullptr;
float volts = 2.5 / 3;
SerialPort Serial;
#include SKETCH

int main() {
  Serial.to = stdout;
  setup();
  for (int ms = 0; ms < 12000; ms++) {
    nowUs += 1000;
    if (ms < 10000 && ms % 5 == 0) pulse();
    loop();
  }
}
