// dispatchHost.ts — webview ⇄ host 往返桥（spec H T3）。
//
// webview 内**无 console 出口**（webview console 不回传 host）→ 一切异常反馈走
// `report` 通道上行；相对文件读、导出写盘、外链打开同理走消息面。
//
// 请求/响应按 id 配对（`createRequestIdFactory`——与 host 侧同源的单调 id 语义）。
import {
  createRequestIdFactory,
  type GrammarAssetEntry,
  type HostToWebview,
  type WebviewToHost
} from '../host/protocol';

/** webview 侧的 VSCode API 面（postMessage 单向通道） */
export interface WebviewApi {
  postMessage(message: unknown): void;
}

/** 桥的构造入参 */
export interface HostBridgeOptions {
  /** VSCode webview API */
  api: WebviewApi;
  /** 请求 id 分配器（缺省自建——每个 webview 一个实例） */
  nextId?: () => number;
}

/** 按路径读文件的结果 */
export interface FileReadResult {
  bytes: Uint8Array | null;
  error?: string;
}

/** 导出结果 */
export interface ExportResult {
  ok: boolean;
  path?: string;
  error?: string;
}

/** 嵌套附件另存结果（host save-attachment-result） */
export interface SaveAttachmentResult {
  ok: boolean;
  path?: string;
  error?: string;
}

/** 在线 grammar 按需 ensure 结果 */
export type EnsureGrammarResult =
  | {
      ok: true;
      lang: string;
      entry: GrammarAssetEntry;
      grammarsBase: string;
      queriesBase: string;
    }
  | { ok: false; reason: string };

/** 在线 foreign 资产按需 ensure 结果 */
export type EnsureForeignAssetsResult =
  | { ok: true; package: string; base: string }
  | { ok: false; reason: string };

/** foreign ensure 默认等待上限（毫秒；超时落失败回执，避免错误卡永久挂起） */
export const DEFAULT_ENSURE_FOREIGN_TIMEOUT_MS = 120_000;

/** host 往返桥（webview 侧） */
export class HostBridge {
  private readonly api: WebviewApi;
  private readonly nextId: () => number;
  private readonly pendingFiles = new Map<number, (result: FileReadResult) => void>();
  private readonly pendingExports = new Map<number, (result: ExportResult) => void>();
  private readonly pendingStats = new Map<number, (exists: boolean) => void>();
  private readonly pendingAttachments = new Map<number, (result: SaveAttachmentResult) => void>();
  private readonly pendingGrammars = new Map<number, (result: EnsureGrammarResult) => void>();
  private readonly pendingForeignAssets = new Map<
    number,
    (result: EnsureForeignAssetsResult) => void
  >();

  constructor(options: HostBridgeOptions) {
    this.api = options.api;
    this.nextId = options.nextId ?? createRequestIdFactory();
  }

  /** 上报就绪（宿主据此投递 init——就绪握手，见 protocol.ts 的 ready 约定） */
  ready(): void {
    const message: WebviewToHost = { kind: 'ready' };
    this.api.postMessage(message);
  }

  /** 按路径读文件（相对链接/相对图片探测面，spec §7 ①②） */
  readFile(path: string): Promise<Uint8Array | null> {
    const id = this.nextId();
    const promise = new Promise<FileReadResult>((resolve) => {
      this.pendingFiles.set(id, resolve);
    });
    const message: WebviewToHost = { kind: 'read-file', id, path };
    this.api.postMessage(message);
    return promise.then((result) => result.bytes);
  }

  /** 存在性探测（**只 stat 不读字节**）——相对链接解析用（避免整文件读入判存在） */
  statFile(path: string): Promise<boolean> {
    const id = this.nextId();
    const promise = new Promise<boolean>((resolve) => {
      this.pendingStats.set(id, resolve);
    });
    const message: WebviewToHost = { kind: 'stat-file', id, path };
    this.api.postMessage(message);
    return promise;
  }

  /** 导出 HTML（宿主 showSaveDialog + 写盘；返回落盘路径，未落盘为 null） */
  exportHtml(html: string, suggestedName: string): Promise<string | null> {
    const id = this.nextId();
    const promise = new Promise<ExportResult>((resolve) => {
      this.pendingExports.set(id, resolve);
    });
    const message: WebviewToHost = { kind: 'export-html', id, html, suggestedName };
    this.api.postMessage(message);
    return promise.then((result) => (result.ok && result.path ? result.path : null));
  }

  /**
   * 嵌套附件另存（宿主 showSaveDialog + 写盘）。返回回执（ok/path/error）供调用方
   * 呈现保存/取消/失败反馈；id 由本侧单调分配，响应经 save-attachment-result 配对。
   */
  saveAttachment(name: string, bytes: Uint8Array): Promise<SaveAttachmentResult> {
    const id = this.nextId();
    const promise = new Promise<SaveAttachmentResult>((resolve) => {
      this.pendingAttachments.set(id, resolve);
    });
    const message: WebviewToHost = { kind: 'save-attachment', id, name, bytes };
    this.api.postMessage(message);
    return promise;
  }

  /** 在线 grammar 按需 ensure（host 下载缓存后回 grammar-ready/failed） */
  ensureGrammar(lang: string): Promise<EnsureGrammarResult> {
    const id = this.nextId();
    const promise = new Promise<EnsureGrammarResult>((resolve) => {
      this.pendingGrammars.set(id, resolve);
    });
    const message: WebviewToHost = { kind: 'ensure-grammar', id, lang };
    this.api.postMessage(message);
    return promise;
  }

  /**
   * 在线 foreign 资产按需 ensure（host 下载缓存后回 foreign-assets-ready/failed）。
   * 默认 120s 超时（大资产包下载+解包）：超时清理 pending 并回 { ok:false, reason:'timeout' }，迟到回执忽略。
   */
  ensureForeignAssets(
    pkg: string,
    timeoutMs: number = DEFAULT_ENSURE_FOREIGN_TIMEOUT_MS
  ): Promise<EnsureForeignAssetsResult> {
    const id = this.nextId();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const promise = new Promise<EnsureForeignAssetsResult>((resolve) => {
      this.pendingForeignAssets.set(id, (result) => {
        if (timer !== undefined) clearTimeout(timer);
        resolve(result);
      });
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timer = setTimeout(() => {
          if (this.pendingForeignAssets.delete(id)) resolve({ ok: false, reason: 'timeout' });
        }, timeoutMs);
        (timer as unknown as { unref?: () => void }).unref?.();
      }
    });
    const message: WebviewToHost = { kind: 'ensure-foreign-assets', id, package: pkg };
    this.api.postMessage(message);
    return promise;
  }

  /** 打开外部链接（经宿主原生 open——不经 webview 导航） */
  openExternal(url: string): void {
    const message: WebviewToHost = { kind: 'open-external', url };
    this.api.postMessage(message);
  }

  /** 请求宿主把当前文档切到该相对路径（spec §7 ①） */
  navigate(path: string): void {
    const message: WebviewToHost = { kind: 'navigate', path };
    this.api.postMessage(message);
  }

  /** 上报 toc 折叠态（宿主持久化到 workspaceState——spec §4.2） */
  setTocCollapsed(collapsed: boolean): void {
    const message: WebviewToHost = { kind: 'toc-collapsed', collapsed };
    this.api.postMessage(message);
  }

  /** 上报（webview 无 console 出口 → 走 host 通道） */
  report(level: 'warn' | 'error', message: string): void {
    const payload: WebviewToHost = { kind: 'report', level, message };
    this.api.postMessage(payload);
  }

  /** 宿主消息入口（按 id 配对响应） */
  handleMessage(message: HostToWebview): void {
    switch (message.kind) {
      case 'file-bytes': {
        const resolve = this.pendingFiles.get(message.id);
        if (!resolve) return;
        this.pendingFiles.delete(message.id);
        resolve({ bytes: message.bytes, error: message.error });
        return;
      }
      case 'file-stat': {
        const resolve = this.pendingStats.get(message.id);
        if (!resolve) return;
        this.pendingStats.delete(message.id);
        resolve(message.exists);
        return;
      }
      case 'export-result': {
        const resolve = this.pendingExports.get(message.id);
        if (!resolve) return;
        this.pendingExports.delete(message.id);
        resolve({ ok: message.ok, path: message.path, error: message.error });
        return;
      }
      case 'save-attachment-result': {
        const resolve = this.pendingAttachments.get(message.id);
        if (!resolve) return;
        this.pendingAttachments.delete(message.id);
        resolve({ ok: message.ok, path: message.path, error: message.error });
        return;
      }
      case 'grammar-ready': {
        const resolve = this.pendingGrammars.get(message.id);
        if (!resolve) return;
        this.pendingGrammars.delete(message.id);
        resolve({
          ok: true,
          lang: message.lang,
          entry: message.entry,
          grammarsBase: message.grammarsBase,
          queriesBase: message.queriesBase
        });
        return;
      }
      case 'grammar-failed': {
        const resolve = this.pendingGrammars.get(message.id);
        if (!resolve) return;
        this.pendingGrammars.delete(message.id);
        resolve({ ok: false, reason: message.reason });
        return;
      }
      case 'foreign-assets-ready': {
        const resolve = this.pendingForeignAssets.get(message.id);
        if (!resolve) return;
        this.pendingForeignAssets.delete(message.id);
        resolve({ ok: true, package: message.package, base: message.base });
        return;
      }
      case 'foreign-assets-failed': {
        const resolve = this.pendingForeignAssets.get(message.id);
        if (!resolve) return;
        this.pendingForeignAssets.delete(message.id);
        resolve({ ok: false, reason: message.reason });
        return;
      }
      default:
        return;
    }
  }
}
