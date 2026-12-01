#!/usr/bin/env node
// check-generated-in-place.mjs — 扩展名清单**占位文件在位**门禁（fail-fast 双保险之一）。
//
// 背景：占位文件由 `pnpm install` 的 postinstall 钩子生成（tools/grammar-builder/
// gen-placeholder.mjs），**不入库**。若安装时跳过了 lifecycle 脚本
// （`pnpm install --ignore-scripts`），或只装了子包（未触发 root postinstall），
// 占位文件就不在盘——此时 core barrel 的静态 re-export 解析失败，报错是
// 「Cannot find module」/「Failed to resolve import」，症状与根因隔得很远，
// 且无任何修复指引。
//
// 本门禁把该情形**前置成一条带指引的显式错误**：挂在 `pretypecheck`（pnpm 生命周期
// 的 pre 钩子）上，`pnpm typecheck` / `pnpm run typecheck` 会在 tsc 之前先跑本检查；
// vitest 侧由 tools/vitest-stubs/generated-in-place.ts（setupFiles）做同一检查。
//
// 判定源：文件是否存在（占位与真实清单都算「在位」——真实清单是 gen:sources 的产物，
// 同样满足模块图可解析）。缺失即抛错并给出修复命令。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

/** 被检查的占位/生成物路径（相对仓库根，便于错误文案与门禁复现） */
export const CHECKED_PATH = 'packages/vviewer-core/src/registry/generated-extensions.ts';

/**
 * @param {string} [repoRootDir] 仓库根（单测可注入临时目录）
 * @returns {string|null} 在位则返回 null；缺失则返回带修复指引的错误文案
 */
export function checkGeneratedInPlace(repoRootDir = repoRoot) {
  const target = path.join(repoRootDir, CHECKED_PATH);
  if (fs.existsSync(target)) return null;
  return (
    `扩展名清单占位文件缺失：${CHECKED_PATH}\n` +
    '原因：该文件不入库（生成物），占位由 `pnpm install` 的 postinstall 钩子生成。\n' +
    '修复命令（任选其一）：\n' +
    '  1. pnpm install                                  # 重新安装以触发 postinstall 生成占位\n' +
    '  2. node tools/grammar-builder/gen-placeholder.mjs # 直接写占位（离线可用）\n' +
    '  3. pnpm gen:sources                              # 生成真实清单（需联网，helix pin 派生）\n' +
    '若安装时使用了 --ignore-scripts，pnpm install 不会执行 postinstall —— 这是本错误最常见的成因。'
  );
}

// 直接执行（门禁入口）：在位则静默通过（退出码 0），缺失则抛错（退出码非 0）
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const error = checkGeneratedInPlace();
  if (error) {
    console.error(`[check-generated-in-place] ${error}`);
    process.exit(1);
  }
}
