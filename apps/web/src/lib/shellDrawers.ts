/**
 * shellDrawers.ts — 移动端双抽屉开合状态机（FE-2 自 AppShell.svelte 抽出的纯
 * 模块）：左抽屉（文件树，≤900px 抽屉断点，shell .drawer 类）与右抽屉
 *（MetaPanel/TOC，≤600px 手机断点，.rightopen 类）各自独立开合——双抽屉独立
 * 是钉死的产品语义（e937d05：全高抽屉遮挡命中点由用例编排关合，AppShell 不
 * 联动）。断点判定（matchMedia）由调用方求值传入，本模块只做状态转移（不可变
 * 更新，无变化时原引用返回——$state 赋值同引用零失效）；转移由
 * shellDrawers.test.ts 直测锁定。D7 P-C4（2026-12-23）增抽屉遮罩可见判定
 * （drawerBackdropVisible）与点外/Esc 关闭转移（closeVisibleDrawers）。
 */
export interface ShellDrawersState {
  /** 左抽屉（文件树）开合——仅 ≤900px 抽屉断点有滑入视觉 */
  leftOpen: boolean;
  /** 右抽屉（MetaPanel/TOC）开合——仅 ≤600px 断点有滑入视觉 */
  rightOpen: boolean;
}

export const DRAWERS_CLOSED: ShellDrawersState = { leftOpen: false, rightOpen: false };

/** ☰ 钮切换左抽屉（右抽屉开合不动——独立开合）。 */
export function toggleLeftDrawer(d: ShellDrawersState): ShellDrawersState {
  return { ...d, leftOpen: !d.leftOpen };
}

/** ℹ 钮切换右抽屉（左抽屉开合不动——独立开合）。 */
export function toggleRightDrawer(d: ShellDrawersState): ShellDrawersState {
  return { ...d, rightOpen: !d.rightOpen };
}

/**
 * BUG-61：≤900px 抽屉断点下点树文件后自动收左抽屉（固定定位的 300px 抽屉会继续
 * 遮挡主阅读区）；非断点（桌面无抽屉机制）或已收起时不动（原引用返回）。右抽屉
 * 不受树点击联动——独立开合，关合由用户/用例显式操作（e937d05 语义）。
 */
export function drawersAfterTreeOpen(d: ShellDrawersState, drawerBreakpoint: boolean): ShellDrawersState {
  return drawerBreakpoint && d.leftOpen ? { ...d, leftOpen: false } : d;
}

/**
 * 语言轻入口（renderer-lang-override spec §4.2）：手机断点（≤600px）先开右抽屉
 *（右栏收进抽屉的同一媒体查询条件）——置位非切换（已开保持开）；左抽屉开合
 * 不动。桌面断点不经本函数（AppShell 走 updateLayout 展开右栏）。
 */
export function openRightDrawerForMetaLang(d: ShellDrawersState): ShellDrawersState {
  return { ...d, rightOpen: true };
}

/**
 * 抽屉遮罩可见判定（D7 P-C4，residuals closure Task 6）：窄断点抽屉**视觉在场**
 * 且非 zen。左 ≤900px 抽屉断点、右 ≤600px 手机断点各自门控——断点外开合位无
 * 抽屉视觉（平板段右栏流内、桌面双栏流内）不亮遮罩；zen 恒 false：zen 隐抽屉
 * 本体（app.css .vv-shell.zen 全件覆盖），zen 目录入口开侧走 zenSide 自有通道
 *（浮钮再点/Esc/返回键），遮罩与 Esc 的 closeDrawer 档不得介入（否则 zenSide
 * 开着时关掉抽屉通道而侧态悬挂——「关抽屉不关侧」的半开态）。
 *
 * 同一条件族两处消费（语义一体）：AppShell 遮罩 {#if}（DOM 在场）与 Esc 分支
 * 的 drawerOpen 入参（可关判定）——「遮罩在场 ⇔ Esc 可关抽屉」。CSS 媒体查询
 *（.vv-shell.drawer/.rightopen × ≤900/≤600）是同条件的第二道门：resize 后模板
 * 未及重跑（matchMedia 非响应式信号）时 display:none 兜底——改断点与 AppShell
 * 媒体块三处同步（e2e/drawer.ts DRAWER_MEDIA_QUERY 同款约定）。**维度分工**：
 * CSS 媒体门只覆盖「断点 × 开合」两维（.zen 下这些选择器不出现 zen 排除），
 * zen 排除**单靠本谓词的 zen 参数 / 模板 {#if}**——两处 zen 门不可删，删了会
 * 在 zen 目录入口开侧（zenSide 复用抽屉通道、drawers.leftOpen=true）产生悬挂
 * 遮罩（点外关闭会「关抽屉不关侧」——见上「半开态」注）。
 */
export function drawerBackdropVisible(
  d: ShellDrawersState,
  leftBp: boolean,
  rightBp: boolean,
  zen: boolean
): boolean {
  if (zen) return false;
  return (leftBp && d.leftOpen) || (rightBp && d.rightOpen);
}

/**
 * 遮罩点击 / Esc closeDrawer 档的抽屉关闭转移（D7 P-C4 点外关闭）：关闭当前
 * 断点下视觉在场的抽屉（左右各自断点门控；断点外开合位无抽屉视觉不动——平板段
 * 流内右栏不被误关）。双开同关（遮罩/Esc 关的是「抽屉层」整体，对应关闭通道
 * 无从区分左右——点在外面不落在任一抽屉上）；无在场抽屉时原引用返回（零写
 * 不触发重渲）。转移由 shellDrawers.test.ts 直测锁定。
 */
export function closeVisibleDrawers(
  d: ShellDrawersState,
  leftBp: boolean,
  rightBp: boolean
): ShellDrawersState {
  const next = {
    leftOpen: leftBp ? false : d.leftOpen,
    rightOpen: rightBp ? false : d.rightOpen
  };
  return next.leftOpen === d.leftOpen && next.rightOpen === d.rightOpen ? d : next;
}
