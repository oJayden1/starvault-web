import {
  type AiProviderType,
  type AiSearchResultItem,
  type StarredRepo,
  type VaultPreferences,
} from '../../model/models';
import { isAbortError } from '../githubSyncClient';
import {
  AiJsonParser,
  type BatchRepoAiItem,
  type SingleRepoAiResult,
} from './aiJsonParser';
import {
  AiHttpException,
  type AiProvider,
  GeminiAiProvider,
  OpenAiCompatibleProvider,
} from './aiProvider';

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(
        typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }),
      );
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        typeof DOMException !== 'undefined'
          ? new DOMException('The operation was aborted.', 'AbortError')
          : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }),
      );
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface StarVaultAiServiceOptions {
  geminiProvider?: AiProvider;
  openAiProvider?: AiProvider;
  initialBackoffMs?: number;
}

export class StarVaultAiService {
  private readonly geminiProvider: AiProvider;
  private readonly openAiProvider: AiProvider;
  private readonly initialBackoffMs: number;

  constructor(options: StarVaultAiServiceOptions = {}) {
    this.geminiProvider = options.geminiProvider ?? new GeminiAiProvider();
    this.openAiProvider = options.openAiProvider ?? new OpenAiCompatibleProvider();
    this.initialBackoffMs = options.initialBackoffMs ?? 2_000;
  }

  private providerFor(type: AiProviderType): AiProvider {
    return type === 'OPENAI_COMPATIBLE' ? this.openAiProvider : this.geminiProvider;
  }

  async testAiKey(prefs: VaultPreferences, signal?: AbortSignal): Promise<string> {
    const provider = this.providerFor(prefs.aiProvider);
    return provider.testKey({
      apiKey: prefs.aiApiKey,
      modelId: prefs.aiModelId,
      baseUrl: prefs.customBaseUrl,
      signal,
    });
  }

  async analyzeSingleRepo(
    repo: StarredRepo,
    existingTagVocabulary: readonly string[],
    truncatedReadme: string | null,
    prefs: VaultPreferences,
    signal?: AbortSignal,
  ): Promise<SingleRepoAiResult> {
    const provider = this.providerFor(prefs.aiProvider);
    const systemPrompt = [
      'You organize GitHub starred repositories.',
      'Respond ONLY with valid JSON matching:',
      '{"summary": "One crisp plain-English sentence explaining what this tool does and who it is for.", "tags": ["tag1", "tag2", "tag3"]}',
      'Rules:',
      '- Maximum 3 concise lowercase tags (use kebab-case if multi-word).',
      "- Reuse tags from the user's existing tag vocabulary whenever they fit.",
      '- No markdown fences, no commentary outside JSON.',
    ].join('\n');

    const vocabText = existingTagVocabulary.slice(0, 60).join(', ') || '(none yet)';
    const promptLines = [
      `Repository: ${repo.fullName}`,
      `Language: ${repo.language ?? 'Unknown'}`,
      `GitHub Description: ${repo.description ?? '(none)'}`,
      `GitHub Topics: ${repo.githubTopics.join(', ') || '(none)'}`,
      `Existing User Tag Vocabulary: ${vocabText}`,
    ];
    if (truncatedReadme && truncatedReadme.trim().length > 0) {
      promptLines.push('README Excerpt:', truncatedReadme);
    }

    const rawText = await this.executeWithRetry(
      () =>
        provider.generateJson({
          apiKey: prefs.aiApiKey,
          modelId: prefs.aiModelId,
          baseUrl: prefs.customBaseUrl,
          systemPrompt,
          userPrompt: promptLines.join('\n'),
          signal,
        }),
      3,
      signal,
    );

    const parsed = AiJsonParser.parseSingleRepoResult(rawText);
    if (!parsed) {
      throw new Error(`AI returned invalid JSON for ${repo.fullName}`);
    }
    return parsed;
  }

  async analyzeRepoBatch(
    reposWithOptionalReadme: ReadonlyArray<readonly [StarredRepo, string | null]>,
    existingTagVocabulary: readonly string[],
    prefs: VaultPreferences,
    maxRetries = 3,
    signal?: AbortSignal,
  ): Promise<BatchRepoAiItem[]> {
    const provider = this.providerFor(prefs.aiProvider);
    const systemPrompt = [
      'You organize GitHub starred repositories in batches.',
      'For EVERY repository provided, produce a JSON object in a JSON array:',
      '[{"id": 12345, "summary": "One crisp plain-English sentence explaining what this tool does and who it is for.", "tags": ["tag1", "tag2", "tag3"]}]',
      'Rules:',
      '- Return ONLY a valid JSON array. No markdown code fences.',
      '- Preserve each numeric "id" exactly.',
      '- Maximum 3 concise lowercase tags per repo (kebab-case).',
      "- Prefer reusing tags from the user's existing tag vocabulary when appropriate.",
    ].join('\n');

    const vocabText = existingTagVocabulary.slice(0, 60).join(', ') || '(none yet)';
    const lines: string[] = [`Existing User Tag Vocabulary: ${vocabText}`, ''];
    for (const [repo, readme] of reposWithOptionalReadme) {
      lines.push(
        '---',
        `ID: ${repo.id}`,
        `Name: ${repo.fullName}`,
        `Language: ${repo.language ?? 'Unknown'}`,
        `Description: ${repo.description ?? '(none)'}`,
        `Topics: ${repo.githubTopics.join(', ') || '(none)'}`,
      );
      if (readme && readme.trim().length > 0) {
        lines.push(`README Excerpt: ${readme}`);
      }
    }

    const rawText = await this.executeWithRetry(
      () =>
        provider.generateJson({
          apiKey: prefs.aiApiKey,
          modelId: prefs.aiModelId,
          baseUrl: prefs.customBaseUrl,
          systemPrompt,
          userPrompt: lines.join('\n'),
          signal,
        }),
      maxRetries,
      signal,
    );

    return AiJsonParser.parseBatchRepoResults(rawText, (err) => {
      console.warn('[StarVaultAiService]', err);
    });
  }

  async semanticSearch(
    query: string,
    repos: readonly StarredRepo[],
    prefs: VaultPreferences,
    signal?: AbortSignal,
  ): Promise<AiSearchResultItem[]> {
    if (repos.length === 0) return [];
    const provider = this.providerFor(prefs.aiProvider);
    const compactIndex = AiJsonParser.buildCompactSearchIndex(repos);

    const systemPrompt = [
      "You are a semantic search engine for a developer's GitHub starred repositories.",
      'Given a natural-language query and a pipe-delimited index (ID|name|language|tags|summary),',
      'return ONLY a JSON array of up to 15 best matching repositories ranked from best to worst:',
      '[{"id": 12345, "reason": "Short 1-sentence reason why this matches"}]',
      'Rules:',
      '- Return ONLY valid JSON array (empty array [] if nothing matches). No markdown fences.',
      '- Only use numeric IDs that exist in the index.',
      '- Keep each reason concise (1 short sentence).',
    ].join('\n');

    const userPrompt = [
      `User Query: ${query.trim()}`,
      '',
      'Repository Index:',
      compactIndex,
    ].join('\n');

    const rawText = await this.executeWithRetry(
      () =>
        provider.generateJson({
          apiKey: prefs.aiApiKey,
          modelId: prefs.aiModelId,
          baseUrl: prefs.customBaseUrl,
          systemPrompt,
          userPrompt,
          signal,
        }),
      3,
      signal,
    );

    const byId = new Map<number, StarredRepo>(repos.map((r) => [r.id, r]));
    const parsedMatches = AiJsonParser.parseAiSearchResults(rawText, (err) => {
      console.warn('[StarVaultAiService]', err);
    });

    const results: AiSearchResultItem[] = [];
    for (const match of parsedMatches) {
      const repo = byId.get(match.id);
      if (!repo) continue;
      results.push({
        repo,
        reason: match.reason || 'Matches your query',
      });
    }
    return results;
  }

  private async executeWithRetry(
    block: () => Promise<string>,
    maxRetries = 3,
    signal?: AbortSignal,
  ): Promise<string> {
    let attempt = 0;
    let backoffMs = this.initialBackoffMs;
    while (true) {
      try {
        return await block();
      } catch (err) {
        if (isAbortError(err)) throw err;
        const retryable =
          err instanceof AiHttpException &&
          (err.statusCode === 429 || err.statusCode === 503);
        if (!retryable || attempt >= maxRetries) {
          throw err;
        }
        attempt++;
        console.warn(
          `[StarVaultAiService] AI provider returned HTTP ${err.statusCode}, retrying (${attempt}/${maxRetries}) in ${backoffMs}ms`,
        );
        await sleepAbortable(backoffMs, signal);
        backoffMs *= 2;
      }
    }
  }
}
