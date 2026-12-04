#include "input_arbiter.h"

MtInputArbiter::MtInputArbiter()
    : connected_(true),
      hasLastSeq_(false),
      lastSeq_(0),
      hasLastAction_(false),
      lastActionMs_(0),
      armedByRest_(true) {}

void MtInputArbiter::setConnected(bool connected) {
  connected_ = connected;
  armedByRest_ = true;
}

MtArbiterResult MtInputArbiter::evaluate(const MtInputPacket& pkt,
                                         const MtProfilePreset& profile) {
  const bool isTouch = (pkt.source == SRC_TOUCH);

  if (!connected_ && !isTouch) {
    return {false, INTENT_NONE, REJ_DISCONNECTED};
  }

  if (pkt.hasSeq && hasLastSeq_ && pkt.seq == lastSeq_) {
    return {false, INTENT_NONE, REJ_DUPLICATE_SEQ};
  }

  if (pkt.gesture == GESTURE_REST) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    armedByRest_ = true;
    return {true, INTENT_IDLE, REJ_NONE};
  }

  if (!isTouch && pkt.confidence < profile.minConfidence) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, INTENT_NONE, REJ_LOW_CONFIDENCE};
  }

  if (!isTouch && profile.requireRestBetweenActions && !armedByRest_) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, INTENT_NONE, REJ_NEEDS_REST};
  }

  if (!isTouch && hasLastAction_ &&
      (pkt.timestampMs - lastActionMs_) < profile.refractoryMs) {
    if (pkt.hasSeq) {
      hasLastSeq_ = true;
      lastSeq_ = pkt.seq;
    }
    return {false, INTENT_NONE, REJ_REFRACTORY};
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

  MtIntent intent = (pkt.gesture == GESTURE_OPEN) ? INTENT_NEXT : INTENT_SELECT;
  return {true, intent, REJ_NONE};
}
