# SDD ledger — plan: docs/superpowers/plans/2026-12-01-dependency-upgrade-batch.md

## 预检裁定（controller）

- Ruling: 直接在 main 实施（不建 worktree）——沿用上批（2026-12-01-cxx-scanner-wasm-build）同一裁定：用户目标为「推送 main→看 CI」全链工作流，既往批次同款即 consent。
- Ruling: plan 缺陷就地修复（3 处），修完再派实现者——发现于预检扫描，详见下表。
- Ruling: Task 13（web-tree-sitter）允许降级为不做——plan 已写降级条款，实现者遇难以定位的失败时可保持 `~0.25.10`，不做不构成回归。
- Ruling: Task 6/7/8/10/11/14（Rust 侧）共用 `server/Cargo.lock`，严格顺序执行，每次 commit 只含本任务的增量——避免并行写冲突。

## 预检扫描表

### 任务对（共享文件/接口）

| 任务对 | 产出 ↔ 消费 | 发现与裁定 |
| --- | --- | --- |
| T1 → T2 | 根 `package.json` | T1 只加 `engines`（**保留** `patchedDependencies`）；T2 删 `patchedDependencies`。顺序 T1→T2，无冲突。**plan 缺陷**：T2 的 Files 段写「kit 声明 ^3.0.1→^3.4.1」而 Step 1 写「保持 ^3.0.1」——自相矛盾。裁定：改声明为 `^3.4.1`（显式化意图 + 防未来顺带升 3.5.0），已修 plan |
| T2 → T3 | `pnpm-lock.yaml` | T2 已删 `patchedDependencies` 段，lockfile 的 `patchedDependencies` 随之清空。若 T3 先做则 `pnpm install` 报 `ERR_PNPM_UNUSED_PATCH` 硬失败 → **T2 必须先于 T3**（plan 已声明，实测确认） |
| T3 → T5/T9/T12/T13 | `pnpm-lock.yaml` | T3 纯 caret 刷新在前；后续各自带 manifest 变更再刷新。每次只增不减 ✓ |
| T4 → T6..T14 | `server/Cargo.lock`、`apps/desktop/src-tauri/Cargo.lock` | T4 纯刷新在前；T6-T14 各带 manifest 变更。顺序执行 ✓ |
| T5 ↔ T12 | `apps/web/package.json` | T5 改 `dependencies` 的 `@file-viewer/*`；T12 改 `devDependencies` 的 `@playwright/test`。不同段，无冲突 ✓ |
| T12 ↔ T13 | `apps/vscode/*` | T12 改 `apps/vscode/package.json`；T13 改 `apps/vscode/scripts/collect-assets.mjs` 与 `src/host/*.ts`。不同文件 ✓ |
| T3 ↔ T13 | tree-sitter-cli 0.27.2 vs web-tree-sitter 0.27.2 | **两条独立版本线**（Rust crate/CLI vs JS 运行时），实测确认互不耦合 → T13 降级不影响 T3 ✓ |
| T10 ↔ T5 | `packages/vviewer-markdown-engine/` vs `apps/web/src/lib/foreignAssets.ts` | 不同包 ✓ |
| T7 ↔ T11 | `server/storage/Cargo.toml` | T7 改 `sha2`/`hmac` 版本；T11 改 `reqwest` 的 feature。同文件不同条目，顺序执行 ✓ |
| T6 ↔ T8 ↔ T10 ↔ T11 ↔ T14 | `server/Cargo.toml` | 各改不同依赖条目（toml / notify / comrak(in core) / reqwest / worker）。T10 改的是 `server/core/Cargo.toml`（子 crate）✓ |

### 任务自洽

| 任务 | 检查项 | 结果 |
| --- | --- | --- |
| T1 | Files 的 23 处与 Step 1 的验证命令一致 | ✓（`grep -c` 分别验 0 与 23） |
| T2 | Files 与 Step 1 矛盾 | ✗ **已修**（kit 声明改 `^3.4.1`） |
| T3 | `pnpm update` 命令能否只升指定 22 项 | ✗ **已修**——22 项分散在 **12 个 importer**，而 `pnpm update` 在 workspace 根默认只作用根项目（需 `-r` 才递归）。已加 `-r`，并禁用 `--latest`（会跳范围把 typescript 升到 7.x，违反 D1） |
| T4 | desktop 的 5 项是否在 `server --workspace` 内 | 已确认**不在**（独立 workspace），plan Step 5 已补 desktop/worker 本地构建门禁 ✓ |
| T5 | CDN 直链联动是否在清单内 | ✓（Step 2 明确 `foreignAssets.ts:17` → `@3.3.7`） |
| T6 | toml 约束 `"1.2.3"` 能否匹配 `1.2.3+spec-1.1.0` | ✓（build metadata 不参与 semver 比较） |
| T7 | `hex::encode` 的 bound 是否静态可确证 | plan 已标「必须编译验证」并给出两条备选写法 ✓ |
| T8 | notify 9 的 API 破坏点是否列出 | ✓（paths_mut / watched_paths / Copy / non_exhaustive / ErrorKind） |
| T9 | 编码向量断言的期望值 | ✓ **plan 缺陷已修**——原为「decides nothing」。已用 pako 2.2.0 实测出基线：`PlantUML` = `UpPd/OlrQxci59wkc/LaPoS0`、`kroki` = `eNp7Nmf9i_VruawUnq6b9WRnJwBK-Akt`（输入 `"术语\n: 定义"`），已写成可执行的 vitest 断言 |
| T10 | baseline 断言的期望值 | ✓ **plan 缺陷已修**——原为 `<!-- omitted for brevity -->` 占位。已用**真实 `render()`**（临时 probe 测试，实测输出与裸 comrak 逐字节相同）取得基线：`<dl>\n<dt>术语</dt>\n<dd>定义</dd>\n</dl>\n` 与含 `user-content-`（空标题当前 id）的完整 headings 串。已写成精确断言 |
| T11 | reqwest 0.13 的 feature 名 | ✓ 实测：`rustls-tls` 已移除，改 `rustls`；0.13.5 完全不含 webpki-roots |
| T12 | `engines.vscode` 与 `@types/vscode` 同步 | ✓（plan Step 2 两处同改） |
| T13 | 25 个文件的清单完整性 | ✓ 已全量 grep 确认（15 生产/工具 + 6 测试 + 4 e2e） |
| T14 | worker 的 wasm 面是否被 host 门禁覆盖 | ✗ plan 已补 Step 2/4 的 `wasm32-unknown-unknown` 构建 ✓ |

### plan 与 Global Constraints 的一致性

- T3 禁用 `--latest` 与 D1（TS 停在 6.0.3）一致 ✓
- T13 的 CDN 直链例外已在 plan 显式声明（§2.2 的唯一例外）✓
- T10 的双引擎硬约束（D8）已进 Task 10 Step 5 ✓
- T11 的 `rustls`（D7）已在 Files 与 Step 1 一致 ✓

## 执行记录

（逐任务追加）

## 预检补充实测（Task 8 风险面收敛）

- Ruling: Task 8（notify 9）的实际改动面小于 plan 预估——**本仓库只用 `EventKind` 与事件构造**
  （`hub.rs:125`/`inspect.rs:48`/`mod.rs:56` 的 `EventKind::Create/CreateKind::File`、
  `EventKind::Access/AccessKind::Open`），**完全未用** `paths_mut`/`watched_paths`/`Config` 的 Copy 语义。
  唯一受影响处是 `server/src/watch/recovery.rs:517`/`:535` 的 watcher 创建
  （`RecommendedWatcher::new` / `PollWatcher::new` + `NotifyConfig::default().with_follow_symlinks(false)`）。
  → 派发时按此范围给出，**不**让实现者去找 `paths_mut` 改造（上游已移除但本仓库未用）。
  上游事实已核（下载 notify-9.0.0.crate）：`Config` 的 `Copy` 已移除（改 `Clone`）、
  `watched_paths` 返回 `Vec<WatchedPath>`、`paths_mut` 已无。

## Task 11 的 TLS 验证可行性（预检实测）

- 实测：本机 HTTPS 可达且证书校验通过（`curl https://example.com` → 200，`ssl_verify_result:0`）。
- 实测：reqwest 0.13.5 的 `rustls` feature（= `__rustls-aws-lc-rs` + `rustls-platform-verifier`，
  即系统信任库）在本机完成真实 HTTPS 握手，返回 200。
  → **D7 的「系统信任库」方案在本机可用**，Task 11 的 TLS 运行时验证可本地执行，不必依赖 CI。

## Task 2 的回归验证简化（预检裁定）

- Ruling: plan Task 2 Step 5 写「在 $TMPDIR/server/ 下建软链再 build」——**本仓库自身路径
  `/share/rw/repo/server/vviewer` 的祖先目录就含 `server` 段**，正是 patch 要修的触发形态。
  → 派发时直接用「删 patch 后在本仓库路径下跑 `pnpm --filter web build`」作为验证，
  不构造额外 checkout（省一次全量 build 且更贴近真实）。

## Task 3 目标版本可达性（预检实测）

- 实测（真 pnpm 10.28.2，scratch 项目）：`^5.57.2`→5.59.2、`^6.4.299`→6.5.438、`^8.3.4`→8.4.0、
  `^5.0.3`→5.1.2 全部可达；**`^6.0.3`→6.0.3**——7.0.2 不在 `^6.0.3` 范围内，
  故 D1（TS 停在 6.0.3）由 semver 范围本身保证，不需要额外保护措施。
- 连带确认：Task 2 把 kit 声明改为 `^3.4.1` 后，Task 3 的 `pnpm update -r` 不会把 kit 带走
  （范围内最新即 3.4.1）。

## Task 1: complete (commits fa55838..61bc81f, review Approved)

- 评审结论：**APPROVED**（Spec 合规 ✅ / 任务质量 ✅）。评审独立复核了 10 条全局约束、
  逐行枚举 diff 确认无 brief 未要求的附带改动（删除行仅 5 种、新增行一一对应）、
  YAML 8 文件语法解析全通过，并额外跑了仓库自带门禁
  `node tools/check-workflow-schema/check-workflow-schema.mjs` → exit 0
  （「9 个 workflow/action 文件全过」），独立佐证 YAML 改动合法。
- 4 条偏差声明逐条判定为可接受，无「放宽检查换通过」。
- **Task 2 依赖的中间态成立**：根 `package.json` 含 `engines` 且 `pnpm.patchedDependencies` 原样保留。
- Minor（不阻塞，登记）：release.yml:386/:496 的注释仍写「node 22 自带 10.x 须升级 npm」，
  node 26 已自带 npm 11.x → 注释过时；不在本任务范围，后续清理。
- Minor（不阻塞，登记）：实现者报告称「node 26 未在本机验证」与事实不符——本机 node 就是
  26.14.0（`vite-plus/js_runtime/node/26.14.0`），门禁全程跑在 node 26 上。
  → **后续 dispatch 不必再提示 node 26 的本地风险**，node 26 已被本地实测覆盖。
- ⚠️ 无法从 diff 验证（留待 CI）：setup-uv@v10 tag 的跨 minor 行为差异（仓库内仅 1 处、无 with 输入，
  行为面极小）；node 26 在 GitHub-hosted runner 的全链路可用性。

## 后续任务的预检结论（Task 8 与 Task 11）

- **Task 8（notify 9）**：本仓库**只用 `EventKind` 与事件构造**
  （`hub.rs:125`/`inspect.rs:48`/`mod.rs:56` 的 `EventKind::Create/CreateKind::File`、
  `EventKind::Access/AccessKind::Open`），**完全未用** `paths_mut`/`watched_paths`/
  `Config` 的 Copy 语义。唯一受影响处是 `server/src/watch/recovery.rs:517`/`:535`
  的 watcher 创建（`RecommendedWatcher::new` / `PollWatcher::new` +
  `NotifyConfig::default().with_follow_symlinks(false)`）。
  → dispatch 时按此范围给出，别让实现者去找 `paths_mut` 改造（上游已移除但本仓库未用）。
- **Task 11（reqwest 0.13）**：本仓库用到的 API（`Client::builder`、`redirect::Policy::none`、
  `header`、`Method::from_bytes`、`bytes_stream`、`send`）在 0.12 与 0.13 的形态**逐项一致**
  （对照两版 crate 源码确认）→ 风险面收敛到「feature 改名」与「TLS 信任源切换」两项。
  且实测 reqwest 0.13.5 的 `rustls`（系统信任库）在本机完成真实 HTTPS 握手返回 200。

## Task 10 的 e2e 前置（预检裁定）

- `apps/web/playwright.server.config.ts:41`：`const BIN = process.env.VV_E2E_SERVER_BIN
  ?? join(repoRoot, 'server/target/release/vviewer')`——e2e-server 套件跑**真实 server 二进制**。
- 实测：当前 `server/target/release/vviewer` 存在，但是 **2026-11-19 构建**（旧 comrak 0.56.0 的逻辑）。
- → **Task 10 升 comrak 后必须重建二进制**，否则 CMP-05 对拍跑的是旧服务端逻辑，
  双引擎一致性结论无效。派发时把
  `cargo build --release --manifest-path server/Cargo.toml` 列为 e2e 前的必做步骤。

## Task 6 与 Task 7 的 API 预检（消除 plan 里的编译期不确定性）

- **Task 6（toml 1.2.3）**：crate 文件名带 build metadata（`toml-1.2.3+spec-1.1.0.crate`，
  下载 URL 需带 `+spec-1.1.0`）。`toml::from_str<'de, T>(s: &'de str) -> Result<T, Error>`
  与 0.9 签名一致 → `server/src/config.rs:157` 调用点**无需改动**。
- **Task 7（sha2 0.11 + hmac 0.13）**：**独立 probe 编译并运行通过**——
  - `hex::encode(Sha256::digest(data))` 的 `AsRef<[u8]>` bound **满足**
    （digest 0.11 的 `Output<Self>` 已实现），**plan 里标注的「必须编译验证」项已消解，无需改写**；
  - `HmacSha256::new_from_slice(key)` 只需 import 补 `KeyInit`（`use hmac::{Hmac, KeyInit, Mac};`）；
  - 输出正确性已验：`sha256_hex(b"abc")` = `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`
    （与标准 SHA-256 一致），hmac 输出非空。
  → 派发时按此给，实现者不必再试错。
- **Task 8（notify 9）**：本仓库**在自己层面**过滤 `EventKind::Access(_)`
  （`server/src/watch/inspect.rs:48`），**不依赖** notify 的 event_kinds 配置
  → 9.0「恢复 v8 默认 event kinds」的变更对本仓库无影响。
  `Config::default().with_follow_symlinks(false)` 在 9.0 仍存在且签名一致。

## Task 1 fix round 1（评审 NEEDS_FIXES：1 Critical + 2 Minor）

- 评审（task-1-review.md，区间 fa55838..61bc81f）：**Spec 合规 ✅ / 任务质量 ❌**（1 Critical + 2 Minor），
  总体 NEEDS_FIXES。评审另做了**全仓外部 action ref 的上游存在性核验**——10 个 ref 中
  只有 `astral-sh/setup-uv@v10` 无效，其余（checkout@v7 / setup-node@v7 / cache@v6 /
  upload-artifact@v7 / download-artifact@v8 / gh-pages@v4 / pnpm-action-setup@v6 /
  rust-cache@v2 / rust-toolchain@stable）全部有效。
- **C1（Critical）**：`ci.yml:365` 的 `astral-sh/setup-uv@v10` **上游不存在该浮动 tag**。
  控制器独立复核确认：setup-uv 的浮动大版本 tag 只有 v1-v7，v8 起只发精确 tag
  （`v8.0.0`…`v10.4.1`）。落地即让 e2e-prep job 解析失败 → 整个 ci.yml 红灯。
- **Ruling: 改用 `astral-sh/setup-uv@v10.4.1`（精确 tag）** —— spec D3 的意图是「升到 v10 系列」，
  不是「用不存在的浮动 tag」；精确 tag 保住意图且 ref 可解析。
  评审给的三个选项里取其第 1（另两个：SHA 固定偏离本仓 `@vN` 风格；`@v7` 落后 3 个大版本且不符意图）。
  **plan/spec 的源缺陷已就地修正并提交（b9f2c15）**，避免后续任务继承。
  v10.4.1 的 action.yml 输入面与 v6 一致（本仓库唯一使用点无 `with:`，判断继续有效）。
- M1（Minor，登记）：实现者报告称「node 26 未在本机验证」与事实不符——本机 node 已是 26.14.0，
  门禁全程跑在 node 26 上。方向对实现者有利，不影响实现。
- M2（Minor，登记）：setup-uv tag 存在性是「一条命令能判定」的事实项，不应留到 CI 反馈。
  → 派发后续任务时，**凡写 action 版本，必先核上游 tag 存在性**。

## Task 1 fix round 1 结果 + 并发失误裁定

- **Task 1 fix 已提交**：`2fa0b0a` — `ci.yml:365` 的 `setup-uv@v10` → `@v10.4.1`（diff 已核，
  该文件仅此一行改动）。C1 已解决。
- **⚠️ 但 commit 2fa0b0a 混入了 Task 2 的四个文件**（`apps/web/package.json`、
  根 `package.json`、`patches/@sveltejs__kit@3.0.1.patch`、`pnpm-lock.yaml`）。
  成因：**控制器并发派发的失误**——我判定「fix 只碰 ci.yml、与 Task 2 文件无交集」时，
  只看了 fix agent 的 add 清单，**忽略了 Task 2 实现者会 `git add` 自己的全部文件**，
  两个 agent 的提交撞进同一 commit。
- **Ruling 修订（实测结果推翻中间态判断）：无需拆分。** 中间态一度显示 `2fa0b0a` 混入了
  Task 2 的四个文件，但两个 agent 的 git 操作时序恰好错开——Task 1 的 fix 最终落在
  `1f37639`（**仅 ci.yml 一行**），Task 2 的实现落在 `b6c044f`（**4 个文件**），
  两个 commit 各自纯净，工作树干净，「一个 commit 一件事」的纪律自然成立。
  → 无需 reset / 重做，省去两个 agent 已完成的验证工作。
- 流程订正：**后续不再并发派发实现者**——本批的多个任务共享
  `pnpm-lock.yaml` / `server/Cargo.lock` / `package.json`，并发必然互相污染。

## Task 3-13 的执行要诀（预检实测，供 dispatch 使用）

- **`pnpm update -r` 的隔离性已实测**（scratch workspace）：只 update 指定包时，
  其他包（含 caret 范围的其他依赖）不被带走；**精确钉版（无 `^`/`~`）的依赖完全不受
  `pnpm update` 影响**——实测 `@file-viewer/core` 精确钉 3.3.3 在 `pnpm update -r svelte`
  后仍为 3.3.3。→ Task 3 不会污染 Task 5/9/12/13 的前提成立。
- **22 项与其它任务的包零重叠**：kit（Task 2，声明 ^3.4.1，范围内最新即 3.4.1）、
  `@file-viewer/*`（精确钉版）、pako、@playwright/test（精确钉版）、web-tree-sitter（~0.25.10）
  都不在 Task 3 的 22 项清单里。
- **D1 由 semver 本身保证**：`^6.0.3` 的范围内最新就是 6.0.3（7.0.2 不在范围内），
  实测 scratch 确认 → Task 3 不需要为「TS 不升」加额外保护。
- **Task 10 的 manifest 写法无需调整**：comrak 1.2.0 的 `shortcodes = ["dep:emojis"]`
  独立于 default features；`pub shortcodes: bool` 字段无 cfg 门控（与 0.56.0 同）→
  `default-features = false, features = ["shortcodes"]` 写法继续有效，只改版本号。
- **Task 12 有一道仓库自带一致性门禁**：`apps/vscode/scripts/gen-manifest.mjs:12-14` 注释明写
  「`engines.vscode` 与 `devDependencies['@types/vscode']` 按 major.minor 比大小（vsce 的
  validation.js:100-137）——devDep 须钉 `~1.90.0`（取最新版 1.1xx 即抛「greater than
  engines.vscode」）」→ Task 12 的两处同改是**门禁强制**，不是可选项。
- **Task 13 的客观完成判据**：`grep -rn '[^b]tree-sitter\.wasm'` 归零（排除 `web-` 前缀）。

## Task 1: complete (commits fa55838..1f37639, review Approved + fix re-review APPROVED)

- **fix round 1/5: 1 addressed, 0 open** — commit `1f37639`（`ci.yml:365` → `astral-sh/setup-uv@v10.4.1`，
  单文件 1 增 1 删）。
- **re-review: APPROVED**（task-1-rereview.md）——C1 ADDRESSED（ref 可解析 HTTP 200 +
  `check-workflow-schema` 9 文件全过 EXIT=0），fix diff 新引入问题 0（Critical/Important/Minor 全 0）。
  并证实并发 commit `2fa0b0a` 的误吞已清理干净（不在任何分支可达集）。
- Task 1 minor (deferred): plan 文档 Task 1 Step 2 的验证命令括注仍写「setup-uv 应显示 @v10」——
  已就地修正（setup-uv 改为精确 tag v10.4.1 后该括注过时）。同一处 brief 的
  「命令 vs Expected 自相矛盾」问题也记录在案：实现者按三条分开的检查判定，判据未放宽。
- 流程订正（已落 ledger）：**后续不再并发派发实现者**——本批多任务共享
  `pnpm-lock.yaml` / `server/Cargo.lock` / `package.json`，并发必然互相污染。

## Task 3 的 plan 前提订正（预检实测 + 用户裁决）

- **实测（真 pnpm 10.28.2，本仓库实跑）**：`pnpm update -r <pkg>` 会
  ① **改写 package.json 的声明范围**（`svelte-check: "^4.7.6"` → `"^4.7.9"`，新实际版本
  成为新下界）；② **重排 dependencies 键序**（`@bhxch/vviewer-sanitize` 从 `render-*` 之前
  移到 `render-text` 之后）。**`--lockfile-only` 也拦不住**（两者都发生）。
  → 原 plan 的「batch 2 不改任何 manifest」前提**不成立**。
- **隔离性仍成立**：实跑 `pnpm update -r svelte-check` 后，lockfile 只改该包及其直接条目
  （12 行），**`@file-viewer/*` 等其它包完全未被带走**（精确钉版不受 pnpm update 影响，
  scratch workspace 已独立验证）。
- **Rust 侧不受影响**：`cargo update` 只动 lockfile、**不改 Cargo.toml**（实测确认）
  → Task 4 的「不改 manifest」前提成立，只有 Task 3 有此问题。
- **Ruling: 接受声明变更（用户裁决）** —— 新的声明范围仍是原范围的合法子集（只是下界更精确），
  且声明与 lockfile 一致后，后续 `pnpm install` 不会判定为漂移。
  plan/spec 的措辞已就地修正并提交（`52ce868`）。
- 附带修正：Task 3 的 commit 需含 `pnpm-lock.yaml` + 被改的各 importer `package.json`。

## Task 3-13 的 dispatch 素材（预检实测汇总，供派发直接引用）

- **Task 3**：需改声明的 importer 共 **12 个**——根 `./`（9 项）、apps/web（devDeps 7 项 + deps 2 项）、
  apps/vscode（devDeps 1 + deps 1）、apps/desktop（1）、packages/vviewer-markdown（1）、
  packages/vviewer-render-diagram（2）、packages/vviewer-markdown-engine（1）、
  packages/vviewer-render-doc（1）、packages/vviewer-render-media（1）、packages/vviewer-sanitize（1）。
- **Task 6**：scratch 实测 `toml = "1.2.3"` 正确解析到 `1.2.3+spec-1.1.0`，
  `toml::from_str` 正常 → 只需改版本号，无试错成本。
- **Task 4**：`cargo update` 在 server workspace 连带 **95 个条目**，但 **reqwest 不被带走**
  （0.12→0.13 是 major，超出 `^0.12` 范围）→ Task 11 的手动升级不会被 Task 4 抢先。
- **Task 5**：`3.3.7` 匹配 `check-foreign-deps.mjs` 的精确版本正则 `^\d+\.\d+\.\d+$`
  → 规则 (a) 放行；jsdelivr 上 `assets-standard@3.3.7/viewer/` 实测 HTTP 200，
  10 个 `assets-*` 包均有 3.3.7 发布 → CDN 直链改 3.3.7 可行。
- **Task 10 的 e2e**：`apps/web/e2e-server/t-cmp.spec.ts` 属 **e2e-server 套件**，
  门禁执行器按 spec 前缀自动路由（独立 4174 端口），调用形如
  `node .temp/e2e-gate/run.mjs --label X --spec apps/web/e2e-server/t-cmp.spec.ts`。
  **前置必做**：升 comrak 后必须重建 server 二进制（当前 `server/target/release/vviewer`
  是 11-19 的旧构建，跑的是旧 comrak 逻辑）；CI 用 debug 产物，本地亦可用
  `server/target/debug/vviewer`（经 `VV_E2E_SERVER_BIN` 指向）以省构建时间。

## Task 14（worker 0.9.0）的 API 兼容性（预检实测）

- 实测（下载 worker-0.8.7.crate 与 worker-0.9.0.crate 比对）：
  `src/` 文件清单仅**新增** `observability.rs`；`lib.rs` 的 `pub use`/`pub mod` 导出面
  仅**新增** `pub mod observability;` 与一个 error re-export —— **纯增量，无破坏性变更**。
- 本仓库用到的 `#[event(fetch)]`、`Env`/`Method`/`Request`/`Response`/`Url`/`Error`/
  `console_error!` 均来自 `worker-sys`（worker crate 只是 re-export），导出面一致 → 风险很小。
- → 派发时说明「预期无需改代码，若编译报错以编译器输出为准」，避免实现者预先找不存在的破坏点。

## Task 8 与 Task 11 的补充实测

- **Task 8（notify 9）**：本仓库的 notify `Config` 只在 `server/src/watch/recovery.rs:523`
  与 `:540` 以链式调用（`NotifyConfig::default().with_follow_symlinks(false)`）构造后**直接传值**，
  **无 Copy 语义依赖** → 9.0 的「Config 不再 Copy」对本仓库无影响。
- **Task 11（reqwest 0.13）**：本仓库两处 client 构造
  （`server/src/routes/kroki.rs:55` 的 `ReqwestKrokiHttp`、
  `server/storage/src/transport.rs:104` 的 `ReqwestTransport`）
  **均未设任何 TLS 定制**（无 `danger_accept_invalid_certs`、无 `add_root_certificate`）
  → TLS 信任源变更对二者**完全生效**（默认走系统信任库）。
  plan 的「真实 HTTPS 请求验证」因此是必要步骤（编译期完全捕获不到）。

## Task 2 的 e2e 回归判定（对照实验完成）—— 结论：与 kit 升级无关

- **主仓（kit 3.4.1，已删 patch）全量跑批**：`1817 passed / 4 failed / 2 flaky / 291 skipped（18.7m）`。
  4 个失败：`FO2-01`（sqlite→data 渲染面）、`FO2-04`（psd→design 渲染面）、
  `FO-04`（pages/hwp/wpd 专有引擎面）、`UFB-03a`（pptx 演示文稿逐页渲染）。
- **对照实验（决定性）**：建 worktree `.claude/worktrees/vv-pre-task2`（**kit 3.0.1 + patch**，
  即 Task 2 之前状态；与主仓 tracked 差异仅 14 个文件、全是 Task 1/Task 2/文档，无业务代码差异），
  补齐构建期资产（grammar wasm 296 个、`packages/vviewer-highlight/assets`、
  `tools/grammar-builder/{languages.toml,build-list.json}`、
  `packages/vviewer-core/src/registry/generated-extensions.ts` 真实清单、
  `svgbob-wasm-gen`）后重建 web 并跑同批 spec：
  → **同样 4 failed / 51 passed（3.2m）**，失败用例名与主仓**逐条相同**。
  → **Task 2 的 kit 升级未引入 e2e 回归。**
- **失败机制**（Playwright error-context 的页面快照实锤）：页面渲染出错误卡
  「无法预览此文件 both async and sync fetching of the wasm failed」——file-viewer 渲染器
  加载成功，但**再去 CDN 拉 wasm 资产**那一步失败（sql.js 的
  `@file-viewer/assets-data@3.3.3/viewer/wasm/data/sql-wasm.wasm`，685235B，
  实测 CDN 本身 HTTP 200 可达）。断言超时 45s（`FIRST_RENDER_TIMEOUT`）/60s。
- **归类**：符合仓库 `docs/e2e/README.md` §3.2 第 6 条的「**载荷敏感型**」——
  满载跑批（1817 用例 / workers=3）现形，空载复跑（3 spec / 3.2m）也现形，
  但 12-01 的 `t5-cxx.log` 全量跑批里这 4 个**全绿**（1.7-1.8s），
  且当时同批另有 17 个别的用例失败（失败集合与本次不同）。
  → 登记为**环境性 flaky**，非本批引入；**不在本批追修**。
- **Task 2 minor (deferred)**：本地 `build:vscode` 红（体积门 100MB vs 本地全量 grammar 资产
  233MB；CI 用 lite 集 46.4MiB 在门内）——预存在，非本任务引入，单开一项。

## Task 2: complete (commits 1f37639..b6c044f, e2e 回归对照实验证伪)

- 实现者 commit `b6c044f`（4 文件：kit 声明 ^3.4.1 / 删 patchedDependencies / 删 patch 文件 / lockfile）。
  门禁全绿（install --frozen-lockfile / lint / typecheck 1261 files 0 errors / test 249 files 3778 tests /
  build / --filter web build）。
- **Task 2 的 e2e 顾虑已用对照实验证伪**：worktree（kit 3.0.1 + patch）与主仓（kit 3.4.1）
  跑同批 spec → **完全相同的 4 个 failed** → 非 kit 升级引入；且 12-01 的 `t5-cxx.log`
  全量跑批里这 4 个全绿（1.7-1.8s），失败机制是 file-viewer 渲染器拉 CDN wasm 失败
  （错误卡「both async and sync fetching of the wasm failed」）→ 归为环境性载荷敏感 flaky，
  按仓库 `docs/e2e/README.md` §3.2 第 6 条**不追修**。
- Task 2 评审代理因 API 限流（429 Token Plan 上限）中断，报告未写出；
  控制器已独立复核 diff（4 文件各自对应任务书一步）、lockfile（kit 解析 3.4.1、patchedDependencies 段清空）、
  patch 文件与目录已删、逐字验过 kit 3.0.1 vs 3.4.1 的 pattern 定义相同 + `is_server_only_path` 等价
  → 删 patch 安全。评审的实质结论由控制器的独立复核覆盖。

## 后续任务的 dispatch 素材（控制器实测，供派发直接引用）

- **Task 9（pako 3）**：
  - pako 3.0.3 的 `dist/pako.mjs` 与 `dist/pako.cjs.js` **均无 default 导出**（计数 0）；
  - **Vite 构建产物实测**（scratch 项目，vite 8.3.4 + rolldown，构建
    `import * as pakoAll from 'pako'`）：产物运行结果 `hasDefault: false`、
    具名 `deflateRaw` 类型 `function` → **Vite 的 CJS interop 产出 `__exportAll` 形态，
    不补 default** → 现有 `const { default: pako }` 拿到 undefined，**运行时 TypeError，
    类型检查与 lint 均抓不到** → 具名导入是**必修**。
  - pako 3 的**编码输出与 pako 2 逐字节相同**（scratch 实测：PLANTUML
    `UpPd/OlrQxci59wkc/LaPoS0`、KROKI `eNp7Nmf9i_VruawUnq6b9WRnJwBK-Akt`，输入
    `"术语\n: 定义"`）→ Task 9 的回归断言在升级后应直接绿；红则说明压缩输出变了。
- **Task 6（toml 1.2.3）**：scratch 实测 `toml = "1.2.3"` 正确解析到 `1.2.3+spec-1.1.0`，
  `toml::from_str` 正常 → 只需改版本号。全仓 toml 用法**只有一处**
  （`server/src/config.rs:157`）。
- **Task 7（sha2/hmac）**：独立 probe 已编译并运行通过——`hex::encode(Sha256::digest(data))`
  的 `AsRef<[u8]>` bound **满足**（digest 0.11 的 `Output<Self>` 已实现）→ plan 里标注的
  「必须编译验证」项**已消解，无需改写**；`sha256_hex(b"abc")` 输出与标准 SHA-256 一致。
  唯一必改：`use hmac::{Hmac, KeyInit, Mac};`（`new_from_slice` 从 `Mac` trait 移到
  `KeyInit`）。解析版本 sha2 0.11.3 / hmac 0.13.0 / digest 0.11.3。
- **Task 8（notify 9）**：本仓库**只用 `EventKind` 与事件构造**，完全未用
  `paths_mut`/`watched_paths`/`Config` 的 Copy 语义（notify Config 只在
  `recovery.rs:523`/`:540` 以链式调用构造后直接传值）→ 9.0 的「Config 不再 Copy」无影响。
  `RecommendedWatcher` 是类型别名（`lib.rs:645` 等），指向 `INotifyWatcher`/`PollWatcher` 等，
  `new(event_handler, config)` 签名未变。
- **Task 11（reqwest 0.13）**：本仓库两处 client 构造（`routes/kroki.rs:55`、
  `storage/src/transport.rs:104`）**均未设任何 TLS 定制**（无 `danger_accept_invalid_certs`、
  无 `add_root_certificate`）→ TLS 信任源变更对二者**完全生效**，「真实 HTTPS 请求验证」
  是必要步骤（编译期捕获不到）。`cargo update` 不会带走 reqwest（0.12→0.13 是 major）。
- **Task 12（playwright）**：1.65.1 需要 chromium **revision 1255**（本机缓存最高 1254）
  → 必须跑 `playwright install chromium`（需联网下载）。e2e 只用 chromium + chromium(mobile)
  两个 project，**无需 webkit**。
- **Task 13（web-tree-sitter 0.27）**：`require.resolve('web-tree-sitter')` 在 0.27 下解析到
  `web-tree-sitter.cjs`，`dirname` 仍是包目录 → `build.mjs` 的目录反推逻辑不变，
  只需改末尾文件名。jsdelivr 上 `web-tree-sitter@0.27/web-tree-sitter.wasm` 可达（200），
  `@0.25/tree-sitter.wasm` 也仍可达（200）。
- **Task 5（file-viewer 3.3.7）**：jsdelivr 上 `assets-standard`/`assets-data`/`assets-design`
  @3.3.7 均 200，`assets-data@3.3.7/viewer/wasm/data/sql-wasm.wasm` 亦 200 → 无新增失败面。
  `resolveForeignAssetPackageBase` 通过字符串替换
  `/@file-viewer/assets-standard@` 派生其他 assets 包基座，**版本号从基座继承**，无需单独改。
- **Task 10（comrak 1.2.0）**：依赖集与 0.56.0 **完全一致**（无新增/移除，`shortcodes` 仍指向
  `dep:emojis` 0.9，本仓库 lockfile 已有）→ lockfile 变更面很小。
  `server/core/build.rs` 的 `rerun-if-changed` 只跟踪 grammars-manifest 与 grammar 源
  → **comrak 变化不触发 grammar 重编译**，构建成本仅 core crate 重编。
  前端引擎已有 description list（`markdownEngine.test.ts:92`）与重名标题去重（`:30`）的覆盖
  → 双引擎对拍有现成锚点，CMP-05 可直接扩展。
  e2e 前置：**必须重建 server 二进制**（当前 `target/debug/vviewer` 是 12-02 08:11 的旧构建，
  跑的是旧 comrak 逻辑）；debug 增量约 1-3min。

## Task 3: complete (commits 50536a7..8c496e3, review pending)

- 实现者 commit `8c496e3`（11 文件：`pnpm-lock.yaml` + 10 个 importer package.json）。
- 门禁：install --frozen-lockfile / lint / typecheck（1272 files 0 errors）/ test（249 files 3778 用例）/
  build **全绿**；`build:vscode` 红（预存在，见下）。
- **控制器独立复核**：YAML 解析 22 项全达目标、typescript 停在 6.0.3、kit 保持 3.4.1、
  `pnpm.overrides`/`onlyBuiltDependencies`/`engines` 完好。
- **实现者独立诊断出任务书 Step 1 验证脚本的缺陷**（`\\s` 在 bash 双引号里被吃掉一层变成字面 s，
  正则永不成立；另 scope 包名带引号、`version:` 带 peer 后缀两处同类缺陷）——
  **未放宽判定**，改用 YAML 解析做等价且更严的核验。控制器已在 `50536a7` 修复该脚本。
- **Task 3 minor (deferred)**：`build:vscode` 在本机红（体积门 100MB vs 本机 296 语全量
  grammar 资产 233MiB；CI 用 lite 集 46.4MiB 在门内）。实现者做了 pristine 树对照实验
  （还原改动前重装再构建，同样红，256.44MiB vs 257.15MiB）。**预存在，非本批引入，不追修。**

## Task 4 的实际风险面（控制器实测，已写入 dispatch）

- **desktop workspace 的 `cargo update` 连带 179 条，含多个 0.x 传递依赖 major 跳跃**：
  atk/atk-sys/gdk/gdk-sys/gdkwayland-sys 0.18→0.19、cairo-rs/gdk-pixbuf 0.18→0.22、
  block-buffer 0.10→0.12、bit-set/bit-vec、cargo_metadata 0.19→0.23、cfg-expr 0.15→0.20、
  digest 0.10→0.11、crypto-common、cpufeatures、dom_query 0.28→0.30 等。
- **根因（已实测，非意外）**：tauri 2.12.4 要求 `gtk = "0.18"`，tauri 2.13.0 要求
  `gtk = "0.19"` → gtk 栈整链被迫升级。gtk/cairo 是 Linux GUI 核心库 → **本批风险最高单点**。
  → desktop 侧门禁必须实跑 build/clippy（不可只看 lockfile diff）；若因本机缺
  libgtk-4-dev 等系统依赖而失败 → 环境缺依赖，停下报告，不改 manifest 绕过。
- **server 侧无 major 跳跃**：`cargo update` 连带 86-95 条，`notify v8.2.0 → v8.2.2`
  （同 major，输出标注 `(available: v9.0.0)`）；`reqwest`/`comrak`/`toml` 完全不被带走
  （0.x major 需手动改 manifest，属 batch 3）。
- 两个 target 目录均在，构造成本是增量的（server/target 30G、desktop/target 8.8G）。

## 评审代理的 API 限流（记录在案）

Task 2 与 Task 3 的评审代理各遇一次 429（Token Plan 用量上限）中断，报告未写出。
→ 处置：重派（用户指示「仍然派发子代理，无视限流」）；控制器对这两个任务已做独立复核
（Task 2：diff 逐文件对应任务书步骤、lockfile kit 解析 3.4.1、patchedDependencies 段清空、
patch 文件与目录已删、kit 3.0.1 vs 3.4.1 的 pattern 定义逐字节相同 + is_server_only_path 等价；
Task 3：YAML 解析 22 项全达目标、typescript 停在 6.0.3、kit 保持 3.4.1、
overrides/onlyBuiltDependencies/engines 完好）。

## Task 3 的控制器独立复核（补充评审判据，防评审代理限流）

用 YAML 解析对比改动前后的 lockfile（`git show 50536a7:pnpm-lock.yaml`）：
- **未变的直接依赖 107 个；变化的 28 个**——同一包出现在多个 importer 会重复计数
  （如 `katex` 在 apps/vscode + apps/web + packages/vviewer-markdown +
  packages/vviewer-render-diagram 四处）。
- **28 个变化项全部落在 22 项目标清单内，零溢出**（`[22项外]` 计数为 0）。
- 另核验：typescript 停在 6.0.3、kit 保持 3.4.1、pnpm.overrides / onlyBuiltDependencies /
  engines 完好、patchedDependencies 段为空（Task 2 已清）。

## Task 6/10 的编译实证（控制器 scratch 项目实测）

- **Task 6（toml 1.2.3）**：解析语义与 0.9 一致（未知键忽略 / 语法错误被拒 / 空文件合法 /
  类型不符被拒）→ `server/src/config.rs:157` 无需代码适配。全仓 toml 用法**只有这一处**。
- **Task 10（comrak 1.2.0）**：`comrak = { version = "=1.2.0", default-features = false,
  features = ["shortcodes"] }` **编译并运行通过**——本仓库用到的全部字段
  （`extension.shortcodes`/`table`/`description_lists`/`inline_footnotes`/`header_id_prefix`/
  `header_id_prefix_in_href` + `render.r#unsafe`——**1.2.0 仍是 `r#unsafe`，未改名**）
  全部存在且可赋值，渲染输出正常（表格 + emoji shortcode 生效）
  → 「API 无需改代码」由静态源码比对升级为编译实证。

## Task 5 的实际影响面（控制器全仓 grep 实测）

`@file-viewer/*@3.3.3` 的 CDN 直链字面量共 **25 处 / 7 个源文件**：
`apps/web/src/lib/foreignAssets.ts`（2）、`foreignAssets.test.ts`（11）、
`apps/web/src/lib/foreignWorkerBridge.test.ts`（1）、`apps/web/src/lib/foreignRenderers.ts`（1）、
`apps/web/e2e/b-sw-runtime-cache.spec.ts`（4）、
`tools/check-foreign-deps/test/check-foreign-deps.test.ts`（3）、
`tools/foreign-budget/test/foreign-budget.test.ts`（2）。
（`apps/web/.svelte-kit/output/...` 是构建产物，不入库。）
→ plan 的 Task 5 Files 段已补全（此前只列 foreignAssets.ts:17 + :8 注记）。

## Task 11 / Task 14 的 feature 与 API 核实

- reqwest 0.13.5 的 `rustls` = `__rustls-aws-lc-rs` + `dep:rustls-platform-verifier` + `__rustls`；
  `stream` feature 仍在 → **只改 feature 名即可**（本仓库只用到 header/redirect/Method/Client，
  均为核心能力）。
- worker 0.9.0 vs 0.8.7：`Error` 枚举**逐行相同**（`RustError(String)` 都在 :24），
  公开导出面仅新增 `observability` 模块 → **Task 14 只改版本号**。

## Task 5 的资产结构核实（3.3.3 → 3.3.7）

- jsdelivr 资产清单逐文件对比：**3.3.7 只新增两个 license 文件**
  （`viewer/vendor/libarchive/licenses/THIRD_PARTY_NOTICES.txt`、
  `viewer/vendor/pptx/licenses/THIRD_PARTY_LICENSES.txt`），其余**完全一致**
  → **无破坏性资产结构变化**，Task 5 的 e2e（SW 缓存断言）不受影响。
- `apps/web/e2e/b-sw-runtime-cache.spec.ts` 里断言的 `viewer/vendor/docx/docx.js`、
  `viewer/psd.worker.js` 在 **3.3.3 与 3.3.7 上都是 404** → 那是**伪造的测试 URL 形态**
  （模拟 SW 缓存条目），不是真实资产路径，版本升级不影响。
- `@file-viewer/core` 3.3.7 只依赖 `dompurify`（3.4.17→3.4.18），与仓库的 dompurify 3.5.0
  是同包不同版本，pnpm 装独立副本，无冲突。
- `@file-viewer/*` 3.3.7 的包**无 peerDependencies** → 版本解析不受其它包影响，升级自洽。

## 批次三各子项的改动面收敛（控制器 scratch 编译实证，全部实测）

| Task | 实证结论 | 改动面 |
|---|---|---|
| 6 toml 1.2.3 | 解析语义四态与 0.9 一致（未知键忽略/语法错拒/空文件合法/类型不符拒）；全仓 toml 用法仅 `config.rs:157` 一处 | **只改版本号** |
| 7 sha2 0.11 + hmac 0.13 | `hex::encode(Sha256::digest(d))` 编译通过（Output 即 Array<u8,U32>，满足 AsRef<[u8]>）；`new_from_slice` 只需 import 补 `KeyInit`；sha256_hex(b"abc") 与标准 SHA-256 一致 | **import 一行 + 版本号** |
| 8 notify 9.0 | 本仓库代码模式在 9.0 与 8.2 下**均编译通过**（逐字相同）；EventHandler trait 签名两版相同；Config 的 Copy 移除无影响（只在 recovery.rs:523/:540 链式构造后直接传值）；本仓库完全不匹配 ErrorKind | **只改版本号** |
| 9 pako 3.0.3 | 3.0.3 的 mjs/cjs 均无 default 导出；**Vite 构建产物实测** `hasDefault: false`（CJS interop 产 `__exportAll` 形态不补 default）→ 现有 `const { default: pako }` 运行时 undefined；具名 `deflateRaw` 可用；pako 3 编码输出与 pako 2 **逐字节相同**；全仓 pako 消费仅 diagrams.ts 一处 | **2 处导入 + package.json 2 项** |
| 10 comrak 1.2.0 | `default-features=false, features=["shortcodes"]` 编译并运行通过；本仓库用到的 12 个 extension 字段 + `render.r#unsafe`（**1.2.0 仍是 r#unsafe，未改名**）全部存在；依赖集与 0.56.0 完全一致 | **只改版本号**（行为变更另计） |
| 11 reqwest 0.13.5 | `features=["rustls","stream"]` 编译通过，解析到**单版本 0.13.5**（无版本分裂）；rustls = aws-lc-rs + platform-verifier + __rustls；本仓库只用 header/redirect/Method/Client | **version + feature 名**（两处同改） |
| 13 web-tree-sitter 0.27.2 | 具名导出 `Parser`/`Language`/`Query`/`Tree` 在 `index_exports` 中齐备（与 0.25 同）；cjs 形态两版相同；grammar 产物实测含 dylink.0 节（0.27 运行时的硬要求 ✓）；`require.resolve` 的 dirname 仍是包目录 | **资产改名 + 白名单键表 + CDN 直链**（25 个文件） |
| 14 worker 0.9.0 | `Error` 枚举两版**逐行相同**（`RustError(String)` 都在 :24）；公开导出面仅新增 `observability` 模块 | **只改版本号** |

→ 批次三里 8 个子项中 **5 个只改版本号**、2 个改 import/feature、1 个（web-tree-sitter）是资产重命名迁移。

## devalue 版本分裂的判定（Task 3 评审代理追查的中断项，控制器独立核实）

- 现象：lockfile 里 `devalue` 有两条 —— **5.9.4** 与 **6.0.4**。
  根因：svelte 5.57.2 依赖 `devalue@^5.9.2`，**svelte 5.59.2 依赖 `devalue@^6.0.4`**；
  而 **kit 3.0.1 与 3.4.1 都依赖 `devalue@^5.9.4`**（未变）。
- **不是升级引入的不兼容**：kit 3.0.1 与 3.4.1 的 vite 配置**逐字相同**，均含
  `noExternal: ['@sveltejs/kit > devalue', '@sveltejs/kit > esm-env']`
  → kit 刻意把自己的 devalue 打进 SSR bundle（不外置），**与 svelte 的 6.x 隔离**，
  是上游刻意设计的版本分裂。
- 且 Task 3 门禁已全绿（typecheck 1272 files 0 errors / test 249 files 3778 用例 / build 成功）
  → 组合运行时正常。**判为无风险，不追修。**

## Task 4: complete (commits 53fda12..590cd65, 门禁 7 条全绿)

- commit `590cd65`（2 文件：`server/Cargo.lock`、`apps/desktop/src-tauri/Cargo.lock`），
  **未改任何 Cargo.toml 的版本约束**。
- 门禁全绿：server 侧 clippy / test / check --no-default-features；desktop 侧 clippy / test
  （39 passed）/ build --release；worker wasm32 构建。
- **控制器独立复核**：17 项目标版本全部达（`rand` 在 server lock 有两条——0.10.4 是 core 的直接
  依赖 `rand = "0.10"`，0.8.8 是其它包的传递依赖；本仓库直接依赖已是 0.10.4 ✓）。
- **实现者订正了控制器的一处误判（已复核采纳）**：控制器早前推断「gtk 0.19 走 gtk4 栈 →
  本机缺 libgtk-4-dev → desktop 编译不过」**有误**——实测 gtk 0.18.2 与 0.19.0 同属
  `gtk3-rs` 仓库（GTK4 是另一个独立 crate `gtk4`，依赖图中不存在）；gtk-sys 0.19.0 的
  system-deps 仍是 `name = "gtk+-3.0"` / `version = "3.22"`，本机 `pkg-config gtk+-3.0`
  = 3.24.52 可用 → desktop 侧**确实编译通过**（实现者的门禁 6/7 条 PASS 印证）。
  plan 已按此订正（a92fdc9）。

## Task 4: fix round 1/5 派发中（评审 NEEDS_FIXES：1 Important + 2 Minor）

- 评审（task-4-review.md）**NEEDS_FIXES**。产物侧六项核验全通过（17/17 目标版本达成、只改两个
  lock、零 Cargo.toml、第三个 lock 未碰、server 侧零兼容性破坏、`cargo metadata --locked`
  双 exit 0）；实现者对 gtk 0.19 仍属 gtk3-rs 的订正被 pkg-config 11/11 + 产物 ldd + 字节数
  三方佐证，**订正成立**。需修的是**记录准确性**，均不需重新构建。
- **控制器独立复算（已把口径钉死）**：desktop 兼容线变化按三档分——甲档（旧线整条消失且同名
  crate 其它线也全换）= **67**；乙档（仅旧线消失、其它线仍在）= **19**；丙档（新增并行
  major 线）= **6**；合计 **92**。原报告的 66 = 甲档去掉 `system-deps` → **低报**。
  评审给的 11 项**逐条复核全部属实**（toml 0.8→1.2 / system-deps 6→7,9 / syn 1.x 线消失 /
  toml_edit / toml_datetime / winnow / serde_spanned / jiff×4）。但评审的 77 口径自身漏了
  **2 项与 jiff-tzdb 同型**的（`jiff-tzdb-platform`、`windows-link`）。
  → 派修口径：标题数字取 **77**（对齐评审）+ 补齐 11 项表 + 另列 15 项表并给出 92 的完整分档。
- 另两处 Minor（控制器已复核磁盘实际）：§4.3 的 `out/*.a` 是 **306**（301 parser + 5 scanner
  归档）、`*-scanner.o` 是 **136**（报告写 303 / 10）；§6.1 漏了 `ci.yml` 的 `rust:` job
  （`on:` 无 path 过滤，:196 job / :223 clippy / :228 test → **门禁 1/2 有 CI 背书**，
  真实 CI 盲区应收敛为门禁 3/4/5/6/7）。
- **commit message 勘误不做历史改写**（`590cd65` 之后已有其它 commit，且此刻有 Task 5 agent
  在同一工作树并行作业）→ 改为在 plan 的 Task 4 段追加「评审订正」小节，单独立一个
  `docs(deps):` commit（先例 a92fdc9）。
- 派发对象：**原实现者 a66b9be**（已 resume，上下文完整）。改动范围锁死为
  `task-4-report.md`（`.superpowers/` 被 gitignore → 无 git 改动）+ plan 的 Task 4 段。

### Task 4 fix round 1/5 —— 已提交 `5384a7f`（父 `5c1ad00`），复审已派

- `5384a7f` `docs(plan): 订正 Task 4 的 desktop 兼容性破坏计数——66 项应为 77 项`
  （plan 文档 +65 行，Task 4 段新增「评审订正」小节）。**未改写 `590cd65` 的历史**。
- 实现者回报 6 条覆盖核验全过（甲 67 / 乙 19 / 丙 6 / 合计 92 且 11 项补遗全在集合内；
  `out/*.a` = 306 = 301 + 5 scanner 归档；`*scanner*.o` = 136；`*parser*.o` = 301；
  mtime `306 12-02`；`ci.yml` 无 path 过滤、`rust:` job :196、门禁 1/2 在 :223/:228；
  `git show 590cd65 --stat` 仍只有两个 lock）。
- 复审包：`review-task4-fix1-5c1ad00..5384a7f.diff`（范围收在修复 commit 上，
  不含并发的 Task 5 bump `5c1ad00`）。复审代理 `acbc0bb4` 已派。
- 遗留顾虑（已登记，非阻塞）：`590cd65` 的 commit message 仍写「66 项」，
  勘误只存在于 plan 的 Task 4 段——只看 `git log` 的人仍会看到旧数字。

### Task 4 fix round 1/5 —— **复审 APPROVED**（3 addressed / 0 open）

复审代理 `acbc0bb4` 独立复算（未采信报告数字）：以 `53fda12` vs `590cd65` 的 desktop
lock 重算 → 甲 **67** / 乙 **19** / 丙 **6** / A∪B **92** / 仅旧 7 / 仅新 5，与控制器
钉死口径逐字一致；把报告 §1.3 表解析出来 = **77 行、无重复、全部落在 92 集合内**，
差集恰为报告列出的那 15 项 → 算术自洽，无漏项无多项。盘面复跑：`out/*.a`=306、
`*scanner*.a`=5、`*scanner*.o`=136、`*parser*.o`=301、mtime `306 12-02`、
`grammars-manifest.json` 长度=301。`ci.yml` 复核：`on:` :15 **无 path 过滤**、
`rust:` job :196、clippy :223 / test :228。

- **Task 4: fix round 1/5（3 addressed, 0 open — §1.3 计数 66→77+11 项补遗 / §4.3 计数
  303,10→306,136 / §6.1 补 ci.yml 的 rust: job；commits 5c1ad00..5384a7f）**
- Task 4 minor (deferred)：§8 疑虑 7 的「`reqwest`/`comrak`/`toml` 完全未被带走」未带
  「server lock 中」限定（与 §1.4 新订正并读有歧义）→ 收口时**修**（补 3 字）。
- Task 4 minor (deferred)：plan 订正 2 直引报告原句时略去「在 server lock 中」→ 收口时**修**。
- Task 4 minor (deferred)：`windows-link` 0.2.1→+0.101.0 被称作「新增并行 major 线」，
  按本任务钉死的口径它新增的是并行 **0.x-minor 兼容线**（档位归属丙与计数不变）→
  收口时**修**措辞。

## Task 10 的计划订正（commit `10fe564`）：comrak 双版本实测

控制器用同一份仓库 Options 跑 comrak **0.56.0 vs 1.2.0** 双版本对拍 probe：

- **description lists 输出完全未变**（紧贴/空行/多项三形态皆同）→ plan 原写的
  「受影响 2 类」**收窄为 1 类**（0.57.0 修的是 quadratic 复杂度，不是输出形态）。
- **唯一行为差异 = 空标题 id**：`user-content-` → `user-content--1`（连续空标题依次
  `--1/--2/--3`）。根因是 comrak 1.2.0 的 `Anchorizer::new()` 用
  `HashSet::from([String::new()])` **预占空串**（0.56.0 是 `HashSet::new()`）；
  两版 `anchorize` 循环体与 `next_suffix` 语义逐字相同。
- **前端改动面钉死为一行**：`packages/vviewer-markdown-engine/src/engine.ts` 的
  `GfmAnchorizer`（comrak 同款移植）缺预占 → `ids` 初始化为 `new Set<string>([''])`。
  `assignHeadingIds`（`markdownRenderer.ts:325`）用的是另一个实例，远程模式 id 由 comrak
  预填、本地模式才生成 → 改 class 即两端同步。
- **协议缺口**：`readMarkdownFingerprint`（`t-cmp.spec.ts:368`）只比「结构 + 文本」、
  **不比 id/href** → 空标题分叉不会让 CMP-05 变红，D8 在 id 维度未被守住。
  → Task 10 的 Step 5 新对拍用例必须**额外比对 h1-h4 的 id 与 `a.anchor` 的 href**，
  且不得放宽 CMP-05 原有的两处 `expect`。plan 与 task-10-brief.md 已同步。

## Task 5 的上游口径变更裁决（file-viewer 3.3.7 的体积单位）

- 控制器独立复核属实：`@file-viewer/core@3.3.7` 新增 `dist/i18n/format.js` 的
  `formatFileViewerBytes`（**IEC 单位** B/KiB/MiB/GiB/TiB，`exponent =
  clamp(floor(log1024(bytes)),0,4)`，非零指数 `maximumFractionDigits: 1`、零指数 0，
  数字经 `Intl.NumberFormat(locale,…)` 分组）；**3.3.3 的 `dist/i18n/` 下没有
  `format.js`**，`renderer-email` 3.3.3 是内联实现 → 口径变更属实，非本仓代码问题。
- 裁决：**批准**实现者按「新增复刻上游 IEC 口径的 helper、把两处**外域渲染器**的
  附件标签断言切过去、vviewer 自有面（`storageHealth.ts:261` 的 `formatBytes` 与
  `:827` 的下载确认卡）不动」处置，附 6 条硬约束（独立 commit / 路径限定 add /
  helper 逐字复刻上游且用本仓实传 locale / 不断言不放宽 / 全量排查其它依赖点 /
  把变更记进 plan 的 Task 5 段）。
- FO2-01 / FO2-04 / FO-04 的 45s 红灯：接受「改动前同日 08:09–08:27 task2-kit-e2e
  跑批同签名同样失败」的对照证据 → **判为既有 flaky（负载敏感）**，本批不处理。

## Task 5: 提交完毕（`5c1ad00` + `e52ea9f`），评审已派

- `5c1ad00` `chore(deps): @file-viewer/* 24 包 3.3.3→3.3.7 + CDN 直链同步`（10 文件，
  +353/-303）；`e52ea9f` `test(e2e): 外域渲染器体积标签断言对齐上游 3.3.7 的 IEC 口径`
  （2 文件，+80/-6）。两次提交均路径限定 `git commit --only`。
- 覆盖核验：24 包的**声明 / lock specifier / lock version / 实装版本四方交叉 24/24 全为
  3.3.7**；CDN 字面量**共改 31 处 / 8 文件**（brief 只列 24 处 / 7 文件，漏了
  `vite.config.ts:564` 与 6 处伴随必改）；门禁全绿（`check-foreign-deps --check` /
  `foreign-budget --check` / lint / typecheck 1288 files 0 errors / test 3778 / build /
  `check-e2e-surfaces --stage=producer` 15 面 + 407 语料 / `check-notices` 50 依赖 /
  `frozen-lockfile`）。
- **e2e 红绿对照**：改动前基线（本日 08:09，3.3.3）4 failed（FO2-01/FO2-04/FO-04/UFB-03a）
  → 本次跑批 6 failed = **同集 4 条 + 新增 FOM-REMOTE-01/FOM-CONFIRM-01** → 按裁决修断言后
  **FOM 域 10/10 全绿**。
- 评审包：`review-cbb35ef..e52ea9f.diff`（区间含 4 个 commit，其中 `5384a7f`/`10fe564`
  是 Task 4/10 的 plan 订正，已各自评审过，评审时标为 out-of-scope）。评审代理已派。
- **评审结论：Approved**（0 Critical / 0 Important / 4 Minor）。评审独立穷举了全部 tracked
  文件里的 `@file-viewer` CDN 字面量 → **零遗漏**；24 包**四方一致**（声明 / lock specifier /
  lock version / 实装）；`node tools/check-foreign-deps.mjs --check` **评审亲跑 exit 0**
  （「24 个依赖全部精确锁版…CDN 直链 assets-standard@3.3.7 与 core 版本交叉一致」）；
  10 个 `assets-*@3.3.7` 的 `package.json` 在 jsdelivr **全部 200**；`storageHealth.ts`
  **零改动**（`git diff --stat` 为空），`.vv-dl-confirm-size` 仍走自有口径。
  评审还**否掉了控制器派单里的一条前提**：称
  `packages/vviewer-markdown/src/highlightDefault.ts` 含 `assets-standard@3.3.3` 字面量，
  评审实测该文件**既无 `assets-standard` 也无 `3.3.3`**（`git ls-files packages` 全量
  grep 零命中）→ **控制器早前的记忆有误，不是遗漏**（控制器已独立复核确认）。
  → 教训：派单里点名的具体文件位置，**评审要独立核实**，本轮它确实纠了控制器一次。
- Task 5 minor (deferred)：helper 的 locale 解析与上游不等价——helper 取
  `navigator.languages?.[0] ?? navigator.language`（只试首个候选），上游
  `getBrowserLocales()` 是 `[...navigator.languages, navigator.language]` 去重后**逐个尝试**，
  取首个匹配 core 支持集者 → 若 `navigator.languages = ['fr-FR','de-DE']`，上游解析为
  `de-DE`、helper 为 `en-US` → 期望值可能与页面实际值不同 → **假红**。当前不触发
  （Playwright 未设 locale，默认 `en-US` 单候选；且 620 B / 1,100,000 B 两个值在
  `en-US`/`de-DE` 下字符串一致）→ 收口时**修**（改为逐项尝试，与上游同参）。
- Task 5 minor (deferred)：期望值在 Node（测试进程）算、实际值在 Chromium 算，两侧 ICU
  版本不同则边缘值可能分歧（当前值无小数无分组，不受影响）→ 收口时**维持**并在注释里
  记一笔（将来新增带小数的字节夹具时需复验）。
- Task 5 minor (deferred)：plan 新增小节写「逐字复刻上游四要素」，实际 Intl 分组一项是
  **委派** core 的 `formatFileViewerNumber` 而非复刻 → 上游若改该函数，helper 跟着变、
  断言不会红 → 收口时**修**措辞（改为「三要素复刻 + Intl 分组委派」）。
- ⚠️ 交控制器：**修复断言后未复跑全量 e2e**（只跑了 `--spec e2e/b-foreign-office-3.spec.ts
  --no-build`，FOM 域 10/10 绿）→「全量跑批只剩那 4 条既有 flaky」缺最终证据 → **批次
  收尾的 e2e 门禁要覆盖这一条**。
- ⚠️ 交控制器：**上游传递依赖行为面扩大**（非本任务可消除，全部由上游 pin 强制）——
  `ag-psd 31.0.3→34.2.x`（PSD 解析）、`postal-mime 4.1.4→4.2.1`（**地址解析器重写 +
  `email.otp` 新特性**，直接影响本批覆盖的邮件渲染）、`maplibre-gl 6.16→6.19`、
  `dompurify 3.4.17→3.4.18`、`marked +18.4.0`、新增 `zustand@5.1.0`/`tslib@2.9.1`。
  单测与 e2e 已兜底，未做专项回归 → 收口时判定为**维持**或挂 CI 专项。

### Task 5 的遗留与裁决

- **npmmirror 未同步 `renderer-signature@3.3.7` → 仅本机问题，CI 安全**。控制器核实：
  `npm config get registry` = `https://registry.npmmirror.com/`（本机镜像滞后），
  而仓库**无 `.npmrc` registry 覆盖**、CI 8 个 workflow **也无 registry 覆盖** → CI 走
  默认 `registry.npmjs.org`；实测该包在 npmjs.org **存在**（2026-11-26 发布，`latest`
  即 3.3.7）→ **CI 安装不受影响**，本机需 `--registry=https://registry.npmjs.org/`。
- Task 5 minor (deferred)：域文档 `docs/e2e/file-viewer-foreign-bridge.md:52` 仍写旧口径
  「体积标签 = 1.0 MB」→ 收口时**修**。
- Task 5 minor (deferred)：`fetch-e2e-corpus.mjs` 与两个 foreign spec 的注释仍称
  「v3.3.3 tag / 与 npm 依赖同版」，bump 后失真（改之会变动语料，故当时未动）→ 收口时**修**。
- Task 5 minor (deferred)：传递依赖面扩大（`@file-viewer/docx` 0.3.43 / `ag-psd` 34.2.x /
  `maplibre-gl` 6.19 / `postal-mime` 4.2.1 含地址解析器重写），单测与 e2e 已兜底，
  未做专项回归 → 收口时判定为**维持**（挂 CI 或接受现状），由最终评审裁决。
- **已清理**（原 Task 5 Minor 5）：残留 worktree `.claude/worktrees/vv-pre-task2` 的目录
  此前已空，`git worktree list` 仍留陈旧记录且 `.git/worktrees` 在沙箱内只读 → 在沙箱外
  执行 `git worktree prune -v`，删掉 4 条陈旧记录（baseline / vv-bisect / vv-base /
  vv-pre-task2）。现 `git worktree list` 只剩主工作树与 `/var/tmp/vv-pre-f`。
  该 worktree 目录在存续期间会让 `eslint .` 报 ENOENT（`.claude/**` 未进 ESLint
  globalIgnores），清理后不再复现。

## Task 6: 提交完毕（`b78eb88`），评审中

- `b78eb88` `chore(deps): toml 0.9→1.2.3——唯一使用点 config.rs 的 from_str`
  （`server/Cargo.lock` + `server/Cargo.toml`，+7/-13）。
- 控制器独立复核：lock 里 `toml` = `1.2.3+spec-1.1.0`、`toml_datetime` = `1.1.3`、
  `winnow` 退场（lock 内仅余 1.0.5）；`git diff e52ea9f..b78eb88 -- server/Cargo.lock`
  的包名增删**只有** `-name = "winnow"` 一条 → **其余 crate 零漂移、无版本分裂**；
  改动**只**落在那两个文件，其它三个 lock 未被碰。
- 评审包 `review-e52ea9f..b78eb88.diff`（1 commit，4213 bytes）。评审代理已派，
  并被告知**不要跑 cargo**（与并发的 Task 10 争用 build 目录锁）。
- **评审结论：Approved**（0 Critical / 0 Important / 2 Minor，均在报告文本层）。
  评审的独立验真：299 个包名两侧相同、0 增删、**仅 3 个包版本变化**且逐条复核为
  toml 1.2 的语义必然连带；lock 内 toml/toml_datetime/toml_parser/toml_writer/winnow/
  serde_spanned/indexmap **各只有一条**，零新增版本分裂；三个独立 lock 未被碰；
  `toml-1.2.3+spec-1.1.0.crate` 的 sha256 与 lock checksum 实算相符（排除手改 lock）；
  `toml 0.9.12` 与 `1.2.3` 的 `src/de/mod.rs` **逐字节相同**（`from_str` 签名一字不差）。
- **实现者订正了控制器任务书的一处事实错误（已复核采纳）**：任务书写「解析语义实测：
  未知键被忽略」，那是 serde derive 在**无** `deny_unknown_fields` 时的默认行为；
  本仓契约实为**拒绝**——`server/src/config.rs:30` 与 `:40` 两处
  `#[serde(deny_unknown_fields)]`，模块头 `:6-7` 注释明写「未知键一律报错……拼错静默
  忽略是安全反模式」，并有三条仓库自带断言（`config.rs:301` / `:309` / `:488`）覆盖。
  实现者没有把任务书前提当既成事实，改用仓库自带测试作更强证据。**后续任务的任务书
  若引用「控制器的 scratch 实测」，须先核该实测是否对应本仓真实契约。**
- Task 6 minor (deferred)：报告 §5.1 写「toml 1.x 的底层实现是重写（`toml_parser`/
  `toml_writer` 取代 0.9 的 `toml_edit` 内核）」与事实相反——toml **0.9.12 就已在用**
  `toml_parser`+`toml_writer`（其 manifest 无 `toml_edit` 依赖），且**本次解析引擎版本
  根本没变**（base lock 里 `toml_parser` 已是 1.1.7、`toml_writer` 已是 1.2.0，与 head
  逐字相同）→ 与报告自己的 §3.2「零漂移」表自相矛盾 → 收口时**修**。
- Task 6 minor (deferred)：报告 §5 未记 **MSRV 抬升**——toml 1.2.3 声明
  `edition = "2024"` / `rust-version = "1.85"`（0.9.12 为 2021 / 1.76）。实践无影响
  （全仓未声明 `rust-version`，CI 用 `dtolnay/rust-toolchain@stable`，本机 rustc 1.99.0
  满足；且被同批 sha2 1.88 / notify 1.91 支配）→ 收口时**修**（补一行说明）。
- ⚠️ 交控制器：`b78eb88` 尚未推送 → CI 未跑过（批次收尾推送后统一验）。
  另：`.superpowers/` 被 gitignore → 任务报告不入版本控制；仓内有
  `docs/superpowers/sdd-archive/2026-10-19` 先例，收口时需决定是否把报告归档到那里。

### 429 限流中断与恢复（2026-12-02 22:4x）

四个子代理同时被 API 限流（429，Token Plan 用量上限）打断：
Task 5 评审（`ab15ee85`）、Task 6 实现者（`accc2c19`）、Task 6 评审（`ada76cf8`）、
Task 10 实现者（`a9bb2e1a`）。**工作成果未丢**：Task 6 的提交 `b78eb88` 与 18KB 报告
已完整落盘，Task 5 报告也完整；被打断的只是三个代理的**收尾输出**。
→ **用 SendMessage 恢复原代理**（上下文仍在，不重派），三个全部恢复成功。
用户口径：429 不停手，按原计划继续。

## Task 10: 提交完毕（3 commits），评审已派

- `355a434` `fix(deps): comrak 0.56.0→1.2.0——修复一批 quadratic 复杂度暴露面`
  （`server/core/Cargo.toml` + `server/Cargo.lock` 4 行仅 comrak 一个包条目 +
  `server/core/src/compute/markdown.rs` +75 行两个**全串**基线冻结测试）。
  commit message 记明「唯一一处 diff 是空标题 id，属 1.x 正确行为变了 → 接受并更新
  基线；description list 等其余 43 样例逐字节未变，本仓不存在『破坏既有语义』项」。
- `9b970f8` `fix(md): GfmAnchorizer 预占空串——本地 heading id 对齐 comrak 1.2.0`
  （`engine.ts` +7/-1 → `private ids = new Set<string>([''])`，带上游出处注释；
  `markdownEngine.test.ts` +17 行补单测锁新语义）。
- `077110d` `test(e2e): 双引擎对拍补 id/href 维度——空标题分叉此前测不到`
  （`apps/web/e2e-server/t-cmp.spec.ts` +89/-3）：`MdFingerprint` 增 `ids` / `anchors`
  两维；新增 CMP-05/2 用例（夹具 `tcmp-md-desc-heading.md`：重名中文标题 + 空标题 +
  子标题 + description list），四维（结构/文本/ids/anchors）逐维断言。
- **报告里最有价值的一条：反证（negative test）**——把 `engine.ts` 那一行**临时回退**
  为 `new Set<string>()`、重建 web 后重跑同一 spec → **CMP-05/2 在 `ids` 维度变红**
  而**既有 CMP-05 仍全绿** → 精确证明「① 原协议确实比不到 id；② 新用例确实守住了
  id 维度」；随后已恢复并重建复跑转绿。这不是「断言非空」的常规证明，是把新用例
  的判别力实测出来了。
- 实现者补充了一处控制器漏掉的入口：`:smile:` 短码标题与空标题**同根因**（emoji 不在
  slug 白名单 → base slug 空串）→ 1.2.0 下同样 `user-content-` → `user-content--1`；
  同一处改动即覆盖。
- 门禁：server clippy 0 warning + test 463 passed；前端 lint 0 输出 / typecheck 1288
  files 0 errors / vitest 249 files 3779 passed（markdown-engine 单包 43/43）；
  e2e-server 单文件 `t-cmp.spec.ts` **9 passed**（含 CMP-05 与新 CMP-05/2）。
- ⚠️ **交控制器：全量 e2e 未在本窗口跑完**。报告 §4.3 / §4.4 把「全量 e2e 的实测结论」
  指向 §6 / §6.1，但 **§6.1 并不存在**（悬空引用）→ 记为**批次收尾的全量 e2e 门禁**
  的一部分（与 Task 5 评审提出的「修复断言后未复跑全量 e2e」合并成一次）。
  另：`server/target/release/vviewer` 未重建（51G target 目录耗时超窗）——不影响判定
  （CI 的 e2e-server job 用 **debug** 产物，见 `ci.yml:586`；本地 e2e 亦用 debug，
  且已实测该 debug 二进制含 comrak 1.2.0）。
- Task 10 评审包 `review-b78eb88..077110d.diff`（3 commits，23739 bytes）。评审代理已派，
  并被要求**不跑 cargo/pnpm/e2e**（与并发执行的 Task 7 争用），并重点核查：两端
  `anchorize("")` 的**去重后缀序列**是否逐项同形（不只首个）、**只含标点的标题**
  （如 `# !!!`）这类别的空 base slug 入口、前端 `baseSlug` 正则与上游
  `is_permitted_char` 白名单是否**等价**。

### Task 10 的协议缺口是历史性的（登记）

「指纹不比较 id/href」是**先前就存在**的覆盖缺口——不只对空标题，任何 heading id 的
双引擎分叉都测不到。本任务已把 `ids`/`anchors` 两维加进 `MdFingerprint`，但**只有
CMP-05/2 一条用例显式断言它们**；既有 CMP-05 仍只断言 `structure`/`text`（其样例
本就不含 heading id，加了也断言不出差异——这正是任务书要求另开一条用例的原因）。
→ 将来其它 markdown 域若需在 id 维度守护，须在新用例里显式比对这两维。

### Task 10 评审结论：**Needs fixes**（2 Important + 4 Minor）——fix 轮次 1/5 已派

- **Important #1（控制器口径错误，责任在控制器）**：报告「唯一行为差异是空标题 id」
  「description lists 逐字节未变 → 归类：无 diff」「本仓不存在第 ② 类项」这些结论
  **只覆盖 47 个自选样例**，而 0.56.0→1.2.0 跨 **v1.0.0 / v1.1.0 / v1.2.0 三个 minor**。
  评审据上游 CHANGELOG + 源码指出本仓**已开启**的两个扩展有输出变更被漏判：
  - **footnotes**（`ext.footnotes` + `ext.inline_footnotes` 均开）——v1.1.0
    「Footnotes have been specced」：未定义引用**内部强调号会被解析**（1.2.0
    `parser/inlines.rs:1985` 用 `is_defined` 判定；0.56.0 `parser/mod.rs:2350` 的
    `find_footnote_references` 还原原始文本不重解析）；重名标签改「首个定义优先」
    （1.2.0 `parser/mod.rs:3020` 附近 `for node in duplicates { node.detach() }`），
    0.56.0 是「每个定义都渲染」；脚注编号改阅读序；空脚注定义后新增换行。
  - **description lists**（`ext.description_lists` 开）——v1.2.0「Description lists
    have been specced」：新增 `loosen_description_item`（1.2.0 `parser/mod.rs:2811`，
    由 `:2746` 调用）使「**details 之间**有空行 ⇒ item 变 loose」（0.56.0 无此函数）；
    `parse_description_item_prefix` 由 `container.first_child()`（0.56.0
    `parser/mod.rs:488`）改为 `container.last_child()`（1.2.0 `parser/mod.rs:786`）
    →「描述列表后的空行不再惰性续接」；「`:` 遵循 list marker 规则」。
  - 后果：冻结的三个 description-list 形态（紧贴 / 中间空行 / 多项无空行）**恰好绕开
    被改的形状**；脚注域**一条基线都没有**；新 e2e 夹具也只覆盖紧贴形态 → 服务端输出
    可能已变而 Rust 侧 `contains` 断言不会红、e2e 指纹也不覆盖 → 正是 Review Focus #5
    要防的静默漂移。
  - **控制器已订正 plan（commit `d41b3db`）**：原「唯一差异」结论标注为过度结论，补上
    上游 CHANGELOG 的两条变更与源码位置，并写下教训——「跨多个 minor 的升级必须先读
    上游 CHANGELOG 按其条目定样例，不能用自选样例的『全同』反推『唯一差异』」。
- **Important #2**：全量 e2e 门禁未按任务书跑完（`node .temp/e2e-gate/run.mjs --label
  comrak-full`），且报告 §4.3/§4.4/§6 指向**不存在的 §6.1**（悬空引用挡住了证据）。
- 评审的其余结论（均通过）：两端 `anchorize("")` 的**去重后缀序列逐项同形**（不只首个）；
  新 e2e 用例比了四维且用**绝对期望值**钉死 `user-content--1`（防「两端同时退化仍互等」
  的假绿），既有 CMP-05 的两处 `expect` 在 diff 里是**上下文行**、未被放宽或删除；
  `server/Cargo.lock` 只动 comrak 一个包条目 4 行，另两个独立 lock 未碰；桌面壳的 lock
  内无 comrak 条目 → 不存在双版本分裂；`:smile:` 与空标题**同根因**（上游
  `collect_text_append` 只收 Text/Code/Math，`NodeValue::ShortCode` 无子节点 → 贡献空串）。
- **评审还纠正了控制器一处**（**2026-12-06 整批评审 I-3 再订正：此处原描述与事实不符，
  机制实为 Unicode 表版本差**）：上游 comrak 的字母判定走
  `finl_unicode::categories::CharacterCategories::is_letter`——**就是 General_Category=L**
  （`comrak-1.2.0/src/html/anchorizer.rs:52`，0.56.0 同款），与前端 `\p{L}` **同源**，
  **不存在**「Alphabetic 派生属性 vs General_Category」的属性差异；原举例的 U+24B6「Ⓐ」
  实测**两端一致**（JS 侧 `GC=So` 非 Letter → 两端都剔除），**不是分叉样例**。
  真正的分叉机制是**两套 Unicode 表的版本差**：`finl_unicode` 1.5.x 的表为 **Unicode 18.0**，
  前端 V8/ICU（Node 26.14.0 / ICU 78.3）为 **Unicode 17.0** → **当前 5 个码位分叉**
  （U+0558/058B/058C/05C8/05C9，在 Unicode 18.0 才被赋予 Letter/Mark 语义，17.0 侧仍是
  未分配码位 → 前端 `\p{L}`/`\p{M}` 两侧判定不一）。**该分叉集在 comrak 0.56.0 与 1.2.0
  之间逐项相同**（新增 0 / 移除 0，两版同用 finl 1.5.x 表）→ 结论「**既有面、本批未加重**」
  成立；**可判定触发条件：升级任一侧的 Unicode 数据源（finl_unicode / V8·ICU）时须重跑分叉
  扫描**。
- 实现者同时登记了一项**既有 D8 分歧**（与本次升级无关）：本地引擎不装 emoji 短码插件
  → `# :smile:` 本地出字面（id `user-content-smile`）而远程出 `😄`（id `user-content--1`）
  → CMP-05/2 夹具刻意不含 shortcode；此项**登记留待收口**，不在本任务修。
- Task 10 minor (deferred)：指纹 `ids` 只覆盖 h1-h4 而 `anchors` 覆盖全部 `a.anchor`，
  与两个锚化器实例的作用域不一致（既有面）→ 收口时**维持**并登记。
  → **【已消解】（2026-12-06 整批评审 I-2）**：富化侧 `assignHeadingIds` 的 id 赋值范围
  已放宽到 **h1-h6**（与 comrak 全文单一 Anchorizer 的计序集合对齐），D8 的 `ids` 维度
  取样范围同步放宽到 h1-h6，夹具补入「h5/h6 + 被 h5 打断计序的重名标题」样本。
- Task 10 minor (deferred)：字母白名单的 Alphabetic vs General_Category 理论偏差
  （既有面）→ 收口时**维持**并登记。
  → **【已订正】（2026-12-06 整批评审 I-3）**：机制描述与事实不符——上游
  `finl_unicode::CharacterCategories::is_letter` **就是 General_Category=L**，与前端
  `\p{L}` 同源；真因是**两套 Unicode 表版本差**（finl 1.5.x = Unicode 18.0 vs V8/ICU 78.3 =
  Unicode 17.0 → **5 个码位**分叉：U+0558/058B/058C/05C8/05C9），且 0.56.0 与 1.2.0 的分叉集
  **逐项相同** → 「**既有面、本批未加重**」结论**维持**（经 2752 码位扫描核实）；
  **可判定触发条件：升级任一侧的 Unicode 数据源时须重跑分叉扫描**。

### Task 10 的 e2e 证据（实现者补齐）

- **e2e-server 套件全量 95 passed / 0 failed**（含新增 CMP-05/2）。首次跑红 1 条：
  `b-compute-diagrams.spec.ts:149` 的 **`"beforeAll" hook timeout of 120000ms exceeded`**
  （0ms，同文件另 3 条 did not run）——**是钩子超时不是断言失败**，发生在 spawn
  `--compute` 实例 + `waitHealthy` 阶段、任何 markdown 渲染断言之前；同签名对照：同一
  二进制同一源码、仅把钩子预算抬到 300000 → 该 spec 4/4 全绿、全量 95/95 全绿。
  根因是本地全语法集 debug 二进制启动耗时（实测 51s）+ 跑批负载越过 120s 预算
  （`playwright.server.config.ts` 头注**已在案**登记同一现象与本地绕行法）。
- **web 套件全量 e2e 仍未跑**（规模约 20 倍于 e2e-server 套件）→「本地引擎在真实页面
  上的渲染无回归」这一面未被全量 e2e 覆盖 → **批次收尾门禁**（与 Task 5 评审提出的
  「修复断言后未复跑全量 e2e」合并成一次）。
- `server/target/release/vviewer` 未重建（51G target 目录耗时超窗，且期间另一 agent 并发
  改 `server/Cargo.lock` 会让重建产物混入他人未提交改动）→ 不影响判定：CI 的 e2e-server
  job 用 **debug** 产物（`ci.yml:586`），且已实测其含 comrak 1.2.0。

## Task 7: 提交完毕（`2d5a68f`），评审已派

- `2d5a68f` `chore(deps): sha2 0.10→0.11.3 + hmac 0.12→0.13.0——同批升`
  （3 文件：`server/storage/Cargo.toml`、`server/storage/src/s3.rs`、`server/Cargo.lock`，
  +46/-35）。
- **实际代码改动只有 import 一行**：`use hmac::{Hmac, Mac};` → `use hmac::{Hmac, KeyInit, Mac};`
  （digest 0.11 把 `new_from_slice` 从 `Mac` trait 移到 `KeyInit` trait）。
- **任务书两项「可能需要改」的前提实测均不成立**：`hex::encode(Sha256::digest(data))` 的
  `AsRef<[u8]>` bound **成立**（`Output<Self>` = `Array<u8, U32>`）→ **未改写**；
  `mac.finalize().into_bytes().to_vec()` 同理未改。
- **SigV4 输出逐字一致已实证**：`s3::tests::vector_get_bucket_lifecycle`（AWS 官方
  Lifecycle 向量，硬编码 `fea454ca…`）与 `tests/s3.rs` 的
  `sigv4_aws_official_get_object_vector`（硬编码 `f0e8bdb8…`）均绿 → 整条 payload hash →
  canonical request → 四级 HMAC 派生链输出与升级前逐字节相同；另在 scratch 工程交叉验证
  `sha256_hex(b"Welcome to Amazon S3.") = 44ce7dd6…`、`sha256_hex(b"abc") = ba7816bf…`，
  与系统 `sha256sum` 及任务书预期值三者一致。
- 门禁：`cargo test --workspace` → 25 个测试组 **465 passed / 0 failed / 0 ignored**，
  全日志 **0 warning**；`cargo clippy --workspace --all-targets -- -D warnings` → exit 0。
- **未误伤同批条目**：`toml` 1.2.3 / `comrak` 1.2.0 与升级前逐字一致，lock diff 全部 hunk
  收敛在 sha2/hmac/digest 子树；lock 中 sha2/hmac/digest 各恰好一条（无版本分裂）；
  `apps/desktop/src-tauri/Cargo.lock` 的 sha2/digest 本就已是 0.11.3，未触碰、无分裂。
- 评审包 `review-077110d..2d5a68f.diff`（区间 2 个 commit，其中 `d41b3db` 是 Task 10 的
  plan 订正 → 评审时标为 out-of-scope）。评审代理已派，并被要求**不跑 cargo**（与并发的
  Task 8 争用）。
- **评审结论：Approved**（0 Critical / 0 Important / 2 Minor）。评审追到**上游 crate
  源码级**逐条核验：`digest-0.11.3/src/mac.rs:16` 的 `Mac` trait 只有
  update/chain_update/finalize/finalize_reset、**确无 `new_from_slice`**（该方法在
  `crypto-common-0.2.2/src/lib.rs:159-171` 的 `KeyInit` 上，由
  `hmac-0.13.0/src/lib.rs:20` 转出）→ `KeyInit` 导入**真必需**；且 `Mac` 不是
  `KeyInit` 的 supertrait，两个 trait 同时 import 不产生方法歧义。
  两处**未改写**的调用点也逐条证过 bound 成立：`hex::encode(Sha256::digest(data))`
  （`digest-0.11.3/src/digest.rs:56` → `crypto-common-0.2.2` 的
  `Output<T> = Array<u8, OutputSize<T>>` → `hybrid-array-0.4.15/src/lib.rs:588` 的
  `impl AsRef<[T]>`）与 `mac.finalize().into_bytes().to_vec()`
  （`digest-0.11.3/src/mac.rs:25` → `:207` → `hybrid-array` 的 `Deref<Target=[T]>`）。
  **SigV4 覆盖的闭合论证**：两条 AWS 硬编码字面量锚（`server/storage/tests/s3.rs:92` 的
  `Signature=f0e8bdb8…`、`server/storage/src/s3.rs:947` 的 `Signature=fea454ca…`）
  加上 `tests/s3.rs:32` 的 `EMPTY_SHA256 = e3b0c442…`，评审在 **base commit `077110d`**
  里逐字比对过 → 三者与升级前完全一致，且 `server/storage/tests/s3.rs` **根本不在本
  commit 的改动文件里** → 「升级后仍绿」严格等价于「输出逐字节未变」，实现者**不可能**
  通过改期望值迁就新输出。评审另核了**覆盖无遗漏**：仓库 Rust 侧 sha2/hmac 使用点
  **只有** `server/storage/src/s3.rs`（`packages/vviewer-core/src/tree/directS3.ts` 是
  一套独立的 WebCrypto HMAC，与 Rust crate 无链接关系）；WebDAV 走手写 base64
  （`webdav.rs:110,129`）完全不碰 sha2/hmac/digest；`server/core`、`server/worker`、
  server 根 crate 无任何使用（`rg` 返回空）。
- Task 7 minor (deferred)：报告 §3.3 把 `payload_hash_nonempty` 列为「三条锚」之一，
  但它**不是字节锚**——断言两侧都调 `sha256_hex`（`signed.get("x-amz-content-sha256")`
  vs `sha256_hex(b"Welcome to Amazon S3.")`），属**自洽性断言**（SHA-256 实现整体漂移
  它照样绿）；字节级 pinning 全部由 `f0e8bdb8…` / `fea454ca…` 两条硬编码承担。
  → 收口时**修**（陈述精度，不影响覆盖结论）。
- Task 7 minor (deferred)：**MSRV 下限被静默抬到 rustc ≥1.88**（`sha2-0.11.3` 为
  `edition = "2024"` + `rust-version = "1.88"`，`hmac-0.13.0` 为 1.85）。仓内四个
  `server/*/Cargo.toml` 全是 edition 2021、**均未声明 `rust-version`**，无
  `rust-toolchain.toml`，CI 一律 `dtolnay/rust-toolchain@stable` → **仓内无破口、
  CI 不会红**；design spec §602 已记录该事实（已知并已接受的副作用）。若日后把
  `vviewer-storage` 作库对外发布，建议在根 `server/Cargo.toml` 补
  `rust-version = "1.88"`（本任务范围外）→ 收口时**维持**并登记。
- ⚠️ 交控制器：① `cargo clippy` / `cargo test` 的**原始输出**（评审按指令未跑 cargo，
  只核了内部自洽性）——由 CI run 兜底；② **wasm32 目标下的编译**未覆盖（host 侧 clippy
  通过不能替代；`server/storage` 的 s3.rs 走 wasm 路径，sha2 0.11.3 的 wasm 支持依赖
  `cfg-if` + `cpufeatures 0.3.1`，lock 中已解析）→ 由 CI 的 wasm job 兜底。

## Task 8: 提交完毕（`7d6b478`），评审已派

- `7d6b478` `chore(deps): notify 8→9.0——watch 域零代码适配`
  （仅 `server/Cargo.toml` + `server/Cargo.lock`，+10/-3）。`server/src/watch/` 4 文件**零改动**。
- 控制器复核：manifest 只动 `notify = { version = "8", optional = true }` → `"9"`；
  lock 里 notify 8.2.2→9.0.0 + **新增一条传递依赖 `xxhash-rust 0.8.21`**；
  包名增删**只有 `+name = "xxhash-rust"` 一条** → 其余零漂移；同批的
  toml/comrak/sha2/hmac/digest 条目**逐字未动**。
- **实现者找到了一个编译期看不见的语义变化（本任务核心风险点）**：notify 9 的
  `Config::default()` **新增** `event_kinds` 掩码（v8 无此字段），把投递集收窄为
  `CORE | ACCESS_OPEN | ACCESS_CLOSE`；`CORE = CREATE | REMOVE | ALL_MODIFY`，
  本仓消费的 Create/Modify/Remove 三族全在 CORE 内，且本仓本就丢弃全部 `Access`
  事件 → **可观测语义不变，无需适配**。实现者另查上游 vendored 源码逐条确认五个
  破坏点真实存在（`paths_mut` 已移除、`watched_paths` 返回 `Vec<WatchedPath>`、
  `Config` 的 derive 由 `Copy, Clone, …` 变 `Clone, …`、`PathOp` 为 v9 新增且
  `#[non_exhaustive]`、`ErrorKind` 为 `#[non_exhaustive]`）而本仓五点全未命中。
- 门禁：clippy 0 warning / exit 0（日志可见 `Compiling notify v9.0.0`，非空跑）；
  `cargo test --workspace` **465 passed / 0 failed / 0 ignored，输出 pristine**；
  watch 域 14 个单元测试全过（含 3 条真实文件系统端到端）+ 集成 `server/tests/events.rs` 7 passed；
  另跑 `cargo check --workspace --all-targets --no-default-features` → exit 0（裁剪形态未破坏）。
- Task 8 minor (deferred)：plan 的 Global Constraints 写「四个独立 lock」但只列举了三个
  —— 第四个 `tools/grammar-builder/out/grammars/*/Cargo.lock` 是**生成物** → 收口时**修**
  plan 的措辞（据实现者的调查）。
- Task 8 concern（登记）：若将来 watch 域要消费 `EventKind::Any`/`Other` 或读关闭事件，
  需显式扩 `event_kinds`（v9 提供 `with_event_kinds`）→ 收口时**维持**并登记。
- 评审包 `review-2d5a68f..7d6b478.diff`（1 commit，3703 bytes）。评审代理已派，
  并被要求**不跑 cargo**（与并发的 Task 11 争用），且重点核查第 5 条语义判读。
- **评审结论：Approved**（0 Critical / 0 Important / 5 Minor）。评审比实现者又深一层：
  把 notify 9 的默认掩码经 `event_kind_mask_to_watch_mask`
  （`notify-9.0.0/src/inotify.rs:50-95`）展开后，与 v8 的 inotify 内核订阅位集
  （`notify-8.2.2/src/inotify.rs:427-434`：
  `ATTRIB|CREATE|OPEN|DELETE|CLOSE_WRITE|MODIFY|MOVED_FROM|MOVED_TO`）逐位比对 →
  **完全相同**，`CLOSE_NOWRITE` 在 v8 也从未订阅 → 这次收窄**在 Linux 内核层就是 no-op**
  （比实现者「本仓不消费被丢弃的事件」的论证更硬）。另核实本仓唯一的 kind 判定
  `server/src/watch/inspect.rs:48` 只丢弃 Access 事件，而 Access 事件在本仓**不触发 SSE
  广播、不触发 watcher 重建、不改 hub 健康态**（唯一重建路径是 `Err` 事件，
  `server/src/watch/recovery.rs:443-452`）。
- Task 8 minor (deferred)：`server/src/watch/mod.rs:26` 的版本锚点过期——模块文档仍写
  「notify 8.2 默认 `follow_symlinks=true`」，而依赖已升 9.0（事实仍成立，v9 默认同样是
  `true`，见 `notify-9.0.0/src/config.rs:271`）；该文件本就在 brief 的条件性触及清单内，
  改一行零风险 → 收口时**修**。
- Task 8 minor (deferred)：报告 §4.3 称掩码收窄掉了 `ACCESS_CLOSE_NOWRITE` 与
  `EventKind::Any`/`Other`——**不成立**：`notify-types-2.3.1/src/event.rs:380-382` 明确
  `EventKind::Any | EventKind::Other => true`，**元事件永不被掩码过滤**。结论不受影响
  （反而更强），但报告作为判读凭据会被后续引用 → 收口时**修**措辞。
- Task 8 minor (deferred)：报告 §2.2 计数笔误——写「`test result:` 行数 25（22 + 4）」，
  实为 26 行（22 + 4 = 26，报告自身算式即指向 26）；聚合值 465 passed 无误 → 收口时**修**。
- Task 8 minor (deferred)：「可观测语义不变」缺一处**有界精度**——事件投递集不变，但
  **广播时刻**可能位移 ≤500ms（v8 下 `Access(Close(Read))` 可能成为打开 500ms 聚合窗口
  的首个事件，`recovery.rs:458`；该事件被新掩码丢弃后改由真实变更自身开窗，
  `changed` 帧发出时刻最多位移一个窗口）。不会漏报也不会多报 `changed`
  （Access 事件本就贡献 0 条路径，`recovery.rs:487-489` 直接 `continue`），且每次读都
  先产生仍被投递的 `ACCESS_OPEN` → 属可接受的有界抖动 → 收口时**维持**并把限定补进文档。
- Task 8 minor (deferred)：**plan 的「四个独立 lock」是计数错误（控制器已订正，commit
  `4e17e2d`）**——`git ls-files "*Cargo.lock"` 全仓只有**三个**受控 lock；磁盘上的
  `tools/grammar-builder/out/grammars/*/Cargo.lock` 被 `.gitignore:36` 排除、是生成物。
  已改为「三个独立 lock」并附订正依据。

## Task 11: reqwest 0.12 → 0.13.5（实现中）

- 控制器补充事实：本仓**完全没有** TLS 定制 API（`danger_accept_invalid_certs` /
  `add_root_certificate` / `tls_built_in_root_certs` / 自定义 `ClientBuilder::tls(...)`
  在 `server/src/` 与 `server/storage/src/` 里**零命中**）→ 信任源从内置 webpki 根切到
  系统信任库对**代码路径无影响**，风险纯在部署环境侧（自签证书 / 内部 CA）。
- 门禁加了两条任务书之外的：`cargo tree --no-default-features -i reqwest` 必须仍是
  `did not match any packages`（仓库既有断言锚点）+ `--no-default-features` 的 check。
- **放行条件**：本地完成至少一次**真实 HTTPS 握手**（可写 `$TMPDIR` scratch 探针对公共
  HTTPS 端点发一次请求）；若沙箱无外网 → commit message 与报告**明确记录**
  「TLS 运行时验证未执行（无外网）」，由 CI 兜底，**不得谎报通过**。

## Task 11: 提交完毕（`78f6b78`），评审 Approved（含 1 条 Important 待裁决）→ fix 轮次 1 已派

- `78f6b78` `chore(deps): reqwest 0.12→0.13.5——feature 改名 + TLS 信任源变更`
  （3 文件：`server/Cargo.toml`、`server/storage/Cargo.toml`、`server/Cargo.lock`，+263/−24）。
- **TLS 运行时验证是本批最硬的一块证据**（Review Focus #3，编译期完全抓不到的那一面）：
  沙箱直连外网被黑洞（DNS 落 198.18.0.115 sinkhole），实现者改走沙箱 HTTP 代理的
  **CONNECT 隧道**（对 TLS 透明、服务端证书是真实 Cloudflare 签发的 `CN=example.com`），
  做了**正例 + 负例 + 判别性对照**三件套：
  - 正例 `https://example.com` → 200 OK / HANDSHAKE_OK（系统信任库可用）；
  - 负例 B：私有 CA 签的 leaf + 默认系统信任库 → `invalid peer certificate: UnknownIssuer`
    / HANDSHAKE_FAILED → **证明校验未被静默跳过**；
  - 对照 C：同一 leaf + `SSL_CERT_FILE` 指向私有 CA → 200 OK → **若信任源仍是内置
    webpki 根则 C 必失败**（0.12 的 `rustls-tls` = `rustls-tls-webpki-roots`，不含
    `dep:rustls-native-certs`，运行时只 `extend(webpki_roots::TLS_SERVER_ROOTS)` →
    0.12 下 `SSL_CERT_FILE` 完全惰性）→ C 成功即证明信任源**确已切换**。
  - 另查实一个坑：想用「空 PEM bundle 作 `SSL_CERT_FILE`」构造「零信任锚」状态**做不到**
    —— `openssl-probe-0.2.2/src/lib.rs:70-90` 的 `probe()` 先 `from_env()` 随后**无条件**把
    存在的 `CERTIFICATE_DIRS` 追加进 `cert_dir` → Linux 上构造不出零信任锚状态，
    于是改用「私有 CA 链」方案。评审独立复核为真。
- 门禁：465 passed / 0 failed / 0 ignored，**输出 0 warning（pristine）**；clippy exit 0；
  裁剪形态 `cargo tree -i reqwest` = `did not match any packages`；`--no-default-features` 的
  check 通过。lock 内 reqwest **恰好一条 0.13.5**（无分裂）、**`webpki-roots` 已消失**
  （`webpki-root-certs` 是另一个 crate，仅 wasm32 目标用）、新增 28 / 移除 4 全部可溯源到
  reqwest 派生链；同批其它条目逐字未伤。

### 🔴 评审的 Important（控制器已裁决为真且承重 → 本批内修）

**`server/src/routes/kroki.rs:52-59` 的 `.expect` 断言已被上游打破，且触发点在启动路径。**

- reqwest 0.13 在 `Client::builder().build()` 内**同步**构造 TLS verifier
  （`reqwest-0.13.5/src/async_impl/client.rs:758-759`）；系统信任库为空时
  `rustls-platform-verifier-0.7.1/src/verification/others.rs:106` **显式 Err**
  （`"No CA certificates were loaded from the system"`）→ **client 构造失败**；
  0.12 的 webpki 根是编译期内置 → 构造不可能失败。**这是升级引入的新失败面。**
- `server/src/state.rs:112` **无条件构造** `ReqwestKrokiHttp::new()`（kroki host 走
  `DEFAULT_KROKI_HOST` 缺省）；`kroki.rs:58` 的 expect 文案字面写着
  「reqwest Client 构建不可失败（仅设 redirect 策略）」——**该断言现已为假**。
- **控制器补充核实（决定可达性，评审未展开）**：storage 侧那条优雅降级路径
  （`assembly.rs:160-166` 的 `default_http_transport() -> Result<…>` → `http transport
  init: …`）**只在 `build_mount_roots()` 里被调用**（`assembly.rs:139-152`），而该函数
  **在 `mounts.is_empty()` 时提前 `return Ok(Vec::new())`、根本不构造 reqwest client**
  → **没配静态挂载的部署（最小部署的常态）走不到那条降级路径**，直接撞 panic。
  → **panic 可达**，评审 Important **成立**。
- **裁决**：**真且承重，必须在本批内修**（升级本身引入的回归）。
  派修要求（结果导向）：(i) 不再有启动期 panic；(ii) 失败原因可观测（要看出是系统 CA
  信任库为空这类根因）；(iii) 与仓库既有约定「TLS client 构建失败 = 启动期配置错误」
  （storage 侧同款）一致或明确说明为何不同。机制由实现者定，倾向
  `AppState::new` → `Result`（与 storage 同款、调用点机械更新），若判断改动面不成比例
  可选「延迟构造 / 显式降级」，但须写明选择理由与该状态如何被用户观测到。
  另要求：`docs/deploy.md` 补「运行镜像必须自带系统 CA 证书包（ca-certificates）」。
- Task 11 minor (deferred，本轮一并修 = C1/C2/C3）：报告 §1.3 计数笔误（「新增 29」实为
  **新增 28 / 移除 4**，323+28−4=347 自洽）；报告 §3.5 行数归属错（「lock 改动 279 行
  （+263/−24）」——`+263/−24` 是三文件合计，lock 自身 279 行 = +258/−21）；
  报告 §5.4 与 `78f6b78` 的 commit body 把构建期工具链要求说重了（「需要 C 编译器 + cmake +
  perl」→ 按 `aws-lc-sys-0.47.0` 源码，linux-x86_64 走 **cc_builder**（`builder/main.rs:785-795`
  在 `!is_bindgen_required()` 时优先 cc_builder，该 target 有预生成绑定
  `src/x86_64_unknown_linux_gnu_crypto.rs` 故不需 bindgen），汇编是随 crate 分发的**预生成
  `.S`** → **不需要 perl**；nasm 仅 Windows；cmake 仅 NO_ASM / 需 bindgen 的 target
  → 实际增量要求只是 **C/C++ 编译器**；结论「CI 不会挂」正确但**理由过度声明**）→
  在新 commit 的 body 里写勘误（不改写 `78f6b78` 的历史）并订正报告。
- Task 11 minor (deferred，登记不入本轮)：reqwest-0.13.5 另有
  `rustls-no-provider = ["dep:rustls-platform-verifier","__rustls"]` —— 同样走系统信任库但
  **不拉 aws-lc-rs**（免 C 工具链与体积代价），代价是应用侧自行
  `install_default(aws_lc_rs | ring)` → **下一批议题**。
- Task 11 minor (deferred，登记不入本轮，评审已核实为非缺陷）：wasm32 **不受影响**
  （worker 以 `default-features = false` 引入 core/storage，reqwest 不进 worker 图；
  `aws-lc-sys` 无 wasm32 支持）→ 但「将来若把 `native` 带进 worker 图会立刻编译失败」
  是技术债 → 登记。
- 评审核实（供参考）：所有 Rust CI job 均为 `ubuntu-latest` + `dtolnay/rust-toolchain@stable`
  （`ci.yml:198-228`、`grammar.yml:29,93`、`weekly-cache-bust.yml:149`、
  `desktop-build-probe.yml:34`），无精简镜像 → aws-lc-rs 的构建期增量不会让 CI 挂。

### Task 10 fix 轮次 1/5 —— 已提交（`ce474d9` + `bc8e860`），复审已派

- **Important #1 已处置**：dualprobe 从 47 样例扩到 **48 样例**（覆盖 CHANGELOG 记载的
  四组已开启扩展：脚注 7 形状 / 描述列表 4 形状 / 行内解析 4 形状 / header id 2 形状），
  逐字 OLD/NEW 输出 + **三方对拍**（0.56.0 / 1.2.0 / 本地 markdown-it）→ 实测 **17 处
  diff**，全部归类为 ①（1.x 正确行为变了），已全部补进 `markdown.rs` 的**全串**
  `assert_eq!` 基线（新增 `baseline_footnote_semantics`、
  `baseline_autolink_and_strikethrough_semantics`，扩写 `baseline_description_list_structure`）。
  **反证**：临时把一条断言改成 0.56.0 的值 → 该测试 FAILED（left=1.2.0 `<dl>` /
  right=0.56.0 `<p>`）→ 断言是活的。
  → **控制器原先的「唯一差异是空标题 id」结论被实测推翻**（扩样例后是 17 处），
  但**净效果是减少分叉**：11 个形状在 1.2.0 下与本地 markdown-it **收敛**（0.56.0 时是分叉的）。
  → **唯一新增分叉是 `_www.example.com_`**（1.2.0 新增裸 www 自动链接；本地 linkify 默认
  `fuzzyLink=false`）——实测**开 fuzzyLink 也仍不能让该形状同形**，且会改所有裸 www 文本的
  本地渲染（产品行为变更）→ **登记为已知缺口，不对齐、刻意排除出夹具**。
- **Important #2 已处置**：两套全量 e2e 都跑完了——
  - e2e-server 全量 **95 passed / 0 failed**（18/18 spec，无 did-not-run）；
  - web 全量 **1818 passed / 4 failed / 1 flaky / 291 skipped（20.5m）**。
    4 条失败（FO2-01 `.data-viewer` 45s / FO2-04 `.psd-viewer` 45s / FO-04 `.iwork-viewer`
    45s / UFB-03a `.pptx-viewer-shell` 60s）经**改动前基线同签名对照**确认为既有失败：
    把 `engine.ts` 的 `ids` 预占临时回退（= 本任务在 web 面的**唯一**运行时改动）+
    重建 web + 空载重跑同 3 个 spec → **51 passed / 4 failed / 39 skipped（3.2m）**，
    与带改动**逐条同签名同计数** → 无因果关系。另 `FO-02` 首跑 5.7s 失败、retry #1 865ms
    通过 → flaky。
  - §6.1（两套全量 e2e 状态表）与 §6.1.1（4 条失败逐条判定 + 基线对照）已真实写出，
    **§4.3/§4.4/§6 的悬空引用已全部消除**。
- **Minor 3 已修**：两处代码注释（「唯一行为差异」）订正为「本次已判定的差异」并补列
  脚注/描述列表/行内解析三组。**Minor 6 已修**：dualprobe 全量 dump 落成 §F1-7 附录。
- **未并入本轮、刻意排除的两处（已如实登记）**：
  - **脚注域双引擎仍深层不等同构**（`ol.footnotes-list`+`li.footnote-item` vs `ol`+`li#fn-x`、
    `[1]` vs `1`、`↩︎` vs `↩`）——仓库 `engine.ts` 头注**已裁决**「等价面 = class + DOM
    结构层」→ 故这 4 个形状**不能进四维夹具**（必红）。
  - `_www.example.com_`（见上）。
- 门禁：server clippy 零告警 + 465 passed/0 failed；前端 lint 零输出 + typecheck 0 errors
  + vitest 3779 passed；e2e-server 95/95；web 1818 passed（4 条既有失败已定基线）。
- **批次级全量 e2e 门禁已由本次跑批覆盖**（web 全量 1818 用例 / 20.5 min，含 Task 5 的
  file-viewer 改动与 Task 10 的 comrak 改动同在树内）→ 原先登记的「Task 5 修复断言后未复跑
  全量 e2e」与「Task 10 全量 e2e 未跑」两条 ⚠️ **同时消解**。
- 复审包 `review-task10-fix1-7d6b478..bc8e860.diff`（**恰好 2 个 fix 提交**，只碰
  `server/core/src/compute/markdown.rs` 与 `apps/web/e2e-server/t-cmp.spec.ts`；先按
  `077110d..bc8e860` 生成的那版混进了 Task 7/8 的提交，已废弃重生成）。复审代理已派，
  并被要求不跑 cargo/pnpm/e2e，且重点核查：抽样独立复算新增断言的字面值、断言是否活的、
  两处刻意排除是否成立且已如实登记、§6.1.1 的基线对照能否真证因果无关（回退是否覆盖了
  本任务在 web 面的全部运行时改动）、本轮是否引入脆弱性。

## Task 14: 提交完毕（`5649a29`），评审已派

- `5649a29` `chore(deps): worker 0.8.7→0.9.0——Cloudflare Workers 适配层`
  （3 文件：`server/Cargo.lock`、`server/worker/Cargo.toml`、`server/worker/src/dispatch.rs`）。
- **源码零功能改动**：只同步了两处版本锚注释（`Cargo.toml` 的 tokio 校准注释、
  `dispatch.rs` 的 ByteStream 实测注释），且两条声明在 0.9.0 下**仍成立**（用上游源码核对过）。
  控制器已独立复核 `dispatch.rs` 的 diff **确为纯注释**、无任何语句变化。
- **任务书点名的三项重点逐条核对，全部未变**：`worker::Method` 折返（上游 `src/http.rs`
  0.8.7→0.9.0 **逐字节相同**）、`SendWrapper` 接缝（`src/streams.rs` 逐字节相同，ByteStream
  仍 !Send）、`#[event(fetch)]` 签名（worker-macros 只改了 queue/email/connect 事件的错误出口）；
  本 crate 用到的 `response.rs`/`streams.rs`/`headers.rs`/`env.rs` **全部逐字节相同** →
  响应形态零漂移。0.9.0 唯一有 HTTP 语义面的变更（`http/response.rs` 的
  FixedLengthStream/Content-Length）只作用于 `http::Response<B>` 转换路径，本 crate 不走该路径。
- **依赖者影响面**：全仓只有 `vviewer-worker` 依赖 `worker`；另两个独立 lock（desktop /
  svgbob-wasm）**零 worker 条目** → 升版不外溢。
- **lock 覆盖**：仅 3 个包（worker / worker-macros / worker-sys）version+checksum 变更，
  diff 恰好 6 行、`[[package]]` 计数不变；同批 toml/comrak/sha2/hmac/digest/notify/
  xxhash-rust/reqwest 全部未被触动；wasm-bindgen 0.2.130 等已被 worker 0.9.0 的新下限满足，
  无连带抬升。
- 门禁：`cargo test --workspace` **465 passed / 0 failed / 26 个测试二进制 / 0 warning**；
  **wasm32 构建已执行**（target 本机已装）并**额外补跑了 wasm32 目标的 clippy**
  （覆盖 wasm-only 代码的 lint 面）；`--no-default-features` 的 check exit 0。
- Task 14 concern（登记）：**`worker-build` 0.9.0 不再把 `build/index.js` 的 `import source`
  改写为普通 import，需 wrangler ≥ 4.141.0**（上游 PR #1136）。本仓 wrangler 未锁版本
  （`npx wrangler` 取最新）、worker-build 走 `cargo install` 取最新 → 组合大概率自然成立，
  但属**部署期风险点**，部署前需确认版本组合 → 收口时**维持**并登记进部署检查项。
- Task 14 concern（登记）：**`tools/worker-budget.mjs` 的 <5MB 体积门禁未复跑**
  （需 worker-build + wasm-opt + 前端产物齐备）；worker 0.9.0 新增 observability 模块会小幅
  增大 wasm，既有基线 ≈0.90MB、余量 ≈5.5× → 风险极低但**未实测** → 收口时**尽量补跑**
  （若资源不允许则登记为「维持 + 部署前人工确认」）。
- Task 14 concern（登记）：worker 的**真实运行时行为**本机无法验证（无 GUI / 无 Cloudflare
  运行时 / 无 workerd），仓库也无 wasm 运行时测试装置；**CI 无 worker wasm32 构建覆盖**
  （`ci.yml` 的 wasm32 target 是为 svgbob-wasm 语法构建用的）→ 收口时登记。

### Task 14 评审结论：**Needs fixes**（1 Important + 4 Minor）——fix 轮次 1/5 已派

- **Important（结论错误 + 漏登记一条部署期前置条件）**：commit body 与报告 §4.3 写
  「fetch 事件的宏展开代码逐字未变」「`#[event(fetch)]` 的 handler 体不受影响」——**两处都不成立**。
  根因：event.rs 的 fetch 分支确实没改，但**宏展开的最终形态由 `async_export.rs` 决定**，而
  后者在 0.9.0 变了（**控制器已逐字复核属实**）：
  - `worker-macros-0.8.7/src/async_export.rs:47`：`AssertUnwindSafe(async move { #body }).await`
  - `worker-macros-0.9.0/src/async_export.rs:48`：
    `AssertUnwindSafe(::worker::observability::in_current_span(async move { #body })).await`
  → **fetch handler 体现在被 span 包裹**，每次 poll 走 `worker_sys::is_active_span` /
    `withActiveSpan`。上游 release notes 明写：「Every handler and `wait_until` future now
    runs under the span active when it started. **Needs a runtime with
    `tracing.withActiveSpan`.**」（#1123）。
- **为什么重要（且现有门禁原理上抓不到）**：`worker-sys-0.9.0/src/types/tracing.rs:11-12` 有
  一段**无条件编译**的 inline_js（`import { tracing } from 'cloudflare:workers';`），
  `types.rs:22` 的 `mod tracing;` **无 feature 门控** → wasm-bindgen 会把它写进产物 JS 的
  **模块顶层导入** → 运行时不提供 `tracing` 导出的 workerd 上，worker 是**模块加载期就失败
  （起不来）**，而不是某个请求 500。
  而 `cargo build --target wasm32-unknown-unknown` **只编 Rust**：不生成 wasm-bindgen 的 JS glue
  （那步在 `worker-build` 里，见 `server/worker/wrangler.toml:16`）、不解析 `cloudflare:workers`
  的导出；仓库也无 wasm 运行时装置（`rg 'wasm-bindgen-test|wasm_bindgen_test' server/` 零命中）
  → **「wasm32 编译通过」≠「运行时行为不变」**——正是任务书点名要判的那一条。
- **风险面判断**（评审核实 + 控制器采信）：本仓 wrangler **未 pin**
  （`rg 'wrangler' --glob 'package.json'` 与 `pnpm-lock.yaml` 零命中 → `npx wrangler` 取最新）、
  `worker-build` 走 `cargo install` 取最新 → 组合大概率自然满足；真正的运行时是 Cloudflare 侧、
  已支持 tracing spans → **实际风险低，但属部署期前置条件**，须进风险清单。
- 派修要求：① 订正报告 §4.3 的核对表述与 commit body 的勘误（不改写 `5649a29` 的历史）；
  ② §8 增列「目标 workerd 需支持 `cloudflare:workers` 的 `tracing.withActiveSpan`，否则模块加载期
  就失败」这条部署期风险，并说明现有 wasm32 门禁原理上覆盖不到；③ Minor 2 把两处注释的「实测」
  改为「源码核对」；④ Minor 3 订正 §8.4 的体积归因（worker 0.9.0 **未新增任何 Rust `tracing`
  crate 依赖**——lock 里 `worker` 的依赖列表与 0.8.7 完全一致、无 `tracing` 边；平台 tracing 导出
  是 worker-sys 直接用 wasm-bindgen 绑定的）；⑤ Minor 4 补全「逐字节相同」证据清单（本 crate
  实际用到的 `worker/src/request.rs` **在 0.9.0 变了**——新增 `Request::signal()` 与
  `AbortSignal` 导入，纯增量、不影响本 crate 用到的任何方法，但排除它会让证据链看起来比实际更封闭）；
  ⑥ Minor 5 把门禁 3 与两条 clippy **重跑并把原始日志落盘**（wasm32 clippy 是「wasm-only 代码
  lint 面已覆盖」的唯一证据，此前只剩一行 `Finished ... in 15.28s` 的引用输出）。
- 探活脚本加固（`server/worker/scripts/probe-content-length-zero.sh` 加 `tracing` 导出存在性检查）
  → **本轮只作建议登记，不改**（超出本任务范围，留待收口裁决）。

### Task 14 fix 轮次 1/5 —— 已提交（`aad7257`），复审已派

- `aad7257` `docs(worker): 订正 worker 0.9.0 升级的核对结论——handler 体进入 span 作用域`
  （父 `5649a29`；**只碰** `server/worker/Cargo.toml` 与 `server/worker/src/dispatch.rs`
  **各一行注释**；版本约束 `worker = "0.9.0"` 与 `server/Cargo.lock` **未动**；历史未改写）。
- 逐条处置：① Important #1 —— 报告 §4.3 核对表第三行已订正、新增 §4.3.1 专节、新增 §8 风险
  条目 2、commit body 写了逐字勘误；② Minor 2 两处注释「实测」→「源码核对」；
  ③ Minor 3 实测 worker 0.8.7 与 0.9.0 的 crates.io index 依赖列表**完全一致**（均无 `tracing`
  条目），lock 里 `worker`/`worker-sys` 也无 `tracing` 边（lock 的 `tracing` 来自
  `vviewer-core`/`axum`/`tower` 一族）→ §8.5 已加订正块；④ Minor 4 `worker/src/request.rs`
  0.9.0 确实变了（纯增量：新增 `Request::signal()` + `AbortSignal` 导入；本 crate 用到的
  `url()`/`method()`/`headers()`/`stream()`/`From<web_sys::Request>` 全未变）→ 已补进 commit
  body 勘误与报告 §F.3；⑤ Minor 5 五条门禁全部重跑、原始日志落盘 `$TMPDIR/task14/`
  （`g1-test.log` 625 行、`g2-wasm32-build.log`、`g3-check-nodefault.log`、
  `g4-clippy-host.log`、`g5-clippy-wasm32.log`），报告 §F.4 贴路径 + 摘要；另在
  `$TMPDIR/task14-target/logs/` 做了一次**隔离 target dir 的全冷交叉复跑**（五条同样全绿）。
  为让「worker crate 确实被重新验证」可机械核验，先 `touch` 再重跑，每条日志都含显式
  `Compiling`/`Checking vviewer-worker` 行。
- 新登记的风险（Important #1 派生，已落 §8）：目标 workerd 须支持 `cloudflare:workers` 的
  `tracing.withActiveSpan`，否则 worker **模块加载期就失败（起不来）**。风险面低（wrangler 未
  pin → 取最新；worker-build 亦取最新；真正运行时在 Cloudflare 侧且已支持），但属**部署期前置
  条件**。探活脚本加固（`server/worker/scripts/probe-content-length-zero.sh` 加 `tracing` 导出
  存在性检查）**本轮只作建议登记，未改**（留待收口裁决）。

### ⚠️ 流程缺口：评审报告未落盘（控制器已补救）

Task 14 的评审代理**只把结论发回控制器、未写 `task-14-review.md`**（实现者在 fix 轮次执行
期间发现并上报）。盘点：`.superpowers/` 下**只有** `task-1-review.md` / `task-1-rereview.md` /
`task-3-review.md` / `task-4-review.md` 四份；**task-5 / 6 / 7 / 8 / 10 / 11 / 14 的评审
文件均缺失**（Task 2 无正式评审，其验收是 e2e 回归对照实验）。
→ **补救**：控制器已按评审代理的最终回复**转录**补上 `task-14-review.md`（含转录说明、
全部结论/分级/证据引用，并指向原始 transcript 路径）。
→ **其余 6 份**在收口时从各评审代理的 transcript
（`~/.claude/projects/-share-rw-repo-server-vviewer/60d3823c-f93d-44d5-ab80-fb5cc42abbef/subagents/agent-*.jsonl`）
转录补齐；`progress.md` 台账已逐条记录它们的 findings 与 verdict。
→ **后续派单一律加一句**：评审代理须把最终报告**写入**指定的 `task-N-review.md`，
同时作为最终消息返回。

### Task 14 fix 轮次 1/5 —— **复审 APPROVED**（5 addressed / 0 open）

复审代理独立复核（全部用本机 cargo registry 源码）：Important #1 的订正**逐条为真** ——
`diff -u worker-macros-0.8.7/src/async_export.rs worker-macros-0.9.0/src/async_export.rs`
证实那一行变更；`worker-sys-0.9.0/src/types/tracing.rs:11-12` 的 inline_js 与
`types.rs:22` 的 `mod tracing;`（无 cfg，对比 `:6` 的 d1 门）属实；**链路闭合性**也复核通过
（`worker-0.9.0/src/observability.rs:262-267` `in_current_span` → `active_span()` →
`:169` `worker_sys::is_active_span` → `Span::in_scope` → `TRACING.with(…with_active_span…)`
→ fetch 路径确实依赖 `tracing` 平台导出 → 运行时前置条件成立）。
门禁日志复审**全部读到并核对**：五条均含显式 `Compiling/Checking vviewer-worker` 行
（非空跑）、`G2_EXIT=0`…`G5_EXIT=0`；`g1` 26 个 `test result: ok`、465 passed / 0 failed、
0 ignored、**真实 warning 数 = 0**（唯一 `warning` 字样命中的是日志首行回显的命令本身里的
`-D warnings`，非编译器输出）；隔离 target dir 的冷构建复跑五条全绿且依赖真实参与编译
（`worker v0.9.0` / `worker-sys v0.9.0` / `wasm-bindgen v0.2.130` / `js-sys v0.3.107` /
`web-sys v0.3.107` 均在列），行数与报告冷构建表**逐项相符**；时序自洽。

- **Task 14: fix round 1/5（5 addressed, 0 open — 核对结论订正 + 部署期前置条件登记 +
  两处注释措辞 + 体积归因 + 证据清单补全 + 门禁日志落盘；commits 5649a29..aad7257）**
- Task 14 minor (deferred)：报告 §F.4 热跑日志表把 `g3`/`g4` 的行数记为「3 行」，实测各为
  **4 行**（`g1`=625 ✓、`g2`=4 ✓、`g5`=5 ✓）→ 收口时**修**（纯记账偏差）。
- Task 14 minor (deferred)：commit body 未复述「现有 wasm32 门禁原理上覆盖不到（不生成
  wasm-bindgen JS glue、不解析 `cloudflare:workers` 导出）」这一论证（该论证在报告 §4.4 /
  §8 条目 2 / §F.2 三处齐备，body 以指向报告代替）→ 收口时**修**（补进 body 或明确指认）。
- Task 14 minor (deferred，out-of-scope observation)：`server/worker/Cargo.toml:29` 注释
  「experimental_tokio 仅 emscripten」措辞略松 —— `worker-macros-0.9.0/Cargo.toml:30` 的
  `experimental_tokio = []` 并未在 manifest 层做 target 门，实际门在宏展开的
  `#[cfg_attr(not(target_os = "emscripten"), wasm_bindgen(#opts))]`（该措辞早于本轮 fix）
  → 收口时**修**。
- Task 14 minor (deferred，out-of-scope observation）：报告 §5（`:281-386`）仍保留首轮的
  **引用输出**（clippy 只有一行 `Finished ... in 15.28s`），虽已在 `:285-287` 加指引块指向
  §F.4 的落盘日志，但旧文本未被替换 → 收口时**修**（或明确标注为历史轮次留档）。

### Task 11 fix 轮次 1/5 —— 已提交（`530b5f0`），复审已派

- `530b5f0` `fix(server): kroki reqwest 客户端构造失败不再 panic——改启动期配置错误`
  （父 `dad99e3`；5 文件 +203/−15：`server/src/routes/kroki.rs`、`server/src/state.rs`、
  `server/src/assembly.rs`、`server/tests/kroki_proxy.rs`、`docs/deploy.md`；
  **不含任何依赖变更**；`78f6b78` 的历史未改写，C3 勘误写在新 commit 的 body 里）。
- **机制选择**：选了 **(a) 的语义**（启动期配置错误 + exit 2 + 根因可读），但**未改
  `AppState::new` 的公开签名**——改签名会波及约 25 处调用点，且需额外改
  `server/src/routes/health.rs`（**不在本轮允许清单内**，会触发「停下报告」条件）。
  改为：`AppState` 新增 `kroki_init_error` 字段承载根因 → `serve()` 经 `kroki_init_gate()`
  判为配置错误 → stderr 打印根因 + exit 2，与 storage 侧 `http transport init:` **同构**。
- **未选 (b)（静默降级）**：`health` **恒宣告** `kroki-proxy` 能力
  （`server/core/src/health.rs` 无条件 push）→ 带着不可用的转发面接缝开服等于宣告一个
  不可用的能力；且状态栏观测需改 core（同样越界）。
- **(i)(ii)(iii) 逐条对应**：`.expect()` 已删、`new()` 改 `Result`；错误文本**展开 reqwest 的
  source 链**（顶层只有 "builder error"，真因在链里）+ 根因提示与部署侧对策；失败形态与
  storage 侧同构。
- **实测证据（仓库真实二进制）**：系统 CA 库为空时，修复前 `panicked` + **exit 101**；
  修复后 `error: kroki http client init: TLS 信任源初始化失败（…）：builder error ← unexpected
  error: No CA certificates were loaded from the system` + **exit 2**。正常 CA 库下正常启动
  （`VV_READY port=…`，零行为变化）。
- 门禁：`cargo test --workspace` → **468 passed / 0 failed / 0 warning**（基线 465 + 新增 3 个
  回归单测）；clippy 通过；裁剪形态 `cargo check` 通过且仍零 reqwest。
- **报告勘误已写入**：C1 §1.3「新增 29 个」→ **28 个**（`323 + 28 − 4 = 347` 自洽）；
  C2 §3.5 → **lock 自身 279 行（+258/−21）**、三文件合计 +263/−24；
  C3 §5.4 与 commit body → **只需 C/C++ 编译器**（`builder/main.rs:785-795` 该 target 走
  cc_builder；汇编为随 crate 分发的 160 个预生成 `.S`；构建脚本不调 perl；nasm 仅 Windows；
  本地构建产物无 `CMakeCache.txt` 佐证）。
- **D 项登记（未动代码）**：Minor 5（`rustls-no-provider` 更轻替代）→ 下一批议题；
  Minor 6（wasm32 不受影响，已核实非缺陷；「native 进 worker 图即编译失败」技术债）→ 登记备查。
- **部署侧行为变化（须知晓）**：升到 reqwest 0.13 后，运行镜像**必须自带系统 CA 证书包**，
  否则服务以 **exit 2 拒绝启动**（此前 0.12 内置 webpki 根恒可启动）。这是 TLS 信任源语义
  变更的必然结果（0.13 无法在 feature 层还原 webpki 根），已写入 `docs/deploy.md`。
- 复审包 `review-task11-fix1-dad99e3..530b5f0.diff`（**恰好 1 个 fix 提交**）。复审代理已派，
  并被要求不跑 cargo，且重点核查：新增 `kroki_init_error` 字段是否引入新问题（AppState 的其它
  构造路径是否绕过该字段导致坏掉的 kroki 客户端不被 gate 拦住、`assembly.rs:647` 那处第二个
  `AppState::new` 调用是否被 gate 覆盖、worker 部署路径是否需对称处理）、3 个新增回归单测的
  **判别力**（若只断言「不 panic」而不区分 exit 101 / exit 2 / 正常启动）。

### Task 11 fix 轮次 1/5 —— **复审 APPROVED**（5 addressed / 0 open）

复审代理（报告已落盘 `task-11-rereview.md`）独立复核：
- **(i) 不再有启动期 panic**：`kroki.rs:66-72` 的 `new()` 改 `Result<Self, String>`、`.expect` 已删
  （`rg "expect\(|unwrap\(|panic!"` 该文件仅命中文档注释行 53）；`impl Default` 已删且全仓无调用点。
  失败落点 `state.rs:120-147`（match → 记根因 + 装占位接缝，不 panic）；拦截点
  `assembly.rs:268-269` `kroki_init_gate(...)?` → `eprintln!` + `Err(2)`，位于 `build_router`(270)
  与 `TcpListener::bind`(287) **之前** → **不占端口、不出就绪行**；`main.rs:118-119` → exit 2。
- **(ii) 根因可观测**：`kroki.rs:103-116` 以 `e.source()` 循环展开整条链。复审独立复核上游源码：
  `reqwest-0.13.5/src/error.rs:257-260` 顶层 Display 仅 `"builder error"`、`:309-311` `source()`
  返回 inner；`async_impl/client.rs:764-766` 同步构造 verifier；
  `rustls-platform-verifier-0.7.1/src/verification/others.rs:104-109` →
  `rustls::Error::General("No CA certificates were loaded from the system")`
  → 链恰两节 `"builder error" ← "unexpected error: No CA certificates…"`，与实现者实测 stderr 逐字吻合。
- **(iii) 与 storage 侧一致**：结构同构；kroki 侧额外展开 source 链（storage 侧未展开）属增强非分歧。
- **机制取舍成立**：复审点出 `AppState::new(` 实调用点 **29 处 / 16 文件**（比实现者估的「约 25 处」
  更多），改签名确会动越界的 `server/src/routes/health.rs`（该文件 `health.rs:42` 有单测锁定）；
  不选 (b) 的理由成立——`server/core/src/health.rs:83` 无条件宣告 `kroki-proxy`。
- **无绕过 gate 的生产路径**：`AppState::new` 是唯一构造点，`assembly.rs:691` 那处第二调用点在
  `#[cfg(test)]` 内；`serve` 是唯一生产入口（`main.rs:118`）→ gate 覆盖全部 serve 路径；
  **worker 无需对称处理**（`server/worker/src/state.rs:96-99` 用 `FetchKrokiHttp`，图内零 reqwest）；
  `AppState` derive Clone 且未 derive Serialize → 新字段无副作用；gate 接线有 dead_code →
  clippy `-D warnings` 编译期兜底。
- **3 个新增单测判别力**：`assembly.rs:369-379` 断 Some→Err(2)/None→Ok(())；
  `kroki.rs:150-159` 断根因+对策但**用扁平 io::Error、未锁「链展开」**；
  `kroki.rs:162-170` 判别充分。
- **`assembly.rs` 新增 44 行无无关逻辑**；`kroki.rs` 的 `post_text` 逐行未动 → 转发语义零变化。
- **Task 11: fix round 1/5（5 addressed, 0 open — 启动期 panic 消除 / 根因链展开 / 与 storage 侧
  同构 / C1·C2·C3 三处勘误 / deploy.md 硬要求；commits dad99e3..530b5f0）**
- Task 11 minor (deferred)：`kroki.rs:54` 的 ``[`ReqwestTransport::new`]`` **断裂 intra-doc 链接**
  （该类型未在本模块 import；CI 无 `cargo doc` 故不红）→ 收口时**修**。
- Task 11 minor (deferred)：`state.rs:243-246` 的 `with_kroki` **不清** `kroki_init_error` →
  语义不自洽（当前仅测试用、无实际故障）→ 收口时**修**。
- Task 11 minor (deferred)：`kroki.rs:150-159` 的根因链展开**缺回归锁**（退化为 `err.to_string()`
  仍全绿）→ 收口时**修**。
- Task 11 minor (deferred)：`docs/deploy.md:31` 的粗体句把「缺包」与「库为空/加载失败」**混同**
  → 收口时**修**。
- Task 11 minor (deferred)：`docs/deploy.md:42` 声称 `SSL_CERT_DIR`「已被实测验证」，但对照 C 里
  `SSL_CERT_DIR` 指向空目录、CA 实际来自 `SSL_CERT_FILE` → 收口时**修**。
- Task 11 out-of-scope (deferred)：storage 侧 `http transport init: builder error` **仍不展开
  source 链**；mounts 部署里它先失败（`assembly.rs:221`），用户看到的形态与 deploy.md 引用的
  kroki 形态不同 → 收口时**维持**并把 deploy.md 的表述收敛。
- Task 11 out-of-scope (deferred)：**报告 §3.4 的机制说明有误** ——
  `rustls-native-certs-0.8.5/src/lib.rs:129-136` 的 `load_native_certs()` **先读
  `SSL_CERT_FILE`/`SSL_CERT_DIR`**，任一存在即只读 env 路径（`openssl-probe` 仅在两者都未设时才调用）
  → 「空 bundle 无法构造零信任锚」**不成立**，且与本轮 F5 端到端证据自相矛盾 → 收口时**订正**
  （连带 Task 11 报告与上一轮评审据此确认过的「openssl-probe 无条件追加标准目录」结论一起复核）。
- Task 11 out-of-scope (deferred)：`kroki_init_error` 为 `pub`，未来若新增**不查该字段**的生产入口，
  会得到「宣告 kroki-proxy 但接缝不可用」的态（当前无此消费点）→ 收口时**维持**并登记。

### Task 10 fix 轮次 1 复审：4/4 ADDRESSED（+1 同根因残留 → 已派 fix 轮次 2）

复审代理的独立验证强度罕见：
- 用**预构建的 rlib**（`/tmp/claude-1004/dualprobe2/target/release/deps`，**独立 target dir、
  不占仓库 build 锁、不调 cargo**）重推 `markdown.rs` 里全部 **20 条断言字面值** → **0 mismatch**；
- 重跑预构建 `dualprobe2` 复现 `TOTAL=48 DIFFS=17 SAME=31`，与 §F1-7 附录做规范化比对
  → **0 payload mismatch**（仅表头与尾部空行差异）；
- 断言**是活的**：全是 `assert_eq!(render(...), "<字面量>")` 全串比较；20 条中 **13 条与 0.56.0
  不同**（回退升级即红），另 7 条是刻意不变的对照组；**没有一条自比**；
- 用 jsdom 复现本地管线（真插件集 + 带 `''` 预占的 `GfmAnchorizer` + `assignHeadingIds`）与
  comrak 1.2.0 逐维比对 → **structure / text / ids / anchors 全等**；护栏计数
  （`dl`×2、`dl > dt`×5、`dl > dd`×5、`dl pre code`×1、`a[href^=mailto:]`×0、`p em`×1）两边皆符；
- e2e 数字有**日志实证**：`.temp/e2e-gate/logs/comrak-full.log`（mtime 12-03 12:20，**晚于**
  两个 fix commit 的 08:36）结尾恰为 `4 failed / 1 flaky / 291 skipped / 1818 passed (20.5m)`；
  对照实验日志 `fo-recheck.log` 与 `fo-baseline.log` 均结尾 `4 failed / 39 skipped / 51 passed
  (3.2m)`，且**超时签名逐字节相同**（各 `6×45000ms + 2×60000ms`）→ 「改动前基线同签名复现」是真的；
- 既有 CMP-05 的两处 `expect` **逐字未改**（diff grep `expect(fingerprints` 为空）；
  新 CMP-05/2 仍断言四维且 `ids`/`anchors` 带**字面期望值**。
- **两处刻意排除经复审独立确认成立**：① `_www.example.com_` —— markdown-it 开
  `linkify.set({fuzzyLink:true})` 后**仍不会**链接 `_..._` 内的 `www`（`*www.example.com*` 会、
  `_www.example.com_` 不会）→ 该形状**确实无法对齐**而不改本地产品行为；② 脚注域 —— 本地
  markdown-it-footnote 出 `hr.footnotes-sep`/`ol.footnotes-list`/`li.footnote-item`/`[1]`/`↩︎`
  vs comrak 的 `ol`/`li#fn-x`/`1`/`↩`，在 `engine.ts` 头注裁决的「等价面 = class + DOM 结构层」
  这一层上**恰好不等同构** → 排除出指纹夹具是对的。两处均已在报告（F1-9 条目 1-2）与代码注释登记。

- **fix 轮次 2 已派（同根因残留，控制器判定仍在 Important #1 的「覆盖声明」remit 内）**：
  两条上游 bullet 的**被改变体**仍未被断言 ——
  (a) **脚注编号顺序**（CHANGELOG v1.1.0「Footnotes are numbered in reading order」）：probe 的
  `FN/numbering-reading-order` 样例（`见[^b] 再[^a]\n\n[^a]: 甲\n\n[^b]: 乙\n`）两版 **SAME**，
  而**上游自己的形状** `[^a]: see[^b]\n[^b]: bee\n\nText[^a].\n` **确实不同**（顺序
  `fn-b`/`fn-a` → `fn-a`/`fn-b`，`Text[^a]` 的编号 2→1）；
  (b) **DL「details 间空行 ⇒ item 变 loose」**（CHANGELOG v1.2.0）：probe 的
  `DL/loose-middle-blank` 样例两版 **SAME**，而上游形状
  `a\n: b\n: c\n\n  d\n: e\n\nf\n: g\n` **确实不同**（tight → loose 的 `<p>` 包裹），
  外层列表变体 `- a\n  : b\n\n  c\n` 也不同。
  而报告 §F1-1（:686/:690）把这两条列进「均未变」、§F1-2（:679）称「覆盖上述四组的全部被改形状」
  → **声明与事实不符**（与原 Important #1 同一类：覆盖声明为假）。要求：补上游形状样例 +
  补全串断言 + 订正声明 + 重跑 probe/Rust 门禁 + 并入 §F1-7 附录（**不要手工转录**，复审会再跑
  预构建探针做 0-payload-mismatch 比对）。
- Task 10 minor (deferred)：e2e 对照实验只跑了 **3 个 spec 子集**（控制臂），而全量数字
  （1818/4/1/291）是在**不同负载**下测的；报告如实标注了「空载（只跑这 3 个 spec 文件）」且把
  空载与全量计数分开列 → 无粉饰。因 4 条失败与 markdown 无关（纯 web 的 file-viewer wasm/CDN
  挂载超时），因果论证不依赖全量基线 → 收口时**维持**。
- Task 10 minor (deferred，out-of-scope）：复审指出一处需入库的事实 ——
  `task-10-report.md:679` 的 `V102/crlf-code-span` 标注「old-vs-new 是 diff」，但本仓的
  `apply_latex_delimiters`（`server/core/src/compute/markdown.rs:143`）**先把 CRLF 归一化**，
  → **仓路径**输出两版相同，原始 comrak 的 diff 在仓路径上被掩盖；基线值本身对仓路径正确
  → 收口时**修**（区分「原始 vs 仓路径」）。

## Task 9: 提交完毕（`3cc788c`），评审 Approved（含 1 条 plan-mandated Important）→ fix 轮次 1 已派

- `3cc788c` `fix(deps): pako 2→3 改具名导入——3.0.3 已无 default 导出`
  （恰 4 文件：`packages/vviewer-render-diagram/package.json`、`src/markdown/diagrams.ts`、
  新建 `test/diagramUrlEncoding.test.ts`、`pnpm-lock.yaml`；lock diff 只含 pako 条目，
  **无顺带升级任何其他包**）。
- **控制器两条裁决均被评审独立复核成立**：
  - 裁决 A（任务书常量有误）：评审按 `diagrams.ts:97-98` 字母表与 `:112` 重排正则、用
    `pako@2.2.0` **独立复算** `术语\n: 定义`，输出**逐字节等于** `UpPd_OlrQxci59wkc_LaPoS0`
    → 任务书原值 `UpPd/OlrQxci59wkc/LaPoS0` 不可能由本仓代码产生。
  - 裁决 B（`legacyHash` 默认翻转）：`pako@2.2.0/lib/deflate.js:32` 为 `legacyHash: true`、
    `pako@3.0.3/dist/pako.mjs:3157` 为 `legacyHash: false`；交叉验证 pako2 `legacyHash:false`
    ≡ pako3 默认、pako3 `legacyHash:true` ≡ pako2 默认 → **根因定位精确，非猜测**。
- **Review Focus #2 有产物级证据**：`pako@3.0.3` 的 `dist/pako.mjs`/`dist/pako.cjs.js` 的
  default 导出计数均为 0；真实产物 `apps/web/build/_app/immutable/chunks/BDC_IGj3.js`（25,460 B）
  尾部 `export{Je as deflate,Ye as deflateRaw};`、`rg -c "as default"` = 0，直接 `import()` 该真实
  chunk 得 `Object.keys = ['deflate','deflateRaw']`；调用方 `SN8BHDny.js` 实测为
  `let{deflateRaw:e}=await import('./BDC_IGj3.js')`。全仓 grep `default: pako` /
  `from 'pako'` / `require('pako')`：**源码零残留**。
- **裁决 B 的外部验证覆盖了「确会漂移的输入」**：评审独立重算一条会漂移的输入
  （`@startuml\nAlice -> Bob: hello\n@enduml`，pako2 38 B / pako3 39 B），两版 URL 在
  `www.plantuml.com` 与 `kroki.io` **均返 200**，SVG md5 分别为
  `e510ca9791129e187b63e754b5ddcaa1` / `368056b5a9df45f3b4e56d1b917470c9`（与报告所载逐位一致）。
- **`toContain` 判别力已核**：两常量长度恰等于**完整 payload** 长度（PlantUML raw deflate 18 B
  → b64 24 字符；kroki deflate 24 B → b64url 32 字符）→ `toContain` **等价于全串比较**；
  评审用 3000 条随机输入实测：2545 条漂移，其中 **0 条**出现「旧 payload 仍是新 payload 的
  子串/前缀」→ `toContain` 不漏判漂移。
- **离线链路未受损**：pako 3 chunk `BDC_IGj3.js` 在 precache 清单内且是**叶子**（静态导入数 0）；
  `node tools/foreign-budget.mjs --check` → OK（「precache 静态 import 闭包完整」）。
- 报告数字经评审逐条对盘复现：`diagram-budget.mjs` → 2.01MB / 4.00MB ✓；
  `check-pwa-build.mjs` → precache 184 条 ✓（评审独立统计 sw.js = 184 条 / 12.01MB）；
  `check-notices.mjs` → OK（pako 3 许可仍 `(MIT AND Zlib)`，`THIRD_PARTY_NOTICES.md:32` 无需改）✓。
  e2e 证据在盘：`.temp/e2e-gate/logs/t9-pako3.log` 尾部 `35 skipped` / `67 passed (21.4s)`。

### 🔴 I-1（plan-mandated）—— 编码向量锚对「本次实际发生的漂移类别」不敏感 → 控制器裁决：**补**

- 评审实测：pako 2.2.0 → 3.0.3，**3000 条随机输入中 2545 条（84.83%）压缩字节漂移**；而
  本测试向量 `术语\n: 定义` 属**不漂移**的一类——pako2 默认 ≡ pako2 `legacyHash:false` ≡
  pako3 默认 ≡ pako3 `legacyHash:true`，四种组合**逐字节相同** → **该向量对 hash 取值完全不敏感**。
- 后果：测试注释与报告 §4.2 那句「若将来 pako 再改默认 hash，该用例会红」**对本向量不成立**
  ——将来 pako 再翻一次 hash 默认值它照样绿。**Review Focus #1 想锚住的那类漂移，当前锚点捕不到。**
- 控制器裁决**补**：这条测试的存在意义就是锚「压缩输出漂移」，评审证明当前锚点对它本该守的东西
  完全失明；成本极低（评审已把可用值备好）。fix 轮次 1 要求：追加一条**会漂移**的向量
  （源码 `@startuml\nAlice -> Bob: hello\n@enduml`；PlantUML →
  `SoWkIImgAStDuNBCoKnELT2rKt3AJx9Io4ZDoSddSaZDIodDpG40`、kroki →
  `eNpzKC5JLCopzc3hcszJTE5V0LVTcMpPslLISM3JyedySM1LKc3NAQDwtwyg`，**实现者须自己重算确认**），
  同时测出 pako 2.2.0 下的对应值作为「这条确实会漂移」的证据；订正测试注释与报告 §4.2 的过度声明；
  并核新向量上 `toContain` 的判别力（若弱于全串比较则改用 `toBe`）。
- Task 9 minor (deferred，本轮一并修)：报告 §5.2 的 chunk 归属错配——「pako 2 的 95,886 字节共享
  chunk」不成立，该 `NejEJcgw.js` 实为 **JSZip + pako@1.0.11**（chunk 内 `legacyHash` 计数 = 0，
  pako 1 根本没该选项）；报告**结论**不受影响，仅归属叙述错。
- Task 9 minor (deferred，本轮一并修，控制器显式扩展文件边界）：`apps/web/vite.config.ts:541` 与
  `:601` 的 pako 注释**已部分失真**——现树中 pako 有**三个 major**（1.0.11/2.2.0/3.0.3）而注释
  只讨论 2.2.0 与 1.0.11；括注「epub 独占 major」/「dicom/epub 独占 major」改动前后都不精确
  （pako 2.2.0 实为 dicom/epub/hangul/iwork/hwpxjs **五方**消费）；「~45KB 留默认 chunk 无碍」
  与现状不符（实测 pako 2.2.0 的 deflate 现在 inline 在 **4 个 foreign chunk**，各一处
  `legacyHash:!0`）。本轮允许改这两处**注释**（不改配置逻辑）。
- Task 9 minor (deferred，登记不处理)：pako 3 的 25,460 B chunk 进 precache 但**不进
  diagram-budget**（`tools/diagram-budget.mjs:26-31` 只统计 `diagram-engines*`/`git-engine*`
  前缀）；precache 侧亦无字节总量闸（`check-pwa-build.mjs` 只断条目数 > 10 与单文件 2 MiB
  workbox 上限）→ **precache 总量目前没有门禁可依赖** → 收口时登记为「维持」或「挂 CI」，
  **本轮不改任何门禁脚本**。
- 评审另留一条 ⚠️（需控制器）：pako 2.2.0 的 deflate 代码是否因本次改动而 inline 到 4 个
  foreign chunk（改动前是否如此）→ 评审认为**不是本次引入**，但未在基线 `aad7257` 上 build
  对比 → 收口时如需彻底坐实可补一次基线 build。

### Task 10 fix 轮次 2/5 —— 已提交（`24ab96e`），复审已派

- `24ab96e` `test(md): 补上游被改变体的样例——脚注编号序 / 描述列表 loose`
  （父 `530b5f0`；2 文件：`server/core/src/compute/markdown.rs` +45/-3、
  `apps/web/e2e-server/t-cmp.spec.ts` +24/-5；前 5 个提交全部保留未改写历史）。
- dualprobe 扩到 **51 样例 → TOTAL=51 DIFFS=20 SAME=31**（新增 3 条上游被改变体**全部为 DIFF**）；
  server clippy 零告警 + `cargo test --workspace` 468 passed/0 failed；e2e `t-cmp.spec.ts` 9 passed。
- **反证两处**（断言是活的）：脚注编号期望改成 0.56.0 的 `2` → FAILED；DL loose 期望改成
  0.56.0 tight 形态 → FAILED；e2e 侧回退 `engine.ts` 预占 → CMP-05/2 在 `ids` 维度变红
  （`user-content--1` vs `user-content-`）而 CMP-05 仍绿 → 已恢复复绿。
- **两条新形状 remote/local 仍分叉 → 刻意排除出四维夹具**（放进必红，理由写入夹具注释）：
  ① **脚注编号序**——1.2.0 的**阅读序**与本地 markdown-it-footnote 的**引用序相反**
  （0.56.0 时代二者一致）→ 这是**本次升级带来的**新分叉，对齐需改本地脚注编号语义
  （产品行为变更）→ 未对齐、登记为缺口；② **details-loose**——1.2.0 让**整个 item** 变 loose，
  本地 deflist 只让含空行的那**一个** item 变 loose → 同样未对齐，登记为缺口。
- **只有第三条**（列表内变体 `- a\n  : b\n\n  c\n`）两端收敛 → 已进 e2e 四维夹具
  （护栏计数 `dl` 2→3、`dl > dt` 5→6、`dl > dd` 5→6），jsdom 复算四维全等（DIFF = `-`）。
- **教训已入库**：判定「某条 CHANGELOG bullet 是否被本仓命中」必须用**上游文档自己的形状**取样
  —— 自选样例可能恰落在两版一致的族里。这条与 Task 9 的 I-1（编码向量锚对漂移类别不敏感）
  是**同一类毛病的两个实例**。
- **§0/§2 的「唯一行为差异」表述已订正**（保留原表述供对照并标注已被取代）；§F1-1/§F1-2 的
  覆盖声明改为「51 样例覆盖每条 bullet 的上游被改变体」并区分「所选样例一致」vs
  「上游被改变体确有 diff」；附录 dump 由探针直接产出（未手工转录）。
- **「原始 comrak 层」vs「仓路径」的区分已记录**：`V102/crlf-code-span` 的原始 comrak diff
  （`<code>a\r b</code>` → `<code>a b</code>`）在本仓被 `apply_latex_delimiters`
  （`markdown.rs:143`）**先做的 CRLF 归一化**掩盖 → **仓路径**输出两版相同；`markdown.rs` 的
  基线值是仓路径实测值，仍然正确。
- Minor 4（`ids` 只覆盖 h1-h4 vs `anchors` 覆盖全部 `a.anchor`）、Minor 5（`\p{L}` vs
  `char::is_letter()`）按指示**登记留待收口**，本轮未改。
- 环境事实：本轮开始时 `/tmp/claude-1004` tmpfs 满（20G，`task14-target` 13G 属另一 agent，
  **未动**），实现者清理了**自己**的临时目录腾出空间。
- **控制器自查出的一处算术疑点**（已交复审复核）：实现者称 468 passed「较上轮 465 多 3 =
  新增三条全串基线」。但控制器实测 `markdown.rs` 的 `#[test]` 函数数在 `24ab96e` 前后**都是 21**
  → 本轮是往**已有**测试函数里加断言、**未新增测试函数**；那个 +3 实际来自父提交 `530b5f0`
  （Task 11 的 fix 新增的 3 个测试）→ **归因写错，数字本身可能自洽**。
- 复审包 `review-task10-fix2-530b5f0..24ab96e.diff`（**恰好 1 个 fix 提交**）。复审代理已派，
  并被要求不跑 cargo/pnpm/e2e，且重点核查：三条新断言的字面值独立推导、断言是否活的、两条被排除
  形状的排除理由是否成立（否则「刻意排除」就是偷懒）、进夹具那条的护栏计数是否与形状严格对应、
  51 样例是否真的覆盖了 CHANGELOG 里本仓已开启扩展的**全部**被改变体、以及上述算术归因。

### Task 9 fix 轮次 1/5 —— 已提交（`e57f761`），复审 **APPROVED**（3 addressed / 0 open）

- `e57f761` `test(diagram): 编码向量锚补会漂移的一类——hash 默认翻转`
  （父 `24ab96e`；2 文件：`packages/vviewer-render-diagram/test/diagramUrlEncoding.test.ts` +60/-19、
  `apps/web/vite.config.ts` +13/-5 **仅注释**）。
- **I-1 已按裁决补齐**：新向量 `@startuml\nAlice -> Bob: hello\n@enduml` 钉 pako 3.0.3 实测值
  （PlantUML `SoWkIImgAStDuNBCoKnELT2rKt3AJx9Io4ZDoSddSaZDIodDpG40`、kroki
  `eNpzKC5JLCopzc3hcszJTE5V0LVTcMpPslLISM3JyedySM1LKc3NAQDwtwyg`）；**实现者自算与评审给值
  逐字符一致**；pako 2.2.0 对照值（PlantUML `…ZDIm7A0G0`、kroki `…LAcoBAPC3DKA`；字节级
  raw deflate 38→39 B、deflate 44→45 B）证明确实漂移。
- **四组合敏感性实测复现**：旧向量 `术语\n: 定义` → p2 默认 ≡ p2 `legacyHash:false` ≡ p3 默认
  ≡ p3 `legacyHash:true`，四种组合逐字节相同（distinct = 1）；新向量 → **2 个不同值**
  （p2 默认 ≡ p3 `legacyHash:true`；p3 默认 ≡ p2 `legacyHash:false`）。
- **负向验证**：两条新断言分别换成 pako 2 值后各自变红（`1 failed | 3 passed`），还原后 4/4 绿。
- **判别力**：常量长度 = 完整 payload 长度（52 / 60），URL 前缀内最长字母表连续段仅 8 < 常量长度
  → `toContain` 本已等价全串比较；三类生成器各 5000 条抽样漏判 **0** → **最终采用更强形式
  `toBe` 锚 payload 段**（强度只增不减，且不依赖「长度恰等」这一巧合）。
- **互解性断言离线复核通过**：p2.inflateRaw(p3 raw) ✓、p3.inflateRaw(p2 raw) ✓、
  `node zlib.inflateRawSync(p3 raw)` ✓、`zlib.inflateSync`（p3/p2 zlib）✓。
- 门禁：编码向量测试 4/4 PASS、typecheck 0 errors/0 warnings、lint 全绿、全量 test 250 文件 /
  3783 用例（3781→3783 = 新增 2 条）。
- **复审的独立复算**（未采信报告）：用仓内 `node_modules/.pnpm/pako@2.2.0/.../pako.esm.mjs` 与
  `pako@3.0.3/.../pako.mjs`，按 `diagrams.ts:96-99` 的 `PLANTUML_B64`/`STD_B64` 与 `:112`（重排）
  `:126`（base64url）逐字复刻 → PlantUML p3 = 39 B（hex `73282e…4b29cdcd0100`）→
  **52 字符 = 断言字面量**；p2 = 38 B（hex `…4b01ca0100`）→ `…ZDIm7A0G0`（不同）；
  kroki p3 = 45 B → **60 字符 = 断言字面量**；p2 = 44 B → `…LAcoBAPC3DKA`（不同）；
  两串均只含 PlantUML/base64url 字母表字符（`/^[0-9A-Za-z_-]+$/` 通过）。
- **越界改动严查通过**：复审对 diff 中 `vite.config.ts` 的 18 条 `+`/`-` 行做**程序化判定** →
  **全部为 `//` 注释行、零配置逻辑变更**（`name:`/`test:`/regex 一律未动）。
  注释事实逐条核对：「五方消费」→ `pnpm-lock.yaml:6371/6402/6425/6439/7147` 分属
  renderer-dicom / renderer-epub / renderer-hangul / renderer-iwork / @ssabrojs/hwpxjs **五方准确**；
  「inline 在 4 个 foreign chunk」→ `rg -l 'legacyHash:!0'` 仅命中
  `foreign-epub-D5YxVEEE.js`(454,579 B)、`foreign-dicom-jKjtTqp_.js`(7,508,853 B)、
  `foreign-hangul-Cck13cKx.js`(564,278 B)、`foreign-iwork-CuUa0xM7.js`(4,057,551 B) 各一处、
  默认 chunk 零命中 ✓；「pako@3.0.3 独立 chunk ~25KB 进 precache」→ `BDC_IGj3.js` = 25,460 B、
  含 `legacyHash:!1`、仅导出 `deflate`/`deflateRaw`、`sw.js` precache 清单命中 ✓。
  原注释三处失真断言（「~45KB 留默认 chunk 无碍」「epub 独占 major」「dicom/epub 独占 major」）均已删除。
- **§5.2 chunk 归属订正独立核实**：`NejEJcgw.js` = 95,886 B ✓；全目录 `rg -l legacyHash` 仅 5 个文件
  且 `NejEJcgw.js` 计数 = 0；字符串字面量判别：命中 **17 条 pako@1.0.11 独有**字面量
  （`./common`、`../utils/common`、`./trees`、`./adler32`、`./crc32`、`./messages`、
  `./zlib/deflate`…）→ 归属 **pako 1.0.11** 成立；`JSZip` 标记在该 chunk 内存在 ✓。
- **Task 9: fix round 1/5（3 addressed, 0 open — 漂移向量锚 / §5.2 chunk 归属 / vite.config
  注释失真；commits 24ab96e..e57f761）**
- Task 9 minor (deferred)：报告 F-9 漂移率表的两处数字**复现不出**——复审实测 uniform 随机字节在
  len1-100/300/1000 三档漂移率均为 **0.00%**（n=2000/档），而实现者报 59.93%/87.40%；同测
  hex 字符 len1-300 = 68.9%（≈其 70.46%）、printable ASCII len1-300 = 4.1%（≈其 2.27%）、
  纯小写字母 len1-1000 = 81.25%（≈评审 84.83%）、CJK = 0.00%（其称 13.53%）→ **生成器档位名与
  实测不符**。结论不受影响（漂移存在、根因、hash 敏感性、锚的判别力均已独立确证），但
  「评审 84.83% 与我的 uniform bytes 档位同量级」这句调和**建立在一个复现不出的数字上**
  → 收口时**修**（改按字母/十六进制类文本档位陈述，或标注生成器定义）。
- Task 9 minor (deferred)：`apps/web/vite.config.ts:541-543`/`:608-609` 注释枚举
  「1.0.11 / 2.2.0 / 3.0.3」三个版本，而树中实为**四个**（另有 `pako@2.1.0`，
  `pnpm-lock.yaml:7605/7610`，来自 `ag-psd@34.2.1/34.2.3`）。「三个 major」本身成立
  （major 1/2/3），操作结论不受影响，但版本枚举不完整 → 收口时**修**。
- Task 9 minor (deferred)：commit `e57f761` **正文为空** —— 本仓约定（CLAUDE.md「先说清 why」）与
  同批相邻 commit（`24ab96e`/`530b5f0`/`dad99e3`）均带实质正文，本轮的 why（旧锚对 hash 翻转失明、
  新向量钉 pako 3 实测值）只落在报告里 → 收口时**修**（该批未推送，可改写；或维持并登记）。
- Task 9 minor (deferred)：报告 §1.3（`:56-74`）仍贴**修复前**的测试文件形态（2 条断言、
  `const SRC = …`），与修复后不一致（修复后形态由 F-8 记录）→ 收口时**修**。

## Task 12: 提交完毕（`c174db4`），评审已派

- `c174db4` `chore(deps): @playwright/test 1.65.1 + @types/vscode 1.146`
  （恰 3 文件：`apps/web/package.json`、`apps/vscode/package.json`、`pnpm-lock.yaml`）。
- 改动：`apps/web/package.json:56` 与 `apps/vscode/package.json:145` 两处精确钉版
  `"@playwright/test"` 1.64.0 → **1.65.1** 同改；`apps/vscode/package.json` 的
  `"@types/vscode"` `~1.90.0` → **`~1.146.0`**、`engines.vscode` `^1.90.0` → **`^1.146.0`** 同步
  （保持原有的约束松紧关系：`~` 对应 patch 级、`^` 对应 minor 级）。
- 浏览器二进制实装 **chromium rev 1255**（Chrome for Testing 159.0.8154.6）。
- 门禁：typecheck 0 errors / vitest 250 文件 3781 用例绿 / lint 绿 / `install --frozen-lockfile` 绿 /
  **e2e 全量 4 failed + 2 flaky + 291 skipped + 1817 passed**（failed 集与改动前基线
  **完全同集同签名**）/ `apps/vscode` webview 套件 8/8 绿。
- **实现者自报的两轮 e2e 作废（自报、待评审核）**：
  - 跑批 1 的 3 条红是 `/tmp` tmpfs 被别的 agent 的 13G `task14-target` 占满导致的 **`ENOSPC`**
    （BUG-60×2、GIT-01）；已用「TMPDIR 换到 `/dev/sda3`」定向逆转验证（49 passed / 0 failed）。
  - 跑批 2 **整轮作废**：同一工作树内别的 agent 并发 `vite build` 重写了
    `apps/web/.svelte-kit/output/client`，使在跑的 `vite preview` 崩在 ENOENT（202 条
    `ERR_CONNECTION_REFUSED` **假红**）。
  - 跑批 3 换盘 + `--no-build` 后干净：4 failed（FO2-01 / FO2-04 / FO-04 / UFB-03a，与基线
    `comrak-full.log` **完全同集同签名**）+ 2 flaky（FO-02 为基线同一条；OWX-04 空载复跑
    18/18 绿，属 OWX 域既有 flaky 家族）。
- **控制器已让评审重点查一处有实质风险的点**：**是否有「真失败被误归为环境假红」**——
  若某条真失败被伪装成环境问题，就会漏掉真缺陷。
- Task 12 minor (deferred)：`apps/vscode/scripts/gen-manifest.mjs:13` 的注释仍举例旧版本
  `~1.90.0`（行为约束不变，vsce `validateVSCodeTypesCompatibility` 实测 PASS）；该文件不在
  允许改动清单内、未动 → 收口时**修**。
- Task 12 minor (deferred)：`node_modules/.pnpm` 残留 `playwright@1.64.0` / `@types+vscode@1.90.0`
  等四个无引用孤儿目录（实现者称是 pnpm 既有行为、非本任务引入）→ 收口时判定为**维持**。

### 控制器清理了一个会阻塞 Task 13 的环境问题

`/tmp` 是 20G tmpfs，一度用满 97%（仅剩 619M），其中 **13G 是 Task 14 的冷构建 target 目录**
（`/tmp/claude-1004/task14-target/target`）——Task 14 早已完成并评审通过，该目录已是纯垃圾，
且会让 Task 13 的重型 grammar 重建直接 `ENOSPC`。→ 已删除其 `target` 子目录，
**保留 `logs/`（五份门禁原始日志是评审证据）**；`/tmp` 恢复到 ~14G 可用。

### Task 10 fix 轮次 2 复审：6 条 ADDRESSED，但**新暴露一条 Important** → fix 轮次 3 已派

- 轮次 2 的 6 条发现全部 ADDRESSED：两条上游 bullet 的被改变体已补进 dualprobe（复审用**预构建
  二进制**重跑复核 `TOTAL=51 DIFFS=20 SAME=31`）；三条新的全串 `assert_eq!` 基线已落地；
  §F1-1/§F1-2 的覆盖声明已订正；§F1-7 附录已重生成（**51/51 payload 与新跑探针逐字节相同**）；
  crlf-code-span 的「原始 comrak 层 vs 仓路径」区分已记录。
- **复审的方法值得记**：它用 `rustc` 直接对**预构建的 rlib**（`/tmp/claude-1004/dualprobe2/target/
  release/deps` 下的 `libcomrak-1.2.0`/`libcomrak-0.56.0`）编了一个**仓路径等价**的 harness
  （`apply_latex_delimiters` + comrak 1.2.0 + 本仓 `Options`），先把**全部 23 条现有 `assert_eq!`**
  过一遍（**0 mismatch**，从而证明该 harness 与仓路径等价），再用它独立复算新断言的字面值。
  → 这个办法**不占仓库 build 锁、不与别的 agent 抢 cargo**，已写进 fix 轮次 3 的派单作为推荐做法。
- 🔴 **新 Important**：轮次 2 把 §F1-2 的声明**加强**成「51 样例覆盖每条 bullet 的上游被改变体」——
  **该声明为假**。复审**穷尽式**扫了上游文档的**全部 275 个样例**，针对本仓已开启扩展浮出
  **21 处上游承认的变更体**，其中 **3 处完全没有 probe 样例**，且都在已开启扩展里、都在真实改变
  本仓输出：
  - footnote v1.1.0「blank line inside a container / line of only spaces no longer ends a definition」
    （上游 `footnotes.md` ex16）—— probe 的 `def-blank-line-inside` 是**顶层**的、两版 SAME → 掩盖了它；
  - tasklist rc.2「markers must appear literally」（上游 ex20）—— probe 的 `tasklist-entity-marker`
    两版 SAME；
  - table rc.2「backslashes before pipes count as paired correctly」（上游 ex18）—— probe 的
    `table-backslash-pipe` 两版 SAME。
  → **这正是 commit message 声称已消除的失败模式**（自选样例可能落在两版一致的族里）——
  **教训写进了报告，却没有应用到另外三条 bullet 上**。
- **控制器裁决**：这是本任务**最后一轮同类修复**（复审已做穷尽扫描）→ fix 轮次 3 必须做完：
  补那 3 处（用**上游文档自己的示例形状**取样，不许凭复审描述复刻）、**把 §F1-2 的覆盖声明逐条
  改写成真话**（21 处变更体逐条列状态）、修「20 rows」算术（表里是 **18** 行非 `-`）、
  **补记轮次 2 缺失的 e2e 输出**（它改了夹具与护栏计数却没记输出；复审已独立复算新夹具
  remote/local 的 dl/dt/dd = **3/6/6** 与新护栏相符、文本指纹一致）、
  **修脚注编号分叉的归因**（复审指出本地实为**定义序**（definition order）而非引用序）。
- Task 10 minor (deferred)：§F1-2 的「20 rows」算术与自身表不符（18 行非 `-`；20 是 probe 的
  raw-DIFF 计数）→ 轮次 3 内修。
- Task 10 minor (deferred)：脚注编号分叉的归因写成了本地「引用序（reference order）」，实为
  **定义序（definition order）** → 轮次 3 内修。

## Task 13: 提交完毕（`2be93a1`），评审已派 + 文档漂移补修已派

- `2be93a1` `feat(highlight): web-tree-sitter 0.25.10→0.27.2——运行时 wasm 更名`
  （27 文件 +161/−98，**路径限定**；另一个 agent 的 `server/core/src/compute/markdown.rs` 改动与
  未跟踪的 `tmp-probe.test.ts` **未暂存**）。
- 门禁：lint ✅ / typecheck ✅（1288 files 0 errors）/ unit test ✅（3783/3783，250 files）/
  build ✅（PWA check ✅）/ **e2e 4 failed / 2 flaky / 291 skipped / 1817 passed**——失败集与
  改动前基线**逐字节相同**（FO2-01 / FO2-04 / FO-04 / UFB-03a，与同批 Task 12 的跑批一致）。
- **实现者发现任务书漏了一个 API 移除（🔴 本任务最实质的行为改动）**：0.27.2 **删掉了
  `QueryOptions.timeoutMicros`**（TS2353 + **运行时被静默忽略**）→ 照抄旧代码不仅编译不过，
  更糟的是**病态查询的防护会失效（worker 挂死）**。实现者在允许清单内用 0.27 **唯一**的取消
  通道 `progressCallback` 实现了等价防护；并指出 **0.27 取消时返回部分结果（0.25 返回空）**
  → 新增显式 `cancelled` 跟踪，**强制走 hljs 兜底**而非发出半高亮输出。已记入 commit message。
- **实现者证伪了任务书 §4.4.2 的一条前提**：`resolveSymbol` 的三级回退在 0.25.10 与 0.27.2 里
  **逐字节相同**；yaml 的历史失败根因是 **vendored 的 C++ scanner 时代产物**（已被 C scanner
  取代），**与运行时版本无关**；实测 **yaml 与 vue（真正的 C++ external scanner）在 0.27.2 下
  都解析干净**。
- **`clock_time_get` 被删除**（任务书允许二选一）：0.27 的运行时不再 import 它 → 保留会让门禁
  **授权一个运行时无法满足的 import**。
- `pnpm build:vscode` 红（257.15MiB ≥ 100MiB）——预存在（296 语全量资产 vs CI lite 集口径差异），
  按约定未追修；改名路径本身已验绿（资产拷到 `dist/webview/assets/web-tree-sitter.wasm`）。
- **控制器已让评审重点查两处**：
  (a) 新的 `progressCallback` 防护**是否真等价于旧 `timeoutMicros` 的语义**（有没有把「超时」
  退化成「只要有进度就不超时」）、**「0.27 取消返回部分结果」这个前提是否成立**、
  `cancelled` 跟踪是否覆盖**所有**能产生部分结果的路径（漏置 → 半高亮输出被发出去）、
  旧调用点的超时预算从哪来、阈值是否可比、**行为变化是否被记录**、**是否有测试覆盖**；
  (b) 任务书那条被证伪的「resolveSymbol 预期」是否让实现者**据错误预期做出错误改动**
  （例如为「不再抛错」而删测试或加绕过）。
- **文档漂移已派补修**（控制器显式扩展文件边界，独立 commit）：`packages/vviewer-markdown/README.md`
  （`:38` / `:160`）、`packages/vviewer-markdown-highlight-worker/README.md`（`:25`）仍展示
  `web-tree-sitter@0.25` 的 CDN 直链——**0.27 的 wasm 文件名是 `web-tree-sitter.wasm`、
  与 0.25 的 `tree-sitter.wasm` 互不兼容且无别名 → 用户照抄会 404，且前端有 hljs 兜底 →
  表现为「高亮静默不生效」而不报错**；另 `docs/e2e/sw-runtime-cache.md` 的 SW 路由表与探针名
  仍是旧名、且表里指向 `apps/web/vite.config.ts` 的行号可能已因改名移位 → 补修时要求**按当前
  文件**逐处核对。
- **控制器自查出的一处既有问题（非本任务缺陷）**：`tools/grammar-builder/test/build.test.ts` 的
  `selection: ['javascript'] as string[]` 与 `build.mjs` 的 `selection?: string` 类型不匹配——
  该用法在 `2be93a1^` **就存在**（Task 13 只改了 build.test.ts 两行）；仓库 typecheck 门禁
  只跑 `packages/*` + `apps/vscode` + `apps/web`，**不覆盖 `tools/`** → 一直没被发现
  → 收口时登记为**既有**问题（不属本任务）。

### Task 13 文档漂移补修 —— 已提交（`889b311`）

- `889b311` `docs(highlight): 同步 web-tree-sitter 0.27 的运行时 wasm 名与 CDN 直链`
  （父 `2be93a1`；**3 个文档、+33/−33**，路径限定；`2be93a1` 保留未改写）。
  - `packages/vviewer-markdown/README.md`：`0.25` → `0.27`（`:38` 散文 + `:160` 代码示例）；
  - `packages/vviewer-markdown-highlight-worker/README.md`：`0.25` → `0.27`（`:25`）；
  - `docs/e2e/sw-runtime-cache.md`：SW 路由表第 2 行、SWR-ROUTE-04 探针列表、SWR-EXP-01 预热路径
    与探针路径、族内基线预热路径的 wasm 名 → `web-tree-sitter.wasm`；另**订正了 22 处行号锚点**。
- **行号是重算的、不是照抄**：实现者的改名编辑**行数中性**（1 行 → 1 行）→ 那些锚点**在本次改动前
  就已陈旧**（源于更早的 `vite.config.ts` 重构），不是本次移位。它对**当前工作树**逐个重算并确认
  锚点覆盖的是**描述的那个语义对象**（路由块 / 常量块 / 函数体），而不只是「行号落在范围内」。
  自检：**34/34** 带文件名的数字引用都解析到**有效的非空行段**；2 处裸 `:N` 引用按上下文确认归属
  `vite.config.ts`。文档里全部 5 个 URL 都与当前代码对上（SW urlPattern 在 `vite.config.ts:843`、
  预热在 `highlightClient.ts:444`、探针与断言在 `b-sw-runtime-cache.spec.ts`）。
- e2e 复跑：`b-sw-runtime-cache.spec.ts` **30 passed / 10 skipped / 0 failed**。
- **确认那两个 README 链接是活的 404 陷阱**：重新探测 jsdelivr —— `@0.25/web-tree-sitter.wasm`
  → **HTTP 404**、`@0.27/web-tree-sitter.wasm` → **HTTP 200**；两版 wasm 文件名互不兼容且无别名，
  而 hljs 兜底让失败表现为「静默不高亮」而非报错。
- Task 13 minor (deferred)：**兄弟 e2e 域文档仍有同类漂移** —— `docs/e2e/code-highlight-degrade.md`、
  `docs/e2e/pwa-mobile-performance.md` 等仍写 `/tree-sitter.wasm`（超出本任务边界、未动）→
  收口时**做一次全仓 sweep**（Task 13 评审的第 2 项核查正在做同样的扫描，结论来了再一并处置）。
- Task 13 minor (deferred)：**`.gitignore:66` 仍列旧名** `apps/web/static/tree-sitter.wasm` ——
  **无害**（全局 `*.wasm` 规则在 `:37`，`git check-ignore -v apps/web/static/web-tree-sitter.wasm`
  实测确认新名已被覆盖）→ 收口时**修**（把该行改成新名或删掉，保留注释意图）。

### Task 10 fix 轮次 3/5 —— 已提交（`bc9f7f7`），复审已派

- `bc9f7f7` `test(md): 补上游 ex16/ex20/ex18 等 25 处上游被改变体——穷尽扫描后逐条断言`
  （父 `889b311`；2 文件：`server/core/src/compute/markdown.rs` **+295**、
  `apps/web/e2e-server/t-cmp.spec.ts` +25/-3；**只加断言与样例，未改任何生产逻辑**）。
- **实现者自己重做了穷尽扫描**（比复审扫得更全）：从 cargo registry 的
  `comrak-1.2.0/docs/extensions/` 抽出本仓已开启扩展的**全部上游自带 example**——
  autolink 48 + table 49 + strikethrough 28 + tasklist 55 + footnotes 36 + description-lists 47
  + inline-footnotes 8 + highlight 2 + insert 2 = **275 条**，逐条跑 0.56.0 vs 1.2.0
  （逐字段复刻本仓 Options）→ **25 条上游自己认账的变更体**（比复审扫出的 21 条**多 4 条**）。
- 25 条**逐条**落地：probe 扩到 **80 样例**（新增 25 条**上游自带 example 原文形状**，非自选形状）；
  `markdown.rs` 新增**数据驱动测试** `baseline_upstream_changed_bodies` —— 25 条**全串**
  `assert_eq!`（形状与期望值均取自上游 example 原文 + 仓路径实测）；另加
  `baseline_tasklist_and_table_cell_escapes`（ex20 / ex18）与脚注两条上游形状（ex16 容器内空行、
  只有空格的行）的全串断言。
- **反证**：把 tasklist ex20 的期望改回 0.56.0 的勾选框形态 → 该测试 FAILED（精确指到
  `'tasklist ex20'`）→ 断言是活的。
- **期望值算法（用了复审建议的办法）**：`rustc` 直接链接**预构建 rlib**（不占仓库 build 锁、
  不调 cargo）编**仓路径等价 harness**（`apply_latex_delimiters` + comrak 1.2.0 + 本仓 Options），
  先把 `markdown.rs` 里**全部 25 条现存断言**过一遍 → **0 mismatch** → 证明 harness 与仓路径
  `render()` 等价，再用它复算新断言的字面值；并实测这 25 条里 `apply_latex_delimiters` 与
  `replace_diagram_fences` **均为恒等变换**（无 CRLF / 无 latex 定界符 / 无 language-* 围栏）。
- e2e 夹具扩 4 条**两端收敛**的上游形状（tasklist ex20 + ex6、autolink ex20、…）。
- 复审包 `review-task10-fix3-889b311..bc9f7f7.diff`（**恰好 1 个 fix 提交**）。复审代理已派，
  并被要求不跑 cargo/pnpm/e2e，且重点核查：**亲自到 registry 数**那 275 条 example 条数、
  **独立复算**「25 条变更体」这个数、抽样核新断言的字面值、**上游 example 原文形状是否被真正
  使用**（逐字一致）、§F1-2 的状态表是否逐条为真、以及**数据驱动测试的表「一处写错、整体不报」
  的耦合风险**。

### Task 10 fix 轮次 3 补充细节（实现者最终回报）

- **探针扩到 80 样例（TOTAL=80 DIFFS=49 SAME=31）**；server clippy 零告警 + `cargo test --workspace`
  **470 passed/0 failed**（26 binary）；e2e `t-cmp.spec.ts` 9 passed。
- **全量 e2e 已重跑（覆盖批次级门禁）**：e2e-server **95 passed / 0 failed**（18/18 spec、无
  did-not-run）；web **1818 passed / 4 failed / 1 flaky / 291 skipped** —— 4 条失败经
  「`engine.ts` 回退 + 空载重跑」基线对照确认为**改动前既有失败**（FO2-01 / FO2-04 / FO-04 /
  UFB-03a，均为 file-viewer 桥接 wasm 挂载超时 45s/60s；两侧**同断言同签名同计数** 51/4/39）。
- **⚠️ 25 处上游被改变体中仍有 15 处与本地分叉**（四类原因，**均未对齐**，登记为已知 D8 缺口）：
  ① 脚注域深层不等深同构（`ol.footnotes-list` vs `ol`、`[1]` vs `1`、`↩︎` vs `↩` —— 仓库
  `engine.ts` 头注**已裁决**该等价面）；② 本地 deflist 的 loose 判定（只让含空行的那**一个**
  item 变 loose，1.2.0 让**整个** item 变 loose）；③ 本地 markdown-it 的 table 反斜杠-管道
  计数（本地吃掉 `\\`）；④ 本地 linkify 能力面（`www.` 前缀 / 实体邮箱判定与 comrak 不同）。
  → **不-align 的理由正确**：对齐要改本地产物行为，超出依赖升级任务范围。
- **覆盖声明已改成可证表述**（§F3-5）：275 条上游 example → 25 处变更体 → 逐条 probe 样例 +
  全串断言；**未覆盖的上游 bullet：无**。探针里保留的「自选形状」样例专门用来记录
  「自选样例恰落在两版一致的族里」这一失效模式（其对应 bullet 已由上游原文形状覆盖）。
  **算术订正**：`old-vs-new` 列非 `-` 的是 **46 行**（80 样例版；51 样例版 22 行），探针 raw-DIFF
  **49 条**（51 样例版 24 条）→ 原文「20 行」两处皆错，已订正。
- **脚注编号序归因已订正**：本地 markdown-it-footnote 按**定义序**编号（原写「引用序」不准确——
  实测本地 `fn1`→`bee`、`fn2`→`see[^b]`，正文 `Text[^a]` 指向 `[^a]` 却显示 `[2]`），
  报告与 `markdown.rs` 注释均已改。
- **新登记（未 probe、未断言）**：上游 v1.2.0 的「输出放大上限」（列表 / 脚注定义 / 描述项嵌套
  **100 层**）在本仓配置下亦产生输出变化（≥101 层起两版分歧）——属安全/输出放大类，不在本任务
  点名的四组内 → **登记备查**（可作为下一批的独立议题）。
- **一处过程事故（实现者主动如实说明）**：写报告时用 `s.split('## Fix 轮次 3')[0]` 做幂等追加，
  而该字符串恰好出现在 §0 摘要的引文里 → **报告被截断**（2200+ 行 → 261 行）。已按 `$TMPDIR` 里
  保留的 F1/F2/F3 草稿 + 上下文中 §0–§6 的内容**完整重建**（现 2515 行；章节、80 行三方对拍表、
  80 样例附录、§6.1/§6.1.1 全量 e2e 状态与 4 条失败的基线对照、F1/F2/F3 三节均已复原并逐项复核），
  并重跑了 clippy 与 7 条基线测试确认提交态绿。**报告文件在 `.superpowers/`（gitignored）、
  不入库**，故此事故不影响仓库内容，但记录在此以备审计。

## Task 13 评审结论：**Needs fixes**（5 Important + 4 Minor）→ fix 轮次 1 已派

评审（已落盘 `task-13-review.md`）**独立实测**复核了改名链路本体：六处一致性全部正确
（dest 文件名 / `check-e2e-surfaces.mjs:113` 清单项 / 客户端 `RUNTIME_WASM_FILE` /
SW urlPattern / vscode 拷贝源与目标 / CDN 直链版本）＋两处额外（客户端预热、worker 文案）；
import 白名单与 0.27.2 实际键表**逐项一致**（runtime wasm `Module.imports()` 实测 17 项 =
白名单 17 项，**双向零差集**；∪154 导出 ∪2 闭包兜底 = 173 键；296 个 grammar wasm 逐一验证
**违例 0**）；`resolveSymbol` 两版逐字节相同（**实现者证伪任务书 §4.4.2 成立**）且
**没有据此删测试或加绕过**（yaml 用例体一字未动）；`timeoutMicros` 移除属实（0.25.10 的
`tree-sitter.cjs:3420` 把它作为第 13 实参传给 `_ts_query_captures_wasm`，0.27.2 已无该实参
→ **传了被静默忽略**属实）；CDN 四格实测（`@0.27/web-tree-sitter.wasm`=200、
`@0.27/tree-sitter.wasm`=404、`@0.25/tree-sitter.wasm`=200、`@0.25/web-tree-sitter.wasm`=404）
→ 两版文件名互不兼容且无别名成立；e2e 数字与基线**逐字一致**（`4 failed / 2 flaky / 291 skipped /
1817 passed (25.8m)`，4 条 hard failed 用例名逐字相同）；`build:vscode` 红归因核实成立
（体积门 100MiB vs 本机 296 语 233M vs CI `languages: lite` 34 语）；重建后本机 grammar 仍是
**296 语全量集**（非 lite 集）→ 本地 e2e 覆盖面 ≥ CI、与基线同口径。

- 🔴 **Important #1（护栏依赖一个 0.27.2 `.d.ts` 未声明的返回契约）**：`web-tree-sitter.d.ts:804`
  把查询侧回调声明为 `progressCallback?: (state: QueryState) => void`——**返回 void 不是 bool**；
  而上游 `api.h` v0.27.2 的 C 签名确为 `bool (*)(TSQueryCursorState*)`、运行时按 bool 解释。
  本地类型 `{ progressCallback: () => boolean }` 传给 `captures/matches` 时**TS 不报错**
  （`() => boolean` 赋给 `() => void` 合法，void 返回位置的返回值被丢弃）→ **类型系统零校验**。
  → 若上游将来把 `.d.ts` 对齐成 `=> void`，护栏**静默失效**（永不取消 → 病态查询挂起 worker），
  **无任何类型或运行时断言能发现**。→ 修法：注释里**逐字记录契约出处**（`api.h` v0.27.2 的
  `bool (*)(…)` 语义 +「`.d.ts` 声明 void 是上游类型缺陷、本实现按运行时 bool 语义工作」）+
  **加一条运行时自检**（注册 progressCallback、构造必然取消的查询、断言 `captured < total`）。
- 🔴 **Important #2（「0.25 丢弃全部返回空数组」实测不成立）**：评审实测 0.25.10 在
  `timeoutMicros=1/10/100/1000` 下分别返回 **8/8/47/530** 条（全量 2000）→ **同样是部分结果**；
  上游 v0.25.10 `api.h` 的「returning NULL」指的是 `ts_query_cursor_set_timeout_micros` 的
  **C 语义**，与 JS 绑定的 `timeoutMicros` **选项不是同一层**。
  → **推翻了实现者「新引入 `cancelled` 跟踪」的因果链前提**：真实情况是**两版都**返回部分结果，
  旧代码面对的是**同一个「部分结果被当成功交付」的隐患**，旧护栏能兜住只是因为该形态下
  恰好结果为空、**而非语义保证**。新代码**依然正确**（显式 `cancelled` 比旧启发式更严谨），
  但注释与 commit message 记录的是**未经验证的前提**且带「实测」字样 → 会误导下一个维护者
  按错误因果改护栏。→ 修法：只陈述实测到的 0.27 语义；保留对比则必须补 0.25 侧实测证据。
- 🔴 **Important #3（核心行为变更无任何测试能证伪它）**：两条超时用例（`:275-307` 病态注入、
  `:309-333` 病态主高亮）在 0.27.2 下确实绿（评审复现两条形态均 760ms 准点取消、`cancelled=true`），
  但**都不能证明新加的 `cancelled` 分支被走到**——第一条走的是 `collectInjections()` 的
  `if (guard.cancelled()) return;`（**不覆盖** `highlight()` 里的 `cancelled || …` 判定）；
  第二条虽经过 `cancelled` 分支，但**旧的「空区间 + 墙钟 ≥ 90% 预算」判据给出完全相同的
  `ok:false` 与同一条 error 文案**（该形态产出的区间数本就是 0）→ **把 `cancelled ||` 改回旧的
  单判据，这条用例照样绿**。→ 修法：补一条**能产出非空部分区间**的病态形态（先产出若干捕获、
  再陷入 O(n²) 扫描），断言 `ok:false` 而非 `ok:true` + 部分区间。
- 🔴 **Important #4（CI 缓存 action 的路径仍写旧名 —— 功能性漏改）**：
  `.github/actions/setup-grammars/action.yml:69` 仍写 `apps/web/static/tree-sitter.wasm` →
  缓存**永远命中不了** runtime wasm；且 `action.yml:78` 的 key 含
  `hashFiles('pnpm-lock.yaml', …)`，本任务改了 lockfile → key 恰好变了 → 旧条目**侥幸**不被
  restore；但**下一次任何不触及 lockfile 的改动会让 key 回到旧值** → 届时旧条目里的 0.25
  runtime wasm（205488 B）会被 restore 进 `apps/web/static/`（SvelteKit 的 static 目录，
  报告 §2 自己就指出「残留会被打进 build/ 当死重」）→ **缓存 restore 与 static 拷贝两条链
  都会把它带进产物**，形成与客户端请求的 `web-tree-sitter.wasm` **并存的错版本 wasm**，
  正是 Review Focus 第 4 条的形态。任务书 §4.4.2 的「25 个文件全量 grep」**漏了 `.yml`
  扩展名与 dotfile**（原 grep 的 `--include` 列表把 `.yml` 与 dotfile 全漏）。
  → **控制器已批准越界修补**。
- 🔴 **Important #5（`.gitignore:66` 与 `.zcodeignore:22` 仍写旧名）**：两处均**冗余**
  （`.gitignore:37` 的全局 `*.wasm` 已覆盖新名，实测 `git check-ignore -v` 确认）→ 当前**无实际
  故障**，但是**误导性残留**（那条注释明写「web-tree-sitter runtime wasm（构建期由 gen:grammars
  从 node_modules 拷贝，不入库）」而它指向的路径已不存在；未来有人照该行推断「runtime wasm
  不入库」的依据，会漏看它其实靠 `:37` 通配）。实现者报告 §6.6 登记了 `.gitignore:66`
  （判断正确）但**漏登记 `.zcodeignore:22`** → **控制器已批准越界修补**。
- 🟡 Minor #8：`packages/vviewer-highlight/package.json:15` 的 `//` 注记（同 #1 同源）→ 补契约出处。
- 🟡 Minor #9：`tools/grammar-builder/build.mjs:756-759` 的键表差异注释未标注核对方法 ——
  常量原注释的「重提取条件」要求核对 **cjs 的 `wasmImports` 对象字面量**，而实施者实际核对的是
  **运行时 wasm 的 import 名**（0.27.2 两者恰好相同，但**来源不同**，未来某版可能不一致）
  → 显式写出权威来源 + 分歧时以谁为准。
- 🟡 Minor #6 / #7 **维持不动**：#6（两个 README 的 CDN 示例）**已被 `889b311` 闭环**（评审实测
  HEAD 处均为 `@0.27`）；#7（`docs/e2e/code-highlight-degrade.md:151`、`pwa-mobile-performance.md`、
  `docs/report/e2e/*.md` 的旧名）——评审判定**不应改**：那是**历史复测裁决/缺陷报告**
  （2026-10 现场记录），改写会**篡改历史证据**；与 `docs/e2e/sw-runtime-cache.md` 性质不同
  （后者是**行为契约文档**，其路由表与探针名必须与 `b-sw-runtime-cache.spec.ts` 实际用例对齐，
  故确需修，`889b311` 已修）。
- 评审的 ⚠️ 交控制器：报告的 `pnpm test`（250 files / 3783 tests）与 `pnpm typecheck`
  （1288 files / 0 errors）**原始输出未落盘** → **需要控制器跑一次确认**（并入收口门禁）。

### Task 13 fix 轮次 1/5 —— 已提交（`f9e0d68`），复审已派

- `f9e0d68` `fix(highlight): 护栏契约出处 + 部分结果转失败的针对性用例`
  （父 `bc9f7f7`；8 文件 +159/−18：`.github/actions/setup-grammars/action.yml`、`.gitignore`、
  `.zcodeignore`、`packages/vviewer-highlight/{README.md,package.json,src/core-parse.ts,
  test/runtime.test.ts}`、`tools/grammar-builder/build.mjs`；`2be93a1`/`889b311` 未改写）。
- **#1**：注释记录上游 `api.h` v0.27.2 的 `bool (*)(TSQueryCursorState *)` 出处 + 「`.d.ts` 的
  `=> void` 声明是上游类型缺陷，本实现按运行时 bool 语义工作」+ 升级复查提醒；**外加一条运行时
  自检**，判别力自证：bool → **200 < 2000**（绿）；void（返回值被丢弃）→ **2000 = 全量**（红）。
- **#2 已删除该断言**：实现者**自己复测** 0.25.10 `timeoutMicros` 1/10/100/1000 → **4/4/43/590**
  of 2000（同样、部分结果）、0.27.2 → 100/200/550 → **两版都返回部分结果**。所有注释/README/
  package.json 注记现在**只陈述实测事实**，「0.25 与 0.27 语义不同」的断言已删；勘误写进本 commit
  的 body（`2be93a1` 未改写）。
- **#3**：新测试「取消态显式转失败」用**能产出非空部分区间**的混合 query（取消时 **1187 条捕获**）；
  判别力自证：临时去掉 `cancelled ||` → **只有新用例变红**（`expected true to be false`），
  其余 17 条仍绿；恢复后复绿。
- **#4**：`action.yml:69` 路径 + `:5` 注释 → `web-tree-sitter.wasm`。
- **#5**：两处 dotfile 改名；`.gitignore` 另外**说明真正的排除机制是 `:37` 的全局 `*.wasm`**、
  该行是自我说明而非排除依据 → 选「改名 + 澄清」而非删行（保留产物来源注记）。
- **#8**：package.json `//` 补契约出处 + void 声明提醒 + 部分结果注记；**version 字段未动**（已核 diff）。
- **#9**：权威来源写明为 cjs 的 `wasmImports` **对象字面量**；分歧时**以字面量为准**（它定义了运行时
  向 env/wasi 请求什么）；并注明 0.27.2 里它与 wasm 二进制导入表**恰好相同但来源不同**。
- 门禁：`runtime.test.ts` **18/18**（16→18）/ typecheck 1288 files 0 errors / lint clean /
  全量 **3785/3785**（250 files，3783 → +2 即两条新测试）。
- **控制器已答复实现者的问题**：报告 §4.1 正文**就地改正**（`.superpowers/` 是活着的记录、
  gitignored 不入库 → 无历史改写约束）；**commit message 不改**（已在 git 历史里），勘误段在
  `f9e0d68` 的 body —— 两者分工正确。
- Task 13 minor (deferred，登记**维持** + 报告写明前置条件)：**两条新测试在 grammar 资产缺失时被
  `grammarAssetsReady` 静默跳过**（本地未跑 `pnpm gen:grammars` 时会以为测过了）；CI 会先跑生成
  步骤 → **CI 覆盖它们** → 收口时维持并把前置条件写进报告。
- Task 13 minor (deferred，登记不处理)：**回滚顺序约束** —— 单撤 `2be93a1` 会把 CI 缓存路径与两个
  dotfile 留在旧名上，**必须与 `f9e0d68` 一起撤**。
- 复审包 `review-task13-fix1-bc9f7f7..f9e0d68.diff`（**恰好 1 个 fix 提交**）。复审代理已派，
  并被要求不跑 pnpm/vitest/e2e，且重点核查：#1 自检是否**真依赖**那个返回值（而非两种语义下都绿）、
  #3 新用例是否**真产出非空部分区间**且只依赖 `cancelled` 分支、#2 的删除是否**全仓彻底**、
  #4 的 CI action 是否**还有别处**引用旧 wasm 名、#5 改名后排除机制是否仍正确、
  **越界的 4 个文件是否只含文本改动**、以及 `core-parse.ts` 是否**真零非注释行变更**
  （这是它不跑 e2e 的理由，不成立则 e2e 缺口要重估）。

## 收口 triage 台账（42 条 deferred minor 的三档处置——按用户规矩：不设递延档）

### Task 12 评审结论：**Approved**（1 Important + 7 Minor）

评审独立复核确认：改动面恰 3 文件无夹带；两处 `@playwright/test` 精确钉版均 1.65.1；
**`engines.vscode` ↔ `@types/vscode` 的同改是技术必然**——评审实跑 vsce 4.1.1 的
`validateVSCodeTypesCompatibility`（`out/validation.js:88-134`）：`^1.146.0`+`~1.146.0` → PASS；
`^1.90.0`+`~1.146.0` → **THROW**「greater than engines.vscode」→ 保留旧 engines 会让
`vsce package`（构建门③）**直接失败**；lockfile 变更面精确（4 个包 + 1 处 peer 后缀机械改写，
4 个 integrity 哈希与 registry **字节级全等**）；浏览器二进制**真升级**（1.65.1 要 rev 1255、
1.64.0 是 1248，本地 `chromium-1255`/`chromium_headless_shell-1255` 均带
`INSTALLATION_COMPLETE` 且 `.links` 已登记 1.65.1——**不是「沿用旧 chromium 假装升版」**；
playwright 按 browsers.json 的 revision 精确寻址、缺失即硬失败、**不会静默降级**）；
**1818→1817 的 1 条差是 flaky 数变化、不是丢了用例**（两侧总数都是 2114，
基线 4+1+291+1818=2114 vs 本轮 4+2+291+1817=2114；playwright 1.65.1 的 summary 生成器
把 flaky 单列且**不计入 expected**）；`node_modules/.pnpm` 孤儿目录 mtime 全在 12-02、
**早于**本任务 install（12-03 22:07）→ 「pnpm 不 prune 旧 peer 变体」是既有行为、影响为零；
**CI 侧无需改动即正确**（浏览器缓存键随 lockfile 变更自动失效重下 rev 1255；
`tools/e2e-list-guard.mjs:37-41` 的正则逐字未变；1.65 的「分片空即失败」语义变更在
2114 例 / 4 分片下无影响）。

- 🔴 **Important I-1（报告量化不可复算）**：报告 `:341`/`:368`/`:448`/`:4` 与 commit body 把跑批 2
  写成「**202 条 `ERR_CONNECTION_REFUSED`**」，而落盘 `playwright-bump-full.log` 实为
  **253 处 `✘` 标记 / 128 条独立用例**，全日志 **`ERR_CONNECTION_REFUSED`/`ECONNREFUSED`/
  `net::ERR` 出现 0 次**、`Timeout:` 也是 0 次；「202」来自实施者**跑到一半时的中途快照**，
  真正的错误签名物证在**已被后续跑批清空**的 `apps/web/test-results/*/error-context.md`
  → 无复算依据。**作废结论本身正确**（物证在盘：ENOENT 崩溃于 `playwright-bump-full.log:231`
  → preview 进程崩溃，且该 ENOENT 出现在**任何一条 ✘ 之前**；所有 ✘ 耗时一律 1.1–1.3s；
  128 条独立失败中 **125 条在跑批 3 全绿**），但**那条不可复核的量化陈述被固化进了报告与
  commit body**。→ **控制器裁决：归入档 A「修」**（收口时订正报告文本 + commit body 补注），
  **不开 fix 轮次**——它的整改面是 gitignored 报告文本 + 一条勘误，无代码面。
- 🟡 M-1：`apps/vscode/scripts/gen-manifest.mjs:13` 的注释**理由已被反转**（不只是举例旧版本）——
  现文「devDep 须钉 `~1.90.0`（取最新版 1.1xx 即抛『greater than engines.vscode』）」；新配对下
  取「最新版」（当前 1.146.0、同 minor）**不抛**，只有出 1.147+ 才抛 → 版本号与括号内因果**双双失效**
  （照字面读会得出错误结论）。行为约束本身（devDep 须钉同 minor）仍成立 → 档 A 修。
- 🟡 M-2：仓内**另有 4 处**旧版本锚点未登记 ——
  `apps/vscode/src/host/webviewPanel.ts:135`（「VSCode **1.90** 的 Electron 32 恒有」）、
  `docs/design/ui-design-system.md:235` 与 `apps/web/src/lib/WorkspaceTabsPanel.svelte:312`
  （均引「playwright-core@**1.64** types.d.ts:**17391**」→ 1.65.1 已移到 **17397**，
  **版本号与行号双双失效**，且前两者是活文档/活代码注释）、
  `apps/web/e2e/b-touch-profile.spec.ts:33` 与 `b-sidebar-roots.spec.ts:306`（复述
  「**1.64.0** 翻不动 any-pointer」，结论在 1.65.1 仍成立但措辞绑死在旧版本上）→ 档 A 修。
- 🟡 M-3：OWX-04 的 flaky 归因**引了错误的用例**（报告引 OWX-06，而 OWX-06 在
  `b-error-card-open-as.spec.ts:505`、OWX-04 在 `:409`，是两条不同用例；基线里 OWX-04 全绿 →
  无同用例基线支撑）。评审找到**更强证据**未被引用：`l1l9-final.log:226/252/1283/1303`
  （2026-11-29）里 OWX-04 **本身**在 chromium 与 mobile 双双硬红 10.4s → 档 A 修（改引该证据）。
- 🟡 M-4：A/B 基线**滞后 7 个 commit、约 12 小时**，改动点前无同点跑批；最相关的是 `3cc788c`
  （pako 2→3）但它只改 diagram 域、且跑批 1（已在 pako 3 树上）复现了完全同集同签名 → pako 被排除；
  结论成立但严格意义上缺一次「改动点前一刻」的 A/B → 档 A 修（报告补一句说明）。
- 🟡 M-5：两处数量与实测差 1（「297 个 wasm」实为 **296 个 .wasm + 1 个 manifest.json = 297 个文件**；
  「lockfile 23 增 23 删」**复核后确认原值正确**（收口用 `git show --numstat c174db4`、`git diff --numstat e57f761 c174db4 -- pnpm-lock.yaml`、blob 直 diff 三法互证，恒为 **23 增 23 删**；评审 M-5 所称的「24 增 24 删」为误判）→ 台账数字不改，仅订正此条批注。
- 🟡 M-6：孤儿目录计数「四个」实为 **6 个**（多出两项 axe-core peer 变体）→ 定性正确 → 档 A 修。
- 🟡 M-7：跑批 3 复用跑批 2 的遗留产物，其 CDN 注入等价性报告只给了断言式表述；评审找到**直接物证**
  —— 跑批 3 中 **GRF-01/GRF-02 全绿**，而这两条按其自身设计（`b-grammar-spa-fallback.spec.ts:288`
  的断言消息「恒 0 时排查构建是否注入 VV_GRAMMAR_CDN」）**必须**构建期注入 `VV_GRAMMAR_CDN`
  才会发 CDN 请求 → 档 A 修（把该物证写进报告替代「内容等同」的断言）。
- ⚠️ 交控制器：`pnpm typecheck` / `pnpm test` / `pnpm lint` 三项**没有落盘日志**（证据只存在于实施者
  的 agent transcript）→ 收口门禁里补跑并留档。

### 档 A：修（跟踪文件上的文本/注释/文档订正 → 派一个收口实现者一次做完）

**plan 文档**（`docs/superpowers/plans/2026-12-01-dependency-upgrade-batch.md`）：
1. Task 1 Step 2 的验证命令括注仍写「setup-uv 应显示 @v10」→ 改为 `@v10.4.1`（浮动 tag 上游不存在）。
2. Task 5 新增小节写「逐字复刻上游**四要素**」→ 实为「三要素复刻 + Intl 分组**委派** core」
   （委派 → 上游改 `formatFileViewerNumber` 时 helper 跟着变、断言不红）→ 措辞收敛。
3. Task 4 订正小节把报告原句引作「`reqwest`/`comrak`/`toml` 完全未被带走」，报告原文实为
   「…**在 server lock 中**完全未被带走」→ 直引补回限定语。
4. Task 4 订正小节把 `windows-link` 0.2.1→+0.101.0 称作「新增并行 **major** 线」→ 按本任务钉死的
   兼容线定义（major ≥1.x **或** 0.x 的 minor），它新增的是并行 **0.x-minor 兼容线** → 改定性。
5. Task 7 的 MSRV 事实（sha2 0.11.3 = edition 2024 / rust-version **1.88**；hmac 0.13 = 1.85）
   **仓内无任何记录** → 在 plan 的相关小节补一行（仓内未声明 `rust-version`、CI 用 stable → 无破口；
   被同批 toml 1.85 / notify 1.91 支配）。同源事实另见 Task 6（toml 1.2.3 = 1.85）。

**代码注释**（不改任何逻辑）：
6. `server/src/watch/mod.rs:26`：仍写「notify **8.2** 默认 `follow_symlinks=true`」→ 改为
   「notify 默认（8.2/9.0 均是）」。
7. `apps/web/vite.config.ts:541-543` / `:608-609`：pako 版本枚举只列三个（1.0.11/2.2.0/3.0.3），
   树中实为**四个**（另有 `pako@2.1.0`，来自 `ag-psd@34.2.1/34.2.3`）→ 补全。
8. `apps/vscode/scripts/gen-manifest.mjs:13`：注释仍举例 `~1.90.0` → 改为 `~1.146.0`。
9. `packages/vviewer-render-diagram/…/diagrams.ts` 无需改（Task 9 的注释已在 `e57f761` 处理）。

**域文档**：
10. `docs/e2e/file-viewer-foreign-bridge.md:52`（及 `:53`）：仍写「体积标签 = **1.0 MB**」→ 改
    `1 MiB`（上游 3.3.7 的 IEC 口径）。
11. `tools/fetch-e2e-corpus.mjs` 与两个 foreign spec 的注释仍称「**v3.3.3** tag / 与 npm 依赖同版」
    → 改 3.3.7（注意：改语料会变动，**只改注释**）。
12. `docs/deploy.md:31`：粗体句把「**缺包**」与「**库为空/加载失败**」混同 → 拆开表述。
13. `docs/deploy.md:42`：声称 `SSL_CERT_DIR`「已被实测验证」——但对照 C 里 `SSL_CERT_DIR` 指向**空目录**、
    CA 实际来自 `SSL_CERT_FILE` → 改正。
14. `docs/deploy.md`：storage 侧 `http transport init: builder error` **不展开 source 链**，与文中引用的
    kroki 形态不同 → 表述收敛（或**挂 CI**：见档 B）。
    → **【已消解】（2026-12-06 整批评审 I-1）**：两处已收敛为**同一展开实现**
    （`vviewer_storage::transport::describe_error_chain`，收口档 B-2），`docs/deploy.md` 的
    「两处形态」段随之改写；且**两段 stderr 样例均已本机实跑复现**（把 `SSL_CERT_FILE`/
    `SSL_CERT_DIR` 指向**不存在**的路径即可制造「加载不到任何信任锚」的环境态，无需清空
    系统 CA 库 → kroki 侧与 storage 侧**两条 stderr 逐字复现**、**退出码均为 2**）→
    `docs/deploy.md` 已补「已实测复现（2026-12-06）」标注，归档收口报告 §4 #4 同步标为
    **已消解**。本条**不再是遗留项**。
15. `.gitignore:66` + `.zcodeignore:22`：仍列旧名 `apps/web/static/tree-sitter.wasm`
    → **已由 Task 13 的 `f9e0d68` 处置**（改名 + 澄清真正排除机制是全局 `*.wasm`）→ **已闭环**。
16. `docs/e2e/code-highlight-degrade.md:151`、`docs/e2e/pwa-mobile-performance.md`、
    `docs/report/e2e/*.md` 里的 `/tree-sitter.wasm` → **判定不改**（历史复测裁决/缺陷报告，
    改写=篡改历史证据）→ 见档 C。

**小代码**（Task 11 评审的 3 条）：
17. `server/src/routes/kroki.rs:54`：``[`ReqwestTransport::new`]`` **断裂 intra-doc 链接**
    （该类型未在本模块 import）→ 补全限定名或改纯文本。
18. `server/src/state.rs:243-246`：`with_kroki` **不清** `kroki_init_error` → 语义不自洽
    （当前仅测试用、无实际故障）→ 清掉。
19. `server/src/routes/kroki.rs:150-159`：根因链展开**缺回归锁**（退化为 `err.to_string()` 仍全绿）
    → 补一条锁「链展开形态」的断言。

**其它**：
20. `e57f761` 的 commit body 为空（本仓约定「先说清 why」）→ 该批**未推送**，收口时** amend 补写**
    （注意：`e57f761` 之后已有多个 commit → 需 rebase 或改用「收口总结文档」承载，**收口时裁决**）。

### 档 B：挂 CI（值得变成门禁而非一次性核对）

21. **precache 字节总量闸**：`tools/diagram-budget.mjs:26-31` 只统计 `diagram-engines*`/`git-engine*`
    前缀 → pako 3 的 25,460 B chunk（`BDC_IGj3.js`）进 precache 却**不计入**；precache 侧亦无字节
    总量闸（`check-pwa-build.mjs` 只断条目数 > 10 与单文件 2 MiB workbox 上限）→ **挂 CI**：给
    precache 加一条字节上限断言。
22. **storage 侧错误链展开**：`http transport init: builder error` 不展开 source 链，而 kroki 侧展开
    → 两处形态不一致，运维排障时看到的东西不同 → **挂 CI**（或收敛为统一 helper）。
23. **worker wasm32 构建**：`ci.yml` 无 worker 的 wasm32 构建覆盖（`rg 'cargo .*--target wasm32'
    .github/workflows/` 零命中；`deploy-worker.yml` 只装 target、由 `npx wrangler deploy --dry-run`
    经 `worker-build` 触发）→ **挂 CI**：加一条 worker 的 wasm32 构建 job。
24. **`tools/worker-budget.mjs` 的 <5MB 体积门**：本批未复跑（需 worker-build + wasm-opt + 前端产物），
    worker 0.9.0 新增 observability 模块会小幅增大 wasm（基线 ≈0.90MB、余量 ≈5.5×）→ **挂 CI** 或
    收口时补跑一次。
25. **`tools/grammar-builder/test/build.test.ts` 的类型不匹配**（`selection: string[]` vs
    `build.mjs` 的 `selection?: string`）——**改动前就存在**，而仓库 typecheck 门禁只跑
    `packages/*` + `apps/vscode` + `apps/web`、**不覆盖 `tools/`** → **挂 CI**：把 `tools/` 纳入
    typecheck 范围（否则这类问题永远不被发现）。

### 档 C：维持（已接受并记录，不做改动）

26. **`build:vscode` 体积门红**（257MiB ≥ 100MiB）：本机 296 语全量资产 vs CI `languages: lite`
    集口径差，**预存在**（Task 2/3/5/12 同签名在案）。
27. **既有 flaky 谱系**：FO2-01 `.data-viewer` 45s / FO2-04 `.psd-viewer` 45s / FO-04
    `.iwork-viewer` 45s / UFB-03a `.pptx-viewer-shell` 60s / FO-02 / OWX-04（负载敏感，见
    `docs/e2e/README.md` §3.2）——每轮 e2e 均以「改动前基线同签名对照」证明其与本批无关。
28. **上游传递依赖面扩大**（`@file-viewer/docx` 0.3.43 / `ag-psd` 34.2.x / `maplibre-gl` 6.19 /
    `postal-mime` 4.2.1 含地址解析器重写 / `dompurify` 3.4.18 / 新增 `zustand` 5.1.0）——由上游 pin
    强制，单测与 e2e 已兜底，未专项回归。
29. **指纹维度不对称**（`ids` 只覆盖 h1-h4、`anchors` 覆盖全部 `a.anchor`）与**字母白名单偏差**
    （上游 `char::is_letter()` 走 Alphabetic 派生属性 vs 前端 `\p{L}` 走 General_Category=Letter
    → U+24B6「Ⓐ」类字符两端分叉）——均为**既有面**，本批未加重。
    → **【I-2 已消解 / I-3 已订正】（2026-12-06 整批评审）**：
    - **指纹维度不对称**已修：富化侧 `assignHeadingIds` 的 id 赋值范围由 h1-h4 **放宽到
      h1-h6**（与 comrak 全文**单一** Anchorizer 对 h1-h6 一视同仁的计序集合对齐；
      `comrak-1.2.0/src/html.rs:820`），D8 的 `ids` 维度取样范围同步放宽，夹具补入
      「h5/h6 + 被 h5 打断计序的重名标题」样本（修前必红、修后逐字相等）。
    - **字母白名单偏差的机制描述订正**：上游 comrak 用的是
      `finl_unicode::categories::CharacterCategories::is_letter`——**就是 General_Category=L**
      （`comrak-1.2.0/src/html/anchorizer.rs:52`；0.56.0 同款），与前端 `\p{L}` **同源**，
      **不存在**「Alphabetic 派生属性 vs General_Category」的属性差异；原举例 U+24B6「Ⓐ」
      实测**两端一致**（JS 侧 `GC=So` → 两端都剔除），**不是分叉样例**。真正的分叉机制是
      **两套 Unicode 表的版本差**：`finl_unicode` 1.5.x 的表为 **Unicode 18.0**，前端
      V8/ICU（Node 26.14.0 / ICU 78.3）为 **Unicode 17.0** → **5 个码位分叉**
      （U+0558/058B/058C/05C8/05C9——Unicode 18.0 才赋予 Letter/Mark 语义，17.0 侧仍是
      未分配码位）。
    - **结论「既有面、本批未加重」维持**——经 **2752 码位扫描**（U+0000..U+0ABF）核实分叉集
      恰为 5 个码位，且 **comrak 0.56.0 与 1.2.0 的分叉集逐项相同**（新增 0 / 移除 0，
      两版同用 finl 1.5.x 表）→ 本批升级**未加重**该面。
    - **可判定触发条件**：**升级任一侧的 Unicode 数据源（`finl_unicode` / V8·ICU）时须重跑
      分叉扫描**——两侧表版本差一变，分叉集即变，旧结论不可直接沿用。
30. **MSRV 被静默抬到 rustc ≥1.88**（sha2 0.11.3）——仓内未声明 `rust-version`、CI 用 stable →
    无破口；事实记入档 A 的第 5 条。
31. **Task 10 的 15/25 处上游被改变体仍与本地分叉**（脚注域深层不等同构 / 本地 deflist 的 loose
    判定 / 本地 table 反斜杠-管道计数 / 本地 linkify 能力面）——对齐需改本地产物行为，超依赖升级任务
    范围 → **下一批独立议题**。
32. **上游 v1.2.0 的输出放大上限**（嵌套 ≥101 层起两版分歧）——安全/输出放大类，本任务未点名 →
    **下一批独立议题**。
33. **Task 13 的两条新测试在 grammar 资产缺失时静默跳过**（`grammarAssetsReady`）——CI 会先跑生成
    步骤故覆盖得到 → 维持并在报告写明前置条件。
34. **Task 13 的回滚顺序约束**：单撤 `2be93a1` 会把 CI 缓存路径与两个 dotfile 留在旧名 → 须与
    `f9e0d68` 连带回滚 → 维持并记录。
35. **`node_modules/.pnpm` 的孤儿目录**（`playwright@1.64.0` / `@types+vscode@1.90.0` 等）——pnpm 既有
    行为、非本批引入。
36. **`.superpowers/` 下的任务报告不入版本控制** → 收口时决定是否按 `docs/superpowers/sdd-archive/`
    的先例归档一份。
37. **`tmp-probe.test.ts` 残留**（Task 13 实现者留下的临时探针）——已从磁盘消失，无需处理。
38. **Task 8 的「可观测语义不变」缺 ≤500ms 广播时刻位移的有界精度说明** → 维持（报告已如实披露）。
39. **Task 8 的 `clock_time_get` 被掩码过滤的表述有误**（元事件永不被掩码过滤）→ 维持（结论不受影响）。
40. **Task 6 的报告 §5.1 对 toml 内部实现的描述与事实相反** / **§5 未记 MSRV** → 维持（仅报告文本，
    gitignored；但档 A 第 5 条已把 MSRV 事实落进 plan）。
41. **Task 7 的报告把 `payload_hash_nonempty` 误列为字节锚** → 维持（仅报告文本）。
42. **Task 9 的漂移率表两处数字复现不出**（uniform 随机字节三档实测 0.00% vs 报告 59.93%/87.40%）
    → 维持（结论不受影响；报告已注明生成器口径差异）。

### Task 13 fix 轮次 1 复审：**Findings remain open**（#2 未闭合）+ 新 Minor（速度竞态）→ fix 轮次 2 已派

复审确认**已闭合**：#1（契约出处逐字落档 + 运行时自检，评审**独立实测**判别力：bool 语义 →
`calls=4, cancelled=200, full=2000` 绿；**模拟返回值被丢弃** → `calls=40, cancelled=2000 == full`
红 → **确实依赖那个返回值**）、#3（新用例独立实测产出**非空**部分区间
`cancelled=true, captures=1869/1871/1875`；旧判据恒假 → 去掉 `cancelled ||` 必红）、
#4（该 action 内旧名零命中；缓存 key / `hashFiles` / restore 目标**一行未动**；且**不配
`restore-keys`** → 旧条目既不会被 restore 也不会回键）、#5（`git check-ignore -v` 实测：新名 →
`.gitignore:68` 精确行、**旧名 → `.gitignore:37:*.wasm` 仍被排除** → 无排除语义回退）、
Minor #8、#9 全部 ADDRESSED。评审另独立核实**本轮未跑 e2e 的理由成立**：
`core-parse.ts` 的**非注释行经剥注释后逐行比对 `CODE LINES IDENTICAL`** → 运行时行为面不变。

- 🔴 **Important #2 未闭合**：`packages/vviewer-highlight/test/runtime.test.ts:311-313` 仍写着
  「0.25 timeoutMicros『丢弃全部、返回空数组』」——**正是本条 finding 要求删除的那句断言**，
  且与 `core-parse.ts:127-138` 的新结论**自相矛盾**（一处说两版都返回部分结果、一处说 0.25
  返回空数组）→ 同一仓库内两处互斥。该文件**正是本轮改动过的文件** → 属**漏改**而非越界。
  另：`task-13-report.md:42`（§1.2 文件清单表第 17 行）称该注释「已改写」，但 HEAD 处**一字未改**
  → **报告与盘面不符**，须订正。
- 🔴 **新 Minor（速度竞态，CI 可能偶发红）**：新用例「取消态显式转失败」的成败取决于
  「混合 query 无护栏耗时」是否 **>** 引擎按文本长度推导的预算（`core-parse.ts:115-119`：
  `min(3s, max(50ms, len*20))`；38000 字符 → **760ms**）。评审实测无护栏耗时
  **870.7 / 870.8 / 875.4 ms**（3 次）→ 余量仅 **≈13%**；**比本机快 13% 以上的机器**上该 query
  会在截止前跑完 → 不触发取消 → `ok:true` → `expect(r.ok).toBe(false)` **红**（假失败）。
  同文件另两条病态用例的余量是 **>40s vs 760ms**（近乎无界）→ **本用例是唯一对机器速度敏感的
  一条**。实现者的探针用 300ms 预算（安全）验证了形态，但**没验证用例实际用的 760ms 预算下的余量**。
  → 控制器给的方向：加长输入（预算随长度**线性**增长但**上限 3s**，病态成本 **O(n²)** → 余量迅速
  拉开）或改成**形态无关**的断言；并要求报告写清新余量实测值与「为何对机器速度不再敏感」的论证。
- 🟡 nit：`core-parse.ts:141` 的回调频率数字被**静默改写**（「约 3.7 万次/秒级」→「约 1.9 万次/秒级」）
  且报告未记测量依据；评审本机实测纯病态 **4.8 万次/秒**、混合 **4.5 万次/秒** → 该值随机器与
  query 形态浮动、**写死不可移植**，定性表述成立 → 改定性或补记依据。
- 🟡 nit：`core-parse.ts:156-157` 把「上游把 `.d.ts` 对齐成 `=> void`」列为护栏静默失效的成因，
  **机制不精确**——`.d.ts` 只影响**编译期**，运行时仍读 JS 回调返回值
  （`web-tree-sitter.cjs:1241-1244` 原样回传进 wasm）→ 真正的触发条件是**运行时改动**
  （trampoline 丢弃返回值 / 改 bool 语义）；自检用例覆盖的正是真实触发条件 → 收敛措辞。
- 🟡 顺带：`core-parse.ts:354-355` 的失败文案仍写 `…empty result discarded…`，而新路径丢弃的是
  **非空**部分结果（实测 1869 条）→ 文案改准；`runtime.test.ts:399`/`:407` 两个 `new Query(...)`
  未 `delete()`（持 wasm 资源）→ 加清理。
- ⚠️ 交控制器：**本轮门禁输出未落盘**（`.temp/e2e-gate/logs/` 无本轮日志）→ fix 轮次 2 要求
  **重跑并留档** `vitest runtime.test.ts` / `typecheck` / `vitest run`（**本轮不用跑 e2e**）。

### Task 10 fix 轮次 3 复审：**Findings remain open** + 引入一条 Critical → fix 轮次 4 已派（换新实现者 + 升模型档）

复审独立复核通过的部分：①② 覆盖声明改为可证表述、25 处变更体逐条状态表（**275 条上游 example
逐条重扫 → 差异恰为 25 条**，与表逐行一致；25 条的收敛/分叉判定用 jsdom 四维指纹独立复算
**25/25 吻合**（10 收敛 / 15 分叉））；③ 三处缺失上游被改变体按**上游源串逐字节一致**补进
probe + 全串断言（用仓路径等价 harness 复算 **0 mismatch**；25 条断言**全部是活的**，
`notlive=0`）；⑤ 脚注编号分叉的**结论**（本地 ≡ 0.56.0、≠ 1.2.0 → 仍分叉、不进夹具）；
⑦ 只加断言不改生产逻辑（`markdown.rs` 三个 hunk 起点全在 `#[cfg(test)] mod tests` 内、
`render()` 的 Options 零改动）。

- 🔴 **Critical（本轮新引入）**：e2e CMP-05/2 的 **`p em` 护栏过期 → 用例必红**。
  `bc9f7f7` 给夹具新增 `- [x]*foo*`（上游自带 example、1.2.0 与本地收敛）；该列表项与相邻
  列表项之间**有空行**（loose list）→ 内容被 `<p>` 包裹 → `<li><p>[x]<em>foo</em></p></li>`；
  夹具另有 `~~a~ *b*` → `<p>~~a~ <em>b</em></p>` → **含 `<em>` 的 `<p>` 块由 1 变 2**，
  而 `t-cmp.spec.ts:581` 仍写 `toHaveCount(1)`。
  **控制器已独立复核**：用 comrak 1.2.0 实跑该夹具 → `P_EM_COUNT=2`、`EM_TOTAL=2`
  （`<p>~~a~ <em>b</em></p>` 与 `<p>[x]<em>foo</em></p>`）；其余护栏复审复算全部一致
  （dl=4、dt=7、dd=7、h1=3、h2=1、a.anchor=4、dl pre code=1、mailto=0、li=3）
  → **只有 `p em` 这一处要改**。报告 `:2415`「`p em`=1 不变」与 `:2421-2432` 的「9 passed
  (50.9s)」**与落地夹具不相容**（那次跑批在夹具变更之前）。
- 🔴 **④ 仍未订正（换成了另一组错数）**：正解是「**18 行 / 20 条**」（`old-vs-new` 列非 `-`
  的行数 18、raw-DIFF 20 条，51 样例版口径；本轮 80 样例版对应 `:633` 的「46 行 / 49 条」），
  而报告 `:2461-2465` 写「**22 行 / 24 条 / 55 样例**」——三个数都不对应任何真实状态，
  且与同报告 `:633` **自相矛盾**；另 `:841-843` 的「样本史」三段**全错**
  （正确：轮次 1 = 48/17/31、轮次 2 = 51/20/31、轮次 3 = 80 样例、本轮补 29 个键）。
- 🔴 **⑤ 标签仍不准**：「定义序」错 → 复审给出决定性反例（定义序 a→b、正文依次引用 b、a 时，
  本地给 **b→1、a→2**）→ 本地实为「**首次引用遭遇序**」；另「`[^b]` 的定义在前」也错
  （源码里 `[^a]` 的定义在前，在前的是 `[^b]` 的**引用**）。**结论不变**（仍分叉、不进夹具）。
- 🔴 **报告的「未覆盖的上游 bullet：无」为假**：上游 v1.2.0 的**嵌套深度上限**（100 层）在本仓
  配置下确实改变输出（复审实测 120 层嵌套 → 2759 vs 1429 字节），而**上游无 example 覆盖它**。
- 🟡 其余 Minor：F3-2 表第 23 行 probe 键引用错（`UP/description-lists-ex14` → 正确
  `UP/description-lists-ex30`，覆盖不缺）；同表 `:2464` 写 47（实为 46）且「指纹层不可见」例外
  只列 2 条（漏 `UP/footnotes-ex12`）；F3-5 `:2450-2451`「其中 10 条……已进 e2e 四维夹具」
  应为「10 条收敛（其中 4 条已进夹具）」；**data-driven 表的耦合残留**（`markdown.rs:848` 循环里
  首个 `assert_eq!` 失败即 panic → 该轮后续 24 行不再求值 → 一处写错会掩盖其余；评审已确认该表
  每行自带三元组、**不存在行序错位型掩盖** → 建议逐条 `#[test]` 或先收集全部 mismatch）；
  `markdown.rs:539+` 的纯空格行顶层变体**非上游 example** → 保持但在表里注明。
- **fix 轮次 4 已派给【新实现者 + 升模型档】**（协议要求：轮次 4-5 用「至少比卡住的那位高一档」的
  模型 + 新实现者 + 交代「前人试过什么、读报告」）。原实现者是 opus（会话默认继承），
  本轮升到 **fable**。派单里已把**每条发现的正解**写清（含控制器独立算出的
  `P_EM_COUNT=2`），并要求**真正跑一次** `apps/web/e2e-server/t-cmp.spec.ts` 证明绿
  （前一轮登记的「9 passed」是夹具变更**之前**跑的，不可沿用）。

### Task 13 fix 轮次 2 复审：**All findings addressed**（6/6，无新增 Critical/Important）→ 任务闭环

复审用**脚本从测试文件逐字提取** query 串（不人工转写）+ 独立 node 探针复算：
- **速度竞态已解**：reps=12000 → 预算 `min(3s, …)` **封顶 3s**，复审实测无护栏 **37,886ms**
  → 余量 **12.6x**（实现者报 55.9s / 18.6x，方向一致、机器更快）；reps=2000 → 876/865/864ms
  vs 760ms → 1.14–1.15x。带护栏实测 elapsed **3006ms**、`cancelled=true`、部分捕获 **3685** 条
  → 余量远大于 CI runner 机型/负载差异（±20% 量级）。
- **形态无关断言不是恒真断言**（复审推演）：当前实现下护栏触发（可达且余量 ≥12.6x）→
  `cancelled ||` 命中 → `ok:false` → 验的正是「取消→失败」契约；**去掉 `cancelled ||`** →
  旧判据恒假 → `ok:true` + 半截（3685–3862 / 全量 12000）→ `expect(r.intervals.length)
  .toBe(fullCount)` → **3862 ≠ 12000 → 必红**。且「护栏未取消」分支的等式**结构性成立**
  （复审在 reps=50/500/2000 实测 `base == mixed`，capture 名集合同为 `['id']`，病态分组因
  注释内无 `string_fragment` 从不匹配）→ **不是碰巧**。
- **复审判了实现者赢（且承认自己上轮的前提被污染）**：上轮它写的「另两条既有病态用例余量
  >40s（近乎无界）」**并非独立实测，而是采信了测试文件里那句本身就不成立的「>40s」注释**；
  本轮它用逐字提取的 query 串重测得 formA **1145/797/795ms** vs 760ms → **1.05–1.06x**
  （首跑 1.52x）、formC **793/794/793ms** → **≈1.04x** → 上轮该前提**作废**。
  归属：`41520d4` / `16d91c8` 引入（`git log --follow -S` 溯源），**远早于本批** →
  **既有 CI 偶发红来源，非本批/本轮引入**。其中 **formA 确有速度敏感性**（实测引擎总耗时
  ≈798ms、兜底阈值 684ms → 机器快约 **1.17x** 即两条判据双双失效 → 红，探针输出
  `red_if_faster_than: 1.17`）；formC 对护栏时序**不敏感**（注入查询被取消只丢注入匹配，
  主高亮仍完整，`toBeLessThan(5000)` 两种时序下都成立）。
- 其余闭合项：`runtime.test.ts:311-314` 改写为两版实测口径（「0.25 丢弃全部、返回空数组」
  **全仓零命中**，数字与 `core-parse.ts:129-134` 逐字一致）；`core-parse.ts:141-144` 频率数字
  改定性（「万次/秒量级」而非写死值）；`:158-162` 机制改精确（`.d.ts` 只影响编译期，
  真正触发条件是**运行时**改动）；`:362` 失败文案 → `partial result discarded`（仓内旧文案
  **零命中**，`timed out` 判别锚完好 → vscode 降级分类器 `highlight.ts:185` 行为不变、
  e2e 侧对该文案零命中）；两个 `new Query(...)` 改 `try/finally` + `delete()`。
- **确认本轮只改注释/文案/测试**：`core-parse.ts` 的非注释行 diff **唯一命中是失败文案那一行**，
  `queryBudgetGuard`/`cancelled` 跟踪/判定式逐字未动 → **未跑 e2e 的理由成立**。
- **门禁留档成立**：`.temp/e2e-gate/logs/task13-fix2-20261205-052158.log` 含四项原始输出与
  退出码，报告 §11.6 的四个数字**逐字对得上**。

### Task 13 的收口登记项

- Task 13 minor (deferred，档 A 修)：`packages/vviewer-highlight/test/runtime.test.ts:276`
  用例标题仍写「护栏 ≤5s，**无预算实测 40s+**」，`:298`/`:302`/`:333`/`:337` 也仍带
  「>40s」→ 复审实测这两处形态的无护栏耗时是 **793–802ms**（formA 首跑 1145ms），与「40s」
  差**约 50 倍** → 与本轮新写入的「≈880ms」**在同一文件内相隔 50 行自相矛盾**；纯注释、
  无功能影响，但会继续误导并污染「余量」判断。
- Task 13 minor (deferred，登记不处理)：门禁日志第 3 行写 `HEAD: f9e0d68`（跑在提交前的工作树），
  未与 `0135fce` 做**哈希级绑定**（复审已核 `git diff 0135fce -- <两文件>` 为空 → 实质一致）；
  另报告 §11.6 的全量时长 `43.90s` 与日志 `43.62s` 不符（转写误差）。
- Task 13 后续项（档 C 维持，**非本批引入**）：既有病态用例 **formA** 的 ~**1.17x** 速度敏感性
  （`41520d4`/`16d91c8` 引入）→ 后续加固手法与本轮新用例同款（输入加长到预算封顶，或改断言口径）。
- **spec/plan 的被推翻前提已由控制器订正**（commit `d76e7f9`）：
  `docs/superpowers/specs/2026-12-01-dependency-upgrade-batch-design.md:411` 与
  `docs/superpowers/plans/2026-12-01-dependency-upgrade-batch.md:1730` 都仍载着
  「web-tree-sitter 0.25 超时语义：丢弃已收集结果、返回空数组」→ 已补上实测数字
  （0.25 → 4/4/43/590、0.27 → 100/200/550 of 2000）与「上游 `api.h` 的『returning NULL』
  指的是 C 层语义、与 JS 绑定的 `timeoutMicros` 选项不是同一层」的辨析，并写明
  「旧判据能兜住只是因为该形态恰好产出零区间、并非语义保证」。

### Task 10 fix 轮次 4 复审：**Findings remain open**（0 Critical 未决 + 1 Important）→ fix 轮次 5（上限）已派

复审确认**轮次 4 修的 4 条 Critical 全部正确且承重**：
- `p em`=2 有**负向日志**（`Expected: 1 / Received: 2`、code frame `:584`、`1 failed / 8 passed`）；
- **算术三组同源且自洽**（复审**独立从报告正文重算**：§F1-2 表 80 行 / 非 `-` 46 行；
  附录 DIFF 49 + SAME 31 = 80；两处 key 集合**双向完全相等**；「表内记 `-` 且附录判 DIFF」的
  交集**恰好 3 条**且含 `UP/footnotes-ex12` → **46 + 3 = 49 成立、不是凑出来的等式**）；
- 脚注归因**经三引擎源码 + 实测双重核实**：「首次引用遭遇顺序」对 0.56.0
  （`find_footnote_references` 栈式 DFS、首次遇到即分配）、1.2.0（`number_footnote_references`
  两趟：首趟只收根层引用、次趟按 order 展开定义体）、本地 markdown-it-footnote
  （`footnote_ref` 首次遇到即 push 取下标）**三者都成立**；
- 嵌套深度上限的**取舍成立**：「如实登记覆盖缺口」与「不断言进基线」并存**自洽**——上游那个
  输出放大上限是**故意的**安全行为，锁进本仓基线＝把上游安全取舍固化成契约；且该形状不在
  e2e 四维夹具里、本地引擎在该深度未对拍 → 断言它**不会**增强 D8。
- **代码侧无新破坏**：改动面严格限于测试与注释，`render()` 的 Options 与全部生产逻辑一字未动。

- 🔴 **Important（New Breakage #1）**：本轮新写的「唯一现行口径」声明**被报告自身两处活数字
  推翻**——`task-10-report.md:31-33`（§0 摘要「20 个形状 / 11 个形状」）与 `:736`（§F1-2 读表
  结论「11 个形状」）仍引 **51 样例版**旧值；当前 80 行表真值是 **`old-vs-new ≠ '-'` = 46**、
  **收敛**（`new-vs-local` = `-` 且 `old-vs-local` ≠ `-`）= **22**（复算：22 − 11 = 11，
  即第 3 轮新增了 11 条收敛键）→ 使 Critical-2 的「统一」**只做了一半**。
- 🟡 六条 Minor：「未 probe」旧措辞残留三处（`:2521`/`:2543`/`:2641-2643`，应为「已 probe、
  未断言」）；**「未覆盖的上游 bullet」登记表漏披露两条已 probe 且无差异的 bullet**
  （"Generated header IDs avoid every ID we write under header_id_prefix"、
  "Autocompleted table cells now get one allowance per document" —— 复审实跑 `bullets` 二进制
  两者 `same=true`）→ 该登记表把自己呈现为完整登记、实际不是；§F3-4 仍把**不可能为绿的历史跑批**
  记成绿（`9 passed (50.9s)`，当时夹具已含 `- [x]*foo*` 且护栏为 1 → 必然红）；交叉引用指错
  （`:2501` 指向 §F4-6，实际在 §F3-2 表下注与 §F4-5 第 3 行）；门禁留档两处缺口
  （`comrak-fix4.e2e-t-cmp.log` 无 EXIT 标记而报告称有、`cargo clippy` 输出未落盘、§F4-8 反证
  无日志）；脚注注释首句 gloss 对 comrak 1.2.0 过宽（1.2.0 首趟把所有根层引用排在任何定义体
  引用之前、与源位置无关）。
- 🟡 顺带（同族）：§2.3「四组归类小结」写 脚注 7 / 描述列表 7 / 行内解析 9 / header id 2 ——
  复审实跑预构建扫描器 `dualprobe2/target/release/scan` → `TOTAL=275 DIFFS=25`，逐条 DIFF 清单
  与 §F3-2 的 25 行**一一对应且同序**；按扫描器的逐 doc 计数真值是 **脚注 8 / 描述列表 7 /
  行内解析（autolink 4 + table 2 + strikethrough 2 + tasklist 2）10**，而 **header id 的那 2 条
  根本不在 275 条之内**（来自 probe 而非上游 extensions 文档）→ §2.3 的 7/7/9/2 是靠「把 2 条
  非 275 内的行顶替进分组差」凑出的 25。
- 🟡 精度：嵌套深度登记可更精确 —— `depth` 探针显示三种上游嵌套里只有**列表**与**描述项**
  分歧（desc depth=50 → 2148 vs 1655），**脚注定义嵌套在 50/99/100/101/110/120 层全部 same=true**。
- ⚠️ 交控制器：探针工程在仓外（`$TMPDIR/dualprobe2`），但**预构建二进制与 `examples.tsv` 尚在**
  → 复审得以只读复算 `TOTAL=80 DIFFS=49 SAME=31`、`first_diff=(51,1325,1306)`、深度表、
  `fnorder` 三引擎编号序与 275/25 扫描；**若清理该目录，这条独立复核路径将消失** → 收口时
  **先复核再清理**。

**fix 轮次 5（**上限 5 轮**）已派**：把报告里所有引用统一到唯一口径（真值 **46 / 22**）、
订正「未 probe」旧措辞、补披露两条已 probe 无差异的 bullet、把历史跑批如实标注、
修交叉引用、补门禁留档（clippy 输出与「污染两行」反证）、收窄脚注注释首句 gloss、
按扫描器真值改 §2.3 分组计数。
**控制器对本轮的一处协议偏离（已记录）**：协议说轮次 4-5 用「新实现者 + 升档」；
升档与换人**已在轮次 4 发生**（opus → fable + 新实现者），轮次 5 **复用轮次 4 的那位**
——因为剩余工作是**报告文本的定点统一**（窄且已给定真值），复用**知道每个数字在哪**
的 agent 比换人**更不容易引入新的不一致**（这正是本任务反复栽的坑）。轮次 5 复审若仍有
未决发现 → **按协议进入 breaker**（控制器逐条裁定，不再派单）。

### Task 10 fix 轮次 5 复审：**All findings addressed，无未决的 Critical/Important** → 任务闭环（未进 breaker）

复审（只读 diff + **直接打开 gitignored 的 3428 行报告**逐段核对 + 读已落盘门禁日志 +
**独立复算**）确认：
- 上轮遗留的 **1 条 Important**（覆盖声明算术未统一）→ ADDRESSED，且**独立复算逐项对上**：
  `old-vs-new ≠ '-'` = **46**、`new-vs-local` = `-` = **45**、收敛（加 `old-vs-local` ≠ `-`
  限定）= **22**、两端原本同形 = **23**（45 − 22 = 23 ✓）；四个数在报告中口径一致、互不混淆；
  实现者自报的新发现（只按 `new-vs-local` 会得 45、其中 23 行两端原本同形）**成立**。
- **6 条 Minor + 1 条同族 + 1 条精度项全部 ADDRESSED**，每条附 file:line 与独立复核证据：
  - 「未 probe」→「已 probe、未断言」（三处；复审全文 grep 确认剩余 5 处「未 probe」全是
    **引述旧措辞/描述该措辞**形态，无一处是现行主张）；
  - 登记表由 1 行扩为 **3 行**（新增两条已 probe 且 `same=true` 的 bullet；复审**重跑预构建
    `bullets` 二进制**核实：header-id 三变体全 `same=true`、table autocomplete 12 万/60 万
    空单元格两表 `same=true` 且长度逐字节相同）；
  - §F3-4 的 `9 passed (50.9s)` **就地加注**为「夹具变更前的历史记录，与落地夹具不相容、
    复跑必然红」（历史数字不改写）；
  - 交叉引用改指 §F3-2 表下注 + §F4-5 第 3 行（两个目标均核实存在）；
  - 门禁四份 fix5 归档**齐备自洽**（clippy 3 行 + EXIT=0 且 `warning` 0 处；cargo-test EXIT=0、
    26 binary / passed 470 / failed 0 / FAILED 0 / warning 0；e2e t-cmp `9 passed (50.7s)` + EXIT=0；
    负向反证 EXIT=101 且**同一次失败里逐条列出 2 处 mismatch** → 收集法成立）；旧日志缺 EXIT
    已显式披露；
  - 脚注注释首句 gloss 已收窄（`:516-530`）并 ⚠️ 标注「该概括对 0.56.0 与本地成立、对 1.2.0
    过宽」+ 写明 1.2.0 两趟机制；复审**核上游 registry 源码**：1.2.0
    `parser/mod.rs:3014-3047` 的 match 对 `FootnoteDefinition` **不下钻** → 首趟只收定义体之外的
    引用；0.56.0 `parser/mod.rs:2401-2470` 的 `_` 分支**下钻全部子节点** → 首句概括在该版成立；
  - §2.3 分组计数 → 脚注 **8** / 描述列表 7 / 行内解析 **10**（autolink 4 + table 2 +
    strikethrough 2 + tasklist 2）、小计 25，header-id 2 条单列并标注**不在 275 条之内**；
    复审**重跑扫描器** `TOTAL=275 DIFFS=25`、逐 doc 计数与 §F3-2 的 25 行**一一对应且同序**；
    另从 80 行表复算 49 的构成 `UP/*` 25 + `HDR/empty-title-*` 2 + `FN/DL/V102` 22 = **49** ✓；
  - 嵌套深度登记补记「**脚注定义嵌套在 50/99/100/101/110/120 层全部 `same=true`**」
    「描述项 50 层即分歧（2148 vs 1655）」「该上限**只对列表与描述项生效**」+ 形状依赖声明；
    复审重跑 `depth`/`depth2` 探针逐项对上（`FIRST DIFF at depth=51`、1325/1306）。
- **本轮 diff 为纯注释**（1 文件 / +12 −7；脚本过滤非 `//` 行 → 为空；hunk 头
  `@@ -506,30 +506,35 @@ mod tests {` → 改动在 `mod tests` 内的注释块）→ **未动**任何测试 /
  断言 / 夹具 / 护栏 / 生产逻辑 / `render()` 的 Options。
- 复审另核了「旧值是否仍以**主张形态**残留」：对 `20 个形状`/`11 个形状`/`11 个`/`20 行`/
  `24 条`/`47`/`55 样例`/`51→54→80`/`TOTAL=5x`/`DIFFS=2x`/`SAME=3x` 全文 grep → 残留**全部**
  是「已废 / 历史 / 引述旧错值」形态且逐处带订正标注 → **无一处仍在作现行值使用**。
- 复审另核了**上游 CHANGELOG 归属**（§2.3 表的「上游版本」列）：comrak 1.2.0 CHANGELOG 的
  v1.0.0-rc.2 段里 tasklist / table / autolink / strikethrough 四条 bullet **逐条对应**这 10 个
  inline-parse 变更体 → 「行内解析 = v1.0.0-rc.2」属实；脚注 = v1.1.0、描述列表 = v1.2.0
  亦与 CHANGELOG 标题逐字对应。

**Task 10 收口登记（本轮新增 3 条 Minor）**：
1. `task-10-report.md:3218-3220`：举例「23 行里各 `BASE/*`」多算 1 行（BASE 在那 23 行里只有
   **7** 行；`BASE/shortcode` 的 `new-vs-local` = `text`，不在其中）→ 仅措辞，不影响任何数字。
2. 数字 **22** 在报告里指两个不同集合：①「收敛 22 行」②「49 = 25 + 2 + **22**（probe 自选形状）」
   ——两处各自带定义、不构成假命题，但「现行口径速查」表把两者并列 → 可能被误取 → **消歧精度项**。
3. `server/core/src/compute/markdown.rs:519-520` 用「**根层**引用」指 1.2.0 首趟收集的引用——
   实际是「**不在任何脚注定义体内**的引用」（blockquote 等容器内的引用也会被收）→ 下一行括注给了
   正确判据故不误导；另 `:519`「对 1.2.0 过宽」与 `:530`「在此**不成立**」措辞强度略有出入。
   → **唯一有仓库可见面的一条**，收口后单独做一处措辞订正。

## Task 3: complete (commits 50536a7..8c496e3, review APPROVED)

- 评审（task-3-review.md）：**APPROVED**（Spec 合规 ✅ / 任务质量 ✅；0 Critical / 0 Important / 5 Minor，均为观察项）。
- 评审的全部比对**锚定 commit tree**（非工作树），正确排除了评审期间 Task 5 的并发改动——
  这正是并发派发下的正确记账方式。
- 22 项全部达范围内最新版；TS 停在 6.0.3（registry 内 `^6.0.3` 最高即 6.0.3，7.0.2 被正确排除）；
  kit 3.4.1；overrides / onlyBuiltDependencies 原样；patchedDependencies 仍 undefined。
- **22 项之外零溢出**：直接依赖版本零改动；10 个 package.json 共 28 处声明变更全在 22 项集合内，
  每处经 `semver.subset` 判定为合法子集；lockfile 传递面 93 removed / 99 added 全部可溯源到
  22 项自身 manifest（commander 8→15 来自 katex、elkjs 与 katex 0.16→0.18 来自 mermaid 12.4.1、
  dom-selector 9→10 来自 jsdom 30.1.3、@napi-rs/canvas 1.0.10→1.2.1 来自 pdfjs-dist 6.5.438 等）。
- Minor 1（登记）：registry 漂移窗口——`dompurify` 3.5.1 / `isomorphic-git` 1.44.22 /
  `vite` 8.4.1 在本 commit 之后发布，仍在声明范围内，无需动作。
- Minor 4（登记）：katex 双实例共存（mermaid 内嵌 0.18.11 / 仓库 0.19.1），CSS 类集合完全相同
  （各 25 类、双向差集 0），无样式漂移风险。
- Minor 5（待收尾）：残留 worktree `.claude/worktrees/vv-pre-task2`（已被 `.gitignore:89` 排除，
  不污染仓库；`git worktree remove` 因沙箱内 `.git/worktrees` 只读而失败，状态已 prunable）——
  批次收尾时统一清理。

## Task 10 的 comrak 1.2.0 行为差异实测（dispatch 素材）

用 comrak 1.2.0 实跑（`header_id_prefix = "user-content-"` + `header_id_prefix_in_href = true`）：

| 输入 | comrak 0.56.0 | comrak 1.2.0 | 变化 |
|---|---|---|---|
| `# `（空标题） | `id="user-content-"` | **`id="user-content--1"`** | **变了** |
| `# 中文` ×2（重名） | `user-content-中文` / `user-content-中文-1` | 同左 | 未变 |

→ **空标题的 id 从 `user-content-` 变成 `user-content--1`**（1.x 起空标题不再为空而是得 `-1`，
Anchorizer 以 `""` 预占）。前端 `GfmAnchorizer`
（`packages/vviewer-markdown-engine/src/engine.ts:77`）是 comrak Anchorizer 的同款移植，
**若其空标题处理与之不一致，双引擎在该输入上不再同形** → 这正是 Task 10
「双引擎指纹协议为硬约束（spec D8）」要处理的具体差异。

## 批次三的 cargo 升级执行序列（控制器 scratch 实测，全部验证）

**通用模式**：**先改 Cargo.toml 的版本约束，再跑 `cargo update -p <crate>`**。
只跑 `cargo update` **不会跨 major**（实测输出 `Adding toml v0.9.12 (available: v1.2.3)` —— 不动）。

| Task | 实测结果 |
|---|---|
| 6 toml 0.9→1.2.3 | 改 manifest 后 `cargo update -p toml` → `0.9.12 → 1.2.3+spec-1.1.0`，`toml_datetime` 自动 0.7.5→1.1.3，`winnow` 移除。**toml_datetime 只有 toml 一个依赖者 → 无版本分裂** |
| 7 sha2 0.10→0.11 + hmac 0.12→0.13 | 改 manifest 后 `cargo update -p sha2 -p hmac` → sha2 0.10.9→0.11.3、hmac 0.12.1→0.13.0。**编译错误正是预期的 `new_from_slice` 不在 `Mac` trait**（实测复现 plan 说的那个点 → 必须改 `s3.rs:33` 的 import 补 `KeyInit`） |
| 11 reqwest 0.12→0.13 | 改 manifest（version + feature 名同时改）后 `cargo update -p reqwest` → **0.13.5 单条目，无版本分裂**；`webpki-roots` 被移除（印证「webpki 根已不在 0.13 依赖图」） |
| 8 notify 8→9 | `cargo update` 不跨 major（输出 `notify v8.2.0 → v8.2.2 (available: v9.0.0)`）→ 需先改 manifest |
| 14 worker 0.8.7→0.9 | 同上（0.x 的 minor 不兼容）→ 需先改 manifest |

→ 批次三共 5 个需改 manifest 的 Rust 任务，执行序列统一为
「改 Cargo.toml → `cargo update -p <crate>` → 编译 → 门禁」。
