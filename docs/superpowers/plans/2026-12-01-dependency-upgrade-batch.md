# 依赖升级批（前端 + Rust）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把前端 78 个与 Rust 49 个直接依赖中的可更新项按风险分三批落地，同时消除 comrak 0.56.0 暴露的 quadratic 复杂度面、把 node 最低版本提到 26。

**Architecture:** 三批递进——批次一只动 CI 与根 manifest；批次一.五摘掉 svelte-kit 的本地 patch（必须先于批次二，否则 pnpm install 硬失败）；批次二 lockfile 刷新（前端侧 pnpm 会同步抬高声明范围）；批次三逐项做破坏性升级，每项一个原子 commit。批次三按「先易后难」排序，但 comrak 因安全因素优先、web-tree-sitter 因风险最高排最后。

**Tech Stack:** pnpm 10.28.2（workspace）、Cargo（4 个独立 lock）、SvelteKit 3、Vitest 5、Playwright 1.64、comrak 1.2、reqwest 0.13、web-tree-sitter 0.27

**Spec:** `docs/superpowers/specs/2026-12-01-dependency-upgrade-batch-design.md`

---

## Global Constraints

以下为 spec 钉死的值，**逐字复制，不得自行改动**：

- **TypeScript 停在 `6.0.3`，不升 7.x**（D1）。`typescript-eslint` peer 范围 `>=4.8.4 <6.1.0`，故 tseslint 可升 8.74.0。
  **触发条件（用户裁决）**：等 **TS 7.1** 且其 compiler API 完善后再议——TS 7 是 Go 原生移植
  （tsgo，改用平台二进制分发、删掉 `tsserver` bin），7.0.2 已发布（2026-07-08）但 compiler API 未完善，
  7.1.0-beta 在 2026-10-20。**本批不动 TS**；将来另开一项评估 7.1 的 API 完备性与
  `typescript-eslint` 的 peer 上限（当前 `<6.1.0`，升 TS 需其先放宽）。
- **node 最低版本 26**（D2）：CI 8 个 workflow 共 **23 处** `node-version: 22` → `26`；根 `package.json` 加 `"engines": { "node": ">=26" }`；**不建 `.nvmrc`**。
  **可验证依据（已实测）**：`actions/node-versions` 的 versions-manifest.json 已收录 22 个
  node 26.x 条目（LTS 代号 "Lithium"，最新 26.2.0）→ `actions/setup-node@v7` 可解析
  `node-version: 26`；本机 node 已是 v26.14.0（npm 11.21.3，满足 release.yml 注释里
  「npm CLI ≥ 11.5.1」的要求，node 26 自带 npm 11.x → 该注释的括号理由已过时）。
  仓库 CI 其余 action 均为当前最新大版本（checkout@v7 / setup-node@v7 / cache@v6 /
  upload-artifact@v7 / download-artifact@v8 / pnpm-action-setup@v6 / gh-pages@v4 / rust-cache@v2），
  **无需升 major**；唯一例外是 `astral-sh/setup-uv`——见下一条。
- **`astral-sh/setup-uv@v6` → `@v10.4.1`**（D3）。**注意用精确 tag**：上游 v8 起只发布
  精确 tag（`v8.0.0`…`v10.4.1`），**浮动大版本 tag 止于 `v7`**——写 `@v10` 会让 CI 解析失败
  （Task 1 评审实测 `git ls-remote --tags` 确认无 v8/v9/v10 浮动 tag）。
  **凡写 action 版本，必先核上游 tag 存在性**（一条 `git ls-remote --tags` 即可判定，
  不应留到 CI 反馈）。
- **`@sveltejs/kit` 3.0.1 → 3.4.1，且删本地 patch**（D6）：删 `patches/@sveltejs__kit@3.0.1.patch` 与根 `package.json` 的 `pnpm.patchedDependencies` 整段。**必须先于批次二**。
- **comrak 升 1.2.0**（D5）：`server/core/Cargo.toml` 的 `version = "0.56.0"` → `"1.2.0"`。
- **双引擎指纹协议是 comrak 升级的硬约束**（D8）：服务端 comrak 与前端 markdown-it 必须输出同形，由 e2e `apps/web/e2e-server/t-cmp.spec.ts` 的 CMP-05 守护。
- **reqwest 用 `rustls` feature**（D7）：`server/Cargo.toml` 的 `features = ["rustls-tls"]` → `["rustls"]`；`server/storage/Cargo.toml` 的 `features = ["rustls-tls", "stream"]` → `["rustls", "stream"]`。
- **`engines` 不进 npm 发布态**：发布版 package.json 由 `tools/pack-packages.mjs` 构造（字段白名单无 engines），故 `engines.node` 只作用于开发/CI。
- **加 `engines` 不改 `pnpm-lock.yaml`**：已用真 pnpm 10.28.2 实测，`importers:` 段只有 `specifier`/`version`。
- **Rust caret 语义**：`0.x` 的 minor 视为不兼容，故 `"0.56.0"`（comrak）、`"0.8.7"`（worker）升版**必须改 manifest**；其余 caret 风格可纯 lockfile 刷新。
- **三个独立 lock**：`server/Cargo.lock`（workspace）、`apps/desktop/src-tauri/Cargo.lock`（独立 workspace）、`packages/vviewer-render-diagram/tools/svgbob-wasm/Cargo.lock`（独立 crate）。**（2026-12-03 订正：原文写「四个」是计数错误——`git ls-files "*Cargo.lock"` 全仓只有这三个受控 lock；磁盘上确实还有 `tools/grammar-builder/out/grammars/*/Cargo.lock`，但它被 `.gitignore:36` 排除、是生成物，不是受控 lock。Task 8 评审核实。）**
- **本机 PATH 上的 `pnpm` 是 vite-plus 的 `vp` shim**：`pnpm --version` 谎报 10.28.2，实际执行
  vite-plus 打包的 **pnpm v12.25.1 native**。**真 pnpm 10.28.2 在 `/usr/local/bin/pnpm`**
  （npm 全局安装）。仓库 `packageManager` 钉 `pnpm@10.28.2` → **凡需精确 pnpm 10.28.2 行为处
  （尤其 lockfile 格式判定），用 `/usr/local/bin/pnpm` 或 `npx --yes pnpm@10.28.2`**。
  两版实测的 lockfile 行为一致（`importers:` 段都不记 engines）。
- **沙箱内跑 pnpm install 前先 `export XDG_RUNTIME_DIR=$TMPDIR/xdg` 并 mkdir**（否则 `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`，是 `/run` 只读挂载导致，store 路径报错是误导）。
- **e2e 门禁纪律**：`node .temp/e2e-gate/run.mjs --label <label>`；`build:e2e` 禁裸 `build`；`pnpm gen:sources` 前置；4173/4174 端口与构建目录争用，**并行门禁须串行**。
- **生成物占位**：由 `pnpm install` 的 postinstall 写，**不覆盖已有真实清单**；缺占位时 pretypecheck + vitest setup 报带指引错误。
- **提交纪律**：Conventional Commits；一个 commit 只做一件事；每批独立验证 + 独立 CI。

---

## Review Focus

spec 蕴含但无任何任务测试覆盖、且最可能咬人的五条。每条在下方 owning task 里补了对应测试步骤。

1. **PlantUML / kroki 编码向量漂移** — pako 3 改具名导入后，若 `deflate`/`deflateRaw` 的压缩参数语义有变，生成的 URL 会变而**外部服务器会 404/解析失败**，本地测试只看 URL 字符串可能照过。→ Task 9 步骤 4。
2. **pako default 导出消失的运行时失败** — `const { default: pako }` 在 pako 3 下得到 `undefined`，**类型检查与 lint 都抓不到**，只在真实调用时炸。→ Task 9 步骤 2。
3. **reqwest TLS 信任源切换** — 0.13 的 `rustls` 走系统信任库而非内置 webpki 根，**编译期完全通过**，但自签证书/内部 CA 的部署会 TLS 握手失败。→ Task 11 步骤 5。
4. **web-tree-sitter 运行时 wasm 404** — 文件更名后，客户端按旧名 `tree-sitter.wasm` 请求 → 404，**表现为"高亮静默不生效"而非报错**（前端有 hljs 兜底）。→ Task 13 步骤 6。
5. **comrak 行为变更静默漂移** — Rust 侧断言全是 `contains` 子串，`<dd>` 内多包 `<p>`、header id 前缀策略变化等**结构差异不会让测试变红**。→ Task 10 步骤 1（先冻基线）。

---

## File Structure

| 文件 | 责任 | 涉及 Task |
|---|---|---|
| `.github/workflows/{ci,release,deploy-worker,pages-deploy,weekly-cache-bust,publish-vscode,grammar,desktop-build-probe}.yml` | CI 基线：node 版本、setup-uv、artifact 版本 | 1 |
| `package.json`（根） | `engines.node` + 删 `pnpm.patchedDependencies` | 1、2 |
| `patches/@sveltejs__kit@3.0.1.patch` | 删（上游已修同源 bug） | 2 |
| `pnpm-lock.yaml` | 批次二/三的 lockfile 刷新 | 3、4、5-13 |
| `apps/web/package.json` | `@file-viewer/*` 24 包版本、`@playwright/test` | 5、12 |
| `apps/web/src/lib/foreignAssets.ts` | CDN 直链 `assets-standard@3.3.3` → `@3.3.7` | 5 |
| `apps/vscode/package.json` | `engines.vscode` + `@types/vscode` | 12 |
| `packages/vviewer-render-diagram/package.json` | `pako` 版本、删 `@types/pako` | 9 |
| `packages/vviewer-render-diagram/src/markdown/diagrams.ts` | pako 具名导入 | 9 |
| `packages/vviewer-highlight/package.json` | `web-tree-sitter` 版本 | 13 |
| `packages/vviewer-highlight/src/{core-parse,worker}.ts` | runtime wasm 文件名常量 | 13 |
| `packages/vviewer-markdown/src/highlightDefault.ts` | CDN runtimeDir 版本 | 13 |
| `tools/grammar-builder/build.mjs` | import 白名单键表 + 两处 wasm 路径 | 13 |
| `tools/check-e2e-surfaces.mjs` | e2e 面清单里的 wasm 路径 | 13 |
| `apps/vscode/scripts/collect-assets.mjs` | 扩展侧 runtime 资产 | 13 |
| `apps/web/vite.config.ts` | SW runtimeCaching urlPattern | 13 |
| `apps/web/scripts/check-pwa-build.mjs` | PWA 缓存名 `vv-runtime` | 13 |
| `server/core/Cargo.toml` | `comrak` 版本 | 10 |
| `server/core/src/compute/markdown.rs` | comrak 基线冻结断言 | 10 |
| `packages/vviewer-markdown-engine/src/**` | 双引擎指纹对齐（若 comrak 语义变） | 10 |
| `server/Cargo.toml` | `reqwest` feature、`toml` 版本 | 8、11 |
| `server/storage/Cargo.toml` | `reqwest` feature、`sha2`/`hmac` 版本 | 11、7 |
| `server/storage/src/s3.rs` | `hmac`/`sha2` 的 import 与调用 | 7 |
| `server/worker/Cargo.toml` | `worker` 版本 | 14 |
| `server/src/watch/**` | notify 9 的 API 适配 | 15 |

---

### Task 1: CI 基线（node 26 + setup-uv v10.4.1 + artifact 版本统一）

**Files:**
- Modify: `.github/workflows/ci.yml`（8 处 `node-version`）、`release.yml`（5 处）、`publish-vscode.yml`（3 处）、`weekly-cache-bust.yml`（2 处）、`grammar.yml`（2 处）、`deploy-worker.yml`（1 处）、`pages-deploy.yml`（1 处）、`desktop-build-probe.yml`（1 处）= 共 23 处
- Modify: `.github/workflows/ci.yml:365`（`astral-sh/setup-uv@v6` → `@v10.4.1`）
- Modify: `.github/workflows/publish-vscode.yml:89`（`upload-artifact@v4` → `@v7`）、`:122`（`download-artifact@v4` → `@v8`）、`:162`（`download-artifact@v4` → `@v8`）
- Modify: `package.json`（根）— 新增 `engines`

**Interfaces:**
- Consumes: 无
- Produces: 根 `package.json` 含 `"engines": { "node": ">=26" }`；CI 全部 node job 用 node 26。后续 Task 2 依赖「`engines` 已存在但 `patchedDependencies` 仍在」这一中间态。

- [ ] **Step 1: 改 CI 的 node 版本（23 处）**

在 8 个 workflow 文件里把所有 `node-version: 22` 改成 `node-version: 26`。
注意 `ci.yml` 与 `release.yml` 有两种写法：块状

```yaml
        with:
          node-version: 22
```

与行内式

```yaml
        with: { node-version: 22, cache: pnpm }
```

两种都要改。

验证：
```bash
grep -rn "node-version: 22" .github/workflows/ | wc -l
```
Expected: `0`

```bash
grep -rn "node-version: 26" .github/workflows/ | wc -l
```
Expected: `23`

- [ ] **Step 2: 升 setup-uv 与统一 artifact 版本**

`.github/workflows/ci.yml:365`：`astral-sh/setup-uv@v6` → `astral-sh/setup-uv@v10.4.1`。

**必须用精确 tag**：上游 v8 起只发布精确 tag（`v8.0.0`…`v10.4.1`），浮动大版本 tag 止于 `v7`
（评审实测 `git ls-remote --tags` 确认无 v8/v9/v10 浮动 tag）——写 `@v10` 会让 GitHub Actions
解析失败，job 直接红。

`.github/workflows/publish-vscode.yml` 三处：
- `:89` `actions/upload-artifact@v4` → `actions/upload-artifact@v7`
- `:122` `actions/download-artifact@v4` → `actions/download-artifact@v8`
- `:162` `actions/download-artifact@v4` → `actions/download-artifact@v8`

验证：
```bash
grep -rn "setup-uv\|upload-artifact@v4\|download-artifact@v4" .github/workflows/
```
Expected: 无输出（注意：这条命令按 brief 原样执行时会命中 `setup-uv@v10.4.1` 那一行——
真正该零命中的是三条分开的检查：`setup-uv@v6`、`upload-artifact@v4`、`download-artifact@v4`）

- [ ] **Step 3: 根 package.json 加 engines**

在根 `package.json` 的 `packageManager` 字段之后加：

```json
"engines": { "node": ">=26" },
```

**不要**动 `pnpm.patchedDependencies`——那是 Task 2 的事，此处必须保持原样以便 Task 2 能独立验证。

验证：
```bash
node -e "console.log(JSON.stringify(require('./package.json').engines))"
```
Expected: `{"node":">=26"}`

- [ ] **Step 4: 确认 lockfile 未变（engines 不入 lock）**

```bash
git diff --stat pnpm-lock.yaml
```
Expected: 无输出（lockfile 未被修改）

- [ ] **Step 5: 跑通用门禁**

```bash
export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test
```
Expected: 全部通过（`pnpm install --frozen-lockfile` 绿即证明 engines 未改 lockfile）

- [ ] **Step 6: Commit**

```bash
git add .github/workflows/ package.json
git commit -m "ci: node 最低版本提到 26——CI 23 处 node-version + 根 engines

setup-uv v6→v10；publish-vscode 3 处遗留 artifact v4 统一到 v7/v8。
实测 lockfile 不记 importer engines，--frozen-lockfile 仍绿。"
```

---

### Task 2: svelte-kit 3.4.1 + 废弃本地 patch（batch 1.5）

**Files:**
- Modify: `apps/web/package.json`（`devDependencies["@sveltejs/kit"]`: `"^3.0.1"` → `"^3.4.1"`）
- Modify: `package.json`（根）— 删 `pnpm.patchedDependencies` 整段
- Delete: `patches/@sveltejs__kit@3.0.1.patch`
- Modify: `pnpm-lock.yaml`

**Interfaces:**
- Consumes: Task 1 的 `engines` 已存在
- Produces: 无 `patchedDependencies` 的根 `package.json`；kit 解析到 3.4.1。**Task 3 依赖此态**——否则 pnpm install 会因 patch 键失配硬失败。

- [ ] **Step 1: 升 kit 声明**

`apps/web/package.json:58` 的 `devDependencies`：`"@sveltejs/kit": "^3.0.1"` → `"^3.4.1"`

**为什么显式改声明**（`^3.0.1` 虽已覆盖 3.4.1）：让「本仓库依赖 kit 3.4.1」成为显式事实，
与「删 patch」的决策在同一 commit 里可见；且 `^3.0.1` 不封上限，未来 3.5.0 会被同一
`pnpm update` 顺带带入——显式写 `^3.4.1` 后语义更清楚。

- [ ] **Step 2: 删根 package.json 的 patchedDependencies**

把根 `package.json` 的整个 `pnpm.patchedDependencies` 段删除。改后 `pnpm` 段应只剩：

```json
"pnpm": {
  "overrides": {
    "xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"
  },
  "onlyBuiltDependencies": [
    "esbuild",
    "tree-sitter-cli"
  ]
}
```

- [ ] **Step 3: 删 patch 文件**

```bash
rm patches/@sveltejs__kit@3.0.1.patch
rmdir patches 2>/dev/null || true
```

- [ ] **Step 4: 刷新 lockfile**

```bash
export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR
npx --yes pnpm@10.28.2 install
```

验证：
```bash
grep -n -A2 "@sveltejs/kit" pnpm-lock.yaml | head -6
```
Expected: kit 的 `version:` 为 `3.4.1`

```bash
grep -n "patchedDependencies" pnpm-lock.yaml
```
Expected: 无输出（lockfile 里的 `patchedDependencies` 段也已清空）

- [ ] **Step 5: 验证 server-only 误判不再复现（本 patch 的原问题）**

本 patch 修的是「仓库路径的**祖先目录**含 `/server/` 段时，全项目文件被误判为 server-only」。
上游 3.4.1 的 `is_server_only_path()` 已用 root 相对路径判定（pattern 集与 3.0.1 逐字节相同），
故删 patch 后应仍不误判。

```bash
mkdir -p "$TMPDIR/server-dir-probe" && cp -r . "$TMPDIR/server-dir-probe/app" 2>/dev/null || true
```
若上面因仓库体积过大失败，改用符号链接方式：在 `$TMPDIR/server/` 下建一个指向仓库的软链
`app`，然后在 `$TMPDIR/server/app` 下执行 `npx --yes pnpm@10.28.2 --filter web build`。

Expected: 构建成功（若误判存在，构建会因 `*.server.ts` 被判 server-only 而报
「Cannot import $app/server into a Client-side module」之类的错）。

若该回归验证因环境限制跑不通，**必须改用备选验证**：
```bash
npx --yes pnpm@10.28.2 --filter web build
```
在仓库根路径下构建成功 + 读 kit 3.4.1 的 `node_modules/@sveltejs/kit/src/exports/vite/utils.js:207`
确认 `is_server_only_path` 用 `id.slice(root.length)` —— 两项都过即可放行，并在 commit message 记录
「祖先目录回归验证未执行（环境限制），以源码核对替代」。

- [ ] **Step 6: 跑通用门禁**

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test
pnpm build && pnpm build:vscode
```

- [ ] **Step 7: Commit**

```bash
git add apps/web/package.json package.json pnpm-lock.yaml patches/
git commit -m "build(kit): 升 3.4.1 并废弃本地 patch——上游已修同源 server-only 误判

kit 3.4.1 的 is_server_only_path() 改用 root 相对路径判定，
pattern 集与 3.0.1 逐字节相同，patch 的修复已被上游完全覆盖。
patchedDependencies 键写死 @sveltejs/kit@3.0.1，升版后必然失配
（pnpm 报 ERR_PNPM_UNUSED_PATCH 硬失败），故先于批次二处理。"
```

---

### Task 3: 前端 lockfile 刷新（22 项；声明范围随版本同步抬高）

**Files:**
- Modify: `pnpm-lock.yaml`
- Modify: 各 importer 的 `package.json`（22 项的声明范围被 pnpm 同步抬高 + 依赖键序重排，见下方说明）

**Interfaces:**
- Consumes: Task 2 已删除 `patchedDependencies`（否则本 task 的 install 会失败）
- Produces: 22 个前端依赖的新解析版本，lockfile 提交

- [ ] **Step 1: 刷新 lockfile**

这 22 项分散在 **10 个 importer**（实测枚举：根 `./`、apps/web、apps/vscode、apps/desktop、
packages/vviewer-sanitize、packages/vviewer-render-media、packages/vviewer-markdown、
packages/vviewer-markdown-engine、packages/vviewer-render-diagram、packages/vviewer-render-doc），
而 `pnpm update` 在 workspace 根**默认只作用于根项目**（需 `-r` 才递归）→ **必须带 `-r`**。

```bash
export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR
npx --yes pnpm@10.28.2 update -r \
  @axe-core/playwright @sveltejs/adapter-static @sveltejs/vite-plugin-svelte \
  @tauri-apps/cli @types/node dompurify eslint fake-indexeddb hls.js \
  isomorphic-git jsdom katex markdown-it mermaid pdfjs-dist smol-toml \
  svelte svelte-check tree-sitter-cli typescript-eslint vite vitest
```

**不要用 `--latest`**（会跳 semver 范围，把 typescript 升到 7.x —— D1 明确排除）。
`pnpm update [<pkg>...]` 的语义是「update to latest version **based on the specified range**」，
正是所需。

**pnpm update 会同时改写 package.json（实测确认，`--lockfile-only` 也拦不住）**：
1. **声明范围同步抬高**：`svelte-check: "^4.7.6"` → `"^4.7.9"`（新的实际版本成为新下界）。
   这**不改变 semver 意图**——`^4.7.9` 仍是 `^4.7.6` 的合法子集，只是下界更精确；
   好处是声明与 lockfile 一致，后续 `pnpm install` 不会判定为漂移。
2. **依赖键序重排**：`pnpm` 会把 `dependencies` 的键按字母序重排（如
   `@bhxch/vviewer-sanitize` 从 `render-*` 之前移到 `render-text` 之后）——纯格式变动，
   无语义。

→ 本任务**接受**这两类改动（用户已裁决）。commit 需含 `pnpm-lock.yaml` 与被改的
`package.json` 们；**不得**夹带 22 项之外的任何声明改动。

目标版本（刷新后应锁定到）：

| 包 | 从 | 到 |
|---|---|---|
| `@axe-core/playwright` | 4.14.0 | 4.14.1 |
| `@sveltejs/adapter-static` | 4.0.0 | 4.0.1 |
| `@sveltejs/vite-plugin-svelte` | 7.3.1 | 7.3.2 |
| `@tauri-apps/cli` | 2.12.3 | 2.13.0 |
| `@types/node` | 26.6.4 | 26.6.11 |
| `dompurify` | 3.4.16 | 3.5.0 |
| `eslint` | 10.14.0 | 10.16.0 |
| `fake-indexeddb` | 6.2.5 | 6.2.8 |
| `hls.js` | 1.7.3 | 1.7.4 |
| `isomorphic-git` | 1.44.8 | **1.44.20** |
| `jsdom` | 30.1.2 | 30.1.3 |
| `katex` | 0.19.0 | 0.19.1 |
| `markdown-it` | 15.0.2 | 15.0.3 |
| `mermaid` | 12.1.0 | **12.4.1** |
| `pdfjs-dist` | 6.4.299 | 6.5.438 |
| `smol-toml` | 1.9.0 | 1.9.1 |
| `svelte` | 5.57.2 | 5.59.2 |
| `svelte-check` | 4.7.6 | 4.7.9 |
| `tree-sitter-cli` | 0.27.1 | 0.27.2 |
| `typescript-eslint` | 8.72.2 | 8.74.0 |
| `vite` | 8.3.4 | 8.4.0 |
| `vitest` | 5.0.3 | 5.1.2 |

验证（**用 YAML 解析，不用正则**——正则版有转义陷阱：`\\s` 在 bash 双引号里被吃掉一层
变成字面 `s`；且 scope 包名在 lockfile 里带引号、`version:` 行带 peer 后缀，两处都会让
朴素正则误判。YAML 解析等价且更严）：

```bash
node --input-type=module -e "
import fs from 'node:fs';
// yaml 是 packages/vviewer-markdown 的依赖（不在根）→ 从 pnpm store 的绝对路径导入
const YAML = await import(process.cwd() + '/node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/index.js');
const lock = YAML.parse(fs.readFileSync('pnpm-lock.yaml', 'utf8'));
const want = {'@axe-core/playwright':'4.14.1','@sveltejs/adapter-static':'4.0.1','@sveltejs/vite-plugin-svelte':'7.3.2','@tauri-apps/cli':'2.13.0','@types/node':'26.6.11','dompurify':'3.5.0','eslint':'10.16.0','fake-indexeddb':'6.2.8','hls.js':'1.7.4','isomorphic-git':'1.44.20','jsdom':'30.1.3','katex':'0.19.1','markdown-it':'15.0.3','mermaid':'12.4.1','pdfjs-dist':'6.5.438','smol-toml':'1.9.1','svelte':'5.59.2','svelte-check':'4.7.9','tree-sitter-cli':'0.27.2','typescript-eslint':'8.74.0','vite':'8.4.0','vitest':'5.1.2'};
let bad = 0;
for (const [imp, deps] of Object.entries(lock.importers)) {
  for (const sec of ['dependencies','devDependencies']) {
    for (const [name, spec] of Object.entries(deps[sec] || {})) {
      if (!(name in want)) continue;
      const got = String(spec.version).split('(')[0];
      if (got !== want[name]) { console.log('未达目标:', name, '期望', want[name], '实际', got); bad++; }
    }
  }
}
console.log(bad === 0 ? '全部 22 项达目标' : '缺 ' + bad + ' 项');
"
```
Expected: `全部 22 项达目标`
Expected: `全部 22 项达目标`

**同时确认 22 项之外没有别的直接依赖被改声明**（除键序重排外，声明值不得变）：
```bash
git diff -- '*/package.json' package.json | grep -E '^[+-]\s+"' | grep -vE '^[+-]{3}' | sort
```
Expected: 只出现这 22 项的声明行（各一增一删）。

**同时确认 typescript 仍在 6.0.3**（不得被顺带升级）：
```bash
grep -A2 "^      typescript:" pnpm-lock.yaml | grep version
```
Expected: `version: 6.0.3`

- [ ] **Step 2: 跑通用门禁**

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test
pnpm build && pnpm build:vscode
```

- [ ] **Step 3: Commit**

```bash
git add pnpm-lock.yaml apps/web/package.json apps/vscode/package.json apps/desktop/package.json \
        packages/*/package.json package.json
git commit -m "chore(deps): 前端 22 项 lockfile 刷新——全部在已声明 semver 范围内

pdfjs-dist 6.5.438 / mermaid 12.4.0 / vite 8.4.0 / vitest 5.1.2 /
svelte 5.59.2 / eslint 10.16.0 / typescript-eslint 8.74.0 等。
pnpm update 会把 22 项的声明范围同步抬高（如 ^4.7.6 → ^4.7.9，新实际版本成为
新下界，仍是原范围的合法子集）并重排依赖键序——两者一并纳入本 commit。
typescript 按裁决停在 6.0.3（^6.0.3 的范围内最新即 6.0.3）。"
```

---

### Task 4: Rust lockfile 刷新（17 项，server + desktop 两个 workspace）

**Files:**
- Modify: `server/Cargo.lock`
- Modify: `apps/desktop/src-tauri/Cargo.lock`

**Interfaces:**
- Consumes: 无（Rust 侧与前端批独立）
- Produces: 17 个 Rust 依赖的新解析版本

- [ ] **Step 1: 刷新 server workspace 的 lockfile**

```bash
cd server && cargo update && cd ..
```

目标版本：

| crate | 从 | 到 | 归属 manifest |
|---|---|---|---|
| `bytes` | 1.12.1 | 1.12.2 | core/worker |
| `cc` | 1.6.0 | 1.12.0 | core（build-dep） |
| `clap` | 4.6.7 | 4.6.10 | server |
| `log` | 0.4.34 | 0.4.35 | server |
| `rand` | 0.10.3 | 0.10.4 | core |
| `serde_json` | 1.0.151 | 1.0.154 | server/core/worker/desktop |
| `tokio` | 1.53.2 | 1.54.1 | server/core/storage/worker |
| `tokio-util` | 0.7.19 | 0.7.20 | server/core/storage/worker |
| `tree-sitter` | 0.27.1 | 0.27.2 | core |
| `tree-sitter-highlight` | 0.27.1 | 0.27.2 | core |

**`cc` 1.6.0 → 1.12.0 跨 6 个 minor**，是本批跨度最大的一项。核对 `server/core/build.rs`
的 grammar 编译路径未受影响（build.rs 用 `cc` 编译 C++ scanner）。

- [ ] **Step 2: 刷新 desktop workspace 的 lockfile**

**⚠️ desktop 的连带面远大于 server（实测 `cargo update --dry-run`）**：
desktop workspace 共 **179 个条目**变更，其中含**多个 0.x 传递依赖的 major 跳跃**
（`atk`/`atk-sys`/`gdk`/`gdk-sys`/`gdkwayland-sys` 0.18→0.19、
`cairo-rs`/`gdk-pixbuf` 0.18→0.22、`block-buffer` 0.10→0.12、
`bit-set`/`bit-vec`、`cargo_metadata` 0.19→0.23、`cfg-expr` 0.15→0.20、
`digest` 0.10→0.11、`crypto-common`、`cpufeatures`、`dom_query` 0.28→0.30 等）。

**这不是意外，而是 tauri 2.13.0 的固有连带**：实测 tauri 2.12.4 要求 `gtk = "0.18"`，
tauri 2.13.0 要求 `gtk = "0.19"` → gtk 栈整链被迫升级。gtk/cairo 是 Linux GUI 核心库，
**是本批风险最高的单点**。

→ **desktop 侧门禁必须实跑**（不可只看 lockfile diff）：
`cargo build --release` + `cargo clippy --all-targets` 在 desktop workspace 全部跑过，
即视为 gtk 0.19 栈的编译期兼容已验证（Linux GUI 运行时行为需 CI 的
`desktop-build-probe.yml` 覆盖，本地无 GUI 环境）。

**✅ 澄清一处先前误判（实现者实测订正，控制器复核确认）**：
控制器早前推断「gtk 0.19 走 gtk4 栈 → 本机缺 libgtk-4-dev → desktop 编译不过」——
**该推断有误**。实测：
- gtk **0.18.2 与 0.19.0 同属 `gtk3-rs` 仓库**（`repository = "https://github.com/gtk-rs/gtk3-rs"`）；
  GTK4 是**另一个独立 crate `gtk4`**（本仓库依赖图中不存在）。
- gtk-sys **0.19.0** 的 `system-deps` 仍是 `name = "gtk+-3.0"` / `version = "3.22"`——
  整套升级后的 GUI 栈**仍走 GTK3 家族**，不需要 GTK4 开发库。
- 本机 `pkg-config --modversion gtk+-3.0` → **3.24.52**（满足 ≥3.22）→ desktop 侧可编译。
→ 结论：desktop 的 gtk 栈升级是**同家族内的小版本跃升**，无系统依赖门槛。

```bash
cd apps/desktop/src-tauri && cargo update && cd ../../..
```

目标版本：

| crate | 从 | 到 |
|---|---|---|
| `ctrlc` | 3.5.2 | 3.5.3 |
| `tauri` | 2.12.4 | 2.13.0 |
| `tauri-build` | 2.7.3 | 2.8.0 |
| `tauri-plugin-dialog` | 2.8.3 | 2.9.0 |
| `tauri-plugin-single-instance` | 2.5.4 | 2.5.5 |

**注意**：`cargo update` 在 desktop workspace 里会顺带升大量传递依赖——这是预期的。

- [ ] **Step 3: 验证目标版本**

```bash
node -e "
const fs=require('fs');
const want={'server':{'bytes':'1.12.2','cc':'1.12.0','clap':'4.6.10','log':'0.4.35','rand':'0.10.4','serde_json':'1.0.154','tokio':'1.54.1','tokio-util':'0.7.20','tree-sitter':'0.27.2','tree-sitter-highlight':'0.27.2'},'desktop':{'ctrlc':'3.5.3','tauri':'2.13.0','tauri-build':'2.8.0','tauri-plugin-dialog':'2.9.0','tauri-plugin-single-instance':'2.5.5'}};
const files={'server':'server/Cargo.lock','desktop':'apps/desktop/src-tauri/Cargo.lock'};
let bad=0;
for(const [k,ws] of Object.entries(want)){
  const t=fs.readFileSync(files[k],'utf8');
  for(const [c,v] of Object.entries(ws)){
    const re=new RegExp('name = \"'+c+'\"\\\\nversion = \"'+v+'\"');
    if(!re.test(t)){console.log('未达目标:',k,c,v);bad++;}
  }
}
console.log(bad===0?'全部 17 项达目标':'缺 '+bad+' 项');
"
```
Expected: `全部 17 项达目标`

- [ ] **Step 4: 跑 Rust 门禁**

```bash
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path server/Cargo.toml --workspace
cargo check --manifest-path server/Cargo.toml --workspace --all-targets --no-default-features
```

- [ ] **Step 5: 补 desktop 与 worker 的验证（CI 无覆盖）**

`desktop` 是独立 workspace，不在 `server --workspace` 里；`desktop-build-probe.yml` 的 path
过滤不含 `apps/desktop/src-tauri/Cargo.lock` → 改 desktop 的 lock 不触发任何 CI job。
worker 的 wasm 面被 `#[cfg(target_family = "wasm")]` 在 host 编译下排除。

```bash
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo build --release --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo build --manifest-path server/Cargo.toml -p vviewer-worker --target wasm32-unknown-unknown
```

Expected: 四条全过（无输出即成功）

- [ ] **Step 6: Commit**

```bash
git add server/Cargo.lock apps/desktop/src-tauri/Cargo.lock
git commit -m "chore(deps): Rust 17 项 lockfile 刷新——server 与 desktop 两 workspace

tokio 1.54.1 / serde_json 1.0.154 / cc 1.12.0（build-dep，跨 6 minor，
已核对 core/build.rs 的 grammar 编译路径）/ tree-sitter(-highlight) 0.27.2 /
tauri 2.13.0 等。desktop 与 worker 的 CI 覆盖缺口已本地补验证。"
```

**✅ 评审订正（fix 轮次 1；实现者实测复算 + 控制器独立复算）**

本节订正 Task 4 段的**两处记录不准**，均为**计数口径**问题，**不影响**该任务的
实质结论（17 项目标版本全部达成、7 条 Rust 门禁全绿、零 manifest 改动）。

**订正 1：desktop 侧兼容性破坏的条目数 —— 66 项 → 77 项**

实现者原报告（及据此写入的 commit `590cd65` 正文）称 desktop 侧「66 项兼容性
破坏」，该数字是**真子集**，漏了 11 项。**commit `590cd65` 正文中的「66 项」以本
勘误的 77 项为准**（该 commit 已进 git 历史，**不改写历史**——其后已有其它 commit，
且本仓有并行 agent 作业）。

漏掉的 11 项（前后版本 + 性质）：

| crate | 从 | 到 | 性质 |
|---|---|---|---|
| `toml` | 0.8.2 | 1.2.3+spec-1.1.0 | 真 major 跳跃（0.8 线整条被移除） |
| `system-deps` | 6.2.2 | 7.0.8 / 9.0.1 | 真 major 跳跃（6.x 线被移除） |
| `syn` | 1.0.109（线） | 线被移除（3.0.9→3.0.10） | 1.x 线整条消失 |
| `toml_edit` | 0.19.15 / 0.20.2 | 0.25.21+spec-1.1.0 | 两条 0.x 线被移除（toml 0.8 连带） |
| `toml_datetime` | 0.6.3 | 1.1.3+spec-1.1.0 | 0.x 线被移除（连带） |
| `winnow` | 0.5.40 | 1.0.5 | 0.5 线被移除（连带） |
| `serde_spanned` | 0.6.9 | 1.1.3 | 0.6 线被移除（连带） |
| `jiff` | 0.2.38 | 0.2.46 + 1.1.0 | 新增 1.x 并行 major 线 |
| `jiff-core` | 0.1.1 | 0.1.8 + 1.1.0 | 新增 1.x 并行 major 线 |
| `jiff-static` | 0.2.38 | 0.2.46 + 1.1.0 | 新增 1.x 并行 major 线 |
| `jiff-tzdb` | 0.1.9 | 0.1.10 + 1.0.0 | 新增 1.x 并行 major 线 |

**口径（控制器钉死，照此引用，勿各算各的）**：兼容线 = major（≥1.x）或 0.x 的 minor。

| 档 | 定义 | 数量 |
|---|---|---|
| 甲 | 旧兼容线整条消失 **且** 同名 crate 的其它线也全换掉 | **67** |
| 乙 | 旧兼容线整条消失，但同名 crate 的其它线仍在 | **19** |
| 丙 | 新增并行兼容线，旧线仍在（6 项中 5 项是 1.x major 线、`windows-link` 是 0.x-minor 线——见下方明细） | **6** |

- 原报告的 66 = 甲档去掉 `system-deps` → 补入 11 项后为 **77**；
- **完整机械口径 = 92 项**（= 77 + 另 15 项，见下表）；
- 15 项 = 另 2 项新增并行兼容线（`jiff-tzdb-platform` 0.1.3→0.1.3+1.0.0、
  `windows-link` 0.2.1→0.2.1+0.101.0）
  ——**定性须分两种**（按上方钉死的兼容线口径「major（≥1.x）或 0.x 的 minor」）：
  `jiff-tzdb-platform` 新增的是 **1.x 并行 major 线**（与上表 `jiff-tzdb` 同型）；
  `windows-link` 新增的是**并行 0.x-minor 兼容线**（0.2.1 与 0.101.0 同为 0.x、
  minor 不同，两条线并存），**不是** major 线。
  + 13 项「同名 crate 多版本共存下的次要版本退场」或 windows-only 目标线
  （`base64` 0.22.1、`bitflags` 1.3.2、`heck` 0.4.1、`png` 0.17.16、
  `proc-macro-crate` 1.3.1、`windows-targets` 0.53.5、
  `windows_aarch64_gnullvm` 0.53.1、`windows_aarch64_msvc` 0.53.1、
  `windows_i686_gnu` 0.53.1、`windows_i686_msvc` 0.53.1、
  `windows_x86_64_gnu` 0.53.1、`windows_x86_64_gnullvm` 0.53.1、
  `windows_x86_64_msvc` 0.53.1）。

**订正 2：`toml` 的「本体未动」只对 server 侧成立**

原实现报告在 server 侧小节写「`reqwest` / `comrak` / `toml` **在 server lock 中完全未被带走**」——
该表述**对 server lock 成立**（server 侧 `toml` 前后均为 `0.9.12+spec-1.1.0`，
实测属实），**但对 desktop 侧不成立**：desktop lock 的 `toml` 被 `cargo update`
从 `0.8.2` 带到了 `1.2.3+spec-1.1.0`（并连带移除 `toml_edit` 0.19/0.20 两条线、
`toml_datetime` 0.6 线、`winnow` 0.5 线、`serde_spanned` 0.6 线 —— 即订正 1 表中的
5 项）。**两个 workspace 的 `toml` 落点不同，勿混为一谈。**

**附带订正：`system-deps` 自身有 major 跳跃，但不影响 pkg-config 探测结论**

`system-deps` crate 自身从 `6.2.2` 跳到 `7.0.8` / `9.0.1`（6.x 线整条消失）——
它正是 gtk-sys / webkit2gtk-sys 等 `-sys` crate 用于**编译期探测 pkg-config**
的构建期依赖。**该跳跃不影响探测结论**：探测发生在编译期且已由 desktop 侧 4 条
门禁（clippy -D warnings / test / build --release / ldd）实跑验证全过
（升级后二进制 `ldd` 确认链 `libgtk-3.so.0`，未引入 GTK4 依赖）。

---

### Task 5: @file-viewer/* 24 包 3.3.3 → 3.3.7 + CDN 直链联动

**Files:**
- Modify: `apps/web/package.json`（24 个 `@file-viewer/*` 的精确版本）
- Modify: `apps/web/src/lib/foreignAssets.ts:17`（`FOREIGN_ASSETS_CDN_DEFAULT`）
  **与 `:8` 的文件头注记**（`assets-standard@3.3.3 的`——见下方「门禁取全文首个匹配」）
- Modify: `apps/web/src/lib/foreignAssets.test.ts`（**11 处** CDN 直链字面量断言）
- Modify: `apps/web/src/lib/foreignWorkerBridge.test.ts`（1 处）
- Modify: `apps/web/src/lib/foreignRenderers.ts`（1 处）
- Modify: `apps/web/e2e/b-sw-runtime-cache.spec.ts`（**4 处** e2e 断言）
- Modify: `tools/check-foreign-deps/test/check-foreign-deps.test.ts`（**3 处**）
- Modify: `tools/foreign-budget/test/foreign-budget.test.ts`（**2 处**）
- Modify: `pnpm-lock.yaml`

> **影响面实测（控制器全仓 grep，版本号字面量共 25 处 / 7 个文件）**：
> 除 `foreignAssets.ts` 外，**单测与 e2e 里也有 CDN 直链字面量断言**——
> 漏改任一处 → 对应测试红。上列 6 个源文件必须全部改。
> （`apps/web/.svelte-kit/output/...` 是构建产物，不入库、不需改。）

**Interfaces:**
- Consumes: 无
- Produces: `@file-viewer/core` 与 CDN 直链同为 3.3.7（`tools/check-foreign-deps.mjs` 规则 (c) 的不变式）

- [ ] **Step 1: 改 24 个声明**

`apps/web/package.json` 里所有 `@file-viewer/*` 的版本从 `"3.3.3"` 改为 `"3.3.7"`
（24 个：capability-drawio-official、capability-midi、capability-rtf、core、renderer-chm、
renderer-data、renderer-design、renderer-dicom、renderer-drawing、renderer-eda、renderer-email、
renderer-epub、renderer-geo、renderer-hangul、renderer-image、renderer-iwork、renderer-media、
renderer-ofd、renderer-presentation、renderer-signature、renderer-spreadsheet、renderer-typst、
renderer-word、renderer-wordperfect）。

**24 个全部用 3.3.7**——`renderer-signature` 亦已发布 3.3.7（早前扫描时的 3.3.6 是过期快照），
不混版。

- [ ] **Step 2: 同步 CDN 直链**

`apps/web/src/lib/foreignAssets.ts` 的**两处**（`:8` 注记与 `:17` 常量）：

```ts
// :8（文件头注记）
// 目录结构实测（Task 3，jsdelivr data API 逐包核对）：assets-standard@3.3.7 的
// :17（常量）
export const FOREIGN_ASSETS_CDN_DEFAULT = 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.3.7/viewer/';
```

**⚠️ 两处都要改**：`tools/check-foreign-deps.mjs` 的
`extractForeignAssetsCdnVersion()` 用正则 `/assets-standard@(\d+\.\d+\.\d+)/` 取
**全文首个**匹配 → **命中的是 `:8` 的注释**，不是 `:17` 的常量。
只改常量不改注记 → 门禁仍读到 3.3.3 → 与 core 3.3.7 不一致 → violation → CI 红。

**这步不做 CI 必红**——`tools/check-foreign-deps.mjs` 规则 (c) 校验 CDN 直链的
`assets-standard@x.y.z` 必须等于 `@file-viewer/core` 版本，不一致即 violation，
`ci.yml:80` 跑 `--check` 会 exit 1。

- [ ] **Step 3: 刷新 lockfile**

```bash
export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR
npx --yes pnpm@10.28.2 install
```

- [ ] **Step 4: 跑 foreign 门禁**

```bash
node tools/check-foreign-deps.mjs --check
```
Expected: 无输出（exit 0）

```bash
node tools/foreign-budget.mjs --check
```
Expected: 无输出（exit 0）

- [ ] **Step 5: 跑通用门禁 + e2e**

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm build
node .temp/e2e-gate/run.mjs --label batch3-fileviewer
```

- [ ] **Step 6: Commit**

```bash
git add apps/web/package.json apps/web/src/lib/foreignAssets.ts pnpm-lock.yaml
git commit -m "chore(deps): @file-viewer/* 24 包 3.3.3→3.3.7 + CDN 直链同步

foreignAssets.ts 的 assets-standard 直链必须与 @file-viewer/core 同版
（check-foreign-deps.mjs 规则 c 门禁），故随 core 一并改到 3.3.7。
已核实 10 个 assets-* 包均有 3.3.7 发布。"
```

#### 上游 3.3.7 体积口径变更（IEC 单位 + Intl 分组）

bump 到 3.3.7 后，`apps/web/e2e/b-foreign-office-3.spec.ts` 的 FOM-REMOTE-01 /
FOM-CONFIRM-01 两条用例转红（外域渲染器附件体积标签断言）。**根因是上游口径变更，
非本仓缺陷**：

- `@file-viewer/renderer-email` **3.3.3** 的 `dist/email.js` 内联 `formatBytes`
  （B/KB/MB/GB/TB，KB 起一位小数）——1,100,000 B → `"1.0 MB"`；
- `@file-viewer/renderer-email` **3.3.7** 重构到 core 的 i18n runtime：
  `dist/i18n/runtime.js` 的 `formatBytes: (v) => formatFileViewerBytes(locale, v)`，
  实现在 `@file-viewer/core@3.3.7` `dist/i18n/format.js`——**IEC 单位
  `['B','KiB','MiB','GiB','TiB']`**、`exponent = max(0, min(4, floor(log(bytes)/log(1024))))`、
  值 `bytes / 1024 ** exponent`、`maximumFractionDigits: exponent ? 1 : 0`（**最多**一位
  小数，故 1 MiB 出 `"1 MiB"` 而非 `"1.0 MiB"`）、数字分组走 `Intl.NumberFormat(locale, …)`
  ——1,100,000 B → `"1 MiB"`。
  （3.3.3 的 `dist/i18n/` 下无 `format.js`，只有 messages.*——口径确系本次新增。）

**断言如何对齐**：e2e 侧新增 `formatBytesLikeForeign(page, bytes)`——**三要素复刻 +
Intl 分组委派**（不是四要素逐字复刻）：逐字复刻上游 `formatFileViewerBytes` 的
单位表/指数/小数位三要素（不复刻单个样例值，上游再改口径时该断言仍能暴露差异、
作为升级复核点），而**数字分组一项是委派** core 导出的 `formatFileViewerNumber`
（上游 `formatFileViewerBytes` 内部亦调它；本仓 eslint 禁裸 `Intl.*`，委派上游实现
既过门禁又保证同参）。
**委派与复刻的差别（须知情）**：Intl 分组一项随上游 `formatFileViewerNumber` 一同
变动——上游改该函数时本仓 helper **跟着变、断言不会红**（该面丧失鉴别力）；单位表/
指数/小数位三项是本仓自有实现，上游改这三项时断言会红。
locale 取**浏览器的首选语言**
候选、经 core 导出的 `normalizeFileViewerLocale` 解析——因**本仓装配外域渲染器时不
传 locale**（`apps/web/src/lib/foreignRenderers.ts` 的 `pluginMount` 组装的 context
只有 `filename`/`sourceFile`/`signal`/`renderNestedBuffer` 四个字段），上游按浏览器
语言解析，helper 与之同参（locale 不写死）。受影响断言 4 处（`leaf.pdf` ×2、
`pad.bin` ×2），全部改走该 helper。

**vviewer 自有面为何不动**：`apps/web/src/lib/storageHealth.ts:261` 的 `formatBytes`
（KB/MB/GB/TB 口径）是 vviewer 自有的存储健康区与下载进度/确认卡文案事实源，与上游
无关，故一律不改；`.vv-dl-confirm-size`（远端下载确认卡，vviewer 自有面）仍走
`formatBytesLike`（自有口径 helper）。**两个面各自断言、并存不统一**——统一口径需
上游改或本仓改外域渲染器 DOM，不在本批范围。

---

### Task 6: toml 0.9 → 1.2.3

**Files:**
- Modify: `server/Cargo.toml`（`toml = "0.9"` → `"1.2.3"`）
- Modify: `server/Cargo.lock`

**Interfaces:**
- Consumes: 无
- Produces: 无（`toml::from_str` 的调用签名不变）

- [ ] **Step 1: 改约束**

`server/Cargo.toml`：`toml = "0.9"` → `toml = "1.2.3"`

注意：1.x 版本号带 `+spec-1.1.0` 后缀（如 `1.2.3+spec-1.1.0`），Cargo 的 semver 兼容
（build metadata 不参与比较），故 `"1.2.3"` 约束能匹配。

- [ ] **Step 2: 刷新 lockfile 并验证**

```bash
cd server && cargo update -p toml && cd ..
grep -A2 '^name = "toml"' server/Cargo.lock | head -3
```
Expected: `version = "1.2.3+spec-1.1.0"`

- [ ] **Step 3: 验证唯一使用点**

**解析语义已实测（控制器 scratch 项目，toml 1.2.3 + serde derive）**，四种行为与
0.9 一致：未知键被忽略 ✓、语法错误被拒 ✓、空文件合法 ✓、类型不符被拒 ✓
→ `server/src/config.rs:157` 的 `toml::from_str` 行为不变，**无需代码适配**。

`server/src/config.rs:157` 的 `toml::from_str(&text).map_err(...)` —— 签名不变，编译通过即验证。

```bash
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path server/Cargo.toml --workspace
```

- [ ] **Step 4: Commit**

```bash
git add server/Cargo.toml server/Cargo.lock
git commit -m "chore(deps): toml 0.9→1.2.3——唯一使用点 config.rs 的 from_str"
```

---

### Task 7: sha2 0.10 → 0.11.3 + hmac 0.12 → 0.13.0（必须同批）

**Files:**
- Modify: `server/storage/Cargo.toml`（`sha2 = "0.10"` → `"0.11"`、`hmac = "0.12"` → `"0.13"`）
- Modify: `server/storage/src/s3.rs:33`（import 加 `KeyInit`）、`:310`（`hex::encode` 的 bound）
- Modify: `server/Cargo.lock`

**Interfaces:**
- Consumes: 无
- Produces: 无

**为什么必须同批**：两者共用 digest 版本（sha2 0.11 → digest 0.11；hmac 0.13 → digest 0.11.2），
单独升任一个会导致 `Hmac<Sha256>` 的 trait 不匹配 → 编译失败。

**MSRV 事实（本批的实际下限由此决定）**：本批把依赖树的 MSRV 静默抬到了
**rustc ≥1.88**——`sha2 0.11.3` 是 edition 2024 / `rust-version = "1.88"`，
是本批四个新版本里要求最高的一个；`hmac 0.13` = 1.85、同批 `toml 1.2.3` = 1.85、
`notify 9.0` = 1.91（edition 均为 2024）。
**仓内无破口、CI 不会红**：仓内四个 `server/*/Cargo.toml`（`server/`、`server/core/`、
`server/storage/`、`server/worker/`）**全是 edition 2021 且均未声明 `rust-version`**，
仓内无 `rust-toolchain.toml`，CI 一律用 `dtolnay/rust-toolchain@stable`（跟随 stable，
不受本批 MSRV 抬升影响）。故本批的实际下限由 `sha2` 的 1.88 决定，而非仓内声明值。

- [ ] **Step 1: 改两个约束**

`server/storage/Cargo.toml`：`sha2 = "0.10"` → `sha2 = "0.11"`；`hmac = "0.12"` → `hmac = "0.13"`

- [ ] **Step 2: 改 import（必改）**

digest 0.11 把 `new_from_slice` 从 `Mac` trait **移到 `KeyInit` trait**（0.10 的 `mac.rs:33` 有，
0.11 搜不到）。hmac 0.13 已 `pub use digest::{self, KeyInit, Mac, ...}`。

**✅ 已编译实证（控制器 scratch 项目，sha2 0.11.3 + hmac 0.13.0 + digest 0.11.3）**：
本仓库的代码模式**逐字可用**——`hex::encode(Sha256::digest(data))` 编译通过
（`Output<Self>` 即 `Array<u8, U32>`，32 字节，满足 `AsRef<[u8]>` bound，**无需改写**），
`Hmac::<Sha256>::new_from_slice(key)` 只需 import 补 `KeyInit`；
`sha256_hex(b"abc")` 输出 `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`
（与标准 SHA-256 一致），hmac 输出非空。

`server/storage/src/s3.rs:33`：
```rust
use hmac::{Hmac, Mac};
```
改为：
```rust
use hmac::{Hmac, KeyInit, Mac};
```

否则 `s3.rs:316` 的 `HmacSha256::new_from_slice(key)` 编译失败。

- [ ] **Step 3: 编译验证 hex::encode 的 bound**

`server/storage/src/s3.rs:310`：
```rust
fn sha256_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}
```
`Digest::digest` 在 digest 0.11 仍存在，但返回类型从 0.10 的 `GenericArray` 变为
0.11 的 `Output<Self>`（`Array` 类型）。`hex::encode` 收 `AsRef<[u8]>`——
**`Array<u8, U32>` 是否满足该 bound 无法静态确证，必须编译验证**。

```bash
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings
```

若报 `Output<...>: AsRef<[u8]>` 不满足，改用显式 slice：
```rust
hex::encode(Sha256::digest(data).as_slice())
```

- [ ] **Step 4: 跑测试**

```bash
cargo test --manifest-path server/Cargo.toml --workspace
```

S3 SigV4 签名链有测试锚（`s3.rs:1093` 的 `sha256_hex(b"Welcome to Amazon S3.")`），
必须全绿——签名算法变了但输出必须一致。

- [ ] **Step 5: Commit**

```bash
git add server/storage/Cargo.toml server/storage/src/s3.rs server/Cargo.lock
git commit -m "chore(deps): sha2 0.10→0.11.3 + hmac 0.12→0.13.0——同批升

两者共用 digest 版本（digest 0.11），单独升任一个会 trait 不匹配。
digest 0.11 把 new_from_slice 从 Mac trait 移到 KeyInit trait，
s3.rs 的 import 需补 KeyInit。"
```

---

### Task 8: notify 8 → 9.0

> **✅ 已编译实证（控制器 scratch 项目，两版各编译一次）**：本仓库的代码模式
> （`type RawEvent = Result<Event, notify::Error>` + 闭包 handler
> `move |res: RawEvent| {...}` + `NotifyConfig::default().with_follow_symlinks(false)`
> + `watcher.watch(root, RecursiveMode::Recursive)`）在 **notify 9.0 与 8.2 下均编译通过，
> 逐字相同的代码，无需任何适配**。
> 逐项核实：`EventHandler` trait 签名两版相同（`handle_event(&mut self, event: Result<Event>)`）；
> `Config` 的 `Copy` 移除对本仓库无影响（Config 只在 `recovery.rs:523`/`:540` 以链式调用
> 构造后直接传值，无 Copy 语义依赖）；本仓库**完全不匹配 `ErrorKind`**（故上游说的
> 「ErrorKind 需加通配分支」对它无影响）；`Event` 来自 notify-types，两版字段相同
> （`kind`/`paths`/`attrs`）；`Error` 变体两版相同（`Generic`/`InvalidConfig`/`Io`）。
> → **Task 8 的改动面 = 只改 `server/Cargo.toml` 的版本号**。

**Files:**
- Modify: `server/Cargo.toml`（`notify = "8"` → `"9"`）
- Modify: `server/src/watch/recovery.rs`、`server/src/watch/hub.rs`、`server/src/watch/inspect.rs`、`server/src/watch/mod.rs`
  ——**仅在编译报错时**（实测 notify 9.0 下本仓库代码无需改动，见下方编译实证）
- Modify: `server/Cargo.lock`

**Interfaces:**
- Consumes: 无
- Produces: 无

**上游 v8→v9 破坏点**：`Watcher::paths_mut` 移除（改 `update_paths`）、
`Watcher::watched_paths` 返回 `Vec<WatchedPath>`、`Config` 不再实现 `Copy`、
`PathOp` 变 `#[non_exhaustive]`、`ErrorKind` 需加通配分支。

- [ ] **Step 1: 改约束**

`server/Cargo.toml`：`notify = { version = "8", optional = true }` → `notify = { version = "9", optional = true }`

notify 9.0 要求 Rust 1.91+，本机 1.99.0 满足；仓库未声明 `rust-version`，CI 用 `stable`。

- [ ] **Step 2: 编译并记录全部错误**

```bash
cd server && cargo update -p notify && cd ..
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings 2>&1 | tee "$TMPDIR/notify9-errors.log"
```

Expected: 列出所有需适配的点（`paths_mut`、`Config` 的 Copy 语义、`ErrorKind` 匹配等）。

- [ ] **Step 3: 逐个适配**

按 `$TMPDIR/notify9-errors.log` 逐条改 `server/src/watch/` 下 4 个文件。已知需重点核对：
- `recovery.rs:11` 的 `use notify::{...}` 导入列表
- `hub.rs:125`、`inspect.rs:75`、`mod.rs:56` 的 `notify::event::*` 导入与匹配
- `ErrorKind` 的匹配需加 `_ =>` 通配分支（`PathOp` 现为 `#[non_exhaustive]`）

**不要**放宽既有断言来绕过——watch 域的语义变更（事件 kind 分类细化、
`Config::default()` 的 event kinds 恢复 v8 默认）需逐条判读是「9.0 的正确行为」
还是「破坏了本仓库语义」。

- [ ] **Step 4: 跑测试**

```bash
cargo test --manifest-path server/Cargo.toml --workspace
```

- [ ] **Step 5: Commit**

```bash
git add server/Cargo.toml server/src/watch/ server/Cargo.lock
git commit -m "chore(deps): notify 8→9.0——watch 域 API 适配

paths_mut 移除（改 update_paths）、watched_paths 改返回 WatchedPath、
Config 不再 Copy、PathOp 变 non_exhaustive、ErrorKind 需通配分支。"
```

---

### Task 9: pako 2.2.0 → 3.0.3 + 删 @types/pako + 改具名导入

**Files:**
- Modify: `packages/vviewer-render-diagram/package.json`（`pako` 版本、删 `@types/pako`）
- Modify: `packages/vviewer-render-diagram/src/markdown/diagrams.ts:107`、`:122`
- Modify: `pnpm-lock.yaml`

**Interfaces:**
- Consumes: 无
- Produces: 无

**⚠️ pako 3.0.3 没有 default 导出**（实测 `dist/pako.mjs` 与 `dist/pako.cjs.js` 的
`export default`/`exports.default` 计数均为 0；**且 Vite 构建产物实测确认**——
控制器在 scratch 项目用 vite 8.3.4 + rolldown 构建 `import * as pakoAll from 'pako'`，
产物运行结果 `hasDefault: false`、具名 `deflateRaw` 类型为 `function`
→ Vite 的 CJS interop 产出 `__exportAll` 形态，**不补 default**）。
现有 `const { default: pako } = await import('pako')` 会得到 `undefined` →
**运行时 TypeError，类型检查与 lint 都抓不到**。

- [ ] **Step 1: 改 package.json**

`packages/vviewer-render-diagram/package.json`：
- `dependencies.pako`: `"^2.2.0"` → `"^3.0.3"`
- **删** `devDependencies["@types/pako"]` 整项

**顺序约束**：pako 2 不带类型（`types` 字段为空），`@types/pako` 在 pako 2 时代是必需的；
必须先升 pako 到 3 才能删 `@types/pako`，否则类型全失。

- [ ] **Step 2: 改两处导入**

`packages/vviewer-render-diagram/src/markdown/diagrams.ts:107`（`createPlantumlUrl`）：
```js
const { default: pako } = await import('pako');
const bytes = pako.deflateRaw(new TextEncoder().encode(source), { level: 9 });
```
改为：
```js
const { deflateRaw } = await import('pako');
const bytes = deflateRaw(new TextEncoder().encode(source), { level: 9 });
```

`:122`（`createKrokiUrl`）：
```js
const { default: pako } = await import('pako');
const bytes = pako.deflate(new TextEncoder().encode(source), { level: 9 });
```
改为：
```js
const { deflate } = await import('pako');
const bytes = deflate(new TextEncoder().encode(source), { level: 9 });
```

**输出类型兼容**（已读 `dist/pako.d.ts` 核实）：输入未收窄
（`DeflateInput = Uint8Array | ArrayBuffer | string`）；收窄的是输出（3.0.1 起为
`Uint8Array<ArrayBuffer>`）。本仓库两处随后以 `bytes.length` + 下标遍历转 base64 → 兼容。

- [ ] **Step 3: 刷新 lockfile 并跑门禁**

```bash
export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR
npx --yes pnpm@10.28.2 install
pnpm typecheck
pnpm test
```
Expected: 全部通过（`@types/pako` 已删且 pako 3 自带 `dist/pako.d.ts`）

- [ ] **Step 4: 补编码向量回归断言（Review Focus #1）**

PlantUML 与 kroki 的编码向量「已对官方服务器实测锚定（2026-10-30）」——
升级后必须验证生成 URL 与升级前**逐字节一致**，不能只看「没报错」。

`packages/vviewer-render-diagram/test/` 下现无覆盖这两条链的用例（只有 `errors.test.ts`
与 `mermaidFail.test.ts`）。**新建 `packages/vviewer-render-diagram/test/diagramUrlEncoding.test.ts`**，
用**升级前（pako 2）实测的基线向量**做断言：

```ts
import { describe, expect, it } from 'vitest';
import { createKrokiUrl, createPlantumlUrl } from '../src/markdown/diagrams';

const SRC = '术语\n: 定义';

// 基线向量由 pako 2.2.0 实测（2026-12-01，升级前锁定）；
// PlantUML 走 raw deflate + 字母表重排，kroki 走 deflate + base64url。
//
// ⚠️ **2026-12-03 订正（本段原值有误，控制器笔误）**：原 PlantUML 常量写作
// `UpPd/OlrQxci59wkc/LaPoS0`，**该值不可能由本仓代码产生**——PlantUML 的自定义字母表是
// `0123456789A-Za-z-_`（`packages/vviewer-render-diagram/src/markdown/diagrams.ts:98`），
// **不含 `/`**；标准 base64 的 `/`（索引 63）在字母表重排时映射到 PlantUML 的 `_`
// （`diagrams.ts:112`）。原值来自基线脚本重排正则**漏了字符类里的 `/`**，故把中间态的
// base64 字符写进了断言。正确值为 `UpPd_OlrQxci59wkc_LaPoS0`。
//
// ⚠️ **另一处需登记的事实（pako 3.0.0 的 `legacyHash` 默认由 `true` 翻为 `false`，
// 上游 CHANGELOG 明载）**：约 **1.9%（ASCII）/ 13.5%（CJK）** 的输入其压缩字节会漂移
// （真实 PlantUML 语料**全漂**）；但两版产出的都是**合法 DEFLATE**，且实测
// **PlantUML 官方与 kroki.io 对新旧 URL 均返 200 且 SVG 的 md5 相同** →
// 「外部服务器 404/解析失败」这一原始风险**经验证不成立**。控制器裁决：
// **接受 pako 3 的默认**（不加 `legacyHash: true`）——该选项是 zlib 1.2.3 之前的
// **已废弃**哈希函数，上游 pako 3 主动翻转默认值，opt 回旧哈希等于把行为永久冻结在旧算法；
// 而旧 URL（可能已被存进用户文档）仍然可用（已实测 200 + 相同 SVG）。
// 下面的断言锚的是**该短输入**（它恰好不漂移），因此它守的是「编码管线结构未变」；
// 字节漂移的事实与外部验证结论记录在实现报告与本 plan 的 Task 9 段。
describe('图表 URL 编码向量（pako 升级回归锚）', () => {
  it('PlantUML 编码向量稳定', async () => {
    const url = await createPlantumlUrl(SRC);
    expect(url).toContain('UpPd_OlrQxci59wkc_LaPoS0');
  });

  it('kroki 编码向量稳定', async () => {
    const url = await createKrokiUrl('https://kroki.io', 'plantuml', SRC);
    expect(url).toContain('eNp7Nmf9i_VruawUnq6b9WRnJwBK-Akt');
  });
});
```

跑：
```bash
pnpm vitest run packages/vviewer-render-diagram/test/diagramUrlEncoding.test.ts
```
Expected: PASS

**若失败**（两个常量都变了）→ 说明 pako 3 改变了压缩输出，**必须停下报告**，
不得直接改常量了事——需确认 pako 3 的 zlib 版本变化是否改变了输出字节，
并据此判断外部服务器（PlantUML 官方 / kroki.io）能否解析。
（实测基线时用的是 zlib 语义；pako 3 若同步了新 zlib，输出可能确实改变。）

- [ ] **Step 5: Commit**

```bash
git add packages/vviewer-render-diagram/package.json packages/vviewer-render-diagram/src/markdown/diagrams.ts packages/vviewer-render-diagram/test/ pnpm-lock.yaml
git commit -m "fix(deps): pako 2→3 改具名导入——3.0.3 已无 default 导出

pako 3 的 dist/pako.mjs 无 export default，现有 const { default: pako }
会得到 undefined，运行时 TypeError（类型检查与 lint 均抓不到）。
改用具名导入 deflateRaw / deflate。pako 3 自带类型，故删 @types/pako。"
```

---

### Task 10: comrak 0.56.0 → 1.2.0（含安全修复）

**Files:**
- Modify: `server/core/Cargo.toml:71`（`version = "0.56.0"` → `"1.2.0"`）
- Modify: `server/core/src/compute/markdown.rs`（基线冻结断言 + 行为适配）
- Modify: `packages/vviewer-markdown-engine/src/**`（**仅当**双引擎对拍发现不一致时）
- Modify: `server/Cargo.lock`

**Interfaces:**
- Consumes: 无
- Produces: 无

**这是本批唯一带安全修复的子项**：0.56.0 自身带一批 quadratic 洞（0.57.0 修
description list / Anchorizer / pathological emphasis / relaxed autolink / footnote parse；
0.58.0 修 HTML table cell）；1.2.0 另修「present since before v1」的残留项
（unclosed inline footnotes、strikethrough/highlight delimiter runs）。
本仓库 `server/core/src/compute/markdown.rs` 同时开了 `table`+`description_lists`+
`inline_footnotes`+`strikethrough`+`highlight` → **全部命中**。

**API 预期无需改代码**（已逐字段核实 0.56.0 vs 1.2.0，**且已编译实证**——
控制器 2026-12-02 在 scratch 项目用
`comrak = { version = "=1.2.0", default-features = false, features = ["shortcodes"] }`
编译并运行通过：本仓库用到的全部字段（`extension.shortcodes` / `table` /
`description_lists` / `inline_footnotes` / `header_id_prefix` /
`header_id_prefix_in_href`，以及 `render.r#unsafe`——**注意仍是 `r#unsafe`，
1.2.0 未改该字段名**）全部存在且可赋值，实际渲染输出正常（表格 + emoji shortcode 生效））：
`markdown_to_html` 签名一致、
`Options<'c>` 生命周期两版都有、`#[non_exhaustive]` **只禁外部 struct literal 构造、不禁字段读写**
→ 现有 `Options::default()` + `options.extension.table = true` 模式仍成立；
本仓库在用的 12 个 extension 字段 + `render.r#unsafe` + `render.hardbreaks` 全部存在；
feature `shortcodes` 仍在。

- [ ] **Step 1: 先冻基线（不可跳过，Review Focus #5）**

Rust 侧断言全是 `html.contains(...)` 子串 → **结构差异不会让测试变红**。
必须在**升级前**把 description list 与 header id 的当前输出冻结成精确断言。

在 `server/core/src/compute/markdown.rs` 的测试模块里，紧跟
`description_list_renders`（:411）与 `heading_anchor_href_matches_id_including_prefix_and_duplicates`（:321）
之后，新增两个测试，断言**完整 HTML 片段**（不是子串）：

```rust
#[test]
fn baseline_description_list_structure() {
    // 基线冻结（comrak 1.2.0 升级前）：description list 的完整嵌套形态。
    // 1.x 的 description list 语义会变（`:` 遵循 list marker 规则、
    // details 间空行使其 loose），本断言用于升级前后 diff。
    // 基线值由 comrak 0.56.0 实测（2026-12-01）。
    let html = render("术语\n: 定义", false);
    assert_eq!(html, "<dl>\n<dt>术语</dt>\n<dd>定义</dd>\n</dl>\n");
}

#[test]
fn baseline_heading_id_and_empty_title() {
    // 基线冻结（comrak 1.2.0 升级前）：header id 的前缀、重名去重序列、
    // 以及空标题的 id 值。1.x 起空标题不再为空而是得 "-1"（Anchorizer 以 "" 预占），
    // 故本断言在升级后**预期会 FAIL**——那正是它存在的意义。
    // 基线值由 comrak 0.56.0 实测（2026-12-01）。
    let html = render("# 中文标题\n\n# 中文标题\n\n# \n", false);
    assert_eq!(
        html,
        "<h1 id=\"user-content-中文标题\">中文标题<a href=\"#user-content-中文标题\" aria-label=\"Link to heading '中文标题'\" data-heading-content=\"中文标题\" class=\"anchor\"></a></h1>\n\
         <h1 id=\"user-content-中文标题-1\">中文标题<a href=\"#user-content-中文标题-1\" aria-label=\"Link to heading '中文标题'\" data-heading-content=\"中文标题\" class=\"anchor\"></a></h1>\n\
         <h1 id=\"user-content-\"><a href=\"#user-content-\" aria-label=\"Link to heading ''\" data-heading-content=\"\" class=\"anchor\"></a></h1>\n"
    );
}
```

**期望值由 comrak 0.56.0 实测取得**（2026-12-01，用同款 Options 配置跑独立 probe），
**不得凭猜测填值**。若 `render` 的输出与本 plan 的期望值不符（说明本仓库的
`render` 与 probe 的 Options 配置有差异），**先核对 `render` 的实际 Options 设置**
（`server/core/src/compute/markdown.rs:55-81`），再以 `assert_eq!(html, "")` 触发一次
失败、从失败信息取实际值填入。**不要**用 `trim()` 或 `contains` 放宽——否则失去 diff 能力。

跑：
```bash
cargo test --manifest-path server/Cargo.toml --workspace baseline_
```
Expected: 两个测试 PASS（基线已固化为断言）

- [ ] **Step 2: 改约束并刷新 lockfile**

`server/core/Cargo.toml:71`：
```toml
comrak = { version = "1.2.0", default-features = false, features = ["shortcodes"], optional = true }
```

```bash
cd server && cargo update -p comrak && cd ..
```

- [ ] **Step 3: 编译并记录行为差异**

```bash
cargo test --manifest-path server/Cargo.toml --workspace 2>&1 | tee "$TMPDIR/comrak12.log"
```

**预期**：两个 baseline 测试会 FAIL（输出变了），这是**预期结果**——它们的用途就是暴露 diff。

- [ ] **Step 4: 逐条判读（三分法）**

对每个失败/diff，必须判定属于以下三类之一：

1. **1.x 的正确行为变了** → 接受并更新基线断言（commit message 须说明行为差异）。
2. **破坏了本仓库的既有语义** → 适配代码（非断言）。
3. **破坏了双引擎指纹契约（D8）** → 前端 markdown-it 引擎必须同批改。

**受影响范围已收敛到 2 类**（本仓库未开 math / superscript / subscript）：
- **description lists**（`ext.description_lists = true`，:62）
- **header IDs**（`ext.header_id_prefix` + `ext.header_id_prefix_in_href`，:79-80）

不接受「批量改断言让它绿」。

**✅ 控制器实测补遗（2026-12-02，双版本对拍 probe，判定「受影响范围」需收窄为 1 类）**

控制器用同一份仓库 Options 复刻（table/strikethrough/tasklist/autolink/footnotes/
description_lists/shortcodes/highlight/insert/inline_footnotes 全开 + `header_id_prefix`
+ `render.unsafe`）跑了 comrak **0.56.0 与 1.2.0 双版本对拍**（同一 probe crate 引两个
版本，逐样例 diff）：

| 样例 | 0.56.0 → 1.2.0 | 结论 |
|---|---|---|
| 描述列表-紧贴（`术语\n: 定义`） | **完全相同**（`<dl>\n<dt>术语</dt>\n<dd>定义</dd>\n</dl>`） | 未变 |
| 描述列表-中间空行 | **完全相同**（`<dd>\n<p>定义</p>\n</dd>`） | 未变 |
| 描述列表-多项 | **完全相同** | 未变 |
| 空标题 ×1 | `id="user-content-"` → **`id="user-content--1"`** | **变了** |
| 空标题 ×2 | `user-content-` / `user-content--1` → **`user-content--1` / `user-content--2`** | **变了** |
| 空标题 ×3 | `-` / `--1` / `--2` → **`--1` / `--2` / `--3`** | **变了** |
| 中文重名标题 / 中英混合标题 | 完全相同 | 未变 |
| CMP-05 样本（表格+任务列表+删除线） | 完全相同 | 未变 |
| `==mark==` / `++ins++` / `^[note]` | 完全相同 | 未变 |

→ ⚠️ **本段结论已被 Task 10 评审推翻（2026-12-03，订正见下）**：上面的「唯一的行为变化
是空标题的 header id」是**基于上表这批自选样例**得出的**过度结论**——上表只覆盖了
紧贴 / 中间空行 / 多项无空行三种 description list 形态、且脚注域只测了一个
`^[note]` inline 样例，**恰好绕开了被改的形状**。0.56.0→1.2.0 跨 **v1.0.0 /
v1.1.0 / v1.2.0 三个 minor**，上游 CHANGELOG 明载本仓**已开启**的两个扩展有输出变更：

- **footnotes**（`ext.footnotes` + `ext.inline_footnotes` 均开）：v1.1.0
  「Footnotes have been specced」——未定义引用「留作原样」且**内部强调号会被解析**
  （1.2.0 `parser/inlines.rs:1985` 用 `is_defined` 判定；0.56.0 `parser/mod.rs:2350`
  的 `find_footnote_references` 把节点**还原成原始文本、不重解析强调**）；重名标签改为
  「首个定义优先」（1.2.0 `parser/mod.rs:3020` 附近 `for node in duplicates
  { node.detach() }`），而 0.56.0「每个定义都渲染」；脚注编号改为阅读序；空脚注定义
  后新增换行。
- **description lists**（`ext.description_lists` 开）：v1.2.0「Description lists have
  been specced」——新增 `loosen_description_item`（1.2.0 `parser/mod.rs:2811`，由
  `:2746` 调用）使「**details 之间**有空行 ⇒ item 变 loose」（0.56.0 无此函数）；
  `parse_description_item_prefix` 由 `container.first_child()`（0.56.0
  `parser/mod.rs:488`）改为 `container.last_child()`（1.2.0 `parser/mod.rs:786`）
  →「描述列表后的空行不再惰性续接」；「`:` 遵循 list marker 规则」（`a\n:` 现在是
  描述列表、内容可换行起始、5+ 空格成缩进代码）。

→ **教训（写给后续任务）**：跨多个 minor 的升级，「双版本 probe 逐样例对比」**不能**
用自选样例的「全同」结论反推「唯一差异」——**必须先读上游 CHANGELOG**（在 cargo
registry 的 crate 包里，如 `~/.cargo/registry/src/*/comrak-1.2.0/CHANGELOG.md`）按
其列出的条目定样例，再判读。本段原结论对**空标题 id** 这一条仍然成立且根因不变：
comrak **1.2.0** 的 `src/html/anchorizer.rs` 的 `Anchorizer::new()` 把**空串预占**进
`ids`（`HashSet::from([String::new()])`），而 **0.56.0** 是 `HashSet::new()`：

```rust
// comrak 1.2.0
pub fn new() -> Self { Anchorizer { ids: HashSet::from([String::new()]), next_suffix: HashMap::new() } }
// comrak 0.56.0
pub fn new() -> Self { Anchorizer { ids: HashSet::new(), next_suffix: HashMap::new() } }
```

→ 空标题的 base slug 是空串，1.x 预占后首个候选 `""` 已被占用 → 走 `-1` 后缀
（两版的 `anchorize` 循环体、`next_suffix` 语义**逐字相同**，只有初始 `ids` 差一个空串）。

**前端必须同批改（否则双引擎分叉）**：`packages/vviewer-markdown-engine/src/engine.ts` 的
`GfmAnchorizer` 是 comrak Anchorizer 的同款移植，但**没有预占空串**
（`private ids = new Set<string>()`）→ 本地模式空标题得 `user-content-`，
与远程 comrak 1.2.0 的 `user-content--1` **分叉**。
改法是**一行**：`ids` 初始化为 `new Set<string>([''])`（并注明出处：comrak 1.2.0
`Anchorizer::new()` 预占空串）。移植的 `anchorize` 循环与去重序列**已与上游逐字一致**
（含 `nextSuffix.set(base, uniq + 1)`），故只需对齐初始 `ids`。
注意 `assignHeadingIds`（`packages/vviewer-markdown/src/markdownRenderer.ts:325`）用的是
**另一个** `GfmAnchorizer` 实例，且远程模式下的 id 由 comrak 直接预填（该函数只保留原值），
本地模式下才由它生成 → 两处共用同一 class，改 class 即两端同步。

**⚠️ 现有指纹协议比不到 id（必须补强）**：`readMarkdownFingerprint`
（`apps/web/e2e-server/t-cmp.spec.ts:368`）只取 **tag+类名结构序列 + 空白规范化全文**，
**不比较 `id` / `href` 属性** → 上述空标题分叉**不会**让现有 CMP-05 变红，
D8 约束在「id 维度」上是**没被守住的**。Step 5 新增的对拍用例必须
**额外比对 heading 的 `id` 与标题内锚的 `href`**（否则这条改动的意义被架空）。

- [ ] **Step 5: 双引擎对拍（D8 硬约束）**

服务端 comrak 与前端 markdown-it 必须输出同形。

先跑 CMP-05：
```bash
node .temp/e2e-gate/run.mjs --label comrak-cmp05 --spec apps/web/e2e-server/t-cmp.spec.ts
```
Expected: PASS

**CMP-05 的样例是「表格 + 任务列表 + 删除线」，不含 description list 与 header id**
→ CMP-05 本身不直接覆盖本仓库命中的两条变更，但协议的「禁止单边演进」是横切约束。
**且 CMP-05 的指纹只比「结构 + 文本」、不比 id/href**（见上方实测补遗的 ⚠️ 条）
→ 光靠它**抓不到**空标题 id 分叉。

**必须补一条覆盖 description list 与 heading id 的 remote/local 对拍**：
在 `apps/web/e2e-server/t-cmp.spec.ts` 追加一个用例（与 CMP-05 同款结构），
样例含 description list（`"术语\n: 定义"`）与重名 heading（含中文标题），
断言 remote（Rust comrak）与 local（markdown-it）两次渲染的 DOM 指纹一致。

**该新用例必须比 `MdFingerprint` 更多**：除结构序列与文本外，**还要逐个比对
h1-h4 的 `id` 属性与标题内 `a.anchor` 的 `href`**——否则空标题 id 分叉
（远程 `user-content--1` vs 本地 `user-content-`）不会被发现，D8 在 id 维度仍是裸奔。
建议给 `readMarkdownFingerprint` 增加一个 `ids: string[]` 字段
（`Array.from(root.querySelectorAll('h1,h2,h3,h4')).map(el => el.id)`
与 `anchors: string[]`（`a.anchor` 的 href）一并采集），
**CMP-05 原有的两处 `expect` 不得放宽**。

```bash
node .temp/e2e-gate/run.mjs --label comrak-cmp05 --spec apps/web/e2e-server/t-cmp.spec.ts
```
Expected: PASS

**若对拍失败** → 属第 3 类：改 `packages/vviewer-markdown-engine/src/` 使两端重新同形
（改动面在**前端包**，与 Rust 侧解耦但**不分离交付**）。

- [ ] **Step 6: 跑通用门禁 + e2e**

```bash
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path server/Cargo.toml --workspace
pnpm lint && pnpm typecheck && pnpm test
node .temp/e2e-gate/run.mjs --label comrak-full
```

- [ ] **Step 7: Commit**

```bash
git add server/core/Cargo.toml server/core/src/compute/markdown.rs server/Cargo.lock \
        packages/vviewer-markdown-engine/ apps/web/e2e-server/t-cmp.spec.ts
git commit -m "fix(deps): comrak 0.56.0→1.2.0——修复 quadratic 复杂度暴露面

0.56.0 自身带一批 quadratic 洞（0.57/0.58 修 description list、
Anchorizer、pathological emphasis、relaxed autolink、footnote parse、
table cell）；1.2.0 另修 present-since-before-v1 的残留项
（unclosed inline footnotes、strikethrough/highlight delimiter runs）。
本仓库 table/description_lists/inline_footnotes/strikethrough/highlight
五项均开启 → 全部命中。

API 预期无需改代码（逐字段核实签名与 12 个 extension 字段一致，
non_exhaustive 不禁字段读写）。先冻基线再 diff，三分法逐条判读。
双引擎指纹协议为硬约束：description list 与 heading id 的 remote/local
对拍已补入 CMP-05 同款用例。"
```

---

### Task 11: reqwest 0.12 → 0.13.5（feature 改名 + TLS 信任源变更）

**Files:**
- Modify: `server/Cargo.toml:57`（`version = "0.12"` → `"0.13"` **且** `features = ["rustls-tls"]` → `["rustls"]`）
- Modify: `server/storage/Cargo.toml:38`（`version = "0.12"` → `"0.13"` **且** `features = ["rustls-tls", "stream"]` → `["rustls", "stream"]`）
- Modify: `server/Cargo.toml:55` 的注释（「同版本 0.12 与 vviewer-storage/native 汇聚同一包」→「0.13」）
- Modify: `server/Cargo.lock`

**Interfaces:**
- Consumes: 无
- Produces: 无

**⚠️ reqwest 0.13.5 已移除 `rustls-tls` feature**，不改则 cargo **编译期直接失败**
（报错点显式列出缺失 feature）——这是好事，会立刻暴露而非静默。

**已知行为变更**：0.12 的 `rustls-tls` = `rustls-tls-webpki-roots`（内置 webpki 根）；
0.13 的 `rustls` = `__rustls-aws-lc-rs` + `rustls-platform-verifier`（**系统信任库**）。
0.13.5 完全不含 webpki-roots 依赖 → feature 层面无法还原 webpki 根（D7 的裁决依据）。

- [ ] **Step 1: 改两处 feature**

`server/Cargo.toml:57`：
```toml
reqwest = { version = "0.13", default-features = false, features = ["rustls"], optional = true }
```

`server/storage/Cargo.toml:38`：
```toml
reqwest = { version = "0.13", default-features = false, features = ["rustls", "stream"], optional = true }
```

**✅ feature 组合已编译实证（控制器 scratch 项目）**：
`reqwest = { version = "0.13", default-features = false, features = ["rustls", "stream"] }`
编译通过，Cargo.lock 解析到**单版本 reqwest 0.13.5**（无版本分裂）；
两版 feature 名（`rustls` = `__rustls-aws-lc-rs` + `dep:rustls-platform-verifier` + `__rustls`、
`stream`）在 0.13.5 均存在。本仓库只用到 `header`/`redirect`/`Method`/`Client`，
均为 `rustls` 覆盖的核心能力 → **只改 feature 名与 version 即可**。

**⚠️ `version` 与 `features` 都要改**：只改 feature 名而 `version` 仍是 `"0.12"` →
不升级版本，feature 名在新版本里不存在会编译失败；但反过来只改 version 保留
`rustls-tls` → 同样编译失败（0.13 已移除该 feature）。两处必须同时改。

**⚠️ 两处必须同版本**：`server/Cargo.toml:55` 的注释记录了「同版本 0.12 与
vviewer-storage/native 汇聚同一包（Cargo.lock 零漂移）」——升版后须同步改注释里的
版本号，且两处 `version` 必须一致（否则 Cargo 会解析出两个 reqwest 版本，
「裁剪形态全图零 reqwest」的门禁仍成立，但会出现版本分裂）。

**注意 `version` 也要改**（`"0.12"` → `"0.13"`），否则 feature 名不被识别但版本不升，
cargo 会报 feature 不存在。

- [ ] **Step 2: 刷新 lockfile 并编译**

```bash
cd server && cargo update -p reqwest && cd ..
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings
```
Expected: 编译通过（feature 名改对了）

- [ ] **Step 3: 验证裁剪形态仍无 reqwest**

「裁剪形态 workspace 全图零 reqwest」是仓库既有断言锚点（`server/Cargo.toml` 注释明确记录）：

```bash
cargo tree --manifest-path server/Cargo.toml --workspace --no-default-features -i reqwest
```
Expected: `did not match any packages`（reqwest 不在裁剪图里）

```bash
cargo check --manifest-path server/Cargo.toml --workspace --all-targets --no-default-features
```
Expected: 编译通过

- [ ] **Step 4: 核对 storage 的 TLS 用法**

TLS 信任源从内置 webpki 根切到系统信任库，**编译期通过但运行时行为不同**。
需核对 `server/storage/src/` 是否用了 `danger_accept_invalid_certs`（若是，
TLS 信任源变更对其无影响）或 `add_root_certificate`（0.13 里语义变为
**追加**额外根证书到系统信任库，即 `Verifier::new_with_extra_roots`）。

```bash
grep -rn "danger_accept_invalid_certs\|add_root_certificate\|tls_built_in_root_certs" server/storage/src/ server/src/
```

若用了 `tls_built_in_root_certs`——该 API 在 0.13 已移除，需改。

- [ ] **Step 5: 真实 HTTPS 请求验证（Review Focus #3）**

编译期完全捕获不到 TLS 信任源变更。需跑一次真实 HTTPS：

- **kroki 转发**：`server/src/routes/kroki.rs` 的 `ReqwestKrokiHttp` →
  `POST /api/kroki`（需 `--compute` 与 token 配置）
- **storage native transport**：S3/WebDAV 的 reqwest 路径

若本地无外网可达的 kroki 服务端，用任意公共 HTTPS 端点验证 reqwest 客户端本身
（如 `https://example.com`）——只要能完成握手即证明系统信任库可用。

```bash
cargo test --manifest-path server/Cargo.toml --workspace
```

**放行条件**：本地能完成至少一次真实 HTTPS 握手。
**若本地无外网**，在 commit message 明确记录「TLS 运行时验证未执行（无外网）」，
并**在 CI 验证**（CI runner 有外网）——推送到 CI 后看 kroki/storage 相关 job 是否绿。

- [ ] **Step 6: Commit**

```bash
git add server/Cargo.toml server/storage/Cargo.toml server/Cargo.lock
git commit -m "chore(deps): reqwest 0.12→0.13.5——feature 改名 + TLS 信任源变更

0.13 移除 rustls-tls feature（不改则编译期直接失败）。改用 rustls
（= __rustls-aws-lc-rs + rustls-platform-verifier）：信任源从内置 webpki
根切到系统信任库，0.13.5 完全不含 webpki-roots 依赖。
已核对裁剪形态仍零 reqwest。"
```

---

### Task 12: @playwright/test 1.65.1 + @types/vscode 1.146

**Files:**
- Modify: `apps/web/package.json`（`"@playwright/test": "1.64.0"` → `"1.65.1"`）
- Modify: `apps/vscode/package.json`（`"@types/vscode": "~1.90.0"` → `"~1.146.0"`；`engines.vscode` 同步提；
  **另含 `"@playwright/test": "1.64.0"` → `"1.65.1"`**——`apps/vscode` 与 `apps/web` 两处都用
  playwright（实测 `apps/vscode/package.json:145` 与 `apps/web/package.json:56`），须同改保持一致）
- Modify: `pnpm-lock.yaml`

**Interfaces:**
- Consumes: 无
- Produces: 无

- [ ] **Step 1: 改 playwright 版本**

`apps/web/package.json` 的 `devDependencies`：`"@playwright/test": "1.64.0"` → `"1.65.1"`

（精确钉版，需改声明；这是本轮唯一要动的精确钉版前端包。）

- [ ] **Step 2: 改 @types/vscode 与 engines.vscode**

`apps/vscode/package.json`：
- `devDependencies["@types/vscode"]`: `"~1.90.0"` → `"~1.146.0"`
- `engines.vscode`: `"^1.90.0"` → `"^1.146.0"`

两处必须同步——`engines.vscode` 声明的最低 VSCode 版本要与 `@types/vscode` 匹配，
否则在旧 VSCode 上运行但用新 API 编译。

- [ ] **Step 3: 刷新 lockfile**

```bash
export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR
npx --yes pnpm@10.28.2 install
```

- [ ] **Step 4: 装匹配的浏览器二进制**

Playwright 1.65 的浏览器版本可能与 1.64 不同：

```bash
npx --yes pnpm@10.28.2 --filter web exec playwright install chromium
```

- [ ] **Step 5: 跑门禁**

```bash
pnpm typecheck
pnpm test
pnpm build:vscode
node .temp/e2e-gate/run.mjs --label playwright-bump
```

- [ ] **Step 6: Commit**

```bash
git add apps/web/package.json apps/vscode/package.json pnpm-lock.yaml
git commit -m "chore(deps): @playwright/test 1.65.1 + @types/vscode 1.146

engines.vscode 同步提到 ^1.146.0（须与 @types/vscode 匹配）。"
```

---

### Task 13: web-tree-sitter 0.25.10 → 0.27.2（资产重命名 + import 白名单）

**Files:**
- Modify: `packages/vviewer-highlight/package.json`（`web-tree-sitter`: `"~0.25.10"` → `"~0.27.2"`）
- Modify: `packages/vviewer-highlight/src/core-parse.ts:122`（`RUNTIME_WASM_FILE`）
- Modify: `packages/vviewer-highlight/src/worker.ts:169`（错误文案）
- Modify: `packages/vviewer-markdown/src/highlightDefault.ts:54-56,78`（`DEFAULT_RUNTIME_DIR`）
- Modify: `tools/grammar-builder/build.mjs:38`、`:125-143`、`:530`
- Modify: `tools/check-e2e-surfaces.mjs:113`
- Modify: `apps/vscode/scripts/collect-assets.mjs:9-10,36,295`
- Modify: `apps/vscode/src/host/protocol.ts:61`、`webviewPanel.ts:14`、`webview/assets.ts:8`
- Modify: `apps/web/src/lib/highlightClient.ts`
- Modify: `apps/web/scripts/check-pwa-build.mjs:70`
- Modify: `apps/web/vite.config.ts:835`（SW runtimeCaching urlPattern）
- Modify: 6 个测试文件 + 4 个 e2e 文件（见下）
- Modify: `pnpm-lock.yaml`

**代码路径引用点实测清单（控制器全仓 grep，17 处代码引用 / 9 个文件；注释与文档类引用可选改）**：
| 文件 | 代码引用点 |
|---|---|
| `apps/vscode/scripts/collect-assets.mjs` | `:36` 源路径、`:295` 拷贝目标 |
| `apps/web/src/lib/highlightClient.ts` | `:428` 注释、`:444` `warmHighlightAsset(\`\${baseUrl}tree-sitter.wasm\`)` |
| `apps/web/e2e/b-sw-runtime-cache.spec.ts` | `:139-141` mock 路由、`:485` family、`:942` url、`:1216-1218` 断言列表 |
| `apps/web/e2e/t-hl.spec.ts` | `:198` 断言、`:255` 匹配、`:261` 等待消息 |
| `apps/web/e2e/t-pwa.spec.ts` | `:281` 断言、`:841` `fetch('/tree-sitter.wasm')` |
| `apps/web/e2e/fix-pwa.spec.ts` | `:141` 断言 |
| `packages/vviewer-markdown/test/highlightDefault.test.ts` | `:28` `existsSync` 守卫 |
| `apps/web/scripts/check-pwa-build.mjs` | `:70` 注释（缓存名 `vv-runtime` 不变） |
| `packages/vviewer-highlight/src/core-parse.ts` | `:122` `RUNTIME_WASM_FILE` 常量 |

→ **改名后「高亮静默不生效」的传播面**：客户端预热（`highlightClient.ts:444`）、
SW 缓存路由（`vite.config.ts:835` 的 urlPattern）、vscode 扩展资产拷贝
（`collect-assets.mjs`）三处必须一致，否则请求 404 → 解析器初始化失败 → 前端落 hljs 兜底（不报错）。

**Interfaces:**
- Consumes: 无
- Produces: 运行时 wasm 统一名为 `web-tree-sitter.wasm`

**⚠️ 本项是跨包资产重命名迁移，不是单纯依赖升级。** 影响面 **25 个文件**
（15 生产/工具 + 6 测试 + 4 e2e），已全量 grep 确认。

**降级条款**：若出现难以快速定位的失败，允许**保持 `~0.25.10` 不做**——
仓库既有注释已明示「升级另行评估」，不做不构成回归。

- [ ] **Step 1: 改 import 白名单键表**

`tools/grammar-builder/build.mjs:122-143` 的注释明写「重提取条件：升级 web-tree-sitter
版本时，须核对新版 `tree-sitter.cjs` 的 `wasmImports` 键表与 `resolveSymbol` 兜底符号并同步更新此常量」。

**已实测两版差异**：

| 键 | 0.25.10 | 0.27.2 |
|---|---|---|
| `__stack_high` | ✗ | **✓ 新增** |
| `__stack_low` | ✗ | **✓ 新增** |
| `clock_time_get` | ✓ | **✗ 移除** |
| 其余 14 键 | ✓ | ✓ |

→ `RUNTIME_WASM_IMPORT_LITERALS` 加 `'__stack_high'`、`'__stack_low'`；
`clock_time_get` 可留（白名单是超集，留着无害）或删除。

同时更新该常量上方的注释，把「钉定 web-tree-sitter 0.25.10」改为「钉定 web-tree-sitter 0.27.2」。

- [ ] **Step 2: 改两处 wasm 路径拼接**

`tools/grammar-builder/build.mjs:38`（`resolvePackageRuntimeWasm`）：
```js
return path.join(path.dirname(require.resolve('web-tree-sitter')), 'web-tree-sitter.wasm');
```

`tools/grammar-builder/build.mjs:530`（`ensureRuntimeWasm`）：
```js
fs.copyFileSync(path.join(wtsDir, 'web-tree-sitter.wasm'), dest);
```
且 `dest`（拷到 `apps/web/static/` 根）的文件名与 `tools/check-e2e-surfaces.mjs:113`
的清单项、客户端的 `RUNTIME_WASM_FILE` 必须**三者一致**。

**决策点**：`apps/web/static/` 下的产物文件名改为 `web-tree-sitter.wasm`（与包内同名），
还是保留 `tree-sitter.wasm`（只改包内读取路径）？
**取前者**——三者同名，减少一处映射；随之需同步 `check-e2e-surfaces.mjs`、
`collect-assets.mjs`、vite SW urlPattern、PWA 缓存名。

- [ ] **Step 3: 改版本与前端 runtime 常量**

`packages/vviewer-highlight/package.json`：`"web-tree-sitter": "~0.25.10"` → `"~0.27.2"`
（同时更新该文件 `//` 字段里关于「升级另行评估」的注记 → 改为已升级的说明）。

`packages/vviewer-highlight/src/core-parse.ts:122`：
```ts
const RUNTIME_WASM_FILE = 'web-tree-sitter.wasm';
```

`packages/vviewer-highlight/src/worker.ts:169`：错误提示里的 `/tree-sitter.wasm` → `/web-tree-sitter.wasm`

`packages/vviewer-markdown/src/highlightDefault.ts:56`：
```ts
export const DEFAULT_RUNTIME_DIR = 'https://cdn.jsdelivr.net/npm/web-tree-sitter@0.27/';
```

**✅ CDN 直链必须同改（控制器实测 jsdelivr，硬证据）**：
```
web-tree-sitter@0.25/tree-sitter.wasm      → HTTP 200
web-tree-sitter@0.25/web-tree-sitter.wasm → HTTP 404
web-tree-sitter@0.27/web-tree-sitter.wasm → HTTP 200
web-tree-sitter@0.27/tree-sitter.wasm     → HTTP 404
```
→ 两版的 wasm 文件名**互不兼容**且无别名 → 运行时升 0.27 后 CDN 直链**必须**从
`@0.25` 改到 `@0.27`，否则运行时去 CDN 取 `tree-sitter.wasm` 会 404，
**表现为「高亮静默不生效」**（前端有 hljs 兜底，不报错）。

```
```
（**这是 §2.2 的唯一例外**：web-tree-sitter 的 CDN 直链是本项的必要条件，
其余 8 个 CDN 直链引擎不动。）

同步更新 `:54-55` 与 `:78`、`:64`（core-parse.ts）、`:8`（assets.ts）、
`:61`（protocol.ts）、`:14`（webviewPanel.ts）处的注释。

- [ ] **Step 4: 改 e2e 面清单与 vscode 资产收集**

`tools/check-e2e-surfaces.mjs:113`：
```js
path: 'apps/web/static/web-tree-sitter.wasm',
```

`apps/vscode/scripts/collect-assets.mjs:36`：
```js
runtimeWasm: 'apps/web/static/web-tree-sitter.wasm',
```
`:295` 的拷贝目标同步改为 `path.join(webviewDir, 'assets/web-tree-sitter.wasm')`。

- [ ] **Step 5: 改 SW urlPattern 与 PWA 缓存名**

`apps/web/vite.config.ts:835`：
```ts
urlPattern: /\/web-tree-sitter\.wasm$/,
```

`apps/web/scripts/check-pwa-build.mjs:70`：`['vv-runtime']` 的注释里提到
`/tree-sitter.wasm` → 改 `web-tree-sitter.wasm`。

- [ ] **Step 6: 改 6 个测试文件**

`packages/vviewer-highlight/test/runtime.test.ts:16`、
`packages/vviewer-highlight/test/queries-remote.test.ts:17,202,223`、
`packages/vviewer-highlight/test/local-grammars.test.ts:19`、
`packages/vviewer-markdown/test/highlightDefault.test.ts:28,178`、
`tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts:141`、
`tools/grammar-builder/test/build.test.ts`

全部把 `tree-sitter.wasm` 字面量改为 `web-tree-sitter.wasm`。

- [ ] **Step 7: 改 4 个 e2e 文件**

`apps/web/e2e/t-hl.spec.ts`、`apps/web/e2e/fix-pwa.spec.ts`、
`apps/web/e2e/t-pwa.spec.ts`、`apps/web/e2e/b-sw-runtime-cache.spec.ts`

同理替换字面量。

- [ ] **Step 8: 刷新 lockfile 并重建 grammar**

```bash
export XDG_RUNTIME_DIR=$TMPDIR/xdg && mkdir -p $XDG_RUNTIME_DIR
npx --yes pnpm@10.28.2 install
pnpm gen:sources
node tools/grammar-builder/build.mjs --fetch --lite
node tools/grammar-builder/build.mjs --self-build
```
Expected: cxx scanner 分支的 import 白名单门禁**不误拒**（Step 1 的键表更新生效）

- [ ] **Step 9: 跑门禁**

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm build
pnpm build:vscode
node tools/check-e2e-surfaces.mjs --stage=producer
node .temp/e2e-gate/run.mjs --label wts-027
```

- [ ] **Step 10: 验证 0.25 特有语义已重新校准**

两处 0.25 特有语义需确认在 0.27 下的行为：

1. **超时语义**：`packages/vviewer-highlight/src/core-parse.ts` 的注释写
   「web-tree-sitter 0.25 超时语义：丢弃已收集结果、返回空数组」，据此实现了
   「空区间 + 墙钟 ≥ 90% 预算 → 转失败走 hljs 兜底」的判据。
   → 跑 `packages/vviewer-highlight/test/runtime.test.ts` 确认超时用例仍绿；
   **（2026-12-03 订正：这条前提已被实测推翻）**——0.25 与 0.27 **两版都返回部分结果**
   （0.25.10 `timeoutMicros` 1/10/100/1000 μs → 4/4/43/590 条；0.27.2 `progressCallback`
   取消 → 100/200/550 条；全量 2000），**都不是空数组**；上游 v0.25.10 `api.h` 的
   「returning NULL」指的是 C 层 `ts_query_cursor_set_timeout_micros`、与 JS 绑定的
   `timeoutMicros` 选项不是同一层。→ 旧判据能兜住只是因为该形态**恰好**产出零区间、
   **非语义保证** → 1.2.0 必须**显式跟踪 `cancelled`**。
   若 0.27 的超时语义不同（e.g. 抛异常），需调整该判据并**在 commit message 记录**。

2. **`resolveSymbol` 闭包兜底**：`packages/vviewer-highlight/test/local-grammars.test.ts:46`
   记载 0.25.10 下 parse 首调抛 `TypeError: resolved is not a function`
   （vendored 的 C++ scanner 时代 wasm 产物导致）。0.27.2 的 `resolveSymbol` 已改为
   三级回退（`resolveGlobalSymbol` → `localScope` → `moduleExports`）。
   → 确认该测试的 yaml 用例在 0.27 下**不再**抛此错（若仍抛，说明历史故障复发，
   需重新评估 grammar 产物）。

- [ ] **Step 11: Commit**

```bash
git add -A
git commit -m "feat(highlight): web-tree-sitter 0.25.10→0.27.2——运行时 wasm 更名

0.27 的运行时文件更名 tree-sitter.wasm → web-tree-sitter.wasm，
影响 25 个文件（15 生产/工具 + 6 测试 + 4 e2e）。同步更新 grammar
构建器的 import 白名单键表（新增 __stack_high/__stack_low，移除
clock_time_get），否则 cxx scanner 的门禁会误拒。

CDN runtimeDir 由 web-tree-sitter@0.25 改到 @0.27（本项必要条件）。
0.25 特有的超时语义与 resolveSymbol 兜底已重新校准。"
```

---

### Task 14: worker 0.8.7 → 0.9.0

**Files:**
- Modify: `server/worker/Cargo.toml`（`worker = "0.8.7"` → `"0.9.0"`）
- Modify: `server/worker/src/**`（按编译错误适配）
- Modify: `server/Cargo.lock`

**Interfaces:**
- Consumes: 无
- Produces: 无

- [ ] **Step 1: 改约束**

`server/worker/Cargo.toml`：`worker = "0.8.7"` → `worker = "0.9.0"`

注意 Cargo caret 语义下 `0.8.7` 不覆盖 `0.9.0`，**必须改声明**。

- [ ] **Step 2: 编译并记录错误**

```bash
cd server && cargo update -p worker && cd ..
cargo clippy --manifest-path server/Cargo.toml -p vviewer-worker --all-targets -- -D warnings 2>&1 | tee "$TMPDIR/worker09.log"
```

**注意**：worker 的 wasm 面（`#[event(fetch)]`、`worker::Method`、`SendWrapper`）在
host 编译下被 `#[cfg(target_family = "wasm")]` 全部排除 → **host 编译覆盖不到**。
必须同时跑 wasm 构建：

```bash
cargo build --manifest-path server/Cargo.toml -p vviewer-worker --target wasm32-unknown-unknown
```
Expected: 编译通过

- [ ] **Step 3: 适配（按 `$TMPDIR/worker09.log`）**

已知需核对：`worker::Method` 的折返逻辑（源码注释「`worker::Method` 封闭枚举折返 Get」）、
`SendWrapper` 的接缝、`#[event(fetch)]` 入口签名。

- [ ] **Step 4: 跑门禁**

```bash
cargo test --manifest-path server/Cargo.toml --workspace
cargo build --manifest-path server/Cargo.toml -p vviewer-worker --target wasm32-unknown-unknown
cargo check --manifest-path server/Cargo.toml --workspace --all-targets --no-default-features
```

- [ ] **Step 5: Commit**

```bash
git add server/worker/ server/Cargo.lock
git commit -m "chore(deps): worker 0.8.7→0.9.0——Cloudflare Workers 适配层

0.x 的 minor 视为不兼容，必须改 manifest。wasm 面被 cfg(target_family=\"wasm\")
在 host 编译下排除，故必跑 wasm32 构建验证（CI 无此覆盖）。"
```

---

## 附录：批次与门禁对照表

| 批次 | Task | 涉及 lock | 额外门禁 |
|---|---|---|---|
| 一 | 1 | 无 | `pnpm install --frozen-lockfile`（证明 engines 不改 lock） |
| 一.五 | 2 | `pnpm-lock.yaml` | server-only 误判回归（祖先目录含 `/server/`） |
| 二 | 3、4 | `pnpm-lock.yaml`、`server/Cargo.lock`、`apps/desktop/src-tauri/Cargo.lock` | desktop 与 worker 的本地构建（CI 无覆盖） |
| 三 | 5-14 | 视子项 | 见各 Task |

**跨批次的固定门禁**（每个 Task 的验证步骤已含，此处为汇总）：

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm build && pnpm build:vscode
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path server/Cargo.toml --workspace
cargo check --manifest-path server/Cargo.toml --workspace --all-targets --no-default-features
node .temp/e2e-gate/run.mjs --label <batch>
```

**执行顺序**：Task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14。
**Task 2 必须先于 Task 3**（patch 键失配会阻断 install）；**Task 13 允许降级为不做**。
