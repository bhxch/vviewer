#!/usr/bin/env node
// merge-rust-licenses.mjs — 将 cargo metadata + license-bundle 产出的 Rust 许可全文
// （rust-licenses/{rust/,manifest.json}）并入既有分发产物 licenses/ 目录（spec §5.5 C / Task 17）。
//
// 用途：
// - desktop 构建：并入 apps/web/build/licenses（Tauri resources 随安装包分发）；
// - offline server 包：并入 offline-stage/LICENSES（tar 随包分发）；
// - standalone rust 许可资产直接打包 rust/ + manifest.json（无需并入）。
// 行为：替换目标 rust/ 子树（幂等清理旧 rust）；合并 manifest.json 的 rust 段并保留既有
// js 段（不丢 web/vscode 的 JS 运行时许可清单）。缺 rust/manifest 或 rust 为空 fail-fast。
//
// CLI：node tools/release-assets/merge-rust-licenses.mjs \
//        --rust-dir <rust-licenses 目录> --target-licenses <licenses 目录>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function fail(msg) {
  throw new Error(`[merge-rust-licenses] ${msg}`);
}

/** 递归列文件（普通文件；符号链接按目标文件计） */
function listFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p));
    else if (e.isFile()) out.push(p);
    else if (e.isSymbolicLink()) {
      try {
        const st = fs.statSync(p);
        if (st.isFile()) out.push(p);
        else if (st.isDirectory()) out.push(...listFiles(p));
      } catch {
        /* 断链不计 */
      }
    }
  }
  return out;
}

/**
 * @param {{ rustLicensesDir: string, targetLicensesDir: string }} options
 * @returns {{ rustEntries: number, manifestPath: string }}
 */
export function mergeRustLicenses({ rustLicensesDir, targetLicensesDir }) {
  const rustRoot = path.resolve(rustLicensesDir ?? '');
  const targetRoot = path.resolve(targetLicensesDir ?? '');
  if (!fs.existsSync(rustRoot) || !fs.statSync(rustRoot).isDirectory()) {
    fail(`rust 许可源目录缺失：${rustRoot}`);
  }
  const rustManifestPath = path.join(rustRoot, 'manifest.json');
  if (!fs.existsSync(rustManifestPath) || !fs.statSync(rustManifestPath).isFile()) {
    fail(`rust 许可 manifest 缺失：${rustManifestPath}`);
  }
  let rustManifest;
  try {
    rustManifest = JSON.parse(fs.readFileSync(rustManifestPath, 'utf8'));
  } catch (err) {
    fail(`rust 许可 manifest JSON 非法：${rustManifestPath}（${err instanceof Error ? err.message : String(err)}）`);
  }
  if (!Array.isArray(rustManifest?.rust) || rustManifest.rust.length === 0) {
    fail(`rust 许可 manifest 的 rust 段为空或缺失：${rustManifestPath}`);
  }
  const rustSubdir = path.join(rustRoot, 'rust');
  const rustFiles = listFiles(rustSubdir);
  if (rustFiles.length === 0) fail(`rust 许可目录缺失或为空：${rustSubdir}`);

  fs.mkdirSync(targetRoot, { recursive: true });
  const targetRust = path.join(targetRoot, 'rust');
  fs.rmSync(targetRust, { recursive: true, force: true });
  fs.cpSync(rustSubdir, targetRust, { recursive: true, force: true });

  const manifestPath = path.join(targetRoot, 'manifest.json');
  /** @type {{ schemaVersion?: number, js?: unknown[], rust?: unknown[], [k: string]: unknown }} */
  let base = { schemaVersion: 1, js: [], rust: [] };
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        fail(`目标 licenses manifest 结构非法：${manifestPath}`);
      }
      base = parsed;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('[merge-rust-licenses]')) throw err;
      fail(`目标 licenses manifest JSON 非法：${manifestPath}（${err instanceof Error ? err.message : String(err)}）`);
    }
  }
  const merged = {
    ...base,
    schemaVersion: base.schemaVersion ?? 1,
    js: Array.isArray(base.js) ? base.js : [],
    rust: rustManifest.rust
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(merged, null, 2)}\n`);
  return { rustEntries: rustManifest.rust.length, manifestPath };
}

/** 解析 CLI 参数 */
export function parseMergeRustArgs(argv = []) {
  const opts = { rustDir: null, targetLicensesDir: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--rust-dir' || arg === '--target-licenses') {
      const value = argv[i + 1];
      if (value === undefined) fail(`${arg} 缺少参数值`);
      i += 1;
      if (arg === '--rust-dir') opts.rustDir = value;
      else opts.targetLicensesDir = value;
      continue;
    }
    if (arg.startsWith('--rust-dir=')) {
      opts.rustDir = arg.slice('--rust-dir='.length);
      continue;
    }
    if (arg.startsWith('--target-licenses=')) {
      opts.targetLicensesDir = arg.slice('--target-licenses='.length);
      continue;
    }
    fail(`未知参数：${arg}`);
  }
  if (!opts.help) {
    if (!opts.rustDir) fail('缺少 --rust-dir <dir>');
    if (!opts.targetLicensesDir) fail('缺少 --target-licenses <dir>');
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseMergeRustArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(
        '用法：node tools/release-assets/merge-rust-licenses.mjs --rust-dir <rust-licenses> --target-licenses <licenses>'
      );
    } else {
      const r = mergeRustLicenses({ rustLicensesDir: opts.rustDir, targetLicensesDir: opts.targetLicensesDir });
      console.log(`[merge-rust-licenses] 已并入 ${r.rustEntries} 个 Rust crate 许可 -> ${r.manifestPath}`);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
