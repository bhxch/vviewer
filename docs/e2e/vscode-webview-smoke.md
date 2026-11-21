# VSCode 扩展 webview 侧冒烟域（产物加载 / 就绪握手 / 渲染面 / 目录 / 引擎徽标 / 链接往返 / 大文件闸）— e2e 场景（VSW-01~08）

## 1. 目的与来源

VSCode 扩展（`apps/vscode/`）此前**零 e2e 覆盖**：webview 侧入口 `src/webview/main.ts` 与其
装配/目录/链接各面（`assemble.ts` / `toc.ts` / `highlight.ts` / `diagramGate.ts` / `links.ts`）
只有 vitest 级别的单点单测，**没有任何黑盒面**——「产物能不能在浏览器里跑起来」「协议握手通不通」
「相对链接往返走不走得通」这类**只有真产物 + 真消息通道才暴露**的缺陷，无处可测。本域是该面的
**首个黑盒回归位**（spec §11.2 M13 / 计划 Task 35）。

- 来源 spec/plan：spec
  `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §11.2
  （VSCode webview e2e：可行性判定 / 覆盖面 / 最小装置 / 工程改动 / CI 接线）+ plan
  `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 35。
- 现状脚本：`apps/vscode/e2e/webview-smoke.spec.ts`（本域专属文件，**独立 playwright config**：
  `apps/vscode/playwright.config.ts`——与 `apps/web` 的两套 config 互不影响，**不计入**
  `apps/web/e2e` 的 files 计数）。
- **编号段**：`VSW-`（VSCode Webview）。rg 核对：`VSW-` 全仓空闲；既有 `SRC-`/`TSE-`/`TOC-`
  等段属 apps/web 域，本域自成体系，不与既有编号段混用。
- **覆盖面边界（spec M13）**：**只覆盖 webview 侧**。宿主侧（`editorProvider.ts` /
  `webviewPanel.ts`）需真 VSCode API（`vscode` 模块在运行时不存在），本套件不覆盖——宿主侧的
  vscode-free 纯函数已被 `apps/vscode/test/` 的既有 vitest 覆盖（本域不重复）。
- **本域落定过程暴露并修掉一处产品缺陷**：VSW-06 首跑即红——相对链接的存在性探测
  （`stat-file`）回执**永不到达桥**（`main.ts` 的宿主消息路由漏了 `file-stat` 一型）→ 探测
  promise 悬空 → 相对链接点击既不切文档也不报缺件，**表面零反馈**。修法与断言面见 §3.1。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| webview 入口 | `apps/vscode/src/webview/main.ts:50`（`acquireVsCodeApi<WebviewApi>()`——**只能取一次**，桩必须返回同一对象）、`:55`（`new Shell({root: #vv-root})`）、`:65`（`new HostBridge({api})`）、`:87`（宿主消息监听）、`:106-115`（ready 重发握手，200ms × 50 次上限） |
| 宿主消息路由 | `main.ts:117-144`（`handleHostMessage`）：`init`/`settings`/`theme`/`export-request` 走各自处理面，**桥回执三型**（`file-bytes` / `file-stat` / `export-result`）转交 `bridge.handleMessage`——`:137` 的 `case 'file-stat'` 即本轮补上的一行（漏则相对链接探测悬空，§3.1） |
| init 处理 | `main.ts:146-173`（`onInit`：停 ready 重发 → 落 doc/settings/theme/assets → `applyTheme` → `injectKatexCss` → `startHighlight` → `assemble` → 目录停靠侧/折叠态 → `rerender`） |
| 渲染调度 | `main.ts:268-292`（`rerender`）：大文件闸（`:275`，`doc.size > MAX_BYTES` → 顶部提示条 + **不渲染**）→ dispatch → `shell.setToc(tocEntriesOf(instance))` |
| 装配层 | `main.ts:227-241`（`assemble` → `assembleViewer`：`src/webview/assemble.ts:155-308`，注册表 + 十一处注入缝）、`src/webview/renderers.ts:31-50`（九渲染器安装序，扩展名认领面单源） |
| 壳 | `src/webview/shell.ts:78-137`（构造：提示条 + 主体行 + 目录面板 + 折叠钮）、`:155-160`（`setCollapsed`：`data-collapsed` 与 `aria-expanded` 同步）、`:184-205`（`setToc` 条目渲染） |
| 目录数据面 | `src/webview/toc.ts:33-49`（`tocEntriesOf`：markdown heading 优先、code outline 兜底）、`:68-88`（`bindTocClicks` 事件委托 + 幂等代币） |
| 引擎态 | `src/webview/highlight.ts:114-123`（`inertRuntime`：plain/hljs 档**显式** `attachHighlightClient(null)`，否则渲染端等满 10s 看门狗）、`:131-134`（`startHighlightRuntime` 按档裁决）、`src/webview/engineBadge.ts:35-39`（徽标 + 降级提示条） |
| 链接面 | `src/webview/links.ts:43-49`（`createLinkResolver` → `statFile` 探测）、`:57-64`（`bindExternalLinkInterceptor`：只拦 `http(s)://` 绝对外链）、`:75-86`（`createLinkOpener`：命中→`navigate`，缺件→提示条）；包内接管 `packages/vviewer-markdown/src/relativeLinks.ts:46-50`（`isRelativeLinkHref`）、`:59-83`（`wireRelativeLinks` 接管相对链接） |
| 协议 | `src/host/protocol.ts:112-125`（`init` 变体：doc/theme/settings/assets/toc）、`:56-88`（`AssetUris`：**11 个 URL 字段 + 1 个非 URL 的 `grammars` 表**）、`:17-32`（`WebviewSettings`）、`:165-173`（kind 穷举面） |
| 主题/排印资产 | `src/webview/theme.ts:113-130`（`injectKatexCss`：字体 URL 必须绝对）、`:138-149`（`loadCaptureCss`：主题表 → `--vv-ts-*` 捕获色） |
| 产物面 | `apps/vscode/build.mjs:114-129`（webview bundle：ESM + code splitting，chunk 以相对路径互相 import）、`:131-140`（highlight worker，IIFE 自包含）、`scripts/collect-assets.mjs:274-348`（资产采集：grammar lite 集 / queries / runtime wasm / themes.json / pdf worker 双分支 / katex 样式与字体） |

## 2. 场景清单

公共环境：独立 playwright config（`apps/vscode/playwright.config.ts`）——双根 URL 静态伺服
（`/` → 产物根 `apps/vscode/dist/webview/`；`/__fixture__/` → 夹具根 `apps/vscode/e2e/fixtures/`），
端口 4175；断言面 = webview DOM + 宿主桩消息留痕（`window.__vvHostMessages`）；**零外网**。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| VSW-01 | 产物已构建（`pnpm build:vscode`）；页面开夹具页 | 收全部响应 → 等 init 落地 | ① 产物面**零 4xx/5xx**（`/main.js`、chunk、`assets/`、`fonts/`、`pdf/`、两个 worker、katex 样式）；② `/main.js` 以 **200** 取回；③ **chunk 请求数 > 0** 且全 200（零 chunk 即「解析基准漂移或产物形态变了」） |
| VSW-02 | 同上（不投 init） | 等宿主桩消息面 | `ready` 消息**至少一条**（就绪握手面——宿主据此投递 init；缺则宿主「设完 html 立刻 postMessage(init)」的丢消息窗口无兜底） |
| VSW-03 | 投 init（markdown 文档 / light 主题 / plain 档 / diagram off） | 等渲染落地 | ① `.vv-shell` 在场；② `.vv-shell__main` 渲染出 `.vv-markdown`（渲染目标即内容区本身，class 挂在**同一元素**上）；③ `h1` 文本 = 文档首标题；④ 顶部提示条**隐藏**（渲染失败/降级都会点亮它）；⑤ `<style id="vv-tokens">` 含 `--ui-bg: #ffffff;`（主题面：themes.json 取回 → 动态令牌注入） |
| VSW-04 | 同上（init 带 `toc.collapsed=true`） | 读目录面板 | ① 目录条目**恰 2 个**（h1 + h2）；② 标签文本 = 两个标题；③ `data-kind="heading"`；④ 面板 `data-collapsed="true"` + 折叠钮 `aria-expanded="false"`（宿主持久化值优先于设置缺省） |
| VSW-05 | 同上（`highlightEngine: 'plain'`） | 读引擎徽标 | 徽标文本 = `plain`（稳定标识符，非展示文案）；顶部提示条隐藏（plain 档**不降级**，任何降级提示即红） |
| VSW-06 | 同上（文档含相对链接 `./other.md`） | 点相对链接 → 宿主回 `file-stat{exists:true}` | ① 宿主收到 `stat-file` 且 path = `./other.md`（存在性探测**只 stat 不读字节**）；② 回执存在后宿主收到 `navigate` 且 path = `./other.md`（相对链接导航交宿主，webview 内不导航）；③ **页面 URL 未变** |
| VSW-07 | 同上（文档含外链 `https://example.com/docs`） | 点外链 | ① 宿主收到 `open-external` 且 url = 该外链（webview 内导航会丢掉整个应用 → 必须交宿主原生 open）；② **页面 URL 未变** |
| VSW-08 | 投 init（`doc.size` = 200MB + 1） | 等渲染落地 | ① 顶部提示条可见且含 `200MB`；② 内容区**空**（超限不渲染，不给半份文档） |

### 2.1 恒真性自查（每条断言对应的「产品改动会打红」）

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| VSW-01 产物面零 4xx/5xx + chunk 数 > 0 且全 200 | 夹具页把 `/main.js` 改成相对路径（模块 URL 挪到夹具根 → chunk 全 404，**且主模块仍能执行 → 被误判成「渲染成功」**）；chunk 命名形态改（`chunkNames` 变）而夹具仍按旧路径解析；产物漏拷某资产（`assets/` 缺 `themes.json` → 令牌面空） |
| VSW-02 ready 至少一条 | `main.ts` 的 ready 握手重发被删（`bridge.ready()` 两处皆删）→ 宿主无投递时机，init 永不到 |
| VSW-03 `.vv-markdown` + h1 文本 + 提示条隐藏 + `--ui-bg` 令牌 | 渲染目标从内容区改为其子元素（选择器红）；markdown 渲染器改走降级视图（`.vv-degraded`）；主题令牌注入被删（`applyTheme`/`applyTokenCss`）；错误面改用非提示条承载（提示条恒隐藏 → **本断言失去判别力**，须同步改锚） |
| VSW-04 目录条目数/标签/`data-kind`/折叠态 | `extractToc` 的标题选择器收窄（h1 不入目录）；条目 id 形态改（`data-kind` 语义变）；宿主持久化值不再优先于设置缺省（`onInit` 折叠态取值口径变） |
| VSW-05 徽标 = `plain` + 无降级提示 | 引擎档位解析错（plain → tree-sitter/hljs）；`inertRuntime` 不再显式 `attachHighlightClient(null)`（渲染端等满看门狗 → 用例超时红）；徽标改用展示文案（`plain` → 「纯文本」） |
| VSW-06 stat-file → navigate 往返 | `main.ts` 宿主消息路由**漏 `file-stat`**（本轮修掉的那条：探测 promise 悬空 → 点击零反馈）；`createLinkResolver` 改走 read-file 通道；`createLinkOpener` 缺件分支吞掉 navigate；相对链接接管（`wireRelativeLinks`）不再生效（探测消息消失） |
| VSW-07 open-external + 页面不导航 | 外链拦截被删（页面直接导航走 → 应用消失）；拦截面放宽到相对链接（相对链接也走外链通道） |
| VSW-08 超限不渲染 + 提示含 200MB | 大文件闸阈值/口径变（`MAX_BYTES` 改值 → 文案里的 200MB 与闸不同步）；超限仍渲染（内容区非空）；闸前置到宿主侧（webview 侧无提示条） |

## 3. 验收行为

- **VSW-01（chunk 全 200 是本域的「假绿」防线）**：webview 产物是 ESM + code splitting，
  `main.js` 与 ~130 个 chunk 以**相对路径**互相 import → **模块 URL 所在目录即 chunk 解析基准**。
  夹具页因此必须以**绝对路径**（`/main.js`）引产物：改相对路径即模块 URL 变成
  `/__fixture__/main.js` → chunk 全 404，而**主模块仍能执行**（入口自足）→ 「渲染成功」的表象
  成立。故本域把「chunk 请求 > 0 且全 200」列为独立断言：只断言「页面渲染出 markdown」会漏掉
  这一整类漂移。断言面取**产物面路径白名单**（`/main.js` / `chunk-*.js` / `assets/` / `fonts/` /
  `pdf/` / 两个 worker / katex 样式）——浏览器自发请求（favicon 等）不计入。
- **VSW-06（本域修掉的产品缺陷）**：相对链接的站内解析是**宿主往返**：webview 发 `stat-file`
  → 宿主 stat → 回 `file-stat` → 命中则 `navigate`、缺件则顶部提示条（spec §7 ① 的两条分支）。
  首跑时 `main.ts` 的宿主消息路由只把 `file-bytes` / `export-result` 转交桥，**漏了 `file-stat`**
  → 回执永不入桥 → `pendingStats` 里的 promise 悬空 → 点击**既不切文档也不报缺件**（零反馈）。
  **修法是补路由（`main.ts:137` 加 `case 'file-stat'`）**，不是把断言改弱——「宿主未收到 navigate」
  正是缺陷的可观测形态，弱化即等于把缺陷焊死。翻转面：无既有断言依赖该路由（宿主侧
  `webviewPanel.ts:511` 照发 `file-stat`，此前只是无人消费），故**无需翻既有断言**。
- **VSW-02（握手面是本域的时序前提）**：webview 脚本加载即上报 `ready`，宿主据此投递 init；
  本域的「投 init」动作**以 ready 为前提**（`bootWebview` 先等 ready 再投 init）——否则 init
  可能早于 webview 监听器注册而丢失（这正是协议里预留握手面的原因）。
- **产物陈旧守卫**：本套件跑在**构建产物**上（`dist/webview/main.js`）——改产品后未重建即跑 =
  对着旧行为断言（假绿，与 chunk 404 同一类误判）。spec 的 `beforeAll` 钩子比对
  `apps/vscode/src` 的最新 mtime 与产物 mtime，缺产物/产物陈旧即报错并指向 `pnpm build:vscode`。
  守卫面限 `apps/vscode/src`（本域覆盖的源码面）；`packages/` 侧改动导致的陈旧不在守卫面——
  CI 侧每个 job 内重建产物，故不受影响。
- **回归护栏**：本域零外网、零 wasm 依赖（`highlightEngine: 'plain'` 不起 tree-sitter worker；
  `diagramMode: 'off'` 不起 diagram wasm）→ 装置面**不依赖 grammar 资产在位**，CI 侧只需构建产物。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| playwright 配置 | `apps/vscode/playwright.config.ts`（独立 config：`testDir: './e2e'`、`workers: 1`、chromium project） |
| 静态伺服 | 双根 URL：`/` → `apps/vscode/dist/webview/`（产物根）、`/__fixture__/` → `apps/vscode/e2e/fixtures/`（夹具根）；端口 **4175**（与 web 侧 4173 / e2e-server 4174 错开） |
| 伺服实现 | 内联 node 内建模块（`webServer.command` 内 `node --input-type=module -e`）——零外部依赖，CI 无需另装静态伺服包 |
| 浏览器 | chromium（playwright 自带；CI 侧 `playwright install --with-deps chromium`） |
| 依赖产物 | `apps/vscode/dist/webview/`（`pnpm build:vscode` 产出，不入库） |
| 运行入口 | `pnpm --filter @bhxch/vviewer-vscode e2e`（包内 `e2e` 脚本 = `playwright test --config playwright.config.ts`）——CI job 与本地门禁同一条命令；**跑前须有产物**（`pnpm build:vscode`），否则套件的产物守卫即报错 |
| locale | webview locale 跟随 `navigator.language`（headless chromium = en-US → **en 目录**）→ 断言文案用英文 |

### 4.2 夹具与 mock 数据

| 夹具 | 内容 | 场景 |
| --- | --- | --- |
| 夹具页 `apps/vscode/e2e/fixtures/webview.html` | `<div id="vv-root">` + `acquireVsCodeApi` 桩（**同一对象**：`postMessage` 留痕到 `window.__vvHostMessages`、`getState`/`setState` 留面）+ `<script type="module" src="/main.js">`（**绝对路径**） | 全部 |
| 冒烟文档 | `# Smoke Document` + 正文段 + `## Second Section` + 相对链接 `[other document](./other.md)` + 外链 `[example site](https://example.com/docs)` | VSW-03~07 |
| init 消息 | `doc`（`smoke.md` / `/workspace/smoke.md` / 字节长度 / `languageId: 'markdown'`）、`theme`（light）、`settings`（`highlightEngine: 'plain'`、`diagramMode: 'off'`、其余缺省）、`assets`（**11 个 URL 字段全部改写为本次 origin**；`grammars` 表置空）、`toc.collapsed` | 全部 |
| 宿主桩回执 | `file-stat`（VSW-06：`{exists: true}`，触发 navigate 分支） | VSW-06 |

### 4.3 边界与注意事项

1. **只覆盖 webview 侧**：宿主侧需真 VSCode API，本域不覆盖（`apps/vscode/test/` 的既有 vitest
   兜底其 vscode-free 纯函数面）。
2. **不覆盖 tree-sitter / diagram 引擎面**：首版装置取 `plain` 档 + `diagramMode: 'off'` →
   不起 worker、不加载 wasm → 装置面不依赖 grammar 资产在位（CI 侧构建产物需要，但断言面不需要）。
3. **不覆盖 markdown 全渲染器族**：本域只验 markdown 一族的入口链路（其余八渲染器的选路与
   渲染细节由包内 vitest 覆盖）。
4. **不入全局消费面清单**：`apps/vscode/dist/webview` **不**进 `tools/check-e2e-surfaces.mjs` 的
   `CONSUMER_SURFACES`——e2e-prep / e2e 两个 job 既不构建 vscode、也不下发任何 vscode 产物，
   加进去即让它们「缺件即红」；改由本域的 CI job 就地断言 `test -d apps/vscode/dist/webview`
   （与 e2e-server job 的 `test -x` 同款）。
5. **不入 web 侧用例守恒口径**：`apps/web` 的 `e2e-list-guard.mjs` 守恒面只覆盖
   `apps/web/e2e`；本域走独立 config，**不计入** `apps/web/e2e` 的 files 计数（spec §13.2 明载）。
6. **产物不入库**：`apps/vscode/dist/` 与 `apps/vscode/out/` 在 `.gitignore` 内；本域的
   playwright 产物（`apps/vscode/test-results/`）亦已忽略。
7. **本域自带的缺陷面**：相对链接「存在则切文档 / 缺件则提示条」两条分支中，本域只钉**存在**
   分支（VSW-06）；缺件分支（宿主回 `exists: false` → 顶部提示条）留后续场景补。
