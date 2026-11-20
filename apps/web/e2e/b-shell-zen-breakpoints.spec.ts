import { test, expect, type Page } from '@playwright/test';
import { openDrawerIfNarrow } from './drawer';
import { applySettings, gotoGroup } from './settings-center';
import { primeUiInteractive } from './tabbar-menu';
import { injectDir, openTreeFile } from './b-markdown-html-docs-helpers';

/**
 * zen 非 toggleZen 退出路径与 601–900px / ≤600px 断点几何（域 shell-zen-breakpoints）。
 *
 * 编号段：LZ-（续 LZ-16）。既有 LZ-01..15 落在 b-layout-zen.spec.ts（LZ-01~07 +
 * mLZ-01~05）与 b-layout-zen-deep.spec.ts（LZ-08/09/11~15 + mLZ-06）；LZ-10 为
 * 顶栏退役后的空号，本域不复用。域内 LZ-19 / LZ-23 虽走 mobile project，但沿用
 * 域计划 §3.7 的 LZ- 编号（不另起 mLZ- 前缀——同域编号段统一，见本文件与
 * docs/e2e/shell-zen-breakpoints.md 的对应表）。
 *
 * 场景清单（一个 test 对应一个场景编号，子情形写 <编号>/<子情形>）：
 * - LZ-16/草稿：设置中心「重置专注模式」只改草稿——未应用时 zen 与 data-zen-side 均留场
 * - LZ-16/应用：应用落盘后 zen 退出、data-zen-side 一并清除、左栏回树视图
 * - SZB-D1：设置中心路径退出 zen 后进入 toast 立即收回（D-5 收口面——原登记缺口）
 * - SZB-D2：移动端设置中心路径退出 zen 后 history 守卫被消费（D-5 收口面——原登记缺口）
 * - LZ-17：重置 zen 后未应用即关闭（放弃并关闭）——zen 与 zenSide 零污染
 * - LZ-19：退出路径差异——浮钮退出为中性动作不回滚抽屉；返回键路径关掉 zen 期开出的抽屉
 * - LZ-21：601–900px 平板段几何——左栏收抽屉、右栏流内、仅右栏折叠钮可见、调宽把手全隐
 * - LZ-22：601–900px 平板段 zen 右浮钮走「流内放行」而非右抽屉（Esc 两段退出）
 * - LZ-23：≤600px 手机段 zen 右浮钮走右抽屉 + zen 内抽屉浮钮恒隐藏、退出后回归
 * - LZ-24/桌面：zen 同侧浮钮再点 = 关（toggleZenSide 同值分支）——只清侧态、zen 保持
 * - LZ-24/平板：同侧再点在抽屉断点连带关掉对应侧抽屉（closeZenSide 的断点语义）
 * - LZ-25：zen 异侧浮钮切换 = 关旧开新（zenSide 单开语义）——左栏回隐、右栏放行
 * - LZ-26：601–900px 平板段 zen 左浮钮走「左抽屉通道」（与 LZ-22 右浮钮流内放行同段对照）
 * - LZ-27：进入 zen 的 toast 按断点分档（平板段移动端文案 / 桌面段桌面文案）
 * - LZ-28：history 守卫压栈的断点门（≥901px 不压、601–900px 压）
 * - LZ-29：zen 内 chrome 全覆盖——调宽把手 / 折叠钮 / 折叠竖条全隐
 *
 * 来源：plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.7（域 7
 * shell-zen-breakpoints）；spec A
 * `docs/superpowers/specs/2026-11-12-shell-toc-and-collapse-design.md`（zen 目录入口双
 * 浮钮 / zenSide 会话态 / 断点分流）与布局自由化 spec 2026-10-19 §2/§3（断点几何）。
 *
 * 链路源码锚：
 * - zen 非 toggleZen 退出路径：apps/web/src/lib/AppShell.svelte:910-942 onSettingsChanged
 *   （:931 `const prevZen = settings.layout.zen` 旧值捕获 → :932 `settings = s` →
 *   :942 `if (prevZen && !s.layout.zen) applyZenExitEffects(false)`——只在真跃迁
 *   true→false 时触发，否则任意设置变更都会误消费守卫）；草稿写入口
 *   apps/web/src/lib/settings/LayoutSection.svelte:37-40 resetZen（按钮 :119，
 *   aria-label「重置专注模式」= settings.layout.zenResetAria）
 * - 统一退出通道（D-5 收口）：AppShell.svelte:594-599 applyZenExitEffects（本地副作用层
 *   ：596 zenSide='none'、:597 clearTempTimers、:598 dismissZenToast、:599
 *   zenGuard.update(false, …)）+ :610-616 leaveZen（退出层：loadSettings → 幂等门 →
 *   exitZenLayout → saveSettings → applyZenExitEffects）
 * - toggleZen：AppShell.svelte:555-572（:558-565 进入分支：写盘 + toast + 守卫压栈；
 *   :566-571 退出分支委派 leaveZen——本函数不再自行写盘）
 * - closeZenSide：AppShell.svelte:644-652（断点下关对应侧抽屉——显式关闭动作语义）
 * - toggleZenSide：AppShell.svelte:626-637（:627-630 同值再点走 closeZenSide；:631 置
 *   zenSide；:632-633 左栏在 ≤900px 复用抽屉状态机；:634-635 右栏仅 ≤600px 开抽屉）
 * - zen chrome 覆盖：apps/web/src/app.css:431-433（.vv-shell.zen 全件 chrome
 *   display:none，含 .vv-colhandle / .vv-strip / .vv-collapse-btn，特异性 (0,3,0)）/
 *   :441-444（data-zen-side 条件放行 aside 本体 + 栏内切换器隐藏）
 * - 断点几何：app.css:349（基态三件套 display:none）/:371-381（≥901px 放开 colhandle
 *   与 collapse-btn）/:382-384（601–900px 仅放开 .vv-collapse-right）；
 *   AppShell.svelte:1949-1980（≤900px 左栏抽屉化）/:1987-2013（≤600px 右栏抽屉化 +
 *   .vv-right-toggle 入口）
 * - toast 断点分档：AppShell.svelte:562-564（isDrawerBreakpoint() ? toastMobile :
 *   toastDesktop）+ i18n zh-CN/shell.ts:9-10
 * - 守卫压栈断点门：apps/web/src/lib/zenGuard.ts:66-75（drawerBreakpoint 才 arm）
 *
 * 装置复用（不新造）：injectDir + openTreeFile（b-markdown-html-docs-helpers——目录注入
 *   与树行点击，≤900px 的抽屉适配经 drawer.ts 的 openDrawerIfNarrow/closeDrawerIfOpened
 *   内建：返回值成对传递）、openDrawerIfNarrow（drawer.ts）、gotoGroup + applySettings
 *   （settings-center.ts）、primeUiInteractive（tabbar-menu.ts，交互就绪门）。
 *   本地副本：layoutOf / zenSideState / styleOf / leftDrawerOpen / sideRightEdge /
 *   zenGuardState / enterZenByKey / openSettingsByKey / waitZenGuardConsumed /
 *   resetZenInDraft（spec 间不互 import，b-layout-zen-deep 头注同款口径）。
 *
 * 与既有锚的重叠备案（复核要求「差量 + 交叉引用」，本域不复制既有 spec 的用例体）：
 * - LZ-19 前半与 mLZ-04（b-layout-zen.spec.ts:455-486）同构——差量在 data-zen-side
 *   移除一条（`.vv-drawer-toggle` 回归可见一条与 mLZ-04 重复，保留以满足本域期望清单）；
 * - LZ-19 后半与 mTOC-02（b-shell-toc.spec.ts:390-422）同构——差量在「浮钮退出 vs 返回键
 *   退出」同装置对照 + 守卫重压断言（mTOC-02 同面）+ 抽屉关闭的渲染态几何判据；
 * - LZ-21 的折叠钮/浮钮四条与 UFB-07a/UFB-07c（b-user-feedback.spec.ts:573-610）同族
 *   （不同宽度同断点带）——本域差量在 colhandle 全隐、左栏抽屉形态完全出屏、右栏流内三项；
 * - LZ-22 的 Esc 两段与 TOC-04（b-shell-toc.spec.ts:227-233）同状态机——本域差量在
 *   601–900px 断点分流（不带 rightopen、右栏 position static）；
 * - LZ-23 的右抽屉通道与 mTOC-03（b-shell-toc.spec.ts:424-452）同通道——本域差量在
 *   「与 LZ-22 的断点分流对照」与「zen 内 .vv-right-toggle 恒隐藏 / 退出后回归」；
 * - SZB-D1 与本域 LZ-16/应用 同装置（设置中心「重置专注模式」→ 应用）——差量在断言面：
 *   SZB-D1 钉 toast 立即收回（LZ-16/应用 钉 zenSide 复位与栏内视图回树）。
 *
 * 断言口径注：
 * - 「隐藏」一律 toBeHidden（元素保留在 DOM，display:none 语义），不用 toHaveCount(0)；
 * - 几何面走 page.evaluate 读 computed display/position/transform + getBoundingClientRect；
 *   **抽屉开合的判据用渲染态几何（右缘 ≤ 0 = 完全出屏）而非 computed transform**——
 *   zen 态下 .vv-side 被 app.css:431 置 display:none，Chrome 对未渲染元素返回的
 *   computed transform 是旧值（'none'），用 transform 判「抽屉关」恒不可观测
 *   （2026-11-20 门禁实证：LZ-19 返回键路径后 transform 恒 'none'）；
 * - **几何读数一律等落定态**（expect.poll）：抽屉开合带 0.2s transform 过渡
 *   （AppShell.svelte:1957），而 drawer.ts 的 isDrawerOpen 判据在过渡中段即读作
 *   「已关」→ closeDrawerIfOpened 不等落定；直接读会拿到过渡中间值（2026-11-20 门禁
 *   r1 实证：LZ-21 右缘读到 94.9 / 123.2 而非落定的 0）；
 * - 视图切换（树|目录）以 .vv-side .toc 在场 / .vv-side .vv-tree 隐藏表达（FileTree 的
 *   hidden 保留实例面）；
 * - 草稿零污染以 DOM 态 + 落盘态（localStorage vviewer:settings.layout.zen）双证，
 *   并以「重置前 .vv-sc-apply disabled → 重置后 enabled」作可证伪的脏态前后对照；
 * - 键盘合成（Ctrl+Alt+Z / Ctrl+,）走自校验重试：合成键早于 window 监听挂载即永久
 *   丢失（b-layout-zen-deep LZ-13 同款装置）；
 * - 移动端退出通道只用「浮钮 / 返回键」（AppShell.svelte:529-531：桌面 Esc/Ctrl+Alt+Z，
 *   移动端浮钮/返回键）——移动 project 不用 Esc 退出 zen；
 * - **toast 归零须带否定前提 + 收紧超时**（SZB-D1）：应用前 toast 仍在场 → 应用后
 *   计数 0，且计数断言超时**限定 1s**——toast 的 4.5s 定时器到点同样会让计数归零，
 *   用 Playwright 默认 5s 超时会被定时器自愈 → 断言恒真（2026-11-21 门禁实证：旧产品
 *   下 SZB-D1 恒绿，实测应用后 toast 仍在场 11 次轮询均读到 1 个元素）；
 * - **history 守卫消费须轮询**（SZB-D2）：非 popstate 通道经 zenGuard.update →
 *   history.back() 消费守卫项，back() 异步落定 → 用 waitZenGuardConsumed 轮询
 *   （禁同步断言）。
 *
 * 原登记缺口已收口（2026-11-21 D-5：zen 非 toggleZen 退出路径收口统一退出通道
 *   applyZenExitEffects / leaveZen——缺陷号见 docs/e2e/shell-zen-breakpoints.md §4.4）：
 * - SZB-D1：设置中心路径退出 zen 不复位进入 toast → 已修（dismissZenToast 经统一副作用层
 *   回收），场景 SZB-D1 落断言；
 * - SZB-D2：设置中心路径退出 zen 不消费移动端 history 守卫 → 已修（zenGuard.update 经
 *   统一副作用层消费），场景 SZB-D2 落断言。
 */

const ZEN_RESET_BTN = 'button[aria-label="重置专注模式"]';

/** md 目录载体（3 个 h2 → 目录数据非空 → zen 双浮钮渲染门通过、栏内目录视图有内容） */
const TOC_MD = [
  '# 演示文档',
  '',
  '## 第一节',
  '',
  '正文一。',
  '',
  '## 第二节',
  '',
  '正文二。',
  '',
  '## 第三节',
  '',
  '正文三。',
  ''
].join('\n');

/** 注入目录并打开 md（目录数据到位：tocEntries 上行 → zen 双浮钮在场） */
async function openMdWithToc(page: Page, name = 'zen-breakpoints.md'): Promise<void> {
  await injectDir(page, [{ name, content: TOC_MD }]);
  await openTreeFile(page, name);
  await expect(page.locator('.vv-markdown')).toBeVisible({ timeout: 20_000 });
}

/** 持久化 layout 节（vviewer:settings）——草稿零污染的落盘侧证据 */
function layoutOf(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(
    () =>
      (JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as { layout?: Record<string, unknown> })
        .layout ?? {}
  );
}

/** zen 侧态读数（shell 的 zen 类 + data-zen-side 属性） */
function zenSideState(page: Page): Promise<{ zen: boolean; side: string | null }> {
  return page.evaluate(() => {
    const shell = document.querySelector('.vv-shell');
    if (shell === null) return { zen: false, side: null };
    return {
      zen: shell.classList.contains('zen'),
      side: shell.getAttribute('data-zen-side')
    };
  });
}

/** 计算样式三元组（元素缺席返回 absent，避免 null 参与比较） */
interface Style3 {
  display: string;
  position: string;
  transform: string;
}

function styleOf(page: Page, selector: string): Promise<Style3> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el === null) return { display: 'absent', position: 'absent', transform: 'absent' };
    const cs = getComputedStyle(el);
    return { display: cs.display, position: cs.position, transform: cs.transform };
  }, selector);
}

/** 左抽屉开合态（drawer.ts isDrawerOpen 同款口径：position fixed + transform none）
 *  ——仅在 .vv-side 处于渲染态时有效（zen 态 display:none 时 transform 为旧值） */
function leftDrawerOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const el = document.querySelector('.vv-side');
    if (el === null) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return false; // 未渲染 → 读数无意义
    return cs.position === 'fixed' && cs.transform === 'none';
  });
}

/** 左栏包围盒右缘（抽屉「完全出屏」判据：关闭态右缘 = 0；开启态右缘 = 抽屉宽 > 0）。
 * 未渲染（display:none）时返回 Infinity——不把「不可见」误判成「已出屏」 */
function sideRightEdge(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector('.vv-side');
    if (el === null) return Number.POSITIVE_INFINITY;
    if (getComputedStyle(el).display === 'none') return Number.POSITIVE_INFINITY;
    return el.getBoundingClientRect().right;
  });
}

/** zen 守卫项状态（history.state.vvZen；无守卫项为 null） */
function zenGuardState(page: Page): Promise<number | null> {
  return page.evaluate(() => (history.state as { vvZen?: number } | null)?.vvZen ?? null);
}

/** zen 键盘进入（自校验重试：合成键早于 window 监听挂载即永久丢失，LZ-13 同款） */
async function enterZenByKey(page: Page): Promise<void> {
  await expect(async () => {
    if ((await page.locator('.vv-shell.zen').count()) === 0) {
      await page.keyboard.press('Control+Alt+z');
    }
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 15_000, intervals: [200, 300, 500] });
}

/** Ctrl+, 开设置中心（自校验重试同上；toggle 语义——已开则不再补按，避免关页） */
async function openSettingsByKey(page: Page): Promise<void> {
  await expect(async () => {
    if ((await page.locator('.vv-settings-center').count()) === 0) {
      await page.keyboard.press('Control+,');
    }
    await expect(page.locator('.vv-settings-center')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000, intervals: [200, 300, 500] });
}

/** zen 守卫项已消费（history.state 无 vvZen）——非 popstate 退出通道经
 * zenGuard.update → history.back() 消费守卫项（AppShell.svelte:574 + zenGuard.ts:update）。
 * 不等这一手就重进 zen，新压入的守卫项会被上一次的回退消费掉（历史栈竞态） */
async function waitZenGuardConsumed(page: Page): Promise<void> {
  await expect.poll(() => zenGuardState(page), { timeout: 5_000 }).toBeNull();
}

/** 设置中心「布局」组 → 点「重置专注模式」（只改草稿，不落盘） */
async function resetZenInDraft(page: Page): Promise<void> {
  await gotoGroup(page, '布局');
  const btn = page.locator(ZEN_RESET_BTN);
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await btn.click();
}

// ---------------------------------------------------------------- 桌面（chromium）

test.describe('zen 非 toggleZen 退出路径与平板段几何（桌面）', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'chromium', '桌面视口专属（仅 chromium project）');
  });

  test('LZ-16/草稿：设置中心「重置专注模式」只改草稿——未应用时 zen 与 data-zen-side 均留场', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await openMdWithToc(page);
    await primeUiInteractive(page); // 交互就绪门：首个合成键早于委托/窗口监听挂载即永久丢失

    await enterZenByKey(page);
    await page.locator('.vv-zen-toc-left').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    // 栏内锁目录视图（zen 派生注入 toc，会话态不改写）
    await expect(page.locator('.vv-side .toc')).toBeVisible();
    await expect(page.locator('.vv-side .vv-tree')).toBeHidden();

    await openSettingsByKey(page);
    // 脏态否定前提：刚打开设置中心时草稿与生效值一致 → 「应用」必为 disabled
    await expect(page.locator('.vv-sc-apply')).toBeDisabled();

    await resetZenInDraft(page);

    // 草稿语义：节面切到「非 zen」分支（重置钮随 draft.layout.zen=false 撤下）
    await expect(page.locator(ZEN_RESET_BTN)).toHaveCount(0);
    // 脏态成立（草稿与生效值有差）→ 「应用」可点（与上面的 disabled 构成前后对照）
    await expect(page.locator('.vv-sc-apply')).toBeEnabled();

    // 生效态零污染：zen 仍在场、data-zen-side 仍在场、落盘值仍是 zen=true
    const st = await zenSideState(page);
    expect(st.zen, '草稿重置不得影响生效 zen').toBe(true);
    expect(st.side, '草稿重置不得复位 zenSide').toBe('left');
    expect(await layoutOf(page)).toMatchObject({ zen: true });
    // 栏内视图未被草稿改写：树视图仍锁在 zen 派生下（与重置前的 :200/:201 同值对照）
    await expect(page.locator('.vv-side .vv-tree')).toBeHidden();
    // 收尾不点「放弃并关闭」——该关闭路径归 LZ-17
  });

  test('LZ-16/应用：应用落盘后 zen 退出、data-zen-side 一并清除、左栏回树视图', async ({ page }) => {
    test.setTimeout(60_000);
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    await page.locator('.vv-zen-toc-left').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);

    await openSettingsByKey(page);
    await resetZenInDraft(page);
    await applySettings(page); // 落盘：commit → saveSettings → onSettingsChanged

    // 落盘即退出 zen（onSettingsChanged 的 zen 字段消费）
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    expect(await layoutOf(page)).toMatchObject({ zen: false });

    // zenSide 复位不变量：data-zen-side 随 zen 落盘退出一并清除
    const st = await zenSideState(page);
    expect(st.zen, 'zen 未随落盘退出').toBe(false);
    expect(st.side, 'data-zen-side 未随 zen 落盘退出清除').toBeNull();

    // 左栏恢复可见且内容回到树视图（zen 派生不再注入 toc）
    await expect(page.locator('.vv-side')).toBeVisible();
    await expect(page.locator('.vv-side .toc')).toHaveCount(0);
    await expect(page.locator('.vv-side .vv-tree')).toBeVisible();
    // 栏内切换器回归可见（zen 内被 app.css:443 锁隐藏）
    await expect(page.locator('.vv-left-switch')).toBeVisible();
  });

  test('SZB-D1：设置中心「重置专注模式」退出 zen 后进入 toast 立即收回（不留残盖在恢复的 chrome 上）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    const toast = page.locator('.vv-toast');
    await expect(toast).toBeVisible();

    await openSettingsByKey(page);
    await resetZenInDraft(page);
    // 应用前 toast 仍在场（否证「4.5s 定时器到点自愈」——否则「归 0」断言恒真空）
    await expect(toast).toBeVisible();
    await applySettings(page); // 落盘：commit → saveSettings → onSettingsChanged

    // 退出 zen（落盘即退）
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    // toast 立即收回（统一退出通道的副作用层）——**超时限定 1s**：toast 的 4.5s
    // 定时器到点同样会让计数归零，超时放宽即成恒真空断言（2026-11-21 门禁实证：
    // 旧产品下 toHaveCount(0) 的 5s 默认超时被定时器自愈 → 断言恒真）
    await expect(page.locator('.vv-toast')).toHaveCount(0, { timeout: 1_000 });
  });

  test('LZ-17：重置 zen 后未应用即关闭（放弃并关闭）——zen 与 zenSide 零污染', async ({ page }) => {
    test.setTimeout(60_000);
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    await page.locator('.vv-zen-toc-left').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    await expect(page.locator('.vv-side .toc')).toBeVisible();

    await openSettingsByKey(page);
    await resetZenInDraft(page);

    // Esc → 脏态确认条（脏态下 Esc 不直接关页）
    await page.keyboard.press('Escape');
    const confirm = page.locator('.vv-sc-confirm');
    await expect(confirm).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.vv-settings-center')).toBeVisible();

    // 放弃并关闭：草稿丢弃，不落盘
    await confirm.getByRole('button', { name: '放弃并关闭', exact: true }).click();
    await expect(page.locator('.vv-settings-center')).toHaveCount(0);

    // 零污染：zen 与 data-zen-side 均留场，左栏仍是目录视图
    const st = await zenSideState(page);
    expect(st.zen, '放弃草稿后 zen 被改写').toBe(true);
    expect(st.side, '放弃草稿后 zenSide 被复位').toBe('left');
    expect(await layoutOf(page)).toMatchObject({ zen: true });
    await expect(page.locator('.vv-side .toc')).toBeVisible();
    await expect(page.locator('.vv-side .vv-tree')).toBeHidden();
  });

  test('LZ-21：601–900px 平板段几何——左栏收抽屉、右栏流内、仅右栏折叠钮可见、调宽把手全隐', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 700, height: 800 });
    await openMdWithToc(page);

    // 左栏：抽屉形态（fixed + 完全出屏，右缘 ≤ 0）
    const side = await styleOf(page, '.vv-side');
    expect(side.position, '左栏未进入抽屉形态（≤900px fixed）').toBe('fixed');
    // 抽屉开合带 0.2s transform 过渡（AppShell.svelte:1909-1911）：树行点击后抽屉自动
    // 收起（BUG-61），而 drawer.ts 的 isDrawerOpen 判据（position fixed + transform none）
    // 在过渡中段即读作「已关」→ closeDrawerIfOpened 不等落定。几何读数必须等落定，
    // 否则读到的是过渡中间值（2026-11-20 门禁 r1 实证：右缘读到 94.9 / 123.2 而非 0）
    await expect.poll(() => sideRightEdge(page), { timeout: 5_000 }).toBeLessThanOrEqual(0);
    const sideBox = await page.locator('.vv-side').boundingBox();
    expect(sideBox).not.toBeNull();
    expect(sideBox!.x, '左栏抽屉未移出视口').toBeLessThan(0);

    // 右栏：流内静态定位且可见（该段不进抽屉）
    const right = await styleOf(page, '.vv-right');
    expect(right.position, '右栏该段应留在流内').toBe('static');
    expect(right.transform, '右栏该段不应被 transform 移出').toBe('none');
    await expect(page.locator('.vv-right')).toBeVisible();

    // 折叠钮：仅右栏放开（app.css 601–900px 段只放开 .vv-collapse-right）
    expect((await styleOf(page, '.vv-collapse-right')).display).toBe('block');
    expect((await styleOf(page, '.vv-collapse-left')).display).toBe('none');

    // 中缝调宽把手：两段全隐（≥901px 才放开）——UFB-07 未覆盖的面
    expect((await styleOf(page, '.vv-colhandle[data-side="left"]')).display).toBe('none');
    expect((await styleOf(page, '.vv-colhandle[data-side="right"]')).display).toBe('none');

    // 抽屉浮钮可见；右抽屉入口不可见（≤600px 才放开）
    await expect(page.locator('.vv-drawer-toggle')).toBeVisible();
    await expect(page.locator('.vv-right-toggle')).toBeHidden();

    // 1100px 复测：桌面段几何回归
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect
      .poll(async () => (await styleOf(page, '.vv-colhandle[data-side="left"]')).display, { timeout: 5_000 })
      .toBe('block');
    expect((await styleOf(page, '.vv-colhandle[data-side="right"]')).display).toBe('block');
    expect((await styleOf(page, '.vv-collapse-left')).display).toBe('block');
    expect((await styleOf(page, '.vv-collapse-right')).display).toBe('block');
    expect((await styleOf(page, '.vv-side')).position, '左栏该段应回到流内').toBe('static');
    expect((await styleOf(page, '.vv-right')).position, '右栏仍在流内').toBe('static');
    await expect(page.locator('.vv-right')).toBeVisible();
    await expect(page.locator('.vv-right-toggle')).toBeHidden();
  });

  test('LZ-22：601–900px 平板段 zen 右浮钮走「流内放行」而非右抽屉 + Esc 两段退出', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 700, height: 800 });
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    const rightBtn = page.locator('.vv-zen-toc-right');
    await expect(rightBtn).toBeVisible();
    await rightBtn.click();

    // 侧态落位：data-zen-side 放行右栏
    await expect(page.locator('.vv-shell.zen[data-zen-side="right"]')).toHaveCount(1);
    // 该段右栏不是抽屉：不带 rightopen（toggleZenSide 只在 ≤600px 开抽屉）
    await expect(page.locator('.vv-shell.rightopen')).toHaveCount(0);

    // 右栏在流内可见，栏内仅目录（切换器隐藏）
    await expect(page.locator('.vv-right')).toBeVisible();
    await expect(page.locator('.vv-right .toc')).toBeVisible();
    expect((await styleOf(page, '.vv-right-switch')).display).toBe('none');
    expect((await styleOf(page, '.vv-right')).position, '该段右栏应在流内而非抽屉').toBe('static');

    // Esc 第一段：只关侧（data-zen-side 移除、zen 保持）——与 TOC-04 同状态机，此处为断点复跑
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen[data-zen-side="right"]')).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // Esc 第二段：退 zen
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    expect(await layoutOf(page)).toMatchObject({ zen: false });
  });

  test('LZ-24/桌面：zen 同侧浮钮再点 = 关——只清侧态、zen 保持、栏内目录视图撤下', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    const leftBtn = page.locator('.vv-zen-toc-left');
    await expect(leftBtn).toBeVisible();
    await leftBtn.click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    await expect(page.locator('.vv-side .toc')).toBeVisible();

    // 同侧再点 = 关（toggleZenSide :586-589 同值分支 → closeZenSide）
    await leftBtn.click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(0);
    // zen 保持（关侧不退 zen）
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    // 桌面段无抽屉：栏回到 zen chrome 覆盖的隐藏态，栏内目录视图随之撤下
    await expect(page.locator('.vv-side')).toBeHidden();
    await expect(page.locator('.vv-side .toc')).toHaveCount(0);
  });

  test('LZ-24/平板：同侧再点在抽屉断点连带关掉对应侧抽屉（closeZenSide 的断点语义）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 700, height: 800 });
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    const leftBtn = page.locator('.vv-zen-toc-left');
    await expect(leftBtn).toBeVisible();
    await leftBtn.click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    // 该段左栏走抽屉通道（drawer 类在场）
    await expect(page.locator('.vv-shell.drawer')).toHaveCount(1);
    await expect(page.locator('.vv-side .toc')).toBeVisible();

    // 同侧再点：侧态清 + 对应侧抽屉一并关（closeZenSide :606-610）
    await leftBtn.click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(0);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await expect(page.locator('.vv-shell.drawer')).toHaveCount(0);

    // 退出 zen 后读几何：抽屉确已关闭（左栏完全出屏，右缘 ≤ 0）
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await expect(page.locator('.vv-side')).toBeVisible();
    await expect.poll(() => sideRightEdge(page), { timeout: 5_000 }).toBeLessThanOrEqual(0);
  });

  test('LZ-25：zen 异侧浮钮切换 = 关旧开新——左栏回隐、右栏放行', async ({ page }) => {
    test.setTimeout(60_000);
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    await page.locator('.vv-zen-toc-left').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    await expect(page.locator('.vv-side')).toBeVisible();

    // 异侧点击：zenSide 单值覆盖（toggleZenSide :590）——左栏关、右栏开
    await page.locator('.vv-zen-toc-right').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="right"]')).toHaveCount(1);
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(0);
    // 左栏重新隐藏（条件放行只认当前侧）
    await expect(page.locator('.vv-side')).toBeHidden();
    // 右栏放行且栏内仅目录
    await expect(page.locator('.vv-right')).toBeVisible();
    await expect(page.locator('.vv-right .toc')).toBeVisible();
    expect((await styleOf(page, '.vv-right-switch')).display).toBe('none');
  });

  test('LZ-26：601–900px 平板段 zen 左浮钮走左抽屉通道（与右浮钮流内放行同段对照）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 700, height: 800 });
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    await page.locator('.vv-zen-toc-left').click();

    // 左栏走抽屉通道：drawer 类在场 + 侧态放行左栏
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    await expect(page.locator('.vv-shell.drawer')).toHaveCount(1);
    await expect(page.locator('.vv-side')).toBeVisible();
    await expect(page.locator('.vv-side .toc')).toBeVisible();
    // 抽屉滑入（渲染态：position fixed + transform none 的落定态；几何右缘 = 抽屉宽 > 0）
    await expect.poll(() => leftDrawerOpen(page), { timeout: 5_000 }).toBe(true);
    await expect.poll(() => sideRightEdge(page), { timeout: 5_000 }).toBeGreaterThan(0);
    // 同段右栏仍在流内（不放行、不进抽屉）——与 LZ-22 的右侧分流形成同段左右对照
    await expect(page.locator('.vv-right')).toBeHidden();
    await expect(page.locator('.vv-shell.rightopen')).toHaveCount(0);
  });

  test('LZ-27：进入 zen 的 toast 按断点分档（平板段移动端文案 / 桌面段桌面文案）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 700, height: 800 });
    await openMdWithToc(page);
    await primeUiInteractive(page);

    // 平板段（≤900px）：isDrawerBreakpoint() 为真 → 移动端退出通道文案
    await enterZenByKey(page);
    const toast = page.locator('.vv-toast');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveText('已进入专注模式：点右下角 ✕ 或按返回键退出');
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);

    // 桌面段（≥901px）：桌面退出通道文案
    await page.setViewportSize({ width: 1100, height: 800 });
    await enterZenByKey(page);
    await expect(toast).toBeVisible();
    await expect(toast).toHaveText('已进入专注模式：按 Esc 或 Ctrl+Alt+Z 退出');
  });

  test('LZ-28：history 守卫压栈的断点门（≥901px 不压、601–900px 压）', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1100, height: 800 });
    await openMdWithToc(page);
    await primeUiInteractive(page);

    // 桌面段（≥901px）：isDrawerBreakpoint() 为假 → 不压守卫项
    await enterZenByKey(page);
    expect(await zenGuardState(page), '桌面段不应压守卫项').toBeNull();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);

    // 平板段（≤900px）：压守卫项 {vvZen:1}（zenGuard.ts:66-70）
    await page.setViewportSize({ width: 700, height: 800 });
    await enterZenByKey(page);
    expect(await zenGuardState(page), '平板段应压守卫项').toBe(1);
    // 退出（非 popstate 通道）消费守卫项 → history 回到无守卫态
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await waitZenGuardConsumed(page);
  });

  test('LZ-29：zen 内 chrome 全覆盖——调宽把手 / 折叠钮 / 折叠竖条全隐', async ({ page }) => {
    test.setTimeout(60_000);
    await openMdWithToc(page);
    await primeUiInteractive(page);

    await enterZenByKey(page);
    // 中缝调宽把手：zen 内全隐（app.css:432）——避免 zen 中误拖调宽
    expect((await styleOf(page, '.vv-colhandle[data-side="left"]')).display).toBe('none');
    expect((await styleOf(page, '.vv-colhandle[data-side="right"]')).display).toBe('none');
    // 面板折叠钮：zen 内全隐（app.css:433）——避免 zen 触发 leftCollapsed/rightCollapsed 落盘
    expect((await styleOf(page, '.vv-collapse-left')).display).toBe('none');
    expect((await styleOf(page, '.vv-collapse-right')).display).toBe('none');

    // 折叠竖条：先折叠右栏使其在场（竖条仅在折叠态渲染），zen 内应被覆盖隐藏
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await page.locator('.vv-collapse-right').click();
    await expect(page.locator('.vv-strip[data-side="right"]')).toBeVisible();
    await enterZenByKey(page);
    await expect(page.locator('.vv-strip[data-side="right"]')).toBeHidden();
  });
});

// ---------------------------------------------------------------- 移动（mobile project）

test.describe('zen 退出路径差异与手机段断点（mobile project）', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'mobile', '移动视口专属（仅 mobile project）');
  });

  test('LZ-19：退出路径差异——浮钮退出不回滚抽屉（抽屉仍开），返回键路径关掉 zen 期开出的抽屉', async ({
    page
  }) => {
    test.setTimeout(90_000);
    await openMdWithToc(page); // 树行点击经抽屉适配（openTreeFile 内建 openDrawerIfNarrow/closeDrawerIfOpened）

    // ☰ 抽屉头部「专注模式」进 zen（移动端入口，mLZ-01 同款）
    await openDrawerIfNarrow(page);
    await page.locator('.vv-drawer-zen').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);

    // 左浮钮开左抽屉（zenSide='left'；抽屉断点下复用抽屉通道）
    await page.locator('.vv-zen-toc-left').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    await expect.poll(() => leftDrawerOpen(page), { timeout: 5_000 }).toBe(true);

    // 浮钮退出：中性动作——只重置 zenSide，不回滚抽屉开合（AppShell.svelte:563-569）
    await page.locator('.vv-zen-exit').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    const st = await zenSideState(page);
    expect(st.zen, '浮钮退出后 zen 仍在场').toBe(false);
    expect(st.side, '浮钮退出后 data-zen-side 未移除').toBeNull();
    // 抽屉开合位不变（退出后左栏重新渲染：抽屉仍在屏内右缘 > 0）
    await expect(page.locator('.vv-side')).toBeVisible();
    await expect.poll(() => sideRightEdge(page), { timeout: 5_000 }).toBeGreaterThan(0);

    // 守卫项消费完毕再重进 zen：非 popstate 退出经 zenGuard.update → history.back()
    // 消费守卫项，不等这一手则新压入的守卫项会被上一次的回退吃掉
    await waitZenGuardConsumed(page);

    // 对照：返回键路径——重进 zen → 开左抽屉 → 返回键
    await page.locator('.vv-drawer-zen').click(); // 抽屉仍开（退出未回滚）→ 抽屉头部入口可达
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    await page.locator('.vv-zen-toc-left').click();
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(1);
    await expect.poll(() => leftDrawerOpen(page), { timeout: 5_000 }).toBe(true);

    await page.goBack(); // popstate → closeZenSide（断点下关对应侧抽屉）
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1); // zen 保持
    await expect(page.locator('.vv-shell.zen[data-zen-side="left"]')).toHaveCount(0);
    await expect(page.locator('.vv-shell.drawer')).toHaveCount(0);
    // 守卫重压（closeZenSide 后 zenGuard.arm()，AppShell.svelte:679-685）
    expect(await zenGuardState(page), '返回键关侧后守卫项应重压').toBe(1);

    // 退出 zen（移动端原生通道：浮钮）后左栏重新渲染 → 几何读数：
    // 抽屉确已被 closeZenSide 关掉（左栏完全出屏，右缘 ≤ 0）
    await page.locator('.vv-zen-exit').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await expect(page.locator('.vv-side')).toBeVisible();
    await expect.poll(() => sideRightEdge(page), { timeout: 5_000 }).toBeLessThanOrEqual(0);
  });

  test('SZB-D2：移动端经设置中心退出 zen 后 history 守卫被消费（返回键语义回归原生）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    await openMdWithToc(page); // 树行点击经抽屉适配（openTreeFile 内建）

    await enterZenByKey(page);
    await expect(page.locator('.vv-shell.zen')).toHaveCount(1);
    // 移动断点进 zen 压守卫项（zenGuard.arm——zenGuard.ts 的 drawerBreakpoint 门）
    expect(await zenGuardState(page), '移动段进 zen 应压守卫项').toBe(1);

    await openSettingsByKey(page);
    await resetZenInDraft(page);
    await applySettings(page); // 落盘：commit → saveSettings → onSettingsChanged

    // 退出 zen（落盘即退）
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    // 守卫消费：非 popstate 通道经 zenGuard.update → history.back() 弹出栈顶守卫项
    // ——history.back() 异步落定，必须轮询等（禁同步断言）
    await waitZenGuardConsumed(page);
    expect(await zenGuardState(page), '守卫项未被消费').toBeNull();
  });

  test('LZ-23：≤600px 手机段 zen 右浮钮走右抽屉 + zen 内抽屉浮钮恒隐藏、退出后回归', async ({
    page
  }) => {
    test.setTimeout(90_000);
    await openMdWithToc(page); // 树行点击经抽屉适配（openTreeFile 内建）
    await enterZenByKey(page);

    const rightBtn = page.locator('.vv-zen-toc-right');
    await expect(rightBtn).toBeVisible();
    await rightBtn.click();

    // ① 右抽屉通道：该段右栏真进抽屉（与 LZ-22 的「不带 rightopen」相反）
    await expect(page.locator('.vv-shell.zen.rightopen')).toHaveCount(1);
    await expect(page.locator('.vv-shell.zen[data-zen-side="right"]')).toHaveCount(1);
    await expect.poll(async () => (await styleOf(page, '.vv-right')).transform, { timeout: 5_000 }).toBe('none');
    await expect(page.locator('.vv-right .toc')).toBeVisible();
    expect((await styleOf(page, '.vv-right-switch')).display).toBe('none');

    // ② zen 内 .vv-right-toggle 恒隐藏（app.css:433 全件 chrome 覆盖压过 scoped 媒体查询）
    await expect(page.locator('.vv-right-toggle')).toBeHidden();

    // 退出走移动端原生通道（浮钮；移动端无 Esc——AppShell.svelte:529-531）：
    // 中性动作只重置 zenSide，右抽屉开合位不回滚
    await page.locator('.vv-zen-exit').click();
    await expect(page.locator('.vv-shell.zen')).toHaveCount(0);
    await expect(page.locator('.vv-shell.rightopen')).toHaveCount(1);

    // ③ 退出 zen 后抽屉浮钮回归可见（≤600px 抽屉入口回来，AppShell.svelte:1957）
    await expect(page.locator('.vv-right-toggle')).toBeVisible();
  });
});
