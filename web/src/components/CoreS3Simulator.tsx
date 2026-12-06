import React, { useRef, useState } from 'react';
import {
  AacDataContext,
  getVisibleScanTargets,
} from '../engine/aacEngine';
import {
  INTENSITY_LABELS,
  MOOD_LABELS,
} from '../engine/expressiveVoice';
import { localizeL1, localizeL2, tUi } from '../engine/i18n';
import {
  AacState,
  ConnectionState,
  VoiceIntensity,
  VoiceMood,
} from '../engine/types';
import { LineIcon } from '../illustrations/LineIcon';

interface CoreS3SimulatorProps {
  state: AacState;
  ctx: AacDataContext;
  connectionState: ConnectionState;
  scale15: boolean;
  scanProgressPct: number;
  onTouchTarget: (index: number) => void;
  onStepDirection: (dir: 'PREVIOUS' | 'NEXT') => void;
  onTouchConfirmModal: (confirm: boolean) => void;
  onAdjustConfirmVoice?: (
    action:
      | { type: 'TOGGLE_ADJUST' }
      | { type: 'CYCLE_FAV_MOOD' }
      | { type: 'CYCLE_ALL_MOODS' }
      | { type: 'SET_MOOD'; mood: VoiceMood }
      | { type: 'CYCLE_INTENSITY' }
      | { type: 'SET_INTENSITY'; intensity: VoiceIntensity }
      | { type: 'REGENERATE_WORDING' }
  ) => void;
  onDeckAction: (action: 'BACK' | 'SELECT' | 'REPAIR' | 'LEFT' | 'RIGHT' | 'REST') => void;
}

export const CoreS3Simulator: React.FC<CoreS3SimulatorProps> = ({
  state,
  ctx,
  connectionState,
  scale15,
  scanProgressPct,
  onTouchTarget,
  onStepDirection,
  onTouchConfirmModal,
  onAdjustConfirmVoice,
  onDeckAction,
}) => {
  const [pressedId, setPressedId] = useState<string | null>(null);
  const uiLoc = ctx.languages?.uiLocale ?? 'en';
  const commLoc = ctx.languages?.commLocale ?? 'en';

  const pulsePress = (id: string, cb: () => void) => {
    setPressedId(id);
    window.setTimeout(() => setPressedId((cur) => (cur === id ? null : cur)), 110);
    cb();
  };

  const targets = getVisibleScanTargets(state, ctx);
  const safeFocus =
    targets.length > 0
      ? ((state.focusIndex % targets.length) + targets.length) % targets.length
      : 0;

  const cardTargets = targets.filter((t) => !t.isDock);
  const dockTargets = targets.filter((t) => t.isDock);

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
        return tUi('app.title', uiLoc);
      case 'L2_SUBCATEGORIES': {
        const raw = ctx.l1Categories.find((c) => c.id === state.activeL1Id);
        return raw ? localizeL1(raw, commLoc).shortLabel : 'L2';
      }
      case 'L3_EXPRESSIONS': {
        const raw = ctx.l2Subcategories.find((s) => s.id === state.activeL2Id);
        return raw ? localizeL2(raw, commLoc).shortLabel : 'L3';
      }
      case 'L4_EXTENDED':
        return `L4 · ${state.activePhrase?.label ?? ''}`;
      case 'FOLLOWUP_VIEW':
        return state.activePhrase?.label ?? 'Follow-up';
      case 'FAVOURITES_VIEW':
        return tUi('nav.favourites', uiLoc);
      case 'REPAIR_VIEW':
        return tUi('nav.repair', uiLoc);
      case 'SETTINGS_ROOT':
        return tUi('settings.title', uiLoc);
      case 'SETTINGS_GROUP':
        return tUi(`settings.${state.activeSettingsGroup}`, uiLoc);
    }
  })();

  const modeBadge =
    ctx.profile.controlMode === 'BINARY_SCAN'
      ? tUi('ctrl.binary', uiLoc)
      : ctx.profile.controlMode === 'TWO_COMMAND'
        ? tUi('ctrl.twoCmd', uiLoc)
        : tUi('ctrl.directional', uiLoc);

  const linkPill = (() => {
    if (connectionState === 'DISCONNECTED' || state.pausedDisconnected) {
      return { text: tUi('conn.paused', uiLoc), cls: 'paused' };
    }
    if (connectionState === 'BLE_CONNECTED') {
      return { text: tUi('conn.ble', uiLoc), cls: 'ble' };
    }
    return { text: tUi('conn.sim', uiLoc), cls: 'sim' };
  })();

  const renderIndustrialList = () => {
    const visibleRows = 4;
    const total = cardTargets.length;
    let windowStart = 0;
    if (total > visibleRows) {
      windowStart = Math.min(
        Math.max(0, displayOrdinal - 1),
        total - visibleRows
      );
    }
    const slice = cardTargets.slice(windowStart, windowStart + visibleRows);

    return (
      <div className="cs3-stage-list">
        {slice.map((item) => {
          const focused = !state.pendingConfirm && safeFocus === item.index;
          const isPressed = pressedId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`cs3-list-row ${focused ? 'focused' : ''} ${
                isPressed ? 'pressed' : ''
              }`}
              onClick={() => pulsePress(item.id, () => onTouchTarget(item.index))}
              title={item.speech ?? item.sublabel ?? item.label}
            >
              <div className="cs3-row-tag-zone">
                <span className={`cs3-dot ${item.semanticDot ?? 'slate'}`} />
                <span className="cs3-row-tag-text">{item.levelTag ?? 'AAC'}</span>
              </div>

              <div className="cs3-row-main">
                <span className="cs3-row-label">{item.label}</span>
                {item.sublabel && !item.valueBadge && (
                  <span className="cs3-row-sub">{item.sublabel}</span>
                )}
              </div>

              <div className="cs3-row-right">
                {item.valueBadge && <span>{item.valueBadge}</span>}
                {item.hasChevron && <span>›</span>}
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  const renderStage = () => {
    if (cardTargets.length === 0) {
      return (
        <div className="cs3-stage-single">
          <div className="cs3-single-card">
            <span className="cs3-hero-sub">—</span>
          </div>
        </div>
      );
    }

    const layout = ctx.profile.uiLayout;

    if (layout === 'INDUSTRIAL_LIST') {
      return renderIndustrialList();
    }

    if (layout === 'GRID_2X2') {
      return (
        <div className="cs3-grid-2x2">
          {cardTargets.slice(0, 4).map((t) => {
            const isFocused = !state.pendingConfirm && safeFocus === t.index;
            return (
              <button
                key={t.id}
                type="button"
                className={`cs3-card ${isFocused ? 'focused' : ''}`}
                onClick={() => pulsePress(t.id, () => onTouchTarget(t.index))}
              >
                <div className="cs3-card-top">
                  <LineIcon icon={t.icon} size={18} />
                  <span className={`cs3-dot ${t.semanticDot ?? 'slate'}`} />
                </div>
                <span className="cs3-card-label">{t.label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    const centerItem = cardTargets[displayOrdinal];

    if (layout === 'SINGLE_FOCUS') {
      return (
        <div className="cs3-stage-single">
          <button
            type="button"
            className={`cs3-single-card ${isCardFocused ? 'focused' : ''}`}
            onClick={() =>
              pulsePress(centerItem.id, () => onTouchTarget(centerItem.index))
            }
          >
            <div className="cs3-hero-meta">
              <span>{centerItem.levelTag ?? 'AAC'}</span>
              <span>
                {displayOrdinal + 1} / {cardTargets.length}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <LineIcon icon={centerItem.icon} size={24} />
              <span className="cs3-hero-label" style={{ fontSize: '15.5px' }}>
                {centerItem.label}
              </span>
            </div>
            <div className="cs3-hero-sub">
              {centerItem.valueBadge ?? centerItem.speech ?? centerItem.sublabel ?? ''}
            </div>
          </button>
        </div>
      );
    }

    // CAROUSEL
    const prevOrdinal = (displayOrdinal + cardTargets.length - 1) % cardTargets.length;
    const nextOrdinal = (displayOrdinal + 1) % cardTargets.length;
    const prevItem = cardTargets[prevOrdinal];
    const nextItem = cardTargets[nextOrdinal];

    return (
      <div className="cs3-stage-carousel">
        <button
          type="button"
          className="cs3-peek-card"
          onClick={() => pulsePress('peek-prev', () => onStepDirection('PREVIOUS'))}
        >
          <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)' }}>‹</span>
          <LineIcon icon={prevItem.icon} size={15} />
          <span className="cs3-peek-label">{prevItem.label}</span>
        </button>

        <button
          type="button"
          className={`cs3-hero-card ${isCardFocused ? 'focused' : ''}`}
          onClick={() =>
            pulsePress(centerItem.id, () => onTouchTarget(centerItem.index))
          }
        >
          <div className="cs3-hero-meta">
            <span>{centerItem.levelTag ?? 'AAC'}</span>
            <span>
              {displayOrdinal + 1}/{cardTargets.length}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <LineIcon icon={centerItem.icon} size={21} />
            <span className="cs3-hero-label">{centerItem.label}</span>
          </div>
          <div className="cs3-hero-sub">
            {centerItem.valueBadge ?? centerItem.speech ?? centerItem.sublabel ?? ''}
          </div>
        </button>

        <button
          type="button"
          className="cs3-peek-card"
          onClick={() => pulsePress('peek-next', () => onStepDirection('NEXT'))}
        >
          <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)' }}>›</span>
          <LineIcon icon={nextItem.icon} size={15} />
          <span className="cs3-peek-label">{nextItem.label}</span>
        </button>
      </div>
    );
  };

  return (
    <div className={`cores3-stage ${scale15 ? 'cores3-scale-15' : 'cores3-scale-10'}`}>
      <div className="ind-device-chassis">
        {/* Top Display Lid */}
        <div className="ind-screen-lid">
          <div className="cores3-viewport-wrapper">
            <div className="cores3-screen" role="region" aria-label="CoreS3 AAC Display">
              {/* Precision Industrial Header */}
              <div className="cs3-topbar">
                <div className="cs3-header-left">
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 9,
                      color: 'var(--focus-border)',
                      fontWeight: 700,
                    }}
                  >
                    &gt;_
                  </span>
                  <span className="cs3-title-truncate">{screenTitle}</span>
                </div>
                <div className="cs3-status-cluster">
                  {cardTargets.length > 0 && (
                    <span className="cs3-count-label">
                      {displayOrdinal + 1}/{cardTargets.length}
                    </span>
                  )}
                  <span className="cs3-pill mode">{modeBadge}</span>
                  <span className={`cs3-pill ${linkPill.cls}`}>{linkPill.text}</span>
                </div>
              </div>

              {/* Binary Auto-Scan Progress Hairline */}
              {ctx.profile.controlMode === 'BINARY_SCAN' &&
                !state.pausedDisconnected && (
                  <div className="cs3-scan-progress">
                    <div
                      className="cs3-scan-progress-fill"
                      style={{
                        width: `${Math.min(100, Math.max(0, scanProgressPct))}%`,
                      }}
                    />
                  </div>
                )}

              {/* 180px Stage */}
              {renderStage()}

              {/* 34px Persistent Action Dock */}
              <div className="cs3-dock">
                {dockTargets.map((dt) => {
                  const isFocused = !state.pendingConfirm && safeFocus === dt.index;
                  return (
                    <button
                      key={dt.id}
                      type="button"
                      className={`cs3-dock-btn ${isFocused ? 'focused' : ''}`}
                      onClick={() => pulsePress(dt.id, () => onTouchTarget(dt.index))}
                    >
                      <LineIcon icon={dt.icon} size={11} />
                      <span>{dt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Explicit Confirmation Overlay with Optional Expressive Mood & Intensity */}
              {state.pendingConfirm && (
                <div className="cs3-overlay" role="dialog" aria-label="Confirm speech">
                  <div className="cs3-confirm-box">
                    <div
                      className="cs3-confirm-tag"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span>
                        {state.pendingConfirm.reconfirmRequired
                          ? tUi('confirm.reconfirmLock', uiLoc)
                          : tUi('confirm.header', uiLoc)}
                        {' · '}
                        {uiLoc === 'zh-Hans'
                          ? MOOD_LABELS[state.pendingConfirm.mood].zh
                          : MOOD_LABELS[state.pendingConfirm.mood].en}
                        {' ('}
                        {uiLoc === 'zh-Hans'
                          ? INTENSITY_LABELS[state.pendingConfirm.intensity].zh
                          : INTENSITY_LABELS[state.pendingConfirm.intensity].en}
                        {')'}
                        {state.pendingConfirm.level === 'L4'
                          ? ` · ${tUi('confirm.l4Lock', uiLoc)}`
                          : ctx.workspaceMode === 'ENGINEERING_BENCH'
                            ? ` · ${tUi('confirm.researchLock', uiLoc)}`
                            : ''}
                        {state.pendingConfirm.latencyMs !== undefined
                          ? ` · ${state.pendingConfirm.latencyMs}ms${
                              state.pendingConfirm.deduplicated ? ' DEDUP' : ''
                            }`
                          : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onAdjustConfirmVoice?.({ type: 'REGENERATE_WORDING' })
                        }
                        title="Regenerate wording (requires explicit reconfirmation)"
                        style={{
                          fontSize: 8.5,
                          padding: '1px 5px',
                          borderRadius: 3,
                          border: '1px solid var(--border-strong)',
                          background: 'var(--bg-surface)',
                          color: 'var(--ink-primary)',
                          cursor: 'pointer',
                        }}
                      >
                        ↻ {tUi('confirm.regenBtn', uiLoc)}
                      </button>
                    </div>
                    <div className="cs3-confirm-speech">
                      “{state.pendingConfirm.speech}”
                    </div>
                    {state.pendingConfirm.moodNotice && (
                      <div
                        style={{
                          fontSize: 8.5,
                          color: 'var(--ink-secondary)',
                          marginTop: 3,
                        }}
                      >
                        {state.pendingConfirm.moodNotice}
                      </div>
                    )}
                  </div>

                  {!state.pendingConfirm.adjusting ? (
                    <div className="cs3-confirm-actions">
                      <button
                        type="button"
                        disabled={state.pendingConfirm.regenStatus === 'GENERATING'}
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.modalFocusIndex === 0 ? 'focused' : ''
                        }`}
                        onClick={() => onTouchConfirmModal(true)}
                      >
                        <LineIcon icon="check" size={14} />
                        <span>
                          {state.pendingConfirm.regenStatus === 'GENERATING'
                            ? tUi('confirm.regenerating', uiLoc)
                            : state.pendingConfirm.reconfirmRequired
                              ? tUi('confirm.reconfirm', uiLoc)
                              : tUi('confirm.speak', uiLoc)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.modalFocusIndex === 1 ? 'focused' : ''
                        }`}
                        onClick={() => onTouchConfirmModal(false)}
                      >
                        <LineIcon icon="stop" size={14} />
                        <span>{tUi('confirm.cancel', uiLoc)}</span>
                      </button>
                      <button
                        type="button"
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.modalFocusIndex === 2 ? 'focused' : ''
                        }`}
                        onClick={() =>
                          onAdjustConfirmVoice?.({ type: 'TOGGLE_ADJUST' })
                        }
                      >
                        <LineIcon icon="spark" size={14} />
                        <span>
                          {tUi('confirm.moodBtn', uiLoc)}:{' '}
                          {uiLoc === 'zh-Hans'
                            ? MOOD_LABELS[state.pendingConfirm.mood].zh
                            : MOOD_LABELS[state.pendingConfirm.mood].en}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="cs3-confirm-actions" style={{ flexWrap: 'wrap', gap: 4 }}>
                      <button
                        type="button"
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.adjustFocus === 0 ? 'focused' : ''
                        }`}
                        onClick={() =>
                          onAdjustConfirmVoice?.({ type: 'CYCLE_FAV_MOOD' })
                        }
                      >
                        <span>
                          ★{' '}
                          {uiLoc === 'zh-Hans'
                            ? MOOD_LABELS[state.pendingConfirm.mood].zh
                            : MOOD_LABELS[state.pendingConfirm.mood].en}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.adjustFocus === 1 ? 'focused' : ''
                        }`}
                        onClick={() =>
                          onAdjustConfirmVoice?.({ type: 'CYCLE_ALL_MOODS' })
                        }
                      >
                        <span>All 8 ›</span>
                      </button>
                      <button
                        type="button"
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.adjustFocus === 2 ? 'focused' : ''
                        }`}
                        onClick={() =>
                          onAdjustConfirmVoice?.({ type: 'CYCLE_INTENSITY' })
                        }
                      >
                        <span>
                          {uiLoc === 'zh-Hans'
                            ? INTENSITY_LABELS[state.pendingConfirm.intensity].zh
                            : INTENSITY_LABELS[state.pendingConfirm.intensity].en}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.adjustFocus === 3 ? 'focused' : ''
                        }`}
                        onClick={() =>
                          onAdjustConfirmVoice?.({ type: 'TOGGLE_ADJUST' })
                        }
                      >
                        <LineIcon icon="check" size={13} />
                        <span>{tUi('confirm.doneAdjust', uiLoc)}</span>
                      </button>
                      <button
                        type="button"
                        className={`cs3-confirm-btn ${
                          state.pendingConfirm.adjustFocus === 4 ? 'focused' : ''
                        }`}
                        onClick={() =>
                          onAdjustConfirmVoice?.({ type: 'REGENERATE_WORDING' })
                        }
                      >
                        <span>↻ {tUi('confirm.regenBtn', uiLoc)}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Disconnection Pause Banner */}
              {state.pausedDisconnected && (
                <div className="cs3-paused-banner" role="status">
                  <div style={{ fontWeight: 700, fontSize: 11, marginBottom: 3 }}>
                    {tUi('conn.pausedFull', uiLoc)}
                  </div>
                  <div style={{ fontSize: 9.4, color: 'var(--ink-secondary)' }}>
                    Focus preserved. Send REST after reconnect to re-arm.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sculpted Hinge + Micro-Grooved Deck */}
        <div className="ind-hinge-barrel" aria-hidden="true" />
        <div className="ind-groove-deck" aria-hidden="true" />

        {/* Lower Tactile Hardware Deck: 3 Piano Keys + Directional Wheel */}
        <div className="ind-lower-deck">
          <div className="ind-paddle-bank">
            <button
              type="button"
              className={`ind-paddle-key ${pressedId === 'pad-back' ? 'pressed' : ''}`}
              onClick={() => pulsePress('pad-back', () => onDeckAction('BACK'))}
              title="Back / Cancel (Esc)"
            >
              <span style={{ fontSize: '0.95rem' }}>⊘</span>
              <span className="ind-paddle-caption">{tUi('nav.back', uiLoc)}</span>
            </button>
            <button
              type="button"
              className={`ind-paddle-key ${pressedId === 'pad-sel' ? 'pressed' : ''}`}
              onClick={() => pulsePress('pad-sel', () => onDeckAction('SELECT'))}
              title="Clench / Select (Enter / C)"
            >
              <span style={{ fontSize: '0.95rem' }}>↩</span>
              <span className="ind-paddle-caption">CLENCH</span>
            </button>
            <button
              type="button"
              className={`ind-paddle-key ${pressedId === 'pad-rep' ? 'pressed' : ''}`}
              onClick={() => pulsePress('pad-rep', () => onDeckAction('REPAIR'))}
              title="Conversation Repair"
            >
              <span style={{ fontSize: '0.85rem', fontFamily: 'var(--font-mono)' }}>
                |||·
              </span>
              <span className="ind-paddle-caption">{tUi('nav.repair', uiLoc)}</span>
            </button>
          </div>

          <div className="ind-wheel-module">
            <div className="ind-wheel-ring">
              <button
                type="button"
                className="ind-wheel-dir left"
                onClick={() => pulsePress('whl-l', () => onDeckAction('LEFT'))}
                title="Simulated Left / Previous (←)"
              >
                ◀
              </button>
              <button
                type="button"
                className={`ind-wheel-center ${
                  pressedId === 'whl-c' ? 'pressed' : ''
                }`}
                onClick={() => pulsePress('whl-c', () => onDeckAction('SELECT'))}
                title="Centre Select (Enter)"
                aria-label="Wheel Select"
              />
              <button
                type="button"
                className="ind-wheel-dir right"
                onClick={() => pulsePress('whl-r', () => onDeckAction('RIGHT'))}
                title="Simulated Right / Next (→)"
              >
                ▶
              </button>
              <button
                type="button"
                className="ind-wheel-dir bottom"
                onClick={() => pulsePress('whl-rest', () => onDeckAction('REST'))}
                title="REST Re-arm (Space)"
              >
                REST
              </button>
            </div>
            <span
              className={`ind-status-led ${
                state.pausedDisconnected ? 'paused' : ''
              }`}
              title={
                state.pausedDisconnected ? 'Paused / Disconnected' : 'Simulated Ready'
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
};
