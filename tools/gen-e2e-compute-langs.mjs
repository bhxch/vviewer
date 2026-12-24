#!/usr/bin/env node
// tools/gen-e2e-compute-langs.mjs — 导出「本次构建实际生效的 compute 语言集」。
//
// 为什么需要（2026-11 CI 首跑取证；Task 7 起高亮计算迁入 grammar-lib 动态库）：
// 服务端 /api/health 的 computeLanguages 宣告集 = **grammar 动态库实际注册**的可
// 高亮语言集，两道收窄各有依据：
//   ① grammar-lib/build.rs：core manifest（server/grammars-core-manifest.json，仅
//      class=core 子集）条目中**源树缺失**者跳过（partial 构建，CI 只 fetch 17 语
//      源树 → 只编译 17 语；2026-11-27 起含 djot——BUG-33 e2e 回归守卫所需，见
//      ci.yml e2e-prep 补源树步注释）；
//   ② grammar-lib/src/queries.rs：**缺 highlights.scm 资产**者剔除（上游 helix 删了
//      部分语言的 queries 目录）。
// 而 e2e-server 侧的断言原本取 server/grammars-manifest.json 的「有查询资产」条目数
// （全量 301 语 → 284 条）——该口径只在**全量构建**下成立：CI 的服务端二进制是
// 17 语 partial 构建，manifest 又**刻意不下发**（e2e-prep 的 e2e-repo-tree 说明），
// 故 CI 侧该期望恒为 null、断言退化为「长度 > 0」（恒不执行真断言）。
//
// 本脚本按 grammar-lib build.rs + queries.rs 的**同款判据**算出「本次构建实际生效集」，
// 由 e2e-prep 在 cargo build（含 grammar-lib cdylib）后导出、随 artifact 下发给
// e2e-server job 断言；本地跑 e2e-server 时同一脚本算出期望值（构建输入口径，与 CI
// 同源）。
//
// 用法：
//   node tools/gen-e2e-compute-langs.mjs                 # JSON 打到 stdout
//   node tools/gen-e2e-compute-langs.mjs --out <file>     # 同时写文件
//   node tools/gen-e2e-compute-langs.mjs --check <file>   # 校验文件内容与现算一致
// 退出码：0 成功；2 输入缺失（core manifest 不在位——本地降级面，CI 侧应视为构建面破损）
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

/**
 * manifest：grammar-lib build.rs 的编译期输入（gen-licenses 产出的 core 子集，
 * 构建源头化后不入库；缺失须先跑 gen-licenses——其前置是全量 manifest）
 */
const manifestPath = path.join(repoRoot, 'server', 'grammars-core-manifest.json');
/** grammar 源树根：与 grammar-lib/build.rs 的 sources_root 构造逐字一致（server 锚点） */
const sourcesRoot = path.resolve(
  path.join(repoRoot, 'server', 'grammar-lib'),
  '..',
  process.env.VV_GRAMMAR_SOURCES ?? '../tools/grammar-builder/out/grammars'
);
/** 查询三件套资产根：grammar-lib/build.rs 的 copy_queries 输入（queries/<dir>/highlights.scm） */
const queriesRoot = path.join(repoRoot, 'packages', 'vviewer-highlight', 'assets', 'queries');

/**
 * 判据（与 grammar-lib build.rs / queries.rs 同款）：
 * - 已编译：`<sources>/<dir>[/<subpath>]/src/parser.c` 存在；
 * - 已注册：`<queries>/<dir>/highlights.scm` 存在且 trim 后非空。
 */
function computeEffectiveLanguages() {
  if (!existsSync(manifestPath)) {
    return {
      error:
        `core manifest 不存在：${manifestPath}\n` +
        '先跑 node tools/grammar-builder/gen-licenses.mjs（需先 pnpm gen:sources 生成全量 manifest）'
    };
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const entries = Array.isArray(manifest?.grammars) ? manifest.grammars : [];
  const built = [];
  const registered = [];
  for (const e of entries) {
    const rel = e.subpath ? `${e.dir}/${e.subpath}` : e.dir;
    const parser = path.join(sourcesRoot, rel, 'src', 'parser.c');
    if (!existsSync(parser)) continue;
    built.push(e.name);
    const highlights = path.join(queriesRoot, e.dir, 'highlights.scm');
    if (!existsSync(highlights)) continue;
    if (readFileSync(highlights, 'utf8').trim().length === 0) continue;
    registered.push(e.name);
  }
  return {
    counts: { manifest: entries.length, built: built.length, registered: registered.length },
    languages: registered.sort()
  };
}

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const checkIndex = args.indexOf('--check');
const outPath = outIndex >= 0 ? args[outIndex + 1] : null;
const checkPath = checkIndex >= 0 ? args[checkIndex + 1] : null;

const result = computeEffectiveLanguages();
if (result.error) {
  console.error(`[gen-e2e-compute-langs] ${result.error}`);
  process.exit(2);
}

const payload = {
  note: '本次构建实际生效的 compute 语言集（grammar-lib build.rs 已编译 ∩ queries.rs 已注册，core manifest 口径）',
  generatedAt: new Date().toISOString(),
  sources: {
    manifest: path.relative(repoRoot, manifestPath),
    sourcesRoot: path.relative(repoRoot, sourcesRoot),
    queriesRoot: path.relative(repoRoot, queriesRoot)
  },
  counts: result.counts,
  languages: result.languages
};

if (checkPath) {
  if (!existsSync(checkPath)) {
    console.error(`[gen-e2e-compute-langs] 校验目标不存在：${checkPath}`);
    process.exit(3);
  }
  const prev = JSON.parse(readFileSync(checkPath, 'utf8'));
  const same = JSON.stringify(prev.languages ?? []) === JSON.stringify(payload.languages);
  console.log(
    `[gen-e2e-compute-langs] 校验 ${checkPath}：${same ? '一致' : '不一致'}（现算 ${payload.languages.length} 条 / 文件 ${(prev.languages ?? []).length} 条）`
  );
  if (!same) {
    console.error('[gen-e2e-compute-langs] 语言集不一致——构建输入与下发清单已漂移');
    process.exit(4);
  }
} else {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

if (outPath) {
  mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
  console.error(`[gen-e2e-compute-langs] 已写出 ${outPath}（${payload.languages.length} 条语言）`);
}
