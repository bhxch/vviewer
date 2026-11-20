# grammar 资产分层链的多基合并与跳层 — e2e 场景（GRF 域续编）

> 来源：plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.3（grammar-multi-base 域，4 场景，续 GRF-09）。实现锚：`apps/web/src/lib/grammarLayers.ts`（三层资产解析链）、`apps/web/src/lib/cdnProfiles.ts`（`|` 分隔多基解析）、`apps/web/src/lib/highlightClient.ts`（CDN base 运行时解析 + 层装配）、`apps/web/src/lib/AppShell.svelte`（grammars 档位 diff → client 重建）。
>
> 编号段：**GRF-（续 09）**——GRF-01..08 已占用于 `apps/web/e2e/b-grammar-spa-fallback.spec.ts`（SPA-fallback 嗅探回归域）；`b-grammar-layers.spec.ts` 的两条用例标题为「分层链用例 N」，未占 GRF- 段。既有锚不重复布点：CDN 兜底正锚 / CDN 不可达降级归 `b-grammar-layers.spec.ts`，SPA-fallback 嗅探面归 GRF-01..08。
>
> 本域 spec：`apps/web/e2e/b-grammar-multi-base.spec.ts`（自包含；装置为本文件内独立副本，spec 之间不互相 import）。

## 1. 目的与来源

grammar 资产链是「同源 → 服务端 → CDN」三层逐层 fetch + **first-wins** 合并（`grammarLayers.ts:51-60` mergeGrammarLayers：同名语言以先命中层为准，`out[lang]` 已有则 `continue`；`:100-117` assembleGrammarLayers：candidates 顺序 same-origin → server → cdn-pN，逐层串行 `await fetchGrammarManifest`）。CDN 拆包多基（`cdnProfiles.ts:49-55` parseMultiBase，`|` 分隔）后，CDN 层由单层展开为 `cdn-p1..cdn-pN` 多层，每层各自持有 manifest + wasm 的 base。

本域补的是多基形态下四条**尚无浏览器端锚**的行为面：

- **first-wins 的可证伪形态**（GRF-09）：两层提供同一语言时，wasm 必须取自更近的同源层，CDN 侧该语言的 wasm 请求数**恰 0**——只断言「CDN manifest 可被请求」无法区分 first-wins 与 last-wins（两种实现下都恒成立），故改为**成对计数**（正端：同源 java.wasm 命中 ≥1 且请求 URL 的 host 为预览服 origin；负端：CDN 侧 java.wasm 命中恰 0）。
- **跳层的层间隔离**（GRF-10）：中间层失败（403）只跳过该层，后续层仍参与合并——「可用性优先于完整性」契约（`grammarLayers.ts:7-9`）的浏览器端锚。
- **多基合并的逐语言绑定**（GRF-11）：三语言各落一个子包，wasm 分别取自各自 base，跨包不混流——只断言「tree-sitter 生效」无法证明 base 绑定，故逐语言钉 base。
- **层装配的串行语义**（GRF-12）：多基层的 manifest 请求按 p1→pN 到达（到达序表达，禁 `Date.now` 跨进程时序断言——e2e 硬约定 §10）。

本域**不覆盖服务端层**：全部场景不连接服务器，`serverBase` 为 null → server 层不入列（`grammarLayers.ts:103`），故标题与断言只声称「两层对照」。

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；`test.use({ serviceWorkers: 'block' })`；每场景**先断掉构建期缺省 CDN 域**（default 档每次 `create()` 都真请求 `https://cdn.grammars.test/grammars/`——`highlightClient.ts:392` + `grammarLayers.ts:110-116`，不短路即违反零外网）；**abort 仍产出该域一条跳层 warn**（fetch reject → `grammarLayers.ts:82-84` catch），故所有 console 断言**一律按 host 分流**，禁止全局 warn 计数；跨源 mock 必须显式 `access-control-allow-origin: *`；wasm 字节经 `request.get('/grammars/<lang>.wasm')` 取同源构建产物（不读盘）；CDN 层一律走**设置中心 custom 多基**（`setGrammarCdnCustom`，自带应用，一步到位）——不用 unpkg 档（档位切换需额外设置步骤，漏步则 CDN 层请求根本不发、断言恒空）。

| 编号 | 前置条件 | 步骤 | 期望 | 备注 |
| --- | --- | --- | --- | --- |
| GRF-09 | 缺省 CDN 域 abort；同源 manifest mock **保留 java**（不剥离）；同源 wasm 计数并放行真实网络；`cdn-p1.test` mock manifest（提供 java）+ wasm（真实字节 + ACAO）；`setGrammarCdnCustom('https://cdn-p1.test/grammars/')`；注入并打开 `.java` 文件 | ① 读同源面 java.wasm 命中数与请求 URL；② 读 CDN 侧 java.wasm 命中数；③ 读状态栏与 `__vvLastHighlight*`；④ 读 CDN 侧 manifest 命中数 | **成对计数（可证伪）**：①同源 java.wasm 命中 **≥1** 且请求 URL 的 origin 为**预览服 origin**、路径为同源形态 `/grammars/java.wasm`；②`cdn-p1.test` 侧 java.wasm 命中**恰 0**（first-wins 被打破→改为 last-wins 时此处必然 >0 → 本条红）；③状态栏「高亮: tree-sitter」且 `__vvLastHighlightOk===true`、`lang==='java'`；④`cdn-p1.test` 的 manifest.json **可被请求**（层仍参与拉取，只是条目被同源抢先）；无错误卡片 | 两层对照（server 层未参与） |
| GRF-10 | 缺省 CDN 域 abort；同源 manifest mock 剥离 java/rust/python；custom 多基三段 `p1｜p2｜p3`；p1→java、p2 manifest **403**、p3→python（各 mock manifest + 对应 wasm）；注入并打开 `.py` 文件 | ① 读 console 中**含 `cdn-p2.test`** 的「skipping this asset layer」warn 条数；② 读状态栏与 `__vvLastHighlight*`；③ 读三域 python.wasm 命中数 | ①p2 跳层：该域 warn **恰一条**（按 host 分流，缺省层 abort 的 warn 不计入）；②p3 的 python 仍 tree-sitter 生效：`__vvLastHighlightOk===true` 且 `lang==='python'`、状态栏「高亮: tree-sitter」；③python.wasm 命中 **p3**（≥1），**p1 与同源各恰 0**（未回落）；无错误卡片、无未捕获异常 | 中间层跳层不阻塞后续层 |
| GRF-11 | 缺省 CDN 域 abort；同源 manifest mock 剥离 java/rust/python；custom 多基三段 `p1｜p2｜p3`；p1→java、p2→rust、p3→python（各 mock manifest + 对应语言 wasm，真实字节）；**一次注入**三个文件（.java/.rs/.py） | ① 逐个打开三个文件，每次读 `__vvLastHighlight*`（ok + lang）与三域该语言的 wasm 命中数 | **逐语言绑定 base**：java 的 wasm 命中 p1（≥1）、rust 命中 p2（≥1）、python 命中 p3（≥1），三者 `__vvLastHighlightOk===true` 且 lang 分别为 java/rust/python；**每个子包域不得收到其他语言的 wasm 请求**（跨包不混流：p1 零 rust/python、p2 零 java/python、p3 零 java/rust），同源亦零；状态栏「高亮: tree-sitter」、无错误卡片 | 三基合并 |
| GRF-12 | 缺省 CDN 域 abort；同源 manifest mock **剥离 java/rust/python**（CDN 各层是唯一来源——否则 first-wins 让 java 落同源层，p1 的 java.wasm 永不被请求）；custom 多基三段 `p1｜p2｜p3`（三个 manifest 均 200）；`page.on('request')` 记录 manifest 到达序；p1 的 manifest 应答**延迟 500ms**（撑开「p1 在途」窗口，用于并发否证） | ① 读三个子包 manifest 请求的**到达序**；② 读并发证据（p2/p3 是否在 p1 在途窗口内到达）；③ 读 p1/p2/p3 的 java.wasm 命中数 | ①三个 manifest 均被请求（各 ≥1），**到达序严格 p1 → p2 → p3**（到达序断言，禁 `Date.now` 跨进程时序断言）；②**并发证据为空**（p2/p3 的请求不得在 p1 在途窗口内到达——实现改为并发发起即红）；③p1 的 java.wasm 命中 ≥1、p2/p3 零命中；java 高亮成功（`ok===true`、`lang==='java'`） | 串行到达序 |

## 3. 验收行为

- **GRF-09（first-wins 的可证伪形态）**：验收判据是**成对计数**，不是「CDN 层参与了拉取」这类两面都成立的弱断言。正端（同源 java.wasm 命中 ≥1 且 URL 落在预览服 origin 的 `/grammars/java.wasm`）与负端（`cdn-p1.test` 侧 java.wasm 恰 0）**必须同时成立**：实现由 first-wins 改为 last-wins 时，负端必然 >0 → 红；实现若同源层条目缺失（回落 CDN），正端必然为 0 → 红。回归护栏：CDN 侧 manifest 仍被请求（层未缺席，只是条目被同源抢先）。
- **GRF-10（跳层的层间隔离）**：单层失败**只跳过该层**，不阻塞其余层——p2 的 403 产出一条跳层 warn（按 host 分流计数），p3 的语言照常 tree-sitter 生效且 wasm 取自 p3。回归护栏：python 的 wasm **不得**回落 p1/同源（若实现改为「首个失败即终止整链」，p3 永不被取 → 三域命中数全 0 → 红）。
- **GRF-11（多基合并的逐语言绑定）**：验收判据是**逐语言 base 绑定**——三语言的 wasm 分别命中 p1/p2/p3，且任何子包域都**不得**收到其他语言的 wasm 请求（跨包不混流）。回归护栏：三个语言各自的 `__vvLastHighlightOk===true`（不是「tree-sitter 生效」泛断言——泛断言在 wasm 错配时可能仍成立）。
- **GRF-12（层装配的串行语义）**：验收判据是**到达序**（p1 → p2 → p3）＋**并发否证**（p2/p3 不得在 p1 在途窗口内到达）。后者用「p1 应答延迟 500ms」撑开可观测窗口：若实现由逐层 `await` 改为并发发起，p2/p3 会在窗口内到达 → 并发证据非空 → 红；实现保持串行时并发证据恒空。
- **全域回归护栏**：本域全部场景**零外网**（缺省 CDN 域 abort + 跨域资产全 mock），且 console 断言一律按 host 分流——缺省层 abort 的那条跳层 warn 存在是预期行为，不计入任何场景的「恰一条」计数。

## 4. 环境与数据

### 4.1 环境表

| 项目 | 口径 |
| --- | --- |
| 套件 | default 套件（`apps/web/playwright.config.ts`：vite preview :4173，workers 3，retries 1）；spec：`apps/web/e2e/b-grammar-multi-base.spec.ts` |
| project | chromium + mobile（375×667）双 project 全跑，**无 desktop-only skip**（移动端树行点击经 `helpers.ts` 的 `openFile` → `drawer.ts` 抽屉适配；设置中心交互在 mobile 视口同样可用——`b-cdn-profiles` CDNP 域同款设备先例） |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；同源 grammar 资产面 `/grammars/manifest.json`、`/grammars/<lang>.wasm`、查询面 `/queries/<lang>/*.scm` 均由 preview 伺服真实构建产物） |
| 外网依赖 | **零外网**：每场景先 `page.route` abort 掉构建期缺省 CDN 域（`cdn.grammars.test`）；CDN 子包域（`cdn-p1/p2/p3.test`）全部 mock；wasm 字节取自同源构建产物 |
| SW | `test.use({ serviceWorkers: 'block' })` 强制（SW 的 `/grammars/*.wasm` 路径型 CacheFirst 经 fetch handler 放行的请求 `page.route` 拦不到——`b-grammar-layers.spec.ts:23-28` 已知边界；SW 屏蔽同时使主线程预热 `warmHighlightAsset` 不执行，wasm 加载面落在 worker 内 fetch） |
| 桌面跳过 | 无（四场景在 chromium 与 mobile 双 project 同参执行） |
| 用例时限 | GRF-09 / GRF-10 / GRF-12：`test.setTimeout(90_000)`；GRF-11（三文件 × 三语言引擎初始化）：`120_000`；高亮落定轮询 30s、跳层 warn 轮询 20s |

### 4.2 夹具构造

| 夹具 | 规格 | 用于场景 |
| --- | --- | --- |
| Hello.java | 短小 java 源（package + class + greet 方法；tree-sitter 与 hljs 均可识别） | GRF-09/10/11/12 |
| greet.rs | 短小 rust 源（`pub fn greet(name: &str) -> String`） | GRF-11 |
| greet.py | 短小 python 源（`def greet(name: str) -> str` + `__main__` 块） | GRF-10/11 |
| 同源 manifest | 从真实构建产物 `request.get('/grammars/manifest.json')` 读取后按需剥离语言条目（防硬编码漂移） | 全部 |
| 子包 manifest | `{ grammars: { <lang>: { file: '<lang>.wasm', aliases: [] } } }`（p2 在 GRF-10 为 403 + `forbidden` 体） | GRF-09/10/11/12 |
| 子包 wasm | `request.get('/grammars/<lang>.wasm')` 的真实字节，跨源 fulfill 补 `access-control-allow-origin: *` | 全部 |

### 4.3 边界与注意事项

1. **同源 manifest mock 的路由匹配限定 host**：用 `page.route` 的 URL 谓词（`url.origin === 预览服 origin && pathname 以 /grammars/manifest.json 结尾`），不用「负向前瞻排除 CDN host」的 glob 形态——本域有四个 CDN 域（缺省层 + p1/p2/p3），负向排除易漏写；谓词按 origin 精确分流，跨源清单归各子包 mock。
2. **Playwright 路由按注册逆序匹配**（后注册者优先）：子包域路由（`双星 + host + 双星`）后注册 → 优先于同源谓词路由命中，二者不互相顶替。
3. **console 断言一律按 host 分流**：缺省 CDN 域 abort 走 `grammarLayers.ts:82-84` catch，照样产出含 `cdn.grammars.test` 的跳层 warn；任何「恰一条」计数只对目标域成立，禁全局计数（否则该 warn 让「恰一条」类断言假红）。
4. **wasm 计数落在路由层而非 `page.on('request')`**：grammar wasm 由 tree-sitter worker 内 fetch（主线程预热依赖 `navigator.serviceWorker.ready`，SW 屏蔽下不执行），路由计数对 worker 请求同样可见（`b-grammar-layers` 的 CDN wasm 计数同款先例）。
5. **顺序断言用到达序**：GRF-12 以 `page.on('request')` 的 manifest 请求到达序表达 p1→p2→p3，并配「p1 应答延迟 500ms 撑开在途窗口」的并发否证；**禁 `Date.now` 跨进程时序断言**（e2e 硬约定 §10）。
6. **多文件场景一次注入**：目录源被替换，二次 `__vvOpenDirImpl` 注入不落树 → GRF-11 的三个文件在一次调用内注入。
7. **多基只走 custom 多基输入**：e2e 构建未注入 `VV_GRAMMAR_PACK_COUNT`（决策 D7）→ unpkg/cn 档运行时恒单基；层名 `cdn-p1..cdn-pN` 由 custom 多基的 base 顺序决定（`grammarLayers.ts:104-107`）。
8. **本域不在模块求值期读仓库树文件**（wasm 走 `request.get` 取构建产物）→ 无需在 `tools/check-e2e-surfaces.mjs` 的 CONSUMER_SURFACES 登记。
