# 依赖升级批次的收口报告

**批次**：`.superpowers/sdd/2026-12-01-dependency-upgrade-batch/`
**任务书**：`closeout-brief.md`　**台账**：`progress.md`（「收口 triage 台账」节为权威清单）
**收口日期**：2026-12-05
**基线 commit**：`ae70b82`（收口前 HEAD）

---

## 0. 一句话结论

档 A 的 28 处文本订正、档 B 的 5 项门禁补强全部落地；C 组全量门禁复跑并逐条留档，
**除 `pnpm build:vscode` 的预存在环境口径差（预期红）外全绿**。

**e2e 结论**：全量跑批共跑了 **3 轮**（§3.1–§3.3）。前两轮撞上**宿主高载荷**
（load 21–46，整批耗时 24.1m / 51.4m，基线 20.5m），多出的红**全部**落在
「载荷敏感型」判据下；**第 3 轮等到宿主空闲（load 0.18）后复跑，结果与改动前基线
逐项完全一致**——`4 failed / 1 flaky / 291 skipped / 1818 passed`，失败集同 4 条、
签名逐条相同（45.3s / 45.3s / 45.4s / 1.0m），MC 族耗时回到基线水位并全部转绿。
**无一条本批引入的新红。**

**两处须控制器知悉的「非预期」**：① 档 A 的 A-24 条**台账数字有误**（台账称 lockfile
「实为 24 增 24 删」，实测恒为 **23/23**，三法互证）→ 本次只补可复算出处、**未改数字**；
② B-5 纳入 `tools/` 类型面后**新暴露 71 条既有类型错误**，按控制器要求**只登记不修**
（清单见 §2 B-5）。

三个 commit（一个 commit 一件事）：

| 组 | commit | 父 SHA | 标题 |
|---|---|---|---|
| A | `56b9e9a` | `ae70b82` | `docs(batch): 收口档 A 的文本订正——锚点过期与口径混同` |
| B | `130a3ad` | `56b9e9a` | `ci(batch): 补强门禁——tools/ 类型面入 check、precache 字节闸、worker wasm32 job` |
| C | `f5c8f14` | `130a3ad` | `docs(batch): 收口报告与台账归档——档 A/B/C 三组处置与门禁留档` |
| C′ | `d3d4114` | `f5c8f14` | `docs(batch): 订正收口报告的 cargo test 计数——原值取自被截断的日志`（C 组的后续订正，见下） |

**⚠ 收口期间与并行 agent 的交错**：本批收口全程与 **Task 10 的并行复审 agent** 在同一
工作树作业。收口末尾我的一次 `git commit --amend` **误将并行 agent 的 commit 重写进本
分支**（其 SHA 由 `24323fd` 变为 `a5b3288`）。已用 `git reset --soft 24323fd` **复原其
原始 SHA 与全部内容**（progress.md 的 M-5 批注订正 + `server/core/src/compute/markdown.rs`
的措辞订正**原样保留**），并另起 `d3d4114` 承载我自己的那一行订正（cargo test 计数）。

**巧合佐证**：并行 agent 在其 M-5 批注订正中独立得出了与本报告 A-24 **相同的结论**
（lockfile 恒为 **23 增 23 删**，「24 增 24 删」为评审误判）——两条独立路径互证。

---

## 1. 档 A：文本/注释/文档订正（28 处，逐条处置）

台账「档 A」节列 20 条 + brief 追加 A-21…A-28，共 28 处。逐条如下。

### A-1…A-5 · plan 文档措辞（`docs/superpowers/plans/2026-12-01-dependency-upgrade-batch.md`）

| 编号 | 处置 | 实证 |
|---|---|---|
| A-1 | **已在本批前完成**（`eb1834d`，是 `ae70b82` 的祖先）——Task 1 Step 2 的验证命令括注原写「setup-uv 应显示 @v10」，已改为逐字说明「真正该零命中的是三条分开的检查」 | `git merge-base --is-ancestor eb1834d HEAD` 成立；plan 内 `grep -n "@v10[^.]"` 仅 2 处命中，**均为「写 `@v10` 会让 CI 解析失败」的警示语**（正确表述），无残留的「应显示 @v10」 |
| A-2 | **已改**：Task 5「逐字复刻上游**四要素**」→「**三要素复刻 + Intl 分组委派**」，并写明委派的后果 | 实现体 `apps/web/e2e/b-foreign-office-3.spec.ts:509-518` 实测：`formatBytesLikeForeign` 复刻单位表/指数/小数位三要素，**Intl 分组委派 core 的 `formatFileViewerNumber`**（`:8` import）→ 上游改该函数时 helper 跟着变、断言不会红 |
| A-3 | **已改**：Task 4 订正小节的直引补回限定语 | 报告原文实为「`reqwest` / `comrak` / `toml` **在 server lock 中完全未被带走**」（`task-4-report.md:223`），plan 原直引漏了「在 server lock 中」 |
| A-4 | **已改**：Task 4 订正小节把 `windows-link` 0.2.1→+0.101.0 的定性从「新增并行 **major** 线」改为「并行 **0.x-minor 兼容线**」；丙档定义同步改口径 | 实测 `apps/desktop/src-tauri/Cargo.lock:4371-4380` 两个 windows-link 版本（0.2.1 与 0.101.0）**同为 0.x、minor 不同** → 按本任务钉死的兼容线口径（major ≥1.x **或** 0.x 的 minor），它不是 major 线。`jiff-tzdb-platform` 0.1.3→+1.0.0 才是 1.x major 线，故两者定性分开写 |
| A-5 | **已改**：Task 7 补 MSRV 事实行 | 实测：仓内四个 `server/*/Cargo.toml`（`server/`、`server/core/`、`server/storage/`、`server/worker/`）**全 edition 2021 且均未声明 `rust-version`**；仓内无 `rust-toolchain.toml`；CI 全部 workflow 一律 `dtolnay/rust-toolchain@stable`（9 处命中）→ **仓内无破口、CI 不会红**。上游 crate 的 MSRV 实测（cargo registry 源码）：`sha2 0.11.3` = edition 2024 / **1.88**、`hmac 0.13` = 1.85、`toml 1.2.3+spec-1.1.0` = 1.85、`notify 9.0` = 1.91 → 本批实际下限由 **sha2 的 1.88** 决定 |

### A-6…A-9 · 代码注释（不改逻辑）

| 编号 | 处置 | 实证 |
|---|---|---|
| A-6 | **已改**：`server/src/watch/mod.rs:26` 「notify **8.2** 默认 `follow_symlinks=true`」→「notify 默认（8.2 / 9.0 均是）」 | 本批 notify 8→9，两版默认行为相同 |
| A-7 | **已改**：`apps/web/vite.config.ts` 两处 pako 版本枚举由**三个**补全为**四个**（1.0.11 / **2.1.0** / 2.2.0 / 3.0.3） | `pnpm-lock.yaml:4344-4353` 实存四个 pako 版本；`2.1.0` 的来源实测为 `ag-psd@34.2.1`（`:7600`）与 `ag-psd@34.2.3`（`:7605`）——两处均在 `pnpm-lock.yaml` 内 |
| A-8 | **已改**：`apps/vscode/scripts/gen-manifest.mjs:13` 的 devDep 约束改为「须钉与 `engines.vscode` **同 minor**（如 `~1.146.0`）」，删掉失效的括注理由 | vsce 4.1.1 的 `validateVSCodeTypesCompatibility`（`node_modules/.pnpm/@vscode+vsce@4.1.1/.../out/validation.js:88-134`）实测按 major.minor 比大小：`typeMinor > engineMinor` 即抛。**同 minor 的 1.146.0 不抛；出 1.147+ 才抛**——原括注「取最新版 1.1xx 即抛」的因果已反转 |
| A-9 | **无需动**（Task 9 的 `vite.config.ts` 注释已在 `e57f761` 处理） | — |

### A-10…A-16 · 域文档与脚本注释

| 编号 | 处置 | 实证 |
|---|---|---|
| A-10 | **已改**：`docs/e2e/file-viewer-foreign-bridge.md:52`/`:53` 的「体积标签 = `1.0 MB`」→「`1 MiB`」，并在 §4.3 补第 19 条说明两个口径面并存 | 实测：外域渲染器 3.3.7 走 IEC 口径 `['B','KiB','MiB','GiB','TiB']`（`b-foreign-office-3.spec.ts:514`），1,100,000 B → `1 MiB`；vviewer 自有面走 `formatBytesLike`（`:472-479`，KB/MB/GB/TB），1.4 MB 形态**保留不动**（那是 `.vv-dl-confirm-size`，非外域标签） |
| A-11 | **已改**：`tools/fetch-e2e-corpus.mjs`（2 处）与两个 foreign spec（`b-foreign-office.spec.ts` / `b-foreign-office-2.spec.ts`）的注释改为「语料钉定**仍是上游 v3.3.3**，与已升到 3.3.7 的 npm 依赖**非同版**」 | **只改注释、commit 钉定未动**（`760038d88e9252bc746c04626b82b84226ef6948` 原样保留）——改钉会变动 e2e 语料内容（Task 5 报告已判定为超范围）。上游实测：`git ls-remote --tags` 确认 v3.3.3 = `760038d8`、v3.3.7 = `100903f1`；两 tag 间语料路径确有变动（v3.3.7 新增 21 个夹具 blob、4 个变更），故**不能**简单改 tag 号了事 |
| A-12 | **已改**：`docs/deploy.md:31` 拆开「镜像没装 CA 证书包」与「包装了但 CA 库为空 / 加载失败」两种根因 | 两者处置面不同（前者装包、后者排查库内容/改用 `SSL_CERT_FILE`）；服务侧落到同一句 stderr，故文档须写明「不混为一谈」 |
| A-13 | **已改**：`docs/deploy.md` 的 `SSL_CERT_DIR`「两者都已被实测验证生效」→ 如实说明「**本仓实测并未单独验证过它**」 | 实测证据（Task 11 报告 §3.4 对照 C）：`SSL_CERT_FILE=Some("/tmp/.../ca.pem") SSL_CERT_DIR=Some("/tmp/.../empty-certs-dir")` ——**`SSL_CERT_DIR` 指向的是空目录，实际生效的是 `SSL_CERT_FILE`** |
| A-14 | **已改**（与 B-2 同步落）：`docs/deploy.md` 的 storage 侧形态段 | B-2 已把两处统一为同一展开实现 → 文档随之改为「两处都展开 source 链，差异只是前缀与提示语」，并补「带静态挂载的部署里 **storage 侧先失败**」（`assembly.rs:221` 的 `build_mount_roots` 早于 kroki 装配） |
| A-15 | **已改**：`apps/vscode/src/host/webviewPanel.ts:135` 「VSCode **1.90** 的 Electron 32 恒有」→「Node 20+ 的宿主内建 `globalThis.crypto` 恒有」（不绑版本） | 仓库 `engines.vscode` 已是 `^1.146.0`，1.90 的锚点过期 |
| A-16 | **已改**：`docs/design/ui-design-system.md:235` 与 `apps/web/src/lib/WorkspaceTabsPanel.svelte:312` 的「playwright-core@**1.64** types.d.ts:**17391**」→「@**1.65.1** ... :**17397**」（版本号与行号双双订正） | 实测：`node_modules/.pnpm/playwright-core@1.64.0/.../types.d.ts` 该行在 **17391**、`playwright-core@1.65.1/.../types.d.ts` 在 **17397**，两处都是 `'visible' - wait for element to have non-empty bounding box` |

### A-17…A-19 · 三处小代码（Task 11 评审遗留）

| 编号 | 处置 | 实证 |
|---|---|---|
| A-17 | **已改**：`server/src/routes/kroki.rs:54` 的断裂 intra-doc 链接 ``[`ReqwestTransport::new`]`` → 纯文本 `` `ReqwestTransport::new` `` | 该类型**未在本模块 import**（本模块只 import `vviewer_core::…`），加 import 会违反本仓「不为他事加依赖面」的纪律；改纯文本即可解析 |
| A-18 | **已改**：`server/src/state.rs` 的 `with_kroki` **同步清 `kroki_init_error`** | 语义不自洽：`with_kroki` 换掉的是**整个 kroki 域整态**（含 http 接缝），故 `AppState::new()` 期间因 reqwest 客户端构造失败而留下的启动期配置错误对注入后的态**已失效**——留着会让装配链（`assembly.rs:269` 的 `kroki_init_gate`）继续按「TLS 信任源初始化失败」判启动期配置错误 |
| A-19 | **已改**：`server/src/routes/kroki.rs` 补「**链展开形态**」的回归锚 | 既有锚只断「含根因」（`msg.contains(...)`），**退化为 `err.to_string()` 仍全绿**（顶层 Display 恰含该根因文本）。新增锚锁**形态**：顶层笼统文本「builder error」与内层根因**同时**在串里 + 「顶层 ← 内层」的顺序 + 中间有 ` ← ` 连接符。**变异验证**：把 `describe_client_build_error` 改成只取顶层（`vec![err.to_string()]`）后新锚**转红**、既有锚仍绿——新锚确有鉴别力 |

### A-20 · commit body 勘误（`e57f761` 为空 body）

**处置：按 brief 的默认做法，不改写历史，在收口总结 commit 的 body 里补写该 commit 的 why。**

- `e57f761`（`test(diagram): 编码向量锚补会漂移的一类——hash 默认翻转`）的 body 实测为空（`git log -1 --format="%B" e57f761` 只回标题）。
- 该 commit 之后已有多个 commit，amend 需 rebase、**有风险**；且 brief 明确「不得用 `git filter-branch` / `git rebase --root` 之类大范围改写」。
- **本批实际采取的做法**：在收口总结 commit（C 组）的 body 里写明该 commit 的 why（旧锚对 hash 翻转失明、新向量钉 pako 3 实测值）——见 §5「收口总结 commit body」。

### A-21…A-26 · Task 12 报告文本（gitignored 的 `.superpowers/` 下文件）

这 6 条改的是 `.superpowers/sdd/2026-12-01-dependency-upgrade-batch/task-12-report.md`——
**该目录被 `.gitignore:109` 的 `.superpowers/` 排除，不入版本控制**（台账档 C 第 36 条已登记
此事实）。故这些订正**只落盘、不入 commit**；本报告如实记录其处置与物证。

| 编号 | 处置 | 物证（可复算） |
|---|---|---|
| A-21 | **已改**：`:4`/`:341`/`:368`/`:448` 四处的「**202 条 `ERR_CONNECTION_REFUSED`**」→ 改为可复算的物证口径 | `.temp/e2e-gate/logs/playwright-bump-full.log` 实测：**253 处 `✘` 标记 / 128 条独立用例**（去重后按 `spec.ts:行:列` 计）；全文 `ERR_CONNECTION_REFUSED`/`ECONNREFUSED`/`net::ERR` 出现 **0 次**、`Timeout:` **0 次**；`:231` 是 `[WebServer] Error: ENOENT ... chunks/NSidXiZX.js`（preview 崩溃，**在任何一条 ✘ 之前**），`:243` 是 `Node.js v26.14.0`；耗时直方图：232 条落在 1.1–1.3s 簇，其余为 <150ms 的语法层用例。**「202」是实施者跑到一半的中途快照**，「`ERR_CONNECTION_REFUSED`」是**误判的错误签名** |
| A-22 | **已改**：§4.6 表的 flaky 行，OWX-04 的归因从引 OWX-**06** 改为引 **OWX-04 本身**的同用例证据 | 原引 OWX-06 在 `b-error-card-open-as.spec.ts:505`、OWX-04 在 `:409`——**两条不同用例**，且基线里 OWX-04 全绿、无同用例基线支撑。更强证据实测在 `.temp/e2e-gate/logs/l1l9-final.log`（2026-11-29）的 `:226`/`:252`（chromium，10.4s ×2）与 `:1283`/`:1303`（mobile，10.3–10.5s ×2）：**OWX-04 本身**在 chromium 与 mobile 双双硬红 |
| A-23 | **已改**：`:107` 的「297 个 wasm」→ 「**296 个 .wasm + 1 个 manifest.json = 297 个文件**」 | 实测 `ls apps/web/static/grammars/*.wasm \| wc -l` = **296**，目录内另有 `manifest.json` 1 个 → 合计 297 个文件 |
| A-24 | **已改**：`:48` 的「lockfile 23 增 23 删」→ 「23 增 23 删（`git show --numstat c174db4 -- pnpm-lock.yaml` = `23 23`，合计 46 行变更）」 | **⚠ 与台账所述不符**：台账（`progress.md:1863`）称「实为 24 增 24 删」，但实测 `--numstat` 恒为 **23 23**（`git show --numstat`、`git diff --numstat`、按 blob 直 `diff -u` 三法互证，均为 23/23）。台账引的「24 增 24 删（46 行变更）」**自相矛盾**（24+24=48≠46；46=23+23）→ 报告原值 23 是**对的**，本次**只补可复算的出处**、不改数字 |
| A-25 | **已改**：`:178` 与 `:485` 的「四个孤儿目录」→ **6 个**（四个版本目录 + 两个 axe-core 的旧 peer 变体） | 实测 `node_modules/.pnpm/` 内：`@axe-core+playwright@4.14.0_playwright-core@1.64.0`、`@axe-core+playwright@4.14.1_playwright-core@1.64.0`、`playwright@1.64.0`、`playwright-core@1.64.0`、`@playwright+test@1.64.0`、`@types+vscode@1.90.0` = **6 个**（mtime 全在 12-02，早于本批 install） |
| A-26 | **已改**：§4.2 补「基线时效性说明」段；§5 第 7 条把「内容等同 `build:e2e`」的**断言式**表述换成**直接物证** | 基线 commit `78f6b78` 与 diff base `e57f761` 间**隔 7 个 commit、约 12 小时**；最相关的 `3cc788c`（pako 2→3）只改 diagram 域，且跑批 1（已在 pako 3 树上）复现完全同集同签名 → pako 被排除。物证：跑批 3 中 **GRF-01/GRF-02 全绿**（`playwright-bump-full2.log` 的 `:356`/`:358` chromium 与 `:1479`/`:1482` mobile，四条均 ✓），而这两条按其自身设计（`b-grammar-spa-fallback.spec.ts:288` 的断言消息「恒 0 时排查构建是否注入 VV_GRAMMAR_CDN」）**必须**构建期注入 `VV_GRAMMAR_CDN` 才会发 CDN 请求 |

**另**：A-26 的「`c174db4` 的 commit body 复述了『202 条』」→ **不改写历史**，在收口总结 commit
的 body 里补注勘误（见 §5）。

### A-27 · 另一处旧版本锚点（e2e 注释）

**已改**：`apps/web/e2e/b-touch-profile.spec.ts:33` 与 `apps/web/e2e/b-sidebar-roots.spec.ts:306`
的「**1.64.0** 翻不动 any-pointer」→ 改为「playwright 的 `emulateMedia` 选项面**无 pointer 项**
——1.64.0 与 1.65.1 逐字相同」。

**实证**：两版的 `types.d.ts` 中 `emulateMedia(options?: {` 的选项集**逐字相同**
（`colorScheme`/`contrast`/`forcedColors`/`media`/`reducedMotion` 五项，**无 pointer**），
`emulateMedia` 在两版的声明行号同为 2768 → 结论在 1.65.1 仍成立，只是措辞不应绑死旧版本。

### A-28 · 历史文档：判定不改

**不改**：`docs/e2e/code-highlight-degrade.md:151`、`docs/e2e/pwa-mobile-performance.md`、
`docs/report/e2e/*.md` 里的 `/tree-sitter.wasm` —— 这些是**历史复测裁决/缺陷报告**
（2026-10 现场记录），改写即**篡改历史证据**。

**对照**：`docs/e2e/sw-runtime-cache.md` 是**行为契约文档**（其路由表与探针名必须与
`b-sw-runtime-cache.spec.ts` 实际用例对齐）→ 确需修，已由 `889b311` 修掉。

---

## 2. 档 B：门禁补强（5 项，逐项处置）

### B-1 · precache 字节总量闸

**改动**：`apps/web/scripts/check-pwa-build.mjs` 增一条 precache 字节上限断言——按 precache
清单（workbox `url:"…"` 条目）**逐条 stat 产物求和**，超预算即红并输出体积降序前 10。

**为什么需要**：此前 precache 侧只有「条目数 > 10」与 workbox 的**单文件 2 MiB** 上限，
**无总量闸**；而 `tools/diagram-budget.mjs:26-31` 只统计 `diagram-engines*` / `git-engine*`
前缀的 chunk，其余进 precache 的 chunk（含 pako 3 的独立 chunk `BDC_IGj3.js`，25,460 B）
**不被任何字节门计入**——逐个都低于单文件上限，合起来却可无界膨胀。

**阈值口径（当前值 / 阈值 / 余量倍数）**：

| 项 | 值 |
|---|---|
| 现状 | **12.02 MiB** / 184 条（实测 `apps/web/build/`，2026-12-05） |
| 阈值 | **20 MiB**（`PRECACHE_TOTAL_BUDGET_BYTES = 20 * 1024 * 1024`） |
| 余量 | 约 **1.66×**（绝对余量 7.98 MiB） |

**定阈依据**：按**现状留足余量**再定（不拍贴着现状的数）。precache 是离线首装的实际
下载量，膨胀直接抬升用户首次离线可用成本；但门禁也不该因常规依赖抖动（几个 chunk 换
hash）就红 → 留约 2/3 余量。**不得放宽门禁**——真超限即处置 precache 闭包（补
`globIgnores`）或减依赖。

**附带**：清单条目在产物面上不存在时**判红**（比总量超限更严重：离线取该资源直接 404）。

**变异验证**：把阈值临时改为 1 MiB → 门**转红**并输出降序清单；恢复后绿。

### B-2 · storage 侧错误链展开

**改动**：抽出 `vviewer_storage::transport::describe_error_chain` 作**唯一展开实现**，
两侧共用：

- `server/storage/src/transport.rs` 的 `ReqwestTransport::new` —— 此前只取 reqwest 顶层
  Display（笼统的 `"builder error"`），运维只看到不可行动的笼统文本；
- `server/src/routes/kroki.rs` 的 `describe_client_build_error` —— 此前自行展开，
  形态与 storage 侧**不一致**（kroki 展开、storage 不展开）。

**为什么落在 `vviewer-storage`**：该 crate 是 `vviewer-core` 与 `vviewer`（server）
**共同依赖**的最底层 crate（core → storage，vviewer → core + storage），helper 放这里
两侧都能用，且不新增依赖边。

**两侧各补「链展开形态」回归锚**：顶层笼统文本 + 内层根因**同时**在串里 + 「顶层 ← 内层」
的顺序 + 中间有 ` ← ` 连接符。既有断言只断「含根因」，**退化为 `err.to_string()` 仍全绿**
——新锚锁的是**形态**。

**变异验证**：kroki 侧把展开退化为只取顶层 → 新锚红、既有锚绿；storage 侧同款锚同样
经此路径验证。

**文档同步**：`docs/deploy.md` 的「两处形态」段改为「两处都展开 source 链，差异只是前缀
与提示语」，并给出两段 stderr 样例 + 「带静态挂载的部署里 storage 侧先失败」的次序说明。

### B-3 · worker wasm32 构建 job

**改动**：`.github/workflows/ci.yml` 增 `worker-wasm` job。

**缺口证据**：`rg 'cargo .*--target wasm32' .github/workflows/` 在改动前**零命中**；
`deploy-worker.yml` 只装 target、由 `npx wrangler deploy --dry-run` 经 `worker-build`
间接触发，而该 workflow 由 `vars.PUBLISH_GATE == 'on'` 把关（**默认关**）→ worker 的
wasm32 编译破坏在 PR 阶段**恒无门禁**。

**job 内容**：
1. `cargo build --manifest-path server/Cargo.toml -p vviewer-worker --target wasm32-unknown-unknown`
   ——worker 以 `default-features = false` 进 core/storage，native 面（compute/reqwest）
   整域裁剪，故**不需要 grammar 源**（core 的 `build.rs:35` 在非 native 形态直接 return）
   → 无需 `setup-grammars` 步。
2. 体积门（见 B-4）。

### B-4 · worker 体积门进 CI

**改动**：B-3 的 job 内补 `cargo install worker-build --version "^0.9" --locked` →
`worker-build --release`（working-directory `server/worker`）→ `node tools/worker-budget.mjs`。

**本批实测复跑**（本批未复跑过，此处补齐）：

| 项 | 旧基线（spec 记录） | 本批复跑实测 | 预算 | 余量 |
|---|---|---|---|---|
| worker 产物总量 | ≈0.90 MB | **0.97 MB**（`index_bg.wasm` 0.94MB + `index.js` 0.02MB + 3 个小文件） | 5.00 MB | **≈5.2×** |

本批复跑产物 `index_bg.wasm` = **989,934 B**；仓内**改动前**的旧产物（2026-10-21 构建）
= **921,749 B** → **+68,185 B（≈+7.4%）**。该增量同时含 **worker crate 0.8.x→0.9.0**
（新增 observability 模块）与 **worker-build 0.8.7→0.9.0**（构建器版本亦变）两个变量，
**不可把全部增量归因于 observability 模块**——但方向与量级均与台账预判一致
（「小幅增大 wasm」）。余量仍 ≈5.2×，**未触发预算**。

**⚠ 一处须记录的环境事实**：本机 `worker-build` 原本是 **0.8.7**，对 worker 0.9.0 直接报
「Unsupported version worker@0.9.0」→ 已升级到 **0.9.0** 后构建成功。CI 侧显式钉
`^0.9` 正是为此（`0.8.7` 与 worker `0.9.0` 不兼容）。

**另记录一处**：`npx wrangler deploy --dry-run --outdir=build`（deploy-worker.yml 的既有
调用形态）在本机**失败**——wrangler 报「Refusing to overwrite input file "build/index.js"」
（`worker-build` 与 wrangler 的 outdir 冲突；换 `--outdir` 即过）。这是**本机 wrangler 4.171.0
与 worker-build 0.9.0 的形态冲突，非本批引入**（worker-build 自身直跑 `--release` 正常，
产物形态与旧基线一致）。**未改** deploy-worker.yml（超本任务范围），登记为遗留疑虑。

### B-5 · `tools/` 纳入 typecheck 范围

**改动**：
- `tools/tsconfig.json`（新）——`tools/` 的独立类型检查工程；
- `tools/check-tools-typecheck.mjs`（新）+ `tools/check-tools-typecheck/baseline.json`（新）——
  守卫脚本与既有错误的**基线快照**；
- `package.json` 的 `typecheck` 脚本追加 `&& node tools/check-tools-typecheck.mjs check`。

**基线豁免机制**（与 `tools/e2e-scenario-id-guard` 的 `baseline.json` 同款纪律）：基线是
**快照**不是白名单——基线内的既有错误只报告不判红，**基线外的新增（或同键条数上升）即红**；
既有条目被修掉（错误消失）只提示不判红。

**⚠ 关键实测（决定了本项的成败）**：`tools/` 的被测实现体是 **.mjs**（`build.mjs`、
`check-*.mjs` 等），**不开 `allowJs` 时 TS7016「找不到 .mjs 的类型声明」把该 import 打成
`any`——调用点的实参类型被彻底抹掉**，台账点名的
`tools/grammar-builder/test/build.test.ts` 的 `selection: string[]` vs `build.mjs` 的
`selection?: string` 不匹配即**测不出来**（实测：不开 allowJs 时 **TS2345 计数 0**，开
allowJs 后 **3**）。故 `allowJs: true` 是**必开项**（`checkJs` 仍关 → .mjs **自身**不报错，
只是其实现体参与类型推导）。**若漏开，B-5 形同虚设**——这是本项最重要的一条实测结论。

**排除项**：`grammar-builder/out/**`（上游 grammar 源树生成物，自带 node_modules 与独立
tsconfig）、`lint-selfcheck/lint-fixtures/**`（**刻意写坏**的 eslint 必命中/合法样例，
引用不存在的 `./i18n/index.svelte` 等；由 eslint `--no-ignore` 驱动扫描，不是可编译的
仓内源码——与 `eslint.config.js:102` 的同款排除保持一致）。

**变异验证**：注入一处新的类型错误 → 门**转红**并给出定位（`build.test.ts(217,11)`）；
移除后绿。

### B-5 新暴露的类型问题清单（**最终基线：16 键 / 71 条**）

**按控制器要求：本批不修这些既有问题**，只登记。下表是**基线快照的逐条内容**
（`tools/check-tools-typecheck/baseline.json`，键 = `文件相对路径 :: 错误码`，值 = 条数）：

| 键 | 条数 |
|---|---|
| `tools/grammar-builder/test/gen-sources.test.ts :: TS2322` | 10 |
| `tools/grammar-builder/test/pack-npm.test.ts :: TS2532` | 11 |
| `tools/grammar-builder/test/gen-sources.test.ts :: TS2532` | 6 |
| `tools/check-build-panic-msg/test/check-build-panic-msg.test.ts :: TS2532` | 7 |
| `tools/check-workflow-schema/test/check-workflow-schema.test.ts :: TS2532` | 4 |
| `tools/grammar-builder/test/gen-sources.test.ts :: TS2538` | 7 |
| `tools/grammar-builder/test/gen-sources.test.ts :: TS7053` | 7 |
| `tools/grammar-builder/test/build.test.ts :: TS2322` | 5 |
| **`tools/grammar-builder/test/build.test.ts :: TS2345`** | **3** ← **台账点名的 `selection: string[]` vs `selection?: string`**（`:219`/`:221`/`:224`） |
| `tools/grammar-builder/test/gen-sources.test.ts :: TS2339` | 2 |
| `tools/check-foreign-deps/test/check-foreign-deps.test.ts :: TS7053` | 2 |
| `tools/grammar-builder/test/build.test.ts :: TS2352` | 2 |
| `tools/grammar-builder/test/build.test.ts :: TS2353` | 2 |
| `tools/check-foreign-deps/test/check-foreign-deps.test.ts :: TS2339` | 1 |
| `tools/e2e-scenario-id-guard/test/e2e-scenario-id-guard.test.ts :: TS7053` | 1 |
| `tools/grammar-builder/test/gen-sources.test.ts :: TS2769` | 1 |

**按错误码归类与根因**：

| 错误码 | 条数 | 根因 |
|---|---|---|
| TS2532 | 28 | 「Object is possibly 'undefined'」——`noUncheckedIndexedAccess` 下未做 undefined 收窄 |
| TS2322 | 15 | 类型不匹配（`string[]` → `string` 等） |
| TS7053 | 10 | 「Element implicitly has an 'any' type ... can't be used to index type '{}'」——空对象字面量无索引签名 |
| TS2538 | 7 | 「Type 'undefined' cannot be used as an index type」 |
| TS2345 | 3 | **台账点名的 `selection` 不匹配** |
| TS2352 / TS2353 | 4 | 类型转换不充分 / 对象字面量含多余属性 |
| TS2339 | 3 | 属性不存在 |
| TS2769 | 1 | 重载不匹配 |

**⚠ 与「开 allowJs 前」的差异（重要）**：不开 allowJs 时是 **24 键 / 59 条**，且**错误码
分布完全不同**（TS7016 占 18 条、TS7006 占 22 条——都是「.mjs import 被打成 `any`」的
**症状**）。开 allowJs 后 TS7016/TS7006 **归零**，换来的是**真实的**类型不匹配
（TS2532/TS2322/TS7053/TS2345 等）。**这证明：不开 allowJs 时看到的那 59 条里，
绝大多数是 `any` 传染的噪声，真正的类型问题被掩盖了**——B-5 若不开 allowJs，
等于只测了个寂寞。

**留给控制器的裁决点**（本批不动）：
1. 是否在下一批清偿这 71 条？清偿路径大致三选一：(a) 给 `.mjs` 实现体补 JSDoc 类型注解
   （治本，但改动面大——`.mjs` 实现体是仓内工具本体）；(b) 给测试文件补 `// @ts-expect-error`
   或显式类型标注；(c) 维持基线快照长期豁免（现状）。
2. 若清偿，**先看 `build.mjs` / `gen-sources.mjs` 等实现体的类型标注**——71 条里的大头
   （TS2532 28 条 + TS2322 15 条 + TS7053 10 条）集中在**四个文件的测试**上，而其根因
   多半在实现体的类型信息缺失/过窄（见第 3 条）。**先补实现体的 JSDoc 类型注解**，
   测试侧的错误多半会连带消解——比逐条在测试里加 `@ts-expect-error` 治本。
3. `selection` 不匹配（TS2345 ×3）单独一条：**是测试侧传参写错，还是 `build.mjs` 的
   `selection` 类型标注过窄**？实测 `build.mjs:346` 处
   `const names = selection === 'lite' ? Object.keys(aliases) : selection` —— 实现
   **明确支持数组**（`resolveTargets` 的 `selection` 形参既接受 `'lite'`/`'all'` 也接受
   字符串数组）→ 看起来是 **`.mjs` 的 JSDoc 类型标注过窄**（把 `selection` 标成了
   `string`），**不是测试写错**；但修它需改 `build.mjs` 的类型注解（属档 B 之外的
   生产代码改动），**故本批只登记**。

---

## 3. 档 C：全量门禁复跑与留档

**执行顺序**：A、B 都落地**之后**才跑（否则测的不是最终状态）。A = `56b9e9a`，
B = `130a3ad`，C 组门禁跑在两者之后。

### C-1 · 逐条门禁（原始输出全部落盘）

| 门禁 | 日志路径 | 摘要 | 结论 |
|---|---|---|---|
| `pnpm install --frozen-lockfile` | `.temp/e2e-gate/logs/closeout-install.log` | `Done in 1.2s using pnpm v10.28.2`；postinstall 的 `gen-placeholder` 打印「已存在真实清单，保留不覆盖」 | ✅ 绿（lockfile 未变） |
| `pnpm lint` | `.temp/e2e-gate/logs/closeout-lint.log` | eslint 无输出 | ✅ 绿 |
| `pnpm typecheck` | `.temp/e2e-gate/logs/closeout-typecheck.log` | svelte-check `1288 FILES 0 ERRORS 0 WARNINGS`；**新 tools 门**：`16 个键 / 71 条错误（基线 16 键 / 71 条）` → 「✓ 基线外零新增类型错误」 | ✅ 绿 |
| `pnpm test` | `.temp/e2e-gate/logs/closeout-test.log` | `Test Files 250 passed (250)` / `Tests 3785 passed (3785)` | ✅ 绿 |
| `pnpm build` | `.temp/e2e-gate/logs/closeout-build.log` | `✔ done` + **新 precache 字节门**：`precache 184 条 / 12.02MiB（预算 20.00MiB）` | ✅ 绿 |
| `cargo clippy --workspace --all-targets -- -D warnings` | `.temp/e2e-gate/logs/closeout-clippy.log` | `Finished dev profile`，零 warning | ✅ 绿 |
| `cargo test --workspace` | `.temp/e2e-gate/logs/closeout-cargo-test.log` | **22 个测试二进制 + 4 个 doc-test 套件**全绿：`26` 条 `test result:` 行合计 **472 passed / 0 failed / 0 ignored** | ✅ 绿 |
| `cargo check --workspace --all-targets --no-default-features` | `.temp/e2e-gate/logs/closeout-cargo-check-trimmed.log` | `Finished dev profile`（裁剪形态：worker 零 reqwest 编译成立） | ✅ 绿 |
| `cargo build -p vviewer-worker --target wasm32-unknown-unknown` | `.temp/e2e-gate/logs/closeout-worker-wasm32.log` | `Finished dev profile` | ✅ 绿 |

### C-2 · 全量 e2e（`node .temp/e2e-gate/run.mjs --label closeout`）

**跑了两轮**（均为全量、均走 `build:e2e` 注入 `VV_GRAMMAR_CDN`、**非裸 build**）：

| 轮次 | label | 日志 | 触发原因 | 宿主 load |
|---|---|---|---|---|
| 第 1 轮 | `closeout` | `.temp/e2e-gate/logs/closeout.log` | A、B 落地后的首次全量跑批 | 25–26（高） |
| 第 2 轮 | `closeout2` | `.temp/e2e-gate/logs/closeout2.log` | 为消除第 1 轮的操作失误窗口（见 §3.1）而重跑 | 21–46（高，整批 51.4m） |
| 第 3 轮 | `closeout3` | `.temp/e2e-gate/logs/closeout3.log` | 等到宿主**空闲**（load 0.18）后的干净复跑 | **0.18–10（低）** → **与基线逐项一致** |

**两轮的跑批前置均已核**：`ps -ef` 无其它 pnpm/vite/playwright 在跑、4173/4174 端口空闲、
`df -h /tmp` 余 13G（38%–40%）——**串行**执行（未起第二个跑批）。

**结果**：见 §3.1 与 §3.2。

### C-3 · `pnpm build:vscode`（**预期红**）

日志：`.temp/e2e-gate/logs/closeout-build-vscode.log`

真实输出（尾部）：

```
[vscode] dist/ 递归字节超限：257.15MiB ≥ 100MiB
ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @bhxch/vviewer-vscode@0.1.0 build: `node build.mjs`
Exit status 1
```

**归因（预存在的环境口径差，非本批引入）**：本机 `apps/web/static/grammars/` 是
**296 个 .wasm + manifest.json = 233 MiB 的全量资产**（实测 `du -sh`），产物 `dist/webview`
单目录即 262M → 必然 ≥ 100 MiB 门；CI 用 `languages: lite` 集（轻量集）故绿。
台账档 C 第 26 条已登记此口径差（Task 2/3/5/12 同签名在案：本批前几轮分别实测
256.44MiB / 257.15MiB / 257.14MiB）。**按任务书：未改体积门、未改 grammar 资产集**。

### 3.1 · 全量 e2e 结果与基线对照

**基线**（改动前，`.temp/e2e-gate/logs/comrak-full.log`，2026-12-03 12:20）：
`4 failed / 1 flaky / 291 skipped / 1818 passed`（合计 2114）。
失败的 4 条：**FO2-01**（`b-foreign-office-2.spec.ts`，45.3–45.4s 外域渲染超时）、
**FO2-04**（同文件，45.3–45.5s）、**FO-04**（`b-foreign-office.spec.ts`，45.3–45.4s）、
**UFB-03a**（`b-user-feedback.spec.ts`，1.0m）；flaky：**FO-02**。

**第 1 轮**（`.temp/e2e-gate/logs/closeout.log`）：`5 failed / 1 flaky / 291 skipped /
1817 passed`（合计 2114）——比基线**多 1 条红**（MC-28，mobile），见下。

**⚠ 一处需要交代的操作失误**：本轮跑批进行中，我**误**执行了一次 `pnpm typecheck`
（其 `svelte-kit sync` + `svelte-check` 1288 文件会与跑批**争 CPU**）。这是本仓
`docs/e2e/README.md` §3.2 登记的**载荷敏感型**触发条件。后果：**新增 1 条红
（MC-28，mobile）**——即本轮为 `5 failed / 1 flaky / 291 skipped / 1817 passed`
（基线为 `4 failed / 1 flaky / 291 skipped / 1818 passed`）。

**该失误在零并发复跑轮（`closeout2`）中**又**重演了一次**：为刷新 C-1 的 typecheck
留档（allowJs 改动后需重跑），我在 `closeout2` 跑批进行中**再次**执行了
`pnpm typecheck`（20:08:13，见该日志 mtime）——**同一类操作失误犯了两次**。如实登记。
但**两轮的外部载荷都远超我这两次操作**：跑批当时宿主 `load average` 为 **25–27**
（`uptime` 报 `12 users`），本沙箱的 PID 命名空间**看不到其它会话/其它 agent 的进程**
→ 宿主上还有**大量我无法观察到的并发负载**。MC-28 的超时是**多方载荷叠加**所致，
我的操作失误只是其中一项——**不独自担责，也不掩盖**。

**MC-28 的归因（已定向验证，非本批引入）**：

| 证据 | 内容 |
|---|---|
| 基线（`comrak-full.log`） | `✓ [mobile] MC-28 … (16.9s)` — **绿** |
| 另外 3 份历史跑批 | `playwright-bump-full2.log` 16.2s ✅ / `baseline-full.log` 11.5s ✅ / `cand-final.log` 6.3s ✅ —— **4 份历史跑批全绿** |
| 本轮 chromium 项目 | `✓ MC-28 … (19.0s)` — **同一次跑批内 chromium 绿** |
| 本轮 mobile 项目 | `✘ MC-28 … (30.7s)` + `retry #1 (31.8s)` → 失败形态为 `expect(.vv-markdown).toBeVisible()` **30s 超时**（`closeout.log:2454-2478`），非断言值不符 |
| **空载定向复跑** | `node .temp/e2e-gate/run.mjs --label closeout-mc28 --spec e2e/b-md-corpus-markpad.spec.ts --no-build` → **72 passed（2.0m）全绿**，MC-28 的 chromium **15.9s** / mobile **15.7s**（日志 `.temp/e2e-gate/logs/closeout-mc28.log`） |
| 干扰签名核查 | 全量跑批日志中 `ENOENT` / `ERR_CONNECTION_REFUSED` / `net::ERR` **0 次**；`.svelte-kit/output/**` 在 build 之后（16:00 起）**无任何文件被改写**（`find -newermt` 计数 0）→ **preview 崩溃型干扰未发生** |
| **同族旁证（第 2 轮）** | 第 2 轮（`closeout2`）中，**同一文件** `b-md-corpus-markpad.spec.ts` 的**三个兄弟用例**集体变慢：**MC-14**（`:147`，渲染 `docs/demo/all_languages_test.md`，**31.5s** + retry 33.5s）、**MC-35**（`:421`，整批渲染汇总锚，**32.8s** + retry 40.1s）——两者**撞 30s 超时**；**MC-28**（`:164`，同一文档）**26.7s 绿**但**耗时较基线（16.9–17.5s）高约 55%**。基线对照（`comrak-full.log`）：MC-14 **18.9s/19.4s**、MC-28 **17.5s/16.9s**、MC-35 **20.1s/21.7s** → **三例在基线全部宽裕（17–22s，离 30s 门有 8–13s 余量）**，满载下 MC-28 只是「贴近 30s」而 MC-14/MC-35「越过 30s」。→ **同一大文件渲染用例族的耗时随宿主负载整体抬升**（三例共用 `all_languages_test.md` 大文档前置），与「单个用例有缺陷」的形态**不符**——单点缺陷不会让同族三条一起逼近/越过 30s 门 |

**判定**：MC-28 是**载荷敏感型**（mobile 项目 30.7s vs 基线 16.9s —— 本轮**慢了近一倍**，
恰好撞上 30s 超时），**空载复跑绿即判 flaky**（`docs/e2e/README.md` §3.2 第 6 条的
既有判据口径）。**与本批改动无关**：本批 A 组只改了 e2e 注释与域文档、B 组只改了门禁
脚本与 CI 配置——**未触碰任何 markdown 渲染路径**；且同一跑批内 chromium 项目 MC-28
**绿**。

**处置**：为消除该操作窗口的干扰，**重跑了一轮全量跑批**（`closeout2`，见 §3.2）；
但该轮中我**又**犯了同一类失误（见上），故**前两轮都带外部载荷干扰**——MC-28 的最终
判定**以第 3 轮的空闲宿主复跑为准**（§3.3：`4 failed / 1 flaky / 291 skipped /
1818 passed`，与基线**逐项完全一致**，MC 族全绿），辅以「空载定向复跑绿」
（§3.1 表内）与「4 份历史跑批全绿」两条独立佐证。

### 3.2 · 复跑轮（`closeout2`）的结果

**第 2 轮结果**（`.temp/e2e-gate/logs/closeout2.log`）：**13 failed / 6 flaky / 291 skipped /
1804 passed（51.4m）**。

**⚠ 关键对照：耗时 51.4m vs 基线 20.5m —— 本轮整批慢了 2.5 倍。** 宿主 load average 在
跑批期间为 **21–46**（`uptime`，`12 users`）。这是本仓 `docs/e2e/README.md` §3.2 登记的
**载荷敏感型**触发条件。**红项集合的构成印证了这一点**：

| 类别 | 条数 | 用例 |
|---|---|---|
| **基线同集**（既有 flaky） | 4 | FO2-01、FO2-04、FO-04、UFB-03a —— 签名与基线逐条一致（45.5–47.0s / 1.0m） |
| **同族大文件渲染用例**（`b-md-corpus-markpad`） | 5 | MC-14 ×2（chromium+mobile，31.5s/33.5s）、MC-28 ×1（mobile，30.7s）、MC-35 ×2（chromium+mobile，32.8s/40.1s）—— 三者共用 `all_languages_test.md` 大文档前置 |
| **性能预算锚**（判据即耗时） | 3 | SC-19（设置中心性能锚）、PWA-08/2（mobile 首帧预算）、PWA-09/2（mp4 起播 <1s） |
| **跨端不稳/脆性**（§3.2 已登记） | 1 | m6（`m6.spec.ts:143`——§3.2 第 6 条明列「policy=remote 高亮执行位置断言，跨端不稳」） |

**flaky 6 条**全部是 §3.2 已登记的脆性/预算类：HL-11、HL-11/2、OPEN-07、
PWA-08/BUG-16 ×2、SWR-CLEAN-01。

**判定**：第 2 轮的 9 条非基线红**全部落在「载荷敏感型」判据下**——耗时随负载整体抬升
（整批 2.5× 慢）、且集中在**性能预算锚**与**共用大文档前置的用例族**上。**无一条**
呈现「功能断言值不符」的形态。

### 3.3 · 第三轮：宿主空闲下的复跑（`closeout3`）

**第 3 轮结果**（`.temp/e2e-gate/logs/closeout3.log`，宿主 load 0.18–10）：
**4 failed / 1 flaky / 291 skipped / 1818 passed（18.8m）**。

**→ 与改动前基线（`comrak-full.log`：`4 failed / 1 flaky / 291 skipped / 1818 passed`，
20.5m）逐项完全一致**：失败集**同 4 条**（FO2-01 / FO2-04 / FO-04 / UFB-03a）、flaky
**1 条**（BUG-60）、**签名逐条相同**：

| 红项 | 基线签名 | 第 3 轮签名 | 判定 |
|---|---|---|---|
| FO2-01 | 45.4s | 45.3s | **同签名** |
| FO2-04 | 45.3–45.5s | 45.3s | **同签名** |
| FO-04 | 45.3–45.4s | 45.4s | **同签名** |
| UFB-03a | 1.0m | 1.0m | **同签名** |
| BUG-60（flaky） | 5.7s | 5.5s | **同签名** |

**且连 playwright 的用例序号都逐条对齐**（基线 FO2-01 `:874` / FO2-04 `:947` /
FO-04 `:947`… vs 第 3 轮同序位）——说明**两批跑批的用例执行序列完全一致**，无
「少跑/多跑」面（总用例数 2114 两批一致）。

**MC 族在空闲宿主下的耗时回到基线水位**（这是载荷归因的决定性证据）：

| 用例 | 基线 | 第 1 轮（load 25） | 第 2 轮（load 21–46） | 第 3 轮（load 0.18–10） |
|---|---|---|---|---|
| MC-14（chromium） | 18.9s | — | **31.5s ✘** | **20.0s ✓** |
| MC-14（mobile） | 19.4s | — | **✘** | **17.7s ✓** |
| MC-28（chromium） | 17.5s | 19.0s ✓ | 26.7s ✓ | **19.1s ✓** |
| MC-28（mobile） | 16.9s | **30.7s ✘** | **✘** | **17.2s ✓** |
| MC-35（chromium） | 20.1s | — | **32.8s ✘** | **22.4s ✓** |
| MC-35（mobile） | 21.7s | — | **✘** | **23.5s ✓** |

→ **同一批用例、同一份代码，在宿主空闲时全部回到基线水位并转绿**。这从正反两面
锁定：**多出的红是宿主负载所致，与本批改动无关**。

**最终结论**：**以第 3 轮（`closeout3`）为准——e2e 全量门禁与改动前基线完全同集同签名，
无本批引入的新红。**

> **注**：第 2 轮**并非真正的「零并发」**——宿主 load average 在跑批期间为 **21–46**
> （`uptime`，`12 users`），本沙箱看不到其它会话/其它 agent 的进程 → 宿主上持续有
> 我**无法观察到的**并发负载；且我本人在跑批进行中**又**误跑了一次 `pnpm typecheck`
> （见 §3.1）。故第 2 轮同样**带外部载荷干扰**，其价值在于**复现同一形态的载荷敏感红**
>（而非提供「干净基线」）。**第 3 轮才是宿主空闲下的干净复跑**（见 §3.3）。

### 3.4 · 行号位移说明（基线对照的口径）

A-11 把 `b-foreign-office-2.spec.ts` 的文件头注记从 2 行扩到 4 行
（`git show 56b9e9a -- apps/web/e2e/b-foreign-office-2.spec.ts` 可见 `+2/-1`）→ 该文件内
**后续**用例的 `spec.ts:行` 锚**整体下移 2 行**（FO2-01 由 `:180:3` → `:182:3`，
FO2-04 由 `:268:3` → `:270:3`，FO-04 由 `:219:3` → `:220:3`）。
这是**注释位移**，非行为变更；基线对照按「用例名 + 签名」而非「行号」比对。

---

## 4. 遗留疑虑（交控制器裁决）

1. **B-5 的 71 条既有类型错误**（§2 B-5 清单）——本批按要求只登记不修。大头是
   TS2532（28 条）+ TS2322（15 条）+ TS7053（10 条），集中在**四个文件的测试**上；
   根因多半在 `.mjs` 实现体的类型信息缺失/过窄（见 §2 B-5 第 3 条的 `selection` 案例）；
   清偿路径三选一见 §2。
2. **`npx wrangler deploy --dry-run --outdir=build` 在本机失败**（wrangler 报
   「Refusing to overwrite input file "build/index.js"」）——本机 wrangler 4.171.0 与
   worker-build 0.9.0 的 outdir 形态冲突，**未取证，推测非本批引入**（worker-build 直跑正常；
   但**缺对照物证**：既无「同样形态在 worker-build 0.8.7 上不报同错」的复跑记录，也无
   历史成功日志，故「非本批引入」只是推测而非已证事实）。
   `deploy-worker.yml` 走的是这条形态 → **该 workflow 的构建步在本机不可跑**；
   本批**未改**（超范围），登记待下一批裁决。**可立即执行的下一步（与依赖升级无关，
   是独立小修）**：把 `deploy-worker.yml` 的 `--outdir` 与 `wrangler.toml` 的 `[build]`
   输出目录**错开**（或改用 `worker-build --out-dir`）——两处输出目录撞在同一目录才触发
   wrangler 的「Refusing to overwrite input file」。
3. **A-24 与台账不符**（§1 A-24）：台账称 lockfile「实为 24 增 24 删」，实测恒为
   **23/23**（三法互证），且台账自身给出的「46 行变更」= 23+23 → 台账该条**数字有误**，
   报告原值 23 是对的。本次只补出处、未改数字。
4. **`docs/deploy.md` 的 storage 侧 stderr 样例**是按代码路径推导的形态（`http transport
   init: http client build: builder error ← unexpected error: …`）——**未经本机实跑复现**
   （复现需制造「系统 CA 库为空」的环境态）。kroki 侧的样例是实测抄录的。
   → **【已消解】（2026-12-06 整批评审 I-1）**：本条的事实前提已被**本机实跑复现**取代——
   把 `SSL_CERT_FILE`/`SSL_CERT_DIR` 指向**不存在**的路径即可制造「加载不到任何信任锚」
   的环境态（无需清空系统 CA 库）：kroki 侧与 storage 侧**两条 stderr 逐字复现**（与
   `docs/deploy.md` 所记样例逐字相同）、**退出码均为 2**。`docs/deploy.md` 已补「已实测复现」
   标注（2026-12-06），本条**不再作为遗留疑虑**。
5. **`build:vscode` 体积门在本机恒红**（C-3）——预存在环境口径差，按任务书不追修；本机
   无法验证 CI 的 `languages: lite` 形态是否仍绿。
6. **`.superpowers/` 下的任务报告不入版本控制**（台账档 C 第 36 条）——A-21…A-26 的报告
   订正**只落盘、不入 commit**；本批**未**按 `docs/superpowers/sdd-archive/` 的先例归档
   （是否归档交控制器裁决）。
7. **`e57f761` 的空 commit body 与 `c174db4` 的「202 条」复述**——按 brief 不改写历史，
   已在收口总结 commit 的 body 补注（§5）。

---

## 5. 收口总结 commit body（含 A-20 / A-26 的 commit body 勘误）

**A-20（`e57f761` 的 why）**：该 commit（`test(diagram): 编码向量锚补会漂移的一类——hash
默认翻转`）的 body 为空。按本仓约定「commit message 先说清 why」，其 why 为：
**既有的编码向量锚对「hash 默认翻转」这一类漂移失明**（断言只覆盖了确定性编码，未覆盖
默认随内容翻转的 hash 形态），本 commit 补上该类向量并把新向量钉在 **pako 3 的实测值**上
（pako 3.0.3 已无 default 导出，`3cc788c` 改为具名导入）。

**A-26（`c174db4` 的勘误）**：该 commit 的 body 复述了跑批 2 的「**202 条
`ERR_CONNECTION_REFUSED`**」——该量化**不可复算且错误签名有误**：落盘日志
`.temp/e2e-gate/logs/playwright-bump-full.log` 实为 **253 处 `✘` 标记 / 128 条独立用例**，
全文 `ERR_CONNECTION_REFUSED`/`ECONNREFUSED`/`net::ERR` 出现 **0 次**、`Timeout:` **0 次**；
真正的错误签名是 `:231` 的 `[WebServer] Error: ENOENT … chunks/NSidXiZX.js`（preview 进程
崩溃，**在任何一条 ✘ 之前**，`:243` 为 `Node.js v26.14.0`）。**「202」是跑到一半的中途快照**。
**不改写历史**（该 commit 之后已有多个 commit，amend 需 rebase），故在此补注。

---

## 6. 改动的每一个文件清单

### A 组（16 文件，`56b9e9a`）

| 文件 | 改动 |
|---|---|
| `docs/superpowers/plans/2026-12-01-dependency-upgrade-batch.md` | A-2/A-3/A-4/A-5 的措辞订正 |
| `server/src/watch/mod.rs` | A-6 注释 |
| `apps/web/vite.config.ts` | A-7 两处 pako 枚举 |
| `apps/vscode/scripts/gen-manifest.mjs` | A-8 注释 |
| `docs/e2e/file-viewer-foreign-bridge.md` | A-10 体积标签 + §4.3 第 19 条 |
| `tools/fetch-e2e-corpus.mjs` | A-11 两处语料钉定注记 |
| `apps/web/e2e/b-foreign-office.spec.ts` | A-11 语料钉定注记 |
| `apps/web/e2e/b-foreign-office-2.spec.ts` | A-11 语料钉定注记 |
| `docs/deploy.md` | A-12/A-13（+ A-14 的初稿，B 组再同步） |
| `apps/vscode/src/host/webviewPanel.ts` | A-15 锚点 |
| `docs/design/ui-design-system.md` | A-16 锚点 |
| `apps/web/src/lib/WorkspaceTabsPanel.svelte` | A-16 锚点 |
| `server/src/routes/kroki.rs` | A-17 intra-doc 链接 + A-19 回归锚 |
| `server/src/state.rs` | A-18 `with_kroki` 清 `kroki_init_error` |
| `apps/web/e2e/b-touch-profile.spec.ts` | A-27 锚点 |
| `apps/web/e2e/b-sidebar-roots.spec.ts` | A-27 锚点 |

**另（gitignored，不入 commit）**：`.superpowers/sdd/2026-12-01-dependency-upgrade-batch/task-12-report.md`
——A-21…A-26 的 6 处报告文本订正（只落盘）。

### B 组（9 文件，`130a3ad`）

| 文件 | 改动 |
|---|---|
| `.github/workflows/ci.yml` | B-3/B-4 的 `worker-wasm` job |
| `apps/web/scripts/check-pwa-build.mjs` | B-1 precache 字节闸 |
| `server/storage/src/transport.rs` | B-2 `describe_error_chain` + storage 侧展开 + 回归锚 |
| `server/src/routes/kroki.rs` | B-2 委派共用 helper |
| `docs/deploy.md` | B-2 的「两处形态」段同步 |
| `package.json` | B-5 的 `typecheck` 脚本追加 tools 门 |
| `tools/tsconfig.json`（新） | B-5 的 `tools/` 类型工程 |
| `tools/check-tools-typecheck.mjs`（新） | B-5 守卫 |
| `tools/check-tools-typecheck/baseline.json`（新） | B-5 基线快照 |

### C 组（2 文件，`f5c8f14`；后续订正 `d3d4114`）

C 组的可入库产物是**归档副本**——`.superpowers/` 被 `.gitignore:109` 排除，台账与本报告
在工作区清理后即失（`0c3d6df` 的先例正是为此把台账恢复到
`docs/superpowers/sdd-archive/`，台账档 C 第 36 条也把「是否归档」明确留给收口裁决）。
**本批的裁决：归档**（台账与收口报告各一份）：

| 文件 | 内容 |
|---|---|
| `docs/superpowers/sdd-archive/2026-12-01/dependency-upgrade-batch.progress.md` | 批次台账原件（含「收口 triage 台账」42 条 deferred minor 的三档处置、各 Task 小节的出处/证据/裁决） |
| `docs/superpowers/sdd-archive/2026-12-01/dependency-upgrade-batch.closeout.md` | 本收口报告（A/B/C 三组的逐条处置、门禁路径与摘要、B-5 新暴露清单、遗留疑虑） |

**同时**归档了 A-21…A-26 对 `task-12-report.md` 的 6 处订正**成果**——这些订正改的是
gitignored 文件本身，故其**内容**（订正后的表述与物证出处）**抄录在本收口报告的 §1
A-21…A-26 表内**，随本 commit 一并入库；`task-12-report.md` 原件仍在
`.superpowers/` 下（未移动、未删——按硬约束，`.superpowers/` 下的产物不删不移）。

C 组 commit 的 body 承载 §5 的两处 commit body 勘误。

**C′（`d3d4114`）**：订正 §3 C-1 表的「cargo test --workspace」一栏——原写「合计
**142**」是**读日志时被管道截断**的读数（`tail -12` 只截到日志尾部若干个
`test result:` 行），落盘日志实为 **26 条 `test result:` 行合计 472 passed /
0 failed / 0 ignored**（22 个测试二进制 + 4 个 doc-test 套件）。**门禁结论不变**
（全绿）。
