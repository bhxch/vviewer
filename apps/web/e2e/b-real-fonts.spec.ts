import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { FONT_PRESETS } from '../src/lib/fontPresets';
import {
  clearRealCache,
  fetchReal,
  realReachable,
  routeRealPrefix,
  type RealResponse
} from './realResources';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * b-real-fonts 真实字体生效 e2e（spec 2026-12-21-e2e-real-resource-coverage §4.3）。
 *
 * 口径：
 * - 真实字体字节在 Node 侧用 `realResources` helper 按 URL 运行期抓取（不提交二进制），
 *   经 `page.route` 下发真实字节走完整产品管线；
 * - 用到 `page.route` 的用例一律 `test.use({ serviceWorkers: 'block' })`；
 * - 真实资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取——WTS-01 先例）；
 * - 网络不可达 → `test.skip(true, 原因)`；探测只判网络可达（任何 HTTP 响应都算可达），
 *   资源 404 由用例断言红灯而非被 skip 掩盖。
 *
 * 场景清单（本文件）：
 * - FNT-21 真实 URL 字体全链（添加 RealMono → 代码槽生效三证 → reload 恢复 → 删除回落）
 * - FNT-22 真实预设 single 一键添加（JetBrains Mono / Inter，jsdelivr 真实 URL）
 * - FNT-23 真实 CSS 预设（LXGW WenKai，jsdelivr style.css + @import + 切片）
 * - FNT-24 真实字节本地上传（Node 取回 woff2 → setInputFiles 上送 → 生效三证 → reload）
 * - FNT-25 真实字体来源健康检查（7 族 17 条源真实可达与内容类型）
 * - FNT-26 真实字体 × 代码字号 16 × 行高 24 × 行映射
 */

/** 离线探测 URL（只判网络可达；任何 HTTP 响应即 true）。 */
const PROBE_URL = 'https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/package.json';

/** 真实字体 URL（字面钉死——源 URL 漂移须被真实请求/断言抓出）。 */
const JETBRAINS_PREFIX = 'https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/';
const JETBRAINS_WOFF2 = `${JETBRAINS_PREFIX}files/jetbrains-mono-latin-400-normal.woff2`;
const INTER_PREFIX = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.3.0/';
const INTER_WOFF2 = `${INTER_PREFIX}files/inter-latin-400-normal.woff2`;
const LXGW_PREFIX = 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/';
const LXGW_CSS = `${LXGW_PREFIX}style.css`;
const FIRA_WOFF2 =
  'https://cdn.jsdelivr.net/npm/@fontsource/fira-code@5.3.0/files/fira-code-latin-400-normal.woff2';

/** 默认代码字体栈（与 app.css :root 同源；删除回落断言用）。 */
const DEFAULT_CODE_FONT_STACK =
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/** 301 行代码样本（行高/行映射断言用，同 b-fonts.spec.ts）。 */
const LONG_CODE = 'const vv = 1; // c\n'.repeat(301);

/** 真实资源用例仅 chromium project 执行（与视口无关；避免双 project 重复抓取，WTS-01 先例）。 */
function skipNonChromium(testInfo: TestInfo): void {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '真实字体资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取）'
  );
}

/**
 * 抓取真实资源并断言 200：网络异常 → skip；429/503（上游限流/暂不可用）→ skip
 * （TSS/RRL 同款语义）；其余非 200（含 404）就地断言失败，不被 skip 掩盖。
 * 单次重试只清当前 URL 的缓存条目（不丢其他已预热 URL）。
 */
async function fetchRealOrSkip(
  url: string,
  what: string,
  timeoutMs?: number
): Promise<RealResponse> {
  let res: RealResponse | undefined;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      res = await fetchReal(url, timeoutMs === undefined ? undefined : { timeoutMs });
      lastErr = undefined;
      if (res.status !== 429 && res.status !== 503) break;
    } catch (err) {
      lastErr = err;
      res = undefined;
    }
    if (attempt === 1) {
      clearRealCache(url);
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
  }
  if (res === undefined) {
    const reason = `离线：${what} 抓取失败（${url}）：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`;
    test.skip(true, reason);
    throw lastErr instanceof Error ? lastErr : new Error(reason);
  }
  if (res.status === 429 || res.status === 503) {
    const reason = `${what} 上游限流/暂不可用（HTTP ${res.status}）：${url}`;
    test.skip(true, reason);
    throw new Error(reason);
  }
  expect(res.status, `${what} 应返回 HTTP 200（${url}）`).toBe(200);
  return res;
}

/** style#vv-font 注入文本（textContent 口径——style 元素 innerText 为空串）。 */
function fontCss(page: Page): Promise<string> {
  return page.evaluate(() => document.getElementById('vv-font')?.textContent ?? '');
}

/** document.fonts 内指定 family 的 face 快照（JS FontFace 与 CSS @font-face 均原文族名形态）。 */
interface FaceSnapshot {
  family: string;
  status: string;
}

function facesOf(page: Page, family: string): Promise<FaceSnapshot[]> {
  return page.evaluate(
    (name) =>
      [...document.fonts]
        .filter((face) => face.family === name)
        .map((face) => ({ family: face.family, status: face.status })),
    family
  );
}

/** `document.fonts.load` 结果快照（faces 非空且全 loaded 才是「字体真注册并载入」的证据）。 */
interface FontReadyResult {
  families: string[];
  statuses: string[];
}

/**
 * 页内 `document.fonts.load`：围绕 16px + family + 样张文本拉取匹配 faces。
 * 不单靠 `document.fonts.check`（无匹配 @font-face 时 check 可返回 true，不能作证据）。
 */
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

/**
 * 页内 canvas `measureText` 宽度：先触发匹配字体加载并等 document.fonts.ready，
 * 保证量到的是真实字形而非回退字体。fontCss 为 canvas font 简写。
 */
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

/**
 * 真实字体 vs 同回退锚通用族宽度差：未加载时带名 family 与裸通用族解析到同一字体
 * → 差为 0；字体生效（字形字节被使用）→ 差 > 0.5。
 */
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
 * computed `fontFamily` 首项（去可选引号）：Chromium CSSOM 对合法标识符族名
 * （如 RealMono / Inter）序列化不加引号，含空格的族名（如 LXGW WenKai）才加引号；
 * 两形态都归一为族名原文，判据是「首项命中」（非栈内任意位置）。
 */
function firstComputedFontFamily(locator: Locator): Promise<string> {
  return locator.evaluate((el) => {
    const first = getComputedStyle(el).fontFamily.split(',')[0]?.trim() ?? '';
    return first.replace(/^["']|["']$/g, '');
  });
}

/** 字体设置节容器（收窄 .vv-settings-note 选区；锚为节内预设字体清单）。 */
function fontsSection(page: Page): Locator {
  return page.locator('section.vv-sc-section', { has: page.locator('.vv-settings-preset-fonts') });
}

/** 字体节注记行（成功/失败提示唯一面）。 */
function fontNote(page: Page): Locator {
  return fontsSection(page).locator('.vv-settings-note');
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

/** 代码文件样本规格（目录注入用）。 */
interface TextFileSpec {
  name: string;
  content: string;
  type?: string;
}

/**
 * 目录注入（照 b-markdown-html-docs-helpers.ts 通道：File + webkitRelativePath 经
 * __vvOpenDirImpl 进入同一 openDirectoryViaInput 管线；chromium 桌面视口无需抽屉适配）。
 */
async function injectDir(page: Page, files: TextFileSpec[]): Promise<void> {
  const payloads = files.map((f) => ({
    name: f.name,
    type: f.type ?? 'text/plain',
    b64: Buffer.from(f.content, 'utf-8').toString('base64')
  }));
  await page.goto('/');
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((ps) => {
    const list = ps.map(({ name, type, b64 }) => {
      const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type });
      // webkitRelativePath 是原型上仅 getter 的访问器，defineProperty 写自有属性遮蔽（与真实 input 一致）
      Object.defineProperty(f, 'webkitRelativePath', { value: `bmd/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(list);
  }, payloads);
}

/** 树行点击打开文件（chromium 桌面视口，无抽屉路径）。 */
async function openTreeFile(page: Page, name: string): Promise<void> {
  await page.locator('.vv-tree-row', { hasText: name }).click();
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

test.describe('b-real-fonts 真实字体生效与来源健康（FNT-21..）', () => {
  // SW 屏蔽：route 拦截外部资源请求时 SW fetch handler 放行的请求不进页面网络栈
  // （b-fonts.spec.ts 同口径）。
  test.use({ serviceWorkers: 'block' });

  // FNT-21：真实 URL 字体全链——添加 RealMono → 生效三证（faces loaded+check /
  // computed fontFamily 首项 / canvas 宽度差）→ reload 后 IDB 恢复仍就绪 → 删除后
  // face 注销、canvas 宽度差回 0、apply 后 style#vv-font 回默认栈。
  test('FNT-21 真实 URL 字体全链：添加 RealMono → 代码槽生效三证 → reload 恢复 → 删除回落', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);
    if (!(await realReachable(PROBE_URL))) {
      test.skip(true, '离线：真实字体源不可达');
    }
    // 预热路由目标 URL（网络异常/429/503 重试一次后仍失败即 skip，避免 route 阶段 502 假红）
    await fetchRealOrSkip(JETBRAINS_WOFF2, 'JetBrains Mono 真实 woff2', 20_000);

    const hits = await routeRealPrefix(page, JETBRAINS_PREFIX);
    await injectDir(page, [
      { name: 'real-font.js', type: 'text/javascript', content: 'const a = 1;\n' }
    ]);
    await openTreeFile(page, 'real-font.js');
    await expect(page.locator('.vv-code-pre .vv-code-line').first()).toBeVisible();

    await openSettings(page);
    await gotoGroup(page, '字体');
    await submitFontUrl(page, JETBRAINS_WOFF2, 'RealMono');
    await expect(fontNote(page)).toContainText('已添加字体「RealMono」', { timeout: 20_000 });
    expect(hits.hits, '页面应经 route 真实请求 woff2 URL').toContain(JETBRAINS_WOFF2);

    // 生效三证之一：document.fonts.load 返回非空 faces 且全 loaded（check 单独可空真）
    await expect
      .poll(() => fontReady(page, 'RealMono').then(isLoaded), { timeout: 15_000 })
      .toBe(true);
    expect(await fontCheck(page, 'RealMono', 'AaBbYyZz0123')).toBe(true);
    // 生效三证之二：canvas 同串在真实字体 vs 同回退锚（sans-serif）宽度不等
    expect(
      await widthDiff(page, 'RealMono', 'sans-serif', 'const a = 1;', 16),
      'RealMono 生效后 canvas 宽度应明显区别于 sans-serif'
    ).toBeGreaterThan(0.5);

    // 生效三证之三：选代码槽并应用 → style#vv-font + .vv-code-pre computed fontFamily 首项
    await page.locator('select[aria-label="代码字体族"]').selectOption('RealMono');
    await applySettings(page);
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font: "RealMono",');
    await closeSettings(page);
    await expect
      .poll(() => firstComputedFontFamily(page.locator('.vv-code-pre')))
      .toBe('RealMono');
    expect(
      await widthDiff(page, 'RealMono', 'sans-serif', 'const a = 1;', 16),
      '代码区样式生效后 canvas 宽度差仍应保持'
    ).toBeGreaterThan(0.5);

    // reload：IDB 恢复字体仍 ready（无需重开文件）
    await page.reload();
    await expect
      .poll(() => fontReady(page, 'RealMono').then(isLoaded), { timeout: 20_000 })
      .toBe(true);

    // 删除（dialog accept）→ face 注销 → apply 后槽位回默认栈、canvas 宽度差回 0
    await openSettings(page);
    await gotoGroup(page, '字体');
    page.on('dialog', (d) => void d.accept());
    await page.locator('button[aria-label="删除网络字体 RealMono"]').click();
    await expect(fontNote(page)).toContainText('已删除「RealMono」', { timeout: 20_000 });
    await expect
      .poll(() => facesOf(page, 'RealMono').then((faces) => faces.length), { timeout: 15_000 })
      .toBe(0);
    await applySettings(page);
    const css = await fontCss(page);
    expect(css).toContain(`--vv-code-font: ${DEFAULT_CODE_FONT_STACK}`);
    expect(css).not.toContain('"RealMono"');
    expect(
      await widthDiff(page, 'RealMono', 'sans-serif', 'const a = 1;', 16),
      '删除后 RealMono 回退 sans-serif，宽度差应回 0'
    ).toBeLessThan(0.5);
  });

  // FNT-22：真实预设 single 一键添加（JetBrains Mono + Inter 的 jsdelivr 真实 URL）——
  // 必须走真实 URL/字节（不 mock），直接回归 single 型 URL 缺陷；生效三证：faces
  // loaded+check / canvas 宽度差（"Inter", serif vs serif）/ computed fontFamily 首项。
  test('FNT-22 真实预设 single 一键添加（Jsdelivr）：JetBrains Mono + Inter 生效三证', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);
    if (!(await realReachable(PROBE_URL))) {
      test.skip(true, '离线：真实字体源不可达');
    }
    await fetchRealOrSkip(JETBRAINS_WOFF2, 'JetBrains Mono 真实 woff2', 20_000);
    await fetchRealOrSkip(INTER_WOFF2, 'Inter 真实 woff2', 20_000);

    const jbHits = await routeRealPrefix(page, JETBRAINS_PREFIX);
    const interHits = await routeRealPrefix(page, INTER_PREFIX);
    await injectDir(page, [
      { name: 'preset-font.js', type: 'text/javascript', content: 'const a = 1;\n' }
    ]);
    await openTreeFile(page, 'preset-font.js');
    await expect(page.locator('.vv-code-pre .vv-code-line').first()).toBeVisible();

    await openSettings(page);
    await gotoGroup(page, '字体');

    const jbRow = page.locator('.vv-settings-preset-font', { hasText: 'JetBrains Mono' });
    await jbRow.locator('button', { hasText: 'jsdelivr' }).click();
    await expect(fontNote(page)).toContainText('已添加 JetBrains Mono', { timeout: 20_000 });
    expect(jbHits.hits, 'JetBrains Mono 预设应真实请求 jsdelivr woff2').toContain(JETBRAINS_WOFF2);
    await expect
      .poll(() => fontReady(page, 'JetBrains Mono').then(isLoaded), { timeout: 15_000 })
      .toBe(true);

    const interRow = page.locator('.vv-settings-preset-font', { hasText: 'Inter' });
    await interRow.locator('button', { hasText: 'jsdelivr' }).click();
    await expect(fontNote(page)).toContainText('已添加 Inter', { timeout: 20_000 });
    expect(interHits.hits, 'Inter 预设应真实请求 jsdelivr woff2').toContain(INTER_WOFF2);

    const codeSelect = page.locator('select[aria-label="代码字体族"]');
    await expect(codeSelect.locator('option', { hasText: 'Inter（网络）' })).toHaveCount(1);
    await codeSelect.selectOption('Inter');
    await applySettings(page);
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font: "Inter",');
    await closeSettings(page);

    await expect
      .poll(() => fontReady(page, 'Inter').then(isLoaded), { timeout: 15_000 })
      .toBe(true);
    expect(await fontCheck(page, 'Inter', 'AaBbYyZz0123')).toBe(true);
    expect(
      await widthDiff(page, 'Inter', 'serif', 'The quick brown fox 0123456789', 32),
      'Inter 生效后 canvas 宽度应明显区别于 serif'
    ).toBeGreaterThan(0.5);
    await expect
      .poll(() => firstComputedFontFamily(page.locator('.vv-code-pre')))
      .toBe('Inter');
  });

  // FNT-23：真实 CSS 型预设（LXGW WenKai，jsdelivr style.css + @import + 切片）——
  // ready 徽标 + document.fonts.load('16px "LXGW WenKai"','汉字测试') loaded + check true；
  // 拉丁串 canvas 宽度差（CJK 字形等宽，拉丁宽度差才证真实字形字节生效）；UI 字体槽
  // 生效（body computed fontFamily 首项）；reload 后 link 重建 + fontReady 仍真。
  test('FNT-23 真实 CSS 预设（LXGW WenKai）：ready 徽标 + faces loaded/check + 拉丁宽度差 + UI 槽生效 + reload 重建', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(180_000);
    if (!(await realReachable(PROBE_URL))) {
      test.skip(true, '离线：真实字体源不可达');
    }
    await fetchRealOrSkip(LXGW_CSS, 'LXGW WenKai style.css', 20_000);

    const hits = await routeRealPrefix(page, LXGW_PREFIX);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    const lxgwRow = page.locator('.vv-settings-preset-font', { hasText: 'LXGW WenKai' });
    await lxgwRow.locator('button', { hasText: 'jsdelivr' }).click();
    await expect(fontNote(page)).toContainText('已添加在线字体', { timeout: 20_000 });

    const recRow = page
      .locator('.vv-settings-font', {
        has: page.locator('.vv-settings-font-name', { hasText: /^LXGW WenKai$/ })
      })
      .filter({ has: page.locator('input[type="checkbox"]') });
    await expect(
      recRow.locator('.vv-settings-font-status[data-load-state="ready"]'),
      'css 型载入状态徽标应落 ready（已载入）'
    ).toBeVisible({ timeout: 30_000 });
    expect(hits.hits.some((u) => u === LXGW_CSS), '应真实请求 LXGW style.css').toBe(true);

    // faces loaded + check true（'汉字测试' 触发匹配切片加载）
    await expect
      .poll(() => fontReady(page, 'LXGW WenKai', '汉字测试').then(isLoaded), { timeout: 30_000 })
      .toBe(true);
    expect(await fontCheck(page, 'LXGW WenKai', '汉字测试')).toBe(true);

    // 拉丁串宽度差（CJK 全角等宽不可证，拉丁宽度差才证明真实字形字节生效）
    expect(
      await widthDiff(page, 'LXGW WenKai', 'sans-serif', 'The quick brown fox 0123456789', 48),
      'LXGW WenKai 生效后拉丁串 canvas 宽度应明显区别于 sans-serif'
    ).toBeGreaterThan(0.5);

    // 选界面字体族 → apply → body computed fontFamily 首项
    await page.locator('select[aria-label="界面字体族"]').selectOption('LXGW WenKai');
    await applySettings(page);
    await expect.poll(() => fontCss(page)).toContain('--vv-ui-font: "LXGW WenKai",');
    await closeSettings(page);
    await expect
      .poll(() => firstComputedFontFamily(page.locator('body')))
      .toBe('LXGW WenKai');

    // reload：link 重建 + fontReady('LXGW WenKai','汉字测试') 仍真
    await page.reload();
    await expect(page.locator(`head link[href="${LXGW_CSS}"]`)).toHaveCount(1, {
      timeout: 30_000
    });
    await expect
      .poll(() => fontReady(page, 'LXGW WenKai', '汉字测试').then(isLoaded), { timeout: 30_000 })
      .toBe(true);
  });

  // FNT-24：真实字节本地上传通道——Node 侧 fetchReal 取回真实 woff2 字节，经
  // setInputFiles 上送完整上传管线 → 生效三证（faces loaded+check / canvas 宽度差 /
  // 样张字体）+ reload 后仍就绪。
  test('FNT-24 真实字节本地上传：setInputFiles 上传 RealUpload → 生效三证 → reload 仍就绪', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);
    if (!(await realReachable(PROBE_URL))) {
      test.skip(true, '离线：真实字体源不可达');
    }

    const res = await fetchRealOrSkip(FIRA_WOFF2, 'Fira Code 真实 woff2', 20_000);
    expect(res.body.length, 'Fira Code 真实 woff2 字节长度应 > 1000').toBeGreaterThan(1000);

    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    const fileInput = page.locator('input[type="file"][accept=".ttf,.otf,.woff,.woff2"]');
    await fileInput.setInputFiles({
      name: 'RealUpload.woff2',
      mimeType: 'font/woff2',
      buffer: res.body
    });
    await expect(fontNote(page)).toContainText('已添加字体「RealUpload」', { timeout: 20_000 });

    await expect
      .poll(() => fontReady(page, 'RealUpload').then(isLoaded), { timeout: 15_000 })
      .toBe(true);
    expect(await fontCheck(page, 'RealUpload', 'AaBbYyZz0123')).toBe(true);
    expect(
      await widthDiff(page, 'RealUpload', 'sans-serif', 'const a = 1;', 16),
      'RealUpload 生效后 canvas 宽度应明显区别于 sans-serif'
    ).toBeGreaterThan(0.5);

    await page.reload();
    await expect
      .poll(() => fontReady(page, 'RealUpload').then(isLoaded), { timeout: 20_000 })
      .toBe(true);
  });

  // FNT-26：真实字体 × 代码字号 16 × 行高 24 × 行映射——用 FNT-21 方式添加真实字体
  // 并选代码槽；字号 16 回车 → 应用 → 打开 301 行文件：行盒 24px、computed fontFamily
  // 首项 "RealMono"、j 滚动恰一格 24px、顶行 data-line=1；reload（injectDir goto）后
  // 字体/字号/行高保持且字体仍就绪。
  test('FNT-26 真实字体 × 字号 16 × 行高 24 × 行映射：RealMono 生效 + j 步长 + 顶行 data-line=1', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);
    if (!(await realReachable(PROBE_URL))) {
      test.skip(true, '离线：真实字体源不可达');
    }
    await fetchRealOrSkip(JETBRAINS_WOFF2, 'JetBrains Mono 真实 woff2', 20_000);

    await routeRealPrefix(page, JETBRAINS_PREFIX);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    await submitFontUrl(page, JETBRAINS_WOFF2, 'RealMono');
    await expect(fontNote(page)).toContainText('已添加字体「RealMono」', { timeout: 20_000 });
    await expect
      .poll(() => fontReady(page, 'RealMono').then(isLoaded), { timeout: 15_000 })
      .toBe(true);
    await page.locator('select[aria-label="代码字体族"]').selectOption('RealMono');
    await commitCodeSize(page, '16');
    await applySettings(page);
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font-size: 16px');
    await expect.poll(() => fontCss(page)).toContain('--vv-code-line-height: 24px');
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font: "RealMono",');
    await closeSettings(page);

    // 打开 301 行文件（injectDir 走一次页面重载：字体/字号/行高均须自 IDB/localStorage 恢复）
    await injectDir(page, [
      { name: 'long-code.js', type: 'text/javascript', content: LONG_CODE }
    ]);
    await openTreeFile(page, 'long-code.js');
    const pre = page.locator('.vv-code-pre');
    await expect(pre.locator('.vv-code-line').first()).toBeVisible();
    await expect
      .poll(() => fontReady(page, 'RealMono').then(isLoaded), { timeout: 20_000 })
      .toBe(true);
    expect(
      await widthDiff(page, 'RealMono', 'sans-serif', 'const a = 1;', 16),
      'reload 后 RealMono 仍生效（宽度差保持）'
    ).toBeGreaterThan(0.5);

    const rowHeight = () =>
      pre
        .locator('.vv-code-line')
        .first()
        .boundingBox()
        .then((b) => b?.height);
    await expect.poll(rowHeight).toBe(24);
    await expect
      .poll(() => firstComputedFontFamily(pre))
      .toBe('RealMono');

    // 行点击映射：点击代码区聚焦，j 恰滚一格 24px；可视区顶行 data-line=1
    await pre.click({ position: { x: 40, y: 40 } });
    await page.keyboard.press('j');
    await expect.poll(() => pre.evaluate((el) => el.scrollTop)).toBe(24);
    const topLine = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.vv-code-pre');
      if (!el) return null;
      const top = el.getBoundingClientRect().top;
      for (const row of el.querySelectorAll<HTMLElement>('.vv-code-line')) {
        const r = row.getBoundingClientRect();
        if (r.top >= top - 1 && r.top < top + r.height) return row.dataset.line ?? null;
      }
      return null;
    });
    expect(topLine).toBe('1');
  });

  // FNT-25：真实字体来源健康检查——逐条 fetchRealOrSkip 7 个预设的全部 17 个源 URL
  // （css 型 3 族 ×3 源 + single 型 4 族 ×2 源；jsdelivr / unpkg / npmmirror 三源），
  // 断言 200 且 content-type 为字体/CSS，woff2 字节长度 > 1000。把「源 URL 漂移」
  // （如 single 型缺 @ 版本段 404）变成确定性红灯；网络异常/429/503 重试一次后
  // 仍失败则 skip（非 200/404 照常红灯）。
  test('FNT-25: 字体预设 7 族 17 源真实可达与内容类型正确（真网，skipIf offline）', async ({}, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);

    const probeUrl = 'https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/package.json';
    if (!(await realReachable(probeUrl))) {
      test.skip(true, '离线：真实字体源不可达');
    }

    // 对 FONT_PRESETS 全部预设的全部 sources 逐条抓取（7 族：css 型 3 族 ×3 源 +
    // single 型 4 族 ×2 源 = 17 条源）
    const sources = FONT_PRESETS.flatMap((preset) =>
      preset.sources.map((source) => ({
        family: preset.family,
        kind: preset.kind,
        label: source.label,
        url: source.url
      }))
    );
    expect(sources.length, 'FONT_PRESETS 源清单不得为空').toBeGreaterThan(0);

    for (const source of sources) {
      const res = await fetchRealOrSkip(source.url, `${source.family} ${source.label}`, 20_000);
      const tag = `${source.family} ${source.label} ${source.url}`;
      const contentType = (res.headers['content-type'] ?? '').toLowerCase();
      if (source.url.endsWith('.woff2')) {
        expect(contentType, `${tag} content-type 应为字体形态`).toContain('font');
        expect(res.body.length, `${tag} woff2 字节长度应 > 1000`).toBeGreaterThan(1000);
      } else {
        expect(source.url.endsWith('.css'), `${tag} 非 woff2 源应为 .css`).toBe(true);
        expect(contentType, `${tag} content-type 应为 CSS 形态`).toContain('css');
      }
    }
  });
});
