export type AccentKey = 'terracotta' | 'mutedBlue' | 'sage' | 'stone';

export type IconId =
  | 'speech' | 'cup' | 'medical' | 'wave' | 'compass'
  | 'clock' | 'undo' | 'question' | 'ear' | 'check'
  | 'stop' | 'rest' | 'hand' | 'chair' | 'sensor'
  | 'heart' | 'note' | 'plate' | 'door' | 'sun'
  | 'glasses' | 'pill' | 'alert' | 'bell' | 'music'
  | 'star' | 'back' | 'home' | 'more' | 'prev' | 'spark';

/**
 * Raw muscle / switch / simulated directional signals.
 * Note: LEFT and RIGHT are experimental wrist-deviation inputs (simulated only in v0.2.0).
 */
export type MuscleSignal =
  | 'REST'
  | 'OPEN'
  | 'CLENCH'
  | 'CLOSE'
  | 'SWITCH'
  | 'LEFT'
  | 'RIGHT';

export type CanonicalSignal = 'REST' | 'OPEN' | 'CLENCH' | 'SWITCH' | 'LEFT' | 'RIGHT';

/**
 * Decoupled navigation commands consumed by the AAC state machine.
 */
export type NavCommand = 'IDLE' | 'SELECT' | 'NEXT' | 'PREVIOUS';

export type ControlMode = 'BINARY_SCAN' | 'TWO_COMMAND' | 'DIRECTIONAL';

export type UiLayout = 'CAROUSEL' | 'SINGLE_FOCUS' | 'GRID_2X2';

export type WorkspaceMode = 'COMMUNICATION' | 'ENGINEERING_BENCH';

export type ConnectionState = 'SIMULATED' | 'BLE_CONNECTED' | 'DISCONNECTED';

export type InputSource = 'EMG_BLE' | 'SIMULATED' | 'SWITCH' | 'TOUCH';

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
  followUps: FollowUpItem[];
}

export interface L4StubTemplate {
  id: string;
  label: string;
  prefix?: string;
  suffix?: string;
  icon: IconId;
}

export interface L4Candidate {
  id: string;
  label: string;
  speech: string;
  icon: IconId;
  sourceAdapterId: string;
  isOfflineStub: boolean;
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

export type ScreenId =
  | 'L1_CATEGORIES'
  | 'L2_SUBCATEGORIES'
  | 'L3_EXPRESSIONS'
  | 'L4_EXTENDED'
  | 'FOLLOWUP_VIEW'
  | 'REPAIR_VIEW'
  | 'FAVOURITES_VIEW';

export interface UtteranceEntry {
  id: string;
  phraseId: string;
  label: string;
  speech: string;
  timestampMs: number;
  level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
  isRepair?: boolean;
}

export interface PendingConfirmation {
  phraseId: string;
  label: string;
  speech: string;
  icon: IconId;
  level: 'L3' | 'L4' | 'FOLLOWUP' | 'REPAIR';
  sourcePhrase?: L3Phrase;
  isRepair?: boolean;
  modalFocusIndex: 0 | 1; // 0 = Speak Now, 1 = Cancel
}

export type ScanTargetKind =
  | 'L1_ITEM'
  | 'FAVOURITES_HUB'
  | 'L2_ITEM'
  | 'L3_ITEM'
  | 'L4_OPEN'
  | 'L4_CANDIDATE'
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
  speech?: string;
  levelTag?: 'L1' | 'L2' | 'L3' | 'L4' | 'FAV' | 'REP';
  icon: IconId;
  accent?: AccentKey;
  isDock?: boolean;
  phraseRef?: L3Phrase;
}

export interface AacState {
  screen: ScreenId;
  returnScreen: ScreenId;
  activeL1Id: string;
  activeL2Id: string;
  pageIndex: number;
  focusIndex: number;
  activePhrase: L3Phrase | null;
  pendingConfirm: PendingConfirmation | null;
  pausedDisconnected: boolean;
  statusBanner: string;
  utteranceHistory: UtteranceEntry[];
  lastSpoken: UtteranceEntry | null;
  /**
   * Monotonic counter incremented ONLY when a new utterance is committed to speech.
   * Prevents UNDO or state hydration from triggering unintended speech synthesis.
   */
  speechEventSeq: number;
}

export interface TelemetryEvent {
  id: string;
  timestampMs: number;
  source: InputSource | 'SYSTEM';
  signal: string;
  confidence?: number;
  accepted: boolean;
  outcome: string;
}

export interface MuscleTalkConfigBundle {
  version: '0.2.0';
  exportedAt: string;
  activeProfileId: string;
  profiles: UserProfile[];
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  l3Phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
}
