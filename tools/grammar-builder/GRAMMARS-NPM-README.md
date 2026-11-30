# @bhxch/vviewer-grammars-full

vviewer 语法高亮的完整 grammar wasm 资产包：296 语言的 tree-sitter wasm
（tree-sitter-cli 0.27 + 同源 wasi-sdk/binaryen cxx 通道全量自建，免 emcc）+ helix 上游
查询继承 + manifest 清单。与 [web-tree-sitter](https://www.npmjs.com/package/web-tree-sitter)
运行时配套，按 manifest 懒加载；无需安装本包也可经 jsdelivr CDN 直接按版本引用。

## 布局契约

- `grammars/manifest.json` 与 `grammars/*.wasm` **同目录**（CDN base 必须以
  `/grammars/` 结尾）
- `queries/<lang>/{highlights,injections}.scm` 与 `grammars/` 为包根下兄弟目录
  （由 grammar base 推导：`/grammars/` → `/queries/`）
- 门禁口径：全量集 296 语言全自建（manifest 顶层 `source: 'self-built'`，条目级无 `source` 字段；动态等式门禁覆盖 301 全集）

## 拆分子包

jsdelivr 对 npm 包按包准入（150MB 上限），全量包超限即整包 403。发布链因此
同时产出**体积均衡拆分子包** `@bhxch/vviewer-grammars-full-p1..pN`
（first-fit-decreasing 装箱，每包解包体积 ≤50MB；N 随全量集体积定稿）：

- 子包布局与本包同构：`grammars/manifest.json` 仅含本包语言条目 +
  `grammars/*.wasm` 仅本包 wasm + `queries/<lang>/` 仅本包语言目录
- 语言条目与其 wasm、queries 恒落**同一子包**（queries 跟随语言所在子包，
  跨包引用不成立）
- 子包间无共享文件（license 聚合与 README 每包自带一份）

## CDN 引用

全量包：

```text
https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full@<版本>/grammars/
https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full@<版本>/queries/
```

拆分子包（多基 `|` 分隔，逐子包一层 base）：

```text
https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p1@<版本>/grammars/
|https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p2@<版本>/grammars/
|…pN@<版本>/grammars/
```

版本号内嵌于 URL（jsdelivr 精确版本钉死）；manifest 各条目自带 `base` 字段，
客户端按条目 base 解析 wasm 路径。

## 配套运行时

- [`@bhxch/vviewer-highlight`](https://www.npmjs.com/package/@bhxch/vviewer-highlight)：
  web-tree-sitter 高亮引擎 + capture→CSS 绑定核，`TreeSitterEngine.create({
  grammarsBase, queriesBase, runtimeDir })` 直接消费本包资产
- [`@bhxch/vviewer-markdown`](https://www.npmjs.com/package/@bhxch/vviewer-markdown)：
  markdown 完整渲染组合包，默认 grammar 来源即本包的 CDN 地址

## 仓库与许可

- 仓库：[bhxch/vviewer](https://github.com/bhxch/vviewer)，构建管线位于
  `tools/grammar-builder/`
- 许可：见包内 `GRAMMAR_LICENSES.md`（各上游语法仓库许可聚合）
