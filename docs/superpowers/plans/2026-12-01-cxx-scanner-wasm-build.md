# C++ scanner wasm 自建通道 + vendored 清零 + v0.1.5 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 4 个 .cc scanner 语法（astro/haskell-persistent/lean/org）+ vue 恢复 wasm 自建，删除 vendored 机制，发布 v0.1.5（wasm 292→296）。

**Architecture:** build.mjs 新增 cxx 分支——shim 独立编译 + grammar 侧按 cli 0.27.1 链接契约逐字复刻（唯一偏差 `-Wl,--export=__wasm_call_ctors`）+ 建后 import 白名单门禁；vendored 机制整体删除；tag 推导发布。

**Tech Stack:** Node ESM（tools/grammar-builder/build.mjs）、wasi-sdk 34.0 clang（cli 缓存）、binaryen 132 wasm-opt、vitest、web-tree-sitter ~0.25.10。

**Spec:** `docs/superpowers/specs/2026-12-01-cxx-scanner-wasm-build-design.md`（所有事实依据：§2.1 契约与偏差、§2.3 shim 五层符号表与 wasm-ld 铁律、§3.1 门禁与冷启动、§3.2 vendored 清单、§7.1 裁决记录。执行时 spec 与本计划同读。）

## Global Constraints

- tree-sitter-cli 钉 ~0.27.1（root devDep）；工具链 wasi-sdk 34.0 + binaryen 132（cli 缓存 `~/.cache/tree-sitter/`，env `TREE_SITTER_WASI_SDK_PATH`/`TREE_SITTER_BINARYEN_PATH` 可覆写）。
- web-tree-sitter 运行时钉 ~0.25.10；import 门禁白名单三分量提取钉定该运行时（升级须重提取，README 记录）。
- 产物一律不入库：`apps/web/static/grammars/*`、`tools/grammar-builder/out/**`、`*.o`、`*.wasm`。
- failure-list 优雅降级语义不变：任何单语法失败 → 删坏产物 + 记 failure-list + 继续其余条目。
- gen:sources 前置（`pnpm gen:sources`，BND-09 恒红教训）；e2e 门禁串行（4173 端口/构建目录争用）；`build:e2e` 禁裸 build。
- commit Angular 规范、原子化、调试探错中间 commit 保留；git add 前核对文件（生成物不入库）。
- 长命令重定向 + 显式 EXIT 通报；禁 `pkill -f`（fuser 按端口）；porcelain 终检。
- origin 在本地：直接 `git push`。

## Review Focus

1. **纯 cxx 点名 + 冷工具链缓存**：应确定性失败并在 failure-list 给出补救指引（先建任一 C 语法或设工具链 env），而不是 ENOENT 空败 → Task 2 单测 `pure cxx 冷缓存`。
2. **门禁违例 wasm**（含白名单外 import 的产物）：删产物 + failure-list 可查，绝不静默上线 → Task 2 单测注入 stub verify。
3. **shim 陈旧**（改 shim 不重编）：shim.o 每次构建就地重编、成功失败都删 → Task 2 实现内联保证 + 单测断言两步调用序。
4. **astro/vue 静态 map 未初始化**（ctor 未执行）：浅层 hasError:false 是假阴性，须特征结构断言（raw_text/template_element/void 不吞闭合标签）→ Task 3 验证步骤逐条。
5. **web-tree-sitter 升级漂移**：白名单提取自运行时文件 + README 记重验条件 → Task 2 实现 + Task 4 README。

---

### Task 1: shim 入库

**Files:**
- Create: `tools/grammar-builder/shim/cxx-runtime-shim.cc`（内容 = 本次 spike 终版 `/tmp/vv-cxx-scanner/cxx-runtime-shim.cc`，五层符号表完整：operator 族 / `__cxa_atexit`+`__dso_handle` / `wmemchr`+`tolower` / `std::__2::__libcpp_verbose_abort` / 三个 asm 标签强符号 `shim_str_init_copy_ctor_external`+`shim_str_copy`+`shim_str_push_back`。布局注释与探针事实随文件入库。）

**Interfaces:**
- Produces: `tools/grammar-builder/shim/cxx-runtime-shim.cc`（Task 2 的 `buildCxxWasm` 输入；文件路径将被 PATHS.shimSrc 引用）。

- [ ] **Step 1: 从 spike 拷入终版 shim**

```bash
mkdir -p /share/rw/repo/server/vviewer/tools/grammar-builder/shim
cp /tmp/vv-cxx-scanner/cxx-runtime-shim.cc /share/rw/repo/server/vviewer/tools/grammar-builder/shim/cxx-runtime-shim.cc
```

- [ ] **Step 2: 独立编译冒烟（与 build.mjs 将来的编译参数一致）**

```bash
~/.cache/tree-sitter/wasi-sdk/bin/clang --target=wasm32-wasip1 -c -o /tmp/vv-cxx-scanner/shim-check.o -fPIC -fno-exceptions -Os /share/rw/repo/server/vviewer/tools/grammar-builder/shim/cxx-runtime-shim.cc
~/.cache/tree-sitter/wasi-sdk/bin/llvm-nm /tmp/vv-cxx-scanner/shim-check.o | grep -c " T "
```

Expected: 编译零输出退出 0；强符号（T）至少 12 个（6 operator + `__cxa_atexit` + `__dso_handle`(D，另计) + `wmemchr` + `tolower` + `__libcpp_verbose_abort` + 3 个 asm 标签 mangled 名）。

- [ ] **Step 3: Commit**

```bash
cd /share/rw/repo/server/vviewer
git add tools/grammar-builder/shim/cxx-runtime-shim.cc
git commit -m "feat(grammar-builder): cxx 运行时 shim 入库——五层符号表+探针布局直实现，源码入库产物不入库"
```

### Task 2: build.mjs cxx 分支（两步构建 + import 门禁 + 冷启动修正）+ 单测

**Files:**
- Modify: `tools/grammar-builder/build.mjs`（vendored 相关不动，Task 4 再删）
- Modify: `tools/grammar-builder/test/build.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `tools/grammar-builder/shim/cxx-runtime-shim.cc`；现有 `PATHS`/`toolchainCacheDir`/`isToolchainWarm`/`writeManifest`/`failureOut` 语义。
- Produces（均为 build.mjs 具名导出，供单测与 Task 3 使用）:
  - `hasCxxScanner(srcDir: string): boolean` — 存在 `src/scanner.cc|cpp` 即 true。
  - `resolveWasiToolchain(env = process.env): { clang: string, wasmOpt: string }` — env 覆写优先，回退 `path.join(toolchainCacheDir(env), 'tree-sitter', wasi-sdk|binaryen, 'bin', clang|wasm-opt)`。
  - `extractRuntimeWhitelist(runtimeWasmPath: string): Set<string>` — `WebAssembly.Module.exports` 全名 ∪ 硬编码字面键（`memory,__indirect_function_table,__stack_pointer,__memory_base,__table_base,_abort_js,clock_time_get,emscripten_resize_heap,fd_close,fd_seek,fd_write,__heap_base,tree_sitter_log_callback,tree_sitter_parse_callback,tree_sitter_progress_callback,tree_sitter_query_progress_callback`）∪ `{abort, __assert_fail}`；常量上方注释钉定 web-tree-sitter 0.25.10 并记重提取条件。
  - `verifyCxxImports(wasmPath: string, whitelist: Set<string>): string[]` — 违例 import 名数组（空 = 通过）。
  - `buildCxxWasm({ name, srcDir, outFile, toolchain, shimSrc, runtimeWasm, env, verify = verifyCxxImports }): Promise<void>` — ①`shim.o` 编译到 `${outFile}.shim.o`（flags：`--target=wasm32-wasip1 -c -fPIC -fno-exceptions -Os`）；②链接（flags：§2.1 逐字 + `-Wl,--export=tree_sitter_<name=-→_>` + `-Wl,--export=__wasm_call_ctors`，源序 `parser.c scanner.cc shim.o`）；③`wasm-opt <tmp> -Os -o <tmp>`；④门禁 `verify` 违例非空 → 删产物 + throw（message 含违例名）；⑤`<tmp>` 原子 rename 到 outFile；任何失败路径删全部临时物。失败 throw（stderr 尾 500 字符），由调用方记 failure-list。
  - `selfBuild` 内部行为变更：目标队列在 `!isToolchainWarm()` 时重排为 C 路径在前（cxx 在后）；冷缓存且选择面纯 cxx → 每个 cxx 目标记 failure（reason：`冷工具链缓存且选择面纯 cxx：先自建任一 C 语法暖缓存，或设 TREE_SITTER_WASI_SDK_PATH/TREE_SITTER_BINARYEN_PATH`），不执行构建；`buildTarget` 对 `hasCxxScanner` 目标走 `buildCxxWasm`（跳过 `ensureTreeSitterConfig`），其余走 cli 原路径。

- [ ] **Step 1: 写失败单测（build.test.ts 新 describe 块，stub execFile 模式与现有 `selfBuild` describe 对齐）**

测试清单（每条一个 it）：
1. `cxx 目标走两步构建：shim 先编、链接命令逐字含契约 flags 与双 export` — stub clang 脚本把 argv 追加写日志文件；跑 `selfBuild({ languages: 'lean', force: true, treeSitterBin: stubCli, toolchain: 注入 resolveWasiToolchain stub… })`（selfBuild 需新增可注入 `toolchain`/`shimSrc`/`runtimeWasm` 参数，缺省走 resolveWasiToolchain/PATHS）；断言日志含 `-fno-exceptions`、`-nostdlib`、`--target=wasm32-wasip1`、`-Wl,--export=tree_sitter_lean`、`-Wl,--export=__wasm_call_ctors`、`shim.o` 在源序末位，且日志序先 `-c` 后链接。
2. `门禁违例：注入 verify 返回违例名 → 产物删除 + failure 记录含违例名`。
3. `门禁通过：verify 空 → 产物在位`。
4. `纯 cxx 冷缓存：targets 全 cxx + XDG_CACHE_HOME 指空目录 → 全部 failure 且 reason 含「冷工具链缓存」`。
5. `预热重排：冷缓存混合面 → stub 日志序 C 目标先于 cxx 目标`。
6. `extractRuntimeWhitelist：对真实 runtime wasm（apps/web/static/tree-sitter.wasm，skipIf 不存在）提取的集合包含 malloc/free/iswspace 与 abort`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/grammar-builder/test/build.test.ts`
Expected: 新 describe 全部 FAIL（hasCxxScanner 未定义等）。

- [ ] **Step 3: 实现 build.mjs 五个导出与 selfBuild 接线（签名/语义按 Interfaces，算法按 spec §2.1/§2.3/§3.1）**

- [ ] **Step 4: 跑测试确认全绿**

Run: `pnpm vitest run tools/grammar-builder/test/build.test.ts`
Expected: PASS（含既有用例无回归）。

- [ ] **Step 5: Commit**

```bash
cd /share/rw/repo/server/vviewer
git add tools/grammar-builder/build.mjs tools/grammar-builder/test/build.test.ts
git commit -m "feat(grammar-builder): cxx 分支自建通道——两步构建+import 门禁+冷启动重排，失败语义与 failure-list 对齐"
```

### Task 3: 5 语言正式自建 + 判别级运行时验证

**Files:**
- 生成（不入库）: `apps/web/static/grammars/{lean,astro,org,haskell-persistent,vue}.wasm`、`manifest.json`、`tools/grammar-builder/out/failure-list.json`

**Interfaces:**
- Consumes: Task 1/2 全部产物；既有 `pnpm gen:sources`。

- [ ] **Step 1: 前置 gen 产物就位**

Run: `pnpm gen:sources`
Expected: 退出 0（幂等）。

- [ ] **Step 2: 全量自建（skip-if-exists 下仅 5 个真实构建）**

Run: `node tools/grammar-builder/build.mjs --self-build 2>&1 | tail -3`
Expected: 日志 `built 5, skipped(cached) 291, failed 5`（口径：9→5）。

- [ ] **Step 3: 计数断言**

```bash
node -e 'const m=require("/share/rw/repo/server/vviewer/apps/web/static/grammars/manifest.json");console.log(Object.keys(m.grammars).length)'; node -e 'console.log(JSON.parse(require("fs").readFileSync("/share/rw/repo/server/vviewer/tools/grammar-builder/out/failure-list.json")).map(f=>f.name).join(","))'
```

Expected: `296`；failure 列表 = `wit,djot,ink,+2`（禁用符号/缺文件残余，不含本批 5 个）；manifest 无任何 `source` 字段残留。

- [ ] **Step 4: 判别级运行时验证（一次性脚本，照抄 spike 装置）**

对 5 个 wasm 逐个 web-tree-sitter 实载实解析，断言特征结构（来自 spec §2.3 验收行）：vue `template_element`+`script_element`+`raw_text`（脚本内 `<b>` 不成元素）、astro `frontmatter`+`raw_text`+`<br>` 不吞闭合、org `section`+`headline`、hs-persistent `entity_definition`、lean `def`+`binary_expression`；全部 `hasError: false`。

- [ ] **Step 5: Commit（如无源码变更则本 task 无 commit；failure-list 等生成物不入库）**

### Task 4: vendored 机制删除

**Files:**
- Modify: `tools/grammar-builder/build.mjs`（`PATHS.vendoredDir`、`listVendoredPrebuilts`、`selfBuild` 内 vendored 短路与计数、`writeManifest` 的 `vendoredNames` 参数与 `source` 字段、日志行）
- Delete: `tools/grammar-builder/fixtures/vue.wasm`（整个 fixtures/ 目录）
- Modify: `tools/grammar-builder/test/build.test.ts`（删 `vendored 命中短路` 用例 ~L208-226、manifest `source` 断言 ~L302-305、L87 注释；`writeManifest` 调用签名同步）
- Modify: `tools/grammar-builder/test/gen-sources.test.ts`（rg vendored 命中处同步）
- Modify: `tools/grammar-builder/README.md`（§vendored 例外 93-104 删、§口径差 106+ 重写为 296/缺口 5、manifest schema 行去 source、测试清单行、新增「web-tree-sitter 升级须重提取门禁白名单」重验条件）
- Modify: `.github/workflows/release.yml:539`、`.github/workflows/weekly-cache-bust.yml:33`（vendored 注释文案）

**Interfaces:**
- Consumes: Task 2 后的 build.mjs 现状。
- Produces: `writeManifest(outDir, manifestOut, aliases = loadAliases())`（三参）；全仓 rg `vendored` 仅剩历史 spec 文档命中。

- [ ] **Step 1: 写失败测试** — `vendored 命中短路` 用例删除后，新增断言「manifest 条目恒无 source 字段」（对 Task 3 产物或 stub 产物）。
- [ ] **Step 2: 跑测试确认失败** — Run: `pnpm vitest run tools/grammar-builder`；Expected: 新断言 FAIL（writeManifest 仍产 source）或编译错。
- [ ] **Step 3: 按 Files 清单机械删除与重写**（executing 时先 rg `vendored|fixtures/` 定位全部行，逐处落实）。
- [ ] **Step 4: 跑测试确认全绿 + 全仓终检**

```bash
pnpm vitest run tools/grammar-builder
rg -ln "vendored" /share/rw/repo/server/vviewer --glob '!docs/superpowers/specs/**' --glob '!docs/superpowers/plans/**' --glob '!node_modules'
```

Expected: vitest 全绿；rg 输出为空（历史 spec/plan 文档除外）。

- [ ] **Step 5: Commit**

```bash
cd /share/rw/repo/server/vviewer
git add -A tools/grammar-builder .github/workflows
git status --short  # 核对：无 *.wasm/*.o/生成物
git commit -m "refactor(grammar-builder): vendored 机制整体删除——vue 迁入 cxx 自建，仓库再无不可再生输入"
```

### Task 5: 全量门禁（vitest + e2e + pack 演练）

- [ ] **Step 1: vitest 全量**

Run: `pnpm vitest run 2>&1 | tail -5`
Expected: 全绿（含 grammar-builder、vviewer-highlight runtime 全套）。

- [ ] **Step 2: e2e 门禁（串行，~17min）**

Run: `node /share/rw/repo/server/vviewer/.temp/e2e-gate/run.mjs 2>&1 | tail -8`（前置自检：gen:sources 已跑；若门禁器要求 build:e2e 则用 `pnpm build:e2e` 禁裸 build）
Expected: 2032 用例全绿退出 0。

- [ ] **Step 3: pack-npm 演练（lean 15.6MB 容量门验证）**

Run: `node tools/grammar-builder/pack-npm.mjs --dry-run 2>&1 | tail -6`（无 --dry-run 时读 pack-npm 头注释用演练 env；断言 6 包均衡且无「容量与保底包数矛盾」报错）
Expected: 296 语言装箱成功、包数 ≥ 6、无容量断言失败。

- [ ] **Step 4: Commit（如有门禁触发的修正，原子 commit；无则跳过）**

### Task 6: 推送 + CI 全绿 + tag v0.1.5 发布

- [ ] **Step 1: 推送 main**

```bash
git push
```

- [ ] **Step 2: 盯 CI 至 success**

```bash
gh run list --limit 3; gh run watch <run-id> --exit-status 2>&1 | tail -5
```

Expected: 全 job success（挂死时按 CI-only 缺陷谱系排查，修复原子 commit 重推）。

- [ ] **Step 3: 打 tag 触发发布**

```bash
git tag v0.1.5 && git push origin v0.1.5
```

- [ ] **Step 4: 盯 release/publish-npm 至 success；发布验证**

```bash
npm view @bhxch/vviewer-highlight@0.1.5 version   # 等其余 14 包同理抽查
curl -sI "https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammar-<包名>@0.1.5/<lean.wasm 所在包路径>" | head -3
curl -X "https://purge.jsdelivr.net/npm/@bhxch/vviewer-grammar-<包名>@latest/..."   # purge latest 缓存
```

Expected: 各包 0.1.5 在线；lean/astro/org/haskell-persistent/vue 五 wasm 200 可达。

- [ ] **Step 5: 收官 memory 回写（vviewer-project-decisions.md 尾部追加本批终态一行）**
