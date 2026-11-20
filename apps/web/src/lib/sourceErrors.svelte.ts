/**
 * sourceErrors.svelte.ts — 源级错误留痕状态域（常驻错误面 spec §7.3.2 / plan Task 10）。
 *
 * 职责：按 storeId 记录「来源级清单加载失败」的常驻留痕（树源行徽标 + 源行内详情块
 * 消费）。此前树源加载失败只有一次性状态栏提示（FileTree.svelte:47 的
 * showStatusNotice），4s 后即逝——红线 I「绝不静默截断」没有常驻承载
 * （spec §2.1 目标 2）。
 *
 * 三条实现约束（spec §7.3.2）：
 * 1. **只有 message 是字符串**——结构化诊断不在本轮（spec §2.2 非目标 / 遗留 L6）；
 *    截断类错误的 message 本身含「清单截断，无法继续拉取」等字样，用户在详情里能读到。
 * 2. **$state 模块导出只能改属性、不能重新赋值** → setSourceError 走属性级写
 *    （sourceErrors[storeId] = {…}），clearSourceError 走 delete（不换新对象）。
 * 3. **清除策略钉死**（否则陈旧徽标无人负责清）：见下方「清除契约」。
 *
 * 清除契约（spec §7.3.2 约束 3 + plan Task 10 钉死）：
 * · **「effect 重跑」是清除的唯一入口**。源的 $effect（FileTree.svelte:31-57）每次
 *   重跑：成功 → clearSourceError(storeId)；失败 → setSourceError(storeId, label, message)。
 *   $effect 的 cleanup 若因竞态提前返回，**不得**写 error（只有真正 reject 才写）。
 * · 源被移除（roots 变化）→ 由同一个 effect 遍历在场 storeId，把不在场的清掉
 *   （消费侧形态：Object.keys(sourceErrors) 逐个比对在场集合 → clearSourceError）。
 * · 本模块**不带定时器、不做自动过期**：留痕要么被下一次 effect 重跑的成功清除，
 *   要么被源移除清除——没有第三条「自己消失」的通道。
 *
 * 三条「effect 重跑」通道（plan Task 10 钉死；源自身 500→200 **不会**让加载 effect
 * 重跑——其依赖只有 sources 与 excludedPatterns，故「恢复后徽标消失」必须走下列
 * 通道之一）：
 * 1. **treeKey 变化 → 整树重建**（首选，已验证）：AppShell.svelte:888-890 的 treeKey
 *    公式（源数量 | 各源 storeRevisions | 排除规则）→ `{#key treeKey}`（:1567）重建
 *    FileTree → effect 重跑。storeRevisions 的递增入口是 tabStore.refreshPaths
 *    （tabsModel.svelte.ts:435-440），由标签栏菜单「刷新当前文件」
 *    （TabBarMenu.svelte:341-351 → manualRefresh :224）调用。
 * 2. **排除规则变化**：settings.excludedPatterns 变 → treeKey 变 → 整树重建。
 * 3. **源集合变化**：源增删 → sources.length 变 → treeKey 变 → 整树重建。
 *
 * 位置口径：状态载体放 apps/web 层，**不进 core**——core 的 TreeStore 接口
 * （packages/vviewer-core/src/types.ts:39-65）只有 id / displayName() / listChildren /
 * read / rangeCapable? / close?，无 per-source tree state store（spec §7.3.2）。
 *
 * 不进 vitest 直测：.svelte.ts 后缀（根 vitest 无 svelte 插件，runes 语法无法求值；
 * vitest include 只收 *.test.ts，本文件不在其中）。行为验证落在 e2e
 * （源级错误留痕域 TSE-01..05）。
 */

/** 源级错误留痕（一条 = 一个来源的一次失败事件） */
export interface SourceError {
  /** 来源 store 实例 id（TreeStore.id）——状态域的键 */
  storeId: string;
  /** 来源显示名（树源行 label）——详情文案与徽标 aria-label 的取值 */
  label: string;
  /** 拍平后的错误文案（现状形态：抛错处即字符串；结构化诊断不在本轮） */
  message: string;
  /** 事件时刻（毫秒时间戳）——非格式化面，不走 i18n/format.ts */
  at: number;
}

/**
 * storeId → 源级错误留痕。$state 深层代理：属性级写（sourceErrors[id] = {…}）与
 * delete 均触发响应式更新（模块导出不可重新赋值，见文件头约束 2）。
 */
export const sourceErrors = $state<Record<string, SourceError>>({});

/**
 * 记一次来源级失败（覆盖同源旧留痕，at 取本次事件时刻；仅真正 reject 时调用）。
 * label 是树源行显示名——错误文案与徽标 aria-label 都从留痕取值，不二次拼装。
 */
export function setSourceError(storeId: string, label: string, message: string): void {
  sourceErrors[storeId] = { storeId, label, message, at: Date.now() };
}

/**
 * 清掉某来源的留痕（effect 重跑成功 / 源被移除时调用；该键不在场则无操作）。
 * 用 delete 而非置空对象——徽标以「键是否存在」为判据，留空壳会让徽标常驻。
 */
export function clearSourceError(storeId: string): void {
  delete sourceErrors[storeId];
}
