import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import { OfflineStubLlmAdapter } from '../src/engine/llmAdapter';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4StubTemplate,
  UserProfile,
  WorkspaceMode,
} from '../src/engine/types';

function makeCtx(
  profileOverrides?: Partial<UserProfile>,
  workspaceMode: WorkspaceMode = 'COMMUNICATION'
): AacDataContext {
  const baseProfile = rawProfiles[1] as UserProfile;
  return {
    l1Categories: rawVocab.l1Categories as L1Category[],
    l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
    l3Phrases: rawVocab.l3Phrases as L3Phrase[],
    repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
    profile: { ...baseProfile, ...profileOverrides },
    workspaceMode,
    llmAdapter: new OfflineStubLlmAdapter(
      rawVocab.l4Extension.offlineStubTemplates as L4StubTemplate[]
    ),
  };
}

describe('v0.2.0 L1-L4 Hierarchical Conversation & Reliability Engine', () => {
  it('exposes 8 adult L1 categories and navigates L1 -> L2 -> L3 -> Follow-ups -> L4 Extended offline stub', () => {
    const ctx = makeCtx({ explicitConfirmation: true, uiLayout: 'CAROUSEL' });
    let state = createInitialAacState();

    expect(ctx.l1Categories).toHaveLength(8);
    const l1Targets = getVisibleScanTargets(state, ctx);
    expect(l1Targets.filter((t) => t.kind === 'L1_ITEM')).toHaveLength(8);

    // Step NEXT to Health & Body (index 1) and SELECT -> L2_SUBCATEGORIES
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx);
    expect(state.screen).toBe('L2_SUBCATEGORIES');
    expect(state.activeL1Id).toBe('l1-healthcare');

    // SELECT first L2 ("Symptoms") -> L3_EXPRESSIONS
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1300 }, ctx);
    expect(state.screen).toBe('L3_EXPRESSIONS');
    expect(state.activeL2Id).toBe('l2-hc-symptoms');

    // SELECT first L3 ("I have pain") -> opens confirmation modal, then confirm
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1600 }, ctx);
    expect(state.pendingConfirm?.phraseId).toBe('l3-hc-pain');
    expect(state.pendingConfirm?.modalFocusIndex).toBe(1);
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    state = aacReducer(state, { type: 'SELECT', timestampMs: 2000 }, ctx);
    expect(state.screen).toBe('FOLLOWUP_VIEW');
    expect(state.utteranceHistory).toHaveLength(1);

    // Find and activate L4_OPEN ("Extend (L4)") from FOLLOWUP_VIEW
    const fuTargets = getVisibleScanTargets(state, ctx);
    const l4OpenTarget = fuTargets.find((t) => t.kind === 'L4_OPEN');
    expect(l4OpenTarget).toBeDefined();

    state = aacReducer(
      state,
      { type: 'DIRECT_ACTIVATE_INDEX', index: l4OpenTarget!.index, timestampMs: 2400 },
      ctx
    );
    expect(state.screen).toBe('L4_EXTENDED');

    const l4Targets = getVisibleScanTargets(state, ctx);
    expect(l4Targets[0].kind).toBe('L4_CANDIDATE');
    expect(l4Targets[0].speech).toContain('pain or discomfort');
  });

  it('supports PREVIOUS/NEXT bidirectional navigation and 2x2 Grid pagination for variable sizes', () => {
    const gridCtx = makeCtx({ uiLayout: 'GRID_2X2', explicitConfirmation: false });
    let state = createInitialAacState();

    // L1 has 8 categories + Favourites + Settings = 10 items -> 4 pages in GRID_2X2
    let targets = getVisibleScanTargets(state, gridCtx);
    expect(targets[3].kind).toBe('PAGE_NEXT');
    expect(targets[3].label).toBe('More (1/4)');

    // Activate PAGE_NEXT -> page 2/4
    state = aacReducer(
      state,
      { type: 'DIRECT_ACTIVATE_INDEX', index: 3, timestampMs: 1000 },
      gridCtx
    );
    targets = getVisibleScanTargets(state, gridCtx);
    expect(targets[3].label).toBe('More (2/4)');

    // PREVIOUS from focusIndex 0 wraps cleanly to the last dock target
    state = aacReducer(state, { type: 'PREVIOUS' }, gridCtx);
    expect(state.focusIndex).toBe(targets.length - 1);
    expect(targets[state.focusIndex].kind).toBe('DOCK_REPAIR');
  });

  it('keeps Quick Talk, Back, Home, Undo, and Repair accessible in scan rings across inner screens', () => {
    const ctx = makeCtx({ controlMode: 'BINARY_SCAN' });
    let state = createInitialAacState();
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx);
    expect(state.screen).toBe('L2_SUBCATEGORIES');

    const kinds = getVisibleScanTargets(state, ctx).map((t) => t.kind);
    expect(kinds).toContain('DOCK_BACK');
    expect(kinds).toContain('DOCK_QUICK_TALK');
    expect(kinds).toContain('DOCK_UNDO');
    expect(kinds).toContain('DOCK_REPAIR');
    expect(kinds).toContain('DOCK_HOME');

    // Activate DOCK_QUICK_TALK from deep L2 screen -> jumps straight to Quick Talk L3 replies
    const qtDock = getVisibleScanTargets(state, ctx).find(
      (t) => t.kind === 'DOCK_QUICK_TALK'
    )!;
    state = aacReducer(
      state,
      { type: 'DIRECT_ACTIVATE_INDEX', index: qtDock.index, timestampMs: 1300 },
      ctx
    );
    expect(state.screen).toBe('L3_EXPRESSIONS');
    expect(state.activeL1Id).toBe('l1-quick-talk');
  });

  it('Reliability Fix #3: UNDO removes last utterance without advancing speechEventSeq (no unintended speech)', () => {
    const ctx = makeCtx({ explicitConfirmation: false });
    let state = createInitialAacState();

    // Jump to Quick Talk L3 and speak two phrases
    state = aacReducer(state, { type: 'JUMP_QUICK_TALK' }, ctx);
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx); // Phrase 1
    expect(state.speechEventSeq).toBe(1);

    state = aacReducer(state, { type: 'BACK' }, ctx);
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1500 }, ctx); // Phrase 2
    expect(state.speechEventSeq).toBe(2);
    expect(state.utteranceHistory).toHaveLength(2);

    // UNDO reverts history to Phrase 1, but speechEventSeq MUST remain 2 (silent undo)
    state = aacReducer(state, { type: 'UNDO' }, ctx);
    expect(state.utteranceHistory).toHaveLength(1);
    expect(state.lastSpoken?.id).toContain('l3-qt-yes');
    expect(state.speechEventSeq).toBe(2);
  });

  it('Reliability Fix #4: enforces explicit confirmation in Research/Engineering Bench mode and blocks modal bypass', () => {
    // Even if profile has explicitConfirmation: false, ENGINEERING_BENCH locks confirmation ON
    const benchCtx = makeCtx(
      { explicitConfirmation: false },
      'ENGINEERING_BENCH'
    );
    let state = createInitialAacState();
    state = aacReducer(state, { type: 'JUMP_QUICK_TALK' }, benchCtx);

    // Attempt direct selection -> MUST enter pendingConfirm instead of speaking immediately
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, benchCtx);
    expect(state.pendingConfirm).not.toBeNull();
    expect(state.utteranceHistory).toHaveLength(0);
    expect(state.speechEventSeq).toBe(0);

    // Attempt background card tap (DIRECT_ACTIVATE_INDEX) while modal is open -> blocked!
    const stateBeforeTap = state;
    state = aacReducer(
      state,
      { type: 'DIRECT_ACTIVATE_INDEX', index: 1, timestampMs: 1200 },
      benchCtx
    );
    expect(state).toEqual(stateBeforeTap);
    expect(state.utteranceHistory).toHaveLength(0);
  });
});
