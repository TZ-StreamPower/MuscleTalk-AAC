#include "input_arbiter.h"
#include <math.h>

MtInputArbiter::MtInputArbiter()
    : connected_(true),
      hasLastSeq_(false),
      lastSeq_(0),
      hasLastAction_(false),
      lastActionMs_(0),
      armedByRest_(true) {}

void MtInputArbiter::setConnected(bool connected, bool requireRestBetweenActions) {
  connected_ = connected;
  hasLastSeq_ = false;
  // Reliability Fix #2: Require a clean REST packet upon reconnect when configured
  armedByRest_ = connected ? !requireRestBetweenActions : false;
}

MtNavCommand MtInputArbiter::resolveCommand(MtMuscleSignal sig,
                                            const MtProfilePreset& profile) {
  if (sig >= SIG_COUNT) return CMD_NONE;
  if (sig == SIG_REST) return CMD_IDLE;

  const MtNavCommand mapped = profile.bindings[sig];
  if (mapped == CMD_NONE) return CMD_NONE;

  if (profile.controlMode == MODE_BINARY_SCAN) {
    return (mapped == CMD_SELECT) ? CMD_SELECT : CMD_NONE;
  }
  if (profile.controlMode == MODE_TWO_COMMAND) {
    return (mapped == CMD_SELECT || mapped == CMD_NEXT) ? mapped : CMD_NONE;
  }
  return mapped;
}

MtArbiterResult MtInputArbiter::evaluate(const MtInputPacket& pkt,
                                         const MtProfilePreset& profile) {
  const bool isTouch = (pkt.source == SRC_TOUCH);

  if (!connected_ && !isTouch) {
    return {false, CMD_NONE, REJ_DISCONNECTED};
  }

  // Experimental wrist-deviation signals (LEFT/RIGHT) are strictly simulated-only in v0.2.0
  if (pkt.source == SRC_EMG_BLE &&
      (pkt.signal == SIG_LEFT || pkt.signal == SIG_RIGHT)) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, CMD_NONE, REJ_EXPERIMENTAL_BLE};
  }

  if (pkt.hasSeq && hasLastSeq_ && pkt.seq == lastSeq_) {
    return {false, CMD_NONE, REJ_DUPLICATE_SEQ};
  }

  // Reliability Fix #1: Reject missing, NaN, or out-of-bounds [0..1] confidence
  if (!isTouch &&
      (!pkt.hasConfidence || isnan(pkt.confidence) ||
       pkt.confidence < 0.0f || pkt.confidence > 1.0f)) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, CMD_NONE, REJ_MISSING_CONFIDENCE};
  }

  if (pkt.signal == SIG_REST) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    armedByRest_ = true;
    return {true, CMD_IDLE, REJ_NONE};
  }

  if (!isTouch && pkt.confidence < profile.minConfidence) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, CMD_NONE, REJ_LOW_CONFIDENCE};
  }

  const MtNavCommand cmd = isTouch ? CMD_SELECT : resolveCommand(pkt.signal, profile);
  if (cmd == CMD_NONE) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, CMD_NONE, REJ_UNMAPPED_SIGNAL};
  }

  if (!isTouch && profile.requireRestBetweenActions && !armedByRest_) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, CMD_NONE, REJ_NEEDS_REST};
  }

  if (!isTouch && hasLastAction_ &&
      (pkt.timestampMs - lastActionMs_) < profile.refractoryMs) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, CMD_NONE, REJ_REFRACTORY};
  }

  if (pkt.hasSeq) {
    hasLastSeq_ = true;
    lastSeq_ = pkt.seq;
  }
  hasLastAction_ = true;
  lastActionMs_ = pkt.timestampMs;
  if (!isTouch) {
    armedByRest_ = !profile.requireRestBetweenActions;
  }

  return {true, cmd, REJ_NONE};
}
