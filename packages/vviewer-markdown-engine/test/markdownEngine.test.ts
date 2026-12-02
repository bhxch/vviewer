import { describe, it, expect } from 'vitest';
import { renderMarkdownToHtml, protectLatexDelimiters } from '../src/engine';
import { parseFrontMatter } from '../src/frontMatter';

describe('renderMarkdownToHtml——GFM 全家', () => {
  it('表格渲染为 <table>', () => {
    const { html } = renderMarkdownToHtml('| a | b |\n| --- | --- |\n| 1 | 2 |\n');
    expect(html).toContain('<table>');
    expect(html).toContain('<th>a</th>');
    expect(html).toContain('<td>1</td>');
  });

  it('删除线渲染为 <del>（BUG-67：对齐 comrak/GFM，markdown-it v13 默认 <s> 已改写）', () => {
    const { html } = renderMarkdownToHtml('~~划掉~~');
    expect(html).toContain('<del>划掉</del>');
    expect(html).not.toContain('<s>');
  });

  it('标题渲染尾置锚链接（comrak header anchors 同款形状；BUG-39 统一 user-content- 前缀）', () => {
    const { html } = renderMarkdownToHtml('# 指纹样例\n\n正文\n');
    // 锚在标题内、末尾；href 为 comrak 同款 GFM anchorize + user-content- 前缀
    // （comrak header_id_prefix_in_href=true 同形态）。本地 heading 的实际 id 由
    // enrich assignHeadingIds 用同一 GfmAnchorizer 分配（BUG-39 裁决，Wave 4）。
    expect(html).toContain('<h1>指纹样例');
    expect(html).toMatch(
      /<a href="#user-content-指纹样例" aria-label="Link to heading '指纹样例'" data-heading-content="指纹样例" class="anchor"><\/a><\/h1>/
    );
  });

  it('重名标题按 GFM 算法 -1 去重（comrak Anchorizer 同款，锚 href 同步去重）', () => {
    const { html } = renderMarkdownToHtml('## Stuff\n\n## Stuff\n');
    expect(html).toContain('href="#user-content-stuff"');
    expect(html).toContain('href="#user-content-stuff-1"');
  });

  it('空标题的锚 id 走 -1 后缀（comrak 1.2.0 Anchorizer 预占空串；双引擎 id 维度对齐）', () => {
    // comrak 1.2.0 的 Anchorizer::new() 用 HashSet::from([String::new()]) **预占空串**
    // （0.56.0 为 HashSet::new()），两版 anchorize 循环体与 next_suffix 语义逐字相同，
    // 唯一差异是这个初始空串。空标题的 base slug 是空串 → 1.x 起空串已被占 → 首个候选
    // 空串不中 → 走 -1 后缀。GfmAnchorizer 同步预占空串（engine.ts 的 ids 初始集），
    // 否则本地模式与远程 comrak 1.2.0 在空标题 id 上分叉（双引擎指纹协议 D8）。
    // 序列：第 1 个空标题 --1、第 2 个 --2、第 3 个 --3（nextSuffix 顺延）。
    const { html } = renderMarkdownToHtml('# \n\n# \n\n# \n');
    expect(html).toContain('href="#user-content--1"');
    expect(html).toContain('href="#user-content--2"');
    expect(html).toContain('href="#user-content--3"');
    // 非空标题不受影响（预占的是空串，非空 base slug 走原路径）
    const { html: nonEmpty } = renderMarkdownToHtml('# 中文标题\n\n# 中文标题\n');
    expect(nonEmpty).toContain('href="#user-content-中文标题"');
    expect(nonEmpty).toContain('href="#user-content-中文标题-1"');
  });

  it('任务列表渲染 disabled checkbox 并标记 li', () => {
    const { html } = renderMarkdownToHtml('- [x] 已完成\n- [ ] 未完成\n');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('disabled');
    expect(html).toContain('task-list-item');
  });

  it('linkify 裸 URL 转链接', () => {
    const { html } = renderMarkdownToHtml('访问 https://example.com 试试');
    expect(html).toContain('<a href="https://example.com"');
  });

  it('脚注渲染 footnote-ref 与回链（与 comrak 服务端能力对齐，样例文本同 samples/m6/sample-gfm.md）', () => {
    // 与 samples/m6/sample-gfm.md「脚注」节同构：正文引用 + 脚注定义
    const { html } = renderMarkdownToHtml(
      'vviewer 是一个本地文件查看器[^1]。\n\n[^1]: 本样例用于 M6 E2E 验收。\n'
    );
    // 引用侧：sup.footnote-ref 内锚点指向脚注条目
    expect(html).toContain('footnote-ref');
    expect(html).toMatch(/<a href="#fn1" id="fnref1">/);
    // 定义侧：脚注条目 + 回到引用的 backlink（sanitize 白名单保留 id/href/#）
    expect(html).toContain('footnote-backref');
    expect(html).toContain('本样例用于 M6 E2E 验收');
  });

  it('无定义的脚注引用保持字面文本（不吞内容）', () => {
    const { html } = renderMarkdownToHtml('孤儿引用[^nope] 不应消失');
    expect(html).toContain('[^nope]');
  });

  it('围栏代码保留 language- 类（供管线高亮步定位）', () => {
    const { html } = renderMarkdownToHtml('```ts\nconst a = 1;\n```\n');
    expect(html).toContain('<pre><code class="language-ts">');
  });

  it('html: true——内联 HTML 原样保留（输出必经 sanitize）', () => {
    const { html } = renderMarkdownToHtml('前 <b>粗</b> 后');
    expect(html).toContain('<b>粗</b>');
  });
});

describe('renderMarkdownToHtml——扩展语法（Task 2：mark/ins/deflist）', () => {
  // 金标锚（双侧互引）：comrak 对偶——server/core/src/compute/markdown.rs tests
  // highlight_and_insert_extensions / inline_footnote_renders——形态一致以两侧
  // 断言互为锚（==x==→<mark>、++x++→<ins>；行内脚注见该文件 footnote 用例）。

  it('==mark== 渲染 <mark>（与 comrak 扩展语法金标对齐的本地半边）', () => {
    const { html } = renderMarkdownToHtml('==高亮==');
    expect(html).toContain('<mark>高亮</mark>');
  });

  it('++ins++ 渲染 <ins>', () => {
    const { html } = renderMarkdownToHtml('++插入++');
    expect(html).toContain('<ins>插入</ins>');
  });

  it('描述列表 term / : def 渲染 dl/dt/dd', () => {
    const html = renderMarkdownToHtml('术语\n: 定义一行').html;
    expect(html).toContain('<dl>');
    expect(html).toContain('<dt>术语</dt>');
    expect(html).toContain('<dd>');
  });
});

describe('renderMarkdownToHtml——行内脚注 ^[note]（Task 4）', () => {
  // 计划前提校正（Task 4 选型记录）：markdown-it-footnote 4.0.0 自带 footnote_inline
  // 规则（node_modules/markdown-it-footnote/index.mjs「Process inline footnotes
  // (^[...])」节，注册于 md.inline.ruler.after('image', ...)），^[...] 开箱即用，
  // 且与 [^1] 共用同一 env.footnotes.list 并轨编号——计划设想的「自写 inline rule
  // 并入同一 env」没有实现面（自写只会与内建规则重复注册），故本组测试即交付物：
  // 把内建行为以断言固化，供双端等价面回归。
  //
  // 双端等价面口径（Task 3 评审带入）：行内脚注 comrak 深层形态为 #fn-__inline_N /
  // fnref-__inline_N / 尾注 section.footnotes>ol 无类 + data-footnote-backref；
  // markdown-it-footnote 形态为 #fnN / fnrefN / [N] 文本 / hr.footnotes-sep +
  // section.footnotes>ol.footnotes-list。双端不等深同构，等价面=class + DOM 结构层
  // （sup.footnote-ref 内锚点 → section.footnotes>ol>li.footnote-item 含注内容与
  // 回链 a.footnote-backref）。本侧锚定 markdown-it-footnote 自身形态（与 [^1] 用例
  // 同一口径），不得拿 comrak 的 #fn-__inline_1 形态来锚本地输出（假失败）。

  it('行内脚注 ^[注] 产出 footnote-ref 并入尾注（计划 Step 1 原用例）', () => {
    const html = renderMarkdownToHtml('有注^[行内注]与常规[^1]\n\n[^1]: 常规注').html;
    expect(html).toContain('footnote-ref');
    expect(html).toContain('行内注');
    expect(html).toContain('常规注');
  });

  it('编号与 [^1] 体系并轨：同一 env.footnotes.list 按出现顺序编号', () => {
    const html = renderMarkdownToHtml('有注^[行内注]与常规[^1]\n\n[^1]: 常规注').html;
    // 行内注先出现 → fn1；命名定义 → fn2；尾注条目同序
    expect(html).toMatch(/<a href="#fn1" id="fnref1">\[1\]<\/a>/);
    expect(html).toMatch(/<a href="#fn2" id="fnref2">\[2\]<\/a>/);
    expect(html.indexOf('行内注')).toBeLessThan(html.indexOf('常规注'));
    expect(html).toContain('footnotes-list');
  });

  it('纯行内注（无任何 [^label] 定义）同样产出完整尾注节', () => {
    const html = renderMarkdownToHtml('甲^[注一]乙^[注二]').html;
    expect(html).toContain('footnotes-sep');
    expect(html).toContain('footnote-backref');
    expect((html.match(/footnote-ref/g) ?? []).length).toBe(2);
    expect(html).toContain('注一');
    expect(html).toContain('注二');
  });

  it('行内注内容经 inline 解析（行内标记生效）', () => {
    const html = renderMarkdownToHtml('见^[**强调**注]').html;
    expect(html).toContain('<strong>强调</strong>');
  });

  it('未闭合 ^[abc 保持字面（不吞内容）', () => {
    const html = renderMarkdownToHtml('未闭 ^[abc 不吞').html;
    expect(html).toContain('^[abc');
    expect(html).not.toContain('footnote-ref');
  });

  it('行内码内 ^[x] 保持字面（code 规则先于 footnote 规则）', () => {
    const html = renderMarkdownToHtml('代码 `^[x]` 原样').html;
    expect(html).toContain('<code>^[x]</code>');
    expect(html).not.toContain('footnote-ref');
  });

  it('空内容 ^[] / ^[ ] 产空 footnote-ref + 空尾注条目（内建现状，偏离 brief 规格处）', () => {
    // 与 brief 规格「内容非空」的差异声明：零实现路径下无自写 rule 可拦截空内容，
    // markdown-it-footnote footnote_inline 对空/空白照产脚注（实测产物如断言）。
    // 双端该边界形态不同：comrak 0.56 对 ^[]/^[ ] 保持字面（Rust 侧探针单测
    // inline_footnote_empty_kept_literal 固化）——按等价面口径（class + DOM 结构
    // 层）记档差异、各锁现状，不强行对齐；拦截空内容需推翻零实现选型自写 rule，
    // 收益（空脚注条目无害、不吞不丢内容）不抵成本。
    const html = renderMarkdownToHtml('前^[]后 与 前^[ ]后').html;
    // 两个空注按出现顺序编号（与 [^1] 同池）；尾注条目内仅剩回链、无注文本
    expect(html).toMatch(/<sup class="footnote-ref"><a href="#fn1" id="fnref1">\[1\]<\/a><\/sup>/);
    expect(html).toMatch(/<sup class="footnote-ref"><a href="#fn2" id="fnref2">\[2\]<\/a><\/sup>/);
    expect(html).toContain('<section class="footnotes">');
    expect(html).toMatch(/<li id="fn1" class="footnote-item"><p> {0,2}<a href="#fnref1" class="footnote-backref">/);
    expect(html).toMatch(/<li id="fn2" class="footnote-item"><p> {0,2}<a href="#fnref2" class="footnote-backref">/);
  });

  it('嵌套方括号 ^[a [b] c] 按链接标签语义配对，内容整取（优于 brief 规格）', () => {
    // footnote_inline 经 md.helpers.parseLinkLabel 取标签（括号计数配对），
    // 内容 a [b] c 整体入注——brief 规格只写「直到 ]」，内建行为更优，顺带固化。
    const html = renderMarkdownToHtml('前^[a [b] c]后').html;
    expect(html).toMatch(/<sup class="footnote-ref">/);
    expect(html).toContain('a [b] c');
    expect(html).not.toContain('^[a [b] c]');
  });
});

describe('renderMarkdownToHtml——front matter', () => {
  it('YAML 块剥离后渲染正文，front matter 返回解析对象', () => {
    const src = '---\ntitle: Hello\ntags:\n  - a\n  - b\n---\n\n# 正文\n';
    const { html, frontMatter } = renderMarkdownToHtml(src);
    expect(frontMatter).toEqual({ title: 'Hello', tags: ['a', 'b'] });
    expect(html).toContain('<h1>正文<a href="#user-content-正文"'); // 标题含尾置锚（BUG-67/BUG-39 对齐）
    expect(html).not.toContain('title: Hello');
    expect(html).not.toContain('<hr>'); // 开头 --- 不得渲染为主题分割线
  });

  it('无 front matter 返回 null 且正文照常渲染', () => {
    const { html, frontMatter } = renderMarkdownToHtml('# 只有标题\n');
    expect(frontMatter).toBeNull();
    expect(html).toContain('<h1>只有标题<a href="#user-content-只有标题"');
  });

  it('坏 YAML 容错：frontMatter=null 且原文整体渲染', () => {
    const src = '---\ntitle: [unclosed\n---\n\n# 正文\n';
    const { html, frontMatter } = renderMarkdownToHtml(src);
    expect(frontMatter).toBeNull();
    expect(html).toContain('unclosed'); // 原文未被剥离
    expect(html).toContain('正文');
  });

  it('非映射 YAML（标量/序列）不算 front matter：整体渲染', () => {
    const src = '---\njust a scalar\n---\n\n# 正文\n';
    const { html, frontMatter } = renderMarkdownToHtml(src);
    expect(frontMatter).toBeNull();
    expect(html).toContain('just a scalar');
  });

  it('空 front matter 块返回空对象', () => {
    const { frontMatter, html } = renderMarkdownToHtml('---\n---\n\n正文\n');
    expect(frontMatter).toEqual({});
    expect(html).toContain('正文');
  });

  it('容忍 BOM 与 CRLF', () => {
    const src = '﻿---\r\ntitle: T\r\n---\r\n\r\n正文\r\n';
    const { frontMatter, html } = renderMarkdownToHtml(src);
    expect(frontMatter).toEqual({ title: 'T' });
    expect(html).toContain('正文');
  });
});

describe('parseFrontMatter——frontMatter.ts 独立契约', () => {
  it('body 为剥离后的剩余原文', () => {
    const { frontMatter, body } = parseFrontMatter('---\na: 1\n---\nBODY');
    expect(frontMatter).toEqual({ a: 1 });
    expect(body).toBe('BODY');
  });

  it('文档中间的 --- 不是 front matter 边界', () => {
    const { frontMatter, body } = parseFrontMatter('前言\n---\na: 1\n---\n');
    expect(frontMatter).toBeNull();
    expect(body).toContain('前言');
  });
});

describe('protectLatexDelimiters——LaTeX 定界符前置改写（Task 1b）', () => {
  it('\\(..\\) → $..$、\\[..\\] → $$..$$（markpad markdown_ext 同款语义）', () => {
    expect(protectLatexDelimiters('行内 \\(a^2\\) 与块级 \\[b_2\\]')).toBe('行内 $a^2$ 与块级 $$b_2$$');
  });

  it('围栏码块（``` 与 ~~~）内不转换', () => {
    expect(protectLatexDelimiters('```\n\\(x\\)\n\\[y\\]\n```')).toBe('```\n\\(x\\)\n\\[y\\]\n```');
    expect(protectLatexDelimiters('~~~\n\\(x\\)\n~~~')).toBe('~~~\n\\(x\\)\n~~~');
  });

  it('围栏内外状态互不串扰：围栏后恢复转换', () => {
    expect(protectLatexDelimiters('```\n```\n\\(a\\)')).toBe('```\n```\n$a$');
  });

  it('单反引号行内码内不转换', () => {
    expect(protectLatexDelimiters('前 `\\(x\\)` 后')).toBe('前 `\\(x\\)` 后');
    // 行内码跨行（CommonMark code span 可含换行）：状态跨行持续
    expect(protectLatexDelimiters('`a\n\\(x\\)\nb`')).toBe('`a\n\\(x\\)\nb`');
  });

  it('无定界符与既有 $ 字面量原样不动', () => {
    const src = '价格 $100 与 $200，普通 (括号) 与 [方括号]\n';
    expect(protectLatexDelimiters(src)).toBe(src);
  });

  it('未闭合数学：内容原样回填、开定界符已消耗（markpad 同款）', () => {
    expect(protectLatexDelimiters('未闭 \\(abc')).toBe('未闭 $abc');
    expect(protectLatexDelimiters('未闭 \\[abc')).toBe('未闭 $$abc');
  });

  it('未闭合 \\[ 跨围栏：数学内容流式直出，围栏标记行不被缓冲拼接（保护单测）', () => {
    // 此前数学态字符缓冲至闭合/EOF 回填——字面「\[ not a link」开屏后数十行正文
    // 被搬进缓冲在 EOF 拼成一行，markdown 围栏整段失效（stress-test.md:679 语料
    // 实证：60 个 text 围栏标记行拼接、数十张表并成一行）。修复后内容直出、
    // 结构保序；闭合场景输出与旧行为逐字符一致（$$a\nb$$）。
    const src = '\\[ not a link\n```text\nv = 1\n```\n正文段落\n';
    expect(protectLatexDelimiters(src)).toBe('$$ not a link\n```text\nv = 1\n```\n正文段落\n');
    // 闭合场景：多行块级公式跨行原样（行为与修复前一致）
    expect(protectLatexDelimiters('\\[a\nb\\]\n正文\n')).toBe('$$a\nb$$\n正文\n');
  });

  it('CRLF 输入：围栏内 \\( 保留、围栏外转换（\\r 残留不得卡死闭围栏）', () => {
    expect(protectLatexDelimiters('```\r\n\\(x\\)\r\n```\r\n\\(a\\)')).toBe('```\n\\(x\\)\n```\n$a$');
  });

  it('\\(..\\) 与 $ 字面量混排：改写不破坏 $ 语义', () => {
    expect(protectLatexDelimiters('\\(a\\) 值 $100')).toBe('$a$ 值 $100');
  });
});

describe('renderMarkdownToHtml × protectLatexDelimiters 接线（md.render 之前）', () => {
  it('\\(a^2\\) 经引擎后输出含 $a^2$ 文本（管线 katex 步接力）', () => {
    const { html } = renderMarkdownToHtml('行内 \\(a^2\\) 公式\n');
    expect(html).toContain('$a^2$');
    expect(html).not.toContain('\\(');
  });

  it('\\[..\\] 块级转 $$..$$（双行块形态按转换结果原样交引擎）', () => {
    const { html } = renderMarkdownToHtml('\\[\nb_2\n\\]\n');
    expect(html).toContain('$$');
  });

  it('fence 内 \\(x\\) 保留字面（引擎侧不做转换）', () => {
    const { html } = renderMarkdownToHtml('```\n\\(x\\)\n```\n');
    expect(html).toContain('\\(x\\)');
    expect(html).not.toContain('$x$');
  });

  it('front matter 内不改写（只处理正文）', () => {
    const src = '---\ndesc: \\(x\\)\n---\n\n正文\n';
    const { frontMatter, html } = renderMarkdownToHtml(src);
    expect(frontMatter).toEqual({ desc: '\\(x\\)' });
    expect(html).not.toContain('$x$');
  });
});
