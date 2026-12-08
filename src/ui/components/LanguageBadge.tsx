import React from 'react';
import {
  Bookmark,
  Bot,
  Code,
  FlaskConical,
  Folder,
  Layers,
  Palette,
  Rocket,
  Shield,
  Terminal,
  type LucideIcon,
} from 'lucide-react';
import './components.css';

export function languageDotColor(language: string | null | undefined): string {
  switch (language?.toLowerCase()) {
    case 'kotlin':
      return 'var(--lang-kotlin)';
    case 'rust':
      return 'var(--lang-rust)';
    case 'python':
      return 'var(--lang-python)';
    case 'typescript':
      return 'var(--lang-typescript)';
    case 'javascript':
      return 'var(--lang-javascript)';
    case 'c++':
    case 'c':
      return 'var(--lang-cpp)';
    case 'go':
      return 'var(--lang-go)';
    case 'swift':
      return 'var(--lang-swift)';
    default:
      return 'var(--lang-default)';
  }
}

interface LanguagePillBadgeProps {
  language: string;
  className?: string;
}

export const LanguagePillBadge: React.FC<LanguagePillBadgeProps> = ({
  language,
  className = '',
}) => {
  return (
    <span className={`sv-lang-pill ${className}`.trim()}>
      <span
        className="sv-lang-dot"
        style={{ backgroundColor: languageDotColor(language) }}
        aria-hidden="true"
      />
      <span className="sv-lang-label type-label-small">{language}</span>
    </span>
  );
};

export function formatCompactCount(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}m`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}k`;
  }
  return String(count);
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function formatIsoDateShort(isoString: string): string {
  if (!isoString || isoString.length < 10) return isoString;
  const datePart = isoString.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return datePart;
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  const month = MONTH_NAMES[monthIdx];
  if (!month) return datePart;
  const dayNum = Number.parseInt(parts[2], 10);
  const day = Number.isNaN(dayNum) ? parts[2] : String(dayNum);
  return `${month} ${day}, ${parts[0]}`;
}

export interface CollectionIconOption {
  key: string;
  label: string;
  icon: LucideIcon;
}

export const collectionIconOptions: readonly CollectionIconOption[] = [
  { key: 'folder', label: 'Folder', icon: Folder },
  { key: 'code', label: 'Code', icon: Code },
  { key: 'terminal', label: 'Terminal', icon: Terminal },
  { key: 'smart_toy', label: 'AI', icon: Bot },
  { key: 'palette', label: 'Design', icon: Palette },
  { key: 'rocket', label: 'Launch', icon: Rocket },
  { key: 'layers', label: 'Stack', icon: Layers },
  { key: 'security', label: 'Security', icon: Shield },
  { key: 'science', label: 'Research', icon: FlaskConical },
  { key: 'bookmark', label: 'Saved', icon: Bookmark },
];

export function resolveCollectionIcon(iconName: string): LucideIcon {
  return (
    collectionIconOptions.find((option) => option.key === iconName)?.icon ?? Folder
  );
}

interface CollectionIconProps {
  iconName: string;
  size?: number;
  className?: string;
}

export const CollectionIcon: React.FC<CollectionIconProps> = ({
  iconName,
  size = 16,
  className,
}) => {
  const Icon = resolveCollectionIcon(iconName);
  return <Icon size={size} className={className} aria-hidden="true" />;
};
