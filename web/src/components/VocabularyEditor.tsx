import React, { useMemo, useState } from 'react';
import { getCategoryBlockKey } from '../engine/aacEngine';
import {
  IconId,
  L1Category,
  L2Subcategory,
  L3Phrase,
} from '../engine/types';
import { LineIcon } from '../illustrations/LineIcon';

interface VocabularyEditorProps {
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  phrases: L3Phrase[];
  onUpdatePhrase: (updated: L3Phrase) => void;
  onAddPhrase: (created: L3Phrase) => void;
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
  l1Categories,
  l2Subcategories,
  phrases,
  onUpdatePhrase,
  onAddPhrase,
  onDeletePhrase,
}) => {
  const [selectedL1, setSelectedL1] = useState<string>(l1Categories[0]?.id ?? 'l1-quick-talk');
  const [selectedL2, setSelectedL2] = useState<string>('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);

  const [newLabel, setNewLabel] = useState('');
  const [newSpeech, setNewSpeech] = useState('');
  const [newIcon, setNewIcon] = useState<IconId>('speech');
  const [newFollowUp, setNewFollowUp] = useState('');

  const matchingL2s = useMemo(
    () => l2Subcategories.filter((s) => s.l1Id === selectedL1),
    [l2Subcategories, selectedL1]
  );

  const filteredPhrases = useMemo(() => {
    if (selectedL1 === 'favourites') {
      return phrases.filter((p) => p.favourite);
    }
    return phrases.filter(
      (p) =>
        p.l1Id === selectedL1 &&
        (selectedL2 === 'ALL' || p.l2Id === selectedL2)
    );
  }, [phrases, selectedL1, selectedL2]);

  const handleL1Change = (nextL1: string) => {
    setSelectedL1(nextL1);
    setSelectedL2('ALL');
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim() || !newSpeech.trim()) return;
    const targetL1 = selectedL1 === 'favourites' ? 'l1-quick-talk' : selectedL1;
    const targetL2 =
      selectedL2 !== 'ALL'
        ? selectedL2
        : l2Subcategories.find((s) => s.l1Id === targetL1)?.id ?? 'l2-qt-responses';

    const id = `custom-l3-${Date.now()}`;
    onAddPhrase({
      id,
      l1Id: targetL1,
      l2Id: targetL2,
      label: newLabel.trim().slice(0, 18),
      speech: newSpeech.trim(),
      icon: newIcon,
      favourite: selectedL1 === 'favourites',
      personalised: true,
      l4Extendable: true,
      followUps: newFollowUp.trim()
        ? [
            {
              id: `${id}-fu1`,
              label: newFollowUp.trim().slice(0, 18),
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
          <h2 className="panel-title">Hierarchical Vocabulary (L1 → L2 → L3)</h2>
          <p className="panel-caption">
            8 adult L1 categories, {l2Subcategories.length} L2 subcategories, and{' '}
            {phrases.length} L3 expressions with personalised items &amp; L4 flags.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="select-input"
            value={selectedL1}
            onChange={(e) => handleL1Change(e.target.value)}
            aria-label="Filter L1 general category"
          >
            {l1Categories.map((c) => (
              <option key={c.id} value={c.id}>
                L1: {c.label}
              </option>
            ))}
            <option value="favourites">★ Starred Favourites</option>
          </select>

          {selectedL1 !== 'favourites' && (
            <select
              className="select-input"
              value={selectedL2}
              onChange={(e) => setSelectedL2(e.target.value)}
              aria-label="Filter L2 subcategory"
            >
              <option value="ALL">All L2 Subcategories ({matchingL2s.length})</option>
              {matchingL2s.map((s) => (
                <option key={s.id} value={s.id}>
                  L2: {s.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Semantic Colour-Block L1 Category Selector */}
      <div className="vocab-cat-strip" role="group" aria-label="Semantic L1 categories">
        {l1Categories.map((c) => (
          <button
            key={c.id}
            type="button"
            data-block={getCategoryBlockKey(c.id, c.accent)}
            aria-pressed={selectedL1 === c.id}
            className={`vocab-cat-pill ${selectedL1 === c.id ? 'active' : ''}`}
            onClick={() => handleL1Change(c.id)}
          >
            <LineIcon icon={c.icon} size={17} strokeWidth={1.95} />
            <span>{c.shortLabel}</span>
          </button>
        ))}
        <button
          type="button"
          data-block="ochre-brass"
          aria-pressed={selectedL1 === 'favourites'}
          className={`vocab-cat-pill ${selectedL1 === 'favourites' ? 'active' : ''}`}
          onClick={() => handleL1Change('favourites')}
        >
          <LineIcon icon="star" size={17} strokeWidth={1.95} />
          <span>Favourites</span>
        </button>
      </div>

      {/* Add Personalised L3 Expression */}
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
          Add Personalised L3 Expression
        </div>
        <div className="form-grid">
          <label className="field-label">
            CoreS3 Card Label (≤18 chars)
            <input
              className="text-input"
              value={newLabel}
              maxLength={18}
              placeholder="e.g. Herbal tea"
              onChange={(e) => setNewLabel(e.target.value)}
            />
          </label>
          <label className="field-label">
            Spoken Adult Expression
            <input
              className="text-input"
              value={newSpeech}
              placeholder="e.g. Could I have warm chamomile tea?"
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
              placeholder="e.g. Leave the teabag in briefly"
              onChange={(e) => setNewFollowUp(e.target.value)}
            />
          </label>
        </div>
        <div style={{ marginTop: 10 }}>
          <button type="submit" className="btn btn-primary">
            + Add Personalised L3 Phrase
          </button>
        </div>
      </form>

      {/* L3 Phrase List */}
      <div className="phrase-table">
        {filteredPhrases.map((ph) => {
          const isEditing = editingId === ph.id;
          const l2Meta = l2Subcategories.find((s) => s.id === ph.l2Id);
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
                <span
                  className="vocab-cat-swatch"
                  data-block={getCategoryBlockKey(ph.l1Id)}
                >
                  <LineIcon icon={ph.icon} size={20} strokeWidth={1.95} />
                </span>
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontWeight: 640, fontSize: '0.88rem' }}>
                        {ph.label}
                      </span>
                      <span className="version-pill" style={{ fontSize: '0.66rem' }}>
                        {l2Meta?.shortLabel ?? ph.l2Id}
                      </span>
                      {ph.personalised && (
                        <span
                          className="version-pill"
                          style={{
                            fontSize: '0.66rem',
                            background: 'var(--sage-soft)',
                            color: 'var(--sage-dark)',
                          }}
                        >
                          Personalised
                        </span>
                      )}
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
                {ph.personalised && (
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
