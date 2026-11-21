#!/usr/bin/env node
// tools/e2e-scenario-id-guard.mjs — e2e 场景编号唯一性守卫（spec 2026-11-20 §11.4 ① M15）。
//
// 背景：e2e 场景号（SHELL-01 / SRV-05 / UFB-01a …）是缺陷修复的验收锚，也是域文档
// （docs/e2e/*.md）的编号来源。既有状态是**同一编号散落多个 spec 文件**（GIT-01~06 双域；
// CMP-02/03 与 SRV-05/06/07/10 在 describe 标题与 test 标题两侧各挂一份），人工无法判定
// 「这是同一场景的域内复用还是真重复」。本守卫把「新增重复即红」变成机器判定：
//
//   ① 抽取面：**整文件扫描** spec 源码，取 test() / it() / test.describe() / describe() 调用点
//      之后的**第一个字符串字面量**（允许跨行——仓内 t-pwa.spec.ts:383-384 的 test.fixme(
//      标题在下一行，行级正则会把它漏成盲区）；动态模板标题（`${...}` 插值）跳过。
//   ② id 语法：标题开头的「段-段-…-数字」形态（2 段起；段为大写字母数字，末段为数字 +
//      可选尾随字母——UFB-01a 与 UFB-01b 是两个场景，见 docs/e2e/README.md §2.1）。子情形段
//      （/缓存热、/2、/BUG-12）不并入 id（同一场景的另一条断言，不是新场景号）。
//      两处对计划书「2 或 3 段 / 全大写段」的口径放宽（均据仓内实况，冲突集合不变）：
//      · **段数不设上限**——仓内存在四段形态（apps/web/e2e/b-save-as-2.spec.ts 的
//        SAV-CONF-EQ-01 / SAV-CONF-EQ-CTRL-01 等 21 处，见 docs/e2e/README.md §2.1
//        「另存为管线」行的编号清单），按 3 段封顶会让这族编号整体失明；
//      · **允许单个小写前缀字母**——移动端命名段 mLZ-01~06（b-layout-zen.spec.ts）、
//        mTOC-01~03（b-shell-toc.spec.ts）是真实场景号（docs/e2e/README.md §2.1
//        「壳层目录视图」行），但纯小写段（文件名形态的 describe 标题 b-save-as-2 等）
//        仍不入 id。
//   ③ 冲突判据：**同一个 id 出现在 ≥2 个不同 spec 文件**（同文件多次出现是域内子情形系列，
//      合法，如 MMX-03 与 MMX-03/DAV）。describe 标题与 test 标题归并进同一「id → 文件集合」。
//   ④ 基线：既有跨文件重号落 baseline.json 快照（baseline 态自动采集，不硬编进脚本）；
//      check 态判据是「**除基线快照内条目外零新增冲突**」——基线外的任何跨文件重号即红。
//      基线是快照不是白名单：条目消解（冲突被修掉）只提示不判红，重采基线即可。
//
// 用法：
//   node tools/e2e-scenario-id-guard.mjs baseline <outDir>    # 采集并写 <outDir>/baseline.json
//   node tools/e2e-scenario-id-guard.mjs check [baselineDir]   # 与基线快照比对（无子命令时默认 check）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

/** 扫描面：web 侧两套 e2e spec 目录（apps/vscode/e2e 是独立 config 的独立命名段 VSW-，不入本面） */
export const SCAN_ROOTS = ['apps/web/e2e', 'apps/web/e2e-server'];

/** 基线文件名（落在工具同名目录下，随库入库） */
export const BASELINE_FILE = 'baseline.json';

/** 基线目录默认值：tools/e2e-scenario-id-guard/（与脚本同名的数据目录） */
export const DEFAULT_BASELINE_DIR = path.join(here, 'e2e-scenario-id-guard');

/**
 * 调用点 + 标题字面量：test() / it() / describe() 及其修饰形态
 * （test.fixme / test.skip / test.only / test.step / test.describe.serial …）。
 * 标题字面量允许跨行（`\s*` 含换行）；引号内容按「转义优先」截取（`\\.`），
 * 避免双引号标题里的撇号（t-srv.spec.ts:458 的 "…--cors-origin '*'…"）截断。
 */
const CALL_RE =
  /\b(?:test|it|describe)\b(?:\s*\.\s*[A-Za-z][A-Za-z0-9]*)*\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

/** id 候选 token：标题开头的「字母数字-连字符串」 */
const ID_TOKEN_RE = /^([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*)/;

/** id 的非末段：大写字母数字（允许单个小写前缀字母——移动端命名段 mLZ / mTOC，见 docs/e2e/README.md §2.1） */
const ID_SEGMENT_RE = /^(?:[a-z])?[A-Z][A-Z0-9]*$/;

/** id 的末段：数字 + 可选尾随字母（UFB-01a / UFB-02b） */
const ID_TAIL_RE = /^\d+[a-z]?$/;

/**
 * 从标题取场景编号；非场景号标题（普通描述、文件名形态的 describe 标题等）返回 null。
 * 子情形段（/缓存热、/2、/BUG-12）不并入 id——它指同一场景的另一条断言。
 */
export function extractScenarioId(title) {
  if (typeof title !== 'string') return null;
  const m = ID_TOKEN_RE.exec(title);
  if (!m) return null;
  const segments = m[1].split('-');
  if (segments.length < 2) return null;
  if (!ID_TAIL_RE.test(segments[segments.length - 1])) return null;
  for (const seg of segments.slice(0, -1)) {
    if (!ID_SEGMENT_RE.test(seg)) return null;
  }
  return m[1];
}

/**
 * 从一份 spec 源码文本抽取全部场景编号（describe 标题与 test 标题一并抽取）。
 * 动态模板标题（带 `${}` 插值）跳过——编号在运行期才成形，不参与编号守恒。
 */
export function extractScenarioIds(source) {
  const ids = [];
  for (const m of String(source).matchAll(CALL_RE)) {
    const quote = m[1];
    const title = m[2];
    if (quote === '`' && title.includes('${')) continue;
    const id = extractScenarioId(title);
    if (id) ids.push(id);
  }
  return ids;
}

/** 扫描面内的 spec 文件（仓库相对路径，升序） */
export function listSpecFiles(root = repoRoot, roots = SCAN_ROOTS) {
  const files = [];
  for (const rel of roots) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.spec.ts')) files.push(path.join(rel, entry.name));
    }
  }
  return files.sort();
}

/** 采集「id → 出现该 id 的 spec 文件集合」索引 */
export function collectScenarioIndex(root = repoRoot, roots = SCAN_ROOTS) {
  const index = new Map();
  for (const rel of listSpecFiles(root, roots)) {
    const source = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const id of extractScenarioIds(source)) {
      if (!index.has(id)) index.set(id, new Set());
      index.get(id).add(rel);
    }
  }
  return index;
}

/** 跨文件同 id 即冲突（同文件多次出现不判——那是域内子情形系列） */
export function findCrossFileDuplicates(index) {
  const out = [];
  for (const [id, files] of index) {
    if (files.size >= 2) out.push({ id, files: [...files].sort() });
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  return out;
}

/** 基线快照（确定性输出：键升序、文件列表升序——重采后应与落库文件逐字一致） */
export function buildBaseline(duplicates, roots = SCAN_ROOTS) {
  const conflicts = {};
  for (const { id, files } of [...duplicates].sort((a, b) => a.id.localeCompare(b.id))) {
    conflicts[id] = [...files].sort();
  }
  return { scanRoots: [...roots], conflicts };
}

/**
 * 与基线快照比对：
 *   added  = 基线外的新增跨文件重号（含「基线条目内又多出第三个文件」）→ 判红
 *   drifted = 基线条目与现状不符（冲突已消解 / 文件集变化）→ 只提示不判红
 */
export function compareWithBaseline(duplicates, baseline) {
  const base = baseline?.conflicts ?? {};
  const added = [];
  const drifted = [];
  for (const dup of duplicates) {
    const known = Array.isArray(base[dup.id]) ? base[dup.id] : null;
    if (!known) {
      added.push({ id: dup.id, files: dup.files, newFiles: dup.files });
      continue;
    }
    const knownSet = new Set(known);
    const newFiles = dup.files.filter((f) => !knownSet.has(f));
    if (newFiles.length > 0) added.push({ id: dup.id, files: dup.files, newFiles });
  }
  const addedIds = new Set(added.map((a) => a.id));
  for (const id of Object.keys(base).sort()) {
    if (addedIds.has(id)) continue; // 已判红，不再重复提示漂移
    const current = duplicates.find((d) => d.id === id);
    if (!current) {
      drifted.push({ id, reason: 'resolved', baselineFiles: base[id] });
    } else if (
      current.files.length !== base[id].length ||
      current.files.some((f, i) => f !== base[id][i])
    ) {
      drifted.push({ id, reason: 'changed', baselineFiles: base[id], files: current.files });
    }
  }
  return { added, drifted };
}

function baselineCmd(argv) {
  const outDir = argv[0];
  if (!outDir) throw new Error('用法：e2e-scenario-id-guard.mjs baseline <outDir>');
  const duplicates = findCrossFileDuplicates(collectScenarioIndex(repoRoot));
  const outFile = path.join(path.resolve(repoRoot, outDir), BASELINE_FILE);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(buildBaseline(duplicates), null, 2)}\n`);
  console.log(
    `[e2e-scenario-id-guard] 基线采集：跨文件重号 ${duplicates.length} 条 → ${outFile}`
  );
  return 0;
}

function checkCmd(argv) {
  const baseDir = argv[0] ? path.resolve(repoRoot, argv[0]) : DEFAULT_BASELINE_DIR;
  const baseFile = path.join(baseDir, BASELINE_FILE);
  if (!fs.existsSync(baseFile)) {
    throw new Error(`基线快照缺失：${baseFile}（先跑 baseline 态采集）`);
  }
  const baseline = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
  const duplicates = findCrossFileDuplicates(collectScenarioIndex(repoRoot));
  const { added, drifted } = compareWithBaseline(duplicates, baseline);
  for (const d of drifted) {
    console.warn(
      `[e2e-scenario-id-guard] 提示：基线条目 ${d.id} 与现状不符（${d.reason === 'resolved' ? '冲突已消解' : '文件集变化'}）` +
        `——重采基线可消除：node tools/e2e-scenario-id-guard.mjs baseline ${path.relative(repoRoot, baseDir) || '.'}`
    );
  }
  if (added.length > 0) {
    console.error(
      `[e2e-scenario-id-guard] 基线外的新增跨文件重号 ${added.length} 条：`
    );
    for (const a of added) {
      console.error(`  · ${a.id} → ${a.files.join(' × ')}`);
      if (a.newFiles.length < a.files.length) {
        console.error(`    新增文件：${a.newFiles.join(' × ')}（基线条目未含此文件）`);
      }
    }
    console.error(
      '[e2e-scenario-id-guard] 场景编号须跨 spec 文件唯一：新场景另起编号段，' +
        '确属既有冲突的续用请重采基线（node tools/e2e-scenario-id-guard.mjs baseline tools/e2e-scenario-id-guard）'
    );
    return 1;
  }
  console.log(
    `[e2e-scenario-id-guard] 场景编号唯一性守卫通过：当前跨文件重号 ${duplicates.length} 条，` +
      `基线快照外零新增冲突（基线：${baseFile}）`
  );
  return 0;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  try {
    if (cmd === 'baseline') return baselineCmd(rest);
    if (cmd === 'check' || cmd === undefined) return checkCmd(rest);
    console.error(
      '用法：e2e-scenario-id-guard.mjs baseline <outDir> | check [baselineDir]'
    );
    return 2;
  } catch (err) {
    console.error(`[e2e-scenario-id-guard] ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

// 仅在被直接执行时跑 main（导出面供单测消费——顶层无条件执行 main 会让导入即触发
// CLI 分支并改写 process.exitCode，单测无法导入该模块）
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
