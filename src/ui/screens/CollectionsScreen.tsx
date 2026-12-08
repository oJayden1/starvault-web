import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  FolderOpen,
  MoreVertical,
  Pencil,
  Plus,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  getAllTags,
  type CollectionFolder,
} from '../../data/model/models';
import type { StarVaultUiState } from '../../state/useStarVaultViewModel';
import {
  BulkCollectionPickerDialog,
  BulkSelectionActionBar,
  BulkTagPickerDialog,
} from '../components/BulkAssignComponents';
import {
  CollectionIcon,
  collectionIconOptions,
} from '../components/LanguageBadge';
import { RepoCard } from '../components/RepoCard';
import './screens.css';

type CollectionDrillDown =
  | { type: 'folder'; folderId: string }
  | { type: 'tag'; tag: string };

interface CollectionsScreenProps {
  uiState: StarVaultUiState;
  onCreateCollection: (name: string, iconName: string) => void;
  onRenameCollection: (id: string, name: string, iconName: string) => void;
  onDeleteCollection: (id: string) => void;
  onRepoClick: (repoId: number) => void;
  onToggleBulkSelect: (repoId: number) => void;
  onSelectAllBulk: (repoIds: number[]) => void;
  onClearBulkSelection: () => void;
  onBulkAssignCollection: (collectionId: string | null) => void;
  onBulkCreateCollectionAndAssign: (name: string, iconName: string) => void;
  onBulkAddTag: (tag: string) => void;
}

export const CollectionsScreen: React.FC<CollectionsScreenProps> = ({
  uiState,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onRepoClick,
  onToggleBulkSelect,
  onSelectAllBulk,
  onClearBulkSelection,
  onBulkAssignCollection,
  onBulkCreateCollectionAndAssign,
  onBulkAddTag,
}) => {
  const [activeDrillDown, setActiveDrillDown] =
    useState<CollectionDrillDown | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingFolder, setEditingFolder] = useState<CollectionFolder | null>(
    null,
  );
  const [deletingFolder, setDeletingFolder] =
    useState<CollectionFolder | null>(null);
  const [showBulkCollectionDialog, setShowBulkCollectionDialog] =
    useState(false);
  const [showBulkTagDialog, setShowBulkTagDialog] = useState(false);
  const [drillMenuOpen, setDrillMenuOpen] = useState(false);
  const drillMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const hasOtherModal =
      showCreateDialog ||
      editingFolder !== null ||
      showBulkCollectionDialog ||
      showBulkTagDialog;
    if (hasOtherModal) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deletingFolder !== null) {
        setDeletingFolder(null);
      } else if (drillMenuOpen) {
        setDrillMenuOpen(false);
      } else if (uiState.isBulkSelectionActive) {
        onClearBulkSelection();
      } else if (activeDrillDown !== null) {
        setActiveDrillDown(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showCreateDialog,
    editingFolder,
    deletingFolder,
    showBulkCollectionDialog,
    showBulkTagDialog,
    drillMenuOpen,
    uiState.isBulkSelectionActive,
    activeDrillDown,
    onClearBulkSelection,
  ]);

  useEffect(() => {
    if (!drillMenuOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (
        drillMenuRef.current &&
        !drillMenuRef.current.contains(e.target as Node)
      ) {
        setDrillMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [drillMenuOpen]);

  const activeFolder = useMemo(() => {
    if (activeDrillDown?.type !== 'folder') return null;
    return (
      uiState.collections.find((c) => c.id === activeDrillDown.folderId) ?? null
    );
  }, [activeDrillDown, uiState.collections]);

  const folderRepos = useMemo(() => {
    if (!activeFolder) return [];
    return uiState.allRepos.filter((r) => r.collectionId === activeFolder.id);
  }, [uiState.allRepos, activeFolder]);

  const tagRepos = useMemo(() => {
    if (activeDrillDown?.type !== 'tag') return [];
    const target = activeDrillDown.tag.toLowerCase();
    return uiState.allRepos.filter((repo) =>
      getAllTags(repo).some((t) => t.toLowerCase() === target),
    );
  }, [uiState.allRepos, activeDrillDown]);

  const repoCountsByFolder = useMemo(() => {
    const counts = new Map<string, number>();
    for (const repo of uiState.allRepos) {
      if (repo.collectionId) {
        counts.set(repo.collectionId, (counts.get(repo.collectionId) ?? 0) + 1);
      }
    }
    return counts;
  }, [uiState.allRepos]);

  // If folder was deleted externally, reset drill-down safely
  useEffect(() => {
    if (activeDrillDown?.type === 'folder' && !activeFolder) {
      setActiveDrillDown(null);
    }
  }, [activeDrillDown, activeFolder]);

  return (
    <div className="sv-screen-container">
      {activeDrillDown?.type === 'folder' && activeFolder ? (
        <>
          <div className="sv-drilldown-header">
            <button
              type="button"
              className="sv-icon-btn"
              onClick={() => {
                onClearBulkSelection();
                setActiveDrillDown(null);
              }}
              aria-label="Back to collections"
              data-testid="collection_back_button"
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>

            <CollectionIcon
              iconName={activeFolder.iconName}
              size={22}
              className="sv-settings-card-icon"
            />

            <div className="sv-drilldown-title-wrap">
              <h2 className="type-title-large sv-drilldown-title">
                {activeFolder.name}
              </h2>
              <span className="type-body-small sv-text-muted">
                {folderRepos.length} {folderRepos.length === 1 ? 'repo' : 'repos'} •
                Select or long-press for bulk actions
              </span>
            </div>

            <div className="sv-dropdown-anchor" ref={drillMenuRef}>
              <button
                type="button"
                className="sv-icon-btn"
                onClick={() => setDrillMenuOpen((prev) => !prev)}
                aria-label="Folder options"
                data-testid="collection_options_button"
              >
                <MoreVertical size={20} aria-hidden="true" />
              </button>

              {drillMenuOpen && (
                <div className="sv-dropdown-menu align-right" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="sv-dropdown-item"
                    onClick={() => {
                      setDrillMenuOpen(false);
                      setEditingFolder(activeFolder);
                    }}
                  >
                    <Pencil size={16} aria-hidden="true" />
                    <span>Rename folder</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="sv-dropdown-item is-danger"
                    onClick={() => {
                      setDrillMenuOpen(false);
                      setDeletingFolder(activeFolder);
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    <span>Delete folder</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {uiState.isBulkSelectionActive && (
            <div style={{ padding: '0 16px 8px' }}>
              <BulkSelectionActionBar
                selectedCount={uiState.selectedBulkRepoIds.size}
                onClearSelection={onClearBulkSelection}
                onSelectAll={() => onSelectAllBulk(folderRepos.map((r) => r.id))}
                onOpenCollectionPicker={() => setShowBulkCollectionDialog(true)}
                onOpenTagPicker={() => setShowBulkTagDialog(true)}
              />
            </div>
          )}

          {folderRepos.length === 0 ? (
            <div className="sv-empty-state">
              <FolderOpen size={44} className="sv-text-muted" aria-hidden="true" />
              <p className="type-body-medium sv-empty-subtitle">
                No repositories assigned to &ldquo;{activeFolder.name}&rdquo; yet.
                Click any star or select cards to bulk-assign.
              </p>
            </div>
          ) : (
            <div className="sv-repo-feed">
              {folderRepos.map((repo) => {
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
        </>
      ) : activeDrillDown?.type === 'tag' ? (
        <>
          <div className="sv-drilldown-header">
            <button
              type="button"
              className="sv-icon-btn"
              onClick={() => {
                onClearBulkSelection();
                setActiveDrillDown(null);
              }}
              aria-label="Back to collections"
              data-testid="tag_group_back_button"
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>

            <Tag
              size={22}
              style={{ color: 'var(--md-sys-color-secondary)', flexShrink: 0 }}
              aria-hidden="true"
            />

            <div className="sv-drilldown-title-wrap">
              <h2 className="type-title-large sv-drilldown-title">
                #{activeDrillDown.tag}
              </h2>
              <span className="type-body-small sv-text-muted">
                {tagRepos.length} {tagRepos.length === 1 ? 'repo' : 'repos'} • Select
                or long-press for bulk actions
              </span>
            </div>
          </div>

          {uiState.isBulkSelectionActive && (
            <div style={{ padding: '0 16px 8px' }}>
              <BulkSelectionActionBar
                selectedCount={uiState.selectedBulkRepoIds.size}
                onClearSelection={onClearBulkSelection}
                onSelectAll={() => onSelectAllBulk(tagRepos.map((r) => r.id))}
                onOpenCollectionPicker={() => setShowBulkCollectionDialog(true)}
                onOpenTagPicker={() => setShowBulkTagDialog(true)}
              />
            </div>
          )}

          <div className="sv-repo-feed">
            {tagRepos.map((repo) => {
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
        </>
      ) : (
        <>
          <div
            className="sv-collections-overview"
            data-testid="collections_overview_list"
          >
            <header className="sv-page-header">
              <h1 className="type-headline-medium">Collections</h1>
              <p className="type-body-medium sv-text-muted">
                Custom folders &amp; all tags
              </p>
            </header>

            <section className="sv-collections-section">
              <h2 className="type-title-small sv-text-muted">Folders</h2>

              {uiState.collections.length === 0 ? (
                <div className="sv-empty-box type-body-medium">
                  No folders yet. Tap + to create your first collection.
                </div>
              ) : (
                <div className="sv-folders-grid">
                  {uiState.collections.map((folder) => (
                    <CollectionGridCard
                      key={folder.id}
                      folder={folder}
                      repoCount={repoCountsByFolder.get(folder.id) ?? 0}
                      onClick={() =>
                        setActiveDrillDown({ type: 'folder', folderId: folder.id })
                      }
                      onRename={() => setEditingFolder(folder)}
                      onDelete={() => setDeletingFolder(folder)}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="sv-collections-section">
              <h2 className="type-title-small sv-text-muted">All Tags</h2>

              {uiState.tagCounts.length === 0 ? (
                <div className="sv-empty-box type-body-medium">
                  Tags added manually or by AI will appear here for quick
                  filtering.
                </div>
              ) : (
                <div className="sv-chip-wrap">
                  {uiState.tagCounts.map(([tag, count]) => (
                    <button
                      key={tag}
                      type="button"
                      className="sv-chip"
                      onClick={() =>
                        setActiveDrillDown({ type: 'tag', tag })
                      }
                      data-testid={`all_tags_chip_${tag}`}
                    >
                      #{tag} ({count})
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          <button
            type="button"
            className="sv-fab"
            onClick={() => setShowCreateDialog(true)}
            aria-label="New collection"
            title="New collection"
            data-testid="create_collection_fab"
          >
            <Plus size={24} aria-hidden="true" />
          </button>
        </>
      )}

      {showCreateDialog && (
        <CollectionEditorDialog
          title="New Collection"
          initialName=""
          initialIcon="folder"
          confirmLabel="Create"
          onDismiss={() => setShowCreateDialog(false)}
          onConfirm={(name, icon) => {
            onCreateCollection(name, icon);
            setShowCreateDialog(false);
          }}
        />
      )}

      {editingFolder && (
        <CollectionEditorDialog
          title="Rename Collection"
          initialName={editingFolder.name}
          initialIcon={editingFolder.iconName}
          confirmLabel="Save"
          onDismiss={() => setEditingFolder(null)}
          onConfirm={(name, icon) => {
            onRenameCollection(editingFolder.id, name, icon);
            setEditingFolder(null);
          }}
        />
      )}

      {deletingFolder && (
        <div
          className="sv-dialog-backdrop"
          role="presentation"
          onClick={() => setDeletingFolder(null)}
        >
          <div
            className="sv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-collection-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="delete-collection-title"
              className="sv-dialog-title type-headline-small"
            >
              Delete &ldquo;{deletingFolder.name}&rdquo;?
            </h2>
            <p className="type-body-medium sv-text-muted">
              Repositories inside this folder will stay in your Stars feed and
              simply become unassigned.
            </p>
            <div className="sv-dialog-actions">
              <button
                type="button"
                className="sv-btn sv-btn-text"
                onClick={() => setDeletingFolder(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-tonal"
                onClick={() => {
                  if (
                    activeDrillDown?.type === 'folder' &&
                    activeDrillDown.folderId === deletingFolder.id
                  ) {
                    setActiveDrillDown(null);
                  }
                  onDeleteCollection(deletingFolder.id);
                  setDeletingFolder(null);
                }}
                data-testid="confirm_delete_collection_button"
              >
                Delete
              </button>
            </div>
          </div>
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

interface CollectionGridCardProps {
  folder: CollectionFolder;
  repoCount: number;
  onClick: () => void;
  onRename: () => void;
  onDelete: () => void;
}

const CollectionGridCard: React.FC<CollectionGridCardProps> = ({
  folder,
  repoCount,
  onClick,
  onRename,
  onDelete,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div
      className="sv-folder-card"
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      data-testid={`collection_folder_card_${folder.id}`}
    >
      <div className="sv-folder-card-top">
        <span className="sv-folder-icon-tile">
          <CollectionIcon iconName={folder.iconName} size={20} />
        </span>

        <div
          className="sv-dropdown-anchor"
          ref={menuRef}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="sv-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Folder actions"
            data-testid={`folder_menu_${folder.id}`}
          >
            <MoreVertical size={18} aria-hidden="true" />
          </button>

          {menuOpen && (
            <div className="sv-dropdown-menu align-right" role="menu">
              <button
                type="button"
                role="menuitem"
                className="sv-dropdown-item"
                onClick={() => {
                  setMenuOpen(false);
                  onRename();
                }}
              >
                <Pencil size={16} aria-hidden="true" />
                <span>Rename</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="sv-dropdown-item is-danger"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete();
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="sv-folder-meta">
        <span className="type-title-medium sv-folder-name">{folder.name}</span>
        <span className="type-body-small sv-text-muted">
          {repoCount} {repoCount === 1 ? 'repo' : 'repos'}
        </span>
      </div>
    </div>
  );
};

interface CollectionEditorDialogProps {
  title: string;
  initialName: string;
  initialIcon: string;
  confirmLabel: string;
  onDismiss: () => void;
  onConfirm: (name: string, iconName: string) => void;
}

const CollectionEditorDialog: React.FC<CollectionEditorDialogProps> = ({
  title,
  initialName,
  initialIcon,
  confirmLabel,
  onDismiss,
  onConfirm,
}) => {
  const [name, setName] = useState(initialName);
  const [selectedIcon, setSelectedIcon] = useState(initialIcon);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);

  const handleConfirm = () => {
    if (name.trim().length > 0) {
      onConfirm(name.trim(), selectedIcon);
    }
  };

  return (
    <div
      className="sv-dialog-backdrop"
      role="presentation"
      onClick={onDismiss}
    >
      <div
        className="sv-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="collection-editor-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id="collection-editor-title"
          className="sv-dialog-title type-headline-small"
        >
          {title}
        </h2>

        <div className="sv-dialog-body">
          <label className="sv-field-label">
            <span className="type-label-medium sv-text-muted">Folder name</span>
            <input
              type="text"
              className="sv-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirm();
              }}
              placeholder="e.g. Self-Hosting"
              autoFocus
              data-testid="collection_dialog_name_input"
            />
          </label>

          <div className="sv-dialog-sub-section">
            <span className="type-label-medium sv-text-muted">Icon</span>
            <div className="sv-chip-wrap">
              {collectionIconOptions.map((option) => {
                const Icon = option.icon;
                return (
                  <button
                    key={option.key}
                    type="button"
                    className={`sv-chip ${
                      selectedIcon === option.key ? 'is-selected' : ''
                    }`}
                    onClick={() => setSelectedIcon(option.key)}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="sv-dialog-actions">
          <button
            type="button"
            className="sv-btn sv-btn-text"
            onClick={onDismiss}
          >
            Cancel
          </button>
          <button
            type="button"
            className="sv-btn sv-btn-tonal"
            disabled={name.trim().length === 0}
            onClick={handleConfirm}
            data-testid="collection_dialog_confirm_button"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
