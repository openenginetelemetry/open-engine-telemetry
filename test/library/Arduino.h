// Just enough of Arduino's core to run the library on a computer. Numbers are printed as Arduino prints them.
#pragma once
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include <string>

class __FlashStringHelper;
#define F(text) (reinterpret_cast<const __FlashStringHelper *>(text))

extern uint32_t fakeMillis;
inline uint32_t millis() { return fakeMillis; }

class Print {
 public:
  virtual ~Print() {}
  virtual size_t write(uint8_t b) = 0;
  virtual size_t write(const uint8_t *bytes, size_t n) {
    for (size_t i = 0; i < n; i++) write(bytes[i]);
    return n;
  }
  virtual int availableForWrite() { return 0; }
  size_t print(const char *s) { return write(reinterpret_cast<const uint8_t *>(s), strlen(s)); }
  size_t print(const __FlashStringHelper *s) { return print(reinterpret_cast<const char *>(s)); }
  size_t print(char c) { return write(static_cast<uint8_t>(c)); }
  size_t print(int n) { return print(std::to_string(n).c_str()); }
  size_t print(unsigned long n) { return print(std::to_string(n).c_str()); }
  size_t print(double v, int digits = 2) {
    if (isnan(v)) return print("nan");
    if (isinf(v)) return print("inf");
    if (v > 4294967040.0 || v < -4294967040.0) return print("ovf");
    size_t n = 0;
    if (v < 0) {
      n += print('-');
      v = -v;
    }
    double half = 0.5;
    for (int i = 0; i < digits; i++) half /= 10;
    v += half;
    const unsigned long whole = static_cast<unsigned long>(v);
    double rest = v - whole;
    n += print(whole);
    if (digits > 0) n += print('.');
    while (digits-- > 0) {
      rest *= 10;
      const int digit = static_cast<int>(rest);
      n += print(digit);
      rest -= digit;
    }
    return n;
  }
};

class Stream : public Print {
 public:
  virtual int available() = 0;
  virtual int read() = 0;
};
