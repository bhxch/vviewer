// errors.test.ts — L6 收官批 Task 5（design 2026-11-28 §5.1/M21，plan Task 5）：
// render-diagram 4 处中文 throw 码化锚。zh 用户文案 = 双端 catalogs
// `errors.diagram.*` 键值（zh 与被替换中文串逐字节等价），包内保持零 i18n 依赖。
//
// 消费面备注（M21 勘察）：mermaid/vega/wavedrom 三码在 md 围栏域被 kroki 回退链吸收
// （registry krokiType 在场 → appendKrokiImg 固定文案卡）——内部控制流码，键化照
// Task 4 diagram-server-no-svg 先例；math 无 krokiType，katex 加载失败直上图内失败卡
// （vviewer-markdown pipeline markdownDiagramErrorText 缝求值——单测面以 isDiagramError
// 收窄 + code 锚定，缝求值在 apps/vscode 装配面）。
import { describe, expect, it, vi } from 'vitest';
import { renderDiagramEngine } from '../src/markdown/diagramEngines';
import { DIAGRAM_ERROR_CODES, isDiagramError, diagramError, type DiagramErrorCode } from '../src/errors';

// ---------- 断言装置 ----------

/** 异步捕获（reject 身份断言用） */
async function captureAsync(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('预期 reject，未抛');
}

/** 码身份断言：isDiagramError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: DiagramErrorCode, params?: Record<string, string | number>): void {
  expect(isDiagramError(err), `应判为 diagram 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

// ---------- 码单源身份 ----------

describe('diagram 码单源（src/errors.ts）', () => {
  it('码清单 5 成员', () => {
    expect(DIAGRAM_ERROR_CODES).toEqual([
      'diagram.mermaid-load-failed',
      'diagram.katex-load-failed',
      'diagram.vega-render-failed',
      'diagram.wavedrom-render-failed',
      'diagram.offline-engine-unavailable'
    ]);
  });

  it('diagramError 构造器：message 兜底 = code', () => {
    const e = diagramError('diagram.mermaid-load-failed');
    expect(e.message).toBe('diagram.mermaid-load-failed');
    expectCoded(e, 'diagram.mermaid-load-failed');
  });
});

// ---------- 本地引擎加载失败（diagramEngines）----------

// 工厂抛错 = 模块初始化失败形态（mermaidFail.test.ts 同款）：错误沿动态 import 传播
vi.mock('mermaid', () => {
  throw new Error('mermaid 模块加载失败');
});
vi.mock('katex', () => {
  throw new Error('katex 模块加载失败');
});

describe('本地引擎加载失败码化', () => {
  it('mermaid 动态 import 失败：diagram.mermaid-load-failed', async () => {
    const err = await captureAsync(renderDiagramEngine('mermaid', 'graph TD; a-->b'));
    expectCoded(err, 'diagram.mermaid-load-failed');
  });

  it('katex 动态 import 失败（math 无 krokiType，图内失败卡消费面）：diagram.katex-load-failed', async () => {
    const err = await captureAsync(renderDiagramEngine('math', 'E=mc^2'));
    expectCoded(err, 'diagram.katex-load-failed');
  });
});
