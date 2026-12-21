import { expect, test, type Locator, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';
import { openMenu, openSubmenu } from './tabbar-menu';

/**
 * 触屏档案 e2e 锚（TP-01..10，触屏适配 spec B §4，Task 4 + P3 Task 18 + 簇 5 缺口补强）：
 * - TP-01：auto 档双 project 分流——chromium（fine pointer）不吃档案 / mobile
 *   project（hasTouch）吃档案（计划探针实证 1：hasTouch 天然翻转 any-pointer:coarse）
 * - TP-02：设置三态切换翻转（spec §4 ①）——touch 档常显翻转 / desktop 档回收 +
 *   layout.touchMode 落盘
 * - TP-03：强制桌面档语义（spec §3.4）——CDP coarse 在场下 desktop 仍回收、auto 回归
 * - TP-04：触控目标加大（spec §3.3.2）——菜单条目 8px 档（>600px 视口 data-touch
 *   通道实证）+ 抽屉浮钮 ≥40px（32→40 升档实证）
 * - TP-05：FileTree 删除钮 mobile 恒显（spec §4 ③——既有 hover:none 断言迁移后
 *   保持的 mobile 直证版）
 * - TP-06：工作区面常显变体（.vv-ws-actions / .vv-wspanel-close）——spec §3.3.1 同批
 *   落地的两个常显变体此前零 e2e 直证锚（评审 minor）
 * - TP-07：matchMedia change 热更新（外接键鼠切换 → data-touch 档案即时翻转）——
 *   spec §3.1 的运行时面（评审 minor：此前只证初始态）
 * - TP-08：.vv-tabbar-arrow 24×24 现状锚（spec B 用户裁决 5：只扩 .vv-colhandle，
 *   箭头维持 24×24——放大有溢出/盖行风险）
 * - TP-09：.vv-colhandle 触控目标升档（**期望锚**）——触屏档案热区 ≥24px
 *   （WCAG 2.2 AA 2.5.8 底线档）+ touch-action:none 保留 + 视觉线宽不变；
 *   强制桌面档仍 6px（双档对照：升档由触屏档案门控，非全局改宽）
 * - TP-10：触屏档案 × zen 组合（P-E5）——强制 touch 档进 zen：data-touch 仍 on、
 *   .vv-colhandle 在 zen 规则下隐藏、设置/快速打开浮层 Esc 只关浮层不退 zen；退出
 *   zen 后 data-touch 仍 on、把手触屏热区 ≥24px 恢复、layout.zen=false 落盘；reload
 *   后 touch 档与 zen=false 持久、热区仍 ≥24px
 *
 * 装置复用（不新造）：目录注入 openLocalDir（b-filetree-src-remove/b-sidebar-roots
 * 同款 __vvOpenDirImpl + webkitRelativePath 通道——先例均为文件内局部函数未导出，
 * 随例复制同款体）；设置管线 openSettings/gotoGroup/applySettings/closeSettings
 * （e2e/settings-center.ts）；抽屉 openDrawerIfNarrow/closeDrawerIfOpened
 * （e2e/drawer.ts）；菜单 openMenu（e2e/tabbar-menu.ts，含 T13b 委托监听就绪锚）。
 * CDP 触摸模拟独立 test 隔离（计划探针实证 4：模拟有特征残留迹象，enable 不
 * disable、page 每 test 重建即隔离）；emulateMedia({pointer}) 通道弃用（playwright 的
 * emulateMedia 选项面无 pointer 项——1.64.0 与 1.65.1 逐字相同，翻不动 any-pointer，
 * 探针实证 3）。TP-08 的溢出装置（25 文件 + 25 tab）是
 * b-tabbar-scroll.spec.ts 的 openOverflowTabs 副本——该装置未导出且 spec 之间禁
 * 互导（计划 Task 38 的 eslint 守卫），故域内复制（见下）。
 */

/** 应用就绪锚（b-sidebar-roots waitAppMounted 同款）：openLocalDir 的
 * __vvOpenDirImpl 通道挂载 + 壳层可见（B6 装置就绪锚纪律）。 */
async function waitAppMounted(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await expect(page.locator('.vv-tabbar')).toBeVisible();
}

async function openLocalDir(
  page: Page,
  files: Array<{ name: string; content: string }>,
  label: string
): Promise<void> {
  await page.evaluate(({ list, label }) => {
    const fs = list.map(({ name, content }) => {
      const f = new File([content], name, { type: 'text/plain' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `${label}/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(fs);
  }, { list: files, label });
}

/** 落盘设置直读（b-settings-center.spec.ts savedSettings 同款四行 inline） */
function savedSettings(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}'));
}

/** 触屏档切换公共前缀（TP-02/03/04 chromium 分支共用）：开面板 → 布局组 →
 * select → 应用 → 关闭（应用后非脏，Esc 直关——closeSettings 自带脏态守卫） */
async function selectTouchMode(page: Page, mode: 'auto' | 'touch' | 'desktop'): Promise<void> {
  await openSettings(page);
  await gotoGroup(page, '布局');
  await page.getByLabel('触屏适配模式').selectOption(mode);
  await applySettings(page);
  await closeSettings(page);
}

// ---------- TP-08 溢出装置（域内副本；源装置在 b-tabbar-scroll.spec.ts，未导出） ----------

/** 25 枚溢出文件（零补零名，两两互不为子串——树行 hasText 定位无歧义）。25 枚是
 * 既有实测档（桌面 1280 视口 15 枚实测仅溢出 374px，余量不足；b-tabbar-scroll
 * 同款注释）。 */
const OVF_FILES = Array.from({ length: 25 }, (_, i) => `ovf-${String(i + 1).padStart(2, '0')}.txt`);

/** 精确名 tab 定位（b-tabbar-scroll 同款：.vv-tab-name 锚定，根 textContent 含 ✕） */
function tabNamed(page: Page, name: string): Locator {
  return page.locator('.vv-tab').filter({
    has: page.locator('.vv-tab-name', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
  });
}

/** 目录注入（25 文件同源；产生 1 个「ovf」目录 tab + 树行） */
async function injectOverflowDir(page: Page): Promise<void> {
  await page.evaluate((names) => {
    const files = names.map((name) => {
      const f = new File(['ovf body\n'], name, { type: 'text/plain' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `ovf/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
  }, OVF_FILES);
  await expect(page.locator('.vv-tree-row').first()).toBeVisible();
}

/** 树行点击开文件 tab（≤900px 抽屉断点适配，b-tabbar-scroll openFileTab 同款） */
async function openFileTab(page: Page, name: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: name }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(tabNamed(page, name)).toBeVisible();
}

/** 置 tab 条 scrollLeft（滚动事件照常派发 → 箭头可见性重算；浏览器自行 clamp） */
const setTabScrollLeft = (page: Page, v: number): Promise<void> =>
  page.evaluate(
    (val) => {
      (document.querySelector('.vv-tabbar-tabs') as HTMLElement).scrollLeft = val;
    },
    v
  );

/** 溢出装置：注入 + 连开 25 文件 tab（+目录 tab = 26），回卷最左（连开时的激活滚入
 * 会把 scrollLeft 带到最右端，不回卷则右箭头在滚定态恒不可见）。 */
async function openOverflowTabs(page: Page): Promise<void> {
  await waitAppMounted(page);
  await injectOverflowDir(page);
  for (const name of OVF_FILES) await openFileTab(page, name);
  await expect(page.locator('.vv-tab')).toHaveCount(OVF_FILES.length + 1);
  await setTabScrollLeft(page, 0);
}

test.describe('触屏档案（TP-01..07，spec B §4）', () => {
  test('TP-01：auto 档双 project 分流——chromium fine 不吃档案 / mobile hasTouch 吃档案', async ({
    page
  }, testInfo) => {
    await waitAppMounted(page); // 挂载完成锚：打标面是 init 通道行为，挂载后断言才有意义
    if (testInfo.project.name === 'mobile') {
      // 前置探针守卫（BUG-26 先例形态）：环境异常时 skip 备案
      const coarse = await page.evaluate(() => window.matchMedia('(any-pointer: coarse)').matches);
      test.skip(!coarse, '环境异常：hasTouch 未翻转 any-pointer:coarse——备案');
      await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
    } else {
      await expect(page.locator('html')).not.toHaveAttribute('data-touch');
    }
  });

  test('TP-02：设置三态切换翻转——touch 档常显 / desktop 档回收 + 落盘（spec §4 ①）', async ({
    page
  }, testInfo) => {
    testInfo.skip(
      testInfo.project.name !== 'chromium',
      'chromium 专属：fine pointer 下三态强启/回收语义（mobile 天然 coarse 无对照面）'
    );
    await waitAppMounted(page);
    await openLocalDir(page, [{ name: 'solo.txt', content: 'solo body\n' }], 'src-a');
    const srcRow = page.locator('.vv-tree-src', { hasText: 'src-a' });
    const removeBtn = srcRow.locator('.vv-tree-src-remove');

    // touch 档：属性翻转 + 常显翻转（无 hover opacity 1——指针停在面板区坐标，不在源行）
    await selectTouchMode(page, 'touch');
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
    await expect(removeBtn).toHaveCSS('opacity', '1');

    // desktop 档：属性消失 + 删除钮回 hover 语义（SRC-08 ①② 同款揭示链）
    await selectTouchMode(page, 'desktop');
    await expect(page.locator('html')).not.toHaveAttribute('data-touch');
    await srcRow.hover();
    await expect(removeBtn).toHaveCSS('opacity', '1');
    const vp = page.viewportSize();
    expect(vp).not.toBeNull();
    await page.mouse.move(vp!.width - 6, vp!.height - 6); // 移出源行（主区右下空白）
    await expect(removeBtn).toHaveCSS('opacity', '0');

    // 落盘断言：layout.touchMode 持久化 'desktop'（savedSettings localStorage 直读）
    const saved = await savedSettings(page);
    expect((saved.layout as { touchMode?: string }).touchMode).toBe('desktop');
  });

  test('TP-03：强制桌面档语义——CDP coarse 在场下 desktop 仍回收、auto 回归（spec §3.4）', async ({
    page
  }, testInfo) => {
    testInfo.skip(
      testInfo.project.name !== 'chromium',
      'chromium 专属 + CDP 触摸模拟独立 test 隔离（探针实证 4 特征残留防护）'
    );
    // goto 前安装（计划 Step 3 口径）：独立 page 隔离，enable 不 disable
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await waitAppMounted(page);
    await openLocalDir(page, [{ name: 'solo.txt', content: 'solo body\n' }], 'src-a');
    const removeBtn = page
      .locator('.vv-tree-src', { hasText: 'src-a' })
      .locator('.vv-tree-src-remove');

    // auto 档：coarse 在场吃档案（探针实证 2：CDP 全翻 any-pointer + maxTouchPoints=5）
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');

    // desktop 档：coarse 在场仍回收（强制桌面档核心语义——媒介查询挡不住的回收路径）
    await selectTouchMode(page, 'desktop');
    await expect(page.locator('html')).not.toHaveAttribute('data-touch');
    await expect(removeBtn).toHaveCSS('opacity', '0'); // 无 hover（指针在面板区坐标）hover 语义恢复

    // 切回 auto：coarse 在场属性回归 'on'
    await selectTouchMode(page, 'auto');
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  });

  test('TP-04：触控目标加大——chromium 强制触屏档菜单条目 8px / mobile 浮钮 ≥40px（spec §3.3.2）', async ({
    page
  }, testInfo) => {
    if (testInfo.project.name === 'chromium') {
      // 强制 touch 档（TP-02 装置复用；不注入目录——菜单档与目录无关）
      await waitAppMounted(page);
      await selectTouchMode(page, 'touch');
      await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
      // 先 openMenu（F2：.vv-tbmenu-item 全部条目在 TabBarMenu {#if menuOpen} 门内
      // 条件挂载，不开菜单 locator 落空）
      await openMenu(page);
      const pt = await page
        .locator('.vv-tbmenu-item')
        .first()
        .evaluate((el) => getComputedStyle(el).paddingTop);
      expect(pt).toBe('8px'); // >600px 视口下 data-touch 生效——媒介查询等价通道实证
    } else {
      // mobile：抽屉浮钮 ≤900px 断点内恒显，无需开门（F2 注）；data-touch 天然在场
      // → 40px 档生效（32px 基态即红，升档实证）
      await waitAppMounted(page);
      const box = await page.locator('.vv-drawer-toggle').boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(40);
      expect(box!.height).toBeGreaterThanOrEqual(40);
    }
  });

  test('TP-05：FileTree 删除钮 mobile 恒显（spec §4 ③ hover:none 断言迁移后保持）', async ({
    page
  }, testInfo) => {
    testInfo.skip(
      testInfo.project.name !== 'mobile',
      'mobile project 直证面（chromium fine 下删除钮走 hover 揭示，SRC-08 ①② 承载）'
    );
    await waitAppMounted(page);
    await openLocalDir(page, [{ name: 'solo.txt', content: 'solo body\n' }], 'src-a');
    await openDrawerIfNarrow(page); // mobile 375px 树区在抽屉内（抽屉装置先例）
    const srcRow = page.locator('.vv-tree-src', { hasText: 'src-a' });
    await expect(srcRow.locator('.vv-tree-src-remove')).toHaveCSS('opacity', '1'); // 无 hover 恒显
  });
});

test('TP-06：工作区面常显变体——触屏档案下 .vv-ws-actions / .vv-wspanel-close 恒显（spec §3.3.1 同批落地，此前零直证锚）', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    'chromium 专属：fine pointer 下强制触屏档对照（mobile 天然 coarse，恒显无对照面）'
  );
  await waitAppMounted(page);
  await openLocalDir(page, [{ name: 'solo.txt', content: 'solo body\n' }], 'src-a');
  // 强制触屏档（TP-02 装置复用）
  await selectTouchMode(page, 'touch');
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  // 指针移出内容区（避免 hover 揭示混入断言——常显须由触屏档案规则本身给出）
  const vp = page.viewportSize();
  expect(vp).not.toBeNull();
  const parkPointer = async (): Promise<void> => {
    await page.mouse.move(vp!.width - 6, vp!.height - 6);
  };
  // ① 工作区行操作簇（.vv-ws-actions）：融合菜单「工作区」子菜单内（WorkspaceList）
  await openMenu(page);
  await openSubmenu(page, '工作区');
  await parkPointer();
  await expect(page.locator('.vv-ws-actions').first()).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  // ② 工作区面板行关闭钮（.vv-wspanel-close）：管理面板内（Alt+W——t-workspace WS-03 同款）
  await page.keyboard.press('Alt+w');
  const panel = page.locator('.vv-wspanel');
  await expect(panel).toBeVisible();
  await parkPointer();
  await expect(panel.locator('.vv-wspanel-close').first()).toHaveCSS('opacity', '1');
  // 回收档（desktop）：无 hover 时回 0（证明断言非恒真）
  await selectTouchMode(page, 'desktop');
  await expect(page.locator('html')).not.toHaveAttribute('data-touch');
  // 设置中心开合会带走管理面板（浮层互斥）→ 需要时重开再断言
  if (!(await panel.isVisible())) {
    await page.keyboard.press('Alt+w');
    await expect(panel).toBeVisible();
  }
  await parkPointer();
  await expect(panel.locator('.vv-wspanel-close').first()).toHaveCSS('opacity', '0');
});

test('TP-07：matchMedia change 热更新——外接键鼠切换后 data-touch 档案即时翻转（spec §3.1 运行时面）', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    'chromium 专属：CDP 触摸模拟通道（mobile project 天然 coarse，无「外接键鼠」对照面）'
  );
  // goto 前安装 CDP 触摸模拟（TP-03 同款口径：独立 page 隔离，enable 不 disable）
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await waitAppMounted(page);
  // 初始态：coarse 在场 → auto 档吃档案（打标在 mount 期完成）
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  // 运行时翻转：关掉触摸模拟 → matchMedia change → data-touch 档案即时回收
  // （touchProfile.svelte.ts 的 mq.addEventListener('change', sync) 路径）
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await expect(page.locator('html')).not.toHaveAttribute('data-touch');
  // 再开 → 档案回归（双向热更新）
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
});

test('TP-08：.vv-tabbar-arrow 24×24 现状锚——溢出时滚动箭头维持 24px 触控目标（用户裁决 5：只扩 .vv-colhandle，箭头不放大）', async ({
  page
}) => {
  // 箭头由 {#if vis.left} / {#if vis.right} 条件挂载（TabBar.svelte:522/621），
  // 仅在 tab 条溢出时出现 → 必须先造溢出（openOverflowTabs 域内副本）
  await openOverflowTabs(page);
  const arrowR = page.locator('.vv-tabbar-arrow[data-side="right"]');
  await expect(arrowR).toBeVisible();
  // 声明值 24×24（app.css:581-584）+ 渲染盒 24×24（button 的 UA box-sizing
  // 为 border-box → 1px 边框含在 24px 内，两值合一）
  await expect(arrowR).toHaveCSS('width', '24px');
  await expect(arrowR).toHaveCSS('height', '24px');
  const box = await arrowR.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBe(24);
  expect(box!.height).toBe(24);
});

test('TP-09：.vv-colhandle 触摸档热区 ≥24px（视觉线宽不变）+ 强制桌面档仍 6px 双档对照', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '仅 chromium project 可断：把手的 display:block 只在 @media (min-width:901px) 段内（app.css:371-381），mobile 375px 下恒 display:none（探针实测：rect 0×0）——用例级取舍，非规则豁免'
  );
  await waitAppMounted(page);
  const handles = page.locator('.vv-colhandle');
  // 左右各一个把手（AppShell.svelte:1626 左树 / :1655 右属性栏；两侧同款 CSS）
  await expect(handles).toHaveCount(2);

  // ① 强制触屏档：热区 6px → 24px（WCAG 2.2 AA 2.5.8 目标尺寸底线档）
  await selectTouchMode(page, 'touch');
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  for (const h of await handles.all()) {
    await expect(h).toBeVisible();
    const box = await h.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(24);
    // 基态 touch-action:none 保留（触屏拖拽不被滚动接管）
    await expect(h).toHaveCSS('touch-action', 'none');
    // 视觉线宽不变：2px 线仍在 ::after（left:2px）——热区向右生长，视觉线不动
    await expect(h).toHaveCSS('width', '2px', { pseudo: 'after' });
    await expect(h).toHaveCSS('left', '2px', { pseudo: 'after' });
  }

  // ② 强制桌面档：热区回落 6px 基态（证明升档由触屏档案门控，而非全局改宽）
  await selectTouchMode(page, 'desktop');
  await expect(page.locator('html')).not.toHaveAttribute('data-touch');
  for (const h of await handles.all()) {
    const box = await h.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBe(6);
  }
});

test('TP-10：触屏档案 × zen 组合——data-touch 保持、zen 隐把手、浮层 Esc、退出热区恢复与 reload 持久', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '仅 chromium project：桌面 Ctrl+Alt+Z zen 入口 + .vv-colhandle 只在 ≥901px 渲染（mobile 375px 把手恒 display:none，无法断热区；mobile project 天然 coarse 的触屏×zen 路径由 mLZ-01..06 承载）'
  );
  test.setTimeout(120_000);
  await waitAppMounted(page);

  // 触屏档强制开启（TP-02 装置复用）——产品打标值为 data-touch="on"
  await selectTouchMode(page, 'touch');
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');

  // 自校验开浮层（合成键早于 window keydown 挂载会丢，LZ-13/LZ-30 同款重试）
  const openOverlayByKey = async (key: string, selector: string): Promise<void> => {
    await expect(async () => {
      if ((await page.locator(selector).count()) === 0) await page.keyboard.press(key);
      await expect(page.locator(selector)).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 10_000, intervals: [150, 300, 500] });
  };

  // 进 zen（桌面快捷键 Ctrl+Alt+Z）
  await expect(async () => {
    if ((await page.locator('.vv-shell.zen').count()) === 0) {
      await page.keyboard.press('Control+Alt+z');
    }
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1, { timeout: 1_500 });
  }).toPass({ timeout: 15_000, intervals: [150, 300, 500] });

  // zen 中：data-touch 仍 on；.vv-colhandle（仍 2 个在 DOM）被 zen 规则隐藏
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  const handles = page.locator('.vv-colhandle');
  await expect(handles).toHaveCount(2);
  expect(
    await handles.evaluateAll((els) => els.map((el) => getComputedStyle(el).display)),
    'zen 内 .vv-colhandle 应被 .vv-shell.zen 规则隐藏（触屏升档不穿透 zen 覆盖）'
  ).toEqual(['none', 'none']);

  // 设置中心浮层：Esc 只关浮层，zen 与 data-touch 保持
  await openOverlayByKey('Control+,', '.vv-settings-center');
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-settings-center')).toHaveCount(0);
  await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');

  // 快速打开浮层：Esc 只关浮层，zen 与 data-touch 保持
  await openOverlayByKey('Control+p', '.vv-quickopen');
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-quickopen')).toHaveCount(0);
  await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');

  // 无浮层 Esc 退 zen：data-touch 仍 on、layout.zen=false 落盘、把手触屏热区恢复 ≥24px
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  expect(
    await page.evaluate(
      () =>
        (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { layout?: { zen?: boolean; touchMode?: string } })
          .layout?.zen
    )
  ).toBe(false);
  for (const h of await handles.all()) {
    await expect(h).toBeVisible();
    const box = await h.boundingBox();
    expect(box, '退出 zen 后 .vv-colhandle 应有渲染盒').not.toBeNull();
    expect(box!.width, '退出 zen 后触屏档把手热区应恢复 ≥24px').toBeGreaterThanOrEqual(24);
    await expect(h).toHaveCSS('touch-action', 'none');
    await expect(h).toHaveCSS('width', '2px', { pseudo: 'after' });
    await expect(h).toHaveCSS('left', '2px', { pseudo: 'after' });
  }

  // reload 持久：touch 档与 zen=false 保持，把手触屏热区仍 ≥24px
  await page.reload();
  await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
  await expect(handles).toHaveCount(2);
  for (const h of await handles.all()) {
    await expect(h).toBeVisible();
    const box = await h.boundingBox();
    expect(box, 'reload 后 .vv-colhandle 应有渲染盒').not.toBeNull();
    expect(box!.width, 'reload 后触屏档把手热区应仍 ≥24px').toBeGreaterThanOrEqual(24);
  }
  expect(
    await page.evaluate(
      () =>
        (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { layout?: { zen?: boolean; touchMode?: string } })
          .layout
    )
  ).toMatchObject({ zen: false, touchMode: 'touch' });
});
