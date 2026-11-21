/**
 * e2e-server 侧 server 二进制路径解析（**唯一入口**）。
 *
 * 为什么要有这一层：e2e-server 曾有 13 处硬编码 `server/target/release/vviewer`。
 * CI 只下发 debug 产物（artifact `e2e-server-bin` → `server/target/debug/vviewer`），
 * 未 env 化的 spec 在 CI 里 spawn release 路径必 ENOENT——「本地全绿」与「CI 全红」
 * 同时成立。故 13 处统一走 `VV_E2E_SERVER_BIN`。
 *
 * 缺省仍指 release（**本地行为不变**：本地开发跑 e2e-server 不必设 env）。
 *
 * repoRoot 由 `import.meta.url` 推导，**不依赖进程 cwd**：playwright 进程 cwd 是
 * `apps/web`（`pnpm --filter web exec pwd` 实测），CI 的 `run:` 步骤 cwd 是仓库根
 * ——相对路径会一边通过存在性断言、一边在启动时 ENOENT。故 `VV_E2E_SERVER_BIN`
 * 在 CI 与本地都必须给**绝对路径**。
 *
 * 注意（`.mjs` / config 侧）：`fixtures.mjs`（ESM `.mjs`）与
 * `playwright.server.config.ts`（`apps/web/` 根）各自按同一 env 变量**就地**解析，
 * 不 import 本文件——`apps/web/tsconfig.e2e.json` 无 `allowJs`，`.ts` 侧 import
 * `.mjs` 会直接 TS7016（`pnpm run typecheck` 红）。
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * e2e-server 侧 server 二进制路径：CI 用 `VV_E2E_SERVER_BIN` 指向 debug 产物，
 * 缺省仍指本地 release（本地行为不变）。repoRoot 由 `import.meta.url` 推导，
 * **不依赖进程 cwd**（playwright 进程 cwd 是 `apps/web`，CI 的 `run:` 步骤 cwd 是
 * 仓库根，两者不同——相对路径会一边通过存在性断言、一边在启动时 ENOENT）。
 */
export const SERVER_BIN =
  process.env.VV_E2E_SERVER_BIN ??
  join(dirname(fileURLToPath(import.meta.url)), '../../../server/target/release/vviewer');
