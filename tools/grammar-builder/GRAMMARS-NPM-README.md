# vviewer grammar wasm 资产包（core / GPL 可选包）

vviewer 语法高亮的 tree-sitter grammar wasm 资产按许可证分类（单一事实源：
`tools/grammar-builder/grammar-policy.json`）拆分为两套 npm 包：

- **core 包**（`@bhxch/vviewer-grammars-full` 及体积均衡拆分子包 `-p1..-pN`）：仅含
  `class=core` 语言（宽松许可 + MPL-2.0），随包附许可全文；
- **GPL 可选包**（`@bhxch/vviewer-grammars-gpl`）：单包，仅含 `class=gpl` 语言
  （copyleft：GPL/AGPL/LGPL/EUPL），随包附许可全文与对应源码。

两套包均与 [web-tree-sitter](https://www.npmjs.com/package/web-tree-sitter) 运行时配套，
按 manifest 懒加载；无需安装本包也可经 jsdelivr CDN 直接按版本引用。

## 布局契约

- `grammars/manifest.json` 与 `grammars/*.wasm` **同目录**（CDN base 必须以
  `/grammars/` 结尾）
- `queries/<lang>/{highlights,injections}.scm` 与 `grammars/` 为包根下兄弟目录
  （由 grammar base 推导：`/grammars/` → `/queries/`）
- 门禁口径：全量集自建（manifest 顶层 `source: 'self-built'`，条目级无 `source` 字段；
  动态等式门禁覆盖 301 全集）；wasm 集 296（缺口 5 项见仓库 README）

## core 包（`@bhxch/vviewer-grammars-full` / `-p1..-pN`）

```text
package.json
README.md
GRAMMAR_LICENSES.md        # 指向 LICENSES/ 的包内许可索引（仅本包语言）
LICENSES/                  # <grammar>/LICENSE（+ licenseMismatch 的 LICENSE-canonical.txt）与 README.md
THIRD_PARTY_NOTICES.md
LICENSE-README.md          # helix 查询资产 MPL-2.0 修改声明
MPL-2.0.txt
grammars/manifest.json     # 条目统一注入 base:'./'，与 *.wasm 同目录
grammars/*.wasm
queries/                   # core 语言查询资产（供独立消费；客户端不从 CDN 取 queries）
```

- `package.json` `files` 固定白名单：`grammars`、`queries`、`GRAMMAR_LICENSES.md`、
  `LICENSES/`、`THIRD_PARTY_NOTICES.md`、`LICENSE-README.md`、`MPL-2.0.txt`
- `package.json` `license`：`SEE LICENSE IN GRAMMAR_LICENSES.md`（该索引位于包内，指向
  `LICENSES/<grammar>/` 逐语言许可全文）
- core 包不含 `class=gpl` / `class=exclude` 语言（wasm/manifest/queries/许可全文均不泄漏）

### 拆分子包

jsdelivr 对 npm 包按包准入（150MB 上限），全量 core 包超限即整包 403。发布链因此同时
产出**体积均衡拆分子包** `@bhxch/vviewer-grammars-full-p1..pN`
（first-fit-decreasing 装箱，每包解包体积 ≤50MB；N 随 core 集体积定稿）：

- 子包布局与本包同构：`grammars/manifest.json` 仅含本包语言条目 +
  `grammars/*.wasm` 仅本包 wasm + `queries/<lang>/` 仅本包语言目录 +
  `LICENSES/<lang>/` 仅本包语言许可
- 语言条目与其 wasm、queries、许可全文恒落**同一子包**
- 子包间无共享语言载荷（通知/说明/README 每包自带一份）
- 包内 `contentHash` 覆盖除 `package.json` 外的全部文件（长期资产内容寻址，publish 门
  据此跳过零变化发包）

## GPL 可选包（`@bhxch/vviewer-grammars-gpl`）

GPL 可选包为**单包**（不拆分；`VV_NPM_SPLIT` 对 gpl 拒绝）。同一 tarball 内提供对应
源码，满足 GPLv3 §6(d)「同一分发渠道等价提供源码」：

```text
package.json               # license: SEE LICENSE IN LICENSES/README.md
README.md
GRAMMAR_LICENSES.md        # 指向 LICENSES/ 的包内许可索引（仅 gpl 语言）
LICENSES/                  # <grammar>/LICENSE + LICENSE-canonical.txt（mismatch）+ README.md
THIRD_PARTY_NOTICES.md
LICENSE-README.md
MPL-2.0.txt
grammars/manifest.json
grammars/*.wasm
queries/                   # gpl 语言查询资产
SOURCE/
  <lang>/                  # 该语言上游 pin commit 源树整树（构建输入）
  BUILDING.md              # 构建管线路径、tree-sitter-cli/wasi-sdk/binaryen 版本来源与参数
SOURCE-MANIFEST.json       # wasm sha256 ↔ SOURCE/<lang> ↔ 上游 URL/commit ↔ license
```

- `package.json` `files`：core 白名单 + `SOURCE`、`SOURCE-MANIFEST.json`
- `package.json` `license`：`SEE LICENSE IN LICENSES/README.md`（**多许可声明** + 源码获取说明，
  指向 `LICENSES/<grammar>/` 与 `SOURCE/`）
- **按语言分别许可的多许可说明**（实际语言/许可族以 `LICENSES/README.md` 动态分组为准）：
  - **GPL-3.0**：随包附 GPL 全文、版权行/来源信息与 `SOURCE/<grammar>/` 对应源码（GPLv3 §6(d) 同渠道）；
  - **AGPL-3.0**：同上源码义务，并适用 AGPLv3 网络条款说明——若经网络向用户提供修改后的程序，
    须向这些用户提供对应源码；本包当前仅用于前端高亮，不进入 server 库；
  - **LGPL-2.1**：wasm 以独立文件运行时加载、可替换，重建/替换方法见 `SOURCE/BUILDING.md`
    （不进入 server 库，避免静态组合重链接义务）；
  - **EUPL-1.2**：按 EUPL 提供对应源码并注明修改（源码为上游 pin 原样，未修改）；
  - 上游声明与许可文件不一致/非全文（`licenseMismatch`）的语言按更严格口径归档并另附
    canonical 全文 `LICENSES/<grammar>/LICENSE-canonical.txt`；canonical 模板版权占位符说明见
    `LICENSES/README.md`（`<year> <copyright holders>` 不臆造版权人）与 `COPYRIGHT` 留痕。
- `licenseMismatch` 语言（上游许可文本与 policy 许可不一致或非全文）另附
  `LICENSES/<grammar>/LICENSE-canonical.txt` 全文，并在 `LICENSES/README.md` 与
  `SOURCE-MANIFEST.json` 标注
- GPL 可选包不参与默认 web/vsix/桌面安装包/server grammar 库的分发；需要时由用户显式
  启用（例如把自定义 grammar CDN base 指向自行托管的本包，或在客户端设置本地 GPL 包目录）

## CDN 引用

core 全量包：

```text
https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full@<版本>/grammars/
https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full@<版本>/queries/
```

core 拆分子包（多基 `|` 分隔，逐子包一层 base）：

```text
https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p1@<版本>/grammars/
|https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p2@<版本>/grammars/
|…pN@<版本>/grammars/
```

GPL 可选包（单包，显式启用）：

```text
https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-gpl@<版本>/grammars/
```

版本号内嵌于 URL（jsdelivr 精确版本钉死）；manifest 各条目自带 `base` 字段，
客户端按条目 base 解析 wasm 路径。

## 配套运行时

- [`@bhxch/vviewer-highlight`](https://www.npmjs.com/package/@bhxch/vviewer-highlight)：
  web-tree-sitter 高亮引擎 + capture→CSS 绑定核，`TreeSitterEngine.create({
  grammarsBase, queriesBase, runtimeDir })` 直接消费本包资产
- [`@bhxch/vviewer-markdown`](https://www.npmjs.com/package/@bhxch/vviewer-markdown)：
  markdown 完整渲染组合包，默认 grammar 来源即 core 包的 CDN 地址

## 仓库与许可

- 仓库：[bhxch/vviewer](https://github.com/bhxch/vviewer)，构建管线位于
  `tools/grammar-builder/`（`build.mjs` / `gen-sources.mjs` / `gen-licenses.mjs` /
  `grammar-policy.json`）
- 许可：按语言分别许可。逐语言许可全文见包内 `LICENSES/<grammar>/`，索引见
  `GRAMMAR_LICENSES.md`；`LICENSE-README.md` 与 `MPL-2.0.txt` 覆盖 helix 查询资产的
  MPL-2.0 声明与全文；GPL 可选包另在 `LICENSES/README.md` 与 `SOURCE/` 说明对应源码获取
- 上游问题 grammar 的审计裁决与许可分类（core / gpl / exclude）见仓库
  `tools/grammar-builder/grammar-policy.json` 与 `server/grammar-licenses/index.json`
