import { describe, expect, it } from 'vitest';
import rawProfiles from '@shared/profiles.json';
import {
  createInitialArbiterState,
  evaluateInputPacket,
  setArbiterConnection,
} from '../src/engine/inputFilter';
import { UserProfile } from '../src/engine/types';

const standardProfile = rawProfiles[0] as UserProfile;

describe('EMG & Switch Input Safety Filter', () => {
  it('maps OPEN -> NEXT, REST -> IDLE, CLOSE -> SELECT deterministically', () => {
    let arb = createInitialArbiterState(true);

    const r1 = evaluateInputPacket(
      arb,
      { gesture: 'OPEN', confidence: 0.88, seq: 1, timestampMs: 1000, source: 'EMG_BLE' },
      standardProfile
    );
    expect(r1.accepted).toBe(true);
    expect(r1.intent).toBe('NEXT');
    arb = r1.nextArbiter;

    const rRest = evaluateInputPacket(
      arb,
      { gesture: 'REST', confidence: 0.99, seq: 2, timestampMs: 1250, source: 'EMG_BLE' },
      standardProfile
    );
    expect(rRest.accepted).toBe(true);
    expect(rRest.intent).toBe('IDLE');
    arb = rRest.nextArbiter;

    const r2 = evaluateInputPacket(
      arb,
      { gesture: 'CLOSE', confidence: 0.91, seq: 3, timestampMs: 1600, source: 'EMG_BLE' },
      standardProfile
    );
    expect(r2.accepted).toBe(true);
    expect(r2.intent).toBe('SELECT');
  });

  it('rejects uncertain EMG contractions below minConfidence', () => {
    const arb = createInitialArbiterState(true);
    const res = evaluateInputPacket(
      arb,
      { gesture: 'CLOSE', confidence: 0.55, seq: 10, timestampMs: 1000, source: 'EMG_BLE' },
      standardProfile
    );
    expect(res.accepted).toBe(false);
    expect(res.reason).toBe('LOW_CONFIDENCE');
  });

  it('rejects duplicate packet sequence numbers', () => {
    let arb = createInitialArbiterState(true);
    const first = evaluateInputPacket(
      arb,
      { gesture: 'OPEN', confidence: 0.85, seq: 42, timestampMs: 1000, source: 'EMG_BLE' },
      standardProfile
    );
    expect(first.accepted).toBe(true);
    arb = first.nextArbiter;

    const dup = evaluateInputPacket(
      arb,
      { gesture: 'OPEN', confidence: 0.85, seq: 42, timestampMs: 2000, source: 'EMG_BLE' },
      standardProfile
    );
    expect(dup.accepted).toBe(false);
    expect(dup.reason).toBe('DUPLICATE_SEQ');
  });

  it('requires REST re-arm and respects refractory window against spastic double-bounces', () => {
    let arb = createInitialArbiterState(true);
    const first = evaluateInputPacket(
      arb,
      { gesture: 'OPEN', confidence: 0.9, seq: 1, timestampMs: 1000, source: 'EMG_SIM' },
      standardProfile
    );
    expect(first.accepted).toBe(true);
    arb = first.nextArbiter;

    // Sustained contraction without REST
    const noRest = evaluateInputPacket(
      arb,
      { gesture: 'OPEN', confidence: 0.9, seq: 2, timestampMs: 1600, source: 'EMG_SIM' },
      standardProfile
    );
    expect(noRest.accepted).toBe(false);
    expect(noRest.reason).toBe('NEEDS_REST_REARM');
    arb = noRest.nextArbiter;

    // Quick REST followed by premature contraction inside 450ms refractory window
    arb = evaluateInputPacket(
      arb,
      { gesture: 'REST', confidence: 0.99, seq: 3, timestampMs: 1100, source: 'EMG_SIM' },
      standardProfile
    ).nextArbiter;

    const tooFast = evaluateInputPacket(
      arb,
      { gesture: 'CLOSE', confidence: 0.9, seq: 4, timestampMs: 1200, source: 'EMG_SIM' },
      standardProfile
    );
    expect(tooFast.accepted).toBe(false);
    expect(tooFast.reason).toBe('REFRACTORY_WINDOW');
  });

  it('pauses EMG input while disconnected and re-arms cleanly upon reconnect', () => {
    let arb = setArbiterConnection(createInitialArbiterState(true), false);

    const blocked = evaluateInputPacket(
      arb,
      { gesture: 'OPEN', confidence: 0.95, seq: 7, timestampMs: 2000, source: 'EMG_BLE' },
      standardProfile
    );
    expect(blocked.accepted).toBe(false);
    expect(blocked.reason).toBe('PAUSED_DISCONNECTED');

    // Reconnect
    arb = setArbiterConnection(arb, true);
    const resumed = evaluateInputPacket(
      arb,
      { gesture: 'OPEN', confidence: 0.95, seq: 8, timestampMs: 2500, source: 'EMG_BLE' },
      standardProfile
    );
    expect(resumed.accepted).toBe(true);
    expect(resumed.intent).toBe('NEXT');
  });
});
