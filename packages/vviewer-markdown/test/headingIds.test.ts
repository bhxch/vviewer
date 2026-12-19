// headingIds.test.ts — assignHeadingIds 第三轮「撞名收口」（重复 DOM id 修复，MD-16 单测）。
//
// 缺陷：作者 raw HTML 标题自带 id 与引擎为 markdown 标题生成的 id 撞名（本地档文档序
// 依赖：作者标题在后时生成侧尚不知其存在；远程档 comrak 看不见 raw HTML 的 id，服务端
// HTML 里就撞名）。修法（packages/vviewer-markdown/src/markdownRenderer.ts 的
// assignHeadingIds 第三轮）：作者/外部显式 id 优先、原样保留，引擎侧让位改名为
// `<原 id>-N`。修法位于共享富化管线 → 本地档与远程档同一函数、同一判别式，双端同步。
//
// 夹具形态（两类输入必须区分，一致性断言才不是同一串的空转）：
// - 本地档：真实本地引擎输出（markdown-it html:true + heading_close 锚规则）→
//   sanitizeHtml → DOMParser，即 renderMarkdownInto 的「净化后解析」段同形。本地
//   markdown 标题必经 engine.ts 的锚规则产 a.anchor[data-heading-content]；裸
//   <h1>A</h1>（无锚、无引擎给 id）不是管线可达形态，本文件不拿它当本地夹具。
// - 远程档：comrak 1.2.0 输出形态（标题预填 id="user-content-…" + aria-label +
//   data-heading-content + class="anchor"；基线逐字见 server/core/src/compute/
//   markdown.rs 的 baseline_heading_id_and_empty_title 与本方案 2026-12-15 实测）。
//   comrak 升级改锚形态时这些模拟串会漂移 → 对应用例会红并提示复核。
//
// 近期回归锚（2026-12-20 评审）：判别式必须限定 el.matches('h1, …, h6')（否则远程
// 包裹 div 被误判为引擎产物）且保持标题内后代选择器（未闭合行内 HTML 标题
// `# A <span>` 的锚落在 span 内，收紧成直接子代会把真实引擎标题误判为作者侧）。
import { describe, expect, it } from 'vitest';
import { createMarkdownEngine } from '@bhxch/vviewer-markdown-engine';
import { sanitizeHtml } from '@bhxch/vviewer-sanitize';
import { assignHeadingIds } from '../src/markdownRenderer';

interface HeadingSnap {
  tag: string;
  id: string;
  /** 标题内 a.anchor 的 href（无锚为 null） */
  href: string | null;
  anchorCount: number;
}

/** 本地档形态：真实本地引擎 → 净化 → 解析（与 renderMarkdownInto 净化后段同形） */
function localDoc(md: string): Document {
  return new DOMParser().parseFromString(sanitizeHtml(createMarkdownEngine().render(md)), 'text/html');
}

/** 远程档形态：comrak 1.2.0 输出串 → 净化 → 解析 */
function remoteDoc(html: string): Document {
  return new DOMParser().parseFromString(sanitizeHtml(html), 'text/html');
}

/** comrak 1.2.0 单标题输出形态（缩进/属性序同 comrak-1.2.0 html.rs 产出） */
function comrakHeading(level: number, id: string, text: string): string {
  return `<h${level} id="${id}">${text}<a href="#${id}" aria-label="Link to heading '${text}'" data-heading-content="${text}" class="anchor"></a></h${level}>`;
}

/** 作者 raw HTML 标题（自带显式 id，无引擎自产锚） */
const AUTHOR_H2_A = '<h2 id="user-content-a">A</h2>';

function snap(doc: Document): HeadingSnap[] {
  return Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) => {
    const anchors = h.querySelectorAll('a.anchor');
    return {
      tag: h.tagName,
      id: h.id,
      href: anchors[0]?.getAttribute('href') ?? null,
      anchorCount: anchors.length
    };
  });
}

function idsWithTags(doc: Document): Array<[string, string]> {
  return Array.from(doc.querySelectorAll('[id]')).map((e) => [e.tagName, e.id]);
}

function allIds(doc: Document): string[] {
  return Array.from(doc.querySelectorAll('[id]')).map((e) => e.id);
}

function duplicateIds(doc: Document): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of allIds(doc)) {
    if (seen.has(id)) dup.add(id);
    seen.add(id);
  }
  return [...dup];
}

describe('assignHeadingIds——作者 raw HTML 标题 id 与生成 id 撞名收口（MD-16 单测）', () => {
  it('本地档·作者在后：生成侧让位（user-content-a-1），作者 id 原样保留，无重复 id', () => {
    const doc = localDoc('# A\n\n<h2 id="user-content-a">A</h2>\n');
    // 正向在场（防空断言）：h1/h2 各 1，h1 带本地引擎自产锚，h2 为作者显式 id
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelectorAll('h2')).toHaveLength(1);
    expect(doc.querySelector('h1 a.anchor[data-heading-content]')).not.toBeNull();
    expect(doc.querySelector('h2')?.id).toBe('user-content-a');
    assignHeadingIds(doc);
    // 翻红映射（本地作者在后）：删第三轮 → H1/H2 同为 user-content-a（重复 id）
    expect(snap(doc)).toEqual([
      { tag: 'H1', id: 'user-content-a-1', href: '#user-content-a-1', anchorCount: 1 },
      { tag: 'H2', id: 'user-content-a', href: null, anchorCount: 0 }
    ]);
    expect(duplicateIds(doc)).toEqual([]);
  });

  it('本地档·作者在前：id 序列不回退（H2#user-content-a / H1#user-content-a-1）（非回归守卫）', () => {
    const doc = localDoc('<h2 id="user-content-a">A</h2>\n\n# A\n');
    expect(doc.querySelectorAll('h1, h2')).toHaveLength(2);
    expect(doc.querySelector('h1 a.anchor[data-heading-content]')).not.toBeNull();
    // 改前已绿（第二轮 used 已含先到的作者 id）：打红=第三轮误改已避让的生成 id
    assignHeadingIds(doc);
    expect(snap(doc)).toEqual([
      { tag: 'H2', id: 'user-content-a', href: null, anchorCount: 0 },
      { tag: 'H1', id: 'user-content-a-1', href: '#user-content-a-1', anchorCount: 1 }
    ]);
    expect(duplicateIds(doc)).toEqual([]);
  });

  it('远程档（comrak 1.2.0 预填 id）·作者在后：H1 让位改名，无重复，锚 href 收口', () => {
    const doc = remoteDoc(`${comrakHeading(1, 'user-content-a', 'A')}\n${AUTHOR_H2_A}\n`);
    expect(doc.querySelectorAll('h1, h2')).toHaveLength(2);
    expect(doc.querySelector('h1 a.anchor[data-heading-content]')).not.toBeNull();
    // 翻红映射（远程作者在后）：改前服务端已产两个 user-content-a；删第三轮即红
    assignHeadingIds(doc);
    expect(snap(doc)).toEqual([
      { tag: 'H1', id: 'user-content-a-1', href: '#user-content-a-1', anchorCount: 1 },
      { tag: 'H2', id: 'user-content-a', href: null, anchorCount: 0 }
    ]);
    expect(duplicateIds(doc)).toEqual([]);
  });

  it('远程档（comrak 1.2.0 预填 id）·作者在前：H1 让位改名，无重复，锚 href 收口', () => {
    const doc = remoteDoc(`${AUTHOR_H2_A}\n${comrakHeading(1, 'user-content-a', 'A')}\n`);
    expect(doc.querySelectorAll('h1, h2')).toHaveLength(2);
    expect(doc.querySelector('h1 a.anchor[data-heading-content]')).not.toBeNull();
    // 翻红映射（远程作者在前）：与文档序无关，改前即重复；删第三轮即红
    assignHeadingIds(doc);
    expect(snap(doc)).toEqual([
      { tag: 'H2', id: 'user-content-a', href: null, anchorCount: 0 },
      { tag: 'H1', id: 'user-content-a-1', href: '#user-content-a-1', anchorCount: 1 }
    ]);
    expect(duplicateIds(doc)).toEqual([]);
  });

  it('两同名标题 + 作者 id：本地/远程逐字一致（user-content-a-2 / user-content-a / user-content-a-1）', () => {
    const local = localDoc('# A\n\n<h2 id="user-content-a">A</h2>\n\n# A\n');
    const remote = remoteDoc(
      `${comrakHeading(1, 'user-content-a', 'A')}\n${AUTHOR_H2_A}\n${comrakHeading(1, 'user-content-a-1', 'A')}\n`
    );
    expect(local.querySelectorAll('h1, h2')).toHaveLength(3);
    expect(remote.querySelectorAll('h1, h2')).toHaveLength(3);
    assignHeadingIds(local);
    assignHeadingIds(remote);
    const expected = [
      { tag: 'H1', id: 'user-content-a-2', href: '#user-content-a-2', anchorCount: 1 },
      { tag: 'H2', id: 'user-content-a', href: null, anchorCount: 0 },
      { tag: 'H1', id: 'user-content-a-1', href: '#user-content-a-1', anchorCount: 1 }
    ];
    expect(snap(local)).toEqual(expected);
    expect(snap(remote)).toEqual(expected);
    expect(duplicateIds(local)).toEqual([]);
    expect(duplicateIds(remote)).toEqual([]);
  });

  it('无 id 的 raw HTML 标题获生成 id 后与作者显式 id 撞名：作者在后归一 foo-1/foo；作者在前不回退', () => {
    // 作者在后：改前两个 h2 同为 user-content-foo（删第三轮即红）
    const back = localDoc('<h2>Foo</h2>\n\n<h2 id="user-content-foo">Bar</h2>\n');
    expect(back.querySelectorAll('h2')).toHaveLength(2);
    expect(back.querySelector('h2 a.anchor')).toBeNull(); // raw HTML 标题无引擎自产锚
    assignHeadingIds(back);
    expect(idsWithTags(back)).toEqual([
      ['H2', 'user-content-foo-1'],
      ['H2', 'user-content-foo']
    ]);
    expect(duplicateIds(back)).toEqual([]);

    // 作者在前：改前已绿（第二轮 used 已含先到的作者 id）→ 非回归守卫
    const front = localDoc('<h2 id="user-content-foo">Bar</h2>\n\n<h2>Foo</h2>\n');
    expect(front.querySelectorAll('h2')).toHaveLength(2);
    assignHeadingIds(front);
    expect(idsWithTags(front)).toEqual([
      ['H2', 'user-content-foo'],
      ['H2', 'user-content-foo-1']
    ]);
    expect(duplicateIds(front)).toEqual([]);
  });

  it('无 id 的 markdown 标题（本地生成 / 远程 comrak 预填）与作者显式 id 撞名：两序两端同一形态', () => {
    // 作者在后
    const backLocal = localDoc('# Foo\n\n<h2 id="user-content-foo">Bar</h2>\n');
    const backRemote = remoteDoc(
      `${comrakHeading(1, 'user-content-foo', 'Foo')}\n<h2 id="user-content-foo">Bar</h2>\n`
    );
    expect(backLocal.querySelectorAll('h1, h2')).toHaveLength(2);
    expect(backRemote.querySelectorAll('h1, h2')).toHaveLength(2);
    assignHeadingIds(backLocal);
    assignHeadingIds(backRemote);
    const backExpected = [
      { tag: 'H1', id: 'user-content-foo-1', href: '#user-content-foo-1', anchorCount: 1 },
      { tag: 'H2', id: 'user-content-foo', href: null, anchorCount: 0 }
    ];
    expect(snap(backLocal)).toEqual(backExpected);
    expect(snap(backRemote)).toEqual(backExpected);
    expect(duplicateIds(backLocal)).toEqual([]);
    expect(duplicateIds(backRemote)).toEqual([]);

    // 作者在前
    const frontLocal = localDoc('<h2 id="user-content-foo">Bar</h2>\n\n# Foo\n');
    const frontRemote = remoteDoc(
      `<h2 id="user-content-foo">Bar</h2>\n${comrakHeading(1, 'user-content-foo', 'Foo')}\n`
    );
    expect(frontLocal.querySelectorAll('h1, h2')).toHaveLength(2);
    expect(frontRemote.querySelectorAll('h1, h2')).toHaveLength(2);
    assignHeadingIds(frontLocal);
    assignHeadingIds(frontRemote);
    const frontExpected = [
      { tag: 'H2', id: 'user-content-foo', href: null, anchorCount: 0 },
      { tag: 'H1', id: 'user-content-foo-1', href: '#user-content-foo-1', anchorCount: 1 }
    ];
    expect(snap(frontLocal)).toEqual(frontExpected);
    expect(snap(frontRemote)).toEqual(frontExpected);
    expect(duplicateIds(frontLocal)).toEqual([]);
    expect(duplicateIds(frontRemote)).toEqual([]);
  });

  it('非标题元素 id 仍被避让（本地改前已绿=非回归守卫；远程预填 id 由第三轮让位）', () => {
    const local = localDoc('<div id="user-content-a">x</div>\n\n# A\n');
    expect(local.querySelector('div')?.id).toBe('user-content-a');
    expect(local.querySelector('h1 a.anchor[data-heading-content]')).not.toBeNull();
    // 改前已绿：第一轮「只收非标题元素 id」把 div 的 id 收进 used；打红=第一轮语义被改坏
    assignHeadingIds(local);
    expect(idsWithTags(local)).toEqual([
      ['DIV', 'user-content-a'],
      ['H1', 'user-content-a-1']
    ]);
    expect(local.querySelector('h1 a.anchor')?.getAttribute('href')).toBe('#user-content-a-1');
    expect(duplicateIds(local)).toEqual([]);

    const remote = remoteDoc(
      `<div id="user-content-a">x</div>\n${comrakHeading(1, 'user-content-a', 'A')}\n`
    );
    expect(remote.querySelector('div')?.id).toBe('user-content-a');
    // 改前重复（远程保留分支不避让）→ 删第三轮即红
    assignHeadingIds(remote);
    expect(idsWithTags(remote)).toEqual([
      ['DIV', 'user-content-a'],
      ['H1', 'user-content-a-1']
    ]);
    expect(remote.querySelector('h1 a.anchor')?.getAttribute('href')).toBe('#user-content-a-1');
    expect(duplicateIds(remote)).toEqual([]);
  });

  it('本地包裹容器（raw HTML div + 空行 + markdown 标题）：第一轮避让已覆盖（非回归守卫）', () => {
    const doc = localDoc('<div id="user-content-a">\n\n# A\n\n</div>\n');
    // 正向：h1 落在 div 内且带引擎锚
    expect(doc.querySelector('div h1')).not.toBeNull();
    expect(doc.querySelector('div h1 a.anchor[data-heading-content]')).not.toBeNull();
    assignHeadingIds(doc);
    expect(doc.querySelector('div')?.id).toBe('user-content-a');
    expect(doc.querySelector('h1')?.id).toBe('user-content-a-1');
    expect(duplicateIds(doc)).toEqual([]);
  });

  it('远程包裹容器（div#id 内含引擎 h1#同名）：判别式限定 h1-h6 自身，容器不被误判为引擎产物', () => {
    const doc = remoteDoc(`<div id="user-content-a">${comrakHeading(1, 'user-content-a', 'A')}</div>`);
    // 反例前提：容器后代确有引擎锚（querySelector 后代搜索会命中它）
    expect(doc.querySelector('div a.anchor[data-heading-content]')).not.toBeNull();
    // 翻红映射：删第三轮 → 重复；判别式漏 matches(HEADING_SELECTOR) → div 被当引擎产物
    // → h1 不改名 → 仍重复
    assignHeadingIds(doc);
    expect(doc.querySelector('div')?.id).toBe('user-content-a');
    expect(doc.querySelector('h1')?.id).toBe('user-content-a-1');
    expect(doc.querySelector('h1 a.anchor')?.getAttribute('href')).toBe('#user-content-a-1');
    expect(duplicateIds(doc)).toEqual([]);
  });

  it('未闭合行内 HTML 标题（锚落在 span 内）：后代判别仍认作引擎标题，不收紧为直接子代', () => {
    // 远程形态：comrak 预填 id；未闭合 <span> 使锚在 DOM 中成为 span 的后代（非 h1 直接子代）
    const remote = remoteDoc(
      '<h1 id="user-content-a-">A <span><a href="#user-content-a-" aria-label="Link to heading \'A \'" data-heading-content="A " class="anchor"></a></span></h1>\n' +
        '<h2 id="user-content-a-">A</h2>\n'
    );
    const anchor = remote.querySelector('h1 a.anchor[data-heading-content]');
    expect(anchor).not.toBeNull();
    expect(anchor?.parentElement?.tagName).toBe('SPAN'); // 判别式必须保持后代选择器
    assignHeadingIds(remote);
    expect(remote.querySelector('h1')?.id).toBe('user-content-a--1');
    expect(anchor?.getAttribute('href')).toBe('#user-content-a--1');
    expect(remote.querySelector('h2')?.id).toBe('user-content-a-');
    expect(duplicateIds(remote)).toEqual([]);

    // 本地形态同判（generated 集先认引擎侧，非回归守卫）
    const local = localDoc('# A <span>\n\n<h2 id="user-content-a-">A</h2>\n');
    expect(local.querySelector('h1 a.anchor[data-heading-content]')).not.toBeNull();
    assignHeadingIds(local);
    expect(local.querySelector('h1')?.id).toBe('user-content-a--1');
    expect(local.querySelector('h2')?.id).toBe('user-content-a-');
    expect(duplicateIds(local)).toEqual([]);
  });

  it('作者 raw HTML 标题自带 class="anchor" 但无 data-heading-content：仍按作者侧保留原 id', () => {
    const doc = remoteDoc(
      `${comrakHeading(1, 'user-content-a', 'A')}\n<h2 id="user-content-a">B<a href="#b" class="anchor"></a></h2>\n`
    );
    // 正向：作者锚在场，但判别属性 data-heading-content 缺席
    expect(doc.querySelectorAll('h2 a.anchor')).toHaveLength(1);
    expect(doc.querySelector('h2 a.anchor[data-heading-content]')).toBeNull();
    // 判别式若只认 a.anchor（不带 data-heading-content）→ 作者 h2 被当引擎侧改名
    assignHeadingIds(doc);
    expect(doc.querySelector('h1')?.id).toBe('user-content-a-1');
    expect(doc.querySelector('h2')?.id).toBe('user-content-a');
    expect(duplicateIds(doc)).toEqual([]);
  });

  it('无作者 id 时既有 id 序列逐字不变（本地/远程）——第三轮不误伤无撞名标题', () => {
    const local = localDoc('# A\n\n## A\n\n# A\n');
    const remote = remoteDoc(
      [
        comrakHeading(1, 'user-content-a', 'A'),
        comrakHeading(2, 'user-content-a-1', 'A'),
        comrakHeading(1, 'user-content-a-2', 'A')
      ].join('\n')
    );
    expect(local.querySelectorAll('h1, h2')).toHaveLength(3);
    expect(remote.querySelectorAll('h1, h2')).toHaveLength(3);
    assignHeadingIds(local);
    assignHeadingIds(remote);
    const expected = [
      { tag: 'H1', id: 'user-content-a', href: '#user-content-a', anchorCount: 1 },
      { tag: 'H2', id: 'user-content-a-1', href: '#user-content-a-1', anchorCount: 1 },
      { tag: 'H1', id: 'user-content-a-2', href: '#user-content-a-2', anchorCount: 1 }
    ];
    expect(snap(local)).toEqual(expected);
    expect(snap(remote)).toEqual(expected);
    expect(duplicateIds(local)).toEqual([]);
    expect(duplicateIds(remote)).toEqual([]);
  });

  it('幂等：二次调用 id 与 a.anchor href 均不变（本地/远程撞名场景）', () => {
    const docs = [
      localDoc('# A\n\n<h2 id="user-content-a">A</h2>\n'),
      localDoc('<h2 id="user-content-a">A</h2>\n\n# A\n'),
      localDoc('# A\n\n<h2 id="user-content-a">A</h2>\n\n# A\n'),
      remoteDoc(`${comrakHeading(1, 'user-content-a', 'A')}\n${AUTHOR_H2_A}\n`),
      remoteDoc(`${AUTHOR_H2_A}\n${comrakHeading(1, 'user-content-a', 'A')}\n`),
      remoteDoc(`<div id="user-content-a">${comrakHeading(1, 'user-content-a', 'A')}</div>`)
    ];
    for (const doc of docs) {
      expect(doc.querySelectorAll('h1, h2').length).toBeGreaterThan(0); // 正向：非空面
      assignHeadingIds(doc);
      const first = { headings: snap(doc), ids: idsWithTags(doc) };
      assignHeadingIds(doc);
      expect({ headings: snap(doc), ids: idsWithTags(doc) }).toEqual(first);
      expect(duplicateIds(doc)).toEqual([]);
    }
  });

  it('双端一致性：同一逻辑文档的本地引擎形态与 comrak 1.2.0 形态结果逐字一致', () => {
    const cases: Array<{ name: string; local: Document; remote: Document }> = [
      {
        name: '作者在后',
        local: localDoc('# A\n\n<h2 id="user-content-a">A</h2>\n'),
        remote: remoteDoc(`${comrakHeading(1, 'user-content-a', 'A')}\n${AUTHOR_H2_A}\n`)
      },
      {
        name: '作者在前',
        local: localDoc('<h2 id="user-content-a">A</h2>\n\n# A\n'),
        remote: remoteDoc(`${AUTHOR_H2_A}\n${comrakHeading(1, 'user-content-a', 'A')}\n`)
      },
      {
        name: '两同名+作者',
        local: localDoc('# A\n\n<h2 id="user-content-a">A</h2>\n\n# A\n'),
        remote: remoteDoc(
          `${comrakHeading(1, 'user-content-a', 'A')}\n${AUTHOR_H2_A}\n${comrakHeading(1, 'user-content-a-1', 'A')}\n`
        )
      },
      {
        name: '无 id 标题+作者在后',
        local: localDoc('# Foo\n\n<h2 id="user-content-foo">Bar</h2>\n'),
        remote: remoteDoc(
          `${comrakHeading(1, 'user-content-foo', 'Foo')}\n<h2 id="user-content-foo">Bar</h2>\n`
        )
      },
      {
        name: '非标题元素 id',
        local: localDoc('<div id="user-content-a">x</div>\n\n# A\n'),
        remote: remoteDoc(
          `<div id="user-content-a">x</div>\n${comrakHeading(1, 'user-content-a', 'A')}\n`
        )
      },
      {
        name: '无作者 id 回归',
        local: localDoc('# A\n\n## A\n\n# A\n'),
        remote: remoteDoc(
          [
            comrakHeading(1, 'user-content-a', 'A'),
            comrakHeading(2, 'user-content-a-1', 'A'),
            comrakHeading(1, 'user-content-a-2', 'A')
          ].join('\n')
        )
      }
    ];
    const tagSeq = (d: Document): string[] =>
      Array.from(d.querySelectorAll('h1, h2, h3, h4, h5, h6, div')).map((e) => e.tagName);
    for (const c of cases) {
      // 正向：两端元素面非空且同形（一致性断言不是面为空时的空转）
      expect(tagSeq(c.local), c.name).not.toEqual([]);
      expect(tagSeq(c.local), c.name).toEqual(tagSeq(c.remote));
      assignHeadingIds(c.local);
      assignHeadingIds(c.remote);
      expect(snap(c.local), c.name).toEqual(snap(c.remote));
      expect(idsWithTags(c.local), c.name).toEqual(idsWithTags(c.remote));
      expect(duplicateIds(c.local), c.name).toEqual([]);
    }
  });
});
