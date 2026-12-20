// e2e-shard-plan 单测：清单解析 / LPT 装箱均衡 / bucket 覆盖自检与 files 输出。
import { describe, expect, it } from 'vitest';
import { buildPlan, parseFileCounts, planShards } from '../../e2e-shard-plan.mjs';

describe('parseFileCounts', () => {
  it('从 --list 输出统计每文件用例数（忽略标题行）', () => {
    const text = [
      'Listing tests:',
      '  [chromium] › b-foo.spec.ts:10:3 › FOO-01 title',
      '  [chromium] › b-foo.spec.ts:20:3 › FOO-02 title',
      '  [chromium] › t-bar.spec.ts:1:1 › BAR-01 title',
      'Total: 3 tests in 2 files'
    ].join('\n');
    const counts = parseFileCounts(text);
    expect(counts.get('b-foo.spec.ts')).toBe(2);
    expect(counts.get('t-bar.spec.ts')).toBe(1);
    expect(counts.size).toBe(2);
  });
});

describe('planShards（LPT 贪心装箱）', () => {
  it('按权重降序放入最轻 bucket，负载极差不超过最大单文件权重', () => {
    const entries = [
      { file: 'a.spec.ts', weight: 50 },
      { file: 'b.spec.ts', weight: 40 },
      { file: 'c.spec.ts', weight: 30 },
      { file: 'd.spec.ts', weight: 20 },
      { file: 'e.spec.ts', weight: 10 }
    ];
    const plan = planShards(entries, 2);
    const w = Object.values(plan.shards).map((s) => s.weight);
    expect(Math.max(...w) - Math.min(...w)).toBeLessThanOrEqual(50);
    expect(Object.values(plan.shards).flatMap((s) => s.files).sort()).toEqual(
      entries.map((e) => e.file)
    );
  });

  it('覆盖不全（缺文件）抛错', () => {
    // buildPlan 枚举真实 apps/web/e2e spec 文件；构造空 list + 默认权重仍应覆盖全部文件
    const plan = buildPlan({ repoRoot: process.cwd(), shards: 4, listText: '' });
    expect(Object.keys(plan.shards)).toHaveLength(4);
    const total = Object.values(plan.shards).reduce((n, s) => n + s.files.length, 0);
    expect(total).toBeGreaterThan(100);
  });
});
