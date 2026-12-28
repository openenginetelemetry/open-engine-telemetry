#pragma once
struct Preferences {
  void begin(const char*) {}
  unsigned long getULong(const char*, unsigned long) { return 40; }
  void putULong(const char*, unsigned long) {}
  void end() {}
};
