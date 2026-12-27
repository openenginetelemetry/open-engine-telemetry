// Just enough of an ESP32's Arduino core to run the guides' sketches on a computer, where each loop() takes a millisecond.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <type_traits>
using std::isinf;
using std::isnan;
#define IRAM_ATTR
enum { INPUT, RISING };
extern unsigned long nowUs;
extern void (*pulse)();
extern float volts;
inline unsigned long micros() { return nowUs; }
inline unsigned long millis() { return nowUs / 1000; }
inline void noInterrupts() {}
inline void interrupts() {}
inline void pinMode(int, int) {}
inline int digitalPinToInterrupt(int pin) { return pin; }
inline void attachInterrupt(int, void (*f)(), int) { pulse = f; }
inline uint32_t analogReadMilliVolts(int) { return std::lround(volts * 1000); }

struct Print {
  FILE* to = nullptr;
  size_t print(const char* s) { return std::fwrite(s, 1, std::strlen(s), to); }
  size_t print(char c) { return std::fwrite(&c, 1, 1, to); }
  size_t print(unsigned long v) { return print(std::to_string(v).c_str()); }
  size_t print(double v, int decimals) {
    char s[40];
    std::snprintf(s, sizeof s, "%.*f", decimals, v);
    return print(s);
  }
  template <class T> size_t println(T v) { return print(v) + print("\r\n"); }
  size_t println() { return print("\r\n"); }
};
struct SerialPort : Print {
  void begin(long) {}
  int read() { return -1; }
};
extern SerialPort Serial;
