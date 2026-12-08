import { isAbortError } from '../githubSyncClient';

export class AiHttpException extends Error {
  readonly statusCode: number;
  override readonly cause?: unknown;

  constructor(statusCode: number, message: string, cause?: unknown) {
    super(message);
    this.name = 'AiHttpException';
    this.statusCode = statusCode;
    this.cause = cause;
  }
}

export interface AiTestKeyParams {
  apiKey: string;
  modelId: string;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface AiGenerateJsonParams {
  apiKey: string;
  modelId: string;
  baseUrl?: string;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
}

export interface AiProvider {
  testKey(params: AiTestKeyParams): Promise<string>;
  generateJson(params: AiGenerateJsonParams): Promise<string>;
}

const AI_REQUEST_TIMEOUT_MS = 45_000;

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractApiErrorMessage(code: number, errBody: string): string {
  let parsedMsg: string | null = null;
  try {
    const elem: unknown = JSON.parse(errBody);
    if (isRecord(elem)) {
      if (isRecord(elem.error) && typeof elem.error.message === 'string') {
        parsedMsg = elem.error.message;
      } else if (typeof elem.message === 'string') {
        parsedMsg = elem.message;
      }
    } else if (Array.isArray(elem) && elem.length > 0 && isRecord(elem[0])) {
      const first = elem[0];
      if (isRecord(first.error) && typeof first.error.message === 'string') {
        parsedMsg = first.error.message;
      }
    }
  } catch {
    // ignore parse failure
  }

  if (parsedMsg && parsedMsg.trim().length > 0) {
    return `HTTP ${code}: ${parsedMsg}`;
  }
  if (errBody.trim().length > 0) {
    return `HTTP ${code}: ${errBody.slice(0, 180)}`;
  }
  return `AI request failed (HTTP ${code})`;
}

function mapAiNetworkException(err: unknown): AiHttpException {
  if (err instanceof AiHttpException) return err;
  if (err instanceof TypeError) {
    return new AiHttpException(
      0,
      'Network or browser CORS/HTTPS error — verify your connection and that the AI endpoint allows browser requests',
      err,
    );
  }
  if (err instanceof Error) {
    return new AiHttpException(0, err.message || 'AI request failed', err);
  }
  return new AiHttpException(0, 'AI request failed', err);
}

async function postJsonWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  headers: Record<string, string>,
  body: string,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw createAbortError();
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, AI_REQUEST_TIMEOUT_MS);

  try {
    return await fetchFn(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new AiHttpException(0, 'AI request timed out — please try again', err);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export class GeminiAiProvider implements AiProvider {
  private readonly fetchFn: typeof fetch;

  constructor(fetchFn?: typeof fetch) {
    this.fetchFn = fetchFn ?? ((input, init) => globalThis.fetch(input, init));
  }

  async testKey(params: AiTestKeyParams): Promise<string> {
    return this.executeRequest({
      apiKey: params.apiKey,
      modelId: params.modelId,
      systemPrompt: null,
      userPrompt: 'Reply with OK',
      expectJson: false,
      signal: params.signal,
    });
  }

  async generateJson(params: AiGenerateJsonParams): Promise<string> {
    return this.executeRequest({
      apiKey: params.apiKey,
      modelId: params.modelId,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      expectJson: true,
      signal: params.signal,
    });
  }

  private async executeRequest(opts: {
    apiKey: string;
    modelId: string;
    systemPrompt: string | null;
    userPrompt: string;
    expectJson: boolean;
    signal?: AbortSignal;
  }): Promise<string> {
    try {
      const cleanKey = opts.apiKey.trim();
      if (!cleanKey) {
        throw new AiHttpException(0, 'Enter your Gemini API key in Settings first.');
      }
      const cleanModel = opts.modelId.trim() || 'gemini-3.5-flash-lite';
      const encodedModel = encodeURIComponent(cleanModel);
      const encodedKey = encodeURIComponent(cleanKey);
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent?key=${encodedKey}`;

      const payload: Record<string, unknown> = {
        contents: [
          {
            role: 'user',
            parts: [{ text: opts.userPrompt }],
          },
        ],
        generationConfig: opts.expectJson
          ? {
              responseMimeType: 'application/json',
              temperature: 0.2,
            }
          : {
              maxOutputTokens: 16,
              temperature: 0.0,
            },
      };

      if (opts.systemPrompt && opts.systemPrompt.trim().length > 0) {
        payload.systemInstruction = {
          parts: [{ text: opts.systemPrompt }],
        };
      }

      const response = await postJsonWithTimeout(
        this.fetchFn,
        endpoint,
        { 'Content-Type': 'application/json; charset=UTF-8' },
        JSON.stringify(payload),
        opts.signal,
      );

      if (!response.ok) {
        let errBody = '';
        try {
          errBody = await response.text();
        } catch {
          errBody = '';
        }
        throw new AiHttpException(
          response.status,
          extractApiErrorMessage(response.status, errBody),
        );
      }

      const root: unknown = await response.json();
      const text = this.extractGeminiText(root);
      if (!text) {
        throw new AiHttpException(500, 'Gemini returned an empty response.');
      }
      return text.trim();
    } catch (err) {
      if (isAbortError(err) && opts.signal?.aborted) {
        throw err;
      }
      throw mapAiNetworkException(err);
    }
  }

  private extractGeminiText(root: unknown): string | null {
    if (!isRecord(root)) return null;
    const candidates = root.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const first = candidates[0];
    if (!isRecord(first)) return null;
    const content = first.content;
    if (!isRecord(content)) return null;
    const parts = content.parts;
    if (!Array.isArray(parts)) return null;
    const joined = parts
      .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
      .join('');
    return joined.trim().length > 0 ? joined : null;
  }
}

export class OpenAiCompatibleProvider implements AiProvider {
  static readonly DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';

  private readonly fetchFn: typeof fetch;

  constructor(fetchFn?: typeof fetch) {
    this.fetchFn = fetchFn ?? ((input, init) => globalThis.fetch(input, init));
  }

  static resolveOpenAiEndpoint(configuredUrl: string): string {
    const trimmed = configuredUrl.trim().replace(/\/+$/, '');
    if (!trimmed) return OpenAiCompatibleProvider.DEFAULT_ENDPOINT;
    const lower = trimmed.toLowerCase();
    if (lower.endsWith('/chat/completions')) return trimmed;
    if (lower.endsWith('/v1')) {
      return `${trimmed}/chat/completions`;
    }
    return trimmed;
  }

  async testKey(params: AiTestKeyParams): Promise<string> {
    return this.executeChatCompletion({
      apiKey: params.apiKey,
      modelId: params.modelId,
      baseUrl: params.baseUrl ?? '',
      systemPrompt: null,
      userPrompt: 'Reply with OK',
      maxTokens: 16,
      signal: params.signal,
    });
  }

  async generateJson(params: AiGenerateJsonParams): Promise<string> {
    return this.executeChatCompletion({
      apiKey: params.apiKey,
      modelId: params.modelId,
      baseUrl: params.baseUrl ?? '',
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      maxTokens: null,
      signal: params.signal,
    });
  }

  private async executeChatCompletion(opts: {
    apiKey: string;
    modelId: string;
    baseUrl: string;
    systemPrompt: string | null;
    userPrompt: string;
    maxTokens: number | null;
    signal?: AbortSignal;
  }): Promise<string> {
    try {
      const cleanKey = opts.apiKey.trim();
      if (!cleanKey) {
        throw new AiHttpException(0, 'Enter your API key in Settings first.');
      }
      const cleanModel = opts.modelId.trim() || 'gpt-4o-mini';
      const endpoint = OpenAiCompatibleProvider.resolveOpenAiEndpoint(opts.baseUrl);

      const messages: Array<{ role: string; content: string }> = [];
      if (opts.systemPrompt && opts.systemPrompt.trim().length > 0) {
        messages.push({ role: 'system', content: opts.systemPrompt });
      }
      messages.push({ role: 'user', content: opts.userPrompt });

      const payload: Record<string, unknown> = {
        model: cleanModel,
        messages,
        temperature: opts.maxTokens !== null ? 0.0 : 0.2,
      };
      if (opts.maxTokens !== null) {
        payload.max_tokens = opts.maxTokens;
      }

      const response = await postJsonWithTimeout(
        this.fetchFn,
        endpoint,
        {
          'Content-Type': 'application/json; charset=UTF-8',
          Authorization: `Bearer ${cleanKey}`,
        },
        JSON.stringify(payload),
        opts.signal,
      );

      if (!response.ok) {
        let errBody = '';
        try {
          errBody = await response.text();
        } catch {
          errBody = '';
        }
        throw new AiHttpException(
          response.status,
          extractApiErrorMessage(response.status, errBody),
        );
      }

      const root: unknown = await response.json();
      if (!isRecord(root) || !Array.isArray(root.choices) || root.choices.length === 0) {
        throw new AiHttpException(500, 'Provider returned an empty response.');
      }
      const first = root.choices[0];
      if (
        !isRecord(first) ||
        !isRecord(first.message) ||
        typeof first.message.content !== 'string' ||
        first.message.content.trim().length === 0
      ) {
        throw new AiHttpException(500, 'Provider returned an empty response.');
      }
      return first.message.content.trim();
    } catch (err) {
      if (isAbortError(err) && opts.signal?.aborted) {
        throw err;
      }
      throw mapAiNetworkException(err);
    }
  }
}
