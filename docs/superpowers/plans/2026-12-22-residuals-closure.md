# 遗留问题收口（真实欠账 + gap 清零 + partial 处置）Implementation Plan (2026-12-22)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修完 vviewer 遗留盘点中的真实产品欠账，清空 `docs/e2e/coverage-matrix.md` 的 7 条 gap，逐条处置 69 条 partial（补锚转 covered / 修产品 / 少量书面登记），并同步文档与矩阵，严格 covered-only 从 77.18% 抬到 ≥90%（目标 ≥95%）。

**Architecture:** 单批统一收口（方案 A）：先做 11 项产品欠账/缺口（D1–D11，每项独立原子 commit + 单测 + e2e + 域文档），再按域批量补 partial 锚（S→C→M→B→P→T），最后统一重算矩阵/同步文档、跑全量门禁、整批评审并推送盯 CI。产品改动的实现细节按 spec §9 由实现者定形，但必须满足 spec §6.1 的行为与验收。

**Tech Stack:** TypeScript strict / Svelte 5 runes（SvelteKit 3）/ Vitest / Playwright 1.66（chromium + mobile）/ Rust（axum 服务端 + watch）/ pnpm。

**Spec:** `docs/superpowers/specs/2026-12-22-residuals-closure-design.md`（下称「spec」；任务里的 D1–D12 编号即 spec §6.1 编号）

## Global Constraints

1. Svelte 全局强制 runes：新增/修改 `.svelte` / `.svelte.ts` 一律 `$state`/`$derived`/`$props`/`$effect` 写法，禁 legacy 语法（`AGENTS.md`）。
2. 新增/修改 UI 文案或 `aria-label` 先加载 `docs/design/frontend-conventions.md`（§3 i18n、§4 a11y）；新增交互浮层/遮罩/菜单先查并登记 `docs/design/semantic-components.md`；样式遵守 `docs/design/ui-design-system.md`（z-index token）。
3. 任何产品代码改动后必须 `pnpm --filter web build:e2e`（禁裸 build）；e2e 定向门禁为 `node .temp/e2e-gate/run.mjs --label X --no-build --spec e2e/<file>.spec.ts`，4173 端口/构建目录单例**串行**，禁并行。
4. 场景编号全局唯一：新场景号按本域既有前缀续编（`node tools/e2e-scenario-id-guard.mjs check` 必须绿；跨文件不得重号；同文件子情形用 `ID/子情形` 标题不产生新号）。
5. 每个新/改场景同步对应 `docs/e2e/<域>.md` 场景表（含可证伪判据/恒真性自查）并在 `docs/e2e/README.md` §2.1 索引同步计数；改源码行号锚时同步文档与锚守卫测试（`e2eDocAnchors.test.ts`、`designDocAnchors.test.ts`）。
6. 新 e2e 必须可证伪：正断言（面在场/非空）先于负断言；扫描面为空必须抛错；不得提交外部二进制资源（内联字节/程序化生成/既有生成脚本）。
7. 不改 `spec-deviations.md` 历史原文，只追加「状态」行或删除重复段（照 #5 体例）；不改既有场景编号，不弱化既有断言。
8. 写代码前先读目标文件与所在域文档；遇到 spec 未覆盖的现状以实读代码为准并在 commit message 说明「前提订正」。
9. Angular commit（`feat(scope):` / `fix(scope):` / `test(scope):` / `docs(scope):`），原子化，why 先于 what；只 add 本次任务相关文件。
10. 本批**不涉及**对外发布闸门（`PUBLISH_GATE`）、v0.1.5 tag/npm 发布、npm 网页手工 deprecate、5 个 failure-list 语法、以及 spec §2.2 的维持项。
11. 沙箱内跑 pnpm 需 `export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR`；python 工具用 `uvx`/`uv run`。

## Review Focus

1. **`?token=` 泄漏与时序**：token 必须在任何网络请求/DOM 渲染之前同步从 URL 剥离（`history.replaceState`），不得出现在 console、错误文案、DOM 文本或 localStorage；非法 `server`（非 http/https）不得发起连接；与 restore 快照恢复并发时不得产生重复源/丢 tab。
2. **搜索排除的旧服务端与 grep 回退一致性**：新字段 `exclude` 在 rg 与 grep 两条后端路径都生效；旧服务端忽略字段时客户端事后过滤仍与树/QuickOpen 一致；exact 名（目录剪枝）与 `*.ext` 两种 pattern 语义不得分叉。
3. **路径归一的副作用边界**：markdown 图片不做百分号解码的既有语义不能被改坏；Linux 合法含 `\` 文件名与持久化旧快照读取路径不得被改坏；`../` 在根内解析与逃出根拒绝要分清。
4. **SSE 回填竞态**：D8 必须保证一次 SSE changed 只触发一次 `rev++`、回填发生在 `rev++` 之前、回填失败/条目无 size 回落现行行为、增长提示不重复；≤1MB↔>1MB 双向跨越都正确。
5. **触屏手势互斥与虚拟滚动**：tab 指针状态机的「拖排 vs 长按菜单」互斥（位移阈值 / 长按阈值 / pointercancel / 滚动手势冲突）；长按后松手不得触发重排；灯箱 pinch 不得误触关闭或滚动宿主页面。
6. **watcher 跳过不可读子树的健壮性**：新建目录补挂不丢事件、BUG-68 不跟随 symlink 语义保持、root 本身不可读仍走原失败/降级路径、测试在 root 用户下 skip 不假绿。

---

## Phase 1：产品欠账与 gap 清零（D1–D12）

### Task 1: D1 gitProbe 支持真实 `.git` 文件正分支（S-E1）

**Files:**
- Modify: `apps/web/src/lib/git/gitProbe.ts`（`probeDir` :63-86）
- Modify: `apps/web/src/lib/git/gitProbe.test.ts`
- Modify: `apps/web/e2e/b-git-panel.spec.ts`（GIT-13 扩正例）
- Modify: `docs/e2e/git-panel.md`

**Interfaces:**
- Consumes: 无（文件内私有 `probeDir`；对外 `probeGitAvailability(store, filePath)` 签名不变）。
- Produces: 无跨任务接口。

- [ ] **Step 1: 写失败单测**（`gitProbe.test.ts`）
  - 「`.git` 文件在子树内可达 → 命中」：fake store 映射 `'sub/.git'` = `'gitdir: gitdir\n'`、`'sub/gitdir/HEAD'` = HEAD；`probeGitAvailability(store, 'sub/x.txt')` 返回 `{ repoDir: 'sub' }`。
  - 「`.git` 文件 gitdir 指向子树外 → 不命中」：`'sub/.git'` = `'gitdir: ../main/.git\n'`、`'main/.git/HEAD'` = HEAD ⇒ 返回 `null`。
  - 「目录形态回归」：`'a/.git/HEAD'` 存在仍命中 `{ repoDir: 'a' }`，且既有读取计数断言按新读序同步。
- [ ] **Step 2: 跑 `pnpm exec vitest run apps/web/src/lib/git/gitProbe.test.ts` 确认新用例红**（旧实现 `.git/HEAD` 读 `sub/.git/HEAD` 失败）。
- [ ] **Step 3: 实现 `probeDir` 形态判定**：先读 `${dir}/.git`（新增路径 helper）；内容以 `gitdir:` 开头 → 走既有 `resolveGitdirTarget` + 前缀模型（`dir !== ''` 时 `target.startsWith(dir + '/')`）+ 读 target `HEAD` 校验可达；否则（含读失败、普通目录、非 gitdir 内容）回落既有读 `${dir}/.git/HEAD` 分支。失败口径保持「一切读失败 = 本级无仓库、继续向上」。
- [ ] **Step 4: 重跑单测绿。**
- [ ] **Step 5: GIT-13 扩真实正例**：在 `b-git-panel.spec.ts` 的 git 夹具中构造 store 内 `sub/.git` 文件（`gitdir:` 指向 `sub/` 内 gitdir 实体，含 HEAD 等 isogit 可读结构；用 `git init --separate-git-dir` 或手工文件实测为准），打开 `sub/` 下文件 → Git 段出现、信息卡字段可读；既有负例（真实 worktree gitdir 在子树外）与主仓正对照保持绿。跑定向门禁 `run.mjs --label t1 --no-build --spec e2e/b-git-panel.spec.ts` 全绿。
- [ ] **Step 6: 更新 `docs/e2e/git-panel.md`**（GIT-13 加正例断言与判据）；矩阵 S-E1 行与 §4.3 残余留到 Task 21 统一重算（届时标 covered）。
- [ ] **Step 7: Commit** `fix(git): gitProbe 支持子树内 .git 文件（gitdir）正分支`（含源码/单测/e2e/域文档）。

### Task 2: D2 字体管理列表显示来源标签（T-FN12）

**Files:**
- Modify: `apps/web/src/lib/settings/FontsSection.svelte`
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts`、`apps/web/src/lib/i18n/catalogs/en/settings.ts`
- Modify: `apps/web/e2e/b-fonts-preset-sources.spec.ts`（FNT-12 ⑨ 与同域现状锚）
- Modify: `docs/e2e/fonts-preset-sources.md`

**Interfaces:**
- Consumes: `FontRecord.sourceLabel?: string`（`apps/web/src/lib/stores/fontsStore.ts:57` 已有）。
- Produces: 无。

- [ ] **Step 1: 写失败/翻转断言**：FNT-12 ⑨ 改为正断言——管理列表条目文本含 `npmmirror`（或等值来源标签），且该标签来自记录 `sourceLabel`（非硬编码表）；新增断言 reload 后仍显示来源。先跑定向门禁确认红。
- [ ] **Step 2: 实现 UI**：`FontsSection.svelte` 管理列表条目在 `record.sourceLabel` 非空时渲染来源行（新增 i18n 键 zh「来源」/ en `Source`，zh/en 双侧同集；遵循 frontend-conventions §3）；无该字段的旧记录/本地字体不渲染该行。
- [ ] **Step 3: `pnpm --filter web build:e2e` 后重跑定向门禁** `run.mjs --label t2 --no-build --spec e2e/b-fonts-preset-sources.spec.ts` 全绿；受波及的 FNT-15/16/17 等同文件断言同步。
- [ ] **Step 4: 更新 `docs/e2e/fonts-preset-sources.md`**（FNT-12 ⑨、§3.4 D10 说明改口）。
- [ ] **Step 5: Commit** `feat(fonts): 字体管理列表显示来源标签（sourceLabel）并翻转 FNT-12 现状锚`。

### Task 3: D3 `?token=` URL 引导交换（deviation #2）

**Files:**
- Create: `apps/web/e2e/b-url-token.spec.ts`（新场景段 `TKN-01..04`）
- Modify: `apps/web/src/lib/openFlow.svelte.ts`（新增 bootstrap 解析/剥离导出）
- Modify: `apps/web/src/lib/openFlow.test.ts`（或新建同目录测试）
- Modify: `apps/web/src/lib/AppShell.svelte`（启动接线）
- Modify: `apps/web/e2e/b-app-shell-sources.spec.ts`? 不必须（新 spec 落 `b-url-token.spec.ts`）
- Modify: `docs/e2e/app-shell-sources.md`（或建独立场景行并更新 README 索引）

**Interfaces:**
- Produces:
  ```ts
  /** 读取并剥离 URL 中的 token/server 引导参数（同步 replaceState）；无 token 返回 null */
  export function takeTokenBootstrap(loc: Pick<Location, 'href' | 'origin' | 'protocol'>): { base: string; token: string } | null
  ```
  - `token` 非空才生效；`server` 仅接受 `http:`/`https:`（归一沿用 core 既有 server 归一函数），非法/缺失 → `base = loc.origin`（origin 非 http/https 时返回 null 并提示）；剥离只移除 `token`/`server` 两参、保留 path/hash/其他 query；`history.replaceState` 在返回前同步执行。
- [ ] **Step 1: 写失败单测**：`takeTokenBootstrap` 覆盖：保留其他参数与 hash、缺 token 返回 null、空 token、非法 server（`javascript:`/非 URL）不连接、相对/绝对 server 归一、重复调用第二次返回 null。
- [ ] **Step 2: 写 e2e 场景（TKN-01..04）并确认红**
  - TKN-01 同源 `/?token=T`（`page.route` mock 同源 `/api/health`、`/api/ticket`、`/api/tree` 等）→ 连接成功、URL 查询串已无 token/server、`sessionStorage` lastServer 记录、源入树。
  - TKN-02 `/?server=http://127.0.0.1:<fake>&token=T`（fake server）→ 跨源连接成功。
  - TKN-03 错误 token（preflight 401）→ 走既有错误提示；URL 已剥离；全 DOM/console 扫描无 token 字符串。
  - TKN-04 TKN-01 成功后 reload → 会话恢复（连接仍在，无 token URL）。
- [ ] **Step 3: 实现接线**：`AppShell` 启动时调用 `takeTokenBootstrap(location)`，非 null 则经既有 `connectServer(base, token)` 连接；与 `restore` 快照恢复的先后/合并按 `hasUserActivity` 与既有 merge 语义处理，确保不重复建源、不丢 tab（以 TKN-01/04 实跑定形）。
- [ ] **Step 4: `pnpm --filter web build:e2e`；定向门禁** `run.mjs --label t3 --no-build --spec e2e/b-url-token.spec.ts` 全绿；单测绿。
- [ ] **Step 5: 文档**：`docs/e2e/` 相应域文档补 TKN 场景行；README 索引同步；`spec-deviations.md` #2 追加状态行「已解除（2026-12-22，见 D3）」（保留原文）。
- [ ] **Step 6: Commit** `feat(open): 支持 ?token= / ?server= URL 引导连接并立即剥离参数`。

### Task 4: D4 S-F3 通用路径规范化

**Files:**
- Create: `apps/web/src/lib/pathNorm.ts`、`apps/web/src/lib/pathNorm.test.ts`
- Modify: `apps/web/src/lib/markdownLinks.ts`、`apps/web/src/lib/markdownImages.ts`、`apps/web/src/lib/openFlow.svelte.ts`（openUrl 等外部入口）、`apps/web/src/lib/tabsModel.svelte.ts`（SSE 路径匹配等内部比较点）、`apps/web/src/lib/AppShell.svelte` 视需要
- Modify: `apps/web/e2e/b-path-normalize.spec.ts`（新场景段 `PTH-01..06`）
- Modify: `docs/e2e/path-normalization.md`

**Interfaces:**
- Produces（模块级纯函数）：
  ```ts
  export interface NormalizeOptions { decodePercent?: boolean }
  /** 外部输入路径归一；返回 null 表示拒绝（含 .. 段逃逸/NUL） */
  export function normalizeEntryPath(raw: string, opts?: NormalizeOptions): string | null
  /** 路径身份比较键：NFC + 斜杠折叠，不改读取路径 */
  export function pathIdentityKey(storeId: string, path: string): string
  ```
- [ ] **Step 1: 单测先红**：六形态矩阵（重复 `/`、`.` 段、`\`→`/`、percent 编码仅在 `decodePercent: true`、NFC/NFD 同键、`..`/NUL 拒绝）、幂等、拒绝不抛。
- [ ] **Step 2: 接线（按 spec D4 边界）**：
  - `openUrl`/外部粘贴入口：`decodePercent: true`；
  - `markdownLinks`：保持既有 percent 解码，在解析后归一；
  - `markdownImages.resolveInStorePath`：保持**不做**百分号解码的既有语义，仅在解析后做斜杠/`.`/NFC 归一（先读其单测，不得改坏）；
  - `..`：由既有 resolver 在根内解析后才归一，归一函数只拒绝解析后仍残留 `..` 段/逃逸者；
  - 内部比较点（SSE 路径匹配、tab 身份/恢复比较等）改用 `pathIdentityKey`；store 返回路径与持久化快照路径不改写、不迁移。
- [ ] **Step 3: e2e `PTH-01..06`**：变体拼写经 URL/markdown 入口命中同一 store 文件（读路径精确相等）、逃逸输入被拒且零 store 读、SSE changed 经规范键命中该 tab、NFC/NFD 同身份、既有 PAT-01..09 不回归。
- [ ] **Step 4: 单测 + `build:e2e` + 定向门禁** `run.mjs --label t4 --no-build --spec e2e/b-path-normalize.spec.ts` 全绿。
- [ ] **Step 5: 文档**：`docs/e2e/path-normalization.md` 补 PTH 场景与 §3.3 缺口销账。
- [ ] **Step 6: Commit** `feat(paths): 入口路径规范化与 tab 路径身份归一（S-F3）`。

### Task 5: D5 C-F10 `excludedPatterns` 三入口统一 + `/api/search` exclude

**Files:**
- Create: `apps/web/src/lib/excludeMatch.ts`、`apps/web/src/lib/excludeMatch.test.ts`
- Modify: `apps/web/src/lib/TreeNodeRow.svelte:63`、`apps/web/src/lib/quickOpen.ts`（`excludedName` 收编）
- Modify: `packages/vviewer-core/src/compute/search.ts`（`RemoteGrepRequest.exclude?: string[]`、本地搜索过滤）
- Modify: `apps/web/src/lib/globalSearch.ts`（传递排除 + 旧服务端事后过滤）
- Modify: `server/core/src/search.rs`（`SearchRequest` 加 `#[serde(default)] pub exclude: Vec<String>`；`rg_args`/`grep_args`）
- Modify: `server/src/routes/search.rs`（如只需透传则零改动，先实读确认）
- Tests: `server/core/src/search.rs` 单测；`apps/web/e2e-server/b-compute-global-search-server.spec.ts`（新场景 `CMP-14`）；`apps/web/e2e/` 含 CMP-10/11/13 的全局搜索 UI spec（三入口一致场景）
- Docs: `docs/e2e/quickopen-multisource.md`、`docs/e2e/compute-global-search.md`

**Interfaces:**
- Produces:
  ```ts
  export function isExcludedName(name: string, patterns: readonly string[]): boolean
  export function isExcludedPath(path: string, patterns: readonly string[]): boolean   // 任一段 basename 命中
  export function toRgExcludeGlobs(patterns: readonly string[]): string[]              // exact→!**/p/** + !p；*.ext→!*.ext
  ```
  `RemoteGrepRequest` 新增 `exclude?: string[]`；Rust `SearchRequest` 同字段。
- [ ] **Step 1: 单测先红**：`excludeMatch.test.ts`（匹配语义与现有 `TreeNodeRow` 逐字一致；路径段剪枝；glob 转换）；`search.rs` 新测（`rg_args` 追加 `--glob !…`、`grep_args` 追加 `--exclude/--exclude-dir`、空/缺省不变）。
- [ ] **Step 2: 实现共享模块与三入口接线**：树/QuickOpen 改调共享函数；本地搜索按 `isExcludedPath` 过滤；远程把 `exclude` 下发并保留客户端对旧服务端的事后过滤（同一函数）。
- [ ] **Step 3: 测试**：`pnpm exec vitest run apps/web/src/lib/excludeMatch.test.ts`；`cargo test -p vviewer-core search`（按实际包名先确认）；e2e-server 新场景 CMP-14：带 `exclude` 的 `/api/search` 无命中（exact 目录 + `*.ext` 两种）、不带时命中；UI 场景：设置排除 `node_modules`/`*.log` → 树隐藏/QuickOpen 不列/本地与远程搜索均无命中；取消后恢复；reload 持久。定向门禁全绿。
- [ ] **Step 4: 文档**：两域文档补场景/字段说明；`search.rs` 既有 `glob` 字段语义（包含过滤）注释同步区分 `exclude`。
- [ ] **Step 5: Commit** `feat(search): excludedPatterns 三入口统一，/api/search 新增 exclude 排除字段`。

### Task 6: D7 P-C4 抽屉遮罩 / Esc 优先级 / 点外关闭

**Files:**
- Modify: `apps/web/src/lib/AppShell.svelte`（`drawers`、抽屉遮罩 DOM/样式、Esc 优先级链）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/shell.ts`、`en/shell.ts`（遮罩 aria 若需）
- Modify: `docs/design/semantic-components.md`（若新增语义组件条目，先登记）
- Modify: `apps/web/e2e/b-layout-zen-deep.spec.ts`（LZ-31 扩展或新 LZ 场景）
- Modify: `docs/e2e/shell-zen-breakpoints.md`

**Interfaces:**
- Consumes: `OVERLAY_SELECTOR`（不扩，遮罩不是浮层）、`toggleLeftDrawer`/`toggleRightDrawer` 状态机。
- Produces: 无。

- [ ] **Step 1: 写失败 e2e / 单测**：窄视口 375×667：抽屉开 → 融合菜单/全局搜索叠加可见且抽屉保持；点遮罩关抽屉；Esc 顺序（有浮层 → 关浮层；无浮层抽屉开 → 关抽屉不退 zen；无抽屉 → 退 zen）；桌面无遮罩；无横向溢出。若 Esc 逻辑有纯函数单测先补单测。
- [ ] **Step 2: 确认红后实现**：窄视口抽屉开时渲染遮罩（点击关闭对应/全部抽屉）；`onKey` Esc 分支在「浮层 → 抽屉 → zen」顺序处理；浮层打开不自动收抽屉（保持 LZ-31 现有断言）；新样式走设计 token/z-index。先加载 frontend conventions / semantic-components 文档并登记。
- [ ] **Step 3: `build:e2e` + 定向门禁** `run.mjs --label t6 --no-build --spec e2e/b-layout-zen-deep.spec.ts`（含既有 LZ-30/31）全绿；`axe` 相关组若受新 DOM 影响复跑相关 A11Y 用例。
- [ ] **Step 4: 文档** `docs/e2e/shell-zen-breakpoints.md` 更新；`coverage-matrix §4.3` P-C4 残余在 Task 21 重算。
- [ ] **Step 5: Commit** `feat(shell): 抽屉补遮罩/点外关闭与 Esc 浮层→抽屉→zen 优先级`。

### Task 7: D8 P-G6 跨 1MB 失效域统一回填

**Files:**
- Modify: `apps/web/src/lib/tabsModel.svelte.ts`（`refreshPaths` :437-473、`backfillStreamingSizes` :556+）
- Modify: 对应单测（`tabsModel*.test.ts` 按现状文件定位）
- Modify: `apps/web/e2e/b-sse-size-backfill.spec.ts`（新 STR 场景）
- Modify: `docs/e2e/sse-size-backfill.md` §5

**Interfaces:**
- Consumes: `FULL_LIMIT_BYTES`、`backfillStreamingSizes`、`setSseChangedNotice`、`listChildren` 父目录回填。
- Produces: 无（纯内部行为）。

- [ ] **Step 1: 写失败单测/e2e**：①tab `size=undefined`（≤1MB 失效后）命中 SSE changed → 经父目录回填新鲜 size 后 `rev++` 恰一次；新鲜 size >1MB 走 `size` 已知流式；新鲜 ≤1MB 走全量；②>1MB 既有行为不变；③回填失败/条目无 size 回落即时 `rev++`；④增长提示恰一次、不重复；⑤回填先于 `rev++`（无两轮重渲染）。先跑定向门禁确认红。
- [ ] **Step 2: 实现**：把 `size == null`（失效态）与 `size > FULL_LIMIT_BYTES` 统一进回填队列；回填后写回 `source.size` 再 `rev++` 一次；不回填先 `rev++`；`size === null`（真正未知）维持既有 semantics（不进入无效改写）。
- [ ] **Step 3: 新增直连 S3/DAV watch 调用点锚**：e2e 用 mock direct 来源断言无 SSE/手动刷新可用且无未捕获错误（按产品现状写说明注释，矩阵 §4.3 登记 semantic 锚）。
- [ ] **Step 4: `build:e2e` + 定向门禁** `run.mjs --label t7 --no-build --spec e2e/b-sse-size-backfill.spec.ts` 全绿。
- [ ] **Step 5: 文档** `docs/e2e/sse-size-backfill.md` §5 残余（跨 1MB）销账 + 新场景行。
- [ ] **Step 6: Commit** `fix(sse): 统一 1MB 失效域与流式回填路径，消除永久失去回填`。

### Task 8: D9 触屏手势：tab pointer 重排/长按菜单、列宽触屏、灯箱 pinch e2e（P-E4/P-H4/M-C3）

**Files:**
- Modify: `apps/web/src/lib/TabBar.svelte`（pointer 状态机，保留 HTML5 drag）
- Modify: `apps/web/src/lib/AppShell.svelte`（`.vv-colhandle` touch-action/pointer capture 如缺）
- Modify: `apps/web/e2e/b-touch-profile.spec.ts`（或同域触屏 spec）新增 TP/CDP touch 场景
- Modify: `apps/web/e2e/b-layout-zen-deep.spec.ts` 或灯箱域 spec（pinch 场景 LE-*）
- Modify: `docs/e2e/touch-profile.md`、`docs/e2e/shell-zen-breakpoints.md`、`docs/e2e/markdown-html-docs.md`（灯箱）

**Interfaces:**
- Consumes: `tabOrder.reorderIds`、`TabContextMenu` 既有打开通道、`lightbox.ts` 既有 pinch 实现。
- Produces: 无跨任务接口；统一 pointer 状态机（阈值约 8px 位移 / 500ms 长按，互斥）。

- [ ] **Step 1: 写 e2e（CDP `Input.dispatchTouchEvent`，确认现有能力缺口处先红）**：
  - 列宽把手触屏拖拽 → 宽度变化、clamp、落盘、reload 恢复；
  - tab 触屏拖排：位移>阈值进入重排（原位拒/区尾受理/越区回弹），长按（无位移 500ms）开上下文菜单且松手不重排；pointercancel 清理态；
  - 灯箱：双指 pinch 缩放（scale 变化）/单指接续平移/拖拽松手不误关；灯箱内双指手势不滚动宿主页（嵌套 markdown 可滚页面）；
  - 多渲染实例 owner：两个 markdown 各开灯箱/关闭只影响自身（M-C3）。
- [ ] **Step 2: 实现缺失部分**：`TabBar.svelte` pointer 状态机（触屏/笔；鼠标仍可用原 drag 或统一走 pointer，按实现最简）；列宽把手 touch-action none/pointer capture 校验；灯箱长按若无产品菜单则在域文档登记非目标。
- [ ] **Step 3: `build:e2e` + 定向门禁**（触屏 spec、灯箱 spec、LZ/TP 既有不回归）全绿。
- [ ] **Step 4: 文档** 三域文档补场景与恒真性自查；P-H4 长按非目标说明（如适用）。
- [ ] **Step 5: Commit** `feat(touch): 触屏 tab 指针重排/长按菜单与灯箱 pinch e2e 补强`。

### Task 9: D10 B-12 媒体元数据扩展

**Files:**
- Modify: `packages/vviewer-render-media/src/image.ts`（getMeta 宽高）
- Modify: `packages/vviewer-render-media/src/av.ts`（video 宽高/时长、audio 时长，覆盖 ArtPlayer 与原生 audio 分支）
- Modify: `apps/web/src/lib/ViewerPane.svelte`（`CodeFileMeta` 类型/快照键扩字段）
- Modify: `apps/web/src/lib/metaStore.svelte.ts`、`apps/web/src/lib/MetaPanel.svelte`
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/viewer.ts`、`en/viewer.ts`
- Tests: packages render-media 单测（如存在 getMeta 测）；`apps/web/src/lib/metaStore.test.ts`（若有）；e2e `apps/web/e2e/b-media-office-viewer.spec.ts`（内联最小媒体夹具，新 MEDIA-13）
- Docs: `docs/e2e/media-office-viewer.md`

**Interfaces:**
- Consumes: `ViewerPane` 250ms `startWatchMeta` 轮询 `getMeta`（无需新回调）。
- Produces: `getMeta()` 可选字段 `width?: number; height?: number; duration?: number`（>0 才给）；`FileMetaState` 同名字段（null 无数据）。

- [ ] **Step 1: 单测先红**：image/av 实例 `getMeta` 初始无宽高、媒体 loadedmetadata/decode 后轮询到的字段有值；销毁后不再更新（防迟到事件写入旧实例）；切换 tab 清空。
- [ ] **Step 2: 实现**：image 在 load/decode 后记录自然宽高；audio `loadedmetadata` 取 `duration`；video 两个分支取 `videoWidth/videoHeight/duration`（HLS 逻辑同）；字段只在有限正数时暴露；`ViewerPane` 快照键扩 `w:h:d`，`setFileMeta`/`MetaPanel` 渲染行（i18n 键 zh/en 同集，文案遵循 frontend-conventions）。
- [ ] **Step 3: e2e MEDIA-13**：内联最小 PNG/带时长音频与视频夹具（字节生成，不提交外部二进制）→ 属性面板尺寸/时长行出现且数值正确；切 tab 清空；普通文本/二进制无这些行；零 pageerror。
- [ ] **Step 4: 单测 + `build:e2e` + 定向门禁** 全绿。
- [ ] **Step 5: 文档** `docs/e2e/media-office-viewer.md` 场景行 + 字幕/音轨残余说明（§6.1 D10）。
- [ ] **Step 6: Commit** `feat(media): 图片/音视频属性面板元数据（宽高/时长）与 B-12 锚`。

### Task 10: D11 服务端 watcher 不可读子树容忍

**Files:**
- Modify: `server/src/watch/recovery.rs`（`open_recommended` :512+ 及所需辅助）
- Modify: `server/src/watch/mod.rs` / `hub.rs`（文档注记/回归测试如需要）
- Modify: `docs/deploy.md`（已知残留段落更新）
- Tests: `server/src/watch/recovery.rs` 单测（chmod 000 子目录夹具；root 用户 skip）+ 既有 BUG-68 回归

**Interfaces:**
- Consumes: notify `RecommendedWatcher`、`NotifyConfig::with_follow_symlinks(false)`、`RetryFactory`。
- Produces: 无对外符号变更。

- [ ] **Step 1: 写失败单测**：临时 root 建可读子目录 + `chmod 000` 子目录（`#[cfg(unix)]`，`geteuid()==0` 时 skip 并说明）→ `open_recommended` 成功（backend 非 Poll）、可读文件写入产生事件、不可读子树不刷屏；root 自身不可读仍失败（既有口径）；symlink 不跟随回归绿。先跑 `cargo test -p vviewer-server watch`（按实际包名）确认红。
- [ ] **Step 2: 实现**：不在 notify 递归 walk 中直接 `with_recursive(true)` 撞不可读目录；改为受控遍历（read_dir 跳过 PermissionDenied 子树）逐目录 NonRecursive 注册，新目录事件补挂（或等价最简方案，保持事件路径/根前缀集合语义与 BUG-68 不跟随 symlink）。健康保持 Ok；失败仍走既有退避/降级。
- [ ] **Step 3: 跑 `cargo test`（watch 相关 + 全量）绿。**
- [ ] **Step 4: 文档** `docs/deploy.md:163` 段落改为「不可读目录已跳过子树（2026-12-22）」并保留注意事项。
- [ ] **Step 5: Commit** `fix(watch): recommended watcher 跳过不可读子树不再整根降级轮询`。

### Task 11: D6 C-F7 挂载根搜索降级横幅 e2e + D12 文档销账

**Files:**
- Modify: 全局搜索 UI e2e spec（含 CMP-10/11/13 的文件；新增 `CMP-15` 挂载根降级横幅场景）
- Modify: `docs/e2e/compute-global-search.md`
- Modify: `docs/spec-deviations.md`（#2/#4 状态行、#10 删重复段、#1/#3/#6/#7/#8/#10 维持状态句）
- Modify: `docs/e2e/i18n-locale.md`（L1-c/L1-d 核对结论）

**Interfaces:** 无。

- [ ] **Step 1: 写 C-F7 e2e 场景**：挂载根（mock s3/dav/mount root）+ Ctrl+Shift+F → 断言 `search.mountDegradedHint` 横幅可见（zh/en 目录值）、零远端 `/api/search` 请求、本地补扫命中仍出结果、无错误卡。定向门禁绿。
- [ ] **Step 2: 核对 L1-c/L1-d**：按 spec §6.1 D12 复核生产代码无中文 message（codedError 已覆盖）；实读 `remote.ts`/`compute`/`highlightClient.ts` 与 `i18n-locale.md` §3.1；确已收口则在表中标注「已收口（L1/L2 批次，2026-12-22 复核）」；若有真实残留，登记进本任务并按同构小修（键化/有码）再提交。
- [ ] **Step 3: 改 `spec-deviations.md`**：#2 加「状态（2026-12-22）：已解除（D3）」；#4 加「状态（2026-12-22）：已解除（`981a788f` 已实现拖动平移+双指捏合）」；删除 #10 重复粘贴段（保留一段）；#1/#3/#6/#7/#8/#10 各加「状态：维持（2026-12-22 复核）」一句（不改原文）。
- [ ] **Step 4: Commit** `test(e2e): 挂载根全局搜索降级横幅锚（C-F7）与文档销账`。

---

## Phase 2：partial 69 条逐条处置（按域批量，规则见 spec §6.2）

> 每个 Task 通用步骤：先读 spec §6.2 对应行 + 域文档 + 现有 spec 定位；新场景号按域前缀续编并跑
> `node tools/e2e-scenario-id-guard.mjs check`；`build:e2e` 后定向门禁该域全文件绿；同步域文档
> （场景表 + 恒真性自查）并在 commit 中说明；矩阵逐行状态与计数留到 Task 21 统一重算。若某条实测
> 暴露产品缺陷：先按 systematic-debugging 修产品 + 回归锚，再同一任务提交。

### Task 12: S 簇 partial 补锚（S-A2/A3/A5/B11/C2/D2/E4/G5/G6）

**Files:**
- Modify: `apps/web/e2e/b-app-shell-sources.spec.ts`（或同域 spec）、`b-tab-actions-enrichment.spec.ts`、`b-mounts-*.spec.ts`、`b-git-panel.spec.ts`、`b-encoding-detect.spec.ts` 等按现状定位
- Modify: `docs/e2e/app-shell-sources.md`、`tab-actions-enrichment.md`、`mounts-direct-stores.md`、`git-panel.md`、`extension-bindings.md`、`renderer-picker-signature-encoding.md` 等对应域

**Interfaces:** 无跨任务接口。

- [ ] **Step 1: 写用例并整理断言**（按 spec §6.2 表）：
  - **S-A2**：`addInitScript` 注入 fake `showDirectoryPicker` 返回目录句柄 → 打开文件夹有可见反馈；reject AbortError → 取消提示。
  - **S-A3**：构造 DataTransfer 多文件 drop + 无扩展名文件 → 新建多 tab、无扩展名正常。
  - **S-A5**：错误 token（401）与网络失败（route abort）连接提示面。
  - **S-B11**：拖拽重排 + pinned 边界后 reload → 顺序持久。
  - **S-C2**：全局搜索 Aa/`.*` 实匹配、多根归属、挂载根降级提示（CMP-15 已有则引用）。
  - **S-D2**：编辑代理挂载全流程。
  - **S-E4**：直连 S3/DAV/Git 挂载来源的 Git 面板有/无仓库状态。
  - **S-G5**：默认渲染器偏好扩非 Office 扩展名并持久。
  - **S-G6**：跨渲染器编码展示（code/hex/markdown 等同一 GB18030/BOM 文件）。
- [ ] **Step 2: 跑对应 spec 定向门禁，暴露产品缺陷即修并加回归锚。**
- [ ] **Step 3: 同步各域文档场景表/恒真性自查；`node tools/e2e-scenario-id-guard.mjs check` 绿。**
- [ ] **Step 4: Commit** `test(e2e): S 簇 partial 补锚（S-A2/A3/A5/B11/C2/D2/E4/G5/G6）`。

### Task 13: C 簇 partial 补锚（C-A7/B6/C9/F5/F6/G7/K2）

**Files:**
- Modify: 代码高亮/搜索/编码域 spec：`b-code-*.spec.ts`、`b-compute-global-search-server.spec.ts`、`b-grammar-*.spec.ts`、`b-encoding-detect.spec.ts` 等（现状定位）
- Modify: `packages/vviewer-core/src/compute/search.ts`（C-F5 本地 glob 过滤实现）、对应单测
- Modify: `docs/e2e/code-highlight-degrade.md`、`compute-global-search.md`、`cdn-diagram-engines.md`（C-C9 所在 SW/语法域）、`render-engine-degrade.md`、`ext-bindings`/encoding 域

**Interfaces:**
- Produces（C-F5 本地 glob）：`searchInFiles`/本地 grep 路径消费 `glob?: string`（rg `-g` 同语义：含 `/` 按路径 globstar，否则 basename 匹配）；与远端行为对拍单测。

- [ ] **Step 1: 写用例**：**C-A7** 换行×tree-sitter 组合；**C-B6** html 内嵌 `<script>/<style>` 与 md 围栏真实注入高亮；**C-C9** 非 SW-block mock CDN 的 SW 路由归属/不截胡/注册序/非 jsdelivr 不进缓存；**C-F5** 本地 glob 过滤实现 + e2e-server `/api/search` glob 黑盒 API 场景（与既有无 UI 入口注记一致）；**C-F6** 混合本地+远程+basePath 多源归属端到端；**C-G7** e2e-server 504/413/lineCount 5001/空 range 400；**C-K2** cp1252/euc-kr/big5 chardet 夹具判识。
- [ ] **Step 2: 实现 C-F5 本地 glob** + 单测；修暴露的产品缺陷。
- [ ] **Step 3: 定向门禁（web + e2e-server 相关 spec）绿；style/文档同步；ID guard 绿。**
- [ ] **Step 4: Commit** `test(e2e): C 簇 partial 补锚并实现本地 glob 过滤（C-A7/B6/C9/F5/F6/G7/K2）`。

### Task 14: M 簇 partial 补锚 I（M-B5/B6/B7/C5/C7/C8）

**Files:**
- Modify: `apps/web/e2e/` markdown 系 spec（`t-md.spec.ts`、`b-md-export.spec.ts`、`b-markdown-html-docs-pipeline.spec.ts`、`b-markdown-links.spec.ts` 等现状定位）
- Modify: `apps/web/e2e-server/` 双引擎对拍 spec（`t-cmp.spec.ts` / `b-markdown-html-docs-server.spec.ts`）
- Modify: `docs/e2e/markdown-html-docs.md`、`markdown-external-media.md`、`md export` 域文档

**Interfaces:** 无。

- [ ] **Step 1: 写用例**：**M-B5** 相对图 >20MB 拒绝、缺失 404 降级、MIME；**M-B6** 外链 `<a>` web 真实点击不接管/导航语义；**M-B7** 双引擎扩展语法/HTML/媒体对拍（e2e-server comrak 形态）；**M-C5** 非 A4 页型仅单测/UI 固定 A4 → 不改产品，域文档写明登记理由（若打印页型可黑盒断言则加锚）；**M-C7** 已放行外链图导出；**M-C8** 导出搜索高亮态/图表源码视图态/打印不可用降级。
- [ ] **Step 2: 定向门禁绿（含 e2e-server 对应用例）；暴露缺陷即修。**
- [ ] **Step 3: 文档同步；ID guard 绿。**
- [ ] **Step 4: Commit** `test(e2e): M 簇 partial 补锚 I（M-B5/B6/B7/C7/C8 与 C5 登记）`。

### Task 15: M 簇 partial 补锚 II + PDF 夹具接入（M-D7/D9/E2/E5）

**Files:**
- Modify: `apps/web/e2e/` 图表/PDF spec（`b-md-diagrams*.spec.ts`、`b-pdf-range.spec.ts`、`b-media-office-viewer.spec.ts` 等现状定位）
- Modify: `apps/web/e2e/b-pdf-range.spec.ts` / 门禁脚本（`.temp/e2e-gate/run.mjs` 本地工件，或测试 `beforeAll` 自动生成夹具，二选一按现状最简并文档化）
- Modify: `.github/workflows/ci.yml`（如 CI e2e-prep 需生成 PDF 夹具；仅当自动生成方案需 CI 前置）
- Modify: 相关域文档（`diagram-file-renderers.md`、`md diagrams` 域、`pdf-range-transport.md`、`media-office-viewer.md`）

**Interfaces:** 无。

- [ ] **Step 1: 夹具接入**：让 `tools/gen-e2e-pdf-linearized.py` 产出的 `progressive.pdf` 在本地全量门禁与 CI 前置（或测试 beforeAll）自动生成，PDF-RANGE-01/03/05/07 不再 skip（先实跑确认）。
- [ ] **Step 2: 写用例**：**M-D7** 8 引擎真网经 `routeRealPrefix`（不可达 skip 并如实注明）；**M-D9** `allowRemote=false` 外联闸、DIA-X-06/10；**M-E2** 上述夹具运行（含渐进/取消/中段失败面）；**M-E5** PDF 搜索跨页精确计数/大小写开关/缩放后重搜。
- [ ] **Step 3: 定向门禁（web + e2e-server）绿；CI 若改 workflow 需过 `check-workflow-schema`。**
- [ ] **Step 4: 文档同步；ID guard 绿。**
- [ ] **Step 5: Commit** `test(e2e): M 簇 partial 补锚 II 与 PDF 线性化夹具自动生成（M-D7/D9/E2/E5）`。

### Task 16: B 簇 partial 补锚 I：媒体/文档（B-1/4/5/6/7/9/14/17/19/22）

**Files:**
- Modify: `apps/web/e2e/` 媒体/文档 spec（`b-media-office-viewer.spec.ts`、`b-encoding-detect.spec.ts`、`t-media.spec.ts` 等现状定位；必要时新建域 spec）
- Modify: `docs/e2e/media-office-viewer.md`、`binary-hex-archive.md`、相关域

**Interfaces:** 无。

- [ ] **Step 1: 写用例（内联字节/程序化夹具，不提交外部二进制）**：**B-1** png/jpeg/gif/webp/avif/bmp/ico/svg 全格式；**B-4** SVG foreignObject/外链 href/src 剥除；**B-5** EXIF Orientation 矩阵；**B-6** 10s 超时/切 tab 取消；**B-7** mov/webm/ogg/aac/opus MIME 分派；**B-9** flac/aac/m4a/opus/oga/weba audio 控件；**B-14** PDF 搜索大小写/跨页/缩放后重搜；**B-17** 加密 PDF 错误面（口令输入非目标注明）；**B-19** xlsx 200 列截断/空 sheet/xls/xlsm；**B-22** 畸形 OOXML 错误卡。
- [ ] **Step 2: 定向门禁绿；暴露缺陷即修并加回归锚。**
- [ ] **Step 3: 文档同步；ID guard 绿。**
- [ ] **Step 4: Commit** `test(e2e): B 簇媒体/文档 partial 补锚（B-1..B-22）`。

### Task 17: B 簇 partial 补锚 II：二进制/归档/foreign（B-26/30/36/37/40/41/42）

**Files:**
- Modify: `apps/web/e2e/b-binary-hex-archive.spec.ts`、`t-bin.spec.ts`、foreign office / 用户反馈系 spec、`b-cdn-profiles*.spec.ts` 等现状定位
- Modify: `docs/e2e/binary-hex-archive.md`、`file-viewer-foreign-bridge.md`、`cdn-profiles-ext.md` 等

**Interfaces:** 无。

- [ ] **Step 1: 写用例**：**B-26** JPEG/GIF/PDF/ZIP/GZIP/PE/Mach-O/class magic + EOCD 尾窗/截断；**B-30** hex worker URL 缺失/worker 异常/搜索中取消；**B-36** zip64/200MB 上限/rar/7z/cab/cpio（可生成夹具有责任生成脚本或内联；不可生成走产品错误面锚并如实注明）；**B-37** heic/heif、pgp/gpg/jws、design 其余、ppt/pot 扩展名桥接；**B-40** CDN 自定义域/全阻断/失败回落；**B-41** foreign 缩放/open-as 往返/销毁/取消/SSE 重渲染/512MB 防线/检索禁用/mount 串行；**B-42** 语料一致性改强断言（manifest 非空 + FIXTURES ⊆ manifest）。
- [ ] **Step 2: 定向门禁绿；暴露缺陷即修。**
- [ ] **Step 3: 文档同步；ID guard 绿。**
- [ ] **Step 4: Commit** `test(e2e): B 簇二进制/归档/foreign partial 补锚（B-26..B-42）`。

### Task 18: P 簇 partial 补锚（P-A4/A8/B6/B9/C7/D8/E5/F3/F5/G7）

**Files:**
- Modify: `apps/web/e2e/fix-pwa.spec.ts`、`b-sw-runtime-cache.spec.ts`、`b-pwa-mobile-performance.spec.ts`、`b-settings-center-deep.spec.ts`、`b-layout-zen-deep.spec.ts`、`b-touch-profile.spec.ts`、`b-sse-size-backfill.spec.ts` 等现状定位
- Modify: 对应域文档（`pwa-mobile-performance.md`、`sw-runtime-cache.md`、`shell-zen-breakpoints.md`、`touch-profile.md`、`sse-size-backfill.md` 等）

**Interfaces:** 无。

- [ ] **Step 1: 写用例**：**P-A4** autoUpdate 自动 reload 接管；**P-A8** setOffline 树展开/文件打开失败提示 + 离线字体/主题组合；**P-B6** mock `CacheStorage.put` 抛 QuotaExceeded → purge 兜底；**P-B9** 换版保持 session/workspace/themes/iconThemes + precache 单份；**P-C7** 状态栏 padding + 抽屉触控目标 ≥40px；**P-D8** zen × HTML 沙箱/代码大纲（按非浮层行为断言）；**P-E5** mobile project touch×zen 显式锚；**P-F3** 快滑惯性合成时序敏感 → 保留 partial 并在域文档写明理由与触发条件；**P-F5** 移动首帧/堆预算（保守确定性采样）；**P-G7** 树重建展开态用户语义断言。
- [ ] **Step 2: 定向门禁绿（chromium/mobile 适用）；暴露缺陷即修。**
- [ ] **Step 3: 文档同步；ID guard 绿。**
- [ ] **Step 4: Commit** `test(e2e): P 簇 partial 补锚（P-A4..P-G7，P-F3 登记）`。

### Task 19: T 簇 partial 补锚（T-SC3/5/8/12、T-TH10、T-FN5、T-IC4/8/9、T-I18N5、T-A11Y3、T-TB4）

**Files:**
- Modify: `apps/web/e2e/b-settings-center.spec.ts`、`b-settings-center-deep.spec.ts`、`b-theme-system.spec.ts`、`b-fonts-preset-sources.spec.ts`、`b-icon-themes-openvsx.spec.ts`、`b-openvsx*.spec.ts`、`b-i18n-locale.spec.ts`、`b-a11y-axe.spec.ts`、`b-tabbar-menu.spec.ts` 等现状定位
- Modify: 对应域文档（`settings-center.md`、`theme-system.md`、`fonts-preset-sources.md`、`icon-themes-openvsx.md`、`i18n-locale.md`、`a11y-axe.md`、`tab-actions-enrichment.md`/`tabbar-menu.md`）

**Interfaces:** 无。

- [ ] **Step 1: 写用例**：**T-SC3** 嵌套校验（iconThemes/cdn/layout/markdown/storage）；**T-SC5** 多组同改整体放弃；**T-SC8** 不可解析 JSON/schemaVersion 非法/非对象导入；**T-SC12** 恢复出厂种子 themes/iconThemes/fonts/mounts stores；**T-TH10** 主题导入 type 非法/坏 JSON/vsix 无 themes/超 1MB；**T-FN5** ttf/otf/woff 上传 + 损坏文件；**T-IC4** 缺字体/坏 JSON/超 1MB 错误面 + reload 持久；**T-IC8** vsix 直链形态 + http/外域/非法输入拒绝；**T-IC9** 缺 manifest/download/version/不可解析/网络失败/多主题原子回滚；**T-I18N5** 其余 6 个 en 动态面零汉字/无裸码；**T-A11Y3** AA color-contrast + 动态弹层 + en/dark 全扫（违规即修产品 + 回归）；**T-TB4** 菜单主题 ✓ 与设置中心联动。
- [ ] **Step 2: 定向门禁绿；修复暴露的 a11y/产品缺陷。**
- [ ] **Step 3: 文档同步；ID guard 绿。**
- [ ] **Step 4: Commit** `test(e2e): T 簇 partial 补锚（设置/主题/字体/图标/i18n/a11y 等）`。

---

## Phase 3：矩阵收口、门禁、评审、推送

### Task 20: 覆盖矩阵重算与残余收口

**Files:**
- Modify: `docs/e2e/coverage-matrix.md`（§1.2 计数与公式、§2 逐行状态/锚、§3 组合矩阵、§4.2 gap 表、§4.3 partial 残余表、§4.4 自查）
- Modify: `docs/e2e/README.md`（§2.1 索引计数/场景范围如有变动）
- Modify: 文档锚守卫测试（`apps/web/src/lib/e2eDocAnchors.test.ts`、`designDocAnchors.test.ts` 等按实况）
- Modify: 任何引用旧覆盖数字的文档（rg 全量搜旧数：`257`、`69`、`97.90`、`77.18` 等，按实际新值替换）

**Interfaces:** 无。

- [ ] **Step 1: 按最终实况重算矩阵**：`gap` 必须为 0（原 7 条全部转 covered/partial/excluded 且理由在案）；69 条 partial 逐条有终态（对照 spec §6.2 表；登记项只保留有书面理由者）；写出新的 §1.2 计数与可复算公式；严格 covered-only 必须 ≥90%（力争 ≥95%），若未达标回到对应任务补锚/修产品，不得改口径凑数。
- [ ] **Step 2: 残余表清理**：§4.3 删除已收口残余；保留项写清理由与触发条件；§4.2 为「无（已清零）」或仅列明确说明。
- [ ] **Step 3: 文档同步与锚测试**：`pnpm exec vitest run apps/web/src/lib/e2eDocAnchors.test.ts apps/web/src/lib/designDocAnchors.test.ts`（及仓库内同类锚测试）全绿；`node tools/e2e-scenario-id-guard.mjs check` 绿；`node tools/e2e-list-guard.mjs`（如存在）按现状；README 索引同步。
- [ ] **Step 4: Commit** `docs(e2e): 覆盖矩阵重算——gap 清零与 partial 逐条终态/残余收口`。

### Task 21: 全量门禁与修复

**Files:** 视失败面而定（只修真实失败/回归）。

- [ ] **Step 1: 静态门禁**：`pnpm exec vitest run`、`pnpm lint`、`pnpm typecheck`、`cargo test`（server/workspace 按仓库习惯）、`node tools/check-e2e-surfaces.mjs`、`node tools/e2e-scenario-id-guard.mjs check`、`node tools/check-workflow-schema/check-workflow-schema.mjs`（如改 workflow）——全绿。
- [ ] **Step 2: 构建 + 定向新增/改动 spec 全量串行门禁**：`pnpm --filter web build:e2e` 后按域跑；再跑 e2e-server 套件（`run.mjs --label final --with-server` 或既有 server 套件入口，按 `.temp/e2e-gate/run.mjs` 实际用法）、vscode e2e（如环境具备）。
- [ ] **Step 3: 全量 e2e 门禁**：`node .temp/e2e-gate/run.mjs --label final-full`（含 build 或按脚本前置）串行全量；对失败按既有 flaky 谱系（`docs/e2e/README.md` §3.2）分诊：仅允许复跑绿的同谱系 flaky 或既有 skip；任何新增红必须修代码/断言后重跑。
- [ ] **Step 4: 记录门禁结果**（计数、耗时、flaky 分诊）并在必要时补 flaky 谱系登记（四要素：场景号/spec:行/失败形态/判据/日期）。根因修复 commit 按原子化分提交。
- [ ] **Step 5: Commit**（修复提交；若仅记录则 `docs(e2e): ...`）。

### Task 22: 终审、修复波、推送与 CI

**Files:** 视评审意见而定。

- [ ] **Step 1: whole-branch 终审**（独立评审员，未参与实施；four 视角或整批 diff 评审）：C/I/M 全修不设递延档（memory 纪律）；每条修复原子提交并回归定向门禁；破坏性意见先复现核实。
- [ ] **Step 2: 再次确认门禁绿**（受修复影响的面 + 快速静态门禁）。
- [ ] **Step 3: 推送**：按本机环境说明用 `push` 包装命令推送 origin（GitHub）；确认工作树干净、无占位设备文件入库。
- [ ] **Step 4: 盯 CI**：只盯 `workflowName=="CI"`；失败读 log 分诊→修→重推，直到 CI success；回报最终 commit、矩阵终值（covered/partial/gap/excluded 与严格 covered-only）、门禁结果与残余清单。
- [ ] **Step 5: 更新 memory**（项目决策/终态；不把代码已记录的内容写入 memory）。

---

## Self-Review 记录（写计划时自查）

1. **Spec 覆盖**：spec §6.1 D1–D12 映射到 Task 1–11（D3→Task3、D4→4、D5→5、D7→6、D8→7、D9→8、D10→9、D11→10、D1→1、D2→2、D6+D12→11）；spec §6.2 的 69 条 partial 全部分配到 Task 12–19；§6.3 矩阵→Task 20；§6.4 夹具策略用于 Task 9/13/15/16/17；§7 验收→Task 20/21；§8 风险写入 Review Focus/Task 21 分诊。
2. **Step 扫描**：产品任务均有「写失败测试→跑确认红→实现→跑绿→文档→commit」；partial 任务给出各 FP 断言要点与通用门禁/文档/ID 守卫步骤。spec §9 明确留给 builder 的细节（启动时序、归一 API 形态、遮罩 DOM、回填合并、watcher 实现、夹具/编号）未在计划中越权锁死。
3. **类型一致性**：`takeTokenBootstrap`、`normalizeEntryPath`/`pathIdentityKey`、`isExcludedName`/`isExcludedPath`/`toRgExcludeGlobs`、`RemoteGrepRequest.exclude`、`getMeta` 扩展字段与各任务 Interfaces 一致；无跨任务重名/错名。
4. **Review Focus**：6 条（token 泄漏/时序、搜索 exclude 兼容、路径归一副作用、SSE 回填竞态、触屏手势互斥、watcher 健壮性）均已在对应 Task 的测试步骤中落到具体断言。
5. **比例**：计划按 spec 结构给接口与断言要点，未转录实现体；partial 任务把断言要点委托给 spec §6.2 表与域文档，避免把 69 条代码写进计划。
