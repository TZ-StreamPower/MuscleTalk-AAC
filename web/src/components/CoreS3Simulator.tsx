import React from 'react';
import {
  AacDataContext,
  getVisibleScanTargets,
} from '../engine/aacEngine';
import { AacState, ScanTarget } from '../engine/types';
import { LineIcon } from '../illustrations/LineIcon';

interface CoreS3SimulatorProps {
  state: AacState;
  ctx: AacDataContext;
  scale15: boolean;
  onToggleScale: () => void;
  scanProgressPct: number;
  onTouchTarget: (index: number) => void;
  onTouchConfirmModal: (confirm: boolean) => void;
  onHardwareBtn: (btn: 'A' | 'B' | 'C') => void;
}

export const CoreS3Simulator: React.FC<CoreS3SimulatorProps> = ({
  state,
  ctx,
  scale15,
  onToggleScale,
  scanProgressPct,
  onTouchTarget,
  onTouchConfirmModal,
  onHardwareBtn,
}) => {
  const targets = getVisibleScanTargets(state, ctx);
  const safeFocus = targets.length > 0 ? state.focusIndex % targets.length : 0;

  const cardTargets = targets.filter(
    (t) =>
      t.kind !== 'DOCK_BACK' || t.id === 'followup-same-topic'
  ).filter(
    (t) =>
      t.kind !== 'DOCK_UNDO' &&
      t.kind !== 'DOCK_REPAIR' &&
      t.kind !== 'DOCK_HOME'
  );

  const dockTargets = targets.filter(
    (t) =>
      (t.kind === 'DOCK_BACK' && t.id === 'dock-back') ||
      t.kind === 'DOCK_UNDO' ||
      t.kind === 'DOCK_REPAIR' ||
      t.kind === 'DOCK_HOME'
  );

  const screenTitle = (() => {
    switch (state.screen) {
      case 'HOME_HUB':
        return 'MuscleTalk · Scenarios';
      case 'FAVOURITES_GRID':
        return '★ Favourites';
      case 'REPAIR_GRID':
        return 'Conversation Repair';
      case 'FOLLOWUP_GRID':
        return `Follow-up · ${state.activePhrase?.label ?? ''}`;
      case 'CATEGORY_GRID':
        return (
          ctx.scenarios.find((s) => s.id === state.activeScenarioId)?.label ??
          'Phrases'
        );
    }
  })();

  const renderCard = (t: ScanTarget) => {
    const isFocused = !state.pendingConfirm && safeFocus === t.index;
    const accentClass = `cs3-accent-${t.accent ?? 'stone'}`;
    return (
      <button
        key={t.id}
        type="button"
        className={`cs3-card ${isFocused ? 'focused' : ''}`}
        onClick={() => onTouchTarget(t.index)}
        title={t.speech ?? t.label}
      >
        <div className="cs3-card-top">
          <LineIcon
            icon={t.icon}
            size={state.screen === 'HOME_HUB' ? 18 : 21}
            stroke={isFocused ? '#C96442' : '#191816'}
          />
          <span className={`cs3-accent-dot ${accentClass}`} />
        </div>
        <span className="cs3-card-label">{t.label}</span>
      </button>
    );
  };

  return (
    <div className={`cores3-stage ${scale15 ? 'cores3-scale-15' : 'cores3-scale-10'}`}>
      <div className="cores3-bezel">
        <div className="cores3-top-chin">
          <span>M5STACK CORES3 · 320×240 IPS</span>
          <span className="camera-dot" title="CoreS3 front sensor & mic" />
          <button
            type="button"
            onClick={onToggleScale}
            style={{
              background: 'transparent',
              border: '1px solid #4A4742',
              color: '#C5BFB3',
              borderRadius: 4,
              fontSize: '0.66rem',
              padding: '1px 6px',
              cursor: 'pointer',
            }}
          >
            {scale15 ? '1.5× View' : '1.0× Native'}
          </button>
        </div>

        <div className="cores3-viewport-wrapper">
          <div className="cores3-screen" role="region" aria-label="CoreS3 AAC Display">
            {/* Top Status Bar */}
            <div className="cs3-topbar">
              <span>{screenTitle}</span>
              <div className="cs3-status-cluster">
                <span className="cs3-badge mode">
                  {ctx.profile.inputMode === 'SINGLE_SWITCH_SCAN' ? 'SCAN' : 'EMG'}
                </span>
                <span
                  className={`cs3-badge ${
                    state.pausedDisconnected ? 'link-paused' : 'link-ok'
                  }`}
                >
                  {state.pausedDisconnected ? 'PAUSED' : 'READY'}
                </span>
              </div>
            </div>

            {/* Utterance / Guidance Strip */}
            <div className="cs3-utterance-strip">
              <span className="cs3-utterance-text">
                {state.lastSpoken
                  ? `“${state.lastSpoken.speech}”`
                  : state.statusBanner}
              </span>
            </div>

            {/* Auto-scan progress indicator */}
            {ctx.profile.inputMode === 'SINGLE_SWITCH_SCAN' &&
              !state.pausedDisconnected && (
                <div className="cs3-scan-bar">
                  <div
                    className="cs3-scan-bar-fill"
                    style={{ width: `${Math.min(100, Math.max(0, scanProgressPct))}%` }}
                  />
                </div>
              )}

            {/* Main Choice Grid */}
            <div
              className={
                state.screen === 'HOME_HUB' ? 'cs3-grid-home' : 'cs3-grid-2x2'
              }
            >
              {cardTargets.map(renderCard)}
            </div>

            {/* Bottom Utility Dock */}
            <div className="cs3-dock">
              {dockTargets.map((dt) => {
                const isFocused = !state.pendingConfirm && safeFocus === dt.index;
                return (
                  <button
                    key={dt.id}
                    type="button"
                    className={`cs3-dock-btn ${isFocused ? 'focused' : ''}`}
                    onClick={() => onTouchTarget(dt.index)}
                  >
                    <LineIcon icon={dt.icon} size={13} />
                    <span>{dt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Explicit Confirmation Overlay */}
            {state.pendingConfirm && (
              <div className="cs3-overlay" role="dialog" aria-label="Confirm selection">
                <div className="cs3-confirm-box">
                  <div className="cs3-confirm-tag">Confirm Phrase Output</div>
                  <div className="cs3-confirm-speech">
                    “{state.pendingConfirm.speech}”
                  </div>
                </div>
                <div className="cs3-confirm-actions">
                  <button
                    type="button"
                    className={`cs3-confirm-btn ${
                      state.pendingConfirm.modalFocusIndex === 0 ? 'focused' : ''
                    }`}
                    onClick={() => onTouchConfirmModal(true)}
                  >
                    <LineIcon icon="check" size={16} stroke="#3F5947" />
                    <span>Speak Now</span>
                  </button>
                  <button
                    type="button"
                    className={`cs3-confirm-btn cancel ${
                      state.pendingConfirm.modalFocusIndex === 1 ? 'focused' : ''
                    }`}
                    onClick={() => onTouchConfirmModal(false)}
                  >
                    <LineIcon icon="stop" size={16} stroke="#9E482B" />
                    <span>Cancel</span>
                  </button>
                </div>
              </div>
            )}

            {/* Disconnection Safety Pause Banner */}
            {state.pausedDisconnected && (
              <div className="cs3-paused-banner" role="status">
                <div style={{ fontWeight: 700, fontSize: 11.5, marginBottom: 3 }}>
                  EMG Sensor Disconnected — Paused
                </div>
                <div style={{ fontSize: 10, color: '#5C5852' }}>
                  Current focus preserved. Reconnect BLE transmitter or tap cards directly.
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Capacitive Bezel Touch Zones (BtnA, BtnB, BtnC on CoreS3) */}
        <div className="cs3-touch-bar">
          <button
            type="button"
            className="cs3-hw-btn"
            onClick={() => onHardwareBtn('A')}
            title="CoreS3 Touch Zone A -> NEXT"
          >
            ○ BtnA · NEXT
          </button>
          <button
            type="button"
            className="cs3-hw-btn"
            onClick={() => onHardwareBtn('B')}
            title="CoreS3 Touch Zone B -> SELECT"
          >
            ○ BtnB · SELECT
          </button>
          <button
            type="button"
            className="cs3-hw-btn"
            onClick={() => onHardwareBtn('C')}
            title="CoreS3 Touch Zone C -> REPAIR"
          >
            ○ BtnC · REPAIR
          </button>
        </div>
      </div>
    </div>
  );
};
