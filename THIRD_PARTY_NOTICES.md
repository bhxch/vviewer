# Third-Party Notices

本仓库运行时分发的第三方依赖及其许可。本项目的第三方引入约束（许可政策允许清单，与 `tools/license-bundle/license-bundle.mjs` 的 `ALLOWED_RUNTIME_LICENSES` 同源）：仅接受 MIT、ISC、BSD-2-Clause、BSD-3-Clause、Apache-2.0、MPL-2.0、CC0-1.0、Unlicense、Artistic-2.0、Apache-2.0 WITH LLVM-exception、Zlib、MIT-0、PSF-2.0、Unicode-3.0、Unicode-DFS-2016、BSL-1.0、CDLA-Permissive-2.0；SPDX 表达式中 `OR` 任一可接受分支即可（如双许可取其中之一）、`AND` 全部分支均须在清单内，`LicenseRef-*` 或清单外许可不允许（除非已由 `OR` 的其他允许分支覆盖）。上游常见简写按别名归一：`BSD`（duck 声明，实际 LICENSE 为 BSD-2-Clause）→ `BSD-2-Clause`；cargo metadata 斜杠双许可简写 `MIT/Apache-2.0`、`Apache-2.0/MIT`、`Unlicense/MIT` → 按 `OR` 语义（任一允许分支即可）。MPL-2.0 组件以文件级 Copyleft 为边界：仅在分发的源文件上保留声明并标注修改（见 `packages/vviewer-highlight/assets/LICENSE-README.md` 与 `packages/vviewer-highlight/assets/MPL-2.0.txt`），不传染仓库其余代码。

| 组件 | 许可 | 用途 | 引入里程碑 |
| --- | --- | --- | --- |
| dompurify | MPL-2.0 OR Apache-2.0（取 Apache-2.0） | HTML/markdown 消毒 | M3 |
| highlight.js | BSD-3-Clause | 代码高亮兜底 | M2 |
| katex | MIT | LaTeX 数学公式渲染 | M3 |
| markdown-it | MIT | markdown 解析 | M3 |
| markdown-it-deflist | MIT | markdown 描述列表（`term`/`: def`→dl/dt/dd，comrak 扩展语法对齐本地半边） | md-katex T2 |
| markdown-it-footnote | MIT | markdown 脚注（与 comrak 服务端 GFM 能力对齐；本地引擎，M3 挂账终审补齐） | C 批 |
| markdown-it-ins | MIT | markdown 插入（`++x++`→ins，comrak 扩展语法对齐本地半边） | md-katex T2 |
| markdown-it-mark | MIT | markdown 高亮（`==x==`→mark，comrak 扩展语法对齐本地半边） | md-katex T2 |
| markdown-it-task-lists | ISC | markdown 任务列表 | M3 |
| mermaid | MIT | mermaid 图表渲染 | M3 |
| yaml | ISC | front-matter 解析 | M3 |
| web-tree-sitter | MIT | 代码高亮引擎 | M2 |
| pdfjs-dist | Apache-2.0 | PDF 渲染（render-doc 包） | M4 |
| jszip | MIT OR GPL-3.0（取 MIT） | zip 解析（render-archive 包） | M4 |
| libarchive.js | MIT | tar/tgz/tbz2/xz/7z/rar 解析（render-archive 包，wasm+worker 静态资产） | M4 |
| artplayer | MIT | 视频播放器（render-media 包，动态 import 不进主包） | M4 |
| buffer | MIT | Node Buffer 浏览器填充（apps/web 直依赖，isomorphic-git 浏览器面依赖闭包；023982b 起 base64-js/buffer 独立 chunk 组） | git 信息面板 35a94ef（台账补记：残余 A5） |
| isomorphic-git | MIT | 纯 JS git 实现（gitWorker 引擎 chunk，动态 import 不进 precache） | git 信息面板 35a94ef（台账补记：残余 A5） |
| chardet | MIT | 文件编码重探测（core 精判分层，动态 import 不进主包） | 议题三 T8 |
| hls.js | Apache-2.0 | HLS 流播放（render-media 包，仅 .m3u8 时动态 import） | M4 |
| mpegts.js | Apache-2.0 | FLV/TS 流播放（render-media 包，仅 .flv/.ts 时动态 import） | M4 |
| mammoth | BSD-2-Clause | docx 转 HTML（render-doc 包，动态 import 不进主包） | M4 |
| xlsx（SheetJS community） | Apache-2.0 | Excel 解析/表格渲染（render-doc 包，动态 import 不进主包） | M4 |
| @viz-js/viz | MIT | graphviz 本地渲染（render-diagram 包） | md-diagrams 批 |
| nomnoml | MIT | nomnoml 本地渲染（render-diagram 包） | md-diagrams 批 |
| pako | MIT AND Zlib | kroki URL deflate 编码（render-diagram 包） | md-diagrams 批 |
| @file-viewer/core | Apache-2.0 | file-viewer 渲染核心（桥接渲染器公共底座：mount 契约、资产 base 解析、sanitize 边界） | file-viewer 批 T1 |
| @file-viewer/capability-rtf | Apache-2.0 | rtf 渲染启用包（向 renderer-word 注册 rtf.js；其依赖 rtf.js 为 MIT） | file-viewer 批 T1 |
| @file-viewer/renderer-chm | Apache-2.0 | chm 编译 HTML 帮助文档渲染 | file-viewer 批 T1 |
| @file-viewer/renderer-email | Apache-2.0 | eml/msg/mbox 邮件渲染（依赖 postal-mime 为 MIT-0、@kenjiuno/msgreader 为 Apache-2.0；msgreader 传递依赖 iconv-lite 为 MIT、@kenjiuno/decompressrtf 为 BSD-2-Clause，随 renderer-email 同 chunk 分发） | file-viewer 批 T1 |
| @file-viewer/renderer-epub | Apache-2.0 | epub/fb2/umd 电子书渲染 | file-viewer 批 T1 |
| @file-viewer/renderer-hangul | Apache-2.0 | hwp/hwpx 韩文文档渲染 | file-viewer 批 T1 |
| @file-viewer/renderer-iwork | Apache-2.0 | pages/numbers/key（Apple iWork）渲染 | file-viewer 批 T1 |
| @file-viewer/renderer-ofd | Apache-2.0 | ofd 版式文档渲染 | file-viewer 批 T1 |
| @file-viewer/renderer-presentation | Apache-2.0 | ppt/pptm/potx/potm/ppsx/ppsm 演示文稿渲染 | file-viewer 批 T1 |
| @file-viewer/renderer-spreadsheet | Apache-2.0 | xlsx 系变体（xltx/xlsb/xlt/xla/xlam/xltm）/ods/fods/dbf/tsv 表格渲染 | file-viewer 批 T1 |
| @file-viewer/renderer-word | Apache-2.0 | doc/docm/dotx/dotm/odt/odp 文字文档渲染（odt/odp 归属本包，按其 README；其依赖 @file-viewer/doc 为 MIT） | file-viewer 批 T1 |
| @file-viewer/renderer-wordperfect | Apache-2.0 | wpd/wp/wp5/wp6（Corel WordPerfect）渲染 | file-viewer 批 T1 |
| @file-viewer/capability-drawio-official | Apache-2.0 | diagrams.net 官方查看运行时 opt-in 启用包（大体积运行时经 assets-drawing 资产系分发） | file-viewer 批 W2-T1 |
| @file-viewer/capability-midi | Apache-2.0 | MIDI 检视 opt-in 启用包（其依赖 @tonejs/midi 为 MIT） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-data | Apache-2.0 | 数据/字体资产渲染（SQLite/Parquet/Avro/WebArchive/PSD/AI/EPS 预览与 WASM 模块结构、字体文件查看面；依赖 sql.js/hyparquet/avsc/ag-psd 均 MIT） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-design | Apache-2.0 | Adobe 设计文档渲染（Photoshop/Illustrator/InDesign/XD/Animate FLA 等 24 扩展名；传递依赖 @paged-media/introspect-wasm 双许可 MPL-2.0 OR LicenseRef-PMEL，取 MPL-2.0 面） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-dicom | Apache-2.0 | DICOM Part 10 医学影像渲染（依赖 dicom-parser 为 MIT） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-drawing | Apache-2.0 | 白板/图表文件渲染（Draw.io/Excalidraw/Mermaid/PlantUML；BPMN 查看为 opt-in peer bpmn-js，本仓不启用，.bpmn 维持 diagram-bpmn 渲染器） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-eda | Apache-2.0 | EDA 电路文件渲染（OLB/DRA/GDSII/OASIS；依赖 cfb 为 Apache-2.0，eda-layout/eda-orcad 自研） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-geo | Apache-2.0 | 地理数据渲染（GeoJSON/KML/GPX/SHP 解析与 MapLibre 叠加；依赖 maplibre-gl 为 BSD-3，shpjs/proj4 为 MIT，@tmcw/togeojson 为 BSD-2） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-image | Apache-2.0 | 图片渲染（原生格式预览+多页 TIFF 与 HEIC/HEIF 转换；依赖 utif/heic2any 均 MIT） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-media | Apache-2.0 | 原生音视频渲染宿主（媒体扩展名本仓不注册——vviewer av 链占优；MIDI 检视经 capability-midi） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-signature | Apache-2.0 | 数字签名/证据容器结构检视（CMS/CAdES/时间戳/ASiC/JWS/OpenPGP；依赖 jszip 为 MIT） | file-viewer 批 W2-T1 |
| @file-viewer/renderer-typst | Apache-2.0 | Typst 排版渲染（浏览器 WASM 编译+渲染；依赖 @myriaddreamin/typst-ts-* 均 Apache-2.0） | file-viewer 批 W2-T1 |
| @excalidraw/utils | MIT | 离线 CDN 图表引擎 localize（`engines/excalidraw.mjs`，仅 offline 变体内置） | 2026-12-24 发布变体 |
| @d2lang/d2 | MPL-2.0 | 离线 CDN 图表引擎 localize（`engines/d2.mjs`，按 MPL §3.2 随附 `licenses/engines/d2/SOURCE-NOTICE`） | 2026-12-24 发布变体 |
| vega-embed | BSD-3-Clause | 离线 CDN 图表引擎 localize（`engines/vega.mjs`，仅 offline 内置） | 2026-12-24 发布变体 |
| @hpcc-js/wasm-graphviz | Apache-2.0 | 离线 CDN 图表引擎 localize（`engines/hpcc.mjs`，仅 offline 内置） | 2026-12-24 发布变体 |
| wavedrom | MIT | 离线 CDN 图表引擎 localize（`engines/wavedrom.mjs`，仅 offline 内置） | 2026-12-24 发布变体 |
| @softwaretechnik/dbml-renderer | ISC | 离线 CDN 图表引擎 localize（`engines/dbml.mjs`，仅 offline 内置） | 2026-12-24 发布变体 |
| bpmn-js | SEE LICENSE IN LICENSE（bpmn.io 许可，保留水印） | 离线 CDN 图表引擎 localize（`engines/bpmn.mjs`，仅 offline 内置；保留 bpmn.io 水印） | 2026-12-24 发布变体 |
| @file-viewer/assets-*（10 个离线资产包） | 各包随附（逐包全文见 offline 产物 `licenses/foreign/<pkg>/`；MPL 组件另含 `SOURCE-NOTICE`） | offline web/vsix 内置 foreign 资产合并树（online 经 host 按需缓存 CDN） | 2026-12-24 发布变体 |
| helix-editor/helix | MPL-2.0 | `packages/vviewer-highlight/assets/themes.json`（214 主题派生自 `runtime/themes`，格式转换修改）与 `languages.json`（派生自 `languages.toml`）、`packages/vviewer-highlight/assets/queries/`（helix@pin 直拉原样拷贝）；溯源见 `tools/grammar-builder/gen-sources.mjs`（helix-pin commit 锚再生，spec F） | M2 |
| microsoft/vscode | MIT | `packages/vviewer-highlight/assets/vscode/dark_modern.json`、`light_modern.json`（theme-defaults 扩展主题，JSONC 规范化与 include 内联后 vendor，色值未改动） | B |
| microsoft/vscode（extensions/theme-seti） | MIT | `packages/vviewer-highlight/assets/vscode-icons/seti/`（Seti 图标主题，清单 JSONC 规范化与格式改写后 vendor、`seti.woff` 原样拷贝；字形上游 jesseweed/seti-ui 同 MIT），溯源与修改明细见 `packages/vviewer-highlight/assets/vscode-icons/README.md` | 图标主题 T4 |

各组件的完整许可全文（LICENSE/LICENCE/COPYING/NOTICE 原文）随分发产物 `licenses/` 目录统一分发：由 `tools/license-bundle/license-bundle.mjs` 自 `pnpm-lock.yaml` 运行时闭包与 `cargo metadata` 采集至 `licenses/js/<pkg>/`、`licenses/rust/<crate>/`；无许可文件的依赖按声明许可回退 `tools/grammar-builder/canonical-licenses/` 对应 SPDX 全文写为 `LICENSE-canonical.txt`（仅允许清单内的许可可回退），并在 `manifest.json` 标明 `licenseSource: canonical` / `declaredLicense` / `fallbackReason`；声明许可不在允许清单、声明许可缺失或无法解析为 canonical、或依赖未登记时 fail-fast 人工裁定。开发期 `node_modules/<pkg>/LICENSE` 与 cargo registry 原文为采集来源。MPL-2.0 组件（JS/Rust 运行时闭包与离线引擎/foreign 组件）另随附 `SOURCE-NOTICE`（版本/不可变源码归档/上游仓库/commit 获取说明，MPL §3.2）。pnpm 闭包只统计 `importers.*.dependencies`（`devDependencies` 与 `optionalDependencies` 不纳入——可选平台包可能在目标环境未安装）；Rust 侧 `cargo metadata` 未传 `--filter-platform` 时取全部 target normal 依赖并集（多平台分发口径）。

**GPL 可选 CAD / 3D 渲染器包不在本表登记范围内**：`@bhxch/vviewer-gpl-renderers`（及 Release 资产 `vviewer-gpl-renderers-<ver>.tar.zst` / `vviewer-gpl-renderers-source-<ver>.tar.zst`）是独立可选包，不随任何主分发面分发、不进入主仓库依赖面，因此不新增主仓依赖行；其 AGPL-3.0-only / GPL-3.0 / LGPL-2.1 / Apache-2.0 / MIT 等第三方组件、许可全文、上游通知与对应源码见包内 `LICENSES/`、`THIRD_PARTY_NOTICES.md`、`SOURCE/` 与 `SOURCE-MANIFEST.json`（同 tag Release 的 `-source-` 资产同渠道履约）。
