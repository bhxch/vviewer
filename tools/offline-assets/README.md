# tools/offline-assets — 离线资产构建工具

离线（offline）构建期使用：下载并整理 10 个 `@file-viewer/assets-*` 合并树与 7 个允许
本地化的 CDN 图表引擎，供 web / desktop / VSCode offline 变体（Task 13/15 等）消费。
**本工具仅在构建期联网**；单测全部使用本地 fixture tarball 与 mock fetch，不触网。
输出目录不入库（`.gitignore` 与 ESLint `globalIgnores` 均排除 `tools/offline-assets/out/`）。

## 命令

```bash
# foreign 合并树（10 个 @file-viewer/assets-*@3.4.2）
node tools/offline-assets/fetch-foreign-assets.mjs \
  --out tools/offline-assets/out [--work-dir <dir>]

# 允许的 CDN 图表引擎本地化（7 个；排除 bytefield-svg）
node tools/offline-assets/fetch-cdn-engines.mjs --out tools/offline-assets/out
```

两个脚本可共用同一 `--out` 目录，互为幂等：各自只替换自己拥有的输出子目录，并
**合并写入** `<out>/manifest.json` 中的 `foreign` / `engines` 分段（互不覆盖）。写盘采用
staging + 整体替换（manifest 原子写）：失败只清 staging，保留上次成功产物与 manifest 分段；
`--help`/`-h` 打印用法并以退出码 0 结束。

- `--work-dir`（仅 foreign）：持久化 tarball 缓存与解包目录；缺省在系统临时目录建
  临时工作目录，结束后删除。指定 `--work-dir` 时若同名 tarball 已在缓存且校验通过则跳过下载：
  缓存校验对照既有 `manifest.json` 记录的 `tarballSha256`（不一致或 gzip 魔数损坏即重下）；
  tarball 解包前经 `tar -tzf`/`-tvzf` 校验拒绝绝对路径、`..` 路径段与符号/硬链接条目，
  解包带 `--no-same-owner --no-same-permissions`。包规格 `name@version` 必须精确 semver
  （拒绝范围/标签）。
- 依赖：Node ≥ 26（内置 fetch）、系统 `tar`（解 npm tarball）、esbuild（workspace
  依赖，位于 `apps/vscode/node_modules/esbuild`；仅当 +esm 入口含 `/npm/` 依赖导入时
  用于打包单文件）。
- 如所在网络需经代理访问 npm/jsdelivr，按 Node 约定设置 `NODE_USE_ENV_PROXY=1`
  与 `HTTPS_PROXY`（或直接配好网络）。

## 输出布局

```
<out>/
  foreign-assets/
    vendor/**            # @file-viewer/core defaultPath 相对 assets base 根：vendor/docx/… 等
    wasm/**              # assets-data（wasm/data/…）与 assets-typst（wasm/typst/…）
  engines/<id>.mjs       # 7 个单文件自包含 ESM（excalidraw/d2/vega/hpcc/wavedrom/dbml/bpmn）
  licenses/foreign/<短包名>/<LICENSE|NOTICE|…>
  licenses/engines/<id>/<LICENSE|LICENSE.txt|THIRD_PARTY_NOTICES.txt>   # 引擎自身许可
  licenses/engines/<id>/modules/<safePkg>@<ver>/<LICENSE|…>            # 加载的每个 npm 包坐标许可
  manifest.json          # { foreign: {...}, engines: {...} }
```

`manifest.json` 分段字段：

- `foreign.packages[]`：`name` / `shortName` / `version` / `spec` / `tarballUrl` /
  `tarballSha256` / `licenseDir` / `licenseFiles` / `viewerDirs` / `files`（文件数）/
  `bytes` / `sha256`（该包贡献文件的路径+内容合并摘要）；`foreign.totals` 汇总。
- `engines.engines[]`：`id` / `url`（来源 URL）/ `package` / `version` /
  `licensePkg` / `licenseId` / `file` / `sha256` / `bytes` / `selfContained` /
  `bundled` / `moduleCount` / `modules` / `licenseDir` / `licenseSource` /
  `licenseFallbackReason` / `licenseFiles` / `licenseDetails`；`engines.totals` 汇总。
- `engines.engines[].modules[]`（去重排序，含入口包坐标与全部传递包坐标）：
  `pkg` / `version` / `urls`（实际加载的 jsdelivr /npm/ 模块 URL，排序）/ `declaredLicense` /
  `licenseSource`（`package` | `canonical`）/ `licenseFallbackReason` /
  `licenseDir` / `licenseFiles` / `licenseDetails`。

## foreign 合并树

- 包清单与版本钉死：10 个 `@file-viewer/assets-*@3.4.2`，与
  `apps/web/src/lib/foreignAssets.ts` 的 `FOREIGN_ASSET_PACKAGES` 同源同序（单测校验）。
- **合并不止 `viewer/vendor/**`**：实测 `@file-viewer/assets-standard` 等 8 个包在
  `package/viewer/vendor/`，而 `assets-data`（`viewer/wasm/data/`）与 `assets-typst`
  （`viewer/wasm/typst/`）在 `viewer/wasm/`；@file-viewer/core 的 `defaultPath`
  （`vendor/docx/…`、`wasm/data/…`、`wasm/typst/…`）全部相对 assets base 根解析。
  因此工具只合并 `package/viewer/` 下的**全部子目录**并保留相对布局；`viewer/` 根下的
  **普通文件一律不参与合并**（无论清单/元数据如 `file-viewer-asset-pack.json`、
  `flyfish-viewer-assets.json`、`THIRD_PARTY_LICENSES.assets.json`，还是其它文件——运行时
  不经 base 拉取且跨包可能同名）。
- 跨包合并路径冲突 fail-fast（不静默覆盖）；缺 `viewer/` 资产子目录或缺根级
  `LICENSE/NOTICE/COPYING`（`/(?:licen[cs]e|copying|notice)/i`）均抛错且不留下半成品。
- 许可文件只复制包根命中上述正则的文件到 `licenses/foreign/<短包名>/`（保留文件名），
  资产目录内部自带的许可文件随合并树一同保留。

## CDN 引擎本地化

允许集恰好 7 个（`ENGINE_SPECS` 模块加载期硬断言；与
`packages/vviewer-render-diagram/src/markdown/offlineEngines.ts`、
`apps/vscode/scripts/collect-assets.mjs` 的离线引擎 id 集同源，单测校验）：

| id | +esm URL（版本钉死） | 许可 id | 许可来源 |
|---|---|---|---|
| excalidraw | `@excalidraw/utils@0.1.5/+esm` | MIT | canonical 回退 |
| d2 | `@d2lang/d2@0.1.34/+esm` | MPL-2.0 | 包内 `LICENSE.txt` + `THIRD_PARTY_NOTICES.txt` |
| vega | `vega-embed@7.3.0/+esm` | BSD-3-Clause | 包内 `LICENSE` |
| hpcc | `@hpcc-js/wasm-graphviz@1.30.0/+esm` | Apache-2.0 | 包内 `LICENSE` |
| wavedrom | `wavedrom@3.7.0/+esm` | MIT | 包内 `LICENSE` |
| dbml | `@softwaretechnik/dbml-renderer@1.0.31/+esm` | ISC | canonical 回退 |
| bpmn | `bpmn-js@18.31.0/lib/NavigatedViewer.js/+esm` | `SEE LICENSE IN LICENSE`（bpmn.io 自有许可，保留水印） | 包内 `LICENSE` |

### bytefield-svg 排除理由

`bytefield-svg@1.11.0` 为 **EPL-2.0**，不在仓内运行时许可白名单（spec §5.4/§8.1）：
离线主包不内置，离线构建下 bytefield 落既有源码块/kroki 回退；online 保持 CDN 动态
加载（不属分发）。脚本对任何含 `bytefield` 的 id/URL/licensePkg 直接拒绝（含自定义
specs）。

### 自包含校验与依赖图打包

jsdelivr `+esm` 只把 CJS 转为 ESM，**并不总是自包含**：`excalidraw`/`d2`/`hpcc` 的
+esm 是单文件；但 `wavedrom`/`dbml`/`vega`/`bpmn` 的产物保留
`import … from "/npm/<pkg>@<ver>/…/+esm"` 绝对路径导入（浏览器会回源
cdn.jsdelivr.net，离线必挂）。工具流程：

1. 抓取入口 +esm 文本；扫描 ESM 导入说明符（静态 import/export-from 与动态
   `import("…")`）。
2. 无导入 → 自包含，直接落盘（`bundled=false`，`modules=1`）。
3. 仅含 `/npm/` 依赖 → 递归抓取 jsdelivr 依赖图，经 esbuild 打成**单文件 ESM**
   （`bundled=true`，`modules` 为模块数）。
4. 含相对/裸/非 jsdelivr 导入，或打包/落盘后仍残留 import 说明符或
   `https://`/`http://`/协议相对 `//cdn.jsdelivr.net` 字面量 → **fail-fast**（不产出不可离线
   文件）。扫描器不剥注释（fail-closed：块注释内行首 import 片段也按潜在导入处理），支持
   动态 `import("...")` 字面量；不可静态分析的形态由 esbuild 打包后自包含断言兜底。

打包产物保留 esbuild 缺省 `legalComments`（bundle 默认 `eof`）：依赖模块内的
`/*! … */`、`@license` 等版权声明会保留到产物尾部（不再配置 `'none'` 丢弃）。
bundle 图采集实际加载的 `/npm/<pkg>@<ver>/…` 包坐标（按包去重、排序，记录各自
实际 URL）写入 manifest `modules[]`；`moduleCount` 为去重包坐标数（≠ URL 数，多入口
包如 `diagram-js` 有多条子路径 URL）。jsdelivr 依赖重写可能保留版本范围 URL（实测
bpmn 的 `tiny-svg@%5E4.1.4`）：按传递包 package.json 的 `version` 归一实际包坐标并
合并同坐标的 URL，同一坐标只收一份许可。

### 传递依赖许可

对 `modules[]` 中每个包坐标（入口包复用引擎顶层许可结果，不重复抓取；其余逐包）：

1. 抓 `https://cdn.jsdelivr.net/npm/<pkg>@<ver>/package.json` 取声明许可
   （`license` 字符串/对象或 legacy `licenses[]`）。
2. 依次探测 `LICENSE` / `LICENSE.md` / `LICENSE.txt` / `COPYING`（声明
   `SEE LICENSE IN <file>` 时该指定文件优先）；命中则保存包内原文
   （`licenseSource='package'`）。
3. 均 404（无随附许可文件）时，按声明许可映射
   `tools/grammar-builder/canonical-licenses/<SPDX>.txt` 全文写入 `LICENSE`
   （`licenseSource='canonical'`、`licenseFallbackReason='license-file-missing'`）。
4. 缺 `package.json`、无声明许可或声明许可不在 canonical 映射表内 → **fail-fast**
   并点名包坐标/声明值（不静默留空）。

每包许可落 `licenses/engines/<id>/modules/<safePkg>@<ver>/`（scope 的 `/` 归一为 `-`，
如 `scope-name@1.2.3`；入口包同样落一份，根目录仍保留引擎顶层许可以兼容消费面）。

### 许可

- 引擎 URL 的 npm 包坐标（`<pkg>@<ver>`）须与 `licensePkg` 完全一致；`canonicalLicense`
  须为 canonical-licenses 下安全 `.txt` 文件名（拒绝 `/`、`..` 路径穿越）且与 `licenseId`
  的 canonical 映射一致（映射单源 `tools/grammar-builder/canonical-license-map.mjs`）。
- 优先按 `licensePkg` 抓取包内声明的 `licenseFiles`（jsdelivr npm 路径）；任一候选
  抓取失败或内容为空即抛错（fail-fast）。
- `@excalidraw/utils@0.1.5` 与 `@softwaretechnik/dbml-renderer@1.0.31` 的 npm tarball
  实际未随附许可文件（package.json 声明 MIT/ISC）→ 按仓内既有先例
  （`tools/license-bundle` / `gen-licenses`）回退
  `tools/grammar-builder/canonical-licenses/{MIT,ISC}.txt` 全文写入 `LICENSE`，并在
  manifest 记录 `licenseSource='canonical'`、`licenseFallbackReason='license-file-missing'`。

## 测试

```bash
pnpm vitest run tools/offline-assets
```

单测位于 `test/offline-assets.test.ts`（`@vitest-environment node`：纯 Node 工具，
且 jsdom 跨 realm 的 `TextEncoder` 会使 esbuild 启动不变量失败）。用例覆盖：
fixture tarball 解包合并/许可/清单、缺件与冲突抛错、workDir 缓存、CLI 参数错误；
引擎清单 7 个且无 bytefield、默认 7 引擎 mock 抓取与 sha256/许可、缺许可抛错、
bytefield 拒绝、自包含 fail-fast、`/npm/` 依赖图 esbuild 打包与 legalComments 保留、
传递依赖包坐标记录/许可收集/canonical 回退/缺声明与未知许可 fail-fast、
manifest 分段合并。
