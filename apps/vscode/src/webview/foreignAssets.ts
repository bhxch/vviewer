// foreignAssets.ts — VSCode webview foreign 渲染资产基座解析（Task 10；web 侧
// apps/web/src/lib/foreignAssets.ts 的纯函数移植，零 $app/零 store 依赖）。
//
// 与 web 链的差异：VSCode 的资产来源由宿主决定（offline 内置合并树经 asWebviewUri，
// online 缓存/Task 12 远端通道），webview 只接收 AssetUris.foreignAssetsBase：
// - 非空 → 作为 base override（尾斜杠归一）；
// - null/空 → 未就绪/不可用，回落 web 同款缺省 CDN 基座（null-safe fallback；
//   Task 12 远端就绪后经 AssetUris 更新为本地 asWebviewUri 或 per-package base）。
//
// per-package 派生语义与 web 逐字一致：base 含 `/@file-viewer/assets-standard@` 段时
// 按包名替换（同版本钉死）；无该段时原样返回（offline 合并树/本地目录树同 base）。
/** 缺省 CDN 层（与 web FOREIGN_ASSETS_CDN_DEFAULT 同值同版本钉死） */
export const FOREIGN_ASSETS_CDN_DEFAULT =
  'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/viewer/';

/** foreign 资产包清单（10 包，与 web 同表） */
export const FOREIGN_ASSET_PACKAGES = [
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

export type ForeignAssetPackage = (typeof FOREIGN_ASSET_PACKAGES)[number];

/** 目录型 base 归一：trim + 尾斜杠收口；空白串归空（层缺失语义）。 */
export function normalizeForeignAssetBase(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  const v = String(value).trim();
  if (v === '') return '';
  return v.endsWith('/') ? v : `${v}/`;
}

/**
 * 解析 foreign 资产基座（base override 优先，缺省回落 CDN）。
 *
 * @param assetBase AssetUris.foreignAssetsBase（null = 宿主尚未提供本地/缓存基座）
 */
export function resolveForeignAssetBase(assetBase?: string | null): string {
  const override = normalizeForeignAssetBase(assetBase);
  return override !== '' ? override : FOREIGN_ASSETS_CDN_DEFAULT;
}

/**
 * per-package 基座派生（与 web resolveForeignAssetPackageBase 逐字同语义）：
 * base 含 `/@file-viewer/assets-standard@` 段时按包名替换；无该段（offline 合并树）
 * 原样返回。base 缺省走 resolveForeignAssetBase()。
 */
export function resolveForeignAssetPackageBase(pkg: ForeignAssetPackage, base?: string): string {
  const resolved = base ?? resolveForeignAssetBase();
  if (pkg === 'assets-standard') return resolved;
  return resolved.replace('/@file-viewer/assets-standard@', `/@file-viewer/${pkg}@`);
}
