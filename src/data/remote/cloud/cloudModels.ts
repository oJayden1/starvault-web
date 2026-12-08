import { deleteField, serverTimestamp, type FieldValue } from 'firebase/firestore';
import {
  AI_PROVIDERS,
  type AiProviderType,
  type CloudRepoMetaSnapshot,
  type CollectionFolder,
  type StarredRepo,
  type VaultPreferences,
} from '../../model/models';

export interface CloudPreferencesDoc {
  id: string;
  userId: string;
  githubPat: string;
  aiProvider: string;
  aiApiKey: string;
  aiModelId: string;
  customBaseUrl: string;
  keepUnstarredWithNotes: boolean;
  autoSyncEnabled: boolean;
  prefsUpdatedAtMillis: number;
}

export interface CloudCollectionDoc {
  id: string;
  userId: string;
  name: string;
  iconName: string;
  deleted: boolean;
  clientUpdatedAtMillis: number;
}

export interface CloudRepoMetaDoc {
  id: string;
  userId: string;
  collectionId: string | null;
  aiSummary: string | null;
  aiTags: string[];
  customTags: string[];
  personalNote: string;
  aiAnalyzed: boolean;
  clientUpdatedAtMillis: number;
}

export interface CloudBundle {
  preferences: CloudPreferencesDoc | null;
  collections: CloudCollectionDoc[];
  repoMeta: CloudRepoMetaDoc[];
}

export interface CloudUserIdentity {
  uid: string;
  displayName: string | null;
  email: string | null;
}

export function resolveCloudAiProvider(aiProvider: string): AiProviderType {
  return aiProvider === 'OPENAI_COMPATIBLE' ? 'OPENAI_COMPATIBLE' : 'GEMINI';
}

export function cloudCollectionToFolder(doc: CloudCollectionDoc): CollectionFolder {
  return {
    id: doc.id,
    name: doc.name,
    iconName: doc.iconName.trim() || 'folder',
    updatedAtMillis: doc.clientUpdatedAtMillis,
  };
}

export function cloudRepoMetaToSnapshotOrNull(
  doc: CloudRepoMetaDoc,
): CloudRepoMetaSnapshot | null {
  const numericId = Number(doc.id);
  if (!Number.isSafeInteger(numericId) || doc.id.trim() === '') return null;
  return {
    repoId: numericId,
    collectionId: doc.collectionId?.trim() ? doc.collectionId : null,
    aiSummary: doc.aiSummary?.trim() ? doc.aiSummary : null,
    aiTags: [...doc.aiTags],
    customTags: [...doc.customTags],
    personalNote: doc.personalNote,
    aiAnalyzed: doc.aiAnalyzed,
    updatedAtMillis: doc.clientUpdatedAtMillis,
  };
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const utf8Encoder = new TextEncoder();

export function truncateUtf8Bytes(input: string, maxBytes: number): string {
  if (maxBytes <= 0 || input.length === 0) return '';
  if (utf8Encoder.encode(input).length <= maxBytes) return input;
  let result = '';
  let usedBytes = 0;
  for (const ch of input) {
    const byteLen = utf8Encoder.encode(ch).length;
    if (usedBytes + byteLen > maxBytes) break;
    result += ch;
    usedBytes += byteLen;
  }
  return result;
}

export const CloudPayloadMapper = {
  isValidFirestoreId(id: string): boolean {
    return id.length >= 1 && id.length <= 128 && VALID_ID_REGEX.test(id);
  },

  sanitizeTagList(tags: readonly string[], maxCount: number): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of tags) {
      const cleaned = truncateUtf8Bytes(raw.trim(), 64);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
      if (out.length >= maxCount) break;
    }
    return out;
  },

  preferencesCreateMap(uid: string, prefs: VaultPreferences): Record<string, unknown> {
    return {
      userId: uid,
      githubPat: truncateUtf8Bytes(prefs.githubPat, 512),
      aiProvider: prefs.aiProvider,
      aiApiKey: truncateUtf8Bytes(prefs.aiApiKey, 512),
      aiModelId: truncateUtf8Bytes(prefs.aiModelId, 128),
      customBaseUrl: truncateUtf8Bytes(prefs.customBaseUrl, 512),
      keepUnstarredWithNotes: prefs.keepUnstarredWithNotes,
      autoSyncEnabled: prefs.autoSyncEnabled,
      prefsUpdatedAtMillis: Math.max(0, Math.trunc(prefs.prefsUpdatedAtMillis)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
  },

  preferencesUpdateMap(prefs: VaultPreferences): Record<string, unknown> {
    return {
      githubPat: truncateUtf8Bytes(prefs.githubPat, 512),
      aiProvider: prefs.aiProvider,
      aiApiKey: truncateUtf8Bytes(prefs.aiApiKey, 512),
      aiModelId: truncateUtf8Bytes(prefs.aiModelId, 128),
      customBaseUrl: truncateUtf8Bytes(prefs.customBaseUrl, 512),
      keepUnstarredWithNotes: prefs.keepUnstarredWithNotes,
      autoSyncEnabled: prefs.autoSyncEnabled,
      prefsUpdatedAtMillis: Math.max(0, Math.trunc(prefs.prefsUpdatedAtMillis)),
      updatedAt: serverTimestamp(),
    };
  },

  collectionCreateMap(
    uid: string,
    name: string,
    iconName: string,
    deleted: boolean,
    updatedAtMillis: number,
  ): Record<string, unknown> {
    return {
      userId: uid,
      name: truncateUtf8Bytes(name.trim() || 'Folder', 80),
      iconName: truncateUtf8Bytes(iconName.trim() || 'folder', 40),
      deleted,
      clientUpdatedAtMillis: Math.max(0, Math.trunc(updatedAtMillis)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
  },

  collectionUpdateMap(
    name: string,
    iconName: string,
    deleted: boolean,
    updatedAtMillis: number,
  ): Record<string, unknown> {
    return {
      name: truncateUtf8Bytes(name.trim() || 'Folder', 80),
      iconName: truncateUtf8Bytes(iconName.trim() || 'folder', 40),
      deleted,
      clientUpdatedAtMillis: Math.max(0, Math.trunc(updatedAtMillis)),
      updatedAt: serverTimestamp(),
    };
  },

  repoMetaCreateMap(uid: string, repo: StarredRepo): Record<string, unknown> {
    const validCol =
      repo.collectionId && this.isValidFirestoreId(repo.collectionId)
        ? repo.collectionId
        : null;
    const cleanSummary = repo.aiSummary?.trim()
      ? truncateUtf8Bytes(repo.aiSummary.trim(), 1000)
      : null;

    const payload: Record<string, unknown> = {
      userId: uid,
      aiTags: this.sanitizeTagList(repo.aiTags, 10),
      customTags: this.sanitizeTagList(repo.customTags, 30),
      personalNote: truncateUtf8Bytes(repo.personalNote, 5000),
      aiAnalyzed: repo.isAiAnalyzed,
      clientUpdatedAtMillis: Math.max(0, Math.trunc(repo.metaUpdatedAtMillis)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (validCol !== null) payload.collectionId = validCol;
    if (cleanSummary !== null) payload.aiSummary = cleanSummary;
    return payload;
  },

  repoMetaUpdateMap(repo: StarredRepo): Record<string, unknown | FieldValue> {
    const validCol =
      repo.collectionId && this.isValidFirestoreId(repo.collectionId)
        ? repo.collectionId
        : null;
    const cleanSummary = repo.aiSummary?.trim()
      ? truncateUtf8Bytes(repo.aiSummary.trim(), 1000)
      : null;

    return {
      collectionId: validCol ?? deleteField(),
      aiSummary: cleanSummary ?? deleteField(),
      aiTags: this.sanitizeTagList(repo.aiTags, 10),
      customTags: this.sanitizeTagList(repo.customTags, 30),
      personalNote: truncateUtf8Bytes(repo.personalNote, 5000),
      aiAnalyzed: repo.isAiAnalyzed,
      clientUpdatedAtMillis: Math.max(0, Math.trunc(repo.metaUpdatedAtMillis)),
      updatedAt: serverTimestamp(),
    };
  },
};

export function resolveDefaultModelForProvider(provider: AiProviderType): string {
  return AI_PROVIDERS[provider].defaultModelId;
}
