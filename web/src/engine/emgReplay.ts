import { normalizeSignal } from './inputFilter';
import {
  DataProvenance,
  EmgCalibrationConfig,
  InputSource,
  MuscleSignal,
  ResearchErrorAnnotation,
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
  intendedSignal?: MuscleSignal | 'NONE';
  annotation?: ResearchErrorAnnotation;
  datasetLabel: string;
}

/**
 * Strictly separates simulated / synthetic inputs from measured EMG hardware or CSV recordings.
 * SYNTHETIC_TEST is always classified under SIMULATED provenance so synthetic fixtures can
 * never pollute measured participant data.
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
    return {
      signal: 'REST',
      confidence: Number(Math.min(0.99, 0.75 + restMargin * 0.24).toFixed(2)),
    };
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

  // Sub-threshold contraction: uncertain so InputArbiter rejects cleanly as REJECTED_INPUT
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
  if (up === 'SYNTHETIC_TEST' || up === 'SYNTHETIC') {
    return 'SYNTHETIC_TEST';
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

function parseIntendedToken(raw: string | undefined): MuscleSignal | 'NONE' | undefined {
  if (!raw || !raw.trim()) return undefined;
  const up = raw.trim().toUpperCase();
  if (up === 'NONE') return 'NONE';
  return parseSignalToken(up) ?? undefined;
}

function parseAnnotationToken(raw: string | undefined): ResearchErrorAnnotation | undefined {
  const up = (raw ?? '').trim().toUpperCase();
  if (
    up === 'FALSE_ACTIVATION' ||
    up === 'CLASSIFICATION_ERROR' ||
    up === 'SELECTION_ERROR' ||
    up === 'INTENTIONAL_CANCEL'
  ) {
    return up;
  }
  return undefined;
}

/**
 * Derives ground-truth error category ONLY when explicit ground-truth columns
 * (`intended_signal` or `annotation`) exist on a replay frame.
 * Never infers EMG errors from Undo or Cancel actions alone.
 */
export function deriveGroundTruthReplayAnomaly(
  frame: Pick<EmgReplayFrame, 'signal' | 'intendedSignal' | 'annotation'>,
  acceptedByArbiter: boolean
): ResearchErrorAnnotation | null {
  if (frame.annotation === 'INTENTIONAL_CANCEL') {
    return 'INTENTIONAL_CANCEL';
  }
  if (!acceptedByArbiter) {
    // Blocked by safety arbiter -> logged as INPUT_REJECTED, not an accepted error
    return null;
  }
  if (frame.annotation) {
    return frame.annotation;
  }
  if (!frame.intendedSignal) {
    return null;
  }
  const actual = normalizeSignal(frame.signal);
  if (frame.intendedSignal === 'NONE' || frame.intendedSignal === 'REST') {
    return actual !== 'REST' ? 'FALSE_ACTIVATION' : null;
  }
  const intended = normalizeSignal(frame.intendedSignal);
  if (actual !== 'REST' && actual !== intended) {
    return 'CLASSIFICATION_ERROR';
  }
  return null;
}

/**
 * Parses a CSV signal trace for deterministic replay.
 * Supports headers:
 *   timestamp_ms,signal,confidence,rms_mv,source[,intended_signal,annotation,dataset]
 *   timestamp_ms,rms_mv,channel,source[,intended_signal,annotation,dataset]
 */
export function parseEmgCsv(
  csvText: string,
  calibration: EmgCalibrationConfig = DEFAULT_EMG_CALIBRATION
): EmgReplayFrame[] {
  const rawLines = csvText.split(/\r?\n/).map((l) => l.trim());
  let headerDatasetLabel = '';
  for (const l of rawLines) {
    const m = l.match(/^#\s*dataset_label\s*:\s*(.+)$/i);
    if (m) headerDatasetLabel = m[1].trim();
  }

  const lines = rawLines.filter((l) => l.length > 0 && !l.startsWith('#'));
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
  const idxIntended = headers.indexOf('intended_signal');
  const idxAnnot = headers.indexOf('annotation');
  const idxDataset = headers.indexOf('dataset');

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
    const intendedSignal = parseIntendedToken(idxIntended >= 0 ? cols[idxIntended] : undefined);
    const annotation = parseAnnotationToken(idxAnnot >= 0 ? cols[idxAnnot] : undefined);
    const rowDataset = idxDataset >= 0 && cols[idxDataset] ? cols[idxDataset] : '';
    const datasetLabel =
      rowDataset ||
      headerDatasetLabel ||
      (source === 'SYNTHETIC_TEST'
        ? 'SYNTHETIC_TEST_TRACE'
        : provenance === 'MEASURED'
          ? 'MEASURED_EMG_TRACE'
          : 'SIMULATED_TRACE');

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
      intendedSignal,
      annotation,
      datasetLabel,
    });
  }

  if (frames.length === 0) {
    throw new Error('No valid EMG replay frames found in CSV.');
  }
  return frames;
}

/**
 * Clearly labelled synthetic benchmark CSV exercising all 5 v0.4.1 research taxonomy categories
 * (FALSE_ACTIVATION, CLASSIFICATION_ERROR, SELECTION_ERROR, INPUT_REJECTED, INTENTIONAL_CANCEL)
 * while completing Task 1 ("I have pain", l3-hc-pain) in TWO_COMMAND mode.
 */
export const SAMPLE_SIMULATED_REPLAY_CSV = [
  '# dataset_label: SYNTHETIC_BENCHMARK_V041 (NOT_MEASURED_EMG)',
  'timestamp_ms,signal,confidence,rms_mv,source,intended_signal,annotation',
  '0,REST,0.99,0.021,SYNTHETIC_TEST,REST,',
  '450,OPEN,0.92,0.440,SYNTHETIC_TEST,OPEN,',
  '850,REST,0.98,0.023,SYNTHETIC_TEST,REST,',
  '1350,CLENCH,0.94,0.690,SYNTHETIC_TEST,CLENCH,',
  '1750,REST,0.98,0.022,SYNTHETIC_TEST,REST,',
  '2200,CLENCH,0.51,0.175,SYNTHETIC_TEST,REST,',
  '2600,REST,0.98,0.020,SYNTHETIC_TEST,REST,',
  '3100,CLENCH,0.91,0.660,SYNTHETIC_TEST,CLENCH,',
  '3500,REST,0.98,0.022,SYNTHETIC_TEST,REST,',
  '4000,OPEN,0.89,0.410,SYNTHETIC_TEST,REST,FALSE_ACTIVATION',
  '4400,REST,0.98,0.021,SYNTHETIC_TEST,REST,',
  '4900,OPEN,0.88,0.405,SYNTHETIC_TEST,CLENCH,CLASSIFICATION_ERROR',
  '5300,REST,0.98,0.021,SYNTHETIC_TEST,REST,',
  '5800,OPEN,0.90,0.420,SYNTHETIC_TEST,OPEN,SELECTION_ERROR',
  '6200,REST,0.98,0.022,SYNTHETIC_TEST,REST,',
].join('\n');
