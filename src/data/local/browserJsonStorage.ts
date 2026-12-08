export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

class InMemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

function resolveDefaultStorage(): StorageLike {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      const testKey = '__starvault_storage_probe__';
      globalThis.localStorage.setItem(testKey, '1');
      globalThis.localStorage.removeItem(testKey);
      return globalThis.localStorage;
    }
  } catch {
    // Fallback to in-memory storage when localStorage is unavailable (SSR, Node/Vitest, private mode)
  }
  return new InMemoryStorage();
}

/**
 * Browser localStorage JSON persistence layer with automatic in-memory fallback
 * for Node/Vitest environments and cross-tab `storage` event notifications.
 */
export class BrowserJsonStorage {
  private readonly backend: StorageLike;

  constructor(backend?: StorageLike) {
    this.backend = backend ?? resolveDefaultStorage();
  }

  read<T>(key: string, parser: (raw: unknown) => T): T | null {
    try {
      const raw = this.backend.getItem(key);
      if (!raw || raw.trim().length === 0) return null;
      const parsed: unknown = JSON.parse(raw);
      return parser(parsed);
    } catch {
      return null;
    }
  }

  write<T>(key: string, value: T): void {
    const encoded = JSON.stringify(value);
    try {
      this.backend.setItem(key, encoded);
    } catch (err) {
      const isQuota =
        err instanceof DOMException &&
        (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
      if (isQuota) {
        throw new Error(
          'Browser storage quota exceeded — export a JSON backup and clear local cache if needed.',
        );
      }
      throw err;
    }
  }

  remove(key: string): void {
    this.backend.removeItem(key);
  }

  stringify<T>(value: T): string {
    return JSON.stringify(value, null, 2);
  }

  parse<T>(rawJson: string, parser: (raw: unknown) => T): T {
    const parsed: unknown = JSON.parse(rawJson);
    return parser(parsed);
  }

  /**
   * Subscribes to cross-tab `storage` events for the specified keys.
   * Returns an unsubscribe function.
   */
  subscribeExternalChanges(
    keys: readonly string[],
    onChange: (changedKey: string) => void,
  ): () => void {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return () => {};
    }
    const keySet = new Set(keys);
    const handler = (event: StorageEvent) => {
      if (event.key === null) {
        // localStorage.clear() was invoked in another tab
        for (const k of keys) {
          onChange(k);
        }
        return;
      }
      if (keySet.has(event.key)) {
        onChange(event.key);
      }
    };
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('storage', handler);
    };
  }
}

export function createInMemoryStorage(): BrowserJsonStorage {
  return new BrowserJsonStorage(new InMemoryStorage());
}
