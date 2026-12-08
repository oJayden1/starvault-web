import { BrowserJsonStorage } from '../local/browserJsonStorage';
import { SampleStarsProvider } from '../local/sampleStarsProvider';
import {
  type AiSearchResultItem,
  type CollectionFolder,
  type StarredRepo,
  type VaultLibrarySnapshot,
  type VaultPreferences,
  createDefaultPreferences,
  getAllTags,
  mergeGitHubUpdate,
  parseVaultLibrarySnapshot,
  parseVaultPreferences,
} from '../model/models';
import { GitHubSyncClient, isAbortError } from '../remote/githubSyncClient';
import { type BatchRepoAiItem } from '../remote/ai/aiJsonParser';
import { StarVaultAiService } from '../remote/ai/starVaultAiService';
import {
  type CloudCollectionDoc,
  type CloudPreferencesDoc,
  type CloudRepoMetaDoc,
  type CloudUserIdentity,
} from '../remote/cloud/cloudModels';
import { CloudSyncRepository } from '../remote/cloud/cloudSyncRepository';
import { CloudMergeEngine } from './cloudMergeEngine';

export interface SyncSummary {
  syncedCount: number;
  keptUnstarredCount: number;
  skipped: boolean;
}

export interface DeltaSyncSummary {
  addedRepoIds: number[];
  skipped: boolean;
}

export interface OrganizeSummary {
  analyzedCount: number;
  totalAttempted: number;
}

export interface CloudSyncSummary {
  mergedFolders: number;
  mergedRepoMetaCount: number;
  pushedCount: number;
}

class AsyncMutex {
  private tail: Promise<void> = Promise.resolve();

  async runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const prev = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(
        typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }),
      );
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }),
      );
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function generateShortId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10).padEnd(8, '0');
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export interface StarVaultRepositoryOptions {
  storage?: BrowserJsonStorage;
  gitHubClient?: GitHubSyncClient;
  aiService?: StarVaultAiService;
  clockMillis?: () => number;
  batchDelayMs?: number;
  cloudSync?: CloudSyncRepository | null;
}

export class StarVaultRepository {
  static readonly LIBRARY_KEY = 'starvault_library.json';
  static readonly PREFS_KEY = 'starvault_settings.json';

  private readonly storage: BrowserJsonStorage;
  private readonly gitHubClient: GitHubSyncClient;
  private readonly aiService: StarVaultAiService;
  private readonly clockMillis: () => number;
  private readonly batchDelayMs: number;
  readonly cloudSync: CloudSyncRepository | null;

  private readonly mutex = new AsyncMutex();
  private syncInProgress = false;

  private librarySnapshot: VaultLibrarySnapshot;
  private preferencesSnapshot: VaultPreferences;

  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeStorage: () => void;

  constructor(options: StarVaultRepositoryOptions = {}) {
    this.storage = options.storage ?? new BrowserJsonStorage();
    this.aiService = options.aiService ?? new StarVaultAiService();
    this.clockMillis = options.clockMillis ?? (() => Date.now());
    this.batchDelayMs = options.batchDelayMs ?? 1_000;
    this.cloudSync =
      options.cloudSync !== undefined
        ? options.cloudSync
        : CloudSyncRepository.createOrNull();

    this.librarySnapshot = this.loadInitialLibrary();
    this.preferencesSnapshot = this.loadInitialPreferences();

    this.gitHubClient =
      options.gitHubClient ??
      new GitHubSyncClient({
        tokenProvider: () => this.preferencesSnapshot.githubPat,
      });

    this.unsubscribeStorage = this.storage.subscribeExternalChanges(
      [StarVaultRepository.LIBRARY_KEY, StarVaultRepository.PREFS_KEY],
      () => {
        void this.reloadFromStorage();
      },
    );
  }

  dispose(): void {
    this.unsubscribeStorage();
    this.listeners.clear();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getLibrary = (): VaultLibrarySnapshot => this.librarySnapshot;

  getPreferences = (): VaultPreferences => this.preferencesSnapshot;

  currentPreferencesSnapshot(): VaultPreferences {
    return this.preferencesSnapshot;
  }

  isSyncCurrentlyRunning(): boolean {
    return this.syncInProgress;
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private loadInitialLibrary(): VaultLibrarySnapshot {
    const stored = this.storage.read(
      StarVaultRepository.LIBRARY_KEY,
      parseVaultLibrarySnapshot,
    );
    if (stored !== null) {
      if (
        !stored.hasRealSyncOccurred &&
        !stored.isPreviewDismissed &&
        stored.repos.length === 0
      ) {
        const sample = SampleStarsProvider.initialSnapshot();
        this.storage.write(StarVaultRepository.LIBRARY_KEY, sample);
        return sample;
      }
      return stored;
    }
    const sample = SampleStarsProvider.initialSnapshot();
    this.storage.write(StarVaultRepository.LIBRARY_KEY, sample);
    return sample;
  }

  private loadInitialPreferences(): VaultPreferences {
    const stored = this.storage.read(
      StarVaultRepository.PREFS_KEY,
      parseVaultPreferences,
    );
    if (stored !== null) {
      return stored;
    }
    const defaults = createDefaultPreferences();
    this.storage.write(StarVaultRepository.PREFS_KEY, defaults);
    return defaults;
  }

  private writeLibraryLocked(updated: VaultLibrarySnapshot): void {
    this.storage.write(StarVaultRepository.LIBRARY_KEY, updated);
    this.librarySnapshot = updated;
    this.notifyListeners();
  }

  private writePreferencesLocked(updated: VaultPreferences): void {
    this.storage.write(StarVaultRepository.PREFS_KEY, updated);
    this.preferencesSnapshot = updated;
    this.notifyListeners();
  }

  private async updateLibrary(
    transform: (snap: VaultLibrarySnapshot) => VaultLibrarySnapshot,
  ): Promise<void> {
    await this.mutex.runExclusive(() => {
      this.writeLibraryLocked(transform(this.librarySnapshot));
    });
  }

  onAuthStateChange(cb: (user: CloudUserIdentity | null) => void): () => void {
    return this.cloudSync ? this.cloudSync.onAuthStateChange(cb) : () => {};
  }

  currentCloudUser(): CloudUserIdentity | null {
    return this.cloudSync?.currentUserIdentity() ?? null;
  }

  private activeCloudUid(): string | null {
    return this.cloudSync?.currentUserIdentity()?.uid ?? null;
  }

  private pushPreferencesIfSignedIn(prefs: VaultPreferences): void {
    const uid = this.activeCloudUid();
    if (!uid || !this.cloudSync) return;
    void this.cloudSync.upsertPreferences(uid, prefs).catch(() => {});
  }

  private pushRepoMetaIfSignedIn(repo: StarredRepo): void {
    const uid = this.activeCloudUid();
    if (!uid || !this.cloudSync) return;
    void this.cloudSync.upsertRepoMeta(uid, repo).catch(() => {});
  }

  private pushRepoMetaListIfSignedIn(repos: readonly StarredRepo[]): void {
    const uid = this.activeCloudUid();
    if (!uid || !this.cloudSync || repos.length === 0) return;
    void (async () => {
      for (const repo of repos) {
        await this.cloudSync?.upsertRepoMeta(uid, repo).catch(() => {});
      }
    })();
  }

  private pushCollectionIfSignedIn(
    folder: CollectionFolder,
    deleted = false,
    deletedAtMillis = folder.updatedAtMillis,
  ): void {
    const uid = this.activeCloudUid();
    if (!uid || !this.cloudSync) return;
    void this.cloudSync
      .upsertCollection(uid, folder, deleted, deletedAtMillis)
      .catch(() => {});
  }

  async updatePreferences(
    transform: (prefs: VaultPreferences) => VaultPreferences,
    syncToCloud = true,
  ): Promise<void> {
    const now = this.clockMillis();
    let saved: VaultPreferences | null = null;
    await this.mutex.runExclusive(() => {
      const current = this.preferencesSnapshot;
      const next = transform(current);
      const changed = JSON.stringify(next) !== JSON.stringify(current);
      const finalPrefs =
        syncToCloud && changed
          ? { ...next, prefsUpdatedAtMillis: Math.max(now, next.prefsUpdatedAtMillis) }
          : next;
      this.writePreferencesLocked(finalPrefs);
      saved = finalPrefs;
    });
    if (syncToCloud && saved) {
      this.pushPreferencesIfSignedIn(saved);
    }
  }

  async syncWithCloud(userId: string): Promise<CloudSyncSummary> {
    if (!this.cloudSync) {
      throw new Error('Cloud sync not configured');
    }
    const bundle = await this.cloudSync.fetchCloudBundle(userId);
    const { prefsToPush, libMerge } = await this.mutex.runExclusive(() => {
      const prefsMerge = CloudMergeEngine.mergePreferences(
        this.preferencesSnapshot,
        bundle.preferences,
      );
      this.writePreferencesLocked(prefsMerge.merged);

      const libMergeResult = CloudMergeEngine.mergeLibraryWithCloud(
        this.librarySnapshot,
        bundle.collections,
        bundle.repoMeta,
        'INITIAL_MERGE',
      );
      this.writeLibraryLocked(libMergeResult.mergedSnapshot);

      return {
        prefsToPush: prefsMerge.shouldPushToCloud ? prefsMerge.merged : null,
        libMerge: libMergeResult,
      };
    });

    let pushedOps = 0;
    if (prefsToPush) {
      await this.cloudSync.upsertPreferences(
        userId,
        prefsToPush,
        bundle.preferences !== null,
      );
      pushedOps++;
    }

    if (
      libMerge.foldersToPush.length > 0 ||
      Object.keys(libMerge.deletedTombstonesToPush).length > 0
    ) {
      await this.cloudSync.pushCollectionsBatch(
        userId,
        libMerge.foldersToPush,
        libMerge.deletedTombstonesToPush,
        libMerge.existingRemoteCollectionIds,
      );
      pushedOps +=
        libMerge.foldersToPush.length +
        Object.keys(libMerge.deletedTombstonesToPush).length;
    }

    if (libMerge.reposToPush.length > 0) {
      await this.cloudSync.pushRepoMetaBatch(
        userId,
        libMerge.reposToPush,
        libMerge.existingRemoteRepoMetaIds,
      );
      pushedOps += libMerge.reposToPush.length;
    }

    return {
      mergedFolders: libMerge.mergedSnapshot.collections.length,
      mergedRepoMetaCount: bundle.repoMeta.length,
      pushedCount: pushedOps,
    };
  }

  async applyRemotePreferences(cloudDoc: CloudPreferencesDoc | null): Promise<void> {
    if (!cloudDoc) return;
    await this.mutex.runExclusive(() => {
      const current = this.preferencesSnapshot;
      if (cloudDoc.prefsUpdatedAtMillis > current.prefsUpdatedAtMillis) {
        const provider =
          cloudDoc.aiProvider === 'OPENAI_COMPATIBLE' ? 'OPENAI_COMPATIBLE' : 'GEMINI';
        const updated: VaultPreferences = {
          ...current,
          githubPat: cloudDoc.githubPat,
          aiProvider: provider,
          aiApiKey: cloudDoc.aiApiKey,
          aiModelId: cloudDoc.aiModelId || current.aiModelId,
          customBaseUrl: cloudDoc.customBaseUrl || current.customBaseUrl,
          keepUnstarredWithNotes: cloudDoc.keepUnstarredWithNotes,
          autoSyncEnabled: cloudDoc.autoSyncEnabled,
          prefsUpdatedAtMillis: cloudDoc.prefsUpdatedAtMillis,
        };
        this.writePreferencesLocked(updated);
      }
    });
  }

  async applyRemoteCollections(cloudCols: readonly CloudCollectionDoc[]): Promise<void> {
    await this.mutex.runExclusive(() => {
      const merge = CloudMergeEngine.mergeLibraryWithCloud(
        this.librarySnapshot,
        cloudCols,
        [],
        'LIVE_REMOTE_UPDATE',
      );
      if (
        JSON.stringify(merge.mergedSnapshot) !== JSON.stringify(this.librarySnapshot)
      ) {
        this.writeLibraryLocked(merge.mergedSnapshot);
      }
    });
  }

  async applyRemoteRepoMeta(cloudMeta: readonly CloudRepoMetaDoc[]): Promise<void> {
    await this.mutex.runExclusive(() => {
      const merge = CloudMergeEngine.mergeLibraryWithCloud(
        this.librarySnapshot,
        [],
        cloudMeta,
        'LIVE_REMOTE_UPDATE',
      );
      if (
        JSON.stringify(merge.mergedSnapshot) !== JSON.stringify(this.librarySnapshot)
      ) {
        this.writeLibraryLocked(merge.mergedSnapshot);
      }
    });
  }

  async resetCloudSyncStateOnSignOut(): Promise<void> {
    await this.mutex.runExclusive(() => {
      if (Object.keys(this.librarySnapshot.pendingCloudRepoMeta).length > 0) {
        this.writeLibraryLocked({
          ...this.librarySnapshot,
          pendingCloudRepoMeta: {},
        });
      }
    });
  }

  /**
   * Reloads preferences and library from localStorage (used on cross-tab storage events
   * and when returning to the tab).
   */
  async reloadFromStorage(): Promise<boolean> {
    return this.mutex.runExclusive(() => {
      let changed = false;
      const storedPrefs = this.storage.read(
        StarVaultRepository.PREFS_KEY,
        parseVaultPreferences,
      );
      if (
        storedPrefs !== null &&
        JSON.stringify(storedPrefs) !== JSON.stringify(this.preferencesSnapshot)
      ) {
        this.preferencesSnapshot = storedPrefs;
        changed = true;
      }

      const storedLib = this.storage.read(
        StarVaultRepository.LIBRARY_KEY,
        parseVaultLibrarySnapshot,
      );
      if (
        storedLib !== null &&
        JSON.stringify(storedLib) !== JSON.stringify(this.librarySnapshot)
      ) {
        this.librarySnapshot = storedLib;
        changed = true;
      }

      if (changed) {
        this.notifyListeners();
      }
      return changed;
    });
  }

  async reloadIfSyncTimestampChanged(): Promise<boolean> {
    return this.reloadFromStorage();
  }

  async updatePersonalNote(repoId: number, note: string): Promise<void> {
    const now = this.clockMillis();
    let updatedRepo: StarredRepo | null = null;
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((repo) => {
        if (repo.id !== repoId) return repo;
        const next = { ...repo, personalNote: note, metaUpdatedAtMillis: now };
        updatedRepo = next;
        return next;
      }),
    }));
    if (updatedRepo) this.pushRepoMetaIfSignedIn(updatedRepo);
  }

  async addCustomTag(repoId: number, rawTag: string): Promise<void> {
    const cleaned = rawTag.trim().replace(/^#/, '').trim();
    if (!cleaned) return;
    const now = this.clockMillis();
    let updatedRepo: StarredRepo | null = null;
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((repo) => {
        if (repo.id !== repoId) return repo;
        const exists = getAllTags(repo).some(
          (t) => t.toLowerCase() === cleaned.toLowerCase(),
        );
        if (exists) return repo;
        const next = {
          ...repo,
          customTags: [...repo.customTags, cleaned],
          metaUpdatedAtMillis: now,
        };
        updatedRepo = next;
        return next;
      }),
    }));
    if (updatedRepo) this.pushRepoMetaIfSignedIn(updatedRepo);
  }

  async removeTag(repoId: number, tag: string): Promise<void> {
    const targetLower = tag.toLowerCase();
    const now = this.clockMillis();
    let updatedRepo: StarredRepo | null = null;
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((repo) => {
        if (repo.id !== repoId) return repo;
        const next = {
          ...repo,
          customTags: repo.customTags.filter((t) => t.toLowerCase() !== targetLower),
          aiTags: repo.aiTags.filter((t) => t.toLowerCase() !== targetLower),
          metaUpdatedAtMillis: now,
        };
        updatedRepo = next;
        return next;
      }),
    }));
    if (updatedRepo) this.pushRepoMetaIfSignedIn(updatedRepo);
  }

  async assignCollection(repoId: number, collectionId: string | null): Promise<void> {
    const now = this.clockMillis();
    let updatedRepo: StarredRepo | null = null;
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((repo) => {
        if (repo.id !== repoId) return repo;
        const next = { ...repo, collectionId, metaUpdatedAtMillis: now };
        updatedRepo = next;
        return next;
      }),
    }));
    if (updatedRepo) this.pushRepoMetaIfSignedIn(updatedRepo);
  }

  async createCollection(
    name: string,
    iconName: string,
    assignToRepoId: number | null = null,
  ): Promise<CollectionFolder | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const now = this.clockMillis();
    const created: CollectionFolder = {
      id: `col_${generateShortId()}`,
      name: trimmed,
      iconName: iconName || 'folder',
      updatedAtMillis: now,
    };
    let updatedRepo: StarredRepo | null = null;
    await this.updateLibrary((snap) => ({
      ...snap,
      collections: [...snap.collections, created],
      repos:
        assignToRepoId !== null
          ? snap.repos.map((repo) => {
              if (repo.id !== assignToRepoId) return repo;
              const next = {
                ...repo,
                collectionId: created.id,
                metaUpdatedAtMillis: now,
              };
              updatedRepo = next;
              return next;
            })
          : snap.repos,
    }));
    this.pushCollectionIfSignedIn(created);
    if (updatedRepo) this.pushRepoMetaIfSignedIn(updatedRepo);
    return created;
  }

  async renameCollection(
    collectionId: string,
    newName: string,
    newIconName: string,
  ): Promise<void> {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const now = this.clockMillis();
    let updatedFolder: CollectionFolder | null = null;
    await this.updateLibrary((snap) => ({
      ...snap,
      collections: snap.collections.map((col) => {
        if (col.id !== collectionId) return col;
        const next = {
          ...col,
          name: trimmed,
          iconName: newIconName,
          updatedAtMillis: now,
        };
        updatedFolder = next;
        return next;
      }),
    }));
    if (updatedFolder) this.pushCollectionIfSignedIn(updatedFolder);
  }

  async deleteCollection(collectionId: string): Promise<void> {
    const now = this.clockMillis();
    let removedFolder: CollectionFolder | null = null;
    const affectedRepos: StarredRepo[] = [];
    await this.updateLibrary((snap) => {
      removedFolder = snap.collections.find((c) => c.id === collectionId) ?? null;
      return {
        ...snap,
        collections: snap.collections.filter((col) => col.id !== collectionId),
        deletedCollectionIds: { ...snap.deletedCollectionIds, [collectionId]: now },
        repos: snap.repos.map((repo) => {
          if (repo.collectionId !== collectionId) return repo;
          const next = { ...repo, collectionId: null, metaUpdatedAtMillis: now };
          affectedRepos.push(next);
          return next;
        }),
      };
    });
    if (removedFolder) {
      this.pushCollectionIfSignedIn(removedFolder, true, now);
    }
    this.pushRepoMetaListIfSignedIn(affectedRepos);
  }

  async bulkAssignCollection(
    repoIds: ReadonlySet<number>,
    collectionId: string | null,
  ): Promise<void> {
    if (repoIds.size === 0) return;
    const now = this.clockMillis();
    const affectedRepos: StarredRepo[] = [];
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((repo) => {
        if (!repoIds.has(repo.id)) return repo;
        const next = { ...repo, collectionId, metaUpdatedAtMillis: now };
        affectedRepos.push(next);
        return next;
      }),
    }));
    this.pushRepoMetaListIfSignedIn(affectedRepos);
  }

  async bulkAddTag(repoIds: ReadonlySet<number>, rawTag: string): Promise<void> {
    const cleaned = rawTag.trim().replace(/^#/, '').trim().toLowerCase();
    if (repoIds.size === 0 || !cleaned) return;
    const now = this.clockMillis();
    const affectedRepos: StarredRepo[] = [];
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((repo) => {
        if (!repoIds.has(repo.id)) return repo;
        const exists = getAllTags(repo).some((t) => t.toLowerCase() === cleaned);
        if (exists) return repo;
        const next = {
          ...repo,
          customTags: [...repo.customTags, cleaned],
          metaUpdatedAtMillis: now,
        };
        affectedRepos.push(next);
        return next;
      }),
    }));
    this.pushRepoMetaListIfSignedIn(affectedRepos);
  }

  async resetAllAiAnalysisFlags(): Promise<void> {
    const now = this.clockMillis();
    const updatedRepos: StarredRepo[] = [];
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((repo) => {
        const next = { ...repo, isAiAnalyzed: false, metaUpdatedAtMillis: now };
        updatedRepos.push(next);
        return next;
      }),
    }));
    this.pushRepoMetaListIfSignedIn(updatedRepos);
  }

  async clearLocalCache(): Promise<void> {
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: [],
      hasRealSyncOccurred: false,
      isPreviewDismissed: true,
      lastSyncedAt: null,
    }));
    await this.updatePreferences(
      (prefs) => ({
        ...prefs,
        lastSyncTimestamp: 0,
      }),
      false,
    );
  }

  async testGitHubConnection(signal?: AbortSignal): Promise<string> {
    return this.gitHubClient.testConnection(this.preferencesSnapshot.githubPat, signal);
  }

  async testAiKey(signal?: AbortSignal): Promise<string> {
    return this.aiService.testAiKey(this.preferencesSnapshot, signal);
  }

  async fetchTruncatedReadme(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<string | null> {
    return this.gitHubClient.fetchTruncatedReadme(owner, repo, signal);
  }

  /**
   * Lazily fetches the truncated README (1,500 chars max), sends repo metadata + existing
   * tag vocabulary to the configured BYOK AI provider, and persists the AI summary & tags.
   */
  async analyzeSingleRepoWithAi(
    repoId: number,
    signal?: AbortSignal,
  ): Promise<StarredRepo> {
    const { prefs, repo, vocab } = await this.mutex.runExclusive(() => ({
      prefs: this.preferencesSnapshot,
      repo: this.librarySnapshot.repos.find((r) => r.id === repoId) ?? null,
      vocab: this.getExistingTagVocabularyLocked(),
    }));

    if (!repo) {
      throw new Error('Repository not found');
    }

    const readme = await this.gitHubClient.fetchTruncatedReadme(
      repo.owner,
      repo.name,
      signal,
    );
    const parsed = await this.aiService.analyzeSingleRepo(
      repo,
      vocab,
      readme,
      prefs,
      signal,
    );

    const now = this.clockMillis();
    let updatedRepo: StarredRepo = repo;
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: snap.repos.map((item) => {
        if (item.id !== repoId) return item;
        updatedRepo = {
          ...item,
          aiSummary: parsed.summary || item.aiSummary,
          aiTags: parsed.tags,
          isAiAnalyzed: true,
          metaUpdatedAtMillis: now,
        };
        return updatedRepo;
      }),
    }));

    this.pushRepoMetaIfSignedIn(updatedRepo);
    return updatedRepo;
  }

  /**
   * Processes ONLY repos where isAiAnalyzed == false in batches of 5.
   * Fetches README only if description is empty or under 30 chars.
   * Persists progress after EVERY batch under the shared Mutex and waits 1s between batches.
   */
  async autoOrganizeUntagged(
    onProgress: (completed: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<OrganizeSummary> {
    const { prefs, targets } = await this.mutex.runExclusive(() => ({
      prefs: this.preferencesSnapshot,
      targets: this.librarySnapshot.repos.filter((r) => !r.isAiAnalyzed),
    }));

    if (!prefs.aiApiKey.trim()) {
      throw new Error('Add your AI API key in Settings first.');
    }

    const total = targets.length;
    if (total === 0) {
      return { analyzedCount: 0, totalAttempted: 0 };
    }

    onProgress(0, total);
    const batches = chunkArray(targets, 5);
    let processedCount = 0;
    let succeededCount = 0;

    for (let index = 0; index < batches.length; index++) {
      if (signal?.aborted) {
        throw typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
      }

      const batch = batches[index]!;
      const batchInputs: Array<[StarredRepo, string | null]> = [];
      for (const repo of batch) {
        if (signal?.aborted) {
          throw typeof DOMException !== 'undefined'
            ? new DOMException('The operation was aborted.', 'AbortError')
            : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
        }
        const needsReadme = !repo.description || repo.description.trim().length < 30;
        const readme = needsReadme
          ? await this.gitHubClient.fetchTruncatedReadme(repo.owner, repo.name, signal)
          : null;
        batchInputs.push([repo, readme]);
      }

      const { latestPrefs, vocab } = await this.mutex.runExclusive(() => ({
        latestPrefs: this.preferencesSnapshot,
        vocab: this.getExistingTagVocabularyLocked(),
      }));

      const parsedItems = await this.aiService.analyzeRepoBatch(
        batchInputs,
        vocab,
        latestPrefs,
        3,
        signal,
      );

      if (parsedItems.length > 0) {
        const now = this.clockMillis();
        const byId = new Map<number, BatchRepoAiItem>(
          parsedItems.map((item) => [item.id, item]),
        );
        const updatedBatchRepos: StarredRepo[] = [];
        await this.updateLibrary((snap) => ({
          ...snap,
          repos: snap.repos.map((repo) => {
            const item = byId.get(repo.id);
            if (!item) return repo;
            const next: StarredRepo = {
              ...repo,
              aiSummary: item.summary || repo.aiSummary,
              aiTags: item.tags,
              isAiAnalyzed: true,
              metaUpdatedAtMillis: now,
            };
            updatedBatchRepos.push(next);
            return next;
          }),
        }));
        this.pushRepoMetaListIfSignedIn(updatedBatchRepos);
        succeededCount += parsedItems.length;
      }

      processedCount += batch.length;
      onProgress(processedCount, total);

      if (index < batches.length - 1 && this.batchDelayMs > 0) {
        await sleepAbortable(this.batchDelayMs, signal);
      }
    }

    return { analyzedCount: succeededCount, totalAttempted: total };
  }

  /**
   * Background-safe AI tagging limited strictly to newly added untagged repos, capped at
   * `maxReposPerRun` (15) per run, in batches of 5 with a 1-second delay and save after
   * each batch. Stops cleanly without throwing/retrying on quota or network errors.
   */
  async autoOrganizeNewlyAdded(
    targetRepoIds: ReadonlySet<number>,
    maxReposPerRun = 15,
    signal?: AbortSignal,
  ): Promise<OrganizeSummary> {
    if (targetRepoIds.size === 0) {
      return { analyzedCount: 0, totalAttempted: 0 };
    }

    const { prefs, targets } = await this.mutex.runExclusive(() => ({
      prefs: this.preferencesSnapshot,
      targets: this.librarySnapshot.repos
        .filter((r) => !r.isAiAnalyzed && targetRepoIds.has(r.id))
        .slice(0, maxReposPerRun),
    }));

    if (!prefs.aiApiKey.trim() || targets.length === 0) {
      return { analyzedCount: 0, totalAttempted: targets.length };
    }

    const batches = chunkArray(targets, 5);
    let succeededCount = 0;

    for (let index = 0; index < batches.length; index++) {
      if (signal?.aborted) {
        throw typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
      }

      const batch = batches[index]!;
      const batchInputs: Array<[StarredRepo, string | null]> = [];
      for (const repo of batch) {
        if (signal?.aborted) {
          throw typeof DOMException !== 'undefined'
            ? new DOMException('The operation was aborted.', 'AbortError')
            : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
        }
        const needsReadme = !repo.description || repo.description.trim().length < 30;
        const readme = needsReadme
          ? await this.gitHubClient.fetchTruncatedReadme(repo.owner, repo.name, signal)
          : null;
        batchInputs.push([repo, readme]);
      }

      const { latestPrefs, vocab } = await this.mutex.runExclusive(() => ({
        latestPrefs: this.preferencesSnapshot,
        vocab: this.getExistingTagVocabularyLocked(),
      }));
      if (!latestPrefs.aiApiKey.trim()) break;

      let parsedItems: BatchRepoAiItem[];
      try {
        parsedItems = await this.aiService.analyzeRepoBatch(
          batchInputs,
          vocab,
          latestPrefs,
          0,
          signal,
        );
      } catch (err) {
        if (isAbortError(err)) throw err;
        // Stop remaining batches cleanly; previously saved batches remain persisted
        break;
      }

      if (parsedItems.length > 0) {
        const now = this.clockMillis();
        const byId = new Map<number, BatchRepoAiItem>(
          parsedItems.map((item) => [item.id, item]),
        );
        const updatedBatchRepos: StarredRepo[] = [];
        await this.updateLibrary((snap) => ({
          ...snap,
          repos: snap.repos.map((repo) => {
            const item = byId.get(repo.id);
            if (!item) return repo;
            const next: StarredRepo = {
              ...repo,
              aiSummary: item.summary || repo.aiSummary,
              aiTags: item.tags,
              isAiAnalyzed: true,
              metaUpdatedAtMillis: now,
            };
            updatedBatchRepos.push(next);
            return next;
          }),
        }));
        this.pushRepoMetaListIfSignedIn(updatedBatchRepos);
        succeededCount += parsedItems.length;
      }

      if (index < batches.length - 1 && this.batchDelayMs > 0) {
        await sleepAbortable(this.batchDelayMs, signal);
      }
    }

    return { analyzedCount: succeededCount, totalAttempted: targets.length };
  }

  async performAiSearch(
    query: string,
    signal?: AbortSignal,
  ): Promise<AiSearchResultItem[]> {
    const { prefs, repos } = await this.mutex.runExclusive(() => ({
      prefs: this.preferencesSnapshot,
      repos: this.librarySnapshot.repos,
    }));
    return this.aiService.semanticSearch(query, repos, prefs, signal);
  }

  private getExistingTagVocabularyLocked(): string[] {
    const counts = new Map<string, number>();
    for (const repo of this.librarySnapshot.repos) {
      for (const tag of getAllTags(repo)) {
        const normalized = tag.trim().toLowerCase();
        if (normalized) {
          counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
        }
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag);
  }

  /**
   * Full manual sync across all pages. Skips cleanly if another sync is already running.
   */
  async syncFromGitHub(
    onProgress: (fetchedCount: number) => void = () => {},
    signal?: AbortSignal,
  ): Promise<SyncSummary> {
    if (this.syncInProgress) {
      return { syncedCount: 0, keptUnstarredCount: 0, skipped: true };
    }
    this.syncInProgress = true;
    try {
      const githubPat = await this.mutex.runExclusive(
        () => this.preferencesSnapshot.githubPat,
      );
      const remoteRepos = await this.gitHubClient.fetchStarredRepos(
        githubPat,
        onProgress,
        signal,
      );

      return await this.mutex.runExclusive(() => {
        const latestPrefs = this.preferencesSnapshot;
        const latestSnap = this.librarySnapshot;
        const syncIso = this.currentIsoTimestamp();
        const syncEpochMs = this.clockMillis();
        const { snapshot: updatedSnapshot, keptUnstarredCount } =
          StarVaultRepository.mergeSyncedRepos(
            latestSnap,
            remoteRepos,
            latestPrefs.keepUnstarredWithNotes,
            syncIso,
          );

        this.writeLibraryLocked(updatedSnapshot);
        this.writePreferencesLocked({
          ...latestPrefs,
          lastSyncTimestamp: syncEpochMs,
        });

        return {
          syncedCount: remoteRepos.length,
          keptUnstarredCount,
          skipped: false,
        };
      });
    } finally {
      this.syncInProgress = false;
    }
  }

  /**
   * Fast delta sync sorted newest-first, stopping as soon as a known repo ID is seen and
   * prepending newly starred repos without removing existing repos or overwriting local fields.
   * Skips cleanly if another sync is already running.
   */
  async deltaSyncFromGitHub(signal?: AbortSignal): Promise<DeltaSyncSummary> {
    if (this.syncInProgress) {
      return { addedRepoIds: [], skipped: true };
    }
    this.syncInProgress = true;
    try {
      const { githubPat, knownIds } = await this.mutex.runExclusive(() => ({
        githubPat: this.preferencesSnapshot.githubPat,
        knownIds: this.librarySnapshot.hasRealSyncOccurred
          ? new Set(this.librarySnapshot.repos.map((r) => r.id))
          : new Set<number>(),
      }));

      const newRepos = await this.gitHubClient.fetchDeltaStarredRepos(
        githubPat,
        knownIds,
        signal,
      );

      return await this.mutex.runExclusive(() => {
        const latestSnap = this.librarySnapshot;
        const syncIso = this.currentIsoTimestamp();
        const syncEpochMs = this.clockMillis();
        const { snapshot: updatedSnapshot, addedIds } =
          StarVaultRepository.mergeDeltaSyncedRepos(latestSnap, newRepos, syncIso);

        this.writeLibraryLocked(updatedSnapshot);
        this.writePreferencesLocked({
          ...this.preferencesSnapshot,
          lastSyncTimestamp: syncEpochMs,
        });

        return {
          addedRepoIds: addedIds,
          skipped: false,
        };
      });
    } finally {
      this.syncInProgress = false;
    }
  }

  async clearAllReposForEmptyPreview(): Promise<void> {
    await this.updateLibrary((snap) => ({
      ...snap,
      repos: [],
      isPreviewDismissed: true,
    }));
  }

  async loadSampleStars(): Promise<void> {
    await this.updateLibrary((snap) => ({
      ...SampleStarsProvider.initialSnapshot(),
      pendingCloudRepoMeta: snap.pendingCloudRepoMeta,
      deletedCollectionIds: snap.deletedCollectionIds,
    }));
  }

  exportLibraryJson(): string {
    return this.storage.stringify(this.librarySnapshot);
  }

  async importLibraryJson(rawJson: string): Promise<number> {
    const imported = this.storage.parse(rawJson, parseVaultLibrarySnapshot);
    const count = await this.mutex.runExclusive(() => {
      const merged = StarVaultRepository.mergeImportedBackup(
        this.librarySnapshot,
        imported,
      );
      this.writeLibraryLocked(merged);
      return merged.repos.length;
    });
    const uid = this.activeCloudUid();
    if (uid && this.cloudSync) {
      void this.syncWithCloud(uid).catch(() => {});
    }
    return count;
  }

  private currentIsoTimestamp(): string {
    return new Date(this.clockMillis()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  static mergeImportedBackup(
    current: VaultLibrarySnapshot,
    imported: VaultLibrarySnapshot,
  ): VaultLibrarySnapshot {
    if (!current.hasRealSyncOccurred || current.repos.length === 0) {
      return imported;
    }

    const seenColIds = new Set<string>();
    const mergedCollections: CollectionFolder[] = [];
    for (const col of [...current.collections, ...imported.collections]) {
      if (!seenColIds.has(col.id) && !(col.id in current.deletedCollectionIds)) {
        seenColIds.add(col.id);
        mergedCollections.push(col);
      }
    }
    const activeColIds = new Set(mergedCollections.map((c) => c.id));

    const importedById = new Map<number, StarredRepo>(
      imported.repos.map((r) => [r.id, r]),
    );
    const currentIds = new Set<number>(current.repos.map((r) => r.id));

    const updatedCurrent = current.repos.map((repo) => {
      const backup = importedById.get(repo.id);
      if (!backup) return repo;

      const seenTags = new Set<string>();
      const mergedCustomTags: string[] = [];
      for (const tag of [...repo.customTags, ...backup.customTags]) {
        const lower = tag.toLowerCase();
        if (!seenTags.has(lower)) {
          seenTags.add(lower);
          mergedCustomTags.push(tag);
        }
      }

      const candidateCol = backup.collectionId ?? repo.collectionId;
      const safeCol =
        candidateCol &&
        (activeColIds.has(candidateCol) || !(candidateCol in current.deletedCollectionIds))
          ? candidateCol
          : null;

      return {
        ...repo,
        aiSummary: backup.aiSummary ?? repo.aiSummary,
        aiTags: backup.aiTags.length > 0 ? [...backup.aiTags] : repo.aiTags,
        customTags: mergedCustomTags,
        collectionId: safeCol,
        personalNote:
          backup.personalNote.trim().length > 0
            ? backup.personalNote
            : repo.personalNote,
        isAiAnalyzed: repo.isAiAnalyzed || backup.isAiAnalyzed,
        metaUpdatedAtMillis: Math.max(
          repo.metaUpdatedAtMillis,
          backup.metaUpdatedAtMillis,
        ),
      };
    });

    const extraBackedUp = imported.repos
      .filter((r) => !currentIds.has(r.id))
      .map((r) =>
        r.collectionId && r.collectionId in current.deletedCollectionIds
          ? { ...r, collectionId: null }
          : r,
      );

    return {
      ...current,
      repos: [...updatedCurrent, ...extraBackedUp],
      collections: mergedCollections,
    };
  }

  static mergeDeltaSyncedRepos(
    currentSnapshot: VaultLibrarySnapshot,
    newRepos: readonly StarredRepo[],
    syncTimestamp: string,
  ): { snapshot: VaultLibrarySnapshot; addedIds: number[] } {
    const existingRealRepos = currentSnapshot.hasRealSyncOccurred
      ? currentSnapshot.repos
      : [];

    const pendingMap = { ...currentSnapshot.pendingCloudRepoMeta };
    const existingIds = new Set<number>(existingRealRepos.map((r) => r.id));
    const seenNew = new Set<number>();
    const uniqueNew: StarredRepo[] = [];

    for (const repo of newRepos) {
      if (!existingIds.has(repo.id) && !seenNew.has(repo.id)) {
        seenNew.add(repo.id);
        const key = String(repo.id);
        const pending = pendingMap[key];
        delete pendingMap[key];
        const overlaid = CloudMergeEngine.applyPendingMetaToRepo(repo, pending);
        uniqueNew.push({
          ...overlaid,
          starredOrderIndex: uniqueNew.length,
        });
      }
    }

    const shiftedExisting =
      uniqueNew.length === 0
        ? existingRealRepos
        : existingRealRepos.map((repo) => ({
            ...repo,
            starredOrderIndex: repo.starredOrderIndex + uniqueNew.length,
          }));

    const updatedSnapshot: VaultLibrarySnapshot = {
      ...currentSnapshot,
      repos: [...uniqueNew, ...shiftedExisting],
      hasRealSyncOccurred: true,
      isPreviewDismissed: true,
      lastSyncedAt: syncTimestamp,
      pendingCloudRepoMeta: pendingMap,
    };

    return {
      snapshot: updatedSnapshot,
      addedIds: uniqueNew.map((r) => r.id),
    };
  }

  static mergeSyncedRepos(
    currentSnapshot: VaultLibrarySnapshot,
    remoteRepos: readonly StarredRepo[],
    keepUnstarredWithNotes: boolean,
    syncTimestamp: string,
  ): { snapshot: VaultLibrarySnapshot; keptUnstarredCount: number } {
    const existingRealRepos = currentSnapshot.hasRealSyncOccurred
      ? currentSnapshot.repos
      : [];

    const pendingMap = { ...currentSnapshot.pendingCloudRepoMeta };
    const existingById = new Map<number, StarredRepo>(
      existingRealRepos.map((r) => [r.id, r]),
    );
    const remoteIds = new Set<number>(remoteRepos.map((r) => r.id));

    const mergedRemote = remoteRepos.map((incoming) => {
      const existing = existingById.get(incoming.id);
      const merged = existing ? mergeGitHubUpdate(existing, incoming) : incoming;
      const key = String(incoming.id);
      const pending = pendingMap[key];
      delete pendingMap[key];
      return CloudMergeEngine.applyPendingMetaToRepo(merged, pending);
    });

    let keptUnstarred: StarredRepo[] = [];
    if (keepUnstarredWithNotes) {
      let extraOrderIndex = remoteRepos.length;
      keptUnstarred = existingRealRepos
        .filter((r) => !remoteIds.has(r.id) && r.personalNote.trim().length > 0)
        .map((repo) => ({
          ...repo,
          isUnstarredOnGitHub: true,
          starredOrderIndex: extraOrderIndex++,
        }));
    }

    const updatedSnapshot: VaultLibrarySnapshot = {
      ...currentSnapshot,
      repos: [...mergedRemote, ...keptUnstarred],
      hasRealSyncOccurred: true,
      isPreviewDismissed: true,
      lastSyncedAt: syncTimestamp,
      pendingCloudRepoMeta: pendingMap,
    };

    return {
      snapshot: updatedSnapshot,
      keptUnstarredCount: keptUnstarred.length,
    };
  }
}

let defaultRepositoryInstance: StarVaultRepository | null = null;

export function getDefaultStarVaultRepository(): StarVaultRepository {
  if (!defaultRepositoryInstance) {
    defaultRepositoryInstance = new StarVaultRepository();
  }
  return defaultRepositoryInstance;
}
