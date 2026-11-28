// errors.test.ts — L6 收官批 Task 4（design 2026-11-28 §5.1/M23，plan Task 4）：
// render-text 22 处中文 throw 码化锚——每处 throw 断言码身份（isTextError 收窄 +
// code 精确匹配 + params 形态）。zh 用户文案 = 双端 catalogs `errors.text.*` 键值
// （zh 与被替换中文串逐字节等价，聚合机检 + e2e 中文锚承接），包内保持零 i18n 依赖
// （码单源只产码与码身份，不持显示文案）。
//
// 可观测性分族（任务报告备案）：
// - 纯逻辑面 18 处（blockStream 10 + textWindow 2 + codeIndexStream 3 + jsonl 3）：
//   公共 API 直驱，逐处断言 code/params；
// - diagramFile :413（math 档 = tikz，krokiType ''）：引擎空结果经 renderChain :529
//   rethrow → attemptRendered catch → showSourceFallback 上屏（failureCard detail），
//   断言终态文案——测试进程无缝注入，errorMessageOf 对有码错误回落 message = code
//   （生产面由 mountsSync/assemble 注入缝求值，zh 输出 = 目录值逐字节等价）；
// - diagramFile :392/:402：server/kroki 代发失败被降级链吸收（renderChain catch /
//   mountKroki catch），throw 是纯内部控制流、公共面不可观测——锚 TEXT_ERROR_CODES
//   成员身份 + 降级链行为不变（server 失败续走 local/kroki 链）；
// - diagramFile :654：装配期 fail-fast（resolveDiagramType 落空），mock 注册表返回
//   null 直驱 createDiagramFileRenderers 断言 code/params。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Detection, FileSource, StreamCtx } from '@bhxch/vviewer-core';
import {
  resolveDiagramType,
  renderDiagramEngine,
  createKrokiUrl,
  createPlantumlUrl,
  renderMermaidInto,
  type DiagramType,
  type DiagramMode
} from '@bhxch/vviewer-render-diagram';
import { setDiagramOptions, type DiagramRenderOptions } from '@bhxch/vviewer-markdown';
import { createBlockStream } from '../src/blockStream';
import { createTextWindow } from '../src/textWindow';
import { createCodeIndex, advanceCodeIndex, finishCodeIndex } from '../src/codeIndexStream';
import { createJsonlIndex, advanceJsonlIndex, finishJsonlIndex } from '../src/jsonl/indexStream';
import { createDiagramFileRenderers, type DiagramFileRenderOpts } from '../src/diagramFile';
import { TEXT_ERROR_CODES, isTextError, textError, type TextErrorCode } from '../src/errors';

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

/** 异步捕获（ensureBlock/prefetchThrough reject 身份断言用） */
async function captureAsync(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('预期 reject，未抛');
}

/** 码身份断言：isTextError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: TextErrorCode, params?: Record<string, string | number>): void {
  expect(isTextError(err), `应判为 text 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

// ---------- blockStream 码化（10 处）----------

const B = 4;
const ALPHA = Uint8Array.from({ length: 26 }, (_, i) => 0x61 + i);

/** fake ctx：content 为底层全量数据；ignoreRange=true 模拟 Range-less 服务器（200 全量） */
function fakeCtx(opts: {
  size: number | null;
  content: Uint8Array<ArrayBuffer>;
  head?: Uint8Array<ArrayBuffer>;
  ignoreRange?: boolean;
}): StreamCtx {
  return {
    size: opts.size,
    head: opts.head ?? new Uint8Array(0),
    read: async (r) => {
      if (opts.ignoreRange) return opts.content.slice();
      return opts.content.slice(r.start, r.end + 1);
    }
  };
}

describe('blockStream 码化（10 处）', () => {
  it('①② 构造校验：blockSize / maxBlocks 须为正整数（:100/:104）', () => {
    expectCoded(
      captureSync(() => createBlockStream(fakeCtx({ size: null, content: ALPHA }), 0)),
      'text.block-size-invalid',
      { label: 'blockStream', blockSize: 0 }
    );
    expectCoded(
      captureSync(() => createBlockStream(fakeCtx({ size: null, content: ALPHA }), B, { maxBlocks: 0 })),
      'text.max-blocks-invalid',
      { label: 'blockStream', maxBlocks: 0 }
    );
  });

  it('③ 超出全量底座（:156）：200-回退 degraded 后越界同步取块', async () => {
    const bs = createBlockStream(fakeCtx({ size: null, content: ALPHA, ignoreRange: true }), B);
    await bs.ensureBlock(1); // 超长 200 → 全量底座（26B）
    expectCoded(captureSync(() => bs.block(7)), 'text.block-out-of-range', { index: 7, size: 26 });
  });

  it('④ 块未就绪（:161）：块表缺位同步取块', () => {
    const bs = createBlockStream(fakeCtx({ size: null, content: ALPHA, head: ALPHA.slice(0, 4) }), B);
    expectCoded(captureSync(() => bs.block(1)), 'text.block-not-ready', { index: 1 });
  });

  it('⑤ size 已知短读违约（:199）：read 返回短于端点钳制请求', async () => {
    const bs = createBlockStream(fakeCtx({ size: 26, content: ALPHA.slice(0, 6) }), B);
    await bs.ensureBlock(0); // 块 0 恰 4B 满块
    // 块 1 请求 [4,7]（cap 4），content 仅 6B → 2 字节短读
    expectCoded(await captureAsync(bs.ensureBlock(1)), 'text.block-short-read', {
      index: 1,
      got: 2,
      expected: 4
    });
  });

  it('⑥ 块下标非负整数（:241 ensureBlock / :292 prefetchThrough）', async () => {
    const bs = createBlockStream(fakeCtx({ size: null, content: ALPHA }), B);
    expectCoded(await captureAsync(bs.ensureBlock(-1)), 'text.block-index-invalid', { index: -1 });
    expectCoded(await captureAsync(bs.prefetchThrough(1.5)), 'text.block-index-invalid', { index: 1.5 });
  });

  it('⑦ 超出末块（:245）：size 已知越界请求', async () => {
    const bs = createBlockStream(fakeCtx({ size: 26, content: ALPHA }), B); // 26B 共 7 块（0..6）
    expectCoded(await captureAsync(bs.ensureBlock(7)), 'text.block-beyond-end', {
      index: 7,
      size: 26,
      blocks: 7
    });
  });

  it('⑧ 短读确认 EOF（:249）：短读后再取后续块', async () => {
    // content 6B：块 1 请求 [4,7] 返回 2B → 短读确认 EOF（nextBlock=2）
    const bs = createBlockStream(fakeCtx({ size: null, content: ALPHA.slice(0, 6), head: ALPHA.slice(0, 4) }), B);
    await bs.ensureBlock(1);
    expectCoded(await captureAsync(bs.ensureBlock(2)), 'text.block-past-eof', { lastBlock: 1, index: 2 });
  });

  it('⑨ 短读确认 EOF（:262）：推进途中发现短读、后续块不存在', async () => {
    // 直接 ensureBlock(2)：循环 ensureOne(1) 短读（nextBlock=2）后判 nextBlock-1 < 2
    const bs = createBlockStream(fakeCtx({ size: null, content: ALPHA.slice(0, 6), head: ALPHA.slice(0, 4) }), B);
    expectCoded(await captureAsync(bs.ensureBlock(2)), 'text.block-past-eof', { lastBlock: 1, index: 2 });
  });
});

// ---------- textWindow 码化（2 处）----------

describe('textWindow 码化（2 处）', () => {
  const blockAt = (): Uint8Array<ArrayBuffer> => new Uint8Array(B);

  it('⑩⑪ 构造校验：blockSize / maxBlocks 须为正整数（:58/:61）', () => {
    expectCoded(
      captureSync(() => createTextWindow({ blockSize: 0, maxBlocks: 4, blockAt })),
      'text.block-size-invalid',
      { label: 'textWindow', blockSize: 0 }
    );
    expectCoded(
      captureSync(() => createTextWindow({ blockSize: B, maxBlocks: 0, blockAt })),
      'text.max-blocks-invalid',
      { label: 'textWindow', maxBlocks: 0 }
    );
  });
});

// ---------- codeIndexStream 码化（3 处）----------

describe('codeIndexStream 码化（3 处）', () => {
  it('⑫ maxLineBytes 须为正整数或 Infinity（:77）', () => {
    expectCoded(captureSync(() => createCodeIndex(0)), 'text.code-max-line-bytes-invalid', {
      maxLineBytes: 0
    });
  });

  it('⑬⑭ state 非本模块产物（:98 advance / :127 finish）', () => {
    expectCoded(
      captureSync(() => advanceCodeIndex({} as never, new Uint8Array(1))),
      'text.index-state-invalid',
      { label: 'advanceCodeIndex' }
    );
    expectCoded(captureSync(() => finishCodeIndex({} as never)), 'text.index-state-invalid', {
      label: 'finishCodeIndex'
    });
  });
});

// ---------- jsonl/indexStream 码化（3 处）----------

describe('jsonl/indexStream 码化（3 处）', () => {
  it('⑮ maxLineBytes 须为正整数（:75）', () => {
    expectCoded(captureSync(() => createJsonlIndex(0)), 'text.jsonl-max-line-bytes-invalid', {
      maxLineBytes: 0
    });
  });

  it('⑯⑰ state 非本模块产物（:96 advance / :125 finish）', () => {
    expectCoded(
      captureSync(() => advanceJsonlIndex({} as never, new Uint8Array(1))),
      'text.index-state-invalid',
      { label: 'advanceJsonlIndex' }
    );
    expectCoded(captureSync(() => finishJsonlIndex({} as never)), 'text.index-state-invalid', {
      label: 'finishJsonlIndex'
    });
  });
});

// ---------- diagramFile 码化（4 处）----------

// 注册表真身保留（:654 用 vi.mocked 翻 null），引擎层包边界桩（形态照 diagramFile.test.ts）
vi.mock('@bhxch/vviewer-render-diagram', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return {
    ...real,
    resolveDiagramType: vi.fn(real.resolveDiagramType as typeof resolveDiagramType),
    renderDiagramEngine: vi.fn(),
    createKrokiUrl: vi.fn(),
    createPlantumlUrl: vi.fn(),
    renderMermaidInto: vi.fn()
  };
});

// renderCode 透传 spy（源码回退挂载真链可用，形态照 diagramFile.test.ts）
vi.mock('../src/code', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/code')>();
  return { ...real, renderCode: vi.fn(real.renderCode) };
});

/** jsdom 无 ResizeObserver，源码视图的 virtualScroller 需要（照 diagramFile.test.ts） */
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

function sourceOf(name: string): FileSource {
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

async function renderDiagramFile(
  type: string,
  ext: string,
  text: string,
  opts: DiagramFileRenderOpts = {}
): Promise<HTMLElement> {
  stubResizeObserver();
  const target = document.createElement('div');
  document.body.append(target);
  const renderer = createDiagramFileRenderers(opts).find((r) => r.id === `diagram-${type}`);
  expect(renderer, `diagram-${type} 渲染器存在`).toBeTruthy();
  await renderer!.render(
    new TextEncoder().encode(text),
    target,
    sourceOf(`f.${ext}`),
    { ext, encoding: 'utf-8' } satisfies Detection
  );
  return target;
}

/** 注入图表选项（真通道 setDiagramOptions，与 viewer.ts 装配点同一注入面） */
function setOpts(extra: Partial<DiagramRenderOptions> = {}, modeOf?: (lang: string) => DiagramMode): void {
  setDiagramOptions(() => ({
    krokiHost: 'https://kroki.test',
    mermaidTheme: 'default',
    modeOf: modeOf ?? ((lang) => resolveDiagramType(lang)?.defaultMode ?? 'source'),
    ...extra
  }));
}

describe('diagramFile 码化（4 处）', () => {
  beforeEach(() => {
    vi.mocked(renderDiagramEngine).mockReset();
    vi.mocked(createKrokiUrl).mockReset();
    vi.mocked(createPlantumlUrl).mockReset();
    vi.mocked(renderMermaidInto).mockResolvedValue(true);
    vi.mocked(resolveDiagramType).mockReset(); // ⑱ 的合成实现不外泄（构造时挂真身实现）
  });

  afterEach(() => {
    setDiagramOptions(null);
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  it('⑱ math 档形态（krokiType 空档）引擎空结果 → :413 码化错误经 :529 rethrow → showSourceFallback 上屏（reasonText 缝求值）', async () => {
    // DIAGRAM_FILE_EXTS 29 型全有 krokiType（math 档不在文件映射表内），:529 的
    // 「无 krokiType 终态回退」为防御形态——经 mock 注册表合成 math 形态条目直驱
    // 该档。测试进程无缝注入：errorMessageOf 对有码错误回落 message = code（生产面
    // 经 mountsSync/assemble 注入缝求值，zh 输出 = 目录值「图表引擎返回空结果」逐字节等价）
    const mathShape: DiagramType = {
      id: 'math',
      aliases: [],
      local: true,
      defaultMode: 'local',
      krokiType: '',
      highlightLang: 'latex',
      engine: 'math'
    };
    vi.mocked(resolveDiagramType).mockImplementation(() => mathShape);
    vi.mocked(renderDiagramEngine).mockResolvedValue(''); // 引擎 falsy 结果 = :413 失败
    const target = await renderDiagramFile('mermaid', 'mermaid', 'graph TD');
    const detail = target.querySelector('.vv-error-card .vv-error-detail');
    expect(detail, '失败提示卡 detail 在位').not.toBeNull();
    expect(detail!.textContent).toBe('text.diagram-empty-result');
  });

  it('⑲ server/kroki 代发失败码（:392/:402）为纯内部控制流：降级链吸收、续走 local/kroki 链（行为不变锚）+ 码清单成员身份', async () => {
    // server 失败（响应缺 svg → :392 码化 throw）→ 降 local（graphviz 有引擎）→ 引擎成功 svg
    vi.mocked(renderDiagramEngine).mockResolvedValue('<svg id="t"/>');
    setOpts({ serverDiagramOf: (lang) => lang === 'graphviz' }, (lang) => (lang === 'graphviz' ? 'server' : 'source'));
    const remoteCall = vi.fn(async () => ({})); // 缺 svg = :392 触发形态
    const target = await renderDiagramFile('graphviz', 'dot', 'digraph{a->b}', { remoteCall });
    expect(target.querySelector('svg#t'), 'server 失败降级 local 成功（降级链行为不变）').not.toBeNull();
    expect(TEXT_ERROR_CODES).toContain('text.diagram-server-no-svg');
    expect(TEXT_ERROR_CODES).toContain('text.diagram-kroki-no-svg');
  });

  it('⑳ :654 装配期 fail-fast：resolveDiagramType 落空 → 码化 throw（code + params.type）', () => {
    vi.mocked(resolveDiagramType).mockReturnValue(null);
    const err = captureSync(() => createDiagramFileRenderers({}));
    expectCoded(err, 'text.diagram-type-unknown', { type: 'mermaid' }); // 映射表首个 type
  });

  it('㉑ kroki/official img error 回退文案码（closure Task 12 扩展 A）：码清单成员身份 + 码/params 形态', () => {
    // fallToSource 终态文案两处（diagramFile.ts mountKroki img error——face 直达
    // .vv-error-detail，经 errorMessageOf 缝求值；zh 目录值 errors.text.kroki-*）
    expect(TEXT_ERROR_CODES).toContain('text.kroki-failed');
    expect(TEXT_ERROR_CODES).toContain('text.kroki-official-failed');
    expectCoded(textError('text.kroki-failed', { id: 'plantuml' }), 'text.kroki-failed', { id: 'plantuml' });
    expectCoded(
      textError('text.kroki-official-failed', { id: 'plantuml' }),
      'text.kroki-official-failed',
      { id: 'plantuml' }
    );
  });
});
