#!/usr/bin/env node
// fetch-foreign-assets.mjs — 离线构建期下载 10 个 @file-viewer/assets-*@3.4.2 npm tarball，
// 把各包 `package/viewer/` 下的资产子目录（viewer/vendor/** 与 viewer/wasm/** 等，按
// 包内容保留相对布局）合并为同源基座树 `<out>/foreign-assets/`，各包根 LICENSE/NOTICE
// 全文复制到 `<out>/licenses/foreign/<短包名>/`，并写/合并 `<out>/manifest.json`
// （`foreign` 分段；包名/版本/文件数/字节数/哈希）。
//
// 同源基座布局依据：@file-viewer/core 的 defaultPath（vendor/docx/...、wasm/data/...、
// wasm/typst/...）全部相对 assets base 根解析；assets-standard 等九包在 viewer/vendor/，
// assets-data 与 assets-typst 在 viewer/wasm/——故不能只合并 vendor/，必须合并 viewer/
// 下全部子目录；viewer 根的清单/元数据文件（file-viewer-asset-pack.json 等）不参与。
//
// 构建期联网（npm registry tarball）；单测全部走本地 fixture tarball + mock fetchTarball。
// 输出目录不入库（.gitignore 排除 tools/offline-assets/out/）。
// 用法：node tools/offline-assets/fetch-foreign-assets.mjs --out <dir> [--work-dir <dir>]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 10 个 @file-viewer/assets-* 包（精确版本钉死；与 apps/web/src/lib/foreignAssets.ts
 * 的 FOREIGN_ASSET_PACKAGES 同源，顺序一致）。 */
export const FOREIGN_PACKAGE_SPECS = Object.freeze([
  '@file-viewer/assets-standard@3.4.2',
  '@file-viewer/assets-chm@3.4.2',
  '@file-viewer/assets-hangul@3.4.2',
  '@file-viewer/assets-iwork@3.4.2',
  '@file-viewer/assets-ppt@3.4.2',
  '@file-viewer/assets-wordperfect@3.4.2',
  '@file-viewer/assets-data@3.4.2',
  '@file-viewer/assets-design@3.4.2',
  '@file-viewer/assets-typst@3.4.2',
  '@file-viewer/assets-drawing@3.4.2'
]);

/** 包根许可/声明文件名匹配（与 tools/license-bundle 的 LICENSE_FILE_RE 同口径）。 */
const LICENSE_FILE_RE = /(?:licen[cs]e|copying|notice)/i;

function npmArchiveUrl(name, version) {
  const base = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
  return `https://registry.npmjs.org/${name}/-/${base}-${version}.tgz`;
}

/** 许可声明/全文是否含 MPL-2.0（spec §5.5 B：MPL 组件须附 SOURCE-NOTICE） */
function isMplLicense(...sources) {
  return sources.some(
    (source) =>
      typeof source === 'string' &&
      (/\bMPL-2\.0\b/i.test(source) || /Mozilla Public License/i.test(source))
  );
}

function mplSourceNotice({ component, version, declaredLicense, repository, archiveUrl }) {
  const lines = [
    'MPL-2.0 Source Notice',
    '',
    `Component (npm package): ${component}@${version}`,
    `Declared license: ${declaredLicense || 'MPL-2.0'}`,
    'License text: see the LICENSE*/NOTICE files in this directory (Mozilla Public License 2.0).'
  ];
  if (repository) lines.push(`Upstream repository: ${repository}`);
  if (archiveUrl) lines.push(`Immutable source archive (npm): ${archiveUrl}`);
  lines.push(
    '',
    'Source availability (MPL-2.0 §3.2): the pinned npm archive above corresponds to this exact version; any modifications by the distributor are documented alongside this notice.'
  );
  return lines.join('\n') + '\n';
}

const USAGE =
  '用法：node tools/offline-assets/fetch-foreign-assets.mjs --out <dir> [--work-dir <dir>]';

/** 解析 `name@version`（支持 scope：@file-viewer/assets-standard@3.4.2）。 */
export function parsePackageSpec(spec) {
  const m = /^((?:@[^/]+\/)?[^@/]+)@([^@]+)$/.exec(String(spec ?? '').trim());
  if (!m) throw new Error(`无效包规格（期望 name@version）：${spec}`);
  const name = m[1];
  const version = m[2];
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`无效钉死版本（须精确 semver，不接受范围/标签）：${spec}`);
  }
  const shortName = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
  const safeName = name.replace(/^@/, '').replace(/\//g, '-');
  return {
    name,
    version,
    shortName,
    safeName,
    tarballUrl: `https://registry.npmjs.org/${name}/-/${shortName}-${version}.tgz`
  };
}

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** 码点序比较（跨 locale 确定性；不用 localeCompare） */
function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 归一 tarball 下载结果（跨 realm/测试环境兼容 Buffer/Uint8Array/ArrayBuffer）。 */
function tarballBytesOrNull(value) {
  if (value === null || typeof value !== 'object') return null;
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  return null;
}

function defaultFetchTarball(url) {
  return fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`下载 tarball 失败：GET ${url} -> HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  });
}

function runTar(args) {
  const res = spawnSync('tar', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.error) {
    throw new Error(`解包失败（需要系统 tar）：${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`tar 列表失败（exit ${res.status}）：${(res.stderr ?? '').trim()}`);
  }
  return String(res.stdout ?? '');
}

/**
 * 解包前 tar 条目安全校验（纯函数）：拒绝绝对路径、`..` 路径段、NUL、符号链接/硬链接
 * （防 tarball 越出解包目录或替换目标路径）。
 * @param {string} namesText `tar -tzf` 输出
 * @param {string} verboseText `tar -tvzf` 输出
 */
export function assertSafeTarListing(namesText, verboseText) {
  for (const raw of String(namesText).split('\n')) {
    const name = raw.trim();
    if (name === '') continue;
    if (name.includes('\0')) throw new Error(`tar 条目名含 NUL：${JSON.stringify(name)}`);
    const normalized = name.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
      throw new Error(`tar 含绝对路径条目（拒绝解包）：${name}`);
    }
    if (normalized.split('/').includes('..')) {
      throw new Error(`tar 含路径穿越条目（拒绝解包）：${name}`);
    }
  }
  for (const raw of String(verboseText).split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    // 首字符为类型：l = 符号链接，h = 硬链接
    if (/^[lh]/.test(line)) {
      throw new Error(`tar 含符号链接/硬链接条目（拒绝解包）：${line}`);
    }
  }
}

/**
 * 默认解包器：系统 tar（GNU/BSD 均可；npm tarball 内含 pax/长路径，系统 tar 最稳）。
 * 安全口径：先 `-tzf`/`-tvzf` 校验条目（无绝对路径/`..`/链接），再用 `--no-same-owner`
 * `--no-same-permissions` 解包（不恢复 tarball 属主/权限位，降低不可信输入风险）。
 */
export function defaultExtract(tarballPath, destDir) {
  const namesText = runTar(['-tzf', tarballPath]);
  const verboseText = runTar(['-tvzf', tarballPath]);
  assertSafeTarListing(namesText, verboseText);
  const res = spawnSync(
    'tar',
    ['-xzf', tarballPath, '-C', destDir, '--no-same-owner', '--no-same-permissions'],
    { encoding: 'utf8' }
  );
  if (res.error) {
    throw new Error(`解包失败（需要系统 tar）：${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`tar 解包失败（exit ${res.status}）：${(res.stderr ?? '').trim()}`);
  }
}

function readManifestObject(manifestPath) {
  if (!fs.existsSync(manifestPath)) return {};
  const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`manifest.json 结构非法（期望对象）：${manifestPath}`);
  }
  return parsed;
}

/** 合并写入 `manifest.json` 的本工具分段（保留其他工具写入的分段）。 */
function writeManifestSection(manifestPath, key, section) {
  const manifest = readManifestObject(manifestPath);
  manifest[key] = section;
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tmpPath = `${manifestPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.renameSync(tmpPath, manifestPath);
}

/** 递归列出目录内普通文件（相对路径，`/` 分隔，字典序）。 */
function listFilesSorted(rootDir) {
  const out = [];
  const walk = (dir, relParts) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareText(a.name, b.name));
    for (const entry of entries) {
      const rel = [...relParts, entry.name];
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, rel);
      else if (entry.isFile()) out.push(rel.join('/'));
      else throw new Error(`不支持的目录项类型：${abs}`);
    }
  };
  walk(rootDir, []);
  return out;
}

/**
 * 下载/解包 npm tarball，合并 viewer 资产子目录、复制许可、写 manifest。
 * @param {{
 *   outDir: string,
 *   workDir?: string,
 *   specs?: readonly string[],
 *   fetchTarball?: (url: string) => Promise<Buffer | Uint8Array>,
 *   extract?: (tarballPath: string, destDir: string) => void | Promise<void>
 * }} options
 * @returns {Promise<{ packages: object[], totals: { packages: number, files: number, bytes: number }, manifestPath: string }>}
 */
export async function fetchForeignAssets({
  outDir,
  workDir,
  specs = FOREIGN_PACKAGE_SPECS,
  fetchTarball = defaultFetchTarball,
  extract = defaultExtract
} = {}) {
  if (typeof outDir !== 'string' || outDir.trim() === '') {
    throw new Error(`fetchForeignAssets 需要 outDir\n${USAGE}`);
  }
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new Error('fetchForeignAssets 需要非空 specs 列表');
  }
  const parsedSpecs = specs.map(parsePackageSpec);
  const seenSpecs = new Set();
  for (const spec of parsedSpecs) {
    if (seenSpecs.has(spec.name)) throw new Error(`specs 含重复包：${spec.name}`);
    seenSpecs.add(spec.name);
  }

  const outRoot = path.resolve(outDir);
  const foreignAssetsDir = path.join(outRoot, 'foreign-assets');
  const licensesDir = path.join(outRoot, 'licenses', 'foreign');
  const manifestPath = path.join(outRoot, 'manifest.json');
  const priorManifest = readManifestObject(manifestPath);
  const priorPackages = Array.isArray(priorManifest?.foreign?.packages)
    ? priorManifest.foreign.packages
    : [];

  let workRoot;
  let tempWork = false;
  if (typeof workDir === 'string' && workDir.trim() !== '') {
    workRoot = path.resolve(workDir);
    fs.mkdirSync(workRoot, { recursive: true });
  } else {
    workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vviewer-foreign-assets-'));
    tempWork = true;
  }

  // 原子落盘：全部产物先写 staging 目录，成功后整体替换 foreign-assets/ 与 licenses/foreign/
  // 并原子写 manifest；失败只清 staging（保留上次成功产物与 manifest 分段）。
  fs.mkdirSync(outRoot, { recursive: true });
  const stageRoot = fs.mkdtempSync(path.join(outRoot, '.foreign-assets-stage-'));
  const stagedAssetsDir = path.join(stageRoot, 'foreign-assets');
  const stagedLicensesDir = path.join(stageRoot, 'licenses-foreign');
  fs.mkdirSync(stagedAssetsDir, { recursive: true });
  fs.mkdirSync(stagedLicensesDir, { recursive: true });

  const packages = [];
  const mergedFiles = new Map(); // mergedRel -> { spec, sha256 }
  let totalFiles = 0;
  let totalBytes = 0;

  try {
    for (const spec of parsedSpecs) {
      const versioned = `${spec.safeName}-${spec.version}`;
      const tarballPath = path.join(workRoot, `${versioned}.tgz`);
      let tarballBuf = null;
      if (fs.existsSync(tarballPath)) {
        tarballBuf = fs.readFileSync(tarballPath);
        const cachedSha = sha256Hex(tarballBuf);
        const prior = priorPackages.find(
          (p) => p && p.spec === `${spec.name}@${spec.version}`
        );
        const gzipMagicOk = tarballBuf.length >= 2 && tarballBuf[0] === 0x1f && tarballBuf[1] === 0x8b;
        // 缓存校验：已记录同 spec 的 tarballSha256 时必须一致；gzip 魔数损坏则重下
        if (
          !gzipMagicOk ||
          (prior &&
            typeof prior.tarballSha256 === 'string' &&
            prior.tarballSha256 !== '' &&
            prior.tarballSha256 !== cachedSha)
        ) {
          fs.rmSync(tarballPath, { force: true });
          tarballBuf = null;
        }
      }
      if (tarballBuf === null) {
        const fetched = tarballBytesOrNull(await fetchTarball(spec.tarballUrl));
        if (fetched === null || fetched.byteLength === 0) {
          throw new Error(`tarball 下载结果为空或类型非法：${spec.name}@${spec.version}`);
        }
        fs.writeFileSync(tarballPath, fetched);
        tarballBuf = fs.readFileSync(tarballPath);
      }
      const tarballSha256 = sha256Hex(tarballBuf);

      const extractDir = path.join(workRoot, 'extract', versioned);
      fs.rmSync(extractDir, { recursive: true, force: true });
      fs.mkdirSync(extractDir, { recursive: true });
      await extract(tarballPath, extractDir);

      const packageDir = path.join(extractDir, 'package');
      if (!fs.existsSync(packageDir) || !fs.statSync(packageDir).isDirectory()) {
        throw new Error(`[foreign-assets] ${spec.name}@${spec.version} 解包后缺少 package/ 目录`);
      }
      const viewerDir = path.join(packageDir, 'viewer');
      if (!fs.existsSync(viewerDir) || !fs.statSync(viewerDir).isDirectory()) {
        throw new Error(`[foreign-assets] ${spec.name}@${spec.version} 缺少 viewer/ 目录`);
      }
      const viewerDirs = fs
        .readdirSync(viewerDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort(compareText);
      if (viewerDirs.length === 0) {
        throw new Error(`[foreign-assets] ${spec.name}@${spec.version} 的 viewer/ 下没有资产子目录`);
      }

      const rootEntries = fs
        .readdirSync(packageDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
      const licenseFiles = rootEntries.filter((name) => LICENSE_FILE_RE.test(name)).sort(compareText);
      if (licenseFiles.length === 0) {
        throw new Error(
          `[foreign-assets] ${spec.name}@${spec.version} 缺少 LICENSE/NOTICE/COPYING 文件`
        );
      }
      const licenseDir = path.join(stagedLicensesDir, spec.shortName);
      fs.mkdirSync(licenseDir, { recursive: true });
      for (const file of licenseFiles) {
        fs.copyFileSync(path.join(packageDir, file), path.join(licenseDir, file));
      }
      const pkgMetaPath = path.join(packageDir, 'package.json');
      let pkgMeta = {};
      try {
        pkgMeta = JSON.parse(fs.readFileSync(pkgMetaPath, 'utf8')) ?? {};
      } catch {
        pkgMeta = {};
      }
      const declaredLicense = typeof pkgMeta.license === 'string' ? pkgMeta.license : '';
      const licenseTexts = licenseFiles.map((file) =>
        fs.readFileSync(path.join(packageDir, file), 'utf8')
      );
      const repository =
        typeof pkgMeta.repository === 'string'
          ? pkgMeta.repository
          : typeof pkgMeta.repository?.url === 'string'
            ? pkgMeta.repository.url
            : '';
      let sourceNotice = false;
      if (isMplLicense(declaredLicense, ...licenseTexts)) {
        fs.writeFileSync(
          path.join(licenseDir, 'SOURCE-NOTICE'),
          mplSourceNotice({
            component: spec.name,
            version: spec.version,
            declaredLicense,
            repository,
            archiveUrl: spec.tarballUrl ?? npmArchiveUrl(spec.name, spec.version)
          })
        );
        licenseFiles.push('SOURCE-NOTICE');
        sourceNotice = true;
      }

      const packageFiles = [];
      let packageBytes = 0;
      for (const viewerSubdir of viewerDirs) {
        const srcRoot = path.join(viewerDir, viewerSubdir);
        for (const relUnderSubdir of listFilesSorted(srcRoot)) {
          const rel = `${viewerSubdir}/${relUnderSubdir}`;
          const prev = mergedFiles.get(rel);
          if (prev) {
            throw new Error(
              `[foreign-assets] 合并路径冲突：${rel}（${prev.spec} 与 ${spec.name}@${spec.version}）`
            );
          }
          const src = path.join(srcRoot, relUnderSubdir);
          const dest = path.join(stagedAssetsDir, rel);
          const buf = fs.readFileSync(src);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, buf);
          const fileSha = sha256Hex(buf);
          const entry = { rel, sha256: fileSha };
          mergedFiles.set(rel, { spec: `${spec.name}@${spec.version}`, sha256: fileSha });
          packageFiles.push(entry);
          packageBytes += buf.byteLength;
        }
      }
      if (packageFiles.length === 0) {
        throw new Error(`[foreign-assets] ${spec.name}@${spec.version} 未发现任何可合并资产文件`);
      }
      packageFiles.sort((a, b) => compareText(a.rel, b.rel));
      const combined = createHash('sha256');
      for (const file of packageFiles) combined.update(`${file.rel}\0${file.sha256}\n`);
      packages.push({
        name: spec.name,
        shortName: spec.shortName,
        version: spec.version,
        spec: `${spec.name}@${spec.version}`,
        tarballUrl: spec.tarballUrl,
        tarballSha256,
        licenseDir: `licenses/foreign/${spec.shortName}`,
        licenseFiles,
        ...(sourceNotice ? { sourceNotice: 'SOURCE-NOTICE' } : {}),
        viewerDirs,
        files: packageFiles.length,
        bytes: packageBytes,
        sha256: combined.digest('hex')
      });
      totalFiles += packageFiles.length;
      totalBytes += packageBytes;
    }

    const section = {
      packages,
      totals: { packages: packages.length, files: totalFiles, bytes: totalBytes }
    };
    fs.mkdirSync(path.join(outRoot, 'licenses'), { recursive: true });
    fs.rmSync(foreignAssetsDir, { recursive: true, force: true });
    fs.rmSync(licensesDir, { recursive: true, force: true });
    fs.renameSync(stagedAssetsDir, foreignAssetsDir);
    fs.renameSync(stagedLicensesDir, licensesDir);
    writeManifestSection(manifestPath, 'foreign', section);
    return { ...section, manifestPath };
  } finally {
    fs.rmSync(stageRoot, { recursive: true, force: true });
    if (tempWork) fs.rmSync(workRoot, { recursive: true, force: true });
  }
}

/**
 * 解析 CLI 参数（纯函数，供单测；失败返回 error 文本）。--help/-h 返回 ok:true + help:true。
 * @param {string[]} argv
 * @returns {{ ok: true, help?: boolean, outDir?: string, workDir?: string } | { ok: false, error: string }}
 */
export function parseForeignCliArgs(argv) {
  let outDir;
  let workDir;
  const fail = (message) => ({ ok: false, error: `${message}\n${USAGE}` });
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const readValue = (flag) => {
      if (arg.includes('=')) return arg.slice(arg.indexOf('=') + 1);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} 缺少参数值`);
      i += 1;
      return next;
    };
    try {
      if (arg === '--out' || arg.startsWith('--out=')) outDir = readValue('--out');
      else if (arg === '--work-dir' || arg.startsWith('--work-dir=')) workDir = readValue('--work-dir');
      else if (arg === '--help' || arg === '-h') return { ok: true, help: true };
      else return fail(`未知参数：${arg}`);
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }
  if (typeof outDir !== 'string' || outDir.trim() === '') return fail('缺少 --out <dir>');
  if (workDir !== undefined && workDir.trim() === '') return fail('--work-dir 不能为空');
  return { ok: true, outDir, workDir };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

async function main() {
  const parsed = parseForeignCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[offline-assets] ${parsed.error}`);
    process.exit(1);
  }
  if (parsed.help) {
    console.log(USAGE);
    return;
  }
  try {
    const result = await fetchForeignAssets({ outDir: parsed.outDir, workDir: parsed.workDir });
    console.log(
      `[offline-assets] foreign 完成：${result.totals.packages} 包 / ${result.totals.files} 文件 / ` +
        `${result.totals.bytes} 字节 → ${result.manifestPath}`
    );
  } catch (err) {
    console.error(`[offline-assets] foreign 失败：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

if (isMain) {
  void main();
}
