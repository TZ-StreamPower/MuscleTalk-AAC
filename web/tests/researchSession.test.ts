import { describe, expect, it } from 'vitest';
import {
  createTaskRun,
  exportResearchEventsCsv,
  exportResearchSummaryCsv,
  isTaskCompletedByUtterance,
  RESEARCH_TASKS,
  ResearchEventRecord,
} from '../src/engine/researchSession';

describe('v0.4.0 Research Tasks, Event Logging & CSV Export', () => {
  it('evaluates task completion and exports valid RFC-4180 event and summary CSVs with provenance', () => {
    const task = RESEARCH_TASKS[0]; // task-pain -> l3-hc-pain
    expect(isTaskCompletedByUtterance(task, 'l3-hc-pain', 'l2-hc-symptoms', false)).toBe(true);
    expect(isTaskCompletedByUtterance(task, 'l3-dn-water', 'l2-dn-drink-food', false)).toBe(false);

    const repairTask = RESEARCH_TASKS[2];
    expect(isTaskCompletedByUtterance(repairTask, 'rep-slow', undefined, true)).toBe(true);

    const run = createTaskRun({
      task,
      participantId: 'P04',
      controlMode: 'TWO_COMMAND',
      uiLayout: 'INDUSTRIAL_LIST',
      commLocale: 'en',
      nowMs: 10000,
    });
    run.activationCount = 4;
    run.falseActivationCount = 1;
    run.rejectedInputCount = 2;
    run.utteranceCount = 1;
    run.simulatedCount = 3;
    run.measuredCount = 1;
    run.completed = true;
    run.completedAtMs = 18450;
    run.completionTimeMs = 8450;

    const events: ResearchEventRecord[] = [
      {
        seq: 1,
        timestampMs: 10000,
        timestampIso: '2026-12-05T20:00:00.000Z',
        elapsedMs: 0,
        taskId: task.id,
        participantId: 'P04',
        controlMode: 'TWO_COMMAND',
        uiLayout: 'INDUSTRIAL_LIST',
        commLocale: 'en',
        eventType: 'TASK_START',
        source: 'SYSTEM',
        provenance: 'SIMULATED',
        signal: 'START',
        screen: 'L1_CATEGORIES',
        detail: 'Started "Task 1, Report Pain"',
      },
      {
        seq: 2,
        timestampMs: 18450,
        timestampIso: '2026-12-05T20:00:08.450Z',
        elapsedMs: 8450,
        taskId: task.id,
        participantId: 'P04',
        controlMode: 'TWO_COMMAND',
        uiLayout: 'INDUSTRIAL_LIST',
        commLocale: 'en',
        eventType: 'UTTERANCE_SPOKEN',
        source: 'MEASURED_CSV',
        provenance: 'MEASURED',
        signal: 'CLENCH',
        confidence: 0.92,
        rmsMv: 0.68,
        screen: 'FOLLOWUP_VIEW',
        detail: 'I have pain',
      },
    ];

    const evCsv = exportResearchEventsCsv(events);
    expect(evCsv).toContain('provenance');
    expect(evCsv).toContain('MEASURED_CSV,MEASURED');
    expect(evCsv).toContain('"Started ""Task 1, Report Pain"""');

    const sumCsv = exportResearchSummaryCsv([run]);
    expect(sumCsv).toContain('completion_time_ms');
    expect(sumCsv).toContain('8450,4,1,2,1,3,1,0');
  });
});
