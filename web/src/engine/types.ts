export type AccentKey = 'terracotta' | 'mutedBlue' | 'sage' | 'stone';

export type SemanticDot = 'amber' | 'emerald' | 'blue' | 'coral' | 'slate';

export type SemanticBlockKey =
  | 'signal-orange'
  | 'steel-blue'
  | 'emerald'
  | 'ochre-brass'
  | 'mist-teal'
  | 'crimson-plum'
  | 'warm-clay'
  | 'indigo-navy'
  | 'neutral-plate';

export type ThemeMode = 'dark' | 'light';

export type DisplayPresentation = 'SYMBOL_TEXT' | 'TEXT_ONLY' | 'SYMBOL_PRIORITY';

export interface AccessibilityDisplayPrefs {
  presentation: DisplayPresentation;
  highContrast: boolean;
  textScale: 1 | 1.15 | 1.3;
  reducedMotion: boolean;
}

export type LocaleCode =
  | 'en'
  | 'zh-Hans'
  | 'es'
  | 'fr'
  | 'de'
  | 'pt'
  | 'ja'
  | 'ko'
  | 'ar'
  | 'hi';

export interface LanguagePreferences {
  uiLocale: LocaleCode;
  commLocale: LocaleCode;
  voiceLocale: LocaleCode;
}

export type IconId =
  | 'speech' | 'cup' | 'medical' | 'wave' | 'compass'
  | 'clock' | 'undo' | 'question' | 'ear' | 'check'
  | 'stop' | 'rest' | 'hand' | 'chair' | 'sensor'
  | 'heart' | 'note' | 'plate' | 'door' | 'sun'
  | 'glasses' | 'pill' | 'alert' | 'bell' | 'music'
  | 'star' | 'back' | 'home' | 'more' | 'prev' | 'spark' | 'settings';

export type MuscleSignal =
  | 'REST'
  | 'OPEN'
  | 'CLENCH'
  | 'CLOSE'
  | 'SWITCH'
  | 'LEFT'
  | 'RIGHT';

export type CanonicalSignal = 'REST' | 'OPEN' | 'CLENCH' | 'SWITCH' | 'LEFT' | 'RIGHT';

export type NavCommand = 'IDLE' | 'SELECT' | 'NEXT' | 'PREVIOUS' | 'BACK';

export type ControlMode = 'BINARY_SCAN' | 'TWO_COMMAND' | 'DIRECTIONAL';

export type UiLayout =
  | 'INDUSTRIAL_LIST'
  | 'CAROUSEL'
  | 'SINGLE_FOCUS'
  | 'GRID_2X2';

export type WorkspaceMode = 'COMMUNICATION' | 'ENGINEERING_BENCH';

export type ConnectionState = 'SIMULATED' | 'BLE_CONNECTED' | 'DISCONNECTED';

export type InputSource =
  | 'EMG_BLE'
  | 'MEASURED_CSV'
  | 'SIMULATED'
  | 'SYNTHETIC_TEST'
  | 'SWITCH'
  | 'TOUCH';

export type DataProvenance = 'SIMULATED' | 'MEASURED' | 'TOUCH';

export type ResearchErrorAnnotation =
  | 'FALSE_ACTIVATION'
  | 'CLASSIFICATION_ERROR'
  | 'SELECTION_ERROR'
  | 'INTENTIONAL_CANCEL';

export interface EmgCalibrationConfig {
  baselineRestMv: number;
  clenchThresholdMv: number;
  openThresholdMv: number;
  smoothingWindowSamples: number;
  calibrationSource: 'DEFAULT' | 'GUIDED_SIMULATED' | 'GUIDED_MEASURED';
  calibratedAtIso?: string;
}

export type RejectionReason =
  | 'PAUSED_DISCONNECTED'
  | 'MISSING_CONFIDENCE'
  | 'UNKNOWN_SIGNAL'
  | 'STALE_SEQ'
  | 'MISSING_SEQ'
  | 'DUPLICATE_SEQ'
  | 'LOW_CONFIDENCE'
  | 'EXPERIMENTAL_BLE_BLOCKED'
  | 'UNMAPPED_SIGNAL'
  | 'NEEDS_REST_REARM'
  | 'REFRACTORY_WINDOW';

export type SignalBindings = Partial<Record<MuscleSignal, NavCommand>>;

export interface FollowUpItem {
  id: string;
  label: string;
  speech: string;
  icon: IconId;
}

export interface L1Category {
  id: string;
  label: string;
  shortLabel: string;
  subtitle: string;
  accent: AccentKey;
  icon: IconId;
}

export interface L2Subcategory {
  id: string;
  l1Id: string;
  label: string;
  shortLabel: string;
  subtitle?: string;
  icon: IconId;
}

export interface L3Phrase {
  id: string;
  l1Id: string;
  l2Id: string;
  label: string;
  speech: string;
  icon: IconId;
  favourite: boolean;
  personalised?: boolean;
  l4Extendable?: boolean;
  translations?: Partial<Record<LocaleCode, { label: string; speech: string }>>;
  followUps: FollowUpItem[];
}

export interface L4StubTemplate {
  id: string;
  label: string;
  prefix?: string;
  suffix?: string;
  icon: IconId;
}

export type L4ProviderKind =
  | 'OFFLINE_TEMPLATES'
  | 'MOCK_LOCAL'
  | 'GEMINI_GATEWAY'
  | 'CLAUDE_GATEWAY';

export type L4TonePreset =
  | 'NATURAL'
  | 'WARM_POLITE'
  | 'DIRECT_CONCISE'
  | 'PATIENT_PACE';

export type L4ContextTag =
  | 'NONE'
  | 'FAMILY_PARTNER'
  | 'CLINICIAN_CARE'
  | 'PUBLIC_SERVICE'
  | 'QUIET_FATIGUED';

export type L4SelectionSlot =
  | 'CANDIDATE_1'
  | 'CANDIDATE_2'
  | 'CANDIDATE_3'
  | 'ORIGINAL_FALLBACK'
  | 'CANCELLED';

export type L4Mode = 'COMPOSE' | 'REPHRASE' | 'CONTINUE';

/** Honest provenance of generated candidates: never label mock output as live. */
export type L4Provenance = 'OFFLINE' | 'MOCK' | 'LIVE';

export type VoiceMood =
  | 'NEUTRAL'
  | 'WARM'
  | 'POLITE'
  | 'REQUESTING'
  | 'ASSERTIVE'
  | 'EMPHATIC'
  | 'REFUSAL'
  | 'CHEERFUL';

export type VoiceIntensity = 'SOFT' | 'NORMAL' | 'STRONG';

export type KokoroVoiceId = 'willow' | 'atlas' | 'reed' | 'nova';

export interface MoodPreset {
  pitchSt: number;
  rate: number;
  volumeFactor: number;
}

export interface VoiceProsody {
  pitch: number;
  rate: number;
  volume: number;
}

export interface VoicePersonality {
  /** Primary selected Kokoro voice persona (`willow` | `atlas` | `reed` | `nova`). */
  voiceId?: KokoroVoiceId;
  /** Independent English Kokoro voice preference (persisted per profile). */
  enVoiceId?: KokoroVoiceId;
  /** Independent Mandarin (`zh-Hans`) Kokoro voice preference (persisted per profile). */
  zhVoiceId?: KokoroVoiceId;
  defaultMood: VoiceMood;
  defaultIntensity: VoiceIntensity;
  favouriteMoods: VoiceMood[];
  pitchOffsetSt: number;
  rateScale: number;
  volume: number;
  resetMoodAfterSpeech: boolean;
  /** Optional user-authored style descriptor (<= 80 chars, never invents personal facts). */
  personaSummary?: string;
  presets: Record<VoiceMood, MoodPreset>;
}

export interface UtteranceVoice {
  voiceId?: KokoroVoiceId;
  mood: VoiceMood;
  intensity: VoiceIntensity;
  prosody: VoiceProsody;
}

export interface AiExtensionSettings {
  enabled: boolean;
  provider: L4ProviderKind;
  tone: L4TonePreset;
  explicitContext: L4ContextTag;
  /** @deprecated v0.5.1+ uses explicit per-session fragment selection (max 3 fragments). */
  combineRecentL3Count: 1 | 2;
  gatewayUrl: string;
  geminiModelId: string;
  claudeModelId: string;
  timeoutMs: number;
  /** Bounded generation output token budget (64..512, default 180). */
  maxOutputTokens?: number;
  /** Explicit user approval gate before live external LLM calls (false = mock testing by default). */
  liveApiApproved?: boolean;
  privacyAllowExternalGateway: boolean;
  privacyLogCandidateText: boolean;
}

export interface L4Candidate {
  id: string;
  label: string;
  speech: string;
  icon: IconId;
  sourceAdapterId: string;
  isOfflineStub: boolean;
  provenance?: L4Provenance;
  slot?: 1 | 2 | 3;
  mood?: VoiceMood;
  intensity?: VoiceIntensity;
}

export interface UserProfile {
  id: string;
  name: string;
  description: string;
  controlMode: ControlMode;
  uiLayout: UiLayout;
  bindings: SignalBindings;
  explicitConfirmation: boolean;
  minConfidence: number;
  refractoryMs: number;
  requireRestBetweenActions: boolean;
  scanIntervalMs: number;
  speechRate: number;
  speechPitch: number;
  audioEarcons: boolean;
  emgCalibration?: EmgCalibrationConfig;
  voice?: VoicePersonality;
}

export interface RawInputPacket {
  signal: MuscleSignal | 'UNKNOWN';
  confidence?: number;
  seq?: number;
  timestampMs: number;
  source: InputSource;
}

export interface InputArbiterState {
  connected: boolean;
  lastSeq: number | null;
  lastActionAtMs: number | null;
  armedByRest: boolean;
  activeSignal: 'IDLE' | CanonicalSignal;
}

export interface InputEvaluation {
  accepted: boolean;
  normalizedSignal: CanonicalSignal | 'UNKNOWN';
  command: NavCommand | null;
  reason?: RejectionReason;
  nextArbiter: InputArbiterState;
}

export type SettingsGroupId =
  | 'appearance'
  | 'languageVoice'
  | 'interaction'
  | 'accessibility'
  | 'aiAssistant'
  | 'voicePersonality';

export type SettingMutationKey =
  | 'TOGGLE_THEME'
  | 'CYCLE_LAYOUT'
  | 'CYCLE_UI_LOCALE'
  | 'CYCLE_COMM_LOCALE'
  | 'CYCLE_VOICE_LOCALE'
  | 'CYCLE_CONTROL_MODE'
  | 'CYCLE_SCAN_SPEED'
  | 'TOGGLE_CONFIRM'
  | 'TOGGLE_EARCONS'
  | 'TOGGLE_REST_REARM'
  | 'TOGGLE_L4_ENABLED'
  | 'CYCLE_L4_PROVIDER'
  | 'CYCLE_L4_TONE'
  | 'CYCLE_L4_CONTEXT'
  | 'CYCLE_L4_MODE'
  | 'CYCLE_VOICE_IDENTITY'
  | 'CYCLE_VOICE_MOOD'
  | 'CYCLE_VOICE_INTENSITY'
  | 'TOGGLE_VOICE_RESET';

export type ScreenId =
  | 'L1_CATEGORIES'
  | 'L2_SUBCATEGORIES'
  | 'L3_EXPRESSIONS'
  | 'L4_EXTENDED'
  | 'FOLLOWUP_VIEW'
  | 'REPAIR_VIEW'
  | 'FAVOURITES_VIEW'
  | 'SETTINGS_ROOT'
  | 'SETTINGS_GROUP';

export interface UtteranceEntry {
  id: string;
  phraseId: string;
  label: string;
  speech: string;
  locale: LocaleCode;
  timestampMs: number;
  level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
  isRepair?: boolean;
  l4Slot?: L4SelectionSlot;
  voice?: UtteranceVoice;
}

export interface PendingConfirmation {
  phraseId: string;
  label: string;
  /** Final wording that will be spoken (mood/intensity applied). */
  speech: string;
  /** Exact user-selected wording before any optional mood styling. */
  baseSpeech: string;
  locale: LocaleCode;
  icon: IconId;
  level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
  sourcePhrase?: L3Phrase;
  isRepair?: boolean;
  l4Slot?: L4SelectionSlot;
  mood: VoiceMood;
  intensity: VoiceIntensity;
  /** Tracks mood/intensity already baked into an L4 candidate to prevent double framing. */
  preStyledMood?: VoiceMood;
  preStyledIntensity?: VoiceIntensity;
  prosody: VoiceProsody;
  adjusting: boolean;
  adjustFocus: number;
  moodNotice: string | null;
  /** Optional wording regeneration counter & status; requires explicit reconfirmation before speech. */
  regenIndex: number;
  regenStatus: 'IDLE' | 'GENERATING' | 'READY';
  reconfirmRequired: boolean;
  latencyMs?: number;
  deduplicated?: boolean;
  /** 0 = Speak Now (default), 1 = Cancel, 2 = Adjust mood / regenerate (optional). */
  modalFocusIndex: 0 | 1 | 2;
}

export type ScanTargetKind =
  | 'L1_ITEM'
  | 'FAVOURITES_HUB'
  | 'SETTINGS_OPEN'
  | 'SETTINGS_GROUP_ITEM'
  | 'SETTING_TOGGLE_ITEM'
  | 'L2_ITEM'
  | 'L3_ITEM'
  | 'L4_OPEN'
  | 'L4_CANDIDATE'
  | 'L4_ORIGINAL_FALLBACK'
  | 'L4_CANCEL'
  | 'L4_MODE'
  | 'L4_FRAGMENT'
  | 'FOLLOWUP_ITEM'
  | 'REPAIR_ITEM'
  | 'PAGE_NEXT'
  | 'DOCK_BACK'
  | 'DOCK_QUICK_TALK'
  | 'DOCK_UNDO'
  | 'DOCK_REPAIR'
  | 'DOCK_HOME';

export interface ScanTarget {
  index: number;
  kind: ScanTargetKind;
  id: string;
  label: string;
  sublabel?: string;
  valueBadge?: string;
  speech?: string;
  levelTag?: string;
  semanticDot?: SemanticDot;
  semanticBlock?: SemanticBlockKey;
  icon: IconId;
  accent?: AccentKey;
  isDock?: boolean;
  hasChevron?: boolean;
  phraseRef?: L3Phrase;
  l4Slot?: L4SelectionSlot;
  settingsGroupRef?: SettingsGroupId;
  settingMutation?: SettingMutationKey;
}

export interface AacState {
  screen: ScreenId;
  returnScreen: ScreenId;
  activeL1Id: string;
  activeL2Id: string;
  activeSettingsGroup: SettingsGroupId;
  pageIndex: number;
  focusIndex: number;
  activePhrase: L3Phrase | null;
  l4Candidates: L4Candidate[] | null;
  l4Status: 'IDLE' | 'GENERATING' | 'READY' | 'FALLBACK_OFFLINE';
  l4Notice: string | null;
  l4Mode: L4Mode;
  /** Explicitly selected extra phrase IDs (max 2) combined with the L3 seed => up to 3 fragments. */
  l4Fragments: string[];
  voiceSession: { mood: VoiceMood; intensity: VoiceIntensity } | null;
  pendingConfirm: PendingConfirmation | null;
  pausedDisconnected: boolean;
  statusBanner: string;
  utteranceHistory: UtteranceEntry[];
  lastSpoken: UtteranceEntry | null;
  speechEventSeq: number;
  pendingSettingMutation: SettingMutationKey | null;
  mutationSeq: number;
  l4CancelSeq: number;
}

export interface TelemetryEvent {
  id: string;
  timestampMs: number;
  source: InputSource | 'SYSTEM';
  provenance: DataProvenance;
  signal: string;
  confidence?: number;
  rmsMv?: number;
  accepted: boolean;
  outcome: string;
}

export interface MuscleTalkConfigBundle {
  version: '0.5.0' | '0.3.0' | '0.2.0';
  exportedAt: string;
  themeMode?: ThemeMode;
  languages?: LanguagePreferences;
  aiSettings?: AiExtensionSettings;
  activeProfileId: string;
  profiles: UserProfile[];
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  l3Phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
}
