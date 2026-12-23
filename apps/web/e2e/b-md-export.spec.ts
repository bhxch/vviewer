import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { injectDir, openTreeFile, PIXEL_PNG_B64, type TextFileSpec } from './b-markdown-html-docs-helpers';
import { ensureRightDrawer } from './drawer';
import { WOFF2_B64 } from './font-fixture';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * b-md-export 导出链路冒烟（md-export 计划 Task 3）：
 * - 导出 HTML：playwright download 事件抓 Blob 下载，文件名 <原名>.html；内容经
 *   浏览器 DOMParser 结构断言——图片 data URI 化（相对图 blob→data）、TOC 静态锚
 *   （nav.vv-export-toc 与标题 id 一一对应）、交互壳剥离（徽标 button.md-code-lang
 *   转 span/`.md-diagram-toggle`/foldable 折叠类不残留且收起正文在）、KaTeX 排印全嵌
 *   （20 个 woff2 data URI、fonts/ 相对引用归零）、mermaid 图为 svg 成品；
 * - 导出区显隐：markdown tab 显示两钮，切非 markdown tab 句柄清空钮消失，切回恢复；
 * - 导出 PDF：print 系统对话框不可断言——printDocument 排入的隐藏 srcdoc iframe
 *   经 addInitScript MutationObserver 探针捕获（创建即记录，不受 print 后
 *   onload→finally 立即 remove 的时序影响），断言 srcdoc 含 @page A4 打印模板与
 *   自包含内容；removed 置位（onload 已跑 → print 已尝试）作生命周期佐证。
 * 注入通道与 b-md-syntax 组一致（injectDir + openTreeFile）；≤600px 视口右栏
 * （MetaPanel 宿主）收进右侧抽屉，导出钮先经 openExportArea 拉出（mobile project
 * 375px 命中）。夹具落 samples/md/（readFileSync 注入，样例库与 e2e 共用）。
 */
const samplerPath = fileURLToPath(new URL('../../../samples/md/export-sampler.md', import.meta.url));
const SAMPLER = readFileSync(samplerPath, 'utf-8');

/** 页面打开采样文档并等渲染异步面全部落定（导出克隆的是当前 DOM，早断会丢内容） */
async function openSampler(page: Page): Promise<void> {
  const files: TextFileSpec[] = [
    { name: 'export-sampler.md', content: SAMPLER },
    { name: 'export-sampler-pixel.png', type: 'image/png', b64: PIXEL_PNG_B64, content: '' }
  ];
  await injectDir(page, files);
  await openTreeFile(page, 'export-sampler.md');
  const md = page.locator('.vv-markdown');
  await expect(md).toBeVisible({ timeout: 20_000 });
  await expect(md.locator('.md-code-lang').first()).toBeAttached({ timeout: 20_000 });
  await expect(md.locator('.katex')).toHaveCount(2, { timeout: 30_000 });
  await expect(md.locator('.md-diagram-view svg')).toBeVisible({ timeout: 30_000 });
  await expect(md.locator('img[alt="像素图"][src^="blob:"]')).toBeAttached({ timeout: 20_000 });
  await expect(md.locator('img[data-vv-blocked-external]')).toBeAttached();
  await expect(md.locator('.markdown-alert-foldable')).toHaveCount(1);
}

/** 确保 MetaPanel 可交互：≤600px 视口右栏在抽屉内（transform 未复位），先点 toggle 拉出；
 * code-outline Task 3 起目录/属性互斥渲染（导出样例有标题 → 默认目录视图），
 * 切换器在场先切「属性」段（无切换器文件属性行本就在场，超时吞掉即 no-op） */
async function openExportArea(page: Page): Promise<void> {
  await ensureRightDrawer(page, true);
  await page
    .locator('.vv-right-switch-btn', { hasText: '属性' })
    .click({ timeout: 3_000 })
    .catch(() => {});
  await expect(page.locator('.meta-export-btn', { hasText: '导出 HTML' })).toBeVisible();
  await expect(page.locator('.meta-export-btn', { hasText: '导出 PDF' })).toBeVisible();
}

interface ExportProbe {
  doctype: boolean;
  title: string;
  copyBadgeBtn: number;
  copyBadgeSpan: number;
  toggle: number;
  foldable: number;
  alertText: string;
  toc: Array<string | null>;
  headingIds: string[];
  levels: string[];
  blobImg: number;
  dataImg: number;
  blockedTitle: string;
  mediaShell: number;
  mediaLoadBtn: number;
  mermaidSvg: number;
  katex: number;
  katexFonts: number;
  katexRawFontUrl: boolean;
}

/** 下载产物结构断言面（正则对 HTML 脆弱，统一经浏览器 DOMParser 解析后取数） */
async function probeExportHtml(page: Page, html: string): Promise<ExportProbe> {
  return page.evaluate((src) => {
    const doc = new DOMParser().parseFromString(src, 'text/html');
    const all = doc.documentElement.outerHTML;
    return {
      doctype: src.startsWith('<!DOCTYPE html>'),
      title: doc.title,
      // spec 2026-10-23 §5：导出侧徽标 button 转 span（flattenCodeLangBadge）——
      // 交互面 button 归零、语言词以 span 徽标保留
      copyBadgeBtn: doc.querySelectorAll('button.md-code-lang').length,
      copyBadgeSpan: doc.querySelectorAll('.md-code-lang').length,
      toggle: doc.querySelectorAll('.md-diagram-toggle').length,
      foldable: doc.querySelectorAll('.markdown-alert-foldable, .markdown-alert-collapsed').length,
      alertText: doc.querySelector('.markdown-alert-content')?.textContent ?? '',
      toc: Array.from(doc.querySelectorAll('.vv-export-toc a')).map((a) => a.getAttribute('href')),
      headingIds: Array.from(
        doc.querySelectorAll('.vv-markdown h1, .vv-markdown h2, .vv-markdown h3, .vv-markdown h4')
      )
        .map((h) => h.id)
        .filter((id) => id !== ''),
      levels: Array.from(doc.querySelectorAll('.vv-export-toc li')).map((li) => li.className),
      blobImg: doc.querySelectorAll('img[src^="blob:"]').length,
      dataImg: doc.querySelectorAll('img[src^="data:image/png;base64,"]').length,
      blockedTitle: doc.querySelector('img[data-vv-blocked-external]')?.getAttribute('title') ?? '',
      // 外链图片 manual 档占位壳（span.md-ext-media + button.md-ext-media-load）：
      // 导出为静态文件——壳内的加载钮在静态文件里完全不可用（无脚本），故导出面剥净
      // （导出契约=剥交互壳；评审 important ⑦ 的连带面：导出 HTML 不得留死按钮）
      mediaShell: doc.querySelectorAll('.md-ext-media').length,
      mediaLoadBtn: doc.querySelectorAll('.md-ext-media-load').length,
      mermaidSvg: doc.querySelectorAll('.md-diagram-view svg').length,
      katex: doc.querySelectorAll('.katex').length,
      katexFonts: (all.match(/data:font\/woff2;base64,/g) ?? []).length,
      katexRawFontUrl: /url\(fonts\/KaTeX_/.test(all)
    };
  }, html);
}

test.describe('b-md-export 导出链路', () => {
  test('导出 HTML：下载文件名与自包含内容（data URI 图/TOC 锚/壳剥离/katex/mermaid svg）', async ({ page }) => {
    test.setTimeout(90_000);
    await openSampler(page);
    await openExportArea(page);
    const download = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('.meta-export-btn', { hasText: '导出 HTML' }).click()
    ]).then(([d]) => d);
    // 计划 Global Constraints：<原名>.html
    expect(download.suggestedFilename()).toBe('export-sampler.html');
    await expect(page.locator('.meta-export-notice')).toHaveText('已导出 HTML');
    const probe = await probeExportHtml(page, readFileSync(await download.path(), 'utf-8'));

    expect(probe.doctype).toBe(true);
    expect(probe.title).toBe('export-sampler.md');
    // 交互壳剥离：徽标 button 交互面不残留（flattenCodeLangBadge 转纯 span，语言词
    // 保留）、图表切换钮不残留，foldable 折叠类剥净且收起正文以展开形态在
    expect(probe.copyBadgeBtn).toBe(0);
    expect(probe.copyBadgeSpan).toBeGreaterThan(0); // rust 围栏徽标以 span 形态保留
    expect(probe.toggle).toBe(0);
    expect(probe.foldable).toBe(0);
    expect(probe.alertText).toContain('收起 callout 的正文');
    // 静态 TOC 锚：h1-h4 文档序，href 与标题 id 一一对应，层级类 l1..l4 齐全
    expect(probe.toc).toEqual(probe.headingIds.map((id) => `#${id}`));
    expect(probe.headingIds.length).toBe(5);
    expect(probe.levels[0]).toBe('vv-toc-l1');
    expect(probe.levels.at(-1)).toBe('vv-toc-l4');
    // 图片：相对图 blob→data URI 内联（无 blob: 残留）；外域图保持管线拦截形态（无 src）
    expect(probe.blobImg).toBe(0);
    expect(probe.dataImg).toBe(1);
    // 外域图的 manual 占位壳整体剥净（静态导出无脚本 → 加载钮是死按钮；壳内 img 亦随之
    // 不在导出产物中——被拦的图本就没有可导出的字节）
    expect(probe.mediaShell).toBe(0);
    expect(probe.mediaLoadBtn).toBe(0);
    expect(probe.blockedTitle).toBe('');
    // mermaid 图为 svg 成品（本地引擎渲染结果原样内联，非源码/占位）
    expect(probe.mermaidSvg).toBe(1);
    // KaTeX 公式成品 + 排印样式全嵌（Task 2b：20 个 woff2 data URI，fonts/ 相对引用归零）
    expect(probe.katex).toBe(2);
    expect(probe.katexFonts).toBe(20);
    expect(probe.katexRawFontUrl).toBe(false);
  });

  test('导出区显隐：markdown tab 两钮在，非 markdown tab 清空，切回恢复', async ({ page }) => {
    test.setTimeout(90_000);
    await injectDir(page, [
      { name: 'export-sampler.md', content: SAMPLER },
      { name: 'export-note.txt', content: 'plain text for non-markdown tab' }
    ]);
    // 显隐断言取 DOM 面（attached/count）：mobile project 下右栏在抽屉内，可视面
    // 属抽屉开合职责（AppShell 既有用例）；本用例锁定的是句柄门控语义本身。
    // code-outline Task 3 起目录/属性互斥渲染：先切「属性」段（带标题 md 默认目录
    // 视图），touched 后测试内切 tab 保持属性视图，attached 断言不受视图切换影响
    await openTreeFile(page, 'export-sampler.md');
    await ensureRightDrawer(page, true); // mobile 抽屉内元素 offscreen 不可点：拉出再切「属性」段
    await page.locator('.vv-right-switch-btn', { hasText: '属性' }).click();
    await ensureRightDrawer(page, false); // 还内容区：后续树行点击不被双抽屉热区拦截
    await expect(page.locator('.meta-export-btn', { hasText: '导出 HTML' })).toBeAttached({ timeout: 20_000 });
    await expect(page.locator('.meta-export-btn', { hasText: '导出 PDF' })).toBeAttached();
    // 切非 markdown 文件：导出句柄清空（ViewerPane cleanup setExportHandle(null)），动作区消失
    await openTreeFile(page, 'export-note.txt');
    await expect(page.locator('.meta-export')).toHaveCount(0, { timeout: 20_000 });
    // 切回 markdown：句柄重上行，两钮恢复
    await openTreeFile(page, 'export-sampler.md');
    await expect(page.locator('.meta-export-btn', { hasText: '导出 HTML' })).toBeAttached({ timeout: 20_000 });
    await expect(page.locator('.meta-export-btn', { hasText: '导出 PDF' })).toBeAttached();
  });

  test('导出 PDF：打印 iframe srcdoc 含 @page A4 模板与自包含内容', async ({ page }) => {
    test.setTimeout(90_000);
    // print 探针：printDocument 的 iframe 在 print 后即被摘除（onload→finally），
    // DOM 轮询会漏——MutationObserver 在 append 的同一微任务先记下 srcdoc，
    // removed 由轮询 isConnected 置位（onload 已跑 = print 已尝试，成功或降级回调二选一）
    await page.addInitScript(() => {
      const w = window as unknown as { __vvPrintFrames?: Array<{ srcdoc: string; removed: boolean }> };
      w.__vvPrintFrames = [];
      new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of Array.from(m.addedNodes)) {
            if (!(n instanceof HTMLIFrameElement) || !n.hasAttribute('srcdoc')) continue;
            const rec = { srcdoc: n.getAttribute('srcdoc') ?? '', removed: false };
            w.__vvPrintFrames!.push(rec);
            const timer = setInterval(() => {
              if (!n.isConnected) {
                rec.removed = true;
                clearInterval(timer);
              }
            }, 25);
            setTimeout(() => clearInterval(timer), 60_000);
          }
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await openSampler(page);
    await openExportArea(page);
    await page.locator('.meta-export-btn', { hasText: '导出 PDF' }).click();
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as { __vvPrintFrames: Array<{ removed: boolean }> }).__vvPrintFrames.filter(
                (f) => f.removed
              ).length
          ),
        { timeout: 30_000 }
      )
      .toBeGreaterThanOrEqual(1);
    const srcdoc = await page.evaluate(
      () => (window as unknown as { __vvPrintFrames: Array<{ srcdoc: string }> }).__vvPrintFrames[0]!.srcdoc
    );
    expect(await page.evaluate(() => (window as unknown as { __vvPrintFrames: unknown[] }).__vvPrintFrames.length)).toBe(1);
    // collectPrintHtml 打印模板：@page A4 + data-vv-page 定位锚 + 分页保护
    expect(srcdoc).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(srcdoc).toContain('data-vv-page="a4"');
    expect(srcdoc).toContain('@media print');
    // 打印源=导出装配同链：图片 data URI / katex 排印 / mermaid 浅色重画 svg 成品
    expect(srcdoc).toContain('data:image/png;base64,');
    expect(srcdoc).toContain('data:font/woff2;base64,');
    expect(srcdoc).toContain('<svg');
  });
});

/**
 * EXP-COMB-01 导出 × 自定义网络字体/代码字号组合：
 * 字体节经真实 mock URL（WOFF2_B64 真 woff2 字节——FontFace.load 要求真实格式）添加
 * ExportFont → 选入代码槽 + 代码字号 16 应用 → 打开导出样例；HTML 导出与 PDF 打印
 * srcdoc 的样式合成（MetaPanel.currentStyleCss 拼 style#vv-code-theme + style#vv-font）
 * 均带 --vv-code-font（点名 ExportFont）与 --vv-code-font-size: 16px；同时仍为
 * 剥净交互壳的自包含成品。
 */
test.describe('b-md-export 导出字体组合（EXP-COMB-01）', () => {
  // 外域字体 mock 经 page.route 下发：阻断 SW 防 SW fetch 绕过 route 触发真实 DNS（域惯例）
  test.use({ serviceWorkers: 'block' });

  test('EXP-COMB-01 导出 × 自定义网络字体/代码字号：HTML 与 PDF srcdoc 均带字体变量与 @page，无交互壳', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await page.route('https://fonts.mock/export-font.woff2', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'content-type': 'font/woff2', 'access-control-allow-origin': '*' },
        body: Buffer.from(WOFF2_B64, 'base64')
      })
    );

    // PDF 探针（同「导出 PDF」用例：MutationObserver 捕获 print 隐藏 iframe srcdoc）
    await page.addInitScript(() => {
      const w = window as unknown as { __vvPrintFrames?: Array<{ srcdoc: string; removed: boolean }> };
      w.__vvPrintFrames = [];
      new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of Array.from(m.addedNodes)) {
            if (!(n instanceof HTMLIFrameElement) || !n.hasAttribute('srcdoc')) continue;
            const rec = { srcdoc: n.getAttribute('srcdoc') ?? '', removed: false };
            w.__vvPrintFrames!.push(rec);
            const timer = setInterval(() => {
              if (!n.isConnected) {
                rec.removed = true;
                clearInterval(timer);
              }
            }, 25);
            setTimeout(() => clearInterval(timer), 60_000);
          }
        }
      }).observe(document, { childList: true, subtree: true });
    });

    // 设置中心字体节：URL 通道添加 ExportFont → 代码槽选用 → 代码字号 16 → 应用
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    await page.locator('input[aria-label="网络字体地址"]').fill('https://fonts.mock/export-font.woff2');
    await page.locator('input[aria-label="网络字体名称（可选）"]').fill('ExportFont');
    await page.locator('form.vv-settings-add button[type="submit"]').click();
    await expect(page.locator('.vv-settings-note', { hasText: '已添加字体「ExportFont」' })).toBeVisible({
      timeout: 20_000
    });
    await page.locator('select[aria-label="代码字体族"]').selectOption('ExportFont');
    const codeSizeInput = page.locator('input[aria-label="代码字号（px）"]');
    await codeSizeInput.fill('16');
    await codeSizeInput.press('Enter');
    await applySettings(page);
    await closeSettings(page);
    await expect
      .poll(() => page.evaluate(() => document.getElementById('vv-font')?.textContent ?? ''))
      .toContain('--vv-code-font-size: 16px;');

    // 打开导出样例（含代码/KaTeX/mermaid）：injectDir 重载页面，经持久化设置恢复字体注入
    await openSampler(page);
    await expect
      .poll(() => page.evaluate(() => document.getElementById('vv-font')?.textContent ?? ''))
      .toContain('--vv-code-font-size: 16px;');
    const fontCss = await page.evaluate(() => document.getElementById('vv-font')?.textContent ?? '');
    expect(fontCss).toContain('ExportFont');

    // 导出 HTML：样式合成含 style#vv-font 的字体变量与字号；自包含成品且交互壳剥净
    await openExportArea(page);
    const download = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('.meta-export-btn', { hasText: '导出 HTML' }).click()
    ]).then(([d]) => d);
    const html = readFileSync(await download.path(), 'utf-8');
    expect(html).toMatch(/--vv-code-font:\s*[^;\n]*ExportFont[^;\n]*;/);
    expect(html).toMatch(/--vv-code-font-size:\s*16px;/);
    const probe = await probeExportHtml(page, html);
    expect(probe.doctype).toBe(true);
    expect(probe.title).toBe('export-sampler.md');
    expect(probe.copyBadgeBtn).toBe(0);
    expect(probe.toggle).toBe(0);
    expect(probe.mediaLoadBtn).toBe(0);
    expect(probe.copyBadgeSpan).toBeGreaterThan(0);
    expect(probe.katex).toBe(2);
    expect(probe.mermaidSvg).toBe(1);
    expect(html).not.toContain('meta-export-btn');

    // 导出 PDF：隐藏 srcdoc iframe 的 style 同样含字体变量 + @page A4 打印模板，无交互壳
    await page.locator('.meta-export-btn', { hasText: '导出 PDF' }).click();
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as { __vvPrintFrames: Array<{ removed: boolean }> }).__vvPrintFrames.filter(
                (f) => f.removed
              ).length
          ),
        { timeout: 30_000 }
      )
      .toBeGreaterThanOrEqual(1);
    const srcdoc = await page.evaluate(
      () => (window as unknown as { __vvPrintFrames: Array<{ srcdoc: string }> }).__vvPrintFrames[0]!.srcdoc
    );
    expect(srcdoc).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(srcdoc).toMatch(/--vv-code-font:\s*[^;\n]*ExportFont[^;\n]*;/);
    expect(srcdoc).toMatch(/--vv-code-font-size:\s*16px;/);
    const pdfProbe = await probeExportHtml(page, srcdoc);
    expect(pdfProbe.copyBadgeBtn).toBe(0);
    expect(pdfProbe.toggle).toBe(0);
    expect(pdfProbe.mediaLoadBtn).toBe(0);
    expect(pdfProbe.katex).toBe(2);
    expect(pdfProbe.mermaidSvg).toBe(1);
    expect(srcdoc).not.toContain('meta-export-btn');
  });
});

/**
 * EXP-COMB-02..05 导出组合子态（2026-12-23 残余收口 Task 14，M-C7/M-C8 补锚）：
 * 主干（EXP-COMB-01：字体变量 + 字号 + @page A4 + 无交互壳）之外的四个组合子态——
 * 已放行外链图导出策略（M-C7）、搜索高亮态、图表源码视图态、打印不可用降级（M-C8）。
 * 与主干分工：本 describe 只锚「导出克隆文档对运行态的组合保真/策略分流」，不复测
 * 主干已锁的自包含性与壳剥离全断言面（probe 只取本条判据所需字段）。
 */
test.describe('b-md-export 导出组合子态（EXP-COMB-02..05，M-C7/M-C8）', () => {
  /** 打印 srcdoc 探针（「导出 PDF」用例同款：MutationObserver 创建即记录，免 remove 时序） */
  function addPrintProbe(page: Page): void {
    void page.addInitScript(() => {
      const w = window as unknown as { __vvPrintFrames?: Array<{ srcdoc: string; removed: boolean }> };
      w.__vvPrintFrames = [];
      new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of Array.from(m.addedNodes)) {
            if (!(n instanceof HTMLIFrameElement) || !n.hasAttribute('srcdoc')) continue;
            const rec = { srcdoc: n.getAttribute('srcdoc') ?? '', removed: false };
            w.__vvPrintFrames!.push(rec);
            const timer = setInterval(() => {
              if (!n.isConnected) {
                rec.removed = true;
                clearInterval(timer);
              }
            }, 25);
            setTimeout(() => clearInterval(timer), 60_000);
          }
        }
      }).observe(document, { childList: true, subtree: true });
    });
  }

  /** srcdoc 探针读取（removed 计数 ≥ n 等待 onload 已跑 = print 已尝试） */
  async function waitPrintRemoved(page: Page, n: number): Promise<void> {
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as { __vvPrintFrames: Array<{ removed: boolean }> }).__vvPrintFrames.filter(
                (f) => f.removed
              ).length,
            n
          ),
        { timeout: 30_000 }
      )
      .toBeGreaterThanOrEqual(n);
  }

  // ── EXP-COMB-02（M-C7 已放行外链图导出策略）─────────────────────────────
  // 策略面（markdownExport.ts resolveExportImage）：外域 http(s) 返回 null 不强拉
  //（CORS 不可控）→ collectExportHtml 的 inlineImages 对 null 保留原 URL。故「已放行
  // 外链图」导出的契约 = 原外链 URL 原样保留（不 data URI 化、不剥除），且产品装配
  // 阶段对该 URL **零 fetch 强拉**（与本地图 blob→data URI 内联形成策略分流判据）。
  // 「零强拉」按请求形态判（fetch/xhr ≠ image 元素加载）：导出克隆 img 换属主文档
  // 的重载与 PDF srcdoc 文档加载外链 img 均为 image 形态（判据依据见用例内注）。
  test.describe('EXP-COMB-02 已放行外链图导出策略（M-C7）', () => {
    // 外域 mock 经 page.route 下发：阻断 SW 防 SW fetch 绕过 route 触发真实 DNS（域惯例）
    test.use({ serviceWorkers: 'block' });

    test('已放行外链图导出：HTML 与 PDF srcdoc 均保留原外链 URL（不内联不剥除），导出装配零追加请求', async ({
      page
    }) => {
      test.setTimeout(120_000);
      // mediaHits 全量计数（含 img 元素加载）；mediaFetches 只计**非 image 形态**
      //（fetch/xhr 等）——产品装配面（resolveExportImage）是 fetch 通道，img 元素
      // 加载不是。img 加载的噪声源有两处且不可从断言面排除：① 导出克隆 DOMParser
      // 文档的 img 节点换属主文档触发 Chromium 的 update-the-image-data 重载
      //（browser 行为，非产品代码）；② PDF srcdoc iframe 的真实文档加载外链 img
      //（打印预览面语义）。故「产品零强拉」判据只认 fetch 形态。
      let mediaHits = 0;
      let mediaFetches = 0;
      await page.route('https://media.mock/**', (route) => {
        mediaHits += 1;
        if (route.request().resourceType() !== 'image') mediaFetches += 1;
        return route.fulfill({
          status: 200,
          headers: { 'content-type': 'image/png', 'access-control-allow-origin': '*' },
          body: Buffer.from(PIXEL_PNG_B64, 'base64')
        });
      });
      addPrintProbe(page);

      const DOC = [
        '# 已放行外链图导出策略',
        '',
        '![本地图](./local-comb02.png)',
        '',
        '![已放行外链图](https://media.mock/allowed-comb02.png)',
        ''
      ].join('\n');
      await injectDir(page, [
        { name: 'comb02.md', content: DOC },
        { name: 'local-comb02.png', type: 'image/png', b64: PIXEL_PNG_B64, content: '' }
      ]);
      await openTreeFile(page, 'comb02.md');
      const md = page.locator('.vv-markdown');
      await expect(md).toBeVisible({ timeout: 20_000 });

      // manual 档先放行外链图（「已放行」前提；本地图 blob 解析不受影响）
      await expect(md.locator('img[data-vv-blocked-external]')).toHaveCount(1);
      await md.getByRole('button', { name: '加载图片：media.mock' }).click();
      const extImg = md.locator('img[src="https://media.mock/allowed-comb02.png"]');
      await expect(extImg).toHaveCount(1);
      await expect
        .poll(async () => extImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
        .toBeGreaterThan(0);
      await expect(md.locator('img[src^="blob:"]')).toHaveCount(1);
      await expect(md.locator('.md-ext-media')).toHaveCount(0);
      expect(mediaHits).toBe(1); // 放行恰一条请求（img 元素加载，image 形态）

      // ── HTML 导出：外链 URL 原样保留（策略分流判据：本地图内联 data URI、外链不内联）──
      await openExportArea(page);
      const download = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        page.locator('.meta-export-btn', { hasText: '导出 HTML' }).click()
      ]).then(([d]) => d);
      expect(download.suggestedFilename()).toBe('comb02.html');
      const html = readFileSync(await download.path(), 'utf-8');
      const probe = await page.evaluate((src) => {
        const doc = new DOMParser().parseFromString(src, 'text/html');
        return {
          srcs: Array.from(doc.querySelectorAll('img')).map((i) => i.getAttribute('src') ?? ''),
          blocked: doc.querySelectorAll('img[data-vv-blocked-external]').length,
          shells: doc.querySelectorAll('.md-ext-media').length
        };
      }, html);
      expect(probe.srcs).toEqual([
        expect.stringMatching(/^data:image\/png;base64,/), // 本地图：blob→data URI 内联
        'https://media.mock/allowed-comb02.png' // 外链图：原 URL 原样保留
      ]);
      expect(probe.blocked).toBe(0);
      expect(probe.shells).toBe(0);
      // 导出装配零强拉：resolveExportImage 对外域直接 null（返回 null，不经 fetch 通道）
      expect(mediaFetches).toBe(0);

      // ── PDF 打印模板：同策略（打印源=导出装配同链），外链 URL 同样保留 ──
      await page.locator('.meta-export-btn', { hasText: '导出 PDF' }).click();
      await waitPrintRemoved(page, 1);
      const srcdoc = await page.evaluate(
        () => (window as unknown as { __vvPrintFrames: Array<{ srcdoc: string }> }).__vvPrintFrames[0]!.srcdoc
      );
      expect(srcdoc).toContain('@page { size: A4 portrait; margin: 12mm; }');
      expect(srcdoc).toContain('src="https://media.mock/allowed-comb02.png"');
      expect(srcdoc).toContain('data:image/png;base64,');
      expect(mediaFetches).toBe(0); // PDF 装配同链同策略（零强拉）
    });
  });

  // ── EXP-COMB-03（M-C8 搜索高亮态导出）───────────────────────────────────
  // getExportDocument 克隆的是挂载后 DOM——搜索 mark（mark.vv-search-hit / active
  // 变体）是 DOM 的一部分且不在剥离清单（STRIP_SELECTORS 无 mark），导出快照按当
  // 前高亮态保真。Esc/清空会还原包裹（domSearch.restore），故导出必须在高亮态在场
  // 时点击（本条即锚「高亮态在场 → 产物携带同态」的现状契约）。
  test('EXP-COMB-03 导出 × 搜索高亮态：HTML 产物携带 mark.vv-search-hit 与 active 变体（与实时 DOM 同态）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await openSampler(page);
    await openExportArea(page);

    // 文件内搜索（FSEARCH 通道：/ 开面板 → 输词 → Enter 步进置 active）
    await page.keyboard.press('/');
    await expect(page.locator('.vv-search-panel')).toBeVisible();
    await page.keyboard.insertText('质能方程');
    await expect(page.locator('.vv-search-count')).toHaveText('1/1', { timeout: 10_000 });
    await expect(page.locator('.vv-markdown mark.vv-search-hit')).toHaveCount(1);
    await page.keyboard.press('Enter'); // gotoMatch(0)：active 变体上屏
    await expect(page.locator('.vv-markdown mark.vv-search-hit-active')).toHaveCount(1);

    // 高亮态在场时导出：产物携带同态（计数与实时 DOM 一致）
    const live = await page.evaluate(() => ({
      hits: document.querySelectorAll('.vv-markdown mark.vv-search-hit').length,
      active: document.querySelectorAll('.vv-markdown mark.vv-search-hit-active').length
    }));
    const download = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('.meta-export-btn', { hasText: '导出 HTML' }).click()
    ]).then(([d]) => d);
    const html = readFileSync(await download.path(), 'utf-8');
    const probe = await page.evaluate((src) => {
      const doc = new DOMParser().parseFromString(src, 'text/html');
      return {
        hits: doc.querySelectorAll('mark.vv-search-hit').length,
        active: doc.querySelectorAll('mark.vv-search-hit-active').length,
        hitText: doc.querySelector('mark.vv-search-hit')?.textContent ?? ''
      };
    }, html);
    expect(probe.hits).toBe(live.hits);
    expect(probe.hits).toBeGreaterThan(0);
    expect(probe.active).toBe(live.active);
    expect(probe.active).toBe(1);
    expect(probe.hitText).toBe('质能方程');
    // 面板仍开（导出点击不关面板、不清高亮——Esc 才还原），产物标题不受影响
    await expect(page.locator('.vv-search-panel')).toBeVisible();
  });

  // ── EXP-COMB-04（M-C8 图表源码视图态导出）───────────────────────────────
  // stripInteractiveShells 对图表 wrapper 按**视图可见性**分叉：默认视图态剥源码面板
  // （.md-diagram-source 不在产物）；源码视图态（.md-diagram-view 带 hidden）是唯一
  // 内容 → 保留。本条两段导出对照把分叉钉死。
  test('EXP-COMB-04 导出 × 图表源码视图态：视图态剥源码面板、源码态保留源码面板（toggle 两态均剥）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await openSampler(page);
    await openExportArea(page);
    const wrap = page.locator('.vv-markdown .md-diagram').first();
    await expect(wrap.locator('.md-diagram-view svg')).toBeVisible({ timeout: 30_000 });

    // ① 默认视图态导出：源码面板剥净（视图可见 → 面板是切换备胎）
    const download1 = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('.meta-export-btn', { hasText: '导出 HTML' }).click()
    ]).then(([d]) => d);
    const probe1 = await page.evaluate((src) => {
      const doc = new DOMParser().parseFromString(src, 'text/html');
      return {
        source: doc.querySelectorAll('.md-diagram-source').length,
        view: doc.querySelectorAll('.md-diagram-view').length,
        toggle: doc.querySelectorAll('.md-diagram-toggle').length
      };
    }, readFileSync(await download1.path(), 'utf-8'));
    expect(probe1.source).toBe(0);
    expect(probe1.view).toBe(1);
    expect(probe1.toggle).toBe(0); // 交互壳剥净（STRIP_SELECTORS 主干判据的对照面）

    // ② 切源码视图（toggle → view hidden、source 可见）再导出：源码面板保留。
    // toggle 前先收右抽屉（窄视口抽屉开着时内容区被遮罩盖住，toggle 点击必超时）；
    // 导出前再拉出抽屉（窄视口下导出钮在抽屉内，offscreen 不可点）。
    await ensureRightDrawer(page, false);
    await wrap.locator('.md-diagram-toggle').click();
    await expect(wrap.locator('.md-diagram-source')).toBeVisible();
    await expect(wrap.locator('.md-diagram-view')).toBeHidden();
    const liveSource = await wrap.locator('.md-diagram-source code').textContent();
    await ensureRightDrawer(page, true);
    await expect(page.locator('.meta-export-btn', { hasText: '导出 HTML' })).toBeVisible();
    const download2 = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('.meta-export-btn', { hasText: '导出 HTML' }).click()
    ]).then(([d]) => d);
    const probe2 = await page.evaluate((src) => {
      const doc = new DOMParser().parseFromString(src, 'text/html');
      return {
        source: doc.querySelectorAll('.md-diagram-source').length,
        sourceText: doc.querySelector('.md-diagram-source code')?.textContent ?? '',
        view: doc.querySelectorAll('.md-diagram-view').length,
        toggle: doc.querySelectorAll('.md-diagram-toggle').length
      };
    }, readFileSync(await download2.path(), 'utf-8'));
    expect(probe2.source).toBe(1);
    expect(probe2.sourceText).toBe(liveSource); // 快照保真（源码文本逐字一致）
    expect(probe2.view).toBe(1); // 隐藏视图一并保留（hidden 形态在产物中维持）
    expect(probe2.toggle).toBe(0);
  });

  // ── EXP-COMB-05（M-C8 打印不可用降级）───────────────────────────────────
  // printDocument 的降级通道（printAvailable 特性检测 → catch → onUnavailable 通知，
  // 不静默）：headless 环境 print 恒可用、降级分支黑盒不可达 → addInitScript 把
  // srcdoc iframe 的 contentWindow 读面置 null（仅本用例页面作用域；hasAttribute
  // ('srcdoc') 条件收窄，产品其他 iframe 面不受影响），printAvailable(null) 命中
  // 「print 非函数」→ 降级通知。断言：srcdoc 探针记录到装配成品（降级发生在真实
  // 打印链路上）+ 通知文案上屏（i18n viewer.export.printUnavailable）。
  test('EXP-COMB-05 导出 × 打印不可用降级：print 特性缺失走 onUnavailable 通知（不静默），srcdoc 成品已装配', async ({
    page
  }) => {
    test.setTimeout(120_000);
    addPrintProbe(page);
    // 仅 srcdoc iframe 的 contentWindow 读面置 null（printAvailable 探测点）；
    // 其他 iframe（本用例无）走原 getter 不受影响
    await page.addInitScript(() => {
      const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        get(this: HTMLIFrameElement) {
          if (this.hasAttribute('srcdoc')) return null;
          return desc ? desc.get!.call(this) : null;
        }
      });
    });
    await openSampler(page);
    await openExportArea(page);
    await page.locator('.meta-export-btn', { hasText: '导出 PDF' }).click();
    // 降级通知上屏（printStarted 先行、onload 后 onUnavailable 覆写为终态文案）
    await expect(page.locator('.meta-export-notice')).toContainText('无法唤起打印', { timeout: 30_000 });
    // 降级发生在真实装配链上：srcdoc 探针记录到成品且生命周期走完（onload→finally remove）
    await waitPrintRemoved(page, 1);
    const srcdoc = await page.evaluate(
      () => (window as unknown as { __vvPrintFrames: Array<{ srcdoc: string }> }).__vvPrintFrames[0]!.srcdoc
    );
    expect(srcdoc).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(srcdoc).toContain('data:font/woff2;base64,');
    // 不静默的第二判据：printStarted 文案被终态覆写（同一 notice 元素不再含「已唤起」）
    await expect(page.locator('.meta-export-notice')).not.toContainText('已唤起系统打印');
  });
});
