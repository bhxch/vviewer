// check-generated-in-place.test.ts — 占位在位门禁（fail-fast 双保险之一）。
//
// 该门禁的价值前提：占位文件不入库，占位由 `pnpm install` 的 postinstall 生成；
// 安装跳过 lifecycle 脚本（--ignore-scripts）或只装子包时占位缺失 → core barrel
// 的静态 re-export 解析失败 → 症状是「Cannot find module」/「Failed to resolve
// import」，与根因隔得很远。本门禁把它前置成带修复指引的显式错误。
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { checkGeneratedInPlace, CHECKED_PATH } from '../../check-generated-in-place.mjs';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(tmpdir(), 'check-generated-in-place-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('checkGeneratedInPlace（占位在位门禁）', () => {
  it('占位在位 → 通过（返回 null）', () => {
    const target = path.join(root, CHECKED_PATH);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'export const GENERATED_EXTENSIONS: readonly string[] = [];\n');
    expect(checkGeneratedInPlace(root)).toBeNull();
  });

  it('占位缺失 → 返回带修复指引的错误文案', () => {
    const error = checkGeneratedInPlace(root);
    expect(error).not.toBeNull();
    expect(error).toContain(CHECKED_PATH);
    // 三条修复路径都要给出（postinstall 补位 / 手工写占位 / 生成真实清单）
    expect(error).toContain('pnpm install');
    expect(error).toContain('gen-placeholder.mjs');
    expect(error).toContain('pnpm gen:sources');
    // 最常见成因（安装跳过 lifecycle 脚本）须点名，否则读者仍会误判为「代码坏了」
    expect(error).toContain('--ignore-scripts');
  });
});
