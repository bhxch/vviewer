// catalogs/zh-CN/tree.ts — tree 域目录（Task 5 域 B：文件树源行 FileTree +
// 递归行 TreeNodeRow——源级折叠/移除入口、源移除 confirm、目录加载失败状态栏
// 提示）。zh 值与被移除字面量逐字节等价（D7；Task 2 aria 终值基线：源行
// role=treeitem + aria-expanded 上行，行内钮 aria-label「折叠/展开 {label}」
// 「移除来源 {label}」沿旧）。域目录契约（Interfaces 钉死）：key 三段
// `{域}.{模块}.{语义}`，satisfies 锁首段。
export const domain = 'tree' as const;

export const messages = {
  // —— FileTree 源行（tree.src.*）——
  'tree.src.loadFailed': '来源 {label} 加载失败：{message}',
  'tree.src.removeConfirm': '将关闭该来源下全部 tab，并从当前工作区移除来源「{name}」，确定？',
  'tree.src.toggleAria': '折叠/展开 {label}',
  'tree.src.removeAria': '移除来源 {label}',
  'tree.src.removeTitle': '移除该来源（将关闭该来源下全部 tab）',
  // —— 源级错误留痕：徽标 + 行内详情块（常驻错误面 spec §7.3.6）——
  // 徽标可见内容是字面量「!」（aria-hidden），不随 locale 变 → 不走目录；
  // aria-label 走目录（含源名，读屏可达）
  'tree.src.badgeFailedAria': '来源 {label} 加载失败，点击查看详情',
  'tree.src.detailCopy': '复制详情',
  'tree.src.detailCopied': '已复制',
  'tree.src.detailCopyFailed': '复制失败',
  // 重试钮（L3 详情块 actions 段）：与核心错误卡「重试」同文案同动作，但归属
  // tree 域（文案键落其组件所属域；域内自持键，不跨域共用——§3.1 先例口径）
  'tree.src.retry': '重试',

  // —— TreeNodeRow 递归行（tree.node.*，BUG-24 状态栏提示通道）——
  'tree.node.loadFailed': '目录 {name} 加载失败：{message}',
  // 节点级错误徽标（L8 Task 18，源级 tree.src.badgeFailedAria 对称键）：徽标可见
  // 内容是字面量「!」（aria-hidden）不随 locale 变 → 不走目录；aria-label 走目录
  //（含节点名，读屏可达）。详情块复制钮复用 tree.src.detail 系键（同值同动作
  // 跨组件复用同键，frontend-conventions §3.1 先例口径），不另立对称键
  'tree.node.badgeFailedAria': '目录 {name} 加载失败，点击查看详情'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
