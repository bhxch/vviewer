import { expect, type Page } from '@playwright/test';

/**
 * CDP 触摸合成共享装置（2026-12-22 残余收口 Task 8，D9 触屏手势域）。
 *
 * 通道 = `page.context().newCDPSession(page)` + `Input.dispatchTouchEvent`（仓内既有
 * 形态：b-user-feedback 的 touchGesture / b-tabbar-scroll 的 touchSwipe 均为此形态，
 * 二者为 spec 内局部函数未导出——spec 之间禁互导（eslint `no-restricted-imports`，
 * README §7），故本文件以 helper 形态（非 `.spec.` 后缀，Playwright `testMatch` 不收）
 * 提供可导入版本；既有 spec 内副本不动（收敛另行立项，helpers.ts 头注同口径）。
 *
 * 语义注记（2026-12-23 探针实证，apps/web/e2e 临时 probe spec 四例，提交前删除）：
 * - chromium project（无 hasTouch）下 `Input.dispatchTouchEvent` 直接可用：注入的
 *   touch 输入照常派生 PointerEvents（pointerType='touch'）+ 兼容鼠标事件，无需先
 *   `Emulation.setTouchEmulationEnabled`（该开关只影响媒介查询/maxTouchPoints 面，
 *   pointerType 由输入通道决定）。
 * - `touchEnd` 的 `touchPoints` 语义为「**被抬起**的触点」：传空数组 = 全部抬起；
 *   传单点 = 只抬起该指、其余手指保持按下（探针 D 实证：touchEnd([指A]) 只出指 A
 *   的 pointerup，指 B 的 pointerup 直到 touchEnd([]) 才出现）——双指捏合后抬一指
 *   接续平移走 CDP 原生通道即可，无需合成事件。后续 touchMove 须用**仍按住**手指
 *   的 id/坐标；对已抬手指发 move 会被当作新触点（新 pointerdown）。
 * - 触点 id ≠ PointerEvent.pointerId（同会话内 id 0/1 → pointerId 2/3，浏览器侧
 *   自行编号）——消费侧不得假设两值相等。
 * - 长按（静止 700ms）不合成 contextmenu（桌面 Chromium 形态）；松手后合成 click
 *   ——消费侧若不欲 tap 语义须自行抑制。
 * - touch-action:auto 表面上双指手势首帧 move 即 pointercancel（浏览器认领页面级
 *   手势）；touch-action:none 表面（灯箱 overlay/stage、colhandle）指针流全程存活。
 * - 派生 pointer 事件的 DOM 派发可能晚于 `send` 返回（TP-11 实测：+200/+400 两帧
 *   touchMove 后立读宽度为 460 非 480——第二帧效果在下一帧才落 DOM）；send 与读
 *   DOM 之间用 `touchSettle`（等两帧）。
 */

/** 触点：视口坐标 + 可选触点 id（多指按 id 区分，缺省 0） */
export interface TouchPoint {
  x: number;
  y: number;
  id?: number;
}

export type TouchType = 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel';

export interface TouchSession {
  /** 单帧派发（帧内触点集为**全量当前按下状态**，非增量） */
  send(type: TouchType, points: TouchPoint[]): Promise<void>;
  /** 摘除 CDP 会话（帧序列结束后调用；page 每 test 重建即隔离，无残留面） */
  close(): Promise<void>;
}

/** 打开跨帧触摸会话：需要在两帧之间读 DOM（拖拽落点指示/transform 等）的场景用 */
export async function openTouchSession(page: Page): Promise<TouchSession> {
  const cdp = await page.context().newCDPSession(page);
  return {
    async send(type, points) {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0 }))
      });
    },
    async close() {
      await cdp.detach();
    }
  };
}

/** 帧间读 DOM 前的落盘等待：连续 `dispatchTouchEvent` 的派生 pointer 事件派发可能
 * 晚于 send 返回（探针实证：两帧 touchMove 后立读 DOM 只见第一帧效果——TP-11 实测
 * +200/+400 两帧后读宽为 460 非 480）；等两帧确保已派发 touchmove 全部落 DOM。
 * send → 立即读 DOM 的用例段之间调用。 */
export async function touchSettle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** 单指拖动（touchStart → steps 帧插值 touchMove → touchEnd），b-user-feedback
 * touchGesture 同构（同步插值，无帧间等待） */
export async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 10
): Promise<void> {
  const s = await openTouchSession(page);
  const at = (k: number): TouchPoint => ({
    x: from.x + ((to.x - from.x) * k) / steps,
    y: from.y + ((to.y - from.y) * k) / steps,
    id: 0
  });
  await s.send('touchStart', [at(0)]);
  for (let k = 1; k <= steps; k++) await s.send('touchMove', [at(k)]);
  await s.send('touchEnd', []);
  await s.close();
}

/** 双指对称捏合：两指水平对称分布于 center ± fromDist，合拢/张开至 ± toDist
 * （toDist > fromDist = 张开放大；帧间同步插值，末帧双指全抬） */
export async function touchPinch(
  page: Page,
  center: { x: number; y: number },
  fromDist: number,
  toDist: number,
  steps = 8
): Promise<void> {
  const s = await openTouchSession(page);
  const d = (k: number): number => fromDist + ((toDist - fromDist) * k) / steps;
  const pts = (k: number): TouchPoint[] => [
    { x: center.x - d(k), y: center.y, id: 0 },
    { x: center.x + d(k), y: center.y, id: 1 }
  ];
  await s.send('touchStart', pts(0));
  for (let k = 1; k <= steps; k++) await s.send('touchMove', pts(k));
  await s.send('touchEnd', []);
  await s.close();
}

/** 元素中心（视口坐标）——b-user-feedback centerOf 同构 */
export async function centerOf(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).boundingBox();
  expect(box, `${selector} 未布局`).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}
