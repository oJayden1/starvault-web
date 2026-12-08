import { type StarredRepo, createStarredRepo } from '../model/models';

interface GitHubOwnerDto {
  login?: string;
}

interface GitHubRepoDto {
  id: number;
  name: string;
  full_name: string;
  owner?: GitHubOwnerDto;
  description?: string | null;
  html_url: string;
  language?: string | null;
  stargazers_count?: number;
  topics?: string[];
  updated_at?: string;
}

interface GitHubUserDto {
  login: string;
  name?: string | null;
}

interface GitHubReadmeDto {
  content?: string | null;
  encoding?: string | null;
}

export class GitHubApiException extends Error {
  override readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'GitHubApiException';
    this.cause = cause;
  }
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  return false;
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

const LINK_NEXT_REGEX = /<([^>]+)>\s*;\s*[^,]*rel\s*=\s*"next"/;
const LINKED_BADGE_REGEX = /\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g;
const REF_BADGE_REGEX = /\[!\[[^\]]*\]\[[^\]]*\]\]\[[^\]]*\]/g;
const IMAGE_REGEX = /!\[[^\]]*\]\([^)]*\)/g;
const REF_IMAGE_REGEX = /!\[[^\]]*\]\[[^\]]*\]/g;
const HTML_IMG_REGEX = /<img\b[^>]*>/gi;
const MULTI_NEWLINE_REGEX = /\n{3,}/g;

const REQUEST_TIMEOUT_MS = 20_000;

function decodeBase64Utf8(sanitizedBase64: string): string | null {
  try {
    const binaryStr = atob(sanitizedBase64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return null;
  }
}

export interface GitHubSyncClientOptions {
  tokenProvider?: () => string;
  fetchFn?: typeof fetch;
}

export class GitHubSyncClient {
  private readonly tokenProvider: () => string;
  private readonly fetchFn: typeof fetch;

  constructor(options: GitHubSyncClientOptions = {}) {
    this.tokenProvider = options.tokenProvider ?? (() => '');
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
  }

  async testConnection(
    personalAccessToken: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const token = personalAccessToken.trim();
    if (!token) {
      throw new GitHubApiException('Enter your GitHub Personal Access Token first.');
    }

    const response = await this.gitHubGet('https://api.github.com/user', token, signal);
    const user = (await response.json()) as GitHubUserDto;
    return user.login;
  }

  async fetchStarredRepos(
    personalAccessToken: string,
    onProgress: (fetchedCount: number) => void = () => {},
    signal?: AbortSignal,
  ): Promise<StarredRepo[]> {
    const token = personalAccessToken.trim();
    if (!token) {
      throw new GitHubApiException(
        'Enter your GitHub Personal Access Token in Settings.',
      );
    }

    const collected: StarredRepo[] = [];
    let nextUrl: string | null =
      'https://api.github.com/user/starred?per_page=100&page=1';
    let orderIndex = 0;

    while (nextUrl !== null) {
      if (signal?.aborted) throw createAbortError();

      const response = await this.gitHubGet(nextUrl, token, signal);
      if (signal?.aborted) throw createAbortError();

      const pageItems = (await response.json()) as GitHubRepoDto[];
      for (const dto of pageItems) {
        collected.push(this.mapDtoToStarredRepo(dto, orderIndex++));
      }

      onProgress(collected.length);
      nextUrl = GitHubSyncClient.parseNextLinkUrl(response.headers.get('Link'));
    }

    return collected;
  }

  /**
   * Fetches newly starred repositories sorted newest-first and stops paginating as soon as a
   * response page contains any repository ID already stored locally.
   */
  async fetchDeltaStarredRepos(
    personalAccessToken: string,
    knownRepoIds: ReadonlySet<number>,
    signal?: AbortSignal,
  ): Promise<StarredRepo[]> {
    const token = personalAccessToken.trim();
    if (!token) {
      throw new GitHubApiException(
        'Enter your GitHub Personal Access Token in Settings.',
      );
    }

    const collectedNew: StarredRepo[] = [];
    let nextUrl: string | null =
      'https://api.github.com/user/starred?per_page=100&page=1&sort=created&direction=desc';

    while (nextUrl !== null) {
      if (signal?.aborted) throw createAbortError();

      const response = await this.gitHubGet(nextUrl, token, signal);
      if (signal?.aborted) throw createAbortError();

      const rawJson = await response.text();
      if (signal?.aborted) throw createAbortError();

      const { newRepos, encounteredKnown } = this.parseDeltaPage(
        rawJson,
        knownRepoIds,
        collectedNew.length,
      );
      collectedNew.push(...newRepos);

      if (encounteredKnown) {
        break;
      }
      nextUrl = GitHubSyncClient.parseNextLinkUrl(response.headers.get('Link'));
    }

    return collectedNew;
  }

  parseDeltaPage(
    rawJson: string,
    knownRepoIds: ReadonlySet<number>,
    startOrderIndex = 0,
  ): { newRepos: StarredRepo[]; encounteredKnown: boolean } {
    const pageItems = JSON.parse(rawJson) as GitHubRepoDto[];
    const newRepos: StarredRepo[] = [];
    let encounteredKnown = false;
    let orderIndex = startOrderIndex;

    for (const dto of pageItems) {
      if (knownRepoIds.has(dto.id)) {
        encounteredKnown = true;
      } else {
        newRepos.push(this.mapDtoToStarredRepo(dto, orderIndex++));
      }
    }
    return { newRepos, encounteredKnown };
  }

  /**
   * Fetches a repository's README via GitHub REST API, Base64-decodes it, strips markdown
   * image/badge syntax, and truncates to the first 1,500 characters. Returns null on 404 or error.
   */
  async fetchTruncatedReadme(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<string | null> {
    try {
      if (signal?.aborted) throw createAbortError();

      const safeOwner = encodeURIComponent(owner);
      const safeRepo = encodeURIComponent(repo);
      const url = `https://api.github.com/repos/${safeOwner}/${safeRepo}/readme`;
      const token = this.tokenProvider().trim();

      const response = await this.rawFetch(url, token, signal);
      if (response.status === 404 || !response.ok) {
        return null;
      }
      const dto = (await response.json()) as GitHubReadmeDto;
      const encodedContent = dto.content?.trim();
      if (!encodedContent) return null;
      return GitHubSyncClient.decodeAndCleanReadme(encodedContent);
    } catch (err) {
      if (isAbortError(err) && signal?.aborted) {
        throw err;
      }
      return null;
    }
  }

  private mapDtoToStarredRepo(dto: GitHubRepoDto, orderIndex: number): StarredRepo {
    const ownerLogin = dto.owner?.login?.trim();
    const fallbackOwner = dto.full_name.includes('/')
      ? dto.full_name.slice(0, dto.full_name.indexOf('/'))
      : '';

    return createStarredRepo({
      id: dto.id,
      fullName: dto.full_name,
      name: dto.name,
      owner: ownerLogin || fallbackOwner,
      description: dto.description ?? null,
      htmlUrl: dto.html_url,
      language: dto.language ?? null,
      stargazersCount: dto.stargazers_count ?? 0,
      githubTopics: Array.isArray(dto.topics) ? dto.topics : [],
      updatedAt: dto.updated_at ?? '',
      starredOrderIndex: orderIndex,
    });
  }

  private async gitHubGet(
    urlString: string,
    token: string,
    signal?: AbortSignal,
  ): Promise<Response> {
    try {
      const response = await this.rawFetch(urlString, token, signal);
      if (!response.ok) {
        throw await this.buildHttpException(response);
      }
      return response;
    } catch (err) {
      if (isAbortError(err) && signal?.aborted) {
        throw err;
      }
      throw this.mapNetworkException(err);
    }
  }

  private async rawFetch(
    urlString: string,
    token: string,
    externalSignal?: AbortSignal,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token.length > 0) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      controller.abort();
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        throw createAbortError();
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      return await this.fetchFn(urlString, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        throw new GitHubApiException(
          'GitHub request timed out — please try again',
          err,
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  private async buildHttpException(response: Response): Promise<GitHubApiException> {
    const code = response.status;
    const rateRemaining = response.headers.get('X-RateLimit-Remaining');
    const rateResetHeader = response.headers.get('X-RateLimit-Reset');
    let errBody = '';
    try {
      errBody = await response.text();
    } catch {
      errBody = '';
    }

    let message: string;
    if (code === 401) {
      message = 'Invalid or expired GitHub token — check Settings';
    } else if (code === 403 || code === 429) {
      const isRateLimited =
        code === 429 ||
        rateRemaining === '0' ||
        errBody.toLowerCase().includes('rate limit');
      if (isRateLimited) {
        message = GitHubSyncClient.formatRateLimitMessage(rateResetHeader);
      } else {
        message = 'GitHub access forbidden (403) — verify your token permissions';
      }
    } else {
      message = `GitHub API error (HTTP ${code})`;
    }
    return new GitHubApiException(message);
  }

  private mapNetworkException(err: unknown): GitHubApiException {
    if (err instanceof GitHubApiException) return err;
    if (err instanceof TypeError) {
      return new GitHubApiException(
        'No internet connection — check your network and try again',
        err,
      );
    }
    if (err instanceof Error) {
      return new GitHubApiException(err.message || 'GitHub sync failed', err);
    }
    return new GitHubApiException('GitHub sync failed', err);
  }

  static parseNextLinkUrl(linkHeader: string | null | undefined): string | null {
    if (!linkHeader || linkHeader.trim().length === 0) return null;
    const match = LINK_NEXT_REGEX.exec(linkHeader);
    return match?.[1] ?? null;
  }

  static formatRateLimitMessage(
    rateResetEpochSecondsHeader: string | null | undefined,
  ): string {
    const trimmed = rateResetEpochSecondsHeader?.trim();
    const epochSeconds = trimmed ? Number.parseInt(trimmed, 10) : Number.NaN;
    if (Number.isFinite(epochSeconds) && epochSeconds > 0) {
      const resetTime = new Date(epochSeconds * 1000).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      });
      return `GitHub rate limit exceeded — resets at ${resetTime}`;
    }
    return 'GitHub rate limit exceeded — try again later';
  }

  static decodeAndCleanReadme(base64Content: string): string | null {
    const sanitized = base64Content.replace(/[\r\n]/g, '').trim();
    if (!sanitized) return null;
    const decoded = decodeBase64Utf8(sanitized);
    if (decoded === null) return null;
    return GitHubSyncClient.cleanReadmeMarkdown(decoded);
  }

  static cleanReadmeMarkdown(rawMarkdown: string): string {
    const stripped = rawMarkdown
      .replace(LINKED_BADGE_REGEX, '')
      .replace(REF_BADGE_REGEX, '')
      .replace(IMAGE_REGEX, '')
      .replace(REF_IMAGE_REGEX, '')
      .replace(HTML_IMG_REGEX, '')
      .replace(/\r\n/g, '\n')
      .replace(MULTI_NEWLINE_REGEX, '\n\n')
      .trim();
    return stripped.slice(0, 1500);
  }
}
