<script lang="ts">
  import type { TreeStore, TreeNode } from '@bhxch/vviewer-core';
  import { untrack } from 'svelte';
  import TreeNodeRow from './TreeNodeRow.svelte';
  import FileIcon from './FileIcon.svelte';
  import { showStatusNotice, tabStore } from './openFlow.svelte';
import { codedMessageOf } from './codedErrors';
  import { isExcludedName } from './excludeMatch';
  import { t } from './i18n/index.svelte';
  import {
    clearSourceErrorsNotIn,
    clearSourceError,
    setSourceError,
    sourceErrorOf,
    markRetryFollow,
    consumeRetryFollow,
    discardRetryFollow,
    clearRetryFollowNotIn
  } from './sourceErrors.svelte';
  import { copyText } from './clipboard';

  let { sources, excludedPatterns = [], iconTree = false, onopen, onremove }: {
    /** 当前 workspace 的全部可渲染来源（AppShell 由 workspace.sources × 活动实例解析） */
    sources: Array<{ label: string; store: TreeStore }>;
    excludedPatterns?: string[];
    /** 图标主题 tree 作用域门（图标主题 spec §3.1/§3.3，Task 4）：本组件无 settings
     * 访问路径，AppShell 传 settings.iconThemes.scopes.tree 布尔——源头行 folder
     * 图标位与 TreeNodeRow 逐层下传同用此门 */
    iconTree?: boolean;
    /** TreeNodeRow 上行的打开事件附带命中来源的 store（AppShell 按源 addTab）；
     * size 随事件透传（io-streaming Task 4）写入 Tab.source.size */
    onopen: (e: { path: string; name: string; size?: number; store: TreeStore }) => void;
    /** 源级移除（confirm 在本组件内）；AppShell 关闭该组内该源全部 tab 并 removeSource */
    onremove?: (store: TreeStore) => void;
  } = $props();

  /** 各源根目录节点：一次 effect 全源加载；任一源失败该源为空列表，不拖垮其他源 */
  let roots = $state<Array<{ storeId: string; label: string; store: TreeStore; nodes: TreeNode[] }>>([]);

  /** 源级错误详情展开态：storeId → 展开时对应的**留痕时刻**（at）。
   *  记时刻而非布尔：留痕被清或换了新的一次失败 → 时刻对不上 → 详情不自动重开
   *  （布尔态会留下陈旧 true，源再次失败时详情凭空自开）。局部 state 不持久化，
   *  {#key treeKey} 整树重建时随组件重建重置（折叠态同先例）。
   *  C5 候选 5（2026-11-29）唯一例外：源级「重试」失败后详情**自动重开**显新
   *  留痕——重试兴趣信号活在模块域（sourceErrors 的 retryFollow，过重建存活），
   *  源加载 effect 失败分支消费信号后把本 map 跟随写为新留痕 at（见 retrySource
   *  与 effect catch）。 */
  let detailOpen = $state<Record<string, number>>({});
  /** 复制反馈态（storeId → 'copied' | 'failed'）：按钮原地改文案 1.5s 后复原
   *  （照 markdown 包 feedback() 形态，文案走 t()） */
  let copyFeedback = $state<Record<string, 'copied' | 'failed'>>({});
  /** 复制反馈复原计时器（storeId → timer）：非响应式（不进模板），卸载时清 */
  const copyTimers: Record<string, ReturnType<typeof setTimeout>> = {};

  /** 排除判定（D5 三入口统一）：共享 excludeMatch.isExcludedName——与 QuickOpen、
   * 全局搜索同一事实源（语义基线：全名相等或 `*.后缀` 结尾匹配，现状逐字）。 */
  function excluded(name: string): boolean {
    return isExcludedName(name, excludedPatterns);
  }

  // 各源根目录懒加载；来源集或排除模式变化时重载（整树重建另有 AppShell 的 treeKey 通道）
  $effect(() => {
    const srcs = sources;
    let cancelled = false;
    // 源被移除 → 清不在场的留痕（留痕域是陈旧徽标唯一的藏身处）。M31 复合键后
    // 清理面按 storeId 前缀清：不在场源的源级+节点级留痕一并清（clearSourceErrorsNotIn）。
    // untrack：遍历读留痕域的键不建立响应式依赖——否则「写留痕 → effect 重跑 → 再写
    // 留痕」成环（effect 依赖只有 sources，见 sourceErrors.svelte.ts 清除契约）
    const present = new Set(srcs.map((s) => s.store.id));
    // C5：重试跟随信号与留痕同生命周期——不在场源的信号同处剪除（直连挂载 id
    // 是目标指纹，同挂载重开 id 复活，陈旧信号不剪会在未来首次失败时凭空自开）
    untrack(() => {
      clearSourceErrorsNotIn(present);
      clearRetryFollowNotIn(present);
    });
    Promise.all(
      srcs.map(async (src) => ({
        storeId: src.store.id,
        label: src.label,
        store: src.store,
        nodes: await src.store
          .listChildren('')
          .then((list) => {
            // 成功 → 清该源留痕（清除契约：effect 重跑是清除的唯一入口）；重试跟随
            // 信号同弃位（C5：信号只在失败分支消费，成功后残留会让后续无关失败凭空
            // 自开——「记时刻」语义原防的形态）
            if (!cancelled) {
              clearSourceError(src.store.id);
              discardRetryFollow(src.store.id);
            }
            return list.filter((n) => !excluded(n.name));
          })
          .catch((err: unknown) => {
            // SUSP-07：根级加载失败不再静默——复用 BUG-24 状态栏提示通道
            //（TreeNodeRow 子目录展开失败同款），失败隔离语义保留（本源空列表
            // 不拖垮其他源）；轻量异常走状态栏一次性提示而非错误卡片。
            // M39（design 2026-11-28）：core 树域 throw 码上行后 message 槽存
            // **求值后译文**（codedMessageOf：有码走 errors.<code> 目录值，键缺/
            // 无码回落原 message 提取链）——zh 渲染零变化，TSE 中文锚不翻
            const message = codedMessageOf(err);
            showStatusNotice(t('tree.src.loadFailed', { label: src.label, message }));
            // 常驻留痕（红线 I「绝不静默截断」的常驻承载）：状态栏提示是「刚刚发生」
            // 的即时反馈，4s 后即逝；留痕 + 徽标 + 行内详情块才是「错误仍在」的证据
            //（两面互补，不互相替代）。cleanup 提前返回（竞态）时不得写留痕
            if (!cancelled) {
              setSourceError(src.store.id, src.label, message);
              // C5 候选 5：源级重试失败 → 详情自动跟随新留痕重开。重试钮只存在于
              // 详情块内，点击重试即「关注最新结果」的证据；信号活在模块域（本组件
              // 已随 refreshPaths 触发的整树重建销毁重建，局部 detailOpen 过不了
              // 重建）——此处消费一次性信号，把局部 detailOpen 跟随写为新留痕 at
              // （isDetailOpen「记时刻」判据零改动）。首次失败/菜单「刷新当前文件」
              // 等无信号通道不写 → 详情不凭空自开、TSE-04 语义不变
              if (consumeRetryFollow(src.store.id)) {
                const at = sourceErrorOf(src.store.id)?.at;
                if (at !== undefined) detailOpen = { ...detailOpen, [src.store.id]: at };
              }
            }
            return [] as TreeNode[];
          })
      }))
    ).then((rs) => {
      if (!cancelled) roots = rs;
    });
    return () => {
      cancelled = true;
    };
  });

  /** 详情块展开/收起（宿主触发钮切换，同源行折叠语义）：展开态记留痕时刻 */
  function toggleDetail(storeId: string): void {
    const next = { ...detailOpen };
    if (next[storeId] !== undefined) delete next[storeId];
    else next[storeId] = sourceErrorOf(storeId)?.at ?? Date.now();
    detailOpen = next;
  }

  /** 该源的详情块此刻是否展开（留痕没了或换了新的一次失败 → 不展开） */
  function isDetailOpen(storeId: string): boolean {
    const err = sourceErrorOf(storeId);
    return err !== undefined && detailOpen[storeId] === err.at;
  }

  /** 详情块 id（徽标 aria-controls 指向它）：storeId 参与拼装——稳定标识符，
   *  非显示串（frontend-conventions §3.3 非显示串禁入目录） */
  function detailId(storeId: string): string {
    return `vv-tree-src-detail-${storeId}`;
  }

  /** 详情文案：复用既有目录键 tree.src.loadFailed（它是 i18n 键不是状态字段——
   *  不得当字段用；结构化诊断不在本轮，message 即拍平文案） */
  function detailText(storeId: string): string {
    const err = sourceErrorOf(storeId);
    if (!err) return '';
    return t('tree.src.loadFailed', { label: err.label, message: err.message });
  }

  /** 复制钮文案（反馈态优先）：走 t()，locale 切换即重渲 */
  function copyBtnLabel(storeId: string): string {
    const fb = copyFeedback[storeId];
    if (fb === 'copied') return t('tree.src.detailCopied');
    if (fb === 'failed') return t('tree.src.detailCopyFailed');
    return t('tree.src.detailCopy');
  }

  /** 复制详情（web 侧 copyText helper：可选链 writeText，失败返回 false）；
   *  反馈：按钮原地改文案 1.5s 后复原（连点重置计时，避免旧计时提前还原） */
  async function copyDetail(storeId: string): Promise<void> {
    const ok = await copyText(detailText(storeId));
    copyFeedback = { ...copyFeedback, [storeId]: ok ? 'copied' : 'failed' };
    const prev = copyTimers[storeId];
    if (prev !== undefined) clearTimeout(prev);
    copyTimers[storeId] = setTimeout(() => {
      delete copyTimers[storeId];
      const next = { ...copyFeedback };
      delete next[storeId];
      copyFeedback = next;
    }, 1500);
  }

  // 卸载时清计时器（避免卸载后写状态）
  $effect(() => {
    return () => {
      for (const timer of Object.values(copyTimers)) clearTimeout(timer);
    };
  });

  /** 源级重试（L3）：详情块行内直达的「刷新整个 store」通道——TabBarMenu「刷新当前
   *  文件」manualRefresh 对目录 tab 的同参先例（paths=[]）：refreshPaths 对任何参数
   *  都无条件自增 storeRevisions[storeId]（这才是 AppShell treeKey 的驱动项），paths
   *  只面「哪些文件 tab 重渲」的子域，[] = 整 store 刷新（该源全部 tab 一并失效）。
   *  后续链路：treeKey 变 → {#key treeKey} 整树重建 → 顶部源加载 effect 重跑 →
   *  成功即 clearSourceError（effect 内既有清除通道）；失败 setSourceError 覆盖旧
   *  留痕、at 换新。C5 候选 5（2026-11-29）：重试钮只在详情块内 → 点击即「关注
   *  最新结果」——先在模块域记跟随信号（过整树重建存活，局部态写不进新实例），
   *  新实例失败分支消费信号 → 详情自动重开显新留痕（成功分支弃位，见 effect 与
   *  sourceErrors.svelte.ts retryFollow 块注）。不扩 TreeStore 接口：留痕域与刷新
   *  通道都在 web 层闭环（sourceErrors.svelte.ts 头注「三条 effect 重跑通道」第 1
   *  条即本路径） */
  function retrySource(storeId: string): void {
    markRetryFollow(storeId);
    tabStore.refreshPaths(storeId, []);
  }

  /** 源级折叠（本 spec §2.1）：storeId → 是否折叠；局部 state 不持久化，
   *  {#key treeKey} 整树重建时随组件重建重置（TreeNodeRow 展开态同先例） */
  let collapsed = $state<Record<string, boolean>>({});
  function toggleCollapse(storeId: string): void {
    collapsed = { ...collapsed, [storeId]: !collapsed[storeId] };
  }

  function requestRemove(store: TreeStore): void {
    if (!confirm(t('tree.src.removeConfirm', { name: store.displayName() }))) return;
    onremove?.(store);
  }
</script>

<div class="vv-tree" role="tree">
  {#each roots as src (src.storeId)}
    <!-- 源行 role=treeitem（a11y Task 2 真修）：tree 的 required owned =
         group/treeitem——原裸 div 子元素被 axe aria-required-children 判 unallowed；
         行内两钮在 treeitem 内合法（treeitem 无 required owned），展开态以
         aria-expanded 上行（aria-selected 由树行自身承担，源行不重复） -->
    <div class="vv-tree-src" role="treeitem" aria-selected={false} aria-expanded={!collapsed[src.storeId]}>
      <button type="button" class="vv-tree-src-toggle" aria-label={t('tree.src.toggleAria', { label: src.label })}
        aria-expanded={!collapsed[src.storeId]}
        onclick={() => toggleCollapse(src.storeId)}>{collapsed[src.storeId] ? '▸' : '▾'}</button>
      {#if iconTree}
        <!-- 源头行 folder 图标位（图标主题 spec §3.3 tree 作用域）：来源名入查表
             （无命中且无 _folder 回退 → null 不渲染，行零位移） -->
        <FileIcon kind="folder" name={src.label} />
      {/if}
      <span class="vv-tree-src-label" title={src.label}>{src.label}</span>
      {#if sourceErrorOf(src.storeId)}
        <!-- 源级错误徽标（常驻错误面 spec §7.3.3）：字形「!」+ 颜色双通道表达状态
             （不靠颜色区分，a11y 基线 A7）；徽标是 button → 键盘可达，
             aria-expanded/aria-controls 表达详情块展开态 -->
        <button
          type="button"
          class="vv-tree-src-badge"
          aria-expanded={isDetailOpen(src.storeId)}
          aria-controls={detailId(src.storeId)}
          aria-label={t('tree.src.badgeFailedAria', { label: src.label })}
          onclick={() => toggleDetail(src.storeId)}
        ><span aria-hidden="true">!</span></button>
      {/if}
      <button
        type="button"
        class="vv-tree-src-remove"
        aria-label={t('tree.src.removeAria', { label: src.label })}
        title={t('tree.src.removeTitle')}
        onclick={() => requestRemove(src.store)}
      >✕</button>
      {#if isDetailOpen(src.storeId)}
        <!-- 详情块：错误卡 inline 变体（semantic-components.md §4 登记条目）——
             源行的**子元素**（不打断 .vv-tree-src + .vv-tree-group 的邻接，
             既有 e2e 锚 t-workspace.spec.ts:294/304 不受影响）；无 role
             （纯文本 + 按钮，不引入 aria-required-children 风险） -->
        <div class="vv-error-card--inline" id={detailId(src.storeId)} aria-live="polite">
          <p class="vv-error-detail">{detailText(src.storeId)}</p>
          <div class="vv-error-actions">
            <!-- 重试钮置首（L3）：核心错误卡 actions 段「重试恒 first」的既有排法
                 （b-pdf-range/b-error-card-open-as 断言锚同序）；视觉段复用
                 .vv-error-actions/.vv-error-action，文案走 tree.src.retry 目录键 -->
            <button
              type="button"
              class="vv-error-action"
              onclick={() => retrySource(src.storeId)}
            >{t('tree.src.retry')}</button>
            <button
              type="button"
              class="vv-error-action"
              onclick={() => void copyDetail(src.storeId)}
            >{copyBtnLabel(src.storeId)}</button>
          </div>
        </div>
      {/if}
    </div>
    {#if !collapsed[src.storeId]}
      <ul class="vv-tree-group" role="group">
        {#each src.nodes as node (node.path)}
          <TreeNodeRow store={src.store} {excludedPatterns} {node} depth={0} iconEnabled={iconTree} onopen={(e) => onopen({ ...e, store: src.store })} />
        {/each}
      </ul>
    {/if}
  {/each}
</div>

<style>
  /* 顶层源名行（T4 多根）：源级标签 + 移除入口。嵌套子树的缩进/列表复位
     仍走 app.css 的 .vv-tree 规则（TreeNodeRow 的嵌套 ul.vv-tree） */
  .vv-tree-src {
    display: flex;
    align-items: center;
    /* 详情块（错误卡 inline 变体）是源行的子元素 → 源行必须可换行，否则详情块
       会被压在同一行内、「行内展开」不成立（spec M18） */
    flex-wrap: wrap;
    gap: var(--vv-sp-4);
    padding: var(--vv-sp-4) var(--vv-sp-6) var(--vv-sp-2);
    /* 行右让位已退役（spec A §4.3 折叠钮固定重排）：折叠钮改入 aside 固定 header
       行（不随列表滚动），不再浮置于本行右上——右缘回归常规 var(--vv-sp-6)，
       与钮的重叠防护改由 header 行/滚动体的垂直分离承担（SRC-03 锚维持） */
    font-size: var(--vv-fs-xs);
    color: var(--ui-fg-muted);
  }
  /* 源级错误徽标：字形「!」+ danger 边框/文字（状态不靠颜色单独区分）；
     pill 圆角取 --vv-radius-full、字号取徽标档 --vv-fs-2xs（设计系统 §6 徽标档）。
     触控目标：钮盒 16px → 24px（WCAG 2.2 AA 2.5.8 的 24px 底线，设计系统 §6.4
     「指针环境 ≥24px」）——**视觉环仍 16px**：环改由 ::before 承担（钮自身无边框
     无底色），字形「!」在钮盒内居中（位置与 16px 环时同）；::before 不入文本流
     → 徽标可见文本仍是字形「!」（e2e TSE-01 字形通道断言不变） */
  .vv-tree-src-badge {
    flex: none;
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ui-danger);
    font: inherit;
    font-size: var(--vv-fs-2xs);
    font-weight: 700;
    line-height: 1;
    cursor: pointer;
  }
  .vv-tree-src-badge::before {
    content: '';
    position: absolute;
    inset: 4px; /* 24 - 16 = 8 → 四边各 4px，环的外径仍 16px */
    border: 1px solid var(--ui-danger);
    border-radius: var(--vv-radius-full);
    pointer-events: none;
  }
  .vv-tree-src-badge:hover::before { background: var(--ui-hover-bg); }
  /* 错误卡 inline 变体（semantic-components.md §4 登记条目）：行内展开的来源级
     错误留痕——视觉段复用 app.css 的 .vv-error-detail / .vv-error-actions /
     .vv-error-action（错误卡同视觉语言、同文案来源）；承载位置在源行内，
     非浮层（不入 OVERLAY_SELECTOR）、in-flow 无 z-index */
  .vv-error-card--inline {
    flex: 0 0 100%;
    /* app 全局无 box-sizing 重置（content-box 缺省）：100% 基再叠自身 padding+
       border 会右溢行框 ~7.4px（T23 数学，MountsManager 同变体已修），显式
       border-box 收回 */
    box-sizing: border-box;
    align-self: flex-start;
    display: flex;
    flex-direction: column;
    gap: var(--vv-sp-4);
    margin: var(--vv-sp-2) 0 var(--vv-sp-4);
    padding: var(--vv-sp-6) var(--vv-sp-8);
    border: 1px solid var(--ui-danger);
    border-radius: var(--vv-radius-md);
    background: var(--ui-bg);
  }
  .vv-tree-src-toggle {
    flex: none;
    border: 0;
    background: none;
    font: inherit;
    padding: 0;
    cursor: pointer;
    color: var(--ui-fg-muted); /* 与 label 同色 */
  }
  .vv-tree-src-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .vv-tree-src-remove {
    flex: none;
    border: 0;
    background: none;
    color: var(--ui-fg-muted);
    font: inherit;
    font-size: var(--vv-fs-2xs);
    padding: 0 var(--vv-sp-4);
    /* 与错误徽标的间距 4px → 6px（margin-left 2px）：徽标升档 24px 后，移除钮
       （15×15）自身仍不足 24px，靠 WCAG 2.2 AA 2.5.8 的「间距不足可豁免」——
       两靶 24px 圆心距须 ≥24px：12（徽标半宽）+ 6（间距）+ 7.5（移除钮半宽）
       = 25.5px ≥ 24px ✓（4px 间距时为 23.5px，不成立） */
    margin-left: var(--vv-sp-2);
    border-radius: var(--vv-radius-sm);
    cursor: pointer;
    opacity: 0; /* hover 揭示；键盘等价见 :focus-within */
    transition: opacity .12s;
  }
  .vv-tree-src:hover .vv-tree-src-remove,
  .vv-tree-src:focus-within .vv-tree-src-remove { opacity: 1; }
  /* 触屏档案恒显（spec B §3.3.1）：替代原 @media(hover:none)（评审 Minor 2 块）——
     强制桌面档需在 coarse 设备回收常显，媒介查询挡死回收路径；触屏笔记本
     （primary pointer fine、hover:none 不触发）正由 data-touch 覆盖。hover 设备
     仍走上方 hover/focus-within 揭示。祖先打标在 html 上必须 :global 包裹——裸
     html[...] 祖先被判 css_unused_selector 死代码（规划评审 F1 编译探针实证） */
  :global(html[data-touch='on']) .vv-tree-src-remove { opacity: 1; }
  .vv-tree-src-remove:hover {
    color: var(--ui-fg);
    background: var(--ui-hover-bg); /* 与树行 hover 同语义（亮暗均与 side-bg 同值，零漂移） */
  }
  .vv-tree-group {
    list-style: none;
    margin: 0;
    padding: 0;
  }
</style>
