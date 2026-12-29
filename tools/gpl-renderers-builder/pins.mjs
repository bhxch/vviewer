// pins.mjs — GPL 可选渲染器构建器的 pins.json 加载/校验与上游产物下载。
//
// 设计（spec 2026-12-29-gpl-optional-cad-3d-renderers-design.md §5.1）：
//   - pins.json 钉死每个 npm 包的 exact version + sha512 integrity + 上游许可，
//     以及 @file-viewer/assets-{cad,model} 的资产切片、copyleft 组件的对应源码归档。
//   - 构建器只在临时缓存目录下载/解包 pinned tarball（不执行任何 install script），
//     全程不改根/apps/web 的 package.json 或 pnpm-lock.yaml。
//   - 许可允许清单外的值、copyleft 包缺对应源码归档、sourceArchives 字段不完整
//     均 fail-closed 抛 `pins: ...`。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const DEFAULT_REGISTRY = 'https://registry.npmjs.org';

/** 允许随可选包分发的第三方许可（SPDX 标识，pins 中必须精确匹配）。 */
export const ALLOWED_LICENSES = Object.freeze([
  'AGPL-3.0-only',
  'GPL-3.0',
  'LGPL-2.1',
  'Apache-2.0',
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
]);

/** copyleft 判定：必须由某 sourceArchives[*].component 引用（对应源码义务）。 */
export const COPYLEFT_LICENSE_RE = /^(AGPL|GPL|LGPL)/;

const SHA512_INTEGRITY_RE = /^sha512-[A-Za-z0-9+/]+={0,2}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/** @param {string} message */
function fail(message) {
  throw new Error(`pins: ${message}`);
}

/** @param {unknown} value */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * pins.json 结构/schema 校验（不含 hostCoreVersion/specsJson 交叉校验）。
 * @param {unknown} pins
 */
function assertPinsSchema(pins) {
  if (!isPlainObject(pins)) fail('顶层必须是 JSON 对象');
  if (pins.schemaVersion !== 1) {
    fail(`schemaVersion 必须为 1（实际 ${JSON.stringify(pins.schemaVersion)}）`);
  }
  if (typeof pins.coreVersion !== 'string' || pins.coreVersion === '') {
    fail('coreVersion 必须为非空字符串');
  }
  if (!isPlainObject(pins.packages)) fail('packages 必须是对象');
  for (const [name, pin] of Object.entries(pins.packages)) {
    if (name === '') fail('packages 含空包名');
    if (!isPlainObject(pin)) fail(`packages.${name} 必须是对象`);
    if (typeof pin.version !== 'string' || pin.version === '') {
      fail(`packages.${name}.version 必须为非空字符串`);
    }
    if (
      typeof pin.integrity !== 'string' ||
      !SHA512_INTEGRITY_RE.test(pin.integrity)
    ) {
      fail(`packages.${name}.integrity 必须为 sha512-<base64>`);
    }
    if (typeof pin.license !== 'string' || pin.license === '') {
      fail(`packages.${name}.license 必须为非空字符串`);
    }
  }
  if (!isPlainObject(pins.assets)) fail('assets 必须是对象');
  for (const [kind, asset] of Object.entries(pins.assets)) {
    if (!isPlainObject(asset)) fail(`assets.${kind} 必须是对象`);
    if (typeof asset.package !== 'string' || asset.package === '') {
      fail(`assets.${kind}.package 必须为非空字符串`);
    }
    if (typeof asset.version !== 'string' || asset.version === '') {
      fail(`assets.${kind}.version 必须为非空字符串`);
    }
    if (
      typeof asset.integrity !== 'string' ||
      !SHA512_INTEGRITY_RE.test(asset.integrity)
    ) {
      fail(`assets.${kind}.integrity 必须为 sha512-<base64>`);
    }
    if (
      !Array.isArray(asset.slice) ||
      asset.slice.length === 0 ||
      asset.slice.some((s) => typeof s !== 'string' || s === '')
    ) {
      fail(`assets.${kind}.slice 必须为非空字符串数组`);
    }
    for (const slice of asset.slice) {
      if (slice.startsWith('/') || slice.split('/').includes('..')) {
        fail(`assets.${kind}.slice 非法路径: ${slice}`);
      }
    }
  }
  if (!isPlainObject(pins.sourceArchives)) {
    fail('sourceArchives 必须是对象');
  }
  for (const [id, entry] of Object.entries(pins.sourceArchives)) {
    if (id === '') fail('sourceArchives 含空 id');
    if (!isPlainObject(entry)) fail(`sourceArchives.${id} 必须是对象`);
    if (typeof entry.component !== 'string' || entry.component === '') {
      fail(`sourceArchives.${id}.component 必须为非空字符串`);
    }
    if (typeof entry.url !== 'string' || !entry.url.startsWith('https://')) {
      fail(`sourceArchives.${id}.url 必须以 https:// 开头`);
    }
    if (typeof entry.sha256 !== 'string' || !SHA256_HEX_RE.test(entry.sha256)) {
      fail(`sourceArchives.${id}.sha256 必须为 64 位小写十六进制`);
    }
    if (entry.store !== 'archive' && entry.store !== 'extract-subdir') {
      fail(
        `sourceArchives.${id}.store 必须为 archive 或 extract-subdir（实际 ${JSON.stringify(entry.store)}）`,
      );
    }
    if (entry.store === 'extract-subdir') {
      if (typeof entry.extractPath !== 'string' || entry.extractPath === '') {
        fail(`sourceArchives.${id}.extractPath 必须为非空字符串`);
      }
      if (typeof entry.extractDest !== 'string' || entry.extractDest === '') {
        fail(`sourceArchives.${id}.extractDest 必须为非空字符串`);
      }
      if (
        entry.extractDest.startsWith('/') ||
        entry.extractDest.split('/').includes('..')
      ) {
        fail(`sourceArchives.${id}.extractDest 非法路径: ${entry.extractDest}`);
      }
    }
  }
}

/**
 * 读 pins.json 并做 schema 校验；任何失败抛 `pins: ...`。
 * @param {string} pinsPath
 */
export async function loadPins(pinsPath) {
  let text;
  try {
    text = await fs.promises.readFile(pinsPath, 'utf8');
  } catch (error) {
    fail(
      `无法读取 ${pinsPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    fail(
      `JSON 解析失败 ${pinsPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  assertPinsSchema(data);
  return data;
}

/**
 * 交叉校验 pins 与宿主 core 版本 / gplRenderersSpecs.json / 许可清单 / 源码归档引用。
 * @param {any} pins
 * @param {{ hostCoreVersion: string; specsJson: Record<string, any> }} options
 */
export function validatePins(pins, { hostCoreVersion, specsJson } = {}) {
  assertPinsSchema(pins);
  if (typeof hostCoreVersion !== 'string' || hostCoreVersion === '') {
    fail('validatePins 缺少 hostCoreVersion');
  }
  if (pins.coreVersion !== hostCoreVersion) {
    fail(
      `coreVersion 与宿主 @file-viewer/core 不一致：pins=${pins.coreVersion} host=${hostCoreVersion}`,
    );
  }
  if (!isPlainObject(specsJson)) fail('validatePins 缺少 specsJson');

  const kinds = Object.keys(specsJson);
  if (kinds.length === 0) fail('specsJson 不含任何渲染器 kind');
  for (const kind of kinds) {
    const asset = pins.assets[kind];
    if (!isPlainObject(asset)) {
      fail(`specs kind ${kind} 缺少 assets 条目`);
    }
    if (!Array.isArray(asset.slice) || asset.slice.length === 0) {
      fail(`specs kind ${kind} 缺少资产 slice`);
    }
  }

  for (const [name, pin] of Object.entries(pins.packages)) {
    if (!ALLOWED_LICENSES.includes(pin.license)) {
      fail(`包 ${name} 许可不在允许清单: ${pin.license}`);
    }
  }

  const archiveComponents = new Set(
    Object.values(pins.sourceArchives).map((entry) => entry.component),
  );
  for (const [name, pin] of Object.entries(pins.packages)) {
    if (COPYLEFT_LICENSE_RE.test(pin.license) && !archiveComponents.has(name)) {
      fail(
        `copyleft 包 ${name} (${pin.license}) 缺少 sourceArchives 对应源码归档引用`,
      );
    }
  }
}

/** @param {string} name */
function safePackageName(name) {
  return name.replace(/^@/, '').replace(/[^a-zA-Z0-9._-]+/g, '-');
}

/** @param {Buffer|Uint8Array} buffer */
function sha512Integrity(buffer) {
  return `sha512-${createHash('sha512').update(buffer).digest('base64')}`;
}

/** @param {Buffer|Uint8Array} buffer */
function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/**
 * @param {Function} fetchImpl
 * @param {string} url
 */
async function fetchOk(fetchImpl, url) {
  let response;
  try {
    response = await fetchImpl(url);
  } catch (error) {
    fail(
      `请求失败 ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response || typeof response.ok !== 'boolean' || !response.ok) {
    fail(`请求失败 ${url}: HTTP ${response?.status ?? 'unknown'}`);
  }
  return response;
}

/** @param {string} sourceUrl @param {string} label */
function labelUrl(sourceUrl, label) {
  return `${label} (${sourceUrl})`;
}

/**
 * 下载 pinned npm 包：先 GET `${registry}/${name}/${version}` 校验 dist.integrity 与
 * pins 一致，再下载 tarball 校验 sha512，最后用 `tar -xzf` 解包到
 * `${cacheDir}/${safeName}-${version}/package`。目录已存在即缓存命中直接返回。
 *
 * @param {{ name: string; version: string; integrity: string; cacheDir: string; registry?: string; fetchImpl?: Function }} options
 * @returns {Promise<{ dir: string; tarball: string }>}
 */
export async function fetchRegistryPackage({
  name,
  version,
  integrity,
  cacheDir,
  registry = DEFAULT_REGISTRY,
  fetchImpl = globalThis.fetch,
}) {
  if (typeof name !== 'string' || name === '') fail('fetchRegistryPackage 缺少 name');
  if (typeof version !== 'string' || version === '') fail('fetchRegistryPackage 缺少 version');
  if (typeof integrity !== 'string' || !SHA512_INTEGRITY_RE.test(integrity)) {
    fail(`fetchRegistryPackage integrity 非法: ${String(integrity)}`);
  }
  if (typeof cacheDir !== 'string' || cacheDir === '') {
    fail('fetchRegistryPackage 缺少 cacheDir');
  }
  if (typeof fetchImpl !== 'function') {
    fail('fetchRegistryPackage 缺少 fetchImpl');
  }

  const safeName = safePackageName(name);
  const extractRoot = path.join(cacheDir, `${safeName}-${version}`);
  const dir = path.join(extractRoot, 'package');
  const tarballPath = path.join(cacheDir, `${safeName}-${version}.tgz`);

  if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
    return { dir, tarball: tarballPath };
  }

  const base = String(registry).replace(/\/+$/, '');
  const metaUrl = `${base}/${name}/${version}`;
  const metaRes = await fetchOk(fetchImpl, metaUrl);
  let meta;
  try {
    meta = await metaRes.json();
  } catch (error) {
    fail(
      `元数据解析失败 ${labelUrl(metaUrl, `${name}@${version}`)}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const distTarball = meta?.dist?.tarball;
  const distIntegrity = meta?.dist?.integrity;
  if (typeof distTarball !== 'string' || distTarball === '') {
    fail(`${name}@${version} 元数据缺少 dist.tarball`);
  }
  if (distIntegrity !== integrity) {
    fail(
      `${name}@${version} 元数据 integrity 与 pins 不一致（metadata=${String(distIntegrity)} pins=${integrity}）`,
    );
  }

  const tarballRes = await fetchOk(fetchImpl, distTarball);
  const buffer = Buffer.from(await tarballRes.arrayBuffer());
  const actualIntegrity = sha512Integrity(buffer);
  if (actualIntegrity !== integrity) {
    fail(
      `${name}@${version} tarball sha512 不匹配（expected=${integrity} actual=${actualIntegrity}）`,
    );
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const tmpTarball = `${tarballPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpTarball, buffer);
  fs.renameSync(tmpTarball, tarballPath);

  fs.rmSync(extractRoot, { recursive: true, force: true });
  fs.mkdirSync(extractRoot, { recursive: true });
  try {
    execFileSync('tar', ['-xzf', tarballPath, '-C', extractRoot], {
      stdio: 'pipe',
    });
  } catch (error) {
    fail(
      `${name}@${version} 解包失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    fail(`${name}@${version} 解包产物缺少 package 目录`);
  }
  return { dir, tarball: tarballPath };
}

/**
 * 下载对应源码归档到 cacheDir 并校验 sha256（缓存已存在仍重算校验，不匹配抛）。
 * entry 可带 `id`（用于缓存文件名；缺省由 component + sha256 前缀派生）。
 *
 * @param {any} entry
 * @param {{ cacheDir: string; fetchImpl?: Function }} options
 * @returns {Promise<string>} 缓存文件路径
 */
export async function fetchSourceArchive(
  entry,
  { cacheDir, fetchImpl = globalThis.fetch } = {},
) {
  if (!isPlainObject(entry)) fail('fetchSourceArchive 缺少 entry');
  if (typeof entry.url !== 'string' || !entry.url.startsWith('https://')) {
    fail('source archive url 必须以 https:// 开头');
  }
  if (typeof entry.sha256 !== 'string' || !SHA256_HEX_RE.test(entry.sha256)) {
    fail('source archive sha256 必须为 64 位小写十六进制');
  }
  if (typeof cacheDir !== 'string' || cacheDir === '') {
    fail('fetchSourceArchive 缺少 cacheDir');
  }
  if (typeof fetchImpl !== 'function') {
    fail('fetchSourceArchive 缺少 fetchImpl');
  }

  let filename;
  if (typeof entry.id === 'string' && entry.id !== '') {
    const safeId = entry.id.replace(/[^a-zA-Z0-9._-]+/g, '-');
    filename = safeId.endsWith('.tar.gz') ? safeId : `${safeId}.tar.gz`;
  } else {
    const base = safePackageName(String(entry.component ?? 'archive'));
    filename = `${base}-${entry.sha256.slice(0, 12)}.tar.gz`;
  }
  const filePath = path.join(cacheDir, filename);
  fs.mkdirSync(cacheDir, { recursive: true });

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const cached = fs.readFileSync(filePath);
    const actual = sha256Hex(cached);
    if (actual !== entry.sha256) {
      fail(
        `source archive sha256 不匹配 ${filePath}（expected=${entry.sha256} actual=${actual}）`,
      );
    }
    return filePath;
  }

  const response = await fetchOk(fetchImpl, entry.url);
  const buffer = Buffer.from(await response.arrayBuffer());
  const actual = sha256Hex(buffer);
  if (actual !== entry.sha256) {
    fail(
      `source archive sha256 不匹配 ${entry.url}（expected=${entry.sha256} actual=${actual}）`,
    );
  }
  const tmpPath = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, filePath);
  return filePath;
}
