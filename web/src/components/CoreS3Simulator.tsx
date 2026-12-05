import React, { useRef } from 'react';
import {
  AacDataContext,
  getVisibleScanTargets,
} from '../engine/aacEngine';
import { AacState, ConnectionState, ScanTarget } from '../engine/types';
import { LineIcon } from '../illustrations/LineIcon';

interface CoreS3SimulatorProps {
  state: AacState;
  ctx: AacDataContext;
  connectionState: ConnectionState;
  scale15: boolean;
  onToggleScale: () => void;
  scanProgressPct: number;
  onTouchTarget: (index: number) => void;
  onStepDirection: (dir: 'PREVIOUS' | 'NEXT') => void;
  onTouchConfirmModal: (confirm: boolean) => void;
  onHardwareBtn: (btn: 'A' | 'B' | 'C') => void;
}

export const CoreS3Simulator: React.FC<CoreS3SimulatorProps> = ({
  state,
  ctx,
  connectionState,
  scale15,
  onToggleScale,
  scanProgressPct,
  onTouchTarget,
  onStepDirection,
  onTouchConfirmModal,
  onHardwareBtn,
}) => {
  const targets = getVisibleScanTargets(state, ctx);
  const safeFocus =
    targets.length > 0
      ? ((state.focusIndex % targets.length) + targets.length) % targets.length
      : 0;

  const cardTargets = targets.filter((t) => !t.isDock);
  const dockTargets = targets.filter((t) => t.isDock);

  // Remember last focused card index when focus visits bottom dock so Carousel/Single stays steady
  const lastCardOrdinalRef = useRef<number>(0);
  const activeCardOrdinal = cardTargets.findIndex((c) => c.index === safeFocus);
  if (activeCardOrdinal >= 0) {
    lastCardOrdinalRef.current = activeCardOrdinal;
  }
  const displayOrdinal =
    cardTargets.length > 0
      ? activeCardOrdinal >= 0
        ? activeCardOrdinal
        : lastCardOrdinalRef.current % cardTargets.length
      : 0;

  const isCardFocused = !state.pendingConfirm && activeCardOrdinal >= 0;

  const screenTitle = (() => {
    switch (state.screen) {
      case 'L1_CATEGORIES':
        return 'L1 · Categories';
      case 'L2_SUBCATEGORIES': {
        const l1 = ctx.l1Categories.find((c) => c.id === state.activeL1Id);
        return `L2 · ${l1?.shortLabel ?? 'Topics'}`;
      }
      case 'L3_EXPRESSIONS': {
        const l2 = ctx.l2Subcategories.find((s) => s.id === state.activeL2Id);
        return `L3 · ${l2?.shortLabel ?? 'Phrases'}`;
      }
      case 'L4_EXTENDED':
        return `L4 · ${state.activePhrase?.label ?? 'Extended'}`;
      case 'FOLLOWUP_VIEW':
        return `Follow-up · ${state.activePhrase?.label ?? ''}`;
      case 'FAVOURITES_VIEW':
        return '★ Favourites';
      case 'REPAIR_VIEW':
        return 'Conversation Repair';
    }
  })();

  const modeShortLabel =
    ctx.profile.controlMode === 'BINARY_SCAN'
      ? 'BIN·SCAN'
      : ctx.profile.controlMode === 'TWO_COMMAND'
        ? '2-CMD'
        : 'DIR·SIM';

  const linkBadge = (() => {
    if (connectionState === 'DISCONNECTED' || state.pausedDisconnected) {
      return { text: 'PAUSED', cls: 'link-paused' };
    }
    if (connectionState === 'BLE_CONNECTED') {
      return { text: 'BLE', cls: 'link-ble' };
    }
    return { text: 'SIM', cls: 'link-sim' };
  })();

  const renderGridCard = (t: ScanTarget) => {
    const isFocused = !state.pendingConfirm && safeFocus === t.index;
    const accentClass = `cs3-accent-${t.accent ?? 'stone'}`;
    return (
      <button
        key={t.id}
        type="button"
        className={`cs3-card ${isFocused ? 'focused' : ''}`}
        onClick={() => onTouchTarget(t.index)}
        title={t.speech ?? t.sublabel ?? t.label}
      >
        <div className="cs3-card-top">
          <LineIcon
            icon={t.icon}
            size={20}
            stroke={isFocused ? '#C96442' : '#191816'}
          />
          <span className={`cs3-accent-dot ${accentClass}`} />
        </div>
        <span className="cs3-card-label">{t.label}</span>
      </button>
    );
  };

  const renderStage = () => {
    if (cardTargets.length === 0) {
      return (
        <div className="cs3-stage-single">
          <div className="cs3-single-card">
            <span className="cs3-hero-sub">No items in this category yet.</span>
          </div>
        </div>
      );
    }

    const layout = ctx.profile.uiLayout;

    if (layout === 'GRID_2X2') {
      return <div className="cs3-grid-2x2">{cardTargets.slice(0, 4).map(renderGridCard)}</div>;
    }

    const centerItem = cardTargets[displayOrdinal];

    if (layout === 'SINGLE_FOCUS') {
      return (
        <div className="cs3-stage-single">
          <button
            type="button"
            className={`cs3-single-card ${isCardFocused ? 'focused' : ''}`}
            onClick={() => onTouchTarget(centerItem.index)}
          >
            <div className="cs3-hero-meta">
              <span className="cs3-level-tag">{centerItem.levelTag ?? 'ITEM'}</span>
              <span>
                ‹ {displayOrdinal + 1} of {cardTargets.length} ›
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <LineIcon
                icon={centerItem.icon}
                size={28}
                stroke={isCardFocused ? '#C96442' : '#191816'}
              />
              <span className="cs3-hero-label" style={{ fontSize: '16px' }}>
                {centerItem.label}
              </span>
            </div>
            <div className="cs3-hero-sub">
              {centerItem.speech
                ? `“${centerItem.speech}”`
                : centerItem.sublabel ?? 'Select to open'}
            </div>
          </button>
        </div>
      );
    }

    // Default Layout: CAROUSEL (Focus-Centred with Previous & Next peek cards)
    const prevOrdinal = (displayOrdinal + cardTargets.length - 1) % cardTargets.length;
    const nextOrdinal = (displayOrdinal + 1) % cardTargets.length;
    const prevItem = cardTargets[prevOrdinal];
    const nextItem = cardTargets[nextOrdinal];

    return (
      <div className="cs3-stage-carousel">
        <button
          type="button"
          className="cs3-peek-card"
          onClick={() => onStepDirection('PREVIOUS')}
          title={`Previous: ${prevItem.label}`}
        >
          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)' }}>‹ PREV</span>
          <LineIcon icon={prevItem.icon} size={16} stroke="#5C5852" />
          <span className="cs3-peek-label">{prevItem.label}</span>
        </button>

        <button
          type="button"
          className={`cs3-hero-card ${isCardFocused ? 'focused' : ''}`}
          onClick={() => onTouchTarget(centerItem.index)}
          title={centerItem.speech ?? centerItem.label}
        >
          <div className="cs3-hero-meta">
            <span className="cs3-level-tag">{centerItem.levelTag ?? 'ITEM'}</span>
            <span>
              {displayOrdinal + 1}/{cardTargets.length}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <LineIcon
              icon={centerItem.icon}
              size={24}
              stroke={isCardFocused ? '#C96442' : '#191816'}
            />
            <span className="cs3-hero-label">{centerItem.label}</span>
          </div>
          <div className="cs3-hero-sub">
            {centerItem.speech
              ? `“${centerItem.speech}”`
              : centerItem.sublabel ?? 'Select to enter'}
          </div>
        </button>

        <button
          type="button"
          className="cs3-peek-card"
          onClick={() => onStepDirection('NEXT')}
          title={`Next: ${nextItem.label}`}
        >
          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)' }}>NEXT ›</span>
          <LineIcon icon={nextItem.icon} size={16} stroke="#5C5852" />
          <span className="cs3-peek-label">{nextItem.label}</span>
        </button>
      </div>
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
              <span className="cs3-title-truncate">{screenTitle}</span>
              <div className="cs3-status-cluster">
                <span className="cs3-badge mode">{modeShortLabel}</span>
                <span className={`cs3-badge ${linkBadge.cls}`}>{linkBadge.text}</span>
              </div>
            </div>

            {/* Utterance / Guidance Strip */}
            <div className="cs3-utterance-strip">
              <span className="cs3-utterance-text">
                {state.screen === 'L4_EXTENDED'
                  ? 'L4 Offline Stub · Reserved LLM Interface'
                  : state.lastSpoken
                    ? `“${state.lastSpoken.speech}”`
                    : state.statusBanner}
              </span>
            </div>

            {/* Auto-scan progress indicator */}
            {ctx.profile.controlMode === 'BINARY_SCAN' &&
              !state.pausedDisconnected && (
                <div className="cs3-scan-bar">
                  <div
                    className="cs3-scan-bar-fill"
                    style={{ width: `${Math.min(100, Math.max(0, scanProgressPct))}%` }}
                  />
                </div>
              )}

            {/* Main 150px Stage */}
            {renderStage()}

            {/* Persistent Bottom Utility Dock */}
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
                    <LineIcon icon={dt.icon} size={12} />
                    <span>{dt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Explicit Confirmation Overlay */}
            {state.pendingConfirm && (
              <div className="cs3-overlay" role="dialog" aria-label="Confirm selection">
                <div className="cs3-confirm-box">
                  <div className="cs3-confirm-tag">
                    Confirm {state.pendingConfirm.level} Output
                    {ctx.workspaceMode === 'ENGINEERING_BENCH' ? ' · Research Lock' : ''}
                  </div>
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
                <div style={{ fontWeight: 700, fontSize: 11.2, marginBottom: 3 }}>
                  Input Disconnected — Scanning Paused
                </div>
                <div style={{ fontSize: 9.8, color: '#5C5852' }}>
                  Focus preserved. Upon reconnect, send REST first to re-arm.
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
            title="CoreS3 Touch Zone A -> PREVIOUS / NEXT"
          >
            ○ BtnA · {ctx.profile.controlMode === 'DIRECTIONAL' ? 'PREV' : 'NEXT'}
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
