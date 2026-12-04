import React, { useRef, useState } from 'react';
import {
  exportMuscleTalkBundle,
  exportToOpenBoardFormat,
  importFromOpenBoardFormat,
  parseMuscleTalkBundle,
} from '../engine/obfAdapter';
import {
  FollowUpItem,
  MuscleTalkConfigBundle,
  PhraseItem,
  ScenarioMeta,
  UserProfile,
} from '../engine/types';

interface ConfigManagerProps {
  activeProfileId: string;
  profiles: UserProfile[];
  phrases: PhraseItem[];
  repairPhrases: FollowUpItem[];
  scenarios: ScenarioMeta[];
  onApplyBundle: (bundle: MuscleTalkConfigBundle) => void;
  onMergeObfPhrases: (imported: PhraseItem[]) => void;
  onResetDefaults: () => void;
}

export const ConfigManager: React.FC<ConfigManagerProps> = ({
  activeProfileId,
  profiles,
  phrases,
  repairPhrases,
  scenarios,
  onApplyBundle,
  onMergeObfPhrases,
  onResetDefaults,
}) => {
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [isError, setIsError] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const downloadJson = (filename: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportBundle = () => {
    const bundle = exportMuscleTalkBundle({
      activeProfileId,
      profiles,
      phrases,
      repairPhrases,
    });
    downloadJson('muscletalk-config-v0.1.0.json', bundle);
    setIsError(false);
    setStatusMsg('Exported MuscleTalk v0.1.0 configuration bundle.');
  };

  const handleExportObf = () => {
    const obf = exportToOpenBoardFormat(phrases, scenarios);
    downloadJson('muscletalk-board.obf', obf);
    setIsError(false);
    setStatusMsg('Exported Open Board Format (.obf) compatible with Cboard & AsTeRICS Grid.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as { format?: string };
      if (raw.format === 'open-board-0.1') {
        const imported = importFromOpenBoardFormat(text);
        onMergeObfPhrases(imported);
        setIsError(false);
        setStatusMsg(`Imported ${imported.length} phrases from Open Board Format (.obf).`);
      } else {
        const bundle = parseMuscleTalkBundle(text);
        onApplyBundle(bundle);
        setIsError(false);
        setStatusMsg(
          `Restored MuscleTalk bundle (${bundle.phrases.length} phrases, ${bundle.profiles.length} profiles).`
        );
      }
    } catch (err) {
      setIsError(true);
      setStatusMsg(err instanceof Error ? err.message : 'Failed to import file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="panel-card stack-col">
      <div>
        <h2 className="panel-title">Configuration Import / Export &amp; Standards</h2>
        <p className="panel-caption">
          Back up local configurations as JSON or interoperate with Cboard &amp; AsTeRICS Grid via Open Board Format (<code>.obf</code>).
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <button type="button" className="btn btn-primary" onClick={handleExportBundle}>
          Export MuscleTalk JSON (.json)
        </button>
        <button type="button" className="btn" onClick={handleExportObf}>
          Export Open Board Format (.obf)
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => fileInputRef.current?.click()}
        >
          Import .json or .obf File…
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.obf,application/json"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />
        <button type="button" className="btn btn-danger" onClick={onResetDefaults}>
          Reset Demo Defaults
        </button>
      </div>

      {statusMsg && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            borderRadius: 8,
            fontSize: '0.82rem',
            background: isError ? 'var(--danger-soft)' : 'var(--sage-soft)',
            color: isError ? 'var(--danger)' : 'var(--sage-dark)',
            border: `1px solid ${isError ? 'var(--danger)' : 'var(--sage)'}`,
          }}
        >
          {statusMsg}
        </div>
      )}

      <div
        style={{
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-base)',
          borderRadius: 10,
          padding: 12,
          fontSize: '0.8rem',
          color: 'var(--ink-secondary)',
        }}
      >
        <strong>BLE Secondary ESP32 EMG Transmitter Contract (Non-invasive):</strong>
        <div style={{ marginTop: 4, fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
          Service UUID: 4d540001-8a42-4e7b-9c10-aac000100001
          <br />
          Gesture Notify Char: 4d540002-8a42-4e7b-9c10-aac000100001
          <br />
          Payload: &quot;SEQ,GESTURE,CONFIDENCE\n&quot; (e.g. &quot;12,OPEN,0.87\n&quot;) or 4-byte binary frame
        </div>
      </div>
    </div>
  );
};
