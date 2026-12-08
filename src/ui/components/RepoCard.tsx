import React, { useRef } from 'react';
import { CheckCircle2, Circle, Sparkles } from 'lucide-react';
import {
  getAllTags,
  getDisplaySummary,
  type StarredRepo,
} from '../../data/model/models';
import { LanguagePillBadge } from './LanguageBadge';
import './components.css';

interface RepoCardProps {
  repo: StarredRepo;
  onClick: () => void;
  onLongClick?: () => void;
  isSelected?: boolean;
  isBulkMode?: boolean;
  aiMatchReason?: string | null;
  className?: string;
}

const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 10;

export const RepoCard: React.FC<RepoCardProps> = ({
  repo,
  onClick,
  onLongClick,
  isSelected = false,
  isBulkMode = false,
  aiMatchReason = null,
  className = '',
}) => {
  const visibleTags = getAllTags(repo).slice(0, 3);
  const hasAiReason = Boolean(aiMatchReason && aiMatchReason.trim().length > 0);

  const pressTimerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedRef = useRef(false);

  const clearLongPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    startPosRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!onLongClick) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressedRef.current = false;
    startPosRef.current = { x: e.clientX, y: e.clientY };
    pressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      pressTimerRef.current = null;
      onLongClick();
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!startPosRef.current || pressTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - startPosRef.current.x);
    const dy = Math.abs(e.clientY - startPosRef.current.y);
    if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
      clearLongPress();
    }
  };

  const handlePointerUpOrCancel = () => {
    clearLongPress();
  };

  const handleCardClick = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    onClick();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick();
    }
  };

  const handleSelectToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    clearLongPress();
    onLongClick?.();
  };

  const cardClasses = [
    'sv-repo-card',
    isSelected ? 'is-selected' : '',
    hasAiReason && !isSelected ? 'has-ai-reason' : '',
    isBulkMode ? 'is-bulk-mode' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      className={cardClasses}
      role="button"
      tabIndex={0}
      data-testid={`repo_card_${repo.id}`}
      onClick={handleCardClick}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onPointerLeave={handlePointerUpOrCancel}
    >
      {hasAiReason && (
        <div className="sv-repo-ai-reason">
          <Sparkles size={14} className="sv-repo-ai-reason-icon" aria-hidden="true" />
          <span className="sv-repo-ai-reason-text type-body-small">
            {aiMatchReason}
          </span>
        </div>
      )}

      <div className="sv-repo-card-header">
        <div className="sv-repo-title type-title-medium" title={repo.fullName}>
          <span className="sv-repo-owner">{repo.owner}/</span>
          <span className="sv-repo-name">{repo.name}</span>
        </div>

        <div className="sv-repo-header-trailing">
          {repo.language && repo.language.trim().length > 0 && (
            <LanguagePillBadge language={repo.language} />
          )}

          {onLongClick && (
            <button
              type="button"
              className={`sv-repo-select-btn ${isSelected ? 'is-selected' : ''}`}
              aria-label={isSelected ? 'Deselect repository' : 'Select repository'}
              aria-pressed={isSelected}
              title={isSelected ? 'Deselect' : 'Select for bulk action'}
              onClick={handleSelectToggle}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {isSelected ? (
                <CheckCircle2 size={20} aria-hidden="true" />
              ) : (
                <Circle size={20} aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      <p className="sv-repo-summary type-body-medium">{getDisplaySummary(repo)}</p>

      {visibleTags.length > 0 && (
        <div className="sv-repo-tags">
          {visibleTags.map((tag) => (
            <span key={tag} className="sv-repo-tag-chip type-label-small">
              #{tag}
            </span>
          ))}
        </div>
      )}
    </article>
  );
};
