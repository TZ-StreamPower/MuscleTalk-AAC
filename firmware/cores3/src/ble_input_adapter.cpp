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

bool parseSignalToken(const char* tok, MtMuscleSignal& outSignal) {
  if (strncasecmp(tok, "CLENCH", 6) == 0 || strncasecmp(tok, "CLOSE", 5) == 0) {
    outSignal = SIG_CLENCH;
    return true;
  }
  if (strncasecmp(tok, "OPEN", 4) == 0) {
    outSignal = SIG_OPEN;
    return true;
  }
  if (strncasecmp(tok, "REST", 4) == 0 || strncasecmp(tok, "IDLE", 4) == 0) {
    outSignal = SIG_REST;
    return true;
  }
  if (strncasecmp(tok, "SWITCH", 6) == 0) {
    outSignal = SIG_SWITCH;
    return true;
  }
  if (strncasecmp(tok, "LEFT", 4) == 0) {
    outSignal = SIG_LEFT;
    return true;
  }
  if (strncasecmp(tok, "RIGHT", 5) == 0) {
    outSignal = SIG_RIGHT;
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

  if (linkActive_ && (nowMs - lastRxMs_) > MT_DISCONNECT_TIMEOUT_MS) {
    if (g_bleClient && g_bleClient->isConnected()) {
      g_bleClient->disconnect();
    }
    linkActive_ = false;
  }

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
  const size_t copyLen = (len < sizeof(buf) - 1) ? len : (sizeof(buf) - 1);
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
    MtMuscleSignal simSig;
    if (!parseSignalToken(buf + 4, simSig)) return false;
    outPkt = {0, false, simSig, 0.90f, true, nowMs, source};
    return true;
  }

  // Format 2: Compact JSON {"seq":104,"g":"CLENCH","c":0.88}
  if (buf[0] == '{') {
    MtMuscleSignal sig = SIG_REST;
    const char* gPos = strstr(buf, "\"g\"");
    if (!gPos) gPos = strstr(buf, "\"signal\"");
    if (!gPos) return false;
    const char* colonG = strchr(gPos, ':');
    if (!colonG) return false;
    const char* q1 = strchr(colonG, '"');
    if (!q1) return false;
    if (!parseSignalToken(q1 + 1, sig)) return false;

    float conf = 0.0f;
    bool hasConf = false;
    const char* cPos = strstr(buf, "\"c\"");
    if (!cPos) cPos = strstr(buf, "\"confidence\"");
    if (cPos) {
      const char* colon = strchr(cPos, ':');
      if (colon) {
        char* endPtr = nullptr;
        const float parsed = strtof(colon + 1, &endPtr);
        if (endPtr != colon + 1) {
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
      if (colon) {
        char* endPtr = nullptr;
        const unsigned long parsedSeq = strtoul(colon + 1, &endPtr, 10);
        if (endPtr != colon + 1) {
          seq = static_cast<uint16_t>(parsedSeq);
          hasSeq = true;
        }
      }
    }

    outPkt = {seq, hasSeq, sig, conf, hasConf, nowMs, source};
    return true;
  }

  // Bare token without confidence -> hasConfidence = false (rejected by arbiter!)
  MtMuscleSignal bareSig;
  if (strchr(buf, ',') == nullptr && parseSignalToken(buf, bareSig)) {
    outPkt = {0, false, bareSig, 0.0f, false, nowMs, source};
    return true;
  }

  // Format 1: ASCII CSV "SEQ,SIGNAL,CONFIDENCE"
  char* savePtr = nullptr;
  char* tokSeq = strtok_r(buf, ",", &savePtr);
  char* tokSig = strtok_r(nullptr, ",", &savePtr);
  char* tokConf = strtok_r(nullptr, ",", &savePtr);
  if (!tokSeq || !tokSig) return false;

  MtMuscleSignal csvSig;
  if (!parseSignalToken(tokSig, csvSig)) return false;

  char* seqEnd = nullptr;
  const unsigned long parsedSeq = strtoul(tokSeq, &seqEnd, 10);
  if (seqEnd == tokSeq) return false;

  float conf = 0.0f;
  bool hasConf = false;
  if (tokConf && tokConf[0] != '\0') {
    char* confEnd = nullptr;
    const float parsedConf = strtof(tokConf, &confEnd);
    if (confEnd != tokConf) {
      conf = parsedConf;
      hasConf = true;
    }
  }

  outPkt = {static_cast<uint16_t>(parsedSeq), true, csvSig, conf, hasConf, nowMs, source};
  return true;
}
