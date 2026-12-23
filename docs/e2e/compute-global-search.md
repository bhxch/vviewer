# 后端档 2 计算卸载与全局搜索（M6） — e2e 场景

> 转写自：`docs/report/e2e/e2e-test-report-2026-10-08.md`（被测版本 `main` @ `a4714811`，2026-10-08）。
> 本文将该报告「后端档 2 计算卸载与全局搜索（compute-global-search，M6）」域的黑盒测试内容转写为可独立执行的场景文档；只收录报告中有依据的内容，不补充报告之外的 spec 行为。各场景括注报告原始结果（pass / partial / fail / blocked）。

## 1. 域描述与覆盖范围

以下均摘自报告 §1.1、§2.2、§2.4、§3.1、§4 矩阵、§6 与 §8.9 附录。

- **覆盖与评级**：12 个测试点全部实跑——7 pass / 5 partial（0 fail / 0 blocked），域评级 **基本完整**。partial=CMP-02/03/06/07/11。
- **通过面**（报告 §4 备注）：搜索主链路与 compute 路由可用——能力宣告（/api/health capabilities 含 compute）、本地/远程执行位置指示、auto 远程失败真实回退（网络层捕获 400→本地渲染）、无 rg 时 501 降级、1000 条命中/2000 文件上限、取消/重发、API 层 glob/正则/大小写全部有效。
- **5 个 partial 均为可绕过的辅助功能缺失**（报告 §4 备注）：全局跳转定位（BUG-09）、remote 大文件阈值（BUG-10）、超限引导（BUG-11）、glob 无 UI（BUG-21）、执行位置指示（BUG-22）。
- **方法与证据**（报告 §3.1）：黑盒 GUI 独立会话，本域截图 20 张（`.temp/e2e-artifacts/compute-global-search/`）；接口断言 curl 直打 `/api/compute/highlight`、`/api/compute/markdown`、`/api/search`（NDJSON 流、glob 参数）。
- **运行形态**（报告 §2.2）：主服务以 `--compute` 启动（8391，`/api/health` 返回 `capabilities=["file-server","compute"]`）；ripgrep 在 PATH（`/usr/sbin/rg`），无需降级路径即可测远程搜索；另起无 rg 环境实例（8394，CMP-09）与纯前端 `python3 http.server` 实例（8395 通道，CMP-10/11）。
- **已裁决偏差**（报告 §2.4，不计缺陷，涉本域 3 条）：#5 服务端高亮无 injection，带注入的 6 种语言在 auto 策略下留在本地执行；#6 服务端 comrak 不启用数学扩展、无数学掩码，数学内容远程渲染与本地 KaTeX 可能不一致；#9 跨文件搜索结果列号（col）两端统一为 UTF-16 码元。
- **交叉验证**（报告 §6）：仓库自带 Playwright 套件 m6 组通过项与本域 pass 结论互相印证——`--compute` health capabilities、policy=remote 高亮/markdown 走服务端并显示执行位置「远程」、≈1.5MB 大文件同为远程、Ctrl+Shift+F 全局搜索 inner 命中 sub/inner.txt 并打开、comrak GFM 直连断言、policy=local 回退显示「本地」。
- **关联缺陷**（报告 §5，共 5 条，全部 verified）：
  - BUG-09（medium）——全局搜索点击命中行仅打开文件，不滚动定位、无命中行高亮，对应 CMP-06；
  - BUG-10（medium）——显式 remote 策略下 >2MB 文件仍被本地阈值压制为 hljs 分块，对应 CMP-02；
  - BUG-11（medium）——纯前端搜索超 2000 文件上限无「建议改用服务器模式」引导，对应 CMP-11；
  - BUG-21（low）——全局搜索 glob 限定无任何 UI 入口（仅 API 层支持），对应 CMP-07；
  - BUG-22（low）——auto 策略执行位置指示不符期望路由，对应 CMP-03。

- **2026-12-11 补测批续编（CMP-13）**：错误码化批（design 2026-11-28 L1-M22/M23）后 `errors.search.invalid-regex` 码的**面板译文面**此前 e2e 零覆盖——本域补 CMP-13（纯前端通道，非法正则 → 状态行上屏 zh 译文「无效正则表达式: [」逐字节）。链路事实与判据来源见 §2.1；本域场景数由 12 增至 13（`docs/e2e/README.md` §2.1 索引表随收口批统一同步）。
- **2026-12-23 残余收口批续编（CMP-16）**：挂载根降级横幅（coverage-matrix §4.2 gap **C-F7**）此前零 UI e2e——产品已有 `search.mountDegradedHint` 降级提示（目录挂载 spec §3：挂载根无服务端搜索面，`runGlobalSearch` 对挂载根来源不白发远端 `/api/search`、走浏览器内本地补扫，`globalSearch.test.ts` 单测承载裁决面），本批补 CMP-16 黑盒锚（s3 直连挂载根参与全局搜索：横幅 zh/en 目录值逐字节、零远端请求、本地补扫命中、无错误卡）。本域场景数由 15 增至 16（`docs/e2e/README.md` §2.1 索引表同步）。

## 2. 场景清单表

编号沿用报告测试点编号 CMP-01~12；**CMP-13 为续编点**（2026-12-11 补测批新增——报告未单列测试点，取自错误码化批的 `errors.search.invalid-regex` 码上行面；编号续用 CMP- 段下一空号，CMP-12 已被 `e2e-server/b-compute-global-search-server.spec.ts` 的「取消与重发」占用，跨 spec 文件重号违反 `tools/e2e-scenario-id-guard.mjs`）。**CMP-14/15 为续编点**（2026-12-23 D5/C-F10 排除三入口统一，2026-12-22 残余收口 spec §6.1——CMP-14 在 `e2e/b-compute-global-search-pureweb.spec.ts`（纯前端三入口）、CMP-15 在 `e2e-server/b-compute-global-search-server.spec.ts`（API + 远程 UI），两号分属两 spec 文件不触发跨文件重号）。**CMP-16 为续编点**（2026-12-23 残余收口批 D6/C-F7——挂载根降级横幅，落 `e2e/b-compute-global-search-pureweb.spec.ts` 纯前端档；段内下一空号，跨文件无重号）。**CMP-17 为续编点**（2026-12-23 残余收口批 S-C2——Aa/`.*` UI 实匹配与多根归属，同落该 spec；挂载根降级提示腿由 CMP-16 承接不重复）。**CMP-18/19/20 为续编点**（2026-12-23 残余收口批 C 簇：CMP-18 = C-F6 混合本地+远程+basePath 多源归属端到端、CMP-19 = C-F5 glob 包含过滤黑盒，两号同落 `e2e-server/b-compute-global-search-server.spec.ts`；CMP-20 = C-G7 服务端限制端到端，落 `e2e-server/t-cmp.spec.ts`；三号段内空号跨文件无重号）。**CMP-21 为续编点**（2026-12-23 残余收口批 M 簇 / M-B7——双引擎扩展语法/HTML/媒体对拍，落 `e2e-server/t-cmp.spec.ts` 与 CMP-05/2 同文件；段内下一空号跨文件无重号）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| CMP-01（pass） | vviewer 以 `--compute` 启动并已被浏览器连接（8391 主实例）；前置 `pnpm gen:grammars` 已执行（见 4.1） | ① `curl /api/health` 读 capabilities；② 打开一个代码文件，观察状态栏「高亮/执行」段；③ （对照）`curl` 无 `--compute` 实例（8397）的 /api/health | ① capabilities=["file-server","compute"]，compute 位于尾部（无 `--compute` 对照仅 ["file-server"]，SRV-02 口径）；② 状态栏本地/远程执行位置指示可见（证据 cmp01-statusbar-local.png） | — |
| CMP-02（partial） | 已连接服务器；备好 >2MB 代码文件 code-3mb.js（报告实测 3,378,599B）与 <2MB 的 samples/m5/sample.js；计算策略可切换 | ① 计算策略切「计算: 远程」；② 树中打开 code-3mb.js 读状态栏，关标签重开复验；③ 网络面板观察有无 POST /api/compute/highlight；④ 同策略打开 sample.js 对照；⑤ `curl` POST /api/compute/highlight 对同文件连续多次，对比耗时与响应体大小（size_download） | 期望（修复后验收判据）：remote 策略下约 3MB 代码文件远程执行、状态栏显示远程，缓存 (path,mtime,size) 使二次打开更快。实测现状：② 状态栏恒为「高亮: hljs 分块 · 执行: 本地」（报告 3 次、复核 2 次一致）；③ 页面网络层无任何 POST /api/compute/highlight；④ <2MB 的 sample.js 同策略显示「tree-sitter · 执行: 远程」，证明 remote 通道正常、差异确由 2MB 大小阈值触发；⑤ 服务端 curl 实测可高亮该文件（200、17,394,967B intervals，时延 1.29~1.43s），二次仅快约 7.6~8% 且顺序间有波动，响应体无缓存相关字段（证据 cmp02-3mb-local-hljs.png、cmp02-samplejs-remote2.png、cmp02-3mb-remote-localbar.png） | BUG-10 |
| CMP-03（partial） | 已连接服务器；策略 auto；备好 rust-fence.md（含 rust 围栏代码块的 markdown）、with-script.html、edge/langs 下 13 种语言文件（py/rs/go/c/cpp/java/ts/js/vue/yaml/toml/sql/sh） | ① auto 策略打开 rust-fence.md 读状态栏，并 eval 检查 pre code.className；② 打开 with-script.html 切「源码」视图读状态栏（渲染视图同查）；③ 遍历 13 种语言文件，记录「高亮引擎 · 执行位置」路由矩阵 | 期望（修复后验收判据）：auto 下 html 与含围栏 md 留在本地执行（带 injection 的语言留本地保二级高亮，偏差 #5 背景）。实测现状：① rust-fence.md 状态栏「渲染: 远程」（围栏仍由本地 hljs 着色：language-rust hljs + 8 span，二级高亮保留）；② with-script.html 渲染/源码视图状态栏均无高亮/执行段（源码完整着色不白屏）；③ 13 语言路由矩阵稳定：py/ts/yaml/toml/sh→tree-sitter·远程，rs/go/c/cpp/java/js/vue/sql→hljs 兜底·本地（证据 cmp03-html-source-view.png；复核截图 cmp03-01~05 逐字一致） | BUG-22 |
| CMP-04（pass） | 已连接服务器；备好服务端高亮会失败的文件——本轮实测 php 与 .ex 样例触发 /api/compute/highlight 400（报告未记录 400 成因）；策略可切换 | ① 策略 auto 打开 php 文件，网络面板观察 POST /api/compute/highlight 响应码与页面渲染结果；② 策略切「计算: 远程」重开同文件；③ 策略 auto 打开 .ex 文件同查 | ① auto 下服务端 400 后真实回退本地渲染，内容可读不白屏（网络层捕获 400→本地兜底）；② remote 下显示错误卡片「远程高亮失败: HTTP 400」；③ 同 ①（证据 cmp04-php-auto.png、cmp04-php-remote.png、cmp04-ex-auto.png） | — |
| CMP-05（pass） | 已连接服务器；samples/m6/sample-gfm.md（GFM 样例；数学内容远程渲染与本地一致性属偏差 #6 已裁决范围，本轮对照样例不含数学） | ① 「计算: 远程」打开 sample-gfm.md，抓渲染 DOM 指纹；② 「计算: 本地」重开，同法抓指纹；③ `curl` POST /api/compute/markdown 提交同文档，核对服务端 GFM 输出 | ①② remote/local 两次渲染 DOM 指纹一致；③ 服务端 comrak GFM 输出验证正确（证据 cmp05-gfm-remote.png、cmp05-gfm-local.png） | — |
| CMP-06（partial） | 已连接服务器；备好 tall-hit.txt（801 行，第 751 行第 1 列含关键词 treasure；行数以复核实测 801 行为准，报告原写 800）与含关键词 inner 的文件（如 samples/m5/sub/inner.txt） | ① Ctrl+Shift+F 搜 inner，检查结果按文件分组；② 搜 treasure，点击 tall-hit.txt 的「751:1」命中行；③ 立即抓取并等 2.5s 后再抓：视口首行行号、751 行是否在视口、已渲染行 .vv-code-line 的 className 与背景色、.vv-search-hit-line 数量（find click 与 JS click 两种点击变体各做）；④ 按 `/` 在该文件内搜 treasure，对照定位与高亮表现 | 期望（修复后验收判据）：结果按文件分组；点击后打开该文件并滚动到命中行高亮（仓库样例 sample-gfm.md 自标「搜索命中行定位（P2）」）。实测现状：①② 分组与打开均正常（`<mark>` 预览高亮、按文件分组）；③ 点击后视口停在 1-2 行、751 行不在视口、所有已渲染行 className 仅 vv-code-line、背景透明、.vv-search-hit-line 数量 0（各变体均复现）；POST /api/search 已返回 line/col（按钮标签 751:1）但点击未使用；④ 对照文件内搜索定位到位且 751 行带 vv-search-hit-line（rgba(255,213,0,0.18)），证明滚动定位+高亮能力存在而全局跳转未接入（证据 cmp06-click-jump.png、cmp06-tall-no-scroll.png、cmp06-contrast-infile-highlight.png、cmp06-after-close.png） | BUG-09 |
| CMP-07（partial） | 已连接服务器；数据中含大小写混合的 hello 关键词分布（本轮口径：不敏感 20 处命中、敏感 7 行跨 .ex/.js/.txt/.md，其中 case-test.txt 含 2 行小写命中，见 4.2）；API 可 curl | ① Ctrl+Shift+F 面板 snapshot 枚举全部控件；② 搜 hello 记录基线命中数，开 Aa 大小写开关再搜，开 .* 正则开关验证正则查询；③ 依次尝试 'hello glob:*.txt'、'*.txt hello'、'hello\|*.txt' 三种 glob 前缀语法；④ 全页扫描控件（复核口径 51 个）找 glob/筛选入口；⑤ `curl` POST /api/search 带/不带 glob 参数对照 | 期望（修复后验收判据）：启用 glob 限定（如 *.txt）后结果随参数正确过滤。实测现状：② 基线 20 命中、Aa 开关 20→7、.* 正则开关正常 ✓；③ 三种语法均「无结果」（按字面量处理）；④ 面板仅输入框+Aa+.*+关闭按钮，全页无任何 glob/筛选入口；⑤ API 层 glob 真实有效——带 glob 仅返回 case-test.txt 两行小写命中，去掉 glob 返回 7 行跨 .ex/.js/.txt/.md（证据 cmp07-regex-on.png）。注：设计规格将 glob 定位为 /api/search 的 API 参数，UI 仅承诺面板打开+分组+跳转，未承诺 glob 控件（此为仲裁降 low 的依据） | BUG-21 |
| CMP-08（pass） | 已连接服务器；数据集中已构造总命中数 >1000 的文件组（构造见 4.2） | ① Ctrl+Shift+F 搜索高频关键词，等待至终态；② 读命中计数与提示文案；③ 网络面板观察 /api/search NDJSON 流终帧 | ① 命中止于 1000 并提示「1000 个命中（结果不完整，已达上限）」；② NDJSON 流以 truncated 终帧收尾（证据 cmp08-truncated.png） | — |
| CMP-09（pass） | 以无 ripgrep 的 PATH 启动独立实例（本轮 8394：PATH 剔除 rg 后启动，同实例另承担 tmpfs root 验证）；浏览器连接该实例 | ① `curl` 直打该实例 /api/search，记录状态码与报错；② 前端 Ctrl+Shift+F 发起搜索，观察提示文案与结果来源 | ① /api/search 返回 501 明确报错（服务器 ripgrep 不可用）；② 前端降级为浏览器内本地搜索并提示「服务器 ripgrep 不可用，已改用浏览器内搜索」，结果仍可用（证据 cmp09-fallback-norg.png） | — |
| CMP-10（pass） | 纯前端环境：静态服务器（`python3 http.server` 等）提供 build 产物、无任何 /api 后端（本轮 8395 通道）；本地文件夹含若干文本文件、至少 1 个 >2MB 文件与 1 个二进制文件；headless 无法驱动原生 picker，须经 `window.__vvOpenDirImpl`（项目 e2e 调试钩子，与真实 input change 同路径）注入 | ① 浏览器打开纯前端页（网络面板确认全程零 /api/ 请求）；② 经钩子/OPFS stub 打开本地文件夹；③ Ctrl+Shift+F 搜索文件夹内关键词；④ 检查命中分组、<2MB 上限与二进制文件过滤 | ② OPFS stub 打开成功；③ 命中按文件分组展示；④ 超 2MB 文件与二进制文件被过滤、不进搜索（证据 cmp10-pureweb-search.png：5 命中按文件分组、过滤 ✓） | — |
| CMP-11（partial） | 同 CMP-10 纯前端环境；本地文件夹已写入 bulk2/ 共 2050 个文件、其中 41 个含关键词 bulkword（须保证第 2001 个含关键词文件存在，用于验证截断止点，见 4.2） | ① Ctrl+Shift+F 搜 bulkword，轮询至终态；② 核对命中清单止点与全部提示文案；③ 观察搜索全程状态栏文案变化（含扫描起始阶段） | 期望（修复后验收判据）：提示超限（truncated）并建议改用服务器模式（spec L257）。实测现状：② 2000 文件扫描上限与截断提示正常生效——「40 个命中（结果不完整，已达上限）」恰止于第 2000 个文件、第 2001 个含关键词文件缺席，但全程无任何服务器/切换后端引导文案；③ 附带发现：状态栏从「已扫描 2 个文件…」起即过早携带上次搜索遗留的「（结果不完整，已达上限）」（证据 cmp11-final-truncated.png；复核截图 cmp11-verify-06-final-truncated.png） | BUG-11 |
| CMP-12（pass） | 已连接服务器（rg 可用实例） | ① 发起全局搜索并在进行中取消；② 连续重发多次搜索；③ 检查网络面板全部 POST /api/search 的状态与 console 报错；④ 服务器侧检查 rg 进程残留 | 全部 POST /api/search 返回 200、无 canceled/failed 请求堆积、无 rg 进程残留（报告为间接验证口径） | — |
| CMP-13（续编） | 纯前端环境（同 CMP-10 通道：静态服务器提供页面、零 `/api/` 请求）；本地文件夹含 .txt 文件（非法正则只在 grepStoreLocal 扫到文件行时才触发 RegExp 构造失败，无文本文件则不进该分支） | ① 注入含 .txt 的本地文件夹；② Ctrl+Shift+F 开全局搜索面板，合法查询确认面板与状态行在场且能出结果；③ 开 `.*` 正则开关（`aria-pressed` 翻为 `true`）；④ 查询改为非法正则 `[` | ① 状态行 `.vv-gsearch-status` 文本含「无效正则表达式: [」（zh 目录值逐字节，`errors.search.invalid-regex` + `{query}` 插值）；② 状态行**不含**「无结果」（`search.noResults` 的 zh 值）——两者互斥，防「非法正则被吞成无结果」的假绿；③ 状态行**不含**裸码字面 `search.invalid-regex`（码上行后未接翻译缝即为此形态——本用例钉的回归）；④ 错误路径清空上轮结果（`matches` 归零 → `.vv-gsearch-results` 不渲染），旧命中不留屏 | — |
| CMP-14（续编） | 纯前端环境（同 CMP-10 通道）；本地注入文件夹含 keep.txt + skip.log（log 在文本白名单——排除生效前可扫）+ node_modules/inner.txt（目录子树），三者均含关键词 | ① 正向基线：树三项在列（node_modules 展开可见 inner.txt）、QuickOpen 三行、本地搜索 3 命中/3 文件分组；② 设置中心「搜索与排除」加入 `node_modules` 与 `*.log` 并应用；③ 树/QuickOpen/搜索三入口复查；④ reload 后重新注入同形目录复查；⑤ 逐条删除排除规则复查 | ②③ 排除后三入口一致：树隐藏 node_modules（整棵子树）与 skip.log、QuickOpen 只剩 keep.txt、本地搜索仅 keep.txt 1 命中；④ reload 后排除持久（settings localStorage）同形态；⑤ 取消后三入口恢复基线（3 命中/3 分组） | — |
| CMP-15（续编） | 已连接服务器（rg 可用实例）；夹具 `cg-ex/`：node_modules/x.txt + y.log + keep.txt 均含专属关键词 exneedle | ① API 层：POST /api/search 不带 exclude 对照，带 exact 目录两形态（`!**/node_modules/**`+`!node_modules`）、带 `!*.log`、带全组合各一查；② UI 层：连接后设排除再搜索并捕获请求体；③ 取消排除复查 | ① 不带 exclude 三文件命中（正例对照）；带 exact 目录 glob 后 node_modules 消失、其余在列；带 `!*.log` 后 y.log 消失、其余在列；全组合仅 keep.txt 命中；② 请求体携带 exclude glob（`toRgExcludeGlobs` 形态）且仅 keep.txt 1 命中（新服务端 rg `--glob` 早过滤；旧服务端忽略字段时由客户端 `isExcludedPath` 事后过滤兜底，单测承载）；③ 取消后恢复 3 命中 | — |
| CMP-16（续编） | 纯前端环境（同 CMP-10 通道）；s3 直连挂载桶（IndexedDB 挂载记录 + workspace 快照恢复链；mock ListObjectsV2/对象 GET），根 + 子目录各一 .txt、共 3 行含专属关键词 mrootneedle | ① reload 恢复直连来源（树行在列）→ Ctrl+Shift+F 搜 mrootneedle；② 读状态行与提示条（zh）；③ 读命中分组；④ 校验扫描触达 mock 与网络面板；⑤ locale 切 en → reload 复跑同链 | ① 恢复链就绪、搜索出结果；② 「3 个命中」+ 提示条唯一且逐字节 `search.mountDegradedHint`（zh「该根不可服务端搜索，已切换浏览器内搜索」）；③ 两文件分组（根 + 子目录——补扫确实递归了挂载根）；④ ListObjectsV2 ≥2 次（根 + 子目录）+ 对象 GET 在场（「零远端」非「零扫描」的恒真假绿对照）、全程零 `/api/` 请求、无错误卡；⑤ en 腿同形态：`3 matches` + en 目录值逐字节 `This root cannot be searched server-side; switched to in-browser search` | — |
| CMP-17（续编） | 纯前端环境（同 CMP-10 通道）；两个本地来源（rootA 先注入）各一个**同名** `casefile.txt`，各含大写行 `Cg17Needle …` 与小写行 `cg17needle …` | ① `cg17needle` 基线（Aa 关）；② 点 Aa；③ Aa 复位 + 点 `.*` 查 `cg17ne.dle`；④ 关 `.*` 同查询；⑤ 基线查询下点两分组各一条命中行 | ① 4 命中、**2 分组**（同名路径不并组——分组键带 storeId，T4 多源归属成立）；② 4→**2**（仅小写行命中——Aa 实匹配）；③ 仍 4 命中（正则语义 `.` 通配）；④ **无结果**（字面量语义，`cg17ne.dle` 子串不在语料——正则/字面量语义分叉钉死，非法正则错误面 CMP-13 已锚）；⑤ 两 tab 各归各源：两分组命中行打开的内容首行恰为 `Cg17Needle upper`（rootA）与 `Cg17Needle beta`（rootB）各一次（open() 按 `m.storeId` 定位来源）。挂载根降级提示腿由 CMP-16 承接不重复。S-C2 补锚（2026-12-22 残余收口批） |
| CMP-18（续编） | 已连接服务器（rg 可用实例，:4174 主实例）；夹具 `shared-name.txt`（根级）+ `cg-f6dir/shared-name.txt`（子目录）均含专属关键词 f6needle；会话内注入本地来源 `cg-f6loc/shared-name.txt`（同关键词）+ 经面板「＋ 添加来源 → 后端路径…」下钻 cg-f6dir「将当前目录作为来源」加 basePath 子目录源 | ① Ctrl+Shift+F 搜 f6needle；② 读命中计数与分组数；③ 读三组预览；④ 捕获 POST /api/search 请求体；⑤ 点击 basePath 组命中行；⑥ 重开搜索点本地组命中行 | ① **3 个命中**；② **3 分组**（本地 + 整根 + basePath 三源，同名路径不并组——分组键带 storeId）；③ 三组预览各归各源：`local body`（本地补扫）/`whole root body`（整根源，帧路径 `shared-name.txt` 无前缀可剥）/`sub dir body`（basePath 源，帧路径 `cg-f6dir/…` 剥前缀换算回源相对路径）；④ 混合 workspace 仍单次远端请求：`path` 必须缺省（多根语义带了即 400）、exclude/glob 缺省零变化、pattern=f6needle；⑤ 打开子目录件内容 `f6needle sub dir body`（剥前缀后的 store 读回——错误归属会打开整根源同名件，内容即判别面）；⑥ 打开本地件内容 `f6needle local body`（远端路径内本地补扫合并，混合 workspace 不漏本地源）；全程无错误卡。C-F6 补锚（2026-12-23 残余收口批） |
| CMP-19（续编） | 已连接服务器（同上）；CMP-07/CMP-15 夹具（cg-case.* / cg-ex/）+ CMP-18 夹具在场 | `curl`/fetch 直打 POST /api/search 九形态：① 无 glob 正例对照；② basename（`shared-name.txt`）；③ 路径双星 `cg-ex/**`；④ 路径单星 `cg-ex/*`；⑤ 整段锚定 `node_modules/**`；⑥ 首部双星 `**/node_modules/**`；⑦ 首部双星零段 `**/*.md`；⑧ 含·排除共存（glob `cg-ex/*` + exclude `!*.log`）；⑨ 空-结果形态（glob `*.md` + exneedle） | ① f6needle 两文件全命中（正例防空）；② 同名 basename 两文件均命中（无 / 按 basename 匹配）；③ 三文件全命中（双星跨段全子树）；④ 仅 `cg-ex/keep.txt` + `cg-ex/y.log`（单星不跨段——node_modules 子树剪除，rg -g 实测口径）；⑤ **空**（含 / 的 glob 对路径整段锚定，深层同名目录不命中）；⑥ 仅 `cg-ex/node_modules/x.txt`；⑦ 仅 `cg-case.md`（双星折叠零或多段目录）；⑧ 仅 `cg-ex/keep.txt`（glob 收窄 + exclude 剔除同请求内生效——两字段区分不混用但可共存）；⑨ 零命中帧 + done 终帧 `truncated:false`。basename 形态 `*.txt` 已由 CMP-07 锚不重复；本地实现同语义由 vviewer-core `grep.test.ts` 对拍单测承载（C-F5 本地 glob 落地，无 UI 入口维持 BUG-21 P2 注记）。C-F5 补锚（2026-12-23 残余收口批） |
| CMP-20（续编） | `e2e-server/t-cmp.spec.ts` 同源 --compute 实例（:4191）；夹具 tcmp-limit-5100.js（5100 行）/ tcmp-limit-oneline-21mb.txt（21MB 单行）/ tcmp-limit-big-multiline.js（27MB 多行） | fetch 直打 POST /api/compute/highlight：① text 21MB；② range lineCount=5001；③ lineCount=0；④ text+range；⑤ lineCount=5000 正控；⑥ path+range 读 21MB 单行第 1 行；⑦ 同文件整文件模式；⑧ 27MB 多行文件 range 小窗（startLine=5, lineCount=3）；另打 /api/compute/markdown：⑨ text 5MB+100B；⑩ 小文正控 | ① 413 + `text exceeds 20MB limit`（COMPUTE_HIGHLIGHT_BODY_LIMIT=48MB 先过 axum——413 来自业务闸，文案判别）；② 400 + `range.lineCount must be in 1..=5000, got 5001`；③ 400 + `…got 0`；④ 400 + `range requires path mode (text + range is not supported)`（空 range/带 range 的 text 均拒）；⑤ 200 + baseLine=0（闸只拦越界不拦上界）；⑥ 413 + `chunk exceeds 20MB limit`（range 模式流式扫行内存有界，上限只对产出块——超长单行的块读上限面）；⑦ 413 + `file exceeds 20MB limit`（与 ⑥ 文案判别证明走的是不同路径的闸）；⑧ 200 + baseLine=5（「整文件 413 但懒高亮可用」的阶段目标面）；⑨ 413 + `markdown text exceeds 5MB limit`（COMPUTE_BODY_LIMIT=6MB 内过 axum）；⑩ 200 + html。**504（10s 超时）不在本锚**：BUG-36 修复（Utf16Index 前缀表）后无已知确定性 >10s 构造面（区间病态输入先撞 MAX_INTERVALS=2M 的 413），504 路径由单元测试 `parse_timeout_returns_504_with_injected_deadline`（注入 deadline）承载，e2e 残余如实登记（§4.3 注记）。C-G7 补锚（2026-12-23 残余收口批）；超长单行 200 且低于 10s 预算由 BUG-36 既有锚承担 |
| CMP-21（续编） | `e2e-server/t-cmp.spec.ts` 同源 --compute 实例（:4191）；夹具 `tcmp-md-ext-html-media.md`（扩展语法 ==mark==/++ins++ + 自动链接角形态与裸 URL + 原始 HTML 块/行内 + data-* 属性 img + 媒体链接 .mp4/.mp3 + 外链图） | remote/local 两策略各开一次：① 状态栏「渲染: 远程/本地」随策略切换；② 结构护栏先立（mark/ins 各 1、自动链接 a×2、`span[data-vv-cmp21]` 在场、details/summary/kbd 在场、`img[data-vv-blocked-external]` ×2、`.md-ext-media` ×2、video/audio controls+preload=none 各 1、原 `a[href$=.mp4|.mp3]` 归零）；③ 抓渲染 DOM 指纹（结构序列 + 规范化文本，CMP-05 同款 `readMarkdownFingerprint`） | remote（comrak）/local（markdown-it）经同一 sanitize+enrich 管线，扩展语法/原始 HTML/媒体三族指纹逐项一致（任一端引擎输出漂移即红）。刻意排除的已知分叉面（脚注深层形态 / dl loose item / `_www` 裸 www / emoji 短码 / 数学——偏差 #6）不入样例（CMP-05/2 头注清单同源）。M-B7 补锚（2026-12-23 残余收口批） | — |

### 2.1 CMP-13 链路事实（码上行 → 译文上屏）

本场景钉的是**有码错误在 UI 面的求值缝**，链路逐段（行号为 2026-12-11 现状）：

| 段 | 锚 | 事实 |
| --- | --- | --- |
| 码产生 | `packages/vviewer-core/src/compute/search.ts:111` | `matchRanges` 构造 RegExp 失败 → `throw searchError('search.invalid-regex', { query })`——`query` 为用户原始输入（非法正则本体），随 `params` 透传 |
| 折叠面穿透 | `packages/vviewer-core/src/compute/router.ts:107`（`codedFrameOf`）、`:136` | 路由失败帧携带 `code` + `params` 原样穿透（`runRouted` 为进程内折叠，非 worker 通道） |
| 面板求值 | `apps/web/src/lib/globalSearch.ts`（`runGlobalSearch` 失败帧 rethrow 携码）、`apps/web/src/lib/GlobalSearchPanel.svelte:157` | 面板 catch 经 `codedMessageOf(err)` 求值 `errors.<domain>.<code>` 目录值；无码错误回落 `message` 原提取链 |
| 求值 helper | `apps/web/src/lib/codedErrors.ts:18`（`codedMessageOf`） | 键缺时 `translate` 抛错 → 回落 `errorMessageOf`（此回落路径即「裸码上屏」的形态来源） |
| 目录值 | `apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts:228` | `'errors.search.invalid-regex': '无效正则表达式: {query}'`——半角冒号 + 空格（逐字节断言面）；en 侧 `catalogs/en/errors.ts:201` 为 `Invalid regular expression: {query}`（en locale 零汉字面归 I18N-20） |
| DOM 锚 | `apps/web/src/lib/GlobalSearchPanel.svelte:257` | 状态行 `.vv-gsearch-status`（`aria-live="polite"`）；正则开关 `:249-253`（`button.vv-gsearch-btn` + `aria-pressed={regex}`，`title={t('search.regexTitle')}`） |

**编号与「无结果」互斥的判据来源**：`search.noResults` 的 zh 值为「无结果」（`catalogs/zh-CN/search.ts:20`）——与「无效正则表达式: [」字符集不相交，故「状态行不含『无结果』」是可证伪的负断言（非法正则若被吞成空结果，本负断言即红）。

**现状单测已覆盖同链**：`apps/web/src/lib/globalSearch.test.ts:475`（本地 grep 无效正则 → 抛错携 `search.invalid-regex` + `params`，`codedMessageOf` 还原 zh 译文逐字节）。CMP-13 补的是该链的**黑盒面**（面板 DOM 逐字节上屏 + 与「无结果」互斥 + 不落裸码），单测不覆盖 DOM 面。

### 2.2 CMP-14/15 链路事实（D5 排除三入口统一，2026-12-23）

排除判定自 D5 起为单一事实源 `apps/web/src/lib/excludeMatch.ts`（`isExcludedName` 名字级、`isExcludedPath` 路径段级、`toRgExcludeGlobs` 线格式转换），三入口消费：

| 入口 | 消费点 | 机制 |
| --- | --- | --- |
| 文件树 | `FileTree.svelte` 根列表过滤 + `TreeNodeRow.svelte` 展开子列表过滤 | `isExcludedName`（目录名命中即整棵子树不展开；排除规则入 AppShell `treeKey` → 整树重建） |
| QuickOpen | `quickOpen.ts` `listFilesRecursively`（`excludedName` 委托再导出） | 目录命中整棵子树跳过（QO-03 场景不变） |
| 全局搜索·本地 | `packages/vviewer-core/src/compute/search.ts` `GrepLocalOptions.exclude` 谓词 | `grepStoreLocal` 扫描途中剪枝：目录命中不入栈、文件命中不读不计上限；谓词由 `globalSearch.ts` 以 `isExcludedPath` 构造 |
| 全局搜索·远程 | `/api/search` 请求体 `exclude?: string[]`（与既有 `glob?: string` 包含过滤字段区分不混用） | 请求带 `toRgExcludeGlobs(patterns)` 产出（exact 名两条 `!`+`**`+`/名/**` 与 `!名`，`*.ext` 单条；不可安全表达的 pattern——含 `/`、元字符 `?`/`[`/`]`/`{`/`}`、`!` 开头、`*` 非 `*.` 前缀形态（含 `*foo`/`*`）——跳过不下发，客户端事后过滤兜底）；服务端 `rg_args` 逐条 `--glob '!<glob>'` 早过滤（`server/core/src/search.rs`），grep 回退路径按形态翻译 `--exclude`/`--exclude-dir`（GNU grep `--exclude` 只匹配文件，同名目录须 `--exclude-dir` 对齐 rg 剪枝——真进程单测双引擎验证，夹具含名为 `x.log` 的目录钉目录剪除面）；**成员源根 basePath 自身段命中排除时不发 exclude**（服务端剪枝按根相对路径，会误伤根在排除子树内的子目录源——树/QuickOpen 对该源按源相对路径裁决照常可见；两端与树一致的唯一形态是交客户端事后过滤，评审 F3，`globalSearch.test.ts` 单测承载）；其余情形旧服务端忽略该字段 → 客户端对返回命中仍按 `isExcludedPath` 事后过滤，两端结果等价 |

不可表达为 rg glob 的 pattern（含 `/`、glob 元字符 `?`/`[`/`]`/`{`/`}`、`!` 开头、`*` 非 `*.` 前缀形态）跳过下发，命中排除仍由客户端事后过滤承担——保证新服务端（早过滤）与旧服务端（客户端过滤）结果一致；成员源根 basePath 段命中排除的请求同走该兜底通道（评审 F3，见上表远程行）。

## 3. 关联缺陷的验收行为

每条：缺陷现状（引用报告证据）→ 修复后应有行为（作为回归验收依据）。

### BUG-09【medium · verified】全局搜索点击命中行仅打开文件，不滚动定位、无任何命中行高亮

- **涉及测试点**：CMP-06（partial）。复核会话 vv-verify-compute-global-search-CMP-06 独立复现，截图 `.temp/e2e-artifacts/compute-global-search/` 01~06。
- **缺陷现状**（报告 §5 BUG-09）：Ctrl+Shift+F 搜 treasure 点击 tall-hit.txt 的 751:1 命中行后，分组与打开均正常（`<mark>` 预览高亮、按文件分组），但视口停在 1-2 行、751 行不在视口、所有已渲染行 className 仅 vv-code-line、背景透明、.vv-search-hit-line 数量 0（立即抓取+等 2.5s、find click 与 JS click 变体均复现）；POST /api/search 已返回 line/col（按钮标签 751:1）但点击未使用。对照文件内搜索 `/` 则定位到位且 751 行带 vv-search-hit-line（rgba(255,213,0,0.18)），证明滚动定位+高亮能力存在而全局跳转未接入。复核纠正两点：`.vv-viewer-scroll` 为虚拟渲染容器（scrollHeight==clientHeight==473）scrollTop 恒 0，不构成独立证据，改以「视口显示哪些行」判定；文件实为 801 行（报告写 800）。仓库样例 sample-gfm.md 自标「搜索命中行定位（P2）」。仲裁：medium 与仓库自标 P2 一致（功能不符但可绕过：文件内搜索可定位、手动滚动可达）；与 BUG-18 不同根因。
- **修复后应有行为**（回归验收）：
  1. 点击全局搜索命中行（如 tall-hit.txt 751:1）后，目标文件打开且视口滚动至命中行（以「视口显示哪些行」判定，见 4.3 边界 6——虚拟容器 scrollTop 恒 0，不可作判据）；
  2. 命中行带 .vv-search-hit-line 高亮（对照现状文件内搜索的 rgba(255,213,0,0.18) 行级背景口径）；
  3. 点击后等 2.5s 再抓，定位与高亮均不丢失（沿用报告两种点击变体与延时抓取口径）；
  4. 回归不破坏：结果按文件分组、`<mark>` 预览高亮、点击打开文件（现状已 ✓ 的部分），以及文件内搜索 `/` 的定位与高亮（已 ✓）不得退化。

### BUG-10【medium · verified】显式 remote 策略下 >2MB 文件仍被本地阈值压制为 hljs 分块，状态栏不显示远程执行，缓存加速可忽略

- **涉及测试点**：CMP-02（partial）。复核会话 vv-verify-compute-global-search-CMP-02 独立复现（size_download 恒 17,394,967B 与报告逐字节一致）；截图 cmp02-3mb-remote-localbar.png 等。
- **缺陷现状**（报告 §5 BUG-10）：「计算: 远程」策略下打开 code-3mb.js（3,378,599B），状态栏恒为「高亮: hljs 分块 · 执行: 本地」（复核 2 次、报告 3 次一致），页面网络层无任何 POST /api/compute/highlight；<2MB 的 sample.js 同策略显示「tree-sitter · 执行: 远程」，证明 remote 通道正常、差异确由大小阈值触发。服务端 curl 实测可高亮该文件（200、17,394,967B intervals，时延 1.29~1.43s），二次仅快约 7.6~8% 且顺序间有波动，响应体无缓存相关字段，17MB 传输即 intervals 本体。仲裁：medium（本地 hljs 分块着色完整无损、服务端接口可用，可绕过，非崩溃/错误结果）；与 BUG-06 不同根因——本条是 >2MB 阈值压过显式策略，BUG-06 是本地 wasm 主路径零消费。
- **修复后应有行为**（回归验收）：
  1. 「计算: 远程」下打开 code-3mb.js（3,378,599B），状态栏显示远程执行，网络面板出现 POST /api/compute/highlight（现状为零）；
  2. 同文件关标签重开，二次打开可观测地更快（报告期望缓存键 (path,mtime,size)；现状响应体无缓存相关字段、二次仅快 7.6~8% 且有波动）；
  3. 回归不破坏：<2MB 文件 remote 表现（sample.js「tree-sitter · 执行: 远程」，已 ✓）与 >2MB 文件本地 hljs 分块的着色完整性（现状无损失）不得退化；
  4. 修复不要求本地 wasm 主路径恢复（那是 BUG-06 的范围），两缺陷验收互不替代。
- **实现裁决记录（2026-10-09 修复批次）**：路由注入采用 `attachHighlightRouter` 独立回调（spec 方案 2 中「新增独立注入回调」的备选档，非「扩展 CodeHighlightClient」前者）——与 `attachHighlightClient` 命名对称，且零改动 `apps/web/src/lib/highlightClient.ts`（该文件归属高亮可观测/SW 修复包，跨包改动需握手）；policy 硬护栏（非 remote 恒返回 null → 本地 hljs 分块，auto 下 3MB 零 POST 的回归护栏）落在注入侧 `apps/web/src/lib/highlightRouter.ts`（单测覆盖）。上方验收 2 的服务端 intervals 缓存与 gzip 本轮不做（spec 未决 #6），「二次打开更快」项随该未决顺延；路由失败的错误卡片路径 engine 置 'plain' 终值（状态栏不停留「解析中…」）。
- **路由语义更新（2026-10-10，阶段 3，上方裁决记录中的「auto 下 3MB 零 POST」回归护栏已被语义反转作废）**：`highlightRouter` 现行契约——local 恒 null；无服务端 path（本地添加文件/文件夹）恒 null、零 POST；显式 remote 恒走远程（失败错误卡片）；**auto：server-served 文件不限大小走服务端（失败 warn+null 回退本地 hljs 分块），本地来源 >2MB 恒 hljs 分块，且须过服务端可服务门（capabilities 含 compute + 语言已宣告，与 ≤2MB 常规链路 BUG-06c 门对齐；file-only 服务器 auto 大文件恢复零请求）**；注入语言不再豁免（阶段 1 已接线 injections，偏差 #5 解除）。e2e 相应改写为双护栏：`b-compute-global-search-server.spec.ts` 中 auto server-served 3MB 断言 POST ≥1 + tree-sitter 渲染，本地添加 3MB（`__vvOpenDirImpl` 单文件通道）断言零 POST 恒 hljs 分块。CMP-04 的 400 场景改经 `page.route` 把 POST body 的 lang 改写为 brainfuck（server 单测同款集外名）触发真实 400——阶段 1 后前端语言表与 code 渲染白名单识别出的语言已与服务端 301 集完全对齐（php 亦随同步进入集内，原「php 400」前提消失，且能进渲染管线的扩展名全部映射集内语言），不存在天然集外语料可打开；用例新增 php 正例对照（auto 200 远程），断言保持「auto 回退本地可读、remote 错误卡片」不变。**勘误（2026-10-10，阶段 4 收口评审 Minor）**：「语言表与 301 集完全对齐」「不存在天然集外语料」表述失实——languages.json 342 条目与服务端 301 差集 57，其中 jsonc/jsx 经 code 渲染白名单可达（X-VV-Lang 按条目名下发，不在宣告集合）；「auto 无集外 400 可构造」结论不变、论据修正：差集语言的请求被 auto 宣告门前置拦截（零请求直落本地分块，e2e-server CMP 系已补 server-served >2MB .jsonc + auto 零 POST 用例锚定），到不了 400 而非集外语料不存在；显式 remote 不做宣告门，jsonc/jsx 打开即真实 400 错误卡片（与 brainfuck 改写注入语义同型，既有用例保留不动）。**拓扑边界（收口实测）**：「宣告门前置拦截」以同源部署为边界——跨源（`--cors-origin`）部署下服务端 CORS 层未 `Access-Control-Expose-Headers` 暴露 X-VV-Lang/X-VV-Encoding，前端回落本地 langdetect 的 grammar 归并（jsonc→json、jsx→javascript，均宣告集内）→ 门放行真实 POST（200），该 expose 缺口同压 BUG-04 状态栏（跨源下恒显前端检测值），预存在缺陷在案。详见 spec §7.3 勘误与 §7.4。

### BUG-11【medium · verified】纯前端搜索超 2000 文件上限只提示「结果不完整，已达上限」，无 spec 要求的「建议改用服务器模式」引导

- **涉及测试点**：CMP-11（partial）。复核独立重建纯前端环境（python3 -m http.server 提供 build 产物、全程零 /api/ 请求），经 `window.__vvOpenDirImpl`（项目 e2e 调试钩子，与真实 input change 同路径）注入同一 2050 文件夹复现；截图 cmp11-verify-06-final-truncated.png。
- **200MB 累计上限路径补测（2026-10-09，闭环报告 §7.1 未覆盖项 6）**：干净浏览器会话经 `__vvOpenDirImpl` 注入 210×1MB 文件（~210MB），Ctrl+Shift+F 搜索——恰在第 201 个文件触达 200MB 字节上限，状态栏「201 个命中（结果不完整，已达上限）」、服务器模式引导文案同屏出现，截断止点与引导均正确。附带发现并修复：引导文案原写死「已达 2000 文件扫描上限」，200MB 触发时与事实不符，已改为覆盖双上限的措辞「已触达扫描上限（2000 文件 / 200MB 累计）…」（e2e 断言仅锁「建议在顶栏连接服务器」子串，不受影响）。
- **缺陷现状**（报告 §5 BUG-11）：纯前端页向本地文件夹写入 bulk2/ 共 2050 个文件（41 个含 bulkword），Ctrl+Shift+F 搜 bulkword：2000 文件扫描上限与截断提示正常生效（「40 个命中（结果不完整，已达上限）」恰止于第 2000 个文件、第 2001 个含关键词文件缺席），但全程无任何服务器/切换后端引导文案。附带发现：状态栏从「已扫描 2 个文件…」起即过早携带上次搜索遗留的「（结果不完整，已达上限）」。仲裁：medium（设计规定的超限引导功能性缺失，但截断提示本身正常、可经 TopBar「连接服务器」手动绕过）；200MB 上限路径报告与复核均未覆盖。
- **修复后应有行为**（回归验收）：
  1. 超 2000 文件的截断提示保留且止点正确（现状已 ✓：「40 个命中（结果不完整，已达上限）」恰止于第 2000 个文件、第 2001 个含关键词文件缺席）；
  2. 终态提示增加「建议改用服务器模式」类引导（spec L257）；
  3. 附带发现的回归点：新一轮搜索开始后状态栏不再携带上轮遗留的「（结果不完整，已达上限）」（扫描进度阶段如「已扫描 2 个文件…」时不应出现截断字样）；
  4. 回归不破坏：2000 文件上限本身、命中清单止点与 truncated 终态（已 ✓ 部分）。
- **实现裁决记录（2026-10-09 修复批次）**：引导文案裁决抽为纯函数 `serverSearchHint`（`apps/web/src/lib/globalSearch.ts`）——仅非远程 store 返回引导（CMP-08 远程截断不引导的回归护栏），单测覆盖本地/远程/null 三态（`globalSearch.test.ts`）；truncated/degraded 于 run() 起点与 status 同点复位（验收 3），进度阶段断言即本条 3 的 e2e 口径。

### BUG-21【low · verified】全局搜索 glob 限定无任何 UI 入口（前缀语法均按字面量处理），仅 API 层支持

- **涉及测试点**：CMP-07（partial）。复核会话 vv-verify-compute-global-search-CMP-07 独立复现全部数值；截图 01~06。
- **缺陷现状**（报告 §5 BUG-21）：Ctrl+Shift+F 面板仅输入框+Aa+.*+关闭按钮，全页 51 个控件扫描无任何 glob/筛选入口；'hello glob:*.txt'、'*.txt hello'、'hello|*.txt' 三种语法均「无结果」（按字面量处理）；Aa 开关（20→7）与 .* 正则开关正常。API 层 glob 真实有效：带 glob 仅返回 case-test.txt 两行小写命中，去掉 glob 返回 7 行跨 .ex/.js/.txt/.md。文档核对：设计规格将 glob 定位为 /api/search 的 API 参数，UI 仅承诺面板打开+分组+跳转，未承诺 glob 控件。仲裁：复核原判 medium，因 actual 与现行设计吻合（测试期望超前于规格），按标尺与低估原则降 low（体验缺失，可经 API 绕过，无错误结果）。
- **文档收口（2026-10-09，暂缓裁决落地）**：经修复流水线 spec 裁决，本条按「文档收口」处置——设计规格（2026-10-06-vviewer-design.md 跨文件搜索段）仅将 glob 承诺为 `/api/search` 的 API 参数，UI 未承诺控件，测试期望超前于规格；上条验收第 1 步（对齐规格口径）即为最终处置，UI 控件是否补齐属产品决策，并入搜索面板改造批次另议。CMP-07 的 API 层 glob 有效性断言维持为回归护栏。
- **修复后应有行为**（回归验收）：
  1. 修复前先对齐规格口径（仲裁降 low 的依据正是现行设计未对 UI 承诺 glob 控件）；
  2. 若按报告原始期望补齐 UI：全局搜索面板提供 glob 限定入口（如 *.txt），启用后结果随参数正确过滤——以 API 已验证口径核对（glob=*.txt 时仅返回 case-test.txt 两行小写命中）；
  3. 无论是否补 UI，均不得以「无结果」误导用户：glob 前缀语法若不支持，应给出可理解反馈而非按字面量静默查空；
  4. 回归不破坏：Aa 大小写开关（20→7）与 .* 正则开关（现状已 ✓）、/api/search 的 glob 参数（已 ✓）。

### BUG-22【low · verified】auto 策略执行位置指示不符期望路由：md 文档级渲染显示「渲染: 远程」、html 渲染/源码视图无执行位置段

- **涉及测试点**：CMP-03（partial）。复核会话 vv-verify-compute-global-search-CMP-03 独立复现逐字一致（cmp03-01~05）。
- **缺陷现状**（报告 §5 BUG-22）：auto 策略下 rust-fence.md 状态栏「渲染: 远程」（围栏仍由本地 hljs 着色：language-rust hljs + 8 span，二级高亮保留）；with-script.html 渲染/源码视图状态栏均无高亮/执行段（源码完整着色不白屏）；13 语言路由矩阵稳定：py/ts/yaml/toml/sh→tree-sitter·远程，rs/go/c/cpp/java/js/vue/sql→hljs 兜底·本地。期望为 auto 下 html 与含围栏 md 留在本地执行（带 injection 的语言留本地保二级高亮）。仲裁：报告 suggested low、复核升 medium，仲裁低估取 low（纯状态栏指示文案与期望路由不符、渲染与着色功能无损、无错误结果，可手动切「计算: 本地」绕过）。
- **修复后应有行为**（回归验收）：
  1. auto 策略下含围栏 md 的执行位置指示与期望路由一致（html 与含围栏 md 留本地执行，偏差 #5 口径），不再显示「渲染: 远程」；
  2. html 渲染/源码视图的状态栏按统一口径显示执行位置段（现状为完全缺失）；
  3. 回归不破坏：rust 围栏本地 hljs 二级高亮（language-rust hljs + 8 span）、html 源码完整着色不白屏、13 语言路由矩阵（现状已 ✓ 的路由结果本身不得回归）、可手动切「计算: 本地」的绕过能力。

## 4. 测试数据与边界

### 4.1 运行形态（报告 §2.1、§2.2）

- 主服务：`vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute`；`/api/health` 返回 `capabilities=["file-server","compute"]`；ripgrep 在 PATH（`/usr/sbin/rg`）。
- 前置：测试前执行 `pnpm gen:grammars`（偏差 #10 强制前置；34 项语法 manifest 写入 `apps/web/static/grammars/`，远程 tree-sitter 高亮依赖该资产）。
- 辅助实例：8394（无 rg 环境，CMP-09；同实例承担 tmpfs root 验证）、8395 通道（纯前端 `python3 http.server` 提供 build 产物，CMP-10/11）、8397（无 `--compute`，capabilities 对照）。
- 截图目录：`.temp/e2e-artifacts/compute-global-search/`（20 张）；复核截图在 `.temp/e2e-artifacts/verify/`。

### 4.2 本域输入数据清单

| 数据 | 用于场景 | 构造/来源（均出自报告） |
| --- | --- | --- |
| code-3mb.js（3,378,599B） | CMP-02 | 测试期间另造的大体积 JS 样例（报告实测字节数；各域另造样例存于 `.temp/e2e-data/domain-<域名>/`）；构造目标：单文件 JS 代码超过 2MB 本地阈值 |
| samples/m5/sample.js | CMP-02 对照 | 基础数据集 m5 自带（<2MB） |
| rust-fence.md | CMP-03 | 含 rust 围栏代码块的 markdown（报告以「rust 围栏」件实测 BUG-22） |
| with-script.html | CMP-03 | 基础数据集 HTML/MD 3 件之一（内联+外链 script，报告 §2.3） |
| edge/langs 13 种语言文件 | CMP-03 | py/rs/go/c/cpp/java/ts/js/vue/yaml/toml/sql/sh（报告 §2.3 语言 13 种；BUG-22 以 edge/langs 目录实测） |
| php 文件、.ex 文件 | CMP-04 | 实测触发 /api/compute/highlight 400 的样例（报告未记录 400 成因，仅证实此两类样例触发） |
| samples/m6/sample-gfm.md | CMP-05 | 基础数据集 m6（GFM 样例；不含数学内容，数学一致性属偏差 #6 已裁决范围） |
| tall-hit.txt（801 行） | CMP-06 | 长文本文件 800+ 行，第 751 行第 1 列放关键词 treasure；行数以复核实测 801 行为准（报告原写 800，微小出入） |
| 含 inner 的文件组 | CMP-06 分组检查 | 基础数据集自带（如 samples/m5/sub/inner.txt；Playwright m6 组同以 inner 验证命中 sub/inner.txt 并打开） |
| hello 关键词分布（.ex/.js/.txt/.md） | CMP-07 | 按报告实测数字目标放置：大小写不敏感共 20 处命中、敏感 7 行（跨 .ex/.js/.txt/.md），其中 case-test.txt 含 2 行小写 hello（glob=*.txt 时的唯一返回） |
| >1000 命中文件组 | CMP-08 | 程序化生成足够多含同一关键词行的文本文件使总命中 >1000（报告未记录本轮样例的具体文件构成，仅记录提示口径「1000 个命中」与 NDJSON truncated 终帧） |
| bulk2/（2050 个文件） | CMP-11 | 程序化写入 2050 个小文件、其中 41 个含 bulkword；须保证第 2001 个文件含关键词以验证截断止点（复核重建同口径） |
| 本地文件夹（OPFS 注入） | CMP-10、CMP-11 | headless 无法驱动原生 picker，经 `window.__vvOpenDirImpl`（项目 e2e 调试钩子，与真实 input change 同路径）注入；CMP-10 文件夹另需 ≥1 个 >2MB 文件与 ≥1 个二进制文件验证过滤 |
| cgre/regex-a.txt（1 行含本用例专属关键词 + 1 行 filler） | CMP-13 | 页内构造经 `__vvOpenDirImpl` 注入（同 CMP-10 通道）；关键词取用例专属串（避免与其它用例残留语料串扰命中计数）。**须为 .txt**：非法正则只在 `grepStoreLocal` 扫到文本扩展名文件的行时才进 `matchRanges` 的 RegExp 构造分支——空文件夹/无文本文件则不进该分支，用例将退化为「无结果」而假绿 |
| cgm 挂载桶（s3 直连 mock：mroot-a.txt 2 行 + sub/mroot-b.txt 1 行，均含 mrootneedle） | CMP-16 | IndexedDB 直写挂载记录 + workspace 快照（MM-08 恢复链装置的 spec 内自备副本；storeId 经 FNV-1a hash8 与 core `s3DirectStoreId` 同公式闭环），S3 面 ListObjectsV2/对象 GET 经 `page.route` 前缀感知 mock（delimiter=/ 语义按 prefix 参数从文件表派生；Size 按实体字节数派生——谎报 size 会把读窗截在窗外，MM-06 实证纪律） |

### 4.3 边界与环境限制（报告 §2.4、§3.1、§5、§6、§7.1）

1. **rg 可用性决定搜索分支**：主实例 rg 在 PATH（/usr/sbin/rg）走远程搜索；无 rg 分支（501+前端降级）须以剔除 rg 的 PATH 单独起实例（本轮 8394）。CMP-09 仅在该分支验证。
2. **2MB 阈值是 remote 策略与本地分块的现役分界**（BUG-10）：>2MB 文件即使显式「计算: 远程」也被压制为本地 hljs 分块，<2MB 才走远程 tree-sitter；布置 CMP-02 数据与验收时按此口径。——**阶段 3 已反转（2026-10-10）**：remote 恒远程；auto 下 server-served 文件不限大小走服务端、本地来源恒本地分块（见 BUG-10 路由语义更新），布置 CMP-02 数据按「来源 × 策略」双护栏口径。
3. **偏差 #5（服务端高亮无 injection）**：带注入的 6 种语言在 auto 策略下留在本地执行；仓库 Playwright 套件运行期间 WebServer 日志反复出现 `GET /queries/typescript/injections.scm`、`/queries/_typescript/injections.scm`、`/queries/prolog/injections.scm` 404——前端对带 injection 语言的 queries 资产探测落空，与该偏差背景一致（报告 §6 仅记录现象，未进一步定性）。——**阶段 1 已解除（2026-10-10）**：服务端接线 injections、`INJECTION_LANGS` 退役，auto 下注入语言随宣告正常路由远程（详见 `docs/spec-deviations.md` §5 状态注记）。
4. **偏差 #6（comrak 无数学扩展、无数学掩码）**：数学内容远程渲染与本地 KaTeX 可能不一致，属已裁决偏差；CMP-05 对照样例应避开数学内容（本轮即如此）。
5. **偏差 #9（col 口径）**：跨文件搜索结果列号（col）两端统一为 UTF-16 码元（实现约定记录）；涉及列号断言的场景按此口径。
6. **虚拟渲染容器判据**：`.vv-viewer-scroll` 为虚拟渲染容器，scrollHeight==clientHeight（实测均 473）、scrollTop 恒 0，不构成滚动/定位证据；CMP-06/BUG-09 验收须以「视口显示哪些行」判定（BUG-09 复核要点）。
7. **2000 文件上限与 200MB 累计上限**：本轮仅覆盖 2000 文件分支，200MB 分支未测（报告 §7.1 未覆盖项 6）；BUG-11 验收后应补测该分支。
8. **远程 tree-sitter 覆盖矩阵仅抽样少数语言**（py/ts/sh/rs/yaml/toml 等），34 项 grammar 资产的其余未逐一验证（报告 §7.1 未覆盖项 8）；CMP-03 路由矩阵的验收覆盖面以此为界。
9. **btrfs 主实例的状态栏干扰字样**：8391（btrfs 数据根）状态栏常驻「自动刷新不可用」（BUG-02 表征，SSE 建连时即出现）；观察「高亮/执行/渲染」指示时勿与之混淆。
10. **纯前端环境判定与注入通道**：CMP-10/11 须全程零 /api/ 请求；headless 下原生目录 picker 不可驱动，统一经 `window.__vvOpenDirImpl` 注入（与真实 input change 同路径，BUG-11 复核口径）。
11. **服务端高亮数值基准**：code-3mb.js 服务端高亮响应体 17,394,967B（即 intervals 本体）、时延 1.29~1.43s、二次仅快约 7.6~8%（BUG-10 复核实测）；回归验证缓存改造时先固定此基准再对比。

### 2.3 C-F5 本地 glob 落地与两端同语义（2026-12-23 残余收口批）

BUG-21 的「glob 仅 API 层支持」现状自本批起扩为「**两端实现同语义、仍无 UI 入口**」：

| 面 | 机制 |
| --- | --- |
| 远端（C-F5 批修复后） | `/api/search` 请求体 `glob?: string` → `rg_args` 单条 `-g <glob>` 直传（`server/core/src/search.rs`）；**spawn 形态修复**（本批暴露的产品缺陷）：rg 单目录（单根部署 / root 限定 / path 限定——主导形态）改为 `current_dir` 进入且不传目标——缺陷态目录以 canonical 绝对路径为目标，rg 把 glob 对候选**绝对路径**整体匹配（globset 剥模式前导 `/` 后与带 `/` 候选错位 + 锚定前缀整树剪枝）→ 含 `/` 的包含 glob **恒空**（basename glob 不受影响，CMP-07 的 `*.txt` 一直正常）；多目录（跨根）保留绝对目标形态（帧 root 归属依赖剥绝对前缀；绝对候选下路径 glob 不可用是 rg 既有边界）；grep 回退路径 `--include=<glob>` 仅 basename（含 `/` 的 glob 在 grep 下语义不同，域文档边界在案） |
| 本地（C-F5 落地，`packages/vviewer-core/src/compute/search.ts`） | `GrepLocalOptions.glob` → `compileGlob` 编译单条 glob：含 `/` 按路径**整段锚定**匹配（globset 形态：`node_modules/**` 不命中深层同名目录——rg 实测口径），不含 `/` 按 basename；双星跨段、单星/问号不跨段、`[!...]` 负类不跨 `/`、`!` 前缀排除；扫描途中过滤（不匹配文件不读不计上限，与远端早过滤一致）；无效 glob（RegExp 构造失败）回落**不过滤**（远端 rg 报整查错误——本地无 UI 入口取「宁可多扫不误剪」保守语义） |
| 对拍 | `vviewer-core/test/grep.test.ts`（本地语义）+ `server/tests/search.rs glob_path_form_matches_root_relative`（远端真进程回归）× CMP-19（远端 rg 黑盒）——同一 glob 形态两端同结果；`{a,b}` 交替与多 glob 优先级不在对拍范围（单条 glob 契约） |

UI 入口维持不加（BUG-21 文档收口 2026-10-09 裁决不变，P2 注记维持）；矩阵 C-F5 以「API 黑盒锚 + 本地对拍单测」翻 covered。
