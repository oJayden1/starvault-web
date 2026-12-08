import React, { useState } from 'react';
import {
  Folder,
  FolderHeart,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  Sparkles,
  Star,
  Sun,
} from 'lucide-react';
import type { ThemeMode } from '../data/model/models';
import { useStarVaultViewModel } from '../state/useStarVaultViewModel';
import { RepoDetailSheet } from './components/RepoDetailSheet';
import { CollectionsScreen } from './screens/CollectionsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { StarsScreen } from './screens/StarsScreen';
import './StarVaultApp.css';

type VaultTabId = 'stars' | 'collections' | 'settings';

interface VaultTab {
  id: VaultTabId;
  label: string;
  testTag: string;
  renderIcon: (selected: boolean) => React.ReactNode;
}

const VAULT_TABS: readonly VaultTab[] = [
  {
    id: 'stars',
    label: 'Stars',
    testTag: 'nav_tab_stars',
    renderIcon: (selected) => (
      <Star
        size={22}
        fill={selected ? 'currentColor' : 'none'}
        aria-hidden="true"
      />
    ),
  },
  {
    id: 'collections',
    label: 'Collections',
    testTag: 'nav_tab_collections',
    renderIcon: (selected) =>
      selected ? (
        <FolderHeart size={22} aria-hidden="true" />
      ) : (
        <Folder size={22} aria-hidden="true" />
      ),
  },
  {
    id: 'settings',
    label: 'Settings',
    testTag: 'nav_tab_settings',
    renderIcon: () => <Settings size={22} aria-hidden="true" />,
  },
];

function nextThemeMode(current: ThemeMode): ThemeMode {
  if (current === 'system') return 'light';
  if (current === 'light') return 'dark';
  return 'system';
}

function themeLabel(mode: ThemeMode): string {
  if (mode === 'light') return 'Light';
  if (mode === 'dark') return 'Dark';
  return 'Auto';
}

export const StarVaultApp: React.FC = () => {
  const { uiState, actions, toastMessage, dismissToast } =
    useStarVaultViewModel();
  const [activeTab, setActiveTab] = useState<VaultTabId>('stars');

  const currentTheme: ThemeMode = uiState.preferences.themeMode ?? 'system';

  return (
    <div className="sv-shell">
      {/* Desktop / Tablet NavigationRail (>= 600px) */}
      <nav className="sv-nav-rail" aria-label="Primary navigation">
        <div className="sv-nav-rail-top">
          <div className="sv-rail-brand" title="StarVault">
            <img src={`${import.meta.env.BASE_URL}images/ic_launcher.png`} alt="StarVault" />
          </div>

          <div className="sv-nav-rail-items">
            {VAULT_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`sv-nav-rail-item ${selected ? 'is-selected' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={selected ? 'page' : undefined}
                  data-testid={tab.testTag}
                >
                  <span className="sv-nav-indicator">
                    {tab.renderIcon(selected)}
                  </span>
                  <span className="sv-nav-label">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          className="sv-rail-theme-btn"
          onClick={() => actions.setThemeMode(nextThemeMode(currentTheme))}
          aria-label={`Theme: ${themeLabel(currentTheme)}. Click to switch theme`}
          title={`Theme: ${themeLabel(currentTheme)} (click to cycle)`}
          data-testid="rail_theme_toggle"
        >
          {currentTheme === 'light' ? (
            <Sun size={18} aria-hidden="true" />
          ) : currentTheme === 'dark' ? (
            <Moon size={18} aria-hidden="true" />
          ) : (
            <Monitor size={18} aria-hidden="true" />
          )}
          <span>{themeLabel(currentTheme)}</span>
        </button>
      </nav>

      {/* Main Content Column */}
      <div className="sv-main-column">
        {/* Non-blocking top Sync progress banner */}
        {uiState.isSyncing && (
          <SyncProgressBanner
            fetchedCount={uiState.syncProgressCount}
            onCancel={actions.cancelSync}
          />
        )}

        {/* Non-blocking top AI batch organization progress banner */}
        {uiState.isOrganizingBatch && (
          <OrganizeProgressBanner
            completedCount={uiState.organizeCompletedCount}
            totalCount={uiState.organizeTotalCount}
            onCancel={actions.cancelAutoOrganize}
          />
        )}

        <main className="sv-content-area">
          {activeTab === 'stars' && (
            <StarsScreen
              uiState={uiState}
              onSearchQueryChange={actions.onSearchQueryChange}
              onSearchModeChange={actions.onSearchModeChange}
              onSubmitAiSearch={actions.submitAiSearch}
              onClearAiSearch={actions.clearAiSearch}
              onFilterChange={actions.onFilterChange}
              onSortOrderChange={actions.onSortOrderChange}
              onClearFilters={actions.clearSearchAndFilters}
              onRepoClick={actions.openRepoDetail}
              onToggleBulkSelect={actions.toggleBulkSelect}
              onSelectAllBulk={actions.selectAllBulk}
              onClearBulkSelection={actions.clearBulkSelection}
              onBulkAssignCollection={actions.bulkAssignCollection}
              onBulkCreateCollectionAndAssign={
                actions.bulkCreateCollectionAndAssign
              }
              onBulkAddTag={actions.bulkAddTag}
              onAutoOrganizeUntagged={actions.startAutoOrganizeUntagged}
              onManualSync={() => actions.syncFromGitHub(true)}
              onNavigateToSettings={() => setActiveTab('settings')}
              onLoadSampleStars={actions.loadSampleStars}
            />
          )}

          {activeTab === 'collections' && (
            <CollectionsScreen
              uiState={uiState}
              onCreateCollection={(name, icon) =>
                actions.createCollection(name, icon)
              }
              onRenameCollection={actions.renameCollection}
              onDeleteCollection={actions.deleteCollection}
              onRepoClick={actions.openRepoDetail}
              onToggleBulkSelect={actions.toggleBulkSelect}
              onSelectAllBulk={actions.selectAllBulk}
              onClearBulkSelection={actions.clearBulkSelection}
              onBulkAssignCollection={actions.bulkAssignCollection}
              onBulkCreateCollectionAndAssign={
                actions.bulkCreateCollectionAndAssign
              }
              onBulkAddTag={actions.bulkAddTag}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsScreen
              uiState={uiState}
              onThemeModeChange={actions.setThemeMode}
              onGithubPatChange={actions.updateGithubPat}
              onTestConnection={actions.testGitHubConnection}
              onSyncGitHub={() => actions.syncFromGitHub(false)}
              onCancelSync={actions.cancelSync}
              onGoogleSignIn={actions.signInWithGoogle}
              onCloudSyncNow={actions.syncCloudAccountNow}
              onGoogleSignOut={actions.signOutFromGoogle}
              onAutoSyncEnabledChange={actions.updateAutoSyncEnabled}
              onKeepUnstarredWithNotesChange={
                actions.updateKeepUnstarredWithNotes
              }
              onAiProviderChange={actions.updateAiProvider}
              onAiApiKeyChange={actions.updateAiApiKey}
              onTestAiKey={actions.testAiKey}
              onAiModelIdChange={actions.updateAiModelId}
              onCustomBaseUrlChange={actions.updateCustomBaseUrl}
              onReanalyzeAllRepos={actions.reanalyzeAllRepos}
              onClearLocalCache={actions.clearLocalCache}
              onLoadSampleStars={actions.loadSampleStars}
              onExportJson={actions.exportLibraryJson}
              onImportJson={actions.importLibraryJson}
              onNotify={actions.notifyMessage}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom NavigationBar (< 600px) */}
      <nav className="sv-nav-bar" aria-label="Bottom navigation">
        {VAULT_TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className={`sv-nav-bar-item ${selected ? 'is-selected' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={selected ? 'page' : undefined}
              data-testid={`${tab.testTag}_mobile`}
            >
              <span className="sv-nav-indicator">{tab.renderIcon(selected)}</span>
              <span className="sv-nav-label">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Repo Detail Modal Sheet */}
      {uiState.selectedRepo && (
        <RepoDetailSheet
          repo={uiState.selectedRepo}
          collections={uiState.collections}
          isAnalyzing={uiState.analyzingRepoId === uiState.selectedRepo.id}
          onDismiss={actions.dismissRepoDetail}
          onNoteChange={(note) =>
            actions.updatePersonalNote(uiState.selectedRepo!.id, note)
          }
          onAddTag={(tag) =>
            actions.addCustomTag(uiState.selectedRepo!.id, tag)
          }
          onRemoveTag={(tag) =>
            actions.removeTag(uiState.selectedRepo!.id, tag)
          }
          onAssignCollection={(colId) =>
            actions.assignCollection(uiState.selectedRepo!.id, colId)
          }
          onCreateCollectionAndAssign={(name, icon) =>
            actions.createCollection(name, icon, uiState.selectedRepo!.id)
          }
          onAnalyzeWithAi={() =>
            actions.analyzeSingleRepo(uiState.selectedRepo!.id)
          }
          onNotify={actions.notifyMessage}
        />
      )}

      {/* Snackbar Toast */}
      {toastMessage && (
        <div className="sv-snackbar-host" role="status" aria-live="polite">
          <div className="sv-snackbar">
            <span className="type-body-medium">{toastMessage}</span>
            <button
              type="button"
              className="sv-snackbar-dismiss type-label-large"
              onClick={dismissToast}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

interface SyncProgressBannerProps {
  fetchedCount: number;
  onCancel: () => void;
}

const SyncProgressBanner: React.FC<SyncProgressBannerProps> = ({
  fetchedCount,
  onCancel,
}) => {
  return (
    <div
      className="sv-progress-banner is-sync"
      data-testid="sync_progress_banner"
      role="status"
    >
      <div className="sv-progress-banner-row">
        <div className="sv-progress-banner-left">
          <RefreshCw size={17} className="sv-spin" aria-hidden="true" />
          <span className="type-label-large">
            {fetchedCount > 0
              ? `Syncing stars... ${fetchedCount} fetched`
              : 'Syncing stars...'}
          </span>
        </div>
        <button
          type="button"
          className="sv-btn sv-btn-text sv-progress-banner-cancel"
          onClick={onCancel}
          data-testid="cancel_sync_button"
        >
          Cancel
        </button>
      </div>
      <div className="sv-linear-progress">
        <div className="sv-linear-progress-bar is-indeterminate" />
      </div>
    </div>
  );
};

interface OrganizeProgressBannerProps {
  completedCount: number;
  totalCount: number;
  onCancel: () => void;
}

const OrganizeProgressBanner: React.FC<OrganizeProgressBannerProps> = ({
  completedCount,
  totalCount,
  onCancel,
}) => {
  const pct =
    totalCount > 0
      ? Math.max(0, Math.min(100, (completedCount / totalCount) * 100))
      : 0;

  return (
    <div
      className="sv-progress-banner is-organize"
      data-testid="organize_progress_banner"
      role="status"
    >
      <div className="sv-progress-banner-row">
        <div className="sv-progress-banner-left">
          <Sparkles size={17} aria-hidden="true" />
          <span className="type-label-large">
            Organizing {completedCount} / {totalCount} repos…
          </span>
        </div>
        <button
          type="button"
          className="sv-btn sv-btn-text sv-progress-banner-cancel"
          onClick={onCancel}
          data-testid="cancel_organize_button"
        >
          Pause
        </button>
      </div>
      <div className="sv-linear-progress">
        <div
          className="sv-linear-progress-bar"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

export default StarVaultApp;
