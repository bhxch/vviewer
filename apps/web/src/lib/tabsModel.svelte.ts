/**
 * tabsModel.svelte.ts — tab 模型域（FE-1 自 openFlow.svelte.ts 拆出的 runes 域
 * 模块）：Tab 接口/快照/TabCollection/撤销关闭栈/store 实例注册表/来源登记与
 * 目录 tab 通道/workspaces 镜像/会话落盘。openFlow.svelte.ts 保留为 façade +
 * 打开通道（消费方经其再导出零改动）；连接域在 serverConnect.svelte.ts（依赖
 * 单向：tabsModel ← serverConnect ← openFlow façade，无环）。
 * 关闭邻位/批量对齐算法抽在 tabNeighbors.ts（纯函数，root vitest 可直测）。
 */
import type { TreeStore, FileSource } from '@bhxch/vviewer-core';
import { getRemoteBase } from '@bhxch/vviewer-core';
import {
  saveWorkspaces,
  maxTabSeqOf,
  type TabSnapshot
} from './stores/session';
import type { WorkspacesSnapshot, Workspace, WorkspaceSource } from './workspaceStore';
import { sourceKindOf, workspaceStore } from './workspaceStore';
import { releaseStoreIfLast, storeRetained } from './storeRelease';
import {
  CLOSED_STACK_MAX,
  ClosedStack,
  reorderIds,
  regroupPinned,
  stripPlaceholderPrefix,
  type ClosedTabEntry
} from './tabOrder';
import { displayLabelForStore } from './mountsSync';
import { neighborAfterClose, neighborAfterBatch } from './tabNeighbors';
// spec E 修 3：切渲染器/切语言的显式动作 → 门控重建触发面（neutral hook，无环——
// 直 import highlightClient 成环 tabsModel→highlightClient→openFlow→tabsModel，实查成立）
import { requestHighlightRecreate } from './highlightRecreate';
// i18n（Task 4 域 A 抽取）：占位 tab 恢复文案/SSE 变更提示入 tabs.model.* 目录
// （runes 模块消费响应式 t；错误 message 为显示面——ViewerPane 错误卡渲染 err.message）
import { t } from './i18n/index.svelte';
// D4 S-F3：tab 路径身份键（NFC + 斜杠折叠比较键）——SSE 命中/树面回填等内部比较
// 一律经键互中，变体拼写 tab（旧快照/历史入口）与规范路径事件不再互不命中
import { pathIdentityKey } from './pathNorm';

export interface Tab {
  id: string;
  /** 所属工作区（workspaceStore.activeId 快照于入列时；作用域化 add/close/activate 的依据） */
  workspaceId: string;
  source: FileSource;
  scrollTop: number;
  active: boolean;
  /** 会话恢复的占位 tab：内容无法自动还原，需用户重新打开 */
  unrestorable?: boolean;
  /** F 项：浏览器式固定 tab（pinned 区靠左连续）；不参与 rev 刷新机制，随会话快照持久化 */
  pinned?: boolean;
  /** 渲染代数：SSE 变更刷新自增（ViewerPane 渲染 effect 依赖它重跑）；不进会话快照 */
  rev?: number;
  /** C 项：手选打开方式（override 渲染器 id）。缺省 = 自动路由；写进会话快照 */
  overrideRenderer?: string;
  /** spec §4.1：手动高亮语言（canonical 名，setHighlightLang 写入）。缺省 = 自动检测；
   * 写进会话快照，随 dispatch.langOverride 注入 code 渲染（其余渲染器零感知）。 */
  overrideLang?: string;
  /** Task 3 双入口：最近一次 dispatch 的实际渲染器 id 与检出扩展名（渲染 effect
   * 成功返回时写入，rendererCandidatesOfTab 的候选数据源）。运行时字段不进会话
   * 快照（rev/pendingLine 同款）；未渲染过为缺省——右键子菜单以名称扩展名兜底。 */
  lastRendererId?: string;
  lastDetExt?: string;
}

let seq = 0;

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function snapshot(t: Tab): TabSnapshot {
  // remote tab 额外记服务端 base（显示名仍为 host）：M7 重连恢复需要 scheme+host+port
  const storeBase = getRemoteBase(t.source.storeId);
  return {
    id: t.id,
    storeId: t.source.storeId,
    storeLabel: t.source.storeLabel,
    ...(storeBase !== undefined ? { storeBase } : {}),
    path: t.source.path,
    name: t.source.name,
    kind: t.source.storeId.startsWith('localfs:') ? 'restorable' : 'rename-only',
    scrollTop: t.scrollTop,
    active: t.active,
    // 项 3：size 随快照（restore 传回 addTab 免二次探测）；未知大小省略字段，对齐
    // 下方 overrideRenderer/pinned 的「仅置位写入」风格
    ...(t.source.size != null ? { size: t.source.size } : {}),
    ...(t.overrideRenderer !== undefined ? { overrideRenderer: t.overrideRenderer } : {}),
    ...(t.overrideLang !== undefined ? { overrideLang: t.overrideLang } : {}),
    ...(t.pinned ? { pinned: true } : {})
  };
}

/**
 * 占位 storeId（`placeholder:<原 storeId>`）剥回原 id：撤销重建占位 tab 时不叠加前缀
 * （关闭的占位 tab 快照 storeId 已带 placeholder: 前缀，直接再包一层会得到双前缀 id）。
 * 剥除逻辑单源委托 tabOrder.stripPlaceholderPrefix（纯函数可直测；D4 fix：身份键比较
 * 的快照侧与运行侧同用此剥除）。C1：AppShell.restore 的查表/dirSnap/exists/落占位
 * 四处同样消费（终审新增候选）。
 */
export function originStoreIdOf(snap: TabSnapshot): string {
  return stripPlaceholderPrefix(snap.storeId);
}

/**
 * 会话落盘（saveWorkspaces 快照 v2）：TabSnapshot 按所属 workspace 分组落
 * 'workspaces' 键，activeTabId 记组内活动。AppShell.restore 自 T4 起读
 * loadWorkspaces（v2 + 旧键迁移），旧 'tabs' 键的过渡期双写移除：迁移后只写
 * 'workspaces'（旧键保留最后一次迁移副本，progress.md 裁决）。
 * FE-1 导出供连接域（serverConnect 的挂载迁移三面改写后）落盘。
 */
export async function persist(): Promise<void> {
  await saveWorkspaces({
    activeId: workspaceStore.activeId,
    workspaces: workspaceStore.list.map((w) => {
      const tabs = tabStore.tabsOf(w.id);
      return {
        ...w,
        sources: [...w.sources],
        tabs: tabs.map(snapshot),
        activeTabId: tabs.find((t) => t.active)?.id ?? null
      };
    })
  });
}

/**
 * tabs 的 runes 状态封装。
 * Svelte 5 要求 $state 位于 .svelte.ts；模块级可重赋值导出不受支持，
 * 故以 class 字段承载 $state 数组，openFlow 的导出函数签名保持不变。
 */
class TabCollection {
  list = $state<Tab[]>([]);

  /** 当前工作区 id（委托 workspaceStore 单例；add/close/activate 的作用域来源） */
  get activeWorkspaceId(): string {
    return workspaceStore.activeId;
  }

  /** 某工作区的 tabs（全量 list 的过滤视图；元素仍是 $state 代理，写穿有效） */
  tabsOf(wsId: string): Tab[] {
    return this.list.filter((t) => t.workspaceId === wsId);
  }

  /**
   * size（io-streaming Task 4）：文件总字节数随打开链路写入 Tab.source.size，供
   * dispatcher 读策略（≤1MB 直读 vs head 探测）与渲染器 ctx.size 消费，免二次探测。
   * 缺省/null = 来源无法预知（目录树条目无 size、url 未知大小）。
   */
  add(store: TreeStore, path: string, name: string, size?: number | null): Tab {
    const tab: Tab = {
      id: `t${++seq}`,
      workspaceId: workspaceStore.activeId,
      source: {
        storeId: store.id,
        storeLabel: store.displayName(),
        path,
        name,
        store,
        ...(size != null ? { size } : {})
      },
      scrollTop: 0,
      active: true
    };
    // 激活作用域收窄到所属 workspace：他组的活动 tab 不被顶掉
    //（单工作区时与旧的全局去活行为一致——新 tab 必成为组内唯一活动）
    for (const t of this.tabsOf(tab.workspaceId)) t.active = false;
    this.list.push(tab);
    activeStores.set(store.id, store); // 实例注册表（storeById 的数据源）
    registryVersion.n++;
    void persist();
    // BUG-69：必须返回 $state 数组内元素（响应式代理）而非上面的裸对象 tab——
    // Svelte 5 $state 深代理的响应性按属性缓存（首读定值），add 内同步 persist 的
    // snapshot 首读之后，调用方对裸对象的属性写（AppShell.restore 透传
    // scrollTop/overrideRenderer、addPlaceholderTab 置 unrestorable、GlobalSearchPanel
    // 写 pendingLine）全部绕过 set trap 恒不生效（BUG-64 scrollTop 恢复恒 0 的真正根因）
    return this.list[this.list.length - 1]!;
  }

  close(id: string, opts: { undoable?: boolean } = {}): void {
    const i = this.list.findIndex((t) => t.id === id);
    if (i >= 0) {
      const closed = this.list[i]!;
      const wasActive = closed.active;
      // F 项撤销栈：所有用户关闭路径（单关/批量 closeOthers·closeRight/面板）统一入栈——
      // 元素为关闭瞬间的会话快照 + 所属 workspace + 存活实例捕获，reopenClosed 出栈重建；
      // 批量关闭经本方法的循环逐个入栈，与单关语义一致。
      // 系统替换动作豁免（fix round 1 Concern 1）：connectServer 同 base 重连的清扫
      // 非用户关闭——入栈会淹没容量 10 的栈，且撤销会复活用户未关的 tab 制造重复
      // （评审 fix round 1 Concern 1：系统替换动作豁免）
      if (opts.undoable !== false) {
        pushClosed({
          ...snapshot(closed),
          workspaceId: closed.workspaceId,
          // I-1：捕获非 worker 型存活实例——本方法稍后会把 storeId 从注册表摘除
          //（storeById 必 null），撤销重建靠此引用拿回内容；worker 型（实现 close）
          // 已被/将被 releaseStoreIfLast 终结，跳过，撤销走占位/重连路径
          ...(storeRetained(closed.source.store) ? { store: closed.source.store } : {})
        });
      }
      this.list.splice(i, 1);
      if (wasActive) {
        // 关闭活动 tab 时激活相邻 tab，避免出现无活动 tab 的空窗；
        // 多根下激活限同 workspace 组内（先右后左取最近邻），不跨组抢激活
        //（单工作区时右邻/左邻即旧的 list[min(i, len-1)]，行为一致）。
        // 算法在 tabNeighbors.neighborAfterClose（FE-1 抽出为纯函数）
        const neighborId = neighborAfterClose(this.list, i, closed.workspaceId);
        const neighbor = neighborId === null ? undefined : this.list.find((t) => t.id === neighborId);
        if (neighbor) neighbor.active = true;
      }
      void persist();
      // 实例注册表清理：该 storeId 已无任何 tab 持有时摘除（与 releaseStoreIfLast
      // 的对象身份计数无关——注册表按 storeId 键控，同 id 换新实例由 add 重新覆盖）
      unregisterStore(closed.source.storeId);
      this.releaseStoreIfLast(closed.source.store);
    }
  }

  /**
   * worker 型 store 的释放接线（M4 T7）：被关 tab 持有的 store 若实现了 close()
   * （libarchive：终止 worker + 释放 wasm 堆）且已无其他 tab 持有同一实例，则关闭之。
   * 判定逻辑在 storeRelease.ts（纯函数，可独立单测）。
   */
  private releaseStoreIfLast(store: TreeStore): void {
    releaseStoreIfLast(this.list, store);
  }

  // ---------- F 项：浏览器式 tab 动作（T1，全部组内作用域 + persist） ----------

  /** 组内 id 序 + pinned 集合（动作数学 reorderIds/regroupPinned 的输入形状）。 */
  private groupOrderOf(wsId: string): { ids: string[]; pinned: Set<string> } {
    const group = this.tabsOf(wsId);
    return {
      ids: group.map((t) => t.id),
      pinned: new Set(group.filter((t) => t.pinned).map((t) => t.id))
    };
  }

  /**
   * 组内 tabs 按 order 重排落 $state：组内槽位重写为 order 序，其余组的相对位不动。
   * 写入的是 tabsOf 取出的同一批 $state 代理（元素身份不变，写穿有效——BUG-69 惯例）。
   */
  private rewriteGroupOrder(wsId: string, order: string[]): void {
    const slotOf = new Map(order.map((id, i) => [id, i] as const));
    const group = this.tabsOf(wsId).sort((a, b) => slotOf.get(a.id)! - slotOf.get(b.id)!);
    let k = 0;
    for (let i = 0; i < this.list.length; i++) {
      if (this.list[i]!.workspaceId === wsId) this.list[i] = group[k++]!;
    }
  }

  /**
   * 批量关闭（F 项 closeOthers）：组内除自身与 pinned 外全关。
   * 复用单关 close() 循环——releaseStoreIfLast 与 pushClosed（每个被关 tab 逐个入
   * 撤销栈）语义与逐个关完全一致；激活落点在循环后显式对齐（级联激活的中间态不可靠）。
   */
  closeOthers(tabId: string): void {
    const anchor = this.list.find((t) => t.id === tabId);
    if (!anchor) return;
    const wsId = anchor.workspaceId;
    const before = this.tabsOf(wsId);
    const prevActive = before.find((t) => t.active);
    for (const v of before.filter((t) => t.id !== tabId && !t.pinned)) this.close(v.id);
    this.alignActivationAfterBatch(wsId, before, prevActive);
  }

  /** 批量关闭（F 项 closeRight）：组内该 tab 右侧的非 pinned 全关（pinned 豁免）。 */
  closeRight(tabId: string): void {
    const anchor = this.list.find((t) => t.id === tabId);
    if (!anchor) return;
    const wsId = anchor.workspaceId;
    const before = this.tabsOf(wsId);
    const prevActive = before.find((t) => t.active);
    const at = before.findIndex((t) => t.id === tabId);
    for (const v of before.slice(at + 1).filter((t) => !t.pinned)) this.close(v.id);
    this.alignActivationAfterBatch(wsId, before, prevActive);
  }

  /**
   * 批量关闭后的激活对齐：原活动 tab 已在批量中关闭时，激活其组内最近存活邻位
   * （按关闭前的组序先右后左，与单关 close() 的邻位语义一致）；原活动仍存活则不动。
   * 算法在 tabNeighbors.neighborAfterBatch（FE-1 抽出为纯函数）。
   */
  private alignActivationAfterBatch(wsId: string, before: Tab[], prevActive: Tab | undefined): void {
    if (prevActive === undefined || this.list.some((t) => t.id === prevActive.id)) return;
    const survivors = new Set(this.tabsOf(wsId).map((t) => t.id));
    const neighbor = neighborAfterBatch(before.map((t) => t.id), survivors, prevActive.id);
    if (neighbor !== null) this.activate(neighbor);
  }

  /** pin（F 项）：置位 + 组内重排——pinned 区靠左（区内相对序保持），新 tab 落 pinned 区尾。 */
  pin(tabId: string): void {
    const tab = this.list.find((t) => t.id === tabId);
    if (!tab || tab.pinned) return;
    tab.pinned = true;
    this.regroupAfterPinFlip(tab, true);
    void persist();
  }

  /** unpin（F 项）：去位 + 组内重排——落普通区首位（整个 pinned 区之后第一位）。 */
  unpin(tabId: string): void {
    const tab = this.list.find((t) => t.id === tabId);
    if (!tab || !tab.pinned) return;
    delete tab.pinned;
    this.regroupAfterPinFlip(tab, false);
    void persist();
  }

  /** 置位/去位后的组内重排（数学在 tabOrder.regroupPinned，此处落 $state）。 */
  private regroupAfterPinFlip(tab: Tab, nowPinned: boolean): void {
    const { ids, pinned } = this.groupOrderOf(tab.workspaceId);
    this.rewriteGroupOrder(tab.workspaceId, regroupPinned(ids, tab.id, nowPinned, pinned));
  }

  /**
   * 复制 tab（F 项）：同 source 新 tab 插入原 tab 右侧并激活（add 落组尾后 splice 回
   * 原位 +1）。unrestorable 占位的内容不可重建：返回 null 不动作。pinned/手选渲染方式
   * 随原 tab（原 tab pinned 而副本不 pinned 会把普通 tab 插进 pinned 区，破区不变式）；
   * 滚动位置不复制（新视图从头看）。
   */
  duplicate(tabId: string): Tab | null {
    const src = this.list.find((t) => t.id === tabId);
    if (!src || src.unrestorable) return null;
    // M-1 防御（fix round 1）：副本经 add 落「当前活动组」，原 tab 在非活动组时
    // 副本会错组（无法落原 tab 右侧）——防御性拒绝（当前无切组重试路径）
    if (src.workspaceId !== workspaceStore.activeId) return null;
    const tab = this.add(src.source.store, src.source.path, src.source.name, src.source.size);
    if (src.pinned) tab.pinned = true;
    if (src.overrideRenderer !== undefined) tab.overrideRenderer = src.overrideRenderer;
    if (src.overrideLang !== undefined) tab.overrideLang = src.overrideLang; // spec §4.1 读回
    this.list.splice(this.list.indexOf(tab), 1);
    this.list.splice(this.list.indexOf(src) + 1, 0, tab);
    void persist(); // add 已按组尾序落盘；归位后再落一次保序
    return tab;
  }

  /**
   * 组内拖拽重排（F 项）：插入到 toId 之前/之后由 UI 传 before；跨 pinned 区边界拒绝
   * 返回 false——普通 tab 的插入点在 pinned 区内不受理（截断到 pinned 区尾之后的
   * 第一个普通位语义，即仅区尾边界受理），pinned tab 越区尾同理。数学见 tabOrder.reorderIds。
   */
  dragReorder(fromId: string, toId: string, before: boolean): boolean {
    const from = this.list.find((t) => t.id === fromId);
    if (!from) return false;
    const { ids, pinned } = this.groupOrderOf(from.workspaceId);
    const next = reorderIds(ids, fromId, toId, before, pinned);
    if (next === null) return false;
    this.rewriteGroupOrder(from.workspaceId, next);
    void persist();
    return true;
  }

  /**
   * 撤销关闭（F 项，撤销栈消费端）：出栈重建——目标 workspace 仍在 → 落回原组尾；
   * 已删除 → 当前活动组。store 实例优先复用（I-1）：注册表命中或撤销栈捕获的存活
   * 实例（close 摘注册表项后的「关唯一 tab → 撤销」高频路径靠后者拿回内容；worker
   * 型已被终结不在捕获之列）→ 不存活落占位（与 AppShell.restore 的 addPlaceholderTab
   * 同语义：read 即抛错 + unrestorable）。栈空返回 null。快照携带的 pinned 落回后
   * 归位 pinned 区尾（保区不变式）。
   */
  reopenClosed(): Tab | null {
    const snap = closedStack.pop();
    if (snap === null) return null;
    const targetWs = workspaceStore.list.some((w) => w.id === snap.workspaceId)
      ? snap.workspaceId
      : workspaceStore.activeId;
    workspaceStore.setActive(targetWs); // add 按 activeId 归组：先拨组再入列（落回原组尾）
    const originId = originStoreIdOf(snap);
    // I-1：注册表摘除后靠撤销栈捕获的存活实例拿回内容；捕获到占位实例（撤销的是
    // 占位 tab）不复用——占位须重经 addPlaceholder 置 unrestorable（直接复用会丢置位）
    const captured = snap.store?.id.startsWith('placeholder:') ? null : (snap.store ?? null);
    const alive = storeById(originId) ?? captured;
    if (alive !== null) {
      // 来源幂等补挂（removeSource 连带关闭 / 原组被删后落活动组等来源缺口场景）：
      // addSource 按 storeId 去重，已登记为 no-op。形状优先抄其他组同 storeId 的
      // 既有来源（M-3：多根 rootIndex/basePath 的 FNV 指纹不可反解，sourceOf 只能
      // 派生根 0 形态——快照 sources[] 是唯一可信出处）
      const known = workspaceStore.list
        .flatMap((w) => w.sources)
        .find((s) => s.storeId === originId);
      workspaceStore.addSource(targetWs, known ?? sourceOf(alive));
    }
    const tab =
      alive !== null
        ? this.add(alive, snap.path, snap.name, snap.size) // size 随快照（项 3 同源），撤销重建免二次探测
        : this.addPlaceholder(snap);
    tab.scrollTop = snap.scrollTop;
    if (snap.overrideRenderer !== undefined) tab.overrideRenderer = snap.overrideRenderer;
    if (snap.overrideLang !== undefined) tab.overrideLang = snap.overrideLang; // spec §4.1 读回
    if (snap.pinned) {
      tab.pinned = true;
      this.regroupAfterPinFlip(tab, true); // 组尾落位会破 pinned 区不变式：归位区尾
    }
    void persist(); // add 的落盘是组尾/无回填态：此处统一再落最终形态
    return tab;
  }

  /**
   * 占位 tab（reopenClosed 专用，与 AppShell.restore 的 addPlaceholderTab 同语义）：
   * read 即抛错的占位 store——ViewerPane 以错误卡片提示"需重新打开"；文案按快照是否
   * 携带服务端 base 区分（SHELL-14 同款）。
   */
  private addPlaceholder(snap: TabSnapshot): Tab {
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
      id: `placeholder:${originStoreIdOf(snap)}`,
      displayName: () => snap.storeLabel,
      listChildren: async () => [],
      read: async () => {
        throw new Error(message);
      }
    };
    const tab = this.add(store, snap.path, snap.name);
    tab.unrestorable = true;
    return tab;
  }

  activate(id: string): void {
    const target = this.list.find((t) => t.id === id);
    if (!target) return;
    // 激活作用域限目标 tab 所属 workspace：组内唯一活动，他组活动保持记忆
    for (const t of this.tabsOf(target.workspaceId)) t.active = t.id === id;
    void persist();
  }

  /**
   * SSE 变更刷新（M5）：重读并重渲染命中 store+path 的 tab。
   * rev 自增使 ViewerPane 的渲染 effect（依赖 tab 代理）重跑；内容不在会话快照内，无需 persist。
   * 目录 tab（path=''）不在 paths 内：任何 changed 都视为树可能变化，一并自增——
   * AppShell 以目录 tab 的 rev 为 key 重建左栏 FileTree。
   */
  refreshPaths(storeId: string, paths: string[]): void {
    // M-2（T4 评审遗留）：任何变更推送/手动刷新都视为「源数据可能变化」信号——
    // 旧 treeKey 只聚合目录 tab rev，恢复的 remote 源没有目录 tab（重连不自动弹
    // 树）时左栏树不随 SSE 重建；storeRevisions 分桶自增与目录 tab 的「任何 changed
    // 无条件自增」语义对齐，且天然覆盖只有文件 tab 的源（T7 分桶：无关源不重建）
    storeRevisions[storeId] = (storeRevisions[storeId] ?? 0) + 1;
    // 回填队列（残余 A1 + D8 P-G6 统一失效域，域条件见循环内注释）：命中 tab 延迟
    // rev++——先经树面（listChildren 父目录）拉新鲜 size 回填 source.size 再自增，
    // 重渲染恰一轮且按新鲜 size 收口（「只回填不触发内容重读」= 回填先于 rev++，
    // 不产生额外于既有刷新通道的重渲染轮）。失效态（undefined）自 D8 起同入本队列；
    // ≤1MB 已知面维持 e8bbdd6 即时失效语义（见循环内第二分支）。
    const streaming: Tab[] = [];
    // D4 S-F3：SSE 命中按路径身份键比较（NFC+斜杠折叠）——事件路径（服务端规范
    // 拼写）与 tab 路径（入口拼写，旧快照可为变体）不再因拼写差异互不命中
    const changedKeys = new Set(paths.map((p) => pathIdentityKey(storeId, p)));
    for (const t of this.list) {
      if (t.source.storeId !== storeId) continue;
      if (t.source.path !== '' && paths.length > 0 && !changedKeys.has(pathIdentityKey(storeId, t.source.path))) continue;
      // 回填域统一（D8 P-G6，spec 2026-12-22-residuals-closure §6.1）：size ===
      // undefined（≤1MB 失效后的失效态 / 打开时树面无 size 的未知态）与 size >
      // FULL_LIMIT_BYTES（已知大文件流式面）同入回填队列——经父目录 listChildren
      // 拉新鲜 size 回填 source.size 后再 rev++ 恰一次（新鲜 >1MB 走流式窗读、
      // ≤1MB 走 pumpFull 全量读；回填失败/条目无 size 回落即时 rev++，见
      // backfillStreamingSizes）。失效后的 tab 由此重新接通回填通道——修复前旧
      // 条件（`size != null && size > FULL_LIMIT`）使失效域吃掉 size 快照后永久
      // 失去回填与「文件已变更」增长提示（失效态只 rev++、size 恒 undefined，
      // >1MB 分支判定落空，后续每次 changed 都退化为「失效即整件重读」）。
      // size 快照背景（残余 A1 沿革）：FileSource.size 是打开时快照（spec §6.4
      // 已知接缝「SSE 变更只 rev++ 不重 stat」）——泵化前 ≤1MB 全量直读（无 Range）
      // 天然带出增长字节；泵化后读窗按 size 收口（bytes=0-(size-1)），陈旧 size
      // 会把追加内容截在窗外（重读发生、渲染的是旧前缀——SSE 自动刷新名存实亡）。
      // size === null（真正未知，如 URL 来源）不进队列：条件的显式 `!== null`
      // 前置臂（语义 + TS 收窄双职——`size === undefined` 不含 null、数值臂对
      // null 恒 false）→ 落到下方即时 rev++（渲染轮自身走不定态 EOF 收口泵/
      // 全量回退读，增长字节可见），维持既有语义；失效改写守卫同口径 `!= null`
      // （null 不被改写为 undefined——终审修复波补口径沿用）。
      if (
        t.source.path !== '' &&
        t.source.size !== null &&
        (t.source.size === undefined || t.source.size > FULL_LIMIT_BYTES)
      ) {
        streaming.push(t);
        continue;
      }
      t.rev = (t.rev ?? 0) + 1;
      // ≤1MB 已知失效域（e8bbdd6 语义保持，dispatcher FULL_LIMIT 镜像的泵化全量
      // 物化面）：即时 rev++ + copy-on-write 置 undefined——重渲染轮 dispatcher 视
      // size 为未知走不定态泵、hex 对 size-null ctx 走全量回退读，增长字节天然
      // 上屏；下一轮 changed 起该 tab 进上方统一回填队列（D8，不再永久失效）。
      if (t.source.path !== '' && t.source.size != null && t.source.size <= FULL_LIMIT_BYTES) {
        t.source = { ...t.source, size: undefined };
      }
    }
    if (streaming.length > 0) void backfillStreamingSizes(storeId, streaming);
  }

  /** 滚动位置即时写入内存，persist（saveWorkspaces 快照）走 300ms 尾随防抖 */
  persistScroll(id: string, top: number): void {
    const t = this.list.find((x) => x.id === id);
    if (!t) return;
    t.scrollTop = top;
    if (persistTimer !== null) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void persist();
    }, 300);
  }

  /** C 项：手选打开方式。rev++ 复用 SSE 刷新的重渲染通道；persist 落快照。
   * 值未变化（同为空或同 id）时提前返回：重复手选同一方式/重复清除不 rev++、不落盘，
   * 避免无意义的重渲染与会话写盘。 */
  setRendererOverride(tabId: string, rendererId: string | null): void {
    const tab = this.list.find((t) => t.id === tabId);
    if (!tab) return;
    const unchanged =
      rendererId === null
        ? tab.overrideRenderer === undefined
        : tab.overrideRenderer === rendererId;
    if (unchanged) return;
    if (rendererId === null) delete tab.overrideRenderer;
    else tab.overrideRenderer = rendererId;
    tab.rev = (tab.rev ?? 0) + 1;
    // spec E 修 3：切渲染器显式动作 → 门控重建（neutral hook 触发面，不直 import
    // highlightClient——导入环 tabsModel→highlightClient→openFlow→tabsModel 经
    // highlightRecreate 反转）。健康 client 时实现侧门控 no-op（限流器）
    requestHighlightRecreate();
    void persist(); // 与 persistScroll 同款落盘入口（saveWorkspaces 快照）
  }

  /** spec §4.1：手动高亮语言（canonical 名，MetaPanel 语言行 Task 5 接线）。随
   * dispatch.langOverride 注入 code 渲染（opts.lang，有值跳过 detectLanguage）；
   * null 清除回落自动检测。rev++ 复用 SSE 刷新的重渲染通道；persist 落快照。
   * 值未变化（同为空或同名）时提前返回：setRendererOverride 同款防无意义重渲染与写盘。 */
  setHighlightLang(tabId: string, lang: string | null): void {
    const tab = this.list.find((t) => t.id === tabId);
    if (!tab) return;
    const unchanged =
      lang === null
        ? tab.overrideLang === undefined
        : tab.overrideLang === lang;
    if (unchanged) return;
    if (lang === null) delete tab.overrideLang;
    else tab.overrideLang = lang;
    tab.rev = (tab.rev ?? 0) + 1;
    // spec E 修 3：切语言显式动作 → 门控重建（同 setRendererOverride，neutral hook 触发面）
    requestHighlightRecreate();
    void persist(); // 与 setRendererOverride 同款落盘入口（saveWorkspaces 快照）
  }

  /**
   * 活动 tab 纯刷新（rev++ 不 persist）：复用 SSE 刷新的重渲染通道（ViewerPane
   * 渲染 effect 读 rev 自增即重跑）。消费方二：字体/图标变更链（字体系统 spec §2.3
   * Task 2，AppShell chrome 订阅回调注入——非活动 tab 激活时 effect 本就以当次渲染
   * 参数重跑，无需逐个自增）；大纲点击跳转（code-outline Task 3，AppShell 写激活
   * tab pendingLine 后经本通道触发重跑消费——渲染 effect 对 pendingLine 的读取在
   * 异步段不被 track，须显式触发器）。不 persist：rev 与 pendingLine 均不进会话
   * 快照（Tab 运行时字段同款）。本模块为 runes 模块不可 vitest 直测，行为面由
   * fontsReaction.test（触发契约）与 b-fonts e2e（Task 6）覆盖。
   */
  touchActiveTab(): void {
    // 活动工作区作用域（workspacesView.activeId 镜像，ViewerPane 渲染的同一 tab
    // 判定源）：activate 是组内作用域、他组活动保持记忆，全局 find(x => x.active)
    // 在多工作区下会命中非渲染 tab（列表序靠前的他组活动 tab）——rev++ 落空于
    // 隐藏 tab。单工作区行为不变。
    const t = this.tabsOf(workspacesView.activeId).find((x) => x.active);
    if (!t) return;
    t.rev = (t.rev ?? 0) + 1;
  }
}

export const tabStore = new TabCollection();

/** dispatcher FULL_LIMIT（1<<20）镜像（e8bbdd6 同口径）：≤1MB 泵化全量物化面与
 * >1MB 流式面（残余 A1 size 回填域）的收敛分界 */
const FULL_LIMIT_BYTES = 1_048_576;

/**
 * SSE 变更通知注入钩子（残余 A1）：>1MB 流式面回填检出 size 增长时的「文件已变更」
 * 状态条提示。经注入而非直接 import——依赖单向 tabsModel ← serverConnect（本模块
 * 头注释），openFlow façade 注入 showStatusNotice；未注入（纯模型测试形态）静默。
 */
let sseChangedNotice: ((text: string) => void) | null = null;

export function setSseChangedNotice(fn: (text: string) => void): void {
  sseChangedNotice = fn;
}

/**
 * 回填域的树面 size 回填（残余 A1 修复面 + D8 P-G6 统一失效域）：refreshPaths 的
 * 回填队列现含两类 tab——size === undefined（≤1MB 失效后的失效态 / 打开时树面无
 * size 的未知态）与 size > 1MB 已知（流式面）——两类共用本通道：按父目录分组
 * listChildren（同目录多 tab 单次请求），命中条目 size 为有限数且与快照不同 →
 * copy-on-write 回填 source.size（失效态 undefined 对任意有限新鲜 size 恒「不同」，
 * 写回不以旧 size 已知为前提；检出增长再经注入钩子提示「文件已变更」——失效态
 * 首次回填即视为增长，与「该 tab 收到了 changed 事件」的变更语义一致），随后
 * rev++ 触发恰一轮重渲染——新鲜 size >1MB 走流式窗读（BlockStream 尾窗可达追加
 * 字节）、≤1MB 走 pumpFull 全量读，不产生额外于既有刷新通道的重渲染轮。
 * 失败回落（store 缺失/无 listChildren/listChildren 抛错）：放弃回填、即时 rev++
 * ——重渲染语义回落到 e8bbdd6 行为（失效态未知收口 / 已知面快照 size 收口），
 * 不阻塞刷新通道。size 未知（树面条目缺 size）不回填仅 rev++（渲染轮自身按 EOF
 * 收口，增长天然可见）。回填期间的短暂延迟（一次父目录列表 RTT）为该面刷新的
 * 知情代价：换取重渲染一轮到位（反例：先 rev++ 后回填会对同一 SSE 事件渲染两轮、
 * 第二轮整窗重读）。
 */
async function backfillStreamingSizes(storeId: string, tabs: Tab[]): Promise<void> {
  const store = storeById(storeId);
  if (!store || typeof store.listChildren !== 'function') {
    for (const t of tabs) t.rev = (t.rev ?? 0) + 1;
    return;
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- 按父目录分组的函数局部累加器：本次回填内读写即弃，不进任何响应面
  const byDir = new Map<string, Tab[]>();
  for (const t of tabs) {
    const i = t.source.path.lastIndexOf('/');
    const dir = i < 0 ? '' : t.source.path.slice(0, i);
    const group = byDir.get(dir);
    if (group !== undefined) group.push(t);
    else byDir.set(dir, [t]);
  }
  for (const [dir, group] of byDir) {
    let entries: Awaited<ReturnType<TreeStore['listChildren']>>;
    try {
      entries = await store.listChildren(dir);
    } catch {
      for (const t of group) t.rev = (t.rev ?? 0) + 1;
      continue;
    }
    // 循环变量名 tab（原 t）：i18n t() 导入后需在本循环内可用（Task 4 域 A）
    for (const tab of group) {
      // D4 S-F3：树条目对齐按路径身份键（tab 路径可为变体拼写——旧快照/历史入口；
      // 命中只取新鲜 size 回填 source.size，不改写 tab 路径）
      const tabKey = pathIdentityKey(storeId, tab.source.path);
      const fresh = entries.find((e) => pathIdentityKey(storeId, e.path) === tabKey);
      if (
        fresh !== undefined &&
        typeof fresh.size === 'number' &&
        Number.isFinite(fresh.size) &&
        fresh.size !== tab.source.size
      ) {
        const grew = fresh.size > (tab.source.size ?? 0);
        tab.source = { ...tab.source, size: fresh.size };
        if (grew) sseChangedNotice?.(t('tabs.model.sseChanged', { name: tab.source.name }));
      }
      tab.rev = (tab.rev ?? 0) + 1;
    }
  }
}

/**
 * 撤销关闭栈（F 项 T1，模块级）：容量 CLOSED_STACK_MAX 的 LIFO，元素为关闭瞬间的
 * 会话快照 + 所属 workspace（tabOrder.ClosedStack 纯结构，tabActions.test.ts 直测）。
 * 所有 close 路径统一 pushClosed；reopenClosed 出栈消费。会话级内存态：不持久化
 * （重启后撤销历史清空）。
 */
const closedStack = new ClosedStack<ClosedTabEntry>(CLOSED_STACK_MAX);

/**
 * 活动 store 实例注册表：storeId → TreeStore（会话内尚有 tab 持有的实例）。
 * workspace.sources 只存 storeId/元数据（可持久化）；文件树/面板需要活实例时经
 * storeById 解析（AppShell.restore 也据它判断来源是否已重建）。
 * 刻意用普通 Map 而非 $state：避免 $state 深代理包裹 store 实例引入的代理身份
 * 问题（releaseStoreIfLast 等按对象身份比较）。响应式经 registryVersion 版本
 * 计数器承载——旧设计假设「list 变化是注册表变化的超集信号」在 restore 重连
 * （registerStore 注册时无任何 list 变化）与 close→recreate 窗口下不成立，
 * 读侧漏更新曾致恢复后左栏树恒空（CMP-04 实测）：读 registryVersion.n 建立
 * 依赖，注册表任何增删必然触发消费者重算。
 */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- 见上方 doc：注册表刻意保持普通 Map，响应面由 registryVersion 版本计数显式承载（CMP-04）；换 SvelteMap 须连带重构全部消费点且仅 e2e 可验
const activeStores = new Map<string, TreeStore>();

/** 注册表版本计数（随 activeStores 增删自增）：消费侧读它建立响应式依赖。 */
export const registryVersion = $state({ n: 0 });

/**
 * 活动 store 数据版本信号（M-2，T4 评审遗留；T7 分桶化）：TabCollection.refreshPaths
 * 按调用 storeId 分桶自增（SSE changed / 手动刷新 ↻）。AppShell treeKey 聚合
 * 「当前 workspace 全部源的版本」——单值全局 token（T5 形态）会使无关 workspace 的
 * 帧也重建当前树并丢 TreeNodeRow 展开态（严格超集语义的代价）；按 storeId 分桶后
 * 只有所涉源的变更才重建树。$state 对象承载的原因同 TabCollection（模块级可重赋值
 * 导出不受 Svelte 5 支持）。
 */
export const storeRevisions = $state<Record<string, number>>({});

/** storeId → 活动实例；无 tab 持有（未打开/已全部关闭）返回 null。 */
export function storeById(storeId: string): TreeStore | null {
  return activeStores.get(storeId) ?? null;
}

/**
 * 显式注册 store 实例（AppShell.restore 重连通道专用）：重连创建的 store 此前
 * 依赖「其 tab 的 addTab」间接入册——注册与 tab 重建分处两步，窗口内 sources
 * derived（storeById 门）看不到存活实例；source 快照只有目录 tab（恢复循环跳过
 * 目录 tab 不重建）时该窗口成为永久态。重连成功即入册，注册表恒指向存活实例。
 */
export function registerStore(store: TreeStore): void {
  activeStores.set(store.id, store);
  registryVersion.n++;
}

/**
 * 注册表摘除（FE-1 收敛 close 与挂载迁移 applyMountRootIndexMigrations 旧 id
 * 清理的同语义写点）：该 storeId 已无任何 tab 持有时删除注册项并自增版本计数。
 * 迁移路径的持有者已全部换挂新 id，条件恒真——两处行为等价收敛。
 */
export function unregisterStore(storeId: string): void {
  if (!tabStore.list.some((t) => t.source.storeId === storeId)) {
    activeStores.delete(storeId);
    registryVersion.n++;
  }
}

/**
 * workspaceStore 的 runes 镜像（workspaceStore 是普通发布订阅模块，Svelte 不可
 * 追踪）：模块级订阅先于任何组件挂载与 AppShell.restore 的 replaceAll，通知不丢；
 * UI 层（文件树/面板/T5 切换器/T6 TabBar 过滤）读本镜像建立响应式。
 */
export const workspacesView = $state<{ list: Workspace[]; activeId: string }>({
  list: [...workspaceStore.list],
  activeId: workspaceStore.activeId
});
workspaceStore.onWorkspacesChanged((s) => {
  workspacesView.list = [...s.list]; // listener 的 ReadonlyArray 拷成可变（与上方初始化同形）
  workspacesView.activeId = s.activeId;
});

export function addTab(store: TreeStore, path: string, name: string, size?: number | null): Tab {
  return tabStore.add(store, path, name, size);
}

export function closeTab(id: string): void {
  tabStore.close(id);
}

/**
 * 撤销关闭入栈（F 项）：快照级元素（TabSnapshot + workspaceId）。所有 close 路径
 * （单关/批量 closeOthers·closeRight/面板）统一经 TabCollection.close 调用本函数。
 */
export function pushClosed(entry: ClosedTabEntry): void {
  closedStack.push(entry);
}

/** 撤销关闭（F 项）：出栈重建——原组在落回原组尾，原组已删落当前活动组；栈空返回 null。 */
export function reopenClosed(): Tab | null {
  return tabStore.reopenClosed();
}

/**
 * 撤销栈深度（TabContextMenu「重新打开已关闭标签」置灰判定用）：调用时查询而非
 * 响应式——菜单每次打开时重新组装 actions（TabBar ctxActions $derived 随菜单开合
 * 重算），届时读一次即拿到最新栈深，无需为浅灰态建响应式通道（会话态、刷新即清）。
 */
export function closedStackSize(): number {
  return closedStack.size;
}

export function activateTab(id: string): void {
  tabStore.activate(id);
}

export async function persistScroll(id: string, top: number): Promise<void> {
  tabStore.persistScroll(id, top);
}

/**
 * 以会话快照的最大 tab id 为基推进 seq（终审 M7：占位 tab 防线）。
 * 恢复的占位 tab 保留快照旧 id（如 t5），seq 若从 0 重新计数，新 tab 的 t1/t2
 * 会与占位 id 撞车（activate/close 按 id 找首个匹配即错乱）。AppShell.restore
 * 在恢复循环前调用；id 解析（tabSeqOf/maxTabSeqOf）在 stores/session 可单测。
 * 快照 v2 兼容：workspace 快照从各 workspace.tabs 取最大序号。
 */
export function seedSeqFromSnapshots(snaps: ReadonlyArray<TabSnapshot> | WorkspacesSnapshot): void {
  const ids =
    'workspaces' in snaps
      ? snaps.workspaces.flatMap((w) => w.tabs.map((t) => t.id))
      : snaps.map((s) => s.id);
  seq = Math.max(seq, maxTabSeqOf(ids));
}

/**
 * TreeStore → workspace 来源登记项（kind 由 storeId 前缀推导；storeBase 仅 remote 有）。
 * rootIndex/basePath 不在此派生：storeId 中 basePath 段是 32 位 FNV 指纹不可反解
 * （T3 评审约束），运行期经本函数登记的来源只有根 0/无 basePath 形态；多根远端
 * 来源由 T5 的 openRemoteSource 显式携带 rootIndex/basePath 构造后调 addSource。
 */
function sourceOf(store: TreeStore): WorkspaceSource {
  const base = getRemoteBase(store.id);
  return {
    kind: sourceKindOf(store.id),
    storeId: store.id,
    storeLabel: store.displayName(),
    ...(base !== undefined ? { storeBase: base } : {})
  };
}

/**
 * 目录 tab 显示名（台账 3-20）：挂载来源映射优先（displayLabelForStore——proxy
 * 按 registeredRootIndex、direct 按记录 id 命中挂载 label），未命中回落 store
 * displayName（remoteSourceLabel 冻结形态，即 hash 输入）。挂载 label 只入展示
 * 面，不回写 storeLabel/source 快照——storeLabel 参与 storeId hash，回写会为同
 * 一来源造出第二个 storeId（终审 I-2 同因）；hash 输入与 storeId 生成零改动。
 */
function dirTabNameOf(store: TreeStore): string {
  return displayLabelForStore(store.id, { storeBase: getRemoteBase(store.id) }) ?? store.displayName();
}

/** 目录来源以一个"目录 tab"表达：path=''，ViewerPane 显示引导提示，文件树渲染在左栏。
 * 多根工作区（T4）：来源先登记进当前 workspace（workspace.sources 是文件树/
 * QuickOpen/全局搜索的数据锚，addSource 按 storeId 组内去重）；目录 tab 跨 workspace
 * 全局去重（T3 遗留裁决）：同 storeId 已有目录 tab 则激活之并切换到其所在 workspace
 * ——用户点树/连接里一个已打开的目录 = 回到它，不重复建。
 * T5：source 可显式传入（openRemoteSource 携带 rootIndex/basePath——sourceOf 派生
 * 不出多根字段，storeId 的 basePath 段是 32 位 FNV 指纹不可反解）；缺省走 sourceOf。
 * 去重命中切换 workspace 后对目标组补登记：addSource 按 storeId 去重，目标组已有
 * （含完整多根字段）为 no-op，缺了才补——不会丢 rootIndex/basePath。 */
export function addDirStoreTab(store: TreeStore, source: WorkspaceSource = sourceOf(store)): void {
  const existing = tabStore.list.find((t) => t.source.path === '' && t.source.storeId === store.id);
  if (existing) {
    if (existing.workspaceId !== workspaceStore.activeId) {
      workspaceStore.setActive(existing.workspaceId);
    }
    tabStore.activate(existing.id);
    workspaceStore.addSource(workspaceStore.activeId, source);
    return;
  }
  workspaceStore.addSource(workspaceStore.activeId, source);
  addTab(store, '', dirTabNameOf(store));
}

/**
 * restore 通道的目录 tab（passive）：目标组显式传参（配合恢复循环的逐组
 * setActive 归属）、不激活不切换；跨组去重命中（多 workspace 共享同一来源）
 * 只跳过——恢复期切换活动组会让后续 addTab 串组。来源登记与运行时通道同款
 * （addSource 组内去重，replaceAll 已登记的来源为 no-op）。
 * opts.pinned（M-5）：快照目录条目的 pinned 读回——目录条目不进文件 tab 循环，
 * pinned 须在来源重建时一并传入；直接置位与文件 tab 读回同款（快照序 pinned
 * 靠左不变式由 add 顺序保持）。
 */
export function addDirTabForRestore(
  wsId: string,
  store: TreeStore,
  opts?: { pinned?: boolean }
): void {
  if (tabStore.list.some((t) => t.source.path === '' && t.source.storeId === store.id)) return;
  workspaceStore.addSource(wsId, sourceOf(store));
  // 目录 tab 命名与运行期 addDirStoreTab 同走显示名映射（台账 3-20：来源列表 +
  // tab 标题两处统一——恢复的挂载 tab 与新鲜打开同名，不露「根N」形态差异）
  const tab = addTab(store, '', dirTabNameOf(store));
  if (opts?.pinned === true) tab.pinned = true;
}
