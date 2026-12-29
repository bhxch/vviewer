# GPL 可选 CAD / 3D 渲染器（方案 A：独立可选包 + 运行期按需加载）设计

日期：2026-12-29
范围：新增 `tools/gpl-renderers-builder/`、`apps/web`（设置 / 加载装配 / i18n / e2e）、
`.github/workflows/release.yml`、`tools/release-assets/`、`tools/web-release-gate.mjs`、
`tools/check-notices/`、`README.md`、`docs/release-license-runbook.md`
状态：设计稿（待批准）

## 1. 意图与动机

- vviewer 对 file-viewer 渲染器的集成（2026-11-04 设计）刻意排除了两条许可红线：
  `@file-viewer/renderer-cad`（AGPL-3.0-only 链）与 `@file-viewer/renderer-3d`
  （`occt-import-js` LGPL-2.1 链）。`.dxf/.dwg/.dwf/.dwfx/.xps` 与 28 个 3D 模型
  扩展名至今未注册（仅 `.gltf` 落 code 文本兜底）。
- 2026-12-24 发布许可批确立了 copyleft 组件的处置先例：**独立可选包 + 同 Release
  附对应源码 + 用户显式获取 + 主资产零 copyleft**。GPL grammar 已按此落地
  （`@bhxch/vviewer-grammars-gpl`、`vviewer-grammars-gpl-<ver>.tar.zst` +
  `-source-` 资产、设置中心 custom base 显式 opt-in）。
- 用户拍板：按方案 A（借鉴上述模式）把 CAD 与 3D 两个渲染器作为**独立可选包**接进来；
  不改主资产许可姿态，不自动下载、不自动加载。本设计给出完整落地形态。

## 2. 目标 / 非目标 / 反目标

**目标**

1. 新增独立可选 npm 包 `@bhxch/vviewer-gpl-renderers@<ver>` 与同 Release 的
   `vviewer-gpl-renderers-<ver>.tar.zst`（运行态 + 许可 + manifest）与
   `vviewer-gpl-renderers-source-<ver>.tar.zst`（对应源码与构建输入）；npm 包内同
   tarball 附 `SOURCE/`（与 GPL grammar 包同款，满足 GPLv3 §6(d) 同渠道履行）。
2. 运行态自包含：ESM 渲染器 bundle（host core 共享）+ CAD/3D 所需 wasm/js 资产
   切片 + 许可全文 + 源码清单。用户解包后自托管为静态目录即可用，不依赖 jsdelivr
   资产 CDN。
3. web / desktop 在设置中心「网络资源」节显式填入可选包目录 URL 后启用（空 = 禁用）；
   保存后刷新页面生效。启用后：
   - `.dxf .dwg .dwf .dwfx .xps` → 渲染器 id `foreign-cad`
   - `.glb .gltf .obj .stl .ply .fbx .dae .3ds .3mf .amf .usd .usda .usdc .usdz
     .kmz .step .stp .iges .igs .ifc .3dm .brep .pcd .wrl .vrml .xyz .vtk .vtp` →
     渲染器 id `foreign-model`
   - 二者走既有 `Renderer` 契约：默认打开方式、open-as、状态栏指示器、错误卡重试、
     嵌套派发、zoom 接线、资产基座切换、跨源 worker 桥全部复用；`.gltf` 原 code
     文本兜底改为 `code` 候选（open-as 仍可切回）。
4. 许可履约链完整：包内 `LICENSES/` 全文、`THIRD_PARTY_NOTICES.md`、
   `SOURCE-MANIFEST.json`、`SOURCE/`（AGPL/GPL/LGPL 组件的对应源码与构建输入），
   主资产零 copyleft 内容；CI 门禁防泄漏、防漏许可、防体积超限。
5. 未启用时行为、体积、首屏请求零变化；启用后失败走既有错误卡不白屏、不死锁。

**非目标**

- 不接 VSCode 扩展（webview 的资产/ESM/本地目录通道独立，另立项；本包设计为可复用，
  将来可加 `vviewer.foreign.gplRenderersDir` 形态）。
- 不启用 renderer-3d 的 geo3d / 完整 IFC 入口（只接 `modelRenderer` 插件；
  `.ifc`/`.3dm` 上游 `model.js` 仅走 `explainEngineeringModel` 说明态，非完整渲染）。
- 不把 GPL 可选包放进 online/offline 主资产、Pages、vsix、桌面安装包、server
  grammar 库、PWA precache；不自动下载/安装；不做运行时热切换（须刷新）。
- 不改 vviewer 核心渲染器/调度契约、不改既有 20 组 foreign 渲染器语义。
- 不改 server Rust 端能力。

**反目标（做了就算失败）**

- 任何主分发面（`vviewer-web-dist*.zip`、vsix、桌面安装包、offline server 包、
  grammar 包、Pages）出现 cad/3d 引擎 JS/wasm 或 `gpl-renderers` 许可/资产目录。
- `apps/web` / 根 workspace 的 `package.json` / `pnpm-lock.yaml` 出现 copyleft 渲染器
  依赖（`@file-viewer/renderer-cad|renderer-3d`、`@flyfish-dev/cad-viewer`、
  `dwf-viewer`、`@mlightcad/libredwg-web`、`occt-import-js`）——主仓库安装面保持干净。
- 用「只给 GitHub 链接」或只有汇总表充当对应源码履行；缺 `LICENSES/` 或源码归档。
- 未配置时发起任何可选包网络请求、下载额外 chunk 或改变现有扩展名归属。
- 可选包不可达/畸形/版本不匹配时白屏、主线程挂死，或拖垮其它渲染器。
- manifest 任一渲染器条目缺失/多出/与宿主绑定表不一致时静默按子集启用或只加载一部分：
  manifest 是整包契约，校验失败即整包拒绝（fail-closed），不回落「部分可用」。
- 已认领的扩展名在 manifest 校验失败后静默改走其它渲染器（须由错误卡显式呈现失败）。

## 3. 现状实读锚点（2026-12-29 实测）

### 3.1 既有排除与先例

| 面 | 锚 |
|---|---|
| 排除依据 | `docs/file-viewer/format-package-survey-2026-11-04.md:84-85`（CAD 管线、model 管线均为 ❌/🟡 红线）；`docs/superpowers/specs/2026-11-04-file-viewer-integration-design.md:20-21` |
| GPL grammar 先例 | `README.md:89-112`（获取方式、web/desktop custom base、VSCode `gplGrammarDir`、不随主资产分发）；`tools/grammar-builder/pack-npm.mjs`（GPL 单包布局：`LICENSES/` + `SOURCE/` + `SOURCE-MANIFEST.json`）；`tools/grammar-builder/GRAMMARS-NPM-README.md` |
| GPL 发布链 | `.github/workflows/release.yml` `grammar-assets` job（46-139）与 `publish-npm` GPL 步骤（640-724）；`tools/release-assets/plan-release-assets.mjs`（四类资产，当前 21 件：core 11 / offline 8 / gpl 1 / gpl-source 1）；`tools/release-assets/check-release-gates.mjs`（`--gpl-dir`、`gplPackage: 50MiB`） |
| 许可全文源 | `tools/grammar-builder/canonical-licenses/` 已含 `AGPL-3.0-only.txt`、`GPL-3.0-only.txt`、`LGPL-2.1-only.txt`、`Apache-2.0.txt`、`MIT.txt`、`ISC.txt` 等 |

### 3.2 既有 foreign 渲染器架构（复用面）

| 面 | 锚 |
|---|---|
| 组装配 | `apps/web/src/lib/foreignRenderers.ts:399-548`（`FOREIGN_GROUPS`，20 组）；`:610` `createForeignFileRenderers`；`:285-306` `FOREIGN_GROUP_ASSET_PACKAGE`（组→资产包）；`:332-353` `FOREIGN_LABEL_KEYS`（label 经 getter 现 `t()`） |
| 挂载 | `foreignRenderers.ts:176-255` `pluginMount`：懒加载 `@file-viewer/core` + 插件 → `createRendererRegistry(definitions)` + `createFileViewerRendererDispatcher({ registry, handlers })`；`:151-155` `setDefaultFileViewerAssetBaseUrl` 全局基座；`:157-174` 顶层 mount 串行队列 `mountQueueTail`（基座切换跨 await 交叉防护）；`:229-241` zoom 接线与基座恢复；`:133-149` 装配级基座快照 |
| 资产解析 | `apps/web/src/lib/foreignAssets.ts:29-44`（10 个 assets 包、`FOREIGN_ASSETS_CDN_DEFAULT`）；`:60-126` 三层链（env → 同源 → 运行时覆写 → 缺省 CDN）与 per-package 基座派生 |
| 桥接 | `packages/vviewer-render-foreign/src/bridge.ts` `wrapFileViewerRenderer`（`streaming: false`，全量字节）；`apps/web/src/lib/foreignWorkerBridge.ts`（跨源 Worker blob 引导桥，`AppShell.svelte:4` 模块级导入） |
| 装配序 | `apps/web/src/lib/viewer.ts:395` diagram install → `:445` foreign 20 组 install → `:446` `codeRenderer` → 其它内置 → `:462` `installFallbackExtensions('code', GENERATED_EXTENSIONS)`；`registry.install` 冲突即抛（`packages/vviewer-core/src/registry/registry.ts`），`installFallbackExtensions` 只补空位 |
| 当前归属 | `GENERATED_EXTENSIONS` 含 `gltf`（唯一与本次 33 扩展名交集）；其余 32 个未注册（dispatcher 对无 owner 走探测链，`dispatcher.ts:529`）；`codeRenderer.altExtensions = ['csv']` |
| 设置面 | `apps/web/src/lib/stores/settings.ts:174` `DEFAULTS.cdn`、`:333-345` cdn 归一（形态校验失败归空串）；`apps/web/src/lib/settingsDraft.ts:283-310` 白名单镜像校验；`apps/web/src/lib/settings/CdnSection.svelte`（draft + touch 三层纪律，`.vv-settings-note[role=status]` / `.vv-settings-hint`）；`SettingsCenter.svelte:70-86` 组注册表；`apps/web/src/lib/cdnProfiles.ts`（校验纯函数先例） |

### 3.3 上游包与资产（与宿主 `@file-viewer/core@3.4.2` 对齐）

`apps/web/package.json:33` 钉 `@file-viewer/core`、`@file-viewer/renderer-*` 为 `3.4.2`。

| 对象 | 版本 / 许可（npm 实查 + 上游包内文件） | 说明 |
|---|---|---|
| `@file-viewer/renderer-cad` | `3.4.2` Apache-2.0 | 依赖 `@flyfish-dev/cad-viewer@0.8.5`；`dist/index.js` 导出 `cadRenderer`（`definitions` 取自 core `DEFAULT_RENDERER_DEFINITIONS` 的 `cad`，handler 懒 `import('./cad.js')`） |
| `@flyfish-dev/cad-viewer` | `0.8.5` **AGPL-3.0-only** | 依赖 `dwf-viewer ^0.6.8`、`@mlightcad/libredwg-web 0.7.9`、`dxf-parser`（MIT）、`@mlightcad/shx-parser`（MIT）；`cad.js` 静态 import `@flyfish-dev/cad-viewer`、`@file-viewer/core`、`@file-viewer/core/assets` |
| `dwf-viewer` | `0.6.8` **AGPL-3.0-only** | 上游对应源码通知按 `0.6.8` 钉 commit `274e7c86…` |
| `@mlightcad/libredwg-web` | `0.7.9` **GPL-3.0** | 通知按 `0.7.9` 钉 commit `b70b5573…` |
| `@file-viewer/renderer-3d` | `3.4.2` Apache-2.0 | 依赖 `three ^0.187.0`（MIT）、`@file-viewer/geometry-engine@3.4.2`；`dist/index.js` 导出 `modelRenderer`；`model.js` 懒 `import('three/addons/loaders/*.js')`，import 图不含 geo3d / ifc worker 面 |
| `@file-viewer/geometry-engine` | `3.4.2` Apache-2.0 | 依赖 `occt-import-js@0.0.23`；`dist/vendor/occt.cjs`（esbuild 产物）+ `dist/index.js`；worker 由 `new Worker(options.workerUrl)` 起 |
| `occt-import-js` | `0.0.23` **LGPL-2.1** | npm tarball 自带 wrapper 源码；上游 `assets-model` 通知给 OCCT 源码 pin `Open-Cascade-SAS/OCCT` commit `d2abb6d8…` |
| `@file-viewer/assets-cad` | `3.4.2` Apache-2.0 包体（内含 AGPL/GPL wasm 与通知） | 解包 30,995,740B；core 3.4.2 按 `wasm/cad/0.8.5/`（`DEFAULT_FILE_VIEWER_CAD_RUNTIME_VERSION='0.8.5'`）解析 `dwg-worker.js` / `dwfv-render.wasm` / `libredwg-web.js` / `libredwg-web.wasm`（另有 0.8.0 及无版本别名路径，运行不需要）；包内 `CORRESPONDING_SOURCE_NOTICE.txt` 钉 cad-viewer/dwf-viewer/libredwg-web 与 file-viewer 3.4.2 集成源码 |
| `@file-viewer/assets-model` | `3.4.2` Apache-2.0 包体（内含 LGPL wasm 与通知） | 解包 7,897,444B；core 解析 `wasm/model/{occt-worker.js,occt-import-js.js,occt-import-js.wasm,LICENSE.occt.txt,LICENSE.occt-import-js.txt}`；`CORRESPONDING_SOURCE_NOTICE.txt` 钉 wrapper commit `c2148e54…` 与 OCCT commit `d2abb6d8…` |
| 源码归档体量（实测） | file-viewer 整仓 tar.gz 209MB（只取 `packages/build-support/cad-source-snapshots/3.4.2/` 2.1MB）；cad-viewer 0.23MB；dwf-viewer 17.7MB；libredwg-web 23.6MB；OCCT tar.gz 48.2MB | npm 包内 `SOURCE/` 以**压缩归档**形态保存大件（不再解包），控制包体 |

**core 资产基座语义**：`@file-viewer/core` 与 `@file-viewer/core/assets` 共享同一
`platform/assets.js` 状态（`setDefaultFileViewerAssetBaseUrl`）；CAD 解析路径
`<base>wasm/cad/0.8.5/<file>`，model 解析路径 `<base>wasm/model/<file>`（
`resolveFileViewerCadAssetUrls` / `resolveFileViewerModelAssetUrls`）。

## 4. 方案比较与选定

### 4.1 总体形态（已在对话中选定）

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）独立可选包 + 运行期按需加载** | 新 npm 包 + Release 资产；主应用设置显式配置 base URL 后动态 import；主资产零 copyleft | 与 GPL grammar 先例同构；主资产干净；成本在加载机制/构建链/许可链 |
| B 独立 GPL 构建变体 | 直接把两个包接进 foreign 组再出一版 web 构建 | 工程量小，但整个变体应用含 AGPL 代码，不能作主站/默认资产，违背「主资产干净」 |

**选定 A**。

### 4.2 可选包运行期加载机制

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）预打包 ESM + host core 全局槽静态 shim** | 构建器把上游插件与依赖打成 ESM（保留 code splitting），`@file-viewer/core` 与 `@file-viewer/core/assets` external 成生成的两个相对 shim 文件；shim 从 `globalThis[Symbol.for(...)]` 取宿主已加载的 core 命名空间；宿主先设全局再 `import(entryUrl)` | 只有一份 `@file-viewer/core` 实例（资产基座、zoom provider、i18n 等模块级状态共享，否则 renderer 注册的 zoom provider 宿主看不见、assets base 也不生效）；相对 chunk/动态 import 天然按模块 URL 解析；同源自托管与任意 https 托管都可用；无需 import map；代价是构建器需静态收集 external 导出名并生成 shim，需测试锚 |
| B import map 映射 `@file-viewer/core` → 宿主模块 URL | 运行时注入 import map | 动态 import map 多浏览器支持/时序不稳，宿主 chunk URL 含构建 hash，易碎；否决 |
| C 把 `@file-viewer/core` 打进可选包（各自一份实例） | 零 shim | 模块级状态双份：`setDefaultFileViewerAssetBaseUrl` 设不到可选包那份；可选包注册的 zoom provider/翻译在宿主 core 不可见；主题/资产全错；否决 |
| D 打包成单文件 IIFE（core 作外部 global） | 构建简单 | 无 code splitting：three 各 loader、cad.js 等全首屏载入，包更大；否决 |

**选定 A**。宿主全局槽键（防碰撞、可演进）：
`Symbol.for('vviewer.file-viewer-host-core.v1')` 与
`Symbol.for('vviewer.file-viewer-host-core-assets.v1')`。构建器生成的
`host-core.js` / `host-core-assets.js` 静态 `export const <name> = __host.<name>`
（导出名由构建期扫描 external import 全量收集；缺全局时抛带指引的 Error）。
宿主侧在 import 可选包 entry **之前**写入两个全局槽；两 shim 使用同一宿主模块
实例（宿主侧 `import('@file-viewer/core')` 与 `import('@file-viewer/core/assets')`
在 Vite 打包图中共享同一底层模块）。

### 4.3 资产归属

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）可选包内自带资产切片** | 拷贝 assets-cad 0.8.5 与 assets-model 运行所需文件到包内 `assets/viewer/wasm/...`；挂载时全局基座切到 `<pkgBase>assets/viewer/` | 自包含：一个目录自托管即全离线可用；许可/源码/资产同一包同一 Release；体积计入包门限 |
| B 复用现有 foreign CDN 三层链（assets-cad/assets-model@3.4.2） | 仅打包 JS | 包小，但离线自托管需另配 foreign custom base / 另搬资产；AGPL wasm 源码义务分散到 CDN 包；否决 |

**选定 A**。

### 4.4 设置与生效形态

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）单 URL 字段 + 装配期快照** | 设置中心「网络资源」节新增「GPL 可选渲染器」base URL 输入（空 = 禁用）；装配期读一次；启用即在注册表装 lazy wrapper 渲染器（首渲染时才加载可选包）；保存后刷新页面生效 | 与 foreign 基座快照（`spec C` 切档刷新先例）同语义；注册表非响应式的既有约束零改动 |
| B 运行时热注册 | 应用设置后立即 `registry.install` 并通知各 picker | registry 是普通对象、多处 UI 非响应式；需全网改响应式，风险大；否决 |
| C 仿 cdn 四档枚举（default/unpkg/cn/custom） | 提供预设下拉 | 可选包无默认远端地址（本设计不默认任何 CDN 域名），单 URL 字段即可；否决 |

**选定 A**。

## 5. 详细设计

### 5.1 可选包 `@bhxch/vviewer-gpl-renderers`

**版本**：包版本 = vviewer tag 版本（与 grammar npm 包同口径，去 `v` 前缀）；上游依赖版本钉在
`tools/gpl-renderers-builder/pins.json`，并断言与宿主 `@file-viewer/core` 版本一致（首版 3.4.2）。

**布局**（解包目录 = 自托管目录；设置里的 base URL 指向它，须以 `/` 结尾）：

```text
package.json                  # name/version/license: SEE LICENSE IN LICENSES/README.md/files 白名单/contentHash
README.md                     # 获取、自托管、设置、许可与源码说明
manifest.json                 # 宿主加载契约（见下）
dist/
  cad/index.js + chunks…      # ESM：cadRenderer 插件（含 @file-viewer/renderer-cad 与依赖）
  model/index.js + chunks…    # ESM：modelRenderer 插件（含 renderer-3d/geometry-engine/three 等）
  host-core.js                # 生成 shim：@file-viewer/core → 宿主全局槽
  host-core-assets.js         # 生成 shim：@file-viewer/core/assets → 宿主全局槽
  shared/…                    # 构建器 code-splitting 产物
assets/viewer/wasm/cad/0.8.5/{dwg-worker.js,libredwg-web.js,libredwg-web.wasm,dwfv-render.wasm,LICENSE,GPL-3.0.txt,NOTICE,CORRESPONDING_SOURCE_NOTICE.txt}
assets/viewer/wasm/model/{occt-worker.js,occt-import-js.js,occt-import-js.wasm,LICENSE.occt.txt,LICENSE.occt-import-js.txt,OCCT_LGPL_EXCEPTION.txt,CORRESPONDING_SOURCE_NOTICE.txt}
LICENSES/                     # 全文与索引（canonical 全文 + 上游专属 NOTICE/例外文本）
THIRD_PARTY_NOTICES.md        # 组件/版本/许可/用途/源码引用表
SOURCE-MANIFEST.json          # 每个分发运行态产物（chunk/wasm）sha256 ↔ 源码归档/上游 URL/commit/license
SOURCE/                       # 对应源码（npm 包内必含；Release 另有独立 source tar）
  cad-source-snapshots/3.4.2/ # file-viewer 上游 CAD 集成快照（从整仓归档只取该目录，2.1MB）
  archives/                   # 压缩保存的源码归档：cad-viewer / dwf-viewer / libredwg-web / OCCT / occt-import-js / file-viewer 集成快照（如需）
  build/                      # tools/gpl-renderers-builder 源（pins/build.mjs/入口模板/shim 模板/测试）+ BUILDING.md
```

**`manifest.json`（schemaVersion 1，宿主校验契约）**：

```json
{
  "schemaVersion": 1,
  "coreVersion": "3.4.2",
  "assetsBase": "assets/viewer/",
  "renderers": {
    "cad": {
      "id": "foreign-cad",
      "entry": "dist/cad/index.js",
      "export": "cadRenderer",
      "extensions": ["dxf","dwg","dwf","dwfx","xps"]
    },
    "model": {
      "id": "foreign-model",
      "entry": "dist/model/index.js",
      "export": "modelRenderer",
      "extensions": ["glb","gltf","obj","stl","ply","fbx","dae","3ds","3mf","amf","usd","usda","usdc","usdz","kmz","step","stp","iges","igs","ifc","3dm","brep","pcd","wrl","vrml","xyz","vtk","vtp"]
    }
  }
}
```

- 入口模块 exports：`schemaVersion = 1`、`rendererId`、以及 manifest 指名的插件导出
  （形如上游 `{ id, label, definitions, handlers }`）。**`id` 以宿主绑定表为准**：
  宿主把 manifest 的 `renderers` 键集、每项 `id`/`extensions`/`export` 与自身常量表
  逐字段比对；键集必须**恰好**是 `{cad, model}`（缺失、多出、不一致均整份 manifest
  判非法并拒绝加载，不提供「只启用其中一个」的形态——可选包以成对契约发布与校验）。
  校验在首次命中任一 CAD/3D 扩展名时发生，因此成功加载某一 kind 前已确认整包契约。
- 入口/资源路径仅允许包内相对路径（无 `..`、无 scheme、无前导 `/`）；宿主以
  `new URL(entry, base)` 解析并断言仍在 base 之下。
- 不把 `@file-viewer/core` 版本写成宽松范围：精确匹配宿主构建常量的版本串；不匹配抛
  `errors.gplRenderers.coreMismatch`（提示更新可选包或宿主）。

**构建器 `tools/gpl-renderers-builder/`**（新增，不进入根 pnpm workspace 依赖）：

- `pins.json`（提交入库）：逐包 exact version + integrity（sha512）+ 上游许可；源码归档
  URL + sha256（cad-viewer / dwf-viewer / libredwg-web / occt-import-js / OCCT /
  file-viewer 集成快照）。首版从上游 `assets-cad@3.4.2`、`assets-model@3.4.2` 的
  `CORRESPONDING_SOURCE_NOTICE.txt` 与 renderer 包锁版本抄录，构建时校验：
  - npm tarball integrity 匹配；包 `license` 字段与 pins 预期一致；
  - 每个 copyleft 组件在 pins 中有源码归档且归档 sha256 与上游通知一致；
  - 宿主 `apps/web/package.json` 的 `@file-viewer/core` 版本 == pins 的 core 版本。
- `build.mjs`：`--out <dir> --version <ver> [--registry <url>]`
  1. 把 pins 里的 npm tarball 下载到 `$TMPDIR`（或 `.temp/`）缓存并 sha512 校验后解包
     （不执行任何 install script）；构建全程不改 `pnpm-lock.yaml` / 根 `package.json`。
  2. 用仓库既有 Vite 8（rolldown 内核）程序化构建两个入口（模板在
     `source/entries/cad.js|model.js`：`export { schemaVersion } ...; export { cadRenderer } from '@file-viewer/renderer-cad'`），
     `resolve.alias` 指向解包目录；把 `@file-viewer/core`、`@file-viewer/core/assets`
     external 并重写为生成的相对 shim；输出 ESM + code splitting + minify + 哈希文件名；
     目标浏览器基线同主应用。
  3. 构建后自检：扫描所有输出 chunk 的静态/动态 import 与 `new URL(..., import.meta.url)`
     引用，相对引用必须落在输出目录且文件存在（防 worker/动态 chunk 漏发射）；扫描
     shim 导出名覆盖所有 external import 的命名导出；确认输出 chunk 无内联 wasm/大资产。
  4. 整理资产切片：只拷 `assets-cad@3.4.2/viewer/wasm/cad/0.8.5/*` 与
     `assets-model@3.4.2/viewer/wasm/model/*` 到 `assets/viewer/...`；sha256 写入
     SOURCE-MANIFEST 并断言与 pins 资产包一致（不拷 0.8.0 等别名副本）。
  5. 生成 `LICENSES/`、`THIRD_PARTY_NOTICES.md`、`SOURCE/`、`SOURCE-MANIFEST.json`、
     `manifest.json`、`README.md`；`SOURCE/` 内大件源码以压缩归档保存并附 sha256、
     pin 清单与 `BUILDING.md`（精确工具链/命令/参数，足以从源码重建运行产物）。
  6. 许可校验：copyleft 组件必须同时有 LICENSE 全文 + NOTICE/通知 + SOURCE 归档 +
     SOURCE-MANIFEST 行；宽松组件必须有 LICENSE 全文 + NOTICES 行；未知许可 fail。
- `pack-npm.mjs`（或 `build.mjs --npm`）：写 `package.json`（`files` 白名单等于上节布局、
  `license: "SEE LICENSE IN LICENSES/README.md"`、`contentHash` 覆盖除 package.json 外
  全文件），输出可发布目录（发布时用 staged publishing / OIDC，同 grammar 包）。
- 单测（vitest，fixture 假包，不走网络）：shim 导出名收集、chunk/相对引用自检、
  manifest/内容核对、许可与源码缺失 fail、pins 版本/许可不一致 fail、SOURCE-MANIFEST
  行闭合、contentHash 稳定性。

**体积门限（新分类，进 `RELEASE_SIZE_GATES_MIB` 与 `check-release-gates`）**：
运行态 Release tar ≤ 60 MiB；源码 Release tar ≤ 150 MiB；npm 包解包 ≤ 200 MiB（含
`SOURCE/` 压缩归档）。实测值由首个构建写入 README 参考表；超限即红，不得静默放过。

### 5.2 许可合规清单（随包分发）

| 组件 | 分发形态 | 许可 | 履行物 |
|---|---|---|---|
| `@flyfish-dev/cad-viewer@0.8.5` | 打进 `dist/cad`（JS） | AGPL-3.0-only | LICENSE 全文 + 源码归档 + NOTICE + 保留上游 `CORRESPONDING_SOURCE_NOTICE.txt` |
| `dwf-viewer@0.6.8` | 打进 `dist/cad` | AGPL-3.0-only | 同上 |
| `@mlightcad/libredwg-web@0.7.9` | JS 打进 `dist/cad`；wasm 在 `assets/.../libredwg-web.wasm`（独立文件，可替换） | GPL-3.0 | GPL-3.0 全文 + 源码归档 + NOTICE |
| file-viewer CAD 集成（`renderer-cad@3.4.2` + 快照） | 打进 `dist/cad` | AGPL-3.0 链覆盖集成产物 | 上游 `cad-source-snapshots/3.4.2` 快照 + BUILDING |
| `occt-import-js@0.0.23` | wrapper JS/CJS 打进 `dist/model`；wasm 在 `assets/.../occt-import-js.wasm`（独立可替换，供 LGPL 重新链接） | LGPL-2.1 | LGPL-2.1 全文 + OCCT 例外文本 + wrapper 源码 + OCCT 源码归档（commit `d2abb6d8…`）+ 上游通知 |
| `@file-viewer/renderer-3d@3.4.2`、`geometry-engine@3.4.2` | 打进 `dist/model` | Apache-2.0 | Apache-2.0 全文 + NOTICES |
| `three@0.187.x` 及 loaders、`dxf-parser`、`@mlightcad/shx-parser`、`epsg-index` 等 | 打进 bundle | MIT / ISC / Apache-2.0 等 | 全文 + NOTICES（宽松组件无源码义务，但 SOURCE-MANIFEST 记录版本来源） |

- `THIRD_PARTY_NOTICES.md`（包内）逐组件列：名/版本/许可/用途/源码引用（与主仓
  `THIRD_PARTY_NOTICES.md` 格式同源，构建器从 pins 生成）。
- 主仓 `THIRD_PARTY_NOTICES.md` 不登记可选包组件（它们不在主分发面），只在末尾注记
  「GPL 可选渲染器见包内 LICENSES/SOURCE」，防止误以为主仓依赖。
- 声明口径遵循先前决策：这是工程合规处理（独立可选包 + 同渠道源码 + 显式获取），
  非法律意见；上游通知文件原样保留在 `assets/` 与 `LICENSES/`。

### 5.3 web / desktop 运行时

**新增模块**

1. `apps/web/src/lib/gplRenderersConfig.ts`（纯 `.ts`，无 `$app`/DOM）：
   - `GPL_RENDERERS_DEFAULT_BASE = ''`；
   - `gplRenderersBaseOk(value)`：`''` 合法（禁用）；非空必须为 `https://…/`（含路径，
     无空白/query/hash，或同源绝对路径 `/…/`，非 `//` 协议相对），且以 `/` 结尾；
     拒绝 `javascript:`/`data:`/`blob:` 等 scheme；
   - `normalizeGplRenderersBase(raw)`：trim → 合法保留原值（要求已带尾斜杠）→ 否则 `''`；
   - 宿主绑定表常量：`GPL_RENDERER_SPECS`（id / export / extensions / label key /
     manifest key），与上节 manifest 契约同源（单测锁两端一致）。
2. `apps/web/src/lib/gplRenderers.ts`（装配 + 加载，浏览器侧）：
   - `GPL_LABEL_KEYS`: `foreign-cad` → `viewer.renderer.foreign-cad`；
     `foreign-model` → `viewer.renderer.foreign-model`。
   - `createGplForeignRenderers({ baseUrl, nestedDispatch }): Renderer[]`：
     对 `GPL_RENDERER_SPECS` 逐项用 `wrapFileViewerRenderer({ id, label: '', extensions, mount, nestedDispatch })` 构造，
     label 用 getter 现 `t()`（同 `foreignRenderers.ts:624-631` 形态）。
   - `mount` 走与 20 组共享的挂载核心（见下），带 `prepareHost` 与 `assetBaseFor`。
   - `loadGplPlugin(kind)`：
     1. 先 `await Promise.all([import('@file-viewer/core'), import('@file-viewer/core/assets')])`，
        写入两个 `Symbol.for` 全局槽（每次覆盖为当前模块命名空间对象）；
     2. 取 manifest：`fetch(new URL('manifest.json', base))`（非 2xx / content-type 非 JSON
        视为缺失，抛 `errors.gplRenderers.manifestFailed`），按 base 缓存成功结果；
     3. 校验整份 manifest：`schemaVersion === 1`、`coreVersion === HOST_CORE_VERSION`
        （构建期 define，取自 `apps/web/package.json` 的 `@file-viewer/core` 精确版本）、
        `renderers` 键集恰为 `{cad, model}` 且两项 id/extensions/export 与宿主常量表
        一致（任一项不符 = 整份 manifest 非法，两 kind 均拒绝）、各 entry 为包内相对路径；
     4. 动态 `import(/* @vite-ignore */ entryUrl)`（loader 可注入供单测），校验导出
        `schemaVersion === 1`、`rendererId === id` 与插件形状（`definitions`/`handlers`
        数组）；返回插件对象；
     5. 成功按 base+kind 缓存；失败不写成功缓存。重试语义（浏览器 module map 的事实
        边界）：manifest 是普通 `fetch`，失败可重拉；entry 自身的 import 失败可在重试时
        用 `?retry=<n>` 绕开该 URL 的失败缓存；但 entry 相对引用的 chunk（`import('./cad.js')`、
        three loader 等）URL 由模块解析派生、不带 query，一旦浏览器 module map 记录了
        该 chunk 的加载失败，同页重试不会重新发起请求——此时错误文案明确提示刷新页面，
        刷新后全部模块重新解析（不对 chunk 级失败承诺同页重试成功）。
   - `assetBaseFor(kind)` = `new URL(manifest.assetsBase ?? 'assets/viewer/', baseUrl).href`；
     挂载期由共享核心切全局基座并在结束/嵌套交还时恢复。
   - 错误文案全部走 i18n 目录（`errors.gplRenderers.*`），错误在 render 时抛出，由
     dispatcher 既有错误卡（重试 / 纯文本 / hex）承接；不影响其它文件。
3. `apps/web/src/lib/foreignMountCore.ts`（从 `foreignRenderers.ts` 抽出的共享挂载核心）：
   - 承载：`coreModule` / `appliedAssetBase` 全局状态、`applyForeignAssetBase`、
     顶层 mount 串行队列 `mountQueueTail`、嵌套 target 豁免 WeakSet、`pluginMount` 的
     主体、zoom 接线与 dispose；
   - 参数化：`{ id, load, assetBaseFor?, prepareHost? }`。`prepareHost` 存在时加载顺序
     改为 `import('@file-viewer/core')` → `prepareHost(core)` → `load()`（保证全局槽先于
     可选包求值）；不存在时保持现有 `Promise.all([core, load])` 零行为变化；
   - `foreignRenderers.ts` 改为调用该核心（20 组的 load/asset 映射/队列/基座快照语义
     逐字不变，现有 `foreignRenderers*.test.ts` 全部回归锚）。

**装配（`apps/web/src/lib/viewer.ts`）**

- 导出模块仍保持既有 `viewer.ts` 自顶向下安装序；在 diagram install 之后、foreign 20 组
  install 之后（`viewer.ts:445` 后、`codeRenderer` 前）新增：
  ```ts
  const gplBase = browser ? resolveGplRenderersBase(loadSettings()) : '';
  if (gplBase !== '') {
    for (const r of createGplForeignRenderers({ baseUrl: gplBase, nestedDispatch: foreignNestedDispatch })) registry.install(r);
  }
  registry.install(gplBase !== '' ? withGltfCodeCandidate(codeRenderer) : codeRenderer);
  ```
  - `gplBase` 为装配级快照：应用设置后刷新页面才重新读（提示文案与 foreign 自定义基座
    同口径）；SSR 阶段（`browser === false`）恒禁用，保证服务端渲染不注册 GPL 渲染器。
  - `withGltfCodeCandidate`：`codeRenderer` 原 `altExtensions` 为 `['csv']`；启用 GPL 时
    附加 `gltf`（33 扩展名与 `GENERATED_EXTENSIONS` 唯一交集），使 `.gltf` 的 code 文本
    视图仍为 open-as 候选；未启用时不包装（零差异）。
  - 安装冲突由现有 `registry.install` 抛错（自测/E2E 保证无重复：宿主绑定表 33 个扩展名
    与现有 20 组 + 内置渲染器零交集，`gltf` 是唯一兜底交集且顺序在先）。
- 跨源 worker：可选包若托管在跨源 https，引擎 `new Worker(assetUrl)` 由
  `AppShell.svelte:4` 已装的 `foreignWorkerBridge` 统一接管（blob 引导 + 就绪缓冲），
  无需改动；同源自托管直通。
- Service Worker：主构建的 precache / runtime 规则不包含可选包（用户任意域名/base 在
  构建期不可知，沿 cdn custom 域先例：在线直取，命中浏览器 HTTP 缓存）；不修改
  `vite.config.ts` 的 SW 规则与 foreign chunk 分组。

### 5.4 设置中心与 i18n

- **settings schema**：新增顶层键 `gplRenderers: { base: '' }`（`DEFAULTS` 增字段；
  `Settings` 类型由 DEFAULTS 推导）。`normalizeSettings` 增节白名单：
  `{ base: typeof b.base === 'string' && gplRenderersBaseOk(b.base) ? b.base : '' }`
  （非法手改值归空 = 禁用，同 cdn custom 先例）。`settingsDraft.validateSettings` 镜像：
  `gplRenderers` 必须对象、未知键报 `settings.issue.unknownField`、`base` 非空且不合法
  报 `settings.issue.gplRenderersBase`；JSON 导入/导出走既有白名单自动携带。
- **UI**：`apps/web/src/lib/settings/CdnSection.svelte` 末尾新增一行文本输入
  （不新增分组/浮层/组件）：label「GPL 可选渲染器（CAD / 3D）」、placeholder
  `https://example.com/gpl-renderers/`、`aria-label`、`aria-invalid`、非法时
  `.vv-settings-note[role="status"]` 行；下方两条 `.vv-settings-hint`：
  1) 说明空 = 不启用、显式获取方式（Release/npm 包解包自托管，目录含 `manifest.json`）、
     保存后刷新页面生效、失败错误卡；
  2) 许可提示：含 AGPL-3.0 / GPL-3.0 / LGPL-2.1 组件，许可全文与对应源码随包
     （`LICENSES/`、`SOURCE/`）与同 Release 的 `-source-` 资产提供。
  复用既有样式类与行结构（semantic-components 复用清单零新增浮层）。
- **i18n**（zh-CN / en 双侧对称，按 frontend-conventions §3）：
  - `settings.gplRenderers.label` / `placeholder` / `inputLabel` / `error.hint` / `hint` /
    `licenseHint`（或沿用 `settings.cdn.*` 域内命名，实施时以组件归属落到 settings 域）；
  - `settings.issue.gplRenderersBase`；
  - `viewer.renderer.foreign-cad`（「CAD 图纸」/「CAD drawings」）、
    `viewer.renderer.foreign-model`（「3D 模型」/「3D models」）；
  - `errors.gplRenderers.manifestFailed` / `invalidManifest` / `coreMismatch` /
    `loadFailed`（带 `{reason}` 插值）。
  非显示标识（`foreign-cad`、`foreign-model`、`manifest.json` 等）不进目录。
- 不改 `settings.cdn` 六字段（既有文档明确钉死字段集）；GPL 渲染器 base 独立成键。

### 5.5 发布链与门禁

- **`tools/release-assets/plan-release-assets.mjs`**：`gpl` 类新增
  `vviewer-gpl-renderers-<v>.tar.zst`（source
  `artifacts/gpl-renderers-assets/vviewer-gpl-renderers-<v>.tar.zst`）、`gpl-source` 类新增
  `vviewer-gpl-renderers-source-<v>.tar.zst`（`artifacts/gpl-renderers-assets/...`）；
  `RELEASE_SIZE_GATES_MIB` 增 `gplRenderersPackage: 60`、`gplRenderersSource: 150`、
  `gplRenderersNpm: 200`；`COPRESENT_GROUPS` 增 gpl-renderers 成对组；`validateReleasePlan`
  规则沿用（copyleft 仅可进 gpl/gpl-source；core 名不得含 gpl）。资产矩阵
  21 → 23（core 11 / offline 8 / gpl 2 / gpl-source 2），同步 README 与测试。
- **`.github/workflows/release.yml`**：
  - 新 job `gpl-renderers`：checkout + setup-node + pnpm install（builder 只用根 vite，
    不需 copyleft 依赖进 workspace）→ `node tools/gpl-renderers-builder/build.mjs --version $VERSION --out dist-gpl-renderers` →
    打出 Release 运行态 tar（stage：`manifest.json dist/ assets/ LICENSES/ THIRD_PARTY_NOTICES.md SOURCE-MANIFEST.json`）与 source tar（`SOURCE/ LICENSES/ SOURCE-MANIFEST.json`）→
    跑 `check-release-gates.mjs --gpl-renderers-dir dist-gpl-renderers-npm` 等 → 上传
    artifact `gpl-renderers-assets`。
  - 新 job `publish-gpl-renderers`（独立于 `publish-npm`，避免被 grammar 的
    contentHash `SKIP_PUBLISH` 门连坐；`if: vars.NPM_SCOPE != ''`，`permissions:
    contents: read + id-token: write`，配置同 `publish-npm` 不设 `registry-url`）：
    用 `pack-npm` 产 npm 包目录（含 `SOURCE/`）；发布判定按 tag 版本单包幂等：
    - `npm view <pkg>@VERSION` 不存在 → OIDC `npm publish --access public --provenance`；
    - 已存在且线上 `contentHash` == 本地 → 跳过（tag 重跑幂等）；
    - 已存在但 `contentHash` 不同 → fail（同 tag 内容漂移，必须新 tag，不得静默覆盖）；
    `pack-npm` 的 `contentHash` 与 grammar 包同口径（覆盖除 `package.json` 外全文件），
    写入包 `package.json` 供线上比对。
  - 新 npm 包的前置手工引导（非代码，写入 `docs/release-license-runbook.md` 作为发布
    检查清单）：按 staged publishing 先以占位版本（如 `0.0.0-stage`）认领
    `@bhxch/vviewer-gpl-renderers` 包名（新包 stage 即上线），在 npm 包设置配置
    Trusted Publisher 绑定仓库 `bhxch/vviewer`、workflow 文件 `release.yml`、允许
    `npm publish`，并在 Trusted Publisher 的有效验证窗内完成首次真实发布；未完成时
    `publish-gpl-renderers` job 失败并显式报错（不静默跳过）。本设计只把该步骤写成
    runbook 前置项，不在仓库内保存任何 npm 凭据。
  - `release` job `needs` 增 `gpl-renderers` 与 `publish-gpl-renderers`（沿用现有
    `!cancelled()` + 各自 `result != 'failure'` 守卫；scope 未配置时 skipped 不阻断），
    并把两个 tar 拷入 `release-assets/`，release notes 增一段（同 GPL grammar 说明句式）。
  - `check-release-wiring` 工具同步新 job/资产名引用（其测试同步）。
- **`tools/release-assets/check-release-gates.mjs`**：新增 `--gpl-renderers-dir`（校验
  `manifest.json`、`LICENSES/`、`SOURCE-MANIFEST.json`、`THIRD_PARTY_NOTICES.md` 存在、
  npm 包体积门与 `LICENSES` 目录 ≤10MiB）与 `--gpl-renderers-source-dir`（体积门 + 目录
  存在）；`releaseDir` 扫描补 `vviewer-gpl-renderers-<ver>.tar.zst` 的 60MiB 门
  （`gpl-source` 不投包门）。
- **`tools/web-release-gate.mjs`**：online/offline 均新增 negative 断言：不得出现
  `gpl-renderers` 路径、`assets/viewer/wasm/cad/`、`wasm/model/occt-import-js.wasm`、
  `licenses/gpl-renderers/`；offline 的 foreign 合并树与引擎清单校验不受影响。
- **隔离门（新，轻量脚本或并入 check-notices）**：`pnpm-lock.yaml`/workspace
  `package.json` 不得解析出 `@file-viewer/renderer-cad`、`@file-viewer/renderer-3d`、
  `@flyfish-dev/cad-viewer`、`dwf-viewer`、`@mlightcad/libredwg-web`、`occt-import-js`；
  命中即红（防误把可选包依赖加进主安装面）。
- **构建器内许可门**（5.1 步 6）与 `check-notices` 主仓检查互不替代：builder 审计可选
  包自身，主仓 check-notices 维持现有语义。
- **文档**：`README.md` 发布产物表与「GPL 可选 grammar 包」相似位置新增「GPL 可选
  CAD / 3D 渲染器包」节（获取、自托管布局、设置路径、许可/源码、与 offline/主资产的
  边界）；`docs/release-license-runbook.md` 增对应履约与旧版补救条目。

### 5.6 测试与验证

- **单测（vitest）**：
  - `gplRenderersConfig`：`gplRenderersBaseOk`/归一矩阵（空、https、同源路径、尾斜杠、
    protocol-relative、`javascript:`、空白、query/hash）；绑定表与 33 扩展名锁存。
  - `gplRenderers`：manifest 校验各失败分支（schema/版本/键集缺一或多一/扩展名/entry
    越界/非法 JSON）；加载顺序锚（全局槽先于 entry import，注入 loader 断言）；成功缓存、
    manifest 可重拉与 entry 重试带 `?retry`、chunk 级失败不承诺同页重试（错误文案含
    刷新提示）；assetBaseFor；错误本地化；`createGplForeignRenderers` 产出的 id/
    extensions/label getter；`withGltfCodeCandidate` 仅启用时出现。
  - `foreignMountCore`：20 组既有 `foreignRenderers*.test.ts` 全绿（队列/基座切换/
    嵌套豁免/zoom 行为零漂移）；新增 prepareHost 时序与 GPL 组共享队列用例。
  - 设置：`settings.test.ts` 归一、`settingsDraft.test.ts` 校验/导入导出、catalog
    聚合测试自动覆盖 zh/en 对称与占位符。
  - Release 工具：`plan-release-assets.test.ts`（23 件、分类/成对/命名）、
    `check-release-gates.test.ts`（新 flag 正反例）、`web-release-gate.test.ts`（新
    negative 反例）、`check-release-wiring.test.ts`。
  - 构建器测试（fixture 假包）：见 5.1。
- **e2e**：
  - 既有全量 e2e 零回归（未配置时无任何新请求/chunk）。
  - 新 `b-gpl-renderers.spec.ts`：测试静态目录放一个**轻量夹具可选包**（同 manifest/
    entry/shim 契约、成对声明 `cad`/`model`，导出渲染 DOM 标记的最小插件）；在设置中心填 base → 应用 → 刷新 →
    打开 `.dxf`/`.glb` 断言渲染器 id/label/标记渲染、open-as 候选（`.gltf` 可切 code）、
    设置非法值 inline error、`role=status`、manifest 不匹配（缺 kind/版本错位）/404
    时的错误卡与「其它文件不受影响」；清空设置刷新后恢复现状（`.gltf` code 兜底、`.dxf`
    不命中 GPL 渲染器）。不纳入真实 20MB 上游 bundle 的 CI e2e。
  - 真实包冒烟：`tools/gpl-renderers-builder/smoke.mjs`（本地手动：用构建产物起静态
    服务，playwright 打开样例 `.dxf`/`.glb`/`.stl`，确认画布非空/无控制台错误）；
    在 runbook 记录命令，不进 CI 门禁。
- **验证命令基线**：`pnpm vitest run` 相关用例、`pnpm typecheck`、`pnpm lint`、
  `pnpm check:release-wiring`、`node tools/release-assets/plan-release-assets.mjs --version <x>`、
  本地 e2e 门禁（.temp/e2e-gate/run.mjs）新增 spec。

### 5.7 失败与边界语义

| 场景 | 行为 |
|---|---|
| 未配置 / 配置非法被归一为空 | 不注册 `foreign-cad`/`foreign-model`，零请求；现状完全不变（`.gltf`→code 兜底） |
| 配置合法但刷新后首次打开 CAD/3D | 懒加载 manifest→entry；成功即渲染，同页后续文件复用缓存 |
| manifest 404 / 非 JSON / schemaVersion 不符 / coreVersion 不符 / 扩展名不一致 | 抛有码错误 → 既有错误卡（重试可重走，失败不缓存）；其它渲染器不受影响 |
| entry/chunk 网络失败或 CORS | 同上；manifest 可重拉、entry 重试追加 `?retry=n`；chunk 级失败受浏览器 module map 缓存约束，同页重试仍失败时错误文案提示刷新页面；跨源 worker 走既有 worker 桥；同源自托管无 CORS 面 |
| 用户启用后看普通文件（code/markdown 等） | 不触发可选包请求（只有 CAD/3D 扩展名命中时才 mount/load） |
| 嵌套附件（如 email 附件）为 CAD/3D 扩展名 | 走同一 `nestedDispatch` → GPL 渲染器；`streaming:false` 全量物化语义沿用 |
| 远端大文件 CAD/3D | 继承 foreign 全量物化 + 下载确认阈值/进度卡契约（`streaming:false`） |
| 旧设置 JSON 无 `gplRenderers` 键 | `normalizeSettings` 补默认 `{ base: '' }` |
| 可选包与宿主 core 版本不一致 | 拒绝加载并明确提示升级可选包/宿主，不尝试硬跑 |

## 6. 已决细节与留给实施者的裁量

**已决（本设计拍板）**

- 可选包名 `@bhxch/vviewer-gpl-renderers`；版本跟随 vviewer tag；npm 包内附 `SOURCE/`
  压缩归档；Release 另出 runtime + source 两件，归 `gpl` / `gpl-source` 类别。
- host core 共享采用全局 Symbol 槽 + 生成 shim（4.2-A）；不引入 import map、不打包
  第二份 core。
- 资产切片随包（4.3-A），只含 `wasm/cad/0.8.5/` 与 `wasm/model/`；挂载基座切到
  `<base>assets/viewer/` 并复用共享队列与恢复逻辑。
- 设置键 `gplRenderers.base` 单 URL；空 = 禁用；保存后刷新生效；UI 放「网络资源」节。
- 渲染器 id `foreign-cad` / `foreign-model`；`.gltf` 启用后 code 保留为 open-as 候选。
- 本期只 web/desktop（同 web 构建）；VSCode、geo3d/完整 IFC、server 不在范围。
- manifest 为整包成对契约（`cad` + `model` 恰两键），校验失败整包拒绝，无「部分启用」。
- 重试承诺限于 manifest fetch 与 entry import；chunk 级失败由用户刷新页面恢复（浏览器
  module map 对失败模块的 URL 缓存无法绕过），错误文案明确提示。
- npm 发布走独立 `publish-gpl-renderers` job + 按 tag 版本 contentHash 幂等；新包名
  的 staged 占位认领与 Trusted Publisher 绑定是首个 tag 前的 runbook 手工前置项。
- 上游版本钉 3.4.2 与宿主 `@file-viewer/core` 同版；升级必须同步改 pins 并复审上游
  通知/源码归档。

**留给实施者的裁量（builder 不必回头问）**

- Vite 8 配置细节（alias/插件写法、chunk 文件名规则）、shim 导出名的扫描实现。
- 包内 `README.md`/`BUILDING.md` 的具体措辞与命令样板；i18n 英文文案润色（须双语对称、
  不翻转既有 e2e 中文锚）。
- 夹具 e2e 可选包的目录名与 DOM 标记细节（须锁 manifest/entry/shim 契约）。
- 首个构建实测体积后按 5.1 门限写入 README 实测参考值；若解包体积逼近 200MiB，允许
  调整 `SOURCE/archives/` 的压缩格式（zstd/tar.gz）但不得删除任何 copyleft 源码归档
  或放宽“同包附 SOURCE”约束。

**需要用户确认的点（若有）**

- 无（方案 A、范围 web/desktop、许可姿态均已由既有决策与本轮对话确定）。
