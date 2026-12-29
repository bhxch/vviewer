// tree.mjs — GPL 可选 CAD / 3D 渲染器包（@bhxch/vviewer-gpl-renderers）的
// manifest / 许可 / 对应源码 / SOURCE-MANIFEST / package.json 组装。
//
// 设计见 docs/superpowers/specs/2026-12-29-gpl-optional-cad-3d-renderers-design.md §5.1/§5.2：
//   manifest.json                 宿主加载契约（由 apps/web/src/lib/gplRenderersSpecs.json 单源生成）
//   README.md                     获取、自托管布局、设置路径、许可/源码说明（含版本）
//   LICENSES/<component>/         上游 LICENSE/NOTICE/CORRESPONDING_SOURCE_NOTICE + copyleft 规范全文
//   LICENSES/README.md            许可索引
//   THIRD_PARTY_NOTICES.md        组件/版本/许可/用途/源码引用表 + 逐源码归档说明
//   SOURCE/archives/<id>.tar.gz   archive 形态源码归档（校验 sha256 后拷贝）
//   SOURCE/<extractDest>/         extract-subdir 形态已解好的目录树
//   SOURCE/build/gpl-renderers-builder/  构建器源、规范 specs 与测试
//   SOURCE/BUILDING.md            精确工具链/命令/输入（含 pins）
//   SOURCE-MANIFEST.json          运行态产物 dist/** + assets/** 的 sha256 ↔ 源码/许可（数组）
//   package.json                  包元数据 + 稳定 contentHash（排除 package.json）
//
// 非法输入/缺失许可或源码 fail-closed 抛 `tree: ...`。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** npm 发布 provenance 需要 repository.url 与仓库一致；缺失时返回 null。 */
function readRepository(pkgJsonPath) {
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch {
    return null;
  }
  const r = pkg.repository;
  if (typeof r === 'string') return r;
  if (r && typeof r.url === 'string') return r.url;
  return null;
}

export const PACKAGE_NAME = '@bhxch/vviewer-gpl-renderers';
export const PACKAGE_LICENSE = 'SEE LICENSE IN LICENSES/README.md';
export const PACKAGE_FILES = Object.freeze([
  'dist',
  'assets',
  'manifest.json',
  'LICENSES',
  'THIRD_PARTY_NOTICES.md',
  'SOURCE',
  'SOURCE-MANIFEST.json',
  'README.md',
]);

export const MANIFEST_ASSETS_BASE = 'assets/viewer/';

const COPYLEFT_LICENSE_RE = /^(AGPL|GPL|LGPL)/;

/** copyleft 许可 → canonicalLicensesDir 下的规范全文文件名。 */
const CANONICAL_COPYLEFT_LICENSE = Object.freeze({
  'AGPL-3.0-only': 'AGPL-3.0-only.txt',
  'GPL-3.0': 'GPL-3.0-only.txt',
  'LGPL-2.1': 'LGPL-2.1-only.txt',
});

/** 构建器自身（host-core shim / 共享 chunk 的兜底来源）元数据。 */
const BUILDER_SOURCE = Object.freeze({
  id: 'gpl-renderers-builder',
  component: 'vviewer-gpl-renderers-builder',
  license: 'Apache-2.0',
});

const PACKAGE_PURPOSES = Object.freeze({
  '@file-viewer/renderer-cad': 'CAD 渲染器插件入口（.dxf/.dwg/.dwf/.dwfx/.xps）',
  '@file-viewer/renderer-3d': '3D 模型渲染器插件入口',
  '@file-viewer/geometry-engine': '3D 几何引擎（OCCT 桥接）',
  '@flyfish-dev/cad-viewer': 'CAD 查看核心（DWG/DXF 渲染）',
  'dwf-viewer': 'DWF/DWFx 渲染',
  '@mlightcad/libredwg-web': 'DWG 解析（WASM）',
  'occt-import-js': 'STEP/IGES 等 3D 几何导入（WASM）',
  three: '3D 渲染引擎',
  'dxf-parser': 'DXF 解析',
  '@mlightcad/shx-parser': 'SHX 字体解析',
  loglevel: '日志库（dxf-parser 依赖）',
});

/** @param {string} message */
function failTree(message) {
  throw new Error(`tree: ${message}`);
}

/** @param {string|Buffer|Uint8Array} content */
function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

/** @param {string} dir */
function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** @param {string} file */
function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * 递归收集普通文件，返回按相对路径（POSIX、全局字典序）排序的列表。
 * @param {string} dir
 * @returns {Array<{ rel: string; abs: string }>}
 */
function walkFiles(dir) {
  const out = [];
  const walk = (current) => {
    const entries = fs
      .readdirSync(current, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) {
        out.push({
          rel: path.relative(dir, abs).split(path.sep).join('/'),
          abs,
        });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

/**
 * 生成宿主加载契约 manifest.json 对象。
 *
 * @param {Record<string, any>} specsJson
 * @param {string} coreVersion
 */
export function buildManifest(specsJson, coreVersion) {
  if (!specsJson || typeof specsJson !== 'object' || Array.isArray(specsJson)) {
    failTree('buildManifest 缺少 specsJson');
  }
  if (typeof coreVersion !== 'string' || coreVersion === '') {
    failTree('buildManifest 缺少 coreVersion');
  }
  /** @type {Record<string, { id: string; entry: string; export: string; extensions: string[] }>} */
  const renderers = {};
  for (const [kind, spec] of Object.entries(specsJson)) {
    if (!spec || typeof spec !== 'object') {
      failTree(`specs.${kind} 必须为对象`);
    }
    if (typeof spec.id !== 'string' || spec.id === '') {
      failTree(`specs.${kind}.id 缺失`);
    }
    if (typeof spec.entry !== 'string' || spec.entry === '') {
      failTree(`specs.${kind}.entry 缺失`);
    }
    if (typeof spec.export !== 'string' || spec.export === '') {
      failTree(`specs.${kind}.export 缺失`);
    }
    if (
      !Array.isArray(spec.extensions) ||
      spec.extensions.some((extension) => typeof extension !== 'string' || extension === '')
    ) {
      failTree(`specs.${kind}.extensions 必须为字符串数组`);
    }
    renderers[kind] = {
      id: spec.id,
      entry: spec.entry,
      export: spec.export,
      extensions: [...spec.extensions],
    };
  }
  return {
    schemaVersion: 1,
    coreVersion,
    assetsBase: MANIFEST_ASSETS_BASE,
    renderers,
  };
}

/** @param {string} name */
function purposeOf(name) {
  return PACKAGE_PURPOSES[name] ?? '运行时依赖';
}

/** @param {string} name */
function isLicenseFileName(name) {
  const upper = name.toUpperCase();
  return (
    upper === 'CORRESPONDING_SOURCE_NOTICE.TXT' ||
    upper.startsWith('LICENSE') ||
    upper.startsWith('LICENCE') ||
    upper.startsWith('NOTICE') ||
    upper.startsWith('COPYING')
  );
}

/**
 * @param {string} value
 * @param {string} label
 */
function assertSafeRelative(value, label) {
  if (
    typeof value !== 'string' ||
    value === '' ||
    value.startsWith('/') ||
    value.split('/').includes('..')
  ) {
    failTree(`${label} 非法路径: ${String(value)}`);
  }
  return value;
}

/**
 * @param {{ version: string; pins: any }} options
 */
function renderReadme({ version, pins }) {
  const coreVersion = pins.coreVersion;
  return `# vviewer GPL 可选 CAD / 3D 渲染器包（${version}）

本包是 vviewer 的**独立可选**渲染器包：包含 CAD（\`foreign-cad\`）与 3D 模型（\`foreign-model\`）
两个渲染器及其运行所需资产切片。主应用与主分发资产不包含本包任何内容，默认禁用；只有显式
配置本包目录 URL 后才会按需加载。

## 获取

- npm：\`${PACKAGE_NAME}@${version}\`
- Release 资产：\`vviewer-gpl-renderers-${version}.tar.zst\`（运行态）与
  \`vviewer-gpl-renderers-source-${version}.tar.zst\`（对应源码与构建输入）
- 解包后的目录即自托管目录（须经 HTTPS 或同源绝对路径提供，URL 以 \`/\` 结尾）。

## 自托管目录布局

\`\`\`text
package.json
README.md
manifest.json                 # 宿主加载契约（coreVersion ${coreVersion}）
dist/                         # ESM 渲染器 bundle 与 host-core shim
assets/viewer/                # wasm/js 资产切片（cad 0.8.5 与 model）
LICENSES/                     # 许可全文与索引（LICENSES/README.md）
THIRD_PARTY_NOTICES.md        # 第三方组件与源码引用表
SOURCE/                       # 对应源码归档、集成快照与构建器源（SOURCE/BUILDING.md）
SOURCE-MANIFEST.json          # 运行态产物 sha256 ↔ 源码/上游 URL/许可
\`\`\`

## 启用（设置中心）

1. 打开设置中心：\`网络资源 → GPL 可选渲染器\`。
2. 填入自托管目录的 base URL（例如 \`https://example.com/gpl-renderers/\`，必须以 \`/\` 结尾）；
   留空即禁用。
3. 保存后刷新页面生效（装配期读取一次，不做运行时热切换）。
4. 启用后 \`.dxf\`/\`.dwg\`/\`.dwf\`/\`.dwfx\`/\`.xps\` 使用 \`foreign-cad\`，3D 模型扩展名使用
   \`foreign-model\`；加载失败走既有错误卡，不影响其它文件。

## 许可与对应源码

- 本包内含 AGPL-3.0-only（\`@flyfish-dev/cad-viewer\`、\`dwf-viewer\`）、GPL-3.0
  （\`@mlightcad/libredwg-web\`）、LGPL-2.1（\`occt-import-js\`）等 copyleft 组件，以及
  Apache-2.0 / MIT 等宽松许可组件。
- 许可全文与上游 NOTICE 见 \`LICENSES/\`；组件、版本、许可、用途与源码引用表见
  \`THIRD_PARTY_NOTICES.md\`。
- 对应源码（\`SOURCE/archives/\` 压缩归档、file-viewer CAD 集成快照与构建器源）见
  \`SOURCE/\`，逐文件映射见 \`SOURCE-MANIFEST.json\`，构建说明见 \`SOURCE/BUILDING.md\`。
- 这是工程合规处理，不构成法律意见。
`;
}

/**
 * @param {{ version: string; components: Array<{ component: string; license: string; files: string[] }> }} options
 */
function renderLicensesReadme({ version, components }) {
  const rows = components.map(
    (entry) =>
      `| \`${entry.component}\` | ${entry.license || '—'} | ${entry.files
        .map((file) => `\`LICENSES/${entry.component}/${file}\``)
        .join(', ')} |`,
  );
  return `# 许可全文索引

本目录收录随 \`${PACKAGE_NAME}@${version}\` 分发的第三方组件许可全文与上游通知原文。
copyleft 组件的对应源码见 \`SOURCE/\` 与 \`SOURCE-MANIFEST.json\`；组件用途与源码引用见
\`THIRD_PARTY_NOTICES.md\`。

| 组件 | 许可 | 文件 |
| --- | --- | --- |
${rows.join('\n')}

资产包等未在 pins.packages 中声明许可的组件仅收录其上游 LICENSE 原文。
`;
}

/**
 * @param {{ version: string; pins: any }} options
 */
function renderThirdPartyNotices({ version, pins }) {
  const archiveEntries = Object.entries(pins.sourceArchives ?? {}).sort(
    ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
  );
  const packageRows = Object.keys(pins.packages ?? {})
    .sort()
    .map((name) => {
      const pin = pins.packages[name];
      const refs = archiveEntries
        .filter(([, entry]) => entry.component === name)
        .map(([id, entry]) => {
          const location = locationOfSourceArchive(id, entry);
          return `[${id}](${location})`;
        });
      return `| \`${name}\` | ${pin.version} | ${pin.license} | ${purposeOf(name)} | ${
        refs.length > 0 ? refs.join('<br>') : '—'
      } |`;
    });
  const archiveRows = archiveEntries.map(([id, entry]) => {
    const location = locationOfSourceArchive(id, entry);
    const detail =
      entry.store === 'extract-subdir'
        ? `${location}（extractPath: \`${entry.extractPath}\`）`
        : location;
    return `| \`${id}\` | \`${entry.component}\` | ${entry.url} | \`${entry.sha256}\` | \`${detail}\` |`;
  });
  return `# 第三方组件与许可通知

本文件随 \`${PACKAGE_NAME}@${version}\` 分发，列出包内第三方组件、版本、许可、用途与对应源码
引用。许可全文与上游 NOTICE 原文见 \`LICENSES/\`（资产切片内 \`assets/\` 另保留上游通知原文）；
对应源码见 \`SOURCE/\` 与 \`SOURCE-MANIFEST.json\`。

| 组件 | 版本 | 许可 | 用途 | 源码引用 |
| --- | --- | --- | --- | --- |
${packageRows.join('\n')}

## 对应源码归档

| 源码 id | 组件 | 上游归档 | SHA-256 | 包内位置 |
| --- | --- | --- | --- | --- |
${archiveRows.join('\n')}

\`store: archive\` 的归档以压缩文件保存于 \`SOURCE/archives/<id>.tar.gz\`；\`store: extract-subdir\`
的目录树按 \`extractPath\` 从上游整仓归档提取后保存于 \`SOURCE/<extractDest>\`。构建器源与
\`gplRenderersSpecs.json\` 位置见 \`SOURCE/build/gpl-renderers-builder/\`，重建步骤见
\`SOURCE/BUILDING.md\`。
`;
}

/** @param {string} id @param {any} entry */
function locationOfSourceArchive(id, entry) {
  return entry.store === 'archive'
    ? `SOURCE/archives/${id}.tar.gz`
    : `SOURCE/${entry.extractDest}`;
}

/**
 * @param {{ version: string; pins: any }} options
 */
function renderBuildingMd({ version, pins }) {
  const packageRows = Object.keys(pins.packages ?? {})
    .sort()
    .map((name) => {
      const pin = pins.packages[name];
      return `| \`${name}\` | ${pin.version} | ${pin.license} | \`${pin.integrity}\` |`;
    });
  const assetRows = Object.entries(pins.assets ?? {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(
      ([kind, asset]) =>
        `| ${kind} | \`${asset.package}\` | ${asset.version} | \`${asset.integrity}\` | ${asset.slice
          .map((slice) => `\`${slice}\``)
          .join(', ')} |`,
    );
  const archiveRows = Object.entries(pins.sourceArchives ?? {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, entry]) => {
      const extra =
        entry.store === 'extract-subdir'
          ? `extractPath=${entry.extractPath}, extractDest=${entry.extractDest}`
          : '—';
      return `| \`${id}\` | \`${entry.component}\` | ${entry.url} | \`${entry.sha256}\` | ${entry.store} | ${extra} |`;
    });
  return `# 构建说明（SOURCE/BUILDING.md）

本目录为 \`${PACKAGE_NAME}@${version}\` 的对应源码与构建输入，配合本包
\`SOURCE-MANIFEST.json\`、\`LICENSES/\` 与 \`THIRD_PARTY_NOTICES.md\` 使用。

## 工具链

- Node.js >= 26（vviewer 仓库根 \`package.json\` engines）
- pnpm（vviewer 仓库根 \`packageManager\` 声明）
- Vite 8（vviewer 仓库根 devDependencies；rolldown 内核）程序化构建 ESM bundle
- \`tar\`：\`tar -xzf\` 解包 npm tarball 与源码归档

## 输入（pins.json）

pins.json 校验：schemaVersion=1、coreVersion 与宿主 \`@file-viewer/core\` 精确版本一致、
每个 kind 的资产切片存在、许可在允许清单内、copyleft 包均有 sourceArchives 引用。

### npm 包（exact version + sha512 integrity）

| 包 | 版本 | 许可 | integrity |
| --- | --- | --- | --- |
${packageRows.join('\n')}

### 资产包切片

| kind | 包 | 版本 | integrity | slice |
| --- | --- | --- | --- | --- |
${assetRows.join('\n')}

### 源码归档

| id | 组件 | url | sha256 | store | extra |
| --- | --- | --- | --- | --- | --- |
${archiveRows.join('\n')}

## 构建命令

在 vviewer 仓库根执行：

\`\`\`bash
node tools/gpl-renderers-builder/build.mjs --version ${version} --out <out-dir> --work-dir <work-dir>
\`\`\`

流程：读取 \`pins.json\` 并用 \`pins.mjs\` 的 \`loadPins\` / \`validatePins\` 校验 →
下载 pinned npm tarball 到临时缓存并校验 sha512（\`tar -xzf\` 解包，不执行 install script）→
用 Vite 程序化构建 \`dist/cad/index.js\` 与 \`dist/model/index.js\`（\`@file-viewer/core\`、
\`@file-viewer/core/assets\` external 成宿主全局槽 shim）→ 复制资产切片 → 组装 \`LICENSES/\`、
\`THIRD_PARTY_NOTICES.md\`、\`SOURCE/\`、\`SOURCE-MANIFEST.json\`、\`manifest.json\`、\`README.md\` →
写入 \`package.json\`（含稳定 \`contentHash\`）。

构建器源、规范 \`gplRenderersSpecs.json\`（宿主绑定表单一来源）与测试见
\`SOURCE/build/gpl-renderers-builder/\`。

## 修改与重建

occt-import-js wrapper 与 OCCT 库来源见 \`SOURCE/archives/occt-import-js.tar.gz\` 与
\`SOURCE/archives/occt.tar.gz\`；file-viewer CAD 集成快照见
\`SOURCE/cad-source-snapshots/3.4.2/\`。修改任何上游 pin 后须同步更新 \`pins.json\` 的
version / integrity / sha256 并重新执行上述构建命令。
`;
}

/** @param {any} pins @param {string} id */
function archiveDescriptor(id, pins) {
  const entry = pins.sourceArchives?.[id];
  if (!entry) return null;
  const license = pins.packages?.[entry.component]?.license ?? 'NOASSERTION';
  return { id, url: entry.url, component: entry.component, license };
}

/** @param {any} pins @param {string[]} preferredIds */
function pickArchive(pins, preferredIds) {
  const archives = pins.sourceArchives ?? {};
  for (const id of preferredIds) {
    if (Object.prototype.hasOwnProperty.call(archives, id)) {
      return archiveDescriptor(id, pins);
    }
  }
  const firstId = Object.keys(archives)[0];
  return firstId ? archiveDescriptor(firstId, pins) : null;
}

/**
 * 依据运行态产物路径解析其源码描述子 `{ id, url?, component, license }`。
 * @param {string} rel
 * @param {any} pins
 */
function resolveFileSource(rel, pins) {
  const lower = rel.toLowerCase();
  const base = path.posix.basename(lower);
  if (rel.startsWith('assets/')) {
    if (lower.includes('/wasm/cad/')) {
      if (base.includes('dwfv')) {
        return pickArchive(pins, ['dwf-viewer']) ?? { ...BUILDER_SOURCE };
      }
      if (base.includes('libredwg')) {
        return pickArchive(pins, ['libredwg-web']) ?? { ...BUILDER_SOURCE };
      }
      return pickArchive(pins, ['cad-viewer']) ?? { ...BUILDER_SOURCE };
    }
    if (lower.includes('/wasm/model/')) {
      return pickArchive(pins, ['occt-import-js']) ?? { ...BUILDER_SOURCE };
    }
    return { ...BUILDER_SOURCE };
  }
  if (rel.startsWith('dist/')) {
    if (lower.startsWith('dist/model/')) {
      return pickArchive(pins, ['occt-import-js']) ?? { ...BUILDER_SOURCE };
    }
    if (lower.startsWith('dist/cad/')) {
      return pickArchive(pins, ['cad-viewer']) ?? { ...BUILDER_SOURCE };
    }
    if (base.startsWith('host-core')) return { ...BUILDER_SOURCE };
    if (lower.includes('model')) {
      return pickArchive(pins, ['occt-import-js']) ?? { ...BUILDER_SOURCE };
    }
    if (lower.includes('cad')) {
      return pickArchive(pins, ['cad-viewer']) ?? { ...BUILDER_SOURCE };
    }
    return { ...BUILDER_SOURCE };
  }
  return { ...BUILDER_SOURCE };
}

/** @param {string} outDir */
function listRuntimeFiles(outDir) {
  const out = [];
  for (const root of ['dist', 'assets']) {
    const absRoot = path.join(outDir, root);
    if (!isDirectory(absRoot)) continue;
    for (const file of walkFiles(absRoot)) {
      out.push({ rel: `${root}/${file.rel}`, abs: file.abs });
    }
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

/**
 * 组装许可 / 源码 / 契约树。
 *
 * 参数约定：
 * - `packageDirs`: `Record<包名, 解包后的 package 目录>`（pins.packages 的每个包必须提供；
 *   可另含 `@file-viewer/assets-{cad,model}` 等已解包资产包目录，其 LICENSE 也会收录）。
 * - `sourceFiles`: `Record<sourceArchive id, string | { path?, archivePath?, extractedDir?, extract? }>`：
 *   store=archive 时指向已下载 `.tar.gz`（二次校验 sha256 后拷贝）；
 *   store=extract-subdir 时指向已解好的目录树（或提供
 *   `extract(destDir, archivePath?)` 回调写入 `SOURCE/<extractDest>` 或返回已提取目录路径）。
 *
 * @param {{
 *   outDir: string;
 *   version: string;
 *   pins: any;
 *   specsJson: Record<string, any>;
 *   packageDirs: Record<string, string>;
 *   sourceFiles: Record<string, any>;
 *   builderDir: string;
 *   canonicalLicensesDir: string;
 * }} options
 */
export async function assembleLegalTree({
  outDir,
  version,
  pins,
  specsJson,
  packageDirs,
  sourceFiles,
  builderDir,
  canonicalLicensesDir,
}) {
  if (typeof outDir !== 'string' || outDir === '') failTree('缺少 outDir');
  if (typeof version !== 'string' || version === '') failTree('缺少 version');
  if (!pins || typeof pins !== 'object') failTree('缺少 pins');
  if (!specsJson || typeof specsJson !== 'object') failTree('缺少 specsJson');
  if (!packageDirs || typeof packageDirs !== 'object') failTree('缺少 packageDirs');
  if (!sourceFiles || typeof sourceFiles !== 'object') failTree('缺少 sourceFiles');
  if (typeof builderDir !== 'string' || !isDirectory(builderDir)) {
    failTree(`builderDir 不存在: ${String(builderDir)}`);
  }
  if (typeof canonicalLicensesDir !== 'string' || canonicalLicensesDir === '') {
    failTree('缺少 canonicalLicensesDir');
  }
  fs.mkdirSync(outDir, { recursive: true });

  // 1) manifest.json
  const manifest = buildManifest(specsJson, pins.coreVersion);
  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  // 2) README.md
  fs.writeFileSync(
    path.join(outDir, 'README.md'),
    renderReadme({ version, pins }),
  );

  // 3) LICENSES/<component>/ 与 LICENSES/README.md
  const licensesRoot = path.join(outDir, 'LICENSES');
  fs.rmSync(licensesRoot, { recursive: true, force: true });
  fs.mkdirSync(licensesRoot, { recursive: true });

  const pinnedNames = Object.keys(pins.packages ?? {}).sort();
  for (const name of pinnedNames) {
    if (!Object.prototype.hasOwnProperty.call(packageDirs, name)) {
      failTree(`缺少 package 目录映射: ${name}`);
    }
  }

  /** @type {Array<{ component: string; license: string; files: string[] }>} */
  const licenseIndex = [];
  for (const name of Object.keys(packageDirs).sort()) {
    const dir = packageDirs[name];
    if (typeof dir !== 'string' || !isDirectory(dir)) {
      failTree(`package 目录不存在: ${name} (${String(dir)})`);
    }
    assertSafeRelative(name, `${name} 组件名`);
    const componentRoot = path.join(licensesRoot, ...name.split('/'));
    const copied = [];
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && isLicenseFileName(entry.name))
      .map((entry) => entry.name)
      .sort();
    for (const file of entries) {
      fs.mkdirSync(componentRoot, { recursive: true });
      fs.copyFileSync(path.join(dir, file), path.join(componentRoot, file));
      copied.push(file);
    }

    const pin = pins.packages?.[name];
    let license = pin?.license;
    if (!license) {
      try {
        const pkgJson = JSON.parse(
          fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
        );
        if (typeof pkgJson.license === 'string') license = pkgJson.license;
      } catch {
        // 无 package.json 时许可列显示占位
      }
    }
    if (pin && COPYLEFT_LICENSE_RE.test(pin.license)) {
      const canonicalName = CANONICAL_COPYLEFT_LICENSE[pin.license];
      if (!canonicalName) {
        failTree(`未知 copyleft 许可: ${pin.license}（${name}）`);
      }
      const canonicalSource = path.join(canonicalLicensesDir, canonicalName);
      if (!isFile(canonicalSource)) {
        failTree(
          `缺少规范许可全文 ${canonicalName}（${canonicalLicensesDir}）`,
        );
      }
      fs.mkdirSync(componentRoot, { recursive: true });
      fs.copyFileSync(canonicalSource, path.join(componentRoot, canonicalName));
      copied.push(canonicalName);
    }
    const files = [...new Set(copied)].sort();
    if (files.length === 0) {
      failTree(`组件缺少许可文件: ${name}`);
    }
    licenseIndex.push({
      component: name,
      license: license ?? '',
      files,
    });
  }
  for (const name of pinnedNames) {
    if (!licenseIndex.some((entry) => entry.component === name)) {
      failTree(`缺少 package 目录映射: ${name}`);
    }
  }
  fs.writeFileSync(
    path.join(licensesRoot, 'README.md'),
    renderLicensesReadme({ version, components: licenseIndex }),
  );

  // 4) THIRD_PARTY_NOTICES.md
  fs.writeFileSync(
    path.join(outDir, 'THIRD_PARTY_NOTICES.md'),
    renderThirdPartyNotices({ version, pins }),
  );

  // 5) SOURCE/
  const sourceRoot = path.join(outDir, 'SOURCE');
  fs.rmSync(sourceRoot, { recursive: true, force: true });
  fs.mkdirSync(sourceRoot, { recursive: true });

  for (const [id, entry] of Object.entries(pins.sourceArchives ?? {})) {
    const raw = sourceFiles[id];
    if (raw === undefined || raw === null) {
      failTree(`缺少源码归档输入: ${id}`);
    }
    if (entry.store === 'archive') {
      const archivePath =
        typeof raw === 'string'
          ? raw
          : typeof raw.archivePath === 'string'
            ? raw.archivePath
            : typeof raw.path === 'string'
              ? raw.path
              : '';
      if (archivePath === '') {
        failTree(`缺少源码归档输入: ${id}`);
      }
      if (!isFile(archivePath)) {
        failTree(`源码归档文件不存在: ${id} (${archivePath})`);
      }
      const buffer = fs.readFileSync(archivePath);
      const actual = sha256Hex(buffer);
      if (actual !== entry.sha256) {
        failTree(
          `源码归档 sha256 不匹配: ${id}（expected=${entry.sha256} actual=${actual}）`,
        );
      }
      const dest = path.join(sourceRoot, 'archives', `${id}.tar.gz`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(archivePath, dest);
    } else if (entry.store === 'extract-subdir') {
      const destRel = assertSafeRelative(
        entry.extractDest,
        `sourceArchives.${id}.extractDest`,
      );
      const dest = path.join(sourceRoot, ...destRel.split('/'));
      const copyTree = (src, label) => {
        if (typeof src !== 'string' || !isDirectory(src)) {
          failTree(`已提取源码目录不存在: ${label} (${String(src)})`);
        }
        fs.rmSync(dest, { recursive: true, force: true });
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.cpSync(src, dest, { recursive: true });
      };
      if (typeof raw === 'string') {
        copyTree(raw, id);
      } else if (typeof raw === 'object') {
        const extractedDir =
          typeof raw.extractedDir === 'string' && raw.extractedDir !== ''
            ? raw.extractedDir
            : typeof raw.path === 'string' && isDirectory(raw.path)
              ? raw.path
              : '';
        if (extractedDir !== '') {
          copyTree(extractedDir, id);
        } else if (typeof raw.extract === 'function') {
          fs.mkdirSync(dest, { recursive: true });
          let result;
          try {
            result = await raw.extract(
              dest,
              typeof raw.archivePath === 'string'
                ? raw.archivePath
                : typeof raw.path === 'string'
                  ? raw.path
                  : undefined,
            );
          } catch (error) {
            failTree(
              `源码提取失败 ${id}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          if (
            typeof result === 'string' &&
            path.resolve(result) !== path.resolve(dest)
          ) {
            copyTree(result, id);
          } else if (!isDirectory(dest)) {
            failTree(`已提取源码目录不存在: ${id} (${dest})`);
          }
        } else if (typeof raw.path === 'string') {
          failTree(`已提取源码目录不存在: ${id} (${raw.path})`);
        } else {
          failTree(`缺少已提取源码目录: ${id}`);
        }
      } else {
        failTree(`缺少已提取源码目录: ${id}`);
      }
    } else {
      failTree(`sourceArchives.${id}.store 非法: ${String(entry.store)}`);
    }
  }

  // builder 源、规范 specs 与测试
  const builderOut = path.join(sourceRoot, 'build', 'gpl-renderers-builder');
  fs.mkdirSync(builderOut, { recursive: true });
  for (const name of ['pins.json', 'pins.mjs', 'tree.mjs', 'bundle.mjs', 'build.mjs']) {
    const src = path.join(builderDir, name);
    if (!isFile(src)) failTree(`缺少构建器源文件: ${name} (${src})`);
    fs.copyFileSync(src, path.join(builderOut, name));
  }
  fs.writeFileSync(
    path.join(builderOut, 'gplRenderersSpecs.json'),
    `${JSON.stringify(specsJson, null, 2)}\n`,
  );
  const builderTestDir = path.join(builderDir, 'test');
  if (isDirectory(builderTestDir)) {
    fs.cpSync(builderTestDir, path.join(builderOut, 'test'), {
      recursive: true,
    });
  }
  fs.writeFileSync(
    path.join(sourceRoot, 'BUILDING.md'),
    renderBuildingMd({ version, pins }),
  );

  // 6) SOURCE-MANIFEST.json（数组；仅记录当前已存在的 dist/** 与 assets/**）
  const manifestRows = listRuntimeFiles(outDir).map(({ rel, abs }) => {
    const buffer = fs.readFileSync(abs);
    return {
      file: rel,
      sha256: sha256Hex(buffer),
      bytes: buffer.length,
      source: resolveFileSource(rel, pins),
    };
  });
  fs.writeFileSync(
    path.join(outDir, 'SOURCE-MANIFEST.json'),
    `${JSON.stringify(manifestRows, null, 2)}\n`,
  );
}

/**
 * 写入包元数据与稳定 contentHash（覆盖除 package.json 外全部文件）。
 * contentHash = sha256(按相对路径排序拼接的「相对路径\0sha256(file)\n」)。
 *
 * @param {{ outDir: string; version: string; repoPkgJson?: string }} options
 */
export async function writePackageJson({ outDir, version, repoPkgJson }) {
  if (typeof outDir !== 'string' || outDir === '') {
    failTree('writePackageJson 缺少 outDir');
  }
  if (typeof version !== 'string' || version === '') {
    failTree('writePackageJson 缺少 version');
  }
  if (!isDirectory(outDir)) failTree(`outDir 不存在: ${outDir}`);
  const files = walkFiles(outDir).filter((file) => file.rel !== 'package.json');
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file.rel}\0${sha256Hex(fs.readFileSync(file.abs))}\n`);
  }
  const repository = readRepository(
    typeof repoPkgJson === 'string' && repoPkgJson !== ''
      ? repoPkgJson
      : path.join(repoRoot, 'package.json'),
  );
  const packageJson = {
    name: PACKAGE_NAME,
    version,
    type: 'module',
    ...(repository ? { repository } : {}),
    license: PACKAGE_LICENSE,
    files: [...PACKAGE_FILES],
    contentHash: hash.digest('hex'),
  };
  fs.writeFileSync(
    path.join(outDir, 'package.json'),
    `${JSON.stringify(packageJson, null, 2)}\n`,
  );
}
