// catalogs/en/hex.ts — hex 域 en 目录（L1 族③，closure Task 9；D15：全量覆盖，
// 占位符与 zh 一致）。hex 渲染面板 UI 文案：包内英文缺省 + setHexUiTexts 单缝——
// 本域给出 en 侧渲染值（与包内缺省英文同文；zh 侧逐字节等价于被替换的中文字面量）。
export const domain = 'hex' as const;

export const messages = {
  // —— 工具条（hex.toolbar.*）——
  'hex.toolbar.gotoPlaceholder': 'Go to (0x10 or 16)',
  'hex.toolbar.gotoAria': 'Go to offset',
  'hex.toolbar.searchPlaceholder': 'Search (hex or text)',
  'hex.toolbar.searchAria': 'Search (hex bytes or text)',
  'hex.toolbar.caseToggleAria': 'Match case (text search only)',
  'hex.toolbar.prevHitAria': 'Previous match',
  'hex.toolbar.nextHitAria': 'Next match',
  'hex.toolbar.cancel': 'Cancel',
  'hex.toolbar.windowReadFailed': 'Window read failed',

  // —— 搜索/跳转状态行（hex.status.*）——
  'hex.status.jumpedToEnd': 'Jumped to end of file',
  'hex.status.noHits': 'No matches',
  'hex.status.hitIndexed': '{index}/{total} hits',
  'hex.status.hitTotal': '{total} hits',
  'hex.status.truncatedSuffix': ' (truncated)',
  'hex.status.searchReadFailed': 'Search data read failed',
  'hex.status.evenDigitsRequired': 'Hex digit count must be even',
  'hex.status.cancelled': 'Cancelled',

  // —— 结构树状态行（hex.struct.*）——
  'hex.struct.summary': 'Structure',
  'hex.struct.truncatedSuffix': ' (parse timed out, structure incomplete)',
  'hex.struct.rootStatus': '{size} · {name}',
  'hex.struct.unknownBinary': '{size} · Unknown binary',
  'hex.struct.parseFailed': '{size} · Structure parse failed'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
