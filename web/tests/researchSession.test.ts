import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import { AacDataContext } from '../src/engine/aacEngine';
import { DEFAULT_EMG_CALIBRATION, parseEmgCsv } from '../src/engine/emgReplay';
import {
  exportResearchEventsCsv,
  exportResearchSummaryCsv,
  RESEARCH_TASKS,
  runReplayTraceThroughResearchEngine,
} from '../src/engine/researchSession';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  UserProfile,
} from '../src/engine/types';

describe('v0.4.1 Research Error Taxonomy & Synthetic CSV Replay-to-Export Validation', () => {
  const twoCommandProfile: UserProfile = {
    ...(rawProfiles[1] as UserProfile), // TWO_COMMAND, explicitConfirmation: true
    uiLayout: 'INDUSTRIAL_LIST',
    explicitConfirmation: true,
    minConfidence: 0.78,
    refractoryMs: 350,
    requireRestBetweenActions: true,
  };

  const ctx: AacDataContext = {
    l1Categories: rawVocab.l1Categories as L1Category[],
    l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
    l3Phrases: rawVocab.l3Phrases as L3Phrase[],
    repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
    profile: twoCommandProfile,
    workspaceMode: 'ENGINEERING_BENCH',
  };

  it('replays a clearly labelled synthetic trace, separates all 5 outcome categories, and never infers EMG errors from Undo or Modal Cancel', () => {
    // Trace navigates L1 -> Health & Body (idx 1) -> Symptoms (idx 0) -> opens confirm modal on "I have pain",
    // intentionally cancels modal once (OPEN to Cancel, CLENCH to Cancel), then re-selects and confirms "I have pain",
    // while also injecting 1 rejected low-conf packet, 1 ground-truth FALSE_ACTIVATION, 1 CLASSIFICATION_ERROR,
    // 1 SELECTION_ERROR, plus an Undo at the end.
    const syntheticBenchmarkCsv = [
      '# dataset_label: SYNTHETIC_VALIDATION_SUITE_V041',
      'timestamp_ms,signal,confidence,rms_mv,source,intended_signal,annotation',
      // 1) Step NEXT to Health & Body (idx 1) & SELECT -> L2_SUBCATEGORIES
      '0,REST,0.99,0.020,SYNTHETIC_TEST,REST,',
      '500,OPEN,0.92,0.440,SYNTHETIC_TEST,OPEN,',
      '900,REST,0.99,0.021,SYNTHETIC_TEST,REST,',
      '1400,CLENCH,0.94,0.680,SYNTHETIC_TEST,CLENCH,',
      '1800,REST,0.99,0.022,SYNTHETIC_TEST,REST,',
      // 2) Low-confidence packet -> REJECTED_INPUT (must NOT increment falseActivationCount)
      '2300,CLENCH,0.49,0.160,SYNTHETIC_TEST,REST,',
      '2700,REST,0.99,0.020,SYNTHETIC_TEST,REST,',
      // 3) SELECT Symptoms (idx 0) -> L3_EXPRESSIONS
      '3200,CLENCH,0.93,0.670,SYNTHETIC_TEST,CLENCH,',
      '3600,REST,0.99,0.021,SYNTHETIC_TEST,REST,',
      // 4) Ground-truth FALSE_ACTIVATION: spurious OPEN while resting (moves focus to idx 1)
      '4100,OPEN,0.89,0.410,SYNTHETIC_TEST,REST,',
      '4500,REST,0.99,0.021,SYNTHETIC_TEST,REST,',
      // 5) Ground-truth CLASSIFICATION_ERROR: intended CLENCH, classifier output OPEN (moves focus to idx 2)
      '5000,OPEN,0.86,0.390,SYNTHETIC_TEST,CLENCH,',
      '5400,REST,0.99,0.022,SYNTHETIC_TEST,REST,',
      // 6) Ground-truth SELECTION_ERROR: timing slip annotated explicitly (moves focus to idx 3)
      '5900,OPEN,0.91,0.430,SYNTHETIC_TEST,OPEN,SELECTION_ERROR',
      '6300,REST,0.99,0.020,SYNTHETIC_TEST,REST,',
      // 7) Open confirm modal on current item, then INTENTIONALLY CANCEL modal (CLENCH on default Cancel)
      '6800,CLENCH,0.92,0.660,SYNTHETIC_TEST,CLENCH,',
      '7200,REST,0.99,0.020,SYNTHETIC_TEST,REST,',
      '8600,CLENCH,0.93,0.670,SYNTHETIC_TEST,CLENCH,',
      '9000,REST,0.99,0.021,SYNTHETIC_TEST,REST,',
      // 8) Step around back to idx 0 ("I have pain", 10 L3 + 1 L4 + 5 dock = 16 targets; from idx 3, 13 NEXT steps -> idx 0)
      ...Array.from({ length: 13 }, (_, k) => {
        const tOpen = 9500 + k * 900;
        const tRest = tOpen + 400;
        return [
          `${tOpen},OPEN,0.92,0.450,SYNTHETIC_TEST,OPEN,`,
          `${tRest},REST,0.99,0.020,SYNTHETIC_TEST,REST,`,
        ].join('\n');
      }),
      // 9) SELECT "I have pain" (opens confirm modal) then OPEN to Speak and SELECT (confirms -> speaks l3-hc-pain & completes Task 1!)
      '21500,CLENCH,0.95,0.720,SYNTHETIC_TEST,CLENCH,',
      '21900,REST,0.99,0.020,SYNTHETIC_TEST,REST,',
      '22400,OPEN,0.91,0.430,SYNTHETIC_TEST,OPEN,',
      '22800,REST,0.99,0.020,SYNTHETIC_TEST,REST,',
      '23300,CLENCH,0.95,0.730,SYNTHETIC_TEST,CLENCH,',
      '23700,REST,0.99,0.020,SYNTHETIC_TEST,REST,',
    ].join('\n');

    const frames = parseEmgCsv(syntheticBenchmarkCsv, DEFAULT_EMG_CALIBRATION);
    const { run, events } = runReplayTraceThroughResearchEngine({
      frames,
      ctx,
      task: RESEARCH_TASKS[0], // task-pain -> l3-hc-pain
      participantId: 'P-SYN-01',
      triggerUndoAtEnd: true,
    });

    // Task completed deterministically at 23,300 ms
    expect(run.completed).toBe(true);
    expect(run.completionTimeMs).toBe(23300);
    expect(run.utteranceCount).toBe(1);
    expect(run.datasetLabel).toBe('SYNTHETIC_VALIDATION_SUITE_V041');
    expect(run.measuredCount).toBe(0);
    expect(run.simulatedCount).toBe(frames.length);

    // Exact 5-way distinction — Undo + Modal Cancel incremented intentionalCancelCount (2), NOT EMG errors!
    expect(run.rejectedInputCount).toBe(1);
    expect(run.falseActivationCount).toBe(1);
    expect(run.classificationErrorCount).toBe(1);
    expect(run.selectionErrorCount).toBe(1);
    expect(run.intentionalCancelCount).toBe(2); // 1 modal cancel + 1 undo

    // Validate exported CSVs contain synthetic labels and all 5 distinct columns
    const eventsCsv = exportResearchEventsCsv(events);
    expect(eventsCsv).toContain('SYNTHETIC_VALIDATION_SUITE_V041');
    expect(eventsCsv).toContain('SYNTHETIC_TEST,SIMULATED');
    expect(eventsCsv).toContain(',FALSE_ACTIVATION,');
    expect(eventsCsv).toContain(',CLASSIFICATION_ERROR,');
    expect(eventsCsv).toContain(',SELECTION_ERROR,');
    expect(eventsCsv).toContain(',INPUT_REJECTED,');
    expect(eventsCsv).toContain(',INTENTIONAL_CANCEL,');

    const summaryCsv = exportResearchSummaryCsv([run]);
    expect(summaryCsv).toContain(
      'false_activation_count,classification_error_count,selection_error_count,rejected_input_count,intentional_cancel_count'
    );
    expect(summaryCsv).toContain('P-SYN-01,SYNTHETIC_VALIDATION_SUITE_V041,task-pain');
    expect(summaryCsv).toContain(',23300,24,1,1,1,1,2,1,51,0,0');
  });
});
