# @bhxch/vviewer-render-diagram

『图表围栏 → SVG』引擎适配层：30 类图表语言注册表 + 本地 wasm 引擎（mermaid /
@viz-js/viz / nomnoml / katex / svgbob wasm）+ jsdelivr CDN 直链八引擎 + kroki /
PlantUML 官方服务器 URL 编码。自 render-text markdown 管线迁出的渲染器类通用能力。

边界约定：

- **回退链编排不在本包**：local → kroki → official → 错误卡的多级回落由留守的
  render-text pipeline（`pipeline.ts` renderDiagramBlock）编排，本包只负责单引擎
  渲染，失败一律抛错上交（负结果不缓存，可重试）。
- **图表 SVG 净化不在本包**：`sanitizeDiagramFragment` 由留守 pipeline 调用；
  `data-vv-diagram` 选项参数的对端契约是 render-text/pipeline 与
  server/core/src/compute/diagrams.rs。本包对 sanitize 零依赖。
- 全部第三方引擎为动态 import（mermaid/@viz-js/viz/nomnoml/katex/pako 惰性加载），
  对消费方主 bundle 零增量。

## pako 类型面（树内 `@types/pako` 与 pako 3 自带类型并存）

- 本包自用 **pako 3**（`package.json` 的 `pako: ^3.0.3`），其**自带类型**（`pako 3.x` 的
  `dist/*.d.ts`），本仓**未**声明 `@types/pako` 依赖。
- 但树内**仍存在 `@types/pako@2.0.4`**——它来自**上游传递依赖**
  `@file-viewer/renderer-text@3.4.2` 的 `dependencies`（`pnpm-lock.yaml` 的
  `'@file-viewer/renderer-text@3.4.2'` 条目），**不是**本包的依赖。
- 因此 pako 3 的自带类型与 pako-2 的 `@types/pako` 声明**在树内并存**。当前**无冲突**
  （本仓不消费 `@types/pako` 的类型面——本包只 import pako 3 的运行时函数）。
- **不得**用 `pnpm.overrides` 强压 `@types/pako`：会与上游 `renderer-text@3.4.2` 的 pin
  冲突，等于**扩大上游传递依赖面**（登记为「上游传递依赖面扩大」的既有面）。
- 若将来从 `renderer-text` 侧 import pako 类型，需注意拿到的是 **2.x 声明**而运行时是
  **3.0.3**（二者 API 面不同：pako 3 无 default 导出）。

## 安装

```bash
npm install @bhxch/vviewer-render-diagram
```

## 公共导出面（`src/index.ts`）

| 符号 | 说明 |
| --- | --- |
| `DIAGRAM_TYPES` / `DiagramType` | 30 类注册表（kroki v0.33.0 对齐）：id/别名/local 启用集/默认模式/kroki 类型名/高亮语言/engine/多渲染器/officialServer 旗标 |
| `resolveDiagramType(lang)` | fence 语言 → 图表类型（小写归一；空串/非图表语言 null） |
| `createKrokiUrl(host, type, source)` | kroki URL：pako deflate(9) + base64url 无填充，host 尾斜杠归一，pako 惰性 import |
| `createPlantumlUrl(source)` | PlantUML 官方服务器 URL：deflateRaw + 官方自定义 base64 字母表（0-9A-Za-z-_），编码向量已对官方服务器实测锚定 |
| `DEFAULT_KROKI_HOST` / `DEFAULT_PLANTUML_HOST` | 默认服务地址常量 |
| `DiagramMode` | `'local' \| 'kroki' \| 'server' \| 'official' \| 'source'` |
| `renderDiagramEngine(engine, source, opts?)` | 单引擎渲染入口；opts `{ mermaidTheme, renderer, host, offlineEngines }`（renderer=hpcc 走 hpcc 引擎；offlineEngines 见下） |
| `renderMermaidInto(container, source, theme)` | 就地重渲染 mermaid 容器（外观主题联动）；成功 true，失败 false 保留旧图 |
| `MERMAID_THEMES` / `MermaidTheme` | mermaid 原生五值主题枚举（'auto' 由 app 侧解析后注入具体值） |
| `DiagramEngineId` | 引擎 id 联合：mermaid/graphviz/nomnoml/math/svgbob + CDN 八类 |
| `OFFLINE_CDN_ENGINE_IDS` / `OFFLINE_CDN_ENGINE_ALIASES` / `OfflineCdnEngines` / `resolveOfflineEngineUrl` | 离线本地化 CDN 引擎接缝（7 模块引擎：excalidraw/bpmn/vega/hpcc/wavedrom/dbml/d2；别名 `vegalite`→`vega` 共用本地模块；bytefield 无本地映射）：`offlineEngines: true` → `/engines/<id>.mjs`，对象 → 逐引擎 URL（缺键/bytefield 抛 `diagram.offline-engine-unavailable`，不回落 CDN） |

`cdnEngines.ts` 的渲染函数（renderExcalidrawCdn / renderBpmnCdn / renderVegaCdn /
renderGraphvizHpcc / renderWavedromCdn / renderBytefieldCdn / renderDbmlCdn /
renderD2Cdn 与测试注入口 `__setCdnLoaderForTest`）为包内实现细节，不经根导出；
离线配置类型/常量/URL 解析在 `src/markdown/offlineEngines.ts`（包根静态导出，不拉主
chunk）；包内测试以相对引用覆盖。

## CDN 直链隐式依赖面（版本钉死在 `src/markdown/cdnEngines.ts` 代码内）

jsdelivr `+esm` 精确版本运行时拼 URL（`@vite-ignore` 防静态打包），升级需改代码并
同步 `cdnEngines.test.ts` 的精确 URL 断言。当前钉死清单（2026-10-23 实测勘定）：

`@excalidraw/utils@0.1.5`、`bpmn-js@18.31.0`（lib/NavigatedViewer.js 子路径）、
`vega-embed@7.3.0`、`@hpcc-js/wasm-graphviz@1.30.0`、`wavedrom@3.7.0`、
`bytefield-svg@1.11.0`、`@softwaretechnik/dbml-renderer@1.0.31`、`@d2lang/d2@0.1.34`。

## svgbob wasm 构建链（发布前置）

glue（`svgbob_wasm.js` / `svgbob_wasm_bg.wasm`）为构建期产物，不入库（本目录内嵌
.gitignore 排除；根 .gitignore 条目已同步改指本包）；`svgbob_wasm.d.ts`
手写入库保证 typecheck 不依赖构建时序。构建：`pnpm gen:svgbob-wasm`（根脚本）→
`packages/vviewer-render-diagram/tools/build-svgbob-wasm.mjs` → Rust crate
`packages/vviewer-render-diagram/tools/svgbob-wasm`
（svgbob =0.7.6 / wasm-bindgen =0.2.129，release opt-level=s + lto，wasm-opt 有则
-Oz，bindgen --target web）。前置 rust toolchain + wasm32-unknown-unknown target +
wasm-bindgen CLI（脚本三级自供给：PATH → ~/.cache/svgbob → 官方 release 下载）。

发布本包必须前置 gen 并把 js/wasm 产物复制进 dist（pack 脚本职责，同 highlight
assets 先例），故列第二批发布。CI 侧 wasm-bindgen 缓存键
（ci.yml/pages-deploy.yml `hashFiles('packages/vviewer-render-diagram/tools/svgbob-wasm/Cargo.toml')`）
与 rust-cache workspaces 已同步改指本包 crate 路径。

## 测试布局

- `src/markdown/` 同目录同置三件：diagrams.test.ts（注册表/编码往返与官方实锚
  向量）、diagramEngines.test.ts（真渲染 + svgbob wasm fixture 锚）、cdnEngines.test.ts
  （mock loader 精确 URL 断言/finally 收尾/分发委派）。
- `test/mermaidFail.test.ts`：mermaid 真加载失败分支（mock 模块工厂抛错 →
  renderDiagramEngine reject、renderMermaidInto false、负结果不缓存）——承接
  markdownPipeline.mermaidFail.test.ts 随管线留守 render-text 后移交的语义。
- svgbob 真渲染用例缺 gen 产物时 skipIf 兜底；根 vitest include 同时覆盖
  `packages/*/src/**/*.test.ts` 与 `packages/*/test/**/*.test.ts` 两形态。

## 仓库与许可

- 仓库：[bhxch/vviewer](https://github.com/bhxch/vviewer)，源码位于 `packages/vviewer-render-diagram/`
- 许可：Apache-2.0；第三方依赖许可见仓库 `THIRD_PARTY_NOTICES.md`
