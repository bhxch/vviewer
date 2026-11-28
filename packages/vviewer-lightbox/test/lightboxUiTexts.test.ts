// lightboxUiTexts.test.ts — L1 族③（closure Task 11）：灯箱控制钮 aria-label
// setter 缝单测。
//
// 缝形态（与 hexUiTexts.test.ts / closure Task 9、doc uiTexts.test.ts / Task 10
// 同构）：`setLightboxUiTexts(partial getter 对象 | null)` 单缝——6 键聚一份
// LightboxUiTexts 记录，包内英文缺省，双端装配注入目录 getter（catalogs
// `lightbox.*` 键域，双端对称）。getter 为读取时刻求值纪律——注入函数体内现取
// 当下 locale 译文。
//
// 断言面：
// ① 缺省英文：lightboxUiText 逐键；
// ② 注入 zh：逐字节比对双端 catalogs lightbox.* zh 值（与
//    apps/web/src/lib/i18n/catalogs/zh-CN/lightbox.ts 同源手工镜像，即被替换的
//    包内中文字面量本体）；
// ③ 部分注入回落 / ④ null 解绑（模块级全局态用后即清）；
// ⑤ DOM：openLightbox 后 6 钮 aria-label 读缝求值（缺省英文 → 注入 zh）。
import { afterEach, describe, expect, it } from 'vitest';
import type { LightboxCtx } from '../src/lightbox';
import {
  collectGallery,
  LIGHTBOX_OVERLAY_ID,
  lightboxUiText,
  openLightbox,
  removeLightboxOverlay,
  setLightboxUiTexts,
  type LightboxUiKey
} from '../src/lightbox';

const noCtx: LightboxCtx = {};

function docOf(html: string): Document {
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = html;
  return doc;
}

function overlayOf(doc: Document): HTMLElement {
  return doc.getElementById(LIGHTBOX_OVERLAY_ID) as HTMLElement;
}

/** zh 值镜像（双端 catalogs lightbox.* 的 zh 值逐字节同源——改目录须同步此处）。 */
const zh: Record<LightboxUiKey, string> = {
  prevAria: '上一张',
  nextAria: '下一张',
  zoomOutAria: '缩小',
  zoomInAria: '放大',
  resetAria: '重置视图',
  closeAria: '关闭'
};

function injectZh(): void {
  setLightboxUiTexts({
    prevAria: () => zh.prevAria,
    nextAria: () => zh.nextAria,
    zoomOutAria: () => zh.zoomOutAria,
    zoomInAria: () => zh.zoomInAria,
    resetAria: () => zh.resetAria,
    closeAria: () => zh.closeAria
  });
}

afterEach(() => {
  setLightboxUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
});

describe('lightboxUiText：缺省英文（包独立消费缺省，非显示面契约）', () => {
  it('静态键逐键英文缺省', () => {
    expect(lightboxUiText('prevAria')).toBe('Previous image');
    expect(lightboxUiText('nextAria')).toBe('Next image');
    expect(lightboxUiText('zoomOutAria')).toBe('Zoom out');
    expect(lightboxUiText('zoomInAria')).toBe('Zoom in');
    expect(lightboxUiText('resetAria')).toBe('Reset view');
    expect(lightboxUiText('closeAria')).toBe('Close');
  });
});

describe('setLightboxUiTexts：注入 zh getter 求值（读取时刻求值纪律）', () => {
  it('注入后逐键 zh 求值（与被替换的包内中文字面量逐字节等价）', () => {
    injectZh();
    expect(lightboxUiText('prevAria')).toBe('上一张');
    expect(lightboxUiText('nextAria')).toBe('下一张');
    expect(lightboxUiText('zoomOutAria')).toBe('缩小');
    expect(lightboxUiText('zoomInAria')).toBe('放大');
    expect(lightboxUiText('resetAria')).toBe('重置视图');
    expect(lightboxUiText('closeAria')).toBe('关闭');
  });

  it('部分注入只覆盖所列键，未列键回落缺省英文', () => {
    setLightboxUiTexts({ closeAria: () => zh.closeAria });
    expect(lightboxUiText('closeAria')).toBe('关闭');
    expect(lightboxUiText('prevAria')).toBe('Previous image');
  });

  it('null 解绑恢复缺省英文', () => {
    injectZh();
    expect(lightboxUiText('closeAria')).toBe('关闭');
    setLightboxUiTexts(null);
    expect(lightboxUiText('closeAria')).toBe('Close');
  });
});

describe('DOM：控制钮 aria-label 读缝求值', () => {
  it('缺省英文：6 钮 aria-label 为英文', () => {
    const doc = docOf('<img src="a.png" alt="A"><img src="b.png" alt="B">');
    openLightbox(doc.querySelector('img')!, noCtx, collectGallery(doc.body));
    const overlay = overlayOf(doc);
    expect(overlay.querySelector('.md-lightbox-btn-prev')!.getAttribute('aria-label')).toBe('Previous image');
    expect(overlay.querySelector('.md-lightbox-btn-next')!.getAttribute('aria-label')).toBe('Next image');
    expect(overlay.querySelector('.md-lightbox-btn-zoom-out')!.getAttribute('aria-label')).toBe('Zoom out');
    expect(overlay.querySelector('.md-lightbox-btn-zoom-in')!.getAttribute('aria-label')).toBe('Zoom in');
    expect(overlay.querySelector('.md-lightbox-btn-reset')!.getAttribute('aria-label')).toBe('Reset view');
    expect(overlay.querySelector('.md-lightbox-btn-close')!.getAttribute('aria-label')).toBe('Close');
    removeLightboxOverlay(doc);
  });

  it('注入 zh 后新建 overlay 的 aria-label 为 zh（装配恒注入 → zh 输出与原中文逐字节等价）', () => {
    injectZh();
    const doc = docOf('<img src="a.png" alt="A"><img src="b.png" alt="B">');
    openLightbox(doc.querySelector('img')!, noCtx, collectGallery(doc.body));
    const overlay = overlayOf(doc);
    expect(overlay.querySelector('.md-lightbox-btn-prev')!.getAttribute('aria-label')).toBe('上一张');
    expect(overlay.querySelector('.md-lightbox-btn-next')!.getAttribute('aria-label')).toBe('下一张');
    expect(overlay.querySelector('.md-lightbox-btn-zoom-out')!.getAttribute('aria-label')).toBe('缩小');
    expect(overlay.querySelector('.md-lightbox-btn-zoom-in')!.getAttribute('aria-label')).toBe('放大');
    expect(overlay.querySelector('.md-lightbox-btn-reset')!.getAttribute('aria-label')).toBe('重置视图');
    expect(overlay.querySelector('.md-lightbox-btn-close')!.getAttribute('aria-label')).toBe('关闭');
    removeLightboxOverlay(doc);
  });
});
