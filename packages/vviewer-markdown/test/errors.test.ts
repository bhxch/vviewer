// errors.test.ts — L6 收官批 Task 6（design 2026-11-28 §5.1/M21，plan Task 6）：
// vviewer-markdown 9 码锚（pipeline.ts 6 处降级链 throw 码化 + krokiErrorText/
// officialErrorText 错误卡缺省文案函数码化）。zh 用户文案 = 双端 catalogs
// `errors.md.*` 键值（zh 与被替换中文串逐字节等价），包内保持零 i18n 依赖；
// kroki/official 三码经 markdownDiagramErrorText 缝求值（本文件注入桩模拟宿主
// 装配的 errorMessageOf 形态，null 复位）。
import { afterEach, describe, expect, it } from 'vitest';
import { runPipeline, setMarkdownDiagramErrorText, type PipelineCtx } from '../src/pipeline';
import { MD_ERROR_CODES, isMdError, mdError, type MdErrorCode } from '../src/errors';

// ---------- 断言装置 ----------

/** 同步捕获（throw 身份断言用） */
function captureSync(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('预期同步 throw，未抛');
}

/** 码身份断言：isMdError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: MdErrorCode, params?: Record<string, string | number>): void {
  expect(isMdError(err), `应判为 md 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

/** kroki/official 错误卡码 → zh 译文桩（模拟宿主注入的 errorMessageOf 求值形态；
 *  zh 值与 catalogs errors.md.* 逐字节一致，由目录聚合机检 + 双端比对纪律承接）。 */
const MD_ERROR_TEXT_ZH: Record<MdErrorCode, string> = {
  'md.kroki-failed': 'kroki 渲染失败（{lang}）',
  'md.kroki-official-failed': 'kroki 与官方服务器渲染失败（{lang}）',
  'md.official-failed': '官方服务器渲染失败（{lang}）',
  'md.server-not-connected': '未连接服务器，无法服务端渲染图表',
  'md.server-http-failed': '服务端图表渲染失败: HTTP {status}',
  'md.server-no-svg': '服务端图表渲染失败：响应缺 svg',
  'md.kroki-server-not-connected': '未连接服务器，无法代发 kroki 渲染',
  'md.kroki-server-http-failed': 'kroki 服务端代发失败: HTTP {status}',
  'md.kroki-server-no-svg': 'kroki 服务端代发失败：响应缺 svg'
};

const stubSeam = (e: unknown): string => {
  const code = (e as { code?: unknown }).code;
  const tpl = typeof code === 'string' ? MD_ERROR_TEXT_ZH[code as MdErrorCode] : undefined;
  if (tpl === undefined) return e instanceof Error ? e.message : String(e);
  return tpl.replace(/\{(\w+)\}/g, (_, key: string) =>
    String((e as { params?: Record<string, string> }).params?.[key] ?? '')
  );
};

// ---------- 码单源身份 ----------

describe('md 码单源（src/errors.ts）', () => {
  it('码清单 9 成员（6 降级链 throw + 3 错误卡文案码）', () => {
    expect(MD_ERROR_CODES).toEqual([
      'md.server-not-connected',
      'md.server-http-failed',
      'md.server-no-svg',
      'md.kroki-server-not-connected',
      'md.kroki-server-http-failed',
      'md.kroki-server-no-svg',
      'md.kroki-failed',
      'md.kroki-official-failed',
      'md.official-failed'
    ]);
  });

  it('mdError 构造器：message 兜底 = code；params 形态 string/number only', () => {
    const e = mdError('md.server-http-failed', { status: 502 });
    expect(e.message).toBe('md.server-http-failed');
    expectCoded(e, 'md.server-http-failed', { status: 502 });
    expectCoded(mdError('md.server-no-svg'), 'md.server-no-svg');
  });
});

// ---------- kroki / official 错误卡缺省文案码化（错误卡 face 直达）----------

describe('kroki/official 错误卡缺省文案码化（经 markdownDiagramErrorText 缝求值）', () => {
  /** 围栏文档 + kroki 模式装置（pipeline.diagrams.test.ts 同款最小形态） */
  function docWithFence(lang: string, code: string): Document {
    return new DOMParser().parseFromString(
      `<!doctype html><body><pre><code class="language-${lang}">${code}</code></pre></body>`,
      'text/html'
    );
  }

  const baseCtx: PipelineCtx = {
    highlightFence: async () => null
  };

  afterEach(() => {
    setMarkdownDiagramErrorText(null); // 复位：包内缺省 raw message
  });

  it('未注入缝（独立消费）：kroki 失败卡回落 raw message = code（不静默）', async () => {
    const doc = docWithFence('graphviz', 'digraph { a -> }');
    await runPipeline(doc, {
      ...baseCtx,
      diagram: { krokiHost: 'https://k.example.com', mermaidTheme: 'default', modeOf: () => 'kroki' }
    });
    const img = doc.querySelector('.md-diagram-view img') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelector('.md-diagram-error')!.textContent).toBe('md.kroki-failed');
  });

  it('注入缝后 kroki 失败卡按 `errors.md.kroki-failed` 译文上屏（params {lang}）', async () => {
    setMarkdownDiagramErrorText(stubSeam);
    const doc = docWithFence('graphviz', 'digraph { a -> }');
    await runPipeline(doc, {
      ...baseCtx,
      diagram: { krokiHost: 'https://k.example.com', mermaidTheme: 'default', modeOf: () => 'kroki' }
    });
    const img = doc.querySelector('.md-diagram-view img') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.querySelector('.md-diagram-error')!.textContent).toBe('kroki 渲染失败（graphviz）');
  });
});

// ---------- 构造器公共面直驱（降级链内部控制流码的公共面锚）----------

describe('mdError 公共面（降级链内部控制流码，Task 5 diagram-server-no-svg 先例）', () => {
  it('六枚降级链码可构造且身份可判（消息被 catch 吞为降级控制流，公共面不可观测）', () => {
    for (const code of [
      'md.server-not-connected',
      'md.server-http-failed',
      'md.server-no-svg',
      'md.kroki-server-not-connected',
      'md.kroki-server-http-failed',
      'md.kroki-server-no-svg'
    ] as const) {
      expectCoded(captureSync(() => {
        throw mdError(code, code === 'md.server-http-failed' || code === 'md.kroki-server-http-failed' ? { status: 500 } : undefined);
      }), code, code === 'md.server-http-failed' || code === 'md.kroki-server-http-failed' ? { status: 500 } : undefined);
    }
  });
});
