// catalogs/zh-CN/errors.ts — errors 域目录（Task 7 域 D：core dispatch 错误面
// 兜底文案；Task 10 域 G 收尾扩容：高亮链/Open VSX/vsix 导入/字体管理错误——
// 用户可见错误消息单点入本域）。vviewer-core 包保持零 i18n 依赖（依赖方向
// apps/web → core 不反转），errorMessageOf 的空文案兜底经注入缝（setRenderFailedText，
// apps/web viewer.ts 装配时注入 translate getter）从本目录取值；core 独立消费
// （无人注入）回落包内英文缺省 'Render failed'（非显示面契约，apps/web 恒注入故
// 渲染输出恒走本目录）。
// 拼接形态裁决（Task 10）：fetch 薄封装的 `{前缀}：{详情}` 复合串拆前缀键 + 结构
// 键两段（detail/httpDetail/jsonDetail/tooLarge 占位符承接前缀），完整句键不再
// 复制前缀文案（installNet 等 6 前缀单点）；完整句 throw 处（noManifest 等）直接
// 整串单键，不拼接。
export const domain = 'errors' as const;

export const messages = {
  'errors.renderFailed': '渲染失败',

  // —— 错误卡族（errors.card.*：core dispatch 错误卡的标题 / meta 行片段 / 动作钮文案；
  //    选路失败 detail 原走 errors.route.* 两条 seam，Task 3 seam 废除后该面改挂
  //    dispatch 域码经有码缝求值，键见下方 dispatch 域段）——
  // 包内形态：vviewer-core 零 i18n 依赖，包内英文缺省 + 注入缝（apps/web 装配时经
  // viewer.ts 注入 getter，构造时刻现取当下 locale）；本目录值为 zh 侧渲染值，与被
  // 替换的包内中文字面量**逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染
  // 输出零变化，既有 e2e 中文锚不翻。渲染器注册 label（'错误' 等）属渲染器 label 族，
  // 遗留 L1，不在本域。
  'errors.card.title': '无法预览此文件',
  'errors.card.metaNoExt': '无扩展名',
  'errors.card.metaExt': '扩展名 ".{ext}"',
  'errors.card.metaBinary': '· 检测为二进制',
  'errors.card.retry': '重试',
  'errors.card.openAs': '以 {label} 打开',
  'errors.card.openAsPlainText': '以纯文本打开',
  'errors.card.openAsHex': '以 hex 打开',

  // —— 错误卡族 · render-text 域（errors.card.degraded*：超大输入降级卡；
  //    errors.card.diagram*：图表失败卡 / 图表降级卡）——
  // 包内形态：@bhxch/vviewer-render-text 零 i18n 依赖，包内英文缺省 + 注入缝
  // （apps/web 装配时经 viewer.ts 注入 getter，构造时刻现取当下 locale）。本目录值
  // 与被替换的包内中文字面量**逐字节等价**（frontend-conventions §3.2）→ zh locale
  // 渲染输出零变化，既有 e2e 中文锚不翻。降级视图标签（{mode}）的**显示词**本域
  // 给出（errors.card.view*：包内只传稳定标识 'source' / 'plainText'，显示词由
  // 消费侧按 locale 派生——键化后 en locale 不再混排中文）；图表失败原因 message
  // 属包内错误 message 族，遗留 L1，不在本域。
  'errors.card.degradedTitle': '文件过大，已降级显示',
  'errors.card.degradedDetail':
    '文件超过 {size}MB，富文本渲染已跳过（避免长时间阻塞），已降级为{mode}视图（代码视图/纯文本查看）。',
  'errors.card.viewSource': '源码',
  'errors.card.viewPlainText': '纯文本',
  'errors.card.diagramFailedTitle': '图表渲染失败，已回退源码视图',
  'errors.card.diagramOversizeTitle': '图表文件过大，已降级显示',
  'errors.card.diagramOversizeDetail':
    '文件超过 {size}MB，图表渲染已跳过（避免长时间阻塞），已降级为源码视图。',

  // —— 错误卡族 · markdown 域（errors.card.mdDegraded*：超大输入降级为纯文本视图）——
  // 包内形态：@bhxch/vviewer-markdown 零 i18n 依赖，包内英文缺省 + 注入缝（apps/web
  // 装配时经 viewer.ts 注入 getter，构造时刻现取当下 locale）。本目录值与被替换的
  // 包内中文字面量**逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染输出零
  // 变化，既有 e2e 中文锚不翻。降级视图标签（本包恒为「纯文本视图」）属包内显示标签
  // 族，遗留 L1，不在本域。缝归属：markdown 与 render-text / render-media 是并列包，
  // 缝不共用（故键名与 render-text 的 degraded* 区分）。
  'errors.card.mdDegradedTitle': '文件过大，已降级显示',
  'errors.card.mdDegradedDetail':
    '文件超过 {size}MB，富文本渲染已跳过（避免长时间阻塞），已降级为纯文本视图。',

  // —— 错误卡族 · render-media 域（errors.card.mediaPlaybackFailed：
  //    媒体播放失败 detail 句式 / 本地 m3u8 不可播放）——
  // 包内形态：@bhxch/vviewer-render-media 零 i18n 依赖，包内英文缺省 + 注入缝
  // （apps/web 装配时经 viewer.ts 注入 getter，构造时刻现取当下 locale）。本目录值与
  // 被替换的包内中文字面量**逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染
  // 输出零变化，既有 e2e 中文锚不翻。{message} 槽经 L6 Task 6 改载 media 域码或运行期
  // 非码 message（HLS/mpegts fatal，遗留 L1）：码形态由装配 getter 以 isMediaErrorCode
  // 分流缝内求值（见下方 errors.media.* 段）；mediaDecodeFailed/svgParseFailed 两键随
  // M23 seam 废除删除（改挂 errors.media.decode-failed/svg-parse-failed）。
  'errors.card.mediaPlaybackFailed': '无法播放此媒体：{message}',

  // —— media 域码目录（errors.media.*：render-media 包五档播放错误映射 + MSE 守卫 +
  //    image 双 seam 废除码上行——design 2026-11-28 L6 Task 6/M21 族⑤。码单源
  //    packages/vviewer-render-media/src/errors.ts；err-* 五码形态照 MediaError DOM
  //    常量语义。求值双通道：① throw 链码经 core errorMessageOf（dispatcher 错误卡 /
  //    image.ts 超时兜底卡）；② av.ts 五档码经 setMediaPlaybackFailedText 缝 {message}
  //    槽由装配 getter 分流求值（viewer.ts/assemble.ts）；mse-unsupported 的 notice 句式
  //    属族③（Task 11 接线），码与键先行对齐——
  'errors.media.err-aborted': '播放被中止（MEDIA_ERR_ABORTED）',
  'errors.media.err-network': '网络错误（MEDIA_ERR_NETWORK）',
  'errors.media.err-decode': '解码失败：文件损坏或编码不支持（MEDIA_ERR_DECODE）',
  'errors.media.err-src-unsupported': '媒体源不可达或格式不支持（MEDIA_ERR_SRC_NOT_SUPPORTED）',
  'errors.media.err-unknown': '未知错误',
  'errors.media.mse-unsupported': '当前浏览器不支持 MSE，无法播放 HLS 流',
  // 本地 HLS 守卫（closure Task 11 T6 carry：原 errors.card.localHlsUnsupported 静态
  // 缝废除改码——av.ts render 本地 m3u8 throw，errorMessageOf 求值；zh 值与被废除缝
  // 的注入值逐字节等价）
  'errors.media.local-hls-unsupported':
    '本地文件的 HLS（m3u8）暂不支持播放：请通过顶栏「连接服务器」打开该文件',
  'errors.media.decode-failed': '图片解码失败：数据损坏或格式不支持',
  'errors.media.svg-parse-failed': 'SVG 解析失败',

  // —— 高亮链（errors.highlight.*：computeResult 兜底 / highlightClient /
  //    highlightRouter 远程高亮错误）——
  'errors.highlight.remoteFailed': '远程高亮失败',
  'errors.highlight.failed': '高亮失败',
  'errors.highlight.noServer': '未连接服务器，无法远程高亮',
  'errors.highlight.needsPath': '远程高亮需要文件的服务端 path',
  'errors.highlight.http': '远程高亮失败: HTTP {status}',
  'errors.highlight.cacheMissing': '远程高亮缓存命中但本地会话条目缺失',

  // —— Open VSX 安装/更新（errors.openvsx.*：openVsx.ts；{id} = publisher.extension）——
  'errors.openvsx.inputEmpty': '请输入 Open VSX 标识（publisher.extension）或链接',
  'errors.openvsx.inputUnparsable': '无法解析输入：{input}',
  'errors.openvsx.httpsOnly': '仅支持 https 链接（open-vsx.org 恒 https）：{input}',
  'errors.openvsx.hostOnly': '仅支持 open-vsx.org 链接：{input}',
  'errors.openvsx.pageUnrecognized': '无法识别的 open-vsx.org 链接（支持 /extension/{p}/{e}[/v] 或 vsix 直链）：{input}',
  'errors.openvsx.inputUnrecognized': '无法识别的输入（支持 publisher.extension[@version] 或 open-vsx.org 链接）：{input}',
  'errors.openvsx.installNet': 'Open VSX 安装失败（需网络与 CORS，或改用手动导入 vsix）',
  'errors.openvsx.installFail': 'Open VSX 安装失败',
  'errors.openvsx.checkNet': 'Open VSX 检查更新失败（需网络与 CORS）',
  'errors.openvsx.checkFail': 'Open VSX 检查更新失败',
  'errors.openvsx.updateNet': 'Open VSX 更新失败（需网络与 CORS，或改用手动导入 vsix）',
  'errors.openvsx.updateFail': 'Open VSX 更新失败',
  'errors.openvsx.detail': '{prefix}：{message}',
  'errors.openvsx.httpDetail': '{prefix}：HTTP {status}（GET {url}）',
  'errors.openvsx.jsonDetail': '{prefix}：响应不是有效 JSON（{message}）',
  'errors.openvsx.tooLarge': '{prefix}：vsix 超过 {max}MB 上限（{size}MB）',
  'errors.openvsx.noManifest': 'Open VSX 安装失败：元数据缺少 manifest 文件（扩展未正确打包？）：{id}',
  'errors.openvsx.noThemes': '该扩展不含主题（contributes.themes/iconThemes 均缺失）：{id}',
  'errors.openvsx.noDownload': 'Open VSX 安装失败：元数据缺少 vsix 下载地址：{id}',
  'errors.openvsx.noVersion': 'Open VSX 安装失败：元数据缺少版本号：{id}',
  'errors.openvsx.checkNoVersion': 'Open VSX 检查更新失败：元数据缺少 version：{id}',
  'errors.openvsx.updateNoVersion': 'Open VSX 更新失败：元数据缺少 version：{id}',
  'errors.openvsx.updateNoDownload': 'Open VSX 更新失败：元数据缺少 vsix 下载地址：{id}',
  'errors.openvsx.updateNoOrigin': '主题「{name}」无 Open VSX 来源信息（本地导入不支持更新）',
  'errors.openvsx.updateFailedErrors': 'Open VSX 更新失败：{errors}',
  'errors.openvsx.updateNoNamedTheme': 'Open VSX 更新失败：包内未找到同名主题「{name}」（上游可能已改名，可删除后重装）',

  // —— vsix 导入管线（errors.vsix.*：vsixImport.ts 逐条错误，UI errors 列表展示）——
  'errors.vsix.notFound': '扩展包内未找到主题',
  'errors.vsix.iconNotFound': '扩展包内未找到图标主题',
  'errors.vsix.jsonParse': '{name}: 主题 JSON 解析失败',
  'errors.vsix.jsonTooLarge': '{name}: 主题 JSON 超过 1MB 上限，已跳过',
  'errors.vsix.badType': '{name}: 不支持的文件类型（仅 .json / .vsix）',
  'errors.vsix.fontMissing': '{name}: 缺少字体文件 {base}（图标主题字体须同批提供），已跳过',
  'errors.vsix.fontTooLarge': '{name}: 字体 {base} 超过 30MB 上限，已跳过',
  'errors.vsix.badTypeWithFonts': '{name}: 不支持的文件类型（仅 .json / .vsix / 字体文件）',

  // —— 字体管理（errors.fonts.*：stores/fontsStore.ts 用户可见错误，FontsSection
  //    错误通道展示）——
  'errors.fonts.quota': '{message}（存储空间不足：前往 设置→存储与数据 清理空间后重试）',
  'errors.fonts.parseFailed': '字体解析失败（内容不是有效字体？）：{message}',
  'errors.fonts.nameComma': '字体名称不能包含逗号：「{name}」（逗号是 family 多级回退分隔符）',
  'errors.fonts.nameExists': '已存在同名字体「{name}」，请改名或先删除原字体',
  'errors.fonts.tooLarge': '字体文件超过 30MB 上限（{size}MB）',
  'errors.fonts.badUrl': '非法字体地址：{url}',
  'errors.fonts.httpsOnly': '仅支持 https 字体地址（混合内容防线）',
  'errors.fonts.downloadFailed': '字体下载失败（字体源需开启 CORS）：{message}',
  'errors.fonts.recordMissing': '字体记录不存在：{id}',

  // —— tree 族直连/树域码目录（errors.git.* / errors.s3.* / errors.dav.* /
  //    errors.tree.*：core tree 族 throw 链码上行——design 2026-11-28 T2/M21-M23。
  //    码单源 packages/vviewer-core/src/tree/errors.ts 四清单；求值缝 =
  //    dispatch/errors.ts setCodedErrorText（mountsSync.ts 注入 tLoose）。键 =
  //    `errors.<code>` 派生；git/s3/dav 域值=原 mounts.err.* 注入缝 zh 串逐字节
  //    等价（e2e TSE/GITX 锚不翻），tree 域值=原 core 中文硬编码逐字节等价。
  //    git 401/404 与 dav 401 提示段内嵌进模板（原 seam 拼装面随缝废除），detail
  //    只装语言中立的采样体段）——
  'errors.git.rate-limited-github': 'GitHub API 限速：额度已用尽（匿名 60 次/小时，配置访问令牌 PAT 后 5000 次/小时），请配置令牌后重试',
  'errors.git.rate-limited-gitlab': 'GitLab 请求限速：请稍后重试或配置访问令牌',
  'errors.git.auth-failed-github': 'GitHub 请求失败: HTTP {status}（认证失败：令牌无效或无权访问该资源）',
  'errors.git.auth-failed-gitlab': 'GitLab 请求失败: HTTP {status}（认证失败：令牌无效或无权访问该资源）',
  // 404 单键双平台共用（候选 2 C2 合并）：平台词经 {platform} 参数注入，
  // 渲染串与拆分前逐字节等价（e2e GITX 锚不翻）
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

  // —— dispatch 域码目录（errors.dispatch.*：core dispatcher.ts 选路失败 / 调用方
  //    违约码上行——design 2026-11-28 Task 3/M21-M23。码单源
  //    packages/vviewer-core/src/errors.ts；求值缝 = dispatch/errors.ts
  //    setCodedErrorText（mountsSync.ts 注入 tLoose）。unsupported-type/ext 两键 =
  //    原 errors.route.* seam 注入值逐字节迁移（M23 seam 废除，旧键删除）；
  //    `dispatch.read-failed`（DispatchReadError）不上键——message 承载底层求值串，
  //    上键会擦除 detail）——
  'errors.dispatch.unsupported-type': '不支持的文件类型（无扩展名且无法识别内容）',
  'errors.dispatch.unsupported-ext': '不支持的扩展名 ".{ext}"',
  'errors.dispatch.buffer-or-read-required': 'dispatch 需要 buffer 或 opts.read',

  // —— compute/search 域码目录（errors.compute.* / errors.search.*：core
  //    compute/remote.ts 响应解码与 compute/search.ts grep 链码上行——design
  //    2026-11-28 Task 3。zh 值 = 原 core 中文硬编码逐字节等价，插值 → {param} 占位；
  //    现行消费面经 router 折叠面（ComputeResult.error 拍平 message）直达错误卡 /
  //    搜索面板 status，键先落单源映射，消费面升级时零目录改动。`compute.remote-failed`
  //    （RemoteComputeError）不上键——同 dispatch.read-failed 裁决）——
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
  //    TEXT_ERROR_CODES 15 码；求值缝 = core dispatch/errors.ts setCodedErrorText
  //    （mountsSync.ts 注入 tLoose）。zh 值 = 包内被替换原中文串逐字节等价，插值 →
  //    {param} 占位（同语义校验共码的模块前缀差异经 {label} params 承载，s3.http-failed
  //    先例）。降级卡/图表失败卡上屏句式缝（errors.card.degraded*/diagram*）不在本批，
  //    仍走各自 setter 缝）——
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
  //    packages/vviewer-render-archive/src/errors.ts 17 码；libarchive worker 面无我方
  //    throw（第三方 libarchive.js 英文 message 经主线程 normalizeLibarchiveError 转写
  //    挂码，M40 枚举结论见 docs/e2e/binary-hex-archive.md）。zh 值 = 包内被替换原
  //    中文串逐字节等价，插值 → {param} 占位；zip/归档两 oversize 文案主题词不同分
  //    两码（中文主题词不作 params 防 en 泄汉字）——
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
  //    worker 面两处协议违约断言经 rg 消费链判定不进 DOM 错误面，按 M21 剔除英文缺省
  //    不上键（M40 枚举判据链见 docs/e2e/binary-hex-archive.md）；HexSourceRangeError
  //    的 binary.range-less-response 为结构身份码不上键（adoptFull 内部消费，
  //    dispatch.read-failed 同款裁决）——
  'errors.binary.render-ctx-size-unknown': 'renderHex 不接受 size 未知的 ctx：size 未知来源应由 hexRenderer 先做全量回退读',
  'errors.binary.client-disposed': 'binary client 已释放',

  // —— diagram 域码目录（errors.diagram.*：render-diagram 包 4 处中文 throw 码上行——
  //    design 2026-11-28 L6 Task 5/M21。码单源 packages/vviewer-render-diagram/src/errors.ts；
  //    mermaid/vega/wavedrom 三码在 md 围栏域被 kroki 回退链吸收（降级链内部控制流，
  //    Task 4 diagram-server-no-svg 先例照收）；math 无 krokiType，katex 加载失败直上
  //    图内失败卡——消费点 vviewer-markdown pipeline 经 setMarkdownDiagramErrorText 缝
  //    注入 errorMessageOf 求值（双端装配 viewer.ts/assemble.ts）。文件域 diagramFile
  //    reasonText 缝 Task 4 已在——
  'errors.diagram.mermaid-load-failed': 'mermaid 加载失败',
  'errors.diagram.katex-load-failed': 'katex 加载失败',
  'errors.diagram.vega-render-failed': 'vega 渲染失败',
  'errors.diagram.wavedrom-render-failed': 'wavedrom 渲染失败',
  'errors.diagram.offline-engine-unavailable': '离线引擎不可用：{engine}',

  // —— doc 域码目录（errors.doc.*：render-doc 包 pdf/pptx/ooxml 3 处中文 throw 码
  //    上行——design 2026-11-28 L6 Task 5/M21。码单源 packages/vviewer-render-doc/src/errors.ts；
  //    docx 签名面原 {kind} 插值仅 docx 单调用方，中文主题词不作 params 故整串单键
  //    （Task 10 拼接形态裁决同款）；pdf-encrypted 为 2026-12-23 残余收口批 Task 16
  //    B-17 补——口令输入非目标，错误卡明示不支持——
  'errors.doc.pdf-read-window-failed': '读取窗段失败',
  'errors.doc.pptx-invalid': '不是有效的 pptx（PowerPoint）文件：缺少 ppt/slides 幻灯片部件',
  'errors.doc.docx-not-ooxml': '不是有效的 docx（Word）文件：缺少 OOXML（ZIP）签名，可能是旧版 Office 格式或文件已损坏',
  'errors.doc.pdf-encrypted': 'PDF 已加密：需要密码才能打开，此查看器不支持输入密码',

  // —— foreign 域码目录（errors.foreign.*：render-foreign 包 bridge 1 处中文 throw
  //    码上行——design 2026-11-28 L6 Task 5/M21。码单源
  //    packages/vviewer-render-foreign/src/errors.ts；TypeError 实例身份保留（bridge.test
  //    instanceof 锚），码/params 字段补挂——
  'errors.foreign.render-args-incomplete': 'foreign render 参数不完整（buffer/target/source/det 必填）',

  // —— md 域码目录（errors.md.*：vviewer-markdown 包 pipeline 6 处降级链 throw +
  //    kroki/official 错误卡缺省文案码上行——design 2026-11-28 L6 Task 6/M21。码单源
  //    packages/vviewer-markdown/src/errors.ts；server/kroki-server 六码为降级链内部
  //    控制流（消息被降级 catch 吞），Task 5 text.diagram-server-no-svg 先例照收（域
  //    对齐 render-text 双生码，两串逐字节同文）；kroki-failed/kroki-official-failed/
  //    official-failed 三码经 markdownDiagramErrorText 缝（Task 5 设缝，双端注入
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
  //    校验结果对象非 throw——reason=码 + params 承载插值，消费面 vsixImport.ts 两处
  //    `if (!v.ok)` 经 codedErrors.ts codedTextOf 求值。zh 值 = 包内被替换原中文串
  //    逐字节等价，插值 → {param} 占位。结构身份码 highlight.canceled 不上键（取消
  //    错误全消费点静默丢弃，上键即虚胖——见包内 errors.ts 头注）——
  'errors.highlight.theme-not-object': '主题 JSON 须为对象',
  'errors.highlight.theme-name-required': 'name 必填且非空',
  'errors.highlight.theme-type-invalid': 'type 须为 dark/light/hc-black/hc-light，收到 {type}',
  'errors.highlight.theme-empty': 'colors 与 tokenColors 至少其一非空',
  'errors.highlight.icon-theme-not-object': '图标主题 JSON 须为对象',
  'errors.highlight.icon-theme-definitions-empty':
    'iconDefinitions 过滤后为空（须至少一个 fontCharacter 单字符且引用完整的定义）',
  // —— kroki img error 回退终态文案（errors.text.kroki-*：render-text diagramFile
  // mountKroki fallToSource 两处模板串码化——closure Task 12 扩展 A，T4 漏网补码。
  // face 直达 .vv-error-detail，经 errorMessageOf 有码缝求值（mountsSync 装配注入）；
  // zh 值与被替换的字面量**逐字节等价**，{id} 槽 = diagram.id）——
  'errors.text.kroki-failed': 'kroki 渲染失败（图片加载错误）：{id}',
  'errors.text.kroki-official-failed': 'kroki 与官方服务器渲染失败（图片加载错误）：{id}',

  // —— GPL 可选 CAD / 3D 渲染器加载（errors.gplRenderers.*：gplRenderers.ts loader
  //    错误——manifest 拉取失败 / 整包清单非法 / core 版本不匹配 / 入口加载或导出
  //    校验失败；loadFailed 末尾含刷新提示：chunk 级失败受浏览器 module map 缓存
  //    约束，同页重试不保证恢复，刷新后全部模块重新解析）——
  'errors.gplRenderers.manifestFailed': '无法加载 GPL 可选渲染器清单：{base}',
  'errors.gplRenderers.invalidManifest': 'GPL 可选渲染器包清单不合法：{reason}',
  'errors.gplRenderers.coreMismatch': 'GPL 可选渲染器包与当前版本不兼容（期望 {expected}，实际 {actual}）',
  'errors.gplRenderers.loadFailed': 'GPL 可选渲染器加载失败：{reason}。若持续失败请刷新页面重试'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
