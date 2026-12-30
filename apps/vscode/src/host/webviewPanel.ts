// webviewPanel.ts — webview panel 生命周期 + 资产 URI 映射（spec H T2）。
//
// **vscode 只做 type-only import**（`import type * as vscode from 'vscode'`）：该模块在
// 运行时不 import vscode（运行时 API 由构造参数注入）→ 单测可直测其中的纯函数
// （评审订正⑧同款纪律：HTML 模板与纯逻辑必须 vscode-free 可直测）。
//
// webview 必需选项（评审订正④——两项缺一即近乎静默失效）：
// - `enableScripts: true`：不开则 webview 内脚本不执行 → 白屏
// - `localResourceRoots: [extensionUri/dist]`：asWebviewUri 资源必须落在 roots 内，否则
//   wasm/字体/grammar/worker 全 404（webview 无 console 回传 → 近乎静默）
//
// 资产 URI 三段自洽（RF 5）：`grammarsBase` / `queriesBase` / `runtimeDir` 与各 worker
// URL **同族**（全为 `asWebviewUri` 绝对 URL），不得混用相对路径；queries 与 runtime 的
// 基址带尾斜杠（`fetch(`${dir}/${name}`)` 与 `joinPath(runtimeDir, 'web-tree-sitter.wasm')` 的
// 语义要求，core-parse.ts:484/:210）。
import type * as vscode from 'vscode';
import type { GrammarTable } from '@bhxch/vviewer-highlight';
import { errorMessage, readDocumentBytes, type ReadOutcome } from './fileChannel';
import { composeStyleText, renderPlaceholderHtml, renderWebviewHtml } from './webviewHtml';
import {
  SETTING_KEYS,
  hasLanguageOverride,
  readGplGrammarDir,
  readWebviewSettings
} from './settings';
import {
  CANCELLED_ERROR,
  isWebviewToHost,
  type AssetUris,
  type GrammarAssetEntry,
  type HostToWebview,
  type ThemePayload
} from './protocol';
import { resolveRemoteAssetConfig, type RemoteAssetConfig } from './remoteConfig';
import { currentBuildVariant } from '../buildVariant';
import {
  createRemoteAssetProvider,
  remoteAssetErrorReason,
  type FetchLike,
  type RemoteAssetProvider,
  type RemoteFs
} from './remoteAssets';
import { t } from '../i18n/core';
import { kindCssVars } from '../webview/theme';
import { toGrammarTable } from '../webview/assets';
import { OFFLINE_ENGINE_IDS } from '../offlineEngines';
import { fileNameOnly } from '../fileName';

/** vscode 运行时（注入面——整命名空间注入，测试可换假实现） */
export type VscodeRuntime = typeof vscode;

/** custom editor 的 viewType（与 contributes.customEditors 的 viewType 同值） */
export const VIEW_TYPE = 'vviewer.viewer';

/**
 * 离线 foreign 合并树在 `webview/` 下的规范子目录（Task 13 collect-assets 采集布局；
 * scripts/collect-assets.mjs 的 OFFLINE_FOREIGN_DEST_REL 同源，测试断言两者一致）。
 */
export const FOREIGN_ASSETS_SUBDIR = ['assets', 'foreign'] as const;

/** 兼容旧猜测命名（Task 10 双命名兼容；规范布局优先，仅作存在性回落探测）。 */
export const LEGACY_FOREIGN_ASSETS_SUBDIR = ['assets', 'foreign-assets'] as const;

/**
 * 语言探测的文件大小上限：超过则**不**程序化打开文本文档取 languageId（避免大文件
 * 全量入内存，与「200MB 上限不读文件」的纪律同向）。低于此值时按扩展名取 languageId
 * （VSCode 无「不经打开即取 languageId」的公开 API）。
 */
export const LANGUAGE_PROBE_MAX_BYTES = 10 * 1024 * 1024;

/** 活动主题 JSON 读取面（扩展/主题贡献的最小结构类型——运行时注入，便于单测 mock） */
interface ActiveColorThemeLike {
  id?: string;
  label?: string;
}

interface ThemeContributionLike {
  id?: string;
  label?: string;
  path?: string;
}

interface ThemeExtensionLike {
  id?: string;
  extensionUri?: vscode.Uri;
  extensionPath?: string;
  packageJSON?: {
    contributes?: {
      themes?: unknown;
    };
  };
}

/** 取扩展贡献的文本主题列表（非对象条目剔除） */
function themesOf(extension: ThemeExtensionLike): ThemeContributionLike[] {
  const raw = extension.packageJSON?.contributes?.themes;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ThemeContributionLike => typeof item === 'object' && item !== null
  );
}

/** 在单个扩展的主题贡献里按 id / label 匹配（单主题扩展回落唯一项） */
function matchThemeInExtension(
  extension: ThemeExtensionLike,
  needle: string,
  label?: string
): ThemeContributionLike | undefined {
  const themes = themesOf(extension);
  return (
    themes.find((theme) => theme.id === needle) ??
    themes.find((theme) => theme.label === needle) ??
    (label !== undefined
      ? themes.find((theme) => theme.label === label) ?? themes.find((theme) => theme.id === label)
      : undefined) ??
    (themes.length === 1 ? themes[0] : undefined)
  );
}

/** 解析主题文件 URI（`packageJSON.contributes.themes[].path` 相对扩展根） */
function resolveThemeFileUri(
  runtime: VscodeRuntime,
  extension: ThemeExtensionLike,
  themePath: string
): vscode.Uri | undefined {
  const normalized = themePath.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    return runtime.Uri.file(normalized);
  }
  const base =
    extension.extensionUri ??
    (typeof extension.extensionPath === 'string'
      ? runtime.Uri.file(extension.extensionPath)
      : undefined);
  if (!base) return undefined;
  const segments = normalized
    .replace(/^\.\//, '')
    .split('/')
    .filter((segment) => segment !== '');
  return runtime.Uri.joinPath(base, ...segments);
}

/** 读取主题文件原文；路径缺失/读取异常返回 undefined */
async function readThemeSource(
  runtime: VscodeRuntime,
  extension: ThemeExtensionLike,
  theme: ThemeContributionLike
): Promise<string | undefined> {
  if (typeof theme.path !== 'string' || theme.path.trim() === '') return undefined;
  const uri = resolveThemeFileUri(runtime, extension, theme.path);
  if (!uri) return undefined;
  try {
    const bytes = await runtime.workspace.fs.readFile(uri);
    return new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
}

/**
 * 按 `workbench.colorTheme` 配置值匹配 `extensions.all` 的主题贡献：
 * - `<extId>/<themeId|themeLabel>` 形态先按扩展 id 定位，再在扩展内匹配
 * - 否则全扩展按主题 id / label 匹配
 */
function findConfiguredTheme(
  runtime: VscodeRuntime,
  configured: string
): { extension: ThemeExtensionLike; theme: ThemeContributionLike } | undefined {
  const allRaw = (runtime.extensions as unknown as { all?: unknown }).all;
  const extensions = Array.isArray(allRaw)
    ? allRaw.filter(
        (item): item is ThemeExtensionLike => typeof item === 'object' && item !== null
      )
    : [];
  const slash = configured.indexOf('/');
  if (slash > 0) {
    const extensionId = configured.slice(0, slash);
    const themePart = configured.slice(slash + 1);
    const extension = extensions.find((item) => item.id === extensionId);
    if (extension) {
      const theme = matchThemeInExtension(extension, themePart);
      if (theme) return { extension, theme };
    }
  }
  for (const extension of extensions) {
    const themes = themesOf(extension);
    const theme =
      themes.find((item) => item.id === configured) ??
      themes.find((item) => item.label === configured) ??
      themes.find(
        (item) =>
          typeof extension.id === 'string' &&
          typeof item.id === 'string' &&
          `${extension.id}/${item.id}` === configured
      ) ??
      themes.find(
        (item) =>
          typeof extension.id === 'string' &&
          typeof item.label === 'string' &&
          `${extension.id}/${item.label}` === configured
      );
    if (theme) return { extension, theme };
  }
  return undefined;
}

/** 读 `workbench.colorTheme` 配置（读取异常/形态非法 → undefined） */
function readConfiguredColorTheme(runtime: VscodeRuntime): string | undefined {
  try {
    const configuration = runtime.workspace.getConfiguration('workbench');
    const value = configuration.get<unknown>('colorTheme');
    return typeof value === 'string' && value.trim() !== '' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 读取 VSCode 活动文本主题 JSON 原文（Task 11 + 评审修复）。
 *
 * 两条候选路径（依次尝试，取首个读取成功者）：
 * 1. `activeColorTheme.id`（较新运行时可能提供）→ `extensions.getExtension(id)` 的
 *    `contributes.themes` 匹配 id / label / 单主题扩展回落；
 * 2. `workbench.colorTheme` 配置值（公开稳定面；`activeColorTheme.id` 不在公开 types 且
 *    实际运行时可能缺失或非扩展 id）→ 在 `extensions.all` 的 `contributes.themes` 中按
 *    主题 id / label / `<extId>/<themeId>` 形态匹配。
 *
 * 非文本主题（无 themes 贡献）、无匹配、路径非法、读取异常一律返回 undefined（调用方
 * 省略 themeJson，webview 回落 kind 缺省令牌）——不抛错、不阻塞 init/主题推送。
 */
export async function readActiveThemeJson(runtime: VscodeRuntime): Promise<string | undefined> {
  try {
    const active = runtime.window.activeColorTheme as unknown as ActiveColorThemeLike | undefined;
    const activeId = typeof active?.id === 'string' && active.id !== '' ? active.id : undefined;
    if (activeId !== undefined) {
      const extension = runtime.extensions.getExtension(activeId) as
        | ThemeExtensionLike
        | null
        | undefined;
      if (extension) {
        const theme = matchThemeInExtension(
          extension,
          activeId,
          typeof active?.label === 'string' ? active.label : undefined
        );
        if (theme) {
          const raw = await readThemeSource(runtime, extension, theme);
          if (raw !== undefined) return raw;
        }
      }
    }
    const configured = readConfiguredColorTheme(runtime);
    if (configured !== undefined) {
      const found = findConfiguredTheme(runtime, configured);
      if (found) {
        const raw = await readThemeSource(runtime, found.extension, found.theme);
        if (raw !== undefined) return raw;
      }
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** 面板序列化状态条目（workspaceState 持久化——Task 11 WebviewPanelSerializer） */
export interface PanelStateEntry {
  /** 文档 URI 字符串（`uri.toString()`） */
  documentUri: string;
  /** 面板所在编辑器列（可缺省——如非编辑器列中的 panel） */
  column?: number;
}

/** 面板序列化状态在 workspaceState 的键 */
export const PANEL_STATE_KEY = 'vviewer.panelStates';

/** 归一持久化状态（脏值逐条剔除；同文档后写胜出） */
export function normalizePanelStates(raw: unknown): PanelStateEntry[] {
  if (!Array.isArray(raw)) return [];
  const byUri = new Map<string, PanelStateEntry>();
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const documentUri = record['documentUri'];
    if (typeof documentUri !== 'string' || documentUri === '') continue;
    const entry: PanelStateEntry = { documentUri };
    const column = record['column'];
    if (typeof column === 'number' && Number.isFinite(column)) entry.column = column;
    byUri.set(documentUri, entry);
  }
  return [...byUri.values()];
}

/** upsert 单条面板状态（同文档复用同一条目——不重复堆积） */
export function upsertPanelState(
  states: readonly PanelStateEntry[],
  entry: PanelStateEntry
): PanelStateEntry[] {
  const next = states.filter((state) => state.documentUri !== entry.documentUri);
  next.push(entry);
  return next;
}

/** 移除某文档的面板状态（面板 dispose 清理） */
export function removePanelState(
  states: readonly PanelStateEntry[],
  documentUri: string
): PanelStateEntry[] {
  return states.filter((state) => state.documentUri !== documentUri);
}

/**
 * 选取本次 serializer 恢复对应的持久化条目：
 * 1. serializer state 参数若带 `{documentUri}` 且未认领 → 采用
 * 2. 否则从 workspaceState 未认领条目中按 viewColumn 精确匹配
 * 3. 再退回首个未认领条目；无可用条目 → undefined（调用方展示占位 HTML）
 */
export function pickRestoreEntry(
  state: unknown,
  stored: readonly PanelStateEntry[],
  column: number | undefined,
  claimed: ReadonlySet<string>
): PanelStateEntry | undefined {
  const fromState = normalizePanelStates(
    typeof state === 'object' && state !== null && !Array.isArray(state) ? [state] : state
  ).find((entry) => !claimed.has(entry.documentUri));
  if (fromState) return fromState;
  const available = stored.filter((entry) => !claimed.has(entry.documentUri));
  if (available.length === 0) return undefined;
  if (column !== undefined) {
    const sameColumn = available.find((entry) => entry.column === column);
    if (sameColumn) return sameColumn;
  }
  return available[0];
}

/** 主题令牌快照（按 VSCode 活动主题的 kind 选亮/暗缺省值）
 *
 * 令牌表单源于 webview 侧的动态令牌面（`src/webview/theme.ts` 的 `kindCssVars`）——host 与
 * webview 共用同一份缺省值，避免两侧各抄一份而产生漂移。
 */
export function themeCssVars(kind: 'dark' | 'light'): Record<string, string> {
  return kindCssVars(kind);
}

/**
 * 资产根解析（评审 critical ①：安装态全 404 → webview 白屏）。
 *
 * 两种布局并存：
 * - **安装态**：VSIX 的打包根**就是**构建产物 `dist/` 本身（build.mjs：「dist/ 同时是
 *   .vsix 的打包根」，`vsce package` 的 cwd = dist/）→ 安装后产物落在**扩展根**下
 *   （`<ext>/extension.js`、`<ext>/webview/…`），**没有 dist/ 一层**。
 * - **开发态**（F5 以 apps/vscode 为扩展根）：产物在 `<ext>/dist/webview/…`。
 *
 * 硬编码任一层 → 另一层全部资源 404（入口脚本、wasm、字体、grammar 全挂）→ 白屏。
 * 故按「哪一层存在入口脚本」探测（入口脚本是必然存在的那一个产物）。
 *
 * @param extensionUri 扩展根 URI
 * @param joinPath `vscode.Uri.joinPath`（注入，便于单测）
 * @param exists 资源存在性探测（注入——宿主侧走 `workspace.fs.stat`）
 */
export async function resolveAssetRoot(
  extensionUri: vscode.Uri,
  joinPath: (base: vscode.Uri, ...segments: string[]) => vscode.Uri,
  exists: (uri: vscode.Uri) => Promise<boolean>
): Promise<vscode.Uri> {
  const nested = joinPath(extensionUri, 'dist');
  if (await exists(joinPath(nested, 'webview', 'main.js'))) return nested;
  return extensionUri;
}

/**
 * webview 必需选项（评审订正④的回归锚：`enableScripts: true` + `localResourceRoots` 含
 * 资产根）。
 *
 * @param assetRoot 资产根（安装态 = 扩展根；开发态 = `<ext>/dist`——见 resolveAssetRoot）
 */
export function buildWebviewOptions(
  assetRoot: vscode.Uri,
  extraRoots: vscode.Uri[] = []
): vscode.WebviewOptions {
  return {
    // 不开则 webview 内脚本不执行 → 白屏
    enableScripts: true,
    // asWebviewUri 资源必须落在 roots 内，否则 wasm/字体/grammar/worker 全 404
    // （extraRoots：GPL 本地目录与 globalStorage 在线缓存目录，Task 12）
    localResourceRoots: [assetRoot, ...extraRoots]
  };
}

/** provider 注册选项（`enableFindWidget` / `retainContextWhenHidden` 属 WebviewPanelOptions 面） */
export function buildProviderWebviewOptions(): vscode.WebviewPanelOptions {
  return { enableFindWidget: true, retainContextWhenHidden: true };
}

/** 资产 URI 映射的入参 */
export interface AssetUrisParams {
  webview: vscode.Webview;
  /** 资产根（安装态 = 扩展根；开发态 = `<ext>/dist`——见 resolveAssetRoot） */
  assetRoot: vscode.Uri;
  joinPath: (base: vscode.Uri, ...segments: string[]) => vscode.Uri;
  grammars: GrammarTable;
  /**
   * foreign 资产基座（可选）。缺省 = 扩展本地 `webview/assets/foreign/` 的
   * asWebviewUri；显式 null = 宿主判定本地资产不可用（online 无内置 foreign 树）。
   */
  foreignAssetsBase?: string | null;
  /** 逐语言 queries 基址（Task 12：GPL 本地目录层） */
  queriesBases?: Record<string, string>;
  /** foreign 逐包缓存基座（Task 12：online 缓存命中预填） */
  foreignAssetBases?: Record<string, string>;
}

/**
 * 资产 URI 映射（RF 5：全为 `asWebviewUri` 绝对 URL，三段基址与各 worker 同族）。
 */
export function buildAssetUris(params: AssetUrisParams): AssetUris {
  const { webview, assetRoot, joinPath, grammars } = params;
  const asset = (...segments: string[]): string =>
    webview.asWebviewUri(joinPath(assetRoot, 'webview', ...segments)).toString();
  const base = (...segments: string[]): string => `${asset(...segments)}/`;
  return {
    grammarsBase: base('assets', 'grammars'),
    queriesBase: base('assets', 'queries'),
    runtimeDir: base('assets'),
    grammars,
    binaryWorkerUrl: asset('binary-worker.js'),
    pdfWorkerModernUrl: asset('pdf', 'pdf.worker.min.mjs'),
    pdfWorkerLegacyUrl: asset('pdf', 'pdf.worker.legacy.min.mjs'),
    fontsBase: base('fonts'),
    katexCssUrl: asset('katex.min.css'),
    katexExportCssUrl: asset('katex.export.css'),
    themesUrl: asset('assets', 'themes.json'),
    highlightWorkerSourceUrl: asset('highlight-worker.js'),
    libarchiveWorkerUrl: asset('assets', 'libarchive', 'worker-bundle.js'),
    offlineEngineUrls: Object.fromEntries(
      OFFLINE_ENGINE_IDS.map((id) => [id, asset('assets', 'engines', `${id}.mjs`)])
    ),
    foreignAssetsBase:
      params.foreignAssetsBase === undefined
        ? base(...FOREIGN_ASSETS_SUBDIR)
        : params.foreignAssetsBase,
    ...(params.queriesBases && Object.keys(params.queriesBases).length > 0
      ? { queriesBases: params.queriesBases }
      : {}),
    ...(params.foreignAssetBases && Object.keys(params.foreignAssetBases).length > 0
      ? { foreignAssetBases: params.foreignAssetBases }
      : {})
  };
}

/**
 * 生成 CSP nonce（宿主内联样式块用）。
 *
 * 用全局 WebCrypto（Node 20+ 的宿主内建 `globalThis.crypto` 恒有）而非 `node:crypto`
 * 导入——后者在 esbuild 的 node 平台 bundle 里是 external 记录，会触「产物无未解析
 * import」门（唯一豁免是 host bundle 的 vscode）。
 */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** PanelHost 远程资产注入项（测试可注入 fetch/fs/gunzip；运行期取缺省） */
export interface PanelHostRemoteOptions {
  resolveConfig?: () => Promise<RemoteAssetConfig>;
  fetchImpl?: FetchLike;
  fs?: RemoteFs;
  gunzipImpl?: (data: Uint8Array) => Promise<Uint8Array>;
}

/** panel 宿主：面板复用 + 消息通道 + init 推送 */
export class PanelHost implements vscode.Disposable {
  private readonly panels = new Map<string, vscode.WebviewPanel>();
  /** panel → 当前文档元信息（相对链接导航后基准随之切换；languageId 供 per-language 设置解析） */
  private readonly panelMeta = new Map<vscode.WebviewPanel, { uri: vscode.Uri; languageId?: string }>();
  /** 资产根（安装态 = 扩展根；开发态 = `<ext>/dist`）——首次 attach 时探测并缓存 */
  private assetRoot: vscode.Uri | null = null;
  private activeKey: string | null = null;
  /** serializer 恢复已认领的文档 URI（多面板恢复按列/顺序不重复认领） */
  private readonly restoredPanelUris = new Set<string>();
  /** serializer 恢复时已预读的文档结果（避免 attach→ready→sendInit 二次读大文件） */
  private readonly preloadedReads = new Map<vscode.WebviewPanel, ReadOutcome>();
  /** 每面板在途 sendInit 单飞（webview 每 200ms 重发 ready，防止并发 init 重入） */
  private readonly initInFlight = new Map<vscode.WebviewPanel, Promise<void>>();
  /** 处于恢复占位态的面板（配置变更重装 HTML 时跳过，避免覆盖占位与重新启用脚本） */
  private readonly placeholderPanels = new WeakSet<vscode.WebviewPanel>();
  /** 在线资产 provider（懒构造；offline 变体 / 无 globalStorage 时 null） */
  private remoteContextPromise: Promise<{
    config: RemoteAssetConfig;
    provider: RemoteAssetProvider | null;
  }> | null = null;
  private remoteCleanupStarted = false;

  constructor(
    private readonly vscode: VscodeRuntime,
    private readonly context: vscode.ExtensionContext,
    private readonly remoteOptions: PanelHostRemoteOptions = {}
  ) {}

  /** 扩展根 URI（dist/ 在其下） */
  get extensionUri(): vscode.Uri {
    return this.context.extensionUri;
  }

  /**
   * 激活期预热远程资产缓存维护（清理旧版本目录与残留 `.tmp-*`）：不等待首个面板 init。
   * 失败仅告警不阻断激活。
   */
  startRemoteMaintenance(): void {
    void this.remoteContext().catch((err: unknown) => {
      console.warn(`[vviewer] remote asset maintenance failed: ${errorMessage(err)}`);
    });
  }

  /**
   * 装配面板（custom editor 的 resolveCustomEditor 入口）。
   *
   * 分支纪律（评审 important：早退分支遗弃新面板 → 新 editor 永远拿不到 HTML → 白屏且
   * 无任何提示）：
   * - `existing === panel`：VSCode 复用同一 editor（`supportsMultipleEditorsPerDocument:
   *   false`）→ 只 reveal + 重推 init，**不重置 HTML**（保住滚动位置与展开态）。
   * - `existing !== panel`（VSCode 新建的 editor）：**不得早退**——必须继续装配传入的
   *   面板；既有面板从映射摘除（不再被 reload 命令寻址），其 editor 生命周期仍由 VSCode
   *   侧管理。
   */
  async attach(
    document: vscode.CustomDocument,
    panel: vscode.WebviewPanel,
    preloadedRead?: ReadOutcome
  ): Promise<void> {
    const key = document.uri.toString();
    if (preloadedRead) this.preloadedReads.set(panel, preloadedRead);
    const existing = this.panels.get(key);
    if (existing === panel) {
      panel.reveal();
      await this.sendInit(document.uri, panel);
      return;
    }
    if (existing) {
      // 既有面板仍活着但传入的是新面板 → 摘除映射后**继续装配新面板**（不 reveal 既有：
      // 用户刚点开的新 editor 不该被旧 editor 顶掉）
      this.forgetPanel(existing);
    }
    this.panels.set(key, panel);
    this.panelMeta.set(panel, { uri: document.uri });
    this.activeKey = key;
    panel.title = documentName(document.uri);
    await this.persistPanelEntry(document.uri, panel.viewColumn);
    panel.onDidDispose(() => {
      // **按面板身份清理**（不按捕获的键）：相对链接导航会改写 panels 的键，捕获键随即
      // 失效 → 旧键永不清除 → 目标文档再打开时取到已 dispose 的面板（评审 critical ③）
      const meta = this.panelMeta.get(panel);
      this.forgetPanel(panel);
      if (meta) {
        const uriKey = meta.uri.toString();
        this.restoredPanelUris.delete(uriKey);
        void this.removePanelStateFor(uriKey);
      }
    });
    panel.onDidChangeViewState(() => {
      const uri = this.panelMeta.get(panel)?.uri;
      if (panel.active && uri) this.activeKey = uri.toString();
      if (uri) void this.persistPanelEntry(uri, panel.viewColumn);
    });

    const assetRoot = await this.resolveAssetRootCached();
    const webview = panel.webview;

    // 消息通道**先于** HTML 装配注册（就绪握手的前提）：webview 脚本加载即上报
    // `ready`，宿主据此投递 init——「设完 html 立刻 postMessage」在 webview 监听器
    // 注册前投递即丢 → 面板内容区空白且无任何提示（评审 important ⑨）。
    webview.onDidReceiveMessage((message: unknown) => {
      void this.handleMessage(this.panelMeta.get(panel)?.uri ?? document.uri, panel, message);
    });

    // custom editor 恢复与 serializer 恢复同源：文档缺失/读取失败时渲染同款占位 HTML
    // （引导重新打开；不留空字节 webview）。预读结果转交 sendInit 避免二次读。
    const outcome = preloadedRead ?? (await readDocumentBytes(this.vscode.workspace.fs, document.uri));
    if (!outcome.ok && outcome.reason === 'error') {
      await this.showRestorePlaceholder(panel, document.uri, false);
      return;
    }
    this.preloadedReads.set(panel, outcome);

    this.configureWebviewHtml(panel, document.uri, assetRoot);

    // init 不再即时投递：等 webview 的 `ready` 握手（webview 侧在收到 init 前定时重发
    // ready，宿主侧丢失亦可恢复）。重开同一面板（existing === panel）走 reload 语义，
    // 直接重推 init（webview 已在运行，无握手必要）。
  }

  /** 折叠态持久化键（workspaceState——spec §4.2「折叠态记忆 workspaceState」） */
  private static readonly TOC_COLLAPSED_KEY = 'vviewer.toc.collapsed';

  /** 读持久化折叠态（未存过 → undefined＝回落设置缺省） */
  private readCollapsedState(): boolean | undefined {
    const value = this.context.workspaceState.get<boolean>(PanelHost.TOC_COLLAPSED_KEY);
    return typeof value === 'boolean' ? value : undefined;
  }

  /** 写持久化折叠态 */
  private async writeCollapsedState(collapsed: boolean): Promise<void> {
    await this.context.workspaceState.update(PanelHost.TOC_COLLAPSED_KEY, collapsed);
  }

  /** 清持久化折叠态（设置变更时用——让「默认折叠态」设置重新生效） */
  private async clearCollapsedState(): Promise<void> {
    await this.context.workspaceState.update(PanelHost.TOC_COLLAPSED_KEY, undefined);
  }

  /**
   * 读持久化面板序列化状态（每次从 workspaceState 现读 + 脏值归一）。
   * 不缓存：workspaceState 可被其他面板宿主/窗口重载改写，缓存会产生陈旧覆盖。
   */
  private loadPanelStates(): PanelStateEntry[] {
    return normalizePanelStates(this.context.workspaceState.get<unknown>(PANEL_STATE_KEY));
  }

  /** 写持久化面板序列化状态 */
  private async writePanelStates(next: PanelStateEntry[]): Promise<void> {
    await this.context.workspaceState.update(PANEL_STATE_KEY, next);
  }

  /** upsert 某文档面板状态（`{documentUri, column?}`；同值免写） */
  private async persistPanelEntry(
    uri: vscode.Uri,
    column: number | undefined
  ): Promise<void> {
    const key = uri.toString();
    const entry: PanelStateEntry = column !== undefined ? { documentUri: key, column } : { documentUri: key };
    try {
      const current = this.loadPanelStates();
      const existing = current.find((state) => state.documentUri === key);
      if (existing && existing.column === entry.column) return;
      await this.writePanelStates(upsertPanelState(current, entry));
    } catch (err: unknown) {
      // 持久化失败仅告警不阻断 attach/恢复主路径（面板仍可正常打开）
      console.warn(`[vviewer] failed to persist panel state: ${errorMessage(err)}`);
    }
  }

  /** 移除某文档面板状态（面板 dispose 清理；失败仅告警） */
  private async removePanelStateFor(key: string): Promise<void> {
    try {
      const current = this.loadPanelStates();
      if (!current.some((state) => state.documentUri === key)) return;
      await this.writePanelStates(removePanelState(current, key));
    } catch (err: unknown) {
      console.warn(`[vviewer] failed to remove panel state: ${errorMessage(err)}`);
    }
  }

  /**
   * WebviewPanelSerializer 恢复入口（Task 11）。
   *
   * 从 workspaceState 持久化的 `{documentUri, column?}`（或 serializer state 参数）恢复
   * panel：文档存在则走正常 attach 装配；无可恢复条目 → 占位 HTML；文档缺失/读取失败由
   * attach 统一渲染同款占位 HTML（引导重新打开，不崩）；面板 dispose 清理状态。
   */
  async restorePanel(panel: vscode.WebviewPanel, state?: unknown): Promise<void> {
    const stored = this.loadPanelStates();
    const entry = pickRestoreEntry(state, stored, panel.viewColumn, this.restoredPanelUris);
    if (!entry) {
      await this.showRestorePlaceholder(panel, undefined);
      return;
    }
    this.restoredPanelUris.add(entry.documentUri);
    let uri: vscode.Uri;
    try {
      uri = this.vscode.Uri.parse(entry.documentUri);
    } catch {
      this.restoredPanelUris.delete(entry.documentUri);
      await this.removePanelStateFor(entry.documentUri);
      await this.showRestorePlaceholder(panel, undefined);
      return;
    }
    await this.attach(
      {
        uri,
        dispose(): void {
          // 只读文档：无资源需释放
        }
      },
      panel
    );
  }

  /**
   * 恢复/读取失败占位 HTML（引导重新打开；无脚本；与 serializer 恢复同款）。
   * `registerCleanup`：独立占位面板（无正常 attach 的 dispose 链）需自行登记状态清理；
   * 经 attach 路径进入时由 attach 既有的 dispose 清理承接（避免重复登记）。
   */
  private async showRestorePlaceholder(
    panel: vscode.WebviewPanel,
    uri: vscode.Uri | undefined,
    registerCleanup = true
  ): Promise<void> {
    const title = t('viewer.placeholder.restoreTitle');
    const message = uri
      ? t('viewer.placeholder.restoreDetail', { path: uri.fsPath || uri.path })
      : t('viewer.placeholder.restoreUnknown');
    panel.title = title;
    this.placeholderPanels.add(panel);
    const webview = panel.webview;
    webview.options = { enableScripts: false };
    webview.html = renderPlaceholderHtml({
      nonce: createNonce(),
      title,
      message,
      lang: this.vscode.env?.language ?? 'en'
    });
    if (uri && registerCleanup) {
      const key = uri.toString();
      panel.onDidDispose(() => {
        this.restoredPanelUris.delete(key);
        void this.removePanelStateFor(key);
      });
    }
  }

  /** 面板离场清理（按面板身份——键可被导航改写，身份不变） */
  private forgetPanel(panel: vscode.WebviewPanel): void {
    for (const [key, value] of [...this.panels]) {
      if (value === panel) this.panels.delete(key);
    }
    this.panelMeta.delete(panel);
    this.preloadedReads.delete(panel);
    this.placeholderPanels.delete(panel);
    if (this.activeKey !== null && !this.panels.has(this.activeKey)) this.activeKey = null;
  }

  /** 资产根解析（安装态/开发态两布局——见 resolveAssetRoot；首次探测后缓存） */
  private async resolveAssetRootCached(): Promise<vscode.Uri> {
    this.assetRoot ??= await resolveAssetRoot(
      this.context.extensionUri,
      (base, ...segments) => this.vscode.Uri.joinPath(base, ...segments),
      async (uri) => {
        try {
          await this.vscode.workspace.fs.stat(uri);
          return true;
        } catch {
          return false;
        }
      }
    );
    return this.assetRoot;
  }

  /** 重渲染（`vviewer.reload` 命令面）：向该文档的 panel 重推 init */
  async reload(uri: vscode.Uri): Promise<boolean> {
    const panel = this.panels.get(uri.toString());
    if (!panel) return false;
    await this.sendInit(uri, panel);
    return true;
  }

  /**
   * 订阅设置与主题变更（spec H T6 实时生效——不要求重开文件）。
   *
   * 订阅面收敛在本方法内（宿主入口只登记 disposable）→ 订阅行为可单测（注入假
   * vscode 运行时触发事件即可断言推送路径）。
   */
  watchChanges(): vscode.Disposable[] {
    return [
      this.vscode.workspace.onDidChangeConfiguration((event) => {
        if (!event.affectsConfiguration('vviewer')) return;
        // 「默认折叠态」设置变更 → 清持久化覆盖：否则用户手动切换过一次后该设置永久失效
        // （评审 minor ②：设置静默死掉）
        if (event.affectsConfiguration('vviewer.toc.defaultCollapsed')) {
          void this.clearCollapsedState();
        }
        // CSP（allowRemoteServices 放行 CDN 引擎）或本地 GPL grammar 目录变化：重装
        // webview HTML（更新 CSP/localResourceRoots；webview 重新 ready 后走新 init）
        if (
          event.affectsConfiguration('vviewer.diagrams.allowRemoteServices') ||
          event.affectsConfiguration('vviewer.code.gplGrammarDir')
        ) {
          void this.refreshPanelsHtml();
        }
        void this.pushSettings();
      }),
      this.vscode.window.onDidChangeActiveColorTheme(() => {
        void this.pushTheme();
      })
    ];
  }

  /**
   * 向所有已开 panel 推送设置（spec H T6 实时生效：配置变更 → 不要求重开文件）。
   *
   * 每个 panel 按**各自文档的 languageId** 解析 per-language 覆盖（RF 9）——
   * 不同语言的文件可同时持有不同的引擎/图表档位。
   */
  async pushSettings(): Promise<void> {
    for (const [panel, meta] of this.panelMeta) {
      const configuration = this.vscode.workspace.getConfiguration(
        'vviewer',
        meta.languageId ? { languageId: meta.languageId } : undefined
      );
      const settings = readWebviewSettings(this.vscode.workspace, meta.languageId);
      const languageOverride = hasLanguageOverride(
        configuration,
        SETTING_KEYS.highlightEngine,
        meta.languageId
      );
      const message: HostToWebview = { kind: 'settings', settings, languageOverride };
      await panel.webview.postMessage(message);
    }
  }

  /** 向所有已开 panel 推送主题令牌（VSCode 活动主题变化 → 动态令牌整体替换 + mermaid 重画） */
  async pushTheme(): Promise<void> {
    const theme = await this.currentTheme();
    const message: HostToWebview = { kind: 'theme', theme };
    for (const panel of this.panelMeta.keys()) {
      await panel.webview.postMessage(message);
    }
  }

  /** 请求宿主触发导出（宿主命令面 → webview 组装自包含 HTML → 回到宿主写盘） */
  async requestExport(uri: vscode.Uri): Promise<boolean> {
    const panel = this.panels.get(uri.toString());
    if (!panel) return false;
    const message: HostToWebview = { kind: 'export-request' };
    await panel.webview.postMessage(message);
    return true;
  }

  /** 当前活动 panel 的文档 URI（无则 undefined） */
  activeDocumentUri(): vscode.Uri | undefined {
    if (this.activeKey === null) return undefined;
    const panel = this.panels.get(this.activeKey);
    return panel ? this.vscode.Uri.parse(this.activeKey) : undefined;
  }

  /** 配置变更后重装各面板 HTML（更新 CSP 与 localResourceRoots；webview 重新 ready 后 init） */
  private async refreshPanelsHtml(): Promise<void> {
    const assetRoot = await this.resolveAssetRootCached();
    for (const [panel, meta] of this.panelMeta) {
      // 占位面板跳过：保持无脚本 http 占位与禁用脚本状态，不被重装成正常 viewer
      if (this.placeholderPanels.has(panel)) continue;
      this.configureWebviewHtml(panel, meta.uri, assetRoot);
    }
  }

  /** 写 webview options + HTML（allowRemoteServices 决定 script-src 是否放行 CDN host） */
  private configureWebviewHtml(
    panel: vscode.WebviewPanel,
    uri: vscode.Uri,
    assetRoot: vscode.Uri
  ): void {
    this.placeholderPanels.delete(panel);
    const webview = panel.webview;
    webview.options = buildWebviewOptions(assetRoot, this.extraResourceRoots(assetRoot));
    const nonce = createNonce();
    webview.html = renderWebviewHtml({
      cspSource: webview.cspSource,
      nonce,
      scriptUri: webview
        .asWebviewUri(this.vscode.Uri.joinPath(assetRoot, 'webview', 'main.js'))
        .toString(),
      styleText: composeStyleText(),
      title: documentName(uri),
      lang: this.vscode.env.language,
      allowRemoteServices: this.readAllowRemoteServices()
    });
  }

  /** 额外 localResourceRoots（GPL 本地目录与在线 globalStorage 缓存基座） */
  private extraResourceRoots(assetRoot: vscode.Uri): vscode.Uri[] {
    const roots: vscode.Uri[] = [];
    const gplDir = this.readGplDirSafe();
    if (gplDir !== '') {
      const gplUri = this.fileUriFor(gplDir);
      if (gplUri) roots.push(gplUri);
    }
    const storage = this.context.globalStorageUri;
    if (storage && storage !== assetRoot) roots.push(storage);
    return roots;
  }

  private readAllowRemoteServices(): boolean {
    try {
      return readWebviewSettings(this.vscode.workspace).allowRemoteServices;
    } catch {
      return false;
    }
  }

  private readGplDirSafe(): string {
    try {
      return readGplGrammarDir(this.vscode.workspace);
    } catch {
      return '';
    }
  }

  private fileUriFor(pathValue: string): vscode.Uri | null {
    if (pathValue === '') return null;
    const uriApi = this.vscode.Uri as unknown as { file?: (p: string) => vscode.Uri };
    if (typeof uriApi.file === 'function') return uriApi.file(pathValue);
    const parse = (this.vscode.Uri as unknown as { parse?: (v: string) => vscode.Uri }).parse;
    if (typeof parse === 'function') {
      const normalized = pathValue.replace(/\\/g, '/');
      return parse(normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`);
    }
    return null;
  }

  private toWebviewBase(webview: vscode.Webview, fsPath: string): string {
    const clean = fsPath.replace(/[\\/]+$/, '') || fsPath;
    const uri = this.fileUriFor(clean);
    if (!uri) return ensureTrailingSlash(fsPath);
    return ensureTrailingSlash(webview.asWebviewUri(uri).toString());
  }

  /** 懒构造远程资产上下文（offline 变体 / 无 globalStorage → provider=null） */
  private remoteContext(): Promise<{
    config: RemoteAssetConfig;
    provider: RemoteAssetProvider | null;
  }> {
    this.remoteContextPromise ??= this.createRemoteContext();
    return this.remoteContextPromise;
  }

  private async createRemoteContext(): Promise<{
    config: RemoteAssetConfig;
    provider: RemoteAssetProvider | null;
  }> {
    const config = await this.resolveRemoteConfig();
    const storage = this.context.globalStorageUri;
    const storagePath = typeof storage?.fsPath === 'string' ? storage.fsPath : '';
    if (config.variant === 'offline' || storagePath === '') {
      return { config, provider: null };
    }
    const provider = createRemoteAssetProvider({
      globalStorageUri: storagePath,
      cdnBases: config.cdnBases,
      versionKey: config.versionKey,
      foreignBaseUrls: config.foreignBaseUrls,
      queryDirAliases: config.queryDirAliases ?? {},
      ...(this.remoteOptions.fetchImpl ? { fetchImpl: this.remoteOptions.fetchImpl } : {}),
      ...(this.remoteOptions.fs ? { fs: this.remoteOptions.fs } : {}),
      ...(this.remoteOptions.gunzipImpl ? { gunzipImpl: this.remoteOptions.gunzipImpl } : {})
    });
    if (!this.remoteCleanupStarted) {
      this.remoteCleanupStarted = true;
      try {
        await provider.cleanup(config.versionKey);
        // 预热合并 manifest（spec §5.3(2)：初始化即拉各 base manifest 建远端语言表）
        await provider.prefetchManifest();
      } catch (err: unknown) {
        console.warn(`[vviewer] remote asset cache cleanup failed: ${errorMessage(err)}`);
      }
    }
    return { config, provider };
  }

  private async resolveRemoteConfig(): Promise<RemoteAssetConfig> {
    if (this.remoteOptions.resolveConfig) return this.remoteOptions.resolveConfig();
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const env: Record<string, string | undefined> = { ...(proc?.env ?? {}) };
    // 构建期 define 优先于进程 env：即使 dist/remote-assets.json 缺失/不可读，
    // offline 构建也 fail-safe 保持离线（绝不因元数据缺件误走在线通道）
    env['VV_VSCODE_VARIANT'] = currentBuildVariant();
    let queryDirAliases: Record<string, unknown> = {};
    try {
      const assetRoot = await this.resolveAssetRootCached();
      const metaUri = this.vscode.Uri.joinPath(assetRoot, 'remote-assets.json');
      const bytes = await this.vscode.workspace.fs.readFile(metaUri);
      const meta = JSON.parse(new TextDecoder().decode(bytes)) as {
        variant?: unknown;
        cdnBases?: unknown;
        versionKey?: unknown;
        queryDirAliases?: unknown;
      };
      if (meta && typeof meta === 'object') {
        if (typeof meta.variant === 'string') env['VV_VSCODE_VARIANT'] = meta.variant;
        if (Array.isArray(meta.cdnBases)) {
          env['VV_VSCODE_CDN_BASES'] = meta.cdnBases
            .filter((item): item is string => typeof item === 'string')
            .join('|');
        }
        if (typeof meta.versionKey === 'string') env['VV_VSCODE_VERSION'] = meta.versionKey;
        if (
          meta.queryDirAliases &&
          typeof meta.queryDirAliases === 'object' &&
          !Array.isArray(meta.queryDirAliases)
        ) {
          queryDirAliases = meta.queryDirAliases as Record<string, unknown>;
        }
      }
    } catch {
      /* 缺 dist 元数据：回落 env / 缺省（dev） */
    }
    return resolveRemoteAssetConfig(env, queryDirAliases);
  }

  dispose(): void {
    for (const panel of this.panels.values()) panel.dispose();
    this.panels.clear();
    this.activeKey = null;
  }

  /** 推送 init（文档字节 + 设置 + 主题 + 资产 URI） */
  private async sendInit(uri: vscode.Uri, panel: vscode.WebviewPanel): Promise<void> {
    const preloaded = this.preloadedReads.get(panel);
    this.preloadedReads.delete(panel);
    const outcome = preloaded ?? (await readDocumentBytes(this.vscode.workspace.fs, uri));
    if (!outcome.ok && outcome.reason === 'error') {
      await this.showRestorePlaceholder(panel, uri, false);
      return;
    }
    const size = outcome.ok ? outcome.size : outcome.reason === 'too-large' ? outcome.size : 0;
    const bytes = outcome.ok ? outcome.bytes : new Uint8Array(0);
    const languageId = await this.resolveLanguageId(uri, size);
    const settings = readWebviewSettings(this.vscode.workspace, languageId);
    const theme = await this.currentTheme();
    const message: HostToWebview = {
      kind: 'init',
      doc: { name: documentName(uri), path: uri.path, size, bytes, languageId },
      theme,
      settings,
      assets: await this.buildAssets(panel.webview),
      // 折叠态记忆 workspaceState（spec §4.2）：持久值优先，缺省回落设置的
      // `tocDefaultCollapsed`
      toc: { collapsed: this.readCollapsedState() ?? settings.tocDefaultCollapsed }
    };
    // 记 languageId——设置变更推送时按各自文档的语言解析 per-language 覆盖
    const meta = this.panelMeta.get(panel);
    if (meta) meta.languageId = languageId;
    await panel.webview.postMessage(message);
    // 远端语言表异步补推（不阻塞 init 投递；offline / 失败静默）
    void this.pushRemoteGrammars(panel);
  }

  /**
   * 异步推送远端语言表（remote-grammars）：offline 变体 / 无 provider 直接返回；
   * 任何失败（配置解析 / manifest 拉取 / postMessage）仅 console.warn 吞掉，绝不
   * 抛出（`void` 调用方无 catch 面，且不得阻断 init / ensure 主路径）。
   */
  private async pushRemoteGrammars(panel: vscode.WebviewPanel): Promise<void> {
    try {
      const { provider } = await this.remoteContext();
      if (!provider) return;
      const table = await provider.getLanguageTable();
      const message: HostToWebview = {
        kind: 'remote-grammars',
        languages: table.languages,
        complete: table.complete
      };
      await panel.webview.postMessage(message);
    } catch (err: unknown) {
      console.warn(`[vviewer] remote grammar table failed: ${errorMessage(err)}`);
    }
  }

  /** 当前主题（kind + `--ui-*` 令牌快照 + 可选活动文本主题 JSON 原文） */
  private async currentTheme(): Promise<ThemePayload> {
    const kind =
      this.vscode.window.activeColorTheme.kind === this.vscode.ColorThemeKind.Dark ? 'dark' : 'light';
    const themeJson = await readActiveThemeJson(this.vscode);
    return themeJson !== undefined
      ? { kind, cssVars: themeCssVars(kind), themeJson }
      : { kind, cssVars: themeCssVars(kind) };
  }

  /** 资产 URI（含 grammar 清单读取 + GPL 本地目录合并 + foreign 资产基座判定） */
  private async buildAssets(webview: vscode.Webview): Promise<AssetUris> {
    const assetRoot = await this.resolveAssetRootCached();
    const joinPath = (base: vscode.Uri, ...segments: string[]): vscode.Uri =>
      this.vscode.Uri.joinPath(base, ...segments);
    // 本地 foreign 合并树（offline 构建采集）：规范布局 `webview/assets/foreign`（Task 13
    // collect-assets 同源），并兼容探测旧命名 `foreign-assets`；均不存在（online）→ null。
    const foreignCandidates = [FOREIGN_ASSETS_SUBDIR, LEGACY_FOREIGN_ASSETS_SUBDIR].map((segments) =>
      joinPath(assetRoot, 'webview', ...segments)
    );
    let foreignAssetsBase: string | null = null;
    for (const dir of foreignCandidates) {
      if (await this.documentExists(dir)) {
        foreignAssetsBase = `${webview.asWebviewUri(dir).toString()}/`;
        break;
      }
    }
    const grammarAssets = await this.readGrammarAssets(webview, assetRoot);
    const foreignAssetBases = await this.readCachedForeignBases(webview);
    return buildAssetUris({
      webview,
      assetRoot,
      joinPath,
      grammars: grammarAssets.grammars,
      foreignAssetsBase,
      ...(grammarAssets.queriesBases ? { queriesBases: grammarAssets.queriesBases } : {}),
      ...(foreignAssetBases ? { foreignAssetBases } : {})
    });
  }

  /** 读 grammar 清单（本地 manifest + `vviewer.code.gplGrammarDir` 合并；GPL 目录不可读仅 warn） */
  private async readGrammarAssets(
    webview: vscode.Webview,
    assetRoot: vscode.Uri
  ): Promise<{ grammars: GrammarTable; queriesBases?: Record<string, string> }> {
    const grammars: GrammarTable = await this.readGrammarTable(assetRoot);
    const queriesBases: Record<string, string> = {};
    const gplDir = this.readGplDirSafe();
    if (gplDir !== '') {
      try {
        const dirUri = this.fileUriFor(gplDir);
        if (!dirUri) throw new Error('Uri.file unavailable');
        const manifestUri = this.vscode.Uri.joinPath(dirUri, 'grammars', 'manifest.json');
        const bytes = await this.vscode.workspace.fs.readFile(manifestUri);
        const manifest = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        const gplTable = toGrammarTable(manifest);
        if (Object.keys(gplTable).length > 0) {
          const grammarsBase = ensureTrailingSlash(
            webview
              .asWebviewUri(this.vscode.Uri.joinPath(dirUri, 'grammars'))
              .toString()
          );
          const queriesBase = ensureTrailingSlash(
            webview
              .asWebviewUri(this.vscode.Uri.joinPath(dirUri, 'queries'))
              .toString()
          );
          for (const [lang, entry] of Object.entries(gplTable)) {
            if (grammars[lang]) continue; // 本地内置优先（GPL 语言与 core 集不相交，防御同键）
            grammars[lang] = { ...entry, base: grammarsBase };
            queriesBases[lang] = queriesBase;
          }
        }
      } catch (err: unknown) {
        console.warn(`[vviewer] GPL grammar directory unusable (${gplDir}): ${errorMessage(err)}`);
      }
    }
    return Object.keys(queriesBases).length > 0
      ? { grammars, queriesBases }
      : { grammars };
  }

  /** 读本地 grammar 清单（manifest 的 grammars 键集）——缺件即空表（webview 侧可见降级） */
  private async readGrammarTable(assetRoot?: vscode.Uri): Promise<GrammarTable> {
    const root = assetRoot ?? (await this.resolveAssetRootCached());
    const uri = this.vscode.Uri.joinPath(
      root,
      'webview',
      'assets',
      'grammars',
      'manifest.json'
    );
    try {
      const bytes = await this.vscode.workspace.fs.readFile(uri);
      const manifest = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      // 映射单源：manifest → GrammarTable 的规则只在 webview/assets.ts 一处实现（Task 12
      // 起保留条目 base，供 GPL/在线缓存层）
      return toGrammarTable(manifest);
    } catch {
      return {};
    }
  }

  /** 读磁盘上已完成的 foreign 包缓存（online 缓存命中预填 per-package base 表） */
  private async readCachedForeignBases(
    webview: vscode.Webview
  ): Promise<Record<string, string> | undefined> {
    try {
      const { provider } = await this.remoteContext();
      if (!provider) return undefined;
      const cached = await provider.getCachedForeignBases();
      const mapped: Record<string, string> = {};
      for (const [pkg, fsPath] of Object.entries(cached)) {
        mapped[pkg] = this.toWebviewBase(webview, fsPath);
      }
      return Object.keys(mapped).length > 0 ? mapped : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * 取文档 languageId（per-language 设置覆盖的前提，RF 9）。
   *
   * 优先取已打开的文本文档（零成本）；否则在文件较小时程序化打开文本文档取 languageId
   * （VSCode 无「不经打开即取 languageId」的公开 API）。超限文件不打开（避免大文件入内存）。
   */
  private async resolveLanguageId(uri: vscode.Uri, size: number): Promise<string | undefined> {
    const opened = this.vscode.workspace.textDocuments.find(
      (doc) => doc.uri.toString() === uri.toString()
    );
    if (opened) return opened.languageId;
    if (size > LANGUAGE_PROBE_MAX_BYTES) return undefined;
    try {
      const doc = await this.vscode.workspace.openTextDocument(uri);
      return doc.languageId;
    } catch {
      return undefined;
    }
  }

  /** webview → host 消息路由 */
  private async handleMessage(
    documentUri: vscode.Uri,
    panel: vscode.WebviewPanel,
    message: unknown
  ): Promise<void> {
    if (!isWebviewToHost(message)) return;
    switch (message.kind) {
      case 'ready': {
        // 就绪握手（评审 important ⑨）：webview 脚本加载即上报 ready，宿主据此投递
        // init——「设完 html 立刻 postMessage」在 webview 监听器注册前投递即丢 →
        // 面板内容区空白且无任何提示。webview 侧在收到 init 前定时重发 ready，
        // 故本路径幂等（重复 ready → 重推 init，webview 侧按 init 重装配）。
        // 单飞：sendInit 含异步读盘/主题/资产（含首次缓存清理，可 >200ms），在途期间
        // 到达的重复 ready 直接跳过，避免并发 sendInit 触发 webview 多 init 重入。
        if (this.initInFlight.has(panel)) return;
        const task: Promise<void> = this.sendInit(
          this.panelMeta.get(panel)?.uri ?? documentUri,
          panel
        ).finally(() => {
          if (this.initInFlight.get(panel) === task) this.initInFlight.delete(panel);
        });
        this.initInFlight.set(panel, task);
        await task;
        return;
      }
      case 'read-file':
        await this.handleReadFile(documentUri, panel, message.id, message.path);
        return;
      case 'stat-file':
        await this.handleStatFile(documentUri, panel, message.id, message.path);
        return;
      case 'export-html':
        await this.handleExportHtml(
          documentUri,
          panel,
          message.id,
          message.html,
          message.suggestedName
        );
        return;
      case 'save-attachment':
        await this.handleSaveAttachment(
          documentUri,
          panel,
          message.id,
          message.name,
          message.bytes
        );
        return;
      case 'open-external':
        await this.handleOpenExternal(message.url);
        return;
      case 'navigate':
        await this.handleNavigate(documentUri, panel, message.path);
        return;
      case 'toc-collapsed':
        await this.writeCollapsedState(message.collapsed);
        return;
      case 'ensure-grammar':
        await this.handleEnsureGrammar(panel, message.id, message.lang);
        return;
      case 'ensure-foreign-assets':
        await this.handleEnsureForeignAssets(panel, message.id, message.package);
        return;
      case 'report':
        this.handleReport(message.level, message.message);
        return;
    }
  }

  /** 在线 grammar 按需 ensure：provider 缓存下载 → asWebviewUri 映射 → grammar-ready/failed */
  private async handleEnsureGrammar(
    panel: vscode.WebviewPanel,
    id: number,
    lang: string
  ): Promise<void> {
    let response: HostToWebview;
    try {
      const { provider } = await this.remoteContext();
      if (!provider) {
        response = { kind: 'grammar-failed', id, lang, reason: 'remote-disabled' };
      } else {
        try {
          const result = await provider.ensureGrammar(lang);
          const entry: GrammarAssetEntry = {
            ...result.entry,
            base: this.toWebviewBase(panel.webview, result.entry.base)
          };
          response = {
            kind: 'grammar-ready',
            id,
            lang: result.lang,
            entry,
            grammarsBase: this.toWebviewBase(panel.webview, result.grammarsBase),
            queriesBase: this.toWebviewBase(panel.webview, result.queriesBase)
          };
        } catch (err: unknown) {
          response = { kind: 'grammar-failed', id, lang, reason: remoteAssetErrorReason(err) };
        }
      }
    } catch (err: unknown) {
      response = { kind: 'grammar-failed', id, lang, reason: remoteAssetErrorReason(err) };
    }
    await panel.webview.postMessage(response);
    if (response.kind === 'grammar-failed' && response.reason === 'grammar-not-found') {
      // 未命中：provider 可能刚重拉过残缺 manifest → 补推最新远端语言表（best effort）
      void this.pushRemoteGrammars(panel);
    }
  }

  /** 在线 foreign 资产按需 ensure：provider 解包缓存 → asWebviewUri → foreign-assets-ready/failed */
  private async handleEnsureForeignAssets(
    panel: vscode.WebviewPanel,
    id: number,
    pkg: string
  ): Promise<void> {
    let response: HostToWebview;
    try {
      const { provider } = await this.remoteContext();
      if (!provider) {
        response = { kind: 'foreign-assets-failed', id, package: pkg, reason: 'remote-disabled' };
      } else {
        try {
          const result = await provider.ensureForeignAssets(pkg);
          response = {
            kind: 'foreign-assets-ready',
            id,
            package: result.package,
            base: this.toWebviewBase(panel.webview, result.base)
          };
        } catch (err: unknown) {
          response = {
            kind: 'foreign-assets-failed',
            id,
            package: pkg,
            reason: remoteAssetErrorReason(err)
          };
        }
      }
    } catch (err: unknown) {
      response = {
        kind: 'foreign-assets-failed',
        id,
        package: pkg,
        reason: remoteAssetErrorReason(err)
      };
    }
    await panel.webview.postMessage(response);
  }

  /** 按路径读文件（相对链接/相对图片探测面，spec §7 ①） */
  private async handleReadFile(
    documentUri: vscode.Uri,
    panel: vscode.WebviewPanel,
    id: number,
    path: string
  ): Promise<void> {
    const target = this.resolveRelative(documentUri, path);
    const outcome = await readDocumentBytes(this.vscode.workspace.fs, target);
    const message: HostToWebview = outcome.ok
      ? { kind: 'file-bytes', id, bytes: outcome.bytes }
      : { kind: 'file-bytes', id, bytes: null, error: outcome.reason };
    await panel.webview.postMessage(message);
  }

  /**
   * 存在性探测（**只 stat 不读字节**）——相对链接解析通道（评审 minor：原实现整文件
   * 读入内存判存在，≤200MB 大文件点击即一次全量读）。
   */
  private async handleStatFile(
    documentUri: vscode.Uri,
    panel: vscode.WebviewPanel,
    id: number,
    path: string
  ): Promise<void> {
    const target = this.resolveRelative(documentUri, path);
    const message: HostToWebview = { kind: 'file-stat', id, exists: await this.documentExists(target) };
    await panel.webview.postMessage(message);
  }

  /** 文档是否存在（stat 判定；不读字节） */
  private async documentExists(uri: vscode.Uri): Promise<boolean> {
    try {
      await this.vscode.workspace.fs.stat(uri);
      return true;
    } catch {
      return false;
    }
  }

  /** 导出 HTML 写盘（showSaveDialog + fs.writeFile → export-result 回执） */
  private async handleExportHtml(
    documentUri: vscode.Uri,
    panel: vscode.WebviewPanel,
    id: number,
    html: string,
    suggestedName: string
  ): Promise<void> {
    try {
      const target = await this.vscode.window.showSaveDialog({
        defaultUri: this.suggestedExportUri(documentUri, suggestedName)
      });
      if (!target) {
        await panel.webview.postMessage({ kind: 'export-result', id, ok: false, error: CANCELLED_ERROR });
        return;
      }
      await this.vscode.workspace.fs.writeFile(target, new TextEncoder().encode(html));
      await panel.webview.postMessage({ kind: 'export-result', id, ok: true, path: target.fsPath });
    } catch (e: unknown) {
      await panel.webview.postMessage({
        kind: 'export-result',
        id,
        ok: false,
        error: errorMessage(e)
      });
    }
  }

  /** 嵌套附件另存（showSaveDialog + fs.writeFile → save-attachment-result 回执） */
  private async handleSaveAttachment(
    documentUri: vscode.Uri,
    panel: vscode.WebviewPanel,
    id: number,
    name: string,
    bytes: Uint8Array
  ): Promise<void> {
    const result = await saveAttachmentFile(this.vscode, documentUri, name, bytes);
    const message: HostToWebview = {
      kind: 'save-attachment-result',
      id,
      ok: result.ok,
      ...(result.path !== undefined ? { path: result.path } : {}),
      ...(result.error !== undefined ? { error: result.error } : {})
    };
    await panel.webview.postMessage(message);
  }

  /**
   * 相对链接导航（spec §7 ①）。
   *
   * **交 VSCode 原生 `vscode.open` 打开目标**（而非就地改写当前面板的内容）：
   * custom editor 的 editor 与其 CustomDocument 绑定，就地换内容会让 editor 的文档
   * 绑定与实际显示不一致（标题/文档身份漂移），且从资源管理器再打开目标文档时会出现
   * 「两个 editor 显示同一文档」与「新 editor 未装配 → 白屏」。走原生 open 后：目标文档
   * 由 VSCode 正常路由到本扩展（selector 认领的扩展名）或默认文本编辑器，新 editor 的
   * 装配走常规 `attach` 路径。
   */
  private async handleNavigate(
    documentUri: vscode.Uri,
    _panel: vscode.WebviewPanel,
    path: string
  ): Promise<void> {
    const target = this.resolveRelative(documentUri, path);
    // 存在性判定走 stat（**不读字节**——评审 minor：原实现整文件读入内存判存在）
    const exists = await this.documentExists(target);
    if (!exists) {
      // 缺件 → 可见失败面（提示条由 webview 侧呈现；此处走 host 错误通道）
      void this.vscode.window.showErrorMessage(t('notice.file.missing', { path }));
      return;
    }
    await this.vscode.commands.executeCommand('vscode.open', target);
  }

  /** 打开外部链接（走 VSCode 原生 open——不经 webview 导航） */
  private async handleOpenExternal(url: string): Promise<void> {
    try {
      await this.vscode.commands.executeCommand('vscode.open', this.vscode.Uri.parse(url));
    } catch (e: unknown) {
      console.warn(`[vviewer] ${t('errors.link.openExternalFailed')}: ${errorMessage(e)}`);
    }
  }

  /** webview 报告（webview 无 console 出口 → 走 host 通道；host 侧 console 兜底可见） */
  private handleReport(level: 'warn' | 'error', message: string): void {
    const text = `[vviewer] ${message}`;
    if (level === 'error') {
      console.error(text);
      void this.vscode.window.showErrorMessage(message);
    } else {
      console.warn(text);
    }
  }

  /** 建议的导出路径（工作区首目录优先，回落文档所在目录） */
  private suggestedExportUri(documentUri: vscode.Uri, suggestedName: string): vscode.Uri {
    const folder = this.vscode.workspace.workspaceFolders?.[0]?.uri ?? this.vscode.Uri.joinPath(documentUri, '..');
    return this.vscode.Uri.joinPath(folder, suggestedName);
  }

  /** 相对路径解析（相对文档所在目录） */
  private resolveRelative(documentUri: vscode.Uri, path: string): vscode.Uri {
    const cleaned = path.replace(/^\/+/, '').replace(/^\.\//, '');
    return this.vscode.Uri.joinPath(documentUri, '..', cleaned);
  }
}

/**
 * 附件名消毒（嵌套附件另存）：复用共享文件名化（`fileNameOnly`），空/点段回落 'attachment'。
 */
export function safeAttachmentName(name: string): string {
  return fileNameOnly(name) || 'attachment';
}

/**
 * 附件字节归一（save-attachment 入参）：接受 Uint8Array / ArrayBufferView / ArrayBuffer，
 * 其他输入返回 null——拒绝非法输入（防 `new Uint8Array(undefined)` 静默写出空文件）。
 */
export function attachmentBytes(bytes: unknown): Uint8Array | null {
  if (bytes instanceof Uint8Array) return bytes;
  if (ArrayBuffer.isView(bytes)) {
    return new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
  }
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  return null;
}

/** 附件另存结果（host 侧 showSaveDialog + writeFile） */
export interface SaveAttachmentOutcome {
  ok: boolean;
  path?: string;
  error?: string;
}

/**
 * 嵌套附件另存内核（纯函数，vscode 运行时注入）：
 * 字节归一校验（非法输入拒写 error='invalid-attachment-bytes'）→ showSaveDialog
 * （工作区首目录优先，回落文档所在目录）→ 取消返回 error=CANCELLED_ERROR →
 * workspace.fs.writeFile 落盘 → 成功返回落盘 fsPath；异常折叠为 error 消息。
 */
export async function saveAttachmentFile(
  runtime: Pick<VscodeRuntime, 'window' | 'workspace' | 'Uri'>,
  documentUri: vscode.Uri,
  name: string,
  bytes: Uint8Array
): Promise<SaveAttachmentOutcome> {
  const payload = attachmentBytes(bytes);
  if (!payload) return { ok: false, error: 'invalid-attachment-bytes' };
  try {
    const folder =
      runtime.workspace.workspaceFolders?.[0]?.uri ?? runtime.Uri.joinPath(documentUri, '..');
    const target = await runtime.window.showSaveDialog({
      defaultUri: runtime.Uri.joinPath(folder, safeAttachmentName(name))
    });
    if (!target) return { ok: false, error: CANCELLED_ERROR };
    await runtime.workspace.fs.writeFile(target, payload);
    return { ok: true, path: target.fsPath };
  } catch (e: unknown) {
    return { ok: false, error: errorMessage(e) };
  }
}

/** 文档名（文件名，含扩展名） */
export function documentName(uri: vscode.Uri): string {
  const segments = uri.path.split('/');
  return segments[segments.length - 1] ?? uri.path;
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith('/') ? value : `${value}/`;
}
