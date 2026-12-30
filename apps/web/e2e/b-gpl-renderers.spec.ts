import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page, type Route } from '@playwright/test';
import { injectDir, openTreeFile, type TextFileSpec } from './b-markdown-html-docs-helpers';
import { tabNamed, waitAppMounted } from './helpers';
import { applySettings, closeSettings, openCdnGroup, setGplRenderersBase } from './settings-center';

/**
 * GPL 可选 CAD / 3D 渲染器域 e2e（GPLR 域，spec 2026-12-29 §5.6）：
 * 夹具可选包经 serviceWorkers:'block' + page.route('https://gpl-fixture.test/**') 伺服
 * ——成对 manifest（cad/model 恰两键，coreVersion 取 apps/web/package.json 的
 * @file-viewer/core，extensions 取 gplRenderersSpecs.json 单源）与两个入口 ESM
 * （导出 schemaVersion/rendererId/插件；handler 在 target 写入 data-gpl-fixture 标记）。
 *
 * 场景：
 * - GPLR-01 设置中心非法 base inline 错误；合法保存刷新后 .dxf/.glb 走夹具并显示标签；
 * - GPLR-02 启用后 .gltf 归 foreign-model，状态栏 open-as 候选含 code 并可切回 code；
 * - GPLR-03 清空设置刷新后回退现状：.gltf→code 兜底、.dxf 不命中 GPL 且零可选包请求；
 * - GPLR-04 manifest 404 → 错误卡（GPL 可选渲染器文案）不拖垮其它文件，重试再次请求
 *   manifest 并恢复渲染；
 * - GPLR-05 manifest 缺 model 键 → 整包拒绝错误卡（清单不合法），任一 entry 均不加载
 *   （无部分启用）；
 * - GPLR-06 未配置时页面与文件打开零 gpl-fixture.test 请求。
 * - GPLR-07 manifest coreVersion 不匹配 → 错误卡（与当前版本不兼容）且零 entry 请求，
 *   其它文件不受影响，恢复合法 manifest 后重试渲染；
 * - GPLR-08 manifest 非 JSON 响应（html / bad-json）→ 错误卡（无法加载清单）且零 entry
 *   请求，坏响应重试仍失败、恢复合法后重试成功；
 * - GPLR-09 manifest 校验失败矩阵（bad-schema / ext-drift / entry-escape）→ 逐轮重试
 *   均报「清单不合法」且零 entry 请求，恢复合法后重试成功；
 * - GPLR-10 entry 加载失败（500）→ 错误卡后逐次手动重试追加 `?retry=n`（cad 两次失败后
 *   第 3 次成功、model 一次失败后重试成功），manifest 恒 1 次；
 * - GPLR-11 懒加载门控与成功缓存 → 普通文件零可选包请求，首开按 kind 拉 manifest 一次
 *   与 entry 一次，同 kind 后续文件零新增请求；
 * - GPLR-12 eml 嵌套附件走 GPL → 合成邮件附件 drawing.dxf 点击后由 GPL cad 渲染器出图。
 *
 * 构建期前提：build:e2e 产物（VV_FILE_VIEWER_CORE_VERSION 取自 apps/web/package.json）。
 */

const FIXTURE_BASE = 'https://gpl-fixture.test/';
const FIXTURE_HOST = 'gpl-fixture.test';

interface RendererSpec {
  id: string;
  entry: string;
  export: string;
  extensions: string[];
}

const SPECS = JSON.parse(
  readFileSync(fileURLToPath(new URL('../src/lib/gplRenderersSpecs.json', import.meta.url)), 'utf8')
) as Record<'cad' | 'model', RendererSpec>;

const WEB_PKG = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')
) as { dependencies: Record<string, string> };

const CORE_VERSION = WEB_PKG.dependencies['@file-viewer/core'];

const DXF_TEXT = ['0', 'SECTION', '2', 'HEADER', '0', 'ENDSEC', '0', 'EOF', ''].join('\n');
/** GPLR-11 第二个 DXF：区分内容且字节长不同（36B ≠ DXF_TEXT 34B），证切换后确为新渲染 */
const SAMPLE2_DXF_TEXT = ['0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF', ''].join('\n');
const GLTF_TEXT = JSON.stringify({
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [] }],
  nodes: []
});
const TS_TEXT = 'export const answer: number = 42;\n';
/** 最小 GLB 头（glTF magic + version 2 + 长度 12）：二进制载荷，禁用时落 hex 路径 */
const GLB_B64 = Buffer.from([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00, 0x0c, 0x00, 0x00, 0x00]).toString(
  'base64'
);

const FIXTURE_FILES: TextFileSpec[] = [
  { name: 'sample.dxf', content: DXF_TEXT, type: 'text/plain' },
  { name: 'sample2.dxf', content: SAMPLE2_DXF_TEXT, type: 'text/plain' },
  { name: 'sample.glb', content: '', type: 'model/gltf-binary', b64: GLB_B64 },
  { name: 'sample.gltf', content: GLTF_TEXT, type: 'model/gltf+json' },
  { name: 'sample.ts', content: TS_TEXT, type: 'text/plain' }
];

const CRLF = '\r\n';
/** 最小 RFC822 合成器（单附件 eml；GPLR-12 嵌套附件走 GPL 渲染器用） */
function buildEml(subject: string, filename: string, bytes: Buffer): Buffer {
  const boundary = 'GPLBOUND01';
  const folded = bytes.toString('base64').replace(/(.{76})/g, `$1${CRLF}`);
  return Buffer.from(
    [
      'From: GPL Probe <probe@example.invalid>',
      'To: GPL Receiver <receiver@example.invalid>',
      `Subject: ${subject}`,
      'Date: Mon, 02 Jan 2006 15:04:05 -0700',
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      'GPL nested probe body.',
      '',
      `--${boundary}`,
      'Content-Type: image/vnd.dxf',
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${filename}"`,
      '',
      folded,
      '',
      `--${boundary}--`,
      ''
    ].join(CRLF),
    'utf8'
  );
}

type ManifestMode =
  | 'ok'
  | '404'
  | 'missing-model'
  | 'core-mismatch'
  | 'html'
  | 'bad-json'
  | 'bad-schema'
  | 'ext-drift'
  | 'entry-escape';

interface FixtureState {
  mode: ManifestMode;
  requests: string[];
  /** entry 故障注入：剩余 500 次数（命中即递减，0 后正常 200） */
  entryFailures?: { cad?: number; model?: number };
}

function manifestRequests(state: FixtureState): string[] {
  return state.requests.filter((url) => url === '/manifest.json');
}

function entryRequests(state: FixtureState): string[] {
  return state.requests.filter((url) => url.startsWith('/dist/'));
}

/** 合法成对 manifest；各失败 mode 依序注入单点偏差（缺失 model / coreVersion 不符 / schema 非 1 / 扩展名漂移 / entry 路径越界） */
function buildManifest(mode: ManifestMode): Record<string, unknown> {
  const renderers: Record<string, unknown> = {
    cad: {
      id: SPECS.cad.id,
      entry: 'dist/cad/index.js',
      export: 'cadRenderer',
      extensions: SPECS.cad.extensions
    },
    model: {
      id: SPECS.model.id,
      entry: 'dist/model/index.js',
      export: 'modelRenderer',
      extensions: SPECS.model.extensions
    }
  };
  if (mode === 'missing-model') delete renderers.model;
  const manifest: Record<string, unknown> = {
    schemaVersion: 1,
    coreVersion: CORE_VERSION,
    assetsBase: 'assets/viewer/',
    renderers
  };
  if (mode === 'core-mismatch') manifest.coreVersion = '9.9.9';
  if (mode === 'bad-schema') manifest.schemaVersion = 2;
  if (mode === 'ext-drift') {
    const model = renderers.model as { extensions: string[] };
    model.extensions = model.extensions.slice(0, -1);
  }
  if (mode === 'entry-escape') {
    (renderers.cad as { entry: string }).entry = '../evil.js';
  }
  return manifest;
}

/** 夹具入口 ESM：导出 schemaVersion=1 / rendererId / 插件（definitions+handlers 最小契约） */
function fixtureEntry(kind: 'cad' | 'model'): string {
  const spec = SPECS[kind];
  const category = kind === 'cad' ? 'cad' : 'model';
  const label = kind === 'cad' ? 'CAD 图纸' : '3D 模型';
  return [
    'export const schemaVersion = 1;',
    `export const rendererId = ${JSON.stringify(spec.id)};`,
    'const handler = async (buffer, target, type) => {',
    '  const marker = document.createElement("div");',
    `  marker.dataset.gplFixture = ${JSON.stringify(kind)};`,
    `  marker.textContent = "GPL fixture " + ${JSON.stringify(kind)} + " / " + type + " / " + buffer.byteLength + "B";`,
    '  target.replaceChildren(marker);',
    '  return { unmount() { marker.remove(); } };',
    '};',
    `export const ${spec.export} = {`,
    `  id: ${JSON.stringify(spec.id)},`,
    `  label: ${JSON.stringify(label)},`,
    `  definitions: [{ id: ${JSON.stringify(spec.id)}, label: ${JSON.stringify(label)}, category: ${JSON.stringify(category)}, extensions: ${JSON.stringify(spec.extensions)} }],`,
    `  handlers: [{ rendererId: ${JSON.stringify(spec.id)}, handler }]`,
    '};',
    ''
  ].join('\n');
}

/** 安装 gpl-fixture.test 全域路由（manifest + 两个 entry；其余 404；全响应 ACAO:*） */
async function installGplFixture(page: Page, state: FixtureState): Promise<void> {
  const cors = { 'access-control-allow-origin': '*' };
  /** 单个 entry 响应：按 entryFailures 剩余次数注入 500，用尽后 200 夹具 ESM */
  const respondEntry = (kind: 'cad' | 'model', route: Route) => {
    const remaining = state.entryFailures?.[kind] ?? 0;
    if (remaining > 0) {
      if (state.entryFailures) state.entryFailures[kind] = remaining - 1;
      return route.fulfill({
        status: 500,
        headers: { ...cors, 'content-type': 'text/plain' },
        body: 'entry failed'
      });
    }
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'text/javascript' },
      body: fixtureEntry(kind)
    });
  };
  await page.route(`https://${FIXTURE_HOST}/**`, (route) => {
    const url = new URL(route.request().url());
    state.requests.push(`${url.pathname}${url.search}`);
    if (url.pathname === '/manifest.json') {
      if (state.mode === '404') {
        return route.fulfill({
          status: 404,
          headers: { ...cors, 'content-type': 'application/json' },
          body: '{}'
        });
      }
      if (state.mode === 'html') {
        return route.fulfill({
          status: 200,
          headers: { ...cors, 'content-type': 'text/html; charset=utf-8' },
          body: '<!doctype html><html><body>spa fallback</body></html>'
        });
      }
      if (state.mode === 'bad-json') {
        return route.fulfill({
          status: 200,
          headers: { ...cors, 'content-type': 'application/json' },
          body: '{not-json'
        });
      }
      return route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify(buildManifest(state.mode))
      });
    }
    if (url.pathname === '/dist/cad/index.js') return respondEntry('cad', route);
    if (url.pathname === '/dist/model/index.js') return respondEntry('model', route);
    return route.fulfill({ status: 404, headers: cors, body: '' });
  });
}

/** 设置中心启用 GPL base → injectDir 内 page.goto('/') 即刷新重载（设置已持久化） */
async function enableWithUi(page: Page): Promise<void> {
  await waitAppMounted(page);
  await setGplRenderersBase(page, FIXTURE_BASE);
  await injectDir(page, FIXTURE_FILES);
}

/** 断言当前 tab 渲染为夹具标记 + 状态栏显示预期渲染器 label */
async function expectFixture(page: Page, kind: 'cad' | 'model', label: string): Promise<void> {
  await expect(page.locator(`.vv-viewer-host [data-gpl-fixture="${kind}"]`)).toBeVisible({
    timeout: 20_000
  });
  await expect(page.locator('.vv-status-openwith')).toContainText(label);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
}

function retryButton(page: Page) {
  return page.locator('.vv-viewer-host .vv-error-card .vv-error-action', { hasText: '重试' });
}

/**
 * 错误卡内「重试」成功断言（GPLR-04 同口径）：dispatcher 重跑 render 直接接管 host，
 * 不经 ViewerPane dispatch 成功分支，故状态栏指示器不刷新；断言夹具标记可见 + 错误卡退场。
 */
async function expectRetryFixture(page: Page, kind: 'cad' | 'model', text: string): Promise<void> {
  const marker = page.locator(`.vv-viewer-host [data-gpl-fixture="${kind}"]`);
  await expect(marker).toBeVisible({ timeout: 20_000 });
  await expect(marker).toContainText(text);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
}

test.use({ serviceWorkers: 'block' });

test.describe('GPL 可选 CAD / 3D 渲染器（GPLR 域）', () => {
  test('GPLR-01 设置校验与启用：非法地址 inline 错误，合法保存刷新后 .dxf/.glb 走夹具并显示标签', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const state: FixtureState = { mode: 'ok', requests: [] };
    await installGplFixture(page, state);
    await waitAppMounted(page);
    await openCdnGroup(page);
    const input = page.getByLabel('GPL 可选渲染器包地址');
    await input.fill('http://x/');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(
      page.locator('.vv-settings-note[role="status"]', { hasText: '地址不合法' })
    ).toBeVisible();
    // 合法地址即时消错
    await input.fill(FIXTURE_BASE);
    await expect(page.locator('.vv-settings-note[role="status"]', { hasText: '地址不合法' })).toHaveCount(0);
    await applySettings(page);
    await closeSettings(page);

    // 刷新重载（injectDir 内 page.goto('/')）：装配期读取 gplRenderers.base 快照生效
    await injectDir(page, FIXTURE_FILES);
    await openTreeFile(page, 'sample.dxf');
    await expectFixture(page, 'cad', 'CAD 图纸');
    await expect(page.locator('.vv-viewer-host [data-gpl-fixture="cad"]')).toContainText('dxf');

    await openTreeFile(page, 'sample.glb');
    await expectFixture(page, 'model', '3D 模型');
    await expect(page.locator('.vv-viewer-host [data-gpl-fixture="model"]')).toContainText('glb');

    // manifest 按 base 成功缓存：cad/model 两 kind 共用一次 manifest 拉取，entry 各一次
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state).sort()).toEqual(['/dist/cad/index.js', '/dist/model/index.js']);
  });

  test('GPLR-02 启用后 .gltf 归 foreign-model，状态栏 open-as 候选含 code 并可切回 code 视图', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const state: FixtureState = { mode: 'ok', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    await openTreeFile(page, 'sample.gltf');
    await expectFixture(page, 'model', '3D 模型');

    // 状态栏打开方式浮层受限候选含「代码/文本」（withGltfCodeCandidate 追加的 altExtensions 候选）
    const btn = page.locator('.vv-status-openwith');
    await btn.click();
    const picker = page.locator('.vv-status-picker');
    await expect(picker).toBeVisible();
    const codeItem = picker.getByRole('menuitem', { name: '代码/文本' });
    await expect(codeItem).toBeVisible();
    await codeItem.click();

    // 切回 code 文本视图：code 渲染面出现、夹具标记退场、状态栏标签跟随
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('"version"', {
      timeout: 20_000
    });
    await expect(page.locator('[data-gpl-fixture]')).toHaveCount(0);
    await expect(page.locator('.vv-status-openwith')).toContainText('代码/文本');
  });

  test('GPLR-03 清空设置刷新后回退现状：.gltf→code 兜底、.dxf 不命中 GPL 且零可选包请求', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const state: FixtureState = { mode: 'ok', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    // 启用态基线：.gltf 归 foreign-model 夹具
    await openTreeFile(page, 'sample.gltf');
    await expectFixture(page, 'model', '3D 模型');

    // 设置中心清空 base 并应用，再刷新（injectDir 内 page.goto('/')）
    await setGplRenderersBase(page, '');
    const clearedAt = state.requests.length;
    await injectDir(page, FIXTURE_FILES);

    // .gltf 回 code 文本兜底（无夹具标记）
    await openTreeFile(page, 'sample.gltf');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('"asset"', {
      timeout: 20_000
    });
    await expect(page.locator('[data-gpl-fixture]')).toHaveCount(0);
    await expect(page.locator('.vv-status-openwith')).toContainText('代码/文本');

    // .dxf 无 GPL 渲染器认领 → 既有文本探测路径（code）承接，无 cad 夹具
    await openTreeFile(page, 'sample.dxf');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('SECTION', {
      timeout: 20_000
    });
    await expect(page.locator('.vv-viewer-host [data-gpl-fixture="cad"]')).toHaveCount(0);
    expect(state.requests.length).toBe(clearedAt);
  });

  test('GPLR-04 manifest 404：错误卡不拖垮其它文件，重试再次请求 manifest 并恢复渲染', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const state: FixtureState = { mode: '404', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    await openTreeFile(page, 'sample.dxf');
    const card = page.locator('.vv-viewer-host .vv-error-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('.vv-error-detail')).toContainText('GPL 可选渲染器');
    await expect(card.locator('.vv-error-meta')).toContainText('sample.dxf');
    expect(manifestRequests(state)).toHaveLength(1);

    // 其它文件不受影响：.ts 正常走 code 渲染，无错误卡
    await openTreeFile(page, 'sample.ts');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('answer', {
      timeout: 20_000
    });
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);

    // 切回 .dxf tab：manifest 仍 404 → 错误卡再现；恢复 manifest 后点「重试」重拉并渲染
    await tabNamed(page, 'sample.dxf').click();
    await expect(card).toBeVisible({ timeout: 20_000 });
    state.mode = 'ok';
    const beforeRetry = manifestRequests(state).length;
    await card.locator('.vv-error-action', { hasText: '重试' }).click();
    // 重试重走 load：manifest 重拉 → entry 加载 → 夹具渲染接管 host（错误卡退场）
    await expect(page.locator('.vv-viewer-host [data-gpl-fixture="cad"]')).toContainText('dxf', {
      timeout: 20_000
    });
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
    await expect
      .poll(() => manifestRequests(state).length, {
        timeout: 20_000,
        message: '重试应再次请求 manifest'
      })
      .toBeGreaterThan(beforeRetry);
  });

  test('GPLR-05 manifest 缺 model 键：整包拒绝错误卡，任一 entry 不加载（无部分启用）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const state: FixtureState = { mode: 'missing-model', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    await openTreeFile(page, 'sample.dxf');
    const card = page.locator('.vv-viewer-host .vv-error-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('.vv-error-detail')).toContainText('GPL 可选渲染器');
    await expect(card.locator('.vv-error-detail')).toContainText('清单不合法');
    await expect(page.locator('[data-gpl-fixture]')).toHaveCount(0);

    // 整包成对契约 fail-closed：manifest 校验失败后 cad/model 两个 entry 均不发请求
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state)).toEqual([]);

    // 其它文件仍正常渲染
    await openTreeFile(page, 'sample.ts');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('answer', {
      timeout: 20_000
    });
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('GPLR-06 未配置时页面加载与文件打开零 gpl-fixture.test 请求', async ({ page }) => {
    test.setTimeout(60_000);
    const gplRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().startsWith(`https://${FIXTURE_HOST}/`)) gplRequests.push(req.url());
    });

    await waitAppMounted(page);
    await injectDir(page, FIXTURE_FILES);
    // .gltf 默认落 code 兜底（现状零变化）
    await openTreeFile(page, 'sample.gltf');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('"asset"', {
      timeout: 20_000
    });
    await expect(page.locator('.vv-status-openwith')).toContainText('代码/文本');
    // .dxf 走既有文本探测路径；.glb 二进制落 hex
    await openTreeFile(page, 'sample.dxf');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('SECTION', {
      timeout: 20_000
    });
    await openTreeFile(page, 'sample.glb');
    await expect(page.locator('.vv-viewer-host .vv-hex-dump')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-gpl-fixture]')).toHaveCount(0);
    expect(gplRequests).toEqual([]);
  });

  test('GPLR-07 manifest coreVersion 不匹配：零 entry 请求且不拖垮其它文件，重试恢复渲染', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const state: FixtureState = { mode: 'core-mismatch', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    await openTreeFile(page, 'sample.dxf');
    const card = page.locator('.vv-viewer-host .vv-error-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('.vv-error-detail')).toContainText('GPL 可选渲染器');
    await expect(card.locator('.vv-error-detail')).toContainText('与当前版本不兼容');
    await expect(card.locator('.vv-error-detail')).toContainText('9.9.9');
    expect(entryRequests(state)).toEqual([]);

    // 其它文件不受影响：.ts 正常 code 渲染，零错误卡
    await openTreeFile(page, 'sample.ts');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('answer', {
      timeout: 20_000
    });
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);

    // 切回 .dxf tab，恢复兼容 manifest 后点「重试」重拉并渲染
    await tabNamed(page, 'sample.dxf').click();
    await expect(card).toBeVisible({ timeout: 20_000 });
    const beforeRetry = manifestRequests(state).length;
    state.mode = 'ok';
    await retryButton(page).click();
    await expectRetryFixture(page, 'cad', 'dxf');
    await expect
      .poll(() => manifestRequests(state).length, {
        timeout: 20_000,
        message: '重试应再次请求 manifest'
      })
      .toBeGreaterThan(beforeRetry);
  });

  test('GPLR-08 manifest 非 JSON 响应（html / bad-json）：错误卡且零 entry 请求，重试可恢复', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const state: FixtureState = { mode: 'html', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    await openTreeFile(page, 'sample.dxf');
    const card = page.locator('.vv-viewer-host .vv-error-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('.vv-error-detail')).toContainText('无法加载 GPL 可选渲染器清单');
    expect(entryRequests(state)).toEqual([]);

    // SPA fallback HTML 拒绝后重试：manifest 变成损坏 JSON 仍失败且不开 entry。
    // 文案与 html 轮相同，先给旧卡片节点打标并 poll 标记消失（showErrorCard 换新节点），
    // 证本轮响应已解析落卡后再断言，避免旧卡提前通过。
    state.mode = 'bad-json';
    await card.evaluate((el) => el.setAttribute('data-gplr-stale-card', '1'));
    await retryButton(page).click();
    await expect.poll(() => manifestRequests(state).length, { timeout: 20_000 }).toBe(2);
    await expect
      .poll(() => card.evaluate((el) => el.hasAttribute('data-gplr-stale-card')), {
        timeout: 20_000
      })
      .toBe(false);
    await expect(card.locator('.vv-error-detail')).toContainText('无法加载 GPL 可选渲染器清单');
    expect(entryRequests(state)).toEqual([]);

    // 恢复合法 manifest：再点重试成功渲染
    state.mode = 'ok';
    await retryButton(page).click();
    await expectRetryFixture(page, 'cad', 'dxf');
    expect(manifestRequests(state)).toHaveLength(3);
  });

  test('GPLR-09 manifest 校验失败矩阵（bad-schema / ext-drift / entry-escape）：逐轮报清单不合法且零 entry 请求', async ({
    page
  }) => {
    test.setTimeout(150_000);
    const state: FixtureState = { mode: 'bad-schema', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    await openTreeFile(page, 'sample.dxf');
    const card = page.locator('.vv-viewer-host .vv-error-card');
    const detail = card.locator('.vv-error-detail');
    await expect(card).toBeVisible({ timeout: 20_000 });

    for (const mode of ['bad-schema', 'ext-drift', 'entry-escape'] as const) {
      state.mode = mode;
      const before = manifestRequests(state).length;
      // 本轮重试前给旧卡片节点打标：失败落卡走 showErrorCard 的 replaceChildren，
      // 新响应解析后旧节点被整卡替换（标记随之消失）。首轮 bad-schema 与初始卡文案
      // 相同，不能只靠 detail 文本变化同步，故以节点替换证本轮错误已落卡。
      await card.evaluate((el) => el.setAttribute('data-gplr-stale-card', '1'));
      await retryButton(page).click();
      await expect
        .poll(() => manifestRequests(state).length, { timeout: 20_000 })
        .toBeGreaterThan(before);
      await expect
        .poll(() => card.evaluate((el) => el.hasAttribute('data-gplr-stale-card')), {
          timeout: 20_000
        })
        .toBe(false);
      await expect(detail).toContainText('清单不合法');
      expect(entryRequests(state)).toEqual([]);
    }

    // 恢复合法 manifest：重试成功渲染
    state.mode = 'ok';
    await retryButton(page).click();
    await expectRetryFixture(page, 'cad', 'dxf');
  });

  test('GPLR-10 entry 加载失败与 ?retry=n 重试：错误卡后逐次重试直到渲染成功', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const state: FixtureState = { mode: 'ok', requests: [], entryFailures: { cad: 2, model: 1 } };
    await installGplFixture(page, state);
    await enableWithUi(page);

    await openTreeFile(page, 'sample.dxf');
    const card = page.locator('.vv-viewer-host .vv-error-card');
    const detail = card.locator('.vv-error-detail');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(detail).toContainText('GPL 可选渲染器加载失败');
    await expect(detail).toContainText('若持续失败请刷新页面重试');
    expect(entryRequests(state)).toEqual(['/dist/cad/index.js']);

    // 重试 #1：entry 请求追加 ?retry=1，仍 500 → 新错误卡落屏
    await card.evaluate((el) => el.setAttribute('data-gplr-stale-card', '1'));
    await retryButton(page).click();
    await expect
      .poll(() => entryRequests(state).includes('/dist/cad/index.js?retry=1'), { timeout: 20_000 })
      .toBe(true);
    await expect
      .poll(() => card.evaluate((el) => el.hasAttribute('data-gplr-stale-card')), {
        timeout: 20_000
      })
      .toBe(false);
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(detail).toContainText('GPL 可选渲染器加载失败');

    // 重试 #2：?retry=2 命中正常 200 → 夹具渲染接管 host
    await retryButton(page).click();
    await expect
      .poll(() => entryRequests(state).includes('/dist/cad/index.js?retry=2'), { timeout: 20_000 })
      .toBe(true);
    await expectRetryFixture(page, 'cad', 'dxf');

    // model 分支故障注入：首开 .glb 命中一次 500 → 错误卡，重试 ?retry=1 成功
    await openTreeFile(page, 'sample.glb');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(detail).toContainText('GPL 可选渲染器加载失败');
    await expect
      .poll(() => entryRequests(state).includes('/dist/model/index.js'), { timeout: 20_000 })
      .toBe(true);
    await card.evaluate((el) => el.setAttribute('data-gplr-stale-card', '1'));
    await retryButton(page).click();
    await expect
      .poll(() => entryRequests(state).includes('/dist/model/index.js?retry=1'), { timeout: 20_000 })
      .toBe(true);
    // 本轮重试成功无新错误卡：以已打标旧卡退场 + 新 model 夹具出图同步
    await expect(card).toHaveCount(0, { timeout: 20_000 });
    await expectRetryFixture(page, 'model', 'glb');

    // manifest 按 base 成功缓存：cad/model 全部 entry 尝试共用一次 manifest 拉取
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state)).toEqual([
      '/dist/cad/index.js',
      '/dist/cad/index.js?retry=1',
      '/dist/cad/index.js?retry=2',
      '/dist/model/index.js',
      '/dist/model/index.js?retry=1'
    ]);
  });

  test('GPLR-11 懒加载门控与成功缓存：非 CAD/3D 文件零可选包请求，同 kind 插件缓存复用', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const state: FixtureState = { mode: 'ok', requests: [] };
    await installGplFixture(page, state);
    await enableWithUi(page);

    // 启用 GPL 后打开普通文本文件：懒加载门控——静默窗后零 manifest/entry 请求
    await openTreeFile(page, 'sample.ts');
    await expect(page.locator('.vv-viewer-host .vv-code-pre')).toContainText('answer', {
      timeout: 20_000
    });
    await page.waitForTimeout(600);
    expect(manifestRequests(state)).toEqual([]);
    expect(entryRequests(state)).toEqual([]);

    // 首开 .dxf：拉 manifest + cad entry 各一次
    await openTreeFile(page, 'sample.dxf');
    await expectFixture(page, 'cad', 'CAD 图纸');
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state)).toEqual(['/dist/cad/index.js']);

    // 第二个 .dxf 文件：cad 插件缓存命中，零新增请求；新内容字节长（36B）≠ 首开（34B）证为新渲染
    await openTreeFile(page, 'sample2.dxf');
    await expectFixture(page, 'cad', 'CAD 图纸');
    await expect(page.locator('.vv-viewer-host [data-gpl-fixture="cad"]')).toContainText(
      `${Buffer.byteLength(SAMPLE2_DXF_TEXT)}B`
    );
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state)).toEqual(['/dist/cad/index.js']);

    // .glb 首开：manifest 复用缓存，仅新增 model entry
    await openTreeFile(page, 'sample.glb');
    await expectFixture(page, 'model', '3D 模型');
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state)).toEqual(['/dist/cad/index.js', '/dist/model/index.js']);

    // .gltf：model 插件缓存命中，零新增请求
    await openTreeFile(page, 'sample.gltf');
    await expectFixture(page, 'model', '3D 模型');
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state)).toEqual(['/dist/cad/index.js', '/dist/model/index.js']);
  });

  test('GPLR-12 eml 嵌套附件（drawing.dxf）经 GPL 渲染器出图', async ({ page }, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'chromium', '邮件附件交互为桌面基准');
    test.setTimeout(120_000);
    const state: FixtureState = { mode: 'ok', requests: [] };
    await installGplFixture(page, state);
    await waitAppMounted(page);
    await setGplRenderersBase(page, FIXTURE_BASE);
    await injectDir(page, [
      {
        name: 'probe.eml',
        content: '',
        type: 'message/rfc822',
        b64: buildEml('GPL NEST-01', 'drawing.dxf', Buffer.from(DXF_TEXT, 'utf8')).toString('base64')
      }
    ]);
    await openTreeFile(page, 'probe.eml');
    const host = page.locator('.vv-viewer-host');
    await expect(host.locator('.email-viewer')).toBeVisible({ timeout: 60_000 });
    await expect(host.locator('.email-header h2')).toHaveText('GPL NEST-01');
    await expect(host.locator('.email-meta')).toContainText('probe@example.invalid');
    await expect(host.locator('.email-error')).toHaveCount(0);
    await expect(page.locator('.email-state')).toHaveCount(0, { timeout: 60_000 });

    const attachItem = page
      .locator('.attachment-item')
      .filter({ has: page.locator('strong', { hasText: 'drawing.dxf' }) });
    await expect(attachItem).toHaveCount(1);
    await attachItem.click();
    const nested = host.locator('.email-attachment-render [data-gpl-fixture="cad"]');
    await expect(nested).toBeVisible({ timeout: 30_000 });
    await expect(nested).toContainText('dxf');
    await expect(host.locator('.vv-error-card')).toHaveCount(0);
    expect(manifestRequests(state)).toHaveLength(1);
    expect(entryRequests(state)).toEqual(['/dist/cad/index.js']);
  });
});
