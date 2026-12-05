import { LlmExpansionAdapter } from './llmAdapter';
import {
  AacState,
  AccentKey,
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  ScanTarget,
  UserProfile,
  UtteranceEntry,
  WorkspaceMode,
} from './types';

export interface AacDataContext {
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  l3Phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
  profile: UserProfile;
  workspaceMode?: WorkspaceMode;
  llmAdapter?: LlmExpansionAdapter;
}

export type AacAction =
  | { type: 'NEXT' }
  | { type: 'PREVIOUS' }
  | { type: 'SELECT'; timestampMs: number }
  | { type: 'IDLE' }
  | { type: 'DIRECT_ACTIVATE_INDEX'; index: number; timestampMs: number }
  | { type: 'CONFIRM_MODAL_DIRECT'; confirm: boolean; timestampMs: number }
  | { type: 'BACK' }
  | { type: 'UNDO' }
  | { type: 'JUMP_QUICK_TALK' }
  | { type: 'OPEN_REPAIR' }
  | { type: 'GO_HOME' }
  | { type: 'SET_CONNECTION'; connected: boolean };

export function requiresExplicitConfirmation(ctx: AacDataContext): boolean {
  // Reliability Fix #4: Research / Engineering Bench mode strictly enforces confirmation
  return Boolean(
    ctx.profile.explicitConfirmation || ctx.workspaceMode === 'ENGINEERING_BENCH'
  );
}

export function createInitialAacState(): AacState {
  return {
    screen: 'L1_CATEGORIES',
    returnScreen: 'L1_CATEGORIES',
    activeL1Id: 'l1-quick-talk',
    activeL2Id: 'l2-qt-responses',
    pageIndex: 0,
    focusIndex: 0,
    activePhrase: null,
    pendingConfirm: null,
    pausedDisconnected: false,
    statusBanner: 'L1 Categories — Select a topic',
    utteranceHistory: [],
    lastSpoken: null,
    speechEventSeq: 0,
  };
}

function getL1Accent(ctx: AacDataContext, l1Id: string): AccentKey {
  return ctx.l1Categories.find((c) => c.id === l1Id)?.accent ?? 'stone';
}

function paginateIfGrid<T>(
  items: T[],
  state: AacState,
  ctx: AacDataContext,
  mapItem: (item: T, idxInSlice: number) => Omit<ScanTarget, 'index'>
): ScanTarget[] {
  const targets: ScanTarget[] = [];
  const useGridPaging = ctx.profile.uiLayout === 'GRID_2X2' && items.length > 4;

  if (!useGridPaging) {
    items.forEach((item, idx) => {
      targets.push({
        ...mapItem(item, idx),
        index: targets.length,
      });
    });
    return targets;
  }

  const pageSize = 3;
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = ((state.pageIndex % totalPages) + totalPages) % totalPages;
  const slice = items.slice(safePage * pageSize, safePage * pageSize + pageSize);

  slice.forEach((item, idx) => {
    targets.push({
      ...mapItem(item, idx),
      index: targets.length,
    });
  });

  targets.push({
    index: targets.length,
    kind: 'PAGE_NEXT',
    id: 'page-next',
    label: `More (${safePage + 1}/${totalPages})`,
    sublabel: 'Next page',
    icon: 'more',
    accent: 'stone',
  });

  return targets;
}

/**
 * Builds the ordered, deterministic ring of scan targets for the active screen & layout.
 * Guarantees Quick Talk, Back, Undo, Repair, and Home remain reachable in all modes.
 */
export function getVisibleScanTargets(
  state: AacState,
  ctx: AacDataContext
): ScanTarget[] {
  if (state.screen === 'L1_CATEGORIES') {
    type L1OrFav =
      | { isFav: false; cat: L1Category }
      | { isFav: true; favCount: number };

    const combined: L1OrFav[] = ctx.l1Categories.map((cat) => ({
      isFav: false,
      cat,
    }));
    combined.push({
      isFav: true,
      favCount: ctx.l3Phrases.filter((p) => p.favourite).length,
    });

    const targets = paginateIfGrid(combined, state, ctx, (entry) => {
      if (entry.isFav) {
        return {
          kind: 'FAVOURITES_HUB',
          id: 'favourites',
          label: 'Favourites',
          sublabel: `${entry.favCount} starred phrases`,
          levelTag: 'FAV',
          icon: 'star',
          accent: 'terracotta',
        };
      }
      return {
        kind: 'L1_ITEM',
        id: entry.cat.id,
        label: entry.cat.shortLabel,
        sublabel: entry.cat.subtitle,
        levelTag: 'L1',
        icon: entry.cat.icon,
        accent: entry.cat.accent,
      };
    });

    targets.push({
      index: targets.length,
      kind: 'DOCK_QUICK_TALK',
      id: 'dock-quick',
      label: 'Quick',
      icon: 'speech',
      accent: 'terracotta',
      isDock: true,
    });
    targets.push({
      index: targets.length,
      kind: 'DOCK_UNDO',
      id: 'dock-undo',
      label: 'Undo',
      icon: 'undo',
      isDock: true,
    });
    targets.push({
      index: targets.length,
      kind: 'DOCK_REPAIR',
      id: 'dock-repair',
      label: 'Repair',
      icon: 'question',
      accent: 'terracotta',
      isDock: true,
    });
    return targets;
  }

  let targets: ScanTarget[] = [];

  if (state.screen === 'L2_SUBCATEGORIES') {
    const subs = ctx.l2Subcategories.filter((s) => s.l1Id === state.activeL1Id);
    const accent = getL1Accent(ctx, state.activeL1Id);
    targets = paginateIfGrid(subs, state, ctx, (sub) => ({
      kind: 'L2_ITEM',
      id: sub.id,
      label: sub.shortLabel,
      sublabel: sub.subtitle ?? sub.label,
      levelTag: 'L2',
      icon: sub.icon,
      accent,
    }));
  } else if (state.screen === 'L3_EXPRESSIONS' || state.screen === 'FAVOURITES_VIEW') {
    const list =
      state.screen === 'FAVOURITES_VIEW'
        ? ctx.l3Phrases.filter((p) => p.favourite)
        : ctx.l3Phrases.filter((p) => p.l2Id === state.activeL2Id);

    const fallbackSeed = list[0] ?? null;
    const seedForL4 =
      state.activePhrase && list.some((p) => p.id === state.activePhrase?.id)
        ? state.activePhrase
        : fallbackSeed;

    type L3OrExtend =
      | { kind: 'PHRASE'; phrase: L3Phrase }
      | { kind: 'EXTEND'; seed: L3Phrase };

    const entries: L3OrExtend[] = list.map((phrase) => ({ kind: 'PHRASE', phrase }));
    if (seedForL4 && seedForL4.l4Extendable) {
      entries.push({ kind: 'EXTEND', seed: seedForL4 });
    }

    targets = paginateIfGrid(entries, state, ctx, (entry) => {
      if (entry.kind === 'EXTEND') {
        return {
          kind: 'L4_OPEN',
          id: `l4-open-${entry.seed.id}`,
          label: 'Extend (L4)',
          sublabel: `Nuance "${entry.seed.label}"`,
          levelTag: 'L4',
          icon: 'spark',
          accent: 'mutedBlue',
          phraseRef: entry.seed,
        };
      }
      const p = entry.phrase;
      return {
        kind: 'L3_ITEM',
        id: p.id,
        label: p.label,
        sublabel: p.speech,
        speech: p.speech,
        levelTag: 'L3',
        icon: p.icon,
        accent: state.screen === 'FAVOURITES_VIEW' ? 'terracotta' : getL1Accent(ctx, p.l1Id),
        phraseRef: p,
      };
    });
  } else if (state.screen === 'L4_EXTENDED' && state.activePhrase) {
    const seed = state.activePhrase;
    const candidates = ctx.llmAdapter
      ? ctx.llmAdapter.expandSeed({
          seedPhrase: seed,
          recentUtterances: state.utteranceHistory.slice(-3).map((u) => u.speech),
        })
      : [
          {
            id: `${seed.id}-l4-polite`,
            label: 'Softer / Polite',
            speech: `When you have a moment, ${seed.speech.charAt(0).toLowerCase()}${seed.speech.slice(1)}`,
            icon: 'heart' as const,
            sourceAdapterId: 'builtin-stub',
            isOfflineStub: true,
          },
          {
            id: `${seed.id}-l4-now`,
            label: 'Prompt / Now',
            speech: `This is important right now — ${seed.speech.charAt(0).toLowerCase()}${seed.speech.slice(1)}`,
            icon: 'alert' as const,
            sourceAdapterId: 'builtin-stub',
            isOfflineStub: true,
          },
          {
            id: `${seed.id}-l4-discuss`,
            label: 'Invite Discussion',
            speech: `${seed.speech} Could we talk about this together?`,
            icon: 'speech' as const,
            sourceAdapterId: 'builtin-stub',
            isOfflineStub: true,
          },
        ];

    targets = paginateIfGrid(candidates, state, ctx, (cand) => ({
      kind: 'L4_CANDIDATE',
      id: cand.id,
      label: cand.label,
      sublabel: cand.speech,
      speech: cand.speech,
      levelTag: 'L4',
      icon: cand.icon,
      accent: 'mutedBlue',
    }));
  } else if (state.screen === 'FOLLOWUP_VIEW' && state.activePhrase) {
    const seed = state.activePhrase;
    const accent = getL1Accent(ctx, seed.l1Id);

    type FollowEntry =
      | { kind: 'FU'; fu: FollowUpItem }
      | { kind: 'L4'; seed: L3Phrase }
      | { kind: 'SAME' };

    const entries: FollowEntry[] = seed.followUps.map((fu) => ({ kind: 'FU', fu }));
    if (seed.l4Extendable) {
      entries.push({ kind: 'L4', seed });
    }
    entries.push({ kind: 'SAME' });

    targets = paginateIfGrid(entries, state, ctx, (entry) => {
      if (entry.kind === 'FU') {
        return {
          kind: 'FOLLOWUP_ITEM',
          id: entry.fu.id,
          label: entry.fu.label,
          sublabel: entry.fu.speech,
          speech: entry.fu.speech,
          levelTag: 'L3',
          icon: entry.fu.icon,
          accent,
        };
      }
      if (entry.kind === 'L4') {
        return {
          kind: 'L4_OPEN',
          id: `l4-fu-${entry.seed.id}`,
          label: 'Extend (L4)',
          sublabel: 'Offline L4 variations',
          levelTag: 'L4',
          icon: 'spark',
          accent: 'mutedBlue',
          phraseRef: entry.seed,
        };
      }
      return {
        kind: 'DOCK_BACK',
        id: 'followup-same-topic',
        label: 'Same topic',
        sublabel: 'Return to expressions',
        icon: 'back',
        accent: 'stone',
      };
    });
  } else if (state.screen === 'REPAIR_VIEW') {
    targets = paginateIfGrid(ctx.repairPhrases, state, ctx, (rp) => ({
      kind: 'REPAIR_ITEM',
      id: rp.id,
      label: rp.label,
      sublabel: rp.speech,
      speech: rp.speech,
      levelTag: 'REP',
      icon: rp.icon,
      accent: 'terracotta',
    }));
  }

  // Persistent 5-slot bottom dock ensuring Back, Quick Talk, Undo, Repair & Home in all modes
  targets.push({
    index: targets.length,
    kind: 'DOCK_BACK',
    id: 'dock-back',
    label: 'Back',
    icon: 'back',
    isDock: true,
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_QUICK_TALK',
    id: 'dock-quick',
    label: 'Quick',
    icon: 'speech',
    accent: 'terracotta',
    isDock: true,
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_UNDO',
    id: 'dock-undo',
    label: 'Undo',
    icon: 'undo',
    isDock: true,
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_REPAIR',
    id: 'dock-repair',
    label: 'Repair',
    icon: 'question',
    accent: 'terracotta',
    isDock: true,
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_HOME',
    id: 'dock-home',
    label: 'Home',
    icon: 'home',
    isDock: true,
  });

  return targets;
}

function syncActivePhraseOnFocus(
  state: AacState,
  targets: ScanTarget[],
  nextFocusIndex: number
): L3Phrase | null {
  const focused = targets[nextFocusIndex];
  if (focused && focused.kind === 'L3_ITEM' && focused.phraseRef) {
    return focused.phraseRef;
  }
  return state.activePhrase;
}

function commitUtterance(
  state: AacState,
  payload: {
    phraseId: string;
    label: string;
    speech: string;
    level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
    sourcePhrase?: L3Phrase;
    isRepair?: boolean;
  },
  timestampMs: number
): AacState {
  const entry: UtteranceEntry = {
    id: `${payload.phraseId}-${timestampMs}`,
    phraseId: payload.phraseId,
    label: payload.label,
    speech: payload.speech,
    timestampMs,
    level: payload.level,
    isRepair: payload.isRepair,
  };

  const nextHistory = [...state.utteranceHistory, entry].slice(-25);
  const nextSpeechSeq = state.speechEventSeq + 1;

  if (
    payload.level === 'L3' &&
    payload.sourcePhrase &&
    (payload.sourcePhrase.followUps.length > 0 || payload.sourcePhrase.l4Extendable)
  ) {
    return {
      ...state,
      screen: 'FOLLOWUP_VIEW',
      activePhrase: payload.sourcePhrase,
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      utteranceHistory: nextHistory,
      lastSpoken: entry,
      speechEventSeq: nextSpeechSeq,
      statusBanner: `Spoke: "${payload.label}"`,
    };
  }

  if (payload.isRepair) {
    return {
      ...state,
      screen: state.returnScreen,
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      utteranceHistory: nextHistory,
      lastSpoken: entry,
      speechEventSeq: nextSpeechSeq,
      statusBanner: `Repair spoken: "${payload.label}"`,
    };
  }

  if (payload.level === 'L4') {
    return {
      ...state,
      screen: 'L3_EXPRESSIONS',
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      utteranceHistory: nextHistory,
      lastSpoken: entry,
      speechEventSeq: nextSpeechSeq,
      statusBanner: `Spoke L4: "${payload.label}"`,
    };
  }

  return {
    ...state,
    focusIndex: 0,
    pendingConfirm: null,
    utteranceHistory: nextHistory,
    lastSpoken: entry,
    speechEventSeq: nextSpeechSeq,
    statusBanner: `Spoke: "${payload.label}"`,
  };
}

function performBack(state: AacState): AacState {
  if (state.pendingConfirm) {
    return {
      ...state,
      pendingConfirm: null,
      statusBanner: 'Selection cancelled',
    };
  }
  switch (state.screen) {
    case 'REPAIR_VIEW':
      return {
        ...state,
        screen: state.returnScreen,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'Returned from Repair',
      };
    case 'L4_EXTENDED':
    case 'FOLLOWUP_VIEW':
      return {
        ...state,
        screen: 'L3_EXPRESSIONS',
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'L3 Expressions',
      };
    case 'L3_EXPRESSIONS':
      return {
        ...state,
        screen: 'L2_SUBCATEGORIES',
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'L2 Subcategories',
      };
    case 'L2_SUBCATEGORIES':
    case 'FAVOURITES_VIEW':
    case 'L1_CATEGORIES':
    default:
      return {
        ...state,
        screen: 'L1_CATEGORIES',
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'L1 Categories',
      };
  }
}

function performUndo(state: AacState): AacState {
  if (state.pendingConfirm) {
    return {
      ...state,
      pendingConfirm: null,
      statusBanner: 'Cancelled pending phrase',
    };
  }
  if (state.utteranceHistory.length === 0) {
    return {
      ...state,
      statusBanner: 'Nothing to undo',
    };
  }
  const removed = state.utteranceHistory[state.utteranceHistory.length - 1];
  const remaining = state.utteranceHistory.slice(0, -1);
  // Reliability Fix #3: speechEventSeq is intentionally NOT incremented on UNDO
  return {
    ...state,
    utteranceHistory: remaining,
    lastSpoken: remaining.length > 0 ? remaining[remaining.length - 1] : null,
    screen: state.screen === 'FOLLOWUP_VIEW' ? 'L3_EXPRESSIONS' : state.screen,
    pageIndex: 0,
    focusIndex: 0,
    statusBanner: `Undid: "${removed.label}"`,
  };
}

function jumpQuickTalk(state: AacState, ctx: AacDataContext): AacState {
  const qtSub =
    ctx.l2Subcategories.find((s) => s.l1Id === 'l1-quick-talk') ??
    ctx.l2Subcategories[0];
  const firstQtPhrase =
    ctx.l3Phrases.find((p) => p.l2Id === qtSub?.id) ?? null;

  return {
    ...state,
    pendingConfirm: null,
    activeL1Id: 'l1-quick-talk',
    activeL2Id: qtSub ? qtSub.id : 'l2-qt-responses',
    activePhrase: firstQtPhrase,
    screen: 'L3_EXPRESSIONS',
    pageIndex: 0,
    focusIndex: 0,
    statusBanner: 'Quick Talk — Immediate replies',
  };
}

function countPageableItems(state: AacState, ctx: AacDataContext): number {
  if (state.screen === 'L1_CATEGORIES') return ctx.l1Categories.length + 1;
  if (state.screen === 'L2_SUBCATEGORIES') {
    return ctx.l2Subcategories.filter((s) => s.l1Id === state.activeL1Id).length;
  }
  if (state.screen === 'FAVOURITES_VIEW') {
    const favs = ctx.l3Phrases.filter((p) => p.favourite);
    return favs.length + (favs[0]?.l4Extendable ? 1 : 0);
  }
  if (state.screen === 'L3_EXPRESSIONS') {
    const list = ctx.l3Phrases.filter((p) => p.l2Id === state.activeL2Id);
    const seed = state.activePhrase ?? list[0];
    return list.length + (seed?.l4Extendable ? 1 : 0);
  }
  if (state.screen === 'REPAIR_VIEW') return ctx.repairPhrases.length;
  return 4;
}

function activateTarget(
  state: AacState,
  target: ScanTarget,
  ctx: AacDataContext,
  timestampMs: number
): AacState {
  switch (target.kind) {
    case 'L1_ITEM': {
      const firstSub = ctx.l2Subcategories.find((s) => s.l1Id === target.id);
      return {
        ...state,
        screen: 'L2_SUBCATEGORIES',
        activeL1Id: target.id,
        activeL2Id: firstSub ? firstSub.id : state.activeL2Id,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: `${target.label} — Choose L2 topic`,
      };
    }

    case 'L2_ITEM': {
      const firstPhrase = ctx.l3Phrases.find((p) => p.l2Id === target.id) ?? null;
      return {
        ...state,
        screen: 'L3_EXPRESSIONS',
        activeL2Id: target.id,
        activePhrase: firstPhrase,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: `${target.label} — Choose L3 phrase`,
      };
    }

    case 'FAVOURITES_HUB': {
      const firstFav = ctx.l3Phrases.find((p) => p.favourite) ?? null;
      return {
        ...state,
        screen: 'FAVOURITES_VIEW',
        activePhrase: firstFav,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'Favourites — Starred expressions',
      };
    }

    case 'L4_OPEN': {
      const seed = target.phraseRef ?? state.activePhrase;
      if (!seed) return state;
      return {
        ...state,
        screen: 'L4_EXTENDED',
        activePhrase: seed,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: `L4 Extended (Offline Stub) · ${seed.label}`,
      };
    }

    case 'PAGE_NEXT': {
      const itemCount = countPageableItems(state, ctx);
      const totalPages = Math.max(1, Math.ceil(itemCount / 3));
      const nextPage = (state.pageIndex + 1) % totalPages;
      return {
        ...state,
        pageIndex: nextPage,
        focusIndex: 0,
        statusBanner: `Page ${nextPage + 1} of ${totalPages}`,
      };
    }

    case 'L3_ITEM':
    case 'L4_CANDIDATE':
    case 'FOLLOWUP_ITEM':
    case 'REPAIR_ITEM': {
      const speech = target.speech ?? target.label;
      const isRepair = target.kind === 'REPAIR_ITEM';
      const level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR' =
        target.kind === 'L3_ITEM'
          ? 'L3'
          : target.kind === 'L4_CANDIDATE'
            ? 'L4'
            : target.kind === 'FOLLOWUP_ITEM'
              ? 'FOLLOWUP'
              : 'REPAIR';

      if (requiresExplicitConfirmation(ctx)) {
        return {
          ...state,
          activePhrase: target.phraseRef ?? state.activePhrase,
          pendingConfirm: {
            phraseId: target.id,
            label: target.label,
            speech,
            icon: target.icon,
            level,
            sourcePhrase: target.phraseRef,
            isRepair,
            modalFocusIndex: 0,
          },
          statusBanner: 'Confirm output? SELECT: Speak · NEXT/PREV: Switch',
        };
      }

      return commitUtterance(
        state,
        {
          phraseId: target.id,
          label: target.label,
          speech,
          level,
          sourcePhrase: target.phraseRef,
          isRepair,
        },
        timestampMs
      );
    }

    case 'DOCK_BACK':
      return performBack(state);

    case 'DOCK_QUICK_TALK':
      return jumpQuickTalk(state, ctx);

    case 'DOCK_UNDO':
      return performUndo(state);

    case 'DOCK_REPAIR':
      return {
        ...state,
        returnScreen: state.screen === 'REPAIR_VIEW' ? state.returnScreen : state.screen,
        screen: 'REPAIR_VIEW',
        pageIndex: 0,
        focusIndex: 0,
        pendingConfirm: null,
        statusBanner: 'Conversation Repair',
      };

    case 'DOCK_HOME':
      return {
        ...state,
        screen: 'L1_CATEGORIES',
        pageIndex: 0,
        focusIndex: 0,
        pendingConfirm: null,
        statusBanner: 'L1 Categories',
      };
  }
}

export function aacReducer(
  state: AacState,
  action: AacAction,
  ctx: AacDataContext
): AacState {
  if (action.type === 'SET_CONNECTION') {
    return {
      ...state,
      pausedDisconnected: !action.connected,
      statusBanner: action.connected
        ? 'Connection restored — Resumed safely'
        : 'Input disconnected — Scanning paused',
    };
  }

  // Freeze sensor-driven navigation & selection when disconnected
  if (
    state.pausedDisconnected &&
    (action.type === 'NEXT' || action.type === 'PREVIOUS' || action.type === 'SELECT')
  ) {
    return state;
  }

  if (action.type === 'IDLE') {
    return state;
  }

  if (action.type === 'BACK') {
    return performBack(state);
  }

  if (action.type === 'UNDO') {
    return performUndo(state);
  }

  if (action.type === 'JUMP_QUICK_TALK') {
    return jumpQuickTalk(state, ctx);
  }

  if (action.type === 'OPEN_REPAIR') {
    return {
      ...state,
      returnScreen: state.screen === 'REPAIR_VIEW' ? state.returnScreen : state.screen,
      screen: 'REPAIR_VIEW',
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      statusBanner: 'Conversation Repair',
    };
  }

  if (action.type === 'GO_HOME') {
    return {
      ...state,
      screen: 'L1_CATEGORIES',
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      statusBanner: 'L1 Categories',
    };
  }

  // Strict Confirmation Modal Gate: NEVER fall through to background targets
  if (state.pendingConfirm) {
    if (action.type === 'CONFIRM_MODAL_DIRECT') {
      if (!action.confirm) {
        return {
          ...state,
          pendingConfirm: null,
          statusBanner: 'Selection cancelled',
        };
      }
      return commitUtterance(
        state,
        {
          phraseId: state.pendingConfirm.phraseId,
          label: state.pendingConfirm.label,
          speech: state.pendingConfirm.speech,
          level: state.pendingConfirm.level,
          sourcePhrase: state.pendingConfirm.sourcePhrase,
          isRepair: state.pendingConfirm.isRepair,
        },
        action.timestampMs
      );
    }

    if (action.type === 'NEXT' || action.type === 'PREVIOUS') {
      const nextModalIdx: 0 | 1 = state.pendingConfirm.modalFocusIndex === 0 ? 1 : 0;
      return {
        ...state,
        pendingConfirm: {
          ...state.pendingConfirm,
          modalFocusIndex: nextModalIdx,
        },
        statusBanner:
          nextModalIdx === 0 ? 'Focus: Speak Now' : 'Focus: Cancel Selection',
      };
    }

    if (action.type === 'SELECT') {
      if (state.pendingConfirm.modalFocusIndex === 1) {
        return {
          ...state,
          pendingConfirm: null,
          statusBanner: 'Selection cancelled',
        };
      }
      return commitUtterance(
        state,
        {
          phraseId: state.pendingConfirm.phraseId,
          label: state.pendingConfirm.label,
          speech: state.pendingConfirm.speech,
          level: state.pendingConfirm.level,
          sourcePhrase: state.pendingConfirm.sourcePhrase,
          isRepair: state.pendingConfirm.isRepair,
        },
        action.timestampMs
      );
    }

    // Block DIRECT_ACTIVATE_INDEX or any other action from bypassing modal
    return state;
  }

  const targets = getVisibleScanTargets(state, ctx);
  if (targets.length === 0) {
    return state;
  }

  const len = targets.length;
  const safeFocus = ((state.focusIndex % len) + len) % len;

  if (action.type === 'NEXT') {
    const nextIdx = (safeFocus + 1) % len;
    return {
      ...state,
      focusIndex: nextIdx,
      activePhrase: syncActivePhraseOnFocus(state, targets, nextIdx),
      statusBanner: `Focus: ${targets[nextIdx].label}`,
    };
  }

  if (action.type === 'PREVIOUS') {
    const prevIdx = (safeFocus + len - 1) % len;
    return {
      ...state,
      focusIndex: prevIdx,
      activePhrase: syncActivePhraseOnFocus(state, targets, prevIdx),
      statusBanner: `Focus: ${targets[prevIdx].label}`,
    };
  }

  if (action.type === 'SELECT') {
    return activateTarget(state, targets[safeFocus], ctx, action.timestampMs);
  }

  if (action.type === 'DIRECT_ACTIVATE_INDEX') {
    if (action.index < 0 || action.index >= len) return state;
    const target = targets[action.index];
    return activateTarget(
      {
        ...state,
        focusIndex: action.index,
        activePhrase: syncActivePhraseOnFocus(state, targets, action.index),
      },
      target,
      ctx,
      action.timestampMs
    );
  }

  return state;
}
