// shellDrawers.test.ts — 移动端双抽屉开合状态机（FE-2 自 AppShell.svelte 抽出的
// 纯模块）直测：锁定双抽屉独立开合（e937d05 钉死的产品语义）、BUG-61 抽屉断点
// 点树自动收左抽屉（右抽屉不联动）、语言轻入口手机断点置位开右抽屉、D7 P-C4
// 抽屉遮罩可见判定与点外/Esc 关闭转移。断点门（matchMedia）由 AppShell 求值
// 传入，本测试直接以布尔驱动；DOM/类名行为由 e2e（t-pwa BUG-61 / b-override-lang
// LANG-04/06 的 closeRightIfOpened 编排 / b-layout-zen-deep LZ-31~33 遮罩与 Esc 链）
// 收口。
import { describe, expect, it } from 'vitest';
import {
  DRAWERS_CLOSED,
  closeVisibleDrawers,
  drawerBackdropVisible,
  drawersAfterTreeOpen,
  openRightDrawerForMetaLang,
  toggleLeftDrawer,
  toggleRightDrawer
} from './shellDrawers';

describe('shellDrawers 双抽屉开合状态机（独立开合：e937d05 钉死语义）', () => {
  it('初始态双收（DRAWERS_CLOSED）；☰/ℹ 各自切换互不影响另一侧', () => {
    expect(DRAWERS_CLOSED).toEqual({ leftOpen: false, rightOpen: false });
    const onlyLeft = toggleLeftDrawer(DRAWERS_CLOSED);
    expect(onlyLeft).toEqual({ leftOpen: true, rightOpen: false });
    const onlyRight = toggleRightDrawer(DRAWERS_CLOSED);
    expect(onlyRight).toEqual({ leftOpen: false, rightOpen: true });
    // 双开 → 各自再切回，另一侧保持
    const both = toggleRightDrawer(onlyLeft);
    expect(both).toEqual({ leftOpen: true, rightOpen: true });
    expect(toggleLeftDrawer(both)).toEqual({ leftOpen: false, rightOpen: true });
    expect(toggleRightDrawer(both)).toEqual({ leftOpen: true, rightOpen: false });
  });

  it('BUG-61：≤900px 抽屉断点点树自动收左抽屉（遮挡主阅读区）；已收时同引用返回（零写）', () => {
    const open = { leftOpen: true, rightOpen: false };
    expect(drawersAfterTreeOpen(open, true)).toEqual({ leftOpen: false, rightOpen: false });
    const closed = { leftOpen: false, rightOpen: false };
    expect(drawersAfterTreeOpen(closed, true)).toBe(closed); // 已收：不再写新状态
  });

  it('BUG-61 断点门：非断点（桌面无抽屉机制）点树不动——同引用返回', () => {
    const open = { leftOpen: true, rightOpen: false };
    expect(drawersAfterTreeOpen(open, false)).toBe(open);
  });

  it('点树不联动右抽屉（独立开合：右抽屉开着也只收左侧——全高遮挡命中点由用例/用户显式关合，e937d05）', () => {
    const both = { leftOpen: true, rightOpen: true };
    expect(drawersAfterTreeOpen(both, true)).toEqual({ leftOpen: false, rightOpen: true });
    // ≤600px 关右抽屉后再碰树：不误触重开、也不误动左抽屉已收态
    const rightClosed = { leftOpen: false, rightOpen: false };
    expect(drawersAfterTreeOpen(rightClosed, true)).toBe(rightClosed);
  });

  it('语言轻入口：手机断点置位开右抽屉（非切换——已开保持开），左抽屉不动', () => {
    const closed = { leftOpen: false, rightOpen: false };
    expect(openRightDrawerForMetaLang(closed)).toEqual({ leftOpen: false, rightOpen: true });
    const leftOpen = { leftOpen: true, rightOpen: false };
    expect(openRightDrawerForMetaLang(leftOpen)).toEqual({ leftOpen: true, rightOpen: true });
    const already = { leftOpen: false, rightOpen: true };
    const next = openRightDrawerForMetaLang(already);
    expect(next).toEqual({ leftOpen: false, rightOpen: true }); // 置位非切换
    expect(next.rightOpen).toBe(true);
  });
});

describe('抽屉遮罩（D7 P-C4）：可见判定 drawerBackdropVisible（遮罩在场 ⇔ Esc 可关抽屉）', () => {
  it('手机档（≤600px：左右断点都真）——任一开即可见，双开亦可见', () => {
    const T = { leftBp: true, rightBp: true };
    expect(drawerBackdropVisible({ leftOpen: true, rightOpen: false }, T.leftBp, T.rightBp, false)).toBe(true);
    expect(drawerBackdropVisible({ leftOpen: false, rightOpen: true }, T.leftBp, T.rightBp, false)).toBe(true);
    expect(drawerBackdropVisible({ leftOpen: true, rightOpen: true }, T.leftBp, T.rightBp, false)).toBe(true);
    expect(drawerBackdropVisible(DRAWERS_CLOSED, T.leftBp, T.rightBp, false)).toBe(false);
  });

  it('平板段（601–900px：左真右假）——右开无抽屉视觉（右栏流内）不亮遮罩，左开才亮', () => {
    expect(drawerBackdropVisible({ leftOpen: true, rightOpen: true }, true, false, false)).toBe(true);
    expect(drawerBackdropVisible({ leftOpen: false, rightOpen: true }, true, false, false)).toBe(false);
  });

  it('桌面段（≥901px：两断点都假）——恒不可见（桌面无抽屉机制，约束：桌面行为零变化）', () => {
    expect(drawerBackdropVisible({ leftOpen: true, rightOpen: true }, false, false, false)).toBe(false);
    expect(drawerBackdropVisible(DRAWERS_CLOSED, false, false, false)).toBe(false);
  });

  it('zen 恒不可见：zen 隐抽屉本体，zen 目录入口开侧走 zenSide 自有通道（浮钮/Esc/返回键），遮罩不得介入', () => {
    expect(drawerBackdropVisible({ leftOpen: true, rightOpen: true }, true, true, true)).toBe(false);
  });
});

describe('抽屉遮罩（D7 P-C4）：点外/Esc 关闭转移 closeVisibleDrawers', () => {
  it('在场抽屉随各自断点关闭；断点外开合位无抽屉视觉不动（右栏流内不被误关）', () => {
    // 手机档双开 → 双关（关的是「抽屉层」整体）
    expect(closeVisibleDrawers({ leftOpen: true, rightOpen: true }, true, true)).toEqual(DRAWERS_CLOSED);
    // 平板段（左真右假）：只关左；右开合位保留（流内右栏非抽屉，不属遮罩/Esc 关闭面）
    expect(closeVisibleDrawers({ leftOpen: true, rightOpen: true }, true, false)).toEqual({
      leftOpen: false,
      rightOpen: true
    });
    // 单开单关
    expect(closeVisibleDrawers({ leftOpen: true, rightOpen: false }, true, true)).toEqual(DRAWERS_CLOSED);
  });

  it('无在场抽屉（双关/桌面）原引用返回——零写不触发重渲', () => {
    const closed = DRAWERS_CLOSED;
    expect(closeVisibleDrawers(closed, true, true)).toBe(closed);
    const open = { leftOpen: true, rightOpen: true };
    expect(closeVisibleDrawers(open, false, false)).toBe(open);
  });
});
