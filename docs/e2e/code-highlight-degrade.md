# 代码查看与高亮降级链（M2） — e2e 场景

> 来源：`docs/report/e2e/e2e-test-report-2026-10-08.md`（被测版本 `main` @ `a4714811`）。本文将该报告 code-highlight-degrade 域的测试内容忠实转写为可复现场景，不引入报告之外的行为。引用格式：「报告 §n」指该报告章节，「BUG-xx」指该报告第 5 节缺陷清单条目。

## 1. 域描述与覆盖范围

以下摘自报告 §4 功能完成度矩阵 code-highlight-degrade 行与 §8.2 附录明细。

**总体情况**（报告 §4）：11 个测试点，通过 5，缺陷 6（2 fail / 4 partial），受阻 0，域级评级 **部分实现**。报告备注：降级链下游扎实（hljs 兜底/分块零错位、25MB 虚拟滚动流畅行号正确、GB18030/UTF-16LE 解码正确、2MB 解析期 53fps）；但本地 tree-sitter wasm 主路径整链失效（零 .wasm 请求，BUG-06）与无扩展名文件直接拒绝预览（BUG-07）两条缺陷压低评级。failed=HL-01/05，partial=HL-04/06/07/10。

> 口径备注（报告 §4）：各域 results 字段统计与域 summary 口径有 ±1 出入（summary 曾按 4 pass / 5 partial / 2 fail 划分），报告裁决以字段值 5 pass 为准。

**逐点结果**（报告 §8.2，11 点：5 pass / 4 partial / 2 fail）：

| 编号 | 测试点 | 结果 | 简要证据（摘自报告） |
| --- | --- | --- | --- |
| HL-01 | tree-sitter 主路径（sample.rs） | fail | 自动/本地均 hljs 兜底、零 .wasm 请求、manifest abi 全 null；远程 98 个 ts-* span |
| HL-02 | hljs 兜底（sample.pl） | pass | 19 hljs-keyword / 共 50 hljs-* span、无错误卡片 |
| HL-03 | hljs 分块 3MB + 虚拟滚动正确性 | pass | 50%/75%/100% 三处零错位；minified-3mb 362,525 span 保持响应 |
| HL-04 | >20MB 超限 | partial | 25MB 纯文本滚到底 800ms、末行 403,299 正确；无超限文案（BUG-20） |
| HL-05 | shebang 语言识别 | fail | 无扩展名被「不支持的扩展名 "."」拒绝（BUG-07） |
| HL-06 | GB18030/UTF-8 编码 | partial | 中文渲染正常、X-VV-Encoding 正确；状态栏无编码（BUG-04） |
| HL-07 | UTF-16LE BOM | partial | BOM 消费正确（首字符码点 12298）；状态栏无编码（BUG-04） |
| HL-08 | 3MB 滚动到底再回顶 | pass | 末行 54237 与 wc -l 一致；四次折返无白屏 |
| HL-09 | 2MB 解析中切 tab | pass | 切换无报错、新文件正常渲染、无残留错误卡片 |
| HL-10 | rust/ts/bash 三语言 tree-sitter | partial | 远程三语言全过（rs98/ts87/sh23）；自动 rust 失败；零 wasm 请求（BUG-06） |
| HL-11 | 解析期间 UI 响应性 | pass | 解析期交互 1ms、rAF 实测 53fps 不冻结 |

**关联缺陷**（报告 §5，本域涉及的 4 条，均为 verified）：BUG-06（HL-01+HL-10 合并条目，另含 pwa 域 PWA-03）、BUG-07（HL-05 主体）、BUG-04（HL-06+HL-07 并入，另含 SHELL-12/SRV-05）、BUG-20（HL-04 单点）。

## 2. 场景清单

所有场景的公共环境（构造方式见第 4 节）：测试服务器以 `vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute` 启动（报告 §2.2），浏览器经 agent-browser 独立会话连接首页，测试前已执行 `pnpm gen:grammars` 生成 grammar 资产（报告 §2.4 偏差 #10 强制前置）。场景编号沿用报告测试点编号 HL-01~HL-11（报告编号齐全，无续编点）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| HL-01 | 连接服务器；网络面板过滤 `.wasm`；计算策略=「自动」 | ① 文件树打开 `samples/m2/sample.rs`，等待 ≥6.5s（复核等待时长）；② 读状态栏高亮段文案，统计预览容器内 `ts-*` 与 `hljs-*` 类名 span 数；③ 查 network 中 `.wasm` 请求条目；④ `curl -s /grammars/manifest.json` 检查各条目 `abi` 字段；⑤ 切「本地」策略，经另一文件中转后（重开已打开文件不触发重载）重复②③；⑥ 切「远程」策略对照打开，重复② | 「自动」「本地」策略下 sample.rs 经本地 tree-sitter 高亮：状态栏引擎段非「hljs 兜底」、出现 `ts-*` span（远程对照实测 98 个）、network 出现 grammar `.wasm` 请求；manifest `abi` 字段非 null | BUG-06（现状 fail：自动/本地均降级 hljs 兜底、零 .wasm 请求、abi 全 null） |
| HL-02 | 连接服务器 | ① 打开 `samples/m2/sample.pl`；② 统计 `hljs-keyword` span 数与全部 `hljs-*` span 数；③ 检查页面无错误卡片/提示浮层 | perl 代码由 hljs 着色：`hljs-keyword` span=19、`hljs-*` span 共 50；无错误卡片 | — |
| HL-03 | 连接服务器；数据集含 minified-3mb.js（3,145,753B 单行） | ① 打开 minified-3mb.js；② 分别滚动至内容 50%、75%、100% 三个位置，将各处渲染文本与源文件对应位置比对；③ 统计 DOM span 总量并测试滚动/交互响应 | 三个位置渲染内容零错位（不重复、不丢行、与源文件一致）；36 万量级 span（实测 362,525）下页面保持响应 | — |
| HL-04 | 连接服务器；数据集含 big-25mb.txt（26,214,435B） | ① 打开 big-25mb.txt；② 在打开后 1.2s、2 分钟、切走再重开 1.3s 三个时点检索全文有无「超限/上限/20MB/过大」类文案，并清点 toast/banner/alert 类元素；③ 滚动条一步到底，读 scrollTop 与末行行号；④ `curl` 查 `/api/tree` 该文件 `size` 字段 | 纯文本虚拟滚动渲染：一步到底无卡死（实测 8,065,527px、约 800ms）、末行行号 403,299 与字节数吻合，**且出现明确超限提示**（报告转述 spec L175「纯文本虚拟滚动+提示」；`/api/tree` 已下发 size，前端可得知超限） | BUG-20（现状 partial：渲染/滚动/行号全过，三时点零超限文案、浮层为 0） |
| HL-05 | 连接服务器；数据集含无扩展名文件 shebang-py（190B，首行 `#!/usr/bin/env python3`，file(1) 识别为 Python script）及同内容副本 shebang-py-verify.py | ① 文件树点击 shebang-py；② 观察渲染结果与任何错误提示；③ 对照打开 shebang-py-verify.py；④ `curl -I`（或 `-sD -`）对照两文件 `/api/file` 响应头中的 `x-vv-lang` | shebang-py 不再被拒绝：经 shebang 检测识别为 python 并按 python 语法高亮预览（报告转述：对齐 helix Loader），不出现「不支持的扩展名 "."」错误页；.py 对照件正常渲染 | BUG-07（现状 fail：直接渲染错误页「无法预览此文件 / 不支持的扩展名 "."」，语言识别未发生即被扩展名派发拦截；对照组正常且服务端仅对 .py 返回 `x-vv-lang: python`） |
| HL-06 | 连接服务器；数据集含 gb18030.txt 与 UTF-8 中文文件 | ① 打开 gb18030.txt，检查中文字符渲染无乱码；② `curl` 该文件 `/api/file` 响应头读 `x-vv-encoding`；③ 打开 UTF-8 中文件重复①②；④ 读取状态栏查找编码字段 | 两种编码下中文渲染正常；`x-vv-encoding` 分别正确返回 `gb18030`/`utf-8`；状态栏显示编码且与响应头一致 | BUG-04（现状 partial：渲染与响应头均正确，状态栏无编码字段） |
| HL-07 | 连接服务器；数据集含 UTF-16LE（带 BOM）中文文件 | ① 打开该文件；② 读取首个渲染字符的码点，断言 BOM 已被消费（实测首字符码点 12298）；③ `curl` 读 `x-vv-encoding`；④ 读取状态栏查找编码字段 | BOM 消费正确（首字符码点 12298）、正文解码无乱码；`x-vv-encoding` 正确返回 `utf-16le`；状态栏显示编码 | BUG-04（现状 partial：BOM 消费与解码正确，状态栏无编码字段） |
| HL-08 | 连接服务器；数据集含 3MB 长文本（先 `wc -l` 确认行数，实测 54,237 行） | ① 打开 3MB 长文本；② 滚动到底读取末行行号；③ 与 `wc -l` 结果比对；④ 连续四次「到底↔回顶」折返，每次观察是否出现白屏 | 末行行号 54,237 与 `wc -l` 一致；四次折返均即时渲染、无白屏 | — |
| HL-09 | 连接服务器；数据集含约 2MB 文件（域内 1.9MB JS）与任一第二文件 | ① 发起打开约 2MB 文件，在解析未完成时立即点击另一文件；② 观察是否出现报错；③ 确认新文件正常渲染；④ 切回大文件 tab 检查有无残留错误卡片 | 切换无报错；新文件正常渲染；无残留错误卡片 | — |
| HL-10 | 连接服务器；数据集含 sample.rs、sample.ts 与 bash 脚本（报告证据名为 deploy.sh） | ① 计算策略=「远程」，依次打开 sample.rs、sample.ts、deploy.sh，分别统计 `ts-*` span 数；② 切「自动」策略（经另一文件中转重载）打开 sample.rs，记录高亮引擎与 span；③ 全程检查 network 的 `.wasm` 请求条目 | 自动与远程策略下 rs/ts/sh 三语言均获 tree-sitter 高亮（远程实测 rs=98、ts=87、sh=23 个 `ts-*` span）；本地策略同样生效；出现 grammar `.wasm` 请求 | BUG-06（现状 partial：远程三语言全过；自动 rust 失败；两轮干净 pass 的 `.wasm` 请求均为 0，高亮全部由服务端 POST /api/compute/highlight 完成） |
| HL-11 | 连接服务器；数据集含约 2MB 文件 | ① 打开约 2MB 文件；② 解析期间执行点击/滚动等交互，页内 eval 计时测响应耗时；③ 以 rAF 计数统计解析期间帧率；④ 观察有无冻结 | 解析期间交互响应保持毫秒级（实测 1ms）；rAF 帧率不掉（实测 53fps）；不冻结 | — |

## 3. 关联缺陷的验收行为

以下 4 条均为报告 §5 中 verified 状态的缺陷。「缺陷现状」为报告证据摘要；「修复后应有行为」作为回归验收依据，仅由报告的期望字段与实测通过部分推导。

### BUG-06 本地 tree-sitter wasm 主路径完全失效（合并：HL-01 + HL-10 + PWA-03；medium · verified）

**缺陷现状**（报告 BUG-06，§5）：

- 自动与本地策略下打开 sample.rs 均降级「hljs 兜底 · 执行: 本地」（`ts-*` span=0、`hljs-*`=36，等待 6.5s 与硬刷新均复现）；全会话零 `.wasm` 网络请求、仅 manifest fetch；manifest 34 项 `abi` 字段全为 null（报告注：疑为本地引擎门控依据）。
- 仅「远程」策略经 POST /api/compute/highlight 获得 tree-sitter（rs=98 个 `ts-*` span）；HL-10 复核：两轮干净 pass 的 `.wasm` 请求均为 0，高亮全部由服务端完成，自动策略 rs 失败、ts=87/sh=23 远程正常。
- sw.js 声明的 `vv-grammars-*` 运行时缓存从未创建（打开 9 语言后 caches 仅 precache）；断网后 8 个 grammar wasm fetch 全部 `Failed to fetch`，离线打开代码文件降级 hljs 兜底，离线高亮承诺不成立。
- 复核操作要点：切策略后重开已打开文件不触发重载，需换文件中转。

**修复后应有行为**（回归验收，对应报告期望字段）：

1. 「自动」「本地」策略打开代码文件时按需 fetch grammar wasm（network 可见 `.wasm` 请求），状态栏高亮引擎段显示 tree-sitter（非「hljs 兜底」），预览出现 `ts-*` span。
2. grammar wasm 按 CacheFirst 写入 `vv-grammars-*` 运行时缓存（`caches.keys()` 可见），断网后打开代码文件仍为 tree-sitter 高亮。
3. `/grammars/manifest.json` 提供有效的引擎门控信息（现状 34 项 `abi` 全 null 为失效表征）。
4. 自动策略下 rs/ts/sh 路由正确（HL-10 现状中「自动 rust 失败」不再发生）。

### BUG-07 无扩展名文件被「不支持的扩展名 "."」直接拒绝预览，shebang 语言识别无从发生（HL-05 主体 + SHELL-03 无扩展名观察；medium · verified）

**缺陷现状**（报告 BUG-07，§5）：

- 文件树点击无扩展名文件 shebang-py（首行 `#!/usr/bin/env python3`，190B，file(1) 识别为 Python script）直接渲染错误页「无法预览此文件 / 不支持的扩展名 "."」，无任何代码渲染，语言识别未发生即被扩展名派发拦截。
- 同内容副本 shebang-py-verify.py 正常渲染；curl 对照证实服务端对 .py 返回 `x-vv-lang: python`、对无扩展名文件返回 200 完整正文但不带该头。
- app-shell-sources 域 SHELL-03 复核证实同一根因的通用表现：无扩展名 `Makefile` 与合成 drop 无扩展名 File 表现完全一致（同一「不支持的扩展名 "."」提示）。

**修复后应有行为**（回归验收，对应报告期望字段）：

1. 无扩展名文件（如 shebang-py）可进入代码预览，经 shebang 检测识别为 python 并按 python 语法高亮（报告转述：对齐 helix Loader）。
2. 不出现「不支持的扩展名 "."」错误页；`Makefile` 等无扩展名文件同不再被扩展名派发拦截。

### BUG-04 状态栏通用元数据（编码/语言/大小/行列）整体未实现——服务端检测头正确下发但 UI 不展示（合并：SHELL-12 + HL-06 + HL-07 + SRV-05；medium · verified）

**缺陷现状**（报告 BUG-04，§5；本域对应 HL-06/HL-07）：

- GB18030/UTF-8/UTF-16LE 文件中文渲染与解码均正确、`x-vv-encoding` 正确下发（Range 206 响应同样携带），但状态栏仅「高亮: … · 执行: … · 自动刷新不可用」，outerHTML 中编码/语言/大小/行列四字段均为 Svelte 条件占位 `<!---->` 未渲染；全页检索 gb18030/utf-16 零命中。
- 报告仲裁备注：检测正确、属信息性缺失；「引擎与执行位置」半项已实现（报告注：README:21 承诺范围）。

**修复后应有行为**（回归验收，对应报告期望字段，spec L290 转引自报告）：

1. 状态栏显示编码、语言、大小、行列；本域验收点：gb18030.txt、UTF-8 中文件、UTF-16LE 文件的状态栏编码值与 `x-vv-encoding` 响应头逐字一致。
2. 代码文件额外显示高亮引擎与执行位置（该半项现状已实现，回归时不得回退）。

### BUG-20 >20MB 纯文本降级虚拟滚动后无任何明确超限提示（HL-04 单点；low · verified）

**缺陷现状**（报告 BUG-20，§5）：

- 打开 big-25mb.txt 后渲染/滚动/行号全部正常（scrollTop 一步到底 8,065,527px 无卡死、末行行号 403,299 与字节数吻合），但打开后 1.2s、2 分钟、切走再重开 1.3s 三个时点全文均无「超限/上限/20MB/过大」类文案、浮层元素为 0，仅状态栏隐式显示「纯文本」。
- `/api/tree` 已返回 size=26214435（前端可得知超限但未提示）；`/api/file` Range 206 仅带 `x-vv-encoding` 无上限元数据。

**修复后应有行为**（回归验收，对应报告期望字段，spec L175「纯文本虚拟滚动+提示」转引自报告）：

1. >20MB 文件按纯文本虚拟滚动渲染的同时出现明确超限提示（文案/toast/banner 任一可观察形式），三个时点（刚打开、久置、重开）均可观察到。
2. 渲染性能与行号正确性不回退（滚到底无卡死、末行行号与字节数吻合）。

## 4. 测试数据与边界

### 4.1 资产生成前置（偏差 #10）

grammar wasm 资产不入库、构建期生成：测试前必须先执行 `pnpm gen:grammars`（报告 §2.1：本轮 34 个语法缓存全命中，manifest 34 项写入 `apps/web/static/grammars/`）。HL-01/HL-10 的 tree-sitter 主路径场景以此为强制前置。

### 4.2 服务器启动形态（报告 §2.2）

`vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute`；`/api/health` 应返回 `capabilities=["file-server","compute"]`。证据根目录：`.temp/e2e-data/`（数据）、`.temp/e2e-artifacts/code-highlight-degrade/`（本域 16 张截图，报告 §3.1）。

**HL-10/3 的实例形态（2026-12-20 修 CI 盲区）**：用例内自起同源 `--compute` 实例（`t-hl.spec.ts`，:4181，`page.goto(BASE)` 同源连接，无需 `--token`/`--cors-origin`）。二进制经 `e2eServerBin.ts` 统一解析（env `VV_E2E_SERVER_BIN` → 本地 debug/release 按 mtime 取较新），CI 由 e2e job env 指向下发的 debug 产物 → **CI 下缺件直接抛错红**（不再恒 skip），本地缺件仍 skip 并给指引；`waitHealthy` 抬到 180s（debug 冷启动实测 ~40-51s），`test.setTimeout` 抬到 300s。

### 4.3 数据清单

基础数据集位于 `.temp/e2e-data/`（报告 §2.3）；本域场景另造样例位于 `.temp/e2e-data/domain-code-highlight-degrade/`（报告 §2.3 末段：「25MB 文本、3MB 长文本×2、1.9MB JS、多语言中文编码件、shebang 无扩展名文件」等，均经 file(1) 等独立验证为合法格式）。报告未记录具体生成命令，重建时按下列规格核对。

| 文件 | 规格（报告实测值） | 来源 | 用于场景 |
| --- | --- | --- | --- |
| samples/m2/sample.rs / sample.ts / sample.pl | 基础样例（m2 三件代码） | 基础数据集 | HL-01/02/10 |
| minified-3mb.js | 3,145,753B 单行；hljs 分块后 362,525 span | 基础数据集（体积 4 件之一） | HL-03 |
| big-25mb.txt | 26,214,435B；末行行号 403,299 | 域内另造 | HL-04 |
| 3MB 长文本 | 54,237 行（与 wc -l 一致）；共 2 件 | 域内另造 | HL-08 |
| 约 2MB 文件 | 1.9MB JS | 域内另造 | HL-09/11 |
| shebang-py | 190B，首行 `#!/usr/bin/env python3`，file(1) 识别为 Python script | 域内另造 | HL-05 |
| shebang-py-verify.py | 与 shebang-py 同内容的 .py 副本（对照组） | 域内另造 | HL-05 |
| gb18030.txt | 中文内容，`x-vv-encoding: gb18030` | 基础数据集（编码 5 件之一） | HL-06 |
| UTF-8 中文文件 | `x-vv-encoding: utf-8` | 基础数据集（编码 5 件之一） | HL-06 |
| UTF-16LE（带 BOM）中文文件 | `x-vv-encoding: utf-16le`；BOM 消费后首字符码点 12298 | 基础数据集（编码 5 件之一） | HL-07 |
| deploy.sh | bash 脚本（报告证据名 HL10-deploy-sh-auto.png） | 报告未注明路径，重建时按 bash 语法文件放置 | HL-10 |
| big-20mb.txt（对照） | 21,027,496B，>20MB 上限行为对照件 | 基础数据集（体积 4 件之一） | HL-04 边界参考 |

### 4.4 边界与注意事项（报告 §3.3 与复核要点，如实转写）

1. **超大 DOM 禁用无障碍 snapshot**：对 36 万 span 超大 DOM 执行 agent-browser 无障碍 snapshot 曾两次致渲染进程无响应/CDP 超时（HL-03、THEME-06），判定为测试工具 AX 遍历副作用、不计应用缺陷；HL-03/HX 类断言改用页内 eval 完成。
2. **策略切换重载要点**（BUG-06 复核补充）：切策略后重开已打开文件不触发重载，需经换文件中转再打开目标文件。
3. **编码验证口径**：gb18030.txt 的 file(1) 会误报 ISO-8859（GB18030 常见现象），须用 python `decode('gb18030')` 回读验证内容；编码对照以服务端 `x-vv-encoding` 响应头为准（报告偏差 #3：仅下发 X-VV-Lang 与 X-VV-Encoding，无 X-VV-Type 头）。
4. **>20MB 阈值**：20MB 为纯文本降级虚拟滚动的上限阈值，big-20mb.txt（21,027,496B）为贴合阈值的对照件，big-25mb.txt 为降级链压力件。
5. **远程策略依赖 compute**：HL-10 远程对照依赖 `--compute` 实例与 POST /api/compute/highlight；无 compute 时该对照不可执行。

## 5. BUG-06 干净 profile 复测裁决记录（2026-10-09）

> 依据 spec `docs/superpowers/specs/2026-10-08-e2e-fixes.md` §2 BUG-06 方案 2（复测裁决）与 PWA-03 复测子问题执行。原始证据（逐语言 JSON、console 捕获、server 日志）存 `.temp/bug06-retest/`（result.json / probe2.json / server.log，gitignore 内不入库）。

**环境与方法**：工作区当前构建（`pnpm --filter web build`，含本批全部修复；`check-pwa-build` 硬断言过：precache 103 条含 index.html）+ `server/target/release/vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8477 --compute`（数据根 btrfs，与报告 8391 同型）；playwright-core 1.63 chromium 全新实例（launch 默认临时 user-data-dir，无历史 SW，即「干净 profile」）；upload 通道经 `__vvOpenDirImpl`（与真实 input change 同通道）。

### 5.1 HL-01 主路径判定：通过（报告缺陷态不复现，定性「陈旧 SW/环境状态」成立）

- `samples/m2/sample.rs` 本地策略：状态栏「高亮: tree-sitter · 执行: 本地」、`ts-*` span=100、hljs-*=0；network 出现 `/tree-sitter.wasm`、`/grammars/rust.wasm`、`/queries/rust/*.scm`。
- auto 策略同文件亦 tree-sitter（走本地 worker）；`caches.keys()` 出现 `vv-grammars-0.1.0-hryok`（11 条）与 `vv-queries-*`（12 条）——sw.js 运行时缓存路由真实创建（BUG-15 修复后）。
- 报告的「自动/本地均 hljs 兜底、零 .wasm 请求」在干净 profile 下**不可复现**；结合 BUG-15 根因（残缺 SW 静默吞全部路由），报告主体定性为陈旧 SW/环境状态。

### 5.2 PWA-03 子问题 1：在线逐语言覆盖矩阵（12 语言，报告口径为 9 语言 4/9）

| 文件 | 状态栏高亮段 | ts-*/hljs-* span | 判定 |
| --- | --- | --- | --- |
| hello.py | tree-sitter · 远程 | 35/0 | ✓（compute 路由） |
| lib.rs | tree-sitter · 本地 | 53/0 | ✓ |
| main.go | tree-sitter · 本地 | 8/0 | ✓ |
| app.js | tree-sitter · 本地 | 48/0 | ✓ |
| app.ts | tree-sitter · 远程 | 33/0 | ✓ |
| app.toml | tree-sitter · 远程 | 25/0 | ✓ |
| config.yaml | tree-sitter · 远程 | 17/0 | ✓ |
| deploy.sh | tree-sitter · 远程 | 23/0 | ✓ |
| main.c | tree-sitter · 本地 | 21/0 | ✓ |
| main.cpp | tree-sitter · 本地 | 33/0 | ✓ |
| query.sql | hljs 兜底 · 本地 | 0/20 | 合法兜底（34 项 manifest 无 sql grammar） |
| Main.java | hljs 兜底 · 本地 | 0/9 | **真实缺口**（见 5.4） |

「在线仅 4/9」不再存在：10/12 真 tree-sitter；排除无 grammar 的 sql 后为 10/11，唯一缺口是 java。

### 5.3 PWA-03 子问题 2：upload 通道与离线

- upload（本地 store，auto 策略）：`lib.rs` → tree-sitter 本地（ts=19）✓；`hello.py` → **hljs 兜底（ts=0）**——python.wasm 与 queries/python/*.scm 均 HTTP 200 拉取成功后仍静默回退（~450ms，无 console 错误），对照同会话 `tiny.c` → tree-sitter 本地 ✓。**upload 缺口仍在（python）**。
- 离线（SW activated + 缓存预热后断网，打开未开过的本地文件）：`cold.rs` → tree-sitter 本地（ts=15）✓，离线高亮承诺对 rust 成立；`probe_offline.py` → hljs 兜底——与 python 本地路径缺口同源，非离线/缓存问题。

### 5.4 裁决与后续

1. **BUG-06 不据此整体关闭**（spec 明文）：真实 grammar/queries 覆盖缺口仍在，另行立项，范围——
   - 客户端本地 worker 对 python/java 的 grammar 加载静默失败（资产 200 仍回退 hljs，且无错误上报——BUG-06 可观测性修复只覆盖 worker 脚本加载失败，未覆盖单 grammar 加载失败路径，需一并补上报）；
   - 服务端 compute 内嵌语言集 14 种（`server/src/compute/queries.rs:41-54`，无 java）与客户端 34 项 manifest 不对齐：java 在线走 compute 得 HTTP 400「无可用 grammar 或查询」如实回退本地，而本地路径同样不可用 → java 无任何 tree-sitter 路径。
2. 报告「主路径整链失效」主体（sample.rs 零 wasm/全兜底、vv-grammars 缓存永不创建）按环境定性收口：根因为 BUG-15 残缺 SW，两修复已落地并以 `apps/web/e2e/fix-pwa.spec.ts` 护栏。
3. `docs/deploy.md` 已按 spec 注记「升级部署后需硬刷新/清站点数据」（残缺 SW 的用户侧成因与对策）。

## 6. 阶段 4 三态降级链更新（2026-10-10）

> 第 1-5 节为 M2 报告转写，按历史口径保留不改动。阶段 4 统一懒高亮（spec
> `docs/superpowers/specs/2026-10-09-full-grammar-alignment-design.md` §5）重写了本域
> 降级链模型：按字节三态，`'hljs-block'`（状态栏「高亮: hljs 分块」）退役，
> HL-03/HL-04 现状反转。本节记录新模型语义与现役护栏位置。

### 6.1 三态降级链（`resolveStrategy`，字节阈值）

| 字节区间 | 策略 | 行为 |
| --- | --- | --- |
| ≤2MiB（`TREE_SITTER_MAX_BYTES`） | `tree-sitter` | 整文件一次解析（失败 → hljs 整文件兜底），首屏路径不变 |
| ≤200MiB（`PLAIN_MAX_BYTES`） | `lazy` | 可视区驱动 chunk 懒高亮：chunk 按 200 行对齐 + overscan/重叠 2 行裕量；来源选择 服务端 range 路由（auto 宣告门 null → 该 chunk 行级 hljs，不回落本地 wasm）→ 本地 worker chunk → 行级 hljs 兜底；chunk 级失败（超时/413/网络）只降该 chunk，切 tab 取消只逐出在-flight、不落 hljs 兜底 |
| >200MiB | `plain` | 纯文本虚拟滚动 + 提示条 |

- **HL-04 现状反转（BUG-20 修复落地）**：>20MiB 不再落纯文本——虚拟滚动 + 懒高亮
  兜底，打开后出现一次性「可视区懒高亮」提示条（轻量不阻断）；「纯文本虚拟滚动」
  提示只属于 >200MiB。
- **状态栏口径**：行级兜底显示「高亮: hljs 兜底 · 执行: 本地」；「高亮: hljs 分块」
  不再产出（`'hljs-block'` 类型值仅为状态栏兼容保留于 `CodeEngine`）。
- **缓存**：`chunkCache`/`hljsChunkCache` 双缓存，chunk 粒度逐出
  （`CHUNK_CACHE_MAX_LINES=5000`，原 hljs-block 的 5000 行等价预算）。

### 6.1.1 io-streaming 防线换代后的现役口径（2026-10-14 更新）

> io-streaming（spec `docs/superpowers/specs/2026-10-12-io-streaming-design.md`
> §4.3）为 ctx 来源（rangeCapable 本地/远端、!rangeCapable 全量切片形态）引入
> 窗口流式渲染。上表三态对 **ctx 来源**的现役口径如下；非 ctx 全量路径（直接
> 调用 `renderCode` 不带 ctx）仍按 §6.1 表：

| 字节区间（ctx 来源） | 行为 |
| --- | --- |
| ≤2MiB | 入口守卫补拉全量 → 整文件 tree-sitter（§6.1 首档同） |
| 2MiB–512MiB（`STREAM_MAX_BYTES`） | 窗口流式：首块即渲染 + **后台索引泵**逐块推进至 EOF（不滚动行数也达终值，spacer 随索引增长）+ 可视区 chunk 懒高亮；>20MiB 有一次性懒高亮提示条 |
| >512MiB | STREAM_MAX_BYTES 防线：零读停机 + 提示条（建议 hex），engine plain 终值 |

- `PLAIN_MAX_BYTES(200MiB)` 的「纯文本零着色」档对 ctx 来源**退役**（HL-04/2 已按
  此重定基：210MB 锚窗口 lazy 提示条/行数/一步到底/懒着色）；该档仅存于非 ctx
  全量路径（`resolveStrategy` 单测锁档位）。
- 行索引后台泵（BUG-201 修复，`code.ts` 后台索引泵段）：停机条件与滚动续读同款
  （`continueFailed` 读失败闩用户滚动解除、limitReached/encodingBroken/destroyed
  永久停），单飞闸 `pulling` 与滚动续读/回看重拉/搜索扫描互斥不双喂；测试开关
  `codeWindowedPumpControls`（jsonlWindowedInternals 先例）。

### 6.2 对第 2 节场景的现时语义

| 场景 | M2 口径（第 2 节） | 阶段 4 现时语义 |
| --- | --- | --- |
| HL-03（3MB） | 「hljs 分块」+ 三处零错位 | lazy chunk（tree-sitter），零错位断言沿用；「hljs 分块」文案断言退役 |
| HL-04（25MB） | 纯文本虚拟滚动、无超限提示（BUG-20 partial） | 懒高亮 + 「可视区懒高亮」提示条（BUG-20 修复，断言反转） |
| HL-09（切 tab 取消） | 1.9MB 整文件解析期取消 | 载体改 3.0MB 走 lazy chunk：cancelAll 取消只逐出在-flight、切回后 hljs- span 为 0（不落兜底） |
| HL-11（1.9MB 响应性） | 解析期 rAF 53fps | 不变（≤2MiB 仍整文件路径） |

### 6.3 现役护栏与性能锚点

- 护栏：`apps/web/e2e/b-code-highlight-degrade.spec.ts`——BUG-20 反转（>20MB .js
  载体）、HL-03（3MB chunk 零错位）、HL-09（切 tab 取消不落兜底）、PERF-LAZY
  （25MB：首屏纯文本 <1s、跳滚后 2s 内 chunk 着色、滚动期零长任务，桌面基准 only）。
- 服务端 range 协议与大文件路由契约见 `server/README.md`「高亮 range 协议」与
  `docs/e2e/compute-global-search.md` BUG-10 路由语义更新。

## 7. L6 错误码化与本域 worker 面枚举结论（2026-11-28 Task 6，M21/M40）

highlight 包（vviewer-highlight）错误结构化的枚举结论钉档——**本域零目录键新增**：

| throw / reject 位置 | 结论 | rg 消费链判据 |
| --- | --- | --- |
| `client.ts` 8 处 reject（highlight/outline 失败兜底、onerror/onmessageerror/看门狗超时三 failWorker 源、failWorker 包装、initFailed 短路 ×2） | **不进 DOM 错误面 → 英文缺省剔除，不上键**（现 `highlight request failed` / `outline request failed` / `worker error: ...` / `initialization timed out (...) - check whether ...` / `highlight worker failed: ...` / `highlight worker unavailable: ...`） | 全部消费点只有三类去向：① console（apps/web highlightClient.ts 创建期/失败上报 console.error；vscode highlight.ts 降级态 detail=技术诊断串，`apps/vscode highlight.ts:144` 先例「技术诊断串英文」）；② 渲染端 hljs 兜底（renderCode start/chunk/pump 三 catch 对普通 Error 静默降级，`computeResult.ts` 对本地失败抛普通 Error）；③ outline 消费点静默空（renderCode.ts:545）。无一路径进错误卡 detail |
| `HighlightCanceledError`（原 message「highlight 请求已取消」） | **收编保留类 + 补码** `highlight.canceled`（`HIGHLIGHT_ERROR_CODES` 唯一成员，**不上键**——catalogs 无 errors.highlight.canceled） | 取消在全部消费点被身份识别后静默丢弃：render-text renderCode/renderCodeWindowed 以 name==='HighlightCanceled' 判定 tab 切换静默；markdown-highlight-worker fence 桥 instanceof 重抛交管线静默跳块；computeRouter 折叠面经 encodeCanceled 前缀重建（协议不变）。message 永不进 DOM |
| `core-parse.ts` create 配置断言（原「需要 grammarsDir 或 grammars 选项」） | **不进 → 英文缺省**（现 `TreeSitterEngine.create requires either grammarsDir or grammars option`） | 工程配置错误（M21 启动期断言同口径）：apps/web/vscode/markdown 三条生产装配链均直传 grammars；即便触发，serveWorker init catch → console.error + 排队请求 postError → client reject → 渲染端 hljs 兜底 |
| `queries.ts:75,145` 循环继承（同步/异步 expandQuery） | **不进 → 英文缺省，worker 帧不扩**（现 `circular inheritance in query assets`） | worker 执行面 throw 被 core-parse `prepare()` catch（doPrepare 外层）吞为 console.warn + null → highlight 返回**固定串** error（`语言 X 无可用 grammar...`，属 L1 收口面）——原 message 不跨 worker 帧、不进 DOM 错误面 |

**worker.ts:39,119 错误帧裁决：维持 string 形态不扩帧**（gitWorker `code?/params?` 形态不引入）——worker 执行面经 rg 全量枚举后无「进 DOM 错误面」对象（循环继承被 prepare 边界吞并、配置断言属开发期面），扩帧无消费方；worker 帧透传的其余 message（Language.load/Query 编译第三方英文、core-parse 固定串）照旧。

连带订正：apps/vscode `highlight.ts` 降级分类器判别锚随超时串英文化由 `reason.includes('超时')` 换为 `reason.includes('timed out')`（分类行为不变——init-timeout/worker-failed 两档判定语义保持）。

## 8. WTS 运行时直链版本一致性（2026-12-14）

> 第 1-5 节为 M2 报告转写（历史口径保留不改动），第 6-7 节为后续模型与错误码化更新。
> 本节记录 2026-12-11 补测批新增的 WTS-01 场景——**默认围栏高亮运行时直链的版本段/
> 文件名段与仓库实装的 web-tree-sitter 版本是否一致**。这是 0.25 → 0.27 更名所暴露的
> 「静默降级 hljs」原型的唯一防线：直链一旦 404，引擎初始化抛错 → `createEngine` 外层
> catch 吞掉并回 null → 围栏高亮静默降级 hljs，仓内此前零校准面（既有真网锚只覆盖
> grammar / 引擎 / foreign 资产，不含运行时自身）。

### 8.1 场景

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| WTS-01 | 仓库源码在位（**不依赖构建产物、不依赖本地 grammar 资产、不启浏览器**）；真网段另需能访问 `cdn.jsdelivr.net` | ① 读 `packages/vviewer-markdown/src/highlightDefault.ts` 的 `DEFAULT_RUNTIME_DIR`（目录常量，含版本段）与 `packages/vviewer-highlight/src/core-parse.ts` 的 `RUNTIME_WASM_FILE`（文件名常量），拼出运行时直链 URL；② 读 `packages/vviewer-highlight/package.json` 的 `dependencies['web-tree-sitter']`（声明范围）与 `pnpm-lock.yaml` importers 段 `packages/vviewer-highlight → web-tree-sitter → version`（实装版本）；③ 真网请求配对直链与两个错配直链 | ① 直链可解析出「包名 / 版本段 / 文件名」三段，版本段与文件名两段非空；② 版本段与实装版本**同版本线**（major.minor 一致、实装版本落在版本段区间内、声明范围与实装版本不漂移），文件名段为更名后的 `web-tree-sitter.wasm` 且与版本线的文件名规则相符；③ 配对直链真网命中 200 且响应体是 wasm 字节（魔数 `0061736d`），两个错配直链（版本段换成不存在的版本 / 换成真实旧版本线 `0.25`）均 404 | 0.25 → 0.27 更名的静默降级原型 |

### 8.2 读法（三面同源、防自证）

三面各自独立取数，**不得互相推导**（否则断言自证、恒绿）：

| 面 | 来源 | 角色 |
| --- | --- | --- |
| 被测常量 | `packages/vviewer-markdown/src/highlightDefault.ts` 的 `DEFAULT_RUNTIME_DIR` + `packages/vviewer-highlight/src/core-parse.ts` 的 `RUNTIME_WASM_FILE`（**读源码文本，不 import 模块**——两者经 `@bhxch/vviewer-highlight` 拖起 web-tree-sitter 原生运行时，Node 侧 import 会引入构建产物依赖） | 版本段 + 文件名段 |
| 声明面 | `packages/vviewer-highlight/package.json` 的 `dependencies['web-tree-sitter']`（当前 `~0.27.2`） | 版本范围 |
| 实装面 | `pnpm-lock.yaml` importers 段 `packages/vviewer-highlight → web-tree-sitter → version`（当前 `0.27.2`；取不到时回退 packages 段 `web-tree-sitter@版本` 解析条目） | 确切版本 |

直链由两处常量拼成（**两处都要校准——只校一处即漏掉另一半的脱钩面**）：

- 目录常量 `DEFAULT_RUNTIME_DIR` = `https://cdn.jsdelivr.net/npm/web-tree-sitter@0.27/` ——版本段在「包名@」之后。
- 文件名常量 `RUNTIME_WASM_FILE` = `web-tree-sitter.wasm` ——文件名段（`Parser.init` 经 `locateFile` 于 runtimeDir 下取用该名）。

### 8.3 判定链

**本地段（纯本地、零外网、恒绿——本用例的价值主体）**

1. 防空基线：直链可解析出三段（包名 / 版本段 / 文件名），版本段与文件名两段非空、包名为 `web-tree-sitter`、版本段为版本号形态。
2. 声明面 ↔ 实装面不漂移（清单 `~0.27.2` ↔ 锁 `0.27.2`）。
3. **核心**：版本段与实装版本同版本线——major.minor 一致、实装版本落在版本段区间内（partial 版本段 `0.27` 记为 `>=0.27.0 <0.28.0`；版本段钉死 patch 时 patch 也须一致）。
4. 文件名段为更名后的新名 `web-tree-sitter.wasm`，且满足「包名 + `.wasm`」的更名后命名规则。
5. 文件名段与版本线配套：版本线 `0.25` 的运行时文件名为旧名 `tree-sitter.wasm`，`0.26+` 线为新名（真网实测：`0.25/0.25.10` 的 `web-tree-sitter.wasm` 恒 404，`0.26/0.27/0.27.2` 的 `tree-sitter.wasm` 恒 404——两套命名互不兼容且无别名）。

**真网段（可 skip，不判红）**

- 配对直链必须命中 200，且响应体带 wasm 魔数 `0061736d`（防 jsdelivr 的 200 text/html 兜底页）。
- 错配直链必须 404，两个口径：版本段换成**不存在的版本**（`0.0.0-wts01-missing`）；版本段换成**真实存在的旧版本线** `0.25`（其运行时文件名为旧名，配新名即 404——这正是 0.25 → 0.27 脱钩原型的反面）。
- 真网不可达（DNS/超时/代理拒绝）或 CDN 限流（429/503）→ **skip 并注明原因**，不得因真网抖动把整例判红；本地段不受真网影响。

### 8.4 落点与已知边界

- 落点：`apps/web/e2e/b-highlight-runtime-upgrade.spec.ts`（纯链路用例，与视口无关 → 仅 chromium project 执行，避免真网请求在双 project 重复打）。
- 已知边界一：版本段允许 partial 形态（当前 `0.27` 由 jsdelivr 解析为该版本线的最新补丁），故本地段断言「同版本线 + 实装版本落在区间内」而非「逐字节等于实装版本」；若直链改钉精确版本，断言自动收紧到 patch 相等。
- 已知边界二：真网段只验「URL 形态可达/不可达」，不验 jsdelivr 把 `0.27` 解析到的具体补丁版本（补丁间 ABI 兼容，且解析结果随发布漂移——不作断言以免假红）。

## 9. WTS 病态查询护栏的浏览器侧锚（2026-12-14）

> 本节记录 2026-12-11 补测批新增的 WTS-04 场景——**病态查询下护栏生效时，渲染面要么
> 整体转失败走 hljs 兜底、要么交付完整高亮，绝不出现「部分行有 ts-* 覆盖、部分行是纯
> 文本」的半截高亮**。此前该不变量只有引擎侧单测（`packages/vviewer-highlight/test/runtime.test.ts`
> 的「取消态显式转失败」用例）守着，**浏览器侧零锚**：护栏被上游改动
> 静默失效时，单测会红、而产品面（渲染出的半截高亮）无人报警。

### 9.1 场景

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| WTS-04 | 本地 grammar 资产在场（CI/e2e 前置 `pnpm gen:grammars`）；同源 `/queries/typescript/highlights.scm` 经 `page.route` 喂病态查询（`serviceWorkers: 'block'`——PWA SW 对查询资产注册 CacheFirst，`page.route` 拦不到经 SW 的请求） | ① **基线**：注入病态载体源码（16 行 × 500 条 `const vv = 1;` + 块注释 = 16000 个根级兄弟节点），以**真实** typescript 查询打开 → 渲染面产出 `ts-*` span、状态栏「高亮: tree-sitter」、探针 `ok=true`；② 换页（查询资产按语言缓存在引擎侧，同会话内换查询不生效）后以**病态**主高亮查询打开同一文件 → 读渲染面 `ts-*` / `hljs-*` span 计数、`.vv-code-line` 的行覆盖数、探针 `ok` 标志与状态栏文案 | ① **防空**：基线 `ts-*` 计数 > 0、每一行都被 `ts-*` 覆盖（证明渲染面与探针读法有效）；② **核心**：病态查询后渲染面满足「`ts-*` 覆盖计数 == 0 **且** `hljs-*` 兜底产物在场」**或**「每一行都被 `ts-*` 覆盖 **且** `ts-*` 计数达到完整捕获数（语句数）」——**既非零覆盖、也非全覆盖 → 红**；③ **护栏旁证**：探针 `ok` 标志与状态栏文案同向（兜底态 `ok=false`、tree-sitter 态 `ok=true`）；④ 病态查询确证：`page.route` 命中数 ≥ 1（mock 未生效则本例退化为恒绿）、per-language 准备失败 warn 为零（查询编译失败会静默整语言降级 hljs——那验的不是护栏语义） | 护栏静默失效 → 半截高亮静默交付 |

### 9.2 护栏机制与取消语义（读法）

- 护栏与「部分结果转失败」的实现出处：`packages/vviewer-highlight/src/core-parse.ts` 的
  `queryBudgetGuard` → `cancelled` 判定 → 返回 `ok:false`（文案含 `partial result
  discarded for hljs fallback`）。预算 `queryBudget(text)` = `min(3s, max(50ms, 文本长度
  × 20μs))`——本例载体 175999 字符 → 预算封顶 3s。
- **取消语义（0.27.2 与 0.25.10 两版实测一致）**：中止时**返回已收集的部分结果**，不是
  空数组——故「区间是否为空」判不出超时；半截结果必须**显式转失败**，否则调用方拿到
  `ok:true` + 部分区间 → 渲染面静默少高亮且不走 hljs 兜底。
- 病态查询形态**据实构造**（不臆造）：沿用上游单测同款形态——根级双兄弟、无锚点，
  触发 O(n²) 兄弟配对扫描：
  ```
  (identifier) @variable
  (
    (comment) @comment
    [
      (string (string_fragment) @string)
      (template_string (string_fragment) @string)
    ]
  )
  ```
  该形态在真实 helix 查询里本就存在（`ecma/injections.scm` 的 graphql pattern）。本用例
  把它搬到**主高亮查询**面——只有主查询面转失败才会走整文件 hljs 兜底；注入面转失败
  只丢注入（`collectInjections` 的 cancelled 分支），不落兜底。
- 浏览器侧可观测面：`window.__vvLastHighlightOk` / `__vvLastHighlightLang`
  （`apps/web/src/lib/highlightClient.ts` 的 `withDebug` 写入，E2E 性能断言同款读法）；
  状态栏「高亮: tree-sitter」/「高亮: hljs 兜底」；渲染面 `.vv-code-pre` 下的 `ts-*` /
  `hljs-*` span 与 `.vv-code-line` 的行覆盖。

### 9.3 判定链

1. **基线（防空）**：真实查询下 `ts-*` 计数 > 0、每一行都被 `ts-*` 覆盖、探针
   `ok=true`、状态栏「高亮: tree-sitter」——确立「覆盖行数」这一判据的来源。
2. **核心（写成「既非零覆盖、也非全覆盖 → 红」）**：病态查询后渲染面满足
   - 分支一（整文件转失败走 hljs 兜底）：`ts-*` 计数 == 0 **且** `hljs-*` 计数 > 0；
   - 分支二（交付完整高亮）：每一行都被 `ts-*` 覆盖 **且** `ts-*` 计数 ≥ 完整捕获数
     （病态查询只捕获 identifier → 捕获数 == 语句数）。
   - **分支一的 `hljs-* > 0` 不可省**：`ts-* == 0` 且 `hljs-* == 0` 是「`ok:true` + 空
     区间」的静默无高亮态——那同样是缺陷，不得被「`ts-* == 0`」当成兜底放过。
3. **护栏旁证**：探针 `ok` 标志与状态栏文案同向（兜底态 `ok=false`、tree-sitter 态
   `ok=true`）。
4. **场景确证**：病态查询的 `page.route` 命中数 ≥ 1（mock 未生效 → 本例退化为「真实
   查询的完整高亮」恒绿）；per-language 准备失败 warn 为零（查询编译失败会静默整语言
   降级 hljs——那验的不是护栏语义）。

### 9.4 落点与已知边界

- 落点：`apps/web/e2e/b-highlight-runtime-upgrade.spec.ts`（与 WTS-01 同 spec，独立的
  describe 块「病态查询护栏（半截高亮不得当成功交付）」）。**双 project 均跑**（与视口
  相关的渲染面断言，mobile 侧同样成立）。
- **载体形态取法**：行数刻意取少（16 行）、行宽刻意取长（每行 500 条语句）——全文行数
  都在 DOM 内（虚拟滚动下文件小于视口高度），「行覆盖数」才是「半截高亮」的可观测量；
  每行 500 条语句则让病态扫描的成本面（根级兄弟节点 16000 个）足够大。
- **实测证据（Node 侧同款 wasm + 同款查询复刻护栏，非浏览器）**：同一载体上护栏在
  3.0s 触发取消（`progressCallback` 调用 55824 次），**部分结果 2860/8000 条**——覆盖
  到第 6 行（共 16 行）→ 即「覆盖行 6 < 总行 16」的半截形态；**无护栏**时同一查询耗时
  16.4s、产出完整 8000 条（余量 ≈5.5 倍，护栏必然先触发）。
- **已知边界一（触发的不确定性）**：护栏预算是**墙钟**（`queryBudget`），病态耗时随机器
  速度浮动——快机器上可能护栏未触发、引擎交付**完整**结果。故断言取「二选一都算通过」
  形态：**半截高亮才是缺陷**，完整交付与整文件兜底都合法。副作用：机器快到护栏完全不
  触发时，本例退化为「完整交付」分支（仍绿，但不再验「转失败」那一支）。
- **已知边界二（分支二的门限）**：`ts-*` 计数 ≥ 完整捕获数依赖「病态查询只捕获
  identifier」这一形态；若将来往病态查询里加别的捕获，门限须同步调整（否则门限恒松，
  断言失去判别力）。

## 10. 真实源码 tree-sitter 冒烟与真实 CDN 语法包（TSS-01~05，2026-12-21 真实资源补强批）

脚本：`apps/web/e2e/b-real-tree-sitter.spec.ts`（`test.use({ serviceWorkers: 'block' })`、仅 chromium project、离线 `realReachable` skip、资源 404/布局漂移断言红灯；真实源码/语法包字节全部 Node 侧 `realResources` 运行期抓取 + `routeRealPrefix` 下发，**不提交任何二进制/源码夹具**——完整场景/URL 表见 `real-resources.md` §4/§5）。

本域把「本地 tree-sitter 主路径」的多语言矩阵从既有少数语言锚（HL-01/10、m2、TSS 前）扩到真实开源语料，并补真实 CDN 语法包与 runtime wasm 字节对拍。**覆盖边界**：

- CI 11 语盘面（javascript/typescript/bash/html/css/json/python/rust/java/yaml/ocaml）取除 yaml 外 10 语（yaml 按 BUG-37 CI 敏感 fixme 先例排除，不在矩阵硬断）；本地全量 296 语盘面下 TSS-03 跑 go/c/cpp。
- html 的 tree-sitter 断言经状态栏「打开方式」显式切「代码/文本」渲染器执行（默认 HTML 预览渲染器不暴露 code 引擎/元数据，属既有产品语义，不改产品）。
- TSS-04 用真实已发布 npm `@bhxch/vviewer-grammars-full-p3` 子包（SW block 下），验证真实 CDN 层 manifest/java.wasm 字节端到端；**不**验证 SW 运行时缓存路由归属（SWR-ROUTE-* 域）。

| 编号 | 前置/步骤 | 期望 |
| --- | --- | --- |
| TSS-01 | 真实源码矩阵 A（rust/typescript/python/java/javascript，pinned raw.githubusercontent.com tag URL；每语言 1 文件）经 File + webkitRelativePath 注入打开 | 逐语言：首行 gutter=1 且正文与源首行逐字符一致；`span[class^="ts-"]` 可见；状态栏 `高亮: tree-sitter`（不含 `高亮: hljs 兜底`）、`语言: <lang>`、`行: <源行数>`；`hljs-*` = 0；`.vv-code-line` > 0；零错误卡 |
| TSS-02 | 真实源码矩阵 B（bash/html/css/json/ocaml；html 先经「打开方式」切代码渲染器） | 同 TSS-01 断言集 |
| TSS-03 | 真实源码 go/c/cpp；先 `page.request.get('/grammars/manifest.json')` 读取同源 manifest | 无 `go` 条目（CI 11 语集）→ 整例 skip；有则按 manifest 存在条目过滤逐个断言同 TSS-01（本地 296 语盘面覆盖 go/c/cpp） |
| TSS-04 | 预检 `https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p3/grammars/manifest.json`（`grammars.java.file === 'java.wasm'`）与 `java.wasm`（魔数 `0061736d`）；同源 manifest 删 `java` 后经 4173 端口谓词 route 下发；设置 custom grammar CDN 指 p3 前缀；打开真实 Java 源码 | route hits 含真实 p3 manifest 与 `java.wasm`；tree-sitter 生效（`ts-*` > 0、`hljs-*` = 0、状态栏 tree-sitter）；零错误卡 |
| TSS-05 | 源码正则读 `DEFAULT_RUNTIME_DIR`（`@0.27/`）与 `RUNTIME_WASM_FILE`（`web-tree-sitter.wasm`）；默认直链真实抓取；pnpm-lock 解析 `packages/vviewer-highlight → web-tree-sitter` 实装精确版本 `0.27.3`；抓 `web-tree-sitter@0.27.3/web-tree-sitter.wasm`；读仓内 runtime wasm（候选 `apps/web/static` → `.svelte-kit/output/client` → `apps/web/build`） | 默认直链 200 + wasm 魔数；精确版本上游字节 sha256 与仓内 runtime wasm 相同（`b64cf74c14a04c90fd4fc8a343632fd25a29ef9d91ae0ada0fe3eaf80cdcd658`）；锁文件版本须完整语义化版本（精确对拍避免上游补丁漂移假红） |

**与 WTS-01/04 的分工**：WTS-01 只断默认 URL/版本段/文件名契约（真网软锚）；TSS-05 补「默认直链真字节 + 锁文件精确版本字节 sha 对拍」；WTS-04 是病态查询护栏（§9），TSS 域不做重复断言。

## 11. 换行 × tree-sitter 组合（HL-12，2026-12-23 残余收口批 C-A7 补锚）

> 本节记录 2026-12-23 残余收口批新增的 HL-12 场景——coverage-matrix C-A7 残余
> 「tree-sitter DOM × 换行组合仍留白」的补锚（字号/行高/行映射 FNT-26 已锚换行关
> 形态、COMBO-01 锚主题×字体×tree-sitter，换行**开**形态下 tree-sitter 高亮与行
> 几何此前零 e2e）。落点 `apps/web/e2e/b-code-highlight-degrade.spec.ts`（本地
> 注入通道，__vvOpenDirImpl；javascript 载体在 CI 11 语集与本地全量均在清单）。

产品链路锚：ViewerPane 状态栏「换行」开关（`.vv-status-wrap`，`aria-pressed`，
Alt+Z 同链）落 `settings.codeWordWrap` → 存活实例 `setWordWrap` 原地切换
（`packages/vviewer-render-text/src/code/renderCode.ts:682`：`.vv-code-wrap` 类 +
滚动器按可变行高重装配；`code/wrap.ts` `measureWrapColumns` 量列宽、
`wrappedRowHeight` 折行行高估算、渲染后实测修正；css `app.css:146` 行
`white-space: pre-wrap` + `overflow-wrap: anywhere`）。

| 编号 | 前置条件 | 步骤 | 期望 |
| --- | --- | --- | --- |
| HL-12 | 本地注入 wrap-ts.js（3 短行 + 1 条 ~500 字符长行 + 收尾行；javascript 在 CI 11 语集内）；默认视口 | ① 打开文件等 tree-sitter 在场；② 读换行关基线：短行（data-line=0）与长行（data-line=3）行盒等高、开关 `aria-pressed=false`；③ 点状态栏「换行」开；④ 读长行行盒与容器横向溢出；⑤ 读行内 ts-* 与 gutter；⑥ 点开关关；⑦ 读长行行盒与 wrap 类退场 | ① 状态栏「高亮: tree-sitter」+ ts- span 在场（组合前提：被折的行是 tree-sitter 产物）；② 等高（单视觉行）；③ `aria-pressed=true`；④ 长行行高 > 短行（折多视觉行）、`.vv-code-wrap` 类在位、`scrollWidth ≤ clientWidth`（无横向溢出）；⑤ 折行形态下 ts- 仍重建在场、gutter 序号 = 逻辑行（data-line=3 → gutter '4'，行号映射不受折行影响）；⑥ `aria-pressed=false`；⑦ 长行行盒还原等高、wrap 类退场、ts- 仍在、零错误卡 |

与既有锚的分工：FNT-26（b-real-fonts）锚「真实字体 × 字号 16 × 行高 24 × `j` 步长
× 行映射」但换行全程关；HL-12 只锚「换行开关 × tree-sitter」的行几何折叠/还原与
高亮/行号不回退，不锚字体与字号数值。
