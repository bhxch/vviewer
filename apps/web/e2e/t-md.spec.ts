import { menuConnectServer } from './tabbar-menu';
import { readFileSync } from 'node:fs';
import { accessSync, constants as fsConstants, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { injectDir, openTreeFile } from './b-markdown-html-docs-helpers';
import { SERVER_BIN, SERVER_BIN_INFO } from './e2eServerBin';
import { assertPortFree, stopServer, waitHealthy } from './serverHarness';
import { setComputePolicy } from './settings-center';

/**
 * t-md.spec.ts — markdown-html-docs 域缺口补齐（t- 前缀标记本轮新增，不改既有文件）。
 * 缺口来源：docs/e2e/markdown-html-docs.md 第 2 节场景期望 vs 既有套件断言强度盘点
 * （MD-01/MD-10/MD-12 无以编号开头的用例，或断言弱于场景期望）：
 * - MD-01 删除线 del 元素断言缺位（既有载体 samples/m3/demo.md 无 ~~ 内容），
 *   补自建含删除线样例 + checkbox「均为 disabled」逐个断言 + 无错误卡片；
 *   首轮执行分诊：表格/checkbox/无错误卡片达标，删除线判据属产品缺陷独立为
 *   MD-01/2（当时落 fixme，2026-10-17 已修复转正——CAND-md-F1：本地 markdown-it 15 出 <s> 与远程
 *   comrak <del> 双引擎不一致，违反场景文档 §2 判据，断言不放宽）；
 * - MD-10 落编号用例：sandbox 形态/脚本不执行/行内样式保留/双视图切换
 *   （m3.spec.ts 旧用例无编号且未断言行内样式保留）；
 * - MD-12 拆两个子场景：源码视图搜索（计数 n/N 推进 + 当前命中行级高亮）与
 *   渲染视图搜索恒空——后者为设计行为（packages/vviewer-render-text/src/html.ts:186，
 *   渲染视图是沙箱 iframe 不做跨文档搜索，search 恒返回 []）。
 * 注入通道复用 b-markdown-html-docs-helpers.ts（__vvOpenDirImpl，与既有套件同口径）；
 * 选择器出处：.vv-code-line[data-line] 与 vv-search-hit-line(-active)（render-text/src/code.ts
 * fillRows/applyHitClass）、mark.vv-search-hit（code.ts overlaySearchHits）、
 * .vv-search-count「无结果」形态（apps/web/src/lib/SearchPanel.svelte）、
 * .vv-error-card 统一错误卡（apps/web/src/app.css）、/ 快捷键 window 级
 * 非输入焦点即开（apps/web/src/lib/ViewerPane.svelte）。
 */

const m3Samples = fileURLToPath(new URL('../../../samples/m3', import.meta.url));
/** MD-10 载体：与场景前置一致（数据集含 samples/m3/page.html），同 m3.spec.ts 读法 */
const PAGE_HTML = readFileSync(`${m3Samples}/page.html`, 'utf-8');

/** MD-12 载体：标签计数可控的自建样例——'section' 共 6 次，分布 3 行（开/闭各 1） */
const MD12_HTML = [
  '<!DOCTYPE html>',
  '<html>',
  '<head><title>MD-12 搜索样例</title></head>',
  '<body>',
  '<section id="a">第一段正文</section>',
  '<p>中间普通段落，不含目标标签。</p>',
  '<section id="b">第二段正文</section>',
  '<section id="c">第三段正文</section>',
  '</body>',
  '</html>',
  ''
].join('\n');

test('MD-01: GFM 表格渲染为 HTML 表格，任务列表 checkbox 均禁用，无错误卡片', async ({
  page
}) => {
  test.setTimeout(60_000);
  const content = [
    '| 特性 | 状态 |',
    '| ---- | ---- |',
    '| GFM 表格 | 渲染正常 |',
    '| 对齐样式 | 默认左对齐 |',
    '',
    '- [x] 已完成事项',
    '- [ ] 待办事项',
    ''
  ].join('\n');
  await injectDir(page, [{ name: 'md01.md', content }]);
  await openTreeFile(page, 'md01.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });

  // 表格渲染为 HTML 表格（表头 + 2 数据行）
  await expect(md.locator('table')).toBeVisible();
  await expect(md.locator('table tr')).toHaveCount(3);

  // 任务列表：2 个 checkbox 且均为 disabled（逐个断言——既有 m3 用例只断首个）
  const boxes = md.locator('li.task-list-item input[type="checkbox"]');
  await expect(boxes).toHaveCount(2);
  await expect(boxes.nth(0)).toBeDisabled();
  await expect(boxes.nth(1)).toBeDisabled();

  // 无错误卡片（.vv-error-card 为渲染失败/超限降级统一卡结构，app.css:88）
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('MD-01/2 [CAND-md-F1]: 删除线文本渲染为 del 元素（GFM strikethrough）', async ({
  page
}) => {
  // CAND-md-F1（产品缺陷，2026-10-10 分诊转 fixme，断言不放宽）：
  // 本地 markdown-it 15.0.2（packages/vviewer-render-text/package.json:13）把 ~~x~~ 渲染为
  // <s> 而非 <del>（markdown-it v13 起 strikethrough 默认标签 del→s；本仓库 node
  // 实测 renderMarkdownToHtml 同配置输出 <s>删除线文本</s>，e2e 实测 .vv-markdown
  // 内 del 0 个），违反场景文档 §2 MD-01 判据「删除线文本渲染为 del 元素（视觉删除线）」。
  // 且与远程 comrak 路径双引擎不一致：comrak 开 ext.strikethrough 出 <del>
  // （server/src/compute/markdown.rs:19；tests/compute_markdown.rs:127 断言
  // <del>gone</del>）——同文档双引擎标签不一致正是 engine.ts:1-3 注释里 footnote
  // 补齐时的同款缺陷类。修复方向：本地引擎 renderer rule 把 strikethrough_open/close
  // 输出 del，与 comrak/GFM（cmark-gfm 参考实现）对齐；修复后本用例转正回 test。
  // 注：demo.md 历史从未含 ~~ 内容（git log -S'~~' 零命中），源报告「del 渲染」
  // 证据对本子判据属空转，场景文档第 4 节允许自造元素复测。
  // 【2026-10-17 清偿转正】修复已随 Wave 1 CMP-05/BUG-67 落地
  // （commit 8bbaad8：engine.ts renderer rules s_open/s_close 覆写输出 <del>，
  // 与 comrak/GFM 对齐；单测 markdownEngine.test.ts '删除线渲染为 <del>'）。
  // 本用例与下方 'BUG-66 [探索]' 同缺陷同判据，两用例一并转正。
  test.setTimeout(60_000);
  const content = ['正文含 ~~删除线文本~~ 与正常文本。', ''].join('\n');
  await injectDir(page, [{ name: 'md01-del.md', content }]);
  await openTreeFile(page, 'md01-del.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });

  // 删除线文本渲染为 del 元素（场景判据原强度，不放宽为 s/del 双收）
  await expect(md.locator('del')).toHaveCount(1);
  await expect(md.locator('del')).toHaveText('删除线文本');

  // 渲染不崩（无错误卡片）
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('MD-10: HTML 沙箱——sandbox 无 allow-scripts、内联脚本不执行、行内样式保留、双视图切换', async ({
  page
}) => {
  test.setTimeout(60_000);
  await injectDir(page, [{ name: 'page.html', content: PAGE_HTML }]);
  await openTreeFile(page, 'page.html');
  const frame = page.locator('.vv-html-frame');
  await expect(frame).toBeVisible({ timeout: 20_000 });

  // sandbox 只含 allow-same-origin（偏差 #1 已裁决形态），绝无 allow-scripts
  expect(await frame.getAttribute('sandbox')).toBe('allow-same-origin');
  expect((await frame.getAttribute('sandbox'))!.split(/\s+/)).not.toContain('allow-scripts');

  // 内联脚本不执行双证据：净化剥除 <script> 标签 + 沙箱封死执行面
  // （page.html 原文含 window.__executed = true，渲染视图必须无执行痕迹）
  const srcdoc = await frame.getAttribute('srcdoc');
  expect(srcdoc).not.toContain('<script');
  const executed = await page.evaluate(() => {
    const f = document.querySelector('.vv-html-frame') as HTMLIFrameElement;
    const win = f.contentWindow as unknown as { __executed?: boolean; document: Document } | null;
    if (!win) return 'no-window';
    return Boolean(win.__executed) || win.document.body.hasAttribute('data-script-ran');
  });
  expect(executed).toBe(false);

  // 行内样式保留（场景期望；m3.spec 旧用例未断言——page.html 含 <p style="color: crimson;">）
  const styledParas = await page.evaluate(() => {
    const f = document.querySelector('.vv-html-frame') as HTMLIFrameElement;
    return f.contentDocument?.querySelectorAll('p[style]').length ?? -1;
  });
  expect(styledParas).toBeGreaterThanOrEqual(1);

  // 源码视图：原始文本（未经净化）经 code 渲染链展示；切回渲染视图 iframe 回归
  await page.locator('.vv-html-btn-source').click();
  const pre = page.locator('.vv-code-pre');
  await expect(pre).toBeVisible();
  await expect(pre).toContainText('__executed');
  await page.locator('.vv-html-btn-rendered').click();
  await expect(frame).toBeVisible();
});

test('MD-12/源码视图: / 搜索标签名计数正确（1/6→2/6）且当前命中行级高亮', async ({ page }) => {
  test.setTimeout(60_000);
  await injectDir(page, [{ name: 'md12.html', content: MD12_HTML }]);
  await openTreeFile(page, 'md12.html');

  // 切「源码」视图（renderCode 渲染链，html.ts:149-152）
  await page.locator('.vv-html-btn-source').click();
  await expect(page.locator('.vv-code-pre')).toBeVisible();

  // 树行/按钮持焦（非输入框）→ / 打开搜索面板（ViewerPane window 级快捷键）
  await page.keyboard.press('/');
  await expect(page.locator('.vv-search-panel')).toBeVisible();
  await expect(page.locator('.vv-search-input')).toBeFocused();
  await page.keyboard.insertText('section');

  // 命中计数：'section' 在 3 行内开/闭标签各 1 次 → 6 命中，首命中自动跳转 current=1
  await expect(page.locator('.vv-search-count')).toHaveText('1/6', { timeout: 5_000 });
  // 词级 mark 数 = 命中总数（code.ts fillRows → overlaySearchHits）
  await expect(page.locator('mark.vv-search-hit')).toHaveCount(6);
  // 全部命中行有行级背景（code.ts:650 hits !== undefined → vv-search-hit-line；小文件全可视）
  await expect(page.locator('.vv-code-line.vv-search-hit-line')).toHaveCount(3);

  // Enter 推进：current 2/6，当前命中（行 4 的闭标签）叠 active 行级高亮
  // （code.ts:607/651，1.5s 后消退——紧随计数断言即时断言）
  await page.keyboard.press('Enter');
  await expect(page.locator('.vv-search-count')).toHaveText('2/6');
  await expect(page.locator('.vv-code-line[data-line="4"].vv-search-hit-line-active')).toHaveCount(1);
});

test('MD-12/渲染视图: 重复搜索恒无结果（沙箱 iframe 不做跨文档搜索，设计行为）', async ({
  page
}) => {
  test.setTimeout(60_000);
  await injectDir(page, [{ name: 'md12.html', content: MD12_HTML }]);
  await openTreeFile(page, 'md12.html');

  // 渲染视图（默认）：instance.search 恒返回 []（html.ts:186）→ 计数「无结果」（SearchPanel:159-160）
  await page.keyboard.press('/');
  await expect(page.locator('.vv-search-panel')).toBeVisible();
  await expect(page.locator('.vv-search-input')).toBeFocused();
  await page.keyboard.insertText('section');
  await expect(page.locator('.vv-search-count')).toHaveText('无结果', { timeout: 5_000 });
  await expect(page.locator('mark.vv-search-hit')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-search-panel')).toHaveCount(0);

  // 对照：同 query 在源码视图有结果（证明非内容无可搜文本，而是视图语义差异）
  await page.locator('.vv-html-btn-source').click();
  await expect(page.locator('.vv-code-pre')).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.locator('.vv-search-input')).toBeFocused();
  await page.keyboard.insertText('section');
  await expect(page.locator('.vv-search-count')).toHaveText('1/6', { timeout: 5_000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-search-panel')).toHaveCount(0);

  // 切回渲染视图重复搜索：仍恒无结果，查看器不崩（场景步骤 3 的报告 low 瑕疵实为设计行为）
  await page.locator('.vv-html-btn-rendered').click();
  await expect(page.locator('.vv-html-frame')).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.locator('.vv-search-input')).toBeFocused();
  await page.keyboard.insertText('section');
  await expect(page.locator('.vv-search-count')).toHaveText('无结果', { timeout: 5_000 });
  await expect(page.locator('mark.vv-search-hit')).toHaveCount(0);
  await expect(page.locator('.vv-viewer-host')).toBeVisible();
});

test('MD-14: 本地管线 h1-h6 标题 id 全覆盖——同名组计数与远程一致 + 锚 href 自一致 + id 唯一 + 无死链', async ({
  page
}) => {
  // MD-14（2026-12-13 补测批，plan docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md
  // §2.2 簇 4 候选裁决表）：标题 id 覆盖到 h1-h6 的**浏览器面**守卫。
  // 缺口：6552e6a 把 assignHeadingIds 的 id 覆盖从 h1-h4 扩到 h1-h6（修本地 h5/h6 死链与
  // 双引擎计序分叉），此前只在 apps/web/e2e-server/t-cmp.spec.ts 的 D8 双引擎对拍里被守住，
  // 而该文件需 --compute 同源实例 + release 二进制（CI 只产 debug → 该对拍在 CI 实际
  // 从未执行）→ **把 assignHeadingIds 退回 h1-h4，apps/web/e2e 主套件仍全绿**
  // （h5/h6 此前无任何黑盒断言）。
  // 契约（packages/vviewer-markdown/src/markdownRenderer.ts）：
  //  - assignHeadingIds(:341) 的 id 覆盖范围必须是 h1-h6（:344 避让集 + :347 计序集合），
  //    且其计序集合须与引擎侧同为 h1-h6（engine.ts:117 installHeadingAnchors 按 heading_close
  //    对 h1-h6 一视同仁计序）——两端集合不一致则同名标题的 id 序列分叉（6552e6a 根因②）；
  //  - 标题内引擎自产锚（a.anchor）的 href 被收口为最终 id（:365-369，自一致由构造保证）；
  //  - remapHeadingHashLinks(:380) 把作者页内链接 [x](#slug) 的 hash 映射到 user-content- 命名空间。
  // 断言面（纯客户端、零 server 依赖、零外网；chromium/mobile 双 project）：
  //  ① h1~h6 每级标题元素在场（防空断言：标题没渲染出来则后续断言恒真）；
  //  ② 7 个标题逐个有非空 id 且全在 user-content- 命名空间（h5/h6 退化为无 id 即红）；
  //  ③ id 序列逐字锚定——同名组按 comrak Anchorizer 同款序列（首现无后缀、重名 -1 起、
  //    跨 h1-h6 统一计序），即本地与远程逐字一致（远程侧由 e2e-server 的 D8 对拍守住）；
  //  ④ 每个标题内 a.anchor 的 href === '#' + 该标题 id（自一致）；
  //  ⑤ 7 个标题 id 互不重复（防重复 DOM id）；
  //  ⑥ 页内锚零死链 + 作者页内锚点击后落点进入滚动容器可视带（可达）。
  test.setTimeout(60_000);
  // 夹具：h1~h6 每级一个标题 + 一组同名标题（h2「同名标题」/ h5「同名标题」/ h2「同名标题」）。
  // h5 刻意夹在两个同名 h2 之间——同名组计序集合若退回 h1-h4，第三个标题的 id 会拿到
  // -1 而非 -2（与远程 comrak 分叉），故此面是「同名组计数与远程一致」的核心可证伪点。
  // 60 段填充顶在 h5 与 h6 之间：把锚点落点（h6）顶出滚动容器可视带，点击页内锚后可观测滚到位。
  const filler = Array.from({ length: 60 }, (_, i) => `填充段落 ${i + 1}，用于把落点标题顶出可视带。`);
  const content = [
    '# 一级标题',
    '',
    '跳转：[到六级标题](#六级标题)。',
    '',
    '## 同名标题',
    '',
    '### 三级标题',
    '',
    '#### 四级标题',
    '',
    '##### 同名标题',
    '',
    ...filler,
    '',
    '###### 六级标题',
    '',
    '## 同名标题',
    ''
  ].join('\n');
  await injectDir(page, [{ name: 'md14-heading-ids.md', content }]);
  await openTreeFile(page, 'md14-heading-ids.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });

  // ① 正向在场（防空断言基线）：h1~h6 每级都有标题元素——h2 为 2 个是夹具设计（同名组是
  //    去重计数的主体），其余各级各 1 个，合计 7 个标题。
  await expect(md.locator('h1')).toHaveCount(1);
  await expect(md.locator('h2')).toHaveCount(2);
  await expect(md.locator('h3')).toHaveCount(1);
  await expect(md.locator('h4')).toHaveCount(1);
  await expect(md.locator('h5')).toHaveCount(1);
  await expect(md.locator('h6')).toHaveCount(1);
  await expect(md.locator('h1, h2, h3, h4, h5, h6')).toHaveCount(7);

  const snapshot = await page.evaluate(() => {
    const md = document.querySelector('.vv-markdown')!;
    const headings = Array.from(md.querySelectorAll('h1, h2, h3, h4, h5, h6'));
    const rows = headings.map((h) => {
      const anchor = h.querySelector('a.anchor');
      return {
        level: h.tagName.toLowerCase(),
        text: (h.textContent ?? '').trim(),
        id: h.id,
        anchorCount: h.querySelectorAll('a.anchor').length,
        anchorHref: anchor?.getAttribute('href') ?? null
      };
    });
    const inPageAnchors = Array.from(md.querySelectorAll('a[href^="#"]'));
    const dead: string[] = [];
    for (const a of inPageAnchors) {
      const raw = a.getAttribute('href') ?? '';
      let frag = raw.slice(1);
      try {
        frag = decodeURIComponent(frag);
      } catch {
        // 非法百分号序列：保留原串继续（与 markdownRenderer.ts:391-392 同口径）
      }
      if (frag !== '' && md.querySelector(`[id="${CSS.escape(frag)}"]`) === null) dead.push(raw);
    }
    const authorLink = md.querySelector('a[href^="#"]:not(.anchor)');
    return {
      rows,
      ids: rows.map((r) => r.id),
      inPageAnchorCount: inPageAnchors.length,
      dead,
      authorHref: authorLink?.getAttribute('href') ?? null,
      authorText: (authorLink?.textContent ?? '').trim()
    };
  });

  // ② 每个标题都带非空 id 且落在 user-content- 命名空间（h5/h6 退化即红）
  for (const row of snapshot.rows) {
    expect(row.id, `标题 ${row.level}「${row.text}」应带 id`).not.toBe('');
    expect(row.id.startsWith('user-content-')).toBe(true);
  }

  // ③ 同名组计数与远程一致：id 序列逐字锚定（comrak Anchorizer 同款——首现无后缀、
  //    重名 -1 起顺延、跨 h1-h6 统一计序；h5 夹在两个同名 h2 之间打断计序）
  expect(snapshot.ids).toEqual([
    'user-content-一级标题',
    'user-content-同名标题',
    'user-content-三级标题',
    'user-content-四级标题',
    'user-content-同名标题-1',
    'user-content-六级标题',
    'user-content-同名标题-2'
  ]);

  // ④ 锚 href 自一致：标题内引擎自产锚（a.anchor）的 href === '#' + 该标题 id
  for (const row of snapshot.rows) {
    expect(row.anchorCount, `标题 ${row.level}「${row.text}」应恰有 1 个引擎自产锚`).toBe(1);
    expect(row.anchorHref).toBe(`#${row.id}`);
  }

  // ⑤ 全文档标题 id 唯一（防重复 DOM id）
  expect(new Set(snapshot.ids).size).toBe(snapshot.ids.length);

  // ⑥ 无死链：页内锚共 8 个（7 个标题自产锚 + 1 个作者页内链接），全部命中场内 id。
  //    正向计数先立（防空断言：页内锚没渲染出来则「零死链」恒真）。
  expect(snapshot.inPageAnchorCount).toBe(8);
  expect(snapshot.dead).toEqual([]);
  // 作者页内链接经 remapHeadingHashLinks 收口到 user-content- 命名空间（目标存在）
  expect(snapshot.authorText).toBe('到六级标题');
  expect(snapshot.authorHref).toBe('#user-content-六级标题');

  // ⑦ 锚可达：点击作者页内锚 → hash 落到目标标题 id，且落点标题进入滚动容器可视带
  //    （.vv-viewer-scroll 是 ViewerPane 的定高滚动容器：ViewerPane.svelte:1228/:1353 overflow:auto）
  const bandState = (): Promise<{ inBand: boolean; hash: string; scrollable: boolean }> =>
    page.evaluate(() => {
      const host = document.querySelector('.vv-viewer-scroll') as HTMLElement | null;
      const target = document.getElementById('user-content-六级标题');
      let hash = location.hash.slice(1);
      try {
        hash = decodeURIComponent(hash);
      } catch {
        // 非法百分号序列：保留原串继续（与 markdownRenderer.ts:391-392 同口径）
      }
      if (!host || !target) return { inBand: false, hash, scrollable: false };
      const hr = host.getBoundingClientRect();
      const tr = target.getBoundingClientRect();
      return {
        inBand: tr.bottom > hr.top && tr.top < hr.bottom,
        hash,
        scrollable: host.scrollHeight > host.clientHeight
      };
    });
  const before = await bandState();
  expect(before.scrollable, '滚动容器应可滚动（正文高于容器）').toBe(true);
  expect(before.inBand, '落点标题初始应在可视带外（否则后置断言恒真）').toBe(false);
  await md.locator('a[href^="#"]:not(.anchor)').click();
  await expect
    .poll(async () => (await bandState()).hash, { timeout: 5_000 })
    .toBe('user-content-六级标题');
  await expect.poll(async () => (await bandState()).inBand, { timeout: 5_000 }).toBe(true);

  // 无错误卡片（渲染管线未降级）
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('MD-15: 空标题与纯标点标题的 id 后缀序列（--1 / --2）', async ({ page }) => {
  // MD-15（2026-12-13 补测批，plan docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md
  // §2.2 簇 4 候选裁决表）：标题 id 的**空 base slug 家族**浏览器面守卫。
  // 载体：两个空标题（'# ' 井号+空格+行尾，CommonMark 认作 h1 但无文本）+ 一个纯标点标题
  // （'# !!!'）。GFM 基名变换（packages/vviewer-markdown-engine/src/engine.ts:89 baseSlug）只保留
  // 空白/连字符/字母/附标/数字/连接标点（Pc），'!!!' 被滤空 → 三个标题的 base slug **同为
  // 空串**，落进同一个 base slug 家族。
  // 契约：GfmAnchorizer（engine.ts:77）的 ids 初始集**预占空串**（engine.ts:84
  // `new Set<string>([''])`，对齐 comrak 1.2.0 `Anchorizer::new()` 的 `HashSet::from([String::new()])`），
  // 故空串候选首现即不中 → 走 '-N' 后缀（engine.ts:97 anchorize 的 uniq 顺延序列），
  // 三个标题依次拿 user-content--1 / --2 / --3（不预占空串则首个空标题会拿裸形态
  // 'user-content-'）。富化侧 assignHeadingIds（packages/vviewer-markdown/src/markdownRenderer.ts:341，
  // 调用点 :678）用同一 GfmAnchorizer 分配标题 id 并把标题内 a.anchor 的 href 收口为最终 id。
  // 断言口径：**不写死具体序号**（序号随实现演化，只断言「同族 + 数字后缀 + 互不相同」），
  // 核心可证伪点是三个 id 互不相同（预占/去重逻辑失效 → 同 id 重复即红）。
  test.setTimeout(60_000);
  const content = ['# ', '', '# ', '', '# !!!', ''].join('\n');
  await injectDir(page, [{ name: 'md15-empty-slug.md', content }]);
  await openTreeFile(page, 'md15-empty-slug.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });

  // ① 场景面在场（防空断言基线）：三个 h1 —— 两个空标题 + 一个纯标点标题
  const headings = md.locator('h1');
  await expect(headings).toHaveCount(3);
  const texts: string[] = [];
  const ids: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    texts.push((await headings.nth(i).textContent()) ?? '');
    ids.push((await headings.nth(i).getAttribute('id')) ?? '');
  }
  // 正文形态：前两个空标题无文本，第三个标题文本恰为纯标点 '!!!'（载体渲染符合预期）
  expect(texts).toEqual(['', '', '!!!']);

  // ② 每个标题都带非空 id（id 缺失即红——后续负断言的前提，防「无 id」时空断言恒真）
  expect(ids).toHaveLength(3);
  for (const id of ids) expect(id).not.toBe('');

  // ③ 同一 base slug 家族：三个 id 的「去数字后缀基名」集合恰为 {'user-content-'}
  //    （前缀相同 + base slug 同为空串；纯标点标题与两个空标题同族）
  const families = new Set(ids.map((id) => id.replace(/-\d+$/, '')));
  expect([...families]).toEqual(['user-content-']);

  // ④ 空 base slug 家族的编号后缀形态（--N；不钉具体序号，只钉「数字后缀」这一形态）
  for (const id of ids) expect(id).toMatch(/^user-content--\d+$/);

  // ⑤ 核心可证伪点：三个 id 互不相同（集合大小 = 3）——预占/去重逻辑失效即红
  expect(new Set(ids).size).toBe(3);

  // ⑥ 负断言：不得出现「未预占空串」的裸形态 'user-content-'
  //    （预占生效 ⇒ 首个空标题落到 '-N' 后缀；预占失效即退化为裸形态，本条转红）
  expect(ids).not.toContain('user-content-');

  // ⑦ 标题内锚 href 与最终 id 自一致（id 落位后 a.anchor href 被收口为 '#<id>'）
  const anchorHrefs = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.vv-markdown h1 a.anchor')).map((a) =>
      a.getAttribute('href')
    )
  );
  expect(anchorHrefs).toEqual(ids.map((id) => `#${id}`));

  // 无错误卡片（渲染管线未降级）
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('MD-16: 作者 raw HTML 标题自带 id 与生成 id 撞名——作者 id 原样保留、引擎侧让位、全文档 id 唯一、锚 href 自一致、零死链', async ({
  page
}) => {
  // MD-16（2026-12-20 重复 DOM id 缺陷修复，plan docs/superpowers/plans/2026-12-15-dup-dom-id-heading-author-id.md）：
  // 作者 raw HTML 标题自带 id 与引擎为 markdown 标题生成的 id 撞名的**浏览器面**守卫。
  // 缺陷：作者 `<h2 id="user-content-撞名标题">` 位于文档后部时，本地档第二轮生成 h1 id 尚不知
  // 作者 id → 两元素同名 id（远程档 comrak 看不见 raw HTML 的 id——HTML block 分支——服务端
  // 产出即撞名，与文档序无关）。修法位于共享富化管线
  // packages/vviewer-markdown/src/markdownRenderer.ts 的 assignHeadingIds 第三轮「撞名收口」：
  // 作者/外部显式 id 优先原样保留，引擎侧（第二轮生成的 id 或含引擎自产锚
  // a.anchor[data-heading-content] 的 h1-h6）让位改名 `<原 id>-N`。修法位于共享富化管线，
  // 本地档与远程档同一函数、同一判别式，双端同步生效；远程档（comrak 1.2.0 预填 id 形态）
  // 由单测 packages/vviewer-markdown/test/headingIds.test.ts 覆盖，本用例走注入通道本地管线
  // （injectDir → auto 策略落本地管线；纯客户端断言，chromium/mobile 双 project）。
  // 编号：markdown 域续编 MD-16（旧计划表 :216 的 MD-16 候选「仅含图片的标题本地取
  // user-content--1」未落地，本项占用 MD-16，该候选顺延 MD-17；brief 建议的 SC-27 在旧计划表
  // :199 已分配给设置中心域（未落地、不占用），且本项属 markdown 域，故不用 SC 段）。
  // 断言面（不变量，不写死 h1 名后缀具体序号——MD-15 同款口径）：
  //  ① 正向在场：.vv-markdown 内 h1/h2 各 1，h2 文本锚定「撞名标题」；
  //  ② 作者 id 原样保留（h2 id = user-content-撞名标题）；
  //  ③ 引擎侧 h1 id 非空且与作者 id 不同；
  //  ④ .vv-markdown 内 [id] 全局唯一（先立正向计数 ids.length >= 2 防「面为空则无重复」恒真）；
  //  ⑤ 引擎自产锚 href 与所在标题 id 自一致（h1 恰 1 个 a.anchor 且 href === '#' + h1.id），
  //     作者 raw HTML 标题无锚（h2 a.anchor 计数 0）；
  //  ⑥ 页内锚零死链（先立 inPageAnchorCount >= 1）；
  //  ⑦ 无错误卡片。
  // 打红映射：删撞名收口轮 / 判别式写错 / 漏 generated 分支 → ④ 红（重复 DOM id）；
  // 改名改到作者侧 / 覆盖作者显式 id → ② 红；引擎未让位 → ③ 红；
  // 改名发生在锚 href 收口之后（次序错）→ ⑤ 自一致红；引擎锚规则失效或误给作者标题塞锚 → ⑤ 计数红；
  // 渲染崩溃/降级 → ⑦ 红。⑥ 仅作不变量守卫：它抓不到「href 先写、改名在后」的次序错——
  // 旧 id user-content-撞名标题 仍由作者 h2 持有、仍可命中，次序错由 ⑤ 抓。
  test.setTimeout(60_000);
  const content = ['# 撞名标题', '', '<h2 id="user-content-撞名标题">撞名标题</h2>', ''].join('\n');
  await injectDir(page, [{ name: 'md16-dup-id.md', content }]);
  await openTreeFile(page, 'md16-dup-id.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });

  // ① 正向在场（防空断言基线）
  await expect(md.locator('h1')).toHaveCount(1);
  await expect(md.locator('h2')).toHaveCount(1);
  await expect(md.locator('h2')).toHaveText('撞名标题');

  const snapshot = await page.evaluate(() => {
    const root = document.querySelector('.vv-markdown')!;
    const h1 = root.querySelector('h1');
    const h2 = root.querySelector('h2');
    const ids = Array.from(root.querySelectorAll('[id]')).map((el) => el.id);
    const h1Anchor = h1?.querySelector('a.anchor');
    const inPageAnchors = Array.from(root.querySelectorAll('a[href^="#"]'));
    const dead: string[] = [];
    for (const a of inPageAnchors) {
      const raw = a.getAttribute('href') ?? '';
      let frag = raw.slice(1);
      try {
        frag = decodeURIComponent(frag);
      } catch {
        // 非法百分号序列：保留原串继续（与 markdownRenderer.ts remapHeadingHashLinks 同口径）
      }
      if (frag !== '' && root.querySelector(`[id="${CSS.escape(frag)}"]`) === null) dead.push(raw);
    }
    return {
      h1Id: h1?.getAttribute('id') ?? '',
      h1AnchorCount: h1 ? h1.querySelectorAll('a.anchor').length : 0,
      h1AnchorHref: h1Anchor?.getAttribute('href') ?? null,
      h2Id: h2?.getAttribute('id') ?? '',
      h2AnchorCount: h2 ? h2.querySelectorAll('a.anchor').length : 0,
      ids,
      inPageAnchorCount: inPageAnchors.length,
      dead
    };
  });

  // ② 作者 id 原样保留（裁决 A 语义锚：作者 raw HTML 显式 id 优先）
  expect(snapshot.h2Id).toBe('user-content-撞名标题');
  // ③ 引擎侧让位：h1 id 非空且不等于作者 id（不写死 -1 后缀具体序号）
  expect(snapshot.h1Id).not.toBe('');
  expect(snapshot.h1Id).not.toBe(snapshot.h2Id);
  // ④ 文档内 id 全局唯一：正向计数先立（ids.length >= 2）+ 无重复
  expect(snapshot.ids.length).toBeGreaterThanOrEqual(2);
  expect(new Set(snapshot.ids).size).toBe(snapshot.ids.length);
  // ⑤ 引擎自产锚与标题 id 自一致：h1 恰 1 个 a.anchor 且 href === '#' + h1.id；作者 h2 无锚
  expect(snapshot.h1AnchorCount).toBe(1);
  expect(snapshot.h1AnchorHref).toBe(`#${snapshot.h1Id}`);
  expect(snapshot.h2AnchorCount).toBe(0);
  // ⑥ 页内锚零死链（正向计数先立：.vv-markdown 内至少 h1 自产锚 1 个）——不变量守卫
  expect(snapshot.inPageAnchorCount).toBeGreaterThanOrEqual(1);
  expect(snapshot.dead).toEqual([]);

  // ⑦ 无错误卡片（渲染管线未降级）
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

// ── 探索复核确认缺陷回归占位（README §3.2.4：修复合入前 test.fixme 落位，修复 PR 转正） ──
// 来源：探索期候选缺陷独立复核确认（2026-10-10 轮）。标题以缺陷库编号开头、[探索] 标注
// 来源；各用例注释给出最小复现步骤、证据路径与源码定位。
// 通道口径：本套件 baseURL :4173 为 vite preview 纯 web 形态——本地注入通道（injectDir，
// auto 策略落本地管线）可复现的落完整可执行正文；需 --compute 同源实例的远程档缺陷落
// 骨架注释（拓扑参照 e2e-server 的 :4180 同源辅助实例模式，先例 HL-10/3）。
// 【2026-10-10 占位整理 3】按 md 域权威缺陷清单做编号勘误与唯一锚点收编：原探索期编号
// 占位 BUG-37（heading id 死链）、BUG-39（净化向量）已并入下方同缺陷确认编号占位
// BUG-39/BUG-40 后删除；原 BUG-38（围栏大小写）按根因归属保留 t-hl.spec.ts 'BUG-42
// [探索]' 唯一锚点，本文件重复份删除；删除线缺陷权威编号为 BUG-66（下方 'BUG-66
// [探索]'，标题自此前的 'BUG-67 [探索]' 勘误回来，见下节整理更新说明）。

test('BUG-66 [探索]: 本地 markdown-it 路径删除线渲染为 s 而非 del——与远程 comrak 双引擎标签不一致', async ({
  page
}) => {
  // = CAND-md-F1 的复核定论缺陷库编号（2026-10-10 复核确认，low）；与本文件上方
  // MD-01/2 [CAND-md-F1] 用例（本轮既有，按「只追加不改」保留）同缺陷同判据，本用例
  // 挂缺陷库编号供修复 PR 转正对照，两用例一并转正。
  // 源码：packages/vviewer-render-text/src/markdown/engine.ts:20-24 markdown-it 15.0.2 同配置
  // （html/linkify/breaks:false + taskLists + footnote）把 ~~x~~ 渲染为 <s>（node 实测
  // "<p>正文含 <s>删除线文本</s> 与正常文本。</p>"）；远程 comrak 出 <del>
  // （server/src/compute/markdown.rs:19 ext.strikethrough，:126-127 单测断言
  // <del>gone</del>，API 直呼实测同）——视觉删除线正常（s/del 默认样式同为
  // line-through），缺陷为语义标签不符场景判据（docs/e2e/markdown-html-docs.md:27
  // 「删除线文本渲染为 del 元素」）+ 双引擎 DOM 一致性偏差。修复方向：本地 renderer
  // rule 把 strikethrough_open/close 输出 del，与 comrak/GFM 对齐；修复后转正。
  // 【2026-10-17 清偿转正】同上方 MD-01/2：修复=Wave 1 8bbaad8 的 engine.ts
  // s_open/s_close renderer rule 覆写（本地 <del> = 远程 comrak <del>），转正。
  test.setTimeout(60_000);
  const content = ['正文含 ~~删除线文本~~ 与正常文本。', ''].join('\n');
  await injectDir(page, [{ name: 'md66-del.md', content }]);
  await openTreeFile(page, 'md66-del.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });

  // 场景判据原强度：del 元素（不放宽为 s/del 双收）
  await expect(md.locator('del')).toHaveCount(1);
  await expect(md.locator('del')).toHaveText('删除线文本');

  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

// ── 复核确认缺陷库编号挂接（2026-10-10 第二轮；README §3.2.4 口径与上节相同）──
// 上节占位落位时（eecd910）缺陷库编号未定档、标题用探索期编号（BUG-37/38/39/40/66）；
// 复核定档后编号偏移：探索 BUG-37→BUG-39（heading id 死链）、BUG-39→BUG-40（净化
// 向量）、BUG-38→BUG-42（围栏大小写）、BUG-40→BUG-41（worker 看门狗）、BUG-66 不变。
// 编号偏移的两条 md 域缺陷在此挂确认编号占位（同缺陷同判据），避免修复 PR 按确认编号
// 检索命中错位用例；BUG-42/BUG-41 根因属 hl（packages/vviewer-highlight），按一域一文件落
// t-hl.spec.ts；BUG-66 编号未偏移（上方用例即挂确认编号），不再重复。
// 【2026-10-10 占位整理更新】worker 看门狗缺陷按 hl 域权威清单定档 BUG-35（fsearch 域
// 整理轮曾按其清单记 BUG-43，编号勘误轮以内容配对归一为 BUG-35）：原探索期
// 'BUG-40 [探索]' 用例与 t-hl 侧 'BUG-41 [探索]' 占位已按「同缺陷唯一锚点」收编删除，
// 全仓库唯一锚点为 t-hl.spec.ts 'BUG-35 [探索]'——按 BUG-41/探索期 BUG-40/早期定档
// BUG-43 检索请落该条。
// 【2026-10-10 占位整理更新 2→3】删除线缺陷（与 CAND-md-F1/CAND-cmp-F1 同一缺陷）
// 曾按 cmp 域清单定档 BUG-67 并把上方标题勘误为 'BUG-67 [探索]'；占位整理轮按 md 域
// 权威缺陷清单（唯一权威）以内容配对勘误回 BUG-66，上方标题现为 'BUG-66 [探索]'
// （根因属 md 语义域故锚点留在本文件，内容/判据/位置不动）。t-cmp.spec.ts 'CMP-05
// [BUG-67]' 系 cmp 域场景锚点，编号按 cmp 域清单现状保留不改——按 BUG-67 检索请落
// 该条，按 BUG-66 检索请落上方 'BUG-66 [探索]'。同轮唯一锚点收编：上方原探索期
// 'BUG-37 [探索]'/'BUG-39 [探索]'（净化向量）两份旧编号占位已删除，唯一锚点为下方
// 'BUG-39 [探索]'/'BUG-40 [探索]'；围栏大小写原 'BUG-38 [探索]' 本域份删除，唯一锚点
// 为 t-hl.spec.ts 'BUG-42 [探索]'（根因 packages/vviewer-highlight/src/core-parse.ts）。

test('BUG-39 [探索]: 远程档 heading id 双引擎方案统一 user-content- 命名空间——页内锚可跳转、锚 href/id 自一致、双引擎同型', async ({
  page,
  browser
}, testInfo) => {
  // = 探索期编号 BUG-37（原同文件 'BUG-37 [探索]' 占位，已按唯一锚点收编删除）复核
  // 定档后的缺陷库确认编号，同缺陷同判据；本条挂确认编号供修复 PR 按 BUG-39 检索。
  // 复核维持 medium（缺陷态）：本地 slugifyHeading 无前缀、重名 -2 起、全标点回退
  // section；远程 comrak 0.56.0 统一 user-content- 前缀、重名 -1 起，且自产内嵌
  // anchor「id 带前缀、href 不带」自不一致（仿 GitHub 形态——GitHub 靠自家前端 JS
  // 做 hash→前缀映射，本仓库前端无任何此逻辑）→ 纯远程档正文作者页内锚死链（hash
  // 变 scrollTop 不动）、comrak 自产 anchor 链接死链、#intro 碰巧命中作者自带 id。
  // 【2026-10-17 清偿转正】方向裁决=「统一 user-content- 前缀命名空间」（GitHub 同款，
  // 对既有锚消费方影响最小：TOC 按实际 DOM id 定位本就不受影响）：
  //   - server：comrak 开 header_id_prefix_in_href（server/src/compute/markdown.rs）——
  //     自产锚 href 与 id 同带前缀，comrak 输出自一致（单测
  //     heading_anchor_href_matches_id_including_prefix_and_duplicates）；
  //   - 本地引擎：heading_close 锚 href 同款带前缀（engine.ts GfmAnchorizer，
  //     comrak Anchorizer 同款 GFM 算法）；enrich assignHeadingIds 改用同一
  //     GfmAnchorizer 分配 id（重名 -1 起，与 comrak 同序列）并把标题内 a.anchor
  //     href 收口为最终 id（自一致由构造保证）；
  //   - 前端 remapHeadingHashLinks（markdownRenderer.ts）：作者页内链接 [x](#标题)
  //     直连目标不存在且 user-content-<hash> 存在时改写 href（GitHub hash→前缀
  //     映射的渲染期确定性等价形态；作者自锚/脚注/已直达链接不动）。
  // 拓扑（HL-10/3 先例）：远程半需 --compute 同源实例——用例内自起 server
  // （:4182，避开 e2e 套件 t-hl 的 :4181 与 e2e-server 的 :4178-4180）；本地半走
  // :4173 注入通道同文档对照双引擎 id 同型。转正判据：正文页内锚点击 scrollTop
  // 变化 + deadLinkCheck 0 死链 + 双引擎 heading id 序列一致。
  // 二进制解析统一走 ./e2eServerBin（2026-12-20 修 CI 盲区）：CI 由 job env
  // VV_E2E_SERVER_BIN 指向 e2e-prep 下发的 debug 产物（artifact e2e-server-bin），
  // 本地回落为 debug/release 两档中 mtime 较新者——不再硬编码 release（CI 只产
  // debug → 此前该用例在 CI 恒 skip）。CI 下缺件直接抛错红，不许 skip；mobile
  // project 的 skip 保持在二进制守卫之前（CI 下 mobile 维持 skipped 而非 failed）。
  test.skip(testInfo.project.name !== 'chromium', '自起 --compute 实例仅桌面基准跑（HL-10/3 前例）');
  const specDir = dirname(fileURLToPath(import.meta.url));
  const BIN = SERVER_BIN;
  const binHint = `server 二进制 ${BIN}（来源：${SERVER_BIN_INFO.source}；${SERVER_BIN_INFO.reason}）`;
  if (!existsSync(BIN)) {
    if (process.env.CI) {
      throw new Error(
        `BUG-39 远程半缺 server 二进制：${binHint}。CI 侧应由 e2e-prep 的 ` +
          'cargo build --manifest-path server/Cargo.toml 产出 debug 产物，经 artifact ' +
          'e2e-server-bin 下发到 server/target/debug/vviewer，并由 e2e job 的 ' +
          'VV_E2E_SERVER_BIN 指向它——缺件即断言面破损，不许 skip。'
      );
    }
    test.skip(
      true,
      `server 二进制未构建：${binHint}；cargo build --manifest-path server/Cargo.toml（或 cargo build --release --manifest-path server/Cargo.toml）后可用`
    );
  }
  try {
    accessSync(BIN, fsConstants.X_OK);
  } catch {
    throw new Error(
      `BUG-39 远程半的 server 二进制无执行位：${binHint}；chmod +x 或重新 cargo build 后重试`
    );
  }
  test.setTimeout(300_000);
  console.debug(
    `[BUG-39] 选中 ${binHint}，mtime=${SERVER_BIN_INFO.mtimeMs === null ? 'n/a' : new Date(SERVER_BIN_INFO.mtimeMs).toISOString()}`
  );

  // 载体：重名标题（-1 去重序列）、CJK/英文标题、作者页内链接（裸 slug + 重名后缀
  // 形态）；链接置顶部、填充段在后——保证点击时目标在视口外（scrollTop 可观测增长）
  const filler = Array.from({ length: 30 }, (_, i) => `填充段落 ${i + 1}，撑出滚动距离。`);
  const content = [
    '导航：[到重名标题](#中文标题一-1)、[到英文标题](#english-title-here)。',
    '',
    '# 中文标题一',
    '',
    '## 中文标题一',
    '',
    '重名标题一节正文。',
    '',
    '## English Title Here',
    '',
    ...filler,
    ''
  ].join('\n');

  // ── 远程半：自起 --compute 同源实例（:4182；BIN 来自 ./e2eServerBin 解析） ──
  const root = mkdtempSync(join(tmpdir(), 'tmd-bug39-'));
  writeFileSync(join(root, 'tmd39-anchors.md'), content);
  const REMOTE = 'http://127.0.0.1:4182';
  await assertPortFree(REMOTE); // 遗留进程预检（须在 spawn 前）
  const server = spawn(
    BIN,
    [
      'serve', '--root', root,
      '--web-dist', resolve(specDir, '../build'),
      '--port', '4182', '--compute'
    ],
    { stdio: 'ignore' }
  );
  let remoteIds: string[];
  try {
    // waitHealthy 缺省 30s 不够全量 301 语 debug 二进制冷启动（本机实测空载 ~40s、
    // 满载 ~51s）；CI 侧 17 语 partial 构建秒级就绪，抬到 180s 两端都稳
    await waitHealthy(REMOTE, 180_000);
    const rpage = await browser.newPage();
    await rpage.goto(`${REMOTE}/`);
    await menuConnectServer(rpage);
    await rpage.getByLabel('服务器地址').fill(REMOTE);
    await rpage.getByRole('button', { name: '连接', exact: true }).click();
    await expect(rpage.locator('.vv-tree-row', { hasText: 'tmd39-' }).first()).toBeVisible({
      timeout: 10_000
    });
    // 先切策略再开文件（切策略对已打开文件不回溯，域文档 4.4-2 复核要点；设置中心「计算」组+应用）
    await setComputePolicy(rpage, 'remote');
    await rpage.locator('.vv-tree-row', { hasText: 'tmd39-anchors.md' }).first().click();
    await expect(rpage.locator('.vv-tab.active', { hasText: 'tmd39-anchors.md' })).toBeVisible();
    await expect(rpage.locator('.vv-statusbar')).toContainText('渲染: 远程', { timeout: 30_000 });
    const rmd = rpage.locator('.vv-markdown');
    await expect(rmd).toBeVisible({ timeout: 30_000 });
    // 远程半零错误卡片（渲染管线降级即红——与本地半末尾的同口径断言对应）
    await expect(rpage.locator('.vv-error-card')).toHaveCount(0);

    // deadLinkCheck 0：全部页内锚（comrak 自产 anchor + 作者页内链接）目标 id 均存在
    const deadRemote = await rpage.evaluate(() => {
      const md = document.querySelector('.vv-markdown')!;
      const bad: string[] = [];
      for (const a of Array.from(md.querySelectorAll('a[href^="#"]'))) {
        const h = decodeURIComponent((a.getAttribute('href') ?? '').slice(1));
        if (h !== '' && !md.querySelector(`[id="${CSS.escape(h)}"]`)) {
          bad.push(a.getAttribute('href') ?? '');
        }
      }
      return bad;
    });
    expect(deadRemote).toEqual([]);

    // heading id 全带命名空间前缀；锚 href 与所在标题 id 自一致
    remoteIds = await rpage.evaluate(() =>
      Array.from(document.querySelectorAll('.vv-markdown h1, .vv-markdown h2')).map((h) => h.id)
    );
    expect(remoteIds).toEqual([
      'user-content-中文标题一',
      'user-content-中文标题一-1',
      'user-content-english-title-here'
    ]);
    const anchorHref = await rpage.evaluate(() => {
      const h = document.querySelector('.vv-markdown h2')!;
      return { id: h.id, href: h.querySelector('a.anchor')?.getAttribute('href') };
    });
    expect(anchorHref.href).toBe(`#${anchorHref.id}`);

    // 正文页内锚点击 scrollTop 变化（缺陷态：hash 变、scrollTop 恒 0 死链）
    const scrollOf = (): Promise<number> =>
      rpage.evaluate(
        () => (document.querySelector('.vv-viewer-scroll') as HTMLElement).scrollTop
      );
    const beforeRemote = await scrollOf();
    await rmd.getByRole('link', { name: '到英文标题' }).click();
    await expect.poll(scrollOf, { timeout: 5_000 }).toBeGreaterThan(beforeRemote);
    await rpage.close();
  } finally {
    await stopServer(server, 'tmd-bug39');
    rmSync(root, { recursive: true, force: true });
  }

  // ── 本地半：同文档注入通道（:4173 纯 web）——双引擎 id 方案同型 + 页内锚可跳转 ──
  await injectDir(page, [{ name: 'tmd39-local.md', content }]);
  await openTreeFile(page, 'tmd39-local.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });
  const localIds = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.vv-markdown h1, .vv-markdown h2')).map((h) => h.id)
  );
  expect(localIds).toEqual(remoteIds); // 双引擎统一命名空间（同文档同 id 序列）
  const scrollLocal = (): Promise<number> =>
    page.evaluate(() => (document.querySelector('.vv-viewer-scroll') as HTMLElement).scrollTop);
  const beforeLocal = await scrollLocal();
  await md.getByRole('link', { name: '到英文标题' }).click();
  await expect.poll(scrollLocal, { timeout: 5_000 }).toBeGreaterThan(beforeLocal);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('BUG-40 [探索]: markdown 渲染视图净化放行五类等价加载向量——poster/SVG image/style url/table background/input image 外域真实外联', async ({
  page
}) => {
  // = 探索期编号 BUG-39（原同文件 'BUG-39 [探索]' 占位，已按唯一锚点收编删除）复核
  // 定档后的缺陷库确认编号，同缺陷同判据；本条挂确认编号供修复 PR 按 BUG-40 检索。
  // 复核成立、范围校准为 md 档（medium）：净化钩子
  // （packages/vviewer-render-text/src/markdown/sanitize.ts:54-116，仅覆盖 IMG 的 src/srcset 与
  // VIDEO/AUDIO/SOURCE 的 src）放行 video/audio poster、SVG <image href/xlink:href>、
  // 行内 style url(...)、table background 属性、input type=image src 五类等价加载向量，
  // DOM 属性全保留且浏览器真实发起外域请求（md 档与纯前端档各 6 条 GET，failures 均为
  // net::ERR_EMPTY_RESPONSE 即已进网络栈——跟踪像素可回传 IP/会话）。html 沙箱档属性
  // 同样保留但被 srcdoc 内 CSP meta（packages/vviewer-render-text/src/html.ts:27-28、68-71）在
  // 网络栈之前拦死（failures='csp'，对照实验证实 meta CSP 在 srcdoc 正常执行），不在本
  // 缺陷范围。
  // 证据（复核轮独立取得）：/tmp/vv-repro-cand-md-e2/repro.mjs（request/requestfailed/
  // requestresponse 三相记录）——md 档 requests=6（poster/svg-img/svg-xlink/bg/tbg/input），
  // failures 全为网络层错误，img[alt=plain] 等既有 BUG-17 行为完好；control.mjs——
  // errorText='csp'=网络栈之前拦截、未出浏览器。
  // 【2026-10-17 清偿转正】修复=sanitize.ts 钩子扩展：五类向量与 img src 同权
  // （poster/SVG image|use href+xlink:href/background 属性/input type=image src 移除
  // 加载源 + data-vv-blocked-external 标记；行内 style 按声明剥除外域 url()/image-set
  // 引用、其余声明保留），单测见 markdownSanitize.test.ts 'BUG-40' 组；下方断言原强度
  // 转正（核心判据外域请求 0 条，不预设净化实现形态）。
  test.setTimeout(90_000);
  const V = 'http://external.example.com';
  const content = [
    `<img alt="plain" src="${V}/plain.jpg">`,
    '',
    `<video controls poster="${V}/poster.jpg"></video>`,
    '',
    `<svg><image href="${V}/svg-img.png"></image><image xlink:href="${V}/svg-xlink.png"></image></svg>`,
    '',
    `<div style="background:url(${V}/bg.png)">行内样式 url 外联</div>`,
    '',
    `<table background="${V}/tbg.png"><tr><td>表格背景外联</td></tr></table>`,
    '',
    `<p><input type="image" src="${V}/input.png" alt="input 外联"></p>`,
    ''
  ].join('\n');
  // 外域请求监听先于注入装载（核心判据：修复后 0 条外联，不预设净化实现形态）
  const external: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('external.example')) external.push(req.url());
  });
  await injectDir(page, [{ name: 'md40-vectors.md', content }]);
  await openTreeFile(page, 'md40-vectors.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1_500); // 网络观察窗：覆盖属性加载触发的外域请求
  expect(external).toEqual([]);

  // 基线护栏：既有 BUG-17 行为不回退（img 外域 src 剥除 + 拦截标记）
  const img = md.locator('img[alt="plain"]');
  await expect(img).not.toHaveAttribute('src');
  await expect(img).toHaveAttribute('data-vv-blocked-external', '1');
  // spec D 默认 manual 语义钉子（Task 6）：src 迁 data 属性在场 + 加载按钮占位承接
  // （blocked 档不产 data-vv-external-src——钉住 manual 语义，防未来静默退化回 blocked）
  await expect(img).toHaveAttribute('data-vv-external-src', `${V}/plain.jpg`);
  await expect(md.locator('.md-ext-media-load')).toHaveCount(1);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});
