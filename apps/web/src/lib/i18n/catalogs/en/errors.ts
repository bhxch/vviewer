// catalogs/en/errors.ts — errors 域 en 目录（D15：全量覆盖，占位符与 zh 一致；
// Task 10 域 G 收尾扩容同步）。
export const domain = 'errors' as const;

export const messages = {
  'errors.renderFailed': 'Render failed',

  // —— 错误卡族（errors.card.*：core dispatch 错误卡的标题 / meta 行片段 / 动作钮文案；
  //    选路失败 detail 原走 errors.route.* 两条 seam，Task 3 seam 废除后该面改挂
  //    dispatch 域码经有码缝求值，键见下方 dispatch 域段）——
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

  // —— 错误卡族 · render-media 域（errors.card.mediaPlaybackFailed）——
  // 包内形态：@bhxch/vviewer-render-media 零 i18n 依赖，包内英文缺省 + 注入缝
  // （apps/web 装配时经 viewer.ts 注入 getter）——本域给出 en 侧渲染值（zh 侧逐字节
  // 等价于被替换的中文字面量，见 zh-CN/errors.ts 同段注释）。{message} 槽经 L6 Task 6
  // 改载 media 域码或运行期非码 message（HLS/mpegts fatal，遗留 L1）：码形态由装配
  // getter 以 isMediaErrorCode 分流缝内求值（见下方 errors.media.* 段）；
  // mediaDecodeFailed/svgParseFailed 两键随 M23 seam 废除删除（改挂
  // errors.media.decode-failed/svg-parse-failed）。
  'errors.card.mediaPlaybackFailed': 'Unable to play this media: {message}',

  // —— media 域码目录（errors.media.*：render-media 五档播放错误映射 + MSE 守卫 +
  //    image 双 seam 废除码上行——design 2026-11-28 L6 Task 6/M21 族⑤。码单源
  //    packages/vviewer-render-media/src/errors.ts；err-* 五码形态照 MediaError DOM
  //    常量语义。求值双通道：① throw 链码经 core errorMessageOf（dispatcher 错误卡 /
  //    image.ts 超时兜底卡）；② av.ts 五档码经 setMediaPlaybackFailedText 缝 {message}
  //    槽由装配 getter 分流求值（viewer.ts/assemble.ts）；mse-unsupported 的 notice 句式
  //    属族③（Task 11 接线），码与键先行对齐——
  'errors.media.err-aborted': 'Playback aborted (MEDIA_ERR_ABORTED)',
  'errors.media.err-network': 'Network error (MEDIA_ERR_NETWORK)',
  'errors.media.err-decode': 'Decoding failed: file corrupted or encoding unsupported (MEDIA_ERR_DECODE)',
  'errors.media.err-src-unsupported': 'Media source unreachable or format unsupported (MEDIA_ERR_SRC_NOT_SUPPORTED)',
  'errors.media.err-unknown': 'Unknown error',
  'errors.media.mse-unsupported': 'The current browser does not support MSE; HLS playback unavailable',
  // Local HLS guard (closure Task 11 T6 carry: the errors.card.localHlsUnsupported
  // static seam is abolished in favor of a code — av.ts throws on local m3u8, resolved
  // via errorMessageOf; en translated from the abolished seam's injected value)
  'errors.media.local-hls-unsupported':
    'Playing local HLS (m3u8) files is not supported: open this file through a connected server',
  'errors.media.decode-failed': 'Image decoding failed: data is corrupted or the format is not supported',
  'errors.media.svg-parse-failed': 'SVG parsing failed',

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
  'errors.fonts.recordMissing': 'Font record not found: {id}',

  // —— tree 族直连/树域码目录（en 直译；键集/占位符与 zh 侧一致，聚合机检锁）——
  'errors.git.rate-limited-github': 'GitHub API rate limit exceeded: quota used up (anonymous 60 req/h; 5000 req/h with a PAT), configure a token and retry',
  'errors.git.rate-limited-gitlab': 'GitLab request rate limited: retry later or configure a token',
  'errors.git.auth-failed-github': 'GitHub request failed: HTTP {status} (authentication failed: check token validity and access scope)',
  'errors.git.auth-failed-gitlab': 'GitLab request failed: HTTP {status} (authentication failed: check token validity and access scope)',
  // 404 single key shared by both platforms (candidate 2 C2 merge): the platform
  // word is injected via the {platform} param, rendered strings byte-identical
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

  // —— dispatch 域码目录（errors.dispatch.*：core dispatcher.ts 选路失败 / 调用方
  //    违约码上行——design 2026-11-28 Task 3/M21-M23；unsupported-type/ext 两键 =
  //    原 errors.route.* seam 注入值逐字节迁移，`dispatch.read-failed` 不上键）——
  'errors.dispatch.unsupported-type': 'Unsupported file type (no extension and content could not be recognized)',
  'errors.dispatch.unsupported-ext': 'Unsupported extension ".{ext}"',
  'errors.dispatch.buffer-or-read-required': 'dispatch requires buffer or read',

  // —— compute/search 域码目录（errors.compute.* / errors.search.*：core
  //    compute/remote.ts 响应解码与 compute/search.ts grep 链码上行——design
  //    2026-11-28 Task 3；en 值由 zh 值直译（M38），`compute.remote-failed` 不上键）——
  'errors.compute.response-not-object': 'Remote highlight response is not a JSON object',
  'errors.compute.captures-missing': 'Remote highlight response is missing the captures string table',
  'errors.compute.intervals-missing': 'Remote highlight response is missing the intervals array',
  'errors.compute.interval-malformed': 'Remote highlight response interval is malformed: {detail}',
  'errors.compute.capture-index-out-of-range': 'Remote highlight response capture index out of range: {index}',
  'errors.search.invalid-regex': 'Invalid regular expression: {query}',
  'errors.search.http-failed': 'Server search failed: HTTP {status}',
  'errors.search.no-stream': 'Server search response has no content stream',

  // —— text 域码目录（errors.text.*：render-text 包 throw 链码上行——design
  //    2026-11-28 L6 Task 4/M23；en 值由 zh 值直译，占位符与 zh 逐键相等）——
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
  //    throw-chain codes — design 2026-11-28 L6 Task 5/M21；en translated from zh,
  //    placeholders per key equal to zh（聚合机检④）——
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
  //    worker-face protocol-violation asserts excluded per M21 (M40 enumeration, see
  //    docs/e2e/binary-hex-archive.md)；binary.range-less-response structural code not
  //    keyed ——
  'errors.binary.render-ctx-size-unknown': 'renderHex does not accept a ctx with unknown size: size-unknown sources should fall back to a full read in hexRenderer first',
  'errors.binary.client-disposed': 'binary client disposed',

  // —— diagram 域码目录（errors.diagram.*：render-diagram throw-chain codes；the katex
  //    code surfaces on the in-diagram failure card via the setMarkdownDiagramErrorText
  //    seam injecting errorMessageOf ——
  'errors.diagram.mermaid-load-failed': 'Failed to load mermaid',
  'errors.diagram.katex-load-failed': 'Failed to load katex',
  'errors.diagram.vega-render-failed': 'vega render failed',
  'errors.diagram.wavedrom-render-failed': 'wavedrom render failed',
  'errors.diagram.offline-engine-unavailable': 'Offline engine unavailable: {engine}',

  // —— doc 域码目录（errors.doc.*：render-doc pdf/pptx/ooxml throw-chain codes；
  //    the docx signature message folds its single-caller kind into one full-sentence
  //    key（Task 10 full-sentence ruling）; pdf-encrypted added 2026-12-23 Task 16
  //    B-17 —— password input is a non-goal, the card states it is not supported ——
  'errors.doc.pdf-read-window-failed': 'Failed to read window segment',
  'errors.doc.pptx-invalid': 'Not a valid pptx (PowerPoint) file: the ppt/slides slide part is missing',
  'errors.doc.docx-not-ooxml': 'Not a valid docx (Word) file: the OOXML (ZIP) signature is missing; it may be a legacy Office format or the file is corrupt',
  'errors.doc.pdf-encrypted': 'This PDF is encrypted: a password is required to open it, and this viewer does not support password input',

  // —— foreign 域码目录（errors.foreign.*：render-foreign bridge throw-chain code；
  //    TypeError instance identity kept, code/params attached as fields ——
  'errors.foreign.render-args-incomplete': 'foreign render arguments incomplete (buffer/target/source/det are required)',

  // —— md 域码目录（errors.md.*：vviewer-markdown pipeline 6 downgrade-chain throws +
  //    kroki/official error-card default text codes——design 2026-11-28 L6 Task 6/M21.
  //    Code single source packages/vviewer-markdown/src/errors.ts; the server/kroki-server
  //    six codes are downgrade-chain internal control flow (messages swallowed by the
  //    downgrade catches), following the Task 5 text.diagram-server-no-svg precedent
  //    (domain-aligned with the render-text twin codes); kroki-failed/kroki-official-failed/
  //    official-failed are resolved via the markdownDiagramErrorText seam (Task 5 seam,
  //    errorMessageOf injected on both ends)——in-diagram failure card face direct——
  'errors.md.server-not-connected': 'Not connected to a server; server-side diagram rendering unavailable',
  'errors.md.server-http-failed': 'Server-side diagram rendering failed: HTTP {status}',
  'errors.md.server-no-svg': 'Server-side diagram rendering failed: response has no svg',
  'errors.md.kroki-server-not-connected': 'Not connected to a server; kroki server-side proxy rendering unavailable',
  'errors.md.kroki-server-http-failed': 'kroki server-side proxy failed: HTTP {status}',
  'errors.md.kroki-server-no-svg': 'kroki server-side proxy failed: response has no svg',
  'errors.md.kroki-failed': 'kroki rendering failed ({lang})',
  'errors.md.kroki-official-failed': 'kroki and official server rendering failed ({lang})',
  'errors.md.official-failed': 'Official server rendering failed ({lang})',

  // —— highlight 域码目录（errors.highlight.*：vviewer-highlight theme-validation
  //    6 Chinese reasons promoted to codes——design 2026-11-28 L1 Task 8/extension A，
  //    M21 family ⑥. Code single source packages/vviewer-highlight/src/errors.ts
  //    HIGHLIGHT_ERROR_CODES theme family; validation returns result objects rather
  //    than throwing——reason=code + params carry the interpolation, consumed by the
  //    two `if (!v.ok)` faces in vsixImport.ts via codedTextOf in codedErrors.ts;
  //    en literal translations, placeholder sets match zh per key（machine-check ④）.
  //    Structural identity code highlight.canceled stays unkeyed (cancellation is
  //    silently dropped at every consumer; keying it would be dead weight——see the
  //    in-package errors.ts header) ——
  'errors.highlight.theme-not-object': 'Theme JSON must be an object',
  'errors.highlight.theme-name-required': 'name is required and must be non-empty',
  'errors.highlight.theme-type-invalid': 'type must be dark/light/hc-black/hc-light, got {type}',
  'errors.highlight.theme-empty': 'colors and tokenColors: at least one must be non-empty',
  'errors.highlight.icon-theme-not-object': 'Icon theme JSON must be an object',
  'errors.highlight.icon-theme-definitions-empty':
    'iconDefinitions is empty after filtering (at least one definition with a single-character fontCharacter and a complete reference is required)',
  // — kroki img error fallback terminal texts (errors.text.kroki-*: render-text
  // diagramFile mountKroki fallToSource two template literals codified — closure
  // Task 12 extension A. Resolved via the errorMessageOf coded seam (mountsSync
  // assembly injection); {id} slot = diagram.id) —
  'errors.text.kroki-failed': 'kroki rendering failed (image load error): {id}',
  'errors.text.kroki-official-failed': 'kroki and official server rendering failed (image load error): {id}',

  // —— GPL optional CAD / 3D renderers loading (errors.gplRenderers.*) ——
  'errors.gplRenderers.manifestFailed': 'Failed to load the GPL optional renderers manifest: {base}',
  'errors.gplRenderers.invalidManifest': 'Invalid GPL optional renderers package manifest: {reason}',
  'errors.gplRenderers.coreMismatch':
    'The GPL optional renderers package is incompatible with this version (expected {expected}, got {actual})',
  'errors.gplRenderers.loadFailed':
    'Failed to load the GPL optional renderer: {reason}. If it keeps failing, reload the page and try again'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
