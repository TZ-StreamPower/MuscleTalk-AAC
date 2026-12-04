#pragma once
#include <stdint.h>
#include "shared_aac_data.h"

enum MtRawGesture : uint8_t {
  GESTURE_REST = 0,
  GESTURE_OPEN = 1,
  GESTURE_CLOSE = 2,
  GESTURE_SWITCH = 3
};

enum MtInputSource : uint8_t {
  SRC_EMG_BLE = 0,
  SRC_SERIAL_SIM = 1,
  SRC_TOUCH = 2
};

enum MtIntent : uint8_t {
  INTENT_NONE = 0,
  INTENT_IDLE = 1,
  INTENT_NEXT = 2,
  INTENT_SELECT = 3
};

enum MtRejectReason : uint8_t {
  REJ_NONE = 0,
  REJ_DISCONNECTED = 1,
  REJ_DUPLICATE_SEQ = 2,
  REJ_LOW_CONFIDENCE = 3,
  REJ_NEEDS_REST = 4,
  REJ_REFRACTORY = 5
};

struct MtInputPacket {
  uint16_t seq;
  bool hasSeq;
  MtRawGesture gesture;
  float confidence;
  uint32_t timestampMs;
  MtInputSource source;
};

struct MtArbiterResult {
  bool accepted;
  MtIntent intent;
  MtRejectReason rejectReason;
};

class MtInputArbiter {
public:
  MtInputArbiter();

  void setConnected(bool connected);
  bool isConnected() const { return connected_; }
  bool isArmedByRest() const { return armedByRest_; }

  MtArbiterResult evaluate(const MtInputPacket& pkt, const MtProfilePreset& profile);

private:
  bool connected_;
  bool hasLastSeq_;
  uint16_t lastSeq_;
  bool hasLastAction_;
  uint32_t lastActionMs_;
  bool armedByRest_;
};
