# e2e 补强批收官：缺陷修复 + 缺口补齐设计（2026-11-20）

> 本文是「修复已定位产品缺陷 + 补齐四组延后缺口」的设计产物，不含实现代码。
> 输入：`/tmp/vviewer-e2e-handoff-2026-11-20.md`（移交文档，8 条缺陷 + 15 条待拍板 + 4 组缺口）。
> 基线：仓库 `/share/rw/repo/server/vviewer`，branch `main`，HEAD `022ff6c`（**未 push**），工作树净空。
> 所有源码锚在本轮用 `grep -n` / `sed -n` 逐处核对过，并经两轮独立复核（复核发现见 §3.4）；行号以核对结果为准。

---

## 1. 背景与范围

### 1.1 上一轮留下了什么

补强批（`022ff6c`）把 e2e 从 1774 拉到 2032 用例（101→109 文件），落地 8 个新域 + 8 份域文档。但它同时挖出两类东西：

- **8 条已定位的产品缺陷**（D-1 ~ D-8）：e2e 顺带发现的真实产品问题。上一轮按「钉现状 + 登记」处理，相关用例断言的是**当前行为**，不是期望行为。
- **4 组延后的真实缺口**（组一 ~ 组四）：因为「八域上限 + 不改既有 spec 文件」的硬约定而没做完的覆盖面。

移交文档 §4 列了 15 条核心决策（每条都是「钉现状 vs 改产品」的二选一）与 13 条派生决策。

### 1.2 本轮要做什么

**范围 = 8 条缺陷全部修复 + 四组缺口全部补齐。** 与上一轮的差别在于：这一轮把「钉现状」翻成「修产品 + 翻断言」。

工作量分布（勘察后的实际面）：

| 面 | 性质 | 触及面 |
|---|---|---|
| 8 条缺陷 | 产品语义变更 | 5 个包 + apps/web 的 store / UI / 构建配置 + 既有 e2e 断言 |
| 决策 b 常驻错误面 | 新 UI 交互件 | 新状态域 + 新组件 + 两处宿主 + 语义登记 + axe 新扫描态 |
| 组一 10 条 | 新 e2e + 2 处产品小改 + 包内文案 i18n 化 | 5 个既有 spec 文件 + 5 个包 |
| 组二 3 条 | 新 e2e + 1 处产品小改 | 3 个既有 spec 文件 |
| 组三 4 条 | 新 e2e + 产物层断言 + 2 个 CI 契约脚本 | sw 产物 + 打包链 |
| 组四 5 项 | 工程 / CI 接线 | 4 个 workflow + 2 个 tools + 1 个新 package 的 e2e 装置 |

### 1.3 为什么不拆成多轮

四组缺口与 8 条缺陷共享三样东西：① 同一个 `docs/e2e/*` 域文档体系与编号体系；② 同一套 e2e 门禁执行器（17 分钟一轮，串行独占 4173 端口）；③ **缺陷与缺口的断言耦合** —— 修 D-7（S3 截断抛错）要翻 `b-mounts-direct-stores.spec.ts` 的 MMX-08；组一的 I18N-08 要动 `b-i18n-locale.spec.ts` 并同时改 5 个包的文案；D-5 要翻 `b-shell-zen-breakpoints.spec.ts`。这些文件在两轮里都会被碰到，拆轮只会制造两次冲突。

真正压倒性的是**门禁的墙钟成本**：全量 e2e 一轮 17 分钟，拆成两轮就是 34 分钟的纯等待，而门禁必须串行（4173 端口 + 构建目录独占）。

**结论**：一轮做完，按 §4 的六个阶段串行推进，每阶段独立门禁 + 独立提交。

---

## 2. 目标 / 非目标 / 反目标

### 2.1 目标

1. **8 条缺陷全部修掉**，且每个修复都有「先红的断言」与「翻后的现状锚」双向锚定。
2. **红线 I「绝不静默截断」有常驻承载**：截断/失败不再只靠状态栏 4s 一次性提示。
3. **四组缺口全部落地**：组一 10 条、组二 3 条、组三 4 条、组四 5 项。
4. **e2e 规模与守恒口径同步更新**：新用例进 `tools/e2e-list-guard.mjs` 的守恒面；域文档、`docs/e2e/README.md` 索引、场景编号体系一致。
5. **两道新机器守卫**：场景编号唯一性、spec 之间不得互相 import（后者此前是纯文档约定）。

### 2.2 非目标

- 不改 core 的错误抛错形态（不引入结构化错误码到树层）。现状是「抛出时刻拍平成字符串」，本轮沿用；把结构保留下来是独立设计（遗留 L6）。
- 不做真网 e2e（移交决策 f1：与「默认零外网」硬约定冲突，匿名 60 req/h 限速会把 CI 变不稳定源）。
- 不给 e2e 构建注入 `VV_GRAMMAR_PACK_COUNT`（移交决策 g1：unpkg/cn 档在 e2e 构建里恒单基，多基合并语义由 GRF-11 的 custom 多基覆盖）。
- 不重编号既有 `GIT-` 双域冲突（移交决策 a1：重编号与「不改既有 spec」硬约定冲突，收益低于回归风险）。改用机器守卫防复发。
- 不动 GitLab 凭据匹配面与身份面的口径分裂（移交决策 d1：改匹配面会改记录面 `credentialKey` 值形态，需迁移既有记录，属产品口径变更，需单独设计；遗留 L5）。
- 不做桌面壳 / Rust worker 的 e2e（WebKitGTK/WKWebView/WebView2 无法被 playwright 驱动；维持 Rust 单测 + 人工冒烟清单）。
- 不给 `packages/**` 加 CJK lint（遗留 L2，见 §12）。
- **不把树节点级展开失败纳入常驻面**（本轮只做源级；见 M17 与遗留 L8）。

### 2.3 反目标（做到即失败）

- **不得为了让 e2e 变绿而弱化产品语义**：任何「改产品导致既有断言翻红」的处理方式是**翻断言**，不是回退产品。
- **不得把缺陷修复写成「现状锚的另一种写法」**：D-1 ~ D-8 每一条修完后，对应用例的断言方向必须从「现状」改成「期望」，并在域文档里标注翻转面。
- **不得引入恒空 / 恒真断言**：新用例的每个断言都必须有明确的翻红路径（与上一轮「断言有效性复核」阶段同一纪律）。
- **不得让新增 CI job 依赖外网**：weekly cache-bust 与 e2e-server job 都不许引入新的外网请求面（grammar 构建除外，它本来就拉上游）。
- **不得让 CI job 依赖未下载的 artifact**：每个新 job 的下载清单必须与它实际消费的产物面**逐条对齐**（复核发现过 e2e-report 的聚合门与 consumer 检查两处会导致 job 直接红，见 §3.4 E13/E14）。

---

## 3. 决策记录

### 3.1 用户已拍板（8 条）

| # | 议题 | 裁决 |
|---|---|---|
| 1 | D-4 CSS 字体通道失败不可见 | **补可见面，不阻塞添加**：添加仍成功，但记录上落「载入状态」，管理列表行有可见状态徽标 |
| 2 | D-7 S3 截断两形态不一致 | **无续传 token 也抛明确错误**：与「页数超 1000」形态统一，彻底坐实红线 I |
| 3 | D-5 zen 非 toggleZen 退出路径 | **收口到统一退出通道**：toast 回收与移动端 history 守卫消费一并处理 |
| 4 | 组一撞「不得改既有 spec 文件」硬约定 | **破例续进既有 spec 文件**：域完整性优先，不产生域分裂 |
| 5 | TP-08/09 触控目标升档范围 | **只扩 `.vv-colhandle`**：`.vv-tabbar-arrow` 维持 24×24（放大有溢出/盖行风险） |
| 6 | SC-20/21 设置中心组序守恒 | **加 `data-gid`**：e2e 断言稳定 id 序列，SC-01 的手写中文数组同步升级 |
| 7 | I18N-08 en locale 错误卡的中文 | **包内中文提 i18n**：改成「包内英文缺省 + 注入缝」，apps/web 与 apps/vscode 两侧都注入各自目录值 |
| 8 | 决策 b 截断/失败的承载面 | **做常驻错误面**：树源行徽标 / 挂载行状态列 / 可复制详情 |

### 3.2 本文的裁决（作者判断，可推翻）

以下 19 条是我在勘察与复核后做的判断。**每条都标了依据**，推翻任意一条只需回复该条编号。

| # | 议题 | 裁决 | 依据 |
|---|---|---|---|
| M1 | I18N-08「包内中文」的边界 | **只收错误卡族**：会出现在 `.vv-error-card` 里的包内中文（标题 / detail / meta / 动作按钮）。**不含**渲染器 `label` 族、hex/jsonl/pdf/office/media 的内部 UI 族、core remote/compute 的错误 message 族 | 勘察发现包内中文共 150+ 处、跨 12 个包，全量提 i18n 是一整个季度的工程量；而错误卡是「chrome 容器」里明确的一块，且是本轮 I18N-08 断言的目标面。其余族登记为遗留 L1。**2026-11-21 回填**：本裁决写作时「不含渲染器 `label` 族」成立（当时该族仍是包内中文字面量）；该族其后在 **apps/web 装配层键化**（内置 9 个渲染器 id → `viewer.renderer.*` 目录键，`apps/web/src/lib/rendererLabels.ts` + `apps/web/src/lib/viewer.ts` 的 `registry.install` 包装点，commit 42a50e7）——包内中文字面量**保留为包独立消费的缺省**（依赖方向不反转），app 侧显示值经目录键派生。故 L1 登记随之回填（见 §12 L1），M1 的原始范围裁决未被推翻、仅补记实现订正 |
| M2 | D-6 的修法 | **在 `bucketBase()` 内抛明确错误**，新增注入缝 `setS3VirtualHostIpText`。**不做** path-style 自动回落 | 自动回落会静默改变用户显式选择的寻址语义；且 `bucketBase` 是 vhost URL 的唯一构造入口，在那里抛错直接绕开 `rawFetch` 的「TypeError → CORS 误特征化」 |
| M3 | D-2 的修法 | `resolveCdnPackVersions(profile, count, force = false)`；`force=true` 时跳过 `readCache`、成功则**覆盖写**该 profile 分段、失败则**删除该 profile 分段** | `writeCache` 现有形态就是「读全量 → 改一个分段 → 写回」，天然分段覆盖，无需新写函数；失败时清段是为了避免「UI 显示解析失败、下次切档回来却命中旧缓存显示旧版本」的状态不一致。缓存值 shape **不动**（两处 `toEqual` 深等值断言会红） |
| M4 | D-3 的修法 | **只订正 `highlightClient.ts` 的失真注释**，保留 `normalizeSettings` 的归位防线；CDPX-11 断言不动 | 归位是既有防注入防线；改链路会削弱它。缺陷实质就是「注释与实现不符」 |
| M5 | 常驻错误面的载体 | 新建 `apps/web/src/lib/sourceErrors.svelte.ts` 状态域 + **树源行徽标** + **源行子元素内的详情块**（不做新浮层、不入 OVERLAY_SELECTOR）；挂载行状态列承载**持久化的探测结果** | 树源加载失败只有 `FileTree.svelte:42-49` 一个触发点；无 per-source tree state store，必须新建载体。详情块做成源行**子元素**而非兄弟：`FileTree.svelte:78` 的 `role="treeitem"` 下挂无 role 的 div 不破坏 `aria-required-children`（当前形态已零违规），且**不打断** `.vv-tree-src + .vv-tree-group` 的相邻关系（既有 e2e 锚 `t-workspace.spec.ts:294/304`） |
| M6 | D-7 / D-6 需要的 S3 新缝 | `setS3TruncatedText`（无续传 token 截断）+ `setS3PaginationLimitText`（页数超限）+ `setS3VirtualHostIpText`（IP 型 endpoint），三条都走「包内英文缺省 + setter 缝 + apps/web 注入目录值」 | `directS3.ts:659` 的分页超限是**唯一**未缝化的目标类错误（其余截断/形态异常族已有 23 条缝）。缝形态照 `directS3.ts` 现有 7 条同款 |
| M7 | DIA-CHAIN-01 的编号归属 | **`DM-13 (DIA-CHAIN-01)` 双号**，落 `b-md-diagrams-deep.spec.ts` | DIA 族（文件渲染器）注册表去掉了 math，`.math` 文件进不了图表渲染器 → 无文件域载体；双号写法有仓库先例（`DM-11 (DSV-07a)` / `DM-12 (DSV-07b)`） |
| M8 | MDL-05 的期望口径 | 钉**构造性形态**：resolver 与 opener 双侧都恒绑 `source.store` → 跨 store 同名路径不接管、仍落 missing 提示 | 勘察确认 `viewer.ts:302` / `:306-312` 双侧恒取 `source.store`；`RelativeLinkTarget.storeId` 是**装饰字段**（opener 完全不读），这点必须写进用例注释，否则后来者会误以为它有约束力 |
| M9 | ENG-RM-02 的装置 | 扩 `b-render-engine-degrade.spec.ts` 的 mini 假服务器，需**两套装置**：文件读通道的 `Range: bytes=` → 206 切片（喂窗口块读）+ compute 通道的 POST body `range:{startLine,lineCount}` → 响应 `baseLine` | 移交文档写「Range 206」是口径混淆：206 只在文件读通道；compute/highlight 是 POST body range，恒 200，区间基准靠响应体 `baseLine` 表达。只做 206 会恰好漏测 `renderCodeWindowed.ts:475` 的回落分支（baseLine 错 → 落 hljs 的唯一入口） |
| M10 | PKG-02 的落地形态 | 文本门禁脚本 `tools/check-build-panic-msg.mjs`（仿 `tools/check-workflow-schema/` 形态），断言 `server/core/build.rs` 恰 2 处 `panic!` 且每处含 `pnpm gen:sources` + `gen-sources.mjs --refresh` 双指针 | `build.rs` 是构建脚本，panic 发生在编译期，**无法用 `#[should_panic]` 覆盖**（crate 根本编译不出来）。文本门禁是本仓既有形态（`check-workflow-schema.mjs` 先例），零 Rust 改动、秒级 |
| M11 | PKG-01 的守门位置 | 真实全量拆包体积门禁挂 `grammar.yml` 的全量 job（全量 wasm 在位处）+ release 链前置；本地加**条件跳过**的 vitest（清单条目数 < 100 时 skip） | 本地 lite 集只有 34 个 wasm，全量 301 个需 ~2h 自建，本地跑不合适；`grammar.yml` 是唯一有全量 wasm 在位的 job |
| M12 | e2e-server 接 CI 的二进制口径 | 改 `playwright.server.config.ts` 与 `fixtures.mjs`（以及第三处 `b-media-office-viewer.spec.ts`）读 `VV_E2E_SERVER_BIN` 环境变量（缺省仍指 release），CI 设成**已下发的 debug 二进制** | CI 现有 `e2e-prep` 已经构建并下发 `server/target/debug/vviewer`（`ci.yml:224` + artifact `:306-311`），复用它**零新增构建成本**；新增 release 构建会让 e2e-prep 多花数分钟并多传一个 275MB artifact |
| M13 | VSCode webview e2e 的覆盖面 | **只覆盖 webview 侧**（`main.ts` 的启动/握手/渲染编排链），不覆盖宿主侧（`editorProvider.ts` / `webviewPanel.ts` 需真 VSCode API） | 宿主侧 616 行 `webviewPanel.ts` 的 vscode-free 纯函数已被现有 19 个 vitest 覆盖；webview 侧 `main.ts` **零覆盖**（19 个 vitest 里没有 `main.test.ts`），增量价值在这 |
| M14 | weekly cache-bust 的形态 | 独立 workflow `.github/workflows/weekly-cache-bust.yml` + `setup-grammars` action 加 `cache-bust` input | 不能挂 `ci.yml` 的 `schedule`：`ci.yml:17-19` 的 `concurrency.group` 用 `${{ workflow }}-${{ ref }}`，schedule 下 `ref` 是默认分支 → 与 PR 触发**共用 group 会互杀**。且 `setup-grammars` 的 cache key 硬编码在 action 内（`action.yml:57`），外部无法绕过 → 必须给 action 加 input |
| M15 | 两道新机器守卫 | ① `tools/e2e-scenario-id-guard.mjs`：全仓 spec 扫描用例标题的 id 段，断言场景 id 全局唯一（**既有 GIT-01..06 双域冲突登记为基线豁免**，新增冲突即红）；② eslint `no-restricted-imports`（`group: ['**/*.spec.ts']`）覆盖 `apps/web/e2e/**` 与 `apps/web/e2e-server/**` | 决策 a4「补编号唯一性自动守卫」是低成本防复发项；「spec 之间不得互相 import」此前是**零机器守卫**的纯文档约定（散落在 5 处域文档），本轮要抽 `sw-route-helpers.ts` 共享 helper，正需要机器化这条边界。id 语法见 §11.4 |
| M16 | D-1 的 fail-fast 严格度 | **web 与 vscode 两侧都对「占位空集」fail-fast**（vscode 侧现状是「文件缺失 fail-fast + 空集只 warn」，本轮把空集检查升为 fail） | 空集才是 BND-09 恒红的实际触发条件（占位文件在库，文件永远「在」）；两侧口径不一致会让同一缺陷在 vscode 侧继续潜伏 |
| **M17** | **树节点级展开失败是否纳入常驻面** | **本轮只做源级**（徽标在 `.vv-tree-src` 行）。节点级失败（`TreeNodeRow.svelte:62`）**登记为遗留 L8** | 节点级失败当前是「notice + 节点回滚折叠」，不涉及「清单是半份的」这个红线事实；纳入会显著扩大 §7 的实现面（TreeNodeRow 的 DOM 结构 + 徽标 + 详情 + 独立 axe 态）。见 §7.2 的两触发点说明 |
| **M18** | **常驻详情块的布局** | `.vv-tree-src` 加 `flex-wrap: wrap`，详情块 `flex: 0 0 100%` + `align-self: flex-start` | `.vv-tree-src` 是 `display:flex; align-items:center` **无 wrap**（`FileTree.svelte:109-119`）→ 块级详情 div 作为 flex item 会被压在同一行内，「行内展开」的视觉判据不成立 |
| **M19** | **SWR-ROUTE-11/12 的命题重定义** | 改成**「同源命中 / 跨域不命中」对照**：同源 `/grammars/*.wasm` → 命中 `vv-grammars-` 族；**跨域 CDN 档的 wasm URL → 不命中任何 SW 路由**（不入缓存） | workbox 的 `RegExpRoute.match()` 要求正则对 `url.href` 的匹配 **index === 0**（`b-sw-runtime-cache.spec.ts:413-424` 的 helper 已忠实镜像该语义）→ 路径型规则 `/\/grammars\/.*\.wasm$/` 对 `https://unpkg.com/.../grammars/bash.wasm` 匹配位置非 0 → **不入 SW 缓存**。原设计若按「四档 base 各拼一条 wasm URL 断言命中 `vv-grammars-`」写，断言会恒为空 |

### 3.3 移交文档的出入（勘察 + 复核发现的记录订正）

| # | 移交文档 / 本文初稿的表述 | 实测 | 处理 |
|---|---|---|---|
| E1 | §2 开头写「这 6 条」 | 实际列了 8 条（D-1 ~ D-8） | 笔误，以 §2 表格为准 |
| E2 | D-1 对照侧「`apps/vscode/build.mjs:200-209` 已有 fail-fast」 | vscode 侧**只对文件缺失 fail-fast**，对占位空集只 `console.warn`（构建照过；判据 `includes('GENERATED_EXTENSIONS: readonly string[] = []')` 在 `build.mjs:206`，warn 在 `:207-210`）；真正的 fail-fast 在 `apps/vscode/scripts/gen-manifest.mjs:50-58` | 见 M16：两侧都升为 fail |
| E3 | D-4「`FontsSection.svelte:166-167` 的失败分支对 css 源不可达」 | 措辞偏强：catch 分支对 css 源**并非绝对不可达**（逗号 / 重名 / URL 解析 / 非 https 四项门禁都会抛）；真正缺的是**网络层失败（403/404）的可观测面** | 缺陷实质成立，表述收窄；修法不变 |
| E4 | D-5「`onSettingsChanged` 回调内无相关调用」 | `:896` **有**一行 zen 相关调用（只复位 `zenSide`） | 表述订正，根因不变 |
| E5 | D-6「fetch 入口即抛 TypeError」 | TypeError 不会裸露 —— `directS3.ts:563-565` 把它转成 CORS 泛化文案 | 用户看到的是跨域/网络错误；修法（提前抛）正是为了绕开这层误特征化 |
| E6 | ENG-RM-02「server 回 Range 206 切片」 | 206 只在文件读通道；compute/highlight 是 POST body `range:{startLine,lineCount}` + 响应体 `baseLine` | 见 M9 |
| E7 | DIA-CHAIN-01「直落错误卡」 | md 围栏域 math 终态只有 `md-diagram-error` 类 + 源码原文，**无失败原因文案**，CSS（`markdown.css:71`）渲染成灰字等宽块，观感近似源码块 | 修法见 §9.3：补失败原因文案 + 错误卡视觉，对齐文件域的 `showSourceFallback(reasonText(e))` 形态 |
| E8 | 组四 VSCode webview 产物是 `main.js` | 实际在 `apps/vscode/dist/webview/main.js`（ESM + ~120 个 chunk），宿主 bundle 是 `dist/extension.js` | 路径订正 |
| **E9** | 本文初稿 §7.2「树加载失败只有一个触发点」 | **两个**：`FileTree.svelte:42-49`（源根 `listChildren('')`）与 `TreeNodeRow.svelte:56-63`（节点展开，键 `tree.node.loadFailed`） | 见 M17：本轮只做源级，节点级登记 L8 |
| **E10** | 本文初稿 §10.2「四档 base 各拼一条 wasm URL，断言命中 `vv-grammars-` 族」 | workbox RegExpRoute 要求匹配 index === 0 → **跨域 CDN 档的 wasm 根本不入 SW 缓存** | 见 M19：改成同源命中 / 跨域不命中的对照 |
| **E11** | 本文初稿 §8.4「切 en → 遍历 14 组 → 读 `.vv-sc-section`」 | 设置中心组名是**挂载期取值**（`SettingsCenter.svelte:60-82` 注释自陈「会话中切语言组名不就地重渲」）→ 切 locale 后**必须关闭并重开面板**（或 reload）组名才翻英 | I18N-06 与 SC-20 的步骤补「切 en 后重开面板」 |
| **E12** | 本文初稿 §7.3.7「当前 9 态」 | `b-a11y-axe.spec.ts` 实为 **11 态**（A11Y-01..11），且 A11Y-02/03 已 `openDirText` + 开文件 → **树已在扫描面内** | 结论不变（仍需新增「树 + 展开详情」态），数字与表述订正 |
| **E13** | 本文初稿 §11.1「blob 上传 → `e2e-report` 的 `pattern: blob-report-*` 自动纳入，零改动」 | **不会自动纳入**：`e2e-report` 的 `needs: [e2e]`（`ci.yml:441`）+ `if: ${{ !cancelled() && needs.e2e.result != 'skipped' }}`（`:442`）→ 新 job 不在 needs 里，blob 永不被下载；且 `playwright.server.config.ts` **无 `reporter` 键** → `PLAYWRIGHT_BLOB_OUTPUT_DIR` 环境变量单独不产出 blob | 两处都要改，见 §11.1 |
| **E14** | 本文初稿 §11.1「新 job 跑 `check-e2e-surfaces.mjs --stage=consumer`」 | 该检查要求全部 10 个 `CONSUMER_SURFACES` 在位，含 `apps/web/.svelte-kit/output/**`（artifact `e2e-web-build`）与 `apps/web/e2e/fixtures/corpus/manifest.json`（artifact `e2e-corpus`），二者都不在 e2e-server 的消费面（e2e-server 的 18 个 spec 只 import node 内建模块与 `../e2e/tabbar-menu`） | 该 job **不跑** consumer 检查，改为只断言所用二进制在位；见 §11.1 |
| **E15** | 本文初稿 §8.2「`.vv-colhandle` 仅 `@media (min-width: 901px)` 可见」 | **初稿的 901px 是对的**——`.vv-colhandle` 的 `display:block` 落在 `@media (min-width: 901px)` 块内（`app.css:371-381`，规则在 `:376-377`）；`@media (min-width: 601px)` 块（`app.css:350-370`）只含 `.vv-strip` / `.vv-collapse-btn`，601–900px 块（`:382-384`）只重开右侧条 | 断点门 = **901px**（本表初稿据「`:376-380` 在 601px 块内」订正为 601px 系二次误记——`:376-380` 实为 901px 块内的相对行号；已按 2026-11-20 实施计划 r2 订正第 6 条回填）；结论不变（chromium 1280 可见 / mobile 375 不可见） |
| **E16** | 本文初稿 §12 L1 列了 `av.ts:387`「无法播放此媒体」 | 唯一出现处是 `av.ts:426`；`image.ts` 的解码失败字面量出现**两次**（`:297` throw + `:354` `showErrorCard`），后者是前者抛出的 message 原样上屏 → 漏改任一处，I18N-08 的「错误卡无 CJK」断言必红 | 错误卡 i18n 表补 `:297`（见 §8.4） |
| **E17** | 本文初稿 §6.5 单测处置表内两行自相矛盾（`appShellZenToast` 行写「断言 `leaveZen` 函数体含三行」，`appShellZenMobile` 行写 `applyZenExitEffects`） | 以草稿为准：三行在 **`applyZenExitEffects`** 内 | 处置表统一为 `applyZenExitEffects` |
| **E18** | 本文初稿 §13.1 把 `.temp/e2e-gate/run.mjs` 当作仓库内的门禁执行器 | `.temp/` 在 `.gitignore:2` → **该脚本不入库，干净克隆没有门禁执行器** | §13.1 补注：门禁执行器是本机工具；CI 走自己的 `playwright test` 路径 |

---

## 4. 分期与依赖

```
P0 基线 ──→ P1 缺陷修复 ──→ P2 常驻错误面 ──→ P3 组一壳层
                │                  │                │
                │                  │                └─→ P4 组二渲染管线
                │                  │                     │
                └──────────────────┴─────────────────────┴─→ P5 组三 SW/PKG
                                                            │
                                                            └─→ P6 组四平台侧
```

| 阶段 | 内容 | 外部依赖 | 门禁 |
|---|---|---|---|
| **P0** | push `022ff6c`；`pnpm gen:sources`；复跑全量门禁确认基线绿 | 需联网（grammar 源） | 全量 e2e（~17min） |
| **P1** | D-1 ~ D-8 全部修复 + 断言翻转 | 无 | lint + typecheck + vitest + 8 个定向域 |
| **P2** | 常驻错误面（语义登记 + 状态域 + 两处宿主 + axe 新扫描态） | 无 | lint + typecheck + vitest + 定向 e2e + **axe 零违规** |
| **P3** | 组一 10 条 + 2 处产品小改 + 错误卡族 i18n 化 | 无 | lint + typecheck + vitest + 5 个定向域 |
| **P4** | 组二 3 条（ENG-RM-02 / MDL-05 / DM-13） | 无 | 3 个定向域 |
| **P5** | 组三 4 条（sw 产物层 + PKG-01/02） | PKG-01 实测需全量 wasm（CI 侧） | 定向域 + `tools/*` vitest |
| **P6** | 组四 5 项（CI 接线 / vscode e2e / 守卫 / 契约脚本） | `cargo build`（已有 artifact）、grammar 全量（CI 侧） | 定向域 + **CI 实跑** |

**顺序理由**：

- P1 必须在 P2 之前 —— P2 的常驻面消费 P1 新建的 S3 三条注入缝（截断文案要能被常驻面拿到）。
- P2 必须在 P3 之前 —— P3 的 I18N-06/07/08 要扫「chrome 容器」，而 P2 会新增一个 chrome 容器（树源行徽标）。先定语义再扫。
- P3 在 P4 之前 —— 两者要改的 spec 文件不重叠（P3：`b-shell-toc` / `b-touch-profile` / `b-settings-center-deep` / `b-i18n-locale`；P4：`b-render-engine-degrade` / `b-markdown-links-media` / `b-md-diagrams-deep`）。P3 含包内文案改造（5 个包），风险面更大，放在前面便于早暴露。
- P5、P6 放最后 —— 都含外部依赖（2h grammar 构建 / CI 实跑），不适合卡在中间。

---

## 5. P0 基线

| 动作 | 命令 | 判据 |
|---|---|---|
| 推送上轮提交 | `git push`（origin 在 GitHub ⇒ 用 push 包装命令） | 远端 `main` = `022ff6c` |
| 生成物在位 | `pnpm gen:sources` | `packages/vviewer-core/src/registry/generated-extensions.ts` 的 `GENERATED_EXTENSIONS` **非空**；`server/grammars-manifest.json` 条目数 = 301 |
| 静态门禁 | `pnpm run lint && pnpm run typecheck` | 0 错 / 0E0W |
| 全量 e2e | `node .temp/e2e-gate/run.mjs --label baseline-p0 --no-build`（前置 `pnpm --filter web build:e2e`） | 0 failed / 0 flaky |

**P0 的关键前置**：`generated-extensions.ts` 在库是**占位空集**（`packages/vviewer-core/src/registry/generated-extensions.ts:18`），不跑 `gen:sources` 则 BND-09 恒红。这是 D-1 要修的根因。

**门禁纪律**（沿用上一轮）：门禁必须串行（4173 端口 + `apps/web/.svelte-kit/output` + `apps/web/build` 独占）；构建必须用 `build:e2e`（裸 `build` 会冲掉 CDN 注入，导致 GRF / CDPX 域假红）。

---

## 6. P1：八条缺陷修复

每条缺陷的处理四步固定：**① 先写会红的断言 → ② 改产品 → ③ 翻现状锚 → ④ 定向门禁绿**。

### 6.1 D-1 · web 构建缺「生成物在位」fail-fast

**根因**：`apps/web/vite.config.ts` 的 `copyTsQueries`（`:96-116`）只对 queries 树做 fail-fast（缺失即 throw），对 `packages/vviewer-core/src/registry/generated-extensions.ts` 的**占位空集零检查**。占位空集 → 构建静默通过 → 产物「无 generated 补空位」→ `b-ext-bindings.spec.ts:528` 的 BND-09 恒红，且报错只呈现为「ipynb 落 hex 兜底」，不指向真实原因。

**修法**：

1. `apps/web/vite.config.ts`：在既有 `copyTsQueries` 插件同族位置加一个检查 —— 读 `packages/vviewer-core/src/registry/generated-extensions.ts`，命中占位标记（`GENERATED_EXTENSIONS: readonly string[] = []`）或解析出空集即 `throw`，错误信息含 `pnpm gen:sources` 与 `node tools/grammar-builder/gen-sources.mjs --refresh` 双指针（照 `server/core/build.rs:46-49` 的双指针形态）。
2. `apps/vscode/build.mjs`（判据在 `:206`，warn 在 `:207-210`）：把「占位空集」的 `console.warn` **升为 throw**（M16），让两侧口径一致。
3. `apps/web/e2e/b-ext-bindings.spec.ts`：BND-09 与 BND-08 加「生成物不在位则 skip」守卫。
   - **判定源钉死**：在 Node 侧 `readFileSync('packages/vviewer-core/src/registry/generated-extensions.ts')` 判占位标记（与 `apps/vscode/test/extensions.test.ts:53/68/76/83/95` 同源）。**不读构建产物** —— 「源文件在位」与「构建产物含生成物」在陈旧构建下不等价，而 fail-fast 已经挡住了坏构建，skip 守卫只需防「对着陈旧构建跑」。

**断言翻转**：BND-09 从「恒红」变成「生成物在位时绿 / 不在位时 skip」。新增源码锚单测（照 `appShellZenSide.test.ts` 的源码锚形态）断言 `apps/web/vite.config.ts` 含该检查且错误文案含 `pnpm gen:sources`。

**风险**：干净克隆下 `pnpm build` 会失败。**这是期望行为**（明确的修复指引优于静默坏产物）。CI 各 job 均已先跑 `setup-grammars`（含 gen-sources）：`ci.yml:48-50`（web）、`:116-118`（vscode）、`:145-148`（rust）、`:188-190`（e2e-prep）。发布链经 `grammar.yml`（`workflow_call`）同样先跑。需在 P0 复跑全量门禁时确认 CI 侧不受影响。

### 6.2 D-2 · 「重新解析」钮在版本缓存热时零 fetch

**根因**：`apps/web/src/lib/cdnProfiles.ts:152-163` 的 `resolveCdnPackVersions` 先 `readCache`，`cached.count === count` 即直接 return（`:153-154`）；按钮（`apps/web/src/lib/settings/CdnSection.svelte:114`）只调 `resolveVersions`，**无 cache-bust 通道**。

**修法**（M3）：

```ts
export async function resolveCdnPackVersions(
  profile: 'unpkg' | 'cn', count: number, force = false
): Promise<string[] | null>
```

- `force=false`（默认）行为**逐字节不变** → 切档 `$effect`（`CdnSection.svelte:67-71`）保持走缓存语义。
- `force=true`：跳过 `readCache` → 走同一 fetch 循环 → 成功则覆盖写该 profile 分段；失败则**删除该 profile 分段**（新增 `clearCacheSegment(profile)`）。
- 接线：`CdnSection.svelte` 的 `resolveVersions(profile, force = false)`；「重新解析」钮传 `true`；`$effect` 不传。
- **缓存值 shape 不动**：`cdnProfiles.test.ts:176` 与 `b-cdn-profiles-ext.spec.ts:689-694` 都是 `toEqual` 深等值，加 `fetchedAt` 之类字段会同时把两处打红。

**断言翻转**：`b-cdn-profiles-ext.spec.ts:504-545` 的 **CDPX-04/缓存热** 子情形从「点钮零 fetch」翻成「点钮发请求，计数 1→2，版本行翻成新值」。CDPX-04/清缓存后 与 CDPX-06 语义不变。`cdnProfiles.test.ts` 补一条 `force=true` 的单测。

### 6.3 D-3 · custom 档非法值语义与注释不符

**修法**（M4）：订正 `apps/web/src/lib/highlightClient.ts:393-396` 的 null 分支注释 —— 该分支在应用链路上**不可达**（`normalizeSettings` 已把非法 `grammarsCustom` 归空串 → `cdnProfiles.ts:107-109` 回落构建期 default base）。注释改为如实描述「custom 值经 `normalizeSettings` 归位后回落构建期缺省 base；本分支为防御性保留，应用链路不可达」。

**断言翻转**：无。CDPX-11 保持现状锚（回落缺省 base 生效 + 无该 warn）。`cdnProfiles.test.ts:120-123` 不动。

### 6.4 D-4 · CSS 字体通道失败不可见

**根因**：`apps/web/src/lib/stores/fontsStore.ts` 的 `addCssFont`（`:247-278`）只做重名 / 逗号 / URL 解析 / https 四项门禁 → 落库 + 插 `<link>`（`:226-234` 的 `insertCssLink` **无 `onload`/`onerror` 监听**），**全程不 fetch**。源 403/404 均「添加成功」，UI 唯一提示是「已添加在线字体」，用户无法区分「字体已装上」与「压根没拉到」。

**修法**（用户裁决 1：补可见面，不阻塞添加）：

1. `FontRecord`（`fontsStore.ts:28-45`）加**可选**字段 `loadState?: 'pending' | 'ready' | 'error'`。
   - 只有 css 型需要：url/file 通道在 `addFromBuffer`（`:155-187`）内「先装载验证后入库」，失败根本不落库，状态永为 ready 语义。
   - **IndexedDB 无需迁移**：`fonts` store 是无 keyPath 的 out-of-line 键（`stores/session.ts:81`），记录体是自由 JSON，`DB_VERSION = 5` 不用动。
2. `insertCssLink`（`:226-234`）挂 `link.addEventListener('load'|'error', …)`，回调里回写 `loadState`。`loadEnabledFontFaces`（`:338-355`）的 css 分支同理。
   - **回写必须「先读后写」**：`putFontRecord`（`:93-103`）是**整记录 put**，而 link 事件是异步的 → 期间用户若启停该字体（`setEnabledFont` 写 `{...rec, enabled}`，`:285-290`），回调再写插入时的**旧快照**会把 `enabled` 覆盖回去。
   - 因此回写流程固定为：`getFontRecord(id)`（或 `listFontRecords()` 按 id 取）→ 在**当前记录**上合并 `{loadState}` → 再 `put`。**禁止**直接 put 闭包里的旧快照。
3. `FontsSection.svelte` 的字体列表行（`:433-486`）新增状态徽标元素 `.vv-settings-font-status`（**不塞进 `.vv-settings-font-size`** —— FNT-13 的 `:535` 断言了该元素的文本）。
4. 旧记录无该字段 → `loadState === undefined` → 渲染层按「未探测」处理，**不得默认当 ready**（那会把「从来没探测过」误报成「已就绪」）。在 `fontsStore` 加 `normalizeFontRecord()` 做归一。

**断言翻转**：

- FNT-13（`b-fonts-preset-sources.spec.ts:470-549`）主断言（403 仍成功）**保持** —— 这是用户裁决的语义。
- **必须收窄 `:504` 的全局选择器**：现为 `page.locator('.vv-settings-note')`（全局），新增任何 `.vv-settings-note` 元素都会触发 Playwright strict-mode 违规 → 红。收窄到字体操作提示行。
- 新增断言：css 型字体行出现「载入失败」状态徽标；`link` 元素仍在位；记录落库且 `loadState === 'error'`。
- FNT-11（`b-fonts-deep.spec.ts:601-628`）同款口径。

### 6.5 D-5 · zen 非 toggleZen 退出路径

**根因**：`dismissZenToast`（`AppShell.svelte:545-551`）的调用点只有 `:572`（toggleZen 退出分支）与 `:964`（卸载）；`zenGuard.update`（`:574`）是唯一调用点。设置中心「重置专注模式」（`settings/LayoutSection.svelte:119` → `:36-40` 只翻 `draft.layout.zen = false`）经 `onSettingsChanged`（`:865-929`）落盘，`:896` 只复位 `zenSide` —— toast 残留至 4.5s 定时器到点（盖住恢复后的 chrome），移动端 `history.state.vvZen` 守卫项仍在（返回键被 `zenPopAction` 劫持）。

**修法**（用户裁决 3：收口到统一退出通道）：

三层拆分，**持久化与本地副作用必须分离**（否则设置中心路径会 `saveSettings → notify → 同一回调 → 无限递归`）：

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

**关键：执行顺序钉死**（初稿未规定，会让退出副作用落空或让 `history.back()` 提前触发）：

- **`toggleZen` 的退出分支不再自己 `saveSettings`** —— 若保留，`leaveZen` 内的 `loadSettings()` 会读到 `zen=false` → 幂等早退 → 退出副作用只能靠 notify 回调兜底（而那条路把 `viaPopstate` 写死为 false）。
- **`leaveZen` 内的 `saveSettings` 会同步触发 notify 回调** → 回调按 §6.5 的跃迁判定先执行一次 `applyZenExitEffects(false)` → 随后 `leaveZen` 再执行一次 `applyZenExitEffects(viaPopstate)`。
- **两次执行都是幂等的**：`zenSide='none'` / `clearTempTimers()` / `dismissZenToast()` 幂等；`zenGuard.update` 内部 `armed` 一次性置位 → **最多触发一次 `history.back()`**。
- **`viaPopstate` 只需透传给 `leaveZen`**：popstate 路径在 `onPopstate`（`:675`）已先 `zenGuard.consume()`（`armed=false`）→ 之后任何 `update(false, …)` 都在 `if (!this.armed) return;` 处早退 → **不会二次 `history.back()`**，「返回键退出 zen」语义原样保留。非 popstate 路径（浮钮 / 菜单 / Esc / 快捷键 / 设置中心）`armed=true` → `update(false, false, …)` 执行 `history.back()` 弹出栈顶的 `{vvZen:1}` 守卫项 → 守卫消费、返回键语义回归原生。桌面断点 `armed` 恒 false → history 不动。

**命名冲突**：`AppShell.svelte:72` 已 `import { exitZen } from './layout'`。**不改 layout 的公共面**（`layout.ts:89` 的 `exitZen` 是 `layout.test.ts:135-136` 的既有单测锚）→ 新函数命名 `leaveZen`，layout 的导入改别名 `exitZen as exitZenLayout`。

**设置中心路径**：`onSettingsChanged` 回调**只调副作用层**，且**必须在本轮真的发生 zen true→false 跃迁时**才调（否则每次任意设置变更都会 `zenGuard.update(false, false, …)`，在守卫在位时误 `history.back()`）。因此要在 `:890` `settings = s;` **之前**捕获旧值（沿用 `:885` 的 `prev*` 先例）：

```ts
const prevZen = settings.layout.zen;   // 新增，须在 settings = s 之前
settings = s;
...
if (prevZen && !s.layout.zen) applyZenExitEffects(false);
```

这一句取代现有的 `:896`（其「只复位本态、不关抽屉」的中性动作口径由 `applyZenExitEffects` 继续满足）。

**断言翻转**：`b-shell-zen-breakpoints.spec.ts` 的 LZ-16 现有断言（zenSide 复位 + 草稿零污染）**保持**。新增两条：

- 设置中心「重置专注模式」后 `.vv-toast` 计数归 0（SZB-D1）。
- 移动端同路径退出后 `history.state.vvZen === null`（SZB-D2）—— `history.back()` 是异步的，**必须复用既有的 `waitZenGuardConsumed(page)` 助手**（`:219-221`）轮询，禁同步断言。

**必须同步翻的源码锚单测**（`appShellZenSide.test.ts` / `appShellZenToast.test.ts` / `appShellZenMobile.test.ts`）：

| 单测 | 现断言 | 处置 |
|---|---|---|
| `appShellZenSide.test.ts:28-30` | `settings = s;` 后 600 字符内含 `if (!s.layout.zen && zenSide !== 'none') zenSide = 'none';` | 翻成新跃迁判定形态（`prevZen` 捕获 + `if (prevZen && !s.layout.zen) applyZenExitEffects(false);`） |
| `appShellZenSide.test.ts:36-41` | 复位段内**不得**出现 `drawers` / `leftOpen` / `rightOpen` | **保持**（硬约束：`applyZenExitEffects` 体内同样不得写抽屉态） |
| `appShellZenSide.test.ts:45` | `zenSide = 'none';\s*clearTempTimers\(\);\s*dismissZenToast\(\);` | **保持**（三行在 `applyZenExitEffects` 内相邻，正则仍匹配） |
| `appShellZenToast.test.ts:36-43` | `else {` 后 600 字符内含上述三行 | 翻：`toggleZen` 的退出分支改为委派 `leaveZen` 后，这条正则会红 → 改为断言 **`applyZenExitEffects`** 函数体含该三行 |
| `appShellZenMobile.test.ts:101-105` | `toggleZen` 函数体内含 `zenSide = 'none'` 且不含 `drawers` | 翻：改为断言 **`applyZenExitEffects`** 函数体 |

### 6.6 D-6 · S3 virtual-host 寻址在 IP 型 endpoint 下不可用

**根因**：`packages/vviewer-core/src/tree/directS3.ts` 的 `bucketBase`（`:616-621`）无条件拼 `${scheme}://${bucket}.${authority}`。`pathStyle=false` + IP 型 endpoint → 主机名 `bkt.127.0.0.1` 被 WHATWG IPv4 解析器判非法 → fetch 入口抛 TypeError → 被 `rawFetch` 的 catch（`:559-567`）特征化成 CORS / 网络不可达泛化文案 → **用户看到的是误导性的跨域错误**。

**修法**（M2）：

1. `directS3.ts` 新增导出 helper `isIpAuthority(endpoint: string): boolean`（放 `splitSchemeAuthority` `:520-526` 邻近；用 `splitSchemeAuthority` 取 authority → 剥端口 → 判 IPv4 四段十进制点分或 IPv6 `[...]` / 含 `:`；无 scheme 的 endpoint 也要能判）。仓内**无**现成 IP 判定工具（已 rg 全仓确认零命中）。
2. `bucketBase()` 内检测：`!pathStyle && isIpAuthority(endpoint)` → `throw new Error(s3VirtualHostIpText(endpoint, bucket))`。**这是 vhost URL 的唯一构造入口**（`:644` list 与 `:697` read 都经过它），抛出即「请求从未发出」，直接绕开 `rawFetch` 的 TypeError → CORS 误特征化。
3. 新增注入缝 `setS3VirtualHostIpText(getter: ((endpoint: string, bucket: string) => string) | null)`，缺省英文写在包内；`apps/web/src/lib/mountsSync.ts:62-68` 的注入块内追加 `setS3VirtualHostIpText((endpoint, bucket) => t('mounts.err.s3VirtualHostIp', { endpoint, bucket }))`。
4. i18n：`catalogs/{zh-CN,en}/mounts.ts` 在 `mounts.err.s3Cors` 邻近新增 `mounts.err.s3VirtualHostIp`（两语言同 commit，占位符集合相等 —— 聚合机检 ④ 硬断言）。

**不复用既有缝的理由**：`s3CorsFailureText` 语义是「CORS 未配置 / 网络不可达」，本错误是**寻址配置错误**（请求根本没发出去），复用会把「endpoint 形态不支持」说成「CORS 没配」—— 正是本缺陷要消除的那类误导。仓内已有「同族错误拆独立缝」先例（`directS3.ts:130-133` 明写 i18n 评审 I-1）。

**断言翻转**：`packages/vviewer-core/test/directS3.test.ts:222-240` 当前用 **IP endpoint + `pathStyle: false`** 并断言 URL 为 `http://bkt.127.0.0.1:9000?…` → 翻成「`listChildren` 拒绝并抛新文案」。**必须补一条正向用例**：主机名 endpoint（如 `s3.example.test`）+ vhost 仍构造出 `http://bkt.s3.example.test`（否则会把合法 vhost 一起打死）。e2e MMX-02（`b-mounts-direct-stores.spec.ts:533`）用主机名 endpoint，**不受影响**；新增一条 e2e：IP endpoint + `pathStyle=false` → 明确错误文案。

### 6.7 D-7 · S3 截断两形态不一致

**根因**：`directS3.ts:657-660` 页数超 1000 → throw（明确报错）；`:682-687` 截断但无续传 token → **静默 `break`**，返回半份清单。违反红线 I「绝不静默截断」。

**修法**（用户裁决 2）：

1. `:686` 的静默 `break` → 抛错，与页数超限形态统一。
2. 新增注入缝 `setS3TruncatedText(getter: (() => string) | null)`（缺省英文）；同时把 `:659` 的分页超限硬编码英文（`s3 list: pagination exceeded ${MAX_LIST_PAGES} pages`）也**缝化**为 `setS3PaginationLimitText(getter: ((max: number) => string) | null)`（M6）—— 它是唯一未缝化的目标类错误。
3. i18n：`mounts.err.s3Truncated` + `mounts.err.s3PaginationLimit` 双侧新增。

**断言翻转**：`b-mounts-direct-stores.spec.ts:958` 的 **MMX-08** 从「静默半份清单（首屏 2 条 + 请求恰 1 次 + 无错误卡）」翻成「抛明确错误 + 无条目」。MMX-07（页数超限）语义不变，但**文案断言需随缝化更新**（原断言的是英文硬编码串，现在走目录值）。

### 6.8 D-8 · 直连记录删除链：凭据 / 徽标语义与实例释放

**根因**：

- `MountsManager.svelte:530-536` 的 `removeCredential` 只 `deleteMount(row.key)`，**不释放存活实例**（对照同文件轮换路径 `:507-518` 逐条 `releaseDirectMountStore(rec.id)`）。
- `mountsManager.ts:474-476` 的 `hasCredential` 只看**记录面**（`record.secret` 非空 ∥ direct 的 `credentialKey` 在场），**不查凭据库**。
- `openFlow.svelte.ts:289-292` 的 `openDirectMount` 复用存活实例。

**后果**：删除凭据后同会话再打开仍带旧 token（刷新后才真降级匿名）；挂载行徽标仍显示「· 凭据已存」。

**修法**：

1. `removeCredential` 在删除记录后，**遍历引用该凭据的直连记录并 `releaseDirectMountStore(rec.id)`**（形态照 `:516` 的轮换路径）。释放后相关 tab 按既有语义关闭并提示「已关闭 N 个标签页（挂载已释放）」。
2. `hasCredential` 改为**实时查凭据库**（`mountsSync.ts:433` 的 `gitCredentialTokenByKey`）：记录面的 `credentialKey` 只作**候选**，命中凭据库才显示「凭据已存」。查不到 → 徽标消失。
   - **兼容**：`record.secret` 非空的记录（挂载自带 PAT）**仍显示**徽标 —— 那条凭据不依赖凭据库。
3. 挂载行徽标的渲染（`MountsManager.svelte:612`）随 `hasCredential` 自动翻转，无额外改动。

**断言翻转**：`b-git-direct-stores.spec.ts:1306` 的 **GITX-15** 从现状锚（徽标仍在 + 同会话仍带 `Bearer T1` + 刷新后才降级）翻成期望（删除后徽标消失 + 同会话再打开**不带** authorization 头）。**GITX-16** 需重测：子情形 B「删除通配条目后重新保存挂载」—— 修后不再需要「重新保存」，徽标应**直接**消失。

**代价**：GITX-15 / GITX-16 是上一轮特意写的「现状锚」，翻它们是本轮「修缺陷」的核心证据面。域文档 `docs/e2e/git-direct-stores.md` 相应章节要标注翻转面。

---

## 7. P2：常驻错误面（决策 b）

### 7.1 问题陈述

截断 / 失败目前**只有**状态栏 4s 一次性提示（`serverConnect.svelte.ts:56-63`，`showStatusNotice(text, duration = 4000)`）。红线 I「绝不静默截断」靠一次性提示承载 —— 提示一过就静默。用户切走页面、或者提示自动消失后，**再没有任何痕迹**表明这个来源的清单是半份的。

### 7.2 现状约束（勘察 + 复核结论）

| 事实 | 锚点 | 对设计的影响 |
|---|---|---|
| 树**源根**加载失败只有一个触发点 | `FileTree.svelte:42-49` | 源级改造面收敛在一个 catch 里 |
| **节点级**展开失败是第二个触发点 | `TreeNodeRow.svelte:56-63`（键 `tree.node.loadFailed`） | 本轮**不纳入**常驻面（M17 → 遗留 L8）；状态域按 `storeId` 键即可表达源级 |
| 错误**不落任何字段**，只走一次性提示 | 同上 | 必须新建状态载体 |
| `tree.src.loadFailed` 是 **i18n 键不是字段** | `catalogs/zh-CN/tree.ts:11` | 别把它当状态字段用 |
| 无 per-source tree state store | core `TreeStore` 接口（`packages/vviewer-core/src/types.ts:39-65`）只有 `id`/`displayName()`/`listChildren`/`read`/`rangeCapable?`/`close?` | 状态载体放 apps/web 层，不进 core |
| `.vv-tree-src` 的 CSS 在 **FileTree.svelte 的 scoped 块**（`:106-167`，其中 `.vv-tree-src` 规则 `:109-119`），不在 app.css | — | 徽标样式加在 scoped 块内 |
| `.vv-tree-src` 是 `display:flex; align-items:center`，**无 `flex-wrap`** | `FileTree.svelte:109-119` | 详情块必须靠 `flex-wrap: wrap` 落到第二行（M18） |
| 源行**无徽标位** | `FileTree.svelte:78-95` | 徽标是新类族 |
| 边界⑦：展开组 `.vv-tree-group` 是源行的 **DOM 兄弟** | `frontend-conventions.md:114` | 详情块**必须**是源行的子元素或排在展开组之后，否则打断 `.vv-tree-src + .vv-tree-group` 的既有 e2e 锚 |
| 挂载直连记录**无任何持久探测 / 错误字段** | `mountsSync.ts:147-174`（`DirectMountRecord`） | 挂载行状态列需要扩记录字段 |
| 探测结果只在**组件内存** | `MountsManager.svelte:352` 的 `rowProbes` | 面板一关就没了 → 常驻必须落盘 |
| 探测**只由用户点「测试」触发**，无自动探测 | `MountsManager.svelte:352-359` | e2e 的「常驻」判据前置步骤必须写明「先点一次测试」 |
| `MountRowState` 是 5 态联合 | `mountsManager.ts:411-416`（`direct` / `registered` / `offsite` / `pending` / `unregistered`）；直连记录恒 `{code:'direct'}`（`:480`） | 新增第五态要扩这个联合 |
| 错误文案**全链路拍平成字符串** | core 抛错处即 `new Error(<seam 产出的 string>)` | 详情块只能承载文案，不能承载结构化诊断 |
| web 层**零剪贴板实现** | 全仓 `clipboard` 只命中 markdown 包（`packages/vviewer-markdown/src/pipeline.ts:766-771`） | 「复制」要新写 web 侧 helper |
| 语义清单 §4 「信息按性质择通道，**不发明第四条**」 | `docs/design/semantic-components.md:85` | 常驻面必须登记为**错误卡通道的 inline 变体**，不是第四类通道 |

### 7.3 设计

#### 7.3.1 语义登记（先登记后使用）

在 `docs/design/semantic-components.md` §4 的「错误卡」通道行增记：**错误卡的 inline 变体**（`.vv-error-card--inline`）—— 用于「来源级 / 记录级」的错误留痕，与浮层形态的 `.vv-error-card` 同视觉语言、同文案来源（目录值）、不同承载位置（行内展开而非内容区卡片）。**不入 OVERLAY_SELECTOR**（不是浮层）、**不新开 z-index 档**（in-flow，无 z-index）。

同时按 §7 模板在 §4 增一行登记条目。

#### 7.3.2 状态载体

新建 `apps/web/src/lib/sourceErrors.svelte.ts`（runes 状态域，`.svelte.ts` 后缀 → 组件与 `.svelte.ts` 可消费；不进 vitest 直测）：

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

**三条实现约束**：

1. **只有 `message` 是字符串** —— 结构化诊断不在本轮（§2.2 非目标、遗留 L6）。截断类错误的 `message` 本身含「清单截断，无法继续拉取」等字样，用户在详情里能读到。
2. **`$state` 模块导出只能改属性、不能重新赋值** → `setSourceError` 走 `sourceErrors[storeId] = {...}`，`clearSourceError` 走 `delete sourceErrors[storeId]`。
3. **清除策略钉死**（否则陈旧徽标无人负责清）：
   - 源的 `$effect`（`FileTree.svelte:31-57`）每次重跑：**成功 → `clearSourceError(storeId)`；失败 → `setSourceError(...)`**。
   - 源被移除（`roots` 变化）→ 由同一个 effect 遍历 `roots`，把不在场的 storeId 一并清掉。
   - `$effect` 的 cleanup 若因竞态提前返回，**不得**写 error（只有真正 reject 才写）。

#### 7.3.3 树源行徽标 + 行内详情

`FileTree.svelte`：

- 源行（`:78-95`）在 `label` 与 `remove` 钮之间插入徽标：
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
  - **字形 + 颜色**，非纯色 → 满足 a11y 基线「状态不得仅以颜色区分」（`frontend-conventions.md` §6 A7）。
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
  - **布局**（M18）：`.vv-tree-src` 加 `flex-wrap: wrap`；详情块 `flex: 0 0 100%` + `align-self: flex-start`（否则会被压在同一行内，「行内展开」不成立）。
- 状态栏的一次性提示**保留**（它是「刚刚发生」的即时反馈；现有 GITX-02 等断言依赖它）。两个面互补，不互相替代。
- **不做「重试」按钮**：树 store 的 `listChildren` 无现成重试入口（`TreeStore` 接口无 reload 语义），加它需要扩 core 接口 → 遗留 L3。

#### 7.3.4 挂载行状态列

- `DirectMountRecord`（`mountsSync.ts:147-174`）加**可选**字段 `lastProbe?: { ok: boolean; message: string; at: number }`。
  - IndexedDB `mounts` store 是 out-of-line 键（`mountsSync.ts:311-321`），记录体自由 JSON → **无需 DB 版本迁移**。
  - 语义对齐边界⑤「`lastError` 是事件时刻 locale 快照，不回写」。
- 写入点：`MountsManager.svelte` 探测结果落 `rowProbes` 时，同步 `saveMount` 写盘（形态照既有记录保存漏斗）。
- 渲染：组②直连行（`:606-646`）的状态区复用既有 `.vv-mm-state[data-state]` 形态。
  - **扩 `MountRowState` 联合**（`mountsManager.ts:411-416`）加第五态 `{ code: 'error'; message?: string }`；直连记录的 `state` 从恒 `{code:'direct'}`（`:480`）改为「`lastProbe?.ok === false` → `{code:'error'}`，否则 `{code:'direct'}`」。
  - **复位语义**：后续一次**成功**探测把 `lastProbe` 覆盖为 `{ok:true}` → 状态自动回到 `{code:'direct'}`。
  - `data-state` 的判别色是既有语义（pending→warning、offsite/unregistered→muted），error 态取 danger 语义 token。
- 点击状态徽标 → 行内展开详情块（同一 `.vv-error-card--inline` 组件），落在 `.vv-mm-item`（`<li>`）内。`.vv-mm-item` 已是 `flex-wrap: wrap`（`MountsManager.svelte:944-952`），无需改布局。

#### 7.3.5 可复制详情

新建 `apps/web/src/lib/clipboard.ts`：

```ts
export async function copyText(text: string): Promise<boolean>
```

形态照 markdown 包先例（`pipeline.ts:766-771`）：`navigator.clipboard?.writeText` 可选链 → API 不存在或 Promise reject → 返回 `false`；**不做 `document.execCommand('copy')` 兜底**（与先例一致，无二级降级通道）。

反馈：按钮原地改文案 1.5s 后复原（照 markdown 包 `feedback()` 形态），文案走 t()。

#### 7.3.6 i18n

`tree` 域新增键（zh + en 同 commit，占位符集合相等）：

| 键 | 用途 |
|---|---|
| `tree.src.badgeFailed` | 徽标可见文本（短） |
| `tree.src.badgeFailedAria` | 徽标 aria-label（含源名） |
| `tree.src.detailCopy` | 复制钮文案 |
| `tree.src.detailCopied` | 复制成功反馈 |
| `tree.src.detailCopyFailed` | 复制失败反馈 |

`mounts` 域新增键（挂载行状态列）：`mounts.probeFailed` 等。

#### 7.3.7 a11y 与 axe

- 新增 axe 扫描态：「文件树 + 展开的错误详情」→ 在 `apps/web/e2e/b-a11y-axe.spec.ts` 的状态矩阵加一态（双 project，chromium + mobile 375×667）。当前是 **11 态**（A11Y-01..11），A11Y-02/03 已含 `openDirText` + 开文件（**树已在扫描面内**）→ 新态专门覆盖「徽标 + 展开详情」。
- 徽标按钮有可读名称（`aria-label` 走 t()）→ 满足 §6 A6。
- 展开/收起是用户主动动作，非异步结果 → 不需要 `role="status"`；但**详情块首次出现时**加 `aria-live="polite"`（读屏可达）。
- 语义清单 §4 表 1（`role="status"` 成员穷举）**不需改**（本轮不新增 `role="status"`）。

### 7.4 断言

**落点**：新建域「源级错误留痕域」。

| 项 | 值 |
|---|---|
| spec 文件 | `apps/web/e2e/b-source-error-surface.spec.ts`（新） |
| 域文档 | `docs/e2e/source-error-surface.md`（新） |
| 编号前缀 | **`TSE-`**（Tree Source Error；已确认全仓空闲，`SRC-` 已被占用 10 处） |
| 场景数 | 5（TSE-01..05） |

**失败装置**（不新造）：复用 `b-mounts-direct-stores.spec.ts:481` 的 **MMX-01 S3-500 mock 形态**（本文件内独立副本，域间不互导）—— 让某个直连源的清单请求返回 500 → 树源行徽标出现。

**场景清单**：

| 编号 | 场景 | 期望要点 |
|---|---|---|
| TSE-01 | 源清单失败 → 树源行出现错误徽标 | 徽标在场（字形 + aria-label）；`.vv-tree-src-badge` count 1；**状态栏的一次性提示仍在**（两面互补） |
| TSE-02 | 点击徽标 → 详情块展开 | `.vv-error-card--inline` 可见；含原始错误 message；`aria-expanded="true"` |
| TSE-03 | 「复制」钮 | 点击后按钮文案变「已复制」（1.5s 后复原）；clipboard 不可用时变「复制失败」 |
| TSE-04 | 失败 → 恢复 → 徽标消失 | 源恢复后徽标消失（清除策略的判据） |
| TSE-05 | 挂载行状态列常驻 | 点「测试」失败 → 状态列 error 态 → **关闭面板再打开，状态列仍在**（常驻判据：持久化 vs 组件内存的分野） |

**外加**：axe 新扫描态零违规（A11Y 域）。

---

## 8. P3：组一壳层缺口（10 条）

**用户裁决 4：破例续进既有 spec 文件。** 域完整性优先，不产生域分裂。

### 8.1 TOC-08/09/10 · 左栏视图零污染

**落点**：`apps/web/e2e/b-shell-toc.spec.ts`（现最大号 TOC-07 → 续 08/09/10）。

**源码锚**：`AppShell.svelte:176`（`leftView` 会话态，**不进 settings/快照**）、`:189`（`leftViewEff` 派生：zen 开左栏时强制目录视图，不改写 `leftView`）、`:294-298`（空态校正 effect）、`:1519`（`<div hidden={leftViewEff !== 'tree'}>` —— 树在目录视图下**仍挂载**）、`:1542-1555`（目录渲染点）。

**关键判据**：FileTree 是 `hidden` 保留实例，**树侧条目在 DOM 层面天然存在**。断言必须用 `toBeHidden()` + `toHaveCount(1)`，**不能**用 count 0 判树卸载；反之目录侧在树态时 `.vv-side .toc` 确为 count 0（TOC-01 已用）。

**装置**：`injectDir`（`b-markdown-html-docs-helpers.ts:36-51`）注入**两个 md 文件**（h2 数不同）→ `openTreeFile(page, 'a.md')` → 点「目录」切换钮 → 断言 `.vv-side .toc` 条目数 = A 的 h2 数 → `openTreeFile(page, 'b.md')` → 断言条目数换源为 B 且 `.vv-side .vv-tree` 仍 `toBeHidden()` + `toHaveCount(1)` → 点「树」钮 → 断言 `.vv-side .toc` count 0、`.vv-side .vv-tree` 可见。

**注意**：§7.3.3 给 `.vv-tree-src` 加了徽标子元素 —— **TOC-01 现有的 `.vv-side .vv-tree` count 1 断言不受影响**（徽标是源行的子元素，不是树容器的新增行）。但 TOC 域若有断言精确比较树容器 `innerHTML` 的，需复核。

### 8.2 TP-08/09 · 触屏触控目标升档

**落点**：`apps/web/e2e/b-touch-profile.spec.ts`（现最大号 TP-07 → 续 08/09）。

**用户裁决 5：只扩 `.vv-colhandle`，`.vv-tabbar-arrow` 维持 24×24。**

**产品改动**：`apps/web/src/app.css:376-380` 的 `.vv-colhandle`（宽 6px，热区 6px，视觉线 2px 在 `::after`）→ 在触摸档案下升到可触尺寸。既有升档范式：`AppShell.svelte:1975-1976` 的 `:global(html[data-touch='on']) .vv-drawer-toggle, .vv-right-toggle { min-width: 40px; min-height: 40px; }`。本轮照此范式给 `.vv-colhandle` 加 `html[data-touch='on']` 下的 `min-width: 24px`（6px → 24px）。**视觉线宽不变** —— 视觉线在 `::after`（`left: 2px`），只改热区宽度，热区向右生长。

**同时订正**：`docs/superpowers/plans/2026-11-14-spec-B-touch-profile.md:45` 的「`.vv-colhandle` 零改动」记档 → 改为「2026-11-20 复核后升档至 24px 热区，视觉线宽不变」；`docs/superpowers/specs/2026-11-12-touch-profile-design.md` §3.3.2 的清单增列 `.vv-colhandle`。

**TP-08（`.vv-tabbar-arrow`）按现状锚**：24×24。**难点**：箭头由 `{#if vis.left}` / `{#if vis.right}` 条件挂载（`TabBar.svelte:522/621`），**仅在 tab 条溢出时出现** → 需先造溢出。既有装置在 `b-tabbar-scroll.spec.ts:77-85` 的 `openOverflowTabs`（注入 25 文件 + 连开 25 tab + `setScrollLeft(0)`），**未导出** → 本域需复制副本（域间不互导，§11.4 的守卫会锁这条）。断言：`boundingBox()` 宽高均 24。

**TP-09（`.vv-colhandle`）**：

- **断点门订正（E15，2026-11-21 回填）**：规则落在 `@media (min-width: 901px)` 块内（`app.css:371-381`，`.vv-colhandle { display:block; … }` 在 `:376-377`）；`@media (min-width: 601px)` 块（`app.css:350-370`）只含 `.vv-strip` / `.vv-collapse-btn`，601–900px 块（`:382-384`）只重开右侧条 → **下限是 901px**（本文初稿的「订正为 601px」系二次误记，见 §3.3 E15 行）。
- 结论不变：playwright 只有两个 project（`playwright.config.ts:36-45`：chromium 1280 + mobile 375×667 hasTouch）→ `.vv-colhandle` 在 **mobile project 下恒 `display:none`**（375 < 901）→ **只能在 chromium project 断**。
- zen 内被 `app.css:432` 覆盖为 none → 断言须在**非 zen 态**取。
- 断言：触摸档下 `boundingBox().width >= 24`；`toHaveCSS('touch-action', 'none')` 仍在；**桌面档下仍为 6**（双档对照，证明升档被触摸档案门控而非全局改宽）。

### 8.3 SC-20/21 · 设置中心组序守恒

**落点**：`apps/web/e2e/b-settings-center-deep.spec.ts`（现最大号 SC-19 → 续 20/21）。

**用户裁决 6：加 `data-gid`。**

**产品改动**：`apps/web/src/lib/SettingsCenter.svelte:379-390` 的导航按钮加 `data-gid={g.id}`。组表在 `.svelte` 内（`:67-82`，14 项，含 `content: Component`），**e2e 侧读不到**（`settings/nav.ts` 只导出 `SettingsNav` 类型 / `SETTINGS_NAV_KEY` / `useSettingsNav`，无组表）。`data-gid` 让 e2e 能读到**稳定标识符**（不随 locale 变），符合 `frontend-conventions.md` §3.3「非显示用途一律用稳定标识符」纪律。

**SC-01 的同步升级**：`b-settings-center.spec.ts:72-88` 的 SC-01 是手写中文数组 `toEqual(['外观','语言与辅助功能',…14 项])` → 改为 `data-gid` 序列断言（id 数组）。这是**有意翻转**（D20 口径的 SC-01 升级先例），须在域文档与提交描述里显式列出。

**SC-20（组序守恒）**：打开设置中心 → 读 `.vv-sc-navitem` 的 `data-gid` 序列 → 切若干组 → **切 en locale 后关闭并重开面板**（E11：组名是挂载期取值，不重开不翻英；且 `data-gid` 本身不随 locale 变，但**节内容**要验）→ 再读 → 断言两次序列**相等**且等于期望 id 数组。
- en locale 下 `gotoGroup`（`e2e/settings-center.ts:30`）按中文组名匹配 → **失效**。本域改用 `data-gid` 选择器定位（`[data-gid="languageA11y"]`），**顺带解决** `settings-center.ts:29` 注释写旧九组的问题。
- `e2e/settings-center.ts:29` 的注释（仍写旧九组）**同步订正**为 14 组。

**SC-21（新增组后守卫自动跟随）**：断言「新增一个组后，`data-gid` 序列断言会红」不可行（测试不能改产品）→ 改为**结构性断言**：断言期望 id 数组**等于** `data-gid` 序列，且断言期望数组的来源是**独立于 SettingsCenter.svelte 的一处常量**（e2e 侧自己的常量文件）。这样新增组时 SC-20 必红（人工同步期望数组），SC-21 断言「e2e 期望数组与产品 `data-gid` 一一对应、无重复、无缺漏」。

### 8.4 I18N-06/07/08 · en locale chrome 面

**落点**：`apps/web/e2e/b-i18n-locale.spec.ts`（现最大号 I18N-05 → 续 06/07/08）。

**用户裁决 7：包内中文提 i18n。**

**范围切分**（M1）：本轮只收**错误卡族** —— 会出现在 `.vv-error-card` 里的包内中文。

| 包 | 位置 | 字面量 |
|---|---|---|
| core | `dispatch/errorRenderer.ts:18` | `<div class="vv-error-title">无法预览此文件</div>` |
| core | `dispatch/errorRenderer.ts:73` | `label: '错误'`（renderer label） |
| core | `dispatch/errorRenderer.ts:78` | meta 行「无扩展名 / 扩展名 … / 检测为二进制」 |
| core | `dispatch/dispatcher.ts:520/521` | 选路失败 detail |
| core | `dispatch/dispatcher.ts:269/275/278/281/311/312` | 动作按钮「重试 / 以 X 打开 / 以纯文本打开 / 以 hex 打开」 |
| render-text | `code/index.ts:233/236` | 「文件过大，已降级显示」+ detail |
| render-text | `diagramFile.ts:176/213/216` | 图表渲染失败 / 图表文件过大 + detail |
| markdown | `markdownRenderer.ts:772/775` | 「文件过大，已降级显示」+ detail |
| render-media | `image.ts:297` | **throw** 的「图片解码失败：数据损坏或格式不支持」（message 原样上屏 → 错误卡 detail） |
| render-media | `image.ts:354` | `showErrorCard` 的同一字面量 |
| render-media | `image.ts:326/341` | 捕获后的 message 透传（detail） |
| render-media | `av.ts:426` | 「无法播放此媒体：{message}」 |

**漏改任一处，I18N-08 的「错误卡无 CJK」断言必红**（E16）。

**缝形态**（照 `setRenderFailedText` 与 `directS3` 的 7 条先例）：

- 包内：**英文缺省** + `setXxxText(getter | null)` setter 缝 + 稳定访问函数。
- **apps/web**：`apps/web/src/lib/viewer.ts:71` 的注入块同款追加 → `t('errors.xxx')`（zh/en 目录）。
- **apps/vscode**：`apps/vscode/src/webview/assemble.ts:145` 已有 `setRenderFailedText(() => deps.text('errors.render.failed'))` 的先例 → 新缝在 vscode 侧同样注入 vscode 目录值（vscode 有**独立 i18n 目录** `apps/vscode/src/i18n/catalogs`）。**修正**：用户选项描述里的「vscode 侧回退中文」不准确 —— 正确形态是 **两端都注入各自目录值**，包内英文只是独立消费方的缺省（对齐边界⑥）。
- 缝的**分包归属**：`vviewer-markdown` 与 `vviewer-render-text` 是**并列包**，缝不共用（各有各的 setter）。`vviewer-render-media` 同理。

**i18n 目录**：新增键落 `errors` 域（`catalogs/{zh-CN,en}/errors.ts`）。新增键的最小动作：两侧同名键 + 占位符集合相等（聚合机检 ④）；**不改** `catalogs/zh-CN.ts` / `catalogs/en.ts`（域文件已注册）；**不改** `catalogs.aggregate.test.ts`。

**断言**：

- **前置（E11）**：切 en 之后**必须关闭并重开**设置中心（或 reload），组名才翻英。
- I18N-06（设置中心）：重开面板 → 遍历 14 组（用 `data-gid` 定位）→ 每组读 `.vv-sc-section` 的 `innerText` → 断言无 CJK（**白名单排除**：见下）。
- I18N-07（菜单 / 面板）：切 en → `openMenu` → 读 `.vv-tbmenu-pop` innerText；打开管理面板（`Alt+W`）读面板 chrome 文本 → 无 CJK。
- I18N-08（错误卡）：切 en → 构造失败渲染 → 读 `.vv-error-card` innerText → **无 CJK**（本轮的核心断言）。

**CJK 白名单**（en locale 下**故意**出现 CJK 的位置，必须排除）：

| 来源 | 原文 | 落点 | 处理 |
|---|---|---|---|
| `catalogs/en/settings.ts:192` | 简体中文 | 设置中心「语言与辅助功能」组的语言选项 | 白名单（元素级排除） |
| `catalogs/en/settings.ts:243/246` | 微软雅黑 Microsoft YaHei / 思源黑体 Source Han Sans | 字体族下拉 | 白名单 |
| `apps/web/src/lib/workspaceStore.ts:18` | 默认（`\u9ed8\u8ba4`） | 标签栏菜单「工作区」子项 | 白名单 |
| `apps/web/src/lib/fonts.ts:64` | 永江流千里（样张数据） | 字体样张 | 白名单 |
| `apps/web/src/lib/fontPresets.ts:77` | 霞鹜文楷 LXGW WenKai | 字体预设卡 | 白名单 |
| `apps/web/src/lib/theme.ts:199/220/443` | 主题注入注释 | `<style>` 节点（非显示面） | 扫描面排除 `<style>` 节点（`innerText` 本就不含样式表内容） |
| `apps/web/src/lib/openFlow.svelte.ts:325` | · 根N/… | 状态条 / 树源标签 | 白名单 |

**白名单按元素选择器排除**，不做字符串黑名单（字符串会随文案变化漂移）。扫描用 `innerText`（不含 `<style>` 内容）。

**与包内中文的关系**：本轮把错误卡族提了 i18n，**其余包内中文族（渲染器 label、hex/jsonl/pdf UI、core remote/compute message、高亮链 message）仍在包内** → I18N-06/07/08 的断言**必须限定在「已 i18n 化的面」**，否则必红。这正是 M1 范围切分的直接后果，须在域文档里写明「本轮 i18n 化的面 = 错误卡族；其余包内中文见遗留 L1」。

### 8.5 组一交付清单

| 编号 | 场景 | 落点文件 | 性质 |
|---|---|---|---|
| TOC-08 | 目录视图条目数与源文件 h2 数一致 | `b-shell-toc.spec.ts` | 新增期望 |
| TOC-09 | 切文件后目录条目换源、树仍 hidden 且实例保留 | 同上 | 新增期望 |
| TOC-10 | 切回树后 `.vv-side .toc` count 0、树可见 | 同上 | 新增期望 |
| TP-08 | `.vv-tabbar-arrow` 24×24（现状锚） | `b-touch-profile.spec.ts` | 钉现状 |
| TP-09 | `.vv-colhandle` 触摸档 ≥24px + `touch-action:none`；桌面档仍 6px | 同上 | **期望（新）** |
| SC-20 | `data-gid` 序列 = 期望 id 数组，且多次操作后恒等 | `b-settings-center-deep.spec.ts` | **期望（新）** |
| SC-21 | e2e 期望数组与产品 `data-gid` 一一对应、无重复无缺漏 | 同上 | 新增期望 |
| I18N-06 | en 下设置中心 14 组 chrome 无 CJK | `b-i18n-locale.spec.ts` | 新增期望 |
| I18N-07 | en 下菜单 / 面板 chrome 无 CJK | 同上 | 新增期望 |
| I18N-08 | en 下错误卡无 CJK | 同上 | 新增期望 |

**外加**（P2 的产物）：SC-01 升级为 `data-gid` 断言；TP-09 的产品改动（`.vv-colhandle` 触摸档升档）。

---

## 9. P4：组二渲染管线（3 条）

### 9.1 ENG-RM-02 · >2MB 远程懒 chunk 路由

**落点**：`apps/web/e2e/b-render-engine-degrade.spec.ts`（域独占文件，追加即可）。ENG 域现共 9 号（RM-01/RF-01/RF-02/MP-01/PC-01/AD-01/AL-01/SP-01/CP-01），**ENG-RM-02 与 ENG-RM-03 均不存在** → ENG-RM-02 属本轮新增。

**源码锚**：`packages/vviewer-render-text/src/code/renderCodeWindowed.ts:468-480`（`:475` 条件 `res.baseLine !== startLine || maxEnd > chunkText.length` → `:476-478` 落 `hljsChunk`）、`:490-493`（`no-grammar-remote` 注记，`getHighlightClient().hasLocalGrammar?.(lang) === false`）；`apps/web/src/lib/highlightRouter.ts:82-161`（`:121-126` 请求体 `{path, lang, range}`、`:130-132` 读 `baseLine`、`:139` 解码、`:154-158` auto 失败回退 null → 回落 hljs）；`packages/vviewer-core/src/compute/remote.ts:59-92`（紧凑响应形）。

**装置**（M9，两套）：

1. mini 假服务器的 `/api/file` 支持 `Range: bytes=s-e` → 206 + `Content-Range` + `Accept-Ranges` + `Content-Length`（形态照 `apps/web/e2e/b-stream-resilience-helpers.ts` 的 `serveSlice`）。
2. `POST /api/compute/highlight` 增 range 分支：读 `body.range{startLine, lineCount}` → 用文件行数组切 chunk → 回 `{intervals:[[0,6,0]], captures:['keyword'], baseLine: range.startLine}`，同时记录「请求 startLine」与「响应 baseLine」。
3. `/api/health`：`capabilities:['file-server','compute']` + `computeLanguages:['sql']`（auto 门 `highlightRouter.ts:101-107`）。
4. 夹具：程序生成 >2MB 的 `.sql`（40 000 行 × 64B ≈ 2.56MB > `TREE_SITTER_MAX_BYTES` = 2MB，`packages/vviewer-render-text/src/code/strategy.ts:89`）。**不把 2.5MB 字面量写进 spec**。
5. 语言选 `sql`：CI 的 11 语言集（`ci.yml:190`）不含 sql → `hasLocalGrammar('sql') === false` → 可断言 `no-grammar-remote` 注记。
6. 前置：先开 `query.py` 等 `ts-*` 出现（清单未就绪时 `grammarTableHas` fail-open，注记与判定全失真 —— ENG-RM-01 已有同款前置，`:331-334`）。
7. 动作：打开 `big.sql` 后把 `.vv-code-pre` 滚到约第 250 行，迫使发出 `startLine=200` 的 chunk（首块 startLine=0 无区分度）。

**断言**：

- 服务端采集到的 `range.startLine` 出现 >0 的值（证明走的是懒 chunk 而非整文件通道）。
- 每个响应的 `baseLine === 对应请求的 range.startLine`。
- `.vv-code-pre span[class^="ts-"]` count > 0 **且** `span[class^="hljs-"]` count 0（**未回落 hljs**）。
- 着色正确：`ts-` span 落在 `.vv-code-line[data-line="200"]` 内，文本为该行首词 `SELECT`。
- 状态栏含「执行: 远程」；`.vv-status-engine-note` 精确为「语言 sql 本地无 grammar，已用远程 tree-sitter」；无 `.vv-error-card`。

**打红点**：baseLine 错回 0 → `renderCodeWindowed.ts:475` 命中 → 落 `hljsChunk` → `ts-` 计数 0 / `hljs-` 计数 >0 → 用例变红。

### 9.2 MDL-05 · 跨 store 同名路径不接管

**落点**：`apps/web/e2e/b-markdown-links-media.spec.ts`（MDL 域文件，续 MDL-05；现 MDL-01..04）。

**期望口径**（M8）：钉**构造性形态** —— resolver 与 opener 双侧都恒绑 `source.store`。

**装置**：第一次 `injectDir`（前缀 `bmd/`）→ store A：`a.md`（正文 `[same](./same.md)`），**不注入** `same.md`；第二次 `__vvOpenDirImpl`（前缀 `storeB/`）→ store B：`same.md`（正文「这是 store B 的同名文件」）。两次注入建**两个 store**（`packages/vviewer-core/src/tree/localFiles.ts:42` 的 id = `localfiles:${prefix}`，前缀不同即不同 store）。

**断言**：

- 点击链接 → `.vv-statusbar` 含「目标不存在：same.md」（`notice.openflow.relativeMissing`）。
- tab 计数与点击前一致；`tabNamed(page, 'same.md')` 计数 0。
- **页面无「这是 store B 的同名文件」文本**（防串 store 的硬判据）。
- `.vv-error-card` count 0。

**必须写进用例注释的三点**（勘察结论）：

1. 「不接管」当前由「resolver / opener 双侧都绑 `source.store`」保证，**不是**由 `RelativeLinkTarget.storeId` 保证 —— opener（`apps/web/src/lib/viewer.ts:306-312`）**完全不读** `target.storeId`。将来若引入跨 store 解析，会**静默把别的 store 的路径开到源 store**。
2. 本场景的前提是**源 store 缺该文件**；若 A、B 都有 `same.md`，行为是就近打开 A 的同名文件（不是 missing）—— 那种装置会绿但测的不是本条。
3. missing 文案取 `target.path ?? href`；解析失败（越根 / 纯锚）时退化为原始 href。本例为正常解析路径。

### 9.3 DM-13 (DIA-CHAIN-01) · 图表 math 无 krokiType 直落错误卡

**落点**：`apps/web/e2e/b-md-diagrams-deep.spec.ts`（DM 域，现 DM-01..12 → 续 DM-13；编号理由见 M7）。

**源码锚**：`packages/vviewer-markdown/src/pipeline.ts:195-218`（`effectiveModeOf`；`:206/211/215/217` 四处 `type.krokiType ? 'kroki' : 'source'`）、`:415-584`（`renderDiagramBlock`；`:563-582` 的 local 分支；**`:578-581`** 是「无 krokiType → `classList.add('md-diagram-error')` + `textContent = source`」）、`packages/vviewer-render-diagram/src/markdown/diagramEngines.ts:37-41`（`renderMathFence`：`katex.renderToString(source, {displayMode:true, throwOnError:true})`）、`packages/vviewer-render-diagram/src/markdown/diagrams.ts:57`（math 是注册表**唯一** `krokiType: ''` 的形态）。

**产品改动**（E7 的处置）：md 围栏域 math 的终态当前只有 `md-diagram-error` 类 + 源码原文，**无失败原因文案**，CSS（`packages/vviewer-markdown/src/markdown.css:71`）把它渲染成灰字等宽 `pre-wrap` —— 观感与源码块几乎一致。文件域的对应终态（`packages/vviewer-render-text/src/diagramFile.ts:442` / `:501`，`showSourceFallback` 在 `:377`，`reasonText` 在 `:152`）是**带原因的**。

→ **对齐文件域**：md 围栏域的 math 失败终态补失败原因文案（`reasonText(e)` 形态）+ 错误卡视觉（不回落源码块）。

**装置**：

- 内容型失败（**零 mock**，照 `packages/vviewer-markdown/test/pipeline.diagrams.test.ts:134-143` 的先例）：```math 围栏 + `\notacommand` → katex `throwOnError` 抛 ParseError。
- `context.route` 拦 `kroki.io` 计数（证明零外呼）。
- 无需注入 settings（math `defaultMode='local'`、`local=true`）；**web 端未注入 `allowRemote`**（该契约只在 vscode webview 用）→ 不走 `:571` 外联闸分支。
- 路径 B（拦 katex chunk 让 `import('katex')` reject）**不用**：katex 是同源 chunk，`page.route` 对经 SW 的同源 chunk 拦截不可靠（DM-03 注释已记）。

**断言**：

- `wrapByLang(page,'math').locator('.md-diagram-view.md-diagram-error')` 可见。
- **失败原因文案在场**（本轮新增的产品改动面）。
- `.md-diagram-view img` count 0（未回落 kroki img）。
- **kroki.io 请求计数 0**（链未发任何外呼）。
- `.md-diagram-source` 仍 hidden（未回落源码块）。
- `.md-diagram-toggle` count 1（仍可手动切源码；用于区分「不回落源码块」与「没有源码」）。
- `.vv-error-card` count 0（md 围栏域终态是图内错误块，不是全局错误卡）。

---

## 10. P5：组三 SW 产物层 + 打包契约（4 条）

### 10.1 抽出共享 helper

`apps/web/e2e/b-sw-runtime-cache.spec.ts` 内有三段**纯函数**副本可零改动抽出：`parseRoutes`（`:340-411`）、`resolveRoute`（`:413-424`）、`literalPrefix`（`:431-445`）、`RouteRow` 类型。

**新建** `apps/web/e2e/sw-route-helpers.ts`（**不带 `.spec.`** → Playwright 默认 `testMatch` 不收 → 不影响 `--list` 的 files 计数），原样迁入。

**口径冲突消解**：`docs/e2e/save-as-pipeline.md:92` 写「本域不抽公共 helper 文件（域间文件互斥约束）」，而 `b-stream-resilience-helpers.ts`（三域共用）+ `docs/e2e/code-scan-resilience.md:72` 明确「共享 helper」是既有形态。**按后者执行**（共享 helper 合法），并在 `docs/e2e/README.md` 与新域文档里写清「helper 非 spec 文件，可跨 spec 导入；spec 之间不可互导」。同时由 M15 的 eslint 守卫把「spec 之间不可互导」机器化，消除歧义。

**`parseRoutes` 静默失配的加固**：解析产物里 `registerRoute(` / `cacheName:"` / `CacheableResponsePlugin({statuses:[` 三种字面量形态 → workbox 升级改压缩形态 → 解析器静默失配（失效模式是「解析到 0 条路由」而非明确报错）。新 helper 在 `parseRoutes` 返回 0 条时**显式抛错**。

### 10.2 SWR-ROUTE-11/12 · 档位 × SW 路由归属

**落点**：`apps/web/e2e/b-sw-runtime-cache.spec.ts`（追加）。

**产物形态**：`apps/web/build/sw.js` 是 workbox 压缩产物，缓存族名形如 `cacheName:"vv-grammars-0.1.0-ht9x8"`。

**关键约束**：`BUILD_REVISION` **不是 git hash** —— `apps/web/vite.config.ts:38` 是 `${pkg.version}-${Math.floor(Date.now()/60_000).toString(36)}`（分钟精度 base36）→ 每次构建 REV 都变 → **断言不能硬编码 `0.1.0-ht9x8`**，必须用族前缀正则（`^vv-grammars-.+$`）。

**命题重定义（M19 / E10）**：workbox 的 `RegExpRoute.match()` 要求正则对 `url.href` 的匹配 **index === 0**（helper 的 `resolveRoute` 已忠实镜像该语义，`b-sw-runtime-cache.spec.ts:413-424`）。grammar 路由的 pattern 是 `/\/grammars\/.*\.wasm$/`（`apps/web/vite.config.ts:692`，**不锚 host**）→ 对**跨域** URL（`https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`）匹配位置非 0 → **不命中任何 SW 路由 → 不入缓存**。

因此两条场景改成**「同源命中 / 跨域不命中」对照**：

| 编号 | 输入 URL | 期望 |
|---|---|---|
| **SWR-ROUTE-11** | 同源 `${origin}/grammars/bash.wasm` | `resolveRoute` 命中，`cacheName` 族前缀为 `vv-grammars-`（既有先例同款：`b-sw-runtime-cache.spec.ts:817` 已用 `${origin}/grammars/rust.wasm`） |
| | 跨域 unpkg 档 wasm URL（`cdnProfiles.ts:86-87` 的 `unpkgGrammarsBases` 形态） | `resolveRoute` 返回 `null`（不入 SW 缓存）—— **同时钉住「路径型规则不锚 host 但 workbox 要求匹配从 0 开始」这条语义** |
| | 跨域 cn 档 wasm URL（`cdnProfiles.ts:90-92` 的 `npmmirrorGrammarsBases` 形态） | 同上 `null` |
| **SWR-ROUTE-12** | `cdnProfiles.ts` 的 `resolveEnginesHost` / `resolveForeignAssetBase` 的 custom 档产出 `https://cdn.example.com/...` | `resolveRoute` 返回 `null`（在线直取不入缓存）；同源 `/grammars/` 仍命中 `vv-grammars-` 族 |

> **这不是把断言改弱，而是把命题改对**：初稿假设「四档 base 的 wasm 都进 `vv-grammars-` 缓存」，实测 workbox 语义下跨域 URL **根本不入缓存**。按初稿写，断言会恒为空（既不红也不绿），正是本轮要杜绝的恒空断言。

两条均**纯产物层**、无网络、无浏览器。

**文档**：`docs/e2e/sw-runtime-cache.md` 场景表追加两行 + §4「什么产品改动会让它变红」表追加行；`docs/e2e/README.md` §2.1 表的 SWR 场景计数需订正 —— 该行现写 `SWR-ROUTE-01~07`，**已滞后**（spec 实有 ROUTE-01..12），本轮一并订正为真实计数。

### 10.3 顺带订正 · SWR-ROUTE-08 真网 URL 形态过时

`apps/web/e2e/b-sw-runtime-cache.spec.ts:712` 的 `https://unpkg.com/@bhxch/vviewer-grammars-full@0.1.1/grammars/bash.wasm` —— 两处偏差：**缺 `-p1` 后缀**（拆包后包名是 `${scope}/vviewer-grammars-full-p${i}`，`cdnProfiles.ts:26` 的 `GRAMMAR_PACK_NAME` + `:79-82` 的 `packGrammarsBases`）+ **带版本段 `@0.1.1`**（unpkg 档刻意不带版本，`cdnProfiles.ts:8-12`）。正确形态：`https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/bash.wasm`。

改一行 + 对齐 `:699` 的 test 标题（现标题写「拆包档位形态」但 URL 不是该形态 → 标题与实现不一致本身是隐性断言失效点）。

**注意**：拆包子包尚未发布 → 订正后的 URL 在真网几乎必然 404 → 该用例仍是永久 `test.skip` 软锚（`:716-719`）。本轮的订正价值在于**字面量与实现对齐**（标题与 URL 一致），不是让它变成可运行的真网断言。

### 10.4 PKG-01 · 每包 ≤50MB 实测

**源码锚**：`tools/grammar-builder/pack-npm.mjs:49`（`DEFAULT_PACK_LIMIT_BYTES = 50 * 1024 * 1024`）、`:301-308`（门禁第 1 段：单语言载荷超限整体抛错）、`:378-390`（门禁第 2 段：写盘后复核每包解包字节）。

**现状**：`tools/grammar-builder/test/pack-npm.test.ts` 的 482 行全是**合成夹具**（`fixture()` 造假 wasm 字节 + 假 manifest + 假 queries），零真实资产验证。

**真实资产**：本地 `apps/web/static/grammars/` 只有 lite 集（34 wasm / 47MB）；全量 301 语言需 ~2h 自建（`grammar.yml:33-49` 的 self-build，`timeout-minutes: 120`）。

**修法**（M11）：

1. 新增 `tools/grammar-builder/test/pack-npm.real.test.ts`（条件跳过）：`apps/web/static/grammars/manifest.json` 不存在或清单条目数 < 100 时 skip。断言：① 每包解包字节 ≤ 50MB；② 包数 ≥ 2；③ Σ 包字节 == 全量单包字节（守恒）；④ 每包 manifest 键集 == 包内 wasm 文件集。
2. 常态化守门：挂 `grammar.yml` 的全量 job（全量 wasm 在位处），跑 `pack-npm.mjs` 拆分 + 逐包体积门禁。

### 10.5 PKG-02 · 生成物缺失时 panic 文案

**锚点**（实测行号）：`server/core/build.rs:46-49`（`grammars-manifest.json` 缺失 → panic，含 `pnpm gen:sources` + `gen-sources.mjs --refresh` 双指针）、`:124-128`（queries 资产目录缺失 → panic）。移交文档给的 `:85` / `:116` 已漂移（`:116-122` 是 doc 注释）。全文件恰 2 处 `panic!`。

**修法**（M10）：新建 `tools/check-build-panic-msg.mjs`（仿 `tools/check-workflow-schema/check-workflow-schema.mjs` 的纯文本解析形态，零依赖）：

- 断言 `server/core/build.rs` 恰有 2 处 `panic!`；
- 每处含 `pnpm gen:sources` **与** `gen-sources.mjs --refresh` 双指针；
- 每处含「不入库」语义词。

挂 CI：`ci.yml` 的 `web` job（lint 之后）或 `rust` job 前置。配套 vitest（照 `tools/check-workflow-schema` 的测试形态）。

**为什么不做 Rust 单测**：`build.rs` 是构建脚本，panic 发生在**编译期**，crate 根本编译不出来 → `#[should_panic]` 无法覆盖。仓内唯一的 `#[should_panic(expected=…)]` 先例在 `server/core/src/health.rs:192`，不适用于构建期。

---

## 11. P6：组四平台侧与构建链（5 项）

### 11.1 e2e-server 接 CI

**现状**：`apps/web/e2e-server/` 18 个 spec（**94 个用例**，实测口径 `npx playwright test --config playwright.server.config.ts --list` → `Total: 94 tests in 18 files`；源码里 `test(` token 出现 101 处，含 `test.skip` / `test.fixme` / `test.describe` 等非用例调用——**两个口径不同，勿混用**），**完全不在 CI 拓扑内**。`ci.yml` 六个 job（`web` / `vscode` / `rust` / `e2e-prep` / `e2e` / `e2e-report`）无一跑 e2e-server。

**修法**（M12 + E13/E14）：

1. **二进制路径 env 化**（三处，缺一即 job 红）：
   - `apps/web/playwright.server.config.ts:22` 的 `const BIN = join(repoRoot, 'server/target/release/vviewer')` → 读 `process.env.VV_E2E_SERVER_BIN`（缺省仍指 release，**本地行为不变**）。
   - `apps/web/e2e-server/fixtures.mjs:11` 同款。
   - **`apps/web/e2e-server/b-media-office-viewer.spec.ts:34-37`** —— 它在缺件时 **throw（不是 skip）** → 也必须读同一 env。
2. **server config 补 reporter**：`playwright.server.config.ts` 现**无 `reporter` 键**（全文 44 行）→ 只设 `PLAYWRIGHT_BLOB_OUTPUT_DIR` 不产出 blob。补 `reporter: process.env.CI ? [['blob'], ['line']] : 'line'`（形态照 `apps/web/playwright.config.ts:14`）。
3. **`e2e-report` 的聚合门要改**（E13）：`e2e-report` 的 `needs: [e2e]`（`ci.yml:441`）+ `if: ${{ !cancelled() && needs.e2e.result != 'skipped' }}`（`:442`）→ 新 job 不在 needs 里，blob 永不被下载。改为 `needs: [e2e, e2e-server]`，`if:` 表达式重做为「两个上游都不是 skipped/cancelled」且「任一失败也聚合」（保住 `ci.yml:442` 注释记的「失败也聚合」意图）。
4. **不跑 consumer 检查**（E14）：`tools/check-e2e-surfaces.mjs --stage=consumer` 要求全部 10 个 `CONSUMER_SURFACES` 在位，含 `apps/web/.svelte-kit/output/**`（artifact `e2e-web-build`）与 `apps/web/e2e/fixtures/corpus/manifest.json`（artifact `e2e-corpus`）。e2e-server 的 18 个 spec 只 import node 内建模块与 `../e2e/tabbar-menu`（已逐文件核对）→ **不需要**这两个 artifact，也不需要 `e2e-repo-tree`。该 job 改为只断言所用二进制在位（`test -x "$VV_E2E_SERVER_BIN"`）。
5. **`ci.yml` 新增 job `e2e-server`**（`needs: [web, e2e-prep]`）：
   - `pnpm install --frozen-lockfile`（**必做**，现有 job 都做）。
   - 下载 `e2e-web-static`（→ `apps/web/build`）+ `e2e-server-bin`（→ `server/target/debug/vviewer`）。**artifact 上传会丢 unix mode bit** → 必须 `chmod +x`（照 `ci.yml:382-384` 的既有做法）。
   - `playwright install --with-deps chromium`（照 `ci.yml:404-407`）。
   - 跑 `pnpm --filter web exec playwright test --config playwright.server.config.ts`，env 设 `VV_E2E_SERVER_BIN` 指向 debug 二进制 + `PLAYWRIGHT_BLOB_OUTPUT_DIR`。
   - blob 上传为 `blob-report-server` → 被 `e2e-report` 的 `pattern: blob-report-*` 纳入（需配合第 3 条改 `needs`/`if`）。
6. `apps/web/tsconfig.e2e.json:22` 的 `include` 补 `playwright.server.config.ts`（现未被类型检查）。
7. **用例守恒**：`e2e-list-guard.mjs` 的 `SHARD_COUNT = 4` 与默认 config 只覆盖 `apps/web/e2e` → e2e-server 不在守恒面。若要纳入需另开一条 baseline 口径（独立 config 的 `--list`）→ **本轮不做，登记为遗留 L4**。

**已知风险**：M12 的方案**不新增** artifact（复用已有 debug），构建成本零增量；上传成本与现状持平。

### 11.2 VSCode webview e2e（零 e2e → 首个冒烟）

**可行性判定**：**可行，成本低**。

- 产物 `apps/vscode/dist/webview/main.js` 是 ESM（1.05MB + ~120 个 chunk，chunk 以相对路径引用）→ 静态伺服整目录即可。
- `acquireVsCodeApi` 是**裸全局标识符**，只在 webview 侧引用（`apps/vscode/src/webview/main.ts:43/50`；宿主侧零引用）→ 桩只需覆盖 webview 侧。桩必须返回**同一对象**（`main.ts:48` 注释「只能取一次」）。
- 启动链：`acquireVsCodeApi()` → `new Shell({root: document.getElementById('vv-root')})` → `new HostBridge({api})` → `bridge.ready()` → **等宿主 `init` 消息** → `onInit()` → `applyTheme` / `injectKatexCss` / `startHighlight` / `assemble` / `rerender`。
- 协议：`apps/vscode/src/host/protocol.ts` 的 `HostToWebview.init` 变体（`:113-114` 起，含 `doc` / `theme` / `settings` / `assets`（`:56-88`，**11 个 URL 字段 + 1 个非 URL 的 `grammars` 表**）/ `toc`）。

**覆盖面**（M13：只覆盖 webview 侧）：

- `apps/vscode/src/webview/assemble.ts`（九渲染器 + 十一 setter 接线）
- `apps/vscode/src/webview/toc.ts`（toc 侧 / 默认折叠设置项接线）
- `apps/vscode/src/webview/highlight.ts`（hljs / plain 档显式解绑 attach）
- `apps/vscode/src/webview/diagramGate.ts`（`allowRemote` 逐语言 `modeOf` 映射）
- `apps/vscode/src/webview/links.ts`（相对链接 host 往返 + 外链拦截通道）

**最小装置**：

- `apps/vscode/playwright.config.ts`（`testDir: './e2e'`，`workers:1`，webServer 起静态伺服 `dist/webview/` + 夹具页）。
- 夹具页 HTML：`<div id="vv-root"></div>` + `<script>window.acquireVsCodeApi = () => stub</script>` + `<script type="module" src="/main.js">`。
- `init` 消息用 `highlightEngine: 'plain'`（`protocol.ts:23`）→ 跳过 tree-sitter worker 与 wasm 依赖；`diagramMode: 'off'`（`:25`）→ 跳过 diagram wasm。**首版不必伺服 grammar lite 集与 `tree-sitter.wasm`**。
- `init.assets` 的 URL 字段全部改写为 `http://127.0.0.1:<port>/...`（注意 `grammarsBase` / `queriesBase` / `runtimeDir` 语义是**目录**）。

**工程改动**：

- `apps/vscode/package.json` 加 `@playwright/test` devDep（当前无）→ **必须重新生成 `pnpm-lock.yaml` 并提交**，否则 CI 的 `--frozen-lockfile` 安装直接红。
- `apps/vscode/dist/webview` 登记进 `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES`（**当前 10 条里无任何 vscode 条目**）+ **同步** `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts:124-134` 的硬编码路径集合锁（只改 `.mjs` 不改 `.test.ts` → vitest 红）。

**CI 接线**：`ci.yml` 的 `vscode` job（`:98-124`）后加 e2e job。**必须先跑 `setup-grammars(languages: lite)`** —— `apps/vscode/build.mjs:174` 对缺失生成资产 fail-fast，没有 grammar 资产构建直接死。

### 11.3 weekly cache-bust job

**修法**（M14）：

- 新建 `.github/workflows/weekly-cache-bust.yml`，触发器 `schedule: [{cron: '17 4 * * 1'}]`（避开整点）+ `workflow_dispatch`。
- **不挂 `ci.yml`**：`ci.yml:17-19` 的 `concurrency.group` 用 `${{ workflow }}-${{ ref }}`，schedule 下 `ref` 是默认分支 → 与 PR 触发共用 group 会互杀。
- `.github/actions/setup-grammars/action.yml` 加 `inputs.cache-bust`（string），拼进 cache key（key 行在 `action.yml:57`）。**只在 `cache-bust` 非空时追加后缀**，避免使既有 key 全体失效一次。
  - 注意该 action 缓存 `apps/web/static/grammars` → 一次 bust 强制全量 301 语言重建（~2h）。
- job 内容：
  - `actions/checkout` + pnpm setup + `pnpm install --frozen-lockfile`
  - `uses: ./.github/actions/setup-grammars` + `with: languages: all, cache-bust: <时间戳>`
    - **`setup-grammars(languages: all)` 已经跑了 `build.mjs --self-build --all`**（`action.yml:87`）→ **不要重复跑**，这是初稿的错误。
  - `node tools/grammar-builder/gen-licenses.mjs`
  - 门禁：复刻 `grammar.yml:51-70` 的动态等式（wasm 数 + 失败数 == manifest 条目数）
  - `cargo test --manifest-path server/Cargo.toml --workspace full_registry_count_matches_manifest`（同 `grammar.yml:88-92`）
    - **必须先装 Rust 工具链**：`dtolnay/rust-toolchain@stable` + `Swatinem/rust-cache@v2`（照 `grammar.yml:97-99`），否则 cargo 直接不可用。
  - **PKG-01 拆包体积门禁**（§10.4）
- 失败通知：schedule job 失败默认只在 Actions 页面可见 → 加 `workflow_dispatch` 手动复跑 + job summary（沿用 `ci.yml:161-169` 的 summary 落法）。

### 11.4 两道新机器守卫（M15）

**① 场景编号唯一性守卫**：`tools/e2e-scenario-id-guard.mjs`

- **id 语法钉死**（初稿的正则太窄，会让守卫在半个仓上恒空）：本仓存在 **2 段**（`GIT-01`）、**3 段**（`ENG-RM-01`、`SWR-ROUTE-01`、`SWR-TABLE-01`、`SWR-MIRROR-01`、`SWR-EXP-01`、`SWR-CLEAN-03`、`PDFX-CARD-01` 等）两种形态，且分隔符混用 `· ` / `：` / `: `。
  - 提取规则：匹配标题开头的**大写字母数字连字符串 + 数字**（允许 2 或 3 段），再接可选的 `/子情形` 段。
  - 动态模板标题（如 `b-sw-runtime-cache.spec.ts` 里的 `test(\`${prefix}probe\`)`）**跳过**（不参与编号守恒）。
- **既有冲突登记为基线豁免**：`GIT-01`..`GIT-06`（`b-git-panel.spec.ts` 与 `b-git-remote-mounts.spec.ts` 双域；GIT-04 出现 3 次）→ 豁免清单写在脚本内，附出处注释；**新增冲突即红**。
- 形态照 `tools/e2e-list-guard.mjs`（baseline / check 两态动态采集，无硬编码数字）。

**② spec 互导禁令**：eslint `no-restricted-imports`（`group: ['**/*.spec.ts']`）覆盖 `apps/web/e2e/**` 与 `apps/web/e2e-server/**`。

- **必须同步** `tools/lint-selfcheck/test/lint-config.test.ts` 的 fixtures 断言（`frontend-conventions.md` §3.5「改 eslint.config.js 必须同步 fixtures 断言并跑本测试」）。
- 落点：`eslint.config.js` 的 e2e 块（`:226-231`）。

### 11.5 构建链契约脚本

- `tools/check-build-panic-msg.mjs`（§10.5）。
- `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 同步（新增 `apps/vscode/dist/webview`）+ `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts:124-134` 的路径集合锁同步。
- `tools/e2e-list-guard.mjs` 的守恒口径**不受**本轮新增用例影响（baseline 同次运行自采自比，无硬编码数字）。

---

## 12. 遗留与登记项（本轮不做，明确留档）

| # | 内容 | 出处 | 建议 |
|---|---|---|---|
| L1 | **包内中文的其余族**（**2026-11-21 回填**：渲染器 `label` 族的**内置 9 个**已解，见下）：① **未键化的 label 族**——图表 / markdown / pdf / jsonl 等渲染器（label 本身为通行专名或英文，见 `rendererLabels.ts` 注）+ core `error` 渲染器的 `label: '错误'`（未进注册表 → 不上屏）；foreign 20 组**早已**经 `foreignRenderers.ts` 的 `FOREIGN_LABEL_KEYS` 键化 ② hex / jsonl / pdf / office / media / archive / markdown / highlight 的内部 UI 与 message 族 ③ core `remote.ts` / `compute/*` 的错误 message 族 | §8.4 的扫描 | 独立一批。**渲染器 label 族（内置 9 个）已于 2026-11-21 在 apps/web 装配层键化**（`apps/web/src/lib/rendererLabels.ts`：内置 9 个渲染器 id → `viewer.renderer.*` 目录键 + `get label()` getter；装配点 `apps/web/src/lib/viewer.ts:98` 的 `registry.install`；commit 42a50e7）——**包内中文字面量保留为包独立消费的缺省**（依赖方向不反转），故 L1 剩余项不再含该族；其余项仍按「独立一批」处置。正解先例：`foreignRenderers.ts:332` 的 `FOREIGN_LABEL_KEYS` + `get label()` getter 形态 + `foreignRenderers.test.ts:136` 源码锚。**【终态 2026-11-29：已清零】**L1-L9 收官批 T8–T14 落地（commit 64ac9a1..92f0783）：族① vscode label 键化接线（`withLocalizedLabel` + catalogs 补 `viewer.renderer.*` 9 键）；族③④ 部件文案 setter 化 + 双端 `PipelineUiTexts` 注入（族② message 随 L6 直接结构化形态落地，中文文案只进目录不再存在于包源码）；族⑦ console 改英文缺省不上键；另补 code 视图扫描面（setCodeUiTexts，92f0783）。回归由 L2 门禁拦（见下行） |
| L2 | **`packages/**` 不在 CJK lint 面**（`eslint.config.js:239-248` 块 A 只作用 `apps/web/src/lib/**`）→ 包内中文能长期存在的根因 | 扫描注 | 可给 `packages/*/src/**` 加一条「只拦新增中文文案」的门禁；本轮不做（会一次性把 150+ 处存量打红）。**【终态 2026-11-29：已落地】**L1/L6 存量清零后拦 packages 全量：eslint.config.js 新增 `files: ['packages/*/src/**/*.{ts,svelte}']` 块，`no-restricted-syntax` 复用块 A 的 `cjkLiteral`/`cjkTemplateElement` selector（`\u` 转义天然豁免；数据值豁免走行级 disable + 登记注释正道）；lint-selfcheck 加「packages 面 fixture 必命中 + 合法面不误伤」双件。commit e9e1114 |
| L3 | **树源行错误详情的「重试」按钮** | §7.3.3 | 需扩 core `TreeStore` 接口（无 reload 语义），独立设计。**【终态 2026-11-29：已落地，未扩接口】**原判「需扩 TreeStore 接口」被推翻——复用既有 `refreshPaths → treeKey → {#key}` 整树重建通道（TabBarMenu「刷新当前文件」同源），effect 重跑成功即 `clearSourceError`；按钮落 FileTree 详情块 actions 区。commit c1b2926 |
| L4 | **e2e-server 纳入用例守恒口径** | §11.1 | 需另开一条 baseline 口径（独立 config 的 `--list`）。**【终态 2026-11-29：已落地】**`tools/e2e-list-guard.mjs` 扩 single-config 模式（`SHARD_COUNT = 4` 旁增 `{shardCount:1, total, shards:{solo:...}}` baseline 形态，baseline/check 按类型分派，dd4ff1f）；ci.yml e2e-server job 加 baseline 采集 + check 两步、根 package.json 补 `test:e2e-server` script（本地可跑齐 CI 同款命令，8b05d79）；口径 = 18 spec / 94 用例（`--list` 实测） |
| L5 | **GitLab 凭据匹配面与身份面的口径分裂**（`mountsSync.ts:413-422` 原文 trim 比对 vs `directGit.ts:360-366` 归一 → `https://gitlab.test` vs `gitlab.test` 不命中） | 移交决策 d1 | 改匹配面会改记录面 `credentialKey` 值形态，需迁移既有记录。**【终态 2026-11-29：已落地，不做迁移】**原判「需迁移既有记录」被推翻（用户拍板）——host 归一扩至凭据匹配面与落库键（`resolveGitCredential` + credentialKey 上新形态），老 IndexedDB 记录失配即作废、不迁移、不做双形态兼容读。commit 9e9480b |
| L6 | **core 错误抛错形态结构化**（错误码 + 参数，取代「抛出时刻拍平成字符串」） | §7.2 | 常驻面因此只能承载文案；结构化后可做码化徽标与诊断导出。**【终态 2026-11-29：已落地】**L1-L9 收官批 T1–T7 落地（commit 55159f1..3f5ae5f）：per-package 自持码清单（`X_ERROR_CODES` + `isXxxError` + 裸 Error 挂 `code`/`params`，gitWorker 范式）；core 翻译缝 `setCodedErrorText`（55159f1）——`errorMessageOf` 内消费、键缺/缝未注入回落 `e.message`；双端（apps/web / vscode）各自注入目录同键、vscode ~90+ 键随批落地；M21 判定剔除面（启动期断言 / 纯 console / 测试文件）不收；M23 缝废除面（经 throw 链 16 处 seam 废除，直接上屏 27 条保留）；树面 catch 对接（M39）与 worker 执行面枚举扩帧（M40，compute/search 折叠面 3f5ae5f） |
| L7 | **`.vv-mm-item` 行内展开的视觉细节** | §7.3.4 | 实施时按实际渲染微调，不在设计阶段定死。**【终态 2026-11-29：已落地】**MountsManager scoped 样式块观感协调（纯样式，无逻辑改动）。commit bb754f3 |
| **L8** | **树节点级展开失败的常驻面** | M17 / E9 | 源级已覆盖红线；节点级需在 `TreeNodeRow` 侧做徽标 + 详情，并扩独立 axe 态。**【终态 2026-11-29：已落地】**sourceErrors 键统一复合形态 `${storeId}\u0000${path}`（值加 `path` 字段，源级空串；导出 `sourceErrorOf` / `nodeErrorOf` helper，commit 615e150）；TreeNodeRow 徽标 + 行内详情常驻面（commit 0215f0c）；节点详情 id 分隔符订正 `':'`（encodeURIComponent 歧义修复，commit b894dcb）；axe 新增「节点详情展开」扫描态、用例落 TSE 域（mock 装置复用 MMX 回调式形态） |
| **L9** | **跨域 CDN 档的 grammar wasm 不入 SW 缓存**（workbox RegExpRoute 的 index===0 约束） | M19 / E10 | 这是 workbox 的既定语义，不是缺陷；但「CDN 档的 grammar 无离线能力」是产品事实，值得在设置面板的档位提示里点明。**【终态 2026-11-29：已修，裁决翻转】**原「不是缺陷、加提示」建议被推翻（2026-11-28 设计稿 §3 用户拍板：**进缓存，消除缺陷**，提示文案不加）——`vite.config.ts` 新增 `GRAMMAR_CDN_RUNTIME_CACHING` 锚 host 专用路由三组（unpkg/cn 逐包 + default 档 env 逐基，`^https://` 全字面前缀 + `.wasm` 判别，置于 jsdelivr 通配之前防截胡），CacheFirst 共享 `vv-grammars-<REV>`，latest 漂移以 BUILD_REVISION 轮换为限，custom 档维持在线直取。commit 3bb4ab9；锚面：SWR-ROUTE-11 翻转（跨域命中同族）/ ROUTE-12 补 grammars custom 负对照 / ROUTE-13 零外网活体（断网取回），域文档终态见 `docs/e2e/sw-runtime-cache.md` |

---

## 13. 门禁与验收

### 13.1 每阶段的门禁

```
pnpm run lint                 # eslint 全仓，0 错
pnpm run typecheck            # tsc -b + svelte-check，0E0W
pnpm vitest run               # 全量 vitest（含 i18n 聚合机检、对比度机检、lint 自检）
node .temp/e2e-gate/run.mjs --label <L> --spec e2e/<f>.spec.ts --no-build   # 定向
node .temp/e2e-gate/run.mjs --label <L> --no-build                           # 全量（~17min）
```

**纪律**：

- 门禁**必须串行**（4173 端口 + `apps/web/.svelte-kit/output` + `apps/web/build` 独占）。
- 构建必须用 `pnpm --filter web build:e2e`（裸 `build` 冲掉 CDN 注入 → GRF / CDPX 域假红）。
- **先跑 `pnpm gen:sources`**（否则 BND-09 恒红）。
- 完整日志落 `.temp/e2e-gate/logs/<label>.log`（不入库）。
- **`.temp/e2e-gate/run.mjs` 是本机不入库的工具**（`.temp/` 在 `.gitignore:2`）→ 干净克隆没有它；CI 走自己的 `playwright test` 路径，**不要**把该脚本当作仓库资产依赖。
- CI 实跑在 P6 收口（`e2e-server` job / weekly job / vscode e2e job 只在 CI 能验）。

### 13.2 用例清单守恒

`cd apps/web && npx playwright test --list --reporter=list` → 期望 `Total: <N> tests in <M> files`。

本轮新增用例数（设计期估算，实施时以 `--list` 实测为准）：

| 阶段 | 新增用例 | 备注 |
|---|---|---|
| P1 | 0（**全部是翻转既有断言**） | 但新增若干 vitest / 源码锚单测 |
| P2 | +5（TSE-01..05）+ axe 1 态 | 新域 `b-source-error-surface.spec.ts` |
| P3 | +10 | TOC 3 + TP 2 + SC 2 + I18N 3 |
| P4 | +3 | ENG-RM-02 + MDL-05 + DM-13 |
| P5 | +2 | SWR-ROUTE-11 + SWR-ROUTE-12（另有 SWR-ROUTE-08 URL 订正） |
| P6 | +约 5 ~ 8（vscode webview 冒烟） | 独立 config（`apps/vscode/e2e`），**不计入** `apps/web/e2e` 的 files 计数 |

`tools/e2e-list-guard.mjs` 的守恒口径（baseline 同次运行自采自比，`Σ(四分片) == 全量`）**不受**新增用例影响 —— 但**新增 spec 文件必须模块可加载**（否则 `--list` 少文件 → 守恒红）。

### 13.3 域文档同步

每新增 / 翻转一个场景，同 commit 更新：

- 对应域文档（`docs/e2e/*.md`）：场景表 + 判据 + 「什么产品改动会让它变红」。
- `docs/e2e/README.md`：§2.1 的域索引与场景计数（**注意 SWR 行的计数本来就滞后，本轮一并订正**）。
- 翻转面必须在域文档里**显式列出**（D20 口径：SC-01 升级是有意翻转先例）。

### 13.4 提交粒度

按 AGENTS.md「原子化 + Angular 规范 + 及时 commit」：

- **每个缺陷一条 commit**（`fix(web): …` / `fix(core): …`），含产品改动 + 断言翻转 + 域文档更新。
- **每个组一条 commit**（`test(e2e): …`），含新用例 + 域文档。
- **每项 CI 接线一条 commit**（`ci: …`）。
- **每道新守卫一条 commit**（`feat(tools): …` / `chore(eslint): …`）。
- 调试中间态也 commit，不攒到最后。

---

## 14. 风险与已知难点

| # | 风险 | 影响 | 缓解 |
|---|---|---|---|
| R1 | D-1 的 fail-fast 让**干净克隆的 `pnpm build` 失败** | 开发体验突变 | 这是期望行为（明确的修复指引优于静默坏产物）。CI 各 job 均已先跑 `setup-grammars`；P0 复跑全量门禁时确认 CI 侧不受影响 |
| R2 | 包内文案 i18n 化触及 5 个包的公共面 | 跨包回归 | 缝形态严格照 `setRenderFailedText` / `directS3` 七条先例；包内**英文缺省**保持不变（独立消费方行为不变）；每包双面单测（core 英文缺省 / app 注入链渲染） |
| R3 | 错误卡 e2e 断言已在钉中文串 | 翻转面多 | 已逐条列出（`b-diagram-file.spec.ts:188`、`b-diagram-file-2.spec.ts:531` 等）；翻转面在提交描述里显式列举 |
| R4 | 常驻错误面引入新的 DOM 结构 | 可能撞 axe 或既有 e2e 选择器 | 详情块做成源行**子元素**（不打断 `.vv-tree-src + .vv-tree-group`）+ `flex-wrap` 换行（M18）；axe 新增「树 + 展开详情」扫描态，零违规硬断言 |
| R5 | ENG-RM-02 的装置比 ENG-RM-01 重一档（206 + compute body range + baseLine 三套语义） | 装置调试成本 | 复用 `b-stream-resilience-helpers.ts` 的 `serveSlice` 形态（只扩 `capabilities` / `computeLanguages` / `highlight` 三选项） |
| R6 | P6 的 e2e-server 接 CI 有**三处**二进制路径 + **聚合门** + **reporter** 三个易漏点 | 接线漏一处就 job 红 | 已在 §11.1 逐条列明（含 `e2e-report` 的 `needs`/`if` 改法） |
| R7 | VSCode webview e2e 是该 package 的**首个** playwright 装置 | 依赖 / config / lockfile / CI job 四处全新 | 覆盖面严格限定 webview 侧（M13）；`plain` engine + `diagram off` 避开 wasm 依赖；job 内先 `setup-grammars(languages: lite)`；`pnpm-lock.yaml` 必须重新生成 |
| R8 | 场景编号唯一性守卫的 id 语法定窄了会让守卫恒空 | 守卫形同虚设 | §11.4 已把 2 段 / 3 段两种形态与三种分隔符写进提取规则 |
| R9 | P6 的三个 CI job 只在 CI 实跑才可验 | 本地绿 ≠ CI 绿 | P6 收口必须实跑 CI（本仓有「CI-only 缺陷」前科：workflow schema 违规、生成物出库、匿名 API 限速、推送前门禁链未跑全） |
| R10 | 全量门禁 17min × 6 阶段 ≈ 1.7h 纯等待 | 墙钟时间 | 每阶段的定向门禁先跑（快速反馈），全量门禁只在阶段末 + 最终跑 |
| R11 | SWR-ROUTE-11/12 的初稿命题错误（跨域 URL 不入 SW 缓存） | 断言恒空 | 已在 M19 重定义为「同源命中 / 跨域不命中」对照，并留 L9 记录这条产品事实 |

---

## 15. 交还实施者的事项

以下留给实施者自行决定，设计阶段不定死：

- ENG-RM-02 的假服务器具体行数 / 列宽（只需 >2MB 且首词为 `SELECT`）。
- 常驻徽标的视觉细节（颜色 token、尺寸）——按 `docs/design/ui-design-system.md` 的既有 token 取用，不新造。
- 错误卡族 i18n 化的**具体函数签名**（照各包既有 setter 缝形态）。
- CJK 白名单的**具体元素选择器**（白名单按元素排除；实现者需定位上表 7 条各自的 DOM 落点）。
- 各域文档的措辞与分段（照该域既有文档的行文体例）。
- 各 commit 的具体标题（按 Angular 规范 + 仓库既有措辞风格）。
