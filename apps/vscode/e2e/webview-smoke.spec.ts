// webview-smoke.spec.ts — VSCode 扩展 webview 侧 e2e 首个冒烟（spec §11.2 M13）。
//
// 覆盖面严格限定 **webview 侧**（main.ts / assemble.ts / toc.ts / highlight.ts /
// diagramGate.ts / links.ts）：宿主侧（editorProvider.ts / webviewPanel.ts）需要真
// VSCode API，本套件不覆盖——宿主侧的 vscode-free 纯函数另有既有 vitest 兜底
// （apps/vscode/test/），而 webview 侧此前**零覆盖**。
//
// 装置（spec §11.2「最小装置」）：
// - 静态伺服双根 URL：`/` → 产物根（dist/webview）、`/__fixture__/` → 夹具根；
//   夹具页以**绝对路径**引 `/main.js` → 其相对 chunk import 一律解析到产物根
//   （改相对路径即 chunk 全 404，且会被误判成「渲染成功」→ 故 VSW-01 钉 chunk 全 200）。
// - 宿主桩：夹具页的 `acquireVsCodeApi` 桩（**同一对象**，main.ts:48 只能取一次），
//   消息留痕在 `window.__vvHostMessages` → spec 侧观测就绪握手、相对链接往返、外链拦截。
// - init 消息取 `highlightEngine: 'plain'`（不起 tree-sitter worker，零 wasm 依赖）+
//   `diagramMode: 'off'`（不起 diagram wasm）；资产 URL 全部改写为本次伺服 origin。
//
// 场景（域文档 docs/e2e/vscode-webview-smoke.md 收册）：
// - VSW-01 产物加载：main.js 与全部 chunk 请求 200（零 404/5xx）
// - VSW-02 就绪握手：webview 上报 ready（宿主据此投递 init 的握手面）
// - VSW-03 渲染面：markdown 正文渲染进壳 + 动态令牌注入 + 无错误提示条
// - VSW-04 目录面板：条目来自 markdown 标题 + 折叠态随 init
// - VSW-05 引擎徽标：plain 档常驻 + 无降级提示
// - VSW-06 相对链接：宿主存在性探测 → 宿主切文档请求（页面不导航）
// - VSW-07 外链拦截：交宿主原生 open（页面不导航）
// - VSW-08 大文件闸：超 200MB 不渲染，给引导提示
import { expect, test, type Page } from '@playwright/test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AssetUris, HostToWebview, WebviewSettings } from '../src/host/protocol';

/** 扩展包根（spec 目录上溯一级） */
const APP_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

/** 夹具页路径（夹具根） */
const FIXTURE_PATH = '/__fixture__/webview.html';

/** 冒烟文档（英文——webview locale 跟随 navigator.language，en-US → en 目录） */
const SMOKE_MARKDOWN = [
  '# Smoke Document',
  '',
  'Body paragraph for the webview smoke test.',
  '',
  '## Second Section',
  '',
  'Relative link: [other document](./other.md)',
  '',
  'External link: [example site](https://example.com/docs)',
  ''
].join('\n');

/** init 消息（去掉 bytes——字节在页内构造，见 sendInit） */
type InitMessage = Extract<HostToWebview, { kind: 'init' }>;
type InitWithoutBytes = Omit<InitMessage, 'doc'> & { doc: Omit<InitMessage['doc'], 'bytes'> };

/** webview → 宿主的消息形态（本套件观测到的子集） */
type HostMessage =
  | { kind: 'ready' }
  | { kind: 'stat-file'; id: number; path: string }
  | { kind: 'read-file'; id: number; path: string }
  | { kind: 'navigate'; path: string }
  | { kind: 'open-external'; url: string }
  | { kind: 'toc-collapsed'; collapsed: boolean }
  | { kind: 'report'; level: string; message: string };

/** 夹具页 window 面（宿主消息留痕） */
interface FixtureWindow {
  __vvHostMessages?: HostMessage[];
}

/** 装置入参 */
interface BootOptions {
  /** 文档名（选路依据） */
  name?: string;
  /** 文档路径 */
  path?: string;
  /** 声明体积（超 200MB 触发大文件闸） */
  size?: number;
  /** 文档文本 */
  text?: string;
  /** 设置覆盖 */
  settings?: Partial<WebviewSettings>;
  /** 目录面板折叠态（宿主持久化值下发） */
  collapsed?: boolean;
}

/** 资产 URL 族（全部改写为本次伺服 origin——绝对 URL 是协议硬要求） */
function buildAssets(origin: string): AssetUris {
  return {
    grammarsBase: `${origin}/assets/grammars/`,
    queriesBase: `${origin}/assets/queries/`,
    runtimeDir: `${origin}/assets/`,
    grammars: {},
    binaryWorkerUrl: `${origin}/binary-worker.js`,
    pdfWorkerModernUrl: `${origin}/pdf/pdf.worker.min.mjs`,
    pdfWorkerLegacyUrl: `${origin}/pdf/pdf.worker.legacy.min.mjs`,
    fontsBase: `${origin}/fonts/`,
    katexCssUrl: `${origin}/katex.min.css`,
    katexExportCssUrl: `${origin}/katex.export.css`,
    themesUrl: `${origin}/assets/themes.json`,
    highlightWorkerSourceUrl: `${origin}/highlight-worker.js`,
    libarchiveWorkerUrl: `${origin}/assets/libarchive/worker-bundle.js`,
    foreignAssetsBase: `${origin}/assets/foreign/`
  };
}

/** 读宿主桩留痕的消息面 */
async function hostMessages(page: Page): Promise<HostMessage[]> {
  return page.evaluate(
    () => (window as unknown as FixtureWindow).__vvHostMessages ?? []
  );
}

/** 取指定 kind 的宿主消息（缺席即抛——避免断言落在 undefined 上静默通过） */
function requireMessage<K extends HostMessage['kind']>(
  messages: HostMessage[],
  kind: K
): Extract<HostMessage, { kind: K }> {
  const found = messages.find(
    (message): message is Extract<HostMessage, { kind: K }> => message.kind === kind
  );
  if (!found) throw new Error(`宿主未收到 ${kind} 消息`);
  return found;
}

/** 投递 init 消息（字节在页内构造——postMessage 走结构化克隆，页外构造的 TypedArray 不直传） */
async function sendInit(page: Page, options: BootOptions = {}): Promise<void> {
  const origin = new URL(page.url()).origin;
  const text = options.text ?? SMOKE_MARKDOWN;
  const payload: InitWithoutBytes = {
    kind: 'init',
    doc: {
      name: options.name ?? 'smoke.md',
      path: options.path ?? '/workspace/smoke.md',
      size: options.size ?? new TextEncoder().encode(text).length,
      languageId: 'markdown'
    },
    theme: { kind: 'light', cssVars: {} },
    settings: {
      tocSide: 'right',
      tocDefaultCollapsed: true,
      // plain 档：不起 tree-sitter worker（零 wasm 依赖）；hljs 档需 grammar 资产在位
      highlightEngine: 'plain',
      // off 档：图表落源码块，不起 diagram wasm
      diagramMode: 'off',
      allowRemoteServices: false,
      externalImages: 'blocked',
      externalImageAllowlist: [],
      ...options.settings
    },
    assets: buildAssets(origin),
    toc: { collapsed: options.collapsed ?? true }
  };
  await page.evaluate((input) => {
    const bytes = new TextEncoder().encode(input.text);
    window.postMessage({ ...input.payload, doc: { ...input.payload.doc, bytes } }, '*');
  }, { payload, text });
}

/** 开页 → 等就绪握手 → 投递 init */
async function bootWebview(page: Page, options: BootOptions = {}): Promise<void> {
  await page.goto(FIXTURE_PATH);
  await page.waitForFunction(() => {
    const messages = (window as unknown as FixtureWindow).__vvHostMessages;
    return Array.isArray(messages) && messages.some((message) => message.kind === 'ready');
  });
  await sendInit(page, options);
}

/** 产品面路径（产物根的资源）：浏览器自发的请求（favicon 等）不计入断言面 */
function isProductPath(path: string): boolean {
  return (
    path === '/main.js' ||
    path === '/highlight-worker.js' ||
    path === '/binary-worker.js' ||
    path === '/katex.min.css' ||
    path === '/katex.export.css' ||
    /^\/chunk-[^/]+\.js$/.test(path) ||
    path.startsWith('/assets/') ||
    path.startsWith('/fonts/') ||
    path.startsWith('/pdf/')
  );
}

/** 目录内最新 mtime（毫秒；递归） */
function newestMtime(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(path) : statSync(path).mtimeMs);
  }
  return newest;
}

/**
 * 产物陈旧守卫：本套件跑在**构建产物**上（dist/webview/main.js）——改产品后未重建
 * 即跑 = 对着旧行为断言（假绿，与「chunk 404 被误判成渲染成功」同一类误判）。
 * 守卫面限 `apps/vscode/src`（本套件覆盖的源码面）；packages 侧改动导致的陈旧不在
 * 守卫面——CI 侧每次 job 内重建产物，故不受影响。
 */
function assertArtifactFresh(): void {
  const artifact = join(APP_DIR, 'dist/webview/main.js');
  if (!existsSync(artifact)) {
    throw new Error('产物缺失（dist/webview/main.js）：先跑 `pnpm build:vscode`');
  }
  if (newestMtime(join(APP_DIR, 'src')) > statSync(artifact).mtimeMs) {
    throw new Error('产物陈旧（apps/vscode/src 有更新）：先跑 `pnpm build:vscode` 再跑本套件');
  }
}

test.describe('VSCode webview 冒烟（VSW-01~08）', () => {
  test.beforeAll(() => {
    assertArtifactFresh();
  });
  test('VSW-01 产物加载：main.js 与全部 chunk 请求 200（零 404/5xx）', async ({ page }) => {
    const responses: Array<{ path: string; status: number }> = [];
    page.on('response', (response) => {
      responses.push({ path: new URL(response.url()).pathname, status: response.status() });
    });

    await bootWebview(page);
    await expect(page.locator('.vv-shell')).toHaveCount(1);

    const product = responses.filter((entry) => isProductPath(entry.path));
    expect(
      product.filter((entry) => entry.status >= 400),
      '产物面出现 4xx/5xx（chunk 404 会被误判成「渲染成功」）'
    ).toEqual([]);
    expect(
      product.some((entry) => entry.path === '/main.js' && entry.status === 200),
      '主产物 /main.js 未以 200 取回'
    ).toBe(true);
    const chunks = product.filter((entry) => /^\/chunk-[^/]+\.js$/.test(entry.path));
    expect(chunks.length, '零 chunk 请求——chunk 解析基准漂移或产物形态变了').toBeGreaterThan(0);
    expect(chunks.filter((entry) => entry.status !== 200)).toEqual([]);
  });

  test('VSW-02 就绪握手：webview 上报 ready（宿主据此投递 init）', async ({ page }) => {
    await page.goto(FIXTURE_PATH);
    await expect
      .poll(async () => (await hostMessages(page)).filter((message) => message.kind === 'ready').length)
      .toBeGreaterThan(0);
  });

  test('VSW-03 渲染面：markdown 正文渲染进壳 + 动态令牌注入 + 无错误提示条', async ({ page }) => {
    await bootWebview(page);

    await expect(page.locator('.vv-shell')).toHaveCount(1);
    await expect(page.locator('.vv-shell__main.vv-markdown')).toBeVisible();
    await expect(page.locator('.vv-shell__main.vv-markdown h1')).toHaveText('Smoke Document');
    // 错误面缺席：提示条隐藏（渲染失败/降级都会把它点亮）
    await expect(page.locator('.vv-shell__notice')).toBeHidden();
    // 动态令牌注入（主题面：themes.json 取回 → --ui-* 令牌落 <style id="vv-tokens">）
    const tokenCss = await page.evaluate(
      () => document.getElementById('vv-tokens')?.textContent ?? ''
    );
    expect(tokenCss).toContain('--ui-bg: #ffffff;');
  });

  test('VSW-04 目录面板：条目来自 markdown 标题 + 折叠态随 init 下发', async ({ page }) => {
    await bootWebview(page);

    const items = page.locator('.vv-shell__toc-list .vv-shell__toc-item');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toHaveText('Smoke Document');
    await expect(items.nth(1)).toHaveText('Second Section');
    await expect(items.nth(0)).toHaveAttribute('data-kind', 'heading');
    // 折叠态：宿主持久化值优先于设置缺省（init.toc.collapsed=true）
    await expect(page.locator('.vv-shell__toc')).toHaveAttribute('data-collapsed', 'true');
    await expect(page.locator('.vv-shell__toc-toggle')).toHaveAttribute('aria-expanded', 'false');
  });

  test('VSW-05 引擎徽标：plain 档常驻 + 无降级提示', async ({ page }) => {
    await bootWebview(page);

    await expect(page.locator('.vv-shell__toc-badge')).toHaveText('plain');
    await expect(page.locator('.vv-shell__notice')).toBeHidden();
  });

  test('VSW-06 相对链接：宿主存在性探测 → 宿主切文档请求（页面不导航）', async ({ page }) => {
    await bootWebview(page);

    const link = page.locator('.vv-shell__main.vv-markdown a[href="./other.md"]');
    await expect(link).toHaveCount(1);
    const before = page.url();

    await link.click();

    // 相对链接由包内 wireRelativeLinks 接管 → 宿主存在性探测（只 stat 不读字节）
    const request = requireMessage(await hostMessages(page), 'stat-file');
    expect(request.kind === 'stat-file' ? request.path : '').toBe('./other.md');

    // 回执「存在」→ webview 请求宿主切文档（相对链接导航走宿主，不在 webview 内导航）
    await page.evaluate((reply) => {
      window.postMessage({ kind: 'file-stat', id: reply.id, exists: true }, '*');
    }, request);
    await expect
      .poll(async () => {
        const found = (await hostMessages(page)).find((message) => message.kind === 'navigate');
        return found?.kind === 'navigate' ? found.path : undefined;
      })
      .toBe('./other.md');
    expect(page.url()).toBe(before);
  });

  test('VSW-07 外链拦截：交宿主原生 open（页面不导航）', async ({ page }) => {
    await bootWebview(page);

    const before = page.url();
    await page.locator('.vv-shell__main.vv-markdown a[href="https://example.com/docs"]').click();

    await expect
      .poll(async () => {
        const found = (await hostMessages(page)).find((message) => message.kind === 'open-external');
        return found?.kind === 'open-external' ? found.url : undefined;
      })
      .toBe('https://example.com/docs');
    expect(page.url()).toBe(before);
  });

  test('VSW-08 大文件闸：超 200MB 不渲染，给引导提示', async ({ page }) => {
    await bootWebview(page, { size: 200 * 1024 * 1024 + 1 });

    await expect(page.locator('.vv-shell__notice')).toBeVisible();
    await expect(page.locator('.vv-shell__notice')).toContainText('200MB');
    // 超限即不渲染：内容区空（不给半份文档）
    await expect(page.locator('.vv-shell__main')).toBeEmpty();
  });
});
