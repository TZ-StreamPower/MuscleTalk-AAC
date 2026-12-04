import React, { useState } from 'react';
import {
  InputArbiterState,
  RawGesture,
  TelemetryEvent,
  UserProfile,
} from '../engine/types';

interface EmgSignalBenchProps {
  profile: UserProfile;
  arbiter: InputArbiterState;
  telemetry: TelemetryEvent[];
  onSendPacket: (
    gesture: RawGesture,
    confidence: number,
    options?: { forceDuplicateSeq?: boolean; autoRestAfterMs?: number }
  ) => void;
  onToggleConnection: () => void;
  onClearTelemetry: () => void;
}

export const EmgSignalBench: React.FC<EmgSignalBenchProps> = ({
  profile,
  arbiter,
  telemetry,
  onSendPacket,
  onToggleConnection,
  onClearTelemetry,
}) => {
  const [simConfidence, setSimConfidence] = useState<number>(0.88);
  const [autoReleaseRest, setAutoReleaseRest] = useState<boolean>(true);

  const fireDiscrete = (gesture: RawGesture) => {
    onSendPacket(gesture, simConfidence, {
      autoRestAfterMs:
        gesture !== 'REST' && autoReleaseRest ? 140 : undefined,
    });
  };

  return (
    <div className="panel-card stack-col">
      <div className="panel-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="panel-title">EMG &amp; Switch Input Bench</h2>
          <p className="panel-caption">
            OPEN → NEXT · CLOSE → SELECT · REST → IDLE (Keys: <kbd>N</kbd> Open,{' '}
            <kbd>S</kbd> Close, <kbd>Space</kbd> Rest)
          </p>
        </div>
        <button
          type="button"
          className={`btn ${arbiter.connected ? 'btn-sage' : 'btn-danger'}`}
          onClick={onToggleConnection}
        >
          {arbiter.connected ? '● BLE Link Connected' : '○ BLE Disconnected (Paused)'}
        </button>
      </div>

      {/* Primary Gesture Triggers */}
      <div className="emg-pad-grid">
        <button
          type="button"
          className="emg-btn open"
          onClick={() => fireDiscrete('OPEN')}
        >
          <span className="emg-btn-title">OPEN → NEXT</span>
          <span className="emg-btn-sub">Wrist extension · Step focus</span>
        </button>

        <button
          type="button"
          className="emg-btn close"
          onClick={() => fireDiscrete('CLOSE')}
        >
          <span className="emg-btn-title">CLOSE → SELECT</span>
          <span className="emg-btn-sub">Wrist flexion · Activate / Speak</span>
        </button>

        <button
          type="button"
          className="emg-btn rest"
          onClick={() => onSendPacket('REST', 0.99)}
        >
          <span className="emg-btn-title">REST → IDLE</span>
          <span className="emg-btn-sub">
            Relax muscle · {arbiter.armedByRest ? 'Armed ✓' : 'Needs REST'}
          </span>
        </button>
      </div>

      {/* Confidence & Auto-Rest Controls */}
      <div className="control-row">
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.82rem' }}>
          <span>
            Simulated EMG Confidence: <strong>{Math.round(simConfidence * 100)}%</strong>{' '}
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
          Auto-return to REST after pulse
        </label>
      </div>

      {/* Deterministic Safety Guardrail Fault Injectors */}
      <div>
        <div
          style={{
            fontSize: '0.78rem',
            fontWeight: 600,
            color: 'var(--ink-secondary)',
            marginBottom: 6,
          }}
        >
          Safety Guardrail Verification (Rejects Uncertain / Duplicate Input):
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="btn"
            onClick={() => onSendPacket('CLOSE', 0.52)}
          >
            Test Uncertain Signal (52%)
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => onSendPacket('OPEN', 0.91, { forceDuplicateSeq: true })}
          >
            Test Duplicate Packet Seq
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onSendPacket('OPEN', 0.9);
              onSendPacket('OPEN', 0.9);
            }}
          >
            Test Spastic Double-Bounce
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
            Input Arbiter Log ({telemetry.length})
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
              No packets logged yet. Trigger OPEN / CLOSE or test a guardrail above.
            </div>
          ) : (
            telemetry.map((ev) => (
              <div
                key={ev.id}
                className={`telemetry-item ${ev.accepted ? '' : 'rejected'}`}
              >
                <span>
                  [{ev.source}] <strong>{ev.gesture}</strong>
                  {ev.confidence !== undefined
                    ? ` (${Math.round(ev.confidence * 100)}%)`
                    : ''}
                </span>
                <span>{ev.outcome}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
