# vviewer

网页版**只读**文件查看器：在浏览器里查看一个目录下的代码、Markdown、HTML、图片、音视频、PDF、压缩包、Office 文档与二进制文件（hex/结构树），不做任何编辑功能。面向自用与内网小团队场景，按开源工程标准建设（测试、E2E、license 合规）。

## 两种形态

| 形态 | 组成 | 适合 |
| --- | --- | --- |
| **纯前端** | SvelteKit 静态站点（`apps/web/build`），任意静态托管即可 | 查看本地文件（File System Access API / 拖拽），无需后端 |
| **后端单二进制** | `vviewer serve`（Rust + axum）+ 前端静态目录（`--web-dist`） | 浏览服务器上的目录；局域网共享（token 鉴权 / `--allow-lan`） |
| **桌面应用** | Tauri 2 薄壳（`apps/desktop`）：窗口 + 内嵌 server sidecar | 三平台装即用：无需 Node/静态托管，退出自动回收服务进程 |
| **Cloudflare Workers** | `server/worker`（workers-rs wasm 适配，业务核复用）+ Workers Assets 静态前端 | 无服务器部署：S3/WebDAV 挂载为文件来源（`VV_MOUNTS`）；无 watch/搜索/compute，前端自动降级；图表 kroki 代发端点可配（`VV_KROKI_HOST`） |

后端两档能力，由 `/api/health` 的 `capabilities` 宣告，前端自动适配：

- **档 1 file-server**：目录树、Range 文件流、服务端语言/编码检测、SSE 变更推送（文件修改自动刷新）、Bearer token 路径安全。
- **档 2 服务端计算（`--compute` + 可选 grammar 动态库）**：`--compute` 启用 Markdown 服务端渲染（comrak）与图表单图服务端渲染（graphviz/svgbob 原生引擎，health 宣告 `compute` + `diagrams`，图表按语言模式可切「服务端」档）；语法高亮由独立 grammar 动态库承载——库加载成功时 health 宣告 `compute-highlight` 与 `computeLanguages` 并挂载 `POST /api/compute/highlight`（**不要求 `--compute`**），库缺失/损坏/ABI 不匹配只告警不阻断启动，前端自动回退本地 wasm/hljs；计算策略在设置中心「计算」组切换 本地/远程/自动（旧服务端兼容判据：`compute` 且 `computeLanguages` 非空）。
- **kroki 代发 `--kroki-host`**（独立于 `--compute`）：配置 kroki 上游（默认 `https://kroki.io`）后 health 宣告 `kroki-proxy`，图表 kroki 通道改经 `/api/kroki` 服务端代发内联 svg（浏览器不直连 kroki.io；上游 host 只来自部署侧配置，SSRF 防线收口在服务端），代发不可用时自动回落浏览器直发。

跨文件搜索依赖 ripgrep（rg）——**可选**：缺失时自动降级系统 grep（功能差异：无大文件跳过、结果顺序不保证、正则为 ERE 方言、无列定位）；两者皆缺时搜索退回浏览器内执行。`GET /api/health` 经 `searchEngine` 字段宣告实际引擎。Workers 部署（配置/secrets/资产纪律/体积门禁/CI）见 [`server/README.md`](server/README.md)「Workers 部署」。

## 功能矩阵

| 格式 | 能力 |
| --- | --- |
| 代码/文本 | tree-sitter 高亮：core 集 284 语言 wasm + queries（manifest 301 = 296 wasm + 5 无 wasm 缺口；`gpl` 11 语言与 `exclude` groovy 单列）经「同源 → 服务端 → CDN」三层资产链按需加载（online 版默认走 npm CDN 拆分子包，offline 版内置全部 core；本地 dev/e2e 可用 lite 34 子集）；≤2MB 整文件高亮（失败 hljs 整文件兜底），>2MB 可视区懒高亮（chunk 失败行级 hljs 兜底，非流式来源 >200MB 降纯文本）；语言检测表对齐 helix（342 语言/670 扩展名），支持手动指定高亮语言（属性面板语言行 datalist / Tab 右键 / 状态栏浮层轻入口，检测值回显 placeholder，「（手动）」徽标标生效态，随会话快照恢复、复制标签页继承，置空回自动）；编码：BOM 识别 UTF-8/16/32（UTF-32 定长解码），严格 UTF-8 失败文本经 chardet 精判（Shift-JIS/Big5/EUC 系/windows-125x/KOI8-R 等白名单高置信采纳，低置信/映射外维持 gb18030 兜底——永不比今天更差；服务端 `X-VV-Encoding` 头仍最优先）；虚拟滚动；自动换行（设置中心「代码视图」/状态栏「换行」开关/Alt+Z，长行在视图宽度内折行，可变行高虚拟滚动）；状态栏实时显示引擎与执行位置 |
| JSON Lines | .jsonl/.ndjson 行卡片视图：逐行 JSON 美化 + 卡片级懒高亮、可变高度虚拟滚动、长行折叠、失败行计数随滚动渐进统计；窗口流式渐进加载（「已加载 N 行」，滚动到底才确定总行数）；非流式来源 >200MB 委托 code 纯文本 |
| Markdown | 本地管线：GFM 表格/任务列表、callout、KaTeX 公式、围栏代码高亮、TOC 侧栏、图片灯箱（图+图表 svg 共画廊导航 ←/→、缩放滚轮/+/−/按钮、拖拽平移、r/f 重置）；图表矩阵（按语言模式设置 + 运行时回退链）：本地打包引擎 mermaid/graphviz/nomnoml/svgbob（wasm 产物入包）+ CDN 直链引擎 excalidraw/bpmn/vega/vegalite/wavedrom/bytefield/dbml/d2（jsdelivr 按需动态 import，graphviz 渲染器可切 viz-js/hpcc）+ kroki 通道 30 类与源码模式，本地/CDN 引擎失败自动降 kroki img、kroki 上游为默认 kroki.io 时 plantuml/C4 再自动回落 PlantUML 官方服务器（自建 kroki 地址不回落，两跳均败落错误卡），plantuml/C4 亦可显式选「官方服务器」档直连官方渲染（失败自动回落 Kroki）+源码；mermaid 主题设置（auto 跟随外观）切换即时重画已开文档；--compute 时 graphviz/svgbob 可切服务端渲染、kroki 通道可经服务端代发（health `diagrams`/`kroki-proxy` 宣告）；math 围栏、图/源码切换；扩展语法 ==高亮==/++插入++/描述列表/行内脚注 ^[注]、callout 折叠后缀（[!note]- 收起 / [!note]+ 展开）、wikilink 页内锚跳与图片嵌入（[[#标题]] / ![[图\|宽]]）、代码块语言徽标（点击徽标即复制代码）、\(..\)/\[..\] 数学定界符与 \ce{} 化学式；导出：属性面板一键导出自包含单文件 HTML（交互壳剥离、图片 data URI 内联、KaTeX 排印样式全内联、mermaid svg 成品、静态目录）或经隐藏 iframe 打印模板唤起系统打印另存 PDF（@page A4、分页保护、mermaid 浅色重画）；后端版可切远程 comrak 渲染（双引擎样式归一） |
| HTML | 沙箱 iframe 预览（sandbox 无 `allow-scripts`）+ DOMPurify 净化，源码/渲染双视图 |
| 图片 | 常见位图/矢量格式：滚轮以光标为锚缩放、鼠标/触屏拖动平移、双指捏合、双击复位；markdown 图片灯箱（触屏拖动/捏合同效） |
| 音视频 | ArtPlayer 集成：mp4/webm 直接播，`.m3u8` 按需加载 hls.js、`.flv/.ts` 按需加载 mpegts.js |
| PDF | pdfjs 构建按浏览器能力感知选择（新特性齐备取现代构建，旧浏览器自动落兼容构建——core-js 先补全局再运行）canvas 渲染：默认适应宽度（封顶 100%，手机看横向页不超宽）、「↔ 适应宽度」与 −/＋ 档位、缩放保持阅读位置；文件内文本搜索定位 |
| 二进制 | hex 三列 dump（偏移/hex/ASCII）+ 结构树（PNG/IHDR 等字段展开）；offset 跳转、hex/UTF-8 双模式搜索（进度可取消、1000 命中截断）、字节检查器（属性面板展示，类型/字节序可切） |
| 压缩包 | zip（jszip）/ tar·tgz·tbz2·7z·rar（libarchive wasm）：包内树 + 条目递归预览（嵌套深度限 3 层，超限拒绝） |
| Office | docx 默认版式还原（file-viewer docx-preview 系，可切「简化视图」mammoth 语义 HTML）、xlsx/xlsm/xls 默认电子表格（file-viewer 版式还原，可切「简化视图」SheetJS 表格，>200 行截断）、pptx 默认演示文稿逐页还原（可切文本提纲卡片；引擎解析失败时错误卡一键改用提纲） |
| file-viewer 桥接格式 | 第一波 10 组：邮件 eml/msg/mbox、电子书 epub/fb2/umd、OFD 版式、CHM 帮助、Word 系 docx/doc/docm/dotx/dotm/odt/odp/rtf、演示 pptx/ppt/pot/pptm/potx/potm/ppsx/ppsm、表格变体 xltx/xlsb/xlt/xla/xlam/xltm/ods/fods/dbf/tsv、iWork pages/numbers/key、Hangul hwp/hwpx、WordPerfect wpd/wp/wp5/wp6；第二波 10 组：数据与字体 sqlite/parquet/avro/webarchive/ttf/otf/woff/woff2/wasm、Adobe 设计系 24 扩展名（psd/ai/eps/psb/idml/inx/…）、扩展图片 tiff/tif/heic/heif、地理 geojson/kml/gpx/shp（maplibre 地图）、Typst、DICOM、签名 21 扩展名、EDA、Draw.io drawio/dio、MIDI——@file-viewer 渲染器包桥接（Worker/WASM 资产三层解析链自托管 + SW CacheFirst，嵌套附件转交 vviewer 分派） |
| CAD / 3D 可选渲染器 | GPL 可选包（默认关闭、显式 opt-in，不随主资产分发、不自动下载；启用后仅 CAD / 3D 扩展名命中时按需懒加载）：web / desktop 在设置中心「网络资源 → GPL 可选渲染器（CAD / 3D）」填自托管目录 base URL（留空 = 禁用，仅接受以 `/` 结尾的 https 地址或同源绝对路径），保存后刷新页面生效（装配期读取一次，不做运行时热切换）；启用后 `.dxf/.dwg/.dwf/.dwfx/.xps` → `foreign-cad`、28 个 3D 模型扩展名（`.glb/.gltf/.obj/.stl/.ply/.fbx/.dae/.3ds/.3mf/.amf/.usd/.usda/.usdc/.usdz/.kmz/.step/.stp/.iges/.igs/.ifc/.3dm/.brep/.pcd/.wrl/.vrml/.xyz/.vtk/.vtp`）→ `foreign-model`（`.gltf` 的 code 视图保留为「打开方式」候选）；整包 manifest fail-closed（`cad`/`model` 任一不符整包拒绝，不提供部分启用），manifest 缺失/不合法/`coreVersion` 不符或 entry/chunk 加载失败走既有错误卡（其它文件不受影响；manifest 可重拉，entry 重试追加 `?retry=n`，chunk 级失败按错误文案提示刷新页面）；跨源 https 托管的引擎 worker 走既有跨源 worker blob 桥，同源自托管直通；许可见「发布产物 → GPL 可选 CAD / 3D 渲染器包」 |
| 大文件 | hex / JSON Lines / 代码文本窗口流式：首屏仅拉头部 + 首窗口，滚动续读/回看，块缓存 LRU 内存有界；本地文件 slice、后端 Range 分块拉取（压缩包条目等全量来源不流式）；code/jsonl 流式仅 UTF-8，非 UTF-8 自动回退全量；512MB 流式上限，到限提示转 hex |
| 打开方式 | 内容探测链：magic 签名（mp4 族品牌表/webm/webp/wav/flac/ogg/bmp/ico/gz/7z/rar 等——无扩展名或改名文件直达真渲染器；「二进制扩展名 + 签名不符」不参与改派防误伤）→ 文本嗅探 → hex 兜底；「打开方式」三入口——属性面板下拉 / 状态栏浮层 / Tab 右键子菜单——受限候选 + 「更多渲染器…」就地展开 registry 全量渲染器清单（per-tab 手动改派进会话快照，（手动）徽标），markdown 恒在候选兜底（.txt 可强制 markdown 渲染）；错误卡片快捷动作同链（含同格式候选渲染器）；同一格式有多个渲染器时（docx/pptx/xlsx/xls/xlsm/csv）可在设置中心「打开方式」节改默认渲染器 |
| 搜索 | 文件内（`/`）+ 全局（`Ctrl+Shift+F`）双实现：浏览器内 grep / 远程搜索（rg 可选：缺 rg 自动降级系统 grep，皆缺时 501 → 前端退回浏览器内 grep）；大文件文件内搜索为后台全文扫描（进度提示、可取消、结果随扫描累积） |
| Git 信息面板 | 右面板第三段（目录/属性/Git，探测可用才出现）：信息卡（分支/末次提交/工作区状态三态徽标——原始字节 hash 对比，CRLF/BOM 不误报）+ 行级 blame hover（≤2MB 全量 parse 路径，200 提交截断标注）+ diff 折叠区（未提交=工作区 vs HEAD / clean=HEAD vs HEAD^）+ 文件历史 log（≤50 条，条目展开提交详情与逐提交 diff）；纯前端 isomorphic-git worker 计算，**只读承诺**（fs 适配层与 worker 双侧零写通道，不读 config 凭据、零网络请求）；来源适用域 = 凡 store 能读出 `.git` 字节的**目录来源**（FS Access 本地根/服务端本地根/S3/WebDAV 直连/代理 remote），zip 内 .git 不承诺；worker chunk 懒加载，**离线首用**拉取失败段内报错可重试（重建 worker），探测失败目录负缓存同会话不重试 |
| 会话 | IndexedDB tab 快照恢复 + 目录句柄权限记忆（本地文件内容不保留，刷新后以占位提示重开） |
| 工作区 | 命名工作区分组管理数据来源（本地文件夹 / 后端路径，支持服务器多根 `--root` 与根内子目录）：tab 按组隔离，标签栏按钮簇切换器与管理面板（`Alt+W`）创建/切换/搜索，刷新后组结构与远端来源自动恢复 |
| 目录挂载 | 目录管理页（📁 / `Ctrl+Alt+M`）三组聚合：服务端根与静态/运行时挂载（能力徽标 + 在树中打开）、前端配置挂载（S3/WebDAV 直连或代理经服务器——新增→测试连接→保存、编辑、删除、打开；代理配置与服务器清单按指纹对账幂等重注册）、本机授权来源（localfs 句柄授权态 / 会话来源）；直连 = 浏览器内 SigV4 签名 fetch / PROPFIND 直访 S3/WebDAV（只读），**前置：目标端需配好 CORS**——S3 bucket 允许本站来源 GET + Range/expose 头，WebDAV 需放行 PROPFIND/GET（大概率被拦，表单有预检提示），未配置时给出特征化报错文案；直连凭据明文存浏览器 IndexedDB（管理页新增表单与列表双处警示）；挂载根与直连源不支持变更推送（状态栏按源标示），全局搜索对其走浏览器内扫描 |
| PWA | manifest + Service Worker：静态资产预缓存，grammar wasm/查询文件运行时缓存，离线可用（已缓存范围） |
| 外观 | helix 代码主题体系 + VSCode 主题导入（JSON/VSIX，亮/暗双槽独立记忆、IndexedDB 存储），hljs 兜底着色近似跟随代码主题 |
| 字体 | 界面/代码双槽字体族（18 项预设 + 手输多级回退栈）与字号（界面字号 10–28px / 代码字号 9–28px），代码字号驱动行高联动（虚拟滚动行高与 j/k 步长随动，已打开文件自动重排）；网络字体库：https 直链或本地上传 .ttf/.otf/.woff/.woff2（单文件 ≤30MB，先装载验证后入库），IndexedDB 持久化 + 启停/删除/样张预览 + 启动自动恢复，已启用项进两槽下拉（与预设撞车/哨兵名自动避让），删除时引用槽位回落默认 |
| 布局 | 双栏自由化：文件树/属性面板折叠（28px 竖条带展开钮）、中缝拖拽调宽（实时预览、松手落盘、双击重置默认，左 180–480px / 右 160–420px clamp）；标签栏右键隐藏 + 边缘悬停临时条（半透覆盖形态，移开 1.5s 自动收回、右键重显），桌面专属（≤900px 抽屉机制不变）；折叠/宽度/可见性随设置持久化，刷新/重启还原 |
| 专注模式 | 全屏阅读 zen：桌面 `Ctrl+Alt+Z` 或标签栏按钮簇 ⋯ 菜单「专注」条目进出（zen 态条目切「退出专注」，进入时 Toast 提示退出方式，桌面/移动端文案随断点分支）、`Esc` 逐层退出（面板打开时只关面板）、隐藏条右键菜单退出；与显式布局正交（进出不改写折叠/宽度/可见性字段，退出即还原），刷新后仍落 zen；移动端 ☰ 抽屉头部进入（iOS Safari 无长按菜单的回落入口）、右下浮钮退出（44px 触控标准）、系统返回键先关面板再退 zen（history 守卫项承接，不劫持正常前进后退） |
| 设置 | 统一设置中心（⚙ / `Ctrl+,`，全屏页十四组：外观/语言与辅助功能/字体/代码视图/图表/打开方式/Markdown/布局/搜索与排除/自动刷新/计算/存储与数据/网络资源/关于；「语言与辅助功能」节提供界面语言 zh-CN/en 与减少动效三态，全量 UI 文案随语言即时切换）；草稿模型：表单/JSON 双视图共享草稿（非法 JSON 标红停留、文本不丢），改动统一「应用」经订阅链一次生效、脏态关闭确认；导入/导出（schemaVersion 文件、合并=缺项保留现状 / 替换=整体覆盖、变更摘要逐组 diff）；存储与数据：八分类用量估算与精细清除（设置/会话快照/目录授权句柄/导入主题/导入图标主题/网络字体/挂载配置/运行时缓存）+ 恢复出厂（全分类+清缓存+注销 Service Worker）；关于：双端版本、存储用量与配额（usage 细分）、持久化存储申请 |
| 移动 | 601-900px 文件树收进抽屉（右栏保留），≤600px 右栏（目录/属性）再收进独立抽屉，触摸滚动可用 |

## 发布产物（GitHub Release）

每个版本 tag 的 GitHub Release 同时提供**联网版（online，默认名）**与**离线版（offline，
名称含 `-offline` / `_offline`）**资产；离线版仅在 Release 提供。资产矩阵由
`node tools/release-assets/plan-release-assets.mjs --version <ver>` 校验（当前 23 个资产：
core 11 / offline 8 / gpl 2 / gpl-source 2）。

| 资产 | 变体 | 说明 |
| --- | --- | --- |
| `vviewer-linux-x86_64` | online | server 主体（slim，无内置 grammar）；配 `vviewer-web-dist.zip` 使用；需 Rust 端高亮时另配 grammar 动态库 |
| `libvviewer-grammars-linux-x86_64.so` | core | 独立 Linux core grammar 动态库（online server 可选自配：放可执行同目录改名 `libvviewer-grammars.so`，或 `--grammar-lib` / TOML `grammar_lib` / `VV_GRAMMAR_LIB` 指定；缺失自动回退前端高亮） |
| `vviewer-offline-linux-x86_64.tar.zst` | offline | **offline server 单一离线包**：`vviewer` + `libvviewer-grammars.so`（同目录）+ `web-dist/` + `LICENSES/` + README；解包即用 |
| `vviewer-web-dist.zip` | online | 联网版前端静态目录（无 grammars/queries/foreign-assets/engines；运行时从 npm CDN 拉 grammar、按需加载 foreign/图表引擎） |
| `vviewer-web-dist-offline.zip` | offline | 离线版前端（内置 core grammar/queries、7 个允许的 CDN 引擎（不含 EPL-2.0 bytefield-svg）、foreign 合并树、`licenses/`） |
| `vviewer-vscode-<ver>.vsix` | online | 联网版扩展（ID `bhxch.vviewer-vscode`，同时上传商店）；**需要网络**按需下载 grammar 与 foreign 资产（无网回退 hljs/错误卡）；图表 CDN 引擎仍受 `vviewer.diagrams.allowRemoteServices`（默认 false）门控 |
| `vviewer-vscode-offline-<ver>.vsix` | offline | 离线版扩展（**仅 Release**，不进商店；独立 ID **`bhxch.vviewer-vscode-offline`**，显示名 `VViewer Offline`）；内置全部 core grammar/queries、7 个允许引擎、foreign 合并树与 `licenses/`。**与 online 版互斥**：两版共享命令/设置命名空间且自定义编辑器认领重叠，同一 VSCode 实例只能安装其一（从 VSIX 安装 offline 前先卸载 online） |
| `VViewer_<ver>_<arch>…` | online | 桌面安装包（Linux `.deb`/`.AppImage`、macOS arm64/x64 `.dmg`、Windows NSIS `.exe`；瘦 sidecar + online web dist，不带 grammar 库） |
| `VViewer_<ver>_offline_<arch>…` | offline | 桌面离线安装包（同 5 个安装包；附 offline web dist + core grammar 动态库放 sidecar 同目录，启动自动 Rust 高亮） |
| `grammar-wasm-core.tar.zst` | core | core grammar wasm+queries 快照（含 `LICENSES/`、索引与 helix `MPL-2.0.txt`/`LICENSE-README.md`、不含 copyleft；替代旧 `grammar-wasm.tar.zst`，旧名不再产出） |
| `vviewer-grammars-gpl-<ver>.tar.zst` | GPL 可选 | GPL 可选 grammar 包（`grammars/` + `queries/` + `LICENSES/` + `MPL-2.0.txt`/`LICENSE-README.md` + `SOURCE-MANIFEST.json`；仅 `class=gpl` 11 语言，显式获取） |
| `vviewer-grammars-gpl-source-<ver>.tar.zst` | GPL 源码 | 对应源码与完整构建输入（`SOURCE/` + `LICENSES/` + 查询源/构建脚本/依赖声明 `package.json`/`MPL-2.0.txt`，GPLv3 §6(d) 同渠道履约） |
| `vviewer-gpl-renderers-<ver>.tar.zst` | GPL 可选 | GPL 可选 CAD / 3D 渲染器包（`manifest.json` + `dist/` + `assets/` + `LICENSES/` + `THIRD_PARTY_NOTICES.md` + `SOURCE-MANIFEST.json`；默认关闭、显式获取） |
| `vviewer-gpl-renderers-source-<ver>.tar.zst` | GPL 源码 | CAD / 3D 渲染器对应源码与构建输入（`SOURCE/` + `LICENSES/` + `SOURCE-MANIFEST.json`，GPLv3 §6(d) 同渠道履约） |
| `vviewer-rust-licenses-<ver>.tar.zst` | core | Rust 运行时依赖许可全文与 `manifest.json`（覆盖独立 server 主二进制 / grammar 库与 desktop 壳；离线 server 包与 desktop 安装包内亦含 `licenses/rust/`） |

**online 与 offline 取舍**：

- online 版体积小、默认资产名不变；无网时代码高亮回落 hljs、foreign 格式落错误卡/降级，
  PWA 缓存访问过的 grammar/queries。
- offline 版用于断网环境：内置全部 core grammar（284 语言 wasm）+ queries、7 个允许的图表
  引擎（bytefield-svg 因 EPL-2.0 不内置，离线落源码块/kroki 回退）、10 个
  `@file-viewer/assets-*` 合并树（foreign 20 组）；**不内置网络字体预设**，也不改变
  kroki/PlantUML/open-vsx/外链图片等外部服务的默认门控；仍不含 GPL grammar（见下）。
- 体积预期与硬门限（硬门限由 CI 强制，超限即红；下表「本地实测参考」为 2026-12 人工
  记录，release notes 不自动写入实测值）：

  | 产物 | 硬门限 | 本地实测参考（2026-12） |
  | --- | --- | --- |
  | online vsix / offline vsix | ≤50 MiB / ≤500 MiB | online ~14 MiB；offline 合成 foreign 35.5 MiB（真实 foreign 约 150 MiB 原始，仍低于上限） |
  | online web-dist / offline web-dist | ≤40 MiB / ≤500 MiB（zip 字节口径） | online zip 14.69 MiB（展开 46.30 MiB）；offline zip 估算 115.33 MiB（展开 465.01 MiB） |
  | server 主二进制 / 独立 grammar 库 | ≤80 MiB / ≤300 MiB | — |
  | offline server 单包 | ≤600 MiB | — |
  | 桌面安装包 online / offline | ≤150 MiB/个 / ≤600 MiB/个 | — |
  | GPL 可选 npm 包（含源码） / 单产物许可目录 | ≤50 MiB / ≤10 MiB | GPL 包 ~16.8 MiB（11 语言含 `SOURCE/`） |
  | GPL 渲染器运行态 tar（`vviewer-gpl-renderers-<ver>.tar.zst`） | ≤60 MiB | 本地构建实测 ~4.97 MiB（2026-12；`manifest.json` + `dist/` + `assets/` + `LICENSES/`） |
  | GPL 渲染器源码 tar（`vviewer-gpl-renderers-source-<ver>.tar.zst`） | ≤150 MiB | 本地构建实测 ~88.23 MiB（`SOURCE/` + `LICENSES/` + `SOURCE-MANIFEST.json`） |
  | GPL 渲染器 npm 包（含 `SOURCE/`） | ≤200 MiB | 本地构建实测 110.95 MiB（含 `SOURCE/` 91.77 MiB、`LICENSES/` 0.27 MiB） |

**GPL 可选 grammar 包（默认关闭，显式 opt-in）**：

- 获取：Release 的 `vviewer-grammars-gpl-<ver>.tar.zst`（+ 同 tag 的 `-source-` 源码资产），
  或 npm `@bhxch/vviewer-grammars-gpl@<ver>`（同一 tarball 内含 `SOURCE/` 与 `LICENSES/`）。
  覆盖 11 个 `class=gpl` 语言（blueprint、drools、gas、hare、jinja2、jq、nginx、prolog、slint、
  spade、vala；逐语言许可，含 GPL/AGPL/LGPL/EUPL）。**不随任何主资产分发、不自动加载**。
- web / desktop GPL opt-in：把解包目录自托管为静态路径（例如放到 server `--web-dist` 下的
  `gpl-grammars/`，或任意静态站点），在**设置中心 → 网络资源 → 语法高亮（grammar CDN）→
  自定义**填入多基地址（多基以 `|` 分隔，每段须以 `/grammars/` 结尾；queries 自动按兄弟目录
  `/queries/` 推导）。**注意自定义档会替换构建期注入的 core 分包多基**：
  - **online 版**（同源层关闭）：必须先有一层提供 core——在自定义多基中同时保留 core 分包
    基址与 GPL base，例如
    `https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p1@<ver>/grammars/|…|…-p6@<ver>/grammars/|https://<host>/<path>/grammars/`
    （或以 `|` 分隔自托管/服务端层 core 基址 + GPL base；`<ver>` 为 core 包实际发布版本，
    与 Release/tag 一致或取 publish-npm 解析结果）。只填 GPL base 会使全部 core 语言回落 hljs。
  - **offline web-dist**（含 offline 桌面）：同源层已内建 core，自定义档只需填 GPL base。
  未配置/目录不可达时对应语言回退 hljs。
- VSCode：设置 **`vviewer.code.gplGrammarDir`** 指向解包后的 GPL 包目录（含
  `grammars/manifest.json` 与 `queries/`）；默认空 = 不启用；目录缺失/不可读仅告警并回退
  hljs。online/offline 两版均支持，不自动下载/启用。

**GPL 可选 CAD / 3D 渲染器包（默认关闭，显式 opt-in）**：

- 获取：Release 的 `vviewer-gpl-renderers-<ver>.tar.zst`（运行态：`manifest.json` + `dist/` +
  `assets/` + `LICENSES/` + `THIRD_PARTY_NOTICES.md` + `SOURCE-MANIFEST.json`，解包目录即可
  作为自托管目录）与同 tag 的 `vviewer-gpl-renderers-source-<ver>.tar.zst`（`SOURCE/` +
  `LICENSES/` + `SOURCE-MANIFEST.json`），或 npm `@bhxch/vviewer-gpl-renderers@<ver>`
  （完整包布局，含 `SOURCE/`、`README.md`、`package.json`）。包含 CAD（`foreign-cad`：
  `.dxf/.dwg/.dwf/.dwfx/.xps`）与 3D 模型（`foreign-model`：`.glb/.gltf/.obj/.stl/.ply/.fbx/
  .dae/.3ds/.3mf/.amf/.usd/.usda/.usdc/.usdz/.kmz/.step/.stp/.iges/.igs/.ifc/.3dm/.brep/.pcd/
  .wrl/.vrml/.xyz/.vtk/.vtp`）两个渲染器及运行所需 wasm/js 资产切片。**不随任何主资产分发、
  不自动下载/加载**；未启用时体积、首屏请求与现有扩展名归属零变化（`.gltf` 维持 code 文本兜底）。
- 自托管目录布局（npm 完整包布局；Release 运行态 tar 为其运行子集，缺失的 `SOURCE/` 见
  `-source-` 资产与 npm 包内副本，`README.md`/`package.json` 见 npm 包；须经 HTTPS 或同源绝对路径提供，URL 以 `/` 结尾）：`manifest.json`（宿主
  加载契约，`coreVersion` 须与宿主 `@file-viewer/core` 精确匹配）、`dist/`（ESM 渲染器
  bundle + host-core shim）、`assets/viewer/`（wasm/js 资产切片）、`LICENSES/`（许可全文与
  索引）、`THIRD_PARTY_NOTICES.md`（组件/版本/许可/用途/源码引用表）、`SOURCE-MANIFEST.json`
  （运行态产物 sha256 ↔ 源码/许可）、`SOURCE/`（对应源码压缩归档、集成快照与构建器源，含
  `BUILDING.md`）、`README.md`、`package.json`。
- web / desktop GPL opt-in：**设置中心 → 网络资源 → GPL 可选渲染器**填入自托管目录 base URL
  （如 `https://example.com/gpl-renderers/`；留空 = 禁用，仅接受以 `/` 结尾的 https 地址或
  同源绝对路径）；**保存后刷新页面生效**（装配期读取一次，不做运行时热切换）。启用后上述
  扩展名命中对应渲染器，`.gltf` 的 code 视图保留为「打开方式」候选；manifest 缺失/不合法/
  `coreVersion` 不符或 entry/chunk 加载失败走既有错误卡（其它文件不受影响；manifest 可重拉，
  entry 重试追加 `?retry=n`，chunk 级失败按错误文案提示刷新页面），**整包契约 fail-closed**
  （`cad`/`model` 任一不符整包拒绝，不提供部分启用）。跨源 https 托管的引擎 worker 走既有
  跨源 worker blob 桥，同源自托管直通。
- 许可与对应源码：包内含 AGPL-3.0-only（`@flyfish-dev/cad-viewer`、`dwf-viewer`）、
  GPL-3.0（`@mlightcad/libredwg-web`）、LGPL-2.1（`occt-import-js`）等 copyleft 组件，以及
  Apache-2.0 / MIT 等宽松许可组件；许可全文与上游通知见 `LICENSES/`，组件与源码引用表见
  `THIRD_PARTY_NOTICES.md`，对应源码（压缩归档 + 构建输入）见 `SOURCE/`，逐运行态产物
  sha256 映射见 `SOURCE-MANIFEST.json`；同 tag Release 另附
  `vviewer-gpl-renderers-source-<ver>.tar.zst`（GPLv3 §6(d) 同渠道履约）。
- 边界：**不进入** online/offline web dist、vsix（online/offline）、桌面安装包、offline
  server 包、GitHub Pages、server grammar 库、PWA 预缓存与主仓库依赖面（web release gate 与
  依赖隔离门在 CI 强制）；第一版仅 web/desktop（不接 VSCode 扩展；不启用 renderer-3d 的
  geo3d / 完整 IFC 入口，`.ifc`/`.3dm` 仅走上游模型插件说明态）。构建器与手动冒烟脚本见
  `tools/gpl-renderers-builder/`，发布履约与首次发布手工前置见
  [docs/release-license-runbook.md](docs/release-license-runbook.md)。

**许可全文位置**：

- web / Pages / vsix：`licenses/`（`LICENSE`、`THIRD_PARTY_NOTICES.md`、
  `helix/{MPL-2.0.txt,LICENSE-README.md}`、`js/<pkg>/` 运行时依赖全文；offline 另含
  `grammars/core/<lang>/`、`foreign/`、`engines/`）。Pages 部署在 `/licenses/`（如
  `/licenses/LICENSE`、`/licenses/THIRD_PARTY_NOTICES.md`），设置中心「关于」节链接指向本地
  许可副本。
- 桌面安装包：两版 Tauri 资源 `licenses/` 均含 `LICENSE`、`THIRD_PARTY_NOTICES.md`、
  `helix/{MPL-2.0.txt,LICENSE-README.md}`、`js/`、`rust/`；offline 另含
  `grammars/core/<lang>/`、`foreign/`、`engines/`（online web dist 无离线资产，故无这三族）。
  offline server 单包：`LICENSES/` 含 JS/Rust/grammar/helix/foreign/engines 全文；
  独立 server 主二进制 / grammar 库：随 `vviewer-rust-licenses-<ver>.tar.zst`
  （`rust/` + `manifest.json`）。web / vsix / Pages 无 Rust 运行时，不含 `rust/` 目录。
- npm grammar 包：`LICENSES/` + `GRAMMAR_LICENSES.md`（指向全文的索引）+
  `THIRD_PARTY_NOTICES.md` + `MPL-2.0.txt` + `LICENSE-README.md`；GPL 包另含 `SOURCE/`、
  `SOURCE-MANIFEST.json`；源码包 `@bhxch/vviewer-*` 随附 `THIRD_PARTY_NOTICES.md`、生成后的
  `LICENSES/` 与 highlight `assets/MPL-2.0.txt`。
- 完整许可政策与来源见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；旧版本补救
  （npm deprecate、旧 Release 删除并保留 tag）见
  [docs/release-license-runbook.md](docs/release-license-runbook.md)。

## 快速开始

### 后端单二进制（推荐）

```bash
pnpm install
pnpm gen:sources      # 必需：生成 languages.json 等（构建源头化，不入库）
pnpm build:all        # 前端 → apps/web/build + cargo build --release → server/target/release/vviewer

./server/target/release/vviewer serve --root /path/to/data --web-dist apps/web/build
# 打开 http://127.0.0.1:8321（本机免鉴权；局域网加 --allow-lan --token-gen）
```

需要服务端计算时：`--compute` 启用 Markdown 服务端渲染与图表单图渲染；server 端语法高亮
由独立 grammar 动态库承载，库文件存在（`--grammar-lib` / 同目录 `libvviewer-grammars.so` /
`VV_GRAMMAR_LIB`）即自动启用（health 宣告 `compute-highlight`，**无需 `--compute`**），缺失时
正常启动并回退前端高亮。本地构建 grammar 动态库（需全量 grammar 源树；**无需构建 wasm**）：

```bash
pnpm gen:sources
node tools/grammar-builder/build.mjs --fetch
node tools/grammar-builder/gen-licenses.mjs
cargo build --release --manifest-path server/Cargo.toml -p vviewer-grammar-lib
```

kroki 图表通道需服务端代发时追加 `--kroki-host <上游>`（独立于 `--compute`）；跨文件搜索
除外：属文件服务基础能力，无需 `--compute`——rg 可选，缺失时自动降级系统 grep（差异与引擎
宣告见上）。全部参数可改用 TOML 配置文件承载（`--config`，含 `grammar_lib`、S3/WebDAV
附加挂载 `[[mount]]` 与 kroki 上游节）：全参示例与 600 权限建议见
[`server/README.md`](server/README.md)「配置文件」。

### 桌面应用（Tauri 薄壳）

tag（`v*`）推送后 release workflow 在 GitHub Release 附三平台安装包（**未签名直出**，
安装时多一步手动放行）：

| 平台 | 产物 | 安装与放行 |
| --- | --- | --- |
| Windows | `.exe`（NSIS 安装器） | 双击安装；SmartScreen 弹「已保护你的电脑」→ **更多信息 → 仍要运行** |
| macOS | `.dmg`×2（Apple silicon / Intel 分产物） | 挂载拖入 Applications；首次启动被 Gatekeeper 拦截 → **系统设置 → 隐私与安全性 → 仍要打开**（只首次需要；右键 → 打开仅旧版 macOS 有效，macOS 15 起已移除） |
| Linux | `.AppImage` / `.deb` | AppImage `chmod +x` 后直跑；发行版缺 libfuse2 报「dlopen libfuse.so.2 失败」时 `sudo apt install libfuse2`，或以 `./VViewer*.AppImage --appimage-extract-and-run` 免 fuse 兜底运行；deb `sudo dpkg -i *.deb` |

应用为单实例薄壳：启动时内嵌 server sidecar（只绑 127.0.0.1、内核随机端口，无
token、`--allow-lan` 未开），就绪后窗口导航本机页面，退出自动回收子进程。Release 另
提供 offline 桌面安装包（`VViewer_<ver>_offline_<arch>…`，内置 core grammar 库与 offline
web dist，断网即用）；桌面端 online/offline 打包细节见
[`apps/desktop/README.md`](apps/desktop/README.md)。发布前按[手动冒烟清单](apps/desktop/README.md#手动冒烟清单)（含发布前必过的故障路径
抽查）逐项过一遍；从源码
本地运行/打包见 [`apps/desktop/README.md`](apps/desktop/README.md)「本地开发」。

### 纯前端（静态托管）

```bash
pnpm install
pnpm gen:sources
pnpm --filter web build:online    # 联网版（无内置 grammar/queries/foreign/引擎，走 CDN）
pnpm --filter web build:offline   # 离线版（需先备全量 grammar + tools/offline-assets 产物）
# 将 apps/web/build/ 整目录部署到任意静态托管（Nginx/对象存储/GitHub Pages 等）
```

`pnpm --filter web build` 为本地 dev/e2e 缺省构建（保留同源层，不走变体门禁）。

**GitHub Pages**：推送到 main（前端面变更）时 `pages-deploy.yml` 自动构建并部署到
`gh-pages` 分支——**online 构建**（无内置 lite grammar，运行时走 npm CDN）+ `/licenses/`
静态许可目录（`LICENSE`、`THIRD_PARTY_NOTICES.md`、helix MPL、JS 运行时依赖全文；
设置中心「关于」节的许可链接指向本地副本）。项目站点会自动注入子路径 base
（`VV_BASE_PATH=/<repo>/`，贯通 SvelteKit 路由、PWA manifest 与高亮资产路径；
`<owner>.github.io` 用户站点自动按根路径）。首次启用需在 Settings → Pages 把 Source
设为 `gh-pages` 分支。自建托管需子路径部署时同样以 `VV_BASE_PATH=/前缀 pnpm --filter web build:online` 构建。

打开页面后拖入或选择本地文件夹即可浏览；`file://` 直开不可用（worker/模块限制），需经 HTTP 访问。

## 架构概览

pnpm workspace monorepo：

```
packages/
  vviewer-core/             TreeStore/TabStore 抽象、格式派发器与流式读上下文（StreamCtx）、编码检测（框架无关）
  vviewer-highlight/        web-tree-sitter Worker 管线、helix 查询继承/injection、语法资产三层解析链（同源→服务端→CDN）、主题
  vviewer-markdown/         markdown 完整渲染组合包：五步管线（高亮/图表/KaTeX/复制/灯箱）+ enrich + 导出装配 + CSS 单源（引入即完整效果）
  vviewer-markdown-highlight-worker/ markdown 围栏高亮的零配置 Worker 装配（一行 attach，失败回落主线程默认高亮器）
  vviewer-render-text/      代码（虚拟滚动/降级链/窗口流式）、markdown 转出口（实现迁 @bhxch/vviewer-markdown）、HTML 沙箱、文件内搜索
  vviewer-render-doc/       pdfjs、docx/xlsx/pptx
  vviewer-render-binary/    hex dump（窗口流式/搜索/检查器）、结构树
  vviewer-render-media/     ArtPlayer/hls.js/mpegts.js、图片
  vviewer-render-archive/   jszip/libarchive 包内树与递归预览
apps/web/           SvelteKit 5 + adapter-static 壳（AppShell/FileTree/TabBar/ViewerPane）、PWA
apps/desktop/       Tauri 2 桌面薄壳：spawn server sidecar（VV_READY 就绪导航/单实例/退出回收）
server/             Rust axum：tree/file/events SSE/ticket/search/compute（markdown·图表）/kroki 代发端点，只读；主二进制 slim，高亮经可选 grammar 动态库（server/grammar-lib，core grammar 集）
```

设计与实施文档（含各里程碑验收标准与实测数据）：

- 设计 spec：`docs/superpowers/specs/2026-10-06-vviewer-design.md`
- 实施计划：`docs/superpowers/plans/2026-10-07-m1-skeleton.md` … `2026-10-07-m7-pwa-polish.md`（M1 骨架 / M2 高亮 / M3 markdown+HTML / M4 二进制媒体 / M5 server / M6 compute+搜索 / M7 PWA+打磨）
- 后续特性 spec/plan 同目录按日期排列：rg 缺失降级 grep、格式覆盖与打开方式、JSON Lines 查看器、VSCode 主题、工作区多根、tab 动作、hex 增强、IO 级流式、外观订阅中心化、渲染器/语言手动指定、图表 CDN 引擎与服务端图表、渲染器自选展开×签名扩表×编码探测等
- E2E 场景文档：`docs/e2e/`；历轮测试报告：`docs/report/e2e/`
- 部署细节：`docs/deploy.md`；server 参数与安全：`server/README.md`

## 开发

**首次拉取必做**（构建源头化：grammar 生态源清单与查询/主题资产随 helix pin 再生，
**不入库**；该步需联网——CI 亦跑同一步）：

```bash
pnpm gen:sources              # 再生源清单产物（languages.toml / build-list / queries / themes /
                              #   server manifest / 扩展名清单）——缺它则构建报错、部分用例跳过
                              #   （消费端缺失一律指向本命令）
```

```bash
# grammar 源树 + 许可/core manifest（grammar 动态库前置；全量浅取约 3-4GB 源树）：
node tools/grammar-builder/build.mjs --fetch
node tools/grammar-builder/gen-licenses.mjs   # 许可索引/全文 + grammars-core-manifest.json

# 全量 wasm 资产（offline web/vsix 高亮需要；~230MiB wasm；grammar 动态库不需要本步）：
node tools/grammar-builder/build.mjs --self-build --all

# 离线版额外资产（foreign 合并树 + 7 个允许的图表引擎，输出不入库）：
node tools/offline-assets/fetch-foreign-assets.mjs --out tools/offline-assets/out
node tools/offline-assets/fetch-cdn-engines.mjs --out tools/offline-assets/out

# 前端 / 扩展变体
pnpm --filter web build:online                 # 联网版前端
pnpm --filter web build:offline                # 离线版前端（依赖上面 wasm 全量 + 离线资产）
pnpm --filter @bhxch/vviewer-vscode build:online
pnpm --filter @bhxch/vviewer-vscode build:offline

# server 主二进制 + grammar 动态库（服务端高亮 / e2e-server 需要；产物同目录自动加载）
cargo build --manifest-path server/Cargo.toml -p vviewer -p vviewer-grammar-lib
```

> grammar 动态库只需 `pnpm gen:sources` + `build.mjs --fetch` + `gen-licenses.mjs`（原生编译
> grammar 源树，**不需要 `--self-build`**）；`--self-build --all` 仅 offline web/vsix 的高亮
> wasm 需要。`pnpm gen:grammars` 仅构建 lite 34 语言子集（本地 dev fixture）；offline 构建与
> 高亮 e2e 的 wasm 须用上列 `--fetch` + `--self-build --all` 全量命令。
>
> web 变体构建说明：`build:online`/`build:offline` 末尾内置 `tools/web-release-gate.mjs`
> （缺 `--zip` 时用纯 Node deflateRaw + zip 头/EOCD 估算 web-dist 体积）；release workflow
> 会在打包 `vviewer-web-dist*.zip` 后再跑一次 `--zip` 实包门禁做精确复核。未设
> `VV_WEB_VARIANT` 的默认 `pnpm --filter web dev` / `build` 会在 `apps/web/static/licenses/`
> 生成运行时许可全文（已 gitignore，不入库）；变体构建改用 `.svelte-kit-variant-static-<variant>/`
> 目录且不触碰主 `static/`。

```bash
pnpm test                     # vitest 全仓单元测试
cargo test --manifest-path server/Cargo.toml   # Rust 单元/集成测试
cd apps/web && npx playwright test             # E2E 默认通道（chromium + mobile 双 project）
cd apps/web && npx playwright test -c playwright.server.config.ts   # E2E 服务端通道（需先 gen:sources + build.mjs --fetch + gen-licenses.mjs、pnpm build 与 cargo build -p vviewer -p vviewer-grammar-lib）
pnpm lint                     # ESLint 全仓门禁（runes/a11y/i18n 纪律，CI 同款）
pnpm typecheck                # TS 类型检查（含 svelte-check）
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings   # clippy 门（CI 同款，警告即失败）
```

E2E 双通道（Playwright/chromium）：默认通道 `apps/web/e2e/`（桌面全量场景 + 移动视口 375×667 触摸冒烟，mock 数据经 vite preview 伺服）；服务端通道 `apps/web/e2e-server/`（release 二进制伺服真实后端）。各域场景说明见 `docs/e2e/`，历轮测试报告见 `docs/report/e2e/`。

桌面 crate（`apps/desktop/src-tauri`，独立 manifest）不在 CI 门禁内（仅 release 打包触达）：涉及提交请本地跑 `cargo clippy` 自查。

## License

本项目以 Apache-2.0 许可发布。运行时分发的第三方组件及其许可清单见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；允许的运行时许可清单、MPL-2.0 边界与完整许可全文位置见该文件与[发布产物](#发布产物github-release)节（各分发面按变体随附 `licenses/` 或 `LICENSES/`：JS 运行时依赖全文两版共有；Rust 依赖全文仅随 Rust 二进制分发面；grammar/离线资产许可仅 offline 与 GPL 分发面）。

`class=gpl` 的 11 个 copyleft grammar 不进入主 Apache-2.0 资产与 server 动态库，单独通过 `@bhxch/vviewer-grammars-gpl` 与 Release 的 `vviewer-grammars-gpl-*`（含对应源码）显式选择使用。GPL 可选 CAD / 3D 渲染器包（含 AGPL-3.0-only / GPL-3.0 / LGPL-2.1 组件）同样不进入任一主分发面，单独通过 `@bhxch/vviewer-gpl-renderers` 与 Release 的 `vviewer-gpl-renderers-*`（含对应源码）显式选择使用，许可全文与对应源码见包内 `LICENSES/` 与 `SOURCE/`。旧版本的补救步骤（npm deprecate、旧 Release 删除而保留 tag）见 [docs/release-license-runbook.md](docs/release-license-runbook.md)。
