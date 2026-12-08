export interface StarredRepo {
  // GitHub fields
  id: number;
  fullName: string;
  name: string;
  owner: string;
  description: string | null;
  htmlUrl: string;
  language: string | null;
  stargazersCount: number;
  githubTopics: string[];
  updatedAt: string;
  starredOrderIndex: number;
  // User & AI fields (must NEVER be overwritten by GitHub re-syncs)
  aiSummary: string | null;
  aiTags: string[];
  customTags: string[];
  collectionId: string | null;
  personalNote: string;
  isAiAnalyzed: boolean;
  isUnstarredOnGitHub: boolean;
  metaUpdatedAtMillis: number;
}

export type StarredRepoInput = Pick<
  StarredRepo,
  'id' | 'fullName' | 'name' | 'owner' | 'htmlUrl'
> &
  Partial<StarredRepo>;

export function createStarredRepo(input: StarredRepoInput): StarredRepo {
  return {
    id: input.id,
    fullName: input.fullName,
    name: input.name,
    owner: input.owner,
    description: input.description ?? null,
    htmlUrl: input.htmlUrl,
    language: input.language ?? null,
    stargazersCount: input.stargazersCount ?? 0,
    githubTopics: input.githubTopics ? [...input.githubTopics] : [],
    updatedAt: input.updatedAt ?? '',
    starredOrderIndex: input.starredOrderIndex ?? 0,
    aiSummary: input.aiSummary ?? null,
    aiTags: input.aiTags ? [...input.aiTags] : [],
    customTags: input.customTags ? [...input.customTags] : [],
    collectionId: input.collectionId ?? null,
    personalNote: input.personalNote ?? '',
    isAiAnalyzed: input.isAiAnalyzed ?? false,
    isUnstarredOnGitHub: input.isUnstarredOnGitHub ?? false,
    metaUpdatedAtMillis: input.metaUpdatedAtMillis ?? 0,
  };
}

/**
 * Merges fresh GitHub metadata into an existing record while strictly preserving
 * all user-authored and AI-generated annotations.
 */
export function mergeGitHubUpdate(
  existing: StarredRepo,
  incoming: StarredRepo,
): StarredRepo {
  return {
    ...existing,
    fullName: incoming.fullName,
    name: incoming.name,
    owner: incoming.owner,
    description: incoming.description,
    htmlUrl: incoming.htmlUrl,
    language: incoming.language,
    stargazersCount: incoming.stargazersCount,
    githubTopics: [...incoming.githubTopics],
    updatedAt: incoming.updatedAt,
    starredOrderIndex: incoming.starredOrderIndex,
    isUnstarredOnGitHub: false,
  };
}

export function hasOrganizationData(repo: StarredRepo): boolean {
  return (
    (repo.aiSummary !== null && repo.aiSummary.trim().length > 0) ||
    repo.aiTags.length > 0 ||
    repo.customTags.length > 0 ||
    (repo.collectionId !== null && repo.collectionId.trim().length > 0) ||
    repo.personalNote.trim().length > 0 ||
    repo.isAiAnalyzed
  );
}

export function getAllTags(repo: StarredRepo): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of [...repo.customTags, ...repo.aiTags]) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

export function getDisplaySummary(repo: StarredRepo): string {
  if (repo.aiSummary && repo.aiSummary.trim().length > 0) {
    return repo.aiSummary;
  }
  if (repo.description && repo.description.trim().length > 0) {
    return repo.description;
  }
  return 'No description provided.';
}

export interface CollectionFolder {
  id: string;
  name: string;
  iconName: string;
  updatedAtMillis: number;
}

export function createCollectionFolder(
  input: Pick<CollectionFolder, 'id' | 'name'> & Partial<CollectionFolder>,
): CollectionFolder {
  return {
    id: input.id,
    name: input.name,
    iconName: input.iconName ?? 'folder',
    updatedAtMillis: input.updatedAtMillis ?? 0,
  };
}

export interface CloudRepoMetaSnapshot {
  repoId: number;
  collectionId: string | null;
  aiSummary: string | null;
  aiTags: string[];
  customTags: string[];
  personalNote: string;
  aiAnalyzed: boolean;
  updatedAtMillis: number;
}

export type AiProviderType = 'GEMINI' | 'OPENAI_COMPATIBLE';

export interface AiProviderMetadata {
  type: AiProviderType;
  displayName: string;
  defaultModelId: string;
  defaultEndpointUrl: string;
}

export const AI_PROVIDERS: Record<AiProviderType, AiProviderMetadata> = {
  GEMINI: {
    type: 'GEMINI',
    displayName: 'Google Gemini',
    defaultModelId: 'gemini-3.5-flash-lite',
    defaultEndpointUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  OPENAI_COMPATIBLE: {
    type: 'OPENAI_COMPATIBLE',
    displayName: 'OpenAI-Compatible',
    defaultModelId: 'gpt-4o-mini',
    defaultEndpointUrl: 'https://api.openai.com/v1/chat/completions',
  },
};

export const AI_PROVIDER_LIST: readonly AiProviderMetadata[] = [
  AI_PROVIDERS.GEMINI,
  AI_PROVIDERS.OPENAI_COMPATIBLE,
];

export interface GeminiModelPreset {
  modelId: string;
  badge: string;
}

export const geminiModelPresets: readonly GeminiModelPreset[] = [
  { modelId: 'gemini-3.5-flash-lite', badge: 'Fast/Cheap' },
  { modelId: 'gemini-3.8-flash', badge: 'Smarter' },
  { modelId: 'gemini-flash-latest', badge: 'Latest' },
];

export type ThemeMode = 'system' | 'light' | 'dark';

export interface VaultPreferences {
  githubPat: string;
  aiProvider: AiProviderType;
  aiApiKey: string;
  aiModelId: string;
  customBaseUrl: string;
  keepUnstarredWithNotes: boolean;
  autoSyncEnabled: boolean;
  lastSyncTimestamp: number;
  prefsUpdatedAtMillis: number;
  cloudAutoRestoreDismissed: boolean;
  themeMode?: ThemeMode;
}

export function createDefaultPreferences(
  overrides: Partial<VaultPreferences> = {},
): VaultPreferences {
  return {
    githubPat: overrides.githubPat ?? '',
    aiProvider: overrides.aiProvider ?? 'GEMINI',
    aiApiKey: overrides.aiApiKey ?? '',
    aiModelId: overrides.aiModelId ?? AI_PROVIDERS.GEMINI.defaultModelId,
    customBaseUrl:
      overrides.customBaseUrl ?? AI_PROVIDERS.OPENAI_COMPATIBLE.defaultEndpointUrl,
    keepUnstarredWithNotes: overrides.keepUnstarredWithNotes ?? false,
    autoSyncEnabled: overrides.autoSyncEnabled ?? true,
    lastSyncTimestamp: overrides.lastSyncTimestamp ?? 0,
    prefsUpdatedAtMillis: overrides.prefsUpdatedAtMillis ?? 0,
    cloudAutoRestoreDismissed: overrides.cloudAutoRestoreDismissed ?? false,
    themeMode: overrides.themeMode ?? 'system',
  };
}

export interface VaultLibrarySnapshot {
  schemaVersion: number;
  repos: StarredRepo[];
  collections: CollectionFolder[];
  hasRealSyncOccurred: boolean;
  isPreviewDismissed: boolean;
  lastSyncedAt: string | null;
  deletedCollectionIds: Record<string, number>;
  pendingCloudRepoMeta: Record<string, CloudRepoMetaSnapshot>;
}

export function createEmptySnapshot(
  overrides: Partial<VaultLibrarySnapshot> = {},
): VaultLibrarySnapshot {
  return {
    schemaVersion: overrides.schemaVersion ?? 1,
    repos: overrides.repos ? [...overrides.repos] : [],
    collections: overrides.collections ? [...overrides.collections] : [],
    hasRealSyncOccurred: overrides.hasRealSyncOccurred ?? false,
    isPreviewDismissed: overrides.isPreviewDismissed ?? false,
    lastSyncedAt: overrides.lastSyncedAt ?? null,
    deletedCollectionIds: overrides.deletedCollectionIds
      ? { ...overrides.deletedCollectionIds }
      : {},
    pendingCloudRepoMeta: overrides.pendingCloudRepoMeta
      ? { ...overrides.pendingCloudRepoMeta }
      : {},
  };
}

export interface AiSearchResultItem {
  repo: StarredRepo;
  reason: string;
}

export type SortOrder = 'RECENTLY_STARRED' | 'MOST_STARS' | 'ALPHABETICAL';

export interface SortOrderMeta {
  value: SortOrder;
  label: string;
  shortLabel: string;
}

export const SORT_ORDER_META: Record<SortOrder, SortOrderMeta> = {
  RECENTLY_STARRED: {
    value: 'RECENTLY_STARRED',
    label: 'Recently Starred',
    shortLabel: 'Recent',
  },
  MOST_STARS: {
    value: 'MOST_STARS',
    label: 'Most Stars',
    shortLabel: 'Stars',
  },
  ALPHABETICAL: {
    value: 'ALPHABETICAL',
    label: 'A–Z',
    shortLabel: 'A–Z',
  },
};

export const SORT_ORDER_LIST: readonly SortOrderMeta[] = [
  SORT_ORDER_META.RECENTLY_STARRED,
  SORT_ORDER_META.MOST_STARS,
  SORT_ORDER_META.ALPHABETICAL,
];

export type SearchMode = 'LOCAL' | 'AI';

export const SEARCH_MODE_META: Record<SearchMode, { value: SearchMode; label: string }> = {
  LOCAL: { value: 'LOCAL', label: 'Local' },
  AI: { value: 'AI', label: 'AI' },
};

export type StarsFilter =
  | { type: 'all' }
  | { type: 'untagged' }
  | { type: 'collection'; id: string }
  | { type: 'tag'; tag: string };

export const StarsFilters = {
  all: (): StarsFilter => ({ type: 'all' }),
  untagged: (): StarsFilter => ({ type: 'untagged' }),
  collection: (id: string): StarsFilter => ({ type: 'collection', id }),
  tag: (tag: string): StarsFilter => ({ type: 'tag', tag }),
};

export function isSameStarsFilter(a: StarsFilter, b: StarsFilter): boolean {
  if (a.type !== b.type) return false;
  if (a.type === 'collection' && b.type === 'collection') {
    return a.id === b.id;
  }
  if (a.type === 'tag' && b.type === 'tag') {
    return a.tag.toLowerCase() === b.tag.toLowerCase();
  }
  return true;
}

// --- Defensive JSON deserialization (100% compatible with Kotlin kotlinx.serialization) ---

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function parseStarredRepo(raw: unknown): StarredRepo {
  if (!isRecord(raw)) {
    throw new Error('Expected JSON object for StarredRepo');
  }
  if (typeof raw.id !== 'number' || !Number.isFinite(raw.id)) {
    throw new Error('StarredRepo missing numeric id');
  }
  const fullName = asString(raw.fullName);
  const name = asString(raw.name);
  const owner = asString(raw.owner);
  const htmlUrl = asString(raw.htmlUrl);
  if (!fullName || !name || !htmlUrl) {
    throw new Error('StarredRepo missing required fields (fullName, name, htmlUrl)');
  }

  return {
    id: raw.id,
    fullName,
    name,
    owner,
    description: asNullableString(raw.description),
    htmlUrl,
    language: asNullableString(raw.language),
    stargazersCount: asNumber(raw.stargazersCount, 0),
    githubTopics: asStringArray(raw.githubTopics),
    updatedAt: asString(raw.updatedAt, ''),
    starredOrderIndex: asNumber(raw.starredOrderIndex, 0),
    aiSummary: asNullableString(raw.aiSummary),
    aiTags: asStringArray(raw.aiTags),
    customTags: asStringArray(raw.customTags),
    collectionId: asNullableString(raw.collectionId),
    personalNote: asString(raw.personalNote, ''),
    isAiAnalyzed: asBoolean(raw.isAiAnalyzed, false),
    isUnstarredOnGitHub: asBoolean(raw.isUnstarredOnGitHub, false),
    metaUpdatedAtMillis: asNumber(raw.metaUpdatedAtMillis, 0),
  };
}

export function parseCollectionFolder(raw: unknown): CollectionFolder {
  if (!isRecord(raw)) {
    throw new Error('Expected JSON object for CollectionFolder');
  }
  const id = asString(raw.id);
  const name = asString(raw.name);
  if (!id || !name) {
    throw new Error('CollectionFolder missing required id or name');
  }
  return {
    id,
    name,
    iconName: asString(raw.iconName, 'folder') || 'folder',
    updatedAtMillis: asNumber(raw.updatedAtMillis, 0),
  };
}

export function parseVaultLibrarySnapshot(raw: unknown): VaultLibrarySnapshot {
  if (!isRecord(raw)) {
    throw new Error('Expected JSON object for VaultLibrarySnapshot');
  }
  if (raw.repos !== undefined && !Array.isArray(raw.repos)) {
    throw new Error('VaultLibrarySnapshot repos must be an array');
  }
  if (raw.collections !== undefined && !Array.isArray(raw.collections)) {
    throw new Error('VaultLibrarySnapshot collections must be an array');
  }

  const repos = Array.isArray(raw.repos) ? raw.repos.map(parseStarredRepo) : [];
  const collections = Array.isArray(raw.collections)
    ? raw.collections.map(parseCollectionFolder)
    : [];

  const deletedCollectionIds: Record<string, number> = {};
  if (isRecord(raw.deletedCollectionIds)) {
    for (const [k, v] of Object.entries(raw.deletedCollectionIds)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        deletedCollectionIds[k] = v;
      }
    }
  }

  const pendingCloudRepoMeta: Record<string, CloudRepoMetaSnapshot> = {};
  if (isRecord(raw.pendingCloudRepoMeta)) {
    for (const [k, v] of Object.entries(raw.pendingCloudRepoMeta)) {
      if (isRecord(v) && typeof v.repoId === 'number') {
        pendingCloudRepoMeta[k] = {
          repoId: v.repoId,
          collectionId: asNullableString(v.collectionId),
          aiSummary: asNullableString(v.aiSummary),
          aiTags: asStringArray(v.aiTags),
          customTags: asStringArray(v.customTags),
          personalNote: asString(v.personalNote, ''),
          aiAnalyzed: asBoolean(v.aiAnalyzed, false),
          updatedAtMillis: asNumber(v.updatedAtMillis, 0),
        };
      }
    }
  }

  return {
    schemaVersion: asNumber(raw.schemaVersion, 1),
    repos,
    collections,
    hasRealSyncOccurred: asBoolean(raw.hasRealSyncOccurred, false),
    isPreviewDismissed: asBoolean(raw.isPreviewDismissed, false),
    lastSyncedAt: asNullableString(raw.lastSyncedAt),
    deletedCollectionIds,
    pendingCloudRepoMeta,
  };
}

export function parseVaultPreferences(raw: unknown): VaultPreferences {
  if (!isRecord(raw)) {
    return createDefaultPreferences();
  }
  const aiProvider: AiProviderType =
    raw.aiProvider === 'OPENAI_COMPATIBLE' ? 'OPENAI_COMPATIBLE' : 'GEMINI';
  const themeMode: ThemeMode =
    raw.themeMode === 'light' || raw.themeMode === 'dark' || raw.themeMode === 'system'
      ? raw.themeMode
      : 'system';

  return {
    githubPat: asString(raw.githubPat, ''),
    aiProvider,
    aiApiKey: asString(raw.aiApiKey, ''),
    aiModelId: asString(raw.aiModelId, AI_PROVIDERS.GEMINI.defaultModelId),
    customBaseUrl: asString(
      raw.customBaseUrl,
      AI_PROVIDERS.OPENAI_COMPATIBLE.defaultEndpointUrl,
    ),
    keepUnstarredWithNotes: asBoolean(raw.keepUnstarredWithNotes, false),
    autoSyncEnabled: asBoolean(raw.autoSyncEnabled, true),
    lastSyncTimestamp: asNumber(raw.lastSyncTimestamp, 0),
    prefsUpdatedAtMillis: asNumber(raw.prefsUpdatedAtMillis, 0),
    cloudAutoRestoreDismissed: asBoolean(raw.cloudAutoRestoreDismissed, false),
    themeMode,
  };
}
