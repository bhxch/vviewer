import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { openFile } from './helpers';
import { setGrammarCdnCustom } from './settings-center';

/**
 * b-grammar-multi-base E2E（grammar 资产分层链的多基合并与跳层，GRF-09~12）：
 * 三层资产解析链（grammarLayers.ts）在 CDN 拆包多基形态下的四条行为锚：
 *
 * - GRF-09：同源层与 CDN 层 first-wins 对照（**两层对照**——三层链中的 server 层因
 *   未连接服务器而不参与）——**成对计数**：同源 java.wasm 命中 ≥1 且请求 URL 的 host
 *   为预览服 origin（同源形态 /grammars/java.wasm），CDN 侧 java.wasm 命中**恰 0**
 *   （first-wins 被打破→改为 last-wins 时此处必然 >0 → 本条红）；
 * - GRF-10：中间层跳层（p2 manifest 403 → 该域一条跳层 warn）**不阻塞后续层**：p3 的
 *   python 仍 tree-sitter 生效且 wasm 取自 p3（未回落 p1/同源）；
 * - GRF-11：custom 多基（`|` 分隔）三基合并——三语言各落 p1/p2/p3，wasm 分别取自
 *   各自子包 base，**跨包不混流**（逐语言绑定 base，非「tree-sitter 生效」泛断言）；
 * - GRF-12：多基 CDN 层 manifest 请求按 p1→pN **串行到达**（到达序断言，禁 Date.now
 *   跨进程时序断言）——含「p2/p3 不得在 p1 在途窗口内到达」的并发否证。
 *
 * 编号段：GRF-（**续 09**）——GRF-01..08 已占用于 b-grammar-spa-fallback.spec.ts
 * （rg 核对 apps/web/e2e 全目录）；b-grammar-layers.spec.ts 的两条用例标题为
 * 「分层链用例 N」，未占 GRF- 段；既有锚不重复布点（CDN 兜底正锚 / CDN 不可达降级
 * 归 b-grammar-layers，SPA-fallback 嗅探归 GRF-01..08）。
 *
 * 来源 spec/plan：docs/superpowers/plans/2026-11-19-e2e-strengthening.md §3.3
 * （决策 D7：e2e 构建不注入 VV_GRAMMAR_PACK_COUNT → unpkg/cn 档恒单基；多基一律走
 * custom 多基输入，层名 cdn-p1..cdn-pN 由 base 顺序决定）。
 *
 * 链路源码锚：
 * - apps/web/src/lib/grammarLayers.ts:100-117 assembleGrammarLayers（candidates 顺序
 *   same-origin → server → cdn-pN；本域不连服务器，serverBase 为 null → server 层
 *   不入列；for 循环内逐层 await fetchGrammarManifest → 串行语义）
 * - apps/web/src/lib/grammarLayers.ts:51-60 mergeGrammarLayers（first-wins：同名语言
 *   以先命中层为准，out[lang] 已有则 continue）
 * - apps/web/src/lib/grammarLayers.ts:66-86 fetchGrammarManifest（非 2xx / 网络错 →
 *   null + 「skipping this asset layer」warn 跳层，文案 :70 / :83）
 * - apps/web/src/lib/cdnProfiles.ts:49-55 parseMultiBase（`|` 分隔多基解析）
 * - apps/web/src/lib/highlightClient.ts:386-402 create（CDN base 运行时解析 + 层装配）
 * - apps/web/src/lib/AppShell.svelte:912-914（grammars 档位 diff → recreateHighlightClient
 *   → 新代际重跑层装配）
 *
 * 装置复用声明：文件注入走 __vvOpenDirImpl（**本文件内独立副本** openDir，形态抄
 * b-grammar-layers.spec.ts:49-61——spec 之间不得互相 import）；树行点击复用
 * helpers.ts 的 openFile（≤900px 抽屉适配内建）；设置中心复用 settings-center.ts 的
 * setGrammarCdnCustom（自带应用，一步到位）；mockOriginManifest / mockSubPack /
 * countOriginWasm 为**本文件内独立副本**（形态抄 b-grammar-layers.spec.ts:76-101/
 * 220-250 与 b-grammar-spa-fallback.spec.ts:258-265）。
 *
 * 装置硬约束：①每场景先 page.route 断掉构建期缺省 CDN 域（glob：双星包住
 * cdn.grammars.test 整域，abort 断连）——default 档每次 create() 都真请求该域
 * （highlightClient.ts:392 + grammarLayers.ts:110-116；不短路即违反零外网）；
 * **abort 使 fetch reject → 仍走
 * grammarLayers.ts:82-84 的 catch → 照样产出该域一条跳层 warn**，故本 spec 所有
 * console 断言**一律按 host 分流**，禁止任何全局 warn 计数断言；②跨源 fulfill 必须
 * 显式 access-control-allow-origin: *（否则浏览器 CORS 检查拦下）；③wasm 字节经
 * request.get('/grammars/<lang>.wasm') 取同源构建产物（不读盘）。
 *
 * 断言口径：**成对计数**（正负两面同时钉死，避免恒真断言）——同源面命中数与 CDN 面
 * 命中数分开断言；console warn 按 host 分流计数；顺序用**到达序**表达（禁 Date.now
 * 跨进程时序断言——e2e 硬约定 §10）。
 *
 * serviceWorkers: 'block'：PWA SW 对 /grammars/*.wasm 注册 CacheFirst，经 SW fetch
 * handler 放行/转发的请求 page.route 拦不到（b-grammar-layers.spec.ts:23-28 已知边界）
 * ——屏蔽 SW 求确定性（注册失败被 workbox-window 捕获，页面功能不受影响）。
 */
test.use({ serviceWorkers: 'block' });

/** 构建期缺省 CDN 域（default 档 base = https://cdn.grammars.test/grammars/） */
const DEFAULT_CDN_HOST = 'cdn.grammars.test';

/** 本域用到的 CDN 子包域（层名 cdn-p1..cdn-pN 由 base 顺序决定，与 host 一一对应） */
const PACK_HOSTS = ['cdn-p1.test', 'cdn-p2.test', 'cdn-p3.test'] as const;

/** GRF-09/10/11 载入的 .java 文件（短小、语法特征明确：tree-sitter 与 hljs 均可识别） */
const JAVA_SRC = [
  'package com.vviewer.demo;',
  '',
  'public class Hello {',
  '    public static String greet(String name) {',
  '        return "hello " + name;',
  '    }',
  '}'
].join('\n');

/** GRF-11 载入的 .rs 文件 */
const RUST_SRC = ['pub fn greet(name: &str) -> String {', '    format!("hello {name}")', '}', ''].join('\n');

/** GRF-10/11 载入的 .py 文件 */
const PYTHON_SRC = [
  'def greet(name: str) -> str:',
  '    return f"hello {name}"',
  '',
  '',
  'if __name__ == "__main__":',
  '    print(greet("world"))',
  ''
].join('\n');

interface FilePayload {
  name: string;
  type: string;
  content: string;
}

/**
 * 目录注入通道（__vvOpenDirImpl；形态抄 b-grammar-layers.spec.ts:49-61，本文件独立
 * 副本——spec 之间不得互相 import）。**一次调用注入全部文件**：二次注入不落树
 * （目录源被替换），故多语言场景必须单次注入。
 */
async function openDir(page: Page, payloads: FilePayload[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((payloads) => {
    const files = payloads.map(({ name, type, content }) => {
      const f = new File([content], name, { type });
      Object.defineProperty(f, 'webkitRelativePath', { value: `grf-multi/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
  }, payloads);
}

/** 预览服 origin（baseURL 派生——同源判定基准；缺配置即用例装置事故，非产品缺陷） */
function previewOriginOf(baseURL: string | undefined): string {
  if (!baseURL) throw new Error('playwright baseURL 缺失（apps/web/playwright.config.ts use.baseURL）');
  return new URL(baseURL).origin;
}

/** 断掉构建期缺省 CDN 层（零外网硬约束；abort 仍产出该域一条跳层 warn——按 host 分流） */
async function blockDefaultCdnLayer(page: Page): Promise<void> {
  await page.route(`**/${DEFAULT_CDN_HOST}/**`, (route) => route.abort());
}

/**
 * mock 同源 grammar manifest：从真实构建产物读取清单后按需剥离语言条目。
 * - strip 列出 → 从清单删除（模拟 lite 集不含该语言：GRF-10/11）
 * - strip 为空 → 原样保留（GRF-09：同源层提供 java，与 CDN 层形成 first-wins 对照）
 * 路由匹配限定同源 host（预览服 origin）：跨源 CDN 清单走各子包 mock，互不顶替。
 */
async function mockOriginManifest(
  page: Page,
  request: APIRequestContext,
  previewOrigin: string,
  strip: string[] = []
): Promise<{ hits: () => number }> {
  const res = await request.get('/grammars/manifest.json');
  expect(res.ok(), '同源 grammar manifest 构建产物可达').toBeTruthy();
  const manifest = (await res.json()) as { grammars: Record<string, unknown> };
  for (const lang of strip) delete manifest.grammars[lang];
  let hits = 0;
  await page.route(
    (url) => url.origin === previewOrigin && url.pathname.endsWith('/grammars/manifest.json'),
    (route) => {
      hits++;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(manifest)
      });
    }
  );
  return { hits: () => hits };
}

/**
 * 同源 grammar wasm 观测面：计数并放行真实网络（形态抄
 * b-grammar-spa-fallback.spec.ts:258-265 countOriginAsset）。
 * 计数面落在路由层而非 page.on('request')：grammar wasm 由 tree-sitter worker 内
 * fetch（主线程预热 warmHighlightAsset 依赖 navigator.serviceWorker.ready，SW 屏蔽
 * 下不执行——highlightClient.ts:106-117），路由计数对 worker 请求同样可见。
 */
async function countOriginWasm(page: Page, previewOrigin: string): Promise<string[]> {
  const hits: string[] = [];
  await page.route(
    (url) =>
      url.origin === previewOrigin &&
      url.pathname.endsWith('.wasm') &&
      url.pathname.includes('/grammars/'),
    (route) => {
      hits.push(route.request().url());
      return route.continue();
    }
  );
  return hits;
}

/** CDN 子包 mock 装置（形态抄 b-grammar-layers.spec.ts:220-250，本文件独立副本） */
interface SubPackSpec {
  /** 子包域 host */
  host: string;
  /** 该子包清单提供的语言（manifest 唯一条目） */
  lang: string;
  /** wasm 真实字节（request.get('/grammars/<lang>.wasm') 取同源构建产物） */
  wasm: Buffer;
  /** manifest 应答状态（403 → 该层跳层语义） */
  manifestStatus: number;
  /** manifest 应答前的额外延迟（毫秒）：GRF-12 撑开 p1 的「在途」窗口以判串行/并发 */
  manifestDelayMs?: number;
}

/** 子包在途观测（GRF-12 串行/并发判别的共享状态） */
interface PackConcurrencyProbe {
  /** 在途（已收 manifest 请求、尚未应答）的子包 host */
  pending: Set<string>;
  /** 并发证据：`${在途host}<-${新到host}` */
  concurrentArrivals: string[];
}

/**
 * mock 一个 CDN 子包（manifest + 该语言 wasm 各自伺服；返回该子包收到的全部请求 URL
 * 按到达序，供逐语言/逐域命中计数断言）。
 */
async function mockSubPack(
  page: Page,
  pack: SubPackSpec,
  concurrency?: PackConcurrencyProbe
): Promise<string[]> {
  const hits: string[] = [];
  await page.route(`**/${pack.host}/**`, async (route) => {
    const url = route.request().url();
    hits.push(url);
    if (url.endsWith('/grammars/manifest.json')) {
      // 到达即判并发：若已有其他子包在途（已收请求、尚未应答）→ 并发证据
      if (concurrency) {
        for (const other of concurrency.pending) {
          concurrency.concurrentArrivals.push(`${other}<-${pack.host}`);
        }
        concurrency.pending.add(pack.host);
      }
      if (pack.manifestDelayMs) await new Promise((r) => setTimeout(r, pack.manifestDelayMs));
      // 在途窗口在应答发出前关闭（避免与浏览器侧交付/后续请求的竞态误判）
      if (concurrency) concurrency.pending.delete(pack.host);
      const status = pack.manifestStatus;
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body:
          status === 200
            ? JSON.stringify({ grammars: { [pack.lang]: { file: `${pack.lang}.wasm`, aliases: [] } } })
            : 'forbidden'
      });
    }
    if (url.endsWith(`/grammars/${pack.lang}.wasm`)) {
      return route.fulfill({
        status: 200,
        contentType: 'application/wasm',
        headers: { 'access-control-allow-origin': '*' },
        body: pack.wasm
      });
    }
    return route.abort();
  });
  return hits;
}

/** wasm 真实字节（经 e2e 服务器取同源构建产物——不读盘；跨源 fulfill 另补 ACAO 头） */
async function wasmBytes(request: APIRequestContext, lang: string): Promise<Buffer> {
  const res = await request.get(`/grammars/${lang}.wasm`);
  expect(res.ok(), `同源 ${lang}.wasm 构建产物可达`).toBeTruthy();
  return res.body();
}

/** E2E 观测口径：最近一次高亮的落定值（highlightClient withDebug 写入） */
async function lastHighlight(page: Page): Promise<{ ok?: boolean; lang?: string }> {
  return page.evaluate(() => {
    const dbg = window as unknown as { __vvLastHighlightOk?: boolean; __vvLastHighlightLang?: string };
    return { ok: dbg.__vvLastHighlightOk, lang: dbg.__vvLastHighlightLang };
  });
}

/** 等高亮落定（ok + lang 成对断言——避免上一个语言的落定值误配） */
async function expectHighlight(
  page: Page,
  expected: { ok: boolean; lang: string },
  message: string
): Promise<void> {
  await expect.poll(() => lastHighlight(page), { timeout: 30_000, message }).toEqual(expected);
}

/**
 * 跳层 warn 探针（**按 host 分流**）：缺省层 abort 亦产出该域一条 warn，故任何
 * 「恰一条」计数只对目标域成立，禁止全局计数。
 */
interface LayerSkipProbe {
  /** 含指定 host 的跳层 warn（文案含 "skipping this asset layer"） */
  byHost: (host: string) => string[];
  /** 未捕获异常 */
  pageErrors: string[];
}

function attachLayerSkipProbe(page: Page): LayerSkipProbe {
  const skips: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'warning') return;
    const text = msg.text();
    if (text.includes('skipping this asset layer')) skips.push(text);
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  return {
    byHost: (host: string) => skips.filter((t) => t.includes(host)),
    pageErrors
  };
}

test('GRF-09: 同源层与 CDN 层 first-wins（两层对照；服务端层未参与）：成对计数——同源 java.wasm 命中且 URL 为同源形态，CDN 侧 java.wasm 命中恰 0', async ({
  page,
  request,
  baseURL
}) => {
  test.setTimeout(90_000);
  const previewOrigin = previewOriginOf(baseURL);
  // 缺省 CDN 层断网（零外网；abort 仍产出该域一条跳层 warn——按 host 分流，不计全局）
  await blockDefaultCdnLayer(page);
  // 同源 manifest **保留** java（不剥离）：同源层与 CDN 层提供同一语言 → first-wins 对照
  await mockOriginManifest(page, request, previewOrigin);
  // 同源 wasm 观测面（计数 + 放行真实网络）
  const originWasmUrls = await countOriginWasm(page, previewOrigin);
  // CDN 层钉死 custom 多基**单基**形态（不走 unpkg 档——档位切换需额外设置步骤，
  // 漏步则 CDN 层请求根本不发、断言恒空）
  const p1Hits = await mockSubPack(page, {
    host: 'cdn-p1.test',
    lang: 'java',
    wasm: await wasmBytes(request, 'java'),
    manifestStatus: 200
  });

  await page.goto('/');
  await setGrammarCdnCustom(page, 'https://cdn-p1.test/grammars/');
  await openDir(page, [{ name: 'Hello.java', type: 'text/x-java-source', content: JAVA_SRC }]);
  await openFile(page, 'Hello.java');

  // 高亮落定：java 走 tree-sitter（first-wins 拿到同源层的 java 条目）
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 30_000 });
  await expectHighlight(page, { ok: true, lang: 'java' }, '等待 java 高亮成功（同源层 wasm）');

  // ①成对计数正端：同源面 java.wasm 命中 ≥1，且请求 URL 的 host 为预览服 origin
  //   （同源形态 /grammars/java.wasm）——wasm 确实取自同源层
  const originJavaWasm = originWasmUrls.filter((u) => u.endsWith('/grammars/java.wasm'));
  expect(originJavaWasm.length, '同源 java.wasm 命中数').toBeGreaterThanOrEqual(1);
  expect(
    originJavaWasm.every((u) => new URL(u).origin === previewOrigin),
    `同源 java.wasm 请求 URL 的 origin（实得 ${JSON.stringify(originJavaWasm)}）`
  ).toBe(true);
  expect(
    originJavaWasm.every((u) => new URL(u).pathname.endsWith('/grammars/java.wasm')),
    `同源 java.wasm 请求 URL 的路径形态（实得 ${JSON.stringify(originJavaWasm)}）`
  ).toBe(true);
  // ②成对计数负端：CDN 侧 java.wasm 命中**恰 0**（first-wins 被打破→改为 last-wins
  //   时此处必然 >0 → 本条红）
  const cdnJavaWasm = p1Hits.filter((u) => u.endsWith('/grammars/java.wasm'));
  expect(cdnJavaWasm.length, 'CDN 侧 java.wasm 命中数（first-wins 应恰 0）').toBe(0);
  // ④CDN 层仍参与拉取（manifest 被请求，条目只是被同源抢先）——非「CDN 层缺席」
  expect(p1Hits.filter((u) => u.endsWith('/grammars/manifest.json')).length, 'CDN 层 manifest 命中数').toBeGreaterThanOrEqual(1);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('GRF-10: 中间层跳层不阻塞后续层：p2 manifest 403 → p3 的语言仍 tree-sitter 生效且 wasm 来自 p3', async ({
  page,
  request,
  baseURL
}) => {
  test.setTimeout(90_000);
  const previewOrigin = previewOriginOf(baseURL);
  await blockDefaultCdnLayer(page);
  // 同源 manifest 剥离 java/rust/python（三个语言只能来自 custom 多基 CDN 层）
  await mockOriginManifest(page, request, previewOrigin, ['java', 'rust', 'python']);
  const originWasmUrls = await countOriginWasm(page, previewOrigin);
  const p1Hits = await mockSubPack(page, {
    host: 'cdn-p1.test',
    lang: 'java',
    wasm: await wasmBytes(request, 'java'),
    manifestStatus: 200
  });
  // p2 manifest 403 → 该层跳层（仅 warn，不阻塞后续层）
  const p2Hits = await mockSubPack(page, {
    host: 'cdn-p2.test',
    lang: 'rust',
    wasm: await wasmBytes(request, 'rust'),
    manifestStatus: 403
  });
  const p3Hits = await mockSubPack(page, {
    host: 'cdn-p3.test',
    lang: 'python',
    wasm: await wasmBytes(request, 'python'),
    manifestStatus: 200
  });

  const probe = attachLayerSkipProbe(page);
  await page.goto('/');
  await setGrammarCdnCustom(
    page,
    'https://cdn-p1.test/grammars/|https://cdn-p2.test/grammars/|https://cdn-p3.test/grammars/'
  );
  await openDir(page, [{ name: 'greet.py', type: 'text/x-python', content: PYTHON_SRC }]);
  await openFile(page, 'greet.py');

  // p2 层跳层：该域恰一条跳层 warn（按 host 分流——缺省层 abort 的 warn 不计入）
  await expect
    .poll(() => probe.byHost('cdn-p2.test').length, {
      timeout: 20_000,
      message: '等待 p2 子包跳层的 console.warn（该域恰一条）'
    })
    .toBe(1);
  expect(probe.byHost('cdn-p2.test')[0]).toContain('skipping this asset layer');
  // 跳层不阻塞后续层：p3 的 python 仍 tree-sitter 生效
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 30_000 });
  await expectHighlight(page, { ok: true, lang: 'python' }, '等待 python 高亮成功（p3 子包 wasm）');
  // python.wasm 取自 p3（未回落 p1/同源）
  expect(p3Hits.filter((u) => u.endsWith('/grammars/python.wasm')).length, 'p3 python.wasm 命中数').toBeGreaterThanOrEqual(1);
  expect(p1Hits.filter((u) => u.endsWith('/grammars/python.wasm')).length, 'p1 不得收到 python.wasm').toBe(0);
  expect(
    originWasmUrls.filter((u) => u.endsWith('/grammars/python.wasm')).length,
    '同源不得收到 python.wasm'
  ).toBe(0);
  // p2 层确实参与了拉取（manifest 被请求后才谈得上「跳层」——非「该层压根没进候选」）
  expect(p2Hits.filter((u) => u.endsWith('/grammars/manifest.json')).length, 'p2 manifest 请求数').toBeGreaterThanOrEqual(1);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(probe.pageErrors).toEqual([]);
});

test('GRF-11: 三基（| 分隔）合并：三语言各落 p1/p2/p3，wasm 分别取自各自子包 base（跨包不混流）', async ({
  page,
  request,
  baseURL
}) => {
  test.setTimeout(120_000);
  const previewOrigin = previewOriginOf(baseURL);
  await blockDefaultCdnLayer(page);
  // 同源 manifest 剥离三个语言（只能来自 custom 多基 CDN 层）
  await mockOriginManifest(page, request, previewOrigin, ['java', 'rust', 'python']);
  const originWasmUrls = await countOriginWasm(page, previewOrigin);
  const p1Hits = await mockSubPack(page, {
    host: 'cdn-p1.test',
    lang: 'java',
    wasm: await wasmBytes(request, 'java'),
    manifestStatus: 200
  });
  const p2Hits = await mockSubPack(page, {
    host: 'cdn-p2.test',
    lang: 'rust',
    wasm: await wasmBytes(request, 'rust'),
    manifestStatus: 200
  });
  const p3Hits = await mockSubPack(page, {
    host: 'cdn-p3.test',
    lang: 'python',
    wasm: await wasmBytes(request, 'python'),
    manifestStatus: 200
  });

  await page.goto('/');
  await setGrammarCdnCustom(
    page,
    'https://cdn-p1.test/grammars/|https://cdn-p2.test/grammars/|https://cdn-p3.test/grammars/'
  );
  // 三语言一次注入（目录源被替换，二次注入不落树）
  await openDir(page, [
    { name: 'Hello.java', type: 'text/x-java-source', content: JAVA_SRC },
    { name: 'greet.rs', type: 'text/rust', content: RUST_SRC },
    { name: 'greet.py', type: 'text/x-python', content: PYTHON_SRC }
  ]);

  // 逐语言绑定 base：java → p1
  await openFile(page, 'Hello.java');
  await expectHighlight(page, { ok: true, lang: 'java' }, '等待 java 高亮成功（p1 子包 wasm）');
  expect(p1Hits.filter((u) => u.endsWith('/grammars/java.wasm')).length, 'p1 java.wasm 命中数').toBeGreaterThanOrEqual(1);
  expect(p2Hits.filter((u) => u.endsWith('/grammars/java.wasm')).length, 'p2 不得收到 java.wasm').toBe(0);
  expect(p3Hits.filter((u) => u.endsWith('/grammars/java.wasm')).length, 'p3 不得收到 java.wasm').toBe(0);
  expect(originWasmUrls.filter((u) => u.endsWith('/grammars/java.wasm')).length, '同源不得收到 java.wasm').toBe(0);

  // rust → p2（非首子包语言）
  await openFile(page, 'greet.rs');
  await expectHighlight(page, { ok: true, lang: 'rust' }, '等待 rust 高亮成功（p2 子包 wasm）');
  expect(p2Hits.filter((u) => u.endsWith('/grammars/rust.wasm')).length, 'p2 rust.wasm 命中数').toBeGreaterThanOrEqual(1);
  expect(p1Hits.filter((u) => u.endsWith('/grammars/rust.wasm')).length, 'p1 不得收到 rust.wasm').toBe(0);
  expect(p3Hits.filter((u) => u.endsWith('/grammars/rust.wasm')).length, 'p3 不得收到 rust.wasm').toBe(0);
  expect(originWasmUrls.filter((u) => u.endsWith('/grammars/rust.wasm')).length, '同源不得收到 rust.wasm').toBe(0);

  // python → p3（末子包语言）
  await openFile(page, 'greet.py');
  await expectHighlight(page, { ok: true, lang: 'python' }, '等待 python 高亮成功（p3 子包 wasm）');
  expect(p3Hits.filter((u) => u.endsWith('/grammars/python.wasm')).length, 'p3 python.wasm 命中数').toBeGreaterThanOrEqual(1);
  expect(p1Hits.filter((u) => u.endsWith('/grammars/python.wasm')).length, 'p1 不得收到 python.wasm').toBe(0);
  expect(p2Hits.filter((u) => u.endsWith('/grammars/python.wasm')).length, 'p2 不得收到 python.wasm').toBe(0);
  expect(originWasmUrls.filter((u) => u.endsWith('/grammars/python.wasm')).length, '同源不得收到 python.wasm').toBe(0);

  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 30_000 });
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('GRF-12: 多基 CDN 层请求按 p1→pN 串行到达（到达序断言），不并发发起', async ({
  page,
  request,
  baseURL
}) => {
  test.setTimeout(90_000);
  const previewOrigin = previewOriginOf(baseURL);
  await blockDefaultCdnLayer(page);
  // 同源 manifest 剥离三个语言：CDN 各层是它们的唯一来源（否则 first-wins 会让
  // java 落同源层，p1 的 java.wasm 永不被请求——本域的 wasm 面断言即失效）
  await mockOriginManifest(page, request, previewOrigin, ['java', 'rust', 'python']);
  // 到达序记录（page.on('request')：manifest 由主线程 fetchGrammarManifest 发起）
  const manifestOrder: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (!url.pathname.endsWith('/grammars/manifest.json')) return;
    if ((PACK_HOSTS as readonly string[]).includes(url.host)) manifestOrder.push(url.host);
  });
  // 并发否证共享状态：p1 的 manifest 延迟应答撑开在途窗口，p2/p3 若在窗口内到达
  // → 实现改为并发发起（串行语义被打破）
  const concurrency: PackConcurrencyProbe = { pending: new Set<string>(), concurrentArrivals: [] };
  const p1Hits = await mockSubPack(
    page,
    {
      host: 'cdn-p1.test',
      lang: 'java',
      wasm: await wasmBytes(request, 'java'),
      manifestStatus: 200,
      manifestDelayMs: 500
    },
    concurrency
  );
  const p2Hits = await mockSubPack(
    page,
    {
      host: 'cdn-p2.test',
      lang: 'rust',
      wasm: await wasmBytes(request, 'rust'),
      manifestStatus: 200
    },
    concurrency
  );
  const p3Hits = await mockSubPack(
    page,
    {
      host: 'cdn-p3.test',
      lang: 'python',
      wasm: await wasmBytes(request, 'python'),
      manifestStatus: 200
    },
    concurrency
  );

  await page.goto('/');
  await setGrammarCdnCustom(
    page,
    'https://cdn-p1.test/grammars/|https://cdn-p2.test/grammars/|https://cdn-p3.test/grammars/'
  );
  await openDir(page, [{ name: 'Hello.java', type: 'text/x-java-source', content: JAVA_SRC }]);
  await openFile(page, 'Hello.java');
  await expectHighlight(page, { ok: true, lang: 'java' }, '等待 java 高亮成功（p1 子包 wasm）');

  // 三个 manifest 均被请求（层参与拉取）
  for (const host of PACK_HOSTS) {
    expect(manifestOrder.filter((h) => h === host).length, `${host} manifest 请求数`).toBeGreaterThanOrEqual(1);
  }
  // 到达序严格 p1 → p2 → p3（用到达序表达顺序，禁 Date.now 跨进程时序断言）
  expect(manifestOrder.slice(0, 3), '多基 manifest 请求到达序').toEqual([
    'cdn-p1.test',
    'cdn-p2.test',
    'cdn-p3.test'
  ]);
  // 串行而非并发：p2/p3 的请求不得在 p1 在途窗口内到达
  expect(concurrency.concurrentArrivals, '并发到达证据（应为空）').toEqual([]);
  // 三个子包的 wasm 各自只服务本语言（跨包不混流的请求面佐证）
  expect(p1Hits.filter((u) => u.endsWith('/grammars/java.wasm')).length, 'p1 java.wasm 命中数').toBeGreaterThanOrEqual(1);
  expect(p2Hits.filter((u) => u.endsWith('/grammars/java.wasm')).length, 'p2 不得收到 java.wasm').toBe(0);
  expect(p3Hits.filter((u) => u.endsWith('/grammars/java.wasm')).length, 'p3 不得收到 java.wasm').toBe(0);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});
