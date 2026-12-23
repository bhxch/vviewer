import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, ensureRightDrawer, openDrawerIfNarrow } from './drawer';
import { openMenu } from './tabbar-menu';

/**
 * 布局与专注模式补强批（b-layout-zen-deep）：六批落地后的边界/负路径/组合交互。
 * 既有 b-layout-zen（LZ-01~07 桌面主路径 + mLZ-01~05 移动主路径）不重复，本文件
 * 只补其空隙，用例编号顺延：
 *
 * 桌面（chromium project）：
 * - LZ-08 双栏组合折叠 + 各自独立调宽后 reload 全量还原（LZ-01/02 均单面）
 * - LZ-09 拖拽实时预览通道：途中 CSS 变量即时变 + 越界途中即夹紧 + localStorage
 *   不落盘（松手才写）——LZ-02 只锚松手落盘值，预览/持久双通道与其负路径未锚
 * - LZ-10（已随顶栏退役移除）：chromeVisible 双条逆组合矩阵失去载体——标签栏
 *   为唯一可隐 chrome 条，单条隐藏/唤出/右键重显与全量还原锚并入 b-layout-zen
 *   LZ-03/LZ-07
 * - LZ-11 热区 1.5s 定时器竞态：窗口内重进取消已排定的收回（summonTemp 清定时器）、
 *   重进后持续钉住 temp 证明无早收、终离一次收回回归 off（无常驻临时条/闪烁）
 * - LZ-12 zen×overlay 组合矩阵：目录管理(Ctrl+Alt+M)/快速打开(Ctrl+P)/设置中心
 *   (Ctrl+,) 逐层 Esc 先关面板再退 zen（zenEscAction 完整锚；LZ-05 只锚设置中心）
 * - LZ-13 输入焦点放行：快速打开输入框聚焦态 Ctrl+Alt+Z 仍切 zen 且面板不被连带
 *   关闭——AppShell onKey 评审 L2「组合键置于 inField 判定之前」的有意语义
 *   （注意与「输入框内快捷键不触发」的直觉相反，非 inField 拦截面）
 * - LZ-15 .vv-status-picker 入册 OVERLAY_SELECTOR：zen 中开状态栏 picker，Esc 只关
 *   picker 不退 zen——桌面 Esc capture 相快照以该选择器判定「面板在场」，缺册会
 *   关面板+退 zen 双动作
 * - LZ-30 zen×浮层矩阵续：全局搜索（Ctrl+Shift+F）/ 文件内搜索（`/` 面板）/
 *   markdown 灯箱（body 级单例 overlay，点击注入 md 内图片打开）逐层 Esc 只关
 *   浮层不退 zen；无浮层 Esc 才退 zen 且双栏/tab 栏界面复原。灯箱 id
 *   #md-lightbox-overlay 须入册 OVERLAY_SELECTOR（包内 document Esc 摘除自身，
 *   AppShell capture 相须在动手前判「overlay 在场」，缺册会一次 Esc 连带退 zen）
 * - LZ-34 桌面宽视口无遮罩（D7 P-C4 桌面零变化约束）：.vv-drawer-backdrop 在
 *   overlay/zen 全程不在场（桌面无抽屉机制，遮罩只跟窄断点抽屉视觉走）
 *
 * 双 project：
 * - LZ-14 渲染器双入口接力：状态栏 picker 置 override → Tab 右键子菜单「自动」
 *   清除，两壳 ✓ 标记/指示器互相同步（candidatesOf 同源；TA-09/OPEN-08 各壳单测
 *   的跨壳组合，jsonl 载体）
 *
 * 移动（mobile project）：
 * - mLZ-06 zen 链加深：进 zen → reload（守卫存活）→ Ctrl+, 开面板 → 返回键关面板
 *   （守卫重压）→ 返回键退 zen → toggles 回归 + 抽屉复用（mLZ-02/03/04 的次序组合）
 *
 * 窄视口（375×667，双 project）：
 * - LZ-31 抽屉 × overlay 叠加（P-C4）：左抽屉打开时开设置中心 / 快速打开 /
 *   全局搜索（键盘通道三浮层）——overlay 可见、抽屉保持开态、遮罩垫底在场、
 *   无横向溢出；Esc 只关浮层、抽屉与遮罩状态不变；最后收抽屉。融合菜单腿
 *   实测定形（评审 F1）：无键盘通道、触发钮在 tabbar 被抽屉本体（z 20，DOM 序
 *   在遮罩后=同档后绘在上）覆盖，「抽屉开 × tbmenu-pop 开」叠加窄视口不可达
 *   ——锚拦截面（触发钮点位 elementsFromPoint 首位 .vv-side / closest 命中）+
 *   收抽屉后可达 + Esc 只关菜单。产品语义注：抽屉开合位独立于 overlay 状态
 *  （打开 overlay 不自动收抽屉）。
 * - LZ-32 抽屉遮罩（D7 P-C4）：关态遮罩不在场；开态遮罩垫底在场；点遮罩（抽屉
 *   外）收抽屉且遮罩撤场；复开复点通道可重复；全程无横向溢出、zen 零联动。
 * - LZ-33 Esc 优先级链（overlay → 抽屉 → zen）：抽屉开无浮层 Esc 只关抽屉不退
 *   zen；浮层在场 Esc 只关浮层（抽屉+遮罩保持）；双抽屉同关；zen 中抽屉态遮罩
 *   撤场、Esc 退 zen 且退出还原进入前开合（遮罩回归）。
 *
 * 共享装置说明：本文件自带 waitApp/layoutOf/barState/chromeMenuItem/hoverTabEdge/
 * dropFile 局部副本（b-layout-zen 与 t-open-with 同款，spec 间不互 import 的惯例）。
 */

/** 读取持久化 layout 节（vviewer:settings） */
function layoutOf(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(
    () =>
      (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { layout?: Record<string, unknown> })
        .layout ?? {}
  );
}

/** chrome 条状态：className + computed visibility（chrome-off 断言不用 isVisible） */
function barState(page: Page, selector: string): Promise<{ cls: string; visibility: string }> {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el === null) return { cls: '', visibility: 'absent' };
    return { cls: el.className, visibility: getComputedStyle(el).visibility };
  }, selector);
}

/** 左抽屉开态：shell.drawer 在场且 .vv-side 落定（fixed + transform none）。
 * LZ-31/32/33 窄视口共用（LZ-34 桌面不消费——桌面无抽屉机制）。 */
function drawerOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const shell = document.querySelector('.vv-shell');
    const side = document.querySelector('.vv-side');
    if (shell === null || side === null) return false;
    const cs = getComputedStyle(side);
    return shell.classList.contains('drawer') && cs.position === 'fixed' && cs.transform === 'none';
  });
}

/** 页面级横向溢出判据（375 视口下 documentElement.scrollWidth 不得超视口 + 1px 容差） */
function noHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

/** 键盘快捷键开浮层（自校验重试：合成键早于 AppShell window keydown 监听挂载会丢）。
 * 窄视口（LZ-31~33）与桌面（LZ-34）共用。 */
async function openOverlayByKey(page: Page, key: string, selector: string): Promise<void> {
  await expect(async () => {
    if ((await page.locator(selector).count()) === 0) {
      await page.keyboard.press(key);
    }
    await expect(page.locator(selector)).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 10_000, intervals: [150, 300, 500] });
}

/** 等应用挂载（AppShell 渲染出标签栏；顶栏退役 Task 3 后壳锚唯一）+ window 监听就绪锚：
 * 负载下标签栏入 DOM 可先于 AppShell 的 svelte:window drop/keydown 监听挂载——空窗内的
 * 合成 drop（LZ-15 dropFile）与首个快捷键（LZ-13 Ctrl+P）即永久丢失、断言时限救不回。
 * 移植 t-open-with waitAppMounted 已验证装置（OPEN-01/02/06 根治点）：EventTarget 包装
 * 在 window 出现 drop 监听时置位，expect.poll 等到置位再放行（单评估即放行的
 * waitForFunction 不用）。 */
async function waitApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__vvDropListenerReady = false;
    const orig = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type: string, ...rest: unknown[]) {
      if (this === window && type === 'drop') w.__vvDropListenerReady = true;
      return (orig as (...a: unknown[]) => void).apply(this, [type, ...rest]);
    };
  });
  await page.goto('/');
  await expect(page.locator('.vv-tabbar')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Record<string, unknown>).__vvDropListenerReady === true), {
      timeout: 20_000,
      message: 'svelte:window drop 监听未挂载（应用 boot 未完成）'
    })
    .toBe(true);
}

/** 右键标签栏非条目区（.vv-tabbar-manage）打开 chrome 菜单并点指定条目（顶栏退役
 * 后唯一触发面，b-layout-zen 同款挂点） */
async function chromeMenuItem(page: Page, label: string): Promise<void> {
  await page.locator('.vv-tabbar-manage').click({ button: 'right' });
  await page.locator('.vv-chromemenu button', { hasText: label }).click();
}

/** 把指针从内容区移入标签栏边缘热区（两段移动保证 pointerenter 触发） */
async function hoverTabEdge(page: Page): Promise<void> {
  const edge = await page.locator('.vv-edge[data-edge="tab"]').boundingBox();
  expect(edge).not.toBeNull(); // 热区未挂载时在此快速失败，不拿 null 算 NaN 坐标
  await page.mouse.move(400, 300);
  await page.mouse.move(edge!.x + edge!.width / 2, edge!.y + edge!.height / 2);
}

/** 1×1 PNG（data URI 内嵌图片夹具；b-markdown-html-docs-helpers 同源 base64，
 *  spec 间不互 import 的惯例下本文件内联副本） */
const PIXEL_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** 中缝把手拖拽（桌面断点）：dx>0 左栏增宽 / 右栏减宽（同一条增量数学取反） */
async function dragHandle(page: Page, side: 'left' | 'right', dx: number): Promise<void> {
  const box = (await page.locator(`.vv-colhandle[data-side="${side}"]`).boundingBox())!;
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
}

interface DropPayload {
  name: string;
  type: string;
  content?: string;
}

/** 合成 drop 注入单文件并等 tab 激活（t-open-with 同款通道） */
async function dropFile(page: Page, payload: DropPayload): Promise<void> {
  await page.evaluate((p) => {
    const file = new File([p.content ?? ''], p.name, { type: p.type });
    const dt = new DataTransfer();
    dt.items.add(file);
    window.dispatchEvent(
      new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })
    );
  }, payload);
  // tab 激活放宽 20s（t-open-with dropFile 同批注记）：并发负载下瞬态超时兜底
  await expect(page.locator('.vv-tab.active', { hasText: payload.name })).toBeVisible({
    timeout: 20_000
  });
}

// ---------------------------------------------------------------- 桌面（chromium）

test.describe('布局与 zen 补强（桌面）', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'chromium', '桌面视口专属（仅 chromium project）');
  });

  test('LZ-08：双栏组合折叠 + 各自独立调宽后 reload 全量还原', async ({ page }) => {
    await waitApp(page);

    // 左 +60 → 320、右 -70 → 300：两栏增量数学各自独立（右栏向左拖增宽）
    await dragHandle(page, 'left', 60);
    expect(await layoutOf(page)).toMatchObject({ leftWidth: 320 });
    await dragHandle(page, 'right', -70);
    expect(await layoutOf(page)).toMatchObject({ rightWidth: 300 });

    // 双栏同时折叠：双竖条上岗
    await page.locator('.vv-collapse-left').click();
    await page.locator('.vv-collapse-right').click();
    await expect(page.locator('.vv-strip[data-side="left"]')).toBeVisible();
    await expect(page.locator('.vv-strip[data-side="right"]')).toBeVisible();

    // reload 全量还原：折叠态 + 两宽各自保留（四字段互不挤占）
    await page.reload();
    await expect(page.locator('.vv-strip[data-side="left"]')).toBeVisible();
    await expect(page.locator('.vv-strip[data-side="right"]')).toBeVisible();
    expect(await layoutOf(page)).toMatchObject({
      leftCollapsed: true,
      rightCollapsed: true,
      leftWidth: 320,
      rightWidth: 300
    });

    // 双竖条展开：还原的是折叠位而非默认宽（320/300 经内联 CSS 变量回 DOM）
    await page.locator('.vv-strip[data-side="left"] .vv-strip-expand').click();
    await page.locator('.vv-strip[data-side="right"] .vv-strip-expand').click();
    await expect(page.locator('.vv-colhandle[data-side="left"]')).toBeVisible();
    await expect(page.locator('.vv-colhandle[data-side="right"]')).toBeVisible();
    await expect(page.locator('.vv-side')).toHaveAttribute('style', /--vv-side-w:\s*320px/);
    await expect(page.locator('.vv-right')).toHaveAttribute('style', /--vv-right-w:\s*300px/);
    expect(await layoutOf(page)).toMatchObject({ leftCollapsed: false, rightCollapsed: false });
  });

  test('LZ-09：拖拽实时预览——途中 CSS 变量即时夹紧且不落盘，松手才写', async ({ page }) => {
    test.setTimeout(60_000);
    await waitApp(page);

    // 按下后小步 +30：预览 290（未越界的实时跟踪），localStorage 未写
    //（layoutOf 的 {} 即「未落盘」形态：新会话产品启动不落盘 settings，layout 节缺省；
    // 对照组在松手后——落盘值出现即预览/持久双通道分离的行为锚）
    const box = (await page.locator('.vv-colhandle[data-side="left"]').boundingBox())!;
    const y = box.y + box.height / 2;
    const x0 = box.x + box.width / 2;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(x0 + 30, y, { steps: 2 });
    await expect(page.locator('.vv-side')).toHaveAttribute('style', /--vv-side-w:\s*290px/);
    expect(await layoutOf(page)).toEqual({});

    // 拉到远超上界（+700）：预览途中即夹紧上界 480，仍未落盘
    await page.mouse.move(x0 + 700, y, { steps: 4 });
    await expect(page.locator('.vv-side')).toHaveAttribute('style', /--vv-side-w:\s*480px/);
    expect(await layoutOf(page)).toEqual({});

    // 拉到视口最左（负增量）：预览即夹紧下界 180；松手才一次性落盘
    await page.mouse.move(2, y, { steps: 4 });
    await expect(page.locator('.vv-side')).toHaveAttribute('style', /--vv-side-w:\s*180px/);
    expect(await layoutOf(page)).toEqual({});
    await page.mouse.up();
    expect(await layoutOf(page)).toMatchObject({ leftWidth: 180 });

    // 右栏负值负路径：向右拖 200（230-200=30 → 预览夹下界 160），松手落盘 160
    const rb = (await page.locator('.vv-colhandle[data-side="right"]').boundingBox())!;
    const ry = rb.y + rb.height / 2;
    const rx = rb.x + rb.width / 2;
    await page.mouse.move(rx, ry);
    await page.mouse.down();
    await page.mouse.move(rx + 200, ry, { steps: 4 });
    await expect(page.locator('.vv-right')).toHaveAttribute('style', /--vv-right-w:\s*160px/);
    expect(await layoutOf(page)).toMatchObject({ rightWidth: 230 });
    await page.mouse.up();
    expect(await layoutOf(page)).toMatchObject({ rightWidth: 160 });
  });

  test('LZ-11：热区 1.5s 定时器竞态——窗口内重进取消收回、终离一次收回（无常驻条）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    await chromeMenuItem(page, '隐藏标签栏');
    expect((await barState(page, '.vv-tabbar')).cls).toContain('vv-chrome-off');

    // 唤出后移开（排定 1.5s 收回），~600ms 处重进：summonTemp 应清未决定时器
    await hoverTabEdge(page);
    expect((await barState(page, '.vv-tabbar')).cls).toContain('vv-chrome-temp');
    await page.mouse.move(400, 300);
    let reentered = false;
    const leftAt = Date.now();
    await expect.poll(async () => {
      // 窗口内（<1.5s）temp 必须一直在——若提前收回，此处先炸
      expect((await barState(page, '.vv-tabbar')).cls).toContain('vv-chrome-temp');
      if (!reentered && Date.now() - leftAt >= 600) {
        reentered = true;
        await hoverTabEdge(page);
      }
      return reentered;
    }, { timeout: 5_000 }).toBe(true);
    expect(reentered, '重进须发生在 1.5s 窗口内（轮询节奏异常时此锚先炸）').toBe(true);

    // 重进后持续钉住 temp ≥2.1s：首离排定的定时器若未被清除，至迟 1.5s 处已收回
    const reenteredAt = Date.now();
    await expect.poll(async () => {
      expect((await barState(page, '.vv-tabbar')).cls).toContain('vv-chrome-temp');
      return Date.now() - reenteredAt;
    }, { timeout: 6_000 }).toBeGreaterThanOrEqual(2_100);

    // 终离一次：1.5s 内收回且回归 off 隐藏态（清定时器语义，无残留临时条）
    await page.mouse.move(400, 300);
    await expect
      .poll(async () => (await barState(page, '.vv-tabbar')).cls, { timeout: 4_000 })
      .not.toContain('vv-chrome-temp');
    expect((await barState(page, '.vv-tabbar')).cls).toContain('vv-chrome-off');
  });

  test('LZ-12：zen×overlay 组合矩阵——目录管理/快速打开/设置中心逐层 Esc 先关面板再退 zen', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    await page.mouse.move(400, 300);
    await page.keyboard.press('Control+Alt+z');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // 目录管理（Ctrl+Alt+M，OVERLAY_SELECTOR 第二员）：Esc 只关管理页
    await page.keyboard.press('Control+Alt+m');
    const mounts = page.locator('.vv-mounts-manager');
    await expect(mounts).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mounts).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // 快速打开（Ctrl+P）：Esc 只关面板
    await page.keyboard.press('Control+p');
    const quick = page.locator('.vv-quickopen');
    await expect(quick).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(quick).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // 设置中心（Ctrl+,）：Esc 只关设置页；无面板 Esc 才退 zen
    await page.keyboard.press('Control+,');
    await expect(page.locator('.vv-settings-center')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-settings-center')).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    expect(await layoutOf(page)).toMatchObject({ zen: false });
  });

  test('LZ-13：输入焦点放行——快速打开输入框聚焦态 Ctrl+Alt+Z 仍切 zen（组合键先于 inField）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    const input = page.locator('.vv-quickopen-input');
    // 计时型抖动加固：高负载下首个 Ctrl+P 可能早于 AppShell keydown 监听挂载（effect
    // 挂载晚于 waitApp 的 tabbar 可见锚）而丢失——面板未出现才补按（toggle 语义，已开
    // 再按会关），断言可重试
    await expect(async () => {
      if (!(await input.isVisible())) await page.keyboard.press('Control+p');
      await expect(input).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(input).toBeFocused();
    await input.fill('zen');

    // 焦点在输入框：Ctrl+Alt+Z 仍切换 zen（AppShell 评审 L2 有意语义——组合键不被
    // inField 拦截），且快速打开面板不被连带关闭（zen 只翻 zen 字段）
    await page.keyboard.press('Control+Alt+z');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    expect(await layoutOf(page)).toMatchObject({ zen: true });
    await expect(page.locator('.vv-quickopen')).toBeVisible();

    // Esc 面板优先：先关快速打开，zen 保持；再次 Esc 退 zen
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-quickopen')).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    expect(await layoutOf(page)).toMatchObject({ zen: false });
  });

  test('LZ-15：.vv-status-picker 入册 OVERLAY_SELECTOR——zen 中开 picker，Esc 只关 picker 不退 zen', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    await dropFile(page, { name: 'picker-zen.txt', type: 'text/plain', content: 'picker zen body\n' });
    await expect(page.locator('.vv-code-pre')).toContainText('picker zen body', { timeout: 20_000 });

    // 进 zen（状态栏属内容区不隐）：开状态栏 picker
    await page.mouse.move(400, 300);
    await page.keyboard.press('Control+Alt+z');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await page.locator('.vv-status-openwith').click();
    const picker = page.locator('.vv-status-picker');
    await expect(picker).toBeVisible();

    // Esc：picker 关（ViewerPane 自有 window handler 同步动作），zen 不动——
    // capture 相快照按 OVERLAY_SELECTOR 判「面板在场」，缺册会连带退 zen（双动作）
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // 无面板 Esc → 退 zen
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
  });

  test('LZ-30：zen×浮层 Esc 顺序——全局搜索/文件内搜索/灯箱逐层只关浮层，无浮层才退 zen 并复原界面', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);

    // 含图 markdown 经 drop 注入并自动激活：既作文件内搜索载体，也作灯箱点击触发面
    await dropFile(page, {
      name: 'zen-overlays.md',
      type: 'text/markdown',
      content: `# zen overlays\n\nneedle line\n\n![像素图](data:image/png;base64,${PIXEL_PNG_B64})\n`
    });
    await expect(page.locator('.vv-markdown')).toBeVisible({ timeout: 20_000 });
    const lightboxImg = page.locator('.vv-markdown img[data-md-lightbox]').first();
    await expect(lightboxImg).toBeVisible({ timeout: 20_000 });

    // 进 zen
    await page.mouse.move(400, 300);
    await page.keyboard.press('Control+Alt+z');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    expect(await layoutOf(page)).toMatchObject({ zen: true });

    // ① 全局搜索（AppShell 自有状态）：Esc 只关 .vv-gsearch，zen 保持
    await page.keyboard.press('Control+Shift+f');
    const gsearch = page.locator('.vv-gsearch');
    await expect(gsearch).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(gsearch).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // ② 文件内搜索（.vv-search-panel，ViewerPane 浮层）：聚焦落回查看器后 `/` 打开；
    //    高负载下首按可能早于焦点还原送达而丢失，重试式触发（LZ-13 同款）
    const searchPanel = page.locator('.vv-search-panel');
    await expect(async () => {
      if (!(await searchPanel.isVisible())) await page.keyboard.press('/');
      await expect(searchPanel).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(searchPanel).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // ③ markdown 灯箱（body 级单例 overlay，包内 document keydown 摘除自身）：
    //    点图打开 → Esc 只关灯箱，zen 保持（OVERLAY_SELECTOR 入册 #md-lightbox-overlay）
    const overlay = page.locator('#md-lightbox-overlay');
    await lightboxImg.click();
    await expect(overlay).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // 无浮层 Esc → 退 zen；zen 中隐藏的双栏/tab 栏界面复原
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    expect(await layoutOf(page)).toMatchObject({ zen: false });
    await expect(page.locator('.vv-side')).toBeVisible();
    await expect(page.locator('.vv-right')).toBeVisible();
    await expect(page.locator('.vv-tabbar')).toBeVisible();
    await expect(page.locator('.vv-markdown')).toBeVisible();
  });

  test('LZ-34：桌面宽视口无遮罩——overlay/zen 全程 .vv-drawer-backdrop 不在场（D7 桌面零变化约束）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    const backdrop = page.locator('.vv-drawer-backdrop');
    // 桌面无抽屉机制（drawers 恒 CLOSED：浮钮 display:none、zen 浮钮桌面分支不动
    // 抽屉开合位）→ 遮罩判定（断点 × 开合）恒 false，{#if} 门不开
    await expect(backdrop).toHaveCount(0);

    // 设置中心 overlay 开/关：遮罩不随浮层出现（遮罩只跟抽屉视觉走，与 overlay 独立）
    await openOverlayByKey(page, 'Control+,', '.vv-settings-center');
    await expect(backdrop).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-settings-center')).toHaveCount(0);
    await expect(backdrop).toHaveCount(0);

    // zen 进/出：同上（自校验重试进 zen——首键早于监听挂载会丢，LZ-13 口径；
    // 重试门以 zen 计数为准防 toggle 双翻转）
    await expect(async () => {
      if ((await page.locator('.vv-shell.zen').count()) === 0) {
        await page.keyboard.press('Control+Alt+z');
      }
      await expect(page.locator('.vv-shell.zen')).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 10_000, intervals: [150, 300, 500] });
    await expect(backdrop).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await expect(backdrop).toHaveCount(0);
  });

  test('LZ-35：zen × 非浮层 viewer 内容——HTML 沙箱 iframe 在 zen 中照常渲染；代码大纲经 zen 目录入口放行、退出后右栏视图复原（P-D8）', async ({
    page
  }, testInfo) => {
    testInfo.skip(
      testInfo.project.name !== 'chromium',
      '桌面右栏 in-flow 几何面（zen 目录入口放行 = data-zen-side flex 通道）；mobile 375px 的 zen 目录入口走右抽屉通道（LZ-23/mTOC-03 承载其几何面），本条不重复——用例级取舍，非规则豁免'
    );
    test.setTimeout(90_000);
    await waitApp(page);

    // ── 腿① HTML 沙箱：.html 文档的沙箱 iframe 是查看器内容（in-flow），zen 不动 ──
    await dropFile(page, {
      name: 'zen-sandbox.html',
      type: 'text/html',
      content: '<!DOCTYPE html><html><body><p id="sb">沙箱正文</p></body></html>'
    });
    const frame = page.locator('.vv-html-frame');
    await expect(frame).toBeVisible({ timeout: 20_000 });
    // 沙箱契约不因 zen 变化（偏差 #1 现状：sandbox 无 allow-same-origin 的父页可读形态）
    expect(await frame.getAttribute('sandbox')).not.toBeNull();

    await page.keyboard.press('Control+Alt+z');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    // zen 中 iframe 照常在场（chrome 覆盖只隐侧栏/浮钮，不动查看器内容）
    await expect(frame).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await expect(frame).toBeVisible();

    // ── 腿② 代码大纲：右面板 in-flow 面板（非浮层），zen 经目录入口放行 ──
    await dropFile(page, {
      name: 'zen-outline.py',
      type: 'text/x-python',
      content: [
        'class Calculator:',
        '    def add(self, a, b):',
        '        return a + b',
        '',
        '    def run(self):',
        '        return self.add(1, 2)',
        '',
        'def top_level():',
        '    return 0',
        '',
        'def helper():',
        '    return 1',
        ''
      ].join('\n')
    });
    await expect(page.locator('.vv-code-pre')).toBeVisible({ timeout: 20_000 });
    // 大纲到货（OUT 域同信号：右栏切换器出现 = onoutline 上行链路全通）；
    // 默认落位：有大纲 → 目录视图（outlineDefinitions 非空 → TocView 大纲分支）
    await expect(page.locator('.vv-right-switch')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-right-switch-btn', { hasText: '目录' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.locator('.vv-outline li')).toHaveCount(5);

    await page.keyboard.press('Control+Alt+z');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await expect(page.locator('.vv-right')).toBeHidden(); // zen chrome 覆盖右栏
    // zen 目录入口浮钮放行右栏（目录数据非空 → 双浮钮在场）；右面板锁目录视图
    await page.locator('.vv-zen-toc-right').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="right"]')).toHaveCount(1);
    await expect(page.locator('.vv-right')).toBeVisible();
    // 大纲在 zen 放行的右面板中照常渲染（5 行随动）；栏内切换器被 zen 规则隐藏
    await expect(page.locator('.vv-outline')).toBeVisible();
    await expect(page.locator('.vv-outline li')).toHaveCount(5);
    await expect(page.locator('.vv-right-switch')).toBeHidden();
    // Esc 只关 zen 侧（不退 zen）→ 右栏回隐；再 Esc 退 zen
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await expect(page.locator('.vv-shell.zen[data-zen-side="right"]')).toHaveCount(0);
    await expect(page.locator('.vv-right')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    // 退出复原：rightView 会话态未被 zen 派生改写（关闭侧零污染）→ 大纲视图回归
    await expect(page.locator('.vv-right')).toBeVisible();
    await expect(page.locator('.vv-outline')).toBeVisible();
    await expect(page.locator('.vv-outline li')).toHaveCount(5);
  });
});

// ---------------------------------------------------------------- 双 project

test.describe('渲染器双入口接力（chromium + mobile）', () => {
  test('LZ-14：状态栏 picker 置 override → Tab 子菜单「自动」清除，两壳 ✓/指示器同步', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    await dropFile(page, {
      name: 'relay.jsonl',
      type: 'application/jsonl',
      content: '{"n":1}\n{"n":2}\n'
    });
    await expect(page.locator('.vv-jsonl-card').first()).toBeVisible({ timeout: 20_000 });

    // 壳 A（状态栏指示器浮层）：置 override code——即时重渲染 + 指示器跟随
    const btn = page.locator('.vv-status-openwith');
    await expect(btn).toContainText('打开方式: JSON Lines');
    await btn.click();
    const picker = page.locator('.vv-status-picker');
    await expect(picker.getByRole('menuitem', { name: '✓ 自动（按扩展名）' })).toBeVisible();
    // spec 2026-10-23 §3.1 markdown 恒兜底：jsonl 类候选同样在 code 与 hex 间含 Markdown
    await expect(picker.getByRole('menuitem', { name: 'Markdown' })).toBeVisible();
    await picker.getByRole('menuitem', { name: '代码/文本' }).click();
    await expect(page.locator('.vv-code-pre')).toBeVisible({ timeout: 20_000 });
    await expect(btn).toContainText('打开方式: 代码/文本');

    // 壳 B（Tab 右键子菜单）：✓ 已跨壳同步（candidatesOf 同源）；「自动」清 override
    await page.locator('.vv-tab.active').click({ button: 'right' });
    await expect(page.locator('.vv-tabctx')).toBeVisible();
    await page.getByRole('menuitem', { name: '打开方式' }).click();
    const sub = page.locator('.vv-tabctx-sub');
    await expect(sub).toBeVisible();
    await expect(sub.getByRole('menuitem', { name: '✓ 代码/文本' })).toBeVisible();
    await sub.getByRole('menuitem', { name: '自动（按扩展名）' }).click();
    await expect(page.locator('.vv-tabctx')).toHaveCount(0);
    await expect(page.locator('.vv-jsonl-card').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vv-code-pre')).toHaveCount(0);
    await expect(btn).toContainText('打开方式: JSON Lines');

    // 壳 A 复读：✓ 回到「自动」（清除在两壳一致）；Esc 收口
    await btn.click();
    await expect(picker.getByRole('menuitem', { name: '✓ 自动（按扩展名）' })).toBeVisible();
    await expect(picker.getByRole('menuitem', { name: '代码/文本' })).toBeVisible();
    await expect(picker.getByRole('menuitem', { name: '代码/文本' })).not.toHaveAttribute(
      'aria-current',
      'true'
    );
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- 移动（mobile project）

test.describe('zen 移动端补强（mobile project）', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'mobile', '移动视口专属（仅 mobile project）');
  });

  test('mLZ-06：zen 链加深——reload 后 面板→返回 关面板 → 返回 退 zen，toggles 回归可用', async ({
    page
  }) => {
    await page.goto('/');
    await expect(page.locator('.vv-tabbar')).toBeVisible();

    // 抽屉头部进 zen（进入前抽屉开——还原基准的默认关由 reload 段自然重置）
    // 开抽屉走 drawer.ts 装置（T13b 水合竞态门：竞态窗内 toggle 点击被吞且不可恢复，
    // ensureDrawer 以 .vv-side transform 落定为准重试兜住）
    await openDrawerIfNarrow(page);
    await expect.poll(
      async () => (await page.locator('.vv-side').boundingBox())?.x ?? -1,
      { timeout: 3_000 }
    ).toEqual(0);
    await page.locator('.vv-drawer-zen').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await expect(page.locator('.vv-drawer-toggle')).toBeHidden();
    expect(await page.evaluate(() => (history.state as { vvZen?: number } | null)?.vvZen)).toBe(1);

    // zen 中 reload：浮钮在场 + 守卫项经 history.state 存活
    await page.reload();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await expect(page.locator('.vv-zen-exit')).toBeVisible();
    expect(await page.evaluate(() => (history.state as { vvZen?: number } | null)?.vvZen)).toBe(1);

    // reload 后再开面板 → 返回键先关面板（守卫重压）→ 再返回退 zen
    await page.keyboard.press('Control+,');
    await expect(page.locator('.vv-settings-center')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.vv-settings-center')).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    expect(await page.evaluate(() => (history.state as { vvZen?: number } | null)?.vvZen)).toBe(1);
    await page.goBack();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);

    // toggles 回归 + 抽屉复用（退出后移动端导航面完好，非困死态）
    await expect(page.locator('.vv-drawer-toggle')).toBeVisible();
    await expect(page.locator('.vv-right-toggle')).toBeVisible();
    await page.locator('.vv-drawer-toggle').click();
    await expect.poll(
      async () => (await page.locator('.vv-side').boundingBox())?.x ?? -1,
      { timeout: 3_000 }
    ).toEqual(0);
  });

  test('mLZ-07：移动 project 天然 coarse 触屏 × zen 显式锚——data-touch 全程保持、zen 隐双浮钮、浮钮退出与 reload 持久（P-E5）', async ({
    page
  }, testInfo) => {
    testInfo.skip(
      testInfo.project.name !== 'mobile',
      '天然 coarse 档直证面（chromium 强制 touch 档 × zen 归 TP-10，本条钉移动真机路径）'
    );
    // P-E5 显式锚（2026-12-23 残余收口批 Task 18）：TP-10 只在 chromium 强制 touch
    // 档下断触屏×zen；mobile project（hasTouch 天然翻转 any-pointer:coarse）的
    // 触屏×zen 此前仅由 mLZ-01..06 间接覆盖（无 data-touch 断言）。本条按 TP-10 的
    // 断言面在天然 coarse 档复跑：进/退 zen 全程 data-touch='on' 保持、zen 隐双
    // 浮钮（.vv-drawer-toggle / .vv-right-toggle）、退出后 zen 不落盘、reload 后
    // touch 档持久。
    await page.goto('/');
    await expect(page.locator('.vv-tabbar')).toBeVisible();
    // 前置探针守卫（TP-01 mobile 分支同款）：环境异常 skip 备案
    const coarse = await page.evaluate(() => window.matchMedia('(any-pointer: coarse)').matches);
    test.skip(!coarse, '环境异常：hasTouch 未翻转 any-pointer:coarse——备案');
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');

    // 抽屉头部「专注模式」进 zen（mLZ-01 装置；开抽屉走 drawer.ts T13b 水合竞态门）
    await openDrawerIfNarrow(page);
    await page.locator('.vv-drawer-zen').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // zen 中：data-touch 保持 + 双浮钮被 zen chrome 覆盖隐藏（触屏档案不穿透 zen）
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
    await expect(page.locator('.vv-drawer-toggle')).toBeHidden();
    await expect(page.locator('.vv-right-toggle')).toBeHidden();

    // 右下浮钮退出（移动端原生通道，mLZ-01 同款）
    await page.locator('.vv-zen-exit').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
    expect(
      await page.evaluate(
        () =>
          (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { layout?: { zen?: boolean } })
            .layout?.zen
      )
    ).toBe(false);

    // reload 持久：touch 档（auto 档天然 coarse）与 zen=false 双持久
    await page.reload();
    await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- 窄视口（双 project）

test.describe('窄视口抽屉遮罩/点外关闭/Esc 链（LZ-31~33，双 project）', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('LZ-31：抽屉打开时叠加设置中心/快速打开/全局搜索 + 融合菜单遮罩拦截面定形——overlay 可见、遮罩垫底在场、无横向溢出、Esc 只关浮层、抽屉保持', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    const backdrop = page.locator('.vv-drawer-backdrop');

    // 打开左抽屉（drawer.ts 幂等 ensure 装置，走 .vv-drawer-toggle 点击）
    expect(await openDrawerIfNarrow(page), '375 视口应处于抽屉断点').toBe(true);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(true);

    // 遮罩随抽屉在场（D7 P-C4：非浮层不入 OVERLAY_SELECTOR，本用例的 Esc 分层
    // 语义同时证明其存在不影响「面板在场」判定）
    await expect(backdrop).toBeVisible();

    // ① 开设置中心（Ctrl+,）：overlay 可见、抽屉仍开、遮罩仍垫底在场、无横向溢出
    await openOverlayByKey(page, 'Control+,', '.vv-settings-center');
    expect(await drawerOpen(page), '打开设置中心不应自动收起抽屉（overlay 与抽屉开合位独立）').toBe(true);
    await expect(backdrop).toBeVisible();
    expect(await noHorizontalOverflow(page), '抽屉 + 设置中心叠加时不得横向溢出').toBe(true);

    // Esc 只关设置中心：抽屉与遮罩都保持开态
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-settings-center')).toHaveCount(0);
    expect(await drawerOpen(page), 'Esc 关设置中心后抽屉应保持开态').toBe(true);
    await expect(backdrop).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);

    // ② 开快速打开（Ctrl+P）：面板可见、抽屉仍开、遮罩仍在场；Esc 只关它、抽屉状态不变
    await openOverlayByKey(page, 'Control+p', '.vv-quickopen');
    expect(await drawerOpen(page), '打开快速打开不应自动收起抽屉').toBe(true);
    await expect(backdrop).toBeVisible();
    expect(await noHorizontalOverflow(page), '抽屉 + 快速打开叠加时不得横向溢出').toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-quickopen')).toHaveCount(0);
    expect(await drawerOpen(page), 'Esc 关快速打开后抽屉应保持开态').toBe(true);
    await expect(backdrop).toBeVisible();

    // ③ 开全局搜索（Ctrl+Shift+F，OVERLAY_SELECTOR 第三员）：同独立性断言面——
    //    面板可见、抽屉仍开、遮罩仍在场；Esc 只关它、抽屉与遮罩保持（评审 F1：
    //    D7 验收四浮层补齐，设置/快速打开之外的两员不缺席）
    await openOverlayByKey(page, 'Control+Shift+f', '.vv-gsearch');
    expect(await drawerOpen(page), '打开全局搜索不应自动收起抽屉').toBe(true);
    await expect(backdrop).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-gsearch')).toHaveCount(0);
    expect(await drawerOpen(page), 'Esc 关全局搜索后抽屉应保持开态').toBe(true);
    await expect(backdrop).toBeVisible();

    // ④ 融合菜单腿（评审 F1 补齐 + 实测定形）：融合菜单无键盘通道，触发钮在
    //    tabbar（无 z-index）——抽屉开态下该点位被抽屉本体（z 20 模态层，宽
    //    min(80vw,300px) 盖住 tabbar 左端触发面；遮罩与抽屉同层同拦截面）覆盖。
    //    这是 D7 的直接行为后果而非缺陷：抽屉是模态层，tabbar 触发面在拦截面
    //    内（点触发钮被拦截 = 点遮罩关抽屉，不误触菜单）；「抽屉开 × tbmenu-pop
    //    开」叠加态窄视口不可达（反向路径同样不存在：浮层开后点 ☰ 会被融合
    //    菜单的浮层外点击兜底先收菜单）。故本腿锚定：拦截面（触发钮点位被
    //    .vv-side 覆盖）→ 点遮罩收抽屉（顺带复验点外关闭）→ 触发钮恢复可点 →
    //    浮层可见 → Esc 只关浮层不退 zen（「抽屉保持」语义由 ①②③ 三腿锚定，
    //    本腿抽屉已关）
    const triggerCoveredByDrawer = async (): Promise<boolean> =>
      page.evaluate(() => {
        const el = document.querySelector('.vv-tabbar-menu .vv-tbmenu-trigger');
        if (el === null) return false;
        const r = el.getBoundingClientRect();
        // elementsFromPoint 索引访问在 noUncheckedIndexedAccess 下为 `Element |
        // undefined`：归一到 null 走既有空判（TS18048，BASE 预存类型错误——
        // 2026-12-23 T7 门禁实证，非行为改动）
        const top = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2)[0] ?? null;
        return top !== null && top.closest('.vv-side') !== null;
      });
    await expect
      .poll(triggerCoveredByDrawer, { timeout: 3_000, message: '抽屉开态触发钮点位应被抽屉层覆盖' })
      .toBe(true);
    await backdrop.click({ position: { x: 340, y: 333 } });
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(false);
    await expect(backdrop).toHaveCount(0);
    await openMenu(page); // openMenu 自校验重试装置（首击早于委托监听挂载被吞是 T13b 实证竞态）
    await expect(page.locator('.vv-tbmenu-pop')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-tbmenu-pop')).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);

    // 最后收抽屉：状态回落为关（.vv-side 出屏 / drawer 类移除），遮罩随 {#if} 撤场
    await closeDrawerIfOpened(page, true);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(false);
    await expect(backdrop).toHaveCount(0);
  });

  test('LZ-32：抽屉遮罩——关态不在场、开态垫底在场，点遮罩（抽屉外）收抽屉，全程无横向溢出、zen 零联动', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    const backdrop = page.locator('.vv-drawer-backdrop');

    // 关态：遮罩不在 DOM（{#if} 门——无抽屉视觉即无遮罩节点，非恒挂壳）
    await expect(backdrop).toHaveCount(0);

    // 开左抽屉：遮罩在场 + 无横向溢出（遮罩 fixed inset:0 不参与流式布局）
    expect(await openDrawerIfNarrow(page), '375 视口应处于抽屉断点').toBe(true);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(true);
    await expect(backdrop).toBeVisible();
    expect(await noHorizontalOverflow(page), '遮罩在场时不得横向溢出').toBe(true);

    // 点遮罩抽屉外区收抽屉：左抽屉宽 min(80vw,300px)=300，点位 x=340 落遮罩上
    // （click position 相对遮罩包围盒左上=视口原点）；抽屉收起 + 遮罩撤场 + zen
    // 不在场（点外关闭零 zen 联动）
    await backdrop.click({ position: { x: 340, y: 333 } });
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(false);
    await expect(backdrop).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);

    // 复开复点：开合通道与点外关闭可重复（幂等 ensure 后仍走遮罩点击收口）
    expect(await openDrawerIfNarrow(page)).toBe(true);
    await expect(backdrop).toBeVisible();
    await backdrop.click({ position: { x: 340, y: 333 } });
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(false);
    await expect(backdrop).toHaveCount(0);
  });

  test('LZ-33：Esc 优先级链——浮层→抽屉→zen 逐层；抽屉层关抽屉不退 zen；双抽屉同关；zen 中抽屉态退 zen 还原', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await waitApp(page);
    const backdrop = page.locator('.vv-drawer-backdrop');

    // ① 抽屉开 + 无浮层非 zen：Esc 关抽屉（新档 closeDrawer），遮罩撤场、zen 不动
    expect(await openDrawerIfNarrow(page), '375 视口应处于抽屉断点').toBe(true);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(true);
    await expect(backdrop).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(false);
    await expect(backdrop).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);

    // ② 浮层优先不变（带遮罩复跑 LZ-31 语义）：Ctrl+P → Esc 只关面板，抽屉与遮罩保持
    expect(await openDrawerIfNarrow(page)).toBe(true);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(true);
    await expect(backdrop).toBeVisible();
    await openOverlayByKey(page, 'Control+p', '.vv-quickopen');
    expect(await drawerOpen(page), '开快速打开不应自动收起抽屉').toBe(true);
    await expect(backdrop).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-quickopen')).toHaveCount(0);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(true);
    await expect(backdrop).toBeVisible();

    // ③ 双抽屉同关：ℹ 开右抽屉（手机档左右断点都真）后 Esc 一次收在场两面
    await ensureRightDrawer(page, true);
    await expect(backdrop).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(false);
    await expect(page.locator('.vv-shell.rightopen')).toHaveCount(0);
    await expect(backdrop).toHaveCount(0);

    // ④ zen 中抽屉态：抽屉头入口进 zen → 遮罩撤场（{#if} 非 zen 门）→ Esc 退 zen
    //    （抽屉层不在 zen 的 Esc 链内——zen 隐抽屉本体）→ 退出还原进入前开合
    //    （mLZ-04 语义）+ 遮罩回归
    expect(await openDrawerIfNarrow(page)).toBe(true);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(true);
    await page.locator('.vv-drawer-zen').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await expect(backdrop).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(true);
    await expect(backdrop).toBeVisible();

    // 收尾归位（抽屉关、遮罩撤场）
    await closeDrawerIfOpened(page, true);
    await expect.poll(() => drawerOpen(page), { timeout: 3_000 }).toBe(false);
  });
});
