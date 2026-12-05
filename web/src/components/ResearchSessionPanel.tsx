import React, { useEffect, useRef, useState } from 'react';
import {
  computeCalibrationFromSamples,
  DEFAULT_EMG_CALIBRATION,
  EmgReplayFrame,
  parseEmgCsv,
  SAMPLE_SIMULATED_REPLAY_CSV,
} from '../engine/emgReplay';
import {
  exportResearchEventsCsv,
  exportResearchSummaryCsv,
  RESEARCH_TASKS,
  ResearchEventRecord,
  ResearchTaskRun,
} from '../engine/researchSession';
import {
  EmgCalibrationConfig,
  InputSource,
  MuscleSignal,
  ResearchErrorAnnotation,
  UserProfile,
} from '../engine/types';

interface ResearchSessionPanelProps {
  profile: UserProfile;
  onUpdateCalibration: (
    calibration: EmgCalibrationConfig,
    minConfidence: number,
    refractoryMs: number
  ) => void;
  onSendPacket: (
    signal: MuscleSignal,
    confidence: number | undefined,
    options?: {
      autoRestAfterMs?: number;
      sourceOverride?: InputSource;
      rmsMv?: number;
      intendedSignal?: MuscleSignal | 'NONE';
      annotation?: ResearchErrorAnnotation;
      datasetLabel?: string;
    }
  ) => void;
  participantId: string;
  onChangeParticipantId: (id: string) => void;
  selectedTaskId: string;
  onSelectTaskId: (taskId: string) => void;
  activeRun: ResearchTaskRun | null;
  completedRuns: ResearchTaskRun[];
  researchEvents: ResearchEventRecord[];
  onStartTask: (datasetLabel?: string) => void;
  onCompleteTaskManually: () => void;
  onRecordResearchAnnotation: (kind: ResearchErrorAnnotation) => void;
  onClearResearchLogs: () => void;
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ResearchSessionPanel: React.FC<ResearchSessionPanelProps> = ({
  profile,
  onUpdateCalibration,
  onSendPacket,
  participantId,
  onChangeParticipantId,
  selectedTaskId,
  onSelectTaskId,
  activeRun,
  completedRuns,
  researchEvents,
  onStartTask,
  onCompleteTaskManually,
  onRecordResearchAnnotation,
  onClearResearchLogs,
}) => {
  const activeCal = profile.emgCalibration ?? DEFAULT_EMG_CALIBRATION;

  // Calibration state
  const [restMv, setRestMv] = useState<number>(activeCal.baselineRestMv);
  const [clenchMv, setClenchMv] = useState<number>(activeCal.clenchThresholdMv);
  const [openMv, setOpenMv] = useState<number>(activeCal.openThresholdMv);
  const [minConf, setMinConf] = useState<number>(profile.minConfidence);
  const [refractoryMs, setRefractoryMs] = useState<number>(profile.refractoryMs);
  const [restSamples, setRestSamples] = useState<number[]>([]);
  const [clenchSamples, setClenchSamples] = useState<number[]>([]);
  const [calSource, setCalSource] = useState<'GUIDED_SIMULATED' | 'GUIDED_MEASURED'>(
    'GUIDED_SIMULATED'
  );

  // CSV Replay state
  const [replayFrames, setReplayFrames] = useState<EmgReplayFrame[]>(() =>
    parseEmgCsv(SAMPLE_SIMULATED_REPLAY_CSV, activeCal)
  );
  const [replayIndex, setReplayIndex] = useState<number>(0);
  const [replayPlaying, setReplayPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<number>(1);
  const [replayError, setReplayError] = useState<string>('');
  const [replayLabel, setReplayLabel] = useState<string>(
    'SYNTHETIC_BENCHMARK_V041 (Synthetic Test Data — Not Measured EMG)'
  );
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setRestMv(activeCal.baselineRestMv);
    setClenchMv(activeCal.clenchThresholdMv);
    setOpenMv(activeCal.openThresholdMv);
    setMinConf(profile.minConfidence);
    setRefractoryMs(profile.refractoryMs);
  }, [activeCal, profile.minConfidence, profile.refractoryMs]);

  useEffect(() => {
    if (!replayPlaying || replayIndex >= replayFrames.length) {
      if (replayIndex >= replayFrames.length && replayPlaying) {
        setReplayPlaying(false);
      }
      return;
    }

    const curr = replayFrames[replayIndex];
    const prevTs = replayIndex > 0 ? replayFrames[replayIndex - 1].timestampMs : curr.timestampMs;
    const rawDelta = Math.max(80, curr.timestampMs - prevTs);
    const delayMs = Math.round(rawDelta / replaySpeed);

    timerRef.current = window.setTimeout(() => {
      onSendPacket(curr.signal, curr.confidence, {
        sourceOverride: curr.source,
        rmsMv: curr.rmsMv,
        intendedSignal: curr.intendedSignal,
        annotation: curr.annotation,
        datasetLabel: curr.datasetLabel,
      });
      setReplayIndex((idx) => idx + 1);
    }, delayMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [replayPlaying, replayIndex, replayFrames, replaySpeed, onSendPacket]);

  const handleSampleRest = () => {
    const sample = Number((0.018 + Math.random() * 0.016).toFixed(3));
    setRestSamples((prev) => [...prev, sample]);
  };

  const handleSampleClench = () => {
    const sample = Number((0.62 + Math.random() * 0.24).toFixed(3));
    setClenchSamples((prev) => [...prev, sample]);
  };

  const handleComputeAndApplyGuided = () => {
    const nextCal = computeCalibrationFromSamples({
      restSamplesMv: restSamples.length > 0 ? restSamples : [restMv],
      clenchSamplesMv: clenchSamples.length > 0 ? clenchSamples : [clenchMv * 1.9],
      source: calSource,
      smoothingWindowSamples: activeCal.smoothingWindowSamples,
    });
    setRestMv(nextCal.baselineRestMv);
    setClenchMv(nextCal.clenchThresholdMv);
    setOpenMv(nextCal.openThresholdMv);
    onUpdateCalibration(nextCal, minConf, refractoryMs);
    setRestSamples([]);
    setClenchSamples([]);
  };

  const handleApplyManual = () => {
    onUpdateCalibration(
      {
        baselineRestMv: restMv,
        clenchThresholdMv: clenchMv,
        openThresholdMv: openMv,
        smoothingWindowSamples: activeCal.smoothingWindowSamples,
        calibrationSource: calSource,
        calibratedAtIso: new Date().toISOString(),
      },
      minConf,
      refractoryMs
    );
  };

  const handleUploadCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseEmgCsv(text, activeCal);
      setReplayFrames(parsed);
      setReplayIndex(0);
      setReplayPlaying(false);
      setReplayError('');
      setReplayLabel(
        `${file.name} (${parsed.length} frames · ${parsed[0]?.datasetLabel ?? parsed[0]?.provenance})`
      );
    } catch (err) {
      setReplayError(err instanceof Error ? err.message : 'Failed to parse CSV.');
    }
  };

  const handleStepReplay = () => {
    if (replayIndex >= replayFrames.length) return;
    const f = replayFrames[replayIndex];
    onSendPacket(f.signal, f.confidence, {
      sourceOverride: f.source,
      rmsMv: f.rmsMv,
      intendedSignal: f.intendedSignal,
      annotation: f.annotation,
      datasetLabel: f.datasetLabel,
    });
    setReplayIndex((idx) => idx + 1);
  };

  const currentTaskDef = RESEARCH_TASKS.find((t) => t.id === selectedTaskId) ?? RESEARCH_TASKS[0];
  const simCount = researchEvents.filter((e) => e.provenance === 'SIMULATED').length;
  const measCount = researchEvents.filter((e) => e.provenance === 'MEASURED').length;
  const allRunsForExport = activeRun
    ? [...completedRuns.filter((r) => r.runId !== activeRun.runId), activeRun]
    : completedRuns;

  return (
    <div className="stack-col" style={{ gap: 12, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      {/* 1. Configurable EMG Calibration */}
      <div className="stack-col" style={{ gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <strong style={{ fontSize: '0.82rem' }}>Configurable EMG Calibration</strong>
          <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
            Source: {activeCal.calibrationSource} · Rest {activeCal.baselineRestMv} mV · Clench ≥ {activeCal.clenchThresholdMv} mV
          </span>
        </div>

        <div className="control-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <label style={{ fontSize: '0.75rem' }}>
            Rest (mV): <strong>{restMv.toFixed(3)}</strong>
            <input type="range" min={0.005} max={0.12} step={0.005} value={restMv} onChange={(e) => setRestMv(Number(e.target.value))} />
          </label>
          <label style={{ fontSize: '0.75rem' }}>
            Clench (mV): <strong>{clenchMv.toFixed(2)}</strong>
            <input type="range" min={0.1} max={1.0} step={0.02} value={clenchMv} onChange={(e) => setClenchMv(Number(e.target.value))} />
          </label>
          <label style={{ fontSize: '0.75rem' }}>
            Open (mV): <strong>{openMv.toFixed(2)}</strong>
            <input type="range" min={0.08} max={0.9} step={0.02} value={openMv} onChange={(e) => setOpenMv(Number(e.target.value))} />
          </label>
          <label style={{ fontSize: '0.75rem' }}>
            Min Conf: <strong>{Math.round(minConf * 100)}%</strong>
            <input type="range" min={0.55} max={0.95} step={0.01} value={minConf} onChange={(e) => setMinConf(Number(e.target.value))} />
          </label>
          <label style={{ fontSize: '0.75rem' }}>
            Refractory: <strong>{refractoryMs} ms</strong>
            <input type="range" min={150} max={800} step={25} value={refractoryMs} onChange={(e) => setRefractoryMs(Number(e.target.value))} />
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <select
            value={calSource}
            onChange={(e) => setCalSource(e.target.value as 'GUIDED_SIMULATED' | 'GUIDED_MEASURED')}
            style={{ fontSize: '0.74rem', padding: '4px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)' }}
          >
            <option value="GUIDED_SIMULATED">Simulated Calibration</option>
            <option value="GUIDED_MEASURED">Measured Sensor Calibration</option>
          </select>
          <button type="button" className="btn" onClick={handleSampleRest}>
            1. Sample Rest ({restSamples.length})
          </button>
          <button type="button" className="btn" onClick={handleSampleClench}>
            2. Sample Clench ({clenchSamples.length})
          </button>
          <button type="button" className="btn btn-primary" onClick={handleComputeAndApplyGuided}>
            3. Compute &amp; Apply
          </button>
          <button type="button" className="btn" onClick={handleApplyManual}>
            Save Manual Thresholds
          </button>
        </div>
      </div>

      {/* 2. CSV Signal Replay */}
      <div className="stack-col" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <strong style={{ fontSize: '0.82rem' }}>CSV Signal Replay</strong>
          <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
            {replayLabel} · Frame {Math.min(replayIndex, replayFrames.length)}/{replayFrames.length}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            className={`btn ${replayPlaying ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => setReplayPlaying((p) => !p)}
          >
            {replayPlaying ? 'Pause Replay' : 'Play CSV'}
          </button>
          <button type="button" className="btn" onClick={handleStepReplay} disabled={replayIndex >= replayFrames.length}>
            Step Frame
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setReplayPlaying(false);
              setReplayIndex(0);
            }}
          >
            Reset
          </button>
          <select
            value={replaySpeed}
            onChange={(e) => setReplaySpeed(Number(e.target.value))}
            aria-label="Replay speed"
            style={{ fontSize: '0.74rem', padding: '4px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)' }}
          >
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
          </select>
          <label className="btn" style={{ cursor: 'pointer' }}>
            Upload EMG CSV
            <input type="file" accept=".csv,text/csv" onChange={handleUploadCsv} style={{ display: 'none' }} />
          </label>
        </div>
        {replayError && (
          <div style={{ fontSize: '0.75rem', color: 'var(--danger)' }}>{replayError}</div>
        )}
      </div>

      {/* 3. Research Tasks, 5-Way Error Taxonomy & CSV Export */}
      <div className="stack-col" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <strong style={{ fontSize: '0.82rem' }}>Research Tasks &amp; 5-Way Outcome Telemetry</strong>
          <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
            Simulated/Synthetic: <strong>{simCount}</strong> · Measured: <strong>{measCount}</strong> · Total: <strong>{researchEvents.length}</strong>
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <input
            type="text"
            value={participantId}
            onChange={(e) => onChangeParticipantId(e.target.value)}
            placeholder="Participant ID (e.g. P01)"
            aria-label="Participant ID"
            style={{ width: 110, fontSize: '0.75rem', padding: '4px 8px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)' }}
          />
          <select
            value={selectedTaskId}
            onChange={(e) => onSelectTaskId(e.target.value)}
            aria-label="Research task"
            style={{ flex: 1, minWidth: 180, fontSize: '0.75rem', padding: '4px 8px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)' }}
          >
            {RESEARCH_TASKS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onStartTask(replayFrames[0]?.datasetLabel)}
          >
            {activeRun && !activeRun.completed ? 'Restart Task' : 'Start Task'}
          </button>
          {activeRun && !activeRun.completed && (
            <button type="button" className="btn btn-sage" onClick={onCompleteTaskManually}>
              Complete
            </button>
          )}
        </div>

        {activeRun && !activeRun.completed && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
              Researcher Ground-Truth Tags (Undo/Cancel logs Intentional Cancel only):
            </span>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => onRecordResearchAnnotation('FALSE_ACTIVATION')}
            >
              +False Activation
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onRecordResearchAnnotation('CLASSIFICATION_ERROR')}
            >
              +Classification Error
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onRecordResearchAnnotation('SELECTION_ERROR')}
            >
              +Selection Error
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onRecordResearchAnnotation('INTENTIONAL_CANCEL')}
            >
              +Intentional Cancel
            </button>
          </div>
        )}

        <div style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
          {currentTaskDef.instruction}
          {activeRun && (
            <span style={{ marginLeft: 8, color: activeRun.completed ? 'var(--success)' : 'var(--ink)' }}>
              · Status: <strong>{activeRun.completed ? `Done (${activeRun.completionTimeMs} ms)` : 'Running'}</strong>
              {' '}· Act: <strong>{activeRun.activationCount}</strong>
              {' '}· FalseAct: <strong>{activeRun.falseActivationCount}</strong>
              {' '}· ClassErr: <strong>{activeRun.classificationErrorCount}</strong>
              {' '}· SelErr: <strong>{activeRun.selectionErrorCount}</strong>
              {' '}· Rejected: <strong>{activeRun.rejectedInputCount}</strong>
              {' '}· IntCancel: <strong>{activeRun.intentionalCancelCount}</strong>
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="btn"
            disabled={researchEvents.length === 0}
            onClick={() =>
              downloadCsv(
                `muscletalk-events-${participantId || 'P01'}.csv`,
                exportResearchEventsCsv(researchEvents)
              )
            }
          >
            Export Events CSV ({researchEvents.length})
          </button>
          <button
            type="button"
            className="btn"
            disabled={allRunsForExport.length === 0}
            onClick={() =>
              downloadCsv(
                `muscletalk-summary-${participantId || 'P01'}.csv`,
                exportResearchSummaryCsv(allRunsForExport)
              )
            }
          >
            Export Summary CSV ({allRunsForExport.length})
          </button>
          {researchEvents.length > 0 && (
            <button type="button" className="btn" onClick={onClearResearchLogs}>
              Clear Research Logs
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
