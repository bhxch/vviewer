# CDN 直链图表引擎 e2e — 场景（P2 图表引擎收口 + P3 后续批次 hpcc 承接 + 残余收口批 8 引擎真网）

> 来源：plan `docs/superpowers/plans/2026-10-23-renderer-lang-override-p2-diagram-engines.md` Task 5。spec 依据：`docs/superpowers/specs/2026-10-23-renderer-lang-override-markpad-alignment-design.md` §6（四类图表 CDN 直链本地引擎 + 回退链 CDN→kroki→source）与 §7（svgbob 前端 wasm 引擎，唯一本地打包例外）。运行时回退链由 f807636 落地（local 引擎失败且有 krokiType 先降 kroki img，kroki img error 再落错误卡+源码）。CDN-04（graphviz hpcc 渲染器真渲染，spec §9.1 双渲染器）为 P3 后续批次承接 `docs/e2e/diagram-server-kroki.md` §6 留档候选落地。CDN-05（8 引擎真网经 routeRealPrefix Node 下发）为 2026-12-23 残余收口批 Task 15 按 `docs/superpowers/specs/2026-12-22-residuals-closure-design.md` §6.2 M-D7 处置落地。
>
> 脚本：`apps/web/e2e/b-cdn-diagram-engines.spec.ts`（CDN-01~05；CDN-05 为 8 个 test，chromium project）。旧锚承接（同 Task 5 收口，spec §6 翻转注记）：`b-md-diagrams-deep.spec.ts` DM-04/DM-06（vegalite kroki 断言面改经 settings 强制 kroki 保留）、`b-md-corpus-markpad.spec.ts` MC-29（demo_features 口径改「仍 kroki 型出 img + local 型出引擎产物」）/MC-35（console error 白名单补 cdn.jsdelivr.net 条目）。2026-10-24 CI 收口补注：语料组 mockExternalNoise 追加 jsdelivr abort（含 MC 循环全组接入）——CDN 直链引擎 +esm 模块图真网加载 27-30s 级顶穿 `.vv-markdown` 30s 时限（MC-15/29/35 CI 稳定挂），语料锚确定性走降级链，真网成功语义仍由 CDN-01 专锚；dbml 入册（P3）后 MC-28 计数 279→278、`.md-diagram` 3→4。

## 1. 目的与来源

四类图表（excalidraw/bpmn/vega/vegalite）defaultMode 由 kroki 翻转 CDN 直链本地引擎（jsdelivr `+esm` 精确版本，dist 零增量），svgbob 翻本地 wasm（构建期 `gen:svgbob-wasm` 产物入 dist）。翻转引入三个此前无浏览器端回归锚的资产面：

1. **CDN 引擎真网实渲染**（CDN-01）——T4 spike 用 jsdom 冒烟，真浏览器（真实 Worker URL 构造惰性路径、真实 DOM 度量）无锚；
2. **回退链两态**（CDN-02）——local 引擎加载/渲染失败的运行时降级（CDN→kroki→错误卡+源码）只有单测断 src 形态，img error 事件链是 jsdom 不派发的 e2e 专属面；
3. **svgbob 本地 wasm 出图**（CDN-03）——本地打包引擎的首个浏览器端锚，兼锚「local 默认成功路径零 kroki 请求」；
4. **graphviz hpcc 渲染器真渲染**（CDN-04，P3 承接）——spec §9.1 双渲染器的 hpcc 档（`renderers.graphviz='hpcc'` → @hpcc-js/wasm-graphviz CDN 加载→Graphviz.load→layout）此前无浏览器端锚，按 DSV-06 模式（settings 预设 + skipIf offline）落地。

## 2. 场景清单

公共环境：default 套件（chromium project）；注入通道 `injectDir + openTreeFile`（与 b-md-diagrams 同款，夹具内联构造，不另落 samples）。CDN-02/03/04 挂 `test.use({ serviceWorkers: 'block' })`——page.route 拦不到经 SW 的请求（DM-03 备案同源：SW runtimeCaching 的 jsdelivr CacheFirst 会吞掉拦截面），阻断 SW 保证请求必经页面网络栈，abort 才能确定性触发回退链；CDN-04 另需 SW block 使 @hpcc-js/wasm-graphviz 请求可被 `page.on('request')` 观测（经 SW fetch 的请求不进页面网络栈）。CDN-01 真网语义不 block。

| 编号 | 前置条件 | 步骤 | 期望 | 依赖网络 |
| --- | --- | --- | --- | --- |
| CDN-01 | 真网可达（探测 `page.request.get('https://cdn.jsdelivr.net/', {timeout: 3000})` 失败即 `test.skip`——GRF 域 VV_GRAMMAR_CDN 离线前科同策略；API request 不走页面 route/SW，探测不受拦截面污染） | 打开含 ```excalidraw 围栏的 md | `.md-diagram-view svg` 可见（120s 上界——@excalidraw/utils 包 18.74MB 含 react，慢网加载）；视图无 `md-diagram-error`；`page.on('request')` 过滤 kroki.io 为空（CDN 成功即不降级） | 是（skipIf offline） |
| CDN-02 第一跳 | `page.route('**/cdn.jsdelivr.net/**')` abort + `page.route('**/kroki.io/**')` fulfill svg（全 mock，离线稳定） | 打开同款 excalidraw 围栏文档 | 引擎动态 import 失败降级：`.md-diagram-view img[src^="https://kroki.io/excalidraw/svg/"]` 可见（回退链第一跳接管）；无 `md-diagram-error` | 否 |
| CDN-02 终点 | CDN+kroki 双 abort | 同上 | kroki img error 事件（真浏览器专属面）→ 错误卡 `.md-diagram-view.md-diagram-error` 可见且文案 `kroki 渲染失败（excalidraw）`（66afead 教训：失败态文案不得 hidden）；源码面板同展原文（`toContainText` 全 fixture）；toggle 留「图」可切回文案卡（DM-01 同构） | 否 |
| CDN-03 | 无 mock（本地 wasm 引擎，spec §7 唯一本地打包例外） | 打开含 ```svgbob 围栏的 md | `.md-diagram-view svg` 可见（构建期 gen:svgbob-wasm 产物）；kroki.io 请求为零（local 默认成功路径不触发运行时回退） | 否 |
| CDN-04 | 真网可达（CDN-01 同款 3s 探测 skipIf offline）+ localStorage 预设 `renderers.graphviz='hpcc'`（injectSettings，DM-04/DSV-06 先例） | 打开含 ```graphviz 围栏的 md | `.md-diagram-view svg` 可见（60s 上界——@hpcc-js/wasm-graphviz@1.30.0 wasm 内嵌单文件 820KB，加载 3-8s 量级）；无 `md-diagram-error`；kroki.io 请求为零（local 成功路径不降级）；**因果锚**：@hpcc-js/wasm-graphviz 的 CDN 请求在案（viz-js 为打包内嵌零网络面，请求在案即排除默认档巧合出图，renderers 设置与请求指纹双保险） | 是（skipIf offline） |
| CDN-05/\<type\>（8 型表驱动：excalidraw/bpmn/vega/vegalite/wavedrom/bytefield/dbml/d2） | 真网可达（**探测 realReachable**——realResources.ts Node 侧 fetchReal 10s、readProxyFromEnv 代理口径，不可达即 `test.skip` 并注明「不可达 skip 如实登记」；资源 404/渲染失败不 skip 由断言红灯）+ SW block（下发必须经页面网络栈）+ d2 型另需 `modes.d2='local'` 预设（defaultMode=kroki，DSV-06 同款）；**仅 chromium project**（Node 侧 fetchReal 缓存按 worker 进程隔离，mobile 复跑重复抓取 35MB+ 真字节纯浪费——b-real-resources 先例） | `routeRealPrefix(page, 'https://cdn.jsdelivr.net/', { timeoutMs: 120s })` 先挂下发面 → 打开含对应围栏的 md | `.md-diagram-view svg` **first()** 可见（d2 双 svg 外层背景板，DSV-06 同口径；各型上界 = 型超时-30s，excalidraw/d2 180s 其余 120s）；无 `md-diagram-error`；kroki.io 请求为零；**产物文本锚**（bpmn `S` / vega·vegalite 轴标 `A` / wavedrom `clk` / bytefield `A` / dbml `users` / d2 形状标签 `x`——引擎出空图即红；excalidraw 空 elements 无文本产物豁免）；**因果锚**（终态后取 route 命中台账）：本型自己的 jsdelivr 包名 token 在案（@excalidraw/utils / bpmn-js / vega-embed / wavedrom / bytefield-svg / dbml-renderer / @d2lang/d2） | 是（skipIf offline，Node 下发真字节；mobile skip） |

### skipIf 策略

- **CDN-01/CDN-04/CDN-05 是本 spec 的真网依赖用例**：执行环境无外网时 skip（CDN-01/04 探测 `page.request.get` 3s 超时判定；CDN-05 探测 realReachable 10s Node 侧判定），不假红。真网 CDN 实渲染无法用 mock loader 替代（产物 chunk 内生产 loader 为 `import(/* @vite-ignore */ url)`，mock 注入口 `__setCdnLoaderForTest` 仅单测可达，e2e 产物 chunk 内不可达）；CDN-05 的替代口径是 **routeRealPrefix 方案 B**（`docs/superpowers/specs/2026-12-21-e2e-real-resource-coverage.md` §3.1）：真实字节由 Node 抓取、经 page.route 下发，浏览器离线确定性而产品模块加载→渲染链真实贯穿。两探测口径在受限网络环境可分叉（CDN-05 可跑而 CDN-01/04 skip——3s 直连探测比 10s 代理感知探测严），skip 原因各自如实注明。
- **CDN-02/03 必须离线稳定**：回退链两态全 route mock（abort 不依赖真网——jsdelivr/kroki 请求在 SW block 下必经页面网络栈被 page.route 拦截）；svgbob wasm 本地打包无外网面。

## 3. 夹具与断言锚

| 夹具 | 规格 | 用于场景 |
| --- | --- | --- |
| excalidraw 最小 JSON | `{"type":"excalidraw","elements":[],"appState":{},"files":{}}`（spec Task 5 夹具口径；空 elements 亦须出图） | CDN-01/02、CDN-05/excalidraw |
| svgbob 最小盒图 | `+-->+` / `| a |` / `+<--+` 三行（`fence()` 构造，markdown-it fence 内容恒带尾换行） | CDN-03 |
| graphviz 最小有向图 | `digraph { cdn04 -> hpcc }`（server 单测同款 digraph 形态） | CDN-04 |
| kroki fulfill 应答 | 最小 `<svg>` body（与 b-md-diagrams SVG_BODY 同串） | CDN-02 第一跳 |
| bpmn 最小有效图 | 带 process + BPMNDiagram/Plane/Shape/DI 的完整 XML（`Start_cdn05` name="S"）——DIA-CDN-01 的空 definitions 走不通真渲染（bpmn-js importXML 对无 DI 包抛 no diagram to display 落回退链） | CDN-05/bpmn |
| vega/vegalite 单点 bar spec | vega-lite v5 schema + `values:[{a:'A',b:28}]` bar（轴标签 A 给文本锚；空 values 亦出图但零文本） | CDN-05/vega、/vegalite |
| wavedrom 经典样例裁剪 | `{"signal":[{"name":"clk","wave":"p..."},{"name":"dat","wave":"x3.4x","data":["A","B"]}]}`（DSV-04 真网同款源） | CDN-05/wavedrom |
| bytefield 最小盒 | `(draw-box "A" {:span 4})`（1.x 语法：宽度须属性表形态，cdnEngines.ts 注） | CDN-05/bytefield |
| dbml 单表 | `Table users {\n  id int\n}` | CDN-05/dbml |
| d2 最小有向边 | `x -> y`（DSV-06 真网同款源） | CDN-05/d2 |

断言锚对照（源码契约）：注册表翻转 `packages/render-diagram/src/markdown/diagrams.ts`（五类 `local: true, defaultMode: 'local'`）；回退链 `packages/render-text/src/markdown/pipeline.ts` `renderDiagramBlock`（`appendKrokiImg` 局部函数，local catch → krokiType 存在先降 kroki img → img error 落错误卡+源码）；CDN 引擎 `packages/render-diagram/src/markdown/cdnEngines.ts`（excalidraw `exportToSvg({ data })` 归一化重组）。

## 4. 旧锚承接明细（spec §6 翻转注记）

| 锚 | 翻转前 | 翻转后 |
| --- | --- | --- |
| DM-03（b-md-diagrams-deep） | graphviz 引擎 chunk 失败断言落 `md-diagram-error` 保留源码（错误卡终点） | 运行时回退（f807636）后 chunk 失败先降 kroki img——kroki 补 fulfill 确定性接管（离线稳定），断言改 kroki img 可见 + 无错误卡 + 无引擎 svg；mermaid 不受累与徽标/toggle 断言原样 |
| DM-04（b-md-diagrams-deep） | `vega-lite` 围栏断言 `img[src^="https://kroki.io/vegalite/svg/"]`（defaultMode=kroki 直走） | vegalite defaultMode 已翻 CDN local——krokiType 归一断言面（kroki 段 URL 形态）经 `injectSettings(diagrams.modes.vegalite='kroki')` 强制保留，离线稳定；dot/latex 别名断言不动 |
| DM-06（b-md-diagrams-deep） | vegalite kroki img 可见后切源码惰性高亮 | 同款 settings 强制 kroki（DM-04 未列而同病：真网下 local 出 svg 会使 img 锚翻红）；img→源码→惰性高亮断言链原样 |
| MD-04（b-markdown-html-docs-pipeline） | 非法 mermaid 块断言 `md-diagram-error` + 原文在视图内 | 非法块本地失败先降 kroki img——abort kroki（`**/kroki.io/**`）确定性令 img error 落错误态，不依赖真网往返时序；断言改错误卡文案 + data-mermaid 保留 + 原文同展于源码面板（66afead：失败态不得 hidden） |
| MC-29（b-md-corpus-markpad） | 「kroki 型 ×6（plantuml/vegalite/bpmn/svgbob/excalidraw/ditaa）经 fulfill 全部出 img」 | 口径改两组：仍 kroki 型 plantuml/ditaa ×2 出 img（fulfill）；local 型 svgbob 出本地 wasm svg（恒定）+ mermaid/graphviz/nomnoml svg + CDN 三类（vegalite/bpmn/excalidraw）「svg 或 img 终态产物」（真网 CDN svg / 离线降级 kroki img，网络无关）；`img` 总量计数不再钉 6 |
| MC-35（b-md-corpus-markpad） | console error 白名单 kroki/favicon/图片资源三条 | 补第 4 条 cdn.jsdelivr.net（离线/被墙环境动态 import 资源级失败属回退链设计内路径，非渲染缺陷；真网无命中） |

> 承接注：控制器承接清单原列 DM-04 + MC-29/35；DM-06、DM-03、MD-04 为全量门禁实跑暴露的同类旧锚（运行时回退/注册表翻转的同批后果），按同一注记口径一并收口——五处均为断言语义翻转，产品代码零改动。

## 5. 外联闸 `allowRemote=false` 登记（M-D9 残余腿，产品路径不可达——诚实登记非补锚）

`packages/vviewer-markdown` 的 `DiagramRenderOptions.allowRemote`（spec H T5，2026-11-14）是**包内
additive 缝**：`pipeline.ts` 两处消费（入口处 kroki/official/server 档强制落源码块；local 引擎失败
时不降级 kroki 直落源码块）。**产品装配零注入**——`apps/web/src/lib/viewer.ts` 的
`setDiagramOptions`（唯一生产侧注入器）无该字段，全仓 `rg allowRemote` 零 apps/web 命中：按 spec H
RF 1 兼容锚的设计（「apps/web 不注入该字段 → 缺省 undefined 路径逐字节不变」），该闸在产品路径
**不可达**，e2e 黑盒无入口（约束：不为死缝做产品改动开洞）。行为面由包内单测钉死
（`packages/vviewer-markdown/test/allowRemote.test.ts`：缺省 undefined 两分支既有链不变 + false 两
分支直落源码块、零 kroki URL 构造）。**触发条件**：未来装配把 allowRemote 接入 settings（如离线
偏好）时，按 CDN-02 同款拦截面（kroki abort 面 + 源码块断言）补 e2e 锚，矩阵同步翻 covered。
2026-12-23 残余收口批 Task 15（M-D9 处置「补锚 allowRemote=false 外联闸、DIA-X-06/10」）：DIA-X-06/10
已升格正式锚（见 `docs/e2e/diagram-file-renderers.md` §2）；本腿按约束如实登记为「产品路径不可达的
additive 缝，单测承载」。
