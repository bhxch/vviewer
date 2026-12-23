# 图片、音视频、PDF 与 Office（M4） — e2e 场景

> 来源：`docs/report/e2e/e2e-test-report-2026-10-08.md`（被测版本 `main` @ `a4714811`）。本文将该报告 media-office-viewer 域的测试内容忠实转写为可复现场景，不引入报告之外的行为。引用格式：「报告 §n」指该报告章节，「BUG-xx」指该报告第 5 节缺陷清单条目。

## 1. 域描述与覆盖范围

以下摘自报告 §4 功能完成度矩阵 media-office-viewer 行与 §8.6 附录明细。

**总体情况**（报告 §4）：11 个测试点，通过 9，缺陷 2（1 fail / 1 partial），受阻 0，域级评级 **基本完整**。报告备注：图片缩放/双击复位、SVG 消毒、mp4 ArtPlayer（135ms 起播）、音频、EXIF 方向、PDF 懒渲染缩放、docx/xlsx/pptx 全过且远优于预算（媒体起播 40ms）；但 HLS 完全不可用（BUG-01，high，域内唯一 high）明显拉低实际体验，媒体损坏错误呈现不符（BUG-14）。样例均经 file/ffprobe/pdfinfo 独立验证为合法格式。

> 口径备注（报告 §8.6 标题括注）：附录逐点口径为「9 pass / 2 partial」（MEDIA-04、MEDIA-11 记 partial），域统计口径为「1 fail + 1 partial」（MEDIA-04 因 BUG-01 计 fail）。两处口径本文均如实注明。

**逐点结果**（报告 §8.6，11 点：9 pass / 2 partial；域统计 1 fail + 1 partial）：

| 编号 | 测试点 | 结果 | 简要证据（摘自报告） |
| --- | --- | --- | --- |
| MEDIA-01 | 图片滚轮缩放与双击复位 | pass | 1.1x 倍进、上限 10/下限 0.1、dblclick 复位 1 → media01-zoom-test-zoomed.png |
| MEDIA-02 | SVG 消毒 | pass | script 整段移除、onload 剥除、探针变量均 false → media02-svg-sanitized.png |
| MEDIA-03 | mp4 ArtPlayer 播放 | pass | readyState=4、135ms 出 video、播放推进 → media03-mp4-artplayer.png |
| MEDIA-04 | m3u8/flv/ts 按需加载与错误处理 | partial | flv ✓；m3u8 分片 blob: 死循环静默、ts 乱码（BUG-01，域统计计 fail）→ media04-flv-playing.png、media04-m3u8-stuck.png、media04-ts-as-typescript.png |
| MEDIA-05 | mp3/wav 原生音频控件 | pass | readyState=4、播放推进、暂停生效 → media05-mp3-audio.png |
| MEDIA-06 | EXIF Orientation 方向显示 | pass | Orientation=6 按 90° CW 应用（natural 200x400）→ media06-exif-rot90.png |
| MEDIA-07 | PDF 翻页缩放与懒渲染 | pass | 6 页、200%、canvas 懒渲染+回收、页码随动 → media07-pdf-multipage-success.png（URL 表单相对路径问题另记 low 观察） |
| MEDIA-08 | docx 正文 HTML 呈现 | pass | 4 个 p 与源 document.xml 4 个 w:t 一一对应 |
| MEDIA-09 | xlsx 多 sheet 页签与超 200 行截断 | pass | 2 sheet 切换正常；250 行仅显示前 200 行+提示 → media09-xlsx-sheet2.png、media09-xlsx-large-truncated.png |
| MEDIA-10 | pptx 文本提纲卡片 | pass | 2 张 slide 卡片、页码齐全、文本与源一致 → media10-pptx-outline-cards.png |
| MEDIA-11 | 损坏/截断媒体错误呈现 | partial | mp4 黑屏+瞬时 Reconnect、PDF 卡片无按钮；不阻塞其他 tab（BUG-14）→ media11-broken-mp4.png、media11-broken-mp4-reconnect.png |

**关联缺陷**（报告 §5，本域涉及的 2 条，均为 verified）：

- **BUG-01**（high · verified，全部 26 条缺陷中唯一 high）：HLS（m3u8）分片被解析为无效 blob: URL 永不起播且静默无提示，.ts 被按代码文本渲染为乱码。对应 MEDIA-04 单点。
- **BUG-14**（medium · verified）：媒体类损坏文件无统一错误卡片（仅黑屏+瞬时 Reconnect 计数），文档类错误卡片亦无重试/降级按钮。对应 MEDIA-11 单点。

**已裁决偏差**（报告 §2.4 偏差 #4，不计缺陷）：移动端图片双指捏合缩放未实现，仅有滚轮缩放+双击复位，后置裁决维持。MEDIA-01 场景因此不含捏合断言。

**边界交叉注记**（属其他域/套件，不列入本清单，补测时查阅对应文档）：PDF 内搜索为 FSEARCH-06（in-file-search 域，pass：计数与 pdftotext 吻合、3 页 PDF 跨页跳转到位）；移动视口 mp4 播放与全屏为 PWA-07、本地音视频起播时延为 PWA-09（pwa-mobile-performance 域，pass：mp4 40ms、mp3 36ms 起播）；markdown 内 .mp4/.mp3 链接内联渲染为 MD-13（markdown-html-docs 域，pass）；仓库 Playwright m4 套件（报告 §6）覆盖 tar/libarchive 条目树、office docx/xlsx/pptx、ArtPlayer mp4 就绪，均 pass。

## 2. 场景清单

所有场景的公共环境（构造方式见第 4 节）：测试服务器以 `vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute` 启动（报告 §2.2），浏览器经 agent-browser 独立会话连接首页，文件经文件树点击打开。场景编号沿用报告测试点编号 MEDIA-01~MEDIA-11（报告编号齐全）；MEDIA-12 为 2026-12-11 补测批续编点（见 §2.1，非报告内容）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| MEDIA-01 | 连接服务器；数据集含任一图片文件（域内证据名为 zoom-test，报告未记录完整路径与扩展名，重建时任一 PNG/JPG 可替代） | ① 文件树打开图片，记录初始缩放倍率；② 滚轮向上逐步缩放，逐次记录倍率直至到达上限；③ 滚轮向下逐步缩小直至到达下限；④ 双击画布，读缩放倍率 | 滚轮缩放按 1.1× 步进；上限 10×、下限 0.1×；双击复位至 1× | —（移动端双指捏合缩放未实现属偏差 #4，经裁决维持，不计缺陷，本场景不做捏合断言） |
| MEDIA-02 | 连接服务器；数据集含带恶意内容的 SVG：内联 `<script>`（执行后设置全局探针变量）与 `onload` 类事件属性（报告未记录文件名，需自行构造，见第 4 节） | ① 文件树打开该 SVG；② 检查渲染 DOM 中是否存在 `script` 元素与 `onload` 属性；③ 页内 eval 读取脚本本应设置的全局探针变量 | SVG 正常渲染且完成消毒：`script` 整段被移除、`onload` 被剥除、探针变量均为 false（脚本未执行） | — |
| MEDIA-03 | 连接服务器；数据集含 3s mp4（域内另造，ffprobe 验证合法） | ① 文件树打开 mp4；② 确认挂载的是 ArtPlayer 播放器并计时 video 元素出现耗时；③ 读 video `readyState`；④ 观察 `currentTime` 是否推进 | ArtPlayer 挂载；video 元素约 135ms 内出现（域内实测值）；readyState=4；播放推进 | — |
| MEDIA-04 | 连接服务器；网络面板开启；数据集含 HLS 切片组（video-hls.m3u8 + seg0~seg2.ts 同目录）、缺失分片的 missing-seg.m3u8、video.ts、video.flv（文件名见 BUG-01 证据） | ① 打开 video-hls.m3u8，等待 10s 以上，读 video `readyState`，检查网络面板中分片请求的 URL 形态与重试次数；② 打开 missing-seg.m3u8，观察有无错误呈现；③ 打开 video.ts，观察渲染容器类型与内容；④ 打开 video.flv，读 `readyState` 并观察是否可播完；⑤ curl 直打 `/api/file` 对照服务端响应（m3u8、seg0.ts、不存在的分片） | m3u8 经 hls.js 起播：分片请求指向可达 URL、readyState≥3、播放推进；ts 经 mpegts.js 起播（不落入代码容器）；分片资源不可达时给出可理解的错误提示而非静默挂起；flv 正常起播可播完（现状已达：readyState=4）；curl 对照：服务端正常（现状实测 m3u8 200/166B、seg0.ts 200/41360B、不存在分片 404） | BUG-01（现状：m3u8 播放列表正常加载（duration=6 已解析）但分片全部指向无效 `blob:http://127.0.0.1:8391/seg0.ts` 并反复 XHR 重试（20s 内 7+ 次）、readyState 恒 0 永不起播、无任何错误卡片/alert，missing-seg.m3u8 静默挂起；video.ts 无播放路径（hasVideo=false），进入 vv-code 代码容器渲染 MPEG-TS 乱码（「G@…FFmpeg Service01…」）；flv ✓。附录记 partial，域统计计 fail） |
| MEDIA-05 | 连接服务器；数据集含 mp3 与 wav（域内另造） | ① 打开 mp3，确认渲染为原生音频控件；② 读 audio `readyState`；③ 观察播放推进；④ 执行暂停，验证暂停生效（currentTime 停止推进）；⑤ 打开 wav 重复①~④ | 原生音频控件渲染；readyState=4；播放推进；暂停生效 | — |
| MEDIA-06 | 连接服务器；数据集含写入 EXIF Orientation=6 的 jpg（域内另造 EXIF rot90 jpg） | ① 文件树打开该 jpg；② 读取图片 natural 尺寸与实际显示方向 | EXIF Orientation=6 按 90° 顺时针应用（域内实测 natural 200×400） | — |
| MEDIA-07 | 连接服务器；数据集含 6 页 PDF（域内另造，pdfinfo 验证；3 页 PDF 另用于 FSEARCH-06，见第 1 节交叉注记） | ① 打开 6 页 PDF；② 逐页向后翻至第 6 页，观察页码随动；③ 缩放至 200%，观察重绘；④ 检查 canvas 懒渲染与回收（canvas 按需渲染、页码随动，非全量常驻） | 6 页全部可翻、页码随动正确；200% 缩放可用；canvas 懒渲染+回收（域内全项 pass） | —（报告注：URL 表单相对路径问题另记 low 观察，报告无进一步细节，本文档不展开） |
| MEDIA-08 | 连接服务器；数据集含 docx（samples/m4 之 office 件，报告未记录文件名；已知源 word/document.xml 含 4 个 w:t 文本节点） | ① 文件树打开 docx；② 统计正文渲染出的 `p` 元素数量与文本内容；③ `unzip -p <file>.docx word/document.xml` 数 `w:t` 节点，与②对照 | 正文 HTML 呈现：`p` 元素数量与源 document.xml 的 `w:t` 一一对应（域内实测各 4 个），文本一致 | — |
| MEDIA-09 | 连接服务器；数据集含 ≥2 个 sheet 的 xlsx 与含 250 行数据的 xlsx（构造见第 4 节，报告未记录文件名） | ① 打开多 sheet xlsx，在 sheet 页签间切换，核对各 sheet 内容；② 打开 250 行 xlsx，统计实际渲染行数并查找截断提示 | 多 sheet 页签切换正常；250 行数据仅渲染前 200 行且出现截断提示（域内实测；报告未记录提示原文） | — |
| MEDIA-10 | 连接服务器；数据集含 2 张 slide 的 pptx（构造见第 4 节，报告未记录文件名） | ① 文件树打开 pptx；② 清点 slide 提纲卡片数与各卡片页码；③ 将卡片文本与源 pptx 内 slide XML 文本对照 | 文本提纲卡片呈现：2 张 slide 卡片、页码齐全、文本与源一致 | — |
| MEDIA-11 | 连接服务器；数据集含 `head -c 3000` 截断的真 mp4、`head -c 500` 截断的真 PDF，另备一份正常 mp4 作不阻塞对照（构造见第 4 节） | ① 打开截断 mp4，观察 main 区域错误呈现：有无错误卡片、video `error` code、有无「Reconnect: N」计数及其存续时长；② 打开截断 PDF，观察错误卡片文案与卡片内可交互元素（按钮）；③ 保持损坏文件 tab 打开，另开正常 mp4，验证其正常播放、currentTime 推进；④ curl 直打 `/api/file` 对照服务端对损坏文件的响应 | 两类损坏文件均出现统一错误卡片，含明确错误信息与重试/降级提示（卡片内含可交互按钮）；损坏 tab 不阻塞其他 tab（正常 mp4 播放推进） | BUG-14（现状 partial：截断 mp4 video error code=4（MEDIA_ELEMENT_ERROR: Format error）但无任何错误卡片，仅黑色播放器（00:00/00:00）+ 瞬时「Reconnect: N」计数数秒后消失，无明确文案、无重试/降级；截断 PDF 有统一错误卡片（「无法预览此文件 / Invalid PDF structure.」）但卡片内无任何按钮（interactive=[]）；「不阻塞其他 tab」一项现状已达成） |

### 2.1 续编：MEDIA-12（2026-12-11 e2e 补测批，簇 1「错误码化与 i18n 注入缝」）

> 续编点：报告 §8.6 附录只到 MEDIA-11，本行为首轮黑盒评测之后的补测批新增（非报告内容，报告口径不变）。编号沿用 MEDIA- 段续编。现状脚本：`apps/web/e2e/b-media-office-viewer.spec.ts`（本域既有 spec 文件续编，未新建 spec 文件——用户裁决 4「破例续进既有 spec 文件，域完整性优先」同款）。
>
> 覆盖的变更面：`packages/vviewer-render-doc/src/errors.ts:27` 的 `doc.docx-not-ooxml` 码（L6 错误码化批 2026-11-28 新增）此前在 e2e 零覆盖——码经 `core dispatch/errors.ts` 的 `setCodedErrorText` 有码缝求值为目录译文 `errors.doc.docx-not-ooxml`（zh `apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts:307`），裸码不上屏。此行锚该链路的**译文面**（非码面本身）。
>
> 前置（关键）：`.docx` 的内置默认渲染器是 file-viewer 桥接的 `foreign-word`（版式还原），core docx 渲染器（mammoth）只是 `altExtensions` 候选——须经「打开方式」设置偏好（`settings.rendererDefaults`，键为小写扩展名）把 `.docx` 拨回 core docx 渲染器，否则到不了 `doc.docx-not-ooxml` 分支（偏好面：`apps/web/src/lib/rendererDefaults.ts`，消费面 `viewer.ts` 的 `registry.setPreferenceResolver`；seed 手法同 `t-media.spec.ts` / `m4.spec.ts` / `b-foreign-office-3.spec.ts` FOM-NEST-05）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| MEDIA-12 | localStorage seed `vviewer:settings` = `{"rendererDefaults":{"docx":"docx"}}`（goto 前 `addInitScript`）；数据集含一个**伪 docx**（字节非 ZIP 头，如明文 ASCII `not a zip`） | ① 文件树打开伪 docx；② 读错误卡 detail 文案 | ① `.vv-error-card` 可见、`.vv-error-detail` 非空（防空断言）；② detail 逐字节含「不是有效的 docx（Word）文件」与「缺少 OOXML（ZIP）签名」（`errors.doc.docx-not-ooxml` 的 zh 目录值）；③ detail **不含**裸码 `doc.docx-not-ooxml`（码面经有码缝求值为译文，不回落裸码） | —（新增覆盖，非缺陷复现；对应簇 1 缺口 #5「`errors.doc.docx-not-ooxml` 零覆盖」） |

夹具构造与注意：

- 伪 docx 字节**不得以 `PK` 开头**——`PK\x03\x04` 会被嗅探签名面判为合法 ZIP 容器（`vviewer-detect` 的 `sniffSignature`），进 archive 路径而非 docx 路径，断言面失效（故用明文 ASCII `not a zip`）。
- `.docx` 扩展名经文件名字段参与路由（`detect` 的 `extractExtension`），字节内容只决定 ZIP 签名嗅探与 OOXML 预检。
- 错误卡 DOM 面：`.vv-error-card` / `.vv-error-detail`（`packages/vviewer-core/src/dispatch/errorRenderer.ts:136-176` 的 `buildErrorCard` / `showErrorCard`）。

### 2.2 续编：MEDIA-13（2026-12-22 残余收口批，D10 B-12「媒体元数据扩展」）

> 续编点：spec `docs/superpowers/specs/2026-12-22-residuals-closure-design.md` §6.1 D10——渲染实例
> `getMeta()` 在既有 `{size, encoding}` 上扩展可选 `width/height/duration`（仅有限正数时暴露）：
> image 在 decode 落定/load 后记录 `naturalWidth/naturalHeight`；av 音频分支 `loadedmetadata` 记
> `duration`，视频分支（ArtPlayer `art.video`，HLS/MSE 挂同一元素）记 `videoWidth/Height/duration`。
> `ViewerPane` 既有 250ms 轮询经快照键扩展字段（`w:h:d`）上行 `metaStore`（新增同名字段，null =
> 无数据），`MetaPanel` 增「尺寸 W×H」「时长」行（zh/en 目录键同集：`viewer.meta.dimensions*` /
> `viewer.meta.duration*`；时长 ≥1s 为 m:ss 通式、满 1h 进 h:mm:ss，<1s 走亚秒目录档
> zh「0.2 秒」/ en「0.2 s」）。现状脚本：`apps/web/e2e/b-media-office-viewer.spec.ts` 续编（同
> §2.1 用户裁决：破例续进既有 spec 文件）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| MEDIA-13 | 页面注入本地目录（`__vvOpenDirImpl`）：`goodPng(320,200)` 真 PNG `dims.png`、程序化 2s WAV `tone2s.wav`、明文 `note.txt`、4 字节二进制 `blob.bin`、仓库既有 `samples/m4/sample.mp4`（64×64、0.16s，ffprobe 验证） | ① 打开 PNG，读属性面板「尺寸」行；② 切文本 tab 再读属性面板；③ 打开二进制（hex）再读；④ 打开 WAV，读「时长」行并查「尺寸」行缺席；⑤ 打开 mp4，读「尺寸」「时长」两行；⑥ 回切文本 tab 再读；⑦ reload 后查 pageerror | ① 尺寸行 `320 × 200`、无时长行；②③ 尺寸/时长行均不存在（面板仍在场——setFileMeta 整表清空语义，切 tab/无 getMeta 实例不残留媒体行）；④ 时长行 `0:02`（mm:ss 档）、无尺寸行；⑤ 尺寸行 `64 × 64`、时长行亚秒档全值 `0.2 秒`（0.16s → toFixed(1)，评审 F3 钉全值）；⑥ 媒体行再次清空；⑦ 全程零 pageerror | —（新增覆盖：coverage-matrix B-12 gap→covered） |

夹具构造与注意：

- **无新增外部二进制入库**：PNG 经 `apps/web/e2e/png-fixture.ts` 的 `goodPng(w,h)` 程序化生成（签名+IHDR+IDAT+IEND 全链合法）；WAV 经用例内 `makeWavBytes(2)` 程序化合成（44 字节头 + 16-bit PCM 样本，浏览器原生可解码）；视频腿**复用仓库既有** `samples/m4/sample.mp4`（MEDIA-03/11 同源件，本批不新造视频夹具——程序化 WebM 不可得且不得提交浏览器不可解码的伪视频字节）。
- **时长显示口径**：`Math.floor` 取整（0.16s 不四舍五入进位），亚秒值无 mm:ss 形态（恒 `0:00` 失去信息）故走亚秒目录档；WAV 2s 由头部字节率整数运算得出（data 32000B / 16000B·s⁻¹），断言 `0:02` 稳定。
- **字幕/音轨为登记残余**：`getMeta` 仅覆盖尺寸/时长（浏览器解码层可得面）；字幕轨/音轨枚举（`videoTracks`/`audioTracks`/`TextTrack` 容器解析）不在本批产品面内，残余登记见 `docs/e2e/coverage-matrix.md` §4.3。
- **右栏抽屉适配**：≤600px 断点属性面板收进右侧抽屉（`.vv-right-toggle`），场景步骤经 `openRightIfNarrow` 适配双 project（桌面 chromium / 移动 375px）。
- **顺带产品修复（2026-12-22，`20be3eb1`）**：本场景 mobile 首跑暴露既有叠层缺陷——ArtPlayer 容器 `.art-video-player` 不建 stacking context，其内部高 z 层（`.art-mask` 50 内含 `pointer-events:auto` 的 80×80 中央播放态图标、`.art-bottom` 60）直接参与根层、压过抽屉 z 20（该值仅针对 `.art-video` z 10 落设），mobile 开抽屉后的树行点击被播放态图标拦截。修复：`.vv-artplayer` 补 `position:relative + z-index:0` 收敛内部层（`apps/web/src/app.css`），内部层间次序与原生全屏不受影响。


### 2.3 续编：MEDIA-14~23（2026-12-23 残余收口批 Task 16，B 簇 partial 补锚 I：媒体/文档）

> 续编点：`coverage-matrix.md` §4.3 残余行「B-1/4/5/6/7/9/14/19/22/26/30/37/40/41/42 逐项补锚」中本域九条（B-14 不在本批——
> Task 15 的 PDF-RANGE-08~10 已逐腿覆盖搜索大小写/跨页跳转/缩放后重搜，矩阵直接翻 covered；
> B-17 落 `b-pdf-range.spec.ts` PDF-RANGE-11 加密 PDF 错误面，见 `pdf-range-transport.md` §6）。
> 夹具纪律：inline base64（ffmpeg/magick 本地一次性生成后内联，`JPG_BASE_B64`/`MP3_B64` 同款
> 惯例：webp/avif/webm/ogg/aac/opus/oga/flac/m4a/weba/四象限 JPEG）/程序化构造（bmp/ico/gif/
> EXIF APP1 注入）/SheetJS 运行时生成（xlsx 四件），无外部二进制入库。现状脚本：
> `apps/web/e2e/b-media-office-viewer.spec.ts` 续编（同 §2.1 用户裁决：破例续进既有 spec 文件）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| MEDIA-14 | 页面注入八件图片：`goodPng(48,16)` PNG、`JPG_BASE_B64` JPEG（400×200）、1×1 GIF89a、16×16 无损 webp、16×16 AVIF still、24bpp BMP 4×2、32bpp BMP-in-ICO 16×16、80×40 纯 SVG（全程序化/inline，零外部二进制） | 逐件打开，读 `.vv-image img` natural 尺寸 | 八件 img 均可见且 natural 尺寸逐一对照（48x16 / 400x200 / 1x1 / 16x16 / 16x16 / 4x2 / 16x16 / 80x40——解码成功且尺寸正确 = chromium 对应解码器真实走通）；零错误卡；零 pageerror | —（B-1 图片格式集合全格式锚，B-1 翻 covered） |
| MEDIA-15 | `mix.svg`：foreignObject 内嵌 div、`<script>` 探针、`<image>` 的 `https:` href 与 `xlink:href`（http:）、`javascript:` 链接、内链 `#local`/`#base` 引用 | 打开后读 img natural 尺寸与 blob 产物文本（fetch img.src）+ 探针变量 | 消毒非拒绝：图形照常渲染（100x50）；产物无 `foreignObject`/`<script`/`evil.example`（外链 href 与 xlink:href 一并剥除）/`javascript:`；内链 `href="#local"`、`href="#base"` 保留（外科手术式）；两探针均 false；零 pageerror | —（B-4：MEDIA-02 已锚 script/onload/javascript:，本条补 foreignObject 与外链 href/src 腿，B-4 翻 covered） |
| MEDIA-16 | `exif-o1.jpg`~`o8.jpg`：32×16 四象限红/绿/蓝/黄 JPEG 基座（magick 1x1 采样因子免色度混叠）+ 程序化 APP1 注入 Orientation=1..8 | 逐件打开：读 natural 尺寸；canvas drawImage 后取四角象限中心（25%/75%）像素按最近参考色分类 | 1~4 恒 32×16（仅翻转/180°，不换向）、5~8 恒 16×32（转置族宽高互换）；四角象限色逐值对照 EXIF 显示变换（exiftool 矩阵口径：5=镜像水平+旋转 270° CW、7=镜像水平+旋转 90° CW，期望值由 2×2 映射组合在用例内推导）；零错误卡、零 pageerror | —（B-5：MEDIA-06 仅 Orientation=6，本条八值全矩阵且像素级判向，B-5 翻 covered） |
| MEDIA-17 | decode 观测缝（`installDecodeSeam`：原型改写 `HTMLImageElement.decode` 悬挂 + `addEventListener` 吞 img 的 load 监听；error 监听不吞）；`slow-decode.png` = `goodPng()` | ① 置缝开→打开文件→等 img 可见与 `data-vv-zoom`；② 置缝关→img 派发 `error` 事件 | ① 10s 计时器先裁（`IMAGE_DECODE_TIMEOUT_MS`）→ outcome=timeout 按成功放行：img 照常挂载、attachZoom 已跑（`data-vv-zoom="1"`）；② 迟到 error → 渲染器内构兜底卡：detail 含「图片解码失败」（`media.decode-failed` 双点同源）、动作恰 2 钮（重试/以 hex 打开——窄于 dispatcher 级三钮） | —（B-6 超时腿；缝驱动面：blob 源对真实字节恒快速落定，黑盒不可构造，PDFX-MEMO worker patch 同款先例，B-6 翻 covered） |
| MEDIA-18 | 同 MEDIA-17 缝；`cancel.png` = `goodPng()` + `note2.txt` 对照 tab | ① 置缝开→打开 cancel.png（decode 悬挂）→ 切回 note2.txt；② 置缝关→切回 cancel.png | ① 切走即 effect cleanup → `effectAbort` abort → observeImageDecode 'aborted' → `abortReadError` → dispatch abort 分类 no-op：取消静默（零错误卡）；② 重派走真实 decode → img 正常渲染（32x8）零错误卡——在飞 abort 不污染新渲染（审计 R1 I-1）；零 pageerror | —（B-6 切 tab 取消腿，B-6 翻 covered） |
| MEDIA-19 | `clip.mov`（`samples/m4/sample.mp4` 字节流——ISOBMFF 同构、chromium mov 分路器直接解）、`clip.webm`（0.3s VP8）、`clip.ogg`（0.3s 纯 vorbis 音轨；video 元素对纯音频流可解） | 逐件打开：读 ArtPlayer 挂载、audio 元素缺席、blob Content-Type；回切 mov tab 起播推进 | 三件均 `.vv-artplayer .art-video-player` 可见（playerKindOf VIDEO_EXTS 视频分支）且 `audio.vv-av` 计数 0；Content-Type 逐字节 `video/quicktime`/`video/webm`/`video/ogg`（mediaMimeOf → Blob type → blob 响应头）；mov 起播 currentTime 推进或 ended（销毁期伪 error 卡在位时点「重试」自愈——文件头注同款） | —（B-7 mov/webm/ogg 未锚腿，B-7 翻 covered） |
| MEDIA-20 | `tone.aac`（0.25s ADTS 裸流）、`tone.opus`（opus-in-ogg） | 逐件打开：读 audio 元素、ArtPlayer 缺席、blob Content-Type、readyState | 两件均 `audio.vv-av` 计数 1（音频分支）且 `.vv-artplayer` 计数 0；Content-Type `audio/aac`/`audio/ogg`（opus 槽位即 audio/ogg）；readyState→4（ADTS/opus-in-ogg 皆在 chromium ffmpeg 管线内）；零错误卡、零 pageerror | —（B-7 aac/opus 未锚腿） |
| MEDIA-21 | `a.flac`（0.3s 静音 FLAC）、`a.aac`、`a.m4a`（AAC-in-mp4 容器）、`a.opus`、`a.oga`（vorbis）、`a.weba`（opus-in-webm） | 逐件打开：读 controls 属性、readyState、duration、blob Content-Type | 六件均 `audio.vv-av` 带 `controls` 属性、readyState→4、duration 有限正值（loadedmetadata → D10 getMeta duration 链前提）、Content-Type 逐字节 `audio/flac`/`audio/aac`/`audio/mp4`/`audio/ogg`/`audio/ogg`/`audio/webm`；零错误卡、零 pageerror | —（B-9：MEDIA-05 仅 mp3/wav，本条六格式播放面，B-9 翻 covered） |
| MEDIA-22 | 偏好拨回 core SheetJS 渲染器（rendererDefaults `xlsx/xlsm/xls` → `xlsx`）；SheetJS（render-doc 自持依赖，spec 经 createRequire 取用）运行时生成四件：`wide.xlsx` 220 列×4 行（第 205 列置 GL 标记）、`empty.xlsx`（无 !ref 空表）、`old.xls`（BIFF8）、`macro.xlsm` | ① 打开 wide 读截断提示、行内 td 计数、边界单元格、GL 在场性；② 打开 empty 读提示与行数；③④ 打开 xls/xlsm 逐格对照 | ① 提示 `内容较长：共 220 列，仅显示前 200 列`（行 4 ≤ 200 不触发行段）、首行恰 200 td、`h199` 恰在第 200 列、GL 不出现在 DOM；② `（空工作表）` + 零数据行；③④ BIFF8 与 xlsm 同 read 通道逐格渲染（`[['名','值'],['甲','1']]` / `[['k','v'],['x','2']]`）；零错误卡、零 pageerror | —（B-19：200 列截断/空 sheet/旧版 xls/xlsm 四腿，B-19 翻 covered） |
| MEDIA-23 | 偏好拨回 core 渲染器（docx/pptx/xlsx）；`corrupt.docx`/`corrupt.xlsx`（PK 头 + 垃圾——过 assertZipSignature）、`notzip.pptx`（`not a zip` 明文） | 逐件打开读错误卡（定位带 `hasText=<文件名>`，防前件卡换渲染间隙 vacuous-pass）；回切 corrupt.docx 查卡保留 | 三件均宿主内错误卡可见、detail 非空、首动作 = 重试（generic 卡）；corrupt.docx **不落**「缺少 OOXML（ZIP）签名」码面（签名预检已过 → 解析库错误）；xlsx 同 PK 垃圾 → SheetJS `Unsupported ZIP file`（**实测注记**：纯文本非法字节不触发错误卡——SheetJS 按 CSV 回落解析出空网格，xlsx 无签名早失败设计面使然）；pptx → JSZip 抛错；回切卡仍在（错误只作用于该 tab）；零 pageerror | —（B-22：MEDIA-12 仅 docx 非 ZIP 面，本条补损坏腿与 xlsx/pptx，B-22 翻 covered） |

夹具构造与注意：

- **缝驱动面（MEDIA-17/18）**：blob: URL 源的图片加载/解码对真实字节恒快速落定，「10s 超时」与「解码 await 窗取消」两分支黑盒不可构造——经原型缝确定性驱动（`HTMLImageElement.decode` 悬挂 + img 的 load 监听吞注册，error 监听不吞以保证迟到兜底卡 lateGuard 照常装配），开关置关即恢复原行为；`PDFX-MEMO-03/04/05` worker 资产 patch 与 `P-B6` CacheStorage mock 同款「缝驱动画」先例。缝窗内探针变量、pageerror 全程为零。
- **媒体夹具来源与体量**：webp（36B VP8L）/avif（317B still）/webm/ogg/aac/opus/oga/flac/m4a/weba 均为 ffmpeg（6.x）本地一次性生成后 inline base64（合计 ~30KB 文本，无外部二进制入库；`MP3_B64` 8KB 同款惯例）；flac 用静音源（chromium 原生 FLAC 解码断解码面不断音源）；bmp/ico/gif/EXIF APP1/四象限 JPEG 全程序化；mov 复用仓库既有 mp4 字节流（mov 为 mp4 的 ISOBMFF 同构容器族）。
- **B-7 的 MIME 断言面**：`mediaMimeOf(det.ext)` 的产出可由「blob: URL fetch 响应头 Content-Type」黑盒观测（Blob type 即响应头），六值逐字节对照 av.ts MIME 表——比状态栏渲染器标识更贴近码单源。
- **xlsx 非法字节的错误面口径（实测取证）**：`XLSX.read` 对「非 ZIP 非文本」字节广泛回落 CSV 空网格解析（binary-garbage/NUL/PDF 头均得 Sheet1!A1 不报错，node 侧逐组实证），错误卡须以 **ZIP 签名 + 垃圾**（`Unsupported ZIP file`）触发——MEDIA-23 的 xlsx 件据此构造；`corrupt.docx`/`corrupt.xlsx` 共用同一份 PK+0xa5 字节。
- **xlsx 生成通道**：`xlsx` 是 `vviewer-render-doc` 的自持依赖（strict pnpm 下 apps/web 不直依），spec 经 `createRequire('<repo>/packages/vviewer-render-doc/package.json')('xlsx')` 取用运行时生成（`aoa_to_sheet`/`book_append_sheet`/`write({type:'array'})`）；空表经 `aoa_to_sheet([])`（`!ref` 缺省 → `buildSheetDom` emptySheet 分支）。
- **xlsx 截断提示拆分纪律**：列截断腿只触列段（行数 ≤200），提示恒 `内容较长：共 220 列，仅显示前 200 列`（`doc.xlsx.notePrefix` + `doc.xlsx.colsTruncated` 直拼，zh 目录值）；GL 标记锚第 205 列不在 DOM，比纯计数更锐（列上限漂移即红）。

## 3. 关联缺陷的验收行为

以下 2 条均为报告 §5 中 verified 状态的缺陷。「缺陷现状」为报告证据摘要；「修复后应有行为」作为回归验收依据，仅由报告的期望字段与实测通过部分推导。

### BUG-01 HLS（m3u8）分片被解析为无效 blob: URL 永不起播且静默无提示，.ts 被按代码文本渲染为乱码（MEDIA-04 单点；high · verified）

**缺陷现状**（报告 §5 BUG-01）：

- m3u8 播放列表经 /api/file 正常加载（200，duration=6 已解析），但分片请求全部指向无效 URL `blob:http://127.0.0.1:8391/seg0.ts` 并反复 XHR 重试（20s 内 7+ 次），video readyState 恒 0 永不起播，页面无任何错误卡片/alert；missing-seg.m3u8（分片缺失）同样静默挂起。
- video.ts 无任何视频播放路径（hasVideo=false），直接进入 vv-code 代码容器显示 MPEG-TS 二进制乱码（「G@…FFmpeg Service01…」）。
- 对照 video.flv 正常播放（readyState=4，可播完）。
- curl 证实服务端无问题：m3u8 200/166B、seg0.ts 200/41360B、不存在分片 404——缺陷纯在前端分片 URL 解析层。
- 复核会话 vv-verify-media-office-viewer-MEDIA-04 独立复现（截图 media04-m3u8-stuck.png、media04-ts-as-typescript.png、media04-flv-playing.png）。仲裁维持 high：HLS 这一声明媒体格式完全不可用且静默，ts 完全无播放路径输出乱码（错误结果），不满足可绕过条件。

**修复后应有行为**（回归验收，对应报告期望字段）：

1. video-hls.m3u8 经 hls.js 起播：分片请求指向可达 URL（不再出现指向不存在资源的 `blob:` 伪 URL），video readyState≥3、currentTime 推进、可播完。
2. video.ts 经 mpegts.js 起播，不再落入代码容器渲染二进制乱码。
3. missing-seg.m3u8 等分片不可达场景给出可理解的错误提示，不静默挂起、无死循环重试。
4. 回归护栏：video.flv 播放不回退（readyState=4、可播完）；服务端 `/api/file` 对 m3u8/ts/缺失分片的响应行为不变（200/200/404）。

### BUG-14 媒体类损坏文件无统一错误卡片（仅黑屏+瞬时 Reconnect 计数），文档类错误卡片亦无重试/降级按钮（MEDIA-11 单点；medium · verified）

**缺陷现状**（报告 §5 BUG-14）：

- 截断 mp4（`head -c 3000` 截断真 mp4）：video error code=4（MEDIA_ELEMENT_ERROR: Format error）但无任何错误卡片，仅黑色播放器（00:00/00:00）+ 瞬时「Reconnect: N」计数数秒后消失，无明确文案、无重试/降级。
- 截断 PDF（`head -c 500` 截断真 PDF）：有统一错误卡片（「无法预览此文件 / Invalid PDF structure.」）但卡片内无任何按钮（interactive=[]）。
- 「不阻塞其他 tab」已达成：损坏文件打开后，正常 mp4 打开播放、currentTime 推进。
- curl 证实服务端对损坏内容照常 200 完整返回（accept-ranges bytes），错误纯在浏览器解码层与呈现层。
- 复核自建截断文件（file 确认源为真 MP4/PDF）独立复现，截图 media11 系列 6 张。Reconnect 计数值随时机不同（报告约 4s 后为 5，复核采样 2s 时为 2），核心行为一致。仲裁 medium（正常文件播放可用、可关闭 tab 绕过）。

**修复后应有行为**（回归验收，对应报告期望字段）：

1. 截断/损坏 mp4 出现统一错误卡片（含明确错误信息），不再仅呈现黑屏播放器 + 瞬时 Reconnect 计数。
2. 统一错误卡片内含重试/降级提示（存在可交互按钮，interactive 非空）；截断 PDF 的卡片在保留明确错误信息（如「Invalid PDF structure.」）的基础上补齐该按钮。
3. 回归护栏：损坏文件不阻塞其他 tab（现状已达成，不得回退）。

## 4. 测试数据与边界

### 4.1 服务器启动形态（报告 §2.2）

`vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute`；`/api/health` 返回 `capabilities=["file-server","compute"]`。证据根目录：`.temp/e2e-data/`（数据）、`.temp/e2e-artifacts/media-office-viewer/`（本域截图）、`.temp/e2e-artifacts/verify/`（复核截图，报告 §3.1 约定）。

### 4.2 数据清单

基础数据集位于 `.temp/e2e-data/`（报告 §2.3）；本域另造样例存于 `.temp/e2e-data/domain-<域名>/`（报告 §2.3 末段：「3/6 页 PDF、EXIF rot90 jpg、3s mp4、wav/mp3、HLS 切片、flv/ts、截断 mp4/pdf」等，均经 file(1)/ffprobe/pdfinfo/ghostscript 等独立验证为合法格式）。报告未记录全部文件的具体路径与生成命令，重建时按下列规格核对。

| 文件 | 规格（报告实测值） | 来源 | 用于场景 |
| --- | --- | --- | --- |
| 图片样本（证据名 zoom-test） | 报告未记录路径/扩展名；基础数据集 samples/m1 亦有 pixel.png 可作图片样本 | 域内（截图名 media01-zoom-test-zoomed.png）；pixel.png 见 §2.3 | MEDIA-01 |
| 恶意 SVG | 内联 `<script>`（设置全局探针变量）+ `onload` 事件属性；报告未记录文件名 | 域内 | MEDIA-02 |
| 3s mp4 | ffprobe 验证合法 | 域内另造（§2.3） | MEDIA-03 |
| video-hls.m3u8 + seg0~seg2.ts | 标准 HLS：m3u8 166B（duration=6 已解析）、seg0.ts 41360B，分片与 m3u8 同目录 | 域内另造（§2.3「HLS 切片」；文件名见 BUG-01 证据） | MEDIA-04 |
| missing-seg.m3u8 | 指向不存在分片的播放列表（服务端对不存在分片 404） | 域内另造 | MEDIA-04 |
| video.ts / video.flv | MPEG-TS 文件与 FLV 文件 | 域内另造（§2.3「flv/ts」） | MEDIA-04 |
| mp3 / wav | 音频样例 | 域内另造（§2.3） | MEDIA-05 |
| EXIF rot90 jpg | 写入 EXIF Orientation=6；打开后 natural 200×400（域内实测） | 域内另造（§2.3） | MEDIA-06 |
| 6 页 PDF（另备 3 页 PDF） | pdfinfo 验证合法；3 页 PDF 同时用于 FSEARCH-06（in-file-search 域） | 域内另造（§2.3） | MEDIA-07 |
| docx | samples/m4 之 office 件（§2.3：m4 含 9 件 office/二进制/归档）；源 document.xml 含 4 个 w:t；报告未记录文件名 | 基础数据集 | MEDIA-08 |
| xlsx×2 | ≥2 sheet 件 + 250 行数据件；报告未记录文件名 | 报告未注明路径 | MEDIA-09 |
| pptx | 2 张 slide；报告未记录文件名 | 报告未注明路径 | MEDIA-10 |
| 截断 mp4 | `head -c 3000` 截断真 mp4（源经 file 确认为真 MP4） | 域内另造（BUG-14 复现步骤） | MEDIA-11 |
| 截断 PDF | `head -c 500` 截断真 PDF（源经 file 确认为真 PDF） | 域内另造（BUG-14 复现步骤） | MEDIA-11 |
| 正常 mp4（对照） | 可正常起播推进的 mp4 | 域内另造（BUG-14 复现步骤「正常 mp4」） | MEDIA-11 |

### 4.3 构造与验证方式（报告有据部分转写，报告未记录处如实注明）

1. **截断文件**（BUG-14 步骤）：`head -c 3000 真.mp4 > broken.mp4`、`head -c 500 真.pdf > broken.pdf`；构造前后均以 file(1) 验证（复核确认源为真 MP4/PDF）。
2. **HLS 切片**：m3u8 播放列表与 seg0~seg2.ts 同目录放置（报告实测 duration=6）；missing-seg.m3u8 指向不存在分片，服务端应返回 404（BUG-01 证据）。生成工具报告未记录。
3. **EXIF 方向**：对横向原图写入 Orientation=6（写入工具报告未记录）；验收判据为打开后 natural 200×400。
4. **Office 三件**（docx/xlsx/pptx）：报告未记录生成工具与命令；验收判据以 §2 场景表的对照口径为准（docx 数 w:t、xlsx 数行数与 sheet、pptx 数 slide），重建后先按此自验再进入场景。
5. **通用验证**：全部媒体/PDF/Office 样例经 file(1)/ffprobe/pdfinfo 等独立验证为合法格式（报告 §4 域备注、§2.3）。

### 4.4 边界与注意事项（报告 §3.3 与仲裁备注，如实转写）

1. **偏差 #4（不计缺陷）**：移动端图片双指捏合缩放未实现，仅有滚轮缩放+双击复位，后置裁决维持——MEDIA-01 场景不含捏合断言，回归时也不得以捏合缺失计新缺陷。
2. **域统计口径差异**：MEDIA-04 附录记 partial、域统计计 fail（§8.6 标题括注）；引用本域结果时须注明所用口径。
3. **BUG-01 为全局唯一 high**（报告 §1.2），并列报告 §7.2 修复建议第 1 条（优先修复）；回归本域时以 MEDIA-04 为第一优先。
4. **Reconnect 计数不作断言**（BUG-14 仲裁备注）：计数值随时机不同（报告约 4s 后为 5，复核 2s 时为 2），复现 MEDIA-11 时以「有无错误卡片、有无按钮」为断言，不以具体计数值为断言。
5. **服务端对照排除法**：MEDIA-04/MEDIA-11 的缺陷均在前端层——curl 直打 `/api/file` 可证实服务端正常（HLS：m3u8 200/166B、seg0.ts 200/41360B、不存在分片 404；损坏文件：200 完整返回 + accept-ranges bytes）。复现时先做该对照，避免误判为服务端问题。
6. **MEDIA-07 附带观察**：URL 表单相对路径问题「另记 low 观察」（§8.6 括注），报告无进一步细节，本文档仅如实记录、不展开。
7. **交叉维度归属**：PDF 内搜索（FSEARCH-06）、移动 mp4/全屏（PWA-07）、起播时延（PWA-09）、markdown 媒体链接内联（MD-13）分属其他域场景文档，本域场景不重复覆盖（见第 1 节交叉注记）。

## 5. L6 媒体域码目录（2026-11-28 Task 6，M21 族⑤）

render-media 包错误结构化钉档（码单源 `packages/vviewer-render-media/src/errors.ts`，目录键 `errors.media.*` 双端 catalogs）：

| 码 | 上行面 | 求值通道 |
| --- | --- | --- |
| `media.err-aborted / err-network / err-decode / err-src-unsupported / err-unknown`（videoErrorMessage 五档映射，形态照 MediaError DOM 常量语义） | av.ts 音/视频运行期 error → 内构统一错误卡 | **setMediaPlaybackFailedText 缝 {message} 槽**：缝签名不变、产出语义变——双端装配 getter（viewer.ts / assemble.ts）以 isMediaErrorCode 分流，码形态缝内求值 `errors.<code>` 目录译文再进句式（zh 锚「无法播放此媒体」/「MEDIA_ERR_SRC_NOT_SUPPORTED」不翻）；非码 message（HLS/mpegts fatal 句式已族③缝化，closure Task 11——`av.fatal.hls` / `av.fatal.hlsUnknown` / `av.fatal.mpegts`）原样进句式 |
| `media.mse-unsupported`（makeHlsLoader MSE 能力守卫，原「当前浏览器不支持 MSE...」） | ArtPlayer notice（notifyLoaderFailure） | notice 句式已族③缝化（closure Task 11：`setStreamLoaderFailedNoticeText`，目录键 `av.notice.loaderFailed`）——装配 getter 以 isMediaErrorCode 分流，码形态缝内求 `errors.media.mse-unsupported` 译文再进句式（不再显示 raw code） |
| `media.decode-failed`（image.ts 解码校验 throw + 超时兜底卡，双点同源 spec E16） | ① dispatcher 错误卡（throw 链）；② 渲染器内构兜底卡 | core errorMessageOf 有码缝（`errors.media.decode-failed`）；setImageDecodeFailedText seam 废除（M23） |
| `media.local-hls-unsupported`（av.ts render 本地 m3u8 throw，closure Task 11 T6 carry） | dispatcher 错误卡 | core errorMessageOf 有码缝（`errors.media.local-hls-unsupported`，zh 与被废除缝注入值逐字节等价）；setLocalHlsUnsupportedText seam 废除（M23 裁定：唯一消费是 throw） |
| `media.svg-parse-failed`（image.ts sanitizeSvg throw） | dispatcher 错误卡 | 同上；setSvgParseFailedText seam 废除（产出只喂 throw，rg 调用点判据同 T2） |

旧键 `errors.card.mediaDecodeFailed` / `errors.card.svgParseFailed`（M23 批）与 `errors.card.localHlsUnsupported`（closure Task 11 T6 carry：缝废除改码，键改挂 `errors.media.local-hls-unsupported`）随 seam 废除双端删除；`errors.card.mediaPlaybackFailed`（句式）照旧。
