import React, { useEffect, useState } from 'react';
import {
  LANGUAGE_REGISTRY,
  computeVocabCoveragePct,
  tUi,
} from '../engine/i18n';
import { getAvailableVoices, speakUtterance } from '../engine/speech';
import {
  AiExtensionSettings,
  ControlMode,
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4ContextTag,
  L4ProviderKind,
  L4TonePreset,
  LanguagePreferences,
  LocaleCode,
  MuscleTalkConfigBundle,
  NavCommand,
  ThemeMode,
  UiLayout,
  UserProfile,
  WorkspaceMode,
} from '../engine/types';
import { DEFAULT_AI_SETTINGS } from '../engine/llmAdapter';
import { ConfigManager } from './ConfigManager';

type CompanionSettingsGroup =
  | 'appearance'
  | 'languageVoice'
  | 'interaction'
  | 'accessibility'
  | 'aiAssistant'
  | 'personalisation'
  | 'device'
  | 'research';

interface SettingsHierarchyPanelProps {
  themeMode: ThemeMode;
  scale15: boolean;
  languages: LanguagePreferences;
  aiSettings?: AiExtensionSettings;
  profiles: UserProfile[];
  activeProfile: UserProfile;
  selectedVoiceURI: string;
  workspaceMode: WorkspaceMode;
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
  onSetThemeMode: (mode: ThemeMode) => void;
  onSetScale15: (scale15: boolean) => void;
  onSetLanguages: (langs: LanguagePreferences) => void;
  onSetAiSettings?: (next: AiExtensionSettings) => void;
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
  scale15,
  languages,
  aiSettings = DEFAULT_AI_SETTINGS,
  profiles,
  activeProfile,
  selectedVoiceURI,
  workspaceMode,
  l1Categories,
  l2Subcategories,
  phrases,
  repairPhrases,
  onSetThemeMode,
  onSetScale15,
  onSetLanguages,
  onSetAiSettings,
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
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const uiLoc = languages.uiLocale;

  useEffect(() => {
    const refresh = () => setVoices(getAvailableVoices());
    refresh();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refresh;
    }
  }, []);

  const groups: Array<{ id: CompanionSettingsGroup; labelKey: string }> = [
    { id: 'appearance', labelKey: 'settings.appearance' },
    { id: 'languageVoice', labelKey: 'settings.languageVoice' },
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
                <div className="hig-row-label">Speech Synthesis Voice</div>
                <div className="hig-row-sub">Rate: {activeProfile.speechRate.toFixed(2)}×</div>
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
                  value={selectedVoiceURI}
                  onChange={(e) => onSelectVoiceURI(e.target.value)}
                >
                  <option value="">Auto-match ({languages.voiceLocale})</option>
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    speakUtterance(
                      languages.voiceLocale === 'zh-Hans'
                        ? '肌语辅助沟通系统语音测试。'
                        : 'MuscleTalk speech synthesis check.',
                      {
                        rate: activeProfile.speechRate,
                        voiceURI: selectedVoiceURI,
                        voiceLocale: languages.voiceLocale,
                      }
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
