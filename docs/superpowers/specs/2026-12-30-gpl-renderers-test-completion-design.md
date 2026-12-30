# GPL 可选 CAD / 3D 渲染器测试补全（真实渲染 e2e + 契约 e2e）设计

日期：2026-12-30
范围：`apps/web/e2e/b-gpl-renderers-real.spec.ts`（新增）、
`apps/web/e2e/b-gpl-renderers.spec.ts`（新增用例）、`docs/e2e/gpl-renderers.md`（新增）、
`docs/e2e/README.md`、`tools/gpl-renderers-builder/smoke.mjs`（注释指引）
状态：设计稿（待批准）

## 1. 意图与动机

2026-12-29 GPL 可选 CAD / 3D 渲染器批的自动化面现状：

- 单测（loader/manifest 校验/装配/挂载核心/设置/构建器/发布工具）覆盖齐全；
- e2e `apps/web/e2e/b-gpl-renderers.spec.ts`（GPLR-01~06）用**写 DOM 标记的假插件**
  夹具覆盖 opt-in 设置、清单校验失败、回退与零请求；
- `tools/gpl-renderers-builder/smoke.mjs` 只校验包结构、sha256 与 contentHash。

**从未在任何自动化测试里真正运行过真实上游渲染器**（cad-viewer / dwf-viewer /
libredwg wasm / three / OCCT wasm）、真实可选包产物与真实 CAD/3D 样例文件；设计稿
§5.7 的部分失败语义（coreVersion 不匹配、非 JSON 清单、entry 重试 `?retry=n`、
懒加载门控、嵌套附件派发）也只有单测或完全缺锚。`docs/e2e/` 亦无 GPLR 域文档。

本轮按用户拍板补齐三件事：

1. **A 档真实渲染 e2e**：本地可选包构建产物存在且联网时，用真实可选包 + file-viewer
   demo 站样例文件跑通真实 CAD/3D 渲染；包缺失 / 离线段 skip，不进 CI 门禁。
2. **常规 e2e 补全**：在既有假插件夹具 spec 内补齐 §5.7 未锚的契约分支（CI 恒跑）。
3. **域文档落库**：新增 `docs/e2e/gpl-renderers.md` 并在索引登记。

## 2. 目标 / 非目标 / 反目标

**目标**

1. 真实可选包（`.temp/gpl-renderers-build` 或 `VV_GPL_RENDERERS_DIR`）经设置中心
   base 启用后，真实 CAD（DXF/DWG/DWF/DWFx）与 3D（GLB/glTF/STL/OBJ/PLY/STEP）
   样例在真实 web 应用里渲染到内容级就绪态，零错误卡、零 pageerror。
2. 真实渲染用例的请求证据落在可选包 base 之下（manifest / entry / chunk / worker /
   wasm），零主资产 CDN 依赖；自托管同源路径与跨源 https 两种 base 均有效。
3. 夹具 e2e 补齐：coreVersion 不匹配、非 JSON 清单、清单字段漂移/越界、entry 加载
   失败与 `?retry=n`、懒加载门控与成功缓存、eml 嵌套附件走 GPL 渲染器。
4. GPLR 域文档与索引落库；`smoke.mjs` 注释指向真实渲染 spec。

**非目标**

- 不改产品源码（预期零产品变更；真渲染若暴露缺陷，另行最小修复 + 回归锚，不削弱断言）。
- 不在 CI 构建 GPL 可选包（维持 2026-12-29 设计「真实包冒烟不进 CI」裁决）。
- 不提交任何外部样例二进制（运行期按 URL 抓取，与真实资源域同口径）。
- 不改构建器 / 发布链 / VSCode / 桌面端。

**反目标**

- 真实渲染断言只断「容器可见」——必须是内容级就绪（解析产物计数 / 就绪状态 / 画布
  非零尺寸 + 请求证据）。
- 在无构建产物的环境（CI）把真实渲染用例判红或伪装通过：必须显式 skip 并带原因。
- 用 `test.fixme`/注释掉的方式绕过真渲染失败。

## 3. 现状实读锚点（2026-12-30）

### 3.1 既有自动化面

| 面 | 位置 | 现状 |
|---|---|---|
| 单测 | `apps/web/src/lib/gplRenderers*.test.ts`、`foreignMountCore.test.ts`、`settings*.test.ts`、`tools/gpl-renderers-builder/test/` | 已覆盖 loader/manifest/装配/设置/构建器，全绿 |
| e2e 夹具 | `apps/web/e2e/b-gpl-renderers.spec.ts` | GPLR-01~06（假插件 markdown `data-gpl-fixture`） |
| 真实包结构校验 | `tools/gpl-renderers-builder/smoke.mjs` | 纯 Node，只验布局/hash/contentHash，不渲染 |
| 本地构建产物 | `.temp/gpl-renderers-build` | `dist/` 1.6 MB + `assets/` 18 MB；smoke 通过；manifest coreVersion 3.4.2 |
| 发布状态 | npm `@bhxch/vviewer-gpl-renderers` | 404（未发布）；最新 Release v0.1.5 无对应资产 |
| e2e 域文档 | `docs/e2e/` | 无 GPLR 域文档 / 索引行 |

### 3.2 真实渲染器 DOM 就绪契约（3.4.2 上游 dist 实查）

| 信号 | 3D（`renderer-3d` 3.4.2 `dist/model.js`） | CAD（`renderer-cad` 3.4.2 `dist/cad.js`） |
|---|---|---|
| 容器 | `.model-viewer` | `.cad-shell` |
| 就绪状态 | `data-model-status="ready"`、`data-model-mesh-count`（>0）、`.model-state[hidden]` | `.cad-state[hidden]` |
| 内容证据 | `.model-meta strong`（类型大写）+ 摘要（`model.summary.meshes`） | `.cad-inspector dd`（entities / drawn / blocks / pages）、`.cad-layers button` |
| 画布 | `.model-stage canvas` | `.cad-stage canvas`（原生 DWF 另见 `.cad-native-stage` 非空） |
| 导入路径 | STEP/IGES：`data-model-import` ∈ `worker` / `main-thread` / `main-thread-fallback` | DWG：worker + wasm 资产 |
| 关键限制 | `canUseWorkerUrlFromDocument` 仅同源或 blob: 走 OCCT worker；**跨源 base 自动落 main-thread** | worker URL 经 `foreignWorkerBridge` 桥接 |

### 3.3 file-viewer demo 站样例（运行期 URL，2026-12-30 实测 200）

基址 `https://demo.file-viewer.app/example/`（demo 站 v3.4.5）：

| 文件 | 字节 | 路径 |
|---|---|---|
| `drawing.dxf` | 180,062 | 公开 DXF 样例（ezdxf） |
| `sample.dwg` | 227,008 | Autodesk 官方 DWG 样例（Worker + LibreDWG WASM） |
| `samples/apache/blocks_and_tables.dwf` | 101,370 | Apache Tika DWF 样例（原生 DWF 面） |
| `samples/autodesk/robot-arm.dwfx` | 400,256 | Autodesk DWFx 样例（原生 DWFx 面） |
| `fox.glb` | 162,852 | Khronos Fox（GLTFLoader） |
| `model.gltf` | 1,258 | 最小 glTF |
| `model.obj` | 113 | 最小 OBJ |
| `model.stl` | 558 | 最小 STL |
| `model.ply` | 243 | 最小 PLY |
| `model.step` | 8,064 | OCCT 基础立方体（Worker + OCCT WASM） |

排除 `samples/autodesk/house.dwfx`（17,340,177 B 体量过大）。

### 3.4 现有 e2e 装置可复用面

- `realResources.ts`：`fetchReal`（Node 侧抓取，带 env 代理）/ `realReachable` /
  `routeRealPrefix` / `clearRealCache`；离线与 429/503 → skip，404 判红。
- `b-markdown-html-docs-helpers.ts`：`injectDir`（b64 二进制直通）/ `openTreeFile`。
- `settings-center.ts`：`setGplRenderersBase(page, base)`（开设置中心→网络资源→填值→应用→关闭）。
- `b-foreign-office-3.spec.ts` 内的 eml 合成器与附件点击装置（spec 之间不得互导，
  GPLR-12 在自身 spec 内联最小实现）。

## 4. 方案比较与选定

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（用户选定）本地条件真渲染 spec** | 新 spec 读本地构建产物；`page.context().route` 读盘伺服可选包；样例从 demo 站运行期抓取；包缺失/离线 skip；不进 CI | 真实引擎（worker/wasm/three）真跑；无二进制入库；CI 不受 copyleft 构建负担。依赖本机先构建可选包与联网 |
| B CI 门禁 | CI 增构建可选包 job/artifact，分片消费 | 真回归门，但 CI 变重、copyleft 工件进 CI、违背 2026-12-29 设计裁决；否决 |
| C 仅手动脚本 | 扩 `smoke.mjs --render` 起静态服务人工看 | 无可复跑断言与回归锚；否决 |

**选定 A**，并追加常规 e2e 契约分支补全（用户明确要求「加上 e2e 测试」）。

## 5. 详细设计

### 5.1 真实渲染 spec `apps/web/e2e/b-gpl-renderers-real.spec.ts`（GPLR-20~24）

**前置与跳过口径**

- 包目录：`VV_GPL_RENDERERS_DIR` env 优先，缺省 `<repo>/.temp/gpl-renderers-build`。
- 跳过（`test.skip(true, 原因)`，带可操作指引）：
  - `manifest.json` 不存在 → 提示先跑
    `node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build`；
  - `manifest.coreVersion` ≠ `apps/web/package.json` 的 `@file-viewer/core` 精确版本 →
    提示重建（避免陈旧产物假红）；
  - 非 chromium project（与 `b-real-*` 同口径）；
  - 样例抓取网络不可达 / 429 / 503（重试一次后）→ skip；其余非 200（含 404）判红。
- `test.use({ serviceWorkers: 'block' })`。
- 样例全部经 Node 侧 `fetchReal` 抓取后 `injectDir` b64 注入（不落盘、不入库）。

**可选包伺服**

- 同源档（默认主档）：base `/gpl-renderers/`（`gplRenderersBaseOk` 合法），
  `page.context().route('**/gpl-renderers/**', ...)`（context 级路由以覆盖 worker
  发起的资产请求）读盘伺服 `<pkg>/<rel>`：拒绝 `..`；MIME 表 `.js/.mjs` →
  `text/javascript`、`.json` → `application/json`、`.wasm` → `application/wasm`、
  `.txt/.md` → `text/plain`；记录 hits（pathname + search）。同源 base 使模型 STEP
  走 OCCT worker（`data-model-import="worker"`）、DWG 走原生同源 worker。
- 跨源档：base `https://gpl-renderers.test/`，同款读盘伺服 + `access-control-allow-origin: *`，
  覆盖 CORS 模块/chunk 加载与 `foreignWorkerBridge` 跨源 worker 路径。
- 启用：`setGplRenderersBase(page, base)` → `injectDir`（内含 `page.goto('/')` 刷新，
  装配期快照读取 base）。

**场景**

| 编号 | 档位 | 样例 | 断言 |
|---|---|---|---|
| GPLR-20 | 同源 | `drawing.dxf` + `sample.dwg` | DXF/DWG 均 `.cad-shell` 可见、`.cad-state` 隐藏、`.cad-stage canvas` 可见且尺寸 >0、`.cad-inspector dd` 解析产物数值 >0（drawn/entities）、零错误卡、状态栏 `CAD 图纸`；hits 含 `manifest.json` / `dist/cad/index.js` / cad chunk，DWG 另命中 `dwg-worker.js` / `libredwg-web.js` / `libredwg-web.wasm`；零外部 CDN 请求 |
| GPLR-21 | 同源 | `blocks_and_tables.dwf` + `robot-arm.dwfx` | 原生 DWF/DWFx 面就绪：`.cad-shell` 就绪、`.cad-native-stage` 非空（原生渲染器挂载）、零错误卡；hits 含 `dwfv-render.wasm` |
| GPLR-22 | 同源 | `fox.glb`、`model.gltf`、`model.stl`、`model.obj`、`model.ply` | 逐格式 `.model-viewer[data-model-status="ready"]`、`data-model-mesh-count` >0、`.model-state` 隐藏、`.model-stage canvas` 可见且尺寸 >0、`.model-meta strong` 类型大写、零错误卡、状态栏 `3D 模型`；hits 含 model entry 与对应 loader chunk（GLTFLoader/STLLoader/OBJLoader/PLYLoader） |
| GPLR-23 | 同源 | `model.step` | 同 GPLR-22 就绪断言 + `data-model-import="worker"`；hits 含 `occt-worker.js` / `occt-import-js.js` / `occt-import-js.wasm` |
| GPLR-24 | 跨源 | `drawing.dxf` + `fox.glb` + `sample.dwg` | 跨源 base 下同款就绪断言（CORS 模块/chunk 成功）；DWG worker 经 `foreignWorkerBridge` 路径命中；STEP 跨源按上游 `canUseWorkerUrlFromDocument` 落 `main-thread`（仅断渲染就绪，不硬钉内部属性） |

- 断言纪律：内容级就绪信号（§3.2）+ 请求证据 + 零 `.vv-error-card` + 零 pageerror；
  不做像素级读回（避免 headless 软件 WebGL 漂移；ready 标记 + 解析计数已证真实解析与
  建树）。host 作用域限定 `.vv-viewer-host`。
- 每用例 `test.setTimeout(120_000)`（wasm 编译 + 多文件依次打开）。

### 5.2 夹具 e2e 补契约分支 `apps/web/e2e/b-gpl-renderers.spec.ts`（GPLR-07~12）

夹具扩展（既有 `FixtureState` / `installGplFixture` 上增量）：

- `ManifestMode` 增 `core-mismatch`（`coreVersion: '9.9.9'`）、`html`（200
  `text/html` SPA fallback）、`bad-json`（200 `application/json` 坏 JSON）、
  `bad-schema`（`schemaVersion: 2`）、`ext-drift`（model 扩展名少一项）、
  `entry-escape`（cad entry `../evil.js`）。
- `FixtureState.entryFailures?: { cad?: number; model?: number }`：对应 entry 返回
  500，计数递减；entry 请求记录保留 query（`?retry=1`）。
- 新夹具文件 `sample2.dxf`（同名内容不同名的第二个 DXF）；GPLR-12 内联最小
  RFC822 eml 合成器（同 `b-foreign-office-3` 形态，本文件私有）。

| 编号 | 场景 | 断言 |
|---|---|---|
| GPLR-07 | coreVersion 不匹配 → 失败不缓存、可恢复 | 打开 `sample.dxf` → 错误卡 detail 含「GPL 可选渲染器」+「与当前版本不兼容」+「9.9.9」；零 entry 请求；`sample.ts` 正常渲染零错误卡；manifest 恢复 ok + 重试 → 夹具渲染接管、manifest 请求数增 1 |
| GPLR-08 | 非 JSON 清单（HTML fallback / 坏 JSON） | `html` 模式：错误卡 detail 含「无法加载 GPL 可选渲染器清单」+ base；零 entry；切 `bad-json` 重试：仍失败且不缓存；切 `ok` 重试 → 渲染成功；manifest 请求逐次递增 |
| GPLR-09 | 清单字段漂移 / 越界矩阵 | 依次 `bad-schema` / `ext-drift` / `entry-escape`：错误卡 detail 含「清单不合法」、零 entry 请求；每次切换后重试重拉 manifest；切 `ok` 重试 → 渲染成功 |
| GPLR-10 | entry 加载失败与 `?retry=n` | `entryFailures.cad=2`：首开 `.dxf` → 错误卡含「GPL 可选渲染器加载失败」+「若持续失败请刷新页面重试」；重试 #1 请求 `/dist/cad/index.js?retry=1` 仍失败；重试 #2 请求 `?retry=2` 成功渲染；manifest 恒 1 次、model entry 零请求 |
| GPLR-11 | 懒加载门控与成功缓存 | 启用后先开 `sample.ts` → 静默窗后零 manifest/entry 请求；首开 `sample.dxf` → manifest 1 + cad entry 1；开 `sample2.dxf` → 计数不变（cad 插件缓存）；开 `sample.glb` → 仅 model entry +1（manifest 复用）；开 `sample.gltf` → 计数不变 |
| GPLR-12 | eml 嵌套附件走 GPL 渲染器 | 合成 eml（附件 `drawing.dxf`）→ `.email-viewer` 内容级守门（Subject / From / 零 `.email-error`）→ 等 `.email-state` 退场 → 点击附件 → `.email-attachment-render [data-gpl-fixture="cad"]` 可见且含 `dxf`；顶层零错误卡；hits 含 manifest + cad entry |

### 5.3 文档

- 新增 `docs/e2e/gpl-renderers.md`：来源（2026-12-29 设计 §5.6/§5.7 + 本设计）、
  脚本与场景清单（GPLR-01~12 夹具 / GPLR-20~24 真实）、真实渲染域装置（包目录、
  base 两档、样例 URL 表、skip 口径、不提交二进制）、边界与非目标。
- `docs/e2e/README.md` §2.1 特性域表增 GPLR 行。
- `tools/gpl-renderers-builder/smoke.mjs` 头注增指向新真实渲染 spec 的一行。

### 5.4 已决细节与实施裁量

**已决**

- 真实渲染 spec 独立成文件（不与夹具 spec 混写：skip 口径与服务装置不同）。
- 同源档为主档（覆盖 worker 路径），跨源档作 CORS/桥覆盖面。
- 样例运行期抓取、不提交二进制；排除 17 MB 的 `house.dwfx`。
- 真实渲染断言不读像素；以就绪标记 + 解析计数 + 请求证据为准。

**留给实施者裁量**

- 同源档路由若 `page.context().route` 对 worker 子请求覆盖不全，回退到临时静态
  伺服（同源 serve app build + 包）或调整路由注册层，并记录实测。
- `sample2.dxf` 的最小内容与 eml 边界串字面量。
- 真实渲染各断言时限（以实测为准，120s 上限内）。
- 域文档措辞与索引行格式。

## 6. 验证

- `pnpm lint`、`pnpm typecheck`（预期零产品变更；e2e TS 纳入检查）。
- `.temp/gpl-renderers-build` 在场时，本机跑
  `node .temp/e2e-gate/run.mjs --label gpl-tests --spec e2e/b-gpl-renderers.spec.ts --spec e2e/b-gpl-renderers-real.spec.ts`
  （默认先 `build:e2e`）：夹具新用例 + 真实渲染用例全绿。
- 跳过路径验证：`VV_GPL_RENDERERS_DIR=/nonexistent` 跑真实 spec → 全部干净 skip
  （模拟 CI 形态），不红。
- 无产品源码变更时 `pnpm vitest run` 可仅跑受影响域；若期间有产品修复则跑全量单测。

## 7. 风险与回退

| 风险 | 处置 |
|---|---|
| headless Chromium 软件 WebGL 不可用 → 3D 渲染报错 | 实现期先实测；若环境限制则记录并在 spec 明确 skip 条件 + 说明，不伪装通过 |
| Playwright 路由对 worker 子请求（wasm/chunk）拦截不全 | 用 `page.context().route` context 级路由；仍不行则临时同源静态伺服回退 |
| demo 站第三方可用性/URL 漂移 | 运行期 URL 判 200；404 判红（真实资源域同口径）；离线段 skip |
| 真实渲染暴露产品/上游缺陷 | 按缺陷修复纪律另立最小修复 commit + 回归锚，不得削弱断言或 fixme 绕过 |
| 可选包重建后 coreVersion 漂移 | skip 提示重建（避免陈旧产物假红） |
