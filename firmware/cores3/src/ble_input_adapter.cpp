#include "ble_input_adapter.h"
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <ctype.h>

#ifndef MT_PARSER_HOST_TEST
#include <Arduino.h>
#include <NimBLEDevice.h>

namespace {
MtBleInputAdapter* g_adapterInstance = nullptr;
NimBLEAdvertisedDevice* g_pendingEmgDevice = nullptr;
NimBLEClient* g_bleClient = nullptr;

void gestureNotifyCb(NimBLERemoteCharacteristic* /*pChar*/,
                     uint8_t* pData,
                     size_t length,
                     bool /*isNotify*/) {
  if (g_adapterInstance) {
    g_adapterInstance->onRawNotification(pData, length, false);
  }
}

void heartbeatNotifyCb(NimBLERemoteCharacteristic* /*pChar*/,
                       uint8_t* pData,
                       size_t length,
                       bool /*isNotify*/) {
  if (g_adapterInstance) {
    g_adapterInstance->onRawNotification(pData, length, true);
  }
}

class EmgClientCallbacks : public NimBLEClientCallbacks {
  void onConnect(NimBLEClient* /*pClient*/) override {
    if (g_adapterInstance) g_adapterInstance->onLinkStateChanged(true);
  }
  void onDisconnect(NimBLEClient* /*pClient*/) override {
    if (g_adapterInstance) g_adapterInstance->onLinkStateChanged(false);
  }
};

class EmgScanCallbacks : public NimBLEAdvertisedDeviceCallbacks {
  void onResult(NimBLEAdvertisedDevice* advertisedDevice) override {
    const bool matchesService =
        advertisedDevice->isAdvertisingService(NimBLEUUID(MT_BLE_SERVICE_UUID));
    const bool matchesPrefix =
        advertisedDevice->haveName() &&
        strncmp(advertisedDevice->getName().c_str(),
                MT_BLE_DEVICE_PREFIX,
                strlen(MT_BLE_DEVICE_PREFIX)) == 0;

    if (matchesService || matchesPrefix) {
      NimBLEDevice::getScan()->stop();
      delete g_pendingEmgDevice;
      g_pendingEmgDevice = new NimBLEAdvertisedDevice(*advertisedDevice);
    }
  }
};

EmgClientCallbacks g_clientCallbacks;
EmgScanCallbacks g_scanCallbacks;

}  // namespace
#endif

namespace {
// Preserve invalid tokens for explicit UNKNOWN_SIGNAL rejection by the arbiter.
MtMuscleSignal parseSignalToken(const char* tok) {
  if (!strcasecmp(tok, "CLENCH") || !strcasecmp(tok, "CLOSE")) return SIG_CLENCH;
  if (!strcasecmp(tok, "OPEN")) return SIG_OPEN;
  if (!strcasecmp(tok, "REST")) return SIG_REST;
  if (!strcasecmp(tok, "SWITCH")) return SIG_SWITCH;
  if (!strcasecmp(tok, "LEFT")) return SIG_LEFT;
  if (!strcasecmp(tok, "RIGHT")) return SIG_RIGHT;
  return SIG_COUNT;
}

bool endOfNumber(const char* end, bool json) {
  while (isspace(static_cast<unsigned char>(*end))) ++end;
  return json ? (*end == ',' || *end == '}') : !*end;
}

bool parseSeq(const char* start, bool json, uint16_t& seq) {
  while (isspace(static_cast<unsigned char>(*start))) ++start;
  if (!isdigit(static_cast<unsigned char>(*start))) return false;
  char* end = nullptr;
  const unsigned long n = strtoul(start, &end, 10);
  if (n > 65535 || !endOfNumber(end, json)) return false;
  seq = static_cast<uint16_t>(n);
  return true;
}
}  // namespace

#ifndef MT_PARSER_HOST_TEST
MtBleInputAdapter::MtBleInputAdapter()
    : head_(0),
      tail_(0),
      initialized_(false),
      everConnected_(false),
      linkActive_(false),
      lastRxMs_(0),
      lastScanAttemptMs_(0) {}

void MtBleInputAdapter::begin() {
  g_adapterInstance = this;
  NimBLEDevice::init("MuscleTalk-CoreS3");
  NimBLEDevice::setPower(ESP_PWR_LVL_P6);

  NimBLEScan* scan = NimBLEDevice::getScan();
  scan->setAdvertisedDeviceCallbacks(&g_scanCallbacks, false);
  scan->setInterval(45);
  scan->setWindow(15);
  scan->setActiveScan(true);
  scan->start(4, nullptr, false);

  initialized_ = true;
  lastScanAttemptMs_ = millis();
}

void MtBleInputAdapter::onLinkStateChanged(bool connected) {
  if (!connected) tail_ = head_;  // Discard queued packets from the old session.
  linkActive_ = connected;
  if (connected) {
    everConnected_ = true;
    lastRxMs_ = millis();
  }
}

void MtBleInputAdapter::onRawNotification(const uint8_t* data,
                                          size_t len,
                                          bool isHeartbeat) {
  if (!linkActive_) return;
  const uint32_t now = millis();
  if (isHeartbeat) {
    lastRxMs_ = now;
    return;
  }

  MtInputPacket pkt{};
  if (!parsePayload(data, len, now, SRC_EMG_BLE, pkt)) {
    return;
  }

  const uint8_t nextHead = static_cast<uint8_t>((head_ + 1) % QUEUE_CAP);
  if (nextHead != tail_) {
    queue_[head_] = pkt;
    head_ = nextHead;
  }
}

bool MtBleInputAdapter::popPacket(MtInputPacket& outPkt) {
  if (tail_ == head_) {
    return false;
  }
  outPkt = queue_[tail_];
  tail_ = static_cast<uint8_t>((tail_ + 1) % QUEUE_CAP);
  return true;
}

void MtBleInputAdapter::poll(uint32_t nowMs) {
  if (!initialized_) return;

  if (g_pendingEmgDevice != nullptr && !linkActive_) {
    NimBLEAdvertisedDevice* target = g_pendingEmgDevice;
    g_pendingEmgDevice = nullptr;

    if (g_bleClient == nullptr) {
      g_bleClient = NimBLEDevice::createClient();
      g_bleClient->setClientCallbacks(&g_clientCallbacks, false);
    }

    if (g_bleClient->connect(target)) {
      NimBLERemoteService* svc = g_bleClient->getService(MT_BLE_SERVICE_UUID);
      if (svc != nullptr) {
        NimBLERemoteCharacteristic* gestChar =
            svc->getCharacteristic(MT_BLE_GESTURE_CHAR_UUID);
        if (gestChar != nullptr && gestChar->canNotify()) {
          gestChar->subscribe(true, gestureNotifyCb);
        }
        NimBLERemoteCharacteristic* hbChar =
            svc->getCharacteristic(MT_BLE_HEARTBEAT_CHAR_UUID);
        if (hbChar != nullptr && hbChar->canNotify()) {
          hbChar->subscribe(true, heartbeatNotifyCb);
        }
      }
    }
    delete target;
  }

  if (linkActive_ && static_cast<int32_t>(nowMs - lastRxMs_) >= static_cast<int32_t>(MT_DISCONNECT_TIMEOUT_MS)) {
    if (g_bleClient && g_bleClient->isConnected()) {
      g_bleClient->disconnect();
    }
    onLinkStateChanged(false);
  }

  if (!linkActive_ && (nowMs - lastScanAttemptMs_) > 8000) {
    NimBLEScan* scan = NimBLEDevice::getScan();
    if (!scan->isScanning()) {
      scan->start(3, nullptr, false);
    }
    lastScanAttemptMs_ = nowMs;
  }
}

#endif

bool MtBleInputAdapter::parsePayload(const uint8_t* data,
                                     size_t len,
                                     uint32_t nowMs,
                                     MtInputSource source,
                                     MtInputPacket& outPkt) {
  if (data == nullptr || len == 0) return false;

  // Format 3: 4-byte binary [seq_lo, seq_hi, sig_u8(0..5), conf_pct(0..100)]
  if (len == 4 && data[2] < SIG_COUNT && data[3] <= 100) {
    outPkt.seq = static_cast<uint16_t>(data[0] | (static_cast<uint16_t>(data[1]) << 8));
    outPkt.hasSeq = true;
    outPkt.signal = static_cast<MtMuscleSignal>(data[2]);
    outPkt.confidence = static_cast<float>(data[3]) / 100.0f;
    outPkt.hasConfidence = true;
    outPkt.timestampMs = nowMs;
    outPkt.source = source;
    return true;
  }

  char buf[96];
  if (len >= sizeof(buf) || memchr(data, 0, len)) return false;
  const size_t copyLen = len;
  memcpy(buf, data, copyLen);
  buf[copyLen] = '\0';

  for (int i = static_cast<int>(copyLen) - 1; i >= 0; --i) {
    if (buf[i] == '\r' || buf[i] == '\n' || buf[i] == ' ') {
      buf[i] = '\0';
    } else {
      break;
    }
  }

  // Explicit serial simulator shorthand "SIM:CLENCH" / "SIM:LEFT" / "SIM:RIGHT" / "SIM:REST"
  if (source == SRC_SERIAL_SIM && strncasecmp(buf, "SIM:", 4) == 0) {
    const auto simSig = parseSignalToken(buf + 4);
    outPkt = {0, false, simSig, 0.90f, true, nowMs, source};
    return true;
  }

  // Format 2: Compact JSON {"seq":104,"g":"CLENCH","c":0.88}
  if (buf[0] == '{') {
    if (buf[strlen(buf) - 1] != '}') return false;
    const char* gPos = strstr(buf, "\"g\"");
    if (!gPos) gPos = strstr(buf, "\"signal\"");
    if (!gPos) return false;
    const char* colonG = strchr(gPos, ':');
    if (!colonG) return false;
    const char* q1 = strchr(colonG, '"');
    if (!q1) return false;
    char* q2 = strchr(buf + (q1 - buf) + 1, '"');
    if (!q2) return false;
    *q2 = 0;
    const auto sig = parseSignalToken(q1 + 1);
    *q2 = '"';

    float conf = 0.0f;
    bool hasConf = false;
    const char* cPos = strstr(buf, "\"c\"");
    if (!cPos) cPos = strstr(buf, "\"confidence\"");
    if (cPos) {
      const char* colon = strchr(cPos, ':');
      if (colon) {
        char* endPtr = nullptr;
        const float parsed = strtof(colon + 1, &endPtr);
        if (endPtr != colon + 1 && endOfNumber(endPtr, true)) {
          conf = parsed;
          hasConf = true;
        }
      }
    }

    uint16_t seq = 0;
    bool hasSeq = false;
    const char* sPos = strstr(buf, "\"seq\"");
    if (sPos) {
      const char* colon = strchr(sPos, ':');
      if (colon) hasSeq = parseSeq(colon + 1, true, seq);
    }

    outPkt = {seq, hasSeq, sig, conf, hasConf, nowMs, source};
    return true;
  }

  // Bare token without confidence -> hasConfidence = false (rejected by arbiter!)
  char* comma = strchr(buf, ',');
  if (!comma) {
    outPkt = {0, false, parseSignalToken(buf), 0.0f, false, nowMs, source};
    return true;
  }

  // Preserve empty CSV fields. A missing sequence must never become zero.
  *comma = 0;
  char* signal = comma + 1;
  char* conf = strchr(signal, ',');
  if (conf) {
    *conf++ = 0;
    if (strchr(conf, ',')) return false;
  }
  uint16_t seq = 0;
  const bool hasSeq = parseSeq(buf, false, seq);
  char* end = nullptr;
  const float confidence = conf ? strtof(conf, &end) : 0.0f;
  const bool hasConfidence = conf && end != conf && endOfNumber(end, false);
  outPkt = {seq, hasSeq, parseSignalToken(signal), confidence, hasConfidence, nowMs, source};
  return true;
}
