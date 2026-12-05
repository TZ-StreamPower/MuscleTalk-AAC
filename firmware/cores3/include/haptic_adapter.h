#pragma once
#include <stdint.h>

enum MtHapticPattern : uint8_t {
  HAPTIC_TICK = 0,
  HAPTIC_SELECT = 1,
  HAPTIC_CONFIRM = 2,
  HAPTIC_REJECT = 3
};

/**
 * Reserved Hardware Haptic Adapter for M5Stack CoreS3.
 * Does NOT assume vibration hardware exists; acts as a safe zero-dependency stub
 * until an external I2C/GPIO actuator unit is explicitly attached and enabled.
 */
class MtHapticAdapter {
public:
  constexpr MtHapticAdapter() : hardwareAttached_(false) {}

  bool isHardwareAttached() const { return hardwareAttached_; }

  bool trigger(MtHapticPattern /*pattern*/) {
    if (!hardwareAttached_) {
      return false;
    }
    return true;
  }

private:
  bool hardwareAttached_;
};
