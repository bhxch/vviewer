<script lang="ts">
  // 跨域 Worker blob 引导桥（模块级副作用，先于任何 foreign 渲染装配——CDN 直链
  // worker 的同源硬约束补面，见 foreignWorkerBridge.ts 头注）
  import './foreignWorkerBridge';
  import { onMount } from 'svelte';
  import TabBar from './TabBar.svelte';
  import ViewerPane from './ViewerPane.svelte';
  import FileTree from './FileTree.svelte';
  import TocView from './TocView.svelte';
  import MetaPanel from './MetaPanel.svelte';
  import GitSection from './GitSection.svelte';
  import GlobalSearchPanel from './GlobalSearchPanel.svelte';
  import QuickOpenPanel from './QuickOpenPanel.svelte';
  import WorkspaceTabsPanel from './WorkspaceTabsPanel.svelte';
  import SettingsCenter from './SettingsCenter.svelte';
  import MountsManager from './MountsManager.svelte';
  import ServerConnectForm from './ServerConnectForm.svelte';
  import type { TreeStore, TocEntry } from '@bhxch/vviewer-core';
  import type { OutlineEntry } from '@bhxch/vviewer-highlight';
  // 大纲门限截断（>2000 条折叠 + 展开全部）：门限/文案常量与切片纯函数单点在册
  import { OUTLINE_TRUNCATE_LIMIT, outlineDisplaySlice } from './outlineTruncate';
  // FE-2 导入改道：tab 模型/连接域符号自 openFlow façade 改直引域模块（依赖单向
  // tabsModel ← serverConnect，无环）；openFlow 退役为纯打开通道，AppShell 仅剩
  // 恢复句柄/归档桥/direct 挂载/快点击竞态判定四符号仍经 façade（其它消费方不动）
  import {
    tabStore,
    addTab,
    activateTab,
    closeTab,
    seedSeqFromSnapshots,
    addDirTabForRestore,
    originStoreIdOf,
    registryVersion,
    registerStore,
    reopenClosed,
    storeById,
    storeRevisions,
    workspacesView
  } from './tabsModel.svelte';
  import { reconnectRemoteStore, showStatusNotice, connectServer } from './serverConnect.svelte';
  import { loadLastServer } from './serverCapsCache';
  import {
    tryRestoreDirectory,
    bindArchiveOpenEvents,
    createDirectMountStore,
    hasUserActivity,
    openDirectoryViaPicker,
    openUrl,
    takeTokenBootstrap
  } from './openFlow.svelte';
  import {
    loadDirHandle,
    loadWorkspaces,
    saveDirHandle,
    type TabSnapshot
  } from './stores/session';
  import { migrateLegacyTabs, workspaceStore, type WorkspaceSnapshotItem, type WorkspaceSource } from './workspaceStore';
  import { loadSettings, onSettingsChanged, saveSettings, type Settings } from './stores/settings';
  import { recreateHighlightClient } from './highlightClient';
  // i18n/reduceMotion 接线（i18n 基建 D3/D11）：启动 + 设置订阅双通道应用
  import { setLocale, t } from './i18n/index.svelte';
  // 触屏档案接线（spec B §3.1，Task 2）：启动 + 设置订阅 + $effect 热更新三通道，
  // 全部只调单写点 applyTouchDataset（touchProfileState 不直引——读面经其内聚）
  import { applyTouchDataset, initTouchProfileProbe, syncTouchProfile } from './touchProfile.svelte';
  // 大纲滚动跟随句柄（code-outline Task 3）：ViewerPane 上行 firstVisibleLine 命令式快照
  import { firstOutlineVisibleLine } from './metaStore.svelte';
  import { VV_FOCUS_META_LANG } from './metaLangFocus';
  // D4 S-F3：恢复去重/活动对齐按 tab 路径身份键比较（快照拼写可为变体，与运行期
  // 规范拼写 tab 按归一键互中；快照路径不改写不迁移）。键两侧都经占位前缀剥除
  // （stripPlaceholderPrefix 单源，评审 High：运行侧占位 tab 不剥前缀键恒不等）
  import { pathIdentityKey } from './pathNorm';
  import { stripPlaceholderPrefix } from './tabOrder';
  import {
    chromeVisible,
    clampWidth,
    DEFAULT_LAYOUT,
    enterZen,
    // 别名避让：D-5 新增本地退出层 leaveZen，layout 的 exitZen（公共面，不改）
    // 改别名 exitZenLayout 引用
    exitZen as exitZenLayout,
    zenEscAction,
    zenPopAction,
    type LayoutSide,
    type LayoutSettings
  } from './layout';
  import {
    applyAppearanceFromSettings,
    applyFontsFromSettings,
    codeLineHeight,
    effectiveMode,
    onSystemModeChange,
    resolveMermaidTheme
  } from './theme';
  // 外观/字体注入反应（原 TopBar onMount 订阅链迁入，顶栏退役 Task 3）
  import { reactToFontsChange } from './fontsReaction';
  // 图标主题运行时（图标主题 spec §3.5，Task 3）：首调入口 + 订阅联动（sig diff）
  import { applyIconsFromSettings } from './iconTheme.svelte';
  import { reactToIconsChange } from './iconReaction';
  // builtin 图标主题 loader 注册（Task 4）：模块顶层 setBuiltinIconThemeLoader
  // 注入 'seti' vendor 实现——静态 import 保证注册先于 onMount 首调
  import './iconThemeBuiltins';
  import { loadEnabledFontFaces } from './stores/fontsStore';
  import { listDirectMounts, displayLabelForStore } from './mountsSync';
  // FE-2 纯模块抽出（root vitest 可直测，各带 *.test.ts 锁状态转移）：zen 守卫
  // 历史项状态机 / chrome 临时条 1.5s 可见性状态机 / 移动端双抽屉开合状态机
  import { ZenHistoryGuard } from './zenGuard';
  import { TempBarVisibility } from './tempBar';
  import {
    DRAWERS_CLOSED,
    closeVisibleDrawers,
    drawerBackdropVisible,
    toggleLeftDrawer,
    toggleRightDrawer,
    drawersAfterTreeOpen,
    openRightDrawerForMetaLang,
    type ShellDrawersState
  } from './shellDrawers';

  /** 文件树/面板的来源条目：workspace.sources（模型）× storeById（活动实例）的合成。
   * rootIndex/basePath 随模型透传（GlobalSearchPanel → globalSearch 的远程命中
   * 跨根归属依据；FileTree/QuickOpenPanel 不消费、结构多余字段无感）。 */
  interface TreeSource {
    label: string;
    store: TreeStore;
    rootIndex?: number;
    basePath?: string;
  }

  // 响应式副本：onSettingsChanged 订阅刷新（BUG-05）。此前是非响应式快照，
  // 设置面板改排除规则后 FileTree 拿不到新值
  let settings = $state(loadSettings());

  /**
   * locale/reduceMotion 初值与变更应用（i18n 基建 D3/D11）：setLocale 写 i18n
   * $state 镜像 + core 纯变量 + html[lang]（app.html 静态兜底 zh-CN 的运行时
   * 覆盖点）；reduceMotion 打标 html data-reduce-motion——'system' 移除属性
   * （CSS @media prefers-reduced-motion 块承接=现状语义），'on'/'off' 显式写值
   * （app.css 双块第二块的设置覆盖面）。启动（$state 初值后同步调用，首帧前
   * 生效）与 onSettingsChanged 订阅内双通道共用。
   */
  function applyLocaleAndReduceMotion(s: Settings): void {
    setLocale(s.locale); // 内部含 document 守卫
    // SSR/构建期（kit preview 服务端渲染管线）无 DOM——init 期调用链到此处必须守卫
    // （既有 DOM 触点全在 onMount/事件回调内，本函数是首个 init 期触点）
    if (typeof document === 'undefined') return;
    if (s.reduceMotion === 'system') delete document.documentElement.dataset.reduceMotion;
    else document.documentElement.dataset.reduceMotion = s.reduceMotion;
  }
  // 启动应用（首帧前，一次性初值语义）：经闭包读副本——init 期脚本体直读 $state
  // 触发 state_referenced_locally 警（编译器不知此处只取初值），闭包形态即取当下值
  const applyLocalePrefsAtStartup = (): void => applyLocaleAndReduceMotion(settings);
  applyLocalePrefsAtStartup();
  // 触屏档案启动通道（spec B §3.1，Task 2）：探测初始化 + 设置初值同步 + 首帧前
  // 打标（镜像上方 locale 初值通道「首帧前生效」口径）；闭包形态同源——init 期
  // 脚本体直读 $state 即 state_referenced_locally 警（applyLocalePrefsAtStartup 同款）
  const applyTouchProfileAtStartup = (): void => {
    initTouchProfileProbe();
    syncTouchProfile(settings);
    applyTouchDataset();
  };
  applyTouchProfileAtStartup();
  // D3 `?token=` URL 引导（残余收口，修 spec-deviations #2）：组件实例化期同步
  // 读参并剥离——先于首帧渲染与任何网络请求（restore 的快照重连探测全在 onMount
  // 之后）。takeTokenBootstrap 内部在返回前同步 history.replaceState 剥离
  // token/server 两参（非法 server/错误 token 等失败形态 URL 同样干净），返回
  // { base, token } 走既有 connectServer 通道（health → ticket Bearer 预检 →
  // lastServer 登记 → store/树）；失败落状态栏一次性提示（引导无表单挂点的既有
  // 错误通道）。与 restore 快照恢复的并发仲裁（spec §9 留给实跑定形，TKN-01/04
  // 实跑钉形）：引导连接与 restore 的 IndexedDB 读取并行竞速，restore 决策点的
  // 既有 hasUserActivity() 分流自然吸收先后序——连接后到（实测常态，e2e mock
  // 两跳 fetch 慢于 IndexedDB 空库读取）：决策点判假走 replaceAll 空快照，连接
  // 完成时引导来源/tab 落模型（TKN-01 断言不重复建源）；连接先到（慢盘等环境
  // 可达）：决策点判真走 mergeSnapshot，快照并入、引导数据保留。两序均不重复
  // 建源、不丢 tab。
  // SSR/构建期无 window：整块守卫跳过（既有 init 期 DOM 触点同守卫口径）。
  if (typeof window !== 'undefined') {
    const boot = takeTokenBootstrap(window.location, (issue) => {
      showStatusNotice(
        issue === 'invalid-server'
          ? t('notice.openflow.tokenServerInvalid')
          : t('notice.openflow.tokenOriginUnsupported')
      );
    });
    if (boot !== null) {
      void connectServer(boot.base, boot.token).catch((err: unknown) => {
        showStatusNotice(err instanceof Error ? err.message : String(err));
      });
    }
  }
  /** 移动端双抽屉开合（状态机在 shellDrawers.ts 纯模块，FE-2 抽出）：左=文件树
   *（≤900px 抽屉断点，shell .drawer 类）、右=MetaPanel/TOC（≤600px，.rightopen
   * 类，见样式媒体查询）——双抽屉独立开合（e937d05 钉死语义），断点门在事件侧
   * matchMedia 求值后经状态机转移。 */
  let drawers = $state<ShellDrawersState>(DRAWERS_CLOSED);
  /** 活动渲染实例的目录（ViewerPane ontoc 回调上行；markdown tab 有数据，其余为空） */
  let tocEntries = $state<TocEntry[]>([]);
  /** 目录数据的**归属 tab id**（ViewerPane ontoc 回调随数据一并上行；null = 无归属）。
   *  消费面（左栏目录视图的空态校正）据此区分两种「空」：① 当前 tab 确实无目录
   *  数据（落定空态 → 归位树视图）；② 切文件途中的清理报告（瞬时态——上一 tab
   *  的目录被清空、新文件内容尚未到位 → 不得归位，否则用户选的目录视图被一次
   *  切文件的瞬时空态静默踢回树视图且不可恢复）。 */
  let tocTabId = $state<string | null>(null);
  /** 活动渲染实例的代码大纲全量条目（code-outline Task 3：ViewerPane onoutline 回调
   * 上行，T1 协议保真 kind 全名含 reference.*；code 全量实例 tags.scm 提取异步到货，
   * 窗口/hljs 兜底/无 tags 语言为空数组）。UI 消费一律走下方 outlineDefinitions
   * 单源过滤值（评审 Minor 2），本态仅为过滤源。 */
  let outlineEntries = $state<OutlineEntry[]>([]);
  /**
   * 右面板视图（code-outline Task 3）：'toc' = 目录视图（md TOC / 代码大纲互斥，
   * 实例互斥保证两者不同时有数据），'meta' = 属性面板。初始 'meta'（mount 时无
   * 数据）；数据到达时未被用户动过则按「有目录默认目录」落位（下方 effect），
   * 点过切换器后保持用户选择（rightViewTouched 旗标，台账语义——文件切换不强行
   * 跳回默认视图）。会话内不持久化（spec §3，零快照/零 settings）。
   */
  let rightView = $state<'toc' | 'meta' | 'git'>('meta');
  /** 用户是否手动点过切换器（含子视图内语义性选择；轮询/重渲染不置位） */
  let rightViewTouched = $state(false);
  /** 左栏视图（spec A §4.1）：'tree'=文件树（默认），'toc'=目录视图（TocView 共享件）。
   * 会话态不持久化、不进快照、不进 layout.ts（零 settings/schema）。 */
  let leftView = $state<'tree' | 'toc'>('tree');
  /** zen 目录入口打开侧（spec A §4.2 Task 4）：'none'=未开，'left'/'right'=对应栏
   * 锁目录视图。UI 会话态不入 settings/快照/layout.ts（spec §4.2 拍板形态）；CSS
   * 按 .vv-shell 的 data-zen-side 条件放行对应 aside（app.css zen 块旁），关闭态置
   * undefined 不出属性。toggleZen 退出只重置本态不关抽屉（中性动作零回滚——混合
   * 场景规划评审 F4 落定，见 toggleZen 注释）。 */
  let zenSide = $state<'none' | 'left' | 'right'>('none');
  /** 有效视图派生（spec A Task 3 恒等引入，Task 4 加 zen 项）——消费点：左栏渲染
   * 分支（leftViewEff）/ 右栏渲染分支与 gitRepoDir 透传门（rightViewEff）/ 滚动
   * 跟随门。zen 打开的栏锁目录视图经派生注入，不改写用户会话态（关闭侧零污染，
   * 零散写点为零）；写点只在切换器点击、校正 effect 与 zen 浮钮通道。zen 项读
   * settings.layout.zen（layout 派生声明在脚本后段，此处直读同一 $state 跟踪面，
   * 与 layout.zen 语义等价）。 */
  const leftViewEff = $derived(settings.layout.zen && zenSide === 'left' ? 'toc' : leftView);
  const rightViewEff = $derived(settings.layout.zen && zenSide === 'right' ? 'toc' : rightView);
  /**
   * git 可用性（git-panel Task 2）：ViewerPane ongitAvailable 上行的 per-tab 探测
   * 结果（repoDir；null = 不可用/未探测到）。语义随激活 tab——tab 身份变化
   * 即清空（下方 effect），新 tab 渲染完成后的后台 probe 异步再上行；Git 第三钮
   * 显隐 = gitInfo !== null（探测可用才出现，spec §4）。
   */
  let gitInfo = $state<{ repoDir: string } | null>(null);
  /** 滚动跟随激活行（0 起大纲条目 line；null = 跟随未启用/视口前无符号） */
  let activeOutlineLine = $state<number | null>(null);

  /** ViewerPane onoutline 接线（稳定函数引用）：outline 轮询 effect 以此为闭包，
   * 内联箭头会随父重渲染换新引用触发无谓的轮询重启—— ontoc 现状（仅在回调时点
   * 调用）不受影响，onoutline 消费面在轮询 effect 内须稳定。 */
  function pushOutlineEntries(entries: OutlineEntry[]): void {
    outlineEntries = entries;
  }

  /** ViewerPane ongitAvailable 接线（稳定函数引用，pushOutlineEntries 同款理由）：
   *  probe 为 fire-and-forget 异步上行，回调仅在到达时点被调用。 */
  function pushGitInfo(a: { repoDir: string } | null): void {
    gitInfo = a;
  }

  /** 代码大纲定义条目（引用过滤单源，code-outline Task 3 评审 Minor 2）：切换器
   * 显隐/默认落位/OutlineView 传参/跟随二分四处统一消费——纯引用 outline（无
   * definition 配对的形态）不显示切换器与大纲视图，避免空列表视图与跟随空转。
   * 2MB python 可产数千定义条目，本值仍为全集（显隐判定只看非空与截断正交），
   * 渲染/跟随消费走下方 outlineDisplayed 显示集。 */
  const outlineDefinitions = $derived(outlineEntries.filter((e) => !e.kind.startsWith('reference.')));

  /**
   * 大纲展开态（门限截断 >2000 条折叠 + 「全部展开」）：false = 截断态（显示集取
   * 前 OUTLINE_TRUNCATE_LIMIT 条），true = 全量。tab 身份变化即重置折叠——新文件
   * 重新从截断态开始；同 tab 的 outline 轮询上行 / rev++ 重渲染 id 不变不重置
   * （OUT-02「同 tab 重渲不清空大纲面板」豁免通道的截断态版本）。读 tab id 写
   * state，非依赖无自读自写环（下方 gitInfo 清空同款模式）。重置粒度精确口径：
   * effect 依赖是 activeTabs 派生（tabsOf 每次 filter 产新数组），后台 tab 关闭/
   * 重排等任意 list 突变都会重跑并把已展开态拍回截断——与 gitInfo 清空同款粗粒
   * 度（一致性优先，未做 id 比对收窄；激活 tab 不变的 list 突变属罕见路径）。
   */
  let outlineExpanded = $state(false);

  $effect(() => {
    void activeTabs.find((t) => t.active)?.id;
    outlineExpanded = false;
  });

  /** 大纲显示集（outlineTruncate 单点切片）：OutlineView 渲染与跟随二分同吃
   * 此值——截断态下二分落点恒在显示前缀内，必有对应渲染行可挂（设计警示：只改
   * 渲染端会让 >门限条目的跟随高亮无行对应）。展开后透传全集。 */
  const outlineDisplayed = $derived(outlineDisplaySlice(outlineDefinitions, outlineExpanded));

  /** 截断态旗标（提示条 + 「全部展开」在场与否）：恰等于门限不截断 */
  const outlineTruncated = $derived(!outlineExpanded && outlineDefinitions.length > OUTLINE_TRUNCATE_LIMIT);

  /** 「全部展开」动作（OutlineView onexpandall 上抛）：翻展开态，显示集切片取消 */
  function expandOutlineAll(): void {
    outlineExpanded = true;
  }

  /**
   * 大纲点击跳转（code-outline Task 3）：pendingLine 既有通道（GlobalSearchPanel
   * BUG-09 同款对象扩展字段，不进 Tab 接口与会话快照）——写激活 tab 一次性
   * pendingLine（1 起），ViewerPane 渲染 effect 重跑消费（revealLine 定位）。
   * 与 GlobalSearchPanel 的差异：搜索恒经 addTab 新建 tab（tab prop 换引用即重跑），
   * 大纲点击落在本已渲染的激活 tab 上——渲染 effect 对 pendingLine 的读取在异步段
   * （await dispatch 之后）不被 track，须自带重跑触发器：tabStore.touchActiveTab()
   * 既有通道（字体/图标变更链同消费方，评审 Minor 1 收编内联 rev++）。line 0 起 →
   * 通道 1 起。
   */
  function onOutlineJump(line: number): void {
    const tab = activeTabs.find((t) => t.active);
    if (!tab) return;
    Object.assign(tab, { pendingLine: line + 1 });
    tabStore.touchActiveTab();
  }

  // 右面板默认落位（code-outline Task 3 裁决）：rightView 初始 'meta'，数据到达
  // 时未被用户动过则按「有目录默认目录」落位——文件切换后新文件有目录数据（md
  // TOC 或代码大纲定义条目，与切换器显隐同源 outlineDefinitions）即跟随 'toc'，
  // 无数据回落 'meta'（含切换器消失的空态归位）；rightViewTouched 后本 effect 不
  // 再写（保持用户选择）。读 entries 写 rightView，无自读自写环。
  $effect(() => {
    if (rightViewTouched) return;
    rightView = tocEntries.length > 0 || outlineDefinitions.length > 0 ? 'toc' : 'meta';
  });

  // toc 空态回落校正（终审 Minor）：touched 后切到无目录数据文件，切换器目录钮随
  // 数据消失，rightView 停留 'toc' 落入下方渲染分支的 MetaPanel 兜底空态——「属
  // 性面板在场但无钮 active」失真。此处归位 'meta'（不置 touched：台账只记用户显
  // 式选择，默认落位 effect 维持关闭）；写值即出条件（'meta' 不再命中首行门），无
  // 自读自写环。模板表达式禁写 state，故校正以 effect 承载（与上方落位同族）。
  $effect(() => {
    if (rightView !== 'toc') return;
    if (tocEntries.length > 0 || outlineDefinitions.length > 0) return;
    rightView = 'meta';
  });

  // 左栏目录视图空态校正（spec A Task 3，镜像右栏校正同族）：leftView 停留 'toc' 而
  // 目录数据消失（切换器随数据消失）时归位 'tree'。不置 touched 台账（记档：spec
  // 「镜像 rightView 语义」取会话态+不持久化本体——leftView 无「有数据默认落位」
  // effect，默认恒 'tree'，touched 旗标无消费面故不设；rightView 的 touched/默认
  // 落位机制服务于「有数据默认目录」落位，语义面不同）。写值即出条件，无自读自写环。
  //
  // 空态归属判据（2026-11-21 补，TOC-09 期望语义）：目录数据为空有两种成因——
  // ① **落定空态**：当前 tab 的内容已渲染完且确实无目录数据（正文/图片/无标题
  //    文件）→ 归位 'tree'（否则切换器随数据消失，用户滞留在空目录视图里回不去
  //    树视图）；② **瞬时空态**：切文件途中上一 tab 的目录被清空、新文件内容尚未
  //    到位（两侧在数组上都表现为「空」）→ **不得**归位——否则用户选的目录视图被
  //    一次切文件的瞬时空态静默踢回树视图且不可恢复（TOC-09 期望：切文件后目录
  //    条目换源、树仍 hidden 保留实例）。判据取「空态归属的 tab id 是否即当前激活
  //    tab」：ViewerPane 随数据一并上行归属（cleanup 的清理报告归属上一 tab）。
  $effect(() => {
    if (leftViewEff !== 'toc') return;
    if (tocEntries.length > 0 || outlineDefinitions.length > 0) return;
    const activeTabId = activeTabs.find((t) => t.active)?.id ?? null;
    // 归属判据：空态归属当前激活 tab（或当前无激活 tab——无内容可等）才归位；
    // 归属上一 tab = 切文件途中的清理报告（瞬时态）→ 保持目录视图等新数据到位。
    if (tocTabId !== null && activeTabId !== null && tocTabId !== activeTabId) return;
    leftView = 'tree'; // 数据消失归位（写值即出条件，无自读自写环）
  });

  // 滚动跟随节流循环（code-outline Task 3）：激活实例为 code 全量模式时 metaStore
  // 总线持有 firstVisibleLine 句柄（窗口路径缺席 → 静默不启用，spec §3）。节流取
  // 200ms interval 而非 rAF 滚动监听：实例句柄无滚动事件上行面（命令式快照读数），
  // 轮询是唯一触达通道，与既有 250ms 轮询家族（watchEngine/getInspector/meta）同制；
  // 二分吃 outlineDisplayed 显示集（评审 Minor 2 单源过滤 × 门限截断切片，与
  // OutlineView 渲染集同源——截断态高亮不落到无渲染行的门限外条目），值不变不写
  // （避免无谓的 OutlineView 重渲染）。
  $effect(() => {
    const defs = outlineDisplayed;
    if (defs.length === 0) return;
    // 目录视图门（终审 Minor；spec A Task 3 扩左右任一在场）：'toc' 是大纲唯一在场
    // 视图——旧 'meta' 门在 spec ⑤ 引入 'git' 视图后放行了 Git 视图（OutlineView
    // 不在场，高亮值无人消费，读句柄+二分约 200ms/次空转）；spec A 起左栏目录视图
    // 同消费大纲渲染（TocView 共享件），左右任一目录视图在场即跟随（activeLine 为
    // 共享单值，双视图同显时同高亮，无害）；翻回目录视图由本 effect 对 eff 派生的
    // 依赖重启轮询（cleanup 归零 activeOutlineLine，首 tick 内恢复），读 state 写
    // state 无自读自写环。
    if (rightViewEff !== 'toc' && leftViewEff !== 'toc') return;
    const timer = setInterval(() => {
      const line = firstOutlineVisibleLine();
      if (line === null) return;
      // 二分：最后一个 line ≤ 首可视行的条目（文档序 = line 升序，T1 输出契约）
      let lo = 0;
      let hi = defs.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (defs[mid]!.line <= line) {
          found = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const next = found >= 0 ? defs[found]!.line : null;
      if (next !== activeOutlineLine) activeOutlineLine = next;
    }, 200);
    return () => {
      clearInterval(timer);
      activeOutlineLine = null;
    };
  });
  /** 全局搜索面板开关（M6 T4）：Ctrl+Shift+F 打开，Esc 面板内关闭 */
  let globalSearchOpen = $state(false);
  /** 快速打开面板开关（BUG-03）：Ctrl+P 切换，Esc 面板内关闭 */
  let quickOpenOpen = $state(false);
  /** tab 管理覆盖层面板开关（T6）：Alt+W / TabBar「管理」切换，Esc/外点面板内关闭 */
  let wsPanelOpen = $state(false);
  /** 统一设置中心开关（settings center spec §2）：标签栏动作簇 ⚙（onsettings
   * 回调）与 Ctrl+, 双入口切换，Esc 面板内关闭（SettingsPanel 弹层退役，挂点归
   * AppShell——与其余 overlay 面板同层，标签栏隐藏态 Ctrl+, 可达不变式保持）。
   * settingsCenterEl 为组件实例引用：关闭统一走组件导出的 requestClose()——
   * 脏态由组件内弹确认裁决（spec §3），Ctrl+,/⚙ 关闭路径不直翻开关绕过确认。 */
  let settingsCenterOpen = $state(false);
  let settingsCenterEl: { requestClose(): void } | null = $state(null);

  function toggleSettingsCenter(): void {
    if (!settingsCenterOpen) {
      settingsCenterOpen = true;
      return;
    }
    settingsCenterEl?.requestClose();
  }

  /**
   * 目录管理页开关（目录挂载 spec §5 阶段四）：标签栏动作簇「目录」与 Ctrl+Alt+M
   * 双入口，SettingsCenter 同形态（.vv-mounts-manager 已入册 OVERLAY_SELECTOR——zen Esc
   * 优先级「面板优先只关面板」判定依赖；移动端返回键承接同通道）。挂载态由组件
   * 导出的 requestClose() 统一关闭（表单在场先关表单，组件内裁决）。
   */
  let mountsOpen = $state(false);
  let mountsEl: { requestClose(): void } | null = $state(null);

  function toggleMountsManager(): void {
    if (!mountsOpen) {
      mountsOpen = true;
      return;
    }
    mountsEl?.requestClose();
  }

  /**
   * 主题写入路径（顶栏退役 Task 2 自 TopBar 迁入壳层；标签栏收敛 Task 1 换签名：
   * 融合菜单 TabBarMenu 的 onsettheme 宿主实现，主题轮换退役改三显式项——spec §8
   * 裁决）：mode 显式入参 → 本组件 settings 响应式副本上变更 → saveSettings 落盘
   * （副本经 onSettingsChanged 订阅与持久层恒同步）→ html data-theme-mode 打标
   * （设置中心「亮暗模式」路径同款，订阅内亦会同步打标）。'system' 模式的暗色由
   * app.css @media prefers-color-scheme 处理，无需 JS；注入不在此直调：saveSettings
   * → onSettingsChanged 订阅 → effectiveMode 变化命中 diff（spec 2026-10-12 §2.4）。
   */
  function setThemeMode(mode: Settings['themeMode']): void {
    settings.themeMode = mode;
    saveSettings(settings);
    document.documentElement.dataset.themeMode = mode;
  }

  /**
   * 0 目录空态引导区（侧栏多根 spec §2.3）：sources.length===0 时侧栏以引导区
   * 替代纯文案——「连接服务器」就地展开 ServerConnectForm（连接成功 onconnected
   * 收起）、「粘贴 URL」行内提交 openUrl。「打开文件夹」恒可用不做禁用态
   * （Global Constraints：openDirectoryViaPicker 已内建 input fallback）。
   */
  let emptyServerOpen = $state(false);
  let emptyUrl = $state('');

  // 陈旧态复位（终审 Minor）：来源 0→>0 跳变（连接/打开文件夹/拖入成功）时空态
  // 分支整体卸载，emptyServerOpen 残留 true——回到 0 态会「自动展开表单」，此处
  // 归零；只在真展开时写 state（其余跳变零触发）
  $effect(() => {
    if (sources.length > 0 && emptyServerOpen) emptyServerOpen = false;
  });

  function submitEmptyUrl(e: SubmitEvent): void {
    e.preventDefault();
    const url = emptyUrl.trim();
    if (url !== '') {
      openUrl(url);
      emptyUrl = '';
    }
  }

  // ---------- 布局自由化（spec 2026-10-19 §2）：折叠/调宽 ----------
  // settings.layout 是唯一事实源：折叠/宽度变更即时 saveSettings 落盘（既有链路
  // onSettingsChanged → settings 副本刷新），刷新/重启由 loadSettings 恢复。

  const layout = $derived(settings.layout);

  /** 局部合并写回 layout 节：读最新持久值只改目标字段（同 SettingsPanel.persist
   * 惯例——设置中心等其他订阅方管理的字段不被本组件旧副本覆盖）。 */
  function updateLayout(patch: Partial<LayoutSettings>): void {
    const fresh = loadSettings();
    fresh.layout = { ...fresh.layout, ...patch };
    saveSettings(fresh);
  }

  /** Alt+Z：翻转代码视图自动换行（读最新持久值只改该字段，updateLayout 同惯例）；
   * 存活代码实例由 ViewerPane 设置订阅原地切换 */
  function toggleCodeWordWrap(): void {
    const fresh = loadSettings();
    fresh.codeWordWrap = !fresh.codeWordWrap;
    saveSettings(fresh);
  }

  /** 拖拽调宽会话（null = 未拖拽）：startX/startW 锚定增量数学，dragW 为实时
   * 预览宽（clamp 后）；松手才 updateLayout 落盘（拖拽途中学不写 localStorage）。 */
  let drag = $state<{ side: LayoutSide; startX: number; startW: number } | null>(null);
  let dragW = $state(0);

  /** 渲染宽 = 拖拽中的预览值，否则持久值（拖拽实时预览、松手落盘，spec §2）。 */
  const leftW = $derived(drag?.side === 'left' ? dragW : layout.leftWidth);
  const rightW = $derived(drag?.side === 'right' ? dragW : layout.rightWidth);

  function startDrag(side: LayoutSide, e: PointerEvent): void {
    // 抽屉断点（≤900px）不调宽：与 onTreeOpen 的 matchMedia 同引擎同条件
    if (window.matchMedia('(max-width: 900px)').matches) return;
    e.preventDefault(); // 防拖拽启动文本选择
    drag = { side, startX: e.clientX, startW: side === 'left' ? layout.leftWidth : layout.rightWidth };
    dragW = drag.startW;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function moveDrag(e: PointerEvent): void {
    if (drag === null) return;
    const dx = e.clientX - drag.startX;
    // 左栏向右拖增宽、右栏向左拖增宽（同一条增量数学取反）
    dragW = clampWidth(drag.side, drag.side === 'left' ? drag.startW + dx : drag.startW - dx);
  }

  function endDrag(): void {
    const d = drag;
    drag = null;
    if (d === null) return;
    updateLayout(d.side === 'left' ? { leftWidth: dragW } : { rightWidth: dragW });
  }

  // ---------- 语言轻入口跳转消费（renderer-lang-override spec §4.2，Task 6） ----------
  // 状态栏浮层/Tab 右键「语言」项经 requestMetaLangFocus（document CustomEvent
  // 单通道，metaLangFocus.ts）到此：桌面右栏折叠先展开（updateLayout 走持久链），
  // 移动端（≤600px 断点，右栏收进抽屉的同一媒体查询条件）先开抽屉；随后聚焦
  // MetaPanel 语言行 input[list="vv-lang-datalist"]（Task 5 契约 id，MetaPanel
  // 唯一持有）。展开是响应式 DOM 更新——焦点查询等一帧再取节点（Svelte 5 事件
  // 驱动更新同步落地，rAF 在其后必见新 DOM；未在场（无 tab）时 querySelector
  // 落空静默跳过）。
  $effect(() => {
    const onFocusMetaLang = (): void => {
      // 语言行在属性视图（code-outline Task 3 切换器）：先落位 'meta' 再展开/聚焦，
      // 否则目录视图在场时 input 不在 DOM 落空。轻入口是用户对属性视图的显式选择
      // → 一并置 rightViewTouched（否则大纲稍后到货的默认落位 effect 会把视图翻回
      // 「目录」，刚聚焦的语言行再次离场——LANG-06 实证竞态），后续文件切换保持
      // 用户选择（台账语义同切换器点击）。
      rightViewTouched = true;
      rightView = 'meta';
      if (window.matchMedia('(max-width: 600px)').matches) drawers = openRightDrawerForMetaLang(drawers); // 移动端先开抽屉
      else if (layout.rightCollapsed) updateLayout({ rightCollapsed: false }); // 桌面折叠先展开
      requestAnimationFrame(() => {
        document.querySelector<HTMLInputElement>('input[list="vv-lang-datalist"]')?.focus();
      });
    };
    document.addEventListener(VV_FOCUS_META_LANG, onFocusMetaLang);
    return () => document.removeEventListener(VV_FOCUS_META_LANG, onFocusMetaLang);
  });

  // ---------- chrome 隐藏与 zen（spec 2026-10-19 §2/§3，Task 2） ----------

  /** chrome 有效可见性（chromeVisible 纯函数）：zen 全件覆盖，非 zen 按显式字段 */
  const vis = $derived(chromeVisible(settings.layout));

  /**
   * 标签栏「临时条」态（spec §2 隐藏唤出 / §3 zen 退出条共用机制，取实现
   * 简者——临时条就是真实 TabBar 本体的半透覆盖形态，不渲染第二份组件，
   * 避免双实例快捷键/状态漂移）：隐藏后顶边悬停唤出，移开 1.5s 再隐；zen 下
   * 临时条右键菜单即退出通道之一（通道全集：Esc/Ctrl+Alt+Z/移动端浮钮/返回键/
   * 临时条右键菜单——顶边热区随 TopBar 退役删除，Task 3）。定时器在退出 zen
   * 与组件卸载时清理。
   */
  let tabTemp = $state(false);
  // 状态机在 tempBar.ts 纯模块（FE-2 抽出，tempBar.test.ts 锁状态转移）：可见性
  // 经 onChange 回调上行（$state 副本供 TabBar 的 temp/hidden props 消费），
  // 1.5s 收回/排定窗口内重唤重置计时/立即收回清定时器语义单点在模块内
  const tabTempBar = new TempBarVisibility((v) => (tabTemp = v));

  function clearTempTimers(): void {
    tabTempBar.dismiss();
  }

  /**
   * zen 进出（spec §3）：enterZen/exitZen 只翻 zen 字段（正交性——其余字段不被
   * 改写，退出即还原）；持久化复用 updateLayout。viaPopstate=退出由返回键 popstate
   * 触发——守卫历史项已被该次回退弹出，history 补偿跳过（zenGuard.update）。
   * 进入时弹 toast 告知退出通道（桌面 Esc/Ctrl+Alt+Z，移动端浮钮/返回键）——
   * zen 覆盖全部 chrome，无此提示退出通道不可发现（移动端有常驻浮钮，桌面全凭
   * 快捷键）。
   */
  let zenToast = $state('');
  let zenToastTimer: ReturnType<typeof setTimeout> | null = null;

  function showZenToast(text: string): void {
    zenToast = text;
    if (zenToastTimer !== null) clearTimeout(zenToastTimer);
    zenToastTimer = setTimeout(() => {
      zenToast = '';
      zenToastTimer = null;
    }, 4500);
  }

  /** 立即收回 toast（退出 zen 时调用——提示语义只属于 zen 在场期间，退出后残留
   * 到 timer 到点会盖在恢复的 chrome 上） */
  function dismissZenToast(): void {
    if (zenToastTimer !== null) clearTimeout(zenToastTimer);
    zenToastTimer = null;
    zenToast = '';
  }

  function toggleZen(viaPopstate = false): void {
    const fresh = loadSettings();
    const zen = !fresh.layout.zen;
    if (zen) {
      // 进入分支：写盘 zen=true + 提示退出通道 + 压移动端守卫（语义零变化）
      fresh.layout = enterZen(fresh.layout);
      saveSettings(fresh);
      showZenToast(
        isDrawerBreakpoint() ? t('shell.zen.toastMobile') : t('shell.zen.toastDesktop')
      );
      zenGuard.update(true, viaPopstate, isDrawerBreakpoint());
    } else {
      // 退出分支：委派 leaveZen（持久化与本地副作用分离——本函数不再自行写盘，
      // 否则 leaveZen 内 loadSettings() 读到已写的 zen=false 幂等早退，退出副作用
      // 只能靠 notify 回调兜底（而那条路把 viaPopstate 写死为 false））
      leaveZen(viaPopstate);
    }
  }

  /**
   * zen 退出的**本地副作用层**（D-5 统一退出通道）：从 toggleZen 退出分支体原样
   * 抽出——复位 zenSide / 清临时条定时器 / 收回进入 toast / 消费移动端 history
   * 守卫。四条动作与原分支体逐条等价（零新增）。
   *
   * 退出只重置 zenSide 不关抽屉（spec A Task 4，混合场景规划评审 F4 落定）：
   * ✕/菜单/Ctrl+Alt+Z 可在侧开时直退 zen——残留 zenSide 会让非 zen 态命中
   * data-zen-side 放行规则；而退出是中性动作不回滚任何 drawers 开合位（进 zen
   * 前左抽屉已开 → zen 期浮钮开侧 → 直退 zen：按「退出关抽屉」实现会关掉进
   * zen 前就开着的抽屉，违反 mLZ-04「进入前开态还原」语义；实现上也无法区分
   * 开合来源，本落定绕开该不可行面——mLZ-04 与「浮钮开的抽屉退出后保持」两面
   * 同时成立）。
   *
   * 本层**不写盘**（持久化归 leaveZen 层）：设置中心路径经 onSettingsChanged 订阅
   * 落盘，若本层写盘会 saveSettings → notify → 同一回调 → 无限递归。
   *
   * 幂等：四条动作各自幂等；zenGuard.update 内部 armed 一次性置位 → 最多触发一次
   * history.back()（leaveZen 的写盘会同步触发订阅回调先跑一次本层，随后 leaveZen
   * 再跑一次 viaPopstate 版本——两次皆幂等）。
   */
  function applyZenExitEffects(viaPopstate: boolean): void {
    zenSide = 'none';
    clearTempTimers();
    dismissZenToast();
    zenGuard.update(false, viaPopstate, isDrawerBreakpoint());
  }

  /**
   * zen 退出层（toggleZen 的对偶，幂等）：持久化（zen=false 落盘）+ 本地副作用层。
   *
   * 幂等门：已非 zen 直接返回——不重复写盘、不重复触发退出副作用（设置中心路径
   * 已经写过盘时经 onSettingsChanged 回调进本层，此处早退）。
   * viaPopstate 只透传给副作用层：popstate 路径在 onPopstate 已先 zenGuard.consume()
   * （armed=false）→ 任何 update(false, …) 都在 armed 早退处返回，不会二次
   * history.back()——「返回键退出 zen」语义原样保留。
   */
  function leaveZen(viaPopstate = false): void {
    const fresh = loadSettings();
    if (!fresh.layout.zen) return; // 幂等：已非 zen 不重复写盘
    fresh.layout = exitZenLayout(fresh.layout);
    saveSettings(fresh);
    applyZenExitEffects(viaPopstate);
  }

  // ---------- zen 目录入口（spec A §4.2/§8 Task 4）：双浮钮 + zenSide 单开 ----------

  /** 浮钮点击（显隐门=目录数据非空，spec §8 落定 2，渲染侧 {#if}）：同侧再点=关
   * （closeZenSide）；异侧=关旧开新（zenSide 单值天然单开语义）。开=置侧且按断点
   * 分流（spec §8 落定 1）：左栏抽屉断点（≤900px）→ 复用抽屉状态机开左抽屉
   * （shell .drawer 类既有通道——移动端仅加 zenSide 不开抽屉 = 栏停在屏外可见
   * 不可达）；右栏手机断点（≤600px）→ 开右抽屉；桌面断点仅置 zenSide（data-zen-side
   * flex 放行通道）。置位非切换（已开保持开——openRightDrawerForMetaLang 同形）。 */
  function toggleZenSide(side: 'left' | 'right'): void {
    if (zenSide === side) {
      closeZenSide();
      return;
    }
    zenSide = side;
    if (side === 'left' && isDrawerBreakpoint()) {
      drawers = { ...drawers, leftOpen: true };
    } else if (side === 'right' && window.matchMedia('(max-width: 600px)').matches) {
      drawers = { ...drawers, rightOpen: true };
    }
  }

  /** 显式关闭动作（浮钮再点 / Esc / 返回键）：zenSide 归位 + 断点下关对应侧抽屉。
   * 不做开合来源区分（混合场景规划评审 F4 落定）——抽屉是该动作链的载体，随之
   * 关闭与 ☰ toggle 翻转语义同族；「进 zen 前抽屉已开、zen 期浮钮关闭」属用户对
   * 目录栏的显式关闭请求，不视为回滚。Esc 通道无 history 面；返回键通道在
   * onPopstate 分支消费守卫后重 arm（镜像 closeOverlay 分支不变式）。 */
  function closeZenSide(): void {
    const side = zenSide;
    zenSide = 'none';
    if (side === 'left' && isDrawerBreakpoint()) {
      drawers = { ...drawers, leftOpen: false };
    } else if (side === 'right' && window.matchMedia('(max-width: 600px)').matches) {
      drawers = { ...drawers, rightOpen: false };
    }
  }

  // ---------- zen 移动端（spec §3.1，Task 4）：返回键拦截 / 浮钮 / 抽屉入口 ----------

  /** 抽屉断点（≤900px，与既有抽屉/调宽判定同一条件同引擎）：移动端 zen 行为
   * （守卫压入）以此为门；浮钮/抽屉头部的视觉开关用同一断点的媒体查询（CSS，
   * 改断点两处同步）。桌面断点不压守卫——桌面无返回键语义，history 保持纯净。 */
  function isDrawerBreakpoint(): boolean {
    return window.matchMedia('(max-width: 900px)').matches;
  }

  /**
   * zen 守卫历史项状态机（spec §3.1 返回键拦截，FE-2 抽在 zenGuard.ts 纯模块——
   * zenGuard.test.ts 锁状态转移）：移动端进 zen 时压入 {vvZen:1}，Android 返回键
   * 触发 popstate 时按 zenPopAction 分派（与桌面 Esc 同一状态机的第二触发源
   * ——面板开先关面板、无面板退 zen）。不变式：移动断点下 zen 在场即守卫在当前
   * 历史项——closeOverlay 消费守卫后重新压入（onPopstate）；非 popstate 通道退出
   * （浮钮/菜单/Esc/快捷键）时 history.back() 消费之，返回键语义回归原生（不劫持
   * 正常导航）。守卫项跨 reload 存活（history.state 持久），reload 落 zen 时由
   * onMount 认领或补压（浮钮即在场 + 返回键仍可退出，无困死路径）。
   */
  const zenGuard = new ZenHistoryGuard(() => history);

  /**
   * 关闭最上层 overlay（返回键承接桌面「Esc 先关面板」优先级，一次一个）：chrome
   * 菜单 > AppShell 自有面板（状态直关）> 外组件面板（设置/文件内搜索/远端源等）
   * ——后者对检测到的面板根派发合成 Esc，由各面板自带关闭处理器动作（仓库统一
   * dialog 容器 keydown 模式；window 兜底监听经 bubbles 到达），与桌面同一关闭
   * 通道。Svelte DOM 刷新在微任务批量落地，同步冒泡到 window 的 AppShell Esc
   * 分支仍见面板在 DOM（zenEscAction → closeOverlay 不叠加），不会级联退 zen
   * （桌面物理 Esc 同机制）。
   */
  function closeTopOverlayForZen(): void {
    if (chromeMenu !== null) {
      chromeMenu = null;
      return;
    }
    if (globalSearchOpen) {
      globalSearchOpen = false;
      return;
    }
    if (quickOpenOpen) {
      quickOpenOpen = false;
      return;
    }
    if (wsPanelOpen) {
      wsPanelOpen = false;
      return;
    }
    document.querySelector(OVERLAY_SELECTOR)?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
  }

  function onPopstate(): void {
    // chromeMenu 不在 OVERLAY_SELECTOR（AppShell Esc 分支同序：菜单 > overlay > 侧开 > zen）
    const action = zenPopAction({
      guardArmed: zenGuard.isArmed,
      overlaysOpen: anyOverlayOpen() || chromeMenu !== null,
      zenSideOpen: zenSide !== 'none',
      zen: layout.zen
    });
    if (action === 'ignore') return; // 守卫不在场：正常导航，放行
    if (action === 'exitZen') {
      zenGuard.consume(); // 本次回退已弹出守卫项，toggleZen 不再 history.back
      toggleZen(true);
      return;
    }
    if (action === 'closeZenSide') {
      // spec A Task 4 新档：返回键先关 zen 打开的栏（closeZenSide 含断点关抽屉）、
      // zen 保持；守卫项已被本次回退消费，关侧后重新压入——镜像 closeOverlay 分支
      // 维持「zen 在场即守卫在顶」不变式，下次返回继续承接（否则下一次返回键直接离页）
      closeZenSide();
      zenGuard.arm();
      return;
    }
    // closeOverlay：返回键先关面板、zen 保持；守卫项已被本次回退消费，关面板后
    // 重新压入——维持「zen 在场即守卫在顶」不变式，下次返回继续承接
    closeTopOverlayForZen();
    zenGuard.arm();
  }

  /** chrome 右键菜单（spec §2 隐藏入口 / §3 布局菜单项）：条目 =「隐藏/显示标签栏」
   * + zen 进出，按当前 layout 状态即时计算。顶栏菜单归属标识（bar 字段）随 TopBar
   * 退役删除——标签栏临时条（含 zen 态）右键同此菜单。 */
  let chromeMenu = $state<{ x: number; y: number } | null>(null);
  let chromeMenuEl = $state<HTMLElement | null>(null);

  function onShellContextMenu(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    // 输入元素保留原生菜单（粘贴/拼写检查）；tab 行放行给 TabBar 自有右键菜单
    if (t.closest('input, textarea, select') !== null) return;
    const tabbar = t.closest('.vv-tabbar');
    if (tabbar === null) return;
    if (t.closest('.vv-tab') !== null) return;
    e.preventDefault();
    // 视口收敛（菜单 min-width 10em / 两项 ~80px 高）
    chromeMenu = {
      x: Math.min(e.clientX, window.innerWidth - 170),
      y: Math.min(e.clientY, window.innerHeight - 110)
    };
  }

  function menuToggleVisible(): void {
    const show = !layout.tabBarVisible;
    updateLayout({ tabBarVisible: show });
    // L1：从临时条右键重显，temp 态与定时器同步清——条已常显，残留 temp 类会使
    // 半透/覆盖形态滞留，残留定时器会在常显条上误触发隐藏竞态
    if (show) tabTempBar.dismiss();
  }

  $effect(() => {
    // 菜单外点关闭（TopBar ws 菜单同模式：pointerdown 命中菜单内不关，避免
    // pointerdown 先关导致条目 click 丢失）
    if (chromeMenu === null) return;
    const onDown = (e: PointerEvent): void => {
      const t = e.target as Node | null;
      if (t !== null && chromeMenuEl?.contains(t) === true) return;
      chromeMenu = null;
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  });

  /**
   * overlay 开合判定的最准信号（台账裁决点）：各覆盖层面板均为 {#if} 条件挂载，
   * 在 DOM 即开——实时查询比在多处镜像 $state 布尔更准（设置中心 settingsCenterOpen
   * 虽为 AppShell 自有状态、文件内搜索存 ViewerPane，判定统一走 DOM 实读更不易漂移；
   * 类名清单 = 各面板根类，新面板接入时在此追加）。
   * 消费方：移动端 popstate（onPopstate，面板不被该事件关闭、实时读安全）与
   * 桌面 Esc 的 capture 相快照（snapOverlay——keydown 冒泡相面板已被其自带
   * handler 同步移除，实时读不可用，见 snapOverlay 注释）。
   */
  const OVERLAY_SELECTOR = [
    '.vv-settings-center',
    '.vv-mounts-manager',
    '.vv-gsearch',
    '.vv-quickopen',
    '.vv-wspanel',
    '.vv-search-panel',
    '.vv-wscreate',
    '.vv-remotesrc',
    '.vv-tabctx',
    // 顶栏退役 Task 2 + 标签栏收敛 Task 1：TabBar 左端融合菜单浮层（瞬态菜单同
    // .vv-tabctx 语义——桌面 Esc 只关菜单不退 zen，移动端返回键可关不残留）；
    // 原 .vv-ws-pop 条目删除（工作区子菜单随宿主浮层同生命周期，无独立关闭态）
    '.vv-tbmenu-pop',
    '.vv-status-picker',
    // markdown 灯箱（vviewer-lightbox 包 body 级单例 overlay）：id 为包导出常量
    // LIGHTBOX_OVERLAY_ID（主题类前缀可能改写 class，id 恒为 #md-lightbox-overlay）；
    // 灯箱自带 document keydown Esc 摘除自身——AppShell capture 相快照须先判
    // 「overlay 在场」，缺册会在一次 Esc 上「关灯箱 + 退 zen」双动作（LZ-30）
    '#md-lightbox-overlay'
  ].join(', ');

  function anyOverlayOpen(): boolean {
    return document.querySelector(OVERLAY_SELECTOR) !== null;
  }

  /** 当前 workspace（workspacesView 为 openFlow 维护的 workspaceStore runes 镜像）。 */
  const activeWorkspace = $derived(
    workspacesView.list.find((w) => w.id === workspacesView.activeId) ?? null
  );

  /**
   * 当前 workspace 的组内 tabs（T6）：TabBar 与 ViewerPane 的取数源——
   * 派生内读 tabStore.list（$state）+ workspacesView.activeId（runes 镜像），
   * 关 tab / 切组即时反映。活动 tab 查找随之收窄到组内（激活是组内作用域，
   * 全量 find(t.active) 会命中他组的活动 tab——跨组激活后面板/标签栏/查看区
   * 必须一致指向当前组）。单 workspace 时与全量过滤等价（组即全集）。
   */
  const activeTabs = $derived(tabStore.tabsOf(workspacesView.activeId));

  // gitInfo 的 per-tab 清空（git-panel Task 2）：读激活 tab id 写 gitInfo（非依赖，
  // 无自读自写环）——tab 身份变化即清空，旧 tab 的探测结果不串新 tab；同 tab 内
  // rev 重渲染 id 不变不重跑（probe 幂等上行覆盖）。清空先于新 tab 渲染完成的异步
  // probe 上行（probe 至少一个 store.read 微任务之后才返回），顺序天然正确。
  $effect(() => {
    void activeTabs.find((t) => t.active)?.id;
    gitInfo = null;
  });

  // 触屏档案热更新（spec B §3.1，Task 2）：matchMedia change → coarse/touchPoints
  // 翻转 → 本 effect 重跑重打标（mode 同步亦经 touchProfileState 响应式抵达）；
  // 读面在 isTouchActive 内（touchProfileState 三字段），零自读自写环（写点
  // documentElement 非响应式）。
  $effect(() => {
    applyTouchDataset();
  });

  /** Git 段消费面（git-panel Task 2）：激活 tab 的 store/path——gitInfo 与本派生
   *  同源同代（上行/清空/消费都锚定激活 tab），渲染分支再以 gitStore 非 null 门控
   *  双保险（防御式，激活 tab 缺席时 GitSection 不上屏）。 */
  const gitStore = $derived(activeTabs.find((t) => t.active)?.source.store ?? null);
  const gitPath = $derived(activeTabs.find((t) => t.active)?.source.path ?? '');
  /** Git 段刷新代（fixwave 终审 Minor）：激活 tab 的 rev——SSE changed/手动刷新链
   *  （refreshPaths）/字体图标重渲通道 rev++，透传 GitSection 重拉信息卡（外部修改
   *  /提交后徽标更新；tab 身份切换由 gitInfo 清空 + props 变化自有链覆盖，rev 与
   *  两者并存幂等）。 */
  const gitRev = $derived(activeTabs.find((t) => t.active)?.rev ?? 0);

  /**
   * 左栏文件树的来源列表（多根 T4）：当前 workspace 的每个来源解析出活动 store
   * 实例；无实例（localfiles 恢复不可达 / remote 重连失败 / 已被移除）的来源不渲染。
   * activeStores 注册表是普通 Map 不可追踪，实例增删的响应式依赖经读
   * registryVersion.n 建立（openFlow doc——「list 变化是注册表变化的超集信号」的
   * 旧假设在 restore 重连下不成立）；读 tabStore.list 只服务于「来源是否有 tab」
   * 过滤本身，不是注册表变化的信号。
   */
  const sources = $derived.by(() => {
    const ws = activeWorkspace;
    if (ws === null) return [] as TreeSource[];
    const tabs = tabStore.list;
    void registryVersion.n; // 注册表版本依赖：activeStores 为普通 Map 不可追踪（openFlow doc）
    const out: TreeSource[] = [];
    for (const s of ws.sources) {
      const store = storeById(s.storeId);
      if (store !== null && tabs.some((t) => t.source.storeId === s.storeId)) {
        out.push({
          // 来源行显示名（台账 3-20）：挂载映射优先（proxy 按 registeredRootIndex、
          // direct 按记录 id），未命中回落 storeLabel（remoteSourceLabel 冻结形态，
          // hash 输入零改动）——与目录 tab 命名（openFlow.dirTabNameOf）同走映射，
          // 来源列表与 tab 不再只见「根N」序号
          label: displayLabelForStore(s.storeId, { storeBase: s.storeBase }) ?? s.storeLabel,
          store,
          ...(s.rootIndex !== undefined ? { rootIndex: s.rootIndex } : {}),
          ...(s.basePath !== undefined ? { basePath: s.basePath } : {})
        });
      }
    }
    return out;
  });

  /**
   * 整树重建 key（BUG-05 通道，T4 多源化；M-2 修正；T7 分桶化）：源数量 +
   * 各源数据版本（openFlow.storeRevisions 按 storeId 分桶——仅当前 workspace
   * 所涉源的 SSE changed/手动刷新才重建，无关 workspace 的帧不再丢 TreeNodeRow
   * 展开态）+ 排除规则。旧逐源目录 tab rev 聚合：恢复的 remote 源只有文件
   * tab（重连不自动弹树，T4 裁决）时恒 'x' 占位不重建；分桶 token 天然覆盖
   * 无目录 tab 的源。
   */
  const treeKey = $derived(
    `${sources.length}|${sources.map((s) => storeRevisions[s.store.id] ?? 0).join(',')}|${JSON.stringify(settings.excludedPatterns)}`
  );

  onMount(() => {
    document.documentElement.dataset.themeMode = settings.themeMode;
    // 首次注入（原 TopBar onMount 迁入，顶栏退役 Task 3）：外观四元组 diff 签名
    // 初值 null 必命中；字体 style#vv-font 首注入（返回值忽略——挂载期无活动渲染实例）
    applyAppearanceFromSettings(settings);
    applyFontsFromSettings(settings);
    // 图标主题首应用（图标主题 spec §3.5，Task 3）：sig 初值 '' 必命中。async 与
    // fonts 的同步形态差异——IndexedDB/fetch 解析在 await 后落位，fire-and-forget
    // void；换装完成时 iconThemeState.runtime 的 $state 写入自然驱动 FileIcon 等
    // 响应式消费面重渲，挂载期无 rev++ 联动对象故不走 reactToIconsChange
    void applyIconsFromSettings(settings);
    // 设置变更（设置中心/标签栏动作簇经 saveSettings 写入）→ 刷新响应式副本 + html 打标：
    // 排除规则变化经下方 {#key} 重建 FileTree（BUG-05）；themeMode 变化经设置中心
    // 「亮暗模式」控件应用时，data-theme-mode 也须同步（此前唯一运行时写入点在
    // TopBar cycleTheme——设置中心路径漏打标，壳层配色不切换，Task 5 e2e SC-03 补出；
    // 该写入点现名 setThemeMode，标签栏收敛 Task 1 换签名）。
    // 外观/字体注入同挂本回调（原 TopBar 订阅链并入单订阅，顶栏退役 Task 3——
    // 双订阅会重复 diff 注入，spec 2026-10-12 §2.4 注入触发通道单点化）
    const offSettings = onSettingsChanged((s) => {
      // locale/reduceMotion 接线（i18n 基建 D3/D11）：「语言与辅助功能」节应用后
      // 经本订阅生效——html[lang] 与 data-reduce-motion 同步打标
      applyLocaleAndReduceMotion(s);
      // 触屏档案同步（spec B §3.1，Task 2）：布局节 touchMode 应用后经订阅链抵达，
      // 打标由下方 $effect 响应式重跑承担（本行只写 mode 不直接动 DOM）
      syncTouchProfile(s);
      // mermaid 主题即时生效（spec 2026-10-23 §9.2，Task 7）+ CDN engines 档位即时
      // 重画（spec C §3.2，Task 3）：两者实际变化才派发 vv:diagram-settings-applied
      // （无关设置保存零重画）；detail 恒为已解析具体主题（'auto' 按当前亮暗映射，
      // 与 viewer.ts 注入器同公式），挂载的 markdown 实例据此就地重画 [data-mermaid]
      // （ViewerPane applyTheme 桥接）。engines 档（cdnEnginesHost）经 setDiagramOptions
      // 闭包现读——但挂载实例不重渲染则不触发，故 engines 两字段变化时同步 rev++
      // 整篇重渲染（cdn 引擎图命中新 host 的实际通道，fonts/icons 同款注入）；
      // mermaid 就地重画先行无害（重渲染随后整篇替换，同主题重画幂等）。auto 态的
      // 亮暗联动走 vv:appearance-applied 既有路径（theme.ts），此处不重复派发。
      const prevMermaidTheme = settings.diagrams.mermaidTheme; // 旧值捕获须先于副本赋值
      const prevGrammarsProfile = settings.cdn.grammars;
      const prevGrammarsCustom = settings.cdn.grammarsCustom;
      const prevEnginesProfile = settings.cdn.engines;
      const prevEnginesCustom = settings.cdn.enginesCustom;
      const prevZen = settings.layout.zen; // zen 跃迁判定须先于副本赋值（D-5）
      settings = s;
      document.documentElement.dataset.themeMode = s.themeMode;
      // zen 退出的**非 toggleZen 路径**（D-5 统一退出通道）：设置中心「重置专注模式」
      // 同样退出 zen，但不经 toggleZen 的退出分支 → 须走 applyZenExitEffects（统一
      // 副作用层）：否则 zenSide 残留（非 zen 态仍带 data-zen-side——重进 zen 自发开
      // 目录栏；非 zen 态首个 Esc 被 closeZenSide 吞掉）、进入 toast 残留至 4.5s
      // 定时器到点（盖住恢复后的 chrome）、移动端 history.state.vvZen 守卫项仍在
      // （返回键语义被 zenPopAction 劫持）。
      // **只在真跃迁（true→false）时触发**——任意设置变更都触发会在守卫在位时误
      // history.back()（守卫消费是退出语义的一部分，非 zen 变更不应触发）。
      if (prevZen && !s.layout.zen) applyZenExitEffects(false);
      // 注入通道（spec 2026-10-12 §2.4）：diff 四元组、槽相关变化才注入
      applyAppearanceFromSettings(s);
      // fonts 变更 → style#vv-font 重注入 + 激活 tab rev++ 重渲染（行高联动，
      // 字体系统 spec §2.3/§3，Task 2；无关字段变化零触发）
      reactToFontsChange(s, () => tabStore.touchActiveTab());
      // icons 变更 → 字体装卸/runtime 换装 + 激活 tab rev++ 重渲染（图标主题
      // spec §3.5，Task 3；无关字段变化零触发）。async 与 fonts 的同步形态差异：
      // IndexedDB/fetch 解析在 await 后落位，fire-and-forget void 承接——换装
      // 完成由 iconThemeState.runtime $state 写入驱动响应式消费面，rev++ 回调
      // 与 fonts 同款注入
      void reactToIconsChange(s, () => tabStore.touchActiveTab());
      // grammars CDN 档位变更（spec C §3.2 Task 3）：manifest 是 create() 快照，
      // 两字段（档位/自定义多基）diff 变化即重建 highlightClient（代际计数防在途
      // 旧 promise 落袋；档位未变零触发）。重建后高亮在下次渲染生效（新 tab/
      // rev++ 重渲染时走新 CDN 层）。
      if (s.cdn.grammars !== prevGrammarsProfile || s.cdn.grammarsCustom !== prevGrammarsCustom) {
        // spec E 修 3：CDN 档位变更传 force——manifest 快照语义，无条件过门重建
        recreateHighlightClient({ force: true });
      }
      if (s.diagrams.mermaidTheme !== prevMermaidTheme || s.cdn.engines !== prevEnginesProfile || s.cdn.enginesCustom !== prevEnginesCustom) {
        document.dispatchEvent(
          new CustomEvent('vv:diagram-settings-applied', {
            detail: { mermaidTheme: s.diagrams.mermaidTheme === 'auto' ? resolveMermaidTheme(effectiveMode(s.themeMode)) : s.diagrams.mermaidTheme }
          })
        );
        // engines 两字段 diff → rev++ 重渲染（cdn 引擎图/excalidraw 等命中新 host——
        // vv:diagram-settings-applied 的消费面仅 mermaid 就地重画，cdn 引擎图的重画
        // 靠整篇重渲染；CDNP-03 e2e 锚的验证对象）
        if (s.cdn.engines !== prevEnginesProfile || s.cdn.enginesCustom !== prevEnginesCustom) {
          tabStore.touchActiveTab();
        }
      }
    });
    // themeMode=system：OS 亮暗切换不经 saveSettings（BUG-49）——matchMedia 非响应式
    // 信号，OS 切换时在 system 模式下补一发外观注入（UI 配色由 prefers-color-scheme
    // 媒体查询自动跟随，JS 注入变量需要这步。高亮配色槽位读写已迁设置中心外观节，
    // AppearanceSection 自带同款镜像）
    const offSystem = onSystemModeChange(() => {
      if (settings.themeMode !== 'system') return;
      applyAppearanceFromSettings(settings);
    });
    // render-archive 包内树点击 → addTab（递归预览通道）
    const unbindArchive = bindArchiveOpenEvents();
    // 网络字体启动恢复（字体系统 spec §5.2，Task 5）：enabled 项从 IndexedDB 重建
    // FontFace 并注册 document.fonts——与 dirHandle 会话恢复同层（onMount 启动期、
    // 不阻断启动）；单项失败已在 store 内 warn 不阻断，整体失败（库不可用）仅告警
    void loadEnabledFontFaces().catch((err: unknown) =>
      console.warn('[vviewer] fonts: failed to restore startup fonts', err)
    );
    // zen 返回键拦截（spec §3.1）：reload 落 zen 时守卫项跨 reload 存活在当前历史项
    // （history.state 持久）——认领之；当前项无守卫（上个会话经浮钮退出后 reload 等）
    // 且在移动断点则补压——reload 后浮钮即在场 + 返回键仍先于离页退出 zen（无困死路径）
    if (layout.zen) {
      if (!zenGuard.claimReloaded() && isDrawerBreakpoint()) zenGuard.arm();
      // reload 落 zen：同样提示退出通道（恢复态用户与首次进入同样需要发现性）
      showZenToast(
        isDrawerBreakpoint() ? t('shell.zen.toastMobile') : t('shell.zen.toastDesktop')
      );
    }
    window.addEventListener('popstate', onPopstate);
    void restore();
    return () => {
      offSettings();
      offSystem();
      unbindArchive();
      window.removeEventListener('popstate', onPopstate);
      clearTempTimers(); // 临时条 1.5s 定时器不跨卸载存活（spec §2 定时器清理）
      dismissZenToast(); // zen toast 定时器同上
    };
  });

  /**
   * 会话恢复 v2（workspace 多根 T4）：loadWorkspaces 读 'workspaces' 快照（缺失则
   * migrateLegacyTabs 一次性迁移旧 'tabs' 键），组/来源结构入模型后逐 workspace
   * 重建——先按来源类别重建 store（localfs 重授权 / remote 重连 / 其余类别无会话
   * 句柄不重建），再逐 tab 恢复（归属由恢复循环的逐组 setActive 锚定）+ 组内对齐
   * 活动 tab；最后回设活动组。恢复失败（IndexedDB 异常、快照损坏等）不得阻断
   * 应用启动：降级为空会话。
   *
   * 快点击竞态（T7 52+ e2e 失败根因）：__vvOpenDirImpl 注入钩子与用户操作可先于
   * 本函数的 IndexedDB 读取完成——此前无条件 replaceAll 会用快照（测试环境为空
   * 默认，生产为上次会话）整体覆盖已入模型的用户态：source 被抹掉而 tab 留存
   * （TabBar 按 workspaceId 过滤仍显示）→ 左栏树消失。故在 await 之后按
   * hasUserActivity() 分流：无活动照旧整体恢复；有活动改 mergeSnapshot 合并
   * （缺失组/来源并入，用户已建数据为先），且活动组保持用户当前所在——快照的
   * activeId 属上个会话，不得把刚操作完的用户拽走。
   */
  async function restore(): Promise<void> {
    try {
      // 直连挂载记录（目录挂载 spec §4）：快照 direct 来源按 storeId（= 记录 id）
      // 查此表重建；库不可用回落空表（全部 direct 来源落占位，不阻断启动）
      const [{ snapshot, legacyTabs }, dirHandle, directRecords] = await Promise.all([
        loadWorkspaces(),
        loadDirHandle(),
        listDirectMounts().catch(() => [])
      ]);
      const directById = new Map(directRecords.map((r) => [r.id, r]));
      // 旧会话（无 'workspaces' 键）：迁移成单默认 workspace 的 v2 形状走同一恢复路径
      const snap = snapshot ?? migrateLegacyTabs(legacyTabs);
      // 决策点在 await 之后：等待期间到达的注入/用户操作同样被识别（决策到落模型
      // 之间为同步代码，无新的竞态窗口）
      const merging = hasUserActivity();
      const userActiveId = workspaceStore.activeId;
      // 新 tab id 以快照最大序号为基：占位 tab 保留快照旧 id，seq 从 0 重计数会撞车
      //（seq 为 max 语义，合并路径已有用户 tab 的序号在 add 时已推进，天然覆盖）
      seedSeqFromSnapshots(snap);
      // 组/来源结构入 workspace 模型；快照 tabs 字段被丢弃，由下方逐组重建
      if (merging) workspaceStore.mergeSnapshot(snap);
      else workspaceStore.replaceAll(snap);
      // BUG-08（方案 A）：remote 来源且与会话内上次成功连接（loadLastServer，
      // sessionStorage 跨 F5 存活）base 一致时，restore 期自动重建 RemoteStore。
      // 同 base+root+basePath 只探测一次（多 workspace 共享同一来源时复用实例，
      // 避免同 id 双 SSE 流）；health 探测 3s 超时，失败不重试、不阻塞启动
      const last = loadLastServer();
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- restore 单次流程内的重连单飞去重表：函数局部，仅 reconnectOf 闭包读写，不进模板/$derived
      const reconnected = new Map<string, Promise<TreeStore | null>>();
      const reconnectOf = (src: WorkspaceSource): Promise<TreeStore | null> => {
        const key = `${src.storeBase}|${src.rootIndex ?? 0}|${src.basePath ?? ''}`;
        let p = reconnected.get(key);
        if (p === undefined) {
          // storeLabel 原值回环（I-1）：label 参与 storeId hash，快照 sources[].storeLabel
          // 必须原样传入，重算 host 会使多根/basePath 来源的重建 storeId ≠ 快照 storeId
          p = reconnectRemoteStore(
            src.storeBase ?? '',
            last?.token ?? null,
            src.storeLabel,
            { rootIndex: src.rootIndex, basePath: src.basePath }
          );
          reconnected.set(key, p);
        }
        return p;
      };
      for (const wsItem of snap.workspaces) {
        // 组归属锚定：addTab 按 workspaceStore.activeId 归组，逐组 setActive 后组内
        // addTab 全部归属本组。恢复通道的目录 tab（addDirTabForRestore）无激活/切换
        // 语义，不会在循环中途改写 activeId 造成串组
        workspaceStore.setActive(wsItem.id);
        // —— 先重建各来源的 store ——
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- 本组重建期的局部索引（storeId → 已重建 store）：循环体内读写即弃，不进模板/$derived
        const rebuilt = new Map<string, TreeStore>();
        for (const src of wsItem.sources) {
          if (src.kind === 'localfs') {
            // dirHandle 为全局单槽：仅当句柄目录名与来源 storeId（localfs:<目录名>）
            // 一致才可重建；同名多 workspace 共享同一来源，addDirTabForRestore 去重
            if (dirHandle !== null && `localfs:${dirHandle.name}` === src.storeId) {
              // M-5：pinned 目录 tab 读回——目录条目不进文件 tab 循环，pinned 须
              // 在来源重建时经 addDirTabForRestore 一并传入
              const dirSnap = wsItem.tabs.find((t) => t.path === '' && originStoreIdOf(t) === src.storeId);
              const store = await tryRestoreDirectory(dirHandle, wsItem.id, {
                pinned: dirSnap?.pinned === true
              });
              if (store !== null) {
                rebuilt.set(src.storeId, store);
              } else {
                // 权限被拒：清除失效句柄，避免下次启动反复弹权限
                await saveDirHandle(null);
              }
            }
          } else if (src.kind === 'remote' && src.storeBase !== undefined && last !== null && last.baseUrl === src.storeBase) {
            // basePath 指纹约束（T3 评审遗留）：storeId 中 basePath 段是 32 位 FNV
            // 指纹不可反解——重建必须以快照 sources[].rootIndex/basePath 传入，
            // 绝不从 storeId 反解（parseRemoteStoreId 只能给出指纹，给不出原路径）
            let store: TreeStore | null = null;
            try {
              store = await reconnectOf(src);
            } catch (err) {
              // 重连通道意外抛错：与不可达同待遇——落占位，绝不让单来源拖垮整个恢复
              console.error(`[vviewer] shell: failed to restore source from server ${src.storeBase}`, err);
            }
            if (store !== null) {
              rebuilt.set(src.storeId, store);
              // M-5：快照有该来源的目录条目（path===''）则按快照忠实恢复目录 tab
              //（含 pinned 读回）——远端重连默认不弹树（BUG-08）不变，用户刷新前
              // 开着目录 tab 才重建
              const dirSnap = wsItem.tabs.find((t) => t.path === '' && originStoreIdOf(t) === src.storeId);
              if (dirSnap !== undefined) {
                addDirTabForRestore(wsItem.id, store, { pinned: dirSnap.pinned === true });
              }
            }
          } else if (src.kind === 'direct') {
            // 直连挂载恢复（目录挂载 spec §4 阶段三，评审带入①恢复链路同点）：
            // storeId 即 mounts store 记录 id（凭据引用）——按 id 查记录经
            // createDirectMountStore 重建（watch 不可用降级接线在工厂内）。记录已
            // 删除（用户删了挂载）→ 不重建，tab 落占位（既有降级链，plan 裁决预留）。
            // 快照有目录条目则一并恢复目录 tab（remote 侧同款 M-5 语义）。
            const rec = directById.get(src.storeId);
            if (rec !== undefined) {
              let store: TreeStore | null = null;
              try {
                store = createDirectMountStore(rec);
              } catch (err) {
                // 记录损坏（backend 不识别等）：落占位，不让单来源拖垮恢复
                console.warn(`[vviewer] shell: failed to restore direct mount ${src.storeId}`, err);
              }
              if (store !== null) {
                registerStore(store); // 恢复链入册：不依赖目录 tab 的 addTab 时序（registerStore doc）
                rebuilt.set(src.storeId, store);
                const dirSnap = wsItem.tabs.find((t) => t.path === '' && originStoreIdOf(t) === src.storeId);
                if (dirSnap !== undefined) {
                  addDirTabForRestore(wsItem.id, store, { pinned: dirSnap.pinned === true });
                }
              }
            }
          }
        }
        // —— 再逐 tab 恢复；目录条目（path===''）已由来源重建（M-5：remote 侧
        // 快照有目录条目才重建），跳过防每次启动累积一个（与旧 restore 同款）。
        // 来源未重建成功的 tab 落占位 ——
        // C1：占位前缀快照（snapshot() 无过滤的历史产物/断连刷新产物）查表前剥
        // prefix——来源重建成功即内容/目录复活；仍 miss 落占位（addPlaceholderTab
        // 内部 originStoreIdOf 防双前缀，幂等）
        for (const t of wsItem.tabs) {
          if (t.path === '') continue;
          // merge 路径快点击窗口查重：merging 判定到本循环之间有权限弹窗/重连
          // 探测两处 await，窗口内用户/注入钩子可能已打开同一文件（目录 tab 有
          // addDirTabForRestore 去重防线，文件 tab 此前没有）——按 storeId+路径
          // 身份键（D4 S-F3：NFC+斜杠折叠）跳过，快照变体拼写与运行期规范拼写
          // 同一身份互中；快照条目让位于用户已开 tab（merge 契约：用户已建数据为先）
          const exists = tabStore
            .tabsOf(wsItem.id)
            .some(
              (t2) =>
                pathIdentityKey(originStoreIdOf(t), t.path) ===
                pathIdentityKey(stripPlaceholderPrefix(t2.source.storeId), t2.source.path)
            );
          if (exists) continue;
          const store = rebuilt.get(originStoreIdOf(t));
          if (store !== undefined) {
            // 项 3：size 读回（与运行期 addTab 同参位）——恢复的远端文件 tab 免 head
            // 探测 + size 未知路径；旧快照无该字段 → undefined → null（既有探测路径）
            const tab = addTab(store, t.path, t.name, t.size ?? null);
            tab.scrollTop = t.scrollTop;
            if (t.overrideRenderer !== undefined) tab.overrideRenderer = t.overrideRenderer; // C 项读回
            if (t.overrideLang !== undefined) tab.overrideLang = t.overrideLang; // spec §4.1 读回
            if (t.pinned) tab.pinned = true; // F 项读回：快照序 pinned 靠左，add 顺序保持区不变式
            continue;
          }
          addPlaceholderTab(t);
        }
        alignActiveOfGroup(wsItem);
      }
      // 恢复循环逐组 setActive，最后回设活动组：整体恢复路径用快照记录的活动组；
      // 合并路径保持用户当前所在（恢复循环的逐组锚定会把活动组拨到快照末组，需拨回）
      workspaceStore.setActive(merging ? userActiveId : snap.activeId);
    } catch (err) {
      console.error('[vviewer] shell: session restore failed, falling back to empty session', err);
    }
  }

  /**
   * BUG-08：restore 期自动重连（reconnectRemoteStore，FE-2 迁 serverConnect.svelte.ts
   * 并归 wireStoreWatch 家族）——health 探测 3s 超时判可达、SSE 接线/挂载对账/label
   * 回环（I-1）语义与其 doc 单点维护；AppShell 经下方 reconnectOf 消费（同 base+
   * root+basePath 只探测一次，多 workspace 共享同一来源时复用实例，避免同 id 双流）。
   */

  /** 组内活动 tab 对齐：addTab 总是激活新 tab，恢复完一组后按快照 activeTabId 对齐。
   * 恢复的 tab 不保留快照 id（新 id 顺延），按路径身份键+storeId 匹配（D4 S-F3：
   * 快照拼写与运行期拼写变体互中；键两侧都经占位前缀剥除——运行侧占位 tab 的
   * source.storeId 恒带 placeholder: 前缀，不剥则键前缀不等、对齐恒落空，评审
   * High WSX-14 回归）；占位来源的 storeId 为 placeholder:${快照 storeId}，需一并
   * 匹配（沿袭旧 alignActive 三臂）；C1：前缀快照（want.storeId 带 placeholder:）
   * 复活为真实 tab 时 source.storeId 已剥成原 id，须按 originStoreIdOf(want) 再
   * 匹配一路，否则活动恒落组末位。 */
  function alignActiveOfGroup(wsItem: WorkspaceSnapshotItem): void {
    const want = wsItem.tabs.find((t) => t.id === wsItem.activeTabId);
    if (!want) return;
    const wantKey = pathIdentityKey(originStoreIdOf(want), want.path);
    const match = tabStore.tabsOf(wsItem.id).find(
      (t) => pathIdentityKey(stripPlaceholderPrefix(t.source.storeId), t.source.path) === wantKey
        && (t.source.storeId === want.storeId ||
            t.source.storeId === `placeholder:${want.storeId}` ||
            t.source.storeId === originStoreIdOf(want))
    );
    if (match) activateTab(match.id);
  }

  function addPlaceholderTab(snap: TabSnapshot): void {
    // 占位 store：read 即抛错，ViewerPane 以错误卡片提示"需重新打开"。
    // BUG-08：服务器来源（快照带 storeBase）的占位文案指向服务器——
    // 不得再出现「本地文件」字样误导（SHELL-14 验收）。
    // 形参 snap（原 t）：i18n t() 导入后让位（Task 4 域 A，遮蔽即编译错）
    const remote = snap.storeBase !== undefined;
    let host = snap.storeBase ?? '';
    if (remote) {
      try {
        host = new URL(snap.storeBase ?? '').host;
      } catch {
        // base 非法：显示名退回原串
      }
    }
    const message = remote
      ? t('tabs.model.placeholderRemote', { host })
      : t('tabs.model.placeholderLocal');
    const store: TreeStore = {
      // C1：快照 storeId 已带 placeholder: 前缀（断连刷新产物）时剥后再包——
      // 与 openFlow.addPlaceholder 的 originStoreIdOf 防线同款，幂等不叠双前缀
      id: `placeholder:${originStoreIdOf(snap)}`,
      displayName: () => snap.storeLabel,
      listChildren: async () => [],
      read: async () => {
        throw new Error(message);
      }
    };
    const tab = addTab(store, snap.path, snap.name);
    tab.unrestorable = true;
    if (snap.pinned) tab.pinned = true; // F 项读回：占位 tab 的 pinned 态一并恢复（保快照序区不变式）
  }

  /**
   * 源级移除（FileTree 源行按钮，confirm 在组件内）：关闭当前 workspace 内该来源
   * 的全部 tab，并把来源从当前 workspace 移除。移除是组内操作——其他 workspace
   * 若共享同一 storeId，其来源与 tab 不受影响（store 实例仍被其 tab 持有）。
   */
  function removeSource(store: TreeStore): void {
    const ws = activeWorkspace;
    if (ws === null) return;
    for (const t of [...tabStore.tabsOf(ws.id)]) {
      if (t.source.storeId === store.id) closeTab(t.id);
    }
    workspaceStore.removeSource(ws.id, store.id);
  }

  function onTreeOpen(e: { path: string; name: string; size?: number; store: TreeStore }): void {
    addTab(e.store, e.path, e.name, e.size ?? null);
    // BUG-61：≤900px 抽屉断点下点树文件后自动收起抽屉——固定定位的 300px 抽屉
    // 会继续遮挡主阅读区，此前唯一收起途径是再点 ☰。断点经 matchMedia 求值，
    // 与下方 @media (max-width: 900px) 同引擎同一条件（e2e/drawer.ts 同款约定，
    // 改断点两处同步）。转移在 shellDrawers.drawersAfterTreeOpen（右抽屉不联动）。
    drawers = drawersAfterTreeOpen(drawers, window.matchMedia('(max-width: 900px)').matches);
  }

  // ---------- 抽屉遮罩（D7 P-C4，residuals closure Task 6）：点外关闭 + Esc 抽屉档 ----------

  /**
   * 遮罩可见 ⇔ Esc 可关抽屉的统一判定（消费 shellDrawers.drawerBackdropVisible
   * 纯判定）：窄断点抽屉视觉在场（左 ≤900px / 右 ≤600px 各自门控）且非 zen。
   * 断点经 matchMedia 事件时刻现场求值（非渲染期快照）——Esc 键击与遮罩点击都在
   * 事件侧读取；模板 {#if} 侧则跟 drawers/zen 的 $state 读走响应式。两道门的关系
   * 见纯判定注释（CSS 媒体块是 resize 后的 display:none 兜底）。
   * SSR/构建期（adapter-static prerender）无 window——本函数经模板 {#if} 进入
   * prerender 渲染路径，是 AppShell 首个 init 期 matchMedia 触点（其余皆在事件
   * 回调内），守卫返回 false（遮罩是纯客户端机制，SSR 输出恒不含）。
   */
  function drawerBackdropActive(): boolean {
    if (typeof window === 'undefined') return false;
    return drawerBackdropVisible(
      drawers,
      window.matchMedia('(max-width: 900px)').matches,
      window.matchMedia('(max-width: 600px)').matches,
      layout.zen
    );
  }

  /**
   * 遮罩点击（点外关闭）与 Esc closeDrawer 档的同一动作面：关闭断点下视觉在场
   * 的抽屉（closeVisibleDrawers 纯转移——双开同关，断点外开合位不动）。
   */
  function closeDrawersFromBackdrop(): void {
    drawers = closeVisibleDrawers(
      drawers,
      window.matchMedia('(max-width: 900px)').matches,
      window.matchMedia('(max-width: 600px)').matches
    );
  }

  // 全局键位（BUG-03，场景 SHELL-11）：Ctrl+Shift+F 全局搜索（既有）、Ctrl+P
  // 快速打开、Alt+W tab 管理面板（T6）、Alt+Shift+T 撤销关闭 tab（F 项 T3）、
  // j/k 逐行滚、gg 顶、G 底。统一走 inField
  // 判定（非输入焦点才接管——与 M3 '/' 的惯例同源），组合键均 preventDefault。
  // j/k 步长=代码行高：按现 settings 即时计算（codeLineHeight 纯函数与 theme.ts
  // --vv-code-line-height 注入、render-text opts.lineMetrics 同一公式），字号设置
  // 变更后无需重启即随动（台账 M2：原先 20px 固定常量不随字号联动）。
  /** gg 序列：上一次 g 的按下时刻（500ms 内两击判顶跳，防单 g 误触） */
  let lastGAt = 0;

  /**
   * 滚动目标（计划 §1.4 裁决 1）：code 渲染器内部滚动容器 .vv-code-pre 优先，
   * 其余渲染器回落外层 .vv-viewer-scroll——与 spec「活动实例 getScrollHost()
   * 否则外层容器」语义等价的 DOM 查询实现（不改包 2 独占的 ViewerPane）。
   */
  function scrollTarget(): HTMLElement | null {
    return (
      document.querySelector<HTMLElement>('.vv-viewer-host .vv-code-pre') ??
      document.querySelector<HTMLElement>('.vv-viewer-scroll')
    );
  }

  $effect(() => {
    // Escape 优先级快照（spec §3，Svelte 5 同步 flush 修正，Task 5 e2e 发现）：
    // 面板容器的 Esc handler 关面板时 Svelte 5 把 DOM 更新同步落地（事件驱动的
    // 更新不批量到微任务——实测面板在同一 keydown 冒泡到 window 前已被移除），
    // 下方 onKey 冒泡相的 DOM 实读将恒 false，一次 Esc 会「关面板 + 退 zen」
    // 双动作，违反「面板优先只关面板」。capture 相监听先于一切 target/bubble
    // 阶段 handler 执行，在任何面板 handler 动手前记录「本事件开始时」面板是否
    // 在 DOM，onKey 据此分派。chrome 菜单无自有 Esc handler（onKey 直读状态即可），
    // 不入快照；移动端 popstate 通道不经 keydown（onPopstate 直读不受影响）。
    let escOverlayAtStart = false;
    const snapOverlay = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') escOverlayAtStart = anyOverlayOpen();
    };
    window.addEventListener('keydown', snapOverlay, true);
    const onKey = (e: KeyboardEvent): void => {
      // zen 进出（spec §3）：Ctrl+Alt+Z 切换。键位冲突复核（2026-10-19 实读取，
      // 全仓库 rg KeyZ / ctrl+alt 组合）：既有键位仅 Ctrl/Cmd+Shift+F、Ctrl/Cmd+P、
      // Ctrl+, 、Alt+W(KeyW)、Alt+Shift+T(KeyT)、j/k/g/G 与各面板 Esc——Ctrl+Alt+Z
      // 无占用，浏览器亦无默认行为。
      // 评审 L2：本分支与 Esc 分支置于 inField 判定之前（Ctrl+P 组合键放行先例
      // 同款）——zen 快捷键/退出不被输入焦点拦截；overlay 优先级在 Esc 分支内
      // 闭环（面板容器 keydown 先于 window 关面板，此处实读 DOM 判 closeOverlay
      // 不叠加，语义不因前移改变）。
      if ((e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && e.code === 'KeyZ') {
        e.preventDefault();
        toggleZen();
        return;
      }
      // Ctrl+Alt+M 切换目录管理页（目录挂载 spec §5 阶段四）：与 Ctrl+Alt+Z 同
      // 位置（inField 判定之前——组合键放行先例同款，不被输入焦点拦截）。键位
      // 冲突复核（2026-10-19 实读取，全仓库 rg KeyM / ctrl+alt 组合）：既有键位
      // 仅 Ctrl/Cmd+Shift+F、Ctrl/Cmd+P、Ctrl+,、Alt+W、Alt+Shift+T、Ctrl+Alt+Z、
      // j/k/g/G 与各面板 Esc——Ctrl+Alt+M 无占用（浏览器无默认行为）。
      if ((e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && e.code === 'KeyM') {
        e.preventDefault();
        toggleMountsManager();
        return;
      }
      // Esc 优先级状态机（spec §3，zenEscAction 纯函数分派）：chrome 右键菜单 >
      // overlay（设置/搜索/快速打开等，面板自带 Esc 关闭处理器在同一事件上动作，
      // 此处不叠加）> 抽屉层（D7 P-C4 新档 closeDrawer——遮罩在场的抽屉，关抽屉
      // 不退 zen）> 退 zen。overlay 判定 = capture 相快照 escOverlayAtStart
      // （见 snapOverlay 注释：面板 handler 同步 flush 后此处实时查询已不可见）；
      // 抽屉层无同步竞态（无其他 Esc handler 动抽屉），事件侧实时判定安全。
      if (e.key === 'Escape') {
        if (chromeMenu !== null) {
          chromeMenu = null;
          return;
        }
        const action = zenEscAction({
          overlaysOpen: escOverlayAtStart,
          zenSideOpen: zenSide !== 'none',
          drawerOpen: drawerBackdropActive(),
          zen: layout.zen
        });
        if (action === 'exitZen') {
          e.preventDefault();
          toggleZen();
        } else if (action === 'closeZenSide') {
          // spec A Task 4 新档：Esc 先关 zen 打开的栏（AppShell 自有动作，无 history
          // 面）——两段退出第一段，第二段 Esc 才退 zen；面板在场时 closeOverlay 仍由
          // 面板自带 handler 承接（此处不动作，优先级不变）
          e.preventDefault();
          closeZenSide();
        } else if (action === 'closeDrawer') {
          // D7 P-C4 新档（residuals closure Task 6）：抽屉开且无浮层非 zen → Esc 关
          // 抽屉（与遮罩点击同一动作面，closeVisibleDrawers 转移），不退 zen、不连带
          // overlay；遮罩随 {#if} 撤场。返回键通道不承接本档（zenPopAction 无抽屉档）
          e.preventDefault();
          closeDrawersFromBackdrop();
        }
        return;
      }
      // 局部名 tgt（原 t）：i18n t() 导入后让位（Task 4 域 A，遮蔽即编译错）
      const tgt = e.target as HTMLElement | null;
      const inField =
        tgt !== null &&
        (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable);
      if (inField) {
        // BUG-31：快速打开面板输入框自动聚焦，本分支提前 return 会吞掉 Ctrl+P
        // toggle（面板已开时再按不关闭、不 preventDefault → 真实浏览器触发打印）。
        // 组合键例外放行：Ctrl/Cmd+P 恒走 toggle（VSCode 同惯例）；其余按键维持
        // inField 不接管语义（j/k/gg/G、单键面）。
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
          e.preventDefault();
          quickOpenOpen = !quickOpenOpen;
        }
        return;
      }
      // Ctrl+comma 切换设置中心（settings center spec §2，自 TopBar 迁入——原
      // 语义保持：非输入焦点才接管，inField 分支提前 return 已拦截输入态按键）
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === ',') {
        e.preventDefault();
        toggleSettingsCenter();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        globalSearchOpen = !globalSearchOpen;
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        quickOpenOpen = !quickOpenOpen;
        return;
      }
      // Alt+W 切换 tab 管理面板（T6）：浏览器无默认占用（关闭标签页是 Ctrl+W，
      // 与 Alt+W 无关）；inField 拦截沿用本 handler 顶部的统一判定。
      // 按 e.code 判定（T6 评审移交）：macOS Option+W 产出 e.key='∑'，按 key 判恒失效
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyW') {
        e.preventDefault();
        wsPanelOpen = !wsPanelOpen;
        return;
      }
      // Alt+Z 切换代码视图自动换行（VS Code 同键位）：写 settings.codeWordWrap，存活
      // 代码实例经 ViewerPane 设置订阅原地 setWordWrap。e.code 判定同 Alt+W（macOS
      // Option+Z 产出 'Ω'）；与 zen 的 Ctrl+Alt+Z 以 Ctrl/Meta 修饰互斥
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyZ') {
        e.preventDefault();
        toggleCodeWordWrap();
        return;
      }
      // Alt+Shift+T 撤销关闭 tab（F 项 T3）：出栈重建最近关闭的一个（LIFO 单个——
      // 批量关闭是逐个入栈，多次按键逐个恢复）。e.code 判定同 Alt+W（macOS Option
      // 修饰的 key 变体口径一致）；浏览器无默认占用。栈空以状态栏一次性提示反馈
      // （BUG-19「已取消选择文件夹」同通道），不静默——空按必须有可感知结果。
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyT') {
        e.preventDefault();
        if (reopenClosed() === null) showStatusNotice(t('shell.notice.noReopenable'));
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key;
      if (key !== 'j' && key !== 'k' && key !== 'g' && key !== 'G') return;
      const target = scrollTarget();
      if (target === null) return;
      e.preventDefault();
      if (key === 'j') target.scrollTop += codeLineHeight(loadSettings().fonts.codeSize);
      else if (key === 'k') target.scrollTop -= codeLineHeight(loadSettings().fonts.codeSize);
      else if (key === 'g') {
        const now = Date.now();
        if (now - lastGAt <= 500) {
          lastGAt = 0;
          target.scrollTop = 0;
        } else {
          lastGAt = now;
        }
      } else {
        target.scrollTop = target.scrollHeight - target.clientHeight;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', snapOverlay, true);
      window.removeEventListener('keydown', onKey);
    };
  });

  /**
   * 渲染边界兜底（D10 svelte:boundary）：只兜渲染期未捕获异常（each_key_duplicate
   * 曾致 prod 整页 500 的前科面），现有渲染错误主通道（dispatcher catch → 错误卡，
   * 异步回调不经渲染期）不动、不受边界吞接。handler 仅留痕——恢复动作在 failed
   * 片段的「重载」（location.reload()，整页重置；reset() 局部重放对确定性渲染错误
   * 只会原样复抛）。文案即用 t()（a11y.boundary.* 目录键）。
   */
  function onBoundaryError(err: unknown): void {
    console.error('[vv-boundary] uncaught error during rendering', err);
  }
</script>

<!-- D10 渲染边界：failed 片段（Svelte 5 boundary 的兜底 snippet 名）复用 .vv-error-*
     错误卡视觉类名（app.css 全局）+「重载」。内容缩进保持原级（270 行子树不做整块
     重排，diff 面最小化） -->
<svelte:boundary onerror={onBoundaryError}>
  {#snippet failed(error)}
    <div class="vv-error-card">
      <div class="vv-error-title">{t('a11y.boundary.title')}</div>
      <div class="vv-error-detail">{t('a11y.boundary.detail', { message: error instanceof Error ? error.message : String(error) })}</div>
      <div class="vv-error-actions">
        <button type="button" class="vv-error-action" onclick={() => location.reload()}>{t('a11y.boundary.reload')}</button>
      </div>
    </div>
  {/snippet}
  <!-- svelte-ignore a11y_no_static_element_interactions --><!-- contextmenu 为 chrome
     布局菜单入口（shell 级代理，按 target 归属分流），shell 容器无 AT 交互角色 -->
  <!-- 侧栏宽度变量同时挂到 shell（--vv-side-w / --vv-right-w）：zen 目录浮钮是 shell
       的兄弟节点（position:fixed 锚视口缘），需按「对应侧开启时的栏宽」外移才不压住
       目录条目（评审 important ⑪）——栏宽值只在 aside 上时兄弟节点取不到 -->
  <div class={['vv-shell', { drawer: drawers.leftOpen, rightopen: drawers.rightOpen, zen: layout.zen }]} data-zen-side={zenSide !== 'none' ? zenSide : undefined} style="--vv-side-w: {leftW}px; --vv-right-w: {rightW}px" oncontextmenu={onShellContextMenu}>
  {#if drawerBackdropActive()}
    <!-- 抽屉遮罩（D7 P-C4，residuals closure Task 6）：窄断点抽屉视觉在场的点外
         关闭面。role="presentation" 空壳不进 AT 树（纯指针通道，键盘收抽屉走
         Esc closeDrawer 档与 ☰/ℹ 浮钮——click 无键盘等价物由 presentation 角色豁免
         svelte a11y 双告警）；**非浮层不入 OVERLAY_SELECTOR**（该册是 Esc「面板在
         场」判据，遮罩入册会让浮层在场时 Esc 的 overlay 档判定失真——LZ-30/31
         语义依赖）；z-index 20 抽屉带成员（semantic-components §2 登记条目），置于
         .vv-body 之前——同档 DOM 序在后 = 抽屉/浮钮/右抽屉盖住遮罩，面板层 30/
         chrome 条 50/菜单 90 依次压过。可见性双门**维度分工**：样式块媒体查询
         （.drawer/.rightopen × ≤900/≤600）只覆盖「断点 × 开合」两维（resize 兜底），
         **zen 排除单靠本 {#if} 的非 zen 门**（.zen 下媒体选择器不出现 zen 排除，
         两处 zen 门不可删——删了 zen 目录入口开侧会出现悬挂遮罩）；
         条件同源见 shellDrawers.drawerBackdropVisible 注释 -->
    <div class="vv-drawer-backdrop" role="presentation" onclick={closeDrawersFromBackdrop}></div>
  {/if}
  <!-- 标签栏：hidden=zen 或显式隐藏（chromeVisible 覆盖语义）；temp=顶边悬停
       临时条（半透覆盖形态）。组件保持挂载——Ctrl+, 设置中心入口（AppShell 自有
       状态）与外观/字体订阅注入链（AppShell onMount）不因隐藏失效（spec §2 全件
       可隐但功能可达；顶栏行随 TopBar 退役删除，Task 3） -->
  {#if !vis.tabBar}
    <!-- 边缘唤出热区（spec §2/§3，评审 M1）：shell flex 流内插槽锚定自然槽位——
         悬停唤出真实条本体（temp 形态），移开 1.5s 再隐。zen 下临时条右键菜单
         即退出通道之一。顶边热区随 TopBar 退役删除（Task 3），此为唯一热区 -->
    <!-- svelte-ignore a11y_no_static_element_interactions --><!-- 边缘悬停热区：纯
         指针唤出通道，无键盘/AT 等价物（zen 退出另有 Esc/快捷键/菜单通道）。
         pointerleave 是「移开」语义锚点（终审 I-1）：临时条 fixed top:0 压住可见
         邻条时，指针从热区直入内容不经过条本体，条自带 onleave 不触发——热区
         移开即排定 1.5s 收回 -->
    <div
      class="vv-edge"
      data-edge="tab"
      onpointerenter={() => tabTempBar.summon()}
      onpointerleave={() => tabTempBar.scheduleHide()}
    ></div>
  {/if}
  <TabBar
    tabs={activeTabs}
    sources={activeWorkspace?.sources ?? []}
    onmanage={() => (wsPanelOpen = !wsPanelOpen)}
    themeMode={settings.themeMode}
    onsettheme={setThemeMode}
    onsettings={() => toggleSettingsCenter()}
    onmounts={() => toggleMountsManager()}
    zen={layout.zen}
    onToggleZen={() => toggleZen()}
    iconTabs={settings.iconThemes.scopes.tabs}
    temp={tabTemp}
    hidden={!vis.tabBar && !tabTemp}
    onenter={() => {
      if (!vis.tabBar) tabTempBar.summon(); // 正常可见态的划过不置临时态
    }}
    onleave={() => {
      if (tabTemp) tabTempBar.scheduleHide();
    }}
  />
  <div class="vv-body">
    {#if layout.leftCollapsed}
      <!-- 折叠竖条（spec §2：~28px，展开钮+所属面板图标），桌面断点专属（app.css）；
           ≤900px 抽屉机制不动，竖条不渲染进视觉（display:none） -->
      <div class="vv-strip" data-side="left">
        <button type="button" class="vv-strip-expand" aria-label={t('shell.strip.expandTree')} title={t('shell.strip.expandTree')}
          onclick={() => updateLayout({ leftCollapsed: false })}>»</button>
        <span class="vv-strip-icon" aria-hidden="true">{t('shell.strip.treeIcon')}</span>
      </div>
    {/if}
    <!-- aside 固定 header 行 + 滚动体（spec A §4.3 拍板形态）：折叠钮入流落 header
         行右端（不随列表滚动——absolute 浮置于滚动容器内的随滚根因消除，app.css
         position:absolute/top:6/right:6 退役），滚动体承接 FileTree/空态引导区并
         承担滚动；FileTree 源行 34px 让位随之退役（让位由 header 行承担） -->
    <aside class={['vv-side', { 'vv-side-off': layout.leftCollapsed }]} style="--vv-side-w: {leftW}px">
      <!-- header 行（spec A §4.3）：桌面=[切换器 flex:1（Task 3，数据门控）][折叠钮
           margin-left:auto]；≤900px 抽屉断点内纵向堆叠（抽屉头首行、切换器独立行
           次之，折叠钮断点显隐现状维持——移动端无折叠语义不显示） -->
      <div class="vv-side-head">
        <!-- 抽屉头部「专注模式」入口（spec §3.1 移动端回落挂点：iOS Safari 不派发
             contextmenu，长按布局菜单在 iOS 不可达）：桌面隐藏（媒体查询）；点击切
             zen 不动抽屉开合态——zen 隐抽屉本体，退出还原进入前开合（spec「恢复原
             开合状态」）；与桌面 chrome 菜单同源 toggleZen -->
        <div class="vv-drawer-head">
          <button type="button" class="vv-drawer-zen" onclick={() => toggleZen()}>{t('shell.drawer.zen')}</button>
        </div>
        {#if tocEntries.length > 0 || outlineDefinitions.length > 0}
          <!-- 左栏视图切换器（spec A §4.1 Task 3）：形态对齐右栏 .vv-right-switch
               （segmented 两钮，非浮层不入 OVERLAY 册——semantic-components §6）；
               显隐门与右栏目录钮同源（目录数据非空才渲染，无数据左栏保持纯树）。
               leftView 会话态直接写（不置 touched——空态校正 effect 见脚本注释），
               aria-pressed 表激活段 -->
          <div class="vv-left-switch" role="group" aria-label={t('shell.left.switchAria')}>
            <button
              type="button"
              class={['vv-left-switch-btn', { active: leftView === 'tree' }]}
              aria-pressed={leftView === 'tree'}
              onclick={() => (leftView = 'tree')}>{t('shell.left.tree')}</button
            >
            <button
              type="button"
              class={['vv-left-switch-btn', { active: leftView === 'toc' }]}
              aria-pressed={leftView === 'toc'}
              onclick={() => (leftView = 'toc')}>{t('shell.left.toc')}</button
            >
          </div>
        {/if}
        <button type="button" class="vv-collapse-btn vv-collapse-left" aria-label={t('shell.strip.collapseTree')}
          title={t('shell.strip.collapseTree')} onclick={() => updateLayout({ leftCollapsed: true })}>‹</button>
      </div>
      <div class="vv-side-scroll">
        {#if sources.length > 0}
          <!-- FileTree 容器（spec A §4.1 裁量落定）：hidden 保留实例——树展开态
               （组件内 collapsed map）与快照恢复面跨视图切换保留，快照与
               {#key treeKey} 整树重建通道零改动；目录视图在场时整树隐藏不卸载 -->
          <div hidden={leftViewEff !== 'tree'}>
            <!-- 整树重建 key：源数量 | 各源数据版本 storeRevisions | 排除规则（BUG-05 通道，T4 多源化，M-2 修正，T7 分桶） -->
            {#key treeKey}
              <FileTree {sources} excludedPatterns={settings.excludedPatterns} iconTree={settings.iconThemes.scopes.tree} onopen={onTreeOpen} onremove={removeSource} />
            {/key}
          </div>
        {:else if leftViewEff !== 'toc'}
          <!-- 0 目录空态引导区（spec §2.3）：三入口动作与标签栏动作簇同源（openFlow façade
               现有函数），不新建打开通道；按钮不加禁用态（打开文件夹 fallback 恒可用）。
               leftView='toc' 时让位目录视图（URL 打开 md/code tab 可无 sources 而有
               目录数据——空态引导与目录视图不并显） -->
          <div class="vv-side-empty">
            <p class="vv-side-empty-title">{t('shell.empty.title')}</p>
            <button type="button" onclick={() => void openDirectoryViaPicker()}>{t('shell.empty.openFolder')}</button>
            <button type="button" aria-expanded={emptyServerOpen} onclick={() => (emptyServerOpen = !emptyServerOpen)}>{t('shell.empty.connectServer')}</button>
            {#if emptyServerOpen}<ServerConnectForm onconnected={() => (emptyServerOpen = false)} />{/if}
            <form class="vv-side-empty-url" onsubmit={submitEmptyUrl}>
              <input placeholder={t('shell.empty.urlPlaceholder')} bind:value={emptyUrl} aria-label={t('shell.empty.urlAria')} />
              <button type="submit">{t('shell.empty.open')}</button>
            </form>
            <p class="vv-side-empty-hint">{t('shell.empty.dragHint')}</p>
          </div>
        {/if}
        {#if leftViewEff === 'toc'}
          <!-- 左栏目录视图（spec A §4.1）：TocView 共享装配件消费（入参与右栏同源
               同值——数据互斥/同源由 AppShell 单值下行保证）；目录数据门在切换器
               （tocEntries/outlineDefinitions），不在 sources——URL 打开路径
               （无 sources 有目录数据）同样可达 -->
          <TocView
            {tocEntries}
            {outlineDisplayed}
            activeLine={activeOutlineLine ?? undefined}
            onOutlineJump={onOutlineJump}
            outlineTruncated={outlineTruncated}
            onExpandAll={expandOutlineAll}
          />
        {/if}
      </div>
    </aside>
    {#if !layout.leftCollapsed}
      <!-- 中缝调宽把手（spec §2）：6px 热区，拖动实时预览、松手落盘、双击重置默认宽 -->
      <div
        class={['vv-colhandle', { 'vv-dragging': drag?.side === 'left' }]}
        data-side="left"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('shell.colhandle.treeAria')}
        title={t('shell.colhandle.title')}
        onpointerdown={(e) => startDrag('left', e)}
        onpointermove={moveDrag}
        onpointerup={endDrag}
        onpointercancel={endDrag}
        onlostpointercapture={endDrag}
        ondblclick={() => updateLayout({ leftWidth: DEFAULT_LAYOUT.leftWidth })}
      ></div>
    {/if}
    <main class="vv-main">
      <ViewerPane
        tab={activeTabs.find((t) => t.active) ?? null}
        ontoc={(entries, tabId) => {
          tocEntries = entries;
          tocTabId = tabId;
        }}
        onoutline={pushOutlineEntries}
        ongitAvailable={pushGitInfo}
        gitRepoDir={rightViewEff === 'git' && gitInfo !== null ? gitInfo.repoDir : null}
      />
    </main>
    {#if !layout.rightCollapsed}
      <div
        class={['vv-colhandle', { 'vv-dragging': drag?.side === 'right' }]}
        data-side="right"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('shell.colhandle.metaAria')}
        title={t('shell.colhandle.title')}
        onpointerdown={(e) => startDrag('right', e)}
        onpointermove={moveDrag}
        onpointerup={endDrag}
        onpointercancel={endDrag}
        onlostpointercapture={endDrag}
        ondblclick={() => updateLayout({ rightWidth: DEFAULT_LAYOUT.rightWidth })}
      ></div>
    {/if}
    <aside class={['vv-right', { 'vv-right-off': layout.rightCollapsed }]} style="--vv-right-w: {rightW}px">
      <!-- header 行（spec A §4.3）：切换器 + 折叠钮同行——折叠钮入流（原 absolute
           top/right:6 浮置随 aside 滚动容器滚动，退役），切换器 flex:1 占满行内
           余宽、34px 让位 padding 随之退役；DOM 序=视觉序（切换器先、折叠钮右端） -->
      <div class="vv-right-head">
        {#if tocEntries.length > 0 || outlineDefinitions.length > 0 || gitInfo !== null}
          <!-- 「目录 | 属性 | Git」分段切换器（code-outline Task 3 二元 + git-panel
               Task 2 扩三元）：目录数据非空或 git 探测可用时渲染（均无维持纯属性现状
               ——spec §4 显隐合并）；aria-pressed 表激活段。**段级显隐各自独立**：
               目录钮 = 有目录数据（有大纲文件才有，无大纲文件的 [属性|Git] 双钮形态
               不出现空目录段）；Git 钮 = gitInfo 非 null（后台 probe 可用才出现）；
               激活任一段置 rightViewTouched（用户显式选择），默认落位 effect 永不选
               'git'（下方注释）。落 header 行（spec A §4.3 重排，不随列表滚动）。 -->
          <div class="vv-right-switch" role="group" aria-label={t('shell.right.switchAria')}>
            {#if tocEntries.length > 0 || outlineDefinitions.length > 0}
              <button
                type="button"
                class={['vv-right-switch-btn', { active: rightView === 'toc' }]}
                aria-pressed={rightView === 'toc'}
                onclick={() => {
                  rightViewTouched = true;
                  rightView = 'toc';
                }}>{t('shell.right.toc')}</button
              >
            {/if}
            <button
              type="button"
              class={['vv-right-switch-btn', { active: rightView === 'meta' }]}
              aria-pressed={rightView === 'meta'}
              onclick={() => {
                rightViewTouched = true;
                rightView = 'meta';
              }}>{t('shell.right.meta')}</button
            >
            {#if gitInfo !== null}
              <button
                type="button"
                class={['vv-right-switch-btn', { active: rightView === 'git' }]}
                aria-pressed={rightView === 'git'}
                onclick={() => {
                  rightViewTouched = true;
                  rightView = 'git';
                }}>Git</button
              >
            {/if}
          </div>
        {/if}
        <button type="button" class="vv-collapse-btn vv-collapse-right" aria-label={t('shell.strip.collapseMeta')}
          title={t('shell.strip.collapseMeta')} onclick={() => updateLayout({ rightCollapsed: true })}>›</button>
      </div>
      <div class="vv-right-scroll">
        {#if rightViewEff === 'toc'}
          <!-- 目录视图互斥渲染（code-outline Task 3）：实例互斥保证 md TOC 与代码
              大纲不同时有数据——outlineDefinitions 在场渲染大纲（引用已过滤的显示
               集），否则 md TOC；两者皆空（用户点过切换器后切到无数据文件）回落属性
               面板兜底空态（右栏校正 effect 随即归位 'meta'，见其注释）。
               装配抽共享组件 TocView（spec A Task 2）：三分支装配原样迁入组件
               （行为零变化），左栏目录 tab（Task 3）/zen 目录视图（Task 4）复用
               同一装配件。条件走 rightViewEff（Task 4）：zen 打开右栏时派生注入
               'toc' 锁目录视图，不改写 rightView 会话态（关闭侧零污染）。 -->
          <TocView
            {tocEntries}
            {outlineDisplayed}
            activeLine={activeOutlineLine ?? undefined}
            onOutlineJump={onOutlineJump}
            outlineTruncated={outlineTruncated}
            onExpandAll={expandOutlineAll}
          />
        {:else if rightViewEff === 'git' && gitInfo !== null && gitStore !== null}
          <!-- Git 段（git-panel Task 2）：探测可用才渲染（gitInfo null 时即使
               rightView 停留 'git'——用户选过 Git 后切到无 git 文件、touched 台账
               语义保持选择——也回落属性面板兜底，与 toc 空态回落同款形态）；probe
               竞态兜底窗口（清空后新探测未上行）同此门。 -->
          <GitSection
            repoDir={gitInfo.repoDir}
            store={gitStore}
            filePath={gitPath}
            rev={gitRev}
          />
        {:else}
          <MetaPanel />
        {/if}
      </div>
    </aside>
    {#if layout.rightCollapsed}
      <div class="vv-strip" data-side="right">
        <button type="button" class="vv-strip-expand" aria-label={t('shell.strip.expandMeta')} title={t('shell.strip.expandMeta')}
          onclick={() => updateLayout({ rightCollapsed: false })}>«</button>
        <span class="vv-strip-icon" aria-hidden="true">ℹ</span>
      </div>
    {/if}
  </div>
  <button class="vv-drawer-toggle" aria-label={t('shell.drawerToggle.aria')} onclick={() => (drawers = toggleLeftDrawer(drawers))}>☰</button>
  <button class="vv-right-toggle" aria-label={t('shell.rightToggle.aria')} onclick={() => (drawers = toggleRightDrawer(drawers))}>ℹ</button>
  {#if layout.zen}
    <!-- zen 退出浮钮（spec §3.1 移动端）：hover 退出条的触屏替身，桌面无此钮
         （媒体查询隐藏）。≥44px 触控标准、半透不遮内容；右下角定于状态栏上方
         （状态栏 zen 保留，浮钮避让其高度）；z-index 低于面板层 30——面板在场时
         返回键先关面板，浮钮被压住即「面板优先」的视觉一致 -->
    <button type="button" class="vv-zen-exit" aria-label={t('shell.zen.exit')} title={t('shell.zen.exit')}
      onclick={() => toggleZen()}>✕</button>
  {/if}
  {#if layout.zen && (tocEntries.length > 0 || outlineDefinitions.length > 0)}
    <!-- zen 目录入口双浮钮（spec A §4.2/§8 Task 4）：内容区左右缘中部，开对应栏
         锁目录视图（再点/Esc/返回键关，toggleZenSide 状态机）。显隐门=layout.zen &&
         目录数据非空（spec §8 落定 2——tocEntries/outlineDefinitions 皆空不开空栏，
         合并条件独立成块与计划 Interfaces 同形）；aria-pressed 表开合态；可见文本
         复用 shell.left.toc（同语义面「目录视图」标签，§3.1 shell.empty.title 跨
         组件复用先例同族；aria 含可见文本词形，label-content-name-mismatch 两
         locale 均满足）；z-index 25 与 .vv-zen-exit 同档（semantic-components §2
         档 25——低于面板层 30 的「面板优先」视觉一致）。桌面/移动通吃：桌面
         data-zen-side flex 放行，移动端复用抽屉通道（toggleZenSide 断点分流），
         中部边缘天然避开 .vv-zen-exit（右下 bottom:34px）与状态栏 -->
    <button type="button" class="vv-zen-toc-btn vv-zen-toc-left" aria-label={t('shell.zen.tocLeftAria')}
      title={t('shell.zen.tocLeftAria')} aria-pressed={zenSide === 'left'}
      onclick={() => toggleZenSide('left')}
      data-zen-open={zenSide === 'left' ? '1' : undefined}
      style="--vv-side-w: {leftW}px; --vv-right-w: {rightW}px">{t('shell.left.toc')}</button>
    <button type="button" class="vv-zen-toc-btn vv-zen-toc-right" aria-label={t('shell.zen.tocRightAria')}
      title={t('shell.zen.tocRightAria')} aria-pressed={zenSide === 'right'}
      onclick={() => toggleZenSide('right')}
      data-zen-open={zenSide === 'right' ? '1' : undefined}
      style="--vv-side-w: {leftW}px; --vv-right-w: {rightW}px">{t('shell.left.toc')}</button>
  {/if}
  {#if zenToast}
    <!-- zen 进入提示（Toast）：退出通道告知——zen 覆盖全部 chrome，无此提示
         桌面退出全凭快捷键不可发现。role=status 供 AT 播报；4.5s 自动消退，
         顶部居中避开 tab 热区（8px；顶边热区随 TopBar 退役删除）与临时条（fixed top:0），z-index 60 低于
         右键菜单 90（zen 内紧接的菜单操作不被遮挡） -->
    <div class="vv-toast" role="status">{zenToast}</div>
  {/if}
  {#if globalSearchOpen}
    <GlobalSearchPanel {sources} onclose={() => (globalSearchOpen = false)} />
  {/if}
  {#if quickOpenOpen}
    <QuickOpenPanel {sources} onclose={() => (quickOpenOpen = false)} />
  {/if}
  {#if wsPanelOpen}
    <WorkspaceTabsPanel onclose={() => (wsPanelOpen = false)} />
  {/if}
  {#if settingsCenterOpen}
    <SettingsCenter bind:this={settingsCenterEl} onclose={() => (settingsCenterOpen = false)} />
  {/if}
  {#if mountsOpen}
    <MountsManager bind:this={mountsEl} onclose={() => (mountsOpen = false)} />
  {/if}
  {#if chromeMenu !== null}
    <!-- chrome 右键菜单（spec §2「隐藏」入口 / §3 布局菜单项；隐藏态临时
         条上右键同菜单反向勾选显示）。条目随 layout 状态即时计算 -->
    <div class="vv-chromemenu" role="menu" bind:this={chromeMenuEl} style="left:{chromeMenu.x}px; top:{chromeMenu.y}px">
      <button
        type="button"
        role="menuitem"
        onclick={() => {
          menuToggleVisible();
          chromeMenu = null;
        }}>
        {layout.tabBarVisible ? t('shell.chrome.hideTabbar') : t('shell.chrome.showTabbar')}
      </button>
      <button
        type="button"
        role="menuitem"
        onclick={() => {
          toggleZen();
          chromeMenu = null;
        }}>
        {layout.zen ? t('shell.chrome.exitZen') : t('shell.chrome.enterZen')}
      </button>
    </div>
  {/if}
</div>
</svelte:boundary>

<style>
  .vv-shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }
  .vv-body {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .vv-side {
    /* 宽度经 CSS 变量（内联 --vv-side-w / --vv-right-w 供值，拖拽实时预览与持久值
       同一通道）；≤900px 媒体查询在本文件更后处覆写 width（抽屉机制不动）。
       spec A §4.3 重排：本体改 flex column 不滚动（overflow hidden），滚动下放
       .vv-side-scroll；position:relative 随折叠钮 absolute 浮置退役一并退役
       （钮入流落 .vv-side-head，header 行不需 relative 锚） */
    width: var(--vv-side-w, 260px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-right: 1px solid var(--ui-border);
    background: var(--ui-side-bg);
  }
  .vv-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .vv-right {
    /* spec A §4.3 重排：overflow auto→hidden（滚动下放 .vv-right-scroll），
       position:relative 随折叠钮入流退役（同 .vv-side 注） */
    width: var(--vv-right-w, 230px);
    flex: none;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-left: 1px solid var(--ui-border);
    background: var(--ui-side-bg);
  }
  /* 固定 header 行（spec A §4.3）：收纳折叠钮/切换器（右栏）与抽屉头/折叠钮（左栏），
     flex:none 不随列表滚动。折叠钮 24px+上下 6px margin 自撑 36px 行高（原 absolute
     top:6/right:6 锚点的入流等距，SRC-03/TOC-07 几何锚依赖的「钮不与滚动体首行
     重叠」由此保证）；≤900px 左栏抽屉内 header 纵向堆叠（抽屉头独立首行，Task 3
     切换器行挂其下） */
  .vv-side-head,
  .vv-right-head {
    display: flex;
    align-items: center;
    flex: none;
  }
  @media (max-width: 900px) {
    .vv-side-head {
      flex-direction: column;
      align-items: stretch;
    }
  }
  /* 滚动体（spec A §4.3）：承接 FileTree/空态引导区（左）与目录视图/MetaPanel/Git
     （右），本体 flex:1 吃掉 header 以下余高。flex column 容器是既有点位语义的
     承载面——.toc/.vv-outline flex:1 自滚动、.meta-panel/.vv-git flex:none（Review
     Focus 1：非 flex column 则 Git diff 滚动区/TOC/大纲滚动区布局静默变形） */
  .vv-side-scroll,
  .vv-right-scroll {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  /* 折叠态隐藏本体（残留竖条由 .vv-strip 承担）。左栏 off 规则限定桌面断点——
     ≤900px 左栏是抽屉，不受折叠影响；右栏 off 覆盖桌面 + 平板段（601–900px 右栏
     仍在主区流式布局内，折叠钮/竖条同段放开，见 app.css），≤600px 右栏为抽屉
     不受折叠影响（移动端无折叠语义，spec 非目标） */
  @media (min-width: 901px) {
    .vv-side.vv-side-off {
      display: none;
    }
  }
  @media (min-width: 601px) {
    .vv-right.vv-right-off {
      display: none;
    }
  }
  /* 0 目录空态引导区（侧栏多根 spec §2.3）：竖排居中——空态引导区挂滚动体
     （spec A §4.3 重排：滚动体本身即 flex column；原 .vv-side-blank 空态标记类与
     其 display/flex-direction 声明一并退役——无消费方），引导区 flex:1 撑满余高精确垂直居中
     （桌面无头部、≤900px 抽屉头部占位均自适应，免 min-height calc 魔数）；间距/
     字号走 ui-design-system 令牌（字阶 §3.2），hint 用 muted 层级；按钮复用
     app.css 全局 button 基座，「打开文件夹」恒可用不加禁用态（openDirectoryViaPicker
     内建 input fallback） */
  .vv-side-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--vv-sp-8);
    padding: var(--vv-sp-16);
    text-align: center;
    font-size: var(--vv-fs-sm);
  }
  .vv-side-empty-title {
    margin: 0;
    color: var(--ui-fg);
    font-size: var(--vv-fs-md);
  }
  .vv-side-empty-url {
    display: flex;
    gap: var(--vv-sp-6);
  }
  .vv-side-empty-url input {
    width: 11rem;
    /* 终审 Minor：极窄侧栏（拖拽下限）不溢出（.vv-server-form 输入同款处理） */
    max-width: 100%;
  }
  .vv-side-empty-hint {
    margin: 0;
    color: var(--ui-fg-muted);
    font-size: var(--vv-fs-xs);
  }
  .vv-drawer-toggle,
  .vv-right-toggle {
    display: none;
  }
  /* 抽屉遮罩（D7 P-C4）：基态隐藏（桌面/zen/抽屉全关不亮），≤900px 抽屉开态在
     .vv-body 前按同档 DOM 序垫底（抽屉/浮钮盖住遮罩）；底色复用 --vv-scrim 令牌
     （SettingsCenter 模态背板现值，§12.1 #10——零新 token）。{#if} 是第一道门，
     本媒体块是同条件第二道（resize 后模板未及重跑的兜底，条件同源见模板注释）。
     维度分工：本媒体门只覆盖「断点 × 开合」，zen 排除单靠 {#if}（两处 zen 门
     不可删，删了 zen 侧会出现悬挂遮罩） */
  .vv-drawer-backdrop {
    display: none;
    position: fixed;
    inset: 0;
    z-index: 20;
    background: var(--vv-scrim);
  }
  @media (max-width: 900px) {
    .vv-side {
      position: fixed;
      inset: 0 auto 0 0;
      width: min(80vw, 300px);
      transform: translateX(-100%);
      /* 时长 token（§11/§10-G1）：0.2s→--vv-dur-med 等值零漂移；缓动 ease-out
         入场档。reduced-motion 由 app.css 全局块压至瞬时（transition-duration） */
      transition: transform var(--vv-dur-med) ease-out;
      /* z 20 > ArtPlayer .art-video（上游默认 absolute z-index:10）：同层时 DOM 序
         在后的 .vv-main 会盖住抽屉——视频/音频渲染器在场时抽屉树行命中测试全落
         video 上，点行无效（PWA-09/2、MEDIA-11 mobile 挂死实证）。与抽屉浮钮
         （z 20）同带，仍低于面板层 30/条 50/菜单 90 */
      z-index: 20;
      background: var(--ui-bg);
      box-shadow: 0 0 12px rgb(0 0 0 / 25%); /* 抽屉泛光特例（§5.3），就地保留 */
    }
    .vv-shell.drawer .vv-side {
      transform: none;
    }
    .vv-shell.drawer .vv-drawer-backdrop {
      display: block;
    }
    .vv-drawer-toggle {
      display: block;
      position: fixed;
      left: 8px;
      bottom: 8px;
      z-index: 20;
      /* 触控目标（§6.4/§10-G1，变更 ~24→32px）：浮钮原无宽高声明，触控面仅全局
         button 默认；移动端入口补足 32px 底线档（button UA 为 border-box，
         min-* 即含 padding/border 的总尺寸） */
      min-width: 32px;
      min-height: 32px;
    }
    /* 平板段（601-900px）只把文件树收进抽屉：右栏保留在主区流式布局内（持久宽度，
       可经右上角折叠钮收起、右竖条展开——app.css 同段放开）——原先两栏同时滑入
       抽屉、单按钮同开同关，600px 档两栏合计 600px 几乎盖满视口（终审 M7「双栏
       并存遮挡」）。 */
    /* 手机宽度（≤600px）：主区放不下 230px 右栏，MetaPanel/TOC 收进右侧抽屉，
       独立 toggle 入口（终审 M7「手机无右栏入口、TOC 不可达」） */
    @media (max-width: 600px) {
      .vv-right {
        position: fixed;
        inset: 0 0 0 auto;
        width: min(80vw, 300px);
        transform: translateX(100%);
        transition: transform var(--vv-dur-med) ease-out;
        /* z 20 同 .vv-side：压过 ArtPlayer .art-video（absolute z-index:10），
           依据见上方 .vv-side 注 */
        z-index: 20;
        background: var(--ui-bg);
        box-shadow: 0 0 12px rgb(0 0 0 / 25%); /* 抽屉泛光特例（§5.3），就地保留 */
      }
      .vv-shell.rightopen .vv-right {
        transform: none;
      }
      .vv-shell.rightopen .vv-drawer-backdrop {
        display: block;
      }
      .vv-right-toggle {
        display: block;
        position: fixed;
        right: 8px;
        bottom: 8px;
        z-index: 20;
        /* 触控目标（§6.4/§10-G1，变更 ~24→32px）：同 .vv-drawer-toggle；本钮仅
           ≤600px 档可见（display:block 所在嵌套断点），min-* 与显示规则同处内聚 */
        min-width: 32px;
        min-height: 32px;
      }
    }
  }
  /* 触屏档案浮钮触控目标（spec B §3.3.2，32→40px 升档；WCAG 2.2 2.5.8 AAA 44px
     档——.vv-zen-exit 已 44px 零改动，抽屉浮钮取 40px 档位与 §3.3.2 拍板下限一致）：
     基态 display:none 不受影响——>900px 触屏设备浮钮不出现（spec 反目标红线），
     规则只作用于断点内已可见实例；祖先在 html 上须 :global 包裹（裸形态编译
     死代码 css_unused_selector，评审 F1 探针实证） */
  :global(html[data-touch='on']) .vv-drawer-toggle,
  :global(html[data-touch='on']) .vv-right-toggle { min-width: 40px; min-height: 40px; }
  /* zen 移动端（spec §3.1，Task 4）：退出浮钮 + 抽屉头部「专注模式」入口——基线
     display:none（桌面无此钮/无此项，spec「桌面无此钮」），≤900px 抽屉断点
     （与 isDrawerBreakpoint 同一条件，改断点两处同步）内才渲染视觉 */
  .vv-zen-exit,
  .vv-drawer-head {
    display: none;
  }
  /* zen 进入提示（Toast）：全断点通用——桌面/移动退出通道不同，文案在组件内
     按断点分支，样式不分断。顶部居中 40px 锚定（组件内注释：避开热区/临时条） */
  .vv-toast {
    position: fixed;
    top: 40px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 60;
    max-width: min(80vw, 480px);
    padding: 8px 16px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    background: var(--ui-tab-active-bg);
    color: var(--ui-fg);
    font-size: 13px;
    /* 阴影归档（§5.3）：0 4px 16px rgb(0 0 0 / 18%) 等值换 --vv-shadow-2（toast
       入册该档），零视觉漂移；时长并入 --vv-dur-med（0.18s→200ms，§11/§10-G1
       变更声明；reduced-motion 由 app.css 全局块压 animation 至瞬时） */
    box-shadow: var(--vv-shadow-2);
    animation: vv-toast-in var(--vv-dur-med) ease-out;
    pointer-events: none; /* 纯告知条：不拦截其下元素点击（快速连操作不被拖住） */
  }
  @keyframes vv-toast-in {
    from {
      opacity: 0;
      transform: translate(-50%, -6px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  }
  /* zen 目录入口双浮钮（spec A §4.2/§8 Task 4）：全断点通用（桌面 flex 放行、移动
     抽屉通道都经此钮进入，样式不分断）。左右缘垂直居中 44×44 触控标准（§4 a11y/
     WCAG 2.2 触控档）；视觉对齐 .vv-zen-exit 先例（半透 0.55、hover/focus-visible
     提亮 1、圆角 50%、边框/背景 token 同款）；z-index 25 与 .vv-zen-exit 同档
     （semantic-components §2 档 25，低于面板层 30——「面板优先」视觉一致）；
     无 transition 属性（reduceMotion 无 JS 驱动动画面，§6 A1 无需手工核） */
  .vv-zen-toc-btn {
    position: fixed;
    top: 50%;
    transform: translateY(-50%);
    z-index: 25;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 1px solid var(--ui-border);
    background: var(--ui-tab-active-bg);
    color: var(--ui-fg);
    /* 字阶 token（ui-design-system §3.2）：可见文本钮随切换器小钮档 --vv-fs-xs */
    font-size: var(--vv-fs-xs);
    line-height: 1;
    cursor: pointer;
    opacity: 0.55;
  }
  .vv-zen-toc-left {
    left: 12px;
  }
  .vv-zen-toc-right {
    right: 12px;
  }
  /* zen 目录浮钮随侧栏收边移动（评审 important ⑪）：浮钮为 position:fixed 锚视口缘，
     侧栏打开后不随内容区收边 → 直接压在所开栏的目录条目上（移动端整条目录标签被盖住
     且点击命中浮钮而非条目；桌面端压住行右端 44px）。此处按「对应侧开启 → 该侧浮钮
     外移」修正，外移量=该侧在位时的占位宽：
     - 桌面（>900px）两栏在流内 → 该栏宽度（--vv-side-w / --vv-right-w，挂 shell 上）；
     - 抽屉档（≤900px 左栏、≤600px 右栏）该栏是**覆盖式**抽屉 → 抽屉宽
       （min(80vw,300px)），且仅在该侧抽屉**开着**时（.drawer / .rightopen）；
     外移后浮钮落在内容区一侧，不再压住目录条目。
     实现面用**按钮自选择器**（data-zen-open）+ 栏宽变量内联在按钮上——兄弟选择器
     `~` 会被 Svelte 的 css_unused_selector 分析判为未用并**从产物中剪除**（实测：
     构建产物内该规则消失，故不用 `~`）。 */
  @media (min-width: 901px) {
    .vv-zen-toc-left[data-zen-open='1'] {
      left: calc(var(--vv-side-w, 260px) + 12px);
    }
    .vv-zen-toc-right[data-zen-open='1'] {
      right: calc(var(--vv-right-w, 230px) + 12px);
    }
  }
  @media (min-width: 601px) and (max-width: 900px) {
    /* 平板档：左栏抽屉、右栏在流内 */
    .vv-zen-toc-right[data-zen-open='1'] {
      right: calc(var(--vv-right-w, 230px) + 12px);
    }
  }
  @media (max-width: 900px) {
    .vv-zen-toc-left[data-zen-open='1'] {
      left: calc(min(80vw, 300px) + 12px);
    }
  }
  @media (max-width: 600px) {
    .vv-zen-toc-right[data-zen-open='1'] {
      right: calc(min(80vw, 300px) + 12px);
    }
  }
  .vv-zen-toc-btn:hover,
  .vv-zen-toc-btn:focus-visible {
    opacity: 1;
  }
  @media (max-width: 900px) {
    .vv-drawer-head {
      display: flex;
      justify-content: flex-end;
      padding: 4px 8px;
      border-bottom: 1px solid var(--ui-border);
    }
    .vv-drawer-zen {
      background: none;
      border: 1px solid var(--ui-border);
      border-radius: 6px;
      padding: 6px 12px;
      font: inherit;
      font-size: 13px;
      cursor: pointer;
    }
    /* 退出浮钮：44px 触控标准、半透 0.55（不遮内容，hover/聚焦提亮）；右下角
       bottom 34px 避让状态栏（~22px 高，zen 保留，spec §3.1「浮钮定位避开状态栏」）；
       z-index 25 低于面板层 30——面板在场时返回键先关面板的视觉一致 */
    .vv-zen-exit {
      display: block;
      position: fixed;
      right: 12px;
      bottom: 34px;
      z-index: 25;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 1px solid var(--ui-border);
      background: var(--ui-tab-active-bg);
      color: var(--ui-fg);
      /* 字号 18→16px（§6.3/§10-G1 变更声明）：字形收敛至浮钮档，44px 触控面冻结不变 */
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      opacity: 0.55;
    }
    .vv-zen-exit:hover,
    .vv-zen-exit:focus-visible {
      opacity: 1;
    }
  }
</style>
