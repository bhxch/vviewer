<script lang="ts">
  // GlobalSearchPanel.svelte — 全局跨文件搜索面板（M6 T4）。AppShell 以
  // Ctrl+Shift+F 挂载：输入防抖 300ms → runGlobalSearch 路由（远程 ripgrep /
  // 前端内存 grep）→ 按文件分组列表（行内 query 高亮）→ 点击 addTab 打开文件
  // （打开后行内定位为 P2）；Esc/✕ 关闭。代际防护：新输入使旧结果作废，
  // 本地 grep 经 canceled 提前自弃、远程经 AbortController 断流。
  import type { GrepMatch } from '@bhxch/vviewer-core';
  import { matchRanges } from '@bhxch/vviewer-core';
  import { addTab } from './openFlow.svelte';
  import { runGlobalSearch, serverSearchHint, mountSearchDegradedHint, type SearchSource } from './globalSearch';
  import { codedMessageOf } from './codedErrors';
  import { loadSearchEngine } from './searchEngineCache';
  import { loadSettings } from './stores/settings';
  import FileIcon from './FileIcon.svelte';
  import { t } from './i18n/index.svelte';

  let { sources, onclose }: { sources: Array<SearchSource>; onclose(): void } = $props();

  /** 图标主题 search 作用域门（图标主题 spec §3.1/§3.3，Task 4）：loadSettings
   * 一次性读（QuickOpenPanel 同款——面板短命挂载，重开取新值）；仅文件头行加
   * 图标，命中行不加 */
  const iconSearch = loadSettings().iconThemes.scopes.search;

  let query = $state('');
  let caseSensitive = $state(false);
  let regex = $state(false);
  let matches = $state<GrepMatch[]>([]);
  let truncated = $state(false);
  let degraded = $state(false);
  /** 挂载根来源参与搜索（目录挂载 spec §3）：显示「该根不可服务端搜索」提示 */
  let mountDegraded = $state(false);
  /** 状态条：搜索中 / 进度 / 摘要 / 错误 / 未打开目录 */
  let status = $state('');
  let running = $state(false);
  let inputEl = $state<HTMLInputElement | null>(null);
  let panelEl = $state<HTMLElement | null>(null);
  /** 服务端搜索引擎徽标（A 项）：连接时 health 宣告缓存，组件内只读一次 */
  const searchEngine = loadSearchEngine();

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  /** 代际防护：新输入/关闭使旧请求结果作废 */
  let gen = 0;
  let abort: AbortController | null = null;
  let closed = false;

  /** DOM 渲染行数上限（命中可能上千，列表只画头部并提示剩余） */
  const MAX_ROWS = 200;

  $effect(() => {
    // 本 effect 读取 inputEl（bind:this），而 bind:this 赋值可能晚于首轮 effect——
    // 重跑时 cleanup 会把 closed 置真并 gen++，body 必须复位，否则所有搜索结果
    // 被代际防护永久丢弃（状态条停在"搜索中…"）。
    closed = false;
    inputEl?.focus();
    return () => {
      closed = true;
      gen++;
      abort?.abort();
      if (debounceTimer !== null) clearTimeout(debounceTimer);
    };
  });

  $effect(() => {
    // Esc 全局化补全（与文件内 SearchPanel 同模式，遗留 U6）：容器级 keydown 只覆盖
    // 面板内焦点；焦点已落到面板外（body/查看区）时 Esc 也应关闭。window 级兜底只
    // 处理目标在面板外的事件（同一事件只有一个 target，不会双触发）；卸载即摘监听。
    const onWinKey = (e: KeyboardEvent): void => {
      if (
        e.key === 'Escape' &&
        panelEl !== null &&
        (e.target instanceof Node ? !panelEl.contains(e.target) : true)
      ) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onWinKey);
    return () => window.removeEventListener('keydown', onWinKey);
  });

  /** 展示行（保持命中顺序；文件首行带 header 标记），截到 MAX_ROWS。
   * T4 多源：分组键带 storeId——不同来源的同名路径不并组、计数与打开各归各源。 */
  const rows = $derived.by(() => {
    const out: Array<{ m: GrepMatch; header: boolean }> = [];
    let lastKey = '';
    for (const m of matches) {
      if (out.length >= MAX_ROWS) break;
      const key = `${m.storeId}:${m.path}`;
      const header = key !== lastKey;
      lastKey = key;
      out.push({ m, header });
    }
    return out;
  });

  const counts = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- $derived.by 内的构建期累加器：随 matches 整表重算，返回后只读；响应性由 $derived 整体重算承载
    const c = new Map<string, number>();
    for (const m of matches) {
      const key = `${m.storeId}:${m.path}`;
      c.set(key, (c.get(key) ?? 0) + 1);
    }
    return c;
  });

  function oninput(): void {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void run(), 300);
  }

  async function run(): Promise<void> {
    const my = ++gen;
    abort?.abort();
    if (sources.length === 0 || query === '') {
      matches = [];
      truncated = false;
      degraded = false;
      mountDegraded = false;
      status = sources.length > 0 ? '' : t('shell.empty.title'); // 同词复用（Task 10 移交项 7：三壳同词并键）
      return;
    }
    const ac = new AbortController();
    abort = ac;
    const canceled = (): boolean => closed || my !== gen || ac.signal.aborted;
    running = true;
    // BUG-11：truncated/degraded 与 status 同点赋值——上一轮的截断标记不得残留到
    // 本轮进度文案（「已扫描 N 个文件…」阶段不出现「已达上限」字样）
    truncated = false;
    degraded = false;
    mountDegraded = false;
    status = t('search.searching');
    try {
      const res = await runGlobalSearch(
        sources,
        query,
        { caseSensitive, regex },
        (done) => {
          // 进度节流：前 20 个实时，其后每 25 个刷一次
          if (!canceled() && (done < 20 || done % 25 === 0)) status = t('search.scanned', { done });
        },
        canceled,
        ac.signal
      );
      if (canceled()) return;
      matches = res.matches;
      truncated = res.truncated;
      degraded = res.degraded;
      mountDegraded = res.mountSearchDegraded;
      status = matches.length === 0 ? t('search.noResults') : t('search.hitCount', { n: matches.length });
    } catch (err) {
      if (canceled()) return;
      matches = [];
      // T3 fix：status 经 codedMessageOf 缝求值——runGlobalSearch 失败帧携 search
      // 域码（router 折叠面扩帧穿透）时按 `errors.search.<code>` 取当下 locale 译文
      // （zh 与改造前中文串逐字节等价）；无码错误回落 message 原提取链（同
      // errorMessageOf：Error 取 message，其余 String()）
      status = codedMessageOf(err);
    } finally {
      if (my === gen) running = false;
    }
  }

  /** 切换大小写/正则开关后立即重搜（跳过防抖） */
  function toggleOption(key: 'caseSensitive' | 'regex'): void {
    if (key === 'caseSensitive') caseSensitive = !caseSensitive;
    else regex = !regex;
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    void run();
  }

  function open(m: GrepMatch): void {
    // T4 多源：按命中携带的 storeId 定位来源（远端合并请求的命中归组内首源，
    // 见 globalSearch.remoteGrep）；来源已移除的陈旧结果静默忽略
    const src = sources.find((s) => s.store.id === m.storeId);
    if (!src) return;
    // BUG-09：打开后定位到命中行——addTab 返回 tab 写一次性 pendingLine（对象扩展
    // 字段，不进 Tab 接口与会话快照），ViewerPane 渲染完成后消费（revealLine）；
    // 无 revealLine 的实例（markdown/HTML 渲染视图等）静默跳过，不阻塞打开
    // size 显式 null（io-streaming Task 4）：GrepMatch 命中行无文件大小信息
    const tab = addTab(src.store, m.path, m.path.split('/').pop() ?? m.path, null);
    Object.assign(tab, { pendingLine: m.line }); // m.line 为 1 起行号，消费端换算 0 起
  }

  /** 预览行按当前 query 切段（hit 段渲染 <mark>）；非法正则等异常降级纯文本 */
  function segments(m: GrepMatch): Array<{ text: string; hit: boolean }> {
    let ranges: Array<{ start: number; end: number }>;
    try {
      ranges = matchRanges(m.preview, query, { caseSensitive, regex });
    } catch {
      return [{ text: m.preview, hit: false }];
    }
    const out: Array<{ text: string; hit: boolean }> = [];
    let pos = 0;
    for (const r of ranges) {
      if (r.start > pos) out.push({ text: m.preview.slice(pos, r.start), hit: false });
      out.push({ text: m.preview.slice(r.start, r.end), hit: true });
      pos = r.end;
    }
    if (pos < m.preview.length) out.push({ text: m.preview.slice(pos), hit: false });
    return out;
  }

  function close(): void {
    // 关闭前记录焦点：面板卸载后还原（与文件内 SearchPanel 同模式）
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    onclose();
    setTimeout(() => {
      if (prev !== null && prev.isConnected) {
        prev.focus();
        return;
      }
      document.querySelector<HTMLElement>('.vv-viewer-host')?.focus();
    }, 0);
  }

  /** Esc 在面板内任意焦点均可关闭（keydown 绑容器，随冒泡覆盖子元素） */
  function onpanelkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }
</script>

<!-- role 用 dialog（Esc 关闭的浮层面板，同 WorkspaceCreateModal 等 5 处先例）：
     search 属 landmark 非交互角色，容器 keydown 委托会触发 a11y 告警；dialog +
     tabindex=-1（不进 Tab 序，键盘行为不变）即仓库统一的浮层面板 a11y 模式 -->
<div class="vv-gsearch" role="dialog" aria-label={t('search.panelAria')} tabindex="-1" bind:this={panelEl} onkeydown={onpanelkeydown}>
  <div class="vv-gsearch-bar">
    <input
      bind:this={inputEl}
      bind:value={query}
      class="vv-gsearch-input"
      type="text"
      placeholder={t('search.placeholder')}
      aria-label={t('search.inputAria')}
      oninput={oninput}
    />
    <button
      type="button"
      class={['vv-gsearch-btn', { active: caseSensitive }]}
      aria-pressed={caseSensitive}
      title={t('search.caseTitle')}
      onclick={() => toggleOption('caseSensitive')}>Aa</button
    >
    <button
      type="button"
      class={['vv-gsearch-btn', { active: regex }]}
      aria-pressed={regex}
      title={t('search.regexTitle')}
      onclick={() => toggleOption('regex')}>.*</button
    >
    <button type="button" class="vv-gsearch-btn" aria-label={t('search.closeAria')} title={t('search.closeTitle')} onclick={close}>✕</button>
  </div>
  <div class="vv-gsearch-status" aria-live="polite">
    <span class={{ running }}>
      {status}{truncated ? t('search.truncatedSuffix') : ''}
    </span>
    {#if truncated}
      {const hint = $derived(serverSearchHint(sources))}
      {#if hint}
        <!-- BUG-11：纯前端搜索触达扫描上限时引导服务器模式（裁决见 serverSearchHint：
             任一来源为远程 store 即已是服务器模式，不引导）；文案锚定 globalSearch.test.ts -->
        <span class="vv-gsearch-hint">{hint}</span>
      {/if}
    {/if}
    {#if degraded}
      <span class="vv-gsearch-hint">{t('search.degradedHint')}</span>
    {/if}
    {#if mountDegraded}
      <!-- 目录挂载 spec §3：挂载根无服务端搜索（能力边界，与上条 501 降级并存）
           ——runGlobalSearch 对挂载根不白发远端请求，本地补扫后由此提示 -->
      <span class="vv-gsearch-hint">{mountSearchDegradedHint()}</span>
    {/if}
    {#if searchEngine}
      <span
        class="vv-gsearch-hint"
        title={searchEngine === 'grep'
          ? t('search.engineGrepTitle')
          : ''}
      >{t('search.engineLabel', { engine: searchEngine })}</span>
    {/if}
  </div>
  {#if rows.length > 0}
    <div class="vv-gsearch-results">
      {#each rows as row (row.m.storeId + ':' + row.m.path + ':' + row.m.line + ':' + row.m.col)}
        {#if row.header}
          <div class="vv-gsearch-file">
            {#if iconSearch}
              <!-- 文件头行首图标位（图标主题 spec §3.3 search 作用域）：按基名查表
                   （path 含目录段，fileNames/fileExtensions 均按基名匹配） -->
              <FileIcon kind="file" name={row.m.path.split('/').pop() ?? row.m.path} />
            {/if}
            <span class="vv-gsearch-file-path">{row.m.path}</span>
            <span class="vv-gsearch-file-count">{counts.get(row.m.storeId + ':' + row.m.path)}</span>
          </div>
        {/if}
        {const segs = $derived(segments(row.m))}
        <button type="button" class="vv-gsearch-row" onclick={() => open(row.m)} title={row.m.path}>
          <span class="vv-gsearch-lncol">{row.m.line}:{row.m.col}</span>
          <span class="vv-gsearch-preview">
            {#each segs as seg, i (i)}{#if seg.hit}<mark>{seg.text}</mark>{:else}{seg.text}{/if}{/each}
          </span>
        </button>
      {/each}
      {#if matches.length > rows.length}
        <div class="vv-gsearch-more">{t('search.moreRows', { rows: rows.length, total: matches.length })}</div>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* 同位面板族（设计系统 §5.1/§5.3）：圆角/阴影走档位 token（值=现值，零漂移） */
  .vv-gsearch {
    position: fixed;
    top: 44px;
    left: 50%;
    transform: translateX(-50%);
    width: min(720px, calc(100vw - 24px));
    max-height: min(70vh, 640px);
    display: flex;
    flex-direction: column;
    background: var(--ui-bg);
    border: 1px solid var(--ui-border);
    border-radius: var(--vv-radius-lg);
    box-shadow: var(--vv-shadow-3);
    z-index: 30;
    overflow: hidden;
  }
  .vv-gsearch-bar {
    display: flex;
    gap: var(--vv-sp-6);
    padding: var(--vv-sp-8) var(--vv-sp-10);
    border-bottom: 1px solid var(--ui-border);
    flex: none;
  }
  .vv-gsearch-input {
    flex: 1;
    min-width: 0;
  }
  .vv-gsearch-btn.active {
    color: var(--ui-accent);
    border-color: var(--ui-accent);
  }
  .vv-gsearch-status {
    display: flex;
    gap: var(--vv-sp-12);
    align-items: baseline;
    padding: var(--vv-sp-4) var(--vv-sp-10);
    color: var(--ui-fg-muted);
    font-size: var(--vv-fs-xs);
    border-bottom: 1px solid var(--ui-border);
    flex: none;
    min-height: 1.4em;
  }
  .vv-gsearch-status .running {
    color: var(--ui-accent);
  }
  /* §2.3：#b58900 白上 3.21:1 不达 AA（12px），换 --ui-warning 令牌色（变更声明） */
  .vv-gsearch-hint {
    color: var(--ui-warning);
  }
  .vv-gsearch-results {
    overflow: auto;
    min-height: 0;
    padding-bottom: var(--vv-sp-6);
  }
  .vv-gsearch-file {
    display: flex;
    justify-content: space-between;
    gap: var(--vv-sp-8);
    padding: var(--vv-sp-6) var(--vv-sp-10) var(--vv-sp-2);
    font-size: var(--vv-fs-xs);
    color: var(--ui-fg-muted);
    position: sticky;
    top: 0;
    background: var(--ui-side-bg);
  }
  .vv-gsearch-file-path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* §4.3 三面板行密度统一：结果行 padding 3px 10px（原 2px 10px 2px 18px）；
     18px 缩进由既有前缀列承接——lncol 补 8px 内左距，行号字形位与预览起点不变 */
  .vv-gsearch-row {
    display: flex;
    gap: var(--vv-sp-8);
    width: 100%;
    border: 0;
    background: none;
    text-align: left;
    padding: 3px 10px;
    font: inherit;
    color: var(--ui-fg);
    border-radius: 0;
  }
  .vv-gsearch-row:hover {
    background: var(--ui-hover-bg);
  }
  .vv-gsearch-lncol {
    flex: none;
    width: 84px;
    padding-left: 8px;
    color: var(--ui-fg-muted);
    font-size: var(--vv-fs-xs);
    font-variant-numeric: tabular-nums;
  }
  .vv-gsearch-preview {
    white-space: pre;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* §2.3/§12.1 #3：55% 暗色对 code-fg 3.44:1 不达 AA，收敛 --vv-hit-bg 45%
     （实测 4.61:1）；2px 圆角并入 --vv-radius-sm（§5.1） */
  .vv-gsearch-preview mark {
    background: var(--vv-hit-bg);
    color: inherit;
    border-radius: var(--vv-radius-sm);
    padding: 0 1px;
  }
  .vv-gsearch-more {
    padding: var(--vv-sp-6) var(--vv-sp-10);
    color: var(--ui-fg-muted);
    font-size: var(--vv-fs-xs);
  }
</style>
