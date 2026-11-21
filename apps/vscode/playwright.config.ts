// playwright.config.ts — VSCode 扩展 **webview 侧** e2e 配置（spec §11.2 M13 / 计划 Task 35）。
//
// 覆盖面严格限定 webview 侧（main.ts / assemble.ts / toc.ts / highlight.ts / diagramGate.ts /
// links.ts）：宿主侧（editorProvider.ts / webviewPanel.ts）需要真 VSCode API，本套件不覆盖
// （宿主侧的 vscode-free 纯函数另有既有 vitest 兜底；webview 侧此前零覆盖）。
//
// **双根 URL 布局**（钉死，否则夹具页 404 或相对 chunk import 解析基准漂移）：
// - `/` → `apps/vscode/dist/webview/`（产物根：main.js 与 ~130 个 chunk 以**相对路径**互相
//   import → chunk 解析基准 = 模块 URL 所在目录）；
// - `/__fixture__/` → `apps/vscode/e2e/fixtures/`（夹具页单独一根，**不放进产物根**——
//   放进产物根会让「产物面」断言与夹具面混为一谈）。
// 夹具页以**绝对路径**引产物（`<script type="module" src="/main.js">`）：模块 URL 固定为
// `http://127.0.0.1:<port>/main.js` → 其相对 chunk import 一律解析到 `/`（产物根）。
// 若改相对路径（`./main.js`），模块 URL 变成 `/__fixture__/main.js` → chunk 解析基准漂移到
// 夹具根 → 全部 chunk 404（且**误判成「webview 侧渲染成功」**——故 spec 侧强制断言
// chunk 请求全 200）。
//
// 静态伺服零外部依赖：node 内建模块内联在 webServer 命令里（CI 不必另装静态伺服包）。
import { defineConfig } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const configDir = dirname(fileURLToPath(import.meta.url));
/** 产物根（webview bundle + chunk + 资产；`pnpm build:vscode` 产出，不入库） */
const WEBVIEW_DIR = join(configDir, 'dist/webview');
/** 夹具根（夹具页；入库） */
const FIXTURE_DIR = join(configDir, 'e2e/fixtures');
/** 端口与 web 侧错开（web e2e 4173 / e2e-server 4174） */
const PORT = 4175;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * 静态伺服源（webServer 内联启动）。
 *
 * 两根映射：`/__fixture__/*` → 夹具根，其余 → 产物根。目录穿越按 resolve 后的前缀校验
 * 拦掉；MIME 按扩展名给（`.js` 必须 `text/javascript`——否则 ESM 模块被浏览器拒收）。
 */
const STATIC_SERVER_SOURCE = `
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const WEBVIEW_DIR = ${JSON.stringify(WEBVIEW_DIR)};
const FIXTURE_DIR = ${JSON.stringify(FIXTURE_DIR)};
const PORT = ${PORT};

const MIME = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".map": "application/json",
  ".wasm": "application/wasm",
  ".html": "text/html; charset=utf-8",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

http
  .createServer((req, res) => {
    const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
    const isFixture = pathname.startsWith("/__fixture__/");
    const base = isFixture ? FIXTURE_DIR : WEBVIEW_DIR;
    const rel = isFixture ? pathname.slice("/__fixture__/".length) : pathname.slice(1);
    const target = path.resolve(base, rel);
    if (target !== base && !target.startsWith(base + path.sep)) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("forbidden");
      return;
    }
    fs.readFile(target, (err, data) => {
      if (err) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("not found");
        return;
      }
      res.writeHead(200, {
        "content-type": MIME[path.extname(target).toLowerCase()] || "application/octet-stream",
        "content-length": data.length,
        "cache-control": "no-store"
      });
      res.end(data);
    });
  })
  .listen(PORT, "127.0.0.1");
`;

export default defineConfig({
  testDir: './e2e',
  // 单 worker：webview 侧的宿主桩与页面状态一一对应（每例独立页面，单 worker 亦避免
  // 端口与静态伺服争抢；用例量小，无并发收益）
  workers: 1,
  // 共享机器外部负载波动，瞬态失败重试一次（与 apps/web 两套 config 同口径）
  retries: 1,
  // 本套件不入 e2e-report 聚合（blob 面属 web 侧 e2e/e2e-server 两 job 的消费面）——
  // CI 用 line 紧凑输出，本地用 list 逐例展开
  reporter: process.env.CI ? [['line']] : [['list']],
  use: {
    baseURL: BASE_URL,
    // CI 失败用例留 trace（网络面板/DOM 快照——远程取证面）；本地不落盘
    trace: process.env.CI ? 'retain-on-failure' : undefined
  },
  webServer: {
    // 内联静态伺服（node 内建模块，零外部依赖）：双根 URL 布局见文件头注释
    command: `node --input-type=module -e '${STATIC_SERVER_SOURCE}'`,
    // 就绪探针取夹具页（双根都在场的最小证据；只探产物根会漏「夹具根未映射」）
    url: `${BASE_URL}/__fixture__/webview.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }]
});
