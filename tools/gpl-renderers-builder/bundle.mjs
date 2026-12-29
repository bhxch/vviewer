// bundle.mjs — GPL 可选 CAD / 3D 渲染器包的 Vite 打包、host-core shim、资产切片与
// 相对引用自检。
//
// 设计见 docs/superpowers/specs/2026-12-29-gpl-optional-cad-3d-renderers-design.md
// §4.2（方案 A：预打包 ESM + host core 全局槽静态 shim）与 §5.1：
//   - 两个入口（cad/model）用项目根 vite（rolldown 内核）程序化构建为 ESM + code
//     splitting；@file-viewer/core 与 @file-viewer/core/assets 保持 external。
//   - 构建后扫描输出 chunk 中对两个 external 的命名导入，生成 dist/host-core.js 与
//     dist/host-core-assets.js（从 globalThis[Symbol.for(...)] 取宿主命名空间），并把
//     chunk 内 bare specifier 重写为相对 shim 的路径。
//   - 资产切片只拷贝 pins 指定的 slice 目录（cad 0.8.5 与 model），不拷 0.8.0 等别名。
//   - checkRelativeRefs 扫描输出 JS 中的相对静态/动态 import 与
//     new URL('...', import.meta.url)，返回缺失目标（空 = 通过）。
import fs from 'node:fs';
import path from 'node:path';
import { build as viteBuild } from 'vite';

/** specs kind → 上游渲染器入口包。 */
export const UPSTREAM_PACKAGES = Object.freeze({
  cad: '@file-viewer/renderer-cad',
  model: '@file-viewer/renderer-3d',
});

/** external 宿主模块 ↔ 全局槽 ↔ 生成的 shim 文件。 */
export const HOST_SHIMS = Object.freeze([
  {
    id: '@file-viewer/core',
    symbol: 'vviewer.file-viewer-host-core.v1',
    file: 'host-core.js',
  },
  {
    id: '@file-viewer/core/assets',
    symbol: 'vviewer.file-viewer-host-core-assets.v1',
    file: 'host-core-assets.js',
  },
]);

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RENDERER_ID_RE = /^[A-Za-z0-9._-]+$/;
const EXTERNAL_ID_PATTERN = '@file-viewer\\/core(?:\\/assets)?';

/** @param {string} message */
function failBundle(message) {
  throw new Error(`bundle: ${message}`);
}

/** @param {string} value */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** @param {string} dir */
function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** @param {unknown} value */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 从 package.json exports 条件值里取一个可用的目标字符串（import 优先）。
 * @param {unknown} value
 * @returns {string | undefined}
 */
function resolveExportValue(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const resolved = resolveExportValue(item);
      if (resolved) return resolved;
    }
    return undefined;
  }
  if (isPlainObject(value)) {
    for (const condition of ['browser', 'import', 'module', 'default', 'require', 'node']) {
      if (Object.prototype.hasOwnProperty.call(value, condition)) {
        const resolved = resolveExportValue(value[condition]);
        if (resolved) return resolved;
      }
    }
    for (const item of Object.values(value)) {
      const resolved = resolveExportValue(item);
      if (resolved) return resolved;
    }
  }
  return undefined;
}

/**
 * 依据解包 package.json 的 exports 生成子路径 alias（如 three 的
 * `./addons/*` → `./examples/jsm/*`）。全部使用 RegExp 精确/通配匹配，避免字符串
 * alias 的前缀匹配把 `three/addons` 之类精确子路径误当成子前缀。
 * @param {string} name
 * @param {string} dir
 */
function packageSubpathAliases(name, dir) {
  const aliases = [];
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return aliases;
  }
  const exportsField = isPlainObject(pkg) ? pkg.exports : undefined;
  if (!isPlainObject(exportsField)) return aliases;
  for (const [key, value] of Object.entries(exportsField)) {
    if (key === '.' || !key.startsWith('./')) continue;
    const target = resolveExportValue(value);
    if (typeof target !== 'string' || !target.startsWith('./')) continue;
    const sub = key.slice(2);
    const rel = target.slice(2);
    if (!sub.includes('*')) {
      aliases.push({
        find: new RegExp(`^${escapeRegExp(name)}/${escapeRegExp(sub)}$`),
        replacement: path.join(dir, rel),
      });
      continue;
    }
    const stars = (sub.match(/\*/g) ?? []).length;
    const subPattern = sub.split('*').map(escapeRegExp).join('(.*)');
    let index = 0;
    const relTemplate = rel.replace(/\*/g, () => `$${++index}`);
    if (index !== stars || relTemplate === rel) {
      // target 的 * 数量与 key 不一致时跳过（无法安全映射）
      continue;
    }
    aliases.push({
      find: new RegExp(`^${escapeRegExp(name)}/${subPattern}$`),
      replacement: path.join(dir, relTemplate),
    });
  }
  return aliases;
}

/**
 * 为每个解包 package 构造 Vite alias：先子路径 exports（RegExp），再包名本身
 * （映射到解包 package 目录，由 Vite 按 package.json 解析入口）。
 * @param {Record<string, string>} packageDirs
 */
function buildAliases(packageDirs) {
  const alias = [];
  const names = Object.keys(packageDirs).sort((a, b) => b.length - a.length);
  for (const name of names) {
    const dir = packageDirs[name];
    if (typeof dir !== 'string' || !isDirectory(dir)) {
      failBundle(`package 目录不存在: ${name} (${String(dir)})`);
    }
    alias.push(...packageSubpathAliases(name, dir));
  }
  for (const name of names) {
    alias.push({ find: name, replacement: packageDirs[name] });
  }
  return alias;
}

/** @param {string} entryRel @param {string} kind */
function entryNameOf(entryRel, kind) {
  const match = typeof entryRel === 'string' ? /^dist\/([^/]+)\/index\.js$/.exec(entryRel) : null;
  if (!match) {
    failBundle(`specs.${kind}.entry 必须为 dist/<name>/index.js（实际 ${String(entryRel)}）`);
  }
  if (!/^[A-Za-z0-9._-]+$/.test(match[1]) || match[1] === '.' || match[1] === '..') {
    failBundle(`specs.${kind}.entry 目录名非法: ${match[1]}`);
  }
  return match[1];
}

/**
 * 解析一段 ESM import/export 子句里从 external 引用的命名导出。
 * 不支持 namespace 导入（无法静态生成 shim），遇到即 fail-closed。
 * @param {string} clause
 * @param {string} id
 * @returns {{ names: string[]; usesDefault: boolean }}
 */
function parseImportClause(clause, id) {
  const names = [];
  let usesDefault = false;
  const trimmed = clause.trim();
  if (trimmed === '') return { names, usesDefault };
  const braceIndex = trimmed.indexOf('{');
  const head = braceIndex >= 0 ? trimmed.slice(0, braceIndex) : trimmed;
  for (const part of head.split(',').map((item) => item.trim()).filter(Boolean)) {
    if (part.startsWith('*')) {
      failBundle(`不支持从 ${id} 的 namespace 导入（无法静态生成 shim）`);
    }
    usesDefault = true;
  }
  if (braceIndex >= 0) {
    const closeIndex = trimmed.indexOf('}', braceIndex);
    const inner = trimmed.slice(braceIndex + 1, closeIndex >= 0 ? closeIndex : undefined);
    for (const part of inner.split(',').map((item) => item.trim()).filter(Boolean)) {
      const sourceName = part.split(/\s+as\s+/)[0].trim();
      if (sourceName === '') continue;
      if (sourceName === 'default') {
        usesDefault = true;
      } else if (IDENTIFIER_RE.test(sourceName)) {
        names.push(sourceName);
      } else {
        failBundle(`不支持从 ${id} 导入非标识符名称: ${sourceName}`);
      }
    }
  }
  return { names, usesDefault };
}

/**
 * 收集一段输出 chunk 中从两个 external 导入的导出名。
 * @param {string} code
 */
function analyzeExternalImports(code) {
  /** @type {Record<string, { names: Set<string>; usesDefault: boolean; matched: number }>} */
  const result = {};
  for (const shim of HOST_SHIMS) {
    result[shim.id] = { names: new Set(), usesDefault: false, matched: 0 };
  }
  const add = (id, parsed) => {
    const entry = result[id];
    entry.matched += 1;
    for (const name of parsed.names) entry.names.add(name);
    if (parsed.usesDefault) entry.usesDefault = true;
  };

  const fromRe = new RegExp(
    `\\b(?:import|export)(?![\\w$.])(?!\\s*\\()\\s*([^;'"]*?)\\s*from\\s*(["'])(${EXTERNAL_ID_PATTERN})\\2`,
    'g',
  );
  for (const match of code.matchAll(fromRe)) {
    add(match[3], parseImportClause(match[1], match[3]));
  }
  const sideEffectRe = new RegExp(
    `\\bimport\\s*(["'])(${EXTERNAL_ID_PATTERN})\\1`,
    'g',
  );
  for (const match of code.matchAll(sideEffectRe)) {
    add(match[2], { names: [], usesDefault: false });
  }
  const dynamicRe = new RegExp(
    `\\bimport\\s*\\(\\s*(["'\`])(${EXTERNAL_ID_PATTERN})\\1\\s*\\)`,
    'g',
  );
  for (const match of code.matchAll(dynamicRe)) {
    failBundle(`不支持动态 import('${match[2]}')（无法静态生成 shim）`);
  }
  return result;
}

/**
 * 把 chunk 中 external 的 bare specifier 重写为相对 shim 路径。
 * @param {string} code
 * @param {string} chunkFileName
 */
function rewriteExternalSpecifiers(code, chunkFileName) {
  let next = code;
  for (const shim of HOST_SHIMS) {
    const relative = path.posix.relative(path.posix.dirname(chunkFileName), shim.file);
    const specifier = relative.startsWith('.') ? relative : `./${relative}`;
    const idPattern = escapeRegExp(shim.id);
    const fromRe = new RegExp(`(\\bfrom\\s*)(["'])${idPattern}\\2`, 'g');
    next = next.replace(fromRe, (_all, prefix, quote) => `${prefix}${quote}${specifier}${quote}`);
    const sideEffectRe = new RegExp(`(\\bimport\\s*)(["'])${idPattern}\\2`, 'g');
    next = next.replace(
      sideEffectRe,
      (_all, prefix, quote) => `${prefix}${quote}${specifier}${quote}`,
    );
  }
  return next;
}

/**
 * 生成 host shim 源码。
 * @param {{ id: string; symbol: string }} shim
 * @param {{ names: Set<string>; usesDefault: boolean }} usage
 */
function renderShim(shim, usage) {
  const names = [...usage.names].sort();
  const required = usage.usesDefault ? [...names, 'default'] : names;
  const lines = [
    '// Generated by tools/gpl-renderers-builder/bundle.mjs. Do not edit by hand.',
    `// Host slot for ${shim.id}: host must set globalThis[Symbol.for('${shim.symbol}')] first.`,
    `const __host = globalThis[Symbol.for('${shim.symbol}')];`,
    "if (!__host || typeof __host !== 'object') {",
    `  throw new Error("vviewer GPL renderers: host slot Symbol.for('${shim.symbol}') is not set; set globalThis[Symbol.for('${shim.symbol}')] to the ${shim.id} module namespace before importing this package entry.");`,
    '}',
  ];
  if (required.length > 0) {
    lines.push(`for (const __name of ${JSON.stringify(required)}) {`);
    lines.push('  if (!(__name in __host)) {');
    lines.push(
      `    throw new Error(\`vviewer GPL renderers: host namespace ${shim.id} missing export "\${__name}"\`);`,
    );
    lines.push('  }');
    lines.push('}');
  }
  for (const name of names) {
    lines.push(`export const ${name} = __host.${name};`);
  }
  if (usage.usesDefault) {
    lines.push('export default __host.default;');
  }
  return `${lines.join('\n')}\n`;
}

/** @param {unknown} source */
function toBuffer(source) {
  if (typeof source === 'string') return Buffer.from(source, 'utf8');
  if (source instanceof Uint8Array) return Buffer.from(source);
  if (source instanceof ArrayBuffer) return Buffer.from(source);
  failBundle('Vite 输出 asset 的 source 类型不受支持');
}

/** @param {string} fileName */
function assertSafeFileName(fileName) {
  if (typeof fileName !== 'string' || fileName === '') {
    failBundle('Vite 输出缺少 fileName');
  }
  if (fileName.startsWith('/') || fileName.split('/').includes('..')) {
    failBundle(`Vite 输出 fileName 非法: ${fileName}`);
  }
}

/**
 * 构建两个渲染器入口并生成 host-core shim。
 *
 * 输出布局（相对 outDir）：
 *   dist/<entry>/index.js      入口（specs.entry 指定的 dist/<name>/index.js）
 *   dist/chunks/<name>-<hash>.js  动态 import 与共享 chunk
 *   dist/host-core.js           @file-viewer/core → 全局槽 shim
 *   dist/host-core-assets.js    @file-viewer/core/assets → 全局槽 shim
 *
 * @param {{
 *   outDir: string;
 *   specsJson: Record<string, any>;
 *   packageDirs: Record<string, string>;
 *   workDir: string;
 * }} options
 * @returns {Promise<{ chunks: string[] }>}
 */
export async function bundleRenderers({ outDir, specsJson, packageDirs, workDir }) {
  if (typeof outDir !== 'string' || outDir === '') failBundle('缺少 outDir');
  if (!isPlainObject(specsJson)) failBundle('缺少 specsJson');
  if (!isPlainObject(packageDirs)) failBundle('缺少 packageDirs');
  if (typeof workDir !== 'string' || workDir === '') failBundle('缺少 workDir');
  const kinds = Object.keys(specsJson);
  if (kinds.length === 0) failBundle('specsJson 不含任何渲染器 kind');

  const entriesDir = path.join(workDir, 'entries');
  fs.mkdirSync(entriesDir, { recursive: true });
  /** @type {Record<string, string>} */
  const input = {};
  for (const kind of kinds) {
    const spec = specsJson[kind];
    const upstream = UPSTREAM_PACKAGES[kind];
    if (!upstream) failBundle(`未知渲染器 kind: ${kind}`);
    if (!isPlainObject(spec)) failBundle(`specs.${kind} 必须为对象`);
    if (typeof spec.id !== 'string' || !RENDERER_ID_RE.test(spec.id)) {
      failBundle(`specs.${kind}.id 非法: ${String(spec.id)}`);
    }
    if (typeof spec.export !== 'string' || !IDENTIFIER_RE.test(spec.export)) {
      failBundle(`specs.${kind}.export 非法: ${String(spec.export)}`);
    }
    if (!Object.prototype.hasOwnProperty.call(packageDirs, upstream)) {
      failBundle(`packageDirs 缺少 ${upstream}`);
    }
    const entryName = entryNameOf(spec.entry, kind);
    if (Object.prototype.hasOwnProperty.call(input, entryName)) {
      failBundle(`specs entry 重名: ${entryName}`);
    }
    const entryFile = path.join(entriesDir, `${kind}.js`);
    fs.writeFileSync(
      entryFile,
      [
        `import mod from '${upstream}';`,
        'export const schemaVersion = 1;',
        `export const rendererId = '${spec.id}';`,
        `export const ${spec.export} = mod;`,
        '',
      ].join('\n'),
    );
    input[entryName] = entryFile;
  }

  const alias = buildAliases(packageDirs);
  const result = await viteBuild({
    configFile: false,
    root: workDir,
    publicDir: false,
    logLevel: 'warn',
    customLogger: {
      hasWarned: false,
      info() {},
      warn(message) {
        console.warn(message);
      },
      warnOnce(message) {
        console.warn(message);
      },
      error(message) {
        console.error(message);
      },
      clearScreen() {},
      hasErrorLogged() {
        return false;
      },
    },
    resolve: { alias },
    build: {
      write: false,
      minify: true,
      modulePreload: false,
      emptyOutDir: false,
      rollupOptions: {
        input,
        external: HOST_SHIMS.map((shim) => shim.id),
        preserveEntrySignatures: 'strict',
        output: {
          format: 'es',
          entryFileNames: '[name]/index.js',
          chunkFileNames: 'chunks/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  /** @type {Array<{ type: 'chunk'; fileName: string; code: string }>} */
  const chunkItems = [];
  /** @type {Array<{ fileName: string; source: Buffer }>} */
  const assetItems = [];
  for (const output of outputs) {
    if (!output || !Array.isArray(output.output)) {
      failBundle('Vite 构建未返回输出');
    }
    for (const item of output.output) {
      if (item.type === 'chunk') {
        if (typeof item.code !== 'string') failBundle(`chunk 缺少 code: ${item.fileName}`);
        chunkItems.push({ type: 'chunk', fileName: item.fileName, code: item.code });
      } else if (item.type === 'asset') {
        assertSafeFileName(item.fileName);
        if (/\.wasm$/i.test(item.fileName)) {
          failBundle(`Vite 输出含 wasm 资产（${item.fileName}），不得发射/内联 wasm`);
        }
        assetItems.push({ fileName: item.fileName, source: toBuffer(item.source) });
      }
    }
  }
  if (chunkItems.length === 0) failBundle('Vite 构建未产生任何 chunk');

  /** @type {Record<string, { names: Set<string>; usesDefault: boolean }>} */
  const usage = {};
  for (const shim of HOST_SHIMS) {
    usage[shim.id] = { names: new Set(), usesDefault: false };
  }
  for (const chunk of chunkItems) {
    assertSafeFileName(chunk.fileName);
    if (/data:application\/(?:wasm|octet-stream);base64,[A-Za-z0-9+/=]{16,}/i.test(chunk.code)) {
      failBundle(`chunk 内联了 wasm 数据（${chunk.fileName}）`);
    }
    const analyzed = analyzeExternalImports(chunk.code);
    for (const shim of HOST_SHIMS) {
      for (const name of analyzed[shim.id].names) usage[shim.id].names.add(name);
      if (analyzed[shim.id].usesDefault) usage[shim.id].usesDefault = true;
    }
    const rewritten = rewriteExternalSpecifiers(chunk.code, chunk.fileName);
    const remaining = analyzeExternalImports(rewritten);
    for (const shim of HOST_SHIMS) {
      if (remaining[shim.id].matched > 0) {
        failBundle(`external 重写后仍残留 ${shim.id} 导入: ${chunk.fileName}`);
      }
    }
    chunk.code = rewritten;
  }

  const distRoot = path.join(outDir, 'dist');
  fs.rmSync(distRoot, { recursive: true, force: true });
  fs.mkdirSync(distRoot, { recursive: true });
  const writeDistFile = (fileName, content) => {
    assertSafeFileName(fileName);
    const dest = path.resolve(distRoot, fileName);
    if (!dest.startsWith(distRoot + path.sep)) {
      failBundle(`输出路径越界: ${fileName}`);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
  };
  for (const asset of assetItems) writeDistFile(asset.fileName, asset.source);
  for (const shim of HOST_SHIMS) {
    writeDistFile(shim.file, renderShim(shim, usage[shim.id]));
  }
  for (const chunk of chunkItems) writeDistFile(chunk.fileName, chunk.code);

  return { chunks: chunkItems.map((chunk) => `dist/${chunk.fileName}`).sort() };
}

/**
 * 扫描 outDir 下运行态输出 JS（跳过 SOURCE / LICENSES / node_modules）中的
 * 相对静态/动态 import 与 `new URL('...', import.meta.url)`，返回缺失目标列表。
 * 每项格式为 `<相对 outDir 的文件> -> <引用目标>`；空数组表示通过。
 *
 * @param {string} outDir
 * @returns {string[]}
 */
export function checkRelativeRefs(outDir) {
  if (typeof outDir !== 'string' || outDir === '') {
    failBundle('checkRelativeRefs 缺少 outDir');
  }
  const root = path.resolve(outDir);
  if (!isDirectory(root)) failBundle(`checkRelativeRefs: outDir 不存在: ${outDir}`);
  const skippedRoots = new Set(['SOURCE', 'LICENSES', 'node_modules']);
  /** @type {Array<{ rel: string; abs: string }>} */
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (path.dirname(rel) === '.' && skippedRoots.has(entry.name)) continue;
        walk(abs);
      } else if (entry.isFile() && entry.name.endsWith('.js')) {
        files.push({ rel, abs });
      }
    }
  };
  walk(root);

  const missing = new Set();
  for (const file of files) {
    const code = fs.readFileSync(file.abs, 'utf8');
    const dir = path.dirname(file.abs);
    const checkTarget = (rawTarget, requireFile) => {
      if (typeof rawTarget !== 'string' || rawTarget === '') return;
      const target = rawTarget.split(/[?#]/)[0];
      if (target === '') return;
      const resolved = path.resolve(dir, target);
      let ok;
      try {
        ok = requireFile ? fs.statSync(resolved).isFile() : fs.existsSync(resolved);
      } catch {
        ok = false;
      }
      if (!ok) missing.add(`${file.rel} -> ${rawTarget}`);
    };

    const staticRe =
      /\b(?:import|export)(?![\w$.])(?!\s*\()\s*(?:[^;'"]*?\s*from\s*)?(["'])(\.[^"']*)\1/g;
    for (const match of code.matchAll(staticRe)) {
      checkTarget(match[2], true);
    }
    const dynamicRe = /\bimport\s*\(\s*(["'`])(\.[^"'`]*)\1\s*\)/g;
    for (const match of code.matchAll(dynamicRe)) {
      if (match[1] === '`' && match[2].includes('${')) continue;
      checkTarget(match[2], true);
    }
    const newUrlRe = /\bnew\s+URL\s*\(\s*(["'`])([^"'`]*)\1\s*,\s*import\.meta\.url\s*\)/g;
    for (const match of code.matchAll(newUrlRe)) {
      if (match[1] === '`' && match[2].includes('${')) continue;
      const raw = match[2];
      if (raw === '' || raw.startsWith('/')) continue;
      if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw)) continue;
      if (raw.startsWith('#')) continue;
      checkTarget(raw, false);
    }
  }
  return [...missing].sort();
}

/** @param {string} slice @param {string} kind */
function sliceSegments(slice, kind) {
  if (typeof slice !== 'string' || slice === '') {
    failBundle(`assets.${kind}.slice 必须为非空路径`);
  }
  if (slice.startsWith('/')) failBundle(`assets.${kind}.slice 非法路径: ${slice}`);
  const segments = slice.split('/').filter((segment) => segment !== '');
  if (segments.length === 0 || segments.includes('..')) {
    failBundle(`assets.${kind}.slice 非法路径: ${slice}`);
  }
  return segments;
}

/**
 * 按 assetsPackages[kind].slice 把解包资产包里的切片目录拷贝到
 * `${outDir}/assets/<slice>`（如 outDir/assets/viewer/wasm/cad/0.8.5/ 与
 * outDir/assets/viewer/wasm/model/）。不拷贝其他别名目录；slice 缺失即抛。
 *
 * @param {{
 *   outDir: string;
 *   assetsPackages: Record<string, { dir: string; slice: string[] }>;
 *   specsJson: Record<string, any>;
 * }} options
 */
export async function copyAssetSlice({ outDir, assetsPackages, specsJson }) {
  if (typeof outDir !== 'string' || outDir === '') failBundle('copyAssetSlice 缺少 outDir');
  if (!isPlainObject(assetsPackages)) failBundle('copyAssetSlice 缺少 assetsPackages');
  if (!isPlainObject(specsJson)) failBundle('copyAssetSlice 缺少 specsJson');
  const assetsRoot = path.join(outDir, 'assets');
  fs.rmSync(assetsRoot, { recursive: true, force: true });
  fs.mkdirSync(assetsRoot, { recursive: true });

  for (const kind of Object.keys(specsJson)) {
    const asset = assetsPackages[kind];
    if (!isPlainObject(asset)) failBundle(`copyAssetSlice 缺少 ${kind} 的 assets 包`);
    if (typeof asset.dir !== 'string' || !isDirectory(asset.dir)) {
      failBundle(`assets.${kind} 解包目录不存在: ${String(asset.dir)}`);
    }
    if (!Array.isArray(asset.slice) || asset.slice.length === 0) {
      failBundle(`assets.${kind}.slice 必须为非空数组`);
    }
    for (const slice of asset.slice) {
      const segments = sliceSegments(slice, kind);
      const source = path.join(asset.dir, ...segments);
      let stat;
      try {
        stat = fs.statSync(source);
      } catch {
        failBundle(`资产切片不存在: ${kind} ${slice} (${source})`);
      }
      const dest = path.join(assetsRoot, ...segments);
      if (stat.isDirectory()) {
        fs.cpSync(source, dest, { recursive: true });
      } else if (stat.isFile()) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(source, dest);
      } else {
        failBundle(`资产切片类型不受支持: ${kind} ${slice}`);
      }
    }
  }
}
