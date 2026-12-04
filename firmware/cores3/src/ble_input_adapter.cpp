#include "ble_input_adapter.h"
#include <Arduino.h>
#include <NimBLEDevice.h>
#include <stdlib.h>
#include <string.h>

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

bool parseGestureToken(const char* tok, MtRawGesture& outGesture) {
  if (strncasecmp(tok, "OPEN", 4) == 0) {
    outGesture = GESTURE_OPEN;
    return true;
  }
  if (strncasecmp(tok, "CLOSE", 5) == 0) {
    outGesture = GESTURE_CLOSE;
    return true;
  }
  if (strncasecmp(tok, "REST", 4) == 0 || strncasecmp(tok, "IDLE", 4) == 0) {
    outGesture = GESTURE_REST;
    return true;
  }
  if (strncasecmp(tok, "SWITCH", 6) == 0) {
    outGesture = GESTURE_SWITCH;
    return true;
  }
  return false;
}
}  // namespace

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
  linkActive_ = connected;
  if (connected) {
    everConnected_ = true;
    lastRxMs_ = millis();
  }
}

void MtBleInputAdapter::onRawNotification(const uint8_t* data,
                                          size_t len,
                                          bool isHeartbeat) {
  const uint32_t now = millis();
  lastRxMs_ = now;
  if (isHeartbeat) {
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

  // Connect to discovered EMG transmitter outside BLE scan callback context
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

  // Enforce heartbeat timeout when an external EMG transmitter was active
  if (linkActive_ && (nowMs - lastRxMs_) > MT_DISCONNECT_TIMEOUT_MS) {
    if (g_bleClient && g_bleClient->isConnected()) {
      g_bleClient->disconnect();
    }
    linkActive_ = false;
  }

  // Periodic background scan when not connected
  if (!linkActive_ && (nowMs - lastScanAttemptMs_) > 8000) {
    NimBLEScan* scan = NimBLEDevice::getScan();
    if (!scan->isScanning()) {
      scan->start(3, nullptr, false);
    }
    lastScanAttemptMs_ = nowMs;
  }
}

bool MtBleInputAdapter::parsePayload(const uint8_t* data,
                                     size_t len,
                                     uint32_t nowMs,
                                     MtInputSource source,
                                     MtInputPacket& outPkt) {
  if (data == nullptr || len == 0) return false;

  // Format 3: 4-byte binary frame [seq_lo, seq_hi, gesture_u8(0..3), conf_pct(0..100)]
  if (len == 4 && data[2] <= 3 && data[3] <= 100) {
    outPkt.seq = static_cast<uint16_t>(data[0] | (static_cast<uint16_t>(data[1]) << 8));
    outPkt.hasSeq = true;
    outPkt.gesture = static_cast<MtRawGesture>(data[2]);
    outPkt.confidence = static_cast<float>(data[3]) / 100.0f;
    outPkt.timestampMs = nowMs;
    outPkt.source = source;
    return true;
  }

  char buf[96];
  const size_t copyLen = (len < sizeof(buf) - 1) ? len : (sizeof(buf) - 1);
  memcpy(buf, data, copyLen);
  buf[copyLen] = '\0';

  // Trim trailing whitespace/newlines
  for (int i = static_cast<int>(copyLen) - 1; i >= 0; --i) {
    if (buf[i] == '\r' || buf[i] == '\n' || buf[i] == ' ') {
      buf[i] = '\0';
    } else {
      break;
    }
  }

  // Format 2: Compact JSON {"seq":104,"g":"OPEN","c":0.86}
  if (buf[0] == '{') {
    MtRawGesture g = GESTURE_REST;
    const char* gPos = strstr(buf, "\"g\"");
    if (!gPos) return false;
    const char* q1 = strchr(gPos + 3, '"');
    if (!q1) return false;
    if (!parseGestureToken(q1 + 1, g)) return false;

    float conf = 0.90f;
    const char* cPos = strstr(buf, "\"c\"");
    if (cPos) {
      const char* colon = strchr(cPos, ':');
      if (colon) conf = strtof(colon + 1, nullptr);
    }

    uint16_t seq = 0;
    bool hasSeq = false;
    const char* sPos = strstr(buf, "\"seq\"");
    if (sPos) {
      const char* colon = strchr(sPos, ':');
      if (colon) {
        seq = static_cast<uint16_t>(strtoul(colon + 1, nullptr, 10));
        hasSeq = true;
      }
    }

    outPkt = {seq, hasSeq, g, conf, nowMs, source};
    return true;
  }

  // Format 1a: Plain keyword ("OPEN", "CLOSE", "REST", "SWITCH")
  MtRawGesture bareGesture;
  if (strchr(buf, ',') == nullptr && parseGestureToken(buf, bareGesture)) {
    outPkt = {0, false, bareGesture, 0.95f, nowMs, source};
    return true;
  }

  // Format 1b: ASCII CSV "SEQ,GESTURE,CONFIDENCE"
  char* savePtr = nullptr;
  char* tokSeq = strtok_r(buf, ",", &savePtr);
  char* tokGest = strtok_r(nullptr, ",", &savePtr);
  char* tokConf = strtok_r(nullptr, ",", &savePtr);
  if (!tokSeq || !tokGest) return false;

  MtRawGesture csvGesture;
  if (!parseGestureToken(tokGest, csvGesture)) return false;

  const uint16_t seq = static_cast<uint16_t>(strtoul(tokSeq, nullptr, 10));
  const float conf = tokConf ? strtof(tokConf, nullptr) : 0.90f;
  outPkt = {seq, true, csvGesture, conf, nowMs, source};
  return true;
}
