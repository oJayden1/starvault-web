import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserCircle,
  X,
} from 'lucide-react';
import {
  AI_PROVIDERS,
  AI_PROVIDER_LIST,
  geminiModelPresets,
  type AiProviderType,
  type ThemeMode,
} from '../../data/model/models';
import type { StarVaultUiState } from '../../state/useStarVaultViewModel';
import { formatIsoDateShort } from '../components/LanguageBadge';
import './screens.css';

interface SettingsScreenProps {
  uiState: StarVaultUiState;
  onThemeModeChange: (mode: ThemeMode) => void;
  onGoogleSignIn: () => void;
  onCloudSyncNow: () => void;
  onGoogleSignOut: () => void;
  onGithubPatChange: (pat: string) => void;
  onTestConnection: () => void;
  onSyncGitHub: () => void;
  onCancelSync: () => void;
  onAutoSyncEnabledChange: (enabled: boolean) => void;
  onKeepUnstarredWithNotesChange: (keep: boolean) => void;
  onAiProviderChange: (provider: AiProviderType) => void;
  onAiApiKeyChange: (key: string) => void;
  onTestAiKey: () => void;
  onAiModelIdChange: (modelId: string) => void;
  onCustomBaseUrlChange: (url: string) => void;
  onReanalyzeAllRepos: () => void;
  onClearLocalCache: () => void;
  onLoadSampleStars: () => void;
  onExportJson: () => string;
  onImportJson: (rawJson: string) => void;
  onNotify: (message: string) => void;
}

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemeMode;
  label: string;
  icon: React.FC<{ size?: number }>;
}> = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  uiState,
  onThemeModeChange,
  onGoogleSignIn,
  onCloudSyncNow,
  onGoogleSignOut,
  onGithubPatChange,
  onTestConnection,
  onSyncGitHub,
  onCancelSync,
  onAutoSyncEnabledChange,
  onKeepUnstarredWithNotesChange,
  onAiProviderChange,
  onAiApiKeyChange,
  onTestAiKey,
  onAiModelIdChange,
  onCustomBaseUrlChange,
  onReanalyzeAllRepos,
  onClearLocalCache,
  onLoadSampleStars,
  onExportJson,
  onImportJson,
  onNotify,
}) => {
  const prefs = uiState.preferences;
  const activeTheme: ThemeMode = prefs.themeMode ?? 'system';
  const providerMeta = AI_PROVIDERS[prefs.aiProvider];

  const [showGithubPat, setShowGithubPat] = useState(false);
  const [showAiKey, setShowAiKey] = useState(false);
  const [confirmClearCacheDialog, setConfirmClearCacheDialog] = useState(false);
  const [confirmReanalyzeDialog, setConfirmReanalyzeDialog] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!confirmClearCacheDialog && !confirmReanalyzeDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmClearCacheDialog(false);
        setConfirmReanalyzeDialog(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmClearCacheDialog, confirmReanalyzeDialog]);

  const statusText = (() => {
    if (uiState.hasRealSyncOccurred && uiState.lastSyncedAt) {
      return `Synced ${uiState.allRepos.length} stars • ${formatIsoDateShort(
        uiState.lastSyncedAt,
      )}`;
    }
    if (uiState.allRepos.length === 0) {
      return 'No stars synced yet';
    }
    return `Preview mode (${uiState.allRepos.length} sample stars)`;
  })();

  const handleExportDownload = () => {
    try {
      const payload = onExportJson();
      const blob = new Blob([payload], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'starvault-organization-backup.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      onNotify('Organization backup exported');
    } catch {
      onNotify('Failed to export backup');
    }
  };

  const handleImportFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      onImportJson(content);
    } catch {
      onNotify('Failed to read backup file');
    }
  };

  return (
    <div className="sv-screen-container">
      <div className="sv-settings-page">
        <header className="sv-page-header">
          <h1 className="type-headline-medium">Settings</h1>
          <p className="type-body-medium sv-text-muted">
            Account sync, GitHub token, BYOK AI model, and backups
          </p>
        </header>

        {/* 0. Cloud Account & Sync (Optional Google Sign-In) */}
        <section className="sv-settings-card">
          <div className="sv-settings-card-header">
            <Cloud size={20} className="sv-settings-card-icon" aria-hidden="true" />
            <h2 className="type-title-medium">Cloud Account &amp; Sync</h2>
          </div>

          {!uiState.cloudUser ? (
            <>
              <p className="type-body-small sv-text-muted">
                Sign in with Google to sync your GitHub token, AI keys, folders, tags,
                and personal notes across devices. Everything continues working locally if
                you stay signed out.
              </p>

              {uiState.cloudAuthError && (
                <div
                  className="sv-status-banner is-error"
                  data-testid="google_auth_error"
                >
                  <AlertCircle size={18} />
                  <span className="type-body-small">{uiState.cloudAuthError}</span>
                </div>
              )}

              <button
                type="button"
                className="sv-btn sv-btn-primary sv-btn-full"
                onClick={onGoogleSignIn}
                disabled={uiState.isGoogleAuthBusy}
                data-testid="google_sign_in_button"
              >
                {uiState.isGoogleAuthBusy ? (
                  <>
                    <Loader2 size={18} className="sv-spin" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <>
                    <UserCircle size={18} />
                    <span>Sign in with Google</span>
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              <div
                className="sv-status-banner is-success"
                data-testid="cloud_account_status"
              >
                <CheckCircle2 size={20} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span className="type-body-medium" style={{ fontWeight: 600 }}>
                    {uiState.cloudUser.displayName?.trim() || 'Google Account'}
                  </span>
                  {uiState.cloudUser.email && (
                    <span className="type-body-small">{uiState.cloudUser.email}</span>
                  )}
                  <span className="type-label-small">
                    {uiState.isCloudSyncing
                      ? 'Syncing private preferences & organization…'
                      : uiState.cloudLastSyncedLabel
                        ? `Synced • ${uiState.cloudLastSyncedLabel}`
                        : 'Private cross-device sync active'}
                  </span>
                </div>
              </div>

              {uiState.cloudAuthError && (
                <div
                  className="sv-status-banner is-error"
                  data-testid="google_auth_error"
                >
                  <AlertCircle size={18} />
                  <span className="type-body-small">{uiState.cloudAuthError}</span>
                </div>
              )}

              <div className="sv-btn-row">
                <button
                  type="button"
                  className="sv-btn sv-btn-tonal"
                  style={{ flex: 1 }}
                  onClick={onCloudSyncNow}
                  disabled={uiState.isCloudSyncing || uiState.isGoogleAuthBusy}
                  data-testid="cloud_sync_now_button"
                >
                  {uiState.isCloudSyncing ? (
                    <Loader2 size={16} className="sv-spin" />
                  ) : (
                    <Cloud size={18} />
                  )}
                  <span>Sync Account</span>
                </button>

                <button
                  type="button"
                  className="sv-btn sv-btn-outlined"
                  onClick={onGoogleSignOut}
                  disabled={uiState.isGoogleAuthBusy}
                  data-testid="google_sign_out_button"
                >
                  <LogOut size={18} />
                  <span>Sign Out</span>
                </button>
              </div>
            </>
          )}
        </section>

        {/* Appearance Section */}
        <section className="sv-settings-card">
          <div className="sv-settings-card-header">
            <Palette size={20} className="sv-settings-card-icon" aria-hidden="true" />
            <h2 className="type-title-medium">Appearance</h2>
          </div>

          <div
            className="sv-segmented-group"
            role="radiogroup"
            aria-label="Color theme"
          >
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = activeTheme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`sv-segmented-btn ${selected ? 'is-selected' : ''}`}
                  onClick={() => onThemeModeChange(opt.value)}
                  data-testid={`theme_mode_${opt.value}`}
                >
                  <Icon size={16} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 1. GitHub Sync Section */}
        <section className="sv-settings-card">
          <div className="sv-settings-card-header">
            <RefreshCw
              size={20}
              className="sv-settings-card-icon"
              aria-hidden="true"
            />
            <h2 className="type-title-medium">GitHub Sync</h2>
          </div>

          <div className="sv-input-action-row">
            <label className="sv-field-label" style={{ flex: 1 }}>
              <span className="type-label-medium sv-text-muted">GitHub PAT</span>
              <div className="sv-input-with-trailing">
                <input
                  type={showGithubPat ? 'text' : 'password'}
                  className="sv-input"
                  value={prefs.githubPat}
                  onChange={(e) => onGithubPatChange(e.target.value)}
                  placeholder="ghp_xxxxxxxxxxxx"
                  autoComplete="off"
                  data-testid="github_pat_input"
                />
                <button
                  type="button"
                  className="sv-icon-btn sv-input-trailing-btn"
                  onClick={() => setShowGithubPat((prev) => !prev)}
                  aria-label={showGithubPat ? 'Hide token' : 'Show token'}
                  data-testid="toggle_github_pat_visibility"
                >
                  {showGithubPat ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>

            <button
              type="button"
              className="sv-btn sv-btn-tonal"
              onClick={onTestConnection}
              disabled={
                uiState.isTestingConnection || prefs.githubPat.trim().length === 0
              }
              data-testid="test_connection_button"
            >
              {uiState.isTestingConnection ? (
                <Loader2 size={16} className="sv-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck size={18} aria-hidden="true" />
              )}
              <span>Test</span>
            </button>
          </div>

          {uiState.connectedUsername && (
            <StatusBanner
              text={`Connected as @${uiState.connectedUsername}`}
              isError={false}
              testId="connected_username_badge"
            />
          )}

          {uiState.connectionError && (
            <StatusBanner text={uiState.connectionError} isError={true} />
          )}

          <label className="sv-switch-row">
            <span className="sv-switch-copy">
              <span className="type-body-medium" style={{ fontWeight: 500 }}>
                Auto-sync stars
              </span>
              <span className="type-body-small sv-text-muted">
                Checks on launch and every 6 hours in the background
              </span>
            </span>
            <span className="sv-switch">
              <input
                type="checkbox"
                checked={prefs.autoSyncEnabled}
                onChange={(e) => onAutoSyncEnabledChange(e.target.checked)}
                data-testid="auto_sync_stars_switch"
              />
              <span className="sv-switch-track">
                <span className="sv-switch-thumb" />
              </span>
            </span>
          </label>

          <label className="sv-switch-row">
            <span className="sv-switch-copy">
              <span className="type-body-medium" style={{ fontWeight: 500 }}>
                Keep unstarred repos with notes
              </span>
              <span className="type-body-small sv-text-muted">
                Preserve repos you unstar on GitHub if they have personal notes
              </span>
            </span>
            <span className="sv-switch">
              <input
                type="checkbox"
                checked={prefs.keepUnstarredWithNotes}
                onChange={(e) =>
                  onKeepUnstarredWithNotesChange(e.target.checked)
                }
                data-testid="keep_unstarred_notes_switch"
              />
              <span className="sv-switch-track">
                <span className="sv-switch-thumb" />
              </span>
            </span>
          </label>

          <p className="type-body-small sv-text-muted">{statusText}</p>

          <div className="sv-settings-actions-row">
            {uiState.isSyncing ? (
              <button
                type="button"
                className="sv-btn sv-btn-tonal sv-btn-grow"
                onClick={onCancelSync}
                data-testid="settings_cancel_sync_button"
              >
                <X size={18} aria-hidden="true" />
                <span>Cancel ({uiState.syncProgressCount})</span>
              </button>
            ) : (
              <button
                type="button"
                className="sv-btn sv-btn-filled sv-btn-grow"
                onClick={onSyncGitHub}
                data-testid="sync_github_button"
              >
                <RefreshCw size={18} aria-hidden="true" />
                <span>Sync Stars</span>
              </button>
            )}

            {uiState.allRepos.length === 0 && (
              <button
                type="button"
                className="sv-btn sv-btn-outlined"
                onClick={onLoadSampleStars}
                data-testid="settings_load_samples_button"
              >
                <RotateCcw size={17} aria-hidden="true" />
                <span>Load Samples</span>
              </button>
            )}
          </div>
        </section>

        {/* 2. BYOK AI Provider & Model Config */}
        <section className="sv-settings-card">
          <div className="sv-settings-card-header">
            <Sparkles
              size={20}
              className="sv-settings-card-icon"
              aria-hidden="true"
            />
            <h2 className="type-title-medium">AI Configuration (BYOK)</h2>
          </div>

          <span className="type-label-medium sv-text-muted">Provider</span>

          <div
            className="sv-segmented-group"
            role="radiogroup"
            aria-label="AI Provider"
          >
            {AI_PROVIDER_LIST.map((provider) => {
              const selected = prefs.aiProvider === provider.type;
              return (
                <button
                  key={provider.type}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`sv-segmented-btn ${selected ? 'is-selected' : ''}`}
                  onClick={() => onAiProviderChange(provider.type)}
                  data-testid={`ai_provider_${provider.type.toLowerCase()}`}
                >
                  {selected && <Check size={16} aria-hidden="true" />}
                  <span>{provider.displayName}</span>
                </button>
              );
            })}
          </div>

          <div className="sv-input-action-row">
            <label className="sv-field-label" style={{ flex: 1 }}>
              <span className="type-label-medium sv-text-muted">
                {providerMeta.displayName} API Key
              </span>
              <div className="sv-input-with-trailing">
                <input
                  type={showAiKey ? 'text' : 'password'}
                  className="sv-input"
                  value={prefs.aiApiKey}
                  onChange={(e) => onAiApiKeyChange(e.target.value)}
                  placeholder="Stored locally in browser"
                  autoComplete="off"
                  data-testid="ai_api_key_input"
                />
                <button
                  type="button"
                  className="sv-icon-btn sv-input-trailing-btn"
                  onClick={() => setShowAiKey((prev) => !prev)}
                  aria-label={showAiKey ? 'Hide API key' : 'Show API key'}
                  data-testid="toggle_ai_key_visibility"
                >
                  {showAiKey ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>

            <button
              type="button"
              className="sv-btn sv-btn-tonal"
              onClick={onTestAiKey}
              disabled={
                uiState.isTestingAiKey || prefs.aiApiKey.trim().length === 0
              }
              data-testid="test_ai_key_button"
            >
              {uiState.isTestingAiKey ? (
                <Loader2 size={16} className="sv-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={17} aria-hidden="true" />
              )}
              <span>Test AI Key</span>
            </button>
          </div>

          {uiState.aiKeyStatusSuccess && (
            <StatusBanner
              text={uiState.aiKeyStatusSuccess}
              isError={false}
              testId="ai_key_status_success"
            />
          )}

          {uiState.aiKeyStatusError && (
            <StatusBanner
              text={uiState.aiKeyStatusError}
              isError={true}
              testId="ai_key_status_error"
            />
          )}

          {prefs.aiProvider === 'GEMINI' && (
            <>
              <span className="type-label-medium sv-text-muted">
                Model Presets
              </span>
              <div className="sv-preset-row">
                {geminiModelPresets.map((preset) => {
                  const selected =
                    prefs.aiModelId.toLowerCase() ===
                    preset.modelId.toLowerCase();
                  return (
                    <button
                      key={preset.modelId}
                      type="button"
                      className={`sv-chip ${selected ? 'is-selected' : ''}`}
                      onClick={() => onAiModelIdChange(preset.modelId)}
                      data-testid={`preset_${preset.modelId}`}
                    >
                      {preset.modelId} ({preset.badge})
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <label className="sv-field-label">
            <span className="type-label-medium sv-text-muted">
              Model ID (customizable)
            </span>
            <input
              type="text"
              className="sv-input"
              value={prefs.aiModelId}
              onChange={(e) => onAiModelIdChange(e.target.value)}
              placeholder={providerMeta.defaultModelId}
              data-testid="ai_model_id_input"
            />
          </label>

          {prefs.aiProvider === 'OPENAI_COMPATIBLE' && (
            <label className="sv-field-label">
              <span className="type-label-medium sv-text-muted">
                Endpoint / Base URL
              </span>
              <input
                type="url"
                className="sv-input"
                value={prefs.customBaseUrl}
                onChange={(e) => onCustomBaseUrlChange(e.target.value)}
                placeholder={AI_PROVIDERS.OPENAI_COMPATIBLE.defaultEndpointUrl}
                data-testid="custom_base_url_input"
              />
            </label>
          )}

          <hr className="sv-divider" />

          <button
            type="button"
            className="sv-btn sv-btn-outlined sv-btn-full"
            onClick={() => setConfirmReanalyzeDialog(true)}
            disabled={uiState.isOrganizingBatch || uiState.allRepos.length === 0}
            data-testid="reanalyze_all_button"
          >
            <RefreshCw size={17} aria-hidden="true" />
            <span>Re-analyze All Repos</span>
          </button>
        </section>

        {/* 3. Backup & Local Storage Section */}
        <section className="sv-settings-card">
          <div className="sv-settings-card-header">
            <DatabaseBackup
              size={20}
              className="sv-settings-card-icon"
              aria-hidden="true"
            />
            <h2 className="type-title-medium">Backup &amp; Local Storage</h2>
          </div>

          <p className="type-body-small sv-text-muted">
            Export all custom collections, tags, AI summaries, and personal
            notes to JSON—or restore them cleanly on a new device. Backups
            exclude API keys and tokens.
          </p>

          <button
            type="button"
            className="sv-btn sv-btn-tonal sv-btn-full"
            onClick={handleExportDownload}
            data-testid="export_backup_button"
          >
            <Upload size={17} aria-hidden="true" />
            <span>Export Organization Backup (JSON)</span>
          </button>

          <button
            type="button"
            className="sv-btn sv-btn-outlined sv-btn-full"
            onClick={() => fileInputRef.current?.click()}
            data-testid="import_backup_button"
          >
            <Download size={17} aria-hidden="true" />
            <span>Import Backup (JSON)</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="sv-hidden-file-input"
            onChange={handleImportFileChange}
            aria-label="Import backup JSON file"
          />

          <hr className="sv-divider" />

          <button
            type="button"
            className="sv-btn sv-btn-outlined sv-btn-full"
            onClick={() => setConfirmClearCacheDialog(true)}
            disabled={
              uiState.isSyncing ||
              uiState.isOrganizingBatch ||
              uiState.allRepos.length === 0
            }
            data-testid="clear_local_cache_button"
          >
            <Trash2 size={17} aria-hidden="true" />
            <span>Clear Local Cache</span>
          </button>
        </section>
      </div>

      {confirmReanalyzeDialog && (
        <div
          className="sv-dialog-backdrop"
          role="presentation"
          onClick={() => setConfirmReanalyzeDialog(false)}
        >
          <div
            className="sv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reanalyze-confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="reanalyze-confirm-title"
              className="sv-dialog-title type-headline-small"
            >
              Re-analyze all repositories?
            </h2>
            <p className="type-body-medium sv-text-muted">
              This will re-run AI summarization and tagging across all{' '}
              {uiState.allRepos.length} repositories using your{' '}
              {providerMeta.displayName} API key, which will consume API tokens
              and quota. Your personal notes, custom tags, and collections will
              be preserved.
            </p>
            <div className="sv-dialog-actions">
              <button
                type="button"
                className="sv-btn sv-btn-text"
                onClick={() => setConfirmReanalyzeDialog(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-tonal"
                onClick={() => {
                  setConfirmReanalyzeDialog(false);
                  onReanalyzeAllRepos();
                }}
                data-testid="confirm_reanalyze_all_button"
              >
                Re-analyze All
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmClearCacheDialog && (
        <div
          className="sv-dialog-backdrop"
          role="presentation"
          onClick={() => setConfirmClearCacheDialog(false)}
        >
          <div
            className="sv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-cache-confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="clear-cache-confirm-title"
              className="sv-dialog-title type-headline-small"
            >
              Clear local cache?
            </h2>
            <p className="type-body-medium sv-text-muted">
              This removes locally cached repositories and sync timestamps. Your
              GitHub token, AI settings, and custom collection folders remain
              intact, and you can re-sync or import a backup anytime.
            </p>
            <div className="sv-dialog-actions">
              <button
                type="button"
                className="sv-btn sv-btn-text"
                onClick={() => setConfirmClearCacheDialog(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-tonal"
                onClick={() => {
                  setConfirmClearCacheDialog(false);
                  onClearLocalCache();
                }}
                data-testid="confirm_clear_cache_button"
              >
                Clear Cache
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface StatusBannerProps {
  text: string;
  isError: boolean;
  testId?: string;
}

const StatusBanner: React.FC<StatusBannerProps> = ({
  text,
  isError,
  testId,
}) => {
  return (
    <div
      className={`sv-status-banner ${isError ? 'is-error' : 'is-success'}`}
      data-testid={testId}
      role="status"
    >
      {isError ? (
        <AlertCircle size={18} style={{ flexShrink: 0 }} aria-hidden="true" />
      ) : (
        <CheckCircle2 size={18} style={{ flexShrink: 0 }} aria-hidden="true" />
      )}
      <span className="type-body-small">{text}</span>
    </div>
  );
};
