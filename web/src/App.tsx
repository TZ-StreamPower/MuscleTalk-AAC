import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
} from './engine/aacEngine';
import { ReservedNoopHapticAdapter } from './engine/hapticAdapter';
import {
  DEVICE_SUPPORTED_LOCALES,
  getLanguageDescriptor,
  tUi,
} from './engine/i18n';
import {
  createInitialArbiterState,
  evaluateInputPacket,
  setArbiterConnection,
} from './engine/inputFilter';
import { OfflineStubLlmAdapter } from './engine/llmAdapter';
import { cancelSpeech, playEarcon, speakUtterance } from './engine/speech';
import {
  AacState,
  ConnectionState,
  ControlMode,
  FollowUpItem,
  InputArbiterState,
  InputSource,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4StubTemplate,
  LanguagePreferences,
  LocaleCode,
  MuscleSignal,
  MuscleTalkConfigBundle,
  TelemetryEvent,
  ThemeMode,
  UiLayout,
  UserProfile,
  WorkspaceMode,
} from './engine/types';
import { CoreS3Simulator } from './components/CoreS3Simulator';
import { EmgSignalBench } from './components/EmgSignalBench';
import { SettingsHierarchyPanel } from './components/SettingsHierarchyPanel';
import { VocabularyEditor } from './components/VocabularyEditor';
import { LineIcon } from './illustrations/LineIcon';

const STORAGE_KEY = 'muscletalk-aac-state-v0.3.0';

type CompanionSection = 'settings' | 'vocabulary';

interface PersistedConfig {
  themeMode: ThemeMode;
  languages: LanguagePreferences;
  activeProfileId: string;
  profiles: UserProfile[];
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  l3Phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
  selectedVoiceURI: string;
}

function getDefaultConfig(): PersistedConfig {
  return {
    themeMode: 'dark',
    languages: {
      uiLocale: 'en',
      commLocale: 'en',
      voiceLocale: 'en',
    },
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
      languages: parsed.languages ?? {
        uiLocale: 'en',
        commLocale: 'en',
        voiceLocale: 'en',
      },
      activeProfileId: parsed.activeProfileId ?? rawProfiles[0].id,
      profiles: parsed.profiles,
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
  const [scale15, setScale15] = useState<boolean>(true);

  const [aacState, setAacState] = useState<AacState>(() => createInitialAacState());
  const [arbiter, setArbiter] = useState<InputArbiterState>(() =>
    createInitialArbiterState(true, true)
  );
  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [scanProgressPct, setScanProgressPct] = useState<number>(0);

  const seqCounterRef = useRef<number>(1);
  const lastHandledSpeechSeqRef = useRef<number>(0);
  const lastHandledMutationSeqRef = useRef<number>(0);
  const prevHistoryLenRef = useRef<number>(0);

  const llmAdapter = useMemo(
    () =>
      new OfflineStubLlmAdapter(
        (rawVocab.l4Extension.offlineStubTemplates ?? []) as L4StubTemplate[]
      ),
    []
  );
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
      workspaceMode,
      llmAdapter,
    }),
    [config, activeProfile, workspaceMode, llmAdapter]
  );

  // Sync root data-theme and dir attribute for RTL readiness
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', config.themeMode);
    document.documentElement.setAttribute(
      'dir',
      getLanguageDescriptor(config.languages.uiLocale).dir
    );
  }, [config.themeMode, config.languages.uiLocale]);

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
            'SINGLE_FOCUS',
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
      }
    });
  }, [aacState.mutationSeq, aacState.pendingSettingMutation]);

  // Speak committed utterances cleanly; silence TTS on Undo
  useEffect(() => {
    if (aacState.utteranceHistory.length < prevHistoryLenRef.current) {
      cancelSpeech();
    }
    prevHistoryLenRef.current = aacState.utteranceHistory.length;

    if (
      aacState.speechEventSeq <= lastHandledSpeechSeqRef.current ||
      !aacState.lastSpoken
    ) {
      return;
    }
    lastHandledSpeechSeqRef.current = aacState.speechEventSeq;
    hapticAdapter.trigger('CONFIRM');
    if (activeProfile.audioEarcons) {
      playEarcon('CONFIRM');
    }
    speakUtterance(aacState.lastSpoken.speech, {
      rate: activeProfile.speechRate,
      pitch: activeProfile.speechPitch,
      voiceURI: config.selectedVoiceURI,
      voiceLocale: config.languages.voiceLocale,
    });
  }, [
    aacState.speechEventSeq,
    aacState.lastSpoken,
    aacState.utteranceHistory.length,
    activeProfile,
    config.selectedVoiceURI,
    config.languages.voiceLocale,
    hapticAdapter,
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

  const handleSendPacket = useCallback(
    (
      signal: MuscleSignal,
      confidence: number | undefined,
      options?: {
        forceDuplicateSeq?: boolean;
        autoRestAfterMs?: number;
        sourceOverride?: InputSource;
      }
    ) => {
      const now = Date.now();
      const seq = options?.forceDuplicateSeq
        ? Math.max(1, seqCounterRef.current - 1)
        : seqCounterRef.current++;
      const pktSource: InputSource = options?.sourceOverride ?? 'SIMULATED';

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
          signal: `#${seq} ${signal}`,
          confidence,
          accepted: evalRes.accepted,
          outcome: evalRes.accepted
            ? `→ ${evalRes.command}`
            : `REJECTED: ${evalRes.reason}`,
        });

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
        } else if (evalRes.command === 'SELECT') {
          hapticAdapter.trigger('SELECT', now);
          if (activeProfile.audioEarcons) playEarcon('SELECT');
          setAacState((prev) =>
            aacReducer(prev, { type: 'SELECT', timestampMs: now }, dataCtx)
          );
        } else if (evalRes.command === 'IDLE') {
          setAacState((prev) => aacReducer(prev, { type: 'IDLE' }, dataCtx));
        }

        if (options?.autoRestAfterMs && signal !== 'REST') {
          window.setTimeout(() => {
            setArbiter((laterArb) => {
              const restEval = evaluateInputPacket(
                laterArb,
                {
                  signal: 'REST',
                  confidence: 0.99,
                  seq: seqCounterRef.current++,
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
    [activeProfile, appendTelemetry, dataCtx, hapticAdapter]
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
    const nextConnected = !arbiter.connected;
    setArbiter((prev) => setArbiterConnection(prev, nextConnected, activeProfile));
    setAacState((prev) =>
      aacReducer(prev, { type: 'SET_CONNECTION', connected: nextConnected }, dataCtx)
    );
    appendTelemetry({
      timestampMs: Date.now(),
      source: 'SYSTEM',
      signal: nextConnected ? 'LINK_RESTORED' : 'LINK_LOST',
      accepted: nextConnected,
      outcome: nextConnected
        ? activeProfile.requireRestBetweenActions
          ? 'Connected — Awaiting REST re-arm'
          : 'Connected — Armed'
        : 'Paused scanning',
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
              {tUi('app.title', uiLoc)} <span className="version-pill">v0.3.0</span>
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
                    activeProfile.uiLayout === 'SINGLE_FOCUS' ? 'active' : ''
                  }`}
                  onClick={() => handleSetLayout('SINGLE_FOCUS')}
                >
                  {tUi('layout.single', uiLoc)}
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
              scanProgressPct={scanProgressPct}
              onTouchTarget={(index) => {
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
                if (activeProfile.audioEarcons) playEarcon(dir);
                setAacState((prev) => aacReducer(prev, { type: dir }, dataCtx));
              }}
              onTouchConfirmModal={(confirm) => {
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
              onDeckAction={handleDeckAction}
            />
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
                {aacState.utteranceHistory.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    className="utterance-chip"
                    style={{ cursor: 'pointer' }}
                    onClick={() =>
                      speakUtterance(u.speech, {
                        rate: activeProfile.speechRate,
                        pitch: activeProfile.speechPitch,
                        voiceURI: config.selectedVoiceURI,
                        voiceLocale: u.locale ?? config.languages.voiceLocale,
                      })
                    }
                  >
                    🔊 {u.speech}
                  </button>
                ))}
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
                  scale15={scale15}
                  languages={config.languages}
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
                  onSetScale15={setScale15}
                  onSetLanguages={(languages) =>
                    setConfig((prev) => ({ ...prev, languages }))
                  }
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
