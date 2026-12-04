import {
  InputArbiterState,
  InputEvaluation,
  RawInputPacket,
  UserProfile,
} from './types';

export function createInitialArbiterState(connected = true): InputArbiterState {
  return {
    connected,
    lastSeq: null,
    lastActionAtMs: null,
    armedByRest: true,
    activeGesture: 'IDLE',
  };
}

export function setArbiterConnection(
  state: InputArbiterState,
  connected: boolean
): InputArbiterState {
  return {
    ...state,
    connected,
    // Always re-arm cleanly upon reconnection so no stale lockout persists
    armedByRest: true,
    activeGesture: 'IDLE',
  };
}

/**
 * Deterministic EMG & single-switch safety filter.
 * Rejects inputs while disconnected, duplicate sequence IDs, uncertain low-confidence
 * contractions, sustained holds lacking REST re-arm, and duplicate bounces inside refractoryMs.
 */
export function evaluateInputPacket(
  state: InputArbiterState,
  packet: RawInputPacket,
  profile: UserProfile
): InputEvaluation {
  const isTouch = packet.source === 'TOUCH';

  if (!state.connected && !isTouch) {
    return {
      accepted: false,
      intent: null,
      reason: 'PAUSED_DISCONNECTED',
      nextArbiter: state,
    };
  }

  if (
    packet.seq !== undefined &&
    state.lastSeq !== null &&
    packet.seq === state.lastSeq
  ) {
    return {
      accepted: false,
      intent: null,
      reason: 'DUPLICATE_SEQ',
      nextArbiter: state,
    };
  }

  if (packet.gesture === 'REST') {
    return {
      accepted: true,
      intent: 'IDLE',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
        armedByRest: true,
        activeGesture: 'IDLE',
      },
    };
  }

  if (!isTouch && packet.confidence < profile.minConfidence) {
    return {
      accepted: false,
      intent: null,
      reason: 'LOW_CONFIDENCE',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  if (!isTouch && profile.requireRestBetweenActions && !state.armedByRest) {
    return {
      accepted: false,
      intent: null,
      reason: 'NEEDS_REST_REARM',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  if (
    !isTouch &&
    state.lastActionAtMs !== null &&
    packet.timestampMs - state.lastActionAtMs < profile.refractoryMs
  ) {
    return {
      accepted: false,
      intent: null,
      reason: 'REFRACTORY_WINDOW',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  let intent: 'NEXT' | 'SELECT' = 'SELECT';
  if (packet.gesture === 'OPEN') {
    intent = 'NEXT';
  } else {
    // CLOSE or SWITCH -> SELECT in both EMG_TWO_ACTION and SINGLE_SWITCH_SCAN
    intent = 'SELECT';
  }

  return {
    accepted: true,
    intent,
    nextArbiter: {
      ...state,
      lastSeq: packet.seq ?? state.lastSeq,
      lastActionAtMs: packet.timestampMs,
      armedByRest: isTouch ? state.armedByRest : !profile.requireRestBetweenActions,
      activeGesture: packet.gesture,
    },
  };
}
