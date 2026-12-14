// SYNTHETIC-MT-001 — engine-level replay harness (SYNTHETIC data only; not a device or clinical result).
// Replays a scripted single-switch trace through evaluateInputPacket -> aacReducer with the
// binary-autoscan profile, modelling the App.tsx auto-scan timer (NEXT every scanIntervalMs,
// restarted whenever screen / focusIndex / pendingConfirm change, paused while disconnected).
import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import {
  createInitialArbiterState,
  evaluateInputPacket,
  setArbiterConnection,
} from '../src/engine/inputFilter';
import { OfflineStubLlmAdapter } from '../src/engine/llmAdapter';
import {
  AacState,
  FollowUpItem,
  InputArbiterState,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4StubTemplate,
  MuscleSignal,
  UserProfile,
} from '../src/engine/types';

const profile = rawProfiles.find((p) => p.id === 'binary-autoscan') as UserProfile;

const ctx: AacDataContext = {
  l1Categories: rawVocab.l1Categories as L1Category[],
  l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
  l3Phrases: rawVocab.l3Phrases as L3Phrase[],
  repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
  profile,
  workspaceMode: 'COMMUNICATION',
  llmAdapter: new OfflineStubLlmAdapter(
    rawVocab.l4Extension.offlineStubTemplates as L4StubTemplate[]
  ),
};

type Step =
  | { t: number; kind: 'PKT'; seq?: number; signal: MuscleSignal; c?: number; note: string }
  | { t: number; kind: 'LINK'; connected: boolean; note: string };

// Times are relative ms from trace start. Signal SWITCH via EMG_BLE source.
const TRACE: Step[] = [
  { t: 0, kind: 'PKT', seq: 1, signal: 'REST', c: 0.95, note: 'A1 有效静息' },
  // scan tick at 1800 moves focus 0 -> 1 ("No / Pause")
  { t: 2000, kind: 'PKT', seq: 2, signal: 'SWITCH', c: 0.9, note: 'A2 焦点在目标时激活' },
  { t: 2100, kind: 'PKT', seq: 3, signal: 'SWITCH', c: 0.9, note: 'B1 持续激活（未静息）' },
  { t: 2150, kind: 'PKT', seq: 3, signal: 'SWITCH', c: 0.9, note: 'B2 重复序号' },
  { t: 2200, kind: 'PKT', seq: 4, signal: 'SWITCH', c: 0.55, note: 'B3 低置信度' },
  { t: 2250, kind: 'PKT', seq: 5, signal: 'SWITCH', note: 'B4 缺失置信度' },
  { t: 2400, kind: 'PKT', seq: 6, signal: 'REST', c: 0.95, note: 'C1 有效静息' },
  { t: 2450, kind: 'PKT', seq: 7, signal: 'SWITCH', c: 0.9, note: 'C2 过早重触（不应期内）' },
  // scan tick at 3800 (2000 + 1800) moves modal focus Speak(0) -> Cancel(1)
  { t: 4000, kind: 'PKT', seq: 8, signal: 'SWITCH', c: 0.9, note: 'C3 在“取消”上选择' },
  { t: 4200, kind: 'PKT', seq: 9, signal: 'REST', c: 0.95, note: 'D1 有效静息' },
  { t: 4800, kind: 'PKT', seq: 10, signal: 'SWITCH', c: 0.9, note: 'D2 重新选择同一目标' },
  { t: 5100, kind: 'PKT', seq: 11, signal: 'REST', c: 0.95, note: 'D3 有效静息' },
  { t: 5500, kind: 'PKT', seq: 12, signal: 'SWITCH', c: 0.9, note: 'D4 在“播报”上明确确认' },
  { t: 5600, kind: 'PKT', seq: 13, signal: 'SWITCH', c: 0.9, note: 'D5 确认后持续激活' },
  { t: 6000, kind: 'LINK', connected: false, note: 'E1 断连' },
  { t: 6200, kind: 'PKT', seq: 14, signal: 'SWITCH', c: 0.9, note: 'E2 断连期间激活' },
  { t: 7000, kind: 'LINK', connected: true, note: 'E3 重连（发送端重启，seq 从 1 开始）' },
  { t: 7100, kind: 'PKT', seq: 1, signal: 'SWITCH', c: 0.9, note: 'E4 重连后未静息即激活' },
  { t: 7300, kind: 'PKT', seq: 2, signal: 'REST', c: 0.2, note: 'E5 低置信度 REST' },
  { t: 7600, kind: 'PKT', seq: 3, signal: 'SWITCH', c: 0.9, note: 'E6 低置信度 REST 之后激活' },
];

function focusLabel(s: AacState): string {
  if (s.pendingConfirm) {
    return `modal:${['Speak', 'Cancel', 'Adjust'][s.pendingConfirm.modalFocusIndex]}(${s.pendingConfirm.phraseId})`;
  }
  const targets = getVisibleScanTargets(s, ctx);
  const len = targets.length;
  const i = ((s.focusIndex % len) + len) % len;
  return `${s.screen}[${i}]:${targets[i]?.id}`;
}

function scanKey(s: AacState): string {
  return `${s.screen}|${s.focusIndex}|${s.pendingConfirm ? JSON.stringify(s.pendingConfirm.modalFocusIndex) + s.pendingConfirm.phraseId : 'none'}`;
}

describe('SYNTHETIC-MT-001 replay (engine level, SYNTHETIC)', () => {
  it('replays the trace and records each step', () => {
    let aac: AacState = aacReducer(createInitialAacState(), { type: 'JUMP_QUICK_TALK' }, ctx);
    let arb: InputArbiterState = createInitialArbiterState(true, profile.requireRestBetweenActions);
    const rows: Record<string, unknown>[] = [];

    let scanStart = 0;
    let lastKey = scanKey(aac);
    const advanceScan = (until: number) => {
      // NEXT ticks fire at scanStart + interval while connected
      while (!aac.pausedDisconnected && scanStart + profile.scanIntervalMs <= until) {
        const tickT = scanStart + profile.scanIntervalMs;
        const before = focusLabel(aac);
        aac = aacReducer(aac, { type: 'NEXT' }, ctx);
        rows.push({ t: tickT, seq: '', signal: 'SCAN_TICK', c: '', armed_before: arb.armedByRest, decision: 'NEXT', reason: '', focus_before: before, focus_after: focusLabel(aac), pending: Boolean(aac.pendingConfirm), speech_seq: aac.speechEventSeq, note: '自动扫描' });
        scanStart = tickT;
        lastKey = scanKey(aac);
      }
    };

    for (const step of TRACE) {
      advanceScan(step.t);
      const before = focusLabel(aac);
      const armedBefore = arb.armedByRest;
      if (step.kind === 'LINK') {
        arb = setArbiterConnection(arb, step.connected, profile);
        aac = aacReducer(aac, { type: 'SET_CONNECTION', connected: step.connected }, ctx);
        rows.push({ t: step.t, seq: '', signal: step.connected ? 'LINK_UP' : 'LINK_DOWN', c: '', armed_before: armedBefore, decision: step.connected ? 'CONNECTED' : 'PAUSED', reason: '', focus_before: before, focus_after: focusLabel(aac), pending: Boolean(aac.pendingConfirm), speech_seq: aac.speechEventSeq, armed_after: arb.armedByRest, note: step.note });
        if (step.connected) scanStart = step.t; // App timer effect restarts on reconnect
        lastKey = scanKey(aac);
        continue;
      }
      const ev = evaluateInputPacket(
        arb,
        { seq: step.seq, signal: step.signal, confidence: step.c, timestampMs: step.t, source: 'EMG_BLE' },
        profile
      );
      arb = ev.nextArbiter;
      if (ev.accepted && ev.command && ev.command !== 'IDLE') {
        aac = aacReducer(aac, ev.command === 'SELECT' ? { type: 'SELECT', timestampMs: step.t } : { type: ev.command } as never, ctx);
      }
      rows.push({ t: step.t, seq: step.seq ?? '', signal: step.signal, c: step.c ?? 'missing', armed_before: armedBefore, decision: ev.accepted ? `ACCEPT→${ev.command}` : 'REJECT', reason: ev.reason ?? '', focus_before: before, focus_after: focusLabel(aac), pending: Boolean(aac.pendingConfirm), speech_seq: aac.speechEventSeq, armed_after: arb.armedByRest, note: step.note });
      const k = scanKey(aac);
      if (k !== lastKey) { scanStart = step.t; lastKey = k; }
    }

    const out = process.env.MT001_OUT;
    if (out) writeFileSync(out, JSON.stringify({ label: 'SYNTHETIC — engine-level replay, not device or participant data', case_id: 'SYNTHETIC-MT-001', protocol_rev: '0.2.0', baseline: '10e104c4863eae47c15130e4c23bd06475071f7b', profile: profile.id, source: 'EMG_BLE (simulated packets)', rows }, null, 2));

    // Core acceptance assertions
    expect(aac.speechEventSeq).toBe(1);
    expect(aac.utteranceHistory.map((u) => u.phraseId)).toEqual(['l3-qt-no']);
  });
});
