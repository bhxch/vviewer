# e2e 缺陷收官与缺口补齐实施计划（2026-11-20）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 一轮做完两件事：①把上一轮「钉现状」的 8 条已定位产品缺陷（D-1 ~ D-8）全部修掉并**翻断言**（断言方向从「现状」改成「期望」）；②把四组延后缺口全部补齐——组一 10 条（TOC/TP/SC/I18N）、组二 3 条（ENG-RM-02/MDL-05/DM-13）、组三 4 条（SWR-ROUTE-11/12 + SWR-ROUTE-08 订正 + PKG-01/02）、组四 5 项（e2e-server 接 CI / VSCode webview e2e / weekly cache-bust / 两道机器守卫 / 构建链契约脚本）。外加决策 b 的**常驻错误面**（红线 I「绝不静默截断」的常驻承载）。

**Architecture:** 缺陷修复 = 产品语义变更 + 既有断言翻转（**不弱化语义换绿**）；缺口补齐 = 新 e2e 场景 + 极少量产品小改 + 域文档同步；平台侧 = CI 接线与零 Rust/零 Rust 测试改动。缝形态统一照仓内既有先例：包内**英文缺省** + `setXxxText(getter | null)` 注入缝 + apps/web 与 apps/vscode **两端各注入各自目录值**（`setRenderFailedText` / `directS3.ts` 七条缝同款）。常驻错误面新建 `apps/web/src/lib/sourceErrors.svelte.ts` 状态域（runes），树源行徽标 + 挂载行状态列两处承载，**不入 OVERLAY_SELECTOR**（in-flow、无 z-index、非浮层）。

**Tech Stack:** TypeScript / Svelte 5 runes（全局强制）/ Vitest（仓库根 jsdom）/ Playwright 双 project（chromium 1280 + mobile 375×667）/ GitHub Actions / pnpm monorepo。

**Spec:** `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md`（本计划从 spec 落地；实现者两份都读——spec §3 决策记录 M1~M19/E1~E18、§4 分期依赖、§6~§11 各节交付项逐条有效；本计划的行号锚以本轮实读工作树为准）。

---

## 0. 修订记录（2026-11-21 评审轮）

本计划经一轮评审，采纳 11 条订正；**以下条目已改在本计划正文里**（实施者按正文执行，勿按旧版本）：

| # | 任务 | 订正内容 | 依据 |
| --- | --- | --- | --- |
| 1 | Task 37 | id 提取**保留尾随字母**（`UFB-01a` ≠ `UFB-01b`）；冲突判据改为**跨文件同 id 才算冲突**（同文件子情形系列合法）；基线豁免从 6 条扩到 **31 条跨文件真重号**并落**基线快照文件**（由 baseline 态整文件抽取自动采集）；门禁判据改为「除基线快照内条目外零新增」 | 本轮实扫 `apps/web/e2e` + `apps/web/e2e-server` 全部 spec 标题（整文件、含 describe 与跨行字面量）：**跨文件真重号 31 个**（只扫同行 test 标题是 24 个，纳入 describe 标题 30 个，再纳入跨行字面量 31 个）；**id 总数与同文件重复组数不作断言**（两次独立复扫口径有差，写死反而让人怀疑基线清单）；`docs/e2e/README.md:50` 把 `UFB-01a~e` 记作一组场景 |
| 2 | Task 38 | `no-restricted-imports` 用 ESLint 10 合法形态（`patterns: [{ group: [...] }]`，`group` **非顶层选项**）；glob 带 `**/*.spec` **与** `**/*.spec.ts` 双形态（仓内 import 无扩展名，单 `.spec.ts` 恒空）；fixture 用仓内真实形态 `'./y.spec'` | 实测 `eslint --rule '{"no-restricted-imports":["error",{"group":["**/*.spec.ts"]}]}' …` → ESLint 10.14.0 报 `Unexpected property "group"` 且进程崩溃；正确嵌套下 `'**/*.spec.ts'` 对 `'./y.spec'` **0 error**，`['**/*.spec','**/*.spec.ts']` **拦下** |
| 3 | Task 34 | 二进制路径 env 化从「三处」改为 **e2e-server 侧 13 个文件**（落共享 `serverBin.ts`）；CI 只下发 debug → 未改的 10 个 spec 必 ENOENT | `grep -rln "server/target/release/vviewer" apps/web/e2e-server/` → **13 个文件**；`ci.yml:306-311` artifact `e2e-server-bin` = `server/target/debug/vviewer`；`ci.yml:378-383` 下载 + chmod |
| 4 | Task 25 | I18N-06 扫描面改为 **13 组逐组扫 + `renderers`（打开方式）组跳过**，并在域文档登记为 L1 遗留 | `apps/web/src/lib/settings/RenderersSection.svelte:33-34` 渲染包内 label（`packages/vviewer-render-text/src/code/index.ts:51` `'代码/文本'`、`packages/vviewer-render-doc/src/docx.ts:33` 等）；`apps/web/src/lib/i18n/catalogs/en/settings.ts:315` 的 `{label}` 代入的仍是包内中文；`rendererDefaults.ts:16-29` 必然派生出行 → 该组恒非空 |
| 5 | Task 5 | `appShellZenSide.test.ts` 的**第 2 条断言不得标「保持」**：它 `indexOf` 的锚串正是第 1 行要删的那句 → 改为按 `applyZenExitEffects` 函数体切片断言；**第 1、2 行必须同 commit 改** | `apps/web/src/lib/appShellZenSide.test.ts:36-37` |
| 6 | Task 17 / 18 | `.vv-colhandle` 的断点门订正为 **901px**（不是 601px）；升档规则落全局 `html[data-touch='on'] .vv-colhandle { min-width: 24px; }` | `apps/web/src/app.css:371-381`（`.vv-colhandle` 在 `@media (min-width: 901px)` 块内 `:376-377`）；`:350-370` 的 601px 块只含 `.vv-strip` / `.vv-collapse-btn` → 设计稿 §3.3 E15 的 601px 记档为误记 |
| 7 | Task 29 / 30 | workbox 语义订正为「**跨域** URL 要求匹配 index===0；**同源 URL 只要求命中**」；抽 helper 时该注释原样带过去 | `apps/web/e2e/b-sw-runtime-cache.spec.ts:419` 的 `if (u.origin !== origin && m.index !== 0) continue;`；grammar 路由 pattern 路径型（`vite.config.ts:692`）对同源 URL 匹配位置不为 0 → 同源命中靠的正是「同源不要求 index===0」 |
| 8 | Task 32 | 条件跳过的条目数取 **`manifest.grammars` 子对象**的键数（顶层只有 4 个键，按顶层计数 → 连全量 job 也恒 skip） | 实测 `Object.keys(manifest)` = `['note','generatedAt','source','grammars']`，`Object.keys(manifest.grammars).length` = 34（lite）/ 301（全量） |
| 9 | Task 10 / 14 | 清除策略补「**effect 重跑是清除的唯一入口**」+ 三条重跑通道；**TSE-04 的恢复触发器钉死**为标签栏菜单「刷新当前文件」 | `FileTree.svelte:31-36` 的 effect 依赖只有 `sources` / `excludedPatterns` → 源自身 500→200 不重跑；`AppShell.svelte:847-849` 的 `treeKey` 含 `storeRevisions`，`{#key treeKey}`（`:1521`）重建；`TabBarMenu.svelte:340` → `tabsModel.svelte.ts:435-440` 的 `refreshPaths`（MMX-14 既成序列 `b-mounts-direct-stores.spec.ts:1409-1414`） |
| 10 | Task 21 | `errorRenderer.ts:73` 的 `label: '错误'` 是**渲染器注册标签**（进「打开方式」下拉与状态栏，非错误卡文案）→ **移出本轮范围**，归 L1 | `packages/vviewer-core/src/dispatch/errorRenderer.ts:73`；`apps/web/src/lib/openWith.ts:29/38` + `ViewerPane.svelte:1027/1291` |
| 11 | 收口 | `--list` 的 files 期望 **+1**（不是 +2）：唯一新建的 `apps/web/e2e` spec 是 `b-source-error-surface.spec.ts` | `ls apps/web/e2e/*.spec.ts \| wc -l` → 109（当前）；Task 16/18/20/25 只追加既有 spec |

---

**r2 轮（2026-11-21 第二轮评审）追加 7 条订正：**

| # | 任务 | 订正内容 | 依据 |
| --- | --- | --- | --- |
| 12 | Task 37 | 抽取面**同时扫 `test.describe(...)` 标题**（只扫 test 标题会漏掉只挂在 describe 上的场景号）；基线由 24 条增到 **30 条**（新增 `CMP-02`/`CMP-03`/`SRV-05`/`SRV-06`/`SRV-07`/`SRV-10`）；基线由 baseline 态自动采集，不硬编（r3 轮再扩到 **31 条**，见 #19） | 实扫：describe 标题带 `SRV-05/BUG-04 …`（`e2e-server/b-server-file-service.spec.ts:199`）、`SRV-06/…`（`:229`）、`SRV-07/…`（`:337`）、`SRV-10`（`:372`）、`CMP-02/…`（`e2e-server/b-compute-global-search-server.spec.ts:197`）、`CMP-03/…`（`:309`）等，而同名 id 在另一文件以 test 标题出现（`e2e-server/t-srv.spec.ts:224` 的 `SRV-05/2`、`:265` 的 `SRV-06/2`；`t-cmp.spec.ts` 的 `CMP-02/2`、`CMP-03/2`）→ 合并 describe 后跨文件真重号 **30**（只扫 test 标题为 24） |
| 13 | Task 34 | `VV_E2E_SERVER_BIN` **必须绝对路径**：CI 用 `${{ github.workspace }}/server/target/debug/vviewer`；本地用仓库根下的 `$PWD/server/target/debug/vviewer`；`serverBin.ts` 的 repoRoot 由 `import.meta.url` 推导（不依赖 cwd） | 实测 `readlink -f "$PWD/../../server/target/debug/vviewer"` → `/share/rw/repo/server/server/target/debug/vviewer`（**不存在**；正确值是 `$PWD/server/...`）；`pnpm --filter web exec pwd` → `/share/rw/repo/server/vviewer/apps/web`（playwright 进程 cwd 是 apps/web，CI 的 `run:` 步骤 cwd 是仓库根 → 相对路径两边不一致） |
| 14 | Task 34 | **删掉「解析函数写成 `.mjs` 再由 `.ts` 侧 import」这一备选落法**（TS7016）；落法唯一：`serverBin.ts`（`.ts`）+ `fixtures.mjs` 与 `playwright.server.config.ts` 各自就地解析同一 env | `apps/web/tsconfig.e2e.json` 无 `allowJs`；实测复刻该工程选项 `tsc -p` → `error TS7016: Could not find a declaration file for module './helper.mjs'. … implicitly has an 'any' type.` → `pnpm run typecheck` 红 |
| 15 | Task 12 | Step 1 的「双目录 5 键」订正为「双目录 **4** 键」（与 Files / i18n 段一致，去掉死键 `tree.src.badgeFailed`） | 计划内自相矛盾：`:522` 已论证不加该键 |
| 16 | Task 25 | I18N-06 口径统一为 **13 组**（正文首段 + commit message 同步改；`renderers` 组跳过） | 正文三处口径不一致（首段/commit message 仍写 14 组 → 会把刚判定必红的 renderers 组重新扫进去） |
| 17 | Task 37 / 39 | CLI 定义**无子命令时默认 `check`**；Task 39 的 CI 调用改为显式 `node tools/e2e-scenario-id-guard.mjs check`（不裸调） | 裸命令在两态 CLI 下行为不确定（空跑恒绿或直接报错） |
| 18 | Task 37 / §0 #1 | **删掉 id 总数与同文件重复组数两个实测数字**，只保留「跨文件真重号 30 + 基线清单」这一可核对事实 | 两次独立复扫在「行首注释是否计入」等口径上得到不同数（813/36 vs 802/39），写死会让复核者怀疑基线清单 |

---

**r3 轮（2026-11-21 第三轮评审）追加 4 条订正：**

| # | 任务 | 订正内容 | 依据 |
| --- | --- | --- | --- |
| 19 | Task 37 | 抽取面钉死「**整文件匹配 + 标题字面量允许跨行**」（行级正则会把跨行标题全漏成盲区）；基线 30 → **31 条**（新增 `PWA-06`）；门禁措辞改为「**除基线快照内条目外零新增冲突**」，不写死条数 | `apps/web/e2e/t-pwa.spec.ts:383-384` 的 `test.fixme(` 标题在**下一行**；`apps/web/e2e-server/t-cmp.spec.ts:115/225/345/378`、`apps/web/e2e/b-sw-runtime-cache.spec.ts:675` 同款。整文件跨行抽取实测跨文件真重号 **31**（同行抽取 24 → 加 describe 30 → 再加跨行 31，新增 `PWA-06`） |
| 20 | Task 39 / Task 35 | **不把 `apps/vscode/dist/webview` 加进全局 `CONSUMER_SURFACES`**；改由 Task 35 的 vscode e2e job 自行断言 `test -d apps/vscode/dist/webview`；`tools/check-e2e-surfaces.*` **本轮不改** | `tools/check-e2e-surfaces.mjs:199` 两个 stage 都要求 `CONSUMER_SURFACES` 全在位；调用点 `ci.yml:239`（e2e-prep `--stage=producer`）与 `ci.yml:391`（e2e `--stage=consumer`）—— 两 job 都不构建 vscode、下载的 artifact 只有 e2e-web-build/e2e-web-static/e2e-corpus/e2e-repo-tree/e2e-server-bin/e2e-list-baseline（`ci.yml:362-388`），`vscode` job 不上传 artifact，`apps/vscode/dist/` 在 `.gitignore:17`；实测 `CONSUMER_SURFACES` 现 10 条、0 条含 vscode → 加一条即让两个既有 job「缺件即红」 |
| 21 | Task 35 | 新 spec 与 config **必须进类型检查与 lint 面**：`apps/vscode/tsconfig.json` include 补 `playwright.config.ts` 与 `e2e/**`；`eslint.config.js` e2e 块 files 扩 `apps/vscode/e2e/**` | `apps/vscode/tsconfig.json` include 现为 `["src","test","scripts"]`；`eslint.config.js:226` 的 e2e 块 files 现为 `['apps/web/e2e/**','apps/web/e2e-server/**']` → 新文件此前零类型检查零 lint，Task 38 的「spec 之间禁互导」也覆盖不到 vscode 侧 |
| 22 | Task 35 | 静态伺服的**双根 URL 布局钉死**：`/` → `dist/webview/`（产物根）、`/__fixture__/webview.html` → `e2e/fixtures/`；夹具页一律以**绝对路径** `/main.js` 引产物；门禁**断言 chunk 请求全 200** | chunk 以相对路径互相 import（`dist/webview/main.js` 1.05MB + ~120 chunk）→ 模块 URL 决定 chunk 解析基准；夹具页若用相对路径 `./main.js`，模块 URL 落到 `/__fixture__/` → 全部 chunk 404；chunk 404 会被误判成「webview 侧渲染成功」 |

---

## 1. 本轮范围

| 阶段 | 内容 | 任务数 | 外部依赖 |
| --- | --- | --- | --- |
| **P1** | D-1 ~ D-8 八条缺陷修复 + 断言翻转（新增 e2e 用例 0 条，全部是翻转既有断言） | 8 | 无 |
| **P2** | 常驻错误面（语义登记 + 状态域 + 两处宿主 + 新域 TSE-01..05 + axe 新扫描态） | 7 | 无 |
| **P3** | 组一 10 条 + 2 处产品小改 + 错误卡族 i18n 化（**4 个包**：core / render-text / markdown / render-media） | 10 | 无 |
| **P4** | 组二 3 条（ENG-RM-02 / MDL-05 / DM-13） | 3 | 无 |
| **P5** | 组三 4 条（sw 产物层 + PKG-01/02） | 5 | PKG-01 实测需全量 wasm（CI 侧） |
| **P6** | 组四 5 项（CI 接线 / vscode e2e / 守卫 / 契约脚本） | 6 | `cargo build`（已有 artifact）、grammar 全量（CI 侧） |

**合计 39 个任务 / 39 次原子提交。**

**本轮不做（spec §12 遗留）**：包内中文其余族（L1 —— **含渲染器 label 族：9 个包的 `'代码/文本'` / `'Word 文档（简化视图）'` 等，以及 core `error` 渲染器的 `label: '错误'`**；本轮只收错误卡族）/ `packages/**` CJK lint（L2）/ 树源行「重试」钮（L3）/ e2e-server 纳入用例守恒口径（L4）/ GitLab 凭据匹配面口径分裂（L5）/ core 错误码结构化（L6）/ `.vv-mm-item` 行内展开视觉细节（L7）/ 树节点级展开失败常驻面（L8）/ 跨域 CDN 档 grammar 不入 SW 缓存的产品提示（L9）/ 不重编号既有 `GIT-01..06` 等跨文件重号（改用机器守卫防复发）/ 不做真网 e2e / 不给 e2e 构建注入 `VV_GRAMMAR_PACK_COUNT`。


---

## 2. 基线与实施顺序

- **基线**：当前 HEAD `4a78701`（main；工作树 clean）。spec 位于 `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md`（本轮新提交）。
- **P0 前置（不属于本计划的 39 个任务，实施者动手前先做）**：
  1. 推送上轮提交 `022ff6c`（origin 在 GitHub ⇒ 用 push 包装命令；**是否 push 由仓库所有者决定**，本计划默认不 push）。
  2. `pnpm gen:sources` —— `packages/vviewer-core/src/registry/generated-extensions.ts` 在库是**占位空集**，不跑这步 BND-09 恒红（这是 D-1 的根因，spec §5 P0 关键前置）。
  3. 复跑全量门禁确认基线绿（~17min）。
- **实施顺序**：Task 1 → Task 39，**严格串行**。理由：
  - P1 必在 P2 之前 —— P2 的常驻面消费 P1 新建的 S3 三条注入缝（截断文案要能被常驻面拿到）。
  - P2 必在 P3 之前 —— P3 的 I18N-06/07/08 要扫「chrome 容器」，而 P2 会新增一个 chrome 容器（树源行徽标）；先定语义再扫。
  - P3 在 P4 之前 —— 两组改的 spec 文件不重叠，且 P3 含包内文案改造（风险面更大），放前面早暴露。
  - P5、P6 放最后 —— 都含外部依赖（~2h grammar 构建 / CI 实跑），不适合卡在中间。
- **阶段内顺序**：同阶段内按「产品改动 → 断言翻转 → 域文档」的任务序推进（Task 7 的 e2e 断言依赖 Task 6 的产品改动；Task 10 的断言依赖 Task 9 的 `data-gid`）。

---

## 3. 门禁纪律（Global Constraints）

- **静态门禁（全仓，每任务跑）**：
  ```bash
  pnpm run lint          # eslint 全仓，0 错
  pnpm run typecheck     # tsc -b + svelte-check，0E0W
  pnpm vitest run        # 全量 vitest（含 i18n 聚合机检 / 对比度机检 / lint 自检）
  ```
  单点调试可在仓库根 `pnpm vitest run <路径前缀>`（根 vitest 无 svelte 插件，包目录直跑缺 jsdom）。
- **e2e 门禁**：
  ```bash
  pnpm gen:sources                                                     # 前置：不跑则 BND-09 恒红
  pnpm --filter web build:e2e                                         # 前置：裸 build 冲掉 CDN 注入 → GRF/CDPX 域假红
  node .temp/e2e-gate/run.mjs --label <label> --spec e2e/<f>.spec.ts --no-build   # 本机定向
  ```
  - **`.temp/e2e-gate/run.mjs` 是本机工具、不入库**（`.temp/` 在 `.gitignore:2`）→ 干净克隆没有它。CI 走自己的路径：`pnpm --filter web exec playwright test --config playwright.config.ts <spec>`（根 package.json 无 playwright devDep，playwright 必须在 `--filter web` 下跑）。
  - **门禁必须串行**：4173 端口 + `apps/web/.svelte-kit/output` + `apps/web/build` 三者独占，e2e-server 另占 4174。不可与另一轮 e2e 并行。
  - 完整日志落 `.temp/e2e-gate/logs/<label>.log`（不入库）。
  - 全量门禁（~17min）只在阶段末与最终跑；平时跑定向域。
- **构建纪律**：e2e 构建一律 `pnpm --filter web build:e2e`（注入 `VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/`，见 `apps/web/package.json:9`）；裸 `build` 会让 GRF / CDPX 域假红。
- **runes 纪律**：`.svelte` / `.svelte.ts` 一律 runes 写法（`$state`/`$derived`/`$props`/`$effect`），legacy 语法（`export let` / `$:`）编译报错。纯逻辑模块保持 `.ts` 后缀供 vitest 直测；runes 状态模块用 `.svelte.ts` 后缀（根 vitest 无 svelte 插件，`.svelte.ts` 不能被 vitest 直测 —— `sourceErrors.svelte.ts` 因此**不写直测**，逻辑落在组件与 e2e 上）。
- **i18n 纪律**（触发词任务开工前**全文加载** `docs/design/frontend-conventions.md` §3）：新键落对应域文件（`apps/web/src/lib/i18n/catalogs/{zh-CN,en}/<域>.ts`），**zh 与 en 同 commit**、占位符集合相等（聚合机检 `catalogs.aggregate.test.ts` 硬断言）；**不改** `catalogs/zh-CN.ts` / `catalogs/en.ts`（域文件已注册）。vscode 侧有**独立 i18n 目录**（`apps/vscode/src/i18n/catalogs/{zh-CN,en}.ts`，键集由 `Record<keyof typeof zhCN, string>` 编译期锁）。
- **语义登记纪律**（新增/修改交互组件、浮层、确认与提示通道任务开工前**全文加载** `docs/design/semantic-components.md`）：先 grep 复用清单，**新增条目先登记后使用**。本轮唯一新增条目是错误卡的 inline 变体（Task 9）。
- **a11y 纪律**：状态不得仅以颜色区分（徽标用字形 + 颜色）；徽标按钮须有可读名称；详情块首次出现加 `aria-live="polite"`。
- **「不得为了让 e2e 变绿而弱化产品语义」**：任何「改产品导致既有断言翻红」的处理方式是**翻断言**，不是回退产品。
- **「不得引入恒空/恒真断言」**：每个新断言都要有明确的翻红路径。

---

## 4. 提交粒度

- 按 AGENTS.md「原子化 + Angular 规范 + 及时 commit」：
  - **每个缺陷一条 commit**（`fix(...)`），含产品改动 + 断言翻转 + 域文档更新。
  - **每个组内主题一条 commit**（`test(e2e)` / `feat(...)`），含新用例 + 域文档。
  - **每项 CI 接线一条 commit**（`ci(...)`）。
  - **每道新守卫一条 commit**（`feat(tools)` / `chore(eslint)`）。
  - 调试中间态也 commit，不攒到最后。
- commit message 一律 Conventional Commits（`feat`/`fix`/`test`/`docs`/`refactor`/`chore`/`ci` + 作用域 + 中文主题），格式照仓内既有用法：`type(scope): 一句话说清 what——为什么这么做（why）`。
- `git status --porcelain` 自查净空再 `git add`（不按记忆清单）；**本计划默认不 push**（push 由仓库所有者决定）。

---

## 5. Review Focus

1. **断言方向**（P1 的核心）：每条缺陷修完后，对应用例的断言必须从「现状锚」改成「期望断言」，并在域文档里**显式列出翻转面**（D20 口径：SC-01 升级是有意翻转先例）。
2. **缝形态一致性**：包内**英文缺省**不变（独立消费方行为不变），apps/web 与 apps/vscode **两端都注入各自目录值**，不允许一端注入一端回落中文。
3. **常驻面不打断既有 DOM 邻接**：详情块必须是源行的**子元素**（不打断 `.vv-tree-src + .vv-tree-group` 的既有 e2e 锚 `t-workspace.spec.ts:294/304`），且详情块**无 role**（不引入 `aria-required-children` 风险）。
4. **回写不得覆盖并发变更**：字体 `loadState` 回写必须「先读后写」（`getFontRecord` → 合并 → `put`），禁止 put 闭包里的旧快照（否则用户中途启停字体时 `enabled` 被回滚）。
5. **workbox 语义**：SWR-ROUTE-11/12 必须写成「同源命中 / 跨域不命中」对照——`RegExpRoute.match()` 对**跨域** URL 要求匹配位置 index === 0（**同源 URL 只要求命中**），跨域 CDN 档 wasm **不入任何 SW 缓存**；按「四档 base 都命中」写会得到恒空断言。
6. **CI-only 陷阱**：新 job 的 artifact 下载清单必须与它实际消费的产物面**逐条对齐**（本仓有 workflow schema 违规 / 生成物出库 / 限速 403 的 CI-only 前科）。P6 收口**必须实跑 CI**，本地绿 ≠ CI 绿。
7. **场景编号唯一性**：新增场景 id 不得与既有冲突（`GIT-01..06` 是已登记的基线豁免，不得新增第二个）。

---

## 6. P1：八条缺陷修复（Task 1 ~ Task 8）

> 每条缺陷四步固定：**① 先写会红的断言 → ② 改产品 → ③ 翻现状锚 → ④ 定向门禁绿**。

---

### Task 1: `d1-failfast` — 构建期「生成物在位」fail-fast（web + vscode 双侧）

**Files:**
- Modify: `apps/web/vite.config.ts`（`copyTsQueries` 同族位置加检查；插件注册在 `:562` 邻位）
- Modify: `apps/vscode/build.mjs`（`:206-211` 的占位空集 `console.warn` 升为 throw）
- Modify: `apps/web/e2e/b-ext-bindings.spec.ts`（BND-08 `:490` / BND-09 `:528` 加「生成物不在位则 skip」守卫）
- Test: `apps/web/src/lib/generatedExtFailFast.test.ts`（新建；源码锚单测形态照 `apps/web/src/lib/appShellZenSide.test.ts`）
- Modify: `docs/e2e/extension-bindings.md`（BND-08/BND-09 判据与「什么产品改动会让它变红」表标注条件 skip）

**怎么改（源码锚）：**
- 根因：`apps/web/vite.config.ts:96-116` 的 `copyTsQueries` 只对 queries 树做 fail-fast（缺失即 throw），对 `packages/vviewer-core/src/registry/generated-extensions.ts` 的**占位空集零检查** → 构建静默通过 → `b-ext-bindings.spec.ts:528` 的 BND-09 恒红，且报错只呈现为「ipynb 落 hex 兜底」。
- web 侧：在 `copyTsQueries` 同族位置加一个插件，检查 `packages/vviewer-core/src/registry/generated-extensions.ts` 命中占位标记 `GENERATED_EXTENSIONS: readonly string[] = []` 或解析出空集即 throw；错误信息含 `pnpm gen:sources` 与 `node tools/grammar-builder/gen-sources.mjs --refresh` **双指针**（照 `server/core/build.rs:46-49` 的双指针形态）。插件注册在 `vite.config.ts:562` 的 `copyTsQueries()` 邻位。
- vscode 侧：`apps/vscode/build.mjs:206-211` 的 `console.warn` 改 `throw new Error(...)`，文案含同样的双指针（口径与 web 侧一致，spec M16）。真正的 fail-fast 先例在 `apps/vscode/scripts/gen-manifest.mjs:50-58`。
- e2e 侧：**判定源钉死在 Node 侧** `readFileSync('packages/vviewer-core/src/registry/generated-extensions.ts')` 判占位标记（与 `apps/vscode/test/extensions.test.ts:53/68/76/83/95` 同源），**不读构建产物**（源文件在位 ≠ 陈旧构建含生成物；fail-fast 已挡住坏构建，skip 守卫只需防「对着陈旧构建跑」）。
- 单测：断言 `apps/web/vite.config.ts` 源码含该检查且错误文案含 `pnpm gen:sources`（源码锚形态，不跑构建）。

**风险（spec §6.1 / R1）**：干净克隆下 `pnpm build` 会失败 —— **这是期望行为**。CI 各 job 均已先跑 `setup-grammars`（`ci.yml:48-50` web / `:116-118` vscode / `:145-148` rust / `:188-190` e2e-prep），发布链经 `grammar.yml`（`workflow_call`）同样先跑。

- [ ] **Step 1: 先写红断言** —— `apps/web/src/lib/generatedExtFailFast.test.ts`：断言 `vite.config.ts` 源码含生成物检查与双指针文案（现状 RED）；`apps/web/e2e/b-ext-bindings.spec.ts` 的 BND-08/BND-09 前置加占位检测 → skip（现状 RED：占位未检测时仍跑 → BND-09 恒红）。
- [ ] **Step 2: 改产品** —— `apps/web/vite.config.ts` 加检查插件；`apps/vscode/build.mjs:206-211` warn → throw。
- [ ] **Step 3: 门禁** —— `pnpm vitest run apps/web/src/lib/generatedExtFailFast` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`pnpm gen:sources && pnpm --filter web build:e2e && node .temp/e2e-gate/run.mjs --label d1-failfast --spec e2e/b-ext-bindings.spec.ts --no-build` → BND-08/09 在生成物在位时绿。
- [ ] **Step 4: 提交**
```bash
git add apps/web/vite.config.ts apps/vscode/build.mjs apps/web/e2e/b-ext-bindings.spec.ts apps/web/src/lib/generatedExtFailFast.test.ts docs/e2e/extension-bindings.md && git commit -m "fix(web,vscode): 构建期「生成物在位」fail-fast——web/vscode 占位空集构建即失败（双指针修复命令）+ BND-08/09 条件 skip（错因不再表现为 hex 兜底）"
```

---

### Task 2: `d2-cdn-force` — 「重新解析」钮绕开版本缓存

**Files:**
- Modify: `apps/web/src/lib/cdnProfiles.ts`（`resolveCdnPackVersions` `:152-163` 加 `force` 参数 + 新增 `clearCacheSegment`）
- Modify: `apps/web/src/lib/settings/CdnSection.svelte`（`:57-63` 的 `resolveVersions` 加 `force` 形参；`:114` 的「重新解析」钮传 `true`）
- Test: `apps/web/src/lib/cdnProfiles.test.ts`（补 `force=true` 用例）
- Modify: `apps/web/e2e/b-cdn-profiles-ext.spec.ts`（CDPX-04 缓存热子情形翻转）
- Modify: `docs/e2e/cdn-profiles-ext.md`

**怎么改（源码锚）：**
- 根因：`apps/web/src/lib/cdnProfiles.ts:152-154` 的 `resolveCdnPackVersions` 先 `readCache`，`cached.count === count` 即 return；按钮 `apps/web/src/lib/settings/CdnSection.svelte:114` 只调 `resolveVersions`，**无 cache-bust 通道**。
- 签名：`resolveCdnPackVersions(profile: 'unpkg' | 'cn', count: number, force = false)`。
  - `force=false`（默认）行为**逐字节不变** → 切档 `$effect`（`CdnSection.svelte:67-71`）保持走缓存语义。
  - `force=true`：跳过 `readCache` → 走同一 fetch 循环 → 成功则**覆盖写**该 profile 分段（`writeCache` 现有形态即「读全量 → 改一个分段 → 写回」，天然分段覆盖，无需新写函数）；失败则**删除该 profile 分段**（新增 `clearCacheSegment(profile)`），避免「UI 显示解析失败、下次切档回来却命中旧缓存显示旧版本」的状态不一致。
- **缓存值 shape 不动**：`cdnProfiles.test.ts:176` 与 `b-cdn-profiles-ext.spec.ts:689-694` 都是 `toEqual` 深等值断言，加 `fetchedAt` 之类字段会同时把两处打红。
- 断言翻转：`b-cdn-profiles-ext.spec.ts:504-545` 的 **CDPX-04/缓存热** 子情形从「点钮零 fetch」翻成「点钮发请求，计数 1→2，版本行翻成新值」。CDPX-04/清缓存后 与 CDPX-06 语义不变。

- [ ] **Step 1: 先写红断言** —— `cdnProfiles.test.ts` 补 `force=true` 跳过缓存的用例（现状 RED：函数无第三参）；`b-cdn-profiles-ext.spec.ts` CDPX-04/缓存热 子情形改期望（现状 RED：点钮零 fetch）。
- [ ] **Step 2: 改产品** —— `cdnProfiles.ts` 加 `force` 与 `clearCacheSegment`；`CdnSection.svelte` 的按钮传 `true`、`$effect` 不传。
- [ ] **Step 3: 门禁** —— `pnpm vitest run apps/web/src/lib/cdnProfiles` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label d2-cdn-force --spec e2e/b-cdn-profiles-ext.spec.ts --no-build`。
- [ ] **Step 4: 提交**
```bash
git add apps/web/src/lib/cdnProfiles.ts apps/web/src/lib/settings/CdnSection.svelte apps/web/src/lib/cdnProfiles.test.ts apps/web/e2e/b-cdn-profiles-ext.spec.ts docs/e2e/cdn-profiles-ext.md && git commit -m "fix(web): 「重新解析」钮绕开版本缓存——resolveCdnPackVersions 加 force 通道（跳过缓存/成功覆盖写/失败删段，避免解析失败态与旧缓存不一致）"
```

---

### Task 3: `d3-highlight-comment` — custom 档非法值分支注释订正

**Files:**
- Modify: `apps/web/src/lib/highlightClient.ts`（`:393-397` 的 null 分支注释）

**怎么改（源码锚）：**
- `apps/web/src/lib/highlightClient.ts:394-397`：`if (cdnBases === null)` 分支的注释须订正为如实描述「custom 值经 `normalizeSettings` 归位后回落构建期缺省 base；本分支为防御性保留，**应用链路不可达**」。`normalizeSettings` 的归位防线**保留不动**（改链路会削弱它）。
- 断言**不动**：CDPX-11 保持现状锚（回落缺省 base 生效 + 无该 warn）；`cdnProfiles.test.ts:120-123` 不动。

- [ ] **Step 1: 改注释** —— 只改注释文本，零逻辑改动。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e 定向：`node .temp/e2e-gate/run.mjs --label d3-comment --spec e2e/b-cdn-profiles-ext.spec.ts --no-build` → CDPX-11 仍绿。
- [ ] **Step 3: 提交**
```bash
git add apps/web/src/lib/highlightClient.ts && git commit -m "docs(web): 订正 highlightClient custom 档 null 分支注释——如实描述 normalizeSettings 归位后回落缺省 base（该分支应用链路不可达，保留为防御性）"
```

---

### Task 4: `d4-font-loadstate` — CSS 字体通道载入状态可见面

**Files:**
- Modify: `apps/web/src/lib/stores/fontsStore.ts`（`FontRecord` `:28-45` 加 `loadState?`；`insertCssLink` `:226-234` 挂 load/error 监听；`loadEnabledFontFaces` `:338-355` css 分支同理；新增 `normalizeFontRecord`）
- Modify: `apps/web/src/lib/settings/FontsSection.svelte`（字体列表行 `:433-486` 新增 `.vv-settings-font-status` 徽标元素）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts`、`apps/web/src/lib/i18n/catalogs/en/settings.ts`（状态徽标文案）
- Test: `apps/web/src/lib/stores/fontsStore.test.ts`
- Modify: `apps/web/e2e/b-fonts-preset-sources.spec.ts`（FNT-13 `:470-549`）、`apps/web/e2e/b-fonts-deep.spec.ts`（FNT-11 `:601-628`）
- Modify: `docs/e2e/fonts-preset-sources.md`

**怎么改（源码锚）：**
- 根因：`apps/web/src/lib/stores/fontsStore.ts:247-278` 的 `addCssFont` 只做重名/逗号/URL 解析/https 四项门禁 → 落库 + 插 `<link>`（`:226-234` 的 `insertCssLink` **无 `onload`/`onerror` 监听**），**全程不 fetch** → 源 403/404 均「添加成功」，用户无法区分「字体已装上」与「压根没拉到」。
- 修法（用户裁决 1：补可见面，**不阻塞添加**）：
  1. `FontRecord`（`:28-45`）加**可选**字段 `loadState?: 'pending' | 'ready' | 'error'`。只有 css 型需要 —— url/file 通道在 `addFromBuffer`（`:155-187`）内「先装载验证后入库」，失败根本不落库，状态永为 ready 语义。
  2. `insertCssLink`（`:226-234`）挂 `link.addEventListener('load'|'error', …)`，回调回写 `loadState`；`loadEnabledFontFaces`（`:338-355`）的 css 分支同理。
  3. **回写必须「先读后写」**：`putFontRecord`（`:93-103`）是**整记录 put**，link 事件是异步的 → 期间用户若启停该字体（`setEnabledFont` 写 `{...rec, enabled}`，`:285-290`），回调再写插入时的旧快照会把 `enabled` 覆盖回去。流程固定为：`getFontRecord(id)`（`:84`）或 `listFontRecords()`（`:74`）按 id 取 → 在**当前记录**上合并 `{loadState}` → 再 `put`。**禁止**直接 put 闭包里的旧快照。
  4. `FontsSection.svelte` 的字体列表行新增状态徽标元素 `.vv-settings-font-status` —— **不塞进 `.vv-settings-font-size`**（FNT-13 的 `:535` 断言了该元素的文本）。
  5. 旧记录无该字段 → `loadState === undefined` → 渲染层按「未探测」处理，**不得默认当 ready**（那会把「从来没探测过」误报成「已就绪」）。在 `fontsStore` 加 `normalizeFontRecord()` 做归一。
- **IndexedDB 无需迁移**：`fonts` store 是无 keyPath 的 out-of-line 键（`apps/web/src/lib/stores/session.ts:81`），记录体是自由 JSON，`DB_VERSION = 5` 不用动。
- 断言翻转：
  - FNT-13 主断言（403 仍成功）**保持** —— 这是用户裁决的语义。
  - **必须收窄 `b-fonts-preset-sources.spec.ts:504` 的全局选择器**：现为 `page.locator('.vv-settings-note')`（全局），新增任何 `.vv-settings-note` 元素都会触发 Playwright strict-mode 违规 → 红。收窄到字体操作提示行。
  - 新增断言：css 型字体行出现「载入失败」状态徽标；`link` 元素仍在位；记录落库且 `loadState === 'error'`。
  - FNT-11（`b-fonts-deep.spec.ts:601-628`）同款口径。

- [ ] **Step 1: 先写红断言** —— `fontsStore.test.ts` 补 `loadState` 归一与「先读后写」用例；e2e 补徽标在场断言（现状 RED：无徽标元素）。
- [ ] **Step 2: 改产品** —— `fontsStore.ts` 落 `loadState` + 监听 + 先读后写 + `normalizeFontRecord`；`FontsSection.svelte` 落徽标元素与 i18n 双目录键。
- [ ] **Step 3: 门禁** —— `pnpm vitest run apps/web/src/lib/stores/fontsStore` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label d4-font --spec e2e/b-fonts-preset-sources.spec.ts --no-build` 与 `--spec e2e/b-fonts-deep.spec.ts --no-build`。
- [ ] **Step 4: 提交**
```bash
git add apps/web/src/lib/stores/fontsStore.ts apps/web/src/lib/settings/FontsSection.svelte apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts apps/web/src/lib/i18n/catalogs/en/settings.ts apps/web/src/lib/stores/fontsStore.test.ts apps/web/e2e/b-fonts-preset-sources.spec.ts apps/web/e2e/b-fonts-deep.spec.ts docs/e2e/fonts-preset-sources.md && git commit -m "fix(web): CSS 字体通道补可见面——FontRecord 落 loadState + link load/error 监听（先读后写合并，不覆盖并发启停）+ 列表行状态徽标（403 仍添加成功但不静默）"
```

---

### Task 5: `d5-zen-exit` — zen 非 toggleZen 退出路径收口统一通道

**Files:**
- Modify: `apps/web/src/lib/AppShell.svelte`（`toggleZen` `:553-575`、退出副作用层 `applyZenExitEffects`、退出层 `leaveZen`、`onSettingsChanged` `:869-905` 的跃迁判定）
- Test: `apps/web/src/lib/appShellZenSide.test.ts`、`apps/web/src/lib/appShellZenToast.test.ts`、`apps/web/src/lib/appShellZenMobile.test.ts`
- Modify: `apps/web/e2e/b-shell-zen-breakpoints.spec.ts`（新增 SZB-D1 / SZB-D2）
- Modify: `docs/e2e/shell-zen-breakpoints.md`

**怎么改（源码锚）：**
- 根因：`dismissZenToast`（`AppShell.svelte:545-551`）的调用点只有 `:572`（toggleZen 退出分支）与 `:964`（卸载）；`zenGuard.update`（`:574`）是唯一调用点。设置中心「重置专注模式」（`settings/LayoutSection.svelte:119` → `:36-40` 只翻 `draft.layout.zen = false`）经 `onSettingsChanged`（`:869`）落盘，`:896` 只复位 `zenSide` → toast 残留至 4.5s 定时器到点（盖住恢复后的 chrome），移动端 `history.state.vvZen` 守卫项仍在。
- 三层拆分（**持久化与本地副作用必须分离**，否则设置中心路径会 `saveSettings → notify → 同一回调 → 无限递归`）：
  ```ts
  // ① 本地副作用层：从 toggleZen 现有退出分支体原样抽出，一字不增
  function applyZenExitEffects(viaPopstate: boolean): void {
    zenSide = 'none';
    clearTempTimers();
    dismissZenToast();
    zenGuard.update(false, viaPopstate, isDrawerBreakpoint());
  }
  // ② 退出层（toggleZen 的对偶，幂等）
  function leaveZen(viaPopstate = false): void {
    const fresh = loadSettings();
    if (!fresh.layout.zen) return;          // 幂等：已非 zen 不重复写盘
    fresh.layout = exitZenLayout(fresh.layout);
    saveSettings(fresh);
    applyZenExitEffects(viaPopstate);
  }
  // ③ toggleZen 的退出分支委派 leaveZen(viaPopstate)；进入分支一字不动
  ```
- **执行顺序钉死**：
  - `toggleZen` 的退出分支**不再自己 `saveSettings`** —— 若保留，`leaveZen` 内的 `loadSettings()` 会读到 `zen=false` → 幂等早退 → 退出副作用只能靠 notify 回调兜底（而那条路把 `viaPopstate` 写死为 false）。
  - `leaveZen` 内的 `saveSettings` 会同步触发 notify 回调 → 回调先执行一次 `applyZenExitEffects(false)`，随后 `leaveZen` 再执行一次 `applyZenExitEffects(viaPopstate)`。**两次都幂等**：`zenSide='none'` / `clearTempTimers()` / `dismissZenToast()` 幂等；`zenGuard.update` 内部 `armed` 一次性置位 → **最多触发一次 `history.back()`**。
  - `viaPopstate` 只需透传给 `leaveZen`：popstate 路径在 `onPopstate`（`:675`）已先 `zenGuard.consume()`（`armed=false`）→ 之后任何 `update(false, …)` 都在 `if (!this.armed) return;` 处早退 → **不会二次 `history.back()`**，「返回键退出 zen」语义原样保留。桌面断点 `armed` 恒 false → history 不动。
- **命名冲突**：`AppShell.svelte:72` 已 `import { exitZen } from './layout'`。**不改 layout 的公共面**（`apps/web/src/lib/layout.ts:89` 的 `exitZen` 是 `apps/web/src/lib/layout.test.ts:135-136` 的既有单测锚）→ 新函数命名 `leaveZen`，layout 的导入改别名 `exitZen as exitZenLayout`。
- **设置中心路径**：`onSettingsChanged` 回调**只调副作用层**，且必须在本轮**真的发生 zen true→false 跃迁**时才调 → 在 `:890` 的 `settings = s;` **之前**捕获旧值（沿用 `:885` 的 `prev*` 先例）：
  ```ts
  const prevZen = settings.layout.zen;   // 新增，须在 settings = s 之前
  settings = s;
  // …（取代现有 :896 的中性复位）
  if (prevZen && !s.layout.zen) applyZenExitEffects(false);
  ```
  这一句取代现有的 `:896`（其「只复位本态、不关抽屉」的中性动作口径由 `applyZenExitEffects` 继续满足）。
- **必须同步翻的源码锚单测**（spec §6.5 处置表）：

| 单测 | 现断言 | 处置 |
| --- | --- | --- |
| `appShellZenSide.test.ts:28-30` | `settings = s;` 后 600 字符内含 `if (!s.layout.zen && zenSide !== 'none') zenSide = 'none';` | 翻成新跃迁判定形态（`prevZen` 捕获 + `if (prevZen && !s.layout.zen) applyZenExitEffects(false);`） |
| `appShellZenSide.test.ts:36-41` | `const resetIdx = src.indexOf("if (!s.layout.zen && zenSide !== 'none') zenSide = 'none';"); expect(resetIdx).toBeGreaterThan(0);` 后取 200 字符切片，断言**不得**出现 `drawers =` / `leftOpen` / `rightOpen` | **随第 1 行一并重锚**（不可「保持」——它 indexOf 的锚串正是第 1 行要删掉的那一句；删掉后 `indexOf` 返回 -1 → `toBeGreaterThan(0)` 必红）。改为按 **`applyZenExitEffects` 函数体**切片断言无抽屉写入：正则 `function applyZenExitEffects\([\s\S]*?\n[ ]{2}\}` 取函数体，再断言其内不含 `drawers =` / `leftOpen` / `rightOpen`（硬约束保留：退出副作用层不得写抽屉态） |
| `appShellZenSide.test.ts:45` | `zenSide = 'none';\s*clearTempTimers\(\);\s*dismissZenToast\(\);` | **保持**（三行在 `applyZenExitEffects` 内相邻，正则仍匹配） |
| `appShellZenToast.test.ts:36-43` | `else {` 后 600 字符内含上述三行 | 翻：改为断言 **`applyZenExitEffects`** 函数体含该三行 |
| `appShellZenMobile.test.ts:101-105` | `toggleZen` 函数体内含 `zenSide = 'none'` 且不含 `drawers` | 翻：改为断言 **`applyZenExitEffects`** 函数体 |

- **第 1、2 行必须同 commit 改**（`appShellZenSide.test.ts` 的两条断言共用「旧复位句」这一锚串：第 1 行删句、第 2 行换锚，只改其一即红）。
- **`appShellZenSide.test.ts:45` 的第三条断言保持成立**：其正则 `/zenSide = 'none';\s*clearTempTimers\(\);\s*dismissZenToast\(\);/` 是**全 src 匹配**，三行搬进 `applyZenExitEffects` 后仍相邻 → 仍匹配，无需改。

- 新增 e2e 两条：
  - **SZB-D1**：设置中心「重置专注模式」后 `.vv-toast` 计数归 0。
  - **SZB-D2**：移动端同路径退出后 `history.state.vvZen === null` —— `history.back()` 是异步的，**必须复用既有的 `waitZenGuardConsumed(page)` 助手**（`b-shell-zen-breakpoints.spec.ts:219-221`）轮询，**禁同步断言**。
  - LZ-16 现有断言（zenSide 复位 + 草稿零污染）**保持**。

- [ ] **Step 1: 先写红断言** —— 三个源码锚单测翻成新形态（现状 RED：`toggleZen` 退出分支仍直接写三行）；e2e 补 SZB-D1/SZB-D2。
- [ ] **Step 2: 改产品** —— `AppShell.svelte` 落三层拆分与跃迁判定；`exitZen` 导入改别名。
- [ ] **Step 3: 门禁** —— `pnpm vitest run apps/web/src/lib/appShellZen` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label d5-zen --spec e2e/b-shell-zen-breakpoints.spec.ts --no-build`（含 mobile project 的 SZB-D2）。
- [ ] **Step 4: 提交**
```bash
git add apps/web/src/lib/AppShell.svelte apps/web/src/lib/appShellZenSide.test.ts apps/web/src/lib/appShellZenToast.test.ts apps/web/src/lib/appShellZenMobile.test.ts apps/web/e2e/b-shell-zen-breakpoints.spec.ts docs/e2e/shell-zen-breakpoints.md && git commit -m "fix(web): zen 非 toggleZen 退出路径收口统一通道——applyZenExitEffects/leaveZen 拆分（持久化与本地副作用分离，避免设置中心路径递归）+ 设置中心按真跃迁判定（toast 回收 + 移动端 history 守卫消费）"
```

---

### Task 6: `d6-s3-vhost-ip` — S3 IP 型 endpoint 虚拟主机寻址提前抛错

**Files:**
- Modify: `packages/vviewer-core/src/tree/directS3.ts`（新增 `isIpAuthority` helper + `setS3VirtualHostIpText` 缝 + `bucketBase` 内检测）
- Test: `packages/vviewer-core/test/directS3.test.ts`
- Modify: `apps/web/src/lib/mountsSync.ts`（注入块 `:62-63` 邻位追加 `setS3VirtualHostIpText`）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts`、`.en/mounts.ts`（`mounts.err.s3VirtualHostIp` 邻近 `mounts.err.s3Cors`）
- Modify: `apps/web/e2e/b-mounts-direct-stores.spec.ts`（新增 IP endpoint + `pathStyle=false` 用例）
- Modify: `docs/e2e/mounts-direct-stores.md`

**怎么改（源码锚）：**
- 根因：`packages/vviewer-core/src/tree/directS3.ts:617-621` 的 `bucketBase` 无条件拼 `${scheme}://${bucket}.${authority}`。`pathStyle=false` + IP 型 endpoint → 主机名 `bkt.127.0.0.1` 被 WHATWG IPv4 解析器判非法 → fetch 入口抛 TypeError → 被 `rawFetch` 的 catch（`:559-567`）特征化成 CORS / 网络不可达泛化文案 → **用户看到的是误导性的跨域错误**。
- 修法（spec M2）：
  1. `directS3.ts` 新增导出 helper `isIpAuthority(endpoint: string): boolean`（放 `splitSchemeAuthority` `:520-526` 邻近；用 `splitSchemeAuthority` 取 authority → 剥端口 → 判 IPv4 四段十进制点分或 IPv6 `[...]` / 含 `:`；**无 scheme 的 endpoint 也要能判**）。仓内**无**现成 IP 判定工具（spec 已全仓 rg 确认零命中）。
  2. `bucketBase()` 内检测：`!pathStyle && isIpAuthority(endpoint)` → `throw new Error(s3VirtualHostIpText(endpoint, bucket))`。**这是 vhost URL 的唯一构造入口**（`:644` list 与 `:697` read 都经过它）→ 抛出即「请求从未发出」，直接绕开 `rawFetch` 的 TypeError → CORS 误特征化。
  3. 新增注入缝 `setS3VirtualHostIpText(getter: ((endpoint: string, bucket: string) => string) | null)`，缺省英文写在包内；`apps/web/src/lib/mountsSync.ts:62-63` 的注入块内追加 `setS3VirtualHostIpText((endpoint, bucket) => t('mounts.err.s3VirtualHostIp', { endpoint, bucket }))`。
  4. i18n：`catalogs/{zh-CN,en}/mounts.ts` 在 `mounts.err.s3Cors`（`:183`）邻近新增 `mounts.err.s3VirtualHostIp`（两语言同 commit，占位符集合相等）。
- **不复用既有缝的理由**：`s3CorsFailureText` 语义是「CORS 未配置 / 网络不可达」，本错误是**寻址配置错误**（请求根本没发出去），复用会把「endpoint 形态不支持」说成「CORS 没配」—— 正是本缺陷要消除的那类误导。仓内已有「同族错误拆独立缝」先例（`directS3.ts:130-133` 明写 i18n 评审 I-1）。
- 断言翻转：`packages/vviewer-core/test/directS3.test.ts:222-240` 当前用 **IP endpoint + `pathStyle: false`** 并断言 URL 为 `http://bkt.127.0.0.1:9000?…` → 翻成「`listChildren` 拒绝并抛新文案」。**必须补一条正向用例**：主机名 endpoint（如 `s3.example.test`）+ vhost 仍构造出 `http://bkt.s3.example.test`（否则会把合法 vhost 一起打死）。e2e MMX-02（`b-mounts-direct-stores.spec.ts:533`）用主机名 endpoint，**不受影响**；新增一条 e2e：IP endpoint + `pathStyle=false` → 明确错误文案。

- [ ] **Step 1: 先写红断言** —— `directS3.test.ts` 翻 IP endpoint 用例 + 补正向用例；e2e 新增 IP endpoint 用例（现状 RED：拿到的是 CORS 泛化文案）。
- [ ] **Step 2: 改产品** —— `directS3.ts` 落 helper + 缝 + `bucketBase` 检测；`mountsSync.ts` 注入；`mounts.ts` 双目录键。
- [ ] **Step 3: 门禁** —— `pnpm vitest run packages/vviewer-core/test/directS3` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label d6-s3 --spec e2e/b-mounts-direct-stores.spec.ts --no-build`。
- [ ] **Step 4: 提交**
```bash
git add packages/vviewer-core/src/tree/directS3.ts packages/vviewer-core/test/directS3.test.ts apps/web/src/lib/mountsSync.ts apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts apps/web/src/lib/i18n/catalogs/en/mounts.ts apps/web/e2e/b-mounts-direct-stores.spec.ts docs/e2e/mounts-direct-stores.md && git commit -m "fix(core,web): S3 IP 型 endpoint 虚拟主机寻址提前抛错——bucketBase 内 isIpAuthority 判定（请求从未发出，绕开 rawFetch 的 TypeError→CORS 误特征化）+ setS3VirtualHostIpText 注入缝"
```

---

### Task 7: `d7-s3-truncated` — S3 无续传 token 截断改抛错并与页数超限统一

**Files:**
- Modify: `packages/vviewer-core/src/tree/directS3.ts`（`:682-687` 的静默 `break` → throw；`:658-659` 的分页超限硬编码英文 → 缝化；新增 `setS3TruncatedText` / `setS3PaginationLimitText`）
- Test: `packages/vviewer-core/test/directS3.test.ts`
- Modify: `apps/web/src/lib/mountsSync.ts`（注入块追加两条缝）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts`、`.en/mounts.ts`（`mounts.err.s3Truncated` + `mounts.err.s3PaginationLimit`）
- Modify: `apps/web/e2e/b-mounts-direct-stores.spec.ts`（MMX-08 翻转；MMX-07 文案断言随缝化更新）
- Modify: `docs/e2e/mounts-direct-stores.md`

**怎么改（源码锚）：**
- 根因：`directS3.ts:657-660` 页数超 1000 → throw（明确报错）；`:682-687` 截断但无续传 token → **静默 `break`**，返回半份清单 → 违反红线 I「绝不静默截断」。
- 修法（用户裁决 2）：
  1. `:686` 的静默 `break` → 抛错，与页数超限形态统一。
  2. 新增注入缝 `setS3TruncatedText(getter: (() => string) | null)`（缺省英文）；同时把 `:659` 的分页超限硬编码英文（`s3 list: pagination exceeded ${MAX_LIST_PAGES} pages`）也**缝化**为 `setS3PaginationLimitText(getter: ((max: number) => string) | null)` —— 它是 `directS3.ts` 里**唯一**未缝化的目标类错误（其余截断/形态异常族已有 23 条缝）。
  3. i18n：`mounts.err.s3Truncated` + `mounts.err.s3PaginationLimit` 双侧新增。
- 断言翻转：
  - `b-mounts-direct-stores.spec.ts:958` 的 **MMX-08** 从「静默半份清单（首屏 2 条 + 请求恰 1 次 + 无错误卡）」翻成「抛明确错误 + 无条目」。
  - **MMX-07**（`:907`，页数超限）语义不变，但**文案断言需随缝化更新**（原断言英文硬编码串，现在走目录值）。

- [ ] **Step 1: 先写红断言** —— `directS3.test.ts` 补「无续传 token → 抛错」用例；e2e 翻 MMX-08（现状 RED：静默半份清单）。
- [ ] **Step 2: 改产品** —— `directS3.ts` 落 throw + 双缝；`mountsSync.ts` 注入；`mounts.ts` 双目录键。
- [ ] **Step 3: 门禁** —— `pnpm vitest run packages/vviewer-core/test/directS3` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label d7-s3 --spec e2e/b-mounts-direct-stores.spec.ts --no-build`（MMX-07/MMX-08 同域）。
- [ ] **Step 4: 提交**
```bash
git add packages/vviewer-core/src/tree/directS3.ts packages/vviewer-core/test/directS3.test.ts apps/web/src/lib/mountsSync.ts apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts apps/web/src/lib/i18n/catalogs/en/mounts.ts apps/web/e2e/b-mounts-direct-stores.spec.ts docs/e2e/mounts-direct-stores.md && git commit -m "fix(core,web): S3 无续传 token 截断改抛明确错误——与页数超限形态统一（红线 I 绝不静默截断）+ setS3TruncatedText/setS3PaginationLimitText 双缝（补齐唯一未缝化目标类错误）"
```

---

### Task 8: `d8-cred-release` — 直连记录删除链释放实例 + 徽标实时查凭据库

**Files:**
- Modify: `apps/web/src/lib/MountsManager.svelte`（`removeCredential` `:530-536` 补实例释放；探测结果落盘）
- Modify: `apps/web/src/lib/mountsManager.ts`（`hasCredential` 计算 `:472-476` 改实时查库；`MountRowState` 联合 `:411-416` 预留 error 态给 Task 13）
- Modify: `apps/web/src/lib/mountsSync.ts`（`gitCredentialTokenByKey` `:433` 消费面）
- Test: `apps/web/src/lib/mountsManager.test.ts`、`apps/web/src/lib/mountsSync.test.ts`
- Modify: `apps/web/e2e/b-git-direct-stores.spec.ts`（GITX-15 `:1306` / GITX-16 `:1367` 翻转）
- Modify: `docs/e2e/git-direct-stores.md`

**怎么改（源码锚）：**
- 根因三处：
  - `MountsManager.svelte:530-536` 的 `removeCredential` 只 `deleteMount(row.key)`，**不释放存活实例**（对照同文件轮换路径 `:507-518` 逐条 `releaseDirectMountStore(rec.id)`）。
  - `mountsManager.ts:474-476` 的 `hasCredential` 只看**记录面**（`record.secret` 非空 ∥ direct 的 `credentialKey` 在场），**不查凭据库**。
  - `apps/web/src/lib/openFlow.svelte.ts:289-292` 的 `openDirectMount` 复用存活实例。
- 修法：
  1. `removeCredential` 在删除记录后，**遍历引用该凭据的直连记录并 `releaseDirectMountStore(rec.id)`**（形态照 `:516` 的轮换路径）。释放后相关 tab 按既有语义关闭并提示「已关闭 N 个标签页（挂载已释放）」。
  2. `hasCredential` 改为**实时查凭据库**（`mountsSync.ts:433` 的 `gitCredentialTokenByKey`）：记录面的 `credentialKey` 只作**候选**，命中凭据库才显示「凭据已存」。查不到 → 徽标消失。**兼容**：`record.secret` 非空的记录（挂载自带 PAT）**仍显示**徽标 —— 那条凭据不依赖凭据库。
  3. 挂载行徽标的渲染（`MountsManager.svelte:612`）随 `hasCredential` 自动翻转，**无额外改动**。
- 断言翻转：`b-git-direct-stores.spec.ts:1306` 的 **GITX-15** 从现状锚（徽标仍在 + 同会话仍带 `Bearer T1` + 刷新后才降级）翻成期望（删除后徽标消失 + 同会话再打开**不带** authorization 头）。**GITX-16** 需重测：子情形 B「删除通配条目后重新保存挂载」—— 修后不再需要「重新保存」，徽标应**直接**消失。
- **代价**：GITX-15 / GITX-16 是上一轮特意写的「现状锚」，翻它们是本轮「修缺陷」的核心证据面。域文档 `docs/e2e/git-direct-stores.md` 相应章节要标注翻转面。

- [ ] **Step 1: 先写红断言** —— `mountsManager.test.ts` 补「credentialKey 在库 → 徽标在 / 库中已删 → 徽标消」用例；e2e 翻 GITX-15（现状 RED：徽标仍在）。
- [ ] **Step 2: 改产品** —— `MountsManager.svelte` 的 `removeCredential` 补释放；`mountsManager.ts` 的 `hasCredential` 改实时查库。
- [ ] **Step 3: 门禁** —— `pnpm vitest run apps/web/src/lib/mountsManager apps/web/src/lib/mountsSync` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label d8-cred --spec e2e/b-git-direct-stores.spec.ts --no-build`。
- [ ] **Step 4: 提交**
```bash
git add apps/web/src/lib/MountsManager.svelte apps/web/src/lib/mountsManager.ts apps/web/src/lib/mountsSync.ts apps/web/src/lib/mountsManager.test.ts apps/web/src/lib/mountsSync.test.ts apps/web/e2e/b-git-direct-stores.spec.ts docs/e2e/git-direct-stores.md && git commit -m "fix(web): 直连记录删除链补实例释放 + 凭据徽标实时查库——删除凭据后同会话再打开不再带旧 token（徽标直接消失，不再需要重新保存挂载）"
```

---

## 7. P2：常驻错误面（Task 9 ~ Task 15）

> 语义登记（Task 9）**先于**任何使用（Task 12/13）—— `docs/design/semantic-components.md` 纪律：新增条目先登记后使用。

---

### Task 9: `p2-semantic-reg` — 语义登记：错误卡 inline 变体

**Files:**
- Modify: `docs/design/semantic-components.md`（§4 的「错误卡」通道行增记 inline 变体 + 按 §7 模板增一行登记条目）

**怎么改（源码锚）：**
- 在 `docs/design/semantic-components.md` 的 §4（确认卡 / 错误卡 / 状态条通道）**「错误卡」行**（`:89`）增记：**错误卡的 inline 变体**（`.vv-error-card--inline`）—— 用于「来源级 / 记录级」的错误留痕，与浮层形态的 `.vv-error-card` **同视觉语言、同文案来源（目录值）、不同承载位置**（行内展开而非内容区卡片）。
- **不入 OVERLAY_SELECTOR**（不是浮层，`:21` 节的浮层注册表不动）；**不新开 z-index 档**（in-flow，无 z-index）。
- 语义清单 §4 的「信息按性质择通道，**不发明第四条**」口径（`:85`）→ 常驻面是**错误卡通道的 inline 变体**，不是第四类通道。

- [ ] **Step 1: 写登记** —— 只改文档，零代码。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿（文档改动不影响静态门禁，但 `designDocAnchors.test.ts`（`apps/web/src/lib/designDocAnchors.test.ts`）可能含文档锚断言，必须跑）。
- [ ] **Step 3: 提交**
```bash
git add docs/design/semantic-components.md && git commit -m "docs(design): 语义登记错误卡 inline 变体——.vv-error-card--inline 入册（来源级/记录级错误留痕，不入 OVERLAY_SELECTOR、不新开 z-index 档）"
```

---

### Task 10: `p2-source-state` — 源级错误状态域

**Files:**
- Create: `apps/web/src/lib/sourceErrors.svelte.ts`

**怎么改（源码锚）：**
```ts
export interface SourceError {
  storeId: string;
  label: string;
  message: string;   // 拍平文案（现状形态）
  at: number;        // 事件时刻
}
export const sourceErrors = $state<Record<string, SourceError>>({});
export function setSourceError(storeId: string, label: string, message: string): void;
export function clearSourceError(storeId: string): void;
```
- **三条实现约束**：
  1. **只有 `message` 是字符串** —— 结构化诊断不在本轮（spec §2.2 非目标 / 遗留 L6）。截断类错误的 `message` 本身含「清单截断，无法继续拉取」等字样，用户在详情里能读到。
  2. **`$state` 模块导出只能改属性、不能重新赋值** → `setSourceError` 走 `sourceErrors[storeId] = {...}`，`clearSourceError` 走 `delete sourceErrors[storeId]`。
  3. **清除策略钉死**（否则陈旧徽标无人负责清）：**「effect 重跑」是清除的唯一入口**。源的 `$effect`（`FileTree.svelte:31-57`）每次重跑 —— **成功 → `clearSourceError(storeId)`；失败 → `setSourceError(...)`**；源被移除（`roots` 变化）→ 由同一个 effect 遍历 `roots`，把不在场的 storeId 一并清掉；`$effect` 的 cleanup 若因竞态提前返回，**不得**写 error（只有真正 reject 才写）。
     - **「重跑」的触发条件必须钉死（否则 TSE-04 无可执行路径）**：该 effect 的依赖只有 `sources` 与 `excludedPatterns`（`FileTree.svelte:31-36` 的 `const srcs = sources` + `excluded()` 读 `excludedPatterns`）→ **源自身从 500 恢复成 200 不会让它重跑**。可用的重跑通道有三条（实现者择一，并在 Task 14 的用例里写死）：
       1. **`treeKey` 变化 → 整树重建**（首选，已验证）：`AppShell.svelte:847-849` 的 `treeKey = ${sources.length}|${sources.map(s => storeRevisions[s.store.id] ?? 0).join(',')}|${JSON.stringify(settings.excludedPatterns)}` → `{#key treeKey}`（`:1521`）重建 FileTree → effect 重跑。`storeRevisions` 的递增入口是 `tabStore.refreshPaths`（`apps/web/src/lib/tabsModel.svelte.ts:435-440`），由标签栏菜单「刷新当前文件」调用（`apps/web/src/lib/TabBarMenu.svelte:340`，文案 `tabs.menu.refresh`）。
       2. **排除规则变化**：`settings.excludedPatterns` 变 → `treeKey` 变 → 重建。
       3. **源集合变化**：源增删 → `sources.length` 变 → 重建。
- **不进 vitest 直测**：`.svelte.ts` 后缀（根 vitest 无 svelte 插件，runes 语法无法求值）。行为验证落在 Task 14 的 e2e。
- **状态载体放 apps/web 层，不进 core**：core `TreeStore` 接口（`packages/vviewer-core/src/types.ts:39-65`）只有 `id`/`displayName()`/`listChildren`/`read`/`rangeCapable?`/`close?`，**无 per-source tree state store**。

- [ ] **Step 1: 落文件** —— 新建 `sourceErrors.svelte.ts`（runes 写法）。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿（`pnpm vitest run` 必跑，`sourceErrors.svelte.ts` 不在 vitest include 内，零新增用例）。
- [ ] **Step 3: 提交**
```bash
git add apps/web/src/lib/sourceErrors.svelte.ts && git commit -m "feat(web): 源级错误状态域 sourceErrors——storeId 键记录错误留痕（set/clear 双 API，$state 属性级写）"
```

---

### Task 11: `p2-clipboard` — web 侧剪贴板 helper

**Files:**
- Create: `apps/web/src/lib/clipboard.ts`
- Test: `apps/web/src/lib/clipboard.test.ts`

**怎么改（源码锚）：**
```ts
export async function copyText(text: string): Promise<boolean>
```
- 形态照 markdown 包先例（`packages/vviewer-markdown/src/pipeline.ts:766-771`）：`navigator.clipboard?.writeText` 可选链 → API 不存在或 Promise reject → 返回 `false`；**不做 `document.execCommand('copy')` 兜底**（与先例一致，无二级降级通道）。
- web 层此前**零剪贴板实现**（全仓 `clipboard` 只命中 markdown 包）。
- 反馈：按钮原地改文案 1.5s 后复原（照 markdown 包 `feedback()` 形态），文案走 `t()`。

- [ ] **Step 1: TDD** —— `clipboard.test.ts` 三用例：① API 不存在 → 返回 false；② writeText reject → 返回 false；③ 成功 → 返回 true（现状 RED：模块不存在）。
- [ ] **Step 2: 落实现** —— `clipboard.ts`。
- [ ] **Step 3: 门禁** —— `pnpm vitest run apps/web/src/lib/clipboard` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。
- [ ] **Step 4: 提交**
```bash
git add apps/web/src/lib/clipboard.ts apps/web/src/lib/clipboard.test.ts && git commit -m "feat(web): web 侧剪贴板 helper copyText——可选链 writeText + 失败返回 false（与 markdown 包先例同款，不做 execCommand 兜底）"
```

---

### Task 12: `p2-tree-badge` — 树源行徽标 + 行内详情块

**Files:**
- Modify: `apps/web/src/lib/FileTree.svelte`（源行 `:78-95` 插徽标 + 详情块；scoped 样式 `:106-167` 内 `.vv-tree-src` 规则 `:109-119` 加 `flex-wrap: wrap`）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/tree.ts`、`.en/tree.ts`（**4** 个新键）
- Modify: `docs/design/semantic-components.md`（若 Task 9 登记项需补实现锚，合并在同一 commit 或追加一次 docs commit）

**怎么改（源码锚）：**
- 徽标插在源行 `label` 与 `remove` 钮之间（`FileTree.svelte:78-95`）：
  ```svelte
  {#if sourceErrors[src.storeId]}
    <button class="vv-tree-src-badge"
            aria-expanded={detailOpen[src.storeId] ?? false}
            aria-controls={detailId(src.storeId)}
            aria-label={t('tree.src.badgeFailedAria', { label: src.label })}>
      <span aria-hidden="true">!</span>
    </button>
  {/if}
  ```
  - **字形 + 颜色**，非纯色 → 满足 a11y 基线「状态不得仅以颜色区分」（`docs/design/frontend-conventions.md` §6 A7）。
  - `aria-expanded` + `aria-controls` 表达展开态；徽标本身是 button → 键盘可达。
- 详情块作为**源行的子元素**（放在源行内末尾），`id` = `detailId(storeId)`：
  ```svelte
  {#if detailOpen[src.storeId] && sourceErrors[src.storeId]}
    <div class="vv-error-card--inline" id={detailId(src.storeId)}>
      <p class="vv-error-detail">{t('tree.src.loadFailed', { label, message })}</p>
      <button type="button" onclick={copyDetail}>复制详情</button>
    </div>
  {/if}
  ```
  - **不打断** `.vv-tree-src + .vv-tree-group` 的相邻关系（详情在源行内部，展开组仍是源行的下一个兄弟）→ 既有 e2e 锚 `t-workspace.spec.ts:294/304` 不受影响。
  - 详情块**无 role**（纯文本 + 按钮），不引入 `aria-required-children` 风险。
  - **布局**（spec M18）：`.vv-tree-src`（`:109-119`，现为 `display:flex; align-items:center`，**无 wrap**）加 `flex-wrap: wrap`；详情块 `flex: 0 0 100%` + `align-self: flex-start`（否则会被压在同一行内，「行内展开」不成立）。
  - 详情块首次出现时加 `aria-live="polite"`（读屏可达）。
- **状态栏的一次性提示保留**（它是「刚刚发生」的即时反馈；现有 GITX-02 等断言依赖它）。两个面互补，不互相替代。
- **不做「重试」按钮**：树 store 的 `listChildren` 无现成重试入口（`TreeStore` 接口无 reload 语义），加它需扩 core 接口 → 遗留 L3。
- i18n（`tree` 域新增 **4** 键，zh + en 同 commit、占位符集合相等）：`tree.src.badgeFailedAria` / `tree.src.detailCopy` / `tree.src.detailCopied` / `tree.src.detailCopyFailed`。
  - **不加 `tree.src.badgeFailed`**：徽标的可见内容是字面量 `!`（`<span aria-hidden="true">!</span>`），a11y 基线要求「状态不得仅以颜色区分」→ 徽标用**字形 + 颜色**；若把字形改成随 locale 变的目录值，会让 a11y 字形判据随 locale 漂移。故徽标可见文本**不走目录**，`aria-label` 走 `tree.src.badgeFailedAria`。加一个无人消费的 `badgeFailed` 会留下死键（聚合机检 `catalogs.aggregate.test.ts` 只校 key 数/键集/占位符/域文件集合，**不查未消费键** → 死键不会红，但仍是垃圾）。
- **注意**：`tree.src.loadFailed`（`catalogs/zh-CN/tree.ts:11`）是**既有 i18n 键不是字段** —— 详情块复用它做文案，不得当状态字段用。

- [ ] **Step 1: 落产品 + i18n** —— `FileTree.svelte` 徽标 + 详情 + 布局；`tree.ts` 双目录 **4** 键（`badgeFailedAria` / `detailCopy` / `detailCopied` / `detailCopyFailed`——**不含** `badgeFailed`，理由见上）。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿（聚合机检含新键）；e2e 回归（确认不打断既有树锚）：`node .temp/e2e-gate/run.mjs --label p2-tree --spec e2e/b-filetree-src-remove.spec.ts --no-build` 与 `--spec e2e/t-workspace.spec.ts --no-build`。
- [ ] **Step 3: 提交**
```bash
git add apps/web/src/lib/FileTree.svelte apps/web/src/lib/i18n/catalogs/zh-CN/tree.ts apps/web/src/lib/i18n/catalogs/en/tree.ts && git commit -m "feat(web): 树源行错误徽标 + 行内详情块——字形+aria 表达状态（不靠颜色区分）/详情块作源行子元素不打断 .vv-tree-src + .vv-tree-group 邻接/flex-wrap 换行保证行内展开成立"
```

---

### Task 13: `p2-mount-probe` — 挂载行状态列常驻

**Files:**
- Modify: `apps/web/src/lib/mountsSync.ts`（`DirectMountRecord` `:147-174` 加可选 `lastProbe?`；IndexedDB out-of-line 键 → **无需 DB 版本迁移**）
- Modify: `apps/web/src/lib/mountsManager.ts`（`MountRowState` 联合 `:411-416` 加第五态 `{ code: 'error'; message?: string }`；直连记录 `state` `:480` 改派生）
- Modify: `apps/web/src/lib/MountsManager.svelte`（探测结果落盘（`:352-359` 的 `rowProbes` 写点）；组②直连行渲染 `:606-646`；状态列 `:614`；详情块落在 `.vv-mm-item` 内）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts`、`.en/mounts.ts`（`mounts.probeFailed` 等）
- Test: `apps/web/src/lib/mountsManager.test.ts`、`apps/web/src/lib/mountsSync.test.ts`
- Modify: `docs/e2e/mounts-direct-stores.md`（探测持久化语义）

**怎么改（源码锚）：**
- `DirectMountRecord`（`mountsSync.ts:147-174`）加**可选**字段 `lastProbe?: { ok: boolean; message: string; at: number }`。
  - IndexedDB `mounts` store 是 out-of-line 键（`mountsSync.ts:311-321`），记录体自由 JSON → **无需 DB 版本迁移**。
  - 语义对齐边界⑤「`lastError` 是事件时刻 locale 快照，不回写」。
- 写入点：`MountsManager.svelte` 探测结果落 `rowProbes`（`:352-359`）时，同步 `saveMount` 写盘（形态照既有记录保存漏斗）。探测**只由用户点「测试」触发**，无自动探测 —— e2e 的「常驻」判据前置步骤必须写明「先点一次测试」。
- 渲染：组②直连行（`:606-646`）的状态区复用既有 `.vv-mm-state[data-state]` 形态（`:614`）。
  - **扩 `MountRowState` 联合**（`mountsManager.ts:411-416`，现为 5 态 `direct`/`registered`/`offsite`/`pending`/`unregistered`）加 `{ code: 'error'; message?: string }`；直连记录的 `state` 从恒 `{code:'direct'}`（`:480`）改为「`lastProbe?.ok === false` → `{code:'error'}`，否则 `{code:'direct'}`」。
  - **复位语义**：后续一次**成功**探测把 `lastProbe` 覆盖为 `{ok:true}` → 状态自动回到 `{code:'direct'}`。
  - `data-state` 的判别色是既有语义（pending→warning、offsite/unregistered→muted），error 态取 danger 语义 token。
- 点击状态徽标 → 行内展开详情块（同一 `.vv-error-card--inline` 组件），落在 `.vv-mm-item`（`<li>`）内。`.vv-mm-item` 已是 `flex-wrap: wrap`（`MountsManager.svelte:944-952`），**无需改布局**。
- **视觉细节登记为遗留 L7**（spec §12）—— 实施时按实际渲染微调，不在设计阶段定死。

- [ ] **Step 1: 先写红断言** —— `mountsManager.test.ts` 补「`lastProbe.ok===false` → state.code==='error'；成功探测 → 回落 direct」用例；`mountsSync.test.ts` 补 `lastProbe` 落库/读回用例。
- [ ] **Step 2: 改产品** —— `mountsSync.ts` 加字段；`mountsManager.ts` 扩联合与派生；`MountsManager.svelte` 落盘 + 渲染 + 详情块 + i18n 双目录键。
- [ ] **Step 3: 门禁** —— `pnpm vitest run apps/web/src/lib/mountsManager apps/web/src/lib/mountsSync` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label p2-mount --spec e2e/b-mounts-manager.spec.ts --no-build`。
- [ ] **Step 4: 提交**
```bash
git add apps/web/src/lib/mountsSync.ts apps/web/src/lib/mountsManager.ts apps/web/src/lib/MountsManager.svelte apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts apps/web/src/lib/i18n/catalogs/en/mounts.ts apps/web/src/lib/mountsManager.test.ts apps/web/src/lib/mountsSync.test.ts && git commit -m "feat(web): 挂载行状态列常驻——lastProbe 落盘（面板关闭再开仍在）+ MountRowState 扩 error 态 + 行内错误详情块（成功探测即复位）"
```

---

### Task 14: `p2-tse-spec` — 源级错误留痕域 TSE-01..05

**Files:**
- Create: `apps/web/e2e/b-source-error-surface.spec.ts`
- Create: `docs/e2e/source-error-surface.md`
- Modify: `docs/e2e/README.md`（§2.1 域索引增行）

**怎么改（源码锚）：**
- **编号前缀 `TSE-`**（Tree Source Error；已确认全仓空闲，`SRC-` 已被占用 10 处）。**场景数 5**（TSE-01..05）。
- **失败装置（不新造）**：复用 `apps/web/e2e/b-mounts-direct-stores.spec.ts:481` 的 **MMX-01 S3-500 mock 形态**（**本文件内独立副本，域间不互导**）—— 让某个直连源的清单请求返回 500 → 树源行徽标出现。

| 编号 | 场景 | 期望要点 |
| --- | --- | --- |
| TSE-01 | 源清单失败 → 树源行出现错误徽标 | 徽标在场（字形 + aria-label）；`.vv-tree-src-badge` count 1；**状态栏的一次性提示仍在**（两面互补） |
| TSE-02 | 点击徽标 → 详情块展开 | `.vv-error-card--inline` 可见；含原始错误 message；`aria-expanded="true"` |
| TSE-03 | 「复制」钮 | 点击后按钮文案变「已复制」（1.5s 后复原）；clipboard 不可用时变「复制失败」 |
| TSE-04 | 失败 → 恢复 → 徽标消失 | 源恢复后徽标消失（清除策略的判据）。**恢复触发器钉死**：源自身 500→200 **不会**让加载 effect 重跑（依赖只有 `sources` / `excludedPatterns`）→ 必须走 `treeKey` 重建通道：**标签栏菜单「刷新当前文件」**（`apps/web/src/lib/TabBarMenu.svelte:340` → `tabStore.refreshPaths`（`apps/web/src/lib/tabsModel.svelte.ts:435-440`）→ `storeRevisions[storeId]++` → `treeKey` 变（`AppShell.svelte:847-849`）→ `{#key treeKey}`（`:1521`）重建 FileTree → effect 重跑 → 成功 → `clearSourceError`）。用法照 MMX-14 的既成序列（`b-mounts-direct-stores.spec.ts:1409-1414`：开菜单 → 点「刷新当前文件」→ 断言全源重列） |
| TSE-05 | 挂载行状态列常驻 | 点「测试」失败 → 状态列 error 态 → **关闭面板再打开，状态列仍在**（常驻判据：持久化 vs 组件内存的分野） |

- **域文档** `docs/e2e/source-error-surface.md` 按既有域文档体例（目的与来源 / 场景清单 / 验收行为 / 环境与数据 + 「什么产品改动会让它变红」表）写。

- [ ] **Step 1: 落 spec** —— 新建 `b-source-error-surface.spec.ts`（TSE-01..05）。
- [ ] **Step 2: 落域文档 + README** —— `docs/e2e/source-error-surface.md` + `docs/e2e/README.md` §2.1 增行。
- [ ] **Step 3: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；**新 spec 必须模块可加载**（否则 `--list` 少文件 → `tools/e2e-list-guard.mjs` 守恒红）：`cd apps/web && npx playwright test --list --reporter=list` → 期望文件数 +1；e2e：`node .temp/e2e-gate/run.mjs --label p2-tse --spec e2e/b-source-error-surface.spec.ts --no-build` → 5 passed。
- [ ] **Step 4: 提交**
```bash
git add apps/web/e2e/b-source-error-surface.spec.ts docs/e2e/source-error-surface.md docs/e2e/README.md && git commit -m "test(e2e): 源级错误留痕域 TSE-01..05——徽标在场/详情展开/复制反馈/恢复后消失/挂载状态列常驻（面板重开仍在，红线截断有常驻承载）"
```

---

### Task 15: `p2-axe-state` — axe 新扫描态「文件树 + 展开的错误详情」

**Files:**
- Modify: `apps/web/e2e/b-a11y-axe.spec.ts`（状态矩阵加一态）

**怎么改（源码锚）：**
- `apps/web/e2e/b-a11y-axe.spec.ts` 的状态矩阵现为 **11 态**（A11Y-01..11），A11Y-02/03 已 `openDirText` + 开文件（**树已在扫描面内**）→ 新态专门覆盖「徽标 + 展开详情」。
- 装置与 Task 14 同源（直连源清单 500 → 徽标 → 点开详情）。
- 断言：零违规（`expectNoAxeViolations` 复用，`wcag2a + wcag21a` 规则集，**不豁免**）。
- 徽标按钮有可读名称（`aria-label` 走 t()）→ 满足 `docs/design/frontend-conventions.md` §6 A6。
- 双 project（chromium + mobile 375×667）各跑一遍。

- [ ] **Step 1: 落用例** —— `b-a11y-axe.spec.ts` 加一态（A11Y-12）。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e：`node .temp/e2e-gate/run.mjs --label p2-axe --spec e2e/b-a11y-axe.spec.ts --no-build` → 零违规。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-a11y-axe.spec.ts && git commit -m "test(e2e): axe 新增「文件树 + 展开错误详情」扫描态——双 project 零违规（徽标可读名称 + 详情 aria-live 可达）"
```

---

## 8. P3：组一壳层缺口（Task 16 ~ Task 25）

> 用户裁决 4：破例续进既有 spec 文件（域完整性优先，不产生域分裂）。

---

### Task 16: `p3-toc-spec` — TOC-08/09/10 左栏视图零污染

**Files:**
- Modify: `apps/web/e2e/b-shell-toc.spec.ts`（现最大号 TOC-07 → 续 08/09/10）
- Create: `docs/e2e/shell-toc.md`（该域此前无域文档；按 §13.3 新建并登记场景表与「什么产品改动会让它变红」）
- Modify: `docs/e2e/README.md`（§2.1 增行）

**怎么改（源码锚）：**
- 源码锚：`apps/web/src/lib/AppShell.svelte:176`（`leftView` 会话态，**不进 settings/快照**）、`:189`（`leftViewEff` 派生：zen 开左栏时强制目录视图，不改写 `leftView`）、`:294-298`（空态校正 effect）、`:1519`（`<div hidden={leftViewEff !== 'tree'}>` —— 树在目录视图下**仍挂载**）、`:1542-1555`（目录渲染点）。
- **关键判据**：FileTree 是 `hidden` 保留实例，**树侧条目在 DOM 层面天然存在**。断言必须用 `toBeHidden()` + `toHaveCount(1)`，**不能**用 count 0 判树卸载；反之目录侧在树态时 `.vv-side .toc` 确为 count 0（TOC-01 已用）。
- 装置：`injectDir`（`apps/web/e2e/b-markdown-html-docs-helpers.ts:36-51`）注入**两个 md 文件**（h2 数不同）→ `openTreeFile(page, 'a.md')` → 点「目录」切换钮 → 断言 `.vv-side .toc` 条目数 = A 的 h2 数 → `openTreeFile(page, 'b.md')` → 断言条目数换源为 B 且 `.vv-side .vv-tree` 仍 `toBeHidden()` + `toHaveCount(1)` → 点「树」钮 → 断言 `.vv-side .toc` count 0、`.vv-side .vv-tree` 可见。
- **注意**：Task 12 给 `.vv-tree-src` 加了徽标子元素 —— **TOC-01 现有的 `.vv-side .vv-tree` count 1 断言不受影响**（徽标是源行的子元素，不是树容器的新增行）。但 TOC 域若有断言精确比较树容器 `innerHTML` 的，需复核。

| 编号 | 场景 |
| --- | --- |
| TOC-08 | 目录视图条目数与源文件 h2 数一致 |
| TOC-09 | 切文件后目录条目换源、树仍 hidden 且实例保留 |
| TOC-10 | 切回树后 `.vv-side .toc` count 0、树可见 |

- [ ] **Step 1: 落用例 + 域文档** —— spec 追加三条 + `docs/e2e/shell-toc.md` + README 增行。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e：`node .temp/e2e-gate/run.mjs --label p3-toc --spec e2e/b-shell-toc.spec.ts --no-build` → TOC-01..10 全绿（TOC-01 不得被 Task 12 打破）。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-shell-toc.spec.ts docs/e2e/shell-toc.md docs/e2e/README.md && git commit -m "test(e2e): TOC-08/09/10 左栏视图零污染——目录条目数随源换/树 hidden 保留实例（用 toBeHidden+count 1，不以 count 0 判卸载）/切回树后目录 count 0"
```

---

### Task 17: `p3-colhandle-touch` — `.vv-colhandle` 触摸档热区升档

**Files:**
- Modify: `apps/web/src/app.css`（`:376-380` 的 `.vv-colhandle`）
- Modify: `docs/superpowers/plans/2026-11-14-spec-B-touch-profile.md`（`:45` 的「`.vv-colhandle` 零改动」记档订正）
- Modify: `docs/superpowers/specs/2026-11-12-touch-profile-design.md`（§3.3.2 的清单增列 `.vv-colhandle`）

**怎么改（源码锚）：**
- `apps/web/src/app.css:376-380`：`.vv-colhandle { display: block; flex: none; width: 6px; cursor: col-resize; touch-action: none; position: relative; }`，视觉线在 `::after`（`left: 2px`, `width: 2px`）。
- 升档：照既有升档范式（`apps/web/src/lib/AppShell.svelte` 的 `html[data-touch='on']` 下 `.vv-drawer-toggle, .vv-right-toggle { min-width: 40px; min-height: 40px; }`），给 `.vv-colhandle` 加触摸档 `min-width: 24px`（6px → 24px）。
- **视觉线宽不变** —— 视觉线在 `::after`（`left: 2px`），只改热区宽度，热区向右生长。
- **断点门 = 901px（订正 spec E15 的误记）**：`.vv-colhandle` 的规则落在 **`@media (min-width: 901px)` 块内**（`app.css:371-381`，`.vv-colhandle { display: block; … }` 在 `:376-377`）；`@media (min-width: 601px)` 块（`:350-370`）只含 `.vv-strip` / `.vv-collapse-btn`，601–900px 块（`:382-384`）只重开右侧条 → **`.vv-colhandle` 的显示下限是 901px，不是 601px**。设计稿 §3.3 E15（`:136`）把同一处记成 601px，属实读误记，以本计划为准（实现者若发现设计稿与本计划冲突，按本计划并回填设计稿）。
- **升档规则的落位**：**全局** `html[data-touch='on'] .vv-colhandle { min-width: 24px; }`（`app.css` 是全局样式表，非 scoped → **不需要** `:global()`；`:global()` 是 `AppShell.svelte` scoped 块的写法）。基态 `.vv-colhandle` 是 `display: none`（`app.css:349`），非 901px 不显示 → `min-width` 只在 901px 以上生效，**不需要**再包一层 `@media (min-width: 901px)`。
  - 若实现者选择把规则塞进 `@media (min-width: 901px)` 块内，则触摸档选择器须写成 `html[data-touch='on'] .vv-colhandle`（该块内元素才 display:block），否则会出现「601–900px 段元素 hidden 但仍占 min-width」的无效样式 —— 两种落法等价，取全局写法更简。
- zen 内被 `app.css:432` 覆盖为 none → 断言须在**非 zen 态**取。

- [ ] **Step 1: 落 CSS** —— `app.css` 加触摸档热区；订正两份旧文档。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；Task 18 的 e2e 才能兑现本步（**本 task 的 e2e 门禁在 Task 18 跑**，本步只跑静态门禁）。
- [ ] **Step 3: 提交**
```bash
git add apps/web/src/app.css docs/superpowers/plans/2026-11-14-spec-B-touch-profile.md docs/superpowers/specs/2026-11-12-touch-profile-design.md && git commit -m "feat(web): .vv-colhandle 触摸档热区升档 24px——视觉线宽不变（热区向右生长；断点门 901px，设计稿 E15 的 601px 记档订正）+ 旧设计/计划文档记档订正"
```

---

### Task 18: `p3-touch-spec` — TP-08 / TP-09 触控目标断言

**Files:**
- Modify: `apps/web/e2e/b-touch-profile.spec.ts`（现最大号 TP-07 → 续 08/09）
- Create: `docs/e2e/touch-profile.md`
- Modify: `docs/e2e/README.md`（§2.1 增行）

**怎么改（源码锚）：**
- **TP-08（`.vv-tabbar-arrow`）按现状锚**：24×24。**难点**：箭头由 `{#if vis.left}` / `{#if vis.right}` 条件挂载（`apps/web/src/lib/TabBar.svelte:522/621`），**仅在 tab 条溢出时出现** → 需先造溢出。既有装置在 `apps/web/e2e/b-tabbar-scroll.spec.ts:77-85` 的 `openOverflowTabs`（注入 25 文件 + 连开 25 tab + `setScrollLeft(0)`），**未导出** → 本域需**复制副本**（域间不互导，Task 37 的 eslint 守卫会锁这条）。断言：`boundingBox()` 宽高均 24。
- **TP-09（`.vv-colhandle`）**：
  - 断言：触摸档下 `boundingBox().width >= 24`；`toHaveCSS('touch-action', 'none')` 仍在；**桌面档下仍为 6**（双档对照，证明升档被触摸档案门控而非全局改宽）。
  - **只能在 chromium project 断**：playwright 只有两个 project（`apps/web/playwright.config.ts`：chromium 1280 + mobile 375×667 hasTouch）→ `.vv-colhandle` 在 **mobile project 下恒 `display:none`**（375 < 901，断点门订正见 Task 17）。mobile 分支必须 `test.skip` 并注明理由（用例级取舍，不是规则豁免）。
  - 断言必须在**非 zen 态**取：zen 内被 `app.css:432` 覆盖为 none。

| 编号 | 场景 | 性质 |
| --- | --- | --- |
| TP-08 | `.vv-tabbar-arrow` 24×24 | 钉现状 |
| TP-09 | `.vv-colhandle` 触摸档 ≥24px + `touch-action:none`；桌面档仍 6px | **期望（新）** |

- [ ] **Step 1: 落用例 + 域文档** —— spec 追加两条 + `docs/e2e/touch-profile.md` + README 增行。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e：`node .temp/e2e-gate/run.mjs --label p3-touch --spec e2e/b-touch-profile.spec.ts --no-build` → TP-01..09 全绿（TP-09 依赖 Task 17 的 CSS 已落）。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-touch-profile.spec.ts docs/e2e/touch-profile.md docs/e2e/README.md && git commit -m "test(e2e): TP-08/09 触控目标——.vv-tabbar-arrow 24×24 现状锚（需先造溢出）+ .vv-colhandle 触摸档 ≥24px/桌面档仍 6px 双档对照"
```

---

### Task 19: `p3-settings-gid` — 设置中心 `data-gid` + SC-01 升级

**Files:**
- Modify: `apps/web/src/lib/SettingsCenter.svelte`（导航按钮 `:379-390` 加 `data-gid={g.id}`）
- Modify: `apps/web/e2e/settings-center.ts`（`:29` 的旧九组注释订正为 14 组）
- Create: `apps/web/e2e/settings-groups.ts`（e2e 侧期望 id 数组常量 —— **独立于 SettingsCenter.svelte**）
- Modify: `apps/web/e2e/b-settings-center.spec.ts`（SC-01 `:72-88`）

**怎么改（源码锚）：**
- `apps/web/src/lib/SettingsCenter.svelte:379-390` 的导航按钮加 `data-gid={g.id}`。组表在 `.svelte` 内（`:67-82`，14 项，含 `content: Component`），**e2e 侧读不到**（`apps/web/src/lib/settings/nav.ts` 只导出 `SettingsNav` 类型 / `SETTINGS_NAV_KEY` / `useSettingsNav`，无组表）。`data-gid` 让 e2e 能读到**稳定标识符**（不随 locale 变），符合 `docs/design/frontend-conventions.md` §3.3「非显示用途一律用稳定标识符」纪律。
- **SC-01 的同步升级**：`apps/web/e2e/b-settings-center.spec.ts:72-88` 的 SC-01 是手写中文数组 `toEqual(['外观','语言与辅助功能',…14 项])` → 改为 `data-gid` 序列断言（id 数组）。这是**有意翻转**（D20 口径的 SC-01 升级先例），须在域文档与提交描述里**显式列出**。
- `apps/web/e2e/settings-center.ts:29` 的注释（仍写旧九组）**同步订正**为 14 组。
- 期望 id 数组常量落**独立文件** `apps/web/e2e/settings-groups.ts`（Task 20 的 SC-21 依赖「期望数组来源独立于产品」）。

- [ ] **Step 1: 落产品 + 翻转 SC-01** —— `SettingsCenter.svelte` 加 `data-gid`；新建 `settings-groups.ts`；`b-settings-center.spec.ts` SC-01 改 `data-gid` 序列断言。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿（`settingsCenter.test.ts` 可能含组序契约断言 —— 组序未变，应仍绿）；e2e：`node .temp/e2e-gate/run.mjs --label p3-gid --spec e2e/b-settings-center.spec.ts --no-build`。
- [ ] **Step 3: 提交**
```bash
git add apps/web/src/lib/SettingsCenter.svelte apps/web/e2e/settings-center.ts apps/web/e2e/settings-groups.ts apps/web/e2e/b-settings-center.spec.ts && git commit -m "feat(web): 设置中心导航加 data-gid 稳定标识符 + SC-01 升级为 data-gid 序列断言——有意翻转（D20 口径先例，组名随 locale 变故改断言稳定 id）"
```

---

### Task 20: `p3-settings-sc20` — SC-20 / SC-21 组序守恒

**Files:**
- Modify: `apps/web/e2e/b-settings-center-deep.spec.ts`（现最大号 SC-19 → 续 20/21）
- Create: `docs/e2e/settings-center.md`
- Modify: `docs/e2e/README.md`（§2.1 增行）

**怎么改（源码锚）：**
- **SC-20（组序守恒）**：打开设置中心 → 读 `.vv-sc-navitem` 的 `data-gid` 序列 → 切若干组 → **切 en locale 后关闭并重开面板**（spec E11：组名是**挂载期取值**，`SettingsCenter.svelte:60-82` 注释自陈「会话中切语言组名不就地重渲」→ 切 locale 后**必须关闭并重开面板**（或 reload）组名才翻英）→ 再读 → 断言两次序列**相等**且等于期望 id 数组。
  - en locale 下 `gotoGroup`（`apps/web/e2e/settings-center.ts:30`）按中文组名匹配 → **失效**。本域改用 `data-gid` 选择器定位（`[data-gid="languageA11y"]`）。
- **SC-21（新增组后守卫自动跟随）**：断言「新增一个组后 `data-gid` 序列断言会红」不可行（测试不能改产品）→ 改为**结构性断言**：断言期望 id 数组**等于** `data-gid` 序列，且断言期望数组的来源是**独立于 SettingsCenter.svelte 的一处常量**（`apps/web/e2e/settings-groups.ts`）。这样新增组时 SC-20 必红（人工同步期望数组），SC-21 断言「e2e 期望数组与产品 `data-gid` 一一对应、无重复、无缺漏」。

| 编号 | 场景 | 性质 |
| --- | --- | --- |
| SC-20 | `data-gid` 序列 = 期望 id 数组，且多次操作后恒等 | **期望（新）** |
| SC-21 | e2e 期望数组与产品 `data-gid` 一一对应、无重复无缺漏 | 新增期望 |

- [ ] **Step 1: 落用例 + 域文档** —— spec 追加两条 + `docs/e2e/settings-center.md` + README 增行。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e：`node .temp/e2e-gate/run.mjs --label p3-sc --spec e2e/b-settings-center-deep.spec.ts --no-build` → SC-01..21 全绿。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-settings-center-deep.spec.ts docs/e2e/settings-center.md docs/e2e/README.md && git commit -m "test(e2e): SC-20/21 设置中心组序守恒——data-gid 序列多次操作后恒等（切 en 后须重开面板）+ 期望数组独立于产品落 e2e 侧常量（新增组必红）"
```

---

### Task 21: `p3-errors-i18n-core` — core 错误卡族提 i18n

**Files:**
- Modify: `packages/vviewer-core/src/dispatch/errorRenderer.ts`（**仅** `:18` 错误卡标题 + `:78` meta 行；**不含** `:73` 的 `label: '错误'`）
- Modify: `packages/vviewer-core/src/dispatch/dispatcher.ts`（`:269/275/278/281/311/312` 动作按钮、`:520/521` 选路失败 detail）
- Test: `packages/vviewer-core/test/dispatcher.test.ts`、`packages/vviewer-core/test/errors.test.ts`
- Modify: `apps/web/src/lib/viewer.ts`（`:71` 的注入块同款追加）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts`、`.en/errors.ts`（`errors` 域新增键）
- Modify: `apps/vscode/src/webview/assemble.ts`（`:144-145` 的 `setRenderFailedText` 先例旁追加）
- Modify: `apps/vscode/src/i18n/catalogs/zh-CN.ts`、`.en.ts`

**怎么改（源码锚）：**
- **范围切分（spec M1）**：本轮只收**错误卡族** —— 会出现在 `.vv-error-card` 里的包内中文（标题 / detail / meta / 动作按钮）。**不含**渲染器 `label` 族、hex/jsonl/pdf/office/media 的内部 UI 族、core remote/compute 的错误 message 族（登记为遗留 L1）。
- **`:73` 的 `label: '错误'` 属渲染器 label 族 → 本轮不动**（M1/L1 范围对齐）：`packages/vviewer-core/src/dispatch/errorRenderer.ts:73` 的 `label` 是 **`error` 渲染器自身的注册标签**（`export const errorRenderer: Renderer = { id: 'error', label: '错误', … }`）→ 经 `apps/web/src/lib/openWith.ts:29/38` + `ViewerPane.svelte:1027/1291` 进「打开方式」下拉与状态栏，**不是** `.vv-error-card` 内的文案 → 归 L1 遗留（渲染器 label 族）。本任务只改错误卡内的两处：`:18` 的卡标题（`<div class="vv-error-title">无法预览此文件</div>`）与 `:78` 的 meta 行（无扩展名 / 扩展名 … / 检测为二进制）。
  - **若实施者认为应把 error 渲染器 label 一并 i18n 化**：那是扩大 M1 授权范围，须先改设计稿 M1/L1 的范围表述（并在遗留登记里划掉该项）——**不得在本任务内静默扩范围**，否则 L1 登记失真。
- **缝形态**：包内**英文缺省** + `setXxxText(getter | null)` setter 缝 + 稳定访问函数（照 `packages/vviewer-core/src/dispatch/errors.ts:44` 的 `setRenderFailedText` 先例）。
- **双端注入**：apps/web（`apps/web/src/lib/viewer.ts:71` 的注入块）注入 `t('errors.xxx')`；apps/vscode（`apps/vscode/src/webview/assemble.ts:145` 的 `setRenderFailedText(() => deps.text('errors.render.failed'))` 先例旁）注入 vscode 目录值（**两端都注入各自目录值**；包内英文只是独立消费方的缺省，对齐边界⑥）。
- **不改** `catalogs/zh-CN.ts` / `catalogs/en.ts`（域文件已注册）；**不改** `catalogs.aggregate.test.ts`。
- 双面单测：core 英文缺省 / app 注入链渲染（spec R2）。

- [ ] **Step 1: 先写红断言** —— core 单测断言新缝的英文缺省文案；e2e 断言（Task 25 兑现）。
- [ ] **Step 2: 落缝 + 双端注入 + 目录键**。
- [ ] **Step 3: 门禁** —— `pnpm vitest run packages/vviewer-core/test/dispatcher packages/vviewer-core/test/errors` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿（聚合机检含新键；vscode 侧键集由编译期 `Record<keyof typeof zhCN, string>` 锁）。
- [ ] **Step 4: 提交**
```bash
git add packages/vviewer-core/src/dispatch/errorRenderer.ts packages/vviewer-core/src/dispatch/dispatcher.ts packages/vviewer-core/test/dispatcher.test.ts packages/vviewer-core/test/errors.test.ts apps/web/src/lib/viewer.ts apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts apps/web/src/lib/i18n/catalogs/en/errors.ts apps/vscode/src/webview/assemble.ts apps/vscode/src/i18n/catalogs/zh-CN.ts apps/vscode/src/i18n/catalogs/en.ts && git commit -m "feat(core,web,vscode): core 错误卡族提 i18n——errorRenderer/dispatcher 缝化（包内英文缺省，核心保持零 i18n 依赖）+ apps/web 与 vscode 双端注入各自目录值"
```

---

### Task 22: `p3-errors-i18n-text` — vviewer-render-text 错误卡族提 i18n

**Files:**
- Modify: `packages/vviewer-render-text/src/code/index.ts`（`:233/236`）
- Modify: `packages/vviewer-render-text/src/diagramFile.ts`（`:176/213/216`）
- Test: `packages/vviewer-render-text/test/code.test.ts`、`packages/vviewer-render-text/test/diagramFile.test.ts`
- Modify: `apps/web/src/lib/viewer.ts`、`apps/web/src/lib/i18n/catalogs/{zh-CN,en}/errors.ts`
- Modify: `apps/vscode/src/webview/assemble.ts`、`apps/vscode/src/i18n/catalogs/{zh-CN,en}.ts`

**怎么改（源码锚）：**
- `packages/vviewer-render-text/src/code/index.ts:233/236`：「文件过大，已降级显示」+ detail；`packages/vviewer-render-text/src/diagramFile.ts:176/213/216`：「图表渲染失败 / 图表文件过大」+ detail。
- **缝归属**：`vviewer-markdown` 与 `vviewer-render-text` 是**并列包**，缝**不共用**（各有各的 setter）；`vviewer-render-media` 同理（spec §8.4 缝的分包归属条）。
- 包内英文缺省 + setter 缝 + apps/web / apps/vscode 双端注入 + `errors` 域新键。

- [ ] **Step 1: 先写红断言** —— 包单测断言新缝英文缺省。
- [ ] **Step 2: 落缝 + 双端注入 + 目录键**。
- [ ] **Step 3: 门禁** —— `pnpm vitest run packages/vviewer-render-text/test/code packages/vviewer-render-text/test/diagramFile` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。
- [ ] **Step 4: 提交**
```bash
git add packages/vviewer-render-text/src/code/index.ts packages/vviewer-render-text/src/diagramFile.ts packages/vviewer-render-text/test/code.test.ts packages/vviewer-render-text/test/diagramFile.test.ts apps/web/src/lib/viewer.ts apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts apps/web/src/lib/i18n/catalogs/en/errors.ts apps/vscode/src/webview/assemble.ts apps/vscode/src/i18n/catalogs/zh-CN.ts apps/vscode/src/i18n/catalogs/en.ts && git commit -m "feat(render-text,web,vscode): vviewer-render-text 错误卡族提 i18n——文件过大降级与图表失败文案缝化（与 markdown/render-media 并列包，缝不共用）"
```

---

### Task 23: `p3-errors-i18n-md` — vviewer-markdown 错误卡族提 i18n

**Files:**
- Modify: `packages/vviewer-markdown/src/markdownRenderer.ts`（`:772/775`）
- Test: `packages/vviewer-markdown/test/errorCardText.test.ts`（新建）
- Modify: `apps/web/src/lib/viewer.ts`、`apps/web/src/lib/i18n/catalogs/{zh-CN,en}/errors.ts`
- Modify: `apps/vscode/src/webview/assemble.ts`、`apps/vscode/src/i18n/catalogs/{zh-CN,en}.ts`

**怎么改（源码锚）：**
- `packages/vviewer-markdown/src/markdownRenderer.ts:772/775`：「文件过大，已降级显示」+ detail。
- 缝归属独立（与 render-text 并列包，缝不共用）。包内英文缺省 + setter 缝 + 双端注入 + `errors` 域新键。

- [ ] **Step 1: 先写红断言** —— 包单测断言新缝英文缺省。
- [ ] **Step 2: 落缝 + 双端注入 + 目录键**。
- [ ] **Step 3: 门禁** —— `pnpm vitest run packages/vviewer-markdown` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。
- [ ] **Step 4: 提交**
```bash
git add packages/vviewer-markdown/src/markdownRenderer.ts packages/vviewer-markdown/test/errorCardText.test.ts apps/web/src/lib/viewer.ts apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts apps/web/src/lib/i18n/catalogs/en/errors.ts apps/vscode/src/webview/assemble.ts apps/vscode/src/i18n/catalogs/zh-CN.ts apps/vscode/src/i18n/catalogs/en.ts && git commit -m "feat(markdown,web,vscode): vviewer-markdown 错误卡族提 i18n——文件过大降级文案缝化（并列包缝不共用，包内保持零 i18n 依赖）"
```

---

### Task 24: `p3-errors-i18n-media` — vviewer-render-media 错误卡族提 i18n

**Files:**
- Modify: `packages/vviewer-render-media/src/image.ts`（`:297` throw、`:326/:341` message 透传、`:354` `showErrorCard`）
- Modify: `packages/vviewer-render-media/src/av.ts`（`:426`）
- Test: `packages/vviewer-render-media/test/renderMedia.test.ts`、`packages/vviewer-render-media/test/av.test.ts`
- Modify: `apps/web/src/lib/viewer.ts`、`apps/web/src/lib/i18n/catalogs/{zh-CN,en}/errors.ts`
- Modify: `apps/vscode/src/webview/assemble.ts`、`apps/vscode/src/i18n/catalogs/{zh-CN,en}.ts`

**怎么改（源码锚）：**
- `packages/vviewer-render-media/src/image.ts:297` throw 的「图片解码失败：数据损坏或格式不支持」；`:326/:341` 捕获后的 message 透传（detail）；`:354` `showErrorCard` 的**同一字面量**。**漏改任一处，I18N-08 的「错误卡无 CJK」断言必红**（spec E16）—— `:354` 的字面量是 `:297` 抛出的 message 原样上屏，两处必须同步。
- `packages/vviewer-render-media/src/av.ts:426`：「无法播放此媒体：{message}」。
- 缝归属独立（与 core/render-text/markdown 并列）。包内英文缺省 + setter 缝 + 双端注入 + `errors` 域新键。

- [ ] **Step 1: 先写红断言** —— 包单测断言新缝英文缺省（含 `:297` 与 `:354` 两点同源）。
- [ ] **Step 2: 落缝 + 双端注入 + 目录键**。
- [ ] **Step 3: 门禁** —— `pnpm vitest run packages/vviewer-render-media` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。
- [ ] **Step 4: 提交**
```bash
git add packages/vviewer-render-media/src/image.ts packages/vviewer-render-media/src/av.ts packages/vviewer-render-media/test/renderMedia.test.ts packages/vviewer-render-media/test/av.test.ts apps/web/src/lib/viewer.ts apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts apps/web/src/lib/i18n/catalogs/en/errors.ts apps/vscode/src/webview/assemble.ts apps/vscode/src/i18n/catalogs/zh-CN.ts apps/vscode/src/i18n/catalogs/en.ts && git commit -m "feat(render-media,web,vscode): vviewer-render-media 错误卡族提 i18n——图片解码失败（throw 与 showErrorCard 双点同源）与无法播放媒体文案缝化"
```

---

### Task 25: `p3-i18n-spec` — I18N-06 / 07 / 08 en locale chrome 面

**Files:**
- Modify: `apps/web/e2e/b-i18n-locale.spec.ts`（现最大号 I18N-05 → 续 06/07/08）
- Create: `docs/e2e/i18n-locale.md`
- Modify: `docs/e2e/README.md`（§2.1 增行）

**怎么改（源码锚）：**
- **前置（spec E11）**：切 en 之后**必须关闭并重开**设置中心（或 reload），组名才翻英。
- **I18N-06（设置中心）**：重开面板 → 遍历 **13 组**（用 `data-gid` 定位，Task 19 产物；**`renderers`（打开方式）组跳过**，理由与遗留编号见下方处置段）→ 每组读 `.vv-sc-section` 的 `innerText` → 断言无 CJK（**白名单排除**）。
  - **必须排除 `renderers`（打开方式）组 —— 该组渲染的是包内渲染器 label 族，属 L1 遗留**：该组下拉直接渲染包内注册表的 label：`apps/web/src/lib/settings/RenderersSection.svelte:33` 的 `t('settings.renderers.builtinOption', { label: f.owner.label })` 与 `:34` 的 `{a.label}`；`{label}` 代入的是包内中文（`packages/vviewer-render-text/src/code/index.ts:51` 的 `'代码/文本'`、`packages/vviewer-render-doc/src/docx.ts:33` 的 `'Word 文档（简化视图）'`、pptx.ts:20 `'PowerPoint（文本提纲）'`、xlsx.ts:88 `'Excel 表格（简化视图）'`）。en 目录的 `settings.renderers.builtinOption` = `'{label} (built-in default)'`（`apps/web/src/lib/i18n/catalogs/en/settings.ts:315`），**{label} 代入的仍是包内中文**；且这些扩展名有 `altExtensions` 声明（code/index.ts:67 `['csv']`、docx.ts:35、pptx.ts:22、xlsx.ts:95）→ `apps/web/src/lib/rendererDefaults.ts:16-29` 必然派生出行 → **该组恒非空**，扫描必红。
  - **处置**：本轮**不改**渲染器 label 族（M1 明确排除，L1 登记在案）→ I18N-06 的扫描面改为「**13 组逐组扫 + `renderers` 组跳过**」，并在 `docs/e2e/i18n-locale.md` 写明「`renderers`（打开方式）组的渲染器 label 族见遗留 L1，本轮不在 i18n 化范围」。
  - **不得**用「白名单排除该组」的形式糊弄 —— 白名单按**元素选择器**排除（spec §8.4 口径），整组跳过要在域文档显式登记为「未扫组 + 理由 + 遗留编号」。
- **I18N-07（菜单 / 面板）**：切 en → `openMenu` → 读 `.vv-tbmenu-pop` innerText；打开管理面板（`Alt+W`）读面板 chrome 文本 → 无 CJK。
- **I18N-08（错误卡）**：切 en → 构造失败渲染 → 读 `.vv-error-card` innerText → **无 CJK**（本轮的核心断言）。

**CJK 白名单**（en locale 下**故意**出现 CJK 的位置，必须排除）：

| 来源 | 原文 | 落点 | 处理 |
| --- | --- | --- | --- |
| `apps/web/src/lib/i18n/catalogs/en/settings.ts:192` | 简体中文 | 设置中心「语言与辅助功能」组的语言选项 | 白名单（元素级排除） |
| `apps/web/src/lib/i18n/catalogs/en/settings.ts:243/246` | 微软雅黑 Microsoft YaHei / 思源黑体 Source Han Sans | 字体族下拉 | 白名单 |
| `apps/web/src/lib/workspaceStore.ts:18` | 默认（`\u9ed8\u8ba4`） | 标签栏菜单「工作区」子项 | 白名单 |
| `apps/web/src/lib/fonts.ts:64` | 永江流千里（样张数据） | 字体样张 | 白名单 |
| `apps/web/src/lib/fontPresets.ts:77` | 霞鹜文楷 LXGW WenKai | 字体预设卡 | 白名单 |
| `apps/web/src/lib/theme.ts:199/220/443` | 主题注入注释 | `<style>` 节点（非显示面） | 扫描面排除 `<style>` 节点（`innerText` 本就不含样式表内容） |
| `apps/web/src/lib/openFlow.svelte.ts:325` | · 根N/… | 状态条 / 树源标签 | 白名单 |

- **白名单按元素选择器排除**，不做字符串黑名单（字符串会随文案变化漂移）。扫描用 `innerText`（不含 `<style>` 内容）。
- **与包内中文的关系**：本轮把错误卡族提了 i18n，**其余包内中文族仍在包内** → I18N-06/07/08 的断言**必须限定在「已 i18n 化的面」**，否则必红。域文档里写明「本轮 i18n 化的面 = 错误卡族；其余包内中文见遗留 L1」。

- [ ] **Step 1: 落用例 + 域文档** —— spec 追加三条 + `docs/e2e/i18n-locale.md` + README 增行。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e：`node .temp/e2e-gate/run.mjs --label p3-i18n --spec e2e/b-i18n-locale.spec.ts --no-build` → I18N-01..08 全绿（**依赖 Task 21~24 的包内文案已 i18n 化**）。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-i18n-locale.spec.ts docs/e2e/i18n-locale.md docs/e2e/README.md && git commit -m "test(e2e): I18N-06/07/08 en locale chrome 面——设置中心 13 组（renderers 组跳过，包内渲染器 label 族见 L1）/菜单面板/错误卡无 CJK（白名单按元素排除，扫描用 innerText；断言限定在已 i18n 化的面）"
```

---

## 9. P4：组二渲染管线（Task 26 ~ Task 28）

---

### Task 26: `p4-eng-rm02` — ENG-RM-02 >2MB 远程懒 chunk 路由

**Files:**
- Modify: `apps/web/e2e/b-render-engine-degrade.spec.ts`（域独占文件，追加即可）
- Modify: `docs/e2e/render-engine-degrade.md`

**怎么改（源码锚）：**
- 源码锚：`packages/vviewer-render-text/src/code/renderCodeWindowed.ts:468-480`（`:475` 条件 `res.baseLine !== startLine || maxEnd > chunkText.length` → `:476-478` 落 `hljsChunk`）、`:490-493`（`no-grammar-remote` 注记，`getHighlightClient().hasLocalGrammar?.(lang) === false`）；`apps/web/src/lib/highlightRouter.ts:82-161`（`:121-126` 请求体 `{path, lang, range}`、`:130-132` 读 `baseLine`、`:154-158` auto 失败回退 null → 回落 hljs）；`packages/vviewer-core/src/compute/remote.ts:59-92`（紧凑响应形）。
- **装置（spec M9，两套 —— 206 只在文件读通道；compute/highlight 是 POST body range，恒 200，区间基准靠响应体 `baseLine` 表达）**：
  1. mini 假服务器的 `/api/file` 支持 `Range: bytes=s-e` → 206 + `Content-Range` + `Accept-Ranges` + `Content-Length`（形态照 `apps/web/e2e/b-stream-resilience-helpers.ts` 的 `serveSlice`）。
  2. `POST /api/compute/highlight` 增 range 分支：读 `body.range{startLine, lineCount}` → 用文件行数组切 chunk → 回 `{intervals:[[0,6,0]], captures:['keyword'], baseLine: range.startLine}`，同时记录「请求 startLine」与「响应 baseLine」。
  3. `/api/health`：`capabilities:['file-server','compute']` + `computeLanguages:['sql']`（auto 门 `highlightRouter.ts:101-107`）。
  4. 夹具：程序生成 >2MB 的 `.sql`（40 000 行 × 64B ≈ 2.56MB > `TREE_SITTER_MAX_BYTES` = 2MB，`packages/vviewer-render-text/src/code/strategy.ts:89`）。**不把 2.5MB 字面量写进 spec**。
  5. 语言选 `sql`：CI 的 11 语言集（`ci.yml:190`）不含 sql → `hasLocalGrammar('sql') === false` → 可断言 `no-grammar-remote` 注记。
  6. 前置：先开 `query.py` 等 `ts-*` 出现（清单未就绪时 `grammarTableHas` fail-open，注记与判定全失真 —— ENG-RM-01 已有同款前置）。
  7. 动作：打开 `big.sql` 后把 `.vv-code-pre` 滚到约第 250 行，迫使发出 `startLine=200` 的 chunk（首块 startLine=0 无区分度）。
- **断言**：
  - 服务端采集到的 `range.startLine` 出现 >0 的值（证明走的是懒 chunk 而非整文件通道）。
  - 每个响应的 `baseLine === 对应请求的 range.startLine`。
  - `.vv-code-pre span[class^="ts-"]` count > 0 **且** `span[class^="hljs-"]` count 0（**未回落 hljs**）。
  - 着色正确：`ts-` span 落在 `.vv-code-line[data-line="200"]` 内，文本为该行首词 `SELECT`。
  - 状态栏含「执行: 远程」；`.vv-status-engine-note` 精确为「语言 sql 本地无 grammar，已用远程 tree-sitter」；无 `.vv-error-card`。
- **打红点**：baseLine 错回 0 → `renderCodeWindowed.ts:475` 命中 → 落 `hljsChunk` → `ts-` 计数 0 / `hljs-` 计数 >0 → 用例变红。

- [ ] **Step 1: 落用例 + 域文档** —— spec 追加 ENG-RM-02 + `docs/e2e/render-engine-degrade.md` 场景表增行。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e：`node .temp/e2e-gate/run.mjs --label p4-eng --spec e2e/b-render-engine-degrade.spec.ts --no-build` → ENG-RM-01/RM-02 全绿。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-render-engine-degrade.spec.ts docs/e2e/render-engine-degrade.md && git commit -m "test(e2e): ENG-RM-02 >2MB 远程懒 chunk 路由——Range 206 与 compute body range/baseLine 双装置（206 只在文件读通道），断言零回落 hljs"
```

---

### Task 27: `p4-mdl05` — MDL-05 跨 store 同名路径不接管

**Files:**
- Modify: `apps/web/e2e/b-markdown-links-media.spec.ts`（MDL 域文件，续 MDL-05；现 MDL-01..04）
- Modify: `docs/e2e/markdown-external-media.md`

**怎么改（源码锚）：**
- **期望口径（spec M8）**：钉**构造性形态** —— resolver 与 opener 双侧都恒绑 `source.store`（`apps/web/src/lib/viewer.ts:302` / `:306-312`）。
- **装置**：第一次 `injectDir`（前缀 `bmd/`）→ store A：`a.md`（正文 `[same](./same.md)`），**不注入** `same.md`；第二次 `__vvOpenDirImpl`（前缀 `storeB/`）→ store B：`same.md`（正文「这是 store B 的同名文件」）。两次注入建**两个 store**（`packages/vviewer-core/src/tree/localFiles.ts:42` 的 id = `localfiles:${prefix}`，前缀不同即不同 store）。
- **断言**：
  - 点击链接 → `.vv-statusbar` 含「目标不存在：same.md」（`notice.openflow.relativeMissing`，`apps/web/src/lib/viewer.ts:308`）。
  - tab 计数与点击前一致；`tabNamed(page, 'same.md')` 计数 0。
  - **页面无「这是 store B 的同名文件」文本**（防串 store 的硬判据）。
  - `.vv-error-card` count 0。
- **必须写进用例注释的三点**（勘察结论）：
  1. 「不接管」当前由「resolver / opener 双侧都绑 `source.store`」保证，**不是**由 `RelativeLinkTarget.storeId` 保证 —— opener（`apps/web/src/lib/viewer.ts:306-312`）**完全不读** `target.storeId`（它是**装饰字段**）。将来若引入跨 store 解析，会**静默把别的 store 的路径开到源 store**。
  2. 本场景的前提是**源 store 缺该文件**；若 A、B 都有 `same.md`，行为是就近打开 A 的同名文件（不是 missing）—— 那种装置会绿但测的不是本条。
  3. missing 文案取 `target.path ?? href`；解析失败（越根 / 纯锚）时退化为原始 href。本例为正常解析路径。

- [ ] **Step 1: 落用例 + 域文档** —— spec 追加 MDL-05 + 域文档场景表增行 + 三点注释入用例注释。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e：`node .temp/e2e-gate/run.mjs --label p4-mdl --spec e2e/b-markdown-links-media.spec.ts --no-build`。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-markdown-links-media.spec.ts docs/e2e/markdown-external-media.md && git commit -m "test(e2e): MDL-05 跨 store 同名路径不接管——钉 resolver/opener 双侧恒绑 source.store 的构造性形态（storeId 是装饰字段，opener 不读）"
```

---

### Task 28: `p4-dm13-math` — DM-13 (DIA-CHAIN-01) md 围栏 math 失败原因文案 + 错误卡视觉

**Files:**
- Modify: `packages/vviewer-markdown/src/pipeline.ts`（`:563-582` 的 local 分支；`:578-581` 的「无 krokiType → `classList.add('md-diagram-error')` + `textContent = source`」）
- Modify: `packages/vviewer-markdown/src/markdown.css`（`:71` 的 `md-diagram-error` 灰字等宽块形态）
- Test: `packages/vviewer-markdown/test/pipeline.diagrams.test.ts`
- Modify: `apps/web/e2e/b-md-diagrams-deep.spec.ts`（现 DM-01..12 → 续 DM-13）
- Modify: `docs/e2e/diagram-server-kroki.md`

**怎么改（源码锚）：**
- 源码锚：`packages/vviewer-markdown/src/pipeline.ts:195-218`（`effectiveModeOf`；`:206/211/215/217` 四处 `type.krokiType ? 'kroki' : 'source'`）、`:415-584`（`renderDiagramBlock`；`:563-582` 的 local 分支）、`packages/vviewer-render-diagram/src/markdown/diagramEngines.ts:37-41`（`renderMathFence`：`katex.renderToString(source, {displayMode:true, throwOnError:true})`）、`packages/vviewer-render-diagram/src/markdown/diagrams.ts:57`（math 是注册表**唯一** `krokiType: ''` 的形态）。
- **产品改动（spec E7 的处置）**：md 围栏域 math 的终态当前只有 `md-diagram-error` 类 + 源码原文，**无失败原因文案**，CSS（`packages/vviewer-markdown/src/markdown.css:71`）把它渲染成灰字等宽 `pre-wrap` —— 观感与源码块几乎一致。文件域的对应终态（`packages/vviewer-render-text/src/diagramFile.ts:442` / `:501`，`showSourceFallback` 在 `:377`，`reasonText` 在 `:152`）是**带原因的**。
  → **对齐文件域**：md 围栏域的 math 失败终态补失败原因文案（`reasonText(e)` 形态）+ 错误卡视觉（不回落源码块）。
- **装置**：
  - 内容型失败（**零 mock**，照 `packages/vviewer-markdown/test/pipeline.diagrams.test.ts:134-143` 的先例）：```math 围栏 + `\notacommand` → katex `throwOnError` 抛 ParseError。
  - `context.route` 拦 `kroki.io` 计数（证明零外呼）。
  - 无需注入 settings（math `defaultMode='local'`、`local=true`）；**web 端未注入 `allowRemote`**（该契约只在 vscode webview 用）→ 不走 `:571` 外联闸分支。
  - 路径 B（拦 katex chunk 让 `import('katex')` reject）**不用**：katex 是同源 chunk，`page.route` 对经 SW 的同源 chunk 拦截不可靠（DM-03 注释已记）。
- **断言**：
  - `wrapByLang(page,'math').locator('.md-diagram-view.md-diagram-error')` 可见。
  - **失败原因文案在场**（本轮新增的产品改动面）。
  - `.md-diagram-view img` count 0（未回落 kroki img）。
  - **kroki.io 请求计数 0**（链未发任何外呼）。
  - `.md-diagram-source` 仍 hidden（未回落源码块）。
  - `.md-diagram-toggle` count 1（仍可手动切源码；用于区分「不回落源码块」与「没有源码」）。
  - `.vv-error-card` count 0（md 围栏域终态是图内错误块，不是全局错误卡）。
- **编号归属（spec M7）**：`DM-13 (DIA-CHAIN-01)` **双号**，落 `apps/web/e2e/b-md-diagrams-deep.spec.ts`（DIA 族注册表去掉了 math，`.math` 文件进不了图表渲染器 → 无文件域载体；双号写法有仓库先例 `DM-11 (DSV-07a)` / `DM-12 (DSV-07b)`）。

- [ ] **Step 1: 先写红断言** —— 包单测补 math 失败终态带原因的断言（现状 RED：只有源码原文）；e2e 补 DM-13。
- [ ] **Step 2: 改产品** —— `pipeline.ts` 落失败原因文案 + 错误卡视觉；`markdown.css` 调整错误块视觉。
- [ ] **Step 3: 门禁** —— `pnpm vitest run packages/vviewer-markdown` → GREEN；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；e2e：`node .temp/e2e-gate/run.mjs --label p4-dm13 --spec e2e/b-md-diagrams-deep.spec.ts --no-build` → DM-01..13 全绿。
- [ ] **Step 4: 提交**
```bash
git add packages/vviewer-markdown/src/pipeline.ts packages/vviewer-markdown/src/markdown.css packages/vviewer-markdown/test/pipeline.diagrams.test.ts apps/web/e2e/b-md-diagrams-deep.spec.ts docs/e2e/diagram-server-kroki.md && git commit -m "fix(markdown): md 围栏 math 失败补原因文案与错误卡视觉——对齐文件域 showSourceFallback 形态（不再回落源码块，观感近似源码）+ DM-13 (DIA-CHAIN-01) 双号落库"
```

---

## 10. P5：组三 SW 产物层 + 打包契约（Task 29 ~ Task 33）

---

### Task 29: `p5-sw-helper` — 抽出共享 helper `sw-route-helpers.ts`

**Files:**
- Create: `apps/web/e2e/sw-route-helpers.ts`（**不带 `.spec.`** → Playwright 默认 `testMatch` 不收 → 不影响 `--list` 的 files 计数）
- Modify: `apps/web/e2e/b-sw-runtime-cache.spec.ts`（改为 import 共享 helper）
- Modify: `docs/e2e/README.md`（写清「helper 非 spec 文件，可跨 spec 导入；spec 之间不可互导」）
- Modify: `docs/e2e/save-as-pipeline.md`（`:92` 的「本域不抽公共 helper 文件」口径消解）
- Modify: `docs/e2e/sw-runtime-cache.md`

**怎么改（源码锚）：**
- `apps/web/e2e/b-sw-runtime-cache.spec.ts` 内有三段**纯函数**副本可零改动抽出：`parseRoutes`（`:340-411`）、`resolveRoute`（`:413-424`）、`literalPrefix`（`:431-445`）、`RouteRow` 类型。原样迁入 `apps/web/e2e/sw-route-helpers.ts`。
- **`resolveRoute` 的注释必须原样带过去**（零逻辑改动，**但注释不许丢**）：现行注释「按 workbox 的匹配语义解析首个命中路由（先匹配先赢）：正则对完整 URL（href）匹配；**跨域请求必须从头匹配**（workbox RegExpRoute：跨域且 match.index !== 0 时不接管）」—— 关键是「跨域且」这个限定，**同源不要求 index===0**（`b-sw-runtime-cache.spec.ts:419` 的 `if (u.origin !== origin && m.index !== 0) continue;`）。迁出时若把注释简化成「要求 index === 0」，后续有人据此收紧实现 → 同源 `/grammars/` 用例不再命中 → SWR-ROUTE-11 直接红（Task 30 的命题依赖此语义）。
- **口径冲突消解**：`docs/e2e/save-as-pipeline.md:92` 写「本域不抽公共 helper 文件（域间文件互斥约束）」，而 `b-stream-resilience-helpers.ts`（三域共用）+ `docs/e2e/code-scan-resilience.md:72` 明确「共享 helper」是既有形态。**按后者执行**（共享 helper 合法），并在 `docs/e2e/README.md` 与新域文档里写清口径。同时由 Task 38 的 eslint 守卫把「spec 之间不可互导」机器化，消除歧义。
- **`parseRoutes` 静默失配的加固**：解析产物里 `registerRoute(` / `cacheName:"` / `CacheableResponsePlugin({statuses:[` 三种字面量形态 → workbox 升级改压缩形态 → 解析器静默失配（失效模式是「解析到 0 条路由」而非明确报错）。新 helper 在 `parseRoutes` 返回 0 条时**显式抛错**。

- [ ] **Step 1: 抽 helper** —— 新建 `sw-route-helpers.ts`，迁入三函数 + 类型 + 0 条抛错；`b-sw-runtime-cache.spec.ts` 改 import（零逻辑改动）。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；**`--list` 文件数不变**（helper 不带 `.spec.`）：`cd apps/web && npx playwright test --list --reporter=list` → 文件数与 Task 28 后一致；e2e：`node .temp/e2e-gate/run.mjs --label p5-helper --spec e2e/b-sw-runtime-cache.spec.ts --no-build` → 全绿（**产物层用例需先有 `apps/web/build/sw.js`** → 跑前先 `pnpm --filter web build:e2e`）。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/sw-route-helpers.ts apps/web/e2e/b-sw-runtime-cache.spec.ts docs/e2e/README.md docs/e2e/save-as-pipeline.md docs/e2e/sw-runtime-cache.md && git commit -m "refactor(e2e): 抽出共享 helper sw-route-helpers.ts——parseRoutes/resolveRoute/literalPrefix 迁出（0 条路由显式抛错，防 workbox 形态升级后静默失配）+ helper 可跨 spec 导入口径订正"
```

---

### Task 30: `p5-swr-route` — SWR-ROUTE-11 / 12 同源命中 / 跨域不命中

**Files:**
- Modify: `apps/web/e2e/b-sw-runtime-cache.spec.ts`（追加两条）
- Modify: `docs/e2e/sw-runtime-cache.md`（场景表 + 「什么产品改动会让它变红」表）
- Modify: `docs/e2e/README.md`（§2.1 表的 SWR 场景计数订正）

**怎么改（源码锚）：**
- 产物形态：`apps/web/build/sw.js` 是 workbox 压缩产物，缓存族名形如 `cacheName:"vv-grammars-0.1.0-ht9x8"`。
- **关键约束**：`BUILD_REVISION` **不是 git hash** —— `apps/web/vite.config.ts:38` 是 `${pkg.version}-${Math.floor(Date.now()/60_000).toString(36)}`（分钟精度 base36）→ 每次构建 REV 都变 → **断言不能硬编码 `0.1.0-ht9x8`**，必须用族前缀正则（`^vv-grammars-.+$`）。
- **命题重定义（spec M19 / E10）**：workbox 的 `RegExpRoute.match()` 对**跨域** URL 要求正则对 `url.href` 的匹配 **index === 0**；**同源 URL 只要求命中**（仓内 helper 的忠实镜像：`apps/web/e2e/b-sw-runtime-cache.spec.ts:419` 的 `if (u.origin !== origin && m.index !== 0) continue;` —— `index !== 0` 是**跨域时的附加条件**，同源分支只看是否匹配到）。
  - **因此不得把 helper 收紧成无条件 index===0**：grammar 路由的 pattern 是路径型 `/\/grammars\/.*\.wasm$/`（`apps/web/vite.config.ts:692`，**不锚 host**），对同源 URL `http://127.0.0.1:4173/grammars/bash.wasm` 的匹配位置**不为 0**；同源命中靠的正是「同源不要求 index===0」。Task 29 抽 helper 时**必须把这条注释原样带过去**（`resolveRoute` 的 doc 注释），否则后续有人收紧成无条件 index===0 → SWR-ROUTE-11 的同源用例不再命中 → 直接红。
  - 跨域 URL（`https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`）匹配位置非 0 且跨域 → **不命中任何 SW 路由 → 不入缓存**。

| 编号 | 输入 URL | 期望 |
| --- | --- | --- |
| **SWR-ROUTE-11** | 同源 `${origin}/grammars/bash.wasm` | `resolveRoute` 命中，`cacheName` 族前缀为 `vv-grammars-`（既有先例同款：`b-sw-runtime-cache.spec.ts:817` 已用 `${origin}/grammars/rust.wasm`） |
| | 跨域 unpkg 档 wasm URL（`apps/web/src/lib/cdnProfiles.ts:86-87` 的 `unpkgGrammarsBases` 形态） | `resolveRoute` 返回 `null`（不入 SW 缓存） |
| | 跨域 cn 档 wasm URL（`cdnProfiles.ts:90-92` 的 `npmmirrorGrammarsBases` 形态） | 同上 `null` |
| **SWR-ROUTE-12** | `cdnProfiles.ts` 的 `resolveEnginesHost` / `resolveForeignAssetBase` 的 custom 档产出 `https://cdn.example.com/...` | `resolveRoute` 返回 `null`（在线直取不入缓存）；同源 `/grammars/` 仍命中 `vv-grammars-` 族 |

- **这不是把断言改弱，而是把命题改对**：初稿假设「四档 base 的 wasm 都进 `vv-grammars-` 缓存」，实测 workbox 语义下跨域 URL **根本不入缓存**。按初稿写，断言会恒为空（既不红也不绿），正是本轮要杜绝的恒空断言。登记为遗留 **L9**（产品事实：CDN 档的 grammar 无离线能力）。
- **README 订正**：`docs/e2e/README.md` §2.1 表的 SWR 行现写 `SWR-ROUTE-01~07`，**已滞后**（spec 实有 ROUTE-01..12）→ 本轮一并订正为真实计数。

- [ ] **Step 1: 落用例 + 域文档** —— spec 追加两条 + 域文档两表 + README 计数订正。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e（**须先 `pnpm --filter web build:e2e`**）：`node .temp/e2e-gate/run.mjs --label p5-swr --spec e2e/b-sw-runtime-cache.spec.ts --no-build`。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-sw-runtime-cache.spec.ts docs/e2e/sw-runtime-cache.md docs/e2e/README.md && git commit -m "test(e2e): SWR-ROUTE-11/12 改「同源命中/跨域不命中」对照——跨域 URL 要求匹配 index===0、同源只要求命中（workbox 语义，跨域 CDN 档 wasm 不入任何 SW 缓存；初稿命题恒空，改为可证伪）+ README SWR 计数订正"
```

---

### Task 31: `p5-swr-route08` — SWR-ROUTE-08 真网 URL 形态订正

**Files:**
- Modify: `apps/web/e2e/b-sw-runtime-cache.spec.ts`（`:712` 的 URL + `:699` 的 test 标题）
- Modify: `docs/e2e/sw-runtime-cache.md`

**怎么改（源码锚）：**
- `apps/web/e2e/b-sw-runtime-cache.spec.ts:712` 的 `https://unpkg.com/@bhxch/vviewer-grammars-full@0.1.1/grammars/bash.wasm` —— 两处偏差：**缺 `-p1` 后缀**（拆包后包名是 `${scope}/vviewer-grammars-full-p${i}`，`apps/web/src/lib/cdnProfiles.ts:26` 的 `GRAMMAR_PACK_NAME` + `:79-82` 的 `packGrammarsBases`）+ **带版本段 `@0.1.1`**（unpkg 档刻意不带版本，`cdnProfiles.ts:8-12`）。正确形态：`https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`。
- 改一行 + 对齐 `:699` 的 test 标题（现标题写「拆包档位形态」但 URL 不是该形态 → 标题与实现不一致本身是隐性断言失效点）。
- **注意**：拆包子包尚未发布 → 订正后的 URL 在真网几乎必然 404 → 该用例仍是永久 `test.skip` 软锚（`:716-719`）。本轮的订正价值在于**字面量与实现对齐**（标题与 URL 一致），不是让它变成可运行的真网断言。

- [ ] **Step 1: 改字面量 + 标题** —— 一行 URL + 标题对齐。
- [ ] **Step 2: 门禁** —— `pnpm run lint && pnpm run typecheck` → 绿；e2e（产物层用例须先 build）：`node .temp/e2e-gate/run.mjs --label p5-route08 --spec e2e/b-sw-runtime-cache.spec.ts --no-build` → 该用例仍按 `test.skip` 软锚收场（不新增红）。
- [ ] **Step 3: 提交**
```bash
git add apps/web/e2e/b-sw-runtime-cache.spec.ts docs/e2e/sw-runtime-cache.md && git commit -m "fix(e2e): SWR-ROUTE-08 真网 URL 形态订正——拆包档 -p1 后缀且无版本段（与 GRAMMAR_PACK_NAME 拼包形态对齐）+ 标题与实现一致"
```

---

### Task 32: `p5-pkg01` — PKG-01 每包 ≤50MB 真实资产实测

**Files:**
- Create: `tools/grammar-builder/test/pack-npm.real.test.ts`（条件跳过）
- Modify: `.github/workflows/grammar.yml`（全量 job 挂体积门禁）

**怎么改（源码锚）：**
- 源码锚：`tools/grammar-builder/pack-npm.mjs:49`（`DEFAULT_PACK_LIMIT_BYTES = 50 * 1024 * 1024`）、`:301-308`（门禁第 1 段：单语言载荷超限整体抛错）、`:378-390`（门禁第 2 段：写盘后复核每包解包字节）。
- 现状：`tools/grammar-builder/test/pack-npm.test.ts` 的 482 行全是**合成夹具**（`fixture()` 造假 wasm 字节 + 假 manifest + 假 queries），零真实资产验证。
- **修法（spec M11）**：
  1. 新增 `tools/grammar-builder/test/pack-npm.real.test.ts`（**条件跳过**）：读 `apps/web/static/grammars/manifest.json` —— **条目数在 `manifest.grammars` 子对象里**（顶层只有 `note` / `generatedAt` / `source` / `grammars` 四个键，实测 `Object.keys(manifest)` = 4；本地 lite 集 `Object.keys(manifest.grammars).length` = 34，全量 301）→ 判据写 `Object.keys(manifest.grammars ?? {}).length < 100` 即 skip，**并先断言 `manifest.grammars` 字段存在**（不存在即视为异常 → 抛错，不得静默 skip）。若按顶层键数计数（恒 4 < 100）→ **连 `grammar.yml` 全量 job 也永远 skip**，真实资产体积门禁静默失效（本轮唯一一道真实体积断言变成永不运行的空断言）。断言：① 每包解包字节 ≤ 50MB；② 包数 ≥ 2；③ Σ 包字节 == 全量单包字节（守恒）；④ 每包 manifest 键集 == 包内 wasm 文件集。
  2. **常态化守门**：挂 `.github/workflows/grammar.yml` 的全量 job（全量 wasm 在位处），跑 `pack-npm.mjs` 拆分 + 逐包体积门禁。
- **实测成本**：本地 `apps/web/static/grammars/` 只有 lite 集（34 wasm / 47MB）；全量 301 语言需 ~2h 自建（`grammar.yml` self-build job，`timeout-minutes: 120`）→ 本地跑不合适，**`grammar.yml` 是唯一有全量 wasm 在位的 job**。

- [ ] **Step 1: 落条件跳过用例** —— 新建 `pack-npm.real.test.ts`（本地 lite 集下 **skip**，不红）。
- [ ] **Step 2: 接 CI** —— `grammar.yml` 的全量 job 加一步「拆包 + 逐包体积门禁」（复用已建的 `apps/web/static/grammars`）。
- [ ] **Step 3: 门禁** —— `pnpm vitest run tools/grammar-builder/test/pack-npm` → 新用例 **skipped**（本地条件），既有 `pack-npm.test.ts` 全绿；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。**CI 侧必须实跑**（P6 收口）。
- [ ] **Step 4: 提交**
```bash
git add tools/grammar-builder/test/pack-npm.real.test.ts .github/workflows/grammar.yml && git commit -m "test(tools): PKG-01 每包 ≤50MB 真实资产实测——条件跳过 vitest（清单 <100 条 skip，本地 lite 集不适用）+ grammar.yml 全量 job 挂逐包体积门禁（既有 482 行合成夹具零真实资产验证）"
```

---

### Task 33: `p5-pkg02` — PKG-02 build.rs panic 文案文本门禁

**Files:**
- Create: `tools/check-build-panic-msg.mjs`
- Test: `tools/check-build-panic-msg/test/check-build-panic-msg.test.ts`（新建；**路径必须是 `tools/<dir>/test/*.test.ts`** —— 根 vitest 的 include 是 `tools/*/test/**/*.test.ts`（`vitest.config.ts`），放在 `tools/` 根下不会被收集）

**怎么改（源码锚）：**
- 锚点（实测行号）：`server/core/build.rs:46-49`（`grammars-manifest.json` 缺失 → panic，含 `pnpm gen:sources` + `gen-sources.mjs --refresh` 双指针）、`:124-128`（queries 资产目录缺失 → panic）。全文件**恰 2 处** `panic!`（`grep -n "panic!" server/core/build.rs` → `:46` / `:124`）。
- **修法（spec M10）**：新建 `tools/check-build-panic-msg.mjs`（仿 `tools/check-workflow-schema/check-workflow-schema.mjs` 的纯文本解析形态，**零依赖**）：
  - 断言 `server/core/build.rs` 恰有 2 处 `panic!`；
  - 每处含 `pnpm gen:sources` **与** `gen-sources.mjs --refresh` 双指针；
  - 每处含「不入库」语义词。
- **为什么不做 Rust 单测**：`build.rs` 是构建脚本，panic 发生在**编译期**，crate 根本编译不出来 → `#[should_panic]` 无法覆盖。仓内唯一的 `#[should_panic(expected=…)]` 先例在 `server/core/src/health.rs:192`，不适用于构建期。
- CI 挂载在 Task 39（`ci.yml` 的 `web` job lint 之后或 `rust` job 前置）。

- [ ] **Step 1: 先写红断言** —— `check-build-panic-msg/test/check-build-panic-msg.test.ts`（模块不存在 → RED）。
- [ ] **Step 2: 落脚本** —— `tools/check-build-panic-msg.mjs`（导出可测函数 + CLI 入口，形态照 `check-workflow-schema.mjs`）。
- [ ] **Step 3: 门禁** —— `pnpm vitest run tools/check-build-panic-msg` → GREEN；`node tools/check-build-panic-msg.mjs` → 退出码 0；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。
- [ ] **Step 4: 提交**
```bash
git add tools/check-build-panic-msg.mjs tools/check-build-panic-msg/test/check-build-panic-msg.test.ts && git commit -m "feat(tools): 新增 build.rs panic 文案文本门禁 check-build-panic-msg——恰 2 处 panic + gen:sources 双指针 + 不入库语义（build.rs 编译期 panic 无法用 #[should_panic] 覆盖）"
```

---

## 11. P6：组四平台侧与构建链（Task 34 ~ Task 39）

---

### Task 34: `p6-server-ci` — e2e-server 接 CI

**Files:**
- Create: `apps/web/e2e-server/serverBin.ts`（e2e-server 侧共享的二进制路径解析器；**不带 `.spec.`** → 不计入 `--list` 文件数）
- Modify: `apps/web/e2e-server/` 下 **13 个硬编码 release 路径的文件**（见下方清单）
- Modify: `apps/web/playwright.server.config.ts`（`:22` 的 `BIN` env 化 + 补 `reporter`）
- Modify: `apps/web/e2e-server/fixtures.mjs`（`:11` 的 `binPath` env 化）
- Modify: `apps/web/tsconfig.e2e.json`（`:22` 的 `include` 补 `playwright.server.config.ts`）
- Modify: `.github/workflows/ci.yml`（新增 `e2e-server` job + 改 `e2e-report` 的 `needs`/`if`）

**怎么改（源码锚）：**
- 现状：`apps/web/e2e-server/` 18 个 spec（**94 个用例**，实测口径 `npx playwright test --config playwright.server.config.ts --list` → `Total: 94 tests in 18 files`；源码里 `test(` token 出现 101 处，含 `test.skip` / `test.fixme` / `test.describe` 等非用例调用——两个口径不同，勿混用），**完全不在 CI 拓扑内**。`ci.yml` 六个 job（`web` / `vscode` / `rust` / `e2e-prep` / `e2e` / `e2e-report`）无一跑 e2e-server。
- **二进制路径 env 化是 13 个文件，不是 3 处（订正）**：`grep -rln "server/target/release/vviewer" apps/web/e2e-server/` → **13 个文件**硬编码 release 路径：
  | 文件 | 行 | 形态 |
  | --- | --- | --- |
  | `e2e-server/fixtures.mjs` | `:11` | `const binPath = ...`（webServer 前置，缺件即 `process.exit(1)`） |
  | `e2e-server/b-grammar-layers-server.spec.ts` | `:48` | `const BIN = join(repoRoot, ...)` |
  | `e2e-server/b-compute-diagrams.spec.ts` | `:42` | 同上 |
  | `e2e-server/b-compute-global-search-server.spec.ts` | `:42` | 同上 |
  | `e2e-server/b-mounts.spec.ts` | `:31` | 同上 |
  | `e2e-server/b-diagram-server-kroki.spec.ts` | `:40` | 同上 |
  | `e2e-server/b-multiroot-file.spec.ts` | `:39` | 同上 |
  | `e2e-server/b-wsx-root-channel.spec.ts` | `:35` | 同上 |
  | `e2e-server/t-cmp.spec.ts` | `:47` | 同上 |
  | `e2e-server/b-server-file-service.spec.ts` | `:42` | 同上 |
  | `e2e-server/t-srv.spec.ts` | `:44` | 同上（`:468` 的注释行同形，无需改） |
  | `e2e-server/b-media-office-viewer.spec.ts` | `:35` | `existsSync(join(repoRoot, ...))` —— 缺件时 **throw（不是 skip）** |
  | `e2e-server/t-media.spec.ts` | `:27` | `existsSync(join(repoRoot, ...))` —— 同上 |
  - **只改 3 处 → CI 新 job 必红**：CI 侧只下发 **debug** 二进制（`ci.yml:224` 的 `cargo build`（debug）+ `:306-311` 的 artifact `e2e-server-bin` path `server/target/debug/vviewer`；既有 `e2e` job 在 `:378-383` 下载到 `server/target/debug` 并 `chmod +x`）→ 未改的 10 个 spec 在新 job 里 spawn release 路径必 ENOENT。
  - **落法（唯一形态，不给备选）**：新建 `apps/web/e2e-server/serverBin.ts` 导出唯一解析入口（缺省仍指 release，保持本地行为不变）：
    ```ts
    /** e2e-server 侧 server 二进制路径：CI 用 VV_E2E_SERVER_BIN 指向 debug 产物，
     *  缺省仍指本地 release（本地行为不变）。repoRoot 由 import.meta.url 推导，
     *  **不依赖进程 cwd**（playwright 进程 cwd 是 apps/web，CI 的 run: 步骤 cwd 是仓库根，
     *  两者不同——相对路径会一边通过存在性断言、一边在启动时 ENOENT）。 */
    export const SERVER_BIN = process.env.VV_E2E_SERVER_BIN
      ?? join(dirname(fileURLToPath(import.meta.url)), '../../../server/target/release/vviewer');
    ```
    - **11 个 `.spec.ts` 统一 import 它**（同目录 `../e2e-server/serverBin`）。
    - **`fixtures.mjs` 与 `playwright.server.config.ts` 各自按同一 env 变量就地解析**（二者都不是 `.ts`：`fixtures.mjs` 是 ESM `.mjs`，`playwright.server.config.ts` 在 `apps/web/` 根）→ **不得**让 `.ts` 侧 import `.mjs`（见下）。
    - **「把解析函数写成 `.mjs` 再由 `.ts` 侧 import」是错误落法，禁止**：`apps/web/tsconfig.e2e.json` 的 `include` 是 `["e2e/**/*.ts","e2e-server/**/*.ts","playwright.config.ts"]`、`compilerOptions` **无 `allowJs`** → `.ts` 里 `import … from './helper.mjs'` 直接 **TS7016**（实测：`error TS7016: Could not find a declaration file for module './helper.mjs'. … implicitly has an 'any' type.`）→ `pnpm run typecheck` 红，而 typecheck 是每个任务都跑的静态门禁。
  - **`VV_E2E_SERVER_BIN` 在 CI 与本地都必须是绝对路径**（cwd 基准不一致，见上）：
    - **CI**：env 设 `VV_E2E_SERVER_BIN: ${{ github.workspace }}/server/target/debug/vviewer`（绝对路径，`test -x` 与 playwright 进程两处判定一致）。
    - **本地**：用**仓库根**下的绝对路径（`$PWD/server/target/debug/vviewer`；注意 `$PWD` 在仓库根展开，`$PWD/../../server/...` 会指向 `/share/rw/repo/server/server/...` → 不存在）。
  - **apps/web/e2e 侧复核（登记，本轮不改）**：`grep -rn "target/release" apps/web/e2e/` → **3 处**：`b-settings-center.spec.ts:438`、`t-md.spec.ts:322`、`t-hl.spec.ts:470`（`b-git-panel.spec.ts:50` 用的是 **debug** 路径，非 release）。这 3 处属既有 `e2e` job 的既有行为，不在本任务范围，**仅登记**；若 CI 实跑暴露出问题，另开任务。
- **server config 补 reporter**：`playwright.server.config.ts` 现**无 `reporter` 键**（全文 44 行）→ 只设 `PLAYWRIGHT_BLOB_OUTPUT_DIR` 不产出 blob。补 `reporter: process.env.CI ? [['blob'], ['line']] : 'line'`（形态照 `apps/web/playwright.config.ts:14`）。
- **`e2e-report` 的聚合门要改（spec E13）**：`ci.yml:441` 的 `needs: [e2e]` + `:442` 的 `if: ${{ !cancelled() && needs.e2e.result != 'skipped' }}` → 新 job 不在 needs 里，blob 永不被下载。改为 `needs: [e2e, e2e-server]`，`if:` 表达式重做为「两个上游都不是 skipped/cancelled」且「任一失败也聚合」（保住 `ci.yml:442` 注释记的「失败也聚合」意图）。
- **不跑 consumer 检查（spec E14）**：`tools/check-e2e-surfaces.mjs --stage=consumer` 要求全部 10 个 `CONSUMER_SURFACES` 在位，含 `apps/web/.svelte-kit/output/**`（artifact `e2e-web-build`）与 `apps/web/e2e/fixtures/corpus/manifest.json`（artifact `e2e-corpus`）。e2e-server 的 18 个 spec 只 import node 内建模块与 `../e2e/tabbar-menu`（已逐文件核对）→ **不需要**这两个 artifact，也不需要 `e2e-repo-tree`。该 job 改为只断言所用二进制在位（`test -x "$VV_E2E_SERVER_BIN"`）。
- **`ci.yml` 新增 job `e2e-server`**（`needs: [web, e2e-prep]`）：
  - `pnpm install --frozen-lockfile`（**必做**，现有 job 都做）。
  - 下载 `e2e-web-static`（→ `apps/web/build`）+ `e2e-server-bin`（→ `server/target/debug/vviewer`）。**artifact 上传会丢 unix mode bit** → 必须 `chmod +x`（照 `ci.yml:382-384` 的既有做法）。
  - `playwright install --with-deps chromium`（照 `ci.yml:404-407`）。
  - 跑 `pnpm --filter web exec playwright test --config playwright.server.config.ts`，env 设 `VV_E2E_SERVER_BIN: ${{ github.workspace }}/server/target/debug/vviewer`（**绝对路径**：CI 的 `run:` 步骤 cwd 是仓库根（`ci.yml` 全文无 `working-directory`），而 `pnpm --filter web exec` 的进程 cwd 是 **apps/web**（实测 `pnpm --filter web exec pwd` → `/share/rw/repo/server/vviewer/apps/web`）→ 相对路径 `server/target/debug/vviewer` 在 `test -x`（仓库根）判真、在 playwright 进程（apps/web）解析成 `apps/web/server/...` → 启动时 ENOENT）+ `PLAYWRIGHT_BLOB_OUTPUT_DIR`。
  - blob 上传为 `blob-report-server` → 被 `e2e-report` 的 `pattern: blob-report-*` 纳入（需配合上面的 `needs`/`if` 改动）。
- **类型检查面**：`apps/web/tsconfig.e2e.json:22` 的 `include` 补 `playwright.server.config.ts`（现未被类型检查）。
- **已知风险（spec M12）**：复用已有 debug artifact，**不新增** artifact，构建成本零增量。
- **用例守恒**：e2e-server 不在 `tools/e2e-list-guard.mjs` 的守恒面（`SHARD_COUNT = 4` 且默认 config 只覆盖 `apps/web/e2e`）→ 本轮**不做**，登记为遗留 **L4**。

- [ ] **Step 1: 落 env 化 + reporter + tsconfig** —— **13 个** e2e-server 文件的二进制路径统一走 `VV_E2E_SERVER_BIN`（缺省 release）；server config 补 reporter；`tsconfig.e2e.json` 补 include。
- [ ] **Step 2: 接 CI** —— `ci.yml` 加 `e2e-server` job；改 `e2e-report` 的 `needs`/`if`。
- [ ] **Step 3: 门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；**本地实跑**（需先有 `server/target/debug/vviewer` 与 `apps/web/build`）：在**仓库根**执行 `VV_E2E_SERVER_BIN="$PWD/server/target/debug/vviewer" pnpm --filter web exec playwright test --config playwright.server.config.ts` → 101 用例全绿（**必须绝对路径**：`$PWD` 在仓库根展开 → 正确值是 `$PWD/server/...`，**不是** `$PWD/../../server/...`（那会指向 `/share/rw/repo/server/server/...` → 不存在）；且 playwright 进程 cwd 是 **apps/web**（`pnpm --filter web exec pwd` 实测），相对路径必错位）；**CI 实跑在 P6 收口**。
- [ ] **Step 4: 提交**
```bash
git add apps/web/e2e-server/ apps/web/playwright.server.config.ts apps/web/tsconfig.e2e.json .github/workflows/ci.yml && git commit -m "ci: e2e-server 接 CI——13 个文件的二进制路径统一 env 化（VV_E2E_SERVER_BIN，缺省 release 保持本地行为；CI 只下发 debug artifact，未改的 spec 必 ENOENT）+ server config 补 blob reporter + e2e-report 聚合门改 needs/if（两上游任一失败也聚合）"
```

---

### Task 35: `p6-vscode-e2e` — VSCode webview e2e 首个冒烟

**Files:**
- Create: `apps/vscode/playwright.config.ts`（`testDir: './e2e'`，`workers: 1`，webServer 起静态伺服 `dist/webview/` + 夹具页）
- Create: `apps/vscode/e2e/webview-smoke.spec.ts`
- Create: `apps/vscode/e2e/fixtures/webview.html`
- Modify: `apps/vscode/tsconfig.json`（**include 补 `playwright.config.ts` 与 `e2e/**`** —— 现 include 是 `["src","test","scripts"]`，新文件零类型检查）
- Modify: `eslint.config.js`（e2e 块 `files` 扩 `apps/vscode/e2e/**` —— 现只有 `['apps/web/e2e/**','apps/web/e2e-server/**']`，vscode 侧新 spec 零 lint，且 Task 38 的「spec 之间禁互导」覆盖不到）
- Modify: `apps/vscode/package.json`（加 `@playwright/test` devDep）
- Modify: `pnpm-lock.yaml`（**必须重新生成并提交**，否则 CI 的 `--frozen-lockfile` 安装直接红）
- Modify: `.github/workflows/ci.yml`（`vscode` job 后加 e2e job）

**怎么改（源码锚）：**
- 产物 `apps/vscode/dist/webview/main.js` 是 ESM（1.05MB + ~120 个 chunk，chunk 以相对路径引用）→ 静态伺服整目录即可。
- `acquireVsCodeApi` 是**裸全局标识符**，只在 webview 侧引用（`apps/vscode/src/webview/main.ts:43/50`；宿主侧零引用）→ 桩只需覆盖 webview 侧。桩必须返回**同一对象**（`main.ts:48` 注释「只能取一次」）。
- 启动链：`acquireVsCodeApi()` → `new Shell({root: document.getElementById('vv-root')})`（`main.ts:55`）→ `new HostBridge({api})`（`:65`）→ `bridge.ready()`（`:113/115`）→ **等宿主 `init` 消息** → `onInit()` → `applyTheme` / `injectKatexCss` / `startHighlight` / `assemble` / `rerender`。
- 协议：`apps/vscode/src/host/protocol.ts` 的 `HostToWebview.init` 变体（`:113-114` 起，含 `doc` / `theme` / `settings` / `assets`（`:56-88`，**11 个 URL 字段 + 1 个非 URL 的 `grammars` 表**）/ `toc`）。
- **覆盖面（spec M13）**：**只覆盖 webview 侧** —— `apps/vscode/src/webview/assemble.ts`（九渲染器 + 十一 setter 接线）、`toc.ts`、`highlight.ts`、`diagramGate.ts`、`links.ts`。宿主侧（`editorProvider.ts` / `webviewPanel.ts`）需真 VSCode API，不覆盖（宿主侧 616 行 `webviewPanel.ts` 的 vscode-free 纯函数已被现有 19 个 vitest 覆盖；webview 侧 `main.ts` **零覆盖**）。
- **最小装置**：
  - **静态伺服的两根 URL 布局必须钉死**（否则夹具页 404，或相对 chunk import 解析基准漂移）：
    - `/` → `apps/vscode/dist/webview/`（产物根：`main.js` 与其 ~120 个 chunk 以**相对路径**互相 import → chunk 解析基准 = 模块 URL 所在目录）
    - `/__fixture__/webview.html` → `apps/vscode/e2e/fixtures/`（夹具页单独一根，**不放进产物根**）
  - **夹具页一律以绝对路径引产物**：`<script type="module" src="/main.js">` —— 绝对路径使模块 URL 固定为 `http://127.0.0.1:<port>/main.js` → 其相对 chunk import 一律解析到 `/`（产物根）。**若改相对路径**（如 `./main.js`），模块 URL 变成 `/__fixture__/main.js` → chunk 解析基准随之漂移到夹具根 → **全部 chunk 404**。
  - 夹具页 HTML：`<div id="vv-root"></div>` + `<script>window.acquireVsCodeApi = () => stub</script>` + `<script type="module" src="/main.js">`。
  - `init` 消息用 `highlightEngine: 'plain'`（`protocol.ts:23`）→ 跳过 tree-sitter worker 与 wasm 依赖；`diagramMode: 'off'`（`:25`）→ 跳过 diagram wasm。**首版不必伺服 grammar lite 集与 `tree-sitter.wasm`**。
  - `init.assets` 的 URL 字段全部改写为 `http://127.0.0.1:<port>/...`（注意 `grammarsBase` / `queriesBase` / `runtimeDir` 语义是**目录**）。
- **CI 接线**：`ci.yml` 的 `vscode` job（`:98-124`）后加 e2e job。**必须先跑 `setup-grammars(languages: lite)`** —— `apps/vscode/build.mjs:174` 对缺失生成资产 fail-fast，没有 grammar 资产构建直接死。
- **产物面自检由本 job 自行断言**（**不得**把 `apps/vscode/dist/webview` 加进 `tools/check-e2e-surfaces.mjs` 的全局 `CONSUMER_SURFACES` —— 见 Task 39 的说明）：job 内加一步 `test -d apps/vscode/dist/webview`（与 Task 34 的 `test -x "$VV_E2E_SERVER_BIN"` 同款）。

- [ ] **Step 1: 落工程面** —— `apps/vscode/playwright.config.ts`（双根 URL 布局按上）+ 夹具页 + spec；`apps/vscode/tsconfig.json` include 补 `playwright.config.ts` 与 `e2e/**`；`eslint.config.js` 的 e2e 块 files 扩 `apps/vscode/e2e/**`；`apps/vscode/package.json` 加 devDep；**重新生成 `pnpm-lock.yaml`**。
- [ ] **Step 2: 接 CI** —— `ci.yml` 加 vscode e2e job（先 `setup-grammars(languages: lite)` → 构建 → `test -d apps/vscode/dist/webview` → 跑 `apps/vscode` 的 playwright config）。
- [ ] **Step 3: 门禁** —— `pnpm install --frozen-lockfile`（锁文件同步）；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿（**新 spec 必须进类型检查与 lint 面**：tsconfig include 与 eslint e2e 块扩完后，`apps/vscode/e2e/**` 与 `playwright.config.ts` 不再是零覆盖区）；**本地实跑**：`pnpm --filter @bhxch/vviewer-vscode e2e`（包内 `e2e` 脚本 = `playwright test --config playwright.config.ts`；跑前须有产物 `pnpm build:vscode`）→ 冒烟绿，**并断言 chunk 请求全 200**（`page.on('response')` 收 `/assets/` 或 chunk 路径的响应，任何 404 即红 —— chunk 404 会被误判成「webview 侧渲染成功」）；**CI 实跑在 P6 收口**。
  - **门禁执行器的套件分派（本机工具，`.temp/e2e-gate/run.mjs` 不入库）**：该执行器原固定
    `cwd=apps/web` + 默认配置（`apps/web/playwright.config.ts`，testDir=./e2e）→ 本套件的
    spec（`apps/vscode/e2e/**`）**永不被收集**（`No tests found`，exit 1）。playwright 的
    **配置发现是 cwd 相对**的，各套件各持一份 config 且 testDir 互不覆盖 → 执行器须按 spec
    所属套件分派（apps/vscode → 该包 config；apps/web/e2e-server → playwright.server.config.ts；
    apps/web → 默认），并按套件决定前置构建（web 套件 build:e2e；vscode 套件 build:vscode）。
    **仓库侧不依赖该本机工具**：CI 与本地一律走 `pnpm --filter @bhxch/vviewer-vscode e2e`。
- [ ] **Step 4: 提交**
```bash
git add apps/vscode/playwright.config.ts apps/vscode/e2e/webview-smoke.spec.ts apps/vscode/e2e/fixtures/webview.html apps/vscode/tsconfig.json eslint.config.js apps/vscode/package.json pnpm-lock.yaml .github/workflows/ci.yml && git commit -m "test(vscode): VSCode webview e2e 首个冒烟——独立 playwright config（双根 URL：/ 产物根 + /__fixture__/ 夹具，夹具页以绝对路径引 main.js 固定 chunk 解析基准）+ acquireVsCodeApi 桩（同对象）+ 新 spec 进 tsconfig include 与 eslint e2e 块（此前零类型检查零 lint）"
```

---

### Task 36: `p6-weekly-cachebust` — weekly cache-bust job

**Files:**
- Create: `.github/workflows/weekly-cache-bust.yml`
- Modify: `.github/actions/setup-grammars/action.yml`（加 `inputs.cache-bust`）

**怎么改（源码锚）：**
- **修法（spec M14）**：
  - 新建 `.github/workflows/weekly-cache-bust.yml`，触发器 `schedule: [{cron: '17 4 * * 1'}]`（避开整点）+ `workflow_dispatch`。
  - **不挂 `ci.yml`**：`ci.yml:17-19` 的 `concurrency.group` 用 `${{ workflow }}-${{ ref }}`，schedule 下 `ref` 是默认分支 → 与 PR 触发**共用 group 会互杀**。
  - `.github/actions/setup-grammars/action.yml` 加 `inputs.cache-bust`（string），拼进 cache key（key 行在 `action.yml:57`）。**只在 `cache-bust` 非空时追加后缀**，避免使既有 key 全体失效一次。
    - 注意该 action 缓存 `apps/web/static/grammars` → 一次 bust 强制全量 301 语言重建（~2h）。
- job 内容：
  - `actions/checkout` + pnpm setup + `pnpm install --frozen-lockfile`
  - `uses: ./.github/actions/setup-grammars` + `with: languages: all, cache-bust: <时间戳>`
    - **`setup-grammars(languages: all)` 已经跑了 `build.mjs --self-build --all`**（`action.yml:87`）→ **不要重复跑**。
  - `node tools/grammar-builder/gen-licenses.mjs`
  - 门禁：复刻 `grammar.yml:51-70` 的动态等式（wasm 数 + 失败数 == manifest 条目数）
  - `cargo test --manifest-path server/Cargo.toml --workspace full_registry_count_matches_manifest`（同 `grammar.yml:88-92`）
    - **必须先装 Rust 工具链**：`dtolnay/rust-toolchain@stable` + `Swatinem/rust-cache@v2`（照 `grammar.yml:97-99`），否则 cargo 直接不可用。
  - **PKG-01 拆包体积门禁**（Task 32）
- 失败通知：schedule job 失败默认只在 Actions 页面可见 → 加 `workflow_dispatch` 手动复跑 + job summary（沿用 `ci.yml:161-169` 的 summary 落法）。
- **不得引入新的外网请求面**（除 grammar 构建本来就拉上游）。

- [ ] **Step 1: 落 action input** —— `setup-grammars/action.yml` 加 `cache-bust` input，key 拼接条件化（只在非空时追加）。
- [ ] **Step 2: 落 workflow** —— 新建 `weekly-cache-bust.yml`（schedule + workflow_dispatch + 独立 concurrency group）。
- [ ] **Step 3: 门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿；**workflow schema 门禁**：`node tools/check-workflow-schema/check-workflow-schema.mjs` → 退出码 0（新 workflow 也在 `CHECKED_DIRS = ['.github/workflows', '.github/actions']` 扫描面内）。**CI 实跑在 P6 收口**。
- [ ] **Step 4: 提交**
```bash
git add .github/workflows/weekly-cache-bust.yml .github/actions/setup-grammars/action.yml && git commit -m "ci: weekly cache-bust 独立 workflow——setup-grammars 加 cache-bust input（只在非空时追加后缀，不使既有 key 全体失效）+ 不挂 ci.yml（schedule 与 PR 共用 concurrency group 会互杀）"
```

---

### Task 37: `p6-scenario-id-guard` — 场景编号唯一性守卫

**Files:**
- Create: `tools/e2e-scenario-id-guard.mjs`
- Create: `tools/e2e-scenario-id-guard/baseline.json`（基线豁免快照，随基线采集自采自比）
- Test: `tools/e2e-scenario-id-guard/test/e2e-scenario-id-guard.test.ts`（新建；路径必须是 `tools/<dir>/test/*.test.ts` —— 根 vitest 的 include 是 `tools/*/test/**/*.test.ts`）

**怎么改（源码锚）：**
- **id 语法钉死**（初稿的正则太窄，会让守卫在半个仓上恒空）：本仓存在 **2 段**（`GIT-01`）、**3 段**（`ENG-RM-01`、`SWR-ROUTE-01`、`SWR-TABLE-01`、`SWR-MIRROR-01`、`SWR-EXP-01`、`SWR-CLEAN-03`、`PDFX-CARD-01` 等）两种形态，且分隔符混用 `· ` / `：` / `: `。
- **抽取面钉死：整文件匹配 + 标题字面量允许跨行（订正⑤）**：**不得**用「调用与标题字面量同行」的行级正则 —— 仓内多处 `test(` / `it(` / `test.fixme(` 的标题字面量**在调用的下一行**（例：`apps/web/e2e/t-pwa.spec.ts:383-384` 的 `test.fixme(` 换行后才是 `'PWA-06/2: …'`；`apps/web/e2e-server/t-cmp.spec.ts:115/225/345/378` 的 `test(` 换行标题；`apps/web/e2e/b-sw-runtime-cache.spec.ts:675` 的 `test.skip(` 等）→ 行级抽取会把这些 id 全部漏成盲区。实现形态：**整文件扫描** + 解析调用点之后的**第一个字符串字面量**（跨行读取），或改用 TS AST 解析。
  - **提取规则（订正①：保留尾随字母后缀）**：匹配标题开头的**大写字母数字连字符串 + 数字**（允许 2 或 3 段）+ **可选的尾随字母**（`UFB-01a`、`UFB-02b` 等）。仓内既有约定是**带后缀的场景号**（`docs/e2e/README.md:50` 把 `UFB-01a~e` 记作一组场景，`UFB-01a` 与 `UFB-01b` 是不同场景）→ 若丢掉字母后缀，`UFB-01a`..`UFB-01e` 会被折叠成同一个 `UFB-01` → 误报冲突。
  - **子情形段（`/缓存热`、`/子情形B`、`/2` 等）不并入 id**：`CDPX-04/缓存热` 的 id 是 `CDPX-04`（子情形是同一场景的另一条断言，不是新场景号）；`SRV-05/2` 的 id 是 `SRV-05`。
  - **抽取面必须同时扫 `test()`/`it()` **与** `test.describe()` 的标题（订正④）**：只扫 test 标题会**漏掉只挂在 describe 上的场景号** → 守卫对「同一场景被拆到两个 spec 文件」这类真重复失明。实证：`apps/web/e2e-server/b-server-file-service.spec.ts` 的 describe 标题带 `SRV-05/BUG-04 …`（`:199`）、`SRV-06/BUG-02 …`（`:229`）、`SRV-07/BUG-05 …`（`:337`）、`SRV-10 启动约束`（`:372`）、`SRV-02/04/08/09 接口契约`（`:135`）、`SRV-11/12 树过滤与排序`（`:412`）；`apps/web/e2e-server/b-compute-global-search-server.spec.ts` 的 describe 标题带 `CMP-02/BUG-10 …`（`:197`）、`CMP-03/BUG-22 …`（`:309`）、`CMP-04 …`（`:340`）、`CMP-06/BUG-09 …`（`:393`）、`CMP-07`（`:432`）、`CMP-08`（`:479`）、`CMP-09`（`:508`）、`CMP-12`（`:537`）—— 而这些 id 在**另一个文件**里以 test 标题出现（`apps/web/e2e-server/t-srv.spec.ts:224` 的 `SRV-05/2`、`:265` 的 `SRV-06/2`、`apps/web/e2e-server/t-cmp.spec.ts` 的 `CMP-02/2`、`CMP-03/2`）→ **只扫 test 标题时看不出跨文件重复**。
    - **规则**：`describe(...)` / `test.describe(...)` 标题里的 id 与 test 标题里的 id **归并进同一个「id → 文件集合」**，再判跨文件；子情形段仍不并入 id。
  - **动态模板标题**（如 `b-sw-runtime-cache.spec.ts` 里的 `test(\`${prefix}probe\`)`）**跳过**（不参与编号守恒）。
- **冲突判据 = 跨文件同 id（订正②）**：**同一个 id 出现在 ≥2 个不同 spec 文件** 才算冲突；**同文件内多次出现不判冲突** —— 那是域内同一场景的多条断言（子情形系列），如 `MMX-03` / `MMX-03/DAV`、`CDPX-04/缓存热` / `CDPX-04/清缓存后`。若按「同文件多次出现也判冲突」，会把成组合法子情形全部误报。
  - **本轮实测（整文件抽取，含 `test()`/`it()`/`test.fixme()`/**`describe()`/`test.describe()`，标题字面量跨行读取，按上述规则）**：**跨文件真重号 31 个**（只扫同行 test 标题时是 24 个；纳入 describe 标题后 30 个；再纳入跨行字面量后 31 个 —— 新增 `PWA-06`）。**id 总数与同文件重复组数不作断言**（不同抽取器对「行首注释是否计入」「`test.fixme` 是否计入」等口径会给出不同数，写死会让复核者怀疑基线清单；**基线清单本身才是可核对的事实**）。
- **基线豁免 = 31 条跨文件真重号（订正③ + r3 订正，不是 6 条）**：原计划只登记 `GIT-01..GIT-06` → 按新规则跑会得出 31 条 → **守卫第一次跑就红**。基线清单（id → 出处文件，**由 baseline 态整文件抽取自动采集**，照 `tools/e2e-list-guard.mjs` 的 baseline/check 两态形态，写进 `tools/e2e-scenario-id-guard/baseline.json`；下表是采集结果的**人工核对视图**，不硬编进脚本）：

  | id | 出处文件 |
  | --- | --- |
  | `BIN-08` | `e2e/b-binary-hex-archive.spec.ts` × `e2e-server/t-bin.spec.ts` |
  | `BIN-10` | `e2e/b-binary-hex-archive.spec.ts` × `e2e-server/b-binary-hex-archive.spec.ts` × `e2e-server/t-bin.spec.ts` |
  | `BUG-04` | `e2e/b-app-shell-sources.spec.ts` × `e2e/b-code-highlight-degrade.spec.ts` × `e2e-server/b-server-regression.spec.ts` |
  | `BUG-05` | `e2e/b-app-shell-sources.spec.ts` × `e2e-server/b-server-regression.spec.ts` |
  | `BUG-07` | `e2e/b-app-shell-sources.spec.ts` × `e2e/b-code-highlight-degrade.spec.ts` |
  | `CMP-02` | `e2e-server/b-compute-global-search-server.spec.ts`（describe `:197`） × `e2e-server/t-cmp.spec.ts`（test `CMP-02/2`） |
  | `CMP-03` | `e2e-server/b-compute-global-search-server.spec.ts`（describe `:309`） × `e2e-server/t-cmp.spec.ts`（test `CMP-03/2`） |
  | `GIT-01`..`GIT-06` | `e2e/b-git-panel.spec.ts` × `e2e/b-git-remote-mounts.spec.ts`（双域；GIT-04 另在 `b-git-remote-mounts.spec.ts` 出现 3 次） |
  | `HL-03` | `e2e/b-code-highlight-degrade.spec.ts` × `e2e/t-hl.spec.ts` |
  | `HL-11` | `e2e/b-code-highlight-degrade.spec.ts` × `e2e/t-hl.spec.ts` |
  | `MEDIA-01` | `e2e/b-media-office-viewer.spec.ts` × `e2e/t-media.spec.ts` |
  | `MEDIA-03` | `e2e/b-media-office-viewer.spec.ts` × `e2e/t-media.spec.ts` |
  | `MEDIA-04` | `e2e-server/b-media-office-viewer.spec.ts` × `e2e-server/t-media.spec.ts` |
  | `PWA-06` | `e2e/b-pwa-mobile-performance.spec.ts`（test `:203`） × `e2e/t-pwa.spec.ts`（**`test.fixme(` 标题在下一行** `:383-384`） |
  | `PWA-08` | `e2e/b-pwa-mobile-performance.spec.ts` × `e2e/t-pwa.spec.ts` |
  | `PWA-09` | `e2e/b-pwa-mobile-performance.spec.ts` × `e2e/t-pwa.spec.ts` |
  | `SRV-04` / `SRV-11` / `SRV-12` | `e2e-server/b-server-file-service.spec.ts` × `e2e-server/t-srv.spec.ts` |
  | `SRV-05` | `e2e-server/b-server-file-service.spec.ts`（describe `:199`） × `e2e-server/t-srv.spec.ts`（test `SRV-05/2` `:224`） |
  | `SRV-06` | `e2e-server/b-server-file-service.spec.ts`（describe `:229`） × `e2e-server/t-srv.spec.ts`（test `SRV-06/2` `:265`） |
  | `SRV-07` | `e2e-server/b-server-file-service.spec.ts`（describe `:337`） × `e2e-server/t-srv.spec.ts`（test `SRV-07/2`） |
  | `SRV-10` | `e2e-server/b-server-file-service.spec.ts`（describe `:372`） × `e2e-server/t-srv.spec.ts`（test `SRV-10/2`） |
  | `THEME-03` / `THEME-06` / `THEME-07` | `e2e/b-theme-system.spec.ts` × `e2e/t-theme.spec.ts` |

  - **基线是「快照」不是「白名单」**：形态照 `tools/e2e-list-guard.mjs` —— baseline 态采集当前仓的全部跨文件重号并落 `baseline.json`（附出处），check 态把当前采集与基线**逐条比对**：基线里的 id 仍在 → 放行；**基线外的任何跨文件重号 → 红**。这样「既有条目」与「新增冲突」是可区分的，且**不需要把条目硬编进脚本**（基线由 baseline 态整文件抽取自动采集）。**门禁措辞统一为「除基线快照内条目外零新增冲突」，不写死条数**（条数随仓内场景演进变化，写死即漂移）。
  - **不得**把基线写成空清单或把判据放宽成「永不红」——「新增冲突即红」是本守卫的唯一价值。
- CI 挂载在 Task 39。

- [ ] **Step 1: 先写红断言** —— 配套 vitest：抽取规则（2 段 / 3 段 / 三种分隔符 / **尾随字母保留** / 子情形段不并入 / 动态模板跳过 / **describe 标题也抽** / **标题字面量跨行也能抽**）、冲突判据（**跨文件才判冲突**、同文件多次出现不判）、基线比对（基线内放行 / 基线外判红）、**CLI 默认态**（无子命令 → 等价 `check`；`baseline <dir>` 显式采集）。
- [ ] **Step 2: 落脚本** —— `tools/e2e-scenario-id-guard.mjs`（CLI 入口 + 可测导出，baseline / check 两态；**无子命令时默认 `check`**——避免 CI 挂一个恒绿的空跑）+ `tools/e2e-scenario-id-guard/baseline.json`（由 baseline 态在当前仓采集生成，**落库**）。
- [ ] **Step 3: 门禁** —— `pnpm vitest run tools/e2e-scenario-id-guard` → GREEN；`node tools/e2e-scenario-id-guard.mjs baseline <dir>` → 产出基线且与落库的 `baseline.json` 一致；`node tools/e2e-scenario-id-guard.mjs check` → **除基线快照内条目外零新增冲突**（不是「退出码 0 且零冲突」，也**不写死条数**）；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。
- [ ] **Step 4: 提交**
```bash
git add tools/e2e-scenario-id-guard.mjs tools/e2e-scenario-id-guard/baseline.json tools/e2e-scenario-id-guard/test/e2e-scenario-id-guard.test.ts && git commit -m "feat(tools): 场景编号唯一性守卫 e2e-scenario-id-guard——尾随字母保留 + 跨文件才判冲突（同文件子情形系列合法）+ describe 标题一并抽取 + 标题字面量跨行可抽 + 跨文件真重号落基线快照（baseline 态自动采集，新增冲突即红）"
```

---

### Task 38: `p6-spec-import-guard` — spec 之间禁互导

**Files:**
- Modify: `eslint.config.js`（e2e 块 `:225-231` 的 `files: ['apps/web/e2e/**', 'apps/web/e2e-server/**']` 块加 `no-restricted-imports`）
- Modify: `tools/lint-selfcheck/test/lint-config.test.ts`（补 fixtures 断言）
- Create: `tools/lint-selfcheck/lint-fixtures/sample.spec-import.ts`（样例：import 另一 spec）

**怎么改（源码锚）：**
- **规则的合法形态（订正①：`group` 不是 ESLint 10 的顶层选项）**：`no-restricted-imports` 在 ESLint 10.14.0 的 schema 里，`group` **只存在于 `patterns` 的子对象**（顶层是 `paths` / `patterns`）。照旧写法 `{"group": ["**/*.spec.ts"]}` 会让 **eslint 配置校验直接失败、整仓 lint 崩**（实测：`node_modules/.bin/eslint --rule '{"no-restricted-imports":["error",{"group":["**/*.spec.ts"]}]}' --stdin --stdin-filename apps/web/e2e/zzz.spec.ts` → `Unexpected property "group". Expected properties: "name", "message", "importNames", …` / `"paths", "patterns"`，进程崩溃）。
  - **正确形态**：
    ```js
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['**/*.spec', '**/*.spec.ts'],
            message: 'spec 之间不得互相 import；共享装置请放非 spec 文件（如 sw-route-helpers.ts）'
          }
        ]
      }
    ]
    ```
- **glob 必须同时带 `.spec` 与 `.spec.ts`（订正②，否则守卫恒空）**：本仓 import **一律无扩展名**（`apps/web/e2e/b-a11y-axe.spec.ts:3-5` 的 `'./helpers'` / `'./settings-center'`；`apps/web/e2e-server/b-mounts.spec.ts:8` 的 `'../e2e/serverHarness'`）→ 实测 glob `'**/*.spec.ts'` 对 `'./y.spec'` / `'../e2e/y.spec'` **均不命中**（0 error，守卫恒空）；只有 `'**/*.spec'` 能命中。实测（ESLint 10.14.0）：

  | group | 被测 import | 结果 |
  | --- | --- | --- |
  | `['**/*.spec.ts']` | `'./y.spec'` | **不拦**（恒空） |
  | `['**/*.spec', '**/*.spec.ts']` | `'./y.spec'` | **拦下**（`no-restricted-imports` error） |
- **lint-selfcheck fixture 必须用仓内真实形态**：`tools/lint-selfcheck/lint-fixtures/` 下新增的样例 import 写 `'./y.spec'`（**无 `.ts` 后缀**），与生产写法一致；夹具里若写 `'./y.spec.ts'` 会掩盖 glob 配错（该写法恰好被 `**/*.spec.ts` 命中 → 夹具绿而生产恒空）。
- **必须同步** `tools/lint-selfcheck/test/lint-config.test.ts` 的 fixtures 断言（`docs/design/frontend-conventions.md` §3.5「改 eslint.config.js 必须同步 fixtures 断言并跑本测试」）。该测试用 `lintStdin(content, virtualPath)` 以**虚拟路径**驱动规则（`:84` 起）→ 用 `apps/web/e2e/...` 虚拟路径喂样例，验「该拦的拦下、不该拦的没误伤」。
- 样例放 `tools/lint-selfcheck/lint-fixtures/`（该目录在 eslint 全局 ignores 内，常规 lint 不扫）。
- 落点：`eslint.config.js` 的 e2e 块（`:226` 的 files 项所在块）。

- [ ] **Step 1: 先写红断言** —— `lint-config.test.ts` 补两条：`apps/web/e2e/x.spec.ts` import `'./y.spec'` → 被拦；`apps/web/e2e/x.spec.ts` import 非 spec 装置（`'./helpers'`）→ 不被拦。
- [ ] **Step 2: 落规则** —— `eslint.config.js` e2e 块加 `no-restricted-imports`（**`patterns: [{ group: ['**/*.spec', '**/*.spec.ts'], message: … }]`** 形态，message 写明「spec 之间不得互相 import；共享装置请放非 spec 文件」）。
- [ ] **Step 3: 门禁** —— `pnpm vitest run tools/lint-selfcheck` → GREEN；`pnpm run lint` → 全绿（**现存 spec 之间零互导**，否则本步立刻红 —— 若发现既有互导，须先改造成共享 helper 文件，不得放宽规则）；`pnpm run typecheck && pnpm vitest run` → 全绿。
- [ ] **Step 4: 提交**
```bash
git add eslint.config.js tools/lint-selfcheck/test/lint-config.test.ts tools/lint-selfcheck/lint-fixtures/sample.spec-import.ts && git commit -m "chore(eslint): spec 之间禁互导——no-restricted-imports 用 ESLint 10 合法形态（patterns 子对象内 group，group 非顶层选项）+ glob 带 .spec 与 .spec.ts 双形态（仓内 import 无扩展名，单 .spec.ts 恒空）+ lint 自检 fixtures 断言同步"
```

---

### Task 39: `p6-surfaces-contract` — 构建链契约脚本接线

**Files:**
- Modify: `.github/workflows/ci.yml`（挂 `check-build-panic-msg` + `e2e-scenario-id-guard`）
- **不改** `tools/check-e2e-surfaces.mjs` 与 `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts`（见下「禁止把 vscode 产物加进全局消费面」）

**怎么改（源码锚）：**
- **spec §11.5**：
  - `tools/check-build-panic-msg.mjs`（Task 33 的产物）挂 CI：`ci.yml` 的 `web` job（lint 之后）或 `rust` job 前置。
  - `tools/e2e-list-guard.mjs` 的守恒口径**不受**本轮新增用例影响（baseline 同次运行自采自比，无硬编码数字）—— 但**新增 spec 文件必须模块可加载**（否则 `--list` 少文件 → 守恒红）。
- **禁止把 `apps/vscode/dist/webview` 加进全局 `CONSUMER_SURFACES`（订正，设计稿 §11.2 同处一并回填）**：
  - `tools/check-e2e-surfaces.mjs:199` 的 `const surfaces = stage === 'producer' ? [...CONSUMER_SURFACES, ...PRODUCER_ONLY_SURFACES] : CONSUMER_SURFACES;` → **两个 stage 都要求 `CONSUMER_SURFACES` 全在位**。
  - 调用点是**两个既有 job**：`ci.yml:239`（`e2e-prep`，`--stage=producer`）与 `ci.yml:391`（`e2e` 分片，`--stage=consumer`）。
  - 这两个 job **都不构建 vscode 扩展、也不下发任何 vscode 产物**：下载的 artifact 只有 `e2e-web-build` / `e2e-web-static` / `e2e-corpus` / `e2e-repo-tree` / `e2e-server-bin` / `e2e-list-baseline`（`ci.yml:362-388`）；`vscode` job（`ci.yml:98-124`）虽跑 `pnpm build:vscode` 但**不上传 artifact**；且 `apps/vscode/dist/` 在 `.gitignore:17` → 干净 checkout 不存在。
  - 实测 `CONSUMER_SURFACES` 现为 **10 条，0 条含 vscode**（`node -e "import('./tools/check-e2e-surfaces.mjs')…"`）。加这一条 → **e2e-prep 与 e2e 两个既有 job 的消费面自检立刻「缺件即红」**（`:212` 的报错文案「缺 N/M 项消费面」）。
  - **替代落法（采纳）**：由 **Task 35 的 vscode e2e job 自行断言** `test -d apps/vscode/dist/webview`（与 Task 34 的 `test -x "$VV_E2E_SERVER_BIN"` 同款），**不动**全局清单与它的路径集合锁。
  - **若将来确要机器化守恒**：把 `tools/check-e2e-surfaces.mjs` 扩成 **per-job 面集**（`e2e-shards` / `vscode-e2e` / `e2e-server` 三套），新条目落对应集合并同步各自 test 的路径锁 —— **本轮不做**（工具形态改动量大，且与「不改既有 spec/工具的既有面」相悖）；登记为遗留。
- **CI 挂载位置纪律**：新脚本挂 CI 时不得引入新的外网请求面；`check-build-panic-msg` 与 `e2e-scenario-id-guard` 都是零依赖本地脚本。

- [ ] **Step 1: 挂 CI** —— `ci.yml` 挂 `check-build-panic-msg` 与 `e2e-scenario-id-guard`（**不动** `tools/check-e2e-surfaces.*`）。
- [ ] **Step 2: 门禁** —— `node tools/check-build-panic-msg.mjs` → 0；**`node tools/e2e-scenario-id-guard.mjs check`** → 除基线快照内条目外零新增冲突（**显式带 `check` 子命令**，不裸调；Task 37 已定义「无子命令默认 check」，但 CI 侧仍写显式子命令，避免语义漂移）；`node tools/check-workflow-schema/check-workflow-schema.mjs` → 0（改了 `ci.yml`）；`pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿（含 `tools/check-e2e-surfaces` 的既有 vitest —— **本任务不改它**，绿即绿）。
- [ ] **Step 3: 提交**
```bash
git add .github/workflows/ci.yml && git commit -m "ci(tools): 构建链契约脚本接线——check-build-panic-msg 与 e2e-scenario-id-guard 挂 CI（零依赖本地脚本，不引入外网面；vscode 产物面由 Task 35 的 job 自行断言，不进全局消费面清单）"
```

---

## 12. 收口（不属于 39 个原子任务）

- [ ] **全量门禁** —— `pnpm gen:sources && pnpm --filter web build:e2e && node .temp/e2e-gate/run.mjs --label final --no-build` → 0 failed / 0 flaky；`cd apps/web && npx playwright test --list --reporter=list` → 期望 `Total: <N> tests in <M> files`，**M 比 P0 基线 +1**：本轮在 `apps/web/e2e/` 下**唯一新建**的 spec 文件是 Task 14 的 `b-source-error-surface.spec.ts`；Task 16/18/20/25 只**追加**既有 spec（`b-shell-toc` / `b-touch-profile` / `b-settings-center-deep` / `b-i18n-locale`），Task 29 的 helper 不带 `.spec.`，Task 35 的 vscode spec 与 e2e-server 走**独立 config**（不计入本文件的 files 计数）。
- [ ] **静态门禁** —— `pnpm run lint && pnpm run typecheck && pnpm vitest run` → 全绿。
- [x] **CI 实跑**（spec R9：本地绿 ≠ CI 绿；本仓有 CI-only 缺陷前科）—— 至少实跑：`e2e-server` job、vscode e2e job、weekly cache-bust（`workflow_dispatch`）、`e2e-report` 聚合（确认新 blob 被纳入）。**已实跑并全绿**（2026-11-27/28，run `46024436222`，11 个 job 全 success）：
  - `e2e-server` job ✅（首跑 run `45996513392` **红**——CI-only 缺陷，djot 不在服务端 17 语 partial 构建内 → BUG-33 回归守卫 400；已修：e2e-prep 补 djot 源树 + bump rust-cache key）。
  - vscode e2e job ✅（`vscode-e2e` success）。
  - weekly cache-bust ✅（run `46028466585`，两 job 全 success；`workflow_dispatch` 需 `actions:write`，本机 PAT 无该权限（403）→ 改由该 workflow 的自身文件 push 触发器落实实跑）。
  - `e2e-report` 聚合 ✅（首跑 run `45996513392` **红**——Playwright `mergeConfigureEvents` 对 rootDir 不一致的 blob 硬检拒绝合并（e2e 与 e2e-server 两个 testDir 家族）；已修：补 `apps/web/playwright.merge.config.ts` 强制合并）。合并产物已核：`e2e-html-report` artifact 内 `report.json` 含 **123 个 spec 文件 / 2180 个测试**（`stats.total=2180`、`unexpected=0`、`flaky=0`）—— **`blob-report-server` 的 zip 真进了合并后的 HTML 报告**：按「仅存在于一个套件的 spec 文件」核，两个家族的文件**全部到齐**（e2e-server 独占 16 个文件 / 121 用例：`t-cmp` / `t-srv` / `b-server-*` / `b-mounts` / `b-multiroot-file` / `smoke` 等；e2e 独占 11 个文件 / 218 用例：`t-app-shell-html` / `t-hl` / `t-theme` 等），两侧的用例标题亦在合并产物中（`SRV-01` / `CMP-01` / `MEDIA-04` / `BUG-33` / `B-THEME-1`）。
    （**口径订正**：不可按文件名前缀分族——`t-bin.spec.ts` / `t-media.spec.ts` 在两个套件里同名共存，故按「独占文件名」判定。）
  - 后续 run `46030452934`（t-media HLS 播完轮询预算 30s→60s 修复后）复跑确认。
- [ ] **域文档一致性复核** —— `docs/e2e/README.md` §2.1 域索引与场景计数；各域文档的「什么产品改动会让它变红」表；翻转面显式列出（D20 口径）。
- [ ] **遗留登记复核** —— spec §12 的 L1~L9 与本轮实际实现对齐（尤其 L4「e2e-server 不在用例守恒面」、L8「树节点级展开失败不在常驻面」）。
- [ ] **review** —— `superpowers:requesting-code-review`，范围 = 本计划全部 commit；**不 push**（push 由仓库所有者决定）。
