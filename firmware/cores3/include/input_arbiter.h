#pragma once
#include <stdint.h>
#include "shared_aac_data.h"

enum MtInputSource : uint8_t {
  SRC_EMG_BLE = 0,
  SRC_SERIAL_SIM = 1,
  SRC_TOUCH = 2
};

enum MtRejectReason : uint8_t {
  REJ_NONE = 0,
  REJ_DISCONNECTED = 1,
  REJ_MISSING_CONFIDENCE = 2,
  REJ_DUPLICATE_SEQ = 3,
  REJ_LOW_CONFIDENCE = 4,
  REJ_EXPERIMENTAL_BLE = 5,
  REJ_UNMAPPED_SIGNAL = 6,
  REJ_NEEDS_REST = 7,
  REJ_REFRACTORY = 8,
  REJ_MISSING_SEQ = 9,
  REJ_STALE_SEQ = 10,
  REJ_UNKNOWN_SIGNAL = 11
};

struct MtInputPacket {
  uint16_t seq;
  bool hasSeq;
  MtMuscleSignal signal;
  float confidence;
  bool hasConfidence;
  uint32_t timestampMs;
  MtInputSource source;
};

struct MtArbiterResult {
  bool accepted;
  MtNavCommand command;
  MtRejectReason rejectReason;
};

class MtInputArbiter {
public:
  MtInputArbiter();

  void setConnected(bool connected, bool requireRestBetweenActions);
  bool isConnected() const { return connected_; }
  bool isArmedByRest() const { return armedByRest_; }

  static MtNavCommand resolveCommand(MtMuscleSignal sig,
                                     const MtProfilePreset& profile);

  MtArbiterResult evaluate(const MtInputPacket& pkt,
                           const MtProfilePreset& profile);

private:
  bool connected_;
  bool hasLastSeq_;
  uint16_t lastSeq_;
  bool hasLastAction_;
  uint32_t lastActionMs_;
  bool armedByRest_;
};
