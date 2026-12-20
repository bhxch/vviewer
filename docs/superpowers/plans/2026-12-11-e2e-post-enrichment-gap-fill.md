# e2e 补测批：022ff6c 补强批之后的变更面补测方案（2026-12-11）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为「上次大规模补全 e2e」（commit `022ff6c`，2026-11-19 补强批，8 域）之后的 260 个提交补上黑盒 e2e 覆盖——聚焦**新增或变动**的产品行为，尤其是 L1-L9 收官批的错误码化/i18n 注入缝带来的「en 侧零守卫」系统性缺口。

**Architecture:** 两段式。第一段是**差距测绘**（8 个变更簇并行，只读不改，产出缺口与候选用例清单 + 完整性批判）；第二段是**按簇实现**（每条用例一个 agent，落到既有 spec 文件并登记域文档），最后跑本地 e2e 门禁分诊。

**Tech Stack:** Playwright（chromium + mobile 双 project）/ TypeScript strict / pnpm monorepo。

**基线：** e2e 现有 **2116 用例 / 110 文件**；`022ff6c..HEAD` = 260 提交、436 文件。

---

## Global Constraints（每任务隐含）

1. **场景编号全局唯一**：`tools/e2e-scenario-id-guard.mjs` 判「同一编号出现在 ≥2 个 spec 文件即红」（既有 31 条真重号落 baseline 快照豁免）。新增编号不得与既有段冲突，也不得跨文件重号。
2. **既有编号段续用优先**：优先在既有域续段（CMP-12 / WSX-15 / ICON-10 / MEDIA-12 / I18N-18~21 / GITX-45…），不另起新段——除非该簇无合适既有域。
3. **断言可证伪**：负断言（无汉字 / 零命中 / 不含裸码）必须先有正向断言（面在场、文本非空）做防空断言——否则扫描面为空时「无汉字」恒真。
4. **零外网**：新增用例一律走 `page.route` / `context.route` mock，不依赖真网。
5. **门禁串行**：4173/4174 端口与构建目录独占，e2e 门禁不并行；构建走 `pnpm --filter web build:e2e`（**禁裸 build**——裸 build 会冲掉注入 env，使 SC-07 类断言恒红）。
6. **域文档同步**：每条新用例须在对应 `docs/e2e/*.md` 登记场景行；`docs/e2e/README.md` §2.1 索引表同步。
7. **提交纪律**：原子化 + Angular 规范；一个 commit 只做一件事。
8. **runes 强制**：本批只改 `.spec.ts` 与文档，不改 `.svelte`（如需改产品代码，遵循 AGENTS.md 的 runes 硬规则）。
9. **zh/en 目录值纪律（两处实测误改的教训）**：
   - **zh 目录值** = 被替换的中文字面量**逐字节等价**（L1 批铁律）。
   - **en 目录值** 必须是**英文译文**——**不得**把 zh 值拷进 en 目录。en locale 的零汉字断言（I18N 族）正是为此设的守卫。
   - **机检盲区**：`apps/web/src/lib/i18n/catalogs.aggregate.test.ts` 的五条断言只查 ①key 数 ②首段域纪律 ③zh/en **键集**相等 ④zh/en **占位符集合**相等 ⑤域文件集合——**不查 zh/en 文本差异**。故「en 值被改成中文」不会被任何既有门禁抓住，只能靠 e2e 的零汉字断言兜。
   - 本批实测误改两处（`errors.highlight.theme-type-invalid`、`errors.search.invalid-regex`）：实现 agent 把 zh 值拷进 en 目录以「对齐 zh 值」。**实现 agent 遇 en 侧零汉字断言失败时，正确处置是查 en 目录值是否被误改成中文，而不是改断言去迁就中文。**
10. **域文档 §1.1 锚点守卫成对登记**：`docs/e2e/i18n-locale.md` §1.1 表与 `apps/web/src/lib/e2eDocAnchors.test.ts` 的 `EXPECTED` 表**互为穷举**——新增文档锚必须同步登记期望表，否则守卫红。

---

## 1. 测绘结论：簇 1「错误码化与 i18n 注入缝」

来源：workflow `vviewer-e2e-gap-survey` 簇 `error-code-i18n`（14 缺口 / 9 候选），主会话逐条源码复核。

### 1.1 已核实为真的缺口（⭕）

| # | 缺口 | 源码依据 |
|---|---|---|
| 1 | `errors.search.invalid-regex`（全局搜索状态行）零覆盖 | `packages/vviewer-core/src/compute/search.ts:97`；zh `catalogs/zh-CN/errors.ts:228` / en `catalogs/en/errors.ts:201` |
| 2 | `errors.tree.remote-http-failed-path-hint`（误粘贴 API 端点提示）零覆盖 | `packages/vviewer-core/src/tree/remote.ts:231-235`；zh `errors.ts:197` |
| 3 | `errors.highlight.theme-type-invalid`（主题导入校验失败清单）零覆盖 | `packages/vviewer-highlight/src/vscode.ts:94`；zh `errors.ts:341` |
| 4 | `errors.archive.*` 全码族 en 侧零覆盖 | en `errors.ts:226`（`entry-encrypted`）；zh 侧仅一条部分匹配 |
| 5 | `errors.doc.docx-not-ooxml` / `errors.doc.pptx-invalid` 零覆盖 | `packages/vviewer-render-doc/src/errors.ts:24,27`；zh `errors.ts:306,307` |
| 6 | `errors.git.*` / `errors.s3.*` / `errors.dav.*` / `errors.tree.*` **en 侧零覆盖** | 全仓 e2e 无 en 错误文案断言；zh 侧逐字节密集 |
| 7 | `errors.compute.*` / `errors.search.http-failed` / `errors.dispatch.*` 逐字节正断言缺 | 选路失败 zh 侧只有负断言 |
| 8 | `errors.text.kroki-failed` / `kroki-official-failed` 只有 zh，en 零覆盖 | e437ea0 新增码 |
| 9 | `errors.media.decode-failed` / `svg-parse-failed` en 侧只负断言未逐字节 | en `errors.ts:77` 等 |
| 10 | `errors.card.openAsPlainText` / `openAsHex`（错误卡动作钮）en 侧零覆盖 | en `errors.ts:18,20,21` |
| 11 | 错误卡 meta 三片段（metaNoExt/metaExt/metaBinary）web+vscode **均不可达**（死代码） | `errorRenderer.render` 的唯一写入点未装配 → **非补测项**，改文档订正（I18N-08「meta 全项」表述偏宽） |
| 12 | `md.official-failed` 唯一可达路径 e2e 不可达 | **非补测项**，登记为不可达面 |

### 1.2 被剔除的伪缺口（❌）

**`git.not-found` 的 `{platform}` 占位泄漏无守卫** —— 伪缺口。`b-git-direct-stores.spec.ts` 的 GITX-06（`:970`）与 GITX-32（`:2146`）已逐字节断言
`GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）` 与 `GitLab 请求失败: HTTP 404（…）`——
zh 侧双平台均已守住。残余增量仅 en 侧（并入缺口 6）。

### 1.3 候选用例与裁决

| 编号 | 落点 | 观测行为 | 裁决 |
|---|---|---|---|
| CMP-12 | `b-compute-global-search-pureweb.spec.ts` | 非法正则 → zh 逐字节「无效正则表达式: [」 | ✅ 做 |
| I18N-20 | `b-i18n-locale.spec.ts` | en locale 非法正则状态行零汉字 | ✅ 做 |
| WSX-15 | `b-wsx-recovery.spec.ts` | base 带路径后缀 → 误粘贴提示上屏（判别点：独有的提示段） | ✅ 做 |
| ICON-10 | `b-icon-themes.spec.ts` | 主题 JSON type 非法 → 失败清单含 zh 校验文案 | ✅ 做 |
| I18N-18 | `b-i18n-locale.spec.ts` | en locale 主题导入失败清单零汉字 | ✅ 做 |
| MEDIA-12 | `b-media-office-viewer.spec.ts` | 伪 docx → `doc.docx-not-ooxml` 错误卡 | ✅ 做 |
| I18N-19 | `b-i18n-locale.spec.ts` | en locale 归档加密条目错误面零汉字 | ✅ 做（夹具体积待核，不可行则撤） |
| GITX-45 | `b-git-direct-stores.spec.ts` | ~~`{platform}` 占位守卫~~ | ⚠️ 改写为 **en 侧** 断言（zh 已覆盖） |
| I18N-21 | `b-i18n-locale.spec.ts` | en locale 错误卡动作钮逐字节英文 | ✅ 做 |

### 1.4 装置就绪性（已核实）

- 全局搜索：`.vv-gsearch-status`（`GlobalSearchPanel.svelte:257`，`aria-live="polite"`）；正则开关 `button.vv-gsearch-btn[aria-pressed]`（`:250`，`title='search.regexTitle'`）。
- 主题导入：`AppearanceSection.svelte:460` `input[type="file"][accept=".json,.vsix"]`（hidden）；失败清单通道 `:38 importErrors` / `:159` 写入。
- 远端源错误面：`.vv-remotesrc-error`（`RemoteSourceModal.svelte:272`，`role="alert"`）。
- 错误卡：`.vv-error-card` / `.vv-error-title` / `.vv-error-detail` / `.vv-error-actions`（`errorRenderer.ts:141-172`）。
- 渲染器偏好：`settings.rendererDefaults`（`apps/web/src/lib/rendererDefaults.ts`）。

---

## 2. 后续簇（测绘进行中，结论回来后追加本节）

待补：无（8 簇全交，共 **76 缺口 / 67 候选**）。

### 2.5 簇 5「代码高亮引擎与 tree-sitter 升级」测绘结论（7 缺口 / 6 候选）

**最有价值的缺口**——**CDN 直链版本段与实装版本的一致性零锚**：`DEFAULT_RUNTIME_DIR` 只是字符串常量（`packages/vviewer-markdown/src/highlightDefault.ts:57`），无任何断言校准其版本段与实装的 web-tree-sitter 版本一致，也无断言该 URL 真网可达。0.25→0.27 这次改名正是此类静默失效的原型——版本段与文件名一旦脱钩，外部消费者会在 `createEngine` 的 catch 里**静默降级 hljs**，仓内无人察觉（既有 SWR-ROUTE-05/06/08..13 的真网锚只覆盖 grammar/引擎/foreign 资产，不含运行时自身）。

**其余缺口**：运行时 wasm 的「旧名残留」负向面无锚（CI 缓存事故原型：旧 key restore 会把 0.25 的 `tree-sitter.wasm` 放回 `apps/web/static/`，SvelteKit 静态目录自动拷贝 → 产物里新旧两个 runtime 并存）；运行时 wasm 404 的 init 失败诊断无锚（e2e 只毒化 worker chunk `/ts-worker*`，无一处把运行时 wasm 拦成 404）；「部分结果转失败」只有 vitest 层证据、浏览器侧无黑盒锚（半截高亮的用户可见形态无断言）；护栏契约（progressCallback 的 bool 取消语义，`.d.ts` 误声明为 void）浏览器侧无锚；vscode 侧 tree-sitter 档位零 e2e（`apps/vscode/e2e` 只跑 `highlightEngine:'plain'`，不起 worker、零 wasm 依赖）；0.27 运行时下 scanner 语法（vue/cpp）实际渲染形态无端到端锚（vue/cpp 不在 CI web 侧 11 语集内 → 依赖它们的断言在 CI 与本地形态不同）。

**候选裁决**

| 编号 | 落点 | 观测行为 | 裁决 |
|---|---|---|---|
| WTS-01 | 新建 `b-highlight-runtime-upgrade.spec.ts` | 默认围栏高亮的 CDN 直链版本段与实装 web-tree-sitter 版本一致，0.27 配对 URL 真网命中、跨版错配 404 | ✅ 做（**最高价值**：静默降级的唯一防线） |
| WTS-02 | 同上 | 运行时 wasm 404 → worker init 失败诊断点名更名后的 `/web-tree-sitter.wasm`，渲染端退化为 hljs 兜底而非卡死 | ✅ 做 |
| WTS-03 | 同上 | 旧名 `tree-sitter.wasm` 不再以 wasm 形态对外提供（构建产物与 SW 路由表均只认新名） | ✅ 做（纯产物层，零外网） |
| WTS-04 | 同上 | 病态查询下护栏生效——要么整文件转失败走 hljs 兜底、要么交付完整高亮，**绝不出现半截高亮** | ✅ 做（部分结果转失败的浏览器侧锚） |
| WTS-05 | 同上 | 0.27 运行时下 C/C++ scanner 语法（vue）在场时的实际渲染形态（缺席则跳过） | ⚠️ 缺席即 skip，CI 与本地形态不同 |
| WVS-01 | 新建 `apps/vscode/e2e/webview-tree-sitter.spec.ts` | vscode webview 走 tree-sitter 档位时更名后的 runtime wasm 被命中，引擎徽标为 tree-sitter 而非降级 | ⚠️ 需 vscode 套件独立产物面，本批降级 |

### 2.6 簇 7「挂载与 Git 直连树的错误结构化与凭据面」测绘结论（14 缺口 / 10 候选）

**最有价值的缺口**——**en locale 下 tree/直连族 38 个目录键的「渲染」零 e2e 断言**：`'request failed: HTTP'` / `'S3 request failed'` / `'WebDAV request failed'` / `'Virtual-host addressing'` 等在 `apps/web/e2e/*.spec.ts` **全域 0 命中**（I18N-08/10/18/19/20/21 覆盖的是 dispatcher/主题/归档/搜索族，不含 tree/直连族）。而 `apps/web/src/lib/i18n/core.ts` 的 `lookupMessage` 在 en 缺键时**静默回落 zh-CN**——en 侧目录键被删/改错/漏翻译，界面回落中文而零 e2e 报警。

**其余缺口**：直连族（git/s3/dav）「裸码不得上屏」负断言缺席（全仓仅 WSX-15 对一码做了 `not.toContain(code)`；message 兜底 = code 是 c5eda4a 的核心契约，目前只有前缀级正向断言兜底）；`s3.virtual-host-invalid`（二级守卫）零 e2e（4 类 endpoint 走此码，e2e 只覆盖一级守卫 `s3.virtual-host-ip`）；`dav.cors-failure` / `git.github-cors-failure` 零 e2e；直连族文案只断言到前缀、尾部可操作引导段改错不翻红；挂载行行内详情块零 e2e（与 TSE-03 的树源级复制钮是**不同目录键、不同 DOM 宿主、不同 id 段**）；凭据**落库键**的归一形态直读缺席（GITX-44 只断言老形态不迁移，归一形态新建条目的落库 id 与 `credentialKey` 无直读断言）；通配凭据的**跨拼写**命中零 e2e；quickOpen 对**直连族**源的失败文案零 e2e（QO-01..04 全是成功路径）；quickOpen **外层** catch 仍用裸 `err.message`（与 3f032f3 的内层 seam 化口径不一致，无黑盒锚）；超时族零 e2e（30s 真实等待成本高）；`git.not-found` 的 `{platform}` 槽英文值零断言、「漏传 platform 时 interpolate 保留 `{platform}` 字面」这一可观测不变量无负断言。

**候选裁决**

| 编号 | 落点 | 观测行为 | 裁决 |
|---|---|---|---|
| GITX-45 | `b-git-direct-stores.spec.ts` | GitLab 凭据「落库键归一 / 展示面原文 / 直连记录 credentialKey」三面一致（直读 IndexedDB） | ✅ 做 |
| GITX-46 | 同上 | 通配凭据跨拼写命中（条目 `gitlab.test` + owner=`*` ↔ 挂载 `https://gitlab.test/`） | ✅ 做 |
| GITX-47 | 同上 | GitHub 直连网络不可达 → `git.github-cors-failure` 特征化文案（整段逐字节 + 裸码负断言） | ✅ 做 |
| MMX-18 | `b-mounts-direct-stores.spec.ts` | S3 virtual-host 非法主机名（4 类 endpoint）→ 寻址配置错误、请求从未发出、非 CORS 文案 | ✅ 做 |
| MMX-19 | 同上 | WebDAV 直连网络不可达 → `dav.cors-failure` 特征化文案（不误报 401、不出裸码） | ✅ 做 |
| MMX-20 | `b-source-error-surface.spec.ts` | 挂载行行内详情块（探测失败留痕）+「复制详情」钮反馈链 | ✅ 做（**补上第二批未覆盖的挂载行详情块面**） |
| MMX-21 | 同上 | 挂载行详情块「新的失败留痕不自动重开」（留痕时刻语义，与树源级自动重开刻意分歧） | ⚠️ 低优先，与 MMX-20 同批落 |
| QO-05 | `b-quickopen-multisource.spec.ts` | quickOpen 对直连源的失败降级文案（`errors.git.*` 译文 + `{count}` 槽 + 非裸码） | ✅ 做 |
| I18N-22 | `b-i18n-locale.spec.ts` | en locale 直连族错误卡英文渲染（GitLab 404 / S3 403 逐字节 + 无汉字 + 非裸码） | ✅ 做（**直连族 38 键 en 侧零守卫的系统性缺口**） |
| I18N-23 | 同上 | en locale 挂载面板探测面 + 行内详情块 + 复制钮无汉字（`mounts.probe.*` 族） | ✅ 做 |


### 2.3 簇 3「树源错误常驻面与节点级展开失败」测绘结论（13 缺口 / 10 候选）

**最有价值的缺口**——TSE 域的**留痕契约**几乎全无黑盒锚：
- **节点级徽标的触控目标尺寸零断言**（源级在 TSE-01 有「渲染盒 ≥24×24 + toHaveCSS 24px」双读，挂载级在 TSE-05 有 ≥24px；节点徽标虽在 0215f0c 内即按 24px 写入 CSS，但尺寸回退到 16×16 不会让任何用例翻红）。
- **节点级详情块的复制钮从未被点击**：`copyText` helper（fea421f）的第三条消费路径零断言——「复制详情→已复制→1.5s 复原→clipboard 不可用→复制失败」全链、复制落点内容应为**节点级**文案而非源级文案，均无断言（源级同类行为在 TSE-03 覆盖）。
- **同源多节点留痕并存互不覆盖零断言**（615e150 复合键 path 段隔离）：TSE-07 只造一个失败节点，无法区分「按 path 分键」与「单键覆盖」。
- **节点级「同节点再次失败 → 详情块收起」零断言**（节点级 detailOpen 记留痕时刻，新失败换 at → 时刻对不上 → 详情不自动重开；与源级 C5 自动重开形成**对照语义**）。
- **「重试成功后跟随信号弃位」（discardRetryFollow）零断言**：重试成功 → 之后由无关通道引发的失败应「徽标复现但详情不自动重开」——该路径正是信号残留会「让后续无关失败凭空自开」的防线。
- **整树重建后源级留痕被清、节点级留痕保留的不对称零断言**（源级成功即清；节点级只在「该节点加载成功」或「源移除」时清 → 刷新后未展开的失败节点行仍带徽标）。
- **挂载行「一次成功探测即复位」零 e2e 断言**（目前只由 `mountsManager.test.ts` 单测承担）。
- **挂载行状态徽标的行内错误详情块零断言**（bb5fde7 新增，TSE-05 从未点开状态徽标）。
- `.vv-error-card--inline` 的 **box-sizing 清偿零断言**（62c66cc 右缘不溢出宿主行框约 7.4px 的几何回归不可见）。
- 详情块 `aria-live="polite"`、节点失败行 `.vv-tree-node-failed` 失败态 class 零断言。

**候选裁决**（落点均为 `b-source-error-surface.spec.ts`，续 TSE- 段）

| 编号 | 观测行为 | 裁决 |
|---|---|---|
| TSE-09 | 同源两个子目录各自失败 → 两枚节点徽标并存互不覆盖；其一恢复不影响另一（复合键 path 段隔离） | ✅ 做 |
| TSE-10 | 节点级详情块在「同节点再次失败」后自动收起（与源级 C5 自动重开对照） | ✅ 做 |
| TSE-11 | 重试成功后跟随信号弃位 → 之后无关通道引发的失败不自动重开详情 | ✅ 做 |
| TSE-12 | 节点级徽标触控目标 ≥24×24（与源级 TSE-01 对称的尺寸护栏） | ✅ 做 |
| TSE-13 | 节点级详情块「复制详情」钮反馈态 + 复制内容为节点级文案 | ✅ 做 |
| TSE-14 | 挂载行状态徽标 → 行内错误详情块展开/收起（含复制钮） | ✅ 做 |
| TSE-15 | 挂载行「一次成功探测即复位」——失败探测后探测成功 → 状态列回落 | ✅ 做 |
| TSE-16 | 整树重建后源级留痕清、节点级留痕保留（不对称契约钉住） | ✅ 做 |
| TSE-17 | 源移除 → 该源源级+节点级留痕同清 → 同 id 重开无陈旧节点徽标 | ⚠️ 多步 + confirm 时序 + 同 id 复活时序，风险高，本批最后落 |
| TSE-18 | en locale 下树源行/节点行错误详情面无汉字（c5eda4a 码译文面） | ⚠️ 与 I18N 簇协调（该域只扫错误卡族，未扫树面）——**不重复** |

### 2.4 簇 8「SW 运行时缓存与 PWA 面」测绘结论（8 缺口 / 8 候选）

**最有价值的缺口**——**注册序与判别式不变量**此前完全无锚：
- **`.wasm` 判别后缀的负向行为未被断言**：`vite.config.ts` 明写「unpkg/npmmirror 上他包（含 `package.json`/`manifest.json` 请求）不误收」，但无任何 e2e 断言同 host 同包路径下的非 `.wasm` 请求不入 `vv-grammars-*` 族。判别后缀一旦被写宽（如去掉 `\.wasm$` 或改成 `[^?#]*$`），`manifest.json` 会被当 grammar wasm 收进 LRU 配额，**e2e 全绿**。
- **「grammar 展开区必须先于 jsdelivr 通配路由」这一注册序不变量无锚**：e2e/CI 注入的 `VV_GRAMMAR_CDN` 是 `https://cdn.grammars.test/grammars/`，与 jsdelivr 通配根本不冲突 → 把展开区移到通配之后 e2e 与 CI 全绿，而 **release/pages 形态**（default 档 base 在 jsdelivr 域）会把 grammar wasm 截进 `vv-cdn-engines` 配额（48 条）而非 `vv-grammars`（500 条）。
- **跨域 CDN 档的「活体命中缓存」只覆盖 default env 镜像基一组**：unpkg 档与 cn 档这两组真正跨域锚 host 的路由**无一条断言走真实 SW fetch→落族→断网取回链路**（SWR-ROUTE-11/TABLE-01 用自研 `resolveRoute` 模拟 workbox 匹配语义；unpkg 真网软锚因拆包子包未发布恒 skip）。
- **worker init 探针通道不断言产物**：`b-worker-init-probe.spec.ts` 只在失败时 attach 帧，**从不断言** `?vvWorkerDebug=1` 导航下确有阶段帧或阶段名集合——探针通道静默失效时该用例仍全绿，**取证面为空**。
- **worker wasm32 构建与 `languages.json` 编译期内嵌依赖只有 CI 门禁一处把关**（`assets/languages.json` 是 gitignore 生成物，缺件/陈旧即编译错或判定表与前端不一致）。
- `2be93a1` 更名（`tree-sitter.wasm` → `web-tree-sitter.wasm`）后「**不存在旧名残留请求**」这一负向无锚：任何仍指向 `/tree-sitter.wasm` 的残留调用不会让 e2e 变红，只表现为离线 404 后降级 hljs。
- precache 字节闸（20MiB）与逐条存在性只有构建期门禁一处把关，运行期零锚。

**候选裁决**

| 编号 | 落点 | 观测行为 | 裁决 |
|---|---|---|---|
| SWR-ROUTE-14 | `b-sw-runtime-cache.spec.ts` | unpkg 档跨域 grammar wasm 经 SW **活体**命中 `vv-grammars-*` 族且断网后可取回（零外网，`context.route` 喂假 unpkg CDN） | ✅ 做 |
| SWR-ROUTE-15 | 同上 | cn 档跨域 grammar wasm 经 SW 活体命中 `vv-grammars-*` 族（纯 `route.fulfill`——cn 档现网白名单 403 不可达） | ✅ 做 |
| SWR-ROUTE-16 | 同上 | 跨域 CDN 档的 `manifest.json`（非 `.wasm`）**不入任何 `vv-*` 缓存族**——`.wasm` 判别后缀的负向锚 | ✅ 做（纯 caches API 断言，零外网） |
| SWR-TABLE-03 | 同上 | 产物路由表**注册序**锚——grammar CDN 展开区必须先于 jsdelivr 通配路由 | ✅ 做（纯产物层断言） |
| SWR-TABLE-04 | 同上 | precache 清单与字节预算的运行期锚——每条 precache URL 实际可取回且总量在预算内 | ✅ 做（断言引用同源常量或复述 20MiB 并注明 `check-pwa-build.mjs`） |
| WIP-01 | `b-worker-init-probe.spec.ts` | worker init 探针通道自检——`?vvWorkerDebug=1` 导航必产 `[vviewer-worker]` 阶段帧且缺省导航零帧 | ✅ 做 |
| JVL-09 | `b-jsonl-degrade-chain.spec.ts` | jsonl 卡键化后的两条新文案断言——失败行「行过长，已截断（前 64KB）」徽标与展开后「已截断显示（N 行）」封顶条 | ⚠️ 需构造 >64KB 且解析失败的行（按**字符**而非字节阈值） |
| SRV-LANG-01 | `e2e-server/b-server-highlight-search.spec.ts` | 服务端语言判定表与 `assets/languages.json` 同源 | ⚠️ `languages.json` 是生成物 → 不在位则 skip + 明确提示 |


### 2.1 簇 2「关于节构建版本信息」测绘结论（8 缺口 / 7 候选）

**最有价值的缺口**——构建块的**两个缺席态**零黑盒覆盖：
- **整体缺席态**（构建期探测不到 git 身份）：e2e 恒注入 `VV_BUILD_COMMIT=abc1234`，`{#if buildCommitValue !== null}` 的外层降级门控只在 `settingsCenter.test.ts` 的**源码文本锚**层被断言（303b1ff 自陈「只有人工阅读担保」）。`docs/e2e/settings-center.md` §2 SC-07 行明写「无 git 的普通构建下该块整体不渲染」——产品行为已声明却无 e2e 证明。
- **标签行缺席态**（commit 在场、tag 不可得）：**这恰是本仓与 CI 部署产物的真实形态**（`git tag --points-at HEAD` 为空，HEAD 落后 v0.1.4 共 106 提交；ci.yml:102 的 `pnpm --filter web build` 不注入 env）——线上页面只有「提交」行、没有「标签」行与「（源码）」链接。e2e 因注入 `VV_BUILD_TAG=v9.9.9-e2e` 而永远看不到该形态。

**其余缺口**：三外链 aria-label 只被**正则子串**断言（`/abc1234/`、`/v9\.9\.9-e2e/`、`/（源码）/`）→ 查不出 `{hash}`/`{tag}` 插值丢失（把 sourceLinkAria 改成「（源码）」仍全绿）；release 页链接的**可见文字**未断言（tag 名是否渲染出来未知）；en locale 下构建块无 DOM 正面断言（I18N-06 只做零汉字负扫描，不扫属性面）；三外链 `target="_blank"` / `rel` 含 noreferrer 零断言；构建块在关于节内的**位置**无断言。

**候选裁决**

| 编号 | 落点 | 观测行为 | 裁决 |
|---|---|---|---|
| SC-22 | 新建 `b-about-build-info.spec.ts` | 构建期无 git 身份 → 「构建信息」整块不渲染（关于节其余内容不受影响） | ✅ 做（降级态黑盒锚，须用非注入构建） |
| SC-23 | 同上 | commit 在场但 tag 不可得 → 只有「提交」行，标签行与「（源码）」链接整体缺席 | ✅ 做（CI 产物真实形态） |
| SC-24 | `b-settings-center.spec.ts` SC-07 增补 | 三外链 aria-label **逐字等值**断言（含 `{hash}`/`{tag}` 插值） | ✅ 做 |
| SC-25 | 新建文件 | en locale 下构建块渲染 en 目录值（Build info / Commit / Tag / (source)）且属性面零汉字 | ✅ 做 |
| SC-26 | 新建文件 | 三外链 `target="_blank"` / `rel` 含 noreferrer 契约 | ✅ 做 |
| SC-27 | `b-settings-center.spec.ts` SC-07 增补 | release 页链接的可见文字 = tag 值本身 | ✅ 做 |
| SC-28 | 新建文件 | 构建块位于持久化存储块之后、关于节最底端 | ⚠️ DOM 序断言对结构重排敏感，可并入 SC-22 |

**装置难点**：降级态需**非注入构建**（裸 `pnpm --filter web build`）——与「H11 铁律：禁裸 build」冲突（裸 build 会冲掉注入 env）。**解法**：SC-22/SC-23 走**独立构建产物**（另目录 + 另端口），不复用主套件的注入构建面。

### 2.2 簇 4「Markdown 渲染行为变动」测绘结论（12 缺口 / 8 候选）

**最有价值的缺口**——**主套件 110 个文件里没有任何一条断言标题元素的 id 属性值或 `a.anchor` 的 href 值**（除 h2 wikilink 收口外）：`6552e6a`（标题 id 覆盖 h1-h6）与 `9b970f8`（空标题 id 预占）的产品改动只在 `apps/web/e2e-server/t-cmp.spec.ts` 的双引擎对拍里被守住，而该文件需 `--compute` 实例 + 同源连接 → **把 `assignHeadingIds` 退回 h1-h4，`apps/web/e2e` 主套件全绿**。

**其余缺口**：空标题 id 后缀序列（`--1`/`--2`/`--3`）无浏览器面断言；纯标点标题（`# !!!`）与空标题争抢同一 `--1` 槽无固定；`t-md.spec.ts` 的 BUG-39 依赖 `server/target/release/vviewer` 而 CI 只产 debug → **CI 中被 skip**，唯一在浏览器里跑的双引擎 heading-id 比对实际从未在 CI 执行过（**2026-12-20 订正/收口**：`apps/web/e2e-server/t-cmp.spec.ts` CMP-05/2 的 D8 对拍自 `902cad1` 起已在 CI e2e-server job 真跑；BUG-39 的不可替代增量是作者页内链接 remap / 零死链 / 跳转可达三个面，已收口，见 §3.2）；远程 comrak 1.2.0 脚注语义五组变更（重名标签只渲染一个 `li#fn-x`、`[^&#97;]` 不再匹配 `[^a]`、未引用定义被丢弃、空脚注定义 li 后换行）无黑盒断言；描述列表 item-loose 分歧与裸 www 自动链接分歧两端都不断言；仅含图片的标题两端 id 必分叉（本地 `--1` vs 远程 `user-content-alt`）无固定；作者 raw HTML 标题自带 id 与生成 id 撞名产生**重复 DOM id**（可达的文档级缺陷，无修复裁决）；「id 覆盖 h1-h6 但 TOC 仍只收 h1-h4」这一产品决定无守卫（`extractToc` 被误放宽不会红）。

**候选裁决**

| 编号 | 落点 | 观测行为 | 裁决 |
|---|---|---|---|
| MD-14 | `t-md.spec.ts` | 本地管线 h1-h6 标题 id 全覆盖：同名组计数与远程一致 + 锚 href 自一致 + 无死链 + id 唯一 | ✅ 做（纯客户端，零 server 依赖） |
| MD-15 | `t-md.spec.ts` | 空标题与纯标点标题的 id 后缀序列（`--1`/`--2`） | ✅ 做 |
| MD-16 | `t-md.spec.ts` | 仅含图片的标题本地取 `user-content--1` | ⚠️ 期望值依赖实现选择，注释写明「锚当前本地形态」。**2026-12-20 订正**：MD-16 编号已改用途——被重复 DOM id 撞名收口场景占用（plan `2026-12-15-dup-dom-id-heading-author-id.md`，`apps/web/e2e/t-md.spec.ts` MD-16）；本「仅含图片标题」候选顺延为 **MD-17**（全仓未占用），落地时按 MD-17 编号写 |
| TOC-12 | `b-shell-toc.spec.ts` | 标题 id 覆盖到 h6 但 TOC 仍只收 h1-h4（产品决定不得随 id 覆盖放宽） | ✅ 做 |
| CMP-14 | `e2e-server/t-cmp.spec.ts` | 远程 comrak 1.2.0 脚注语义四组变更 | ⚠️ 随 comrak 版本变动，钉当前行为；e2e-server 套件需 `--timeout=120000` |
| CMP-15 | `e2e-server/t-cmp.spec.ts` | 远程描述列表 item-loose 形态（每 dd 多包一层 p） | ⚠️ 形状随 comrak 版本变动；只落远程侧，不得进 D8 对拍 |
| CMP-16 | `e2e-server/t-cmp.spec.ts` | 裸 www 自动链接的双端分歧现状 | ⚠️ 刻画型用例，注释标注「非产品承诺」 |
| CMP-17 | `e2e-server/t-cmp.spec.ts` | 仅含图片的标题远程 id 为 `user-content-alt` | ⚠️ 只锚远程侧，不得进 D8 对拍 |

**新增缺口登记**（非 e2e 补测项）：
- **重复 DOM id 缺陷**：作者 raw HTML 标题自带 id 与生成 id 撞名时出现两个同名 id（远程 comrak 亦同形态）→ `getElementById` 指向不确定、锚落点不确定。**可达的文档级缺陷，需产品裁决**（改生成策略 or 加去重）——本批登记不修。
- `t-md.spec.ts` BUG-39 在 CI 被 skip（依赖 release 二进制，CI 只产 debug）→ 双引擎 heading-id 比对在 CI 实际从未执行。（**2026-12-20 已收口**，见 §3.2）


### 2.1 簇 6「file-viewer 外域桥与 worker」测绘结论（11 缺口 / 9 候选）

已交付。主会话复核要点：

**最有价值的缺口**——`0971ee2` 修的「外来 blob 零缓冲」在 e2e 层**零独立锚**：现网唯一覆盖 pptx 渲染的是 UFB-03a（`b-user-feedback.spec.ts`），但它只断言「.slide 首张可见」，不区分「本桥自建引导体（缓冲+就绪标记放行）」与「外来 blob（零缓冲）」两条路径；判据回退时 UFB-03a 会红但**归因困难**，且该断言落在用户反馈域而非外域桥域。

**候选裁决**

| 编号 | 落点 | 观测行为 | 裁决 |
|---|---|---|---|
| FOM-BRG-01 | `b-foreign-office-3.spec.ts` | 外来 blob 引导体首帧直通——pptx 逐页出图（`.slide` ≥1 内容级 + `.pptx-loading` 消退 + 零错误卡） | ✅ 做（夹具 `realPptx` 运行时构造、零语料依赖）；**高价值回归锚** |
| FOM-BRG-03 | `b-foreign-office-3.spec.ts` | 桥的分流判据可观测化：同源 worker 直通 / 跨域 URL 改写为 blob 引导体 / 外来 blob 不改写 | ✅ 做（纯页内 evaluate，不依赖 CDN 可达） |
| FOM-SZ-01 | `b-foreign-office-3.spec.ts` | 外域面 IEC 口径（复用既有 `formatBytesLikeForeign` helper，不新增第二套算法）与自有面 KB/MB 口径并存不串味 | ✅ 做 |
| FOM-LOC-01 | `b-foreign-office-3.spec.ts` | 外域文案 locale 与界面 locale **解耦**（上游按浏览器语言解析） | ⚠️ 钉「解耦」这一事实而非具体语言；界面侧须有对照面防假绿 |
| FOM-ERR-01 | `b-foreign-office-3.spec.ts` | `foreign.render-args-incomplete` 有码错误显示译文而非裸码 | ⚠️ 正常 UI 流不可达，需 `injectBridgeModule` 装置注入真实生产页——成本高，降级 |
| FOM-ERR-02 | `b-foreign-office-3.spec.ts` | `doc.docx-not-ooxml` 错误卡显示译文而非裸码 | ⚠️ **与簇 1 的 MEDIA-12 重复**——去重，保留 MEDIA-12（core docx 渲染器路径，装置更轻） |
| FOM-BRG-02 | `b-foreign-office-3.spec.ts` | 本桥自建引导体成功分支：就绪标记到达后首帧按序放行 | ⚠️ 需真网 + 上游语料 + 高 flaky 风险，本批降级 |
| FOM-SS-01 | `b-foreign-office-3.spec.ts` | 加密 xlsx 口令对话框 | ❌ 不做——仓内无加密 xlsx 生成工具链，最大不确定性 |
| FOM-SZ-02 | `b-foreign-office-2.spec.ts` | data/eda 面体积标签同走 IEC | ⚠️ 需上游语料，条件做 |

**新增缺口登记**（非 e2e 补测项，另立专项）：
- worker crate 0.8.7→0.9.0 的 `server/worker/src/` 六个文件**零 `#[test]`**；CF worker 路由面（`/api/health|tree|file|mounts/kroki`、Range 206、asset fallback、鉴权门）无任何 e2e 或集成测试——属服务端测试基建缺口。
- `t-hl.spec.ts:198` 只断言 runtime wasm URL 后缀为 `/web-tree-sitter.wasm`（不含版本段），runtimeDir 若误指 `@0.25`（该版文件名为 `tree-sitter.wasm`）或 `@0.26` 不会红 → 版本段锚缺失。


---

## 3. 执行与验收

1. 实现：每条用例一个 agent，只改被指派的 spec 文件 + 域文档，原子化 commit。
2. 静态门禁：`npx tsc -b apps/web/tsconfig.e2e.json --noEmit` 零错；`node tools/e2e-scenario-id-guard.mjs check` 绿；`npx eslint apps/web/e2e/` 零错。
3. 行为门禁：`node .temp/e2e-gate/run.mjs --label <label> --spec e2e/<file>.spec.ts` 逐文件跑（**串行**——端口与构建目录独占）。
4. 分诊：失败用例区分「产品缺陷」与「用例缺陷」——产品缺陷自主修复并复测；用例缺陷改用例。
5. 收口：域文档 + `docs/e2e/README.md` §2.1 索引同步；全量门禁复跑；提交与推送。

### 3.1 第一批实跑结果（2026-12-13）

| 批次 | 用例 | 编号 | 落点 |
|---|---|---|---|
| 一 | 8 | ICON-10、CMP-13、WSX-15、I18N-18、MEDIA-12、I18N-20、I18N-21 | 5 个 spec 文件 |
| 二 | 9 | TSE-09、TSE-12、TSE-15、MD-14、MD-15、SWR-ROUTE-16、SWR-TABLE-03、SC-24、SC-26 | 5 个 spec 文件 |

- **用例总数**（第一批口径）：2116 → **2152**（+36 = 17 条 × chromium/mobile 双 project），文件数 110 不变。
- **用例总数**（三批收官口径）：2116 → **2174**（+58 = **29 条**新用例 × 双 project），文件数 110 → **111**（新建 `b-highlight-runtime-upgrade.spec.ts`）。
- **全量门禁**（三批收官，`build:e2e` 重建后）：**1877 passed / 4 failed / 293 skipped / 0 flaky（20.9 分钟）**——4 个 failed 即 §3.1 已分诊的沙箱代理限制项（FO2-01 / FO2-04 / FO-04 / UFB-03a），与本批无关且在基线提交同样失败。
- **改动面**：9 个 spec 文件 +1502 行、4 份域文档 + 1 份 plan。
- **门禁**：9 个受影响 spec 文件整跑 **204 passed / 12 skipped / 0 failed**（skip 均为既有条件跳过——BUG-39 依赖 release 二进制；2026-12-20 已收口：BUG-39 改走 `apps/web/e2e/e2eServerBin.ts`，缺 release 时回落 debug，见 §3.2）。
- **全量门禁**（含 `build:e2e` 重建）：**1853 passed / 2 flaky / 291 skipped / 4 failed（18.5 分钟，退出码 0）**。4 个 failed 全部是**外域 CDN 渲染面**（FO2-01 / FO2-04 / FO-04 / UFB-03a）。

### 3.1.1 4 个 failed 的分诊结论：**沙箱代理认证限制，非产品回归**

分诊过程（三步实证）：

1. **本次改动未触碰这三份 spec**：`git log 15df2ef..HEAD -- apps/web/e2e/b-foreign-office*.spec.ts apps/web/e2e/b-user-feedback.spec.ts` 为空。
2. **实际请求 URL 正确**（页内探针抓到）：`https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.3.7/viewer/wasm/data/sql-wasm.wasm`——与上游 README 口径一致（`wasm/data/sql-wasm.wasm`），路径拼装无误。
3. **失败原因是出口被拦**：同一 URL 用 `curl` 取回 **200 / 688,197B**，而 Chromium 侧报 **`net::ERR_TUNNEL_CONNECTION_FAILED`**（先回 **407 Proxy Authentication Required**）。本机环境配了带认证的 HTTP 代理（`127.0.0.1:3128`，凭据在 env 里），curl 走代理故通；Chromium 无法携带代理凭据 → 隧道认证失败。给 Chromium 显式加 `--proxy-server` 后仍 407（凭据无法注入）。

**基线复现证明**：把 e2e 源码回退到**基线提交 `15df2ef`**（本次改动之前）重跑 FO2-01，**同样失败** → 该失败在本次改动前即存在，属**沙箱环境限制**（外域 CDN 需认证代理），不是补测引入的回归。

**处置**：本批不动产品代码（外域渲染面在本仓侧的路径拼装已核实正确）。若后续需在本地跑通外域渲染面，须给 Chromium 注入代理凭据（如 `--proxy-server` + 扩展认证，或在 CI 用无认证出口）。**该 4 项在本环境恒红，不计入本批门禁判据**（CI 环境无此代理限制）。
- **实现期发现并修复的缺陷**（非产品缺陷，属用例实现错误）：
  1. `b-i18n-locale.spec.ts` 的 JSDoc 注释内嵌 spec 文件通配序列 → 该序列含 `*/`，**提前闭合块注释**，其后整段被当代码解析 → 改为文字描述（措辞避开该序列）。
  2. `b-source-error-surface.spec.ts` 的辅助函数漏 `import type { Locator }`。
  3. 两处 **en 目录值被误改成中文**（`errors.highlight.theme-type-invalid` / `errors.search.invalid-regex`）——**已回退**。这处误改暴露了一个体系性盲区，故在 §Global Constraints 增补第 9 条纪律。

### 3.1.1 第二批与第三批实跑结果

**第二批（9 条）**：TSE-09 / TSE-12 / TSE-15 / MD-14 / MD-15 / SWR-ROUTE-16 / SWR-TABLE-03 / SC-24 / SC-26。实跑通过；TSE-15 与 SWR-TABLE-03 各有一轮「补强断言」的后续提交（补齐防空基线与幂等重试）。

**第三批（12 条）**：MMX-18 / MMX-19 / MMX-20 / GITX-45 / GITX-46 / GITX-47 / I18N-22 / I18N-23 / QO-05 / WTS-01 / WTS-03 / WTS-04。

- **门禁**：7 个受影响 spec 整跑 **263 passed / 1 flaky / 2 failed / 12 skipped（12.8 分钟）**；两个 failed 的修复后复跑 **48 passed / 0 failed**。
- **实现期缺陷与修复**（均为**用例实现错误**，非产品缺陷）：
  1. **WTS-04 tab 名重号**：同一 test 内两次 `openFile` 打开同名 `patho.ts` → tab 条留下两个同名 tab → `tabNamed` 定位 strict-mode violation（2 elements）→ 用例恒红。修法：阶段二改用不同文件名 `patho2.ts`（内容相同）——查询按**语言**缓存（core-parse.ts 的 prepared map），文件名不影响查询选取，护栏语义不变。**不修产品**：同名 tab 是合法形态（用户可开同名文件的两个 tab）。
  2. **I18N-22/23 的 `.vv-mm-add` 选择器**：挂载面板内该类有**三支**按钮（＋加挂载 / 授权文件夹 / ＋加凭据）→ strict-mode 冲突。修法：按 accessible name 限定（`getByRole('button', { name: '＋ Add mount' })`）。
  3. **I18N-22 的观测顺序**：探测回显面随挂载面板卸载而消失 → 探测面相关断言（文本读取 + 汉字扫描 + 裸码负断言）必须**先做完再关面板**（Escape 关面板触发树源清单层加载 → 状态栏提示）。
  4. **I18N-22 的状态栏探针**：须观察 `document`（非 `document.documentElement`）且状态栏提示是「源级加载失败」——只点行内「测试」走的是探测面，**不触状态栏**，须再点「Open」把源入树。
  5. **I18N-22 的正则在 TS 目标版本下不认 `\p{Han}`**（TS1529）→ 改用本文件既有的 `HAN` 正则常量。
  6. **MMX-10 flaky**：树源计数 poll 5s 超时，单独复跑通过（20.5s）→ 负载下时序抖动，既有面，非本批引入。
- **WTS-01 的 skip 语义**（值得记的判据设计）：真网段不可达时 `test.skip()` 在**用例末尾**调用 → 本地段断言（直链版本段 == 实装 web-tree-sitter 版本、文件名段 == 新名）**已执行且恒绿**，skip 消息明写「本地段恒绿」。本地段才是本用例的价值主体（静默降级 hljs 的唯一防线），真网段只是加分的证伪面。

### 3.2 已知遗留（待裁决）

- **重复 DOM id 缺陷**（簇 4 发现）：作者 raw HTML 标题自带 id 与生成 id 撞名时出现两个同名 id（远程 comrak 同形态）→ `getElementById` 指向不确定、锚落点不确定。可达的文档级缺陷，**本批只登记不修**（改生成策略 vs 加去重属产品裁决）。**2026-12-20 已收口**：裁决取「作者/外部显式 id 优先、引擎侧让位」；`packages/vviewer-markdown/src/markdownRenderer.ts` 的 `assignHeadingIds` 追加第三轮「撞名收口」（以 `generated` 集 + 引擎自产锚 `a.anchor[data-heading-content]` 判别引擎侧，引擎侧改名 `<原 id>-N`；前两轮语义不动、既有 id 序列零回归；修法在共享富化管线 → 本地/远程同步生效）。补 15 例单测 `packages/vviewer-markdown/test/headingIds.test.ts`、MD-16 黑盒用例（`apps/web/e2e/t-md.spec.ts`）与域文档登记；方案见 `docs/superpowers/plans/2026-12-15-dup-dom-id-heading-author-id.md`，落地 commit `ec953b4`。
- **CI 盲区**（簇 4 发现；**2026-12-20 已收口**）：`t-md.spec.ts` 的 BUG-39 依赖 `server/target/release/vviewer`，而 CI e2e-prep 只产 debug 产物 → 该用例在 CI 中恒 skip，即唯一在浏览器里跑的双引擎 heading-id 比对**实际从未在 CI 执行**。
  - **收口（2026-12-20）**：新增 `apps/web/e2e/e2eServerBin.ts`（主套件 server 二进制唯一解析入口：env `VV_E2E_SERVER_BIN` 绝对路径 → 本地 debug/release 两档按 mtime 取较新；import 期不做存在性 throw，守卫在用例体内）；BUG-39 改用 `SERVER_BIN`——CI 下缺件直接抛错红（不再 skip）、本地缺件仍 skip，`waitHealthy` 抬到 180s、`setTimeout` 抬到 300s（全量 301 语 debug 冷启动 ~40-51s），并补远程半零错误卡片断言；e2e job 增 job 级 env `VV_E2E_SERVER_BIN`（绝对路径指向 `server/target/debug/vviewer`）+ 排在 `chmod` 步之后的 `test -x "$VV_E2E_SERVER_BIN"` 在位自检。零新增构建步 / artifact / 缓存键。域文档 `docs/e2e/markdown-html-docs.md` §3 增 BUG-39 回归验收 + 恒真性自查（并订正 §10「t-cmp 在 CI 从未执行」的过期表述——t-cmp 自 `902cad1` 起已在 CI e2e-server job 真跑 D8）。
  - **同族遗留**（**2026-12-20 已收口**）：`apps/web/e2e/t-hl.spec.ts`（HL-10/3，:4181）与 `apps/web/e2e/b-settings-center.spec.ts`（SC-09，:4183）原先同样硬编码 `server/target/release/vviewer` → CI 恒 skip。收口：两处均改用 `e2eServerBin.ts` 的 `SERVER_BIN`/`SERVER_BIN_INFO`，守卫照 BUG-39 模板（CI 下缺件直接抛错红、本地缺件仍 skip 给指引、`accessSync(X_OK)` 执行位自检），`waitHealthy` 抬到 180s，`setTimeout` 抬到 300s（HL-10/3）/ 240s（SC-09），并补选路 `console.debug` 留证。**订正原登记的不实描述**：HL-10/3 是 `page.goto(BASE)`（BASE=`http://127.0.0.1:4181`，被起的实例自己伺服）+ 连接表单填 BASE——**同源**连接，与 BUG-39 同型，不需要 `--token`/`--cors-origin`（那是 `m5`/`m6` 那种页面在 :4173 跨源连的形态）。域文档已同步：`docs/e2e/code-highlight-degrade.md` §4.2、`docs/e2e/settings-center.md` §2/§4.1/§4.3。
- **worker crate 路由分发面零测试**（簇 6 发现；**2026-12-15 复核订正**：原登记「六个文件零 `#[test]`」不准确——`server/worker/src/` 实际有 **13 个 `#[test]`**（mounts.rs 4 / env.rs 5 / http.rs 4），覆盖 mounts 归一、env 解析、base-path 剥离三类辅助层。**真正的缺口是 `dispatch.rs` 的路由分发面零测试**：`/api/health`（免鉴权）/`/api/tree`/`/api/file`/`/api/kroki` 的方法+路径匹配分支、Bearer 鉴权分组（health 豁免 vs 其余全入组）、Range 206、asset fallback（`not_found_handling="none"`）均无任何单测或集成测试——现有 13 个单测全在辅助层，**一条也没走到 dispatch 的路由分支**。属服务端测试基建缺口，另立专项。**2026-12-20 落地**：路由分发判定面已抽至 host 恒编译的 `server/worker/src/route.rs`（`dispatch.rs` 只按 `DispatchDecision` 执行 handler/响应构造），补齐 host 单测——覆盖：①完整决策次序「资产面 → 路径匹配 → 鉴权门 → 方法匹配」（组合用例：未匹配 `/api/*` 无论是否带头均 404 不经鉴权、OPTIONS 预检豁免鉴权后 405、`/api/health` POST 405、mounts 非法 index 在鉴权之后才判、非 `/api` 必走 Assets——2026-12-20 对齐 native 后的语义）；②每条路径 × `worker::Method::all()` 全 10 变体路由矩阵与近邻路径（`/api/health/`、`/api//health`、`/api/mounts/+1` 等）；③`needs_auth_header` 头读取门仅限已挂保护路径（非 health、非 OPTIONS）；④Bearer 校验语义与 base-path 剥离串联；⑤`file_pre_reject`/`file_range_plan`（If-Range 优先 / 多区间忽略 / 越界 416 的判定编排）与 `fallback_plan`（资产扩展名 404 先于 binding 判定）。**残余（wasm 绑定面）→ 2026-12-20 已收口**：新增 `server/worker/tests/workerd-it.test.mjs`（`node --test`，16 例）——在真实 workerd 上起 worker（ASSETS service binding 与无 binding 双实例 + 自带 WebDAV/kroki mock 上游；workerd 经 `VV_WORKERD_BIN` → PATH → `npx --yes workerd@1.20261216.1` 取用），覆盖响应构造（401 体 + `www-authenticate`、416 `content-range` 双形态 `bytes */N` 与 `bytes */*`、404/400 JSON 包装、405 + allow 头 + 空体）、`Authorization`/`Range`/`If-Range` 头读取面、`assets.fetch` 与 index.html 响应重建（含无 binding 形态）、file 流式 `ReadableStream` 直通（200KB 载体）、`mounts_register`/`kroki_proxy` 的 Content-Length 先拒 + chunked 流式累计闸（413）与 serde 400 映射 + 上游错误映射、`query_tree` 解析（path/root/未知参数/root 非数字 400）。已接入 CI `worker-wasm` job（worker-build 后跑，无需改 lockfile）。**唯一未覆盖项**：头读取 `?` 错误传播（workerd 正常请求头永不失败，非黑盒可观测面，由类型系统与 `?` 传播保证）。**两端行为差异 → 2026-12-20 裁决「对齐到 native axum」并落地**（commit `ab343d3`）：未匹配 `/api/*` 路径 fallback 404 **不经鉴权**（native `api_not_found` 在 `auth_mw` 之外）；已挂路径错误方法回 **405 + axum 逐字 allow 头 + 空体**（保护路径上 401 先于 405、OPTIONS 预检豁免鉴权后 405）；`/api/mounts/{index}` 收紧为 native 单段模板（空段/多段/尾斜杠 → 404）；`query_tree` root 非数字回 400 JSON（对齐 native `Query` 拒绝 status，此前上抛 500）。route.rs 决策面重写（`path_match` + `route_for`），host 单测 25→26 全矩阵重写；workerd 集成测试锁住对齐后语义。
- **构建块降级态黑盒锚未补**（簇 2 的 SC-22/SC-23）：构建块「整体缺席态」与「标签行缺席态」需**非注入构建**（裸 build）——与「H11 铁律：禁裸 build」冲突（裸 build 冲掉注入 env 使 SC-07 类断言恒红）。解法是另目录另端口的独立构建产物，本批未落。**2026-12-20 已出方案并落地**：`docs/superpowers/plans/2026-12-20-about-build-info-degraded-anchor.md`（`VV_BUILD_VARIANT` 构建变体 + 显式空串注入 + spec 内自起静态伺服；实现见 `apps/web/e2e/b-about-build-info.spec.ts` 与 `build:e2e:variants` 接线）。

