import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { openDirText, openFile, tabNamed, waitAppMounted } from './helpers';
import { gotoGroup, openSettings } from './settings-center';
import { openMenu, MENU_POP } from './tabbar-menu';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';

/**
 * b-a11y-axe 全页可达性扫描域（A11Y- 域，a11y 重构 spec Task 2）：
 *
 * @axe-core/playwright 全页扫描，规则集 wcag2a + wcag21a（A 档；color-contrast
 * 属 AA 档不在集内，由对比度机检承接），**零 violation 断言**（D9 口径）——
 * 扫出的违规必须真修（改产品），不允许 AxeBuilder.exclude / withRules 豁免。
 * 虚拟滚动区域只扫可视 DOM（axe 对 display:none 天然跳过），面板态扫前均等待
 * 挂载/加载完成（各态打开装置内置 toBeVisible 守卫）。夹具选无外联载荷
 * （markdown 不含图表围栏、code 走 build:e2e 的 CDN 注入面），零网络依赖
 * （axe-core 本地打包，CI 默认套件自动覆盖）。
 *
 * 状态矩阵（≥7 态，设计 §4.3）：空壳 / markdown 样例 / code 语料 / 设置中心 /
 * 设置中心「语言与辅助功能」组（Task 6 补扫，域 C 抽取的 aria 复核面）/
 * 设置中心「网络资源」组（spec C Task 5 新节态，A11Y-09 同法）/
 * QuickOpen / 目录管理 / 全局搜索 / TabBarMenu 融合菜单展开 /
 * 文件树 + 展开的错误详情（A11Y-12：源级错误常驻面——徽标 + 行内详情块）。
 * 双 project（桌面 + mobile 375×667）各跑一遍：抽屉/触屏形态若引出额外违规，
 * 按 D9 真修；确属移动形态固有且桌面已覆盖的，允许用例级 test.skip 限定
 * project 并注明理由（用例级取舍，不是规则豁免）。
 */

/** 全页 axe 扫描（wcag2a+wcag21a），违规清空断言——失败信息内联违规清单便于定位 */
async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze();
  expect(
    results.violations,
    JSON.stringify(
      results.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
      }))
    )
  ).toEqual([]);
}

const MARKDOWN_SAMPLE = [
  '# a11y 探针样例',
  '',
  '一段**普通**段落，含 `inline code` 与列表：',
  '',
  '- 条目一',
  '- 条目二',
  '',
  '> 引用块',
  '',
  '| 列 A | 列 B |',
  '| ---- | ---- |',
  '| 1    | 2    |',
  ''
].join('\n');

const CODE_SAMPLE = [
  'export function add(a: number, b: number): number {',
  '  return a + b;',
  '}',
  '',
  'export const answer = add(40, 2);',
  ''
].join('\n');

// ---------- A11Y-12 装置：源级错误常驻面（直连源清单 500 → 树源行徽标 → 展开详情） ----------

/** 跨源 mock 的 CORS 响应头（页面 origin :4173 → mock 端口为跨域 fetch；SigV4 带
 *  authorization/x-amz-* 头 → 触发预检，OPTIONS 单独放行）。 */
const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,depth,x-amz-content-sha256,x-amz-date,range',
  'access-control-allow-methods': 'GET,POST,DELETE,PROPFIND,OPTIONS',
  'access-control-expose-headers': 'content-range,content-length,etag'
};

/** S3 mock 端口（页内 route 拦截，不起真服务；与仓内既有 mock 端口不撞）。 */
const MOCK_PORT = 9162;

/** 直连挂载的显示名（树源行 label / 徽标 aria-label 的取值）。 */
const MOUNT_LABEL = 'axe 失败桶';

/** S3 mock：清单请求恒 500（源级加载失败 → 树源行错误徽标 + 行内详情块）；
 *  预检 OPTIONS 单独放行。失败装置与源级错误留痕域同源（spec §7.4「失败装置
 *  不新造」），但**本文件内独立副本**——spec 之间不得互相 import。 */
async function mockS3List500(page: Page): Promise<void> {
  await page.route(
    (url) => url.port === String(MOCK_PORT),
    (route) => {
      if (route.request().method() === 'OPTIONS') {
        return void route.fulfill({ status: 200, headers: CORS_HEADERS, body: '' });
      }
      return void route.fulfill({
        status: 500,
        headers: { ...CORS_HEADERS, 'content-type': 'application/xml' },
        body: 'boom'
      });
    }
  );
}

/** 目录管理面板打开（融合菜单 → 目录管理）。 */
async function openMountsPanel(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator(MENU_POP).getByRole('button', { name: /目录管理|Mounts/ }).click();
  await expect(page.locator('.vv-mounts-manager')).toBeVisible();
}

/** 建一条清单恒 500 的直连 S3 挂载（源级失败的失败装置）。 */
async function createFailingMount(page: Page): Promise<void> {
  await openMountsPanel(page);
  await page.getByRole('button', { name: '＋ 新增挂载' }).click();
  await page.locator('#vv-mm-backend').selectOption('s3');
  await page.locator('#vv-mm-label').fill(MOUNT_LABEL);
  await page.locator('#vv-mm-endpoint').fill(`http://127.0.0.1:${MOCK_PORT}`);
  await page.locator('#vv-mm-bucket').fill('bkt');
  await page.locator('#vv-mm-username').fill('AK');
  await page.locator('#vv-mm-secret').fill('SK');
  await page.locator('.vv-mm-form').getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.vv-mm-form')).toHaveCount(0);
  await expect(page.locator('.vv-mm-item', { hasText: MOUNT_LABEL })).toBeVisible();
}

/** 把直连挂载「打开」进文件树（→ 树源行出现；清单请求走 mock → 失败 → 徽标）。 */
async function openMountInTree(page: Page): Promise<void> {
  await page
    .locator('.vv-mm-item', { hasText: MOUNT_LABEL })
    .getByRole('button', { name: '打开', exact: true })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
}

/** 该源行内的错误徽标数（页内取数：移动端树收抽屉，可见性口径不适用；
 *  -1 = 源行不在场——与「源在、零徽标」（0）区分，防零计数断言恒真）。 */
async function badgeCountInSource(page: Page, label: string): Promise<number> {
  return page.evaluate((lbl) => {
    const srcs = Array.from(document.querySelectorAll('.vv-tree-src'));
    const src = srcs.find((s) => (s.textContent ?? '').includes(lbl));
    if (src === undefined) return -1;
    return src.querySelectorAll('.vv-tree-src-badge').length;
  }, label);
}

test.describe('b-a11y-axe 全页可达性扫描（wcag2a+wcag21a 零违规）', () => {
  test('A11Y-01 空壳态', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await expectNoAxeViolations(page);
  });

  test('A11Y-02 打开 markdown 样例', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openDirText(page, 'a11y-md', 'sample.md', MARKDOWN_SAMPLE);
    // openFile 装置含 ≤900px 抽屉断点适配（mobile project 同流）；打开后抽屉已收，
    // axe 扫的是抽屉关态主区
    await openFile(page, 'sample.md');
    await expect(page.locator('.vv-markdown')).toBeVisible({ timeout: 20_000 });
    await expectNoAxeViolations(page);
  });

  test('A11Y-03 打开 code 语料', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openDirText(page, 'a11y-code', 'sample.ts', CODE_SAMPLE);
    await openFile(page, 'sample.ts');
    await expect(tabNamed(page, 'sample.ts')).toBeVisible();
    // 内容挂载守卫（对齐 A11Y-02 对 .vv-markdown 的口径）：防虚拟滚动未挂载时
    // axe 扫到空主区而静默弱化
    await expect(page.locator('.vv-code-pre')).toBeVisible({ timeout: 20_000 });
    await expectNoAxeViolations(page);
  });

  test('A11Y-04 设置中心', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openSettings(page);
    await expectNoAxeViolations(page);
  });

  test('A11Y-09 设置中心「语言与辅助功能」组（Task 3 披露的 gotoGroup 扩展位，域 C 抽取后 aria 复扫）', async ({
    page
  }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openSettings(page);
    // A11Y-04 只扫默认激活组「外观」；本用例切到 i18n 基建新节（Task 3 披露项），
    // 并覆盖域 C 全部 11 节抽取后的左导航组名 aria（组名 init 期 t()）与新节控件
    await gotoGroup(page, '语言与辅助功能');
    await expect(page.locator('.vv-sc-section').first()).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-10 设置中心「网络资源」组（spec C Task 3 新节——A11Y-09 同法的组态扩展位）', async ({
    page
  }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openSettings(page);
    await gotoGroup(page, '网络资源');
    await expect(page.locator('.vv-sc-section').first()).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-11 设置中心「Markdown」组（spec D 新增节——A11Y-09/10 同法的组态扩展位）', async ({
    page
  }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openSettings(page);
    // spec D 新增「Markdown」组（外链图片三档 + 白名单 chip 编辑），此前无 axe 扫描态
    // （评审 minor：仓内有「每个新增设置组各补一态」的先例）
    await gotoGroup(page, 'Markdown');
    await expect(page.locator('.vv-sc-section').first()).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-05 QuickOpen 开启', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await page.keyboard.press('Control+p');
    await expect(page.locator('.vv-quickopen')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-06 目录管理面板', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openMenu(page);
    await page.locator(MENU_POP).getByRole('button', { name: /目录管理|Mounts/ }).click();
    await expect(page.locator('.vv-mounts-manager')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-07 全局搜索面板', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await page.keyboard.press('Control+Shift+f');
    await expect(page.locator('.vv-gsearch')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-08 TabBarMenu 融合菜单展开', async ({ page }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openMenu(page);
    await expect(page.locator('.vv-tbmenu-pop')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-12 文件树 + 展开的错误详情（源级错误常驻面）', async ({ page }) => {
    test.setTimeout(60_000);
    // 失败装置（不新造）：直连 S3 源清单恒 500 → 树源行错误徽标 → 点开行内详情块
    await mockS3List500(page);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);

    // 正向基线先立：源在 + 徽标在（否则「树未重建」会让后续零计数断言恒真）
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL), { timeout: 20_000 }).toBe(1);

    // 展开详情块（徽标是展开触发钮；移动端树收抽屉 → 开抽屉点击）
    const drawer = await openDrawerIfNarrow(page);
    const badge = page.locator('.vv-tree-src-badge');
    await badge.click();
    const detail = page.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    // 详情块在扫描面内（axe 只跳隐藏元素——可见 + 含原始错误文案即证明在场）
    await expect(detail).toContainText('HTTP 500');
    // 徽标可读名称（aria-label 走 t()，a11y 基线 A6）+ 展开态关系（aria-expanded）
    await expect(badge).toHaveAttribute('aria-label', new RegExp(MOUNT_LABEL));
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    // 双 project 同面：抽屉关回（桌面本就无抽屉）→ 扫描面 = 文件树 + 展开的详情块
    await closeDrawerIfOpened(page, drawer);

    await expectNoAxeViolations(page);
  });
});
