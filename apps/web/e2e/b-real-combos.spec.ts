import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { clearRealCache, fetchReal, realReachable, routeRealPrefix } from './realResources';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * b-real-combos —— 真实资源组合 e2e（spec 2026-12-21-e2e-real-resource-coverage §4.6）。
 *
 * 场景清单（本文件）：
 * - COMBO-01 真实 OpenVSX 颜色主题（One Dark Pro）× 真实网络字体（RealMono）×
 *   真实 Rust 源码 tree-sitter × 代码字号 18 的四方组合生效锚：真实主题接管
 *   UI/代码 token 变量、真实字体字形被使用、tree-sitter 高亮产物完整、行高随字号变化，
 *   且各生效面在组合应用后仍同时成立（互不覆盖）。
 * - MRK-COMBO-01 真实外链 PNG × markdown 渲染/TOC/KaTeX/mermaid/搜索/灯箱组合
 *   （manual 占位零请求 → 点击放行真实字节 → naturalWidth>0 → 灯箱 → Esc；Task 16）。
 *
 * 口径：
 * - 真实资源在 Node 侧经 `realResources` helper 运行期按 URL 抓取（不提交二进制），
 *   经 `page.route` 下发真实字节走完整产品管线；
 * - 用到 `page.route` 的用例一律 `test.use({ serviceWorkers: 'block' })`；
 * - 真实资源用例仅 chromium project 执行（避免双 project 重复抓取——WTS-01 先例）；
 * - 网络不可达 → `test.skip(true, 原因)`；资源 404/布局漂移由用例断言红灯，不得被
 *   skip 掩盖。
 */

/** 真实 Rust 源码（与 TSS-01 同 pinned tag；含 pub/fn/use 等 keyword 捕获）。 */
const RAW_URL = 'https://raw.githubusercontent.com/rust-lang/rust/1.80.0/library/core/src/option.rs';

/** 真实外链 PNG（与 RRL-01/RRL-03 同源同 URL；只以 URL 常量出现，不提交二进制）。 */
const PNG_URL = 'https://raw.githubusercontent.com/github/explore/main/topics/rust/rust.png';

/** 真实 Open VSX 请求前缀（元数据/manifest/vsix 全走 open-vsx.org 域）。 */
const OVX_PREFIX = 'https://open-vsx.org/';

/** 真实 Open VSX 颜色主题包（One Dark Pro，5 主题）。 */
const OVX_EXT = 'zhuangtongfa.material-theme';

/** 真实字体前缀与 woff2 直链（字面钉死——源 URL 漂移须被真实请求/断言抓出）。 */
const FONT_PREFIX = 'https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/';
const FONT_URL = `${FONT_PREFIX}files/jetbrains-mono-latin-400-normal.woff2`;

/** 离线探测清单（三域各一探针；任何 HTTP 响应即判网络可达）。 */
const PROBES = [
  { url: RAW_URL, label: 'raw.githubusercontent.com' },
  { url: `${OVX_PREFIX}api/zhuangtongfa/material-theme`, label: 'open-vsx.org' },
  { url: `${FONT_PREFIX}package.json`, label: 'cdn.jsdelivr.net' }
] as const;

/** 真实资源用例仅 chromium project 执行（与视口无关；避免双 project 重复抓取，WTS-01 先例）。 */
function skipNonChromium(testInfo: TestInfo): void {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '真实资源组合用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取）'
  );
}

/** 行数口径镜像 buildLineIndex（尾 \n 不产虚行：'a\nb\n' → 2 行、'' → 0 行）。 */
function sourceLineCount(text: string): number {
  if (text === '') return 0;
  const lines = text.split('\n');
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}

/** 正则转义（文件名进精确名正则）。 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 首页导航 + 注入钩子就绪（__vvOpenDirImpl 由 openFlow 模块级安装）。 */
async function gotoApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
}

/** 目录注入（File + webkitRelativePath 经 __vvOpenDirImpl 进入本地 store；文本经 base64 桥接）。 */
async function injectDir(page: Page, files: { name: string; content: string }[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  const payloads = files.map((f) => ({
    name: f.name,
    type: 'text/plain',
    b64: Buffer.from(f.content, 'utf-8').toString('base64')
  }));
  await page.evaluate((ps) => {
    const list = ps.map(({ name, type, b64 }) => {
      const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type });
      Object.defineProperty(f, 'webkitRelativePath', { value: `combo/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(list);
  }, payloads);
}

/** 树行精确名点击打开文件。 */
async function openFile(page: Page, name: string): Promise<void> {
  await page
    .locator('.vv-tree-row')
    .filter({
      has: page.locator('.vv-tree-name', { hasText: new RegExp(`^${escapeRe(name)}$`) })
    })
    .click();
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

/**
 * 首行渲染且内容与真实源一致（只认 gutter=1 且行体逐字符等于源首行，防上一文件 DOM
 * 残留假绿；行体尾部 \r 归一）。
 */
async function expectFirstLine(page: Page, text: string): Promise<void> {
  const firstLine = (text.split('\n')[0] ?? '').replace(/\r$/, '');
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const row = document.querySelector('.vv-code-pre .vv-code-line');
          if (!(row instanceof HTMLElement)) return null;
          const gutter = row.querySelector('.vv-code-gutter')?.textContent ?? '';
          const body = (row.querySelector('.vv-code-body')?.textContent ?? '').replace(/\r$/, '');
          return { gutter, body };
        }),
      { timeout: 30_000, message: `等待首行渲染（${firstLine.slice(0, 48)}）` }
    )
    .toEqual({ gutter: '1', body: firstLine });
}

/** 当前虚拟滚动窗口首 N 行的行体文本（内容未变对照用；温和截断前 20 行）。 */
function topRowBodies(page: Page, limit: number): Promise<string[]> {
  return page.evaluate(
    (limit) =>
      [...document.querySelectorAll<HTMLElement>('.vv-code-pre .vv-code-line')]
        .slice(0, limit)
        .map((row) => (row.querySelector('.vv-code-body')?.textContent ?? '').replace(/\r$/, '')),
    limit
  );
}

/** style#vv-code-theme 注入文本（textContent 口径——style 元素 innerText 为空串）。 */
function themeCss(page: Page): Promise<string> {
  return page.evaluate(() => document.getElementById('vv-code-theme')?.textContent ?? '');
}

/** style#vv-font 注入文本（textContent 口径——style 元素 innerText 为空串）。 */
function fontCss(page: Page): Promise<string> {
  return page.evaluate(() => document.getElementById('vv-font')?.textContent ?? '');
}

/** 从主题注入文本读取指定 CSS 变量十六进制色值（`--name: #rrggbb;`）。 */
function parseHexVar(css: string, name: string): string | null {
  const m = new RegExp(`${escapeRe(name)}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css);
  return m ? m[1]!.toLowerCase() : null;
}

/** hex #rrggbb → getComputedStyle 的 rgb(r, g, b) 形态。 */
function hexToRgb(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** 首个关键字 span 的计算色（tree-sitter 关键字的主题映射落点）。 */
function firstKeywordColor(page: Page): Promise<string> {
  return page
    .locator('.vv-code-pre .ts-keyword')
    .first()
    .evaluate((el) => getComputedStyle(el).color);
}

/** 字体设置节容器（收窄 .vv-settings-note 选区；锚为节内预设字体清单）。 */
function fontsSection(page: Page): ReturnType<Page['locator']> {
  return page.locator('section.vv-sc-section', { has: page.locator('.vv-settings-preset-fonts') });
}

/** 网络字体组：填地址（+ 显式名称）→ 提交。 */
async function submitFontUrl(page: Page, url: string, name?: string): Promise<void> {
  await page.locator('input[aria-label="网络字体地址"]').fill(url);
  if (name !== undefined) {
    await page.locator('input[aria-label="网络字体名称（可选）"]').fill(name);
  }
  await page.locator('form.vv-settings-add').locator('button[type="submit"]').click();
}

/** 代码字号输入（fill 清场后逐键键入，回车提交进草稿；同 b-fonts.spec.ts 防回潮手法）。 */
async function commitCodeSize(page: Page, value: string): Promise<void> {
  const input = page.locator('input[aria-label="代码字号（px）"]');
  await input.fill('');
  await input.pressSequentially(value);
  await expect(input).toHaveValue(value);
  await input.press('Enter');
}

/** `document.fonts.load` 结果快照（faces 非空且全 loaded 才是「字体真注册并载入」的证据）。 */
interface FontReadyResult {
  families: string[];
  statuses: string[];
}

async function fontReady(page: Page, family: string, text?: string): Promise<FontReadyResult> {
  return page.evaluate(
    async ({ family, text }) => {
      const faces = await document.fonts.load(`16px "${family}"`, text ?? 'AaBbYyZz0123');
      return { families: faces.map((f) => f.family), statuses: faces.map((f) => f.status) };
    },
    { family, text }
  );
}

function isLoaded(result: FontReadyResult): boolean {
  return result.families.length > 0 && result.statuses.every((status) => status === 'loaded');
}

/** `document.fonts.check`（在 fontReady 已证 faces 非空后作补充证）。 */
function fontCheck(page: Page, family: string, text: string): Promise<boolean> {
  return page.evaluate(
    ({ family, text }) => document.fonts.check(`16px "${family}"`, text),
    { family, text }
  );
}

/** 页内 canvas `measureText` 宽度（先触发匹配字体加载并等 document.fonts.ready）。 */
async function measure(page: Page, cssFont: string, text: string): Promise<number> {
  return page.evaluate(
    async ({ cssFont, text }) => {
      await document.fonts.load(cssFont, text).catch(() => []);
      await document.fonts.ready;
      const ctx = document.createElement('canvas').getContext('2d');
      if (!ctx) throw new Error('canvas 2d context 不可用');
      ctx.font = cssFont;
      return ctx.measureText(text).width;
    },
    { cssFont, text }
  );
}

/** 真实字体 vs 同回退锚通用族宽度差（字体生效 → 差 > 0.5）。 */
async function widthDiff(
  page: Page,
  family: string,
  fallback: 'sans-serif' | 'serif',
  text: string,
  px: number
): Promise<number> {
  const withFamily = await measure(page, `${px}px "${family}", ${fallback}`, text);
  const withFallback = await measure(page, `${px}px ${fallback}`, text);
  return Math.abs(withFamily - withFallback);
}

/**
 * computed `fontFamily` 首项（去可选引号）：Chromium CSSOM 对合法标识符族名（如
 * RealMono）序列化不加引号，含空格的族名才加引号；判据是「首项命中」。
 */
function firstComputedFontFamily(locator: ReturnType<Page['locator']>): Promise<string> {
  return locator.evaluate((el) => {
    const first = getComputedStyle(el).fontFamily.split(',')[0]?.trim() ?? '';
    return first.replace(/^["']|["']$/g, '');
  });
}

test.describe('b-real-combos 真实资源组合（COMBO-01）', () => {
  // SW 屏蔽：route 拦截外部资源请求时 SW fetch handler 放行的请求不进页面网络栈
  // （b-real-openvsx / b-real-fonts 同口径）。
  test.use({ serviceWorkers: 'block' });

  test('COMBO-01 真实主题 × 真实字体 × 真实源码 tree-sitter × 字号 18 四方组合生效锚', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(240_000);

    for (const probe of PROBES) {
      if (!(await realReachable(probe.url, 10_000))) {
        test.skip(true, `离线：${probe.label} 不可达（探测 ${probe.url}）`);
      }
    }

    // 真实资源路由须先于 page.goto 注册
    const ovxHits = await routeRealPrefix(page, OVX_PREFIX);
    const fontHits = await routeRealPrefix(page, FONT_PREFIX);

    // 真实 Rust 源码（Node 侧抓取，经注入通道进入同一高亮管线）
    const srcRes = await fetchReal(RAW_URL, { timeoutMs: 20_000 });
    expect(srcRes.status, `真实 Rust 源码应返回 HTTP 200（${RAW_URL}）`).toBe(200);
    const sourceText = srcRes.body.toString('utf8');
    expect(sourceText.length, '真实 Rust 源码不得为空').toBeGreaterThan(0);
    const lineCount = sourceLineCount(sourceText);

    await gotoApp(page);
    await injectDir(page, [{ name: 'option.rs', content: sourceText }]);
    await openFile(page, 'option.rs');

    // 初始态：真实源码 tree-sitter 生效（ts-* > 0、hljs-* = 0、状态栏引擎/语言/行数）
    await expectFirstLine(page, sourceText);
    await expect(page.locator('.vv-code-pre span[class^="ts-"]').first()).toBeVisible({
      timeout: 30_000
    });
    const statusbar = page.locator('.vv-statusbar');
    await expect(statusbar).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(statusbar).not.toContainText('高亮: hljs 兜底');
    await expect(statusbar).toContainText('语言: rust', { timeout: 20_000 });
    await expect(statusbar).toContainText(`行: ${lineCount}`, { timeout: 20_000 });
    await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);

    // 在顶部抓取首屏行体快照（最终对比「行内容未变」）
    const topSnapshot = await topRowBodies(page, 20);
    expect(topSnapshot.length, '首屏应渲染出代码行').toBeGreaterThan(0);
    expect(topSnapshot[0], '首行行体应等于真实源首行').toBe(
      sourceText.split('\n')[0]!.replace(/\r$/, '')
    );

    // option.rs 前 556 行全为 doc 注释（顶部视口无 keyword 捕获）——滚到底部代码区取关键字
    const pre = page.locator('.vv-code-pre');
    await pre.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const keywordSpans = page.locator('.vv-code-pre .ts-keyword');
    await expect(keywordSpans.first()).toBeVisible({ timeout: 20_000 });
    expect(await keywordSpans.count(), '真实 Rust 源码应含 .ts-keyword 捕获').toBeGreaterThan(0);
    const initialKeywordColor = await firstKeywordColor(page);
    expect(initialKeywordColor, '初始关键字计算色应为 rgb 串').toMatch(/^rgb\(/);
    const initialBodyBg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(initialBodyBg, '初始 body 背景不应已等于 One Dark Pro 背景').not.toBe(
      'rgb(40, 44, 52)'
    );

    // ---- 第一步：真实 OpenVSX 颜色主题（One Dark Pro）安装并应用到亮色界面槽 ----
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装颜色主题').fill(OVX_EXT);
    const ovxForm = page
      .locator('.vv-settings-ovx')
      .filter({ has: page.getByLabel('从 Open VSX 安装颜色主题') });
    await ovxForm.getByRole('button').click();
    const appearanceSection = page.locator('section.vv-sc-section', {
      has: page.locator('.vv-settings-ovx')
    });
    const note = appearanceSection.locator('.vv-settings-note');
    await expect(note).toHaveText('已从 Open VSX 安装 5 个主题', { timeout: 120_000 });
    expect(await note.getAttribute('title'), '真实主题导入应零错误卡').toBeNull();
    expect(
      ovxHits.hits.some((u) => u.includes('open-vsx.org/api/zhuangtongfa/material-theme')),
      'Open VSX 真实元数据应经 route 拉取'
    ).toBe(true);

    const modeSel = page.getByLabel('亮暗模式');
    if ((await modeSel.inputValue()) !== 'light') await modeSel.selectOption('light');
    await page.getByLabel('亮色界面主题').selectOption({ label: 'One Dark Pro（暗）' });
    await applySettings(page);
    await closeSettings(page);

    // 主题变量与 UI 背景生效（真实主题映射）
    await expect
      .poll(() => themeCss(page))
      .toContain('--ui-bg: #282c34;');
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe('rgb(40, 44, 52)');
    const themeText = await themeCss(page);
    const keywordVar = parseHexVar(themeText, '--vv-ts-keyword');
    expect(keywordVar, '#vv-code-theme 应注入 --vv-ts-keyword 十六进制色值').not.toBeNull();
    expect(keywordVar, '真实 One Dark Pro 主题映射的 keyword 色').toBe('#c678dd');
    const expectedKeywordRgb = hexToRgb(keywordVar!);
    expect(expectedKeywordRgb).toBe('rgb(198, 120, 221)');
    expect(initialKeywordColor, '真实主题应改变 .ts-keyword 计算色').not.toBe(expectedKeywordRgb);
    await expect.poll(() => firstKeywordColor(page)).toBe(expectedKeywordRgb);

    // ---- 第二步：真实网络字体（RealMono）添加 + 代码槽（独立 apply 段 1） ----
    await openSettings(page);
    await gotoGroup(page, '字体');
    const fontNote = fontsSection(page).locator('.vv-settings-note');
    await submitFontUrl(page, FONT_URL, 'RealMono');
    await expect(fontNote).toContainText('已添加字体「RealMono」', { timeout: 20_000 });
    expect(fontHits.hits, '页面应经 route 真实请求 woff2 URL').toContain(FONT_URL);

    // 字体真注册并载入（faces 非空且全 loaded + check）
    await expect
      .poll(() => fontReady(page, 'RealMono').then(isLoaded), { timeout: 15_000 })
      .toBe(true);
    expect(await fontCheck(page, 'RealMono', 'AaBbYyZz0123')).toBe(true);

    await page.locator('select[aria-label="代码字体族"]').selectOption('RealMono');
    await applySettings(page);
    await expect
      .poll(() => fontCss(page))
      .toContain('--vv-code-font: "RealMono",');
    await closeSettings(page);

    // 字体生效三证：computed fontFamily 首项 / faces loaded / canvas 宽度差
    await expect.poll(() => firstComputedFontFamily(pre)).toBe('RealMono');
    await expect
      .poll(() => fontReady(page, 'RealMono').then(isLoaded), { timeout: 15_000 })
      .toBe(true);
    expect(
      await widthDiff(page, 'RealMono', 'sans-serif', 'const a = 1;', 16),
      'RealMono 生效后 canvas 宽度应明显区别于 sans-serif'
    ).toBeGreaterThan(0.5);
    await pre.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(keywordSpans.first()).toBeVisible({ timeout: 20_000 });
    expect(
      await keywordSpans.count(),
      '字体 apply 后 .ts-keyword 捕获数应保持 > 0'
    ).toBeGreaterThan(0);
    expect(
      await page.locator('.vv-code-pre span[class^="ts-"]').count(),
      '字体 apply 后 tree-sitter ts-* span 仍应存在'
    ).toBeGreaterThan(0);

    // ---- 第三步：仅改代码字号 18（独立 apply 段 2）→ 字体状态不被覆盖 ----
    await openSettings(page);
    await gotoGroup(page, '字体');
    await commitCodeSize(page, '18');
    await applySettings(page);
    await expect
      .poll(() => fontCss(page))
      .toContain('--vv-code-font-size: 18px');
    await expect
      .poll(() => fontCss(page))
      .toContain('--vv-code-line-height: 27px');
    await closeSettings(page);

    // 字体槽跨独立字号 apply 仍保持 RealMono（font×size 互不覆盖）
    await expect.poll(() => firstComputedFontFamily(pre)).toBe('RealMono');
    // 字号 18 → 行高 max(16, round(18*1.5)) = 27px，.vv-code-line 盒高 27
    await expect
      .poll(() => pre.evaluate((el) => getComputedStyle(el).lineHeight))
      .toBe('27px');
    const row = pre.locator('.vv-code-line').first();
    await expect(row).toBeVisible();
    await expect
      .poll(() => row.boundingBox().then((b) => b?.height))
      .toBe(27);

    // 字号变化后行高改变，重新锚定底部代码区再断组合后的 tree-sitter 产物与主题色
    await pre.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(page.locator('.vv-code-pre span[class^="ts-"]').first()).toBeVisible({
      timeout: 20_000
    });
    expect(
      await page.locator('.vv-code-pre span[class^="ts-"]').count(),
      '组合应用后 tree-sitter ts-* span 仍应存在'
    ).toBeGreaterThan(0);
    await expect(keywordSpans.first()).toBeVisible({ timeout: 20_000 });
    expect(
      await keywordSpans.count(),
      '组合应用后 .ts-keyword 捕获数应保持 > 0'
    ).toBeGreaterThan(0);
    await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
    await expect(statusbar).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(statusbar).toContainText('语言: rust', { timeout: 20_000 });
    await expect(statusbar).toContainText(`行: ${lineCount}`, { timeout: 20_000 });
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe('rgb(40, 44, 52)');
    await expect.poll(() => firstKeywordColor(page)).toBe(expectedKeywordRgb);

    // 回顶：首行锚 + 首屏行体与初始快照逐行相等（组合设置不改变内容）
    await pre.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expectFirstLine(page, sourceText);
    await expect.poll(() => topRowBodies(page, topSnapshot.length)).toEqual(topSnapshot);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MRK-COMBO-01 真实外链图 × markdown 渲染/TOC/KaTeX/mermaid/搜索/灯箱组合', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(180_000);

    // 离线探测：raw.githubusercontent.com 不可达 → skip；可达后预热真实 PNG 字节
    // （网络异常/429/503 重试一次后 skip；404 等非 200 就地断言红，不被 skip 掩盖）
    if (!(await realReachable(PNG_URL, 10_000))) {
      test.skip(true, `离线：raw.githubusercontent.com 不可达（探测 ${PNG_URL}）`);
    }
    let pngRes: Awaited<ReturnType<typeof fetchReal>> | undefined;
    let lastErr: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        pngRes = await fetchReal(PNG_URL, { timeoutMs: 30_000 });
        lastErr = undefined;
        if (pngRes.status !== 429 && pngRes.status !== 503) break;
      } catch (err) {
        lastErr = err;
        pngRes = undefined;
      }
      if (attempt === 1) {
        clearRealCache(PNG_URL);
        await new Promise((resolve) => setTimeout(resolve, 1_500));
      }
    }
    if (pngRes === undefined) {
      test.skip(
        true,
        `离线：真实 PNG 抓取失败（${PNG_URL}）：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
      );
      throw lastErr instanceof Error ? lastErr : new Error('真实 PNG 抓取失败');
    }
    if (pngRes.status === 429 || pngRes.status === 503) {
      test.skip(true, `真实 PNG 上游限流/暂不可用（HTTP ${pngRes.status}）：${PNG_URL}`);
      throw new Error(`HTTP ${pngRes.status}`);
    }
    expect(pngRes.status, `真实 PNG 应返回 HTTP 200（${PNG_URL}）`).toBe(200);
    expect(pngRes.body.length, '真实 PNG 响应体不得为空').toBeGreaterThan(0);

    // 未捕获页面错误探针须先于 goto 挂载
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    // 真实 PNG 路由须先于 page.goto 注册
    const { hits } = await routeRealPrefix(page, PNG_URL);

    const mdText = [
      '# Real Combo',
      '',
      '## Sub',
      '',
      `![real](${PNG_URL})`,
      '',
      'Inline math $E=mc^2$ and code comboNeedle.',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '```js',
      'const comboNeedle = 1;',
      '```',
      ''
    ].join('\n');

    await gotoApp(page);
    await injectDir(page, [{ name: 'real-combo.md', content: mdText }]);
    await openFile(page, 'real-combo.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });

    // TOC 面板（右栏默认落 toc）+ 两个标题条目
    await expect(page.locator('nav.toc li button')).toHaveCount(2, { timeout: 20_000 });
    await expect(
      page.locator('nav.toc li button', { hasText: 'Real Combo' })
    ).toBeVisible();
    await expect(page.locator('nav.toc li button', { hasText: 'Sub' })).toBeVisible();

    // KaTeX 与本地 mermaid 渲染（异步动态 import）
    await expect(md.locator('.katex').first()).toBeVisible({ timeout: 30_000 });
    const mermaidView = md.locator('.md-diagram-view[data-mermaid]:not(.md-diagram-error)');
    await expect(mermaidView).toHaveCount(1, { timeout: 30_000 });
    await expect(mermaidView.locator('svg')).toBeVisible({ timeout: 30_000 });
    await expect(md.locator('.md-diagram-error')).toHaveCount(0);

    // 初始外链图：manual 档占位在场，放行前零真实 PNG 请求
    const placeholder = md.locator('.md-ext-media-load');
    await expect(placeholder).toBeVisible({ timeout: 20_000 });
    await expect(placeholder).toHaveText('加载图片');
    await expect(md.locator('.md-ext-media')).toHaveCount(1);
    await page.waitForTimeout(300);
    expect(hits, '放行前不得请求外链图片字节').toEqual([]);

    // 点击放行 → 真实 PNG 字节经 route 下发并具备可点击灯箱属性
    await placeholder.click();
    const img = md.locator(`img[src="${PNG_URL}"]`);
    await expect(img).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(img).toHaveAttribute('data-md-lightbox', '');

    // 灯箱：点击真实外链图 → overlay 与同源 img.md-lightbox → Esc 关闭
    const overlay = page.locator('#md-lightbox-overlay');
    await img.click();
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('img.md-lightbox')).toHaveAttribute('src', PNG_URL);
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);

    // 文件内搜索 '/' 命中 markdown 渲染文本（计数 current/total，total ≥ 1）
    await page.keyboard.press('/');
    await expect(page.locator('.vv-search-panel')).toBeVisible();
    await expect(page.locator('.vv-search-input')).toBeFocused();
    await page.keyboard.insertText('comboNeedle');
    const countText = page.locator('.vv-search-count');
    await expect(countText).toHaveText(/^1\/[1-9]\d*$/, { timeout: 10_000 });
    const total = Number((await countText.textContent())!.split('/')[1]);
    expect(total, '搜索命中总数应 ≥ 1').toBeGreaterThanOrEqual(1);
    await expect(page.locator('mark.vv-search-hit').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-search-panel')).toHaveCount(0);

    // 全程无错误卡 / 无未捕获 pageerror / 真实 PNG 路由有命中
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    expect(hits, '点击放行后应真实经路由读取 PNG').toContain(PNG_URL);
  });
});
