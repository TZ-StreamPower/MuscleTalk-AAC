import { describe, expect, it } from 'vitest';
import {
  classifyRmsEnvelope,
  computeCalibrationFromSamples,
  DEFAULT_EMG_CALIBRATION,
  getDataProvenance,
  parseEmgCsv,
  SAMPLE_SIMULATED_REPLAY_CSV,
} from '../src/engine/emgReplay';

describe('v0.4.0 EMG Calibration, CSV Signal Replay & Simulated/Measured Provenance', () => {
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

    // Sub-threshold contraction returns low confidence for safe rejection
    const weak = classifyRmsEnvelope(0.16, cal);
    expect(weak.confidence).toBeLessThan(0.75);
  });

  it('parses both classified and raw RMS CSVs while strictly separating SIMULATED vs MEASURED provenance', () => {
    const simFrames = parseEmgCsv(SAMPLE_SIMULATED_REPLAY_CSV, DEFAULT_EMG_CALIBRATION);
    expect(simFrames.length).toBe(9);
    expect(simFrames.every((f) => f.provenance === 'SIMULATED')).toBe(true);
    expect(simFrames.every((f) => f.source === 'SIMULATED')).toBe(true);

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
    expect(getDataProvenance('SIMULATED')).toBe('SIMULATED');
  });
});
