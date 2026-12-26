# canonical-licenses

标准许可全文回退目录（入库，不随产物直接分发；产物内由 `gen-licenses.mjs` / `license-bundle.mjs` /
`fetch-cdn-engines.mjs` 复制为 `LICENSE` / `LICENSE-canonical.txt`）。

## 用途与映射

- 上游源树未取、上游 LICENSE 缺失或上游文件仅含 `SPDX-License-Identifier` 单行时，
  `tools/grammar-builder/gen-licenses.mjs` 与 `tools/license-bundle/license-bundle.mjs`
  按 SPDX 标识回退本目录对应全文；`tools/offline-assets/fetch-cdn-engines.mjs` 对未随附
  许可文件的 CDN 引擎/传递依赖使用同一映射。
- SPDX → 文件名映射与表达式别名（`EXPRESSION_ALIASES`）的单一事实源是
  `tools/grammar-builder/canonical-license-map.mjs`；新增映射须同时确认本目录文件存在。
- 复合表达式（`AND`/`OR`）按连接符拆分后分别取全文，产物中以 72 个 `=` 的分隔行拼接；
  `OR` 语义在 `license-bundle` 中优先选择允许清单内且可解析的分支。

## 版权占位符

`MIT.txt`、`ISC.txt`、`MIT-0.txt`、`BSD-2-Clause.txt`、`BSD-3-Clause.txt` 是 SPDX 标准正文，
其中版权行保留通用占位符 `Copyright (c) <year> <copyright holders>`——canonical 回退是
「标准模板全文」，不臆造版权人：

- `gen-licenses.mjs` 在 `server/grammar-licenses/index.json` 中为每条目录记录
  `canonicalCopyrightPlaceholder`（true 表示生效全文含该占位符）与 `upstreamCopyright` /
  `declaredAuthor`（上游许可文件版权行、package.json author/contributors，可得时）；
  `server/GRAMMAR_LICENSES.md` 与 npm 包内 `LICENSES/README.md` 会显式提示占位符。
- 若上游源树可用且提供 LICENSE/COPYING（或 package.json 作者信息），优先使用上游原文/信息；
  GPL 可选包与含源码的发布面另以 `SOURCE/`（pin 源树）与 `COPYRIGHT`/来源 URL+commit 留痕。
- `WTFPL.txt` 为 Version 2, December 2004 标准文本（含 Sam Hocevar 版权行）；
  `0BSD.txt` 使用直引号 `"AS IS"`（与标准文本一致）。

## 文件清单

- `0BSD.txt`、`AGPL-3.0-only.txt`、`Apache-2.0.txt`、`Apache-2.0-WITH-LLVM-exception.txt`、
  `Artistic-2.0.txt`、`BSD-2-Clause.txt`、`BSD-3-Clause.txt`、`BSL-1.0.txt`、`CC0-1.0.txt`、
  `CDLA-Permissive-2.0.txt`、`EUPL-1.2.txt`、`GPL-3.0-only.txt`、`ISC.txt`、
  `LGPL-2.1-only.txt`、`MIT-0.txt`、`MIT.txt`、`MPL-2.0.txt`、`PSF-2.0.txt`、`Unicode-3.0.txt`、
  `Unicode-DFS-2016.txt`、`Unlicense.txt`、`WTFPL.txt`、`Zlib.txt`。
