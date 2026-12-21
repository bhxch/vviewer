import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { injectDir, openTreeFile } from './b-markdown-html-docs-helpers';
import { tabNamed, waitAppMounted } from './helpers';
import {
  clearRealCache,
  fetchReal,
  realReachable,
  routeRealPrefix,
  type RealResponse
} from './realResources';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';
import { MENU_POP, TRIGGER, menuOpenUrl } from './tabbar-menu';

/**
 * b-real-resources —— 真实媒体 / URL 源资源 e2e（spec 2026-12-21-e2e-real-resource-coverage
 * §4.5，RRL-01..04）。
 *
 * 口径：
 * - 真实资源全部在运行期按 URL 经 `realResources` helper 抓取（不提交任何二进制）：
 *   Node 侧 `fetchReal` 取真实字节并缓存，`routeRealPrefix` 经 `page.route` 把真实字节
 *   下发给浏览器，贯穿完整产品管线（URL store fetch → 安全派发 → 渲染器）；
 * - 用到 `page.route` 的用例一律 `test.use({ serviceWorkers: 'block' })`（SW 拦截的
 *   请求不进页面路由栈）；真实资源用例仅 chromium project 执行（与视口无关，避免双
 *   project 重复抓取——WTS-01 / TSS 先例）；
 * - 网络不可达 / 上游限流（429/503）→ `test.skip(true, 原因)`；探测只判网络可达
 *   （任何 HTTP 响应都算可达），资源 404 / 布局漂移由断言红灯，不得被 skip 掩盖；
 * - 真实资源先经 `fetchRealOrSkip` 预热缓存（校验 200 且非空）：既让 route 直接下发
 *   已校验字节，也避免上游偶发 429/503 以 502/错误卡假红（TSS `fetchRealOrSkip` 同款）。
 *
 * 场景清单（本文件）：
 * - RRL-01 真实 PNG（raw.githubusercontent 公开图）+ 真实 1 页 PDF（W3C dummy.pdf）经
 *   「打开 URL」源打开：图片 `naturalWidth > 0`、PDF canvas 就位、零错误卡、URL 读取命中
 * - RRL-02 真实 DOCX/XLSX/PPTX/ZIP 经 URL 源打开：先在设置中心「打开方式」组把三格式
 *   默认渲染器设为内建简化渲染器并应用（避开 foreign 桥 CDN 资产），逐个打开后分别落
 *   `.vv-docx` / `.vv-xlsx` / `.vv-pptx` / `.vv-archive`，零错误卡、四 URL 均命中
 * - RRL-03 真实 markdown 外链图片（默认 manual 档）：初始「加载图片」占位在场且零外部
 *   请求 → 点击放行后图片可见、`naturalWidth > 0`、占位清零、无错误卡、路由命中
 * - RRL-04 真实 C 源码（Linux fork.c，text/plain）经 URL 源打开：语言 c、首行/行数与
 *   源一致、高亮 span 就位（ts-* 或 hljs-*，拓扑安全）、无错误卡、路由命中
 */

/** 真实资源 URL（字面钉死——源 URL 漂移须被真实请求/断言抓出）。 */
const PNG_URL = 'https://raw.githubusercontent.com/github/explore/main/topics/rust/rust.png';
const PDF_URL = 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';
const DOCX_URL =
  'https://raw.githubusercontent.com/python-openxml/python-docx/master/tests/test_files/test.docx';
const XLSX_URL =
  'https://raw.githubusercontent.com/pandas-dev/pandas/main/pandas/tests/io/data/excel/test1.xlsx';
const PPTX_URL =
  'https://raw.githubusercontent.com/scanny/python-pptx/master/tests/test_files/test.pptx';
const ZIP_URL = 'https://raw.githubusercontent.com/bhxch/vviewer/main/samples/m4/sample.zip';
const C_SOURCE_URL = 'https://raw.githubusercontent.com/torvalds/linux/v6.10/kernel/fork.c';

/** 真实资源用例仅 chromium project 执行（与视口无关；避免双 project 重复抓取，WTS-01 先例）。 */
function skipNonChromium(testInfo: TestInfo): void {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '真实资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取）'
  );
}

/** 离线探测：网络不可达 → skip（探针只判可达，404/布局漂移仍由后续断言判红）。 */
async function expectOnline(probeUrl: string, label: string): Promise<void> {
  if (!(await realReachable(probeUrl, 10_000))) {
    test.skip(true, `离线：${label} 不可达（探测 ${probeUrl}）`);
  }
}

/**
 * 抓取真实资源并断言 200 且非空：网络异常 → skip；429/503（上游限流/暂不可用）→
 * skip（WTS-01 先例）；其余非 200（含 404）就地断言失败，不被 skip 掩盖。
 */
async function fetchRealOrSkip(url: string, what: string): Promise<RealResponse> {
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
      // 上游瞬时限流/网络抖动：仅清该 URL 缓存条目重试一次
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
  expect(res.body.length, `${what} 响应体不得为空（${url}）`).toBeGreaterThan(0);
  return res;
}

/**
 * 收起仍展开的融合菜单：`menuOpenUrl` 提交后菜单保持开（TabBarMenu submitUrl 语义），
 * 连续经菜单打开多个 URL 前须收合——既恢复 openSubmenu 的「浮层关态」前置，也避免
 * 上一轮子菜单展开态残留。
 */
async function closeMenuIfOpen(page: Page): Promise<void> {
  const pop = page.locator(MENU_POP);
  if ((await pop.count()) === 0) return;
  await page.locator(TRIGGER).click();
  await expect(pop).toHaveCount(0);
}

/** 经融合菜单「打开 → 粘贴 URL」打开 URL 源，并锚定激活 tab 为新 tab（精确名）。 */
async function openUrlTab(page: Page, url: string, name: string): Promise<void> {
  await closeMenuIfOpen(page);
  await menuOpenUrl(page, url);
  await closeMenuIfOpen(page);
  const tab = tabNamed(page, name);
  await expect(tab).toBeVisible({ timeout: 20_000 });
  await expect(tab).toHaveClass(/\bactive\b/);
}

/** 行数口径镜像 buildLineIndex（尾 \n 不产虚行：'a\nb\n' → 2 行、'' → 0 行）。 */
function sourceLineCount(text: string): number {
  if (text === '') return 0;
  const lines = text.split('\n');
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}

test.describe('b-real-resources 真实媒体 / URL 源资源（RRL-01..04）', () => {
  test.use({ serviceWorkers: 'block' });

  test('RRL-01 真实 PNG 与 PDF 经 URL 源打开：图片解码渲染、PDF canvas 就位、零错误卡', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);
    await expectOnline(PNG_URL, 'raw.githubusercontent.com PNG');
    await expectOnline(PDF_URL, 'w3.org PDF');
    // 预热并校验真实字节（不可达/限流 skip；404 等非 200 就地红灯）
    await fetchRealOrSkip(PNG_URL, '真实 PNG');
    await fetchRealOrSkip(PDF_URL, '真实 PDF');

    // 路由注册须先于 page.goto
    const pngHits = await routeRealPrefix(page, PNG_URL);
    const pdfHits = await routeRealPrefix(page, PDF_URL);
    await waitAppMounted(page);

    // ① 真实 PNG：URL 源 → 图片渲染器
    await openUrlTab(page, PNG_URL, 'rust.png');
    const img = page.locator('.vv-image img');
    await expect(img).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(pngHits.hits, '图片 URL 应经真实资源路由读取').toContain(PNG_URL);

    // ② 真实 PDF：URL 源 → PDF 渲染器（canvas 就位）
    await openUrlTab(page, PDF_URL, 'dummy.pdf');
    await expect(page.locator('.vv-pdf')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(pdfHits.hits, 'PDF URL 应经真实资源路由读取').toContain(PDF_URL);
  });

  test('RRL-02 真实 Office 与 ZIP 经 URL 源打开：设默认内建简化渲染器后各落对应容器、零错误卡', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(240_000);
    await expectOnline(DOCX_URL, 'raw.githubusercontent.com DOCX');
    // 预热并校验真实字节（不可达/限流 skip；404 等非 200 就地红灯）
    await fetchRealOrSkip(DOCX_URL, '真实 DOCX');
    await fetchRealOrSkip(XLSX_URL, '真实 XLSX');
    await fetchRealOrSkip(PPTX_URL, '真实 PPTX');
    await fetchRealOrSkip(ZIP_URL, '真实 ZIP');

    // 路由注册须先于 page.goto
    const docxHits = await routeRealPrefix(page, DOCX_URL);
    const xlsxHits = await routeRealPrefix(page, XLSX_URL);
    const pptxHits = await routeRealPrefix(page, PPTX_URL);
    const zipHits = await routeRealPrefix(page, ZIP_URL);
    await waitAppMounted(page);

    // 打开前先在设置中心「打开方式」组把三格式默认渲染器设为内建简化渲染器并应用
    // （默认 foreign 桥需 CDN 资产，离线环境会挂起；b-user-feedback UFB-06 先例）
    await openSettings(page);
    await gotoGroup(page, '打开方式');
    await page
      .getByRole('combobox', { name: '.docx 默认渲染器' })
      .selectOption({ label: 'Word 文档（简化视图）' });
    await page
      .getByRole('combobox', { name: '.xlsx 默认渲染器' })
      .selectOption({ label: 'Excel 表格（简化视图）' });
    await page
      .getByRole('combobox', { name: '.pptx 默认渲染器' })
      .selectOption({ label: 'PowerPoint（文本提纲）' });
    await applySettings(page);
    await closeSettings(page);

    // ① DOCX → .vv-docx
    await openUrlTab(page, DOCX_URL, 'test.docx');
    await expect(page.locator('.vv-docx')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(docxHits.hits, 'DOCX URL 应经真实资源路由读取').toContain(DOCX_URL);

    // ② XLSX → .vv-xlsx
    await openUrlTab(page, XLSX_URL, 'test1.xlsx');
    await expect(page.locator('.vv-xlsx')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(xlsxHits.hits, 'XLSX URL 应经真实资源路由读取').toContain(XLSX_URL);

    // ③ PPTX → .vv-pptx
    await openUrlTab(page, PPTX_URL, 'test.pptx');
    await expect(page.locator('.vv-pptx')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(pptxHits.hits, 'PPTX URL 应经真实资源路由读取').toContain(PPTX_URL);

    // ④ ZIP → .vv-archive 条目树
    await openUrlTab(page, ZIP_URL, 'sample.zip');
    const archive = page.locator('.vv-archive');
    await expect(archive).toBeVisible({ timeout: 30_000 });
    await expect(archive.locator('.vv-tree-row', { hasText: 'hello.txt' })).toBeVisible({
      timeout: 30_000
    });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(zipHits.hits, 'ZIP URL 应经真实资源路由读取').toContain(ZIP_URL);
  });

  test('RRL-03 真实 markdown 外链图片：默认 manual 档占位零真实请求 → 点击放行后自然尺寸就位', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(90_000);
    await expectOnline(PNG_URL, 'raw.githubusercontent.com PNG');
    await fetchRealOrSkip(PNG_URL, '真实 PNG');

    // 路由注册须先于 injectDir 内的 page.goto('/')
    const { hits } = await routeRealPrefix(page, PNG_URL);
    await injectDir(page, [{ name: 'rrl03-ext.md', content: `![r](${PNG_URL})\n` }]);
    await openTreeFile(page, 'rrl03-ext.md');

    const md = page.locator('.vv-markdown');
    const btn = md.locator('.md-ext-media-load');
    await expect(btn).toBeVisible({ timeout: 20_000 });
    await expect(btn).toHaveText('加载图片');
    await expect(md.locator('.md-ext-media')).toHaveCount(1);
    // 放行前零真实请求（静置一小段防延迟抢跑；sanitize 已迁走 src）
    await page.waitForTimeout(300);
    expect(hits, '放行前不得请求外链图片字节').toEqual([]);

    // 点击放行：src 回填 → 浏览器按真实 URL 拉取（经 helper 路由下发真实 PNG 字节）
    await btn.click();
    const img = md.locator(`img[src="${PNG_URL}"]`);
    await expect(img).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(hits, '点击放行后应真实经路由读取 PNG').toContain(PNG_URL);
  });

  test('RRL-04 真实 C 源码经 URL 源打开：语言 c、首行/行数与源一致、高亮 span 就位、无错误卡', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);
    await expectOnline(C_SOURCE_URL, 'raw.githubusercontent.com C 源码');
    const sourceRes = await fetchRealOrSkip(C_SOURCE_URL, '真实 C 源码 fork.c');
    const sourceText = sourceRes.body.toString('utf8');
    const lineCount = sourceLineCount(sourceText);
    const firstLine = (sourceText.split('\n')[0] ?? '').replace(/\r$/, '');
    expect(lineCount, '真实 C 源码行数应大于 0').toBeGreaterThan(0);

    // 路由注册须先于 page.goto
    const { hits } = await routeRealPrefix(page, C_SOURCE_URL);
    await waitAppMounted(page);
    await openUrlTab(page, C_SOURCE_URL, 'fork.c');

    await expect(page.locator('.vv-code-pre')).toBeVisible({ timeout: 30_000 });
    // 首行内容与源逐字符一致（防上一页 DOM 残留假绿）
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

    // 状态栏：语言 c + 行数与源一致（校验「内容与源字节一致」的行数面）
    const statusbar = page.locator('.vv-statusbar');
    await expect(statusbar).toContainText('语言: c', { timeout: 20_000 });
    await expect(statusbar).toContainText(`行: ${lineCount}`, { timeout: 20_000 });

    // 高亮产物（拓扑安全：本地有 c grammar 走 tree-sitter；CI 11 语盘面走 hljs 兜底）
    const highlighted = page.locator(
      '.vv-code-pre span[class^="ts-"], .vv-code-pre span[class^="hljs-"]'
    );
    await expect(highlighted.first()).toBeVisible({ timeout: 30_000 });
    expect(await highlighted.count(), '高亮应产出 ts-* 或 hljs-* span').toBeGreaterThan(0);

    // 代码内容渲染：注释与头文件包含均在场（首屏行内）
    const pre = page.locator('.vv-code-pre');
    await expect(pre).toContainText('/*');
    await expect(pre).toContainText('#include');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(hits, 'C 源码 URL 应经真实资源路由读取').toContain(C_SOURCE_URL);
  });
});
