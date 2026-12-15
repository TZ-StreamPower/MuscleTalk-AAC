import {
  CanonicalSignal,
  InputArbiterState,
  InputEvaluation,
  InputSource,
  MuscleSignal,
  NavCommand,
  RawInputPacket,
  UserProfile,
} from './types';

export function normalizeSignal(signal: MuscleSignal): CanonicalSignal {
  if (signal === 'CLOSE') return 'CLENCH';
  return signal;
}

export function isExperimentalSignal(signal: MuscleSignal): boolean {
  return signal === 'LEFT' || signal === 'RIGHT';
}

export function createInitialArbiterState(
  connected = true,
  requireRestBetweenActions = true
): InputArbiterState {
  return {
    connected,
    lastSeq: null,
    lastActionAtMs: null,
    // Start armed in initial idle state; on dynamic reconnect, require REST if configured
    armedByRest: connected ? true : !requireRestBetweenActions,
    activeSignal: 'IDLE',
  };
}

/**
 * Updates connection state safely:
 * 1) Clears stale lastSeq so a rebooted BLE transmitter starting at seq=1 is not rejected.
 * 2) Sets armedByRest = !profile.requireRestBetweenActions on reconnect so a held/tonic
 *    contraction cannot fire immediately upon link recovery without a clean REST baseline.
 */
export function setArbiterConnection(
  state: InputArbiterState,
  connected: boolean,
  profile?: Pick<UserProfile, 'requireRestBetweenActions'>
): InputArbiterState {
  const requireRest = profile?.requireRestBetweenActions ?? true;
  return {
    ...state,
    connected,
    lastSeq: null,
    armedByRest: connected ? !requireRest : false,
    activeSignal: 'IDLE',
  };
}

/**
 * Maps a normalized muscle/switch/directional signal to a decoupled navigation command
 * according to the profile's controlMode and signal bindings.
 */
export function resolveNavCommand(
  signal: MuscleSignal,
  profile: UserProfile
): NavCommand | null {
  const canonical = normalizeSignal(signal);
  if (canonical === 'REST') {
    return 'IDLE';
  }

  const bindings = profile.bindings ?? {};
  const mapped =
    bindings[signal] ??
    bindings[canonical] ??
    (canonical === 'CLENCH' ? bindings.CLOSE : undefined) ??
    null;

  if (!mapped) return null;

  // Enforce mode constraints so stray gestures do not trigger disabled axes
  if (profile.controlMode === 'BINARY_SCAN') {
    return mapped === 'SELECT' ? 'SELECT' : null;
  }
  if (profile.controlMode === 'TWO_COMMAND') {
    return mapped === 'SELECT' || mapped === 'NEXT' ? mapped : null;
  }
  // DIRECTIONAL supports SELECT, NEXT, PREVIOUS
  return mapped;
}

/**
 * Parses wire payloads matching firmware MtBleInputAdapter::parsePayload 1:1.
 * Missing confidence fields remain undefined so evaluateInputPacket rejects them safely.
 */
export function parseWirePayload(
  payload: string | Uint8Array,
  source: InputSource,
  timestampMs: number
): RawInputPacket | null {
  if (payload instanceof Uint8Array) {
    if (payload.length !== 4) return null;
    const code = payload[2];
    const pct = payload[3];
    if (code > 5 || pct > 100) return null;
    const codeMap: CanonicalSignal[] = [
      'REST',
      'OPEN',
      'CLENCH',
      'SWITCH',
      'LEFT',
      'RIGHT',
    ];
    return {
      seq: payload[0] | (payload[1] << 8),
      signal: codeMap[code],
      confidence: pct / 100,
      timestampMs,
      source,
    };
  }

  const trimmed = payload.trim();
  if (!trimmed) return null;

  const parseToken = (raw: string): RawInputPacket['signal'] => {
    const up = raw.trim().toUpperCase();
    if (up === 'REST') return 'REST';
    if (up === 'OPEN') return 'OPEN';
    if (up === 'CLENCH') return 'CLENCH';
    if (up === 'CLOSE') return 'CLOSE';
    if (up === 'SWITCH') return 'SWITCH';
    if (up === 'LEFT') return 'LEFT';
    if (up === 'RIGHT') return 'RIGHT';
    return 'UNKNOWN';
  };

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as {
        seq?: unknown;
        g?: unknown;
        signal?: unknown;
        c?: unknown;
        confidence?: unknown;
      };
      const sigStr = typeof obj.g === 'string' ? obj.g : typeof obj.signal === 'string' ? obj.signal : '';
      const sig = parseToken(sigStr);
      if (!sig) return null;
      const rawConf = obj.c !== undefined ? obj.c : obj.confidence;
      const confidence =
        typeof rawConf === 'number' && Number.isFinite(rawConf) ? rawConf : undefined;
      const seq =
        typeof obj.seq === 'number' && Number.isInteger(obj.seq) && obj.seq >= 0 && obj.seq <= 65535
          ? obj.seq
          : undefined;
      return { seq, signal: sig, confidence, timestampMs, source };
    } catch {
      return null;
    }
  }

  const parts = trimmed.split(',');
  if (parts.length === 1) {
    const sig = parseToken(parts[0]);
    if (!sig) return null;
    // Bare token has no confidence attached -> undefined
    return { signal: sig, confidence: undefined, timestampMs, source };
  }

  if (parts.length === 2 || parts.length === 3) {
    const seqNum = Number(parts[0]);
    const sig = parseToken(parts[1]);
    const seq = /^\d+$/.test(parts[0].trim()) && seqNum <= 65535 ? seqNum : undefined;
    let confidence: number | undefined = undefined;
    if (parts.length >= 3 && parts[2].trim() !== '') {
      const parsedConf = Number(parts[2]);
      if (Number.isFinite(parsedConf)) {
        confidence = parsedConf;
      }
    }
    return { seq, signal: sig, confidence, timestampMs, source };
  }

  return null;
}

/**
 * Deterministic v0.2.0 EMG / Switch / Simulated-Directional safety filter.
 */
export function evaluateInputPacket(
  state: InputArbiterState,
  packet: RawInputPacket,
  profile: UserProfile
): InputEvaluation {
  const isTouch = packet.source === 'TOUCH';
  if (packet.signal === 'UNKNOWN') {
    return { accepted: false, normalizedSignal: 'UNKNOWN', command: null,
      reason: 'UNKNOWN_SIGNAL', nextArbiter: state };
  }
  const normalized = normalizeSignal(packet.signal);

  if (!state.connected && !isTouch) {
    return {
      accepted: false,
      normalizedSignal: normalized,
      command: null,
      reason: 'PAUSED_DISCONNECTED',
      nextArbiter: state,
    };
  }

  const research = profile.id === 'binary-autoscan' && !isTouch;
  const seq = packet.seq;
  if ((research && seq === undefined) ||
      (seq !== undefined && (!Number.isInteger(seq) || seq < 0 || seq > 65535))) {
    return { accepted: false, normalizedSignal: normalized, command: null,
      reason: 'MISSING_SEQ', nextArbiter: state };
  }
  if (seq !== undefined && state.lastSeq !== null &&
      seq < state.lastSeq && state.lastSeq - seq < 32768) {
    return { accepted: false, normalizedSignal: normalized, command: null,
      reason: 'STALE_SEQ', nextArbiter: state };
  }

  // Experimental wrist-deviation signals (LEFT/RIGHT) are strictly simulated-only in v0.2.0
  if (packet.source === 'EMG_BLE' && isExperimentalSignal(packet.signal)) {
    return {
      accepted: false,
      normalizedSignal: normalized,
      command: null,
      reason: 'EXPERIMENTAL_BLE_BLOCKED',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  if (
    packet.seq !== undefined &&
    state.lastSeq !== null &&
    packet.seq === state.lastSeq
  ) {
    return {
      accepted: false,
      normalizedSignal: normalized,
      command: null,
      reason: 'DUPLICATE_SEQ',
      nextArbiter: state,
    };
  }

  // Reliability Fix #1: Reject packets with missing, NaN, or out-of-range [0..1] confidence
  if (
    !isTouch &&
    (typeof packet.confidence !== 'number' ||
      !Number.isFinite(packet.confidence) ||
      packet.confidence < 0 ||
      packet.confidence > 1)
  ) {
    return {
      accepted: false,
      normalizedSignal: normalized,
      command: null,
      reason: 'MISSING_CONFIDENCE',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  if (!isTouch && (packet.confidence as number) < profile.minConfidence) {
    return {
      accepted: false,
      normalizedSignal: normalized,
      command: null,
      reason: 'LOW_CONFIDENCE',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  if (normalized === 'REST') {
    return {
      accepted: true,
      normalizedSignal: 'REST',
      command: 'IDLE',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
        armedByRest: true,
        activeSignal: 'IDLE',
      },
    };
  }

  if (research && packet.source !== 'SIMULATED' && normalized !== 'SWITCH') {
    return { accepted: false, normalizedSignal: normalized, command: null,
      reason: 'UNMAPPED_SIGNAL', nextArbiter: { ...state, lastSeq: seq ?? state.lastSeq } };
  }
  const command = isTouch ? 'SELECT' : resolveNavCommand(packet.signal, profile);
  if (!command) {
    return {
      accepted: false,
      normalizedSignal: normalized,
      command: null,
      reason: 'UNMAPPED_SIGNAL',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  if (!isTouch && profile.requireRestBetweenActions && !state.armedByRest) {
    return {
      accepted: false,
      normalizedSignal: normalized,
      command: null,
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
      normalizedSignal: normalized,
      command: null,
      reason: 'REFRACTORY_WINDOW',
      nextArbiter: {
        ...state,
        lastSeq: packet.seq ?? state.lastSeq,
      },
    };
  }

  return {
    accepted: true,
    normalizedSignal: normalized,
    command,
    nextArbiter: {
      ...state,
      lastSeq: packet.seq ?? state.lastSeq,
      lastActionAtMs: packet.timestampMs,
      armedByRest: isTouch ? state.armedByRest : !profile.requireRestBetweenActions,
      activeSignal: normalized,
    },
  };
}
