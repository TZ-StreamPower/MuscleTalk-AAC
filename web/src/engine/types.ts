export type AccentKey = 'terracotta' | 'mutedBlue' | 'sage' | 'stone';

export type IconId =
  | 'speech' | 'cup' | 'medical' | 'wave' | 'compass'
  | 'clock' | 'undo' | 'question' | 'ear' | 'check'
  | 'stop' | 'rest' | 'hand' | 'chair' | 'sensor'
  | 'heart' | 'note' | 'plate' | 'door' | 'sun'
  | 'glasses' | 'pill' | 'alert' | 'bell' | 'music'
  | 'star' | 'back' | 'home' | 'more';

export type InputMode = 'EMG_TWO_ACTION' | 'SINGLE_SWITCH_SCAN';

export type RawGesture = 'OPEN' | 'CLOSE' | 'REST' | 'SWITCH';

export type InputSource = 'EMG_BLE' | 'EMG_SIM' | 'SWITCH' | 'TOUCH';

export type RejectionReason =
  | 'PAUSED_DISCONNECTED'
  | 'DUPLICATE_SEQ'
  | 'LOW_CONFIDENCE'
  | 'NEEDS_REST_REARM'
  | 'REFRACTORY_WINDOW';

export interface FollowUpItem {
  id: string;
  label: string;
  speech: string;
  icon: IconId;
}

export interface PhraseItem {
  id: string;
  scenarioId: string;
  label: string;
  speech: string;
  icon: IconId;
  favourite: boolean;
  followUps: FollowUpItem[];
}

export interface ScenarioMeta {
  id: string;
  label: string;
  shortLabel: string;
  subtitle: string;
  accent: AccentKey;
  icon: IconId;
}

export interface UserProfile {
  id: string;
  name: string;
  description: string;
  inputMode: InputMode;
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
  gesture: RawGesture;
  confidence: number;
  seq?: number;
  timestampMs: number;
  source: InputSource;
}

export interface InputArbiterState {
  connected: boolean;
  lastSeq: number | null;
  lastActionAtMs: number | null;
  armedByRest: boolean;
  activeGesture: 'IDLE' | RawGesture;
}

export interface InputEvaluation {
  accepted: boolean;
  intent: 'NEXT' | 'SELECT' | 'IDLE' | null;
  reason?: RejectionReason;
  nextArbiter: InputArbiterState;
}

export type ScreenId =
  | 'HOME_HUB'
  | 'CATEGORY_GRID'
  | 'FOLLOWUP_GRID'
  | 'REPAIR_GRID'
  | 'FAVOURITES_GRID';

export interface UtteranceEntry {
  id: string;
  phraseId: string;
  label: string;
  speech: string;
  timestampMs: number;
  isRepair?: boolean;
}

export interface PendingConfirmation {
  phraseId: string;
  label: string;
  speech: string;
  icon: IconId;
  sourcePhrase?: PhraseItem;
  isRepair?: boolean;
  modalFocusIndex: 0 | 1; // 0 = Confirm & Speak, 1 = Cancel
}

export interface ScanTarget {
  index: number;
  kind: 'SCENARIO' | 'FAVOURITES_HUB' | 'PHRASE' | 'FOLLOWUP' | 'REPAIR_ITEM' | 'PAGE_NEXT' | 'DOCK_BACK' | 'DOCK_UNDO' | 'DOCK_REPAIR' | 'DOCK_HOME';
  id: string;
  label: string;
  sublabel?: string;
  speech?: string;
  icon: IconId;
  accent?: AccentKey;
  phraseRef?: PhraseItem;
}

export interface AacState {
  screen: ScreenId;
  returnScreen: ScreenId;
  activeScenarioId: string;
  pageIndex: number;
  focusIndex: number;
  activePhrase: PhraseItem | null;
  pendingConfirm: PendingConfirmation | null;
  pausedDisconnected: boolean;
  statusBanner: string;
  utteranceHistory: UtteranceEntry[];
  lastSpoken: UtteranceEntry | null;
}

export interface TelemetryEvent {
  id: string;
  timestampMs: number;
  source: InputSource | 'SYSTEM';
  gesture: string;
  confidence?: number;
  accepted: boolean;
  outcome: string;
}

export interface MuscleTalkConfigBundle {
  version: '0.1.0';
  exportedAt: string;
  activeProfileId: string;
  profiles: UserProfile[];
  phrases: PhraseItem[];
  repairPhrases: FollowUpItem[];
}
