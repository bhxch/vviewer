// offlineEngines.test.ts — 离线 CDN 引擎本地来源接缝在 markdown 管线的透传（Task 13 fix）。
//
// 断言：offlineEngines 配置随 DiagramRenderOptions 透传至 renderDiagramEngine；
// bytefield 等无本地映射引擎在有码错误 + allowRemote=false 下直接落源码块（零 kroki 外联）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPipeline } from '../src/pipeline';

vi.mock('@bhxch/vviewer-render-diagram', async (importOriginal) => {
  const real = await importOriginal<typeof import('@bhxch/vviewer-render-diagram')>();
  return { ...real, renderDiagramEngine: vi.fn() };
});

import { renderDiagramEngine } from '@bhxch/vviewer-render-diagram';

function docWithFence(lang: string, body: string): Document {
  const doc = document.implementation.createHTMLDocument('');
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.className = `language-${lang}`;
  code.textContent = body;
  pre.appendChild(code);
  doc.body.appendChild(pre);
  return doc;
}

const KROKI_HOST = 'https://kroki.invalid';
const OFFLINE_MAP = {
  excalidraw: 'https://webview/assets/engines/excalidraw.mjs',
  bpmn: 'https://webview/assets/engines/bpmn.mjs',
  vega: 'https://webview/assets/engines/vega.mjs',
  hpcc: 'https://webview/assets/engines/hpcc.mjs',
  wavedrom: 'https://webview/assets/engines/wavedrom.mjs',
  dbml: 'https://webview/assets/engines/dbml.mjs',
  d2: 'https://webview/assets/engines/d2.mjs'
} as const;

afterEach(() => {
  vi.mocked(renderDiagramEngine).mockReset();
});

describe('markdown 管线 · offlineEngines 接缝', () => {
  it('offlineEngines 透传到 renderDiagramEngine opts；本地成功出图且零 kroki 外联', async () => {
    vi.mocked(renderDiagramEngine).mockResolvedValue('<svg id="offline-diagram"/>');
    const doc = docWithFence('excalidraw', '{"elements":[]}');
    await runPipeline(doc, {
      highlightFence: async () => null,
      diagram: {
        krokiHost: KROKI_HOST,
        mermaidTheme: 'default',
        modeOf: () => 'local',
        allowRemote: false,
        offlineEngines: OFFLINE_MAP
      }
    });
    expect(renderDiagramEngine).toHaveBeenCalledWith(
      'excalidraw',
      '{"elements":[]}',
      expect.objectContaining({ offlineEngines: OFFLINE_MAP })
    );
    expect(doc.querySelector('.md-diagram-view svg#offline-diagram')).not.toBeNull();
    expect(doc.body.innerHTML).not.toContain(KROKI_HOST);
  });

  it('无本地映射（bytefield）引擎 reject + allowRemote=false：落源码块、零 kroki 外联', async () => {
    vi.mocked(renderDiagramEngine).mockRejectedValue(
      Object.assign(new Error('diagram.offline-engine-unavailable'), {
        code: 'diagram.offline-engine-unavailable',
        params: { engine: 'bytefield' }
      })
    );
    const doc = docWithFence('bytefield', '(draw-box "A")');
    await runPipeline(doc, {
      highlightFence: async () => null,
      diagram: {
        krokiHost: KROKI_HOST,
        mermaidTheme: 'default',
        modeOf: () => 'local',
        allowRemote: false,
        offlineEngines: OFFLINE_MAP
      }
    });
    expect(renderDiagramEngine).toHaveBeenCalledWith(
      'bytefield',
      '(draw-box "A")',
      expect.objectContaining({ offlineEngines: OFFLINE_MAP })
    );
    expect(doc.querySelector('.md-diagram-view img')).toBeNull();
    expect(doc.querySelector('.md-diagram-view')!.hasAttribute('hidden')).toBe(true);
    expect(doc.querySelector('.md-diagram-source')!.hasAttribute('hidden')).toBe(false);
    expect(doc.body.innerHTML).not.toContain(KROKI_HOST);
  });
});
