// en.ts — 扩展 i18n 目录（英文侧）。spec H T2。
//
// 键集与 zh-CN 逐键对齐（编译期由 `Record<keyof typeof zhCN, string>` 锁——键集不等即
// 编译报错；运行期另有 i18n.test.ts 的键集与占位符集合断言双锁）。
//
// 占位符纪律：与 zh-CN 侧同名同集合（{name} 双侧同名）。
import type { zhCN } from './zh-CN';

export type EnMessages = Record<keyof typeof zhCN, string>;

export const en: EnMessages = {
  // shell
  'shell.panel.tocTitle': 'Outline',
  'shell.panel.tocToggle': 'Outline panel',
  'shell.panel.tocEmpty': 'This document has no outline',
  'shell.panel.engineBadge': 'Highlight engine: {engine}',
  'shell.engine.workerFailed': 'Highlight engine unavailable, fell back to hljs ({reason})',
  'shell.engine.initTimeout': 'Highlight engine init timed out, fell back to hljs',

  // viewer
  'viewer.document.tooLarge': 'File exceeds {limit}; open it with the native VSCode editor instead',
  // —— registry label（内置渲染器；web 侧 BUILTIN_LABEL_KEYS 的扩展侧同表，L1 族①；
  //    en 直译——此前 en 下渲染出中文，错误卡 open-as 动作钮中英混排）——
  'viewer.renderer.code': 'Code / Text',
  'viewer.renderer.html': 'HTML preview',
  'viewer.renderer.image': 'Image',
  'viewer.renderer.av': 'Audio / Video',
  'viewer.renderer.docx': 'Word document (simplified view)',
  'viewer.renderer.xlsx': 'Excel spreadsheet (simplified view)',
  'viewer.renderer.pptx': 'PowerPoint (text outline)',
  'viewer.renderer.hex': 'Binary',
  'viewer.renderer.archive': 'Archive',
  // 10th key (L1 family ① extension B): errorRenderer registered label（en 直译）
  'viewer.renderer.error': 'Error',

  // —— foreign 20 组渲染器 label（viewer.renderer.foreign-*，id 即键尾；web 侧同表）——
  'viewer.renderer.foreign-email': 'Email',
  'viewer.renderer.foreign-epub': 'Ebook',
  'viewer.renderer.foreign-ofd': 'OFD document',
  'viewer.renderer.foreign-chm': 'CHM help document',
  'viewer.renderer.foreign-word': 'Word document (layout)',
  'viewer.renderer.foreign-presentation': 'Presentation',
  'viewer.renderer.foreign-spreadsheet': 'Spreadsheet',
  'viewer.renderer.foreign-iwork': 'iWork document',
  'viewer.renderer.foreign-hangul': 'Hangul document',
  'viewer.renderer.foreign-wordperfect': 'WordPerfect document',
  'viewer.renderer.foreign-data': 'Data & fonts',
  'viewer.renderer.foreign-design': 'Adobe design',
  'viewer.renderer.foreign-image': 'Extended images',
  'viewer.renderer.foreign-geo': 'Geospatial data',
  'viewer.renderer.foreign-typst': 'Typst typesetting',
  'viewer.renderer.foreign-dicom': 'DICOM imaging',
  'viewer.renderer.foreign-signature': 'E-signatures',
  'viewer.renderer.foreign-eda': 'EDA circuits',
  'viewer.renderer.foreign-drawing': 'Draw.io diagrams',
  'viewer.renderer.foreign-midi': 'MIDI music',

  // notice
  'notice.export.saved': 'Exported to {path}',
  'notice.export.failed': 'Export failed: {reason}',
  'notice.export.cancelled': 'Export cancelled',
  'notice.settings.applied': 'Settings applied',
  'notice.settings.languageOverride': 'Language-specific settings for {lang} are in effect',
  'notice.file.missing': 'File not found: {path}',

  // —— 嵌套附件 / foreign 桥接（Task 10）——
  'viewer.nested.storeLabel': 'Nested attachment',
  'viewer.foreign.noHandler': 'file-viewer renderer has no ".{ext}" handler ({name})',
  'viewer.foreign.shpGuard':
    'Shapefile needs sibling .shx/.dbf/.prj sidecar files, which a single-file source cannot provide; open it from a folder containing them instead',
  // —— 嵌套附件另存反馈（save-attachment 通道）——
  'viewer.foreign.assetsUnavailable': 'Failed to load foreign assets: {package} ({reason})',
  'notice.attachment.saved': 'Attachment saved to {path}',
  'notice.attachment.cancelled': 'Attachment save cancelled',
  'notice.attachment.failed': 'Failed to save attachment: {reason}',

  // —— active theme JSON injection / panel restore placeholder (Task 11) ——
  'notice.grammar.unavailable': 'Grammar for {lang} is unavailable, fell back to hljs ({reason})',
  'notice.theme.fallback': 'Failed to inject active theme JSON; fell back to default theme tokens ({reason})',
  'viewer.placeholder.restoreTitle': 'Unable to restore document panel',
  'viewer.placeholder.restoreDetail': 'Document {path} does not exist or cannot be read. Reopen it from the Explorer.',
  'viewer.placeholder.restoreUnknown':
    'The document path to restore could not be determined. Reopen the file from the Explorer.',

  // errors
  'errors.theme.json-parse': 'Failed to parse theme JSON: {message}',
  'errors.theme.no-token-colors': 'Theme JSON has no usable tokenColors rules',
  'errors.render.failed': 'Rendering failed',
  // 错误卡族（core dispatch 错误卡的标题 / meta 行片段 / 动作钮文案与选路失败 detail；
  // 包内英文缺省 + 注入缝，扩展侧恒注入本目录值）
  'errors.card.title': 'Unable to preview this file',
  'errors.card.metaNoExt': 'no extension',
  'errors.card.metaExt': 'extension ".{ext}"',
  'errors.card.metaBinary': '· detected as binary',
  'errors.card.retry': 'Retry',
  'errors.card.openAs': 'Open as {label}',
  'errors.card.openAsPlainText': 'Open as plain text',
  'errors.card.openAsHex': 'Open as hex',
  // 错误卡族 · render-text 域（超大输入降级卡 / 图表失败卡 / 图表降级卡；包内英文
  // 缺省 + 注入缝，扩展侧恒注入本目录值；{mode} = 降级视图标签的**显示词**（本目录
  // errors.card.view* 给出；包内只传稳定标识 'source' / 'plainText'，显示词按
  // locale 派生——键化后 en locale 不再混排中文））
  'errors.card.degradedTitle': 'File is too large, degraded display',
  'errors.card.degradedDetail':
    'File exceeds {size}MB, rich text rendering was skipped (to avoid blocking), degraded to {mode} view (code view / plain text).',
  'errors.card.viewSource': 'source',
  'errors.card.viewPlainText': 'plain text',
  'errors.card.diagramFailedTitle': 'Diagram rendering failed, fell back to source view',
  'errors.card.diagramOversizeTitle': 'Diagram file is too large, degraded display',
  'errors.card.diagramOversizeDetail':
    'File exceeds {size}MB, diagram rendering was skipped (to avoid blocking), degraded to source view.',
  // 错误卡族 · markdown 域（超大输入降级为纯文本视图的提示卡；包内英文缺省 + 注入缝，
  // 扩展侧恒注入本目录值；{size} = 大小门阈值（MB））
  'errors.card.mdDegradedTitle': 'File is too large, degraded display',
  'errors.card.mdDegradedDetail':
    'File exceeds {size}MB, rich text rendering was skipped (to avoid blocking), degraded to plain text view.',
  // 错误卡族 · render-media 域（媒体播放失败 detail 句式 / 本地 m3u8 不可播放；包内英文
  // 缺省 + 注入缝，扩展侧恒注入本目录值）。L6 Task 6：{message} 槽改载 media 域码或运行
  // 期非码 message——码形态由装配 getter 分流缝内求值（errors.media.* 段）；
  // mediaDecodeFailed/svgParseFailed 两键随 M23 seam 废除删除
  'errors.card.mediaPlaybackFailed': 'Unable to play this media: {message}',
  // media 域码目录（en 直译；键集/占位符与 zh 侧一致，扩展 i18n 机检锁）
  'errors.media.err-aborted': 'Playback aborted (MEDIA_ERR_ABORTED)',
  'errors.media.err-network': 'Network error (MEDIA_ERR_NETWORK)',
  'errors.media.err-decode': 'Decoding failed: file corrupted or encoding unsupported (MEDIA_ERR_DECODE)',
  'errors.media.err-src-unsupported': 'Media source unreachable or format unsupported (MEDIA_ERR_SRC_NOT_SUPPORTED)',
  'errors.media.err-unknown': 'Unknown error',
  'errors.media.mse-unsupported': 'The current browser does not support MSE; HLS playback unavailable',
  'errors.media.decode-failed': 'Image decoding failed: data is corrupted or the format is not supported',
  'errors.media.svg-parse-failed': 'SVG parsing failed',
  // Local HLS guard (closure Task 11 T6 carry: static seam abolished in favor of a
  // code — resolved via errorMessageOf; en value matches the abolished seam's text)
  'errors.media.local-hls-unsupported':
    'Playing local HLS (m3u8) files is not supported: open this file through a connected server',
  'errors.link.openExternalFailed': 'Failed to open the external link',
  'errors.common.unknown': 'An unknown error occurred',

  // —— tree 族码目录（en 直译；键集/占位符与 zh 侧一致，扩展 i18n 机检锁）——
  'errors.git.rate-limited-github': 'GitHub API rate limit exceeded: quota used up (anonymous 60 req/h; 5000 req/h with a PAT), configure a token and retry',
  'errors.git.rate-limited-gitlab': 'GitLab request rate limited: retry later or configure a token',
  'errors.git.auth-failed-github': 'GitHub request failed: HTTP {status} (authentication failed: check token validity and access scope)',
  'errors.git.auth-failed-gitlab': 'GitLab request failed: HTTP {status} (authentication failed: check token validity and access scope)',
  // 404 single key shared by both platforms (candidate 2 C2 merge): the platform word is injected via the {platform} param
  'errors.git.not-found': '{platform} request failed: HTTP {status} (repo, ref or path not found: check owner/repo/ref/prefix)',
  'errors.git.http-failed-github': 'GitHub request failed: HTTP {status}{detail}',
  'errors.git.http-failed-gitlab': 'GitLab request failed: HTTP {status}{detail}',
  'errors.git.github-cors-failure': 'GitHub direct mount failed: network unreachable (api.github.com always supports CORS)',
  'errors.git.gitlab-cors-failure': 'GitLab direct mount failed: instance CORS not configured or network unreachable (self-hosted instance requires the admin to allow this origin and the GET method)',
  'errors.git.github-dir-truncated': 'GitHub tree listing incomplete: directory-level truncated (listing cut off, cannot continue)',
  'errors.git.github-bfs-limit': 'GitHub tree listing incomplete: BFS directory requests exceeded 1000 (listing cut off, cannot continue)',
  'errors.git.gitlab-truncated': 'GitLab tree listing exceeds 20000 entries (listing cut off, cannot continue)',
  'errors.git.gitlab-project-id-missing': 'GitLab project response missing numeric id (project={project})',
  'errors.git.github-commit-sha-missing': 'GitHub commits API response missing sha (ref={ref})',
  'errors.git.gitlab-tree-not-array': 'GitLab tree API response is not an array',
  'errors.git.gitlab-commit-id-missing': 'GitLab commits API response missing id (ref={ref})',
  'errors.s3.webcrypto-missing': 'WebCrypto unavailable: S3 direct signing requires HTTPS or a localhost environment',
  'errors.s3.cors-failure': 'S3 direct mount failed: bucket CORS not configured or network unreachable',
  'errors.s3.virtual-host-ip': 'S3 virtual-host addressing is not supported for IP endpoints: {endpoint} (bucket {bucket}) — use path-style addressing',
  'errors.s3.virtual-host-invalid': 'S3 virtual-host addressing is misconfigured: {endpoint} (bucket {bucket}) — the bucket-qualified URL is invalid; use path-style addressing',
  'errors.s3.truncated': 'S3 listing truncated: server reported more results but provided no continuation token (listing incomplete, cannot continue)',
  'errors.s3.pagination-limit': 'S3 listing pagination exceeded the limit ({max} pages)',
  'errors.s3.direct-timeout': 'Direct request timed out (30s): {url}',
  'errors.s3.http-failed': '{label} request failed: HTTP {status}{detail}',
  'errors.dav.http-failed': 'WebDAV request failed: HTTP {status}{detail}',
  'errors.dav.auth-failed': 'WebDAV request failed: HTTP {status} (authentication failed: check username/password){detail}',
  'errors.dav.cors-failure': 'WebDAV direct mount failed: server CORS not configured or network unreachable',
  'errors.tree.remote-timeout': 'Server request timed out (30s): {base}{apiPath}',
  'errors.tree.remote-http-failed': 'Server request failed: HTTP {status}{detail}',
  'errors.tree.remote-http-failed-path-hint': 'Server request failed: HTTP {status}{detail} (the base address has a path suffix — make sure the API endpoint was not pasted as the address)',
  'errors.tree.unknown-path': 'Unknown path: {path}',
  'errors.tree.http-fetch-failed': 'HTTP {status} failed to fetch {url}',
  'errors.tree.html-fallback': 'HTTP 200 returned text/html: suspected directory or 404 page ({url})',
  'errors.tree.parent-not-dir': 'Parent of {seg} in path {path} is not a directory',
  'errors.tree.path-not-found': 'Path not found: {path}',
  'errors.tree.not-directory': '{path} is not a directory',
  'errors.tree.not-file': '{path} is not a file',

  // —— dispatch/compute/search 域码目录（design 2026-11-28 Task 3：码单源 core
  //    src/errors.ts；键 = `errors.<code>` 派生，与 apps/web 同键同值；en 值由 zh
  //    直译（M38）；dispatch.read-failed / compute.remote-failed 不上键）——
  'errors.dispatch.unsupported-type': 'Unsupported file type (no extension and content could not be recognized)',
  'errors.dispatch.unsupported-ext': 'Unsupported extension ".{ext}"',
  'errors.dispatch.buffer-or-read-required': 'dispatch requires buffer or read',
  'errors.compute.response-not-object': 'Remote highlight response is not a JSON object',
  'errors.compute.captures-missing': 'Remote highlight response is missing the captures string table',
  'errors.compute.intervals-missing': 'Remote highlight response is missing the intervals array',
  'errors.compute.interval-malformed': 'Remote highlight response interval is malformed: {detail}',
  'errors.compute.capture-index-out-of-range': 'Remote highlight response capture index out of range: {index}',
  'errors.search.invalid-regex': 'Invalid regular expression: {query}',
  'errors.search.http-failed': 'Server search failed: HTTP {status}',
  'errors.search.no-stream': 'Server search response has no content stream',

  // —— text 域码目录（errors.text.*：render-text 包 throw 链码上行——design
  //    2026-11-28 L6 Task 4/M23；键 = `errors.<code>` 派生，与 apps/web 同键同值；
  //    en 值由 zh 直译）——
  'errors.text.block-size-invalid': '{label}: blockSize must be a positive integer, got {blockSize}',
  'errors.text.max-blocks-invalid': '{label}: maxBlocks must be a positive integer, got {maxBlocks}',
  'errors.text.block-out-of-range': 'blockStream: block {index} exceeds the full base ({size} bytes)',
  'errors.text.block-not-ready': 'blockStream: block {index} is not ready (call ensureBlock(i) before block(i))',
  'errors.text.block-short-read': 'blockStream: block {index} read returned {got} bytes, short of {expected} (short-read violation from a size-known source)',
  'errors.text.block-index-invalid': 'blockStream: block index must be a non-negative integer, got {index}',
  'errors.text.block-beyond-end': 'blockStream: block {index} is beyond the last block (size {size}, {blocks} blocks in total)',
  'errors.text.block-past-eof': 'blockStream: file already ended at block {lastBlock} (short read confirmed), block {index} does not exist',
  'errors.text.code-max-line-bytes-invalid': 'createCodeIndex: maxLineBytes must be a positive integer or Infinity, got {maxLineBytes}',
  'errors.text.jsonl-max-line-bytes-invalid': 'createJsonlIndex: maxLineBytes must be a positive integer, got {maxLineBytes}',
  'errors.text.index-state-invalid': '{label}: state was not produced by this module (missing internal scan state)',
  'errors.text.diagram-server-no-svg': 'Server-side diagram render failed: response has no svg',
  'errors.text.diagram-kroki-no-svg': 'Kroki server-side relay failed: response has no svg',
  'errors.text.diagram-empty-result': 'Diagram engine returned an empty result',
  'errors.text.diagram-type-unknown': 'diagramFile: mapping type "{type}" is not in the diagram registry',

  // —— archive 域码目录（errors.archive.*：render-archive zipStore/libarchiveStore
  //    throw-chain codes — design 2026-11-28 L6 Task 5/M21；键 = `errors.<code>` 派生，
  //    与 apps/web 同键同值；en 值由 zh 直译，占位符逐键相等（机检④）——
  'errors.archive.entry-encrypted': 'Encryption not supported for preview: this entry is encrypted',
  'errors.archive.zip-central-directory-missing': 'Unable to locate the zip central directory',
  'errors.archive.zip64-encrypted-unsupported': 'ZIP64-format encrypted zip is not supported yet',
  'errors.archive.zip-central-directory-corrupt': 'zip central directory is corrupt',
  'errors.archive.zip-oversize': 'zip exceeds the 200MB limit ({mb}MB), not parsing in memory',
  'errors.archive.archive-oversize': 'Archive exceeds the 200MB limit ({mb}MB), not parsing in memory',
  'errors.archive.dir-entry-unreadable': 'Directory entries cannot be read: {path}',
  'errors.archive.nesting-depth-exceeded': 'Nesting depth exceeded: recursive preview supports at most {max} levels',
  'errors.archive.path-not-found': 'Unknown path: {path}',
  'errors.archive.store-closed': 'The archive has been closed; entries can no longer be read',
  'errors.archive.format-unrecognized': 'Unrecognized archive format (supported: zip/tar/tar.gz/tgz/tbz2/xz/7z/rar)',
  'errors.archive.format-unrecognized-or-empty': 'Unrecognized archive format (supported: zip/tar/tar.gz/tgz/tbz2/xz/7z/rar) or the archive is empty',
  'errors.archive.whole-encrypted': 'This archive is encrypted and cannot be previewed (decrypt and extract it first)',
  'errors.archive.open-timeout': 'Opening the archive timed out ({sec}s): the libarchive worker failed to initialize or format parsing is stuck',
  'errors.archive.encrypt-check-timeout': 'Encryption detection timed out',
  'errors.archive.list-timeout': 'Entry listing timed out',
  'errors.archive.extract-timeout': 'Entry extraction timed out: {path}',

  // —— binary 域码目录（errors.binary.*：render-binary main-thread throw-chain codes；
  //    worker-face protocol-violation asserts excluded per M21（M40 enumeration）；
  //    binary.range-less-response structural code not keyed ——
  'errors.binary.render-ctx-size-unknown': 'renderHex does not accept a ctx with unknown size: size-unknown sources should fall back to a full read in hexRenderer first',
  'errors.binary.client-disposed': 'binary client disposed',

  // —— diagram 域码目录（errors.diagram.*：render-diagram throw-chain codes；the
  //    katex code surfaces via the setMarkdownDiagramErrorText seam injecting
  //    errorMessageOf ——
  'errors.diagram.mermaid-load-failed': 'Failed to load mermaid',
  'errors.diagram.katex-load-failed': 'Failed to load katex',
  'errors.diagram.vega-render-failed': 'vega render failed',
  'errors.diagram.wavedrom-render-failed': 'wavedrom render failed',
  'errors.diagram.offline-engine-unavailable': 'Offline engine unavailable: {engine}',

  // —— doc 域码目录（errors.doc.*：render-doc pdf/pptx/ooxml throw-chain codes；
  //    docx signature message folds its single-caller kind into one full-sentence key ——
  'errors.doc.pdf-read-window-failed': 'Failed to read window segment',
  'errors.doc.pptx-invalid': 'Not a valid pptx (PowerPoint) file: the ppt/slides slide part is missing',
  'errors.doc.docx-not-ooxml': 'Not a valid docx (Word) file: the OOXML (ZIP) signature is missing; it may be a legacy Office format or the file is corrupt',
  'errors.doc.pdf-encrypted': 'This PDF is encrypted: a password is required to open it, and this viewer does not support password input',

  // —— foreign 域码目录（errors.foreign.*：render-foreign bridge throw-chain code ——
  'errors.foreign.render-args-incomplete': 'foreign render arguments incomplete (buffer/target/source/det are required)',

  // —— md 域码目录（en 直译；键集/占位符与 zh 侧一致，扩展 i18n 机检锁）——
  'errors.md.server-not-connected': 'Not connected to a server; server-side diagram rendering unavailable',
  'errors.md.server-http-failed': 'Server-side diagram rendering failed: HTTP {status}',
  'errors.md.server-no-svg': 'Server-side diagram rendering failed: response has no svg',
  'errors.md.kroki-server-not-connected': 'Not connected to a server; kroki server-side proxy rendering unavailable',
  'errors.md.kroki-server-http-failed': 'kroki server-side proxy failed: HTTP {status}',
  'errors.md.kroki-server-no-svg': 'kroki server-side proxy failed: response has no svg',
  'errors.md.kroki-failed': 'kroki rendering failed ({lang})',
  'errors.md.kroki-official-failed': 'kroki and official server rendering failed ({lang})',
  'errors.md.official-failed': 'Official server rendering failed ({lang})',

  // —— highlight 域码目录（en 直译；键集/占位符与 zh 侧一致，扩展 i18n 机检锁；
  //    码单源 packages/vviewer-highlight/src/errors.ts theme 校验族）——
  'errors.highlight.theme-not-object': 'Theme JSON must be an object',
  'errors.highlight.theme-name-required': 'name is required and must be non-empty',
  'errors.highlight.theme-type-invalid': 'type must be dark/light/hc-black/hc-light, got {type}',
  'errors.highlight.theme-empty': 'colors and tokenColors: at least one must be non-empty',
  'errors.highlight.icon-theme-not-object': 'Icon theme JSON must be an object',
  'errors.highlight.icon-theme-definitions-empty':
    'iconDefinitions is empty after filtering (at least one definition with a single-character fontCharacter and a complete reference is required)',

  // hex —— hex 渲染面板 UI 文案（en 直译；键集/占位符与 zh 侧一致，扩展 i18n 机检锁；
  // L1 族③ closure Task 9：包内英文缺省 + setHexUiTexts 单缝，扩展侧 assembleViewer
  // 恒注入本目录值。en 值与包内缺省英文同文）——
  'hex.toolbar.gotoPlaceholder': 'Go to (0x10 or 16)',
  'hex.toolbar.gotoAria': 'Go to offset',
  'hex.toolbar.searchPlaceholder': 'Search (hex or text)',
  'hex.toolbar.searchAria': 'Search (hex bytes or text)',
  'hex.toolbar.caseToggleAria': 'Match case (text search only)',
  'hex.toolbar.prevHitAria': 'Previous match',
  'hex.toolbar.nextHitAria': 'Next match',
  'hex.toolbar.cancel': 'Cancel',
  'hex.toolbar.windowReadFailed': 'Window read failed',
  'hex.status.jumpedToEnd': 'Jumped to end of file',
  'hex.status.noHits': 'No matches',
  'hex.status.hitIndexed': '{index}/{total} hits',
  'hex.status.hitTotal': '{total} hits',
  'hex.status.truncatedSuffix': ' (truncated)',
  'hex.status.searchReadFailed': 'Search data read failed',
  'hex.status.evenDigitsRequired': 'Hex digit count must be even',
  'hex.status.cancelled': 'Cancelled',
  'hex.struct.summary': 'Structure',
  'hex.struct.truncatedSuffix': ' (parse timed out, structure incomplete)',
  'hex.struct.rootStatus': '{size} · {name}',
  'hex.struct.unknownBinary': '{size} · Unknown binary',
  'hex.struct.parseFailed': '{size} · Structure parse failed',

  // doc —— vviewer-render-doc 包 pdf/xlsx/pptx 三渲染器部件 UI 文案（en 直译；键集/
  // 占位符与 zh 侧一致，扩展 i18n 机检锁；L1 族③ closure Task 10：包内英文缺省 +
  // setPdfUiTexts / setXlsxUiTexts / setPptxUiTexts per-文件单缝，扩展侧 assembleViewer
  // 恒注入本目录值。en 值与包内缺省英文同文）——
  'doc.pdf.pageIndicator': 'Page {current} / {total}',
  'doc.pdf.zoomOut': 'Zoom out',
  'doc.pdf.zoomIn': 'Zoom in',
  'doc.pdf.fitAria': 'Fit to width',
  'doc.pdf.fitTitle': 'Fit to width',
  'doc.xlsx.emptySheet': '(empty worksheet)',
  'doc.xlsx.rowsTruncated': '{total} rows total, showing first {limit}',
  'doc.xlsx.colsTruncated': '{total} columns total, showing first {limit}',
  'doc.xlsx.notePrefix': 'Content truncated: ',
  'doc.pptx.notice': 'Text outline view: slide text only, original layout not reproduced',
  'doc.pptx.pageHeading': 'Page {page}',
  'doc.pptx.emptyPage': '(no text on this page)',

  // text —— vviewer-render-text 包 jsonl/code/切钮 UI 文案（en 直译；键集/占位符与
  // zh 侧一致，扩展 i18n 机检锁；L1 族③ closure Task 11：包内英文缺省 +
  // setJsonlUiTexts / setCodeUiTexts 单缝与 setHtmlViewToggleLabel /
  // setDiagramViewToggleLabel / setHtmlFrameTitle 稳定标识缝，扩展侧 assembleViewer
  // 恒注入本目录值。en 值与包内缺省英文同文）——
  'text.view.render': 'Render',
  'text.view.source': 'Source',
  'text.html.frameTitle': '{name} render preview',
  'text.jsonl.streamLimitSuffix': ' · Streaming limit reached; consider opening as hex',
  'text.jsonl.statusTitle': 'Failed lines are counted progressively while scrolling',
  'text.jsonl.failedBadge': ' · {count} line(s) failed to parse',
  'text.jsonl.badgeParseFailed': 'Parse failed',
  'text.jsonl.badgeLineTruncated': 'Line too long, truncated (first 64KB)',
  'text.jsonl.badgeLineOversize': 'Line too large (>1MB)',
  'text.jsonl.capNotice': 'Display truncated ({count} lines)',
  'text.jsonl.expandAll': 'Expand all',
  'text.jsonl.totalLines': '{count} lines in total',
  'text.jsonl.loadedLines': '{count} lines loaded',
  'text.code.plainNotice': 'File exceeds {mb}MB, shown as plain text with virtual scrolling (no syntax highlighting)',
  'text.code.lazyNotice': 'File exceeds {mb}MB, lazy highlighting for the visible region (parsed incrementally while scrolling; coloring follows shortly)',
  'text.code.streamLimitNotice': 'File exceeds {mb}MB, streaming render limit reached (index stopped advancing); consider opening as hex',
  'text.code.scanPercent': 'Scanning {percent}%',
  'text.code.scanKb': 'Scanning · {kb} KB scanned',
  'text.code.scanHitsSuffix': ' ({hits} hits)',
  'text.code.errorMetaName': 'Code',

  // lightbox —— markdown 灯箱控制钮 aria-label（en 直译；键集/占位符与 zh 侧一致，
  // 扩展 i18n 机检锁；L1 族③ closure Task 11：包内英文缺省 + setLightboxUiTexts
  // 单缝，扩展侧 assembleViewer 恒注入本目录值。en 值与包内缺省英文同文）——
  'lightbox.aria.prev': 'Previous image',
  'lightbox.aria.next': 'Next image',
  'lightbox.aria.zoomOut': 'Zoom out',
  'lightbox.aria.zoomIn': 'Zoom in',
  'lightbox.aria.reset': 'Reset view',
  'lightbox.aria.close': 'Close',

  // sanitize —— 外域拦截 img 的 title（en 直译；键集/占位符与 zh 侧一致；L1 族③
  // closure Task 11：包内英文缺省 + setBlockedExternalImageTitle 单缝，扩展侧
  // assembleViewer 恒注入本目录值。en 值与包内缺省英文同文）——
  'sanitize.img.blockedTitle': 'External image blocked: {host}',

  // av —— render-media ArtPlayer notice / fatal 句式（en 直译；键集/占位符与 zh 侧
  // 一致，扩展 i18n 机检锁；L1 族③ closure Task 11：包内英文缺省 + 三缝，扩展侧
  // assembleViewer 恒注入本目录值。en 值与包内缺省英文同文）——
  'av.notice.loaderFailed': 'Stream player failed to load: {message}',
  'av.fatal.hls': 'HLS stream error: {details}',
  'av.fatal.hlsUnknown': 'HLS stream error: unknown error',
  'av.fatal.mpegts': 'Stream playback error ({errorType}); playback stopped',
  // md —— markdown pipeline UI texts (en literal translation; key set / placeholders
  // mirror the zh side, locked by the extension i18n machine checks; L1 族④ closure
  // Task 12: package-internal English defaults + setMarkdownUiTexts single seam,
  // assembleViewer always injects catalog values. en values match the package
  // defaults verbatim) —
  'md.ui.copyTitle': 'Click to copy code',
  'md.ui.copyLabel': 'Copy',
  'md.ui.copiedLabel': 'Copied',
  'md.ui.copyFailedLabel': 'Copy failed',
  'md.ui.diagramLabel': 'Diagram',
  'md.ui.sourceLabel': 'Source',
  'md.ui.externalMediaTitle': 'External media: {host} (click to play to start the request)',
  'md.ui.wikilinkUnsupportedTitle': 'Cross-file wikilinks are not supported',
  'md.ui.lazyVideo': 'Load video',
  'md.ui.lazyAudio': 'Load audio',
  'md.ui.lazyImage': 'Load image',
  'md.ui.lazyLoadAria': '{label}: {host}',
  'md.ui.tocTitle': 'Table of contents',
  // errors — kroki img error fallback terminal texts (errors.text.kroki-*: render-text
  // diagramFile mountKroki fallToSource two template literals codified — closure Task 12
  // extension A; resolved via ⑨⁺ setCodedErrorText coded seam; {id} slot = diagram.id) —
  'errors.text.kroki-failed': 'kroki rendering failed (image load error): {id}',
  'errors.text.kroki-official-failed': 'kroki and official server rendering failed (image load error): {id}'
};
