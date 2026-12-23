# 发布双版本、grammar 许可合规、server 动态库与 VSCode 补齐 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付联网/离线双版本 Release 资产、vsix 进 Release、GPL 可选 grammar 包与完整许可履约、server 主体 + grammar 动态库自动回退，并补齐 VSCode 扩展遗漏的渲染器/主题/序列化器特性。

**Architecture:** 许可证分类由 `grammar-policy.json` 单源驱动，`gen-licenses` 生成全文/索引/core manifest；`pack-npm` 按 class 拆 core 与 GPL 包；server 把 tree-sitter 编译与高亮计算迁入独立 cdylib，经 C ABI + `libloading` 加载并在缺失时降级；VSCode/web 按 `online|offline` 构建变体共享同一代码，离线资产由 `tools/offline-assets` 构建期获取并随包；发布编排在 `release.yml` 聚合（含 vsix reusable workflow 与 publish-npm 解析版本）。

**Tech Stack:** Node ESM + vitest、TypeScript/Svelte 5（runes）、Rust/Cargo（axum、libloading）、GitHub Actions。

**Spec:** `docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md`

## Global Constraints

- 所有实现必须服从 spec 的裁决：manifest 301 条（296 wasm + 5 无 wasm 缺口 djot/gitcommit/ink/nim/wit 归 core）；core=289（wasm core 284）/ gpl=11（blueprint、jinja2、jq、hare、drools、vala、spade、gas、prolog、slint、nginx）/ exclude=1（groovy）；copyleft 不得进入主资产、server 主二进制与 grammar 库、web-dist、vsix、桌面安装包、Pages。
- 许可全文要求覆盖全部 JS/Rust 运行时依赖 + grammar + helix queries + 离线引擎/foreign 资产；GPL 可选包源码交付按 GPLv3 §6(d) / 同 Release 资产，MPL 按许可全文 + 固定 commit 源码说明 + 修改补丁。
- 体积硬门限（超限即红）：online vsix ≤ 50 MiB；offline vsix ≤ 500 MiB；online web-dist ≤ 40 MiB；offline web-dist ≤ 500 MiB；server 主二进制 ≤ 80 MiB；grammar 库 ≤ 300 MiB；offline server 单包 ≤ 600 MiB；online 桌面 ≤ 150 MiB/个；offline 桌面 ≤ 600 MiB/个；GPL 可选 npm 包（含源码）≤ 50 MiB；单产物许可目录 ≤ 10 MiB。
- VSCode offline 扩展 ID 必须为 `bhxch.vviewer-vscode-offline`（显示名 `VViewer Offline`）；online 保持 `bhxch.vviewer-vscode`。
- server：grammar 库加载成功自动启用 `compute-highlight` 与 `/api/compute/highlight`；缺库/坏库/ABI 不匹配只告警不退出；`--compute` 仍只管 markdown/diagram；旧客户端兼容判据保留。
- Svelte 代码一律 runes（禁 legacy/`svelte-ignore` 绕过）；新增 UI 文案走 i18n 目录；不改动 `.claude/`、生成物不入库。
- TypeScript 测试用 vitest；Rust 测试用 `cargo test`；工作区测试按任务给出的最小范围运行，最终收口跑全量门禁。
- 所有 commit 遵循 Conventional Commits，中文正文；中间 commit 保留。不推送。

## Review Focus

1. **online vsix 的 CDN 版本与 `publish-npm` 不一致** → 404 静默无高亮：由 Task 17 的 release wiring 测试断言使用 `publish-npm` outputs 的 `version`/`packages`，`NPM_SCOPE` 未配置时构建 fail-fast。
2. **grammar 库缺失/损坏/ABI 不匹配导致 server 崩溃或误宣告**：由 Task 6/7 测试覆盖启动成功、health 无 `compute-highlight`/`computeLanguages`、markdown/diagram `--compute` 仍可用、auto 回退本地。
3. **copyleft grammar 泄漏进主产物或 server 库**：由 Task 1/3/5/7 的内容扫描/过滤测试断言 core manifest 与所有 core 包不含 11 个 gpl 语言与 groovy。
4. **离线资产缺失/断网时渲染崩溃或挂起**：由 Task 10/12/13/15 测试覆盖 hljs/源码块/错误卡回退与无外网请求。
5. **运行时依赖与 MPL/GPL 许可文本缺项**：由 Task 2/3 的 check-notices 硬门禁、license bundle 与 source manifest 测试覆盖。

---

### Task 1: grammar 策略、审计落库与许可生成物

**Files:**
- Create: `tools/grammar-builder/grammar-policy.json`
- Modify: `tools/grammar-builder/gen-licenses.mjs`
- Create: `tools/grammar-builder/test/gen-licenses.test.ts`

**Interfaces:**
- 策略 JSON：`{ schemaVersion: 1, policies: [{ grammar, class: 'core'|'gpl'|'exclude', license?, reason? }] }`，覆盖全部 301 个 manifest 语言（core 289 / gpl 11 / exclude 1，名单按 spec §5.1）。
- `gen-licenses.mjs` 导出 `loadPolicy(policyPath)`、`validatePolicy(policy, manifestNames)`（缺条目/重复/未知 class 抛错）与 `buildLicenseArtifacts({ sourcesDir, manifestPath, policyPath, outRoot })` → `{ index, coreManifest }`。
- 产物：`server/GRAMMAR_LICENSES.md`（含 class 列）、`server/grammar-licenses/<lang>/LICENSE`（真实许可文本，缺失回退 canonical 文本并记录）、`server/grammar-licenses/index.json`、`server/grammars-core-manifest.json`（仅 core 的 manifest，结构同原 manifest）。

- [ ] Step 1: 写失败测试：fixture manifest 4 语言（core/gpl/exclude/缺 policy），断言 `validatePolicy` 缺条目抛错、`buildLicenseArtifacts` 的 coreManifest 排除 gpl/exclude、LICENSES 文本复制且 index 含 class/license。
- [ ] Step 2: 运行 `pnpm vitest run tools/grammar-builder/test/gen-licenses.test.ts`，确认因导出缺失/功能缺失失败。
- [ ] Step 3: 写入 `grammar-policy.json`（全部 301 条按 spec 审计结果）并实现上述导出与 CLI 写盘（保持原 CLI 行为，增量生成新产物）。
- [ ] Step 4: 运行同测试 + `node tools/grammar-builder/gen-licenses.mjs`（本机已有全量源树）确认产物生成且 core manifest 计数 289。
- [ ] Step 5: `git add` 策略/脚本/测试并 commit：`feat(grammar): 许可证分类策略与 core manifest 生成`。

### Task 2: 全量运行时依赖许可采集、check-notices 硬门禁与 MPL 文本

**Files:**
- Create: `tools/license-bundle/license-bundle.mjs`
- Create: `tools/license-bundle/test/license-bundle.test.ts`
- Modify: `tools/check-notices/check-notices.mjs`、`tools/check-notices/test/check-notices.test.ts`
- Create: `packages/vviewer-highlight/assets/MPL-2.0.txt`
- Modify: `packages/vviewer-highlight/assets/LICENSE-README.md`、`THIRD_PARTY_NOTICES.md`

**Interfaces:**
- `collectJsLicenseEntries({ lockPath, repoRoot })` → `Array<{ name, license, files: string[] }>`（运行时依赖闭包，按 `node_modules/<pkg>` 找 LICENSE/LICENCE/COPYING/LICENSE.md）。
- `collectRustLicenseEntries({ metadataPath })` → `Array<{ name, version, license, files: string[] }>`（读取 `cargo metadata` JSON 的 package manifest_path 同目录许可文件）。
- `writeLicenseBundle({ outDir, js, rust, extras })`：写 `js/<pkg>/<license-file>`、`rust/<crate>/<license-file>`，并把 extras 目录合并进 `outDir`；缺许可文件的条目抛错列名。
- CLI：`node tools/license-bundle/license-bundle.mjs --out <dir> [--rust-metadata <json>] [--extra <dir>]...`。
- `check-notices.mjs` 增加 `main({ strict })` 与 `--strict`（缺登记 exit 1）；`--emit-bundle <dir>` 调 license-bundle 采集 JS 并写盘。

- [ ] Step 1: 写失败测试：fixture lock + 临时 node_modules 两包（一致/缺 LICENSE），断言 collect 与 write 输出结构、缺 LICENSE 抛错；check-notices `strict` 对缺登记返回非零；`MPL-2.0.txt` 存在且 `LICENSE-README.md` 引用本地文本。
- [ ] Step 2: 运行两个 vitest 文件确认失败。
- [ ] Step 3: 实现 license-bundle 与 check-notices 改造；添加 Tracked 的 `MPL-2.0.txt`（helix 仓 LICENSE 全文，原文拷贝）并更新 `LICENSE-README.md`；`THIRD_PARTY_NOTICES.md` 增补许可政策允许 CC0-1.0/Unlicense/Apache-2.0 WITH LLVM-exception/Artistic-2.0，并标注全文随产物 `licenses/` 分发。
- [ ] Step 4: 运行 `pnpm vitest run tools/license-bundle tools/check-notices` 与 `node tools/check-notices/check-notices.mjs --strict`（预期成功）。
- [ ] Step 5: commit：`feat(license): 运行时依赖许可全文采集与严格 notices 门禁`。

### Task 3: pack-npm core/GPL 拆包与许可/源码随包

**Files:**
- Modify: `tools/grammar-builder/pack-npm.mjs`、`tools/grammar-builder/GRAMMARS-NPM-README.md`
- Modify/Extend: `tools/grammar-builder/test/pack-npm.test.ts`

**Interfaces:**
- `resolvePathsFrom()` 新增读取 `VV_NPM_PACKAGE_CLASS`（`core` 默认 | `gpl`）、`VV_NPM_LICENSES_DIR`（默认 `server/grammar-licenses`）、`VV_NPM_CORE_MANIFEST`（默认 `server/grammars-core-manifest.json`）、`VV_GRAMMAR_SOURCES`（GPL 源码根）。
- `packNpm` 按 `class` 过滤 manifest：core 不含 gpl/exclude；gpl 仅 gpl 语言且不拆分（`VV_NPM_SPLIT` 对 gpl 忽略/拒绝），产物顶层含 `LICENSES/`；gpl 额外含 `SOURCE/<lang>/`（从 sourcesDir 复制该语言整树）、`SOURCE/BUILDING.md`（build.mjs/gen-licenses.mjs/cxx-runtime-shim.cc 路径、tree-sitter-cli/wasi-sdk/binaryen 版本来源）、`SOURCE-MANIFEST.json`（wasm sha256 ↔ 源码 ↔ 上游 URL/commit ↔ license）。
- core 包 files：`grammars`、`queries`、`GRAMMAR_LICENSES.md`、`LICENSES/`、`THIRD_PARTY_NOTICES.md`、`LICENSE-README.md`、`MPL-2.0.txt`（包内路径固定）；GPL 包 files 为上述 + `SOURCE`、`SOURCE-MANIFEST.json`；`contentHash` 覆盖全部文件。
- GPL 包名由 `VV_NPM_PACKAGE_NAME` 传入（如 `@bhxch/vviewer-grammars-gpl`），package.json `license: 'SEE LICENSE IN LICENSES/README.md'`。

- [ ] Step 1: 写失败测试：fixture（3 wasm：2 core + 1 gpl；policy/index/许可证目录/源树）调 core 模式断言产物不含 gpl、含 LICENSES；调 gpl 模式断言含 SOURCE/LICENSE/SOURCE-MANIFEST 且 package.json files 正确；gpl + `VV_NPM_SPLIT=1` 抛错。
- [ ] Step 2: 运行测试确认失败。
- [ ] Step 3: 实现 class 过滤、许可复制、SOURCE/MANIFEST 生成与 package 元数据；更新 README 说明两包布局。
- [ ] Step 4: 运行 `pnpm vitest run tools/grammar-builder/test/pack-npm.test.ts` 通过（real 用例按现有环境运行）。
- [ ] Step 5: commit：`feat(grammar): npm grammar 包按 core/GPL 拆分并随包附许可与源码`。

### Task 4: pack-packages 许可文本随源码包分发

**Files:**
- Modify: `tools/pack-packages.mjs`
- Create: `tools/pack-packages.test.ts`（若根 vitest 配置纳入；否则 `tools/pack-packages/test/pack-packages.test.ts`，按仓库工具测试目录规范二选一并保持一致）

**Interfaces:**
- `buildPackageManifest`/打包产物（现有函数）在 dist 根复制 `THIRD_PARTY_NOTICES.md`、`LICENSES/`（若仓库生成目录存在，含 `js/` 与 `highlight MPL`），`package.json` files 白名单包含新增项。
- highlight 包经 `assets/` 整目录自动带 `MPL-2.0.txt`；测试断言 `dist/assets/MPL-2.0.txt` 与 `dist/assets/LICENSE-README.md` 存在。

- [ ] Step 1: 写失败测试：临时包 fixture 含 assets MPL 文本，运行打包后断言 dist 含许可文件与 files 字段。
- [ ] Step 2: 运行测试确认失败。
- [ ] Step 3: 实现许可复制与 files 扩展。
- [ ] Step 4: 运行测试通过。
- [ ] Step 5: commit：`feat(packages): 源码包随附 MPL 与第三方许可文本`。

### Task 5: server grammar-lib 新 crate（纯高亮引擎 + C ABI）

**Files:**
- Create: `server/grammar-lib/Cargo.toml`、`server/grammar-lib/build.rs`、`server/grammar-lib/src/lib.rs`、`server/grammar-lib/src/queries.rs`、`server/grammar-lib/src/highlight.rs`
- Modify: `server/Cargo.toml`（workspace members）

**Interfaces:**
- 包名 `vviewer-grammar-lib`，`[lib] crate-type = ["cdylib", "rlib"]`；build.rs 读取 `../grammars-core-manifest.json`（缺失 panic 指向 `node tools/grammar-builder/gen-licenses.mjs`）编译 grammar，queries 源仍为 `packages/vviewer-highlight/assets/queries`。
- 纯函数：`pub fn run_highlight(lang: &str, text: &str) -> Result<HighlightResponse, CoreError>`、`pub fn supported_languages() -> Vec<&'static str>`；`HighlightResponse { intervals: Vec<[u64;3]>, captures: Vec<String>, base_line: u64 }`（UTF-16 转换保留现实现）。
- C ABI（`#[no_mangle] extern "C"`）：`vv_grammar_abi_version() -> u32`（=1）、`vv_grammar_supported_languages() -> *mut c_char`（JSON 数组）、`vv_grammar_highlight(req_json: *const c_char) -> *mut c_char`（请求 `{"lang","text"}`；成功同 HighlightResponse JSON，失败 `{"error":{"code","message"}}`）、`vv_grammar_free(ptr: *mut c_char)`。

- [ ] Step 1: 写测试：`abi_version_is_1`、`supported_languages_excludes_copyleft`（断言不含 drools/gas/prolog/slint）、`highlight_rust_returns_intervals`、`ffi_roundtrip_json`。
- [ ] Step 2: 运行 `cargo test -p vviewer-grammar-lib` 确认因 crate 不存在失败。
- [ ] Step 3: 创建 crate，从 `server/core/src/compute/{queries,highlight}.rs` 迁入纯逻辑（去掉 HTTP/cache/path 部分），实现 C ABI 与 JSON 编解码（malloc/free 成对）。
- [ ] Step 4: 运行 `cargo test -p vviewer-grammar-lib` 通过。
- [ ] Step 5: commit：`feat(server): grammar 动态库 crate 与 C ABI 高亮接口`。

### Task 6: server 主程序 grammar 库加载器、CLI 与配置

**Files:**
- Create: `server/src/grammar_lib.rs`
- Modify: `server/src/main.rs`、`server/src/config.rs`、`server/src/assembly.rs`、`server/Cargo.toml`（加 `libloading` 依赖）
- Create: `server/tests/grammar_lib_loader.rs`

**Interfaces:**
- `pub trait GrammarBackend: Send + Sync { fn supported_languages(&self) -> Vec<String>; fn highlight(&self, lang: &str, text: &str) -> Result<HighlightResponse, GrammarLibError>; }`
- `pub struct LoadedGrammarLib`（`libloading::Library` + 函数表，检查 ABI=1）；`pub fn load_grammar_lib(explicit: Option<&Path>, env_value: Option<&str>, exe_dir: &Path) -> Option<Arc<dyn GrammarBackend>>`。
- 查找顺序：explicit（CLI/配置文件）→ `VV_GRAMMAR_LIB` → exe_dir 下候选名：`libvviewer-grammars.so`、`libvviewer_grammars.so`、`libvviewer-grammars-linux-x86_64.so`（macOS `.dylib`/`vviewer-grammars.dll`/`vviewer_grammars.dll` 对应变体）。缺失/加载失败/ABI 不匹配返回 None 并 `tracing::warn!`，含路径与原因。
- CLI `Serve` 增 `--grammar-lib <PATH>`；`FileConfig` 增 `grammar_lib: Option<String>`、`ResolvedConfig` 同名字段，合并优先级 CLI>文件>env。

- [ ] Step 1: 写失败测试：候选路径优先级单测；不存在路径返回 None；环境变量空串与错路径返回 None。
- [ ] Step 2: 运行 `cargo test -p vviewer --test grammar_lib_loader` 确认失败。
- [ ] Step 3: 实现 loader、CLI/config 接线（只解析与构造 handle，不改路由）。
- [ ] Step 4: 运行测试通过；`cargo check -p vviewer --all-targets`。
- [ ] Step 5: commit：`feat(server): grammar 库运行时加载与 CLI/配置入口`。

### Task 7: server 高亮路由切到动态库、健康宣告拆分与 core 去 tree-sitter

**Files:**
- Create: `server/src/highlight_route.rs`（承接原 core highlight 的请求校验、path guard、range、cache、timeout；调用 `Arc<dyn GrammarBackend>`）
- Modify: `server/src/routes/compute.rs`、`server/src/routes/mod.rs`、`server/src/state.rs`、`server/core/src/health.rs`、`server/core/src/state.rs`、`server/core/Cargo.toml`、`server/core/build.rs`（删除或早退不再编 grammar）、`server/core/src/compute/{mod,queries,highlight}.rs`（移除）
- Modify: `server/tests/compute_highlight.rs`、`server/tests/health.rs`；Create: `server/tests/grammar_lib_real.rs`
- Create: `server/core/src/compute` 保留 markdown/diagrams（确认 mod.rs 仅导出它们）

**Interfaces:**
- `CoreState` 新增 `pub grammar_languages: Option<Arc<Vec<String>>>`（默认 None；构造器 `with_grammar_languages(self, langs: Option<Vec<String>>)`）；health：存在 `grammar_languages` → `capabilities += "compute-highlight"`、`computeLanguages = Some(langs.clone())`；`compute` 能力仍由 `state.compute` 决定且不再附带 `computeLanguages`。
- 路由挂载：`/api/compute/highlight` 当且仅当 `AppState` 持有 `grammar_backend`；`markdown`/`diagram` 仍需 `state.compute`；`--compute` 不再控制 highlight。
- `AppState`/装配：启动时调用 `load_grammar_lib`，成功则设 `grammar_backend` 与 `state.core.grammar_languages`（排序后）；失败保持 None；`--compute` 与无库可并存。
- 旧 core highlight/queries/tree-sitter 依赖（`tree-sitter*`）从 `server/core` 与主 crate 移除；`run_highlight` 调用经 backend 传入 `{lang,text}`；backend 返回错误映射现有 400/413/504 语义。

- [ ] Step 1: 写失败测试：fake backend（5 行响应）下 `/api/health` 含 `compute-highlight` + 排序 computeLanguages；无 backend 时缺两者；`--compute` 无库 markdown/diagram 仍 200；有库时 `POST /api/compute/highlight` 200；坏库/无库 auto 路由返回 404 且服务启动成功；health 旧 `compute` 断言更新。
- [ ] Step 2: 运行 `cargo test -p vviewer --test health --test compute_highlight` 确认失败。
- [ ] Step 3: 实现路由/健康/装配改造，删除 core 的 tree-sitter 编译与依赖；`grammar_lib_real.rs` 设为 `#[ignore]` 或环境变量门控（`VV_GRAMMAR_LIB` 存在时用真实 cdylib 断言 highlight 输出与 grammar-lib crate 一致）。
- [ ] Step 4: 运行 `cargo test -p vviewer --test health --test compute_highlight --test grammar_lib_loader`（不含 real 或设环境变量跑通）；`cargo check --workspace --all-targets`。
- [ ] Step 5: commit：`refactor(server): 高亮计算切 grammar 动态库并拆分健康能力`。

### Task 8: 前端高亮能力判据拆分（兼容旧服务端）

**Files:**
- Modify: `apps/web/src/lib/serverCapsCache.ts`、`apps/web/src/lib/highlightRouter.ts`、`apps/web/src/lib/highlightClient.ts`
- Modify: `apps/web/src/lib/serverCapsCache.test.ts`、`highlightRouter.test.ts`、`highlightClient.test.ts`

**Interfaces:**
- `serverCapsCache.ts` 导出 `hasHighlightComputeCapability(capabilities: string[], computeLanguages: string[]): boolean`：`capabilities.includes('compute-highlight') || (capabilities.includes('compute') && computeLanguages.length > 0)`。
- `highlightRouter.routeLargeFileHighlight` 与 `highlightClient.withDebug` 的高亮远程门改用该函数；markdown/diagram/diagrams 仍以 `compute` 判据，不改。

- [ ] Step 1: 写失败测试：新能力 token 单独存在 → true；旧服务端 `compute` + 语言表 → true；新服务端有 `compute` 但 computeLanguages 为空/缺失 → false；无 compute → false；highlightRouter auto 在 false 时零远程请求。
- [ ] Step 2: 运行 `pnpm vitest run apps/web/src/lib/serverCapsCache.test.ts apps/web/src/lib/highlightRouter.test.ts apps/web/src/lib/highlightClient.test.ts` 确认失败。
- [ ] Step 3: 实现判据并替换两处门控。
- [ ] Step 4: 运行测试通过；`pnpm --filter web typecheck`（或根 typecheck 最小范围）。
- [ ] Step 5: commit：`feat(web): 高亮远程能力判据独立并兼容旧服务端`。

### Task 9: VSCode 渲染器补齐 A（archive、Office 三件套、diagramFile）

**Files:**
- Modify: `apps/vscode/package.json`（新增依赖：`@bhxch/vviewer-render-archive`、`@bhxch/vviewer-render-foreign`、`@bhxch/vviewer-render-doc` 子路径已有若缺则补；devDependencies 按需）、`pnpm-lock.yaml`
- Modify: `apps/vscode/src/webview/renderers.ts`、`apps/vscode/src/webview/assemble.ts`、`apps/vscode/scripts/collect-extensions.ts`
- Modify: `apps/vscode/scripts/collect-assets.mjs`、`apps/vscode/build.mjs`（libarchive worker 资产采集；`configureLibarchive` 注入）
- Modify: `apps/vscode/test/extensions.test.ts`、`assemble.test.ts`；Create: `apps/vscode/test/rendererParity.test.ts`

**Interfaces:**
- `renderers.ts` 导出 `createVscodeRegistry(deps?: { foreignNestedDispatch?: NestedDispatch; diagramFileRemoteCall?: DiagramFileRemoteCall }): Registry`；`createMvpRegistry()` 保留为 `createVscodeRegistry()` 的兼容别名（selector 脚本与旧测试零改或更新为显式调用）。
- 安装顺序：`createDiagramFileRenderers`（29 型，remoteCall 由 deps 注入）→（Task 10 接 foreign）→ `code` → `markdown` → `html` → `image` → `av` → `pdf` → `docx` → `xlsx` → `pptx` → `hex` → `archive` → `jsonl` → `installFallbackExtensions('code', GENERATED_EXTENSIONS)`。
- `AssetUris` 增加 `libarchiveWorkerUrl: string`；`assemble.ts` 在 webview 启动时调 `configureLibarchive({ workerUrl })`（VSCode 走 asWebviewUri/worker bridge 适配，沿用现有 worker 加载模式）。
- `collect-assets.mjs` 采集 libarchive worker+wasm 至 `dist/webview/assets/libarchive/`（在线/离线同）；`build.mjs` 体积门对 online ≤ 50 MiB / offline ≤ 500 MiB 参数化（env `VV_VSCODE_VARIANT`，Task 13 完整化）。

- [ ] Step 1: 写失败测试：`createVscodeRegistry` 认领 archive（zip/7z/tar.gz）、docx/xlsx/pptx、diagramFile 代表扩展名（mermaid/mmd/graphviz/dot/d2/dbml/bpmn），且与 `collectClaimedExtensions` 输出一致；assemble 注入 `configureLibarchive` 与 diagramFile remoteCall 断言。
- [ ] Step 2: 运行 `pnpm vitest run apps/vscode` 相关测试确认失败。
- [ ] Step 3: 实现渲染器安装、资产采集与 worker 注入；更新 selector 生成脚本。
- [ ] Step 4: 运行 `pnpm vitest run apps/vscode` 与 `pnpm --filter @bhxch/vviewer-vscode build`（本地需 gen:sources/grammar 产物）通过。
- [ ] Step 5: commit：`feat(vscode): 补齐 archive、Office 与 diagramFile 渲染器`。

### Task 10: VSCode foreign 20 组桥接与嵌套附件通道

**Files:**
- Create: `apps/vscode/src/webview/foreignRenderers.ts`（按 web `foreignRenderers.ts` 移植，注入 settings/assetBase/nestedDispatch/i18n，去 `$app`/浏览器 a[download] 依赖）
- Modify: `apps/vscode/src/host/protocol.ts`、`apps/vscode/src/host/webviewPanel.ts`、`apps/vscode/src/webview/dispatchHost.ts`、`apps/vscode/src/webview/assemble.ts`、`apps/vscode/src/webview/renderers.ts`
- Modify: `apps/vscode/test/protocol.test.ts`、`webviewPanel.test.ts`、`extensions.test.ts`；Create: `apps/vscode/test/foreignParity.test.ts`

**Interfaces:**
- `createForeignFileRenderers` 等价的 VSCode 版本：20 组/122 扩展名与 web 表逐字一致；`setDefaultFileViewerAssetBaseUrl` 经 `AssetUris.foreignAssetsBase`（Task 12 远端就绪前的 null 态）注入；worker 资产 URL 使用 asWebviewUri 映射（新增 `foreignWorkerAssetBase` 或在 `foreignAssetsBase` 内布局）。
- 协议新增 `AssetUris.foreignAssetsBase: string | null`；WebviewToHost `{ kind:'save-attachment'; id:number; name:string; bytes:Uint8Array }`，HostToWebview `{ kind:'save-attachment-result'; id:number; ok:boolean; path?:string; error?:string }`；host 用 `showSaveDialog` + `workspace.fs.writeFile`。
- 嵌套附件分派 `NestedDispatch` 在 VSCode 下复用 dispatcher；无渲染器附件走 save-attachment。

- [ ] Step 1: 写失败测试：20 组扩展名 owner 断言；`protocol` 新旧 kind 穷举更新；host save-attachment 成功/取消/错误三路径；assemble 安装 foreign 渲染器。
- [ ] Step 2: 运行 `pnpm vitest run apps/vscode` 确认失败。
- [ ] Step 3: 实现桥接移植与协议通道；更新 selector。
- [ ] Step 4: 运行 `pnpm vitest run apps/vscode` 通过；构建当前环境可通过（资产缺失时 offline collect 后续任务）。
- [ ] Step 5: commit：`feat(vscode): 接入 foreign 20 组渲染器与嵌套附件另存`。

### Task 11: VSCode 主题 JSON 精确注入与 WebviewPanelSerializer

**Files:**
- Modify: `apps/vscode/src/host/protocol.ts`、`webviewPanel.ts`、`extension.ts`、`apps/vscode/src/webview/theme.ts`、`assemble.ts`
- Modify: `apps/vscode/package.json`（`contributes.configuration` 无新增；`activationEvents` 保持）；Create: `apps/vscode/test/themeSerializer.test.ts`；Modify `protocol.test.ts`、`webviewPanel.test.ts`

**Interfaces:**
- `ThemePayload` 增加 `themeJson?: string`（活动主题来自文本主题扩展时由 host 读 `vscode.extensions.getExtension(activeColorTheme.id)` 的 theme path 原始 JSON 文本；否则省略）；webview 经 `validateVscodeTheme` + `tokenColorsToThemeTable`（`@bhxch/vviewer-highlight`）映射，失败回落现有 kind 令牌并 console.warn/report。
- `extension.ts` 注册 `WebviewPanelSerializer`（viewType 与 custom editor 一致）：从 `context.workspaceState` 保存的 `{ documentUri, column? }` 恢复 panel；文档不存在/读取失败时展示占位 HTML（引导重新打开），不崩；面板 dispose 清状态。

- [ ] Step 1: 写失败测试：host 主题读取（mock extensions/activeColorTheme）→ payload 含 themeJson/缺省；webview 非法 JSON 回落 kind；serializer 恢复与文件缺失占位分支。
- [ ] Step 2: 运行 `pnpm vitest run apps/vscode` 确认失败。
- [ ] Step 3: 实现 host/webview/serializer 改造。
- [ ] Step 4: 运行 `pnpm vitest run apps/vscode` 通过。
- [ ] Step 5: commit：`feat(vscode): 活动主题 JSON 精确注入与面板序列化恢复`。

### Task 12: VSCode 在线按需资产通道、缓存与本地 GPL grammar 设置

**Files:**
- Create: `apps/vscode/src/host/remoteAssets.ts`
- Modify: `apps/vscode/src/host/protocol.ts`、`webviewPanel.ts`、`settings.ts`、`apps/vscode/src/webview/assets.ts`、`highlight.ts`、`main.ts`（或分发层）、`dispatchHost.ts`
- Modify: `apps/vscode/package.json`（`contributes.configuration` 增加 `vviewer.code.gplGrammarDir`，type string，default ""）
- Create: `apps/vscode/test/remoteAssets.test.ts`；Modify `protocol.test.ts`、`settings.test.ts`、`webviewPanel.test.ts`、`assets.test.ts`

**Interfaces:**
- Protocol 新增：WebviewToHost `{kind:'ensure-grammar'; id:number; lang:string}`、`{kind:'ensure-foreign-assets'; id:number; package:string}`；HostToWebview `{kind:'grammar-ready'; id; lang; entry:{file;aliases?;base}; grammarsBase:string; queriesBase:string}`、`{kind:'grammar-failed'; id; lang; reason:string}`、`{kind:'foreign-assets-ready'; id; package; base:string}`、`{kind:'foreign-assets-failed'; id; package; reason:string}`；`AssetUris.grammars` 条目允许携带 `base`（`toGrammarTable` 保留 base，worker 已有 `entry.base ?? grammarsBase`）。
- `createRemoteAssetProvider({ globalStorageUri, cdnBases: string[], versionKey: string, foreignBaseUrls: Record<string,string>, fetchImpl?, fs? })`：`ensureGrammar(lang)` 拉各 base manifest（缓存内存）定位条目，下载 wasm 到 `<grammar-cache>/<versionKey>/<lang>/<file>` 与 queries（按 base 推导 queries base）原子写；`ensureForeignAssets(pkg)` 下载该 `@file-viewer/assets-*@3.4.2` 包整树到 `<foreign-assets-cache>/<versionKey>/<pkg>/`；`cleanup(versionKey)` 删除其他版本目录；失败返回 reason。
- `vviewer.code.gplGrammarDir`：host 读该目录 `grammars/manifest.json`（解包 GPL 包布局），把 entries 合并进 `AssetUris.grammars`（条目带 `base=asWebviewUri(dir/grammars)`，queries base 同目录 sibling），默认空=不启用；目录不可读仅 warn 不崩。
- 在线语法缺失时 webview 发 ensure-grammar；hljs 结果与超时回退；离线版不发起远程请求。

- [ ] Step 1: 写失败测试：remote provider mock fetch 下载/缓存/版本失效/失败 reason；protocol 穷举；settings 归一 gplGrammarDir；host 合并本地+GPL 表并保留 base；webview 缺失语言发 ensure 并在 grammar-ready 后高亮（fetch/worker mock）。
- [ ] Step 2: 运行 `pnpm vitest run apps/vscode` 确认失败。
- [ ] Step 3: 实现 provider、协议、资产表 base 保留与设置项；加入 package.json 配置。
- [ ] Step 4: 运行测试通过；`pnpm --filter @bhxch/vviewer-vscode build` 通过（online 变体，无 grammars）。
- [ ] Step 5: commit：`feat(vscode): 在线 grammar/foreign 资产按需缓存与 GPL 本地目录加载`。

### Task 13: VSCode 构建双变体、独立离线 ID 与许可/离线资产采集

**Files:**
- Modify: `apps/vscode/build.mjs`、`apps/vscode/scripts/collect-assets.mjs`、`apps/vscode/scripts/gen-manifest.mjs`、`apps/vscode/scripts/check-size.mjs`、`apps/vscode/package.json`
- Modify: `apps/vscode/test/manifest.test.ts`、`build-gates.test.ts`、`assets.test.ts`；Create: `apps/vscode/test/variantBuild.test.ts`
- Modify: `tools/offline-assets/...`（Task 14 产出复用）

**Interfaces:**
- 构建 env `VV_VSCODE_VARIANT=online|offline`（默认 `online`；CLI 也读同名参数），`VV_VSCODE_CDN_BASES`/`VV_VSCODE_VERSION` 注入 dist 元数据供 host 远端资产用；`VV_RELEASE_VARIANT` 兼容不再保留。
- `collect-assets.mjs` 导出 `planAssets({variant, repoRoot})`：online 跳过 grammars/queries/foreign 资产；offline 采集全部 core grammars（从 `apps/web/static/grammars`，按 `grammar-policy` core 过滤）、queries、`tools/offline-assets` 产物 foreign 资产合并树、允许的 CDN 引擎本地化产物、libarchive worker；两版都采集第三方许可 bundle 至 `dist/licenses/`。
- `gen-manifest.mjs`：variant=offline 时 VSIX manifest `name='vviewer-vscode-offline'`、`displayName='VViewer Offline'`；online 保持 `vviewer-vscode`/`VViewer`。
- `check-size.mjs`：`SIZE_LIMIT_BYTES` 按 variant 取 50 MiB / 500 MiB，超限 fail-fast。

- [ ] Step 1: 写失败测试：planAssets online/offline 差异（fixture 目录）；manifest 名字/显示名按 variant；size limit 断言；collect 后 dist 含 licenses 且含 offline 资产。
- [ ] Step 2: 运行 `pnpm vitest run apps/vscode` 确认失败。
- [ ] Step 3: 实现变体采集、ID 参数化、许可与体积门；`collect-assets` 复用 Task 14 脚本输出目录（环境变量 `VV_OFFLINE_FOREIGN_DIR`/`VV_OFFLINE_ENGINES_DIR`，缺省 `tools/offline-assets/out/...`）。
- [ ] Step 4: 运行 `pnpm vitest run apps/vscode`；以 `VV_VSCODE_VARIANT=online` 构建本地通过并记录体积。
- [ ] Step 5: commit：`feat(vscode): 构建 online/offline 双变体与独立离线扩展 ID`。

### Task 14: 离线资产构建工具（foreign 合并树 + 允许的 CDN 引擎本地化）

**Files:**
- Create: `tools/offline-assets/fetch-foreign-assets.mjs`、`tools/offline-assets/fetch-cdn-engines.mjs`、`tools/offline-assets/README.md`
- Create: `tools/offline-assets/test/offline-assets.test.ts`（fixture 本地 tarball/文件，不走网）
- Modify: `tools/check-release-wiring/check-release-wiring.mjs`（如需常量一致性）

**Interfaces:**
- `FOREIGN_PACKAGE_SPECS = ['@file-viewer/assets-standard@3.4.2', ... 10 个]`；`ENGINE_SPECS = [{id:'excalidraw', url:'https://cdn.jsdelivr.net/npm/@excalidraw/utils@0.1.5/+esm', licensePkg:'@excalidraw/utils@0.1.5'}, d2, vega, hpcc, wavedrom, dbml, bpmn]`（**不含 bytefield-svg**）。
- `fetchForeignAssets({ outDir, workDir, specs, fetchTarball? , extract? })`：下载/解包 npm tarball，复制 `package/viewer/vendor/**` 合并为 `outDir/foreign-assets/`（同源基座布局），复制各包 LICENSE/NOTICE 至 `outDir/licenses/foreign/<pkg>/`，写 `manifest.json`（包名/版本/文件数/哈希）。
- `fetchCdnEngines({ outDir, specs, fetchText? })`：把 +esm 文本存 `outDir/engines/<id>.mjs`，抓取对应包 LICENSE 全文到 `outDir/licenses/engines/<id>/`，写 `manifest.json`（sha256/来源 URL/版本/许可证 id）。
- CLI：`node tools/offline-assets/fetch-foreign-assets.mjs --out <dir>`、`node .../fetch-cdn-engines.mjs --out <dir>`。
- 测试用本地 fixture tar（构造最小 package/viewer/vendor/a.txt + LICENSE）与 mock fetch 验证合并/许可/清单/缺件抛错。

- [ ] Step 1: 写失败测试：foreign 合并与 license 复制、manifest；engines 下载 mock 与 bytefield 不在列表；缺 LICENSE 抛错。
- [ ] Step 2: 运行 `pnpm vitest run tools/offline-assets` 确认失败。
- [ ] Step 3: 实现两脚本与 README（注明构建期联网、版本钉死、输出不入库）。
- [ ] Step 4: 运行测试通过；如网络可用，手动跑一次输出到 `$TMPDIR` 验证真实规格（可跳过断网）。
- [ ] Step 5: commit：`feat(release): 离线 foreign 资产与 CDN 引擎本地化构建工具`。

### Task 15: web 双变体构建、离线引擎/foreign 接入与许可/体积门

**Files:**
- Modify: `apps/web/vite.config.ts`、`apps/web/package.json`、`apps/web/src/lib/foreignAssets.ts`、`apps/web/src/lib/foreignRenderers.ts`、`packages/vviewer-render-diagram/src/markdown/cdnEngines.ts` 或新增 `apps/web/src/lib/offlineEngines.ts`
- Create/Modify tests: `apps/web/src/lib/foreignAssets.test.ts`、`apps/web/src/lib/offlineEngines.test.ts`、`apps/web/src/lib/cdnEngines.test.ts`（若存在则扩展）
- Modify: `apps/web/src/lib/settings/AboutSection.svelte`（许可链接本地 `/licenses/` 优先，GitHub 保留）与相关 i18n（如需要）
- Create: `tools/web-release-gate.mjs`（产物体积/内容断言，Node CLI，可测）

**Interfaces:**
- 构建 env `VV_WEB_VARIANT=online|offline`：online 不落 `static/grammars`、`queries`、foreign、本地引擎；offline 落 core grammar/queries（来自 `apps/web/static/grammars` 过滤 policy core + queries）、`tools/offline-assets` 产出的 `foreign-assets/` 与 `engines/`、`licenses/`。
- `foreignAssets.ts`：当构建期 `VV_FOREIGN_ASSETS` 指向同源 `/foreign-assets/` 时同源层优先（已预留 slot 接线）；`resolveForeignAssetPackageBase` 合并树同 base 语义不变。
- `cdnEngines.ts` 新增离线适配：通过 `diagramOptions.offlineEngines?: boolean` 或构建期 define `VV_OFFLINE_ENGINES` 时用本地 `import(/* @vite-ignore */ '/engines/<id>.mjs')`（或 `new URL` 资源）替代 CDN loader；允许 7 个，bytefield 无本地映射 → 抛既有 diagram 错误/回退链。
- `AboutSection.svelte` 许可链接 `LICENSE_URL`/`NOTICES_URL` 指向 `${base}/licenses/...`（构建产物存在时），e2e/单测更新。
- `tools/web-release-gate.mjs --variant <online|offline> --dir <build>`：断言体积上限（40/500 MiB）、online 无 grammar wasm/foreign、offline 含 core grammar/manifest/licenses/foreign/engines（不含 bytefield + 不含 gpl wasm）。

- [ ] Step 1: 写失败测试：offlineEngines 解析器（含 bytefield 拒绝）；foreignAssets 同源 base 解析；web-release-gate 对 fixture 目录的断言（正反例）。
- [ ] Step 2: 运行新增 vitest 确认失败。
- [ ] Step 3: 实现变体构建接线、离线引擎加载器、同源 foreign base、许可复制与 gate 脚本；`vite.config.ts` 依据 env 拷贝 `tools/offline-assets/out/{foreign-assets,engines}`。
- [ ] Step 4: 跑相关单测 + `pnpm --filter web build`（online，现有环境）通过并记录首屏体积；offline 需 Task 14 产物后可本地试跑。
- [ ] Step 5: commit：`feat(web): 联网/离线构建变体与离线资产接入`。

### Task 16: desktop online/offline 打包与 grammar 库落位

**Files:**
- Modify: `apps/desktop/src-tauri/tauri.conf.json`、`apps/desktop/src-tauri/src/main.rs`（如需资源解析）、`apps/desktop/build` 或新增 `apps/desktop/scripts/package-variant.mjs`
- Create: `apps/desktop/scripts/test/package-variant.test.ts`（或 schema 测试）
- Modify: `apps/desktop/README` 若存在

**Interfaces:**
- 打包脚本 env `VV_DESKTOP_VARIANT=online|offline`：online 使用 `vviewer-web-dist.zip` + slim sidecar；offline 使用 `vviewer-web-dist-offline.zip` + sidecar + `libvviewer_grammars.so` 放到 sidecar 同目录（Tauri resource/resource dir 布局需保证 `current_exe` 同目录可发现；若不满足，在 `resolve_sidecar` 同目录增加显式 copy 步骤）。
- offline main.rs sidecar 启动参数不变（库存在自动启用高亮）；online 不打包库。
- 资产命名 offline 安装包带 `_offline`（debian/AppImage/dmg/NSIS 文件名由 Tauri 版本/配置或归集步骤改名）。

- [ ] Step 1: 写失败测试：脚本 dry-run 对 fixture dist 生成目标资源清单（online 不含 lib/offline 含），文件名 offline 标记断言。
- [ ] Step 2: 运行测试确认失败。
- [ ] Step 3: 实现打包/落位脚本与必要配置。
- [ ] Step 4: 运行测试通过；若本机可 `cargo check -p desktop`（Tauri 依赖或跳过，记录）。
- [ ] Step 5: commit：`feat(desktop): online/offline 打包与 grammar 库同目录落位`。

### Task 17: 发布编排（vsix reusable、Release 资产、Pages、check-release-wiring）

**Files:**
- Create: `.github/workflows/vscode-build.yml`（`workflow_call`）
- Modify: `.github/workflows/release.yml`、`.github/workflows/publish-vscode.yml`（退役 tag 触发/改为调用或删除）、`.github/workflows/pages-deploy.yml`、`.github/workflows/ci.yml`（如需许可门/工具测试纳入）
- Modify: `tools/check-release-wiring/check-release-wiring.mjs`、`tools/check-release-wiring/test/check-release-wiring.test.ts`
- Create: `tools/release-assets/plan-release-assets.mjs` + test（可选纯函数清单校验）

**Interfaces:**
- `vscode-build.yml` 输入：`variant`、`version`、`cdn_bases`（online）、`publish_grammar_assets` 等；步骤复用现有 build；工件 `vsix-<variant>`；online 体积门 50 MiB / offline 500 MiB。
- `release.yml`：
  - `vscode` job matrix online/offline；online `needs: publish-npm`，用 `needs.publish-npm.outputs.version`/`packages` 组 `VV_GRAMMAR_CDN`；`NPM_SCOPE` 空（跳过）时 online fail-fast。
  - `publish-marketplace`/`publish-openvsx` 移入 `release.yml`（`needs: vscode`，`vars.PUBLISH_GATE == 'on'` + PAT 脚本守卫，只取 online artifact）；`publish-vscode.yml` 不再独立 tag 触发。
  - `web` matrix online/offline（offline 先跑 Task 14 工具产物）；`server` 主二进制 slim；新增 `grammar-lib` job 编 core 库（Linux 独立资产 + 桌面三平台内部包）；`desktop` matrix 平台×variant 用 Task 16 脚本；`publish-npm` 发 core 包（新包数）+ GPL 可选包；`publish-packages` 带许可；`release` job needs 含 `vscode`/`grammar-lib`，上传资产清单（§5.2：online/offline server 包、web-dist、vsix online/offline、desktop online/offline、grammar-wasm-core、gpl/gpl-source）。
  - `pages-deploy.yml`：构建 online 变体 + 复制 `/licenses/`；不再 setup-grammars lite wasm（保留 gen-sources 需求）；注入新 core 包数。
- `check-release-wiring`：校验 `VV_NPM_PACKAGE_COUNT`/`VV_GRAMMAR_PACK_COUNT`/`highlightDefault.ts`/release.yml env 三处一致；新增资产清单/许可目录/体积门的静态断言（纯函数可测）。

- [ ] Step 1: 写失败测试：check-release-wiring fixture 校验新资产名/包数/env/NPM_SCOPE fail-fast 规则；plan-release-assets 清单含 online/offline/gpl/source 且无 copyleft 资产进入 core 资产。
- [ ] Step 2: 运行相关测试确认失败。
- [ ] Step 3: 写 workflow 与脚本；更新 package/count 常量与 docs 引用；确保 `check-workflow-schema` 通过（secrets 不可入 if）。
- [ ] Step 4: 运行 `pnpm vitest run tools/check-release-wiring tools/check-workflow-schema tools/release-assets` 与 `pnpm run check:release-wiring`。
- [ ] Step 5: commit：`feat(ci): vsix 进 Release 与 online/offline 发布编排`。

### Task 18: 文档、README/Release 说明与旧版本补救 runbook

**Files:**
- Modify: `README.md`（资产表/许可/离线使用/独立 offline vsix ID/验证说明）
- Modify: `docs/deploy.md`（或相关部署说明）
- Create: `docs/release-license-runbook.md`（新版本完成后由用户执行的 npm deprecate 命令、旧 Release 删除步骤（保留 tag）、旧 Pages 说明、旧源码包说明、体积/许可验证清单）
- Modify: `apps/web/src/lib/settings/AboutSection.svelte` 相关测试若 Task 15 已覆

**Interfaces:**
- runbook 包含可复制命令：npm grammar 包旧版本 deprecate 循环（full + p1..p6，含 `0.0.0-stage` 预发布逐版本）、`gh release delete <tag> -R bhxch/vviewer --yes`（强调不加 `--cleanup-tag`）、旧 Release 资产核对清单、完成勾选表。
- README 写明 online vsix 需网络、offline vsix 仅 Release 且 ID 独立、GPL 可选包获取与 opt-in 路径、许可全文位置、体积预期。

- [ ] Step 1: 写文档内容并校对与设计决策一致（含体积硬门限与许可类别）。
- [ ] Step 2: 运行任何文档相关测试（如 AboutSection 测试/e2e 锚若改）通过。
- [ ] Step 3: commit：`docs(release): 双版本发布、许可履约与旧版本补救说明`。

---

## Self-Review

- **Spec coverage**：§5.1→Task 1；§5.2/§5.5 A/C→Tasks 2-4；§5.5 B/GPL→Task 3+17+18；§5.6 server→Tasks 5-7；前端能力回退→Task 8；§5.8 VSCode 补齐→Tasks 9-13；§5.3/5.4 online/offline→Tasks 13-16；§5.7 发布链→Task 17；§5.9 文档→Tasks 15/18；旧版本补救（用户执行）→Task 18 runbook。无遗漏。
- **Step scan**：每个任务含失败测试→实现→通过→commit；实现步骤给出接口/路径而非整段代码。
- **Type consistency**：`GrammarBackend`、`hasHighlightComputeCapability`、`createVscodeRegistry`、`ensure-grammar`/`grammar-ready`、`remoteAssets` provider、`fetchForeignAssets`/`fetchCdnEngines`、变体 env 名在各任务一致。
- **Review Focus**：5 条分别由 Task 17、6/7、1/3/5/7、10/12/13/15、2/3 覆盖，并在对应任务测试步骤中落地。
- **Proportion**：计划以接口/断言/命令为主，未转写实现体；跨子系统边界已在任务拆解中隔离。
