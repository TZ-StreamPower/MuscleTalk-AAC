// SYNTHETIC only. Set MT_REPLAY to the host binary to compare every event.
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import fixture from './SYNTHETIC-MT-v0.3-events.json';
import profiles from '@shared/profiles.json';
import vocab from '@shared/vocabulary.json';
import { aacReducer, createInitialAacState, getVisibleScanTargets } from '../src/engine/aacEngine';
import { createInitialArbiterState, evaluateInputPacket, parseWirePayload, setArbiterConnection } from '../src/engine/inputFilter';
import { OfflineStubLlmAdapter } from '../src/engine/llmAdapter';

const profile = profiles.find(p => p.id === fixture.profile);
const ctx = { ...vocab, profile, workspaceMode: 'COMMUNICATION',
  llmAdapter: new OfflineStubLlmAdapter(vocab.l4Extension.offlineStubTemplates) };

function run(events, total) {
  let state = aacReducer(createInitialAacState(), { type: 'JUMP_QUICK_TALK' }, ctx);
  let arb = createInitialArbiterState();
  let anchor = 0, opened = 0, speech = 0;
  const inputs = [], rows = [];
  for (const [index, event] of events.entries()) {
    const { t, signal, seq, c } = event;
    const label = 'step ' + (index + 1) + ' ' + signal;
    if (t === null) anchor = opened + profile.scanIntervalMs;
    const now = typeof t === 'string' ? anchor + Number(t) : t ?? anchor;
    let wire = signal, decision = signal;
    if (signal.startsWith('LINK_')) {
      const connected = signal === 'LINK_UP';
      arb = setArbiterConnection(arb, connected, profile);
      state = aacReducer(state, { type: 'SET_CONNECTION', connected }, ctx);
      expect(state.pendingConfirm, label).toBeNull();
      expect(arb.armedByRest, label).toBe(false);
      if (!speech) expect(getVisibleScanTargets(state, ctx)[state.focusIndex].id, label).toBe('l3-qt-no');
    } else if (signal.startsWith('SCAN_')) {
      wire = decision = 'SCAN_TICK';
      state = aacReducer(state, { type: 'NEXT' }, ctx);
      if (signal === 'SCAN_UNTIL_SPEAK') expect(state.pendingConfirm?.modalFocusIndex, label).toBe(0);
      else expect(getVisibleScanTargets(state, ctx)[state.focusIndex].id, label).toBe('l3-qt-no');
    } else {
      wire = seq == null ? signal : [seq, signal, c ?? ''].join(',');
      const packet = parseWirePayload(wire, 'EMG_BLE', now);
      const result = evaluateInputPacket(arb, packet, profile);
      arb = result.nextArbiter;
      decision = result.command ?? result.reason;
      const expected = event.expect.match(/^REJECT ([A-Z_]+)/)?.[1] ??
        (signal === 'REST' ? 'IDLE' : 'SELECT');
      expect(decision, label).toBe(expected);
      if (decision === 'SELECT') {
        const before = state.pendingConfirm;
        state = aacReducer(state, { type: 'SELECT', timestampMs: now }, ctx);
        if (!before) {
          opened = now;
          expect(state.pendingConfirm?.modalFocusIndex, label).toBe(1);
        } else {
          expect(state.pendingConfirm, label).toBeNull();
          if (before.modalFocusIndex === 0) ++speech;
        }
      }
    }
    expect(state.speechEventSeq, label).toBe(speech);
    inputs.push(now + ' ' + wire);
    rows.push([decision, +arb.armedByRest, +state.pausedDisconnected,
      state.pendingConfirm?.modalFocusIndex ?? -1, state.focusIndex, speech].join(' '));
  }
  expect(speech).toBe(total);
  if (process.env.MT_REPLAY) {
    const native = execFileSync(process.env.MT_REPLAY, [], {
      input: inputs.join('\n') + '\n', encoding: 'utf8'
    }).trim().split(/\r?\n/);
    expect(native.length).toBe(rows.length);
    rows.forEach((row, i) => expect(native[i], 'first divergence at step ' + (i+1) + ' ' + inputs[i]).toBe(row));
  }
}

for (const [name, test] of Object.entries(fixture.cases)) {
  it(name, () => run(test.events, test.expect_total_speech ?? 0));
}

it('checks compact JSON, binary, boundary confidence and invalid wire tokens', () => {
  for (const [wire, expected] of [
    ['{"seq":1,"g":"REST","c":0.7}', 'IDLE'],
    [new Uint8Array([255,255,3,90]), 'SELECT'],
    ['65536,REST,1', 'MISSING_SEQ'], [',REST,1', 'MISSING_SEQ'],
    ['1,RESTORE,1', 'UNKNOWN_SIGNAL'], ['NEXT', 'UNKNOWN_SIGNAL'],
    ['1,CLENCH,1', 'UNMAPPED_SIGNAL']
  ]) {
    const r = evaluateInputPacket(createInitialArbiterState(), parseWirePayload(wire,'EMG_BLE',0), profile);
    expect(r.command ?? r.reason).toBe(expected);
  }
});
