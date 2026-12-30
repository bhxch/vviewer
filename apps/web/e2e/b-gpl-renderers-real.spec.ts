import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { injectDir, openTreeFile, type TextFileSpec } from './b-markdown-html-docs-helpers';
import { waitAppMounted } from './helpers';
import { setGplRenderersBase } from './settings-center';
import { clearRealCache, fetchReal, type RealResponse } from './realResources';

/**
 * GPL 可选 CAD / 3D 渲染器真实渲染域 e2e（GPLR-20~24；spec 2026-12-30
 * gpl-renderers-test-completion-design §5.1）。
 *
 * 与夹具域 b-gpl-renderers.spec.ts（GPLR-01~12）分工：本 spec 加载**真实**可选包
 * （cad-viewer / dwf-viewer / libredwg wasm / three.js loaders / OCCT wasm），用
 * file-viewer demo 站真实样例把 CAD（DXF/DWG/DWF/DWFx）与 3D（GLB/glTF/STL/OBJ/PLY/
 * STEP）经真实产品管线渲染到内容级就绪态，并核对可选包请求证据与零外部 CDN 请求。
 *
 * 口径：
 * - 本地条件跑：包目录取 `VV_GPL_RENDERERS_DIR` 或 `<repo>/.temp/gpl-renderers-build`
 *   （构建产物不入库）；manifest 缺失 / coreVersion 不符 / 非 chromium project 时
 *   显式 skip（CI 形态全 skip，不进 CI 门禁）；
 * - 样例运行期从 `https://demo.file-viewer.app/example/` 经 Node 侧 `fetchReal`
 *   抓取（不提交任何二进制）后 b64 注入目录；离线 / 429 / 503 重试一次后 skip，
 *   其余非 200（含 404）判红；
 * - 可选包经 `page.context().route` 读盘伺服（context 级路由覆盖 worker 发起请求）：
 *   同源 `/gpl-renderers/`（主档：STEP 走 OCCT worker、DWG 走同源 worker）与跨源
 *   `https://gpl-renderers.test/`（CORS + foreignWorkerBridge 桥接路径）；
 * - chromium-only；`serviceWorkers: 'block'`；断言只取内容级就绪信号（状态属性 /
 *   解析计数 / 画布尺寸 / 原生面非空 / 请求证据 / 零错误卡与 pageerror），不钉上游
 *   i18n 文案（上游按浏览器 locale 解析），不做像素级读回。
 */
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PKG_DIR = process.env.VV_GPL_RENDERERS_DIR ?? join(REPO_ROOT, '.temp/gpl-renderers-build');
const WEB_PKG = JSON.parse(readFileSync(join(REPO_ROOT, 'apps/web/package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};
const CORE_VERSION = WEB_PKG.dependencies['@file-viewer/core'];
const DEMO_BASE = 'https://demo.file-viewer.app/example/';
const SAME_ORIGIN_BASE = '/gpl-renderers/';
const CROSS_ORIGIN_BASE = 'https://gpl-renderers.test/';
const APP_ORIGIN = 'http://127.0.0.1:4173';
const PKG_HOST = 'gpl-renderers.test';

/** 真实可选包可用性检查（manifest 存在 + coreVersion 与宿主 @file-viewer/core 精确一致） */
function pkgStatus(): { ok: boolean; reason?: string } {
  const manifestPath = join(PKG_DIR, 'manifest.json');
  if (!existsSync(manifestPath)) {
    return {
      ok: false,
      reason:
        '真实可选包缺失：先运行 node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build'
    };
  }
  let manifest: { coreVersion?: unknown };
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { coreVersion?: unknown };
  } catch (err) {
    return {
      ok: false,
      reason: `真实可选包 manifest.json 无法解析（${err instanceof Error ? err.message : String(err)}），请重建：node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build`
    };
  }
  if (manifest.coreVersion !== CORE_VERSION) {
    return {
      ok: false,
      reason: `真实可选包 coreVersion=${String(manifest.coreVersion)} 与宿主 ${CORE_VERSION} 不符，请重建：node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build`
    };
  }
  return { ok: true };
}

/** 收集未捕获 pageerror（须在 enableWithBase 前调用） */
function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

/** 真实二进制样例 → 目录注入规格（b64 直通，不落盘） */
function b64Spec(name: string, body: Buffer | Uint8Array, type: string): TextFileSpec {
  return { name, content: '', type, b64: Buffer.from(body).toString('base64') };
}

/**
 * 抓取 demo 站样例：网络异常或 429/503 时清缓存等 1.5s 重试一次；仍网络异常 / 限流
 * → skip；其余非 200（含 404）与空响应体判红。
 */
async function fetchDemoFile(path: string, what: string): Promise<RealResponse> {
  const url = DEMO_BASE + path;
  let res: RealResponse | undefined;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      res = await fetchReal(url, { timeoutMs: 30_000 });
      lastErr = undefined;
      if (res.status !== 429 && res.status !== 503) break;
    } catch (err) {
      lastErr = err;
      res = undefined;
    }
    if (attempt === 1) {
      clearRealCache(url);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 1_500));
    }
  }
  if (res === undefined) {
    const reason = `离线：样例 ${what} 抓取失败（${url}）：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`;
    test.skip(true, reason);
    throw lastErr instanceof Error ? lastErr : new Error(reason);
  }
  if (res.status === 429 || res.status === 503) {
    const reason = `限流：样例 ${what} 上游暂不可用（HTTP ${res.status}）：${url}`;
    test.skip(true, reason);
    throw new Error(reason);
  }
  expect(res.status, `样例 ${what} 应返回 HTTP 200（${url}）`).toBe(200);
  expect(res.body.length, `样例 ${what} 响应体不得为空（${url}）`).toBeGreaterThan(0);
  return res;
}

/** 可选包读盘伺服 MIME 表 */
function contentTypeFor(rel: string): string {
  const lower = rel.toLowerCase();
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

/**
 * 请求证据按相对路径判定命中：hits 记录「相对路径 + search」，上游对部分资产追加
 * `?file-viewer-cad=<version>` 缓存参数（@file-viewer/core assets 解析器行为），故按
 * 路径（忽略 search）比对。
 */
function hasPackageHit(hits: string[], rel: string): boolean {
  return hits.some((hit) => hit === rel || hit.startsWith(`${rel}?`));
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'cache-control': 'no-store'
};

/**
 * build:e2e 构建期注入 `VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/`
 * （apps/web/package.json），应用装配期 highlightClient 三层语法装配固定预拉该域
 * manifest——属门禁构建噪音而非 GPL 可选渲染器资产（既有 e2e 去噪口径：
 * b-grammar-multi-base / b-corpus-code-text 均 mock 该域）。仅豁免这一个已知
 * manifest 请求（并 mock 空清单避免真出网）；其它任何外域请求仍进 external。
 */
const BUILD_GRAMMAR_MANIFEST_URL = 'https://cdn.grammars.test/grammars/manifest.json';

/**
 * 注册可选包读盘路由（context 级，覆盖 worker 发起的 chunk/wasm 请求）：
 * - same 档匹配 `**\/gpl-renderers/**`（前缀 `/gpl-renderers/`）；
 * - cross 档匹配 `https://gpl-renderers.test/**`（前缀 `/`）；
 * hits 记录命中请求的相对路径 + search；external 收集应用 origin 与包 host 之外的
 * http(s) 请求 origin（same 档只允许 APP_ORIGIN，cross 档另允许 https://gpl-renderers.test）。
 */
async function installPackageRoute(
  page: Page,
  kind: 'same' | 'cross'
): Promise<{ hits: string[]; external: string[] }> {
  const hits: string[] = [];
  const external: string[] = [];
  const basePrefix = kind === 'same' ? '/gpl-renderers/' : '/';
  const pattern = kind === 'same' ? '**/gpl-renderers/**' : `https://${PKG_HOST}/**`;
  const allowedOrigins =
    kind === 'same' ? new Set([APP_ORIGIN]) : new Set([APP_ORIGIN, `https://${PKG_HOST}`]);
  const pkgRoot = resolve(PKG_DIR);
  await page.route(BUILD_GRAMMAR_MANIFEST_URL, (route) =>
    route.fulfill({
      status: 200,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' },
      body: '{"grammars":{}}'
    })
  );
  page.context().on('request', (request) => {
    const url = request.url();
    if (!/^https?:\/\//i.test(url)) return;
    if (url === BUILD_GRAMMAR_MANIFEST_URL) return;
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      return;
    }
    if (!allowedOrigins.has(origin) && !external.includes(origin)) external.push(origin);
  });
  await page.context().route(pattern, async (route) => {
    const url = new URL(route.request().url());
    let rel: string;
    try {
      rel = decodeURIComponent(url.pathname).slice(basePrefix.length);
    } catch {
      await route.fulfill({
        status: 400,
        headers: { ...CORS_HEADERS, 'content-type': 'text/plain; charset=utf-8' },
        body: 'bad request'
      });
      return;
    }
    hits.push(`${rel}${url.search}`);
    const abs = resolve(pkgRoot, rel);
    if (abs !== pkgRoot && !abs.startsWith(pkgRoot + sep)) {
      await route.fulfill({
        status: 403,
        headers: { ...CORS_HEADERS, 'content-type': 'text/plain; charset=utf-8' },
        body: 'forbidden'
      });
      return;
    }
    const isFile = (() => {
      try {
        return statSync(abs).isFile();
      } catch {
        return false; // 不存在/不可读 → 404
      }
    })();
    if (!isFile) {
      await route.fulfill({
        status: 404,
        headers: { ...CORS_HEADERS, 'content-type': 'text/plain; charset=utf-8' },
        body: ''
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS_HEADERS, 'content-type': contentTypeFor(rel) },
      body: readFileSync(abs)
    });
  });
  return { hits, external };
}

/** 装配中心写 GPL base → injectDir 内 page.goto('/') 刷新重载（设置已持久化） */
async function enableWithBase(page: Page, base: string, files: TextFileSpec[]): Promise<void> {
  await waitAppMounted(page);
  await setGplRenderersBase(page, base);
  await injectDir(page, files);
}

/** 画布可见且渲染尺寸（CSS rect + canvas 属性）均 > 0 */
async function expectCanvasSized(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(
      () =>
        locator.evaluate((el) => {
          const c = el as HTMLCanvasElement;
          const rect = c.getBoundingClientRect();
          return (
            rect.width > 0 && rect.height > 0 && c.width > 0 && c.height > 0
          );
        }),
      { timeout: 60_000 }
    )
    .toBe(true);
}

/** CAD 视图就绪：shell 可见 → state 隐藏 → 零错误卡 → 状态栏 CAD 图纸 → 内容级证据 */
async function expectCadReady(page: Page, opts: { native?: boolean } = {}): Promise<void> {
  const host = page.locator('.vv-viewer-host');
  await expect(host.locator('.cad-shell')).toBeVisible({ timeout: 60_000 });
  await expect(host.locator('.cad-state')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  await expect(page.locator('.vv-status-openwith')).toContainText('CAD 图纸', {
    timeout: 60_000
  });
  if (opts.native) {
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const stage = document.querySelector('.vv-viewer-host .cad-native-stage');
            return stage ? stage.childElementCount : 0;
          }),
        { timeout: 60_000 }
      )
      .toBeGreaterThan(0);
    // 原生面内容级证据（实测上游 dwf-viewer 3.4.2）：.dwfv-root 挂载 + WebGL 主画布
    // 可见且尺寸 >0 + .dwfv-status 报出正数绘制命令数（"<KIND> · <kind> · <backend> ·
    // <N> ops"）。dwfv-render.wasm 是 WebGL 不可用时的 WASM 光栅回落资产，WebGL 正常
    // 路径不加载它（原计划「hits 含 dwfv-render.wasm」的假设与真实上游行为不符）。
    const stage = host.locator('.cad-native-stage');
    await expect(stage.locator('.dwfv-root')).toBeVisible({ timeout: 60_000 });
    await expectCanvasSized(stage.locator('canvas.dwfv-webgl-canvas').first());
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const status = document.querySelector('.vv-viewer-host .cad-native-stage .dwfv-status');
            const match = /(\d+)\s*ops\b/.exec(status?.textContent ?? '');
            return match ? Number(match[1]) : 0;
          }),
        { timeout: 60_000 }
      )
      .toBeGreaterThan(0);
    return;
  }
  // 上游 CAD 舞台有主 WebGL canvas + aria-hidden 文本叠加 canvas 两层；取首个主画布
  await expectCanvasSized(host.locator('.cad-stage canvas').first());
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const values = Array.from(
            document.querySelectorAll('.vv-viewer-host .cad-inspector dd')
          ).map((dd) => Number((dd.textContent ?? '').replace(/[^0-9]/g, '')));
          return Math.max(0, ...values.filter((n) => Number.isFinite(n)));
        }),
      { timeout: 60_000 }
    )
    .toBeGreaterThan(0);
}

/** 3D 模型视图就绪：viewer 可见 → 类型身份门控 → ready → mesh 计数 >0 → state 隐藏 → 导入方式/画布 */
async function expectModelReady(
  page: Page,
  opts: { typeLabel: string; importMode?: string }
): Promise<void> {
  const host = page.locator('.vv-viewer-host');
  const viewer = host.locator('.model-viewer');
  await expect(viewer).toBeVisible({ timeout: 60_000 });
  // 身份门控先行：切换文件时上一文件 DOM 的 ready/mesh-count 可能瞬时仍成立，
  // 先等 .model-meta strong 切到目标类型（GPLR-22 序列各格式类型互异），再断就绪属性。
  await expect(viewer.locator('.model-meta strong')).toHaveText(opts.typeLabel, {
    timeout: 60_000
  });
  await expect(viewer).toHaveAttribute('data-model-status', 'ready', { timeout: 60_000 });
  await expect
    .poll(async () => Number(await viewer.getAttribute('data-model-mesh-count')), {
      timeout: 60_000
    })
    .toBeGreaterThan(0);
  await expect(host.locator('.model-state')).toBeHidden({ timeout: 60_000 });
  if (opts.importMode !== undefined) {
    await expect(viewer).toHaveAttribute('data-model-import', opts.importMode, {
      timeout: 60_000
    });
  }
  await expectCanvasSized(viewer.locator('.model-stage canvas').first());
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  await expect(page.locator('.vv-status-openwith')).toContainText('3D 模型', {
    timeout: 60_000
  });
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(({}, testInfo) => {
  testInfo.skip(testInfo.project.name !== 'chromium', '真实资源用例仅 chromium project');
  const st = pkgStatus();
  test.skip(!st.ok, st.reason);
});

test.describe('GPL 可选 CAD / 3D 渲染器真实渲染（GPLR-20~24）', () => {
  test('GPLR-20 真实 CAD DXF + DWG（同源）：渲染就绪且 LibreDWG worker/wasm 走自托管包', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const pageErrors = collectPageErrors(page);
    const { hits, external } = await installPackageRoute(page, 'same');
    const dxf = await fetchDemoFile('drawing.dxf', 'drawing.dxf');
    const dwg = await fetchDemoFile('sample.dwg', 'sample.dwg');
    await enableWithBase(page, SAME_ORIGIN_BASE, [
      b64Spec('drawing.dxf', dxf.body, 'image/vnd.dxf'),
      b64Spec('sample.dwg', dwg.body, 'image/vnd.dwg')
    ]);

    await openTreeFile(page, 'drawing.dxf');
    await expectCadReady(page);
    await openTreeFile(page, 'sample.dwg');
    await expectCadReady(page);

    await expect
      .poll(() => hasPackageHit(hits, 'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm'), {
        timeout: 60_000
      })
      .toBe(true);
    for (const expected of [
      'manifest.json',
      'dist/cad/index.js',
      'assets/viewer/wasm/cad/0.8.5/dwg-worker.js',
      'assets/viewer/wasm/cad/0.8.5/libredwg-web.js',
      'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm'
    ]) {
      expect(hasPackageHit(hits, expected), `可选包请求证据应包含 ${expected}`).toBe(true);
    }
    expect(external, '不应出现应用 origin 之外的 HTTP 请求').toEqual([]);
    expect(pageErrors, '页面不得抛出未捕获异常').toEqual([]);
  });

  test('GPLR-21 真实 CAD DWF/DWFx（同源，原生面）：dwfv 原生渲染器挂载且 WebGL 出图', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const pageErrors = collectPageErrors(page);
    const { hits, external } = await installPackageRoute(page, 'same');
    const dwf = await fetchDemoFile('samples/apache/blocks_and_tables.dwf', 'blocks_and_tables.dwf');
    const dwfx = await fetchDemoFile('samples/autodesk/robot-arm.dwfx', 'robot-arm.dwfx');
    await enableWithBase(page, SAME_ORIGIN_BASE, [
      b64Spec('blocks_and_tables.dwf', dwf.body, 'model/vnd.dwf'),
      b64Spec('robot-arm.dwfx', dwfx.body, 'application/octet-stream')
    ]);

    const nativeStatus = page.locator('.vv-viewer-host .cad-native-stage .dwfv-status');
    await openTreeFile(page, 'blocks_and_tables.dwf');
    await expectCadReady(page, { native: true });
    // 逐文件区分：status 文本带文档 kind（DWF · w2d-text / DWFX · w3d-model），防上一文件 DOM 残留假绿
    await expect(nativeStatus).toContainText('DWF · w2d-text', { timeout: 60_000 });
    await openTreeFile(page, 'robot-arm.dwfx');
    await expectCadReady(page, { native: true });
    await expect(nativeStatus).toContainText('DWFX · w3d-model', { timeout: 60_000 });
    await expect(
      page.locator('.vv-viewer-host .cad-native-stage .dwfv-tree-stats')
    ).toContainText(/\d+/, { timeout: 60_000 });
    for (const expected of ['manifest.json', 'dist/cad/index.js']) {
      expect(hasPackageHit(hits, expected), `可选包请求证据应包含 ${expected}`).toBe(true);
    }
    expect(
      hits.some((hit) => hit.startsWith('dist/chunks/cad-')),
      '可选包请求应命中 cad 渲染器 chunk（dist/chunks/cad-）'
    ).toBe(true);
    expect(external, '不应出现应用 origin 之外的 HTTP 请求').toEqual([]);
    expect(pageErrors, '页面不得抛出未捕获异常').toEqual([]);
  });

  test('GPLR-22 真实 3D GLB/glTF/STL/OBJ/PLY（同源）：逐格式就绪且 loader chunk 全命中', async ({
    page
  }) => {
    test.setTimeout(240_000);
    const pageErrors = collectPageErrors(page);
    const { hits, external } = await installPackageRoute(page, 'same');
    const samples = [
      { path: 'fox.glb', type: 'model/gltf-binary', typeLabel: 'GLB' },
      { path: 'model.gltf', type: 'model/gltf+json', typeLabel: 'GLTF' },
      { path: 'model.stl', type: 'model/stl', typeLabel: 'STL' },
      { path: 'model.obj', type: 'model/obj', typeLabel: 'OBJ' },
      { path: 'model.ply', type: 'model/ply', typeLabel: 'PLY' }
    ] as const;
    const files: TextFileSpec[] = [];
    for (const sample of samples) {
      const res = await fetchDemoFile(sample.path, sample.path);
      files.push(b64Spec(sample.path, res.body, sample.type));
    }
    await enableWithBase(page, SAME_ORIGIN_BASE, files);

    for (const sample of samples) {
      await openTreeFile(page, sample.path);
      await expectModelReady(page, { typeLabel: sample.typeLabel });
    }

    await expect.poll(() => hasPackageHit(hits, 'dist/model/index.js'), { timeout: 60_000 }).toBe(true);
    expect(hasPackageHit(hits, 'manifest.json'), '可选包请求证据应包含 manifest.json').toBe(true);
    for (const prefix of [
      'dist/chunks/GLTFLoader-',
      'dist/chunks/STLLoader-',
      'dist/chunks/OBJLoader-',
      'dist/chunks/PLYLoader-'
    ]) {
      expect(
        hits.some((hit) => hit.startsWith(prefix)),
        `可选包请求应命中 loader chunk 前缀 ${prefix}`
      ).toBe(true);
    }
    expect(external, '不应出现应用 origin 之外的 HTTP 请求').toEqual([]);
    expect(pageErrors, '页面不得抛出未捕获异常').toEqual([]);
  });

  test('GPLR-23 真实 3D STEP（同源）：OCCT wasm 经 worker 导入就绪', async ({ page }) => {
    test.setTimeout(180_000);
    const pageErrors = collectPageErrors(page);
    const { hits, external } = await installPackageRoute(page, 'same');
    const step = await fetchDemoFile('model.step', 'model.step');
    await enableWithBase(page, SAME_ORIGIN_BASE, [
      b64Spec('model.step', step.body, 'application/octet-stream')
    ]);

    await openTreeFile(page, 'model.step');
    await expectModelReady(page, { typeLabel: 'STEP', importMode: 'worker' });

    await expect
      .poll(() => hasPackageHit(hits, 'assets/viewer/wasm/model/occt-import-js.wasm'), {
        timeout: 60_000
      })
      .toBe(true);
    for (const expected of [
      'manifest.json',
      'dist/model/index.js',
      'assets/viewer/wasm/model/occt-worker.js',
      'assets/viewer/wasm/model/occt-import-js.js',
      'assets/viewer/wasm/model/occt-import-js.wasm'
    ]) {
      expect(hasPackageHit(hits, expected), `可选包请求证据应包含 ${expected}`).toBe(true);
    }
    expect(external, '不应出现应用 origin 之外的 HTTP 请求').toEqual([]);
    expect(pageErrors, '页面不得抛出未捕获异常').toEqual([]);
  });

  test('GPLR-24 跨源自托管（https://gpl-renderers.test/，CORS）：DXF/GLB/DWG 同款就绪', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const pageErrors = collectPageErrors(page);
    const { hits, external } = await installPackageRoute(page, 'cross');
    const dxf = await fetchDemoFile('drawing.dxf', 'drawing.dxf');
    const glb = await fetchDemoFile('fox.glb', 'fox.glb');
    const dwg = await fetchDemoFile('sample.dwg', 'sample.dwg');
    await enableWithBase(page, CROSS_ORIGIN_BASE, [
      b64Spec('drawing.dxf', dxf.body, 'image/vnd.dxf'),
      b64Spec('fox.glb', glb.body, 'model/gltf-binary'),
      b64Spec('sample.dwg', dwg.body, 'image/vnd.dwg')
    ]);

    await openTreeFile(page, 'drawing.dxf');
    await expectCadReady(page);
    await openTreeFile(page, 'fox.glb');
    await expectModelReady(page, { typeLabel: 'GLB' });
    await openTreeFile(page, 'sample.dwg');
    await expectCadReady(page);

    // 跨源 DWG worker 经 foreignWorkerBridge（同源 blob 引导体动态 import 跨源脚本）：
    // 请求证据直接命中 dwg-worker.js 与 libredwg-web.js / .wasm，而非仅由渲染成功推断。
    await expect
      .poll(() => hasPackageHit(hits, 'assets/viewer/wasm/cad/0.8.5/dwg-worker.js'), {
        timeout: 60_000
      })
      .toBe(true);
    await expect
      .poll(() => hasPackageHit(hits, 'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm'), {
        timeout: 60_000
      })
      .toBe(true);
    for (const expected of [
      'manifest.json',
      'dist/cad/index.js',
      'dist/model/index.js',
      'assets/viewer/wasm/cad/0.8.5/dwg-worker.js',
      'assets/viewer/wasm/cad/0.8.5/libredwg-web.js',
      'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm'
    ]) {
      expect(hasPackageHit(hits, expected), `可选包请求证据应包含 ${expected}`).toBe(true);
    }
    expect(external, '不应出现应用 origin 与包 host 之外的 HTTP 请求').toEqual([]);
    expect(pageErrors, '页面不得抛出未捕获异常').toEqual([]);
  });
});
