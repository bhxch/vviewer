# 代码高亮引擎降级两态与 compute 路由四短路分支 — e2e 场景

> 来源：spec E（`docs/superpowers/specs/2026-11-12-code-renderer-engine-fixes-design.md` §4 ①②③④⑤ 的降级两态面）+ M6 compute 路由面（`packages/vviewer-core/src/compute/router.ts` 裁决语义）。既有 `b-code-engine-recovery.spec.ts` 只锚 **hljs 一态**（ENG-N1/N2/R1/R3），本域补 **no-grammar-remote 一态**与 **compute 路由四条独立短路分支**。
> 编号段：`ENG-RM-`（远程兜住）/ `ENG-RF-`（失败两态）/ `ENG-MP-`（MetaPanel 排序）/ `ENG-PC-`（策略门）/ `ENG-AD-`（宣告集合门）/ `ENG-AL-`（清单别名命中）/ `ENG-SP-`（来源无服务端 path）/ `ENG-CP-`（服务端无 compute 能力）——与既有 ENG-N1/N2/R1/R3 不冲突（`rg "test\('ENG-" apps/web/e2e/` 核对）。
> 现状脚本：`apps/web/e2e/b-render-engine-degrade.spec.ts`（9 个 test ↔ 9 个场景编号，一一对应）。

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

## 2. 场景清单

公共环境：default 套件（`apps/web/playwright.config.ts`：vite preview :4173，chromium + mobile 双 project，CI workers=1，retries=1）。远程来源由**域内自建 mini 假服务器**供给（端点集仿 `apps/web/e2e/fake-file-server.ts`，另补 compute 端点 / `computeLanguages` 宣告 / `X-VV-Lang` 响应头与 `Access-Control-Expose-Headers` / OPTIONS 预检分支）——既有 `fake-file-server.ts` 无 compute 端点、无 computeLanguages 宣告、无 X-VV-* 头暴露面，故本域在 spec 文件内自建（不改动既有 fixture）；`serverHarness.ts` 走真二进制需 cargo 产物，本域不 spawn。本地来源经 `__vvOpenDirImpl` 注入（`helpers.ts` 的 `openDirText`）。语言选型以 **CI e2e 口径**为准（`.github/workflows/ci.yml:190` 同源清单只含 11 语言：javascript/typescript/bash/html/css/json/python/rust/java/yaml/ocaml；本地开发树是 34 条全量）——所选语言两口径同真，且**全篇不做依赖清单语言总数的断言**。

| 编号 | 前置条件 | 步骤 | 期望 | 关联源码锚 |
| --- | --- | --- | --- | --- |
| ENG-RM-01 | mini 假服务器：`health → {capabilities:['file-server','compute'], computeLanguages:['sql']}`、`compute/highlight → 200 {intervals:[[0,6,0]],captures:['keyword']}`；已连接；策略 auto（默认） | ① 打开 `query.py` 等 `ts-*` 出现（清单已就位）；② 打开 `query.sql` | 状态栏同时含「高亮: tree-sitter」「执行: 远程」；`.vv-status-engine-note` 文本**恰为**「语言 sql 本地无 grammar，已用远程 tree-sitter」；`.vv-code-pre` 内有 `span[class^='ts-']`（远程区间产物）且无 `span[class^='hljs-']`；无 `.vv-error-card`；服务端 `/api/compute/highlight` 计数**恰 1** 且 body `lang==='sql'`、`path==='query.sql'` | `renderCode.ts:523`；`highlightClient.ts:319-322`/`:328-338`/`:380-382`；`ViewerPane.svelte:85-89,716-717,747-752`；文案 `zh-CN/viewer.ts:64` |
| ENG-RF-01 | 同装置但 `compute/highlight → 500`；策略切 `remote` | ① 打开 `query.py` 预热清单；② 切 remote；③ 打开 `query.sql` | `.vv-error-card` 可见且 `.vv-error-detail` 含服务端错误（HTTP 500）；`.vv-code-pre` 内无 `span[class^='hljs-']`（显式 remote 失败**不静默降级** hljs）；无 `.vv-status-engine-note`（真失败非降级）；状态栏**不含**「执行: 远程」（失败后 computeWhere 归 null） | `computeResult.ts:21`；`renderCode.ts:551-560`；`router.ts:99-113`；`highlightClient.ts:265-287` |
| ENG-RF-02 | 同装置（500）策略 auto | ① 打开 `query.py` 预热清单；② 打开 `query.sql` | 状态栏含「高亮: hljs」；`.vv-status-engine-note` 文本**恰为**「语言 sql 无 tree-sitter grammar（当前资源清单），已用 hljs 兜底」；`.vv-code-pre` 内有 `span[class^='hljs-']` 且无 `span[class^='ts-']`；无 `.vv-error-card`；服务端 compute 计数**恰 1**（auto 只试一次远程，不重试） | `router.ts:103-110`；`highlightClient.ts:328-338`；`renderCode.ts:566`/`:259-283`；文案 `zh-CN/viewer.ts:65` |
| ENG-MP-01 | 本地注入 `warm.py`（清单内）与 `doc.md`（3 标题 → 右栏目录数据非空）；无服务器连接 | ① 打开 `warm.py` 等 `ts-*` 出现（清单已就位）；② 打开 `doc.md`；③ 右栏点「目录」再点「属性」强制 MetaPanel 重新创建；④ 页内读 `#vv-lang-datalist option` 的 value 序列 + `fetch('/grammars/manifest.json')` 取分组基准 | datalist 序列中**清单内语言构成前缀**（分组语义 `[..grammarFirst,..rest]`，`seq` 恰等于「清单内子序列 ++ 清单外子序列」）；清单内/清单外两侧均非空；反向判据成立：`rust`（清单内）在 `haskell`（清单外）之前（未实现分组时 haskell 会先于 rust） | `MetaPanel.svelte:99-108`/`:277`；`highlightClient.ts:88-90`；`grammarLayers.ts:40-48` |
| ENG-PC-01 | mini 假服务器：health 宣告 `capabilities:['file-server','compute']` + `computeLanguages` 含 `python`；策略 `local` | ① 连接；② 切 local；③ 打开 `query.py` | 服务端 compute 计数**恰 0**（显式本地策略下零远程请求）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；`.vv-code-pre` 内有 `span[class^='ts-']`；无 `.vv-status-engine-note`（本地命中，非降级） | `router.ts:82-93`（`:88` policy==='local'）；`highlightClient.ts:319-322`（`:320` policy!=='local'）；文案 `zh-CN/viewer.ts:46`/`:69` |
| ENG-AD-01 | mini 假服务器：health 宣告 `computeLanguages:['sql']`（**不含** python）；策略 auto（默认） | ① 连接；② 打开 `query.py` | 服务端 compute 计数**恰 0**（未宣告语言不发远程请求，零 400 往返）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；`.vv-code-pre` 内有 `span[class^='ts-']`；无 `.vv-status-engine-note` | `highlightClient.ts:319-322`（`remoteLanguageAdvertised` 依赖宣告集合）+ `router.ts:29-31`；`server/core/src/health.rs:16-17` |
| ENG-AL-01 | mini 假服务器：health 宣告 compute 能力；`/api/file` 对 `run.sh` 响应带 `X-VV-Lang: sh`（并 `Access-Control-Expose-Headers: x-vv-lang, x-vv-encoding`）；策略 auto（默认） | ① 打开 `query.py` 预热清单；② 打开 `run.sh` | `window.__vvLastHighlightOk===true` 且 `window.__vvLastHighlightLang==='sh'`（lang 串为别名本身 → `grammarTableHas` 走 aliases 分支命中 bash）；`.vv-code-pre` 内有 `span[class^='ts-']` 且无 `span[class^='hljs-']`；无 `.vv-status-engine-note`（别名命中不算清单外）；服务端 compute 计数**恰 0** | `grammarLayers.ts:40-48`（`:45` aliases 分支）；`highlightClient.ts:380-382`；lang 串来源链 `remote.ts:388` → `code/index.ts:87` → `renderCode.ts:87`；worker 侧别名解析 `packages/vviewer-highlight/src/core-parse.ts:541-546`/`:383-386` |
| ENG-SP-01 | mini 假服务器已连接且宣告 compute 能力；本地注入两个文件（`spa.py`/`spb.py`，非服务器来源） | ① 打开 `spa.py`（auto）；② 切 `remote`；③ 打开 `spb.py` | 两策略下服务端 compute 计数**均为 0**（来源非服务器文件 → `computeSrc` 恒 undefined → 裁决恒本地）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；无 `.vv-status-engine-note` | `code/index.ts:83-84`；`router.ts:87-92`（`:88`/`:91`）；`highlightClient.ts:319-322`（`!!src` 为 false → remoteFn 不装配） |
| ENG-CP-01 | mini 假服务器：health → `{capabilities:['file-server']}`（**无** `'compute'`）、不宣告 computeLanguages；已连接 | ① 打开 `query.py`（auto）；② 切 `remote`；③ 打开 `query2.py` | 两策略下服务端 compute 计数**均为 0**（能力门先于显式 remote 分支：显式 remote 在无 compute 能力时也回落本地，状态栏「执行: 本地」）；状态栏含「高亮: tree-sitter」且含「执行: 本地」；无 `.vv-status-engine-note` | `router.ts:89`（位于 `:90` 的 `policy==='remote'` 分支**之前**）；`highlightClient.ts:250`（`hasCompute: () => loadCapabilities().includes('compute')`）；`serverConnect.svelte.ts:147`（连接时 health 落缓存） |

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

## 4. 环境与数据

### 4.1 套件与装置

| 项 | 内容 |
| --- | --- |
| 套件 | default 套件（`apps/web/playwright.config.ts`：vite preview :4173，chromium + mobile 双 project，CI workers=1，retries=1，CI 双 reporter blob+line） |
| project | ENG-RM-01/ENG-RF-01/ENG-RF-02/ENG-PC-01/ENG-AD-01/ENG-AL-01/ENG-SP-01/ENG-CP-01：chromium + mobile 双跑（树行点击经 `drawer.ts` 窄视口适配）；**ENG-MP-01：chromium only**（`testInfo.skip(project !== 'chromium')`，右栏分段切换器为桌面专属面） |
| 预览面 | `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`（playwright.config `webServer` 自动拉起，`baseURL=http://127.0.0.1:4173`） |
| 外网依赖 | **零**。远端面全部走 127.0.0.1 域内自建 mini 假服务器（临时端口）；CDN 面由 `beforeEach` 的 `page.route('**/cdn.grammars.test/**', abort)` 收口，不裸依赖真网 |
| SW | 无需 `serviceWorkers:'block'`——本域无外域请求面（假服务器在 127.0.0.1 临时端口，同源 SW 不代理；页面网络栈的 `route.abort` 只用于不可达的 CDN host，且该请求由主线程 `assembleGrammarLayers` 发出、不经 worker 通道） |
| 桌面跳过 | ENG-MP-01 移动 project 跳过（`testInfo.skip(testInfo.project.name !== 'chromium')`）；其余 8 场景无 `testInfo.skip` |
| 用例时限 | 全部 9 个 test `test.setTimeout(120_000)`（含 mini 假服务器起停、grammar 清单三层装配、首屏高亮与 250ms 轮询上行通道）——默认 30s 上限在 CI 单 worker + 假服务器往返下偏紧 |

### 4.2 装置复用与域内自建

- **复用**：`helpers.ts`（`waitAppMounted`/`openDirText`/`openFile`）、`tabbar-menu.ts`（`menuConnectServer`）、`settings-center.ts`（`setComputePolicy`）、`drawer.ts`（窄视口抽屉适配，经 `helpers.openFile` 内部承接）。
- **域内自建**：mini 假服务器（spec 文件内）——既有 `fake-file-server.ts` 无 compute 端点、无 `computeLanguages` 宣告、无 X-VV-* 头暴露面、无请求计数，且 `serverHarness.ts` 需 cargo 产物（本域不 spawn 真二进制）。
  端点表：`GET /api/health`（能力与 `computeLanguages` 宣告）｜`POST /api/ticket`（200 `{ticket}`）｜`GET /api/events`（200 `text/event-stream` 保持挂起不帧——SSE 换票与 EventSource 通道 `remote.ts:149-150/289/305`，避免 watch 降级与隐性断言互相干扰）｜`GET /api/tree`（`{entries:[{name,kind,size}]}`）｜`GET /api/file`（正文 + 可选 `X-VV-Lang`）｜`POST /api/compute/highlight`（计数 + body 采集；200 `{intervals:[[0,6,0]],captures:['keyword']}` 或 500）｜`OPTIONS *`（预检放行——`content-type: application/json` 的 POST 属非简单请求必经预检，真实服务端由 axum `CorsLayer` 放行）。CORS 头全集：`Access-Control-Allow-Origin: *`、`Allow-Methods: GET, POST, DELETE, OPTIONS`、`Allow-Headers: authorization, content-type`、`Expose-Headers: x-vv-lang, x-vv-encoding`。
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

### 4.4 边界与注意事项

1. **清单预热是三态场景的共同前置**：ENG-RM-01/ENG-RF-01/ENG-RF-02/ENG-AL-01 都靠先开一个 `.py` 文件等 `ts-*` 出现，确保 `grammarManifest` 已合并（`grammarTableHas` 的 fail-open 只在清单未就绪时为 true，届时两态判定与别名判定全部失真）。
2. **错误卡与 hljs 产物互斥**：`showErrorCard` 走 `target.replaceChildren`，错误卡在场时 `.vv-code-pre` 已被移除——ENG-RF-01 的 hljs 断言按「无 span」落（`toHaveCount(0)`），不按「元素隐藏」落（该元素此时根本不在 DOM）。
3. **状态栏轮询通道**：引擎注记经 `getMeta.engineNote` → ViewerPane 250ms 轮询上行（`ViewerPane.svelte:747-752`），断言一律带 `timeout` 的 `toHaveText`/`toContainText`，不用裸 sleep。
4. **远程请求计数取服务端面**：计数与 body 均在 mini 假服务器的 `/api/compute/highlight` 分支采集（不经页面网络栈观测），避免 SW/路由层干扰计数口径。
5. **切 tab 后的旧产物假阳性**：`helpers.openFile` 只等 tab 存在、不等激活；切 tab 后旧视图的 `ts-*` span 可能仍在 DOM（`ts-*` 计数假阳性）。本域的 `openCodeFile` 装置补等「激活 tab + 首行标记上屏」（各文件标记互不重叠：`def greet` / `SELECT` / `bin/sh`），断言因此只面向被测文件的视图。ENG-RF-01 例外——失败面下错误卡 `replaceChildren` 掉 `.vv-code-pre`，故只等激活 tab + 错误卡。
6. **ENG-AL-01 的高亮调试记录**：`window.__vvLastHighlight*` 由 `withDebug.highlight` 在 `routeHighlight` 落定时写（`highlightClient.ts:306-310`），故断言用 `expect.poll` 等其落到 `lang==='sh'` / `ok===true`，而非单次读取（单次读到的可能是上一文件的旧值）。
7. **本域不在模块求值期读仓库树文件**：spec 只 import 既有 helper（`helpers.ts`/`tabbar-menu.ts`/`settings-center.ts`/`drawer.ts`），故**无需**在 `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 登记新消费面。
