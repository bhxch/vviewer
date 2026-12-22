<script lang="ts">
  import type { TreeStore, TreeNode } from '@bhxch/vviewer-core';
  import { matchIconTheme } from '@bhxch/vviewer-highlight';
  import { showStatusNotice } from './openFlow.svelte';
  import { codedMessageOf } from './codedErrors';
  import { isExcludedName } from './excludeMatch';
  import Self from './TreeNodeRow.svelte';
  import FileIcon from './FileIcon.svelte';
  import { iconThemeState } from './iconTheme.svelte';
  import { t } from './i18n/index.svelte';
  import { clearNodeError, nodeErrorOf, setNodeError } from './sourceErrors.svelte';
  import { copyText } from './clipboard';

  let { store, excludedPatterns = [], node, depth, iconEnabled = false, onopen }: {
    store: TreeStore;
    excludedPatterns?: string[];
    node: TreeNode;
    depth: number;
    /** 图标主题 tree 作用域门（图标主题 spec §3.1/§3.3，Task 4）：本组件无 settings
     * 访问路径，由 FileTree（AppShell 响应式副本）逐层下传布尔；FileIcon 自对
     * runtime null 零渲染，本门只承担 scopes 语义 */
    iconEnabled?: boolean;
    /** size：TreeNode.size 透传（io-streaming Task 4），缺省 = 条目无大小信息 */
    onopen: (e: { path: string; name: string; size?: number }) => void;
  } = $props();

  let expanded = $state(false);
  let children = $state<TreeNode[] | null>(null);

  /**
   * 节点级错误详情展开态（L8 Task 18）：记**留痕时刻**而非布尔（FileTree 源级
   * detailOpen 同款语义）——留痕被清或换了新的一次失败 → 时刻对不上 → 详情不自动
   * 重开（布尔态会留下陈旧 true，节点再次失败时详情凭空自开）。本组件每实例恰一
   * 节点，单值即可；局部 state 不持久化，{#key treeKey} 整树重建时随组件重建重置
   */
  let detailOpenAt = $state<number | null>(null);
  /** 复制反馈态（'copied' | 'failed' | null）：按钮原地改文案 1.5s 后复原 */
  let copyFeedback = $state<'copied' | 'failed' | null>(null);
  /** 复制反馈复原计时器：非响应式（不进模板），卸载时清 */
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  /** 该节点的常驻留痕（失败时 setNodeError 写入、展开成功 clearNodeError 清除——
   *  徽标/详情的键判据；$state 深层代理属性级写与 delete 均触发本 derived 重算） */
  const nodeError = $derived(nodeErrorOf(store.id, node.path));

  /**
   * caret 替代判定（spec §3.3，Task 4）：主题有 folder 图标（folderNames 非空或
   * _folder 回退键在——hidesExplorerArrows 单独为真而无 folder 图标时不替换，维持
   * 纯 caret）且 hidesExplorerArrows=true 时，目录行 caret（▾/▸）由 folder/
   * folderExpanded 图标替代——展开态已知（本地 $state），变体双向直出；本行名字
   * 无匹配字形 → 回退纯 caret（防替代后空槽丢失展开指示，零位移原则同源）。
   * fontsOk 旗标（评审 Minor）：主题任一字体 FontFace 注册失败（解析损坏/缺字节）
   * → 字形栈残缺，folder 替代可能落空丢展开指示，整体回退纯 caret。
   */
  const caretReplaced = $derived.by(() => {
    if (!iconEnabled || node.kind !== 'dir' || iconThemeState.runtime === null) return false;
    const runtime = iconThemeState.runtime;
    if (!runtime.hidesExplorerArrows || (runtime.folderNames.size === 0 && runtime._folder === undefined)) return false;
    if (runtime.fontsOk === false) return false;
    return matchIconTheme(runtime, { kind: expanded ? 'folderExpanded' : 'folder', name: node.name }) !== null;
  });

  /** 排除判定（D5 三入口统一）：共享 excludeMatch.isExcludedName——与 QuickOpen、
   * 全局搜索同一事实源（语义基线：全名相等或 `*.后缀` 结尾匹配，现状逐字）。 */
  function excluded(name: string): boolean {
    return isExcludedName(name, excludedPatterns);
  }

  async function toggle(): Promise<void> {
    if (node.kind !== 'dir') {
      onopen({ path: node.path, name: node.name, size: node.size });
      return;
    }
    expanded = !expanded;
    if (expanded && children === null) {
      try {
        const list = await store.listChildren(node.path);
        // L8（Task 18）：展开成功 → 清该节点留痕（清除契约：加载成功是清除入口；
        // 缺席无操作）。失败时 children 保持 null——「重试」= 折叠后重新展开，
        // toggle 再入本分支天然重触发 listChildren
        clearNodeError(store.id, node.path);
        children = list.filter((n) => !excluded(n.name));
      } catch (err) {
        console.error(`[vviewer] tree: failed to load directory ${node.path}`, err);
        // BUG-24：断网/服务器异常下展开未加载目录此前静默失败——复用既有状态栏
        // 一次性提示通道（与文件打开失败的错误卡片对照），保留 expanded 回滚
        // M39（design 2026-11-28）：message 槽存求值后译文（codedMessageOf——
        // 有码走 errors.<code> 目录值，键缺/无码回落原提取链；zh 渲染零变化）
        const message = codedMessageOf(err);
        showStatusNotice(t('tree.node.loadFailed', { name: node.name, message }));
        // L8（Task 18）双写：状态栏一次性提示是「刚刚发生」（4s 即逝），常驻留痕
        // 才是「错误仍在」的证据（红线 I「绝不静默截断」的常驻承载）——徽标 +
        // 行内详情块消费本留痕（nodeError derived），两面互补不互相替代
        setNodeError(store.id, node.path, node.name, message);
        expanded = false; // 加载失败回滚展开态，避免出现空子树
      }
    }
  }

  /** 该节点的详情块此刻是否展开（留痕没了或换了新的一次失败 → 不展开） */
  function isDetailOpen(): boolean {
    return nodeError !== undefined && detailOpenAt === nodeError.at;
  }

  /** 详情块展开/收起（徽标触发钮切换，同源行折叠语义）：展开态记留痕时刻 */
  function toggleDetail(): void {
    if (isDetailOpen()) detailOpenAt = null;
    else detailOpenAt = nodeError?.at ?? Date.now();
  }

  /**
   * 详情块 id（徽标 aria-controls 指向它）：storeId + path 各段 encodeURIComponent 后以 ':' 拼接——encodeURIComponent 产物字符集（字母数字、-_.!~*'()、%XX 十六进制转义）中 ':' 必被编码为 %3A 而 '-' 恰好保留不编码（fix round 1 清偿：裸 '-' 拼接可碰撞——store `a` + path `b-c` ≡ store `a-b` + path `c`，同一棵树多本地目录源可共存）
   * → 两段内均无裸 ':'，id 中裸 ':' 恰为分隔符一枚 → 按 ':' 切分、逐段 decodeURIComponent 可逆还原，拼接数学可逆不碰撞
   * 递归组件每实例恰一节点、path 在 store 内唯一 → id 唯一
   * 编码兼消毒：文件名可含空格等非法 id 字符。稳定标识符，非显示串（frontend-conventions §3.3）
   */
  function detailId(): string {
    return `vv-tree-node-detail-${encodeURIComponent(store.id)}:${encodeURIComponent(node.path)}`;
  }

  /** 详情文案：复用既有目录键 tree.node.loadFailed（状态栏提示与详情同源同键——
   *  FileTree detailText 复用 tree.src.loadFailed 同款口径；结构化诊断不在本轮） */
  function detailText(): string {
    if (!nodeError) return '';
    return t('tree.node.loadFailed', { name: nodeError.label, message: nodeError.message });
  }

  /** 复制钮文案（反馈态优先）：复用 tree.src.detail 系键——同值同动作跨组件复用
   *  同键（frontend-conventions §3.1 先例：tabs.ctx.saveAsFailed 被 ViewerPane 复用） */
  function copyBtnLabel(): string {
    if (copyFeedback === 'copied') return t('tree.src.detailCopied');
    if (copyFeedback === 'failed') return t('tree.src.detailCopyFailed');
    return t('tree.src.detailCopy');
  }

  /** 复制详情（web 侧 copyText helper：可选链 writeText，失败返回 false）；
   *  反馈：按钮原地改文案 1.5s 后复原（连点重置计时，避免旧计时提前还原） */
  async function copyDetail(): Promise<void> {
    const ok = await copyText(detailText());
    copyFeedback = ok ? 'copied' : 'failed';
    if (copyTimer !== undefined) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copyFeedback = null;
    }, 1500);
  }

  // 卸载时清计时器（避免卸载后写状态）
  $effect(() => {
    return () => {
      if (copyTimer !== undefined) clearTimeout(copyTimer);
    };
  });
</script>

<li
  class={{ 'vv-tree-node-failed': nodeError !== undefined }}
  role="treeitem"
  aria-selected={false}
  aria-expanded={node.kind === 'dir' ? expanded : undefined}>
  <button class="vv-tree-row" onclick={() => void toggle()}>
    {#if caretReplaced}
      <!-- 图标替代 caret（spec §3.3）：展开变体随本行状态切换，单一图标位不并存 -->
      <FileIcon kind={expanded ? 'folderExpanded' : 'folder'} name={node.name} />
    {:else}
      <span class="vv-tree-caret">{node.kind === 'dir' ? (expanded ? '▾' : '▸') : ''}</span>
      {#if iconEnabled}
        <!-- 文件行 file / 目录行 folder（folderNames 命中名回 _folder；Seti 无
             folder 图标 → null 不渲染，目录维持纯 caret） -->
        <FileIcon kind={node.kind === 'dir' ? 'folder' : 'file'} name={node.name} />
      {/if}
    {/if}
    <span class="vv-tree-name">{node.name}</span>
  </button>
  {#if nodeError}
    <!-- 节点级错误徽标（L8 Task 18，源级徽标 FileTree .vv-tree-src-badge 同构形态）：
         字形「!」+ 颜色双通道表达状态（不靠颜色区分，a11y 基线 A7）；徽标是
         button → 键盘可达，aria-expanded/aria-controls 表达详情块展开态。徽标与
         行钮是 li 内兄弟（钮内嵌钮非法）。留痕存在 ⇔ 展开已回滚（catch 同步置
         expanded=false、成功即清留痕）→ 徽标永不与子树 ul 同屏 -->
    <button
      type="button"
      class="vv-tree-node-badge"
      aria-expanded={isDetailOpen()}
      aria-controls={detailId()}
      aria-label={t('tree.node.badgeFailedAria', { name: node.name })}
      onclick={toggleDetail}
    ><span aria-hidden="true">!</span></button>
    {#if isDetailOpen()}
      <!-- 详情块：错误卡 inline 变体（semantic-components.md §4 登记条目——树节点
           行侧复用，Task 18 补注）：li 的**子元素**、无 role（纯文本 + 按钮）、
           aria-live=polite；actions 段仅「复制详情」——节点级不设重试钮（重试 =
           折叠后重新展开，天然重触发，用例 TSE-07 零重试钮断言钉明） -->
      <div class="vv-error-card--inline" id={detailId()} aria-live="polite">
        <p class="vv-error-detail">{detailText()}</p>
        <div class="vv-error-actions">
          <button type="button" class="vv-error-action" onclick={() => void copyDetail()}>
            {copyBtnLabel()}
          </button>
        </div>
      </div>
    {/if}
  {/if}
  {#if node.kind === 'dir' && expanded && children}
    <ul class="vv-tree" role="group">
      {#each children as child (child.path)}
        <Self {store} {excludedPatterns} node={child} depth={depth + 1} iconEnabled={iconEnabled} {onopen} />
      {/each}
    </ul>
  {/if}
</li>

<style>
  /* 失败节点行（留痕在场）：行钮 + 徽标同线、详情块独占一行的行内弹性排布。
     仅失败行变 flex（class: 门控）——正常行 DOM 与布局零变化。展开已回滚
     （expanded=false）→ 子树 ul 永不在场，无需为 ul 让行 */
  li.vv-tree-node-failed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
  }
  /* 行钮 flex-basis 0：宽度 100% 的假想尺寸会把徽标挤到下一行（wrap 在 shrink
     之前发生）——basis 0 + grow 1 让行钮与徽标共占一行，行钮吃满剩余宽度 */
  li.vv-tree-node-failed > .vv-tree-row {
    flex: 1 1 0;
  }
  /* 节点级错误徽标：字形「!」+ danger 边框/文字（状态不靠颜色单独区分）；
     pill 圆角取 --vv-radius-full、字号取徽标档 --vv-fs-2xs（设计系统 §6 徽标档）。
     触控目标：钮盒 24px（WCAG 2.2 AA 2.5.8 底线，设计系统 §6.4）——**视觉环仍
     16px**：环改由 ::before 承担（钮自身无边框无底色），字形「!」在钮盒内居中；
     ::before 不入文本流 → 徽标可见文本仍是字形「!」（TSE-07 字形通道断言） */
  .vv-tree-node-badge {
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
  .vv-tree-node-badge::before {
    content: '';
    position: absolute;
    inset: 4px; /* 24 - 16 = 8 → 四边各 4px，环的外径仍 16px */
    border: 1px solid var(--ui-danger);
    border-radius: var(--vv-radius-full);
    pointer-events: none;
  }
  .vv-tree-node-badge:hover::before { background: var(--ui-hover-bg); }
  /* 错误卡 inline 变体（semantic-components.md §4 登记条目）：行内展开的节点级
     错误留痕——视觉段复用 app.css 的 .vv-error-detail / .vv-error-actions /
     .vv-error-action（错误卡同视觉语言、同文案来源）；样式值与 FileTree /
     MountsManager 的同变体副本逐值一致（每宿主一份 scoped 副本的既有形态）；
     承载位置在节点行内，非浮层（不入 OVERLAY_SELECTOR）、in-flow 无 z-index */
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
</style>
