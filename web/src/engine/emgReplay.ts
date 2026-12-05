import {
  DataProvenance,
  EmgCalibrationConfig,
  InputSource,
  MuscleSignal,
} from './types';

export const DEFAULT_EMG_CALIBRATION: EmgCalibrationConfig = {
  baselineRestMv: 0.025,
  clenchThresholdMv: 0.35,
  openThresholdMv: 0.25,
  smoothingWindowSamples: 5,
  calibrationSource: 'DEFAULT',
};

export interface EmgReplayFrame {
  index: number;
  timestampMs: number;
  signal: MuscleSignal;
  confidence: number;
  rmsMv?: number;
  source: InputSource;
  provenance: DataProvenance;
}

/**
 * Strictly separates simulated / synthetic inputs from measured EMG hardware or CSV recordings.
 */
export function getDataProvenance(source: InputSource | 'SYSTEM'): DataProvenance {
  if (source === 'EMG_BLE' || source === 'MEASURED_CSV') {
    return 'MEASURED';
  }
  if (source === 'TOUCH') {
    return 'TOUCH';
  }
  return 'SIMULATED';
}

export function computeCalibrationFromSamples(params: {
  restSamplesMv: number[];
  clenchSamplesMv: number[];
  openSamplesMv?: number[];
  source: 'GUIDED_SIMULATED' | 'GUIDED_MEASURED';
  smoothingWindowSamples?: number;
}): EmgCalibrationConfig {
  const mean = (arr: number[], fallback: number) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : fallback;

  const restMean = Math.max(0.005, mean(params.restSamplesMv, 0.025));
  const clenchPeak = Math.max(restMean + 0.08, mean(params.clenchSamplesMv, 0.72));
  const openPeak = Math.max(
    restMean + 0.06,
    mean(params.openSamplesMv ?? [], restMean + (clenchPeak - restMean) * 0.75)
  );

  const clenchThresholdMv = Number((restMean + (clenchPeak - restMean) * 0.42).toFixed(3));
  const openThresholdMv = Number((restMean + (openPeak - restMean) * 0.42).toFixed(3));

  return {
    baselineRestMv: Number(restMean.toFixed(3)),
    clenchThresholdMv,
    openThresholdMv,
    smoothingWindowSamples: params.smoothingWindowSamples ?? 5,
    calibrationSource: params.source,
    calibratedAtIso: new Date().toISOString(),
  };
}

/**
 * Thresholds a raw surface-EMG RMS envelope (mV) into a discrete MuscleSignal + confidence
 * using the active EmgCalibrationConfig.
 */
export function classifyRmsEnvelope(
  rmsMv: number,
  calibration: EmgCalibrationConfig,
  channel: 'FLEXOR' | 'EXTENSOR' = 'FLEXOR'
): { signal: MuscleSignal; confidence: number } {
  const baseline = Math.max(0.001, calibration.baselineRestMv);
  if (rmsMv <= baseline * 2.2) {
    const restMargin = Math.max(0, 1 - rmsMv / (baseline * 3.0));
    return { signal: 'REST', confidence: Number(Math.min(0.99, 0.75 + restMargin * 0.24).toFixed(2)) };
  }

  const threshold =
    channel === 'EXTENSOR' ? calibration.openThresholdMv : calibration.clenchThresholdMv;
  if (rmsMv >= threshold) {
    const ratio = (rmsMv - threshold) / Math.max(0.05, threshold);
    const conf = Math.min(0.99, 0.78 + ratio * 0.22);
    return {
      signal: channel === 'EXTENSOR' ? 'OPEN' : 'CLENCH',
      confidence: Number(conf.toFixed(2)),
    };
  }

  // Sub-threshold contraction: uncertain so InputArbiter rejects cleanly
  return {
    signal: channel === 'EXTENSOR' ? 'OPEN' : 'CLENCH',
    confidence: Number(Math.max(0.42, (rmsMv / Math.max(0.05, threshold)) * 0.72).toFixed(2)),
  };
}

function normalizeSourceToken(raw: string | undefined): InputSource {
  const up = (raw ?? '').trim().toUpperCase();
  if (up === 'MEASURED_CSV' || up === 'MEASURED_EMG' || up === 'MEASURED') {
    return 'MEASURED_CSV';
  }
  if (up === 'EMG_BLE' || up === 'BLE') {
    return 'EMG_BLE';
  }
  if (up === 'SWITCH') {
    return 'SWITCH';
  }
  return 'SIMULATED';
}

function parseSignalToken(raw: string | undefined): MuscleSignal | null {
  const up = (raw ?? '').trim().toUpperCase();
  if (up === 'REST' || up === 'IDLE') return 'REST';
  if (up === 'OPEN') return 'OPEN';
  if (up === 'CLENCH' || up === 'CLOSE') return 'CLENCH';
  if (up === 'SWITCH') return 'SWITCH';
  if (up === 'LEFT') return 'LEFT';
  if (up === 'RIGHT') return 'RIGHT';
  return null;
}

/**
 * Parses a CSV signal trace for deterministic replay.
 * Supports headers:
 *   timestamp_ms,signal,confidence,rms_mv,source
 *   timestamp_ms,rms_mv,channel,source
 */
export function parseEmgCsv(
  csvText: string,
  calibration: EmgCalibrationConfig = DEFAULT_EMG_CALIBRATION
): EmgReplayFrame[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one signal sample.');
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idxTime = headers.indexOf('timestamp_ms');
  const idxSig = headers.indexOf('signal');
  const idxConf = headers.indexOf('confidence');
  const idxRms = headers.indexOf('rms_mv');
  const idxChan = headers.indexOf('channel');
  const idxSrc = headers.indexOf('source');

  if (idxTime < 0 || (idxSig < 0 && idxRms < 0)) {
    throw new Error('CSV header requires timestamp_ms and either signal or rms_mv.');
  }

  const frames: EmgReplayFrame[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = lines[r].split(',').map((c) => c.trim());
    const ts = Number(cols[idxTime]);
    if (!Number.isFinite(ts) || ts < 0) continue;

    const rmsMv = idxRms >= 0 && cols[idxRms] !== '' ? Number(cols[idxRms]) : undefined;
    const validRms = rmsMv !== undefined && Number.isFinite(rmsMv) ? rmsMv : undefined;
    const source = normalizeSourceToken(idxSrc >= 0 ? cols[idxSrc] : undefined);
    const provenance = getDataProvenance(source);

    let signal = idxSig >= 0 ? parseSignalToken(cols[idxSig]) : null;
    let confidence =
      idxConf >= 0 && cols[idxConf] !== '' && Number.isFinite(Number(cols[idxConf]))
        ? Number(cols[idxConf])
        : undefined;

    if (!signal && validRms !== undefined) {
      const chRaw = idxChan >= 0 ? cols[idxChan]?.toUpperCase() : '';
      const ch = chRaw === 'EXTENSOR' || chRaw === 'OPEN' ? 'EXTENSOR' : 'FLEXOR';
      const classified = classifyRmsEnvelope(validRms, calibration, ch);
      signal = classified.signal;
      if (confidence === undefined) confidence = classified.confidence;
    }

    if (!signal) continue;
    frames.push({
      index: frames.length,
      timestampMs: ts,
      signal,
      confidence: confidence ?? 0.9,
      rmsMv: validRms,
      source,
      provenance,
    });
  }

  if (frames.length === 0) {
    throw new Error('No valid EMG replay frames found in CSV.');
  }
  return frames;
}

export const SAMPLE_SIMULATED_REPLAY_CSV = [
  'timestamp_ms,signal,confidence,rms_mv,source',
  '0,REST,0.98,0.021,SIMULATED',
  '500,OPEN,0.91,0.440,SIMULATED',
  '900,REST,0.97,0.024,SIMULATED',
  '1400,CLENCH,0.93,0.680,SIMULATED',
  '1800,REST,0.98,0.022,SIMULATED',
  '2300,CLENCH,0.52,0.180,SIMULATED',
  '2700,REST,0.97,0.020,SIMULATED',
  '3200,CLENCH,0.92,0.710,SIMULATED',
  '3600,REST,0.98,0.023,SIMULATED',
].join('\n');
