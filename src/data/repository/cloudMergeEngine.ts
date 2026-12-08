import {
  AI_PROVIDERS,
  type CloudRepoMetaSnapshot,
  type CollectionFolder,
  type StarredRepo,
  type VaultLibrarySnapshot,
  type VaultPreferences,
  hasOrganizationData,
} from '../model/models';
import {
  type CloudCollectionDoc,
  CloudPayloadMapper,
  type CloudPreferencesDoc,
  type CloudRepoMetaDoc,
  cloudCollectionToFolder,
  cloudRepoMetaToSnapshotOrNull,
  resolveCloudAiProvider,
} from '../remote/cloud/cloudModels';

export type CloudMergeMode = 'INITIAL_MERGE' | 'LIVE_REMOTE_UPDATE';

export interface CloudPrefsMergeResult {
  merged: VaultPreferences;
  shouldPushToCloud: boolean;
}

export interface CloudLibraryMergeResult {
  mergedSnapshot: VaultLibrarySnapshot;
  foldersToPush: CollectionFolder[];
  deletedTombstonesToPush: Record<string, number>;
  reposToPush: StarredRepo[];
  existingRemoteCollectionIds: Set<string>;
  existingRemoteRepoMetaIds: Set<string>;
}

function pickTokenField(
  localVal: string,
  cloudVal: string,
  localTs: number,
  cloudTs: number,
): string {
  if (!localVal.trim() && cloudVal.trim()) return cloudVal;
  if (!cloudVal.trim() && localVal.trim()) return localVal;
  if (localVal === cloudVal) return localVal;
  return cloudTs > localTs ? cloudVal : localVal;
}

function repoDiffersFromCloud(
  repo: StarredRepo,
  cloud: CloudRepoMetaSnapshot,
): boolean {
  const localCol = repo.collectionId?.trim() || null;
  const cloudCol = cloud.collectionId?.trim() || null;
  const localSummary = repo.aiSummary?.trim() || null;
  const cloudSummary = cloud.aiSummary?.trim() || null;

  const localAiTags = CloudPayloadMapper.sanitizeTagList(repo.aiTags, 10);
  const cloudAiTags = CloudPayloadMapper.sanitizeTagList(cloud.aiTags, 10);
  const localCustomTags = CloudPayloadMapper.sanitizeTagList(repo.customTags, 30);
  const cloudCustomTags = CloudPayloadMapper.sanitizeTagList(cloud.customTags, 30);

  return (
    localCol !== cloudCol ||
    localSummary !== cloudSummary ||
    JSON.stringify(localAiTags) !== JSON.stringify(cloudAiTags) ||
    JSON.stringify(localCustomTags) !== JSON.stringify(cloudCustomTags) ||
    repo.personalNote.slice(0, 5000) !== cloud.personalNote.slice(0, 5000) ||
    repo.isAiAnalyzed !== cloud.aiAnalyzed
  );
}

function mergeSingleRepoMeta(
  local: StarredRepo,
  cloud: CloudRepoMetaSnapshot,
  mode: CloudMergeMode,
): StarredRepo {
  if (mode === 'LIVE_REMOTE_UPDATE') {
    if (cloud.updatedAtMillis <= local.metaUpdatedAtMillis) {
      return local;
    }
    return {
      ...local,
      collectionId: cloud.collectionId,
      aiSummary: cloud.aiSummary,
      aiTags: CloudPayloadMapper.sanitizeTagList(cloud.aiTags, 10),
      customTags: CloudPayloadMapper.sanitizeTagList(cloud.customTags, 30),
      personalNote: cloud.personalNote,
      isAiAnalyzed: cloud.aiAnalyzed,
      metaUpdatedAtMillis: cloud.updatedAtMillis,
    };
  }

  // INITIAL_MERGE: Non-destructive union + preserve non-blank annotations
  const mergedCustomTags = CloudPayloadMapper.sanitizeTagList(
    [...local.customTags, ...cloud.customTags],
    30,
  );
  const mergedAiTags = CloudPayloadMapper.sanitizeTagList(
    [...local.aiTags, ...cloud.aiTags],
    10,
  );
  const mergedNote = !local.personalNote.trim()
    ? cloud.personalNote
    : !cloud.personalNote.trim()
      ? local.personalNote
      : local.personalNote === cloud.personalNote
        ? local.personalNote
        : cloud.updatedAtMillis > local.metaUpdatedAtMillis
          ? cloud.personalNote
          : local.personalNote;

  const mergedSummary =
    !local.aiSummary || !local.aiSummary.trim()
      ? cloud.aiSummary
      : !cloud.aiSummary || !cloud.aiSummary.trim()
        ? local.aiSummary
        : local.aiSummary === cloud.aiSummary
          ? local.aiSummary
          : cloud.updatedAtMillis > local.metaUpdatedAtMillis
            ? cloud.aiSummary
            : local.aiSummary;

  const mergedCollectionId =
    !local.collectionId || !local.collectionId.trim()
      ? cloud.collectionId
      : !cloud.collectionId || !cloud.collectionId.trim()
        ? local.collectionId
        : local.collectionId === cloud.collectionId
          ? local.collectionId
          : cloud.updatedAtMillis > local.metaUpdatedAtMillis
            ? cloud.collectionId
            : local.collectionId;

  return {
    ...local,
    collectionId: mergedCollectionId,
    aiSummary: mergedSummary,
    aiTags: mergedAiTags,
    customTags: mergedCustomTags,
    personalNote: mergedNote,
    isAiAnalyzed: local.isAiAnalyzed || cloud.aiAnalyzed,
    metaUpdatedAtMillis: Math.max(local.metaUpdatedAtMillis, cloud.updatedAtMillis),
  };
}

function mergePendingSnapshots(
  local: CloudRepoMetaSnapshot,
  cloud: CloudRepoMetaSnapshot,
  mode: CloudMergeMode,
): CloudRepoMetaSnapshot {
  if (mode === 'LIVE_REMOTE_UPDATE' && cloud.updatedAtMillis > local.updatedAtMillis) {
    return cloud;
  }
  return {
    ...local,
    collectionId: cloud.collectionId ?? local.collectionId,
    aiSummary: cloud.aiSummary ?? local.aiSummary,
    aiTags: CloudPayloadMapper.sanitizeTagList([...local.aiTags, ...cloud.aiTags], 10),
    customTags: CloudPayloadMapper.sanitizeTagList(
      [...local.customTags, ...cloud.customTags],
      30,
    ),
    personalNote:
      cloud.personalNote.trim() &&
      (!local.personalNote.trim() || cloud.updatedAtMillis > local.updatedAtMillis)
        ? cloud.personalNote
        : local.personalNote,
    aiAnalyzed: local.aiAnalyzed || cloud.aiAnalyzed,
    updatedAtMillis: Math.max(local.updatedAtMillis, cloud.updatedAtMillis),
  };
}

export const CloudMergeEngine = {
  mergePreferences(
    local: VaultPreferences,
    cloud: CloudPreferencesDoc | null,
  ): CloudPrefsMergeResult {
    if (!cloud) {
      return { merged: local, shouldPushToCloud: true };
    }

    const cloudProvider = resolveCloudAiProvider(cloud.aiProvider);
    const mergedGithubPat = pickTokenField(
      local.githubPat,
      cloud.githubPat,
      local.prefsUpdatedAtMillis,
      cloud.prefsUpdatedAtMillis,
    );
    const mergedAiApiKey = pickTokenField(
      local.aiApiKey,
      cloud.aiApiKey,
      local.prefsUpdatedAtMillis,
      cloud.prefsUpdatedAtMillis,
    );

    const useCloudSettings =
      cloud.prefsUpdatedAtMillis > local.prefsUpdatedAtMillis
        ? true
        : local.prefsUpdatedAtMillis > cloud.prefsUpdatedAtMillis
          ? false
          : cloud.aiApiKey.trim().length > 0 || cloud.githubPat.trim().length > 0;

    const mergedProvider = useCloudSettings ? cloudProvider : local.aiProvider;
    const mergedModelId = useCloudSettings
      ? cloud.aiModelId.trim() || AI_PROVIDERS[mergedProvider].defaultModelId
      : local.aiModelId.trim() || AI_PROVIDERS[mergedProvider].defaultModelId;
    const mergedBaseUrl = useCloudSettings
      ? cloud.customBaseUrl.trim() || AI_PROVIDERS.OPENAI_COMPATIBLE.defaultEndpointUrl
      : local.customBaseUrl.trim() || AI_PROVIDERS.OPENAI_COMPATIBLE.defaultEndpointUrl;
    const mergedKeepUnstarred = useCloudSettings
      ? cloud.keepUnstarredWithNotes
      : local.keepUnstarredWithNotes;
    const mergedAutoSync = useCloudSettings
      ? cloud.autoSyncEnabled
      : local.autoSyncEnabled;

    const merged: VaultPreferences = {
      ...local,
      githubPat: mergedGithubPat,
      aiProvider: mergedProvider,
      aiApiKey: mergedAiApiKey,
      aiModelId: mergedModelId,
      customBaseUrl: mergedBaseUrl,
      keepUnstarredWithNotes: mergedKeepUnstarred,
      autoSyncEnabled: mergedAutoSync,
      prefsUpdatedAtMillis: Math.max(
        local.prefsUpdatedAtMillis,
        cloud.prefsUpdatedAtMillis,
      ),
    };

    const shouldPushToCloud =
      merged.githubPat !== cloud.githubPat ||
      merged.aiApiKey !== cloud.aiApiKey ||
      merged.aiProvider !== cloud.aiProvider ||
      merged.aiModelId !== cloud.aiModelId ||
      merged.customBaseUrl !== cloud.customBaseUrl ||
      merged.keepUnstarredWithNotes !== cloud.keepUnstarredWithNotes ||
      merged.autoSyncEnabled !== cloud.autoSyncEnabled ||
      merged.prefsUpdatedAtMillis !== cloud.prefsUpdatedAtMillis;

    return { merged, shouldPushToCloud };
  },

  mergeLibraryWithCloud(
    local: VaultLibrarySnapshot,
    cloudCollections: readonly CloudCollectionDoc[],
    cloudRepoMeta: readonly CloudRepoMetaDoc[],
    mode: CloudMergeMode,
  ): CloudLibraryMergeResult {
    const existingRemoteCollectionIds = new Set(cloudCollections.map((c) => c.id));
    const existingRemoteRepoMetaIds = new Set(cloudRepoMeta.map((m) => m.id));

    const localColById = new Map(local.collections.map((c) => [c.id, c]));
    const cloudColById = new Map(cloudCollections.map((c) => [c.id, c]));
    const allColIds = new Set<string>([
      ...localColById.keys(),
      ...Object.keys(local.deletedCollectionIds),
      ...cloudColById.keys(),
    ]);

    const mergedCollections: CollectionFolder[] = [];
    const mergedDeletedCols: Record<string, number> = {};
    const foldersToPush: CollectionFolder[] = [];
    const deletedTombstonesToPush: Record<string, number> = {};

    for (const id of allColIds) {
      const localActive = localColById.get(id) ?? null;
      const localDeletedTs = local.deletedCollectionIds[id];
      const cloudDoc = cloudColById.get(id) ?? null;
      const cloudDeletedTs = cloudDoc?.deleted ? cloudDoc.clientUpdatedAtMillis : undefined;
      const cloudActive = cloudDoc && !cloudDoc.deleted ? cloudDoc : null;

      let bestActive: CollectionFolder | null = null;
      if (localActive && cloudActive) {
        bestActive =
          cloudActive.clientUpdatedAtMillis > localActive.updatedAtMillis
            ? cloudCollectionToFolder(cloudActive)
            : localActive;
      } else if (localActive) {
        bestActive = localActive;
      } else if (cloudActive) {
        bestActive = cloudCollectionToFolder(cloudActive);
      }

      const deletedCandidates = [localDeletedTs, cloudDeletedTs].filter(
        (v): v is number => typeof v === 'number',
      );
      const maxDeletedTs =
        deletedCandidates.length > 0 ? Math.max(...deletedCandidates) : null;
      const isDeletedWinner =
        maxDeletedTs !== null &&
        (bestActive === null || maxDeletedTs >= bestActive.updatedAtMillis);

      if (isDeletedWinner && maxDeletedTs !== null) {
        mergedDeletedCols[id] = maxDeletedTs;
        if (
          !cloudDoc ||
          !cloudDoc.deleted ||
          maxDeletedTs > cloudDoc.clientUpdatedAtMillis
        ) {
          deletedTombstonesToPush[id] = maxDeletedTs;
        }
      } else if (bestActive !== null) {
        mergedCollections.push(bestActive);
        const shouldPushFolder = !cloudDoc
          ? local.hasRealSyncOccurred || bestActive.updatedAtMillis > 0
          : cloudDoc.deleted ||
            bestActive.name !== cloudDoc.name ||
            bestActive.iconName !== cloudDoc.iconName ||
            bestActive.updatedAtMillis > cloudDoc.clientUpdatedAtMillis;
        if (shouldPushFolder) {
          foldersToPush.push(bestActive);
        }
      }
    }

    const activeCollectionIds = new Set(mergedCollections.map((c) => c.id));

    const cloudMetaByNumericId = new Map<number, CloudRepoMetaSnapshot>();
    for (const doc of cloudRepoMeta) {
      const snap = cloudRepoMetaToSnapshotOrNull(doc);
      if (snap) cloudMetaByNumericId.set(snap.repoId, snap);
    }

    const reposToPush: StarredRepo[] = [];
    const matchedRepoIds = new Set<number>();

    const mergedRepos = local.repos.map((localRepo) => {
      matchedRepoIds.add(localRepo.id);
      const cloudMeta = cloudMetaByNumericId.get(localRepo.id);
      const mergedRepo = cloudMeta
        ? mergeSingleRepoMeta(localRepo, cloudMeta, mode)
        : localRepo;

      const sanitizedColId =
        mergedRepo.collectionId &&
        (activeCollectionIds.has(mergedRepo.collectionId) ||
          !(mergedRepo.collectionId in mergedDeletedCols))
          ? mergedRepo.collectionId
          : null;

      const finalRepo =
        sanitizedColId !== mergedRepo.collectionId
          ? { ...mergedRepo, collectionId: sanitizedColId }
          : mergedRepo;

      const hasSyncableOrg =
        hasOrganizationData(finalRepo) &&
        (local.hasRealSyncOccurred || finalRepo.metaUpdatedAtMillis > 0);
      if (hasSyncableOrg) {
        const differs = !cloudMeta || repoDiffersFromCloud(finalRepo, cloudMeta);
        if (
          differs &&
          (!cloudMeta || finalRepo.metaUpdatedAtMillis >= cloudMeta.updatedAtMillis)
        ) {
          reposToPush.push(finalRepo);
        }
      }
      return finalRepo;
    });

    const mergedPendingMeta: Record<string, CloudRepoMetaSnapshot> = {
      ...local.pendingCloudRepoMeta,
    };
    for (const id of matchedRepoIds) {
      delete mergedPendingMeta[String(id)];
    }
    for (const [repoId, cloudSnap] of cloudMetaByNumericId.entries()) {
      if (!matchedRepoIds.has(repoId)) {
        const key = String(repoId);
        const existingPending = mergedPendingMeta[key];
        mergedPendingMeta[key] = existingPending
          ? mergePendingSnapshots(existingPending, cloudSnap, mode)
          : cloudSnap;
      }
    }

    mergedCollections.sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );

    const mergedSnapshot: VaultLibrarySnapshot = {
      ...local,
      repos: mergedRepos,
      collections: mergedCollections,
      deletedCollectionIds: mergedDeletedCols,
      pendingCloudRepoMeta: mergedPendingMeta,
    };

    return {
      mergedSnapshot,
      foldersToPush,
      deletedTombstonesToPush,
      reposToPush,
      existingRemoteCollectionIds,
      existingRemoteRepoMetaIds,
    };
  },

  applyPendingMetaToRepo(
    repo: StarredRepo,
    pending: CloudRepoMetaSnapshot | undefined,
  ): StarredRepo {
    if (!pending) return repo;
    return mergeSingleRepoMeta(repo, pending, 'INITIAL_MERGE');
  },
};
