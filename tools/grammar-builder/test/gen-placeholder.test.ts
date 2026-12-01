// gen-placeholder.test.ts — 占位写入器的行为契约（postinstall 钩子）。
//
// 铁律：**绝不覆盖已存在的真实清单**。开发者跑过 `pnpm gen:sources` 后再执行
// `pnpm install` 是常规动作——若无条件覆写，会抹掉真实清单，使 e2e 前置失效且
// 症状隐蔽（清单退化为空集，扩展名兜底面静默变窄）。
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { ensurePlaceholder, PLACEHOLDER_CONTENT } from '../gen-placeholder.mjs';

let dir: string;
let target: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(tmpdir(), 'gen-placeholder-'));
  target = path.join(dir, 'registry', 'generated-extensions.ts');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('ensurePlaceholder（占位写入器）', () => {
  it('文件不存在 → 写入占位（空集），父目录一并创建', () => {
    const result = ensurePlaceholder(target);
    expect(result).toBe('created');
    expect(fs.existsSync(target)).toBe(true);
    const content = fs.readFileSync(target, 'utf8');
    expect(content).toContain('export const GENERATED_EXTENSIONS: readonly string[] = [];');
    expect(content).toBe(PLACEHOLDER_CONTENT);
  });

  it('已是空集占位 → 幂等跳过（内容逐字不变）', () => {
    ensurePlaceholder(target);
    const before = fs.readFileSync(target, 'utf8');
    const result = ensurePlaceholder(target);
    expect(result).toBe('already-placeholder');
    expect(fs.readFileSync(target, 'utf8')).toBe(before);
  });

  it('已是真实清单 → 原样保留，绝不覆盖（铁律）', () => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const generated = 'export const GENERATED_EXTENSIONS: readonly string[] = ["4th","ab"];\n';
    fs.writeFileSync(target, generated);
    const result = ensurePlaceholder(target);
    expect(result).toBe('kept-generated');
    expect(fs.readFileSync(target, 'utf8')).toBe(generated);
  });
});
