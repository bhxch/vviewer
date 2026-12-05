# 设计：依赖升级批（前端 + Rust）——node 26 基线 + 三批可更新项

## 1. 背景与目标

### 1.1 起因

全量扫描前端（78 个直接依赖）与 Rust（49 个直接依赖，4 个独立 workspace）的可更新项，
产出一份依赖升级方案。扫描过程中发现两类问题：

1. **当前版本已暴露于已知安全风险**：`comrak 0.56.0` 自身带一批 quadratic 复杂度洞，
   而本仓库同时启用了受影响的 `table` 与 `description_lists` 扩展，
   且 `POST /api/compute/markdown` 在**默认部署形态（未配置 token）下不鉴权**。
2. **工具信号失真**：`pnpm outdated` 的 `wanted` 列取的是声明范围的**最低**满足版本，
   直接采信会得出「无可更新」的错误结论（详见 §7）。

### 1.2 目标

- 把前端与 Rust 两侧的可更新依赖按风险分层落地。
- 消除 comrak 的 quadratic 复杂度暴露面。
- 把 node 最低版本提到 26，CI 与本地开发环境一致。
- 每批可独立验证、独立回滚；原子提交，便于回溯。

### 1.3 已拍板的决策（brainstorm 记录 2026-12-01）

| # | 决策 | 理由 |
|---|---|---|
| D1 | **TypeScript 不升**，停在 `6.0.3` | TS 7 是 Go 原生移植（tsgo），compiler API 未完善，等 7.1（7.1.0-beta 于 2026-10-20 发布）。**连带**：`typescript-eslint` peer 范围 `>=4.8.4 <6.1.0`，6.0.3 在内，故 tseslint 可照常升到 8.74.0，两者不冲突 |
| D2 | **Node 最低版本 → 26**，落在 CI（**23 处** `node-version`）+ 根 `package.json` 的 `engines.node`，**不建 `.nvmrc`** | Node 26.14.0 已发布（2026-12-01），本地同为 26.14.0 |
| D3 | **`astral-sh/setup-uv` v6 → v10.4.1**（精确 tag），与 node 26 同批验证 | 跨 4 大版本，但本仓库唯一使用点（`ci.yml:365` 生成 PDF 夹具）无 `with:` 输入，风险低。**用精确 tag 而非浮动 tag**：上游 v8 起只发布精确 tag（`v8.0.0`…`v10.4.1`），浮动大版本 tag 止于 `v7`——写 `@v10` 会让 GitHub Actions 解析失败（评审实测 `git ls-remote --tags` 确认无 v8/v9/v10 浮动 tag） |
| D4 | **分三批，低风险先行** | 失败归因清晰，出问题好定位 |
| D5 | **comrak 同批升到 1.2.0** | 残余风险基本清零（§4.1） |
| D6 | **`@sveltejs/kit` 3.4.1 + 删 patch 作为独立子项，排在 batch 2 之前** | 升 3.4.1 需删本地 patch，属 manifest 变更。**且必须先于 batch 2**：已实测 pnpm 的 `patchedDependencies` 键与实际解析版本失配时直接 `ERR_PNPM_UNUSED_PATCH` 退出 1、不生成 lockfile——若 batch 2 先做全量 lockfile 刷新，kit 会被带到 3.4.1 而 patch 键仍是 `@sveltejs/kit@3.0.1`，`pnpm install` 当场失败 |
| D7 | **reqwest 0.13 用 `rustls` feature（系统信任库）** | 0.13.5 已移除 `rustls-tls` feature，且完全不含 webpki-roots 依赖——信任源固定为 `rustls-platform-verifier`（系统根证书库），feature 层面无法还原 webpki 根。**已知行为变更**：TLS 信任源从内置 webpki 根切换到系统信任库 |
| D8 | **双引擎指纹协议作为 comrak 升级的硬约束** | `packages/vviewer-markdown-engine/README.md` 明定「双引擎指纹对齐协议（横切语义契约，禁止单边演进）」，由 e2e `apps/web/e2e-server/t-cmp.spec.ts` 的 CMP-05 守护。comrak 1.2.0 改动的 description list / header id 语义正落在该契约覆盖范围内 → 若服务端输出变了，**前端 markdown-it 引擎必须同批改**，否则 CMP-05 必红 |

---

## 2. 范围

### 2.1 在范围内

| 侧 | 范围 |
|---|---|
| 前端 | 78 个直接依赖中，23 个范围内可升 + 30 个需改声明（共 53 个有更新）。其中 `@sveltejs/kit` 因需删 patch 而**独立为 batch 1.5，排在 batch 2 之前**（D6，§4.8），故 batch 2 的前端项为 22 项 |
| Rust | 49 个直接依赖中，17 个范围内可升 + 8 个需改约束（共 25 个有更新） |
| CI | 8 个 workflow 的 node 版本、setup-uv 版本、3 处遗留 artifact action 版本 |

### 2.2 明确排除（本轮不做）

| 项 | 理由 |
|---|---|
| **typescript 6.0.3 → 7.x** | D1：等 7.1 与 compiler API 完善 |
| **pnpm 10.28.2 → 11/12** | v11+ 装 standalone 原生二进制，darwin-x64 无 v11 独立包（需先装 Node ≥22.13 或改用 pnpm v12）；与 node 26 无关，另行评估 |
| **jsdom 30 → 31** | 跨大版本；node 26 下 engines 已满足，但独立于本轮范围，另排 |
| **wasm-bindgen `=0.2.129` → 0.2.130** | svgbob-wasm 精确钉版，需同步 wasm-bindgen CLI；与 grammar 自建链耦合，另行 |
| **grammar 源版本** | tree-sitter-grammars fork 版本与自建链强耦合，不在本轮 |
| **CDN 直链版本**（`cdnEngines.ts` 里 8 个引擎的钉版） | 钉在源码内，与 npm 依赖是两套版本面；另有实测锚定记录，不在依赖升级范围。**例外**：`web-tree-sitter` 的 CDN 直链（`highlightDefault.ts:56` 的 `web-tree-sitter@0.25`）是 3.8 的**必要条件**，故开例外（§4.4.4） |

### 2.3 反目标（什么算失败）

- **不做无验证的批量升级**：任何一项在本地或 CI 变红，必须定位原因而非回退整批。
- **不引入行为静默漂移**：comrak 1.2.0 有行为变更，必须由既有测试显式暴露并逐条裁决，
  不能靠「测试没红就算过」。
- **不动发布态语义**：`engines.node` 只作用于开发/CI，不得进入 npm 发布产物。

---

## 3. 约束

### 3.1 npm 发布态由脚本生成

发布版 `package.json` 由 `tools/pack-packages.mjs` 构造（字段白名单：`name`/`version`/
`private`/`type`/`main`/`types`/`exports`/`files`/`description`/`repository`/`license`/
`dependencies`/`contentHash`），**不含 `engines`**。

→ `engines.node` 是**开发与 CI 约束**，不影响 npm 消费者。这正是期望语义。

### 3.2 `engines` 的约束力是声明式而非硬门

仓库未设 `engine-strict`（pnpm 默认 false），低版本 node 只警告不报错。
`engines.node: ">=26"` 的作用是**明示意图 + 让 pnpm 给出明确信号**，真正的强制在 CI
（`node-version: 26`）。

### 3.3 三个独立 Cargo lock

`server/Cargo.lock`（workspace：主 crate + core + storage + worker）、
`apps/desktop/src-tauri/Cargo.lock`（独立 workspace）、
`packages/vviewer-render-diagram/tools/svgbob-wasm/Cargo.lock`（独立 crate）。
三者互不共享，升版需分别验证。

### 3.4 `pnpm/action-setup@v6` 与 pnpm 版本的关系

本仓库 `packageManager` 钉 `pnpm@10.28.2`，不触发 v11 的 standalone 分发路径。
**本轮不动 pnpm 版本**，故此约束暂不生效；若日后升 pnpm 11，需处理 darwin-x64 无独立包的问题。

### 3.5 Rust 约束写法决定升版是否需改 manifest

Cargo 的 caret 语义下，`0.x` 的 minor 视为不兼容：

| 约束写法 | 允许范围 | 升版需改 manifest？ |
|---|---|---|
| `"1"` / `"0.7"` / `"0.27"` / `"4"` 等 | 同 major 内全部 | 否（纯 lockfile 刷新） |
| `"0.56.0"`（comrak） | `>=0.56.0, <0.57.0` | **是** |
| `"0.8.7"`（worker） | `>=0.8.7, <0.9.0` | **是** |

→ batch 2 的 17 项 Rust 依赖约束**全部**是 caret 风格，可纯 lockfile 刷新；
batch 3 的 comrak / worker 是精确小版本，必须改 manifest。

### 3.6 e2e 的载荷敏感型 flaky（Task 2 实测发现）

`docs/e2e/README.md` §3.2 第 6 条已立 flaky 分诊协议：载荷敏感型仅在满载跑批现形，
**空载复跑绿即判 flaky、不追修**。

Task 2 实测印证并补足了该协议未覆盖的一格：
- 主仓（kit 3.4.1）全量跑批：`1817 passed / 4 failed`；
  **worktree（kit 3.0.1 + patch，同一批 spec）同样 4 failed、失败用例名逐条相同**
  → 失败与依赖升级无关，是环境性。
- 失败机制（Playwright error-context 页面快照实锤）：页面渲染出错误卡
  「无法预览此文件 both async and sync fetching of the wasm failed」——
  file-viewer 渲染器加载成功，**再去 CDN 拉 wasm 资产**那一步失败
  （`@file-viewer/assets-data@3.3.3/viewer/wasm/data/sql-wasm.wasm`，685235B，
  实测 CDN 本身 HTTP 200 可达）。
- 命中用例：`FO2-01` / `FO2-04` / `FO-04` / `UFB-03a`（全是 file-viewer 渲染面，
  断言超时 45s（`FIRST_RENDER_TIMEOUT`）/ 60s）。

→ **本批涉及 file-viewer 的任务（Task 5、Task 10 的双引擎对拍）必须用对照实验判失败归属**，
不能凭「跑批红了」下结论：判据 = 在**升级前状态**（git worktree，见 §3.7）跑同批 spec，
失败集合相同即为预存在。

### 3.7 对照实验的 worktree 位置与构建期资产清单

- worktree 位置：`.claude/worktrees/<name>`（`/.claude` 已被 `.gitignore` 覆盖，不污染仓库）。
  **注意** `git worktree add` 需写 `.git/worktrees`（沙箱内只读）→ 用
  `git worktree add` 会在「准备工作区」阶段失败；本批实际用的是 harness 的
  EnterWorktree 工具（自动落在 `.claude/worktrees/`）。
- 新 worktree 跑 e2e 前**必须补齐的构建期资产**（缺一即 build 失败，逐个报错）：
  | 资产 | 缺失时的报错 |
  |---|---|
  | `apps/web/static/grammars/*.wasm`（296 个） | 渲染面全空 |
  | `packages/vviewer-highlight/assets/`（queries/languages.json/themes.json） | `[web] tree-sitter 查询资产缺失` |
  | `tools/grammar-builder/languages.toml` + `build-list.json` | `修复命令：pnpm gen:sources`（需联网） |
  | `packages/vviewer-core/src/registry/generated-extensions.ts`（**真实清单**，非占位） | `[web] 扩展名清单生成物为占位空集` |
  | `packages/vviewer-render-diagram/src/markdown/svgbob-wasm-gen/` | `Could not resolve './svgbob-wasm-gen/svgbob_wasm.js'` |
  | `apps/web/e2e/fixtures/corpus/`（含 `manifest.json` **真实清单** 79234B + file-viewer 语料目录） | `FO2-00 语料一致性` 假失败 |
  | `.temp/e2e-gate/run.mjs` | 门禁执行器不存在 |

### 3.8 渲染输出无 snapshot 机制（推论需修正）

前端 markdown 测试是显式字符串断言（`toBe` / `toContain` / `toEqual`），
Rust 侧是 `html.contains(...)` 形式，**仓库无 `.snap` 文件、无 golden 目录**。

**修正后的推论**：无 snapshot 意味着「不会因形态变化而误红」，**同时也意味着
「不会因形态变化而报警」**。Rust 侧的 `contains` 子串断言对**结构**变化不敏感
（如 `<dd>` 内多包 `<p>`、header id 前缀策略变化）→ **行为变更可能静默通过**。

→ 义务：comrak 升级前**先冻基线**（§4.1.6a），使「逐条判读」有可比对象；
每处失败都要人工判读属于三分法的哪一类（§4.1.6b），不能批量改断言了事。

---

## 4. 关键设计决策

### 4.1 comrak：0.56.0 → 1.2.0（D5）

#### 4.1.1 风险事实（已逐条核实上游 changelog）

| 版本 | 发布日 | 修复的 quadratic case |
|---|---|---|
| 0.56.0（**当前**） | 2026-10-06 | — |
| 0.57.0 | 2026-10-21 | description list quadratic、Anchorizer quadratic、pathological emphasis、relaxed autolink scan、pathological footnote parse |
| 0.58.0 | 2026-10-25 | HTML table cell quadratic |
| 0.59.0 | 2026-10-26 | （0.x 线末位，仅加 `wikilinks_ignore_embeds` API） |
| 1.0.0 | 2026-11-17 | **引入**回归：escaped pipes in table cells（GHSA-7f8r-4rh5-vr5h）、autolink domains、non-literal emails |
| 1.1.0 | 2026-11-20 | **引入**回归：chained/long attribute blocks、unparsable attribute openers、deep nesting |
| 1.2.0 | 2026-11-23 | 修 1.0/1.1 全部回归 **+** "present since before v1" 的残留项 |

**"present since before v1" 的残留项**（1.2.0 才修，0.59.0 仍受影响）：
autolinks separated by `<`、`sourcepos_chars` on long lines、**unclosed inline footnotes**、
unclosed LaTeX math、**strikethrough and highlight delimiter runs**、
long `>` runs with alerts or multiline block quotes、unclosed HEEx directives。

#### 4.1.2 本仓库的暴露面

`server/core/src/compute/markdown.rs`：

| 扩展/选项 | 状态 | 命中哪个洞 |
|---|---|---|
| `ext.table = true`（:57） | 启用 | 0.58.0 修的 HTML table cell quadratic；1.0.0 回归的 GHSA（escaped pipes in table cells） |
| `ext.description_lists = true`（:62） | 启用 | 0.57.0 修的 description list quadratic |
| `ext.inline_footnotes = true`（:72） | 启用 | **1.2.0 才修**的 unclosed inline footnotes |
| `ext.strikethrough = true`（:58） | 启用 | **1.2.0 才修**的 strikethrough delimiter runs |
| `ext.highlight = true`（:70） | 启用 | **1.2.0 才修**的 highlight delimiter runs |
| `sourcepos_chars` | **未开启** | 不受影响 |
| alerts / multiline block quotes | **未开启** | 不受影响 |

暴露路径：`POST /api/compute/markdown`（`server/src/routes/mod.rs:85-86`）。

**鉴权状态（已核实，非「无鉴权」）**：该路由挂在 `protected` router 上，
`protected` 整体经 `routes/mod.rs:111-115` 的 `auth::auth_mw` 中间件，
要求 `Authorization: Bearer <token>`。但 `server/src/auth.rs:19-22` 明写
「**无 token 配置时全部放行**」→ **默认部署形态（未配置 `--token`）下不鉴权**。
配置了 token 的部署则有 Bearer 门。

另：路由还需 `--compute` 旗标 + native feature 双门才存在（`routes/mod.rs:74-83`），
body 上限 6MB（`COMPUTE_BODY_LIMIT`）。

→ 结论：**升 0.59.0 只能堵住 0.56.0 带来的洞，残留的 inline footnotes /
delimiter runs 仍然暴露**；升 1.2.0 才基本清零。这是 D5 的依据。

#### 4.1.3 API 兼容性（下载 crate 源码逐项比对，0.56.0 vs 1.2.0）

- `markdown_to_html(md: &str, options: &Options) -> String` — 签名**完全一致**。
- `Options<'c>` 生命周期参数两版都有，`Default` 派生都在。
- `Options` / `Extension` 在 1.2.0 标注 `#[non_exhaustive]`。该属性**只禁止外部用 struct
  literal 构造，不禁止字段读写** → 现有 `Options::default()` + `options.extension.table = true`
  模式**仍然成立**。
- 本仓库在用的 12 个 extension 字段（`table` `strikethrough` `tasklist` `autolink`
  `footnotes` `description_lists` `shortcodes` `highlight` `insert` `inline_footnotes`
  `header_id_prefix` `header_id_prefix_in_href`）+ `render.r#unsafe` + `render.hardbreaks`
  **在 1.2.0 中全部存在**（逐字段 grep 确认）。
- feature `shortcodes` 在 1.2.0 仍存在（`shortcodes = ["dep:emojis"]`），
  本仓库的 `default-features = false, features = ["shortcodes"]` 写法有效。

→ **预期 `server/core/src/compute/markdown.rs` 无需改代码。**

#### 4.1.4 行为变更（真正的风险）

1. **1.x 重定义扩展语义**（上游 CHANGELOG「Parser changes」段）：math（转义反斜杠、
   code math、dollar math 保留行尾）、description lists（`:` 遵循列表标记规则、
   紧跟空行时 item 变 loose）、superscript/subscript（后缀边界规则）、
   heading IDs（`header_id_prefix` 相关）。
2. **输出放大限制**（1.2.0 有意引入，代价是输出变化）：列表/脚注定义/描述项/围栏容器
   **嵌套封顶 100 层**（约 50 层列表），更深的标记按普通文本处理；自动补全的表格单元格
   **每文档一个配额**（`max(500K, 输入字节数)`）而非每表一个；CommonMark formatter 的
   容器前缀超 64 字节时写 lazy continuation。
3. `NodeValue::TableRow(bool)` → `TableRow(NodeTableRow)`（本仓库只用
   `markdown_to_html`，不直接操作 AST，风险低）。

#### 4.1.5 收敛后的受影响范围（只保留本仓库真开启的扩展）

1.x 的语义变更以 math / superscript / subscript 为主，但**本仓库未开启这三项**
（实测：`server/core/src/compute/markdown.rs` 的 `ext.*` 赋值共 12 项，无
`math_dollars`/`math_code`/`superscript`/`subscript`）。**真正命中的只有两条**：

| 1.x 变更 | 本仓库状态 | 命中点 |
|---|---|---|
| **description lists** | `ext.description_lists = true`（:62） | `:` 遵循 list marker 规则（`a\n:` 现在是 description list）、内容可换行开始、5+ 空格产生 indented code、details 间空行使其变 loose（loose 化会改变 `<dd>` 内是否包 `<p>`） |
| **header IDs** | `ext.header_id_prefix = Some("user-content-")`（:79）+ `ext.header_id_prefix_in_href = true`（:80） | 生成的 header ID 避开每一个写在 `header_id_prefix` 下的 ID；**空标题不再为空而是得 `-1`**，Anchorizer 以 `""` 预占 |

→ 「逐条判读」的范围从 6 类收敛到 **2 类**（description list、header id）。

#### 4.1.6 验收判据（三分法 + 双引擎硬约束 + 先冻基线）

**（a）先冻基线**（前置步骤，不可跳过）

仓库**确无** `.snap` / golden / snapshot 文件（`git ls-files` 查 `.snap`/`__snapshots__`/`golden` 皆空）。
但 Rust 侧 markdown 单测（`server/core/src/compute/markdown.rs` 15 个 +
`server/tests/compute_markdown.rs` 13 个）**全是 `html.contains(...)` 子串断言**——
如 `gfm_extensions_render` 只断言 `contains("footnote-ref") && contains("footnotes")`。

→ **无 snapshot 意味着「不会因形态变化而误红」，同时也意味着「不会因形态变化而报警」。**
§3.6 推论过强，须修正：行为变更**可能静默通过** `contains` 断言。

**因此 3.1 的第一步是在 0.56.0 上把 description list 与 header id 的当前输出冻结成精确断言**
（记录 `<dl>/<dt>/<dd>` 的精确嵌套形态、空标题的 id 值、重名标题的 `-1` 去重序列），
再升 1.2.0 做逐项 diff。**没有基线就没有「逐条判读」的对象。**

**（b）三分法判读**

失败或 diff 出现时，必须判定属于以下三类之一：

1. **1.x 的正确行为变了** → 接受并更新断言（需在 commit message 说明行为差异）。
2. **破坏了本仓库的既有语义** → 适配代码（非断言）。
3. **破坏了双引擎指纹契约（D8）** → **前端 markdown-it 引擎必须同批改**，
   使两端重新同形；这是「适配代码」且改动面在**前端包**，不在 Rust 侧。

不接受「批量改断言让它绿」。

**（c）双引擎指纹协议为硬约束（D8）**

`packages/vviewer-markdown-engine/README.md:26` 明定
「双引擎指纹对齐协议（横切语义契约，禁止单边演进）」——同文档 remote/local
双引擎 DOM 指纹必须一致，由 e2e `apps/web/e2e-server/t-cmp.spec.ts` 的
**CMP-05**（`t-cmp.spec.ts:385`）实测守护。

CMP-05 的样例是「表格 + 任务列表 + 删除线」（`t-cmp.spec.ts:79`），
**不含 description list 与 header id** → CMP-05 本身不直接覆盖本仓库命中的两条变更。
但协议的「禁止单边演进」是横切约束：**若服务端 comrak 改了 description list /
header id 语义而前端 markdown-it 未改，则两端在该输入上不再同形**——
即使 CMP-05 当前样例碰不到，也属协议违反。

→ **3.1 的验收清单必须包含**：
- CMP-05 e2e（`apps/web/e2e-server/t-cmp.spec.ts`）全绿；
- **description list 与 heading id 两类输入的 remote/local 对拍**（在 CMP-05 之外补一条
  覆盖这两类的用例，或扩展 CMP-05 样例）——这是「同批改本地引擎」义务的验证点；
- 若发现两端不同形 → 前端 markdown-it 引擎同批改（`packages/vviewer-markdown-engine/`），
  改动面在**前端包**，与 Rust 侧解耦但不分离交付。

#### 4.1.7 备选路径与否决理由

**升 0.59.0**（零行为变更、API 逐字段一致）曾是候选，但 §4.1.2 表明它不堵住
inline footnotes / delimiter runs 的残留洞，而该路由在默认部署形态下不鉴权。故否决。

### 4.2 `@sveltejs/kit` 3.0.1 → 3.4.1 并废弃本地 patch（D6）

仓库有 `patches/@sveltejs__kit@3.0.1.patch`，修 kit 的 server-only 误判：
当仓库路径的**祖先目录**含 `/server/` 段时（如 checkout 在 `<某处>/server/<app>`），
kit 3.0.1 的 `guard.js` 用绝对 `id` 匹配 `server_only_module_pattern`，
会把**每个**项目文件误判为 server-only。

patch 的修复：把匹配对象从绝对 `id` 改为 cwd 相对的 `project_relative_id`。

**上游已修同源 bug**（逐行核对 3.4.1 源码）：
`src/exports/vite/utils.js:207` 新增

```js
export function is_server_only_path(id, { root, node_modules, routes, assets }) {
	if (!id.startsWith(root + '/') || id.startsWith(node_modules + '/')) return false;
	const relative = id.slice(root.length);
	return (
		server_only_module_pattern.test(relative) ||
		(server_only_directory_pattern.test(relative) && ...)
	);
}
```

3.4.1 的 `guard.js` 改为调用该函数，逻辑与本仓库 patch **完全等价**。
且 patch 目标文件 `src/exports/vite/plugins/guard.js` 在 3.4.1 中仍存在。

→ **处置**：kit 升 3.4.1 的同时删除 `patches/@sveltejs__kit@3.0.1.patch` 与
`package.json` 的 `patchedDependencies` 整段（键写死 `@sveltejs/kit@3.0.1`，
不删则 pnpm 直接报错失配）。

**批次位置**：独立为 **batch 1.5**，排在 batch 2 之前。理由与实测见 §4.8。

**pattern 集已核实两版逐字节相同**（`utils.js:195-196`，3.0.1 与 3.4.1）：
`server_only_module_pattern = /[/.]server\.[^/]+$/`、
`server_only_directory_pattern = /\/server\//`。
→ 上游用 root 相对串匹配、本地 patch 用 cwd 相对串匹配，**pattern 集相同 + 判定对象等价**
→ **删 patch 安全，修复仍被完全覆盖**。

**验收要求**：必须回归验证 server-only 误判不再复现——用「祖先目录含 `/server/`」
形态的 checkout 跑一次 `pnpm build`，确认不再把项目文件判为 server-only。

### 4.3 pako 2.2.0 → 3.0.3 + 删除 `@types/pako` + 改具名导入

- `packages/vviewer-render-diagram/package.json`：`pako` `^2.2.0` → `^3.0.3`；
  **删除 `devDependencies` 的 `@types/pako`**（官方标记 stub 弃用）。
- **顺序约束**：pako 2 **不带**类型（`types` 字段为空），`@types/pako` 在 pako 2 时代
  是必需的；**必须先升 pako 到 3 才能删 `@types/pako`**，否则类型全失。

**⚠️ 必须改导入形态（已实测，原「无需改代码」的判断有误）**：

pako 3.0.3 的 `dist/pako.mjs` **没有 default 导出**——实测 `export default` 计数为 0，
导出列表只有具名的 `deflate` / `deflateRaw` / `gzip` / `inflate` / … 等；
`dist/pako.d.ts` 同样无 default。对照 pako 2.2.0 的 `dist/pako.esm.mjs` 明确有 `pako as default`。

本仓库两处消费点用的是 default 导入：

```js
// packages/vviewer-render-diagram/src/markdown/diagrams.ts:107（PlantUML）
const { default: pako } = await import('pako');
const bytes = pako.deflateRaw(new TextEncoder().encode(source), { level: 9 });
// :122（kroki）
const bytes = pako.deflate(new TextEncoder().encode(source), { level: 9 });
```

→ 升到 pako 3 后 `pako` 为 `undefined`，**运行时 `TypeError: Cannot read properties of
undefined (reading 'deflateRaw')`**。这是**运行时错误，类型检查与 lint 都抓不到**。

**改法**：改为具名导入
```js
const { deflateRaw } = await import('pako');
const bytes = deflateRaw(new TextEncoder().encode(source), { level: 9 });
```
（`createPlantumlUrl` 用 `deflateRaw`、`createKrokiUrl` 用 `deflate`，两处各取所需具名导出。）

**输出类型面已核实**（读 `dist/pako.d.ts`）：
- **输入未收窄**：`type DeflateInput = Uint8Array | ArrayBuffer | string`。
- **收窄的是输出**：3.0.1 起返回 `Uint8Array<ArrayBuffer>`（此前 `Uint8Array<ArrayBufferLike>`）。
- 本仓库两处随后以 `bytes.length` + 下标遍历转 base64 → **对 `Uint8Array<ArrayBuffer>` 兼容**。

**验收要求**：PlantUML 与 kroki 两条 URL 编码链**各有实测锚定**（`diagrams.ts` 注释：
编码向量「已对官方服务器实测锚定（2026-10-30）」）→ 升级后必须验证生成的 URL 与升级前
逐字节一致（同一输入的编码向量不变），不能只看「没报错」。

### 4.4 web-tree-sitter 0.25.10 → 0.27.2：定性为「跨包资产重命名 + 运行时语义迁移」

> 位置说明：本节展开 §5 交付顺序中的 3.8 项。**经二次核实，该项不是一次依赖升级**，
> 而是本批风险最高的一项，规模远超其他子项。

#### 4.4.1 为什么风险最高

仓库注释（`packages/vviewer-highlight/package.json` 的 `//` 字段）已预判：
「0.27 运行时强制要求 dylink.0 且运行时文件更名 web-tree-sitter.wasm，升级另行评估」。

二次核实发现**两个维度的变化**：

**（一）运行时 wasm 文件更名**（0.25.10 `tree-sitter.wasm` → 0.27.2 `web-tree-sitter.wasm`）

已核实 npm 包 exports：

| 版本 | 主入口 | wasm 文件 |
|---|---|---|
| 0.25.10 | `tree-sitter.js` / `tree-sitter.cjs` | `tree-sitter.wasm` |
| 0.27.2 | `web-tree-sitter.js` / `web-tree-sitter.cjs` | `web-tree-sitter.wasm` |

**（二）运行时行为语义变化**（不只是改名）

- `packages/vviewer-highlight/src/core-parse.ts` 原注释写「web-tree-sitter 0.25 超时语义：
  丢弃已收集结果、返回空数组」，并据此实现了「空区间 + 墙钟 ≥ 90% 预算 → 转失败走 hljs 兜底」
  的判据。0.27 的超时语义若不同，该判据需重新校准。
  **（2026-12-03 订正：这条前提已被实测推翻）**——0.25 与 0.27 **两版都返回部分结果**：
  0.25.10 的 `timeoutMicros`（1/10/100/1000 μs）返回 4/4/43/590 条、0.27.2 的
  `progressCallback` 取消返回 100/200/550 条（全量 2000）→ **都不是空数组**。
  上游 v0.25.10 `api.h` 里那句「returning NULL」指的是 `ts_query_cursor_set_timeout_micros`
  的 **C 语义**，与 web-tree-sitter JS 绑定的 `timeoutMicros` **选项不是同一层**，不能据此
  推断 JS 侧行为。→ 旧判据「空区间 + 墙钟 ≥ 90% 预算」之所以能兜住，只是因为该病态形态下
  **恰好**产出的区间数为空，**并非语义保证** → 1.2.0 必须**显式跟踪 `cancelled`** 才能把
  「部分结果」与「完整结果」区分开（否则半截高亮会被当成功交付）。
- `packages/vviewer-highlight/test/local-grammars.test.ts:46` 记载了 0.25.10 下
  parse 首调抛 `TypeError: resolved is not a function`（`resolveSymbol` 闭包兜底缺失）。
  0.27.2 的 `resolveSymbol` 实现已变（`resolveGlobalSymbol` → `localScope` → `moduleExports`
  三级回退，见 `web-tree-sitter.cjs:803`），该历史故障的触发条件需重新验证。

#### 4.4.2 影响面：25 个文件（已全量 grep 确认，docs 与 node_modules 除外）

**生产代码 / 工具（15 个文件）**：

| 文件 | 性质 |
|---|---|
| `packages/vviewer-highlight/src/core-parse.ts:122` | `RUNTIME_WASM_FILE` 常量 |
| `packages/vviewer-highlight/src/core-parse.ts:64,278` | 注释 + 0.25 超时语义判据 |
| `packages/vviewer-highlight/src/worker.ts:169` | 错误提示文案 |
| `packages/vviewer-markdown/src/highlightDefault.ts:54-56,78` | `DEFAULT_RUNTIME_DIR`（CDN 路径含 `web-tree-sitter@0.25`）+ 注释 |
| `apps/web/src/lib/highlightClient.ts` | 客户端 runtime 路径 |
| `apps/vscode/scripts/collect-assets.mjs:9-10,36,295` | vscode 扩展的 runtime 资产收集（源路径 + 拷贝目标） |
| `apps/vscode/src/host/protocol.ts:61`、`webviewPanel.ts:14`、`webview/assets.ts:8` | vscode webview 侧 runtimeDir 契约注释 |
| `apps/web/scripts/check-pwa-build.mjs` | PWA 构建面检查 |
| `tools/grammar-builder/build.mjs:38` | `resolvePackageRuntimeWasm()` 拼 `tree-sitter.wasm` |
| `tools/grammar-builder/build.mjs:125-143` | `RUNTIME_WASM_IMPORT_LITERALS` + `RUNTIME_CLOSURE_FALLBACKS` 键表 |
| `tools/grammar-builder/build.mjs:530` | `ensureRuntimeWasm()` 读 `tree-sitter.wasm` 并拷到 static 根 |
| `tools/check-e2e-surfaces.mjs:113` | e2e 面清单（`apps/web/static/tree-sitter.wasm`） |
| `apps/vscode/build.mjs:10`、`packages/vviewer-highlight/package.json:15`、`packages/vviewer-highlight/README.md:44`、`tools/grammar-builder/README.md:171` | 注释 / 文档 |

**测试代码（6 个文件）**：`packages/vviewer-highlight/test/{runtime,queries-remote,local-grammars}.test.ts`、
`packages/vviewer-markdown/test/highlightDefault.test.ts`、
`tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts`、
`tools/grammar-builder/test/build.test.ts`。

**e2e（4 个文件）**：`apps/web/e2e/{t-hl,fix-pwa,t-pwa,b-sw-runtime-cache}.spec.ts`。

#### 4.4.3 额外阻塞：grammar 构建器的 import 白名单键表

`tools/grammar-builder/build.mjs:122-143` 的常量**硬钉在 web-tree-sitter 0.25.10 的
`wasmImports` 键表**，注释明写「重提取条件：升级 web-tree-sitter 版本时，须核对新版
tree-sitter.cjs 的 `wasmImports` 键表与 `resolveSymbol` 兜底符号并同步更新此常量
（否则 import 门禁可能误拒或漏放）」。

**已实测两版键表差异**：

| 键 | 0.25.10 | 0.27.2 | 说明 |
|---|---|---|---|
| `__stack_high` | ✗ | **✓** | 新增 |
| `__stack_low` | ✗ | **✓** | 新增 |
| `clock_time_get` | ✓ | **✗** | 移除 |
| 其余 14 键 | ✓ | ✓ | 完全一致 |

白名单逻辑（`build.mjs:175-201`）：
`extractRuntimeWhitelist()` = 运行时 wasm 全部导出 ∪ 手工字面表 ∪ 闭包兜底 `{abort, __assert_fail}`；
`verifyCxxImports()` 校验 grammar wasm 的 import 名是否都在白名单内，违例则删产物并 throw。

→ 升 0.27 后若 cxx scanner 产物 import 了 `__stack_high`/`__stack_low`，
当前白名单会**误拒**（门禁 red）。必须同步更新 `RUNTIME_WASM_IMPORT_LITERALS`：
加 `__stack_high`、`__stack_low`；`clock_time_get` 可留（白名单是超集，留着无害）或清理。

#### 4.4.4 处置建议

**本轮做**：升 `web-tree-sitter` 到 `~0.27.2`，同步完成上述 25 个文件的资产重命名
（`tree-sitter.wasm` → `web-tree-sitter.wasm`）+ 白名单键表更新 + 0.25 特有语义重新校准。

**⚠️ 与 §2.2「CDN 直链版本本轮不做」的冲突（例外开洞）**：
`packages/vviewer-markdown/src/highlightDefault.ts:56` 的
`DEFAULT_RUNTIME_DIR = 'https://cdn.jsdelivr.net/npm/web-tree-sitter@0.25/'` 是
**钉死的版本直链**。3.8 要让运行时用 0.27 的 wasm，该直链**必须**从 0.25 改到 0.27
——这不是可选优化，是 3.8 的**必要条件**，故 §2.2 对它开例外。
（其余 8 个 CDN 直链引擎仍不动。）

**拆两个原子 commit**（因改名本身会让 25 处同时红，无法区分是「改名错」还是「升级错」）：

| commit | 内容 | 验证 |
|---|---|---|
| A：改名迁移 | 只把 `tree-sitter.wasm` → `web-tree-sitter.wasm`（25 处），**版本不动**（仍 0.25.10，但运行时文件从 0.27 包取——故此 commit 必须与 B 同批落地才能自洽） | 见下 |
| B：版本升级 | `web-tree-sitter` `~0.25.10` → `~0.27.2` + 白名单键表更新 + 0.25 特有语义重新校准 | 见下 |

> **拆分的前提**：A 的改名依赖 0.27 包的 `web-tree-sitter.wasm` 文件存在，
> 而 0.25.10 包内只有 `tree-sitter.wasm` → **A 与 B 无法真正拆成两个可独立绿的 commit**。
> 因此实际做法是：**A、B 同批落地，但保持两个 commit 的逻辑边界**（先纯改名、后改版本与键表），
> 出错时可通过 `git bisect` 或逐 commit 回滚定位。
> 若发现 0.25.10 与 0.27.2 的 wasm 文件名无兼容别名（实测无别名），
> 则**放弃拆分，单 commit 落地**并在本 spec 记为已知偏离。

**验收要求**（超出常规门禁）：
- `pnpm gen:grammars` 全量重建通过（cxx scanner 分支的 import 门禁不误拒）。
- `pnpm --filter web build` 产物的 PWA 面检查通过（`check-pwa-build.mjs`）。
- vscode 扩展资产收集后，webview 侧能加载 runtime 并产出高亮。
- 高亮相关 e2e（`t-hl.spec.ts` 等）全绿。
- **额外**：构造「祖先目录含 `/server/`」与「深层嵌套 markdown」两类回归样本，
  确认 0.25 特有语义的两处判据（超时转失败、resolveSymbol 兜底）行为符合预期。

**风险对冲**：本项若出现难以快速定位的失败，允许**降级为本轮不做**（保持 `~0.25.10`），
其余子项照常推进。仓库既有注释已明示「升级另行评估」，不做不构成回归。

### 4.5 node 26 落地（D2/D3）

| 位置 | 变更 |
|---|---|
| `.github/workflows/*.yml`（8 文件 **23 处**） | `node-version: 22` → `node-version: 26` |
| 根 `package.json` | 新增 `"engines": { "node": ">=26" }` |
| `.github/workflows/ci.yml:365` | `astral-sh/setup-uv@v6` → `@v10.4.1` |
| `.github/workflows/publish-vscode.yml:89,122,162` | `upload-artifact@v4`→`@v7`、`download-artifact@v4`→`@v8`（其余 30 处已是 v7/v8，此 3 处为遗留统一） |

**不动的 action**（已核实为当前最新大版本）：`actions/checkout@v7`、
`actions/setup-node@v7`、`actions/cache@v6`、`actions/upload-artifact@v7`、
`actions/download-artifact@v8`、`pnpm/action-setup@v6`、`peaceiris/actions-gh-pages@v4`、
`Swatinem/rust-cache@v2`、`dtolnay/rust-toolchain@stable`。

**已核实 node 26 兼容性**：全部 29 个关键依赖的最新版，`engines.node` 均满足
26.14.0（含 vitest 5.1.2 `^22.12.0 || ^24.0.0 || >=26.0.0`、
jsdom 31.0.1 `^22.22.2 || ^24.15.0 || >=26.0.0`、eslint 10.16.0
`^20.19.0 || ^22.13.0 || >=24`、kit 3.4.1 `>=22.17` 等）。

**实测确认：加 `engines` 不改 `pnpm-lock.yaml`**。用真 pnpm 10.28.2 在 scratch 项目实测
（`npx pnpm@10.28.2 install --lockfile-only`）：`importers:` 段仍只有 `specifier`/`version`，
**不含 importer 的 `engines`**；lockfile 里唯一的 `engines` 出现在 `packages:` 段的
依赖条目上（即依赖包自身的 engines），与 importer 无关。

→ **批次一无需带 lockfile 提交**，`pnpm install --frozen-lockfile` 门禁仍绿。
（该结论以真 pnpm 10.28.2 实测为准——**真 pnpm 10.28.2 在 `/usr/local/bin/pnpm`**；
PATH 上的 `pnpm` 是 vite-plus 的 vp shim，`--version` 谎报 10.28.2 但实为 pnpm v12.25.1 native。
两版实测的 lockfile 行为一致。）

### 4.6 reqwest 0.12 → 0.13.5：feature 改名 + TLS 信任源变更（D7）

**改法（两处 manifest 同批改）**：

| 位置 | 现状 | 改为 |
|---|---|---|
| `server/Cargo.toml:57` | `features = ["rustls-tls"]` | `features = ["rustls"]` |
| `server/storage/Cargo.toml:38` | `features = ["rustls-tls", "stream"]` | `features = ["rustls", "stream"]` |

**为什么必须改**：reqwest 0.13.5 的 feature 全集已无 `rustls-tls`
（实测：`__native-tls` `__rustls` `__rustls-aws-lc-rs` `__tls` `blocking` `brotli` `charset`
`cookies` `default` `default-tls` `deflate` `form` `gzip` `hickory-dns` `http2` `http3`
`json` `multipart` `native-tls` `native-tls-no-alpn` `native-tls-vendored`
`native-tls-vendored-no-alpn` `query` `rustls` `rustls-no-provider` `socks` `stream`
`system-proxy` `zstd`）。若不改，cargo **编译期直接失败**（报错点显式列出缺失 feature）——
这是好事，会立刻暴露而非静默。

**已知行为变更（TLS 信任源切换）**：

- 0.12 的 `rustls-tls` = `rustls-tls-webpki-roots` → **内置 webpki 根证书集**。
- 0.13 的 `rustls` = `__rustls-aws-lc-rs` + `dep:rustls-platform-verifier`
  → **系统信任库**（`rustls-platform-verifier::Verifier::new(provider)`，
  见 `reqwest-0.13.5/src/async_impl/client.rs:759`）。
- **0.13.5 完全不含 webpki-roots 依赖**（实测 grep `webpki` 零命中）→ feature 层面
  无法还原 webpki 根；D7 因此定为「用 `rustls`（系统信任库）」。
- 保留的 API：`add_root_certificate`（语义变为**追加**额外根证书到系统信任库，
  即 `Verifier::new_with_extra_roots`，见 `client.rs:767`）、
  `tls_backend_preconfigured`（`use_preconfigured_tls` 已废弃为其别名）。
- **移除的 API**：`tls_built_in_root_certs`（0.12 有，0.13 无）——该开关在新模型下无意义。

**影响面与部署前提**：

- 本仓库**无 Dockerfile**（实测无真 Dockerfile，仅 grammar 的 wasm 产物同名目录），
  发布形态是**裸二进制**（`release.yml:131` 的 `server 单二进制`，产物 `vviewer-linux-x86_64`）。
  → TLS 信任源落在**用户运行 vviewer 的机器**的系统根证书库上，不是 CI 容器内。
- 消费点：`server/src/routes/kroki.rs` 的 `ReqwestKrokiHttp`（kroki 转发）、
  `server/storage/src/` 的 reqwest native transport（S3/WebDAV）。
- **S3/WebDAV 的自签证书场景**：0.12 的 webpki 根也不含自签证书，
  该场景本就走 `add_root_certificate` 或 `danger_accept_invalid_certs`——
  需核对 storage 的实现是否用了后者（若是，TLS 信任源变更对其无影响）。

**验收要求**：kroki 转发与 storage native transport 各跑一次**真实 HTTPS 请求**
（编译期通过不等于 TLS 行为正确——信任源变更是运行时的、非编译期可捕获的）。

### 4.7 sha2 0.10 → 0.11.3 + hmac 0.12 → 0.13.0：必须同批 + import 改动

**为什么必须同批**（唯一硬约束）：**两者共用 digest 版本**。
sha2 0.11.3 → digest 0.11；hmac 0.13.0 → digest 0.11.2。
单独升任一个会导致 `Hmac<Sha256>` 的 trait 不匹配 → 编译失败。

**改法（`server/storage/src/s3.rs`）**：

- **import 必改**：digest 0.11 把 `new_from_slice` 从 `Mac` trait **移到 `KeyInit` trait**
  （实测：digest 0.11 的 `mac.rs` 中搜不到 `fn new_from_slice`；0.10 的 `mac.rs:33` 有）。
  hmac 0.13 已 `pub use digest::{self, KeyInit, Mac, ...}`（`hmac-0.13.0/src/lib.rs:20`）。
  → `use hmac::{Hmac, Mac};`（:33）需补 `KeyInit`：
  ```rust
  use hmac::{Hmac, KeyInit, Mac};
  ```
  否则 `HmacSha256::new_from_slice(key)`（:316）编译失败。
- **`sha256_hex`（:310）需编译验证**：`hex::encode(Sha256::digest(data))`——
  `Digest::digest` 在 digest 0.11 仍存在（`digest.rs:56`），但返回类型从 0.10 的
  `GenericArray` 变为 0.11 的 `Output<Self>`（`Array` 类型）。
  `hex::encode` 收 `AsRef<[u8]>` → **需确认 `Array<u8, U32>` 满足该 bound**。
  这一条**无法静态确证，必须编译验证**（编译不过则改用 `Sha256::digest(data).as_slice()`
  或 `hex::encode(Sha256::digest(data).to_vec())`）。

**MSRV**：sha2 0.11.3 = 1.88、hmac 0.13 = 1.85（均 edition 2024），
本机 rustc 1.99.0 满足；仓库未声明 `rust-version`，CI 用 `stable` → 无冲突。

### 4.8 `@sveltejs/kit` 的位置调整（D6 修订）

**实测的硬阻断**：pnpm 的 `patchedDependencies` 键必须与实际解析版本**精确匹配**。
失配时的行为（scratch 项目实测，真 pnpm 10.28.2）：

```
ERR_PNPM_UNUSED_PATCH  The following patches were not used: semver@9.9.9
Either remove them from "patchedDependencies" or update them to match packages in your dependencies.
```

→ **exit 1，不生成 lockfile**。而 kit 的声明是 `^3.0.1`，3.4.1 在范围内，
**任何全量 lockfile 刷新都会把 kit 带到 3.4.1**。

**结论**：kit 3.4.1 + 删 patch **必须先于 batch 2 完成**，否则 batch 2 的
`pnpm install` 当场失败。→ 提升为 **batch 1.5**（batch 1 与 batch 2 之间）。

**注意**：这否定了「batch 2 是纯 lockfile 刷新」的说法在含 kit 情形下的可行性——
准确表述是：**batch 2 的 22 个前端项全是 caret 且无 patch 依赖**（实测确认
22 项中 0 个精确钉版），**但 kit 因 `^3.0.1` 覆盖 3.4.1 必须在 batch 2 之前先摘掉**。

---

## 5. 交付顺序

```
批次一    CI 基线（node 26 + setup-uv v10.4.1 + artifact 版本统一）
            ↓  不碰依赖树
批次一.五  @sveltejs/kit 3.4.1 + 删本地 patch（D6，§4.8）
            ↓  必须先于批次二：patchedDependencies 键失配 → pnpm install 硬失败
批次二    lockfile 刷新（前端 22 项 + Rust 17 项；前端侧 pnpm 会同步抬高声明范围）
            ↓
批次三    破坏性升级（10 个子项，每项一个原子 commit）
          3.1 comrak 1.2.0（含安全）★ 优先
          3.2 pako 3 + 删 @types/pako + 改具名导入
          3.3 toml 1.2.3
          3.4 sha2 0.11 + hmac 0.13（必须同批，§4.7）
          3.5 reqwest 0.13.5（两处共用 + feature 改名，§4.6）
          3.6 notify 9.0
          3.7 worker 0.9
          3.8 web-tree-sitter 0.27（风险最高，§4.4：25 个文件 + import 白名单键表）
          3.9 @file-viewer/* 24 包 3.3.3 → 3.3.7 + CDN 直链联动
          3.10 @playwright/test 1.65.1 + @types/vscode 1.146
```

批次三内部按「先易后难」排序，但 **3.1 comrak 因安全因素优先**，
**3.8 web-tree-sitter 因风险最高排最后**。

### 5.1 每批的验证门禁

```bash
# 通用（每批必跑）
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test
pnpm build && pnpm build:vscode
cargo clippy --manifest-path server/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path server/Cargo.toml --workspace

# e2e（全量 ~17min）
node .temp/e2e-gate/run.mjs --label <batch>

# Rust 裁剪形态断言（reqwest 升级后必跑，§6.1）
cargo check --manifest-path server/Cargo.toml --workspace --all-targets --no-default-features
```

#### 5.1.1 补 desktop 与 worker 的验证网（CI 无覆盖，必须本地补）

**已核实的 CI 覆盖缺口**：

- **desktop**（`apps/desktop/src-tauri/Cargo.lock`，独立 workspace）：批次二的
  tauri 2.12.4→2.13.0、tauri-build、tauri-plugin-dialog、tauri-plugin-single-instance、
  ctrlc 共 5 项**不在 `server/Cargo.toml --workspace` 里**（独立 workspace）。
  而 `desktop-build-probe.yml` 的 path 过滤只含 `server/core/build.rs`、
  `server/core/src/guard.rs`、`server/Cargo.toml`——**不含
  `apps/desktop/src-tauri/Cargo.lock`** → 改 desktop 的 lock **不触发任何 CI job**。
- **worker**（`server/worker`）：`ci.yml` 中**无 `vviewer-worker` 构建 job**；
  wasm32 target 的安装（`ci.yml:96`、`ci.yml:303`）是为 `svgbob-wasm` 用的。
  worker 0.9 的 wasm 面（`#[event(fetch)]`/`worker::Method`/`SendWrapper`）在 host 编译下
  被 `#[cfg(target_family = "wasm")]` 全部排除 → host 门禁也覆盖不到。

→ **批次二与批次三的 3.7 必须本地补这两道验证**（否则等于无验证裸奔）：

```bash
# desktop 独立 workspace
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo build --release --manifest-path apps/desktop/src-tauri/Cargo.toml

# worker 的 wasm 形态（CI 无覆盖）
cargo build --manifest-path server/Cargo.toml -p vviewer-worker --target wasm32-unknown-unknown
```

#### 5.1.2 裁剪形态断言的现值（reqwest 升级前需重跑确认）

已核实当前 `--no-default-features` 下 reqwest 确实不在依赖图里
（`cargo tree --workspace --no-default-features -i reqwest` → "did not match any packages"），
「零 reqwest」锚点成立。reqwest 0.13 后**必须重跑确认**。

e2e 门禁纪律：`build:e2e` 禁裸 `build`（否则 CDN 注入被冲掉导致 GRF 系假红）；
`pnpm gen:sources` 前置（否则 BND-09 恒红）；4173/4174 端口与构建目录争用，
**并行门禁须串行**。

---

## 6. 风险与对策

### 6.1 各子项风险面

| 子项 | 风险 | 对策 |
|---|---|---|
| comrak 1.2.0 | 行为变更（语义重定义 + 输出放大限制） | §4.1.4 的逐条判读；无 snapshot，失败直接暴露 |
| reqwest 0.13.5 | 牵动 native feature 门控；「裁剪形态零 reqwest」是既有断言锚点 | 必跑 `--no-default-features` 全图 check；`server/Cargo.toml` 注释已记录该锚点 |
| notify 9.0 | `Watcher::paths_mut` 移除、`Config` 不再 `Copy`、`PathOp` 变 `#[non_exhaustive]`、`ErrorKind` 需通配分支 | 消费点仅 `server/src/watch/` 4 文件；需 Rust 1.91+（本机 1.99.0 满足） |
| sha2 0.11 + hmac 0.13 | S3 SigV4 签名链，digest API 可能调整 | **两者必须同批**；核对 `server/storage/src/s3.rs` |
| worker 0.9.0 | `#[event(fetch)]` 入口、`worker::Method` 折返、`SendWrapper` 接缝 | 核对 `server/worker/src/`；wasm 构建验证 |
| web-tree-sitter 0.27 | **最高**：25 个文件的资产重命名 + import 白名单键表失效 + 0.25 特有运行时语义需重新校准 | §4.4 完整清单；允许降级为本轮不做（保持 `~0.25.10`），不做不构成回归 |
| kit 3.4.1 | 删 patch 后 server-only 误判若复发则构建失败 | §4.2 的祖先目录回归验证 |
| `cc 1.6.0 → 1.12.0` | 跨 6 个 minor（build-dependency） | 核对 `server/core/build.rs` 的 grammar 编译路径 |
| `@types/vscode` 1.146 | `apps/vscode` 的 `engines.vscode` 需同步（现 `^1.90.0`） | 同步改 engines |
| `@playwright/test` 1.65.1 | 浏览器二进制版本可能需重装 | 本地 e2e 验证 |
| `@file-viewer/*` 3.3.7 | **CDN 直链强制联动**（见 §6.1.1） | `foreignAssets.ts` 的 CDN 直链同步改；`check-foreign-deps.mjs` 门禁会卡 |
| pako 3 | **运行时错误**（default 导出消失，§4.3） | 改具名导入；两条 URL 编码链逐字节比对 |
| reqwest 0.13 | feature 改名（编译期失败）+ TLS 信任源切换（运行时） | §4.6 的两处 manifest 改法 + 真实 HTTPS 请求验证 |
| sha2/hmac | trait 迁移（`new_from_slice` → `KeyInit`） | §4.7 的 import 改法 + `hex::encode` bound 需编译验证 |

#### 6.1.1 `@file-viewer/*` 的 CDN 直链强制联动（不写进清单就 CI 红）

**已核实**：`tools/check-foreign-deps.mjs` 的**规则 (c)** 校验
「`apps/web/src/lib/foreignAssets.ts` 缺省 CDN 直链的 `assets-standard@x.y.z` 与
`@file-viewer/core` 版本比对——资产系（`assets-*`）与 core 同版号发布，
core 版本即资产系版本，任一侧单独 bump 都会令 CDN 直链指向旧资产树
（worker/wasm 404 或新旧错配），不一致即 violation」。

`ci.yml:80` 跑 `node tools/check-foreign-deps.mjs --check` → **core 升 3.3.7 而
`foreignAssets.ts:17` 的 CDN 直链不改，CI 必红**。

**因此 3.9 的变更清单必须含**：
- `apps/web/package.json` 的 24 个 `@file-viewer/*` 精确版本 `3.3.3` → `3.3.7`；
- `apps/web/src/lib/foreignAssets.ts:17` 的
  `FOREIGN_ASSETS_CDN_DEFAULT` → `.../@file-viewer/assets-standard@3.3.7/viewer/`。

**已核实可行性**：10 个 `assets-*` 包（standard/chm/hangul/iwork/ppt/wordperfect/
data/design/typst/drawing）**全部已发布 3.3.7** → CDN 直链改 3.3.7 可行。

**另**：`@file-viewer/renderer-signature` 亦已发布 **3.3.7**（早前扫描时的 3.3.6
是发布推进前的快照，已过期）→ **24 包统一 3.3.7**，不混版。

### 6.2 工具信号失真（§7）

`pnpm outdated` 的 `wanted` 列不可用作「范围内可升」判据——本计划的所有
「范围内可升」结论均用 semver 对 registry 全量版本自行计算得出。

---

## 7. 附录：扫描方法与工具陷阱

### 7.1 `pnpm outdated` 的 `wanted` 列不可用

本机 `pnpm outdated -r --format json` 的 `wanted` 列**全部等于 `current`**，
看起来像「无可更新」。实测是：该列取的是**声明范围的最低满足版本**，而非最高
（`pdfjs-dist@^6.4.299` 报 6.4.299，而 6.5.438 明明满足该范围）。

已排除的解释：registry 元数据完整（npmmirror 与 npmjs 的 `dist-tags.latest` 一致、
abbreviated 元数据含全部 1567 个版本）；非 `minimumReleaseAge` 发布年龄门
（pdfjs-dist 6.5.438 发布于 2026-11-01，非新发布）；非 `resolution-mode` 配置（未设置）。
在 scratch 项目中同样复现。

### 7.2 各语言「可升」判定方法

| 侧 | 方法 |
|---|---|
| 前端 | `pnpm outdated -r --format json` 取 current/latest；再取 registry 全量版本（`Accept: application/vnd.npm.install-v1+json`），用 semver 7.8.6 计算声明范围内最高版本 |
| Rust | `cargo update --dry-run`（给出范围内可升 + `(available: vX)` 标注破坏性版本）；crates.io sparse index（`https://index.crates.io/<路径>`）取全量版本，路径规则：1 字符→`1/名`、2→`2/名`、3→`3/首字母/名`、≥4→`前两/后两/名` |

### 7.3 扫描环境备注

- Node `fetch` 在本沙箱被 DNS 拦截（`EAI_AGAIN`），需用 `curl` 取 registry 元数据；
  crates.io 的 Node fetch 亦失败，sparse index 的 `curl` 可用。
- `cargo-outdated` / `cargo-audit` 未安装，故未用其；安全信息改从上游 CHANGELOG
  与 crate 源码直读。
- `docs.rs` 被沙箱网络策略拦截，comrak 的 API 比对改为下载 `.crate` tarball 直读源码。
- **pnpm 版本**：PATH 上的 `pnpm` 是 vite-plus 的 vp shim（`--version` 谎报 10.28.2，
  实为 **pnpm v12.25.1 native**）；**真 pnpm 10.28.2 在 `/usr/local/bin/pnpm`**。
  两者 lockfile 行为一致（`importers:` 段都不记 engines）。
- **沙箱内跑 pnpm 需先 `export XDG_RUNTIME_DIR=$TMPDIR/xdg` 并 mkdir**——否则报
  `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`（`/run` 只读挂载导致，错误信息里的 store 路径是误导）。
