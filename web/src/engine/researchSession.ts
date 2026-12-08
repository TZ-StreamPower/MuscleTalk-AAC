import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
} from './aacEngine';
import {
  deriveGroundTruthReplayAnomaly,
  EmgReplayFrame,
  getDataProvenance,
} from './emgReplay';
import {
  createInitialArbiterState,
  evaluateInputPacket,
} from './inputFilter';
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

/**
 * Distinct research event taxonomy (v0.4.1):
 * - FALSE_ACTIVATION: Spurious muscle trigger when no gesture / REST was intended (ground-truth or researcher tag).
 * - CLASSIFICATION_ERROR: Intentional gesture misclassified as a different gesture (ground-truth or researcher tag).
 * - SELECTION_ERROR: Valid gesture classification that selected an unintended UI item / scan timing slip.
 * - INPUT_REJECTED: Input blocked by safety arbiter (low confidence, missing confidence, refractory, needs rest, etc.).
 * - INTENTIONAL_CANCEL: Participant or operator triggered Undo or cancelled confirmation modal — NEVER inferred as an EMG error.
 */
export type ResearchEventType =
  | 'TASK_START'
  | 'TASK_COMPLETE'
  | 'INPUT_ACCEPTED'
  | 'INPUT_REJECTED'
  | 'UTTERANCE_SPOKEN'
  | 'L4_GENERATED'
  | 'L4_SELECTION'
  | 'FALSE_ACTIVATION'
  | 'CLASSIFICATION_ERROR'
  | 'SELECTION_ERROR'
  | 'INTENTIONAL_CANCEL'
  | 'CALIBRATION_APPLIED'
  | 'CONNECTION_CHANGE';

export function redactPrivateSpeechText(
  speechText: string,
  allowPrivateText = false
): string {
  return allowPrivateText ? speechText : '[REDACTED_PRIVATE_TEXT]';
}

export interface ResearchEventRecord {
  seq: number;
  timestampMs: number;
  timestampIso: string;
  elapsedMs: number;
  taskId: string;
  participantId: string;
  datasetLabel: string;
  controlMode: ControlMode;
  uiLayout: UiLayout;
  commLocale: LocaleCode;
  eventType: ResearchEventType;
  source: InputSource | 'SYSTEM';
  provenance: DataProvenance;
  signal: string;
  intendedSignal?: string;
  confidence?: number;
  rmsMv?: number;
  l4LatencyMs?: number;
  l4Provider?: string;
  l4Slot?: string;
  screen: string;
  detail: string;
}

export interface ResearchTaskRun {
  runId: string;
  taskId: string;
  taskTitle: string;
  participantId: string;
  datasetLabel: string;
  controlMode: ControlMode;
  uiLayout: UiLayout;
  commLocale: LocaleCode;
  startedAtMs: number;
  completedAtMs: number | null;
  completionTimeMs: number | null;
  activationCount: number;
  falseActivationCount: number;
  classificationErrorCount: number;
  selectionErrorCount: number;
  rejectedInputCount: number;
  intentionalCancelCount: number;
  utteranceCount: number;
  l4GenerationCount: number;
  l4TotalLatencyMs: number;
  l4CandidateSelectedCount: number;
  l4OriginalFallbackCount: number;
  l4FallbackCount: number;
  simulatedCount: number;
  measuredCount: number;
  touchCount: number;
  completed: boolean;
}

export function createTaskRun(params: {
  task: ResearchTaskDef;
  participantId: string;
  datasetLabel?: string;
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
    datasetLabel: params.datasetLabel?.trim() || 'INTERACTIVE_SIM',
    controlMode: params.controlMode,
    uiLayout: params.uiLayout,
    commLocale: params.commLocale,
    startedAtMs: params.nowMs,
    completedAtMs: null,
    completionTimeMs: null,
    activationCount: 0,
    falseActivationCount: 0,
    classificationErrorCount: 0,
    selectionErrorCount: 0,
    rejectedInputCount: 0,
    intentionalCancelCount: 0,
    utteranceCount: 0,
    l4GenerationCount: 0,
    l4TotalLatencyMs: 0,
    l4CandidateSelectedCount: 0,
    l4OriginalFallbackCount: 0,
    l4FallbackCount: 0,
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
    'dataset_label',
    'task_id',
    'control_mode',
    'ui_layout',
    'comm_locale',
    'event_type',
    'source',
    'provenance',
    'signal',
    'intended_signal',
    'confidence',
    'rms_mv',
    'l4_latency_ms',
    'l4_provider',
    'l4_slot',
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
      e.datasetLabel,
      e.taskId,
      e.controlMode,
      e.uiLayout,
      e.commLocale,
      e.eventType,
      e.source,
      e.provenance,
      e.signal,
      e.intendedSignal ?? '',
      e.confidence ?? '',
      e.rmsMv ?? '',
      e.l4LatencyMs ?? '',
      e.l4Provider ?? '',
      e.l4Slot ?? '',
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
    'dataset_label',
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
    'classification_error_count',
    'selection_error_count',
    'rejected_input_count',
    'intentional_cancel_count',
    'utterance_count',
    'simulated_events',
    'measured_events',
    'touch_events',
    'l4_generation_count',
    'l4_mean_latency_ms',
    'l4_candidate_selected_count',
    'l4_original_fallback_count',
    'l4_fallback_count',
  ].join(',');

  const rows = runs.map((r) =>
    [
      r.runId,
      r.participantId,
      r.datasetLabel,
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
      r.classificationErrorCount,
      r.selectionErrorCount,
      r.rejectedInputCount,
      r.intentionalCancelCount,
      r.utteranceCount,
      r.simulatedCount,
      r.measuredCount,
      r.touchCount,
      r.l4GenerationCount,
      r.l4GenerationCount > 0
        ? Math.round(r.l4TotalLatencyMs / r.l4GenerationCount)
        : '',
      r.l4CandidateSelectedCount,
      r.l4OriginalFallbackCount,
      r.l4FallbackCount,
    ]
      .map(csvCell)
      .join(',')
  );

  return [header, ...rows].join('\n');
}

/**
 * Deterministic headless replay runner for validating labelled synthetic CSV traces
 * through InputArbiter -> aacReducer -> ResearchEventRecord[] & ResearchTaskRun.
 */
export function runReplayTraceThroughResearchEngine(params: {
  frames: EmgReplayFrame[];
  ctx: AacDataContext;
  task: ResearchTaskDef;
  participantId: string;
  triggerUndoAtEnd?: boolean;
}): {
  run: ResearchTaskRun;
  events: ResearchEventRecord[];
} {
  const startMs = params.frames[0]?.timestampMs ?? 0;
  const datasetLabel = params.frames[0]?.datasetLabel ?? 'SYNTHETIC_TEST_TRACE';
  const commLocale = params.ctx.languages?.commLocale ?? 'en';
  const run = createTaskRun({
    task: params.task,
    participantId: params.participantId,
    datasetLabel,
    controlMode: params.ctx.profile.controlMode,
    uiLayout: params.ctx.profile.uiLayout,
    commLocale,
    nowMs: startMs,
  });

  const events: ResearchEventRecord[] = [];
  let seq = 1;
  const pushEv = (
    tsMs: number,
    eventType: ResearchEventType,
    source: InputSource | 'SYSTEM',
    signal: string,
    screen: string,
    detail: string,
    extra?: { intendedSignal?: string; confidence?: number; rmsMv?: number }
  ) => {
    const provenance = getDataProvenance(source);
    events.push({
      seq: seq++,
      timestampMs: tsMs,
      timestampIso: new Date(1700000000000 + tsMs).toISOString(),
      elapsedMs: tsMs - startMs,
      taskId: run.taskId,
      participantId: run.participantId,
      datasetLabel,
      controlMode: run.controlMode,
      uiLayout: run.uiLayout,
      commLocale,
      eventType,
      source,
      provenance,
      signal,
      intendedSignal: extra?.intendedSignal,
      confidence: extra?.confidence,
      rmsMv: extra?.rmsMv,
      screen,
      detail,
    });
  };

  let state = createInitialAacState();
  let arbiter = createInitialArbiterState(true, params.ctx.profile.requireRestBetweenActions);
  pushEv(startMs, 'TASK_START', 'SYSTEM', 'START', state.screen, run.taskTitle);

  let pktSeq = 1;
  for (const frame of params.frames) {
    const evalRes = evaluateInputPacket(
      arbiter,
      {
        signal: frame.signal,
        confidence: frame.confidence,
        seq: pktSeq++,
        timestampMs: frame.timestampMs,
        source: frame.source,
      },
      params.ctx.profile
    );
    arbiter = evalRes.nextArbiter;
    const prov = frame.provenance;
    if (prov === 'SIMULATED') run.simulatedCount++;
    else if (prov === 'MEASURED') run.measuredCount++;
    else run.touchCount++;

    if (!evalRes.accepted) {
      run.rejectedInputCount++;
      pushEv(
        frame.timestampMs,
        'INPUT_REJECTED',
        frame.source,
        frame.signal,
        state.screen,
        `Rejected: ${evalRes.reason}`,
        {
          intendedSignal: frame.intendedSignal,
          confidence: frame.confidence,
          rmsMv: frame.rmsMv,
        }
      );
      continue;
    }

    if (frame.signal !== 'REST') {
      run.activationCount++;
    }
    pushEv(
      frame.timestampMs,
      'INPUT_ACCEPTED',
      frame.source,
      frame.signal,
      state.screen,
      `Mapped to ${evalRes.command}`,
      {
        intendedSignal: frame.intendedSignal,
        confidence: frame.confidence,
        rmsMv: frame.rmsMv,
      }
    );

    const anomaly = deriveGroundTruthReplayAnomaly(frame, true);
    if (anomaly === 'FALSE_ACTIVATION') {
      run.falseActivationCount++;
      pushEv(
        frame.timestampMs,
        'FALSE_ACTIVATION',
        frame.source,
        frame.signal,
        state.screen,
        `Ground-truth false activation (intended=${frame.intendedSignal ?? 'REST'}, actual=${frame.signal})`,
        { intendedSignal: frame.intendedSignal, confidence: frame.confidence, rmsMv: frame.rmsMv }
      );
    } else if (anomaly === 'CLASSIFICATION_ERROR') {
      run.classificationErrorCount++;
      pushEv(
        frame.timestampMs,
        'CLASSIFICATION_ERROR',
        frame.source,
        frame.signal,
        state.screen,
        `Ground-truth classification error (intended=${frame.intendedSignal}, actual=${frame.signal})`,
        { intendedSignal: frame.intendedSignal, confidence: frame.confidence, rmsMv: frame.rmsMv }
      );
    } else if (anomaly === 'SELECTION_ERROR') {
      run.selectionErrorCount++;
      pushEv(
        frame.timestampMs,
        'SELECTION_ERROR',
        frame.source,
        frame.signal,
        state.screen,
        'Ground-truth UI selection / timing slip',
        { intendedSignal: frame.intendedSignal, confidence: frame.confidence, rmsMv: frame.rmsMv }
      );
    } else if (anomaly === 'INTENTIONAL_CANCEL') {
      run.intentionalCancelCount++;
      pushEv(
        frame.timestampMs,
        'INTENTIONAL_CANCEL',
        frame.source,
        frame.signal,
        state.screen,
        'Ground-truth intentional cancellation',
        { intendedSignal: frame.intendedSignal, confidence: frame.confidence, rmsMv: frame.rmsMv }
      );
    }

    const prevSpeechSeq = state.speechEventSeq;
    const hadConfirm = state.pendingConfirm !== null;

    if (evalRes.command === 'NEXT') {
      state = aacReducer(state, { type: 'NEXT' }, params.ctx);
    } else if (evalRes.command === 'PREVIOUS') {
      state = aacReducer(state, { type: 'PREVIOUS' }, params.ctx);
    } else if (evalRes.command === 'BACK') {
      state = aacReducer(state, { type: 'BACK' }, params.ctx);
    } else if (evalRes.command === 'SELECT') {
      state = aacReducer(state, { type: 'SELECT', timestampMs: frame.timestampMs }, params.ctx);
    } else if (evalRes.command === 'IDLE') {
      state = aacReducer(state, { type: 'IDLE' }, params.ctx);
    }

    // Modal cancelled via muscle SELECT on "Cancel" option -> INTENTIONAL_CANCEL (not EMG error!)
    if (hadConfirm && state.pendingConfirm === null && state.speechEventSeq === prevSpeechSeq) {
      run.intentionalCancelCount++;
      pushEv(
        frame.timestampMs,
        'INTENTIONAL_CANCEL',
        frame.source,
        'CANCEL_MODAL',
        state.screen,
        'Confirmation modal cancelled (recorded as intentional cancel; not inferred as EMG error)'
      );
    }

    if (state.speechEventSeq > prevSpeechSeq && state.lastSpoken) {
      run.utteranceCount++;
      const spoken = state.lastSpoken;
      const allowPrivateText = Boolean(params.ctx.aiSettings?.privacyLogCandidateText);
      pushEv(
        frame.timestampMs,
        'UTTERANCE_SPOKEN',
        frame.source,
        spoken.phraseId,
        state.screen,
        redactPrivateSpeechText(spoken.speech, allowPrivateText)
      );
      const matched = params.ctx.l3Phrases.find((p) => p.id === spoken.phraseId);
      if (
        !run.completed &&
        isTaskCompletedByUtterance(
          params.task,
          spoken.phraseId,
          matched?.l2Id,
          Boolean(spoken.isRepair)
        )
      ) {
        run.completed = true;
        run.completedAtMs = frame.timestampMs;
        run.completionTimeMs = frame.timestampMs - startMs;
        pushEv(
          frame.timestampMs,
          'TASK_COMPLETE',
          'SYSTEM',
          'COMPLETE',
          state.screen,
          `Completed in ${run.completionTimeMs} ms`
        );
      }
    }
  }

  if (params.triggerUndoAtEnd) {
    const endTs = (params.frames[params.frames.length - 1]?.timestampMs ?? 0) + 300;
    const prevLen = state.utteranceHistory.length;
    state = aacReducer(state, { type: 'UNDO' }, params.ctx);
    if (state.utteranceHistory.length < prevLen) {
      run.intentionalCancelCount++;
      pushEv(
        endTs,
        'INTENTIONAL_CANCEL',
        'TOUCH',
        'UNDO_UTTERANCE',
        state.screen,
        'Utterance undone (recorded as intentional cancel; not inferred as EMG error)'
      );
    }
  }

  return { run, events };
}
