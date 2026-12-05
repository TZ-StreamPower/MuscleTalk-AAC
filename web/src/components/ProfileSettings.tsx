import React, { useEffect, useState } from 'react';
import {
  ControlMode,
  NavCommand,
  UiLayout,
  UserProfile,
} from '../engine/types';
import { getAvailableVoices, speakUtterance } from '../engine/speech';

interface ProfileSettingsProps {
  profiles: UserProfile[];
  activeProfile: UserProfile;
  selectedVoiceURI: string;
  onSelectProfileId: (id: string) => void;
  onUpdateProfile: (updated: UserProfile) => void;
  onSelectVoiceURI: (uri: string) => void;
}

const DEFAULT_BINDINGS_BY_MODE: Record<ControlMode, UserProfile['bindings']> = {
  BINARY_SCAN: {
    CLENCH: 'SELECT',
    CLOSE: 'SELECT',
    SWITCH: 'SELECT',
    REST: 'IDLE',
  },
  TWO_COMMAND: {
    CLENCH: 'SELECT',
    CLOSE: 'SELECT',
    OPEN: 'NEXT',
    REST: 'IDLE',
  },
  DIRECTIONAL: {
    CLENCH: 'SELECT',
    CLOSE: 'SELECT',
    LEFT: 'PREVIOUS',
    RIGHT: 'NEXT',
    REST: 'IDLE',
  },
};

export const ProfileSettings: React.FC<ProfileSettingsProps> = ({
  profiles,
  activeProfile,
  selectedVoiceURI,
  onSelectProfileId,
  onUpdateProfile,
  onSelectVoiceURI,
}) => {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    const refresh = () => setVoices(getAvailableVoices());
    refresh();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refresh;
    }
  }, []);

  const handleModeChange = (nextMode: ControlMode) => {
    onUpdateProfile({
      ...activeProfile,
      controlMode: nextMode,
      bindings: { ...DEFAULT_BINDINGS_BY_MODE[nextMode] },
    });
  };

  const setBinding = (sig: 'CLENCH' | 'OPEN' | 'LEFT' | 'RIGHT', cmd: NavCommand) => {
    const updatedBindings = {
      ...activeProfile.bindings,
      [sig]: cmd,
      ...(sig === 'CLENCH' ? { CLOSE: cmd } : {}),
    };
    onUpdateProfile({
      ...activeProfile,
      bindings: updatedBindings,
    });
  };

  return (
    <div className="panel-card stack-col">
      <div className="panel-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="panel-title">Input Modes, Display Layouts &amp; Profiles</h2>
          <p className="panel-caption">
            Configure decoupled gesture-to-command bindings, CoreS3 layout, scan timing, and voice.
          </p>
        </div>
        <select
          className="select-input"
          value={activeProfile.id}
          onChange={(e) => onSelectProfileId(e.target.value)}
          aria-label="Active user profile"
        >
          {profiles.map((pr) => (
            <option key={pr.id} value={pr.id}>
              {pr.name}
            </option>
          ))}
        </select>
      </div>

      <div
        style={{
          fontSize: '0.82rem',
          color: 'var(--ink-secondary)',
          padding: '8px 12px',
          background: 'var(--bg-canvas)',
          borderRadius: 8,
          border: '1px solid var(--border-subtle)',
        }}
      >
        {activeProfile.description}
      </div>

      <div className="form-grid">
        <label className="field-label">
          Input Control Mode
          <select
            className="select-input"
            value={activeProfile.controlMode}
            onChange={(e) => handleModeChange(e.target.value as ControlMode)}
          >
            <option value="BINARY_SCAN">
              Binary: CLENCH / REST + Auto-Scan
            </option>
            <option value="TWO_COMMAND">
              Two-Command: SELECT / NEXT / REST
            </option>
            <option value="DIRECTIONAL">
              Directional: CLENCH / LEFT / RIGHT / REST (Sim)
            </option>
          </select>
        </label>

        <label className="field-label">
          CoreS3 320×240 Display Layout
          <select
            className="select-input"
            value={activeProfile.uiLayout}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                uiLayout: e.target.value as UiLayout,
              })
            }
          >
            <option value="CAROUSEL">Focus-Centred Carousel (Prev / Focus / Next)</option>
            <option value="SINGLE_FOCUS">Single-Focus Large Card</option>
            <option value="GRID_2X2">2×2 Paged Choice Grid</option>
          </select>
        </label>

        <label className="field-label">
          CLENCH Gesture Command
          <select
            className="select-input"
            value={activeProfile.bindings.CLENCH ?? 'SELECT'}
            onChange={(e) => setBinding('CLENCH', e.target.value as NavCommand)}
          >
            <option value="SELECT">SELECT</option>
            {activeProfile.controlMode !== 'BINARY_SCAN' && (
              <option value="NEXT">NEXT</option>
            )}
          </select>
        </label>

        {activeProfile.controlMode === 'TWO_COMMAND' && (
          <label className="field-label">
            Secondary Channel (OPEN) Command
            <select
              className="select-input"
              value={activeProfile.bindings.OPEN ?? 'NEXT'}
              onChange={(e) => setBinding('OPEN', e.target.value as NavCommand)}
            >
              <option value="NEXT">NEXT</option>
              <option value="SELECT">SELECT</option>
            </select>
          </label>
        )}

        {activeProfile.controlMode === 'DIRECTIONAL' && (
          <>
            <label className="field-label">
              LEFT Wrist-Deviation (Simulated)
              <select
                className="select-input"
                value={activeProfile.bindings.LEFT ?? 'PREVIOUS'}
                onChange={(e) => setBinding('LEFT', e.target.value as NavCommand)}
              >
                <option value="PREVIOUS">PREVIOUS</option>
                <option value="NEXT">NEXT</option>
              </select>
            </label>
            <label className="field-label">
              RIGHT Wrist-Deviation (Simulated)
              <select
                className="select-input"
                value={activeProfile.bindings.RIGHT ?? 'NEXT'}
                onChange={(e) => setBinding('RIGHT', e.target.value as NavCommand)}
              >
                <option value="NEXT">NEXT</option>
                <option value="PREVIOUS">PREVIOUS</option>
              </select>
            </label>
          </>
        )}

        <label className="field-label">
          Auto-Scan Interval: {activeProfile.scanIntervalMs} ms
          <input
            type="range"
            min={800}
            max={3500}
            step={100}
            value={activeProfile.scanIntervalMs}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                scanIntervalMs: Number(e.target.value),
              })
            }
          />
        </label>

        <label className="field-label">
          Confidence Gate: {Math.round(activeProfile.minConfidence * 100)}%
          <input
            type="range"
            min={0.5}
            max={0.95}
            step={0.01}
            value={activeProfile.minConfidence}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                minConfidence: Number(e.target.value),
              })
            }
          />
        </label>

        <label className="field-label">
          Refractory Window: {activeProfile.refractoryMs} ms
          <input
            type="range"
            min={200}
            max={1500}
            step={25}
            value={activeProfile.refractoryMs}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                refractoryMs: Number(e.target.value),
              })
            }
          />
        </label>

        <label className="field-label">
          Speech Rate: {activeProfile.speechRate.toFixed(2)}×
          <input
            type="range"
            min={0.7}
            max={1.25}
            step={0.02}
            value={activeProfile.speechRate}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                speechRate: Number(e.target.value),
              })
            }
          />
        </label>

        <label className="field-label">
          Browser Speech Voice
          <select
            className="select-input"
            value={selectedVoiceURI}
            onChange={(e) => onSelectVoiceURI(e.target.value)}
          >
            <option value="">System Default Voice</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="control-row">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.83rem' }}>
          <input
            type="checkbox"
            checked={activeProfile.explicitConfirmation}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                explicitConfirmation: e.target.checked,
              })
            }
          />
          Require explicit confirmation before speaking (always enforced in Engineering Bench)
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.83rem' }}>
          <input
            type="checkbox"
            checked={activeProfile.requireRestBetweenActions}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                requireRestBetweenActions: e.target.checked,
              })
            }
          />
          Require REST (IDLE) re-arm between contractions &amp; upon reconnect
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.83rem' }}>
          <input
            type="checkbox"
            checked={activeProfile.audioEarcons}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                audioEarcons: e.target.checked,
              })
            }
          />
          Subtle audio earcons
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() =>
            speakUtterance('MuscleTalk version zero point two voice check.', {
              rate: activeProfile.speechRate,
              pitch: activeProfile.speechPitch,
              voiceURI: selectedVoiceURI,
            })
          }
        >
          Test Browser Speech Output
        </button>
      </div>
    </div>
  );
};
