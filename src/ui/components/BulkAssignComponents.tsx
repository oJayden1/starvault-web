import React, { useEffect, useState } from 'react';
import {
  Folder,
  FolderPlus,
  FolderX,
  ListChecks,
  Tag,
  X,
} from 'lucide-react';
import type { CollectionFolder } from '../../data/model/models';
import { CollectionIcon } from './LanguageBadge';
import './components.css';

interface BulkSelectionActionBarProps {
  selectedCount: number;
  onClearSelection: () => void;
  onSelectAll: () => void;
  onOpenCollectionPicker: () => void;
  onOpenTagPicker: () => void;
  className?: string;
}

export const BulkSelectionActionBar: React.FC<BulkSelectionActionBarProps> = ({
  selectedCount,
  onClearSelection,
  onSelectAll,
  onOpenCollectionPicker,
  onOpenTagPicker,
  className = '',
}) => {
  return (
    <div
      className={`sv-bulk-bar ${className}`.trim()}
      data-testid="bulk_selection_bar"
      role="region"
      aria-label="Bulk selection actions"
    >
      <div className="sv-bulk-bar-top">
        <div className="sv-bulk-bar-left">
          <button
            type="button"
            className="sv-icon-btn"
            onClick={onClearSelection}
            aria-label="Exit bulk selection"
            data-testid="bulk_clear_button"
          >
            <X size={20} aria-hidden="true" />
          </button>
          <span className="type-title-medium sv-bulk-count">
            {selectedCount} selected
          </span>
        </div>

        <button
          type="button"
          className="sv-btn sv-btn-text"
          onClick={onSelectAll}
          data-testid="bulk_select_all_button"
        >
          <ListChecks size={18} aria-hidden="true" />
          <span>Select all</span>
        </button>
      </div>

      <div className="sv-bulk-bar-actions">
        <button
          type="button"
          className="sv-btn sv-btn-tonal sv-bulk-action-btn"
          onClick={onOpenCollectionPicker}
          data-testid="bulk_move_collection_button"
        >
          <Folder size={18} aria-hidden="true" />
          <span>Move to Folder</span>
        </button>

        <button
          type="button"
          className="sv-btn sv-btn-outlined sv-bulk-action-btn"
          onClick={onOpenTagPicker}
          data-testid="bulk_add_tag_button"
        >
          <Tag size={18} aria-hidden="true" />
          <span>Add Tag</span>
        </button>
      </div>
    </div>
  );
};

interface BulkCollectionPickerDialogProps {
  selectedCount: number;
  collections: CollectionFolder[];
  onDismiss: () => void;
  onSelectCollection: (collectionId: string | null) => void;
  onCreateAndAssign: (name: StringOrPrimitive, iconName: string) => void;
}

type StringOrPrimitive = string;

export const BulkCollectionPickerDialog: React.FC<BulkCollectionPickerDialogProps> = ({
  selectedCount,
  collections,
  onDismiss,
  onSelectCollection,
  onCreateAndAssign,
}) => {
  const [showCreateField, setShowCreateField] = useState(false);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);

  const handleCreate = () => {
    if (newName.trim().length > 0) {
      onCreateAndAssign(newName.trim(), 'folder');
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
        aria-labelledby="bulk-collection-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="bulk-collection-dialog-title" className="sv-dialog-title type-headline-small">
          Move {selectedCount} {selectedCount === 1 ? 'repo' : 'repos'}
        </h2>

        <div className="sv-dialog-body">
          <p className="type-body-medium sv-text-muted">Choose a collection folder:</p>

          <div className="sv-chip-wrap">
            <button
              type="button"
              className="sv-chip"
              onClick={() => onSelectCollection(null)}
            >
              <FolderX size={16} aria-hidden="true" />
              <span>No Folder</span>
            </button>

            {collections.map((folder) => (
              <button
                key={folder.id}
                type="button"
                className="sv-chip"
                onClick={() => onSelectCollection(folder.id)}
              >
                <CollectionIcon iconName={folder.iconName} size={16} />
                <span>{folder.name}</span>
              </button>
            ))}
          </div>

          <hr className="sv-divider" />

          <div>
            <button
              type="button"
              className="sv-btn sv-btn-text"
              onClick={() => setShowCreateField((prev) => !prev)}
              data-testid="bulk_new_folder_toggle"
            >
              <FolderPlus size={18} aria-hidden="true" />
              <span>New Folder</span>
            </button>
          </div>

          {showCreateField && (
            <div className="sv-inline-input-row">
              <input
                type="text"
                className="sv-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate();
                }}
                placeholder="Folder name"
                autoFocus
                data-testid="bulk_new_folder_input"
              />
              <button
                type="button"
                className="sv-btn sv-btn-tonal"
                disabled={newName.trim().length === 0}
                onClick={handleCreate}
                data-testid="bulk_new_folder_confirm"
              >
                Create
              </button>
            </div>
          )}
        </div>

        <div className="sv-dialog-actions">
          <button type="button" className="sv-btn sv-btn-text" onClick={onDismiss}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

interface BulkTagPickerDialogProps {
  selectedCount: number;
  existingTags: string[];
  onDismiss: () => void;
  onApplyTag: (tag: string) => void;
}

export const BulkTagPickerDialog: React.FC<BulkTagPickerDialogProps> = ({
  selectedCount,
  existingTags,
  onDismiss,
  onApplyTag,
}) => {
  const [tagInput, setTagInput] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);

  const handleApply = () => {
    if (tagInput.trim().length > 0) {
      onApplyTag(tagInput.trim());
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
        aria-labelledby="bulk-tag-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="bulk-tag-dialog-title" className="sv-dialog-title type-headline-small">
          Tag {selectedCount} {selectedCount === 1 ? 'repo' : 'repos'}
        </h2>

        <div className="sv-dialog-body">
          <label className="sv-field-label">
            <span className="type-label-medium sv-text-muted">Tag name</span>
            <input
              type="text"
              className="sv-input"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApply();
              }}
              placeholder="e.g. self-hosted"
              autoFocus
              data-testid="bulk_tag_input"
            />
          </label>

          {existingTags.length > 0 && (
            <div className="sv-dialog-sub-section">
              <span className="type-label-medium sv-text-muted">
                Quick pick existing tag:
              </span>
              <div className="sv-chip-wrap">
                {existingTags.slice(0, 15).map((tag) => {
                  const selected =
                    tagInput.trim().toLowerCase() === tag.toLowerCase();
                  return (
                    <button
                      key={tag}
                      type="button"
                      className={`sv-chip ${selected ? 'is-selected' : ''}`}
                      onClick={() => onApplyTag(tag)}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="sv-dialog-actions">
          <button type="button" className="sv-btn sv-btn-text" onClick={onDismiss}>
            Cancel
          </button>
          <button
            type="button"
            className="sv-btn sv-btn-tonal"
            disabled={tagInput.trim().length === 0}
            onClick={handleApply}
            data-testid="bulk_tag_apply_button"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
};
