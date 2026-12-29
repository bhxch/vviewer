# 发布变体/许可遗留收口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 闭合全分支重审留下的 6 条残余项 + spec §5.3(2) 远端语言表下发条款 + 26 条 core grammar 许可声明不一致审计。

**Architecture:** 纯工具/门禁收口为主的 13 个任务：许可审计（policy 数据）、license-bundle 多版本分组与版权行兜底、check-notices 产物内覆盖检查与 CI 接线、发布归档成员断言、VSCode online 查询别名与远端语言表协议、compute 生效语言集同源判定。每项独立成 commit、各自带测试，互不依赖处可并行。

**Tech Stack:** Node 26 内置 `node:zlib`（zstd）、ESM `.mjs` 工具脚本、Angular/CommonJS/ESM 混合仓内既有约定、vitest、Rust `grammar-lib` bin、GitHub Actions workflow。

**Spec:** `docs/superpowers/specs/2026-12-30-release-variants-licensing-residuals-design.md`

## Global Constraints

- 工具脚本为 ESM `.mjs`，纯 Node（零第三方依赖）；Node 26 内置 `zlib.zstdDecompressSync`/`createZstdDecompress`/`zstdCompressSync`/`crc32` 可用。
- vitest 用例位置受 `vitest.config.ts` 约束：`tools/*/test/**/*.test.ts`、`apps/vscode/test/**/*.test.ts` 等；测试离线、用临时目录、可重复。
- 生成物不入库：`server/grammar-licenses/`、`server/grammars-core-manifest.json`、`tools/grammar-builder/languages.toml`、`packages/vviewer-highlight/assets/{languages.json,queries}` 等均为 gitignore；`tools/grammar-builder/grammar-policy.json` 入库，是唯一策略单源。
- 不修改 `tools/grammar-builder/pack-npm.mjs` 产物内容/布局；归档断言以真实产物布局为准（见 Task 7）。
- VSCode 协议：新增 `HostToWebview` kind 必须同步加入 `HOST_TO_WEBVIEW_KINDS` 穷举表；`protocol.ts` 保持零 `vscode` import。
- CI action 版本：`actions/checkout@v7`、`actions/setup-node@v7`（`node-version: 26`）、`dtolnay/rust-toolchain@stable`、`actions/cache@v6`。
- 提交规范：Conventional Commits；一个任务一个 commit；`git add` 用显式路径（禁止 `git add -A`，防占位文件误入）。
- 沙箱命令不得使用 `dangerouslyDisableSandbox: true`；不得裸用 `git stash` / `git stash pop`。
- 本地无语法源树时可设 `VV_GRAMMAR_SOURCES=/share/rw/repo/server/vviewer/tools/grammar-builder/out/grammars` 供 `gen-licenses`/`grammar-lib` 使用（该路径在主检出上只读可用）。

## Review Focus

1. **损坏/特殊归档**：截断 zip、zip64 vsix、PAX/GNU longname tar 成员、非 ASCII 路径 → `inspectTarZst`/`inspectZip` 必须确定性报错或正确列名，不得崩溃/挂死（Task 6/7 测试）。
2. **版权行边界**：Markdown 标题形态 `# Copyright (c) ...` 算真实版权行；`<copyright holders>`/`[yyyy]` 模板占位与 Apache/ISC 条款散文不算；无 author 只有 repository 的条目经 `COPYRIGHT` 的 `Upstream repository:` 行通过（Task 3/4 测试）。
3. **JS 多版本与非 semver 锁版本**：peer 后缀去重、同名多版本合并/分目录、`xlsx` tarball URL 锁版本（`0.20.3`）覆盖比对不误报（Task 2/4 测试）。
4. **查询别名命中边界**：canonical 目录半份不得与别名目录拼接；inherits 父目录别名命中；未配置别名表时行为不变（Task 9 测试）。
5. **远端语言表残缺**：`complete:false` 或表获取失败时不得压掉 `ensure-grammar`（否则未列语言静默落 hljs）（Task 10/11 测试）。

---

### Task 1: 26 条 core policy 许可审计落地

**Files:**
- Modify: `tools/grammar-builder/grammar-policy.json`（26 条 `license`/`notes`）
- Modify: `tools/grammar-builder/test/gen-licenses.test.ts`（`grammar-policy.json（入库策略）` describe 末尾新增用例）
- Modify: `docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md`（§5.1 审计裁决补记）

**Interfaces:**
- Consumes: 无
- Produces: 无（纯数据/文档/测试）

- [ ] **Step 1: 写失败测试**

在 `tools/grammar-builder/test/gen-licenses.test.ts` 的 `describe('grammar-policy.json（入库策略）')` 内新增：

```ts
  it('26 条声明不一致 core 语言按 LICENSE 正文审计改记（2026-12-30）', () => {
    const licenseOf = new Map(policy.policies.map((p) => [p.grammar, p.license]));
    const notesOf = new Map(policy.policies.map((p) => [p.grammar, p.notes ?? '']));
    const expected: Record<string, string> = {
      amber: 'MIT', circom: 'MIT', csv: 'MIT', dart: 'MIT', dockerfile: 'MIT',
      gowork: 'MIT', jjdescription: 'MIT', ledger: 'MIT', llvm: 'MIT', move: 'MIT',
      opencl: 'MIT', pug: 'MIT', spicedb: 'MIT', werk: 'MIT',
      cel: 'Apache-2.0', gn: 'Apache-2.0', quint: 'Apache-2.0', yara: 'Apache-2.0',
      hoon: 'BSD-3-Clause', slisp: 'BSD-2-Clause', perl: 'Artistic-2.0',
      fennel: 'CC0-1.0', hosts: 'Unlicense', passwd: 'Unlicense', elvish: '0BSD',
      ptx: 'MIT'
    };
    expect(Object.keys(expected)).toHaveLength(26);
    for (const [grammar, license] of Object.entries(expected)) {
      expect(licenseOf.get(grammar), grammar).toBe(license);
      expect(notesOf.get(grammar), grammar).toContain('2026-12-30');
    }
    expect(notesOf.get('ptx')).toContain('README');
  });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/grammar-builder/test/gen-licenses.test.ts -t "26 条"`
Expected: FAIL（多数条目实际 ISC）。

- [ ] **Step 3: 改 `grammar-policy.json` 26 条**

`license` 按下表改记；每条 `notes` 写入审计记录（有原 notes 的保留并追加，用分号/句号分隔）：
- 改记 MIT（14）：`amber`、`circom`、`csv`、`dart`、`dockerfile`、`gowork`、`jjdescription`、`ledger`、`llvm`、`move`、`opencl`、`pug`、`spicedb`、`werk` —— notes 文案：`2026-12-30 许可声明审计：package.json 声明 ISC 与 LICENSE（MIT）不一致，按 LICENSE 正文改记 MIT`（amber 等若 `Cargo.toml` 亦为 MIT 可在文案中并述，不强求逐字）。
- 改记 Apache-2.0（4）：`cel`、`gn`（原声明 ISC）、`quint`、`yara`（原声明 MIT）—— notes 记原声明与 LICENSE 正文为 Apache-2.0。
- `hoon` → `BSD-3-Clause`；`slisp` → `BSD-2-Clause`；`perl` → `Artistic-2.0`；`fennel` → `CC0-1.0`；`hosts`、`passwd` → `Unlicense`（均原声明 ISC）。
- `elvish` → `0BSD`（package.json 无 license、Cargo.toml 声明 0BSD、LICENSE 正文 0BSD；notes 记之）。
- `ptx` 维持 `MIT`，notes 追加：`2026-12-30 许可声明审计：无 LICENSE 文件，README「## License」明示 MIT，canonical 全文兜底`。

- [ ] **Step 4: 文档补记**

`docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md` §5.1 的「审计裁决」列表末尾加一条：26 条 core 语言 2026-12-30 按 LICENSE 正文审计改记（列四类计数与代表语言、elvish 0BSD 作为宽松许可裁决项、ptx README-only 维持 MIT），并注明重跑 `gen-licenses` 后 `licenseMismatch` 30 → 5（余 gpl 4 条 + ptx）。

- [ ] **Step 5: 跑测试与真实生成验证**

Run:
```bash
pnpm vitest run tools/grammar-builder/test/gen-licenses.test.ts
VV_GRAMMAR_SOURCES=/share/rw/repo/server/vviewer/tools/grammar-builder/out/grammars node tools/grammar-builder/gen-licenses.mjs
```
Expected: vitest 全绿；`gen-licenses` 输出含 `licenseMismatch 5`（`core=289, gpl=11, exclude=1`）。生成物写进 gitignore 路径，`git status --short` 不应出现已跟踪文件改动（除 3 个计划文件）。若 `licenseMismatch` 不为 5，逐条核对策略与正文族，修正后重跑。

- [ ] **Step 6: 提交**

```bash
git add tools/grammar-builder/grammar-policy.json tools/grammar-builder/test/gen-licenses.test.ts docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md
git commit -m "fix(grammar): 26 条 core 许可按 LICENSE 正文审计改记（2026-12-30）"
```

---

### Task 2: license-bundle JS 同名多版本分组（④）

**Files:**
- Modify: `tools/license-bundle/license-bundle.mjs`
- Modify: `tools/license-bundle/test/license-bundle.test.ts`

**Interfaces:**
- Consumes: 既有 `parseImportersSection` / `parseSnapshotsSection` / `collectClosure` / `findPackageDir` / `prepareEntry` / `outputSignature`。
- Produces:
  - `collectJsLicenseEntries({ lockPath, repoRoot, canonicalLicensesDir }) -> LicenseEntry[]`：改为按 `(name, version)` 逐版本产出（`version = pkg.version || baseVersion`，`baseVersion = lock 版本去 '(' 后缀`），按 `name` 再 `version` 排序；同名同版本闭包重复只产一条。
  - `writeLicenseBundle({ outDir, js, rust, extras, canonicalLicensesDir })`：js/rust 统一同名多版本分组——组内许可正文签名一致 → 写 `<kind>/<name>/` 并在 manifest 条目记 `versions: [...]`（长度 >1 时；单版本记 `version`）；签名不一致 → 写 `<kind>/<name>/<version>/`，`outputFiles` 与 `noticeRel` 加 `<version>/` 前缀，manifest 逐版本条目；同名同版本内容冲突 fail-fast。
  - `manifestEntryFor(prepared)`：js/rust 统一 `version` / `versions` 输出。

- [ ] **Step 1: 写失败测试**

在 `tools/license-bundle/test/license-bundle.test.ts` 扩 fixture 并新增用例：
- `LOCK` 两个 importer 各挂一个版本（同一 importer 的 dependencies 不能重复同名 key）：importer `.` 加 `multi-same: 1.0.0`、`multi-diff: 1.0.0`、`mpl-multi: 1.0.0`；importer `packages/app` 加 `multi-same: 2.0.0`、`multi-diff: 2.0.0`、`mpl-multi: 2.0.0`；`snapshots:` 补 6 个空条目。
- `beforeAll` 在 `.pnpm` 下写目录与文件：`multi-same@1.0.0`/`2.0.0` 各含相同文本 `LICENSE`（`same license\n`）；`multi-diff@1.0.0/LICENSE`（`diff one\n`）与 `@2.0.0/LICENSE`（`diff two\n`）；`mpl-multi@1.0.0`/`2.0.0` 各含不同文本 `LICENSE` 且 package.json `license: MPL-2.0`。
- 新增用例（断言精确）：
  - `it('JS 同名多版本许可正文一致：合并 js/<pkg>/ 并记 versions')`：`writeLicenseBundle` 后 `js/multi-same/LICENSE` 存在；`manifest.js.find(e => e.name === 'multi-same')` 匹配 `{ versions: ['1.0.0', '2.0.0'], files: ['LICENSE'] }`，且不存在 `js/multi-same/1.0.0`。
  - `it('JS 同名多版本正文不同：按版本分目录且 manifest 逐版本')`：`js/multi-diff/1.0.0/LICENSE` 与 `js/multi-diff/2.0.0/LICENSE` 存在；manifest 两条 `{ name: 'multi-diff', version: '1.0.0', files: ['1.0.0/LICENSE'] }`、`version: '2.0.0', files: ['2.0.0/LICENSE']`。
  - `it('MPL 多版本分目录：SOURCE-NOTICE 带版本前缀')`：manifest 条目 `files` 含 `'1.0.0/SOURCE-NOTICE'`，文件 `js/mpl-multi/1.0.0/SOURCE-NOTICE` 存在。
  - `it('JS 同名同版本内容冲突 fail-fast')`：构造两条同 name 同 version 不同 files 的 entries 调 `writeLicenseBundle`，`expect(() => ...).toThrow(/同名同版本/)`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/license-bundle/test/license-bundle.test.ts`
Expected: 新用例 FAIL（当前只取首版本 / 新 fixture 断言不满足）。

- [ ] **Step 3: 实现**

`collectJsLicenseEntries` 改为遍历闭包 `(name, baseVersion)` 去重键 `name@baseVersion`（保留首次出现的 `lockVersion`），逐条 `findPackageDir` + 产出；`writeLicenseBundle` 把现有 `rustGroups` 循环抽成对 `jsPrepared` 与 `rustPrepared` 共用（按 `prepared.kind` 决定输出相关文案/前缀），`outputTasks` 合并两类任务；`manifestEntryFor` 的版本分支按 `prepared.kind` 泛化。注意 `outputSignature` 先算后分组（在写盘前），`fileContentHash` 读源文件仍有效。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run tools/license-bundle/test/license-bundle.test.ts`
Expected: PASS（含既有全部用例；既有单版本 manifest 断言若因 `version` 字段统一而变化，按新契约同步但不改变语义）。

- [ ] **Step 5: 真实 lockfile 冒烟**

Run: `node tools/license-bundle/license-bundle.mjs --out /tmp/vv-lic-bundle-smoke`（沙箱内用 `$TMPDIR` 亦可）
Expected: 成功；manifest.js 中同名多版本包（如 `pako`/`xmldom` 视闭包）要么合并 `versions` 要么分版本目录，无缺条目异常。

- [ ] **Step 6: 提交**

```bash
git add tools/license-bundle/license-bundle.mjs tools/license-bundle/test/license-bundle.test.ts
git commit -m "fix(license): JS 同名多版本许可分组与 Rust 同语义（合并/按版本分目录）"
```

---

### Task 3: license-bundle COPYRIGHT 兜底与真实版权行判定（②a）

**Files:**
- Modify: `tools/license-bundle/license-bundle.mjs`
- Modify: `tools/license-bundle/test/license-bundle.test.ts`

**Interfaces:**
- Consumes: Task 2 的分组/落盘结构与 `prepared.outputFiles`。
- Produces:
  - `export function hasRealCopyrightLine(text: string): boolean`：逐行先剥 Markdown 前缀（`/^\s*(?:#{1,6}\s+|[*+-]\s+|>\s+)*/` 的等价实现），再匹配 `/^\s*(?:copyright\b|\(c\)\s|©)/i`；排除模板占位（`<copyright holders>`、`<year>`、`<name of author>`、`[yyyy]`、`[name of copyright owner]`、`[name]`）与许可散文（小写含 `notice that is included`、`license to reproduce`、`you must retain`、`permission notice appear`、`retain the above copyright`、`copyright notice and this permission notice appear`）。
  - `collectJsLicenseEntries` 条目 `sourceMeta` 增加 `author`（`pkg.author` 字符串或对象 name/email/url 拼接；无则 contributors 前若干拼接；无则省略）；`collectRustLicenseEntries` 增加 `authors`（`pkg.authors.join(', ')`，非空才加）。
  - `writeLicenseBundle` 落盘条目后：若其已写许可文本（`files` 对应内容 / `canonicalTextFor`）不含真实版权行，则写 `COPYRIGHT`（加入 `outputFiles`，进 manifest `files`）：只写有值行——`Author: <author/authors>`（有则写）、`Upstream repository: <repository>`（有则写）、`Version: <version 或 versions 逗号分隔>`、`License: <declaredLicense> (<licenseSource>)`。合并多版本共享条目时 Version 用 `versions.join(', ')`；分版本条目用该版本。

- [ ] **Step 1: 写失败测试**

在 `license-bundle.test.ts` 新增用例（新 fixture 包需同时加入 `LOCK` importers/snapshots 与 `node_modules`/`.pnpm`，否则不进闭包）：
- `it('hasRealCopyrightLine：Markdown 前缀算数、占位与条款散文化不算')`：
  - `hasRealCopyrightLine('# Copyright (c) 2024 Foo')` → true
  - `hasRealCopyrightLine('Copyright (c) Feross Aboukhadijeh, and other contributors.')` → true
  - `hasRealCopyrightLine('Copyright (c) <year> <copyright holders>')` → false
  - `hasRealCopyrightLine('Copyright [yyyy] [name of copyright owner]')` → false
  - 含 `copyright notice that is included in or attached to the work` 的 Apache 段 → false
  - `hasRealCopyrightLine('MIT License\n\nPermission is hereby granted...')` → false
- `it('无真实版权行的条目生成 COPYRIGHT（Author 或 Upstream repository）并进 manifest files')`：用 fixture 新增一个无版权行的包（package.json 带 `author: 'Alice <a@example.com>'`、`repository: 'https://example.com/a.git'`，`LICENSE` 为纯 MIT 正文无版权行）走 `writeLicenseBundle`；断言 `js/<pkg>/COPYRIGHT` 含 `Author: Alice <a@example.com>` 与 `Upstream repository: https://example.com/a.git`，manifest 条目 `files` 含 `'COPYRIGHT'`。
- `it('只有 repository 无 author 的条目 COPYRIGHT 写 Upstream repository 行')`：fixture 包无 author 有 repository → COPYRIGHT 含 `Upstream repository:` 不含 `Author:`。
- `it('已有真实版权行的条目不生成 COPYRIGHT')`：alpha（`alpha license\n` 无版权行 → 会生成；改用带版权行的包或断言 alpha 现在生成 COPYRIGHT；挑一个 `files` 含版权行的 fixture 如自定义 `license-full` 包断言无 COPYRIGHT）。
- `it('Rust 条目缺版权行生成 COPYRIGHT 含 Upstream repository')`：metadata fixture 加一个 crate，authors 空、repository 有值、LICENSE 无版权行 → 输出 `rust/<crate>/COPYRIGHT`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/license-bundle/test/license-bundle.test.ts -t "hasRealCopyrightLine|COPYRIGHT"`
Expected: FAIL（函数不存在/无 COPYRIGHT）。

- [ ] **Step 3: 实现**

在 `license-bundle.mjs` 加 `CP_WORD` 等常量和 `hasRealCopyrightLine`；JS/Rust 采集补 `author`/`authors`（JS 可复用与 `gen-licenses.readDeclaredAuthor` 同形的局部 helper）；`writeLicenseBundle` 落盘循环里在写 LICENSE/SOURCE-NOTICE 后判断 `needsCopyright`（用即将写入的文本：`licenseSource==='file'` 读 `prepared.files` 逐文件；`canonical` 用 `canonicalTextFor(prepared.canonicalFiles)`），需要则写 `COPYRIGHT` 并 `outputFiles.push('COPYRIGHT')`；注意多版本分目录前缀：当条目分版本时 `COPYRIGHT` 路径也在目标 `destDir` 内、`outputFiles` 要带 `${version}/` 前缀（与 Task 2 的 `prefixed` 一致，建议在 `destDir` 生成后按实际相对路径推入）。
导出 `hasRealCopyrightLine`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run tools/license-bundle/test/license-bundle.test.ts`
Expected: PASS（既有用例若断言 exact manifest files 列表，按新增 COPYRIGHT 同步）。

- [ ] **Step 5: 提交**

```bash
git add tools/license-bundle/license-bundle.mjs tools/license-bundle/test/license-bundle.test.ts
git commit -m "feat(license): 缺版权行条目的 COPYRIGHT 元数据兜底与真实版权行判定"
```

---

### Task 4: checkLicenseBundle 与 check-notices --check-bundle CLI（②b）

**Files:**
- Modify: `tools/license-bundle/license-bundle.mjs`
- Modify: `tools/check-notices/check-notices.mjs`
- Modify: `tools/license-bundle/test/license-bundle.test.ts`
- Modify: `tools/check-notices/test/check-notices.test.ts`

**Interfaces:**
- Consumes: Task 2 的 manifest 形态（`version`/`versions`、files 前缀）、Task 3 的 `hasRealCopyrightLine` 与 COPYRIGHT 规则、既有 `versionMatches` / `mergeRustEntries` / `collectRustLicenseEntries`。
- Produces:
  - `export function collectJsRuntimeClosure({ lockPath, repoRoot }) -> Array<{ name: string, baseVersion: string, lockVersion: string }>`（排序去重）。
  - `export function checkLicenseBundle({ bundleDir, expect = ['js'], lockPath, repoRoot, rustMetadataPaths = [], canonicalLicensesDir } = {}) -> { problems: string[], checked: number }`：`lockPath` 缺省 `<repoRoot>/pnpm-lock.yaml`（`repoRoot` 缺省模块仓库根）。
  - `check-notices.mjs` CLI 新增 `--check-bundle <dir>`、`--expect <js|rust|js,rust>`（默认 `js`）、`--lock <path>`、`--rust-metadata <json>`（可重复）、`--canonical-licenses <dir>`；给出 `--check-bundle` 时只跑产物内检查，有问题打印 `[check-notices] ...` 到 stderr 并 exit 1，成功打印 `[check-notices] 产物内许可检查通过：<dir>（N 条目）` 并 exit 0。导出 `parseCliArgs`。
  - 问题消息含关键词（测试断言子串）：`缺许可文本文件：<kind>/<name>/<file>`、`许可文本为空：<kind>/<name>/<file>`、`缺版权行：<kind>/<name>`、`JS 闭包缺失许可条目：<name>@<version>`、`JS 许可条目多余：<name>@<version>`、`Rust 闭包缺失许可条目：...`、`Rust 许可条目多余：...`、`manifest 缺失或非法：<path>`、`--expect rust 需要 --rust-metadata`。

- [ ] **Step 1: 写失败测试**

`license-bundle.test.ts` 新增：
- `it('collectJsRuntimeClosure 返回闭包全部 name/baseVersion/lockVersion（含 peer 后缀与非 semver URL）')`：fixture lock 内含一包带 peer 后缀 `foo@1.2.3(peer@1)` 与一条 URL 版本 `url-pkg`（`version: https://cdn.example/url-pkg-0.5.0.tgz`）→ 返回项 `baseVersion` 去后缀、`lockVersion` 原样。
- `it('checkLicenseBundle 通过真实形态 fixture bundle')`：用 `writeLicenseBundle` 生成完整体（含 Task 3 COPYRIGHT），`checkLicenseBundle({bundleDir, expect: ['js'], lockPath, repoRoot})` `problems` 为空、`checked === manifest.js.length`。
- `it('checkLicenseBundle 缺版本/缺文件/空文本/缺版权行分别报问题')`：逐项构造坏 bundle 断言问题子串。
- `it('checkLicenseBundle xlsx 类 URL 锁版本按 versionMatches 匹配不误报')`：期望闭包 lockVersion 为 URL 而 manifest version 为 `0.5.0` → 无问题。
- `it('checkLicenseBundle --expect rust 覆盖比对')`：用 `metadataPath` + `writeLicenseBundle({js: [], rust: ...})`，缺失 metadata 参数报 `--expect rust 需要 --rust-metadata`；缺/多 crate 各报问题；一致通过。

`check-notices.test.ts` 新增（spawn CLI 或导出的 `parseCliArgs` + 子进程）：
- `it('CLI --check-bundle 通过 exit 0、失败 exit 1')`：临时目录造通过/缺版权行两个 bundle，`spawnSync(process.execPath, [check-notices.mjs, '--check-bundle', dir, '--lock', fixtureLock])` 断言状态码与输出子串。
- `it('parseCliArgs 解析 --check-bundle/--expect/--lock/--rust-metadata')`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/license-bundle/test/license-bundle.test.ts tools/check-notices/test/check-notices.test.ts`
Expected: FAIL（导出/参数不存在）。

- [ ] **Step 3: 实现**

- `license-bundle.mjs`：导出 `collectJsRuntimeClosure`（复用 `parseImportersSection`+`parseSnapshotsSection`+`collectClosure`）；实现 `checkLicenseBundle`：
  1. 读 `<bundleDir>/manifest.json`，校验 `schemaVersion === 1`、`js`/`rust` 数组；
  2. 结构/文本：每条目根 `js/<name>` / `rust/<name>`，`files` 非空，逐文件存在且 trim 后非空（路径不得越界）；
  3. 版权行：条目根内文本文件命中 `hasRealCopyrightLine`，或 `COPYRIGHT` 存在且含非空 `Author:` 行或非空 `Upstream repository:` 行或真实版权行；
  4. JS 覆盖（`expect` 含 `js`）：`collectJsRuntimeClosure` vs manifest.js 展开（`versions` 展开）；按 `name` 配对后用 `versionMatches(manifestVersion, expected.baseVersion, expected.lockVersion)` 双向匹配；
  5. Rust 覆盖（`expect` 含 `rust`）：无 `rustMetadataPaths` → 问题；期望 = 各 metadata `collectRustLicenseEntries` + `mergeRustEntries`；按 `name@version` 双向精确匹配。
- `check-notices.mjs`：导出 `parseCliArgs`，加 5 个参数与 `--check-bundle` 分支（只跑产物检查）；保留原有 `--strict`/`--emit-bundle` 路径与测试。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run tools/license-bundle/test/license-bundle.test.ts tools/check-notices/test/check-notices.test.ts`
Expected: PASS。

- [ ] **Step 5: 真实产物冒烟**

Run（主检出已有真实 web build 产物可只读；或在 worktree 跑 `pnpm --filter web build` 后用其 `apps/web/build/licenses`）：
```bash
node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js
```
Expected: exit 0（若报问题按 Task 3 规则修到全过；真实闭包内 9 条缺版权行条目由 COPYRIGHT 覆盖）。

- [ ] **Step 6: 提交**

```bash
git add tools/license-bundle/license-bundle.mjs tools/license-bundle/test/license-bundle.test.ts tools/check-notices/check-notices.mjs tools/check-notices/test/check-notices.test.ts
git commit -m "feat(check-notices): 产物内许可覆盖/文本/版权行硬检查（--check-bundle）"
```

---

### Task 5: CI/发布接线与 check-release-wiring 断言（②c）

**Files:**
- Modify: `.github/workflows/ci.yml`（web job 加 `--check-bundle` 步；新增 `rust-licenses` job）
- Modify: `.github/workflows/release.yml`（rust-licenses job 检查步；desktop job 检查步；release job 检查步）
- Modify: `.github/workflows/vscode-build.yml`（build job 检查步）
- Modify: `tools/check-release-wiring/check-release-wiring.mjs`（CHECKED_FILES 增 `ci`；断言上述接线）
- Modify: `tools/check-release-wiring/test/check-release-wiring.test.ts`

**Interfaces:**
- Consumes: Task 4 CLI（`check-notices.mjs --check-bundle ... --expect ... --rust-metadata ...`）。
- Produces: `CHECKED_FILES.ci = '.github/workflows/ci.yml'`。

- [ ] **Step 1: 写失败测试**

`check-release-wiring.test.ts`：基于现有 fixture workflow 文本风格，新增断言用例（或扩既有 fixture）：
- `it('ci.yml：web job --check-bundle、rust-licenses job 覆盖 server+desktop metadata 与 --expect rust')`
- `it('release.yml：rust-licenses/desktop/release job 含 --check-bundle；vscode-build.yml build job 含 --check-bundle')`
断言关键词：`--check-bundle`、`--expect rust`、`--rust-metadata`、`rust-licenses`（ci job 名）、`vscode-build.yml` 内 `apps/vscode/dist/licenses`、release job `offline-stage/LICENSES`、desktop `apps/web/build/licenses`。并补反例（删掉一行 → 报问题）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/check-release-wiring/test/check-release-wiring.test.ts`
Expected: FAIL（`CHECKED_FILES.ci` 缺失/断言未实现）。

- [ ] **Step 3: 改 workflow**

- `ci.yml` `web` job：在 `- run: node tools/check-notices/check-notices.mjs --strict` 后加：
  ```yaml
      - run: node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js
  ```
- `ci.yml` 新增 job（放在 `rust` job 之后）：
  ```yaml
  rust-licenses:
    name: rust-licenses（Rust 闭包许可覆盖）
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v7
        with:
          node-version: 26
      - uses: actions/cache@v6
        with:
          path: ~/.cargo/registry
          key: ${{ runner.os }}-cargo-registry-${{ hashFiles('server/Cargo.lock', 'apps/desktop/src-tauri/Cargo.lock') }}
      - name: 生成 Rust 运行时闭包许可全文（server + desktop 壳）
        run: |
          set -euo pipefail
          mkdir -p rust-license-work
          cargo metadata --manifest-path server/Cargo.toml --format-version 1 --locked > rust-license-work/server-metadata.json
          cargo metadata --manifest-path apps/desktop/src-tauri/Cargo.toml --format-version 1 --locked > rust-license-work/desktop-metadata.json
          node tools/license-bundle/license-bundle.mjs --rust-only --out rust-licenses \
            --rust-metadata rust-license-work/server-metadata.json \
            --rust-metadata rust-license-work/desktop-metadata.json
      - name: 产物内许可覆盖/版权行硬检查（Rust 闭包）
        run: |
          node tools/check-notices/check-notices.mjs --check-bundle rust-licenses --expect rust \
            --rust-metadata rust-license-work/server-metadata.json \
            --rust-metadata rust-license-work/desktop-metadata.json
  ```
- `release.yml` `rust-licenses` job：license-bundle 步后加同名 `--check-bundle rust-licenses --expect rust --rust-metadata ...` 步（路径 `rust-license-work/*.json`）。
- `release.yml` `desktop` job：`merge-rust-licenses.mjs ... apps/web/build/licenses` 步之后加：
  ```yaml
      - name: 产物内许可覆盖/版权行硬检查（desktop resources）
        run: node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js
  ```
- `vscode-build.yml` `build` job：扩展构建步（`pnpm build:vscode` 或等价调用）之后加：
  ```yaml
      - name: 产物内许可覆盖/版权行硬检查（vsix licenses）
        run: node tools/check-notices/check-notices.mjs --check-bundle apps/vscode/dist/licenses --expect js
  ```
  （实现时先核对 build job 实际构建命令名与 `apps/vscode/dist/licenses` 位置。）
- `release.yml` `release` job：`check-release-gates` 步后加：
  ```yaml
      - name: 产物内许可覆盖/版权行硬检查（offline LICENSES）
        run: node tools/check-notices/check-notices.mjs --check-bundle offline-stage/LICENSES --expect js
  ```
- `check-release-wiring.mjs`：`CHECKED_FILES` 加 `ci: '.github/workflows/ci.yml'`；在对应 job 检查段补上述断言；更新既有 fixture 测试文本（fixture 若缺新步会红，按新契约补齐）。

- [ ] **Step 4: 跑测试与门禁**

Run:
```bash
pnpm vitest run tools/check-release-wiring/test/check-release-wiring.test.ts
node tools/check-release-wiring/check-release-wiring.mjs
node tools/check-workflow-schema/check-workflow-schema.mjs
```
Expected: 全 PASS，exit 0。

- [ ] **Step 5: 提交**

```bash
git add .github/workflows/ci.yml .github/workflows/release.yml .github/workflows/vscode-build.yml tools/check-release-wiring/check-release-wiring.mjs tools/check-release-wiring/test/check-release-wiring.test.ts
git commit -m "ci(release): 产物内许可检查接入 PR/发布链路并锁接线门禁"
```

---

### Task 6: 归档成员读取模块 archive-members.mjs（③a）

**Files:**
- Create: `tools/release-assets/archive-members.mjs`
- Create: `tools/release-assets/test/archive-fixtures.ts`（纯 JS tar.zst / zip 构造 helper，Task 7 复用）
- Create: `tools/release-assets/test/archive-members.test.ts`

**Interfaces:**
- Consumes: Node `node:fs`、`node:zlib`（`createZstdDecompress`、`inflateRawSync`）、`node:stream/promises`。
- Produces:
  - `export async function inspectTarZst(filePath: string, options?: { readMembers?: string[] }): Promise<{ members: string[]; contents: Record<string, string> }>`
  - `export async function inspectZip(filePath: string, options?: { readMembers?: string[] }): Promise<{ members: string[]; contents: Record<string, string> }>`
  成员名规范：去前导 `./`、去尾部 `/`；仅常规文件入 `members`（目录项、PAX/GNU 元数据项不入）；`contents` 只对 `readMembers` 命中的成员解码 UTF-8（上限 4MiB，超出跳过）。

- [ ] **Step 1: 写失败测试**

`tools/release-assets/test/archive-fixtures.ts` 导出：`makeTarBytes(files: Array<{path: string; content: string | Uint8Array}>, opts?: { pax?: boolean; gnuLongName?: boolean }): Uint8Array`（ustar 头 + `zlib.zstdCompressSync` 可选或由调用方压）、`makeZipBytes(files, opts?)`（store 方法：local header + central directory + EOCD，`zlib.crc32`）、`writeTarZst(filePath, files, opts?)`、`writeZip(filePath, files, opts?)`、`writeZip64Bytes(files)`（最小 zip64 fixture）。

`tools/release-assets/test/archive-members.test.ts` 用上述 helper：
- 用例：
  - `it('inspectTarZst 列出常规文件、规范化 ./ 与目录项、支持 PAX path 与 GNU longname')`
  - `it('inspectTarZst readMembers 解码指定成员内容、忽略未请求成员')`
  - `it('inspectZip 列出成员并读取指定成员内容；支持子目录与 UTF-8 名')`
  - `it('损坏/截断归档抛明确错误（含文件名）')`：随机截断 zip EOCD、截断 tar.zst → rejects with 文件名。
  - `it('zip64 EOCD/extra 支持或明确 fail-closed')`：最小 zip64 fixture（或断言抛出含 `zip64` 的明确错误，不静默返回空）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/release-assets/test/archive-members.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

- Tar 流式解析：`fs.createReadStream` → `zlib.createZstdDecompress()` → 逐块喂状态机：512 头 → 解析 name/prefix/size/typeflag（octal 或 base-256）→ PAX `x`/`g` 解析 `path=`/`size=` → GNU `L` 下一项名覆盖 → 跳过数据块（按 512 向上取整）；遇全零块结束。仅捕获 `readMembers` 命中项的字节（≤4MiB）。
- Zip：读尾 ≤65557 字节找 EOCD `0x06054b50`，解析中央目录偏移/条数；检测 zip64 locator（`0x07064b50`）/zip64 EOCD（`0x06064b50`）与 extra `0x0001` 64 位字段；遍历中央目录条目（`0x02014b50`）取名字（UTF-8 flag bit 11，否则 latin1）与本地头偏移；`readMembers` 命中时读本地头（`0x04034b50`）跳过 name/extra 后用 `inflateRawSync`（method 0 原样，8 inflate）解出内容（上限 4MiB）。
- 错误一律 `throw new Error('[archive] <filePath>: <reason>')`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run tools/release-assets/test/archive-members.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add tools/release-assets/archive-members.mjs tools/release-assets/test/archive-fixtures.ts tools/release-assets/test/archive-members.test.ts
git commit -m "feat(release): 纯 JS 归档成员读取（tar.zst 流式 + zip 中央目录）"
```

---

### Task 7: check-release-gates 归档内容断言（③b）

**Files:**
- Modify: `tools/release-assets/check-release-gates.mjs`
- Modify: `tools/release-assets/test/check-release-gates.test.ts`

**Interfaces:**
- Consumes: Task 6 的 `inspectTarZst` / `inspectZip`；仓库 `tools/grammar-builder/grammar-policy.json`。
- Produces: `checkReleaseGates(options)` 新增可选 `policyPath?: string`（缺省仓库 `tools/grammar-builder/grammar-policy.json`）；`releaseDir` 存在且对应归档文件存在时按设计 §5.4 规则表断言（必需/禁止成员 + 3 个 manifest 内容断言），问题进入 `problems`，`measured['archive:<file>'] = 成员数`。规则（按真实布局，**不改 pack-npm**）：
  - `grammar-wasm-core.tar.zst`: 必需 `grammars/manifest.json`、≥1 `grammars/*.wasm`、≥1 `queries/*/*.scm`、`LICENSES/README.md`、≥1 `LICENSES/*/LICENSE`、`GRAMMAR_LICENSES.md`、`THIRD_PARTY_NOTICES.md`、`MPL-2.0.txt`、`LICENSE-README.md`；`grammars/manifest.json` 键 ⊆ policy core 集。
  - `vviewer-grammars-gpl-<ver>.tar.zst`: 必需 `grammars/manifest.json`、≥1 wasm、≥1 query、`LICENSES/README.md`、≥1 `LICENSES/*/LICENSE`、`SOURCE-MANIFEST.json`、`THIRD_PARTY_NOTICES.md`、`MPL-2.0.txt`、`LICENSE-README.md`；manifest 键集 == policy gpl 集。
  - `vviewer-grammars-gpl-source-<ver>.tar.zst`: 必需 `SOURCE-MANIFEST.json`、`LICENSES/README.md`、≥1 `LICENSES/*/LICENSE`、`SOURCE/package.json`、≥1 `SOURCE/queries/*`、`SOURCE/MPL-2.0.txt`、`SOURCE/LICENSE-README.md`、`SOURCE/tools/grammar-builder/{build,gen-sources,gen-licenses}.mjs`、`SOURCE/tools/grammar-builder/grammar-policy.json`、`SOURCE/tools/grammar-builder/canonical-license-map.mjs`。
  - `vviewer-rust-licenses-<ver>.tar.zst`: 必需 `manifest.json`、`README.md`、≥1 `rust/*`；`manifest.rust` 非空且每条目 `files` 对应 `rust/<name>/<file>` 均在成员集。
  - `vviewer-offline-linux-x86_64.tar.zst`: 必需 `vviewer`、`libvviewer-grammars.so`、`README.md`、`web-dist/index.html`、`web-dist/grammars/manifest.json`、`web-dist/licenses/manifest.json`、`LICENSES/manifest.json`、≥1 `LICENSES/rust/*`、≥1 `web-dist/engines/*`、≥1 `web-dist/foreign-assets/*`。
  - `vviewer-web-dist.zip`: 必需 `index.html`、`licenses/manifest.json`、`licenses/THIRD_PARTY_NOTICES.md`、`licenses/helix/MPL-2.0.txt`、≥1 `licenses/js/*`；禁止 `grammars/`、`queries/`、`foreign-assets/`、`engines/`。
  - `vviewer-web-dist-offline.zip`: 必需 `index.html`、`grammars/manifest.json`、≥1 `queries/*/*.scm`、≥1 `foreign-assets/*`、≥1 `engines/*`、`licenses/manifest.json`、≥1 `licenses/grammars/*`。
  - vsix（先剥 `extension/` 前缀）：online 必需 `package.json`、`extension.js`、≥1 `webview/*`、`licenses/manifest.json`，禁止 `webview/assets/{grammars,queries,foreign,engines}/`；offline 另必需 `webview/assets/grammars/manifest.json`、≥1 `webview/assets/queries/*`、≥1 `webview/assets/foreign/*`、≥1 `webview/assets/engines/*`。

- [ ] **Step 1: 写失败测试**

`check-release-gates.test.ts`：
- 复用 `./archive-fixtures.ts`（Task 6）的 `writeTarZst` / `writeZip` 构造归档。新增 `makeCompliantReleaseFixture()` 生成满足设计规则表的全部归档（members 按规则表；core/gpl manifest 内容从真实仓库 `tools/grammar-builder/grammar-policy.json` 读 core/gpl 集生成——core manifest 含全部 core 键、gpl manifest 含全部 gpl 键——因此默认 policy 断言成立，无需小 policy）；用它替换现有 `makeReleaseFixture` 的合规实现（现为 16 字节假文件，会被归档解析判坏）。
- 既有覆盖测试同步调整（不再用假字节覆盖归档）：「GPL ≤50MiB 只匹配…」改为保持合规归档、用 `limits: { ...RELEASE_HARD_LIMITS_BYTES, gplPackage: 10 }` 触发体积门（不写坏 gpl-source/gpl tar）；其余体积门用 limits 覆写或仅覆盖非归档资产。
- 新增用例：
  - `it('合规 release 归档 fixture 无问题（全部 tar/zip 规则通过）')`
  - `it('各归档缺关键成员分别报问题')`（core 缺 manifest、gpl 缺 SOURCE-MANIFEST、gpl-source 缺 SOURCE/package.json、rust-licenses manifest 指向缺失成员、offline server 缺 libvviewer-grammars.so、online zip 缺 licenses/manifest.json、vsix 缺 extension.js）
  - `it('禁止成员：online web zip 含 grammars/、online vsix 含 webview/assets/grammars/')`
  - `it('core manifest 含 gpl 语言 / gpl manifest 集合不等 → 判红')`
  - `it('损坏归档 → 报问题不抛异常')`
  - `it('policyPath 可注入（fixture policy）')`
  - 既有不涉 releaseDir 的 job 级用例回归不变。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/release-assets/test/check-release-gates.test.ts`
Expected: FAIL（无归档断言；合规 fixture 解析失败）。

- [ ] **Step 3: 实现**

在 `check-release-gates.mjs` 读 policy（`loadPolicy` 或直接 JSON 解析 policies，容错非 JSON → problem）；实现通用 `assertArchive(name, file, rules, ...)` 与规则表；`checkReleaseGates` 内 `if (releaseDir && version)` 下对存在的各资产依次调用（`allowMissingOnlineVsix` 时 online vsix 缺失跳过不报，存在则仍校验）；成员匹配按「精确路径或前缀/后缀」实现（如 `grammars/*.wasm` = 前缀 `grammars/` 且以 `.wasm` 结尾）；vsix 剥前缀：若所有成员形如 `extension/...` 则剥掉一层（否则按原样）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run tools/release-assets/test/check-release-gates.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add tools/release-assets/check-release-gates.mjs tools/release-assets/test/check-release-gates.test.ts
git commit -m "feat(release): check-release-gates 解 tar/zip 断言关键成员与 manifest 归类"
```

---

### Task 8: VSCode queryDirAliases 元数据与 host 配置传递（①a）

**Files:**
- Modify: `apps/vscode/scripts/collect-assets.mjs`
- Modify: `apps/vscode/scripts/collect-assets.d.mts`
- Modify: `apps/vscode/src/host/remoteConfig.ts`
- Modify: `apps/vscode/src/host/webviewPanel.ts`
- Modify: `apps/vscode/src/host/remoteAssets.ts`（`RemoteAssetProviderOptions` 增可选字段并保存）
- Modify: `apps/vscode/test/variantBuild.test.ts`
- Modify: `apps/vscode/test/remoteAssets.test.ts`（config 解析用例）

**Interfaces:**
- Consumes: `packages/vviewer-highlight/assets/languages.json`（`Record<string, { grammar?: string }>`）。
- Produces:
  - `export function deriveQueryDirAliases(languagesTable: Record<string, { grammar?: string }>): Record<string, string[]>`（`collect-assets.mjs` 导出）：key 为 `grammar` 小写，值 = 语言键名（原样、去重、字典序），仅保留 `grammar.toLowerCase() !== key.toLowerCase()` 的映射且过滤空数组。
  - `buildRemoteAssetsMeta({ variant, env = process.env, repoRoot = REPO_ROOT } = {}) -> { variant, cdnBases, versionKey, queryDirAliases }`：从 `<repoRoot>/packages/vviewer-highlight/assets/languages.json` 读表派生（文件缺失/非法 JSON 显式抛错并给修复提示）；`planAssets` 调用处传 `repoRoot`。
  - `RemoteAssetsMeta.queryDirAliases: Record<string, string[]>`（`.d.mts`）。
  - `RemoteAssetConfig.queryDirAliases?: Record<string, string[]>`（`remoteConfig.ts`；`resolveRemoteAssetConfig(env, queryDirAliases = {})` 规范化为小写 key + 字符串数组）。`PanelHost.resolveRemoteConfig()` 解析 `remote-assets.json` 的 `queryDirAliases` 传入；`createRemoteContext` 传给 provider。
  - `RemoteAssetProviderOptions.queryDirAliases?: Record<string, string[]>`。

- [ ] **Step 1: 写失败测试**

`variantBuild.test.ts`：
- `it('deriveQueryDirAliases：grammar≠language 键按 languages.json 派生（proto/jinja2/yaml 形态）')`：
  ```ts
  expect(deriveQueryDirAliases({
    proto: { grammar: 'proto' }, protobuf: { grammar: 'proto' },
    jinja: { grammar: 'jinja2' }, nunjucks: { grammar: 'jinja2' }, jinja2: { grammar: 'jinja2' },
    rust: { grammar: 'rust' }
  })).toEqual({ proto: ['protobuf'], jinja2: ['jinja', 'nunjucks'] });
  ```
- 更新 3 处 `plan.remoteAssets` `toEqual` 期望（fixture languages.json 里 `nunjucks: { grammar: 'jinja2' }` → `queryDirAliases: { jinja2: ['nunjucks'] }`）。
- `remoteAssets.test.ts` `describe('remote config ...')` 新增：`resolveRemoteAssetConfig(env, { proto: ['protobuf'] })` 返回 `queryDirAliases: { proto: ['protobuf'] }`；缺省 `{}`；**既有 `resolveRemoteAssetConfig` 全等断言同步补 `queryDirAliases: {}`**。
- `webviewPanel.test.ts` 既有 config 字面量不含新字段（字段可选，无需改）；如需验证 meta 读取，补一条 `resolveRemoteConfig` 读取 `remote-assets.json` 中 `queryDirAliases` 的断言（现有 fixture 文件的 `remote-assets.json` 写入处补字段即可）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run apps/vscode/test/variantBuild.test.ts apps/vscode/test/remoteAssets.test.ts`
Expected: FAIL（`deriveQueryDirAliases` 不存在/期望不符）。

- [ ] **Step 3: 实现**

按 Produces 签名实现；`collect-assets.mjs` 顶部加 `LANGUAGES_ASSET_REL` 常量与读取 helper；`resolveRemoteAssetConfig` 第二参数默认 `{}`；`queryDirAliases` 字段在返回对象中恒为 `{}`（online/offline 都带）。更新 `.d.mts` 的 `RemoteAssetsMeta`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run apps/vscode/test/variantBuild.test.ts apps/vscode/test/remoteAssets.test.ts apps/vscode/test/webviewPanel.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/vscode/scripts/collect-assets.mjs apps/vscode/scripts/collect-assets.d.mts apps/vscode/src/host/remoteConfig.ts apps/vscode/src/host/webviewPanel.ts apps/vscode/src/host/remoteAssets.ts apps/vscode/test/variantBuild.test.ts apps/vscode/test/remoteAssets.test.ts apps/vscode/test/webviewPanel.test.ts
git commit -m "feat(vscode): remote-assets.json 派生 queryDirAliases 并接入 host 配置"
```

（若 webviewPanel.test 未改则不进提交。）

---

### Task 9: remoteAssets 别名目录查询下载（①b）

**Files:**
- Modify: `apps/vscode/src/host/remoteAssets.ts`
- Modify: `apps/vscode/test/remoteAssets.test.ts`

**Interfaces:**
- Consumes: Task 8 的 `RemoteAssetProviderOptions.queryDirAliases`；既有 `fetchQueryDirFromBases` / `downloadQueries` / `readCacheMarker` / `tryCacheHit`。
- Produces: 无新导出（内部行为）：
  - `candidateQueryDirs(dirName)` = `[dirName, ...aliases[dirName.toLowerCase()] ?? []]` 过滤 `isSafeSegment`、小写去重保序。
  - `fetchQueryDirFromBases(dirNames: string[], queryBases)` 返回 `{ dirName: 命中目录名, files } | 全缺失(各 undefined)`；同一 base 内先试候选序，命中任一文件即用该 (base, dir) 整组结果；base 网络错/5xx 跳下一 base；全网络错抛 `download-failed`。
  - `downloadQueries(lang, queryBases): Promise<number>`：队列首项 canonical，对其余队列项（inherits 父目录）同样套候选；文件写 `grammarCacheRoot/queries/<命中目录>/<file>`；首项实际下到文件数 >0 才写 `queries/<canonical>/.complete`（marker 位置/内容不变）。

- [ ] **Step 1: 写失败测试**

`remoteAssets.test.ts` `describe('remote provider · grammar 按需下载与缓存')` 新增：
- `it('queries 别名目录回退：CDN 只有 queries/protobuf 时 proto 下载成功并写 canonical 完成标记')`：manifest `{ proto: { file: 'proto.wasm' } }`；CDN 路由仅 `grammars/proto.wasm` + `queries/protobuf/{highlights,injections,tags}.scm`；provider options 带 `queryDirAliases: { proto: ['protobuf'] }`；`ensureGrammar('proto')` 成功；断言缓存文件 `queries/protobuf/highlights.scm` 存在、`queries/proto/.complete` 存在；重建 provider 后 `ensureGrammar('proto')` 命中缓存零请求。
- `it('候选不跨目录拼接：canonical 仅 highlights、别名有 injections 时只采 canonical 组')`：路由 canonical 仅 highlights；别名有 injections/tags → 缓存只含 canonical highlights，无别名 injections。
- `it('inherits 父目录同样走别名候选')`：语言 `x` highlights 含 `; inherits: proto`；CDN 只提供 `queries/protobuf/highlights.scm`（带继承内容）→ 下载到 `queries/protobuf/highlights.scm`。
- `it('未配置别名表时行为不变（回归）')`：现有用例覆盖，无需新增。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run apps/vscode/test/remoteAssets.test.ts -t "别名目录|跨目录|父目录同样走别名"`
Expected: FAIL（proto 查询 404 无文件）。

- [ ] **Step 3: 实现**

按设计 §5.1 改 `fetchQueryDirFromBases`/`downloadQueries`（`rootQueryFiles` 对队列首项任意命中目录计数；parents 由下载内容解析不变；写缓存路径用命中目录名）。构造时把 `queryDirAliases` 规范化为小写 key 并过滤无效目录。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run apps/vscode/test/remoteAssets.test.ts`
Expected: PASS（全量回归）。

- [ ] **Step 5: 提交**

```bash
git add apps/vscode/src/host/remoteAssets.ts apps/vscode/test/remoteAssets.test.ts
git commit -m "fix(vscode): online queries 按 grammar→language 别名目录回退下载"
```

---

### Task 10: remote-grammars 协议、provider getLanguageTable 与 host 推送（§5.3(2)a）

**Files:**
- Modify: `apps/vscode/src/host/protocol.ts`
- Modify: `apps/vscode/src/host/remoteAssets.ts`
- Modify: `apps/vscode/src/host/webviewPanel.ts`
- Modify: `apps/vscode/test/protocol.test.ts`
- Modify: `apps/vscode/test/remoteAssets.test.ts`
- Modify: `apps/vscode/test/webviewPanel.test.ts`

**Interfaces:**
- Consumes: Task 8/9 的 provider 配置；既有 `HostToWebview` 穷举表与 `PanelHostRemoteOptions`。
- Produces:
  - `protocol.ts`：`export interface RemoteLanguageTable { languages: Record<string, { aliases?: string[] }>; complete: boolean; }`；`HostToWebview` 新增 `| { kind: 'remote-grammars'; languages: RemoteLanguageTable['languages']; complete: boolean }`；`HOST_TO_WEBVIEW_KINDS` 加 `'remote-grammars'`。
  - `remoteAssets.ts`：`RemoteAssetProvider.getLanguageTable(): Promise<RemoteLanguageTable>`；实现取 `loadManifest()`，输出 `byLang`（键排序；每项有 aliases 才带 `aliases`）与 `complete`。
  - `webviewPanel.ts`：私有 `pushRemoteGrammars(panel: vscode.WebviewPanel): Promise<void>`（provider null 直接返回；`getLanguageTable()` 后 `postMessage({kind:'remote-grammars', ...table})`；异常 `console.warn` 吞掉）；`sendInit` 末尾 `postMessage(init)` 之后 `void this.pushRemoteGrammars(panel)`；`handleEnsureGrammar` 的 `grammar-not-found` 分支后 `void this.pushRemoteGrammars(panel)`。

- [ ] **Step 1: 写失败测试**

- `protocol.test.ts`：更新/新增 `HOST_TO_WEBVIEW_KINDS` 穷举断言含 `'remote-grammars'`；`isHostToWebview({kind:'remote-grammars', languages:{}, complete:true})` true。
- `remoteAssets.test.ts`：`it('getLanguageTable 输出合并语言表与 complete 标记')`：多 base manifest `{ python: {file:'python.wasm', aliases:['py']}, rust: {file:'rust.wasm'} }` → `{ languages: { python: {aliases:['py']}, rust: {} }, complete: true }`；单 base 失败（manifest 404）→ 另一 base 的表 + `complete: false`。
- `webviewPanel.test.ts` `describe('宿主 · 在线 ensure 通道端到端')` 扩展或新增：`it('ready→init 后异步推送 remote-grammars；offline 不推；表获取失败静默')`：现有 fetchImpl 路由加 manifest.json；`fake.fire({kind:'ready'})` 后 `vi.waitFor` `fake.posted` 含 `{kind:'remote-grammars', languages:{ python: {aliases:['py']} }, complete:true}`；offline PanelHost 的 `posted` 无 `remote-grammars`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run apps/vscode/test/protocol.test.ts apps/vscode/test/remoteAssets.test.ts apps/vscode/test/webviewPanel.test.ts -t "remote-grammars|getLanguageTable"`
Expected: FAIL。

- [ ] **Step 3: 实现**

按 Produces 实现。注意 `pushRemoteGrammars` 的异常捕获覆盖 `remoteContext()` 与 `postMessage`；`sendInit` 不 await push。`RemoteLanguageTable` 从 protocol.ts 导入到 remoteAssets.ts（避免循环：protocol.ts 只 import type GrammarTable，无循环）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run apps/vscode/test/protocol.test.ts apps/vscode/test/remoteAssets.test.ts apps/vscode/test/webviewPanel.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/vscode/src/host/protocol.ts apps/vscode/src/host/remoteAssets.ts apps/vscode/src/host/webviewPanel.ts apps/vscode/test/protocol.test.ts apps/vscode/test/remoteAssets.test.ts apps/vscode/test/webviewPanel.test.ts
git commit -m "feat(vscode): 远端语言表协议 remote-grammars 与 host 异步推送"
```

---

### Task 11: webview 远端语言表门控（§5.3(2)b）

**Files:**
- Modify: `apps/vscode/src/webview/remoteAssetFlow.ts`
- Modify: `apps/vscode/src/webview/main.ts`
- Modify: `apps/vscode/test/remoteAssets.test.ts`（`GrammarEnsurer` describe 段）

**Interfaces:**
- Consumes: Task 10 的 `RemoteLanguageTable` 类型与 `remote-grammars` 消息。
- Produces:
  - `remoteAssetFlow.ts`：`GrammarEnsurerOptions` 增 `getRemoteTable?: () => RemoteLanguageTable | null`；`export function remoteTableHasLanguage(table: RemoteLanguageTable, rawLang: string): boolean`（大小写不敏感匹配 `languages` 键或任一条目 `aliases`）。
  - `GrammarEnsurer.ensure()`：本地 grammar 检查之后，若 `table = getRemoteTable?.() ?? null` 且 `table.complete === true` 且 `!remoteTableHasLanguage(table, requested)` → `return Promise.resolve(false)`（不调 bridge、不写 failed、不触发 onFailure）。
  - `main.ts`：模块级 `let remoteLanguageTable: RemoteLanguageTable | null = null;`；`onInit` 重置 null；`handleHostMessage` 增 `case 'remote-grammars': remoteLanguageTable = { languages: message.languages, complete: message.complete }; return;`；`createGrammarEnsurer()` 传 `getRemoteTable: () => remoteLanguageTable`。

- [ ] **Step 1: 写失败测试**

`remoteAssets.test.ts` `describe('GrammarEnsurer · 缺失语言按需 ensure 与去重')` 新增：
- `it('远端表完整且缺该语言：不发 ensure、返回 false、无失败回调')`：构造 ensurer `getRemoteTable: () => ({ languages: { python: {} }, complete: true })`，`ensure('cobol')` → false，bridge 未被调用，onFailure 未调用。
- `it('远端表命中别名：正常发 ensure')`：table `{ languages: { python: { aliases: ['py'] } }, complete: true }` → `ensure('py')` 调 bridge 并成功。
- `it('远端表残缺（complete:false）或无表：保持按需 ensure')`：`complete: false` + 表外语言 → bridge 被调用。
- `it('remoteTableHasLanguage 大小写不敏感匹配规范名与别名')`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run apps/vscode/test/remoteAssets.test.ts -t "远端表"`
Expected: FAIL。

- [ ] **Step 3: 实现**

按 Produces 实现；`main.ts` 的 `handleHostMessage` 在 bridge 回执组之前处理 `remote-grammars`；类型从 `../host/protocol` 导入。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run apps/vscode/test/remoteAssets.test.ts apps/vscode/test/protocol.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/vscode/src/webview/remoteAssetFlow.ts apps/vscode/src/webview/main.ts apps/vscode/test/remoteAssets.test.ts
git commit -m "feat(vscode): webview 以远端语言表门控 ensure（残缺/缺失回退现状）"
```

---

### Task 12: grammar-lib effective-languages + gen-e2e-compute-langs 同源接入（⑤）

**Files:**
- Create: `server/grammar-lib/src/bin/effective-languages.rs`
- Modify: `tools/gen-e2e-compute-langs.mjs`
- Create: `tools/gen-e2e-compute-langs/test/gen-e2e-compute-langs.test.ts`（`tools/*/test` 匹配）
- Modify: `.github/workflows/ci.yml`（`e2e-prep-server` job）
- Modify: `tools/check-release-wiring/check-release-wiring.mjs`（ci 断言）
- Modify: `tools/check-release-wiring/test/check-release-wiring.test.ts`
- Modify: `apps/web/e2e-server/t-cmp.spec.ts`（注释说明，无行为改动）

**Interfaces:**
- Consumes: `vviewer_grammars::supported_languages()`（已 pub，排序返回注册语言）；`serde_json`（已是 grammar-lib 依赖）。
- Produces:
  - bin `effective-languages`：stdout 输出单行 JSON `{"languages":["<排序语言>",...]}`。
  - `gen-e2e-compute-langs.mjs`：CLI 新增 `--effective-langs <file>`（env `VV_GRAMMAR_EFFECTIVE_LANGS` 亦可）；输出 JSON 增 `source: 'grammar-lib' | 'heuristic'`；`languages` 在 grammar-lib 模式下直接取该文件的排序数组（校验非空字符串数组，否则 exit 1）；`--out`/`--check` 语义与退出码（2/3/4 区分）不变；导出纯函数 `export function buildEffectivePayload({ effectiveLangs, ... })` 与 `parseCliArgs(argv)` 供单测（CLI 执行加 `isMain` 守卫）。
  - `ci.yml` `e2e-prep-server`：`cargo build` 后新增编译并运行 bin，导出步骤传 `--effective-langs`。
  - `check-release-wiring`：断言 `ci.yml` `e2e-prep-server` 含 `effective-languages` 与 `--effective-langs`。

- [ ] **Step 1: 写失败测试**

`tools/gen-e2e-compute-langs/test/gen-e2e-compute-langs.test.ts`：
- `it('grammar-lib 模式取 effective-langs 文件语言集合并排序，source 标记 grammar-lib')`：临时 JSON `{"languages":["b","a"]}` → payload `languages: ['a','b']`、`source: 'grammar-lib'`。
- `it('effective-langs 非法（非 JSON/空数组/非字符串项）抛错')`。
- `it('未提供 effective-langs 时走启发式并标记 heuristic')`：用临时 fixture（临时 manifest + 源树 + queries 目录）调用导出的函数/子进程验证。
- `it('parseCliArgs 解析 --effective-langs / --out / --check')`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run tools/gen-e2e-compute-langs/test/gen-e2e-compute-langs.test.ts`
Expected: FAIL（模块无导出/参数未支持）。

- [ ] **Step 3: 实现**

- Rust bin：
  ```rust
  fn main() {
      let languages = vviewer_grammars::supported_languages();
      println!("{}", serde_json::json!({ "languages": languages }));
  }
  ```
- `gen-e2e-compute-langs.mjs` 重构为「parseCliArgs + buildEffectivePayload + 主流程」并加 `isMain` 守卫；`sources`/`counts` 字段保留（grammar-lib 模式 `counts` 填 `{ effective: n }` 或保留 manifest/sources 计数；不破坏 `languages` 消费方）；`--check` 只比 `languages`。
- `ci.yml` `e2e-prep-server`：`cargo build ... -p vviewer -p vviewer-grammar-lib` 之后加
  ```yaml
      - name: 构建并运行生效语言集 helper（grammar-lib 注册同源）
        run: |
          set -euo pipefail
          cargo build --manifest-path server/Cargo.toml -p vviewer-grammar-lib --bin effective-languages
          mkdir -p "$RUNNER_TEMP/e2e-compute-langs"
          server/target/debug/effective-languages > "$RUNNER_TEMP/e2e-compute-langs/grammar-effective.json"
  ```
  导出步骤改为：
  ```yaml
          node tools/gen-e2e-compute-langs.mjs \
            --effective-langs "$RUNNER_TEMP/e2e-compute-langs/grammar-effective.json" \
            --out "$RUNNER_TEMP/e2e-compute-langs/compute-languages.json"
          node tools/gen-e2e-compute-langs.mjs \
            --effective-langs "$RUNNER_TEMP/e2e-compute-langs/grammar-effective.json" \
            --check "$RUNNER_TEMP/e2e-compute-langs/compute-languages.json"
  ```
  （artifact 路径不变；`effective-langs` 文件也应随 `e2e-compute-langs` artifact 上传以便留痕——目录已整个上传。）
- `check-release-wiring`：在 ci 断言段加 `e2e-prep-server` 含 `effective-languages` 与 `--effective-langs`；测试 fixture 同步。
- `t-cmp.spec.ts` 顶部说明注释补一句：CI 期望由 grammar-lib 自身 `supported_languages()` 产出，本地回退启发式。

- [ ] **Step 4: 跑测试与 Rust 验证**

Run:
```bash
pnpm vitest run tools/gen-e2e-compute-langs/test/gen-e2e-compute-langs.test.ts tools/check-release-wiring/test/check-release-wiring.test.ts
node tools/check-release-wiring/check-release-wiring.mjs
node tools/check-workflow-schema/check-workflow-schema.mjs
VV_GRAMMAR_SOURCES=/share/rw/repo/server/vviewer/tools/grammar-builder/out/grammars cargo build --manifest-path server/Cargo.toml -p vviewer-grammar-lib --bin effective-languages
server/target/debug/effective-languages | head -c 200
```
Expected: vitest/门禁全 PASS；bin 输出 `{"languages":[...`（worktree target 已有增量缓存；若本地源树缺/编译耗时过长，可仅用 `cargo check` 验证类型并在报告中注明，CI e2e-prep 会完整构建）。

- [ ] **Step 5: 提交**

```bash
git add server/grammar-lib/src/bin/effective-languages.rs tools/gen-e2e-compute-langs.mjs tools/gen-e2e-compute-langs/test/gen-e2e-compute-langs.test.ts .github/workflows/ci.yml tools/check-release-wiring/check-release-wiring.mjs tools/check-release-wiring/test/check-release-wiring.test.ts apps/web/e2e-server/t-cmp.spec.ts
git commit -m "fix(e2e): compute 生效语言集改由 grammar-lib 注册真值导出（去掉 JS 判据重写）"
```

---

### Task 13: 文档收尾与整体门禁复跑

**Files:**
- Modify: `docs/release-license-runbook.md`（如需列出 `check-notices` 调用面，补 `--check-bundle` 用法/门禁说明）
- Modify: `tools/license-bundle/license-bundle.mjs` / `tools/check-notices/check-notices.mjs` 头注（若前序任务未更新用法行）
- Modify: `docs/superpowers/specs/2026-12-30-release-variants-licensing-residuals-design.md`（若实现偏差需记录，仅在有偏差时改）

**Interfaces:**
- Consumes: Tasks 1–12 全部产物。
- Produces: 无。

- [ ] **Step 1: 文档核对**

对照设计文档 §6 文档同步清单检查：`docs/release-license-runbook.md` 中 check-notices 相关命令是否补 `--check-bundle`；`tools/grammar-builder/README.md` 是否引用了旧 mismatch 计数/旧声明列表（有则改）；`tools/release-assets`、`tools/license-bundle`、`tools/check-notices` 头注用法行是否包含新参数。

- [ ] **Step 2: 全量相关单测**

Run:
```bash
pnpm vitest run tools/license-bundle tools/check-notices tools/release-assets tools/grammar-builder tools/check-release-wiring apps/vscode/test/remoteAssets.test.ts apps/vscode/test/webviewPanel.test.ts apps/vscode/test/protocol.test.ts apps/vscode/test/variantBuild.test.ts tools/gen-e2e-compute-langs
```
Expected: 全 PASS。

- [ ] **Step 3: 静态门禁**

Run:
```bash
node tools/check-release-wiring/check-release-wiring.mjs
node tools/check-workflow-schema/check-workflow-schema.mjs
pnpm typecheck
pnpm exec eslint apps/vscode/scripts apps/vscode/src/host apps/vscode/src/webview apps/vscode/test tools/license-bundle tools/check-notices tools/release-assets tools/grammar-builder tools/gen-e2e-compute-langs server/grammar-lib
```
Expected: 全部 exit 0（`typecheck` 会跑 `tools/check-tools-typecheck.mjs check`，新 `.mjs` JSDoc 需类型正确）。

- [ ] **Step 4: 提交文档/清理**

如 Step 1 有改动：
```bash
git add docs/release-license-runbook.md tools/license-bundle/license-bundle.mjs tools/check-notices/check-notices.mjs tools/grammar-builder/README.md
git commit -m "docs(release): 补产物内许可检查用法与审计口径说明"
```
无改动则跳过提交。
