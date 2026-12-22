import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { injectDir, openTreeFile, PIXEL_PNG_B64 } from './b-markdown-html-docs-helpers';
import { centerOf, openTouchSession } from './touch';

/**
 * b-md-lightbox 灯箱全交互冒烟（md-lightbox 计划 Task 3）：
 * - 开/导航/关：点击图开 body 级单例 overlay，←/→（环绕）计数徽标变化，Esc 关；
 * - 画廊共集：graphviz 本地引擎（viz-js 动态 import）渲染的图表 svg 经
 *   collectGallery 入列——开灯箱后 next 三步到位（img 宿主隐藏/svg 宿主显示）；
 * - 缩放：+ 键视口中心 1.25 倍步进（stage transform scale 变化）、r 键复位 1:1；
 * - 平移：鼠标拖拽 stage → transform translate 增量变化（chromium project 桌面
 *   基准，375px 移动视口拖拽坐标不可靠沿用 TA-02 惯例跳过）；拖尾 click 被吞
 *   （dragMoved >3px 阈值）——overlay 仍开即证。
 * - LE-13~15（2026-12-22 残余收口 Task 8，P-H4/M-C3）：触屏双指捏合缩放与松手
 *   不误关 / 捏合抬一指接续平移不跳变 + 灯箱手势不滚动宿主页面 / 多渲染实例
 *   owner 隔离（两 markdown 文档各开灯箱互不影响）。
 * 断言面读 stage 内联 style（applyState 直写 transform，真实浏览器行为；jsdom 之外
 * 才可测缩放/拖拽——台账雷区）。注入通道与 b-md-diagrams 组一致（injectDir +
 * openTreeFile）；夹具落 samples/md/（readFileSync 注入，样例库与 e2e 共用）。
 * 采样文档仅 graphviz 围栏（本地渲染无外部网络），无需 kroki 拦截。
 */
const samplerPath = fileURLToPath(new URL('../../../samples/md/lightbox-sampler.md', import.meta.url));
const SAMPLER = readFileSync(samplerPath, 'utf-8');

async function openSampler(page: Parameters<typeof injectDir>[0]): Promise<void> {
  await injectDir(page, [{ name: 'lightbox-sampler.md', content: SAMPLER }]);
  await openTreeFile(page, 'lightbox-sampler.md');
  await expect(page.locator('.vv-markdown')).toBeVisible({ timeout: 20_000 });
}

// ---------- LE-13..15（2026-12-22 残余收口 Task 8）域内装置 ----------

/** stage transform 内的 scale 值（applyState 直写 `translate(Xpx, Ypx) scale(Z)`） */
async function scaleOf(page: Parameters<typeof injectDir>[0]): Promise<number> {
  const style = await page.locator('#md-lightbox-overlay .md-lightbox-stage').getAttribute('style');
  const m = /scale\(([\d.]+)\)/.exec(style ?? '');
  return m === null ? NaN : Number(m[1]);
}

/** stage transform 的 tx/ty 值 */
async function translateOf(page: Parameters<typeof injectDir>[0]): Promise<{ tx: number; ty: number }> {
  const style = await page.locator('#md-lightbox-overlay .md-lightbox-stage').getAttribute('style');
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(style ?? '');
  return m === null ? { tx: NaN, ty: NaN } : { tx: Number(m[1]), ty: Number(m[2]) };
}

/** 带图片的 markdown 文档体（data URI 像素图，UFB-08d 同款通道） */
const imgMd = (n: number): string =>
  `# doc-${n}\n\n` +
  Array.from({ length: n }, (_, i) => `![p${i}](data:image/png;base64,${PIXEL_PNG_B64})\n`).join('\n');

test.describe('b-md-lightbox 灯箱全交互', () => {
  test('开-导航-关：点击图开 overlay，←/→ 计数徽标环绕变化，Esc 关', async ({ page }) => {
    test.setTimeout(60_000);
    await openSampler(page);
    const imgs = page.locator('.vv-markdown img[data-md-lightbox]');
    await expect(imgs).toHaveCount(3);
    const overlay = page.locator('#md-lightbox-overlay');

    // 开：点击首图 → 画廊计 4 条（3 img + 1 图表 svg），计数徽标 1/4
    await imgs.first().click();
    await expect(overlay).toBeVisible();
    const count = overlay.locator('.md-lightbox-count');
    await expect(count).toHaveText('1/4');

    // →/→ 环绕导航：1→2→1→4（index 0 左移环绕到末位）
    await page.keyboard.press('ArrowRight');
    await expect(count).toHaveText('2/4');
    await page.keyboard.press('ArrowLeft');
    await expect(count).toHaveText('1/4');
    await page.keyboard.press('ArrowLeft');
    await expect(count).toHaveText('4/4');

    // 关：Esc 摘除 body 级 overlay
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
  });

  test('图表 svg 在画廊内：开灯箱后 next 三步到 graphviz 图', async ({ page }) => {
    test.setTimeout(60_000);
    await openSampler(page);
    // 图表先真实渲染（collectGallery 点击时收集 .md-diagram-view svg）
    await expect(page.locator('.vv-markdown .md-diagram-view svg')).toBeVisible({ timeout: 30_000 });
    const overlay = page.locator('#md-lightbox-overlay');
    await page.locator('.vv-markdown img[data-md-lightbox]').first().click();
    await expect(overlay).toBeVisible();

    // next 按钮三步到画廊末位（图表 svg 条目）：svg 宿主注入显示、img 克隆隐藏
    await overlay.locator('.md-lightbox-btn-next').click();
    await overlay.locator('.md-lightbox-btn-next').click();
    await overlay.locator('.md-lightbox-btn-next').click();
    await expect(overlay.locator('.md-lightbox-count')).toHaveText('4/4');
    const svgHost = overlay.locator('.md-lightbox-svg');
    await expect(svgHost).toBeVisible();
    await expect(svgHost.locator('svg')).toBeVisible();
    await expect(overlay.locator('img.md-lightbox')).toBeHidden();
  });

  test('缩放：+ 键 transform scale 步进、r 键复位 1:1', async ({ page }) => {
    test.setTimeout(60_000);
    await openSampler(page);
    const overlay = page.locator('#md-lightbox-overlay');
    await page.locator('.vv-markdown img[data-md-lightbox]').first().click();
    await expect(overlay).toBeVisible();
    const stage = overlay.locator('.md-lightbox-stage');
    await expect(stage).toHaveAttribute('style', /scale\(1\)/);

    // + 键视口中心 1.25 倍步进：scale 变化（中心锚定连带 translate 偏移，不锁定值）
    await page.keyboard.press('+');
    await expect(stage).toHaveAttribute('style', /scale\(1\.25\)/);
    await page.keyboard.press('+');
    await expect(stage).toHaveAttribute('style', /scale\(1\.5625\)/);

    // r 键复位：translate 归零、scale 回 1
    await page.keyboard.press('r');
    await expect(stage).toHaveAttribute('style', /translate\(0px, 0px\) scale\(1\)/);
  });

  test('平移：鼠标拖拽后 transform translate 增量变化', async ({ page }) => {
    test.skip(test.info().project.name !== 'chromium', '鼠标拖拽平移桌面基准（chromium project，TA-02 惯例）');
    test.setTimeout(60_000);
    await openSampler(page);
    const overlay = page.locator('#md-lightbox-overlay');
    await page.locator('.vv-markdown img[data-md-lightbox]').first().click();
    await expect(overlay).toBeVisible();
    const stage = overlay.locator('.md-lightbox-stage');
    await expect(stage).toHaveAttribute('style', /translate\(0px, 0px\) scale\(1\)/);

    // 拖拽 (+96, +48)（分步位移，越过 3px dragMoved 阈值）→ translate 增量写入。
    // 起点取视口中心：stage 铺满 overlay，命中克隆图也经冒泡触发 stage mousedown
    const vx = page.viewportSize()!.width / 2;
    const vy = page.viewportSize()!.height / 2;
    await page.mouse.move(vx, vy);
    await page.mouse.down();
    await page.mouse.move(vx + 96, vy + 48, { steps: 8 });
    await page.mouse.up();

    await expect(stage).toHaveAttribute('style', /translate\(96px, 48px\) scale\(1\)/);
    // 拖拽吞尾 click（dragMoved）：不误关，overlay 仍开
    await expect(overlay).toBeVisible();
  });
});

test.describe('b-md-lightbox 触屏 pinch 与多实例 owner（LE-13..15，2026-12-22 残余收口 Task 8）', () => {
  // CDP 触摸合成走 e2e/touch.ts 共享 helper（UFB-08c/d touchGesture 的可导入版）；
  // 语义实证见 touch.ts 头注：touchEnd 所列触点=被抬起手指、空数组=全抬、派生
  // pointer 事件派发可能晚于 send 返回（帧间读 DOM 用浮点值容差断言）。

  test('LE-13 双指捏合缩放：张开放大/合拢缩小/松手不误关（P-H4/M-C3）', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', '触屏捏合需 hasTouch——mobile project（UFB-08c 惯例）');
    test.setTimeout(60_000);
    await injectDir(page, [{ name: 'pinch.md', content: imgMd(1) }]);
    await openTreeFile(page, 'pinch.md');
    const overlay = page.locator('#md-lightbox-overlay');
    await page.locator('.vv-markdown img[data-md-lightbox]').first().tap();
    await expect(overlay).toBeVisible();
    const stage = overlay.locator('.md-lightbox-stage');
    await expect(stage).toHaveAttribute('style', /scale\(1\)/);
    const c = await centerOf(page, '#md-lightbox-overlay');

    // 双指张开 ±40 → ±100（指距 ×2.5 → zoomAt 2.5 倍，中点锚定在视口中心）
    await test.step('张开放大', async () => {
      const s = await openTouchSession(page);
      const at = (k: number) => [
        { x: c.x - (40 + (60 * k) / 8), y: c.y, id: 0 },
        { x: c.x + (40 + (60 * k) / 8), y: c.y, id: 1 }
      ];
      await s.send('touchStart', at(0));
      for (let k = 1; k <= 8; k++) await s.send('touchMove', at(k));
      await s.send('touchEnd', []);
      await s.close();
      expect(await scaleOf(page)).toBeGreaterThan(2); // 2.5 倍（限幅 8 内）
      await expect(overlay).toBeVisible(); // 捏合松手不误关（dragMoved 吞 click）
    });

    // 双指合拢 ±100 → ±50（指距 ×0.5）→ 缩小但保持 ≥ 下限 0.2 的方向语义
    await test.step('合拢缩小', async () => {
      const s = await openTouchSession(page);
      const at = (k: number) => [
        { x: c.x - (100 - (50 * k) / 8), y: c.y, id: 0 },
        { x: c.x + (100 - (50 * k) / 8), y: c.y, id: 1 }
      ];
      await s.send('touchStart', at(0));
      for (let k = 1; k <= 8; k++) await s.send('touchMove', at(k));
      await s.send('touchEnd', []);
      await s.close();
      expect(await scaleOf(page)).toBeLessThan(2); // 相对上一步缩小
      await expect(overlay).toBeVisible();
    });
  });

  test('LE-14 捏合抬一指接续平移不跳变 + 灯箱双指手势不滚动宿主页面（P-H4）', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', '触屏捏合需 hasTouch——mobile project（UFB-08c 惯例）');
    test.setTimeout(60_000);
    // 长文档（宿主 .vv-viewer-scroll 可滚）：30 段 + 图 + 90 段——图下方留足内容，
    // 滚动才能把图置于视口中部（图在文档尾时最大滚动只到视口底缘，中心点会被固定
    // 浮钮 .vv-drawer-toggle 盖住 → tap 的 receives-events 永不过，诊断实证）
    const long =
      `# long\n\n${Array.from({ length: 30 }, (_, i) => `第 ${i} 段文本。\n\n`).join('')}` +
      `${imgMd(1)}\n${Array.from({ length: 90 }, (_, i) => `第 ${i + 30} 段文本。\n\n`).join('')}`;
    await injectDir(page, [{ name: 'pinch-pan.md', content: long }]);
    await openTreeFile(page, 'pinch-pan.md');
    await expect(page.locator('.vv-markdown img[data-md-lightbox]').first()).toBeVisible({ timeout: 20_000 });
    const scroller = page.locator('.vv-viewer-scroll');

    const img = page.locator('.vv-markdown img[data-md-lightbox]').first();
    await img.evaluate((el) => {
      const sc = el.closest('.vv-viewer-scroll') as HTMLElement;
      const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
      sc.scrollTop = top - sc.clientHeight / 2;
    });
    const overlay = page.locator('#md-lightbox-overlay');
    await img.tap();
    await expect(overlay).toBeVisible();
    // 宿主滚动定锚：开灯箱后再设（tap 的滚入视口与 markdown 异步渲染都会动 scrollTop
    // ——灯箱开着时经 evaluate 直写仍生效），手势前后差值即「灯箱手势不滚宿主」判据
    await scroller.evaluate((el) => {
      el.scrollTop = 300;
    });
    const hostScroll0 = await scroller.evaluate((el) => el.scrollTop);
    expect(hostScroll0).toBeGreaterThan(0);
    const c = await centerOf(page, '#md-lightbox-overlay');

    // 双指张开 ±60 → ±120（zoom 2），随后 touchEnd 只列 id=1（抬右指、留左指——
    // touch.ts 头注语义），灯箱 pointerup(rebase) 后左指继续平移
    const s = await openTouchSession(page);
    const at = (k: number) => [
      { x: c.x - (60 + (60 * k) / 8), y: c.y, id: 0 },
      { x: c.x + (60 + (60 * k) / 8), y: c.y, id: 1 }
    ];
    await s.send('touchStart', at(0));
    for (let k = 1; k <= 8; k++) await s.send('touchMove', at(k));
    await s.send('touchEnd', [{ x: c.x + 120, y: c.y, id: 1 }]);
    const t0 = await translateOf(page); // 接续基准（rebase 锚 = 左指现位 + 当前 tx/ty）

    // 左指接续平移 +60/+30：translate = 基准 + 位移（无跳变——rebase 以剩余指针
    // 现位为 panFrom，若实现漏 rebase 则基准错位 ≤ 指距量级，此断言红）
    await s.send('touchMove', [{ x: c.x - 120 + 60, y: c.y + 30, id: 0 }]);
    await s.send('touchEnd', []);
    await s.close();
    const t1 = await translateOf(page);
    expect(t1.tx).toBeCloseTo(t0.tx + 60, 0);
    expect(t1.ty).toBeCloseTo(t0.ty + 30, 0);

    // 松手不误关 + 宿主页面未被灯箱手势滚动（overlay/stage touch-action:none 把
    // 双指/单指手势全收进指针通道，不产生宿主滚动接管）
    await expect(overlay).toBeVisible();
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(hostScroll0);
  });

  test('LE-15 多渲染实例 owner：两 markdown 文档各开灯箱互不影响、切换无幽灵 overlay（M-C3）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    // 两文档图数不同（2 vs 3）→ 计数徽标 1/2 vs 1/3 兼作「哪份文档的灯箱」判别面
    await injectDir(page, [
      { name: 'owner-a.md', content: imgMd(2) },
      { name: 'owner-b.md', content: imgMd(3) }
    ]);
    await openTreeFile(page, 'owner-a.md');
    const overlay = page.locator('#md-lightbox-overlay');

    // ① A 的灯箱开着切到 b.md：Ctrl+P 快速打开（overlay 全屏遮挡指针面，键盘路径；
    //    灯箱键集不含 Ctrl+P/Enter，输入守卫放行 quickopen 输入）→ A 渲染实例随切换
    //    destroy → removeLightboxOverlay(ownerA) 命中自身代币摘除——overlay 不泄入
    //    b.md 视图（无幽灵单例；owner 校验防「非 owner 误删」由 lightbox.test.ts:172
    //    单测承载——单 ViewerPane 实例拓扑下 destroy 恒为 owner 自身，跨例 skip 路径
    //    在应用内不可达，见域文档 §13）
    await page.locator('.vv-markdown img[data-md-lightbox]').first().click();
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('.md-lightbox-count')).toHaveText('1/2');
    await page.keyboard.press('Control+p');
    await expect(page.locator('.vv-quickopen')).toBeVisible();
    await page.keyboard.type('owner-b');
    await expect(page.locator('.vv-quickopen-row', { hasText: 'owner-b.md' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.vv-tab.active', { hasText: 'owner-b.md' })).toBeVisible();
    await expect(overlay).toHaveCount(0);

    // ② B 的灯箱：单例重建后归属换 B、视图态复位（scale 1、计数 1/3）
    await page.locator('.vv-markdown img[data-md-lightbox]').first().click();
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('.md-lightbox-count')).toHaveText('1/3');
    await expect(overlay.locator('.md-lightbox-stage')).toHaveAttribute('style', /scale\(1\)/);
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);

    // ③ 切回 a.md 再开灯箱：互不影响——A 的画廊/视图态独立成立
    await page.keyboard.press('Control+p');
    await expect(page.locator('.vv-quickopen')).toBeVisible();
    await page.keyboard.type('owner-a');
    await expect(page.locator('.vv-quickopen-row', { hasText: 'owner-a.md' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.vv-tab.active', { hasText: 'owner-a.md' })).toBeVisible();
    await page.locator('.vv-markdown img[data-md-lightbox]').first().click();
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('.md-lightbox-count')).toHaveText('1/2');
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
  });
});
