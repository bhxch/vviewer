// gplRenderers.ts — GPL 可选 CAD / 3D 渲染器运行期加载器与桥接工厂
// （spec 2026-12-29-gpl-optional-cad-3d-renderers-design.md §4.2 / §5.3）。
//
// 可选包是独立自托管目录（manifest.json + dist/ + assets/），启用后由设置中心填入
// base URL，装配期读一次快照（viewer.ts），首次命中 CAD/3D 扩展名才懒加载：
//   1. host core 全局槽先写（Symbol.for 键，可选包内生成的 host-core shim 静态读槽）
//   2. manifest.json 拉取 + 整包成对校验（键集恰 {cad, model}，字段与宿主绑定表逐字，
//      coreVersion 精确匹配宿主构建版本，entry/assetsBase 仅包内相对路径）
//   3. 动态 import(entry)（loader 可注入供单测；失败重试同页追加 ?retry=<n>）
//   4. 导出校验（schemaVersion=1 / rendererId / 插件形状）并返回 ForeignPlugin
// 错误文案全部取自 i18n 目录 errors.gplRenderers.*，由 dispatcher 既有错误卡承接。
//
// 主 chunk 零 file-viewer 代码：@file-viewer/core 及其 assets 只在加载期动态 import
// （类型导入编译期擦除），未配置时零请求、零行为变化。
import type { Renderer } from '@bhxch/vviewer-core';
import { wrapFileViewerRenderer, type NestedDispatch } from '@bhxch/vviewer-render-foreign';
import { resolveForeignBase } from './cdnProfiles';
import { createForeignGroupMount, type ForeignPlugin } from './foreignMountCore';
import {
  GPL_RENDERER_SPECS,
  type GplRendererKind
} from './gplRenderersConfig';
import { loadSettings } from './stores/settings';
import { translate as t } from './i18n/core';

/** 宿主 @file-viewer/core 命名空间全局槽（可选包 host-core.js shim 静态读此槽）。 */
export const HOST_CORE_SYMBOL = Symbol.for('vviewer.file-viewer-host-core.v1');

/** 宿主 @file-viewer/core/assets 命名空间全局槽（可选包 host-core-assets.js shim）。 */
export const HOST_CORE_ASSETS_SYMBOL = Symbol.for('vviewer.file-viewer-host-core-assets.v1');

/** 可选包 manifest.json 渲染器条目（宿主校验契约，schemaVersion 1）。 */
export interface GplManifestRenderer {
  id: string;
  entry: string;
  export: string;
  extensions: string[];
}

/** 可选包 manifest.json 整包契约（键集恰 {cad, model}，成对发布与校验）。 */
export interface GplManifest {
  schemaVersion: 1;
  coreVersion: string;
  assetsBase: string;
  renderers: { cad: GplManifestRenderer; model: GplManifestRenderer };
}

/** 入口动态 import 注入面（单测替身；生产走浏览器原生 import()）。 */
export type GplModuleImporter = (url: string) => Promise<unknown>;

export interface GplLoaderHooks {
  importModule?: GplModuleImporter;
  fetchManifest?: (url: string) => Promise<unknown>;
  resolveHostCore?: () => Promise<{ core: unknown; assets: unknown }>;
}

// ---- 模块级状态（缓存/测试钩子）----

let loaderHooks: GplLoaderHooks = {};
const manifestCache = new Map<string, { manifest: GplManifest; base: string }>();
const pluginCache = new Map<string, ForeignPlugin>();
const entryAttempts = new Map<string, number>();

/** 装配级 foreign 基座快照（与 foreignRenderers.ts 同语义：首次挂载读当下 settings 并冻结）。 */
let gplAssemblyBase: string | null = null;

function assemblyGplBase(): string {
  gplAssemblyBase ??= resolveForeignBase(loadSettings());
  return gplAssemblyBase;
}

/**
 * 测试钩子：注入 loader 替身并重置全部模块级缓存（beforeEach/afterEach 用）。
 * 传 null 清空钩子、缓存与全局槽（防用例间泄漏）。
 */
export function __setGplLoaderHooksForTest(hooks: GplLoaderHooks | null): void {
  loaderHooks = hooks ?? {};
  manifestCache.clear();
  pluginCache.clear();
  entryAttempts.clear();
  if (hooks === null) {
    const slots = globalThis as unknown as Record<symbol, unknown>;
    delete slots[HOST_CORE_SYMBOL];
    delete slots[HOST_CORE_ASSETS_SYMBOL];
  }
}

// ---- 宿主版本 / 默认钩子实现 ----

/** 宿主 @file-viewer/core 精确版本（vite define 注入；vitest 经 vi.stubEnv 覆盖）。 */
function hostCoreVersion(): string {
  // 直接成员访问 import.meta.env 让 vitest 的 MetaEnvReplacerPlugin 改写到 worker
  // metaEnv（vi.stubEnv 写入对象）；vite define 同样替换此成员（vite.config.ts）。
  const env = import.meta.env as { VV_FILE_VIEWER_CORE_VERSION?: string } | undefined;
  return env?.VV_FILE_VIEWER_CORE_VERSION ?? '';
}

async function defaultResolveHostCore(): Promise<{ core: unknown; assets: unknown }> {
  const [core, assets] = await Promise.all([
    import('@file-viewer/core'),
    import('@file-viewer/core/assets')
  ]);
  return { core, assets };
}

async function defaultFetchManifest(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const contentType = res.headers.get('content-type') ?? '';
  // 非 JSON content-type 视为缺失（防 SPA fallback 返回 index.html 被误当清单）
  if (!/\bapplication\/json\b/i.test(contentType)) throw new Error('manifest is not JSON');
  return res.json();
}

async function defaultImportModule(url: string): Promise<unknown> {
  return import(/* @vite-ignore */ url);
}

function writeHostSlots(core: unknown, assets: unknown): void {
  const slots = globalThis as unknown as Record<symbol, unknown>;
  slots[HOST_CORE_SYMBOL] = core;
  slots[HOST_CORE_ASSETS_SYMBOL] = assets;
}

function reasonText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidManifest(reason: string): never {
  throw new Error(t('errors.gplRenderers.invalidManifest', { reason }));
}

/**
 * 包内相对路径校验：无 scheme、无前导 `/`、无 `\`/`?`/`#`、无空段/`.`/`..` 段
 * （含百分号解码后的穿越段）。allowTrailingSlash 仅目录型 assetsBase 使用。
 */
function isPackageRelativePath(value: unknown, allowTrailingSlash: boolean): value is string {
  if (typeof value !== 'string' || value === '') return false;
  if (value.trim() !== value) return false;
  if (value.startsWith('/') || value.startsWith('\\')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return false;
  if (/[\\?#]/.test(value)) return false;
  const parts = value.split('/');
  if (allowTrailingSlash && parts[parts.length - 1] === '') parts.pop();
  if (parts.length === 0) return false;
  for (const part of parts) {
    if (part === '' || part === '.' || part === '..') return false;
    let decoded: string;
    try {
      decoded = decodeURIComponent(part);
    } catch {
      return false;
    }
    if (decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
      return false;
    }
  }
  return true;
}

/** base URL 绝对化（同源路径 `/.../` 以当前 location 解析；node 测试环境回落占位源）。 */
function absoluteBase(baseUrl: string): string {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(baseUrl)) return baseUrl;
  const href =
    (globalThis as { location?: { href?: string } }).location?.href ?? 'http://localhost/';
  return new URL(baseUrl, href).href;
}

/** 包内相对路径按 base 解析，并断言结果仍在 base 之下（防编码穿越）。 */
function resolvePackageUrl(relative: string, baseUrl: string): string {
  const base = absoluteBase(baseUrl);
  const resolved = new URL(relative, base);
  if (!resolved.href.startsWith(base)) {
    invalidManifest(`path escapes package base: ${relative}`);
  }
  return resolved.href;
}

/**
 * 整份 manifest 校验（fail-closed）：schemaVersion === 1、coreVersion === 宿主精确
 * 版本、renderers 键集恰 {cad, model}、两项 id/export/extensions 与宿主绑定表逐字、
 * entry/assetsBase 为包内相对路径。任一不符即整包拒绝（不回落「部分启用」）。
 */
export function validateGplManifest(raw: unknown, expectedCoreVersion: string): GplManifest {
  if (!isPlainObject(raw)) invalidManifest('manifest must be an object');
  if (raw.schemaVersion !== 1) {
    invalidManifest(`unsupported schemaVersion: ${String(raw.schemaVersion)}`);
  }
  if (typeof raw.coreVersion !== 'string' || raw.coreVersion !== expectedCoreVersion) {
    throw new Error(
      t('errors.gplRenderers.coreMismatch', {
        expected: expectedCoreVersion,
        actual: String(raw.coreVersion)
      })
    );
  }
  const renderersRaw = raw.renderers;
  if (!isPlainObject(renderersRaw)) invalidManifest('renderers must be an object');
  const keys = Object.keys(renderersRaw).sort();
  if (keys.length !== 2 || keys[0] !== 'cad' || keys[1] !== 'model') {
    invalidManifest(`renderers keys must be exactly cad and model (got ${keys.join(',') || 'none'})`);
  }
  const renderers = {} as Record<GplRendererKind, GplManifestRenderer>;
  for (const spec of GPL_RENDERER_SPECS) {
    const entry = renderersRaw[spec.kind];
    if (!isPlainObject(entry)) invalidManifest(`renderers.${spec.kind} must be an object`);
    if (entry.id !== spec.id) invalidManifest(`renderers.${spec.kind}.id must be ${spec.id}`);
    if (entry.export !== spec.exportName) {
      invalidManifest(`renderers.${spec.kind}.export must be ${spec.exportName}`);
    }
    if (
      !Array.isArray(entry.extensions) ||
      entry.extensions.length !== spec.extensions.length ||
      entry.extensions.some((ext, i) => ext !== spec.extensions[i])
    ) {
      invalidManifest(`renderers.${spec.kind}.extensions must match the host binding table`);
    }
    if (!isPackageRelativePath(entry.entry, false)) {
      invalidManifest(`renderers.${spec.kind}.entry must be a package-relative path`);
    }
    renderers[spec.kind] = {
      id: spec.id,
      entry: entry.entry,
      export: spec.exportName,
      extensions: [...spec.extensions]
    };
  }
  const assetsBase: unknown = raw.assetsBase === undefined ? 'assets/viewer/' : raw.assetsBase;
  if (!isPackageRelativePath(assetsBase, true)) {
    invalidManifest('assetsBase must be a package-relative directory path');
  }
  return {
    schemaVersion: 1,
    coreVersion: raw.coreVersion,
    assetsBase,
    renderers: { cad: renderers.cad, model: renderers.model }
  };
}

/** 拉取并校验 manifest（成功按 base 缓存；失败不缓存，可重拉）。 */
async function loadManifest(baseUrl: string): Promise<GplManifest> {
  const cached = manifestCache.get(baseUrl);
  if (cached) return cached.manifest;
  const url = resolvePackageUrl('manifest.json', baseUrl);
  let raw: unknown;
  try {
    raw = await (loaderHooks.fetchManifest ?? defaultFetchManifest)(url);
  } catch (err) {
    throw new Error(t('errors.gplRenderers.manifestFailed', { base: baseUrl }), { cause: err });
  }
  const manifest = validateGplManifest(raw, hostCoreVersion());
  manifestCache.set(baseUrl, { manifest, base: baseUrl });
  return manifest;
}

/**
 * 加载 GPL 可选渲染器插件：先写 host core 全局槽再 import 可选包 entry（shim 静态
 * 读槽，保证只有一份 @file-viewer/core 实例）。成功按 base + '|' + kind 缓存；失败
 * 不写成功缓存；entry import 失败重试（第 2+ 次）URL 追加 ?retry=<n>（n 从 1 递增）。
 * chunk 级失败受浏览器 module map 缓存约束，错误文案提示刷新页面。
 */
export async function loadGplPlugin(kind: GplRendererKind, baseUrl: string): Promise<ForeignPlugin> {
  const cacheKey = `${baseUrl}|${kind}`;
  const cached = pluginCache.get(cacheKey);
  if (cached) return cached;

  let host: { core: unknown; assets: unknown };
  try {
    host = await (loaderHooks.resolveHostCore ?? defaultResolveHostCore)();
  } catch (err) {
    throw new Error(t('errors.gplRenderers.loadFailed', { reason: reasonText(err) }), { cause: err });
  }
  // 全局槽必须在可选包 entry 求值之前写入（host-core shim 静态读槽）
  writeHostSlots(host.core, host.assets);

  const manifest = await loadManifest(baseUrl);
  const spec = GPL_RENDERER_SPECS.find((s) => s.kind === kind);
  if (!spec) throw new Error(t('errors.gplRenderers.loadFailed', { reason: `unknown kind ${kind}` }));
  const renderer = manifest.renderers[kind];
  const entryUrl = resolvePackageUrl(renderer.entry, baseUrl);

  const attempt = entryAttempts.get(cacheKey) ?? 0;
  const importUrl = attempt === 0 ? entryUrl : `${entryUrl}?retry=${attempt}`;
  let mod: unknown;
  try {
    mod = await (loaderHooks.importModule ?? defaultImportModule)(importUrl);
  } catch (err) {
    entryAttempts.set(cacheKey, attempt + 1);
    throw new Error(t('errors.gplRenderers.loadFailed', { reason: reasonText(err) }), { cause: err });
  }

  if (!isPlainObject(mod)) {
    throw new Error(t('errors.gplRenderers.loadFailed', { reason: 'entry module did not export an object' }));
  }
  if (mod.schemaVersion !== 1) {
    throw new Error(
      t('errors.gplRenderers.loadFailed', {
        reason: `unsupported entry schemaVersion: ${String(mod.schemaVersion)}`
      })
    );
  }
  if (mod.rendererId !== renderer.id) {
    throw new Error(
      t('errors.gplRenderers.loadFailed', {
        reason: `rendererId mismatch: expected ${renderer.id}, got ${String(mod.rendererId)}`
      })
    );
  }
  const plugin = mod[renderer.export];
  if (
    !isPlainObject(plugin) ||
    !Array.isArray(plugin.definitions) ||
    !Array.isArray(plugin.handlers)
  ) {
    throw new Error(
      t('errors.gplRenderers.loadFailed', {
        reason: `missing or invalid ${renderer.export} export`
      })
    );
  }
  const result = plugin as unknown as ForeignPlugin;
  pluginCache.set(cacheKey, result);
  return result;
}

/**
 * 构造 GPL 可选渲染器（cad + model，成对）：与 20 组 foreign 渲染器共用
 * createForeignGroupMount（基础队列/基座切换/zoom/dispose）；prepareHost 在 core
 * import 后、load 前把 core 与 core/assets 写入全局槽；assetBaseFor 读取 load 阶段
 * 写入缓存的 manifest.assetsBase（mountBody 中 await loadDispatcher() 先于
 * assetBaseFor 调用，故缓存必已就绪）。
 */
export function createGplForeignRenderers(opts: {
  baseUrl: string;
  nestedDispatch: NestedDispatch;
}): Renderer[] {
  return GPL_RENDERER_SPECS.map((spec) => {
    const bridged = wrapFileViewerRenderer({
      id: spec.id,
      // label 数据位清空：文案走 getter 派生（同 foreignRenderers.ts 形态）
      label: '',
      extensions: spec.extensions,
      nestedDispatch: opts.nestedDispatch,
      mount: createForeignGroupMount({
        id: spec.id,
        load: () => loadGplPlugin(spec.kind, opts.baseUrl),
        assetBaseFor: () => {
          const assetsBase =
            manifestCache.get(opts.baseUrl)?.manifest.assetsBase ?? 'assets/viewer/';
          return resolvePackageUrl(assetsBase, opts.baseUrl);
        },
        assemblyBase: assemblyGplBase,
        prepareHost: async (core) => {
          const assets = await import('@file-viewer/core/assets');
          writeHostSlots(core, assets);
        }
      })
    });
    return {
      ...bridged,
      get label() {
        return t(spec.labelKey);
      }
    };
  });
}

/**
 * 启用 GPL 可选渲染器时的 code 候选包装：altExtensions 追加 'gltf'（去重保序）。
 * .gltf 是 33 个 GPL 扩展名与 GENERATED_EXTENSIONS 的唯一交集，启用后归
 * foreign-model 所有，code 保留为「打开方式」候选。返回新对象，原对象不变；
 * label 保持 getter 动态求值（spread 会把 getter 固化为静态值）。
 */
export function withGltfCodeCandidate(codeRenderer: Renderer): Renderer {
  const existing = codeRenderer.altExtensions ?? [];
  const altExtensions = existing.includes('gltf') ? [...existing] : [...existing, 'gltf'];
  return {
    ...codeRenderer,
    get label() {
      return codeRenderer.label;
    },
    altExtensions
  };
}
