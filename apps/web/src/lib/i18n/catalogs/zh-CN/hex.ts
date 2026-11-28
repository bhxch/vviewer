// catalogs/zh-CN/hex.ts — hex 域目录（L1 族③，closure Task 9：hex 渲染面板 UI 文案
// ——工具条输入控件 placeholder/aria-label/按钮 + 搜索/跳转状态行 + 结构树状态行）。
// 包内形态：vviewer-render-binary 零 i18n 依赖，包内英文缺省 + setHexUiTexts 单缝
// （22 键聚一份 HexUiTexts 记录，getter 读取时刻求值）——装配时经 viewer.ts 注入
// getter。zh 值与被替换的包内中文字面量**逐字节等价**（frontend-conventions §3.2）
// → zh locale 渲染输出零变化，既有 e2e 中文锚不翻。
//
// 拼串拆分纪律：带括号插值的拼串拆「骨架键（{占位符}）+ 变量 params + 后缀键直拼」
// ——hitIndexed/hitTotal + truncatedSuffix、rootStatus + structTruncatedSuffix。
export const domain = 'hex' as const;

export const messages = {
  // —— 工具条（hex.toolbar.*：跳转/搜索输入控件与按钮）——
  'hex.toolbar.gotoPlaceholder': '跳转 (0x10 或 16)',
  'hex.toolbar.gotoAria': '跳转到偏移',
  'hex.toolbar.searchPlaceholder': '搜索 (hex 或文本)',
  'hex.toolbar.searchAria': '搜索（hex 字节或文本）',
  'hex.toolbar.caseToggleAria': '区分大小写（仅文本搜索）',
  'hex.toolbar.prevHitAria': '上一处命中',
  'hex.toolbar.nextHitAria': '下一处命中',
  'hex.toolbar.cancel': '取消',
  'hex.toolbar.windowReadFailed': '窗口读取失败',

  // —— 搜索/跳转状态行（hex.status.*）——
  'hex.status.jumpedToEnd': '已跳至文件尾',
  'hex.status.noHits': '无命中',
  'hex.status.hitIndexed': '{index}/{total} 处命中',
  'hex.status.hitTotal': '{total} 处命中',
  'hex.status.truncatedSuffix': '（截断）',
  'hex.status.searchReadFailed': '搜索数据读取失败',
  'hex.status.evenDigitsRequired': 'hex 位数须为偶数',
  'hex.status.cancelled': '已取消',

  // —— 结构树状态行（hex.struct.*）——
  'hex.struct.summary': '结构',
  'hex.struct.truncatedSuffix': '（解析超时，结构不完整）',
  'hex.struct.rootStatus': '{size} · {name}',
  'hex.struct.unknownBinary': '{size} · 未知二进制',
  'hex.struct.parseFailed': '{size} · 结构解析失败'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
