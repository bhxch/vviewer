/**
 * sourceErrors.svelte.ts — 树错误留痕状态域（常驻错误面 spec §7.3.2 / plan Task 10；
 * M31 复合键改造 plan Task 16——L8 树节点错误面 Task 18 的载体前置）。
 *
 * 职责：按「storeId + 路径」记录树域失败的常驻留痕。两级形态：
 * · **源级**（path 空串）：来源级清单加载失败——树源行徽标 + 源行内详情块消费
 *   （FileTree.svelte）。此前树源加载失败只有一次性状态栏提示（FileTree.svelte 的
 *   showStatusNotice），4s 后即逝——红线 I「绝不静默截断」没有常驻承载
 *   （spec §2.1 目标 2）。
 * · **节点级**（path 恒非空 = TreeNode.path 原形）：单节点加载失败留痕——TreeNodeRow
 *   树节点行徽标 + 行内详情块消费（L8 Task 18 接线）。
 *
 * 键形态（M31）：`${storeId}\u0000${path}`——\u0000（NUL）分隔符防歧义：源级 path
 * 恒为空串、节点 path 恒非空（core 各 store 的 TreeNode.path 同形：相对 store 根、
 * '/' 分隔，根子节点即裸名），且 storeId（运行时生成标识符）与文件路径都
 * 不可能含 NUL → 拼接唯一可逆，源级与节点级永不碰撞。改造前键 = 裸 storeId，
 * 节点级留痕无处安放——同源「源级失败」与「节点失败」会互相覆盖。
 *
 * 三条实现约束（spec §7.3.2）：
 * 1. **只有 message 是字符串**——结构化诊断不在本轮（spec §2.2 非目标 / 遗留 L6）；
 *    截断类错误的 message 本身含「清单截断，无法继续拉取」等字样，用户在详情里能读到。
 * 2. **$state 模块导出只能改属性、不能重新赋值** → setSourceError/setNodeError 走
 *    属性级写（sourceErrors[key] = {…}），clear 走 delete（不换新对象）。
 * 3. **清除策略钉死**（否则陈旧徽标无人负责清）：见下方「清除契约」。
 *
 * 清除契约（spec §7.3.2 约束 3 + plan Task 10 钉死；M31 扩节点级）：
 * · **「effect 重跑」是清除的唯一入口**。源的 $effect（FileTree.svelte）每次重跑：
 *   成功 → clearSourceError(storeId)；失败 → setSourceError(storeId, label, message)。
 *   $effect 的 cleanup 若因竞态提前返回，**不得**写 error（只有真正 reject 才写）。
 *   节点级同理（L8 Task 18 已接线：TreeNodeRow 子目录 list 成功 clearNodeError /
 *   失败 setNodeError；节点行 catch 无竞态守卫必要——toggle 用户触发、留痕域为
 *   模块级 $state，卸载后写入亦安全）。
 * · 源被移除（roots 变化）→ FileTree 源 effect 经 clearSourceErrorsNotIn(在场集) 按
 *   storeId 前缀清：该源的全部留痕（源级 + 节点级）同清，不区分键的 path 段。
 * · 本模块**不带定时器、不做自动过期**：留痕要么被下一次 effect 重跑的成功清除，
 *   要么被源移除清除——没有第三条「自己消失」的通道。
 *
 * 三条「effect 重跑」通道（plan Task 10 钉死；源自身 500→200 **不会**让加载 effect
 * 重跑——其依赖只有 sources 与 excludedPatterns，故「恢复后徽标消失」必须走下列
 * 通道之一）：
 * 1. **treeKey 变化 → 整树重建**（首选，已验证）：AppShell.svelte 的 treeKey
 *    公式（源数量 | 各源 storeRevisions | 排除规则）→ `{#key treeKey}` 重建
 *    FileTree → effect 重跑。storeRevisions 的递增入口是 tabStore.refreshPaths
 *    （tabsModel.svelte.ts），由标签栏菜单「刷新当前文件」（TabBarMenu.svelte →
 *    manualRefresh）调用。
 * 2. **排除规则变化**：settings.excludedPatterns 变 → treeKey 变 → 整树重建。
 * 3. **源集合变化**：源增删 → sources.length 变 → treeKey 变 → 整树重建。
 *
 * 位置口径：状态载体放 apps/web 层，**不进 core**——core 的 TreeStore 接口
 * （packages/vviewer-core/src/types.ts）只有 id / displayName() / listChildren /
 * read / rangeCapable? / close?，无 per-source tree state store（spec §7.3.2）。
 *
 * vitest 直测形态（M31 起，sourceErrors.test.ts）：.svelte.ts 的 $state 在根 vitest
 * （无 svelte 插件）不可编译求值——测试以 globalThis.$state 恒等桩 + 动态导入承接
 * （模块体只做属性级写与 delete，恒等桩下语义与深层代理一致；响应性面仍归 e2e
 * TSE-01~04）。
 */

/** 复合键分隔符（NUL）：见文件头「键形态」——防歧义三前提（源级空串 / 节点 / 前缀 /
 * storeId 与路径均不含 NUL）在此锚定。 */
const KEY_SEP = '\u0000';

/** storeId + path → 复合键（源级 path 传空串）。 */
function errorKey(storeId: string, path: string): string {
  return `${storeId}${KEY_SEP}${path}`;
}

/** 复合键 → storeId 前缀（前缀清理的在场判据）。键均由 errorKey 产出、必含分隔符；
 * 万一缺分隔符（不可能形态）indexOf 得 -1 → slice(0,-1) 丢尾字符，宁可错清不可
 * 错留——留痕域是陈旧徽标唯一的藏身处，清理方向永远从严。 */
function storeIdOfKey(key: string): string {
  return key.slice(0, key.indexOf(KEY_SEP));
}

/** 树域错误留痕（一条 = 源级或节点级的一次失败事件） */
export interface SourceError {
  /** 来源 store 实例 id（TreeStore.id）——复合键的前段 */
  storeId: string;
  /** 失败节点路径：源级恒为空串；节点级 = TreeNode.path 原形（相对 store 根，恒非空） */
  path: string;
  /** 行显示名（源级 = 来源显示名；节点级 = 节点行 label）——详情文案与徽标
   *  aria-label 的取值 */
  label: string;
  /** 拍平后的错误文案（现状形态：抛错处即字符串；结构化诊断不在本轮） */
  message: string;
  /** 事件时刻（毫秒时间戳）——非格式化面，不走 i18n/format.ts */
  at: number;
}

/**
 * 复合键 → 树域错误留痕。$state 深层代理：属性级写（sourceErrors[key] = {…}）与
 * delete 均触发响应式更新（模块导出不可重新赋值，见文件头约束 2）。不导出裸键读
 * ——消费面一律走 sourceErrorOf / nodeErrorOf（键编码不出模块）。
 */
export const sourceErrors = $state<Record<string, SourceError>>({});

/**
 * 记一次来源级失败（覆盖同源旧留痕，at 取本次事件时刻；仅真正 reject 时调用）。
 * label 是树源行显示名——错误文案与徽标 aria-label 都从留痕取值，不二次拼装。
 * 签名与 M31 前一致（内部从裸键改复合键，调用面无感）。
 */
export function setSourceError(storeId: string, label: string, message: string): void {
  sourceErrors[errorKey(storeId, '')] = { storeId, path: '', label, message, at: Date.now() };
}

/**
 * 清掉某来源的源级留痕（effect 重跑成功 / 源被移除时调用；该键不在场则无操作）。
 * 用 delete 而非置空对象——徽标以「键是否存在」为判据，留空壳会让徽标常驻。
 */
export function clearSourceError(storeId: string): void {
  delete sourceErrors[errorKey(storeId, '')];
}

/**
 * 记一次节点级失败（TreeNodeRow 加载 reject 时留痕——L8 Task 18 接线；覆盖同节点
 * 旧留痕，at 取本次事件时刻）。path = TreeNode.path 原形（相对 store 根，恒非空）。
 */
export function setNodeError(storeId: string, path: string, label: string, message: string): void {
  sourceErrors[errorKey(storeId, path)] = { storeId, path, label, message, at: Date.now() };
}

/** 清掉某节点的留痕（节点加载成功 / 源移除前缀清兜底；不在场则无操作）。 */
export function clearNodeError(storeId: string, path: string): void {
  delete sourceErrors[errorKey(storeId, path)];
}

/** 源级判据：读某来源的源级留痕（徽标/详情渲染的键判据；无留痕返回 undefined）。 */
export function sourceErrorOf(storeId: string): SourceError | undefined {
  return sourceErrors[errorKey(storeId, '')];
}

/** 节点级判据：读某来源某节点的留痕（Task 18 节点行徽标消费；无留痕 undefined）。 */
export function nodeErrorOf(storeId: string, path: string): SourceError | undefined {
  return sourceErrors[errorKey(storeId, path)];
}

/**
 * 按 storeId 前缀清不在场来源的全部留痕（源级 + 节点级同清）——FileTree 源 effect
 * 的清理通道（M31 前是「Object.keys 逐个比对裸 storeId」；复合键后逐键拆前段判
 * 在场，调用面以 untrack 包裹本函数：遍历读键不建响应式依赖，见文件头清除契约）。
 * 本模块无定时器/自动过期，此函数是「源移除」唯一清除入口。
 */
export function clearSourceErrorsNotIn(present: ReadonlySet<string>): void {
  for (const key of Object.keys(sourceErrors)) {
    if (!present.has(storeIdOfKey(key))) delete sourceErrors[key];
  }
}

// ---------------------------------------------------------------------------
// 重试跟随信号（C5 候选 5，2026-11-29）：源级详情「重试失败 → 详情自动重开显
// 新留痕 message」的兴趣信号。重试钮只存在于详情块内（FileTree retrySource），
// 点击重试即「用户正关注该源最新结果」的证据——失败落地时详情应自动跟随新留痕
// 重开（显式关闭过的也一样：裁决即「跟随最新失败」）。
//
// 为什么活在模块域：重试走 refreshPaths → storeRevisions 自增 → treeKey 变 →
// {#key treeKey} 整树重建（AppShell.svelte:1586）→ FileTree 销毁重建，局部
// detailOpen 在新实例重置为空——「重试时详情开着」这一事实过不了重建，只有
// 模块态能跨实例携带（留痕域本身跨重建存活正是同款先例）。新实例的源加载
// effect 失败分支消费信号 → 写**本实例局部** detailOpen = 新留痕 at → 详情
// 自动重开；isDetailOpen 的「记留痕时刻」判据零改动。
//
// 非响应式（纯 Set）：无模板消费；effect 内读点在 promise 回调（异步、非跟踪
// 时机），不建响应式依赖。生命周期三口：retrySource 置位；effect 成功分支弃位
// （信号残留会让后续无关失败——如排除规则变化重跑——凭空自开，原「记时刻」
// 设计明确防过的形态）；源移除随在场清理剪除（直连挂载 id 是目标指纹——
// s3DirectStoreId「凭据轮换/改名不换 id」——同挂载重开 id 复活，陈旧信号必须
// 随移除剪掉）。菜单「刷新当前文件」同 refreshPaths 通道但无信号 → 失败维持
// 关闭（TSE-04 既有语义不变）。
// ---------------------------------------------------------------------------

/** storeId → 待消费的重试跟随信号（见上方块注）。 */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- 信号刻意非响应：无模板消费，effect 内读点全在 promise 回调（异步、非跟踪时机）不建依赖；响应面由「消费即写局部 detailOpen」显式承载（tabsModel 注册表普通 Map 同型裁决——换 SvelteSet 无语义收益，反引诱 effect 体直读建依赖）
const retryFollow = new Set<string>();

/** 记一次源级重试跟随信号（FileTree retrySource 调用；重复置位幂等）。 */
export function markRetryFollow(storeId: string): void {
  retryFollow.add(storeId);
}

/** 消费一次跟随信号（effect 失败分支调用）：真 = 该源详情应跟随新留痕自动重开。
 *  一次性语义——读即清，防信号跨失败轮次残留。 */
export function consumeRetryFollow(storeId: string): boolean {
  return retryFollow.delete(storeId);
}

/** 弃掉跟随信号（effect 成功分支调用：重试已成功，无「跟随」可言；不在场则无操作）。 */
export function discardRetryFollow(storeId: string): void {
  retryFollow.delete(storeId);
}

/** 剪不在场源的跟随信号（源移除兜底，与 clearSourceErrorsNotIn 同一 untrack 内
 *  调用——理由见上方块注「生命周期三口」末口）。 */
export function clearRetryFollowNotIn(present: ReadonlySet<string>): void {
  for (const id of retryFollow) {
    if (!present.has(id)) retryFollow.delete(id);
  }
}
