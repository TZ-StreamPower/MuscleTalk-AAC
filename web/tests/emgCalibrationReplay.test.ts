import { describe, expect, it } from 'vitest';
import {
  classifyRmsEnvelope,
  computeCalibrationFromSamples,
  DEFAULT_EMG_CALIBRATION,
  deriveGroundTruthReplayAnomaly,
  getDataProvenance,
  parseEmgCsv,
  SAMPLE_SIMULATED_REPLAY_CSV,
} from '../src/engine/emgReplay';

describe('v0.4.1 EMG Calibration, Synthetic CSV Replay & Ground-Truth Provenance', () => {
  it('computes calibration thresholds from rest & clench samples and classifies RMS envelopes', () => {
    const cal = computeCalibrationFromSamples({
      restSamplesMv: [0.02, 0.03, 0.025],
      clenchSamplesMv: [0.78, 0.84],
      source: 'GUIDED_SIMULATED',
    });

    expect(cal.baselineRestMv).toBeCloseTo(0.025, 3);
    expect(cal.clenchThresholdMv).toBeGreaterThan(0.3);
    expect(cal.clenchThresholdMv).toBeLessThan(0.45);
    expect(cal.calibrationSource).toBe('GUIDED_SIMULATED');

    expect(classifyRmsEnvelope(0.025, cal).signal).toBe('REST');
    const clench = classifyRmsEnvelope(0.75, cal);
    expect(clench.signal).toBe('CLENCH');
    expect(clench.confidence).toBeGreaterThanOrEqual(0.8);

    const weak = classifyRmsEnvelope(0.16, cal);
    expect(weak.confidence).toBeLessThan(0.75);
  });

  it('parses clearly labelled SYNTHETIC_TEST and MEASURED_CSV traces and derives ground-truth anomalies only when labelled', () => {
    const synFrames = parseEmgCsv(SAMPLE_SIMULATED_REPLAY_CSV, DEFAULT_EMG_CALIBRATION);
    expect(synFrames.length).toBe(15);
    expect(synFrames.every((f) => f.source === 'SYNTHETIC_TEST')).toBe(true);
    expect(synFrames.every((f) => f.provenance === 'SIMULATED')).toBe(true);
    expect(synFrames[0].datasetLabel).toBe('SYNTHETIC_BENCHMARK_V041 (NOT_MEASURED_EMG)');

    // Spurious activation during intended REST -> FALSE_ACTIVATION
    expect(
      deriveGroundTruthReplayAnomaly({ signal: 'CLENCH', intendedSignal: 'REST' }, true)
    ).toBe('FALSE_ACTIVATION');

    // Misclassified active gesture -> CLASSIFICATION_ERROR
    expect(
      deriveGroundTruthReplayAnomaly({ signal: 'OPEN', intendedSignal: 'CLENCH' }, true)
    ).toBe('CLASSIFICATION_ERROR');

    // Rejected packet -> null (logged as INPUT_REJECTED, not accepted EMG error)
    expect(
      deriveGroundTruthReplayAnomaly({ signal: 'CLENCH', intendedSignal: 'REST' }, false)
    ).toBeNull();

    const measuredRawCsv = [
      'timestamp_ms,rms_mv,channel,source',
      '0,0.022,FLEXOR,MEASURED_CSV',
      '600,0.690,FLEXOR,MEASURED_CSV',
      '1100,0.020,FLEXOR,MEASURED_CSV',
    ].join('\n');

    const measuredFrames = parseEmgCsv(measuredRawCsv, DEFAULT_EMG_CALIBRATION);
    expect(measuredFrames).toHaveLength(3);
    expect(measuredFrames[0].signal).toBe('REST');
    expect(measuredFrames[1].signal).toBe('CLENCH');
    expect(measuredFrames.every((f) => f.provenance === 'MEASURED')).toBe(true);
    expect(getDataProvenance('EMG_BLE')).toBe('MEASURED');
    expect(getDataProvenance('SYNTHETIC_TEST')).toBe('SIMULATED');
  });
});
