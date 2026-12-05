import { describe, expect, it } from 'vitest';
import rawProfiles from '@shared/profiles.json';
import {
  createInitialArbiterState,
  evaluateInputPacket,
  parseWirePayload,
  setArbiterConnection,
} from '../src/engine/inputFilter';
import { UserProfile } from '../src/engine/types';

const binaryProfile = rawProfiles[0] as UserProfile;
const twoCmdProfile = rawProfiles[1] as UserProfile;
const directionalProfile = rawProfiles[2] as UserProfile;

describe('v0.2.0 Decoupled Input Architecture & Reliability Fixes', () => {
  it('supports Binary mode (CLENCH -> SELECT, REST -> IDLE) and ignores unmapped directional/secondary signals', () => {
    let arb = createInitialArbiterState(true, true);

    const unmappedOpen = evaluateInputPacket(
      arb,
      { signal: 'OPEN', confidence: 0.92, seq: 1, timestampMs: 1000, source: 'SIMULATED' },
      binaryProfile
    );
    expect(unmappedOpen.accepted).toBe(false);
    expect(unmappedOpen.reason).toBe('UNMAPPED_SIGNAL');
    arb = unmappedOpen.nextArbiter;

    const clench = evaluateInputPacket(
      arb,
      { signal: 'CLENCH', confidence: 0.89, seq: 2, timestampMs: 1500, source: 'EMG_BLE' },
      binaryProfile
    );
    expect(clench.accepted).toBe(true);
    expect(clench.command).toBe('SELECT');
  });

  it('supports Two-Command mode (OPEN -> NEXT, CLENCH/CLOSE -> SELECT, REST -> IDLE) with customisable bindings', () => {
    let arb = createInitialArbiterState(true, true);

    const step = evaluateInputPacket(
      arb,
      { signal: 'OPEN', confidence: 0.86, seq: 1, timestampMs: 1000, source: 'EMG_BLE' },
      twoCmdProfile
    );
    expect(step.accepted).toBe(true);
    expect(step.command).toBe('NEXT');
    arb = step.nextArbiter;

    arb = evaluateInputPacket(
      arb,
      { signal: 'REST', confidence: 0.99, seq: 2, timestampMs: 1200, source: 'EMG_BLE' },
      twoCmdProfile
    ).nextArbiter;

    // Backward-compatible v0.1.0 CLOSE alias maps to CLENCH -> SELECT
    const sel = evaluateInputPacket(
      arb,
      { signal: 'CLOSE', confidence: 0.9, seq: 3, timestampMs: 1600, source: 'EMG_BLE' },
      twoCmdProfile
    );
    expect(sel.accepted).toBe(true);
    expect(sel.normalizedSignal).toBe('CLENCH');
    expect(sel.command).toBe('SELECT');

    // Swapped decoupled binding: CLENCH -> NEXT, OPEN -> SELECT
    const swappedProfile: UserProfile = {
      ...twoCmdProfile,
      bindings: { CLENCH: 'NEXT', OPEN: 'SELECT', REST: 'IDLE' },
    };
    const swappedRes = evaluateInputPacket(
      createInitialArbiterState(true, true),
      { signal: 'CLENCH', confidence: 0.9, seq: 10, timestampMs: 2500, source: 'SIMULATED' },
      swappedProfile
    );
    expect(swappedRes.accepted).toBe(true);
    expect(swappedRes.command).toBe('NEXT');
  });

  it('supports Directional mode (LEFT -> PREVIOUS, RIGHT -> NEXT, CLENCH -> SELECT) on simulated inputs while blocking LEFT/RIGHT over live BLE', () => {
    let arb = createInitialArbiterState(true, true);

    const leftSim = evaluateInputPacket(
      arb,
      { signal: 'LEFT', confidence: 0.9, seq: 1, timestampMs: 1000, source: 'SIMULATED' },
      directionalProfile
    );
    expect(leftSim.accepted).toBe(true);
    expect(leftSim.command).toBe('PREVIOUS');
    arb = leftSim.nextArbiter;

    arb = evaluateInputPacket(
      arb,
      { signal: 'REST', confidence: 0.98, seq: 2, timestampMs: 1200, source: 'SIMULATED' },
      directionalProfile
    ).nextArbiter;

    const rightSim = evaluateInputPacket(
      arb,
      { signal: 'RIGHT', confidence: 0.9, seq: 3, timestampMs: 1500, source: 'SIMULATED' },
      directionalProfile
    );
    expect(rightSim.accepted).toBe(true);
    expect(rightSim.command).toBe('NEXT');

    // Experimental wrist-deviation must NOT be accepted from live EMG_BLE
    const bleBlocked = evaluateInputPacket(
      createInitialArbiterState(true, true),
      { signal: 'LEFT', confidence: 0.95, seq: 4, timestampMs: 2000, source: 'EMG_BLE' },
      directionalProfile
    );
    expect(bleBlocked.accepted).toBe(false);
    expect(bleBlocked.reason).toBe('EXPERIMENTAL_BLE_BLOCKED');
  });

  it('Reliability Fix #1: rejects missing, NaN, or out-of-range confidence across raw packets and wire formats', () => {
    const arb = createInitialArbiterState(true, true);

    const missingUndef = evaluateInputPacket(
      arb,
      { signal: 'CLENCH', confidence: undefined, seq: 1, timestampMs: 1000, source: 'EMG_BLE' },
      twoCmdProfile
    );
    expect(missingUndef.accepted).toBe(false);
    expect(missingUndef.reason).toBe('MISSING_CONFIDENCE');

    const missingNaN = evaluateInputPacket(
      arb,
      { signal: 'CLENCH', confidence: Number.NaN, seq: 2, timestampMs: 1000, source: 'EMG_BLE' },
      twoCmdProfile
    );
    expect(missingNaN.accepted).toBe(false);
    expect(missingNaN.reason).toBe('MISSING_CONFIDENCE');

    const csvNoConf = parseWirePayload('104,CLENCH', 'EMG_BLE', 1200);
    expect(csvNoConf).not.toBeNull();
    expect(csvNoConf?.confidence).toBeUndefined();
    const csvEval = evaluateInputPacket(arb, csvNoConf!, twoCmdProfile);
    expect(csvEval.accepted).toBe(false);
    expect(csvEval.reason).toBe('MISSING_CONFIDENCE');

    const jsonNoConf = parseWirePayload('{"seq":105,"g":"CLENCH"}', 'EMG_BLE', 1300);
    expect(jsonNoConf).not.toBeNull();
    expect(jsonNoConf?.confidence).toBeUndefined();
    const jsonEval = evaluateInputPacket(arb, jsonNoConf!, twoCmdProfile);
    expect(jsonEval.accepted).toBe(false);
    expect(jsonEval.reason).toBe('MISSING_CONFIDENCE');
  });

  it('Reliability Fix #2: requires REST baseline to re-arm after reconnect and clears stale seq lockouts', () => {
    let arb = createInitialArbiterState(true, true);

    // Fire seq=1 before disconnect
    arb = evaluateInputPacket(
      arb,
      { signal: 'OPEN', confidence: 0.9, seq: 1, timestampMs: 1000, source: 'EMG_BLE' },
      twoCmdProfile
    ).nextArbiter;

    // Disconnect then reconnect (e.g. transmitter rebooted and restarts at seq=1)
    arb = setArbiterConnection(arb, false, twoCmdProfile);
    arb = setArbiterConnection(arb, true, twoCmdProfile);
    expect(arb.armedByRest).toBe(false);
    expect(arb.lastSeq).toBeNull();

    // Immediate tonic contraction upon reconnect MUST be rejected until REST arrives
    const premature = evaluateInputPacket(
      arb,
      { signal: 'CLENCH', confidence: 0.95, seq: 1, timestampMs: 2500, source: 'EMG_BLE' },
      twoCmdProfile
    );
    expect(premature.accepted).toBe(false);
    expect(premature.reason).toBe('NEEDS_REST_REARM');
    arb = premature.nextArbiter;

    // Send clean REST baseline -> re-arms arbiter
    const restPkt = evaluateInputPacket(
      arb,
      { signal: 'REST', confidence: 0.99, seq: 2, timestampMs: 2700, source: 'EMG_BLE' },
      twoCmdProfile
    );
    expect(restPkt.accepted).toBe(true);
    expect(restPkt.nextArbiter.armedByRest).toBe(true);
    arb = restPkt.nextArbiter;

    // Subsequent contraction now succeeds cleanly
    const validAfterRest = evaluateInputPacket(
      arb,
      { signal: 'CLENCH', confidence: 0.92, seq: 3, timestampMs: 3200, source: 'EMG_BLE' },
      twoCmdProfile
    );
    expect(validAfterRest.accepted).toBe(true);
    expect(validAfterRest.command).toBe('SELECT');
  });
});
