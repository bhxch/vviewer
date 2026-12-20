#!/usr/bin/env node
// tools/e2e-shard-plan.mjs — e2e 分片均衡计划（2026-12-20）：
// Playwright 内置 --shard 按文件数量均分（112 文件 / 16 片 = 7 文件），但各 spec
// 文件用例数/时长差异极大（1~51 用例）——16 片实测单片 19 vs 115 用例（最大负载
// 约为均值 1.7×）。本工具按**权重**（实测/估计时长，缺省由 --list 用例数×1.5 秒
// 给定）做 LPT 贪心装箱，把 spec 文件分入 N 个 bucket，保证文件覆盖全覆盖且负载
// 均衡；prep-list 生成 plan 随基线 artifact 下发，分片侧按 plan 取本 bucket 的
// spec 文件路径直接跑（不再用 --shard）。清单守恒（Σ分片==全量）仍由
// e2e-list-guard.mjs 按 bucket 实采 --list 计数断言。
//
// 用法：
//   node tools/e2e-shard-plan.mjs plan --shards=16 --list=<full-list.txt> --out=<plan.json> [--weights=<json>]
//   node tools/e2e-shard-plan.mjs files <plan.json> <shard|i/N>   # 输出 e2e/<file>（每行一个）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 从 `playwright test --list --project=chromium` 输出统计每个 spec 文件的用例数 */
export function parseFileCounts(listText) {
  const counts = new Map();
  for (const line of listText.split('\n')) {
    // 形如：  [chromium] › b-a11y-axe.spec.ts:214:16 › some title
    const m = /^\s*\[[^\]]+\]\s+›\s+([^:]+\.spec\.ts):\d+:\d+\s+›/.exec(line);
    if (!m) continue;
    counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  return counts;
}

/** LPT 贪心装箱：按权重降序逐个放入当前负载最小的 bucket（确定性 tie-break） */
/**
 * @typedef {{ files: string[], weight: number }} ShardBucket
 */
/**
 * @param {Array<{ file: string, weight: number }>} entries
 * @param {number} shardCount
 * @returns {{ shardCount: number, shards: Record<string, ShardBucket> }}
 */
export function planShards(entries, shardCount) {
  const buckets = Array.from({ length: shardCount }, () => ({ files: [], weight: 0 }));
  const sorted = [...entries].sort((a, b) => b.weight - a.weight || a.file.localeCompare(b.file));
  for (const e of sorted) {
    let best = 0;
    for (let i = 1; i < buckets.length; i += 1) {
      if (buckets[i].weight < buckets[best].weight) best = i;
    }
    buckets[best].files.push(e.file);
    buckets[best].weight += e.weight;
  }
  /** @type {Record<string, ShardBucket>} */
  const shards = {};
  buckets.forEach((b, i) => {
    shards[String(i + 1)] = { files: b.files.sort(), weight: Math.round(b.weight * 10) / 10 };
  });
  return { shardCount, shards };
}

function enumerateSpecs(repoRoot) {
  const dir = path.join(repoRoot, 'apps/web/e2e');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.spec.ts'))
    .sort();
}

function argValue(argv, name) {
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
    if (a === `--${name}` && i + 1 < argv.length) return argv[i + 1];
  }
  return undefined;
}

export function buildPlan({ repoRoot, shards, listText, weights = {} }) {
  const files = enumerateSpecs(repoRoot);
  const counts = listText !== undefined ? parseFileCounts(listText) : new Map();
  const entries = files.map((file) => {
    const w = weights[file];
    if (typeof w === 'number' && w > 0) return { file, weight: w };
    const c = counts.get(file);
    return { file, weight: c !== undefined ? c * 1.5 : 10 };
  });
  const plan = planShards(entries, shards);
  // 自检：bucket 并集覆盖全部 spec 文件（防漏/重）
  const covered = Object.values(plan.shards).flatMap((s) => s.files);
  if (covered.length !== files.length || new Set(covered).size !== files.length) {
    throw new Error(`分片计划覆盖不全：spec 文件 ${files.length}，bucket 并集 ${covered.length}（去重 ${new Set(covered).size}）`);
  }
  return plan;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  try {
    if (cmd === 'plan') {
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
      const shards = Number(argValue(rest, 'shards'));
      const out = argValue(rest, 'out');
      const listFile = argValue(rest, 'list');
      if (!Number.isInteger(shards) || shards < 1 || shards > 64 || !out) {
        throw new Error('用法：e2e-shard-plan.mjs plan --shards=N --out=<plan.json> [--list=<full-list.txt>] [--weights=<json>]');
      }
      const listText = listFile ? fs.readFileSync(listFile, 'utf8') : undefined;
      const weightsFile = argValue(rest, 'weights');
      const weights = weightsFile ? JSON.parse(fs.readFileSync(weightsFile, 'utf8')) : {};
      const plan = buildPlan({ repoRoot, shards, listText, weights });
      fs.writeFileSync(out, `${JSON.stringify(plan, null, 2)}\n`);
      const loads = Object.values(plan.shards).map((s) => s.weight);
      console.log(
        `[e2e-shard-plan] ${shards} 片均衡计划：${Object.values(plan.shards).reduce((n, s) => n + s.files.length, 0)} 文件；` +
          `权重 max=${Math.max(...loads)} min=${Math.min(...loads)} → ${out}`
      );
      return 0;
    }
    if (cmd === 'files') {
      const [planFile, shard] = rest;
      if (!planFile || !shard) throw new Error('用法：e2e-shard-plan.mjs files <plan.json> <shard|i/N>');
      const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
      const key = String(shard).split('/')[0].trim();
      const bucket = plan.shards?.[key];
      if (!bucket) throw new Error(`计划中无分片 ${key}：${planFile}`);
      for (const f of bucket.files) console.log(`e2e/${f}`);
      return 0;
    }
    throw new Error('用法：e2e-shard-plan.mjs plan ... | files <plan.json> <shard>');
  } catch (err) {
    console.error(`[e2e-shard-plan] ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
