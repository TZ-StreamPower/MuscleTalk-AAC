import React, { useRef, useState } from 'react';
import {
  exportMuscleTalkBundle,
  exportToOpenBoardFormat,
  importFromOpenBoardFormat,
  parseMuscleTalkBundle,
} from '../engine/obfAdapter';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  LanguagePreferences,
  MuscleTalkConfigBundle,
  ThemeMode,
  UserProfile,
} from '../engine/types';

interface ConfigManagerProps {
  themeMode?: ThemeMode;
  languages?: LanguagePreferences;
  activeProfileId: string;
  profiles: UserProfile[];
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
  onApplyBundle: (bundle: MuscleTalkConfigBundle) => void;
  onMergeObfPhrases: (imported: L3Phrase[]) => void;
  onResetDefaults: () => void;
}

export const ConfigManager: React.FC<ConfigManagerProps> = ({
  themeMode,
  languages,
  activeProfileId,
  profiles,
  l1Categories,
  l2Subcategories,
  phrases,
  repairPhrases,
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
      themeMode,
      languages,
      activeProfileId,
      profiles,
      l1Categories,
      l2Subcategories,
      l3Phrases: phrases,
      repairPhrases,
    });
    downloadJson('muscletalk-config-v0.3.0.json', bundle);
    setIsError(false);
    setStatusMsg('Exported MuscleTalk v0.3.0 configuration bundle.');
  };

  const handleExportObf = () => {
    const obf = exportToOpenBoardFormat(phrases, l1Categories);
    downloadJson('muscletalk-hierarchy.obf', obf);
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
        setStatusMsg(`Imported ${imported.length} L3 phrases from Open Board Format (.obf).`);
      } else {
        const bundle = parseMuscleTalkBundle(text, {
          l1Categories,
          l2Subcategories,
        });
        onApplyBundle(bundle);
        setIsError(false);
        setStatusMsg(
          `Restored ${bundle.version} bundle (${bundle.l3Phrases.length} L3 phrases, ${bundle.profiles.length} profiles).`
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
        <h2 className="panel-title">Configuration Import / Export &amp; Contracts</h2>
        <p className="panel-caption">
          Export personalised L1–L3 hierarchies and profiles as JSON or Open Board Format (<code>.obf</code>).
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <button type="button" className="btn btn-primary" onClick={handleExportBundle}>
          Export MuscleTalk v0.3.0 (.json)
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
          Reset v0.3.0 Demo Defaults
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
        <strong>BLE Contract (v0.2.0 — Backward-Compatible with v0.1.0):</strong>
        <div style={{ marginTop: 4, fontFamily: 'var(--font-mono)', fontSize: '0.74rem' }}>
          Service UUID: 4d540001-8a42-4e7b-9c10-aac000100001
          <br />
          Gesture Char: 4d540002-8a42-4e7b-9c10-aac000100001
          <br />
          Validated BLE Signals: REST (0), OPEN (1), CLENCH / CLOSE (2), SWITCH (3) — explicit [0..1] confidence required.
          <br />
          Experimental Sim-Only: LEFT (4), RIGHT (5) wrist-deviation (blocked on live BLE).
          <br />
          L4 Boundary: LlmExpansionAdapter reserved interface (OfflineStubLlmAdapter active; zero external API calls).
        </div>
      </div>
    </div>
  );
};
