// protocol.ts — host ↔ webview 消息协议（spec H T2）。
//
// 纯 .ts 模块：**零 `vscode` import**（`import * as vscode from 'vscode'` 在运行时不存在，
// vitest 直解析会红——评审订正⑧同款纪律）→ 可被单测直测形状与判别。
//
// 方向约定：
// - HostToWebview：host → webview（init / 设置 / 主题 / 按路径读文件的结果 / 导出结果）
// - WebviewToHost：webview → host（就绪 / 按路径读文件 / 导出 HTML / 打开外链 / 报告）
//
// id 纪律：`read-file` / `export-html` / `save-attachment` 的请求 id 由 **webview 侧**
// 单调递增分配（dispatchHost.ts 的 `createRequestIdFactory`，每个 webview 一个实例），
// 响应按 id 配对——webview 无 console 出口（webview console 不回传 host），故一切异常
// 反馈走 `report` 通道。
import type { GrammarTable } from '@bhxch/vviewer-highlight';

/** 扩展设置面（归一后的形态——脏值回落缺省，见 settings.ts） */
export interface WebviewSettings {
  /** toc 面板停靠侧 */
  tocSide: 'left' | 'right';
  /** toc 面板默认收起 */
  tocDefaultCollapsed: boolean;
  /** 高亮引擎档位 */
  highlightEngine: 'tree-sitter' | 'hljs' | 'plain';
  /** 图表渲染模式（'off' = 落源码块） */
  diagramMode: 'local' | 'kroki' | 'off';
  /** 是否允许外联图表服务（默认 false——零外网 CDN 依赖） */
  allowRemoteServices: boolean;
  /** 外链图片策略 */
  externalImages: 'blocked' | 'manual' | 'auto';
  /** 外链图片白名单（trim + 去空 + 小写） */
  externalImageAllowlist: string[];
}

/** 设置缺省值（spec §4.5 与计划 Global Constraints 一致） */
export const DEFAULT_WEBVIEW_SETTINGS: WebviewSettings = {
  tocSide: 'right',
  tocDefaultCollapsed: true,
  highlightEngine: 'tree-sitter',
  diagramMode: 'local',
  allowRemoteServices: false,
  externalImages: 'blocked',
  externalImageAllowlist: []
};

/**
 * 资产 URI 族（**全部为 `webview.asWebviewUri` 绝对 URL**——RF 5：三段资产基址与
 * 各 worker URL 同族，不得混用相对路径）。
 *
 * 各 worker 均有专名，**无悬空 `workerUrl` 字段**（Errata ⑦）：
 * - `highlightWorkerSourceUrl`：tree-sitter 高亮 worker 的**源**（webview 侧 fetch 后转
 *   blob worker——worker bundle 必须 IIFE 自包含，无 import）
 * - `binaryWorkerUrl`：hex 解析 worker
 * - `pdfWorkerModernUrl` / `pdfWorkerLegacyUrl`：pdfjs worker 双分支（**选支在 webview
 *   侧**按 `preferModernBuild()` 能力判定——host 不引 pdfjs，避免把 pdfjs 打进 host bundle）
 * - `libarchiveWorkerUrl`：archive 渲染器 libarchive.js module worker（`assets/libarchive/
 *   worker-bundle.js`；worker 内以 `import.meta.url` 相对定位同目录 libarchive.wasm）
 * - `foreignAssetsBase`：foreign 渲染资产基座（**可空**）——offline 扩展内置合并树经
 *   `asWebviewUri` 给出（`assets/foreign/`，尾斜杠）；online 无本地资产时为 null，
 *   缺失包经 ensure-foreign-assets 按需获取（逐包基座进 `foreignAssetBases`），
 *   webview 侧 null/空表示无基座，**绝不回落 CDN**
 */
export interface AssetUris {
  /** grammar wasm 目录基址（尾斜杠） */
  grammarsBase: string;
  /** queries 目录基址（尾斜杠——`fetch(`${dir}/${name}`)` 语义，core-parse.ts:484） */
  queriesBase: string;
  /** tree-sitter runtime wasm 所在目录基址（尾斜杠——`joinPath(runtimeDir, 'web-tree-sitter.wasm')`） */
  runtimeDir: string;
  /**
   * grammar 清单（manifest 的 grammars 键集）。Task 12 起条目可携带 `base`（GPL 本地
   * 目录 / 在线按需缓存条目的 wasm 目录前缀；worker 侧 `entry.base ?? grammarsBase`）。
   */
  grammars: GrammarTable;
  /**
   * 逐语言 queries 目录基址（可选；GPL 本地目录与在线 grammar 缓存的 queries 层）。
   * 缺省语言回落 `queriesBase`；GrammarEnsurer 在 grammar-ready 后写入对应语言条目。
   */
  queriesBases?: Record<string, string>;
  /** hex 解析 worker URL */
  binaryWorkerUrl: string;
  /** pdfjs worker（现代构建）URL */
  pdfWorkerModernUrl: string;
  /** pdfjs worker（legacy 构建）URL */
  pdfWorkerLegacyUrl: string;
  /** katex 字体目录基址（尾斜杠） */
  fontsBase: string;
  /** katex 排印样式 URL */
  katexCssUrl: string;
  /**
   * **自包含** katex 导出样式 URL（woff2 字体已转 data URI 内联、woff/ttf 回退段已
   * 移除）——导出单文件无相对资产可引，字体必须内联（构建期产物）。
   */
  katexExportCssUrl: string;
  /**
   * 打包主题表 URL（裁剪为 onelight + serika-dark 两条）——webview 侧按活动主题 kind
   * 取一条，经 `themeToCssVars` 算出 `--vv-ts-*` 捕获色（活动主题 JSON 精确注入失败
   * 或缺省时回落此表；Task 11 已接入主题 JSON 精确注入）。
   */
  themesUrl: string;
  /** tree-sitter 高亮 worker 源 URL（blob worker 源） */
  highlightWorkerSourceUrl: string;
  /** libarchive.js module worker URL（同目录 libarchive.wasm 经 import.meta.url 定位） */
  libarchiveWorkerUrl: string;
  /**
   * foreign 渲染资产基座（尾斜杠；null = 宿主未提供本地合并树基座——online 下按需
   * ensure-foreign-assets 获取，**不再回落 jsdelivr CDN**）
   */
  foreignAssetsBase: string | null;
  /**
   * foreign 逐包缓存基座（Task 12 在线通道：package → asWebviewUri 缓存目录；缓存命中
   * 或 foreign-assets-ready 后就地填充，mount 期按组包切换）
   */
  foreignAssetBases?: Record<string, string>;
  /**
   * 离线变体本地 CDN 引擎模块 URL（Task 13：7 个允许引擎 → `webview/assets/engines/
   * <id>.mjs` 的 asWebviewUri 绝对 URL；bytefield-svg 不在列）。online 可缺省——
   * 缺省时 webview 走既有 CDN 直链门控。
   */
  offlineEngineUrls?: Record<string, string>;
}

/** grammar-ready 条目的线缆形态（`base` 必填——宿主已映射为 asWebviewUri 缓存目录） */
export interface GrammarAssetEntry {
  file: string;
  aliases?: string[];
  base: string;
}

/**
 * 远端语言表（多 CDN manifest 合并结果，host → webview 经 remote-grammars 推送）。
 * `languages` 键为语言 id（字典序），仅带非空别名时含 `aliases`；`complete=false`
 * 表示部分 CDN base 的 manifest 暂不可得（表残缺，未命中语言可稍后重试）。
 */
export interface RemoteLanguageTable {
  languages: Record<string, { aliases?: string[] }>;
  complete: boolean;
}

/** toc 面板状态（宿主侧持久化面） */
export interface TocState {
  /** 折叠态（true = 收起） */
  collapsed: boolean;
}

/** 主题载荷（kind + `--ui-*` 令牌快照 + 可选活动文本主题 JSON 原文） */
export interface ThemePayload {
  kind: 'dark' | 'light';
  cssVars: Record<string, string>;
  /**
   * VSCode 活动文本主题 JSON 原始文本（Task 11）。host 仅在活动主题来自可读的文本
   * 主题扩展时附带（`extensions.getExtension(activeColorTheme.id)` → 主题文件原文）；
   * 非文本主题 / 扩展缺失 / 读取失败时省略。webview 侧经 `validateVscodeTheme` +
   * `tokenColorsToThemeTable` 转 `--vv-ts-*`，校验失败回落 kind 缺省令牌。
   */
  themeJson?: string;
}

/** 保存/导出对话框取消的统一 error 码（host 回执 error 字段；webview 比对走取消提示） */
export const CANCELLED_ERROR = 'cancelled';

/**
 * 大文件上限（200MB）——对齐 web 端 `PLAIN_MAX_BYTES`
 * （packages/vviewer-render-text/src/code/strategy.ts:92）。
 *
 * 放在协议模块（host 与 webview 共用）：host 侧据此**不读**超限文件，webview 侧据
 * `doc.size` 与同一阈值判定并显示引导占位——两侧同源，不各自硬编码。
 */
export const MAX_BYTES = 200 * 1024 * 1024;

/** host → webview */
export type HostToWebview =
  | {
      kind: 'init';
      doc: { name: string; path: string; size: number; bytes: Uint8Array; languageId?: string };
      theme: ThemePayload;
      settings: WebviewSettings;
      assets: AssetUris;
      /**
       * toc 面板状态（spec §4.2：折叠态记忆 workspaceState）——宿主侧解析后下发：
       * `workspaceState['vviewer.toc.collapsed']` 优先，缺省回落设置的
       * `tocDefaultCollapsed`。
       */
      toc: TocState;
    }
  | {
      kind: 'settings';
      settings: WebviewSettings;
      /**
       * 该文档是否存在**语言级**设置覆盖在生效（`inspect()` 的语言维度）——
       * 可见面用（提示条告知「语言专属设置已生效」）；缺省 undefined = 未知/无。
       */
      languageOverride?: boolean;
    }
  | { kind: 'theme'; theme: ThemePayload }
  | { kind: 'file-bytes'; id: number; bytes: Uint8Array | null; error?: string }
  /**
   * 存在性探测（**不读字节**）：相对链接解析只需判存在（评审 minor：原实现整文件读入
   * 内存判存在——点击一个大文件链接即产生一次全量读，≤200MB 上限内亦然）。
   */
  | { kind: 'file-stat'; id: number; exists: boolean }
  | { kind: 'export-request' }
  | { kind: 'export-result'; id: number; ok: boolean; path?: string; error?: string }
  /** 嵌套附件另存回执（host showSaveDialog + workspace.fs.writeFile） */
  | {
      kind: 'save-attachment-result';
      id: number;
      ok: boolean;
      path?: string;
      error?: string;
    }
  /** 在线 grammar 按需通道回执（ensure-grammar 响应） */
  | {
      kind: 'grammar-ready';
      id: number;
      lang: string;
      entry: GrammarAssetEntry;
      grammarsBase: string;
      queriesBase: string;
    }
  | { kind: 'grammar-failed'; id: number; lang: string; reason: string }
  /** 远端可用 grammar 语言表（多 CDN manifest 合并；complete=false 表示部分 base 失败） */
  | { kind: 'remote-grammars'; languages: RemoteLanguageTable['languages']; complete: boolean }
  /** 在线 foreign 资产按需通道回执（ensure-foreign-assets 响应） */
  | { kind: 'foreign-assets-ready'; id: number; package: string; base: string }
  | { kind: 'foreign-assets-failed'; id: number; package: string; reason: string };

/** webview → host */
export type WebviewToHost =
  /**
   * 就绪握手：webview 脚本加载即上报，宿主据此投递 init——「设完 html 立刻
   * postMessage」在 webview 监听器注册前投递即丢（面板空白且无任何提示）。
   * webview 侧在收到 init 前定时重发（投递不保证不丢）。
   */
  | { kind: 'ready' }
  | { kind: 'read-file'; id: number; path: string }
  /** 存在性探测请求（对应 file-stat 回执）——只 stat 不读字节 */
  | { kind: 'stat-file'; id: number; path: string }
  | { kind: 'export-html'; id: number; html: string; suggestedName: string }
  /** 嵌套附件另存（foreign 嵌套附件回退：无渲染器/超深度；bytes 经结构化克隆） */
  | { kind: 'save-attachment'; id: number; name: string; bytes: Uint8Array }
  | { kind: 'open-external'; url: string }
  /** toc 折叠态变更（宿主持久化到 workspaceState——spec §4.2「折叠态记忆 workspaceState」） */
  | { kind: 'toc-collapsed'; collapsed: boolean }
  /** 相对链接导航（spec §7 ①）：请求宿主把当前文档切到该相对路径 */
  | { kind: 'navigate'; path: string }
  /** 在线 grammar 按需请求（缺失语言首次高亮前；host 缓存后回 grammar-ready/failed） */
  | { kind: 'ensure-grammar'; id: number; lang: string }
  /** 在线 foreign 资产按需请求（按扩展名映射的 assets-* 包） */
  | { kind: 'ensure-foreign-assets'; id: number; package: string }
  | { kind: 'report'; level: 'warn' | 'error'; message: string };

/** host → webview 的消息 kind 全集（穷举面——新增 kind 须同步） */
export const HOST_TO_WEBVIEW_KINDS = [
  'init',
  'settings',
  'theme',
  'file-bytes',
  'file-stat',
  'export-request',
  'export-result',
  'save-attachment-result',
  'grammar-ready',
  'grammar-failed',
  'remote-grammars',
  'foreign-assets-ready',
  'foreign-assets-failed'
] as const;

/** webview → host 的消息 kind 全集（穷举面——新增 kind 须同步） */
export const WEBVIEW_TO_HOST_KINDS = [
  'ready',
  'read-file',
  'stat-file',
  'export-html',
  'save-attachment',
  'open-external',
  'navigate',
  'toc-collapsed',
  'ensure-grammar',
  'ensure-foreign-assets',
  'report'
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 判别：是否为 host → webview 消息（kind 穷举） */
export function isHostToWebview(message: unknown): message is HostToWebview {
  if (!isRecord(message)) return false;
  const kind = message['kind'];
  return typeof kind === 'string' && (HOST_TO_WEBVIEW_KINDS as readonly string[]).includes(kind);
}

/** 判别：是否为 webview → host 消息（kind 穷举） */
export function isWebviewToHost(message: unknown): message is WebviewToHost {
  if (!isRecord(message)) return false;
  const kind = message['kind'];
  return typeof kind === 'string' && (WEBVIEW_TO_HOST_KINDS as readonly string[]).includes(kind);
}

/**
 * 请求 id 分配器（单调递增，从 1 起）——`read-file` / `export-html` / `save-attachment` 的
 * 请求与响应按 id 配对。
 * 每个 host 会话一个实例（避免跨会话 id 撞号）。
 */
export function createRequestIdFactory(): () => number {
  let next = 1;
  return () => next++;
}
