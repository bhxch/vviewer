// appShellZenEsc.test.ts — AppShell 桌面 Esc 优先级快照（spec 2026-10-19 §3）源码
// 契约。根 vitest 无 svelte 插件，AppShell 不可挂载——按既有「源码契约断言」先例
// （appShellZenMobile.test.ts/appShellFontScroll.test.ts）锁定接线；三态分派语义
// 本身是 layout.ts 纯函数（zenEscAction，layout.test.ts 直测），行为由 e2e
// b-layout-zen LZ-05 收口。
//
// 背景（Task 5 e2e 发现的缺陷回归锚）：面板容器的 Esc handler 关面板时 Svelte 5
// 把 DOM 更新同步落地，keydown 冒泡到 window 时面板已被移除——onKey 的实时
// DOM 查询恒 false，一次 Esc 会「关面板 + 退 zen」双动作，违反「面板优先只关
// 面板」。修复 = window capture 相监听在面板 handler 动手前快照面板存在性。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function readSrc(relFromWeb: string): string {
  return readFileSync(
    [`apps/web/${relFromWeb}`, relFromWeb].map((p) => resolve(p)).find((p) => existsSync(p))!,
    'utf8'
  );
}

describe('Esc 优先级快照（spec §3：面板优先只关面板，Svelte 5 同步 flush 修正）', () => {
  const src = readSrc('src/lib/AppShell.svelte');

  it('capture 相快照监听在场：Escape 事件先于面板自带 handler 记录面板存在性', () => {
    expect(src).toContain("window.addEventListener('keydown', snapOverlay, true)");
    expect(src).toMatch(/snapOverlay[\s\S]{0,200}escOverlayAtStart = anyOverlayOpen\(\)/);
  });

  it('onKey 的 zenEscAction 消费快照而非实时 DOM 查询（同步 flush 下后者恒 false）', () => {
    // spec A Task 4：入参扩 zenSideOpen（closeZenSide 新档，layout.ts 签名同源）；
    // D7 P-C4（residuals closure Task 6）：再扩 drawerOpen（closeDrawer 抽屉档——
    // 实时判定安全，抽屉无自带 Esc handler 的同步 flush 竞态面）
    expect(src).toMatch(
      /const action = zenEscAction\(\{\s*overlaysOpen: escOverlayAtStart,\s*zenSideOpen: zenSide !== 'none',\s*drawerOpen: drawerBackdropActive\(\),\s*zen: layout\.zen\s*\}\)/
    );
    // onKey 冒泡相内不再实时查面板（chromeMenu 直读状态除外——其无自有 Esc handler）
    expect(src).toMatch(/if \(e\.key === 'Escape'\)[\s\S]{0,400}?escOverlayAtStart/);
  });

  it('closeZenSide 新档（spec A §4.2/§8 Task 4）：Esc 先关 zen 打开的栏（自有动作 preventDefault，无 history 面），面板在场优先级不变', () => {
    expect(src).toMatch(
      /else if \(action === 'closeZenSide'\)[\s\S]{0,200}e\.preventDefault\(\);\s*closeZenSide\(\)/
    );
    // exitZen 分支保持在 closeZenSide 之后（两段退出：第一段关栏、第二段退 zen）
    expect(src).toMatch(/if \(action === 'exitZen'\)[\s\S]{0,200}toggleZen\(\)/);
  });

  it('zen 目录浮钮 aria-pressed 接线（spec A Task 4）：开合态经 zenSide 表达、点击 toggleZenSide（同侧再点=关）', () => {
    expect(src).toMatch(/vv-zen-toc-btn vv-zen-toc-left"[\s\S]{0,300}aria-pressed=\{zenSide === 'left'\}/);
    expect(src).toMatch(/vv-zen-toc-btn vv-zen-toc-right"[\s\S]{0,300}aria-pressed=\{zenSide === 'right'\}/);
    expect(src).toMatch(/aria-pressed=\{zenSide === 'left'\}[\s\S]{0,120}onclick=\{\(\) => toggleZenSide\('left'\)\}/);
    expect(src).toMatch(/aria-pressed=\{zenSide === 'right'\}[\s\S]{0,120}onclick=\{\(\) => toggleZenSide\('right'\)\}/);
  });

  it('快照监听随 effect 卸载清理（capture 标记与注册对称）', () => {
    expect(src).toContain("window.removeEventListener('keydown', snapOverlay, true)");
  });
});

describe('终审修复锚（2026-10-19 波）：合成 Esc 通道对全部 overlay 成立', () => {
  const src = readSrc('src/lib/AppShell.svelte');

  it('I-3：OVERLAY_SELECTOR 含 .vv-status-picker（zen 下状态栏候选浮层算 overlay——桌面 Esc 只关浮层不退 zen，移动端返回键可关不残留）', () => {
    const sel = src.match(/const OVERLAY_SELECTOR = \[([\s\S]*?)\]\.join/);
    expect(sel).not.toBeNull();
    expect(sel![1]).toContain('.vv-status-picker');
  });

  it('LZ-30：OVERLAY_SELECTOR 含 #md-lightbox-overlay（markdown 灯箱 body 级单例算 overlay——zen 中 Esc 只关灯箱不退 zen）', () => {
    const sel = src.match(/const OVERLAY_SELECTOR = \[([\s\S]*?)\]\.join/);
    expect(sel).not.toBeNull();
    expect(sel![1]).toContain('#md-lightbox-overlay');
  });

  it('I-2：.vv-tbmenu-pop 容器 onkeydown Esc——合成 Esc 的派发目标恰是 pop 本体，window 兜底的 contains 守卫会挡下，容器通道是唯一到达路径', () => {
    // 标签栏收敛 Task 1：切换器 + ＋/⋯ 簇融合为 TabBarMenu 单浮层，Esc 容器通道
    // 锚随迁读新宿主源（DOM 契约形态逐字对应——浮层状态名 menuOpen、class
    // .vv-tbmenu-pop 由本计划钉死）。间距上界 400：pop 容器在 class 之后、
    // onkeydown 之前插入 style/bind:this/oncontextmenu 整块——Esc 通道契约本体
    // 零变化，仅上界随迁
    const tabBarMenu = readSrc('src/lib/TabBarMenu.svelte');
    expect(tabBarMenu).toMatch(
      /class="vv-tbmenu-pop"[\s\S]{0,400}onkeydown=\{\(e\) => \{\s*if \(e\.key === 'Escape'\) \{\s*e\.preventDefault\(\);\s*menuOpen = false;\s*\}\s*\}\}/
    );
    // window 兜底保留（target 在浮层外的物理 Esc 走兜底），与容器通道按 target 互补不双触发
    expect(tabBarMenu).toContain('!popEl.contains(e.target)');
  });
});

describe('D7 P-C4 抽屉遮罩与 Esc 抽屉档（residuals closure Task 6）源码契约', () => {
  const src = readSrc('src/lib/AppShell.svelte');

  it('遮罩不是浮层：OVERLAY_SELECTOR 不入册 .vv-drawer-backdrop（LZ-30/31 的「面板在场」判定不得被遮罩污染）', () => {
    const sel = src.match(/const OVERLAY_SELECTOR = \[([\s\S]*?)\]\.join/);
    expect(sel).not.toBeNull();
    expect(sel![1]).not.toContain('vv-drawer-backdrop');
  });

  it('遮罩 markup：{#if} 条件挂载 + role="presentation"（空壳不进 AT 树，纯指针关闭面）', () => {
    expect(src).toMatch(
      /\{#if drawerBackdropActive\(\)\}[\s\S]{0,1200}?class="vv-drawer-backdrop"[\s\S]{0,400}?role="presentation"[\s\S]{0,200}?onclick=\{closeDrawersFromBackdrop\}/
    );
  });

  it('Esc 分支传入 drawerOpen（抽屉层入链）且 closeDrawer 档 preventDefault + 关抽屉', () => {
    expect(src).toMatch(/const action = zenEscAction\(\{[\s\S]{0,300}?drawerOpen: drawerBackdropActive\(\)/);
    expect(src).toMatch(
      /else if \(action === 'closeDrawer'\)\s*\{[\s\S]{0,600}?e\.preventDefault\(\);\s*closeDrawersFromBackdrop\(\)/
    );
  });

  it('遮罩可见判定与关闭转移消费 shellDrawers 纯模块（抽屉状态机单源，AppShell 不内联真值表）', () => {
    expect(src).toMatch(/drawerBackdropVisible,\s*\n\s*closeVisibleDrawers|closeVisibleDrawers,[\s\S]{0,120}drawerBackdropVisible/);
  });
});
