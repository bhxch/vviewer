# GPL 可选 CAD / 3D 渲染器 — e2e 场景（GPLR 域）

> 来源：spec `docs/superpowers/specs/2026-12-29-gpl-optional-cad-3d-renderers-design.md` §5.6（测试与验证）/ §5.7（失败与边界语义）+ spec `docs/superpowers/specs/2026-12-30-gpl-renderers-test-completion-design.md` §5.1/§5.2（真实渲染 e2e GPLR-20~24 与契约补全 GPLR-07~12）。
> 脚本：`apps/web/e2e/b-gpl-renderers.spec.ts`（夹具域 GPLR-01~12，CI 恒跑；双 project，GPLR-12 chromium-only）与 `apps/web/e2e/b-gpl-renderers-real.spec.ts`（真实渲染域 GPLR-20~24，chromium-only，本地条件跑，缺包/离线 skip）。
> 域定位：夹具域用假插件（`data-gpl-fixture` 标记）钉 **opt-in 设置 / 整包 manifest 契约 / 错误卡 / 懒加载门控 / 嵌套派发**；真实域用**真实可选包**（cad-viewer / dwf-viewer / libredwg wasm / three.js loaders / OCCT wasm）与 demo 站真实样例钉**内容级渲染就绪 + 请求证据**。

## 1. 目的与来源

GPL 可选 CAD / 3D 渲染器包（`@bhxch/vviewer-gpl-renderers`；包 `package.json` license 字段为 `SEE LICENSE IN LICENSES/README.md`，内含 GPL 系 copyleft：`@flyfish-dev/cad-viewer` / `dwf-viewer` 为 AGPL-3.0-only、`@mlightcad/libredwg-web` 为 GPL-3.0；许可全文随包 `LICENSES/`）由用户自托管，宿主在设置中心「网络资源 → GPL 可选渲染器包地址」（`gplRenderers.base`）填入合法 base 并刷新后，经 manifest 懒加载注册 `foreign-cad` / `foreign-model` 两个渲染器。核心契约：

- **opt-in**：未配置时零请求、零渲染器注册，`.gltf`→code、`.dxf` 文本探测、`.glb`→hex 等现状完全不变。
- **整包成对契约 fail-closed**：manifest 必须 `schemaVersion:1`、`coreVersion` 精确等于宿主 `@file-viewer/core`、恰含 `cad`+`model` 两键、扩展名与 `gplRenderersSpecs.json` 单源一致、entry 不越界；任一不满足整包拒绝（不部分启用、零 entry 请求、失败不缓存）。
- **失败语义**：manifest 失败 → 错误卡（可重试重走）；entry 加载失败 → 错误卡，重试追加 `?retry=n`；manifest 成功缓存、同 kind 插件缓存复用；普通文件不触发可选包请求。
- **嵌套派发**：eml 等嵌套附件若是 CAD/3D 扩展名，经 `nestedDispatch` 路由到 GPL 渲染器。

夹具域（GPLR-01~12）覆盖上述契约分支；真实域（GPLR-20~24）补「真实上游渲染器从未在自动化里真跑过」的空缺：真实可选包 + 真实 CAD（DXF/DWG/DWF/DWFx）与 3D（GLB/glTF/STL/OBJ/PLY/STEP）样例经真实产品管线渲染到就绪态。

实现锚：`apps/web/src/lib/gplRenderers.ts`（`validateGplManifest` 整包校验、`loadGplPlugin` 懒加载/缓存/entry `?retry=n`、`createGplForeignRenderers`、`withGltfCodeCandidate`）、`apps/web/src/lib/gplRenderersConfig.ts`（`gplRenderersBaseOk` / `normalizeGplRenderersBase` / `resolveGplRenderersBase`）、`apps/web/src/lib/gplRenderersSpecs.json`（`cad`/`model` 绑定表与扩展名单源）、`apps/web/src/lib/viewer.ts`（`foreignNestedDispatch` 嵌套回流 + `createGplForeignRenderers({ baseUrl: gplBase, nestedDispatch: foreignNestedDispatch })` 装配）。

## 2. 场景清单

公共环境（夹具域）：default 套件（vite preview :4173）；`test.use({ serviceWorkers: 'block' })`；`page.route('https://gpl-fixture.test/**')` 伺服合法/偏差 manifest 与两个夹具 entry ESM（manifest 由 `apps/web/src/lib/gplRenderersSpecs.json` 单源 + `apps/web/package.json` 的 `@file-viewer/core` 现场生成，不硬编码版本）；`setGplRenderersBase` 经设置中心写 base → `injectDir` 内 `page.goto('/')` 刷新重载（设置已持久化）。

| 编号 | 前置条件 | 步骤 | 期望 | 备注 |
| --- | --- | --- | --- | --- |
| GPLR-01 | fixture ok | 设置中心填非法 `http://x/` → 改合法 base → 应用关闭刷新 → 开 `sample.dxf` / `sample.glb` | 非法时 `aria-invalid=true` + `role=status`「地址不合法」，合法即时消错；两文件分别出 `data-gpl-fixture="cad"/"model"` 与状态栏「CAD 图纸」/「3D 模型」、零错误卡；manifest 恰 1 次（两 kind 共用），entry 各 1 次 | opt-in 设置与启用 |
| GPLR-02 | fixture ok，已启用 | 开 `sample.gltf` → 点状态栏 open-as | `.gltf` 归 `foreign-model` 夹具；open-as 浮层含 menuitem「代码/文本」，点击后 `.vv-code-pre` 含 `"version"`、夹具退场、状态栏「代码/文本」 | `withGltfCodeCandidate` 候选 |
| GPLR-03 | fixture ok，已启用 | 清空 base 应用刷新 → 开 `sample.gltf` / `sample.dxf` | `.gltf` 回 code 兜底（含 `"asset"`、零夹具）；`.dxf` 走文本探测 code（含 `SECTION`、零 cad 夹具）；清空后零新增可选包请求 | 回退现状 |
| GPLR-04 | fixture 404 | 开 `sample.dxf` → 开 `sample.ts` → 切回 `.dxf`，恢复 ok 点重试 | 错误卡 detail 含「GPL 可选渲染器」、meta 含 `sample.dxf`，manifest 1 次；`.ts` 正常 code 零错误卡；重试再拉 manifest（计数递增）+ 夹具出图 + 错误卡退场 | 重试后状态栏 label 不刷新（见 §3.1） |
| GPLR-05 | fixture 缺 model 键 | 开 `sample.dxf` → 开 `sample.ts` | 错误卡 detail「GPL 可选渲染器」+「清单不合法」；零夹具；manifest 1 次、entry 0 次（整包拒绝无部分启用）；`.ts` 正常渲染 | — |
| GPLR-06 | 未配置（无设置写入） | 加载页面开 `.gltf` / `.dxf` / `.glb` | `.gltf`→code、`.dxf`→code 文本探测、`.glb`→hex；零 `gpl-fixture.test` 请求、零夹具 | 零请求门 |
| GPLR-07 | fixture `core-mismatch`（`coreVersion:'9.9.9'`） | 开 `sample.dxf` → 开 `sample.ts` → 切回恢复 ok 点重试 | 错误卡 detail 含「GPL 可选渲染器」「与当前版本不兼容」「9.9.9」；entry 0 次；`.ts` 正常零错误卡；重试再拉 manifest 且夹具出图 | `expectRetryFixture`（见 §3.1） |
| GPLR-08 | fixture `html`（200 `text/html` SPA fallback）→ `bad-json` → `ok` | 开 `sample.dxf` → bad-json 轮旧卡打标后重试 → ok 轮重试 | `html`/`bad-json` 均错误卡 detail「无法加载 GPL 可选渲染器清单」、entry 0 次；bad-json 轮旧卡节点被替换（`data-gplr-stale-card` 标记消失，证本轮响应落卡）；manifest 计数 1→2→3，末轮 ok 夹具出图 | 防同文案旧卡假绿 |
| GPLR-09 | fixture `bad-schema`（schemaVersion 2）/ `ext-drift`（model 扩展名少一项）/ `entry-escape`（cad entry `../evil.js`）→ `ok` | 逐轮打标旧卡并重试，末轮恢复 ok 重试 | 三轮均错误卡 detail「清单不合法」、entry 0 次、旧卡节点替换、manifest 逐轮递增；恢复 ok 后夹具出图 | 字段漂移/越界矩阵 |
| GPLR-10 | fixture ok + `entryFailures:{cad:2, model:1}` | 开 `sample.dxf` → 重试 ×2 → 开 `sample.glb` → 重试 ×1 | 首次错误卡 detail「GPL 可选渲染器加载失败」+「若持续失败请刷新页面重试」；cad entry 依次 `/dist/cad/index.js`、`?retry=1`、`?retry=2`（末次成功）；model entry `?retry=1` 成功；manifest 恒 1 次；entry 请求序列恰 5 条 | 重试追加 `?retry=n` |
| GPLR-11 | fixture ok，已启用 | 先开 `sample.ts`（静默窗 600ms）；再依次开 `sample.dxf`、`sample2.dxf`、`sample.glb`、`sample.gltf` | 普通文件零 manifest/entry；首开 `.dxf` manifest 1 + cad entry 1；`sample2.dxf`（内容 36B ≠ 34B）缓存复用零新增且夹具含 `36B`；`.glb` manifest 仍 1、仅新增 model entry；`.gltf` 零新增 | 懒加载门控与成功缓存 |
| GPLR-12 | fixture ok；合成 eml 附件 `drawing.dxf`；**chromium-only** | 开 `probe.eml` → 等 `.email-state` 退场 → 点附件项 `drawing.dxf` | 内容级守门：`.email-header h2`=`GPL NEST-01`、`.email-meta` 含 `probe@example.invalid`、`.email-error` 0；附件渲染宿主内 `[data-gpl-fixture="cad"]` 可见含 `dxf`、顶层零错误卡；manifest 1 + cad entry 1 | `nestedDispatch` 递归派发 |

真实渲染域（GPLR-20~24，chromium-only；装置见 §3.2）。公共步骤：`installPackageRoute`（context 级读盘路由 + hits/external 采集）→ `fetchDemoFile` 抓 demo 样例 → `enableWithBase`（`setGplRenderersBase` 写 base → `injectDir` b64 注入并刷新）→ 逐文件 `openTreeFile` + 就绪断言（`expectCadReady` / `expectModelReady`）→ 请求证据断言（`hasPackageHit` 等）+ `external=[]` + `pageerror=[]`。以下 hits 相对路径均相对 `<pkg>/`（`assets/viewer/wasm/cad/0.8.5/…`、`assets/viewer/wasm/model/…`、`dist/chunks/…`）；其中 `0.8.5` 是 `@file-viewer/core` 资产版本快照（以 `apps/web/package.json` 的 `@file-viewer/core` pin 为准，2026-12 快照 3.4.2），pin 升级后 hits 断言会失败（循环断言带显式消息，poll 断言超时报错），须同步路径与文档：

| 编号 | 档位 / 样例 | 期望 | 备注 |
| --- | --- | --- | --- |
| GPLR-20 | 同源 `/gpl-renderers/`；`drawing.dxf` + `sample.dwg` | 两文件均 `.cad-shell` 可见、`.cad-state[hidden]`、`.cad-stage canvas` 尺寸 >0、`.cad-inspector dd` 数值 >0、状态栏「CAD 图纸」、零错误卡；hits 含 `manifest.json` / `dist/cad/index.js` / `assets/viewer/wasm/cad/0.8.5/dwg-worker.js` / `…/libredwg-web.js` / `…/libredwg-web.wasm`；external `[]`、pageerror `[]` | CAD DXF + DWG（LibreDWG worker/wasm） |
| GPLR-21 | 同源 `/gpl-renderers/`；`blocks_and_tables.dwf` + `robot-arm.dwfx` | 原生面：`.cad-native-stage` 子元素非空、`.dwfv-root` 可见、`canvas.dwfv-webgl-canvas` 尺寸 >0、`.dwfv-status` 正数 `ops`；逐文件区分 `DWF · w2d-text` / `DWFX · w3d-model`（DWFx 另 `.dwfv-tree-stats` 含数字）；hits 含 `manifest.json` / `dist/cad/index.js` / `dist/chunks/cad-*`；零错误卡/external/pageerror | 不断 `dwfv-render.wasm`（见 §3.2） |
| GPLR-22 | 同源 `/gpl-renderers/`；`fox.glb` / `model.gltf` / `model.stl` / `model.obj` / `model.ply` | 逐格式 `.model-viewer` 可见 → `.model-meta strong` 类型大写（`GLB/GLTF/STL/OBJ/PLY`）→ `data-model-status="ready"`、`data-model-mesh-count` >0、`.model-state[hidden]`、`.model-stage canvas` 尺寸 >0、状态栏「3D 模型」、零错误卡；hits 含 `manifest.json` / `dist/model/index.js` 及 `dist/chunks/GLTFLoader-` / `dist/chunks/STLLoader-` / `dist/chunks/OBJLoader-` / `dist/chunks/PLYLoader-` 前缀；external/pageerror 空 | 身份门控先行（见 §3.2） |
| GPLR-23 | 同源 `/gpl-renderers/`；`model.step` | 同 GPLR-22 就绪 + 类型 `STEP` + `data-model-import="worker"`；hits 含 `manifest.json` / `dist/model/index.js` / `assets/viewer/wasm/model/occt-worker.js` / `…/occt-import-js.js` / `…/occt-import-js.wasm`；零错误卡/external/pageerror | OCCT wasm 经 worker |
| GPLR-24 | 跨源 `https://gpl-renderers.test/`；`drawing.dxf` + `fox.glb` + `sample.dwg` | 三文件同款就绪断言；hits 含 `manifest.json` / `dist/cad/index.js` / `dist/model/index.js` / `assets/viewer/wasm/cad/0.8.5/dwg-worker.js` / `…/libredwg-web.js` / `…/libredwg-web.wasm`；external 仅允许 app origin 与包 host（其余 `[]`）、pageerror `[]` | CORS 模块/chunk + `foreignWorkerBridge` 跨源 worker（dwg-worker.js 请求直接命中） |

## 3. 验收行为与断言纪律

### 3.1 夹具域

- **错误卡重试成功不断状态栏 label**：错误卡「重试」由核心 dispatcher 重跑 render 直接接管 host，不经 ViewerPane dispatch 成功分支，状态栏渲染器 label 不刷新（产品既有行为，GPLR-04 先例）。故 GPLR-07~10 重试成功断言 `expectRetryFixture`——夹具标记可见 + 含预期文本 + 错误卡计数 0——不断状态栏 label。
- **同文案错误卡的 stale-card 判据**：GPLR-08/09 连续失败模式文案相同、GPLR-10 重试仍失败时同文案，仅断 detail 文本会被旧卡提前满足；做法是对旧卡节点打 `data-gplr-stale-card` 标记，poll 该标记消失（`showErrorCard` 整卡替换节点），证本轮响应已解析落卡后再断文案。GPLR-08/09/10 均用此判据。
- **整包 fail-closed**：GPLR-05/07/08/09 均断言 entry 请求恰为空（manifest 校验失败 → 两个 entry 都不加载），并配「其它文件（`.ts`）正常渲染零错误卡」作非波及护栏。
- **请求计数精确**：manifest 按 base 成功缓存（两 kind 共用、重试同一 base 重拉）；GPLR-10 断言 entry 请求序列恰 5 条含 query；GPLR-11 断言同 kind 插件缓存复用零新增。
- **夹具内容判据**：GPLR-11 第二个 DXF 用不同字节长（36B ≠ 34B）证明确为新内容渲染，防「切换后仍见上一文件 DOM」假绿。

### 3.2 真实渲染域

| 信号 | 定位 | 语义 |
| --- | --- | --- |
| CAD 就绪 | `.cad-shell` 可见 + `.cad-state[hidden]` + `.cad-stage canvas` 尺寸 >0 + `.cad-inspector dd` 数值 >0 | 上游 cad-viewer 解析产物计数（entities/drawn/blocks/pages）非零 |
| DWF 原生面 | `.cad-native-stage` 子元素非空 + `.dwfv-root` + `canvas.dwfv-webgl-canvas` 尺寸 >0 + `.dwfv-status` 正数 `ops` | 上游 dwf-viewer WebGL 路径真实绘制；逐文件 kind 区分防上一文件 DOM 残留 |
| 3D 就绪 | `.model-viewer[data-model-status="ready"]` + `data-model-mesh-count` >0 + `.model-state[hidden]` + `.model-stage canvas` 尺寸 >0 | three.js / OCCT 解析建树完成；`.model-meta strong` 类型大写作身份门控**先行**（切换文件时上一文件 ready/mesh-count 可能瞬时仍成立） |
| STEP 导入路径 | `data-model-import="worker"` | 同源 base 下 OCCT 走 worker；跨源落 `main-thread` 属上游 `canUseWorkerUrlFromDocument` 行为，按边界记录不断言 |
| 请求证据 | context 级 `page.context().route` 记录的 `hits`（相对路径 + search） | 比较按路径忽略 search（上游部分资产带 `?file-viewer-cad=0.8.5` 缓存参数）；`external` 除豁免的构建期 grammar manifest 外必须 `[]`；零 `pageerror` |

- **不钉上游 i18n 文案、不读像素**：断言只取内容级就绪信号（状态属性 / 解析计数 / 画布与非空原生面 / 请求证据 / 零错误卡与 pageerror）；不做像素级读回（headless 软件 WebGL 漂移），不钉上游随浏览器 locale 变化的文案。
- **`dwfv-render.wasm` 不断言**：该资产是 WebGL 不可用时的 WASM 光栅回落，WebGL 正常路径不加载（2026-12 实测上游 dwf-viewer 3.4.2；设计稿原假设已按实测订正）。
- **构建期 grammar 噪音豁免**：`build:e2e` 注入 `VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/`，装配期 highlightClient 固定预拉该域 manifest（与 GPL 无关）；真实 spec 用 `page.route` mock 为空清单 `{"grammars":{}}`，并仅豁免该精确 URL 出 `external` 统计，其余任何外域请求仍进 `external` 必须为空。
- **两档伺服（context 级路由）**：同源档 base `/gpl-renderers/`（`page.context().route('**/gpl-renderers/**')`）与跨源档 base `https://gpl-renderers.test/`（`route('https://gpl-renderers.test/**')`）均**直接读盘伺服 `<pkg>/<rel>`**（不拷贝到 `apps/web/build/gpl-renderers/`，与 `smoke.mjs` 手动同源静态服务的路径不同）；context 级路由覆盖整页与 worker 发起的子请求（不依赖 `page.route` 对 worker 的覆盖边界）；读盘伺服拒绝 `..` 越界（403）、缺失 404、按扩展名给 MIME（js/mjs/json/wasm/txt/md），响应带 `cache-control: no-store`，跨源档另补 `access-control-allow-origin: *`；hits 记录命中请求的相对路径 + search。

## 4. 环境与数据

### 4.1 环境与跳过口径

| 项目 | 口径 |
| --- | --- |
| 套件 | default 套件（`apps/web/playwright.config.ts`，vite preview :4173）；前提 `pnpm --filter web build:e2e` 产物（夹具 manifest 的 `coreVersion` 从 `apps/web/package.json` 取 `@file-viewer/core`） |
| project | 夹具域：chromium + mobile 双 project 全跑（GPLR-12 仅 chromium，邮件附件点击为桌面基准）；真实域：chromium-only（`beforeEach` 非 chromium skip） |
| SW | 两个 spec 均 `test.use({ serviceWorkers: 'block' })`（路由拦不到经 SW 的请求） |
| 真实包目录 | `VV_GPL_RENDERERS_DIR` 优先，缺省 `<repo>/.temp/gpl-renderers-build`；构建产物不入库，先跑 `node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build`；`manifest.json` 缺失 / 坏 JSON / `coreVersion` ≠ 宿主 `@file-viewer/core`（以 `apps/web/package.json` 的 `@file-viewer/core` 为准，2026-12 快照 3.4.2）→ 带可操作指引 skip |
| 样例抓取 | 运行期经 Node 侧 `fetchReal` 从 demo 站抓取后 b64 注入目录（不落盘、不入库）；网络不可达 / 429 / 503 重试一次后 skip；其余非 200（含 404）与空响应体判红 |
| CI 形态 | 无本地可选包构建产物 → GPLR-20~24 全 skip（`VV_GPL_RENDERERS_DIR=/nonexistent` 实测 5 skipped），不进 CI 门禁；夹具 GPLR-01~12 CI 恒跑 |
| 本地执行 | 见 §4.3 |

### 4.2 demo 站样例 URL 表

基址 `https://demo.file-viewer.app/example/`（2026-12 实测 demo 站 v3.4.5）；运行期抓取不入库。排除 `samples/autodesk/house.dwfx`（17,340,177 B，体量过大）。

| 文件 | 字节 | 用途 / 场景 |
| --- | --- | --- |
| `drawing.dxf` | 180,062 | GPLR-20、GPLR-24 |
| `sample.dwg` | 227,008 | GPLR-20、GPLR-24（LibreDWG worker/wasm） |
| `samples/apache/blocks_and_tables.dwf` | 101,370 | GPLR-21（原生 DWF 面） |
| `samples/autodesk/robot-arm.dwfx` | 400,256 | GPLR-21（原生 DWFx 面） |
| `fox.glb` | 162,852 | GPLR-22、GPLR-24 |
| `model.gltf` | 1,258 | GPLR-22 |
| `model.stl` | 558 | GPLR-22 |
| `model.obj` | 113 | GPLR-22 |
| `model.ply` | 243 | GPLR-22 |
| `model.step` | 8,064 | GPLR-23（OCCT worker/wasm） |

### 4.3 本地执行

```bash
node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build
pnpm --filter web build:e2e
node .temp/e2e-gate/run.mjs --label gpl-tests --spec e2e/b-gpl-renderers.spec.ts --spec e2e/b-gpl-renderers-real.spec.ts
# 跳过路径（模拟 CI 形态）：VV_GPL_RENDERERS_DIR=/nonexistent ... --project=chromium → GPLR-20~24 全 skip
```

## 5. 边界

- **不覆盖 geo3d / 完整 IFC**：不在可选渲染器范围（设计稿明确划出）；相关格式维持既有兜底。
- **不测像素级出图**：真实域以就绪标记 + 解析计数 + 画布/原生面非空 + 请求证据为准，不做像素读回。
- **不在 CI 构建可选包**：CI 无 `.temp/gpl-renderers-build` → 真实域全 skip；GPL 许可/copyleft 工件不进 CI 门禁。
- **真实域名第三方可用性**：demo 站样例 404 判红（URL 漂移应尽快暴露）、网络离线 / 429 / 503 skip（外部依赖不可控）；可选包重建后 coreVersion 漂移 → skip 提示重建。
- **跨源 STEP 导入方式**：上游 `canUseWorkerUrlFromDocument` 仅同源/blob 走 OCCT worker，跨源自动落 `main-thread`——GPLR-24 不断内部属性（仅 DXF/GLB/DWG 同款就绪 + 跨源 worker 桥路径）；跨源 STEP 行为属上游边界。
- **`dwfv-render.wasm`**：WASM 光栅回落资产，WebGL 正常路径不加载，不作请求断言。
- **不改产品源码**：本轮纯测试/文档批；真实渲染若暴露缺陷另行最小修复 + 回归锚。
