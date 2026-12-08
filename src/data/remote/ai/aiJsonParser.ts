import { type StarredRepo, getAllTags } from '../../model/models';

export interface SingleRepoAiResult {
  summary: string;
  tags: string[];
}

export interface BatchRepoAiItem {
  id: number;
  summary: string;
  tags: string[];
}

export interface AiSearchMatchDto {
  id: number;
  reason: string;
}

const FENCE_START_REGEX = /^\s*```[a-zA-Z0-9_-]*\s*/;
const FENCE_END_REGEX = /\s*```\s*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseNumericId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function stripMarkdownCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(FENCE_START_REGEX, '')
    .replace(FENCE_END_REGEX, '')
    .trim();
}

function extractJsonObjectCandidate(raw: string): string {
  const cleaned = stripMarkdownCodeFences(raw);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
}

function extractJsonArrayCandidate(raw: string): string {
  const cleaned = stripMarkdownCodeFences(raw);
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  return start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
}

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const cleaned = raw
      .trim()
      .replace(/^#/, '')
      .toLowerCase()
      .replace(/\s+/g, '-');
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= 3) break;
  }
  return result;
}

export function parseSingleRepoResult(rawResponse: string): SingleRepoAiResult | null {
  const candidate = extractJsonObjectCandidate(rawResponse);
  try {
    const parsed: unknown = JSON.parse(candidate);
    if (!isRecord(parsed)) return null;
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
    const rawTags = Array.isArray(parsed.tags)
      ? parsed.tags.filter((t): t is string => typeof t === 'string')
      : [];
    if (!summary && rawTags.length === 0) return null;
    return {
      summary,
      tags: normalizeTags(rawTags),
    };
  } catch {
    return null;
  }
}

function extractArray(
  rawResponse: string,
  wrapperKeys: readonly string[],
  errorPrefix: string,
  onParseError: (message: string) => void,
): unknown[] | null {
  const stripped = stripMarkdownCodeFences(rawResponse);
  try {
    const elem: unknown = JSON.parse(stripped);
    if (Array.isArray(elem)) return elem;
    if (isRecord(elem)) {
      for (const key of wrapperKeys) {
        if (Array.isArray(elem[key])) {
          return elem[key] as unknown[];
        }
      }
    }
    throw new Error('Expected JSON array');
  } catch {
    const arrCandidate = extractJsonArrayCandidate(stripped);
    try {
      const elem: unknown = JSON.parse(arrCandidate);
      if (Array.isArray(elem)) return elem;
      throw new Error('Expected JSON array');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onParseError(`${errorPrefix}: ${msg}`);
      return null;
    }
  }
}

/**
 * Defensively parses a batch JSON array of repo summaries/tags. If individual elements are
 * malformed, skips only those elements rather than failing the whole batch.
 */
export function parseBatchRepoResults(
  rawResponse: string,
  onParseError: (message: string) => void = () => {},
): BatchRepoAiItem[] {
  const arrayElement = extractArray(
    rawResponse,
    ['results', 'items', 'repos'],
    'Batch JSON parse failed',
    onParseError,
  );
  if (!arrayElement) return [];

  const results: BatchRepoAiItem[] = [];
  for (const element of arrayElement) {
    try {
      if (!isRecord(element)) {
        throw new Error('Expected JSON object');
      }
      const id = parseNumericId(element.id);
      if (id === null) {
        throw new Error('Missing numeric id');
      }
      const summary = typeof element.summary === 'string' ? element.summary.trim() : '';
      const rawTags = Array.isArray(element.tags)
        ? element.tags.filter((t): t is string => typeof t === 'string')
        : [];

      if (summary.length > 0 || rawTags.length > 0) {
        results.push({
          id,
          summary,
          tags: normalizeTags(rawTags),
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onParseError(`Skipped malformed repo item in batch: ${msg}`);
    }
  }
  return results;
}

export function parseAiSearchResults(
  rawResponse: string,
  onParseError: (message: string) => void = () => {},
): AiSearchMatchDto[] {
  const arrayElement = extractArray(
    rawResponse,
    ['matches', 'results', 'items'],
    'AI Search JSON parse failed',
    onParseError,
  );
  if (!arrayElement) return [];

  const seenIds = new Set<number>();
  const matches: AiSearchMatchDto[] = [];
  for (const element of arrayElement) {
    try {
      if (!isRecord(element)) {
        throw new Error('Expected JSON object');
      }
      const id = parseNumericId(element.id);
      if (id === null) {
        throw new Error('Missing id');
      }
      const reason = typeof element.reason === 'string' ? element.reason.trim() : '';
      if (!seenIds.has(id)) {
        seenIds.add(id);
        matches.push({ id, reason });
        if (matches.length >= 15) break;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onParseError(`Skipped malformed AI search item: ${msg}`);
    }
  }
  return matches;
}

/**
 * Builds a compact plain-text index of all synced repos formatted as:
 * ID|name|language|tags|summary_or_description (each line truncated to ~140 chars).
 */
export function buildCompactSearchIndex(repos: readonly StarredRepo[]): string {
  return repos
    .map((repo) => {
      const lang = repo.language && repo.language.trim().length > 0 ? repo.language : '-';
      const tags = getAllTags(repo).slice(0, 3).join(',') || '-';
      const summarySource =
        repo.aiSummary && repo.aiSummary.trim().length > 0
          ? repo.aiSummary
          : (repo.description ?? '');
      const summaryRaw = summarySource
        .replace(/\n/g, ' ')
        .replace(/\|/g, '/')
        .trim();
      const prefix = `${repo.id}|${repo.fullName}|${lang}|${tags}|`;
      const remaining = Math.max(140 - prefix.length, 16);
      const truncatedSummary =
        summaryRaw.length > remaining
          ? `${summaryRaw.slice(0, remaining - 1).trimEnd()}…`
          : summaryRaw;
      return (prefix + truncatedSummary).slice(0, 140);
    })
    .join('\n');
}

export const AiJsonParser = {
  stripMarkdownCodeFences,
  normalizeTags,
  parseSingleRepoResult,
  parseBatchRepoResults,
  parseAiSearchResults,
  buildCompactSearchIndex,
};
