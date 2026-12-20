#!/usr/bin/env node
// tools/check-tools-typecheck.mjs — tools/ 纳入类型检查面的守卫（收口档 B-5）。
//
// 背景：仓库 typecheck 门禁此前只跑 packages/* + apps/vscode + apps/web，
// **不覆盖 tools/**——tools/ 下的类型缺陷永远不会被发现。已实证的一例：
// tools/grammar-builder/test/build.test.ts 的 `selection: string[]` 与
// tools/grammar-builder/build.mjs 的 `selection?: string` 类型不匹配
// （**改动前就存在**）——正因为 tools/ 不在类型面内，这类问题无从暴露。
//
// 本守卫把 tools/ 纳入类型检查面（tools/tsconfig.json 独立工程），并按**基线快照**
// 豁免**既有**类型错误：基线内的条目只报告不判红，**基线外的新增即红**。
// 基线是快照不是白名单：既有条目被修掉（错误消失）只提示不判红——本工具的职责
// 是「**新的**类型问题不再逃逸」，不是一次性清偿历史债（历史债清单见
// .superpowers/sdd/2026-12-01-dependency-upgrade-batch/closeout-report.md，
// 交控制器裁决）。
//
// 与 tools/e2e-scenario-id-guard 的同款纪律：基线是**快照**而非永久豁免。
//
// 基线键：`文件相对路径 :: 错误码` → 该组合的**错误条数**。用「条数」而非
// 「行号 + 全文」是刻意的：源码改动会让行号漂移（同一问题换行即误报新增），
// 而错误条数在同一问题被修掉时会下降（不判红）、被引入时会上升（判红）。
//
// 用法：
//   node tools/check-tools-typecheck.mjs check          # 校验（CI 侧；默认 check）
//   node tools/check-tools-typecheck.mjs baseline       # 重采基线并写 baseline.json
//   node tools/check-tools-typecheck.mjs baseline --dry # 只打印，不写文件
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

/** 被检查的 tsconfig 工程（tools/ 独立工程，见该文件内的口径注释） */
const PROJECT = path.join(here, 'tsconfig.json');

/** 基线文件名（落在工具同名目录下，随库入库——与 e2e-scenario-id-guard 同款） */
const BASELINE_FILE = 'baseline.json';

/** 基线目录（tools/check-tools-typecheck/） */
const BASELINE_DIR = path.join(here, 'check-tools-typecheck');

/** tsc 入口：优先用仓内 TS 7.1 原生入口（@typescript/native 别名，方案 A——与主 typecheck
 * 链同版；pnpm 脚本的 node_modules/.bin 不在直接 spawn 时的 PATH 里），再回落仓库
 * devDependency 的 classic typescript，最后 PATH 上的 tsc。 */
function resolveTsc() {
  for (const rel of ['node_modules/@typescript/native/bin/tsc', 'node_modules/typescript/bin/tsc']) {
    const local = path.join(repoRoot, rel);
    if (existsSync(local)) return { cmd: process.execPath, args: [local] };
  }
  return { cmd: 'tsc', args: [] };
}

/**
 * 跑 tsc 并解析错误。
 * 返回 { code, errors: Map<`file :: code`, {count, samples: string[]}> }。
 *
 * tsc 的诊断首行形态：`path/file.ts(12,34): error TS2532: <消息>`，
 * 其后是缩进的续行（多行消息的类型细节）——只取首行（位置 + 码 + 消息），
 * 续行不参与解析（它们不是独立的诊断条目）。
 */
export function parseTscOutput(stdout) {
  const errors = new Map();
  const re = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
  for (const line of stdout.split(/\r?\n/)) {
    const m = re.exec(line);
    if (!m) continue;
    const file = path.relative(repoRoot, path.resolve(repoRoot, m[1])).split(path.sep).join('/');
    const key = `${file} :: ${m[4]}`;
    const entry = errors.get(key) ?? { count: 0, samples: [] };
    entry.count += 1;
    // 每个键留一条样例消息（给人看的定位信息），超 3 条不再留
    if (entry.samples.length < 3) {
      entry.samples.push(`${file}(${m[2]},${m[3]}): ${m[4]}: ${m[5]}`);
    }
    errors.set(key, entry);
  }
  return errors;
}

/** 跑 tsc（工程 = tools/tsconfig.json），返回 { code, errors }。 */
export function runTsc() {
  const tsc = resolveTsc();
  const res = spawnSync(tsc.cmd, [...tsc.args, '-p', PROJECT, '--noEmit', '--pretty', 'false'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  if (res.error) {
    console.error(`[check-tools-typecheck] tsc 启动失败：${res.error.message}`);
    process.exit(1);
  }
  return { code: res.status ?? 1, errors: parseTscOutput(res.stdout ?? ''), stdout: res.stdout ?? '' };
}

/** 读基线（不存在即空基线——首次接入时「全部算新增」，由 baseline 子命令生成）。 */
export function readBaseline() {
  const file = path.join(BASELINE_DIR, BASELINE_FILE);
  if (!existsSync(file)) return { entries: {} };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return { entries: parsed.entries ?? {} };
  } catch (e) {
    console.error(`[check-tools-typecheck] 基线文件损坏（${file}）：${e.message}`);
    process.exit(1);
  }
}

/** 写基线（键排序，保证 diff 稳定）。 */
export function writeBaseline(errors) {
  const entries = {};
  for (const key of [...errors.keys()].sort()) {
    entries[key] = { count: errors.get(key).count };
  }
  mkdirSync(BASELINE_DIR, { recursive: true });
  const file = path.join(BASELINE_DIR, BASELINE_FILE);
  writeFileSync(
    file,
    JSON.stringify(
      {
        // 口径注释（随基线入库，防「键的含义」随时间失忆）
        _comment:
          'tools/ 类型检查的既有错误基线快照。键 = `文件相对路径 :: 错误码`，值 = 该组合的错误条数。' +
          '基线内条目只报告不判红；基线外的新增（或同键条数上升）即红。' +
          '既有错误**不在**收口批次内清偿——清单与裁决见批次 closeout-report.md。' +
          '重采：node tools/check-tools-typecheck.mjs baseline',
        project: 'tools/tsconfig.json',
        entries
      },
      null,
      2
    ) + '\n'
  );
  return file;
}

/** 比对：返回 { newErrors: string[], resolved: string[] }。 */
export function diffAgainstBaseline(errors, baselineEntries) {
  const newErrors = [];
  for (const [key, entry] of errors) {
    const known = baselineEntries[key];
    if (!known) {
      newErrors.push(`${key}（新增，共 ${entry.count} 条）\n    ${entry.samples[0] ?? ''}`);
    } else if (entry.count > known.count) {
      newErrors.push(
        `${key}（条数上升：${known.count} → ${entry.count}）\n    ${entry.samples[0] ?? ''}`
      );
    }
  }
  const resolved = [];
  for (const [key, known] of Object.entries(baselineEntries)) {
    if (!errors.has(key)) resolved.push(`${key}（基线内 ${known.count} 条，已消失）`);
  }
  return { newErrors, resolved };
}

const mode = process.argv[2] ?? 'check';

if (mode === 'baseline') {
  const dry = process.argv.includes('--dry');
  const { errors } = runTsc();
  const total = [...errors.values()].reduce((s, e) => s + e.count, 0);
  console.log(`[check-tools-typecheck] 采基线：${errors.size} 个键 / ${total} 条错误`);
  if (dry) {
    for (const [key, entry] of [...errors.entries()].sort()) {
      console.log(`  ${key} ×${entry.count}`);
    }
    process.exit(0);
  }
  const file = writeBaseline(errors);
  console.log(`[check-tools-typecheck] 基线已写入 ${path.relative(repoRoot, file)}`);
  process.exit(0);
}

if (mode !== 'check') {
  console.error(`[check-tools-typecheck] 未知子命令：${mode}（用法：check | baseline）`);
  process.exit(1);
}

// ---- check 态 ----
const { errors } = runTsc();
const baselineEntries = readBaseline().entries;
const { newErrors, resolved } = diffAgainstBaseline(errors, baselineEntries);
const total = [...errors.values()].reduce((s, e) => s + e.count, 0);
const baselineTotal = Object.values(baselineEntries).reduce((s, e) => s + (e.count ?? 0), 0);

console.log(
  `[check-tools-typecheck] tools/ 类型检查：${errors.size} 个键 / ${total} 条错误（基线 ${Object.keys(baselineEntries).length} 键 / ${baselineTotal} 条）`
);
for (const r of resolved) console.log(`  ✓ 已消解：${r}`);
if (newErrors.length) {
  console.error(`[check-tools-typecheck] ✗ 基线外新增 ${newErrors.length} 项类型错误（tools/ 纳入类型面后新增的问题即红）：`);
  for (const e of newErrors) console.error(`  ✗ ${e}`);
  console.error('处置：修掉新增项；若确属既有问题的**形态变化**，重采基线并在提交里说明。');
  process.exit(1);
}
console.log('[check-tools-typecheck] ✓ 基线外零新增类型错误');
