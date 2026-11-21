// check-build-panic-msg.test.ts — build.rs panic 文案文本门禁的单测（PKG-02）。
//
// 覆盖面：纯函数面（计数恰 2 / 双指针 / 「不入库」语义词 / 注释与字符串不算 panic /
// 指针写在注释里不算数 / 多行 panic 调用 / 违规条目自带定位与修法）
// + **仓内实况**（对真实 server/core/build.rs 跑门禁——门禁自身必须被门禁：漂移即红）。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED_PANIC_COUNT,
  REPO_ROOT,
  REQUIRED_MARKERS,
  TARGET_REL,
  checkPanicText,
  collectPanics,
  run,
} from '../../check-build-panic-msg.mjs';

/** 一条合规的 panic 文案：三要素齐（双指针 + 不入库语义词）。 */
const GOOD_MSG =
  '生成物缺失（构建源头化后不入库）：先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）';

/** 造 n 处合规 panic 的 Rust 片段。 */
function compliant(count: number): string {
  const body = Array.from({ length: count }, (_, i) => `    panic!("${GOOD_MSG} #${i}");`).join('\n');
  return `fn main() {\n${body}\n}\n`;
}

describe('纯函数面', () => {
  it('恰 2 处合规 panic → 无违规', () => {
    expect(checkPanicText(compliant(2))).toEqual([]);
  });

  it('panic 数量不是 2 → PANIC_COUNT 违规（0/1/3 处均报）', () => {
    for (const n of [0, 1, 3]) {
      const findings = checkPanicText(compliant(n));
      expect(findings.some((f) => f.ruleId === 'PANIC_COUNT')).toBe(true);
    }
  });

  it('PANIC_COUNT 违规条目带实际处数与期望处数', () => {
    const f = checkPanicText(compliant(3)).find((x) => x.ruleId === 'PANIC_COUNT');
    expect(f).toBeDefined();
    expect(f!.message).toContain('3');
    expect(f!.message).toContain(String(EXPECTED_PANIC_COUNT));
    expect(f!.fix.length).toBeGreaterThan(10);
  });

  it('缺 pnpm gen:sources 指针 → 违规（且只报缺的那一条）', () => {
    const text = [
      '    panic!("生成物缺失（不入库）：先跑 node tools/grammar-builder/gen-sources.mjs --refresh");',
      `    panic!("${GOOD_MSG}");`,
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('PANIC_MARKERS');
    expect(findings[0].message).toContain('pnpm gen:sources');
  });

  it('缺 gen-sources.mjs --refresh 指针 → 违规', () => {
    const text = [
      '    panic!("生成物缺失（不入库）：先跑 pnpm gen:sources");',
      `    panic!("${GOOD_MSG}");`,
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain('gen-sources.mjs --refresh');
  });

  it('缺「不入库」语义词 → 违规', () => {
    const text = [
      '    panic!("生成物缺失：请先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）");',
      `    panic!("${GOOD_MSG}");`,
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain('不入库');
  });

  it('注释里的 panic! 不计入计数（写注释不是新增 panic）', () => {
    const text = [
      '    // 旧实现曾用 panic!("xxx")，现已改为 expect',
      `    panic!("${GOOD_MSG}");`,
      `    panic!("${GOOD_MSG}");`,
    ].join('\n');
    expect(collectPanics(text)).toHaveLength(2);
    expect(checkPanicText(text)).toEqual([]);
  });

  it('字符串里的 panic! 不计入计数', () => {
    const text = [
      '    let hint = "panic!(\\"生成物缺失\\")";',
      `    panic!("${GOOD_MSG}");`,
      `    panic!("${GOOD_MSG}");`,
    ].join('\n');
    expect(collectPanics(text)).toHaveLength(2);
    expect(checkPanicText(text)).toEqual([]);
  });

  it('指针只写在 panic 内的注释里不算数（编译期错误输出里没有它 → 门禁须拦）', () => {
    const text = [
      '    panic!(',
      '        // 记得写 pnpm gen:sources 与 gen-sources.mjs --refresh 与 不入库',
      '        "生成物缺失：请联系维护者",',
      '    );',
      `    panic!("${GOOD_MSG}");`,
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings.length).toBeGreaterThanOrEqual(3);
    expect(findings.every((f) => f.ruleId === 'PANIC_MARKERS')).toBe(true);
  });

  it('多行 panic 调用（参数跨行 + format 占位）能被捕获且文案照检', () => {
    const text = [
      '    panic!(',
      '        "queries 资产目录缺失（构建源头化后不入库）：{}——先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）",',
      '        root.display()',
      '    );',
      `    panic!("${GOOD_MSG}");`,
    ].join('\n');
    const panics = collectPanics(text);
    expect(panics).toHaveLength(2);
    expect(panics[0].message).toContain('queries 资产目录缺失');
    expect(checkPanicText(text)).toEqual([]);
  });

  it('违规条目带 line/endLine（定位到 panic 调用首尾行）', () => {
    const text = [
      'fn main() {',
      '    panic!(', // 第 2 行起
      '        "缺指针",',
      '    );',
      '}',
    ].join('\n');
    const f = checkPanicText(text).find((x) => x.ruleId === 'PANIC_MARKERS');
    expect(f).toBeDefined();
    expect(f!.line).toBe(2);
    expect(f!.endLine).toBe(4);
  });

  it('规则表非空且每条有 needle/desc（门禁契约显式可读）', () => {
    expect(REQUIRED_MARKERS.length).toBeGreaterThan(0);
    for (const m of REQUIRED_MARKERS) {
      expect(m.needle.length).toBeGreaterThan(0);
      expect(m.desc.length).toBeGreaterThan(0);
    }
    expect(REQUIRED_MARKERS.map((m) => m.needle)).toContain('pnpm gen:sources');
    expect(REQUIRED_MARKERS.map((m) => m.needle)).toContain('gen-sources.mjs --refresh');
  });
});

describe('仓内实况', () => {
  const text = fs.readFileSync(path.join(REPO_ROOT, TARGET_REL), 'utf8');

  it('server/core/build.rs 恰 2 处 panic（manifest 缺失 + queries 目录缺失）', () => {
    expect(collectPanics(text)).toHaveLength(EXPECTED_PANIC_COUNT);
  });

  it('仓内 build.rs 过门禁（漂移即红——门禁自身必须被门禁）', () => {
    expect(run()).toEqual([]);
  });

  it('两处 panic 的文案都带双指针与「不入库」语义词', () => {
    for (const p of collectPanics(text)) {
      for (const m of REQUIRED_MARKERS) {
        expect(p.message).toContain(m.needle);
      }
    }
  });

  it('两处 panic 分指 manifest 与 queries 两个缺失面（顺序：manifest 在前）', () => {
    const panics = collectPanics(text);
    expect(panics[0].message).toContain('grammars-manifest.json');
    expect(panics[1].message).toContain('queries 资产目录');
  });
});
