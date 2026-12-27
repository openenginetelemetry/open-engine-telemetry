// Runs the Arduino library through one case, named on the command line, and prints what a board would send.
// Bluetooth packets are printed as hex, one a line, after "control" or "live". test/arduino.test.mjs reads it all.
#include <stdio.h>
#include <stdlib.h>

#include <OpenEngineTelemetry.h>

uint32_t fakeMillis = 1000;

/** A port that prints to the terminal. `room` is how much of its send buffer is free; `typed` is what a computer sent it. */
struct Port : Stream {
  int room = 100000;
  std::string typed;
  size_t write(uint8_t b) override {
    room--;
    return putchar(b) != EOF;
  }
  using Print::write;
  int availableForWrite() override { return room; }
  int available() override { return typed.size(); }
  int read() override {
    if (typed.empty()) return -1;
    const int c = typed[0];
    typed.erase(0, 1);
    return c;
  }
};

const OetChannel kEngine[] = {
    OetChannel("engine.rpm", "rpm").range(0, 6000).decimals(0).packed(OET_U16),
    OetChannel("input.voltage", "V", "Wideband \"A\" \\ out\tput").packed(OET_U16, 0.001),
    OetChannel("engine.coolant_temp", "degC").source("sender").packed(OET_I8, 1, 40),
};
const OetChannel kSlow[] = {
    OetChannel("exhaust.temp", "degC").position("cylinder 3").json("\"ext\":{\"example.com\":{\"probe\":\"K\"}}"),
    OetChannel("example.com/knock_level", "%", "Knock level").range(-0.5, 100),
};
const OetStream kStreams[] = {OetStream(1, 50, kEngine).name("engine"), OetStream(2, 0, kSlow).stale(3000)};
const OetPoint kPoints[] = {{0.5, 0.578}, {4.5, 1.224}};
const OetCalculated kCalculated[] = {OetCalculated("mixture.lambda", "lambda", "input.voltage", kPoints).name("Wideband").clamp()};

OetDevice device("Example", "Test logger", kStreams);
Port port;
OetWriter usb(device);

void hex(const char *what, const uint8_t *bytes, size_t n) {
  printf("%s ", what);
  for (size_t i = 0; i < n; i++) printf("%02x", bytes[i]);
  printf("\n");
}

void answers(OetPacker &packer, size_t room) {
  uint8_t out[300];
  while (size_t n = packer.answer(out, room)) {
    hex("control", out, n);
    packer.answered();
  }
}

void ask(OetPacker &packer, uint8_t op, uint32_t from, size_t room) {
  const uint8_t command[9] = {op, 0, 0, 0, 0, uint8_t(from), uint8_t(from >> 8), uint8_t(from >> 16), uint8_t(from >> 24)};
  packer.command(command, sizeof command);
  answers(packer, room);
}

void text() {
  usb.beginLive(port);
  usb.sample(1, 1000, 820, 2.5, 88.25);
  usb.sample(2, 1010, 650.4444, 12);
  usb.sample(1, 1050, 0, NAN, -5.5);
  usb.sample(1, 1050, 1, 1, 1);  // the same time again
  usb.sample(1, 1100, INFINITY, 1e12, 0.0004);
  usb.event(1100, "mark");
  usb.event(1000, "example.com/lap", "Lap \"2\"", 80);
  usb.clock(1100, "2026-12-22T01:00:00Z", true);
  usb.line("{\"setup\":{\"fuel\":{\"stoich\":14.1}}}");
}

void joining() {
  usb.beginLive(port);
  for (fakeMillis = 1000; fakeMillis < 12000; fakeMillis += 10) {
    if (fakeMillis == 2000) port.typed = "x?\n";
    usb.poll(fakeMillis);
    if (device.due(1, fakeMillis)) usb.sample(1, fakeMillis, 800, 1, 20);
  }
}

void full() {
  usb.dropWhenFull().beginLive(port);
  for (uint32_t t = 1000; t < 2000; t += 50) {
    port.room = t >= 1300 && t < 1500 ? 5 : 1000;
    usb.sample(1, t, 800, 1, 20);
  }
}

void fullAtStart() {
  port.room = 50;
  usb.dropWhenFull().beginLive(port);
  usb.sample(1, 1000, 800, 1, 20);
  port.room = 2000;
  usb.poll(1010);
  usb.sample(1, 1050, 810, 1, 20);
}

void mistakes() {
  usb.beginLive(port);
  usb.sample(1, 1000, 800);
  usb.sample(9, 1010, 800);
  usb.sample(1, 1050, 810, 1, 20);
}

void wrap() {
  usb.beginLive(port);
  usb.sample(1, 4294967000u, 800, 1, 20);
  usb.sample(2, 4294967100u, 600, 1);
  usb.sample(1, 40, 810, 1, 20);
  usb.sample(2, 4294967200u, 601, 1);  // late, from before
  usb.sample(2, 60, 602, 1);
  OetPacker packer(device);
  packer.begin();
  uint8_t out[64];
  const double values[] = {800, 1, 20};
  const uint8_t before = device.layout();
  packer.frame(1, 4294967000u, values, 3, out, 64);
  packer.frame(1, 40, values, 3, out, 64);
  fprintf(stderr, "%s", out[1] != before ? "new layout" : "same layout");
}

void bluetooth(size_t room) {
  OetPacker packer(device);
  packer.begin();
  ask(packer, 1, 0, room);
  uint8_t out[300];
  const double samples[][3] = {{820, 2.5, 88}, {NAN, NAN, NAN}, {99999, -1, 9999}, {0, 65.534, -9999}, {820.5, 0.0005, -50}};
  for (int i = 0; i < 5; i++) {
    // One is taken while the link is away.
    const size_t n = packer.frame(1, 1000 + 50 * i, samples[i], 3, out, i == 3 ? 0 : 300);
    if (n) hex("live", out, n);
  }
  const double slow[] = {650.25, NAN};
  hex("live", out, packer.frame(2, 1010, slow, 2, out, 300));
  ask(packer, 2, 0, room);
  for (uint8_t op = 3; op <= 6; op++) ask(packer, op, 0, room);
  ask(packer, 1, 100000, room);
  packer.command(out, 3);
  answers(packer, room);
}

/** A frame of every number type, with no reading, both ends, and beyond them. */
void types() {
  const OetType all[] = {OET_F32, OET_U8, OET_I8, OET_U16, OET_I16, OET_U32, OET_I32};
  for (OetType t : all) {
    const OetChannel channels[] = {OetChannel("input.voltage", "V").packed(t), OetChannel("input.voltage.2", "V").packed(t), OetChannel("input.voltage.3", "V").packed(t), OetChannel("input.voltage.4", "V").packed(t)};
    const OetStream streams[] = {OetStream(1, 0, channels).stale(1000)};
    OetDevice d("Example", "Types", streams);
    d.begin(1);
    OetPacker packer(d);
    packer.begin();
    ask(packer, 1, 0, 244);
    uint8_t out[64];
    const double values[] = {NAN, 1e10, -1e10, 7};
    hex("live", out, packer.frame(1, 1, values, 4, out, 64));
  }
}

int main(int, char **argv) {
  const std::string which = argv[1];
  device.firmware("1.0").calculated(kCalculated);
  if (which == "unbegun") {
    usb.beginLive(port);
    usb.sample(1, 1000, 800, 1, 20);
    return 0;
  }
  device.begin(41);
  if (which == "text") text();
  else if (which == "sums") usb.checksums(), text();
  else if (which == "joining") joining();
  else if (which == "full") full();
  else if (which == "full-at-start") fullAtStart();
  else if (which == "mistakes") mistakes();
  else if (which == "wrap") wrap();
  else if (which == "bluetooth") bluetooth(atoi(argv[2]));
  else if (which == "types") types();
  else return 2;
  return 0;
}
