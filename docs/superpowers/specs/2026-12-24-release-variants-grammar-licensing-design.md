# 发布形态（联网版 / 离线版）、vsix 进 Release、server grammar 动态库与许可证合规 — 设计

日期：2026-12-24
范围：`.github/workflows/{release,publish-vscode,pages-deploy,ci}.yml`、`tools/grammar-builder/`、
`tools/pack-packages.mjs`、`apps/web`、`apps/vscode`、`apps/desktop`、`server/`、`THIRD_PARTY_NOTICES.md`
状态：设计稿（待批准）

## 1. 意图与动机

当前发布面存在四点不满：

1. **下载的是完整大包，但多数用户联网**：`vviewer-linux-x86_64` 264 MiB、桌面安装包
   50–120 MiB，其中大头是默认 `serve` / 桌面启动根本不用的原生 tree-sitter grammar；
   web/vsix/桌面都内置 lite 34 语言，但用户要的是「联网版小、离线版全」。
2. **VSCode 扩展没有进 GitHub Release**：`publish-vscode.yml` 只把 `.vsix` 放 Actions
   artifact（7 天），商店上传又因 `PUBLISH_GATE` + 缺少 PAT 而搁置；用户下载不到 vsix。
3. **许可证合规有洞**：npm grammar 包（`@bhxch/vviewer-grammars-full` / `p1..p6`）与
   server 二进制/`grammar-wasm.tar.zst` 含 GPL/AGPL/LGPL/EUPL grammar，但只随包附
   `GRAMMAR_LICENSES.md` 汇总表（声明名 + 构建机路径），无许可全文、无版权声明、无对应
   源码；MIT/ISC/BSD/Apache 也缺版权与许可文本；helix MPL-2.0 queries 未声明。Pages
   构建产物也未随附 notices/许可文本；npm 源码包缺 MPL 全文。
4. **server 无法按需瘦身/降级**：grammar 全量静态编进 `vviewer` main，没有语法库时不能
   优雅回退前端解析；主二进制与 grammar 生命周期绑死。
5. **VSCode 扩展功能面落后于 web**：spec H 的 MVP 裁量（计划 2026-11-14-spec-H 裁量 3）
   跳过 archive 渲染器、foreign 20 组、Office 三件套（docx/xlsx/pptx）、diagramFile 文件
   渲染器；另把主题 JSON 精确注入与 `WebviewPanelSerializer` 列为增强/裁量未做。用户要求
   本次设计一并补齐这些「之前漏掉的特性」，不能只补发布形态。

用户拍板的诉求：

- 把 vsix 也挂到 GitHub Release。
- 现有 Release 资产（vsix、web-dist、server、桌面）都分**联网版**与**离线版**：
  联网版默认，直接用网络源 npm 包，下载体积小；离线版**仅挂 Release**，包含除字体以外的
  其他联网内容，方便离线使用。
- 许可证问题要处理：copyleft grammar 做**独立的 GPL grammar 可选包**；参考 Helix 的
  「动态 grammar + 同 Release 附源码」做法。
- server 二进制拆成**主体 + grammar 动态链接库**：找不到库时自动回退前端解析，有语法库时
  Rust 端解析。

## 2. 目标 / 非目标 / 反目标

**目标**

1. GitHub Release 同时提供 online（默认主名）与 offline（`-offline` 后缀）两套资产；
   vsix 的 online/offline 都进 Release。
2. VSCode 商店只发 online 版（`bhxch.vviewer-vscode`，默认）；offline vsix 只挂 Release。
3. online 版不内置 grammar/queries/foreign 资产，运行时走 npm CDN（grammar 沿用
   `@bhxch/vviewer-grammars-*` 拆分包）；offline 版内置**许可允许的**全部联网内容
   （grammar wasm+queries、CDN 图表引擎、web/desktop 的 foreign 资产），字体除外。
4. copyleft grammar 拆入独立可选包 `@bhxch/vviewer-grammars-gpl`（npm + Release 资产），
   配套同 Release 的 source 资产；主体资产（含 server grammar 库）**不包含任何 copyleft
   grammar**。
5. server 主二进制不再静态编 grammar；grammar 拆成独立 cdylib（`libvviewer-grammars`），
   运行时加载；缺失/加载失败不阻止启动，前端自动回退本地 wasm/hljs；库存在时 Rust 端高亮。
6. 许可证履约链完整：所有分发面（npm、GitHub Release、Pages、源码包、vsix、桌面）随附
   版权/许可全文/源码获取方式；CI 门禁防漏。
7. 对已发布旧版本（npm grammar、旧 Release、Pages）给出可执行的补救路径。
8. VSCode 扩展补齐 MVP 漏掉的功能：archive、Office 三件套、foreign 20 组、diagramFile
   文件渲染器、活动主题 JSON 精确注入、`WebviewPanelSerializer`；selector 与渲染器注册
   表由同一注册表派生；online/offline 两版均支持这些功能（资产获取方式不同）。

**非目标**

- 不做字体的离线内置（按用户决定排除；现有本地 katex/seti 字体不属「网络字体」）。
- 不把外部服务（kroki、PlantUML 官方服务器、open-vsx、外链图片）做成离线能力。
- 不改各渲染器功能语义、不改 web 三层 grammar 解析链的核心契约。
- 不做离线版自动下载/自动安装 GPL 可选包；必须用户显式获取。
- 不把 GPL grammar 做成 server 动态库内容（AGPL/LGPL 尤其不进入网络服务）。
- 不改变「online 版离线时可用」的既有降级：hljs/source 块仍兜底。
- VSCode 扩展仍不迁应用壳级形态：目录树、多 tab、全局搜索、设置中心、另存为/挂载
  体系、移动端形态、编辑能力保持非目标（本次补齐的是渲染/主题/面板恢复等特性面的
  遗漏，而非把 VSCode 扩展改造成 web AppShell）。

**反目标（做了就算失败）**

- 主 Apache-2.0 资产（主 grammar npm 包、server 主二进制与 grammar 库、web-dist、vsix、
  桌面安装包）里出现任何 copyleft grammar 的二进制或静态链接。
- 用「只给 GitHub 链接」或只有汇总表的 `GRAMMAR_LICENSES.md` 充当源码/许可义务履行。
- grammar 库缺失导致 server 启动失败或 markdown/diagram 功能一并不可用。
- online vsix 即使没网也白屏/崩溃；必须落 hljs 兜底。

## 3. 现状实读锚点

### 3.1 发布面

| 面 | 锚 |
|---|---|
| Release workflow | `.github/workflows/release.yml`：`publish-npm`（全量+拆分 grammar）、`publish-packages`（8 源码包）、`web`（lite 34）、`server`（all fetch-only 原生 grammar）、`desktop`（sidecar + web-dist，四平台）、`release` 聚合（`needs: [grammar, web, server, desktop, publish-npm, publish-packages]`） |
| 现有 Release 资产 | v0.1.4：`vviewer-linux-x86_64`（261.5 MiB）、`vviewer-web-dist.zip`（21.9 MiB）、`grammar-wasm.tar.zst`（16.4 MiB）、5 个桌面安装包；v0.1.0 仅前三个 |
| VSCode 发布 | `.github/workflows/publish-vscode.yml`：独立于 `release.yml`；`build` 上传 Actions artifact `vscode-extension`（7 天）；`publish-openvsx`/`publish-marketplace` 受 `vars.PUBLISH_GATE == 'on'` 门控且脚本内判 PAT；当前均 skipped |
| 扩展构建 | `apps/vscode/build.mjs` + `apps/vscode/scripts/collect-assets.mjs`：从 `apps/web/static/grammars` 采 lite 34 到 `dist/webview/assets/grammars/`，queries 采 manifest 命中语言；体积门 `check-size.mjs` `<100MB`；本地实测 vsix 9.5 MiB、dist 67 MiB（grammars 47 + queries 0.84 + 其余 ~19） |
| 扩展范围 | `apps/vscode/src/webview/renderers.ts`：code/markdown/html/image/av/pdf/hex/jsonl + generated 兜底；archive/foreign/Office/diagramFile 不装；markdown 图表由 `diagramGate.ts` 控制，`allowRemoteServices` 默认 false；无 foreign 渲染器 |
| 扩展 MVP 遗漏面 | `docs/superpowers/specs/2026-11-12-vscode-extension-design.md:21/27/42/52`：foreign 20 组、archive、Office 三件套（docx/xlsx/pptx）、diagramFile 渲染器不在 MVP；主题 JSON 精确注入列为增强；`WebviewPanelSerializer` 裁量未做。web 端完整装配见 `apps/web/src/lib/viewer.ts`：diagramFile（29 型）→ foreign（20 组/122 扩展名）→ 内置（docx/xlsx/pptx/archive 等）；`apps/web/src/lib/foreignRenderers.ts` 与 `foreignWorkerBridge.ts` 是桥接实现锚 |
| 扩展已有 i18n | `apps/vscode/src/i18n/catalogs/{zh-CN,en}.ts` 已预置 `errors.archive.*`/`errors.doc.*`/`errors.foreign.*` 等目录键，渲染面补齐后直接消费 |
| web 解析链 | `apps/web/src/lib/grammarLayers.ts`：同源 → 服务端 → CDN 三层 first-wins；`packages/vviewer-markdown/src/highlightDefault.ts` 默认多基 jsdelivr `@bhxch/vviewer-grammars-full-p1..pN`；queries base 由 grammar base 推导 |
| web 构建 | `release.yml` web job：`setup-grammars(lite)` + `VV_GRAMMAR_CDN` 多基 + `VV_GRAMMAR_PACK_COUNT=6`；Pages（`pages-deploy.yml`）同样 lite 34 |
| 资产体积 | 本地实测：全量 296 wasm 232.3 MiB（lite 34 为 46.4 MiB），queries 5.0 MiB；manifest 301 条 = 296 wasm + 5 无 wasm 缺口（djot/gitcommit/ink/nim/wit）；`/api/build` 全量 web 284 MiB（不含 foreign/引擎） |
| server 构建 | `server/core/build.rs` 静态编译全部 `grammars-manifest.json` 条目（301 行清单），生成 `grammar_entries.rs`；本地 `server/target/release/vviewer` 264 MiB；`native` feature 同时门控 watch/reqwest/comrak/layout-rs/svgbob |
| compute 路由 | `server/src/routes/mod.rs`：`--compute` 同时挂 `/api/compute/{markdown,highlight,diagram}`；`server/core/src/health.rs`：`--compute` 且 native → `capabilities += "compute"` + `computeLanguages` + `diagrams` |
| 前端路由/回退 | `apps/web/src/lib/highlightRouter.ts`、`highlightClient.ts`：`computePolicy` 默认 `auto`；无 `compute` 能力或语言未宣告 → 零远程请求直落本地；auto 远程失败 → 本地回退；显式 remote 抛错卡片；`settings.ts:168` 默认 `auto` |
| 桌面启动 | `apps/desktop/src-tauri/src/main.rs`：spawn sidecar `serve --port … --emit-ready-line --web-dist <resource> --root …`；不传 `--compute` |
| foreign 资产 | `apps/web/src/lib/foreignAssets.ts`：10 个 `@file-viewer/assets-*`，缺省 CDN `assets-standard@3.4.2`；解包合计约 150 MiB（drawing 58.2、typst 37.9、design 30.8、standard 13.0、其余 ~10） |
| CDN 图表引擎 | `packages/vviewer-render-diagram/src/markdown/cdnEngines.ts`：8 个引擎；+esm 实测：excalidraw/utils 19.7 MB、d2 11.5 MB、bytefield-svg 0.84 MB、hpcc 0.82 MB、其余小计 <0.2 MB |
| 许可证现状 | `server/GRAMMAR_LICENSES.md`（301 行汇总表，仅声明名+构建机路径）；`tools/grammar-builder/pack-npm.mjs:46` files 仅 `grammars/queries/GRAMMAR_LICENSES.md`；`packages/vviewer-highlight/assets/LICENSE-README.md`（MPL 声明）；`THIRD_PARTY_NOTICES.md`；`apps/web/src/lib/settings/AboutSection.svelte:32-33` 仅外链 GitHub LICENSE/NOTICES |
| lite 34 许可证 | 全部宽松：typescript/tsx/php/ocaml 实读上游 LICENSE 为 MIT；其余 MIT/ISC/Apache-2.0 |
| 问题 grammar | 审计裁决见 §5.1：manifest 301 条 = 296 wasm + 5 无 wasm 缺口（djot/gitcommit/ink/nim/wit，归 `core`）；`gpl` 11（blueprint、jinja2、jq、hare、drools、vala、spade、gas、prolog、slint、nginx）、`exclude` 1（groovy 未找到）、`core` 289（wasm core 284，含 pod Artistic-2.0、MPL-2.0 ink/inko/nim 与 34 个「见文件」实读放行）；nginx 的 package.json/Cargo.toml 声明 MIT，但 grammar.js `@license GPLv3`、LICENSE.md 为 GPLv3 正文——声明冲突按保守口径归 `gpl` |
| 图表引擎许可 | excalidraw/utils MIT、bpmn-js bpmn.io 自定义许可（MIT 正文+必须保留水印）、vega-embed BSD-3、hpcc Apache-2.0、wavedrom MIT、bytefield-svg **EPL-2.0**（不在仓内白名单）、dbml-renderer ISC、d2 MPL-2.0 |
| Helix 先例 | 仓库不含 grammar 源/产物；`languages.toml` 记 git+rev；release workflow `fetch-grammars` 拉源树 → 各平台编译为 `runtime/grammars/*.so` → 打包前删除 `runtime/grammars/sources`；同 Release 附 `helix-<tag>-source.tar.xz`（25.07.1 为 162.2 MiB，含全部 grammar 源码与 LICENSE）；grammar 作为独立动态库加载，不静态进主二进制 |

## 4. 方案比较与选定

### 4.1 双版本生成形态

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）同一代码库、构建期双变体** | 同一 tag 构建 `online` / `offline` 两个变体（环境变量/构建开关控制内置资产与解析层）；online 保持默认资产名，offline 加 `-offline` 后缀 | 单一源码真相；差异集中在资产清单与解析器开关；缺点 CI 构建时间/矩阵翻倍 |
| B 双分支/双仓库 | 长期维护两份发布配置 | 漂移风险高，违背本仓单源纪律 |
| C 单包 + 运行时下载完整资产包 | online 包内置下载器，offline 用户手动预置 | 离线需额外脚本预置；VSCode/web PWA 缓存机制不统一，仍要两套内容清单；不满足「离线版即下即用」 |

**选定 A**。变体开关由构建期注入（如 `VV_RELEASE_VARIANT=online|offline`），不引入运行时
自动切换（用户想换版本就下载对应资产）。

### 4.2 copyleft grammar 处置

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）独立 GPL 可选包** | 主 grammar 包/主 Release/主二进制剔除 copyleft；copyleft 语言打独立 npm 包 + 同 Release 的二进制/源码资产；履约沿用 Helix「同 Release 附源码」 | 主资产保持 Apache-2.0 干净；GPL 用户需显式下载；源码资产需维护 |
| B 全量内置 + 同 Release 附全部源码 | Helix 原样做法，不拆包 | 主产物仍分发 GPL 代码，同进程加载的组合许可解释风险；不满足用户「独立可选包」选择 |
| C 直接剔除 copyleft 语言 | 所有分发面都不提供 | 最省事，但用户无法获得这些语言高亮；用户已选 A |

**选定 A**。GPL 可选包不自动加载、不进主 Release 资产、不进 server grammar 库。

### 4.3 server grammar 拆分形态

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）独立 cdylib + 运行时加载** | 新 crate 编成 `libvviewer-grammars`（C ABI + JSON），主程序用 `libloading` 按路径加载；缺库/坏库降级 | 符合用户动态库诉求；ABI 需自定并版本化；跨平台命名/打包需处理 |
| B 独立子进程 grammar sidecar | 主程序经 stdio/HTTP 调子进程 | ABI 稳定、崩溃隔离；但不是动态库，多一进程与打包复杂度 |
| C 主二进制保留 lite 静态 + 全量动态库 | 兜底语言更多 | 主体仍大（lite 原生 grammar 约 MB 级/十几 MB），不解决问题 |

**选定 A**。加载失败语义：无库/坏库只告警不阻断启动，前端自动回退；有库即启用 Rust
高亮（详见 §5.6）。

### 4.4 vsix 进 Release

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）build 抽 reusable workflow** | 把 `publish-vscode.yml` 的 build 抽成 `workflow_call`；`release.yml` 的 release job 直接 `needs` 下载 online/offline vsix artifact 并上传 Release；商店上传 job 也挂在 `release.yml`（复用同一 reusable workflow 的 online artifact），门控不变 | 无跨 workflow 竞态，且 online vsix 能拿到 `publish-npm` 解析出的实际 grammar 版本；主发布链可感知 vsix 构建失败；构建逻辑单源 |
| B `publish-vscode.yml` 构建后 `gh release upload` | 独立 workflow 直接往 tag Release 补传 | 存在竞态（vsix 先于 release 建好时失败）；需要轮询重试；两处发布逻辑 |
| C 并入 release.yml 且商店上传一起 | 主链直接管商店 | 违反既有设计「商店上传不挂主发布链成败」 |

**选定 A**。offline vsix 仅进 Release；online vsix 同时进 Release 与商店（门控不变）。

### 4.5 VSCode 漏掉特性的补齐方式

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）复用 web 渲染包与桥接层** | 在 `apps/vscode/src/webview` 装配层按 web 同序安装 `createDiagramFileRenderers`、`createForeignFileRenderers`、`docxRenderer`/`xlsxRenderer`/`pptxRenderer`、`archiveRenderer`；注入 VSCode 版资产 URI/worker 通道与嵌套附件下载通道；补齐主题 JSON 注入与 panel serializer | 渲染语义单源，i18n 目录已备；需补 VSCode 资产通道（asWebviewUri/globalStorage）与 worker 约束 |
| B 为 VSCode 重写一套轻量渲染器 | 只补常用格式 | 语义分叉、维护双份，无法达到「之前漏掉的特性」全补齐 |
| C 只在 offline 版补齐、online 版维持 MVP | 资产自带 | online 默认版功能残缺，与「联网版作默认」矛盾 |

**选定 A**；online/offline 两版功能集一致，差异只在资产是运行时取还是内置。

## 5. 详细设计

### 5.1 许可证分类单一事实源

新增**入库**的 grammar 分发策略文件（建议 `tools/grammar-builder/grammar-policy.json`），
按 grammar 名记录：

```json
{
  "schemaVersion": 1,
  "policies": [
    { "grammar": "rust", "class": "core", "license": "MIT", "licenseFile": "LICENSE", "source": "upstream" },
    { "grammar": "drools", "class": "gpl", "license": "AGPL-3.0-only", "notes": "not for server lib" },
    { "grammar": "groovy", "class": "exclude", "reason": "no license found" }
  ]
}
```

- `class` 三值：`core`（宽松 + MPL + 明确审批通过的其他允许项）、`gpl`（copyleft 可选包）、
  `exclude`（不进入任何分发面）。
- 由 `gen-licenses.mjs` 扩展生成机器可读索引（`license-index.json`）与全文拷贝目录
  `LICENSES/<grammar>/`（上游 LICENSE/COPYING 原文 + 来源 URL + 版权行 + pin commit），
  并强制每个 manifest 语言都有 policy 条目；缺条目即 fail-fast。
- **审计方法与已知项**：34 个「见文件」（含 markdown_inline，实读 LICENSE 为 MIT）+ groovy
  逐个人工/脚本读取许可证文本后归类；未定性的一律 `exclude`（宁缺不错）。MPL-2.0（ink/inko/nim）
  进 `core`。声明与上游许可文件不一致时按更严格口径（保守）归档并留 notes。
- **审计裁决（已执行实读；manifest 301 条 = 296 wasm + 5 无 wasm 缺口 djot/gitcommit/ink/nim/wit，
  全部入 policy）**：
  - `core`（289 个：wasm 集 284 个 + 无 wasm 缺口 5 个 djot/gitcommit/ink/nim/wit——缺口语言
    许可为 MIT/WTFPL/MPL-2.0 均属允许项）：其余全部；其中新增/明确允许：
    - MIT/ISC 见文件已逐条实读确认：ada（MIT）、d（MIT）、elvish（ISC）、fsharp（MIT）、
      hocon（MIT）、jsonnet（MIT）、kcl（MIT）、koka（MIT）、ld（MIT）、markdown（MIT）、
      markdown_inline（MIT）、nearley（MIT）、ocaml/ocaml-interface（MIT）、pem（MIT）、
      php/php-only（MIT）、rpmspec（MIT）、scfg（MIT）、svelte（MIT）、tsx（MIT）、
      typescript（MIT）、typespec（MIT）、varlink（MIT）、xtc（MIT）；ptx（README 明示
      MIT，作者见 Cargo.toml）；
    - CC0-1.0：clojure、janet-simple；Unlicense：fish；
    - Apache-2.0 WITH LLVM-exception：wast、wat（上游 LICENSE 仅 SPDX 单行 → 回退 canonical 全文）；
    - Artistic-2.0：pod（LICENSE 全文随包；未修改，附源码获取说明）。
    - 白名单扩展：在 `THIRD_PARTY_NOTICES.md` 许可政策中登记允许 CC0-1.0、Unlicense、
      Apache-2.0 WITH LLVM-exception、Artistic-2.0（均为宽松/非传染性，逐包含全文）。
  - `gpl`（11 个）：原 7 个 + **gas**（LICENSE/Cargo.toml 为 GPL-3.0）、**prolog**
    （package.json 为 AGPL-3.0-or-later，LICENSE 为 AGPLv3）、**slint**（仓库头声明
    `GPL-3.0-only OR LicenseRef-Slint-Royalty-free-1.1 OR LicenseRef-Slint-commercial`，
    选 GPL-3.0-only 口径；grammar.js 同时 MIT——随包带 GPL-3.0 全文 + 上游 README/MIT
    说明，进 GPL 可选包）、**nginx**（package.json/Cargo.toml 声明 MIT，但 grammar.js 头
    `@license GPLv3` 且 LICENSE.md 为 GPLv3 正文——声明冲突按更严格口径归 gpl，license
    记 GPL-3.0-only，notes 留痕，进 GPL 可选包）。
  - `exclude`（1 个）：**groovy**——Cargo.toml 是未改模板（`tree-sitter-YOUR-LANGUAGE-NAME`、
    license = "MIT" 不构成有效声明），package.json 无 license，仓库无 LICENSE/版权主体 →
    不得分发，引擎回退 hljs。
  - **2026-12-30 许可声明审计（26 条 core 语言按 LICENSE 正文改记）**：实跑
    `gen-licenses` 发现 26 条 core 的 policy 许可与上游 LICENSE 正文不一致（声明字段多为
    ISC），按 LICENSE 正文改记并逐条 notes 留痕：MIT 14（amber、circom、csv、dart、
    dockerfile、gowork、jjdescription、ledger、llvm、move、opencl、pug、spicedb、werk，
    package.json 声明 ISC、Cargo.toml 与 LICENSE 为 MIT）、Apache-2.0 4（cel、gn 原 ISC；
    quint、yara 原 MIT）、其他宽松 6（hoon→BSD-3-Clause、slisp→BSD-2-Clause、
    perl→Artistic-2.0、fennel→CC0-1.0、hosts/passwd→Unlicense，均原 ISC）、0BSD 1
    （elvish：package.json 无 license、Cargo.toml 声明 0BSD、LICENSE 正文 0BSD；0BSD 属
    宽松许可，作为 core 审计裁决允许项进核心，canonical 映射已有 `0BSD.txt`）；
    ptx 无 LICENSE 文件、README「## License」明示 MIT，维持 MIT（canonical 全文兜底）。
    重跑 `gen-licenses` 后 `licenseMismatch` 30 → 5（余 gpl 4 条 jq/spade/slint/nginx + ptx）。
- 策略文件的修改属发布面变更，需评审；CI 以它生成所有变体的清单，不在多个脚本里各写
  一份「排除列表」。

### 5.2 内容清单与 Release 资产矩阵

**内容类别**

| 类别 | online | offline 主包 | GPL 可选包 |
|---|---|---|---|
| core grammar wasm + queries（宽松 + MPL，审计通过） | 运行时从 npm CDN 拉 | 内置全量 | — |
| copyleft grammar（`class=gpl`） | 默认不提供（可选包自配） | 不内置 | 内置（前端 wasm 用途） |
| 本地图表引擎（mermaid/graphviz/nomnoml/svgbob） | 内置 | 内置 | — |
| CDN 图表引擎（8 个中允许的） | 运行时 CDN 动态 import（沿用设置门控） | 内置本地 chunk；**剔除 bytefield-svg（EPL-2.0）** | — |
| foreign 资产（10 个 `@file-viewer/assets-*`） | 运行时 CDN（VSCode host 缓存到 globalStorage） | web/desktop/vsix 内置合并树（VSCode 补齐 foreign 渲染器后同样需要） | — |
| 网络字体预设 | 网络 | 不内置（用户排除） | — |
| 外部服务（kroki/open-vsx/外链图） | 网络/默认关 | 不内置，保持现状 | — |

**GitHub Release 资产命名（同一 tag）**

| 资产 | 说明 |
|---|---|
| `vviewer-linux-x86_64` | server 主体（无 grammar 静态、无 grammar 库），online 默认名 |
| `vviewer-offline-linux-x86_64.tar.zst` | **offline server 单一离线包**：`vviewer` + `libvviewer-grammars.so`（规范名，与可执行同目录）+ `web-dist/`（offline web dist）+ `LICENSES/` + README；解包即用 |
| `libvviewer-grammars-linux-x86_64.so` | 独立发布的 Linux core grammar 动态库（供 online 用户按需自配；offline 包内已含规范名副本） |
| `vviewer-web-dist.zip` | online web dist（无内置 grammar/queries/foreign/引擎） |
| `vviewer-web-dist-offline.zip` | offline web dist（core grammar + queries + 允许的 CDN 引擎 + foreign 资产 + `licenses/`） |
| `vviewer-vscode-<ver>.vsix` | online 扩展（默认；同时上传商店） |
| `vviewer-vscode-offline-<ver>.vsix` | offline 扩展（仅 Release；**独立扩展 ID `bhxch.vviewer-vscode-offline`**；全 core grammar + 允许的图表引擎 + foreign 资产合并树 + licenses） |
| `VViewer_<ver>_<arch>…`（现有 5 类安装包） | online 桌面安装包（瘦 sidecar + online web dist） |
| `VViewer_<ver>_offline_<arch>…` | offline 桌面安装包（含 core grammar 库 + offline web dist） |
| `grammar-wasm-core.tar.zst` | core grammar wasm+queries 全量快照（原 `grammar-wasm.tar.zst` 的替代；不再含 copyleft） |
| `vviewer-grammars-gpl-<ver>.tar.zst` | GPL 可选包（wasm+queries+LICENSES+SOURCE-MANIFEST） |
| `vviewer-grammars-gpl-source-<ver>.tar.zst` | GPL 对应源码（见 §5.5） |
| `vviewer-rust-licenses-<ver>.tar.zst` | Rust crate 许可全文与 manifest（`cargo metadata` 运行时闭包；覆盖 standalone server 主二进制/grammar 库与 desktop 壳；离线 server 包与 desktop 安装包内亦并入 `licenses/rust/`） |

> 命名裁量：online 保持既有资产名（兼容既有文档/脚本）；offline 加 `-offline`。旧的
> `grammar-wasm.tar.zst` 不再产出（`plan-release-assets` / `check-release-gates` 拒绝
> 旧名）；release notes 写明拆分。

**npm 资产**

- `@bhxch/vviewer-grammars-full` + `-p1..pN`：内容缩减为 `class=core` 语言；保持拆包布局
  （`grammars/`、`queries/` 同目录契约不变）；包数由实际装箱重新计算，`VV_NPM_PACKAGE_COUNT`
  与 web 侧 `VV_GRAMMAR_PACK_COUNT`、`check-release-wiring` 同步到新值。
- 新增 `@bhxch/vviewer-grammars-gpl@<ver>`：单包（若体积超门限再拆 `-p1..`），布局同
  `grammars/` + `queries/`，可被自定义 CDN base 消费者指向；不参与默认 web/vsix 语法链。
- 8 个源码包不变名；补充许可文本随包分发（§5.5）。

### 5.3 联网版（online，默认）

**web / desktop / Pages**

- web 构建：不执行 grammar wasm self-build，不落 `apps/web/static/grammars/*.wasm` 与
  `queries` 本地副本（仍需 `gen:sources` 产 languages/themes/扩展名清单）；`VV_GRAMMAR_CDN`
  多基继续注入；三层链的同源层在 online 构建下由构建期开关关闭（避免每次 404 warn）。
- desktop online：sidecar 不编入 grammar 库；web dist 用 online 版；sidecar 启动参数保持
  现状（无 `--compute`）。前端高亮走 CDN 拉 wasm，由浏览器执行。
- Pages：改为部署 online 构建（无 lite 内置）+ 新增 `/licenses/` 静态许可目录（§5.5）；
  PWA 仍缓存访问过的 grammar/queries。

**server online**

- 仅分发 `vviewer-linux-x86_64`（主体）与 online web dist；用户不下载 grammar 库时：
  启动正常，health 无高亮能力，前端全部回落本地 wasm（CDN）或 hljs。

**VSCode online（店铺默认包）**

- 构建不采集 `grammars/` 与 `queries/`（`collect-assets.mjs` 按变体跳过）；不内置 CDN 图表
  引擎。
- 新增**远程 grammar 通道**（host 侧实现，webview 仍走本地 URI 模型）：
  1. 扩展 host 读取构建期注入的 grammar CDN 多基与**解析后的实际 grammar 版本**
     （与 web 同源：由 release.yml 的 `publish-npm` outputs 下发 `version`/`packages`，
     组装 jsdelivr `@bhxch/vviewer-grammars-full-p1..pN@<resolved ver>/grammars/`；不得
     直接假定等于 tag 版本——内容零变化时 `publish-npm` 会复用线上 latest）；
  2. webview 初始化时 host 拉取各 base 的 `manifest.json`（小文件，多基合并）建远端语言表；
     下载不在初始化时批量发生；
  3. **按需触发**：新增协议消息 `ensure-grammar {lang}`（webview 在打开文档检测到语言 /
     首次高亮前发）→ host 定位命中 base，下载该语言 wasm 与 queries 到
     `globalStorageUri/grammars-cache/<cdnVersionKey>/<lang>/`（写临时文件后 rename 原子落盘）
     → 回 `grammar-ready {lang, entry, grammarsBase, queriesBase}`；webview 更新语言表后
     用现有 worker/查询链加载（worker 加载语法不变）；
  4. 缓存失效：`<cdnVersionKey>` = 构建期注入的 grammar CDN 版本（+包清单摘要）；扩展激活
     时清理旧 key 目录；升级版本后自然重建，不混用旧 wasm；
  5. 下载失败/无网/超时 → 该语言落 hljs（现有清单外降级路径），不阻塞打开文档；下次打开
     可重试；
  6. 设置项保持 `vviewer.code.highlightEngine`；远端 CDN 基址由构建期注入，当前不新增
     用户可编辑档位（后续可扩展）。
  7. 同样为 foreign 资产提供按需通道：按打开的 foreign 扩展名映射所需 `assets-*` 包 →
     host 写入 `globalStorageUri/foreign-assets-cache/<pkg>@<ver>/` → 经 `asWebviewUri`
     给出本地 base；下载失败落错误卡。
- CSP 无需放宽到 `connect-src` 外域（下载在 host 侧 Node 完成）；webview 只看本地 URI。
- 图表 CDN 引擎：online 版继续受 `vviewer.diagrams.allowRemoteServices`（默认 false）门控，
  保持既有隐私默认；用户显式开启后动态 import CDN。离线版内置本地引擎不受此门控（§5.4）。
- online 版补齐全部渲染器（§5.8）：archive/Office/diagramFile 的 JS 与 libarchive wasm
  随扩展内置；foreign 资产（10 个 assets 包）经同一 host 下载缓存通道按需取到
  `globalStorageUri/foreign-assets-cache/`，再经 `asWebviewUri` 交给桥接层；读取失败/无网时
  foreign 格式落错误卡/降级，不崩。
- online 版允许为「资产拉取」（grammar + foreign assets）访问网络；kroki/open-vsx/外链图等
  用户可见外联服务仍受各自设置门控，不因 online 版自动放开。

### 5.4 离线版（offline，仅 GitHub Release）

**通用**

- 资产名带 `-offline`；不进入 Marketplace / Open VSX。
- 内置内容 = core grammar wasm+queries（审计通过的宽松 + MPL）全量 + 允许的图表引擎
  （7 个，剔除 EPL bytefield-svg）+ 相应 `LICENSES/`、`THIRD_PARTY_NOTICES.md`、helix MPL
  全文与 `LICENSE-README.md`。
- 不含字体预设、不含外部服务、不含 copyleft grammar（GPL 可选包另下）。

**VSCode offline**

- **独立扩展 ID**：VSIX manifest 的 `name` 由构建期参数化为 `vviewer-vscode-offline`
  （完整 ID `bhxch.vviewer-vscode-offline`，显示名 `VViewer Offline`），避免 Marketplace
  按 `bhxch.vviewer-vscode` 自动更新成 online 版覆盖离线资产；两版共享源码与命令/设置
  命名空间 `vviewer.*`，同一 VSCode 实例同时安装会冲突（自定义编辑器认领重叠）——
  README/Release notes 与安装提示写明二选一。online 仍为 `bhxch.vviewer-vscode`。
- 采全量 core grammar（非 lite 34）+ 对应 queries；`check-size` 对 offline 另设上限
  （先测实际体积；offline 不走 Marketplace，不受 100 MiB 商店上限约束，Release 用户可装）。
- 把 7 个允许的 CDN 图表引擎作为本地模块打进 webview chunk，`diagramGate` 在 offline
  构建下把它们当本地引擎解析（不受 `allowRemoteServices` 限制）；bytefield-svg 离线落
  源码块/kroki 回退（如允许外联）。bpmn-js 输出保留 bpmn.io 水印。
- 采全部 10 个 `@file-viewer/assets-*` 到扩展 resources 的合并树（约 150 MiB 原始）：
  `foreignAssets` 基座指向 `asWebviewUri` 本地资产目录，桥接 worker 资产经本地 URI 加载；
  foreign 20 组在断网下可用。离线 vsix 体积将显著增大（grammar ~232 MiB + foreign
  ~150 MiB + 引擎/代码），作为离线用途接受并在 Release notes 写明。
- archive/Office/diagramFile 渲染器及 libarchive wasm（~1 MiB 级）同 online 版内置。
- GPL 语言离线时回退 hljs；可选包是否支持在 VSCode 内加载列为后续（本期不自动接入）。

**web / desktop offline**

- web dist 内置 `grammars/`（core 全量）+ `queries/`；同源层优先 first-wins，三层链其余层
  仍在（可被用户自定义开关/服务器层覆盖）。
- CDN 图表引擎 7 个本地化（bundled chunks），源码块回退逻辑保持；bytefield 落回退。
- foreign 资产：新增 `asset-installer` 构建步骤，把 10 个 `@file-viewer/assets-*` 合并为
  同源 `/foreign-assets/` 树，`resolveForeignAssetBase` 走同源层（`foreignAssets.ts` 的
  同源预留槽接线）；缺失文件报错卡片照旧。
- 体积预期显著增大（grammar 232 MiB + foreign ~150 MiB + 引擎 ~34 MiB 原始）；zip 压缩
  后数百 MB 量级，作为离线用途接受；release notes 明示体积。
- desktop offline：打包 offline web dist + sidecar + core grammar 动态库（放 sidecar 同目录），
  sidecar 启动即检测到库 → Rust 高亮；安装包按平台加 `offline` 标识。

### 5.5 许可证履约链

**A. core 主体（npm grammar 包、web-dist、vsix、桌面、server 库）**

- 每个发行包内带 `LICENSES/`：
  - `LICENSES/<grammar>/`：上游 LICENSE/COPYING 全文、版权行、来源 URL 与 pin commit；
  - `LICENSES/helix/`：MPL-2.0 全文 + `LICENSE-README.md`（修改声明）；
  - `LICENSES/<engine>/`、`LICENSES/<foreign-pkg>/`（离线包随附）；
  - 顶层 `THIRD_PARTY_NOTICES.md` 更新登记全部 runtime/离线组件。
- npm grammar 包 `package.json`：`files` 增加 `LICENSES/`（与 `GRAMMAR_LICENSES.md` 并存，
  后者改为指向 `LICENSES/` 的索引）；`license` 字段保持 `SEE LICENSE IN …` 并确保指向文件
  在包内；README 说明按语言分别许可。
- 源码包 `@bhxch/vviewer-highlight`：`assets/` 内补 `MPL-2.0.txt`（或 `LICENSES/` 目录）+
  现有 `LICENSE-README.md`；`pack-packages.mjs` 复制逻辑随 `assets/` 整目录自动带上。
- Pages / vsix / web-dist：构建产出根下附 `licenses/`（Pages 可访问 `/licenses/`；
  AboutSection 链接改指向本地 `/licenses/` 或保留 GitHub 链接同时提供本地副本）；e2e 断言
  可访问与内容非空。
- 在线 CDN 动态加载的图表引擎（EPL bytefield 等）不是我们分发，不随包；启用提示页面/
  NOTICE 注明其上游许可。

**B. GPL 可选包（`@bhxch/vviewer-grammars-gpl` + Release 资产）**

- npm 包**同一 tarball**内包含：

  ```text
  grammars/<lang>.wasm
  queries/<lang>/*
  LICENSES/<lang>/LICENSE + COPYRIGHT
  SOURCE/<lang>/                    # 构建所需的 pin commit 源码（整树或裁剪+清单）
  SOURCE/BUILDING.md                # build.mjs、cxx-runtime-shim.cc、tree-sitter-cli/wasi-sdk/binaryen 版本与 flags
  SOURCE-MANIFEST.json              # wasm sha256 ↔ 源码路径 ↔ 上游 URL+commit ↔ 许可证
  THIRD_PARTY_NOTICES.md
  README.md                         # 多许可声明 + 源码获取说明 + AGPL/LGPL/EUPL 特别说明
  ```

  这满足 GPLv3 §6(d)“同一分发渠道等价提供源码”。GPL 语言源码体积小（11 个 gpl 语言整树约
  14.4 MiB 原始），整套随包可接受；`nim` 等非 GPL 不进此包。
- GitHub Release 同一 tag 另附：
  - `vviewer-grammars-gpl-<ver>.tar.zst`：`grammars/` + `queries/` + `LICENSES/` +
    `SOURCE-MANIFEST.json`；
  - `vviewer-grammars-gpl-source-<ver>.tar.zst`：`SOURCE/` + `LICENSES/` +
    `SOURCE-MANIFEST.json`（Helix 同 Release 模式）。`SOURCE/` 必须含生成 wasm 所需的
    全部构建输入：各 grammar pin 源树（或裁剪等价物）+ patches、`tools/grammar-builder/`
    的 `build.mjs`/`gen-sources.mjs`/`gen-licenses.mjs` + `cxx-runtime-shim.cc`、
    tree-sitter-cli/wasi-sdk/binaryen 版本与编译参数、以及 GPL 包 `queries/` 所需 helix
    查询源与 MPL-2.0 全文；CI 以清单校验闭合。
- **MPL-2.0 交付标准（设计裁决）**：MPL-2.0 §3.2 允许以“告知如何获取源码”的方式履约，
  不必像 GPL 那样随包放完整源码树。因此 `ink`/`inko`/`nim`、d2、foreign 传递的
  `@paged-media/introspect-wasm`（取 MPL-2.0 面）等 MPL 组件：随包附 MPL-2.0 全文 +
  版权声明 + **固定不可变上游 commit URL/源码获取说明**（`LICENSES/<comp>/SOURCE-NOTICE`）；
  有修改的文件（helix `solidity/highlights.scm` 补丁等）在仓库生成器与 `LICENSE-README.md`
  标出修改并可从同一 pin + 补丁复现。§2 反目标“只给链接不算履约”收窄为针对
  强 copyleft（GPL/AGPL/LGPL/EUPL），不适用于 MPL-2.0 的法定告知方式。
- 许可证差异处理：
  - **GPL-3.0 / GPL-3.0-or-later / GNU GPL**（blueprint、jinja2、jq、hare、gas、
    slint［按 GPL-3.0-only 口径，附 MIT grammar.js 说明］、nginx［包元数据声明 MIT 但
    grammar.js/LICENSE.md 为 GPLv3，按更严格口径归档］）：GPL 全文 + 源码 + 版权；
    不得加额外限制。声明与上游许可文件不一致的 gpl 语言（jq 声明 GPL-3.0-or-later 而
    LICENSE 为 BSD-3-Clause 文案、spade 声明 EUPL-1.2 而 LICENSE.txt 为 MIT 文案、slint
    上游仅 LICENSES/MIT.txt）按更严格口径归档并随包附 policy 对应许可的 canonical 全文。
  - **AGPLv3**（drools、prolog）：同上 + 网络条款说明；**不进 server 库**；若未来联网服务
    使用须向网络用户提供对应源码（本期不做）。
  - **LGPL-2.1-only**（vala）：LGPL 全文 + 源码；wasm 作为独立文件运行时加载可替换，
    `BUILDING.md` 写明重建/替换方法；**不进 server 库**（避免静态组合重链接义务）。
  - **EUPL-1.2**（spade）：EUPL 全文 + 对应源码（按 EUPL 提供，注明修改）。
  - 其余 copyleft（审计新增）按同原则分别判定，server 库一律只用 `core` 集。
- `class=gpl` 语言不得出现在：主 grammar npm 包、server 主二进制/grammar 库、web-dist、
  vsix、桌面安装包、Pages。CI 以内容扫描断言（见 §6）。
- **GPL 可选包的显式使用路径（用户确认：全客户端支持，默认关闭）**：
  - web（含 offline web-dist）：约定目录/设置项声明本地 GPL 包目录（如 web-dist 同源
    `gpl-grammars/` 或 server 静态挂载路径；online 亦可把自定义 grammar CDN 指向自行托管
    的 GPL 包），用户显式启用后作为额外 grammar 层参与 first-wins 合并；queries 随层。
    注意自定义 grammar CDN 档会替换构建期注入的 core 多基：online 版同源层关闭，须在多基中
    同时保留 core 分包基址（或以 `|` 分隔自托管/服务端层 core + GPL base）；只有 offline
    web-dist（同源层已内建 core）可只填 GPL base。
  - desktop：同 web 机制（资源/用户目录约定或设置），sidecar 提供静态访问；不内置默认包。
  - VSCode：新增设置 `vviewer.code.gplGrammarDir`（默认空=不启用），host 读取该目录下
    解包的 GPL 包 manifest/wasm/queries，经 `asWebviewUri` 交给现有 worker/查询链；不自动
    下载、不自动启用。
  - 启用后该层语言可被高亮；目录缺失/关闭时回退 hljs；设置说明与文档写明 GPL 许可与
    源码资产位置（不复制 GPL 源码进主产物）。

**C. 全量运行时依赖许可全文（用户确认纳入）**

- 目标 6 的「所有分发面随附许可全文」覆盖**全部随产物分发的第三方运行时依赖**，不只是
  grammar/离线资产：
  - JS 侧：从 `pnpm-lock.yaml` / `node_modules` 收集 direct+transitive 运行时依赖的
    LICENSE/NOTICE/COPYING 原文与版权行，产 `LICENSES/js/<pkg>/`；
  - Rust 侧：从 `cargo metadata`（server 主二进制、grammar 库、desktop 壳）收集
    crate LICENSE/NOTICE/COPYING，产 `LICENSES/rust/<crate>/`；
  - 无 LICENSE 文件或许可不在允许清单的依赖：fail-fast 人工裁定，不得静默跳过。
- **允许清单追加 `CDLA-Permissive-2.0`**（裁决）：Rust 运行时闭包中 `webpki-root-certs`
  （rustls 信任根数据）声明 `CDLA-Permissive-2.0`，属宽松数据许可，纳入
  `ALLOWED_RUNTIME_LICENSES`；canonical 全文落
  `tools/grammar-builder/canonical-licenses/CDLA-Permissive-2.0.txt`，`THIRD_PARTY_NOTICES.md`
  政策文案、`gen-licenses.mjs` 映射与 `license-bundle` 单测清单同步。
- **Rust 许可目录的覆盖范围（裁决）**：仅**承载 Rust 二进制产物**的分发面随附
  `licenses/rust/`——包含 `vviewer` sidecar / grammar 库的 offline server 包、desktop
  online/offline 安装包（Tauri 资源内），以及独立 server 主二进制/grammar 库经由
  `vviewer-rust-licenses-<ver>.tar.zst` 资产覆盖；web-dist、vsix、Pages 无 Rust 运行时，
  不设 `rust/` 子目录；npm grammar 包（wasm）与纯 JS 源码包同样不含 `rust/`。JS 侧
  `licenses/js/` 与 grammar/离线资产（引擎/foreign）许可在各自分发面随附；
  `THIRD_PARTY_NOTICES.md` 保留为可读索引并链接/列出对应全文位置。
- `tools/check-notices` 由 warning-only 升级为发版硬门禁，并新增产物内许可覆盖检查
  （对照锁文件/metadata，缺文本或版权行即红）；产物增加数 MB 量级，经体积门记录。

**D. 既有已发布资产补救（用户裁决：新版本完成后由用户执行旧包弃用 + 旧 Release 删除）**

- **npm（弃用，不删除）**：新版本完成并验证后，由用户在 npm 执行 `npm deprecate`，范围 =
  受影响的 grammar 包旧版本（`@bhxch/vviewer-grammars-full` 与 `-p1..-p6` 已发布的
  `0.0.0-stage`/`0.0.0`/`0.1.0`~`0.1.5`），消息指向新拆分版本与 `@bhxch/vviewer-grammars-gpl`。
  只做 deprecate 不下架：npm 发布超 72h 的版本不能 unpublish，且旧 web 构建的 CDN URL
  按版本钉死，保持可下载才不破坏旧客户端；deprecate 只打警告不删包。
- **GitHub Release（删除）**：新版本完成并验证后，由用户删除旧 Release（如
  `gh release delete <tag> --yes`，**不要加 `--cleanup-tag`**，保留 tag 以免破坏源码树
  链接与 About 节 tag 链接的 tree 页；旧 Release 页链接会 404，需确认文档/README 已改指
  新版本）。不再向旧 Release 补传 source 资产，也不创建 v0.1.1/v0.1.2 补救 Release。
  说明：删除 Release 只停止后续分发，不能召回已下载副本；已存在副本的许可义务不因删除
  而消失，但仍按用户裁决执行以收紧暴露面。
- **旧 npm 源码包（`@bhxch/vviewer-*`）**：旧版本不 deprecate（无 copyleft 问题，仅缺
  MPL 全文）；新版本补 `LICENSES/` 后随发版修复，重建说明中记录。
- **Pages**：下一次部署即切换 `/licenses/` 与 online 构建，旧 gh-pages 单提交历史被
  force_orphan 覆盖（无需手工删旧页面）。
- **源码仓库**：补 `MPL-2.0.txt` 与 THIRD_PARTY_NOTICES 更新，不涉及历史移除。

### 5.6 server 主体 + grammar 动态库

**拆分边界**

- 新 crate `server/grammar-lib`（workspace 成员；产物 cdylib）：
  - 承接 `server/core/src/compute/highlight.rs` 的解析实现与 `queries.rs` 的注册表；
  - 自带 build.rs：按 `core` 策略过滤后的 manifest 编译原生 grammar、生成
    `grammar_entries.rs`，queries 三件套仍来自 `packages/vviewer-highlight/assets/queries`；
  - 依赖 `tree-sitter`、`tree-sitter-highlight`、`tree-sitter-language`、`once_cell`、
    `serde`/`serde_json`。
- 主 crate `vviewer` / `vviewer-core`：
  - 移除 tree-sitter 三依赖与 grammar 编译 build.rs；`native` feature 保留
    watch/reqwest/comrak/layout-rs/svgbob（markdown/diagram compute 不受影响）；
  - 保留请求校验、path guard + 8 进制读文件、range 切片语义、LRU 缓存/cacheId、超时
    `spawn_blocking`、HTTP 适配；highlight 文本计算委托给已经加载的 grammar 库；
  - 新增 `GrammarLibHandle`（`libloading::Library` + 函数表）放入 `CoreState`/`AppState`。

**C ABI（版本化）**

```c
uint32_t vv_grammar_abi_version(void);            /* 常量，主程序校验 */
char *vv_grammar_supported_languages(void);       /* JSON 数组字符串，调用方 free */
char *vv_grammar_highlight(const char *req_json); /* 输入 {lang,text,range?} → 紧凑 JSON；错误 JSON envelope */
void vv_grammar_free(char *ptr);                  /* 释放返回字符串 */
```

- 字符串 UTF-8 传入/传出；返回体沿用现有响应结构 `{intervals,captures,baseLine}` 或错误
  `{error:{code,message}}`；内部互斥/无全局可变状态之外的线程安全按现有实现（Highlighter
  每请求构造；Lazy 注册表只读）。
- ABI 版本不匹配/缺符号 → 视同加载失败。

**加载与查找**

- 顺序：CLI `--grammar-lib <path>`（同步补 `--config` TOML 键）→ 环境变量
  `VV_GRAMMAR_LIB` → 可执行文件同目录（Linux 规范名 `libvviewer-grammars.so` /
  macOS `libvviewer-grammars.dylib` / Windows `vviewer-grammars.dll`；同目录同时接受
  Release 独立资产的带平台后缀名回退，如 `libvviewer-grammars-linux-x86_64.so`）。
- 独立 Release 资产只发布 Linux 版（`libvviewer-grammars-linux-x86_64.so`）；macOS/
  Windows 的 grammar 库只随桌面 offline 安装包内嵌（规范名放 sidecar 同目录），不单独上
  Release。
- 启动时尝试加载一次；缺失/失败：记录 info/warn（原因含路径），不返回非零退出码。
- 版本校验通过才启用；启用后 `supported_languages()` 结果缓存为宣告集。

**语义变更（高亮与 `--compute` 解耦）**

- 语法库加载成功 → 自动启用高亮计算：挂载 `POST /api/compute/highlight`，health
  `capabilities` 追加 `compute-highlight`，并给 `computeLanguages`（库返回的排序表）。
- `--compute` 保留，仅控制 markdown/diagram 端点与 `compute` 能力宣告（现状语义不变）。
- 无语法库：不挂 highlight 路由、不宣告 `compute-highlight`、不给 `computeLanguages`；
  `--compute` 下 markdown/diagram 仍正常。
- 这样「有语法库时 Rust 端解析」不依赖额外旗标；桌面 offline 只需把库放到 sidecar 同目录。

**前端能力与回退**

- `capabilities` 解读拆分：
  - 高亮远程能力 = `compute-highlight` 存在，**或** 旧服务端兼容判据
    （`compute` 存在且 `computeLanguages` 为非空数组）；
  - markdown/diagram 远程仍以 `compute` 为准（`computeRouter` 的消费点分别注入各自判定）。
- 无高亮能力 → auto 策略零远程请求直落本地 wasm/hljs（现有 `highlightRouter` 逻辑），
  显式 `remote` 策略在无能力时的既有报错语义保持。
- 有高亮能力但语言不在宣告集 → 同现有 BUG-06c 逻辑本地回退。
- HTTP 404/加载失败在 auto 下仍回退本地并 warn（现有 `routeHighlight` 折叠语义）。

**桌面**

- `resolve_sidecar` 所在目录即 grammar 库查找目录；offline 安装包把库放到 sidecar 旁边
  （Tauri resources/externalBin 具体布局由计划定，保证 `current_exe` 同目录可发现）。
- online 安装包不打包库；sidecar 启动无能力宣告，前端本地解析。

**构建与分发**

- release.yml 新增 `grammar-lib` 构建（目标：linux-x86_64 及桌面三平台/四 triple），
  仅编译 `core` 集；主 server job 不再需要 `setup-grammars(fetch-only)`，只需 gen-sources
  产物（若 core 编译/测试仍需要扩展名清单等）。
- 目标：主二进制从 264 MiB 降到几十 MiB 量级（实施时实测并记录）；grammar 库承载原生
  grammar 体积；offline 总量与原来相当但可拆分下载。

### 5.7 Release / Publish 流水线改造

- **新增 reusable workflow**（如 `.github/workflows/vscode-build.yml`，`workflow_call`）：
  输入 variant（online/offline）、版本、online 用的 grammar CDN 多基/包数（offline 忽略）；
  输出 artifact `vsix-<variant>` 与 dist（体积门/未解析 import 门照跑；offline 体积上限
  单独定）。
- `publish-vscode.yml` 的 build 逻辑迁入 reusable workflow，原独立 tag 触发退役（或仅保留
  手工 dispatch 并自行解析 npm latest——不推荐，存在与 `publish-npm` 竞态）；Open VSX /
  MS Marketplace 上传成为 `release.yml` 的 job（`needs: vscode`），`PUBLISH_GATE` 与 PAT
  守卫不变，只消费 online artifact。
- `release.yml`：
  - `vscode` job：调用 reusable workflow；online `needs: publish-npm`（取
    `needs.publish-npm.outputs.version` 与 `packages` 组装 `VV_GRAMMAR_CDN` 注入构建；
    `vars.NPM_SCOPE` 未配置导致 `publish-npm` 跳过时，online 构建 fail-fast 并报明原因，
    offline 不依赖 `publish-npm` 照跑）；offline 并行。
  - `web` job：matrix online/offline（或两 job）；online 不拉 wasm 源，offline 采 core 全量；
    产物 `web-dist-online` / `web-dist-offline`。
  - `server` job：主二进制（slim）。
  - `grammar-lib` job：按目标构建 core grammar 库；artifact 分平台。
  - `desktop` job：matrix 平台 × variant；online 用 online web dist + 无库；offline 用
    offline web dist + 库；artifact 文件名含 `offline`。
  - `publish-npm` job：打包 core grammar 包（新包数）+ GPL 可选包；内容含 `LICENSES/`
    与（GPL）`SOURCE/`；发布顺序与聚合 hash 门按实际包集更新；`publish-packages` 增加许可
    文本。
  - `release` job `needs` 扩展为全部产物 job（含 `vscode`、`grammar-lib`）；下载 artifact
    后按 §5.2 清单上传；GPL 二进制 + source 同 Release；旧 `grammar-wasm.tar.zst` 停发，
    发 `grammar-wasm-core.tar.zst`。
  - `pages-deploy.yml`：online web 构建 + 复制 `/licenses/`；不再 setup-grammars lite
    wasm（保留 gen-sources 所需步骤），CDN base 注入按 core 包实际包数自解析。
- **content hash / 门禁值同步**：`VV_NPM_PACKAGE_COUNT`、`VV_GRAMMAR_PACK_COUNT`、
  `packages/vviewer-markdown/src/highlightDefault.ts` 的 `GRAMMAR_PACK_COUNT`、
  `tools/check-release-wiring/check-release-wiring.mjs` 一并更新；GPL 包不计入默认 CDN
  包数。

### 5.8 VSCode 扩展补齐遗漏特性

**范围（与 web 端对齐）**

| 特性 | web 锚 | VSCode 改造 | 资产影响 |
|---|---|---|---|
| archive 渲染器 | `vviewer-render-archive`（zip/tar/tar.gz/tgz/tbz2/xz/7z/rar；`configureLibarchive({workerUrl})`） | 安装 `archiveRenderer`；libarchive.js wasm + worker bundle 随扩展打包（`asWebviewUri` worker URL；worker 启动走宿主 blob/本地 URI 现有模式） | 两版均内置（~1 MiB 级）；`LICENSES/libarchive*` |
| Office 三件套（核心简化视图） | `docxRenderer`/`xlsxRenderer`/`pptxRenderer`（`packages/vviewer-render-doc`） | 安装三个渲染器（在 generated 兜底前）；bundled JS chunk | 两版均内置；依赖已登记 THIRD_PARTY_NOTICES |
| foreign 20 组（122 扩展名） | `apps/web/src/lib/foreignRenderers.ts`、`foreignWorkerBridge.ts`、`foreignAssets.ts`；嵌套附件经 `NESTED_ATTACHMENT_STORE` 再分派 | 移植桥接装配到 webview（无 `$app`/DOM anchor 依赖）；资产 base 指向扩展资产 URI（offline）或 host 缓存 URI（online）；worker 资产 URL/`foreignWorkerBridge` 适配 `asWebviewUri`；嵌套附件「下载」走 host `showSaveDialog+writeFile` 消息（替代浏览器 a[download]）；`@file-viewer/core` 基座经 `setDefaultFileViewerAssetBaseUrl` 同源注入 | offline 内置 10 个 assets 包合并树；online host 按需下载缓存；许可登记 `LICENSES/foreign/*` |
| diagramFile 文件渲染器（29 型） | `packages/vviewer-render-text/src/diagramFile.ts`；`viewer.ts` 置顶安装 `createDiagramFileRenderers` | `diagramGate`/`createDiagramFileRenderers` 在 VSCode 装配下接线并**先于** codeRenderer 安装；19 本地引擎（mermaid/graphviz/nomnoml/svgbob）+ CDN 引擎门控沿用；无服务端 `remoteCall`（server 渲染档禁用/落回退） | offline 的允许 CDN 引擎本地化后不依赖外网 |
| 主题 JSON 精确注入 | `packages/vviewer-highlight` 的 `validateVscodeTheme`/`tokenColorsToThemeTable`（MVP 增强项） | host 经 `vscode.extensions.getExtension(activeColorTheme.id)` 读活动主题 JSON（仅文本主题）→ 校验/转换后随 settings/theme 消息下发；失败回落现有 kind 缺省令牌；`onDidChangeActiveColorTheme` 实时重推 | 无新增资产 |
| `WebviewPanelSerializer` | spec H 裁量未做 | 注册 serializer 恢复已打开自定义编辑器 panel；文档路径不存在/已关闭显示占位卡并提示重新打开 | 无新增资产 |
| GPL 可选包本地加载 | GPL 可选包独立分发 | 新增设置 `vviewer.code.gplGrammarDir`（默认空），host 读取解包目录的 manifest/wasm/queries → `asWebviewUri` 注入 worker；在线/离线两版都支持，不自动启用/下载 | 不内置；用户自备 |

- **selector 与注册表单源**：`apps/vscode/scripts/collect-extensions.ts` 用同一注册表跑出
  `contributes.customEditors[].selector`；`renderers.ts` 的 `MVP_RENDERERS`（改名/扩展为
  完整渲染器集）与装配层/生成脚本三处单源守卫继续生效；补齐后 selector 自动覆盖
  archive/Office/foreign/diagramFile 扩展名。
- **i18n**：archive/doc/foreign 错误码目录已预置在 `apps/vscode/src/i18n/catalogs/`；
  新增文案（嵌套附件另存为提示、serializer 占位、主题注入失败等）按 frontend-conventions
  §3 走目录键，不写硬编码。
- **online/offline 行为一致性**：两版渲染器集合相同；差别只在资产来源（内置 vs
  远程获取+缓存），hljs/源码块/错误卡回退语义一致。
- **CSP/worker 约束**：webview 的 `worker-src`/`script-src` 需容纳 worker 加载通道
  （沿用现有 highlight worker 的 fetch→blob 或本地 URI 方案）；外域拉取只在 host 侧发生，
  webview 不放开 `connect-src` 外域白名单（kroki/外链图沿用既有设置与 CSP 例外）。
- **依赖与打包**：`apps/vscode` 新增 `vviewer-render-archive`、`vviewer-render-foreign`
  及 `@file-viewer/*` 渲染器依赖（docx/xlsx/pptx core 与桥接 20 组）；esbuild 对重型
  chunk 保留 dynamic import 拆分，libarchive wasm/worker 与（offline）foreign 资产不进
  主 bundle；`collect-assets.mjs` 按 online/offline 采集对应资源并生成 `LICENSES/` 清单。

### 5.9 文档与 UI 面

- 设置「关于」节：许可链接可指向站点本地 `licenses/`（保留 GitHub 链接亦可）；新增/更新
  online/offline 版本标识与许可说明文案（i18n 按 frontend-conventions 流程）。
- VSCode 设置：远程 grammar CDN 基址（可选）；offline 构建显示本地 grammar；hljs 回退
  状态文案沿用现有。
- README/发布说明：资产表（online/offline/GPL 可选包/source 资产）、体积、许可证与源码
  获取方式、离线使用说明。

## 6. 验收标准与测试

**许可证门禁（CI）**

1. `grammar-policy.json` 覆盖 manifest 每个语言；缺条目 fail-fast；`gpl`/`exclude` 集
   与生成物一致。
2. 任何发布 bundle 内每个 wasm/queries/引擎/foreign 资产都有 `LICENSES/` 条目与全文；
   `SOURCE-MANIFEST.json` 的 wasm sha256 与源码一一对应（GPL 包/Release source 资产）。
3. 内容扫描：core npm 包、server 主二进制、grammar 库、web-dist、vsix、桌面安装包、Pages
   均不含 `gpl` 集 wasm/原生符号；GPL 仅在 GPL 可选 npm 包与 GPL Release 资产出现。
4. Pages 构建产物 `/licenses/` 可访问且含 LICENSE、THIRD_PARTY_NOTICES、grammar 全文、
   helix MPL 全文、JS/Rust 运行时依赖许可全文；vsix/offline 包/桌面/server 产物内同样
   可断言（check-notices 硬门禁对照锁文件/cargo metadata 无缺项）。
4b. GPL 可选包 opt-in：web/desktop 约定目录或设置、VSCode `vviewer.code.gplGrammarDir`
   指向解包 GPL 包后可高亮对应语言；未启用/目录缺失回退 hljs；主产物内容扫描仍不含 GPL。
5. 旧版本 deprecate/补传动作有执行记录（手工/脚本）。

**功能与回退**

6. server：有库 → health 含 `compute-highlight` + 语言表，`POST /api/compute/highlight`
   返回与现实现一致的紧凑响应（golden 对比）；无库 → 启动成功（exit 0）、health 无
   `compute-highlight`/`computeLanguages`、路由 404、`--compute` 的 markdown/diagram 仍可用；
   坏库/ABI 不匹配 → 同样降级 + 日志。
7. 前端：无高亮能力时 auto 零远程请求本地高亮（e2e 断言请求计数）；有库时 status
   `where=remote`；库中途不可用场景走既有回退测试。
8. VSCode online：联网时远端 grammar 可加载（用测试 CDN mock/固定 base），断网时 hljs
   兜底不崩；二次打开命中本地缓存；offline 断网全 core 语言出现本地高亮且无外网请求。
8b. VSCode 补齐特性：archive（zip/tar/7z 等样本可打开/条目可查看）、Office 三件套
   （docx/xlsx/pptx 样本分派到 core 渲染器；foreign 组存在时按 web 同序为内置默认）、
   foreign 20 组代表性扩展名（eml/epub/ofd/typ/drawio/geojson/dicom/midi 等）在 offline
   断网下可渲染、在 online 下经 mock CDN 拉资产后可渲染；diagramFile 29 型中本地引擎
   离线下可渲染、CDN 型在允许外联时走 CDN；主题 JSON 精确注入随活动主题切换生效、非法
   主题回落缺省；`WebviewPanelSerializer` 重新加载窗口后恢复 panel（文件缺失显示占位）；
   selector 与注册表跨文件守卫覆盖新增扩展名；online/offline 渲染器集合一致。
9. web online 无同源 grammar 仍能经 CDN 层高亮；offline 断网同源全量可用、foreign/引擎
   本地可用；bytefield 离线走既有回退。
10. Release 产物清单与命名断言（脚本检查 online/offline/GPL/source/offline-server 包
    资产齐全、大小记录）；offline vsix 可从 Release 直接安装且扩展 ID 为
    `bhxch.vviewer-vscode-offline`，不会被 Marketplace online 自动更新；online vsix 构建
    注入的是 `publish-npm` 解析版本且 CDN URL 实测可达。
11. 既有门禁全绿：lint、typecheck、vitest、web e2e、server e2e、check-release-wiring、
    check-notices（扩展覆盖许可全文）、pack 测试。

**体积/测量**

12. 记录 online/offline 各资产实测字节（vsix、web-dist、server 主二进制、grammar 库、
    桌面安装包、GPL 包含源码），确认 online 相对现状显著减小；按 §8 体积硬门限做 CI
    断言（online vsix ≤ 50 MiB、offline vsix ≤ 500 MiB、online web-dist ≤ 40 MiB、
    offline web-dist ≤ 500 MiB、server 主二进制 ≤ 80 MiB、grammar 库 ≤ 300 MiB、
    offline server 包 ≤ 600 MiB、online 桌面 ≤ 150 MiB/个、offline 桌面 ≤ 600 MiB/个、
    GPL 包含源码 ≤ 50 MiB、单产物许可目录 ≤ 10 MiB）。web-dist 上限按**分发 zip
    字节**计量，展开目录字节同步记录（本地实测：online 展开 46.30 MiB / zip 14.69 MiB；
    offline 展开 465.01 MiB / zip 估算 115.33 MiB）。
13. 补救动作（用户执行）完成记录：受影响 npm grammar 包旧版本 deprecate 清单与结果；
    旧 GitHub Release 删除清单；tag 保留、旧 tag tree 页可访问；文档/README 的下载链接
    均已指向新版本。

## 7. 分阶段实施顺序（供 writing-plans 拆任务）

1. **策略与许可生成**：`grammar-policy.json` + 「见文件」/groovy/nginx 审计；`gen-licenses`
   产全文/索引；`README`/`THIRD_PARTY_NOTICES`/MPL 全文。
2. **npm grammar 拆包**：core 包（含 licenses）+ GPL 可选包（含 source/licenses/manifest）；
   pack-npm 门禁；旧版本 deprecate 脚本/记录。
3. **server 拆分**：grammar-lib crate + C ABI + 主程序 libloading/健康/路由拆分 + 前端
   capabilities 判定 + 测试适配（这是功能风险最大的一批，可先独立落地）。
4. **vsix 进 Release + reusable workflow**：先接 online vsix 进 Release（无变体改造也能
   先落），再接 offline 变体。
5. **VSCode 功能补齐**：archive + Office 三件套 + diagramFile + foreign 20 组（含 VSCode
   资产 URI/worker/嵌套附件通道）+ 主题 JSON 精确注入 + `WebviewPanelSerializer`；
   selector 守卫更新；各格式单测/冒烟（与发布变体解耦，可先行合入）。
6. **web/desktop 双变体与 offline 资产**（含本地 CDN 引擎、foreign 合并树、licenses 目录）。
7. **VSCode online 远程 grammar/foreign 资产通道 + offline 构建**（全 core grammar、
   foreign 资产合并树、允许的引擎本地化）。
8. **Pages 切换 online + licenses**，**旧 Release 补救资产**。
9. **发布链收口与门禁**：release.yml/publish-npm/pages-deploy 全接线、check-release-wiring、
   文档/CHANGELOG、全量 e2e 与一次 dry-run 发布演练。

## 8. 实施裁量与待确认

以下由设计定为默认，实施前用户可改：

1. **bytefield-svg（EPL-2.0）**：离线主包不内置，online 保持 CDN 动态加载（不属分发）；
   bpmn-js 保留水印并加白名单例外。
2. **GPL 可选包形态**：单包 `@bhxch/vviewer-grammars-gpl`（含 GPL/AGPL/LGPL/EUPL 全部
   `class=gpl` 语言，逐语言许可）；Release 二进制/source 双资产；npm 包内嵌 `SOURCE/`。
3. **server 高亮开关**：语法库存在即启用高亮（不要求 `--compute`）；`--compute` 只管
   markdown/diagram；如希望仍显式开关需改。
4. **online vsix 图表 CDN**：仍受 `allowRemoteServices`（默认 false）门控；offline 内置
   本地引擎不受门控。
5. **VSCode 补齐范围**：按 §5.8 补齐 archive/Office/foreign/diagramFile/主题 JSON/
   serializer；应用壳级特性（目录树、多 tab、全局搜索、设置中心、另存为、挂载）仍非目标。
6. **已确认的审阅决策**：全量 JS/Rust 运行时依赖许可全文随产物分发并入门禁；GPL 可选包
   全客户端（web/desktop/VSCode）提供默认关闭的本地加载路径；offline vsix 使用独立扩展
   ID `bhxch.vviewer-vscode-offline`；offline server 以 `vviewer-offline-linux-x86_64.tar.zst`
   单一离线包交付；online vsix 注入 `publish-npm` 解析版本；MPL-2.0 以许可全文+固定
   commit 源码获取说明履约（修改文件附补丁）。
7. **遗留小项已全部裁决**（不再挂待确认）：
   - **「见文件」+ groovy + pod + nginx 归类**：见 §5.1 审计裁决——manifest 301 条 = 296 wasm +
     5 无 wasm 缺口（djot/gitcommit/ink/nim/wit，归 `core`）；`core` 289（wasm core 284；含 CC0/
     Unlicense/LLVM-exception/Artistic-2.0 逐条放行）、`gpl` 11（原 7 + gas/prolog/slint/nginx）、
     `exclude` 1（groovy）。
   - **体积硬门限**（发版 CI 强制，超限即红并回评审改设计；实测值记入 release notes）：
     online vsix ≤ 50 MiB；offline vsix ≤ 500 MiB；online web-dist ≤ 40 MiB；offline
     web-dist ≤ 500 MiB（web-dist 两档按分发 zip 字节计量，展开目录字节同时记录）；
     server 主二进制 ≤ 80 MiB；独立 grammar 库 ≤ 300 MiB；offline
     server 单包 ≤ 600 MiB；online 桌面安装包 ≤ 150 MiB/个；offline 桌面安装包 ≤ 600 MiB/个；
     GPL 可选 npm 包（含源码）≤ 50 MiB；单产物许可全文目录 ≤ 10 MiB。
   - **许可补充裁决**：运行时允许清单追加 `CDLA-Permissive-2.0`（`webpki-root-certs`，
     canonical 全文 + `THIRD_PARTY_NOTICES.md` 登记）；`licenses/rust/` 仅随承载 Rust
     二进制产物的分发面（offline server 包 / desktop 安装包 / 独立
     `vviewer-rust-licenses-<ver>.tar.zst`），web-dist / vsix / Pages 不含 `rust/`
     （详见 §5.5 C）。
   - **旧版本补救**：见 §5.5 D——新版本完成后由**用户**执行：受影响 npm grammar 包旧版本
     `npm deprecate`（不下架）；删除旧 GitHub Release（保留 tag，不加 `--cleanup-tag`）；
     不补传旧 Release source 资产；旧源码包不 deprecate、随新版本修复；旧 Pages 由下一次
     部署覆盖。

## 9. 风险

- **GPL 组合同进程解释风险**：即便可选包独立分发，wasm 加载进同一进程是否构成组合作品
  仍有解释空间。缓解：不进主资产、不默认加载、用户显式获取；需要更强隔离时走独立进程/
  独立组件（本期不做）。
- **离线包体积**：foreign 150 MiB + 全量 grammar 232 MiB + 引擎，web/desktop/vsix offline
  可能数百 MB（VSCode 补齐 foreign 渲染器后 offline vsix 也需内嵌 foreign 资产）；构建/
  下载/解压耗时与 CI 存储上涨，VSCode `Install from VSIX` 大包体验需实测。
- **审计结果不确定**：审计已落地（§5.1）；声明与上游许可文件冲突的 nginx/jq/spade/slint 已按
  更严格口径归档（nginx 归 gpl），后续若发现新的冲突仍须复审分类、core 集可能缩水。
- **ABI/跨平台**：cdylib ABI 版本化与 macOS/Windows 加载路径、Tauri sidecar 布局易错；
  需要单元/集成与 CI 真实加载测试。
- **CDN 依赖**：online vsix/web 首用依赖网络；jsdelivr 不可达时回退 hljs，用户需知。
- **既有旧版本不可改写**：只能 deprecate/补传申请，不能撤回已下载副本。
- **工作流矩阵膨胀**：desktop 平台 × 变体 + vscode 双变体使 release 时长与 runner 成本
  上升。

## 10. 参考

- Helix 发布与 grammar 分发：`.github/workflows/release.yml`（`fetch-grammars` /
  `dist` / `publish`）、`languages.toml`、`book/src/building-from-source.md`。
- 现有设计：`docs/superpowers/specs/2026-11-12-cdn-packages-and-presets-design.md`、
  `docs/superpowers/specs/2026-10-19-multiplatform-release-design.md`、
  `docs/superpowers/specs/2026-11-12-vscode-extension-design.md`、
  `docs/superpowers/specs/2026-12-01-cxx-scanner-wasm-build-design.md`。
- 相关脚本：`tools/grammar-builder/{gen-sources,gen-licenses,build,pack-npm}.mjs`、
  `tools/pack-packages.mjs`、`tools/check-release-wiring/check-release-wiring.mjs`。
