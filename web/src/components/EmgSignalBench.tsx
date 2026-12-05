import React, { useState } from 'react';
import {
  ConnectionState,
  EmgCalibrationConfig,
  InputArbiterState,
  InputSource,
  MuscleSignal,
  ResearchErrorAnnotation,
  TelemetryEvent,
  UserProfile,
} from '../engine/types';
import { ResearchEventRecord, ResearchTaskRun } from '../engine/researchSession';
import { ResearchSessionPanel } from './ResearchSessionPanel';

interface EmgSignalBenchProps {
  profile: UserProfile;
  connectionState: ConnectionState;
  arbiter: InputArbiterState;
  telemetry: TelemetryEvent[];
  onSendPacket: (
    signal: MuscleSignal,
    confidence: number | undefined,
    options?: {
      forceDuplicateSeq?: boolean;
      autoRestAfterMs?: number;
      sourceOverride?: InputSource;
      rmsMv?: number;
      intendedSignal?: MuscleSignal | 'NONE';
      annotation?: ResearchErrorAnnotation;
      datasetLabel?: string;
    }
  ) => void;
  onToggleConnection: () => void;
  onClearTelemetry: () => void;
  onUpdateCalibration: (
    calibration: EmgCalibrationConfig,
    minConfidence: number,
    refractoryMs: number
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

export const EmgSignalBench: React.FC<EmgSignalBenchProps> = ({
  profile,
  connectionState,
  arbiter,
  telemetry,
  onSendPacket,
  onToggleConnection,
  onClearTelemetry,
  onUpdateCalibration,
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
  const [simConfidence, setSimConfidence] = useState<number>(0.88);
  const [autoReleaseRest, setAutoReleaseRest] = useState<boolean>(true);

  const fireSimulated = (signal: MuscleSignal) => {
    onSendPacket(signal, simConfidence, {
      autoRestAfterMs:
        signal !== 'REST' && autoReleaseRest ? 140 : undefined,
    });
  };

  return (
    <div className="panel-card stack-col">
      <div className="bench-notice">
        <strong>Engineering Signal Bench (Research Mode)</strong> · Connection is{' '}
        <strong>
          {connectionState === 'DISCONNECTED'
            ? 'DISCONNECTED (Paused)'
            : 'SIMULATED (No Physical BLE Hardware Paired)'}
        </strong>
        . Explicit phrase confirmation is enforced while this bench is open.
      </div>

      <div className="panel-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="panel-title">Decoupled Signal Simulator</h2>
          <p className="panel-caption">
            Active Mode: <strong>{profile.controlMode}</strong> · Keys:{' '}
            <kbd>C</kbd>/<kbd>Enter</kbd> Clench, <kbd>N</kbd>/<kbd>→</kbd> Next/Right,{' '}
            <kbd>←</kbd> Left, <kbd>Space</kbd> Rest
          </p>
        </div>
        <button
          type="button"
          className={`btn ${arbiter.connected ? 'btn-sage' : 'btn-danger'}`}
          onClick={onToggleConnection}
        >
          {arbiter.connected
            ? '● Simulated Link Active'
            : '○ Link Disconnected (Paused)'}
        </button>
      </div>

      {/* Primary Surface-EMG & Switch Signals */}
      <div>
        <div
          style={{
            fontSize: '0.77rem',
            fontWeight: 620,
            color: 'var(--ink-secondary)',
            marginBottom: 6,
          }}
        >
          Surface-EMG &amp; Switch Signals (Mapped via Profile Bindings):
        </div>
        <div className="emg-pad-grid">
          <button
            type="button"
            className="emg-btn select"
            onClick={() => fireSimulated('CLENCH')}
          >
            <span className="emg-btn-title">
              CLENCH → {profile.bindings.CLENCH ?? 'UNMAPPED'}
            </span>
            <span className="emg-btn-sub">Forearm flexor / fist clench</span>
          </button>

          <button
            type="button"
            className="emg-btn next"
            onClick={() => fireSimulated('OPEN')}
          >
            <span className="emg-btn-title">
              OPEN → {profile.controlMode === 'BINARY_SCAN' ? 'IGNORED' : profile.bindings.OPEN ?? 'UNMAPPED'}
            </span>
            <span className="emg-btn-sub">Extensor / secondary channel</span>
          </button>

          <button
            type="button"
            className="emg-btn rest"
            onClick={() => onSendPacket('REST', 0.99)}
          >
            <span className="emg-btn-title">REST → REARM (IDLE)</span>
            <span className="emg-btn-sub">
              Baseline relax · {arbiter.armedByRest ? 'Armed ✓' : 'Disarmed (Send REST)'}
            </span>
          </button>
        </div>
      </div>

      {/* Experimental Wrist-Deviation Inputs (Simulated Only) */}
      <div>
        <div
          style={{
            fontSize: '0.77rem',
            fontWeight: 620,
            color: 'var(--warning)',
            marginBottom: 6,
          }}
        >
          Experimental Wrist-Deviation Inputs (Simulated Only — Not Validated EMG Classifications):
        </div>
        <div className="emg-pad-grid">
          <button
            type="button"
            className="emg-btn exp"
            onClick={() => fireSimulated('LEFT')}
          >
            <span className="emg-btn-title">
              LEFT (Sim) →{' '}
              {profile.controlMode === 'DIRECTIONAL'
                ? profile.bindings.LEFT ?? 'PREVIOUS'
                : 'DISABLED IN MODE'}
            </span>
            <span className="emg-btn-sub">Simulated radial/left wrist deviation</span>
          </button>

          <button
            type="button"
            className="emg-btn exp"
            onClick={() => fireSimulated('RIGHT')}
          >
            <span className="emg-btn-title">
              RIGHT (Sim) →{' '}
              {profile.controlMode === 'DIRECTIONAL'
                ? profile.bindings.RIGHT ?? 'NEXT'
                : 'DISABLED IN MODE'}
            </span>
            <span className="emg-btn-sub">Simulated ulnar/right wrist deviation</span>
          </button>
        </div>
      </div>

      {/* Confidence & Auto-Rest Controls */}
      <div className="control-row">
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.82rem' }}>
          <span>
            Simulated Confidence: <strong>{Math.round(simConfidence * 100)}%</strong>{' '}
            <span style={{ color: 'var(--ink-muted)' }}>
              (Gate ≥ {Math.round(profile.minConfidence * 100)}%)
            </span>
          </span>
          <input
            type="range"
            min={0.4}
            max={0.99}
            step={0.01}
            value={simConfidence}
            onChange={(e) => setSimConfidence(Number(e.target.value))}
          />
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}>
          <input
            type="checkbox"
            checked={autoReleaseRest}
            onChange={(e) => setAutoReleaseRest(e.target.checked)}
          />
          Auto-send REST after simulated pulse
        </label>
      </div>

      {/* Reliability & Guardrail Fault Injectors */}
      <div>
        <div
          style={{
            fontSize: '0.77rem',
            fontWeight: 620,
            color: 'var(--ink-secondary)',
            marginBottom: 6,
          }}
        >
          v0.3.0 Reliability &amp; Safety Verification:
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="btn"
            onClick={() => onSendPacket('CLENCH', undefined)}
          >
            Test Missing Confidence
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => onSendPacket('CLENCH', 0.52)}
          >
            Test Uncertain (52%)
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              onSendPacket('CLENCH', 0.91, { forceDuplicateSeq: true })
            }
          >
            Test Duplicate Seq
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onSendPacket('CLENCH', 0.9);
              onSendPacket('CLENCH', 0.9);
            }}
          >
            Test Spastic Double-Bounce
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              onSendPacket('LEFT', 0.92, { sourceOverride: 'EMG_BLE' })
            }
          >
            Test Experimental over BLE Block
          </button>
        </div>
      </div>

      {/* Telemetry Feed */}
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 6,
          }}
        >
          <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            Signal Arbiter &amp; Command Mapper Log ({telemetry.length})
          </span>
          {telemetry.length > 0 && (
            <button
              type="button"
              className="btn"
              style={{ padding: '2px 8px', fontSize: '0.72rem' }}
              onClick={onClearTelemetry}
            >
              Clear
            </button>
          )}
        </div>
        <div className="telemetry-list" aria-live="polite">
          {telemetry.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', padding: '6px 2px' }}>
              No packets logged yet. Trigger a signal or run a reliability fault check above.
            </div>
          ) : (
            telemetry.map((ev) => (
              <div
                key={ev.id}
                className={`telemetry-item ${ev.accepted ? '' : 'rejected'}`}
              >
                <span>
                  [{ev.provenance} · {ev.source}] <strong>{ev.signal}</strong>
                  {ev.confidence !== undefined
                    ? ` (${Math.round(ev.confidence * 100)}%)`
                    : ' (no-conf)'}
                  {ev.rmsMv !== undefined ? ` ${ev.rmsMv.toFixed(3)}mV` : ''}
                </span>
                <span>{ev.outcome}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* v0.4.0 Calibration, CSV Signal Replay, Research Tasks & Export */}
      <ResearchSessionPanel
        profile={profile}
        onUpdateCalibration={onUpdateCalibration}
        onSendPacket={onSendPacket}
        participantId={participantId}
        onChangeParticipantId={onChangeParticipantId}
        selectedTaskId={selectedTaskId}
        onSelectTaskId={onSelectTaskId}
        activeRun={activeRun}
        completedRuns={completedRuns}
        researchEvents={researchEvents}
        onStartTask={onStartTask}
        onCompleteTaskManually={onCompleteTaskManually}
        onRecordResearchAnnotation={onRecordResearchAnnotation}
        onClearResearchLogs={onClearResearchLogs}
      />
    </div>
  );
};
