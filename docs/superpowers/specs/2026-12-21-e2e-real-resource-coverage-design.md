# e2e 真实资源验证、功能点覆盖度 95% 与组合场景补强 — 设计

日期：2026-12-21
范围：`apps/web/e2e`（新增 helper/spec）、`apps/web/src/lib/fontPresets.ts`、
`packages/vviewer-highlight/src/vscodeIcon.ts`、`apps/web/src/lib/vsixImport.ts`、`docs/e2e`
状态：已批准（用户指令立项，2026-12-21）

## 1. 意图与动机

用户要求（2026-12-21）：

1. 对当前版本做**全面 e2e 验证**；
2. 在现有 e2e 基础上继续扩大功能点，**功能点覆盖度 ≥95%**，并覆盖**功能的组合使用**；
3. 允许获取**真实存在的外部资源**做测试验证——仍以 **URL 在运行期引入、不提交二进制**；
4. **OpenVSX 插件用真实的**；**字体真实验证是否生效**；**tree-sitter 做冒烟测试**；
5. 尽可能通过 e2e **发现问题并解决问题**。

## 2. 基线（2026-12-21 实测）

- 执行：`node .temp/e2e-gate/run.mjs --label baseline-2026-12-21`
  （`build:e2e:variants` + `build:e2e` + 全量 chromium/mobile）。
- 结果：**1883 passed / 4 failed / 293 skipped**，用时 21.1m。
- 4 条 failed 全部是本机沙箱环境限制：浏览器无代理凭据、无法访问
  `cdn.jsdelivr.net`（错误文本 `Failed to fetch dynamically imported module:
  https://cdn.jsdelivr.net/npm/@file-viewer/assets-…`）。涉及
  `b-foreign-office` FO-04、`b-foreign-office-2` FO2-01/FO2-04、
  `b-user-feedback` UFB-03a——均为依赖 CDN 资产的 foreign 渲染组；CI 直连网络
  下既有基线为绿，非产品回归。
- 293 skipped 构成：绝大多数为 mobile project 对桌面专属用例的设计性跳过
  （`test.skip(project.name !== 'chromium')`）；chromium 侧约 60 条 =
  真网软锚（CDN-01/04、DSV-04/06、WTS-01、OVX-05、SWR-ROUTE-05/06/08/09/10、
  GRF 真网锚）在离线判定下 skip ＋ 设计性 `test.fixme`（SHELL-07 FS Access 原生
  选择器、PWA-06/2 触摸惯性、BUG-37 yaml CI 敏感）。
- 既有测试里已发现的两处**真实世界缺陷**（详见 §4.7；均已修复并带回归锚）：
  1. `FONT_PRESETS` 四个 single 型字体（JetBrains Mono / Fira Code / Iosevka /
     Inter）的 jsdelivr + unpkg URL 均为 404（版本段写法少了 `@`）；既有测试
     用 mock 源按同一错误 URL 拦截，掩盖了缺陷。修复：commit `6eb06295`。
  2. 真实 VS Code 图标主题（`vscode.vscode-theme-seti`、`file-icons.file-icons`）
     的 `fonts[].src` 是官方对象形态 `[{ path, format }]`，而
     `vscodeIcon.ts` 只认字符串形态 → 字体被丢弃、字形不渲染（`file-icons`
     因 `fontId` 引用悬空则整包拒绝）；`contributes.iconThemes[].label` 的
     `%themeLabel%` NLS 占位符也未解析。修复：commit `1b0ef68b`。
- **基线 4 failed 处置（2026-12-21 Task 11，commit `67c71799`）**：3 个 foreign 相关
  spec 的 CDN 资产改经 Node 侧 `routeRealPrefix` 抓取下发（`test.use({ serviceWorkers:
  'block' })` + 离线探测 skip 不掩盖 404）；定向门禁 `t11` 三 spec 合计
  **55 passed / 0 failed / 39 skipped**，FO-04 由 45s 超时红转 8.0s 绿；本机基线
  4 failed → 全绿，基线结论由「环境限制」转为「已收口」。
- **本批新增场景规模**：新增 **39 个 test 函数**——真实资源域 22 个（FNT-21..26 6、
  OVX-06..11 6、TSS-01..05 5、RRL-01..04 4、COMBO-01 1；均 chromium-only、mobile
  project 设计性跳过、离线/限流 skip）+ 既有域 17 个（ENC-03..05、STR-AUTO-01、
  STR-WATCH-01、GIT-13、LZ-30（chromium-only）、PWA-10..12、A11Y-15、SC-29/30、
  THEME-08、I18N-24、EXP-COMB-01、MD-18；除 LZ-30 外双 project 同参）；另 OVX-05
  迁移（保留原编号，不计新增）与 I18N-22 域文档补录（测试既有）。定向门禁实测（各
  Task 报告）：t3 6 passed/6 skipped；t4 6/6 + OVX-05 回归 9/1；t5 5/5；t6 4/4；t7 1/1；
  t8 52/0/0；t9 78/0/8；t10a 121/0/3；t11 55/0/39。**2026-12-22 簇 5 缺口补强（Task 15）
  追加 4 个场景**：SWR-DATA-01（换版本地数据保持）、LZ-31（窄视口抽屉×overlay）、
  TP-10（触屏档案×zen）、STR-FILTER-01（路径过滤与活动目录 tab 全店刷新），见 §4.6。

## 3. 方案比较与选定

### 3.1 真实资源如何进入测试

| 方案 | 做法 | 取舍 |
|---|---|---|
| A 浏览器直连真网 | playwright config 注入代理凭据让浏览器出网 | 本机需代理、CI 无代理；会让既有「应失败/应降级」的离线用例意外出网，破坏确定性；不选 |
| **B Node 侧抓取 + `page.route` 下发（选定）** | 测试进程内用 Playwright `request.newContext({ proxy })` 按 env 代理抓取真实 URL（CI 无代理即直连），缓存后经 `page.route` fulfill 给浏览器 | 浏览器保持离线/确定性、SW block 可控；真实字节走完整产品管线；本机/CI 同一路径；不提交任何二进制 |
| C 提交真实夹具 | 把字体/vsix/源码入库 | 用户明确「url 引入不提交」；否决 |

### 3.2 覆盖度口径

- **功能点（FP）**：用户可观察的产品能力/行为（如「打开 .png 渲染图片」「en locale
  错误卡无汉字」「挂载行失败留痕可复制」），登记在
  `docs/e2e/coverage-matrix.md`，每条带源码/文档依据。
- **covered**：至少一条 e2e 黑盒用例以可证伪断言覆盖该 FP 的核心用户行为；
  **partial**：只覆盖多分支中的一支（核心仍算覆盖，但单列深度缺口）；
  **gap**：无 e2e；**excluded**：不可自动化（原生选择器/真机手势/OS 权限）或设计
  非目标（SVG 图标主题、后台自动更新等），须写明理由。
- **功能点覆盖率** = (covered + partial) / (FP 总数 − excluded)，目标 **≥95%**；
  另列「partial→covered 深化项」与「组合场景矩阵」覆盖率。
- 口径诚实性由 matrix 文档的自查节约束：每条 gap 必须落到新用例或 excluded 理由。

## 4. 设计

### 4.1 `apps/web/e2e/realResources.ts`（共用 helper，非 spec）

- `readProxyFromEnv()`：解析 `HTTPS_PROXY`/`https_proxy`/`HTTP_PROXY`/`http_proxy`/
  `ALL_PROXY`/`all_proxy`（`http://user:pass@host:port` → `{ server, username,
  password }`，凭据 `decodeURIComponent`）；无代理 env 返回 `undefined`（CI 直连）。
- `fetchReal(url, opts)`：Playwright `request.newContext({ proxy, timeout })` 发起
  GET，跟随重定向（APIRequestContext 默认），返回 `{ status, headers, body(Buffer) }`；
  模块级缓存（同一 worker 进程内同 URL 只抓一次）+ in-flight 去重；失败抛
  `RealResourceError`（含 URL 与底层原因）。
- `realReachable(probeUrl, timeoutMs)`：短超时探测，供 `test.skip(true, 原因)` 判据。
  不得用于掩盖 404/布局漂移：探测只判「网络是否可达」，资源 404 应让用例红。
- `routeReal(page, urlPrefix | predicate)`：注册 `page.route`，命中 URL 用 `fetchReal`
  取真实响应并 `fulfill`（透传 `status` 与 `content-type`/CORS 等响应头；剔除
  `content-encoding`/`content-length`/`transfer-encoding`/`connection` 等逐跳头——
  APIRequestContext 返回已解压 body）。上游失败时 `fulfill(502)` 让 UI 断言给出
  可见错误。返回命中日志数组供因果断言。
- 不实现 `routeRealMap`（原拟名）：所有消费面（字体 CSS 前缀 + `@import` + 切片、
  OpenVSX 多端点、CDN 语法包 manifest/wasm）均由 `routeRealPrefix` / `routeReal`
  前缀匹配覆盖，按 URL 动态解析无需额外抽象。
- `clearRealCache(url?)`：清空模块级缓存；传 `url` 时仅失效该
  URL（TSS/RRL 对 429/503/瞬时错误的清缓存重试只清当前条目，避免丢掉已预热缓存）。
- 约定：用到 `page.route` 拦截外部资源的 spec 一律 `test.use({ serviceWorkers:
  'block' })`；真实资源用例「仅 chromium project」执行避免双 project 重复抓取
  （`testInfo.project.name !== 'chromium'` skip，WTS-01 先例）；离线/不可达
  → skip 并注明原因。

### 4.2 真实 OpenVSX（`b-real-openvsx.spec.ts`，OVX-06..）

真实包：`zhuangtongfa.material-theme`（One Dark Pro，5 主题，~344KB）、
`zhuangtongfa.material-theme@3.20.6` → 线上最新版（运行时读取 `version`，不硬编码版本号）（更新闭环）、
`vscode.vscode-theme-seti`（iconTheme，55KB，真实 `seti.woff`）、
`file-icons.file-icons`（iconTheme，597KB，多字体 fontId）、
`esbenp.prettier-vscode`（无主题，manifest 预检拒绝，3.6MB 整包不得下载）。

- OVX-06 真实颜色主题安装（标识形态）→ 应用 → `style#vv-code-theme` 出现真实主题
  颜色、代码 token computed 色随之变化。
- OVX-07 真实图标主题安装（`vscode.vscode-theme-seti`，走真实 vsix 对象型 `src`
  与 `%themeLabel%` NLS）→ 应用 → 树行 `.vv-file-icon` 字形、图标 FontFace 注册、
  主题名解析为 NLS 值（非 `%themeLabel%`）。
- OVX-08 真实多字体图标主题（`file-icons.file-icons`）→ 应用 → `fontId` 命中的
  字形与 per-definition 字族渲染（覆盖多字体路径）。
- OVX-09 真实更新闭环：装 `zhuangtongfa.material-theme@3.20.6` → 检查更新读真实
  最新版 → 更新 → 版本 pill 刷到线上最新版（运行时读取 live 动态对拍，不硬编码）、引用 id 不变、注入主题刷新。
- OVX-10 真实非主题扩展（`esbenp.prettier-vscode`）→ 预检拒绝，零 `.vsix` 请求。
- OVX-11 真实输入形态覆盖：页面 URL 形态安装真实主题 + 不存在的扩展返回真实
  HTTP 404 错误面（不崩、不落库）。
- **OVX-05（迁移，不另起 OVX-12）**：既有 OVX-05 真网冒烟保留原编号与原断言，改为 `realReachable` 探测 + `routeRealPrefix` 下发真实字节 + chromium-only，本机可跑（真实字节不变）。
- 真实图标主题只用**字体形态**扩展：`vscode.vscode-theme-seti`（单字体 + `%themeLabel%` NLS）与 `file-icons.file-icons`（多字体 `fontId`）；PKief 等 SVG 形态图标主题仍按 §6 非目标排除。

### 4.3 真实字体生效（`b-real-fonts.spec.ts`，FNT-21..）

真实字体 URL：`https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2`
（21KB）、`https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/style.css`（含
`@import` 与切片 woff2）、`https://unpkg.com/@fontsource/fira-code@5.3.0/files/fira-code-latin-400-normal.woff2`。

- FNT-21 真实网络字体（URL 通道）添加 → 应用代码槽 → **生效三证**：
  `document.fonts` 中 face `status === 'loaded'` 且
  `document.fonts.check('16px "…"') === true`；computed `font-family` 首项命中；
  canvas 测量同串在真实字体 vs 回退字体下宽度不等（证明字形字节真被使用）；
  reload 后 IDB 恢复仍生效；删除后回落默认栈且 face 注销。
- FNT-22 真实预设一键添加（JetBrains Mono / Inter single 型 jsdelivr 源）→ 生效
  三证（直接暴露并回归 §4.7-1 的 URL 缺陷）。
- FNT-23 真实 CSS 型预设（LXGW WenKai，jsdelivr style.css + @import + 切片）→
  link 载入 `loadState=ready` 徽标、`document.fonts` 出现对应族、应用 UI 字体槽后
  中文样张 canvas 宽度与回退字体不等（真实中国字形生效）。
- FNT-24 真实字节上传通道（Node 取回的 woff2 经 `setInputFiles` 上送）→ 生效三证。
- FNT-25 真实字体来源健康检查：逐条 `fetchReal` 7 个预设的全部 17 个源 URL（css 型 3×3 + single 型 4×2），
  断言 2xx 且 content-type 为字体/CSS（把「源 URL 漂移」变成确定性红灯，覆盖
  jsdelivr / unpkg / npmmirror 三源）。
- FNT-26 真实字体 × 代码字号 × 行高 × reload 组合（字号 16 + 行高 24 + 真实字体
  computed/宽度 + 行点击映射不错位）。

### 4.4 tree-sitter 冒烟（`b-real-tree-sitter.spec.ts`，TSS-01..05，as-built）

真实源码：`raw.githubusercontent.com` 固定 tag/commit 文件，经 helper 抓取后在页面内以
File + `webkitRelativePath` 注入；SW block、chromium-only、离线/429/503 skip（404 红）。

- **TSS-01** CI 11 语矩阵 A：rust / typescript / python / java / javascript（各 1 真实
  源文件）逐语言断言首行与源逐字符一致、`ts-*` 可见、状态栏 `高亮: tree-sitter`、
  `语言: <lang>`、`行: <源行数>`、`hljs-*` = 0、无错误卡。
- **TSS-02** CI 11 语矩阵 B：bash / html / css / json / ocaml 同断言集。html 经状态栏
  「打开方式」显式切「代码/文本」渲染器后断言（默认 HTML 预览不暴露 code 引擎/状态栏）；
  **yaml 排除**（BUG-37 CI 敏感 fixme 先例）。
- **TSS-03** 本地扩展语言矩阵：go / c / cpp 按同源 `/grammars/manifest.json` 有无条目
  过滤，无 `go`（CI 11 语集）整例 skip；本地全量盘面覆盖。
- **TSS-04** 真实 CDN 语法包端到端：预检已发布 npm 子包
  `https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p3/grammars/` 的 manifest
  含 `java.wasm` 与 wasm 魔数；同源 manifest 删 `java` 后以 4173 端口谓词 route 下发；
  设置 custom grammar CDN 指 p3 前缀 → 打开真实 Java 源码 → p3 manifest 与 `java.wasm`
  hits 命中、tree-sitter 生效、无 hljs 兜底。**原设想的「大纲×搜索组合」未实现**（TSS
  编号保留 5 条）；该组合缺口在 `docs/e2e/coverage-matrix.md` §3 组合矩阵与 §4.3 残余表登记（tree-sitter 源码冒烟 TSS-01..05 已锚；tree-sitter × 大纲 × 搜索的组合场景仍残余）。
- **TSS-05** 运行时 wasm 与上游一致：源码正则读 `DEFAULT_RUNTIME_DIR`（`@0.27/`）与
  `RUNTIME_WASM_FILE`；默认直链真网 200 + wasm 魔数 `0061736d`；pnpm-lock 解析
  `packages/vviewer-highlight → web-tree-sitter` 实装精确版本（`0.27.3`），抓精确版本
  URL 字节并与仓内 runtime wasm（消费面候选：`apps/web/static` → `.svelte-kit/output/client`
  → `apps/web/build`）做 sha256 相同断言（`b64cf74c…cdcd658`）。

### 4.5 真实媒体 / URL 源（`b-real-resources.spec.ts`，RRL-01..04，as-built）

- **RRL-01** 真实 PNG（`github/explore/main/topics/rust/rust.png`，12746B）+ 真实 1 页
  PDF（W3C `dummy.pdf`，13264B）经融合菜单「打开 → 粘贴 URL」源打开：图片
  `naturalWidth > 0`、PDF canvas 首屏就位、零错误卡、hits 命中各自 URL。
- **RRL-02** 真实 DOCX / XLSX / PPTX / ZIP 经 URL 源打开：打开前先在设置中心「打开方式」
  组把三格式**默认渲染器设为内建简化视图**（避开 foreign 桥 CDN 资产依赖）→
  `.vv-docx` / `.vv-xlsx` / `.vv-pptx` / `.vv-archive`（条目树含 `hello.txt`）各就位、
  四 URL hits 命中、零错误卡。
- **RRL-03** 真实 markdown 外链图片：**默认 manual 档**初始占位「加载图片」+ 零真实请求
  → 点击放行后 `img[src=PNG_URL]` 自然尺寸 `naturalWidth > 0`、占位清零、hits 命中、
  零错误卡（未另设 blocked 档对照，manual 占位本身即对照）。
- **RRL-04** 真实 C 源码（Linux v6.10 `kernel/fork.c`，86171B）经 URL 源打开：首行
  逐字符一致、状态栏 `语言: c` 与源行数、高亮 span（`ts-*` 或 `hljs-*`，按盘面拓扑
  安全）> 0、首屏含 `/*` 与 `#include`、零错误卡、hits 命中。

### 4.6 组合场景与功能点缺口补强（as-built）

依据六簇测绘（`docs/e2e/coverage-matrix.md` §3 组合矩阵）落地：

| 编号 | 落点 | 组合/缺口 | 核心断言（as-built） |
|---|---|---|---|
| COMBO-01 | `b-real-combos.spec.ts` | 真实 OpenVSX 颜色主题 × 真实字体 × 真实 Rust 源码 tree-sitter × 字号 18（两段独立 apply） | One Dark Pro `--ui-bg: #282c34` / `--vv-ts-keyword: #c678dd` 计算色变化；RealMono faces loaded/check + canvas 宽度差 + computed 首项；`ts-*`/`.ts-keyword` 保持、`hljs-*` = 0；字号 18 → line-height 27px / 行盒 27；首屏行体快照不变 |
| LZ-30 | `b-layout-zen-deep.spec.ts` | zen × 全局搜索 / 文件内搜索 / 灯箱（**导出面板为 MetaPanel in-flow 非浮层，不纳入**） | 逐层 Esc 只关浮层不退 zen；无浮层 Esc 退 zen 且双栏/tab 栏/内容复原；灯箱 `#md-lightbox-overlay` 入册 `OVERLAY_SELECTOR`（fix `a69c0b3c`） |
| STR-AUTO-01 | `b-sse-size-backfill.spec.ts` | autoRefresh 运行期关闭/打开 × SSE changed × 手动刷新 | 关闭期零业务读/零 tree/零重渲/无提示；手动刷新仍拉父目录+回填 3.0 MB+重渲+增长提示；重开恢复 SSE 4.0 MB |
| STR-WATCH-01 | 同上 | watch-error 状态栏「自动刷新不可用」+ 重连复位 | 提示出现、旧 SSE 关闭且 1.2s 无自动重连；reload 会话恢复重连后提示消失 + 新 SSE 挂连 |
| ENC-03..05 | `b-encoding-detect.spec.ts` | BOM 矩阵补全：UTF-16BE / UTF-32BE / UTF-8 BOM+中文+搜索 | 编码行 `utf-16be`/`utf-32be`/`utf-8`、定长解码正确、UTF-8 BOM 首字符无 U+FEFF、`/` 搜索 1/1 |
| PWA-10 | `fix-pwa.spec.ts` | manifest / theme-color / 图标运行期契约 | manifest display standalone/start_url/scope/icons≥4 含 maskable、逐图标 200+PNG 魔数、theme-color 亮暗双条 |
| PWA-11 | `fix-pwa.spec.ts` | 离线深链 + `/api/*` 不入缓存 | 离线深链出应用壳（非 chrome-error）、全缓存无 `/api/*` 条目；reroute base 感知修复 `9d60182f`+`faef7430` |
| PWA-12 | `fix-pwa.spec.ts` | precache 运行期完整性与 20MiB 预算 | workbox-precache 逐条可取回、总量 ≤20MiB、index.html 恰 1、条目非空 |
| GIT-13 | `b-git-panel.spec.ts` | worktree `.git` 文件形态（**保守负例**） | 真实 `git worktree` 的 `.git` 文件（gitdir 指向 `repo1/.git/worktrees/wt`）→ 真实 store 读 `wt/.git/HEAD` 失败（`.git` 是普通文件，ENOTDIR/missing，先于 `gitdir:` 解析）→ 保守判不可用无 Git 段/零错误卡；主仓 `repo1/a.txt` 目录形态正对照可用；**既有产品缺口待立项**：正值 `.git` 文件（gitdir 收敛子树内）分支仅 `gitProbe.test.ts` fake store 映射可达，真实 store 不可达 |
| SC-29 | `b-settings-center-deep.spec.ts` | 存储第八分类「导入图标主题」清除 + 引用回落 | 导入 json+woff 图标主题应用 → 清除确认「回落「无」」→ IDB 空 / 槽 none / 树图标消失 caret 回归 / 字体 face 注销 / 重开面板读回 none |
| SC-30 | `b-settings-center-deep.spec.ts` | 设置中心左导航键盘 | ArrowDown/ArrowUp 切组含首尾循环、视图随组切换、Esc 关闭后焦点回面板外 connected `.vv-viewer-host` |
| THEME-08 | `b-theme-system.spec.ts` | 外观页删除已导入颜色主题 + 槽引用回落 | 导入 #123456 主题选亮色槽应用 → 删除确认 → 槽回 default / IDB 0 / 注入回 onelight → reload 仍持久无死引用 |
| I18N-24 | `b-i18n-locale.spec.ts` | en 动态字体/OpenVSX 404 错误面 | 字体 404 错误行与 OVX 404 note（含 title）显示面+属性面零汉字、无 `errors.*` 裸码 |
| EXP-COMB-01 | `b-md-export.spec.ts` | 导出 × 自定义字体变量 + 代码字号 16 | HTML 与 PDF srcdoc 均含 `--vv-code-font` 指向 ExportFont 与 `--vv-code-font-size: 16px`、`@page A4`、无交互壳 |
| MD-18 | `b-markdown-html-docs-pipeline.spec.ts` | >20MB Markdown 降级 | 降级卡 detail 含 20MB、纯文本源码可见、无导出句柄、无 `.vv-markdown`、恰一错误卡 |
| A11Y-15 | `b-a11y-axe.spec.ts` | 设置中心剩余九组 axe 扫描 | 九组 + 既有五组 = 十四组全覆盖，wcag2a+wcag21a 零违规；修复字体按钮 label-content-name-mismatch `bf4bf7a4` |
| SWR-DATA-01 | `b-sw-runtime-cache.spec.ts` | 换版 + 本地数据保持（P-B9，2026-12-22 Task 15） | 换版前设置中心代码字号 16 落 localStorage + IDB `fonts` store 直写 Seti SwFont 记录；先 reload 确认 `style#vv-font` 16px + SwFont FontFace loaded；改写 `BUILD_REVISION` 换版后新 REV SW 接管：localStorage 设置仍 16、IDB 仍 1 条、`style#vv-font` 16px、FontFace 恢复 loaded、`.vv-tabbar` 可见且无 chrome-error；残余会话快照/workspace/主题记录见矩阵 §4.3 |
| LZ-31 | `b-layout-zen-deep.spec.ts` | 375×667 抽屉 × overlay 叠加（P-C4，2026-12-22 Task 15） | 左抽屉打开时叠加设置中心 Ctrl+, / 快速打开 Ctrl+P——overlay 可见、抽屉保持开态、无横向溢出；Esc 只关浮层、抽屉状态不变；最后收抽屉；残余融合菜单/全局搜索叠加与遮罩/点外关闭见矩阵 §4.3 |
| TP-10 | `b-touch-profile.spec.ts` | 触屏档案 × zen（P-E5，2026-12-22 Task 15） | chromium 强制 touch 档 `data-touch="on"` 进/出 zen：zen 中 data-touch 保持、`.vv-colhandle` 被 `.vv-shell.zen` 隐藏（2 个均 display:none）、设置/快速打开浮层 Esc 只关浮层不退 zen；退出后 data-touch 仍 on、把手热区 ≥24px + touch-action:none + ::after 2px 恢复、`layout.zen=false`；reload 后 touch 档与热区持久 |
| STR-FILTER-01 | `b-sse-size-backfill.spec.ts` | 路径过滤与活动目录 tab 全店刷新（P-G6，2026-12-22 Task 15） | unrelated changed：树重建根列举防空门 + 800ms 业务读 0/父目录 tree 0/探针读 0/2.0 MB 不变/无增长提示；正对照 `sub/a.bin` changed → 3.0 MB + 探针读恰 1 + 增长提示；活动目录 tab 手动刷新 → `/api/tree` path='' 与 path='sub' 增加、同 store 文件 tab 回填 4.0 MB；残余跨 1MB 边界/direct watch 见矩阵 §4.3 |

### 4.7 已定位缺陷与修复（均已修复并带回归锚）

1. **字体预设 single 型 URL 404**（`apps/web/src/lib/fontPresets.ts`）——修复 `6eb06295`
   - 现状：`fontsourceSingle` 生成 `https://cdn.jsdelivr.net/npm/@fontsource/x/5.3.0/files/…`
     与 unpkg 同形，实际 404；正确为 `…/@fontsource/x@5.3.0/files/…`。
   - 修复：URL 构造改 `@${ver}`；`fontPresets.test.ts` 收紧断言（single 型 URL
     必须含 `@\d+\.\d+\.\d+/`；删除 `|\/` 兜底）；同步 `b-fonts-preset-sources.spec.ts`
     顶部常量镜像；新增 FNT-25 真网健康锚与 FNT-22 真实预设 e2e。
2. **图标主题 fonts[].src 对象形态不支持**（`packages/vviewer-highlight/src/vscodeIcon.ts`）——修复 `1b0ef68b`
   - 现状：`sanitizeFonts` 只接受字符串 src；VS Code 官方主题标准为
     `[{ path, format }]`（真实 seti / file-icons 均如此）→ 字体丢失、字形不渲染、
     fontId 悬空整主题被拒。
   - 修复：`src` 元素支持字符串与 `{ path, format? }` 对象（`path` 仍过
     `isRelativeFontSrc` 白名单），格式沿既有 `format` 字段；单测补对象形态与
     fontId 保留；e2e OVX-07/08 真实扩展回归。
3. **NLS 占位符标签未解析**（`apps/web/src/lib/vsixImport.ts`）——修复 `1b0ef68b`
   - 现状：真实扩展 `contributes.iconThemes[].label = "%themeLabel%"`（seti）原样
     上屏。
   - 修复：`readVsixContributions` 读取 `extension/package.nls.json`（若存在），
     `%key%` 命中则替换（缺键/坏 JSON 回落原 label）；单测补 NLS 解析与回退；
     e2e OVX-07 断真实标签。
4. **外网 CDN 依赖用例本机不可跑**（基线 4 failed）——已修复 `67c71799`
   - 现状：foreign 渲染组 4 条用例直接由浏览器拉 `cdn.jsdelivr.net`；
   - 处置（as-built）：`b-foreign-office`、`b-foreign-office-2` 整文件与
     `b-user-feedback` 的 UFB-03 describe 改为 `serviceWorkers:'block'` + `realReachable`
     探测 skip + `routeRealPrefix(page, 'https://cdn.jsdelivr.net/npm/@file-viewer/')`
     在 `test.beforeEach(async ({ page }) => { … await routeRealPrefix(page, …) })` 注册；`page.route` 可拦住 blob worker 的动态 import 子 chunk，
     定向 55 passed / 0 failed / 39 skipped（FO-04 8.0s 绿）；OVX-05 同步迁移 helper。
5. **JS FontFace 族名带字面引号导致真实字体永不生效**（`apps/web/src/lib/stores/fontsStore.ts`）
   ——修复 `083cd935`：`new FontFace(quotedFamily(name), bytes)` 把字面引号当 family 名，
   CSS `font-family: "Name"` 与 `document.fonts.load` 均无法命中；改为原文直传族名
   （`:239` `new FontFace(rec.name, rec.data)`），同步单测与既有字体 e2e；FNT-21..24/26 回归。
6. **markdown 灯箱未入册 OVERLAY_SELECTOR → zen 中 Esc 连带退 zen**（`AppShell.svelte`）
   ——修复 `a69c0b3c`：入册 `#md-lightbox-overlay` + `appShellZenEsc.test.ts`；LZ-30 回归。
7. **预设字体来源按钮可访问名与可见文本不匹配**（axe `label-content-name-mismatch`）
   ——修复 `bf4bf7a4`：文案改「从 {label} 添加 {name}」/「Add {name} from {label}」（zh/en）；
   A11Y-15 字体组回归。
8. **在线/离线深链渲染 SvelteKit 默认 404**（单页应用仅 `/` 路由）
   ——修复 `9d60182f` + `faef7430`：新增 `apps/web/src/hooks.ts` `reroute` 把非根路径
   改写为内部路由，且以 base 感知 `resolve('/')` 求根（`VV_BASE_PATH` 子路径托管）；
   `hooks.test.ts` + PWA-11 回归。

## 5. 功能点覆盖矩阵（交付物）

`docs/e2e/coverage-matrix.md`：

- §1 口径（FP/covered/partial/gap/excluded、覆盖率公式、声称的 95% 计算过程）；
- §2 FP 台账（按六簇：外壳来源挂载 Git / 代码高亮搜索计算 / Markdown 图表导出 /
  媒体 Office PDF hex archive foreign / 设置主题字体图标 i18n a11y / PWA SW 移动布局触屏性能；
  每行：编号、功能点、依据、e2e 锚、状态）；
- §3 组合矩阵（源类型×查看器/真实资源×产品管线、主题×字体×高亮、主题×导出、zen×浮层、
  PWA 离线×深链×缓存、locale×设置/动态错误面、设置草稿/应用/放弃、移动×核心流、
  remote×compute、多源×搜索、编码×渲染器/搜索、tree-sitter×大纲×搜索等）；
- §4 剩余缺口/排除项与触发条件。

## 6. 非目标与边界

- 不支持 SVG 形态图标主题（spec 2026-10-31 §2.1 明确非目标）；真实 OpenVSX
  图标主题测试使用字体形态扩展（seti / file-icons）。
- 不引入后台自动更新、不改变 OpenVSX base 可配置。
- 不把任何外部资源二进制提交入库；只在测试源码中出现 URL 常量。
- 不新增 CI 门禁脚本/分片拓扑变更；新 spec 自动进入现有 --list/分片。

## 7. 验收与门禁

1. 新增/更新 spec 场景编号全局唯一（`tools/e2e-scenario-id-guard.mjs check`）。
2. 定向门禁：新增与修改的 spec 全绿（chromium+mobile 各自适用项目）。
3. 全量门禁：`node .temp/e2e-gate/run.mjs --label final` 全量通过（或仅剩已登记
   excluded/skip，且基线 4 failed 处置有据）。
4. 单元测试：`pnpm --filter web exec vitest run` 与受影响包测试全绿；lint/typecheck。
5. 文档：`docs/e2e/coverage-matrix.md` 覆盖率 ≥95%（计算过程可复算）；新增域文档
   场景行与 `docs/e2e/README.md` §2.1 索引同步。
6. 缺陷修复均带先红后绿的回归锚（单元或 e2e）。

### 7.1 已交付结果（2026-12-21，2026-12-22 追加 Task 15 / Task 16）

- **覆盖矩阵** `docs/e2e/coverage-matrix.md`：六簇 335 FP 台账；2026-12-22 Task 16 余量补强后终值
  **covered 257 / partial 69 / gap 7 / excluded 2**；核心覆盖率
  **(257+69)/(335−2) = 326/333 = 97.90% ≥ 95%**（严格 covered-only 257/333 = 77.18%；
  含 excluded 总分母参考 326/335 = 97.31%）；簇 5 核心 51/53 = 96.23%，六簇核心覆盖全部
  ≥95.56%；P-D8 经复核维持 partial（LZ-30 仅锚三浮层，HTML 沙箱/导出/代码大纲 zen 组合残余见矩阵 §4.3）。
- **2026-12-22 追加（Task 15 簇 5 缺口补强 + 终审复核 + Task 16 余量补强）**：Task 15 新增
  **SWR-DATA-01 / LZ-31 / TP-10 / STR-FILTER-01** 四场景（见 §2 与 §4.6），
  P-B9/P-C4/P-E5/P-G6 由 gap 转 partial（簇 5 核心 47/53 → 51/53 = 96.23%）；
  终审复核将 6 条带未锚分支的 covered 改判 partial（M-C8、B-17、T-IC8、T-IC9、
  T-I18N5、T-A11Y3，残余登记于矩阵 §4.3）；Task 16 再新增
  **SC-31**（关于节版本不一致 warn/持久化申请 deny+grant/关于↔存储互链/许可致谢外链，T-SC14 gap→covered）、
  **BIN-11**（截断 zip/伪 zip 错误面，B-36 gap→partial）、**GIT-14**（远端来源 Git 面板 × 服务端
  watcher SSE changed 刷新，S-E4 gap→partial）与 **MRK-COMBO-01**（真实外链 PNG × markdown
  渲染/TOC/KaTeX/mermaid/搜索/灯箱组合，无 FP 状态翻转）；终值 **covered 257 / partial 69 /
  gap 7 / excluded 2**（核心 326/333 = 97.90%，严格 covered-only 257/333 = 77.18%）。
- **域文档**：新建 `docs/e2e/real-resources.md`（helper 设计/不提交声明/场景表/真实 URL 表/
  缺陷 SHA/边界）、`docs/e2e/a11y-axe.md`（A11Y-01~15）；`docs/e2e/README.md` §2.1 索引新增
  三行并同步既有域计数；各落点域文档补 FNT-21..26 / OVX-05 迁移+06..11 / TSS-01..05 /
  LZ-30 / SC-29/30（八分类订正）/ I18N-22/24 / TAX-11..13 / THEME-08 / MD-18+EXP-COMB-01 /
  PWA-10..12 / STR-AUTO-01+STR-WATCH-01 / GIT-13 / ENC-03..05；`i18n-locale.md` 源码锚
  （vsixImport.ts:166、AppShell.svelte:1412-1416）与 `e2eDocAnchors.test.ts` EXPECTED 同步。
- **门禁**：`vitest run e2eDocAnchors.test.ts` 3 passed；定向门禁结果见 §2 基线后续与各 Task
  报告（真实资源 22 个 chromium 用例全绿、mobile 22 跳过；其余新增双 project 全绿）；
  `node tools/e2e-scenario-id-guard.mjs check` 通过；全量门禁待 Task 13 执行。
