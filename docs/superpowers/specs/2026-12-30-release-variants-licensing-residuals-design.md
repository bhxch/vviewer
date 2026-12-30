# 发布变体/许可遗留收口设计（残余 6 项 + §5.3(2) + 26 条许可审计）

日期：2026-12-30
范围：`apps/vscode`（host 远程资产 + webview 协议）、`tools/check-notices`、
`tools/license-bundle`、`tools/release-assets`、`tools/gen-e2e-compute-langs.mjs`、
`server/grammar-lib`、`tools/grammar-builder/gen-licenses.mjs` 与 `grammar-policy.json`、
`tools/grammar-builder` 文档、`docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md`
（审计表补充）、`.github/workflows/{ci,release,vscode-build}.yml`、`tools/check-release-wiring`。
状态：设计稿（待批准）

## 1. 意图与动机

全分支重审（`final-whole-branch-review-2026-12-30.md`）留下 6 条「残余 / 未改」，
其中 5 条是工具/门禁/接口的收口项，1 条是 spec §5.3(2) 未竟条款；另有 26 条 core grammar
的 policy 许可与上游 LICENSE 正文不一致需要审计裁决。本设计把这 7 件事一次做完：

1. VSCode online 远程 grammar 通道按 canonical grammar 名下载 queries，16 个 grammar 名
   （19 条语言条目）在 CDN 查询目录按 language 名存放时取不到查询（落 hljs）。
2. spec §5.3(2) 要求「webview 初始化时 host 拉 manifest 建远端语言表」并下发 webview，
   现状只做了 host 侧预热与按需 ensure，webview 从未收到远端语言表。
3. check-notices 的「产物内全量覆盖（对照锁文件/metadata，缺文本或版权行即红）」
   （spec §5.5 C）未落到产物侧；Rust 闭包只在 release job 校验，PR CI 无覆盖。
4. check-release-gates 只做资产名/体积断言，不解 tar/zip 校验关键成员。
5. license-bundle JS 侧同名多版本只取排序首版本（Rust 侧已有合并/分版本目录语义）。
6. `gen-e2e-compute-langs.mjs` 在 JS 侧重写 build.rs/queries.rs 判据，与 Rust 真实
   注册结果（含编译剔除）是两套口径。
7. 26 条 core grammar 的 `grammar-policy.json` 许可与上游 LICENSE 正文不一致
   （声明字段多为 ISC，正文实为 MIT/Apache-2.0/BSD/Artistic-2.0/CC0/Unlicense/0BSD）。

## 2. 目标 / 非目标 / 反目标

**目标**

- 上述 7 项全部闭合：代码 + 测试 + 门禁接线 + 文档同步。
- 每项都消除双份口径：别名表以 `languages.json` 为单源；版权行以 license-bundle 产出 +
  check-notices 校验同源；归档断言以 `plan-release-assets`/`grammar-policy.json` 为依据；
  compute 生效语言集以 grammar-lib 自身注册结果为准。
- 新门禁本地可测（纯 JS / vitest；不依赖系统 tar/unzip 二进制；不联网）。
- 协议与产物向后兼容：新增消息 kind 走穷举表；manifest 多版本条目沿用 Rust 已有形态。

**非目标（已知接受项，不动）**

- Linux arm64 AppImage 腿、真实 VSCode 宿主 smoke、真实 GitHub Actions Release 矩阵
  dry-run、旧 npm deprecate / 旧 Release 删除。
- 不改任何 grammar 的 `class`（core/gpl/exclude）；只修 26 条 core 的 `license` 与 notes。
- 不改 Web 端/GPL 本地目录既有查询解析（已具备别名回退）；不改释放资产命名矩阵。

**反目标**

- 门禁变严不得误伤合法产物（所有新断言先在真实/构造产物上自测通过）。
- 不得把 GPL 查询/grammar 漏进 core 包（core tar 断言显式覆盖）。
- 不得把网络依赖带进本地单测；不得引入新 npm 依赖（Node 26 内置 `zlib` zstd 足够）。

## 3. 约束

- 工具脚本为 ESM `.mjs`，纯 Node（无第三方依赖），vitest 直测；TS 侧声明同步 `.d.mts`。
- 生成物不入库（`server/grammar-licenses/`、`server/grammars-core-manifest.json`、
  `packages/vviewer-highlight/assets/languages.json|queries` 等），`grammar-policy.json`
  入库（发布面变更）。
- VSCode host/webview 协议：新增 `HostToWebview` kind 必须加入 `HOST_TO_WEBVIEW_KINDS`
  穷举表并过 `protocol.test.ts`；host 侧零 `vscode` import 的纯模块（`protocol.ts`）
  保持可 vitest 直测。
- 发布门：`check-release-wiring` 断言 workflow 接线，任何新增 workflow 步骤须同步其
  断言与测试；`check-workflow-schema` 通过。
- CI 成本：新增的 Rust 许可 job 只做 `cargo metadata --locked`（不发生完整编译），
  用 registry cache 控制耗时；e2e-prep 的 helper 链接复用现有 target。

## 4. 方案取舍（已与用户确认，全部选 A）

| 项 | 方案 A（选定） | 落选方案 | 选 A 的理由 |
|---|---|---|---|
| ① queries 别名 | 构建期从 `languages.json` 派生 `queryDirAliases` 写入 `dist/remote-assets.json`，host 消费 | B host import langdetect 打包 languages.json；C host 硬编码 16 条 | 单源、host 不引新依赖、新增语言自动跟随 |
| ② check-notices | 扩展现有脚本：license-bundle 补 COPYRIGHT 元数据兜底 + `check-notices --check-bundle`（覆盖/文本/版权行）+ CI 接线（web/vscode/desktop/release 产物 + Rust 闭包 PR job） | B 新独立脚本；C 只在生成期自检 | 检测「产物内」组装丢件；复用已有闭包/允许清单代码 |
| ③ 归档断言 | 纯 JS 读归档成员（streaming tar + zstd、zip 中央目录），在 `checkReleaseGates` 按资产断言关键成员 | B CI 调系统 tar/unzip；C 只断言打包前目录 | 本地/Windows 可测、无外部工具依赖、测到真实 tar/zip |
| ④ JS 多版本 | 镜像 Rust 分组：内容一致合并并记 versions，不一致按 `<pkg>/<version>/` 分目录 | B 维持首版本+一致性断言 | 与 Rust 同语义、保留各版本全文 |
| ⑤ compute 口径 | grammar-lib 新增轻量 bin 直接调用 `supported_languages()`（与 server 同注册路径）输出 JSON；`gen-e2e-compute-langs` 消费该输出（CI e2e-prep 产出） | B 靠 Rust 单测保底 + JS 读 build.rs 清单；C 拿 /api/health 当期望 | 判定完全同源（含编译剔除），零判据重写 |
| §5.3(2) | 新协议消息 `remote-grammars` 异步推送：host 在 init 后异步推合并语言表；webview 存独立远端表供 GrammarEnsurer 门控 | B 塞进 init assets；C webview 请求-响应 | 不阻塞首屏；表缺失/残缺自动回退现状 |
| 26 条审计 | 以 LICENSE 正文为准改 policy license + notes 留声明冲突 | B 取更严格者；C 只记 notes | 正文是实际授权文本；实际文本全为宽松许可 |

## 5. 详细设计

### 5.1 VSCode online queries 别名目录（①）

**数据派生（单源 `languages.json`）**
- `apps/vscode/scripts/collect-assets.mjs`：`buildRemoteAssetsMeta` 新增字段
  `queryDirAliases: Record<string, string[]>`。派生规则：
  - 读取 `packages/vviewer-highlight/assets/languages.json`（`ASSET_SOURCES.languages`）；
  - 对每个 `[key, entry]`：`grammar = entry.grammar ?? key`；若
    `grammar.toLowerCase() !== key.toLowerCase()`，把 `key` 加入
    `map[grammar.toLowerCase()]`（值去重、字典序排序，保留 key 原样作为目录名）；
  - 输出所有值非空的条目（约 30 组，如 `proto→[protobuf]`、`jinja2→[jinja,nunjucks]`、
    `markdown_inline→[markdown.inline]`、`yaml→[nestedtext,docker-compose,...]`）。
  - offline 变体同样写出该字段（形状稳定，provider=null 时不被消费）。
- `collect-assets.d.mts` 的 `RemoteAssetsMeta` 增加字段；`variantBuild.test.ts` 的
  `buildRemoteAssetsMeta` 断言同步（含 languages.json 缺失时的失败语义——online 构建
  本就需要它，fail-fast 即可；若实现选择可缺省，给 `{}` 并在测试固定）。

**host 传递**
- `apps/vscode/src/host/remoteConfig.ts`：`RemoteAssetConfig` 增加
  `queryDirAliases: Record<string, string[]>`；`resolveRemoteAssetConfig(env, queryDirAliases = {})`
  仅做浅校验（key 小写化、值过滤非空字符串）。
- `apps/vscode/src/host/webviewPanel.ts`：`resolveRemoteConfig()` 从 `remote-assets.json`
  读取 `queryDirAliases` 传入；`createRemoteContext()` 传给 `createRemoteAssetProvider`。
- `apps/vscode/src/host/remoteAssets.ts`：`RemoteAssetProviderOptions` 增加
  `queryDirAliases?: Record<string, string[]>`；`RemoteAssetProviderImpl` 保存并在构造时
  过滤掉非法目录名（`isSafeSegment` 为假者丢弃）。

**下载语义**
- `candidateQueryDirs(dirName)`：`[dirName, ...(aliases[dirName.toLowerCase()] ?? [])]`，
  逐项 `isSafeSegment` 过滤、按小写去重保序。
- `fetchQueryDirFromBases` 改为按「base → 候选目录」顺序尝试：同一 base 内先试 canonical
  目录，命中任一查询文件即采用该 (base, dir) 的整组结果（与既有「不跨 base 拼半份」语义
  一致，扩展为不跨目录拼接）；该 base 网络错/5xx 仍直接跳到下一 base；所有 base/目录全
  404 返回各文件 `undefined`；全网络错抛 `download-failed`。返回
  `{ dirName: 命中目录名, files } | 全缺失`。
- `downloadQueries(lang, queryBases)`：
  - 队列首项为 `lang`（canonical）；命中目录为候选之一时，文件落
    `grammarCacheRoot/queries/<命中目录>/<file>`；
  - `rootQueryFiles` 统计根语言（无论命中 canonical 还是别名目录）实际下到的文件数，
    `> 0` 才写 `queries/<canonical>/.complete`（marker 位置与内容不变）；
  - `inherits` 父目录解析沿用同一候选逻辑（对队列里每个目录名生效）；
  - `readCacheMarker` / `tryCacheHit` 不变（webview `core-parse.ts` 的查询加载器已按
    `[lang, ...queryDirAliasesForGrammar(lang)]` 在 `queriesBase` 下回退读取，故缓存里
    落在别名目录名下可被 webview 自然命中）。
- 共享逻辑：web 端 `queryDirAliasesForGrammar` 与 host 的 `queryDirAliases` 派生自同
  一 `languages.json` 且规则一致（实现注释互相指认）。

**测试（`apps/vscode/test/remoteAssets.test.ts` + `remoteFixtures.ts`）**
- 仅别名目录存在（`proto` 的查询只在 CDN `queries/protobuf/`）→ 下载成功、marker 落
  `queries/proto/.complete`、返回 `queriesBase`；二次 ensure 命中缓存。
- 候选目录不跨目录拼接：canonical 目录仅 highlights、别名目录有 injections → 采 canonical
  整组（只 highlights），不混入别名目录文件（与 web 端首命中整组语义一致）。
- `inherits` 父目录的别名命中。
- 未配置别名表时行为与现有一致（回归）。

### 5.2 §5.3(2) 远端语言表下发 webview

**协议（`apps/vscode/src/host/protocol.ts`）**
- 新增类型 `RemoteLanguageTable = { languages: Record<string, { aliases?: string[] }>; complete: boolean }`。
- `HostToWebview` 新增
  `| { kind: 'remote-grammars'; languages: RemoteLanguageTable['languages']; complete: boolean }`；
  `'remote-grammars'` 加入 `HOST_TO_WEBVIEW_KINDS`（`protocol.test.ts` 穷举断言同步）。
- 无请求 id：非请求/回执对，可重复推送，后到覆盖先到（幂等）。

**host**
- `remoteAssets.ts`：`RemoteAssetProvider` 接口新增
  `getLanguageTable(): Promise<RemoteLanguageTable>`；实现基于 `loadManifest()`，
  按 `byLang` 输出 `Record<lang, {aliases?}>`（键排序，别名原样）与 `complete` 标记。
- `webviewPanel.ts`：
  - 新增私有 `pushRemoteGrammars(panel)`：`remoteContext()` → `provider` 为 null（offline /
    无 globalStorage）直接返回；否则 `await provider.getLanguageTable()` 后
    `panel.webview.postMessage({ kind: 'remote-grammars', ...table })`；任何异常仅
    `console.warn`，不抛（不阻塞、不影响已完成的 init）。
  - `sendInit` 末尾 `await panel.webview.postMessage(init)` 之后 `void this.pushRemoteGrammars(panel)`
    （异步不等待；多次 ready 重复推无害）。
  - `handleEnsureGrammar` 的 `grammar-not-found` 分支（可能触发 provider 强制重拉残缺
    manifest）：`void this.pushRemoteGrammars(panel)` 补推一次最新表（廉价：命中已缓存
    manifest，失败静默）。

**webview**
- `main.ts`：模块级 `let remoteLanguageTable: RemoteLanguageTable | null = null;`；
  `onInit` 重置为 null（防跨变体重装配残留）；`handleHostMessage` 新增
  `case 'remote-grammars'`：存表并 return（不进 bridge）。
- `createGrammarEnsurer()`：传 `getRemoteTable: () => remoteLanguageTable`。
- `remoteAssetFlow.ts`：`GrammarEnsurerOptions` 增加
  `getRemoteTable?: () => RemoteLanguageTable | null`；`ensure()` 在本地 grammar 检查之后：
  - `table` 存在且 `table.complete === true` 且请求语言（小写）既不是 `table.languages`
    键也不在其任何别名中 → `return false`（不调 bridge、不记 failed、不触发 onFailure）；
  - 其余情况（表缺失 / `complete === false` / 命中）保持现状路径（ensure-grammar）。
- 别名归一可选优化：命中别名时不改写请求名（host 的 `byAlias` 查找 + 缓存 marker 别名
  匹配已处理），保持线缆语义最小改动。

**测试**
- `remoteAssets.test.ts`：`getLanguageTable()` 输出与 `complete`（全 base 成功/部分失败）。
- `webviewPanel.test.ts`：ready → init 之后收到 `remote-grammars` 消息（mock provider）；
  offline/provider null 不发；`getLanguageTable` 抛错不产生 unhandled rejection。
- `remoteAssetFlow`（`remoteAssets.test.ts` 现有 GrammarEnsurer 段）：表完整且缺失语言
  → 不调用 bridge、返回 false；表残缺/无表 → 仍发 ensure；别名命中 → 发 ensure。

### 5.3 check-notices 产物内覆盖 + 版权行硬检查 + Rust 闭包入 PR CI（②）

**license-bundle 元数据与 COPYRIGHT 兜底（`tools/license-bundle/license-bundle.mjs`）**
- 采集侧补元数据：
  - `collectJsLicenseEntries`：`sourceMeta` 增加 `author`（`pkg.author` 或
    `pkg.contributors` 的 name 拼接，沿用 `gen-licenses.mjs` 的 `toText` 语义，最多取前若干）；
  - `collectRustLicenseEntries`：`sourceMeta` 增加 `authors`（`pkg.authors.join(', ')`，截断/去重）。
- 写盘侧版权行兜底：
  - 判定「真实版权行」：对条目输出文本逐行匹配
    `/^\s*(?:copyright\b|\(c\)\s|©)/i`，**匹配前先剥去 Markdown 标题/列表前缀**
    （行首 `#`、`*`、`-`、`>` 及其后空白，如 `lie/license.md` 的 `# Copyright (c) ...` 算真实版权行），
    且不含模板占位 token
    （`<copyright holders>`、`<year>`、`<name of author>`、`[yyyy]`、`[name of copyright owner]`、`[name]`），
    且不含许可条款散文（含 `notice that is included`、`license to reproduce`、`you must retain`、
    `permission notice appear`、`retain the above copyright` 等，小写比较）。
  - 无真实版权行的条目：在条目输出目录写 `COPYRIGHT`（加入 `outputFiles`，进入 manifest
    `files`）；只写有值的归属行（`Author`/`Upstream repository` 有值才写，不写空行），
    `Version`/`License` 恒写：
    ```
    Author: <author/authors>
    Upstream repository: <repository>
    Version: <version 或 versions 逗号分隔>
    License: <declaredLicense>（<licenseSource>）
    ```
    内容与 `gen-licenses` 的 `COPYRIGHT`（上游版权行 / Author / Upstream）同语义。
    `Author` 与 `Upstream repository` 至少一项非空即视为满足归属（实测 JS 闭包有
    `pdfjs-dist`/`@viz-js/viz`/`argparse`/`lie`/`process-nextick-args` 无 author 仅有
    repository；Rust 闭包约 20 个 crate 无 authors 仅有 repository——设计裁决：二者取一即可，
    不新增人工允许清单）；二者皆缺时仍写文件但只有 Version/License 行，检查判红
    （fail-closed，人工补）。
  - 多版本分组判定（5.5）不受 COPYRIGHT 影响：分组签名仍按许可正文/ canonical 文本计算；
    `COPYRIGHT` 在分组落盘后按目标目录的版本集合生成。

**闭包导出（供覆盖比对）**
- 新增导出 `collectJsRuntimeClosure({ lockPath, repoRoot })`：返回闭包内全部唯一
  `{ name, baseVersion, lockVersion }`（`baseVersion` = lock 版本去 peer 后缀，
  `lockVersion` 保留原值；按 name/baseVersion 排序去重）；内部复用现有
  `parseImportersSection`/`parseSnapshotsSection`/`collectClosure`。
- 期望版本与 manifest 条目的匹配**沿用 `versionMatches(pkgVersion, baseVersion, lockVersion)`
  语义**（同一函数复用，不做字面串相等）：非 semver 的 tarball URL 锁版本（真实闭包里的
  `xlsx`：lockVersion 为 `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`、manifest
  version 为 `0.20.3`）按既有「lockVersion 含包内版本号」规则匹配；其余按 `baseVersion`
  精确匹配。匹配是双向的（每个闭包条目须命中一个 manifest 版本，每个 manifest 版本须命中
  一个闭包条目），缺/多分别报。
- `collectJsLicenseEntries` 改为按 `(name, version)` 逐版本产出条目（见 5.5），覆盖比对
  以闭包 vs manifest 展开（`version`/`versions`）为准。

**校验实现（`checkLicenseBundle`，导出在 `license-bundle.mjs`；CLI 在 `check-notices.mjs`）**
- 入参 `{ bundleDir, expect?: ('js'|'rust')[], lockPath?, repoRoot?, rustMetadataPaths?: string[],
  canonicalLicensesDir? }`，返回 `{ problems: string[], checked: number }`。
- 检查项：
  1. `<bundleDir>/manifest.json` 存在、可解析、`schemaVersion === 1`、`js`/`rust` 为数组。
  2. **条目完整性**（js+rust 全部条目，无论 expect）：条目根目录
     `js/<name>` 或 `rust/<name>` 存在；`files` 非空；每个 `files` 条目（相对条目根，
     含多版本时的 `<version>/...` 前缀）存在且为非空文本；`js` 条目 files 不含越界路径。
  3. **版权行**（同上全部条目）：条目根目录内任一文本文件命中「真实版权行」（判定含
     Markdown 前缀剥离，见上），或 `COPYRIGHT` 文件存在且含非空 `Author:` 行、非空
     `Upstream repository:` 行或非占位版权行；否则问题 `缺版权行：<kind>/<name>`。
  4. **JS 覆盖**（`expect` 含 `js`）：期望 = `collectJsRuntimeClosure`；实际 = manifest.js
     按条目展开 `name@version`（有 `versions` 时展开全部）；两边按 `name` + `versionMatches`
     语义双向匹配（见上，兼容 xlsx 非 semver 锁版本）；缺失/多余分别列问题（条目数相同时
     也要比版本）。
  5. **Rust 覆盖**（`expect` 含 `rust`）：必须至少给一个 `rustMetadataPaths`；期望 =
     各 metadata `collectRustLicenseEntries` 经 `mergeRustEntries` 合并后的 `name@version`
     集合；实际 = manifest.rust 展开集；按 `name@version` 精确双向匹配（crate 版本均为
     semver）；不等 → 列缺失/多余。
- check-notices CLI：
  - 新增 `--check-bundle <dir>`、`--expect <js|rust|js,rust>`（默认 `js`）、
    `--lock <path>`（默认仓库 `pnpm-lock.yaml`）、`--rust-metadata <json>`（可重复）、
    `--canonical-licenses <dir>`。
  - 给出 `--check-bundle` 时**只跑产物内检查**（不混跑直接依赖登记/允许清单；两者在 CI
    分步调用），有问题打印并以 exit 1 退出；成功打印
    `[check-notices] 产物内许可检查通过：<dir>（N 条目）`。
  - 既有参数与行为保留（`--strict`、`--emit-bundle`）。
- 测试（`tools/license-bundle/test/license-bundle.test.ts`、`tools/check-notices/test/check-notices.test.ts`）：
  - COPYRIGHT 生成：无版权行条目生成 COPYRIGHT 且进 manifest files；有版权行不生成；
    占位行判定不算真实版权行；author/repository 缺失时检查判红。
  - check-bundle：全通过；缺文件/空文件/缺版权行/JS 缺版本（同名多版本）/Rust 缺 crate/
    manifest 非法 JSON 各自判红；`--expect rust` 无 metadata 报错；CLI 退出码。

**CI / 发布接线**
- `ci.yml` `web` job：现有 `check-notices.mjs --strict` 之后增加
  `node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js`。
- `ci.yml` 新增 job `rust-licenses`（PR CI，名称 `rust-licenses（Rust 闭包许可覆盖）`）：
  checkout + `dtolnay/rust-toolchain@stable` + node setup + cargo registry 缓存（key 含
  `Cargo.lock`）；步骤与 release 的 rust-licenses job 同构：
  `cargo metadata --locked`（`server/Cargo.toml` 与 `apps/desktop/src-tauri/Cargo.toml`）→
  `license-bundle.mjs --rust-only --out rust-licenses --rust-metadata ...` →
  `check-notices.mjs --check-bundle rust-licenses --expect rust --rust-metadata ...`。
- `release.yml` `rust-licenses` job：license-bundle 步后加同一 `--check-bundle` 步。
- `vscode-build.yml` `build` job：扩展构建步后增加
  `node tools/check-notices/check-notices.mjs --check-bundle apps/vscode/dist/licenses --expect js`。
- `release.yml` `desktop` job：`merge-rust-licenses` 后增加
  `node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js`
  （结构/版权行覆盖合并后的 rust 条目）。
- `release.yml` `release` job：`check-release-gates` 步后增加
  `node tools/check-notices/check-notices.mjs --check-bundle offline-stage/LICENSES --expect js`。
- `tools/check-release-wiring`：把以上接线（ci rust-licenses job、release rust-licenses
  检查步、vscode/desktop/release 的 `--check-bundle` 调用）纳入断言与测试 fixture。

### 5.4 release gates 归档成员断言（③）

**成员读取工具（新模块 `tools/release-assets/archive-members.mjs`，纯 Node 无依赖）**
- `inspectTarZst(filePath, { readMembers?: string[] }) -> Promise<{ members: string[]; contents: Record<string,string> }>`：
  - `zlib.createZstdDecompress()` 流式解压 + 增量 tar 解析（512 字节头；支持 ustar
    name/prefix、PAX `x`/`g` 的 `path=`/`size=` 记录、GNU `L` longname；按 size 跳过数据块，
    流式丢弃，不把大文件读入内存；仅捕获 `readMembers` 指定的小文件内容，上限 4MiB）；
  - 成员名规范化：去前导 `./`、去尾部 `/`（目录项保留标记亦可，断言按前缀匹配）；
    只返回常规文件项（typeflag `0`/`\0`、PAX/GNU 元数据不计入）。
- `inspectZip(filePath, { readMembers?: string[] }) -> { members: string[]; contents: Record<string,string> }`：
  - 读 EOCD（尾部扫描 `0x06054b50`）→ 中央目录（`0x02014b50`）逐条取名（UTF-8 flag 优先，
    否则 latin1）与本地头偏移；支持 zip64 EOCD / zip64 extra（`0x0001`）的 64 位偏移与计数；
  - 仅列成员不解压；`readMembers` 命中时按本地头 + `inflateRawSync`（store 原样）取内容。
- 错误（文件不存在/截断/损坏/zip64 超范围）抛带文件名的明确错误，由 gates 记为 problem。

**断言（`check-release-gates.mjs`）**
- 仅当 `releaseDir` 提供且对应文件存在时执行（缺件由既有资产矩阵报，不重复报）；
  解析失败 / 成员缺失 / 出现禁止成员 → `problems`；`measured['archive:<file>'] = 成员数`。
- 规则表（路径相对归档根；**断言以真实产物布局为准，不修改 pack-npm / 打包产物**：
  grammar 包内 `LICENSES/` 只有 `README.md` + 逐语言目录、无 `index.json`；gpl-source 的
  构建输入在 `SOURCE/tools/grammar-builder/` 下；vsix 剥 `extension/` 前缀后即 dist 根
  内容、无 `dist/` 段）：

| 资产 | 必须含 | 禁止/内容断言 |
|---|---|---|
| `grammar-wasm-core.tar.zst` | `grammars/manifest.json`、≥1 `grammars/*.wasm`、≥1 `queries/*/*.scm`、`LICENSES/README.md`、≥1 `LICENSES/*/LICENSE`、`GRAMMAR_LICENSES.md`、`THIRD_PARTY_NOTICES.md`、`MPL-2.0.txt`、`LICENSE-README.md` | `grammars/manifest.json` 的键 ∈ `grammar-policy.json` 的 class=core 集（不得含 gpl/exclude） |
| `vviewer-grammars-gpl-<ver>.tar.zst` | `grammars/manifest.json`、≥1 wasm、≥1 `queries/*/*.scm`、`LICENSES/README.md`、≥1 `LICENSES/*/LICENSE`、`SOURCE-MANIFEST.json`、`THIRD_PARTY_NOTICES.md`、`MPL-2.0.txt`、`LICENSE-README.md` | manifest 键集 == policy class=gpl 集（恰为 11 个） |
| `vviewer-grammars-gpl-source-<ver>.tar.zst` | `SOURCE-MANIFEST.json`、`LICENSES/README.md`、≥1 `LICENSES/*/LICENSE`、`SOURCE/package.json`、`SOURCE/queries/` 非空、`SOURCE/MPL-2.0.txt`、`SOURCE/LICENSE-README.md`、`SOURCE/tools/grammar-builder/{build,gen-sources,gen-licenses}.mjs`、`SOURCE/tools/grammar-builder/grammar-policy.json`、`SOURCE/tools/grammar-builder/canonical-license-map.mjs` | — |
| `vviewer-rust-licenses-<ver>.tar.zst` | `manifest.json`、`README.md`、≥1 `rust/*` | manifest.rust 非空；每条目 `files` 对应 `rust/<name>/<file>` 全在成员中 |
| `vviewer-offline-linux-x86_64.tar.zst` | `vviewer`、`libvviewer-grammars.so`、`README.md`、`web-dist/index.html`、`web-dist/grammars/manifest.json`、`web-dist/licenses/manifest.json`、`LICENSES/manifest.json`、≥1 `LICENSES/rust/*`、≥1 `web-dist/engines/*`、≥1 `web-dist/foreign-assets/*` | — |
| `vviewer-web-dist.zip`（online） | `index.html`、`licenses/manifest.json`、`licenses/THIRD_PARTY_NOTICES.md`、`licenses/helix/MPL-2.0.txt`、≥1 `licenses/js/*` | 不得有 `grammars/`、`queries/`、`foreign-assets/`、`engines/` 下任何成员 |
| `vviewer-web-dist-offline.zip` | `index.html`、`grammars/manifest.json`、≥1 `queries/*/*.scm`、≥1 `foreign-assets/*`、≥1 `engines/*`、`licenses/manifest.json`、≥1 `licenses/grammars/*` | — |
| `vviewer-vscode-<ver>.vsix`（online） | `package.json`、`extension.js`、≥1 `webview/*`、`licenses/manifest.json` | 不得有 `webview/assets/{grammars,queries,foreign,engines}/` 下成员 |
| `vviewer-vscode-offline-<ver>.vsix` | 同上 + `webview/assets/grammars/manifest.json`、≥1 `webview/assets/queries/*`、≥1 `webview/assets/foreign/*`、≥1 `webview/assets/engines/*` | — |

- `grammar-policy.json` 由 gates 直接读仓库内文件（位于 checkout；发布 job 有完整仓库；
  `checkReleaseGates` 支持 `policyPath` 注入供测试 fixture 使用）。
- 测试（`tools/release-assets/test/check-release-gates.test.ts` + fixture helper）：
  用纯 JS 写极小的 tar/zip 构造器（tar 头 + `zlib.zstdCompressSync`；zip store + `zlib.crc32`）
  覆盖：全规则通过；每类缺关键成员判红；禁止成员（online zip 含 grammars）判红；
  core manifest 含 gpl 判红；gpl manifest 集合不等判红；rust manifest 成员缺失判红；
  vsix 剥前缀；损坏/截断归档判红。既有测试（无 releaseDir 的 job 级调用）不受影响。

### 5.5 license-bundle JS 同名多版本分组（④）

- `collectJsLicenseEntries`：去掉 `byName` 首版本裁剪，改为按 `(name, baseVersion)` 去重
  遍历闭包全部条目（`baseVersion = item.version.split('(')[0]`；同 name 不同 lock 版本
  全部保留），每条用 `findPackageDir({name, baseVersion, lockVersion, repoRootAbs, importerDirs})`
  定位并产出条目（version 取 pkg.version 回落 baseVersion）；排序 `name` 再 `version`。
- `writeLicenseBundle`：将现有 Rust 分组块泛化为 `groupByName(prepareds)` 对 js、rust
  各跑一遍：
  - 按 name 分组；组内按 version 去重；同 name 同 version 内容签名不一致 → fail-fast
    （沿用 Rust 错误文案，kind 对应 js/rust）；
  - 组内所有版本 `outputSignature` 相同 → 合并写 `<kind>/<name>/`，`versions` 长度 >1
    时 manifest 记 `versions: [...]`，否则 `version`；共享 prepared 带 `versions`；
  - 签名不一致 → 逐版本写 `<kind>/<name>/<version>/`，`outputFiles` 与 `noticeRel`
    （SOURCE-NOTICE）加 `<version>/` 前缀，manifest 逐版本条目（各带 `version` 与
    `files` 前缀）。
  - `manifestEntryFor`：`versions`/`version` 输出对 js/rust 统一（多版本 `versions`，
    单版本 `version`）。
  - 输出任务表改为 `[...jsTasks, ...rustTasks]`；`js` 计数为写出的条目数、`rust` 同理
    （报告语义不变）。
- 消费方核对：`web-release-gate` 只查 `licenses/js/` 非空；`collect-assets` 只写 bundle
  与计数；`merge-rust-licenses` 只处理 rust；`--emit-bundle` 走同一函数。实现时 rg 全仓
  确认无其他代码直接读 `manifest.js[].version` 假定单版本；`check-notices --check-bundle`
  按 `version`/`versions` 展开比对。
- 测试（`license-bundle.test.ts`）：
  - 同名两版本许可正文一致 → `js/<pkg>/LICENSE` 一份 + manifest `versions: [a,b]`；
  - 正文不一致 → `js/<pkg>/a/...`、`js/<pkg>/b/...` + 两条 manifest 条目（files 前缀）；
  - 同名同版本内容冲突 fail-fast；
  - MPL 多版本分目录时 `SOURCE-NOTICE` 路径带版本前缀；
  - 现有全部 JS 单版本用例回归不变。

### 5.6 compute 生效语言集口径共享（⑤）

- `server/grammar-lib`：新增 bin 目标 `src/bin/effective-languages.rs`（crate 已有 rlib，
  bin 可 `use vviewer_grammars::supported_languages;`）：打印
  `{"languages":["...排序后的注册语言"]}`（末尾换行）到 stdout。
  - 直接调用 `supported_languages()` —— 与 server 加载动态库后 `/api/health` 宣告走同一
    `CONFIGS` Lazy 注册路径（含 highlights 编译/展开后降级剔除），不再在 JS 侧重写判据。
  - 无参数；任何环境变量不参与（构建输入由 cargo build 的 core manifest/queries 决定）。
- `tools/gen-e2e-compute-langs.mjs`：
  - 新参数 `--effective-langs <file>`（亦支持 env `VV_GRAMMAR_EFFECTIVE_LANGS`）：读取
    helper 输出，校验 `languages` 为非空字符串数组；以它为 `languages` 输出（排序），
    `source: 'grammar-lib'`；否则走现有启发式（`source: 'heuristic'`），schema 其余字段
    （`note`/`counts`/`sources`）保留，`note` 说明来源。`--check`/`--out` 语义不变，
    退出码契约不变（2/3/4）。
  - 输入缺失（core manifest 不在位、helper 文件不存在/非法）的退出码按原有类别处理（2/1）。
- `ci.yml` `e2e-prep-server`：cargo build 后、导出步骤前增加
  `cargo build --manifest-path server/Cargo.toml -p vviewer-grammar-lib --bin effective-languages`
  与 `server/target/debug/effective-languages > "$RUNNER_TEMP/e2e-compute-langs/grammar-effective.json"`，
  导出步骤改为
  `node tools/gen-e2e-compute-langs.mjs --effective-langs "$RUNNER_TEMP/e2e-compute-langs/grammar-effective.json" --out ...`
  （`--check` 步骤同参数或直接 `--check` 读回输出文件；实现按脚本 CLI 自然组合）。
- 本地：e2e-server 的 `expectedComputeLanguages()` 仍调用脚本（无 helper 输入 → 启发式
  回退，行为不变）；注释更新说明 CI 走 grammar-lib 真值、本地回退启发式。
- Rust 测试：`queries.rs` 既有 `full_registry_count_matches_manifest` 不变（仍兜底编译
  剔除为 0 的全量门）；新增断言不重复昂贵初始化（helper 本身调用同一 API，不另加）。
- 文档：`tools/gen-e2e-compute-langs.mjs` 头注与 `apps/web/e2e-server/t-cmp.spec.ts`
  相应注释同步；`check-release-wiring` 若断言 e2e-prep 步则同步。

### 5.7 26 条 core policy 许可审计（口径 A：以 LICENSE 正文为准）

- 修改 `tools/grammar-builder/grammar-policy.json` 的 26 条 `license`，并在 `notes` 追加
  审计记录（例：`2026-12-30 许可声明审计：package.json 声明 ISC 与 LICENSE（MIT）不一致，按 LICENSE 正文改记 MIT`）：
  - 改记 **MIT**（14）：amber、circom、csv、dart、dockerfile、gowork、jjdescription、ledger、
    llvm、move、opencl、pug、spicedb、werk；
  - 改记 **Apache-2.0**（4）：cel、gn（原 ISC）、quint、yara（原 MIT）；
  - hoon → **BSD-3-Clause**；slisp → **BSD-2-Clause**；perl → **Artistic-2.0**；
    fennel → **CC0-1.0**；hosts、passwd → **Unlicense**；elvish → **0BSD**；
  - ptx：维持 **MIT**，notes 记「无 LICENSE 文件，README `## License` 明示 MIT，canonical 全文兜底」。
- 0BSD 处置：`canonical-license-map.mjs` 已有 `0BSD → 0BSD.txt`，canonical 全文在位；
  0BSD 属宽松许可（与 ISC 同族、无署名要求），作为 core grammar 审计裁决允许项，在
  spec §5.1 审计表与 policy notes 留痕（运行时依赖允许清单 `ALLOWED_RUNTIME_LICENSES`
  不变——那是 JS/Rust 依赖政策，与 grammar policy 分属两面）。
- 预期生成结果：重跑 `node tools/grammar-builder/gen-licenses.mjs` 后 `licenseMismatch`
  30 → 5（剩余 jq/spade/slint/nginx 4 条 gpl + ptx 1 条 README-only）；26 条中改记后的
  canonical 伴生全文与 `LICENSE-canonical.txt` 消失（正文即全文），`declaredLicense`
  字段仍保留原声明（留痕）。若出现新 mismatch 即视为审计错误，修正后重跑。
- 文档同步：`docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md`
  §5.1 审计裁决补审计记录（26 条改记表 + 0BSD/README-only 说明）；`tools/grammar-builder/README.md`
  若引用了 mismatch 数或 ISC 声明列表则同步；`tools/grammar-builder/test/gen-licenses.test.ts`
  如有对真实 policy 的 license 断言则同步（合成 fixture 不受影响）。
- 验证：worktree 内 `VV_GRAMMAR_SOURCES` 指向可达 grammar 源树（本机主检出
  `tools/grammar-builder/out/grammars`）跑 `gen-licenses.mjs` 复核统计；相关 vitest 及
  `check-notices --strict` 复跑。

## 6. 文档同步清单

- `docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md`：§5.1
  审计补记；§5.3(2) 实现状态说明（如需要）。
- `tools/grammar-builder/README.md`、`tools/release-assets/*` 注释、`tools/license-bundle`
  头注、`tools/check-notices` 头注、`apps/vscode` 相关注释。
- `apps/vscode/scripts/collect-assets.d.mts`、`tools/*.d.mts`（如有）。
- `docs/release-license-runbook.md`：如列出 `check-notices` 调用面/数量，补 `--check-bundle`。

## 7. 验证与测试矩阵

- 单测（vitest）：`apps/vscode/test/{remoteAssets,webviewPanel,protocol,variantBuild}.test.ts`；
  `tools/license-bundle/test/license-bundle.test.ts`；`tools/check-notices/test/check-notices.test.ts`；
  `tools/release-assets/test/check-release-gates.test.ts`；`tools/check-release-wiring/test/`；
  `tools/grammar-builder/test/gen-licenses.test.ts`。
- Rust：`cargo test --manifest-path server/Cargo.toml -p vviewer-grammar-lib`（含既有注册数
  测试）；新增 bin `cargo build -p vviewer-grammar-lib --bin effective-languages` 手动跑通。
- 工具实跑：`node tools/license-bundle/license-bundle.mjs --out /tmp/...`（含多版本 JS 真实
  lockfile 验证）；`check-notices --check-bundle` 对真实 web build 产物；
  `check-release-gates` 对真实/构造 release-dir；`gen-licenses.mjs` 对真实 grammar 源。
- 静态门：web/apps/vscode/tools typecheck、ESLint、`check-release-wiring`、
  `check-workflow-schema`。
- CI：新增 rust-licenses job 与各 `--check-bundle` 步通过；e2e-prep-server 的
  effective-languages 步产出与 CMP-01/2 断言通过。

## 8. 留给实现者的裁量

- 归档解析器的边界（zip64 支持深度、PAX 记录解析细节、成员名前缀规范化）以「常见
  GitHub Release 产物可解析 + 损坏输入 fail-closed」为准；不追求完整 POSIX 归档兼容。
- COPYRIGHT 文本精确措辞与「真实版权行」过滤词表可在实现中以真实 bundle 全量跑通为准
  微调（验收口径：现有 JS 闭包 209 条与 Rust 闭包全量条目全部通过——缺真实版权行的条目
  经含 `Author:` 或 `Upstream repository:` 的 COPYRIGHT 补齐，Markdown 前缀不误杀）。
- `remote-grammars` 是否在 `grammar-not-found` 后补推属增强项，若测试/复杂度不合适可
  只保留 ready 推送。
- 26 条 notes 文案措辞统一即可；以 `gen-licenses.mjs` 实跑统计（mismatch=5）为准。
- 任务拆分与提交顺序自定，但每个工作项应独立成 commit 并各自带测试。
