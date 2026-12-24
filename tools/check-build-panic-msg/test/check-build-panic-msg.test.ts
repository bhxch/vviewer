// check-build-panic-msg.test.ts — build.rs panic 文案文本门禁的单测（PKG-02）。
//
// 覆盖面：纯函数面（计数恰 3 / 三处缺失面归类 / manifest+queries 双指针与「不入库」
// / policy 指针 / 注释与字符串不算 panic / 指针写在注释里不算数 / 多行 panic 调用 /
// 违规条目自带定位与修法）+ **仓内实况**（对真实 server/grammar-lib/build.rs 跑门禁
// ——门禁自身必须被门禁：漂移即红）。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED_PANIC_COUNT,
  PANIC_RULES,
  POLICY_MARKERS,
  REPO_ROOT,
  REQUIRED_MARKERS,
  TARGET_REL,
  checkPanicText,
  collectPanics,
  run,
} from '../../check-build-panic-msg.mjs';

/** manifest/queries 合规 panic 文案：三要素齐（双指针 + 不入库语义词）。 */
const GOOD_GEN_MSG =
  '生成物缺失（构建源头化后不入库）：先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）';

/** 造 n 处合规 panic 的 Rust 片段（policy + manifest + queries 循环填充）。 */
function compliant(count = 3): string {
  const lines = [
    '    panic!("grammar-policy.json 缺失或不可读：许可策略单一事实源");',
    `    panic!("grammars-core-manifest.json 缺失：${GOOD_GEN_MSG} #manifest");`,
    `    panic!("queries 资产目录缺失：${GOOD_GEN_MSG} #queries");`,
  ];
  const body = Array.from({ length: count }, (_, i) => lines[i % lines.length]).join('\n');
  return `fn main() {\n${body}\n}\n`;
}

function withManifestPanic(message: string): string {
  return [
    'fn main() {',
    '    panic!("grammar-policy.json 缺失或不可读：许可策略单一事实源");',
    `    panic!("${message}");`,
    `    panic!("${GOOD_GEN_MSG} queries 资产目录缺失");`,
    '}',
  ].join('\n');
}

describe('纯函数面', () => {
  it('恰 3 处合规 panic → 无违规', () => {
    expect(checkPanicText(compliant(3))).toEqual([]);
  });

  it('panic 数量不是 3 → PANIC_COUNT 违规（0/1/2/4 处均报）', () => {
    for (const n of [0, 1, 2, 4]) {
      const findings = checkPanicText(compliant(n));
      expect(findings.some((f) => f.ruleId === 'PANIC_COUNT')).toBe(true);
    }
  });

  it('PANIC_COUNT 违规条目带实际处数与期望处数', () => {
    const f = checkPanicText(compliant(4)).find((x) => x.ruleId === 'PANIC_COUNT');
    expect(f).toBeDefined();
    expect(f!.message).toContain('4');
    expect(f!.message).toContain(String(EXPECTED_PANIC_COUNT));
    expect(f!.fix.length).toBeGreaterThan(10);
  });

  it('未归类的 panic 文案 → PANIC_RULE 违规', () => {
    const text = [
      'fn main() {',
      '    panic!("grammar-policy.json 缺失");',
      '    panic!("一个新缺失面");',
      '    panic!("queries 资产目录缺失（构建源头化后不入库）：pnpm gen:sources + gen-sources.mjs --refresh");',
      '}',
    ].join('\n');
    const f = checkPanicText(text).find((x) => x.ruleId === 'PANIC_RULE');
    expect(f).toBeDefined();
    expect(f!.message).toContain('无法归类');
  });

  it('同一缺失面 panic 重复两次 → PANIC_RULE 违规（各恰一处）', () => {
    const doubleManifest = [
      'fn main() {',
      '    panic!("grammar-policy.json 缺失");',
      `    panic!("${GOOD_GEN_MSG} grammars-core-manifest.json 缺失");`,
      `    panic!("${GOOD_GEN_MSG} grammars-core-manifest.json 再缺失");`,
      '}',
    ].join('\n');
    const findings = checkPanicText(doubleManifest).filter((x) => x.ruleId === 'PANIC_RULE');
    expect(findings.some((f) => f.message.includes('queries 资产目录缺失 panic 出现 0 处'))).toBe(
      true,
    );
  });

  it('manifest panic 缺 pnpm gen:sources 指针 → 违规（且只报缺的那一条）', () => {
    const findings = checkPanicText(
      withManifestPanic(
        'grammars-core-manifest.json 缺失（不入库）：先跑 node tools/grammar-builder/gen-sources.mjs --refresh',
      ),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]!.ruleId).toBe('PANIC_MARKERS');
    expect(findings[0]!.message).toContain('pnpm gen:sources');
  });

  it('queries panic 缺 gen-sources.mjs --refresh 指针 → 违规', () => {
    const text = [
      'fn main() {',
      '    panic!("grammar-policy.json 缺失");',
      `    panic!("${GOOD_GEN_MSG} grammars-core-manifest.json 缺失");`,
      '    panic!("queries 资产目录缺失（构建源头化后不入库）：先跑 pnpm gen:sources");',
      '}',
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.ruleId).toBe('PANIC_MARKERS');
    expect(findings[0]!.message).toContain('gen-sources.mjs --refresh');
  });

  it('manifest/queries panic 缺「不入库」语义词 → 违规', () => {
    const text = [
      'fn main() {',
      '    panic!("grammar-policy.json 缺失");',
      '    panic!("grammars-core-manifest.json 缺失：先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh），再跑 gen-licenses.mjs");',
      `    panic!("${GOOD_GEN_MSG} queries 资产目录缺失");`,
      '}',
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.ruleId).toBe('PANIC_MARKERS');
    expect(findings[0]!.message).toContain('不入库');
  });

  it('policy panic 缺 grammar-policy.json 指针 → 违规（不要求 gen 指针）', () => {
    const text = [
      'fn main() {',
      '    panic!("grammar-policy 缺失或不可读：许可策略单一事实源");',
      `    panic!("${GOOD_GEN_MSG} grammars-core-manifest.json 缺失");`,
      `    panic!("${GOOD_GEN_MSG} queries 资产目录缺失");`,
      '}',
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.ruleId).toBe('PANIC_MARKERS');
    expect(findings[0]!.message).toContain('grammar-policy.json');
  });

  it('policy panic 只需 grammar-policy.json 指针（无 gen 指针也合规）', () => {
    const text = [
      'fn main() {',
      '    panic!("grammar-policy.json 缺失或不可读：许可策略单一事实源");',
      `    panic!("${GOOD_GEN_MSG} grammars-core-manifest.json 缺失");`,
      `    panic!("${GOOD_GEN_MSG} queries 资产目录缺失");`,
      '}',
    ].join('\n');
    expect(checkPanicText(text)).toEqual([]);
  });

  it('注释里的 panic! 不计入计数（写注释不是新增 panic）', () => {
    const text = `fn main() {\n    // 旧实现曾用 panic!("xxx")，现已改为 expect\n${compliant(3).replace('fn main() {\n', '')}`;
    expect(collectPanics(text)).toHaveLength(3);
    expect(checkPanicText(text)).toEqual([]);
  });

  it('字符串里的 panic! 不计入计数', () => {
    const text = `fn main() {\n    let hint = "panic!(\\"生成物缺失\\")";\n${compliant(3).replace('fn main() {\n', '')}`;
    expect(collectPanics(text)).toHaveLength(3);
    expect(checkPanicText(text)).toEqual([]);
  });

  it('指针只写在 panic 内的注释里不算数（编译期错误输出里没有它 → 门禁须拦）', () => {
    const text = [
      'fn main() {',
      '    panic!("grammar-policy.json 缺失");',
      '    panic!(',
      '        // 记得写 pnpm gen:sources 与 gen-sources.mjs --refresh 与 不入库',
      '        "grammars-core-manifest.json 缺失：请联系维护者",',
      '    );',
      `    panic!("${GOOD_GEN_MSG} queries 资产目录缺失");`,
      '}',
    ].join('\n');
    const findings = checkPanicText(text);
    expect(findings.length).toBeGreaterThanOrEqual(3);
    expect(findings.every((f) => f.ruleId === 'PANIC_MARKERS')).toBe(true);
  });

  it('多行 panic 调用（参数跨行 + format 占位）能被捕获且文案照检', () => {
    const text = [
      'fn main() {',
      '    panic!("grammar-policy.json 缺失或不可读");',
      '    panic!(',
      '        "grammars-core-manifest.json 缺失（构建源头化后不入库）：{}——先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh），再跑 gen-licenses.mjs",',
      '        manifest_path.display()',
      '    );',
      '    panic!(',
      '        "queries 资产目录缺失（构建源头化后不入库）：{}——先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）",',
      '        root.display()',
      '    );',
      '}',
    ].join('\n');
    const panics = collectPanics(text);
    expect(panics).toHaveLength(3);
    expect(panics[0]!.message).toContain('grammar-policy.json');
    expect(panics[1]!.message).toContain('grammars-core-manifest.json');
    expect(panics[2]!.message).toContain('queries 资产目录缺失');
    expect(checkPanicText(text)).toEqual([]);
  });

  it('违规条目带 line/endLine（定位到 panic 调用首尾行）', () => {
    const text = [
      'fn main() {', // 1
      '    panic!("grammar-policy.json 缺失");', // 2
      '    panic!(', // 3 起
      '        "grammars-core-manifest.json 缺失：缺指针",',
      '    );', // 5 止
      `    panic!("${GOOD_GEN_MSG} queries 资产目录缺失");`, // 6
      '}', // 7
    ].join('\n');
    const f = checkPanicText(text).find((x) => x.ruleId === 'PANIC_MARKERS');
    expect(f).toBeDefined();
    expect(f!.line).toBe(3);
    expect(f!.endLine).toBe(5);
  });

  it('规则表非空且每条有 needle/desc（门禁契约显式可读）', () => {
    expect(REQUIRED_MARKERS.length).toBeGreaterThan(0);
    expect(POLICY_MARKERS.length).toBeGreaterThan(0);
    for (const m of [...REQUIRED_MARKERS, ...POLICY_MARKERS]) {
      expect(m.needle.length).toBeGreaterThan(0);
      expect(m.desc.length).toBeGreaterThan(0);
    }
    expect(REQUIRED_MARKERS.map((m) => m.needle)).toContain('pnpm gen:sources');
    expect(REQUIRED_MARKERS.map((m) => m.needle)).toContain('gen-sources.mjs --refresh');
    expect(POLICY_MARKERS.map((m) => m.needle)).toContain('grammar-policy.json');
    expect(PANIC_RULES.map((r) => r.id)).toEqual(['POLICY', 'MANIFEST', 'QUERIES']);
    for (const r of PANIC_RULES) {
      expect(r.markers.length).toBeGreaterThan(0);
      expect(r.matcher.length).toBeGreaterThan(0);
      expect(r.label.length).toBeGreaterThan(0);
    }
  });
});

describe('仓内实况', () => {
  const text = fs.readFileSync(path.join(REPO_ROOT, TARGET_REL), 'utf8');

  it('server/grammar-lib/build.rs 恰 3 处 panic（policy + core manifest + queries 目录缺失）', () => {
    expect(collectPanics(text)).toHaveLength(EXPECTED_PANIC_COUNT);
  });

  it('仓内 build.rs 过门禁（漂移即红——门禁自身必须被门禁）', () => {
    expect(run()).toEqual([]);
  });

  it('三处 panic 分指 policy / manifest / queries（顺序固定）', () => {
    const panics = collectPanics(text);
    expect(panics).toHaveLength(3);
    expect(panics[0]!.message).toContain('grammar-policy.json');
    expect(panics[1]!.message).toContain('grammars-core-manifest.json');
    expect(panics[2]!.message).toContain('queries 资产目录');
  });

  it('manifest/queries 两处 panic 含双指针与「不入库」语义词；policy 含文件名指针', () => {
    const panics = collectPanics(text);
    expect(panics[0]!.message).toContain('grammar-policy.json');
    for (const p of panics.slice(1)) {
      for (const m of REQUIRED_MARKERS) {
        expect(p.message).toContain(m.needle);
      }
    }
  });
});
