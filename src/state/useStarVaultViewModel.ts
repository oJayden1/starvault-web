import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AI_PROVIDERS,
  AI_PROVIDER_LIST,
  type AiProviderType,
  type AiSearchResultItem,
  type CollectionFolder,
  type SearchMode,
  type SortOrder,
  type StarredRepo,
  type StarsFilter,
  StarsFilters,
  type ThemeMode,
  type VaultPreferences,
  getAllTags,
  isSameStarsFilter,
} from '../data/model/models';
import { isAbortError } from '../data/remote/githubSyncClient';
import { type CloudUserIdentity } from '../data/remote/cloud/cloudModels';
import {
  StarVaultRepository,
  getDefaultStarVaultRepository,
} from '../data/repository/starVaultRepository';

export const AUTO_SYNC_COOLDOWN_MS = 15 * 60 * 1000;
export const PERIODIC_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface StarVaultUiState {
  allRepos: StarredRepo[];
  filteredRepos: StarredRepo[];
  collections: CollectionFolder[];
  tagCounts: Array<[string, number]>;
  unanalyzedCount: number;
  preferences: VaultPreferences;
  hasRealSyncOccurred: boolean;
  lastSyncedAt: string | null;
  searchQuery: string;
  searchMode: SearchMode;
  activeFilter: StarsFilter;
  sortOrder: SortOrder;
  selectedRepo: StarredRepo | null;
  isSyncing: boolean;
  isPullRefreshing: boolean;
  syncProgressCount: number;
  isTestingConnection: boolean;
  connectedUsername: string | null;
  connectionError: string | null;
  isTestingAiKey: boolean;
  aiKeyStatusSuccess: string | null;
  aiKeyStatusError: string | null;
  analyzingRepoId: number | null;
  isOrganizingBatch: boolean;
  organizeCompletedCount: number;
  organizeTotalCount: number;
  isAiSearching: boolean;
  aiSearchResults: AiSearchResultItem[] | null;
  selectedBulkRepoIds: Set<number>;
  isBulkSelectionActive: boolean;
  cloudUser: CloudUserIdentity | null;
  isGoogleAuthBusy: boolean;
  isCloudSyncing: boolean;
  cloudAuthError: string | null;
  cloudLastSyncedLabel: string | null;
}

export interface StarVaultActions {
  onSearchQueryChange: (query: string) => void;
  onSearchModeChange: (mode: SearchMode) => void;
  submitAiSearch: () => void;
  clearAiSearch: () => void;
  onFilterChange: (filter: StarsFilter) => void;
  onSortOrderChange: (order: SortOrder) => void;
  clearSearchAndFilters: () => void;
  openRepoDetail: (repoId: number) => void;
  dismissRepoDetail: () => void;
  updatePersonalNote: (repoId: number, note: string) => void;
  addCustomTag: (repoId: number, tag: string) => void;
  removeTag: (repoId: number, tag: string) => void;
  assignCollection: (repoId: number, collectionId: string | null) => void;
  createCollection: (
    name: string,
    iconName: string,
    assignToRepoId?: number | null,
  ) => void;
  renameCollection: (
    collectionId: string,
    newName: string,
    newIconName: string,
  ) => void;
  deleteCollection: (collectionId: string) => void;
  toggleBulkSelect: (repoId: number) => void;
  selectAllBulk: (repoIds: number[]) => void;
  clearBulkSelection: () => void;
  bulkAssignCollection: (collectionId: string | null) => void;
  bulkCreateCollectionAndAssign: (name: string, iconName: string) => void;
  bulkAddTag: (tag: string) => void;
  reanalyzeAllRepos: () => void;
  clearLocalCache: () => void;
  analyzeSingleRepo: (repoId: number) => void;
  startAutoOrganizeUntagged: () => void;
  cancelAutoOrganize: () => void;
  notifyMessage: (message: string) => void;
  updateGithubPat: (pat: string) => void;
  updateKeepUnstarredWithNotes: (keep: boolean) => void;
  updateAutoSyncEnabled: (enabled: boolean) => void;
  updateAiProvider: (provider: AiProviderType) => void;
  updateAiApiKey: (apiKey: string) => void;
  updateAiModelId: (modelId: string) => void;
  updateCustomBaseUrl: (baseUrl: string) => void;
  setThemeMode: (themeMode: ThemeMode) => void;
  testAiKey: () => void;
  testGitHubConnection: () => void;
  syncFromGitHub: (fromPullToRefresh?: boolean) => void;
  cancelSync: () => void;
  clearAllStarsForEmptyPreview: () => void;
  loadSampleStars: () => void;
  exportLibraryJson: () => string;
  importLibraryJson: (rawJson: string) => void;
  signInWithGoogle: () => void;
  syncCloudAccountNow: () => void;
  signOutFromGoogle: () => void;
}

export interface UseStarVaultViewModelReturn {
  uiState: StarVaultUiState;
  actions: StarVaultActions;
  toastMessage: string | null;
  dismissToast: () => void;
}

function filterAndSortRepos(
  repos: readonly StarredRepo[],
  query: string,
  filter: StarsFilter,
  sortOrder: SortOrder,
): StarredRepo[] {
  const trimmedQuery = query.trim().toLowerCase();

  const byFilter = repos.filter((repo) => {
    switch (filter.type) {
      case 'all':
        return true;
      case 'untagged':
        return getAllTags(repo).length === 0;
      case 'collection':
        return repo.collectionId === filter.id;
      case 'tag':
        return getAllTags(repo).some(
          (t) => t.toLowerCase() === filter.tag.toLowerCase(),
        );
    }
  });

  const byQuery =
    trimmedQuery.length === 0
      ? byFilter
      : byFilter.filter((repo) => {
          if (repo.fullName.toLowerCase().includes(trimmedQuery)) return true;
          if (repo.name.toLowerCase().includes(trimmedQuery)) return true;
          if (repo.owner.toLowerCase().includes(trimmedQuery)) return true;
          if (repo.description?.toLowerCase().includes(trimmedQuery)) return true;
          if (repo.aiSummary?.toLowerCase().includes(trimmedQuery)) return true;
          if (repo.language?.toLowerCase().includes(trimmedQuery)) return true;
          if (repo.personalNote.toLowerCase().includes(trimmedQuery)) return true;
          if (getAllTags(repo).some((t) => t.toLowerCase().includes(trimmedQuery)))
            return true;
          if (repo.githubTopics.some((t) => t.toLowerCase().includes(trimmedQuery)))
            return true;
          return false;
        });

  const sorted = [...byQuery];
  switch (sortOrder) {
    case 'RECENTLY_STARRED':
      sorted.sort((a, b) => a.starredOrderIndex - b.starredOrderIndex);
      break;
    case 'MOST_STARS':
      sorted.sort((a, b) => b.stargazersCount - a.stargazersCount);
      break;
    case 'ALPHABETICAL':
      sorted.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
      break;
  }
  return sorted;
}

function applyThemeToDocument(themeMode: ThemeMode | undefined): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!themeMode || themeMode === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', themeMode);
  }
}

export function useStarVaultViewModel(
  repositoryOverride?: StarVaultRepository,
): UseStarVaultViewModelReturn {
  const repository = useMemo(
    () => repositoryOverride ?? getDefaultStarVaultRepository(),
    [repositoryOverride],
  );

  const library = useSyncExternalStore(
    repository.subscribe,
    repository.getLibrary,
    repository.getLibrary,
  );
  const preferences = useSyncExternalStore(
    repository.subscribe,
    repository.getPreferences,
    repository.getPreferences,
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('LOCAL');
  const [activeFilter, setActiveFilter] = useState<StarsFilter>(() => StarsFilters.all());
  const [sortOrder, setSortOrder] = useState<SortOrder>('RECENTLY_STARRED');
  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [syncProgressCount, setSyncProgressCount] = useState(0);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectedUsername, setConnectedUsername] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [isTestingAiKey, setIsTestingAiKey] = useState(false);
  const [aiKeyStatusSuccess, setAiKeyStatusSuccess] = useState<string | null>(null);
  const [aiKeyStatusError, setAiKeyStatusError] = useState<string | null>(null);
  const [analyzingRepoId, setAnalyzingRepoId] = useState<number | null>(null);
  const [isOrganizingBatch, setIsOrganizingBatch] = useState(false);
  const [organizeCompletedCount, setOrganizeCompletedCount] = useState(0);
  const [organizeTotalCount, setOrganizeTotalCount] = useState(0);
  const [isAiSearching, setIsAiSearching] = useState(false);
  const [aiSearchResults, setAiSearchResults] = useState<AiSearchResultItem[] | null>(
    null,
  );
  const [selectedBulkRepoIds, setSelectedBulkRepoIds] = useState<Set<number>>(
    () => new Set(),
  );

  const [cloudUser, setCloudUser] = useState<CloudUserIdentity | null>(() =>
    repository.currentCloudUser(),
  );
  const [isGoogleAuthBusy, setIsGoogleAuthBusy] = useState(false);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [cloudLastSyncedLabel, setCloudLastSyncedLabel] = useState<string | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const syncAbortRef = useRef<AbortController | null>(null);
  const organizeAbortRef = useRef<AbortController | null>(null);
  const aiSearchAbortRef = useRef<AbortController | null>(null);
  const autoSyncActiveRef = useRef(false);
  const activeObservedUidRef = useRef<string | null>(null);

  // Refs for latest state inside callbacks without stale closures
  const stateRef = useRef({
    searchQuery,
    activeFilter,
    isSyncing,
    isTestingConnection,
    isTestingAiKey,
    analyzingRepoId,
    isOrganizingBatch,
    selectedBulkRepoIds,
    library,
    preferences,
  });
  stateRef.current = {
    searchQuery,
    activeFilter,
    isSyncing,
    isTestingConnection,
    isTestingAiKey,
    analyzingRepoId,
    isOrganizingBatch,
    selectedBulkRepoIds,
    library,
    preferences,
  };

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastMessage(null);
  }, []);

  const notifyMessage = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  // Apply themeMode to documentElement whenever it changes
  useEffect(() => {
    applyThemeToDocument(preferences.themeMode);
  }, [preferences.themeMode]);

  // Silent background delta sync helper (respects 15-min cooldown unless forced)
  const triggerSilentDeltaSync = useCallback(
    async (ignoreCooldown = false) => {
      await repository.reloadIfSyncTimestampChanged();
      const prefs = repository.currentPreferencesSnapshot();
      if (!prefs.autoSyncEnabled || !prefs.githubPat.trim()) return;

      const elapsedMs = Date.now() - prefs.lastSyncTimestamp;
      if (!ignoreCooldown && elapsedMs <= AUTO_SYNC_COOLDOWN_MS) return;
      if (autoSyncActiveRef.current || repository.isSyncCurrentlyRunning()) return;

      autoSyncActiveRef.current = true;
      try {
        const delta = await repository.deltaSyncFromGitHub();
        if (!delta.skipped && delta.addedRepoIds.length > 0 && prefs.aiApiKey.trim()) {
          await repository.autoOrganizeNewlyAdded(new Set(delta.addedRepoIds));
        }
      } catch {
        // Silent auto-sync never interrupts the user with error toasts
      } finally {
        autoSyncActiveRef.current = false;
      }
    },
    [repository],
  );

  // Mount + visibilitychange auto-sync (15-min cooldown)
  useEffect(() => {
    void triggerSilentDeltaSync(false);

    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerSilentDeltaSync(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [triggerSilentDeltaSync]);

  // Periodic 6-hour interval timer when autoSyncEnabled is on
  useEffect(() => {
    if (!preferences.autoSyncEnabled || !preferences.githubPat.trim()) return;
    const intervalId = setInterval(() => {
      void triggerSilentDeltaSync(true);
    }, PERIODIC_SYNC_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [preferences.autoSyncEnabled, preferences.githubPat, triggerSilentDeltaSync]);

  // Cleanup active controllers & timers on unmount
  useEffect(() => {
    return () => {
      syncAbortRef.current?.abort();
      organizeAbortRef.current?.abort();
      aiSearchAbortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // --- Derived UI State (matches StarVaultViewModel.kt 1:1) ---
  const uiState: StarVaultUiState = useMemo(() => {
    const filtered =
      searchMode === 'LOCAL'
        ? filterAndSortRepos(library.repos, searchQuery, activeFilter, sortOrder)
        : filterAndSortRepos(library.repos, '', activeFilter, sortOrder);

    const tagMap = new Map<string, number>();
    const lowerToCanonical = new Map<string, string>();
    for (const repo of library.repos) {
      for (const tag of getAllTags(repo)) {
        const lower = tag.toLowerCase();
        const canonical = lowerToCanonical.get(lower) ?? tag;
        if (!lowerToCanonical.has(lower)) {
          lowerToCanonical.set(lower, canonical);
        }
        tagMap.set(canonical, (tagMap.get(canonical) ?? 0) + 1);
      }
    }
    const sortedTags: Array<[string, number]> = [...tagMap.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].toLowerCase().localeCompare(b[0].toLowerCase());
    });

    const selectedRepo =
      selectedRepoId !== null
        ? (library.repos.find((r) => r.id === selectedRepoId) ?? null)
        : null;

    const unanalyzedCount = library.repos.filter((r) => !r.isAiAnalyzed).length;

    const repoById = new Map<number, StarredRepo>(library.repos.map((r) => [r.id, r]));
    const liveAiResults =
      aiSearchResults === null
        ? null
        : aiSearchResults
            .map((item) => {
              const fresh = repoById.get(item.repo.id);
              return fresh ? { ...item, repo: fresh } : null;
            })
            .filter((item): item is AiSearchResultItem => item !== null);

    const sanitizedBulkIds = new Set<number>();
    for (const id of selectedBulkRepoIds) {
      if (repoById.has(id)) {
        sanitizedBulkIds.add(id);
      }
    }

    return {
      allRepos: library.repos,
      filteredRepos: filtered,
      collections: library.collections,
      tagCounts: sortedTags,
      unanalyzedCount,
      preferences,
      hasRealSyncOccurred: library.hasRealSyncOccurred,
      lastSyncedAt: library.lastSyncedAt,
      searchQuery,
      searchMode,
      activeFilter,
      sortOrder,
      selectedRepo,
      isSyncing,
      isPullRefreshing,
      syncProgressCount,
      isTestingConnection,
      connectedUsername,
      connectionError,
      isTestingAiKey,
      aiKeyStatusSuccess,
      aiKeyStatusError,
      analyzingRepoId,
      isOrganizingBatch,
      organizeCompletedCount,
      organizeTotalCount,
      isAiSearching,
      aiSearchResults: liveAiResults,
      selectedBulkRepoIds: sanitizedBulkIds,
      isBulkSelectionActive: sanitizedBulkIds.size > 0,
      cloudUser,
      isGoogleAuthBusy,
      isCloudSyncing,
      cloudAuthError,
      cloudLastSyncedLabel,
    };
  }, [
    library,
    preferences,
    searchQuery,
    searchMode,
    activeFilter,
    sortOrder,
    selectedRepoId,
    isSyncing,
    isPullRefreshing,
    syncProgressCount,
    isTestingConnection,
    connectedUsername,
    connectionError,
    isTestingAiKey,
    aiKeyStatusSuccess,
    aiKeyStatusError,
    analyzingRepoId,
    isOrganizingBatch,
    organizeCompletedCount,
    organizeTotalCount,
    isAiSearching,
    aiSearchResults,
    selectedBulkRepoIds,
    cloudUser,
    isGoogleAuthBusy,
    isCloudSyncing,
    cloudAuthError,
    cloudLastSyncedLabel,
  ]);

  // --- Actions ---
  const onSearchQueryChange = useCallback((query: string) => {
    setSearchQuery(query);
    if (!query.trim()) {
      setAiSearchResults((prev) => (prev !== null ? null : prev));
    }
  }, []);

  const onSearchModeChange = useCallback((mode: SearchMode) => {
    setSearchMode(mode);
    if (mode === 'LOCAL') {
      aiSearchAbortRef.current?.abort();
      aiSearchAbortRef.current = null;
      setIsAiSearching(false);
      setAiSearchResults(null);
    }
  }, []);

  const submitAiSearch = useCallback(() => {
    const q = stateRef.current.searchQuery.trim();
    if (!q) {
      notifyMessage('Enter a natural-language question to search with AI');
      return;
    }
    if (!stateRef.current.preferences.aiApiKey.trim()) {
      notifyMessage('Add your AI API key in Settings to use AI Search');
      return;
    }

    aiSearchAbortRef.current?.abort();
    const controller = new AbortController();
    aiSearchAbortRef.current = controller;
    setIsAiSearching(true);

    void (async () => {
      try {
        const matches = await repository.performAiSearch(q, controller.signal);
        if (controller.signal.aborted) return;
        setAiSearchResults(matches);
        if (matches.length === 0) {
          notifyMessage('AI found no matching repositories');
        }
      } catch (err) {
        if (isAbortError(err)) return;
        notifyMessage(err instanceof Error ? err.message : 'AI search failed');
      } finally {
        if (aiSearchAbortRef.current === controller) {
          aiSearchAbortRef.current = null;
          setIsAiSearching(false);
        }
      }
    })();
  }, [notifyMessage, repository]);

  const clearAiSearch = useCallback(() => {
    aiSearchAbortRef.current?.abort();
    aiSearchAbortRef.current = null;
    setIsAiSearching(false);
    setAiSearchResults(null);
    setSearchQuery('');
  }, []);

  const onFilterChange = useCallback((filter: StarsFilter) => {
    setActiveFilter(filter);
  }, []);

  const onSortOrderChange = useCallback((order: SortOrder) => {
    setSortOrder(order);
  }, []);

  const clearSearchAndFilters = useCallback(() => {
    setSearchQuery('');
    setActiveFilter(StarsFilters.all());
    setAiSearchResults(null);
  }, []);

  const openRepoDetail = useCallback((repoId: number) => {
    setSelectedRepoId(repoId);
  }, []);

  const dismissRepoDetail = useCallback(() => {
    setSelectedRepoId(null);
  }, []);

  const updatePersonalNote = useCallback(
    (repoId: number, note: string) => {
      void repository.updatePersonalNote(repoId, note);
    },
    [repository],
  );

  const addCustomTag = useCallback(
    (repoId: number, tag: string) => {
      void repository.addCustomTag(repoId, tag);
    },
    [repository],
  );

  const removeTag = useCallback(
    (repoId: number, tag: string) => {
      void repository.removeTag(repoId, tag);
    },
    [repository],
  );

  const assignCollection = useCallback(
    (repoId: number, collectionId: string | null) => {
      void repository.assignCollection(repoId, collectionId);
    },
    [repository],
  );

  const createCollection = useCallback(
    (name: string, iconName: string, assignToRepoId: number | null = null) => {
      void (async () => {
        const created = await repository.createCollection(
          name,
          iconName,
          assignToRepoId,
        );
        if (created) {
          notifyMessage(`Created collection "${created.name}"`);
        }
      })();
    },
    [notifyMessage, repository],
  );

  const renameCollection = useCallback(
    (collectionId: string, newName: string, newIconName: string) => {
      void (async () => {
        await repository.renameCollection(collectionId, newName, newIconName);
        notifyMessage('Collection updated');
      })();
    },
    [notifyMessage, repository],
  );

  const deleteCollection = useCallback(
    (collectionId: string) => {
      void (async () => {
        if (
          isSameStarsFilter(
            stateRef.current.activeFilter,
            StarsFilters.collection(collectionId),
          )
        ) {
          setActiveFilter(StarsFilters.all());
        }
        await repository.deleteCollection(collectionId);
        notifyMessage('Collection deleted');
      })();
    },
    [notifyMessage, repository],
  );

  const toggleBulkSelect = useCallback((repoId: number) => {
    setSelectedBulkRepoIds((prev) => {
      const next = new Set(prev);
      if (next.has(repoId)) {
        next.delete(repoId);
      } else {
        next.add(repoId);
      }
      return next;
    });
  }, []);

  const selectAllBulk = useCallback((repoIds: number[]) => {
    setSelectedBulkRepoIds(new Set(repoIds));
  }, []);

  const clearBulkSelection = useCallback(() => {
    setSelectedBulkRepoIds(new Set());
  }, []);

  const bulkAssignCollection = useCallback(
    (collectionId: string | null) => {
      const ids = stateRef.current.selectedBulkRepoIds;
      if (ids.size === 0) return;
      const count = ids.size;
      const label =
        stateRef.current.library.collections.find((c) => c.id === collectionId)?.name ??
        'None';
      void (async () => {
        await repository.bulkAssignCollection(ids, collectionId);
        setSelectedBulkRepoIds(new Set());
        notifyMessage(`Moved ${count} ${count === 1 ? 'repo' : 'repos'} to ${label}`);
      })();
    },
    [notifyMessage, repository],
  );

  const bulkCreateCollectionAndAssign = useCallback(
    (name: string, iconName: string) => {
      const ids = stateRef.current.selectedBulkRepoIds;
      if (ids.size === 0 || !name.trim()) return;
      const count = ids.size;
      void (async () => {
        const created = await repository.createCollection(name, iconName);
        if (created) {
          await repository.bulkAssignCollection(ids, created.id);
          setSelectedBulkRepoIds(new Set());
          notifyMessage(
            `Moved ${count} ${count === 1 ? 'repo' : 'repos'} to ${created.name}`,
          );
        }
      })();
    },
    [notifyMessage, repository],
  );

  const bulkAddTag = useCallback(
    (tag: string) => {
      const ids = stateRef.current.selectedBulkRepoIds;
      const cleaned = tag.trim().replace(/^#/, '').trim();
      if (ids.size === 0 || !cleaned) return;
      const count = ids.size;
      void (async () => {
        await repository.bulkAddTag(ids, cleaned);
        setSelectedBulkRepoIds(new Set());
        notifyMessage(
          `Added #${cleaned} to ${count} ${count === 1 ? 'repo' : 'repos'}`,
        );
      })();
    },
    [notifyMessage, repository],
  );

  const startAutoOrganizeUntagged = useCallback(() => {
    if (stateRef.current.isOrganizingBatch) return;
    if (!stateRef.current.preferences.aiApiKey.trim()) {
      notifyMessage('Add your AI API key in Settings first');
      return;
    }
    const initialTotal = repository
      .getLibrary()
      .repos.filter((r) => !r.isAiAnalyzed).length;
    if (initialTotal === 0) {
      notifyMessage('All repositories are already organized');
      return;
    }

    const controller = new AbortController();
    organizeAbortRef.current = controller;
    setIsOrganizingBatch(true);
    setOrganizeCompletedCount(0);
    setOrganizeTotalCount(initialTotal);

    void (async () => {
      try {
        const summary = await repository.autoOrganizeUntagged(
          (completed, total) => {
            setOrganizeCompletedCount(completed);
            setOrganizeTotalCount(total);
          },
          controller.signal,
        );
        notifyMessage(
          `Organized ${summary.analyzedCount} of ${summary.totalAttempted} repositories`,
        );
      } catch (err) {
        if (isAbortError(err)) {
          notifyMessage('Paused — completed repos saved');
        } else {
          notifyMessage(
            err instanceof Error ? err.message : 'Auto-organize stopped with an error',
          );
        }
      } finally {
        if (organizeAbortRef.current === controller) {
          organizeAbortRef.current = null;
        }
        setIsOrganizingBatch(false);
      }
    })();
  }, [notifyMessage, repository]);

  const cancelAutoOrganize = useCallback(() => {
    organizeAbortRef.current?.abort();
    organizeAbortRef.current = null;
  }, []);

  const reanalyzeAllRepos = useCallback(() => {
    if (stateRef.current.isOrganizingBatch) return;
    if (!stateRef.current.preferences.aiApiKey.trim()) {
      notifyMessage('Add your AI API key in Settings first');
      return;
    }
    if (stateRef.current.library.repos.length === 0) {
      notifyMessage('No repositories to analyze');
      return;
    }
    void (async () => {
      await repository.resetAllAiAnalysisFlags();
      startAutoOrganizeUntagged();
    })();
  }, [notifyMessage, repository, startAutoOrganizeUntagged]);

  const clearLocalCache = useCallback(() => {
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
    organizeAbortRef.current?.abort();
    organizeAbortRef.current = null;
    aiSearchAbortRef.current?.abort();
    aiSearchAbortRef.current = null;
    setSelectedRepoId(null);
    setSelectedBulkRepoIds(new Set());
    setAiSearchResults(null);
    setSearchQuery('');
    setActiveFilter(StarsFilters.all());
    void (async () => {
      await repository.clearLocalCache();
      notifyMessage('Local cache cleared');
    })();
  }, [notifyMessage, repository]);

  const analyzeSingleRepo = useCallback(
    (repoId: number) => {
      if (stateRef.current.analyzingRepoId !== null) return;
      if (!stateRef.current.preferences.aiApiKey.trim()) {
        notifyMessage('Add your AI API key in Settings first');
        return;
      }
      setAnalyzingRepoId(repoId);
      void (async () => {
        try {
          const updated = await repository.analyzeSingleRepoWithAi(repoId);
          notifyMessage(`Analyzed ${updated.name}`);
        } catch (err) {
          if (!isAbortError(err)) {
            notifyMessage(err instanceof Error ? err.message : 'AI analysis failed');
          }
        } finally {
          setAnalyzingRepoId(null);
        }
      })();
    },
    [notifyMessage, repository],
  );

  const updateGithubPat = useCallback(
    (pat: string) => {
      setConnectedUsername(null);
      setConnectionError(null);
      void repository.updatePreferences((p) => ({ ...p, githubPat: pat }));
    },
    [repository],
  );

  const updateKeepUnstarredWithNotes = useCallback(
    (keep: boolean) => {
      void repository.updatePreferences((p) => ({
        ...p,
        keepUnstarredWithNotes: keep,
      }));
    },
    [repository],
  );

  const updateAutoSyncEnabled = useCallback(
    (enabled: boolean) => {
      void repository.updatePreferences((p) => ({ ...p, autoSyncEnabled: enabled }));
    },
    [repository],
  );

  const updateAiProvider = useCallback(
    (provider: AiProviderType) => {
      setAiKeyStatusSuccess(null);
      setAiKeyStatusError(null);
      void repository.updatePreferences((current) => {
        const lowerModel = current.aiModelId.toLowerCase();
        const isKnownDefault =
          !current.aiModelId.trim() ||
          AI_PROVIDER_LIST.some((m) => m.defaultModelId === current.aiModelId) ||
          (lowerModel.startsWith('gemini-') && provider === 'OPENAI_COMPATIBLE') ||
          (!lowerModel.startsWith('gemini') && provider === 'GEMINI');
        return {
          ...current,
          aiProvider: provider,
          aiModelId: isKnownDefault
            ? AI_PROVIDERS[provider].defaultModelId
            : current.aiModelId,
        };
      });
    },
    [repository],
  );

  const updateAiApiKey = useCallback(
    (apiKey: string) => {
      setAiKeyStatusSuccess(null);
      setAiKeyStatusError(null);
      void repository.updatePreferences((p) => ({ ...p, aiApiKey: apiKey }));
    },
    [repository],
  );

  const updateAiModelId = useCallback(
    (modelId: string) => {
      setAiKeyStatusSuccess(null);
      setAiKeyStatusError(null);
      void repository.updatePreferences((p) => ({ ...p, aiModelId: modelId }));
    },
    [repository],
  );

  const updateCustomBaseUrl = useCallback(
    (baseUrl: string) => {
      setAiKeyStatusSuccess(null);
      setAiKeyStatusError(null);
      void repository.updatePreferences((p) => ({ ...p, customBaseUrl: baseUrl }));
    },
    [repository],
  );

  const setThemeMode = useCallback(
    (themeMode: ThemeMode) => {
      applyThemeToDocument(themeMode);
      void repository.updatePreferences((p) => ({ ...p, themeMode }));
    },
    [repository],
  );

  const testAiKey = useCallback(() => {
    if (stateRef.current.isTestingAiKey) return;
    setIsTestingAiKey(true);
    setAiKeyStatusSuccess(null);
    setAiKeyStatusError(null);
    void (async () => {
      try {
        const reply = await repository.testAiKey();
        const okText = `AI key verified (${reply.slice(0, 40)})`;
        setAiKeyStatusSuccess(okText);
        notifyMessage(okText);
      } catch (err) {
        const errText = err instanceof Error ? err.message : 'AI key test failed';
        setAiKeyStatusError(errText);
        notifyMessage(errText);
      } finally {
        setIsTestingAiKey(false);
      }
    })();
  }, [notifyMessage, repository]);

  const testGitHubConnection = useCallback(() => {
    if (stateRef.current.isTestingConnection) return;
    setIsTestingConnection(true);
    setConnectionError(null);
    void (async () => {
      try {
        const username = await repository.testGitHubConnection();
        setConnectedUsername(username);
        setConnectionError(null);
        notifyMessage(`Connected to GitHub as @${username}`);
      } catch (err) {
        setConnectedUsername(null);
        const msg = err instanceof Error ? err.message : 'Connection test failed';
        setConnectionError(msg);
        notifyMessage(msg);
      } finally {
        setIsTestingConnection(false);
      }
    })();
  }, [notifyMessage, repository]);

  const syncFromGitHub = useCallback(
    (fromPullToRefresh = false) => {
      if (stateRef.current.isSyncing) return;
      const controller = new AbortController();
      syncAbortRef.current = controller;
      setIsSyncing(true);
      setIsPullRefreshing(fromPullToRefresh);
      setSyncProgressCount(0);

      void (async () => {
        try {
          const summary = await repository.syncFromGitHub((fetched) => {
            setSyncProgressCount(fetched);
          }, controller.signal);
          if (summary.skipped) {
            notifyMessage('Sync already in progress');
          } else {
            const message =
              summary.keptUnstarredCount > 0
                ? `Synced ${summary.syncedCount} stars (${summary.keptUnstarredCount} unstarred with notes kept)`
                : `Synced ${summary.syncedCount} starred repositories from GitHub`;
            notifyMessage(message);
          }
        } catch (err) {
          if (isAbortError(err)) {
            notifyMessage('Sync cancelled');
          } else {
            notifyMessage(err instanceof Error ? err.message : 'GitHub sync failed');
          }
        } finally {
          if (syncAbortRef.current === controller) {
            syncAbortRef.current = null;
          }
          setIsSyncing(false);
          setIsPullRefreshing(false);
        }
      })();
    },
    [notifyMessage, repository],
  );

  const cancelSync = useCallback(() => {
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
  }, []);

  const clearAllStarsForEmptyPreview = useCallback(() => {
    setSelectedRepoId(null);
    setAiSearchResults(null);
    void (async () => {
      await repository.clearAllReposForEmptyPreview();
      notifyMessage('Sample stars cleared');
    })();
  }, [notifyMessage, repository]);

  const loadSampleStars = useCallback(() => {
    void (async () => {
      await repository.loadSampleStars();
      notifyMessage('Loaded 5 sample starred repositories');
    })();
  }, [notifyMessage, repository]);

  const exportLibraryJson = useCallback(
    () => repository.exportLibraryJson(),
    [repository],
  );

  const importLibraryJson = useCallback(
    (rawJson: string) => {
      void (async () => {
        try {
          const count = await repository.importLibraryJson(rawJson);
          notifyMessage(`Restored ${count} repositories from backup`);
        } catch {
          notifyMessage('Invalid StarVault backup file');
        }
      })();
    },
    [notifyMessage, repository],
  );

  const formatCurrentTimeShort = useCallback(() => {
    try {
      return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch {
      return 'just now';
    }
  }, []);

  const firestoreCleanupRef = useRef<(() => void) | null>(null);

  // Firebase Auth & real-time Firestore sync effect
  useEffect(() => {
    let unsubPrefs: (() => void) | null = null;
    let unsubCols: (() => void) | null = null;
    let unsubMeta: (() => void) | null = null;
    let disposed = false;

    const cleanupFirestore = () => {
      unsubPrefs?.();
      unsubCols?.();
      unsubMeta?.();
      unsubPrefs = null;
      unsubCols = null;
      unsubMeta = null;
    };
    firestoreCleanupRef.current = cleanupFirestore;

    // Complete any pending signInWithRedirect flow
    const cloudInit = repository.cloudSync;
    if (cloudInit) {
      void cloudInit
        .consumeRedirectResult()
        .then((redirectUser) => {
          if (!disposed && redirectUser) {
            notifyMessage(
              `Signed in as ${redirectUser.email || redirectUser.displayName || 'Google user'}`,
            );
          }
        })
        .catch((err) => {
          if (!disposed) {
            const msg = err instanceof Error ? err.message : 'Google Sign-In failed';
            setCloudAuthError(msg);
            notifyMessage(msg);
          }
        });
    }

    const unsubAuth = repository.onAuthStateChange((user) => {
      if (disposed) return;
      if (!user) {
        activeObservedUidRef.current = null;
        cleanupFirestore();
        setCloudUser(null);
        setCloudLastSyncedLabel(null);
        setIsCloudSyncing(false);
        return;
      }

      setCloudUser(user);
      if (activeObservedUidRef.current === user.uid) return;
      activeObservedUidRef.current = user.uid;
      cleanupFirestore();

      const cloud = repository.cloudSync;
      if (!cloud) return;

      void (async () => {
        setIsCloudSyncing(true);
        try {
          await repository.syncWithCloud(user.uid);
          if (disposed || activeObservedUidRef.current !== user.uid) return;
          setCloudAuthError(null);
          setCloudLastSyncedLabel(formatCurrentTimeShort());
          const latestPrefs = repository.currentPreferencesSnapshot();
          const latestLib = repository.getLibrary();
          if (latestPrefs.githubPat.trim() && !latestLib.hasRealSyncOccurred) {
            syncFromGitHub(false);
          }
        } catch (err) {
          if (!disposed) {
            setCloudAuthError(
              err instanceof Error ? err.message : 'Cloud sync failed',
            );
          }
        } finally {
          if (!disposed) setIsCloudSyncing(false);
        }
      })();

      unsubPrefs = cloud.observePreferences(
        user.uid,
        (doc) => {
          void repository.applyRemotePreferences(doc).then(() => {
            setCloudLastSyncedLabel(formatCurrentTimeShort());
          });
        },
        (err) => {
          if (activeObservedUidRef.current === user.uid) {
            setCloudAuthError(err.message);
          }
        },
      );

      unsubCols = cloud.observeCollections(
        user.uid,
        (docs) => {
          void repository.applyRemoteCollections(docs).then(() => {
            setCloudLastSyncedLabel(formatCurrentTimeShort());
          });
        },
        (err) => {
          if (activeObservedUidRef.current === user.uid) {
            setCloudAuthError(err.message);
          }
        },
      );

      unsubMeta = cloud.observeRepoMeta(
        user.uid,
        (docs) => {
          void repository.applyRemoteRepoMeta(docs).then(() => {
            setCloudLastSyncedLabel(formatCurrentTimeShort());
          });
        },
        (err) => {
          if (activeObservedUidRef.current === user.uid) {
            setCloudAuthError(err.message);
          }
        },
      );
    });

    return () => {
      disposed = true;
      firestoreCleanupRef.current = null;
      cleanupFirestore();
      unsubAuth();
    };
  }, [formatCurrentTimeShort, notifyMessage, repository, syncFromGitHub]);

  const signInWithGoogle = useCallback(() => {
    const cloud = repository.cloudSync;
    if (!cloud) {
      notifyMessage('Cloud sync is not configured');
      return;
    }
    if (isGoogleAuthBusy) return;
    setIsGoogleAuthBusy(true);
    setCloudAuthError(null);
    void (async () => {
      try {
        const user = await cloud.signInWithGoogle();
        if (user) {
          notifyMessage(
            `Signed in as ${user.email || user.displayName || 'Google user'}`,
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Sign-In failed';
        setCloudAuthError(msg);
        notifyMessage(msg);
      } finally {
        setIsGoogleAuthBusy(false);
      }
    })();
  }, [isGoogleAuthBusy, notifyMessage, repository]);

  const syncCloudAccountNow = useCallback(() => {
    const user = cloudUser;
    if (!user) {
      notifyMessage('Sign in with Google first');
      return;
    }
    if (isCloudSyncing) return;
    setIsCloudSyncing(true);
    setCloudAuthError(null);
    void (async () => {
      try {
        const summary = await repository.syncWithCloud(user.uid);
        setCloudLastSyncedLabel(formatCurrentTimeShort());
        notifyMessage(
          `Account synced (${summary.mergedFolders} folders, ${summary.pushedCount} updates)`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Cloud sync failed';
        setCloudAuthError(msg);
        notifyMessage(msg);
      } finally {
        setIsCloudSyncing(false);
      }
    })();
  }, [cloudUser, formatCurrentTimeShort, isCloudSyncing, notifyMessage, repository]);

  const signOutFromGoogle = useCallback(() => {
    const cloud = repository.cloudSync;
    if (!cloud || isGoogleAuthBusy) return;
    setIsGoogleAuthBusy(true);
    // Detach Firestore listeners BEFORE signing out to avoid permission-denied race
    activeObservedUidRef.current = null;
    firestoreCleanupRef.current?.();
    void (async () => {
      try {
        await cloud.signOutFromGoogle();
        await repository.resetCloudSyncStateOnSignOut();
        setCloudAuthError(null);
        setCloudLastSyncedLabel(null);
        notifyMessage('Signed out of Google account');
      } catch (err) {
        notifyMessage(err instanceof Error ? err.message : 'Sign out failed');
      } finally {
        setIsGoogleAuthBusy(false);
      }
    })();
  }, [isGoogleAuthBusy, notifyMessage, repository]);

  const actions: StarVaultActions = useMemo(
    () => ({
      onSearchQueryChange,
      onSearchModeChange,
      submitAiSearch,
      clearAiSearch,
      onFilterChange,
      onSortOrderChange,
      clearSearchAndFilters,
      openRepoDetail,
      dismissRepoDetail,
      updatePersonalNote,
      addCustomTag,
      removeTag,
      assignCollection,
      createCollection,
      renameCollection,
      deleteCollection,
      toggleBulkSelect,
      selectAllBulk,
      clearBulkSelection,
      bulkAssignCollection,
      bulkCreateCollectionAndAssign,
      bulkAddTag,
      reanalyzeAllRepos,
      clearLocalCache,
      analyzeSingleRepo,
      startAutoOrganizeUntagged,
      cancelAutoOrganize,
      notifyMessage,
      updateGithubPat,
      updateKeepUnstarredWithNotes,
      updateAutoSyncEnabled,
      updateAiProvider,
      updateAiApiKey,
      updateAiModelId,
      updateCustomBaseUrl,
      setThemeMode,
      testAiKey,
      testGitHubConnection,
      syncFromGitHub,
      cancelSync,
      clearAllStarsForEmptyPreview,
      loadSampleStars,
      exportLibraryJson,
      importLibraryJson,
      signInWithGoogle,
      syncCloudAccountNow,
      signOutFromGoogle,
    }),
    [
      onSearchQueryChange,
      onSearchModeChange,
      submitAiSearch,
      clearAiSearch,
      onFilterChange,
      onSortOrderChange,
      clearSearchAndFilters,
      openRepoDetail,
      dismissRepoDetail,
      updatePersonalNote,
      addCustomTag,
      removeTag,
      assignCollection,
      createCollection,
      renameCollection,
      deleteCollection,
      toggleBulkSelect,
      selectAllBulk,
      clearBulkSelection,
      bulkAssignCollection,
      bulkCreateCollectionAndAssign,
      bulkAddTag,
      reanalyzeAllRepos,
      clearLocalCache,
      analyzeSingleRepo,
      startAutoOrganizeUntagged,
      cancelAutoOrganize,
      notifyMessage,
      updateGithubPat,
      updateKeepUnstarredWithNotes,
      updateAutoSyncEnabled,
      updateAiProvider,
      updateAiApiKey,
      updateAiModelId,
      updateCustomBaseUrl,
      setThemeMode,
      testAiKey,
      testGitHubConnection,
      syncFromGitHub,
      cancelSync,
      clearAllStarsForEmptyPreview,
      loadSampleStars,
      exportLibraryJson,
      importLibraryJson,
      signInWithGoogle,
      syncCloudAccountNow,
      signOutFromGoogle,
    ],
  );

  return {
    uiState,
    actions,
    toastMessage,
    dismissToast,
  };
}
