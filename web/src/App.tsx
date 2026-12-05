import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
} from './engine/aacEngine';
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
  FollowUpItem,
  InputArbiterState,
  InputSource,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4StubTemplate,
  MuscleSignal,
  MuscleTalkConfigBundle,
  TelemetryEvent,
  UiLayout,
  UserProfile,
  WorkspaceMode,
} from './engine/types';
import { CoreS3Simulator } from './components/CoreS3Simulator';
import { EmgSignalBench } from './components/EmgSignalBench';
import { VocabularyEditor } from './components/VocabularyEditor';
import { ProfileSettings } from './components/ProfileSettings';
import { ConfigManager } from './components/ConfigManager';
import { LineIcon } from './illustrations/LineIcon';

const STORAGE_KEY = 'muscletalk-aac-state-v0.2.0';

type CompanionTab = 'vocabulary' | 'profiles' | 'config';

interface PersistedConfig {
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
    activeProfileId: (rawProfiles[1] as UserProfile)?.id ?? (rawProfiles[0] as UserProfile).id,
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

export const App: React.FC = () => {
  const [config, setConfig] = useState<PersistedConfig>(() => loadPersistedConfig());
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('COMMUNICATION');
  const [activeTab, setActiveTab] = useState<CompanionTab>('vocabulary');
  const [scale15, setScale15] = useState<boolean>(true);

  const [aacState, setAacState] = useState<AacState>(() => createInitialAacState());
  const [arbiter, setArbiter] = useState<InputArbiterState>(() =>
    createInitialArbiterState(true, true)
  );
  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [scanProgressPct, setScanProgressPct] = useState<number>(0);

  const seqCounterRef = useRef<number>(1);
  const lastHandledSpeechSeqRef = useRef<number>(0);
  const prevHistoryLenRef = useRef<number>(0);

  const llmAdapter = useMemo(
    () =>
      new OfflineStubLlmAdapter(
        (rawVocab.l4Extension.offlineStubTemplates ?? []) as L4StubTemplate[]
      ),
    []
  );

  const activeProfile = useMemo(
    () =>
      config.profiles.find((p) => p.id === config.activeProfileId) ??
      config.profiles[0],
    [config.profiles, config.activeProfileId]
  );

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
      workspaceMode,
      llmAdapter,
    }),
    [config, activeProfile, workspaceMode, llmAdapter]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  // Reliability Fix #3: Only speak when speechEventSeq advances; silence TTS if history shrinks on Undo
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
    if (activeProfile.audioEarcons) {
      playEarcon('CONFIRM');
    }
    speakUtterance(aacState.lastSpoken.speech, {
      rate: activeProfile.speechRate,
      pitch: activeProfile.speechPitch,
      voiceURI: config.selectedVoiceURI,
    });
  }, [
    aacState.speechEventSeq,
    aacState.lastSpoken,
    aacState.utteranceHistory.length,
    activeProfile,
    config.selectedVoiceURI,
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
          if (activeProfile.audioEarcons) playEarcon('REJECT');
          return evalRes.nextArbiter;
        }

        if (evalRes.command === 'NEXT') {
          if (activeProfile.audioEarcons) playEarcon('NEXT');
          setAacState((prev) => aacReducer(prev, { type: 'NEXT' }, dataCtx));
        } else if (evalRes.command === 'PREVIOUS') {
          if (activeProfile.audioEarcons) playEarcon('PREVIOUS');
          setAacState((prev) => aacReducer(prev, { type: 'PREVIOUS' }, dataCtx));
        } else if (evalRes.command === 'SELECT') {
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
    [activeProfile, appendTelemetry, dataCtx]
  );

  // Keyboard shortcuts respecting active mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'c' || e.key === 'C' || e.key === 's' || e.key === 'S' || e.key === 'Enter') {
        e.preventDefault();
        handleSendPacket('CLENCH', 0.9, { autoRestAfterMs: 120 });
      } else if (e.key === 'n' || e.key === 'N' || e.key === 'ArrowRight') {
        e.preventDefault();
        const sig: MuscleSignal =
          activeProfile.controlMode === 'DIRECTIONAL' ? 'RIGHT' : 'OPEN';
        handleSendPacket(sig, 0.9, { autoRestAfterMs: 120 });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSendPacket('LEFT', 0.9, { autoRestAfterMs: 120 });
      } else if (e.key === ' ') {
        e.preventDefault();
        handleSendPacket('REST', 0.99);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProfile.controlMode, handleSendPacket]);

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

  const handleTouchTarget = (index: number) => {
    const now = Date.now();
    if (activeProfile.audioEarcons) playEarcon('SELECT');
    setAacState((prev) =>
      aacReducer(prev, { type: 'DIRECT_ACTIVATE_INDEX', index, timestampMs: now }, dataCtx)
    );
  };

  const handleStepDirection = (dir: 'PREVIOUS' | 'NEXT') => {
    if (activeProfile.audioEarcons) playEarcon(dir);
    setAacState((prev) => aacReducer(prev, { type: dir }, dataCtx));
  };

  const handleTouchConfirmModal = (confirm: boolean) => {
    const now = Date.now();
    setAacState((prev) =>
      aacReducer(prev, { type: 'CONFIRM_MODAL_DIRECT', confirm, timestampMs: now }, dataCtx)
    );
  };

  const handleHardwareBtn = (btn: 'A' | 'B' | 'C') => {
    const now = Date.now();
    if (btn === 'A') {
      const stepType =
        activeProfile.controlMode === 'DIRECTIONAL' ? 'PREVIOUS' : 'NEXT';
      if (activeProfile.audioEarcons) playEarcon(stepType);
      setAacState((prev) => aacReducer(prev, { type: stepType }, dataCtx));
    } else if (btn === 'B') {
      if (activeProfile.audioEarcons) playEarcon('SELECT');
      setAacState((prev) =>
        aacReducer(prev, { type: 'SELECT', timestampMs: now }, dataCtx)
      );
    } else {
      setAacState((prev) => aacReducer(prev, { type: 'OPEN_REPAIR' }, dataCtx));
    }
  };

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="brand-group">
          <div className="brand-emblem">
            <LineIcon icon="sensor" size={22} stroke="#C96442" />
          </div>
          <div>
            <h1 className="brand-title">
              MuscleTalk-AAC <span className="version-pill">v0.2.0</span>
              <span
                className={`connection-pill ${
                  connectionState === 'DISCONNECTED' ? 'paused' : 'sim'
                }`}
              >
                {connectionState === 'DISCONNECTED'
                  ? '○ Disconnected · Paused'
                  : '● Simulated Input (No BLE Hardware)'}
              </span>
            </h1>
            <p className="brand-subtitle">
              Decoupled 3-mode input &amp; L1–L4 hierarchical AAC prototype for post-stroke aphasia · M5Stack CoreS3
            </p>
          </div>
        </div>

        <div className="header-controls">
          {/* Primary Separation: Communication Mode vs Engineering Signal Bench */}
          <div className="mode-switch" role="group" aria-label="Workspace mode">
            <button
              type="button"
              className={`mode-switch-btn ${
                workspaceMode === 'COMMUNICATION' ? 'active' : ''
              }`}
              onClick={() => setWorkspaceMode('COMMUNICATION')}
            >
              Communication Mode
            </button>
            <button
              type="button"
              className={`mode-switch-btn bench ${
                workspaceMode === 'ENGINEERING_BENCH' ? 'active' : ''
              }`}
              onClick={() => setWorkspaceMode('ENGINEERING_BENCH')}
            >
              Engineering Signal Bench
            </button>
          </div>
        </div>
      </header>

      <main className="workbench-grid">
        {/* Left Column: Native 320x240 CoreS3 Simulator + Clean Action Pad + Conversation Strip */}
        <section className="stack-col">
          <div className="panel-card stack-col">
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="panel-title">CoreS3 320×240 Display</h2>
                <p className="panel-caption">
                  Profile: <strong>{activeProfile.name}</strong>
                </p>
              </div>

              {/* Quick CoreS3 Display Layout Selector */}
              <div className="tab-nav" aria-label="CoreS3 display layout">
                <button
                  type="button"
                  className={`tab-btn ${
                    activeProfile.uiLayout === 'CAROUSEL' ? 'active' : ''
                  }`}
                  onClick={() => handleSetLayout('CAROUSEL')}
                >
                  Carousel
                </button>
                <button
                  type="button"
                  className={`tab-btn ${
                    activeProfile.uiLayout === 'SINGLE_FOCUS' ? 'active' : ''
                  }`}
                  onClick={() => handleSetLayout('SINGLE_FOCUS')}
                >
                  Single
                </button>
                <button
                  type="button"
                  className={`tab-btn ${
                    activeProfile.uiLayout === 'GRID_2X2' ? 'active' : ''
                  }`}
                  onClick={() => handleSetLayout('GRID_2X2')}
                >
                  2×2 Grid
                </button>
              </div>
            </div>

            <CoreS3Simulator
              state={aacState}
              ctx={dataCtx}
              connectionState={connectionState}
              scale15={scale15}
              onToggleScale={() => setScale15((v) => !v)}
              scanProgressPct={scanProgressPct}
              onTouchTarget={handleTouchTarget}
              onStepDirection={handleStepDirection}
              onTouchConfirmModal={handleTouchConfirmModal}
              onHardwareBtn={handleHardwareBtn}
            />

            {/* Clean Communication Trigger Pad (Mode-Adaptive) */}
            {workspaceMode === 'COMMUNICATION' && (
              <div
                style={{
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 10,
                  padding: '10px 12px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                    fontSize: '0.77rem',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <span>
                    <strong>Simulated Switch / Gesture Pad</strong> ({activeProfile.controlMode})
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '3px 8px', fontSize: '0.74rem' }}
                      onClick={() =>
                        setAacState((prev) =>
                          aacReducer(prev, { type: 'JUMP_QUICK_TALK' }, dataCtx)
                        )
                      }
                    >
                      ⚡ Quick Talk
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '3px 8px', fontSize: '0.74rem' }}
                      onClick={() => {
                        if (activeProfile.audioEarcons) playEarcon('UNDO');
                        setAacState((prev) =>
                          aacReducer(prev, { type: 'UNDO' }, dataCtx)
                        );
                      }}
                    >
                      ↺ Undo
                    </button>
                  </div>
                </div>

                <div className="emg-pad-grid">
                  {activeProfile.controlMode === 'DIRECTIONAL' && (
                    <button
                      type="button"
                      className="emg-btn exp"
                      onClick={() =>
                        handleSendPacket('LEFT', 0.9, { autoRestAfterMs: 120 })
                      }
                    >
                      <span className="emg-btn-title">◀ LEFT · Previous</span>
                      <span className="emg-btn-sub">Simulated wrist-dev</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="emg-btn select"
                    onClick={() =>
                      handleSendPacket('CLENCH', 0.9, { autoRestAfterMs: 120 })
                    }
                  >
                    <span className="emg-btn-title">● CLENCH · Select</span>
                    <span className="emg-btn-sub">Activate / Confirm</span>
                  </button>

                  {activeProfile.controlMode === 'TWO_COMMAND' && (
                    <button
                      type="button"
                      className="emg-btn next"
                      onClick={() =>
                        handleSendPacket('OPEN', 0.9, { autoRestAfterMs: 120 })
                      }
                    >
                      <span className="emg-btn-title">OPEN · Next ▶</span>
                      <span className="emg-btn-sub">Advance focus</span>
                    </button>
                  )}

                  {activeProfile.controlMode === 'DIRECTIONAL' && (
                    <button
                      type="button"
                      className="emg-btn exp"
                      onClick={() =>
                        handleSendPacket('RIGHT', 0.9, { autoRestAfterMs: 120 })
                      }
                    >
                      <span className="emg-btn-title">RIGHT · Next ▶</span>
                      <span className="emg-btn-sub">Simulated wrist-dev</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Spoken Conversation Strip */}
          <div className="panel-card">
            <div className="panel-header" style={{ marginBottom: 8 }}>
              <h3 className="panel-title">Spoken Conversation Strip</h3>
              <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                {aacState.utteranceHistory.length} utterance(s)
              </span>
            </div>
            {aacState.utteranceHistory.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                Navigate L1 → L2 → L3 (or Quick Talk) and confirm an expression to speak aloud.
              </div>
            ) : (
              <div className="utterance-chip-list">
                {aacState.utteranceHistory.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    className="utterance-chip"
                    style={{ cursor: 'pointer' }}
                    title="Click to repeat aloud"
                    onClick={() =>
                      speakUtterance(u.speech, {
                        rate: activeProfile.speechRate,
                        pitch: activeProfile.speechPitch,
                        voiceURI: config.selectedVoiceURI,
                      })
                    }
                  >
                    🔊 [{u.level}] {u.speech}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Separated Communication Companion vs Engineering Signal Bench */}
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
              <div className="panel-card" style={{ padding: '12px 16px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                    Companion Customisation
                  </span>
                  <nav className="tab-nav" aria-label="Companion configuration">
                    <button
                      type="button"
                      className={`tab-btn ${
                        activeTab === 'vocabulary' ? 'active' : ''
                      }`}
                      onClick={() => setActiveTab('vocabulary')}
                    >
                      L1–L3 Vocabulary ({config.l3Phrases.length})
                    </button>
                    <button
                      type="button"
                      className={`tab-btn ${
                        activeTab === 'profiles' ? 'active' : ''
                      }`}
                      onClick={() => setActiveTab('profiles')}
                    >
                      Modes &amp; Profiles
                    </button>
                    <button
                      type="button"
                      className={`tab-btn ${
                        activeTab === 'config' ? 'active' : ''
                      }`}
                      onClick={() => setActiveTab('config')}
                    >
                      Import / Export
                    </button>
                  </nav>
                </div>
              </div>

              {activeTab === 'vocabulary' && (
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

              {activeTab === 'profiles' && (
                <ProfileSettings
                  profiles={config.profiles}
                  activeProfile={activeProfile}
                  selectedVoiceURI={config.selectedVoiceURI}
                  onSelectProfileId={(id) =>
                    setConfig((prev) => ({ ...prev, activeProfileId: id }))
                  }
                  onUpdateProfile={(updated) =>
                    setConfig((prev) => ({
                      ...prev,
                      profiles: prev.profiles.map((p) =>
                        p.id === updated.id ? updated : p
                      ),
                    }))
                  }
                  onSelectVoiceURI={(uri) =>
                    setConfig((prev) => ({ ...prev, selectedVoiceURI: uri }))
                  }
                />
              )}

              {activeTab === 'config' && (
                <ConfigManager
                  activeProfileId={config.activeProfileId}
                  profiles={config.profiles}
                  l1Categories={config.l1Categories}
                  l2Subcategories={config.l2Subcategories}
                  phrases={config.l3Phrases}
                  repairPhrases={config.repairPhrases}
                  onApplyBundle={(bundle: MuscleTalkConfigBundle) =>
                    setConfig((prev) => ({
                      ...prev,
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
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
};
