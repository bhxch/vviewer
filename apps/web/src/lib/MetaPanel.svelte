<script lang="ts">
  // 元数据面板（BUG-04 兑付 M4 占位）：读 metaStore 的模块级状态展示当前活动
  // 文件的名称/大小/编码/语言/行数/来源。数据由 ViewerPane 渲染实例的 getMeta
  // 写入（code 含行列；媒体/图片等渲染器至少大小与编码），错误卡片/tab 空时显示占位。
  // 「打开方式」下拉（C 项入口 B）：候选与选中态自激活 tab 直接计算（TabBar 同款
  // rendererCandidatesOfTab，spec 2026-10-23 §3.2 常驻）——不随 meta 实例出现/消失，
  // 无 meta 实例路径（store.read 失败卡片、清理空态）恒可用；change 经
  // tabStore.setRendererOverride 写 override（选「自动」= null 清 override 回自动
  // 路由）——rev++ 复用渲染 effect 重跑通道即时生效。metaStore 的 fileMeta.openWith
  // 上行通道保留仅作回显兜底，本组件 UI 不再读它。
  // 「数据检查器」区块（hex 增强 Task 3）：值表与光标偏移来自 fileMeta.inspector
  // （ViewerPane 轮询 hex 实例 getInspector 上行）；字节序 select 写 inspectorBus
  // （模块级 $state 总线下行，ViewerPane 探测 hex 实例 setLittle 透传——本组件
  // 无 props 是 C 项约束）。样式在 app.css（区块全局类，与 .meta-list 同层）。
  import { fileMeta, setInspectorLittle, exportState, getExportDoc } from './metaStore.svelte';
  import { tabStore } from './openFlow.svelte';
  import { MORE_RENDERER_ID, LESS_RENDERER_ID, rendererCandidatesOfTab } from './RendererPickerMenu';
  import { detectableLanguageNames } from '@bhxch/vviewer-highlight';
  import { registry } from './viewer';
  import { hasGrammar } from './highlightClient';
  import { t } from './i18n/index.svelte';
  import {
    collectExportHtml,
    collectPrintHtml,
    exportBaseCss
  } from '@bhxch/vviewer-render-text/markdown/export';
  import {
    downloadExport,
    exportFileName,
    printDocument,
    repaintMermaidForPrint,
    resolveExportImage
  } from './markdownExport';

  /** 手选打开方式（MetaPanel 由 AppShell 渲染、非 ViewerPane 子组件，故回调
   * 经 tabStore 单例直连而非 prop 下传）：'' = 自动（清 override），其余写 override */
  function onOpenWith(id: string): void {
    const tab = tabStore.list.find((t) => t.active);
    if (!tab) return;
    tabStore.setRendererOverride(tab.id, id === '' ? null : id);
  }

  // ---------- 媒体时长行（D10 B-12）：fileMeta.duration 秒 → 显示串 ----------
  // ≥1s 取整 m:ss（满 1h 进 h:mm:ss，mm:ss 通式的超时进位）；<1s 走目录秒档
  // （zh「0.2 秒」/ en「0.2 s」——亚秒值无 mm:ss 形态，恒为 0:00 失去信息）。

  /** 秒 → `h:mm:ss` / `m:ss`（向下取整：0.16s 之外的亚秒不四舍五入进分钟位） */
  function clockText(sec: number): string {
    const total = Math.floor(sec);
    const two = (n: number): string => String(n).padStart(2, '0');
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
  }

  /** 时长显示值（秒）：亚秒走目录秒档（toFixed(1)），其余 mm:ss 通式 */
  function durationText(sec: number): string {
    return sec < 1 ? t('viewer.meta.durationSubSecond', { seconds: sec.toFixed(1) }) : clockText(sec);
  }

  /** 打开方式候选（spec §3.2 常驻）：自激活 tab 直接计算（TabBar 同款），不随
   * meta 实例出现/消失——metaStore 上行仅作回显兜底。rendererCandidatesOfTab
   * 返回候选数组，此处聚合成 select 所需的 {current, manual, options, all} 形状：
   * current 取候选中的 current 项（override id 未注册被守卫滤除时落「自动」），
   * manual 沿用 openWithOf 语义（override 存在即手动，含未注册 id 场景）；
   * all 为 registry 全量（本组件不经 openWithOf，就地补「更多渲染器」展开面）。 */
  const openWithUi = $derived.by(() => {
    const tab = tabStore.list.find((t) => t.active);
    if (!tab) return null;
    const candidates = rendererCandidatesOfTab(registry, tab);
    return {
      options: candidates,
      current: candidates.find((c) => c.current)?.id ?? '',
      manual: tab.overrideRenderer !== undefined,
      all: registry.all().map((r) => ({ id: r.id, label: r.label }))
    };
  });

  /** 展开态（议题一 §2.2）：select 内就地切换受限候选 ↔ 全量候选，组件局部不持久化 */
  let openWithExpanded = $state(false);

  // 展开态随激活 tab 切换复位（终审 M-5）：展开面是「当前 tab 全量候选」的临时
  // 视图，切 tab 不复位会把上一 tab 的展开态残留到下一 tab。effect 依赖=激活 tab
  // id（runes 下读 tabStore 深代理自动追踪），复位写的是非依赖的展开态——无自读
  // 自写环；挂载首跑即复位为 false（初值同值，零副作用）。
  $effect(() => {
    void tabStore.list.find((t) => t.active)?.id;
    openWithExpanded = false;
  });

  const openWithOptions = $derived.by(() => {
    const ow = openWithUi;
    if (!ow) return [];
    if (openWithExpanded) {
      return [
        { id: '', label: t('viewer.openwith.auto') },
        ...ow.all,
        { id: LESS_RENDERER_ID, label: t('viewer.openwith.less') }
      ];
    }
    return [...ow.options, { id: MORE_RENDERER_ID, label: t('viewer.openwith.more') }];
  });

  function onOpenWithChange(id: string): void {
    if (id === MORE_RENDERER_ID) { openWithExpanded = true; return; }
    if (id === LESS_RENDERER_ID) { openWithExpanded = false; return; }
    onOpenWith(id);
  }

  // ---------- 语言行（renderer-lang-override spec §4.2，Task 5）：手动高亮语言主入口 ----------
  // datalist 候选（detectableLanguageNames，grammar 清单 canonical 名字典序）随组件
  // 一次性取值——语言表静态，非响应式；宽松透传不校验（引擎链自兜底）。显示值/
  // 「（手动）」徽标自激活 tab 的 overrideLang 派生（openWithUi 同款 tab 侧直读，
  // 不随 meta 实例出现/消失）；提交走 setHighlightLang（'' = null 清除回自动检测，
  // rev++ 复用渲染 effect 重跑通道）。highlightAuto 嗅探结果不回写本行（既有现状，
  // spec 注记不动）——fileMeta.lang 仅作 placeholder 回显自动检测值。
  // spec E 修 2：候选 grammar 前置（中间名 all，防 TDZ 自引与重复声明——评审 F3）：
  // 当前资产清单内语言排前（手动切到清单内语言即 tree-sitter 可用），清单外在后；
  // 两组各保字典序。清单未就绪（hasGrammar fail-open 恒 true）退化为原字典序。

  /** datalist 候选集（一次性）：语言表静态，无响应式需求 */
  const all = detectableLanguageNames();
  const grammarFirst: string[] = [];
  const rest: string[] = [];
  all.forEach((n) => (hasGrammar(n) ? grammarFirst : rest).push(n));
  const langNames = [...grammarFirst, ...rest]; // 组内字典序不变

  /** 语言行显示值/徽标（激活 tab 侧派生，openWithUi 同款）：无 override 时 input
   * 留空，placeholder 回显自动检测语言（fileMeta.lang，嗅探不回写面） */
  const langOverrideUi = $derived.by(() => {
    const tab = tabStore.list.find((t) => t.active);
    return {
      value: tab?.overrideLang ?? '',
      active: tab?.overrideLang !== undefined
    };
  });

  /** 语言行提交（Task 5）：trim 为空 = 清 override 回自动检测（null），否则原值
   * 宽松透传（不校验候选集——datalist 仅建议，引擎链对未知语言自兜底） */
  function onLangCommit(raw: string): void {
    const tab = tabStore.list.find((t) => t.active);
    if (!tab) return;
    tabStore.setHighlightLang(tab.id, raw.trim() === '' ? null : raw);
  }

  // ---------- 导出动作区（md-export Task 2，spec 2026-10-19 §6/§7） ----------
  // 可见性走 metaStore.exportState.available（markdown 实例 getExportDocument 句柄
  // 可得性，ViewerPane 上行）；两钮共享装配链：实例句柄取克隆 doc →（PDF 路径先
  // mermaid 浅色重画）→ collectExportHtml 自包含 HTML → HTML 钮 Blob 下载 / PDF 钮
  // collectPrintHtml 包打印模板经隐藏 iframe 唤起系统打印（二选一不并存的主路径，
  // 被策略拦截经 notice 降级提示不静默）。连点防抖用 exportBusy。

  let exportBusy = $state(false);
  let exportNotice = $state('');

  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  /** 降级/结果提示（不静默）：4s 自动消退 */
  function showNotice(text: string): void {
    exportNotice = text;
    if (noticeTimer !== null) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      exportNotice = '';
      noticeTimer = null;
    }, 4000);
  }

  /** 导出样式合成（spec §6）：基础排版单源常量（export.ts exportBaseCss）+ 当前
   * 生效主题两块（style#vv-code-theme 的 --vv-ts-* 与 --hljs-* 及 UI vars，与预留
   * 的 style#vv-font——字体系统落地后自动带上，缺节点跳过）。 */
  function currentStyleCss(): string {
    const parts = [exportBaseCss];
    for (const id of ['vv-code-theme', 'vv-font']) {
      const el = document.getElementById(id) as HTMLStyleElement | null;
      if (el?.textContent) parts.push(el.textContent);
    }
    return parts.join('\n');
  }

  /** 克隆 doc 的亮暗标记（exportBaseCss 暗块键 html[data-vv-mode]）：取当前注入
   * 的代码主题节点 dataset.mode（theme.ts applyAppearance 写入），缺失回退亮色。
   * data-theme-mode 同步打标（终审 I1）：注入主题文本的选择器含
   * :root[data-theme-mode="dark"] 提权形态（theme.ts THEME_ROOT_SELECTOR，0,2,0），
   * 只打 data-vv-mode 时注入文本仅裸 :root（0,1,0）生效，暗色下变量会被
   * exportBaseCss 的 (0,2,0) 暗块默认值压制——双属性使注入块以同特异性 + 文档序
   * 在后（currentStyleCss 中 exportBaseCss 先行）稳定胜出。 */
  function stampMode(doc: Document): void {
    const mode = (document.getElementById('vv-code-theme') as HTMLStyleElement | null)?.dataset.mode;
    doc.documentElement.setAttribute('data-vv-mode', mode === 'dark' ? 'dark' : 'light');
    doc.documentElement.setAttribute('data-theme-mode', mode === 'dark' ? 'dark' : 'light');
  }

  /** 共享装配：模式标记 + 基础/主题样式 + KaTeX 排印样式（Task 2b 全嵌上限形态，
   * 惰性 chunk 点击才加载；装配失败降级为无排印不阻断导出）→ 自包含 HTML。 */
  async function assembleExportHtml(doc: Document): Promise<string> {
    stampMode(doc);
    let katexCss: string | undefined;
    try {
      katexCss = (await import('./katexExportCss')).buildKatexExportCss();
    } catch {
      katexCss = undefined; // 排印样式装配失败：与修复前的无排印形态一致
    }
    return collectExportHtml(doc, {
      title: fileMeta.name,
      styleCss: currentStyleCss(),
      katexCss,
      resolveImage: resolveExportImage
    });
  }

  async function onExportHtml(): Promise<void> {
    if (exportBusy) return;
    exportBusy = true;
    try {
      const doc = getExportDoc();
      if (!doc) {
        showNotice(t('viewer.export.snapshotUnavailable'));
        return;
      }
      const html = await assembleExportHtml(doc);
      downloadExport(html, exportFileName(fileMeta.name, 'html'));
      showNotice(t('viewer.export.htmlDone'));
    } catch (err) {
      showNotice(t('viewer.export.htmlFailed', { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      exportBusy = false;
    }
  }

  async function onExportPdf(): Promise<void> {
    if (exportBusy) return;
    exportBusy = true;
    try {
      // PDF 独立装配链：克隆 doc 先 mermaid 浅色重画（spec §7，HTML 导出保持当前
      // 主题 WYSIWYG 不走此步）再 collectExportHtml → collectPrintHtml 包打印模板
      const doc = getExportDoc();
      if (!doc) {
        showNotice(t('viewer.export.snapshotUnavailable'));
        return;
      }
      await repaintMermaidForPrint(doc);
      const printSource = await assembleExportHtml(doc);
      const printHtml = collectPrintHtml(printSource, { page: 'a4' });
      printDocument(printHtml, () => showNotice(t('viewer.export.printUnavailable')));
      showNotice(t('viewer.export.printStarted'));
    } catch (err) {
      showNotice(t('viewer.export.pdfFailed', { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      exportBusy = false;
    }
  }
</script>

<section class="meta-panel">
  <h2 class="meta-title">{t('viewer.meta.title')}</h2>
  {#if fileMeta.name}
    <dl class="meta-list">
      <div class="meta-row"><dt>{t('viewer.meta.nameRow')}</dt><dd class="meta-name">{fileMeta.name}</dd></div>
      <div class="meta-row">
        <dt>{t('viewer.meta.openWithRow')}</dt>
        <dd>
          {#if openWithUi}
            <select
              class="meta-openwith"
              aria-label={t('viewer.meta.openWithAria')}
              value={openWithUi.current}
              onchange={(e) => onOpenWithChange(e.currentTarget.value)}
            >
              {#each openWithOptions as opt (opt.id)}
                <option value={opt.id}>{opt.label}</option>
              {/each}
            </select>
            {#if openWithUi.manual}<span class="meta-openwith-manual">{t('viewer.lang.badgeManual')}</span>{/if}
          {/if}
        </dd>
      </div>
      {#if fileMeta.size !== null}
        <div class="meta-row"><dt>{t('viewer.meta.sizeRow')}</dt><dd>{t('viewer.meta.sizeBytes', { size: fileMeta.size })}</dd></div>
      {/if}
      {#if fileMeta.width !== null && fileMeta.height !== null}
        <div class="meta-row">
          <dt>{t('viewer.meta.dimensionsRow')}</dt>
          <dd>{t('viewer.meta.dimensionsValue', { width: fileMeta.width, height: fileMeta.height })}</dd>
        </div>
      {/if}
      {#if fileMeta.duration !== null}
        <div class="meta-row"><dt>{t('viewer.meta.durationRow')}</dt><dd>{durationText(fileMeta.duration)}</dd></div>
      {/if}
      {#if fileMeta.encoding}
        <div class="meta-row"><dt>{t('viewer.meta.encodingRow')}</dt><dd>{fileMeta.encoding}</dd></div>
      {/if}
      <div class="meta-row">
        <dt>{t('viewer.meta.langRow')}</dt>
        <dd>
          <input
            class="meta-lang-input"
            list="vv-lang-datalist"
            value={langOverrideUi.value}
            placeholder={fileMeta.lang ? t('viewer.lang.autoDetected', { lang: fileMeta.lang }) : t('viewer.lang.auto')}
            onchange={(e) => onLangCommit((e.currentTarget as HTMLInputElement).value)}
            aria-label={t('viewer.lang.inputAria')}
            spellcheck="false"
          />
          <datalist id="vv-lang-datalist">
            {#each langNames as n (n)}<option value={n}></option>{/each}
          </datalist>
          {#if langOverrideUi.active}<span class="meta-openwith-manual">{t('viewer.lang.badgeManual')}</span>{/if}
        </dd>
      </div>
      {#if fileMeta.lines !== null}
        <div class="meta-row"><dt>{t('viewer.meta.linesRow')}</dt><dd>{fileMeta.lines}</dd></div>
      {/if}
      {#if fileMeta.sourceLabel}
        <div class="meta-row"><dt>{t('viewer.meta.sourceRow')}</dt><dd>{fileMeta.sourceLabel}</dd></div>
      {/if}
    </dl>
    {#if fileMeta.inspector}
      <div class="meta-inspector">
        <div class="meta-inspector-head">
          <span class="meta-inspector-title">{t('viewer.inspector.title')}</span>
          <span class="meta-inspector-offset">@ 0x{fileMeta.inspector.offset.toString(16)}</span>
          <select
            class="meta-inspector-little"
            aria-label={t('viewer.inspector.endiannessAria')}
            value={fileMeta.inspector.little ? 'little' : 'big'}
            onchange={(e) => setInspectorLittle(e.currentTarget.value === 'little')}
          >
            <option value="little">{t('viewer.inspector.little')}</option>
            <option value="big">{t('viewer.inspector.big')}</option>
          </select>
        </div>
        <dl class="meta-list">
          {#each fileMeta.inspector.rows as row (row.label)}
            <div class={['meta-row', { 'meta-unavailable': !row.available }]}>
              <dt>{row.label}</dt><dd>{row.value}</dd>
            </div>
          {/each}
        </dl>
      </div>
    {/if}
    {#if fileMeta.name && exportState.available}
      <div class="meta-export">
        <span class="meta-export-title">{t('viewer.export.title')}</span>
        <div class="meta-export-actions">
          <button type="button" class="meta-export-btn" onclick={onExportHtml} disabled={exportBusy}>{t('viewer.export.html')}</button>
          <button type="button" class="meta-export-btn" onclick={onExportPdf} disabled={exportBusy}>{t('viewer.export.pdf')}</button>
        </div>
        {#if exportNotice}<p class="meta-export-notice" role="status">{exportNotice}</p>{/if}
      </div>
    {/if}
  {:else}
    <p class="meta-empty">{t('viewer.meta.empty')}</p>
  {/if}
</section>

<style>
  .meta-list {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: var(--vv-sp-2);
    font-size: var(--vv-fs-xs);
  }
  .meta-row {
    display: flex;
    gap: var(--vv-sp-6);
    min-width: 0;
  }
  .meta-row dt {
    color: var(--ui-fg-muted);
    flex: none;
    /* 列宽按最长标签「打开方式」（4 字 = 48px@fs-xs）校准：2.6em 曾迫使 dt 折行（§9） */
    width: 4em;
  }
  .meta-row dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .meta-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta-openwith {
    font: inherit;
    max-width: 100%;
  }
  .meta-lang-input {
    /* 语言行 datalist 输入（Task 5）：与打开方式 select 同排版（font 继承随右栏），
       宽度随 dd 余量收缩（窄面板不溢出） */
    font: inherit;
    max-width: 100%;
    width: 12em;
  }
  .meta-openwith-manual {
    color: var(--ui-fg-muted);
  }
</style>
