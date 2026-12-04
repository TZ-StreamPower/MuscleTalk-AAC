import React, { useState } from 'react';
import { IconId, PhraseItem, ScenarioMeta } from '../engine/types';
import { LineIcon } from '../illustrations/LineIcon';

interface VocabularyEditorProps {
  scenarios: ScenarioMeta[];
  phrases: PhraseItem[];
  onUpdatePhrase: (updated: PhraseItem) => void;
  onAddPhrase: (created: PhraseItem) => void;
  onDeletePhrase: (id: string) => void;
}

const ICON_OPTIONS: IconId[] = [
  'speech', 'cup', 'medical', 'wave', 'compass',
  'clock', 'question', 'ear', 'check', 'stop',
  'rest', 'hand', 'chair', 'sensor', 'heart',
  'note', 'plate', 'door', 'sun', 'glasses',
  'pill', 'alert', 'bell', 'music',
];

export const VocabularyEditor: React.FC<VocabularyEditorProps> = ({
  scenarios,
  phrases,
  onUpdatePhrase,
  onAddPhrase,
  onDeletePhrase,
}) => {
  const [selectedScenario, setSelectedScenario] = useState<string>('quick-talk');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [newSpeech, setNewSpeech] = useState('');
  const [newIcon, setNewIcon] = useState<IconId>('speech');
  const [newFollowUp, setNewFollowUp] = useState('');

  const filtered =
    selectedScenario === 'favourites'
      ? phrases.filter((p) => p.favourite)
      : phrases.filter((p) => p.scenarioId === selectedScenario);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim() || !newSpeech.trim()) return;
    const targetScenario =
      selectedScenario === 'favourites' ? 'quick-talk' : selectedScenario;
    const id = `custom-${Date.now()}`;
    onAddPhrase({
      id,
      scenarioId: targetScenario,
      label: newLabel.trim().slice(0, 18),
      speech: newSpeech.trim(),
      icon: newIcon,
      favourite: selectedScenario === 'favourites',
      followUps: newFollowUp.trim()
        ? [
            {
              id: `${id}-fu1`,
              label: newFollowUp.trim().slice(0, 16),
              speech: newFollowUp.trim(),
              icon: 'speech',
            },
          ]
        : [],
    });
    setNewLabel('');
    setNewSpeech('');
    setNewFollowUp('');
  };

  return (
    <div className="panel-card stack-col">
      <div className="panel-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="panel-title">Adult Vocabulary &amp; Favourites</h2>
          <p className="panel-caption">
            Customise CoreS3 card labels, spoken sentences, stars, and contextual follow-ups.
          </p>
        </div>
        <select
          className="select-input"
          value={selectedScenario}
          onChange={(e) => setSelectedScenario(e.target.value)}
          aria-label="Filter scenario"
        >
          {scenarios.map((sc) => (
            <option key={sc.id} value={sc.id}>
              {sc.label}
            </option>
          ))}
          <option value="favourites">★ Starred Favourites</option>
        </select>
      </div>

      {/* Add New Phrase Form */}
      <form
        onSubmit={handleCreate}
        style={{
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-base)',
          borderRadius: 10,
          padding: 12,
        }}
      >
        <div style={{ fontSize: '0.8rem', fontWeight: 620, marginBottom: 8 }}>
          Add Phrase to{' '}
          {scenarios.find((s) => s.id === selectedScenario)?.label ?? 'Quick Talk'}
        </div>
        <div className="form-grid">
          <label className="field-label">
            CoreS3 Card Label (≤18 chars)
            <input
              className="text-input"
              value={newLabel}
              maxLength={18}
              placeholder="e.g. Tea, please"
              onChange={(e) => setNewLabel(e.target.value)}
            />
          </label>
          <label className="field-label">
            Spoken Adult Utterance
            <input
              className="text-input"
              value={newSpeech}
              placeholder="e.g. Could we make a cup of tea?"
              onChange={(e) => setNewSpeech(e.target.value)}
            />
          </label>
          <label className="field-label">
            Line Illustration
            <select
              className="select-input"
              value={newIcon}
              onChange={(e) => setNewIcon(e.target.value as IconId)}
            >
              {ICON_OPTIONS.map((ic) => (
                <option key={ic} value={ic}>
                  {ic}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Optional Contextual Follow-up
            <input
              className="text-input"
              value={newFollowUp}
              placeholder="e.g. No sugar, thank you"
              onChange={(e) => setNewFollowUp(e.target.value)}
            />
          </label>
        </div>
        <div style={{ marginTop: 10 }}>
          <button type="submit" className="btn btn-primary">
            + Add Phrase to Board
          </button>
        </div>
      </form>

      {/* Phrase Rows */}
      <div className="phrase-table">
        {filtered.map((ph) => {
          const isEditing = editingId === ph.id;
          return (
            <div key={ph.id} className="phrase-row">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flex: 1 }}>
                <button
                  type="button"
                  className="btn"
                  style={{
                    padding: '4px 7px',
                    color: ph.favourite ? 'var(--terracotta)' : 'var(--ink-muted)',
                  }}
                  onClick={() => onUpdatePhrase({ ...ph, favourite: !ph.favourite })}
                  title="Toggle Favourite"
                >
                  {ph.favourite ? '★' : '☆'}
                </button>
                <div style={{ paddingTop: 3 }}>
                  <LineIcon icon={ph.icon} size={20} />
                </div>
                {isEditing ? (
                  <div className="stack-col" style={{ flex: 1, gap: 6 }}>
                    <input
                      className="text-input"
                      value={ph.label}
                      maxLength={18}
                      onChange={(e) =>
                        onUpdatePhrase({ ...ph, label: e.target.value })
                      }
                    />
                    <input
                      className="text-input"
                      value={ph.speech}
                      onChange={(e) =>
                        onUpdatePhrase({ ...ph, speech: e.target.value })
                      }
                    />
                  </div>
                ) : (
                  <div>
                    <div style={{ fontWeight: 640, fontSize: '0.88rem' }}>
                      {ph.label}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                      “{ph.speech}”
                    </div>
                    {ph.followUps.length > 0 && (
                      <div
                        style={{
                          fontSize: '0.73rem',
                          color: 'var(--ink-muted)',
                          marginTop: 3,
                        }}
                      >
                        Follow-ups: {ph.followUps.map((f) => f.label).join(' · ')}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEditingId(isEditing ? null : ph.id)}
                >
                  {isEditing ? 'Done' : 'Edit'}
                </button>
                {ph.id.startsWith('custom-') && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => onDeletePhrase(ph.id)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
