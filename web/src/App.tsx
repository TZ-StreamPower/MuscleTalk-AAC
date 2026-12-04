import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import rawScenarios from '@shared/scenarios.json';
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
import { playEarcon, speakUtterance } from './engine/speech';
import {
  AacState,
  FollowUpItem,
  InputArbiterState,
  MuscleTalkConfigBundle,
  PhraseItem,
  RawGesture,
  ScenarioMeta,
  TelemetryEvent,
  UserProfile,
} from './engine/types';
import { CoreS3Simulator } from './components/CoreS3Simulator';
import { EmgSignalBench } from './components/EmgSignalBench';
import { VocabularyEditor } from './components/VocabularyEditor';
import { ProfileSettings } from './components/ProfileSettings';
import { ConfigManager } from './components/ConfigManager';
import { LineIcon } from './illustrations/LineIcon';

const STORAGE_KEY = 'muscletalk-aac-state-v0.1.0';

type CompanionTab = 'bench' | 'vocabulary' | 'profiles' | 'config';

interface PersistedConfig {
  activeProfileId: string;
  profiles: UserProfile[];
  phrases: PhraseItem[];
  repairPhrases: FollowUpItem[];
  selectedVoiceURI: string;
}

function getDefaultConfig(): PersistedConfig {
  return {
    activeProfileId: (rawProfiles[0] as UserProfile).id,
    profiles: structuredClone(rawProfiles) as UserProfile[],
    phrases: structuredClone(rawVocab.phrases) as PhraseItem[],
    repairPhrases: structuredClone(rawVocab.repairPhrases) as FollowUpItem[],
    selectedVoiceURI: '',
  };
}

function loadPersistedConfig(): PersistedConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultConfig();
    const parsed = JSON.parse(raw) as Partial<PersistedConfig>;
    if (!Array.isArray(parsed.profiles) || !Array.isArray(parsed.phrases)) {
      return getDefaultConfig();
    }
    return {
      activeProfileId: parsed.activeProfileId ?? rawProfiles[0].id,
      profiles: parsed.profiles,
      phrases: parsed.phrases,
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
  const scenarios = useMemo(() => rawScenarios as ScenarioMeta[], []);
  const [config, setConfig] = useState<PersistedConfig>(() => loadPersistedConfig());
  const [activeTab, setActiveTab] = useState<CompanionTab>('bench');
  const [scale15, setScale15] = useState<boolean>(true);

  const [aacState, setAacState] = useState<AacState>(() => createInitialAacState());
  const [arbiter, setArbiter] = useState<InputArbiterState>(() =>
    createInitialArbiterState(true)
  );
  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [scanProgressPct, setScanProgressPct] = useState<number>(0);

  const seqCounterRef = useRef<number>(1);
  const lastSpokenIdRef = useRef<string | null>(null);

  const activeProfile = useMemo(
    () =>
      config.profiles.find((p) => p.id === config.activeProfileId) ??
      config.profiles[0],
    [config.profiles, config.activeProfileId]
  );

  const dataCtx: AacDataContext = useMemo(
    () => ({
      scenarios,
      phrases: config.phrases,
      repairPhrases: config.repairPhrases,
      profile: activeProfile,
    }),
    [scenarios, config.phrases, config.repairPhrases, activeProfile]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  // Speak newly committed utterances via Browser Speech Synthesis
  useEffect(() => {
    const latest = aacState.lastSpoken;
    if (!latest || latest.id === lastSpokenIdRef.current) return;
    lastSpokenIdRef.current = latest.id;
    if (activeProfile.audioEarcons) {
      playEarcon('CONFIRM');
    }
    speakUtterance(latest.speech, {
      rate: activeProfile.speechRate,
      pitch: activeProfile.speechPitch,
      voiceURI: config.selectedVoiceURI,
    });
  }, [aacState.lastSpoken, activeProfile, config.selectedVoiceURI]);

  // Single-Switch Automatic Scanning Timer
  useEffect(() => {
    if (
      activeProfile.inputMode !== 'SINGLE_SWITCH_SCAN' ||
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
    activeProfile.inputMode,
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
      ].slice(0, 30)
    );
  }, []);

  const handleSendPacket = useCallback(
    (
      gesture: RawGesture,
      confidence: number,
      options?: { forceDuplicateSeq?: boolean; autoRestAfterMs?: number }
    ) => {
      const now = Date.now();
      const seq = options?.forceDuplicateSeq
        ? Math.max(1, seqCounterRef.current - 1)
        : seqCounterRef.current++;

      setArbiter((prevArbiter) => {
        const evalRes = evaluateInputPacket(
          prevArbiter,
          {
            gesture,
            confidence,
            seq,
            timestampMs: now,
            source: 'EMG_SIM',
          },
          activeProfile
        );

        appendTelemetry({
          timestampMs: now,
          source: 'EMG_SIM',
          gesture: `#${seq} ${gesture}`,
          confidence,
          accepted: evalRes.accepted,
          outcome: evalRes.accepted
            ? `→ ${evalRes.intent}`
            : `REJECTED: ${evalRes.reason}`,
        });

        if (!evalRes.accepted) {
          if (activeProfile.audioEarcons) playEarcon('REJECT');
          return evalRes.nextArbiter;
        }

        if (evalRes.intent === 'NEXT') {
          if (activeProfile.audioEarcons) playEarcon('NEXT');
          setAacState((prev) => aacReducer(prev, { type: 'NEXT' }, dataCtx));
        } else if (evalRes.intent === 'SELECT') {
          if (activeProfile.audioEarcons) playEarcon('SELECT');
          setAacState((prev) =>
            aacReducer(prev, { type: 'SELECT', timestampMs: now }, dataCtx)
          );
        } else if (evalRes.intent === 'IDLE') {
          setAacState((prev) => aacReducer(prev, { type: 'IDLE' }, dataCtx));
        }

        if (options?.autoRestAfterMs && gesture !== 'REST') {
          window.setTimeout(() => {
            setArbiter((laterArb) => {
              const restEval = evaluateInputPacket(
                laterArb,
                {
                  gesture: 'REST',
                  confidence: 0.99,
                  seq: seqCounterRef.current++,
                  timestampMs: Date.now(),
                  source: 'EMG_SIM',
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

  // Keyboard shortcuts for hands-on testing: N = OPEN (Next), S = CLOSE (Select), Space = REST
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'n' || e.key === 'N' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleSendPacket('OPEN', 0.9, { autoRestAfterMs: 120 });
      } else if (e.key === 's' || e.key === 'S' || e.key === 'Enter') {
        e.preventDefault();
        handleSendPacket('CLOSE', 0.9, { autoRestAfterMs: 120 });
      } else if (e.key === ' ') {
        e.preventDefault();
        handleSendPacket('REST', 0.99);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSendPacket]);

  const handleToggleConnection = () => {
    const nextConnected = !arbiter.connected;
    setArbiter((prev) => setArbiterConnection(prev, nextConnected));
    setAacState((prev) =>
      aacReducer(prev, { type: 'SET_CONNECTION', connected: nextConnected }, dataCtx)
    );
    appendTelemetry({
      timestampMs: Date.now(),
      source: 'SYSTEM',
      gesture: nextConnected ? 'LINK_RESTORED' : 'LINK_LOST',
      accepted: nextConnected,
      outcome: nextConnected ? 'Resumed safely' : 'Paused scanning',
    });
  };

  const handleTouchTarget = (index: number) => {
    const now = Date.now();
    if (activeProfile.audioEarcons) playEarcon('SELECT');
    setAacState((prev) =>
      aacReducer(prev, { type: 'DIRECT_ACTIVATE_INDEX', index, timestampMs: now }, dataCtx)
    );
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
      if (activeProfile.audioEarcons) playEarcon('NEXT');
      setAacState((prev) => aacReducer(prev, { type: 'NEXT' }, dataCtx));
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
              MuscleTalk-AAC <span className="version-pill">v0.1.0</span>
            </h1>
            <p className="brand-subtitle">
              Embedded-first EMG &amp; single-switch AAC prototype for post-stroke aphasia · M5Stack CoreS3
            </p>
          </div>
        </div>

        <div className="header-controls">
          <nav className="tab-nav" aria-label="Companion sections">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'bench' ? 'active' : ''}`}
              onClick={() => setActiveTab('bench')}
            >
              EMG Signal Bench
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'vocabulary' ? 'active' : ''}`}
              onClick={() => setActiveTab('vocabulary')}
            >
              Vocabulary ({config.phrases.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'profiles' ? 'active' : ''}`}
              onClick={() => setActiveTab('profiles')}
            >
              Profiles &amp; Scan
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'config' ? 'active' : ''}`}
              onClick={() => setActiveTab('config')}
            >
              Import / Export
            </button>
          </nav>
        </div>
      </header>

      <main className="workbench-grid">
        {/* Left Column: CoreS3 320x240 Simulator + Spoken History */}
        <section className="stack-col">
          <div className="panel-card stack-col">
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="panel-title">CoreS3 Device Simulator</h2>
                <p className="panel-caption">
                  Active Profile: <strong>{activeProfile.name}</strong>
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setAacState((prev) => aacReducer(prev, { type: 'BACK' }, dataCtx))
                  }
                >
                  ◂ Back
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (activeProfile.audioEarcons) playEarcon('UNDO');
                    setAacState((prev) => aacReducer(prev, { type: 'UNDO' }, dataCtx));
                  }}
                >
                  ↺ Undo
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setAacState((prev) =>
                      aacReducer(prev, { type: 'OPEN_REPAIR' }, dataCtx)
                    )
                  }
                >
                  ⚡ Repair
                </button>
              </div>
            </div>

            <CoreS3Simulator
              state={aacState}
              ctx={dataCtx}
              scale15={scale15}
              onToggleScale={() => setScale15((v) => !v)}
              scanProgressPct={scanProgressPct}
              onTouchTarget={handleTouchTarget}
              onTouchConfirmModal={handleTouchConfirmModal}
              onHardwareBtn={handleHardwareBtn}
            />
          </div>

          {/* Conversation Strip / Utterance History */}
          <div className="panel-card">
            <div className="panel-header" style={{ marginBottom: 8 }}>
              <h3 className="panel-title">Spoken Conversation Strip</h3>
              <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                {aacState.utteranceHistory.length} utterance(s)
              </span>
            </div>
            {aacState.utteranceHistory.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                Select and confirm a phrase on the CoreS3 screen to speak aloud and view contextual follow-ups.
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
                    🔊 {u.speech}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Companion Configuration & Bench */}
        <section className="stack-col">
          {activeTab === 'bench' && (
            <EmgSignalBench
              profile={activeProfile}
              arbiter={arbiter}
              telemetry={telemetry}
              onSendPacket={handleSendPacket}
              onToggleConnection={handleToggleConnection}
              onClearTelemetry={() => setTelemetry([])}
            />
          )}

          {activeTab === 'vocabulary' && (
            <VocabularyEditor
              scenarios={scenarios}
              phrases={config.phrases}
              onUpdatePhrase={(updated) =>
                setConfig((prev) => ({
                  ...prev,
                  phrases: prev.phrases.map((p) =>
                    p.id === updated.id ? updated : p
                  ),
                }))
              }
              onAddPhrase={(created) =>
                setConfig((prev) => ({
                  ...prev,
                  phrases: [created, ...prev.phrases],
                }))
              }
              onDeletePhrase={(id) =>
                setConfig((prev) => ({
                  ...prev,
                  phrases: prev.phrases.filter((p) => p.id !== id),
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
              phrases={config.phrases}
              repairPhrases={config.repairPhrases}
              scenarios={scenarios}
              onApplyBundle={(bundle: MuscleTalkConfigBundle) =>
                setConfig((prev) => ({
                  ...prev,
                  activeProfileId: bundle.activeProfileId,
                  profiles: bundle.profiles,
                  phrases: bundle.phrases,
                  repairPhrases:
                    bundle.repairPhrases.length > 0
                      ? bundle.repairPhrases
                      : prev.repairPhrases,
                }))
              }
              onMergeObfPhrases={(imported) =>
                setConfig((prev) => {
                  const existingIds = new Set(prev.phrases.map((p) => p.id));
                  const fresh = imported.filter((p) => !existingIds.has(p.id));
                  const updatedExisting = prev.phrases.map((p) => {
                    const replacement = imported.find((imp) => imp.id === p.id);
                    return replacement ?? p;
                  });
                  return {
                    ...prev,
                    phrases: [...fresh, ...updatedExisting],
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
        </section>
      </main>
    </div>
  );
};
