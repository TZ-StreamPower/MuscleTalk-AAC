export type AccentKey = 'terracotta' | 'mutedBlue' | 'sage' | 'stone';

export type SemanticDot = 'amber' | 'emerald' | 'blue' | 'coral' | 'slate';

export type ThemeMode = 'dark' | 'light';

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

export type NavCommand = 'IDLE' | 'SELECT' | 'NEXT' | 'PREVIOUS';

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

export interface AiExtensionSettings {
  enabled: boolean;
  provider: L4ProviderKind;
  tone: L4TonePreset;
  explicitContext: L4ContextTag;
  combineRecentL3Count: 1 | 2;
  gatewayUrl: string;
  timeoutMs: number;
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
  slot?: 1 | 2 | 3;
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
}

export interface RawInputPacket {
  signal: MuscleSignal;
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
  normalizedSignal: CanonicalSignal;
  command: NavCommand | null;
  reason?: RejectionReason;
  nextArbiter: InputArbiterState;
}

export type SettingsGroupId =
  | 'appearance'
  | 'languageVoice'
  | 'interaction'
  | 'accessibility'
  | 'aiAssistant';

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
  | 'CYCLE_L4_CONTEXT';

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
}

export interface PendingConfirmation {
  phraseId: string;
  label: string;
  speech: string;
  locale: LocaleCode;
  icon: IconId;
  level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
  sourcePhrase?: L3Phrase;
  isRepair?: boolean;
  l4Slot?: L4SelectionSlot;
  modalFocusIndex: 0 | 1;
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
