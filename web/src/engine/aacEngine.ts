import {
  ALL_KOKORO_VOICES,
  ALL_VOICE_INTENSITIES,
  ALL_VOICE_MOODS,
  applyExpressiveVoice,
  KOKORO_VOICE_LABELS,
  MOOD_LABELS,
  normalizeVoicePersonality,
  resolveProfileVoiceId,
} from './expressiveVoice';
import {
  getLanguageDescriptor,
  localizeFollowUp,
  localizeL1,
  localizeL2,
  localizePhrase,
  tUi,
} from './i18n';
import { DEFAULT_AI_SETTINGS, LlmExpansionAdapter } from './llmAdapter';
import {
  AacState,
  AccentKey,
  AiExtensionSettings,
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4Candidate,
  L4Mode,
  L4SelectionSlot,
  LanguagePreferences,
  LocaleCode,
  PendingConfirmation,
  ScanTarget,
  SemanticBlockKey,
  SemanticDot,
  SettingsGroupId,
  ThemeMode,
  UserProfile,
  UtteranceEntry,
  UtteranceVoice,
  VoiceIntensity,
  VoiceMood,
  WorkspaceMode,
} from './types';

export interface AacDataContext {
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  l3Phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
  profile: UserProfile;
  themeMode?: ThemeMode;
  languages?: LanguagePreferences;
  aiSettings?: AiExtensionSettings;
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
  | { type: 'SET_CONFIRM_MOOD'; mood: VoiceMood }
  | { type: 'SET_CONFIRM_INTENSITY'; intensity: VoiceIntensity }
  | { type: 'TOGGLE_CONFIRM_ADJUST' }
  | { type: 'REGENERATE_CONFIRM_WORDING' }
  | { type: 'REGENERATE_CONFIRM_START' }
  | {
      type: 'REGENERATE_CONFIRM_RESOLVE';
      baseSpeech: string;
      preStyledMood?: VoiceMood;
      preStyledIntensity?: VoiceIntensity;
      latencyMs: number;
      deduplicated?: boolean;
      notice?: string;
    }
  | { type: 'SET_L4_MODE'; mode: L4Mode }
  | { type: 'L4_GENERATION_START' }
  | {
      type: 'L4_GENERATION_RESOLVE';
      candidates: L4Candidate[];
      fallbackUsed: boolean;
      notice: string;
    }
  | { type: 'BACK' }
  | { type: 'UNDO' }
  | { type: 'JUMP_QUICK_TALK' }
  | { type: 'OPEN_REPAIR' }
  | { type: 'OPEN_SETTINGS' }
  | { type: 'GO_HOME' }
  | { type: 'SET_CONNECTION'; connected: boolean };

const DEFAULT_LANGS: LanguagePreferences = {
  uiLocale: 'en',
  commLocale: 'en',
  voiceLocale: 'en',
};

export function requiresExplicitConfirmation(ctx: AacDataContext): boolean {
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
    activeSettingsGroup: 'appearance',
    pageIndex: 0,
    focusIndex: 0,
    activePhrase: null,
    l4Candidates: null,
    l4Status: 'IDLE',
    l4Notice: null,
    l4Mode: 'REPHRASE',
    l4Fragments: [],
    voiceSession: null,
    pendingConfirm: null,
    pausedDisconnected: false,
    statusBanner: 'L1 · Select category',
    utteranceHistory: [],
    lastSpoken: null,
    speechEventSeq: 0,
    pendingSettingMutation: null,
    mutationSeq: 0,
    l4CancelSeq: 0,
  };
}

function accentToDot(accent?: AccentKey): SemanticDot {
  switch (accent) {
    case 'terracotta':
      return 'coral';
    case 'mutedBlue':
      return 'blue';
    case 'sage':
      return 'emerald';
    case 'stone':
    default:
      return 'slate';
  }
}

export function getCategoryBlockKey(
  l1Id?: string,
  fallbackAccent?: AccentKey
): SemanticBlockKey {
  switch (l1Id) {
    case 'l1-quick-talk':
      return 'signal-orange';
    case 'l1-healthcare':
      return 'steel-blue';
    case 'l1-daily-needs':
      return 'emerald';
    case 'l1-positioning':
      return 'ochre-brass';
    case 'l1-rehab':
      return 'mist-teal';
    case 'l1-family-social':
      return 'crimson-plum';
    case 'l1-feelings':
      return 'warm-clay';
    case 'l1-leisure-life':
      return 'indigo-navy';
    default:
      switch (fallbackAccent) {
        case 'terracotta':
          return 'signal-orange';
        case 'mutedBlue':
          return 'steel-blue';
        case 'sage':
          return 'emerald';
        default:
          return 'ochre-brass';
      }
  }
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
    semanticDot: 'slate',
    semanticBlock: 'neutral-plate',
    icon: 'more',
    accent: 'stone',
    hasChevron: true,
  });

  return targets;
}

function buildSettingsGroupTargets(
  group: SettingsGroupId,
  ctx: AacDataContext,
  uiLoc: LocaleCode,
  langs: LanguagePreferences
): Omit<ScanTarget, 'index'>[] {
  const theme = ctx.themeMode ?? 'dark';
  const prof = ctx.profile;

  if (group === 'appearance') {
    return [
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-theme',
        label: tUi('settings.theme', uiLoc),
        valueBadge:
          theme === 'dark'
            ? tUi('settings.themeDark', uiLoc)
            : tUi('settings.themeLight', uiLoc),
        levelTag: 'UI',
        semanticDot: 'amber',
        icon: 'sun',
        settingMutation: 'TOGGLE_THEME',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-layout',
        label: tUi('settings.layout', uiLoc),
        valueBadge:
          prof.uiLayout === 'INDUSTRIAL_LIST'
            ? tUi('layout.list', uiLoc)
            : prof.uiLayout === 'CAROUSEL'
              ? tUi('layout.carousel', uiLoc)
              : prof.uiLayout === 'SINGLE_FOCUS'
                ? tUi('layout.single', uiLoc)
                : tUi('layout.grid', uiLoc),
        levelTag: 'UI',
        semanticDot: 'blue',
        icon: 'note',
        settingMutation: 'CYCLE_LAYOUT',
      },
    ];
  }

  if (group === 'languageVoice') {
    return [
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-ui-lang',
        label: tUi('settings.uiLang', uiLoc),
        valueBadge: getLanguageDescriptor(langs.uiLocale).nativeName,
        levelTag: 'I18N',
        semanticDot: 'blue',
        icon: 'compass',
        settingMutation: 'CYCLE_UI_LOCALE',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-comm-lang',
        label: tUi('settings.commLang', uiLoc),
        valueBadge: getLanguageDescriptor(langs.commLocale).nativeName,
        levelTag: 'AAC',
        semanticDot: 'emerald',
        icon: 'speech',
        settingMutation: 'CYCLE_COMM_LOCALE',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-voice-lang',
        label: tUi('settings.voiceLang', uiLoc),
        valueBadge: getLanguageDescriptor(langs.voiceLocale).nativeName,
        levelTag: 'TTS',
        semanticDot: 'amber',
        icon: 'ear',
        settingMutation: 'CYCLE_VOICE_LOCALE',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-earcons',
        label: tUi('settings.earcons', uiLoc),
        valueBadge: prof.audioEarcons ? 'ON' : 'OFF',
        levelTag: 'SND',
        semanticDot: prof.audioEarcons ? 'emerald' : 'slate',
        icon: 'music',
        settingMutation: 'TOGGLE_EARCONS',
      },
    ];
  }

  if (group === 'interaction') {
    return [
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-ctrl-mode',
        label: tUi('settings.controlMode', uiLoc),
        valueBadge:
          prof.controlMode === 'BINARY_SCAN'
            ? tUi('ctrl.binary', uiLoc)
            : prof.controlMode === 'TWO_COMMAND'
              ? tUi('ctrl.twoCmd', uiLoc)
              : tUi('ctrl.directional', uiLoc),
        levelTag: 'MODE',
        semanticDot: 'blue',
        icon: 'sensor',
        settingMutation: 'CYCLE_CONTROL_MODE',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-scan-speed',
        label: tUi('settings.scanSpeed', uiLoc),
        valueBadge: `${prof.scanIntervalMs} ms`,
        levelTag: 'SCAN',
        semanticDot: 'amber',
        icon: 'clock',
        settingMutation: 'CYCLE_SCAN_SPEED',
      },
    ];
  }

  if (group === 'aiAssistant') {
    const ai = ctx.aiSettings ?? DEFAULT_AI_SETTINGS;
    const provBadge =
      ai.provider === 'OFFLINE_TEMPLATES'
        ? 'Offline'
        : ai.provider === 'MOCK_LOCAL'
          ? 'Mock AI'
          : ai.provider === 'GEMINI_GATEWAY'
            ? 'Gemini GW'
            : 'Claude GW';
    const toneBadge =
      ai.tone === 'NATURAL'
        ? 'Natural'
        : ai.tone === 'WARM_POLITE'
          ? 'Polite'
          : ai.tone === 'DIRECT_CONCISE'
            ? 'Concise'
            : 'Patient';
    const ctxBadge =
      ai.explicitContext === 'NONE'
        ? 'None'
        : ai.explicitContext === 'FAMILY_PARTNER'
          ? 'Family'
          : ai.explicitContext === 'CLINICIAN_CARE'
            ? 'Care'
            : ai.explicitContext === 'PUBLIC_SERVICE'
              ? 'Public'
              : 'Low Energy';
    return [
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-l4-enabled',
        label: tUi('settings.l4Enabled', uiLoc),
        valueBadge: ai.enabled ? 'ON' : 'OFF',
        levelTag: 'L4',
        semanticDot: ai.enabled ? 'emerald' : 'slate',
        icon: 'spark',
        settingMutation: 'TOGGLE_L4_ENABLED',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-l4-provider',
        label: tUi('settings.l4Provider', uiLoc),
        valueBadge: provBadge,
        levelTag: 'AI',
        semanticDot: 'blue',
        icon: 'sensor',
        settingMutation: 'CYCLE_L4_PROVIDER',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-l4-tone',
        label: tUi('settings.l4Tone', uiLoc),
        valueBadge: toneBadge,
        levelTag: 'TONE',
        semanticDot: 'amber',
        icon: 'heart',
        settingMutation: 'CYCLE_L4_TONE',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-l4-context',
        label: tUi('settings.l4Context', uiLoc),
        valueBadge: ctxBadge,
        levelTag: 'CTX',
        semanticDot: 'emerald',
        icon: 'speech',
        settingMutation: 'CYCLE_L4_CONTEXT',
      },
    ];
  }

  if (group === 'voicePersonality') {
    const vp = normalizeVoicePersonality(prof.voice);
    const activeVoice = resolveProfileVoiceId(vp, langs.voiceLocale);
    const voiceBadge = KOKORO_VOICE_LABELS[activeVoice].en;
    const moodInfo = MOOD_LABELS[vp.defaultMood];
    const moodBadge = uiLoc === 'zh-Hans' ? moodInfo.zh : moodInfo.en;
    return [
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-voice-identity',
        label: uiLoc === 'zh-Hans' ? 'Kokoro 神经音色' : 'Kokoro Voice',
        valueBadge: `${voiceBadge} (${ALL_KOKORO_VOICES.length})`,
        levelTag: 'TTS',
        semanticDot: 'emerald',
        icon: 'speech',
        settingMutation: 'CYCLE_VOICE_IDENTITY',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-voice-mood',
        label: uiLoc === 'zh-Hans' ? '默认语气风格' : 'Default Mood',
        valueBadge: moodBadge,
        levelTag: 'MOOD',
        semanticDot: 'emerald',
        icon: 'heart',
        settingMutation: 'CYCLE_VOICE_MOOD',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-voice-intensity',
        label: uiLoc === 'zh-Hans' ? '默认声音强度' : 'Vocal Intensity',
        valueBadge: vp.defaultIntensity,
        levelTag: 'VOL',
        semanticDot: 'blue',
        icon: 'ear',
        settingMutation: 'CYCLE_VOICE_INTENSITY',
      },
      {
        kind: 'SETTING_TOGGLE_ITEM',
        id: 'set-voice-reset',
        label: uiLoc === 'zh-Hans' ? '播报后复位临时语气' : 'Reset Mood After Speech',
        valueBadge: vp.resetMoodAfterSpeech ? 'ON' : 'OFF',
        levelTag: 'SAFE',
        semanticDot: vp.resetMoodAfterSpeech ? 'emerald' : 'amber',
        icon: 'undo',
        settingMutation: 'TOGGLE_VOICE_RESET',
      },
    ];
  }

  // accessibility
  return [
    {
      kind: 'SETTING_TOGGLE_ITEM',
      id: 'set-confirm',
      label: tUi('settings.confirm', uiLoc),
      valueBadge: requiresExplicitConfirmation(ctx) ? 'ON' : 'OFF',
      levelTag: 'SAFE',
      semanticDot: requiresExplicitConfirmation(ctx) ? 'emerald' : 'coral',
      icon: 'check',
      settingMutation: 'TOGGLE_CONFIRM',
    },
    {
      kind: 'SETTING_TOGGLE_ITEM',
      id: 'set-rest-rearm',
      label: tUi('settings.restRearm', uiLoc),
      valueBadge: prof.requireRestBetweenActions ? 'ON' : 'OFF',
      levelTag: 'REST',
      semanticDot: prof.requireRestBetweenActions ? 'emerald' : 'slate',
      icon: 'rest',
      settingMutation: 'TOGGLE_REST_REARM',
    },
  ];
}

export function getVisibleScanTargets(
  state: AacState,
  ctx: AacDataContext
): ScanTarget[] {
  const langs = ctx.languages ?? DEFAULT_LANGS;
  const uiLoc = langs.uiLocale;
  const commLoc = langs.commLocale;

  if (state.screen === 'L1_CATEGORIES') {
    type L1Entry =
      | { type: 'CAT'; cat: L1Category }
      | { type: 'FAV'; count: number }
      | { type: 'SET' };

    const entries: L1Entry[] = ctx.l1Categories.map((rawCat) => ({
      type: 'CAT',
      cat: localizeL1(rawCat, commLoc),
    }));
    entries.push({
      type: 'FAV',
      count: ctx.l3Phrases.filter((p) => p.favourite).length,
    });
    entries.push({ type: 'SET' });

    const targets = paginateIfGrid(entries, state, ctx, (entry) => {
      if (entry.type === 'FAV') {
        return {
          kind: 'FAVOURITES_HUB',
          id: 'favourites',
          label: tUi('nav.favourites', uiLoc),
          sublabel: `${entry.count}`,
          valueBadge: `${entry.count}`,
          levelTag: 'FAV',
          semanticDot: 'emerald',
          semanticBlock: 'ochre-brass',
          icon: 'star',
          accent: 'sage',
          hasChevron: true,
        };
      }
      if (entry.type === 'SET') {
        return {
          kind: 'SETTINGS_OPEN',
          id: 'settings-hub',
          label: tUi('nav.settings', uiLoc),
          sublabel: tUi('settings.appearance', uiLoc),
          levelTag: 'SYS',
          semanticDot: 'slate',
          semanticBlock: 'neutral-plate',
          icon: 'settings',
          accent: 'stone',
          hasChevron: true,
        };
      }
      return {
        kind: 'L1_ITEM',
        id: entry.cat.id,
        label: entry.cat.shortLabel,
        sublabel: entry.cat.subtitle,
        levelTag: 'L1',
        semanticDot: accentToDot(entry.cat.accent),
        semanticBlock: getCategoryBlockKey(entry.cat.id, entry.cat.accent),
        icon: entry.cat.icon,
        accent: entry.cat.accent,
        hasChevron: true,
      };
    });

    targets.push({
      index: targets.length,
      kind: 'DOCK_QUICK_TALK',
      id: 'dock-quick',
      label: tUi('nav.quick', uiLoc),
      icon: 'speech',
      accent: 'terracotta',
      levelTag: 'ACT',
      semanticBlock: 'signal-orange',
    });
    targets.push({
      index: targets.length,
      kind: 'DOCK_UNDO',
      id: 'dock-undo',
      label: tUi('nav.undo', uiLoc),
      icon: 'undo',
      levelTag: 'ACT',
      semanticBlock: 'neutral-plate',
    });
    targets.push({
      index: targets.length,
      kind: 'DOCK_REPAIR',
      id: 'dock-repair',
      label: tUi('nav.repair', uiLoc),
      icon: 'question',
      accent: 'terracotta',
      levelTag: 'ACT',
      semanticBlock: 'signal-orange',
    });
    return targets;
  }

  let targets: ScanTarget[] = [];

  if (state.screen === 'SETTINGS_ROOT') {
    const groups: Array<{ id: SettingsGroupId; key: string; dot: SemanticDot; icon: ScanTarget['icon'] }> = [
      { id: 'appearance', key: 'settings.appearance', dot: 'amber', icon: 'sun' },
      { id: 'languageVoice', key: 'settings.languageVoice', dot: 'blue', icon: 'compass' },
      { id: 'interaction', key: 'settings.interaction', dot: 'emerald', icon: 'sensor' },
      { id: 'accessibility', key: 'settings.accessibility', dot: 'coral', icon: 'check' },
      { id: 'aiAssistant', key: 'settings.aiAssistant', dot: 'blue', icon: 'spark' },
      { id: 'voicePersonality', key: 'settings.voicePersonality', dot: 'emerald', icon: 'ear' },
    ];
    targets = paginateIfGrid(groups, state, ctx, (g) => ({
      kind: 'SETTINGS_GROUP_ITEM',
      id: `set-grp-${g.id}`,
      label: tUi(g.key, uiLoc),
      levelTag: 'SET',
      semanticDot: g.dot,
      semanticBlock: 'neutral-plate',
      icon: g.icon,
      hasChevron: true,
      settingsGroupRef: g.id,
    }));
  } else if (state.screen === 'SETTINGS_GROUP') {
    const items = buildSettingsGroupTargets(
      state.activeSettingsGroup,
      ctx,
      uiLoc,
      langs
    );
    targets = paginateIfGrid(items, state, ctx, (it) => ({
      ...it,
      semanticBlock: it.semanticBlock ?? 'neutral-plate',
    }));
  } else if (state.screen === 'L2_SUBCATEGORIES') {
    const subs = ctx.l2Subcategories
      .filter((s) => s.l1Id === state.activeL1Id)
      .map((s) => localizeL2(s, commLoc));
    const accent = getL1Accent(ctx, state.activeL1Id);
    const semanticBlock = getCategoryBlockKey(state.activeL1Id, accent);
    targets = paginateIfGrid(subs, state, ctx, (sub) => ({
      kind: 'L2_ITEM',
      id: sub.id,
      label: sub.shortLabel,
      sublabel: sub.subtitle ?? sub.label,
      levelTag: 'L2',
      semanticDot: accentToDot(accent),
      semanticBlock,
      icon: sub.icon,
      accent,
      hasChevron: true,
    }));
  } else if (state.screen === 'L3_EXPRESSIONS' || state.screen === 'FAVOURITES_VIEW') {
    const rawList =
      state.screen === 'FAVOURITES_VIEW'
        ? ctx.l3Phrases.filter((p) => p.favourite)
        : ctx.l3Phrases.filter((p) => p.l2Id === state.activeL2Id);
    const list = rawList.map((p) => localizePhrase(p, commLoc));

    const fallbackSeed = list[0] ?? null;
    const seedForL4 =
      state.activePhrase && list.some((p) => p.id === state.activePhrase?.id)
        ? localizePhrase(state.activePhrase, commLoc)
        : fallbackSeed;

    type L3OrExtend =
      | { kind: 'PHRASE'; phrase: L3Phrase }
      | { kind: 'FRAGMENT'; seed: L3Phrase; pinned: boolean }
      | { kind: 'EXTEND'; seed: L3Phrase };

    const aiEnabled = ctx.aiSettings?.enabled ?? true;
    const showFragmentControl = state.l4Mode === 'COMPOSE' || state.l4Fragments.length > 0;
    const entries: L3OrExtend[] = list.map((phrase) => ({ kind: 'PHRASE', phrase }));
    if (aiEnabled && seedForL4 && seedForL4.l4Extendable) {
      if (showFragmentControl) {
        const pinned = state.l4Fragments.includes(seedForL4.id);
        entries.push({ kind: 'FRAGMENT', seed: seedForL4, pinned });
      }
      entries.push({ kind: 'EXTEND', seed: seedForL4 });
    }

    targets = paginateIfGrid(entries, state, ctx, (entry) => {
      if (entry.kind === 'FRAGMENT') {
        const totalPinned = state.l4Fragments.length;
        return {
          kind: 'L4_FRAGMENT',
          id: `l4-frag-${entry.seed.id}`,
          label: entry.pinned
            ? `${tUi('nav.unpinFragment', uiLoc)} (${totalPinned}/2)`
            : `${tUi('nav.pinFragment', uiLoc)} (${totalPinned}/2)`,
          sublabel: entry.seed.label,
          levelTag: 'FRAG',
          semanticDot: entry.pinned ? 'emerald' : 'slate',
          semanticBlock: entry.pinned ? 'emerald' : 'mist-teal',
          icon: entry.pinned ? 'check' : 'note',
          accent: entry.pinned ? 'sage' : 'stone',
          phraseRef: entry.seed,
        };
      }
      if (entry.kind === 'EXTEND') {
        const fragCount =
          1 + state.l4Fragments.filter((fid) => fid !== entry.seed.id).slice(0, 2).length;
        return {
          kind: 'L4_OPEN',
          id: `l4-open-${entry.seed.id}`,
          label: tUi('nav.extendL4', uiLoc),
          sublabel:
            fragCount > 1
              ? `${entry.seed.label} +${fragCount - 1}`
              : entry.seed.label,
          levelTag: 'L4',
          semanticDot: 'blue',
          semanticBlock: 'indigo-navy',
          icon: 'spark',
          accent: 'mutedBlue',
          hasChevron: true,
          phraseRef: entry.seed,
        };
      }
      const p = entry.phrase;
      const phraseAccent = getL1Accent(ctx, p.l1Id);
      const accent =
        state.screen === 'FAVOURITES_VIEW' ? 'sage' : phraseAccent;
      return {
        kind: 'L3_ITEM',
        id: p.id,
        label: p.label,
        sublabel: p.speech,
        speech: p.speech,
        levelTag: 'L3',
        semanticDot: accentToDot(accent),
        semanticBlock: getCategoryBlockKey(p.l1Id, phraseAccent),
        icon: p.icon,
        accent,
        phraseRef: p,
      };
    });
  } else if (state.screen === 'L4_EXTENDED' && state.activePhrase) {
    const ai = ctx.aiSettings ?? DEFAULT_AI_SETTINGS;
    const localizedSeed = localizePhrase(state.activePhrase, commLoc);
    const explicitFragIds = state.l4Fragments
      .filter((fid) => fid !== localizedSeed.id)
      .slice(0, 2);
    const fallbackRecentIds =
      explicitFragIds.length === 0 && ai.combineRecentL3Count === 2
        ? state.utteranceHistory
            .filter((u) => u.level === 'L3' && u.phraseId !== localizedSeed.id)
            .slice(-1)
            .map((u) => u.phraseId)
        : [];
    const companionIds =
      explicitFragIds.length > 0 ? explicitFragIds : fallbackRecentIds;
    const companionPhrases = companionIds
      .map((id) => ctx.l3Phrases.find((p) => p.id === id))
      .filter((p): p is L3Phrase => Boolean(p))
      .map((p) => localizePhrase(p, commLoc));

    const activeMode: L4Mode =
      state.l4Mode === 'REPHRASE' && companionPhrases.length > 0
        ? 'COMPOSE'
        : state.l4Mode;

    const personality = normalizeVoicePersonality(ctx.profile.voice);
    const activeMood = state.voiceSession?.mood ?? personality.defaultMood;
    const activeIntensity =
      state.voiceSession?.intensity ?? personality.defaultIntensity;

    const resolvedCandidates =
      state.l4Candidates && state.l4Candidates.length > 0
        ? state.l4Candidates.slice(0, 3)
        : ctx.llmAdapter
          ? ctx.llmAdapter
              .expandSeed({
                seedPhrase: localizedSeed,
                companionPhrases,
                mode: activeMode,
                locale: commLoc,
                explicitContext: ai.explicitContext,
                tone: ai.tone,
                mood: activeMood,
                intensity: activeIntensity,
                personality,
                recentUtterances: state.utteranceHistory
                  .slice(-3)
                  .map((u) => u.speech),
              })
              .slice(0, 3)
          : [
              {
                id: `${localizedSeed.id}-l4-polite`,
                label: 'Polite',
                speech: localizedSeed.speech,
                icon: 'heart' as const,
                sourceAdapterId: 'builtin-stub',
                isOfflineStub: true,
                slot: 1 as const,
              },
            ];

    type L4ScreenItem =
      | { kind: 'CAND'; cand: L4Candidate; slotIdx: number }
      | { kind: 'ORIG'; seed: L3Phrase }
      | { kind: 'CANCEL' }
      | { kind: 'MODE'; mode: L4Mode; fragCount: number }
      | { kind: 'PIN_FRAG'; seed: L3Phrase; pinnedCount: number };

    const l4Items: L4ScreenItem[] = resolvedCandidates.map((cand, slotIdx) => ({
      kind: 'CAND',
      cand,
      slotIdx,
    }));
    l4Items.push({ kind: 'ORIG', seed: localizedSeed });
    l4Items.push({ kind: 'CANCEL' });
    l4Items.push({
      kind: 'MODE',
      mode: activeMode,
      fragCount: 1 + companionPhrases.length,
    });
    l4Items.push({
      kind: 'PIN_FRAG',
      seed: state.activePhrase ?? localizedSeed,
      pinnedCount: state.l4Fragments.length,
    });

    const seedCategoryBlock = getCategoryBlockKey(
      localizedSeed.l1Id,
      getL1Accent(ctx, localizedSeed.l1Id)
    );
    targets = paginateIfGrid(l4Items, state, ctx, (item) => {
      if (item.kind === 'PIN_FRAG') {
        const alreadyPinned = state.l4Fragments.includes(item.seed.id);
        return {
          kind: 'L4_FRAGMENT',
          id: `l4-pin-${item.seed.id}`,
          label: alreadyPinned
            ? `${tUi('nav.unpinFragment', uiLoc)} (${item.pinnedCount}/2)`
            : `${tUi('nav.pinFragment', uiLoc)} (${item.pinnedCount}/2)`,
          sublabel: item.seed.label,
          levelTag: 'FRAG',
          semanticDot: alreadyPinned ? 'emerald' : 'slate',
          semanticBlock: alreadyPinned ? 'emerald' : 'mist-teal',
          icon: alreadyPinned ? 'check' : 'note',
          accent: alreadyPinned ? 'sage' : 'stone',
          phraseRef: item.seed,
        };
      }
      if (item.kind === 'MODE') {
        const modeLabel =
          item.mode === 'COMPOSE'
            ? uiLoc === 'zh-Hans'
              ? '组合表达'
              : 'Compose'
            : item.mode === 'CONTINUE'
              ? uiLoc === 'zh-Hans'
                ? '接续表达'
                : 'Continue'
              : uiLoc === 'zh-Hans'
                ? '润色重述'
                : 'Rephrase';
        return {
          kind: 'L4_MODE',
          id: 'l4-mode-cycle',
          label: `${tUi('nav.l4Mode', uiLoc)}: ${modeLabel}`,
          sublabel: `${item.fragCount}/3 fragments`,
          valueBadge: modeLabel,
          levelTag: 'MODE',
          semanticDot: 'amber',
          semanticBlock: 'ochre-brass',
          icon: 'compass',
          accent: 'terracotta',
        };
      }
      if (item.kind === 'ORIG') {
        return {
          kind: 'L4_ORIGINAL_FALLBACK',
          id: `l4-orig-${item.seed.id}`,
          label: tUi('nav.speakOriginal', uiLoc),
          sublabel: item.seed.speech,
          speech: item.seed.speech,
          levelTag: 'L3',
          semanticDot: 'emerald',
          semanticBlock: seedCategoryBlock,
          icon: item.seed.icon,
          accent: 'sage',
          phraseRef: state.activePhrase ?? item.seed,
          l4Slot: 'ORIGINAL_FALLBACK',
        };
      }
      if (item.kind === 'CANCEL') {
        return {
          kind: 'L4_CANCEL',
          id: 'l4-cancel',
          label: tUi('nav.cancelL4', uiLoc),
          sublabel: state.l4Notice ?? localizedSeed.label,
          levelTag: 'ESC',
          semanticDot: 'slate',
          semanticBlock: 'neutral-plate',
          icon: 'back',
          accent: 'stone',
          l4Slot: 'CANCELLED',
        };
      }
      const slotMap: L4SelectionSlot[] = ['CANDIDATE_1', 'CANDIDATE_2', 'CANDIDATE_3'];
      return {
        kind: 'L4_CANDIDATE',
        id: item.cand.id,
        label: item.cand.label,
        sublabel: item.cand.speech,
        speech: item.cand.speech,
        levelTag: 'L4',
        semanticDot: 'blue',
        semanticBlock: seedCategoryBlock,
        icon: item.cand.icon,
        accent: 'mutedBlue',
        phraseRef: state.activePhrase ?? localizedSeed,
        l4Slot: slotMap[item.slotIdx] ?? 'CANDIDATE_1',
      };
    });
  } else if (state.screen === 'FOLLOWUP_VIEW' && state.activePhrase) {
    const seed = localizePhrase(state.activePhrase, commLoc);
    const accent = getL1Accent(ctx, seed.l1Id);
    const followBlock = getCategoryBlockKey(seed.l1Id, accent);
    const aiEnabled = ctx.aiSettings?.enabled ?? true;

    type FollowEntry =
      | { kind: 'FU'; fu: FollowUpItem }
      | { kind: 'L4'; seed: L3Phrase }
      | { kind: 'SAME' };

    const entries: FollowEntry[] = seed.followUps.map((fu) => ({ kind: 'FU', fu }));
    if (aiEnabled && seed.l4Extendable) {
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
          levelTag: 'FU',
          semanticDot: accentToDot(accent),
          semanticBlock: followBlock,
          icon: entry.fu.icon,
          accent,
        };
      }
      if (entry.kind === 'L4') {
        return {
          kind: 'L4_OPEN',
          id: `l4-fu-${entry.seed.id}`,
          label: tUi('nav.extendL4', uiLoc),
          sublabel: entry.seed.label,
          levelTag: 'L4',
          semanticDot: 'blue',
          semanticBlock: 'indigo-navy',
          icon: 'spark',
          accent: 'mutedBlue',
          hasChevron: true,
          phraseRef: entry.seed,
        };
      }
      return {
        kind: 'DOCK_BACK',
        id: 'followup-same-topic',
        label: tUi('nav.sameTopic', uiLoc),
        levelTag: 'L3',
        semanticDot: 'slate',
        semanticBlock: 'neutral-plate',
        icon: 'back',
        accent: 'stone',
      };
    });
  } else if (state.screen === 'REPAIR_VIEW') {
    const localizedRepairs = ctx.repairPhrases.map((rp) =>
      localizeFollowUp(rp, commLoc)
    );
    targets = paginateIfGrid(localizedRepairs, state, ctx, (rp) => ({
      kind: 'REPAIR_ITEM',
      id: rp.id,
      label: rp.label,
      sublabel: rp.speech,
      speech: rp.speech,
      levelTag: 'REP',
      semanticDot: 'coral',
      semanticBlock: 'signal-orange',
      icon: rp.icon,
      accent: 'terracotta',
    }));
  }

  // Persistent 5-slot bottom dock across all inner screens
  targets.push({
    index: targets.length,
    kind: 'DOCK_BACK',
    id: 'dock-back',
    label: tUi('nav.back', uiLoc),
    icon: 'back',
    levelTag: 'ACT',
      semanticBlock: 'neutral-plate',
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_QUICK_TALK',
    id: 'dock-quick',
    label: tUi('nav.quick', uiLoc),
    icon: 'speech',
    accent: 'terracotta',
    levelTag: 'ACT',
      semanticBlock: 'signal-orange',
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_UNDO',
    id: 'dock-undo',
    label: tUi('nav.undo', uiLoc),
    icon: 'undo',
    levelTag: 'ACT',
      semanticBlock: 'neutral-plate',
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_REPAIR',
    id: 'dock-repair',
    label: tUi('nav.repair', uiLoc),
    icon: 'question',
    accent: 'terracotta',
    levelTag: 'ACT',
      semanticBlock: 'signal-orange',
  });
  targets.push({
    index: targets.length,
    kind: 'DOCK_HOME',
    id: 'dock-home',
    label: tUi('nav.home', uiLoc),
    icon: 'home',
    levelTag: 'ACT',
      semanticBlock: 'neutral-plate',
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

function buildPendingConfirm(
  ctx: AacDataContext,
  state: AacState,
  params: {
    phraseId: string;
    label: string;
    baseSpeech: string;
    locale: LocaleCode;
    icon: ScanTarget['icon'];
    level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
    sourcePhrase?: L3Phrase;
    isRepair?: boolean;
    l4Slot?: L4SelectionSlot;
    moodOverride?: VoiceMood;
    intensityOverride?: VoiceIntensity;
    preStyledMood?: VoiceMood;
    preStyledIntensity?: VoiceIntensity;
    regenIndex?: number;
    regenStatus?: 'IDLE' | 'GENERATING' | 'READY';
    reconfirmRequired?: boolean;
    latencyMs?: number;
    deduplicated?: boolean;
    noticeOverride?: string | null;
    adjusting?: boolean;
    adjustFocus?: number;
    modalFocusIndex?: 0 | 1 | 2;
  }
): PendingConfirmation {
  const personality = normalizeVoicePersonality(ctx.profile.voice);
  const mood =
    params.moodOverride ?? state.voiceSession?.mood ?? personality.defaultMood;
  const intensity =
    params.intensityOverride ??
    state.voiceSession?.intensity ??
    personality.defaultIntensity;
  const regenIdx = params.regenIndex ?? 0;

  const styled = applyExpressiveVoice({
    baseSpeech: params.baseSpeech,
    locale: params.locale,
    mood,
    intensity,
    personality,
    baseRate: ctx.profile.speechRate,
    basePitch: ctx.profile.speechPitch,
    alreadyStyledFor:
      params.preStyledMood && params.preStyledIntensity
        ? { mood: params.preStyledMood, intensity: params.preStyledIntensity }
        : undefined,
    variantIndex: regenIdx,
  });

  return {
    phraseId: params.phraseId,
    label: params.label,
    speech: styled.speech,
    baseSpeech: params.baseSpeech,
    locale: params.locale,
    icon: params.icon,
    level: params.level,
    sourcePhrase: params.sourcePhrase,
    isRepair: params.isRepair,
    l4Slot: params.l4Slot,
    mood,
    intensity,
    preStyledMood: params.preStyledMood,
    preStyledIntensity: params.preStyledIntensity,
    prosody: styled.prosody,
    adjusting: params.adjusting ?? false,
    adjustFocus: params.adjustFocus ?? 0,
    moodNotice: params.noticeOverride !== undefined ? params.noticeOverride : styled.notice,
    regenIndex: regenIdx,
    regenStatus: params.regenStatus ?? 'IDLE',
    reconfirmRequired: params.reconfirmRequired ?? false,
    latencyMs: params.latencyMs,
    deduplicated: params.deduplicated,
    modalFocusIndex: params.modalFocusIndex ?? 1,
  };
}

function commitUtterance(
  state: AacState,
  ctx: AacDataContext,
  payload: {
    phraseId: string;
    label: string;
    speech: string;
    locale: LocaleCode;
    level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
    sourcePhrase?: L3Phrase;
    isRepair?: boolean;
    l4Slot?: L4SelectionSlot;
    voice?: UtteranceVoice;
  },
  timestampMs: number
): AacState {
  const personality = normalizeVoicePersonality(ctx.profile.voice);
  const nextVoiceSession = personality.resetMoodAfterSpeech
    ? null
    : payload.voice
      ? { mood: payload.voice.mood, intensity: payload.voice.intensity }
      : state.voiceSession;

  const entry: UtteranceEntry = {
    id: `${payload.phraseId}-${timestampMs}`,
    phraseId: payload.phraseId,
    label: payload.label,
    speech: payload.speech,
    locale: payload.locale,
    timestampMs,
    level: payload.level,
    isRepair: payload.isRepair,
    l4Slot: payload.l4Slot,
    voice: payload.voice,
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
      l4Candidates: null,
      l4Status: 'IDLE',
      l4Notice: null,
      l4Fragments: [],
      voiceSession: nextVoiceSession,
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
      voiceSession: nextVoiceSession,
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      utteranceHistory: nextHistory,
      lastSpoken: entry,
      speechEventSeq: nextSpeechSeq,
      statusBanner: `Repair: "${payload.label}"`,
    };
  }

  if (payload.level === 'L4') {
    return {
      ...state,
      screen: 'L3_EXPRESSIONS',
      l4Candidates: null,
      l4Status: 'IDLE',
      l4Notice: null,
      l4Fragments: [],
      voiceSession: nextVoiceSession,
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
    voiceSession: nextVoiceSession,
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
      statusBanner: 'Cancelled',
    };
  }
  switch (state.screen) {
    case 'SETTINGS_GROUP':
      return {
        ...state,
        screen: 'SETTINGS_ROOT',
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'Settings',
      };
    case 'REPAIR_VIEW':
      return {
        ...state,
        screen: state.returnScreen,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'Returned',
      };
    case 'L4_EXTENDED':
      return {
        ...state,
        screen: 'L3_EXPRESSIONS',
        l4Candidates: null,
        l4Status: 'IDLE',
        l4Notice: null,
        l4CancelSeq: state.l4CancelSeq + 1,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'L3 Expressions',
      };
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
    case 'SETTINGS_ROOT':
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
    statusBanner: 'Quick Talk',
  };
}

function countPageableItems(state: AacState, ctx: AacDataContext): number {
  const aiEnabled = ctx.aiSettings?.enabled ?? true;
  if (state.screen === 'L1_CATEGORIES') return ctx.l1Categories.length + 2;
  if (state.screen === 'L2_SUBCATEGORIES') {
    return ctx.l2Subcategories.filter((s) => s.l1Id === state.activeL1Id).length;
  }
  const showFragmentControl = state.l4Mode === 'COMPOSE' || state.l4Fragments.length > 0;
  if (state.screen === 'FAVOURITES_VIEW') {
    const favs = ctx.l3Phrases.filter((p) => p.favourite);
    return favs.length + (aiEnabled && favs[0]?.l4Extendable ? (showFragmentControl ? 2 : 1) : 0);
  }
  if (state.screen === 'L3_EXPRESSIONS') {
    const list = ctx.l3Phrases.filter((p) => p.l2Id === state.activeL2Id);
    const seed = state.activePhrase ?? list[0];
    return list.length + (aiEnabled && seed?.l4Extendable ? (showFragmentControl ? 2 : 1) : 0);
  }
  if (state.screen === 'L4_EXTENDED') {
    const candCount = state.l4Candidates ? state.l4Candidates.slice(0, 3).length : 3;
    return candCount + 4; // candidates + Original Fallback + Cancel L4 + Mode + Fragment Pin
  }
  if (state.screen === 'SETTINGS_ROOT') return 6;
  if (state.screen === 'REPAIR_VIEW') return ctx.repairPhrases.length;
  return 4;
}

function activateTarget(
  state: AacState,
  target: ScanTarget,
  ctx: AacDataContext,
  timestampMs: number
): AacState {
  const commLoc = ctx.languages?.commLocale ?? 'en';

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
        statusBanner: target.label,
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
        statusBanner: target.label,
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
        statusBanner: target.label,
      };
    }

    case 'SETTINGS_OPEN':
      return {
        ...state,
        screen: 'SETTINGS_ROOT',
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: target.label,
      };

    case 'SETTINGS_GROUP_ITEM':
      return {
        ...state,
        screen: 'SETTINGS_GROUP',
        activeSettingsGroup: target.settingsGroupRef ?? 'appearance',
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: target.label,
      };

    case 'SETTING_TOGGLE_ITEM':
      if (!target.settingMutation) return state;
      return {
        ...state,
        pendingSettingMutation: target.settingMutation,
        mutationSeq: state.mutationSeq + 1,
        statusBanner: `${target.label} updated`,
      };

    case 'L4_FRAGMENT': {
      const seed = target.phraseRef ?? state.activePhrase;
      if (!seed) return state;
      const exists = state.l4Fragments.includes(seed.id);
      const nextFrags = exists
        ? state.l4Fragments.filter((id) => id !== seed.id)
        : [...state.l4Fragments, seed.id].slice(-2);
      const returnToL3 = state.screen === 'L4_EXTENDED' && !exists;
      return {
        ...state,
        screen: returnToL3 ? 'L3_EXPRESSIONS' : state.screen,
        l4Mode: nextFrags.length > 0 ? 'COMPOSE' : state.l4Mode,
        l4Fragments: nextFrags,
        l4Candidates: state.screen === 'L4_EXTENDED' ? null : state.l4Candidates,
        l4Status: state.screen === 'L4_EXTENDED' ? 'IDLE' : state.l4Status,
        pageIndex: returnToL3 ? 0 : state.pageIndex,
        focusIndex: returnToL3 ? 0 : state.focusIndex,
        statusBanner: exists
          ? `Unpinned: ${seed.label}`
          : `Pinned (${nextFrags.length}/2): ${seed.label}`,
      };
    }

    case 'L4_MODE': {
      const modes: L4Mode[] = ['REPHRASE', 'COMPOSE', 'CONTINUE'];
      const nextMode = modes[(modes.indexOf(state.l4Mode) + 1) % modes.length];
      return {
        ...state,
        l4Mode: nextMode,
        l4Candidates: null,
        l4Status: 'IDLE',
        l4Notice: null,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: `L4 Mode · ${nextMode}`,
      };
    }

    case 'L4_OPEN': {
      const seed = target.phraseRef ?? state.activePhrase;
      if (!seed) return state;
      const nextMode: L4Mode =
        state.l4Fragments.some((fid) => fid !== seed.id) &&
        state.l4Mode === 'REPHRASE'
          ? 'COMPOSE'
          : state.l4Mode;
      return {
        ...state,
        screen: 'L4_EXTENDED',
        activePhrase: seed,
        l4Mode: nextMode,
        l4Candidates: null,
        l4Status: 'IDLE',
        l4Notice: null,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: `L4 · ${seed.label}`,
      };
    }

    case 'L4_CANCEL':
      return {
        ...state,
        screen: 'L3_EXPRESSIONS',
        l4Candidates: null,
        l4Status: 'IDLE',
        l4Notice: null,
        l4CancelSeq: state.l4CancelSeq + 1,
        pageIndex: 0,
        focusIndex: 0,
        statusBanner: 'Cancelled L4',
      };

    case 'PAGE_NEXT': {
      const itemCount = countPageableItems(state, ctx);
      const totalPages = Math.max(1, Math.ceil(itemCount / 3));
      const nextPage = (state.pageIndex + 1) % totalPages;
      return {
        ...state,
        pageIndex: nextPage,
        focusIndex: 0,
        statusBanner: `Page ${nextPage + 1}/${totalPages}`,
      };
    }

    case 'L3_ITEM':
    case 'L4_CANDIDATE':
    case 'L4_ORIGINAL_FALLBACK':
    case 'FOLLOWUP_ITEM':
    case 'REPAIR_ITEM': {
      const speech = target.speech ?? target.label;
      const isRepair = target.kind === 'REPAIR_ITEM';
      const level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR' =
        target.kind === 'L3_ITEM' || target.kind === 'L4_ORIGINAL_FALLBACK'
          ? 'L3'
          : target.kind === 'L4_CANDIDATE'
            ? 'L4'
            : target.kind === 'FOLLOWUP_ITEM'
              ? 'FOLLOWUP'
              : 'REPAIR';

      // Safety invariant: ALL L4 extended candidates require explicit user confirmation before speech!
      const mustConfirm =
        target.kind === 'L4_CANDIDATE' ||
        target.kind === 'L4_ORIGINAL_FALLBACK' ||
        requiresExplicitConfirmation(ctx);

      const matchedL4Cand =
        target.kind === 'L4_CANDIDATE'
          ? state.l4Candidates?.find((c) => c.id === target.id)
          : undefined;

      if (mustConfirm) {
        return {
          ...state,
          activePhrase: target.phraseRef ?? state.activePhrase,
          pendingConfirm: buildPendingConfirm(ctx, state, {
            phraseId: target.id,
            label: target.label,
            baseSpeech: speech,
            locale: commLoc,
            icon: target.icon,
            level,
            sourcePhrase: target.phraseRef,
            isRepair,
            l4Slot: target.l4Slot,
            preStyledMood: matchedL4Cand?.mood,
            preStyledIntensity: matchedL4Cand?.intensity,
            modalFocusIndex: 1,
          }),
          statusBanner: target.label,
        };
      }

      const immediateConfirm = buildPendingConfirm(ctx, state, {
        phraseId: target.id,
        label: target.label,
        baseSpeech: speech,
        locale: commLoc,
        icon: target.icon,
        level,
        sourcePhrase: target.phraseRef,
        isRepair,
        l4Slot: target.l4Slot,
      });

      return commitUtterance(
        state,
        ctx,
        {
          phraseId: target.id,
          label: target.label,
          speech: immediateConfirm.speech,
          locale: commLoc,
          level,
          sourcePhrase: target.phraseRef,
          isRepair,
          l4Slot: target.l4Slot,
          voice: {
            mood: immediateConfirm.mood,
            intensity: immediateConfirm.intensity,
            prosody: immediateConfirm.prosody,
          },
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
        statusBanner: 'Repair',
      };

    case 'DOCK_HOME':
      return {
        ...state,
        screen: 'L1_CATEGORIES',
        pageIndex: 0,
        focusIndex: 0,
        pendingConfirm: null,
        statusBanner: 'Home',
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
      pendingConfirm: action.connected ? state.pendingConfirm : null,
      pausedDisconnected: !action.connected,
      statusBanner: action.connected
        ? 'Connected — Resumed'
        : 'Disconnected — Paused',
    };
  }

  if (action.type === 'L4_GENERATION_START') {
    if (state.screen !== 'L4_EXTENDED') return state;
    return {
      ...state,
      l4Status: 'GENERATING',
      l4Notice: 'Generating L4 options...',
      statusBanner: 'Generating L4 options...',
    };
  }

  if (action.type === 'L4_GENERATION_RESOLVE') {
    if (state.screen !== 'L4_EXTENDED') return state;
    return {
      ...state,
      l4Candidates: action.candidates.slice(0, 3),
      l4Status: action.fallbackUsed ? 'FALLBACK_OFFLINE' : 'READY',
      l4Notice: action.notice,
      pageIndex: 0,
      focusIndex: 0,
      statusBanner: action.notice,
    };
  }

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

  if (action.type === 'OPEN_SETTINGS') {
    return {
      ...state,
      screen: 'SETTINGS_ROOT',
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      statusBanner: 'Settings',
    };
  }

  if (action.type === 'OPEN_REPAIR') {
    return {
      ...state,
      returnScreen: state.screen === 'REPAIR_VIEW' ? state.returnScreen : state.screen,
      screen: 'REPAIR_VIEW',
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      statusBanner: 'Repair',
    };
  }

  if (action.type === 'GO_HOME') {
    return {
      ...state,
      screen: 'L1_CATEGORIES',
      pageIndex: 0,
      focusIndex: 0,
      pendingConfirm: null,
      statusBanner: 'Home',
    };
  }

  if (action.type === 'SET_L4_MODE') {
    return {
      ...state,
      l4Mode: action.mode,
      l4Candidates: null,
      l4Status: 'IDLE',
      l4Notice: null,
      pageIndex: 0,
      focusIndex: 0,
      statusBanner: `L4 Mode · ${action.mode}`,
    };
  }

  // Strict Confirmation Modal Gate (Speak Now = 0, Cancel = 1 [default], Optional Mood Adjust = 2)
  if (state.pendingConfirm) {
    const pc = state.pendingConfirm;
    const personality = normalizeVoicePersonality(ctx.profile.voice);

    const regenerateSync = (currentPc: PendingConfirmation): AacState => {
      const nextRegenIdx = currentPc.regenIndex + 1;
      let nextBaseSpeech = currentPc.baseSpeech;
      let preMood: VoiceMood | undefined;
      let preInt: VoiceIntensity | undefined;

      if (currentPc.level === 'L4' && currentPc.sourcePhrase && ctx.llmAdapter) {
        const localizedSeed = localizePhrase(currentPc.sourcePhrase, currentPc.locale);
        const ai = ctx.aiSettings ?? DEFAULT_AI_SETTINGS;
        const cands = ctx.llmAdapter.expandSeed({
          seedPhrase: localizedSeed,
          mode: state.l4Mode,
          locale: currentPc.locale,
          explicitContext: ai.explicitContext,
          tone: ai.tone,
          mood: currentPc.mood,
          intensity: currentPc.intensity,
          personality,
          regenIndex: nextRegenIdx,
        });
        if (cands.length > 0) {
          const picked = cands[nextRegenIdx % cands.length];
          nextBaseSpeech = picked.speech;
          preMood = picked.mood;
          preInt = picked.intensity;
        }
      }

      const updated = buildPendingConfirm(ctx, state, {
        phraseId: currentPc.phraseId,
        label: currentPc.label,
        baseSpeech: nextBaseSpeech,
        locale: currentPc.locale,
        icon: currentPc.icon,
        level: currentPc.level,
        sourcePhrase: currentPc.sourcePhrase,
        isRepair: currentPc.isRepair,
        l4Slot: currentPc.l4Slot,
        moodOverride: currentPc.mood,
        intensityOverride: currentPc.intensity,
        preStyledMood: preMood,
        preStyledIntensity: preInt,
        regenIndex: nextRegenIdx,
        regenStatus: 'READY',
        reconfirmRequired: true,
        latencyMs: 0,
        adjusting: false,
        adjustFocus: 0,
        modalFocusIndex: 0,
      });

      return {
        ...state,
        pendingConfirm: updated,
        statusBanner:
          currentPc.locale === 'zh-Hans'
            ? '措辞已更新，请重新确认播报'
            : 'Wording regenerated — please reconfirm',
      };
    };

    if (action.type === 'REGENERATE_CONFIRM_WORDING') {
      return regenerateSync(pc);
    }

    if (action.type === 'REGENERATE_CONFIRM_START') {
      return {
        ...state,
        pendingConfirm: {
          ...pc,
          regenStatus: 'GENERATING',
          reconfirmRequired: true,
          adjusting: false,
          modalFocusIndex: 0,
          moodNotice:
            pc.locale === 'zh-Hans' ? '正在生成新措辞...' : 'Regenerating wording...',
        },
        statusBanner: 'Regenerating wording...',
      };
    }

    if (action.type === 'REGENERATE_CONFIRM_RESOLVE') {
      const updated = buildPendingConfirm(ctx, state, {
        phraseId: pc.phraseId,
        label: pc.label,
        baseSpeech: action.baseSpeech,
        locale: pc.locale,
        icon: pc.icon,
        level: pc.level,
        sourcePhrase: pc.sourcePhrase,
        isRepair: pc.isRepair,
        l4Slot: pc.l4Slot,
        moodOverride: pc.mood,
        intensityOverride: pc.intensity,
        preStyledMood: action.preStyledMood,
        preStyledIntensity: action.preStyledIntensity,
        regenIndex: pc.regenIndex,
        regenStatus: 'READY',
        reconfirmRequired: true,
        latencyMs: action.latencyMs,
        deduplicated: action.deduplicated,
        noticeOverride: action.notice ?? null,
        adjusting: false,
        adjustFocus: 0,
        modalFocusIndex: 0,
      });
      return {
        ...state,
        pendingConfirm: updated,
        statusBanner:
          pc.locale === 'zh-Hans'
            ? '措辞已更新，请重新确认播报'
            : 'Wording regenerated — please reconfirm',
      };
    }

    if (action.type === 'SET_CONFIRM_MOOD') {
      const updated = buildPendingConfirm(ctx, state, {
        phraseId: pc.phraseId,
        label: pc.label,
        baseSpeech: pc.baseSpeech,
        locale: pc.locale,
        icon: pc.icon,
        level: pc.level,
        sourcePhrase: pc.sourcePhrase,
        isRepair: pc.isRepair,
        l4Slot: pc.l4Slot,
        moodOverride: action.mood,
        intensityOverride: pc.intensity,
        preStyledMood: pc.preStyledMood,
        preStyledIntensity: pc.preStyledIntensity,
        regenIndex: pc.regenIndex,
        regenStatus: pc.regenStatus === 'GENERATING' ? 'READY' : pc.regenStatus,
        reconfirmRequired: pc.reconfirmRequired,
        adjusting: pc.adjusting,
        adjustFocus: pc.adjustFocus,
        modalFocusIndex: 0,
      });
      return {
        ...state,
        voiceSession: { mood: action.mood, intensity: pc.intensity },
        pendingConfirm: updated,
        statusBanner: `Mood · ${MOOD_LABELS[action.mood].en}`,
      };
    }

    if (action.type === 'SET_CONFIRM_INTENSITY') {
      const updated = buildPendingConfirm(ctx, state, {
        phraseId: pc.phraseId,
        label: pc.label,
        baseSpeech: pc.baseSpeech,
        locale: pc.locale,
        icon: pc.icon,
        level: pc.level,
        sourcePhrase: pc.sourcePhrase,
        isRepair: pc.isRepair,
        l4Slot: pc.l4Slot,
        moodOverride: pc.mood,
        intensityOverride: action.intensity,
        preStyledMood: pc.preStyledMood,
        preStyledIntensity: pc.preStyledIntensity,
        regenIndex: pc.regenIndex,
        regenStatus: pc.regenStatus === 'GENERATING' ? 'READY' : pc.regenStatus,
        reconfirmRequired: pc.reconfirmRequired,
        adjusting: pc.adjusting,
        adjustFocus: pc.adjustFocus,
        modalFocusIndex: 0,
      });
      return {
        ...state,
        voiceSession: { mood: pc.mood, intensity: action.intensity },
        pendingConfirm: updated,
        statusBanner: `Intensity · ${action.intensity}`,
      };
    }

    if (action.type === 'TOGGLE_CONFIRM_ADJUST') {
      return {
        ...state,
        pendingConfirm: {
          ...pc,
          adjusting: !pc.adjusting,
          adjustFocus: 0,
          modalFocusIndex: 0,
        },
      };
    }

    if (action.type === 'CONFIRM_MODAL_DIRECT') {
      if (!action.confirm) {
        return {
          ...state,
          pendingConfirm: null,
          statusBanner: 'Cancelled',
        };
      }
      if (pc.regenStatus === 'GENERATING') {
        return {
          ...state,
          statusBanner: 'Wait: regenerating wording before reconfirm',
        };
      }
      return commitUtterance(
        state,
        ctx,
        {
          phraseId: pc.phraseId,
          label: pc.label,
          speech: pc.speech,
          locale: pc.locale,
          level: pc.level,
          sourcePhrase: pc.sourcePhrase,
          isRepair: pc.isRepair,
          l4Slot: pc.l4Slot,
          voice: {
            mood: pc.mood,
            intensity: pc.intensity,
            prosody: pc.prosody,
          },
        },
        action.timestampMs
      );
    }

    if (action.type === 'NEXT' || action.type === 'PREVIOUS') {
      const delta = action.type === 'NEXT' ? 1 : -1;
      if (pc.adjusting) {
        // 5 adjust controls: 0 = Fav Mood, 1 = All 8 Moods, 2 = Intensity, 3 = Done (Speak Now), 4 = Regenerate Wording
        const nextAdj = (pc.adjustFocus + delta + 5) % 5;
        return {
          ...state,
          pendingConfirm: {
            ...pc,
            adjustFocus: nextAdj,
          },
        };
      }
      const nextModalIdx = ((pc.modalFocusIndex - delta + 3) % 3) as 0 | 1 | 2;
      return {
        ...state,
        pendingConfirm: {
          ...pc,
          modalFocusIndex: nextModalIdx,
        },
      };
    }

    if (action.type === 'SELECT') {
      if (pc.adjusting) {
        if (pc.adjustFocus === 0) {
          const favPool =
            personality.favouriteMoods.length > 0
              ? personality.favouriteMoods
              : ALL_VOICE_MOODS;
          const nextMood =
            favPool[(favPool.indexOf(pc.mood) + 1) % favPool.length];
          const updated = buildPendingConfirm(ctx, state, {
            phraseId: pc.phraseId,
            label: pc.label,
            baseSpeech: pc.baseSpeech,
            locale: pc.locale,
            icon: pc.icon,
            level: pc.level,
            sourcePhrase: pc.sourcePhrase,
            isRepair: pc.isRepair,
            l4Slot: pc.l4Slot,
            moodOverride: nextMood,
            intensityOverride: pc.intensity,
            preStyledMood: pc.preStyledMood,
            preStyledIntensity: pc.preStyledIntensity,
            regenIndex: pc.regenIndex,
            reconfirmRequired: pc.reconfirmRequired,
            adjusting: true,
            adjustFocus: 0,
            modalFocusIndex: 0,
          });
          return {
            ...state,
            voiceSession: { mood: nextMood, intensity: pc.intensity },
            pendingConfirm: updated,
            statusBanner: `Mood · ${MOOD_LABELS[nextMood].en}`,
          };
        }
        if (pc.adjustFocus === 1) {
          const nextMood =
            ALL_VOICE_MOODS[
              (ALL_VOICE_MOODS.indexOf(pc.mood) + 1) % ALL_VOICE_MOODS.length
            ];
          const updated = buildPendingConfirm(ctx, state, {
            phraseId: pc.phraseId,
            label: pc.label,
            baseSpeech: pc.baseSpeech,
            locale: pc.locale,
            icon: pc.icon,
            level: pc.level,
            sourcePhrase: pc.sourcePhrase,
            isRepair: pc.isRepair,
            l4Slot: pc.l4Slot,
            moodOverride: nextMood,
            intensityOverride: pc.intensity,
            preStyledMood: pc.preStyledMood,
            preStyledIntensity: pc.preStyledIntensity,
            regenIndex: pc.regenIndex,
            reconfirmRequired: pc.reconfirmRequired,
            adjusting: true,
            adjustFocus: 1,
            modalFocusIndex: 0,
          });
          return {
            ...state,
            voiceSession: { mood: nextMood, intensity: pc.intensity },
            pendingConfirm: updated,
            statusBanner: `Mood · ${MOOD_LABELS[nextMood].en}`,
          };
        }
        if (pc.adjustFocus === 2) {
          const nextInt =
            ALL_VOICE_INTENSITIES[
              (ALL_VOICE_INTENSITIES.indexOf(pc.intensity) + 1) %
                ALL_VOICE_INTENSITIES.length
            ];
          const updated = buildPendingConfirm(ctx, state, {
            phraseId: pc.phraseId,
            label: pc.label,
            baseSpeech: pc.baseSpeech,
            locale: pc.locale,
            icon: pc.icon,
            level: pc.level,
            sourcePhrase: pc.sourcePhrase,
            isRepair: pc.isRepair,
            l4Slot: pc.l4Slot,
            moodOverride: pc.mood,
            intensityOverride: nextInt,
            preStyledMood: pc.preStyledMood,
            preStyledIntensity: pc.preStyledIntensity,
            regenIndex: pc.regenIndex,
            reconfirmRequired: pc.reconfirmRequired,
            adjusting: true,
            adjustFocus: 2,
            modalFocusIndex: 0,
          });
          return {
            ...state,
            voiceSession: { mood: pc.mood, intensity: nextInt },
            pendingConfirm: updated,
            statusBanner: `Intensity · ${nextInt}`,
          };
        }
        if (pc.adjustFocus === 4) {
          return regenerateSync(pc);
        }
        // adjustFocus === 3 -> Done, return focus directly to Speak Now (0)
        return {
          ...state,
          pendingConfirm: {
            ...pc,
            adjusting: false,
            adjustFocus: 0,
            modalFocusIndex: 0,
          },
          statusBanner: 'Ready to Speak',
        };
      }

      if (pc.modalFocusIndex === 1) {
        return {
          ...state,
          pendingConfirm: null,
          statusBanner: 'Cancelled',
        };
      }
      if (pc.modalFocusIndex === 2) {
        return {
          ...state,
          pendingConfirm: {
            ...pc,
            adjusting: true,
            adjustFocus: 0,
          },
          statusBanner: 'Adjust Mood & Wording',
        };
      }
      if (pc.regenStatus === 'GENERATING') {
        return {
          ...state,
          statusBanner: 'Wait: regenerating wording before reconfirm',
        };
      }
      return commitUtterance(
        state,
        ctx,
        {
          phraseId: pc.phraseId,
          label: pc.label,
          speech: pc.speech,
          locale: pc.locale,
          level: pc.level,
          sourcePhrase: pc.sourcePhrase,
          isRepair: pc.isRepair,
          l4Slot: pc.l4Slot,
          voice: {
            mood: pc.mood,
            intensity: pc.intensity,
            prosody: pc.prosody,
          },
        },
        action.timestampMs
      );
    }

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
      statusBanner: targets[nextIdx].label,
    };
  }

  if (action.type === 'PREVIOUS') {
    const prevIdx = (safeFocus + len - 1) % len;
    return {
      ...state,
      focusIndex: prevIdx,
      activePhrase: syncActivePhraseOnFocus(state, targets, prevIdx),
      statusBanner: targets[prevIdx].label,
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
