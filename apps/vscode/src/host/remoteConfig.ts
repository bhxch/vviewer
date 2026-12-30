// remoteConfig.ts — 在线按需资产通道的构建期配置解析（Task 12）。
//
// 纯 .ts 模块（可被 host 与单测直测）：
// - `VV_VSCODE_VARIANT`：online（默认）/ offline；offline 不发起远程资产请求
// - `VV_VSCODE_CDN_BASES`：grammar CDN 多基（`|` / 逗号 / 空白分隔）
// - `VV_VSCODE_VERSION`：解析后的 grammar CDN 版本（缓存版本键由构建期注入——
//   不得假定等于 tag 版本；未注入回落 'dev'）
// - foreign 资产基座表：10 个 `@file-viewer/assets-*@3.4.2` 包（host 据此推导 npm
//   registry tarball URL 并缓存解包）
import { normalizeVscodeVariant, type VscodeVariant } from '../buildVariant';

/** @file-viewer/assets-* 包版本（与 apps/web FOREIGN_ASSETS_CDN_DEFAULT 同版本钉死） */
export const FOREIGN_ASSETS_VERSION = '3.4.2';

/** 10 个 foreign 资产包名（与 apps/web FOREIGN_ASSET_PACKAGES 同表） */
export const FOREIGN_BASE_PACKAGES = [
  'assets-standard',
  'assets-chm',
  'assets-hangul',
  'assets-iwork',
  'assets-ppt',
  'assets-wordperfect',
  'assets-data',
  'assets-design',
  'assets-typst',
  'assets-drawing'
] as const;

/** 默认 foreign 资产 CDN 基座表（仅 host 用于推导 tarball 下载地址，不经 webview） */
export function defaultForeignBaseUrls(
  version: string = FOREIGN_ASSETS_VERSION
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pkg of FOREIGN_BASE_PACKAGES) {
    out[pkg] = `https://cdn.jsdelivr.net/npm/@file-viewer/${pkg}@${version}/viewer/`;
  }
  return out;
}

/**
 * grammar CDN 多基解析：支持 `|`、逗号与空白（换行/空格）分隔；trim、去空、去重、
 * 规范尾斜杠（base 契约：目录前缀以 / 结尾）。
 */
export function parseCdnBases(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const out: string[] = [];
  for (const part of raw.split(/[|,\s]+/)) {
    const trimmed = part.trim();
    if (trimmed === '') continue;
    const normalized = trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
    if (!out.includes(normalized)) out.push(normalized);
  }
  return out;
}

/** 远程资产配置（host 侧构造 provider 与路由裁决用） */
export interface RemoteAssetConfig {
  variant: VscodeVariant;
  cdnBases: string[];
  versionKey: string;
  foreignBaseUrls: Record<string, string>;
  queryDirAliases?: Record<string, string[]>;
}

function defaultProcessEnv(): Record<string, string | undefined> {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env ?? {};
}

/**
 * 规范化 queryDirAliases：key 小写，大小写异形 key 合并，值仅保留非空字符串、去重并
 * 排序（key 亦排序），空数组丢弃；畸形输入（null/非对象/数组）安全返回 {}。
 * 内部用 Map 聚合 + Object.fromEntries 落盘：`__proto__`/`constructor`/`toString`
 * 等不可信键不会触发原型查找或原型赋值。
 */
function normalizeQueryDirAliases(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const grouped = new Map<string, Set<string>>();
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const lower = key.toLowerCase();
    if (lower === '' || !Array.isArray(value)) continue;
    let bucket = grouped.get(lower);
    if (!bucket) {
      bucket = new Set();
      grouped.set(lower, bucket);
    }
    for (const item of value) {
      if (typeof item === 'string' && item !== '') bucket.add(item);
    }
  }
  return Object.fromEntries(
    [...grouped.keys()]
      .sort()
      .map((key) => [key, [...grouped.get(key)!].sort()] as const)
  );
}

/** 解析远程资产配置（env 显式传入；缺省读进程环境）。 */
export function resolveRemoteAssetConfig(
  env: Record<string, string | undefined> = defaultProcessEnv(),
  queryDirAliases: unknown = {}
): RemoteAssetConfig {
  const variant = normalizeVscodeVariant(env['VV_VSCODE_VARIANT']);
  const rawVersion = env['VV_VSCODE_VERSION'];
  const versionKey = typeof rawVersion === 'string' && rawVersion.trim() !== '' ? rawVersion.trim() : 'dev';
  const aliases = normalizeQueryDirAliases(queryDirAliases);
  if (variant === 'offline') {
    return { variant, cdnBases: [], versionKey, foreignBaseUrls: {}, queryDirAliases: aliases };
  }
  return {
    variant,
    cdnBases: parseCdnBases(env['VV_VSCODE_CDN_BASES']),
    versionKey,
    foreignBaseUrls: defaultForeignBaseUrls(),
    queryDirAliases: aliases
  };
}
