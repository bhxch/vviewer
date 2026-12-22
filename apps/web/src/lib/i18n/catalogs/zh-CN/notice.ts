// catalogs/zh-CN/notice.ts — notice 域目录（Task 10 域 G：散量状态条一次性提示
// 收尾——openFlow.svelte.ts 打开通道的 showStatusNotice 消息构造点，简报移交项 1）。
// zh 值与被移除字面量逐字节等价（D7）。域目录契约（Interfaces 钉死）：key 三段
// `{域}.{模块}.{语义}`，satisfies 锁首段。
export const domain = 'notice' as const;

export const messages = {
  // —— 打开通道状态提示（notice.openflow.*：openFlow.svelte.ts）——
  'notice.openflow.pickCanceled': '已取消选择文件夹',
  'notice.openflow.noSavedGrant': '没有已保存的文件夹授权',
  'notice.openflow.grantExpired': '文件夹授权已失效，请重新选择',
  'notice.openflow.emptyFolder': '所选文件夹为空',
  'notice.openflow.tabsClosed': '已关闭 {n} 个标签页（挂载已释放）',
  'notice.openflow.urlIsDirectory': 'URL 以 / 结尾：指向目录而非文件，未打开',
  // D4 S-F3：URL 通道入口归一门拒收（残留 `..` 段 / NUL 逃逸输入）
  'notice.openflow.pathRejected': '路径不可用：包含穿越段或非法字符，未打开',
  'notice.openflow.relativeMissing': '目标不存在：{path}',
  // —— ?token= URL 引导（D3：tokenBootstrap/AppShell 启动接线）——
  'notice.openflow.tokenServerInvalid': '链接中的 server 参数无效，未连接',
  'notice.openflow.tokenOriginUnsupported': '当前页面来源不支持链接引导连接'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
