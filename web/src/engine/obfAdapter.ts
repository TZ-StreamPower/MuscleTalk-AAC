import {
  FollowUpItem,
  IconId,
  MuscleTalkConfigBundle,
  PhraseItem,
  ScenarioMeta,
  UserProfile,
} from './types';

/**
 * Open Board Format (OBF v0.1) representation aligned with Cboard & AsTeRICS Grid.
 * Reference: https://www.openboardformat.org/docs
 */
export interface OpenBoardFormatFile {
  format: 'open-board-0.1';
  id: string;
  locale: string;
  name: string;
  description_html?: string;
  buttons: Array<{
    id: string;
    label: string;
    vocalization?: string;
    background_color?: string;
    border_color?: string;
    ext_muscletalk_scenario?: string;
    ext_muscletalk_icon?: IconId;
    ext_muscletalk_favourite?: boolean;
    ext_muscletalk_followups?: FollowUpItem[];
  }>;
  grid: {
    rows: number;
    columns: number;
    order: Array<Array<string | null>>;
  };
}

export function exportMuscleTalkBundle(params: {
  activeProfileId: string;
  profiles: UserProfile[];
  phrases: PhraseItem[];
  repairPhrases: FollowUpItem[];
}): MuscleTalkConfigBundle {
  return {
    version: '0.1.0',
    exportedAt: new Date().toISOString(),
    activeProfileId: params.activeProfileId,
    profiles: params.profiles,
    phrases: params.phrases,
    repairPhrases: params.repairPhrases,
  };
}

export function parseMuscleTalkBundle(jsonText: string): MuscleTalkConfigBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON syntax in configuration file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Configuration root must be a JSON object.');
  }

  const obj = parsed as Partial<MuscleTalkConfigBundle>;
  if (obj.version !== '0.1.0') {
    throw new Error(`Unsupported MuscleTalk bundle version: ${String(obj.version)}`);
  }
  if (!Array.isArray(obj.profiles) || obj.profiles.length === 0) {
    throw new Error('Configuration bundle must contain at least one user profile.');
  }
  if (!Array.isArray(obj.phrases) || obj.phrases.length === 0) {
    throw new Error('Configuration bundle must contain at least one vocabulary phrase.');
  }

  for (const ph of obj.phrases) {
    if (!ph.id || !ph.label || !ph.speech || !ph.scenarioId) {
      throw new Error('Every vocabulary phrase requires id, scenarioId, label, and speech.');
    }
  }

  for (const pr of obj.profiles) {
    if (
      !pr.id ||
      !pr.name ||
      typeof pr.minConfidence !== 'number' ||
      typeof pr.scanIntervalMs !== 'number'
    ) {
      throw new Error('Every profile requires id, name, minConfidence, and scanIntervalMs.');
    }
  }

  const activeProfileId =
    obj.profiles.some((p) => p.id === obj.activeProfileId)
      ? (obj.activeProfileId as string)
      : obj.profiles[0].id;

  return {
    version: '0.1.0',
    exportedAt: obj.exportedAt ?? new Date().toISOString(),
    activeProfileId,
    profiles: obj.profiles,
    phrases: obj.phrases.map((p) => ({
      ...p,
      favourite: Boolean(p.favourite),
      followUps: Array.isArray(p.followUps) ? p.followUps : [],
    })),
    repairPhrases: Array.isArray(obj.repairPhrases) ? obj.repairPhrases : [],
  };
}

export function exportToOpenBoardFormat(
  phrases: PhraseItem[],
  scenarios: ScenarioMeta[],
  scenarioFilter?: string
): OpenBoardFormatFile {
  const selected = scenarioFilter
    ? phrases.filter((p) => p.scenarioId === scenarioFilter)
    : phrases;

  const cols = 3;
  const rows = Math.max(1, Math.ceil(selected.length / cols));
  const order: Array<Array<string | null>> = [];

  for (let r = 0; r < rows; r++) {
    const rowIds: Array<string | null> = [];
    for (let c = 0; c < cols; c++) {
      const item = selected[r * cols + c];
      rowIds.push(item ? item.id : null);
    }
    order.push(rowIds);
  }

  const scName = scenarioFilter
    ? scenarios.find((s) => s.id === scenarioFilter)?.label ?? scenarioFilter
    : 'MuscleTalk-AAC Full Adult Vocabulary';

  return {
    format: 'open-board-0.1',
    id: scenarioFilter ? `muscletalk-${scenarioFilter}` : 'muscletalk-root-0.1.0',
    locale: 'en-GB',
    name: scName,
    description_html:
      '<p>Exported from MuscleTalk-AAC v0.1.0 (compatible with Cboard &amp; AsTeRICS Grid OBF 0.1).</p>',
    buttons: selected.map((p) => ({
      id: p.id,
      label: p.label,
      vocalization: p.speech,
      background_color: '#F3F1EA',
      border_color: '#DFDBD2',
      ext_muscletalk_scenario: p.scenarioId,
      ext_muscletalk_icon: p.icon,
      ext_muscletalk_favourite: p.favourite,
      ext_muscletalk_followups: p.followUps,
    })),
    grid: {
      rows,
      columns: cols,
      order,
    },
  };
}

export function importFromOpenBoardFormat(
  jsonText: string,
  fallbackScenarioId = 'quick-talk'
): PhraseItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON in .obf file.');
  }

  const obf = parsed as Partial<OpenBoardFormatFile>;
  if (obf.format !== 'open-board-0.1' || !Array.isArray(obf.buttons)) {
    throw new Error('Expected Open Board Format "open-board-0.1" with a buttons array.');
  }

  return obf.buttons
    .filter((b) => Boolean(b && b.id && b.label))
    .map((b) => ({
      id: String(b.id),
      scenarioId: b.ext_muscletalk_scenario ?? fallbackScenarioId,
      label: String(b.label).slice(0, 22),
      speech: String(b.vocalization || b.label),
      icon: b.ext_muscletalk_icon ?? 'speech',
      favourite: Boolean(b.ext_muscletalk_favourite),
      followUps: Array.isArray(b.ext_muscletalk_followups)
        ? b.ext_muscletalk_followups
        : [],
    }));
}
