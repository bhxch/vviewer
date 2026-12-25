// foreignAssets.ts — VSCode webview foreign 渲染资产基座解析（Task 10；web 侧
// apps/web/src/lib/foreignAssets.ts 的纯函数移植，零 $app/零 store 依赖）。
//
// 与 web 链的差异：VSCode 的资产来源由宿主决定（offline 内置合并树经 asWebviewUri，
// online 经 host ensure-foreign-assets 按需下载缓存），webview 只接收：
// - AssetUris.foreignAssetsBase（offline 合并树基座；null = 无本地合并树）
// - AssetUris.foreignAssetBases（online 逐包缓存基座映射，Task 12 在线通道）
//
// **不得回落 jsdelivr CDN**（Task 10 review ruling）：null/空 = 未就绪/不可用，缺失
// 包由 foreignRenderers 触发 host ensure-foreign-assets；失败走错误卡，不静默外联。
//
// per-package 派生语义：base 含 `/@file-viewer/assets-standard@` 段时按包名替换（同版本
// 钉死）；无该段时原样返回（offline 合并树/本地目录树同 base）。在线缓存基座由
// foreignAssetBases 映射直接给出（各包独立目录，不经本替换）。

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
 * 解析 foreign 资产基座（base override 尾斜杠归一；null/空 → '' = 无基座，**不回落 CDN**）。
 *
 * @param assetBase AssetUris.foreignAssetsBase（null = 宿主尚未提供本地/缓存基座）
 */
export function resolveForeignAssetBase(assetBase?: string | null): string {
  return normalizeForeignAssetBase(assetBase);
}

/**
 * per-package 基座派生：base 含 `/@file-viewer/assets-standard@` 段时按包名替换；无该段
 * （offline 合并树）原样返回。base 缺省为 ''（不回落 CDN）。
 */
export function resolveForeignAssetPackageBase(pkg: ForeignAssetPackage, base?: string): string {
  const resolved = base ?? '';
  if (resolved === '') return '';
  if (pkg === 'assets-standard') return resolved;
  return resolved.replace('/@file-viewer/assets-standard@', `/@file-viewer/${pkg}@`);
}
