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
