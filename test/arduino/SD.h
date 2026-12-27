#pragma once
#include "Arduino.h"
#define FILE_WRITE "w"
struct File : Print {
  explicit operator bool() const { return to; }
  void flush() { std::fflush(to); }
  void close() { std::fclose(to); to = nullptr; }
};
// The card is the folder the program runs in.
struct Card {
  bool begin(int) { return true; }
  File open(const char* path, const char* mode) {
    File f;
    f.to = std::fopen(path + 1, mode);
    return f;
  }
};
inline Card SD;
