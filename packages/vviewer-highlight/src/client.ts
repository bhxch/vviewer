import type {
  HighlightContext,
  HighlightInterval,
  HighlightRequest,
  HighlightResponse,
  OutlineEntry,
  OutlineResponse,
} from './types';
import type { InitMessage, InitProgressFrame, WorkerInit } from './worker';
import type { HighlightErrorCode } from './errors';

/**
 * 取消的请求 reject 此错误（name 为 HighlightCanceled）。
 *
 * 收编（design 2026-11-28 L6 Task 6，T3 RemoteComputeError / T5 HexSourceRangeError
 * 先例）：类定义、name 身份与全部 instanceof 消费保留（render-text renderCode/
 * renderCodeWindowed 静默丢弃、markdown-highlight-worker fence 桥重抛交管线静默
 * 跳块），补挂结构身份码 `highlight.canceled`（码单源 src/errors.ts）对齐新形态。
 * **不上键**（catalogs 无 errors.highlight.canceled）：取消在全部消费点被身份识别后
 * 静默丢弃，message 永不进 DOM——computeRouter 折叠面经 encodeCanceled 前缀重建，
 * 该协议不变。
 */
export class HighlightCanceledError extends Error {
  /** 结构身份码（不上键：取消面静默丢弃，无 DOM 消费方）。 */
  readonly code: HighlightErrorCode = 'highlight.canceled';
  constructor() {
    super('highlight request canceled');
    this.name = 'HighlightCanceled';
  }
}

interface Pending<T> {
  resolve: (value: T) => void;
  reject: (e: unknown) => void;
}

/** 初始化看门狗：构造（发 init 握手）后这么久仍无任何 worker 回包 → 视为 worker 不可用。 */
export const INIT_TIMEOUT_MS = 15_000;

/**
 * Worker 客户端：请求去重（同 lang 连续请求取消前一个未完成者）、批量取消、释放。
 * highlight 返回区间数组；worker 报错或请求被取消时 Promise reject。
 * BUG-06 可观测：worker.onerror/onmessageerror 经 onWorkerError 上报应用层，
 * 在途请求统一 reject（不悬挂），后续请求短路——此前两类失败零提示静默降级 hljs。
 */
export class HighlightClient {
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending<HighlightInterval[]>>();
  private readonly pendingByLang = new Map<string, number>();
  /** outline 独立 pending 面（id 与 highlight 共享单调空间，各自分流）；三层失效同款。 */
  private readonly pendingOutline = new Map<number, Pending<OutlineEntry[]>>();
  private readonly pendingOutlineByLang = new Map<string, number>();
  private nextId = 1;
  private disposed = false;
  /** worker 曾回过任何消息（含 init 失败的报错）：看门狗即解除 */
  private workerAlive = false;
  private initTimer: ReturnType<typeof setTimeout> | null = null;
  /** 看门狗触发：worker 从未回包（脚本加载失败/wasm 卡死等），后续请求直接失败 */
  private initFailed = false;
  /** 首个致命失败原因（看门狗超时或 worker 错误），短路后续请求时如实转述 */
  private initFailureReason = '';
  /** 应用层错误上报回调（状态栏一次性提示或 console 显式标签） */
  private readonly onWorkerError?: (reason: string) => void;

  /**
   * init：WorkerInit 引擎配置；debug（可选，Task 9 spike 取证面，如 ?vvWorkerDebug=1）
   * 开启 worker init 阶段探针——各阶段 init-progress 帧经 console.debug 留痕，用于定位
   * init 静默挂起。开关关闭（缺省）时该键不上线、零探针帧，协议行为逐字节不变。
   */
  constructor(worker: Worker, init?: WorkerInit & { debug?: boolean }, onWorkerError?: (reason: string) => void) {
    this.worker = worker;
    this.onWorkerError = onWorkerError;
    this.worker.onmessage = (ev: MessageEvent<HighlightResponse | OutlineResponse>) => {
      const res = ev.data;
      // init-progress 探针帧（spike）：早退分流——不进 pending 表，也不 markWorkerAlive
      // （进度帧不计为存活证据，看门狗语义不变）；帧仅在 init 握手携带 debug 开关时出现
      if ((res as { kind?: string }).kind === 'init-progress') {
        const frame = res as unknown as InitProgressFrame;
        // detail 条件化（deferred 卫生）：无 detail 两参、有 detail 三参——
        // undefined 字面尾参不进 console 留痕
        if (frame.detail !== undefined) console.debug('[vviewer-worker]', frame.stage, frame.detail);
        else console.debug('[vviewer-worker]', frame.stage);
        return;
      }
      this.markWorkerAlive();
      // highlight 响应分流（id 与 outline 共享单调空间，先查 highlight 表再查 outline 表）
      const p = this.pending.get(res.id);
      if (p) {
        this.pending.delete(res.id);
        for (const [lang, id] of this.pendingByLang) {
          if (id === res.id) this.pendingByLang.delete(lang);
        }
        if (res.ok) p.resolve((res as HighlightResponse).intervals ?? []);
        // 无 error 帧的失败响应缺省英文（M21 剔除面：reject 只落渲染端 hljs 兜底，
        // message 不进 DOM 错误面——判据链钉 docs/e2e/code-highlight-degrade.md §7）
        else p.reject(new Error(res.error ?? 'highlight request failed'));
        return;
      }
      // outline 响应分流（同款去重表清理）
      const po = this.pendingOutline.get(res.id);
      if (!po) return; // 未知 id 帧安全落空（init-ok 等无 id 帧同路径）
      this.pendingOutline.delete(res.id);
      for (const [lang, id] of this.pendingOutlineByLang) {
        if (id === res.id) this.pendingOutlineByLang.delete(lang);
      }
      if (res.ok) po.resolve((res as OutlineResponse).entries ?? []);
      // 同上（M21 剔除面）：outline 消费点 catch 静默空（锦上添花，非错误面）
      else po.reject(new Error(res.error ?? 'outline request failed'));
    };
    // worker 脚本 404/MIME 异常/运行期崩溃：onerror 触发后 worker 不会再回包，
    // 与看门狗同语义收敛到 failWorker（reject 在途 + 上报 + 短路后续请求）
    this.worker.onerror = (ev: ErrorEvent) => {
      // 技术诊断串（英文缺省）：apps/web 走 console.error、vscode 走降级态 detail
      // （技术诊断非目录文案——apps/vscode highlight.ts 同口径），reject 在途只落
      // 渲染端 hljs 兜底，message 不进 DOM 错误面（M21 剔除面）
      const detail = ev.message || 'script load failed';
      const file = ev.filename ? ` (${ev.filename})` : '';
      this.failWorker(`worker error: ${detail}${file}`);
    };
    // 消息无法反序列化：协议已坏，同样按致命失败处理
    this.worker.onmessageerror = () => {
      this.failWorker('worker message deserialization failed (onmessageerror)');
    };
    // 握手：首条 init 消息携带引擎配置（serveWorker 排队等待 init 后才处理请求）。
    // debug 开启时附探针开关且仅此时该键上线——缺省握手与既有协议逐字节一致。
    const { debug, ...initConfig } = init ?? {};
    const handshake: InitMessage = {
      kind: 'init',
      ...initConfig,
      ...(debug ? { debug: true } : {})
    };
    this.worker.postMessage(handshake);
    // 初始化看门狗：worker 静默（脚本/wasm/grammar 加载挂死）时拒绝全部未完成
    // 请求并短路后续请求——渲染端以普通 Error 接通 hljs 兜底，不永久悬挂。
    // worker 回过任意消息（含 init 失败报错）即视为存活，看门狗解除。
    this.initTimer = setTimeout(() => {
      this.initTimer = null;
      if (this.workerAlive || this.disposed) return;
      // 英文缺省（技术诊断串，M21 剔除面）。「timed out」字样是 apps/vscode
      // 降级分类器的判别锚（highlight.ts：reason.includes('timed out') →
      // 'init-timeout'）——措辞变更须同步该判定（Task 6 已同步）。
      this.failWorker(
        `initialization timed out (${INIT_TIMEOUT_MS / 1000}s with no response) - check whether the worker chunk is 404 or served with an invalid MIME type`
      );
    }, INIT_TIMEOUT_MS);
    // Node/vitest 下不因看门狗计时器吊住进程退出
    (this.initTimer as unknown as { unref?: () => void }).unref?.();
  }

  private markWorkerAlive(): void {
    if (this.workerAlive) return;
    this.workerAlive = true;
    if (this.initTimer !== null) {
      clearTimeout(this.initTimer);
      this.initTimer = null;
    }
  }

  /**
   * 毒化状态只读视图（spec E 修 3，重建门控判定面）：initFailed 由 failWorker 置位
   * （onerror/onmessageerror/看门狗超时）——true = 当前实例已不可用，后续请求短路。
   * 无副作用：不改任何状态、不清看门狗（failWorker/dispose 语义零改动）；「destroy
   * 清除」语义由 dispose 后新建实例的全新状态承载（本实例终态不复活）。
   */
  isInitFailed(): boolean {
    return this.initFailed;
  }

  /**
   * worker 致命失败（onerror/onmessageerror/看门狗超时）统一收敛：
   * 上报应用层 → 短路后续请求 → reject 全部在途请求（普通 Error，渲染端接 hljs 兜底）。
   * 幂等：首次失败即清看门狗，避免超时与错误双报。
   * 取舍（评审 R1 知情备案）：onerror 一律致命短路偏保守——带 message 的运行期
   * 未捕获错误下 worker 常仍可服务，理论上可仅上报不短路；但正常请求路径已被
   * serveWorker 的 try/catch 全包裹（dispatch/init），该场景罕见，宁可全会话降级
   * hljs 也不冒险反复打到病态 worker。如需精确区分（message 空 = 脚本加载失败
   * 必然短路；带 message = 仅上报），属后续增强非缺陷。
   */
  private failWorker(reason: string): void {
    if (this.disposed) return;
    this.initFailed = true;
    this.initFailureReason = reason;
    this.onWorkerError?.(reason);
    if (this.initTimer !== null) {
      clearTimeout(this.initTimer);
      this.initTimer = null;
    }
    const err = new Error(`highlight worker failed: ${reason}`);
    for (const [, p] of [...this.pending]) p.reject(err);
    this.pending.clear();
    this.pendingByLang.clear();
    for (const [, po] of [...this.pendingOutline]) po.reject(err);
    this.pendingOutline.clear();
    this.pendingOutlineByLang.clear();
  }

  /**
   * 高亮文本。同 lang 有未完成请求时取消它（其 Promise 以 HighlightCanceledError reject）。
   * ctx.chunk（可选）为子文本窗口语义标注：调用方保证 text 即该窗口子文本，worker/engine
   * 不感知行号、不做切分（spec §5.1 子文本 parse 裁决），返回区间相对 text；行号平移归调用侧。
   */
  highlight(text: string, lang: string, ctx?: HighlightContext): Promise<HighlightInterval[]> {
    if (this.disposed) return Promise.reject(new HighlightCanceledError());
    // 短路 reject 英文缺省（M21 剔除面：渲染端接 hljs 兜底，message 不进 DOM 错误面）
    if (this.initFailed) {
      return Promise.reject(new Error(`highlight worker unavailable: ${this.initFailureReason}`));
    }
    const prevId = this.pendingByLang.get(lang);
    if (prevId !== undefined) this.cancel(prevId);
    const id = this.nextId++;
    this.pendingByLang.set(lang, id);
    return new Promise<HighlightInterval[]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const req: HighlightRequest = { id, text, lang };
      if (ctx?.chunk) req.chunk = ctx.chunk;
      this.worker.postMessage(req);
    });
  }

  /** 取消全部未完成请求（各自以 HighlightCanceledError reject）。 */
  cancelAll(): void {
    for (const id of [...this.pending.keys()]) this.cancel(id);
    this.pendingByLang.clear();
    for (const id of [...this.pendingOutline.keys()]) this.cancelOutlineById(id);
    this.pendingOutlineByLang.clear();
  }

  /** 取消全部请求并终止 worker。 */
  dispose(): void {
    this.cancelAll();
    this.disposed = true;
    if (this.initTimer !== null) {
      clearTimeout(this.initTimer);
      this.initTimer = null;
    }
    this.worker.terminate();
  }

  private cancel(id: number): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    p.reject(new HighlightCanceledError());
  }

  private cancelOutlineById(id: number): void {
    const p = this.pendingOutline.get(id);
    if (!p) return;
    this.pendingOutline.delete(id);
    p.reject(new HighlightCanceledError());
  }

  /**
   * 代码大纲。与 highlight 同款三层失效（disposed/initFailed 短路 + 同 lang 未完成请求取消）
   * 但独立 pending 面：大纲请求不取消高亮请求、反之亦然（fire-and-forget 消费，T2 renderCode
   * parse 完成后投递一次）。worker 报错或请求被取消时 Promise reject（调用方 catch 静默空）。
   */
  outline(text: string, lang: string): Promise<OutlineEntry[]> {
    if (this.disposed) return Promise.reject(new HighlightCanceledError());
    // 同 highlight（M21 剔除面）：outline 消费点 catch 静默空
    if (this.initFailed) {
      return Promise.reject(new Error(`highlight worker unavailable: ${this.initFailureReason}`));
    }
    const prevId = this.pendingOutlineByLang.get(lang);
    if (prevId !== undefined) this.cancelOutlineById(prevId);
    const id = this.nextId++;
    this.pendingOutlineByLang.set(lang, id);
    return new Promise<OutlineEntry[]>((resolve, reject) => {
      this.pendingOutline.set(id, { resolve, reject });
      this.worker.postMessage({ kind: 'outline', id, text, lang });
    });
  }

  /**
   * 按 lang 取消在飞 outline 请求（T2 renderCode destroy 撤销面；Promise.reject
   * HighlightCanceledError）。粒度为 lang 级（pendingOutlineByLang 只记最新一个）——
   * 同 lang 后发请求已自带取消语义，本方法是「无后发时显式撤回」的补口。无在飞
   * 请求时 no-op 不抛。签名与 highlight/highlightCancel 家族解耦：不动 outline()
   * 既有 Promise 签名（T1/T3 消费面零改动）。
   */
  cancelOutline(lang: string): void {
    const id = this.pendingOutlineByLang.get(lang);
    if (id !== undefined) this.cancelOutlineById(id);
  }
}
