// zh-CN.ts — 扩展 i18n 目录（中文侧）。spec H T2。
//
// key 纪律（沿 docs/design/frontend-conventions.md §3.1）：三段 `{域}.{模块}.{语义}`；
// 域为扩展自有域（shell / viewer / notice / errors + hex[L1 族③ Task 9] + doc[L1 族③
// Task 10] + text/lightbox/sanitize/av[L1 族③ Task 11] + md[L1 族④ Task 12]）——**不复用
// apps/web 的 12 域全集**（扩展是独立运行时，无目录树/标签栏/设置中心等面对应域）。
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
  // —— registry label（viewer.renderer.*，内置渲染器，id 即键尾；web 侧
  //    BUILTIN_LABEL_KEYS 的扩展侧同表，L1 族①。包内中文字面量经目录键化——
  //    webview/rendererLabels.ts 的 get label() getter 派生，zh 值与包内字面量
  //    **逐字节等价**（frontend-conventions §3.2）→ zh 渲染输出零变化；docx/xlsx/
  //    pptx/archive 键随 Task 9 入集生效——机制单源两端镜像）——
  'viewer.renderer.code': '代码/文本',
  'viewer.renderer.html': 'HTML 预览',
  'viewer.renderer.image': '图片',
  'viewer.renderer.av': '音视频',
  'viewer.renderer.docx': 'Word 文档（简化视图）',
  'viewer.renderer.xlsx': 'Excel 表格（简化视图）',
  'viewer.renderer.pptx': 'PowerPoint（文本提纲）',
  'viewer.renderer.hex': '二进制',
  'viewer.renderer.archive': '压缩包',
  // 第 10 键（L1 族①扩展 B）：errorRenderer 注册 label（core 包内中文缺省逐字节等价）
  'viewer.renderer.error': '错误',

  // —— foreign 20 组渲染器 label（viewer.renderer.foreign-*，id 即键尾；web 侧同表）——
  'viewer.renderer.foreign-email': '邮件',
  'viewer.renderer.foreign-epub': '电子书',
  'viewer.renderer.foreign-ofd': 'OFD 版式文档',
  'viewer.renderer.foreign-chm': 'CHM 帮助文档',
  'viewer.renderer.foreign-word': 'Word 文档（版式还原）',
  'viewer.renderer.foreign-presentation': '演示文稿',
  'viewer.renderer.foreign-spreadsheet': '电子表格',
  'viewer.renderer.foreign-iwork': 'iWork 文档',
  'viewer.renderer.foreign-hangul': 'Hangul 文档',
  'viewer.renderer.foreign-wordperfect': 'WordPerfect 文档',
  'viewer.renderer.foreign-data': '数据与字体',
  'viewer.renderer.foreign-design': 'Adobe 设计',
  'viewer.renderer.foreign-image': '扩展图片',
  'viewer.renderer.foreign-geo': '地理数据',
  'viewer.renderer.foreign-typst': 'Typst 排版',
  'viewer.renderer.foreign-dicom': 'DICOM 影像',
  'viewer.renderer.foreign-signature': '电子签名',
  'viewer.renderer.foreign-eda': 'EDA 电路',
  'viewer.renderer.foreign-drawing': 'Draw.io 图表',
  'viewer.renderer.foreign-midi': 'MIDI 音乐',

  // notice —— 一次性反馈（顶部提示条）
  'notice.export.saved': '已导出到 {path}',
  'notice.export.failed': '导出失败：{reason}',
  'notice.export.cancelled': '已取消导出',
  'notice.settings.applied': '设置已应用',
  'notice.settings.languageOverride': '语言 {lang} 的专属设置已生效',
  'notice.file.missing': '找不到文件：{path}',

  // —— 嵌套附件 / foreign 桥接（Task 10）——
  'viewer.nested.storeLabel': '嵌套附件',
  'viewer.foreign.noHandler': 'file-viewer 渲染器无 ".{ext}" 处理器（{name}）',
  'viewer.foreign.shpGuard':
    'Shapefile 需同目录的 .shx/.dbf/.prj 边车文件，单文件来源无法读取；请改用包含这些文件的文件夹方式打开',
  // —— 嵌套附件另存反馈（save-attachment 通道）——
  'viewer.foreign.assetsUnavailable': '加载 foreign 渲染资产失败：{package}（{reason}）',
  'notice.attachment.saved': '已保存附件到 {path}',
  'notice.attachment.cancelled': '已取消保存附件',
  'notice.attachment.failed': '保存附件失败：{reason}',

  // —— 活动主题 JSON 注入 / 面板恢复占位（Task 11）——
  'notice.grammar.unavailable': '语言 {lang} 的语法不可用，已回落 hljs（{reason}）',
  'notice.theme.fallback': '活动主题 JSON 注入失败，已回落到缺省主题令牌（{reason}）',
  'viewer.placeholder.restoreTitle': '无法恢复文档面板',
  'viewer.placeholder.restoreDetail': '文档 {path} 不存在或无法读取，请从资源管理器重新打开。',
  'viewer.placeholder.restoreUnknown': '无法确定要恢复的文档路径，请从资源管理器重新打开文件。',

  // errors —— 错误面
  'errors.theme.json-parse': '主题 JSON 解析失败：{message}',
  'errors.theme.no-token-colors': '主题 JSON 没有可用的 tokenColors 规则',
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
  // 错误卡族 · render-media 域（媒体播放失败 detail 句式 / 本地 m3u8 不可播放；包内英文
  // 缺省 + 注入缝，扩展侧恒注入本目录值）。L6 Task 6（design 2026-11-28 M21 族⑤）：
  // {message} 槽改载 media 域码或运行期非码 message（HLS/mpegts fatal 句式已族③缝化，
  // closure Task 11）——码
  // 形态由装配 getter 以 isMediaErrorCode 分流缝内求值（errors.media.* 段）；
  // mediaDecodeFailed/svgParseFailed 两键随 M23 seam 废除删除（改挂
  // errors.media.decode-failed/svg-parse-failed）
  'errors.card.mediaPlaybackFailed': '无法播放此媒体：{message}',
  // media 域码目录（errors.media.*：render-media 五档播放错误映射 + MSE 守卫 + image
  // 双 seam 废除码上行——码单源 packages/vviewer-render-media/src/errors.ts；err-* 五码
  // 形态照 MediaError DOM 常量语义；求值双通道 = core errorMessageOf / setMediaPlaybackFailedText
  // 缝 {message} 槽装配 getter 分流；mse-unsupported 的 notice 句式属族③ Task 11，码与键先行对齐）
  'errors.media.err-aborted': '播放被中止（MEDIA_ERR_ABORTED）',
  'errors.media.err-network': '网络错误（MEDIA_ERR_NETWORK）',
  'errors.media.err-decode': '解码失败：文件损坏或编码不支持（MEDIA_ERR_DECODE）',
  'errors.media.err-src-unsupported': '媒体源不可达或格式不支持（MEDIA_ERR_SRC_NOT_SUPPORTED）',
  'errors.media.err-unknown': '未知错误',
  'errors.media.mse-unsupported': '当前浏览器不支持 MSE，无法播放 HLS 流',
  'errors.media.decode-failed': '图片解码失败：数据损坏或格式不支持',
  'errors.media.svg-parse-failed': 'SVG 解析失败',
  // 本地 HLS 守卫（closure Task 11 T6 carry：原 errors.card.localHlsUnsupported 静态
  // 缝废除改码——av.ts render 本地 m3u8 throw，errorMessageOf 求值；zh 值与被废除缝
  // 的注入值逐字节等价）
  'errors.media.local-hls-unsupported':
    '本地文件的 HLS（m3u8）暂不支持播放：请通过顶栏「连接服务器」打开该文件',
  'errors.link.openExternalFailed': '无法打开外部链接',
  'errors.common.unknown': '发生未知错误',

  // —— tree 族码目录（errors.git.* / errors.s3.* / errors.dav.* / errors.tree.*：
  //    core tree 族 throw 链码上行——design 2026-11-28 T2/M21-M23。码单源
  //    packages/vviewer-core/src/tree/errors.ts 四清单；求值缝 =
  //    dispatch/errors.ts setCodedErrorText（webview assemble.ts 注入）。键 =
  //    `errors.<code>` 派生，与 apps/web 同键同值（git/s3/dav=原 mounts.err.* 缝
  //    zh 串逐字节；tree=原 core 中文硬编码逐字节）——
  'errors.git.rate-limited-github': 'GitHub API 限速：额度已用尽（匿名 60 次/小时，配置访问令牌 PAT 后 5000 次/小时），请配置令牌后重试',
  'errors.git.rate-limited-gitlab': 'GitLab 请求限速：请稍后重试或配置访问令牌',
  'errors.git.auth-failed-github': 'GitHub 请求失败: HTTP {status}（认证失败：令牌无效或无权访问该资源）',
  'errors.git.auth-failed-gitlab': 'GitLab 请求失败: HTTP {status}（认证失败：令牌无效或无权访问该资源）',
  // 404 单键双平台共用（候选 2 C2 合并）：平台词经 {platform} 参数注入，渲染串与拆分前逐字节等价
  'errors.git.not-found': '{platform} 请求失败: HTTP {status}（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）',
  'errors.git.http-failed-github': 'GitHub 请求失败: HTTP {status}{detail}',
  'errors.git.http-failed-gitlab': 'GitLab 请求失败: HTTP {status}{detail}',
  'errors.git.github-cors-failure': 'GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）',
  'errors.git.gitlab-cors-failure': 'GitLab 直连失败：实例 CORS 未配置或网络不可达（自建实例需管理员放行本站来源与 GET 方法）',
  'errors.git.github-dir-truncated': 'GitHub 树清单不完整：tree API 目录级 truncated（清单截断，无法继续拉取）',
  'errors.git.github-bfs-limit': 'GitHub 树清单不完整：BFS 逐目录请求超过 1000 次上限（清单截断，无法继续拉取）',
  'errors.git.gitlab-truncated': 'GitLab 树清单超过 20000 条目上限（清单截断，无法继续拉取）',
  'errors.git.gitlab-project-id-missing': 'GitLab 项目响应缺少数字 id（project={project}）',
  'errors.git.github-commit-sha-missing': 'GitHub commits API 响应缺少 sha（ref={ref}）',
  'errors.git.gitlab-tree-not-array': 'GitLab tree API 响应非数组',
  'errors.git.gitlab-commit-id-missing': 'GitLab commits API 响应缺少 id（ref={ref}）',
  'errors.s3.webcrypto-missing': 'WebCrypto 不可用：S3 直连签名需要 HTTPS 或 localhost 环境',
  'errors.s3.cors-failure': 'S3 直连失败：bucket CORS 未配置或网络不可达',
  'errors.s3.virtual-host-ip': 'S3 虚拟主机寻址不支持 IP 型 endpoint：{endpoint}（桶 {bucket}）——请改用路径式寻址',
  'errors.s3.virtual-host-invalid': 'S3 虚拟主机寻址配置错误：{endpoint}（桶 {bucket}）——桶名拼接后的地址不合法，请改用路径式寻址',
  'errors.s3.truncated': 'S3 列表被截断：服务端未下发续传令牌，清单不完整（已中止拉取）',
  'errors.s3.pagination-limit': 'S3 列表分页超过上限（{max} 页）',
  'errors.s3.direct-timeout': '直连请求超时（30s）: {url}',
  'errors.s3.http-failed': '{label}请求失败: HTTP {status}{detail}',
  'errors.dav.http-failed': 'WebDAV 请求失败: HTTP {status}{detail}',
  'errors.dav.auth-failed': 'WebDAV 请求失败: HTTP {status}（认证失败：检查用户名/密码）{detail}',
  'errors.dav.cors-failure': 'WebDAV 直连失败：服务器 CORS 未配置或网络不可达',
  'errors.tree.remote-timeout': '服务器请求超时（30s）: {base}{apiPath}',
  'errors.tree.remote-http-failed': '服务器请求失败: HTTP {status}{detail}',
  'errors.tree.remote-http-failed-path-hint': '服务器请求失败: HTTP {status}{detail}（服务地址带有路径后缀，请确认未把 API 端点误粘贴为地址）',
  'errors.tree.unknown-path': '未知路径: {path}',
  'errors.tree.http-fetch-failed': 'HTTP {status} 获取 {url} 失败',
  'errors.tree.html-fallback': 'HTTP 200 返回 text/html：疑似目录或 404 页面（{url}）',
  'errors.tree.parent-not-dir': '路径 {path} 中 {seg} 的父级不是目录',
  'errors.tree.path-not-found': '路径不存在: {path}',
  'errors.tree.not-directory': '{path} 不是目录',
  'errors.tree.not-file': '{path} 不是文件',

  // —— dispatch/compute/search 域码目录（errors.dispatch.* / errors.compute.* /
  //    errors.search.*：core dispatcher.ts 选路失败 / 调用方违约、compute/remote.ts
  //    响应解码、compute/search.ts grep 链码上行——design 2026-11-28 Task 3。码单源
  //    packages/vviewer-core/src/errors.ts；键 = `errors.<code>` 派生，与 apps/web
  //    同键同值。unsupported-type/ext 两键 = 原 errors.route.* seam 注入值逐字节
  //    迁移（M23 seam 废除）；dispatch.read-failed / compute.remote-failed 不上键
  //    ——message 承载底层求值串，上键会擦除 detail）——
  'errors.dispatch.unsupported-type': '不支持的文件类型（无扩展名且无法识别内容）',
  'errors.dispatch.unsupported-ext': '不支持的扩展名 ".{ext}"',
  'errors.dispatch.buffer-or-read-required': 'dispatch 需要 buffer 或 opts.read',
  'errors.compute.response-not-object': '远程高亮响应不是 JSON 对象',
  'errors.compute.captures-missing': '远程高亮响应缺少 captures 字符串表',
  'errors.compute.intervals-missing': '远程高亮响应缺少 intervals 数组',
  'errors.compute.interval-malformed': '远程高亮响应区间格式错误: {detail}',
  'errors.compute.capture-index-out-of-range': '远程高亮响应捕获索引越界: {index}',
  'errors.search.invalid-regex': '无效正则表达式: {query}',
  'errors.search.http-failed': '服务器搜索失败: HTTP {status}',
  'errors.search.no-stream': '服务器搜索响应无内容流',

  // —— text 域码目录（errors.text.*：render-text 包 22 处中文 throw 码上行——design
  //    2026-11-28 L6 Task 4/M23。码单源 packages/vviewer-render-text/src/errors.ts
  //    TEXT_ERROR_CODES 15 码；键 = `errors.<code>` 派生，与 apps/web 同键同值。
  //    zh 值 = 包内被替换原中文串逐字节等价，插值 → {param} 占位）——
  'errors.text.block-size-invalid': '{label}：blockSize 须为正整数，收到 {blockSize}',
  'errors.text.max-blocks-invalid': '{label}：maxBlocks 须为正整数，收到 {maxBlocks}',
  'errors.text.block-out-of-range': 'blockStream：块 {index} 超出全量底座（{size} 字节）',
  'errors.text.block-not-ready': 'blockStream：块 {index} 未就绪（block(i) 前须先 ensureBlock(i)）',
  'errors.text.block-short-read': 'blockStream：块 {index} 读取返回 {got} 字节，不足 {expected}（size 已知来源的短读违约）',
  'errors.text.block-index-invalid': 'blockStream：块下标须为非负整数，收到 {index}',
  'errors.text.block-beyond-end': 'blockStream：块 {index} 超出末块（size {size} 共 {blocks} 块）',
  'errors.text.block-past-eof': 'blockStream：文件已在块 {lastBlock} 结束（短读确认），块 {index} 不存在',
  'errors.text.code-max-line-bytes-invalid': 'createCodeIndex：maxLineBytes 须为正整数或 Infinity，收到 {maxLineBytes}',
  'errors.text.jsonl-max-line-bytes-invalid': 'createJsonlIndex：maxLineBytes 须为正整数，收到 {maxLineBytes}',
  'errors.text.index-state-invalid': '{label}：state 非本模块产物（缺内部扫描状态）',
  'errors.text.diagram-server-no-svg': '服务端图表渲染失败：响应缺 svg',
  'errors.text.diagram-kroki-no-svg': 'kroki 服务端代发失败：响应缺 svg',
  'errors.text.diagram-empty-result': '图表引擎返回空结果',
  'errors.text.diagram-type-unknown': 'diagramFile: 映射表类型 "{type}" 不在 diagram 注册表',

  // —— archive 域码目录（errors.archive.*：render-archive 包 zipStore/libarchiveStore
  //    主线程 throw 链码上行——design 2026-11-28 L6 Task 5/M21。码单源
  //    packages/vviewer-render-archive/src/errors.ts 17 码；键 = `errors.<code>` 派生，
  //    与 apps/web 同键同值。zh 值 = 包内被替换原中文串逐字节等价，插值 → {param}
  //    占位；zip/归档两 oversize 文案主题词不同分两码——
  'errors.archive.entry-encrypted': '加密不支持预览：该条目已加密',
  'errors.archive.zip-central-directory-missing': '无法定位 zip 中心目录',
  'errors.archive.zip64-encrypted-unsupported': 'ZIP64 格式的加密 zip 暂不支持',
  'errors.archive.zip-central-directory-corrupt': 'zip 中心目录损坏',
  'errors.archive.zip-oversize': 'zip 超过 200MB 上限（当前 {mb}MB），不进行内存解析',
  'errors.archive.archive-oversize': '归档超过 200MB 上限（当前 {mb}MB），不进行内存解析',
  'errors.archive.dir-entry-unreadable': '目录条目无法读取: {path}',
  'errors.archive.nesting-depth-exceeded': '嵌套层数超限：递归预览最多 {max} 层',
  'errors.archive.path-not-found': '未知路径: {path}',
  'errors.archive.store-closed': '压缩包已关闭，无法再读取条目',
  'errors.archive.format-unrecognized': '无法识别的压缩包格式（支持 zip/tar/tar.gz/tgz/tbz2/xz/7z/rar）',
  'errors.archive.format-unrecognized-or-empty': '无法识别的压缩包格式（支持 zip/tar/tar.gz/tgz/tbz2/xz/7z/rar）或归档为空',
  'errors.archive.whole-encrypted': '该压缩包已加密，无法预览（请先解密解压）',
  'errors.archive.open-timeout': '打开压缩包超时（{sec}s）：libarchive worker 初始化失败或格式解析卡死',
  'errors.archive.encrypt-check-timeout': '加密检测超时',
  'errors.archive.list-timeout': '条目列举超时',
  'errors.archive.extract-timeout': '条目解压超时: {path}',

  // —— binary 域码目录（errors.binary.*：render-binary 包主线程 throw 链码上行——
  //    design 2026-11-28 L6 Task 5/M21。码单源 packages/vviewer-render-binary/src/errors.ts；
  //    worker 面协议违约断言按 M21 剔除不上键（M40 枚举见 docs/e2e/binary-hex-archive.md）；
  //    binary.range-less-response 结构身份码不上键——
  'errors.binary.render-ctx-size-unknown': 'renderHex 不接受 size 未知的 ctx：size 未知来源应由 hexRenderer 先做全量回退读',
  'errors.binary.client-disposed': 'binary client 已释放',

  // —— diagram 域码目录（errors.diagram.*：render-diagram 包 4 处中文 throw 码上行——
  //    design 2026-11-28 L6 Task 5/M21。码单源 packages/vviewer-render-diagram/src/errors.ts；
  //    md 围栏域 katex 失败卡经 setMarkdownDiagramErrorText 缝注入 errorMessageOf 求值——
  'errors.diagram.mermaid-load-failed': 'mermaid 加载失败',
  'errors.diagram.katex-load-failed': 'katex 加载失败',
  'errors.diagram.vega-render-failed': 'vega 渲染失败',
  'errors.diagram.wavedrom-render-failed': 'wavedrom 渲染失败',
  'errors.diagram.offline-engine-unavailable': '离线引擎不可用：{engine}',

  // —— doc 域码目录（errors.doc.*：render-doc 包 pdf/pptx/ooxml 3 处中文 throw 码
  //    上行——design 2026-11-28 L6 Task 5/M21。码单源 packages/vviewer-render-doc/src/errors.ts；
  //    docx 签名面整串单键（原 {kind} 插值仅 docx 单调用方）——
  'errors.doc.pdf-read-window-failed': '读取窗段失败',
  'errors.doc.pptx-invalid': '不是有效的 pptx（PowerPoint）文件：缺少 ppt/slides 幻灯片部件',
  'errors.doc.docx-not-ooxml': '不是有效的 docx（Word）文件：缺少 OOXML（ZIP）签名，可能是旧版 Office 格式或文件已损坏',
  'errors.doc.pdf-encrypted': 'PDF 已加密：需要密码才能打开，此查看器不支持输入密码',

  // —— foreign 域码目录（errors.foreign.*：render-foreign 包 bridge 1 处中文 throw
  //    码上行——design 2026-11-28 L6 Task 5/M21。码单源
  //    packages/vviewer-render-foreign/src/errors.ts——
  'errors.foreign.render-args-incomplete': 'foreign render 参数不完整（buffer/target/source/det 必填）',

  // —— md 域码目录（errors.md.*：vviewer-markdown 包 pipeline 6 处降级链 throw +
  //    kroki/official 错误卡缺省文案码上行——design 2026-11-28 L6 Task 6/M21。码单源
  //    packages/vviewer-markdown/src/errors.ts；server/kroki-server 六码为降级链内部
  //    控制流（Task 5 text.diagram-server-no-svg 先例照收，两串逐字节同文）；
  //    kroki/official 三码经 markdownDiagramErrorText 缝（Task 5 设缝，上方注入
  //    errorMessageOf）求值——图内错误卡 face 直达——
  'errors.md.server-not-connected': '未连接服务器，无法服务端渲染图表',
  'errors.md.server-http-failed': '服务端图表渲染失败: HTTP {status}',
  'errors.md.server-no-svg': '服务端图表渲染失败：响应缺 svg',
  'errors.md.kroki-server-not-connected': '未连接服务器，无法代发 kroki 渲染',
  'errors.md.kroki-server-http-failed': 'kroki 服务端代发失败: HTTP {status}',
  'errors.md.kroki-server-no-svg': 'kroki 服务端代发失败：响应缺 svg',
  'errors.md.kroki-failed': 'kroki 渲染失败（{lang}）',
  'errors.md.kroki-official-failed': 'kroki 与官方服务器渲染失败（{lang}）',
  'errors.md.official-failed': '官方服务器渲染失败（{lang}）',

  // —— highlight 域码目录（errors.highlight.*：vviewer-highlight 包主题校验 6 处中文
  //    reason 码上行——design 2026-11-28 L1 Task 8/扩展 A，M21 族⑥。码单源
  //    packages/vviewer-highlight/src/errors.ts HIGHLIGHT_ERROR_CODES theme 校验族；
  //    校验结果对象非 throw——reason=码 + params 承载插值，消费面 apps/web vsixImport.ts
  //    两处 `if (!v.ok)` 经 codedTextOf 求值。zh 值 = 包内被替换原中文串逐字节等价，
  //    插值 → {param} 占位。结构身份码 highlight.canceled 不上键（取消错误全消费点
  //    静默丢弃，上键即虚胖——见包内 errors.ts 头注）——
  'errors.highlight.theme-not-object': '主题 JSON 须为对象',
  'errors.highlight.theme-name-required': 'name 必填且非空',
  'errors.highlight.theme-type-invalid': 'type 须为 dark/light/hc-black/hc-light，收到 {type}',
  'errors.highlight.theme-empty': 'colors 与 tokenColors 至少其一非空',
  'errors.highlight.icon-theme-not-object': '图标主题 JSON 须为对象',
  'errors.highlight.icon-theme-definitions-empty':
    'iconDefinitions 过滤后为空（须至少一个 fontCharacter 单字符且引用完整的定义）',

  // hex —— hex 渲染面板 UI 文案（hex.*：工具条输入控件 placeholder/aria-label/按钮 +
  // 搜索/跳转状态行 + 结构树状态行。L1 族③ closure Task 9：包内英文缺省 +
  // setHexUiTexts 单缝（22 键聚一份 HexUiTexts 记录，getter 读取时刻求值），扩展侧
  // assembleViewer 恒注入本目录值。zh 值与被替换的包内中文字面量**逐字节等价**
  // （frontend-conventions §3.2）→ zh 渲染输出零变化。带括号插值的拼串拆「骨架键 +
  // 变量 params + 后缀键直拼」：hitIndexed/hitTotal + truncatedSuffix、
  // rootStatus + structTruncatedSuffix——键与 apps/web hex 域同表两端镜像）——
  'hex.toolbar.gotoPlaceholder': '跳转 (0x10 或 16)',
  'hex.toolbar.gotoAria': '跳转到偏移',
  'hex.toolbar.searchPlaceholder': '搜索 (hex 或文本)',
  'hex.toolbar.searchAria': '搜索（hex 字节或文本）',
  'hex.toolbar.caseToggleAria': '区分大小写（仅文本搜索）',
  'hex.toolbar.prevHitAria': '上一处命中',
  'hex.toolbar.nextHitAria': '下一处命中',
  'hex.toolbar.cancel': '取消',
  'hex.toolbar.windowReadFailed': '窗口读取失败',
  'hex.status.jumpedToEnd': '已跳至文件尾',
  'hex.status.noHits': '无命中',
  'hex.status.hitIndexed': '{index}/{total} 处命中',
  'hex.status.hitTotal': '{total} 处命中',
  'hex.status.truncatedSuffix': '（截断）',
  'hex.status.searchReadFailed': '搜索数据读取失败',
  'hex.status.evenDigitsRequired': 'hex 位数须为偶数',
  'hex.status.cancelled': '已取消',
  'hex.struct.summary': '结构',
  'hex.struct.truncatedSuffix': '（解析超时，结构不完整）',
  'hex.struct.rootStatus': '{size} · {name}',
  'hex.struct.unknownBinary': '{size} · 未知二进制',
  'hex.struct.parseFailed': '{size} · 结构解析失败',

  // doc —— vviewer-render-doc 包 pdf/xlsx/pptx 三渲染器部件 UI 文案（doc.*：pdf 页码
  // 指示/工具条 aria/title、xlsx 空表与截断提示条、pptx 提纲 notice/卡片页头/空页。
  // L1 族③ closure Task 10：包内英文缺省 + setPdfUiTexts / setXlsxUiTexts /
  // setPptxUiTexts per-文件单缝（getter 读取时刻求值，共用包内 uiTexts.ts 工厂），
  // 扩展侧 assembleViewer 恒注入本目录值。zh 值与被替换的包内中文字面量**逐字节
  // 等价**（frontend-conventions §3.2）→ zh 渲染输出零变化。xlsx 截断提示条拆
  // 「前缀键（notePrefix）+ 骨架键 ×2 + 分隔符 '；' 直拼」；带占位符骨架键
  // pageIndicator/rowsTruncated/colsTruncated/pageHeading——键与 apps/web doc 域
  // 同表两端镜像）——
  'doc.pdf.pageIndicator': '第 {current} / {total} 页',
  'doc.pdf.zoomOut': '缩小',
  'doc.pdf.zoomIn': '放大',
  'doc.pdf.fitAria': '适应宽度',
  'doc.pdf.fitTitle': '适应宽度',
  'doc.xlsx.emptySheet': '（空工作表）',
  'doc.xlsx.rowsTruncated': '共 {total} 行，仅显示前 {limit} 行',
  'doc.xlsx.colsTruncated': '共 {total} 列，仅显示前 {limit} 列',
  'doc.xlsx.notePrefix': '内容较长：',
  'doc.pptx.notice': '文本提纲视图：仅提取幻灯片文本，不还原原始版式',
  'doc.pptx.pageHeading': '第 {page} 页',
  'doc.pptx.emptyPage': '（本页无文本）',

  // text —— vviewer-render-text 包 jsonl 卡 / code 视图 / html·diagramFile 切钮的
  // UI 文案（text.*：切钮显示词 2 + html iframe title 1 + jsonl 卡 10 + code 视图 7。
  // L1 族③ closure Task 11：包内英文缺省 + setJsonlUiTexts / setCodeUiTexts 单缝与
  // setHtmlViewToggleLabel / setDiagramViewToggleLabel / setHtmlFrameTitle 稳定标识缝
  // （切钮只传 'render' / 'source' 稳定标识，显示词由本域 text.view.render/
  // text.view.source 按 locale 派生——DegradedViewMode 先例），扩展侧 assembleViewer
  // 恒注入本目录值。zh 值与被替换的包内中文字面量**逐字节等价**（frontend-conventions
  // §3.2）→ zh 渲染输出零变化；键与 apps/web text 域同表两端镜像）——
  'text.view.render': '渲染',
  'text.view.source': '源码',
  'text.html.frameTitle': '{name} 渲染预览',
  'text.jsonl.streamLimitSuffix': ' · 已达流式上限，建议以 hex 打开',
  'text.jsonl.statusTitle': '失败行数随滚动解析渐进统计',
  'text.jsonl.failedBadge': ' · {count} 行解析失败',
  'text.jsonl.badgeParseFailed': '解析失败',
  'text.jsonl.badgeLineTruncated': '行过长，已截断（前 64KB）',
  'text.jsonl.badgeLineOversize': '行过大（>1MB）',
  'text.jsonl.capNotice': '已截断显示（{count} 行）',
  'text.jsonl.expandAll': '展开全部',
  'text.jsonl.totalLines': '共 {count} 行',
  'text.jsonl.loadedLines': '已加载 {count} 行',
  'text.code.plainNotice': '文件超过 {mb}MB，已按纯文本虚拟滚动显示（不做语法高亮）',
  'text.code.lazyNotice': '文件超过 {mb}MB，已按可视区懒高亮显示（滚动到即增量解析，稍候即着色）',
  'text.code.streamLimitNotice': '文件超过 {mb}MB，已达流式渲染上限（索引停止推进），建议以 hex 打开',
  'text.code.scanPercent': '扫描中 {percent}%',
  'text.code.scanKb': '扫描中 · 已扫描 {kb} KB',
  'text.code.scanHitsSuffix': '（已命中 {hits} 处）',
  'text.code.errorMetaName': '代码',

  // lightbox —— markdown 灯箱控制钮 aria-label（lightbox.*：导航 2 + 缩放 2 +
  // 重置/关闭 2。L1 族③ closure Task 11：包内英文缺省 + setLightboxUiTexts 单缝
  // （6 键聚一份 LightboxUiTexts 记录，getter 读取时刻求值），扩展侧 assembleViewer
  // 恒注入本目录值。zh 值与被替换的包内中文字面量**逐字节等价** → zh 渲染输出零
  // 变化；键与 apps/web lightbox 域同表两端镜像）——
  'lightbox.aria.prev': '上一张',
  'lightbox.aria.next': '下一张',
  'lightbox.aria.zoomOut': '缩小',
  'lightbox.aria.zoomIn': '放大',
  'lightbox.aria.reset': '重置视图',
  'lightbox.aria.close': '关闭',

  // sanitize —— 外域拦截 img 的 title 域名提示（sanitize.*：BUG-17/BUG-40 拦截面。
  // L1 族③ closure Task 11：包内英文缺省 + setBlockedExternalImageTitle 单缝（getter
  // 读取时刻求值），扩展侧 assembleViewer 恒注入本目录值。zh 值与被替换的包内中文
  // 字面量**逐字节等价** → zh 渲染输出零变化；键与 apps/web sanitize 域同表两端镜像）——
  'sanitize.img.blockedTitle': '已拦截外部图片：{host}',

  // av —— render-media 包 ArtPlayer notice / fatal 句式（av.*：loader 装配失败
  // notice 1 + HLS fatal 骨架与未知档 2 + mpegts fatal 1。L1 族③ closure Task 11：
  // 包内英文缺省 + setStreamLoaderFailedNoticeText / setHlsFatalText /
  // setMpegtsFatalText 三缝（getter 读取时刻求值），扩展侧 assembleViewer 恒注入本
  // 目录值。zh 值与被替换的包内中文字面量**逐字节等价** → zh 渲染输出零变化；notice
  // 的 {message} 槽承载 media 域码（isMediaErrorCode 分流缝内求 errors.media.* 译文，
  // 键见上方 errors 域段）；键与 apps/web av 域同表两端镜像）——
  'av.notice.loaderFailed': '流播放器加载失败：{message}',
  'av.fatal.hls': 'HLS 流错误：{details}',
  'av.fatal.hlsUnknown': 'HLS 流错误：未知错误',
  'av.fatal.mpegts': '流播放错误（{errorType}），播放已终止',
  // md —— markdown 包管线 UI 文案（md.ui.*：复制徽标 4 + 图源切换钮 2 + 外域媒体
  // title 1 + wikilink 降级 title 1 + 懒加载占位按钮 3 + 懒加载 aria 骨架 1 + 导出
  // TOC 标题 1。L1 族④ closure Task 12：包内英文缺省（DEFAULT_UI_TEXTS + 模板键
  // 缺省）+ setMarkdownUiTexts 单缝（getter 读取时刻求值），扩展侧 assembleViewer
  // 恒注入本目录值；enrich/export 管线外消费点经 markdownUiText 同通道取词。zh 值
  // 与被替换的包内中文字面量**逐字节等价** → zh 渲染输出零变化；键与 apps/web md
  // 域同表两端镜像）——
  'md.ui.copyTitle': '点击复制代码',
  'md.ui.copyLabel': '复制',
  'md.ui.copiedLabel': '已复制',
  'md.ui.copyFailedLabel': '复制失败',
  'md.ui.diagramLabel': '图',
  'md.ui.sourceLabel': '源码',
  'md.ui.externalMediaTitle': '外域媒体：{host}（点击播放才发起请求）',
  'md.ui.wikilinkUnsupportedTitle': '跨文件 wikilink 不支持',
  'md.ui.lazyVideo': '加载视频',
  'md.ui.lazyAudio': '加载音频',
  'md.ui.lazyImage': '加载图片',
  'md.ui.lazyLoadAria': '{label}：{host}',
  'md.ui.tocTitle': '目录',
  // errors —— kroki img error 回退终态文案（errors.text.kroki-*：render-text
  // diagramFile mountKroki fallToSource 两处模板串码化——closure Task 12 扩展 A，
  // T4 漏网补码；face 直达 .vv-error-detail，经 ⑨⁺ setCodedErrorText 有码缝求值；
  // zh 值与被替换的字面量**逐字节等价**，{id} 槽 = diagram.id；键与 apps/web errors
  // 域同表两端镜像）——
  'errors.text.kroki-failed': 'kroki 渲染失败（图片加载错误）：{id}',
  'errors.text.kroki-official-failed': 'kroki 与官方服务器渲染失败（图片加载错误）：{id}'
} as const;
