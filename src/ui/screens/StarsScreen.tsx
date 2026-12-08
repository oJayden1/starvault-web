import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  RefreshCw,
  Search,
  SearchX,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  SEARCH_MODE_META,
  SORT_ORDER_LIST,
  SORT_ORDER_META,
  StarsFilters,
  isSameStarsFilter,
  type SearchMode,
  type SortOrder,
  type StarsFilter,
} from '../../data/model/models';
import type { StarVaultUiState } from '../../state/useStarVaultViewModel';
import {
  BulkCollectionPickerDialog,
  BulkSelectionActionBar,
  BulkTagPickerDialog,
} from '../components/BulkAssignComponents';
import { CollectionIcon } from '../components/LanguageBadge';
import { RepoCard } from '../components/RepoCard';
import './screens.css';

interface StarsScreenProps {
  uiState: StarVaultUiState;
  onSearchQueryChange: (query: string) => void;
  onSearchModeChange: (mode: SearchMode) => void;
  onSubmitAiSearch: () => void;
  onClearAiSearch: () => void;
  onFilterChange: (filter: StarsFilter) => void;
  onSortOrderChange: (order: SortOrder) => void;
  onClearFilters: () => void;
  onRepoClick: (repoId: number) => void;
  onToggleBulkSelect: (repoId: number) => void;
  onSelectAllBulk: (repoIds: number[]) => void;
  onClearBulkSelection: () => void;
  onBulkAssignCollection: (collectionId: string | null) => void;
  onBulkCreateCollectionAndAssign: (name: string, iconName: string) => void;
  onBulkAddTag: (tag: string) => void;
  onAutoOrganizeUntagged: () => void;
  onManualSync: () => void;
  onNavigateToSettings: () => void;
  onLoadSampleStars: () => void;
}

export const StarsScreen: React.FC<StarsScreenProps> = ({
  uiState,
  onSearchQueryChange,
  onSearchModeChange,
  onSubmitAiSearch,
  onClearAiSearch,
  onFilterChange,
  onSortOrderChange,
  onClearFilters,
  onRepoClick,
  onToggleBulkSelect,
  onSelectAllBulk,
  onClearBulkSelection,
  onBulkAssignCollection,
  onBulkCreateCollectionAndAssign,
  onBulkAddTag,
  onAutoOrganizeUntagged,
  onManualSync,
  onNavigateToSettings,
  onLoadSampleStars,
}) => {
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [showBulkCollectionDialog, setShowBulkCollectionDialog] = useState(false);
  const [showBulkTagDialog, setShowBulkTagDialog] = useState(false);
  const sortDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!uiState.isBulkSelectionActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showBulkCollectionDialog && !showBulkTagDialog) {
        onClearBulkSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    uiState.isBulkSelectionActive,
    showBulkCollectionDialog,
    showBulkTagDialog,
    onClearBulkSelection,
  ]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (
        sortDropdownRef.current &&
        !sortDropdownRef.current.contains(e.target as Node)
      ) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [sortMenuOpen]);

  const visibleIds = useMemo(() => {
    if (uiState.aiSearchResults !== null) {
      return uiState.aiSearchResults.map((item) => item.repo.id);
    }
    return uiState.filteredRepos.map((repo) => repo.id);
  }, [uiState.aiSearchResults, uiState.filteredRepos]);

  const isAiMode = uiState.searchMode === 'AI';
  const showingAiResults = uiState.aiSearchResults !== null;

  return (
    <div className="sv-screen-container">
      {/* Top Docked Search Bar + Bulk Selection Bar */}
      <div className="sv-stars-top">
        <div className="sv-search-bar">
          <span
            className={`sv-search-leading-icon ${isAiMode ? 'is-ai' : ''}`}
            aria-hidden="true"
          >
            {isAiMode ? <Sparkles size={20} /> : <Search size={20} />}
          </span>

          <input
            type="text"
            className="sv-search-input"
            value={uiState.searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && isAiMode) {
                e.preventDefault();
                onSubmitAiSearch();
              }
            }}
            placeholder={
              isAiMode
                ? 'Ask AI across your stars…'
                : 'Search stars, tags, notes…'
            }
            aria-label={isAiMode ? 'AI search query' : 'Search stars'}
            data-testid="stars_search_input"
          />

          {isAiMode && uiState.searchQuery.trim().length > 0 ? (
            <button
              type="button"
              className="sv-icon-btn sv-search-action-btn is-primary"
              onClick={onSubmitAiSearch}
              disabled={uiState.isAiSearching}
              aria-label="Run AI search"
              title="Run AI search"
              data-testid="submit_ai_search_button"
            >
              <Send size={18} aria-hidden="true" />
            </button>
          ) : uiState.searchQuery.length > 0 ? (
            <button
              type="button"
              className="sv-icon-btn sv-search-action-btn"
              onClick={() => onSearchQueryChange('')}
              aria-label="Clear search"
              title="Clear search"
              data-testid="clear_search_button"
            >
              <X size={18} aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            className="sv-icon-btn sv-search-action-btn"
            onClick={onManualSync}
            disabled={uiState.isSyncing}
            aria-label="Sync stars from GitHub"
            title="Sync stars from GitHub"
            data-testid="manual_sync_button"
          >
            <RefreshCw
              size={18}
              className={uiState.isSyncing ? 'sv-spin' : undefined}
              aria-hidden="true"
            />
          </button>

          <div
            className="sv-search-mode-switch"
            role="tablist"
            aria-label="Search mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={uiState.searchMode === 'LOCAL'}
              className={`sv-search-mode-pill ${
                uiState.searchMode === 'LOCAL' ? 'is-selected' : ''
              }`}
              onClick={() => onSearchModeChange('LOCAL')}
              data-testid="search_mode_local"
            >
              {SEARCH_MODE_META.LOCAL.label}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={uiState.searchMode === 'AI'}
              className={`sv-search-mode-pill ${
                uiState.searchMode === 'AI' ? 'is-selected' : ''
              }`}
              onClick={() => onSearchModeChange('AI')}
              data-testid="search_mode_ai"
            >
              {SEARCH_MODE_META.AI.label}
            </button>
          </div>
        </div>

        {uiState.isBulkSelectionActive && (
          <BulkSelectionActionBar
            selectedCount={uiState.selectedBulkRepoIds.size}
            onClearSelection={onClearBulkSelection}
            onSelectAll={() => onSelectAllBulk(visibleIds)}
            onOpenCollectionPicker={() => setShowBulkCollectionDialog(true)}
            onOpenTagPicker={() => setShowBulkTagDialog(true)}
          />
        )}
      </div>

      {/* Filter Chips Strip or AI Results Header */}
      {!showingAiResults ? (
        <div className="sv-filter-bar" role="toolbar" aria-label="Filter and sort">
          <div className="sv-dropdown-anchor" ref={sortDropdownRef}>
            <button
              type="button"
              className="sv-chip"
              onClick={() => setSortMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={sortMenuOpen}
              data-testid="sort_chip"
            >
              <ArrowUpDown size={15} aria-hidden="true" />
              <span>{SORT_ORDER_META[uiState.sortOrder].shortLabel}</span>
            </button>

            {sortMenuOpen && (
              <div className="sv-dropdown-menu" role="menu">
                {SORT_ORDER_LIST.map((order) => (
                  <button
                    key={order.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={uiState.sortOrder === order.value}
                    className="sv-dropdown-item"
                    onClick={() => {
                      onSortOrderChange(order.value);
                      setSortMenuOpen(false);
                    }}
                  >
                    <span style={{ width: 18, display: 'inline-flex' }}>
                      {uiState.sortOrder === order.value && (
                        <Check size={16} aria-hidden="true" />
                      )}
                    </span>
                    <span>{order.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="sv-filter-strip">

          <button
            type="button"
            className={`sv-chip ${
              isSameStarsFilter(uiState.activeFilter, StarsFilters.all())
                ? 'is-selected'
                : ''
            }`}
            onClick={() => onFilterChange(StarsFilters.all())}
            data-testid="filter_chip_all"
          >
            All
          </button>

          <button
            type="button"
            className={`sv-chip ${
              isSameStarsFilter(uiState.activeFilter, StarsFilters.untagged())
                ? 'is-selected'
                : ''
            }`}
            onClick={() => onFilterChange(StarsFilters.untagged())}
            data-testid="filter_chip_untagged"
          >
            Untagged
          </button>

          {uiState.collections.map((collection) => {
            const selected = isSameStarsFilter(
              uiState.activeFilter,
              StarsFilters.collection(collection.id),
            );
            return (
              <button
                key={collection.id}
                type="button"
                className={`sv-chip ${selected ? 'is-selected' : ''}`}
                onClick={() =>
                  onFilterChange(
                    selected
                      ? StarsFilters.all()
                      : StarsFilters.collection(collection.id),
                  )
                }
                data-testid={`filter_chip_col_${collection.id}`}
              >
                <CollectionIcon iconName={collection.iconName} size={15} />
                <span>{collection.name}</span>
              </button>
            );
          })}

          {uiState.tagCounts.map(([tag]) => {
            const selected = isSameStarsFilter(
              uiState.activeFilter,
              StarsFilters.tag(tag),
            );
            return (
              <button
                key={tag}
                type="button"
                className={`sv-chip ${selected ? 'is-selected' : ''}`}
                onClick={() =>
                  onFilterChange(
                    selected ? StarsFilters.all() : StarsFilters.tag(tag),
                  )
                }
                data-testid={`filter_chip_tag_${tag}`}
              >
                #{tag}
              </button>
            );
          })}
          </div>
        </div>
      ) : (
        <div className="sv-ai-results-header">
          <span className="type-label-large sv-ai-results-label">
            AI Search • {uiState.aiSearchResults?.length ?? 0}{' '}
            {(uiState.aiSearchResults?.length ?? 0) === 1 ? 'match' : 'matches'}
          </span>

          <button
            type="button"
            className="sv-chip"
            onClick={onClearAiSearch}
            data-testid="clear_ai_search_chip"
          >
            <X size={15} aria-hidden="true" />
            <span>Clear AI Search</span>
          </button>
        </div>
      )}

      {/* AI Searching Indicator */}
      {uiState.isAiSearching && (
        <div
          className="sv-ai-searching-card"
          data-testid="ai_searching_indicator"
          role="status"
        >
          <div className="sv-ai-searching-row">
            <Sparkles size={18} aria-hidden="true" />
            <span className="type-body-medium">Searching your stars with AI…</span>
          </div>
          <div className="sv-linear-progress">
            <div className="sv-linear-progress-bar is-indeterminate" />
          </div>
        </div>
      )}

      {/* Main Feed or Empty States */}
      {uiState.allRepos.length === 0 ? (
        <div className="sv-empty-state">
          <img
            src={`${import.meta.env.BASE_URL}images/img_empty_vault.jpg`}
            alt="Empty star vault illustration"
            className="sv-empty-image"
          />
          <h2 className="type-headline-small">No stars synced yet</h2>
          <p className="type-body-medium sv-empty-subtitle">
            Add your GitHub token in Settings to sync your starred repositories.
          </p>
          <div className="sv-empty-actions">
            <button
              type="button"
              className="sv-btn sv-btn-tonal"
              onClick={onNavigateToSettings}
              data-testid="empty_open_settings_button"
            >
              Open Settings
            </button>
            <button
              type="button"
              className="sv-btn sv-btn-text"
              onClick={onLoadSampleStars}
              data-testid="empty_load_samples_button"
            >
              Load Sample Stars
            </button>
          </div>
        </div>
      ) : uiState.aiSearchResults !== null ? (
        uiState.aiSearchResults.length === 0 ? (
          <div className="sv-empty-state">
            <span className="sv-empty-icon-circle is-primary" aria-hidden="true">
              <Sparkles size={28} />
            </span>
            <h2 className="type-title-large">No semantic matches found</h2>
            <p className="type-body-medium sv-empty-subtitle">
              Try rephrasing your query or clear AI Search to browse all stars.
            </p>
            <div className="sv-empty-actions">
              <button
                type="button"
                className="sv-btn sv-btn-tonal"
                onClick={onClearAiSearch}
                data-testid="empty_clear_ai_search_button"
              >
                Clear AI Search
              </button>
            </div>
          </div>
        ) : (
          <div
            className="sv-repo-feed"
            data-testid="ai_search_results_list"
          >
            {uiState.aiSearchResults.map((match) => {
              const isSelected = uiState.selectedBulkRepoIds.has(match.repo.id);
              return (
                <RepoCard
                  key={match.repo.id}
                  repo={match.repo}
                  isSelected={isSelected}
                  isBulkMode={uiState.isBulkSelectionActive}
                  aiMatchReason={match.reason}
                  onClick={() => {
                    if (uiState.isBulkSelectionActive) {
                      onToggleBulkSelect(match.repo.id);
                    } else {
                      onRepoClick(match.repo.id);
                    }
                  }}
                  onLongClick={() => onToggleBulkSelect(match.repo.id)}
                />
              );
            })}
          </div>
        )
      ) : uiState.filteredRepos.length === 0 ? (
        <div className="sv-empty-state">
          <span className="sv-empty-icon-circle" aria-hidden="true">
            <SearchX size={28} />
          </span>
          <h2 className="type-title-large">No matching stars</h2>
          <p className="type-body-medium sv-empty-subtitle">
            Try a different keyword or clear active filters.
          </p>
          <div className="sv-empty-actions">
            <button
              type="button"
              className="sv-btn sv-btn-tonal"
              onClick={onClearFilters}
              data-testid="clear_filters_button"
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : (
        <div className="sv-repo-feed" data-testid="stars_repo_list">
          {!uiState.hasRealSyncOccurred && (
            <div className="sv-banner-card is-preview">
              <span className="type-body-small" style={{ fontWeight: 500 }}>
                Previewing {uiState.allRepos.length} sample stars
              </span>
              <button
                type="button"
                className="sv-banner-link type-label-medium"
                onClick={onNavigateToSettings}
              >
                Connect GitHub
              </button>
            </div>
          )}

          {uiState.unanalyzedCount > 0 && !uiState.isOrganizingBatch && (
            <div className="sv-banner-card is-organize">
              <div className="sv-banner-left">
                <Sparkles size={18} aria-hidden="true" />
                <span className="type-body-small" style={{ fontWeight: 500 }}>
                  {uiState.unanalyzedCount} unorganized{' '}
                  {uiState.unanalyzedCount === 1 ? 'star' : 'stars'}
                </span>
              </div>
              <button
                type="button"
                className="sv-btn sv-btn-tonal"
                style={{ minHeight: 34, padding: '0 12px' }}
                onClick={onAutoOrganizeUntagged}
                data-testid="auto_organize_untagged_button"
              >
                <span className="type-label-medium">Auto-Organize Untagged</span>
              </button>
            </div>
          )}

          {uiState.filteredRepos.map((repo) => {
            const isSelected = uiState.selectedBulkRepoIds.has(repo.id);
            return (
              <RepoCard
                key={repo.id}
                repo={repo}
                isSelected={isSelected}
                isBulkMode={uiState.isBulkSelectionActive}
                onClick={() => {
                  if (uiState.isBulkSelectionActive) {
                    onToggleBulkSelect(repo.id);
                  } else {
                    onRepoClick(repo.id);
                  }
                }}
                onLongClick={() => onToggleBulkSelect(repo.id)}
              />
            );
          })}
        </div>
      )}

      {showBulkCollectionDialog && (
        <BulkCollectionPickerDialog
          selectedCount={uiState.selectedBulkRepoIds.size}
          collections={uiState.collections}
          onDismiss={() => setShowBulkCollectionDialog(false)}
          onSelectCollection={(colId) => {
            setShowBulkCollectionDialog(false);
            onBulkAssignCollection(colId);
          }}
          onCreateAndAssign={(name, icon) => {
            setShowBulkCollectionDialog(false);
            onBulkCreateCollectionAndAssign(name, icon);
          }}
        />
      )}

      {showBulkTagDialog && (
        <BulkTagPickerDialog
          selectedCount={uiState.selectedBulkRepoIds.size}
          existingTags={uiState.tagCounts.map(([tag]) => tag)}
          onDismiss={() => setShowBulkTagDialog(false)}
          onApplyTag={(tag) => {
            setShowBulkTagDialog(false);
            onBulkAddTag(tag);
          }}
        />
      )}
    </div>
  );
};
