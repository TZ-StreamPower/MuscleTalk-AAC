import {
  ControlMode,
  DataProvenance,
  InputSource,
  LocaleCode,
  UiLayout,
} from './types';

export interface ResearchTaskDef {
  id: string;
  title: string;
  instruction: string;
  targetPhraseIds?: string[];
  targetL2Id?: string;
  requiresRepair?: boolean;
}

export const RESEARCH_TASKS: ResearchTaskDef[] = [
  {
    id: 'task-pain',
    title: 'Task 1 · Report Pain (Health)',
    instruction: 'Navigate Health & Body -> Symptoms -> Speak "I have pain".',
    targetPhraseIds: ['l3-hc-pain'],
  },
  {
    id: 'task-water',
    title: 'Task 2 · Request Water (Daily Needs)',
    instruction: 'Navigate Daily Needs -> Drink & Food -> Speak "Water, please".',
    targetPhraseIds: ['l3-dn-water'],
  },
  {
    id: 'task-repair',
    title: 'Task 3 · Communication Repair',
    instruction: 'Open Repair and speak any clarification phrase (e.g. "Slow down").',
    requiresRepair: true,
  },
  {
    id: 'task-autonomy',
    title: 'Task 4 · Autonomy & Consent',
    instruction: 'Navigate Mood & Wellbeing -> My Choices -> Speak any autonomy phrase.',
    targetL2Id: 'l2-fw-autonomy',
  },
  {
    id: 'task-shopping',
    title: 'Task 5 · Shopping & Payment',
    instruction: 'Navigate Daily Needs -> Shopping -> Speak any shopping/payment phrase.',
    targetL2Id: 'l2-dn-shopping',
  },
];

export type ResearchEventType =
  | 'TASK_START'
  | 'TASK_COMPLETE'
  | 'INPUT_ACCEPTED'
  | 'INPUT_REJECTED'
  | 'UTTERANCE_SPOKEN'
  | 'FALSE_ACTIVATION'
  | 'CALIBRATION_APPLIED'
  | 'CONNECTION_CHANGE';

export interface ResearchEventRecord {
  seq: number;
  timestampMs: number;
  timestampIso: string;
  elapsedMs: number;
  taskId: string;
  participantId: string;
  controlMode: ControlMode;
  uiLayout: UiLayout;
  commLocale: LocaleCode;
  eventType: ResearchEventType;
  source: InputSource | 'SYSTEM';
  provenance: DataProvenance;
  signal: string;
  confidence?: number;
  rmsMv?: number;
  screen: string;
  detail: string;
}

export interface ResearchTaskRun {
  runId: string;
  taskId: string;
  taskTitle: string;
  participantId: string;
  controlMode: ControlMode;
  uiLayout: UiLayout;
  commLocale: LocaleCode;
  startedAtMs: number;
  completedAtMs: number | null;
  completionTimeMs: number | null;
  activationCount: number;
  rejectedInputCount: number;
  falseActivationCount: number;
  utteranceCount: number;
  simulatedCount: number;
  measuredCount: number;
  touchCount: number;
  completed: boolean;
}

export function createTaskRun(params: {
  task: ResearchTaskDef;
  participantId: string;
  controlMode: ControlMode;
  uiLayout: UiLayout;
  commLocale: LocaleCode;
  nowMs: number;
}): ResearchTaskRun {
  return {
    runId: `${params.task.id}-${params.nowMs}`,
    taskId: params.task.id,
    taskTitle: params.task.title,
    participantId: params.participantId.trim() || 'P01',
    controlMode: params.controlMode,
    uiLayout: params.uiLayout,
    commLocale: params.commLocale,
    startedAtMs: params.nowMs,
    completedAtMs: null,
    completionTimeMs: null,
    activationCount: 0,
    rejectedInputCount: 0,
    falseActivationCount: 0,
    utteranceCount: 0,
    simulatedCount: 0,
    measuredCount: 0,
    touchCount: 0,
    completed: false,
  };
}

export function isTaskCompletedByUtterance(
  task: ResearchTaskDef,
  phraseId: string,
  l2Id: string | undefined,
  isRepair: boolean
): boolean {
  if (task.requiresRepair) return isRepair;
  if (task.targetPhraseIds && task.targetPhraseIds.includes(phraseId)) return true;
  if (task.targetL2Id && l2Id === task.targetL2Id) return true;
  return false;
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportResearchEventsCsv(events: ResearchEventRecord[]): string {
  const header = [
    'seq',
    'timestamp_iso',
    'timestamp_ms',
    'elapsed_ms',
    'participant_id',
    'task_id',
    'control_mode',
    'ui_layout',
    'comm_locale',
    'event_type',
    'source',
    'provenance',
    'signal',
    'confidence',
    'rms_mv',
    'screen',
    'detail',
  ].join(',');

  const rows = events.map((e) =>
    [
      e.seq,
      e.timestampIso,
      e.timestampMs,
      e.elapsedMs,
      e.participantId,
      e.taskId,
      e.controlMode,
      e.uiLayout,
      e.commLocale,
      e.eventType,
      e.source,
      e.provenance,
      e.signal,
      e.confidence ?? '',
      e.rmsMv ?? '',
      e.screen,
      e.detail,
    ]
      .map(csvCell)
      .join(',')
  );

  return [header, ...rows].join('\n');
}

export function exportResearchSummaryCsv(runs: ResearchTaskRun[]): string {
  const header = [
    'run_id',
    'participant_id',
    'task_id',
    'task_title',
    'control_mode',
    'ui_layout',
    'comm_locale',
    'completed',
    'started_at_ms',
    'completed_at_ms',
    'completion_time_ms',
    'activation_count',
    'false_activation_count',
    'rejected_input_count',
    'utterance_count',
    'simulated_events',
    'measured_events',
    'touch_events',
  ].join(',');

  const rows = runs.map((r) =>
    [
      r.runId,
      r.participantId,
      r.taskId,
      r.taskTitle,
      r.controlMode,
      r.uiLayout,
      r.commLocale,
      r.completed,
      r.startedAtMs,
      r.completedAtMs ?? '',
      r.completionTimeMs ?? '',
      r.activationCount,
      r.falseActivationCount,
      r.rejectedInputCount,
      r.utteranceCount,
      r.simulatedCount,
      r.measuredCount,
      r.touchCount,
    ]
      .map(csvCell)
      .join(',')
  );

  return [header, ...rows].join('\n');
}
