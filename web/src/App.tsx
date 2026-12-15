import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getCategoryBlockKey,
} from './engine/aacEngine';
import { ReservedNoopHapticAdapter } from './engine/hapticAdapter';
import {
  ALL_KOKORO_VOICES,
  ALL_VOICE_INTENSITIES,
  ALL_VOICE_MOODS,
  normalizeVoicePersonality,
  resolveProfileVoiceId,
} from './engine/expressiveVoice';
import {
  DEVICE_SUPPORTED_LOCALES,
  getLanguageDescriptor,
  localizePhrase,
  tUi,
} from './engine/i18n';
import {
  createInitialArbiterState,
  evaluateInputPacket,
  setArbiterConnection,
} from './engine/inputFilter';
import {
  DEFAULT_AI_SETTINGS,
  generateL4CandidatesWithFallback,
  MockIntelligentL4Provider,
  OfflineStubLlmAdapter,
} from './engine/llmAdapter';
import {
  deriveGroundTruthReplayAnomaly,
  getDataProvenance,
} from './engine/emgReplay';
import {
  createTaskRun,
  isTaskCompletedByUtterance,
  redactPrivateSpeechText,
  RESEARCH_TASKS,
  ResearchEventRecord,
  ResearchEventType,
  ResearchTaskRun,
} from './engine/researchSession';
import { cancelSpeech, playEarcon, speakUtterance } from './engine/speech';
import {
  AacState,
  AccessibilityDisplayPrefs,
  AiExtensionSettings,
  ConnectionState,
  ControlMode,
  DataProvenance,
  EmgCalibrationConfig,
  FollowUpItem,
  InputArbiterState,
  InputSource,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4ContextTag,
  L4ProviderKind,
  L4StubTemplate,
  L4TonePreset,
  LanguagePreferences,
  LocaleCode,
  MuscleSignal,
  MuscleTalkConfigBundle,
  ResearchErrorAnnotation,
  TelemetryEvent,
  ThemeMode,
  UiLayout,
  UserProfile,
  WorkspaceMode,
} from './engine/types';
import { CoreS3Simulator } from './components/CoreS3Simulator';
import { EmgSignalBench } from './components/EmgSignalBench';
import {
  SettingsHierarchyPanel,
  L4TelemetryReadout,
} from './components/SettingsHierarchyPanel';
import { VocabularyEditor } from './components/VocabularyEditor';
import { LineIcon } from './illustrations/LineIcon';

const STORAGE_KEY = 'muscletalk-aac-state-v0.3.0';

type CompanionSection = 'settings' | 'vocabulary';

interface PersistedConfig {
  themeMode: ThemeMode;
  displayPrefs: AccessibilityDisplayPrefs;
  languages: LanguagePreferences;
  aiSettings: AiExtensionSettings;
  activeProfileId: string;
  profiles: UserProfile[];
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  l3Phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
  selectedVoiceURI: string;
}

const DEFAULT_DISPLAY_PREFS: AccessibilityDisplayPrefs = {
  presentation: 'SYMBOL_TEXT',
  highContrast: false,
  textScale: 1,
  reducedMotion: false,
};

function getDefaultConfig(): PersistedConfig {
  return {
    themeMode: 'dark',
    displayPrefs: { ...DEFAULT_DISPLAY_PREFS },
    languages: {
      uiLocale: 'en',
      commLocale: 'en',
      voiceLocale: 'en',
    },
    aiSettings: { ...DEFAULT_AI_SETTINGS },
    activeProfileId:
      (rawProfiles[2] as UserProfile)?.id ?? (rawProfiles[0] as UserProfile).id,
    profiles: structuredClone(rawProfiles) as UserProfile[],
    l1Categories: structuredClone(rawVocab.l1Categories) as L1Category[],
    l2Subcategories: structuredClone(rawVocab.l2Subcategories) as L2Subcategory[],
    l3Phrases: structuredClone(rawVocab.l3Phrases) as L3Phrase[],
    repairPhrases: structuredClone(rawVocab.repairPhrases) as FollowUpItem[],
    selectedVoiceURI: '',
  };
}

function loadPersistedConfig(): PersistedConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultConfig();
    const parsed = JSON.parse(raw) as Partial<PersistedConfig>;
    if (
      !Array.isArray(parsed.profiles) ||
      !Array.isArray(parsed.l3Phrases) ||
      !Array.isArray(parsed.l1Categories) ||
      !Array.isArray(parsed.l2Subcategories)
    ) {
      return getDefaultConfig();
    }
    return {
      themeMode: parsed.themeMode === 'light' ? 'light' : 'dark',
      displayPrefs: {
        ...DEFAULT_DISPLAY_PREFS,
        ...(parsed.displayPrefs ?? {}),
      },
      languages: parsed.languages ?? {
        uiLocale: 'en',
        commLocale: 'en',
        voiceLocale: 'en',
      },
      aiSettings: {
        ...DEFAULT_AI_SETTINGS,
        ...(parsed.aiSettings ?? {}),
      },
      activeProfileId: parsed.activeProfileId ?? rawProfiles[0].id,
      profiles: parsed.profiles.map((p) =>
        p.uiLayout === 'SINGLE_FOCUS' ? { ...p, uiLayout: 'INDUSTRIAL_LIST' as const } : p
      ),
      l1Categories: parsed.l1Categories,
      l2Subcategories: parsed.l2Subcategories,
      l3Phrases: parsed.l3Phrases,
      repairPhrases: Array.isArray(parsed.repairPhrases)
        ? parsed.repairPhrases
        : (structuredClone(rawVocab.repairPhrases) as FollowUpItem[]),
      selectedVoiceURI: parsed.selectedVoiceURI ?? '',
    };
  } catch {
    return getDefaultConfig();
  }
}

function cycleInArray<T>(arr: readonly T[], current: T): T {
  const idx = arr.indexOf(current);
  return arr[(idx + 1) % arr.length];
}

export const App: React.FC = () => {
  const [config, setConfig] = useState<PersistedConfig>(() => loadPersistedConfig());
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('COMMUNICATION');
  const [section, setSection] = useState<CompanionSection>('settings');
  const [scale15, setScale15] = useState<boolean>(false);

  const [aacState, setAacState] = useState<AacState>(() => createInitialAacState());
  const [arbiter, setArbiter] = useState<InputArbiterState>(() =>
    createInitialArbiterState(true, true)
  );
  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [scanProgressPct, setScanProgressPct] = useState<number>(0);
  // Session-memory gateway auth token (never written to localStorage or config bundles)
  const [gatewaySessionToken, setGatewaySessionToken] = useState<string>('');
  const [l4Readout, setL4Readout] = useState<L4TelemetryReadout>({
    requestCount: 0,
    dedupCount: 0,
    cancelledCount: 0,
    lastProvenance: 'OFFLINE',
    lastModelId: 'offline-templates-v0.5.2',
    lastLatencyMs: 0,
    totalInputChars: 0,
    totalOutputChars: 0,
    fallbackCount: 0,
  });

  const [participantId, setParticipantId] = useState<string>('P01');
  const [selectedTaskId, setSelectedTaskId] = useState<string>(RESEARCH_TASKS[0].id);
  const [activeRun, setActiveRun] = useState<ResearchTaskRun | null>(null);
  const [completedRuns, setCompletedRuns] = useState<ResearchTaskRun[]>([]);
  const [researchEvents, setResearchEvents] = useState<ResearchEventRecord[]>([]);

  const linkEpoch = useRef(0);
  const seqCounterRef = useRef<number>(1);
  const researchSeqRef = useRef<number>(1);
  const lastInputSourceRef = useRef<InputSource | 'SYSTEM'>('SIMULATED');
  const lastHandledSpeechSeqRef = useRef<number>(0);
  const lastHandledMutationSeqRef = useRef<number>(0);
  const lastHandledL4CancelSeqRef = useRef<number>(0);
  const prevHistoryLenRef = useRef<number>(0);

  const llmAdapter = useMemo(
    () =>
      new OfflineStubLlmAdapter(
        (rawVocab.l4Extension.offlineStubTemplates ?? []) as L4StubTemplate[]
      ),
    []
  );
  const mockL4Provider = useMemo(() => new MockIntelligentL4Provider(95), []);
  const hapticAdapter = useMemo(() => new ReservedNoopHapticAdapter(), []);

  const activeProfile = useMemo(
    () =>
      config.profiles.find((p) => p.id === config.activeProfileId) ??
      config.profiles[0],
    [config.profiles, config.activeProfileId]
  );

  const uiLoc = config.languages.uiLocale;
  const connectionState: ConnectionState = arbiter.connected
    ? 'SIMULATED'
    : 'DISCONNECTED';

  const dataCtx: AacDataContext = useMemo(
    () => ({
      l1Categories: config.l1Categories,
      l2Subcategories: config.l2Subcategories,
      l3Phrases: config.l3Phrases,
      repairPhrases: config.repairPhrases,
      profile: activeProfile,
      themeMode: config.themeMode,
      languages: config.languages,
      aiSettings: config.aiSettings,
      workspaceMode,
      llmAdapter,
    }),
    [config, activeProfile, workspaceMode, llmAdapter]
  );

  // Sync root data-theme, WCAG contrast, text scaling, reduced motion, and dir attribute
  useEffect(() => {
    const el = document.documentElement;
    el.setAttribute('data-theme', config.themeMode);
    el.setAttribute('data-contrast', config.displayPrefs.highContrast ? 'high' : 'standard');
    el.setAttribute(
      'data-reduced-motion',
      config.displayPrefs.reducedMotion ? 'true' : 'false'
    );
    el.style.setProperty('--ui-text-scale', String(config.displayPrefs.textScale));
    el.setAttribute('dir', getLanguageDescriptor(config.languages.uiLocale).dir);
  }, [config.themeMode, config.displayPrefs, config.languages.uiLocale]);

  // Persist preferences
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  // Apply on-device muscle-navigated Settings mutations
  useEffect(() => {
    if (
      aacState.mutationSeq <= lastHandledMutationSeqRef.current ||
      !aacState.pendingSettingMutation
    ) {
      return;
    }
    lastHandledMutationSeqRef.current = aacState.mutationSeq;
    const mut = aacState.pendingSettingMutation;

    setConfig((prev) => {
      const prof =
        prev.profiles.find((p) => p.id === prev.activeProfileId) ??
        prev.profiles[0];

      const updateProf = (patch: Partial<UserProfile>): PersistedConfig => ({
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === prof.id ? { ...p, ...patch } : p
        ),
      });

      switch (mut) {
        case 'TOGGLE_THEME':
          return {
            ...prev,
            themeMode: prev.themeMode === 'dark' ? 'light' : 'dark',
          };
        case 'CYCLE_LAYOUT': {
          const layouts: UiLayout[] = [
            'INDUSTRIAL_LIST',
            'CAROUSEL',
            'GRID_2X2',
          ];
          return updateProf({ uiLayout: cycleInArray(layouts, prof.uiLayout) });
        }
        case 'CYCLE_UI_LOCALE':
          return {
            ...prev,
            languages: {
              ...prev.languages,
              uiLocale: cycleInArray(
                DEVICE_SUPPORTED_LOCALES,
                prev.languages.uiLocale
              ),
            },
          };
        case 'CYCLE_COMM_LOCALE': {
          const nextComm = cycleInArray(
            DEVICE_SUPPORTED_LOCALES,
            prev.languages.commLocale
          );
          return {
            ...prev,
            languages: {
              ...prev.languages,
              commLocale: nextComm,
              voiceLocale: nextComm,
            },
          };
        }
        case 'CYCLE_VOICE_LOCALE':
          return {
            ...prev,
            languages: {
              ...prev.languages,
              voiceLocale: cycleInArray(
                DEVICE_SUPPORTED_LOCALES,
                prev.languages.voiceLocale
              ),
            },
          };
        case 'CYCLE_CONTROL_MODE': {
          const modes: ControlMode[] = [
            'BINARY_SCAN',
            'TWO_COMMAND',
            'DIRECTIONAL',
          ];
          const nextMode = cycleInArray(modes, prof.controlMode);
          const bindings: UserProfile['bindings'] =
            nextMode === 'BINARY_SCAN'
              ? { CLENCH: 'SELECT', CLOSE: 'SELECT', SWITCH: 'SELECT', REST: 'IDLE' }
              : nextMode === 'TWO_COMMAND'
                ? { CLENCH: 'SELECT', CLOSE: 'SELECT', OPEN: 'NEXT', REST: 'IDLE' }
                : {
                    CLENCH: 'SELECT',
                    CLOSE: 'SELECT',
                    OPEN: 'BACK',
                    LEFT: 'PREVIOUS',
                    RIGHT: 'NEXT',
                    REST: 'IDLE',
                  };
          return updateProf({ controlMode: nextMode, bindings });
        }
        case 'CYCLE_SCAN_SPEED': {
          const speeds = [1200, 1600, 2000, 2600];
          return updateProf({
            scanIntervalMs: cycleInArray(speeds, prof.scanIntervalMs),
          });
        }
        case 'TOGGLE_CONFIRM':
          return updateProf({
            explicitConfirmation: !prof.explicitConfirmation,
          });
        case 'TOGGLE_EARCONS':
          return updateProf({ audioEarcons: !prof.audioEarcons });
        case 'TOGGLE_REST_REARM':
          return updateProf({
            requireRestBetweenActions: !prof.requireRestBetweenActions,
          });
        case 'TOGGLE_L4_ENABLED':
          return {
            ...prev,
            aiSettings: {
              ...prev.aiSettings,
              enabled: !prev.aiSettings.enabled,
            },
          };
        case 'CYCLE_L4_PROVIDER': {
          // On-device muscle cycling stays strictly between safe offline/mock providers (no accidental gateway switch)
          const safeProviders: L4ProviderKind[] = ['OFFLINE_TEMPLATES', 'MOCK_LOCAL'];
          return {
            ...prev,
            aiSettings: {
              ...prev.aiSettings,
              provider: cycleInArray(safeProviders, prev.aiSettings.provider),
            },
          };
        }
        case 'CYCLE_L4_TONE': {
          const tones: L4TonePreset[] = [
            'NATURAL',
            'WARM_POLITE',
            'DIRECT_CONCISE',
            'PATIENT_PACE',
          ];
          return {
            ...prev,
            aiSettings: {
              ...prev.aiSettings,
              tone: cycleInArray(tones, prev.aiSettings.tone),
            },
          };
        }
        case 'CYCLE_L4_CONTEXT': {
          const ctxs: L4ContextTag[] = [
            'NONE',
            'FAMILY_PARTNER',
            'CLINICIAN_CARE',
            'PUBLIC_SERVICE',
            'QUIET_FATIGUED',
          ];
          return {
            ...prev,
            aiSettings: {
              ...prev.aiSettings,
              explicitContext: cycleInArray(ctxs, prev.aiSettings.explicitContext),
            },
          };
        }
        case 'CYCLE_L4_MODE':
          return prev;
        case 'CYCLE_VOICE_IDENTITY': {
          const vp = normalizeVoicePersonality(prof.voice);
          const isZh = prev.languages.voiceLocale === 'zh-Hans';
          const current = resolveProfileVoiceId(vp, prev.languages.voiceLocale);
          const nextVoice = cycleInArray(ALL_KOKORO_VOICES, current);
          return updateProf({
            voice: {
              ...vp,
              voiceId: nextVoice,
              ...(isZh ? { zhVoiceId: nextVoice } : { enVoiceId: nextVoice }),
            },
          });
        }
        case 'CYCLE_VOICE_MOOD': {
          const vp = normalizeVoicePersonality(prof.voice);
          return updateProf({
            voice: {
              ...vp,
              defaultMood: cycleInArray(ALL_VOICE_MOODS, vp.defaultMood),
            },
          });
        }
        case 'CYCLE_VOICE_INTENSITY': {
          const vp = normalizeVoicePersonality(prof.voice);
          return updateProf({
            voice: {
              ...vp,
              defaultIntensity: cycleInArray(ALL_VOICE_INTENSITIES, vp.defaultIntensity),
            },
          });
        }
        case 'TOGGLE_VOICE_RESET': {
          const vp = normalizeVoicePersonality(prof.voice);
          return updateProf({
            voice: {
              ...vp,
              resetMoodAfterSpeech: !vp.resetMoodAfterSpeech,
            },
          });
        }
      }
    });
  }, [aacState.mutationSeq, aacState.pendingSettingMutation]);

  // Speak committed utterances cleanly; silence TTS on Undo & log research task completion
  // Undo logs INTENTIONAL_CANCEL only — never infers an EMG false activation or classification error.
  useEffect(() => {
    if (aacState.utteranceHistory.length < prevHistoryLenRef.current) {
      cancelSpeech();
      if (activeRun && !activeRun.completed) {
        const now = Date.now();
        setActiveRun((prev) =>
          prev ? { ...prev, intentionalCancelCount: prev.intentionalCancelCount + 1 } : prev
        );
        setResearchEvents((prev) => [
          ...prev,
          {
            seq: researchSeqRef.current++,
            timestampMs: now,
            timestampIso: new Date(now).toISOString(),
            elapsedMs: now - activeRun.startedAtMs,
            taskId: activeRun.taskId,
            participantId: activeRun.participantId,
            datasetLabel: activeRun.datasetLabel,
            controlMode: activeProfile.controlMode,
            uiLayout: activeProfile.uiLayout,
            commLocale: config.languages.commLocale,
            eventType: 'INTENTIONAL_CANCEL',
            source: lastInputSourceRef.current,
            provenance: getDataProvenance(lastInputSourceRef.current),
            signal: 'UNDO_UTTERANCE',
            screen: aacState.screen,
            detail: 'Utterance undone (recorded as intentional cancel; not inferred as EMG error)',
          },
        ]);
      }
    }
    prevHistoryLenRef.current = aacState.utteranceHistory.length;

    if (
      aacState.speechEventSeq <= lastHandledSpeechSeqRef.current ||
      !aacState.lastSpoken
    ) {
      return;
    }
    lastHandledSpeechSeqRef.current = aacState.speechEventSeq;
    const spoken = aacState.lastSpoken;
    hapticAdapter.trigger('CONFIRM');
    if (activeProfile.audioEarcons) {
      playEarcon('CONFIRM');
    }
    speakUtterance(spoken.speech, {
      phraseId: spoken.level === 'L4' ? undefined : spoken.phraseId,
      personality: activeProfile.voice,
      mood: spoken.voice?.mood,
      intensity: spoken.voice?.intensity,
      rate: spoken.voice?.prosody.rate ?? activeProfile.speechRate,
      pitch: spoken.voice?.prosody.pitch ?? activeProfile.speechPitch,
      volume: spoken.voice?.prosody.volume ?? 0.9,
      voiceURI: config.selectedVoiceURI,
      voiceLocale: spoken.locale ?? config.languages.voiceLocale,
    });

    if (activeRun && !activeRun.completed) {
      const now = Date.now();
      const matchedPhrase = config.l3Phrases.find((p) => p.id === spoken.phraseId);
      const taskDef = RESEARCH_TASKS.find((t) => t.id === activeRun.taskId);
      const done = taskDef
        ? isTaskCompletedByUtterance(
            taskDef,
            spoken.phraseId,
            matchedPhrase?.l2Id,
            Boolean(spoken.isRepair)
          )
        : false;
      const prov = getDataProvenance(lastInputSourceRef.current);
      const allowPrivate = config.aiSettings.privacyLogCandidateText;
      const redactedSpeech = redactPrivateSpeechText(spoken.speech, allowPrivate);

      setResearchEvents((prev) => {
        const next: ResearchEventRecord[] = [
          ...prev,
          {
            seq: researchSeqRef.current++,
            timestampMs: now,
            timestampIso: new Date(now).toISOString(),
            elapsedMs: now - activeRun.startedAtMs,
            taskId: activeRun.taskId,
            participantId: activeRun.participantId,
            datasetLabel: activeRun.datasetLabel,
            controlMode: activeProfile.controlMode,
            uiLayout: activeProfile.uiLayout,
            commLocale: config.languages.commLocale,
            eventType: 'UTTERANCE_SPOKEN',
            source: lastInputSourceRef.current,
            provenance: prov,
            signal: spoken.phraseId,
            l4Slot: spoken.l4Slot,
            screen: aacState.screen,
            detail: redactedSpeech,
          },
        ];
        if (spoken.l4Slot) {
          next.push({
            seq: researchSeqRef.current++,
            timestampMs: now,
            timestampIso: new Date(now).toISOString(),
            elapsedMs: now - activeRun.startedAtMs,
            taskId: activeRun.taskId,
            participantId: activeRun.participantId,
            datasetLabel: activeRun.datasetLabel,
            controlMode: activeProfile.controlMode,
            uiLayout: activeProfile.uiLayout,
            commLocale: config.languages.commLocale,
            eventType: 'L4_SELECTION',
            source: lastInputSourceRef.current,
            provenance: prov,
            signal: spoken.l4Slot,
            l4Slot: spoken.l4Slot,
            screen: aacState.screen,
            detail: `L4 slot=${spoken.l4Slot} text=${redactedSpeech}`,
          });
        }
        if (done) {
          next.push({
            seq: researchSeqRef.current++,
            timestampMs: now,
            timestampIso: new Date(now).toISOString(),
            elapsedMs: now - activeRun.startedAtMs,
            taskId: activeRun.taskId,
            participantId: activeRun.participantId,
            datasetLabel: activeRun.datasetLabel,
            controlMode: activeProfile.controlMode,
            uiLayout: activeProfile.uiLayout,
            commLocale: config.languages.commLocale,
            eventType: 'TASK_COMPLETE',
            source: 'SYSTEM',
            provenance: prov,
            signal: 'COMPLETE',
            screen: aacState.screen,
            detail: `Completed in ${now - activeRun.startedAtMs} ms`,
          });
        }
        return next;
      });

      const isL4Cand =
        spoken.l4Slot === 'CANDIDATE_1' ||
        spoken.l4Slot === 'CANDIDATE_2' ||
        spoken.l4Slot === 'CANDIDATE_3';
      const isL4Orig = spoken.l4Slot === 'ORIGINAL_FALLBACK';

      const updatedRun: ResearchTaskRun = {
        ...activeRun,
        utteranceCount: activeRun.utteranceCount + 1,
        l4CandidateSelectedCount:
          activeRun.l4CandidateSelectedCount + (isL4Cand ? 1 : 0),
        l4OriginalFallbackCount:
          activeRun.l4OriginalFallbackCount + (isL4Orig ? 1 : 0),
        completed: done,
        completedAtMs: done ? now : null,
        completionTimeMs: done ? now - activeRun.startedAtMs : null,
      };
      setActiveRun(updatedRun);
      if (done) {
        setCompletedRuns((prev) => [...prev, updatedRun]);
      }
    }
  }, [
    aacState.speechEventSeq,
    aacState.lastSpoken,
    aacState.utteranceHistory.length,
    aacState.screen,
    activeProfile,
    activeRun,
    config.selectedVoiceURI,
    config.languages.voiceLocale,
    config.languages.commLocale,
    config.aiSettings.privacyLogCandidateText,
    config.l3Phrases,
    hapticAdapter,
  ]);

  // Log explicit L4 cancellations with privacy-by-default redaction
  useEffect(() => {
    if (aacState.l4CancelSeq <= lastHandledL4CancelSeqRef.current) return;
    lastHandledL4CancelSeqRef.current = aacState.l4CancelSeq;
    const now = Date.now();
    setResearchEvents((prev) =>
      [
        ...prev,
        {
          seq: researchSeqRef.current++,
          timestampMs: now,
          timestampIso: new Date(now).toISOString(),
          elapsedMs: activeRun ? now - activeRun.startedAtMs : 0,
          taskId: activeRun?.taskId ?? 'free-session',
          participantId: activeRun?.participantId ?? (participantId.trim() || 'P01'),
          datasetLabel: activeRun?.datasetLabel ?? 'INTERACTIVE_SIM',
          controlMode: activeProfile.controlMode,
          uiLayout: activeProfile.uiLayout,
          commLocale: config.languages.commLocale,
          eventType: 'L4_SELECTION' as const,
          source: lastInputSourceRef.current,
          provenance: getDataProvenance(lastInputSourceRef.current),
          signal: 'CANCELLED',
          l4Slot: 'CANCELLED',
          screen: aacState.screen,
          detail: 'L4 cancelled -> returned to L3 without speaking',
        },
      ].slice(-500)
    );
  }, [
    aacState.l4CancelSeq,
    aacState.screen,
    activeRun,
    participantId,
    activeProfile.controlMode,
    activeProfile.uiLayout,
    config.languages.commLocale,
  ]);

  // Orchestrate L4 Extended candidate generation (offline templates, mock local AI, or loopback gateway)
  useEffect(() => {
    if (
      aacState.screen !== 'L4_EXTENDED' ||
      !aacState.activePhrase ||
      aacState.l4Status !== 'IDLE'
    ) {
      return;
    }

    const abortCtrl = new AbortController();
    const commLoc = config.languages.commLocale;
    const localizedSeed = localizePhrase(aacState.activePhrase, commLoc);
    const explicitFragIds = aacState.l4Fragments
      .filter((fid) => fid !== localizedSeed.id)
      .slice(0, 2);
    const fallbackRecentIds =
      explicitFragIds.length === 0 && config.aiSettings.combineRecentL3Count === 2
        ? aacState.utteranceHistory
            .filter((u) => u.level === 'L3' && u.phraseId !== localizedSeed.id)
            .slice(-1)
            .map((u) => u.phraseId)
        : [];
    const companionIds =
      explicitFragIds.length > 0 ? explicitFragIds : fallbackRecentIds;
    const companionPhrases = companionIds
      .map((id) => config.l3Phrases.find((p) => p.id === id))
      .filter((p): p is L3Phrase => Boolean(p))
      .map((p) => localizePhrase(p, commLoc));
    const effectiveMode =
      aacState.l4Mode === 'REPHRASE' && companionPhrases.length > 0
        ? 'COMPOSE'
        : aacState.l4Mode;
    const personality = normalizeVoicePersonality(activeProfile.voice);
    const activeMood = aacState.voiceSession?.mood ?? personality.defaultMood;
    const activeIntensity =
      aacState.voiceSession?.intensity ?? personality.defaultIntensity;

    if (config.aiSettings.provider !== 'OFFLINE_TEMPLATES') {
      setAacState((prev) => aacReducer(prev, { type: 'L4_GENERATION_START' }, dataCtx));
    }

    generateL4CandidatesWithFallback({
      request: {
        seedPhrase: localizedSeed,
        companionPhrases,
        mode: effectiveMode,
        locale: commLoc,
        explicitContext: config.aiSettings.explicitContext,
        tone: config.aiSettings.tone,
        mood: activeMood,
        intensity: activeIntensity,
        personality,
        recentUtterances: aacState.utteranceHistory.slice(-3).map((u) => u.speech),
      },
      settings: config.aiSettings,
      sessionToken: gatewaySessionToken,
      offlineAdapter: llmAdapter,
      mockProvider: mockL4Provider,
      signal: abortCtrl.signal,
    }).then((outcome) => {
      if (abortCtrl.signal.aborted || outcome.cancelled) {
        setL4Readout((prev) => ({
          ...prev,
          cancelledCount: (prev.cancelledCount ?? 0) + 1,
        }));
        return;
      }
      setL4Readout((prev) => ({
        requestCount: prev.requestCount + 1,
        dedupCount: (prev.dedupCount ?? 0) + (outcome.deduplicated ? 1 : 0),
        cancelledCount: prev.cancelledCount ?? 0,
        lastProvenance: outcome.provenance,
        lastModelId: outcome.modelId,
        lastLatencyMs: outcome.latencyMs,
        totalInputChars: prev.totalInputChars + outcome.usage.inputChars,
        totalOutputChars: prev.totalOutputChars + outcome.usage.outputChars,
        fallbackCount: prev.fallbackCount + (outcome.fallbackUsed ? 1 : 0),
      }));
      setAacState((prev) =>
        aacReducer(
          prev,
          {
            type: 'L4_GENERATION_RESOLVE',
            candidates: outcome.candidates,
            fallbackUsed: outcome.fallbackUsed,
            notice: outcome.notice,
          },
          dataCtx
        )
      );

      const now = Date.now();
      const allowPrivate = config.aiSettings.privacyLogCandidateText;
      const previewDetail = allowPrivate
        ? outcome.candidates.map((c) => c.speech).join(' | ')
        : '[REDACTED_PRIVATE_TEXT]';

      setResearchEvents((prev) =>
        [
          ...prev,
          {
            seq: researchSeqRef.current++,
            timestampMs: now,
            timestampIso: new Date(now).toISOString(),
            elapsedMs: activeRun ? now - activeRun.startedAtMs : 0,
            taskId: activeRun?.taskId ?? 'free-session',
            participantId: activeRun?.participantId ?? (participantId.trim() || 'P01'),
            datasetLabel: activeRun?.datasetLabel ?? 'INTERACTIVE_SIM',
            controlMode: activeProfile.controlMode,
            uiLayout: activeProfile.uiLayout,
            commLocale: commLoc,
            eventType: 'L4_GENERATED' as const,
            source: 'SYSTEM' as const,
            provenance: 'SIMULATED' as const,
            signal: outcome.providerUsed,
            l4LatencyMs: outcome.latencyMs,
            l4Provider: outcome.providerUsed,
            screen: 'L4_EXTENDED',
            detail: `provenance=${outcome.provenance} provider=${outcome.providerUsed} model=${outcome.modelId} mode=${effectiveMode} latency=${outcome.latencyMs}ms fallback=${outcome.fallbackUsed} candidates=${outcome.candidates.length} text=${previewDetail}`,
          },
        ].slice(-500)
      );

      if (activeRun && !activeRun.completed) {
        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                l4GenerationCount: prev.l4GenerationCount + 1,
                l4TotalLatencyMs: prev.l4TotalLatencyMs + outcome.latencyMs,
                l4FallbackCount:
                  prev.l4FallbackCount + (outcome.fallbackUsed ? 1 : 0),
              }
            : prev
        );
      }
    });

    return () => {
      abortCtrl.abort();
    };
  }, [
    aacState.screen,
    aacState.activePhrase,
    aacState.l4Status,
    aacState.l4Mode,
    aacState.l4Fragments,
    aacState.voiceSession,
    aacState.utteranceHistory,
    config.aiSettings,
    gatewaySessionToken,
    config.languages.commLocale,
    config.l3Phrases,
    dataCtx,
    llmAdapter,
    mockL4Provider,
    activeRun,
    participantId,
    activeProfile,
  ]);

  // Async Confirm Speech wording regeneration (with AbortController cancellation & mandatory reconfirmation)
  const lastHandledConfirmRegenRef = useRef<number>(0);
  useEffect(() => {
    const pc = aacState.pendingConfirm;
    if (!pc) {
      lastHandledConfirmRegenRef.current = 0;
      return;
    }
    if (
      pc.regenIndex === 0 ||
      pc.regenIndex <= lastHandledConfirmRegenRef.current ||
      config.aiSettings.provider === 'OFFLINE_TEMPLATES' ||
      !pc.sourcePhrase
    ) {
      lastHandledConfirmRegenRef.current = pc.regenIndex;
      return;
    }
    lastHandledConfirmRegenRef.current = pc.regenIndex;

    const abortCtrl = new AbortController();
    const personality = normalizeVoicePersonality(activeProfile.voice);
    const localizedSeed = localizePhrase(pc.sourcePhrase, pc.locale);

    setAacState((prev) => aacReducer(prev, { type: 'REGENERATE_CONFIRM_START' }, dataCtx));

    generateL4CandidatesWithFallback({
      request: {
        seedPhrase: localizedSeed,
        mode: aacState.l4Mode,
        locale: pc.locale,
        explicitContext: config.aiSettings.explicitContext,
        tone: config.aiSettings.tone,
        mood: pc.mood,
        intensity: pc.intensity,
        personality,
        regenIndex: pc.regenIndex,
      },
      settings: config.aiSettings,
      sessionToken: gatewaySessionToken,
      offlineAdapter: llmAdapter,
      mockProvider: mockL4Provider,
      signal: abortCtrl.signal,
    }).then((outcome) => {
      if (abortCtrl.signal.aborted || outcome.cancelled) return;
      const picked = outcome.candidates[pc.regenIndex % Math.max(1, outcome.candidates.length)];
      if (!picked) return;
      setAacState((prev) =>
        aacReducer(
          prev,
          {
            type: 'REGENERATE_CONFIRM_RESOLVE',
            baseSpeech: picked.speech,
            preStyledMood: picked.mood,
            preStyledIntensity: picked.intensity,
            latencyMs: outcome.latencyMs,
            deduplicated: outcome.deduplicated,
            notice: outcome.notice,
          },
          dataCtx
        )
      );
    });

    return () => {
      abortCtrl.abort();
    };
  }, [
    aacState.pendingConfirm?.regenIndex,
    aacState.pendingConfirm?.phraseId,
    aacState.l4Mode,
    activeProfile.voice,
    config.aiSettings,
    gatewaySessionToken,
    dataCtx,
    llmAdapter,
    mockL4Provider,
  ]);

  // Binary Auto-Scanning Timer
  useEffect(() => {
    if (
      activeProfile.controlMode !== 'BINARY_SCAN' ||
      aacState.pausedDisconnected
    ) {
      setScanProgressPct(0);
      return;
    }

    const intervalMs = Math.max(600, activeProfile.scanIntervalMs);
    let startedAt = performance.now();

    const tickId = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      if (elapsed >= intervalMs) {
        startedAt = performance.now();
        setScanProgressPct(0);
        setAacState((prev) => aacReducer(prev, { type: 'NEXT' }, dataCtx));
        if (activeProfile.audioEarcons) {
          playEarcon('NEXT');
        }
      } else {
        setScanProgressPct((elapsed / intervalMs) * 100);
      }
    }, 60);

    return () => window.clearInterval(tickId);
  }, [
    activeProfile.controlMode,
    activeProfile.scanIntervalMs,
    activeProfile.audioEarcons,
    aacState.pausedDisconnected,
    aacState.screen,
    aacState.focusIndex,
    aacState.pendingConfirm,
    dataCtx,
  ]);

  const appendTelemetry = useCallback((entry: Omit<TelemetryEvent, 'id'>) => {
    setTelemetry((prev) =>
      [
        {
          ...entry,
          id: `${entry.timestampMs}-${Math.random().toString(36).slice(2, 7)}`,
        },
        ...prev,
      ].slice(0, 35)
    );
  }, []);

  const appendResearchEvent = useCallback(
    (params: {
      eventType: ResearchEventType;
      source: InputSource | 'SYSTEM';
      provenance?: DataProvenance;
      signal: string;
      intendedSignal?: string;
      datasetLabel?: string;
      confidence?: number;
      rmsMv?: number;
      detail: string;
      nowMs?: number;
    }) => {
      const now = params.nowMs ?? Date.now();
      const prov = params.provenance ?? getDataProvenance(params.source);
      const taskId = activeRun?.taskId ?? 'free-session';
      const elapsedMs = activeRun ? now - activeRun.startedAtMs : 0;
      const datasetLabel =
        params.datasetLabel ?? activeRun?.datasetLabel ?? 'INTERACTIVE_SIM';

      setResearchEvents((prev) =>
        [
          ...prev,
          {
            seq: researchSeqRef.current++,
            timestampMs: now,
            timestampIso: new Date(now).toISOString(),
            elapsedMs,
            taskId,
            participantId: activeRun?.participantId ?? (participantId.trim() || 'P01'),
            datasetLabel,
            controlMode: activeProfile.controlMode,
            uiLayout: activeProfile.uiLayout,
            commLocale: config.languages.commLocale,
            eventType: params.eventType,
            source: params.source,
            provenance: prov,
            signal: params.signal,
            intendedSignal: params.intendedSignal,
            confidence: params.confidence,
            rmsMv: params.rmsMv,
            screen: aacState.screen,
            detail: params.detail,
          },
        ].slice(-500)
      );

      if (activeRun && !activeRun.completed) {
        setActiveRun((prev) => {
          if (!prev || prev.completed) return prev;
          const isAct = params.eventType === 'INPUT_ACCEPTED' && params.signal !== 'REST';
          const isRej = params.eventType === 'INPUT_REJECTED';
          const isFalse = params.eventType === 'FALSE_ACTIVATION';
          const isClassErr = params.eventType === 'CLASSIFICATION_ERROR';
          const isSelErr = params.eventType === 'SELECTION_ERROR';
          const isCancel = params.eventType === 'INTENTIONAL_CANCEL';
          const countStream =
            params.eventType === 'INPUT_ACCEPTED' || params.eventType === 'INPUT_REJECTED';
          return {
            ...prev,
            datasetLabel: params.datasetLabel ?? prev.datasetLabel,
            activationCount: prev.activationCount + (isAct ? 1 : 0),
            rejectedInputCount: prev.rejectedInputCount + (isRej ? 1 : 0),
            falseActivationCount: prev.falseActivationCount + (isFalse ? 1 : 0),
            classificationErrorCount:
              prev.classificationErrorCount + (isClassErr ? 1 : 0),
            selectionErrorCount: prev.selectionErrorCount + (isSelErr ? 1 : 0),
            intentionalCancelCount:
              prev.intentionalCancelCount + (isCancel ? 1 : 0),
            simulatedCount:
              prev.simulatedCount + (countStream && prov === 'SIMULATED' ? 1 : 0),
            measuredCount:
              prev.measuredCount + (countStream && prov === 'MEASURED' ? 1 : 0),
            touchCount:
              prev.touchCount + (countStream && prov === 'TOUCH' ? 1 : 0),
          };
        });
      }
    },
    [
      activeRun,
      participantId,
      activeProfile.controlMode,
      activeProfile.uiLayout,
      config.languages.commLocale,
      aacState.screen,
    ]
  );

  const handleSendPacket = useCallback(
    (
      signal: MuscleSignal,
      confidence: number | undefined,
      options?: {
        forceDuplicateSeq?: boolean;
        autoRestAfterMs?: number;
        sourceOverride?: InputSource;
        rmsMv?: number;
        intendedSignal?: MuscleSignal | 'NONE';
        annotation?: ResearchErrorAnnotation;
        datasetLabel?: string;
      }
    ) => {
      const now = Date.now();
      const seq = options?.forceDuplicateSeq
        ? (seqCounterRef.current - 1) & 0xffff
        : seqCounterRef.current++ & 0xffff;
      const pktSource: InputSource = options?.sourceOverride ?? 'SIMULATED';
      const prov = getDataProvenance(pktSource);
      lastInputSourceRef.current = pktSource;

      setArbiter((prevArbiter) => {
        const evalRes = evaluateInputPacket(
          prevArbiter,
          {
            signal,
            confidence,
            seq,
            timestampMs: now,
            source: pktSource,
          },
          activeProfile
        );

        appendTelemetry({
          timestampMs: now,
          source: pktSource,
          provenance: prov,
          signal: `#${seq} ${signal}`,
          confidence,
          rmsMv: options?.rmsMv,
          accepted: evalRes.accepted,
          outcome: evalRes.accepted
            ? `→ ${evalRes.command}`
            : `REJECTED: ${evalRes.reason}`,
        });

        appendResearchEvent({
          eventType: evalRes.accepted ? 'INPUT_ACCEPTED' : 'INPUT_REJECTED',
          source: pktSource,
          provenance: prov,
          signal,
          intendedSignal: options?.intendedSignal,
          datasetLabel: options?.datasetLabel,
          confidence,
          rmsMv: options?.rmsMv,
          detail: evalRes.accepted
            ? `Mapped to ${evalRes.command}`
            : `Rejected: ${evalRes.reason}`,
          nowMs: now,
        });

        const gtAnomaly = deriveGroundTruthReplayAnomaly(
          {
            signal,
            intendedSignal: options?.intendedSignal,
            annotation: options?.annotation,
          },
          evalRes.accepted
        );
        if (gtAnomaly) {
          appendResearchEvent({
            eventType: gtAnomaly,
            source: pktSource,
            provenance: prov,
            signal,
            intendedSignal: options?.intendedSignal,
            datasetLabel: options?.datasetLabel,
            confidence,
            rmsMv: options?.rmsMv,
            detail: `Ground-truth replay annotation: ${gtAnomaly} (intended=${options?.intendedSignal ?? 'n/a'}, actual=${signal})`,
            nowMs: now,
          });
        }

        if (!evalRes.accepted) {
          hapticAdapter.trigger('REJECT', now);
          if (activeProfile.audioEarcons) playEarcon('REJECT');
          return evalRes.nextArbiter;
        }

        if (evalRes.command === 'NEXT') {
          hapticAdapter.trigger('TICK', now);
          if (activeProfile.audioEarcons) playEarcon('NEXT');
          setAacState((prev) => aacReducer(prev, { type: 'NEXT' }, dataCtx));
        } else if (evalRes.command === 'PREVIOUS') {
          hapticAdapter.trigger('TICK', now);
          if (activeProfile.audioEarcons) playEarcon('PREVIOUS');
          setAacState((prev) => aacReducer(prev, { type: 'PREVIOUS' }, dataCtx));
        } else if (evalRes.command === 'BACK') {
          hapticAdapter.trigger('TICK', now);
          if (activeProfile.audioEarcons) playEarcon('PREVIOUS');
          setAacState((prev) => aacReducer(prev, { type: 'BACK' }, dataCtx));
        } else if (evalRes.command === 'SELECT') {
          hapticAdapter.trigger('SELECT', now);
          if (activeProfile.audioEarcons) playEarcon('SELECT');
          if (aacState.pendingConfirm?.modalFocusIndex === 1) {
            appendResearchEvent({
              eventType: 'INTENTIONAL_CANCEL',
              source: pktSource,
              provenance: prov,
              signal: 'CANCEL_MODAL',
              datasetLabel: options?.datasetLabel,
              detail: 'Confirmation modal cancelled via SELECT on Cancel (not inferred as EMG error)',
              nowMs: now,
            });
          }
          setAacState((prev) =>
            aacReducer(prev, { type: 'SELECT', timestampMs: now }, dataCtx)
          );
        } else if (evalRes.command === 'IDLE') {
          setAacState((prev) => aacReducer(prev, { type: 'IDLE' }, dataCtx));
        }

        if (options?.autoRestAfterMs && signal !== 'REST') {
          const epoch = linkEpoch.current;
          window.setTimeout(() => {
            if (epoch !== linkEpoch.current) return;
            setArbiter((laterArb) => {
              const restEval = evaluateInputPacket(
                laterArb,
                {
                  signal: 'REST',
                  confidence: 0.99,
                  seq: seqCounterRef.current++ & 0xffff,
                  timestampMs: Date.now(),
                  source: 'SIMULATED',
                },
                activeProfile
              );
              return restEval.nextArbiter;
            });
          }, options.autoRestAfterMs);
        }

        return evalRes.nextArbiter;
      });
    },
    [aacState.pendingConfirm, activeProfile, appendTelemetry, appendResearchEvent, dataCtx, hapticAdapter]
  );

  // Intuitive keyboard simulation: ArrowUp/ArrowLeft = PREVIOUS, ArrowDown/ArrowRight = NEXT, Enter/C = CLENCH, Esc = BACK, Space = REST
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'c' || e.key === 'C' || e.key === 'Enter') {
        e.preventDefault();
        handleSendPacket('CLENCH', 0.9, { autoRestAfterMs: 110 });
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        if (activeProfile.controlMode === 'DIRECTIONAL') {
          handleSendPacket('RIGHT', 0.9, { autoRestAfterMs: 110 });
        } else if (activeProfile.controlMode === 'TWO_COMMAND') {
          handleSendPacket('OPEN', 0.9, { autoRestAfterMs: 110 });
        } else {
          if (activeProfile.audioEarcons) playEarcon('NEXT');
          setAacState((prev) => aacReducer(prev, { type: 'NEXT' }, dataCtx));
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (activeProfile.controlMode === 'DIRECTIONAL') {
          handleSendPacket('LEFT', 0.9, { autoRestAfterMs: 110 });
        } else {
          if (activeProfile.audioEarcons) playEarcon('PREVIOUS');
          setAacState((prev) => aacReducer(prev, { type: 'PREVIOUS' }, dataCtx));
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setAacState((prev) => aacReducer(prev, { type: 'BACK' }, dataCtx));
      } else if (e.key === ' ') {
        e.preventDefault();
        handleSendPacket('REST', 0.99);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProfile.controlMode, activeProfile.audioEarcons, dataCtx, handleSendPacket]);

  const handleToggleConnection = () => {
    ++linkEpoch.current;
    const nextConnected = !arbiter.connected;
    setArbiter((prev) => setArbiterConnection(prev, nextConnected, activeProfile));
    setAacState((prev) =>
      aacReducer(prev, { type: 'SET_CONNECTION', connected: nextConnected }, dataCtx)
    );
    appendTelemetry({
      timestampMs: Date.now(),
      source: 'SYSTEM',
      provenance: 'SIMULATED',
      signal: nextConnected ? 'LINK_RESTORED' : 'LINK_LOST',
      accepted: nextConnected,
      outcome: nextConnected
        ? activeProfile.requireRestBetweenActions
          ? 'Connected — Awaiting REST re-arm'
          : 'Connected — Armed'
        : 'Paused scanning',
    });
  };

  const handleUpdateCalibration = (
    emgCalibration: EmgCalibrationConfig,
    minConfidence: number,
    refractoryMs: number
  ) => {
    setConfig((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === activeProfile.id
          ? { ...p, emgCalibration, minConfidence, refractoryMs }
          : p
      ),
    }));
    appendResearchEvent({
      eventType: 'CALIBRATION_APPLIED',
      source: emgCalibration.calibrationSource === 'GUIDED_MEASURED' ? 'MEASURED_CSV' : 'SIMULATED',
      provenance: emgCalibration.calibrationSource === 'GUIDED_MEASURED' ? 'MEASURED' : 'SIMULATED',
      signal: 'CALIBRATION',
      detail: `Rest=${emgCalibration.baselineRestMv}mV Clench=${emgCalibration.clenchThresholdMv}mV Conf=${Math.round(minConfidence * 100)}%`,
    });
  };

  const handleStartResearchTask = (datasetLabel?: string) => {
    const task = RESEARCH_TASKS.find((t) => t.id === selectedTaskId) ?? RESEARCH_TASKS[0];
    const now = Date.now();
    const run = createTaskRun({
      task,
      participantId,
      datasetLabel,
      controlMode: activeProfile.controlMode,
      uiLayout: activeProfile.uiLayout,
      commLocale: config.languages.commLocale,
      nowMs: now,
    });
    setActiveRun(run);
    setAacState(createInitialAacState());
    setResearchEvents((prev) => [
      ...prev,
      {
        seq: researchSeqRef.current++,
        timestampMs: now,
        timestampIso: new Date(now).toISOString(),
        elapsedMs: 0,
        taskId: run.taskId,
        participantId: run.participantId,
        datasetLabel: run.datasetLabel,
        controlMode: run.controlMode,
        uiLayout: run.uiLayout,
        commLocale: run.commLocale,
        eventType: 'TASK_START',
        source: 'SYSTEM',
        provenance: 'SIMULATED',
        signal: 'START',
        screen: 'L1_CATEGORIES',
        detail: run.taskTitle,
      },
    ]);
  };

  const handleCompleteTaskManually = () => {
    if (!activeRun || activeRun.completed) return;
    const now = Date.now();
    const doneRun: ResearchTaskRun = {
      ...activeRun,
      completed: true,
      completedAtMs: now,
      completionTimeMs: now - activeRun.startedAtMs,
    };
    setActiveRun(doneRun);
    setCompletedRuns((prev) => [...prev, doneRun]);
    appendResearchEvent({
      eventType: 'TASK_COMPLETE',
      source: 'SYSTEM',
      provenance: 'SIMULATED',
      signal: 'MANUAL_COMPLETE',
      detail: `Completed manually in ${doneRun.completionTimeMs} ms`,
      nowMs: now,
    });
  };

  const handleRecordResearchAnnotation = (kind: ResearchErrorAnnotation) => {
    const detailMap: Record<ResearchErrorAnnotation, string> = {
      FALSE_ACTIVATION: 'Researcher-tagged false activation (unintended trigger during rest)',
      CLASSIFICATION_ERROR: 'Researcher-tagged classification error (wrong gesture decoded)',
      SELECTION_ERROR: 'Researcher-tagged selection error (timing/UI target slip)',
      INTENTIONAL_CANCEL: 'Researcher-tagged intentional cancellation',
    };
    appendResearchEvent({
      eventType: kind,
      source: lastInputSourceRef.current,
      signal: `TAG_${kind}`,
      detail: detailMap[kind],
    });
  };

  const handleSetLayout = (uiLayout: UiLayout) => {
    setConfig((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === activeProfile.id ? { ...p, uiLayout } : p
      ),
    }));
  };

  const handleQuickLocaleSwitch = (loc: LocaleCode) => {
    setConfig((prev) => ({
      ...prev,
      languages: {
        uiLocale: loc,
        commLocale: loc,
        voiceLocale: loc,
      },
    }));
  };

  const handleDeckAction = (
    action: 'BACK' | 'SELECT' | 'REPAIR' | 'LEFT' | 'RIGHT' | 'REST'
  ) => {
    if (action === 'BACK') {
      if (activeProfile.audioEarcons) playEarcon('UNDO');
      setAacState((prev) => aacReducer(prev, { type: 'BACK' }, dataCtx));
    } else if (action === 'REPAIR') {
      if (activeProfile.audioEarcons) playEarcon('SELECT');
      setAacState((prev) => aacReducer(prev, { type: 'OPEN_REPAIR' }, dataCtx));
    } else if (action === 'SELECT') {
      handleSendPacket('CLENCH', 0.92, { autoRestAfterMs: 110 });
    } else if (action === 'REST') {
      handleSendPacket('REST', 0.99);
    } else if (action === 'LEFT') {
      if (activeProfile.controlMode === 'DIRECTIONAL') {
        handleSendPacket('LEFT', 0.92, { autoRestAfterMs: 110 });
      } else {
        if (activeProfile.audioEarcons) playEarcon('PREVIOUS');
        setAacState((prev) => aacReducer(prev, { type: 'PREVIOUS' }, dataCtx));
      }
    } else if (action === 'RIGHT') {
      if (activeProfile.controlMode === 'DIRECTIONAL') {
        handleSendPacket('RIGHT', 0.92, { autoRestAfterMs: 110 });
      } else if (activeProfile.controlMode === 'TWO_COMMAND') {
        handleSendPacket('OPEN', 0.92, { autoRestAfterMs: 110 });
      } else {
        if (activeProfile.audioEarcons) playEarcon('NEXT');
        setAacState((prev) => aacReducer(prev, { type: 'NEXT' }, dataCtx));
      }
    }
  };

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="brand-group">
          <div className="brand-emblem">
            <LineIcon icon="sensor" size={19} />
          </div>
          <div>
            <h1 className="brand-title">
              {tUi('app.title', uiLoc)} <span className="version-pill">v0.5.4</span>
              <span
                className={`status-tag ${
                  connectionState === 'DISCONNECTED' ? 'paused' : 'sim'
                }`}
              >
                {connectionState === 'DISCONNECTED'
                  ? tUi('conn.pausedFull', uiLoc)
                  : tUi('conn.simFull', uiLoc)}
              </span>
            </h1>
            <p className="brand-subtitle">{tUi('app.subtitle', uiLoc)}</p>
          </div>
        </div>

        <div className="header-controls">
          {/* Quick Bilingual Switch (EN / 简体中文) */}
          <div className="segmented" role="group" aria-label="Quick language switch">
            <button
              type="button"
              className={`seg-btn ${
                config.languages.commLocale === 'en' ? 'active' : ''
              }`}
              onClick={() => handleQuickLocaleSwitch('en')}
            >
              EN
            </button>
            <button
              type="button"
              className={`seg-btn ${
                config.languages.commLocale === 'zh-Hans' ? 'active' : ''
              }`}
              onClick={() => handleQuickLocaleSwitch('zh-Hans')}
            >
              中文
            </button>
          </div>

          {/* Theme Switch (Graphite Dark / Ceramic Light) */}
          <div className="segmented" role="group" aria-label="Theme">
            <button
              type="button"
              className={`seg-btn ${config.themeMode === 'dark' ? 'active' : ''}`}
              onClick={() =>
                setConfig((prev) => ({ ...prev, themeMode: 'dark' }))
              }
            >
              ● Graphite
            </button>
            <button
              type="button"
              className={`seg-btn ${config.themeMode === 'light' ? 'active' : ''}`}
              onClick={() =>
                setConfig((prev) => ({ ...prev, themeMode: 'light' }))
              }
            >
              ○ Ceramic
            </button>
          </div>

          {/* Communication vs Research Bench */}
          <div className="segmented" role="group" aria-label="Workspace mode">
            <button
              type="button"
              className={`seg-btn ${
                workspaceMode === 'COMMUNICATION' ? 'active' : ''
              }`}
              onClick={() => setWorkspaceMode('COMMUNICATION')}
            >
              {tUi('mode.communication', uiLoc)}
            </button>
            <button
              type="button"
              className={`seg-btn ${
                workspaceMode === 'ENGINEERING_BENCH' ? 'active' : ''
              }`}
              onClick={() => setWorkspaceMode('ENGINEERING_BENCH')}
            >
              {tUi('mode.research', uiLoc)}
            </button>
          </div>
        </div>
      </header>

      <main className="workbench-grid">
        {/* Left Column: Industrial CoreS3 Instrument + Spoken Conversation Strip */}
        <section className="stack-col">
          <div className="panel-card stack-col">
            <div className="panel-header" style={{ marginBottom: 2 }}>
              <div>
                <h2 className="panel-title">CoreS3 · 320×240</h2>
                <p className="panel-caption">{activeProfile.name}</p>
              </div>

              <div className="segmented" aria-label="Display layout">
                <button
                  type="button"
                  className={`seg-btn ${
                    activeProfile.uiLayout === 'INDUSTRIAL_LIST' ? 'active' : ''
                  }`}
                  onClick={() => handleSetLayout('INDUSTRIAL_LIST')}
                >
                  {tUi('layout.list', uiLoc)}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${
                    activeProfile.uiLayout === 'CAROUSEL' ? 'active' : ''
                  }`}
                  onClick={() => handleSetLayout('CAROUSEL')}
                >
                  {tUi('layout.carousel', uiLoc)}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${
                    activeProfile.uiLayout === 'GRID_2X2' ? 'active' : ''
                  }`}
                  onClick={() => handleSetLayout('GRID_2X2')}
                >
                  {tUi('layout.grid', uiLoc)}
                </button>
              </div>
            </div>

            <CoreS3Simulator
              state={aacState}
              ctx={dataCtx}
              connectionState={connectionState}
              scale15={scale15}
              presentation={config.displayPrefs.presentation}
              scanProgressPct={scanProgressPct}
              onTouchTarget={(index) => {
                lastInputSourceRef.current = 'TOUCH';
                if (activeProfile.audioEarcons) playEarcon('SELECT');
                setAacState((prev) =>
                  aacReducer(
                    prev,
                    { type: 'DIRECT_ACTIVATE_INDEX', index, timestampMs: Date.now() },
                    dataCtx
                  )
                );
              }}
              onStepDirection={(dir) => {
                lastInputSourceRef.current = 'TOUCH';
                if (activeProfile.audioEarcons) playEarcon(dir);
                setAacState((prev) => aacReducer(prev, { type: dir }, dataCtx));
              }}
              onTouchConfirmModal={(confirm) => {
                lastInputSourceRef.current = 'TOUCH';
                if (!confirm) {
                  appendResearchEvent({
                    eventType: 'INTENTIONAL_CANCEL',
                    source: 'TOUCH',
                    provenance: 'TOUCH',
                    signal: 'CANCEL_MODAL',
                    detail: 'Confirmation modal cancelled via touch (recorded as intentional cancel; not inferred as EMG error)',
                  });
                }
                setAacState((prev) =>
                  aacReducer(
                    prev,
                    {
                      type: 'CONFIRM_MODAL_DIRECT',
                      confirm,
                      timestampMs: Date.now(),
                    },
                    dataCtx
                  )
                );
              }}
              onAdjustConfirmVoice={(adj) => {
                lastInputSourceRef.current = 'TOUCH';
                const voicePers = normalizeVoicePersonality(activeProfile.voice);
                setAacState((prev) => {
                  if (!prev.pendingConfirm) return prev;
                  const pc = prev.pendingConfirm;
                  if (adj.type === 'REGENERATE_WORDING') {
                    return aacReducer(prev, { type: 'REGENERATE_CONFIRM_WORDING' }, dataCtx);
                  }
                  if (adj.type === 'TOGGLE_ADJUST') {
                    return aacReducer(prev, { type: 'TOGGLE_CONFIRM_ADJUST' }, dataCtx);
                  }
                  if (adj.type === 'SET_MOOD') {
                    return aacReducer(prev, { type: 'SET_CONFIRM_MOOD', mood: adj.mood }, dataCtx);
                  }
                  if (adj.type === 'SET_INTENSITY') {
                    return aacReducer(
                      prev,
                      { type: 'SET_CONFIRM_INTENSITY', intensity: adj.intensity },
                      dataCtx
                    );
                  }
                  if (adj.type === 'CYCLE_FAV_MOOD') {
                    const pool =
                      voicePers.favouriteMoods.length > 0
                        ? voicePers.favouriteMoods
                        : ALL_VOICE_MOODS;
                    const nextMood =
                      pool[(pool.indexOf(pc.mood) + 1) % pool.length];
                    return aacReducer(prev, { type: 'SET_CONFIRM_MOOD', mood: nextMood }, dataCtx);
                  }
                  if (adj.type === 'CYCLE_ALL_MOODS') {
                    const nextMood =
                      ALL_VOICE_MOODS[
                        (ALL_VOICE_MOODS.indexOf(pc.mood) + 1) %
                          ALL_VOICE_MOODS.length
                      ];
                    return aacReducer(prev, { type: 'SET_CONFIRM_MOOD', mood: nextMood }, dataCtx);
                  }
                  const nextInt =
                    ALL_VOICE_INTENSITIES[
                      (ALL_VOICE_INTENSITIES.indexOf(pc.intensity) + 1) %
                        ALL_VOICE_INTENSITIES.length
                    ];
                  return aacReducer(
                    prev,
                    { type: 'SET_CONFIRM_INTENSITY', intensity: nextInt },
                    dataCtx
                  );
                });
              }}
              onDeckAction={handleDeckAction}
            />

            {/* Accessible Message & Status Bar */}
            <div
              className="cs3-message-bar"
              role="status"
              aria-live="polite"
              data-block={getCategoryBlockKey(
                aacState.lastSpoken
                  ? config.l3Phrases.find((p) => p.id === aacState.lastSpoken?.phraseId)
                      ?.l1Id ?? aacState.activeL1Id
                  : aacState.activeL1Id
              )}
            >
              <span>
                <strong>{aacState.lastSpoken ? 'Spoken:' : 'Focus:'}</strong>{' '}
                {aacState.lastSpoken
                  ? aacState.lastSpoken.speech
                  : aacState.statusBanner}
              </span>
              {aacState.lastSpoken?.voice && (
                <span className="version-pill">
                  {aacState.lastSpoken.voice.mood} · {aacState.lastSpoken.voice.intensity}
                </span>
              )}
            </div>
          </div>

          {/* Recent Utterances Strip */}
          <div className="panel-card">
            <div className="panel-header" style={{ marginBottom: 8 }}>
              <h3 className="panel-title">{tUi('history.title', uiLoc)}</h3>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                  {aacState.utteranceHistory.length}
                </span>
                {aacState.utteranceHistory.length > 0 && (
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                    onClick={() => {
                      if (activeProfile.audioEarcons) playEarcon('UNDO');
                      setAacState((prev) =>
                        aacReducer(prev, { type: 'UNDO' }, dataCtx)
                      );
                    }}
                  >
                    {tUi('nav.undo', uiLoc)}
                  </button>
                )}
              </div>
            </div>
            {aacState.utteranceHistory.length === 0 ? (
              <div style={{ fontSize: '0.79rem', color: 'var(--ink-muted)' }}>
                {tUi('history.empty', uiLoc)}
              </div>
            ) : (
              <div className="utterance-chip-list">
                {aacState.utteranceHistory.map((u) => {
                  const sourceL1 = config.l3Phrases.find(
                    (p) => p.id === u.phraseId
                  )?.l1Id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      data-block={
                        u.isRepair
                          ? 'signal-orange'
                          : sourceL1
                            ? getCategoryBlockKey(sourceL1)
                            : 'neutral-plate'
                      }
                      className="utterance-chip"
                      style={{ cursor: 'pointer' }}
                      onClick={() =>
                        speakUtterance(u.speech, {
                          phraseId: u.level === 'L4' ? undefined : u.phraseId,
                          personality: activeProfile.voice,
                          mood: u.voice?.mood,
                          intensity: u.voice?.intensity,
                          rate: u.voice?.prosody.rate ?? activeProfile.speechRate,
                          pitch: u.voice?.prosody.pitch ?? activeProfile.speechPitch,
                          volume: u.voice?.prosody.volume ?? 0.9,
                          voiceURI: config.selectedVoiceURI,
                          voiceLocale: u.locale ?? config.languages.voiceLocale,
                        })
                      }
                    >
                      🔊 {u.speech}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: iPod/HIG Grouped Settings, Vocabulary Editor, or Engineering Bench */}
        <section className="stack-col">
          {workspaceMode === 'ENGINEERING_BENCH' ? (
            <EmgSignalBench
              profile={activeProfile}
              connectionState={connectionState}
              arbiter={arbiter}
              telemetry={telemetry}
              onSendPacket={handleSendPacket}
              onToggleConnection={handleToggleConnection}
              onClearTelemetry={() => setTelemetry([])}
              onUpdateCalibration={handleUpdateCalibration}
              participantId={participantId}
              onChangeParticipantId={setParticipantId}
              selectedTaskId={selectedTaskId}
              onSelectTaskId={setSelectedTaskId}
              activeRun={activeRun}
              completedRuns={completedRuns}
              researchEvents={researchEvents}
              onStartTask={handleStartResearchTask}
              onCompleteTaskManually={handleCompleteTaskManually}
              onRecordResearchAnnotation={handleRecordResearchAnnotation}
              onClearResearchLogs={() => {
                setResearchEvents([]);
                setCompletedRuns([]);
                setActiveRun(null);
              }}
            />
          ) : (
            <>
              <div className="panel-card" style={{ padding: '10px 14px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <span style={{ fontSize: '0.8rem', fontWeight: 620 }}>
                    Companion Console
                  </span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`seg-btn ${section === 'settings' ? 'active' : ''}`}
                      onClick={() => setSection('settings')}
                    >
                      {tUi('tab.settings', uiLoc)}
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${section === 'vocabulary' ? 'active' : ''}`}
                      onClick={() => setSection('vocabulary')}
                    >
                      {tUi('tab.vocabulary', uiLoc)} ({config.l3Phrases.length})
                    </button>
                  </div>
                </div>
              </div>

              {section === 'settings' ? (
                <SettingsHierarchyPanel
                  themeMode={config.themeMode}
                  displayPrefs={config.displayPrefs}
                  scale15={scale15}
                  languages={config.languages}
                  aiSettings={config.aiSettings}
                  gatewaySessionToken={gatewaySessionToken}
                  l4Readout={l4Readout}
                  profiles={config.profiles}
                  activeProfile={activeProfile}
                  selectedVoiceURI={config.selectedVoiceURI}
                  workspaceMode={workspaceMode}
                  l1Categories={config.l1Categories}
                  l2Subcategories={config.l2Subcategories}
                  phrases={config.l3Phrases}
                  repairPhrases={config.repairPhrases}
                  onSetThemeMode={(themeMode) =>
                    setConfig((prev) => ({ ...prev, themeMode }))
                  }
                  onSetDisplayPrefs={(displayPrefs) =>
                    setConfig((prev) => ({ ...prev, displayPrefs }))
                  }
                  onSetScale15={setScale15}
                  onSetLanguages={(languages) =>
                    setConfig((prev) => ({ ...prev, languages }))
                  }
                  onSetAiSettings={(aiSettings) =>
                    setConfig((prev) => ({ ...prev, aiSettings }))
                  }
                  onSetGatewaySessionToken={setGatewaySessionToken}
                  onSelectProfileId={(activeProfileId) =>
                    setConfig((prev) => ({ ...prev, activeProfileId }))
                  }
                  onUpdateProfile={(updated) =>
                    setConfig((prev) => ({
                      ...prev,
                      profiles: prev.profiles.map((p) =>
                        p.id === updated.id ? updated : p
                      ),
                    }))
                  }
                  onSelectVoiceURI={(selectedVoiceURI) =>
                    setConfig((prev) => ({ ...prev, selectedVoiceURI }))
                  }
                  onSetWorkspaceMode={setWorkspaceMode}
                  onOpenVocabularyTab={() => setSection('vocabulary')}
                  onApplyBundle={(bundle: MuscleTalkConfigBundle) =>
                    setConfig((prev) => ({
                      ...prev,
                      themeMode: bundle.themeMode ?? prev.themeMode,
                      languages: bundle.languages ?? prev.languages,
                      activeProfileId: bundle.activeProfileId,
                      profiles: bundle.profiles,
                      l1Categories: bundle.l1Categories,
                      l2Subcategories: bundle.l2Subcategories,
                      l3Phrases: bundle.l3Phrases,
                      repairPhrases:
                        bundle.repairPhrases.length > 0
                          ? bundle.repairPhrases
                          : prev.repairPhrases,
                    }))
                  }
                  onMergeObfPhrases={(imported) =>
                    setConfig((prev) => {
                      const existingIds = new Set(prev.l3Phrases.map((p) => p.id));
                      const fresh = imported.filter((p) => !existingIds.has(p.id));
                      const updatedExisting = prev.l3Phrases.map((p) => {
                        const replacement = imported.find((imp) => imp.id === p.id);
                        return replacement ?? p;
                      });
                      return {
                        ...prev,
                        l3Phrases: [...fresh, ...updatedExisting],
                      };
                    })
                  }
                  onResetDefaults={() => {
                    localStorage.removeItem(STORAGE_KEY);
                    setConfig(getDefaultConfig());
                    setAacState(createInitialAacState());
                  }}
                />
              ) : (
                <VocabularyEditor
                  l1Categories={config.l1Categories}
                  l2Subcategories={config.l2Subcategories}
                  phrases={config.l3Phrases}
                  onUpdatePhrase={(updated) =>
                    setConfig((prev) => ({
                      ...prev,
                      l3Phrases: prev.l3Phrases.map((p) =>
                        p.id === updated.id ? updated : p
                      ),
                    }))
                  }
                  onAddPhrase={(created) =>
                    setConfig((prev) => ({
                      ...prev,
                      l3Phrases: [created, ...prev.l3Phrases],
                    }))
                  }
                  onDeletePhrase={(id) =>
                    setConfig((prev) => ({
                      ...prev,
                      l3Phrases: prev.l3Phrases.filter((p) => p.id !== id),
                    }))
                  }
                />
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
};
