// pptx.ts — PowerPoint 渲染器（M4 Task 5，降级路径：文本提纲）。
// 选库实测结论（详见任务报告）：pptx-preview@1.0.7 license 为 ISC（超出计划书
// pptx 库 MIT/Apache 门槛）、npm 无仓库主页且单一维护者（来源不可考）、强依赖
// echarts（仅为图表页服务，+1MB 级产物）；pptxjs 无维护。按 SDD 裁决降级：
// jszip 读 ppt/slides/slideN.xml 提取 <a:t> 文本，每页一张提纲卡片（不还原版式）。
// 页序以 slideN 文件名数字序近似（真实页序在 presentation.xml 的 rels 链中，
// 常见生成器按此命名，偏差已在任务报告记录）。
// .pptx 的内置默认是 file-viewer 桥接的演示文稿渲染器（foreign-presentation，逐页
// 还原幻灯片）；本提纲渲染器以 altExtensions 作为候选，可经「打开方式」改用。
import type { Detection, FileSource, RenderedInstance, Renderer } from '@bhxch/vviewer-core';
import { docError } from './errors';
import { sniffOoxml } from './ooxml';
import { extractSlideLines } from './pptxText';
import { makeUiTexts, type UiTextGetter } from './uiTexts';

type ZipModule = typeof import('jszip');

const SLIDE_RE = /^ppt\/slides\/slide(\d+)\.xml$/;

// ---------- pptx 面板 UI 文案注入缝（L1 族③，closure Task 10：包内保持零 i18n 依赖） ----------
//
// 形态照 render-binary hex.ts 先例（hexUiTexts 记录单缝）：包内**英文缺省** +
// `setPptxUiTexts(partial getter 对象 | null)` 单缝 + 稳定访问函数 pptxUiText；
// apps/web 与 apps/vscode 两端各注入各自目录值（catalogs `doc.*` 键域，双端对称）。
// getter 为读取时刻求值纪律（hexUiTexts 同款）；zh 目录值与被替换的中文字面量
// **逐字节等价**（「第 {page} 页」空格保真）→ zh locale 渲染输出零变化。

/** pptx 面板 UI 文案键（3 键：提纲 notice 1 + 卡片 2）。 */
export type PptxUiKey = 'notice' | 'pageHeading' | 'emptyPage';

/** 缺省英文文案表（包独立消费缺省；`{占位符}` 骨架经 pptxUiText 内 interpolate 求值）。 */
const PPTX_UI_TEXTS_DEFAULT: Record<PptxUiKey, UiTextGetter> = {
  notice: () => 'Text outline view: slide text only, original layout not reproduced',
  pageHeading: () => 'Page {page}',
  emptyPage: () => '(no text on this page)'
};

const pptxUi = makeUiTexts<PptxUiKey>(PPTX_UI_TEXTS_DEFAULT);

/** 注入 pptx 面板 UI 文案 getter 表（宿主装配时调用；传 null 解绑回缺省英文）。 */
export const setPptxUiTexts = pptxUi.set;

/** 当前生效文案（缺省表与注入表按键取用后统一过 interpolate）。供包内赋值点与单测直读。 */
export const pptxUiText = pptxUi.text;

export const pptxRenderer: Renderer = {
  id: 'pptx',
  // label 包内中文缺省（L1 族①登记）：app 侧经 rendererLabels.ts 目录键化派生显示
  // （zh 值逐字节等价，viewer.renderer.pptx），包独立消费保留本缺省；L2 门禁行级豁免
  // Task 15 落。
  // eslint-disable-next-line no-restricted-syntax -- L2 门禁豁免（族① label 缺省，登记见上）
  label: 'PowerPoint（文本提纲）',
  extensions: [],
  altExtensions: ['pptx'],
  sniff: sniffOoxml,
  async render(buffer: Uint8Array, target: HTMLElement, _source: FileSource, _det: Detection) {
    const mod = await import('jszip');
    const JSZip = ((mod as { default?: ZipModule }).default ?? mod) as ZipModule;
    const zip = await JSZip.loadAsync(buffer);
    const slides = Object.keys(zip.files)
      .map((path) => ({ path, m: SLIDE_RE.exec(path) }))
      .filter((e): e is { path: string; m: RegExpExecArray } => e.m !== null)
      .sort((a, b) => Number(a.m[1]) - Number(b.m[1]));
    if (slides.length === 0) {
      // L6 Task 5 码化：render throw → dispatcher 错误卡（errorMessageOf 有码求值），
      // zh 译文 = catalogs errors.doc.pptx-invalid（原中文串逐字节等价）
      throw docError('doc.pptx-invalid');
    }

    const root = document.createElement('div');
    root.className = 'vv-pptx';
    const notice = document.createElement('div');
    notice.className = 'vv-pptx-notice';
    notice.textContent = pptxUiText('notice');
    const list = document.createElement('div');
    list.className = 'vv-pptx-slides';
    root.append(notice, list);

    for (const [idx, slide] of slides.entries()) {
      const card = document.createElement('section');
      card.className = 'vv-pptx-slide';
      const head = document.createElement('span');
      head.className = 'vv-pptx-slide-no';
      head.textContent = pptxUiText('pageHeading', { page: idx + 1 });
      card.append(head);
      const file = zip.file(slide.path);
      if (!file) continue;
      const xml = await file.async('string');
      const lines = extractSlideLines(xml).filter((line) => line !== '');
      if (lines.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'vv-pptx-empty';
        empty.textContent = pptxUiText('emptyPage');
        card.append(empty);
      } else {
        for (const line of lines) {
          const p = document.createElement('p');
          p.textContent = line; // textContent：无注入面
          card.append(p);
        }
      }
      list.append(card);
    }

    target.replaceChildren(root);
    const instance: RenderedInstance = {
      destroy() {
        root.remove();
      }
    };
    return instance;
  }
};
