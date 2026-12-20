#!/usr/bin/env node
// tools/e2e-list-guard.mjs — e2e 用例清单基线与守恒校验（spec G §5「用例守恒」锚的自动化）。
//
// 背景：spec G §5 的验收锚是「用例守恒：总 passed+skipped 数与单 job 基线一致」，
// 但分片实施后该锚无任何自动检查可依——plan 的诚实边界把「CI 侧用例守恒复核」整体
// 标为「待 push 后验证」，而本仓不 push，锚长期悬空。分片拓扑又天然放大「守恒」风险：
// spec 文件在**模块求值期**缺生成物/缺资产表即整文件用例 error（不是断言红），
// 分母从 1768 塌到几百，人工从 CI 日志回查成本极高。
//
// 本工具把守恒锚变成两道可执行的门：
//   ① baseline：e2e-prep 侧采集全量 `--list` 与十四分片 `--list` 计数，断言
//      Σ(分片) == 全量（同 HEAD 的守恒恒等式），落 list-baseline.json 随 artifact 下发；
//   ② check：每个分片 runner 侧再采一次 `--list --shard=X/14` 计数，与基线中该分片
//      的期望值逐项比对——`--list` 会**加载全部 spec 文件**，故任一 spec 模块加载失败
//      （缺 generated-extensions.ts / themes.json 等生成物）在此步即确定性报错，
//      把「190 个用例集体 error」这类回归挡在用例执行之前。
//
// single-config 模式（baseline --single / check ... solo）：e2e-server 走独立
// playwright.server.config.ts（无分片、单 project），基线退化为 {shardCount:1,
// total, shards:{solo}}——守恒恒等式退化为 total == solo 的平凡恒等，仍显式断言。
//
// 用法：
//   node tools/e2e-list-guard.mjs baseline <listDir>
//   node tools/e2e-list-guard.mjs baseline --single <listDir>
//   node tools/e2e-list-guard.mjs check <listFile> <baselineFile> <shard>   # shard 形如 1/14
//   node tools/e2e-list-guard.mjs check <listFile> <baselineFile> solo      # single-config（e2e-server）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHARD_COUNT = 14;

// single-config 模式（playwright.server.config.ts：无分片、单 project）的基线键。
// check 复用既有 shards[key] 查找通道，solo 与分片键同构，零特判分派。
export const SINGLE_SHARD_KEY = 'solo';

/** 从 playwright --list 输出解析 { tests, files }；缺「Total:」行即视为加载失败 */
export function parseListOutput(text) {
  const m = /^Total:\s+(\d+)\s+tests?\s+in\s+(\d+)\s+files?\s*$/m.exec(text);
  if (!m) return null;
  return { tests: Number(m[1]), files: Number(m[2]) };
}

/** 归一分片标识（'1/14' → '1'；'solo' 等非分片形态原样返回——single-config 兼容通道）。
 * expectedCount 缺省为主套件 SHARD_COUNT；check 时取基线文件记录的 shardCount
 * （e2e-server 独立 config 的分片基线可为 2，与主套件 8 互不干扰）。 */
export function normalizeShard(shard, expectedCount = SHARD_COUNT) {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(shard).trim());
  if (!m) return String(shard).trim();
  if (Number(m[2]) !== expectedCount) {
    throw new Error(`分片分母非 ${expectedCount}：${shard}`);
  }
  return m[1];
}

function readList(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`清单文件缺失：${file}（playwright --list 未产出——spec 加载期失败即无输出）`);
  }
  const parsed = parseListOutput(fs.readFileSync(file, 'utf8'));
  if (!parsed) {
    throw new Error(`清单文件无「Total: N tests in M files」行：${file}（spec 模块加载失败即此形态）`);
  }
  return parsed;
}

export function baseline(argv) {
  const single = argv.includes('--single');
  // --shards=N：非主套件分片基线（e2e-server 独立 config 拆 2 片：list-shard-{1,2}.txt）。
  // 主套件缺省 = SHARD_COUNT（8）；输出 shardCount 随基线落盘，check 按它校验分母。
  const shardsFlag = argv.find((a) => a.startsWith('--shards='));
  const customShards = shardsFlag ? Number(shardsFlag.slice('--shards='.length)) : null;
  if (customShards !== null && (!Number.isInteger(customShards) || customShards < 1 || customShards > 64)) {
    throw new Error(`--shards 非法：${shardsFlag}`);
  }
  const dir = argv.find((a) => a !== '--single' && !a.startsWith('--shards='));
  if (!dir) {
    throw new Error(
      single ? '用法：e2e-list-guard.mjs baseline --single <listDir>' : '用法：e2e-list-guard.mjs baseline [--shards=N] <listDir>'
    );
  }
  const full = readList(path.join(dir, 'list-full.txt'));
  const shards = {};
  let sum = 0;
  const shardCount = single ? 1 : customShards ?? SHARD_COUNT;
  if (single) {
    // single-config（e2e-server）：无分片拓扑，基线只含 solo 键。守恒恒等式在此态
    // 是平凡的（total 与 solo 同源），仍显式断言——防 list 文件错位或未来改读源时静默漂移。
    shards[SINGLE_SHARD_KEY] = full;
    sum = full.tests;
  } else {
    for (let i = 1; i <= shardCount; i += 1) {
      const s = readList(path.join(dir, `list-shard-${i}.txt`));
      shards[String(i)] = s;
      sum += s.tests;
    }
  }
  if (sum !== full.tests) {
    throw new Error(
      `用例守恒失败：Σ(${single ? 'solo' : `${shardCount} 分片`})=${sum} ≠ 全量=${full.tests}（` +
        `${single ? 'list 文件错位' : '分片分配面漂移'}）`
    );
  }
  const out = { shardCount, total: full, shards };
  const outFile = path.join(dir, 'list-baseline.json');
  fs.writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
  const sumLine = single
    ? `${SINGLE_SHARD_KEY} ${full.tests} = ${sum}`
    : `${shardCount} 分片 ${Object.values(shards).map((s) => s.tests).join(' + ')} = ${sum}`;
  console.log(
    `[e2e-list-guard] 基线${single ? `（single-config / ${SINGLE_SHARD_KEY}）` : ''}：` +
      `全量 ${full.tests} 用例 / ${full.files} 文件；${sumLine}（守恒成立）`
  );
  console.log(`[e2e-list-guard] 基线文件：${outFile}`);
  return 0;
}

export function check(argv) {
  const [listFile, baselineFile, shard] = argv;
  if (!listFile || !baselineFile || !shard) {
    throw new Error('用法：e2e-list-guard.mjs check <listFile> <baselineFile> <shard|solo>');
  }
  const base = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
  const key = normalizeShard(shard, base.shardCount ?? SHARD_COUNT);
  const actual = readList(listFile);
  const expected = base.shards?.[key];
  if (!expected) {
    throw new Error(`基线缺分片 ${key} 的期望计数（baseline 文件异常：${baselineFile}）`);
  }
  // single 态基线完整性：shards.solo 须与 total 恒等（single-config 的 Σ 守恒是
  // 平凡恒等式，仍显式断言——基线文件错位/手改即在此红，而非静默放过）
  if (key === SINGLE_SHARD_KEY) {
    const total = base.total;
    if (!total || total.tests !== expected.tests || total.files !== expected.files) {
      throw new Error(
        `用例守恒失败：基线 shards.${key}（${expected.tests} 用例 / ${expected.files} 文件）≠ ` +
          `total（${total?.tests ?? '?'} 用例 / ${total?.files ?? '?'} 文件）——基线文件错位`
      );
    }
  }
  if (actual.tests !== expected.tests || actual.files !== expected.files) {
    throw new Error(
      `分片 ${shard} 用例清单漂移：实采 ${actual.tests} 用例 / ${actual.files} 文件 ≠ ` +
        `基线 ${expected.tests} 用例 / ${expected.files} 文件` +
        '（spec 集合或模块加载面变化——生成物/资产表缺失即此形态）'
    );
  }
  console.log(
    `[e2e-list-guard] 分片 ${shard} 清单对齐基线：${actual.tests} 用例 / ${actual.files} 文件`
  );
  return 0;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  try {
    if (cmd === 'baseline') return baseline(rest);
    if (cmd === 'check') return check(rest);
    console.error(
      '用法：e2e-list-guard.mjs baseline <listDir> | baseline --single <listDir> | ' +
        'check <listFile> <baselineFile> <shard|solo>'
    );
    return 2;
  } catch (err) {
    console.error(`[e2e-list-guard] ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

// 仅在被直接执行时跑 main（导出面供单测消费——此前顶层无条件执行 main，导入即触发
// CLI 分支并改写 process.exitCode，单测无法导入该模块）
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
