# @bhxch/vviewer-grammar-builder

grammar 资产管线（spec F 构建源头化）：**唯一上游事实源 = helix pin**
（`helix-pin.json`，master commit 锚）。`gen-sources.mjs` 从 pin 自拉再生全部源清单与
查询/主题资产（生成物不入库），`build.mjs` 按清单浅取源树并自建 wasm（产物不入库）。

```bash
pnpm gen:sources        # = node tools/grammar-builder/gen-sources.mjs（按 pin 全量生成）
node tools/grammar-builder/build.mjs --fetch        # 源树浅取（--lite / --languages 收窄）
node tools/grammar-builder/build.mjs --self-build   # wasm 自建（默认 lite）
node tools/grammar-builder/gen-licenses.mjs          # 许可索引/全文 + core manifest 再生（pack-npm / grammar-lib 输入）
pnpm gen:grammars       # = pnpm gen:sources && --fetch --lite && --self-build（仅本地 dev lite 34 夹具）
```

> **`pnpm gen:grammars` 仅用于本地 dev lite 34 夹具调试**（显式 `--fetch --lite` + 默认
> `--self-build` lite 选择面），**不得用于 offline 构建 / VSCode offline vsix / 发布 / 缺件
> 修复**——lite 34 集会静默缺 core 语言（VSCode offline `planOfflineGrammars` 完整性门会对
> 此 fail-fast）。全量构建/修复统一用：
> `pnpm gen:sources && node tools/grammar-builder/build.mjs --fetch && node tools/grammar-builder/build.mjs --self-build --all`。
> 为兼容既有 CI/e2e/文档脚本，`gen:grammars` 脚本名保持不变（未改名）。
>
> **本地打包链**：上述四步跑完后 `node tools/grammar-builder/pack-npm.mjs` 仍会因缺
> `server/grammar-licenses/`（含 index.json 与逐语言 LICENSE/COPYRIGHT）/
> `server/grammars-core-manifest.json` 抛错（许可索引/core 输入缺失即 fail-fast）——须先跑
> `node tools/grammar-builder/gen-licenses.mjs`（需全量源树，即 `--fetch --all` 或全量
> `gen:sources` 产物；包内 `GRAMMAR_LICENSES.md` 由 pack-npm 重新生成）。发布链
> （release.yml 的 publish-npm / grammar-assets job）由
> grammar-wasm artifact 随包下发这些产物（含 `grammar-licenses/`、`grammars-core-manifest.json`、
> `languages.toml`、`build-list.json` 与 GPL 源树 `sources/`），不经本地再生。

**生成物一律不入库**（`.gitignore`，spec F 出库清单）：`tools/grammar-builder/languages.toml`、
`build-list.json`、`packages/vviewer-highlight/assets/{languages.json, themes.json, queries/}`、
`server/grammars-manifest.json`、`server/GRAMMAR_LICENSES.md`、`server/grammar-licenses/`、
`server/grammars-core-manifest.json`。**例外**：
`packages/vviewer-core/src/registry/generated-extensions.ts` **不入库**——占位（空集）由
`pnpm install` 的 postinstall 钩子写（`tools/grammar-builder/gen-placeholder.mjs`；离线可用；
绝不覆盖已存在的真实清单），真实清单由 `pnpm gen:sources` 就地覆写——core
barrel 静态 re-export 该模块，生成物缺失时模块图整体解析失败（干净克隆无起点，评审
important ⑫）；生成内容不入库（由 apps/vscode/test/extensions.test.ts 的守卫用例断言：
该路径不在 git 索引中）。**占位缺失的 fail-fast**：占位靠 postinstall 生成，若安装跳过
lifecycle 脚本（`pnpm install --ignore-scripts`）或只装子包，占位不在盘 → core barrel 的
静态 re-export 解析失败 → 症状是「Cannot find module」，与根因隔得远。故两侧前置
显式门禁：`pretypecheck` 跑 `node tools/check-generated-in-place.mjs`（typecheck 之前），
vitest 由 `tools/vitest-stubs/generated-in-place.ts`（setupFiles）做同一检查——两者文案
同源同措辞，含三条修复命令。
入库保留：脚本、测试、
`aliases.json`（vviewer 自有资产）、`helix-pin.json`、`grammar-policy.json`、
`canonical-licenses/`（标准许可全文与 README）、`canonical-license-map.mjs`、
`GRAMMARS-NPM-README.md`、`shim/cxx-runtime-shim.cc`、本 README。任何消费端在产物缺失时
报错统一指向 `pnpm gen:sources`。

## gen-sources.mjs（单源生成器）

| 命令 | 行为 |
| --- | --- |
| `node gen-sources.mjs` | 按 pin 全量生成 + 变更摘要（对盘上旧产物 diff：语言集 ±、rev 变更数、queries 差异文件数） |
| `node gen-sources.mjs --refresh` | resolve helix master HEAD → 更新 pin（refreshedAt）→ 全量重生成 + 差异报告（pin 缺失时自动初始化——首跑入口） |

- **pin 文件**：`{ ref: 'master', commit: '<40hex>', release: '', refreshedAt: '<ISO8601>' }`；
  缺失/缺字段/commit 非 40hex 显式报错指向 `--refresh`。语言与 tags 同一 commit 锚
  （单一锚点消除节点名漂移，用户 2026-11-14 拍板；release 信息不作为锚）。
- **languages.toml@pin** 拉取解析后派生四产物：`build-list.json`（[[grammar]] 全集 −
  `use-grammars.except`（wren/gemini 语义照抄）；`parserCExists` 恒 true——信任 helix
  清单不预探测，实探由 `--fetch`/`--self-build` 失败清单承接；`helixLang=name`）、
  `server/grammars-manifest.json`（cSymbol 按 `tree_sitter_<name，-→_>` 规约派生，fetch 后
  由 build.mjs 从 parser.c 交叉验证，不符进 fetch-failures）、`languages.json`（[[language]]
  派生零增补）、`generated-extensions.ts`（fileTypes 全集）。
- **queries@pin 整树拉取**：`runtime/queries/**/*.scm` 全量（**不过滤语言清单**——
  `_typescript`/`_javascript`/`ecma`/`php-only` 等继承父目录与变体目录必须入盘，逐语言
  过滤断 inherits 链）；tags.scm 随整树同 pin 收编（TAGS_SOURCES 独立 pin 机制退役）。
  trees API truncated 即抛错、raw 单文件失败重试 1 次仍败抛错带失败清单（显式不静默）。
- **themes@pin**：`runtime/themes/*.toml` → `collectThemes`（跳 `theme.toml`/`base16_*`）→
  `themes.json`。
- **QUERY_PATCHES**（机制自 `tools/helix-assets/generate.mjs` 迁入，helix-assets 已退役）：
  helix queries@pin 原样落盘后的针对性修正——当前仅 `solidity/highlights.scm` 1 条（删去
  单子元素组内尾随锚点，tree-sitter 0.27 硬语法错误）；find 须唯一命中，命中≠1 抛错提醒
  人工复核。历史条目（ecma/injections.scm O(n²) 锚点）随上游内置等价锚移除，若回退在
  gen-sources.mjs 重新添加。
- **aliases 一致性门禁**：aliases.json 每键须命中 manifest 名集（含 `-`/`_` 变体），未命中
  即报错；`ALIASES_KNOWN_MISSING = ['objc', 'systemrdl']` 白名单告警放行（现状合法差异）。
- **真资产契约锚**：扩展名 ≥100、含 jsonl（C/D 项契约）。

## build.mjs 两种模式

| 模式 | 命令 | 说明 |
| --- | --- | --- |
| `--fetch`（源获取） | `node build.mjs --fetch [--lite\|--languages x,y]` | 目标语言 join gen-sources 产物 `languages.toml@helix-pin`（`[[grammar]]` git+rev+subpath）逐个浅取源仓（`git fetch --depth 1 <rev>`，并发 8，单仓失败记 `out/fetch-failures.json` 继续），**整仓**拷贝到 `out/grammars/<name>/`（保留仓库布局——typescript/tsx/ocaml 的 scanner include 仓库根 `common/`），判据 `<subpath>/src/parser.c`。fetched 条目逐一 cSymbol 交叉验证（期望 `tree_sitter_<name，-→_>` 未见于 parser.c 即记入失败清单，spec F §8）。默认全量 build-list；`--lite`/`--languages` 收窄。注意：幂等短路按目录存在性判断不校验 rev——pin refresh 后 rev 变更的语言需删除 `out/grammars/<name>/` 重取（CI 由缓存 key 含 pin hash 自然失效） |
| `--self-build`（构建） | `node build.mjs --self-build [--all\|--languages x,y] [--force]` | 目标语言逐个构建：C 外置 scanner 走 `tree-sitter build --wasm`（cli ≥0.26 免 emcc，首次自动下载 wasi-sdk/binaryen 到 `~/.cache/tree-sitter`），C++ 外置 scanner（`src/scanner.cc\|cpp`）走 cxx 两步自建分支（直调同源 wasi-sdk clang + `shim/cxx-runtime-shim.cc` + binaryen `wasm-opt` + 建后 import 白名单门禁）。wasm 直写 `apps/web/static/grammars/` 并整表重写 `manifest.json`（目录即事实源），runtime wasm 从 node_modules 拷到 `apps/web/static/`。已存在 wasm 跳过（`--force` 重建）；选择面：默认 lite（aliases.json 键）/`--all`/`--languages`。CLI 钉定仓库内 `node_modules/.bin/tree-sitter`（裸 PATH 会命中系统全局旧版，实测 0.26.11 与 0.27 的 wasi-sdk 缓存不兼容）。gen 产物（build-list.json/languages.toml）缺失时两分支入口均显式报错指向 `pnpm gen:sources` |

## CI 流

`.github/workflows/grammar.yml` 经 composite action `.github/actions/setup-grammars`：
`pnpm install` → 缓存（工具链/源树/gen 产物/生成物，key 含 `helix-pin.json` hash——pin
不变即命中；`helix-pin.json`/`aliases.json` 入库文件不进缓存 paths）→ 缓存未命中时
`gen-sources` → `--fetch`（全量）→ `--self-build --all` → `gen-licenses`（全量源树在手
再生 license 索引/全文与 core manifest）→ **动态等式门禁**（wasm manifest 键数 +
self-build 失败清单数 == `server/grammars-manifest.json` 条目数——gen-sources 产出即真相，
随 pin refresh 自然增长；fetch 失败被 parser.c-missing 失败条目吸收，fetch-failures
仅打印）→ artifact `grammar-wasm`（同根布局：grammars + queries + GRAMMAR_LICENSES.md +
`grammar-licenses/`（含 index.json/逐语言 LICENSE/COPYRIGHT）+ `grammars-core-manifest.json` +
`languages.toml` + `build-list.json` + `class=gpl` 语言源树 `sources/`——publish-npm 不跑 gen，
经对应 `VV_*` env 消费解包路径）。
server 全量门禁：`full_registry_count_matches_manifest`（grammar-lib registry 数 ==
core manifest 条目数）。

## 选择面与语言解析

- **lite**（默认，本地开发/测试/dev fixture；release 的 offline 变体与 grammar-lib 用全量 core，online 不内置 grammar）：`aliases.json` 键（原 tree-sitter-wasms
  36 键），其中 objc/systemrdl 无查询资产且 helix 未收录（无源可取），实际产出 **34**
  （全自建；vue 经 cxx 分支自建，仓库不再保留任何预编译 wasm 输入）。
- 语言解析顺序：build-list 的 `helixLang`/`name`（含 `_`/`-` 变体）→ `languages.toml`
  同名条目（swift 等不在 build-list 快照内者）→ `aliases.json` wasm 字段去
  `tree-sitter-` 前缀推导。解析失败仅告警不致命。
- **all**：build-list 全部可建项 + aliases 可解析补充。

## wasm 集与服务端集的口径差

两侧语言集合同源于 gen-sources 派生清单与许可策略（`grammar-policy.json`），口径如下
（数字动态，以 manifest 实值为准）：

- **服务端集 = grammar-lib core 集（当前 289）**：`server/grammar-lib/build.rs` 源码编译
  （cc 编 C，C++ 外置 scanner 经 cc 平台 C++ 编译器），清单 = gen-licenses 按 policy
  过滤后的 `server/grammars-core-manifest.json`（manifest 301 − gpl 11 − exclude 1；
  gpl/exclude 不得进入 grammar 动态库）。原生编译无 wasm 缺口问题。
  > grammar-lib 本地构建只需 `pnpm gen:sources` → `build.mjs --fetch` → `gen-licenses.mjs` →
  > `cargo build -p vviewer-grammar-lib`（**无需 `--self-build`**）；`--self-build --all` 仅
  > 构建 offline web/vsix 高亮所需的 wasm 资产。
- **wasm 集 = 296（总 manifest 301 − 缺口 5）**：全部由源码自建（C 外置 scanner 走
  `tree-sitter build --wasm`，C++ 外置 scanner 含 astro/haskell-persistent/lean/org/vue
  走 build.mjs cxx 两步自建通道）。296 = core wasm 284 + gpl 11 + exclude groovy 1
  （groovy 不入任何发布包）；剩余 **5 项缺口**如实记入 `out/failure-list.json`，由动态
  等式门禁吸收（5 项均为 core 语言，原生编译由 grammar-lib 覆盖）：
  - **wasm 禁用符号（4 项）**：`djot`、`gitcommit`、`ink`、`nim`（外置 scanner 引用了
    wasm 运行时不可用的原生符号）。
  - **源树缺文件（1 项）**：`wit`（上游构建输入缺失导致链接期报 `No such file or directory`）。
  - **收口触发条件**：上游补齐缺失文件 / 移除 wasm 不可用符号，或后续单批为对应 scanner
    引入受控补丁层时再行收口；本管线不绕过 failure-list 门禁。

  ```bash
  # 当前 wasm 缺口清单
  node -p "require('./tools/grammar-builder/out/failure-list.json').map(f => f.name).join(', ')"
  # 集合规模（动态计数）
  node -p "require('./server/grammars-manifest.json').grammars.length"
  node -p "require('./server/grammars-core-manifest.json').grammars.length"
  node -p "Object.keys(require('./apps/web/static/grammars/manifest.json').grammars).length"
  ```

## npm 资产包（pack-npm）

按 `grammar-policy.json` 的 `class` 拆成两套发布包（布局与许可细节全文见
[`GRAMMARS-NPM-README.md`](GRAMMARS-NPM-README.md)）：**core 包**（`@bhxch/vviewer-grammars-full`
与体积均衡拆分子包 `-p1..pN`，仅 `class=core`）与 **GPL 可选单包**
（`@bhxch/vviewer-grammars-gpl`，仅 `class=gpl`，同包附 `SOURCE/` 源码与
`SOURCE-MANIFEST.json`）。发布由 CI 承接（`.github/workflows/release.yml` 的
`publish-npm` job——**不跑 gen**：queries / 许可索引与全文 / core manifest / GPL 源树随
`grammar-wasm` artifact 下发，经 `VV_QUERIES_DIR`、
`VV_NPM_LICENSES_DIR`、`VV_NPM_CORE_MANIFEST`、`VV_GRAMMAR_SOURCES`、`VV_LANGUAGES_TOML`
指向解包路径；包内 `GRAMMAR_LICENSES.md` 由 pack-npm 重新生成，不再消费外部 licenseFile 输入）；本地打包：

```bash
# core 全量单包
VV_NPM_PACKAGE_CLASS=core \
VV_NPM_PACKAGE_NAME='@your-scope/vviewer-grammars-full' \
VV_NPM_PACKAGE_VERSION='0.0.0-local' \
VV_NPM_OUT=/tmp/dist-npm \
node tools/grammar-builder/pack-npm.mjs

# core 拆分子包（p1..pN）与 GPL 可选单包
VV_NPM_PACKAGE_CLASS=core VV_NPM_SPLIT=1 \
VV_NPM_PACKAGE_NAME='@your-scope/vviewer-grammars-full' \
VV_NPM_PACKAGE_VERSION='0.0.0-local' VV_NPM_OUT=/tmp/dist-npm-split \
node tools/grammar-builder/pack-npm.mjs

VV_NPM_PACKAGE_CLASS=gpl \
VV_NPM_PACKAGE_NAME='@your-scope/vviewer-grammars-gpl' \
VV_NPM_PACKAGE_VERSION='0.0.0-local' VV_NPM_OUT=/tmp/dist-npm-gpl \
node tools/grammar-builder/pack-npm.mjs
```

- **输入**：`VV_GRAMMARS_OUT`（默认 `apps/web/static/grammars`——本地即 lite 集 34
  wasm；CI publish 下载 `grammar.yml` 的 `grammar-wasm` artifact，为全量集）+
  `VV_QUERIES_DIR`（默认 `packages/vviewer-highlight/assets/queries`）+ `VV_NPM_LICENSES_DIR`
  （默认 `server/grammar-licenses`）+ `VV_NPM_CORE_MANIFEST`（默认
  `server/grammars-core-manifest.json`）；GPL 包另需 `VV_GRAMMAR_SOURCES`（源树）与
  `VV_LANGUAGES_TOML`（上游 URL/commit）。
- **包布局**：core 包为 `grammars/manifest.json` + `*.wasm`、`queries/`、`LICENSES/`、
  `GRAMMAR_LICENSES.md`（指向 `LICENSES/` 的索引）、`THIRD_PARTY_NOTICES.md`、
  `LICENSE-README.md`、`MPL-2.0.txt`；GPL 包在上述基础上增 `SOURCE/<lang>/`、
  `SOURCE/BUILDING.md`、`SOURCE-MANIFEST.json`（`package.json.license` 为
  `SEE LICENSE IN LICENSES/README.md`）。
- **`base` 字段语义**：包内条目 `base:'./'` 为同目录相对前缀（node_modules 直读场景的
  wasm 位置）；客户端运行时三层装配会以层 base（CDN 形态 `<pkg>@<ver>/grammars/`，
  以 `/` 结尾）覆写条目 base，wasm URL = `${base}${file}`——manifest 与 wasm 恒同目录，
  客户端不再插入中间段。
- **残包/体积/许可拦截**（publish 前即失败，不出残包）：grammarsDir 缺失/无 wasm、
  manifest 引用悬空 wasm、queriesDir 缺失、name/version/outDir 缺失、
  mismatch 缺 canonical 伴生全文、拆分子包超 50MB / 包数漂移、GPL 包解包超 50MiB、
  单包 LICENSES 目录超 10MiB，任一命中即抛错（`VV_NPM_SPLIT=1` 对 gpl 拒绝）。
- **规模实测**（lite 集；2026-11-19 复核，queries 树随 helix pin **全树**再生——
  1190 个 .scm / 5.0MB）：992 files / 47.5MB；core 全量拆 6 包；GPL 单包含 `SOURCE/`
  实测 511 files / 16.8MB。测试：
  `pnpm vitest run tools/grammar-builder`（pack-npm 在列）。

## 构建要点（实测结论）

- **tree-sitter.json shim**：cli 0.27 只在有 `tree-sitter.json` 时编译链接外置 scanner，
  老 grammar 缺配置时由 `ensureTreeSitterConfig` 写最小 shim（符号名按 name `-`→`_`
  推导并在 parser.c 中校验）。
- **产物与运行时兼容**：cli 0.27 产物含 `dylink.0` 节，web-tree-sitter 0.27.2 运行时
  实测可加载解析（运行时文件已更名为 `web-tree-sitter.wasm`）。
- **失败即删**：cli 的 scanner 符号检查与 cxx 分支的 import 门禁均发生在产物落盘之后，
  失败会留下坏产物——构建失败时删除输出，避免污染 skip-if-exists 缓存。
- **重验条件（运行时 / 工具链升级）**：
  - `web-tree-sitter` 运行时升级时，须重新提取新版 `web-tree-sitter.cjs` 的 `wasmImports`
    字面键表与 `resolveSymbol` 闭包兜底符号，并同步更新 `build.mjs` 中的 cxx 建后
    import 门禁白名单常量（否则门禁可能误拒或漏放）。
  - `tree-sitter-cli` 升级若更换内置 `wasi-sdk` / `binaryen` 版本，须重验 cxx 链接
    flags 与 `shim/cxx-runtime-shim.cc` 的 `std::basic_string` ABI 布局。
- 8MB 单文件上限已废除（产物不入库，体积不构成仓库约束），超限仅告警。

## 清单与数据源

- `helix-pin.json`（入库）：唯一新源锚——master commit + refreshedAt，`--refresh` 更新。
- `languages.toml`（gen 产物）：gen-sources 自 pin 直拉落盘，`build.mjs --fetch` 的
  `[[grammar]]` 源清单输入。
- `build-list.json`（gen 产物）：[[grammar]] 全集 − use-grammars.except 派生（动态条目数
  = manifest 条目数），`--self-build` 目标清单。
- `aliases.json`（入库，自有资产）：36 键映射 + 别名表（js/ts/py/rs/sh/c++/golang/yml/rb
  等 44 条），键序 = 高频优先（历史截断依据，现仅作文档语义）。
- `manifest.json`（生成）：`{ generatedAt, source: 'self-built', grammars: Record<lang,
  { file, abi: null, sha256, aliases }> }`（条目级恒无 `source` 字段）。

## 退役脚本说明

`build-list.mjs`（markpad grammar_info join + parser.c 探测）、`gen-server-manifest.mjs`
（Markpad build.rs 静态表解析）、`gen-code-extensions.mjs`（extensions 模块生成——逻辑
并入 gen-sources 派生面）与 `tools/helix-assets/`（languages/themes/queries 资产生成器，
纯函数与 QUERY_PATCHES 原样迁入 gen-sources.mjs，盘态守门测试迁入 gen-sources.test.ts）
已于 spec F（2026-11-17）退役删除。它们依赖的仓库外固定检出（markpad-aio/本机 helix
checkout）同步消灭——grep 门（两条本机绝对路径字面量仓内清零，docs/superpowers 历史叙述
除外）见计划 Global Constraints 与 T6 终验。

## 环境变量覆盖

`VV_LANGUAGES_TOML` / `VV_GRAMMARS_DIR` / `VV_GRAMMARS_OUT` / `VV_MANIFEST_OUT` /
`VV_FAILURE_OUT` / `VV_FETCH_FAILURES_OUT` / `VV_RUNTIME_WASM` / `VV_QUERIES_DIR` /
`VV_NPM_OUT` /
`VV_NPM_PACKAGE_NAME` / `VV_NPM_PACKAGE_VERSION` / `VV_NPM_PACKAGE_CLASS`
（core 缺省 | gpl）/ `VV_NPM_SPLIT`（1 = core 拆分 p1..pN；gpl 拒绝）/ `VV_NPM_SPLIT_LIMIT_MB` /
`VV_NPM_SPLIT_MIN_PACKS` / `VV_NPM_GPL_LIMIT_MB` / `VV_NPM_LICENSE_DIR_LIMIT_MB` /
`VV_NPM_LICENSES_DIR` / `VV_NPM_CORE_MANIFEST` / `VV_GRAMMAR_SOURCES`（GPL 源树）/
`VV_THIRD_PARTY_NOTICES` / `VV_LICENSE_README` / `VV_MPL_FILE`；cxx 工具链路径覆写沿用 CLI 的
`TREE_SITTER_WASI_SDK_PATH` / `TREE_SITTER_BINARYEN_PATH`。

## 测试

`pnpm vitest run tools/grammar-builder`（build.mjs 选择面解析、stub CLI 全链路、cxx
两步构建/import 门禁/冷启动重排、writeManifest 无条目级 source 断言、fetch 本地 fixture
+ cSymbol 交叉验证、ensureGenProducts、gen-sources 纯函数/派生/盘态守门/网络面 mock、
pack-npm 环境变量路径覆写；manifest 磁盘校验在产物存在时才跑，fresh clone 自动跳过）。
