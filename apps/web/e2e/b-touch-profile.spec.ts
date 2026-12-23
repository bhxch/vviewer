import { expect, test, type Locator, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';
import { openMenu, openSubmenu } from './tabbar-menu';
import { centerOf, openTouchSession, touchDrag, touchSettle } from './touch';

/**
 * 触屏档案 e2e 锚（TP-01..15，触屏适配 spec B §4，Task 4 + P3 Task 18 + 簇 5 缺口
 * 补强 + 2026-12-22 残余收口 Task 8 + 评审 F3 失连自愈钉腿）：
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
 * - TP-11（2026-12-22 Task 8，P-E4）：**把手触屏真实拖宽**——CDP touch 拖拽
 *   `.vv-colhandle` → 拖拽中实时预览 + clamp 上/下限 + 松手落盘 + reload 恢复
 *   （TP-09 只断几何与 touch-action，本条断真实拖拽行为面）
 * - TP-12：**tab 触屏指针拖排**（TabBar pointer 状态机 drag 分支）——原位拒 /
 *   普通区受理（含拖拽中落点指示）/ 越入 pinned 区拒（回弹）/ pinned 越区尾拒
 *   （同一 reorderIds 数学与 HTML5 drop 共用）
 * - TP-13：**tab 长按菜单**（同一状态机 menu 分支，与 drag 互斥）——无位移按住
 *   500ms 开既有右键菜单、松手不重排不关菜单、拖动中不触发菜单
 * - TP-14：**pointercancel 清理**——合成 pointer 序 pending/drag 两态被 cancel：
 *   计时器清（菜单永不出现）、拖拽指示清、序不变；后续真实手势不受污染
 * - TP-15（评审 F3，2026-12-23）：**拖拽中被拖 tab 卸载失连自愈**——A 指拖 X 途中
 *   B 指（鼠标 click 通道，不经状态机）关掉 X → 捕获随卸载隐式释放、A 指 up 落条外
 *   无人收尾 → ptrId 滞留楔死；下一次 ptrDown 探测起始元素 isConnected 失连即清残态
 *   接管，后续真实长按照常开菜单
 *
 * 装置复用（不新造）：目录注入 openLocalDir（b-filetree-src-remove/b-sidebar-roots
 * 同款 __vvOpenDirImpl + webkitRelativePath 通道——先例均为文件内局部函数未导出，
 * 随例复制同款体）；设置管线 openSettings/gotoGroup/applySettings/closeSettings
 * （e2e/settings-center.ts）；抽屉 openDrawerIfNarrow/closeDrawerIfOpened
 * （e2e/drawer.ts）；菜单 openMenu（e2e/tabbar-menu.ts，含 T13b 委托监听就绪锚）；
 * CDP 触摸合成 openTouchSession/touchDrag/centerOf（e2e/touch.ts，Task 8 新增
 * helper——UFB-08c touchGesture 的可导入版，探针实证语义见该文件头注）。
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

// ---------- TP-11..14（2026-12-22 残余收口 Task 8，P-E4 触屏真实手势面）----------
//
// TP-11..14 域内装置：tab 名序读取 / 右键开菜单 / 菜单项点击是 t-tab-actions 的
// openTabMenu/runMenuItem/tabNames 同款体（spec 之间禁互导，域内复制）；CDP 触摸
// 合成走 e2e/touch.ts 共享 helper（openTouchSession 跨帧读 DOM 面供落点指示断言）。

/** 当前 tab 名序（DOM 序 = 组内序；t-tab-actions tabNames 同款） */
function tabNames(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.vv-tab .vv-tab-name')].map((el) => (el.textContent ?? '').trim())
  );
}

/** 右键打开 tab 菜单（t-tab-actions openTabMenu 同款） */
async function openTabMenu(page: Page, name: string): Promise<void> {
  await tabNamed(page, name).click({ button: 'right' });
  await expect(page.locator('.vv-tabctx')).toBeVisible();
}

/** 菜单项精确定位 + 点击（t-tab-actions runMenuItem 同款：exact 防「关闭」被
 * 「关闭其他」吞） */
async function runMenuItem(page: Page, label: string): Promise<void> {
  await page.getByRole('menuitem', { name: label, exact: true }).click();
  await expect(page.locator('.vv-tabctx')).toHaveCount(0);
}

test('TP-11：把手触屏真实拖宽——CDP touch 拖拽 clamp 预览/松手落盘/reload 恢复（P-E4）', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '把手 display:block 只在 ≥901px 段（TP-09 §3.3 同口径：mobile 375px 恒 display:none）'
  );
  // CDP 触摸模拟（TP-03 同款口径：enable 不 disable、独立 page 隔离）——把手热区
  // 随触屏档案升到 24px（data-touch=on），触摸起点坐标可靠
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await waitAppMounted(page);
  await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
  await expect(page.locator('.vv-colhandle')).toHaveCount(2);

  // 渲染宽读数走内联 --vv-side-w（boundingBox 含 1px 边框恒 +1，260 → 实测 261）
  const leftWOf = (): Promise<number> =>
    page.evaluate(() =>
      parseFloat((document.querySelector('.vv-side') as HTMLElement).style.getPropertyValue('--vv-side-w'))
    );
  const savedLeftW = (): Promise<number | undefined> =>
    page.evaluate(
      () =>
        (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { layout?: { leftWidth?: number } }).layout
          ?.leftWidth
    );
  expect(await leftWOf()).toBe(260); // 默认宽锚（DEFAULT_LAYOUT.leftWidth）

  // ① 触屏拖宽 +400：拖拽中实时预览已达 clamp 上限 480（拖拽途中学不写盘），松手落盘
  const h = await centerOf(page, '.vv-colhandle[data-side="left"]');
  const s = await openTouchSession(page);
  await s.send('touchStart', [{ x: h.x, y: h.y }]);
  await s.send('touchMove', [{ x: h.x + 200, y: h.y }]);
  await s.send('touchMove', [{ x: h.x + 400, y: h.y }]);
  await touchSettle(page); // 派发晚于 send 返回（touch.ts 头注），读预览宽前等两帧
  expect(await leftWOf()).toBe(480); // 拖拽中实时预览（260+400 → clampWidth 480）
  // 拖拽途中学不写盘：松手前落盘值仍是初始态（未初始化落盘则 undefined）
  const during = await savedLeftW();
  expect(during === undefined || during === 260).toBe(true);
  await s.send('touchEnd', []);
  await s.close();
  expect(await savedLeftW()).toBe(480); // 松手 updateLayout 落盘
  expect(await leftWOf()).toBe(480);

  // ② 反向拖 -400：clamp 下限 180（把手随左栏加宽右移，拖拽前重取中心）
  const h2 = await centerOf(page, '.vv-colhandle[data-side="left"]');
  await touchDrag(page, { x: h2.x, y: h2.y }, { x: h2.x - 400, y: h2.y }, 4);
  await touchSettle(page);
  expect(await leftWOf()).toBe(180); // 480-400=80 → clamp 下限
  expect(await savedLeftW()).toBe(180);

  // ③ reload：持久宽恢复（localStorage → sanitizeLayout → 渲染）
  await page.reload();
  await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
  expect(await leftWOf()).toBe(180);
  expect(await savedLeftW()).toBe(180);
});

test('TP-12：tab 触屏指针拖排——原位拒/普通区受理（含指示）/越入 pinned 区拒/pinned 越区尾拒（P-E4）', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '375px 下多 tab 横向滚动拖拽坐标不可靠——桌面基准（TA-02/THEME-03 惯例）；触屏语义由 CDP touch 注入（touch.ts 探针实证：pointerType=touch）'
  );
  await waitAppMounted(page);
  await openLocalDir(
    page,
    [
      { name: 'aa.txt', content: 'alpha body\n' },
      { name: 'bb.txt', content: 'beta body\n' },
      { name: 'cc.txt', content: 'gamma body\n' },
      { name: 'dd.txt', content: 'delta body\n' }
    ],
    'ttab'
  );
  for (const name of ['aa.txt', 'bb.txt', 'cc.txt', 'dd.txt']) await openFileTab(page, name);
  // 固定 cc（鼠标右键路径与触屏互不相干——pin 语义既有 TA 锚承载，此处只造 pinned 区）
  await openTabMenu(page, 'cc.txt');
  await runMenuItem(page, '固定');
  await expect.poll(() => tabNames(page)).toEqual(['cc.txt', 'ttab', 'aa.txt', 'bb.txt', 'dd.txt']);

  const s = await openTouchSession(page);
  const centerOfTab = async (name: string): Promise<{ x: number; y: number }> =>
    centerOf(page, `.vv-tab:has(.vv-tab-name:text-is("${name}"))`);

  // ① 原位拒：aa 起拖 +12px（跨 8px 阈值，仍在 aa 内）——fromId===toId 拒、无指示、松手序不变
  const c1 = await centerOfTab('aa.txt');
  await s.send('touchStart', [{ x: c1.x, y: c1.y }]);
  await s.send('touchMove', [{ x: c1.x + 12, y: c1.y }]);
  await touchSettle(page);
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0);
  await s.send('touchEnd', []);
  await expect.poll(() => tabNames(page)).toEqual(['cc.txt', 'ttab', 'aa.txt', 'bb.txt', 'dd.txt']);

  // ② 普通区受理：bb 拖到 ttab 左沿（第一个普通位 = pinned 区尾之后）——拖拽中落点
  //    指示在 ttab 且 before=true，松手提交 [cc,bb,ttab,aa,dd]
  const c2 = await centerOfTab('bb.txt');
  await s.send('touchStart', [{ x: c2.x, y: c2.y }]);
  const ttabBox = await page.locator('.vv-tab', { hasText: 'ttab' }).boundingBox();
  expect(ttabBox).not.toBeNull();
  await s.send('touchMove', [{ x: ttabBox!.x + 4, y: ttabBox!.y + ttabBox!.height / 2 }]);
  await touchSettle(page);
  const indicator = page.locator('.vv-tab-dragover');
  await expect(indicator).toHaveCount(1);
  await expect(indicator).toHaveAttribute('data-drop-before', 'true');
  await expect(indicator.locator('.vv-tab-name')).toHaveText('ttab');
  await s.send('touchEnd', []);
  await expect.poll(() => tabNames(page)).toEqual(['cc.txt', 'bb.txt', 'ttab', 'aa.txt', 'dd.txt']);
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0); // 松手指示清

  // ③ 越入 pinned 区拒（回弹）：aa 拖到 cc 左沿——插入点落 pinned 区内 → 拒、无指示、序不变
  const c3 = await centerOfTab('aa.txt');
  await s.send('touchStart', [{ x: c3.x, y: c3.y }]);
  const ccBox = await page.locator('.vv-tab', { hasText: 'cc.txt' }).boundingBox();
  expect(ccBox).not.toBeNull();
  await s.send('touchMove', [{ x: ccBox!.x + 4, y: ccBox!.y + ccBox!.height / 2 }]);
  await touchSettle(page);
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0);
  await s.send('touchEnd', []);
  await expect.poll(() => tabNames(page)).toEqual(['cc.txt', 'bb.txt', 'ttab', 'aa.txt', 'dd.txt']);

  // ④ pinned tab 越区尾拒：cc 拖到 ttab 右沿——插入点越过 pinned 区尾 → 拒、序不变
  const c4 = await centerOfTab('cc.txt');
  await s.send('touchStart', [{ x: c4.x, y: c4.y }]);
  const ttabBox2 = await page.locator('.vv-tab', { hasText: 'ttab' }).boundingBox();
  expect(ttabBox2).not.toBeNull();
  await s.send('touchMove', [{ x: ttabBox2!.x + ttabBox2!.width - 4, y: ttabBox2!.y + ttabBox2!.height / 2 }]);
  await touchSettle(page);
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0);
  await s.send('touchEnd', []);
  await expect.poll(() => tabNames(page)).toEqual(['cc.txt', 'bb.txt', 'ttab', 'aa.txt', 'dd.txt']);
  await s.close();
});

test('TP-13：tab 长按菜单——无位移 500ms 开既有右键菜单、松手不重排不关菜单、拖动中不触发（P-E4）', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '桌面基准（TA-02 惯例）；触屏语义由 CDP touch 注入，长按菜单互斥语义同 TP-12 装置'
  );
  await waitAppMounted(page);
  await openLocalDir(
    page,
    [
      { name: 'aa.txt', content: 'alpha body\n' },
      { name: 'bb.txt', content: 'beta body\n' }
    ],
    'ttab'
  );
  await openFileTab(page, 'aa.txt');
  await openFileTab(page, 'bb.txt');
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);

  const ctxMenu = page.locator('.vv-tabctx');
  const c = await centerOf(page, `.vv-tab:has(.vv-tab-name:text-is("aa.txt"))`);

  // ① 长按 650ms（>500ms 阈值）：既有右键菜单在按住中打开（非 contextmenu 事件通道——
  //    探针实证桌面 Chromium 长按无 contextmenu 合成，菜单由 pointer 状态机开启）
  const s = await openTouchSession(page);
  await s.send('touchStart', [{ x: c.x, y: c.y }]);
  await page.waitForTimeout(650);
  await expect(ctxMenu).toBeVisible();
  await expect(ctxMenu.getByRole('menuitem', { name: '关闭', exact: true })).toBeVisible();

  // ② 按住中小位移（≤slop）不转拖：无拖拽指示、菜单保持
  await s.send('touchMove', [{ x: c.x + 2, y: c.y }]);
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0);
  await expect(ctxMenu).toBeVisible();

  // ③ 松手：不重排、菜单不关（松手合成 click 被 pointer 状态机抑制——探针实证松手
  //    恒有 click 合成，若不抑制则落菜单首项「关闭」直接关 tab）
  await s.send('touchEnd', []);
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);
  await expect(ctxMenu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ctxMenu).toHaveCount(0);

  // ④ 拖动中不触发菜单（互斥）：起拖即位移 >8px → drag 分支，长按计时清，650ms 后无菜单
  const c2 = await centerOf(page, `.vv-tab:has(.vv-tab-name:text-is("bb.txt"))`);
  await s.send('touchStart', [{ x: c2.x, y: c2.y }]);
  await s.send('touchMove', [{ x: c2.x, y: c2.y + 40 }]); // 竖直下移出 tab 条
  await page.waitForTimeout(650);
  await expect(ctxMenu).toHaveCount(0);
  await s.send('touchEnd', []);
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);

  // ⑤ pending 期 slop 容忍（评审 F1）：菜单未开（pending 态）时 ≤8px 微动不取消长按
  //    计时——等 650ms 菜单照开且不转拖（②的微动走 menu 态早退分支，覆盖不到
  //    `dist <= PTR_MOVE_PX` 的 pending 分支；本腿把该分支钉住——阈值改坏此处先红）
  await s.send('touchStart', [{ x: c2.x, y: c2.y }]);
  await s.send('touchMove', [{ x: c2.x + 3, y: c2.y }]);
  await page.waitForTimeout(650);
  await expect(ctxMenu).toBeVisible();
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0);
  await s.send('touchEnd', []);
  await expect(ctxMenu).toBeVisible();
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);
  await page.keyboard.press('Escape');
  await expect(ctxMenu).toHaveCount(0);
  await s.close();
});

test('TP-14：pointercancel 清理——pending 计时清（菜单不出现）与 drag 态指示清、序不变，后续手势不受污染', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '桌面基准（TA-02 惯例）；cancel 用合成 PointerEvent 派发（CDP 无法直接注 pointercancel——滚动接管路径由溢出条横滑的浏览器行为承担，见 TP-12 受理门）'
  );
  await waitAppMounted(page);
  await openLocalDir(
    page,
    [
      { name: 'aa.txt', content: 'alpha body\n' },
      { name: 'bb.txt', content: 'beta body\n' }
    ],
    'ttab'
  );
  await openFileTab(page, 'aa.txt');
  await openFileTab(page, 'bb.txt');
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);

  const fire = (type: string, pointerId: number, x: number, y: number): Promise<void> =>
    page.evaluate(
      ({ type, pointerId, x, y }) => {
        const el = [...document.querySelectorAll('.vv-tab')].find((t) =>
          t.querySelector('.vv-tab-name')?.textContent?.includes('aa.txt')
        ) as HTMLElement;
        el.dispatchEvent(
          new PointerEvent(type, { pointerId, pointerType: 'touch', clientX: x, clientY: y, bubbles: true })
        );
      },
      { type, pointerId, x, y }
    );

  // ① pending 被 cancel：长按计时清——700ms 后菜单永不出现、序不变
  const c = await centerOf(page, `.vv-tab:has(.vv-tab-name:text-is("aa.txt"))`);
  await fire('pointerdown', 99, c.x, c.y);
  await page.waitForTimeout(100);
  await fire('pointercancel', 99, c.x, c.y);
  await page.waitForTimeout(700);
  await expect(page.locator('.vv-tabctx')).toHaveCount(0);
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);

  // ② drag 态被 cancel：拖拽指示清（dragFromId/dragOver 复位）、序不变
  const bb = await page.locator('.vv-tab', { hasText: 'bb.txt' }).boundingBox();
  expect(bb).not.toBeNull();
  await fire('pointerdown', 98, c.x, c.y);
  await fire('pointermove', 98, bb!.x + 4, bb!.y + bb!.height / 2); // 跨阈值转 drag，指示落 bb
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(1);
  await fire('pointercancel', 98, bb!.x + 4, bb!.y + bb!.height / 2);
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0);
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);

  // ③ 状态机未污染：真实 CDP 长按照常开菜单（cancel 后手势参数已复位）
  const s = await openTouchSession(page);
  const c2 = await centerOf(page, `.vv-tab:has(.vv-tab-name:text-is("bb.txt"))`);
  await s.send('touchStart', [{ x: c2.x, y: c2.y }]);
  await page.waitForTimeout(650);
  await expect(page.locator('.vv-tabctx')).toBeVisible();
  await s.send('touchEnd', []);
  await expect(page.locator('.vv-tabctx')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-tabctx')).toHaveCount(0);
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);
  await s.close();
});

test('TP-15：拖拽中被拖 tab 卸载失连自愈——状态机残态清后新指针可接管（评审 F3）', async ({
  page
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '桌面基准（TA-02 惯例）；卸载通道用鼠标点关闭钮（不经状态机，ptrDown 对 mouse 早退）'
  );
  await waitAppMounted(page);
  await openLocalDir(
    page,
    [
      { name: 'aa.txt', content: 'alpha body\n' },
      { name: 'bb.txt', content: 'beta body\n' }
    ],
    'ttab'
  );
  await openFileTab(page, 'aa.txt');
  await openFileTab(page, 'bb.txt');
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'aa.txt', 'bb.txt']);

  const s = await openTouchSession(page);
  const c = await centerOf(page, `.vv-tab:has(.vv-tab-name:text-is("aa.txt"))`);

  // ① A 指（CDP touch）拖 aa 起拖并悬到 bb 左沿——drag 态在场（指示落 bb）
  const bbBox = await page.locator('.vv-tab', { hasText: 'bb.txt' }).boundingBox();
  expect(bbBox).not.toBeNull();
  const bbPoint = { x: bbBox!.x + 4, y: bbBox!.y + bbBox!.height / 2 };
  await s.send('touchStart', [{ x: c.x, y: c.y }]);
  await s.send('touchMove', [bbPoint]);
  await touchSettle(page);
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(1);

  // ② B 指语义（鼠标路径，ptrDown 对 mouse 早退、click 不经状态机）点 aa 的关闭钮
  //    → aa 卸载：捕获随元素卸载隐式释放，A 指后续 move/up 落点无 tab 收尾 handler
  await tabNamed(page, 'aa.txt').locator('.vv-tab-close').click();
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'bb.txt']);

  // ③ A 指移到条外非 tab 面（状态栏）再抬起——pointerup 不落任何 .vv-tab，
  //    状态机收尾 handler 不被触发（楔死前置条件）
  await s.send('touchMove', [{ x: 640, y: 710 }]);
  await s.send('touchEnd', []);

  // ④ 失连自愈：残态（ptrId/ptrMode/dragFromId/dragOver）已被下一次 ptrDown 探测
  //    起始元素失连清理——后续真实触屏长按照常开菜单；无残留指示、无误重排
  const c2 = await centerOf(page, `.vv-tab:has(.vv-tab-name:text-is("bb.txt"))`);
  await s.send('touchStart', [{ x: c2.x, y: c2.y }]);
  await page.waitForTimeout(650);
  await expect(page.locator('.vv-tabctx')).toBeVisible();
  await expect(page.locator('.vv-tab-dragover')).toHaveCount(0);
  await s.send('touchEnd', []);
  await expect(page.locator('.vv-tabctx')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-tabctx')).toHaveCount(0);
  await expect.poll(() => tabNames(page)).toEqual(['ttab', 'bb.txt']);
  await s.close();
});

test('TP-16：状态栏手机档让位——≤600px 档 padding-left/right 40px + 右栏浮钮触控目标 ≥40px（P-C7）', async ({
  page
}, testInfo) => {
  await waitAppMounted(page);
  await openLocalDir(page, [{ name: 'solo.txt', content: 'solo body\n' }], 'src-c7');
  await openFileTab(page, 'solo.txt'); // 状态栏在 ViewerPane 内——须先有打开的文件
  const statusbar = page.locator('.vv-statusbar');
  await expect(statusbar).toBeVisible();

  if (testInfo.project.name === 'mobile') {
    // ≤600px 手机档（app.css @media 内 .vv-statusbar 规则）：两侧各让 40px——
    // 状态栏文本不再入浮钮之下（走查 medium 缺陷面：375×667 实测左右钮各压住
    // 行首/行尾 ~30px，让位修复后为 40px 档）
    await expect(statusbar).toHaveCSS('padding-left', '40px');
    await expect(statusbar).toHaveCSS('padding-right', '40px');
    // 右栏浮钮触控目标 ≥40px（TP-04 只锚 .vv-drawer-toggle——html[data-touch='on']
    // 升档规则同时覆盖两个浮钮，mobile 天然 coarse 即 40px 档）
    const box = await page.locator('.vv-right-toggle').boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(40);
    expect(box!.height).toBeGreaterThanOrEqual(40);
  } else {
    // 桌面基准（1280 宽，>600px 档）：基态 padding 2px 10px——证明 40px 让位由
    // ≤600px 断点门控，而非全局改值（双档对照）
    await expect(statusbar).toHaveCSS('padding-left', '10px');
    await expect(statusbar).toHaveCSS('padding-right', '10px');
  }
});
