// zh-CN.ts — 扩展 i18n 目录（中文侧）。spec H T2。
//
// key 纪律（沿 docs/design/frontend-conventions.md §3.1）：三段 `{域}.{模块}.{语义}`；
// 域为扩展自有四域（shell / viewer / notice / errors）——**不复用 apps/web 的 12 域全集**
// （扩展是独立运行时，无目录树/标签栏/设置中心等面对应域）。
//
// 占位符纪律：占位符 `{name}` 双侧同名；未提供的占位符保留原样（漏参可发现）。
//
// 本文件在 ESLint 覆盖块的 ignores 内（apps/vscode/src/i18n/**）——catalog 本体含 CJK
// 键值是合法的「直读点」，其余消费方一律经 i18n/core 门面。
export const zhCN = {
  // shell —— webview 壳（内容区 / toc 面板 / 顶部提示条）
  'shell.panel.tocTitle': '目录',
  'shell.panel.tocToggle': '目录面板',
  'shell.panel.tocEmpty': '本文档没有目录',
  'shell.panel.engineBadge': '高亮引擎：{engine}',
  'shell.engine.workerFailed': '高亮引擎不可用，已降级为 hljs（{reason}）',
  'shell.engine.initTimeout': '高亮引擎初始化超时，已降级为 hljs',

  // viewer —— 文档渲染面
  'viewer.document.tooLarge': '文件超过 {limit}，建议改用 VSCode 原生编辑器打开',

  // notice —— 一次性反馈（顶部提示条）
  'notice.export.saved': '已导出到 {path}',
  'notice.export.failed': '导出失败：{reason}',
  'notice.export.cancelled': '已取消导出',
  'notice.settings.applied': '设置已应用',
  'notice.settings.languageOverride': '语言 {lang} 的专属设置已生效',
  'notice.file.missing': '找不到文件：{path}',

  // errors —— 错误面
  'errors.render.failed': '渲染失败',
  // 错误卡族（core dispatch 错误卡的标题 / meta 行片段 / 动作钮文案与选路失败 detail；
  // 包内英文缺省 + 注入缝，扩展侧恒注入本目录值）
  'errors.card.title': '无法预览此文件',
  'errors.card.metaNoExt': '无扩展名',
  'errors.card.metaExt': '扩展名 ".{ext}"',
  'errors.card.metaBinary': '· 检测为二进制',
  'errors.card.retry': '重试',
  'errors.card.openAs': '以 {label} 打开',
  'errors.card.openAsPlainText': '以纯文本打开',
  'errors.card.openAsHex': '以 hex 打开',
  'errors.route.unsupportedType': '不支持的文件类型（无扩展名且无法识别内容）',
  'errors.route.unsupportedExt': '不支持的扩展名 ".{ext}"',
  // 错误卡族 · render-text 域（超大输入降级卡 / 图表失败卡 / 图表降级卡；包内英文
  // 缺省 + 注入缝，扩展侧恒注入本目录值；降级视图标签 {mode} 的**显示词**由本目录
  // errors.card.view* 给出（包内只传稳定标识 'source' / 'plainText'，显示词按
  // locale 派生；zh 值与被替换的包内中文字面量逐字节等价 → zh 渲染输出零变化））
  'errors.card.degradedTitle': '文件过大，已降级显示',
  'errors.card.degradedDetail':
    '文件超过 {size}MB，富文本渲染已跳过（避免长时间阻塞），已降级为{mode}视图（代码视图/纯文本查看）。',
  'errors.card.viewSource': '源码',
  'errors.card.viewPlainText': '纯文本',
  'errors.card.diagramFailedTitle': '图表渲染失败，已回退源码视图',
  'errors.card.diagramOversizeTitle': '图表文件过大，已降级显示',
  'errors.card.diagramOversizeDetail':
    '文件超过 {size}MB，图表渲染已跳过（避免长时间阻塞），已降级为源码视图。',
  // 错误卡族 · markdown 域（超大输入降级为纯文本视图的提示卡；包内英文缺省 + 注入缝，
  // 扩展侧恒注入本目录值；降级视图标签（本包恒为「纯文本视图」）属包内显示标签族，
  // 遗留 L1——本目录只 i18n 化句式不 i18n 化标签本体）
  'errors.card.mdDegradedTitle': '文件过大，已降级显示',
  'errors.card.mdDegradedDetail':
    '文件超过 {size}MB，富文本渲染已跳过（避免长时间阻塞），已降级为纯文本视图。',
  // 错误卡族 · render-media 域（图片解码失败文案 / 媒体播放失败 detail 句式；包内英文
  // 缺省 + 注入缝，扩展侧恒注入本目录值；{message} = 运行期错误 message，属包内错误
  // message 族，遗留 L1——本目录只 i18n 化句式不 i18n 化 message 本体）
  'errors.card.mediaDecodeFailed': '图片解码失败：数据损坏或格式不支持',
  'errors.card.mediaPlaybackFailed': '无法播放此媒体：{message}',
  'errors.card.svgParseFailed': 'SVG 解析失败',
  'errors.card.localHlsUnsupported':
    '本地文件的 HLS（m3u8）暂不支持播放：请通过顶栏「连接服务器」打开该文件',
  'errors.link.openExternalFailed': '无法打开外部链接',
  'errors.common.unknown': '发生未知错误'
} as const;
