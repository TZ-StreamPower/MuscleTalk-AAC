#pragma once
#include <stdint.h>
#include <stddef.h>
#include "input_arbiter.h"

/**
 * Non-invasive BLE GATT Input Adapter for Secondary ESP32 EMG Transmitter.
 *
 * Design constraint: Does NOT require modifying any existing EMG ADC, filtering,
 * or classifier code on the secondary ESP32. Any transmitter advertising
 * MT_BLE_SERVICE_UUID can notify gesture frames on MT_BLE_GESTURE_CHAR_UUID using:
 *   1) ASCII CSV:   "104,OPEN,0.88\n"
 *   2) Compact JSON: {"seq":104,"g":"OPEN","c":0.88}
 *   3) 4-byte raw:  [seq_lo, seq_hi, gesture_enum(0..3), conf_pct(0..100)]
 */
class MtBleInputAdapter {
public:
  MtBleInputAdapter();

  void begin();
  void poll(uint32_t nowMs);

  bool popPacket(MtInputPacket& outPkt);

  bool isRemotePaired() const { return everConnected_; }
  bool isLinkActive() const { return linkActive_; }

  // Exposed static parser for unit/serial reuse
  static bool parsePayload(const uint8_t* data,
                           size_t len,
                           uint32_t nowMs,
                           MtInputSource source,
                           MtInputPacket& outPkt);

  void onRawNotification(const uint8_t* data, size_t len, bool isHeartbeat);
  void onLinkStateChanged(bool connected);

private:
  static constexpr size_t QUEUE_CAP = 16;
  MtInputPacket queue_[QUEUE_CAP];
  volatile uint8_t head_;
  volatile uint8_t tail_;

  bool initialized_;
  bool everConnected_;
  bool linkActive_;
  uint32_t lastRxMs_;
  uint32_t lastScanAttemptMs_;
};
