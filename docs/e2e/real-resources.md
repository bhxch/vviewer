# 真实资源验证域（OpenVSX / 字体生效 / tree-sitter / 真实媒体 URL 源 / 真实组合）— e2e 场景

> 来源：spec `docs/superpowers/specs/2026-12-21-e2e-real-resource-coverage-design.md` + plan `docs/superpowers/plans/2026-12-21-e2e-real-resource-coverage.md`（2026-12-21 真实资源批）。
>
> 脚本：`apps/web/e2e/b-real-fonts.spec.ts`（FNT-21~26）、`apps/web/e2e/b-real-openvsx.spec.ts`（OVX-06~11）、`apps/web/e2e/b-real-tree-sitter.spec.ts`（TSS-01~05）、`apps/web/e2e/b-real-resources.spec.ts`（RRL-01~04）、`apps/web/e2e/b-real-combos.spec.ts`（COMBO-01、MRK-COMBO-01）；OVX-05 迁移在既有 `apps/web/e2e/b-openvsx.spec.ts`。
>
> 共用 helper：`apps/web/e2e/realResources.ts`（非 spec 文件，Playwright 自动收集面不含它）。

## 1. 目的与来源

本域把「真实存在的外部资源」引入浏览器黑盒 e2e，仍坚持 **URL 在运行期引入、不提交任何二进制/大文件**：

1. 真实 Open VSX 插件：颜色主题真安装并生效、图标主题（对象型 `fonts[].src` + NLS 标签、多字体 `fontId`）真渲染、真实更新闭环、非主题预检拒绝、页面 URL 形态与真实 404；
2. 真实字体生效：`document.fonts.load`（faces 非空且 loaded）+ `check` + computed `fontFamily` 首项 + canvas 宽度差三证，reload 恢复与删除回落；
3. tree-sitter 真实源码冒烟（CI 11 语矩阵 + 本地扩展语言）与真实 CDN 语法包端到端、运行时 wasm 精确版本对拍；
4. 真实图片/PDF/Office/ZIP/源码经「打开 URL」源打开，真实 markdown 外链图 manual → 点击放行；
5. 真实资源组合：One Dark Pro × 真实字体 × 真实 Rust 源码 tree-sitter × 代码字号；真实外链 PNG × markdown 渲染/TOC/KaTeX/mermaid/搜索/灯箱（MRK-COMBO-01）；
6. 顺带收掉基线本机 4 failed（foreign CDN 资产浏览器直连失败，见 §5）。

## 2. Helper 设计（`realResources.ts`）

方案 B：**Node 侧抓取 + `page.route` 下发**。浏览器保持离线/确定性，真实字节走完整产品管线；本机/CI 走同一路径。

| 导出 | 行为 |
| --- | --- |
| `readProxyFromEnv(env?)` | 按 `HTTPS_PROXY`/`https_proxy`/`HTTP_PROXY`/`http_proxy`/`ALL_PROXY`/`all_proxy` 顺序取首个可解析值 → `{ server, username?, password? }`（凭据 `decodeURIComponent`，无 scheme 补 `http://`）；全无返回 `undefined`（CI 直连） |
| `fetchReal(url, opts?)` | 模块级单例 `request.newContext({ proxy, maxRedirects: 20, timeout: 30_000 })` GET；返回 `{ url, status, headers, body: Buffer }`（HTTP 错误状态照常返回）；传输层异常抛 `RealResourceError`（含 URL 与 cause）；模块级 Promise 缓存 + in-flight 去重，失败条目自动剔除可重试；`opts.timeoutMs` 缺省 30s |
| `realReachable(probeUrl, timeoutMs = 10_000)` | 复用 `fetchReal` 的短超时探测：任何 HTTP 响应（含 4xx/5xx）即 `true`，抛错 `false`。**只判网络是否可达**——资源 404/布局漂移必须让用例红，不得被 skip 掩盖 |
| `routeReal(page, match, opts?)` / `routeRealPrefix(page, prefix, opts?)` | 注册 `page.route`；`match` 为 string（URL 前缀）/ RegExp（完整 URL）/ predicate。命中即记入 `hits`（按到达序），经 `fetchReal` 取真实响应并 `route.fulfill`（透传状态码 + 过滤后的头；剔除 `content-encoding`/`content-length`/`transfer-encoding`/`connection`/`keep-alive` 逐跳头——APIRequestContext 返回已解压 body）；上游抓取失败时 `fulfill(502 text/plain)` 让 UI 断言给出可见错误。`routeRealPrefix` 为 string 前缀形态别名 |
| `clearRealCache(url?)` | 清空模块级缓存；传 `url` 时仅失效单个 URL（TSS/RRL 的 429/503 重试只清当前条目，不丢已预热缓存） |

- **不实现 `routeRealMap`**：设计稿 §4.1 曾列该名，实际所有消费面（字体 CSS 前缀 + `@import` + 切片、OpenVSX 多端点、p3 语法包 manifest/wasm）均由 `routeRealPrefix` / `routeReal` 前缀匹配覆盖，按 URL 动态解析无需额外抽象。
- **不提交任何外部资源**：spec 源码只出现 URL 常量与公开元数据名；抓取结果只在测试进程内存缓存（模块级 Map），不落盘、不入库。

## 3. 公共口径：SW block / chromium-only / 离线 skip

1. **SW 屏蔽**：用到 `page.route` 拦截外部资源的 spec / describe 一律 `test.use({ serviceWorkers: 'block' })`——SW 的 fetch handler 放行的请求不进入页面路由栈（`page.route` 拦不到），屏蔽后求确定性（b-foreign-office / b-foreign-office-2 整文件；b-user-feedback 仅 UFB-03 describe；b-real-* 全文件）。
2. **仅 chromium project**：真实资源用例与视口无关，避免双 project 重复抓取；每个用例首行 `skipNonChromium(testInfo)`（`testInfo.project.name !== 'chromium'` → skip）。mobile project 因此按设计跳过全部真实资源用例（WTS-01 先例）。
3. **离线 / 限流 skip**：入口先 `realReachable(...)`（多为 8~10s）探测，不可达即 `test.skip(true, '离线：…')`；RRL/TSS/FNT（含 FNT-21..24/26 路由目标预热）的 `fetchRealOrSkip` 对网络异常 / HTTP 429 / 503 清该 URL 缓存重试一次后仍失败则 skip；其余非 200（含 404）就地断言红灯。COMBO-01 三个域各一探针（raw.githubusercontent.com / open-vsx.org / cdn.jsdelivr.net）全可达才跑。
4. **因果锚**：`routeReal*` 返回的 `hits` 数组用于正向证明浏览器确实经路由取了对应 URL（字体 woff2/style.css、OpenVSX 元数据/manifest/vsix、p3 manifest/java.wasm、PNG/PDF/Office/ZIP/C 源码），避免「本地缓存/旧 DOM 假绿」。
5. **正断言先行**：真实生效类场景先立正向面（如 faces 非空、note 文案、树行 glyph、首行逐字符一致），再做负断言（无错误卡、无 `%themeLabel%`、无 `errors.*` 裸码）。

## 4. 场景清单

| 编号 | 脚本 | 前置/步骤 | 期望 |
| --- | --- | --- | --- |
| OVX-05（迁移） | `b-openvsx.spec.ts` | 保留原编号与原断言（真拉 One Dark Pro 安装成功 + 列表行）；原 `ovxReachable` 换 `realReachable(..., 8000)`；chromium-only；`page.goto` 前 `routeRealPrefix(page, 'https://open-vsx.org/')`；仅该用例注册路由（OVX-01..04 mock 不受影响） | 本机经 helper 走真字节可跑（不再依赖浏览器直连）；离线 skip；`已从 Open VSX 安装 \d+ 个主题` + One Dark 行可见 |
| OVX-06 | `b-real-openvsx.spec.ts` | 外观组填标识 `zhuangtongfa.material-theme` → 安装；亮暗模式 light + 亮色界面主题选 `One Dark Pro（暗）` → 应用；fetchReal 读线上 `version` 动态对拍行 pill | note 恰 `已从 Open VSX 安装 5 个主题` 且无错误 title；5 行 One Dark Pro 行 pill 为 `v<live>`；`style#vv-code-theme` 含 `--ui-bg: #282c34;` 且 body 背景计算值 `rgb(40, 44, 52)` |
| OVX-07 | 同上 | 图标主题填 `vscode.vscode-theme-seti` → 安装 → 选 `Seti (Visual Studio Code)（vsix）` → 应用 → 注入 `app.ts` → reload → 删除并应用 | note 恰 1 个主题；option 不含 `%themeLabel%`（NLS 解析为 `Seti (Visual Studio Code)`）；树行 `.vv-file-icon` 单字符非空白；`vv-iconfont-imported:` face loaded、computed fontFamily 含前缀；reload 后图标仍渲染；删除后树行图标归零 |
| OVX-08 | 同上 | 图标主题填 `file-icons.file-icons` → 安装（2 主题）→ 选 `File Icons（vsix）` → 应用 → 注入 `main.c` | `.vv-file-icon` 文本非空；`vv-iconfont-imported:` 前缀 FontFace ≥ 2 且至少一个 loaded；computed fontFamily 匹配多字族形态 |
| OVX-09 | 同上 | 安装 `zhuangtongfa.material-theme@3.20.6` → 选亮色槽并记录引用 value →「检查更新」→ 更新到线上最新版 | note `「One Dark Pro」有更新：3.20.6 → <live>` → `已更新「One Dark Pro」到 v<live>`；1 行 pill 刷至 live、仍 4 行 v3.20.6；槽引用 value 前后相等；应用后 `--ui-bg: #282c34;` 仍注入 |
| OVX-10 | 同上 | 图标主题填 `esbenp.prettier-vscode`（真实非主题扩展，manifest 无 themes/iconThemes） | note 含「该扩展不含主题」与扩展标识；`page.on('request')` 计 `/\.vsix$/` 为 0（预检拒绝，不下载整包）；主题行 0 |
| OVX-11 | 同上 | 页面 URL 形态 `https://open-vsx.org/extension/zhuangtongfa/material-theme` 安装；另填不存在标识 `no-such-publisher.no-such-ext-xyz` | 页面 URL 形态安装 5 主题；不存在扩展真实 HTTP 404 → note 含 `Open VSX 安装失败` / `HTTP 404` / `GET https://open-vsx.org/api/no-such-publisher/no-such-ext-xyz`，不崩、主题行仍 5 |
| FNT-21 | `b-real-fonts.spec.ts` | URL 通道添加真实 JetBrains Mono woff2（名 `RealMono`）→ 选代码槽 → 应用 → reload → 删除确认并应用 | 生效三证：faces 非空全 loaded + `check` true；canvas 同串宽度差 > 0.5；`.vv-code-pre` computed fontFamily 首项 `RealMono`；`style#vv-font` 含 `--vv-code-font: "RealMono",`；reload 后仍 loaded；删除后 face 归 0、回默认栈、宽度差 < 0.5 |
| FNT-22 | 同上 | 预设 single 点 jsdelivr：JetBrains Mono 与 Inter 真实 URL | note 成功、hits 命中真实 woff2；Inter 入代码槽；faces loaded/check、宽度差（`"Inter", serif` vs `serif`）> 0.5、computed 首项 `Inter`；直接回归 single 型 URL 缺陷 |
| FNT-23 | 同上 | 预设 css 型 LXGW WenKai 点 jsdelivr（style.css + `@import` + 切片真实字节） | 管理行 `.vv-settings-font-status[data-load-state="ready"]` 可见；hits 含 `style.css`；`document.fonts.load(…,'汉字测试')` loaded + check true；拉丁串 48px 宽度差 > 0.5；选界面字体槽 → `--vv-ui-font: "LXGW WenKai",` + body computed 首项；reload 后 link 重建恰 1 且 fontReady 仍真 |
| FNT-24 | 同上 | Node `fetchReal` 取真实 Fira Code woff2（>1000B）→ `setInputFiles` 本地上传为 `RealUpload.woff2` | note 已添加；faces loaded/check、canvas 宽度差 > 0.5；reload 后仍 loaded |
| FNT-25 | 同上 | 离线探测 jsdelivr package.json → 逐条 `fetchRealOrSkip` `FONT_PRESETS` 全部 7 族 17 条源（css 3×3 + single 4×2；网络异常/429/503 重试一次后 skip） | 每条 200；woff2 源 content-type 含 `font` 且字节 > 1000；css 源 content-type 含 `css`（源 URL 漂移变确定性红灯） |
| FNT-26 | 同上 | 添加 `RealMono` 选代码槽 + 代码字号 16 回车 → 应用 → 注入打开 301 行文件 | `--vv-code-font-size: 16px` / `--vv-code-line-height: 24px` / `--vv-code-font: "RealMono",`；行盒 24px；computed 首项 RealMono；宽度差保持；点击代码区按 `j` scrollTop 恰 24、可视区顶行 `data-line=1` |
| TSS-01 | `b-real-tree-sitter.spec.ts` | 真实源码矩阵 A：rust/typescript/python/java/javascript（pinned raw URL）注入打开 | 逐语言：首行内容与源逐字符一致、`ts-*` 可见、状态栏 `高亮: tree-sitter` 且无 `高亮: hljs 兜底`、`语言: <lang>`、`行: <源行数>`、`hljs-*` = 0、无错误卡 |
| TSS-02 | 同上 | 真实源码矩阵 B：bash/html/css/json/ocaml（html 经状态栏「打开方式」显式切「代码/文本」渲染器——默认 HTML 预览不暴露 code 引擎/状态栏） | 同 TSS-01 断言集（10 语 = CI 11 语集除 yaml；yaml 按 BUG-37 CI 敏感先例排除） |
| TSS-03 | 同上 | 真实源码 go/c/cpp；先读同源 `/grammars/manifest.json` | 无 `go` 条目（CI 11 语集）整例 skip；有则对 manifest 存在的语言逐个断言同 TSS-01（本地盘面 296 语时跑 go/c/cpp） |
| TSS-04 | 同上 | 预检真实已发布 npm 包 `@bhxch/vviewer-grammars-full-p3`（manifest 含 `java.wasm` + wasm 魔数）；同源 manifest 删 `java`（谓词只拦 4173 端口 `/grammars/manifest.json`）；设置 custom grammar CDN 指 p3 前缀；打开真实 Java 源码 | 浏览器 hits 含 p3 manifest 与 java.wasm；tree-sitter 生效、`hljs-*` = 0、无错误卡（真实 CDN 语法包端到端，不再全 mock） |
| TSS-05 | 同上 | 源码正则读 `DEFAULT_RUNTIME_DIR`（`@0.27/`）与 `RUNTIME_WASM_FILE`；默认直链真实抓取；pnpm-lock 解析 `packages/vviewer-highlight → web-tree-sitter` 实装精确版本（`0.27.3`）；抓精确版本 URL；读仓内 runtime wasm（候选 `apps/web/static` → `.svelte-kit/output/client` → `apps/web/build`） | 默认直链 200 + wasm 魔数 `0061736d`；精确版本上游字节与仓内 runtime wasm 的 sha256 相同（当前 `b64cf74c…cdcd658`）；版本对拍避免上游补丁漂移假红 |
| RRL-01 | `b-real-resources.spec.ts` | 经融合菜单「打开 → 粘贴 URL」打开真实 PNG（rust.png）与 1 页 PDF（W3C dummy.pdf） | PNG：`.vv-image img` naturalWidth > 0；PDF：`.vv-pdf` + canvas 首屏可见；两者零 `.vv-error-card`；route hits 含各自 URL；tab 名取 URL basename |
| RRL-02 | 同上 | 先在设置「打开方式」组把 `.docx/.xlsx/.pptx` 默认渲染器设为内建简化视图并应用（避开 foreign 桥 CDN 资产）；依次经 URL 打开真实 DOCX/XLSX/PPTX/ZIP | `.vv-docx` / `.vv-xlsx` / `.vv-pptx` 可见；ZIP 落 `.vv-archive` 且条目树含 `hello.txt`；四个 URL hits 均命中、零错误卡 |
| RRL-03 | 同上 | 默认 manual 档注入含真实 PNG 外链的 markdown 并打开 → 静置 → 点「加载图片」 | 放行前 `.md-ext-media-load` 可见 + `.md-ext-media` 计数 1 + 300ms 内 hits 为空（零真实请求）；点击后 `img[src=PNG_URL]` 可见 naturalWidth > 0、占位清零、零错误卡、hits 含 PNG URL |
| RRL-04 | 同上 | 经 URL 打开真实 C 源码（Linux v6.10 `kernel/fork.c`） | 首行 gutter=1 且正文与源首行逐字符一致；状态栏 `语言: c`、`行: <源行数>`；高亮 span（`ts-*` 或 `hljs-*`，按盘面拓扑安全）可见且 count > 0；首屏含 `/*` 与 `#include`；零错误卡；hits 命中 |
| COMBO-01 | `b-real-combos.spec.ts` | 真实 Rust 源码 `option.rs`（2519 行）注入打开 → 初始 tree-sitter 锚 → 安装真实 One Dark Pro 应用亮色槽 → 添加真实字体 RealMono 应用代码槽（apply 段 1）→ 仅改代码字号 18 再应用（apply 段 2）→ 回顶比对 | 主题：`--ui-bg: #282c34;`、`--vv-ts-keyword: #c678dd` → 计算色 `rgb(198, 120, 221)` 随主题变化；字体：faces loaded/check、宽度差 > 0.5、computed 首项 RealMono、独立字号 apply 不覆盖字体槽；字号 18 → line-height 27px、行盒 27；全程 `ts-*` > 0、`.ts-keyword` > 0、`hljs-*` = 0、状态栏 tree-sitter/语言/行数不变；首屏行体快照不变、零错误卡 |
| MRK-COMBO-01 | `b-real-combos.spec.ts` | 真实外链 PNG（`rust.png`，`routeRealPrefix` 下发）注入 md（`# Real Combo`/`## Sub`/外链图/KaTeX `$E=mc^2$`/mermaid 围栏/代码围栏）注入打开 | 放行前 `.md-ext-media-load`「加载图片」+ `.md-ext-media` 1 + 300ms 零 hits；TOC 两条目、`.katex`、本地 mermaid svg（无 `.md-diagram-error`）；点击放行 → `img[src=PNG_URL]` naturalWidth > 0、占位清零、`data-md-lightbox`；点击图 → `#md-lightbox-overlay` 可见 + `img.md-lightbox` src 同 URL → Esc 关闭；`/` 搜索 comboNeedle 计数 `1/<n≥1>` + mark 可见；全程零错误卡/零 pageerror、hits 含 PNG URL |

## 5. 真实 URL 表（运行期抓取，不提交）

| 用途 | URL（钉版本/固定 tag） | 实测/备注 |
| --- | --- | --- |
| 字体离线探针 | `https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/package.json` | FNT-21..26 共用 `PROBE_URL` |
| 真实字体 single woff2 | `https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2`；`https://cdn.jsdelivr.net/npm/@fontsource/inter@5.3.0/files/inter-latin-400-normal.woff2`；`https://cdn.jsdelivr.net/npm/@fontsource/fira-code@5.3.0/files/fira-code-latin-400-normal.woff2` | 真实 `font/woff2`（>1000B；spec 记 JetBrains Mono ~21KB）；FNT-21/22/24/26 |
| 真实 CSS 预设 | `https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/style.css`（及同前缀 `@import` CSS 与切片 woff2） | FNT-23 `routeRealPrefix` 覆盖前缀全部请求 |
| OpenVSX API/页面 | `https://open-vsx.org/api/zhuangtongfa/material-theme`（及 `@3.20.6`、`/api/vscode/vscode-theme-seti`、`/api/file-icons/file-icons`、`/api/esbenp/prettier-vscode`）；页面 `https://open-vsx.org/extension/zhuangtongfa/material-theme`；不存在包 `no-such-publisher.no-such-ext-xyz` | 全走 `https://open-vsx.org/` 前缀 route；元数据版本运行时读取（OVX-06/09 动态对拍，不硬编码 3.20.7）；One Dark Pro 5 主题、seti 单字体（55KB 量级）、file-icons 多字体（597KB 量级）、prettier 3.6MB 量级整包预检拒绝 |
| 真实源码（tree-sitter） | rust `https://raw.githubusercontent.com/rust-lang/rust/1.80.0/library/core/src/option.rs`；typescript `…/microsoft/TypeScript/v5.5.4/src/compiler/core.ts`；python `…/python/cpython/v3.12.4/Lib/json/decoder.py`；java `…/openjdk/jdk/jdk-22%2B36/src/java.base/share/classes/java/util/List.java`；javascript `…/nodejs/node/v22.0.0/lib/fs.js`；bash `…/nvm-sh/nvm/v0.40.1/nvm.sh`；html `…/twbs/bootstrap/v5.3.3/site/content/docs/5.3/examples/carousel/index.html`；css `…/twbs/bootstrap/v5.3.3/dist/css/bootstrap.css`；json `…/microsoft/vscode/1.85.0/package.json`；ocaml `…/ocaml/ocaml/5.2.0/stdlib/list.ml`；go `…/golang/go/go1.22.5/src/fmt/print.go`；c `…/torvalds/linux/v6.10/kernel/fork.c`；cpp `…/llvm/llvm-project/llvmorg-18.1.8/clang/lib/Parse/ParseExpr.cpp` | TSS-01/02/03 + COMBO-01（option.rs 实测 2519 行）；CS 探针 `…/rust/1.80.0/library/core/src/option.rs`；抓取对 429/503/瞬时错误重试一次，仍失败 skip |
| 真实 CDN 语法包 | `https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p3/grammars/manifest.json`、`…/grammars/java.wasm` | TSS-04 预检 manifest `java.file === 'java.wasm'` + wasm 魔数 `0061736d`；包名未带版本段（随 npm 最新） |
| 运行时 wasm | `https://cdn.jsdelivr.net/npm/web-tree-sitter@0.27/web-tree-sitter.wasm`；精确 `https://cdn.jsdelivr.net/npm/web-tree-sitter@0.27.3/web-tree-sitter.wasm` | TSS-05；仓内 runtime sha256 `b64cf74c14a04c90fd4fc8a343632fd25a29ef9d91ae0ada0fe3eaf80cdcd658` |
| 真实 PNG / PDF | `https://raw.githubusercontent.com/github/explore/main/topics/rust/rust.png`（12746B）；`https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf`（13264B） | RRL-01 + RRL-03 + MRK-COMBO-01；URL 以 URL 源打开 / 外链图放行 / markdown 组合 |
| 真实 Office / ZIP | docx `https://raw.githubusercontent.com/python-openxml/python-docx/master/tests/test_files/test.docx`（31773B）；xlsx `…/pandas-dev/pandas/main/pandas/tests/io/data/excel/test1.xlsx`（12074B）；pptx `…/scanny/python-pptx/master/tests/test_files/test.pptx`（37859B）；zip `https://raw.githubusercontent.com/bhxch/vviewer/main/samples/m4/sample.zip`（1393B） | RRL-02（ZIP 条目树含 `hello.txt`） |
| 真实 C 源码（URL 源） | `https://raw.githubusercontent.com/torvalds/linux/v6.10/kernel/fork.c`（86171B） | RRL-04（与 TSS-03 c 同 URL） |
| foreign CDN 资产（基线修复） | 探测 `https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/package.json`；前缀 `https://cdn.jsdelivr.net/npm/@file-viewer/` | Task 11：b-foreign-office / b-foreign-office-2 / b-user-feedback UFB-03 describe 经 `routeRealPrefix` 下发真实字节（含 blob worker 的动态 import 子 chunk），本机基线 4 failed 转绿 |

## 6. 本批发现并修复的缺陷（均带回归锚）

| 缺陷 | 修复提交 | 根因与断言翻转面 |
| --- | --- | --- |
| 字体预设 single 型 URL 缺 `@` 版本段（4 族 ×2 源 404） | `6eb06295` | `fontsourceSingle` 生成 `…/@fontsource/x/5.3.0/files/…`（实际 404）；修 URL 构造为 `…/@fontsource/x@5.3.0/…`；单测收紧断言 + `b-fonts-preset-sources` 常量镜像 + FNT-25 真网健康锚 + FNT-22 真实预设回归 |
| JS `FontFace` 族名带字面引号 → 真实字体永不生效 | `083cd935` | `new FontFace(quotedFamily(name), bytes)` 把字面引号当作 family 名，CSS `font-family: "Name"` 与 `document.fonts.load` 均无法命中（既有测试只断 family 带引号与 `check` 空真）；改为原文直传族名（`fontsStore.ts:239`），同步单测与既有字体 e2e；FNT-21..24/26 翻绿 |
| 图标主题 `fonts[].src` 对象形态不支持 + NLS 标签未解析 | `1b0ef68b` | 真实 seti / file-icons 的 `src` 为 `[{ path, format }]`，旧 `sanitizeFonts` 只认字符串 → 字体丢失/整包拒绝；`%themeLabel%` 原样上屏。修 `vscodeIcon.ts`（`srcPathOf` + 对象 format 归属）与 `vsixImport.ts`（`resolveNlsLabel` 读 `extension/package.nls.json`，缺键/坏 JSON 回落）；单测 + OVX-07/08 回归 |
| markdown 灯箱未入册 `OVERLAY_SELECTOR` → zen 中 Esc 连带退 zen | `a69c0b3c` | 灯箱是 body 级单例 `#md-lightbox-overlay`，包内 document Esc 自摘；AppShell capture 快照不认它 → 一次 Esc 关灯箱 + 退 zen；入册 id 并补源码契约单测 `appShellZenEsc.test.ts`；LZ-30 回归 |
| 预设字体来源按钮可访问名与可见文本不匹配（axe `label-content-name-mismatch`） | `bf4bf7a4` | `aria-label` 用括号包裹来源被 axe 剥除 → 可见 `jsdelivr/unpkg/npmmirror` 不在可访问名；文案改「从 {label} 添加 {name}」/「Add {name} from {label}」（zh/en 同步）；A11Y-15 字体组回归 |
| 在线/离线深链渲染 SvelteKit 默认 404（单页应用仅 `/` 路由） | `9d60182f` + `faef7430` | adapter-static SPA fallback 交给 index.html 后 kit 路由仍落 404 页；新增 `apps/web/src/hooks.ts` `reroute` 把非根路径改写为内部路由，后续修为 base 感知 `resolve('/')`（`VV_BASE_PATH` 子路径托管，`'/vviewer/deep/x'` → `'/vviewer/'`）；`hooks.test.ts` + PWA-11 回归 |
| 基线 4 failed：foreign CDN 资产浏览器直连失败（本机沙箱无代理凭据） | `67c71799` | `b-foreign-office` FO-04、`b-foreign-office-2` FO2-01/FO2-04、`b-user-feedback` UFB-03a 改为 Node 侧 `routeRealPrefix` 抓真实资产下发（SW block）+ 离线探测 skip；定向 55 passed / 0 failed / 39 skipped，FO-04 8.0s 绿 |

## 7. 边界与已知限制

- **不提交二进制**：无任何字体/vsix/源码/图片入库；真实资源仅以 URL 常量出现在 spec 中。
- **图标主题边界**：不支持 SVG 形态图标主题（spec 2026-10-31 §2.1 非目标）；真实 OpenVSX 图标主题测试只用字体形态扩展（seti / file-icons）；原候选 PKief SVG 图标主题不在范围。
- **OVX-05 编号保持**：spec 初稿曾称「OVX-12 迁移」，实际保留 OVX-05 原编号（迁移为 helper 下发 + chromium-only），无 OVX-12。
- **TSS 边界**：CI 11 语矩阵排除 yaml（BUG-37 CI 敏感 fixme 先例）；html 经「打开方式 → 代码/文本」验证（默认 HTML 预览不暴露 code 引擎状态栏）；TSS-03 在 CI 11 语盘面无 go 时整例 skip；TSS-04 SW 被 block，不验证 SW 运行时缓存路由（真实 CDN 字节端到端与 SW 路由归属仍分属两域）；TSS 原 spec 设想的「TSS-04 大纲×搜索组合」未实现（无该场景，改用现有 5 条编号）；该缺口作为组合残余登记在 `docs/e2e/coverage-matrix.md` §3 组合矩阵与 §4.3 残余表（TSS 仅 tree-sitter 源码冒烟，tree-sitter × 大纲 × 搜索组合未锚）。
- **RRL 边界**：RRL-02 使用内建简化渲染器（设置中心预设默认渲染器），不测 foreign 桥（避免 CDN 依赖）；RRL-03 用默认 manual 档 + 点击放行；RRL-04 高亮断言按盘面接受 `ts-*` 或 `hljs-*`（CI 11 语无 c grammar 时走 hljs 兜底，本地走 tree-sitter）。
- **外网依赖语义**：真实用例依赖公网上游可用；不可达/429/503 → skip（不红），404/布局漂移 → 红；OVX-09 动态对拍线上最新版（若上游不再前进会按预期红）；p3 语法包 URL 未带版本段；所有真实用例仅 chromium project，mobile 全 skip；本机经 `HTTPS_PROXY` 等 env 代理，CI 无代理直连。
- **定向门禁实测（各任务报告）**：FNT-21..26 chromium 6 passed / mobile 6 skipped；OVX-06..11 6 passed / 6 skipped，OVX-05 回归 `b-openvsx` 9 passed / 1 skipped；TSS-01..05 5 passed / 5 skipped；RRL-01..04 4 passed / 4 skipped；COMBO-01 1 passed / 1 skipped；MRK-COMBO-01 1 passed / 1 skipped（Task 16，t16 定向门禁）。
