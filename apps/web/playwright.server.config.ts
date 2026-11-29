import { defineConfig } from '@playwright/test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 服务端模式 e2e 专用配置（与 playwright.config.ts 互不影响）：
 * - testDir 独立为 ./e2e-server；
 * - webServer 直接启动 server 二进制（vviewer serve），同源伺服 web-dist 与夹具
 *   目录（区别于既有 e2e 的 vite preview :4173 + spec 内 spawn 跨源 server :8399，
 *   见 e2e/m5.spec.ts 注释）；
 * - 二进制路径经 VV_E2E_SERVER_BIN env 化：CI 只下发 debug 产物（artifact
 *   e2e-server-bin），硬编码 release 路径在 CI 必 ENOENT；缺省仍指 release
 *   （本地行为不变）。**必须是绝对路径**——CI 的 run: 步骤 cwd 是仓库根，
 *   playwright 进程 cwd 是 apps/web，两者不同（相对路径会一边通过存在性断言、
 *   一边在启动时 ENOENT）；
 * - 前置 fixtures.mjs 生成夹具并预检二进制/构建产物，`exec` 让 shell 进程
 *   被服务器二进制替换——Playwright 停止 webServer 时按该 PID 发 SIGTERM，
 *   不会遗留孤儿 server 占住端口（参照 serverHarness.stopServer 的教训）；
 * - 端口 4174 与既有 4173/8399/8449 错开；readiness 用免鉴权 /api/health
 *   （server/src/routes/health.rs），比根路径更能区分「vviewer 已就绪」与
 *   「残留进程占口」；
 * - **beforeAll 30s 钩子超时与本地全语法集二进制的绕行法**（2026-11-29 登记，
 *   实测谱系见 L1-L9 批 Task 20 报告）：本配置未设 `timeout` → project.timeout
 *   走缺省 30s，而 Playwright 的 beforeAll 钩子槽位取的正是 project.timeout
 *   （workerProcessEntry.js `_runAllHooksForSuite`，`timeSlot = { timeout:
 *   project.timeout }`）——本地全语法集二进制启动 ~38s（30+ 语全量加载），任何
 *   在 beforeAll 里等 server 实例的 spec（compute/mounts 等六个中招 spec）会整批
 *   `"beforeAll" hook timeout of 30s exceeded` → 断言零执行、整文件 did not run。
 *   CI 不受影响（17 语 partial 二进制启动快，30s 内就绪）。**本地绕行**：CLI
 *   `pnpm test:e2e-server -- --timeout=120000`（抬升 project.timeout 即同抬钩子
 *   槽位，T20 实证 94 passed 全绿）；不在配置里写死抬升，是为保住 CI「启动慢即
 *   显性红」的快速失败语义。**本地门禁用法**（2026-11-29 C6）：执行器
 *   `node .temp/e2e-gate/run.mjs --with-server` 在主套件跑完后按本 config 串行
 *   补跑全量，自动带此 `--timeout=120000` 绕行；server 二进制不在位则 NOTICE
 *   skip 不算红（详见 run.mjs 头注）。
 */
const configDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(configDir, '../..');
const PORT = 4174;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const BIN = process.env.VV_E2E_SERVER_BIN ?? join(repoRoot, 'server/target/release/vviewer');
const WEB_DIST = join(repoRoot, 'apps/web/build');
const FIXTURE = process.env.VV_E2E_SERVER_FIXTURE ?? join(repoRoot, '.temp/e2e-server-fixture');

export default defineConfig({
  testDir: './e2e-server',
  // 单 worker：全组共用一个 server 实例与夹具目录，避免并发 fs 变更互扰
  workers: 1,
  // 共享机器外部负载波动，瞬态失败重试一次（与 playwright.config.ts 同口径）
  retries: 1,
  use: { baseURL: BASE_URL },
  // CI 双 reporter（形态照 playwright.config.ts:14）：blob 供 e2e-report job 的
  // merge-reports 聚合（本套件 blob 落 apps/web/blob-report，随 blob-report-server
  // artifact 上传），line 保留实时可读输出；本地维持 list 不产 blob。
  reporter: process.env.CI ? [['blob'], ['line']] : [['list']],
  webServer: {
    command: `node ${join(configDir, 'e2e-server/fixtures.mjs')} && exec ${BIN} serve --root ${FIXTURE} --web-dist ${WEB_DIST} --port ${PORT}`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }]
});
