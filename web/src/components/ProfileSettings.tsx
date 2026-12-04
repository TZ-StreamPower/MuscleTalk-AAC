import React, { useEffect, useState } from 'react';
import { InputMode, UserProfile } from '../engine/types';
import { getAvailableVoices, speakUtterance } from '../engine/speech';

interface ProfileSettingsProps {
  profiles: UserProfile[];
  activeProfile: UserProfile;
  selectedVoiceURI: string;
  onSelectProfileId: (id: string) => void;
  onUpdateProfile: (updated: UserProfile) => void;
  onSelectVoiceURI: (uri: string) => void;
}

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

  return (
    <div className="panel-card stack-col">
      <div className="panel-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="panel-title">User Profiles, Scanning &amp; Speech</h2>
          <p className="panel-caption">
            Tailor EMG confidence thresholds, single-switch scan speed, confirmation, and voice output.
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
          Interaction Mode
          <select
            className="select-input"
            value={activeProfile.inputMode}
            onChange={(e) =>
              onUpdateProfile({
                ...activeProfile,
                inputMode: e.target.value as InputMode,
              })
            }
          >
            <option value="EMG_TWO_ACTION">
              Two-Gesture EMG (OPEN → Next, CLOSE → Select)
            </option>
            <option value="SINGLE_SWITCH_SCAN">
              Single-Switch Automatic Scanning
            </option>
          </select>
        </label>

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
          EMG Confidence Gate: {Math.round(activeProfile.minConfidence * 100)}%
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
          Duplicate Refractory Window: {activeProfile.refractoryMs} ms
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
          Browser Speech Synthesis Voice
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
          Require explicit confirmation before speaking phrases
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
          Require REST (IDLE) re-arm between muscle contractions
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
            speakUtterance('Hello, MuscleTalk voice synthesis is ready.', {
              rate: activeProfile.speechRate,
              pitch: activeProfile.speechPitch,
              voiceURI: selectedVoiceURI,
            })
          }
        >
          Test Browser Speech Output
        </button>

        <span style={{ fontSize: '0.77rem', color: 'var(--ink-muted)' }}>
          CoreS3 Native Audio: Plays 16 kHz mono PCM clips from{' '}
          <code>/aac/audio/&lt;id&gt;.wav</code> on microSD/LittleFS with{' '}
          <code>M5.Speaker</code> tone earcon fallback.
        </span>
      </div>
    </div>
  );
};
