import { test, expect, type Locator, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gotoGroup, openSettings } from './settings-center';

/**
 * b-about-build-info —— 关于节「构建信息」块的两个降级态黑盒锚：
 * - SC-22 整体缺席态：构建期无 git 身份（commit 与 tag 皆显式空串）→ 整块（「构建信息」
 *   label + 提交行 + 标签行 + 三外链）不渲染，关于节其余内容照常；
 * - SC-23 标签行缺席态：commit 在场而 tag 不可得（HEAD 未被任何 tag 精确命中）→ 只有
 *   提交行，标签行与「（源码）」链接整体缺席。
 *
 * 为什么不能复用主套件 4173 的产物：构建身份经 vite define 在编译期注入
 * （apps/web/vite.config.ts 的 __BUILD_COMMIT__ / __BUILD_TAG__），运行时不可切换；
 * 主 e2e 构建（build:e2e）恒注入 VV_BUILD_COMMIT=abc1234 + VV_BUILD_TAG=v9.9.9-e2e
 * → 两个降级态在该产物里物理上不可能出现。故由构建变体产出两份独立产物：
 * - apps/web/build-variant-no-commit（VV_BUILD_VARIANT=no-commit，VV_BUILD_COMMIT=
 *   VV_BUILD_TAG= 双显式空串；显式空串 = 显式不可得、不回退 git 探测——unset 才会
 *   探测并拿到真实 commit）；
 * - apps/web/build-variant-no-tag（VV_BUILD_VARIANT=no-tag，VV_BUILD_COMMIT=abc1234，
 *   VV_BUILD_TAG= 显式空串）。
 * 构建入口：pnpm --filter web build:e2e:variants（变体目录不触碰主产物，见 .gitignore）。
 *
 * 伺服面为 spec 内自建（node:http 静态伺服，listen(0) 取临时端口、独立 origin）——
 * 不占 4173，不依赖 playwright.config 的 webServer；服务的是 adapter-static 部署
 * 产物（与线上 / server --web-dist 同一形态）。不要用 helpers.ts 的 waitAppMounted：
 * 其 page.goto('/') 走 baseURL=4173（主套件 preview），会打到主产物而非变体 origin。
 *
 * serviceWorkers: 'block'：求确定性（同 b-grammar-spa-fallback.spec.ts；PWA SW 会拦截
 * 同源请求使 page.route 失效）。
 *
 * CDN 请求纪律：变体构建与主 e2e 构建同 env（VV_GRAMMAR_CDN 指向 cdn.grammars.test），
 * 每个用例先 route abort 该域，杜绝外网抖动。
 *
 * 缺件语义：本地未构建变体时 test.skip（消息写明构建命令）；CI 下（process.env.CI 为真）
 * 缺件硬失败——与 tools/check-e2e-surfaces.mjs 的分片消费面自检双保险。
 */

test.use({ serviceWorkers: 'block' });

const VARIANT_NO_COMMIT_DIR = fileURLToPath(new URL('../build-variant-no-commit', import.meta.url));
const VARIANT_NO_TAG_DIR = fileURLToPath(new URL('../build-variant-no-tag', import.meta.url));

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.scm': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json'
};

interface StaticServer {
  /** 伺服根（http://127.0.0.1:<listen(0) 临时端口>） */
  base: string;
  close(): Promise<void>;
}

/** 起一台只读静态伺服（形态照 b-sw-runtime-cache.spec.ts 的 startFixture，去掉合成探针与换版改写） */
async function startStatic(dir: string): Promise<StaticServer> {
  const root = resolve(dir);
  const server = createServer((req, res) => {
    void (async () => {
      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
      } catch {
        pathname = '/';
      }
      const file = resolve(root, '.' + pathname);
      // 越界防护：解码后的路径解析结果必须仍在伺服根内（防 ../ 逃逸）
      if (file !== root && !file.startsWith(root + sep)) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('forbidden');
        return;
      }
      const target = pathname === '/' ? join(root, 'index.html') : file;
      let data: Buffer | null = await readFile(target).catch(() => null);
      if (data === null) {
        // adapter-static 部署形态（fallback: 'index.html'）：只对导航请求（Accept 含
        // text/html）回退 index.html，其余未知路径一律 404——避免缺失 JS/wasm 被
        // 200 text/html 掩盖（与 server/src/lib.rs serve_index 收窄后的 SWR-DEF-01 同口径）。
        if ((req.headers.accept ?? '').includes('text/html')) {
          data = await readFile(join(root, 'index.html')).catch(() => null);
        }
        if (data === null) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
        res.end(data);
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[extname(target)] ?? 'application/octet-stream',
        'cache-control': 'no-cache'
      });
      res.end(data);
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end();
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose()))
  };
}

let srvNoCommit: StaticServer | null = null;
let srvNoTag: StaticServer | null = null;

test.beforeAll(async () => {
  if (existsSync(VARIANT_NO_COMMIT_DIR)) srvNoCommit = await startStatic(VARIANT_NO_COMMIT_DIR);
  if (existsSync(VARIANT_NO_TAG_DIR)) srvNoTag = await startStatic(VARIANT_NO_TAG_DIR);
});

test.afterAll(async () => {
  await Promise.all([srvNoCommit?.close(), srvNoTag?.close()]);
});

/** 进入变体 origin 的设置中心「关于」组（CDN 全域 abort + 挂载锚，不走 waitAppMounted） */
async function openAboutOn(page: Page, base: string): Promise<void> {
  await page.route('**/cdn.grammars.test/**', (route) => route.abort());
  await page.goto(`${base}/`);
  await expect(page.locator('.vv-tabbar')).toBeVisible();
  await openSettings(page);
  await gotoGroup(page, '关于');
}

/** 按行内键 span 精确定位关于行（键正则锚定；行级 hasText 是子串语义会多命中） */
function aboutRow(page: Page, key: RegExp): Locator {
  return page.locator('.vv-about-row', {
    has: page.locator('.vv-about-key', { hasText: key })
  });
}

test('SC-22 构建信息块整体缺席：无 git 身份时整块不渲染、关于节其余照常', async ({ page }) => {
  test.skip(
    !existsSync(VARIANT_NO_COMMIT_DIR) && !process.env.CI,
    '构建变体产物缺失（本地）：先跑 pnpm --filter web build:e2e:variants'
  );
  if (srvNoCommit === null) {
    throw new Error('no-commit 变体产物缺失：CI 下必须硬失败（先跑 pnpm --filter web build:e2e:variants）');
  }
  await openAboutOn(page, srvNoCommit.base);

  // 正向防空：关于节确实渲染了（项目信息节 label + 行面 + 仓库/许可两行）——
  // 否则下面的全零负断言会在「整页空白/没切到关于组」时假绿。
  await expect(page.locator('.vv-settings-label', { hasText: '项目信息' })).toBeVisible();
  await expect(page.locator('.vv-about-row').first()).toBeVisible();
  await expect(aboutRow(page, /^仓库$/)).toBeVisible();
  await expect(aboutRow(page, /^许可$/)).toBeVisible();

  // 负断言：构建信息整块（label + 提交行 + 标签行 + 三外链）不渲染
  await expect(page.locator('.vv-settings-label', { hasText: '构建信息' })).toHaveCount(0);
  await expect(aboutRow(page, /^提交$/)).toHaveCount(0);
  await expect(aboutRow(page, /^标签$/)).toHaveCount(0);
  await expect(page.locator('a[href*="github.com/bhxch/vviewer/commit/"]')).toHaveCount(0);
  await expect(page.locator('a[href*="github.com/bhxch/vviewer/tree/"]')).toHaveCount(0);
  await expect(page.locator('a[href*="github.com/bhxch/vviewer/releases/tag/"]')).toHaveCount(0);
});

test('SC-23 标签行缺席：commit 在场而 tag 不可得时只有提交行、无标签行与源码链', async ({ page }) => {
  test.skip(
    !existsSync(VARIANT_NO_TAG_DIR) && !process.env.CI,
    '构建变体产物缺失（本地）：先跑 pnpm --filter web build:e2e:variants'
  );
  if (srvNoTag === null) {
    throw new Error('no-tag 变体产物缺失：CI 下必须硬失败（先跑 pnpm --filter web build:e2e:variants）');
  }
  await openAboutOn(page, srvNoTag.base);

  // 正向：构建块在场（commit 注入有效）且关于节已渲染（防空）
  await expect(page.locator('.vv-settings-label', { hasText: '构建信息' })).toBeVisible();
  await expect(page.locator('.vv-settings-label', { hasText: '项目信息' })).toBeVisible();
  const commitRow = aboutRow(page, /^提交$/);
  await expect(commitRow).toHaveCount(1);
  await expect(commitRow.locator('a')).toHaveAttribute(
    'href',
    'https://github.com/bhxch/vviewer/commit/abc1234'
  );
  await expect(commitRow.locator('a')).toHaveText('abc1234');

  // 负断言：标签行与「（源码）」链整体缺席（href 前缀 + 可见文本两路双保险）
  await expect(aboutRow(page, /^标签$/)).toHaveCount(0);
  await expect(page.locator('a[href*="github.com/bhxch/vviewer/releases/tag/"]')).toHaveCount(0);
  await expect(page.locator('a[href*="github.com/bhxch/vviewer/tree/"]')).toHaveCount(0);
  await expect(page.getByText('（源码）', { exact: true })).toHaveCount(0);
});
