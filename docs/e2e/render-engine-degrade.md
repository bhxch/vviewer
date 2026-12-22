# 代码高亮引擎降级两态与 compute 路由四短路分支 — e2e 场景

> 来源：spec E（`docs/superpowers/specs/2026-11-12-code-renderer-engine-fixes-design.md` §4 ①②③④⑤ 的降级两态面）+ M6 compute 路由面（`packages/vviewer-core/src/compute/router.ts` 裁决语义）。既有 `b-code-engine-recovery.spec.ts` 只锚 **hljs 一态**（ENG-N1/N2/R1/R3），本域补 **no-grammar-remote 一态**与 **compute 路由四条独立短路分支**。
> 编号段：`ENG-RM-`（远程兜住）/ `ENG-RF-`（失败两态）/ `ENG-MP-`（MetaPanel 排序）/ `ENG-PC-`（策略门）/ `ENG-AD-`（宣告集合门）/ `ENG-AL-`（清单别名命中）/ `ENG-SP-`（来源无服务端 path）/ `ENG-CP-`（服务端无 compute 能力）/ `ENG-INJ-`（真实注入嵌入高亮，2026-12-23 C-B6 补锚）——与既有 ENG-N1/N2/R1/R3 不冲突（`rg "test\('ENG-" apps/web/e2e/` 核对）。
> 现状脚本：`apps/web/e2e/b-render-engine-degrade.spec.ts`（12 个 test ↔ 12 个场景编号，一一对应）。ENG-RM-02 为本轮（`docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §9.1 + 计划 Task 26）新增；ENG-INJ-01/02 为 2026-12-23 残余收口批（C-B6 真实嵌入高亮）新增。

## 1. 目的与来源

代码高亮链有两条彼此独立的判定面，本域把两者一并钉住：

- **降级两态（渲染面）**：本地 grammar 清单未命中该语言时，渲染结果取决于远程 compute 是否兜住——
  - 远程兜住 → 引擎面仍记 tree-sitter，状态栏出 **no-grammar-remote** 注记（「语言 {lang} 本地无 grammar，已用远程 tree-sitter」），**降级非失败**（不进错误卡）；
  - 远程亦无 → hljs 整文件兜底，状态栏出 **no-grammar-hljs** 注记（「语言 {lang} 无 tree-sitter grammar（当前资源清单），已用 hljs 兜底」），**降级非失败**；
  - 显式 remote 策略下远程真失败 → **不是降级**：抛 `RemoteComputeError` → 错误卡如实展示服务端错误信息，不静默降级 hljs、无任何注记。
  - 判定锚：`packages/vviewer-render-text/src/code/renderCode.ts:523`（`!hasLocal && computeWhere==='remote'`）、`:551-560`（`RemoteComputeError` → `showErrorCard` + `engine='plain'` + `computeWhere=null`）、`:566`（`!hasLocal` → no-grammar-hljs → hljs 兜底）；错误身份收敛 `apps/web/src/lib/computeResult.ts:21`。
- **compute 路由四短路分支（裁决面）**：`decideComputeRoute`（`packages/vviewer-core/src/compute/router.ts:82-93`）按 **policy × 能力 × 语言宣告 × 来源 path** 四道门裁决本地/远程。四道门各自独立短路，任一门命中即恒本地、零远程请求：
  1. **策略门**：`policy === 'local'` → 恒本地（`:88`）；
  2. **能力门**：`!hasCompute`（服务端 health 未宣告 `'compute'`）→ 恒本地（`:89`，**先于** `:90` 的 `policy === 'remote'` 分支，故显式 remote 亦回落本地）；
  3. **宣告集合门**（调用侧 `apps/web/src/lib/highlightClient.ts:319-322` + `router.ts:29-31`）：auto 策略下语言不在服务端 `computeLanguages` 集合内 → 不装配 remoteFn → 恒本地（避免白发 400 再回退）；
  4. **来源 path 门**：来源非服务器文件（本地注入）→ `computeSrc` 恒 undefined（`packages/vviewer-render-text/src/code/index.ts:83-84`）→ `remoteAttempted` 恒 false → 恒本地。

另钉一条**清单别名命中**面（`ENG-AL-01`）：lang 串取别名本身（`'sh'`）时，`grammarTableHas` 走条目 `aliases` 分支命中 `bash` → 本地 tree-sitter 用 bash 的 wasm 生效，且**不算清单外**（不出 no-grammar-hljs 注记）。

再钉一条**>2MB 远程懒 chunk 路由**面（`ENG-RM-02`）：文件超过 `TREE_SITTER_MAX_BYTES`（2MiB）后走**窗口流式**路径（`lazy` 策略：可视区 chunk 懒高亮），此时高亮的请求/应答语义与 ≤2MB 的整文件路径**不同构**——文件读按 `Range` 切片、compute 高亮按 `body.range` 请求并以响应体 `baseLine` 表达区间基准。本域把这两套语义一并钉住（详见 §3.5）。

## 2. 场景清单

公共环境：default 套件（`apps/web/playwright.config.ts`：vite preview :4173，chromium + mobile 双 project，CI workers=1，retries=1）。远程来源由**域内自建 mini 假服务器**供给（端点集仿 `apps/web/e2e/fake-file-server.ts`，另补 compute 端点 / `computeLanguages` 宣告 / `X-VV-Lang` 响应头与 `Access-Control-Expose-Headers` / OPTIONS 预检分支）——既有 `fake-file-server.ts` 无 compute 端点、无 computeLanguages 宣告、无 X-VV-* 头暴露面，故本域在 spec 文件内自建（不改动既有 fixture）；`serverHarness.ts` 走真二进制需 cargo 产物，本域不 spawn。本地来源经 `__vvOpenDirImpl` 注入（`helpers.ts` 的 `openDirText`）。语言选型以 **CI e2e 口径**为准（`.github/workflows/ci.yml:190` 同源清单只含 11 语言：javascript/typescript/bash/html/css/json/python/rust/java/yaml/ocaml；本地开发树是 34 条全量）——所选语言两口径同真，且**全篇不做依赖清单语言总数的断言**。

| 编号 | 前置条件 | 步骤 | 期望 | 关联源码锚 |
| --- | --- | --- | --- | --- |
| ENG-RM-01 | mini 假服务器：`health → {capabilities:['file-server','compute'], computeLanguages:['sql']}`、`compute/highlight → 200 {intervals:[[0,6,0]],captures:['keyword']}`；已连接；策略 auto（默认） | ① 打开 `query.py` 等 `ts-*` 出现（清单已就位）；② 打开 `query.sql` | 状态栏同时含「高亮: tree-sitter」「执行: 远程」；`.vv-status-engine-note` 文本**恰为**「语言 sql 本地无 grammar，已用远程 tree-sitter」；`.vv-code-pre` 内有 `span[class^='ts-']`（远程区间产物）且无 `span[class^='hljs-']`；无 `.vv-error-card`；服务端 `/api/compute/highlight` 计数**恰 1** 且 body `lang==='sql'`、`path==='query.sql'` | `renderCode.ts:523`；`highlightClient.ts:319-322`/`:328-338`/`:380-382`；`ViewerPane.svelte:85-89,716-717,747-752`；文案 `zh-CN/viewer.ts:64` |
| ENG-RM-02 | mini 假服务器：`health` 同 ENG-RM-01；`/api/file` 支持 `Range: bytes=s-e` → 206 + `Content-Range` + `Accept-Ranges` + `Content-Length`；`compute/highlight` 收 `body.range{startLine,lineCount}` → 回 `{intervals:[[0,6,0]],captures:['keyword'],baseLine:range.startLine}`；服务端备 `big.sql`（40 000 行 × 64B = 2 560 000B > 2MiB） | ① 打开 `query.py` 预热清单；② 打开 `big.sql`（>2MB → 窗口流式 lazy 路径）；③ 等状态栏「行: 40000」（索引推进到 EOF，滚动高度定档）；④ 滚到第 200 行（`scrollTop = 200×20px`，行高 20px = `codeSize 13 → round(13×1.5)`） | 服务端 compute 请求的 `range.startLine` **出现 >0 的值**（`200`）→ 确证走懒 chunk 而非整文件通道；**每个**响应的 `baseLine` **恒等于**对应请求的 `range.startLine`；`.vv-code-line[data-line="200"]` 内的 `span[class^='ts-']` 文本**恰为** `SELECT`（该 chunk 首行的行首词）；整页 `span[class^='hljs-']` 计数 **0**（**未回落行级 hljs 兜底**）；状态栏含「执行: 远程」；`.vv-status-engine-note` 文本**恰为**「语言 sql 本地无 grammar，已用远程 tree-sitter」；无 `.vv-error-card`；文件读通道**确有 Range 请求（206 窗）**且**采集内无 200 全量读**（`big.sql` 每次读都是 206 窗——无 Range 的 200 全量分支同样入采集，故该断言是真判据而非恒真） | `code/index.ts:102-105`；`strategy.ts:89/109-113`；`renderCodeWindowed.ts:437-499`（`:450` 携 `{startLine,lineCount}`、`:475` baseLine 不符即落 hljs 兜底、`:480-493` 区间合并 + 注记）；`highlightRouter.ts:114-146`；`lines.ts:185-195`；`remote.ts:377-397`（Range 透传）；`dispatcher.ts:592-619` |
| ENG-RF-01 | 同装置但 `compute/highlight → 500`；策略切 `remote` | ① 打开 `query.py` 预热清单；② 切 remote；③ 打开 `query.sql` | `.vv-error-card` 可见且 `.vv-error-detail` 含服务端错误（HTTP 500）；`.vv-code-pre` 内无 `span[class^='hljs-']`（显式 remote 失败**不静默降级** hljs）；无 `.vv-status-engine-note`（真失败非降级）；状态栏**不含**「执行: 远程」（失败后 computeWhere 归 null） | `computeResult.ts:21`；`renderCode.ts:551-560`；`router.ts:99-113`；`highlightClient.ts:265-287` |
| ENG-RF-02 | 同装置（500）策略 auto | ① 打开 `query.py` 预热清单；② 打开 `query.sql` | 状态栏含「高亮: hljs」；`.vv-status-engine-note` 文本**恰为**「语言 sql 无 tree-sitter grammar（当前资源清单），已用 hljs 兜底」；`.vv-code-pre` 内有 `span[class^='hljs-']` 且无 `span[class^='ts-']`；无 `.vv-error-card`；服务端 compute 计数**恰 1**（auto 只试一次远程，不重试） | `router.ts:103-110`；`highlightClient.ts:328-338`；`renderCode.ts:566`/`:259-283`；文案 `zh-CN/viewer.ts:65` |
| ENG-MP-01 | 本地注入 `warm.py`（清单内）与 `doc.md`（3 标题 → 右栏目录数据非空）；无服务器连接 | ① 打开 `warm.py` 等 `ts-*` 出现（清单已就位）；② 打开 `doc.md`；③ 右栏点「目录」再点「属性」强制 MetaPanel 重新创建；④ 页内读 `#vv-lang-datalist option` 的 value 序列 + `fetch('/grammars/manifest.json')` 取分组基准 | datalist 序列中**清单内语言构成前缀**（分组语义 `[..grammarFirst,..rest]`，`seq` 恰等于「清单内子序列 ++ 清单外子序列」）；清单内/清单外两侧均非空；反向判据成立：`rust`（清单内）在 `haskell`（清单外）之前（未实现分组时 haskell 会先于 rust） | `MetaPanel.svelte:99-108`/`:277`；`highlightClient.ts:88-90`；`grammarLayers.ts:40-48` |
| ENG-PC-01 | mini 假服务器：health 宣告 `capabilities:['file-server','compute']` + `computeLanguages` 含 `python`；策略 `local` | ① 连接；② 切 local；③ 打开 `query.py` | 服务端 compute 计数**恰 0**（显式本地策略下零远程请求）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；`.vv-code-pre` 内有 `span[class^='ts-']`；无 `.vv-status-engine-note`（本地命中，非降级） | `router.ts:82-93`（`:88` policy==='local'）；`highlightClient.ts:319-322`（`:320` policy!=='local'）；文案 `zh-CN/viewer.ts:46`/`:69` |
| ENG-AD-01 | mini 假服务器：health 宣告 `computeLanguages:['sql']`（**不含** python）；策略 auto（默认） | ① 连接；② 打开 `query.py` | 服务端 compute 计数**恰 0**（未宣告语言不发远程请求，零 400 往返）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；`.vv-code-pre` 内有 `span[class^='ts-']`；无 `.vv-status-engine-note` | `highlightClient.ts:319-322`（`remoteLanguageAdvertised` 依赖宣告集合）+ `router.ts:29-31`；`server/core/src/health.rs:16-17` |
| ENG-AL-01 | mini 假服务器：health 宣告 compute 能力；`/api/file` 对 `run.sh` 响应带 `X-VV-Lang: sh`（并 `Access-Control-Expose-Headers: x-vv-lang, x-vv-encoding`）；策略 auto（默认） | ① 打开 `query.py` 预热清单；② 打开 `run.sh` | `window.__vvLastHighlightOk===true` 且 `window.__vvLastHighlightLang==='sh'`（lang 串为别名本身 → `grammarTableHas` 走 aliases 分支命中 bash）；`.vv-code-pre` 内有 `span[class^='ts-']` 且无 `span[class^='hljs-']`；无 `.vv-status-engine-note`（别名命中不算清单外）；服务端 compute 计数**恰 0** | `grammarLayers.ts:40-48`（`:45` aliases 分支）；`highlightClient.ts:380-382`；lang 串来源链 `remote.ts:388` → `code/index.ts:87` → `renderCode.ts:87`；worker 侧别名解析 `packages/vviewer-highlight/src/core-parse.ts:541-546`/`:383-386` |
| ENG-SP-01 | mini 假服务器已连接且宣告 compute 能力；本地注入两个文件（`spa.py`/`spb.py`，非服务器来源） | ① 打开 `spa.py`（auto）；② 切 `remote`；③ 打开 `spb.py` | 两策略下服务端 compute 计数**均为 0**（来源非服务器文件 → `computeSrc` 恒 undefined → 裁决恒本地）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；无 `.vv-status-engine-note` | `code/index.ts:83-84`；`router.ts:87-92`（`:88`/`:91`）；`highlightClient.ts:319-322`（`!!src` 为 false → remoteFn 不装配） |
| ENG-CP-01 | mini 假服务器：health → `{capabilities:['file-server']}`（**无** `'compute'`）、不宣告 computeLanguages；已连接 | ① 打开 `query.py`（auto）；② 切 `remote`；③ 打开 `query2.py` | 两策略下服务端 compute 计数**均为 0**（能力门先于显式 remote 分支：显式 remote 在无 compute 能力时也回落本地，状态栏「执行: 本地」）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；无 `.vv-status-engine-note` | `router.ts:89`（位于 `:90` 的 `policy==='remote'` 分支**之前**）；`highlightClient.ts:250`（`hasCompute: () => loadCapabilities().includes('compute')`）；`serverConnect.svelte.ts:147`（连接时 health 落缓存） |
| ENG-INJ-01（C-B6 补锚，2026-12-23 残余收口批） | 本地注入 `inj-embed.html`（`<style>` 内 css 两声明 + `<script>` 内 javascript 函数；html/css/javascript 在 CI 11 语集内）；无服务器连接 | ① 打开文件（html 默认 HTML 预览渲染器）；② 经状态栏「打开方式」切「代码/文本」渲染器；③ 读状态栏与内嵌区域捕获类 | `inj-embed.html` 走本地 tree-sitter：状态栏「高亮: tree-sitter」「语言: html」；**内嵌 js 面**：`function greet` 行内出现 `span[class*='ts-keyword']`（@keyword.function 来自 javascript 子语法——html 基础查询不产该捕获，类名即注入归属判据）；**内嵌 css 面**：`color: crimson` 行内出现 `span[class*='ts-tag']`（选择器 @tag——css 子语法）与 `span[class*='ts-constant']`（值 @constant）；属性名捕获页内探针实证呈 `ts-variable`（css 查询 `:36` 条件 @variable 模式覆盖 `:33` 的 @variable.other.member，断言面取 tag/constant 两个稳定捕获）；全篇 `span[class^='hljs-']` 计数 0、无 `.vv-error-card` | `core-parse.ts:350-351`（injection 递归）/`:417-446`（collectInjections + `#set! injection.language`）；`build/queries/html/injections.scm`（script_element→javascript、style_element→css）；`theme.ts:26-40`（capture→`ts-<capture>` 类名） |
| ENG-INJ-02（C-B6 补锚，2026-12-23 残余收口批） | 同源 manifest 含 `markdown` 条目（**CI 11 语集不含 → `test.skip` 整例跳过**，本地全量 296 语在跑——TSS-03 同款门控）；本地注入 `inj-fence.md`（ATX 标题 + javascript 围栏）；无服务器连接 | ① 读 manifest 判门；② 打开文件（md 默认 markdown 渲染视图）；③ 切「代码/文本」渲染器走 tree-sitter；④ 读围栏行与标题行捕获类 | `inj-fence.md` 走本地 tree-sitter：状态栏「高亮: tree-sitter」「语言: markdown」；**围栏内容面**：`function fenceGreet` 行内出现 `span[class*='ts-keyword']`（injection.language 信息串装配 javascript 子语法——markdown 主语法查询不产该捕获）；**围栏外面**：ATX 标题行仍有 markdown 主语法 `ts-*` 捕获（注入只替换围栏区域，主语法着色不受影响）；`hljs-*` 计数 0、无错误卡 | `build/queries/markdown/injections.scm`（info_string @injection.language）；`core-parse.ts:536-546`（`#set!`/捕获名解析子语言 + 别名表归并）；其余同 ENG-INJ-01 |

## 3. 验收行为

### 3.1 两态闭环（ENG-RM-01 / ENG-RF-01 / ENG-RF-02）

- **两态是「有/无 grammar × 远程兜不兜住」的二维判定，不是三态降级链**：清单未命中 + 远程兜住 → no-grammar-remote；清单未命中 + 远程亦无 → no-grammar-hljs；显式 remote 真失败 → **错误卡**（既不是两态之一，也不是 hljs 兜底）。
- **注记是「降级」而非「失败」的唯一可观测面**：两态场景都要求 `.vv-error-card` 计数 0——若实现把降级落进错误卡，本域断言即红。
- **ENG-RF-01 的组合判据**：显式 remote 失败时 `showErrorCard` 走 `target.replaceChildren(card)`（`packages/vviewer-core/src/dispatch/errorRenderer.ts:41-52`），`.vv-code-pre` 整个被换掉。故「错误卡在场」与「无 hljs span」必须**同时**断言：静默降级实现下前者缺、后者在；如实报错实现下前者在场、后者缺——单断言任一都可能被另一实现蒙混过关。
- **ENG-RF-02 的「恰 1 次」**：auto 远程失败后由 router 回退本地（`router.ts:103-110`），本地侧被清单门拦（`highlightClient.ts:328-338` 跳过 doomed worker 往返）→ 折叠为 hljs 兜底，**不重试**远程。

### 3.2 四条短路分支的独立性（ENG-PC-01 / ENG-AD-01 / ENG-SP-01 / ENG-CP-01）

四道门各自成为**唯一**短路源时，任一门失效都会让对应场景的「服务端 compute 计数恰 0」翻红：

| 场景 | 唯一起作用的门 | 该门失效后的可观测后果 |
| --- | --- | --- |
| ENG-PC-01 | 策略门（`router.ts:88` + `highlightClient.ts:320`） | python 已被服务端宣告 → remoteFn 装配 → 远程端点被调用 → 计数 > 0，红 |
| ENG-AD-01 | 宣告集合门（`highlightClient.ts:321` + `router.ts:29-31`） | python 被宣告 → remoteFn 装配 + `hasServerPath` 为真 → 远程端点被调用 → 计数 > 0，红 |
| ENG-SP-01 | 来源 path 门（`code/index.ts:83-84` → `!!src` 为 false） | 本地文件被赋予服务端 path → remoteFn 装配 → 远程端点被调用 → 计数 > 0，红 |
| ENG-CP-01 | 能力门（`router.ts:89`，先于 `:90` 的显式 remote 分支） | hasCompute 变真 → 显式 remote 下裁决翻到 remote → 远程端点被调用 → 计数 > 0，红 |

**ENG-PC-01 的设备微调（相对场景表 setup 行）**：宣告集合取 `['sql','python']`（含 python）而非仅 `['sql']`。理由：若 python 未被宣告，则**宣告集合门同时短路**，本条与 ENG-AD-01 不可区分——策略门失效亦零请求，断言退化为恒真。增列 python 后，本条只由策略门短路，四门各自独立可辨。场景表「期望」列逐条未变（计数 0 / 「高亮: tree-sitter」/「执行: 本地」/ ts-* / 无注记）。

### 3.3 ENG-AL-01 为什么必须由响应头驱动

`run.sh` 若不注入 `X-VV-Lang`，扩展名 `.sh` 经 `packages/vviewer-highlight/src/langdetect.ts:34`（`entry.grammar ?? name`；实查 `packages/vviewer-highlight/assets/languages.json`：bash 条目 `grammar='bash'`、`fileTypes` 首项含 `'sh'`）会映射为 lang 串 **`'bash'`** → 命中的是清单**键**分支，与 ENG-PC-01/ENG-AD-01 重复，别名分支零触达。本域因此让假服务器对 `/api/file` 响应带 `X-VV-Lang: sh`，经 `packages/vviewer-core/src/tree/remote.ts:388` → `remoteMeta.lang` → `packages/vviewer-render-text/src/code/index.ts:87`（meta.lang 优先）→ `packages/vviewer-render-text/src/code/renderCode.ts:87`（opts.lang 优先）把 lang 串钉成别名本身 `'sh'`，才真正走 `grammarLayers.ts:45` 的 aliases 分支。假服务器同时必须发 `Access-Control-Expose-Headers: x-vv-lang, x-vv-encoding`（照真实服务端 `server/src/lib.rs:164-182` 的 `expose_headers`，`:178-180`）——非 Expose 头在 CORS 下浏览器读不到，`res.headers.get('x-vv-lang')` 恒 null，lang 串会退回扩展名推断。

ENG-AL-01 的「清单预热」不可省：清单未就绪时 `grammarTableHas` fail-open 恒 true → 清单门零触达 → 即使别名分支缺失，本地调用仍会下发到 worker（worker 侧 `core-parse.ts` 自带别名表）→ ts-* 照样出现，断言失去判别力。预热（先开 `query.py` 等 `ts-*` 出现）后，`hasGrammar('sh')` 真取合并清单，别名分支缺失即本地侧被清单门拦 → hljs 兜底 + no-grammar-hljs 注记 → 断言红。

### 3.4 装置与口径备注

- **策略默认即 auto**（`apps/web/src/lib/stores/settings.ts:168` `DEFAULTS.computePolicy='auto'`）。auto 场景**不切策略**：设置中心的 `setComputePolicy` 对同值 select 会因草稿未脏而使「应用」钮保持 disabled（`SettingsCenter.svelte:130` `canApply = dirty`，`:370` 按钮 disabled），`applySettings` 的点击必超时。local/remote 面才是真实变更（草稿脏 → 应用可点）。
- **策略切换对已打开文件不回溯**（`loadSettings().computePolicy` 是调用期读取，非响应式；设置变更不触发 `rev++` 重渲）。故 ENG-SP-01 / ENG-CP-01 的两策略面各开**一个不同文件**（本地组 `sp-a`/`sp-b`、远端 `query.py`/`query2.py`），确保第二次是全新渲染实例。
- **CDN 层噪音**：`ci.yml:211` 注入的单基 CDN（`https://cdn.grammars.test/grammars/`）在 e2e 环境不可达（既有噪音）。本域在 `beforeEach` 主动 `route.abort()` 该 host，使合并 grammar 清单**恒为「同源一层」**——ENG-MP-01 的分组基准（页内 `fetch('/grammars/manifest.json')`）与应用侧合并表因此同源可判（否则 CDN 层若可达会向合并表追加语言，破坏「清单内 = 基准内」的等价）。
- **端口**：mini 假服务器一律 `server.listen(0)` 取临时端口（不占用固定端口）；既有 spec 亦未占用 8461/8462（实测 `rg -n "8461|8462" apps/web/e2e/` 零命中——既无端口占用，语料文本中亦无该串）。
- **清单基准不写死语言总数**：分组基准在页内实时取当前 manifest（键 + `aliases`，与 `grammarTableHas` 同口径），CI 11 语言集与本地 34 条全量皆成立。

### 3.5 ENG-RM-02 · >2MB 远程懒 chunk 路由（两套装置 + 打红点）

**为什么 ENG-RM-01 不覆盖这条面**：ENG-RM-01 的 `query.sql` 只有 42 字节（含换行）→ 走**整文件**路径（`renderCode.ts`，请求体 `{path,lang}` 无 `range`，响应无 `baseLine`）。文件超过 `TREE_SITTER_MAX_BYTES`（2MiB）后改走**窗口流式**路径（`renderCodeWindowed.ts`，可视区 chunk 懒高亮），请求/应答语义**换了一套**：请求体带 `range{startLine,lineCount}`、响应带 `baseLine`。两条路径的代码与判据完全不同，只钉整文件面等于把窗口面留白。

**两套装置**（互不替代，缺一即断言退化）：

1. **文件读通道 `Range` → 206 切片**：`/api/file` 收到 `Range: bytes=start-end` 时回 206 + `Content-Range` + `Accept-Ranges` + `Content-Length`（形态照 `apps/web/e2e/b-stream-resilience-helpers.ts` 的 `serveSlice`；真实服务端 `server/core/src/file.rs:83-114` 同形）。**为什么要单独钉**：产品对「服务端忽略 Range 回 200 全量」有**兜底**（`packages/vviewer-render-text/src/blockStream.ts:174-192`：收到超长 200 即重取全量并转全量底座）——该兜底下**高亮照样正确**，只丢流式省流。故「ts-* 到达」一类断言**恒绿**，必须另钉「确有 Range 请求且每次都是 206」才判别力成立。**采集口径（承重）**：假服务器的**无 Range 200 分支也入采集**（`fileReads`）——只采 206 条目时「每次都是 206」是**恒真的同义反复**（证不了本条命题）；入了 200 分支后，「采集内无 200 全量读」才是真判据（客户端退回整文件拉取 → 出现 200 条目 → 红）。
2. **compute `body.range` → 响应 `baseLine`**：`POST /api/compute/highlight` 是 POST body 传区间（恒 200，**206 只在文件读通道**），区间相对 chunk 首行，基准由响应体 `baseLine` 表达（`apps/web/src/lib/highlightRouter.ts:121-133`：请求体携 `range`，响应读 `baseLine`，缺字段兜 0）。

**打红点（产品改动 → 用例变红）**：

| 产品改动 | 变红面 |
| --- | --- |
| 服务端把 `baseLine` 错回 0（旧服务端 wholeFile 应答形态） | `renderCodeWindowed.ts:475`（`res.baseLine !== startLine`）命中 → 该 chunk 落**行级 hljs 兜底** → `.vv-code-line[data-line="200"]` 内无 `ts-*` span（且整页出现 `hljs-*`）→ 断言红。**本机已实测**：把假服务器的 `baseLine` 临时改成 0，chromium/mobile 双 project 即在此面红 |
| 区间平移口径漂移（`mergeChunkLines` 的 shift 不再按 `baseLine`） | 着色落到错误行号 → `data-line="200"` 行的 `ts-*` 文本不再是 `SELECT` → 断言红 |
| 远程 chunk 回退行级 hljs（路由返回 null / 应答被判定为 wholeFile） | 整页出现 `span[class^="hljs-"]` → 「零回落 hljs」断言红 |
| 窗口路径不再走远程路由（`computeSrc`/router 门失效） | `range.startLine` 恒为 0 / 无远程请求 → 「出现 >0 的 startLine」与「baseLine 恒等」断言红 |
| 流式读退化为整文件下载（不再发 `Range`） | 服务端零 Range 请求 → 「确有 Range 请求（206 窗）」断言红；退化读若仍混有 Range 请求（先整量 200 再部分 206 的混合模式）→「采集内无 200 全量读」断言红（`big.sql` 每次读都是 206 窗） |

**为什么滚到「第 200 行」而不是「约第 250 行」**：chunk 粒度为 200 行（`CHUNK_LINES`，`packages/vviewer-render-text/src/code/chunks.ts:11`），chunkKey 恒为 200 的倍数；虚拟滚动器的渲染窗口是「视口顶行 − overscan(10)」起算（`packages/vviewer-core/src/virtualScroller.ts:369-370`），故 `scrollTop = 200×20px` 时第 200 行**在渲染窗口内**（可被定点断言），而 `startLine=0` 的首块无区分度，必须换到第二块。

**滚动前为什么要等「行: 40000」**：窗口模式的行数随后台索引泵（BUG-201）增长，滚动高度随之变化；索引未到 EOF 时 `scrollTop` 会被当前 spacer 高度钳住，滚不到第 200 行。故先等状态栏行数上屏（`getMeta().lines` → 状态栏元数据段）再滚动——这是**同步装置**，不是产品语义断言（行数本身由夹具决定）。

## 4. 环境与数据

### 4.1 套件与装置

| 项 | 内容 |
| --- | --- |
| 套件 | default 套件（`apps/web/playwright.config.ts`：vite preview :4173，chromium + mobile 双 project，CI workers=1，retries=1，CI 双 reporter blob+line） |
| project | ENG-RM-01/ENG-RM-02/ENG-RF-01/ENG-RF-02/ENG-PC-01/ENG-AD-01/ENG-AL-01/ENG-SP-01/ENG-CP-01：chromium + mobile 双跑（树行点击经 `drawer.ts` 窄视口适配）；**ENG-MP-01：chromium only**（`testInfo.skip(project !== 'chromium')`，右栏分段切换器为桌面专属面） |
| 预览面 | `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`（playwright.config `webServer` 自动拉起，`baseURL=http://127.0.0.1:4173`） |
| 外网依赖 | **零**。远端面全部走 127.0.0.1 域内自建 mini 假服务器（临时端口）；CDN 面由 `beforeEach` 的 `page.route('**/cdn.grammars.test/**', abort)` 收口，不裸依赖真网 |
| SW | 无需 `serviceWorkers:'block'`——本域无外域请求面（假服务器在 127.0.0.1 临时端口，同源 SW 不代理；页面网络栈的 `route.abort` 只用于不可达的 CDN host，且该请求由主线程 `assembleGrammarLayers` 发出、不经 worker 通道） |
| 桌面跳过 | ENG-MP-01 移动 project 跳过（`testInfo.skip(testInfo.project.name !== 'chromium')`）；其余 9 场景无 `testInfo.skip` |
| 用例时限 | 9 个 test `test.setTimeout(120_000)`（含 mini 假服务器起停、grammar 清单三层装配、首屏高亮与 250ms 轮询上行通道）——默认 30s 上限在 CI 单 worker + 假服务器往返下偏紧；**ENG-RM-02 为 `180_000`**（2.56MB 文件的后台索引泵推到 EOF + 滚动后的 chunk 往返，比其余场景重一档） |

### 4.2 装置复用与域内自建

- **复用**：`helpers.ts`（`waitAppMounted`/`openDirText`/`openFile`）、`tabbar-menu.ts`（`menuConnectServer`）、`settings-center.ts`（`setComputePolicy`）、`drawer.ts`（窄视口抽屉适配，经 `helpers.openFile` 内部承接）。
- **域内自建**：mini 假服务器（spec 文件内）——既有 `fake-file-server.ts` 无 compute 端点、无 `computeLanguages` 宣告、无 X-VV-* 头暴露面、无请求计数，且 `serverHarness.ts` 需 cargo 产物（本域不 spawn 真二进制）。
  端点表：`GET /api/health`（能力与 `computeLanguages` 宣告）｜`POST /api/ticket`（200 `{ticket}`）｜`GET /api/events`（200 `text/event-stream` 保持挂起不帧——SSE 换票与 EventSource 通道 `remote.ts:149-150/289/305`，避免 watch 降级与隐性断言互相干扰）｜`GET /api/tree`（`{entries:[{name,kind,size}]}`）｜`GET /api/file`（正文 + 可选 `X-VV-Lang`；**ENG-RM-02 起增 Range 分支**：`Range: bytes=s-e` → 206 + `Content-Range` + `Accept-Ranges` + `Content-Length`，并采集区间与响应状态——**206 窗与 200 全量都入采集**，只采 206 时「每次都是 206」是恒真的同义反复）｜`POST /api/compute/highlight`（计数 + body 采集；200 `{intervals:[[0,6,0]],captures:['keyword']}` 或 500；**ENG-RM-02 起 request body 带 `range{startLine,lineCount}` 时回 `{intervals,captures,baseLine:range.startLine}`**——区间相对 chunk 首行、基准由响应体表达，206 只在文件读通道）｜`OPTIONS *`（预检放行——`content-type: application/json` 的 POST 属非简单请求必经预检，真实服务端由 axum `CorsLayer` 放行）。CORS 头全集：`Access-Control-Allow-Origin: *`、`Allow-Methods: GET, POST, DELETE, OPTIONS`、`Allow-Headers: authorization, content-type`、`Expose-Headers: x-vv-lang, x-vv-encoding`（`Range` 属 CORS 简单请求头，免预检——与真实服务端 `allow_headers` 只放行 authorization/content-type 一致）。
- **不新造通用装置**：本域未新增任何共享 helper 文件（`fake-file-server.ts` 等既有 fixture 一字未改）。

### 4.3 夹具数据

| 夹具 | 规格 | 用于场景 |
| --- | --- | --- |
| `query.sql` | `SELECT id, name FROM users WHERE id = 42;`（首词 6 字节 → 远程区间 `[0,6)` 恰覆盖，capture `keyword` → `span.ts-keyword`） | ENG-RM-01 / ENG-RF-01 / ENG-RF-02 |
| `query.py` / `query2.py` | `def greet(name): …`（python 在 CI 11 语言集内 → 本地 tree-sitter 可用，排除「本地无 grammar」干扰） | ENG-PC-01 / ENG-AD-01 / ENG-AL-01（预热）/ ENG-SP-01（本地组）/ ENG-CP-01 |
| `run.sh` | `#!/bin/sh` + `if [ -f "data.txt" ]; then …`（bash 语法产 `punctuation.bracket` 等捕获）+ 响应头 `X-VV-Lang: sh` | ENG-AL-01 |
| `spa.py` / `spb.py` | 本地注入（非服务器来源，`webkitRelativePath` 组 `sp-a`/`sp-b`） | ENG-SP-01 |
| `doc.md` | `# 演示文档` + 2 个 `##` 小节（md TOC 数据非空 → 右栏「目录」段钮在场） | ENG-MP-01 |
| `warm.py` | 本地注入（组 `mp-code`）——清单预热载体 | ENG-MP-01 |
| `big.sql` | **程序生成**（spec 内 `buildBigSql(40_000)`，不把 2.5MB 字面量写进 spec）：40 000 行 × 64B = 2 560 000B ≈ 2.44MiB > `TREE_SITTER_MAX_BYTES`（2MiB）→ 窗口流式 lazy 路径；每行首词恒为 `SELECT`（远程区间 `[0,6)` 恰覆盖 chunk 首行首词 → capture `keyword` → `span.ts-keyword`） | ENG-RM-02 |

### 4.4 边界与注意事项

1. **清单预热是三态场景的共同前置**：ENG-RM-01/ENG-RF-01/ENG-RF-02/ENG-AL-01 都靠先开一个 `.py` 文件等 `ts-*` 出现，确保 `grammarManifest` 已合并（`grammarTableHas` 的 fail-open 只在清单未就绪时为 true，届时两态判定与别名判定全部失真）。
2. **错误卡与 hljs 产物互斥**：`showErrorCard` 走 `target.replaceChildren`，错误卡在场时 `.vv-code-pre` 已被移除——ENG-RF-01 的 hljs 断言按「无 span」落（`toHaveCount(0)`），不按「元素隐藏」落（该元素此时根本不在 DOM）。
3. **状态栏轮询通道**：引擎注记经 `getMeta.engineNote` → ViewerPane 250ms 轮询上行（`ViewerPane.svelte:747-752`），断言一律带 `timeout` 的 `toHaveText`/`toContainText`，不用裸 sleep。
4. **远程请求计数取服务端面**：计数与 body 均在 mini 假服务器的 `/api/compute/highlight` 分支采集（不经页面网络栈观测），避免 SW/路由层干扰计数口径。
5. **切 tab 后的旧产物假阳性**：`helpers.openFile` 只等 tab 存在、不等激活；切 tab 后旧视图的 `ts-*` span 可能仍在 DOM（`ts-*` 计数假阳性）。本域的 `openCodeFile` 装置补等「激活 tab + 首行标记上屏」（各文件标记互不重叠：`def greet` / `SELECT` / `bin/sh`），断言因此只面向被测文件的视图。ENG-RF-01 例外——失败面下错误卡 `replaceChildren` 掉 `.vv-code-pre`，故只等激活 tab + 错误卡。
6. **ENG-AL-01 的高亮调试记录**：`window.__vvLastHighlight*` 由 `withDebug.highlight` 在 `routeHighlight` 落定时写（`highlightClient.ts:306-310`），故断言用 `expect.poll` 等其落到 `lang==='sh'` / `ok===true`，而非单次读取（单次读到的可能是上一文件的旧值）。
7. **本域不在模块求值期读仓库树文件**：spec 只 import 既有 helper（`helpers.ts`/`tabbar-menu.ts`/`settings-center.ts`/`drawer.ts`），故**无需**在 `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 登记新消费面。
8. **ENG-RM-02 的行号锚是 0 基**：`fillRows` 写 `row.dataset.line = String(i)`（`renderCodeWindowed.ts:327`，`i` 为 0 基行号），而 gutter 显示的是 `i + 1`（`:330`）——故 `data-line="200"` 是**第 201 行**（`big.sql` 各行同形，故首词仍为 `SELECT`）。
9. **ENG-RM-02 的「行: 40000」是同步装置而非语义断言**：窗口模式的行数随后台索引泵增长，行数上屏即「索引已到 EOF」，滚动高度随之定档（否则 `scrollTop` 被当前 spacer 高度钳住，滚不到第 200 行）；行数本身由夹具决定，不构成产品语义断言。
