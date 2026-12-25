// foreignRenderers.ts — VSCode webview 的 file-viewer 桥接装配（Task 10；按 web
// apps/web/src/lib/foreignRenderers.ts 移植）。
//
// 与 web 版差异（全部收敛为注入面，渲染语义单源）：
// - 资产基座：不经 web settings/cdnProfiles 三层链读取，改由 AssetUris 注入：
//   opts.assetBase（offline 合并树）+ opts.assetBases（online 逐包缓存映射）。**null/空
//   绝不回落 jsdelivr CDN**（Task 10 review ruling）：缺失包经 opts.ensureAssets 触发
//   host ensure-foreign-assets；失败抛错 → dispatcher 错误卡。mount 期以 @file-viewer/core
//   全局 setDefaultFileViewerAssetBaseUrl 为权威基座，组包归属切换 / mount 串行队列 /
//   嵌套豁免与 web 同语义。
// - 嵌套附件下载兜底：web 用 DOM `<a download>`；VSCode 注入 opts.saveAttachment
//   （host showSaveDialog + writeFile），桥接层 downloadAttachment 缝与装配层 nestedDispatch
//   共用同一通道，模块本体不触 DOM anchor。
// - i18n：文案取扩展自有目录（默认 ../i18n/core 的 translate；t 可注入供测试/宿主）。
// - worker 资产 URL：由 core 基于 foreignAssetsBase 解析（asWebviewUri 本地 URI 或 CDN），
//   跨源 Worker 经 foreignWorkerBridge（同源 blob 引导）适配。
//
// 20 组渲染器经 @bhxch/vviewer-render-foreign 的 wrapFileViewerRenderer 桥接为 vviewer
// Renderer；扩展名绑定逐字取 web 表（20 组 / 122 扩展名；jxl 不绑定；docx/pptx/xlsx/csv
// 归 foreign 组默认所有，core 简化视图降为 altExtensions 候选）。全部 @file-viewer/*
// 动态 import（core 亦在 mount 首调时懒加载），主 chunk 零混入。
import type { FileSource, Renderer, TreeStore } from '@bhxch/vviewer-core';
import {
  wrapFileViewerRenderer,
  disposeForeignRendered,
  type ForeignMount,
  type ForeignMountArgs,
  type ForeignMountResult,
  type NestedDispatch
} from '@bhxch/vviewer-render-foreign';
import { resolveForeignAssetBase, resolveForeignAssetPackageBase, type ForeignAssetPackage } from './foreignAssets';
import { wireForeignZoom } from './foreignZoom';
import { translate as defaultTranslate, type MessageKey, type MessageParams } from '../i18n/core';
import type { WebviewSettings } from '../host/protocol';
// 跨源 worker blob 引导桥（模块级副作用安装；同源 URL 直通）
import './foreignWorkerBridge';
// type-only：编译期擦除，零运行时 chunk 影响
import type {
  FileRenderContext,
  FileRenderHandler,
  FileViewerRenderedInstance,
  FileViewerRendererDispatcher,
  FileViewerRendererPlugin,
  RendererDefinition
} from '@file-viewer/core';

type ForeignPlugin = FileViewerRendererPlugin<FileRenderHandler<FileViewerRenderedInstance, HTMLDivElement>>;
type ForeignHandler = ForeignPlugin['handlers'] extends readonly (infer E)[] | undefined
  ? E extends { handler: infer F }
    ? F
    : never
  : never;
type ForeignDispatcher = FileViewerRendererDispatcher<ForeignHandler>;

/** 文案取值（缺省扩展目录 translate；可注入） */
export type ForeignTextFn = (key: MessageKey, params?: MessageParams) => string;

/** 嵌套附件另存通道（VSCode host save-attachment；参数顺序 name, bytes 便于宿主消息） */
export type ForeignSaveAttachment = (name: string, data: Uint8Array) => void | Promise<unknown>;

/** 在线 foreign 资产 ensure 结果（host ensure-foreign-assets 往返） */
export interface ForeignAssetsEnsureOutcome {
  ok: boolean;
  base?: string;
  reason?: string;
}

/** 在线 foreign 资产 ensure 回调（缺失包按需触发） */
export type ForeignEnsureAssetsFn = (
  pkg: ForeignAssetPackage
) => Promise<ForeignAssetsEnsureOutcome>;

/** 由文件名取小写扩展名（registry 归一语义同款：小写无点）。 */
function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

/**
 * Uint8Array → ArrayBuffer：恒拷贝。foreign handler 侧可能滞留/转交该 buffer
 * （解析器闭包持有、wasm 侧转移），绝不与 dispatcher 持有的全量 buffer 共享底层
 * ArrayBuffer——重渲染/open-as 重入的字节面不受 mount 侧破坏。
 */
function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

/** renderNestedBuffer 的 type 实参为裸扩展名——合成文件名供分派/下载兜底使用。 */
export function nestedName(type: string): string {
  const raw = type.trim();
  if (raw.includes('.')) return raw;
  const ext = raw.toLowerCase();
  return ext ? `attachment.${ext}` : 'attachment';
}

/** 文件名化：取 basename（'/'、'\' 分隔符之后的部分），拒空/纯空白/'.'/'..'。 */
export function fileNameOnly(raw: string | undefined): string {
  if (raw === undefined) return '';
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  const base = trimmed.split(/[\\/]/).pop() ?? '';
  if (base === '' || base === '.' || base === '..') return '';
  return base;
}

/** 嵌套派发名（= 路由依据 + 下载兜底落盘名）：原名优先，否则扩展名派生。 */
export function nestedDispatchName(type: string, rawName?: string): string {
  const fromRaw = fileNameOnly(rawName);
  if (fromRaw !== '') return fromRaw;
  return fileNameOnly(nestedName(type)) || 'attachment';
}

/** 装配级状态（每次 createForeignFileRenderers 独立——避免测试/重装配共享已应用基座） */
interface ForeignAssemblyState {
  coreModule: typeof import('@file-viewer/core') | null;
  appliedAssetBase: string | null;
  assemblyBase: string;
  packageBases: Record<string, string>;
  ensureAssets?: ForeignEnsureAssetsFn;
  onAssetsReady?: (pkg: ForeignAssetPackage, base: string) => void;
  nestedForeignTargets: WeakSet<HTMLElement>;
  mountQueueTail: Promise<unknown>;
}

function applyForeignAssetBase(state: ForeignAssemblyState, base: string): void {
  if (!state.coreModule || base === '' || state.appliedAssetBase === base) return;
  state.coreModule.setDefaultFileViewerAssetBaseUrl(base);
  state.appliedAssetBase = base;
}

/** 当前可用的包基座：逐包缓存映射 > offline 合并树（含旧式 CDN 形态 per-package 替换）。 */
function resolveAvailablePackageBase(
  state: ForeignAssemblyState,
  pkg: ForeignAssetPackage | null
): string {
  if (pkg !== null) {
    const mapped = state.packageBases[pkg];
    if (typeof mapped === 'string' && mapped.trim() !== '') {
      return resolveForeignAssetPackageBase(pkg, mapped);
    }
    if (state.assemblyBase !== '') return resolveForeignAssetPackageBase(pkg, state.assemblyBase);
    return '';
  }
  const standard = state.packageBases['assets-standard'];
  if (typeof standard === 'string' && standard.trim() !== '') {
    return resolveForeignAssetBase(standard);
  }
  return state.assemblyBase;
}

/** 需要外置资产包的组：无基座则触发 host ensure；失败返回空串（调用方落错误卡）。 */
async function ensurePackageBase(
  state: ForeignAssemblyState,
  pkg: ForeignAssetPackage,
  text: ForeignTextFn
): Promise<string> {
  const available = resolveAvailablePackageBase(state, pkg);
  if (available !== '') return available;
  if (!state.ensureAssets) {
    throw new Error(text('viewer.foreign.assetsUnavailable', { package: pkg, reason: 'no-provider' }));
  }
  const outcome = await state.ensureAssets(pkg);
  if (outcome.ok && typeof outcome.base === 'string' && outcome.base.trim() !== '') {
    const base = resolveForeignAssetBase(outcome.base);
    state.packageBases[pkg] = base;
    state.onAssetsReady?.(pkg, base);
    return resolveForeignAssetPackageBase(pkg, base);
  }
  throw new Error(
    text('viewer.foreign.assetsUnavailable', {
      package: pkg,
      reason: outcome.reason ?? 'unavailable'
    })
  );
}

function pluginMount(
  load: () => Promise<ForeignPlugin>,
  groupId: string,
  state: ForeignAssemblyState,
  text: ForeignTextFn
): ForeignMount {
  let dispatcher: Promise<ForeignDispatcher> | null = null;
  const loadDispatcher = (): Promise<ForeignDispatcher> =>
    (dispatcher ??= (async () => {
      const [core, plugin] = await Promise.all([import('@file-viewer/core'), load()]);
      state.coreModule = core;
      const registry = core.createRendererRegistry((plugin.definitions ?? []) as readonly RendererDefinition[]);
      return core.createFileViewerRendererDispatcher<ForeignHandler>({ registry, handlers: plugin.handlers ?? [] });
    })());
  const mountBody = async (args: ForeignMountArgs): Promise<ForeignMountResult> => {
    const d = await loadDispatcher();
    const ext = extOf(args.name);
    const handler = d.get(ext);
    if (!handler) throw new Error(text('viewer.foreign.noHandler', { ext, name: args.name }));
    // 组资产包基座切换（无资产组为 null——保持当前基座不动）：在线缺基座 → host ensure；
    // 失败抛错交 dispatcher 错误卡（绝不静默回落 CDN）
    const pkg = foreignGroupAssetPackage(groupId, ext);
    const savedBase = state.appliedAssetBase;
    const targetBase = pkg
      ? await ensurePackageBase(state, pkg, text)
      : resolveAvailablePackageBase(state, null);
    if (targetBase !== '') applyForeignAssetBase(state, targetBase);
    const context: FileRenderContext = {
      filename: args.name,
      sourceFile: args.file,
      signal: args.signal,
      renderNestedBuffer: async (nestedBuffer, nestedType, nestedTarget, nestedCtx) => {
        // 嵌套 target 登记：嵌套 foreign mount 据此豁免队列内联执行，防祖先任务占队死锁
        state.nestedForeignTargets.add(nestedTarget);
        // 嵌套字节恒拷贝：上游附件 buffer 与 vviewer 渲染器字节面分离
        const nestedBytes = new Uint8Array(nestedBuffer).slice();
        await args.renderNested(nestedBytes, nestedDispatchName(nestedType, nestedCtx?.filename), nestedTarget);
        return undefined;
      }
    };
    try {
      const rendered = await handler(toArrayBuffer(args.data), args.target as HTMLDivElement, ext, context);
      const zoomProvider = state.coreModule?.findFileViewerZoomProvider(args.target);
      const detachZoom = zoomProvider ? wireForeignZoom(args.target, zoomProvider) : null;
      return {
        destroy: () => {
          detachZoom?.();
          disposeForeignRendered(rendered);
        }
      };
    } finally {
      if (targetBase !== '') {
        const restore = savedBase ?? state.assemblyBase;
        applyForeignAssetBase(state, restore);
      }
    }
  };
  return (args: ForeignMountArgs): Promise<ForeignMountResult> => {
    // 嵌套重入：内联执行（防祖先任务占队死锁）
    if (state.nestedForeignTargets.has(args.target)) return mountBody(args);
    // 顶层 mount：基座切换+handler 调用整体入队（spreadsheet 组跨 await 基座窗口）
    const task = state.mountQueueTail.then(() => mountBody(args));
    state.mountQueueTail = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  };
}

/** 每组资产包归属（与 web FOREIGN_GROUP_ASSET_PACKAGE 逐字一致）。 */
export const FOREIGN_GROUP_ASSET_PACKAGE: Record<string, (ext: string) => ForeignAssetPackage | null> = {
  'foreign-email': () => null,
  'foreign-epub': () => null,
  'foreign-ofd': () => null,
  'foreign-chm': () => 'assets-chm',
  'foreign-word': () => 'assets-standard',
  'foreign-presentation': (ext) => (ext === 'ppt' || ext === 'pot' ? 'assets-ppt' : 'assets-standard'),
  'foreign-spreadsheet': () => 'assets-standard',
  'foreign-iwork': () => 'assets-iwork',
  'foreign-hangul': () => 'assets-hangul',
  'foreign-wordperfect': () => 'assets-wordperfect',
  'foreign-data': () => 'assets-data',
  'foreign-design': () => 'assets-design',
  'foreign-image': () => null,
  'foreign-geo': () => null,
  'foreign-typst': () => 'assets-typst',
  'foreign-dicom': () => null,
  'foreign-signature': () => null,
  'foreign-eda': () => null,
  'foreign-drawing': () => 'assets-drawing',
  'foreign-midi': () => null
};

function foreignGroupAssetPackage(groupId: string, ext: string): ForeignAssetPackage | null {
  return (FOREIGN_GROUP_ASSET_PACKAGE[groupId] ?? (() => null))(ext);
}

/** 由扩展名反查所需 foreign 资产包（null = 无外置资产包；供宿主/上层按需预取） */
export function foreignAssetPackageForExtension(ext: string): ForeignAssetPackage | null {
  const needle = ext.trim().toLowerCase().replace(/^\./, '');
  if (needle === '') return null;
  for (const group of FOREIGN_GROUPS) {
    if (group.extensions.includes(needle)) return foreignGroupAssetPackage(group.id, needle);
  }
  return null;
}

interface ForeignGroupSpec {
  id: string;
  extensions: readonly string[];
  /** 能渲染但不默认拥有的扩展名（Renderer.altExtensions） */
  altExtensions?: readonly string[];
  load: () => Promise<ForeignPlugin>;
}

/** 20 组渲染器 label 目录键映射（与 web FOREIGN_LABEL_KEYS 同表） */
const FOREIGN_LABEL_KEYS = {
  'foreign-email': 'viewer.renderer.foreign-email',
  'foreign-epub': 'viewer.renderer.foreign-epub',
  'foreign-ofd': 'viewer.renderer.foreign-ofd',
  'foreign-chm': 'viewer.renderer.foreign-chm',
  'foreign-word': 'viewer.renderer.foreign-word',
  'foreign-presentation': 'viewer.renderer.foreign-presentation',
  'foreign-spreadsheet': 'viewer.renderer.foreign-spreadsheet',
  'foreign-iwork': 'viewer.renderer.foreign-iwork',
  'foreign-hangul': 'viewer.renderer.foreign-hangul',
  'foreign-wordperfect': 'viewer.renderer.foreign-wordperfect',
  'foreign-data': 'viewer.renderer.foreign-data',
  'foreign-design': 'viewer.renderer.foreign-design',
  'foreign-image': 'viewer.renderer.foreign-image',
  'foreign-geo': 'viewer.renderer.foreign-geo',
  'foreign-typst': 'viewer.renderer.foreign-typst',
  'foreign-dicom': 'viewer.renderer.foreign-dicom',
  'foreign-signature': 'viewer.renderer.foreign-signature',
  'foreign-eda': 'viewer.renderer.foreign-eda',
  'foreign-drawing': 'viewer.renderer.foreign-drawing',
  'foreign-midi': 'viewer.renderer.foreign-midi'
} as const satisfies Record<(typeof FOREIGN_GROUPS)[number]['id'], MessageKey>;

/** data-asset handler 接上游 design 增强缝（与 web wireDesignOrDataSeam 逐字同语义）。 */
export function wireDesignOrDataSeam(
  design: typeof import('@file-viewer/renderer-design'),
  data: typeof import('@file-viewer/renderer-data')
): ForeignPlugin {
  const plugin = design.designRenderer;
  const dataId = data.dataRendererDefinition.id;
  return {
    ...plugin,
    handlers: (plugin.handlers ?? []).map((h) =>
      h.rendererId === dataId ? { ...h, handler: design.renderFileViewerDesignOrData } : h
    )
  };
}

/** 20 组绑定（与 web FOREIGN_GROUPS 逐字一致；122 扩展名）。 */
const FOREIGN_GROUPS: readonly ForeignGroupSpec[] = [
  {
    id: 'foreign-email',
    extensions: ['eml', 'msg', 'mbox'],
    load: () => import('@file-viewer/renderer-email').then((m) => m.emailRenderer)
  },
  {
    id: 'foreign-epub',
    extensions: ['epub', 'fb2', 'umd'],
    load: () => import('@file-viewer/renderer-epub').then((m) => m.ebookRenderer)
  },
  {
    id: 'foreign-ofd',
    extensions: ['ofd'],
    load: () => import('@file-viewer/renderer-ofd').then((m) => m.ofdRenderer)
  },
  {
    id: 'foreign-chm',
    extensions: ['chm'],
    load: () => import('@file-viewer/renderer-chm').then((m) => m.chmRenderer)
  },
  {
    // capability-rtf 副作用同载
    id: 'foreign-word',
    extensions: ['docx', 'doc', 'docm', 'dotx', 'dotm', 'odt', 'odp', 'rtf'],
    load: () =>
      Promise.all([import('@file-viewer/renderer-word'), import('@file-viewer/capability-rtf')]).then(([m]) => m.wordRenderer)
  },
  {
    id: 'foreign-presentation',
    extensions: ['pptx', 'ppt', 'pot', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm'],
    load: () => import('@file-viewer/renderer-presentation').then((m) => m.presentationRenderer)
  },
  {
    id: 'foreign-spreadsheet',
    extensions: [
      'xlsx', 'xlsm', 'xls', 'xltx', 'xlsb', 'xlt', 'xla', 'xlam', 'xltm', 'ods', 'fods',
      'dbf', 'tsv', 'csv'
    ],
    load: () => import('@file-viewer/renderer-spreadsheet').then((m) => m.spreadsheetRenderer)
  },
  {
    id: 'foreign-iwork',
    extensions: ['pages', 'numbers', 'key'],
    load: () => import('@file-viewer/renderer-iwork').then((m) => m.iworkRenderer)
  },
  {
    id: 'foreign-hangul',
    extensions: ['hwp', 'hwpx'],
    load: () => import('@file-viewer/renderer-hangul').then((m) => m.hangulRenderer)
  },
  {
    id: 'foreign-wordperfect',
    extensions: ['wpd', 'wp', 'wp5', 'wp6'],
    load: () => import('@file-viewer/renderer-wordperfect').then((m) => m.wordPerfectRenderer)
  },
  {
    id: 'foreign-data',
    extensions: ['sqlite', 'parquet', 'avro', 'webarchive', 'ttf', 'otf', 'woff', 'woff2', 'wasm'],
    load: () => import('@file-viewer/renderer-data').then((m) => m.dataRenderer)
  },
  {
    id: 'foreign-design',
    extensions: [
      'psb', 'pdd', 'psdt', 'psd', 'ait', 'ai', 'idml', 'icml', 'idms', 'inx', 'fla', 'xfl',
      'xd', 'indd', 'indt', 'ps', 'eps', 'ase', 'aco', 'abr', 'csh', 'pat', 'grd', 'asl'
    ],
    load: () =>
      Promise.all([import('@file-viewer/renderer-design'), import('@file-viewer/renderer-data')]).then(
        ([design, data]) => wireDesignOrDataSeam(design, data)
      )
  },
  {
    id: 'foreign-image',
    extensions: ['tiff', 'tif', 'heic', 'heif'],
    load: () => import('@file-viewer/renderer-image').then((m) => m.imageRenderer)
  },
  {
    id: 'foreign-geo',
    extensions: ['geojson', 'kml', 'gpx', 'shp'],
    load: () => import('@file-viewer/renderer-geo').then((m) => m.geoRenderer)
  },
  {
    id: 'foreign-typst',
    extensions: ['typ', 'typst'],
    load: () => import('@file-viewer/renderer-typst').then((m) => m.typstRenderer)
  },
  {
    id: 'foreign-dicom',
    extensions: ['dcm', 'dicom'],
    load: () => import('@file-viewer/renderer-dicom').then((m) => m.dicomRenderer)
  },
  {
    id: 'foreign-signature',
    extensions: [
      'p7m', 'p7s', 'p7c', 'p7b', 'pkcs7', 'cms', 'cmsc', 'tsd', 'tst', 'tsq', 'tsr',
      'asics', 'scs', 'asice', 'sce', 'ers', 'asc', 'sig', 'pgp', 'gpg', 'jws'
    ],
    load: () => import('@file-viewer/renderer-signature').then((m) => m.signatureRenderer)
  },
  {
    id: 'foreign-eda',
    extensions: ['olb', 'dra', 'gds', 'oas', 'oasis'],
    load: () => import('@file-viewer/renderer-eda').then((m) => m.edaRenderer)
  },
  {
    id: 'foreign-drawing',
    extensions: ['drawio', 'dio'],
    load: () =>
      Promise.all([import('@file-viewer/renderer-drawing'), import('@file-viewer/capability-drawio-official')]).then(
        ([m]) => m.drawingRenderer
      )
  },
  {
    id: 'foreign-midi',
    extensions: ['midi', 'mid'],
    load: () =>
      Promise.all([import('@file-viewer/renderer-media'), import('@file-viewer/capability-midi')]).then(
        ([m]) => m.mediaRenderer
      )
  }
];

/** 裸单文件 .shp 判定（FOM-SHP-01，与 web 同语义） */
export function isSingleFileShpSource(source: Pick<FileSource, 'name' | 'storeId'>): boolean {
  return extOf(source.name) === 'shp' && source.storeId.startsWith('single:');
}

/** 为 foreign-geo 组渲染器套上裸单文件 .shp 拦截（装配点见 createForeignFileRenderers）。 */
export function withSingleFileShpGuard(
  renderer: Renderer,
  text: ForeignTextFn = defaultTranslate
): Renderer {
  const inner = renderer.render.bind(renderer);
  return {
    ...renderer,
    get label() {
      return renderer.label;
    },
    async render(buffer, target, source, det, ctx, opts) {
      if (isSingleFileShpSource(source)) throw new Error(text('viewer.foreign.shpGuard'));
      return inner(buffer, target, source, det, ctx, opts);
    }
  };
}

/** `createForeignFileRenderers` 入参（VSCode 注入面） */
export interface VscodeForeignFileRendererOptions {
  /** 嵌套附件分派（assemble 注入；必需） */
  nestedDispatch: NestedDispatch;
  /** offline 合并树基座（AssetUris.foreignAssetsBase）；null/缺省 → 无本地基座 */
  assetBase?: string | null;
  /** online 逐包缓存基座映射（AssetUris.foreignAssetBases） */
  assetBases?: Record<string, string>;
  /** 在线缺失包按需 ensure（host ensure-foreign-assets）；失败落错误卡 */
  ensureAssets?: ForeignEnsureAssetsFn;
  /** 某包 ensure 成功后的通知（main 侧回填 assets.foreignAssetBases） */
  onAssetsReady?: (pkg: ForeignAssetPackage, base: string) => void;
  /** 嵌套附件另存通道（超深度/无渲染器/桥接兜底；VSCode = host save-attachment） */
  saveAttachment?: ForeignSaveAttachment;
  /** 文案取值（缺省扩展 i18n core translate；可注入） */
  text?: ForeignTextFn;
  /** 当前 WebviewSettings（装配期注入面；VSCode 暂无 foreign 专属档位，保留扩展槽） */
  settings?: WebviewSettings;
}

/**
 * 构造 20 组桥接渲染器（VSCode 版；安装点：diagramFile 之后、code 之前）。
 *
 * @param opts 注入面（nestedDispatch / assetBase / saveAttachment / text）
 */
export function createForeignFileRenderers(opts: VscodeForeignFileRendererOptions): Renderer[] {
  const text: ForeignTextFn = opts.text ?? defaultTranslate;
  const state: ForeignAssemblyState = {
    coreModule: null,
    appliedAssetBase: null,
    assemblyBase: resolveForeignAssetBase(opts.assetBase),
    packageBases: { ...(opts.assetBases ?? {}) },
    ensureAssets: opts.ensureAssets,
    onAssetsReady: opts.onAssetsReady,
    nestedForeignTargets: new WeakSet<HTMLElement>(),
    mountQueueTail: Promise.resolve()
  };
  const downloadAttachment = async (data: Uint8Array, name: string): Promise<void> => {
    if (!opts.saveAttachment) return;
    await opts.saveAttachment(name, data);
  };
  return FOREIGN_GROUPS.map((g) => {
    const bridged = wrapFileViewerRenderer({
      id: g.id,
      label: '',
      extensions: g.extensions,
      mount: pluginMount(g.load, g.id, state, text),
      nestedDispatch: opts.nestedDispatch,
      downloadAttachment
    });
    const withLabel: Renderer = {
      ...bridged,
      get label() {
        return text(FOREIGN_LABEL_KEYS[g.id as keyof typeof FOREIGN_LABEL_KEYS]);
      }
    };
    const renderer: Renderer = g.altExtensions
      ? {
          ...withLabel,
          get label() {
            return withLabel.label;
          },
          altExtensions: [...g.altExtensions]
        }
      : withLabel;
    return g.id === 'foreign-geo' ? withSingleFileShpGuard(renderer, text) : renderer;
  });
}

/** 嵌套分派的合成 FileSource store 形：buffer 直传路径不触 store 面。 */
export const NESTED_ATTACHMENT_STORE: TreeStore = {} as TreeStore;
