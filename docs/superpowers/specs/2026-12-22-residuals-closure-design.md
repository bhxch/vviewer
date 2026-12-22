# 遗留问题收口设计（真实欠账 + gap 清零 + partial 处置）

> 日期：2026-12-22
> 范围裁决（用户）：解决上一轮遗留盘点中除「对外发布闸门（PUBLISH_GATE）」「npm 网页手工 deprecate」
> 「5 个仍建不出的语法」之外的问题——**有真实欠账的修完 + 7 条 gap 清零 + 69 条 partial 逐条处置**。
> 交付方式：方案 A（单批统一收口），用户确认全部推荐值。
> 覆盖矩阵现状基线：`docs/e2e/coverage-matrix.md`（covered 257 / partial 69 / gap 7 / excluded 2；
> 核心覆盖 326/333 = 97.90%；严格 covered-only 257/333 = 77.18%）。

## 1. 背景与意图

上一轮盘点（2026-12-22）把项目遗留分成四类：发布/交付、产品/功能欠账、测试/e2e 残余、登记维持的
工程债。用户拍板：除发布闸门、npm 网页手工项、5 个 failure-list 语法外，把**真实欠账修完、gap 清零、
partial 尽量处理**。本设计把这三件事收在一批完成，避免同域文档/矩阵多次重算。

意图：

- 把产品上确实存在的缺陷与规范缺口（未实现的 spec 附带能力、规范偏差真欠账、待裁决的产品语义）
  一次修掉，每项带可证伪的回归锚；
- 把 `docs/e2e/coverage-matrix.md` 的 7 条 `gap` 全部关闭（转 covered / partial / excluded，其中可做
  的做成 covered）；
- 把 69 条 `partial` 逐条给出终态结论（补锚转 covered / 修产品后转 covered / 显式登记残余），把
  「严格 covered-only」从 77.18% 抬到硬目标 ≥ 90%（力争 95%）；
- 把文档与实况对齐（`spec-deviations.md` 过时条目、i18n 遗留表疑似已收口项、部署文档残留）。

## 2. 目标 / 非目标 / 反目标

### 2.1 目标（可验收）

1. **产品欠账修复**（§6.1 D1–D11）全部落地并带单测 + e2e 回归锚。
2. **gap 清零**：矩阵 §4.2 的 7 条 gap（S-F3 / C-F7 / C-F10 / B-12 / P-E4 / P-H4 / T-FN12）全部
   不再为 gap。
3. **partial 处置**：69 条 partial 逐条有终态（§6.2 表）；仅允许少数条以书面理由保留 partial 或
   转 excluded（预计 ≤ 3 条），其余转 covered。
4. **严格 covered-only ≥ 90%**（现 77.18%）；若按表全部完成，预计 ≥ 95%。
5. **文档与实况一致**：`spec-deviations.md` 销账/维持标注；`i18n-locale.md` 核对 L1-c/L1-d；
   `docs/e2e/` 域文档、README 索引与锚守卫测试同步；矩阵计数重算可复算。
6. **门禁**：vitest / lint / typecheck / 场景编号守卫 / 文档锚守卫 / e2e-server / vscode e2e /
   本地全量 e2e 门禁串行全绿（既有已登记 flaky 按复核判据处理），评审 C/I/M 全修，推送并盯 CI 绿。

### 2.2 非目标（明确不做）

- 对外发布闸门（`vars.PUBLISH_GATE`）、v0.1.5 tag / npm 发布 / jsdelivr purge、npm 网页手工
  deprecate `markdown@0.1.3`、5 个仍建不出的语法（djot/gitcommit/ink/nim 中 4 个禁用符号型 +
  wit 缺文件）。
- 维持原裁决不改：P-A3 PWA 安装提示（仍 excluded）、deviation #1（HTML 沙箱 `allow-same-origin`）、
  #3（`X-VV-Type` 冗余通道）、#6（comrak 不做数学扩展）、#7（服务端解包维持 P2）、#8（不做
  RustEmbed）、#10（grammar wasm 不入库）、M22 跨包错误内核副本、`.vv-mm-issue` margin 型假想
  溢出、T5 三处保守口径。
- 不新增产品 UI 入口（除设计明确列出的：字体来源行、MetaPanel 媒体元数据行、抽屉遮罩）。
- 不改动既有场景编号/断言强度；不弱化换绿。

### 2.3 反目标（做了即失败）

- 用「删断言 / 改恒真断言 / 跳过用例」换绿（每条新断言须有正断言先行 + 可证伪性说明，空扫描面
  必须抛错）。
- 把外部资源二进制提交入库（夹具一律内联字节、程序化生成或既有生成脚本产出）。
- 破坏 Svelte runes 强制、CJK 字面量门禁、i18n 双侧同集、语义组件登记与 a11y 基线。

## 3. 约束

- **Svelte 编译器全局 runes**：新增/修改 `.svelte` / `.svelte.ts` 一律 runes 写法（`$state`/`$derived`/
  `$props`/`$effect`）；纯 `.ts` 模块不写 runes。
- **前端规范**：涉及 UI 文案、`aria-label`、新交互浮层/遮罩时按 `AGENTS.md` 指针先加载
  `docs/design/frontend-conventions.md`、`docs/design/semantic-components.md`、`docs/design/ui-design-system.md`
  并把新条目先登记后使用。
- **e2e 纪律**：新场景编号全局唯一（`node tools/e2e-scenario-id-guard.mjs check`）；新/改场景同步
  对应域文档与 `docs/e2e/README.md` §2.1 索引；锚守卫测试（`e2eDocAnchors.test.ts` 等）同步；
  实跑顺序遵守 4173 端口独占（串行），重建用 `pnpm --filter web build:e2e`（不裸 build）。
- **沙箱环境**：`pnpm` 需 `export XDG_RUNTIME_DIR=$TMPDIR/xdg`（见 memory）；python 工具走 `uvx`；
  `pnpm outdated` wanted 列失真。
- **夹具**：不提交外部二进制；优先内联字节 / 程序化生成 / 既有生成脚本（如
  `tools/gen-e2e-pdf-linearized.py`，需 `uv run` + pikepdf）。

## 4. 现状核实（源码实读，2026-12-22）

| 事实 | 证据 |
| --- | --- |
| gitProbe 对 `.git` 文件正分支真实 store 不可达 | `apps/web/src/lib/git/gitProbe.ts:65-68` 先读 `gitHeadPath`（`${dir}/.git/HEAD`），catch 即 `return null`；`gitdir:` 解析在 `:73` 之后，普通文件时永远到不了 |
| 字体管理列表不显示来源 | `apps/web/src/lib/settings/FontsSection.svelte` 无 `sourceLabel` 消费；`fontsStore.ts:57` 记录有该字段且写入（`FontStore.ts:422` `sourceLabel`） |
| `?token=` 引导未实现 | 仅 `highlightClient.ts:432` 读 `vvWorkerDebug`；无 token URL 处理 |
| core 生产代码已无中文 message | 全包非测试/非目录 CJK 字符串字面量仅 11 处（10 处是包内渲染器默认 label，1 处不上屏的 `'错误'`）；remote/compute 全走 `codedError`（`treeError`/`computeError`/`searchError`）→ L1-c/L1-d 疑似已收口 |
| 灯箱 pinch 已实现 | `packages/vviewer-lightbox/src/lightbox.ts:374-454` 双指针走 `zoomAt`；仅缺 e2e（M-C3/P-H4） |
| 图片查看器 pinch 已实现 | `packages/vviewer-render-media/src/image.ts:127+`；`spec-deviations.md` #4 过时 |
| 列宽把手已是 pointer 事件 | `AppShell.svelte:1635/1663` `onpointerdown`/`onpointermove`（触屏可用） |
| tab 重排是 HTML5 drag | `TabBar.svelte:237-284` `ondragstart/ondragover/ondrop`（触屏不可用 → P-E4 需 pointer 实现或登记非目标） |
| PDF 线性化夹具已有生成脚本 | `tools/gen-e2e-pdf-linearized.py`（uv run，pikepdf）只是未进门禁 → M-E2 无需外部夹具 |
| watcher 不可读目录仍降级轮询 | `server/src/watch/recovery.rs:512+` recommended 仅禁 symlink（BUG-68），root 内真实不可读目录仍使建监听失败 → PollWatcher |
| 1MB 失效域边界 | `apps/web/src/lib/tabsModel.svelte.ts:460/468` ≤1MB 置 `size: undefined` 后，下轮 SSE 因 `size == null` 不进 streaming 分支 → 永久失去回填与增长提示 |
| `excludedPatterns` 仅树/QuickOpen 消费 | `TreeNodeRow.svelte:63` 与 QuickOpen 过滤；搜索侧 `search.rs` `--no-ignore` 未消费 |
| `spec-deviations.md` #10 有整段重复粘贴 | 文档 `:100-115` 附近 |

## 5. 方案选择（已确认）

- **A. 单批统一收口（选定）**：一份设计稿 + 分域任务计划，顺序 产品欠账/gap → partial 处置 →
  矩阵重算/文档同步 → 全量门禁 → 评审 → 推送盯 CI。理由：gap 与 partial 大量同域（字体、触屏、
  路径、搜索、媒体、设置），同批改动矩阵只重算一次，沿用前几批 SDD + 评审跑法。
- B. 两批（先欠账+gap，推送后另立 partial 批）：流程多一轮、同域文档/矩阵重复重算，否。
- C. 按簇三批：最稳最慢，且 gap 跨簇，否。

关键子裁决（均按推荐值确认）：

1. `?token=` 支持 `?token=`（缺省同源 base）与可选 `?server=<base>`。
2. S-F3 只做「入口归一 + tab 路径身份去重」，不动 store/worker 读写契约。
3. C-F10 抽共享匹配器，搜索侧本地过滤 + 远程转 rg 排除 glob。
4. P-C4 抽屉：浮层不自动收抽屉；Esc 逐层关浮层→抽屉；补遮罩/点外关闭。
5. P-G6：size 失效（undefined）与 >1MB 流式统一走「父目录回填 size → rev++」。
6. P-E4/P-H4：补 pointer 触屏 tab 重排与长按；灯箱 pinch 只补 e2e；其余触屏手势补 CDP touch e2e。
7. B-12：浏览器解码值（宽高/时长）扩 `getMeta` + MetaPanel 行；字幕/音轨不做容器解析，登记残余。
8. 维持项见 §2.2。

## 6. 详细设计

### 6.1 产品欠账与 gap 清零

#### D1 gitProbe 支持真实 `.git` 文件正分支（修 S-E1）

- **现状**：`probeDir` 先读 `${dir}/.git/HEAD`，`.git` 是普通文件时读失败即返回 null，`gitdir:` 解析
  分支只有 fake store 单测可达。真实 worktree（gitdir 指向子树外）保守判不可用是设计（GIT-13
  负例保留）；正分支（gitdir 指向 `.git` 文件所在目录子树内）真实 store 不可达是缺陷。
- **目标行为**：候选目录先判 `.git` 形态——读 `${dir}/.git` 内容（失败/非 `gitdir:` 前缀则回落
  现有 `.git/HEAD` 读法）；为 `gitdir:` 时沿用 `resolveGitdirTarget` 并保留「前缀模型内 + store
  内可达」双重判定（子树外仍不可用）。不新增 store 请求扇出噪声（负结果仍缓存）。
- **落点**：`apps/web/src/lib/git/gitProbe.ts`、`gitProbe.test.ts`、`apps/web/e2e/b-git-panel.spec.ts`。
- **验收**：单测补「`.git` 文件在子树内可达 → 命中」与「子树外 → 不命中」；GIT-13 新增真实正例
  （手工夹具：`sub/.git` 文件 `gitdir:` 指向 `sub/` 内 gitdir 实体，可被 isogit 读 HEAD）→ 打开
  `sub/x.txt` Git 段出现、信息卡可读；既有 GIT-13 负例与主仓正对照仍绿。矩阵 S-E1 partial→covered。
- **文档**：`docs/e2e/git-panel.md`、矩阵 S-E1/§4.3。

#### D2 字体管理列表显示来源标签（修 T-FN12 gap）

- **现状**：`sourceLabel` 已落库（npmmirror/jsdelivr/unpkg/url 等），`FontsSection.svelte` 不读；
  FNT-12 ⑨ 以「现状锚」钉住列表不含来源文本。
- **目标行为**：管理列表每条字体记录在 `sourceLabel` 非空时显示来源（数据原样，不翻译）；
  无该字段的旧记录/本地字体不渲染该行。文案用 i18n 目录键（zh/en 双侧）。
- **落点**：`FontsSection.svelte`、`fontsStore` 记录读取、i18n 目录 `settings.ts` zh/en。
- **验收**：FNT-12 ⑨ 及同域现状锚翻转为正断言（列表显示 `npmmirror`）；FNT-18 等受波及断言同步；
  reload 后仍显示。矩阵 T-FN12 gap→covered；`docs/e2e/fonts-preset-sources.md` 同步。

#### D3 `?token=` URL 引导交换（修 deviation #2）

- **目标行为**：
  - 应用启动解析 `location.search`：存在非空 `token` 时，`base = 合法 http(s) 的 server 参数 ?? location.origin`。
  - 立即（同步、在任何网络请求/DOM 渲染之前）用 `history.replaceState` 剥离 `token` 与 `server`
    两参数（保留 path、hash 与其他 query）。
  - 经既有 `connectServer(base, token)` 通道连接（health → `/api/ticket` 预检 → 登记 lastServer
    到 sessionStorage → 建 store/挂载对账）；与 restore 快照恢复的分流复用既有 `hasUserActivity`/合并语义。
  - 非法/过期 token、网络失败走既有连接错误通道；token 不进 console、DOM 文本、错误文案、持久存储（仅
    sessionStorage 既有 lastServer）；非法 server（非 http/https）不连接并给状态栏提示。
  - 成功后 reload 由既有会话恢复接管（URL 已无 token）。
- **落点**：`apps/web/src/lib/openFlow.svelte.ts`（解析/剥离导出纯函数 + 启动调用）、
  `AppShell.svelte` 启动接线、`serverConnect.svelte.ts`（如复用需小扩）、单测 + e2e。
- **验收 e2e**（新增场景号入 shell/sources 域）：①同源 `/?token=T`（mock 同源 `/api/*`）→ 连接成功、
  URL 已剥离、sessionStorage 记录、源入树；②`/?server=<fake>&token=T` 跨源 fake server → 成功；
  ③错误 token → 既有错误提示且 URL 已剥离、无 token 泄漏（全 DOM/console 扫描）；④reload → 会话恢复。
  单测覆盖参数解析/剥离/非法 server。`spec-deviations.md` #2 标「已解除（2026-12-22）」。

#### D4 S-F3 通用路径规范化（gap → covered）

- **规则**（入口层纯函数 `normalizeEntryPath`，不动 store/worker 契约）：
  1. 仅对「外部输入路径」归一：① URL 打开路径——percent-decode **一次**、`\` → `/`、折叠重复 `/`、
     消 `.` 段、去首尾 `/`、NFC 归一用于比较键；② markdown 相对链接/图片解析结果——**保持各通道
     既有解码口径**（`markdownLinks` 解码、`markdownImages.resolveInStorePath` 不做百分号解码，
     不得改变其对原始 store 名对齐的既有语义与测试），只在解析之后施以 `\`→`/`、重复 `/`、`.` 段、
     NFC 规范化；③ 用户粘贴/输入路径——同 ①。**store 返回的路径与持久化快照里的既有路径视为
     已规范**（不做回写/迁移，避免误伤 Linux 合法反斜杠名与旧快照读取路径）。
  2. `..` 语义：markdown 相对路径的 `..` 仍由既有 resolver 在根内解析（不因含 `..` 误伤合法相对链）；
     归一函数只拒绝「解析后仍含 `..` 段 / NUL / 逃出根」的外部输入（返回 null + 状态栏/错误提示，
     不落越权读）。
  3. **tab 路径身份键** = `storeId + '\u0000' + 归一路径`（NFC + 斜杠折叠的比较键，不改读取路径）：
     所有内部比较（SSE 命中、恢复/去重、活动对齐）使用归一键；用户显式再次打开同一规范路径仍按现行
     UX 新建 tab（`duplicate()` 语义不变），不同拼写不再产生两条互不命中的身份。
- **落点**：新共享路径规范化模块（`apps/web/src/lib/pathNorm.ts` 之类）+ `openFlow.openUrl`、
  `markdownLinks.ts`、`markdownImages.ts`、`tabsModel/AppShell` 的路径比较点；单测 + e2e。
- **验收**：单测覆盖六形态（重复 `/`、`.`、`\`、percent 编码、NFC/NFD、`..` 拒绝）；e2e 在 URL 打开
  与 markdown 相对图片/链接通道构造变体拼写 → 命中同一 store 文件（不越权、不产生两条身份），
  SSE changed 按规范路径命中该 tab。`docs/e2e/path-normalization.md` 补场景，矩阵 S-F3 gap→covered。

#### D5 C-F10 `excludedPatterns` 三入口统一（gap → covered）

- **现状**：语义现状 = `name === p || (p.startsWith('*.') && name.endsWith(p.slice(1)))`
  （`TreeNodeRow.svelte:63`）；树与 QuickOpen 消费，全局搜索未消费（server rg `--no-ignore`）。
- **目标行为**：抽出共享纯匹配模块（如 `apps/web/src/lib/excludeMatch.ts`：
  `isExcludedName(name, patterns)` + `toRgGlobs(patterns)` + `isExcludedPath(path, patterns)`），
  三入口共用：
  - 树 / QuickOpen：沿现有按 basename 匹配语义（目录名命中即剪整棵子树）；
  - 全局搜索本地实现：扫描候选时按路径各段 basename 过滤；
  - 全局搜索远程实现：**`/api/search` 请求体新增可选结构化字段 `exclude?: string[]`**（与既有
    `glob?: string` 包含过滤字段区分，不混用），随请求下发；服务端 `rg_args` 逐条映射为
    `--glob '!<glob>'`（exact 名 → `!**/p/**` 与 `!p`；`*.ext` → `!*.ext`）；`grep` 回退路径
    （`grep_args`）按同一语义翻译为 `--exclude` / `--exclude-dir`（exact 名目录用 `--exclude-dir`，
    `*.ext` 用 `--exclude`）；core TS `SearchRequest` 与 Rust `SearchRequest` 同批加字段。
  - **向后兼容**：旧服务端不认识 `exclude` 字段时忽略它——客户端收到命中后仍用共享
    `isExcludedPath` 事后过滤，保证三入口一致（新服务端早过滤，旧服务端客户端过滤，结果等价）。
  - 设置持久化沿用 `settings.excludedPatterns`（设置草稿/导入已覆盖，不新增字段）。
- **验收**：单测覆盖匹配与 glob 转换；e2e 三入口一致：设置排除 `node_modules` 与 `*.log` → 树隐藏、
  QuickOpen 不列、本地与远程（e2e-server/假服务器）搜索无命中；取消排除后恢复；reload 持久。
  矩阵 C-F10 gap→covered；`quickopen-multisource.md`/`compute-global-search.md` 同步。

#### D6 C-F7 挂载根全局搜索降级横幅（gap → covered）

- 纯 e2e（产品已有 `search.mountDegradedHint`）：挂载根（s3/dav/mount root）选中后 Ctrl+Shift+F →
  横幅可见（zh/en 目录值）、零远端 `/api/search` 请求、本地补扫命中仍出结果。矩阵 C-F7 gap→covered；
  `compute-global-search.md`。

#### D7 P-C4 抽屉语义补全（partial → covered）

- **目标行为**：
  - 窄视口（≤900px）抽屉打开时渲染遮罩（`.vv-drawer-backdrop`，新语义组件条目先登记）；
    点击遮罩关闭抽屉（左右各自或同时，按现行状态机）；桌面宽视口无遮罩。
  - Esc 优先级链扩展为：浮层（`OVERLAY_SELECTOR` 内）→ 抽屉 → zen 退出。抽屉开且无浮层时 Esc 关抽屉，
    不直接退 zen；浮层打开时 Esc 只关浮层（抽屉保持，LZ-31 既有断言不变）。
  - 打开浮层（设置/快速打开/全局搜索/融合菜单）不自动收抽屉。
- **落点**：`AppShell.svelte` 的 Esc/抽屉/遮罩逻辑 + 新遮罩样式与 i18n aria；`OVERLAY_SELECTOR` 不扩
  （遮罩不是浮层）。
- **验收**：LZ-31 扩展或新场景：375×667 抽屉开 → 融合菜单、全局搜索叠加（可见且抽屉保持）；遮罩点击
  关抽屉；Esc 逐层（浮层 → 抽屉 → zen）；无横向溢出；桌面无遮罩。矩阵 P-C4 partial→covered；
  `shell-zen-breakpoints.md`、`coverage-matrix §4.3` 删残余。

#### D8 P-G6 跨 1MB 失效域与尺寸回填（partial → covered）

- **目标行为**：`tabsModel.refreshPaths` 中，命中 tab 的 `source.size` 为 undefined（≤1MB 失效后）或
  > 1MB 时统一进「回填队列」：经父目录 `listChildren` 取新鲜 size（`backfillStreamingSizes` 同款）→
  回填 `source.size` → 再 `rev++` 恰一次（新鲜 size >1MB 走流式窗读，≤1MB 走全量读）；回填失败或条目
  无 size 时回落现行为（`rev++`，size 未知由渲染器 EOF 收口）。检出增长仍发「文件已变更」提示（不重复）。
  同时补上 direct S3/DAV 挂载的 watch 调用点锚（`openFlow.svelte.ts:261` → 断言直连来源无 SSE/手动
  刷新可用且无未捕获错误，按产品现状登记为 semantical 锚）。
- **落点**：`tabsModel.svelte.ts`（`refreshPaths`/`backfillStreamingSizes`）、单测、`b-sse-size-backfill.spec.ts`。
- **验收**：e2e：900KB 文件 SSE changed（size 失效）→ 改写为 1.5MB 再 SSE changed → 树回填 1.5MB、窗读
  渲染、增长提示出现；再改为 2MB → 仍回填增长；反向缩小到 <1MB 也正确全量读。direct S3/DAV 锚。
  矩阵 P-G6 partial→covered；`docs/e2e/sse-size-backfill.md` §5 残余清理。

#### D9 触屏手势与灯箱（修 P-E4 / P-H4 gap；M-C3 partial）

- **P-E4（gap）**：
  - 列宽把手：pointer 事件已通触屏；补 `touch-action: none` 与 pointer capture 校验，CDP touch 拖拽 →
    宽度 clamp/落盘/reload 恢复。
  - tab 重排 + 长按菜单（**同一 pointer 状态机，语义互斥**）：pointerdown 起计时——位移超过阈值
    （约 8px）先发生 → 进入拖拽重排（用既有 `tabOrder.reorderIds` 与 pinned 边界规则判定落点，松手
    提交，鼠标/html5 drag 保留）；无位移按住达长按阈值（约 500ms）→ 打开既有 tab 上下文菜单并取消
    拖拽态；两者互斥，长按后松手不触发重排、拖动中不触发菜单。CDP touch 分别断言拖排（原位拒/区尾
    受理/越区回弹）与长按菜单。
- **P-H4（gap）**：灯箱 pinch 已实现（`lightbox.ts:374-454`）→ 补 CDP 双指 pinch 缩放/单指接续/不误关、
  拖拽松手判定、灯箱内双指手势不滚动宿主页面（滚动嵌套）。灯箱长按若产品无对应菜单 → 登记为非目标
  （在域文档写明理由）。
- **M-C3（partial）**：CDP pinch e2e + 多渲染实例 owner 代币互不误删（两 markdown 文档各开灯箱/关闭只
  影响自身）。
- **验收**：CDP `Input.dispatchTouchEvent` 双指/单指序列在 chromium project（mobile 适用）补齐；矩阵
  P-E4/P-H4 gap→covered（或 P-H4 长按分支登记 excluded）、M-C3 partial→covered；`touch-profile.md`、
  `shell-zen-breakpoints.md`、`markdown-html-docs.md`（灯箱）同步。

#### D10 B-12 媒体元数据扩展（gap → covered）

- **目标行为**：渲染实例 `getMeta()` 在既有 `{ size, encoding }` 上扩展可选字段：
  - image：`width`/`height`（`naturalWidth/naturalHeight`，decode 后更新）；
  - video：`width`/`height`/`duration`（`loadedmetadata` 后更新，含 HLS/ArtPlayer 分支）；
  - audio：`duration`（`loadedmetadata` 后更新）。
  `ViewerPane` 既有 250ms 轮询 `getMeta` 自动带上（快照键扩新字段），`metaStore.fileMeta` 增字段，
  `MetaPanel` 增行（zh/en 目录键：尺寸 W×H、时长 mm:ss/秒）；`metaStore` 形状引用方单测同步。
  字幕/音轨（容器解析）不做，登记为残余说明。
- **验收**：单测（字段更新/清除切换 tab）；e2e 用内存/内联夹具（PNG 宽高、带时长 mp4/webm 或 audio
  fixture）断言属性面板行出现且数值正确、切 tab 清空、reload 正常；matrix B-12 gap→covered（字幕/音轨
  残余写 §4.3 说明）。`docs/e2e/media-office-viewer.md` 同步。

#### D11 服务端 watcher 不可读目录容忍（deploy.md 残留）

- **目标行为**：root 内存在权限拒绝（非 symlink）的真实目录时，recommended watcher 不再整体建监听失败
  降级 PollWatcher；改为跳过不可读子树（其余可读目录实时监听；新建目录事件补挂；不跟随 symlink 的
  BUG-68 语义保持）。root 自身不可读仍走既有失败/降级路径。健康为 Ok，日志限频。
- **落点**：`server/src/watch/recovery.rs`（`open_recommended` 逐目录注册或等价等价机制）、watch 单测
  （`chmod 000` 子目录夹具，非 root 才跑否则 skip）、`docs/deploy.md` 残留段落更新。
- **验收**：单测：不可读子目录在场时 recommended 成功（backend 非 Poll）、可读文件变更事件仍投递、不可读
  子树不产生刷屏；改回可读后重建/补挂可用。`cargo test` 全绿。

#### D12 文档销账与核对

- `spec-deviations.md`：#4 捏合已实现 → 照 #5 体例加「状态（2026-12-22）：已解除（`981a788f`）」保留
  历史；#10 删重复段；#1/#3/#6/#7/#8/#10 加「状态：维持（2026-12-22 复核）」一句；#2 随 D3 标已解除。
- `docs/e2e/i18n-locale.md` §3.1：核对 L1-c/L1-d（生产代码已无中文 message，全是 codedError）→ 按
  实况标「已收口（L1/L2 批次）」或补任何仍存在的真实面；若确有残留，任务里按小修补上。
- `coverage-matrix.md` 最终重算并更新 §1.2/§2/§3/§4。

### 6.2 partial 69 条处置表

**处置口径**：

- **补锚**：产品行为已存在（或由 §6.1 落地），补 e2e 场景 + 域文档 + 矩阵翻 covered；
- **修+补**：产品有小改（见 §6.1 对应项）后补锚；
- **登记**：不可自动化/产品非目标/外部夹具不可得 → 转 excluded 或保留 partial，写明理由与触发条件
  （仅允许下表中已注明的少量条目）。

| FP | 处置 | 落点/要点 |
| --- | --- | --- |
| S-A2 | 补锚 | 注入 fake `showDirectoryPicker` 句柄走打开文件夹链 + AbortError 取消提示（BUG-19/25） |
| S-A3 | 补锚 | 多文件 DataTransfer drop + 无扩展名文件新建 tab |
| S-A5 | 补锚 | token 错误 / 网络失败提示面（+ D3 `?token=` 场景） |
| S-B11 | 补锚 | 拖拽重排后 reload 持久顺序与 pinned 边界 |
| S-C2 | 补锚 | Aa/.* 实匹配、多根归属、挂载根降级提示（接 D6） |
| S-D2 | 补锚 | 编辑代理挂载未测面 |
| S-E1 | 修+补 | D1 gitProbe `.git` 文件正分支 |
| S-E4 | 补锚 | 直连 S3/DAV/Git 挂载来源的 Git 面板状态（有仓库/无仓库/不可用） |
| S-G5 | 补锚 | 默认渲染器偏好扩到非 Office 扩展名（如 md/图片/hex）并持久 |
| S-G6 | 补锚 | 跨渲染器编码展示（同一 GB18030/BOM 文件在 code/hex/markdown 等的状态栏/属性面板） |
| C-A7 | 补锚 | 换行 × tree-sitter 组合 |
| C-B6 | 补锚 | 真实嵌入高亮（html 内 `<script>/<style>`、markdown 围栏注入） |
| C-C9 | 补锚 | 非 SW-block 下 mock CDN 的 SW 路由归属/不截胡/注册序/自定义域不入缓存 |
| C-F5 | 修+补 | 本地搜索实现 glob 过滤（与 rg `-g` 同语义：含 `/` 按路径 globstar、否则 basename 匹配）+ e2e-server `/api/search` glob 黑盒 API 场景（含/排除字段）；不新增 UI 入口（维持 P2 注记），矩阵以 API 黑盒锚 + 本地单测对拍翻 covered |
| C-F6 | 补锚 | 混合本地+远程+basePath 多源搜索归属端到端 |
| C-G7 | 补锚 | e2e-server：504 / 413 / lineCount 5001 / 空 range 400 |
| C-K2 | 补锚 | chardet 白名单语言夹具（cp1252 / euc-kr / big5） |
| M-B5 | 补锚 | 相对图 >20MB / 缺失 404 / MIME 降级 |
| M-B6 | 补锚 | 外链 `<a>` 点击不接管/导航语义（web 真实点击） |
| M-B7 | 补锚 | 双引擎扩展语法/HTML/媒体对比（e2e-server comrak 形态） |
| M-C3 | 补锚 | CDP pinch + 多实例 owner 代币（接 D9） |
| M-C5 | 登记 | 非 A4 页型仅单测、UI 固定 A4 为产品面 → 保留 partial 并写理由（若可实现打印页型断言则补） |
| M-C7 | 补锚 | 已放行外链图导出策略 |
| M-C8 | 补锚 | 导出搜索高亮态 / 图表源码视图态 / 打印不可用降级子态 |
| M-D7 | 补锚 | 8 引擎真网经 `routeRealPrefix`（Node 抓取下发；不可达 skip 并如实登记） |
| M-D9 | 补锚 | `allowRemote=false` 外联闸、DIA-X-06/10 |
| M-E2 | 补锚 | `tools/gen-e2e-pdf-linearized.py` 接入门禁/CI 前置，PDF-RANGE 01/03/05/07 不再 skip |
| M-E5 | 补锚 | PDF 搜索跨页精确计数/大小写开关/缩放后重搜 |
| B-1 | 补锚 | png/jpeg/gif/webp/avif/bmp/ico/svg 全格式最小夹具 |
| B-4 | 补锚 | SVG 消毒 foreignObject / 外链 href/src 剥除 |
| B-5 | 补锚 | EXIF Orientation 矩阵（多值对照） |
| B-6 | 补锚 | 图片 10s 超时 / 切 tab 取消 |
| B-7 | 补锚 | mov/webm/ogg/aac/opus MIME 分派 |
| B-9 | 补锚 | flac/aac/m4a/opus/oga/weba 音频控件播放面 |
| B-14 | 补锚 | PDF 搜索大小写/跨页跳转/缩放后重搜 |
| B-17 | 补锚 | 加密 PDF 夹具断言现有错误面（无未捕获异常、错误卡/提示有码）；口令输入登记非目标，残余说明记入矩阵 §4.3 |
| B-19 | 补锚 | xlsx 200 列截断、空 sheet、xls/xlsm |
| B-22 | 补锚 | 畸形/损坏 docx/xlsx/pptx 错误卡 |
| B-26 | 补锚 | JPEG/GIF/PDF/ZIP/GZIP/PE/Mach-O/class magic + EOCD 尾窗/截断 |
| B-30 | 补锚 | hex worker URL 缺失/worker 异常/搜索中取消 |
| B-36 | 补锚 | zip64/200MB 上限/rar/7z/cab/cpio 真渲染（可生成夹具优先；不可生成格式按产品错误面锚） |
| B-37 | 补锚 | heic/heif、pgp/gpg/jws、design 其余、ppt/pot 扩展名桥接 |
| B-40 | 补锚 | CDN 自定义域/全阻断/失败回落 |
| B-41 | 补锚 | foreign 缩放/open-as 往返/销毁/取消/SSE 重渲染/512MB 防线/检索禁用/mount 串行 |
| B-42 | 补锚 | 语料一致性改强断言：manifest 非空 + FIXTURES ⊆ manifest |
| P-A4 | 补锚 | autoUpdate 自动 reload 接管（真实 waiting SW skipWaiting/clientsClaim） |
| P-A8 | 补锚 | setOffline 树展开/文件打开失败提示 + 离线字体/主题组合 |
| P-B6 | 补锚 | mock CacheStorage.put 抛 QuotaExceeded → purgeOnQuotaError 兜底与估算/清理 |
| P-B9 | 补锚 | 换版保持会话快照/workspace/themes/iconThemes + precache 单份 |
| P-C4 | 修+补 | D7 抽屉遮罩/Esc/点外 + 融合菜单/全局搜索叠加 |
| P-C7 | 补锚 | 状态栏 padding 断言 + 抽屉触控目标 ≥40px |
| P-D8 | 补锚 | zen × HTML 沙箱/代码大纲（按非浮层行为断言与登记） |
| P-E5 | 补锚 | mobile project 触屏 × zen 显式锚 |
| P-F3 | 登记 | 1:1 硬门已锚；快滑惯性合成时序敏感 → 保留 partial（理由在案） |
| P-F5 | 补锚 | 移动 markdown/PDF/Office 首帧与堆预算（阈值保守，确定性采样） |
| P-G6 | 修+补 | D8 跨 1MB 回填 + direct S3/DAV watch 调用点 |
| P-G7 | 补锚 | 树重建展开态复位的用户语义断言 |
| T-SC3 | 补锚 | iconThemes/cdn/layout/markdown/storage 嵌套校验 e2e |
| T-SC5 | 补锚 | 多组同改整体放弃专例 |
| T-SC8 | 补锚 | 不可解析 JSON / schemaVersion 非法 / 非对象导入 e2e |
| T-SC12 | 补锚 | 恢复出厂种子 themes/iconThemes/fonts/mounts stores + 断言 |
| T-TH10 | 补锚 | 主题导入 type 非法/坏 JSON/vsix 无 themes/超 1MB e2e |
| T-FN5 | 补锚 | ttf/otf/woff 上传 + 损坏文件 |
| T-IC4 | 补锚 | 缺字体/坏 JSON/超 1MB 错误面 + reload 持久 |
| T-IC8 | 补锚 | vsix 直链形态 + http/外域/非法输入拒绝 |
| T-IC9 | 补锚 | 缺 manifest/download/version/不可解析/网络失败/多主题原子回滚 |
| T-I18N5 | 补锚 | 其余 6 个 en 动态面零汉字/无裸码 |
| T-A11Y3 | 补锚 | AA color-contrast + 动态弹层 + en/dark 全扫（违规即修产品） |
| T-TB4 | 补锚 | 菜单主题 ✓ 与设置中心主题改动联动双写 |

说明：表中「登记」仅 M-C5 / P-F3 两条（及 P-H4 灯箱长按分支若产品无对应面）；执行时若某条经实测可
自动化，优先转 covered，若有新发现不可自动化，须写明理由与触发条件后才能保留 partial / 转 excluded。

### 6.3 矩阵与文档同步

- 每批改动完成场景后同步域文档场景表 + `docs/e2e/README.md` §2.1 索引（场景号范围/计数）。
- 收口时重算 `coverage-matrix.md`：§1.2 逐簇/总计（按最终实际状态重算公式过程）、§2 各行状态与锚、
  §3 组合矩阵、§4.2 gap 表（应为空或仅剩明确排除说明）、§4.3 partial 残余表（只留登记条目）。
- 锚守卫测试（`e2eDocAnchors.test.ts`、`designDocAnchors.test.ts` 等）与源码行号锚同步。
- 跑 `node tools/e2e-scenario-id-guard.mjs check`。

### 6.4 测试装置与夹具策略

- 内联字节 / base64 / 程序化生成优先；不提交外部资源二进制；
  `tools/gen-e2e-pdf-linearized.py` 由本地门禁脚本与 CI e2e-prep（或测试 beforeAll 自动生成，按既有
  门禁习惯）产出 PDF 夹具。
- 假服务器/路由 mock 沿既有 helper（`serverHarness.ts`、`routeRealPrefix`、mock S3/DAV 等）。
- 触屏：CDP `Input.dispatchTouchEvent`（chromium；mobile project 适用场景单列）。
- SW 场景沿用既有 SW block/active 等待 helper；真网用例经 `routeRealPrefix` 并在不可达时 skip 且
  矩阵如实登记（不虚报 covered）。
- 所有新用例遵守「先正断言在场，再负断言」与「扫描面为空抛错」纪律。

### 6.5 交付顺序

1. **产品修复与 gap 清零**（D1–D12）：每项独立原子 commit（实现 + 单测 + e2e + 域文档），逐项定向跑。
2. **partial 横扫**：按域/簇分任务批量补锚（S 域 → C/M 域 → B 域 → P 域 → T 域），每个任务原子 commit。
3. **矩阵与文档收口**：重算计数、残余表、README/锚测试、spec-deviations/i18n 核对。
4. **门禁**：vitest / lint / typecheck / scenario guard / doc anchors / e2e-server / vscode e2e /
   `node .temp/e2e-gate/run.mjs` 全量（串行，build:e2e 重建）→ 评审（C/I/M 全修）→ 推送 → CI 盯绿。

## 7. 验收标准

- 矩阵：**gap = 0**；69 条 partial 每条有终态（转 covered 或按 §6.2 登记）；严格 covered-only ≥ 90%
  （目标 ≥ 95%），核心覆盖不下降；计数公式可复算。
- 单测/类型/lint 全绿；e2e 新老全量绿（仅既有 flaky 谱系或实网不可达 skip 按判据）；场景编号守卫与
  文档锚守卫通过；`cargo test`（含 watcher 新测）通过。
- `spec-deviations.md` #2/#4 已解除、#10 去重、维持项有状态标注；`i18n-locale.md` L1-c/L1-d 按实况标注；
  `deploy.md` 不可读目录残留更新。
- 无外部二进制入库；无裸 build/e2e 构建顺序违规；无未提交产物。

## 8. 风险与对策

| 风险 | 对策 |
| --- | --- |
| 产品语义改动（D4/D5/D7/D8）波及既有 e2e 断言 | 每项先读现有域文档/断言，改产品同 commit 更新受影响断言并跑定向全文件；收口全量兜底 |
| 69 partial 中夹具/装置成本超估 | 每域先落地最简可证伪夹具；不可得的外部格式走产品错误面锚并如实登记；不虚报 covered |
| 真网 CDN 用例外网不可达 | `routeRealPrefix` + 可达探测 skip；矩阵如实维持/记录，不算 ci 失败 |
| 触屏 CDP 双指在 mobile project 不稳 | chromium 强制 touch 档优先，mobile 只在稳定面单列；锁定 `data-touch` 档位 |
| watcher 重写引入事件丢失/回归 | 独立任务 + 单测 fixture（chmod 000 子目录，非 root 跑）+ 既有 BUG-68 回归用例全跑 |
| L1-c/L1-d 若并非已收口 | 先 rg/实读核对，确有余量再按小任务键化；否则仅订正文档 |
| 任务体量大导致返工 | 严格按 §6.5 顺序、逐域提交与定向门禁；评审 C/I/M 不设递延档 |

## 9. 留给 builder 的实现细节

- D3 启动接线时序：`hasUserActivity`/restore 合并与 `?token=` 连接的先后（需以 e2e 实跑定形）。
- D4 规范化模块 API 形态与 NFC 比较键具体落点（只要满足 §6.1 规则与验收）。
- D7 状态机具体字段/遮罩 DOM 结构（须过语义组件登记与 a11y）。
- D8 回填队列与现有 `backfillStreamingSizes` 的合并方式（避免双 rev++）。
- D11 watch 逐目录注册/补挂的实现方案（notify API 能力内选最简）。
- 各夹具的字节构造方式与 e2e 文件/编号分配（遵守场景编号守卫与域文档约定）。
