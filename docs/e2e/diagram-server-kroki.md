# 图表 server 模式与 kroki 代发 e2e — 场景（P3 服务端图表收口）

> 来源：plan `.superpowers/sdd/2026-10-23-renderer-lang-override-p3-server-types/`（Task 9）。spec 依据：`docs/superpowers/specs/2026-10-23-renderer-lang-override-markpad-alignment-design.md` §8（图表 server 模式、/api/compute/diagram、/api/kroki 服务端代发、krokiVia 设置与能力协商）+ §9.2（mermaid 主题即时重画，Task 7 承接）+ §10（kroki 类型扩容 30 类与新 CDN 引擎，DSV-04/06 为 Task 8 申报的真网承接）。服务端契约单测面（diagrams.rs/kroki.rs/core）不在本档——此处只收浏览器端到端面。
>
> 脚本：`apps/web/e2e/b-diagram-server-kroki.spec.ts`（DSV-03/04/06 + T7，默认通道双 project）与 `apps/web/e2e-server/b-diagram-server-kroki.spec.ts`（DSV-01/02/05，server 通道 chromium）。旧锚承接：`b-settings-center-deep.spec.ts` SC-10（30 类扩容后网格行数锚 18→30 + diagrams 节落盘 toEqual 补全五键，见 §5）。官方服务器档续编（DSV-07a/b、08~10，07 = DM-11/12 落库承接拆行）见 §2 末节，实现锚 fd0987f/e43080a，现状脚本 `apps/web/e2e/b-md-diagrams-deep.spec.ts`。md 围栏域 math 失败终态续编（DM-13 = DIA-CHAIN-01，2026-11-20「修产品 + 翻断言」轮）见 §2 末节末段。

## 1. 目的与来源

Task 4（b-compute-diagrams.spec.ts）已锚「服务端 markdown 后处理」面（整篇远程、契约 div 接回 wrapper）；本轮补齐 spec §8 的另外两个消费面与两个能力协商 UI 面：

1. **按语言 server 模式**（DSV-01）——客户端管线 `effectiveModeOf` 经 health `diagrams` 子集能力协商后单围栏 POST `/api/compute/diagram`，与 Task 4 的整篇 `/api/compute/markdown` 路径互斥可辨（`data-md-diagram-wrapped` 指纹只在后处理路径出现）；
2. **krokiVia=server 代发**（DSV-02）——kroki 型围栏从 img 直发改走 `/api/kroki` 内联 svg，kroki-proxy 能力缺失自动回落 img（DSV-03b）；
3. **能力协商 UI 面**（DSV-03a/DSV-05）——未连接「服务端代发」option disabled ↔ 已连接 enabled，graphviz 行「服务端」档的有无（注册表 `server` 旗标投影）；
4. **§10 新引擎真网面**（DSV-04/06）——wavedrom 默认 local 与 d2 显式 local 档的 CDN 引擎真渲染（T8 台账申报的承接项）；
5. **T7 承接**（§9.2）——mermaid 主题设置切换即时重画已打开文档。

## 2. 场景清单

### server 通道（`playwright.server.config.ts`，release 二进制；拓扑 b-compute-diagrams 同款：webServer :4174 不参与，spec 内 beforeAll spawn 同源实例 :4186 `--compute --kroki-host http://127.0.0.1:4187`，afterAll stop）

| 编号 | 前置条件 | 步骤 | 期望 | mock 策略 |
| --- | --- | --- | --- | --- |
| DSV-01 | 同源连接（computePolicy=local + diagrams.modes.graphviz='server' 经 localStorage 预注入） | 打开含 ```dot 围栏的 md | ① 真实 `POST /api/compute/diagram` 发生且 200（response 观测 + poll）；② `.md-diagram-view svg` 可见；③ `[data-md-diagram-wrapped]` 计数 0（证非 Task 4 的 markdown 后处理面）；④ 状态栏「渲染: 本地」（正文留本地，仅单围栏走服务端） | 无需 mock（layout-rs 真实引擎；服务端原生集 graphviz/svgbob） |
| DSV-02 | 同源连接（computePolicy=local + diagrams.krokiVia='server'） | 打开含 ```plantuml 围栏的 md | ① `POST /api/kroki` 200；② **mock 上游命中台账**：路径 `/plantuml/svg` + body 含源码原文（core kroki.rs raw 透传语义）；③ 视图 `[data-vv-diagram="kroki-proxy"] svg` 内联可见、`img` 计数 0 | **`--kroki-host` 指 spec 内自起 node http mock 上游**（见 §3） |
| DSV-05 | 同源连接（默认设置） | 打开设置中心 → 图表组 | 「Kroki 通道」select：client 值、「服务端代发」option `toBeEnabled`（DSV-03a 的对照面）；`graphviz 渲染模式` 行含 `server` option、`plantuml 渲染模式` 行无（`t.server` 旗标 UI 投影） | 无需 mock |

### 默认通道（`playwright.config.ts`，chromium + mobile 双 project；vite preview :4173）

| 编号 | 前置条件 | 步骤 | 期望 | 依赖网络 |
| --- | --- | --- | --- | --- |
| DSV-03a | 不连接（默认通道无服务端） | 打开设置中心 → 图表组 | 「Kroki 通道」select 值恒 client；「服务端代发」option `disabled`（HTMLOptionElement.disabled JS 属性 + disabled 属性双锚——`toBeDisabled` 对 `<option>` 的可禁用面实测不稳定，勿改回） | 否 |
| DSV-03b | localStorage 预设 krokiVia='server'（无连接 = krokiProxy=false）+ `page.route('**/plantuml/svg/*')` fulfill svg | 打开 ```plantuml 围栏 md | 回落面：`img[src^="https://kroki.io/plantuml/svg/"]` 可见（client 直发）；`[data-vv-diagram="kroki-proxy"]` 计数 0（能力缺失不得走代发——pipeline.ts appendKrokiImg 分叉头部 catch 语义） | 否（全 mock） |
| DSV-04 | 真网可达（探测 `page.request.get('https://cdn.jsdelivr.net/', {timeout: 3000})` 失败即 skip——CDN-01 同策略） | 打开 ```wavedrom wavejson 围栏 md | `.md-diagram-view svg` 可见（120s 上界）；无 `md-diagram-error`；kroki.io 请求为零（CDN 成功即不降级） | 是（skipIf offline） |
| DSV-06 | 真网可达（同上）+ localStorage 预设 `modes.d2='local'` | 打开 ```d2 围栏 md | `.md-diagram-view svg` **first()** 可见（180s 上界——@d2lang/d2 wasm 11.5MB）；无错误态；kroki.io 请求为零 | 是（skipIf offline） |
| T7 | localStorage 预设 themeMode=light；`page.route('**kroki.io/**')` abort（mermaid 本地引擎，环境无关） | 打开 ```mermaid 围栏 md → 出图后走设置中心 UI 管线（图表组 → Mermaid 主题 forest → 应用） | 重画锚：svg 根 `id="md-mermaid-N"`（diagramEngines `mermaidSeq` 每渲染递增）poll 必异于初始 id；重画后 svg 可见、`[data-mermaid]` 锚保留、无错误类 | 否 |

### 官方服务器档（2026-10-30 续编，DSV-07 落库承接 + DSV-08..10）

> 实现来源：fd0987f（kroki 失败回落官方服务器 fallback 档）+ e43080a（official 升渲染模式显式第五档，注册表旗标 `officialServer`）。契约锚：注册表 `packages/vviewer-render-diagram/src/markdown/diagrams.ts:42-43`（plantuml/c4plantuml 双类型 officialServer:true）、降级链 `packages/vviewer-markdown/src/pipeline.ts:441-472`（appendKrokiImg error → fallback 档判据）与 `:504-529`（official 直连 + official→kroki 降级）。现状脚本：`apps/web/e2e/b-md-diagrams-deep.spec.ts`（2026-11-03 落 Playwright：DM-11/12 双号标题 `:389`/`:421` + DSV-08/09/10 新锚 `:451`/`:495`/`:538`，全 route mock 离线）——本节把两场景行落库（此前 docs/e2e 无 DM-11/12 行，补 §3.2「docs/e2e 统一依据」口径缺口），DSV-08..10 为同族新锚。**编号备案（README §3.2 条 3 后缀约定）**：DSV-07 为「DM-11/12 落库承接」行动号，其行为面拆两行落——DM-11 = DSV-07a（现状脚本既有锚的文档行）、DM-12 = DSV-07b（同前），落 Playwright 时标题 `DM-11 (DSV-07a)`/`DM-12 (DSV-07b)` 双号反查；DSV-08..10 为独立新号。

| 编号 | 前置条件 | 步骤 | 期望 | 依赖网络 |
| --- | --- | --- | --- | --- |
| DM-11（= DSV-07a 落库行） | 默认通道（无服务端）；`page.route` 按 host 分路由：kroki.io 404 + plantuml.com fulfill svg | 打开 ```plantuml 围栏 md | fallback 档成功跳：`img[src^="https://www.plantuml.com/plantuml/svg/"]` 可见且 src 匹配官方编码字母表（`[0-9A-Za-z_-]+$`）；`.md-diagram-error` 不在场、toggle 留「源码」 | 否（全 mock） |
| DM-12（= DSV-07b 落库行） | localStorage 预设 `modes.plantuml='official'`；kroki.io abort 兜底（误回落必被计数锚抓到）+ plantuml.com fulfill svg；kroki 请求计数器 | 打开 ```plantuml 围栏 md | 显式第五档直连：官方 URL img 可见出图、无错误卡；kroki.io 请求计数 **0**（通道纯净性） | 否（全 mock） |
| DSV-08 | DM-12 同款（`modes.c4plantuml='official'`）+ c4plantuml 围栏（```c4plantuml，官方 stdlib 内置 C4 同语法族） | 打开该 md | c4plantuml 直连官方 URL 出图（注册表 officialServer 双类型之二，diagrams.ts:43）；无错误卡、kroki 零请求——现 e2e 仅 plantuml 一类型锚，同族第二类型零锚 | 否（全 mock） |
| DSV-09 | localStorage 预设 `diagrams.krokiHost` 自建（非 `https://kroki.io` 任意值，如 `http://127.0.0.1:9`）；`page.route` 拦该自建 host 的 `/plantuml/svg/*` 404；官方 host 请求计数器 | 打开 ```plantuml 围栏 md | 隐私防线（fd0987f 双判据之 host 门，pipeline.ts:461-465：krokiHost 须等于公共默认才回落）：直落错误卡、文案为**单跳**形态「kroki 渲染失败（plantuml）」（非「kroki 与官方服务器渲染失败」两跳文案）；官方 URL **零请求**（自建服务端指定的源码不得静默扩散到第三方）；源码同展兜底在场 | 否（全 mock） |
| DSV-10 | DM-12 预设 + 官方 host 请求计数器 + 路由反转：plantuml.com 404 + kroki.io fulfill svg | 打开 ```plantuml 围栏 md | 降级链 official→kroki 成功跳（pipeline.ts:515-522：official img error → appendKrokiImg）：`img[src^="https://kroki.io/plantuml/svg/"]` 接管出图、无错误卡；**官方 URL 请求计数恰 1**（official 跳确曾发生——effectiveModeOf 静默降级路径下 kroki img 同样可见，唯此计数锚可甄别）；toggle 留「源码」（DM-01 只锚双跳全败错误卡终态，本锚补中间成功跳） | 否（全 mock） |

DSV-08..10 与 DM-11/12 同离线稳定（全 route mock）；DSV-09 的自建 krokiHost 走浏览器 img 直发通道（client 通道，`page.route` 可拦——与 DSV-03b 同理；服务端代发 krokiVia=server 的 host 来自部署侧 `--kroki-host`，不经浏览器栈，见 §3 记档）。

### md 围栏域 math 失败终态（2026-11-20 续编，DM-13 = DIA-CHAIN-01）

> 落点：`apps/web/e2e/b-md-diagrams-deep.spec.ts`（DM 域文件，续 DM-13；双号理由见 spec M7：DIA 族注册表去掉了 math，`.math` 文件进不了图表渲染器 → 无文件域载体，双号写法有仓库先例 `DM-11 (DSV-07a)` / `DM-12 (DSV-07b)`）。
>
> **本轮是「修产品 + 翻断言」**（spec §2.3 反目标：不得为了让 e2e 变绿而弱化产品语义）。缺陷面（spec E7 / §9.3）：md 围栏域 math 的失败终态此前只有 `md-diagram-error` 类 + **源码原文**（无失败原因文案），CSS（`packages/vviewer-markdown/src/markdown.css` 的 `.md-diagram-view.md-diagram-error`）把它渲染成灰字等宽块——观感与源码块几乎一致，用户看不到「为何失败」。文件域的对应终态（`packages/vviewer-render-text/src/diagramFile.ts` 的 `showSourceFallback(reasonText(e))`）是**带原因的**。
>
> 本轮处置：**对齐文件域**——md 围栏域 math 失败终态补失败原因文案（`reasonText(e)` 形态，katex ParseError 的 message 原样上屏）+ 错误卡视觉（danger 语义色 + 卡片框），**不回落源码块**（原文仍在源码面板，经 toggle 手动切换查看；错误卡与源码两态不同时展开）。
>
> 翻转面（改产品导致的断言变更，逐条登记）：包单测 `packages/vviewer-markdown/test/pipeline.diagrams.test.ts` 的 math 失败用例由「错误卡含源码原文」翻成「错误卡含失败原因 + 源码面板仍 hidden + toggle 在场 + 错误卡不含源码原文」。**不翻**：kroki / official 两张错误卡的文案（`kroki 渲染失败（plantuml）` / `kroki 与官方服务器渲染失败（plantuml）`）与「错误卡 + 源码同展」语义不变，DM-01 / DSV-09 / MD-05 断言照旧。

| 编号 | 前置条件 | 步骤 | 期望 | 依赖网络 |
| --- | --- | --- | --- | --- |
| DM-13（= DIA-CHAIN-01） | 默认通道（无服务端）；`page.route` 拦 `**kroki.io/**` abort + kroki 请求计数器；**不注入 settings**（math `defaultMode='local'`、`local=true`；web 端未注入 `allowRemote`——该契约只在 vscode webview 用 → 不走外联闸分支，`pipeline.ts` 的 `allowRemote === false` 分支不成立） | 打开含 ```math 围栏（`\notacommand`，**内容型失败零 mock**：katex `throwOnError` 抛 ParseError）的 md | ① 图内错误卡 `.md-diagram-view.md-diagram-error` 可见；② **失败原因文案在场**（本轮产品改动面：katex ParseError 的 message 原样上屏，含 `KaTeX parse error` 且指向出错命令）；③ `.md-diagram-view img` 计数 0（math 无 krokiType → 不降级 kroki img）；④ kroki.io 请求计数 **0**（链未发任何外呼）；⑤ `.md-diagram-source` 仍 hidden（**不回落源码块**）；⑥ `.md-diagram-toggle` 计数 1（仍可手动切源码——区分「不回落源码块」与「没有源码」两态）；⑦ `.vv-error-card` 计数 0（终态是图内错误块，不是全局错误卡） | 否（零外呼） |

路径 B（拦 katex chunk 让 `import('katex')` reject）**不用**：katex 是同源 chunk，`page.route` 对经 SW 的同源 chunk 拦截不可靠（DM-03 注释已记）。

## 3. mock 策略记档（kroki 上游）

**page.route 拦不到 kroki.io 上游请求**：DSV-02 的出站段是 vviewer 服务端进程的 reqwest 请求，不经过浏览器网络栈——`page.route('**/kroki.io/**')` 只能拦浏览器侧（img 直发）请求。上游离线模拟的唯一通道是**部署侧配置**：`--kroki-host http://127.0.0.1:4187` 指向 spec 内自起的 node http mock（POST `{lang}/svg` 恒 200 `image/svg+xml`，每轮必重建、不幂等复用——无探测端点）。该形态顺带真实穿过 SSRF 防线（host 只来自部署侧、lang 白名单、raw 源码透传——core kroki.rs 语义），mock 侧命中台账（路径+body）是转发链发生的直接观测面。

前端消费面单独离线验证不依赖上游：DSV-03b 直接拦 `/plantuml/svg/*`（浏览器 img 面）；DSV-02 的前端消费断言（kroki-proxy 容器内联 svg 非 img）在 mock 上游应答上成立，与真实 kroki 应答同构（均为 svg 文本）。

## 4. 夹具与断言锚

| 夹具 | 规格 | 用于场景 |
| --- | --- | --- |
| `dsv-01-server-mode.md` | 标题+段落+```dot `digraph { dsv -> ok }`（server 单测同款最小 digraph） | DSV-01 |
| `dsv-02-kroki-proxy.md` | 标题+```plantuml `Alice -> Bob: dsv` | DSV-02 |
| `dsv-03-fallback.md` / `dsv-04-wavedrom.md` / `dsv-06-d2.md` / `t7-mermaid-theme.md` | 默认通道 spec 内联构造（injectDir，不落 samples） | DSV-03b/04/06/T7 |
| `dd-11-official-fallback.md` / `dd-12-official-mode.md` | ```plantuml `@startuml A -> B @enduml` 围栏（`b-md-diagrams-deep.spec.ts` 内联构造，同款不落 samples） | DM-11/12 |
| `dsv-08-c4-official.md` / `dsv-09-selfhost-nofallback.md` / `dsv-10-official-failover.md` | ```c4plantuml / ```plantuml 最小围栏（官方档续编，构造同 dd-1x 先例） | DSV-08/09/10 |
| `dd-13-math-fail.md` | ```math `\notacommand` 围栏（内容型失败：katex `throwOnError` 抛 ParseError；`b-md-diagrams-deep.spec.ts` 内联构造，同款不落 samples） | DM-13 |
| wavedrom wavejson | `{"signal":[{"name":"clk","wave":"p..."},{"name":"dat","wave":"x3.4x","data":["A","B"]}]}`（经典入门样例裁剪） | DSV-04 |
| d2 源 | `x -> y`（最小有向边） | DSV-06 |
| mock 上游应答 | 最小 `<svg><rect/></svg>`（data-* 是否穿过客户端 sanitize 不进断言面） | DSV-02 |

断言锚对照（源码契约）：模式解析与降级链 `packages/render-text/src/markdown/pipeline.ts`（`effectiveModeOf` 能力协商 / `renderServerDiagram` / `renderKrokiViaServer` / `appendKrokiImg` 分叉头部）；能力注入 `apps/web/src/lib/viewer.ts`（setDiagramOptions 闭包现读 `loadCapabilities`/`loadDiagramCapabilities`）；UI 面 `apps/web/src/lib/settings/DiagramsSection.svelte`（krokiProxy 挂载时读会话缓存）；服务端端点 `server/src/routes/compute.rs`（diagram 双 400）/`server/src/routes/kroki.rs`（proxy）；转发纯逻辑 `server/core/src/kroki.rs`（`{host}/{lang}/svg` 拼接、lang 白名单、raw 透传）；mermaid 重画 `packages/render-text/src/markdown/markdownRenderer.ts`（per-instance `vv:diagram-settings-applied` 监听）+ `packages/render-text/src/markdown/diagramEngines.ts`（mermaidSeq id 计数器）。

## 5. 旧锚承接明细

| 锚 | 扩容/新增前 | 承接后 |
| --- | --- | --- |
| SC-10（b-settings-center-deep，默认通道） | 模式网格 `toHaveCount(18)`；落盘 `toEqual({ krokiHost, modes })` 两键 | spec §10 扩容后注册表 30 类——`toHaveCount(30)`；diagrams 节落盘含全形五键（§8.3/§9.2 起 krokiVia/mermaidTheme 恒默认归一值、renderers 空 = 注册表默认），toEqual 补全 `{ krokiHost, krokiVia: 'client', mermaidTheme: 'auto', modes, renderers: {} }`。全量门禁实跑暴露（实锤 30≠18 一处红），断言口径同步，产品代码零改动。2026-10-24 CI 收口补笔：mobile project 下 graphviz 行 `vv-diagram-mode-lang` 被 0 宽折叠（双 select 行在 ≤600px 半宽列放不下，flex:1 min-width:0 标签挤没）——app.css 网格 ≤600px 降单列（产品响应式修复，本轮唯一产品代码变更） |
| SRV-01（t-srv）/SRV-02（b-server-file-service）/CMP-01/2（t-cmp，server 通道） | health `capabilities` 断言 `['file-server']` / `['file-server', 'compute']` | §8.2 起 `kroki-proxy` 恒宣告（core/health.rs：`[file-server, kroki-proxy]`，compute 尾部追加为三元素）——五处 toEqual 同步。实跑暴露，断言口径同步，产品代码零改动 |
| SRV-08（b-server-file-service，server 通道） | 非法 Range 两 case（越界/非数字）同断 `Content-Range: bytes */size` | 8c5fe16（台账 1-2）起双重故障分诊：语法非法在 stat 前即 416（size 未知 → RFC 9110 §14.4 `bytes */*`）、起点越界语法合法 → `bytes */size`——按形态分拆断言。实跑暴露，断言口径同步，产品代码零改动 |
| 服务端图表③（b-compute-diagrams，server 通道） | viz 失败降级 kroki img 依赖真网 kroki.io 快速报错落错误卡 | 本环境浏览器网络栈对 kroki.io 黑洞（连接挂起，img 无 onload/onerror，实测 3 分钟无终态）——abort kroki（`**/kroki.io/**`）确定性令 img error 落错误卡（MD-04 同款注记），锚定「local 接手失败→错误卡+原文」本意。环境依赖定态化，产品代码零改动 |

## 6. 未覆盖面记档

- **graphviz hpcc 渲染器真网 e2e（T6 申报候选）——已落地（P3 后续批次）**：viz-js 默认档已有本地出图面（b-md-diagrams/b-cdn-diagram-engines CDN-03），hpcc 档真渲染（@hpcc-js/wasm-graphviz CDN 加载→Graphviz.load→layout）按 DSV-06 模式（settings 预设 `renderers.graphviz='hpcc'` + skipIf offline）由 `b-cdn-diagram-engines.spec.ts` **CDN-04** 收口（因果锚：renderers 设置 + @hpcc-js/wasm-graphviz CDN 请求在案排除 viz-js 默认档巧合出图），场景记档见 `docs/e2e/cdn-diagram-engines.md` §2。
- **d2 默认 kroki 档**：defaultMode=kroki 的 img 直发面与 plantuml 同构（DSV-03b 已锚 kroki img 通道），不重复加。

## 7. md 域码目录与本域消费面（L6 Task 6，2026-11-28，M21）

vviewer-markdown 包错误结构化在本域的落点钉档（码单源 `packages/vviewer-markdown/src/errors.ts`，目录键 `errors.md.*` 双端 catalogs）：

| 码 | 上行面 | 求值通道 |
| --- | --- | --- |
| `md.server-not-connected` / `md.server-http-failed` / `md.server-no-svg`（renderServerDiagram 三 throw） | **降级链内部控制流**：server 分支 catch 改写 mode 重走 local/kroki，消息被吞不进 DOM——照 Task 5 `text.diagram-server-no-svg` 先例码化 + 上键（`md.server-no-svg` 与 render-text 双生码逐字节同文） | 无消费面（公共面不可观测）；目录键照落，与码单源对齐 |
| `md.kroki-server-not-connected` / `md.kroki-server-http-failed` / `md.kroki-server-no-svg`（renderKrokiViaServer 三 throw） | 同上：appendKrokiImg catch 回落 client img 直发 | 同上 |
| `md.kroki-failed` / `md.kroki-official-failed` / `md.official-failed`（resolveUiTexts 缺省文案函数产码，params {lang}） | **图内错误卡 face 直达**：kroki img error / official 两跳全败的 md-diagram-error 卡 | markdownDiagramErrorText 缝（Task 5 设缝，双端装配注入 core errorMessageOf）按 `errors.md.*` 求值；缝未注入（包独立消费）回落 raw message=code |

本域 e2e 锚（`b-md-diagrams-deep.spec.ts` dd-01「kroki 与官方服务器渲染失败（plantuml）」）**不翻**：zh 目录值与被替换的原缺省文案逐字节等价。highlightDefault.ts 三处 grammar 资产校验 throw 属 highlight 域剔除面（英文缺省不上键，判据见 `docs/e2e/code-highlight-degrade.md` §7）。
