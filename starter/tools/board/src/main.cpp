// Makes an ESP32 the simulator's Bluetooth. ../../simulator.py does the thinking and sends each packet over USB; this passes it on.
//
// Both ways it is lines of text at 230400 baud, each ending in * and the XOR of the bytes before it, as two hex digits.
//   From the computer                         From here
//   ?                  are you there          H 2 on 2 3    the version of these lines, on or off, how many are listening, and how many are connected
//   N 101010 OET Sim   be found, with a PIN   W 0 20 01..   a phone or gauge wrote this: its number, the most it can take, the bytes
//   N - OET Sim        be found, without one  + 7           packet 7 is on its way
//   X                  vanish                 - 7           there was no room for it, or nobody to send it to
//   L 7 01..           packet 7, for all that listen
//   C 7 0 01..         packet 7, the answer to number 0
#include <Arduino.h>
#include <NimBLEDevice.h>
#include <Preferences.h>
#include <esp_mac.h>
#include <atomic>

static const char kService[] = "af0f6710-90d1-4777-b219-2f6ac9ec0921";
static const char kControl[] = "86dbd266-d491-483f-9528-80163081ee17";
static const char kLive[] = "e7cb02a3-b05c-4bb5-9b0b-ac8c52c2061c";
static const size_t kMost = 244;         // bytes in a packet
static const uint32_t kQuietMs = 5000;   // the computer asks every second, so after this it's gone
static const size_t kPeers = CONFIG_BT_NIMBLE_MAX_CONNECTIONS;

struct Written {
  uint16_t peer;
  uint16_t room;
  uint8_t length;
  uint8_t bytes[20];
};

static NimBLEServer *server = nullptr;
static NimBLECharacteristic *control = nullptr, *live = nullptr;
static QueueHandle_t written;  // from the radio's task to loop()
static std::atomic<uint16_t> listening[kPeers];
static std::atomic<bool> on{false};
static bool pinned = false;
static char name[30] = "", pin[7] = "";
static uint32_t heardMs = 0;

static bool allowed(const NimBLEConnInfo &peer) { return !pinned || (peer.isEncrypted() && peer.isAuthenticated()); }

static void listens(uint16_t peer, bool yes) {
  for (auto &slot : listening)
    if (slot == peer) slot = BLE_HS_CONN_HANDLE_NONE;
  if (!yes) return;
  for (auto &slot : listening) {
    uint16_t none = BLE_HS_CONN_HANDLE_NONE;
    if (slot.compare_exchange_strong(none, peer)) return;
  }
}

static void advertise() {
  if (on && server->getConnectedCount() < kPeers) NimBLEDevice::startAdvertising();
}

// These run in the radio's task.
class Peers : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer *, NimBLEConnInfo &peer) override {
    if (pinned) NimBLEDevice::startSecurity(peer.getConnHandle());
    advertise();
  }
  void onDisconnect(NimBLEServer *, NimBLEConnInfo &peer, int) override {
    listens(peer.getConnHandle(), false);
    advertise();
  }
  void onAuthenticationComplete(NimBLEConnInfo &peer) override {
    if (!allowed(peer)) server->disconnect(peer);
  }
};

class Control : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c, NimBLEConnInfo &peer) override {
    if (!allowed(peer)) return;
    const NimBLEAttValue value = c->getValue();
    const uint16_t mtu = peer.getMTU();
    Written w = {};
    w.peer = peer.getConnHandle();
    w.room = mtu < 23 ? 20 : mtu - 3 > kMost ? kMost : mtu - 3;
    // Longer than a command is a mistake. Enough of it goes on for the simulator to say so.
    w.length = value.size() < sizeof w.bytes ? value.size() : sizeof w.bytes;
    memcpy(w.bytes, value.data(), w.length);
    xQueueSend(written, &w, 0);
  }
};

class Live : public NimBLECharacteristicCallbacks {
  void onSubscribe(NimBLECharacteristic *, NimBLEConnInfo &peer, uint16_t value) override { listens(peer.getConnHandle(), value & 1); }
};

static void say(const char *text) {
  uint8_t sum = 0;
  for (const char *c = text; *c; c++) sum ^= *c;
  Serial.printf("%s*%02X\n", text, sum);
}

static void hello() {
  int count = 0;
  for (auto &slot : listening) {
    const uint16_t peer = slot;
    if (peer != BLE_HS_CONN_HANDLE_NONE && allowed(server->getPeerInfoByHandle(peer))) count++;
  }
  char text[32];
  snprintf(text, sizeof text, "H 2 %s %d %d", on ? "on" : "off", count, server ? server->getConnectedCount() : 0);
  say(text);
}

static void vanish() {
  if (!on) return;
  on = false;
  NimBLEDevice::stopAdvertising();
  for (const uint16_t peer : server->getPeerDevices()) server->disconnect(peer);
}

static bool begin(const char *newPin, const char *newName) {
  strlcpy(name, newName, sizeof name);
  strlcpy(pin, newPin, sizeof pin);
  pinned = pin[0] != '-';
  // A phone remembers a board's services and pairing by its address. An address of its own for each PIN, and not the
  // chip's, keeps it from using what it remembers of the board's last program or PIN.
  uint8_t address[6];
  esp_efuse_mac_get_default(address);
  address[0] |= 2;  // one that no maker gave out
  uint32_t mark = 2166136261u;
  for (const char *c = pin; *c; c++) mark = (mark ^ *c) * 16777619u;
  for (int i = 0; i < 3; i++) address[3 + i] ^= mark >> (8 * i + 4);
  address[5] &= 0xFC;  // Bluetooth's is this and 2 more.
  esp_base_mac_addr_set(address);
  if (!NimBLEDevice::init(name)) return false;
  NimBLEDevice::setMTU(kMost + 3);
  if (pinned) {
    // This side has the PIN, and the phone or gauge has to know it.
    NimBLEDevice::setSecurityAuth(true, true, true);
    NimBLEDevice::setSecurityPasskey(strtoul(pin, nullptr, 10));
    NimBLEDevice::setSecurityIOCap(BLE_HS_IO_DISPLAY_ONLY);
  }
  // One that paired with another PIN has to pair again.
  Preferences kept;
  kept.begin("oet-board", false);
  if (kept.getString("pin", "") != pin) {
    NimBLEDevice::deleteAllBonds();
    kept.putString("pin", pin);
  }
  kept.end();

  static Peers serverCalls;
  static Control controlCalls;
  static Live liveCalls;
  server = NimBLEDevice::createServer();
  server->setCallbacks(&serverCalls, false);
  server->advertiseOnDisconnect(false);
  NimBLEService *service = server->createService(kService);
  const uint32_t guarded = pinned ? NIMBLE_PROPERTY::WRITE_ENC | NIMBLE_PROPERTY::WRITE_AUTHEN : 0;
  control = service->createCharacteristic(kControl, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::NOTIFY | guarded);
  live = service->createCharacteristic(kLive, NIMBLE_PROPERTY::NOTIFY);
  control->setCallbacks(&controlCalls);
  live->setCallbacks(&liveCalls);

  // The service's id and a long name don't fit together, so the name goes in the second part, which a phone asks for.
  NimBLEAdvertisementData first, second;
  first.setFlags(BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP);
  first.addServiceUUID(NimBLEUUID(kService));
  second.setName(name);
  NimBLEAdvertising *advertising = NimBLEDevice::getAdvertising();
  advertising->setAdvertisementData(first);
  advertising->setScanResponseData(second);
  return true;
}

/** The bytes in some hex, or 0 when it isn't. */
static size_t bytesOf(const char *hex, uint8_t *out) {
  const size_t length = strlen(hex);
  if (length % 2 || length / 2 > kMost) return 0;
  for (size_t i = 0; i < length; i += 2) {
    if (!isxdigit(hex[i]) || !isxdigit(hex[i + 1])) return 0;
    const char two[] = {hex[i], hex[i + 1], 0};
    out[i / 2] = strtoul(two, nullptr, 16);
  }
  return length / 2;
}

static bool send(NimBLECharacteristic *to, const char *hex, uint16_t peer) {
  uint8_t bytes[kMost];
  const size_t length = bytesOf(hex, bytes);
  if (!on || !length || !allowed(server->getPeerInfoByHandle(peer))) return false;
  return to->notify(bytes, length, peer);
}

static void follow(char *line) {
  char *star = strrchr(line, '*');
  if (!star || strlen(star) != 3) return;
  *star = 0;
  uint8_t sum = 0;
  for (const char *c = line; *c; c++) sum ^= *c;
  if (strtoul(star + 1, nullptr, 16) != sum) return;
  heardMs = millis();

  char *rest = line + 1;
  if (*rest == ' ') rest++;
  if (line[0] == '?') {
    hello();
  } else if (line[0] == 'X') {
    vanish();
    hello();
  } else if (line[0] == 'N') {
    char *space = strchr(rest, ' ');
    if (!space) return;
    *space = 0;
    if (server && (strcmp(rest, pin) || strncmp(space + 1, name, sizeof name - 1))) ESP.restart();  // The radio takes a PIN and a name once. The computer asks again.
    if (!server && !begin(rest, space + 1)) return;
    on = true;
    advertise();
    hello();
  } else if (line[0] == 'L' || line[0] == 'C') {
    char *end;
    const unsigned long number = strtoul(rest, &end, 10);
    bool sent = false;
    if (line[0] == 'C') {
      const uint16_t peer = strtoul(end, &end, 10);
      if (*end == ' ') sent = send(control, end + 1, peer);
    } else if (*end == ' ') {
      for (auto &slot : listening) {
        const uint16_t peer = slot;
        if (peer != BLE_HS_CONN_HANDLE_NONE && send(live, end + 1, peer)) sent = true;
      }
    }
    char text[16];
    snprintf(text, sizeof text, "%c %lu", sent ? '+' : '-', number);
    say(text);
  }
}

void setup() {
  for (auto &slot : listening) slot = BLE_HS_CONN_HANDLE_NONE;
  written = xQueueCreate(8, sizeof(Written));
  Serial.setRxBufferSize(8192);
  Serial.begin(230400);
}

void loop() {
  static char line[2 * kMost + 40];
  static size_t length = 0;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n') {
      line[length < sizeof line ? length : 0] = 0;  // One too long isn't a line of ours.
      length = 0;
      follow(line);
    } else if (length < sizeof line) {
      line[length++] = c;
    }
  }
  Written w;
  while (xQueueReceive(written, &w, 0)) {
    char text[70];
    int n = snprintf(text, sizeof text, "W %u %u ", w.peer, w.room);
    for (size_t i = 0; i < w.length; i++) n += snprintf(text + n, sizeof text - n, "%02x", w.bytes[i]);
    say(text);
  }
  // Without the computer there are no readings, so nothing should find this.
  if (on && millis() - heardMs > kQuietMs) vanish();
  delay(1);
}
