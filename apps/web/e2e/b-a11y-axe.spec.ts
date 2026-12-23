import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { openDirText, openFile, tabNamed, waitAppMounted } from './helpers';
import { applySettings, closeSettings, gotoGroup, openSettings, SETTINGS_ROOT } from './settings-center';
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
 * 设置中心「Markdown」组（spec D 新增节态，A11Y-11）/
 * 设置中心「关于」组（A11Y-14：含构建信息块三外链，aria 可见文字包含关系由 axe 裁决）/
 * 设置中心剩余九组（A11Y-15：字体/代码视图/图表/打开方式/布局/搜索与排除/自动刷新/
 * 计算/存储与数据——A11Y-04/09/10/11/14 已覆盖外观/语言与辅助功能/网络资源/
 * Markdown/关于，补全后设置中心十四组全部经 wcag2a+wcag21a 扫描）/
 * QuickOpen / 目录管理 / 全局搜索 / TabBarMenu 融合菜单展开 /
 * 文件树 + 展开的错误详情（A11Y-12：源级错误常驻面——徽标 + 行内详情块）/
 * 文件树 + 节点级展开失败详情（A11Y-13：L8 节点级常驻面——徽标 + 行内详情块，
 * 2026-11-29 Task 18 同法增态）。
 *
 * AA 档扩展（2026-12-23 T-A11Y3，残余收口批）：A 档（wcag2a+wcag21a）之外把
 * **color-contrast（wcag2aa）** 与**动态弹层态**、**en/dark 全扫**纳入本域：
 * - A11Y-16 设置中心十四组 × 亮/暗双模式 AA 对比度扫描（零违规；首捕真缺陷
 *   ——存储禁用行行级 opacity .5 把 muted 文本混底到亮 2.04:1 / 暗 2.43:1
 *   （最差 2.04:1），产品修复 3029a810 后本用例为回归锚）；
 * - A11Y-17 动态弹层态（脏态关闭确认/存储清除确认/导入确认含警告/导入错误
 *   alertdialog/主题导入失败 note/JSON 校验错误态）A 档 + AA 对比度双扫描
 *   （亮全态 + 暗三代表态）；
 * - A11Y-18 en locale（设置中心 + 清除确认弹层）与 dark 模式（壳层 + 设置中心）
 *   A 档全扫。
 * 双 project（桌面 + mobile 375×667）各跑一遍：抽屉/触屏形态若引出额外违规，
 * 按 D9 真修；确属移动形态固有且桌面已覆盖的，允许用例级 test.skip 限定
 * project 并注明理由（用例级取舍，不是规则豁免）。
 */

/** 全页 axe 扫描（wcag2a+wcag21a），违规清空断言——失败信息内联违规清单便于定位；
 * context 标明扫描态/组名（多组循环用例定位违规归属） */
async function expectNoAxeViolations(page: Page, context = ''): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze();
  const detail = JSON.stringify(
    results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
    }))
  );
  expect(results.violations, context === '' ? detail : `${context}: ${detail}`).toEqual([]);
}

/**
 * AA 对比度扫描（color-contrast 单规则；wcag2aa/wcag21aa 的其余规则——如
 * target-size——不在本域承诺面，§4 口径「对比度由对比度机检承接」的 e2e 端）。
 * 违规必须真修产品（T-A11Y3 首捕：StorageSection 禁用行 opacity 混底），不允许
 * AxeBuilder.exclude/withRules 豁免。
 */
async function expectNoContrastViolations(page: Page, context: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  const detail = JSON.stringify(
    results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
    }))
  );
  expect(results.violations, `${context}: ${detail}`).toEqual([]);
}

/** 设置中心左导航按 data-gid 切组（组名随 locale 变、id 不变；A11Y-16/18 用）。 */
async function gotoGroupById(page: Page, gid: string): Promise<void> {
  await page.locator(`.vv-sc-navitem[data-gid="${gid}"]`).click();
  await expect(page.locator('.vv-sc-navitem.active')).toHaveAttribute('data-gid', gid);
}

/** 十四组 data-gid 全集（A11Y-16 扫描面；与 SETTINGS_GROUP_IDS 同源手工清单）。 */
const ALL_GROUP_GIDS = [
  'appearance',
  'languageA11y',
  'fonts',
  'code',
  'diagrams',
  'renderers',
  'markdown',
  'layout',
  'search',
  'autorefresh',
  'compute',
  'storage',
  'cdn',
  'about'
] as const;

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

/** A11Y-13 直连挂载的显示名（节点级用例独立标签——不与 A11Y-12 源级标签互串）。 */
const NODE_MOUNT_LABEL = 'axe 节点桶';

/** 根目录 ListObjectsV2 响应（1 文件 + 1 子目录；delimiter=/ 语义）。 */
const S3_LIST_XML =
  '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
  '<Contents><Key>a.txt</Key><Size>19</Size></Contents>' +
  '<CommonPrefixes><Prefix>sub/</Prefix></CommonPrefixes>' +
  '</ListBucketResult>';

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

/** S3 mock：根 list 恒 200 + 子目录（prefix=sub/）list 恒 500（A11Y-13 节点级
 *  失败装置——prefix 分流，b-mounts-direct-stores.spec.ts MMX-06:844 先例的
 *  本文件内独立副本）。 */
async function mockS3RootOkSubFail(page: Page): Promise<void> {
  await page.route(
    (url) => url.port === String(MOCK_PORT),
    (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        return void route.fulfill({ status: 200, headers: CORS_HEADERS, body: '' });
      }
      if (req.url().includes('list-type=2')) {
        const prefix = new URL(req.url()).searchParams.get('prefix') ?? '';
        if (prefix === 'sub/') {
          return void route.fulfill({
            status: 500,
            headers: { ...CORS_HEADERS, 'content-type': 'application/xml' },
            body: 'boom'
          });
        }
        return void route.fulfill({
          status: 200,
          headers: { ...CORS_HEADERS, 'content-type': 'application/xml' },
          body: S3_LIST_XML
        });
      }
      return void route.fulfill({ status: 200, headers: CORS_HEADERS, body: '' });
    }
  );
}

/** 目录管理面板打开（融合菜单 → 目录管理）。 */
async function openMountsPanel(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator(MENU_POP).getByRole('button', { name: /目录管理|Mounts/ }).click();
  await expect(page.locator('.vv-mounts-manager')).toBeVisible();
}

/** 建一条直连 S3 挂载（label 可参——A11Y-12 源级 / A11Y-13 节点级各用其名）。 */
async function createFailingMount(page: Page, label = MOUNT_LABEL): Promise<void> {
  await openMountsPanel(page);
  await page.getByRole('button', { name: '＋ 新增挂载' }).click();
  await page.locator('#vv-mm-backend').selectOption('s3');
  await page.locator('#vv-mm-label').fill(label);
  await page.locator('#vv-mm-endpoint').fill(`http://127.0.0.1:${MOCK_PORT}`);
  await page.locator('#vv-mm-bucket').fill('bkt');
  await page.locator('#vv-mm-username').fill('AK');
  await page.locator('#vv-mm-secret').fill('SK');
  await page.locator('.vv-mm-form').getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.vv-mm-form')).toHaveCount(0);
  await expect(page.locator('.vv-mm-item', { hasText: label })).toBeVisible();
}

/** 把直连挂载「打开」进文件树（→ 树源行出现；清单请求走 mock → 失败 → 徽标）。 */
async function openMountInTree(page: Page, label = MOUNT_LABEL): Promise<void> {
  await page
    .locator('.vv-mm-item', { hasText: label })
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

/** 文件树行定位（.vv-tree-name 精确名——A11Y-13 装置；b-source-error-surface
 *  同名装置的本文件内独立副本）。 */
function treeRow(page: Page, name: string) {
  const exact = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return page.locator('.vv-tree-row').filter({ has: page.locator('.vv-tree-name', { hasText: exact }) });
}

/** 该树行行内的节点错误徽标数（页内取数；-1 = 行不在场——同上防恒真口径）。 */
async function nodeBadgeCountInRow(page: Page, name: string): Promise<number> {
  return page.evaluate((lbl) => {
    const rows = Array.from(document.querySelectorAll('.vv-tree-row'));
    const row = rows.find((r) =>
      Array.from(r.querySelectorAll('.vv-tree-name')).some((n) => (n.textContent ?? '').trim() === lbl)
    );
    if (row === undefined) return -1;
    return row.parentElement?.querySelectorAll('.vv-tree-node-badge').length ?? 0;
  }, name);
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

  test('A11Y-14 设置中心「关于」组（A11Y-09/10/11 同法的组态扩展位；构建信息块三外链在此组）', async ({
    page
  }) => {
    await page.goto('/');
    await waitAppMounted(page);
    await openSettings(page);
    // 「关于」组此前从未被 axe 扫过（A11Y-04 只扫默认激活组「外观」；A11Y-09/10/11 分别
    // 切「语言与辅助功能」「网络资源」「Markdown」）。本组含**构建信息块**的三个外链
    // （commit 页 / release 页 / tree 页），其 aria-label 的**可见文字包含关系**由 axe
    // label-content-name-mismatch（wcag21a 档，在本文件扫描规则集内）裁决——此前只有
    // e2e 的正则代验（/abc1234/、/（源码）/），未由 axe 本身裁决。
    await gotoGroup(page, '关于');
    await expect(page.locator('.vv-sc-section').first()).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('A11Y-15 设置中心剩余九组（字体/代码视图/图表/打开方式/布局/搜索与排除/自动刷新/计算/存储与数据）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    // 已扫覆盖：A11Y-04 默认「外观」、A11Y-09 语言与辅助功能、A11Y-10 网络资源、
    // A11Y-11 Markdown、A11Y-14 关于——差集即以下九组。守恒：SETTINGS_GROUP_IDS
    // 十四组（appearance/languageA11y/fonts/code/diagrams/renderers/markdown/layout/
    // search/autorefresh/compute/storage/cdn/about）= 已扫 5 + 本用例 9；新增分组时
    // 须同步本清单或补独立扫描态。
    const remainingGroups = ['字体', '代码视图', '图表', '打开方式', '布局', '搜索与排除', '自动刷新', '计算', '存储与数据'];
    await page.goto('/');
    await waitAppMounted(page);
    await openSettings(page);
    for (const label of remainingGroups) {
      await gotoGroup(page, label);
      // 激活项确已切到目标组（点空/未生效时后续扫描会错扫上一组）
      await expect(page.locator('.vv-sc-navitem.active')).toHaveText(label);
      const section = page.locator('.vv-sc-section').first();
      await expect(section, `设置组「${label}」节区应可见`).toBeVisible();
      // 正扫防空：组内容非空（空节点集上 axe 零违规是恒真假象）
      await expect
        .poll(async () => ((await section.textContent()) ?? '').trim().length, {
          timeout: 5_000,
          message: `设置组「${label}」节内容非空（防空扫）`
        })
        .toBeGreaterThan(0);
      await expectNoAxeViolations(page, `设置中心「${label}」组`);
    }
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

  test('A11Y-13 文件树 + 节点级展开失败详情（L8 节点级常驻错误面）', async ({ page }) => {
    test.setTimeout(60_000);
    // 失败装置（不新造）：直连 S3 根可列 + 子目录（prefix=sub/）恒 500 → 节点行
    // 错误徽标 → 点开行内详情块（扫描态：文件树 + 节点行徽标 + 展开的详情块）
    await mockS3RootOkSubFail(page);
    await waitAppMounted(page);

    await createFailingMount(page, NODE_MOUNT_LABEL);
    await openMountInTree(page, NODE_MOUNT_LABEL);

    // 正向基线先立：根清单成功（sub 行在——排除「树未列出」的恒真假象）
    const drawer0 = await openDrawerIfNarrow(page);
    await expect(treeRow(page, 'sub')).toBeVisible({ timeout: 20_000 });
    await closeDrawerIfOpened(page, drawer0);

    // 展开子目录 → 500 → 节点行徽标在场
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'sub').click();
    await expect.poll(() => nodeBadgeCountInRow(page, 'sub'), { timeout: 20_000 }).toBe(1);

    // 点徽标 → 行内详情块展开（详情在扫描面内：可见 + 含原始错误文案）
    const badge = page.locator('.vv-tree-node-badge');
    await badge.click();
    const detail = page.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(detail).toContainText('HTTP 500');
    // 徽标可读名称（aria-label 走 t()，a11y 基线 A6）+ 展开态关系（aria-expanded）
    await expect(badge).toHaveAttribute('aria-label', new RegExp('sub'));
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    // 双 project 同面：抽屉关回 → 扫描面 = 文件树 + 节点徽标 + 展开的详情块
    await closeDrawerIfOpened(page, drawer);

    await expectNoAxeViolations(page);
  });

  // ---------- AA 档扩展（T-A11Y3）：对比度 / 动态弹层 / en/dark ----------

  test('A11Y-16 设置中心十四组 × 亮/暗 AA 对比度扫描（零违规；存储禁用行混底缺陷回归锚）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    await page.goto('/');
    await waitAppMounted(page);
    await openSettings(page);

    for (const mode of ['light', 'dark'] as const) {
      // 亮暗切换走外观组控件（组切换会使 select 卸载——每轮先回外观组再选模式）
      await gotoGroupById(page, 'appearance');
      await page.getByLabel('亮暗模式').selectOption(mode);
      await applySettings(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
      for (const gid of ALL_GROUP_GIDS) {
        await gotoGroupById(page, gid);
        // 正扫防空：组内容非空（A11Y-15 同口径——空节点集上零违规是恒真假象）
        const section = page.locator('.vv-sc-section').first();
        await expect(section, `设置组「${gid}」节区应可见`).toBeVisible();
        await expect
          .poll(async () => ((await section.textContent()) ?? '').trim().length, {
            timeout: 5_000,
            message: `设置组「${gid}」节内容非空（防空扫）`
          })
          .toBeGreaterThan(0);
        await expectNoContrastViolations(page, `AA 对比度 ${mode}「${gid}」组`);
      }
    }

    // 缺陷回归锚（3029a810）：禁用挂载行不再靠行级 opacity 弱化文本——行元素
    // computed opacity 恒 1（否则 muted 文本混底必掉 AA，本用例首段扫描即红）
    await gotoGroupById(page, 'storage');
    const disabledCat = page.locator('.vv-storage-cat.vv-storage-cat-disabled');
    await expect(disabledCat).toBeVisible();
    await expect(disabledCat.locator('.vv-storage-catdesc')).toBeVisible();
    expect(
      await disabledCat.evaluate((el) => getComputedStyle(el).opacity),
      '禁用挂载行行级 opacity 应为 1（文本弱化已改 token，不靠混底）'
    ).toBe('1');
  });

  test('A11Y-17 动态弹层态扫描：确认/清除/导入（警告+错误）/主题导入失败 note/JSON 错误（A 档+AA，亮全态+暗三代表态）', async ({
    page
  }) => {
    test.setTimeout(180_000);

    /** A 档 + AA 双扫描（动态态一次到位；context 供失败定位） */
    const scanState = async (context: string): Promise<void> => {
      const a = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze();
      const b = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      const detail = JSON.stringify(
        [...a.violations, ...b.violations].map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
        }))
      );
      expect(detail, context).toBe('[]');
    };

    const seedOverlays = async (): Promise<void> => {
      // ① 脏态关闭确认（内联 alertdialog）
      await page.goto('/');
      await waitAppMounted(page);
      await openSettings(page);
      await gotoGroup(page, '字体');
      const size = page.locator('input[aria-label="界面字号（px）"]');
      await size.fill('20');
      await size.press('Enter');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog', { name: '未应用的修改' })).toBeVisible();
      await scanState('弹层① 脏态关闭确认');
      await page
        .getByRole('alertdialog', { name: '未应用的修改' })
        .getByRole('button', { name: '放弃并关闭' })
        .click();
      await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);

      // ② 存储清除确认 alertdialog
      await openSettings(page);
      await gotoGroup(page, '存储与数据');
      await page
        .locator('.vv-storage-cat', { hasText: '会话快照' })
        .getByRole('button', { name: '清除' })
        .click();
      await expect(page.getByRole('alertdialog', { name: '清除会话快照确认' })).toBeVisible();
      await scanState('弹层② 存储清除确认');
      await page
        .getByRole('alertdialog', { name: '清除会话快照确认' })
        .getByRole('button', { name: '取消' })
        .click();

      // ③ 导入确认对话框（警告形态：高 schemaVersion 注记在场）
      await page.locator('.vv-sc-navactions input[type="file"]').setInputFiles({
        name: 'a11y-future.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({ schemaVersion: 2, exportedAt: 'x', settings: { themeMode: 'dark' } })
        )
      });
      await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
      await expect(page.locator('.vv-settings-warn')).toContainText('schemaVersion 2 > 1');
      await scanState('弹层③ 导入确认（警告）');
      await page.getByRole('button', { name: '取消' }).click();

      // ④ 导入错误 alertdialog（类型违规）
      await page.locator('.vv-sc-navactions input[type="file"]').setInputFiles({
        name: 'a11y-bad.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({ schemaVersion: 1, exportedAt: 'x', settings: { computePolicy: 'nope' } })
        )
      });
      await expect(page.getByRole('alertdialog', { name: '导入设置错误' })).toBeVisible();
      await scanState('弹层④ 导入错误');
      await page
        .getByRole('alertdialog', { name: '导入设置错误' })
        .getByRole('button', { name: '关闭' })
        .click();

      // ⑤ 主题导入失败 note（失败计数 + title 失败清单在场的 note 态）
      await gotoGroup(page, '外观');
      await page.locator('.vv-sc-section input[type="file"][accept=".json,.vsix"]').setInputFiles({
        name: 'neon.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({ name: 'Neon', type: 'neon', colors: { 'editor.background': '#101010' } })
        )
      });
      const note = page.locator('.vv-settings-note');
      await expect(note).toBeVisible();
      await expect(note).toContainText('失败 1 个');
      await scanState('弹层⑤ 主题导入失败 note');

      // ⑥ JSON 视图校验错误态（标红停留 JSON 视图）
      await page.locator('.vv-sc-viewbtn', { hasText: 'JSON' }).click();
      const area = page.locator('textarea[aria-label="设置 JSON"]');
      await area.fill('{"themeMode": ');
      await page.locator('.vv-sc-viewbtn', { hasText: '表单' }).click();
      await expect(page.locator('.vv-sc-jsonerrors')).toBeVisible();
      await scanState('弹层⑥ JSON 校验错误');

      // 收尾：⑥ 的未应用 JSON buffer 使 canApply 真脏（canApply = dirty ||
      // jsonDirtyBuffer !== null）→ Esc 弹确认条，放弃并关闭（jsonDirtyBuffer 随之清）
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog', { name: '未应用的修改' })).toBeVisible();
      await page
        .getByRole('alertdialog', { name: '未应用的修改' })
        .getByRole('button', { name: '放弃并关闭' })
        .click();
      await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    };

    await seedOverlays();

    // 暗色三代表态（②④⑥——alertdialog/警告/note 三类视觉形态各一）
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await waitAppMounted(page);
    await openSettings(page);
    await gotoGroup(page, '存储与数据');
    await page
      .locator('.vv-storage-cat', { hasText: '会话快照' })
      .getByRole('button', { name: '清除' })
      .click();
    await expect(page.getByRole('alertdialog', { name: '清除会话快照确认' })).toBeVisible();
    await scanState('暗·弹层② 存储清除确认');
    await page
      .getByRole('alertdialog', { name: '清除会话快照确认' })
      .getByRole('button', { name: '取消' })
      .click();
    await page.locator('.vv-sc-navactions input[type="file"]').setInputFiles({
      name: 'a11y-bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({ schemaVersion: 1, exportedAt: 'x', settings: { computePolicy: 'nope' } })
      )
    });
    await expect(page.getByRole('alertdialog', { name: '导入设置错误' })).toBeVisible();
    await scanState('暗·弹层④ 导入错误');
    await page
      .getByRole('alertdialog', { name: '导入设置错误' })
      .getByRole('button', { name: '关闭' })
      .click();
    await page.locator('.vv-sc-viewbtn', { hasText: 'JSON' }).click();
    await page.locator('textarea[aria-label="设置 JSON"]').fill('{"themeMode": ');
    await page.locator('.vv-sc-viewbtn', { hasText: '表单' }).click();
    await expect(page.locator('.vv-sc-jsonerrors')).toBeVisible();
    await scanState('暗·弹层⑥ JSON 校验错误');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog', { name: '未应用的修改' })).toBeVisible();
    await page
      .getByRole('alertdialog', { name: '未应用的修改' })
      .getByRole('button', { name: '放弃并关闭' })
      .click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
  });

  test('A11Y-18 en locale 与 dark 模式全扫：设置中心默认组 + 清除确认弹层（en）/ 壳层 + 设置中心（dark）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    await page.goto('/');
    await waitAppMounted(page);

    // ① en locale（UI 管线切语言：语言与辅助功能 → 界面语言 en → 应用 → 重开面板），
    // A 档 + AA 扫设置中心默认组与清除确认弹层（面板 chrome 翻英后的再扫面）
    await openSettings(page);
    await gotoGroup(page, '语言与辅助功能');
    await page.getByLabel('界面语言').selectOption('en');
    await applySettings(page);
    await closeSettings(page);
    await openSettings(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.vv-sc-navitem.active')).toHaveText('Appearance');
    {
      const a = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze();
      const b = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      const detail = JSON.stringify(
        [...a.violations, ...b.violations].map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
        }))
      );
      expect(detail, 'en 设置中心默认组').toBe('[]');
    }
    // 切到含八分类 + 禁用行的存储组再扫（en 文案长度与 zh 不同，换行形态不复用 zh 结论）
    await gotoGroupById(page, 'storage');
    await expect(page.locator('.vv-storage-cat-disabled')).toBeVisible();
    {
      const a = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze();
      const b = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      const detail = JSON.stringify(
        [...a.violations, ...b.violations].map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
        }))
      );
      expect(detail, 'en 存储组').toBe('[]');
    }
    await page
      .locator('.vv-storage-cat', { hasText: 'Session snapshots' })
      .getByRole('button', { name: 'Purge' })
      .click();
    await expect(page.getByRole('alertdialog', { name: 'Confirm Purge session snapshots' })).toBeVisible();
    {
      const a = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze();
      const b = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      const detail = JSON.stringify(
        [...a.violations, ...b.violations].map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary }))
        }))
      );
      expect(detail, 'en 清除确认弹层').toBe('[]');
    }
    await page
      .getByRole('alertdialog', { name: 'Confirm Purge session snapshots' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    await page.keyboard.press('Escape');
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);

    // ② dark 模式全扫：壳层（A11Y-01 空壳的 dark 对应态）+ 设置中心默认组
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await waitAppMounted(page);
    await expectNoAxeViolations(page, 'dark 空壳态');
    await openSettings(page);
    await expect(page.locator('.vv-sc-section').first()).toBeVisible();
    await expectNoAxeViolations(page, 'dark 设置中心');
  });
});
