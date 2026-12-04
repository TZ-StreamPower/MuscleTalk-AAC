import {
  AacState,
  FollowUpItem,
  PhraseItem,
  ScanTarget,
  ScenarioMeta,
  UserProfile,
  UtteranceEntry,
} from './types';

export interface AacDataContext {
  scenarios: ScenarioMeta[];
  phrases: PhraseItem[];
  repairPhrases: FollowUpItem[];
  profile: UserProfile;
}

export type AacAction =
  | { type: 'NEXT' }
  | { type: 'SELECT'; timestampMs: number }
  | { type: 'IDLE' }
  | { type: 'DIRECT_ACTIVATE_INDEX'; index: number; timestampMs: number }
  | { type: 'CONFIRM_MODAL_DIRECT'; confirm: boolean; timestampMs: number }
  | { type: 'BACK' }
  | { type: 'UNDO' }
  | { type: 'OPEN_REPAIR' }
  | { type: 'GO_HOME' }
  | { type: 'SET_CONNECTION'; connected: boolean };

export function createInitialAacState(): AacState {
  return {
    screen: 'HOME_HUB',
    returnScreen: 'HOME_HUB',
    activeScenarioId: 'quick-talk',
    pageIndex: 0,
    focusIndex: 0,
    activePhrase: null,
    pendingConfirm: null,
    pausedDisconnected: false,
    statusBanner: 'Ready — OPEN: Next · CLOSE: Select',
    utteranceHistory: [],
    lastSpoken: null,
  };
}

/**
 * Computes the ordered, deterministic list of interactive scan targets
 * visible on the current CoreS3 320x240 screen (cards first, then bottom dock).
 */
export function getVisibleScanTargets(
  state: AacState,
  ctx: AacDataContext
): ScanTarget[] {
  const targets: ScanTarget[] = [];

  if (state.screen === 'HOME_HUB') {
    ctx.scenarios.forEach((sc) => {
      targets.push({
        index: targets.length,
        kind: 'SCENARIO',
        id: sc.id,
        label: sc.shortLabel,
        sublabel: sc.subtitle,
        icon: sc.icon,
        accent: sc.accent,
      });
    });
    const favCount = ctx.phrases.filter((p) => p.favourite).length;
    targets.push({
      index: targets.length,
      kind: 'FAVOURITES_HUB',
      id: 'favourites',
      label: 'Favourites',
      sublabel: `${favCount} starred`,
      icon: 'star',
      accent: 'terracotta',
    });
    targets.push({
      index: targets.length,
      kind: 'DOCK_UNDO',
      id: 'dock-undo',
      label: 'Undo',
      icon: 'undo',
    });
    targets.push({
      index: targets.length,
      kind: 'DOCK_REPAIR',
      id: 'dock-repair',
      label: 'Repair',
      icon: 'question',
      accent: 'terracotta',
    });
    return targets;
  }

  if (state.screen === 'CATEGORY_GRID' || state.screen === 'FAVOURITES_GRID') {
    const list =
      state.screen === 'FAVOURITES_GRID'
        ? ctx.phrases.filter((p) => p.favourite)
        : ctx.phrases.filter((p) => p.scenarioId === state.activeScenarioId);

    const scenarioAccent =
      state.screen === 'FAVOURITES_GRID'
        ? 'terracotta'
        : ctx.scenarios.find((s) => s.id === state.activeScenarioId)?.accent ?? 'stone';

    if (list.length <= 4) {
      list.forEach((p) => {
        targets.push({
          index: targets.length,
          kind: 'PHRASE',
          id: p.id,
          label: p.label,
          speech: p.speech,
          icon: p.icon,
          accent: scenarioAccent,
          phraseRef: p,
        });
      });
    } else {
      const pageSize = 3;
      const totalPages = Math.ceil(list.length / pageSize);
      const safePage = state.pageIndex % totalPages;
      const slice = list.slice(safePage * pageSize, safePage * pageSize + pageSize);
      slice.forEach((p) => {
        targets.push({
          index: targets.length,
          kind: 'PHRASE',
          id: p.id,
          label: p.label,
          speech: p.speech,
          icon: p.icon,
          accent: scenarioAccent,
          phraseRef: p,
        });
      });
      targets.push({
        index: targets.length,
        kind: 'PAGE_NEXT',
        id: 'page-next',
        label: `More (${safePage + 1}/${totalPages})`,
        sublabel: 'Next choices',
        icon: 'more',
        accent: 'stone',
      });
    }
  } else if (state.screen === 'FOLLOWUP_GRID' && state.activePhrase) {
    const scenarioAccent =
      ctx.scenarios.find((s) => s.id === state.activePhrase?.scenarioId)?.accent ?? 'sage';
    state.activePhrase.followUps.slice(0, 3).forEach((fu) => {
      targets.push({
        index: targets.length,
        kind: 'FOLLOWUP',
        id: fu.id,
        label: fu.label,
        speech: fu.speech,
        icon: fu.icon,
        accent: scenarioAccent,
      });
    });
    targets.push({
      index: targets.length,
      kind: 'DOCK_BACK',
      id: 'followup-same-topic',
      label: 'Same topic',
      sublabel: 'Back to board',
      icon: 'back',
      accent: 'stone',
    });
  } else if (state.screen === 'REPAIR_GRID') {
    ctx.repairPhrases.slice(0, 4).forEach((rp) => {
      targets.push({
        index: targets.length,
        kind: 'REPAIR_ITEM',
        id: rp.id,
        label: rp.label,
        speech: rp.speech,
        icon: rp.icon,
        accent: 'terracotta',
      });
    });
  }

  // Persistent 4-slot bottom dock on non-home boards
  targets.push({
    index: targets.length,
    kind: 'DOCK_BACK',
    id: 'dock-back',
    label: 'Back',
    icon: 'back',
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_UNDO',
    id: 'dock-undo',
    label: 'Undo',
    icon: 'undo',
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_REPAIR',
    id: 'dock-repair',
    label: 'Repair',
    icon: 'question',
    accent: 'terracotta',
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_HOME',
    id: 'dock-home',
    label: 'Home',
    icon: 'home',
  });

  return targets;
}

function commitUtterance(
  state: AacState,
  payload: {
    phraseId: string;
    label: string;
    speech: string;
    sourcePhrase?: PhraseItem;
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
    isRepair: payload.isRepair,
  };

  const nextHistory = [...state.utteranceHistory, entry].slice(-20);

  // If primary phrase has contextual follow-ups, transition into FOLLOWUP_GRID
  if (payload.sourcePhrase && payload.sourcePhrase.followUps.length > 0) {
    return {
      ...state,
      screen: 'FOLLOWUP_GRID',
      activePhrase: payload.sourcePhrase,
      focusIndex: 0,
      pendingConfirm: null,
      utteranceHistory: nextHistory,
      lastSpoken: entry,
      statusBanner: `Spoke: "${payload.label}" — Follow-ups ready`,
    };
  }

  // Repair phrases return to prior screen or stay focused cleanly
  if (payload.isRepair) {
    return {
      ...state,
      screen: state.returnScreen,
      focusIndex: 0,
      pendingConfirm: null,
      utteranceHistory: nextHistory,
      lastSpoken: entry,
      statusBanner: `Repair spoken: "${payload.label}"`,
    };
  }

  return {
    ...state,
    focusIndex: 0,
    pendingConfirm: null,
    utteranceHistory: nextHistory,
    lastSpoken: entry,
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
  if (state.screen === 'REPAIR_GRID') {
    return {
      ...state,
      screen: state.returnScreen,
      focusIndex: 0,
      statusBanner: 'Returned from Repair',
    };
  }
  if (state.screen === 'FOLLOWUP_GRID') {
    return {
      ...state,
      screen: 'CATEGORY_GRID',
      focusIndex: 0,
      statusBanner: 'Back to category choices',
    };
  }
  return {
    ...state,
    screen: 'HOME_HUB',
    pageIndex: 0,
    focusIndex: 0,
    statusBanner: 'Home scenarios',
  };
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
  return {
    ...state,
    utteranceHistory: remaining,
    lastSpoken: remaining.length > 0 ? remaining[remaining.length - 1] : null,
    screen: state.screen === 'FOLLOWUP_GRID' ? 'CATEGORY_GRID' : state.screen,
    focusIndex: 0,
    statusBanner: `Undid: "${removed.label}"`,
  };
}

function activateTarget(
  state: AacState,
  target: ScanTarget,
  ctx: AacDataContext,
  timestampMs: number
): AacState {
  switch (target.kind) {
    case 'SCENARIO':
      return {
        ...state,
        screen: 'CATEGORY_GRID',
        activeScenarioId: target.id,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: `${target.label} — Select a phrase`,
      };

    case 'FAVOURITES_HUB':
      return {
        ...state,
        screen: 'FAVOURITES_GRID',
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'Favourites — Starred phrases',
      };

    case 'PAGE_NEXT': {
      const list =
        state.screen === 'FAVOURITES_GRID'
          ? ctx.phrases.filter((p) => p.favourite)
          : ctx.phrases.filter((p) => p.scenarioId === state.activeScenarioId);
      const totalPages = Math.max(1, Math.ceil(list.length / 3));
      const nextPage = (state.pageIndex + 1) % totalPages;
      return {
        ...state,
        pageIndex: nextPage,
        focusIndex: 0,
        statusBanner: `Page ${nextPage + 1} of ${totalPages}`,
      };
    }

    case 'PHRASE':
    case 'FOLLOWUP':
    case 'REPAIR_ITEM': {
      const speech = target.speech ?? target.label;
      const isRepair = target.kind === 'REPAIR_ITEM';
      if (ctx.profile.explicitConfirmation) {
        return {
          ...state,
          pendingConfirm: {
            phraseId: target.id,
            label: target.label,
            speech,
            icon: target.icon,
            sourcePhrase: target.phraseRef,
            isRepair,
            modalFocusIndex: 0,
          },
          statusBanner: 'Confirm phrase? CLOSE: Speak · OPEN: Switch',
        };
      }
      return commitUtterance(
        state,
        {
          phraseId: target.id,
          label: target.label,
          speech,
          sourcePhrase: target.phraseRef,
          isRepair,
        },
        timestampMs
      );
    }

    case 'DOCK_BACK':
      return performBack(state);

    case 'DOCK_UNDO':
      return performUndo(state);

    case 'DOCK_REPAIR':
      return {
        ...state,
        returnScreen: state.screen === 'REPAIR_GRID' ? state.returnScreen : state.screen,
        screen: 'REPAIR_GRID',
        focusIndex: 0,
        pendingConfirm: null,
        statusBanner: 'Conversation Repair — Select clarify phrase',
      };

    case 'DOCK_HOME':
      return {
        ...state,
        screen: 'HOME_HUB',
        pageIndex: 0,
        focusIndex: 0,
        pendingConfirm: null,
        statusBanner: 'Home scenarios',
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
        ? 'Input connected — Resumed at current choice'
        : 'Input disconnected — Scanning paused safely',
    };
  }

  // Disconnection freezes EMG/Scan state, while still permitting explicit local recovery if needed
  if (state.pausedDisconnected && action.type === 'NEXT') {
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

  if (action.type === 'OPEN_REPAIR') {
    return {
      ...state,
      returnScreen: state.screen === 'REPAIR_GRID' ? state.returnScreen : state.screen,
      screen: 'REPAIR_GRID',
      focusIndex: 0,
      pendingConfirm: null,
      statusBanner: 'Conversation Repair',
    };
  }

  if (action.type === 'GO_HOME') {
    return {
      ...state,
      screen: 'HOME_HUB',
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      statusBanner: 'Home scenarios',
    };
  }

  if (action.type === 'CONFIRM_MODAL_DIRECT' && state.pendingConfirm) {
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
        sourcePhrase: state.pendingConfirm.sourcePhrase,
        isRepair: state.pendingConfirm.isRepair,
      },
      action.timestampMs
    );
  }

  // Handle Confirmation Modal deterministically via NEXT / SELECT
  if (state.pendingConfirm) {
    if (action.type === 'NEXT') {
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
          sourcePhrase: state.pendingConfirm.sourcePhrase,
          isRepair: state.pendingConfirm.isRepair,
        },
        action.timestampMs
      );
    }
  }

  const targets = getVisibleScanTargets(state, ctx);
  if (targets.length === 0) {
    return state;
  }

  const safeFocus = state.focusIndex % targets.length;

  if (action.type === 'NEXT') {
    const nextIdx = (safeFocus + 1) % targets.length;
    return {
      ...state,
      focusIndex: nextIdx,
      statusBanner: `Focus: ${targets[nextIdx].label}`,
    };
  }

  if (action.type === 'SELECT') {
    return activateTarget(state, targets[safeFocus], ctx, action.timestampMs);
  }

  if (action.type === 'DIRECT_ACTIVATE_INDEX') {
    const target = targets[action.index];
    if (!target) return state;
    return activateTarget(
      { ...state, focusIndex: action.index },
      target,
      ctx,
      action.timestampMs
    );
  }

  return state;
}
