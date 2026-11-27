import { defineConfig } from '@playwright/test';

/**
 * blob 报告合并专用 config（只被 `playwright merge-reports -c` 消费，不跑测试）：
 *
 * 为什么需要：e2e-report 聚合 job（ci.yml）把两个 config 家族的 blob 合并成一份
 * HTML 报告——`playwright.config.ts`（testDir=e2e，四分片）与
 * `playwright.server.config.ts`（testDir=e2e-server，服务端套件）。Playwright 的
 * merge-reports 在 blob 记录的 rootDir 不一致时拒绝合并（「Blob reports being
 * merged were recorded with different test directories」，runner/merge 的
 * mergeConfigureEvents 硬检——2026-11-27 CI 首跑实证，e2e-report job 红）。
 *
 * 修法（Playwright 文档指定的 force-merge 通道）：`-c` 传入本文件 → 加载器取
 * `resolve(configDir, testDir)` 为 rootDirOverride → 跳过 rootDir 一致性检查，
 * 全部 blob 的用例路径统一相对该 rootDir 显示。testDir='.' → rootDir=apps/web
 * ——e2e/** 与 e2e-server/** 的公共祖先，两家族路径显示均正确
 * （e2e/t-xxx.spec.ts 与 e2e-server/t-srv.spec.ts）。
 *
 * 本文件不进 test 运行面（无 projects/testMatch 扩展，仅 testDir 元数据）；
 * reporter 由 merge-reports 的 --reporter 显式指定，不读本文件的 reporter 键。
 */
export default defineConfig({
  testDir: '.'
});
