// uiTexts.test.ts — 管线 UI 文案（PipelineUiTexts）四态（L1 族④，closure Task 12）：
// 包内英文缺省 / 模块缝注入取注入值 / 传 null 恢复缺省 / 渲染输出取注入值（管线切换
// 钮与复制徽标、enrich 外域媒体与 wikilink 降级与懒加载占位、导出 TOC 标题）。
//
// 双面契约（frontend-conventions §5 边界⑥）：包单测锚**包内英文缺省**，app 侧注入链
// 渲染由 apps/web（装配点 viewer.ts）与 apps/vscode（assemble.ts）承接——两端各自注入
// 目录值，zh 目录值与被替换的中文字面量逐字节等价（§3.2）→ zh locale 渲染输出零变化
// （既有 e2e 中文锚「图」「源码」「加载视频」等不翻）。
//
// 注入缝为模块级单例（setMarkdownUiTexts；getter 读取时刻求值——resolveUiTexts/
// markdownUiText 每次调用现取当下 locale），管线期 ctx.ui 仍为实例级覆盖（优先级最高：
// 缺省 < 模块缝 < ctx.ui）。afterEach 复位——否则一次注入后包内测试全被污染。
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_UI_TEXTS,
  markdownUiText,
  resolveUiTexts,
  runPipeline,
  setMarkdownUiTexts,
  type PipelineCtx
} from '../src/pipeline';
import { collectExportHtml } from '../src/export';
import { enrichMarkdownDom, __resetExternalMediaSessionForTest as resetSession } from '../src/enrich';

/** sentinel 值表（非目录值——机制断言专用：注入求值/复位/渲染接线面；
 * zh 值面由 app 侧 packageUiTexts.test.ts 直读 catalogs md.* 钉住）。 */
const SENTINEL = {
  copyTitle: 'SENTINEL-copy-title',
  copyLabel: 'SENTINEL-copy-label',
  diagramLabel: 'SENTINEL-diagram-label',
  sourceLabel: 'SENTINEL-source-label',
  externalMediaTitle: ({ host }: { host: string }) => `SENTINEL-ext-media: ${host}`,
  wikilinkUnsupportedTitle: 'SENTINEL-wikilink-unsupported',
  lazyVideo: 'SENTINEL-lazy-video',
  lazyLoadAria: ({ label, host }: { label: string; host: string }) => `SENTINEL-lazy-aria: ${label}/${host}`,
  tocTitle: 'SENTINEL-toc-title'
};
const sentinelGetter = () => SENTINEL;

afterEach(() => {
  setMarkdownUiTexts(null);
  resetSession();
});

const baseCtx: PipelineCtx = { highlightFence: async () => null };

function docOf(html: string): Document {
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = html;
  return doc;
}

describe('PipelineUiTexts 注入缝四态（L1 族④）', () => {
  it('①缺省为包内英文（独立消费方拿英文；apps/web 与 apps/vscode 恒注入目录值）', () => {
    expect(DEFAULT_UI_TEXTS.diagramLabel).toBe('Diagram');
    expect(DEFAULT_UI_TEXTS.sourceLabel).toBe('Source');
    expect(DEFAULT_UI_TEXTS.copyTitle).toBe('Click to copy code');
    expect(DEFAULT_UI_TEXTS.copyLabel).toBe('Copy');
    expect(DEFAULT_UI_TEXTS.copiedLabel).toBe('Copied');
    expect(DEFAULT_UI_TEXTS.copyFailedLabel).toBe('Copy failed');
    expect(DEFAULT_UI_TEXTS.wikilinkUnsupportedTitle).toBe('Cross-file wikilinks are not supported');
    expect(DEFAULT_UI_TEXTS.lazyVideo).toBe('Load video');
    expect(DEFAULT_UI_TEXTS.lazyAudio).toBe('Load audio');
    expect(DEFAULT_UI_TEXTS.lazyImage).toBe('Load image');
    expect(DEFAULT_UI_TEXTS.tocTitle).toBe('Table of contents');
    // 模板键（externalMediaTitle/lazyLoadAria）缺省英文：经 markdownUiText params 槽求值
    expect(markdownUiText('externalMediaTitle', { host: 'e.example' })).toBe(
      'External media: e.example (click to play to start the request)'
    );
    expect(markdownUiText('lazyLoadAria', { label: 'Load video', host: 'e.example' })).toBe(
      'Load video: e.example'
    );
    // resolveUiTexts 合并态同面（kroki/official 错误卡文案函数族 T6 已码化，不在本面）
    const ui = resolveUiTexts(baseCtx);
    expect(ui.diagramLabel).toBe('Diagram');
    expect(ui.copyTitle).toBe('Click to copy code');
  });

  it('②模块缝注入后取注入值（sentinel）；ctx.ui 实例级覆盖优先级最高', () => {
    setMarkdownUiTexts(sentinelGetter);
    expect(markdownUiText('diagramLabel')).toBe('SENTINEL-diagram-label');
    expect(markdownUiText('sourceLabel')).toBe('SENTINEL-source-label');
    expect(markdownUiText('wikilinkUnsupportedTitle')).toBe('SENTINEL-wikilink-unsupported');
    expect(markdownUiText('lazyVideo')).toBe('SENTINEL-lazy-video');
    expect(markdownUiText('tocTitle')).toBe('SENTINEL-toc-title');
    expect(markdownUiText('externalMediaTitle', { host: 'e.example' })).toBe(
      'SENTINEL-ext-media: e.example'
    );
    expect(markdownUiText('lazyLoadAria', { label: 'L', host: 'e.example' })).toBe(
      'SENTINEL-lazy-aria: L/e.example'
    );
    // resolveUiTexts 合并态取缝注入值；ctx.ui 同键实例覆盖再胜出
    expect(resolveUiTexts(baseCtx).diagramLabel).toBe('SENTINEL-diagram-label');
    expect(resolveUiTexts({ ...baseCtx, ui: { diagramLabel: 'CTX-UI-label' } }).diagramLabel).toBe('CTX-UI-label');
  });

  it('③传 null 恢复英文缺省（复位语义，否则包内测试全被污染；注 sentinel → 解绑 → 回缺省）', () => {
    setMarkdownUiTexts(sentinelGetter);
    expect(markdownUiText('diagramLabel')).toBe('SENTINEL-diagram-label');
    setMarkdownUiTexts(null);
    expect(markdownUiText('diagramLabel')).toBe('Diagram');
    expect(resolveUiTexts(baseCtx).sourceLabel).toBe('Source');
  });

  it('④渲染输出：管线切换钮/复制徽标（缺省英文 → 注入 zh「图」「源码」e2e 锚）', async () => {
    const fence = (lang: string, body: string): Document => {
      const doc = docOf('');
      const pre = doc.createElement('pre');
      const code = doc.createElement('code');
      code.className = `language-${lang}`;
      code.textContent = body;
      pre.appendChild(code);
      doc.body.appendChild(pre);
      return doc;
    };
    // 缺省英文（无注入；modeOf=kroki 生成 toggle，初始词 sourceLabel）
    const enDoc = fence('plantuml', 'a -> b');
    await runPipeline(enDoc, {
      ...baseCtx,
      diagram: { krokiHost: 'https://k', mermaidTheme: 'default', modeOf: () => 'kroki' }
    });
    expect((enDoc.querySelector('.md-diagram-toggle') as HTMLElement).textContent).toBe('Source');
    // 注入 sentinel：切换钮初始 sourceLabel、点击后 diagramLabel（渲染接线读缝；
    // zh 值面归 app 侧锚，e2e 中文锚「图」「源码」由装配 + app 测试承接）
    const sentinelDoc = fence('plantuml', 'a -> b');
    setMarkdownUiTexts(sentinelGetter);
    await runPipeline(sentinelDoc, {
      ...baseCtx,
      diagram: { krokiHost: 'https://k', mermaidTheme: 'default', modeOf: () => 'kroki' }
    });
    const toggle = sentinelDoc.querySelector('.md-diagram-toggle') as HTMLElement;
    expect(toggle.textContent).toBe('SENTINEL-source-label');
    toggle.click();
    expect(toggle.textContent).toBe('SENTINEL-diagram-label');
    // 复制徽标：title=copyTitle、无语言词=copyLabel
    const copyDoc = docOf('<pre><code>const x = 1;</code></pre>');
    await runPipeline(copyDoc, baseCtx);
    const badge = copyDoc.querySelector('.md-code-lang') as HTMLElement;
    expect(badge.getAttribute('title')).toBe('SENTINEL-copy-title');
    expect(badge.textContent).toBe('SENTINEL-copy-label');
  });
});

describe('enrich/export 消费点取词（markdownUiText 单通道）', () => {
  it('缺省英文：外域媒体 title / wikilink 降级 title / 懒加载按钮文案与 aria / 导出 TOC 标题', async () => {
    const doc = docOf(
      `<img data-vv-external-src="https://e.example/clip.mp4">` +
        `<p>[[Other.md]]</p>` +
        `<h1 id="user-content-top">T</h1>`
    );
    enrichMarkdownDom(doc);
    expect((doc.querySelector('button.md-ext-media-load') as HTMLElement).textContent).toBe('Load video');
    expect(doc.querySelector('button.md-ext-media-load')!.getAttribute('aria-label')).toBe(
      'Load video: e.example'
    );
    expect(doc.querySelector('span.md-wikilink-dead')!.getAttribute('title')).toBe(
      'Cross-file wikilinks are not supported'
    );
    const exported = await collectExportHtml(doc, {
      title: 't',
      styleCss: '',
      resolveImage: async () => null
    });
    expect(exported).toContain('Table of contents');
    expect(exported).not.toContain('目录');
  });

  it('注入 sentinel：同面取注入值（渲染输出读缝；zh 值面归 app 侧锚）', async () => {
    setMarkdownUiTexts(sentinelGetter);
    const doc = docOf(
      `<img data-vv-external-src="https://e.example/clip.mp4">` +
        `<img data-vv-external-src="https://e.example/a.mp3">` +
        `<img data-vv-external-src="https://e.example/p.png">` +
        `<img src="https://e.example/v.mp4" alt="clip">` +
        `<p>[[Other.md]]</p>` +
        `<h1 id="user-content-top">T</h1>`
    );
    enrichMarkdownDom(doc);
    const btns = Array.from(doc.querySelectorAll('button.md-ext-media-load')) as HTMLElement[];
    expect(btns.map((b) => b.textContent)).toEqual([
      'SENTINEL-lazy-video',
      'Load audio',
      'Load image'
    ]);
    expect(btns[0]!.getAttribute('aria-label')).toBe('SENTINEL-lazy-aria: SENTINEL-lazy-video/e.example');
    expect(doc.querySelector('video')!.getAttribute('title')).toBe(
      'SENTINEL-ext-media: e.example'
    );
    expect(doc.querySelector('span.md-wikilink-dead')!.getAttribute('title')).toBe(
      'SENTINEL-wikilink-unsupported'
    );
    const exported = await collectExportHtml(doc, {
      title: 't',
      styleCss: '',
      resolveImage: async () => null
    });
    expect(exported).toContain('SENTINEL-toc-title');
  });
});
