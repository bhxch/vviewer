import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// mermaid 引擎包边界 mock：jsdom 无法真实渲染（依赖视觉度量）。mermaid 迁出为
// @bhxch/vviewer-render-diagram 后 render-text 依赖图无 mermaid 说明符（shamefully-hoist
// 关闭下 mock 注册期即 Cannot find module），改桩包边界 renderDiagramEngine——管线
// 仅经该函数触达引擎，成功/失败容错语义不变；引擎内部加载失败真载分支由该包
// test/mermaidFail.test.ts 承接。spread real 保留注册表/编码等其余导出。
const mermaidMocks = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock('@bhxch/vviewer-render-diagram', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, renderDiagramEngine: mermaidMocks.render };
});

import { runPipeline, getPipelineSteps, runSteps, type PipelineCtx } from '../src/markdown/pipeline';
// L1 族④ closure Task 12：copyCode 徽标文案改挂 markdownUiText 缝（包内英文缺省）
// ——本文件级注入 zh 镜像保持中文断言锚（apps/web catalogs zh-CN/md.ts 同源手工镜像）。
import { setMarkdownUiTexts } from '@bhxch/vviewer-markdown';
import { renderMarkdownToHtml } from '@bhxch/vviewer-markdown-engine';
import { renderMarkdownBody } from '../src/markdown/markdownRenderer';
import { sanitizeHtml } from '@bhxch/vviewer-sanitize';
import { enrichMarkdownDom } from '../src/markdown/enrich';

/** 引擎 → 净化 → 解析为 Document（T3 管线的真实输入形态）。 */
function docOf(md: string): Document {
  const { html } = renderMarkdownToHtml(md);
  return new DOMParser().parseFromString(sanitizeHtml(html), 'text/html');
}

function noopCtx(overrides: Partial<PipelineCtx> = {}): PipelineCtx {
  return { highlightFence: vi.fn().mockResolvedValue(null), ...overrides };
}

/** markdownRenderer 同构装配（引擎→sanitize→enrich→管线）：katex 步断言走真实顺序。 */
async function renderDoc(md: string): Promise<Document> {
  const doc = docOf(md);
  enrichMarkdownDom(doc);
  await runPipeline(doc, noopCtx());
  return doc;
}

beforeEach(() => {
  mermaidMocks.render.mockReset();
  setMarkdownUiTexts(() => ({
    copyTitle: '点击复制代码',
    copyLabel: '复制',
    copiedLabel: '已复制',
    copyFailedLabel: '复制失败'
  }));
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});
afterEach(() => {
  setMarkdownUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
});

describe('管线步骤装配', () => {
  it('五步固定次序：highlight → diagrams → katex → copyCode → lightbox', () => {
    expect(getPipelineSteps(noopCtx()).map((s) => s.name)).toEqual([
      'highlight',
      'diagrams',
      'katex',
      'copyCode',
      'lightbox',
    ]);
  });

  it('顺序执行——用调用记录数组断言五步次序', async () => {
    const calls: string[] = [];
    const steps = getPipelineSteps(noopCtx()).map((s) => ({
      name: s.name,
      run: async (r: Document, c: PipelineCtx) => {
        calls.push(s.name);
        await s.run(r, c);
      },
    }));
    await runSteps(steps, docOf(''), noopCtx());
    expect(calls).toEqual(['highlight', 'diagrams', 'katex', 'copyCode', 'lightbox']);
  });
});

describe('highlight 步', () => {
  it('highlightFence 注入被调用，返回的 span HTML 插入且不触发 hljs 兜底', async () => {
    const doc = docOf('```js\nconst a = 1;\n```\n');
    const ctx = noopCtx({ highlightFence: vi.fn().mockResolvedValue('<span class="ts-kw">const</span>') });
    await runPipeline(doc, ctx);
    const code = doc.querySelector('pre code')!;
    expect(ctx.highlightFence).toHaveBeenCalledWith('const a = 1;', 'js');
    expect(code.innerHTML).toContain('ts-kw');
    expect(code.classList.contains('hljs')).toBe(false);
  });

  it('BUG-42：大写语言标识命中后 cls 同步小写归一（language-Rust → language-rust）', async () => {
    const doc = docOf('```Rust\nfn main() {}\n```\n');
    const ctx = noopCtx({ highlightFence: vi.fn().mockResolvedValue('<span class="ts-keyword">fn</span>') });
    await runPipeline(doc, ctx);
    const code = doc.querySelector('pre code')!;
    expect(ctx.highlightFence).toHaveBeenCalledWith('fn main() {}', 'Rust');
    expect(code.classList.contains('language-rust')).toBe(true);
    expect(code.classList.contains('language-Rust')).toBe(false);
    expect(code.classList.contains('hljs')).toBe(false);
  });

  it('highlightFence 返回 null → hljs 兜底高亮', async () => {
    const doc = docOf('```js\nconst a = 1;\n```\n');
    await runPipeline(doc, noopCtx());
    const code = doc.querySelector('pre code')!;
    expect(code.classList.contains('hljs')).toBe(true);
    expect(code.querySelector('.hljs-keyword')).not.toBeNull();
  });

  it('mermaid 块不送 highlightFence（归 diagrams 步）', async () => {
    const doc = docOf('```mermaid\ngraph TD; A-->B;\n```\n');
    const ctx = noopCtx();
    await runPipeline(doc, ctx);
    expect(ctx.highlightFence).not.toHaveBeenCalled();
  });

  it('highlightFence 抛错（取消）→ 静默跳过该块，不触发 hljs 兜底', async () => {
    const doc = docOf('```js\nconst a = 1;\n```\n');
    await runPipeline(doc, noopCtx({ highlightFence: vi.fn().mockRejectedValue(new Error('canceled')) }));
    const code = doc.querySelector('pre code')!;
    expect(code.classList.contains('hljs')).toBe(false);
    expect(code.querySelector('.hljs-keyword')).toBeNull();
    expect(code.textContent).toBe('const a = 1;\n');
  });
});

describe('diagrams 步（mermaid）', () => {
  const MERMAID_MD = '```mermaid\ngraph TD; A-->B;\n```\n';

  it('code.language-mermaid 替换为容器 div（data-mermaid 源码）并注入 svg', async () => {
    mermaidMocks.render.mockResolvedValue('<svg><g/></svg>');
    const doc = docOf(MERMAID_MD);
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('pre')).toBeNull();
    // 契约迁移（Task 3）：md-mermaid 容器 → .md-diagram wrapper 三段结构，
    // data-mermaid 锚移到视图容器 .md-diagram-view 上
    const container = doc.querySelector('.md-diagram-view[data-mermaid]');
    expect(container).not.toBeNull();
    expect(container!.getAttribute('data-mermaid')).toBe('graph TD; A-->B;');
    expect(container!.querySelector('svg')).not.toBeNull();
    expect(container!.classList.contains('md-diagram-error')).toBe(false);
  });

  it('mermaid.render 失败：spec §6 回退链降级 kroki img（jsdom 不派 img error，不落错误卡）', async () => {
    mermaidMocks.render.mockRejectedValue(new Error('boom'));
    const doc = docOf(MERMAID_MD);
    await runPipeline(doc, noopCtx());
    const container = doc.querySelector('.md-diagram-view')!;
    expect(container).not.toBeNull();
    // 回退 img：src 走注册表 krokiType（mermaid）+ 默认 kroki host；错误卡仅真浏览器
    // img error 后出现（jsdom 不派发，既有口径）
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')?.startsWith('https://kroki.io/mermaid/svg/')).toBe(true);
    expect(container.classList.contains('md-diagram-error')).toBe(false);
  });

  it('mermaid 失败不阻塞 copyCode——同文档 js 块仍有可复制的语言徽标', async () => {
    mermaidMocks.render.mockRejectedValue(new Error('boom'));
    const doc = docOf('```mermaid\ngraph TD; A-->B;\n```\n\n```js\nconst a = 1;\n```\n');
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('pre [data-md-copy]') ?? doc.querySelector('pre[data-md-copy]')).not.toBeNull();
    expect(doc.querySelectorAll('button.md-code-lang').length).toBe(1);
  });
});

describe('katex 步', () => {
  it('行内公式 $...$ 渲染为 .katex，定界符消失', async () => {
    const doc = docOf('质能方程 $E=mc^2$ 很有名\n');
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('.katex')).not.toBeNull();
    expect(doc.body.textContent).not.toContain('$E=mc^2$');
  });

  it('块级公式 $$...$$ 渲染为 .katex-display', async () => {
    const doc = docOf('$$\nx^2 + y^2 = z^2\n$$\n');
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('.katex-display')).not.toBeNull();
  });

  it('跳过 code/pre 内文本', async () => {
    const doc = docOf('行内代码 `$x^2$` 保持原样\n');
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('code')!.textContent).toContain('$x^2$');
    expect(doc.querySelector('.katex')).toBeNull();
  });

  it('金额类 $ 非公式不误判', async () => {
    const doc = docOf('价格 $100 与 $200 之间\n');
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('.katex')).toBeNull();
    expect(doc.body.textContent).toContain('$100');
  });

  it('非法 LaTeX 保留原文（容错）', async () => {
    const doc = docOf('公式 $\\unknownCmdX$ 原样\n');
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('.katex')).toBeNull();
    expect(doc.body.textContent).toContain('\\unknownCmdX');
  });

  it('表格 $$ 块内 LaTeX 换行 \\\\ 被 CommonMark 转义折叠为 \\，非法公式保留原文', async () => {
    // KaTeX 官方 supported.md 语料形态（e2e MS 深断言实证口径）：td 内
    // $$\begin{alignat}{2}…\\3…\end{alignat}$$ —— \\ 经 CommonMark 反斜杠转义折叠成
    // 字面 \，\3 成未定义控制序列，katex throwOnError 保留原文不产出 display；同格
    // 对照（无 \\ 的 $$x^2$$）正常产出 display。这是转义层 × throwOnError 容错两条
    // 既有语义的组合结果，管线不改写 $ 定界内文本（改写将波及 \$、\\{ 全部语义）。
    const doc = await renderDoc(
      '|h|h|\n|---|---|\n'
      + String.raw`|$$\begin{alignat}{2}10&x+&3&y=2\\3&x+&13&y=4\end{alignat}$$|$$x^2$$|`
      + '\n'
    );
    const tds = doc.querySelectorAll('td');
    expect(tds.length).toBe(2);
    // 对照格：无 \\ 的块级公式正常排印且住在 td 内
    expect(doc.querySelectorAll('td .katex-display').length).toBe(1);
    expect(tds[1]!.querySelector('.katex-display')).not.toBeNull();
    // 非法格：原文保留（$$ 定界与折叠后的 \3 原样）、无 katex 标记
    expect(tds[0]!.querySelector('.katex')).toBeNull();
    expect(tds[0]!.textContent).toBe(
      '$$\\begin{alignat}{2}10&x+&3&y=2\\3&x+&13&y=4\\end{alignat}$$'
    );
  });

  it('KaTeX 分隔符扩展：\\(..\\) 行内与 \\[..\\] 块级', async () => {
    // Task 1b 起引擎层 protectLatexDelimiters 把笔记原生的 \(..\)/\[..\] 统一成
    // $/$$ 词汇，brief 原输入即真实路径；管线步只面向 $ 词汇扫描
    const doc = await renderDoc('行内 \\(a^2\\) 与块级：\n\n\\[b_2\\]');
    expect(doc.body.innerHTML).toContain('katex');
    expect(doc.querySelector('.katex')).not.toBeNull();
    expect(doc.querySelector('.katex-display')).not.toBeNull();
    // $ 字面量不误伤（金额语义回归）
    expect(doc.body.textContent).not.toContain('\\(');
  });

  it('mhchem 宏：$\\ce{CO2 + C -> 2 Fe}$ 渲染含 mhchem 产物', async () => {
    const doc = await renderDoc('$\\ce{CO2}$');
    const html = doc.body.innerHTML;
    expect(html).toContain('katex');
    // mhchem 输出特征（实测 katex 0.19.0 记录）：无 mhchem 时 \ce 未知宏会 throw
    // 保留原文、无任何 katex 标记；有 mhchem 时元素符号走直立体排版 span
    //（<span class="mord mathrm">CO</span>），且 MathML annotation 回显 \ce 源码
    expect(html).toContain('mord mathrm');
    expect(doc.querySelector('annotation')?.textContent).toContain('\\ce{CO2}');
  });

  it('\\( 与 \\[ 在代码块/既有 .katex 祖先内不触发（跳过规则复用）', async () => {
    const doc = await renderDoc('`\\(a^2\\)`');
    expect(doc.querySelector('code')!.textContent).toBe('\\(a^2\\)');
  });

  it('renderMarkdownBody 真实腿（后端注入 auto 回退）：\\(a^2\\) → katex 类（M1）', async () => {
    // 本地来源/auto 强制本地/远程失败回退走 renderMarkdownBody 直渲染，不经
    // renderMarkdownToHtml——保护必须接在同一条腿上，否则双引擎对 \(..\) 分裂
    const html = renderMarkdownBody('\\(a^2\\) 公式');
    const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html');
    enrichMarkdownDom(doc);
    await runPipeline(doc, noopCtx());
    expect(doc.querySelector('.katex')).not.toBeNull();
    expect(doc.body.textContent).not.toContain('\\(');
  });
});

describe('copyCode 步', () => {
  it('徽标即复制：点击语言徽标写入剪贴板（去尾换行）', async () => {
    const doc = docOf('```js\nconst a = 1;\n```\n');
    await runPipeline(doc, noopCtx());
    const btn = doc.querySelector<HTMLElement>('button.md-code-lang')!;
    expect(btn).not.toBeNull();
    btn.click();
    await Promise.resolve();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('const a = 1;');
  });

  it('重复 runPipeline 不累积按钮（幂等）', async () => {
    const doc = docOf('```js\nconst a = 1;\n```\n');
    const ctx = noopCtx();
    await runPipeline(doc, ctx);
    await runPipeline(doc, ctx);
    expect(doc.querySelectorAll('button.md-code-lang').length).toBe(1);
  });

  it('复制成功/失败反馈：文案变化 1.5s 后回徽标原词', async () => {
    vi.useFakeTimers();
    try {
      const doc = docOf('```js\nconst a = 1;\n```\n');
      await runPipeline(doc, noopCtx());
      const btn = doc.querySelector<HTMLElement>('button.md-code-lang')!;
      // 成功路径：反馈 1.5s 后还原为记录的原始 label（语言词，非「复制」）
      btn.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(btn.textContent).toBe('已复制');
      await vi.advanceTimersByTime(1500);
      expect(btn.textContent).toBe('js');
      // 失败路径
      (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('denied'));
      btn.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(btn.textContent).toBe('复制失败');
      await vi.advanceTimersByTime(1500);
      expect(btn.textContent).toBe('js');
    } finally {
      vi.useRealTimers();
    }
  });

  it('徽标即复制：bar 为单 button，点击复制代码且 1.5s 后回原词（spec §5）', async () => {
    vi.useFakeTimers();
    try {
      const doc = docOf('```rust\nfn main() {}\n```\n');
      await runPipeline(doc, noopCtx());
      const bar = doc.querySelector('pre .md-code-bar')!;
      const btn = bar.querySelector('button')!;
      expect(btn.textContent).toBe('rust');
      expect(bar.querySelectorAll('button')).toHaveLength(1); // 复制钮退役
      btn.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(btn.textContent).toBe('已复制');
      vi.advanceTimersByTime(1500);
      expect(btn.textContent).toBe('rust');
    } finally {
      vi.useRealTimers();
    }
  });

  it('无语言块徽标显示「复制」且可点（spec §5）', async () => {
    const doc = docOf('```\nplain\n```\n');
    await runPipeline(doc, noopCtx());
    const btn = doc.querySelector<HTMLElement>('button.md-code-lang')!;
    expect(btn.textContent).toBe('复制');
    btn.click();
    await Promise.resolve();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('plain');
  });

  it('语言徽标：有语言显示词、无语言显示「复制」，徽标本身即单复制入口（spec §5）', async () => {
    const doc = docOf('```rust\nfn main() {}\n```\n');
    // 无语言 fence：hljs 兜底会自动侦测语言并追加 language-* 类（实测 'plain' →
    // language-ebnf）——徽标必须显示「复制」而非侦测语言，即取词源是高亮步记录的
    // 围栏原始语言（data-md-lang），不是 copyCode 时的类名
    const doc2 = docOf('```\nplain\n```\n');
    await runPipeline(doc, noopCtx());
    await runPipeline(doc2, noopCtx());
    expect(doc.querySelector('.md-code-lang')!.textContent).toBe('rust');
    expect(doc2.querySelector('.md-code-lang')!.textContent).toBe('复制');
    // 顶栏是 pre 首子元素；spec 2026-10-23 §5 重开拍板：徽标即复制单入口——bar 内
    // 唯一 button 就是徽标本体（右下角独立复制钮退役）；bar 元素为 span——pre 内容
    // 模型只容 phrasing content（div 无效 HTML）
    const bar = doc.querySelector('pre .md-code-bar')! as HTMLElement;
    expect(bar).not.toBeNull();
    expect(bar.tagName).toBe('SPAN');
    expect(doc.querySelector('pre')!.firstElementChild).toBe(bar);
    const btn = bar.querySelector('button.md-code-lang')!;
    expect(btn.getAttribute('title')).toBe('点击复制代码');
    expect(bar.querySelectorAll('button')).toHaveLength(1);
  });
});

describe('lightbox 步', () => {
  it('img 点击打开 body 级 overlay 放大，点击 overlay 关闭', async () => {
    const doc = docOf('![图](photo.png)\n');
    await runPipeline(doc, noopCtx());
    const img = doc.querySelector('img')!;
    expect(doc.getElementById('md-lightbox-overlay')).toBeNull();
    img.click();
    const overlay = doc.getElementById('md-lightbox-overlay');
    expect(overlay).not.toBeNull();
    expect(overlay!.querySelector('img')!.getAttribute('src')).toContain('photo.png');
    overlay!.click();
    expect(doc.getElementById('md-lightbox-overlay')).toBeNull();
  });

  it('多图共享单例 overlay', async () => {
    const doc = docOf('![a](a.png)\n\n![b](b.png)\n');
    await runPipeline(doc, noopCtx());
    const imgs = doc.querySelectorAll('img');
    imgs[0]!.click();
    imgs[1]!.click();
    expect(doc.querySelectorAll('#md-lightbox-overlay').length).toBe(1);
  });

  it('Esc 关闭 overlay；关闭后 document 级监听一并摘除（再触发无残留）', async () => {
    const doc = docOf('![图](photo.png)\n');
    await runPipeline(doc, noopCtx());
    doc.querySelector('img')!.click();
    expect(doc.getElementById('md-lightbox-overlay')).not.toBeNull();
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(doc.getElementById('md-lightbox-overlay')).toBeNull();
    // 关闭后同一 keydown 监听不得残留：重建 overlay 再 Esc 仍只关一次
    doc.querySelector('img')!.click();
    expect(doc.getElementById('md-lightbox-overlay')).not.toBeNull();
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(doc.getElementById('md-lightbox-overlay')).toBeNull();
  });

  it('非 Escape 键不关闭 overlay', async () => {
    const doc = docOf('![图](photo.png)\n');
    await runPipeline(doc, noopCtx());
    doc.querySelector('img')!.click();
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(doc.getElementById('md-lightbox-overlay')).not.toBeNull();
  });

  it('画廊点击时对 galleryScope 收集：节点收养出管线 doc 后仍全量（集成回归）', async () => {
    // 真实挂载顺序（markdownRenderer）：管线在 DOMParser doc 上跑完，节点随后被
    // replaceChildren 收养进挂载容器——点击发生在收养后，collectGallery 若仍对
    // 管线期 root 查询必得空画廊（每图退化为单条，b-md-lightbox e2e 实证）
    const doc = docOf('![a](a.png)\n\n![b](b.png)\n');
    const mount = doc.createElement('div');
    await runPipeline(doc, noopCtx({ galleryScope: mount }));
    mount.append(...Array.from(doc.body.childNodes)); // 模拟挂载收养
    expect(doc.body.querySelectorAll('img')).toHaveLength(0); // 管线期 doc 已空
    mount.querySelector('img')!.click();
    const overlay = doc.getElementById('md-lightbox-overlay')!;
    expect(overlay.querySelector('.md-lightbox-count')!.textContent).toBe('1/2');
    // 未传 galleryScope 回退 root：节点未离开 doc 的既有单测场景不翻转（上面各用例）
  });

  it('图表 svg 点击开灯箱（5-4 接线）：与 img 同款代币防重复绑定，按元素身份定位回放 outerHTML', async () => {
    mermaidMocks.render.mockResolvedValue('<svg viewBox="0 0 10 10"><circle r="4"/></svg>');
    const doc = docOf('```mermaid\ngraph TD; A-->B;\n```\n\n![图](pic.png)\n');
    await runPipeline(doc, noopCtx());
    const svg = doc.querySelector('.md-diagram-view svg')!;
    expect(svg.hasAttribute('data-md-lightbox')).toBe(true);
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const overlay = doc.getElementById('md-lightbox-overlay')!;
    expect(overlay).not.toBeNull();
    // 画廊 img 在前 svg 在后：点 svg 定位到第 2 张，svg 宿主可见、img 宿主隐藏
    expect(overlay.querySelector('.md-lightbox-count')!.textContent).toBe('2/2');
    expect(overlay.querySelector('.md-lightbox-svg')!.querySelector('svg')).not.toBeNull();
    expect(overlay.querySelector('img.md-lightbox')!.hasAttribute('hidden')).toBe(true);
  });
});

describe('themeClassPrefix 与集成', () => {
  it('themeClassPrefix 前缀生成元素的类名', async () => {
    mermaidMocks.render.mockRejectedValue(new Error('boom'));
    const doc = docOf('```js\nconst a = 1;\n```\n\n```mermaid\ngraph TD;\n```\n');
    await runPipeline(doc, noopCtx({ themeClassPrefix: 'dark-' }));
    expect(doc.querySelector('button.dark-md-code-lang')).not.toBeNull();
    expect(doc.querySelector('div.dark-md-diagram-view')).not.toBeNull();
    expect(doc.querySelector('button.md-code-lang:not(.dark-md-code-lang)')).toBeNull();
  });

  it('集成：一次管线同时完成高亮/mermaid/公式/复制/灯箱', async () => {
    mermaidMocks.render.mockResolvedValue('<svg/>');
    const doc = docOf(
      [
        '```js',
        'const a = 1;',
        '```',
        '',
        '```mermaid',
        'graph TD; A-->B;',
        '```',
        '',
        '公式 $E=mc^2$。',
        '',
        '![图](pic.png)',
        '',
      ].join('\n'),
    );
    await runPipeline(doc, noopCtx({ highlightFence: vi.fn().mockResolvedValue('<span class="ts-kw">const</span>') }));
    expect(doc.querySelector('.ts-kw')).not.toBeNull();
    expect(doc.querySelector('div[data-mermaid] svg')).not.toBeNull();
    expect(doc.querySelector('.katex')).not.toBeNull();
    expect(doc.querySelector('button.md-code-lang')).not.toBeNull();
    doc.querySelector('img')!.click();
    expect(doc.getElementById('md-lightbox-overlay')).not.toBeNull();
  });
});
