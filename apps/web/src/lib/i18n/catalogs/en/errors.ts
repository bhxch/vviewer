// catalogs/en/errors.ts — errors 域 en 目录（D15：全量覆盖，占位符与 zh 一致；
// Task 10 域 G 收尾扩容同步）。
export const domain = 'errors' as const;

export const messages = {
  'errors.renderFailed': 'Render failed',

  // —— 错误卡族（errors.card.*：core dispatch 错误卡的标题 / meta 行片段 / 动作钮文案；
  //    errors.route.*：选路失败 detail）——
  // 包内形态：vviewer-core 零 i18n 依赖，包内英文缺省 + 注入缝（apps/web 装配时经
  // viewer.ts 注入 getter）——本域给出 en 侧渲染值（zh 侧逐字节等价于被替换的中文
  // 字面量，见 zh-CN/errors.ts 同段注释）。
  'errors.card.title': 'Unable to preview this file',
  'errors.card.metaNoExt': 'no extension',
  'errors.card.metaExt': 'extension ".{ext}"',
  'errors.card.metaBinary': '· detected as binary',
  'errors.card.retry': 'Retry',
  'errors.card.openAs': 'Open as {label}',
  'errors.card.openAsPlainText': 'Open as plain text',
  'errors.card.openAsHex': 'Open as hex',
  'errors.route.unsupportedType': 'Unsupported file type (no extension and content could not be recognized)',
  'errors.route.unsupportedExt': 'Unsupported extension ".{ext}"',

  // —— 错误卡族 · render-text 域（errors.card.degraded*：超大输入降级卡；
  //    errors.card.diagram*：图表失败卡 / 图表降级卡）——
  // 包内形态：@bhxch/vviewer-render-text 零 i18n 依赖，包内英文缺省 + 注入缝
  // （apps/web 装配时经 viewer.ts 注入 getter）——本域给出 en 侧渲染值（zh 侧逐字节
  // 等价于被替换的中文字面量，见 zh-CN/errors.ts 同段注释）。{mode} = 降级视图标签的
  // **显示词**（本域 errors.card.view* 给出；包内只传稳定标识 'source' /
  // 'plainText'，显示词按 locale 派生——键化后 en locale 不再混排中文）。
  'errors.card.degradedTitle': 'File is too large, degraded display',
  'errors.card.degradedDetail':
    'File exceeds {size}MB, rich text rendering was skipped (to avoid blocking), degraded to {mode} view (code view / plain text).',
  'errors.card.viewSource': 'source',
  'errors.card.viewPlainText': 'plain text',
  'errors.card.diagramFailedTitle': 'Diagram rendering failed, fell back to source view',
  'errors.card.diagramOversizeTitle': 'Diagram file is too large, degraded display',
  'errors.card.diagramOversizeDetail':
    'File exceeds {size}MB, diagram rendering was skipped (to avoid blocking), degraded to source view.',

  // —— 错误卡族 · markdown 域（errors.card.mdDegraded*：超大输入降级为纯文本视图）——
  // 包内形态：@bhxch/vviewer-markdown 零 i18n 依赖，包内英文缺省 + 注入缝（apps/web
  // 装配时经 viewer.ts 注入 getter）——本域给出 en 侧渲染值（zh 侧逐字节等价于被替换
  // 的中文字面量，见 zh-CN/errors.ts 同段注释）。降级视图标签（本包恒为「纯文本视图」）
  // 属包内显示标签族，遗留 L1——本域只 i18n 化句式不 i18n 化标签本体。
  'errors.card.mdDegradedTitle': 'File is too large, degraded display',
  'errors.card.mdDegradedDetail':
    'File exceeds {size}MB, rich text rendering was skipped (to avoid blocking), degraded to plain text view.',

  // —— 错误卡族 · render-media 域（errors.card.media*：图片解码失败 / 媒体播放失败）——
  // 包内形态：@bhxch/vviewer-render-media 零 i18n 依赖，包内英文缺省 + 注入缝
  // （apps/web 装配时经 viewer.ts 注入 getter）——本域给出 en 侧渲染值（zh 侧逐字节
  // 等价于被替换的中文字面量，见 zh-CN/errors.ts 同段注释）。{message} = 运行期错误
  // message（包内错误 message 族，遗留 L1——本域只 i18n 化句式不 i18n 化 message 本体）。
  'errors.card.mediaDecodeFailed': 'Image decoding failed: data is corrupted or the format is not supported',
  'errors.card.mediaPlaybackFailed': 'Unable to play this media: {message}',
  'errors.card.svgParseFailed': 'SVG parsing failed',
  'errors.card.localHlsUnsupported':
    'Playing local HLS (m3u8) files is not supported: open this file through a connected server',

  // —— 高亮链（errors.highlight.*：computeResult 兜底 / highlightClient /
  //    highlightRouter 远程高亮错误）——
  'errors.highlight.remoteFailed': 'Remote highlighting failed',
  'errors.highlight.failed': 'Highlighting failed',
  'errors.highlight.noServer': 'Not connected to a server; remote highlighting unavailable',
  'errors.highlight.needsPath': 'Remote highlighting requires the file to have a server-side path',
  'errors.highlight.http': 'Remote highlighting failed: HTTP {status}',
  'errors.highlight.cacheMissing': 'Remote highlight cache hit but local session entry is missing',

  // —— Open VSX 安装/更新（errors.openvsx.*：openVsx.ts；{id} = publisher.extension）——
  'errors.openvsx.inputEmpty': 'Enter an Open VSX identifier (publisher.extension) or link',
  'errors.openvsx.inputUnparsable': 'Cannot parse input: {input}',
  'errors.openvsx.httpsOnly': 'Only https links are supported (open-vsx.org is always https): {input}',
  'errors.openvsx.hostOnly': 'Only open-vsx.org links are supported: {input}',
  'errors.openvsx.pageUnrecognized':
    'Unrecognized open-vsx.org link (supports /extension/{p}/{e}[/v] or a direct vsix link): {input}',
  'errors.openvsx.inputUnrecognized':
    'Unrecognized input (supports publisher.extension[@version] or an open-vsx.org link): {input}',
  'errors.openvsx.installNet': 'Open VSX install failed (needs network and CORS, or import the vsix manually)',
  'errors.openvsx.installFail': 'Open VSX install failed',
  'errors.openvsx.checkNet': 'Open VSX update check failed (needs network and CORS)',
  'errors.openvsx.checkFail': 'Open VSX update check failed',
  'errors.openvsx.updateNet': 'Open VSX update failed (needs network and CORS, or import the vsix manually)',
  'errors.openvsx.updateFail': 'Open VSX update failed',
  'errors.openvsx.detail': '{prefix}: {message}',
  'errors.openvsx.httpDetail': '{prefix}: HTTP {status} (GET {url})',
  'errors.openvsx.jsonDetail': '{prefix}: response is not valid JSON ({message})',
  'errors.openvsx.tooLarge': '{prefix}: vsix exceeds the {max}MB limit ({size}MB)',
  'errors.openvsx.noManifest': 'Open VSX install failed: metadata lacks the manifest file (extension packaged correctly?): {id}',
  'errors.openvsx.noThemes': 'This extension contains no themes (contributes.themes/iconThemes both missing): {id}',
  'errors.openvsx.noDownload': 'Open VSX install failed: metadata lacks the vsix download URL: {id}',
  'errors.openvsx.noVersion': 'Open VSX install failed: metadata lacks a version: {id}',
  'errors.openvsx.checkNoVersion': 'Open VSX update check failed: metadata lacks version: {id}',
  'errors.openvsx.updateNoVersion': 'Open VSX update failed: metadata lacks version: {id}',
  'errors.openvsx.updateNoDownload': 'Open VSX update failed: metadata lacks the vsix download URL: {id}',
  'errors.openvsx.updateNoOrigin': 'Theme "{name}" has no Open VSX origin info (local imports cannot be updated)',
  'errors.openvsx.updateFailedErrors': 'Open VSX update failed: {errors}',
  'errors.openvsx.updateNoNamedTheme':
    'Open VSX update failed: no theme named "{name}" found in the package (upstream may have renamed it; delete and reinstall)',

  // —— vsix 导入管线（errors.vsix.*：vsixImport.ts 逐条错误，UI errors 列表展示）——
  'errors.vsix.notFound': 'No theme found in the extension package',
  'errors.vsix.iconNotFound': 'No icon theme found in the extension package',
  'errors.vsix.jsonParse': '{name}: failed to parse theme JSON',
  'errors.vsix.jsonTooLarge': '{name}: theme JSON exceeds the 1MB limit, skipped',
  'errors.vsix.badType': '{name}: unsupported file type (.json / .vsix only)',
  'errors.vsix.fontMissing': '{name}: missing font file {base} (icon theme fonts must be provided together), skipped',
  'errors.vsix.fontTooLarge': '{name}: font {base} exceeds the 30MB limit, skipped',
  'errors.vsix.badTypeWithFonts': '{name}: unsupported file type (.json / .vsix / font files only)',

  // —— 字体管理（errors.fonts.*：stores/fontsStore.ts 用户可见错误，FontsSection
  //    错误通道展示）——
  'errors.fonts.quota': '{message} (storage quota exceeded: go to Settings→Storage & data to free up space and retry)',
  'errors.fonts.parseFailed': 'Failed to parse font (content is not a valid font?): {message}',
  'errors.fonts.nameComma': 'Font name cannot contain commas: "{name}" (commas separate family fallback levels)',
  'errors.fonts.nameExists': 'A font named "{name}" already exists; rename it or delete the original first',
  'errors.fonts.tooLarge': 'Font file exceeds the 30MB limit ({size}MB)',
  'errors.fonts.badUrl': 'Invalid font URL: {url}',
  'errors.fonts.httpsOnly': 'Only https font URLs are supported (mixed-content defense)',
  'errors.fonts.downloadFailed': 'Font download failed (the font source must enable CORS): {message}',
  'errors.fonts.recordMissing': 'Font record not found: {id}'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
