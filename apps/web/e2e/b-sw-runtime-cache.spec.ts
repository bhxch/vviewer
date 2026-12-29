import { test, expect, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { parseRoutes, resolveRoute, literalPrefix, type RouteRow } from './sw-route-helpers';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * b-sw-runtime-cache —— SW 运行时缓存路由域（SWR-ROUTE-01~16 / SWR-TABLE-01~03 /
 * SWR-MIRROR-01 / SWR-EXP-01 / SWR-CLEAN-01~03 / SWR-DATA-01~02 / SWR-AUTO-01 /
 * WTS-03）。
 *
 * 覆盖对象：apps/web/vite.config.ts 的 workbox `runtimeCaching` 路由表（先匹配先赢，
 * 数组顺序即优先级）与 `genSwCleanup` 跨版本清理脚本（构建期生成 static/vv-sw-cleanup.js
 * → 烘焙进产物 apps/web/build/vv-sw-cleanup.js）。
 *
 * 装置（**域特有装置**自建在本文件内——本域 e2e 铁律：伺服面/探针/换版模拟自建，
 * 避免域间文件冲突；既有 helper 只读引用白名单为 ./b-markdown-html-docs-helpers、
 * ./drawer、./settings-center、./helpers，均不含本域所需的「伺服构建产物 + 合成探针 +
 * 产物内 REV 改写」装置。serverHarness.ts 是 m5/m6 的 Rust 进程 harness（cargo build +
 * spawn vviewer 二进制 + /api/health 轮询），它伺服的是文件服务根目录而非构建产物目录，
 * 且未知路径走 server/src/lib.rs `serve_index` 的 SPA fallback（SWR-DEF-01 收窄后仅
 * 导航请求回 index.html，fetch 形态一律 404），无法提供本域需要的「指定路径精确
 * 200/404 应答」合成面，故本域自建静态伺服面）：
 * - 假静态服务器：node:http 伺服 apps/web/build 产物 + 合成探针路径（200/404 合成
 *   应答，含修复后服务端契约——非导航 fetch 的未知资产 404），记录每路径命中次数
 *   （用于「二次访问不再回源」的 CacheFirst 判定）。端口取临时端口（listen(0)），
 *   不与 playwright webServer 的 4173 冲突。
 * - SW 控制权：走产品自身的注册通道（src/routes/+layout.svelte:13 registerSW），等
 *   activated + controller 在位 + precache 填充后开始断言。
 * - 换版模拟：伺服面把 sw.js / vv-sw-cleanup.js 内的 BUILD_REVISION 全量替换后再交付
 *   （真实换版时这两个产物随部署同步换新），配合 reload 即「部署换版」（同 BUG-60 锚手法）。
 * - 产物层路由解析器（parseRoutes / resolveRoute / literalPrefix + RouteRow 类型）：
 *   **域无关的纯函数**，零逻辑改动抽到共享 helper `./sw-route-helpers`（非 spec 文件 →
 *   Playwright testMatch 不收，不影响 `--list` 的 files 计数；helper 可跨 spec 导入，
 *   spec 之间不可互导——口径见 docs/e2e/README.md §3.2 第 7 条）。
 *
 * 断言纪律：
 * - SW 缓存一律用 caches API 断言（page.route 对经 SW 的请求恒为 0——请求由 SW 的
 *   fetch 事件发起，不进页面网络栈）。
 * - 不写死注册面数量；路由归属用「族前缀 + 恰好一个持有者」表达。
 * - 产物层路由归属按 workbox `RegExpRoute` 语义判定：**同源只要求命中，跨域额外要求
 *   match.index === 0**（grammar 路由是路径型规则 `/\/grammars\/.*\.wasm$/`，对同源
 *   URL 的匹配位置天然非 0 → 同源仍命中；跨域 CDN 档由 L9 新增的锚 host 专用路由
 *   （vite.config.ts GRAMMAR_CDN_RUNTIME_CACHING，unpkg/cn/default env 三组）在
 *   index===0 承接——SWR-ROUTE-11/12/13 钉语义，原「跨域不入缓存」锚已随 L9 翻转）。
 * - 锚 host 专用路由的**后缀判别**（`[^?#]*\.wasm$` / `manifest\.json$` / `[^?#]*\.scm$`）
 *   由 SWR-ROUTE-16 钉住：wasm 入 vv-grammars-*、manifest.json 入 vv-grammars-*（显式
 *   manifest 路由，spec 2026-12-24 §5.3 PWA 缓存）、sibling queries/*.scm 入 vv-queries-*，
 *   而 package.json 等同前缀非白名单资源仍不被任何 vv-* 族收走——后缀被写宽
 *   （去掉 `\.wasm$` 收任意文件）时既有断言仍全绿。
 * - 产物层断言（路由表 / 清理正则）读 apps/web/build 产物——CI 由 e2e-prep job 的
 *   `pnpm --filter web build` 步产出（.github/workflows/ci.yml:167-169），随
 *   e2e-web-static artifact 下发到分片 runner，产物为当次构建。
 *
 * 真实产品缺陷已修、锚转正式断言（docs/e2e/README.md §3.2 第 4 条口径）：
 * - SWR-CLEAN-01 / SWR-CLEAN-02：genSwCleanup 的 current 清单含 vv-worker-wasm
 *   （vite.config.ts:130），但 activate 里的删除正则曾漏了该族（vite.config.ts:148
 *   的 /^(vv-grammars|vv-runtime|vv-queries|vv-diagram-svgbob|vv-cdn-engines|
 *   vv-foreign-assets)-/）→ 旧 REV 的 vv-worker-wasm-* 缓存永久残留（BUG-60 的缓存
 *   卫生不变量在残余 A7 路由上失效）。**已修**：删除正则补入 vv-worker-wasm 族，
 *   两条锚由 test.fixme 转正式断言（断言原文未弱化）。
 * - SWR-ROUTE-07（SWR-DEF-01）：真实后端曾对未知且非 .scm/.wasm 的路径返回 200 +
 *   index.html（server/src/lib.rs SPA fallback），被 /file-viewer-assets/ 路由的
 *   cacheableResponse{statuses:[200]}（vite.config.ts:777-784）收进 vv-foreign-assets
 *   缓存。**已修（服务端 Accept 收窄）**：serve_index 只对导航请求（Accept 含
 *   text/html）回 index.html，其余（fetch/XHR 的通配 Accept、资源加载、缺头）一律 404——
 *   cacheableResponse 只拦非 200，SPA fallback 的 200 HTML 由服务端 Accept 收窄治理
 *   （SW 层无法按 content-type 过滤：generateSW 不支持自定义 cacheWillUpdate plugin）。
 *   本锚转正式断言（断言面改为修复后契约：未知资产 fetch 得 404、零缓存条目），
 *   服务端契约由 cargo 集成锚（server/tests/health.rs spa_fallback_gated_on_navigation_accept）
 *   守住；本域自建伺服面同步改为修复后契约（swr-spa.js → 404）。
 *
 * 旁证（SWR-EXP-01 反面）：workbox 的 runtimeCaching 配了 expiration 选项即由
 * workbox-build 自动注入 ExpirationPlugin，族内条目数受 maxEntries 压制、LRU 逐出
 * 可实证——故该锚为正式断言，不占位。
 *
 * 与既有锚的边界（详见 docs/e2e/sw-runtime-cache.md §2.3）：
 * - BUG-60 锚（t-pwa.spec.ts:736-881）拥有「grammars/runtime/queries 三族换版清理」；
 *   本域 SWR-CLEAN-01 只钉新增族 vv-worker-wasm 的同机制表现，控制组仅保留一条
 *   「清理动作确实执行过」的最小判据（排除「清理整体没跑」的另一种解释）。
 * - PWA-03/fix-pwa 锚拥有「打开语言文件后某族缓存被创建」；本域 SWR-ROUTE-04 钉的是
 *   「URL → 缓存族的唯一归属」映射口径（含既有锚零覆盖的 svgbob 族）。
 * - check-pwa-build.mjs:67-77 拥有「cacheName 族存在」；foreignAssets.test.ts:126-139
 *   拥有「源码文本序」；本域 SWR-TABLE-01 拥有「产物层按 workbox 匹配语义解析首个命中
 *   路由」的运行语义面（含 method / statuses / 过期配额）。
 * - **注册序**（grammar CDN 展开区 vs jsdelivr 通配路由）此前零锚——e2e/CI 构建注入的
 *   VV_GRAMMAR_CDN 是 cdn.grammars.test 域，与 jsdelivr 通配不冲突 → 把展开区移到
 *   通配之后 e2e 与 CI 全绿，而 release 形态（default 档 base 在 jsdelivr 域）会把
 *   grammar wasm 截进 vv-cdn-engines 的 48 条配额（而非 vv-grammars 的 500 条）。
 *   本域 SWR-TABLE-03 钉该**注册序不变量**（产物层索引序 + 逐基首个命中族）。
 * - **运行时 wasm 更名的旧名残留**（web-tree-sitter 0.25 → 0.27，commit 2be93a1：运行时
 *   wasm 文件名 tree-sitter.wasm → web-tree-sitter.wasm）此前零锚——CI 缓存旧 key restore
 *   会把 0.25 的 tree-sitter.wasm 放回 apps/web/static/（该文件被 gitignore 的 wasm 通配
 *   排除，git status 看不见）→ SvelteKit 静态目录自动拷贝 → 产物里新旧两个 runtime 并存。
 *   本域 WTS-03 钉该**只认新名**的不变量（产物层路由表 + 三个目录面的文件存在性）。
 */

/** 构建产物目录（apps/web/build）——SW 产物与运行时缓存路由的来源 */
const BUILD_DIR = fileURLToPath(new URL('../build', import.meta.url));

/**
 * 源码静态目录（apps/web/static）——构建期 static/ 拷贝的**输入面**。
 * 运行时 wasm（web-tree-sitter.wasm）由 gen:grammars 从 node_modules 拷入此处
 * （不入库），SvelteKit 构建期再自动拷进 client 树与部署产物。
 */
const STATIC_DIR = fileURLToPath(new URL('../static', import.meta.url));

/**
 * kit client 树（apps/web/.svelte-kit/output/client）——preview 伺服面（wasm 拷贝物在内）。
 * 与部署产物目录同源于一次构建，两面并列可覆盖「产物面已更名、client 树仍是旧名」的形态。
 */
const CLIENT_TREE_DIR = fileURLToPath(new URL('../.svelte-kit/output/client', import.meta.url));

/** 合成 wasm 字节（最小 wasm 头，路由判定不消费内容） */
const WASM_BYTES = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

interface Synthetic {
  status: number;
  type: string;
  body: Buffer;
}

/**
 * 合成探针路径（仅本域装置）：命中 SW 运行时路由的 URL 形态，服务端自造应答，
 * 避免依赖外网与真实资产内容。404 探针专测 cacheableResponse 只收 200——
 * swr-missing.wasm 是通用 404 形态；swr-spa.js 模拟**修复后**的服务端契约
 * （SWR-DEF-01：server/src/lib.rs `serve_index` 的 SPA fallback 收窄为只对导航
 * 请求生效——Accept 含 text/html 才回 index.html，非导航 fetch 的未知资产路径
 * 一律 404。缺陷态曾回 200 HTML 被 vv-foreign-assets 缓存，历史见
 * docs/e2e/sw-runtime-cache.md §3.2）。vv-runtime 族探针
 * （/yN/libarchive/libarchive.wasm 与 /zN/web-tree-sitter.wasm）用于 LRU 逐出场景——
 * tree-sitter 与 libarchive 两条路由共用 vv-runtime-<REV>，同族条目互相挤占
 * 同一份 maxEntries 配额。
 */
const SYNTHETIC: Record<string, Synthetic> = {
  '/grammars/swr-probe.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES },
  '/queries/swr-probe/highlight.scm': { status: 200, type: 'text/plain', body: Buffer.from('(comment)\n') },
  '/_app/immutable/assets/svgbob_wasm_bg.swrprobe.wasm': {
    status: 200,
    type: 'application/wasm',
    body: WASM_BYTES
  },
  '/_app/immutable/workers/assets/swr-probe.wasm': {
    status: 200,
    type: 'application/wasm',
    body: WASM_BYTES
  },
  '/file-viewer-assets/swr-probe.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES },
  '/file-viewer-assets/swr-missing.wasm': {
    status: 404,
    type: 'text/plain',
    body: Buffer.from('not deployed\n')
  },
  // 修复后服务端契约（SWR-DEF-01，server/src/lib.rs serve_index Accept 收窄）：
  // 非导航 fetch 的未知资产路径 404——原缺陷态为 200 + text/html（SPA fallback），
  // 曾被 vv-foreign-assets 缓存收留
  '/file-viewer-assets/swr-spa.js': {
    status: 404,
    type: 'text/plain',
    body: Buffer.from('not deployed\n')
  },
  '/y1/libarchive/libarchive.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES },
  '/y2/libarchive/libarchive.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES },
  '/y3/libarchive/libarchive.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES },
  '/z1/web-tree-sitter.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES },
  '/z2/web-tree-sitter.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES },
  '/z3/web-tree-sitter.wasm': { status: 200, type: 'application/wasm', body: WASM_BYTES }
};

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

interface Fixture {
  /** 服务器基址（http://127.0.0.1:<临时端口>） */
  base: string;
  /** 某路径被请求的次数（CacheFirst 二次命中的判据） */
  hits(path: string): number;
  /**
   * 部署换版模拟：把 sw.js / vv-sw-cleanup.js 内的 BUILD_REVISION 全量替换
   * （真实换版时这两个产物随部署同步换新；其余产物内容不变不影响缓存行为）。
   * 传 null 取消替换。
   */
  setRevRewrite(from: string | null, to?: string): void;
  close(): Promise<void>;
}

/** 起一台自建静态服务器：伺服 build 产物 + 合成探针（含修复后服务端契约的 404 形态） */
async function startFixture(dir: string): Promise<Fixture> {
  const hits = new Map<string, number>();
  let revRewrite: { from: string; to: string } | null = null;
  const server = createServer((req, res) => {
    void (async () => {
      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
      } catch {
        pathname = '/';
      }
      if (pathname === '/') pathname = '/index.html';
      hits.set(pathname, (hits.get(pathname) ?? 0) + 1);
      const synth = SYNTHETIC[pathname];
      if (synth) {
        res.writeHead(synth.status, { 'content-type': synth.type, 'cache-control': 'no-cache' });
        res.end(synth.body);
        return;
      }
      const file = join(dir, pathname);
      if (!file.startsWith(dir)) {
        res.writeHead(403, { 'content-type': 'text/plain' }).end('forbidden');
        return;
      }
      if (revRewrite && (pathname === '/sw.js' || pathname === '/vv-sw-cleanup.js')) {
        const text = (await readFile(file)).toString('utf8');
        res.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-cache' });
        res.end(text.split(revRewrite.from).join(revRewrite.to));
        return;
      }
      const data = await readFile(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-cache'
      });
      res.end(data);
    })().catch(() => {
      if (!res.headersSent) res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    hits: (p: string) => hits.get(p) ?? 0,
    setRevRewrite: (from: string | null, to?: string) => {
      revRewrite = from !== null && to !== undefined ? { from, to } : null;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      })
  };
}

/** SW 首装激活/控制权交接窗口内 evaluate 会命中未就绪文档——折叠为 null 让外层 poll 重试 */
async function safeEval<T>(page: Page, fn: () => T | Promise<T>): Promise<T | null> {
  try {
    const v = await page.evaluate(fn);
    return (v ?? null) as T | null;
  } catch {
    return null;
  }
}

/** 等 SW activated、控制权交接完成（controller 在位）且 precache 填充 */
async function waitSwActivated(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const s = await safeEval(page, async () => {
          const reg = await navigator.serviceWorker.ready;
          const keys = await caches.keys();
          const precache = keys.find((k) => k.startsWith('workbox-precache')) ?? null;
          const entries = precache ? (await (await caches.open(precache)).keys()).length : 0;
          return {
            activated: reg.active?.state === 'activated',
            controlled: navigator.serviceWorker.controller !== null,
            entries
          };
        });
        if (!s || !s.activated || !s.controlled) return null;
        return s.entries;
      },
      { timeout: 60_000, message: '等待 SW activated、controller 在位且 precache 填充' }
    )
    .toBeGreaterThan(10);
}

/** 经页面发起一次 fetch（经 SW 路由），返回状态码/应答类型；网络层失败折叠为 status=-1 */
async function probe(
  page: Page,
  url: string,
  init?: { mode?: 'cors' | 'no-cors' }
): Promise<{ status: number; type: string; error: string | null }> {
  return page.evaluate(async ({ u, mode }) => {
    try {
      const r = await fetch(u, mode ? { mode } : undefined);
      return { status: r.status, type: r.type, error: null };
    } catch (e) {
      return { status: -1, type: 'error', error: e instanceof Error ? e.message : String(e) };
    }
  }, { u: url, mode: init?.mode });
}

/**
 * 经页面发起一次 fetch 并取回应答正文（跨域假 CDN 的合成标记核对用）——
 * 网络层失败折叠为 status=-1。用于「请求真的发出且被本地装置应答」的防空断言
 * （否则「某 URL 不入缓存」可能因请求根本没落地而恒真）。
 */
async function probeText(
  page: Page,
  url: string
): Promise<{ status: number; body: string; error: string | null }> {
  return page.evaluate(async (u) => {
    try {
      const r = await fetch(u);
      return { status: r.status, body: await r.text(), error: null };
    } catch (e) {
      return { status: -1, body: '', error: e instanceof Error ? e.message : String(e) };
    }
  }, url);
}

/** 枚举持有某 URL 的 vv-* 运行时缓存名（不含 precache 族） */
async function vvHolders(page: Page, url: string): Promise<string[]> {
  return page.evaluate(async (u) => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith('vv-')) continue;
      const cache = await caches.open(name);
      if (await cache.match(u)) out.push(name);
    }
    return out;
  }, url);
}

/**
 * 枚举所有 vv-* 运行时缓存族内的条目 URL（族名 + URL 对）——负向扫描面
 * （「某形态的 URL 不被任何 vv-* 族收走」类断言用；precache 族 `workbox-precache-*`
 * 按本域口径不混入，见 docs/e2e/sw-runtime-cache.md §4.2「断言对象」）。
 */
async function vvEntries(page: Page): Promise<{ family: string; url: string }[]> {
  return page.evaluate(async () => {
    const out: { family: string; url: string }[] = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith('vv-')) continue;
      const cache = await caches.open(name);
      for (const req of await cache.keys()) out.push({ family: name, url: req.url });
    }
    return out;
  });
}

/** 统计某族（cacheName 前缀）内的条目总数——LRU 配额断言用 */
async function familyEntryCount(page: Page, prefix: string): Promise<number> {
  return page.evaluate(async (p) => {
    let n = 0;
    for (const name of await caches.keys()) {
      if (!name.startsWith(p)) continue;
      n += (await (await caches.open(name)).keys()).length;
    }
    return n;
  }, prefix);
}

/** 统计给定 URL 列表中仍被该族缓存持有的条数——LRU 逐出断言用 */
async function familyHeldCount(page: Page, prefix: string, urls: string[]): Promise<number> {
  return page.evaluate(
    async ({ p, list }) => {
      let n = 0;
      for (const name of await caches.keys()) {
        if (!name.startsWith(p)) continue;
        const cache = await caches.open(name);
        for (const u of list) if (await cache.match(u)) n += 1;
      }
      return n;
    },
    { p: prefix, list: urls }
  );
}

/** 全部缓存名快照；evaluate 失败（换版 reload 窗口）返回 null 以区别于「空列表」 */
async function cacheNames(page: Page): Promise<string[] | null> {
  return safeEval(page, () => caches.keys());
}

/**
 * 产物层路由解析器（`parseRoutes` / `resolveRoute` / `literalPrefix` + `RouteRow` 类型）
 * 已抽到共享 helper `./sw-route-helpers`（非 spec 文件 → Playwright `testMatch` 不收，
 * 不影响 `--list` 的 files 计数）。**零逻辑改动迁出**，只加一处加固：`parseRoutes`
 * 解析到 0 条路由时显式抛错（workbox 升级改压缩形态会让解析器静默失配，失效形态是
 * 「解析到 0 条」而非明确报错）。helper 的注释里另钉死 `resolveRoute` 的「跨域**且**
 * match.index !== 0 时不接管」语义——`index === 0` 只是**跨域时**的附加条件，同源不要求。
 */

/** 枚举构建产物的客户端 JS 文件（读注入字面量用） */
function builtClientJsFiles(): string[] {
  const root = join(BUILD_DIR, '_app', 'immutable');
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith('.js')) files.push(p);
    }
  };
  walk(root);
  return files;
}

/** 从构建产物的注入字面量读出构建期 env 值（vite define 注入 import.meta.env） */
function readBuildEnvValue(key: string): string | null {
  for (const f of builtClientJsFiles()) {
    const text = readFileSync(f, 'utf8');
    const m = new RegExp(key + ':(["\'`])([^"\'`]*)\\1').exec(text);
    if (m) return m[2] ?? '';
  }
  return null;
}

test.describe('b-sw-runtime-cache SW 运行时缓存路由（自建静态伺服面 + caches API 断言）', () => {
  let fixture: Fixture;

  test.beforeAll(async () => {
    fixture = await startFixture(BUILD_DIR);
  });

  test.afterAll(async () => {
    await fixture.close();
  });

  test('SWR-ROUTE-01: worker 图同源 wasm（残余 A7）落 vv-worker-wasm-*，二次不回源且断网后仍可取回', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await page.goto(fixture.base);
    await waitSwActivated(page);

    const path = '/_app/immutable/workers/assets/swr-probe.wasm';
    const url = `${fixture.base}${path}`;
    const first = await probe(page, url);
    expect(first.status, `worker wasm 探针应 200（实际 ${first.error ?? first.status}）`).toBe(200);

    // 落位断言：恰好一个 vv-* 运行时缓存持有该 URL（族归属唯一，不被别的族截胡）
    await expect
      .poll(async () => (await vvHolders(page, url)).length, {
        timeout: 20_000,
        message: '等待 worker wasm 进运行时缓存'
      })
      .toBe(1);
    const holders = await vvHolders(page, url);
    expect(
      holders[0],
      'worker 图 wasm 应归 vv-worker-wasm-* 族（vite.config.ts:729-735 残余 A7 路由）'
    ).toMatch(/^vv-worker-wasm-/);

    // CacheFirst 语义：第二次 fetch 由缓存应答，服务端不再收到请求
    const hitsBefore = fixture.hits(path);
    const second = await probe(page, url);
    expect(second.status, '二次 fetch 应命中缓存返回 200').toBe(200);
    expect(
      fixture.hits(path),
      '二次 fetch 不应回源（CacheFirst 命中运行时缓存；服务端 no-cache 头确保无 HTTP 缓存兜底）'
    ).toBe(hitsBefore);

    // 离线二次可用性（本路由自述收益：own 面 worker 的 wasm 随本路由获得离线可用性，
    // vite.config.ts:726-728）：断网后同一 URL 仍应从运行时缓存应答 200
    await page.context().setOffline(true);
    try {
      const offline = await probe(page, url);
      expect(
        offline.status,
        `断网后应从 vv-worker-wasm-* 运行时缓存取回 200（实际 ${offline.error ?? offline.status}）`
      ).toBe(200);
    } finally {
      await page.context().setOffline(false);
    }
  });

  test('SWR-ROUTE-02: foreign 资产同源预留槽落 vv-foreign-assets-*（与 CDN 路由同族计账）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await page.goto(fixture.base);
    await waitSwActivated(page);

    const path = '/file-viewer-assets/swr-probe.wasm';
    const url = `${fixture.base}${path}`;
    const r = await probe(page, url);
    expect(r.status, `同源预留槽探针应 200（实际 ${r.error ?? r.status}）`).toBe(200);

    await expect
      .poll(async () => (await vvHolders(page, url)).length, {
        timeout: 20_000,
        message: '等待同源预留槽资产进运行时缓存'
      })
      .toBe(1);
    const holders = await vvHolders(page, url);
    expect(
      holders[0],
      '同源预留槽 /file-viewer-assets/ 应归 vv-foreign-assets-* 族（vite.config.ts:774-785）'
    ).toMatch(/^vv-foreign-assets-/);
  });

  test('SWR-ROUTE-03: 路由命中的非 200 应答不入运行时缓存（cacheableResponse 只收 200）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await page.goto(fixture.base);
    await waitSwActivated(page);

    const missPath = '/file-viewer-assets/swr-missing.wasm';
    const missUrl = `${fixture.base}${missPath}`;
    const r = await probe(page, missUrl);
    expect(r.status, '404 应原样透传给页面（不被 SW 拦成网络错误）').toBe(404);

    // 同族 200 探针：其入缓存即证明该路由的 cache.put 通道已跑通（排除时序误判）
    const okPath = '/file-viewer-assets/swr-probe.wasm';
    const okUrl = `${fixture.base}${okPath}`;
    expect((await probe(page, okUrl)).status).toBe(200);
    await expect
      .poll(async () => (await vvHolders(page, okUrl)).length, {
        timeout: 20_000,
        message: '等待同族 200 探针入缓存（证明 put 通道已跑通）'
      })
      .toBe(1);

    expect(
      await vvHolders(page, missUrl),
      '404 应答不得进入任何 vv-* 运行时缓存（cacheableResponse statuses:[200]）'
    ).toEqual([]);
  });

  test('SWR-ROUTE-04: URL → 缓存族的唯一归属（grammars/runtime/queries/svgbob 各归其位）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await page.goto(fixture.base);
    await waitSwActivated(page);

    const cases = [
      { path: '/grammars/swr-probe.wasm', family: 'vv-grammars-' },
      { path: '/web-tree-sitter.wasm', family: 'vv-runtime-' },
      { path: '/libarchive/libarchive.wasm', family: 'vv-runtime-' },
      { path: '/queries/swr-probe/highlight.scm', family: 'vv-queries-' },
      { path: '/_app/immutable/assets/svgbob_wasm_bg.swrprobe.wasm', family: 'vv-diagram-svgbob-' }
    ];
    for (const c of cases) {
      const url = `${fixture.base}${c.path}`;
      const r = await probe(page, url);
      expect(r.status, `${c.path} 应 200（实际 ${r.error ?? r.status}）`).toBe(200);
      await expect
        .poll(async () => (await vvHolders(page, url)).length, {
          timeout: 20_000,
          message: `等待 ${c.path} 进运行时缓存`
        })
        .toBe(1);
      const holders = await vvHolders(page, url);
      expect(holders[0], `${c.path} 应归 ${c.family} 族`).toMatch(
        new RegExp('^' + c.family.replace(/-/g, '\\-'))
      );
    }
  });

  test('SWR-ROUTE-05: jsdelivr foreign 资产直链落 vv-foreign-assets-* 且不被 CDN 通配路由截胡（真网）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    // 跨域 CDN 请求经 SW 的 fetch 事件发起，不进页面网络栈——page.route 拦不到。
    // 可达性探针与断言同口径（页面 fetch，受 CORS 约束）：CDN 撤掉 ACAO 或不可达时
    // 页面 fetch 失败/非 200 → skip，不假红（CDN-01/CDN-04 的 page.request 探针不受
    // CORS 约束，与页面 fetch 不同口径，会把「CORS 缺失」误判成产品缺陷）。
    const url = 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.3.7/package.json';
    await page.goto(fixture.base);
    await waitSwActivated(page);

    // ① opaque 应答（no-cors 模式 → status 0）不得入缓存：statuses:[200] 拒收 status 0。
    // 必须在 cors 探测之前做——同 URL 一旦被 cors 应答缓存，后续请求命中缓存而非网络。
    const opaque = await probe(page, url, { mode: 'no-cors' });
    if (opaque.status === -1) {
      test.skip(true, `CDN 不可达（no-cors 探测失败：${opaque.error ?? '-'}）：SWR-ROUTE-05 依赖真网 jsdelivr`);
    }
    expect(
      opaque.status === 0 || opaque.type === 'opaque',
      `no-cors 应答应为 opaque（status 0 / type=opaque），实际 status=${opaque.status} type=${opaque.type}`
    ).toBe(true);
    expect(
      await vvHolders(page, url),
      'opaque 应答（status 0）不得进入 vv-* 运行时缓存（statuses:[200] 只收 200）'
    ).toEqual([]);

    // ② cors 应答 200 → 归 foreign 族，且不被 jsdelivr 通配路由截胡
    const r = await probe(page, url);
    if (r.status !== 200) {
      test.skip(
        true,
        `CDN 不可达或页面 fetch 被 CORS 拒绝（status=${r.status}, error=${r.error ?? '-'}）：SWR-ROUTE-05 依赖真网 jsdelivr`
      );
    }
    await expect
      .poll(async () => (await vvHolders(page, url)).length, {
        timeout: 20_000,
        message: '等待 jsdelivr foreign 资产进运行时缓存'
      })
      .toBe(1);
    const holders = await vvHolders(page, url);
    expect(
      holders[0],
      'jsdelivr @file-viewer/assets- 直链应归 vv-foreign-assets-* 族（先匹配先赢，不被 jsdelivr 通配路由截胡）'
    ).toMatch(/^vv-foreign-assets-/);
  });

  test('SWR-ROUTE-06: jsdelivr 通配 CDN 引擎路由落 vv-cdn-engines-* 且不被 foreign 路由截胡（真网）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const url = 'https://cdn.jsdelivr.net/npm/lodash@4.17.21/package.json';
    await page.goto(fixture.base);
    await waitSwActivated(page);

    const r = await probe(page, url);
    if (r.status !== 200) {
      test.skip(
        true,
        `CDN 不可达或页面 fetch 被 CORS 拒绝（status=${r.status}, error=${r.error ?? '-'}）：SWR-ROUTE-06 依赖真网 jsdelivr`
      );
    }

    await expect
      .poll(async () => (await vvHolders(page, url)).length, {
        timeout: 20_000,
        message: '等待 jsdelivr 通配路由入缓存'
      })
      .toBe(1);
    const holders = await vvHolders(page, url);
    expect(
      holders[0],
      'jsdelivr 通配 CDN 引擎应归 vv-cdn-engines-* 族（不被 @file-viewer/assets- 专用路由截胡）'
    ).toMatch(/^vv-cdn-engines-/);
  });

  // spec C §3.2（Task 5）：路径型覆盖的运行期锚 + custom 域在线直取边界——
  // grammars 两规则（/grammars/*\*.wasm 与 /queries/）不锚 host，unpkg 形态 URL 天然
  // 命中；foreign/engines 规则 host 锚定 jsdelivr，custom 域（起步语义=在线直取不入
  // 运行时缓存）以「非 jsdelivr 域非 grammars 路径 → 不入缓存」的同构证据锁定。

  test('SWR-ROUTE-08: grammars wasm 路径型规则不锚 host——产物路由字面断言 + 真网 unpkg 可达软锚（拆包档 -p1 后缀、无版本段）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    // 路径型覆盖的证据链（spec C §3.2）：①产物 sw.js 的 grammars wasm 路由正则字面
    // 无 https host 锚（构建期硬证据——unpkg/custom 任何域的 /grammars/*.wasm 均命中；
    // 运行期跨域命中面由 SWR-ROUTE-06 的 jsdelivr 通配跨域入缓存同构证明）；②真网
    // unpkg 形态 URL 可达性软锚（skipIf——wasm 恒 200+ACAO，拆包档位（unpkg preset）
    // 的 wasm 即此形态）。真网跨域缓存写入面在本环境不稳定（curl 实证 200+ACAO+
    // application/wasm 而 vvHolders=0，记台账 Task 5④），不做硬断言。
    //
    // URL 形态订正（2026-11-21，P5 §10.3）：真网 URL 须与实现同形——拆包档包名是
    // `${scope}/vviewer-grammars-full-p${i}`（cdnProfiles.ts 的 GRAMMAR_PACK_NAME +
    // packGrammarsBases，scope 缺省 @bhxch），且 unpkg 档**刻意不带版本段**
    // （cdnProfiles.ts 的 unpkgGrammarsBases：latest 重定向形态）。故取
    // `https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`。
    // 旧字面量 `@bhxch/vviewer-grammars-full@0.1.1` 是**单包 + 版本段**形态，与实现
    // 不同形，而标题却写「拆包档位形态」→ 标题与实现不一致本身是隐性断言失效点
    // （读者按标题以为钉的是拆包档，锚的却是另一个形态）。
    // 注：拆包子包尚未发布（实测 unpkg 对 -p1 返回 404，同仓既有真网软锚
    // b-grammar-layers.spec.ts:345-349 同形态同结论）→ 本用例按 §2.1 走 test.skip
    // 软锚收场（不假红）；本轮价值在**字面量与实现对齐**，不是把它变成可运行的真网断言。
    const swSource = readFileSync(join(BUILD_DIR, 'sw.js'), 'utf8');
    // grammars wasm 路由正则字面无 host 锚（相对路径型）
    expect(swSource).toContain('registerRoute(/\\/grammars\\/.*\\.wasm$/');
    const url = 'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm';
    await page.goto(fixture.base);
    await waitSwActivated(page);
    const r = await probe(page, url);
    test.skip(
      r.status !== 200,
      `unpkg 不可达或页面 fetch 被 CORS 拒绝（status=${r.status}, error=${r.error ?? '-'}）：软锚依赖真网 unpkg`
    );
    expect(r.status).toBe(200);
  });

  test('SWR-ROUTE-09: 非 jsdelivr 域（unpkg）非 grammars 路径资源在线直取不入 vv-* 缓存（foreign/engines custom 域无缓存族的同构证据，真网）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    // foreign/engines 的 custom 档自定义域构建期不可知（SW 规则 host 锚定 jsdelivr）——
    // 起步语义=在线直取不入运行时缓存。以 unpkg 域（非 jsdelivr）非 /grammars/ 路径
    // 资源作同构证据：fetch 200 但不命中任何路由 → 恒不入 vv-* 族
    const url = 'https://unpkg.com/lodash@4.17.21/package.json';
    await page.goto(fixture.base);
    await waitSwActivated(page);
    const r = await probe(page, url);
    if (r.status !== 200) {
      test.skip(
        true,
        `unpkg 不可达或页面 fetch 被 CORS 拒绝（status=${r.status}, error=${r.error ?? '-'}）：SWR-ROUTE-09 依赖真网 unpkg`
      );
    }
    // 直取成功（200 到页面）但不入任何 vv-* 运行时缓存
    expect(r.status).toBe(200);
    await page.waitForTimeout(3_000); // 留出潜在误路由入缓存的窗口
    expect(await vvHolders(page, url), '非 jsdelivr 域资源不得入 vv-* 运行时缓存（在线直取边界）').toEqual([]);
  });

  test('SWR-ROUTE-10: css 型预置字体切片 URL 不入 vv-cdn-engines-*（spec §7 负向前瞻排除——断网回退缺省全域成立 + 引擎 LRU 配额不被挤占，真网）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    // spec §7 落定「切片走普通网络请求不入库不进 SW 缓存」——预置 css 字体
    // （@fontsource/noto-sans-sc、lxgw-wenkai-webfont 等）的切片 URL 命中 jsdelivr
    // 通配前先被负向前瞻排除（vite.config CDN_ENGINES_PATTERN，排除集
    // fontPresets.cssPresetFontPackExclusions 单一来源派生）。真网可达（200+ACAO，
    // builder 实测），skipIf 不可达；缓存面硬断言（可到达面稳定，与 SWR-ROUTE-08
    // 不同——本锚断言「不进缓存」而非「进缓存」，put 不发生即稳定成立）
    const url = 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-sc@5.3.1/index.css';
    await page.goto(fixture.base);
    await waitSwActivated(page);
    const r = await probe(page, url);
    if (r.status !== 200) {
      test.skip(
        true,
        `jsdelivr 不可达或页面 fetch 被 CORS 拒绝（status=${r.status}, error=${r.error ?? '-'}）：SWR-ROUTE-10 依赖真网 jsdelivr`
      );
    }
    await page.waitForTimeout(3_000); // 留出潜在误路由入缓存的窗口
    expect(
      await vvHolders(page, url),
      'css 型预置字体切片不得入 vv-cdn-engines-*（断网回退缺省全域成立，LRU 配额不被挤占）'
    ).toEqual([]);
  });

  test(
    'SWR-ROUTE-07 [SWR-DEF-01 已修: 服务端 fallback 收窄后未知资产 404 不入 foreign 资产缓存]: /file-viewer-assets/ 下未知资产应答不得入运行时缓存',
    async ({ page }) => {
      // 修复后契约（server/src/lib.rs `serve_index` Accept 收窄，SWR-DEF-01）：SPA
      // fallback 只对导航请求生效——非导航 fetch 的未知资产 URL（foreign 资产的真实
      // 形态是 .js）由服务端回 404，404 被 /file-viewer-assets/ 路由的
      // cacheableResponse{statuses:[200]} 拒收。cacheableResponse 只拦非 200；SPA
      // fallback 的 200 HTML 由服务端 Accept 收窄治理（SW 层无法按 content-type 过滤：
      // generateSW 不支持自定义 cacheWillUpdate plugin）。本域伺服面已同步为修复后
      // 契约（swr-spa.js → 404）；服务端契约由 cargo 集成锚
      // （server/tests/health.rs spa_fallback_gated_on_navigation_accept）守住。
      // 缺陷态历史（200 HTML 入缓存）见 docs/e2e/sw-runtime-cache.md §3.2。
      test.setTimeout(120_000);
      await page.goto(fixture.base);
      await waitSwActivated(page);

      const path = '/file-viewer-assets/swr-spa.js';
      const url = `${fixture.base}${path}`;
      const r = await probe(page, url);
      expect(r.status, '修复后服务端对非导航 fetch 的未知资产回 404（Accept 收窄）').toBe(404);

      // 同族 200 探针入缓存即证明 put 通道已跑通（排除时序误判）
      const okUrl = `${fixture.base}/file-viewer-assets/swr-probe.wasm`;
      expect((await probe(page, okUrl)).status).toBe(200);
      await expect
        .poll(async () => (await vvHolders(page, okUrl)).length, {
          timeout: 20_000,
          message: '等待同族 200 探针入缓存（证明 put 通道已跑通）'
        })
        .toBe(1);

      expect(
        await vvHolders(page, url),
        '未知资产的 404 不得进入 vv-foreign-assets 缓存（cacheableResponse 拒收非 200）'
      ).toEqual([]);
    }
  );

  // 产物层「同源命中 / 跨域 CDN 档命中同族」（SWR-ROUTE-11 翻转，L9 修复——原锚
  // 钉「跨域不入缓存」产品事实，2026-11-28 裁决改消除缺陷：spec 2026-11-28 §5.8）。
  // grammar 既有路由是**路径型**规则（`/\/grammars\/.*\.wasm$/`，不锚 host），而
  // workbox 的 `RegExpRoute` 对**跨域** URL 额外要求「匹配位置 index === 0」（同源
  // 只要求命中，见共享 helper `resolveRoute` 的注释与 workbox 产物形态：
  // `s&&(e.origin===location.origin||0===s.index)`）→ 修复前跨域 CDN 档的 wasm 不进
  // 任何 SW 缓存。L9 落地：vite.config.ts 新增锚 host 专用路由（unpkg/cn 逐包 +
  // default 档 env 逐基，GRAMMAR_CDN_RUNTIME_CACHING），跨域 URL 在匹配位置 0 命中
  // 专用路由 → 入 vv-grammars- 族。本用例钉「同源 + 三组跨域档全部命中同族」；
  // custom 档自定义域不命中负对照在 SWR-ROUTE-12（防规则写宽成「unpkg 全站缓存」）。

  test('SWR-ROUTE-11: grammar wasm 的同源与跨域 CDN 档（unpkg/cn/default env 镜像）均命中 vv-grammars- 族（L9 修复）', async () => {
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const origin = 'http://127.0.0.1:4173';

    // ① 同源：路径型规则对同源 URL **只要求命中**（match.index 允许非 0）→ 命中
    //    vv-grammars-* 族。族名拼 BUILD_REVISION（版本 + 分钟级 base36 时间戳，
    //    vite.config.ts:38）→ 每次构建都变，故只钉族前缀、不写死修订号。
    const sameUrl = `${origin}/grammars/bash.wasm`;
    const sameRow = resolveRoute(rows, sameUrl, origin);
    expect(
      sameRow,
      `同源 ${sameUrl} 应命中 grammar 路由（workbox 语义：同源不要求 index===0）`
    ).not.toBeNull();
    expect(sameRow?.cacheName ?? '', '同源 grammar wasm 应归 vv-grammars-* 族').toMatch(
      /^vv-grammars-.+$/
    );

    // ② 跨域 CDN 档（L9 修复后）：锚 host 专用路由在匹配位置 0 命中 → resolveRoute
    //    返回该路由且族为 vv-grammars-*。URL 字面形态与 cdnProfiles.ts 实测一致
    //    （unpkgGrammarsBases / npmmirrorGrammarsBases，scope 缺省 @bhxch——node 实测
    //    见 task-22 报告）。命中行还必须是 `^https://` 锚 host 形态：路径型正则对跨域
    //    URL 匹配位置非 0（workbox 跨域门槛不接管），若有人误删专用路由，此断言红；
    //    若把同源路径型路由改成可跨域接管的全吞形态，SWR-ROUTE-12 负对照会红。
    const crossUrls = [
      // unpkg 档（cdnProfiles.ts unpkgGrammarsBases：@bhxch/vviewer-grammars-full-p1）
      'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm',
      // cn 档（cdnProfiles.ts npmmirrorGrammarsBases：registry.npmmirror.com files 通道）
      'https://registry.npmmirror.com/@bhxch/vviewer-grammars-full-p1/latest/files/grammars/bash.wasm'
    ];
    for (const crossUrl of crossUrls) {
      const row = resolveRoute(rows, crossUrl, origin);
      expect(
        row,
        `跨域 CDN 档 wasm 应命中锚 host 专用路由（L9 修复）：${crossUrl}`
      ).not.toBeNull();
      expect(
        row?.cacheName ?? '',
        `跨域 CDN 档 wasm 应归 vv-grammars-* 族（与同源路由同族计账）：${crossUrl}`
      ).toMatch(/^vv-grammars-.+$/);
      expect(
        row?.source.replaceAll('\\/', '/').startsWith('^https://') ?? false,
        `命中应为 ^https:// 锚 host 路由（绕过跨域 index===0 门槛的机制本身）：${crossUrl}`
      ).toBe(true);
    }

    // ③ default 档 env 镜像（构建期 VV_GRAMMAR_CDN 非空 http(s) 时逐基生成；
    //    e2e/CI 构建注入 https://cdn.grammars.test/grammars/——build:e2e 与 ci.yml
    //    e2e-prep 同参）。env 值从构建产物 define 字面量读（SWR-MIRROR-01 的
    //    VV_FOREIGN_ASSETS 同款读法），多基 `|` 形态逐基断言；env 空构建无该路由
    //    （构建形态差异，非失败——循环体自然零次）。
    const envLiteral = readBuildEnvValue('VV_GRAMMAR_CDN');
    expect(
      envLiteral,
      '构建产物应含 VV_GRAMMAR_CDN 注入字面量（vite define）'
    ).not.toBeNull();
    const envBases = (envLiteral ?? '')
      .split('|')
      .map((s) => s.trim())
      .filter((s) => s !== '')
      .map((s) => (s.endsWith('/') ? s : `${s}/`))
      .filter((s) => /^https?:\/\//.test(s));
    for (const base of envBases) {
      const row = resolveRoute(rows, `${base}bash.wasm`, origin);
      expect(
        row,
        `default 档 env 镜像 base ${base} 的 wasm 应命中（L9 路由③）`
      ).not.toBeNull();
      expect(
        row?.cacheName ?? '',
        `default 档 env 镜像 wasm 应归 vv-grammars-* 族：${base}`
      ).toMatch(/^vv-grammars-.+$/);
      expect(
        row?.source.replaceAll('\\/', '/').startsWith('^https://') ?? false,
        `命中应为 ^https:// 锚 base 前缀路由（escapeRegExp 字面）：${base}`
      ).toBe(true);
    }
  });

  test('SWR-ROUTE-12: engines/foreign/grammars custom 档的自定义域不入任何 SW 路由（在线直取不入缓存），同源 grammar 仍命中', async () => {
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const origin = 'http://127.0.0.1:4173';

    // custom 档形态（cdnProfiles.ts resolveEnginesHost / resolveForeignBase /
    // resolveGrammarCdnBases：custom 值须为以 / 结尾的 https URL——enginesHostOk /
    // foreignBaseOk / grammarsMultiBaseOk 同一校验族）：
    // - engines custom：注入 diagramOptions.cdnEnginesHost（cdnEngines.ts 以
    //   `${host}/<pkg>@<ver>/<path>/+esm` 取包）；
    // - foreign custom：resolveForeignAssetBase 的 runtime 覆写层（资产 URL = base + 资产路径）；
    // - grammars custom（L9 负对照，M36）：grammarsMultiBaseOk 校验通过的自定义域
    //   `/grammars/` wasm URL——L9 新增的锚 host 路由只覆盖 unpkg/npmmirror/构建期
    //   env base 三组 host，自定义域必须不命中（在线直取不入缓存既有拍板边界，
    //   spec C §3.2；路径型正则虽能字面匹配该 URL，但匹配位置非 0 且 origin 不同，
    //   workbox 跨域门槛不接管）。
    const customUrls = [
      'https://cdn.example.com/npm/bpmn-js@18.31.0/lib/NavigatedViewer.js/+esm',
      'https://cdn.example.com/viewer/vendor/docx/docx.js',
      'https://cdn.example.com/grammars/bash.wasm'
    ];
    for (const url of customUrls) {
      expect(
        resolveRoute(rows, url, origin),
        `custom 档自定义域的 URL 不应命中任何 SW 路由（在线直取不入运行时缓存）：${url}`
      ).toBeNull();
    }

    // 对照组①（缺省档 host 锚定的两条仍命中）：custom 档只影响「自定义域」这一面，
    // 缺省 jsdelivr 档的 engines / foreign 仍各归其族——若这两条也不命中，则上面的
    // 「null」断言是恒空（路由整体消失也会绿），失去可证伪性。
    const engineRow = resolveRoute(
      rows,
      'https://cdn.jsdelivr.net/npm/bpmn-js@18.31.0/lib/NavigatedViewer.js/+esm',
      origin
    );
    expect(engineRow?.cacheName ?? '', '缺省档 engines URL 应归 vv-cdn-engines-* 族').toMatch(
      /^vv-cdn-engines-/
    );
    const foreignRow = resolveRoute(
      rows,
      'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.3.7/viewer/vendor/docx/docx.js',
      origin
    );
    expect(foreignRow?.cacheName ?? '', '缺省档 foreign 资产 URL 应归 vv-foreign-assets-* 族').toMatch(
      /^vv-foreign-assets-/
    );

    // 对照组②：同源 /grammars/ 仍命中 vv-grammars- 族（custom 档只作用于跨域面）
    const sameRow = resolveRoute(rows, `${origin}/grammars/bash.wasm`, origin);
    expect(sameRow?.cacheName ?? '', '同源 grammar wasm 仍应命中 vv-grammars-* 族').toMatch(
      /^vv-grammars-.+$/
    );
  });

  test('SWR-ROUTE-13 [M41 活体]: CDN 档 grammar wasm 首取入 vv-grammars-*（SW 回源经 context.route 喂假 CDN）且断网后可取回——零外网', async ({
    page
  }) => {
    // M41 装置裁决（spike 实测，.temp/spike-m41/spike.mjs，Playwright 1.64 /
    // chrome-headless-shell）：L9 后 CDN wasm 首取由 **SW 回源**（CacheFirst cache
    // miss → SW 内 fetch），页面级 page.route 拦不到（handler 0 触发）；**context.route
    // 可拦可 fulfill**（request.serviceWorker() 归属 SW 可证），且离线态 fulfillment
    // 可用。故活体装置必须用 context.route——本用例同时内嵌该结论的自证（swInitiated）。
    //
    // 真网不可碰是硬约束：default 档 base 用 build:e2e / ci.yml 同参注入的
    // https://cdn.grammars.test（构建期 env → 路由③字面前缀），wasm 应答由
    // route.fulfill 本地合成。活体口径：真实产物 sw.js + 真实 workbox CacheFirst +
    // 真实 Cache Storage + 真实断网（setOffline + 撤喂双重隔离）；渲染级离线高亮
    // 链路（同一 CacheFirst 机制的同源 wasm 通道）由 PWA-03/3 活体锚承担。
    test.setTimeout(120_000);
    await page.goto(fixture.base);
    await waitSwActivated(page);

    const cdnUrl = 'https://cdn.grammars.test/grammars/swrlive.wasm';
    let swInitiated = false;
    await page.context().route('**/cdn.grammars.test/**', (route) => {
      if (route.request().serviceWorker()) swInitiated = true;
      if (route.request().url() === cdnUrl) {
        return route.fulfill({
          status: 200,
          contentType: 'application/wasm',
          headers: { 'access-control-allow-origin': '*' },
          body: WASM_BYTES
        });
      }
      return route.fulfill({ status: 404, contentType: 'text/plain', body: 'nf' });
    });

    // 首取（在线，假 CDN 在位）：200 应答 + 请求归属 SW + 落位 vv-grammars-* 族
    const first = await probe(page, cdnUrl);
    expect(
      first.status,
      `首取假 CDN wasm 应 200（实际 ${first.error ?? first.status}）`
    ).toBe(200);
    expect(
      swInitiated,
      '首取请求应被 context.route 拦到且归属 SW（CacheFirst 由 SW 回源——M41 spike 结论的用例内自证）'
    ).toBe(true);
    await expect
      .poll(async () => (await vvHolders(page, cdnUrl)).length, {
        timeout: 20_000,
        message: '等待 CDN 档 wasm 进运行时缓存'
      })
      .toBe(1);
    expect(
      (await vvHolders(page, cdnUrl))[0],
      'CDN 档 wasm 应归 vv-grammars-* 族（L9 路由 cacheName）'
    ).toMatch(/^vv-grammars-/);

    // 二次取用（断网 + 撤喂）：真网络不可达、无 route fulfill → 200 只可能来自
    // vv-grammars-* 运行时缓存（L9 离线承诺的活体证明）
    await page.context().unroute('**/cdn.grammars.test/**');
    await page.context().setOffline(true);
    try {
      const second = await probe(page, cdnUrl);
      expect(
        second.status,
        `断网后应从 vv-grammars-* 运行时缓存取回 200（实际 ${second.error ?? second.status}）`
      ).toBe(200);
    } finally {
      await page.context().setOffline(false);
    }
  });

  // SWR-ROUTE-16：`.wasm` 判别后缀的**负向**锚（与 SWR-ROUTE-11 互补——11 钉「跨域
  // CDN 档 wasm 命中 vv-grammars-* 族」的**产物层**正面（resolveRoute 模拟 workbox
  // 匹配语义），本条钉其反面：同 host 同包路径下的**非 .wasm** 资源不得被任何
  // vv-* 族收走，且是**运行期**活体断言（caches API，非产物层）。
  //
  // 判别点在 vite.config.ts GRAMMAR_CDN_RUNTIME_CACHING 的后缀判别
  // `[^?#]*\.wasm$`（grammarWasmPattern，vite.config.ts:134）：前缀锚死 host + 包名 +
  // `/grammars/` 目录段，**后缀只收 .wasm**——vite.config.ts:113-116 明写「unpkg/
  // npmmirror 上他包（含 unpkg 版本解析的 package.json / manifest.json 请求）不误收」。
  // 一旦后缀被写宽（去掉 `\.wasm$` 或改成 `[^?#]*$`），manifest.json 会被当 grammar
  // wasm 收进 vv-grammars- 族（maxEntries 500 的 LRU 配额被清单文件挤占），而既有
  // 全部 e2e 断言仍绿——本条是该形态的唯一护栏。
  //
  // 装置：context.route 喂假 CDN（零外网；M41 spike 结论——SW 回源请求页面级
  // page.route 拦不到、context 级可拦可 fulfill，SWR-ROUTE-13 已实证）；断言面一律
  // caches API（SW 缓存不进页面网络栈）。
  test('SWR-ROUTE-16：跨域 CDN 档 manifest.json 入 vv-grammars-* 族、queries/*.scm 入 vv-queries-* 族（spec §5.3 PWA 缓存），同路径 package.json 仍不入任何 vv-* 缓存族', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await page.goto(fixture.base);
    await waitSwActivated(page);

    // ① 跨域 grammar CDN 基**从产物路由表派生**（不写死 host——scope / 包名 / env 基随
    //    构建变；字面前缀由共享 helper 的 literalPrefix 逐字符解出，正则转义还原为
    //    字面）。取 `^https://` 锚 host、族为 vv-grammars- 且后缀为 `.wasm$` 的 wasm
    //    路由（L9 三组：unpkg 逐包 / cn 逐包 / default env 逐基；同族另含 manifest
    //    路由，按后缀判别排除以免被当成 base）。**注意**：产物里的正则把 `/` 写成
    //    `\/`（正则字面量内必须转义），故判「锚 host」须先把 `\/` 归一为 `/`
    //    （同 SWR-ROUTE-11 的 `source.replaceAll('\\/', '/')` 口径）。
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const cdnBases = rows
      .filter(
        (r) =>
          r.kind === 'cache' &&
          r.source.replaceAll('\\/', '/').startsWith('^https://') &&
          /^vv-grammars-/.test(r.cacheName ?? '') &&
          r.source.endsWith('\\.wasm$')
      )
      .map((r) => literalPrefix(r.source))
      .filter((b): b is string => b !== null);
    expect(
      cdnBases.length,
      '产物路由表应含锚 host 的 grammar CDN 路由（L9 GRAMMAR_CDN_RUNTIME_CACHING 三组之一以上）'
    ).toBeGreaterThan(0);

    // ② 探针集：每档 base 下同包路径的四种形态——.wasm（正向对照）+ sibling
    //    queries/*.scm（spec §5.3 正向）+ manifest.json（spec §5.3 正向）+
    //    package.json（核心负向）；另加**包根**一层的 package.json（unpkg「版本
    //    解析」请求形态，vite.config.ts 注释点名）。非白名单兄弟文件必须继续零持有者。
    type ProbeKind = 'wasm' | 'queries' | 'json';
    const probes: { kind: ProbeKind; url: string }[] = cdnBases.flatMap((base) => {
      // 包根 = base 去掉末段 `grammars/`（**保留**其前导 `/`——base 契约是「以 / 结尾
      // 的目录前缀」，包根同形态，拼接文件名不得漏分隔符）
      const pkgRoot = base.endsWith('/grammars/') ? base.slice(0, -'grammars/'.length) : null;
      const queriesPrefix = base.endsWith('/grammars/')
        ? `${base.slice(0, -'grammars/'.length)}queries/`
        : null;
      return [
        { kind: 'wasm' as const, url: `${base}swr-route-16.wasm` },
        ...(queriesPrefix
          ? [{ kind: 'queries' as const, url: `${queriesPrefix}swr-route-16/highlights.scm` }]
          : []),
        { kind: 'json' as const, url: `${base}manifest.json` },
        { kind: 'json' as const, url: `${base}package.json` },
        ...(pkgRoot ? [{ kind: 'json' as const, url: `${pkgRoot}package.json` }] : [])
      ];
    });

    // ③ 假 CDN 装置：命中探针 host 的请求一律本地 fulfill（wasm 8 字节 / scm 合成
    //    文本 / json 合成标记），带 ACAO '*' 让页面 CORS fetch 成功。标记正文用于
    //    核对「请求真的到了本地装置」——防空断言。
    const CDN_MARK = '{"vviewer":"swr-route-16-synthetic"}';
    const SCM_MARK = '(comment)\n';
    const hosts = [...new Set(cdnBases.map((b) => new URL(b).hostname))];
    await page.context().route(
      (url) => hosts.includes(url.hostname),
      (route) => {
        const url = route.request().url();
        if (url.endsWith('.wasm')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/wasm',
            headers: { 'access-control-allow-origin': '*' },
            body: WASM_BYTES
          });
        }
        if (url.endsWith('.scm')) {
          return route.fulfill({
            status: 200,
            contentType: 'text/plain',
            headers: { 'access-control-allow-origin': '*' },
            body: SCM_MARK
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: CDN_MARK
        });
      }
    );

    // ④ 正向对照先行（同 host 同包路径的 .wasm 必入 vv-grammars-* 族）——防空断言：
    //    没有这条，后续归属断言可能是「整档路由消失 / 族不存在」的恒真。
    for (const p of probes.filter((x) => x.kind === 'wasm')) {
      const first = await probe(page, p.url);
      expect(
        first.status,
        `CDN 档 wasm 探针应 200（实际 ${first.error ?? first.status}）：${p.url}`
      ).toBe(200);
      await expect
        .poll(async () => (await vvHolders(page, p.url)).length, {
          timeout: 20_000,
          message: `等待 CDN 档 wasm 进运行时缓存：${p.url}`
        })
        .toBe(1);
      expect(
        (await vvHolders(page, p.url))[0] ?? '',
        `CDN 档 wasm 应归 vv-grammars-* 族（判别后缀 .wasm 的正面）：${p.url}`
      ).toMatch(/^vv-grammars-/);
    }

    // ④b 正向（spec 2026-12-24 §5.3）：manifest.json 入 vv-grammars-* 族、
    //     sibling queries/*.scm 入 vv-queries-* 族（online 构建无同源资产，PWA 离线
    //     重开依赖这两类运行时缓存；首访由主线程预热走同一组路由）。
    for (const p of probes.filter((x) => x.url.endsWith('/manifest.json'))) {
      const res = await probeText(page, p.url);
      expect(res.status, `manifest 探针应 200（实际 ${res.error ?? res.status}）：${p.url}`).toBe(200);
      expect(res.body, `manifest 探针应答应为本地合成标记：${p.url}`).toBe(CDN_MARK);
      await expect
        .poll(async () => (await vvHolders(page, p.url)).length, {
          timeout: 20_000,
          message: `等待 CDN manifest 进运行时缓存：${p.url}`
        })
        .toBe(1);
      expect(
        (await vvHolders(page, p.url))[0] ?? '',
        `CDN manifest 应归 vv-grammars-* 族（显式 manifest 路由，不得落 vv-cdn-engines 通配）：${p.url}`
      ).toMatch(/^vv-grammars-/);
    }
    for (const p of probes.filter((x) => x.kind === 'queries')) {
      const res = await probeText(page, p.url);
      expect(res.status, `queries 探针应 200（实际 ${res.error ?? res.status}）：${p.url}`).toBe(200);
      expect(res.body, `queries 探针应答应为本地合成标记：${p.url}`).toBe(SCM_MARK);
      await expect
        .poll(async () => (await vvHolders(page, p.url)).length, {
          timeout: 20_000,
          message: `等待 CDN queries 进运行时缓存：${p.url}`
        })
        .toBe(1);
      expect(
        (await vvHolders(page, p.url))[0] ?? '',
        `CDN queries 应归 vv-queries-* 族：${p.url}`
      ).toMatch(/^vv-queries-/);
    }

    // ⑤ 负向探针：package.json 等非白名单资源必须真的取到（200 + 本地合成标记）——
    //    防空断言的另一半（请求没落地则「不入族」无意义）。
    const packageJsonProbes = probes.filter((x) => x.url.endsWith('/package.json'));
    for (const p of packageJsonProbes) {
      const res = await probeText(page, p.url);
      expect(res.status, `package.json 探针应 200（实际 ${res.error ?? res.status}）：${p.url}`).toBe(200);
      expect(res.body, `package.json 探针应答应为本地合成标记：${p.url}`).toBe(CDN_MARK);
    }

    // ⑥ 核心归属断言：遍历所有 vv-* 族与其条目 URL 集合——manifest.json 形态的 URL
    //    只允许由 vv-grammars-* 族显式 manifest 路由持有（判别后缀被写宽收 package.json
    //    时本断言红）；至少一条 manifest 入缓存（防空断言）。
    const entries = await vvEntries(page);
    const manifestEntries = entries.filter((e) => /(?:^|\/)manifest\.json(?:$|[?#])/.test(e.url));
    expect(
      manifestEntries.length,
      'CDN manifest 探针应至少一条进入运行时缓存（显式 manifest 路由在场）'
    ).toBeGreaterThan(0);
    expect(
      manifestEntries.every((e) => /^vv-grammars-/.test(e.family)),
      'manifest.json 形态 URL 只允许由 vv-grammars-* 族持有（不得落 vv-cdn-engines 通配或其它族）'
    ).toBe(true);

    // ⑦ CDN grammar base 下只允许 .wasm 与 manifest.json 入族（package.json 等兄弟
    //    文件一律不收）——与 ⑥ 互补：⑥ 扫「manifest.json 形态」，⑦ 扫「同前缀下的
    //    其余非 .wasm 形态」。
    const basePrefixes = cdnBases.map((b) => new URL(b).href);
    expect(
      entries.filter(
        (e) =>
          basePrefixes.some((b) => e.url.startsWith(b)) &&
          !e.url.endsWith('.wasm') &&
          !/\/manifest\.json$/.test(e.url)
      ),
      'CDN base 下的非 .wasm/manifest.json 资源（package.json 等）不得入任何 vv-* 族'
    ).toEqual([]);

    // ⑧ 逐 URL 精确断言（与 ⑥/⑦ 互补：钉本用例探针的具体 URL 与持有者族）
    for (const p of packageJsonProbes) {
      expect(await vvHolders(page, p.url), `package.json 不得被任何 vv-* 族持有：${p.url}`).toEqual(
        []
      );
    }
  });

  // SWR-ROUTE-17 [C-C9 补锚，2026-12-23 残余收口批]：语法 CDN 资产 SW 路由归属的
  // **产品路径活体**（SW 启用、零外网）。既有锚的分工缺口——TSS-04（真实 p3 CDN
  // manifest/java.wasm 端到端）在 SW-block 下跑，page.route 拦不到经 SW 的请求，
  // SW 路由归属不可观测；SWR-ROUTE-13 的活体装置是页面级探针 fetch（非产品请求
  // 面）；SWR-ROUTE-16 的 manifest 负向面也是探针。本条把三者合流到产品链路：
  // 同源清单删 java（context.route fulfill——SW 在位下 page.route 拦不到）→ cdn
  // 层经 default 档 env base（构建注入 cdn.grammars.test）供 java → 打开 java 文件
  // 触发 worker 经 SW 取 wasm。断言面：
  //   ① 产品请求真的到达假 CDN（manifest + java.wasm 命中计数——防空断言）；
  //   ② 请求经 SW（route.request().serviceWorker() 非空——CacheFirst 由 SW 回源的
  //      产品面自证，M41 spike 结论）；
  //   ③ java.wasm 恰被 1 个 vv-grammars-* 族持有（路由归属 + 不截胡：长度 1 即
  //      「无 vv-cdn-engines/vv-foreign-assets 等其它族收留」）；
  //   ④ CDN manifest 入 vv-grammars-*（主线程预热，spec 2026-12-24 §5.3 PWA 缓存；
  //      与 SWR-ROUTE-16 探针面互补），同源 manifest 由 precache 持有不入 vv-* 族；
  //   ⑤ 渲染面 java 走 tree-sitter（CDN 包真的被装配进 worker，ts-* 在场无 hljs 兜底）。
  test('SWR-ROUTE-17 [C-C9]: grammar CDN 产品路径活体（SW 启用 + mock CDN）——同源清单删 java、cdn 层经 default env base 补 java、wasm 恰入 vv-grammars- 族、清单不入族、tree-sitter 渲染', async ({
    page
  }) => {
    test.setTimeout(180_000);
    // 载体：真实构建产物的 manifest（删 java）与 java.wasm 字节（CI 11 语集与本地
    // 全量盘面均含 java——盘面事实，缺失即响亮失败给修复指引，不 skip 掩盖）
    const manifestPath = join(BUILD_DIR, 'grammars', 'manifest.json');
    const wasmPath = join(BUILD_DIR, 'grammars', 'java.wasm');
    for (const p of [manifestPath, wasmPath]) {
      if (!existsSync(p)) {
        throw new Error(
          `SWR-ROUTE-17 载体缺失：${p}\n（盘面前置：pnpm gen:grammars + build:e2e 后` +
            ' build/grammars/ 应含 manifest.json 与 java.wasm——CI 11 语集与本地全量均含 java）'
        );
      }
    }
    const localManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      grammars: Record<string, unknown>;
    };
    expect(
      localManifest.grammars.java,
      '同源 manifest 应含 java（删前确认，防清单形态变化致静默 no-op）'
    ).toBeDefined();
    delete localManifest.grammars.java;
    const javaWasm = readFileSync(wasmPath);
    // java 的查询文件（spec 2026-12-24 后 worker 按条目来源层取 sibling queries：
    // CDN 层 java.wasm 对应 sibling CDN queries/java/，假 CDN 须同真实发布包布局供给）
    const javaQueriesDir = join(BUILD_DIR, 'queries', 'java');
    const javaQueryFiles = existsSync(javaQueriesDir)
      ? readdirSync(javaQueriesDir).filter((f) => f.endsWith('.scm'))
      : [];
    expect(
      javaQueryFiles.length,
      'SWR-ROUTE-17 载体缺失：build/queries/java 应含 .scm 查询文件（gen:grammars + build:e2e 产物）'
    ).toBeGreaterThan(0);
    const javaQueries = new Map(
      javaQueryFiles.map((f) => [f, readFileSync(join(javaQueriesDir, f))] as const)
    );

    const ORIGIN_MANIFEST = `${fixture.base}/grammars/manifest.json`;
    const CDN_BASE = 'https://cdn.grammars.test/grammars/';
    const CDN_QUERIES_BASE = 'https://cdn.grammars.test/queries/';
    const CDN_MANIFEST = `${CDN_BASE}manifest.json`;
    const CDN_JAVA_WASM = `${CDN_BASE}java.wasm`;
    const CDN_JAVA_HIGHLIGHTS = `${CDN_QUERIES_BASE}java/highlights.scm`;
    const hits = new Map<string, { count: number; sw: boolean }>();
    const touch = (url: string, sw: boolean): void => {
      const cur = hits.get(url) ?? { count: 0, sw: false };
      hits.set(url, { count: cur.count + 1, sw: cur.sw || sw });
    };

    // 假 CDN 装置（SW 启用 ⇒ 拦截必须 context 级——M41 spike 结论；两条路由谓词
    // 不重叠：同源清单与 cdn.grammars.test 域）
    await page.context().route(ORIGIN_MANIFEST, (route) => {
      touch(ORIGIN_MANIFEST, route.request().serviceWorker() !== null);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(localManifest)
      });
    });
    await page.context().route('**/cdn.grammars.test/**', (route) => {
      const url = route.request().url();
      touch(url, route.request().serviceWorker() !== null);
      if (url === CDN_JAVA_WASM) {
        return route.fulfill({
          status: 200,
          contentType: 'application/wasm',
          headers: { 'access-control-allow-origin': '*' },
          body: javaWasm
        });
      }
      if (url === CDN_MANIFEST) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          // cdn 层只须提供被同源删除的 java（三层 first-wins 合并：同源层在前）
          body: JSON.stringify({ grammars: { java: { file: 'java.wasm' } } })
        });
      }
      if (url.startsWith(`${CDN_QUERIES_BASE}java/`)) {
        const body = javaQueries.get(url.slice(`${CDN_QUERIES_BASE}java/`.length));
        if (body) {
          return route.fulfill({
            status: 200,
            contentType: 'text/plain',
            headers: { 'access-control-allow-origin': '*' },
            body
          });
        }
      }
      return route.fulfill({ status: 404, contentType: 'text/plain', body: 'nf' });
    });

    await page.goto(fixture.base);
    await waitSwActivated(page);

    // 注入 java 源并打开（产品链路：worker doPrepare 按 cdn 层 base 取 wasm）；
    // 窄视口先开抽屉（mobile project 树行在抽屉内——ENC/UFB 适配惯例）
    await page.waitForFunction(
      () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
    );
    await page.evaluate(() => {
      const src =
        'public class SwrRoute17 {\n    public static String greet(String name) {\n        return "hello " + name;\n    }\n}\n';
      const f = new File([src], 'SwrRoute17.java', { type: 'text/x-java-source' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `swr17/${'SwrRoute17.java'}` });
      return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([f]);
    });
    const drawer = await openDrawerIfNarrow(page);
    await page
      .locator('.vv-tree-row')
      .filter({ hasText: /^\s*SwrRoute17\.java\s*$/ })
      .click();
    await closeDrawerIfOpened(page, drawer);
    await expect(page.locator('.vv-tab.active', { hasText: 'SwrRoute17.java' })).toBeVisible({
      timeout: 20_000
    });

    // ⑤ 渲染面：java 走 tree-sitter（CDN 包真的被装配），无 hljs 兜底、无错误卡
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', {
      timeout: 60_000
    });
    await expect(page.locator('.vv-code-pre span[class^="ts-"]').first()).toBeVisible({
      timeout: 30_000
    });
    await expect(page.locator('.vv-code-pre')).toContainText('greet', { timeout: 20_000 });
    await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // ① 产品请求真的到达假 CDN（同源清单 + cdn 清单 + cdn wasm + cdn 查询 四 URL 各 ≥1 次）
    for (const u of [ORIGIN_MANIFEST, CDN_MANIFEST, CDN_JAVA_WASM, CDN_JAVA_HIGHLIGHTS]) {
      expect(
        (hits.get(u)?.count ?? 0),
        `产品应真实请求 ${u}（未命中 = mock 未生效或产品未走 cdn 层，防空断言红）`
      ).toBeGreaterThanOrEqual(1);
    }
    // ② wasm 请求经 SW（CacheFirst 由 SW 回源的产品面自证）。manifest 两 URL 不作
    //    SW 归属断言：应用启动即拉清单，首装激活窗口内页面尚未被 SW 接管（首请求
    //    直连网络是 SW 首装的正常形态）——清单本就不入任何运行时缓存（④），经不经
    //    SW 无产品语义；wasm 的取用发生在打开文件时（SW 已激活在位），必须经 SW。
    expect(
      hits.get(CDN_JAVA_WASM)?.sw,
      `${CDN_JAVA_WASM} 的请求应归属 SW（route.request().serviceWorker() 非空——CacheFirst 由 SW 回源）`
    ).toBe(true);

    // ③ java.wasm 恰被 1 个 vv-grammars-* 族持有（路由归属 + 不截胡）
    await expect
      .poll(async () => (await vvHolders(page, CDN_JAVA_WASM)).length, {
        timeout: 20_000,
        message: '等待产品拉取的 CDN java.wasm 进运行时缓存'
      })
      .toBe(1);
    expect(
      (await vvHolders(page, CDN_JAVA_WASM))[0] ?? '',
      '产品路径的 CDN wasm 应归 vv-grammars-* 族（恰一族持有 = 无截胡）'
    ).toMatch(/^vv-grammars-/);
    // ③b CDN 层语言的查询同样入 vv-queries-* 族（spec §5.3 PWA 缓存访问过的 queries）
    await expect
      .poll(async () => (await vvHolders(page, CDN_JAVA_HIGHLIGHTS)).length, {
        timeout: 20_000,
        message: '等待产品拉取的 CDN java 查询进运行时缓存（主线程预热通道）'
      })
      .toBe(1);
    expect(
      (await vvHolders(page, CDN_JAVA_HIGHLIGHTS))[0] ?? '',
      'CDN queries 应归 vv-queries-* 族'
    ).toMatch(/^vv-queries-/);

    // ④ manifest 归属（spec 2026-12-24 §5.3）：CDN 清单由主线程控制权就位后的预热
    //    拉取进入 vv-grammars-* 族（online 产物无同源 manifest 可 precache，离线重开
    //    依赖此缓存）；同源清单由 precache 持有，不入任何 vv-* 运行时族。
    await expect
      .poll(async () => (await vvHolders(page, CDN_MANIFEST)).length, {
        timeout: 20_000,
        message: '等待 CDN manifest 进 vv-grammars-* 运行时缓存（主线程预热通道）'
      })
      .toBe(1);
    expect(
      (await vvHolders(page, CDN_MANIFEST))[0] ?? '',
      'CDN manifest 应归 vv-grammars-* 族'
    ).toMatch(/^vv-grammars-/);
    expect(
      await vvHolders(page, ORIGIN_MANIFEST),
      '同源 manifest 由 precache 持有，不入任何 vv-* 运行时族'
    ).toEqual([]);
  });

  test('SWR-TABLE-01: 构建产物路由表契约——族归属、处理器、方法、可缓存状态与过期配额', async () => {
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const origin = 'http://127.0.0.1:4173';
    const cases = [
      { url: `${origin}/grammars/rust.wasm`, family: 'vv-grammars-' },
      // L9：跨域 CDN 档三条（URL 形态 = cdnProfiles.ts 实测，scope 缺省 @bhxch）
      {
        url: 'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm',
        family: 'vv-grammars-'
      },
      {
        url: 'https://registry.npmmirror.com/@bhxch/vviewer-grammars-full-p1/latest/files/grammars/bash.wasm',
        family: 'vv-grammars-'
      },
      // spec 2026-12-24 §5.3：跨域 CDN 档 manifest 与 sibling queries 的显式路由
      {
        url: 'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/manifest.json',
        family: 'vv-grammars-'
      },
      {
        url: 'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/queries/rust/highlights.scm',
        family: 'vv-queries-'
      },
      { url: `${origin}/web-tree-sitter.wasm`, family: 'vv-runtime-' },
      { url: `${origin}/libarchive/libarchive.wasm`, family: 'vv-runtime-' },
      { url: `${origin}/queries/rust/highlights.scm`, family: 'vv-queries-' },
      { url: `${origin}/_app/immutable/assets/svgbob_wasm_bg.XYZ.wasm`, family: 'vv-diagram-svgbob-' },
      { url: `${origin}/_app/immutable/workers/assets/rpgp_wrapper_bg-XYZ.wasm`, family: 'vv-worker-wasm-' },
      { url: `${origin}/file-viewer-assets/vendor/docx/docx.js`, family: 'vv-foreign-assets-' },
      {
        url: 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.3.7/viewer/vendor/docx/docx.js',
        family: 'vv-foreign-assets-'
      },
      { url: 'https://cdn.jsdelivr.net/npm/lodash@4.17.21/package.json', family: 'vv-cdn-engines-' }
    ];
    for (const c of cases) {
      const row = resolveRoute(rows, c.url, origin);
      expect(row, `产物路由表应能解析 ${c.url}`).not.toBeNull();
      // 处理器面：handler 由 CacheFirst 改为其它策略（NetworkFirst/StaleWhileRevalidate）
      // 会在此打红——运行期行为差异由 SWR-ROUTE-01/02 与 SWR-EXP-01 承担
      expect(
        row?.handler,
        `${c.url} 的处理器应为 CacheFirst（产物压缩形态变化会导致解析不到构造名）`
      ).toBe('CacheFirst');
      expect(
        row?.cacheName ?? '',
        `${c.url} 应归属 ${c.family} 族（先匹配先赢：专用路由先于 jsdelivr 通配路由注册）`
      ).toMatch(new RegExp('^' + c.family.replace(/-/g, '\\-')));
      // 方法面：产物里 registerRoute 均带 "GET"——被改成允许 POST 会被此处发现
      expect(row?.method ?? '', `${c.url} 的路由方法应为 GET`).toBe('GET');
      // 可缓存状态面：只收 200 —— 放宽到 [0,200]（收 opaque）或 [200,404] 会被此处发现
      expect(
        row?.statuses ?? [],
        `${c.url} 的 cacheableResponse statuses 应恰为 [200]（不含 0/opaque、不含 404）`
      ).toEqual([200]);
      // 过期配额面：每条路由均配 ExpirationPlugin 的 maxEntries + purgeOnQuotaError
      expect(
        typeof row?.maxEntries === 'number' && row.maxEntries > 0,
        `${c.url} 应配置 ExpirationPlugin.maxEntries（实际 ${row?.maxEntries ?? '缺失'}）`
      ).toBe(true);
      expect(row?.purgeOnQuotaError, `${c.url} 应配置 purgeOnQuotaError`).toBe(true);
    }

    // 共用缓存族的配额一致性：tree-sitter 与 libarchive 两条路由共用 vv-runtime-<REV>，
    // 其 maxEntries 必须一致（同族共用一份 LRU 预算，配置不一致即互相挤占失准）
    const runtimeRows = rows.filter(
      (r) => r.kind === 'cache' && (r.cacheName ?? '').startsWith('vv-runtime-')
    );
    expect(runtimeRows.length, 'vv-runtime 族应含 tree-sitter 与 libarchive 两条路由').toBe(2);
    expect(
      new Set(runtimeRows.map((r) => r.cacheName)).size,
      'vv-runtime 族的两条路由应共用同一 cacheName'
    ).toBe(1);
    expect(
      new Set(runtimeRows.map((r) => r.maxEntries)).size,
      'vv-runtime 族的两条路由应共用同一 maxEntries（同族 LRU 预算）'
    ).toBe(1);

    // vv-grammars 族同族一致性（L9）：同源路径型路由 + unpkg/cn 逐包（2N）+ default
    // 档 env 逐基（M）共用 vv-grammars-<REV>——族内条目共享一份 LRU 预算，maxEntries
    // 配置不一致即互相挤占失准（同 vv-runtime 判据）。族路由数随构建期 env 推导
    // （1 + 2×包数 + env 基数），此处只钉「>1 条 + 同 cacheName + 同 maxEntries」
    // 的一致性面；逐路由命中归属由 SWR-ROUTE-11 与上方 cases 承担。
    const grammarFamilyRows = rows.filter(
      (r) => r.kind === 'cache' && (r.cacheName ?? '').startsWith('vv-grammars-')
    );
    expect(
      grammarFamilyRows.length,
      'vv-grammars 族应含同源 + L9 CDN 档展开的多条路由'
    ).toBeGreaterThan(1);
    expect(
      new Set(grammarFamilyRows.map((r) => r.cacheName)).size,
      'vv-grammars 族的全部路由应共用同一 cacheName（BUG-60 跨版本清理按族整体换名）'
    ).toBe(1);
    expect(
      new Set(grammarFamilyRows.map((r) => r.maxEntries)).size,
      'vv-grammars 族的全部路由应共用同一 maxEntries（同族 LRU 预算）'
    ).toBe(1);
    expect(
      grammarFamilyRows.every((r) => (r.statuses ?? []).join(',') === '200'),
      'vv-grammars 族的全部路由应只收 200（latest 重定向落终 200 才入缓存）'
    ).toBe(true);
  });

  test('SWR-TABLE-02: 构建产物 base 接线一致（清理脚本 importScripts 与 manifest scope 同目录、SW 注册路径相对）', async () => {
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const manifest = JSON.parse(
      await readFile(join(BUILD_DIR, 'manifest.webmanifest'), 'utf8')
    ) as { scope?: string; start_url?: string };
    const scope = manifest.scope ?? '/';
    const scopeDir = scope.endsWith('/') ? scope.slice(0, -1) : scope;
    const importMatch = /importScripts\("([^"]+)"\)/.exec(sw);
    expect(importMatch, 'sw.js 应以 importScripts 引入清理脚本（vite.config.ts:654）').toBeTruthy();
    const importPath = importMatch?.[1] ?? '';
    const importDir = importPath.slice(0, importPath.lastIndexOf('/'));
    expect(
      importDir,
      `清理脚本 importScripts 路径应落在 SW 自身目录（base 一致）：scope=${scope}，importScripts=${importPath}`
    ).toBe(scopeDir);
    expect(importPath.endsWith('/vv-sw-cleanup.js'), 'importScripts 目标应为 vv-sw-cleanup.js').toBe(
      true
    );

    // SW 注册 URL / scope 必须与 manifest scope 同源（相对路径或带 base 前缀）——
    // base 接错时 SW 装不上或 scope 越界，清理脚本永不执行。
    let registerUrl: string | null = null;
    let registerScope: string | null = null;
    for (const f of builtClientJsFiles()) {
      const text = readFileSync(f, 'utf8');
      const m = /`([^`]*sw\.js)`,\{scope:`([^`]*)`/.exec(text);
      if (m) {
        registerUrl = m[1] ?? null;
        registerScope = m[2] ?? null;
        break;
      }
    }
    expect(registerUrl, '客户端产物应含 SW 注册 URL').toBeTruthy();
    expect(
      (registerUrl ?? '').startsWith('./') || (registerUrl ?? '').startsWith(scope),
      `SW 注册 URL 应为相对路径或带 base 前缀（与 manifest scope=${scope} 同源）：实际 ${registerUrl ?? '缺失'}`
    ).toBe(true);
    expect(
      registerScope === './' || registerScope === scope,
      `SW 注册 scope 应为 './' 或与 manifest scope 一致（实际 ${registerScope ?? '缺失'}，manifest=${scope}）`
    ).toBe(true);
  });

  test('SWR-TABLE-03: 产物路由表注册序锚——grammar CDN 展开区必须先于 jsdelivr 通配路由（先匹配先赢）', async () => {
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const origin = 'http://127.0.0.1:4173';
    /** 产物里正则的 `/` 被转义为 `\/`（RegExp.prototype.source 语义）——归一后再做前缀判定 */
    const normalizedSource = (s: string): string => s.replaceAll('\\/', '/');
    const indexed = rows.map((row, index) => ({ row, index }));

    // ① 正向（防空断言）：grammar CDN 展开区在产物路由表里在场且可解析。展开区 =
    //    vv-grammars-<REV> 族中「源为绝对 URL（^http）且后缀 `.wasm$`」的 wasm 跨域档
    //    路由（vite.config.ts GRAMMAR_CDN_RUNTIME_CACHING：unpkg/cn 逐包 + default 档
    //    env 逐基）；同源路径型路由（/\/grammars\/.*\.wasm$/）不属展开区——它不与
    //    jsdelivr 通配竞争。同族另含 manifest 路由、vv-queries- 族含 sibling queries
    //    路由（spec 2026-12-24 §5.3）：它们同样是展开区路由，必须一并先于通配注册，
    //    故另取 aux 行断言注册序（§③④），wasm 行仍做逐基 wasm 命中探针（§⑤）。
    //    unpkg/cn 逐包恒在（包数 ≥ 1），故展开区恒非空。
    const grammarCdnRows = indexed.filter(
      ({ row }) =>
        row.kind === 'cache' &&
        (row.cacheName ?? '').startsWith('vv-grammars-') &&
        normalizedSource(row.source).startsWith('^http') &&
        normalizedSource(row.source).endsWith('\\.wasm$')
    );
    expect(
      grammarCdnRows.length,
      '产物路由表应含 grammar CDN 展开区的跨域 wasm 路由（unpkg/cn 逐包恒在，vite.config.ts GRAMMAR_CDN_RUNTIME_CACHING）'
    ).toBeGreaterThan(0);
    const grammarAuxCdnRows = indexed.filter(
      ({ row }) =>
        row.kind === 'cache' &&
        ((row.cacheName ?? '').startsWith('vv-grammars-') ||
          (row.cacheName ?? '').startsWith('vv-queries-')) &&
        normalizedSource(row.source).startsWith('^http') &&
        !normalizedSource(row.source).endsWith('\\.wasm$')
    );
    expect(
      grammarAuxCdnRows.length,
      'grammar CDN 展开区应含 manifest（vv-grammars-）与 sibling queries（vv-queries-）跨域路由（spec 2026-12-24 §5.3）'
    ).toBeGreaterThan(grammarCdnRows.length);
    const grammarBases = grammarCdnRows.map((g) => literalPrefix(g.row.source) ?? '');
    expect(
      grammarBases.some((p) => p.startsWith('https://unpkg.com/')),
      'grammar CDN 展开区应含 unpkg 档逐包路由（恒在）'
    ).toBe(true);
    expect(
      grammarBases.some((p) => p.startsWith('https://registry.npmmirror.com/')),
      'grammar CDN 展开区应含 cn 档（npmmirror）逐包路由（恒在）'
    ).toBe(true);

    // ② 正向（防空断言）：jsdelivr 通配路由在产物路由表里在场且唯一（族前缀 +
    //    恰好一个持有者——本域断言纪律），其源锚 jsdelivr 域且能匹配任一 jsdelivr
    //    npm 直链（证明它确为「通配」而非某窄匹配）。vv-cdn-engines-* 族另含
    //    Task 15 offline 同源 /engines/<id>.mjs 路由（非跨域通配），按源是否锚
    //    绝对 URL 区分。
    const wildcardRows = indexed.filter(
      ({ row }) =>
        row.kind === 'cache' &&
        (row.cacheName ?? '').startsWith('vv-cdn-engines-') &&
        (literalPrefix(row.source) ?? '').startsWith('https://')
    );
    expect(
      wildcardRows.length,
      '产物路由表应恰含一条 jsdelivr 通配路由（vv-cdn-engines-* 族的唯一跨域持有者）'
    ).toBe(1);
    const wildcard = wildcardRows[0] as { row: RouteRow; index: number };
    // 源判别走 literalPrefix（转义感知扫描：产物里 `\.` 仍是转义形态，直接做
    // 子串判定会漏判——`cdn\.jsdelivr\.net` ≠ `cdn.jsdelivr.net`）
    const wildcardPrefix = literalPrefix(wildcard.row.source);
    expect(wildcardPrefix, 'vv-cdn-engines 族的路由应锚绝对 URL 前缀').not.toBeNull();
    expect(
      wildcardPrefix ?? '',
      'vv-cdn-engines 族的路由应锚 jsdelivr 域（jsdelivr 通配路由）'
    ).toContain('cdn.jsdelivr.net');
    expect(
      new RegExp(wildcard.row.source).test(
        'https://cdn.jsdelivr.net/npm/lodash@4.17.21/package.json'
      ),
      'jsdelivr 通配路由应匹配任一 jsdelivr npm 直链（证明它确为通配而非窄匹配）'
    ).toBe(true);

    // ③ 核心断言（注册序不变量）：grammar CDN 展开区的**每一条**路由的注册序都严格
    //    先于 jsdelivr 通配路由——workbox 先匹配先赢，runtimeCaching 数组顺序即
    //    优先级（vite.config.ts：…GRAMMAR_CDN_RUNTIME_CACHING 在 CDN_ENGINES_PATTERN
    //    之前展开）。展开区若后注册，release 形态（default 档 base 在 jsdelivr 域）
    //    的 grammar wasm 会被通配截进 vv-cdn-engines 的 48 条 LRU 配额，而非
    //    vv-grammars 的 500 条。
    for (const g of [...grammarCdnRows, ...grammarAuxCdnRows]) {
      expect(
        g.index,
        `grammar CDN 展开区路由（${normalizedSource(g.row.source)}）的索引应严格小于 jsdelivr 通配路由索引（${wildcard.index}）——展开区若后注册，release 形态（default 档 base 在 jsdelivr 域）的 grammar 资产会被通配截进 vv-cdn-engines 的 48 条 LRU 配额（而非 vv-grammars 的 500 条 / vv-queries）`
      ).toBeLessThan(wildcard.index);
    }

    // ④ 负向：两者索引相等即红（注册序被改成同位——同位时命中归属取决于 workbox
    //    的同位实现细节，不受「先匹配先赢」保护）。
    for (const g of [...grammarCdnRows, ...grammarAuxCdnRows]) {
      expect(
        g.index,
        'grammar CDN 展开区路由与 jsdelivr 通配路由不得注册在同一位次（注册序被改成同位）'
      ).not.toBe(wildcard.index);
    }

    // ⑤ 顺序不变量的可观测后果（逐基首个命中）：每个 grammar CDN base 下的 wasm
    //    首个命中路由必须归 vv-grammars-* 族。release 形态（default 档 base 在
    //    cdn.jsdelivr.net 域）下 jsdelivr 通配**同样匹配**该 URL，本断言即成为
    //    顺序敏感断言（须靠注册序取胜）；e2e/CI 构建形态（base 在 cdn.grammars.test
    //    域）与通配不冲突，本断言退化为「展开区路由未被更早注册的路由截胡」的护栏。
    for (const g of grammarCdnRows) {
      const prefix = literalPrefix(g.row.source);
      expect(prefix, 'grammar CDN 展开区路由应锚绝对 URL 前缀').not.toBeNull();
      const probeUrl = `${prefix ?? ''}swr-table-03.wasm`;
      const hit = resolveRoute(rows, probeUrl, origin);
      expect(hit, `grammar CDN base ${prefix} 下的 wasm 应命中展开区路由`).not.toBeNull();
      expect(
        hit?.cacheName ?? '',
        `grammar CDN base ${prefix} 下的 wasm 应归 vv-grammars-* 族（不得被 jsdelivr 通配截进 vv-cdn-engines 配额）`
      ).toMatch(/^vv-grammars-/);
    }
  });

  test('WTS-03：旧名 tree-sitter.wasm 不再以 wasm 形态对外提供（构建产物与 SW 路由表均只认新名）', async () => {
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const origin = 'http://127.0.0.1:4173';
    /** 运行时 wasm 的旧名（web-tree-sitter 0.25 时代文件名）与新名（0.27 起随包更名） */
    const OLD_RUNTIME_WASM = 'tree-sitter.wasm';
    const NEW_RUNTIME_WASM = 'web-tree-sitter.wasm';
    /**
     * 产物里的正则源是**转义形态**（`\/` 与 `\.`）——文本判据（源里点名哪个名字）须先
     * 归一再比对：直接对 `web-tree-sitter.wasm` 做子串判定会因 `\.` 落空（假阴性），
     * 直接对 `tree-sitter.wasm` 做子串判定又会被 `web-tree-sitter.wasm` 吞掉（假阳性）。
     */
    const plainSource = (s: string): string => s.replaceAll('\\/', '/').replaceAll('\\.', '.');

    // ① 正向（防空断言）：vv-runtime 族路由在产物路由表里在场且可解析——族路由整体
    //    消失时，下面的负向断言会退化为「无对象即绿」，故先把「在场」钉住。
    const runtimeRows = rows.filter(
      (r) => r.kind === 'cache' && (r.cacheName ?? '').startsWith('vv-runtime-')
    );
    expect(
      runtimeRows.length,
      '产物路由表应含 vv-runtime 族路由（web-tree-sitter runtime 与 libarchive 共族）'
    ).toBeGreaterThanOrEqual(1);

    // ② 正向：新名路径的首个命中路由在位、归 vv-runtime 族、且源文本点名新名
    //    （负向断言的对照面：没有在场的对照面时，「旧名不命中」无意义）。
    const newUrl = `${origin}/${NEW_RUNTIME_WASM}`;
    const oldUrl = `${origin}/${OLD_RUNTIME_WASM}`;
    const newHit = resolveRoute(rows, newUrl, origin);
    expect(newHit, `产物路由表应能解析新名路径 ${newUrl}`).not.toBeNull();
    expect(newHit?.cacheName ?? '', '新名路径应归 vv-runtime-* 族').toMatch(/^vv-runtime-/);
    const runtimeRow = newHit as RouteRow;
    expect(
      plainSource(runtimeRow.source),
      `运行时路由的源应点名新名 /${NEW_RUNTIME_WASM}（产物路由表只认新名）`
    ).toContain(`/${NEW_RUNTIME_WASM}`);
    expect(
      plainSource(runtimeRow.source),
      `运行时路由的源不得点名旧名 /${OLD_RUNTIME_WASM}（源文本层面只认新名）`
    ).not.toContain(`/${OLD_RUNTIME_WASM}`);

    // ③ 核心断言：命中该路由的 urlPattern **不匹配**旧名路径（旧名不再由运行时路由接管），
    //    且**匹配**新名路径（workbox 匹配语义——正则对完整 URL 匹配，同源只要求命中）。
    const runtimeRe = new RegExp(runtimeRow.source);
    expect(
      runtimeRe.test(newUrl),
      `运行时路由应匹配新名路径 ${newUrl}`
    ).toBe(true);
    expect(
      runtimeRe.test(oldUrl),
      `运行时路由不得匹配旧名路径 ${oldUrl}（0.27 更名后旧名不再由运行时路由接管）`
    ).toBe(false);

    // ④ 族级负向：vv-runtime 族内没有任何一条路由匹配旧名路径（族内另一条路由
    //    libarchive 也不得把旧名收进来）。
    for (const r of runtimeRows) {
      expect(
        new RegExp(r.source).test(oldUrl),
        `vv-runtime 族路由（${r.source}）不得匹配旧名路径 ${oldUrl}`
      ).toBe(false);
    }

    // ⑤ 全表负向：产物路由表里没有任何一条路由接管旧名路径（旧名在 SW 面上完全无人认领）。
    const oldHit = resolveRoute(rows, oldUrl, origin);
    expect(
      oldHit?.cacheName ?? '',
      `旧名路径 ${oldUrl} 不得被任何运行时路由接管（产物面已无旧名 wasm，无路由应认领它）`
    ).toBe('');

    // ⑥ 产物面：旧名 wasm 文件不存在（更名事故原型——CI 缓存旧 key restore 会把 0.25 的
    //    tree-sitter.wasm 放回 apps/web/static/，SvelteKit 静态目录自动拷贝 → 产物里
    //    新旧两个 runtime 并存）。「新名在场」的正向断言只施加于**产物面**（构建输入目录
    //    在新名 wasm 尚未拷入的环境里本就没有该文件，强断言会把「环境未构建」误判成缺陷）。
    const productFaces = [
      { label: '部署产物目录（apps/web/build，对外提供面）', dir: BUILD_DIR },
      { label: 'kit client 树（apps/web/.svelte-kit/output/client，preview 伺服面）', dir: CLIENT_TREE_DIR }
    ];
    for (const f of productFaces) {
      expect(
        existsSync(join(f.dir, NEW_RUNTIME_WASM)),
        `${f.label} 应存在新名运行时 wasm ${NEW_RUNTIME_WASM}（防空断言：新名在场才谈得上旧名缺席）`
      ).toBe(true);
      expect(
        existsSync(join(f.dir, OLD_RUNTIME_WASM)),
        `${f.label} 不得存在旧名运行时 wasm ${OLD_RUNTIME_WASM}（旧名残留 → 产物里新旧两个 runtime 并存）`
      ).toBe(false);
    }
    // 构建输入面（事故回灌点）：旧名文件不得留在 static/ 目录里。
    expect(
      existsSync(join(STATIC_DIR, OLD_RUNTIME_WASM)),
      '源码静态目录（apps/web/static，构建输入面 / 更名事故回灌点）不得残留旧名运行时 wasm tree-sitter.wasm'
    ).toBe(false);
  });

  test('SWR-MIRROR-01: 跨域路由的字面匹配与族归属（路由条数由构建期 env 推导；元字符按字面匹配）', async () => {
    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const envValue = readBuildEnvValue('VV_FOREIGN_ASSETS');
    expect(envValue, '构建产物应含 VV_FOREIGN_ASSETS 注入字面量（vite define）').not.toBeNull();
    const env = (envValue ?? '').trim();

    // env 镜像路由的生成条件（vite.config.ts:37,54-56,64-72）：env 非空且为 http(s)
    // 前缀时，才生成一条 urlPattern = `^` + escapeRegExp(env base) 的路由；其字面
    // 前缀即 env base 本身（转义只影响正则语义，不改字面文本）。
    const mirrorBase = env === '' ? '' : env.endsWith('/') ? env : `${env}/`;
    const expectMirror = /^https?:\/\//.test(mirrorBase);

    // L9 + spec 2026-12-24 §5.3 grammar CDN 档展开面（vite.config.ts
    // GRAMMAR_CDN_RUNTIME_CACHING，构建期定型）：unpkg/cn 逐包各 2 基 + default 档
    // VV_GRAMMAR_CDN 非空 http(s) 时逐基。每基三组路由：wasm（vv-grammars-）+
    // manifest.json（vv-grammars-）+ sibling queries/*.scm（vv-queries-；仅 base
    // 以 /grammars/ 结尾时有）。包数/scope 与 define 同源（VV_GRAMMAR_PACK_COUNT /
    // VV_NPM_SCOPE 缺省 1 / @bhxch），env 基从产物 define 字面量读。
    const packCount = Math.max(1, Math.floor(Number(readBuildEnvValue('VV_GRAMMAR_PACK_COUNT') ?? '1') || 1));
    const grammarEnvLiteral = readBuildEnvValue('VV_GRAMMAR_CDN') ?? '';
    const grammarEnvBases = grammarEnvLiteral
      .split('|')
      .map((s) => s.trim())
      .filter((s) => s !== '')
      .map((s) => (s.endsWith('/') ? s : `${s}/`))
      .filter((s) => /^https?:\/\//.test(s));
    const grammarBaseCount = 2 * packCount + grammarEnvBases.length;
    const grammarQueriesBaseCount =
      2 * packCount + grammarEnvBases.filter((b) => b.endsWith('/grammars/')).length;
    const grammarCdnAbsCount = grammarBaseCount * 2 + grammarQueriesBaseCount;

    const absRows = rows
      .filter((r) => r.kind === 'cache')
      .map((r) => ({ row: r, prefix: literalPrefix(r.source) }))
      .filter((x): x is { row: RouteRow; prefix: string } => x.prefix !== null);
    expect(absRows.length, '产物应含绝对 URL 路由（jsdelivr foreign + 通配 [+ env 镜像]）').toBeGreaterThan(
      0
    );

    // 族基准：foreign 族 = jsdelivr @file-viewer/assets- 路由与同源预留槽路由共用的
    // 缓存名（vite.config.ts:764-781 两者同族计账）；env 镜像路由（若存在）亦归此族
    // （vite.config.ts:770 注释）。以「解析代表 URL 得出的族」为基准，不按 source
    // 文本猜主机（jsdelivr 启发式在 env base 指向 jsdelivr 时会误判）。
    const origin = 'http://127.0.0.1:4173';
    const foreignRow = resolveRoute(
      rows,
      'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.3.7/viewer/vendor/docx/docx.js',
      origin
    );
    const slotRow = resolveRoute(rows, `${origin}/file-viewer-assets/vendor/docx/docx.js`, origin);
    const engineRow = resolveRoute(rows, 'https://cdn.jsdelivr.net/npm/lodash@4.17.21/package.json', origin);
    // L9：grammar 族基准（同源 URL 解析——路径型路由命中 vv-grammars-<REV>）
    const sameOriginGrammarRow = resolveRoute(rows, `${origin}/grammars/bash.wasm`, origin);
    const queriesRow = resolveRoute(
      rows,
      'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/queries/rust/highlights.scm',
      origin
    );
    expect(queriesRow?.cacheName ?? '', 'CDN queries 路由应归 vv-queries-* 族').toMatch(
      /^vv-queries-/
    );
    expect(
      sameOriginGrammarRow?.cacheName ?? '',
      '同源 grammar 路由应归 vv-grammars-* 族（grammar 档族基准）'
    ).toMatch(/^vv-grammars-/);
    expect(foreignRow?.cacheName ?? '', 'foreign CDN 路由应归 vv-foreign-assets-* 族').toMatch(
      /^vv-foreign-assets-/
    );
    expect(
      slotRow?.cacheName ?? '',
      '同源预留槽路由应与 foreign CDN 路由同族（共用 vv-foreign-assets-* 配额）'
    ).toBe(foreignRow?.cacheName ?? '');
    expect(engineRow?.cacheName ?? '', 'jsdelivr 通配引擎路由应归 vv-cdn-engines-* 族').toMatch(
      /^vv-cdn-engines-/
    );

    // 绝对 URL 路由条数由构建期 env 推导（L9 + spec §5.3 后公式）：2 条恒在（jsdelivr
    // foreign + jsdelivr 通配）+ foreign env 镜像（VV_FOREIGN_ASSETS 非空 http(s) ⇒ +1）+
    // grammar CDN 档展开面（每基 wasm + manifest + sibling queries 三条，queries 仅
    // base 以 /grammars/ 结尾时生成）。断言写成「条数 == 期望值」，各构建形态下都是
    // 可执行断言（非死分支）。
    const expectedAbsCount = 2 + (expectMirror ? 1 : 0) + grammarCdnAbsCount;
    expect(
      absRows.length,
      `绝对 URL 路由条数应为 ${expectedAbsCount}（foreign env=${env || '<空>'}，expectMirror=${expectMirror}；grammar env 基=${grammarEnvBases.length}，包数=${packCount}）`
    ).toBe(expectedAbsCount);

    for (const { row, prefix } of absRows) {
      const re = new RegExp(row.source);
      // 字面前缀可命中（路由前缀本身有效）——按后缀判别面选探针尾巴：wasm 路由
      // （`[^?#]*\.wasm$`）补 probe.wasm，queries 路由（`[^?#]*\.scm$`）补 probe.scm；
      // manifest 路由（`manifest\.json$` 无通配段）的 literalPrefix 已含完整
      // `manifest.json`，不再补后缀。
      const probeSuffix = /manifest\\\.json\$/.test(row.source)
        ? ''
        : /\\\.wasm\$/.test(row.source)
          ? 'probe.wasm'
          : /\\\.scm\$/.test(row.source)
            ? 'probe.scm'
            : 'probe';
      expect(
        re.test(`${prefix}${probeSuffix}`),
        `绝对 URL 路由应命中其字面前缀下的 URL：${prefix}${probeSuffix}`
      ).toBe(true);
      // 元字符已转义（按字面匹配，不把 '.' 当通配）——镜像域路由的 base 同样经
      // escapeRegExp 转义（vite.config.ts:57-58），该判据对镜像路由同样成立
      if (prefix.includes('.')) {
        const mutated = prefix.replace('.', 'X');
        expect(
          re.test(`${mutated}${probeSuffix}`),
          `绝对 URL 路由应按字面匹配前缀（正则元字符已转义）：${prefix}`
        ).toBe(false);
      }
      // 族归属：跨域路由只允许落在 foreign 族 / cdn-engines 族 / grammars 族 /
      // queries 族之一（env 镜像路由归 foreign 族由 vite.config.ts:770 的族复用语义
      // 保证；grammar CDN 档 wasm/manifest 归 vv-grammars 族——与同源 grammar 路由
      // 同族一份 LRU 预算；sibling queries 归 vv-queries 族）
      const allowed = [
        foreignRow?.cacheName ?? '',
        engineRow?.cacheName ?? '',
        sameOriginGrammarRow?.cacheName ?? '',
        queriesRow?.cacheName ?? ''
      ];
      expect(
        allowed,
        `绝对 URL 路由 ${prefix} 应归属 foreign / cdn-engines / grammars / queries 族之一（env 镜像归 foreign 族，grammar 档归 vv-grammars/vv-queries 族）`
      ).toContain(row.cacheName ?? '');
    }

    if (expectMirror) {
      // env 非空构建：镜像路由的字面前缀必须恰为 env base（尾斜杠归一），族归 foreign
      const mirror = absRows.find((x) => x.prefix === mirrorBase);
      expect(mirror, `env 非空构建应含 env base 前缀的镜像路由：${mirrorBase}`).toBeTruthy();
      expect(
        mirror?.row.cacheName ?? '',
        'env 镜像路由应归 foreign 族（与 jsdelivr foreign 路由同族计账，vite.config.ts:770）'
      ).toBe(foreignRow?.cacheName ?? '');
    } else {
      // env 空构建：跨域路由主机白名单 = jsdelivr（foreign 恒在 + 无镜像域路由）+
      // grammar CDN 档三组（unpkg/npmmirror 恒在 + default env 逐基 host，L9）。
      // 白名单外的绝对路由主机即「路由写宽」信号（custom 域不得出现）。
      const expectedHosts = [
        'cdn.jsdelivr.net',
        'unpkg.com',
        'registry.npmmirror.com',
        ...grammarEnvBases.map((b) => new URL(b).host)
      ].sort();
      const hosts = [...new Set(absRows.map((x) => new URL(x.prefix).host))].sort();
      expect(
        hosts,
        'VV_FOREIGN_ASSETS 为空时绝对 URL 路由主机应恰为 jsdelivr + grammar CDN 档三组（无镜像域路由，vite.config.ts:37,54-56；L9 GRAMMAR_CDN_RUNTIME_CACHING）'
      ).toEqual(expectedHosts);
    }
  });

  test('SWR-EXP-01: vv-runtime 族 LRU 逐出生效（tree-sitter 与 libarchive 两路由共用同族配额互相挤占）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await page.goto(fixture.base);
    await waitSwActivated(page);

    // 两条路由（/web-tree-sitter.wasm 与 /libarchive/libarchive.wasm）共用 vv-runtime-<REV>，
    // 该族 maxEntries=4（vite.config.ts:677,692）。写入 6 条跨路由条目 → 超配额 →
    // ExpirationPlugin 的 LRU 逐出必须把族内条目压回配额内（workbox-expiration
    // models/CacheTimestampsModel.js:113-160：按时间戳降序遍历，保留最新 maxEntries 条）。
    // 注意：应用自身启动时亦预热 /web-tree-sitter.wasm（highlightClient.ts:297）并入同一族，
    // 故族内基线条数非零——逐出断言只针对「本用例写入的 6 条」，不假设族的初始内容。
    const written = [
      '/y1/libarchive/libarchive.wasm',
      '/y2/libarchive/libarchive.wasm',
      '/y3/libarchive/libarchive.wasm',
      '/z1/web-tree-sitter.wasm',
      '/z2/web-tree-sitter.wasm',
      '/z3/web-tree-sitter.wasm'
    ];
    for (const p of written) {
      const r = await probe(page, `${fixture.base}${p}`);
      expect(r.status, `${p} 应 200（实际 ${r.error ?? r.status}）`).toBe(200);
    }
    const writtenUrls = written.map((p) => `${fixture.base}${p}`);

    // 等族内容稳定：SW 的 cache.put 与 ExpirationPlugin 的逐出都跑在 fetch 事件的
    // waitUntil 里（响应返回 ≠ 落盘完成），故连续三次读到同一组数值才算落定，
    // 避免在写入尚未全部落盘时读到「族内 ≤ 4」的假稳定态。
    let lastKey = '';
    let stable = 0;
    await expect
      .poll(
        async () => {
          const fam = await familyEntryCount(page, 'vv-runtime-');
          const held = await familyHeldCount(page, 'vv-runtime-', writtenUrls);
          const key = `${fam}/${held}`;
          stable = key === lastKey ? stable + 1 : 0;
          lastKey = key;
          return stable >= 2 ? key : null;
        },
        { timeout: 30_000, message: '等待 vv-runtime 族内容落定（cache.put 与逐出完成）' }
      )
      .toBeTruthy();
    const [famStr = '', heldStr = ''] = lastKey.split('/');
    const fam = Number(famStr);
    const held = Number(heldStr);

    // 配额生效：族内条目数被压回 maxEntries（4）以内（过期插件缺失/配额放宽即红）。
    // 族内基线非零——应用启动即预热 /web-tree-sitter.wasm（highlightClient.ts:297）
    // 并入同一族，故不假设族初始为空。
    expect(fam, 'vv-runtime 族条目数应被压回 maxEntries(4) 以内').toBeLessThanOrEqual(4);
    // 逐出语义：本用例经两条不同路由写入 6 条 > 配额 4 → 至少 2 条被逐出
    // （无过期插件则 6 条全留 → 红）；且逐出是「最旧优先」而非全清（族内仍留有条目）。
    expect(held, '本用例写入的 6 条中至少 2 条应被逐出（LRU 配额 4）').toBeLessThanOrEqual(4);
    expect(held, '逐出不应清空整个族（LRU 只逐出最旧条目）').toBeGreaterThan(0);
  });

  test(
    'SWR-CLEAN-01: 换版后旧 REV 的 vv-worker-wasm-* 缓存应被 activate 清理',
    async ({ page }) => {
      test.setTimeout(300_000); // 240s→300s：接管轮询预算 90s→150s 同步放宽（负载批订正）
      // 部署换版模拟：sw.js 与 vv-sw-cleanup.js 两处的 BUILD_REVISION 全量替换
      // （真实换版时这两个产物随部署同步换新；其余产物内容不变不影响缓存行为）
      const swText = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
      const rev1 = swText.match(/vv-grammars-([^"'`\\]+)/)?.[1];
      expect(rev1, 'sw.js 应含 vv-grammars-<BUILD_REVISION> 缓存名').toBeTruthy();
      const rev = rev1 as string;
      const rev2 = `${rev}-swrv2`;
      const cleanupText = await readFile(join(BUILD_DIR, 'vv-sw-cleanup.js'), 'utf8');
      expect(cleanupText, '清理脚本应烘焙当前 REV').toContain(rev);

      const local = await startFixture(BUILD_DIR);
      try {
        await page.goto(local.base);
        await waitSwActivated(page);

        // 旧 REV 会话：预热两个族的运行时缓存
        const gramPath = '/grammars/swr-probe.wasm';
        const workerPath = '/_app/immutable/workers/assets/swr-probe.wasm';
        expect((await probe(page, `${local.base}${gramPath}`)).status).toBe(200);
        expect((await probe(page, `${local.base}${workerPath}`)).status).toBe(200);
        await expect
          .poll(async () => (await vvHolders(page, `${local.base}${gramPath}`)).length, {
            timeout: 20_000,
            message: '等待旧 REV 的 grammars 缓存'
          })
          .toBe(1);
        await expect
          .poll(async () => (await vvHolders(page, `${local.base}${workerPath}`)).length, {
            timeout: 20_000,
            message: '等待旧 REV 的 worker-wasm 缓存'
          })
          .toBe(1);
        const before = (await cacheNames(page)) ?? [];
        expect(before, '旧 REV 会话应建立 vv-grammars 缓存').toContain(`vv-grammars-${rev}`);
        expect(before, '旧 REV 会话应建立 vv-worker-wasm 缓存').toContain(`vv-worker-wasm-${rev}`);

        // 部署 v2：产物内 REV 改写 + reload（浏览器取到新 sw.js → 新 SW 接管）。
        // registerType autoUpdate 下新 SW 接管会自行触发页面 reload，reload 本身可能
        // 落在 context destroyed 窗口抛错——吞掉并交给后续 poll 判读。
        local.setRevRewrite(rev, rev2);
        try {
          await page.reload({ waitUntil: 'domcontentloaded' });
        } catch {
          // 换版 reload 与 autoUpdate reload 竞态：页面上下文在途销毁，判定交给轮询
        }

        // 等新 REV 接管：只用 worker-wasm 族做信号——该族旧 REV 缓存在缺陷态永不被清理，
        // 不会与「控制组族」互相干扰；且换版后不再 fetch grammars 族（避免旧 SW 在清理
        // 完成前把已删的旧 REV 缓存重新写回，使控制组判据失真）
        await expect
          .poll(
            async () => {
              try {
                await probe(page, `${local.base}${workerPath}`);
                const keys = await cacheNames(page);
                return keys?.includes(`vv-worker-wasm-${rev2}`) ?? false;
              } catch {
                return false;
              }
            },
            // 90s→150s（2026-11-28 门禁负载批订正）：换版接管链（reload 竞态吞错 →
            // autoUpdate 重注册 → 装升激活）在 a1∥a2 并发门禁下首见越 90s；谓词不变，
            // 用例总预算 240s→300s 对齐。
            { timeout: 150_000, message: '等待新 REV SW 接管并建立新 REV 运行时缓存' }
          )
          .toBe(true);
        // 控制组（最小化，仅证「清理动作确实执行过」以排除「清理整体没跑」的另一种
        // 解释；三族换版清理的主责在既有锚 t-pwa.spec.ts:736-881）
        await expect
          .poll(
            async () => {
              const keys = await cacheNames(page);
              if (!keys) return -1;
              return keys.filter(
                (k) => k.startsWith('vv-grammars-') && k !== `vv-grammars-${rev2}`
              ).length;
            },
            { timeout: 30_000, message: '等待旧 REV 的 vv-grammars 缓存被清理（控制组）' }
          )
          .toBe(0);

        // 缺陷锚/护栏读数取稳定清单：autoUpdate 控制权交接 reload 在途时 evaluate 经
        // safeEval 折叠为 null——旧单次快照 `?? []` 会把「页面在途」误读成「缓存全空」
        // （a2 门禁 mobile retry 实证护栏红于空数组），轮询到非 null 真值再断言。
        let cacheKeys: string[] = [];
        await expect
          .poll(async () => {
            const keys = await cacheNames(page);
            if (keys !== null) cacheKeys = keys;
            return keys === null ? 'in-flight' : `ready:${keys.length}`;
          }, {
            timeout: 30_000,
            message: '等待换版 reload 在途窗口结束（cacheNames 非 null 稳定值）'
          })
          .not.toBe('in-flight');
        // 缺陷锚：清理正则漏 vv-worker-wasm → 旧 REV 缓存永久残留
        expect(
          cacheKeys.filter((k) => k.startsWith('vv-worker-wasm-') && k !== `vv-worker-wasm-${rev2}`),
          '旧 REV 的 vv-worker-wasm-* 缓存应随换版被清理（vite.config.ts:130 current 清单含该族，:148 清理正则漏该族 → 永久残留）'
        ).toEqual([]);
        // 护栏：当前 REV 的同族缓存不得被误删
        expect(cacheKeys, '当前 REV 的 vv-worker-wasm-* 缓存须保留').toContain(`vv-worker-wasm-${rev2}`);
      } finally {
        await local.close();
      }
    }
  );

  test(
    'SWR-CLEAN-02: 清理脚本正向不变量——current 清单的每个缓存名都须被删除正则覆盖',
    async () => {
      const cleanupText = await readFile(join(BUILD_DIR, 'vv-sw-cleanup.js'), 'utf8');
      const currentMatch = /const current = (\[[^\]]*\]);/.exec(cleanupText);
      expect(currentMatch, 'vv-sw-cleanup.js 应烘焙 current 缓存清单').toBeTruthy();
      const current = JSON.parse(currentMatch?.[1] ?? '[]') as string[];
      const filterMatch = /\.filter\(\(n\) => \/(.+?)\/\.test\(n\)/.exec(cleanupText);
      expect(filterMatch, 'vv-sw-cleanup.js 应有删除过滤正则').toBeTruthy();
      const re = new RegExp(filterMatch?.[1] ?? '$^');

      // 正向不变量：current 清单里的每个族都被删除正则覆盖（漏族 → 旧 REV 缓存永久残留）
      const uncovered = current.filter((n) => !re.test(n));
      expect(
        uncovered,
        `清理正则未覆盖的 current 缓存族：${uncovered.join('、') || '（无）'}（current 清单与删除正则必须同族）`
      ).toEqual([]);
    }
  );

  test(
    'SWR-DATA-01: 换版后本地数据保持——设置（localStorage）+ 字体（IDB）+ FontFace 恢复，页面正常出壳',
    async ({ page }) => {
      test.setTimeout(300_000);
      // 本地数据保持 = 设置（localStorage）+ 字体（IDB）+ FontFace 恢复。
      // 换版装置复用 SWR-CLEAN-01：产物 sw.js / vv-sw-cleanup.js 的 BUILD_REVISION 全量
      // 替换 + reload（真实部署换版时这两个产物同步换新）。换版前种下：
      // ① 设置中心「字体」组代码字号 16 → 应用落 localStorage（vviewer:settings）；
      // ② IndexedDB vviewer 的 fonts store 直写一条合法字体记录（形制对齐
      //    apps/web/src/lib/stores/fontsStore.ts 的 FontRecord：out-of-line key=id，
      //    kind='url' 携 data ArrayBuffer，enabled=true）——字体字节取 vendor
      //    seti.woff（37KB 真 woff，非合成字节，FontFace.load 可真实解析）。
      // 换版前先 reload 一次确认产品启动恢复链（AppShell loadEnabledFontFaces +
      // applyFonts）把设置与字体 Face 都还原；随后换 REV 再 reload，断言三者全部
      // 保留、页面正常出壳（无 chrome-error）。
      const setiPath = new URL(
        '../../../packages/vviewer-highlight/assets/vscode-icons/seti/seti.woff',
        import.meta.url
      );
      const setiB64 = readFileSync(setiPath).toString('base64');
      const setiSize = readFileSync(setiPath).length;
      const fontCss = (): Promise<string> =>
        page.evaluate(() => document.getElementById('vv-font')?.textContent ?? '');
      const faceStates = (family: string): Promise<string[]> =>
        page.evaluate(
          (f) => [...document.fonts].filter((face) => face.family === f).map((face) => face.status),
          family
        );
      const idbFonts = (): Promise<Array<{ id: string; name: string; kind: string; enabled: boolean }>> =>
        page.evaluate(
          () =>
            new Promise((resolve) => {
              const open = indexedDB.open('vviewer');
              open.onupgradeneeded = () => {
                const d = open.result;
                if (!d.objectStoreNames.contains('fonts')) d.createObjectStore('fonts');
              };
              open.onsuccess = () => {
                const d = open.result;
                try {
                  const req = d.transaction('fonts', 'readonly').objectStore('fonts').getAll();
                  req.onsuccess = () =>
                    resolve(
                      ((req.result as Array<Record<string, unknown>>) ?? []).map((r) => ({
                        id: String(r.id ?? ''),
                        name: String(r.name ?? ''),
                        kind: String(r.kind ?? ''),
                        enabled: r.enabled === true
                      }))
                    );
                  req.onerror = () => resolve([]);
                } catch {
                  resolve([]);
                }
              };
              open.onerror = () => resolve([]);
            })
        );

      const swText = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
      const rev1 = swText.match(/vv-grammars-([^"'`\\]+)/)?.[1];
      expect(rev1, 'sw.js 应含 vv-grammars-<BUILD_REVISION> 缓存名').toBeTruthy();
      const rev = rev1 as string;
      const rev2 = `${rev}-swdata1`;

      const local = await startFixture(BUILD_DIR);
      try {
        await page.goto(local.base);
        await waitSwActivated(page);
        await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });

        // 换版前 ①：设置中心字体组代码字号 16 → 应用落盘
        await openSettings(page);
        await gotoGroup(page, '字体');
        const sizeInput = page.locator('input[aria-label="代码字号（px）"]');
        await sizeInput.fill('16');
        await sizeInput.press('Enter');
        await applySettings(page);
        await closeSettings(page);
        expect(
          await page.evaluate(
            () => (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { fonts?: { codeSize?: number } }).fonts?.codeSize
          ),
          '应用后 localStorage 应落盘 fonts.codeSize = 16'
        ).toBe(16);
        await expect.poll(fontCss, { timeout: 15_000 }).toContain('--vv-code-font-size: 16px');

        // 换版前 ②：IDB fonts store 直写 SwFont 记录（out-of-line key = rec.id）
        const seeded = await page.evaluate(
          async ({ b64, size }) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const rec = {
              id: 'font:swdata01',
              name: 'SwFont',
              family: 'SwFont',
              kind: 'url',
              data: bytes.buffer,
              size,
              enabled: true,
              addedAt: Date.now()
            };
            const d = await new Promise<IDBDatabase>((resolve, reject) => {
              const open = indexedDB.open('vviewer');
              open.onupgradeneeded = () => {
                const db = open.result;
                if (!db.objectStoreNames.contains('fonts')) db.createObjectStore('fonts');
              };
              open.onsuccess = () => resolve(open.result);
              open.onerror = () => reject(open.error);
            });
            try {
              await new Promise<void>((resolve, reject) => {
                const tx = d.transaction('fonts', 'readwrite');
                tx.objectStore('fonts').put(rec, rec.id);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
              });
            } finally {
              d.close();
            }
            return size;
          },
          { b64: setiB64, size: setiSize }
        );
        expect(seeded).toBeGreaterThan(1000);

        // 换版前 reload：确认设置（style#vv-font 16px）与字体（IDB → FontFace）已恢复
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
        await expect.poll(fontCss, { timeout: 20_000 }).toContain('--vv-code-font-size: 16px');
        await expect
          .poll(() => faceStates('SwFont'), { timeout: 20_000, message: '启动恢复应注册 SwFont FontFace' })
          .toContain('loaded');
        await expect.poll(async () => (await idbFonts()).length, { timeout: 10_000 }).toBe(1);

        // 部署换版模拟：改写 BUILD_REVISION + reload → 新 REV SW 接管并建新运行时缓存
        local.setRevRewrite(rev, rev2);
        try {
          await page.reload({ waitUntil: 'domcontentloaded' });
        } catch {
          // 换版 reload 与 autoUpdate reload 竞态：页面上下文在途销毁，判定交给轮询
        }
        const workerPath = '/_app/immutable/workers/assets/swr-probe.wasm';
        await expect
          .poll(
            async () => {
              try {
                await probe(page, `${local.base}${workerPath}`);
                const keys = await cacheNames(page);
                return keys?.includes(`vv-worker-wasm-${rev2}`) ?? false;
              } catch {
                return false;
              }
            },
            { timeout: 150_000, message: '等待新 REV SW 接管并建立新 REV 运行时缓存' }
          )
          .toBe(true);

        // 换版后：页面正常出壳（非 chrome-error）
        await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
        await expect(page.locator('#main-frame-error')).toHaveCount(0);

        // ① 设置保持：localStorage 仍在 + style#vv-font 仍注入 16px
        expect(
          await page.evaluate(
            () => (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { fonts?: { codeSize?: number } }).fonts?.codeSize
          ),
          '换版后 localStorage 设置仍应保留 fonts.codeSize = 16'
        ).toBe(16);
        await expect.poll(fontCss, { timeout: 20_000 }).toContain('--vv-code-font-size: 16px');

        // ② 字体保持：IDB fonts store 仍 1 条 + 启动恢复重建 SwFont FontFace
        const fontsAfter = await idbFonts();
        expect(fontsAfter, '换版后 IDB fonts store 应仍保留 1 条 SwFont 记录').toHaveLength(1);
        expect(fontsAfter[0]).toMatchObject({ id: 'font:swdata01', name: 'SwFont', kind: 'url', enabled: true });
        await expect
          .poll(() => faceStates('SwFont'), { timeout: 20_000, message: '换版后应恢复 SwFont FontFace' })
          .toContain('loaded');
      } finally {
        await local.close();
      }
    }
  );

  test(
    'SWR-AUTO-01: autoUpdate 自动 reload 接管——新版 SW 激活时打开中的页面自行重载并落新 REV 健康会话（P-A4）',
    async ({ page }) => {
      test.setTimeout(240_000);
      // 契约源（node_modules vite-plugin-pwa dist/client/build/register.js:39-47，
      // registerType autoUpdate 编译期 __SW_AUTO_UPDATE__==='true' 分支）：
      //   wb.addEventListener('activated', (event) => {
      //     if (event.isUpdate || event.isExternal) { window.location.reload(); }
      //   });
      // 与产物 sw.js 烘焙的 skipWaiting()/clientsClaim()（workbox-build generateSW
      // autoUpdate 默认，实测产物各恰 1 处）合链：新 SW 装升激活 → claim 在位页面 →
      // workbox-window 的 activated(isUpdate) → 页面自行 location.reload()。
      // 装置：REV 改写与 SWR-CLEAN-01 同源（伺服面全量替换 sw.js/vv-sw-cleanup.js
      // 的 BUILD_REVISION）。触发通道用 registration.update()——浏览器导航期 update
      // check 的等价 API：导航路径上「新装先于新页面注册完成」的安装竞态会让
      // activated(isUpdate) 落空（新页面注册时已是新 SW，无 isUpdate 可言），而本页
      // 的 workbox-window 在 boot 期即注册完毕、监听在位，update() 触发链路时序确定。
      // 断言纪律：页面加载计数经 addInitScript 写 sessionStorage（init 先于应用脚本，
      // 每次导航 +1）——测试只执行 goto 一次，此后计数器再增长即「未经测试动作的
      // 自行导航」＝自动 reload 本体的直接证据（manual-reload 接管面归 SWR-CLEAN-01）。
      await page.addInitScript(() => {
        const n = Number(sessionStorage.getItem('vv-swr-auto-loads') ?? '0') + 1;
        sessionStorage.setItem('vv-swr-auto-loads', String(n));
      });

      const swText = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
      const rev1 = swText.match(/vv-grammars-([^"'`\\]+)/)?.[1];
      expect(rev1, 'sw.js 应含 vv-grammars-<BUILD_REVISION> 缓存名').toBeTruthy();
      const rev = rev1 as string;
      const rev2 = `${rev}-swauto1`;

      const local = await startFixture(BUILD_DIR);
      try {
        await page.goto(local.base);
        await waitSwActivated(page);
        // 前提守卫：首装激活（无前代 SW → 非 update）不得触发自动 reload——
        // 计数应为恰 1（本测试只 goto 过一次）
        await expect
          .poll(
            () => safeEval(page, () => sessionStorage.getItem('vv-swr-auto-loads')),
            { timeout: 10_000, message: '读取页面加载计数' }
          )
          .toBe('1');

        // 部署 v2：产物内 REV 改写（真实换版时随部署同步换新）→ 注册级 update check
        local.setRevRewrite(rev, rev2);
        await page.evaluate(() => {
          return navigator.serviceWorker.getRegistration().then((reg) => {
            if (!reg) throw new Error('registration 缺失');
            return reg.update();
          });
        });

        // 自动 reload 本体：除 goto 外零测试导航，计数再增长 = 页面自行重载发生过
        await expect
          .poll(
            async () => {
              const v = await safeEval(page, () => sessionStorage.getItem('vv-swr-auto-loads'));
              return v === null ? 0 : Number(v);
            },
            { timeout: 120_000, message: '等待 autoUpdate 自动 reload（页面自行导航）' }
          )
          .toBeGreaterThan(1);

        // 接管信号：新 REV SW 已控制会话并建立新 REV 运行时缓存（探针 workerPath
        // 触发 vv-worker-wasm-<rev2> 写入；旧 REV 缓存清理主责归 SWR-CLEAN-01，
        // 此处只留「旧族已不在」的最小护栏）
        const workerPath = '/_app/immutable/workers/assets/swr-probe.wasm';
        await expect
          .poll(
            async () => {
              try {
                await probe(page, `${local.base}${workerPath}`);
                const keys = await cacheNames(page);
                return keys?.includes(`vv-worker-wasm-${rev2}`) ?? false;
              } catch {
                return false;
              }
            },
            { timeout: 120_000, message: '等待新 REV SW 接管并建立新 REV 运行时缓存' }
          )
          .toBe(true);

        // 自动 reload 落点为健康会话：壳在位、无 chrome-error、旧 REV worker-wasm 族
        // 不再在场（activate 清理已跑）
        await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
        await expect(page.locator('#main-frame-error')).toHaveCount(0);
        await expect
          .poll(
            async () => {
              const keys = await cacheNames(page);
              if (keys === null) return -1;
              return keys.filter((k) => k.startsWith('vv-worker-wasm-') && k !== `vv-worker-wasm-${rev2}`).length;
            },
            { timeout: 60_000, message: '等待旧 REV vv-worker-wasm 缓存被清理' }
          )
          .toBe(0);
      } finally {
        await local.close();
      }
    }
  );

  test(
    'SWR-DATA-02: 换版后本地数据保持 II——会话快照（kv tabs）/workspace 结构/主题/图标主题记录保留 + precache 单份（P-B9）',
    async ({ page }) => {
      test.setTimeout(300_000);
      // P-B9 扩展（SWR-DATA-01 的姊妹锚）：SWR-DATA-01 钉设置（localStorage）+ IDB
      // fonts + FontFace 恢复；本锚补钉会话与主题面四件——
      // ① kv 'tabs'（旧键，AppShell 只读迁移源，persist 不回写 → 严格逐字节等）；
      // ② kv 'workspaces'（v2 快照，AppShell.restore 消费。restore 会对「来源不可
      //    重建」的 tab 落占位并经 addTab → persist() **重写**本键——故本键不做
      //    逐字节等，钉「换版后快照身份仍完整」（workspace id / 来源 storeId /
      //    tab 名与路径保留）+ UI 面：占位 tab 'big.bin' 在标签栏可见（会话跨
      //    换版恢复的用户语义）；
      // ③ themes store / ④ iconThemes store（导入记录，boot 期只在设置引用时读，
      //    本锚不引用 → 严格逐字节等）。
      // precache 单份：换版接管后 workbox-precache-* 缓存名恰 1 个、index.html 恰
      // 1 条（workbox-build 对 additional 条目不去重的双 revision 冲突面——
      // vite.config.ts html 不入 glob 的防线语义，换版后仍成立）。
      // 装置复用 SWR-DATA-01/SWR-CLEAN-01：REV 改写 + reload。
      const swText = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
      const rev1 = swText.match(/vv-grammars-([^"'`\\]+)/)?.[1];
      expect(rev1, 'sw.js 应含 vv-grammars-<BUILD_REVISION> 缓存名').toBeTruthy();
      const rev = rev1 as string;
      const rev2 = `${rev}-swdata2`;

      // 期望值两侧（Node 侧构造，evaluate 只收 JSON 字符串做严格比对）
      const tabsSeed = [
        {
          id: 'tab:swdata2',
          storeId: 'remote:swd2host',
          storeLabel: 'swd2host',
          storeBase: 'http://swd2host:9',
          path: 'sub/big.bin',
          name: 'big.bin',
          kind: 'restorable',
          scrollTop: 0,
          active: true,
          size: 2097152
        }
      ];
      const themesSeed = {
        id: 'imported:swdata2',
        name: 'SwData2Theme',
        kind: 'dark',
        colors: { 'editor.background': '#112233' },
        tokenColors: [{ scope: ['comment'], settings: { foreground: '#445566' } }],
        source: 'json',
        addedAt: 1_700_000_000_000
      };
      const iconThemesSeed = {
        id: 'imported:swdata2i',
        name: 'SwData2Icons',
        manifest: {
          name: 'SwData2Icons',
          fileNames: {},
          fileExtensions: {},
          languageIds: {},
          folderNames: {},
          folderNamesExpanded: {},
          hidesExplorerArrows: false,
          fonts: [],
          fontsById: {}
        },
        fonts: [],
        source: 'json',
        addedAt: 1_700_000_000_000
      };
      const workspacesSeed = {
        activeId: 'w9',
        workspaces: [
          {
            id: 'w9',
            name: 'SwData2',
            sources: [
              { kind: 'remote', storeId: 'remote:swd2host', storeLabel: 'swd2host', storeBase: 'http://swd2host:9' }
            ],
            createdAt: 1_700_000_000_000,
            tabs: tabsSeed,
            activeTabId: 'tab:swdata2'
          }
        ]
      };

      const idbGetAll = (store: string): Promise<unknown[]> =>
        page.evaluate(
          (s) =>
            new Promise((resolve) => {
              const open = indexedDB.open('vviewer');
              open.onupgradeneeded = () => {
                const d = open.result;
                for (const st of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
                  if (!d.objectStoreNames.contains(st)) d.createObjectStore(st);
                }
              };
              open.onsuccess = () => {
                const d = open.result;
                try {
                  const req = d.transaction(s, 'readonly').objectStore(s).getAll();
                  req.onsuccess = () => resolve((req.result as unknown[]) ?? []);
                  req.onerror = () => resolve([]);
                } catch {
                  resolve([]);
                } finally {
                  d.close();
                }
              };
              open.onerror = () => resolve([]);
            }),
          store
        );
      const kvRead = (key: string): Promise<unknown> =>
        page.evaluate(
          (k) =>
            new Promise((resolve) => {
              const open = indexedDB.open('vviewer');
              open.onsuccess = () => {
                const d = open.result;
                try {
                  const req = d.transaction('kv', 'readonly').objectStore('kv').get(k);
                  req.onsuccess = () => resolve(req.result ?? null);
                  req.onerror = () => resolve(null);
                } catch {
                  resolve(null);
                } finally {
                  d.close();
                }
              };
              open.onerror = () => resolve(null);
            }),
          key
        );
      // 换版 reload 与 autoUpdate 自动 reload 竞态：读 IDB 的 evaluate 可能撞上
      // 「Execution context was destroyed」（autoUpdate reload 在途销毁页面上下文，
      // t18 门禁 mobile 首轮实证）——IDB 读为纯读，撞毁即重试（playwright expect.poll
      // 对 evaluate 抛错同样按可重试失败处理，此处显式包装令深比较断言可复用）。
      const stableRead = async <T>(fn: () => Promise<T>, tries = 6): Promise<T> => {
        let lastErr: unknown;
        for (let i = 0; i < tries; i++) {
          try {
            return await fn();
          } catch (e) {
            lastErr = e;
            await page.waitForTimeout(300);
          }
        }
        throw lastErr;
      };
      const seedAll = (): Promise<void> =>
        page.evaluate(
          async ({ tabs, workspaces, themes, iconThemes }) => {
            const open = indexedDB.open('vviewer');
            open.onupgradeneeded = () => {
              const d = open.result;
              for (const st of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
                if (!d.objectStoreNames.contains(st)) d.createObjectStore(st);
              }
            };
            const db: IDBDatabase = await new Promise((resolve, reject) => {
              open.onsuccess = () => resolve(open.result);
              open.onerror = () => reject(open.error);
            });
            try {
              await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(['kv', 'themes', 'iconThemes'], 'readwrite');
                tx.objectStore('kv').put(tabs, 'tabs');
                tx.objectStore('kv').put(workspaces, 'workspaces');
                tx.objectStore('themes').put(themes, (themes as { id: string }).id);
                tx.objectStore('iconThemes').put(iconThemes, (iconThemes as { id: string }).id);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
              });
            } finally {
              db.close();
            }
          },
          { tabs: tabsSeed, workspaces: workspacesSeed, themes: themesSeed, iconThemes: iconThemesSeed }
        );

      const local = await startFixture(BUILD_DIR);
      try {
        await page.goto(local.base);
        await waitSwActivated(page);
        await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });

        // 换版前播种（boot 已建 v5 五 store——先于首 reload 消费）
        await seedAll();

        // 换版前 reload：restore 消费快照（占位 tab 在场）+ 播种记录不被 boot 清写
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
        await expect(page.locator('.vv-tab', { hasText: 'big.bin' })).toBeVisible({ timeout: 20_000 });
        expect(JSON.stringify(await stableRead(() => kvRead('tabs'))), 'kv tabs（旧键，无回写通道）应逐字节保留').toBe(
          JSON.stringify(tabsSeed)
        );
        const themesPre = await stableRead(() => idbGetAll('themes'));
        expect(themesPre, 'themes store 应恰 1 条播种记录').toHaveLength(1);
        expect(JSON.stringify(themesPre[0]), 'themes 记录应逐字节保留').toBe(JSON.stringify(themesSeed));
        const iconsPre = await stableRead(() => idbGetAll('iconThemes'));
        expect(iconsPre, 'iconThemes store 应恰 1 条播种记录').toHaveLength(1);
        expect(JSON.stringify(iconsPre[0]), 'iconThemes 记录应逐字节保留').toBe(JSON.stringify(iconThemesSeed));

        // 部署换版模拟：改写 BUILD_REVISION + reload → 新 REV SW 接管
        local.setRevRewrite(rev, rev2);
        try {
          await page.reload({ waitUntil: 'domcontentloaded' });
        } catch {
          // 换版 reload 与 autoUpdate reload 竞态：页面上下文在途销毁，判定交给轮询
        }
        const workerPath = '/_app/immutable/workers/assets/swr-probe.wasm';
        await expect
          .poll(
            async () => {
              try {
                await probe(page, `${local.base}${workerPath}`);
                const keys = await cacheNames(page);
                return keys?.includes(`vv-worker-wasm-${rev2}`) ?? false;
              } catch {
                return false;
              }
            },
            { timeout: 150_000, message: '等待新 REV SW 接管并建立新 REV 运行时缓存' }
          )
          .toBe(true);

        // 换版后：页面正常出壳（非 chrome-error）
        await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
        await expect(page.locator('#main-frame-error')).toHaveCount(0);

        // ① 会话快照跨换版恢复（用户语义）：占位 tab 'big.bin' 仍在标签栏；
        //    kv 'workspaces' 经 restore 占位链被产品重写（预期内），钉身份保留——
        //    workspace id / 来源 storeId / tab 名与路径在重写后快照中仍完整
        await expect(page.locator('.vv-tab', { hasText: 'big.bin' })).toBeVisible({ timeout: 20_000 });
        const wsAfter = (await stableRead(() => kvRead('workspaces'))) as {
          activeId?: string;
          workspaces?: Array<{
            id?: string;
            sources?: Array<{ storeId?: string }>;
            tabs?: Array<{ name?: string; path?: string; storeId?: string }>;
          }>;
        } | null;
        expect(wsAfter, '换版后 kv workspaces 快照应在场').not.toBeNull();
        const ws0 = wsAfter?.workspaces?.[0];
        expect(ws0?.id, 'workspace id 应保留').toBe('w9');
        expect(ws0?.sources?.some((s) => s.storeId === 'remote:swd2host'), '来源 storeId 应保留').toBe(true);
        expect(
          ws0?.tabs?.some((t) => t.name === 'big.bin' && t.path === 'sub/big.bin'),
          'tab 名与路径应保留'
        ).toBe(true);

        // ② kv 'tabs'（persist 不回写的旧键）：逐字节保留
        expect(JSON.stringify(await stableRead(() => kvRead('tabs'))), '换版后 kv tabs 应逐字节保留').toBe(
          JSON.stringify(tabsSeed)
        );

        // ③④ themes / iconThemes：逐字节保留
        const themesAfter = await stableRead(() => idbGetAll('themes'));
        expect(themesAfter, '换版后 themes store 应仍恰 1 条').toHaveLength(1);
        expect(JSON.stringify(themesAfter[0]), '换版后 themes 记录应逐字节保留').toBe(
          JSON.stringify(themesSeed)
        );
        const iconsAfter = await stableRead(() => idbGetAll('iconThemes'));
        expect(iconsAfter, '换版后 iconThemes store 应仍恰 1 条').toHaveLength(1);
        expect(JSON.stringify(iconsAfter[0]), '换版后 iconThemes 记录应逐字节保留').toBe(
          JSON.stringify(iconThemesSeed)
        );

        // ⑤ precache 单份：换版后 PWA-12 不变量——index.html 恰 1 条。读数走轮询到
        //     落定态：接管窗内旧 REV SW 的在途 fetch 可短暂双写 index.html 缓存键
        //     （index.html 的 manifest revision 即 BUILD_REVISION，改写 sw.js 即换键）
        //     与复活旧 REV 运行时缓存族；旧 REV SW 终止后 workbox activate 清理落定，
        //     单份不变量成立（首轮门禁实测 t+5s 起恒 1，此后 40s 稳定）。
        //     旧族判据用缓存名后缀 `-${rev2}` 精确匹配（新 REV 族名 = `vv-<族>-<rev2>`；
        //     rev2 是 rev 的超串，按 rev 前缀 includes 会把新族误计为旧——按 rev2 后缀
        //     不匹配才计旧）。
        let precacheStable = { indexCount: -1, count: -1, oldRevFamilies: -1 };
        await expect
          .poll(
            async () => {
              const snap = await page.evaluate(async (revPrefix) => {
                const names = await caches.keys();
                const pc = names.filter((n) => n.startsWith('workbox-precache-'));
                if (pc.length !== 1) return null;
                const reqs = await (await caches.open(pc[0] as string)).keys();
                return {
                  indexCount: reqs.filter((r) => {
                    const p = new URL(r.url).pathname;
                    return p === '/' || p.endsWith('/index.html');
                  }).length,
                  count: reqs.length,
                  oldRevFamilies: names.filter((n) => n.startsWith('vv-') && !n.endsWith(`-${revPrefix}`)).length,
                  oldNames: names.filter((n) => n.startsWith('vv-') && !n.endsWith(`-${revPrefix}`))
                };
              }, rev2);
              if (snap === null) return 'no-precache';
              precacheStable = snap;
              return `${snap.indexCount}/${snap.oldRevFamilies}:${snap.oldNames.join(',')}`;
            },
            {
              timeout: 90_000,
              message: '等待换版落定：precache index.html 单份 + 旧 REV 运行时缓存族清零'
            }
          )
          .toMatch(/^1\/0:$/);
        expect(precacheStable.count, 'precache 条目数 > 10').toBeGreaterThan(10);
      } finally {
        await local.close();
      }
    }
  );

  test('SWR-CLEAN-03: 清理脚本反向不变量——每条运行时路由的 cacheName 都在 current 清单内、清单无多余条目', async () => {
    const cleanupText = await readFile(join(BUILD_DIR, 'vv-sw-cleanup.js'), 'utf8');
    const currentMatch = /const current = (\[[^\]]*\]);/.exec(cleanupText);
    expect(currentMatch, 'vv-sw-cleanup.js 应烘焙 current 缓存清单').toBeTruthy();
    const current = JSON.parse(currentMatch?.[1] ?? '[]') as string[];

    const sw = await readFile(join(BUILD_DIR, 'sw.js'), 'utf8');
    const rows = parseRoutes(sw);
    const routeCacheNames = [
      ...new Set(
        rows
          .filter((r) => r.kind === 'cache')
          .map((r) => r.cacheName ?? '')
          .filter((n) => n !== '')
      )
    ];
    expect(routeCacheNames.length, '产物应含运行时路由的 cacheName').toBeGreaterThan(0);

    // 反向不变量（新增族忘进 current 清单 → 该族旧 REV 缓存既不被任何路由命中、
    // 也不在删除候选内 → 静默泄漏）
    const missing = routeCacheNames.filter((n) => !current.includes(n));
    expect(
      missing,
      `未登记进 current 清单的路由缓存名：${missing.join('、') || '（无）'}（新增族必须同时进 current 清单与删除正则）`
    ).toEqual([]);
    // 清单不得含已无路由对应的陈旧条目（陈旧条目使删除候选与实际族脱节）
    const orphans = current.filter((n) => !routeCacheNames.includes(n));
    expect(
      orphans,
      `current 清单中无对应路由的条目：${orphans.join('、') || '（无）'}`
    ).toEqual([]);
  });
});
