// e2e-list-guard.test.ts — 分片用例守恒护栏脚本的单测（评审 minor：此前零单测——
// 其纯函数输出格式一变即在 CI 以「清单文件无「Total:」行」形态炸）。
//
// 覆盖面：parseListOutput（--list 输出解析/缺 Total 行/单数形态）、normalizeShard
// （分片标识归一/分母校验）、SHARD_COUNT 常量。另注：脚本此前顶层无条件执行 main
// （导入即触发 CLI 分支并改写 process.exitCode → 单测无法导入）——已改为仅直接执行时
// 跑 main（与 check-e2e-surfaces.mjs 同款形态）。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SHARD_COUNT,
  SINGLE_SHARD_KEY,
  baseline,
  check,
  normalizeShard,
  parseListOutput,
} from '../../e2e-list-guard.mjs';

describe('parseListOutput（playwright --list 输出解析）', () => {
  it('标准形态：Total: N tests in M files → {tests, files}', () => {
    expect(parseListOutput('Total: 1768 tests in 62 files\n')).toEqual({ tests: 1768, files: 62 });
  });

  it('单数形态（1 test in 1 file）同样解析', () => {
    expect(parseListOutput('Total: 1 test in 1 file\n')).toEqual({ tests: 1, files: 1 });
  });

  it('缺「Total:」行 → null（spec 模块加载失败的形态——调用方据此报错）', () => {
    expect(parseListOutput('Error: Cannot find module\n')).toBeNull();
    expect(parseListOutput('')).toBeNull();
  });

  it('Total 行不在行首（前缀噪声）→ null（严格锚定行首，避免误匹配）', () => {
    expect(parseListOutput('  Total: 10 tests in 2 files\n')).toBeNull();
  });
});

describe('normalizeShard（分片标识归一与分母校验）', () => {
  it(`合法分片（'1/14'）→ '1'（分母须为 ${SHARD_COUNT}）`, () => {
    expect(normalizeShard('1/14')).toBe('1');
    expect(normalizeShard(' 2 / 14 ')).toBe('2');
    expect(normalizeShard('14/14')).toBe('14');
  });

  it('分母不符 → 抛错（分片拓扑漂移即红）', () => {
    expect(() => normalizeShard('1/3')).toThrow(/分母/);
    expect(() => normalizeShard('1/4')).toThrow(/分母/);
    expect(() => normalizeShard('1/16')).toThrow(/分母/);
  });

  it('自定义分片数（基线 shardCount 透传）：2 分片基线下 1/2 合法、1/8 拒', () => {
    expect(normalizeShard('1/2', 2)).toBe('1');
    expect(normalizeShard('2/2', 2)).toBe('2');
    expect(() => normalizeShard('1/8', 2)).toThrow(/分母/);
  });

  it('非分片形态 → 原样（trim）返回', () => {
    expect(normalizeShard('  1  ')).toBe('1');
    expect(normalizeShard('all')).toBe('all');
  });
});

describe('常量', () => {
  it('SHARD_COUNT = 14（ci.yml chromium 十四分片拓扑——变更即须同步 workflow）', () => {
    expect(SHARD_COUNT).toBe(14);
  });
});

describe('single-config 模式（e2e-server 守恒——独立 config 无分片拓扑）', () => {
  let dir: string;

  const SOLO_LIST = 'Total: 94 tests in 18 files\n';

  const writeBaseline = (solo: { tests: number; files: number }, total = solo) => {
    const base = { shardCount: 1, total, shards: { solo } };
    const file = path.join(dir, 'list-baseline.json');
    writeFileSync(file, `${JSON.stringify(base, null, 2)}\n`);
    return file;
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'e2e-list-guard-single-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it(`baseline --single：读 list-full.txt 单文件，落 {shardCount:1, total, shards:{${SINGLE_SHARD_KEY}}}`, () => {
    writeFileSync(path.join(dir, 'list-full.txt'), SOLO_LIST);
    expect(baseline(['--single', dir])).toBe(0);
    const out = JSON.parse(readFileSync(path.join(dir, 'list-baseline.json'), 'utf8'));
    expect(out).toEqual({
      shardCount: 1,
      total: { tests: 94, files: 18 },
      shards: { [SINGLE_SHARD_KEY]: { tests: 94, files: 18 } },
    });
  });

  it(`check <list> <baseline> ${SINGLE_SHARD_KEY}：实采与基线一致 → 0（与十四分片共用 shards[key] 查找通道）`, () => {
    const baselineFile = writeBaseline({ tests: 94, files: 18 });
    const listFile = path.join(dir, 'list-solo.txt');
    writeFileSync(listFile, SOLO_LIST);
    expect(check([listFile, baselineFile, SINGLE_SHARD_KEY])).toBe(0);
  });

  it(`Σ 守恒错位红：基线 shards.${SINGLE_SHARD_KEY} ≠ total → 抛错（平凡恒等也要断言——防基线文件错位/手改）`, () => {
    const baselineFile = writeBaseline({ tests: 90, files: 17 }, { tests: 94, files: 18 });
    const listFile = path.join(dir, 'list-solo.txt');
    writeFileSync(listFile, 'Total: 90 tests in 17 files\n');
    expect(() => check([listFile, baselineFile, SINGLE_SHARD_KEY])).toThrow(/守恒/);
  });

  it('漂移红：实采 tests 或 files 与基线不符 → 抛错（生成物缺失/用例增删即此形态）', () => {
    const baselineFile = writeBaseline({ tests: 94, files: 18 });
    const listFile = path.join(dir, 'list-solo.txt');
    writeFileSync(listFile, 'Total: 93 tests in 18 files\n');
    expect(() => check([listFile, baselineFile, SINGLE_SHARD_KEY])).toThrow(/漂移/);
    writeFileSync(listFile, 'Total: 94 tests in 17 files\n');
    expect(() => check([listFile, baselineFile, SINGLE_SHARD_KEY])).toThrow(/漂移/);
  });

  it(`normalizeShard(${SINGLE_SHARD_KEY}) 原样返回（single 态走既有第三位置参数通道，零特判）`, () => {
    expect(normalizeShard(SINGLE_SHARD_KEY)).toBe(SINGLE_SHARD_KEY);
  });
});

describe('多分片基线（--shards=N，e2e-server 拆片用）', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'e2e-list-guard-shards-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('baseline --shards=2：读 full + 2 片计数，落 shardCount:2；check 用基线 shardCount 校验分母', () => {
    writeFileSync(path.join(dir, 'list-full.txt'), 'Total: 95 tests in 18 files\n');
    writeFileSync(path.join(dir, 'list-shard-1.txt'), 'Total: 50 tests in 12 files\n');
    writeFileSync(path.join(dir, 'list-shard-2.txt'), 'Total: 45 tests in 10 files\n');
    expect(baseline(['--shards=2', dir])).toBe(0);
    const baselineFile = path.join(dir, 'list-baseline.json');
    const out = JSON.parse(readFileSync(baselineFile, 'utf8'));
    expect(out.shardCount).toBe(2);
    expect(out.shards['1']).toEqual({ tests: 50, files: 12 });
    expect(out.shards['2']).toEqual({ tests: 45, files: 10 });
    expect(check([path.join(dir, 'list-shard-1.txt'), baselineFile, '1/2'])).toBe(0);
    expect(check([path.join(dir, 'list-shard-2.txt'), baselineFile, '2/2'])).toBe(0);
    expect(() => check([path.join(dir, 'list-shard-1.txt'), baselineFile, '1/8'])).toThrow(/分母/);
  });

  it('--shards 非法（0 或非整数）→ 抛错', () => {
    writeFileSync(path.join(dir, 'list-full.txt'), 'Total: 1 test in 1 file\n');
    expect(() => baseline(['--shards=0', dir])).toThrow(/--shards/);
    expect(() => baseline(['--shards=abc', dir])).toThrow(/--shards/);
  });
});
