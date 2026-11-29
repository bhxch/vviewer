// lightboxUiTexts.test.ts — L1 族③（closure Task 11）：灯箱控制钮 aria-label
// setter 缝单测。
//
// 缝形态（与 hexUiTexts.test.ts / closure Task 9、doc uiTexts.test.ts / Task 10
// 同构）：`setLightboxUiTexts(partial getter 对象 | null)` 单缝——6 键聚一份
// LightboxUiTexts 记录，包内英文缺省，双端装配注入目录 getter（catalogs
// `lightbox.*` 键域，双端对称）。getter 为读取时刻求值纪律——注入函数体内现取
// 当下 locale 译文。
//
// 断言面（候选3/C3 裁决：zh 值断言迁 app 侧 packageUiTexts.test.ts 直读 catalog，
// 包内不留同源 zh 值表——包测试不得 import apps，值表漂移风险的机制化正解）：
// ① 缺省英文：lightboxUiText 逐键；
// ② getter 机制：部分注入回落 / null 解绑（sentinel 值注入，非目录值）；
// ③ DOM：openLightbox 后 6 钮 aria-label 读缝求值（缺省英文 + sentinel 注入；
//    zh 值面归 app 侧）。
import { afterEach, describe, expect, it } from 'vitest';
import type { LightboxCtx } from '../src/lightbox';
import {
  collectGallery,
  LIGHTBOX_OVERLAY_ID,
  lightboxUiText,
  openLightbox,
  removeLightboxOverlay,
  setLightboxUiTexts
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

describe('setLightboxUiTexts：注入 getter 机制（sentinel 值；zh 值面归 app 侧锚）', () => {
  it('部分注入只覆盖所列键，未列键回落缺省英文', () => {
    setLightboxUiTexts({ closeAria: () => 'SENTINEL-close-aria' });
    expect(lightboxUiText('closeAria')).toBe('SENTINEL-close-aria');
    expect(lightboxUiText('prevAria')).toBe('Previous image');
  });

  it('null 解绑恢复缺省英文（注 sentinel → 解绑 → 回缺省）', () => {
    setLightboxUiTexts({ closeAria: () => 'SENTINEL-close-aria' });
    expect(lightboxUiText('closeAria')).toBe('SENTINEL-close-aria');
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

  it('注入非缺省值后新建 overlay 渲染注入值（DOM 接线读缝求值；zh 值面归 app 侧锚）', () => {
    setLightboxUiTexts({
      prevAria: () => 'SENTINEL-prev-aria',
      nextAria: () => 'SENTINEL-next-aria',
      zoomOutAria: () => 'SENTINEL-zoom-out-aria',
      zoomInAria: () => 'SENTINEL-zoom-in-aria',
      resetAria: () => 'SENTINEL-reset-aria',
      closeAria: () => 'SENTINEL-close-aria'
    });
    const doc = docOf('<img src="a.png" alt="A"><img src="b.png" alt="B">');
    openLightbox(doc.querySelector('img')!, noCtx, collectGallery(doc.body));
    const overlay = overlayOf(doc);
    expect(overlay.querySelector('.md-lightbox-btn-prev')!.getAttribute('aria-label')).toBe('SENTINEL-prev-aria');
    expect(overlay.querySelector('.md-lightbox-btn-next')!.getAttribute('aria-label')).toBe('SENTINEL-next-aria');
    expect(overlay.querySelector('.md-lightbox-btn-zoom-out')!.getAttribute('aria-label')).toBe('SENTINEL-zoom-out-aria');
    expect(overlay.querySelector('.md-lightbox-btn-zoom-in')!.getAttribute('aria-label')).toBe('SENTINEL-zoom-in-aria');
    expect(overlay.querySelector('.md-lightbox-btn-reset')!.getAttribute('aria-label')).toBe('SENTINEL-reset-aria');
    expect(overlay.querySelector('.md-lightbox-btn-close')!.getAttribute('aria-label')).toBe('SENTINEL-close-aria');
    removeLightboxOverlay(doc);
  });
});
