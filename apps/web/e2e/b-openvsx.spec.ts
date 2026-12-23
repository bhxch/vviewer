import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { test, expect, type Page } from '@playwright/test';
import { realReachable, routeRealPrefix } from './realResources';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * b-openvsx —— Open VSX 安装与更新通道（图标主题+Open VSX spec §6.5，Task 5
 * OVX-01..05）。settings-center 装置（openSettings/gotoGroup('外观')/applySettings）。
 *
 * - OVX-01 安装图标主题生效：单行输入标识 → manifest 预检 → 拉 vsix → 走
 *   importIconThemeFiles 内核 → 选择应用后树图标在场（真实 seti.woff 字节）。
 * - OVX-02 非主题扩展快速报错：manifest 预检拒（contributes 无 themes/iconThemes）
 *   → 错误文案可见且不触发整包下载（省多 MB，§6.2）。
 * - OVX-03 更新闭环（v1 装 → 路由改 v2 → 检查 → 更新）：图标主题——设置引用 id
 *   不变（select value 相同）+ 运行时字形随新 manifest 刷新（iconSig 不含记录
 *   内容的缝隙由 invalidateIcons + 重应用闭合）；颜色主题——同 id 覆盖后
 *   style#vv-code-theme 注入文本刷新（invalidateAppearance 缝）。
 * - OVX-04 超限：30MB+1 vsix 下载后拒绝，错误卡文案可见、不部分入库。
 * - OVX-05 真网冒烟（迁移：真实字节经 realResources helper 抓取下发，skipIf offline
 *   探测 + 仅 chromium；本机与 CI 同绿）：真拉 One Dark Pro（zhuangtongfa.material-theme）
 *   安装成功。
 *
 * mock 装置：page.route 全域拦截 open-vsx.org 请求、按 pathname 分流（元数据/
 * manifest/vsix 三端点，§6.1 形状）；vsix 夹具 jszip Node 侧构造（颜色/图标两
 * 通道，字形码点与背景色随版本变化供 OVX-03 断言）。SW block（CDN-02 同备案）：
 * workbox runtimeCaching 虽不含 open-vsx 域，阻断 SW 保证请求必经页面网络栈、
 * page.route 拦截面确定（真网冒烟同 block，语义不受影响）。
 */

const OVX = 'https://open-vsx.org';
const META_PATH = '/api/pub/mini-icons';
const WOFF_PATH = new URL('../../../packages/vviewer-highlight/assets/vscode-icons/seti/seti.woff', import.meta.url);

/** 图标主题 vsix 夹具：字形码点随版本变化（OVX-03 运行时刷新断言锚）。 */
async function iconVsix(v: string, char: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    'extension/package.json',
    JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
  );
  zip.file(
    'extension/icons/mini.json',
    JSON.stringify({
      name: 'OVX Mini',
      iconDefinitions: { file: { fontCharacter: char } },
      fonts: [{ id: 'm', src: ['./m.woff'] }],
      fileExtensions: { ts: 'file' }
    })
  );
  zip.file('extension/icons/m.woff', readFileSync(WOFF_PATH));
  return zip.generateAsync({ type: 'nodebuffer' });
}

/** 颜色主题 vsix 夹具：背景色随版本变化（OVX-03 注入刷新断言锚）。 */
async function colorVsix(v: string, bg: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    'extension/package.json',
    JSON.stringify({ name: 'night', contributes: { themes: [{ label: 'OVX Night', path: './themes/night.json' }] } })
  );
  zip.file(
    'extension/themes/night.json',
    JSON.stringify({ name: 'OVX Night', type: 'dark', colors: { 'editor.background': bg } })
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

interface MockResponse {
  status?: number;
  contentType?: string;
  body: Buffer | string;
}

/** open-vsx mock 路由：按 pathname 分流；未注册路径 404（拦截面确定性）。 */
async function mockOvx(page: Page, handler: (pathname: string) => MockResponse | undefined): Promise<void> {
  await page.route('**/open-vsx.org/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const res = handler(pathname);
    if (res === undefined) {
      await route.fulfill({ status: 404, contentType: 'text/plain', body: `not mocked: ${pathname}` });
      return;
    }
    await route.fulfill({ status: res.status ?? 200, contentType: res.contentType ?? 'application/json', body: res.body });
  });
}

/** §6.1 元数据形状：version + files.manifest / files.download 直链。 */
function metaJson(version: string): string {
  return JSON.stringify({
    version,
    files: {
      manifest: `${OVX}/api/pub/mini-icons/${version}/file/pub.mini-icons-${version}.manifest`,
      download: `${OVX}/api/pub/mini-icons/${version}/file/pub.mini-icons-${version}.vsix`
    }
  });
}

/** vsix 下载计数器（OVX-02 预检快错「不触发整包下载」断言用）。 */
function countOvxRequests(page: Page): string[] {
  const hits: string[] = [];
  page.on('request', (r) => {
    if (/open-vsx\.org\/api\/.+\.vsix$/.test(r.url())) hits.push(r.url());
  });
  return hits;
}

/** 目录注入（b-icon-themes openDir 同构）：webkitRelativePath 首段 = 来源名。 */
async function openDir(page: Page, payloads: { name: string; content: string }[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((payloads) => {
    const files = payloads.map(({ name, content }) => {
      const f = new File([content], name, { type: 'text/plain' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `bovx/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
  }, payloads);
}

/** 树行精确名定位（b-icon-themes 同款：全等匹配防目录前缀子串命中）。 */
function treeRowByName(page: Page, name: string): ReturnType<Page['locator']> {
  return page
    .locator('.vv-tree-row')
    .filter({ has: page.locator('.vv-tree-name', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
}

/** 两处安装行的表单定位（channel: 颜色='颜色主题' / 图标='图标主题'）。 */
function ovxForm(page: Page, channel: '颜色主题' | '图标主题'): ReturnType<Page['locator']> {
  return page.locator('.vv-settings-ovx').filter({ has: page.getByLabel(`从 Open VSX 安装${channel}`) });
}

test.describe('b-openvsx Open VSX 安装与更新通道（SW block，CDN-02 备案同款）', () => {
  test.use({ serviceWorkers: 'block' });

  test('OVX-01：安装图标主题生效——预检/下载/导入内核全链，应用后树图标在场', async ({ page }) => {
    const v1 = await iconVsix('1.0.0', '\\e6e4');
    await mockOvx(page, (pathname) => {
      if (pathname === META_PATH) return { body: metaJson('1.0.0') };
      if (pathname === `${META_PATH}/1.0.0/file/pub.mini-icons-1.0.0.manifest`)
        return {
          body: JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
        };
      if (pathname.endsWith('.vsix')) return { body: v1, contentType: 'application/octet-stream' };
      return undefined;
    });
    await page.goto('/');
    await openDir(page, [{ name: 'app.ts', content: 'const a = 1;\n' }]);
    await expect(page.locator('.vv-tree-row').first()).toBeVisible();

    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 1 个主题');
    // 行内 origin.version pill（更新 UI 的前置形态）
    const row = page.locator('.vv-settings-theme', { hasText: 'OVX Mini' });
    await expect(row.locator('.vv-settings-theme-src', { hasText: 'v1.0.0' })).toHaveCount(1);

    await page.getByLabel('图标主题', { exact: true }).selectOption({ label: 'OVX Mini（vsix）' });
    await applySettings(page);
    await closeSettings(page);

    await expect(treeRowByName(page, 'app.ts').locator('.vv-file-icon')).toHaveText('\ue6e4');
  });

  test('OVX-02：非主题扩展 manifest 预检快速报错，零整包下载', async ({ page }) => {
    await mockOvx(page, (pathname) => {
      if (pathname === META_PATH) return { body: metaJson('1.0.0') };
      if (pathname.endsWith('.manifest'))
        return { body: JSON.stringify({ name: 'mini-icons', contributes: { languages: [] } }) };
      return undefined;
    });
    const downloads = countOvxRequests(page);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('该扩展不含主题');
    expect(downloads).toHaveLength(0); // 预检拒：vsix 从未下载（§6.2 省多 MB）
  });

  test('OVX-03：更新闭环——v1 装 → 路由改 v2 → 检查 → 更新，引用 id 不变且运行时刷新', async ({ page }) => {
    test.setTimeout(90_000);
    // 路由按图标 currentVersion / 颜色 colorVersion 闭包出数：各自装 v1 后翻转，
    // 检查/更新读到 v2；vsix body 需按请求版本异步构造（jszip 小包毫秒级，handler
    // 内生成）。两 phase 共用同一 /api 元数据路径（同 publisher.extension）。
    let currentVersion = '1.0.0';
    let colorVersion = '1.0.0';
    let colorPhase = false;
    const vsixByVersion: Record<string, () => Promise<Buffer>> = {
      '1.0.0': () => iconVsix('1.0.0', '\\e6e4'),
      '2.0.0': () => iconVsix('2.0.0', '\\e626')
    };
    const colorByVersion: Record<string, () => Promise<Buffer>> = {
      '1.0.0': () => colorVsix('1.0.0', '#010101'),
      '2.0.0': () => colorVsix('2.0.0', '#020202')
    };
    await page.route('**/open-vsx.org/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === META_PATH) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: metaJson(colorPhase ? colorVersion : currentVersion)
        });
        return;
      }
      if (pathname.endsWith('.vsix')) {
        const v = colorPhase ? colorVersion : currentVersion;
        const buf = await (colorPhase ? colorByVersion[v]!() : vsixByVersion[v]!());
        await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: buf });
        return;
      }
      // manifest 预检（颜色/图标两形态按 phase 出对应 package.json）
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: colorPhase
          ? JSON.stringify({ name: 'night', contributes: { themes: [{ label: 'OVX Night', path: './themes/night.json' }] } })
          : JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
      });
    });

    // ---- 图标主题闭环 ----
    await page.goto('/');
    await openDir(page, [{ name: 'app.ts', content: 'const a = 1;\n' }]);
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 1 个主题');
    const iconSel = page.getByLabel('图标主题', { exact: true });
    await iconSel.selectOption({ label: 'OVX Mini（vsix）' });
    const iconRef = await iconSel.inputValue(); // select value（引用 id 基线；须在关面板前读）
    await applySettings(page);
    await closeSettings(page);
    await expect(treeRowByName(page, 'app.ts').locator('.vv-file-icon')).toHaveText('\ue6e4');

    // 降级锚（§6.3 semver-lite 口径）：线上翻到更低版本 0.9.0 → 检查应判
    // 「已是最新」且不出更新钮（显式装到比 latest 新的版本是降级，非更新）
    currentVersion = '0.9.0';
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('检查更新图标主题 OVX Mini').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('「OVX Mini」已是最新（0.9.0）');
    await expect(page.getByLabel('更新图标主题 OVX Mini 到 0.9.0')).toHaveCount(0);

    currentVersion = '2.0.0';
    await page.getByLabel('检查更新图标主题 OVX Mini').click();
    await page.getByLabel(/更新图标主题 OVX Mini 到 2\.0\.0/).click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已更新「OVX Mini」到 v2.0.0');
    const iconRow = page.locator('.vv-settings-theme', { hasText: 'OVX Mini' });
    await expect(iconRow.locator('.vv-settings-theme-src', { hasText: 'v2.0.0' })).toHaveCount(1);
    // 引用 id 不变（设置槽仍指向同一 imported:<id>，零断链）；更新不产生 settings
    // 变更 → 草稿非脏、应用钮 disabled——运行时刷新已由更新流程内 invalidate+重
    // 应用完成，无需再走 applySettings
    await expect(iconSel).toHaveValue(iconRef);
    await closeSettings(page);
    // 运行时刷新：字形随新 manifest 变化（invalidateIcons + 重应用生效）
    await expect(treeRowByName(page, 'app.ts').locator('.vv-file-icon')).toHaveText('\ue626');

    // ---- 颜色主题闭环 ----
    colorPhase = true;
    colorVersion = '1.0.0'; // 颜色通道独立版本簿记（安装 v1 → 检查前翻 v2）
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装颜色主题').fill('pub.mini-icons');
    await ovxForm(page, '颜色主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note', { hasText: '已从 Open VSX 安装' })).toBeVisible();
    await page.getByLabel('亮色界面主题').selectOption({ label: 'OVX Night（暗）' });
    const colorRef = await page.getByLabel('亮色界面主题').inputValue(); // 关面板前读
    await applySettings(page);
    await closeSettings(page);
    await expect
      .poll(() => page.evaluate(() => document.getElementById('vv-code-theme')?.textContent ?? ''))
      .toContain('#010101');

    await openSettings(page);
    await gotoGroup(page, '外观');
    colorVersion = '2.0.0'; // 线上已是 v2
    await page.getByLabel('检查更新主题 OVX Night').click();
    await page.getByLabel(/更新主题 OVX Night 到 2\.0\.0/).click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已更新「OVX Night」到 v2.0.0');
    await expect(page.getByLabel('亮色界面主题')).toHaveValue(colorRef); // 引用 id 不变
    await closeSettings(page); // 同上：更新非 settings 变更，草稿非脏，直接关页
    // 注入刷新：style#vv-code-theme 文本随新 colors 变化（invalidateAppearance 缝）
    await expect
      .poll(() => page.evaluate(() => document.getElementById('vv-code-theme')?.textContent ?? ''))
      .toContain('#020202');
  });

  test('OVX-04：vsix 超过 30MB 上限——错误卡文案可见，不部分入库', async ({ page }) => {
    const oversize = Buffer.alloc(30 * 1024 * 1024 + 1);
    await mockOvx(page, (pathname) => {
      if (pathname === META_PATH) return { body: metaJson('1.0.0') };
      if (pathname.endsWith('.manifest'))
        return {
          body: JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
        };
      if (pathname.endsWith('.vsix')) return { body: oversize, contentType: 'application/octet-stream' };
      return undefined;
    });
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('超过 30MB 上限');
    // 不部分入库：列表无该主题
    await expect(page.locator('.vv-settings-theme', { hasText: 'OVX Mini' })).toHaveCount(0);
  });

  test('OVX-05：真网冒烟——真拉 One Dark Pro 安装成功（skipIf offline）', async ({
    page
  }, testInfo) => {
    test.setTimeout(180_000);
    testInfo.skip(
      testInfo.project.name !== 'chromium',
      '真实 Open VSX 资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取）'
    );
    if (!(await realReachable('https://open-vsx.org/api/zhuangtongfa/material-theme', 8000))) {
      test.skip(true, '离线环境：OVX-05 依赖真网 open-vsx.org（CDN-04 cdnReachable 先例同策略）');
    }
    // 仅 OVX-05 注册真实字节路由（route 须在 page.goto 前）；OVX-01..04 的 mock 路由不受影响
    await routeRealPrefix(page, 'https://open-vsx.org/');
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装颜色主题').fill('zhuangtongfa.material-theme');
    await ovxForm(page, '颜色主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText(/已从 Open VSX 安装 \d+ 个主题/, { timeout: 120_000 });
    // 已导入列表出现 One Dark Pro 行（ODP 包多主题变体并列 → .first() 防 strict 冲突）
    await expect(page.locator('.vv-settings-theme', { hasText: 'One Dark' }).first()).toBeVisible();
  });

  // ---------- T-IC8 / T-IC9 残余补锚（OVX-12/13，mock 面——真网形态已由 OVX-06..11 承接） ----------

  test('OVX-12：vsix 直链形态安装（@version 固定）+ http/外域/非法输入拒绝（零网络请求）', async ({ page }) => {
    const v1 = await iconVsix('1.0.0', '\\e6d6');
    await mockOvx(page, (pathname) => {
      // 直链形态带 @version → 元数据走带版本端点 /api/{p}/{e}/{v}（与标识形态同款）
      if (pathname === META_PATH || pathname === `${META_PATH}/1.0.0`) return { body: metaJson('1.0.0') };
      if (pathname === `${META_PATH}/1.0.0/file/pub.mini-icons-1.0.0.manifest`)
        return {
          body: JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
        };
      if (pathname.endsWith('.vsix')) return { body: v1, contentType: 'application/octet-stream' };
      return undefined;
    });
    // 拒绝面计数器：输入拒绝发生在 fetch 之前 → open-vsx.org 零请求
    const hits: string[] = [];
    page.on('request', (r) => {
      if (/open-vsx\.org/.test(r.url())) hits.push(r.url());
    });

    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '外观');
    const iconInput = page.getByLabel('从 Open VSX 安装图标主题');
    const iconForm = ovxForm(page, '图标主题');

    // ① http 直链：混合内容防线（URL 形态强制 https），输入解析即拒
    await iconInput.fill('http://open-vsx.org/extension/pub/mini-icons');
    await iconForm.getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('仅支持 https 链接');

    // ② 外域 https 直链：host 恒 open-vsx.org（v1 固定公共实例）
    await iconInput.fill('https://evil.example/api/pub/mini-icons/1.0.0/file/pub.mini-icons-1.0.0.vsix');
    await iconForm.getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('仅支持 open-vsx.org 链接');

    // ③ 非法输入（非 URL 非标识）：无法识别的输入
    await iconInput.fill('just some words');
    await iconForm.getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('无法识别的输入');

    // ④ open-vsx.org 域内但形态不识别：无法识别的链接（支持 /extension/{p}/{e}[/v] 或 vsix 直链）
    await iconInput.fill('https://open-vsx.org/foo/bar');
    await iconForm.getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('无法识别的 open-vsx.org 链接');

    // 四连拒绝零网络请求（预检/下载从未发生；导入列表仍空）
    expect(hits).toHaveLength(0);
    await expect(page.locator('.vv-settings-theme')).toHaveCount(0);

    // ⑤ vsix 直链形态（DOWNLOAD_RE）：/api/{p}/{e}/{v}/file/*.vsix → @version 固定入 origin
    await iconInput.fill(`${OVX}/api/pub/mini-icons/1.0.0/file/pub.mini-icons-1.0.0.vsix`);
    await iconForm.getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 1 个主题');
    // version 取直链段（origin 投影到行内 pill——OVX-01 同锚形态）
    const row = page.locator('.vv-settings-theme', { hasText: 'OVX Mini' });
    await expect(row.locator('.vv-settings-theme-src', { hasText: 'v1.0.0' })).toHaveCount(1);
    expect(hits.length).toBeGreaterThan(0); // 正向对照：直链形态走完整下载链
  });

  test('OVX-13：元数据/manifest 异常四型 + 网络失败引导 + 多主题更新原子回滚（临时记录零残留）', async ({ page }) => {
    /** 元数据形状变体（缺字段用；version 可控供回滚段翻版） */
    const metaVariant = (fields: Record<string, unknown>): string => JSON.stringify(fields);

    // ---- 段 A：安装期四型异常（每次独立 mock，错误面逐一可见）----
    // ① 缺 manifest 文件
    await mockOvx(page, (pathname) => {
      if (pathname === META_PATH)
        return { body: metaVariant({ version: '1.0.0', files: { download: `${OVX}${META_PATH}/1.0.0/file/x.vsix` } }) };
      return undefined;
    });
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '外观');
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('元数据缺少 manifest 文件');

    // ② manifest 不可解析 → contributes 读空 →「该扩展不含主题」（预检快速报错）
    await page.unroute('**/open-vsx.org/**');
    await mockOvx(page, (pathname) => {
      if (pathname === META_PATH) return { body: metaJson('1.0.0') };
      if (pathname.endsWith('.manifest')) return { contentType: 'application/json', body: 'not json at all' };
      return undefined;
    });
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('该扩展不含主题');

    // ③ 缺 vsix 下载地址（manifest 在且含主题）
    await page.unroute('**/open-vsx.org/**');
    await mockOvx(page, (pathname) => {
      if (pathname === META_PATH)
        return {
          body: metaVariant({
            version: '1.0.0',
            files: { manifest: `${OVX}${META_PATH}/1.0.0/file/m.manifest` }
          })
        };
      if (pathname.endsWith('.manifest'))
        return {
          body: JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
        };
      return undefined;
    });
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('元数据缺少 vsix 下载地址');

    // ④ 缺版本号（元数据无 version 且输入无 @version——诚实抛错不假版本入库）
    await page.unroute('**/open-vsx.org/**');
    await mockOvx(page, (pathname) => {
      if (pathname === META_PATH)
        return {
          body: metaVariant({
            files: {
              manifest: `${OVX}${META_PATH}/file/m.manifest`,
              download: `${OVX}${META_PATH}/file/x.vsix`
            }
          })
        };
      if (pathname.endsWith('.manifest'))
        return {
          body: JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
        };
      return undefined;
    });
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText('元数据缺少版本号');

    // ---- 段 B：网络失败引导（断网类文案点名「可改用手动导入 vsix」）----
    await page.unroute('**/open-vsx.org/**');
    await page.route('**/open-vsx.org/**', (route) => route.abort());
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toContainText(
      'Open VSX 安装失败（需网络与 CORS，或改用手动导入 vsix）'
    );
    await expect(page.locator('.vv-settings-theme')).toHaveCount(0);
    await page.unroute('**/open-vsx.org/**');

    // ---- 段 C：多主题更新原子回滚（v1 单主题 → 线上翻 v2 双主题且无同名 →
    // 回滚=临时记录清理 + 原 id 不变，零半截状态）----
    /** 双主题 vsix（v2 线上包：Alpha/Beta 两主题并列，均不与 v1 的 OVX Mini 同名） */
    const dualVsix = async (): Promise<Buffer> => {
      const zip = new JSZip();
      zip.file(
        'extension/package.json',
        JSON.stringify({
          name: 'mini-icons',
          contributes: {
            iconThemes: [
              { label: 'Alpha', path: './icons/a.json' },
              { label: 'Beta', path: './icons/b.json' }
            ]
          }
        })
      );
      for (const [n, char] of [
        ['a', '\\e6d7'],
        ['b', '\\e6d8']
      ] as const) {
        zip.file(
          `extension/icons/${n}.json`,
          JSON.stringify({
            name: n === 'a' ? 'Alpha' : 'Beta',
            iconDefinitions: { f: { fontCharacter: char } },
            fonts: [{ id: 'm', src: [`./../fonts/${n}/m.woff`] }],
            fileExtensions: { ts: 'f' }
          })
        );
        // 包内字体按**基名**关联（vsixImport.ts byBase first-wins）——两主题各携
        // 一份 m.woff 于不同路径，基名同为 m.woff，双双可关联
        zip.file(`extension/fonts/${n}/m.woff`, readFileSync(WOFF_PATH));
      }
      return zip.generateAsync({ type: 'nodebuffer' });
    };
    let lineVersion = '1.0.0';
    const v1 = await iconVsix('1.0.0', '\\e6d9');
    await page.route('**/open-vsx.org/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === META_PATH) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: metaJson(lineVersion) });
        return;
      }
      if (pathname.endsWith('.vsix')) {
        const buf = lineVersion === '1.0.0' ? v1 : await dualVsix();
        await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: buf });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'OVX Mini', path: './icons/mini.json' }] } })
      });
    });

    // v1 装入（单主题 OVX Mini）
    await page.getByLabel('从 Open VSX 安装图标主题').fill('pub.mini-icons');
    await ovxForm(page, '图标主题').getByRole('button').click();
    await expect(page.locator('.vv-settings-note')).toHaveText('已从 Open VSX 安装 1 个主题');
    await expect(page.locator('.vv-settings-theme')).toHaveCount(1);

    // 线上翻 v2（双主题、无同名）→ 检查有更新 → 更新失败回滚
    lineVersion = '2.0.0';
    await page.getByLabel('检查更新图标主题 OVX Mini').click();
    await page.getByLabel(/更新图标主题 OVX Mini 到 2\.0\.0/).click();
    await expect(page.locator('.vv-settings-note')).toContainText('包内未找到同名主题「OVX Mini」');

    // 原子性旁证：临时记录 Alpha/Beta 零残留（列表仍仅 OVX Mini v1.0.0 一行），
    // 原记录 id/版本不变；reload 后仍一行（IDB 端同样零半截状态）
    await expect(page.locator('.vv-settings-theme')).toHaveCount(1);
    await expect(page.locator('.vv-settings-theme-name', { hasText: 'OVX Mini' })).toHaveCount(1);
    await expect(page.locator('.vv-settings-theme-src', { hasText: 'v1.0.0' })).toHaveCount(1);
    await page.reload();
    await openSettings(page);
    await gotoGroup(page, '外观');
    await expect(page.locator('.vv-settings-theme')).toHaveCount(1);
    await expect(page.locator('.vv-settings-theme-src', { hasText: 'v1.0.0' })).toHaveCount(1);
    await closeSettings(page);
  });
});

