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

两个脚本可共用同一 `--out` 目录，互为幂等：各自只清理自己拥有的输出子目录，并
**合并写入** `<out>/manifest.json` 中的 `foreign` / `engines` 分段（互不覆盖）。

- `--work-dir`（仅 foreign）：持久化 tarball 缓存与解包目录；缺省在系统临时目录建
  临时工作目录，结束后删除。指定 `--work-dir` 时若同名 tarball 已在缓存则跳过下载。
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
  licenses/engines/<id>/<LICENSE|LICENSE.txt|THIRD_PARTY_NOTICES.txt>
  manifest.json          # { foreign: {...}, engines: {...} }
```

`manifest.json` 分段字段：

- `foreign.packages[]`：`name` / `shortName` / `version` / `spec` / `tarballUrl` /
  `tarballSha256` / `licenseDir` / `licenseFiles` / `viewerDirs` / `files`（文件数）/
  `bytes` / `sha256`（该包贡献文件的路径+内容合并摘要）；`foreign.totals` 汇总。
- `engines.engines[]`：`id` / `url`（来源 URL）/ `package` / `version` /
  `licensePkg` / `licenseId` / `file` / `sha256` / `bytes` / `selfContained` /
  `bundled` / `modules` / `licenseDir` / `licenseSource` / `licenseFallbackReason` /
  `licenseFiles` / `licenseDetails`；`engines.totals` 汇总。

## foreign 合并树

- 包清单与版本钉死：10 个 `@file-viewer/assets-*@3.4.2`，与
  `apps/web/src/lib/foreignAssets.ts` 的 `FOREIGN_ASSET_PACKAGES` 同源同序（单测校验）。
- **合并不止 `viewer/vendor/**`**：实测 `@file-viewer/assets-standard` 等 8 个包在
  `package/viewer/vendor/`，而 `assets-data`（`viewer/wasm/data/`）与 `assets-typst`
  （`viewer/wasm/typst/`）在 `viewer/wasm/`；@file-viewer/core 的 `defaultPath`
  （`vendor/docx/…`、`wasm/data/…`、`wasm/typst/…`）全部相对 assets base 根解析。
  因此工具合并 `package/viewer/` 下的**全部子目录**并保留相对布局，跳过 viewer 根
  的清单/元数据文件（`file-viewer-asset-pack.json`、`flyfish-viewer-assets.json`、
  `THIRD_PARTY_LICENSES.assets.json` 等，运行时不经 base 拉取且跨包同名）。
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
   `https://cdn.jsdelivr.net` 字面量 → **fail-fast**（不产出不可离线文件）。

### 许可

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
bytefield 拒绝、自包含 fail-fast、`/npm/` 依赖图 esbuild 打包、manifest 分段合并。
