import React, { useEffect, useState } from 'react';
import {
  Clock,
  Copy,
  ExternalLink,
  FolderPlus,
  Loader2,
  Plus,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  getAllTags,
  type CollectionFolder,
  type StarredRepo,
} from '../../data/model/models';
import {
  CollectionIcon,
  formatCompactCount,
  formatIsoDateShort,
  LanguagePillBadge,
} from './LanguageBadge';
import './components.css';

interface RepoDetailSheetProps {
  repo: StarredRepo;
  collections: CollectionFolder[];
  isAnalyzing: boolean;
  onDismiss: () => void;
  onNoteChange: (note: string) => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onAssignCollection: (collectionId: string | null) => void;
  onCreateCollectionAndAssign: (name: string, iconName: string) => void;
  onAnalyzeWithAi: () => void;
  onNotify: (message: string) => void;
}

export const RepoDetailSheet: React.FC<RepoDetailSheetProps> = ({
  repo,
  collections,
  isAnalyzing,
  onDismiss,
  onNoteChange,
  onAddTag,
  onRemoveTag,
  onAssignCollection,
  onCreateCollectionAndAssign,
  onAnalyzeWithAi,
  onNotify,
}) => {
  const [noteDraft, setNoteDraft] = useState(repo.personalNote);
  const [newTagDraft, setNewTagDraft] = useState('');
  const [showNewTagField, setShowNewTagField] = useState(false);
  const [showNewCollectionField, setShowNewCollectionField] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');

  useEffect(() => {
    setNoteDraft(repo.personalNote);
    setNewTagDraft('');
    setShowNewTagField(false);
    setShowNewCollectionField(false);
    setNewCollectionName('');
  }, [repo.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss]);

  const tags = getAllTags(repo);

  const handleOpenInBrowser = () => {
    window.open(repo.htmlUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(repo.htmlUrl);
      onNotify('Repository URL copied');
    } catch {
      onNotify(`Unable to copy URL: ${repo.htmlUrl}`);
    }
  };

  const handleSaveNewTag = () => {
    const trimmed = newTagDraft.trim();
    if (!trimmed) return;
    onAddTag(trimmed);
    setNewTagDraft('');
    setShowNewTagField(false);
  };

  const handleSaveNewCollection = () => {
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    onCreateCollectionAndAssign(trimmed, 'folder');
    setNewCollectionName('');
    setShowNewCollectionField(false);
  };

  return (
    <div
      className="sv-sheet-backdrop"
      role="presentation"
      onClick={onDismiss}
    >
      <div
        className="sv-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="repo-detail-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sv-sheet-handle-wrap" aria-hidden="true">
          <span className="sv-sheet-handle" />
        </div>

        <div className="sv-sheet-content">
          {/* Header: owner/name + star count + language + updated date */}
          <div className="sv-sheet-header">
            <div className="sv-sheet-title-row">
              <h2 id="repo-detail-sheet-title" className="sv-sheet-title type-headline-small">
                <span className="sv-repo-owner">{repo.owner}/</span>
                <span className="sv-repo-name">{repo.name}</span>
              </h2>
              <button
                type="button"
                className="sv-icon-btn"
                onClick={onDismiss}
                aria-label="Close repository details"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="sv-sheet-meta-row">
              <span className="sv-star-pill">
                <Star size={14} fill="currentColor" aria-hidden="true" />
                <span className="type-label-small">
                  {formatCompactCount(repo.stargazersCount)}
                </span>
              </span>

              {repo.language && repo.language.trim().length > 0 && (
                <LanguagePillBadge language={repo.language} />
              )}

              {repo.updatedAt && repo.updatedAt.trim().length > 0 && (
                <span className="sv-updated-meta type-body-small">
                  <Clock size={14} aria-hidden="true" />
                  <span>{formatIsoDateShort(repo.updatedAt)}</span>
                </span>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="sv-sheet-actions">
            <button
              type="button"
              className="sv-btn sv-btn-tonal"
              onClick={handleOpenInBrowser}
              data-testid="open_in_browser_button"
            >
              <ExternalLink size={17} aria-hidden="true" />
              <span>Open in Browser</span>
            </button>

            <button
              type="button"
              className="sv-btn sv-btn-outlined"
              onClick={handleCopyUrl}
              data-testid="copy_url_button"
            >
              <Copy size={17} aria-hidden="true" />
              <span>Copy URL</span>
            </button>

            <button
              type="button"
              className="sv-btn sv-btn-outlined sv-btn-primary-outline"
              onClick={onAnalyzeWithAi}
              disabled={isAnalyzing}
              data-testid="analyze_ai_button"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 size={16} className="sv-spin" aria-hidden="true" />
                  <span>Analyzing…</span>
                </>
              ) : (
                <>
                  <Sparkles size={17} aria-hidden="true" />
                  <span>Analyze with AI</span>
                </>
              )}
            </button>
          </div>

          <hr className="sv-divider" />

          {/* AI Summary */}
          {repo.aiSummary && repo.aiSummary.trim().length > 0 && (
            <div className="sv-ai-summary-card">
              <div className="sv-ai-summary-header">
                <Sparkles size={15} aria-hidden="true" />
                <span className="type-label-medium">AI Summary</span>
              </div>
              <p className="type-body-medium">{repo.aiSummary}</p>
            </div>
          )}

          {/* Original GitHub Description */}
          <div className="sv-sheet-section">
            <span className="type-label-medium sv-section-label">
              GitHub Description
            </span>
            <p className="type-body-medium sv-text-primary">
              {repo.description && repo.description.trim().length > 0
                ? repo.description
                : 'No GitHub description provided.'}
            </p>
          </div>

          {/* Personal Notes */}
          <label className="sv-sheet-section">
            <span className="type-label-medium sv-section-label">
              Personal Notes
            </span>
            <textarea
              className="sv-textarea"
              rows={3}
              value={noteDraft}
              onChange={(e) => {
                const value = e.target.value;
                setNoteDraft(value);
                onNoteChange(value);
              }}
              placeholder="Why you starred this repo, ideas, or snippets to revisit…"
              data-testid="personal_note_input"
            />
          </label>

          {/* Tags Section */}
          <div className="sv-sheet-section">
            <span className="type-label-medium sv-section-label">Tags</span>

            <div className="sv-chip-wrap">
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="sv-chip sv-chip-input"
                  onClick={() => onRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                >
                  <span>#{tag}</span>
                  <X size={14} aria-hidden="true" />
                </button>
              ))}

              <button
                type="button"
                className="sv-chip sv-chip-assist"
                onClick={() => setShowNewTagField((prev) => !prev)}
                data-testid="add_tag_chip"
              >
                <Plus size={15} aria-hidden="true" />
                <span>Add tag</span>
              </button>
            </div>

            {showNewTagField && (
              <div className="sv-inline-input-row">
                <input
                  type="text"
                  className="sv-input"
                  value={newTagDraft}
                  onChange={(e) => setNewTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveNewTag();
                  }}
                  placeholder="e.g. compose-ui"
                  autoFocus
                  data-testid="new_tag_input"
                />
                <button
                  type="button"
                  className="sv-btn sv-btn-tonal"
                  onClick={handleSaveNewTag}
                  disabled={newTagDraft.trim().length === 0}
                  data-testid="save_new_tag_button"
                >
                  Add
                </button>
              </div>
            )}
          </div>

          {/* Collection Assignment Section */}
          <div className="sv-sheet-section">
            <span className="type-label-medium sv-section-label">Collection</span>

            <div className="sv-chip-wrap">
              <button
                type="button"
                className={`sv-chip ${repo.collectionId === null ? 'is-selected' : ''}`}
                onClick={() => onAssignCollection(null)}
              >
                <span>None</span>
              </button>

              {collections.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  className={`sv-chip ${repo.collectionId === folder.id ? 'is-selected' : ''}`}
                  onClick={() => onAssignCollection(folder.id)}
                >
                  <CollectionIcon iconName={folder.iconName} size={15} />
                  <span>{folder.name}</span>
                </button>
              ))}

              <button
                type="button"
                className="sv-chip sv-chip-assist"
                onClick={() => setShowNewCollectionField((prev) => !prev)}
                data-testid="new_collection_inline_chip"
              >
                <FolderPlus size={15} aria-hidden="true" />
                <span>New folder</span>
              </button>
            </div>

            {showNewCollectionField && (
              <div className="sv-inline-input-row">
                <input
                  type="text"
                  className="sv-input"
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveNewCollection();
                  }}
                  placeholder="Folder name"
                  autoFocus
                  data-testid="new_collection_inline_input"
                />
                <button
                  type="button"
                  className="sv-btn sv-btn-tonal"
                  onClick={handleSaveNewCollection}
                  disabled={newCollectionName.trim().length === 0}
                  data-testid="save_new_collection_inline_button"
                >
                  Create
                </button>
              </div>
            )}
          </div>

          <div className="sv-sheet-footer">
            <button
              type="button"
              className="sv-btn sv-btn-text"
              onClick={onDismiss}
              data-testid="close_detail_sheet_button"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
