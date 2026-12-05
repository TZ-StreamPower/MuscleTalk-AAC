import {
  FollowUpItem,
  IconId,
  L1Category,
  L2Subcategory,
  L3Phrase,
  LanguagePreferences,
  MuscleTalkConfigBundle,
  ThemeMode,
  UserProfile,
} from './types';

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
    ext_muscletalk_l1?: string;
    ext_muscletalk_l2?: string;
    ext_muscletalk_icon?: IconId;
    ext_muscletalk_favourite?: boolean;
    ext_muscletalk_personalised?: boolean;
    ext_muscletalk_l4?: boolean;
    ext_muscletalk_followups?: FollowUpItem[];
  }>;
  grid: {
    rows: number;
    columns: number;
    order: Array<Array<string | null>>;
  };
}

export function exportMuscleTalkBundle(params: {
  themeMode?: ThemeMode;
  languages?: LanguagePreferences;
  aiSettings?: MuscleTalkConfigBundle['aiSettings'];
  activeProfileId: string;
  profiles: UserProfile[];
  l1Categories: L1Category[];
  l2Subcategories: L2Subcategory[];
  l3Phrases: L3Phrase[];
  repairPhrases: FollowUpItem[];
}): MuscleTalkConfigBundle {
  return {
    version: '0.3.0',
    exportedAt: new Date().toISOString(),
    themeMode: params.themeMode,
    languages: params.languages,
    aiSettings: params.aiSettings,
    activeProfileId: params.activeProfileId,
    profiles: params.profiles,
    l1Categories: params.l1Categories,
    l2Subcategories: params.l2Subcategories,
    l3Phrases: params.l3Phrases,
    repairPhrases: params.repairPhrases,
  };
}

export function parseMuscleTalkBundle(
  jsonText: string,
  defaults?: {
    l1Categories: L1Category[];
    l2Subcategories: L2Subcategory[];
  }
): MuscleTalkConfigBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON syntax in configuration file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Configuration root must be a JSON object.');
  }

  const obj = parsed as Partial<MuscleTalkConfigBundle> & { version?: string };
  if (
    obj.version !== '0.5.0' &&
    obj.version !== '0.3.0' &&
    obj.version !== '0.2.0'
  ) {
    throw new Error(`Unsupported MuscleTalk bundle version: ${String(obj.version)}`);
  }

  if (!Array.isArray(obj.profiles) || obj.profiles.length === 0) {
    throw new Error('Configuration bundle must contain at least one user profile.');
  }
  if (!Array.isArray(obj.l3Phrases) || obj.l3Phrases.length === 0) {
    throw new Error('Configuration bundle must contain at least one L3 expression.');
  }

  const l1Categories =
    Array.isArray(obj.l1Categories) && obj.l1Categories.length > 0
      ? obj.l1Categories
      : defaults?.l1Categories ?? [];
  const l2Subcategories =
    Array.isArray(obj.l2Subcategories) && obj.l2Subcategories.length > 0
      ? obj.l2Subcategories
      : defaults?.l2Subcategories ?? [];

  if (l1Categories.length === 0 || l2Subcategories.length === 0) {
    throw new Error('Configuration bundle requires L1 categories and L2 subcategories.');
  }

  for (const ph of obj.l3Phrases) {
    if (!ph.id || !ph.label || !ph.speech || !ph.l1Id || !ph.l2Id) {
      throw new Error('Every L3 expression requires id, l1Id, l2Id, label, and speech.');
    }
  }

  for (const pr of obj.profiles) {
    if (
      !pr.id ||
      !pr.name ||
      !pr.controlMode ||
      typeof pr.minConfidence !== 'number' ||
      typeof pr.scanIntervalMs !== 'number'
    ) {
      throw new Error(
        'Every profile requires id, name, controlMode, minConfidence, and scanIntervalMs.'
      );
    }
  }

  const activeProfileId = obj.profiles.some((p) => p.id === obj.activeProfileId)
    ? (obj.activeProfileId as string)
    : obj.profiles[0].id;

  return {
    version: '0.3.0',
    exportedAt: obj.exportedAt ?? new Date().toISOString(),
    themeMode: obj.themeMode,
    languages: obj.languages,
    activeProfileId,
    profiles: obj.profiles,
    l1Categories,
    l2Subcategories,
    l3Phrases: obj.l3Phrases.map((p) => ({
      ...p,
      favourite: Boolean(p.favourite),
      l4Extendable: p.l4Extendable ?? true,
      followUps: Array.isArray(p.followUps) ? p.followUps : [],
    })),
    repairPhrases: Array.isArray(obj.repairPhrases) ? obj.repairPhrases : [],
  };
}

export function exportToOpenBoardFormat(
  phrases: L3Phrase[],
  l1Categories: L1Category[],
  l1Filter?: string,
  locale = 'en-GB'
): OpenBoardFormatFile {
  const selected = l1Filter
    ? phrases.filter((p) => p.l1Id === l1Filter)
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

  const boardName = l1Filter
    ? l1Categories.find((c) => c.id === l1Filter)?.label ?? l1Filter
    : 'MuscleTalk-AAC v0.3.0 Vocabulary';

  return {
    format: 'open-board-0.1',
    id: l1Filter ? `muscletalk-${l1Filter}` : 'muscletalk-root-0.3.0',
    locale,
    name: boardName,
    description_html:
      '<p>Exported from MuscleTalk-AAC v0.3.0 (compatible with Open Board Format 0.1).</p>',
    buttons: selected.map((p) => ({
      id: p.id,
      label: p.label,
      vocalization: p.speech,
      background_color: '#FFFFFF',
      border_color: '#E3E6EC',
      ext_muscletalk_l1: p.l1Id,
      ext_muscletalk_l2: p.l2Id,
      ext_muscletalk_icon: p.icon,
      ext_muscletalk_favourite: p.favourite,
      ext_muscletalk_personalised: p.personalised,
      ext_muscletalk_l4: p.l4Extendable,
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
  fallbackL1Id = 'l1-quick-talk',
  fallbackL2Id = 'l2-qt-responses'
): L3Phrase[] {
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
      l1Id: b.ext_muscletalk_l1 ?? fallbackL1Id,
      l2Id: b.ext_muscletalk_l2 ?? fallbackL2Id,
      label: String(b.label).slice(0, 20),
      speech: String(b.vocalization || b.label),
      icon: b.ext_muscletalk_icon ?? 'speech',
      favourite: Boolean(b.ext_muscletalk_favourite),
      personalised: b.ext_muscletalk_personalised ?? true,
      l4Extendable: b.ext_muscletalk_l4 ?? true,
      followUps: Array.isArray(b.ext_muscletalk_followups)
        ? b.ext_muscletalk_followups
        : [],
    }));
}
