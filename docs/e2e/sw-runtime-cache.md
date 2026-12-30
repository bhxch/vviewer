# SW 运行时缓存路由 e2e — 场景（SWR 域）

> 来源：`apps/web/vite.config.ts` 的 workbox `runtimeCaching` 路由表（:824-984）与 `genSwCleanup`
> 跨版本清理脚本（:123-169，构建期生成 `apps/web/static/vv-sw-cleanup.js` → 烘焙进产物
> `apps/web/build/vv-sw-cleanup.js`）。残余 A7（worker 图同源 wasm 路由）与残余 A8
> （env `VV_FOREIGN_ASSETS` 跨域镜像域路由）的 e2e 补强。
>
> 脚本：`apps/web/e2e/b-sw-runtime-cache.spec.ts`（SWR-ROUTE-01~13 / **SWR-ROUTE-16 / SWR-ROUTE-17** / SWR-TABLE-01~03 /
> SWR-MIRROR-01 / SWR-EXP-01 / SWR-CLEAN-01~03 / **SWR-DATA-01~02** / **SWR-AUTO-01** / **WTS-03**）。共享 helper（非 spec 文件）：
> `apps/web/e2e/sw-route-helpers.ts`（产物层路由解析器，见 §4.1）。既有锚（相邻域，未改动）：
> `m7.spec.ts:30`、`fix-pwa.spec.ts:59,87,107`、`t-pwa.spec.ts:206,230,251,263,303,352,550,649,736`。
>
> **落库形态**：SWR-CLEAN-01/02 两条缺陷锚**已修产品侧并转正式断言**（清理正则补入
> `vv-worker-wasm` 族，见 §3.1）；SWR-ROUTE-07 亦**已转正式断言**（服务端 fallback 收窄后
> 未知资产 404 不入缓存；cargo 集成锚守服务端契约，见 §3.2）；SWR-ROUTE-11 随 **L9 修复**
> 翻转为「同源 + 跨域三组 CDN 档全命中 vv-grammars- 族」（见 §1.2 缺口 6 终态）；其余 20 条
> 为常规断言。

## 1. 目的与来源

### 1.1 被测对象

`vite.config.ts` 的 `runtimeCaching` 数组按「先匹配先赢」（workbox 按注册顺序遍历路由，
首个命中者接管）排布运行时路由，全部 `CacheFirst`，`cacheName` 拼 `BUILD_REVISION`，
`cacheableResponse` 只收 200：

| 序 | urlPattern | cacheName 族 | maxEntries | 产品锚 |
| --- | --- | --- | --- | --- |
| 1 | `/\/grammars\/.*\.wasm$/` | `vv-grammars-` | 500 | :825-837（tree-sitter 语法 wasm） |
| 2 | `/\/web-tree-sitter\.wasm$/` | `vv-runtime-` | 4 | :838-850（web-tree-sitter runtime） |
| 3 | `/\/libarchive\/libarchive\.wasm$/` | `vv-runtime-` | 4 | :851-865（libarchive.wasm，与序 2 同族共用配额） |
| 4 | `/\/queries\//` | `vv-queries-` | 300 | :866-875（tree-sitter 查询 .scm） |
| 5 | `/svgbob_wasm_bg[\w.-]*\.wasm$/` | `vv-diagram-svgbob-` | 2 | :876-887（svgbob 前端 wasm） |
| 6 | `/\/_app\/immutable\/workers\/assets\/.+\.wasm$/` | `vv-worker-wasm-` | 8 | :888-903（**残余 A7**：worker 图同源 wasm） |
| 7 | `/^https:\/\/cdn\.jsdelivr\.net\/npm\/@file-viewer\/assets-/` | `vv-foreign-assets-` | 64 | :904-933（foreign 资产 CDN 直链） |
| 8 | `^<env 镜像 base>`（env 非空且为 http(s) 才生成） | `vv-foreign-assets-` | 64 | :45-51 + :942 展开 `FOREIGN_MIRROR_RUNTIME_CACHING`（**残余 A8**） |
| 9 | `/\/file-viewer-assets\//` | `vv-foreign-assets-` | 64 | :943-957（foreign 资产同源预留槽） |
| 10 | `^https:\/\/unpkg\.com\/<scope>\/vviewer-grammars-full-p<i>\/grammars\/[^?#]*\.wasm$` | `vv-grammars-` | 500 | GRAMMAR_CDN_RUNTIME_CACHING ①（:123-158，unpkg 档**逐包**一条；**L9**：锚 host 跨域路由，展开位 :963） |
| 11 | `^https:\/\/registry\.npmmirror\.com\/<scope>\/vviewer-grammars-full-p<i>\/latest\/files\/grammars\/[^?#]*\.wasm$` | `vv-grammars-` | 500 | 同上 ②（cn 档逐包，latest 重定向形态；漂移以 REV 轮换为限） |
| 12 | `^<env 基>\/[^?#]*\.wasm$`（`VV_GRAMMAR_CDN` 非空且为 http(s) 才逐基生成） | `vv-grammars-` | 500 | 同上 ③（default 档 env 镜像逐基，FOREIGN_MIRROR 先例形态） |
| 13 | `/^https:\/\/cdn\.jsdelivr\.net\/npm\/.*/` | `vv-cdn-engines-` | 48 | :975-982 附近（CDN 图表引擎通配，**必须排在 7/8 与 10-12 之后**——release 的 default 档 base 在 jsdelivr 域，通配先注册会把 grammar wasm 截进 vv-cdn-engines 配额；**该注册序由 SWR-TABLE-03 钉**） |

外加 workbox `NavigationRoute`（导航兜底，`navigateFallback: index.html`）与
`precacheAndRoute`（workbox precache 族 `workbox-precache-*`，非 vv-* 运行时族）。

**运行时 wasm 的更名（0.25 → 0.27）**：web-tree-sitter 0.27 的运行时 wasm 文件名由
`tree-sitter.wasm` 改为 `web-tree-sitter.wasm`（commit `2be93a1`）——序 2 的
`urlPattern` 与序 3 同族的 `static/` 静态资产随之改名，**路由表与产物面都只认新名**
（**WTS-03** 钉该不变量：旧名既不被任何运行时路由接管，产物面也不存在旧名 wasm 文件）。

**默认构建实有 11 条运行时路由**（序 8 的 env 镜像路由在 `VV_FOREIGN_ASSETS` 为空时不生成、
序 12 的 env 基路由在 `VV_GRAMMAR_CDN` 为空时不生成，`vite.config.ts:45-54,115-119`；
序 10/11 按 `VV_GRAMMAR_PACK_COUNT`（缺省 1）逐包展开）——缺省即 unpkg/cn 各 p1 共 2 条；
e2e/CI 构建注入 `VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/`（`apps/web/package.json`
`build:e2e` 与 `ci.yml:313` 同参）→ 12 条。

### 1.2 本域要补的缺口

1. **vv-worker-wasm 路由零锚**（残余 A7）：该族此前无任何 e2e 锚——路由删了、族名改了、
   被前面的规则截胡，都无人发现。
2. **foreign 资产 CDN 路由零锚**：序 7 与序 10 的**先后归属**（foreign 直链必须落
   `vv-foreign-assets-`、不得被 jsdelivr 通配规则吞进 `vv-cdn-engines-`）此前只有
   `apps/web/src/lib/foreignAssets.test.ts:126-139` 的**源码文本序**断言，无运行期锚。
3. **env 镜像域路由零锚**（残余 A8）：env 为空时不生成镜像路由，非空时生成一条与 foreign
   同族的镜像路由（base 经 `escapeRegExp` 转义为正则前缀）。
4. **已知产品缺陷（缓存卫生不变量在 A7 上失效）**：`genSwCleanup` 的 current 清单含
   `vv-worker-wasm`（:287），但 activate 里的删除正则漏了该族（:307
   `/^(vv-grammars|vv-runtime|vv-queries|vv-diagram-svgbob|vv-cdn-engines|vv-foreign-assets)-/`）
   → 旧 REV 的 `vv-worker-wasm-*` 缓存永久残留（BUG-60 的不变量在新增族上复发）。
   `apps/web/scripts/check-pwa-build.mjs:67-77` 只断言 cacheName **存在**、拦不住；
   `apps/web/src/lib/foreignAssets.test.ts:142-146` 只断言 current 清单含
   `vv-foreign-assets`、同样拦不住。
5. **缺陷 SWR-DEF-01（已修）**：真实后端曾对未知且非 `.scm`/`.wasm` 的路径返回 200 + index.html
   （`server/src/lib.rs` SPA fallback），而 `/file-viewer-assets/` 路由的
   `cacheableResponse` 只收 200（`vite.config.ts:943-957`）→ fallback HTML 被收进
   `vv-foreign-assets` 缓存，与 `vite.config.ts:946-949` 的注释承诺相悖。**已修**：服务端 SPA
   fallback 收窄为只对导航请求生效（Accept 含 `text/html`，`server/src/lib.rs`
   `serve_index`），非导航 fetch 的未知资产 URL 一律 404。实测口径与修复锚见 §3.2。
6. **跨域 CDN 档的路由归属**（M19/E10，P5 组三补齐；**L9 已修**，2026-11-29 commit 3bb4ab9）：
   grammar 既有路由是**路径型**规则（`/\/grammars\/.*\.wasm$/`，不锚 host），而 workbox
   `RegExpRoute` 对**跨域** URL 额外要求「匹配位置 index === 0」（同源只要求命中）→ CDN 档
   （unpkg / npmmirror）的 wasm 曾**不进任何 SW 缓存**（无离线能力）。**终态（修复落地）**：
   `vite.config.ts` 新增 `GRAMMAR_CDN_RUNTIME_CACHING` 锚 host 专用路由三组——① unpkg 档
   逐包 ② cn 档逐包（均 `^https://` 全字面前缀 + `.wasm` 判别后缀）③ default 档 env 逐基
   （`VV_GRAMMAR_CDN` 构建期非空时）——CacheFirst 共享 `vv-grammars-<REV>`（maxEntries 500
   与同源路由一致），展开区置于 jsdelivr 通配之前防截胡；latest 重定向形态的漂移以
   BUILD_REVISION 缓存名轮换为限；**custom 档不写路由**（自定义域构建期不可知，维持「在线
   直取不入缓存」既有拍板边界）。断言面三件套：SWR-ROUTE-11 翻转为「同源 + 三组跨域档全
   命中同族」、SWR-ROUTE-12 补 grammars custom 负对照、SWR-ROUTE-13 零外网活体（M41 spike
   实证 `context.route` 可拦 SW 回源请求，喂假 CDN + 断网取回）。
   **负向补强（SWR-ROUTE-16，2026-12-13）**：三件套只钉「wasm 命中」这一正面，`.wasm`
   **判别后缀**的负面此前零锚——`vite.config.ts:113-116` 明写「unpkg/npmmirror 上他包
   （含 unpkg 版本解析的 package.json / manifest.json 请求）不误收」，但后缀一旦被写宽
   （去掉 `\.wasm$` 或改成 `[^?#]*$`），manifest.json 会被当 grammar wasm 收进
   `vv-grammars-` 族（maxEntries 500 的 LRU 配额被清单文件挤占），**既有全部 e2e 断言仍绿**。
   SWR-ROUTE-16 补该形态的**运行期**锚：同 host 同包路径下的 manifest.json 由显式
   manifest 路由收进 `vv-grammars-*` 族、sibling queries/*.scm 入 `vv-queries-*` 族
   （spec 2026-12-24 §5.3 PWA 缓存访问过的 grammar/queries），而 package.json 等同前缀
   非白名单资源仍不被任何 `vv-*` 族收走（caches API 断言，零外网）。
7. **grammar 展开区 vs jsdelivr 通配的注册序零锚**（2026-12-13 补）：`vite.config.ts:114-120`
   明写「release 的 default 档 base 即 jsdelivr 域，故展开区必须置于 vv-cdn-engines jsdelivr
   通配**之前**（先匹配先赢，否则 grammar wasm 被通配截进 vv-cdn-engines 配额）」，但此前
   无任何断言守这条**顺序不变量**：e2e/CI 构建注入的 `VV_GRAMMAR_CDN` 是
   `https://cdn.grammars.test/grammars/`（与 jsdelivr 通配不冲突）→ 把展开区移到通配之后
   **e2e 与 CI 全绿**，而 release/pages 形态（default 档 base 在 jsdelivr 域）会把 grammar
   wasm 截进 `vv-cdn-engines` 的 48 条配额而非 `vv-grammars` 的 500 条（bpmn 等引擎分片
   被逐出、grammar 离线能力失效）。SWR-TABLE-03 补该锚：**产物层索引序**（展开区每条路由
   的注册索引严格小于 jsdelivr 通配路由的索引）+ **逐基首个命中族**（每个 grammar CDN base
   下的 wasm 首个命中路由归 `vv-grammars-*`；release 形态下 jsdelivr 通配同样匹配该 URL，
   该断言即成为顺序敏感断言）。
8. **运行时 wasm 更名的旧名残留零锚**（2026-12-14 补，WTS-03）：web-tree-sitter 0.25 → 0.27
   （commit `2be93a1`）把运行时 wasm 文件名由 `tree-sitter.wasm` 改为 `web-tree-sitter.wasm`
   ——**产物面与 SW 路由表都应只认新名**，但此前无任何断言守这条不变量。事故原型：CI 缓存
   旧 key restore 会把 0.25 的 `tree-sitter.wasm` 放回 `apps/web/static/`（该文件被
   `.gitignore` 的 `*.wasm` 通配排除，`git status` **看不见**），SvelteKit 静态目录自动拷贝
   → 产物里新旧两个 runtime 并存；产物侧与路由侧此前都无人报警。WTS-03 补该锚：
   **产物层**（路由表只认新名 + 三个目录面无旧名文件），零浏览器、零外网。

## 2. 场景清单

公共环境：chromium + mobile 两 project（场景不依赖视口，不做 project 跳过）。
**域特有装置**自建在本 spec 内（node:http 假静态服务器 + 合成探针 + 产物内 REV 改写），
不复用其它域的运行时装置——理由见 §2.3。**产物层路由解析器**（`parseRoutes` /
`resolveRoute` / `literalPrefix` + `RouteRow` 类型）是域无关的纯函数，2026-11-21 起抽到
共享 helper `apps/web/e2e/sw-route-helpers.ts`（**非 spec 文件** → Playwright `testMatch`
不收，不计入 `--list` 的 files 计数；helper 可跨 spec 导入、spec 之间不可互导——口径见
`docs/e2e/README.md` §3.2 第 7 条），见 §4.1。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| SWR-ROUTE-01 | 假静态服务器伺服 `apps/web/build`；SW 由产品自身注册（`+layout.svelte:13` registerSW） | 等 SW activated + controller 在位；fetch `/_app/immutable/workers/assets/swr-probe.wasm` 两次；再断网 fetch 一次 | 该 URL 恰好被 1 个 `vv-*` 缓存持有且族为 `vv-worker-wasm-*`；第二次 fetch 服务端命中计数**不增**（CacheFirst 命中，不再回源）；断网后仍 200（离线二次可用性） | 残余 A7 零锚 |
| SWR-ROUTE-02 | 同上 | fetch `/file-viewer-assets/swr-probe.wasm` | 恰好被 1 个 `vv-*` 缓存持有且族为 `vv-foreign-assets-*`（同源预留槽与 CDN 路由同族计账） | 缺口 2（同源侧） |
| SWR-ROUTE-03 | 同上 | fetch `/file-viewer-assets/swr-missing.wasm`（服务端 404）；再 fetch 同族 200 探针并等其入缓存 | 404 原样透传（status=404，不被 SW 拦成网络错误）；200 探针入缓存（证明 put 通道已跑通）；404 URL **不**被任何 `vv-*` 缓存持有（`cacheableResponse` 只收 200） | 路由族通用不变量 |
| SWR-ROUTE-04 | 同上 | 依次 fetch `/grammars/swr-probe.wasm`、`/web-tree-sitter.wasm`、`/libarchive/libarchive.wasm`、`/queries/swr-probe/highlight.scm`、`/_app/immutable/assets/svgbob_wasm_bg.swrprobe.wasm` | 每个 URL 恰好被 1 个 `vv-*` 缓存持有，族依次为 `vv-grammars-` / `vv-runtime-` / `vv-runtime-` / `vv-queries-` / `vv-diagram-svgbob-`（URL→族的唯一归属映射口径） | 既有路由映射回归 |
| SWR-ROUTE-05 | 真网可达（**用页面 fetch 探可达性**，非 200/失败即 `test.skip`——CDN-01/CDN-04 同策略） | ① no-cors fetch（opaque 应答）；② cors fetch（200 应答） | ① opaque（status 0）**不入**任何 `vv-*` 缓存（`statuses:[200]` 拒收 status 0）；② 恰好被 1 个 `vv-*` 缓存持有且族为 `vv-foreign-assets-*`（**不被 jsdelivr 通配路由截胡**） | 缺口 2（跨域侧）+ 跨域应答形态 |
| SWR-ROUTE-06 | 真网可达（同上，页面 fetch 口径） | fetch `https://cdn.jsdelivr.net/npm/lodash@4.17.21/package.json` | 恰好被 1 个 `vv-*` 缓存持有且族为 `vv-cdn-engines-*`（不被 foreign 路由截胡） | 缺口 2（跨域侧） |
| SWR-ROUTE-07 | 同上（**已转正式断言**） | fetch `/file-viewer-assets/swr-spa.js`（服务端 404——修复后契约：非导航 fetch 的未知资产由 Accept 收窄回 404）；再 fetch 同族 200 wasm 探针并等其入缓存 | 未知资产 fetch 应答 404；同族 wasm 探针入缓存（put 通道已跑通）；**404 不入 `vv-foreign-assets` 缓存**（`cacheableResponse` 只收 200，拒收 404） | **SWR-DEF-01（已修）** |
| SWR-ROUTE-08 | `apps/web/build/sw.js` 存在；真网 unpkg 可达（不可达即 skip） | 断言产物 `sw.js` 含 `registerRoute(/\/grammars\/.*\.wasm$/` 字面（grammar 路由是**路径型**规则、不锚 host）；再 fetch 真网 unpkg 档 wasm URL `https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`（**拆包档 `-p1` 后缀、无版本段**，形态对齐 `cdnProfiles.ts` 的 `unpkgGrammarsBases`；2026-11-21 订正——旧字面量 `…-full@0.1.1` 是单包 + 版本段形态，与实现不同形） | 产物字面断言成立（路由正则形态：路径型不锚 host）；真网可达则 200（不可达/页面 fetch 被 CORS 拒即 skip 软锚，不假红） | 缺口 6（路径型规则形态） |
| SWR-ROUTE-09 | 真网 unpkg 可达（同上，页面 fetch 口径） | fetch unpkg 域上**非** `/grammars/` 路径的资源 | 200 到页面（在线直取）；**不入任何 `vv-*` 缓存**（非 jsdelivr 域 + 非 grammars 路径 → 不命中任何路由） | 缺口 6（在线直取边界） |
| SWR-ROUTE-10 | 真网 jsdelivr 可达（同上，页面 fetch 口径） | fetch css 型预置字体切片的 jsdelivr URL（`@fontsource/noto-sans-sc@5.3.1/index.css`） | 200 到页面；**不入 `vv-cdn-engines-*`**（引擎通配规则的负向前瞻排除集派生于 fontPresets——css 型字体切片排除，避免挤占引擎 LRU 配额） | spec §7 负向前瞻排除 |
| SWR-ROUTE-11 | `apps/web/build/sw.js` 存在（**纯产物层**：无浏览器、无网络；**L9 修复后翻转**——原锚钉「跨域不入缓存」旧事实，随 3bb4ab9 翻转） | 按 workbox `RegExpRoute` 语义解析四形态 URL：同源 `${origin}/grammars/bash.wasm`；跨域 unpkg 档 wasm URL（`@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`）；跨域 cn 档 wasm URL（`registry.npmmirror.com/.../latest/files/grammars/bash.wasm`）；default 档 env 镜像基（从产物 define 字面读 `VV_GRAMMAR_CDN`，多基 `\|` 逐基） | 同源：**命中** grammar 路由且族为 `vv-grammars-*`（同源只要求命中，match.index 允许非 0）；跨域两档 + env 逐基：**命中锚 host 专用路由**且族为 `vv-grammars-*`（与同源同族计账），且命中行 `source` 必为 `^https://` 锚 host 形态（绕过跨域 index===0 门槛的机制本身——误删专用路由此断言红）；env 空构建无该路由（循环体自然零次，非失败） | 缺口 6（**L9 已修**：命题由「跨域不命中」翻转为「跨域命中同族」） |
| SWR-ROUTE-12 | 同上 | 解析 custom 档自定义域的**三条** URL（engines custom：`https://cdn.example.com/npm/<pkg>@<ver>/<path>/+esm`；foreign custom：`https://cdn.example.com/<资产路径>`；**grammars custom（L9 新增负对照）**：`https://cdn.example.com/grammars/bash.wasm`）＋三条对照（缺省档 jsdelivr 的 engines / foreign 两条 URL、同源 `/grammars/bash.wasm`） | custom 三条：**不命中任何路由**（在线直取不入运行时缓存——L9 锚 host 路由只覆盖 unpkg/npmmirror/env base 三组 host，自定义域必须漏网，防规则写宽成「unpkg 全站缓存」）；对照：缺省档 engines 归 `vv-cdn-engines-*`、缺省档 foreign 归 `vv-foreign-assets-*`、同源 grammar 归 `vv-grammars-*`（对照组防「null 断言恒空」——路由整体消失也会绿） | 缺口 6（custom 档在线直取语义） |
| SWR-ROUTE-13 | 假静态服务器伺服 `apps/web/build`；SW activated；`context.route` 喂假 CDN（`**/cdn.grammars.test/**` 本地 fulfill 200 wasm；default 档 base 由 build:e2e / ci.yml 同参注入 `https://cdn.grammars.test/grammars/`，真网不可碰）；**零外网** | 页面 fetch 假 CDN wasm URL `https://cdn.grammars.test/grammars/swrlive.wasm` 首取一次；随后撤喂（unroute）+ `setOffline(true)` 再 fetch 同 URL | 首取 200、请求归属 SW（`route.request().serviceWorker()` 非空——CacheFirst 由 SW 回源，M41 spike 结论的用例内自证）且 URL 恰被 1 个 `vv-grammars-*` 缓存持有；断网 + 撤喂后仍 200（**只可能来自运行时缓存**——L9「CDN 档 grammar 有离线能力」的活体证明） | **L9 已修**（M41 活体） |
| SWR-ROUTE-16 | 假静态服务器伺服 `apps/web/build`；SW activated；**多 host 假 CDN**（`context.route` 按 URL 谓词喂假应答：三档 host 由**产物路由表派生**——unpkg 逐包 / cn 逐包 / default env 逐基，逐包数与 scope 随构建变，锚不写死 host）；**零外网**（真网不可碰）；断言面一律 caches API | 每档 base 下 fetch 三种形态：`swr-route-16.wasm`（正向对照）、`manifest.json` 与 `package.json`（**同包路径**、与 wasm 只差后缀）、包根一层 `package.json`（unpkg「版本解析」请求形态） | ① 每档的 `.wasm` 恰好被 1 个 `vv-grammars-*` 族持有（**防空断言**：该档路由与族在场）；② 非 .wasm 探针**真的取到 200** 且正文为本地合成标记（证请求确实发出、未回源——否则「不入族」是空面恒真）；③ **manifest.json 形态的 URL 不出现在任何 `vv-*` 族**（遍历 `caches.keys()` 族名 + 各族条目 URL 集合）；④ CDN base 下的**非 .wasm** 条目零条；⑤ 逐个非 .wasm 探针**零持有者** | **`.wasm` 判别后缀被写宽**（`vite.config.ts:134` `grammarWasmPattern` 的 `[^?#]*\.wasm$` → `[^?#]*$`）时 manifest.json 被当 grammar wasm 收进 `vv-grammars-` 族（LRU 配额被挤占）→ ③④⑤ 红；grammar CDN 档路由整体消失 → ① 红（防负向断言恒空）；非 .wasm 请求未落地 → ② 红；族名/归属错位 → ① 红 |
| SWR-ROUTE-17（C-C9 补锚，2026-12-23 残余收口批） | 假静态服务器伺服 `apps/web/build`；**SW 启用**（产品自身注册通道）；`context.route` 双谓词假 CDN（同源 `/grammars/manifest.json` 下发**删 java** 后的真实产物清单；`cdn.grammars.test` 域下发含 java 的合成清单与**真实构建产物 java.wasm 字节**——CI 11 语集与本地全量均含 java，缺失即响亮失败）；**零外网**；断言面 caches API + context.route 命中计数 | ① page.goto 等 SW activated；② 经 `__vvOpenDirImpl` 注入 java 源并树行打开（产品链路：worker doPrepare 按 cdn 层 base 取 wasm）；③ 读渲染面（状态栏/spans）；④ 读三 URL 的命中计数与 serviceWorker 归属；⑤ 读 `java.wasm` 的缓存持有者与两份 manifest 的持有者 | ① 产品请求真的到达假 CDN（同源清单 + cdn 清单 + cdn wasm 三 URL 命中各 ≥1——防空断言）；② **仅 wasm 请求**经 SW（`route.request().serviceWorker()` 非空——CacheFirst 由 SW 回源的产品面自证；manifest 两 URL **不作** SW 归属断言：应用启动即拉清单，首装激活窗内页面尚未被 SW 接管、首请求直连网络属首装正常形态，且清单本就不入任何运行时缓存（④），经不经 SW 无产品语义；wasm 取用发生在打开文件时（SW 已激活在位），必须经 SW）；③ `java.wasm` **恰被 1 个 `vv-grammars-*` 族持有**（路由归属 + 不截胡：长度 1 即无 `vv-cdn-engines`/`vv-foreign-assets` 等其它族收留）；④ 两份 manifest.json **零持有者**（.wasm 判别后缀的**产品请求**负向面——与 SWR-ROUTE-16 的探针面互补）；⑤ 状态栏「高亮: tree-sitter」+ `ts-*` 在场 + `hljs-*` 计数 0 + 无错误卡（CDN 包真的被装配进 worker） | **产品路径活体缺口**：TSS-04（真实 CDN 端到端）在 SW-block 下跑、SW 路由归属不可观测；SWR-ROUTE-13 是页面级探针 fetch（非产品请求面）；本条把「真实 grammar 装配 × SW 路由归属 × 清单负向面」合流到产品链路（C-C9 补锚收官面） |
| SWR-TABLE-01 | `apps/web/build/sw.js` 存在（CI 由 e2e-prep job 的 `pnpm --filter web build` 步产出并随 `e2e-web-static` artifact 下发到分片 runner，`.github/workflows/ci.yml:167-169`） | 解析产物 `registerRoute` 调用表（含 plugins 段与 method 参数），按 workbox 匹配语义（正则对完整 URL 匹配；**跨域且**须从头匹配——同源不要求 index===0）解析 9 条代表 URL | 每条 URL 首个命中路由：族归属符合预期（先匹配先赢）、处理器为 `CacheFirst`、方法为 `GET`、`statuses` 恰为 `[200]`、配 `maxEntries>0` 与 `purgeOnQuotaError`；`vv-runtime` 族两条路由共用同一 cacheName 且同一 maxEntries | 缺口 2/3（离线可验面）+ 路由表全参契约 |
| SWR-TABLE-02 | 同上 | 解析产物 `importScripts` 路径与 `manifest.webmanifest` 的 scope；解析客户端产物的 SW 注册 URL/scope | 清理脚本 importScripts 目录与 manifest scope 目录一致（base 接线正确）；importScripts 目标为 `vv-sw-cleanup.js`；SW 注册 URL 为相对路径或带 base 前缀、scope 为 `./` 或与 manifest scope 一致 | VV_BASE_PATH 子路径部署面 |
| SWR-TABLE-03 | 同上（**纯产物层**：无浏览器、无网络、无外网） | 解析产物 `registerRoute` 调用表并取每条的**注册索引**：定位「grammar CDN 展开区」（`vv-grammars-*` 族中源为绝对 URL 的跨域档路由——unpkg/cn 逐包 + default 档 env 逐基）与「jsdelivr 通配路由」（`vv-cdn-engines-*` 族的唯一持有者） | ① **防空**：展开区非空且含 unpkg 与 cn 两档逐包路由；jsdelivr 通配路由恰一条且其字面前缀锚 `cdn.jsdelivr.net`、能匹配任一 jsdelivr npm 直链；② **核心（顺序不变量）**：展开区**每一条**路由的注册索引**严格小于**通配路由索引；③ **负向**：两者索引**不得相等**（注册序被改成同位）；④ **可观测后果**：每个 grammar CDN base 下的 wasm 首个命中路由归 `vv-grammars-*`（release 形态下 jsdelivr 通配同样匹配该 URL → 该面即顺序敏感断言） | **注册序不变量零锚**（展开区移到通配之后 e2e/CI 全绿、release 形态 grammar wasm 被截进 `vv-cdn-engines` 48 条配额） |
| SWR-MIRROR-01 | 同上；从构建产物注入字面量读出构建期 `VV_FOREIGN_ASSETS` 值 | 解析产物路由表，按 env 值推导期望的绝对 URL 路由条数（env 空⇒2、env 非空且 http(s)⇒3） | 绝对 URL 路由条数 == env 推导值；每条绝对 URL 路由：字面前缀可命中 + 元字符已转义（按字面匹配）+ 归属 foreign 族或 cdn-engines 族；env 非空时镜像路由字面前缀恰为 env base 且归 foreign 族；env 空时跨域主机集合恰为 `{cdn.jsdelivr.net}` | 残余 A8 零锚（双态） |
| SWR-EXP-01 | 同上；应用启动会预热 `/web-tree-sitter.wasm` 并入 `vv-runtime` 族（`highlightClient.ts:444`），故族内基线非零 | 经 **tree-sitter 与 libarchive 两条不同路由**写入 6 条不同 URL 到 `vv-runtime` 族 | 族内条目数 ≤ maxEntries(4)；本用例写入的 6 条中至少 2 条被逐出（无过期插件则全留→红）；逐出非全清（族内仍有条目） | expiration 配额（maxEntries）+ 共用族挤占 |
| SWR-CLEAN-01 | 假静态服务器 + 产物内 REV 全量替换（部署换版模拟） | 预热旧 REV 的 `vv-grammars-*` 与 `vv-worker-wasm-*` 缓存 → 改写 REV 并 reload → 等新 REV 缓存出现、旧 REV 的 grammars 缓存被清理 | **旧 REV 的 `vv-worker-wasm-*` 缓存被清理**（产品侧已修：删除正则补族）；当前 REV 的同族缓存须保留（不过度清理）；控制组：旧 REV 的 `vv-grammars-*` 确实被清理（证清理动作执行过） | **已修**（`vite.config.ts:307` 删除正则补 `vv-worker-wasm`，与 `:287` current 清单对齐） |
| SWR-CLEAN-02 | `apps/web/build/vv-sw-cleanup.js` 存在 | 解析产物的 current 清单与删除过滤正则 | **正向**：current 清单里的每个缓存名都被删除正则覆盖（漏族 → 旧 REV 缓存永久残留）——产品侧已修（漏 `vv-worker-wasm` 已补） | **已修**（同上，产物层正向不变量转为回归护栏） |
| SWR-CLEAN-03 | 同上；`apps/web/build/sw.js` 存在 | 解析产物路由表的每条 cacheName，与 current 清单双向比对 | **反向**：每条运行时路由的 cacheName 都在 current 清单里（新增族忘进清单 → 静默泄漏）；清单亦无多余条目 | 同上（产物层反向不变量） |
| SWR-DATA-01 | 假静态服务器 + 产物内 REV 全量替换；换版前经设置中心「字体」组把代码字号改 16 并应用（落 localStorage `vviewer:settings`）+ IDB `vviewer` 的 `fonts` store 直写一条合法字体记录（vendor `seti.woff` 字节，`kind='url'` / `enabled=true` / out-of-line key=id，形制对齐 fontsStore.ts FontRecord）；先 reload 确认启动恢复链（`style#vv-font` 含 `--vv-code-font-size: 16px` + `document.fonts` 有 SwFont face loaded） | 改写 `BUILD_REVISION`（`rev → rev2`）+ reload → 等新 REV SW 接管（`vv-worker-wasm-${rev2}` 出现，同 SWR-CLEAN-01 轮询） | ① 页面正常出壳：`.vv-tabbar` 可见、`#main-frame-error` 计数 0；② 设置保持：localStorage `fonts.codeSize` 仍 16、`style#vv-font` 仍含 `--vv-code-font-size: 16px`；③ 字体保持：IDB `fonts` store 仍 1 条 SwFont 记录（id/name/kind/enabled 匹配）、`document.fonts` 仍恢复 SwFont face 且 status=loaded | P-B9（换版 + 本地数据保持 partial；2026-12-22 簇 5 缺口补强） |
| SWR-AUTO-01（P-A4 补锚，2026-12-23 残余收口批 Task 18） | 假静态服务器 + 产物内 REV 全量替换（装置同 SWR-CLEAN-01）；`page.addInitScript` 维护 sessionStorage 页面加载计数（init 先于应用脚本，每次导航 +1）；先等 SW 首装 activated（**前提守卫**：首装非 update 不得触发自动 reload——计数恰 1） | `registration.update()`（浏览器导航期 update check 的等价 API——导航路径上「新装先于新页面注册」的安装竞态会让 `activated(isUpdate)` 落空，本页 workbox-window 在 boot 期已注册、监听在位，update() 链路时序确定）触发换版检查 | ① **自动 reload 本体**：除 goto 外零测试导航，计数再增长 = 页面自行重载发生过（vite-plugin-pwa autoUpdate 分支：`activated(isUpdate‖isExternal)` → `location.reload()`，与产物 sw.js 烘焙的 `skipWaiting()/clientsClaim()` 合链）；② 接管信号：探针 workerPath 后 `vv-worker-wasm-${rev2}` 出现；③ 落点健康会话：`.vv-tabbar` 可见、`#main-frame-error` 计数 0、旧 REV 的 `vv-worker-wasm-*` 族清零 | P-A4（SWR-CLEAN-01 只钉手动 reload 接管，未断言自动 reload 本身） |
| SWR-DATA-02（P-B9 补锚 II，2026-12-23 残余收口批 Task 18） | 装置同 SWR-DATA-01；换版前播种四件：kv `tabs`（旧键，persist 不回写 → 严格逐字节等）、kv `workspaces`（v2 快照——restore 对不可重建来源的 tab 落占位并经 addTab→persist **重写**本键，故钉身份保留非逐字节）、`themes` store、`iconThemes` store（boot 期不引用 → 严格逐字节等）；先 reload 确认 restore 消费（占位 tab `big.bin` 在标签栏） | 改写 `BUILD_REVISION` + reload → 等新 REV SW 接管；读四件 + precache | ① 会话跨换版恢复：`.vv-tab` `big.bin` 可见、重写后 `workspaces[0]` 仍含 id `w9` / 来源 storeId `remote:swd2host` / tab 名与路径 `sub/big.bin`；② kv `tabs` 逐字节保留；③④ themes / iconThemes 各恰 1 条且逐字节保留；⑤ **precache 单份（轮询到落定态）**：`workbox-precache-*` 缓存名恰 1、index.html 恰 1 条、旧 REV 运行时缓存族（后缀 `-${rev2}` 不匹配者）清零——接管窗内旧 REV SW 在途 fetch 可短暂双写 index.html 缓存键（其 manifest revision 即 BUILD_REVISION）并复活旧族，旧 REV SW 终止后 workbox activate 清理落定（首轮门禁实测 t+5s 起恒 1，40s 稳定）；precache 条目数 > 10 | P-B9（会话快照/workspace/主题记录 + precache 单份残余收口）；P-A4 的 autoUpdate reload 竞态由 SWR-AUTO-01 承接 |
| WTS-03 | 同上（**纯产物层**：无浏览器、无网络、无外网、无 skip 分支）；`apps/web/build/`、`apps/web/.svelte-kit/output/client/`、`apps/web/static/` 三个目录面 | ① 解析产物路由表；② 按 workbox 匹配语义（正则对完整 URL 匹配）分别用**新名** `/web-tree-sitter.wasm` 与**旧名** `/tree-sitter.wasm` 两个同源 URL 求首个命中路由；③ 查三个目录面下旧名 wasm 文件是否存在 | ① **防空**：`vv-runtime` 族路由在场可解析；新名 URL 的首个命中路由归 `vv-runtime-*` 族、其源（转义归一后）点名新名且**不点名旧名**；② **核心**：该路由的 `urlPattern` **匹配新名**、**不匹配旧名**；③ **族级负向**：`vv-runtime` 族内**无任何一条**路由匹配旧名；④ **全表负向**：旧名路径**不被任何**运行时路由接管；⑤ **产物面**：三个目录面均**不存在**旧名 `tree-sitter.wasm` 文件（部署产物面与 kit client 树另附「新名在场」正向断言防空） | **运行时更名旧名残留零锚**（0.25→0.27 更名，`2be93a1`；CI 缓存旧 key restore 把旧名文件放回 `apps/web/static/` → 产物里新旧两个 runtime 并存，且该文件被 `*.wasm` 通配 gitignore → `git status` 看不见） |

### 2.1 skipIf 策略

- **SWR-ROUTE-05/06/08/09/10 是本 spec 仅有的真网依赖用例**：跨域 CDN 请求经 SW 的 fetch 事件发起，
  不进页面网络栈，`page.route` 拦不到。可达性探针与断言**同口径（页面 fetch，受 CORS 约束）**——
  CDN 撤掉 ACAO 或不可达时页面 fetch 失败/非 200 → `test.skip`，不把「CORS 缺失」误判成产品缺陷。
  （`page.request` 探针不受 CORS 约束，与页面 fetch 不同口径，本 spec 不用。）
  离线环境的等价覆盖由 SWR-TABLE-01（产物层路由归属）承担；SWR-ROUTE-11/12 是
  **纯产物层**（读 `build/sw.js`，无浏览器、无网络）；SWR-ROUTE-13 是**零外网活体**
  （假 CDN URL 经 `context.route` 本地 fulfill，真网不可碰——default 档 base 用构建期
  注入的保留域 `cdn.grammars.test`）。
  **SWR-ROUTE-16 同为零外网活体**（假 CDN 覆盖三档 host，全部经 `context.route`
  本地 fulfill；档位 host 由产物路由表派生，不写死）。
  **SWR-TABLE-03 亦为纯产物层**（读 `build/sw.js` 路由表取注册索引，无浏览器、无网络、
  无 skip 分支——注册序不变量与构建形态无关：展开区恒在（unpkg/cn 逐包），jsdelivr 通配
  恒在，索引序断言在任何构建形态下都是可执行断言）。
  **WTS-03 同为纯产物层**（读 `build/sw.js` 路由表 + 三个目录面的文件存在性，无浏览器、
  无网络、无 skip 分支——「旧名不再被认领 / 不再被提供」与构建形态无关：新名恒在
  （web-tree-sitter 0.27 随包提供）、旧名恒不在场）。
- **SWR-ROUTE-08 当前恒 skip（已知状态，非缺陷）**：其真网 URL 已于 2026-11-21 订正为拆包档形态
  （`https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`，`-p1` 后缀、无版本段，
  对齐 `cdnProfiles.ts` 的 `unpkgGrammarsBases`），而拆包子包**尚未发布** → unpkg 回 404 且不带
  ACAO → 页面 CORS fetch 失败 → 软锚 skip（§4.3 复跑：2 skipped / 36 passed / 0 failed）。
  该用例的硬断言面（产物路由字面）在 skip 之前执行，跨域 grammar 的等价覆盖由 SWR-ROUTE-11 承担。
- 其余场景全部离线稳定：探针 URL 由本域自建服务器合成应答，不依赖外网与真实资产内容。

### 2.2 恒真性自查（每条断言对应的「产品改动会打红」）

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| SWR-ROUTE-01 族归属 + 二次不回源 + 断网可取回 | 删/改 worker-wasm 路由或族名；把该路由改成 NetworkFirst（回源计数增、断网取不回）；族名写错 |
| SWR-ROUTE-02 族归属 | 删同源预留槽路由；该路由被前面的规则截胡；族名写错 |
| SWR-ROUTE-03 404 不入缓存 | `cacheableResponse` 放宽到含 404（探测面在 SWR-TABLE-01 的 statuses 断言 + 本条的运行期入缓存判据） |
| SWR-ROUTE-04 URL→族映射 | 任一既有路由删除/改族/被前序规则截胡；svgbob 路由族改名 |
| SWR-ROUTE-05 opaque 不入缓存 + foreign 族归属 | `statuses` 放宽到含 0（opaque 被缓存）；foreign 规则被通配规则吞掉；族名写错 |
| SWR-ROUTE-06 cdn-engines 族归属 | 两条 jsdelivr 规则顺序对调（foreign 被吞）；族名写错 |
| SWR-ROUTE-07 未知资产 404 不入缓存 | 服务端 fallback 收窄回退（非导航请求重新拿到 200 index.html——则 fetch 得 200，第一条断言红）；`cacheableResponse` 放宽到含 404（则 404 入缓存，零持有者断言红） |
| SWR-ROUTE-08 grammar 路由正文字面 | grammar 路由正则改成 host 锚定形态（如 `^https://…/grammars/`）或改路径形态 → 产物字面断言红。**真网 URL 字面量不是断言面**：它是实现 URL 形态（`unpkgGrammarsBases`）的冻结快照——实现改了包名/版本段策略而锚不同步改时，软锚会退化为「恒 skip 静默失效」（不红，但不再测任何东西），故实现侧改形态时**须同步改锚**（同仓 `b-grammar-layers.spec.ts:345-349` 的同形态软锚亦然） |
| SWR-ROUTE-09 非 jsdelivr 域不入缓存 | 路由表新增覆盖 custom/任意域的通配规则 → 该 URL 入 `vv-*` 缓存，零持有者断言红 |
| SWR-ROUTE-10 css 型字体切片不入 `vv-cdn-engines-*` | 引擎通配规则的负向前瞻排除集被移除（fontPresets 派生面失联）→ 切片入 `vv-cdn-engines-*`，零持有者断言红 |
| SWR-ROUTE-11 同源命中 + 跨域三组档命中同族（**L9 翻转后**） | 专用路由被删/改形（跨域 URL 退回「正则能匹配但位置非 0 不接管」→「应命中锚 host 专用路由」与「`^https://` 形态」两条断言红）；包数 env（`VV_GRAMMAR_PACK_COUNT`）展开面与产物 define 脱钩（env 基 URL 断言红）；env 构建注入被移除（`VV_GRAMMAR_CDN` 字面量非空断言红）；helper 的跨域门槛被收紧成**无条件** index===0（同源 `/grammars/` 不再命中，第一条断言红）；族名改写（`vv-grammars-` 前缀断言红） |
| SWR-ROUTE-12 custom 三档不入缓存 + 对照组命中 | 锚 host 路由写宽（如通配整个 unpkg 域或漏 `.wasm` 判别后缀 → grammars custom 误命中，「不命中任何路由」断言红）；新增覆盖任意自定义域的通配规则（custom 三条不再为 null）；或缺省档 engines / foreign 路由被删（对照组两条归族断言红——防 null 断言恒空）；或同源 grammar 路由被改（同源对照红） |
| SWR-ROUTE-13 首取入缓存 + 断网取回（L9 活体） | 专用 CacheFirst 改 NetworkFirst / 缓存族改名（首取持有者断言红）；cacheableResponse 放宽含非 200（假 CDN 404 噪声入缓存）；路由置于 jsdelivr 通配之后被截胡（族断言红）；离线取回路径断（二次 200 断言红——这是 L9 离线承诺的直接判据） |
| SWR-ROUTE-16 非白名单资源不入任何 `vv-*` 族 / manifest·queries 入各自族 | 判别后缀被写宽（`[^?#]*\.wasm$` → `[^?#]*$`）→ manifest.json 被收进 `vv-grammars-` 族（③④⑤ 红）；grammar CDN 档路由整体消失/族不存在 → ①「.wasm 入族」红（防负向断言恒空）；非 .wasm 请求根本没落地（② 合成标记正文断言红）；族被改名或路由归属错位 → ① 族名断言红 |
| SWR-TABLE-01 族归属/handler/method/statuses/过期配额 | 任一 urlPattern 改动；handler 由 CacheFirst 改为其它策略；method 改为 POST；statuses 放宽到 [0,200] 或 [200,404]；删 ExpirationPlugin 或去掉 purgeOnQuotaError；两条 vv-runtime 路由族分裂 |
| SWR-TABLE-02 base 接线 | importScripts 路径与 scope 脱钩（base 接错 → 清理脚本 404）；SW 注册 URL 改为不带 base 的绝对路径；注册 scope 与 manifest scope 不一致 |
| SWR-TABLE-03 注册序（展开区先于 jsdelivr 通配） | 把 `GRAMMAR_CDN_RUNTIME_CACHING` 展开区移到 `CDN_ENGINES_PATTERN` 通配**之后**（或两者同位）→ ② 索引序断言红（③ 负向同步红）；展开区整体消失/某档逐包路由被删 → ① 防空断言红（unpkg/cn 逐包路由不在场）；jsdelivr 通配路由族名改写或新增第二条同族路由 → ②「恰一条持有者」红；通配路由改锚非 jsdelivr 域或收窄成非通配形态 → ②「锚 jsdelivr 域」/「匹配任一 jsdelivr 直链」红；release 形态（default 档 base 在 jsdelivr 域）下展开区被通配截胡 → ④「首个命中归 `vv-grammars-*`」红 |
| SWR-MIRROR-01 条数 + 字面匹配 + 族归属 | env 为空时仍生成镜像路由（条数多一条）；env 非空时不生成镜像路由（条数少一条）；镜像路由 base 未转义（`re.test(mutated)` 转真）；镜像路由归错族；jsdelivr 规则族归属错位 |
| SWR-EXP-01 配额与逐出 | 删 ExpirationPlugin / maxEntries 放宽 → 族内条数超配额；逐出逻辑改为清空族 → 本用例写入条目全灭 |
| SWR-CLEAN-01/02/03 清理不变量 | 删除正则漏族（正向红）；新增族忘进 current 清单（反向红）；current 清单含多余条目（反向红）；当前 REV 缓存被误删（护栏红） |
| SWR-AUTO-01 自动 reload 计数 | 计数器经 addInitScript 写 sessionStorage（每次导航 +1，测试仅 goto 一次）——「计数再增长」只能由页面自行导航产生（自动 reload 拆掉/改成 prompt 弹条 → 计数恒 1 红）；首装守卫（计数恰 1）防「首装也 reload」的假阳；接管信号缓存名 `vv-worker-wasm-${rev2}` 写死新 REV——旧 REV 名不匹配；旧族清零轮询（后缀 `-${rev2}` 精确匹配）在 activate 清理被拆时恒 2 红 |
| SWR-DATA-02 换版数据保持 | kv `tabs`/themes/iconThemes 逐字节等——换版清理误清 IDB 或 persist 误回写旧键即红；`workspaces` 身份三件（id/来源 storeId/tab 名与路径）在重写快照中缺席即红；占位 tab `big.bin` 消失即红（restore 链断）；precache 单份轮询——双 revision 冲突（html 入 glob 的 vite.config 防线被拆）恒 2 红；旧族清零在清理正则再次漏族时恒 >0 红 |
| SWR-DATA-01 换版本地数据保持 | 换版清理误清 localStorage / IDB（设置或字体记录丢失 → 对应断言红）；reload 启动恢复链断（applyFonts/loadEnabledFontFaces 未跑 → 16px 或 FontFace 断言红）；换版 reload 落入 chrome-error → `.vv-tabbar` 可见/无 `#main-frame-error` 红；字体种子无效（非真 woff）→ `FontFace.load` reject → face 永不 loaded 红 |
| WTS-03 只认新名（路由面 + 产物面） | `vv-runtime` 族路由整体消失 → ① 红；运行时路由改名回旧名（`/\/tree-sitter\.wasm$/`）→ ②「新名可解析 / 归族」红、③「不匹配旧名」红；运行时路由放宽成 `/\/.*tree-sitter\.wasm$/` → ②「源点名新名」红、③ 红；新增一条认领旧名的路由 → ③ 族级负向 + ④ 全表负向红；产物面残留旧名 `tree-sitter.wasm` 文件（CI 缓存旧 key restore 事故原型）→ ⑤ 红；产物面连新名都没有（运行时 wasm 未随包提供）→ ⑤「新名在场」红（防空断言） |

### 2.3 与既有锚的边界（复核要求写清）

| 既有锚 | 拥有的断言面 | 本域的增量面 |
| --- | --- | --- |
| `t-pwa.spec.ts:736-881`（BUG-60「已修复」锚） | 「改写 sw.js + vv-sw-cleanup.js 的 REV → reload → 旧 REV 的 grammars/runtime/queries 缓存被 activate 清理」**三族**的换版清理机制与断言写法 | 仅 **新增族 vv-worker-wasm** 的同机制表现（残余 A7 增量）；控制组压到最小一条（仅证「清理动作确实执行过」） |
| `t-pwa.spec.ts:263`（PWA-03）、`fix-pwa.spec.ts:107`（BUG-06） | 「打开语言文件后某族缓存被创建」的存在性判据 | **URL → 缓存族的唯一归属映射**（每个 URL 恰好被一个族持有、且是该族）；含既有锚零覆盖的 svgbob 族 |
| `apps/web/scripts/check-pwa-build.mjs:67-77` | 构建期「cacheName 族存在」 | 产物层**按 workbox 匹配语义解析首个命中路由**的运行语义面（含 method/statuses/过期配额/共用族一致性） |
| `apps/web/src/lib/foreignAssets.test.ts:126-139` | vite.config 源码**文本序**（foreign 规则先于 jsdelivr 通配） | 产物层**解析序**（产物里两条规则的先后 + 族归属），非源码文本比对；**grammar 展开区 vs jsdelivr 通配**的注册序在源码侧零锚（该文件只比 foreign 一族）→ SWR-TABLE-03 在产物层补该顺序不变量（索引序 + 逐基首个命中族），断言面覆盖展开区全部档（unpkg/cn 逐包 + default 档 env 逐基） |
| `apps/web/src/lib/foreignAssets.test.ts`（A8 源码锚） | env → base 解析链的源码级断言 | SW 产物侧：env 推导的镜像路由条数/前缀/族归属 |

**装置自建的理由**（与 `docs/e2e/README.md` §3.2 第 1 条「公共装置复用既有 helper」的边界说明）：
本域需要的装置是「伺服 `apps/web/build` **构建产物** + 对指定路径给精确 200/404 合成应答 +
在产物内改写 BUILD_REVISION」。既有 `apps/web/e2e/serverHarness.ts` 是 **m5/m6 的 Rust 进程
harness**（cargo build + spawn vviewer 二进制 + `/api/health` 轮询），它伺服的是**文件服务根目录**
而非构建产物目录，且其未知路径走 `server/src/lib.rs` `serve_index` 的 SPA fallback（SWR-DEF-01
收窄后 fetch 形态恒 404，无法对指定路径给精确 200 合成应答），不满足本域的合成探针需求；
本域 e2e 铁律亦要求装置自建在本文件内（避免域间文件冲突），故不复用。§2.1 的 `page.route`
拦截面与本域无关（SW 缓存面一律走 caches API）。

**共享 helper 的边界（2026-11-21 订正）**：上条的「装置自建」约束**只针对运行时装置**
（伺服面 / 探针 / REV 改写）——它们与域强绑定，抽出去会引入域间耦合。而**产物层路由解析器**
（`parseRoutes` / `resolveRoute` / `literalPrefix`）是**域无关的纯函数**（只吃 sw.js 文本、
只依赖 workbox 的匹配语义），故 2026-11-21 起抽到共享 helper `apps/web/e2e/sw-route-helpers.ts`
（零逻辑改动迁出，只加「解析到 0 条路由即显式抛错」一处加固，见 §4.1）。**导入口径**：
helper 文件（非 `.spec.` / `.test.` 后缀）**可跨 spec 导入**；**spec 文件之间不可互导**
（spec 顶层即注册用例 → 重复注册污染报告）——口径见 `docs/e2e/README.md` §3.2 第 7 条。
本条订正同时消解了 `docs/e2e/save-as-pipeline.md` §4.2 第 3 条原写的「域间文件互斥约束」
（该表述把「spec 互导禁令」误扩成「不可抽公共 helper 文件」，与仓内既有形态矛盾）。

## 3. 验收行为

### 3.1 关联缺陷的验收行为（SWR-CLEAN-01/02 已修转绿；SWR-ROUTE-07 见 §3.2 亦已修转绿）

**缺陷（缓存卫生不变量在 A7 上失效）**：`genSwCleanup`（`vite.config.ts:280-328`）在构建期生成
`static/vv-sw-cleanup.js`，其中：

- `current` 清单（:282-290）列出 7 个当前 REV 的缓存名，**含 `vv-worker-wasm-${BUILD_REVISION}`**（:287）；
- activate 的删除过滤（:307）用正则 `/^(vv-grammars|vv-runtime|vv-queries|vv-diagram-svgbob|vv-cdn-engines|vv-foreign-assets)-/`
  圈定「可删除的族」，**漏掉 `vv-worker-wasm`**。

后果：部署换版后，旧 REV 的 `vv-worker-wasm-*` 缓存既不被任何路由命中（cacheName 拼了新 REV），
也不在删除正则的删除范围内 → 永久残留，随部署次数线性累积（BUG-60 在 grammars/runtime/queries
三族上修掉的问题，在残余 A7 新增族上复发）。

**修复后应有行为**（回归验收判据）：

1. 旧 REV 的 `vv-worker-wasm-*` 缓存在换版后被 activate 清理（SWR-CLEAN-01）；
2. 当前 REV 的 `vv-worker-wasm-*` 缓存**不得**被误删（SWR-CLEAN-01 护栏项）；
3. `current` 清单与删除过滤正则**同族对齐**（SWR-CLEAN-02 正向不变量）；
4. 反向不变量：每条运行时路由的 cacheName 都在 `current` 清单里、清单无多余条目
   （SWR-CLEAN-03）——防「新增族忘进清单」这一同族漏配的另一半形态；
5. 回归不破坏：既有六族的清理行为不变（SWR-CLEAN-01 控制组：`vv-grammars-*` 旧 REV 仍被清理）；
   既有族的路由归属不变（SWR-ROUTE-04）。

> 修复面提示（不在本域实施）：删除正则补 `vv-worker-wasm` 即可（:148）；产品侧修复后本域两条
> fixme 锚转正式断言即转绿。`check-pwa-build.mjs` 可另加「current 清单 ⊆ 删除正则覆盖」
> 构建期门禁。

### 3.2 缺陷 SWR-DEF-01（已修）：SPA fallback 的 200 HTML 曾被收进 foreign 资产缓存

**缺陷态**（实测口径，见 §4.3 的装置说明）：真实后端 `server/src/lib.rs` 的 SPA fallback
曾对未知且非 `.scm`/`.wasm` 的路径返回 **200 + index.html**（`text/html`）。foreign 资产的真实形态
是 `.js`（`/file-viewer-assets/vendor/docx/docx.js`），前缀未部署时即命中该分支。该 200 HTML 被
`/file-viewer-assets/` 路由的 CacheFirst + `cacheableResponse{statuses:[200]}`（:943-957）收进
`vv-foreign-assets` 缓存并长期复用——与 `vite.config.ts:946-949` 的注释承诺（「404/SPA fallback
应答不入缓存」）相悖（实测只对 404 成立）。

**修复锚**：`server/src/lib.rs` `serve_index` 加 Accept 导航判定——fallback 只对导航请求
（Accept 含 `text/html`，大小写不敏感）回 index.html，其余（fetch/XHR 的 `*/*`、资源加载、
缺 Accept 头）一律 404。浏览器导航 Accept 恒含 text/html 不受影响；脚本/wasm/fetch 形态
拿到 404，`cacheableResponse` 只收 200 自然拒收，污染面归零。SW 层无法按 content-type
过滤（generateSW 不支持自定义 cacheWillUpdate plugin），故治理面在服务端。

**双端锚**：服务端契约由 cargo 集成锚 `server/tests/health.rs`
`spa_fallback_gated_on_navigation_accept` 守住（fetch 形态 404 / 缺头 404 / 未知 .js 404 /
导航形态 200 / `.scm`/`.wasm` 特判维持 404）；e2e 侧 SWR-ROUTE-07 已随修复转正式断言
（断言面改为修复后契约：未知资产 fetch 得 404、零 `vv-foreign-assets` 缓存条目），
转正后实跑待 CI/实机复核（§4.3）。

### 3.3 回归护栏（现状正确行为的保护）

- SWR-ROUTE-04：grammars / runtime / queries / svgbob 四族的「URL → 族」映射不变。
- SWR-TABLE-01：全部运行时路由的 handler 仍为 `CacheFirst`、method 仍为 `GET`、`statuses` 仍恰为
  `[200]`、均配 `maxEntries` + `purgeOnQuotaError`；两条 vv-runtime 路由仍共用同一 cacheName 与配额。
- SWR-TABLE-02：SW 注册与清理脚本的 base 接线仍与 manifest scope 一致。
- SWR-MIRROR-01 默认态：env 为空时跨域路由仍只有 jsdelivr 两族。
- SWR-ROUTE-11/12/13（**L9 终态**）：unpkg/cn/default env 三组跨域 CDN 档的 grammar wasm
  仍命中锚 host 专用路由、与同源共享 `vv-grammars-<REV>` 族；engines/foreign/grammars
  custom 档的自定义域仍不入任何运行时缓存（在线直取）；CDN 档 wasm 断网后仍可取回。
  SWR-ROUTE-16：grammar CDN 档路由的 `.wasm` 判别后缀仍**收窄**——同 host 同包路径下的
  非 .wasm 资源（manifest.json / package.json）不被任何 `vv-*` 族收走（后缀写宽则本条红，
  而其余锚仍全绿）。
  注意：workbox 的跨域门槛（`RegExpRoute` 对跨域 URL 要求 match.index === 0）是**workbox
  既定语义**——L9 的绕行方式是新增 `^https://` 锚 host 路由（匹配位置为 0 天然接管），
  不是放宽 helper 的门槛语义；日后改产品语义（增删 CDN 档路由 / 改族）须同步改锚与
  本文档，不得只改一侧。
- WTS-03：运行时 wasm 的**更名不变量**仍成立——产物路由表只认新名 `/web-tree-sitter.wasm`
  （旧名不被任何运行时路由接管），且三个目录面（`apps/web/static` 构建输入面、
  `apps/web/build` 部署产物面、`apps/web/.svelte-kit/output/client` preview 伺服面）
  都不存在旧名 `tree-sitter.wasm` 文件。注：该文件被 `.gitignore` 的 `*.wasm` 通配排除，
  **残留时 `git status` 看不见**——故只能由本锚（文件存在性断言）兜住。

## 4. 环境与数据

### 4.1 装置（全部在本 spec 内自建）

| 装置 | 规格 | 用于场景 |
| --- | --- | --- |
| 假静态服务器 | `node:http`，`listen(0)` 取临时端口（不与 playwright webServer 的 4173 冲突）；伺服 `apps/web/build` 产物 + 合成探针（含修复后服务端契约的 404 形态）；每路径命中计数；可把 `sw.js`/`vv-sw-cleanup.js` 内的 BUILD_REVISION 全量替换（部署换版模拟） | 全部运行时场景 |
| 合成探针（同源，200） | `/grammars/swr-probe.wasm`、`/queries/swr-probe/highlight.scm`、`/_app/immutable/assets/svgbob_wasm_bg.swrprobe.wasm`、`/_app/immutable/workers/assets/swr-probe.wasm`、`/file-viewer-assets/swr-probe.wasm`（均为最小 wasm 头 8 字节 / 文本） | SWR-ROUTE-01~04 / SWR-CLEAN-01 |
| 合成探针（同源，404） | `/file-viewer-assets/swr-missing.wasm`；`/file-viewer-assets/swr-spa.js`（模拟**修复后**服务端契约：非导航 fetch 的未知资产路径 404——server/src/lib.rs `serve_index` Accept 收窄） | SWR-ROUTE-03 / SWR-ROUTE-07 |
| vv-runtime 族探针 | `/y1..y3/libarchive/libarchive.wasm`（走 libarchive 路由）、`/z1..z3/web-tree-sitter.wasm`（走 tree-sitter 路由）——两条**不同路由**写入同一族，用于验证共用配额互相挤占 | SWR-EXP-01 |
| 假 CDN 装置（零外网） | Playwright `context.route('**/cdn.grammars.test/**')` 本地 fulfill：目标 URL 回 200 最小 wasm 头 + ACAO `*`，其余路径回 404——**必须用 context 级**（M41 spike 实证：L9 后 CDN wasm 首取由 SW 回源，页面级 `page.route` 拦不到，handler 0 触发；`context.route` 可拦可 fulfill 且离线态可用，`request.serviceWorker()` 归属可证）；`cdn.grammars.test` 为构建期注入的保留域（build:e2e / ci.yml 同参），真网不可碰。**SWR-ROUTE-16 用同一装置的多 host 形态**：`context.route` 接 URL 谓词（`hosts.includes(url.hostname)`），把三档 grammar CDN host（由产物路由表派生）一并接管，wasm 回 200 最小头、其余回 200 合成 JSON 标记（带 ACAO `*`） | SWR-ROUTE-13 / SWR-ROUTE-16 |
| 产物层解析器 | **共享 helper `apps/web/e2e/sw-route-helpers.ts`**（2026-11-21 抽出；非 spec 文件，可跨 spec 导入）：解析 `build/sw.js` 的 `registerRoute` 调用表（含 `CacheableResponsePlugin.statuses`、`ExpirationPlugin.maxEntries/purgeOnQuotaError` 与 method 参数；压缩产物的命名空间字母随打包变化，按 `new <ns>.<Ctor>(` 形态匹配不写死字母）；按 workbox `RegExpRoute` 语义解析首个命中路由（正则对完整 URL 匹配；**跨域且** match.index≠0 不接管——**同源不要求 index===0**，该限定不得收紧）；另解析 `importScripts` 路径与客户端产物的 SW 注册 URL/scope；`literalPrefix` 给出绝对 URL 路由的**转义感知字面前缀**（源判别须走它——产物里 `\.` 仍是转义形态，直接做 `cdn.jsdelivr.net` 子串判定会漏判） | SWR-TABLE-01~03 / SWR-MIRROR-01 / SWR-CLEAN-02~03 / **SWR-ROUTE-11~12** / **WTS-03** |
| 运行时 wasm 目录面（**WTS-03 专用**，产物层） | 三个目录：`apps/web/static`（构建输入面，gen:grammars 从 node_modules 拷入新名 wasm 的落点，亦是 CI 缓存旧 key restore 把旧名文件放回的**事故回灌点**）、`apps/web/build`（adapter-static 部署产物，对外提供面）、`apps/web/.svelte-kit/output/client`（kit client 树，preview 伺服面）；每个目录面上做「新名文件在场 / 旧名文件不在场」的存在性断言（`node:fs` 的 `existsSync`，零外网、零浏览器） | **WTS-03** |

> **产物层解析器的加固（2026-11-21）**：`parseRoutes` 依赖产物里的三种字面量形态
> （`registerRoute(` / `cacheName:"` / `CacheableResponsePlugin({statuses:[`）——workbox 升级改压缩形态时
> 解析器会**静默失配**，失效形态是「解析到 0 条路由」而非明确报错（下游断言随之恒空/恒红且难定位）。
> 故 helper 在 `parseRoutes` 解析到 **0 条**时**显式抛错**，把形态失配当场暴露成明确错误。
> 该加固**不放宽任何断言**（三条调用点的下游判据——SWR-TABLE-01 的「首个命中路由非空」、
> SWR-MIRROR-01 的「绝对 URL 路由条数 > 0」、SWR-CLEAN-03 的「路由 cacheName 条数 > 0」——本已覆盖该情形）。

### 4.2 数据与环境依赖

- **构建产物依赖**：`apps/web/build/` 必须存在且为当次构建（CI 由 e2e-prep job 的
  `pnpm --filter web build` 步产出，随 `e2e-web-static` artifact 下发到分片 runner，
  `.github/workflows/ci.yml:167-169`）。产物陈旧时
  SWR-TABLE-01/02、SWR-MIRROR-01、SWR-CLEAN-02/03 会因产物与源码不同步而红——先重跑 build。
  **WTS-03 另依赖 `apps/web/.svelte-kit/output/client/`**（kit client 树，随 `e2e-web-build`
  artifact 下发，是 `tools/check-e2e-surfaces.mjs` 的消费面之一）——两面须同源于一次构建，
  否则「新名在场」的正向断言会因产物不同步而红。`apps/web/static/` 侧只断言旧名**不在场**
  （该目录在新名 wasm 尚未拷入的环境里本就没有新名文件，强断言会把「环境未构建」误判成缺陷）。
- **网络依赖**：仅 SWR-ROUTE-05/06 需要真网 jsdelivr（不可达即 skip，见 §2.1）。
- **SW 默认开启**：本域不设 `serviceWorkers: 'block'`（阻断 SW 会使运行时缓存路由整体失效，
  与本域被测对象相悖）；跨域请求不可用 `page.route` 计数，故 SW 缓存断言一律走
  `caches` API（`page.evaluate` 内 `caches.keys()` / `caches.open().match()`）。
- **断言对象**：`vv-*` 运行时缓存族（`workbox-precache-*` 为 precache 族，单独口径，不混入）。
- **族内基线非零**：`vv-runtime` 族在应用启动即被预热 `/web-tree-sitter.wasm`
  （`apps/web/src/lib/highlightClient.ts:444`），故 SWR-EXP-01 的断言不假设族初始为空。

### 4.3 实测记录（2026-11-08 首轮 + 2026-11-21 补跑 + 2026-11-21 SWR-ROUTE-08 订正后复跑，chromium + mobile 两 project）

本域 spec 自带静态伺服面（随机端口），不依赖 playwright webServer 的 4173，可独立运行：

| 场景 | 实测 | 说明 |
| --- | --- | --- |
| SWR-ROUTE-01~06、SWR-TABLE-01~02、SWR-MIRROR-01、SWR-EXP-01、SWR-CLEAN-03 | **passed**（11 条，两 project 各一遍） | SWR-ROUTE-05/06 在有外网时走真网断言（jsdelivr 直链），无外网时按 §2.1 skip |
| SWR-ROUTE-07 | **已转正式断言**（服务端 fallback 收窄后伺服面改为修复后契约：swr-spa.js → 404）。缺陷态实测（2026-11-08，以普通 test 跑旧 200-HTML 伺服面）确实为红：收到 `vv-foreign-assets-0.1.0-hsw4k` 持有者——证明锚非恒真；修复后契约形态的实跑待 CI/实机复核 | 缺陷锚历史证据保留；断言面已改为修复后契约（404 透传 + 零缓存条目，§3.2） |
| SWR-CLEAN-01、SWR-CLEAN-02 | **已转正式断言（产品侧已修）**：修复前以普通 test 执行时确实为红（SWR-CLEAN-01 收到 `vv-worker-wasm-0.1.0-hsw4k` 残留、SWR-CLEAN-02 报 `清理正则未覆盖的 current 缓存族：vv-worker-wasm-0.1.0-hsw4k`）——变异核验与修复后复跑证明二者非恒真 | 删除正则补族后转绿（§3.1） |
| SWR-DATA-01（2026-12-22 簇 5 缺口补强 Task 15） | **passed**（定向门禁 `t15`：b-sw-runtime-cache / b-layout-zen-deep / b-touch-profile / b-sse-size-backfill 四 spec 合计 81 passed / 0 failed / 25 skipped，1.2m；本用例 chromium 5.3s + mobile 6.2s 各一遍） | 换版前设置（localStorage `fonts.codeSize=16`）+ IDB 字体（vendor seti.woff → SwFont）+ reload 启动恢复 → REV 换版后三者全保留与正常出壳；残余（会话快照/workspace/主题记录、precache 单份、autoUpdate 自动 reload）见 coverage-matrix §4.3 |
| 全域 19 场景（SWR-ROUTE-01~12、SWR-TABLE-01~02、SWR-MIRROR-01、SWR-EXP-01、SWR-CLEAN-01~03） | **passed**（2026-11-21 实跑：19 场景 × chromium + mobile 两 project = **38 条全绿**，0 failed / 0 skipped；真网用例 SWR-ROUTE-05/06/08/09/10 本次均可达、未 skip）——**此行是 SWR-ROUTE-08 URL 订正「前」的形态**（当时 URL 为单包 + 版本段 `…-full@0.1.1`） | 本轮新增的 SWR-ROUTE-11/12 是**纯产物层**（无浏览器、无网络）。三条**变异核验**证明断言可证伪（非恒空）：① grammar 路由改 host 锚定 → 「grammar 正则应能匹配跨域 CDN 档 URL」红；② 新增 CDN 域的 grammar 路由（跨域 URL 匹配位置为 0）→ 「跨域 CDN 档不命中任何 SW 路由」红；③ 改 jsdelivr engines 路由主机 → SWR-ROUTE-12 对照组「缺省档 engines 归 `vv-cdn-engines-*`」红（对照组防 null 断言恒空） |
| 全域 19 场景（**SWR-ROUTE-08 真网 URL 订正后**复跑） | **36 passed / 2 skipped / 0 failed**（19 场景 × chromium + mobile 两 project = 38 条；`node .temp/e2e-gate/run.mjs --label p5-route08 --spec e2e/b-sw-runtime-cache.spec.ts --no-build`）——2 skipped = SWR-ROUTE-08（chromium + mobile 各一） | 订正后 URL 指向**尚未发布**的拆包子包 `@bhxch/vviewer-grammars-full-p1` → unpkg 回 404 且**不带 ACAO** → 页面 CORS fetch 失败（status=-1, "Failed to fetch"）→ 按 §2.1 走软锚 `test.skip` 收场（**不假红**）。该用例的**硬断言面**（产物 `registerRoute(/\/grammars\/.*\.wasm$/` 字面）在 skip 之前已执行、不受影响；跨域 grammar 的等价覆盖由纯产物层的 SWR-ROUTE-11 承担 |
| 全域 20 场景（**L9 修复后**，SWR-ROUTE-11 翻转 / ROUTE-12 负对照扩展 / ROUTE-13 新增） | **passed**（2026-11-29 全量门禁实跑：20 场景 × chromium + mobile 两 project = **40 条全绿**，0 failed；全量套件 `node .temp/e2e-gate/run.mjs --label l1l9-final --no-build`，1831 passed 汇总内）——1 skipped×2 project = SWR-ROUTE-08 软锚（拆包子包仍未发布，同上不变）；SWR-ROUTE-13 活体两 project 各 1.5s（context.route 喂假 CDN + 断网取回全链走通）；SWR-ROUTE-11 翻转后 243ms 级（纯产物层） | L9 终态实证：跨域 unpkg/cn/default env 三组档 wasm 入 `vv-grammars-` 族且断网可取回（离线承诺活体成立）；custom 三档在线直取负对照成立；T22 报告 §3 的三条变异核验（host 锚定 / 新增 CDN grammar 路由 / jsdelivr 主机改写）在此前红绿咬合中已证可证伪 |

### 4.4 已知状态与未覆盖项

- **SWR-DATA-01 为 2026-12-22 新增**（簇 5 缺口补强 Task 15，P-B9）：断言面 = 换版后设置（localStorage）+ IDB 字体 + FontFace 恢复 + 正常出壳。**2026-12-23 残余收口批（Task 18）残余收口**：会话快照/workspace/主题记录 + precache 单份由 **SWR-DATA-02** 承接（P-B9 翻 covered）；autoUpdate 自动 reload 本体由 **SWR-AUTO-01** 承接（P-A4 翻 covered）——SWR-DATA-01/SWR-CLEAN-01 的手动 reload 装置保持不变（真实部署的换版落盘路径仍以手动 reload 轮询判定，自动 reload 的契约面独立成锚）。
- **P-B6（配额溢出运行期兜底）登记维持 partial（2026-12-23 残余收口批 Task 18）**：`purgeOnQuotaError` 的**配置面**已由 SWR-TABLE-01 钉死（产物路由表逐路由 `purgeOnQuotaError === true` + `maxEntries`）；**LRU 配额运行期**已由 SWR-EXP-01 钉死（逐出语义）；残余是 workbox `ExpirationPlugin` 的 **QuotaExceededError 捕获路径本身**——它运行在 SW 作用域内的 `cache.put` 失败分支，e2e 无法诚实触达：`caches.open().put` 在 SW 内部被 mock 需注入 SW 作用域（产品/装置均无此缝），构造真实配额溢出需写入超过浏览器配额的 GB 级数据（门禁预算不可行，且 CI 磁盘配额因机而异）。**触发条件**：workbox 暴露可注入的 quota 缝（如 plugin 钩子测试导出）或 Chrome 提供配额注入 API（`--quota` 类 flag）后补端到端锚；在此之前维持 partial，理由与触发条件在案（coverage-matrix §4.3 专行）。
- **WTS-03 为 2026-12-14 新增**（运行时 wasm 更名的旧名残留锚）：本机未复跑 playwright
  （批量补测批约定不并行占用 4173 端口），实跑待 CI/实机复核；断言面为**纯产物层**
  （读 `apps/web/build/sw.js` 路由表 + 三个目录面的文件存在性，零浏览器、零网络、零时序），
  已用**产物层等价模拟 + 四组变异**核验可证伪（基线 15/15 全绿；① 运行时路由改名回旧名
  → 4 条红；② 运行时路由放宽成 `/\/.*tree-sitter\.wasm$/` → 4 条红；③ 新增一条认领旧名的
  路由 → 族级与全表两条负向红；④ 产物面残留旧名 wasm 文件 → 文件存在性断言红）。
  **注**：`.gitignore` 的 `*.wasm` 通配使旧名残留文件**不进版本控制**（`git status` 看不见），
  故本锚是该形态的唯一兜底——日后若调整 `apps/web/static/` 的排除规则，须同步复核本锚。

- **SWR-ROUTE-16 为 2026-12-13 新增**（`.wasm` 判别后缀的**运行期**负向锚，与 SWR-ROUTE-11 的产物层正面互补）：本机未复跑 playwright（批量补测批约定不并行占用 4173 端口），实跑待 CI/实机复核；断言面为零外网活体（假 CDN 本地 fulfill）+ caches API，无外网与时序风险。
- **SWR-TABLE-03 为 2026-12-13 新增**（grammar 展开区 vs jsdelivr 通配的**注册序不变量**锚）：本机未复跑 playwright（同上，批量补测批不并行占用 4173 端口），实跑待 CI/实机复核；断言面为**纯产物层**（读 `apps/web/build/sw.js` 路由表，零浏览器、零网络、零时序），已用**产物层等价模拟 + 四组变异**核验可证伪（基线全绿；通配前移 → 索引序断言红；删 unpkg 逐包路由 → 防空断言红；通配族名改写 → 「恰一条持有者」红；release 形态（default 档 base 落到 jsdelivr 域）+ 通配前移 → 「逐基首个命中归 `vv-grammars-*`」红）。**注**：e2e/CI 构建注入的 `VV_GRAMMAR_CDN` 落在 `cdn.grammars.test` 域（与 jsdelivr 通配不冲突），故「逐基首个命中」在 CI 形态下退化为护栏、真正的顺序敏感面由**索引序断言**承担——这正是该锚必须落在产物层的原因（运行期面在 CI 形态下恒绿）。
- **SWR-CLEAN-01/02 已修**（真实产品缺陷已定位并修复，见 §3.1）：`genSwCleanup` 的 activate
  删除正则补入 `vv-worker-wasm` 族（`apps/web/vite.config.ts:307`），与 `current` 清单
  （`:282-290`）逐族对齐；两条锚已由 `test.fixme` 转正式断言（断言原文未弱化）。
- **SWR-ROUTE-07 已转正式断言**（SWR-DEF-01 已修，修复锚见 §3.2）：断言面为修复后契约
  （未知资产 fetch 得 404、零 `vv-foreign-assets` 缓存条目）；服务端契约另有 cargo 集成锚
  （`server/tests/health.rs` `spa_fallback_gated_on_navigation_accept`）双端把守；
  本机未复跑 playwright，转正后实跑待 CI/实机复核。
- **SWR-CLEAN-03 当前绿**（反向不变量成立）：产物路由的每条 cacheName 都在 current 清单内、
  清单无多余条目。该条为常规断言——它守住「新增族忘进 current 清单」这另一半同族漏配形态，
  使 SWR-CLEAN-02 的正向红锚有对应的绿侧对照。
- **SWR-ROUTE-08 的真网 URL 已订正为实现形态**（2026-11-21，P5 §10.3）：旧字面量
  `@bhxch/vviewer-grammars-full@0.1.1` 是**单包 + 版本段**形态，与实现的拆包档
  （`${scope}/vviewer-grammars-full-p${i}`、unpkg 档不带版本段）不同形——标题却写「拆包档位形态」，
  属隐性断言失效点；订正后为 `https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`。
  **代价（已知、不假红）**：拆包子包尚未发布 → 该真网软锚当前恒 skip（§2.1 / §4.3）。
  后续子包发布后该锚自动恢复真网断言；若届时实现侧改了包名/版本段策略，**须同步改锚**（否则退化为
  恒 skip 的静默失效，见 §2.2 该行注）。
- **残余 A8 的 env 非空态需双态构建**：SWR-MIRROR-01 的期望条数由产物注入的 env 值推导
  （空⇒2 条、非空 http(s)⇒3 条），两种构建形态下都是可执行断言；但 **CI 当前只构建默认形态
  （env 空）**，非空形态的镜像路由（条数/前缀/族归属）需 `VV_FOREIGN_ASSETS=https://<mirror>/`
  的双态构建才能实跑——残余 A7/A8 的 CI 双态构建尚未建立（构建期定型约束，
  `vite.config.ts:45-74,115-119`）。该缺口在本域不可自解（需改 CI 与构建流程），故按「默认态已覆盖、
  非空态待双态构建」记录。
- **跨域路由的运行期覆盖依赖外网（仅 SWR-ROUTE-05/06）**：这两条在离线 CI 上 skip，
  离线等价面由 SWR-TABLE-01（产物层路由归属 + statuses + 过期配额）与 SWR-ROUTE-13
  （零外网活体，假 CDN 本地 fulfill）共同承担。
- **跨域 CDN 档的 grammar 离线能力（遗留 L9 → 已修，2026-11-29 commit 3bb4ab9）**：
  grammar 路由曾为**路径型**规则（`/\/grammars\/.*\.wasm$/`，不锚 host），workbox
  `RegExpRoute` 对**跨域** URL 额外要求「匹配位置 index === 0」→ unpkg / npmmirror 两档的
  wasm URL 曾**不进任何 SW 缓存**（无离线能力）。**终态（翻转裁决落地）**：按 2026-11-28
  设计稿 §3「进缓存，消除缺陷」（推翻 M19 的「不入缓存」现状锚与本表原「加提示」建议，
  提示文案不加），`vite.config.ts` 新增 `GRAMMAR_CDN_RUNTIME_CACHING` 锚 host 专用路由三组
  （unpkg/cn 逐包 + default env 逐基，全字面前缀 + `.wasm` 判别，置于 jsdelivr 通配之前），
  CacheFirst 共享 `vv-grammars-<REV>`；latest 重定向形态的漂移以 BUILD_REVISION 缓存名
  轮换为限；custom 档维持在线直取既有拍板边界。锚面三件套随之翻转/新增：SWR-ROUTE-11
  翻转为「跨域命中同族」、SWR-ROUTE-12 补 grammars custom 负对照、SWR-ROUTE-13 零外网活体
  （断网取回 = 离线承诺直接判据）。
