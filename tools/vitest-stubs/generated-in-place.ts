// generated-in-place.ts — vitest 全局 setup（fail-fast 双保险之一）。
//
// 扩展名清单占位文件**不入库**（生成物）：占位由 `pnpm install` 的 postinstall 钩子
// 生成（tools/grammar-builder/gen-placeholder.mjs），真实清单由 `pnpm gen:sources`
// 覆写。core barrel 静态 re-export 该模块 → 文件缺失时，依赖 core 的**每个**测试
// 文件都会以「Failed to resolve import」失败（0 用例执行），症状与根因隔得很远。
//
// 本 setup 把该情形前置成一条带修复指引的显式错误：缺文件即抛出，文案与
// tools/check-generated-in-place.mjs（typecheck 侧的同一门禁）同源同措辞。
import { checkGeneratedInPlace } from '../check-generated-in-place.mjs';

const error = checkGeneratedInPlace();
if (error) {
  throw new Error(`[vitest setup] ${error}`);
}
