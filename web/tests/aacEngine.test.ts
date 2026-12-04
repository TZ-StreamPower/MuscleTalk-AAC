import { describe, expect, it } from 'vitest';
import rawScenarios from '@shared/scenarios.json';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import {
  FollowUpItem,
  PhraseItem,
  ScenarioMeta,
  UserProfile,
} from '../src/engine/types';

function makeCtx(overrides?: Partial<UserProfile>): AacDataContext {
  const baseProfile = rawProfiles[0] as UserProfile;
  return {
    scenarios: rawScenarios as ScenarioMeta[],
    phrases: rawVocab.phrases as PhraseItem[],
    repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
    profile: { ...baseProfile, ...overrides },
  };
}

describe('Deterministic AAC Interaction Specification', () => {
  it('exposes all 5 core adult scenarios plus Favourites on HOME_HUB', () => {
    const ctx = makeCtx();
    const state = createInitialAacState();
    const targets = getVisibleScanTargets(state, ctx);
    const ids = targets.map((t) => t.id);

    expect(ids).toContain('quick-talk');
    expect(ids).toContain('daily-life');
    expect(ids).toContain('healthcare');
    expect(ids).toContain('social-life');
    expect(ids).toContain('my-world');
    expect(ids).toContain('favourites');
  });

  it('navigates via NEXT/SELECT, requires explicit confirmation, and surfaces contextual follow-ups', () => {
    const ctx = makeCtx({ explicitConfirmation: true });
    let state = createInitialAacState();

    // Advance focus from Quick Talk (0) -> Daily Life (1) -> Healthcare (2)
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    expect(state.focusIndex).toBe(2);

    // Select Healthcare
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx);
    expect(state.screen).toBe('CATEGORY_GRID');
    expect(state.activeScenarioId).toBe('healthcare');

    // Select first phrase ("I have pain") -> enters CONFIRM_SPEAK modal
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1500 }, ctx);
    expect(state.pendingConfirm).not.toBeNull();
    expect(state.pendingConfirm?.phraseId).toBe('hc-pain');
    expect(state.utteranceHistory).toHaveLength(0);

    // Confirm with second SELECT -> commits utterance and transitions to FOLLOWUP_GRID
    state = aacReducer(state, { type: 'SELECT', timestampMs: 2100 }, ctx);
    expect(state.pendingConfirm).toBeNull();
    expect(state.utteranceHistory).toHaveLength(1);
    expect(state.lastSpoken?.phraseId).toBe('hc-pain');
    expect(state.screen).toBe('FOLLOWUP_GRID');

    const followUpTargets = getVisibleScanTargets(state, ctx);
    expect(followUpTargets[0].kind).toBe('FOLLOWUP');
    expect(followUpTargets[0].id).toBe('hc-pain-arm');
  });

  it('allows cancelling explicit confirmation via OPEN (NEXT) -> CLOSE (SELECT)', () => {
    const ctx = makeCtx({ explicitConfirmation: true });
    let state = createInitialAacState();

    // Enter Quick Talk
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx);
    // Trigger phrase confirmation
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1500 }, ctx);
    expect(state.pendingConfirm?.modalFocusIndex).toBe(0);

    // OPEN moves focus to Cancel (index 1)
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    expect(state.pendingConfirm?.modalFocusIndex).toBe(1);

    // CLOSE activates Cancel without speaking
    state = aacReducer(state, { type: 'SELECT', timestampMs: 2000 }, ctx);
    expect(state.pendingConfirm).toBeNull();
    expect(state.utteranceHistory).toHaveLength(0);
    expect(state.screen).toBe('CATEGORY_GRID');
  });

  it('supports Undo, Back, and Conversation Repair returning to the active board', () => {
    const ctx = makeCtx({ explicitConfirmation: false });
    let state = createInitialAacState();

    // Enter Daily Life (index 1) and speak first phrase ("Drink / Water")
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx);
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1400 }, ctx);
    expect(state.utteranceHistory).toHaveLength(1);
    expect(state.screen).toBe('FOLLOWUP_GRID');

    // Open Conversation Repair from FOLLOWUP_GRID
    state = aacReducer(state, { type: 'OPEN_REPAIR' }, ctx);
    expect(state.screen).toBe('REPAIR_GRID');

    // Speak repair phrase ("Give me time") -> returns to FOLLOWUP_GRID
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1900 }, ctx);
    expect(state.utteranceHistory).toHaveLength(2);
    expect(state.lastSpoken?.isRepair).toBe(true);
    expect(state.screen).toBe('FOLLOWUP_GRID');

    // Undo reverts repair utterance
    state = aacReducer(state, { type: 'UNDO' }, ctx);
    expect(state.utteranceHistory).toHaveLength(1);
    expect(state.lastSpoken?.phraseId).toBe('dl-water');

    // Back returns to HOME_HUB
    state = aacReducer(state, { type: 'BACK' }, ctx);
    expect(state.screen).toBe('HOME_HUB');
  });

  it('freezes scan progression while disconnected and preserves exact focus index', () => {
    const ctx = makeCtx();
    let state = createInitialAacState();
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    expect(state.focusIndex).toBe(2);

    state = aacReducer(state, { type: 'SET_CONNECTION', connected: false }, ctx);
    expect(state.pausedDisconnected).toBe(true);

    // Scan ticks during disconnection must not move focus
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    expect(state.focusIndex).toBe(2);

    // Reconnect resumes at focusIndex 2
    state = aacReducer(state, { type: 'SET_CONNECTION', connected: true }, ctx);
    expect(state.pausedDisconnected).toBe(false);
    expect(state.focusIndex).toBe(2);
  });
});
