import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { fetchReal, realReachable, routeRealPrefix } from './realResources';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * b-real-openvsx —— 真实 Open VSX 插件安装/更新/预检 e2e（spec
 * 2026-12-21-e2e-real-resource-coverage §4.2，OVX-06..11）。
 *
 * 口径：
 * - 真实 vsix/元数据在 Node 侧经 `realResources` helper 运行期按 URL 抓取（不提交二进制），
 *   经 `page.route` 下发真实字节走完整产品管线（解析 → 元数据 → manifest 预检 → vsix
 *   下载 → 导入内核 → 应用/更新）；
 * - 用到 `page.route` 的用例一律 `test.use({ serviceWorkers: 'block' })`（SW 拦截的请求
 *   不进页面路由栈）；
 * - 真实资源用例仅 chromium project 执行（避免双 project 重复抓取——WTS-01 先例）；
 * - 网络不可达 → `test.skip(true, 原因)`；资源 404 由用例断言红灯而非被 skip 掩盖
 *   （OVX-11 显式验证真实 404 错误面）。
 *
 * 场景清单（本文件）：
 * - OVX-06 真实颜色主题安装（标识形态）→ 应用 → One Dark Pro 注入并生效
 * - OVX-07 真实图标主题（seti，对象型 src + NLS label）→ 树图标/字体注册/重载/删除
 * - OVX-08 真实多字体图标主题（file-icons）→ 2 主题入库 + 多字体 face + fontId 字族
 * - OVX-09 真实更新闭环：固定 3.20.6 安装 → 检查更新 → 更新到线上最新版、引用 id 不变
 * - OVX-10 真实非主题扩展（prettier）预检拒绝，零 .vsix 请求
 * - OVX-11 真实输入形态：页面 URL 安装 + 不存在扩展真实 HTTP 404 错误面
 */

/** 离线探测 URL（只判网络可达；任何 HTTP 响应即 true）。 */
const PROBE_URL = 'https://open-vsx.org/api/zhuangtongfa/material-theme';

/** 真实 Open VSX 请求前缀（元数据/manifest/vsix 全走 open-vsx.org 域）。 */
const OVX_PREFIX = 'https://open-vsx.org/';

/** 真实资源用例仅 chromium project 执行（与视口无关；避免双 project 重复抓取，WTS-01 先例）。 */
function skipNonChromium(testInfo: TestInfo): void {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '真实 Open VSX 资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取）'
  );
}

/** 公共前置：chromium-only + 离线探测 skip + 注册真实 open-vsx 路由（须在 page.goto 前调用）。 */
async function gateRealOpenVsx(page: Page, testInfo: TestInfo): Promise<void> {
  skipNonChromium(testInfo);
  if (!(await realReachable(PROBE_URL, 8000))) {
    test.skip(true, '离线：open-vsx.org 不可达（真实 Open VSX 资源用例跳过）');
  }
  await routeRealPrefix(page, OVX_PREFIX);
}

/** 正则转义（精确名/版本进正则片段）。 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 开设置中心并切到「外观」组。 */
async function gotoAppearance(page: Page): Promise<void> {
  await openSettings(page);
  await gotoGroup(page, '外观');
}

/** 两处安装行的表单定位（channel: 颜色主题 / 图标主题）。 */
function ovxForm(page: Page, channel: '颜色主题' | '图标主题'): ReturnType<Page['locator']> {
  return page.locator('.vv-settings-ovx').filter({ has: page.getByLabel(`从 Open VSX 安装${channel}`) });
}

/** 已导入主题行（按 theme-name 全等匹配，避免 One Dark Pro 撞 One Dark Pro Flat 等变体）。 */
function themeRow(page: Page, name: string): ReturnType<Page['locator']> {
  return page
    .locator('.vv-settings-theme')
    .filter({ has: page.locator('.vv-settings-theme-name', { hasText: new RegExp(`^${escapeRe(name)}$`) }) });
}

/** 目录注入（b-icon-themes openDir 同构）：webkitRelativePath 首段 = 来源名。 */
async function openDir(page: Page, payloads: { name: string; content: string }[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((payloads) => {
    const files = payloads.map(({ name, content }) => {
      const f = new File([content], name, { type: 'text/plain' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `brovx/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
  }, payloads);
}

/** 树行精确名定位（b-icon-themes 同款：全等匹配防目录前缀子串命中）。 */
function treeRowByName(page: Page, name: string): ReturnType<Page['locator']> {
  return page
    .locator('.vv-tree-row')
    .filter({ has: page.locator('.vv-tree-name', { hasText: new RegExp(`^${escapeRe(name)}$`) }) });
}

/** 真实取 Open VSX 最新版本号（fetchReal 缓存 + 代理；断言不硬编码版本，随上游漂移自愈）。 */
async function liveMaterialThemeVersion(): Promise<string> {
  const res = await fetchReal(PROBE_URL);
  expect(res.status, `真实 Open VSX 元数据 HTTP 状态（${PROBE_URL}）`).toBe(200);
  const meta = JSON.parse(res.body.toString('utf8')) as { version?: unknown };
  expect(typeof meta.version, '真实元数据 version 字段应为字符串').toBe('string');
  const version = meta.version as string;
  expect(version).not.toBe('');
  return version;
}

/** document.fonts 快照（图标 FontFace 注册证据）。 */
function fontFaces(page: Page): Promise<{ family: string; status: string }[]> {
  return page.evaluate(() =>
    [...document.fonts].map((face) => ({ family: face.family, status: face.status }))
  );
}

test.describe('b-real-openvsx 真实 Open VSX 插件安装/更新/预检（OVX-06..11）', () => {
  test.use({ serviceWorkers: 'block' });

  test('OVX-06：真实颜色主题安装（标识形态）→ 应用 → One Dark Pro 注入并生效', async ({
    page
  }, testInfo) => {
    test.setTimeout(120_000);
    await gateRealOpenVsx(page, testInfo);
    const liveVersion = await liveMaterialThemeVersion();

    await page.goto('/');
    await gotoAppearance(page);
    await page.getByLabel('从 Open VSX 安装颜色主题').fill('zhuangtongfa.material-theme');
    await ovxForm(page, '颜色主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 5 个主题', {
      timeout: 120_000
    });
    // 无错误卡：note 的 title 仅在 importErrors 非空时出现
    expect(await page.locator('.vv-settings-note').getAttribute('title')).toBeNull();

    // ODP 包内 5 个主题 JSON 的 name 均为 "One Dark Pro"（行名相同）→ .first() 防 strict 冲突
    const row = themeRow(page, 'One Dark Pro').first();
    await expect(row).toBeVisible();
    await expect(
      row.locator('.vv-settings-theme-src', { hasText: `v${liveVersion}` })
    ).toHaveCount(1);

    // 亮暗槽定态化：主题模式（aria-label「亮暗模式」）切 light，选亮色界面主题
    const modeSel = page.getByLabel('亮暗模式');
    if ((await modeSel.inputValue()) !== 'light') await modeSel.selectOption('light');
    await page.getByLabel('亮色界面主题').selectOption({ label: 'One Dark Pro（暗）' });
    await applySettings(page);
    await closeSettings(page);

    await expect
      .poll(() => page.evaluate(() => document.getElementById('vv-code-theme')?.textContent ?? ''))
      .toContain('--ui-bg: #282c34;');
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe('rgb(40, 44, 52)');
  });

  test('OVX-07：真实图标主题（seti，对象型 src + NLS label）→ 树图标/字体/重载/删除', async ({
    page
  }, testInfo) => {
    test.setTimeout(120_000);
    await gateRealOpenVsx(page, testInfo);

    await page.goto('/');
    await gotoAppearance(page);
    await page.getByLabel('从 Open VSX 安装图标主题').fill('vscode.vscode-theme-seti');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 1 个主题', {
      timeout: 120_000
    });

    // 真实 label 经 package.nls.json 解析：%themeLabel% 不得上屏
    const iconSel = page.getByLabel('图标主题', { exact: true });
    await expect(
      iconSel.locator('option', { hasText: 'Seti (Visual Studio Code)（vsix）' })
    ).toHaveCount(1);
    await expect(iconSel.locator('option', { hasText: '%themeLabel%' })).toHaveCount(0);

    await iconSel.selectOption({ label: 'Seti (Visual Studio Code)（vsix）' });
    await applySettings(page);
    await closeSettings(page);

    await openDir(page, [{ name: 'app.ts', content: 'const a = 1;\n' }]);
    const icon = treeRowByName(page, 'app.ts').locator('.vv-file-icon');
    await expect(icon).toHaveCount(1);
    const glyph = await icon.textContent();
    expect(glyph).not.toBeNull();
    expect(glyph!.length, '树行图标应为单字符字形').toBe(1);
    expect(glyph!.trim().length, '树行图标字形应为非空白字符').toBe(1);

    // 图标 FontFace 注册：family 前缀 vv-iconfont-imported: 且 loaded
    const faces = await fontFaces(page);
    const importedFaces = faces.filter((f) => /^"?vv-iconfont-imported:/.test(f.family));
    expect(importedFaces.length, '应注册导入图标主题 FontFace').toBeGreaterThanOrEqual(1);
    expect(importedFaces.some((f) => f.status === 'loaded'), '至少一个图标 face 应为 loaded').toBe(true);
    const fontFamily = await icon.evaluate((el) => getComputedStyle(el).fontFamily);
    expect(fontFamily).toContain('vv-iconfont-imported:');

    // reload 后设置持久化：重新注入目录，图标仍渲染
    await page.reload();
    await openDir(page, [{ name: 'app.ts', content: 'const a = 1;\n' }]);
    const iconAfter = treeRowByName(page, 'app.ts').locator('.vv-file-icon');
    await expect(iconAfter).toHaveCount(1);
    await expect(iconAfter).toHaveText(glyph!);

    // 删除图标主题（dialog accept → apply）→ 回落 none，树行图标消失
    await gotoAppearance(page);
    const row = themeRow(page, 'Seti (Visual Studio Code)');
    await expect(row).toBeVisible();
    page.once('dialog', (dialog) => void dialog.accept());
    await row.locator('.vv-settings-remove').click();
    await expect(row).toHaveCount(0);
    await applySettings(page);
    await closeSettings(page);
    const treeRow = treeRowByName(page, 'app.ts');
    await expect(treeRow).toBeVisible();
    await expect(treeRow.locator('.vv-file-icon')).toHaveCount(0);
  });

  test('OVX-08：真实多字体图标主题（file-icons）→ 2 主题入库 + 多字体 face + 字族渲染', async ({
    page
  }, testInfo) => {
    test.setTimeout(120_000);
    await gateRealOpenVsx(page, testInfo);

    await page.goto('/');
    await gotoAppearance(page);
    await page.getByLabel('从 Open VSX 安装图标主题').fill('file-icons.file-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 2 个主题', {
      timeout: 120_000
    });

    const iconSel = page.getByLabel('图标主题', { exact: true });
    await expect(iconSel.locator('option', { hasText: 'File Icons（vsix）' })).toHaveCount(1);
    await iconSel.selectOption({ label: 'File Icons（vsix）' });
    await applySettings(page);
    await closeSettings(page);

    await openDir(page, [{ name: 'main.c', content: 'int main(void) { return 0; }\n' }]);
    const icon = treeRowByName(page, 'main.c').locator('.vv-file-icon');
    await expect(icon).toHaveCount(1);
    const glyph = await icon.textContent();
    expect(glyph?.trim().length ?? 0, '.vv-file-icon 文本应非空').toBeGreaterThan(0);

    // 多字体主题：vv-iconfont-imported: 前缀 face 数 ≥ 2（每字体独立字族），至少一个 loaded
    const faces = await fontFaces(page);
    const importedFaces = faces.filter((f) => /^"?vv-iconfont-imported:/.test(f.family));
    expect(importedFaces.length, '多字体主题应注册 ≥ 2 个图标 FontFace').toBeGreaterThanOrEqual(2);
    expect(importedFaces.some((f) => f.status === 'loaded'), '至少一个图标 face 应为 loaded').toBe(true);
    const fontFamily = await icon.evaluate((el) => getComputedStyle(el).fontFamily);
    expect(fontFamily).toMatch(/vv-iconfont-imported:[^"]+(?:-\d+)?/);
  });

  test('OVX-09：真实更新闭环——固定 3.20.6 安装 → 检查更新 → 更新到线上最新版', async ({
    page
  }, testInfo) => {
    test.setTimeout(180_000);
    await gateRealOpenVsx(page, testInfo);
    const liveVersion = await liveMaterialThemeVersion();
    expect(liveVersion, '固定旧版 3.20.6 应落后于线上最新版').not.toBe('3.20.6');

    await page.goto('/');
    await gotoAppearance(page);
    await page.getByLabel('从 Open VSX 安装颜色主题').fill('zhuangtongfa.material-theme@3.20.6');
    await ovxForm(page, '颜色主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 5 个主题', {
      timeout: 120_000
    });

    // ODP 包内 5 个主题 JSON 的 name 均为 "One Dark Pro"（行名/按钮 aria 同名）
    const rows = themeRow(page, 'One Dark Pro');
    await expect(rows).toHaveCount(5);
    const row = rows.first();
    await expect(row.locator('.vv-settings-theme-src', { hasText: 'v3.20.6' })).toHaveCount(1);

    // 槽引用 id 记录（更新前后相等 = 零断链）；亮暗模式定态化（同 OVX-06），
    // 选亮色槽使主题真被引用
    const modeSel = page.getByLabel('亮暗模式');
    if ((await modeSel.inputValue()) !== 'light') await modeSel.selectOption('light');
    const lightSel = page.getByLabel('亮色界面主题');
    await lightSel.selectOption({ label: 'One Dark Pro（暗）' });
    const colorRef = await lightSel.inputValue();

    await row.getByLabel('检查更新主题 One Dark Pro', { exact: true }).click();
    await expect(page.locator('.vv-settings-note')).toHaveText(
      `「One Dark Pro」有更新：3.20.6 → ${liveVersion}`,
      { timeout: 120_000 }
    );
    const updateBtn = row.getByLabel(
      new RegExp(`^更新主题 One Dark Pro 到 ${escapeRe(liveVersion)}$`)
    );
    await expect(updateBtn).toHaveCount(1);
    await updateBtn.click();
    await expect(page.locator('.vv-settings-note')).toHaveText(
      `已更新「One Dark Pro」到 v${liveVersion}`,
      { timeout: 120_000 }
    );
    await expect(
      row.locator('.vv-settings-theme-src', { hasText: `v${liveVersion}` })
    ).toHaveCount(1);
    await expect(
      page.locator('.vv-settings-theme-src', { hasText: `v${liveVersion}` })
    ).toHaveCount(1);
    await expect(
      page.locator('.vv-settings-theme-src', { hasText: 'v3.20.6' })
    ).toHaveCount(4);
    await expect(lightSel).toHaveValue(colorRef);

    await applySettings(page);
    await closeSettings(page);
    // 更新后同 id 引用仍可注入（3.20.6→最新版 One Dark Pro 背景色一致）
    await expect
      .poll(() => page.evaluate(() => document.getElementById('vv-code-theme')?.textContent ?? ''))
      .toContain('--ui-bg: #282c34;');
  });

  test('OVX-10：真实非主题扩展（prettier）预检拒绝，零 .vsix 请求', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await gateRealOpenVsx(page, testInfo);
    const vsixRequests: string[] = [];
    page.on('request', (r) => {
      if (/\.vsix$/.test(r.url())) vsixRequests.push(r.url());
    });

    await page.goto('/');
    await gotoAppearance(page);
    await page.getByLabel('从 Open VSX 安装图标主题').fill('esbenp.prettier-vscode');
    await ovxForm(page, '图标主题').getByRole('button').click();
    const note = page.locator('.vv-settings-note');
    await expect(note).toContainText('该扩展不含主题', { timeout: 120_000 });
    await expect(note).toContainText('esbenp.prettier-vscode');
    expect(vsixRequests, '预检拒绝：整包 .vsix 不得下载').toHaveLength(0);
    await expect(page.locator('.vv-settings-theme')).toHaveCount(0);
  });

  test('OVX-11：真实输入形态——页面 URL 安装 + 不存在扩展真实 HTTP 404 错误面', async ({
    page
  }, testInfo) => {
    test.setTimeout(180_000);
    await gateRealOpenVsx(page, testInfo);

    await page.goto('/');
    await gotoAppearance(page);
    await page
      .getByLabel('从 Open VSX 安装颜色主题')
      .fill('https://open-vsx.org/extension/zhuangtongfa/material-theme');
    await ovxForm(page, '颜色主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 5 个主题', {
      timeout: 120_000
    });
    await expect(themeRow(page, 'One Dark Pro').first()).toBeVisible();
    await expect(page.locator('.vv-settings-theme')).toHaveCount(5);
    await closeSettings(page);

    // 另开设置填不存在的扩展：真实 404 错误面可见、不崩、不新增主题行
    await gotoAppearance(page);
    await page.getByLabel('从 Open VSX 安装颜色主题').fill('no-such-publisher.no-such-ext-xyz');
    await ovxForm(page, '颜色主题').getByRole('button').click();
    const note = page.locator('.vv-settings-note');
    await expect(note).toContainText('Open VSX 安装失败', { timeout: 60_000 });
    await expect(note).toContainText('HTTP 404');
    await expect(note).toContainText(
      'GET https://open-vsx.org/api/no-such-publisher/no-such-ext-xyz'
    );
    await expect(page.locator('.vv-settings-theme')).toHaveCount(5);
  });
});
