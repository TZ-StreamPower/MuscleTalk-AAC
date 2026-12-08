import React, { useEffect, useState } from 'react';
import {
  ALL_KOKORO_VOICES,
  ALL_VOICE_INTENSITIES,
  ALL_VOICE_MOODS,
  applyExpressiveVoice,
  createDefaultVoicePersonality,
  INTENSITY_LABELS,
  KOKORO_VOICE_LABELS,
  MOOD_LABELS,
  normalizeVoicePersonality,
  resolveProfileVoiceId,
} from '../engine/expressiveVoice';
import {
  LANGUAGE_REGISTRY,
  computeVocabCoveragePct,
  tUi,
} from '../engine/i18n';
import {
  cancelSpeech,
  checkKokoroServiceHealth,
  clearKokoroAudioCache,
  getKokoroDiagnostics,
  getKokoroVoiceCatalog,
  KokoroVoiceDescriptor,
  playKokoroVoicePreview,
  speakUtterance,
} from '../engine/speech';
import {
  AccessibilityDisplayPrefs,
  AiExtensionSettings,
  ControlMode,
  DisplayPresentation,
  FollowUpItem,
  KokoroVoiceId,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4ContextTag,
  L4Provenance,
  L4ProviderKind,
  L4TonePreset,
  LanguagePreferences,
  LocaleCode,
  MoodPreset,
  MuscleTalkConfigBundle,
  NavCommand,
  ThemeMode,
  UiLayout,
  UserProfile,
  VoiceIntensity,
  VoiceMood,
  VoicePersonality,
  WorkspaceMode,
} from '../engine/types';
import {
  DEFAULT_AI_SETTINGS,
  GatewayConnectionTestResult,
  testGatewayConnection,
} from '../engine/llmAdapter';
import { ConfigManager } from './ConfigManager';

export interface L4TelemetryReadout {
  requestCount: number;
  dedupCount?: number;
  cancelledCount?: number;
  tokenBudget?: number;
  lastProvenance: L4Provenance;
  lastModelId: string;
  lastLatencyMs: number;
  totalInputChars: number;
  totalOutputChars: number;
  fallbackCount: number;
}

type CompanionSettingsGroup =
  | 'appearance'
  | 'languageVoice'
  | 'voicePersonality'
  | 'interaction'
  | 'accessibility'
  | 'aiAssistant'
  | 'personalisation'
  | 'device'
  | 'research';

interface SettingsHierarchyPanelProps {
  themeMode: ThemeMode;
  displayPrefs?: AccessibilityDisplayPrefs;
  scale15: boolean;
  languages: LanguagePreferences;
  aiSettings?: AiExtensionSettings;
  gatewaySessionToken?: string;
  l4Readout?: L4TelemetryReadout;
  profiles: UserProfile[];
  activeProfile: UserProfile;
  selectedVoiceURI: string;
  workspaceMode: WorkspaceMode;
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
  onSetThemeMode: (mode: ThemeMode) => void;
  onSetDisplayPrefs?: (prefs: AccessibilityDisplayPrefs) => void;
  onSetScale15: (scale15: boolean) => void;
  onSetLanguages: (langs: LanguagePreferences) => void;
  onSetAiSettings?: (next: AiExtensionSettings) => void;
  onSetGatewaySessionToken?: (token: string) => void;
  onSelectProfileId: (id: string) => void;
  onUpdateProfile: (updated: UserProfile) => void;
  onSelectVoiceURI: (uri: string) => void;
  onSetWorkspaceMode: (mode: WorkspaceMode) => void;
  onOpenVocabularyTab: () => void;
  onApplyBundle: (bundle: MuscleTalkConfigBundle) => void;
  onMergeObfPhrases: (imported: L3Phrase[]) => void;
  onResetDefaults: () => void;
}

const DEFAULT_BINDINGS_BY_MODE: Record<ControlMode, UserProfile['bindings']> = {
  BINARY_SCAN: { CLENCH: 'SELECT', CLOSE: 'SELECT', SWITCH: 'SELECT', REST: 'IDLE' },
  TWO_COMMAND: { CLENCH: 'SELECT', CLOSE: 'SELECT', OPEN: 'NEXT', REST: 'IDLE' },
  DIRECTIONAL: {
    CLENCH: 'SELECT',
    CLOSE: 'SELECT',
    LEFT: 'PREVIOUS',
    RIGHT: 'NEXT',
    REST: 'IDLE',
  },
};

export const SettingsHierarchyPanel: React.FC<SettingsHierarchyPanelProps> = ({
  themeMode,
  displayPrefs = {
    presentation: 'SYMBOL_TEXT',
    highContrast: false,
    textScale: 1,
    reducedMotion: false,
  },
  scale15,
  languages,
  aiSettings = DEFAULT_AI_SETTINGS,
  gatewaySessionToken = '',
  l4Readout,
  profiles,
  activeProfile,
  selectedVoiceURI,
  workspaceMode,
  l1Categories,
  l2Subcategories,
  phrases,
  repairPhrases,
  onSetThemeMode,
  onSetDisplayPrefs,
  onSetScale15,
  onSetLanguages,
  onSetAiSettings,
  onSetGatewaySessionToken,
  onSelectProfileId,
  onUpdateProfile,
  onSelectVoiceURI,
  onSetWorkspaceMode,
  onOpenVocabularyTab,
  onApplyBundle,
  onMergeObfPhrases,
  onResetDefaults,
}) => {
  const [group, setGroup] = useState<CompanionSettingsGroup>('appearance');
  const [kokoroVoices] = useState<KokoroVoiceDescriptor[]>(() =>
    getKokoroVoiceCatalog()
  );
  const [kokoroOnline, setKokoroOnline] = useState<boolean | null>(null);
  const [kokoroDevice, setKokoroDevice] = useState<string>('local');
  const [cacheCount, setCacheCount] = useState<number>(
    () => getKokoroDiagnostics().cachedClips
  );
  const [editingPresetMood, setEditingPresetMood] = useState<VoiceMood>('WARM');
  const [connTest, setConnTest] = useState<GatewayConnectionTestResult | null>(null);
  const [testingConn, setTestingConn] = useState<boolean>(false);
  const uiLoc = languages.uiLocale;
  const voicePers = normalizeVoicePersonality(activeProfile.voice);

  const updateVoice = (patch: Partial<VoicePersonality>) => {
    onUpdateProfile({
      ...activeProfile,
      voice: normalizeVoicePersonality({ ...voicePers, ...patch }),
    });
  };

  const updateMoodPreset = (mood: VoiceMood, patch: Partial<MoodPreset>) => {
    updateVoice({
      presets: {
        ...voicePers.presets,
        [mood]: { ...voicePers.presets[mood], ...patch },
      },
    });
  };

  useEffect(() => {
    let active = true;
    void checkKokoroServiceHealth().then((res) => {
      if (!active) return;
      setKokoroOnline(res.online);
      if (res.device) setKokoroDevice(res.device);
    });
    const timer = window.setInterval(() => {
      if (active) setCacheCount(getKokoroDiagnostics().cachedClips);
    }, 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [group]);

  const groups: Array<{ id: CompanionSettingsGroup; labelKey: string }> = [
    { id: 'appearance', labelKey: 'settings.appearance' },
    { id: 'languageVoice', labelKey: 'settings.languageVoice' },
    { id: 'voicePersonality', labelKey: 'settings.voicePersonality' },
    { id: 'interaction', labelKey: 'settings.interaction' },
    { id: 'accessibility', labelKey: 'settings.accessibility' },
    { id: 'aiAssistant', labelKey: 'settings.aiAssistant' },
    { id: 'personalisation', labelKey: 'settings.personalisation' },
    { id: 'device', labelKey: 'settings.device' },
    { id: 'research', labelKey: 'settings.research' },
  ];

  const handleModeChange = (nextMode: ControlMode) => {
    onUpdateProfile({
      ...activeProfile,
      controlMode: nextMode,
      bindings: { ...DEFAULT_BINDINGS_BY_MODE[nextMode] },
    });
  };

  const setBinding = (sig: 'CLENCH' | 'OPEN' | 'LEFT' | 'RIGHT', cmd: NavCommand) => {
    onUpdateProfile({
      ...activeProfile,
      bindings: {
        ...activeProfile.bindings,
        [sig]: cmd,
        ...(sig === 'CLENCH' ? { CLOSE: cmd } : {}),
      },
    });
  };

  return (
    <div className="panel-card stack-col">
      <div>
        <h2 className="panel-title">{tUi('settings.title', uiLoc)}</h2>
        <p className="panel-caption">
          iPod / Apple HIG grouped navigation · Essential controls are also muscle-navigable on CoreS3.
        </p>
      </div>

      {/* 7-Section Grouped Navigation Bar */}
      <div className="hig-group-nav" role="tablist">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={group === g.id}
            className={`hig-group-pill ${group === g.id ? 'active' : ''}`}
            onClick={() => setGroup(g.id)}
          >
            {tUi(g.labelKey, uiLoc)}
          </button>
        ))}
      </div>

      {/* 1. Appearance */}
      {group === 'appearance' && (
        <div className="hig-list">
          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.theme', uiLoc)}</div>
              <div className="hig-row-sub">
                Consistent across Web Companion and CoreS3 320×240 firmware
              </div>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${themeMode === 'dark' ? 'active' : ''}`}
                onClick={() => onSetThemeMode('dark')}
              >
                {tUi('settings.themeDark', uiLoc)}
              </button>
              <button
                type="button"
                className={`seg-btn ${themeMode === 'light' ? 'active' : ''}`}
                onClick={() => onSetThemeMode('light')}
              >
                {tUi('settings.themeLight', uiLoc)}
              </button>
            </div>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.layout', uiLoc)}</div>
              <div className="hig-row-sub">
                Industrial List (4-row iPod bar) or card layouts
              </div>
            </div>
            <select
              className="select-input"
              value={activeProfile.uiLayout}
              onChange={(e) =>
                onUpdateProfile({
                  ...activeProfile,
                  uiLayout: e.target.value as UiLayout,
                })
              }
            >
              <option value="INDUSTRIAL_LIST">Industrial List (Default)</option>
              <option value="CAROUSEL">Carousel (Prev / Focus / Next)</option>
              <option value="SINGLE_FOCUS">Single Focus Card</option>
              <option value="GRID_2X2">2×2 Paged Grid</option>
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Simulator Viewport Scale</div>
              <div className="hig-row-sub">Native 320×240 px vs 1.5× desktop inspection</div>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${scale15 ? 'active' : ''}`}
                onClick={() => onSetScale15(true)}
              >
                1.5× (480×360)
              </button>
              <button
                type="button"
                className={`seg-btn ${!scale15 ? 'active' : ''}`}
                onClick={() => onSetScale15(false)}
              >
                1.0× (320×240)
              </button>
            </div>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Inclusive Pictogram Presentation</div>
              <div className="hig-row-sub">
                Symbol + Text, Text Only, or Symbol Priority (Apple HIG Inclusion)
              </div>
            </div>
            <select
              aria-label="Inclusive pictogram presentation"
              className="select-input"
              value={displayPrefs.presentation}
              onChange={(e) =>
                onSetDisplayPrefs?.({
                  ...displayPrefs,
                  presentation: e.target.value as DisplayPresentation,
                })
              }
            >
              <option value="SYMBOL_TEXT">Symbol + Text</option>
              <option value="SYMBOL_PRIORITY">Symbol Priority</option>
              <option value="TEXT_ONLY">Text Only</option>
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Text Scale &amp; WCAG High Contrast</div>
              <div className="hig-row-sub">
                Scales companion text ({Math.round(displayPrefs.textScale * 100)}%) and enables AAA high-contrast borders
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                aria-label="Companion text scale"
                className="select-input"
                value={String(displayPrefs.textScale)}
                onChange={(e) =>
                  onSetDisplayPrefs?.({
                    ...displayPrefs,
                    textScale: Number(e.target.value) as 1 | 1.15 | 1.3,
                  })
                }
              >
                <option value="1">100%</option>
                <option value="1.15">115%</option>
                <option value="1.3">130%</option>
              </select>
              <label style={{ fontSize: '0.78rem', display: 'flex', gap: 5, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  aria-label="High contrast mode"
                  checked={displayPrefs.highContrast}
                  onChange={(e) =>
                    onSetDisplayPrefs?.({
                      ...displayPrefs,
                      highContrast: e.target.checked,
                    })
                  }
                />
                High Contrast
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', gap: 5, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  aria-label="Reduced motion"
                  checked={displayPrefs.reducedMotion}
                  onChange={(e) =>
                    onSetDisplayPrefs?.({
                      ...displayPrefs,
                      reducedMotion: e.target.checked,
                    })
                  }
                />
                Reduced Motion
              </label>
            </div>
          </div>
        </div>
      )}

      {/* 2. Language & Voice (Independent Preferences + Honest Support Matrix) */}
      {group === 'languageVoice' && (
        <div className="stack-col">
          <div className="hig-list">
            <div className="hig-row">
              <div>
                <div className="hig-row-label">{tUi('settings.uiLang', uiLoc)}</div>
                <div className="hig-row-sub">Menus, dock labels, and settings chrome</div>
              </div>
              <select
                className="select-input"
                value={languages.uiLocale}
                onChange={(e) =>
                  onSetLanguages({
                    ...languages,
                    uiLocale: e.target.value as LocaleCode,
                  })
                }
              >
                {LANGUAGE_REGISTRY.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.englishName}) — {l.tier}
                  </option>
                ))}
              </select>
            </div>

            <div className="hig-row">
              <div>
                <div className="hig-row-label">{tUi('settings.commLang', uiLoc)}</div>
                <div className="hig-row-sub">
                  L1–L3 AAC categories, phrases &amp; spoken text
                </div>
              </div>
              <select
                className="select-input"
                value={languages.commLocale}
                onChange={(e) =>
                  onSetLanguages({
                    ...languages,
                    commLocale: e.target.value as LocaleCode,
                    voiceLocale: e.target.value as LocaleCode,
                  })
                }
              >
                {LANGUAGE_REGISTRY.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({computeVocabCoveragePct(phrases, l.code)}% bundled)
                  </option>
                ))}
              </select>
            </div>

            <div className="hig-row">
              <div>
                <div className="hig-row-label">{tUi('settings.voiceLang', uiLoc)}</div>
                <div className="hig-row-sub">Independent BCP-47 speech synthesis locale</div>
              </div>
              <select
                className="select-input"
                value={languages.voiceLocale}
                onChange={(e) =>
                  onSetLanguages({
                    ...languages,
                    voiceLocale: e.target.value as LocaleCode,
                  })
                }
              >
                {LANGUAGE_REGISTRY.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.webVoiceBcp47})
                  </option>
                ))}
              </select>
            </div>

            <div className="hig-row">
              <div>
                <div className="hig-row-label">Kokoro Neural Speech Voice</div>
                <div className="hig-row-sub">
                  24 kHz Web · 16 kHz CoreS3 · Rate: {activeProfile.speechRate.toFixed(2)}×
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="range"
                  min={0.7}
                  max={1.25}
                  step={0.02}
                  value={activeProfile.speechRate}
                  onChange={(e) =>
                    onUpdateProfile({
                      ...activeProfile,
                      speechRate: Number(e.target.value),
                    })
                  }
                />
                <select
                  className="select-input"
                  aria-label="Active locale Kokoro voice"
                  value={resolveProfileVoiceId(voicePers, languages.voiceLocale)}
                  onChange={(e) => {
                    const nextId = e.target.value as KokoroVoiceId;
                    if (languages.voiceLocale === 'zh-Hans') {
                      updateVoice({ zhVoiceId: nextId, voiceId: nextId });
                    } else {
                      updateVoice({ enVoiceId: nextId, voiceId: nextId });
                    }
                    onSelectVoiceURI(`kokoro:${nextId}`);
                  }}
                >
                  {kokoroVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} (EN: {v.en.kokoroVoice} · ZH: {v['zh-Hans'].kokoroVoice})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    playKokoroVoicePreview(
                      resolveProfileVoiceId(voicePers, languages.voiceLocale),
                      languages.voiceLocale === 'zh-Hans' ? 'zh-Hans' : 'en',
                      voicePers.volume
                    )
                  }
                >
                  Test
                </button>
              </div>
            </div>
          </div>

          {/* Honest Per-Language Web vs CoreS3 Support Matrix */}
          <div className="hig-list">
            <div className="hig-row" style={{ fontWeight: 650, fontSize: '0.76rem' }}>
              <span>Per-Language Support Status (Web vs Native CoreS3)</span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>Bundled L3 %</span>
            </div>
            {LANGUAGE_REGISTRY.map((l) => {
              const pct = computeVocabCoveragePct(phrases, l.code);
              return (
                <div key={l.code} className="hig-row" style={{ fontSize: '0.76rem' }}>
                  <div>
                    <strong>
                      {l.nativeName} ({l.code})
                    </strong>{' '}
                    · Web: <code>{l.webVocabSupport}</code> · CoreS3:{' '}
                    <code>{l.cores3Support}</code>
                    <div className="hig-row-sub">{l.notes}</div>
                  </div>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Interaction */}
      {group === 'interaction' && (
        <div className="hig-list">
          <div className="hig-row">
            <div>
              <div className="hig-row-label">Active Preset Profile</div>
              <div className="hig-row-sub">{activeProfile.description}</div>
            </div>
            <select
              className="select-input"
              value={activeProfile.id}
              onChange={(e) => onSelectProfileId(e.target.value)}
            >
              {profiles.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.name}
                </option>
              ))}
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.controlMode', uiLoc)}</div>
              <div className="hig-row-sub">
                Binary Auto-Scan, Two-Command EMG, or Directional Simulation
              </div>
            </div>
            <select
              className="select-input"
              value={activeProfile.controlMode}
              onChange={(e) => handleModeChange(e.target.value as ControlMode)}
            >
              <option value="BINARY_SCAN">Binary: CLENCH / REST + Auto-Scan</option>
              <option value="TWO_COMMAND">Two-Command: SELECT / NEXT / REST</option>
              <option value="DIRECTIONAL">
                Directional: LEFT / RIGHT / CLENCH / REST (Sim)
              </option>
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.scanSpeed', uiLoc)}</div>
              <div className="hig-row-sub">{activeProfile.scanIntervalMs} ms per row</div>
            </div>
            <input
              type="range"
              min={800}
              max={3500}
              step={100}
              value={activeProfile.scanIntervalMs}
              onChange={(e) =>
                onUpdateProfile({
                  ...activeProfile,
                  scanIntervalMs: Number(e.target.value),
                })
              }
            />
          </div>

          {activeProfile.controlMode === 'TWO_COMMAND' && (
            <div className="hig-row">
              <div className="hig-row-label">OPEN Channel Command</div>
              <select
                className="select-input"
                value={activeProfile.bindings.OPEN ?? 'NEXT'}
                onChange={(e) => setBinding('OPEN', e.target.value as NavCommand)}
              >
                <option value="NEXT">NEXT</option>
                <option value="SELECT">SELECT</option>
              </select>
            </div>
          )}

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.earcons', uiLoc)}</div>
              <div className="hig-row-sub">Precision mechanical click-wheel audio ticks</div>
            </div>
            <input
              type="checkbox"
              checked={activeProfile.audioEarcons}
              onChange={(e) =>
                onUpdateProfile({
                  ...activeProfile,
                  audioEarcons: e.target.checked,
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.haptics', uiLoc)}</div>
              <div className="hig-row-sub">
                ReservedNoopHapticAdapter — Vibration hardware not assumed on CoreS3
              </div>
            </div>
            <span className="version-pill">{tUi('settings.hapticsStub', uiLoc)}</span>
          </div>
        </div>
      )}

      {/* 4. Accessibility */}
      {group === 'accessibility' && (
        <div className="hig-list">
          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.confirm', uiLoc)}</div>
              <div className="hig-row-sub">
                Prevents involuntary spastic speech (mandatory in Research Bench)
              </div>
            </div>
            <input
              type="checkbox"
              checked={activeProfile.explicitConfirmation}
              onChange={(e) =>
                onUpdateProfile({
                  ...activeProfile,
                  explicitConfirmation: e.target.checked,
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.restRearm', uiLoc)}</div>
              <div className="hig-row-sub">
                Requires muscle relaxation between actions and after BLE reconnect
              </div>
            </div>
            <input
              type="checkbox"
              checked={activeProfile.requireRestBetweenActions}
              onChange={(e) =>
                onUpdateProfile({
                  ...activeProfile,
                  requireRestBetweenActions: e.target.checked,
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">EMG Confidence Threshold</div>
              <div className="hig-row-sub">
                Minimum classifier certainty: {Math.round(activeProfile.minConfidence * 100)}%
              </div>
            </div>
            <input
              type="range"
              min={0.5}
              max={0.95}
              step={0.01}
              value={activeProfile.minConfidence}
              onChange={(e) =>
                onUpdateProfile({
                  ...activeProfile,
                  minConfidence: Number(e.target.value),
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Refractory Lockout Window</div>
              <div className="hig-row-sub">{activeProfile.refractoryMs} ms</div>
            </div>
            <input
              type="range"
              min={200}
              max={1500}
              step={25}
              value={activeProfile.refractoryMs}
              onChange={(e) =>
                onUpdateProfile({
                  ...activeProfile,
                  refractoryMs: Number(e.target.value),
                })
              }
            />
          </div>
        </div>
      )}

      {/* 4b. AI & Privacy (L4 Extended Expression) */}
      {group === 'aiAssistant' && (
        <div className="hig-list">
          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.l4Enabled', uiLoc)}</div>
              <div className="hig-row-sub">
                All L1–L3 communication remains 100% offline. L4 always requires explicit confirmation before speech.
              </div>
            </div>
            <input
              type="checkbox"
              checked={aiSettings.enabled}
              onChange={(e) =>
                onSetAiSettings?.({ ...aiSettings, enabled: e.target.checked })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.l4Provider', uiLoc)}</div>
              <div className="hig-row-sub">
                Offline templates &amp; mock AI run locally with zero network or cost; Gemini/Claude use a local loopback gateway only.
              </div>
            </div>
            <select
              value={aiSettings.provider}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  provider: e.target.value as L4ProviderKind,
                })
              }
            >
              <option value="OFFLINE_TEMPLATES">Offline Templates (0 ms)</option>
              <option value="MOCK_LOCAL">Mock Local AI (No Network)</option>
              <option value="GEMINI_GATEWAY">Gemini via Local Gateway</option>
              <option value="CLAUDE_GATEWAY">Claude via Local Gateway</option>
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.l4Tone', uiLoc)}</div>
              <div className="hig-row-sub">
                Shapes phrasing style without inventing facts, numbers, or preferences
              </div>
            </div>
            <select
              value={aiSettings.tone}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  tone: e.target.value as L4TonePreset,
                })
              }
            >
              <option value="NATURAL">Natural</option>
              <option value="WARM_POLITE">Warm &amp; Polite</option>
              <option value="DIRECT_CONCISE">Direct &amp; Concise</option>
              <option value="PATIENT_PACE">Patient Pace</option>
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">{tUi('settings.l4Context', uiLoc)}</div>
              <div className="hig-row-sub">
                Explicit user-chosen conversational context (never inferred silently)
              </div>
            </div>
            <select
              value={aiSettings.explicitContext}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  explicitContext: e.target.value as L4ContextTag,
                })
              }
            >
              <option value="NONE">None</option>
              <option value="FAMILY_PARTNER">Family / Partner</option>
              <option value="CLINICIAN_CARE">Clinician / Care Team</option>
              <option value="PUBLIC_SERVICE">Public / Shopping / Transit</option>
              <option value="QUIET_FATIGUED">Low Energy / Fatigued</option>
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Combine Recent L3 Phrase</div>
              <div className="hig-row-sub">
                Optionally pair your prior spoken L3 selection with the current L3 seed
              </div>
            </div>
            <select
              value={aiSettings.combineRecentL3Count}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  combineRecentL3Count: Number(e.target.value) === 2 ? 2 : 1,
                })
              }
            >
              <option value={1}>Current L3 Seed Only</option>
              <option value={2}>Current + Previous L3 Seed</option>
            </select>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Configurable Model IDs</div>
              <div className="hig-row-sub">
                Forwarded to your local loopback gateway when Gemini or Claude is selected
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <input
                type="text"
                aria-label="Gemini model ID"
                value={aiSettings.geminiModelId}
                onChange={(e) =>
                  onSetAiSettings?.({
                    ...aiSettings,
                    geminiModelId: e.target.value,
                  })
                }
                placeholder="gemini-2.5-flash"
                style={{ width: 150, fontSize: '0.76rem', padding: '4px 6px' }}
              />
              <input
                type="text"
                aria-label="Claude model ID"
                value={aiSettings.claudeModelId}
                onChange={(e) =>
                  onSetAiSettings?.({
                    ...aiSettings,
                    claudeModelId: e.target.value,
                  })
                }
                placeholder="claude-3-5-haiku-latest"
                style={{ width: 165, fontSize: '0.76rem', padding: '4px 6px' }}
              />
            </div>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Local Gateway Session Token &amp; Connection Test</div>
              <div className="hig-row-sub">
                Held in volatile session memory only (never written to disk or exported bundles).
                {connTest ? ` · ${connTest.detail}` : ''}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="password"
                aria-label="Gateway session token"
                value={gatewaySessionToken}
                onChange={(e) => onSetGatewaySessionToken?.(e.target.value)}
                placeholder="Session token"
                style={{ width: 140, fontSize: '0.76rem', padding: '4px 6px' }}
              />
              <button
                type="button"
                className="btn"
                disabled={testingConn}
                onClick={async () => {
                  setTestingConn(true);
                  const res = await testGatewayConnection({
                    settings: aiSettings,
                    sessionToken: gatewaySessionToken,
                  });
                  setConnTest(res);
                  setTestingConn(false);
                }}
              >
                {testingConn ? 'Testing...' : 'Test Gateway'}
              </button>
            </div>
          </div>

          {l4Readout && (
            <div className="hig-row">
              <div>
                <div className="hig-row-label">L4 Provenance, Latency, Dedup &amp; Session Usage</div>
                <div className="hig-row-sub">
                  Provenance: <strong>{l4Readout.lastProvenance}</strong> ({l4Readout.lastModelId}) · Last Latency:{' '}
                  <strong>{l4Readout.lastLatencyMs} ms</strong> · Requests: <strong>{l4Readout.requestCount}</strong> · Dedup:{' '}
                  <strong>{l4Readout.dedupCount ?? 0}</strong> · Cancelled:{' '}
                  <strong>{l4Readout.cancelledCount ?? 0}</strong> · Fallbacks:{' '}
                  <strong>{l4Readout.fallbackCount}</strong> · Chars in/out:{' '}
                  <strong>
                    {l4Readout.totalInputChars}/{l4Readout.totalOutputChars}
                  </strong>
                </div>
              </div>
              <span className="version-pill">{l4Readout.lastProvenance}</span>
            </div>
          )}

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Bounded Output Token Budget</div>
              <div className="hig-row-sub">
                {aiSettings.maxOutputTokens ?? 180} max output tokens (bounded 64–512 tok · input capped at 600 chars)
              </div>
            </div>
            <input
              type="range"
              aria-label="Bounded output token budget"
              min={64}
              max={512}
              step={16}
              value={aiSettings.maxOutputTokens ?? 180}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  maxOutputTokens: Number(e.target.value),
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Approve Live External API Calls</div>
              <div className="hig-row-sub">
                Off by default (strictly Mock testing). Live Gemini/Claude completions require both this explicit approval and a local `--live` gateway.
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Approve live external API calls"
              checked={Boolean(aiSettings.liveApiApproved)}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  liveApiApproved: e.target.checked,
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Gateway Timeout</div>
              <div className="hig-row-sub">
                {aiSettings.timeoutMs} ms · Falls back automatically to offline templates on timeout or error
              </div>
            </div>
            <input
              type="range"
              min={1000}
              max={8000}
              step={250}
              value={aiSettings.timeoutMs}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  timeoutMs: Number(e.target.value),
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Allow Local Gateway Requests (Privacy Gate)</div>
              <div className="hig-row-sub">
                Off by default. Blocks all Gemini/Claude loopback gateway calls (`{aiSettings.gatewayUrl}`) until explicitly enabled.
              </div>
            </div>
            <input
              type="checkbox"
              checked={aiSettings.privacyAllowExternalGateway}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  privacyAllowExternalGateway: e.target.checked,
                })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Record Private Text in L4 Telemetry</div>
              <div className="hig-row-sub">
                Off by default. Research logs record L4 latency and candidate slot (`1/2/3/Original/Cancel`) while redacting utterance text.
              </div>
            </div>
            <input
              type="checkbox"
              checked={aiSettings.privacyLogCandidateText}
              onChange={(e) =>
                onSetAiSettings?.({
                  ...aiSettings,
                  privacyLogCandidateText: e.target.checked,
                })
              }
            />
          </div>
        </div>
      )}

      {/* 2b. My Voice & Personality (Per-Profile Kokoro Voice Library & Expressive Controls) */}
      {group === 'voicePersonality' && (
        <div className="hig-list">
          <div className="hig-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <div className="hig-row-label">
                  {uiLoc === 'zh-Hans'
                    ? 'Kokoro 神经语音库 (本地开源 24 kHz)'
                    : 'Kokoro Neural Voice Library (Local Open-Source 24 kHz)'}
                </div>
                <div className="hig-row-sub">
                  Apache-2.0 · hexgrad/Kokoro-82M + Kokoro-82M-v1.1-zh ·{' '}
                  {kokoroOnline
                    ? `Local Daemon Online (${kokoroDevice}) · Cache: ${cacheCount}`
                    : `Bundled 24 kHz Audition Ready · Cache: ${cacheCount}`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => cancelSpeech()}
                >
                  {uiLoc === 'zh-Hans' ? '停止试听' : 'Stop'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    clearKokoroAudioCache();
                    setCacheCount(0);
                  }}
                >
                  {uiLoc === 'zh-Hans' ? '清空缓存' : 'Clear Cache'}
                </button>
              </div>
            </div>

            <div className="form-grid">
              {kokoroVoices.map((v) => {
                const isEnSel = resolveProfileVoiceId(voicePers, 'en') === v.id;
                const isZhSel = resolveProfileVoiceId(voicePers, 'zh-Hans') === v.id;
                return (
                  <div
                    key={v.id}
                    className="control-row"
                    style={{
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      gap: 7,
                      borderColor:
                        isEnSel || isZhSel ? 'var(--focus-border)' : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: '0.84rem' }}>
                        {uiLoc === 'zh-Hans' ? v.nameZh : v.name}
                      </strong>
                      <span className="version-pill">{v.register}</span>
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)' }}>
                      {uiLoc === 'zh-Hans' ? v.taglineZh : v.taglineEn}
                    </div>
                    <div style={{ fontSize: '0.69rem', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                      EN: {v.en.kokoroVoice} ({v.en.measuredF0Hz} Hz) · ZH: {v['zh-Hans'].kokoroVoice} ({v['zh-Hans'].measuredF0Hz} Hz)
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 2 }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '4px 8px', fontSize: '0.73rem' }}
                        onClick={() => playKokoroVoicePreview(v.id, 'en', voicePers.volume)}
                      >
                        ▶ EN
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '4px 8px', fontSize: '0.73rem' }}
                        onClick={() => playKokoroVoicePreview(v.id, 'zh-Hans', voicePers.volume)}
                      >
                        ▶ 中文
                      </button>
                      <button
                        type="button"
                        className={`btn ${isEnSel && isZhSel ? 'btn-primary' : ''}`}
                        style={{ padding: '4px 9px', fontSize: '0.73rem', marginLeft: 'auto' }}
                        onClick={() => {
                          updateVoice({
                            voiceId: v.id,
                            enVoiceId: v.id,
                            zhVoiceId: v.id,
                          });
                          onSelectVoiceURI(`kokoro:${v.id}`);
                        }}
                      >
                        {isEnSel && isZhSel
                          ? uiLoc === 'zh-Hans'
                            ? '✓ 当前双语默认'
                            : '✓ Active EN + ZH'
                          : uiLoc === 'zh-Hans'
                            ? '设为默认'
                            : 'Use Voice'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="control-row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', fontWeight: 570 }}>
                <span>{uiLoc === 'zh-Hans' ? '英语独立音色:' : 'English Voice:'}</span>
                <select
                  className="select-input"
                  aria-label="Independent English Kokoro voice"
                  value={resolveProfileVoiceId(voicePers, 'en')}
                  onChange={(e) =>
                    updateVoice({ enVoiceId: e.target.value as KokoroVoiceId })
                  }
                >
                  {ALL_KOKORO_VOICES.map((id) => (
                    <option key={id} value={id}>
                      {KOKORO_VOICE_LABELS[id].en}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', fontWeight: 570 }}>
                <span>{uiLoc === 'zh-Hans' ? '普通话独立音色:' : 'Mandarin Voice:'}</span>
                <select
                  className="select-input"
                  aria-label="Independent Mandarin Kokoro voice"
                  value={resolveProfileVoiceId(voicePers, 'zh-Hans')}
                  onChange={(e) =>
                    updateVoice({ zhVoiceId: e.target.value as KokoroVoiceId })
                  }
                >
                  {ALL_KOKORO_VOICES.map((id) => (
                    <option key={id} value={id}>
                      {uiLoc === 'zh-Hans'
                        ? KOKORO_VOICE_LABELS[id].zh
                        : KOKORO_VOICE_LABELS[id].en}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Default Mood &amp; Intensity ({activeProfile.name})</div>
              <div className="hig-row-sub">
                Persisted per profile. Moods are user-selected only — never inferred from EMG signals.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <select
                aria-label="Default mood"
                value={voicePers.defaultMood}
                onChange={(e) =>
                  updateVoice({ defaultMood: e.target.value as VoiceMood })
                }
              >
                {ALL_VOICE_MOODS.map((m) => (
                  <option key={m} value={m}>
                    {uiLoc === 'zh-Hans' ? MOOD_LABELS[m].zh : MOOD_LABELS[m].en}
                  </option>
                ))}
              </select>
              <select
                aria-label="Default intensity"
                value={voicePers.defaultIntensity}
                onChange={(e) =>
                  updateVoice({
                    defaultIntensity: e.target.value as VoiceIntensity,
                  })
                }
              >
                {ALL_VOICE_INTENSITIES.map((it) => (
                  <option key={it} value={it}>
                    {uiLoc === 'zh-Hans'
                      ? INTENSITY_LABELS[it].zh
                      : INTENSITY_LABELS[it].en}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Persona Style Summary (L4 Integration)</div>
              <div className="hig-row-sub">
                Optional concise style note (&le; 80 chars) passed into L4 phrasing without inventing personal facts
              </div>
            </div>
            <input
              type="text"
              aria-label="Persona style summary"
              maxLength={80}
              value={voicePers.personaSummary ?? ''}
              onChange={(e) => updateVoice({ personaSummary: e.target.value })}
              placeholder="e.g. Calm, polite adult phrasing"
              style={{ width: 220, fontSize: '0.76rem', padding: '4px 6px' }}
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Reset Temporary Mood After Speech</div>
              <div className="hig-row-sub">
                On by default so one-off expressive adjustments in Confirm Speech return to your default mood next time
              </div>
            </div>
            <input
              type="checkbox"
              checked={voicePers.resetMoodAfterSpeech}
              onChange={(e) =>
                updateVoice({ resetMoodAfterSpeech: e.target.checked })
              }
            />
          </div>

          <div className="hig-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <div className="hig-row-label">Favourite Moods (Quick Cycle in Confirm Speech)</div>
              <div className="hig-row-sub">
                Toggle which moods appear in your ★ quick-cycle ring on the 320×240 confirmation overlay
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {ALL_VOICE_MOODS.map((m) => {
                const active = voicePers.favouriteMoods.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    className={`hig-group-pill ${active ? 'active' : ''}`}
                    onClick={() => {
                      const next = active
                        ? voicePers.favouriteMoods.filter((x) => x !== m)
                        : [...voicePers.favouriteMoods, m];
                      if (next.length > 0) {
                        updateVoice({ favouriteMoods: next });
                      }
                    }}
                  >
                    {active ? '★ ' : ''}
                    {uiLoc === 'zh-Hans' ? MOOD_LABELS[m].zh : MOOD_LABELS[m].en}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Baseline Pitch Offset</div>
              <div className="hig-row-sub">{voicePers.pitchOffsetSt} semitones (-3 to +3 st)</div>
            </div>
            <input
              type="range"
              min={-3}
              max={3}
              step={0.2}
              value={voicePers.pitchOffsetSt}
              onChange={(e) =>
                updateVoice({ pitchOffsetSt: Number(e.target.value) })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Baseline Rate Scale</div>
              <div className="hig-row-sub">{voicePers.rateScale.toFixed(2)}x (0.70x to 1.30x)</div>
            </div>
            <input
              type="range"
              min={0.7}
              max={1.3}
              step={0.05}
              value={voicePers.rateScale}
              onChange={(e) =>
                updateVoice({ rateScale: Number(e.target.value) })
              }
            />
          </div>

          <div className="hig-row">
            <div>
              <div className="hig-row-label">Bounded Output Volume</div>
              <div className="hig-row-sub">{Math.round(voicePers.volume * 100)}% (bounded 30%–100%)</div>
            </div>
            <input
              type="range"
              min={0.3}
              max={1.0}
              step={0.05}
              value={voicePers.volume}
              onChange={(e) => updateVoice({ volume: Number(e.target.value) })}
            />
          </div>

          <div className="hig-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <div className="hig-row-label">Editable Mood Preset Tuning</div>
                <div className="hig-row-sub">
                  Fine-tune pitch (st), rate delta, and volume factor per mood
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  aria-label="Select mood preset to edit"
                  value={editingPresetMood}
                  onChange={(e) => setEditingPresetMood(e.target.value as VoiceMood)}
                >
                  {ALL_VOICE_MOODS.map((m) => (
                    <option key={m} value={m}>
                      {MOOD_LABELS[m].en}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  onClick={() => updateVoice(createDefaultVoicePersonality())}
                >
                  Reset Voice Defaults
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const sample =
                      languages.voiceLocale === 'zh-Hans'
                        ? '你好，这是我设定的语音风格预览。'
                        : 'Hello, this is a preview of my personalised voice style.';
                    const res = applyExpressiveVoice({
                      baseSpeech: sample,
                      locale: languages.voiceLocale,
                      mood: editingPresetMood,
                      intensity: voicePers.defaultIntensity,
                      personality: voicePers,
                      baseRate: activeProfile.speechRate,
                      basePitch: activeProfile.speechPitch,
                    });
                    speakUtterance(res.speech, {
                      personality: voicePers,
                      mood: editingPresetMood,
                      intensity: voicePers.defaultIntensity,
                      rate: res.prosody.rate,
                      pitch: res.prosody.pitch,
                      volume: res.prosody.volume,
                      voiceURI: selectedVoiceURI,
                      voiceLocale: languages.voiceLocale,
                    });
                  }}
                >
                  Preview Mood
                </button>
              </div>
            </div>
            <div className="control-row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <label style={{ fontSize: '0.76rem' }}>
                Pitch Δ ({voicePers.presets[editingPresetMood].pitchSt} st)
                <input
                  type="range"
                  min={-4}
                  max={4}
                  step={0.2}
                  value={voicePers.presets[editingPresetMood].pitchSt}
                  onChange={(e) =>
                    updateMoodPreset(editingPresetMood, {
                      pitchSt: Number(e.target.value),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: '0.76rem' }}>
                Rate Δ ({voicePers.presets[editingPresetMood].rate})
                <input
                  type="range"
                  min={-0.35}
                  max={0.35}
                  step={0.02}
                  value={voicePers.presets[editingPresetMood].rate}
                  onChange={(e) =>
                    updateMoodPreset(editingPresetMood, {
                      rate: Number(e.target.value),
                    })
                  }
                />
              </label>
              <label style={{ fontSize: '0.76rem' }}>
                Volume Factor ({Math.round(voicePers.presets[editingPresetMood].volumeFactor * 100)}%)
                <input
                  type="range"
                  min={0.4}
                  max={1.0}
                  step={0.05}
                  value={voicePers.presets[editingPresetMood].volumeFactor}
                  onChange={(e) =>
                    updateMoodPreset(editingPresetMood, {
                      volumeFactor: Number(e.target.value),
                    })
                  }
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* 5. Personalisation */}
      {group === 'personalisation' && (
        <div className="hig-list">
          <div className="hig-row">
            <div>
              <div className="hig-row-label">Adult L1–L3 Vocabulary &amp; Favourites</div>
              <div className="hig-row-sub">
                {phrases.length} expressions ({phrases.filter((p) => p.favourite).length}{' '}
                starred, {phrases.filter((p) => p.personalised).length} personalised)
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onOpenVocabularyTab}
            >
              Open Vocabulary Editor ›
            </button>
          </div>
        </div>
      )}

      {/* 6. Device */}
      {group === 'device' && (
        <ConfigManager
          themeMode={themeMode}
          languages={languages}
          activeProfileId={activeProfile.id}
          profiles={profiles}
          l1Categories={l1Categories}
          l2Subcategories={l2Subcategories}
          phrases={phrases}
          repairPhrases={repairPhrases}
          onApplyBundle={onApplyBundle}
          onMergeObfPhrases={onMergeObfPhrases}
          onResetDefaults={onResetDefaults}
        />
      )}

      {/* 7. Research */}
      {group === 'research' && (
        <div className="hig-list">
          <div className="hig-row">
            <div>
              <div className="hig-row-label">Engineering Signal Bench</div>
              <div className="hig-row-sub">
                Inspect raw signals, fault injection, and experimental wrist-deviation simulation
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                onSetWorkspaceMode(
                  workspaceMode === 'ENGINEERING_BENCH'
                    ? 'COMMUNICATION'
                    : 'ENGINEERING_BENCH'
                )
              }
            >
              {workspaceMode === 'ENGINEERING_BENCH'
                ? 'Exit Signal Bench'
                : 'Open Signal Bench ›'}
            </button>
          </div>
          <div className="hig-row">
            <div>
              <div className="hig-row-label">Experimental Directional Inputs</div>
              <div className="hig-row-sub">
                LEFT/RIGHT wrist-deviation gestures are simulated research inputs only and blocked over live BLE until hardware validation.
              </div>
            </div>
            <span className="version-pill">SIM ONLY</span>
          </div>
        </div>
      )}
    </div>
  );
};
