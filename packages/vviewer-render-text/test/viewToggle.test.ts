// viewToggle.test.ts — L1 族③（closure Task 11）：html / diagramFile「渲染/源码」
// 切换钮 + html iframe title 的**稳定标识范式**缝单测。
//
// 缝形态（`setDegradedCardDetailText` mode 稳定标识先例，code/index.ts）：缝产出
// `'render' | 'source'` 稳定标识、显示词 app 侧派生——包内零 i18n 依赖，显示串不进
// 包内 API（标识符稳定、显示串本地化）。包内英文缺省映射表供独立消费方回落。
// getter 读取时刻求值纪律（T9/T10 同款）。
//
// 断言面（候选3/C3 裁决：zh 值断言迁 app 侧 packageUiTexts.test.ts 直读 catalog，
// 包内不留同源 zh 值——包测试不得 import apps，值表漂移风险的机制化正解）：
// ① 缺省英文：htmlViewToggleLabel/diagramViewToggleLabel 逐标识 + htmlFrameTitle；
// ② getter 机制：注入求值 / 稳定标识面（getter 收到 'render' / 'source'，非显示串）/
//    读取时刻求值 / null 解绑（sentinel 值注入，非目录值）；
// ③ DOM：htmlRenderer 渲染 toolbar 两钮 + iframe title；diagramFile 渲染 toolbar
//    两钮（引擎层包边界桩，diagramFile.test.ts 同法）——缺省英文 + sentinel 注入。
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import type { Detection, FileSource, RenderedInstance } from '@bhxch/vviewer-core';
import { renderDiagramEngine, type DiagramMode } from '@bhxch/vviewer-render-diagram';
import { setDiagramOptions } from '@bhxch/vviewer-markdown';
import { htmlRenderer, htmlFrameTitle, htmlViewToggleLabel, setHtmlFrameTitle, setHtmlViewToggleLabel, type HtmlViewId } from '../src/html';
import {
  createDiagramFileRenderers,
  diagramViewToggleLabel,
  setDiagramViewToggleLabel,
  type DiagramFileRenderOpts
} from '../src/diagramFile';

// 引擎层包边界桩（diagramFile.test.ts 同法；本文件只走 local 成功路径到 toolbar）
vi.mock('@bhxch/vviewer-render-diagram', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, renderDiagramEngine: vi.fn() };
});

const SOURCE: FileSource = {
  storeId: 's',
  storeLabel: '样本',
  path: 'page.html',
  name: 'page.html',
  store: {
    id: 's',
    displayName: () => '样本',
    listChildren: async () => [],
    read: async () => new Uint8Array()
  }
};
const DET: Detection = { ext: 'html', encoding: 'utf-8' };

function stubResizeObserver(): void {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  );
}

async function renderHtml(): Promise<{ target: HTMLElement; instance: RenderedInstance }> {
  stubResizeObserver();
  const target = document.createElement('div');
  document.body.append(target);
  const instance = await htmlRenderer.render(new TextEncoder().encode('<p>hi</p>'), target, SOURCE, DET);
  return { target, instance };
}

function diagramSourceOf(name: string): FileSource {
  return {
    storeId: 's',
    storeLabel: '样本',
    path: name,
    name,
    store: {
      id: 's',
      displayName: () => '样本',
      listChildren: async () => [],
      read: async () => new Uint8Array()
    }
  };
}

async function renderDiagramDot(opts: DiagramFileRenderOpts = {}, modeOf?: (lang: string) => DiagramMode): Promise<HTMLElement> {
  stubResizeObserver();
  const target = document.createElement('div');
  document.body.append(target);
  const renderer = createDiagramFileRenderers(opts).find((r) => r.id === 'diagram-graphviz');
  expect(renderer, 'diagram-graphviz 渲染器存在').toBeTruthy();
  await renderer!.render(
    new TextEncoder().encode('digraph{a->b}'),
    target,
    diagramSourceOf('f.dot'),
    { ext: 'dot', encoding: 'utf-8' } satisfies Detection
  );
  void modeOf;
  return target;
}

beforeEach(() => {
  vi.mocked(renderDiagramEngine).mockResolvedValue('<svg id="t"/>');
});

afterEach(() => {
  setHtmlViewToggleLabel(null);
  setHtmlFrameTitle(null);
  setDiagramViewToggleLabel(null);
  setDiagramOptions(null);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

describe('切钮稳定标识缝：缺省英文（包独立消费缺省，非显示面契约）', () => {
  it('htmlViewToggleLabel / diagramViewToggleLabel 逐标识英文缺省', () => {
    expect(htmlViewToggleLabel('render')).toBe('Render');
    expect(htmlViewToggleLabel('source')).toBe('Source');
    expect(diagramViewToggleLabel('render')).toBe('Render');
    expect(diagramViewToggleLabel('source')).toBe('Source');
  });

  it('htmlFrameTitle 英文缺省', () => {
    expect(htmlFrameTitle('page.html')).toBe('page.html render preview');
  });
});

describe('切钮稳定标识缝：注入 getter 机制（sentinel 值；zh 值面归 app 侧锚）', () => {
  it('注入后逐标识取注入值；getter 收到稳定标识（非显示串）', () => {
    const htmlSeen: HtmlViewId[] = [];
    const diagramSeen: HtmlViewId[] = [];
    setHtmlViewToggleLabel((id) => {
      htmlSeen.push(id);
      return id === 'render' ? 'SENTINEL-html-render' : 'SENTINEL-html-source';
    });
    setDiagramViewToggleLabel((id) => {
      diagramSeen.push(id);
      return id === 'render' ? 'SENTINEL-diagram-render' : 'SENTINEL-diagram-source';
    });
    expect(htmlViewToggleLabel('render')).toBe('SENTINEL-html-render');
    expect(htmlViewToggleLabel('source')).toBe('SENTINEL-html-source');
    expect(diagramViewToggleLabel('render')).toBe('SENTINEL-diagram-render');
    expect(diagramViewToggleLabel('source')).toBe('SENTINEL-diagram-source');
    expect(htmlSeen).toEqual(['render', 'source']);
    expect(diagramSeen).toEqual(['render', 'source']);
  });

  it('htmlFrameTitle 注入取注入值（{name} 骨架插值由包内完成）', () => {
    setHtmlFrameTitle((name) => `SENTINEL-frame: ${name}`);
    expect(htmlFrameTitle('page.html')).toBe('SENTINEL-frame: page.html');
  });

  it('getter 读取时刻求值：注入后改闭包变量再求值取新值（locale 切换生效语义）', () => {
    let render = 'Render';
    setHtmlViewToggleLabel((id) => (id === 'render' ? render : 'Source'));
    expect(htmlViewToggleLabel('render')).toBe('Render');
    render = 'SENTINEL-render-locale-b';
    expect(htmlViewToggleLabel('render')).toBe('SENTINEL-render-locale-b');
  });

  it('null 解绑恢复缺省英文（注 sentinel → 解绑 → 回缺省）', () => {
    setHtmlViewToggleLabel((id) => (id === 'render' ? 'SENTINEL-html-render' : 'SENTINEL-html-source'));
    setDiagramViewToggleLabel((id) => (id === 'render' ? 'SENTINEL-diagram-render' : 'SENTINEL-diagram-source'));
    setHtmlFrameTitle((name) => `SENTINEL-frame: ${name}`);
    expect(htmlViewToggleLabel('source')).toBe('SENTINEL-html-source');
    setHtmlViewToggleLabel(null);
    setDiagramViewToggleLabel(null);
    setHtmlFrameTitle(null);
    expect(htmlViewToggleLabel('source')).toBe('Source');
    expect(diagramViewToggleLabel('source')).toBe('Source');
    expect(htmlFrameTitle('page.html')).toBe('page.html render preview');
  });
});

describe('DOM：toolbar 两钮与 iframe title 读缝求值', () => {
  it('html：缺省英文两钮 + iframe title', async () => {
    const { target, instance } = await renderHtml();
    expect(target.querySelector<HTMLButtonElement>('.vv-html-btn-rendered')!.textContent).toBe('Render');
    expect(target.querySelector<HTMLButtonElement>('.vv-html-btn-source')!.textContent).toBe('Source');
    expect(target.querySelector('iframe')!.getAttribute('title')).toBe('page.html render preview');
    instance.destroy();
  });

  it('html：注入非缺省值后新建实例渲染注入值（DOM 接线读缝求值；zh 值面归 app 侧锚）', async () => {
    setHtmlViewToggleLabel((id) => (id === 'render' ? 'SENTINEL-html-render' : 'SENTINEL-html-source'));
    setHtmlFrameTitle((name) => `SENTINEL-frame: ${name}`);
    const { target, instance } = await renderHtml();
    expect(target.querySelector<HTMLButtonElement>('.vv-html-btn-rendered')!.textContent).toBe('SENTINEL-html-render');
    expect(target.querySelector<HTMLButtonElement>('.vv-html-btn-source')!.textContent).toBe('SENTINEL-html-source');
    expect(target.querySelector('iframe')!.getAttribute('title')).toBe('SENTINEL-frame: page.html');
    instance.destroy();
  });

  it('diagramFile：缺省英文两钮；注入 sentinel 后渲染注入值', async () => {
    const targetEn = await renderDiagramDot();
    expect(targetEn.querySelector<HTMLButtonElement>('.vv-html-btn-rendered')!.textContent).toBe('Render');
    expect(targetEn.querySelector<HTMLButtonElement>('.vv-html-btn-source')!.textContent).toBe('Source');
    document.body.innerHTML = '';
    setDiagramViewToggleLabel((id) => (id === 'render' ? 'SENTINEL-diagram-render' : 'SENTINEL-diagram-source'));
    const targetSentinel = await renderDiagramDot();
    expect(targetSentinel.querySelector<HTMLButtonElement>('.vv-html-btn-rendered')!.textContent).toBe('SENTINEL-diagram-render');
    expect(targetSentinel.querySelector<HTMLButtonElement>('.vv-html-btn-source')!.textContent).toBe('SENTINEL-diagram-source');
  });
});
