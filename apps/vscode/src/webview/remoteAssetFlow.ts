// remoteAssetFlow.ts — webview 侧在线 grammar 按需 ensure 流程（Task 12）。
//
// 职责：
// - 缺失语言（非本地 grammar 清单内）触发 bridge.ensureGrammar(lang)
// - 同一语言在飞去重（大小写归一）；失败后本会话不重复请求（reset 可重试）
// - 成功：更新 assets.grammars（保留 entry.base）与 assets.queriesBases[lang]，
//   回调 onGrammarReady（供 main 重启高亮 worker 并重渲）
// - 离线策略 / 非 tree-sitter 引擎不发请求
// - 超时 / 异常 / host 失败一律落 hljs 回退（返回 false + onFailure 可见面）
import type {
  AssetUris,
  GrammarAssetEntry,
  RemoteLanguageTable,
  WebviewSettings
} from '../host/protocol';
import { hasLocalGrammar } from './assets';

export interface GrammarEnsureSuccess {
  ok: true;
  lang: string;
  entry: GrammarAssetEntry;
  grammarsBase: string;
  queriesBase: string;
}

export interface GrammarEnsureFailure {
  ok: false;
  reason: string;
}

export type GrammarEnsureResult = GrammarEnsureSuccess | GrammarEnsureFailure;

export interface GrammarEnsureBridge {
  ensureGrammar(lang: string): Promise<GrammarEnsureResult>;
}

export interface GrammarEnsurerOptions {
  assets: AssetUris;
  getSettings: () => WebviewSettings;
  bridge: GrammarEnsureBridge;
  remoteEnabled: boolean;
  onGrammarReady?: (lang: string, entry: GrammarAssetEntry) => void;
  onFailure?: (lang: string, reason: string) => void;
  /** ensure 等待上限（默认 15s；超时落 hljs 回退） */
  timeoutMs?: number;
  /** 远端语言表（host 推送；完整表未命中语言时门控 silent no-op） */
  getRemoteTable?: () => RemoteLanguageTable | null;
}

const DEFAULT_ENSURE_TIMEOUT_MS = 15_000;

export class GrammarEnsurer {
  private readonly assets: AssetUris;
  private readonly getSettings: () => WebviewSettings;
  private readonly bridge: GrammarEnsureBridge;
  private readonly remoteEnabled: boolean;
  private readonly onGrammarReady?: (lang: string, entry: GrammarAssetEntry) => void;
  private readonly onFailure?: (lang: string, reason: string) => void;
  private readonly timeoutMs: number;
  private readonly getRemoteTable?: () => RemoteLanguageTable | null;
  private readonly pending = new Map<string, Promise<boolean>>();
  private readonly failed = new Map<string, string>();

  constructor(options: GrammarEnsurerOptions) {
    this.assets = options.assets;
    this.getSettings = options.getSettings;
    this.bridge = options.bridge;
    this.remoteEnabled = options.remoteEnabled;
    this.onGrammarReady = options.onGrammarReady;
    this.onFailure = options.onFailure;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_ENSURE_TIMEOUT_MS;
    this.getRemoteTable = options.getRemoteTable;
  }

  /** 该语言是否处于 ensure 在飞状态。 */
  isPending(lang: string): boolean {
    return this.pending.has(normalizeKey(lang));
  }

  /** 清除失败记忆（下次打开/重试场景可重新发 ensure）。 */
  reset(): void {
    this.failed.clear();
  }

  /**
   * 确保语言 grammar 可用。返回 true 表示本地已有或远端 ensure 成功；false 表示
   * 离线/引擎不适用/失败（调用方保持 hljs 回退）。
   */
  ensure(rawLang: string, settingsOverride?: WebviewSettings): Promise<boolean> {
    const requested = typeof rawLang === 'string' ? rawLang.trim() : '';
    if (requested === '') return Promise.resolve(false);
    if (!this.remoteEnabled) return Promise.resolve(false);
    const currentSettings = settingsOverride ?? this.getSettings();
    if (currentSettings.highlightEngine !== 'tree-sitter') return Promise.resolve(false);
    if (hasLocalGrammar(this.assets.grammars, requested)) return Promise.resolve(true);
    const remoteTable = this.getRemoteTable?.() ?? null;
    if (remoteTable?.complete === true && !remoteTableHasLanguage(remoteTable, requested)) {
      return Promise.resolve(false);
    }
    const key = normalizeKey(requested);
    if (this.failed.has(key)) return Promise.resolve(false);
    const existing = this.pending.get(key);
    if (existing) return existing;

    const task = this.runEnsure(requested, key).finally(() => {
      if (this.pending.get(key) === task) this.pending.delete(key);
    });
    this.pending.set(key, task);
    return task;
  }

  private async runEnsure(requested: string, key: string): Promise<boolean> {
    let result: GrammarEnsureResult;
    try {
      result = await this.withTimeout(this.bridge.ensureGrammar(requested));
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      this.failed.set(key, reason);
      this.onFailure?.(key, reason);
      return false;
    }
    if (!result.ok) {
      const reason = result.reason || 'unknown';
      this.failed.set(key, reason);
      this.onFailure?.(key, reason);
      return false;
    }
    const entry: GrammarAssetEntry = result.entry;
    this.assets.grammars[result.lang] = entry;
    const queriesBases = (this.assets.queriesBases ??= {});
    queriesBases[result.lang] = result.queriesBase;
    this.onGrammarReady?.(result.lang, entry);
    return true;
  }

  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) return promise;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('remote grammar ensure timed out'));
      }, this.timeoutMs);
      (timer as unknown as { unref?: () => void }).unref?.();
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err: unknown) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }
}

function normalizeKey(lang: string): string {
  return lang.trim().toLowerCase();
}

/** 远端语言表是否含该语言（大小写不敏感、trim 后匹配 languages 键或任一条目 aliases）。 */
export function remoteTableHasLanguage(table: RemoteLanguageTable, rawLang: string): boolean {
  const key = normalizeKey(rawLang);
  if (key === '') return false;
  for (const [lang, entry] of Object.entries(table.languages)) {
    if (normalizeKey(lang) === key) return true;
    if (entry.aliases?.some((alias) => normalizeKey(alias) === key)) return true;
  }
  return false;
}
