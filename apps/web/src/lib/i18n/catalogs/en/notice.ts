// catalogs/en/notice.ts — notice 域 en 目录（D15：全量覆盖，插值占位符与 zh 一致，
// 聚合机检锁键集/占位符逐 key 相等）。词汇表（Global Constraints）：打开 Open/
// 文件夹 Folder/标签页 Tab/关闭 Close。
export const domain = 'notice' as const;

export const messages = {
  // —— 打开通道状态提示（notice.openflow.*：openFlow.svelte.ts）——
  'notice.openflow.pickCanceled': 'Folder selection canceled',
  'notice.openflow.noSavedGrant': 'No saved folder grant',
  'notice.openflow.grantExpired': 'Folder grant has expired, please select again',
  'notice.openflow.emptyFolder': 'The selected folder is empty',
  'notice.openflow.tabsClosed': 'Closed {n} tabs (mount released)',
  'notice.openflow.urlIsDirectory':
    'URL ends with /: it points to a directory, not a file — not opened',
  // D4 S-F3: URL entry normalization gate rejection (residual `..` segment / NUL escape input)
  'notice.openflow.pathRejected': 'Path rejected: contains traversal or illegal characters — not opened',
  'notice.openflow.relativeMissing': 'Target not found: {path}',
  // —— ?token= URL bootstrap (D3: tokenBootstrap / AppShell startup wiring) ——
  'notice.openflow.tokenServerInvalid': 'Invalid server parameter in link — not connected',
  'notice.openflow.tokenOriginUnsupported': 'Link bootstrap connect is not supported from this page origin'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
