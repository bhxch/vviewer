# GPL 可选 CAD / 3D 渲染器测试补全 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 GPL 可选 CAD / 3D 渲染器补上真实渲染 e2e（本地真实可选包 + file-viewer demo 站样例）、夹具 e2e 契约分支补全（GPLR-07~12）与 GPLR 域文档，并同步 README。

**Architecture:** 不改产品源码。夹具 e2e 在既有 `b-gpl-renderers.spec.ts` 扩 FixtureState 模式与 entry 失败注入（CI 恒跑）；真实渲染独立 `b-gpl-renderers-real.spec.ts`，读本地可选包产物经 `page.context().route` 读盘伺服、样例运行期从 demo 站抓取、缺包/离线 skip（不进 CI）；补 `docs/e2e/gpl-renderers.md` 与索引；最后对照 README 上次更新后的变更做文档维护。

**Tech Stack:** Playwright e2e（apps/web/e2e）、Node `fetchReal`（realResources helper）、vitest 不涉及、Markdown 文档。

**Spec:** `docs/superpowers/specs/2026-12-30-gpl-renderers-test-completion-design.md`

## Global Constraints

- 行为规则：不改产品源码（`apps/web/src/`、`packages/`、`server/` 零改动）；真渲染若暴露缺陷，另立最小修复 + 回归锚，不削弱断言、不 `test.fixme` 绕过。
- 提交规范：Conventional Commits；一个任务一个 commit；`git add` 用显式路径（禁 `git add -A`）；沙箱命令不得 `dangerouslyDisableSandbox`；不裸用 `git stash`。
- e2e 纪律：用到 `page.route` / `context.route` 的 spec 一律 `test.use({ serviceWorkers: 'block' })`；spec 之间不得互相 import（helper 文件除外，本批不新增 helper 文件）；场景编号跨 spec 文件唯一（`tools/e2e-scenario-id-guard.mjs`）；不提交任何外部样例二进制（运行期抓取）；真实用例仅 chromium project 且离线/429/503 skip、404 判红。
- 真实可选包目录：`VV_GPL_RENDERERS_DIR` env 优先，缺省 `<repo>/.temp/gpl-renderers-build`；缺 `manifest.json` 或 `coreVersion` ≠ `apps/web/package.json` 的 `@file-viewer/core` 时整例 skip 并带重建命令指引。
- 不硬钉上游渲染器 i18n 文案（外域渲染器按浏览器 locale 解析，Playwright 默认 en-US）；断言用就绪属性、计数、类型大写、画布尺寸与请求命中。
- 只改正向结果，不写「容器可见即成功」的弱断言（就绪 + 解析产物 + 画布/原生面 + 请求证据至少两条同时成立）。

## Review Focus

1. **CI 无可选包时整文件不得加载期抛错**：真实 spec 的包目录/版本读取必须放在函数或 `beforeEach` 内并 `test.skip`，模块求值期只允许读仓内 `apps/web/package.json` 与常量路径。
2. **worker 子请求的路由覆盖**：DWG/STEP 的 `dwg-worker.js`、`occt-worker.js` 及 wasm 由 worker 内 fetch 或 worker 脚本本身加载；路由必须用 `page.context().route`（context 级）并断言这些 `assets/viewer/wasm/...` 命中，否则自托管 `/?` 路径实际未生效而断言假绿。
3. **失败分支间缓存污染**：manifest 成功缓存与 entry 插件缓存会让后续失败分支假绿；GPLR-07~09 的每个失败模式都必须从「无成功缓存」或仅失败不缓存的状态触发，并断言 `entryRequests` 为空 / manifest 请求逐次递增。
4. **`?retry=n` 的浏览器 module map 行为**：entry 失败后重试必须请求带 `?retry=1`、`?retry=2` 的新 URL 才能绕过失败缓存；断言完整 URL（含 query），并断言 manifest 请求恒 1。
5. **嵌套附件离线可跑**：GPLR-12 的 eml 渲染走 email 渲染器（零 CDN 资产外呼），不得引入 `routeRealPrefix` / 外网依赖；附件点击后断言嵌套 target 内夹具标记，而非顶层 tab。
6. **真实断言的时间窗**：wasm 编译与 WebGL 初始化可能慢于默认断言；就绪/计数类断言统一显式 `timeout: 60_000`，用例 `test.setTimeout(180_000)`（多文件 240_000），不得用固定 `waitForTimeout` 替代轮询。

---

### Task 1: 夹具 e2e —— manifest 失败矩阵（GPLR-07~09）

**Files:**
- Modify: `apps/web/e2e/b-gpl-renderers.spec.ts`（`ManifestMode` / `buildManifest` / `installGplFixture`；文件末尾 `describe` 内新增三个用例）
- Test: 同文件（`pnpm --filter web exec playwright test` 定向运行）

**Interfaces:**
- Consumes: 现有 `installGplFixture(page, state)`、`enableWithUi(page)`、`manifestRequests(state)`、`entryRequests(state)`、`expectFixture(page, kind, label)`、`openTreeFile`、`tabNamed`。
- Produces: `ManifestMode` 增 `'core-mismatch' | 'html' | 'bad-json' | 'bad-schema' | 'ext-drift' | 'entry-escape'`；`retryButton(page)` 本地 helper（返回 `.vv-error-card .vv-error-action` 含「重试」的 locator）。

- [ ] **Step 1: 写三个失败用例（GPLR-07~09）与类型/helper**

在 `apps/web/e2e/b-gpl-renderers.spec.ts` 先扩展类型与 helper（不改夹具行为）：

```ts
type ManifestMode =
  | 'ok'
  | '404'
  | 'missing-model'
  | 'core-mismatch'
  | 'html'
  | 'bad-json'
  | 'bad-schema'
  | 'ext-drift'
  | 'entry-escape';

function retryButton(page: Page) {
  return page.locator('.vv-error-card .vv-error-action', { hasText: '重试' });
}
```

在 `describe('GPL 可选 CAD / 3D 渲染器（GPLR 域）', ...)` 末尾（GPLR-06 之后）加入：

- **GPLR-07**：`state = { mode: 'core-mismatch', requests: [] }`；`installGplFixture` → `enableWithUi` → `openTreeFile('sample.dxf')` → 错误卡 `.vv-error-detail` 含 `GPL 可选渲染器`、`与当前版本不兼容`、`9.9.9`；`entryRequests(state)` 为空；`openTreeFile('sample.ts')` 正常出 `.vv-code-pre` 且零 `.vv-error-card`；`tabNamed(page, 'sample.dxf').click()` 回 dxf tab → 记录 `beforeRetry = manifestRequests(state).length`；`state.mode = 'ok'`；点 `retryButton(page)` → `expectFixture(page, 'cad', 'CAD 图纸')`；`expect.poll(manifestRequests(state).length).toBeGreaterThan(beforeRetry)`。`test.setTimeout(120_000)`。
- **GPLR-08**：`state = { mode: 'html', requests: [] }`；打开 `sample.dxf` → 错误卡 detail 含 `无法加载 GPL 可选渲染器清单`；`entryRequests` 为空；`state.mode = 'bad-json'` → 点重试 → `expect.poll(manifestRequests(state).length).toBe(2)` → 错误卡 detail 仍含 `无法加载 GPL 可选渲染器清单`、`entryRequests` 仍为空；`state.mode = 'ok'` → 点重试 → `expectFixture(page, 'cad', 'CAD 图纸')`；`manifestRequests` 长度 3。`test.setTimeout(120_000)`。
- **GPLR-09**：`state = { mode: 'bad-schema', requests: [] }`；打开 `sample.dxf` → 错误卡可见；对 `['bad-schema', 'ext-drift', 'entry-escape'] as const` 逐个：设 `state.mode = mode`，记录 `before = manifestRequests(state).length`，点 `retryButton(page)`，`expect.poll(manifestRequests(state).length, { timeout: 20_000 }).toBeGreaterThan(before)`，错误卡 `.vv-error-detail` 含 `清单不合法`，`entryRequests(state)` 为空；循环后 `state.mode = 'ok'` → 点重试 → `expectFixture(page, 'cad', 'CAD 图纸')`。`test.setTimeout(150_000)`。

每个用例开头 `test.setTimeout(...)`；错误卡 locator 统一 `page.locator('.vv-viewer-host .vv-error-card')`。

- [ ] **Step 2: 运行验证失败（红灯）**

Run: `pnpm --filter web exec playwright test --config playwright.config.ts b-gpl-renderers.spec.ts -g "GPLR-0[789]" --project=chromium`
（若 `apps/web/build` 不存在或过期：先 `pnpm --filter web build:e2e`）
Expected: FAIL（夹具未扩展：新增 mode 落入默认合法 manifest → 错误卡不出现，断言红）。

- [ ] **Step 3: 扩展夹具实现**

1. `buildManifest(mode)` 现为对象直接返回；改为先构造 `manifest: Record<string, unknown>` 再按 mode 改字段：

```ts
  if (mode === 'missing-model') delete renderers.model;
  const manifest: Record<string, unknown> = {
    schemaVersion: 1,
    coreVersion: CORE_VERSION,
    assetsBase: 'assets/viewer/',
    renderers
  };
  if (mode === 'core-mismatch') manifest.coreVersion = '9.9.9';
  if (mode === 'bad-schema') manifest.schemaVersion = 2;
  if (mode === 'ext-drift') {
    const model = renderers.model as { extensions: string[] };
    model.extensions = model.extensions.slice(0, -1);
  }
  if (mode === 'entry-escape') {
    (renderers.cad as { entry: string }).entry = '../evil.js';
  }
  return manifest;
```

2. `installGplFixture` 的 `/manifest.json` 分支在 404 之后追加：

```ts
      if (state.mode === 'html') {
        return route.fulfill({
          status: 200,
          headers: { ...cors, 'content-type': 'text/html; charset=utf-8' },
          body: '<!doctype html><html><body>spa fallback</body></html>'
        });
      }
      if (state.mode === 'bad-json') {
        return route.fulfill({
          status: 200,
          headers: { ...cors, 'content-type': 'application/json' },
          body: '{not-json'
        });
      }
```

- [ ] **Step 4: 运行验证通过**

Run: `pnpm --filter web exec playwright test --config playwright.config.ts b-gpl-renderers.spec.ts --project=chromium`
（本机 e2e 门禁也可用 `node .temp/e2e-gate/run.mjs --label gpl-t1 --spec e2e/b-gpl-renderers.spec.ts`）
Expected: PASS（GPLR-01~09 全绿；mobile project 由门禁全量覆盖，本地 chromium 定向即可）。

- [ ] **Step 5: Commit**

```bash
git add apps/web/e2e/b-gpl-renderers.spec.ts
git commit -m "test(e2e): cover GPL renderer manifest failure modes (GPLR-07..09)"
```

---

### Task 2: 夹具 e2e —— entry 重试 / 懒加载缓存 / 嵌套附件（GPLR-10~12）

**Files:**
- Modify: `apps/web/e2e/b-gpl-renderers.spec.ts`（`FixtureState` / `FIXTURE_FILES` / `installGplFixture` / 文件头场景注释；末尾新增 GPLR-10~12）

**Interfaces:**
- Consumes: Task 1 的 `ManifestMode`、`retryButton`、`enableWithUi`、`expectFixture`；`openTreeFile`、`injectDir`、`waitAppMounted`、`setGplRenderersBase`。
- Produces: `FixtureState.entryFailures?: { cad?: number; model?: number }`（route 命中该 kind 的 entry 时若剩余次数 >0 则递减并回 500）；`FIXTURE_FILES` 增 `sample2.dxf`（同 `DXF_TEXT`）；本地 `buildEml(subject, filename, bytes): Buffer` 最小 RFC822 合成器（详情见下）。

- [ ] **Step 1: 写三个用例（GPLR-10~12）与夹具声明**

1. `interface FixtureState` 追加字段（先只加类型，不改路由行为）：

```ts
interface FixtureState {
  mode: ManifestMode;
  requests: string[];
  /** entry 故障注入：剩余 500 次数（命中即递减，0 后正常 200） */
  entryFailures?: { cad?: number; model?: number };
}
```

2. `FIXTURE_FILES` 追加 `{ name: 'sample2.dxf', content: DXF_TEXT, type: 'text/plain' }`。

3. 在 spec 内新增最小 eml 合成器：

```ts
const CRLF = '\r\n';
function buildEml(subject: string, filename: string, bytes: Buffer): Buffer {
  const boundary = 'GPLBOUND01';
  const folded = bytes.toString('base64').replace(/(.{76})/g, `$1${CRLF}`);
  return Buffer.from(
    [
      'From: GPL Probe <probe@example.invalid>',
      'To: GPL Receiver <receiver@example.invalid>',
      `Subject: ${subject}`,
      'Date: Mon, 02 Jan 2006 15:04:05 -0700',
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      'GPL nested probe body.',
      '',
      `--${boundary}`,
      'Content-Type: image/vnd.dxf',
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${filename}"`,
      '',
      folded,
      '',
      `--${boundary}--`,
      ''
    ].join(CRLF),
    'utf8'
  );
}
```

4. 在 `describe` 末尾加入三个用例：

- **GPLR-10 entry 重试 `?retry=n`**：`state = { mode: 'ok', requests: [], entryFailures: { cad: 2 } }`；`installGplFixture` → `enableWithUi` → `openTreeFile('sample.dxf')` → 错误卡 detail 含 `GPL 可选渲染器加载失败` 与 `若持续失败请刷新页面重试`；`entryRequests(state)` 为 `['/dist/cad/index.js']`；点 `retryButton(page)` → `expect.poll(() => entryRequests(state).includes('/dist/cad/index.js?retry=1'), { timeout: 20_000 }).toBe(true)` → 错误卡再现；再点重试 → poll 命中 `?retry=2` → `expectFixture(page, 'cad', 'CAD 图纸')`；末尾断言 `manifestRequests(state)` 长度 1、`entryRequests(state)` 精确等于 `['/dist/cad/index.js', '/dist/cad/index.js?retry=1', '/dist/cad/index.js?retry=2']`。`test.setTimeout(120_000)`。
- **GPLR-11 懒加载门控与缓存**：`state = { mode: 'ok', requests: [] }`；`enableWithUi` → `openTreeFile('sample.ts')` 等 `.vv-code-pre` 含 `answer` → `await page.waitForTimeout(600)` → `manifestRequests` 与 `entryRequests` 均为空；`openTreeFile('sample.dxf')` → `expectFixture('cad', 'CAD 图纸')`，manifest 1、entries `['/dist/cad/index.js']`；`openTreeFile('sample2.dxf')` → `expectFixture('cad', 'CAD 图纸')`，计数不变；`openTreeFile('sample.glb')` → `expectFixture('model', '3D 模型')`，manifest 仍 1、entries `['/dist/cad/index.js', '/dist/model/index.js']`；`openTreeFile('sample.gltf')` → `expectFixture('model', '3D 模型')`，计数不变。`test.setTimeout(120_000)`。
- **GPLR-12 嵌套附件走 GPL**（chromium-only：`testInfo.skip(testInfo.project.name !== 'chromium', '邮件附件交互为桌面基准')`）：`installGplFixture(page, state)` → `waitAppMounted(page)` → `setGplRenderersBase(page, FIXTURE_BASE)`（不调 `enableWithUi`，因要注入 eml）→ `injectDir(page, [{ name: 'probe.eml', content: '', type: 'message/rfc822', b64: buildEml('GPL NEST-01', 'drawing.dxf', Buffer.from(DXF_TEXT, 'utf8')).toString('base64') }])` → `openTreeFile(page, 'probe.eml')` → `.vv-viewer-host .email-viewer` 可见（60s）；`.email-header h2` 文本 `GPL NEST-01`；`.email-meta` 含 `probe@example.invalid`；`.email-error` 计数 0；`.email-state` 计数 0（60s）；`.attachment-item` 过滤 `strong` 含 `drawing.dxf` 计数 1 → 点击该项 → `.email-attachment-render [data-gpl-fixture="cad"]` 可见（30s）且文本含 `dxf`；`.vv-viewer-host .vv-error-card` 计数 0；`manifestRequests` 1、`entryRequests` `['/dist/cad/index.js']`。`test.setTimeout(120_000)`。

- [ ] **Step 2: 运行验证失败（红灯）**

Run: `pnpm --filter web exec playwright test --config playwright.config.ts b-gpl-renderers.spec.ts -g "GPLR-(10|11|12)" --project=chromium`
Expected: GPLR-10 FAIL（夹具尚未按 `entryFailures` 注入 500，夹具直接渲染成功、错误卡不出现）；GPLR-11/12 属既有行为补锚，可能直接绿（绿即记下，继续）。

- [ ] **Step 3: 扩展夹具实现**

1. `installGplFixture` 的两个 entry 分支改为先判故障计数（`url.pathname` 不含 query，`?retry=n` 仍命中同一分支）：

```ts
    if (url.pathname === '/dist/cad/index.js') {
      const remaining = state.entryFailures?.cad ?? 0;
      if (remaining > 0) {
        if (state.entryFailures) state.entryFailures.cad = remaining - 1;
        return route.fulfill({
          status: 500,
          headers: { ...cors, 'content-type': 'text/plain' },
          body: 'entry failed'
        });
      }
      return route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'text/javascript' },
        body: fixtureEntry('cad')
      });
    }
```

（model 分支同构；`state.requests` 已在进入路由时记录 `pathname + search`，无需改。）

2. 文件头场景注释（GPLR-01~06 列表）补 GPLR-07~12 一行概览（一句话一条）。

- [ ] **Step 4: 运行验证通过**

Run: `pnpm --filter web exec playwright test --config playwright.config.ts b-gpl-renderers.spec.ts --project=chromium`
Expected: PASS（GPLR-01~12 全绿）。

- [ ] **Step 5: Commit**

```bash
git add apps/web/e2e/b-gpl-renderers.spec.ts
git commit -m "test(e2e): cover GPL renderer retry, lazy gate and nested dispatch (GPLR-10..12)"
```

---

### Task 3: 真实渲染 e2e spec（GPLR-20~24）

**Files:**
- Create: `apps/web/e2e/b-gpl-renderers-real.spec.ts`

**Interfaces:**
- Consumes: `./b-markdown-html-docs-helpers`（`injectDir`、`openTreeFile`、`type TextFileSpec`）、`./helpers`（`waitAppMounted`）、`./settings-center`（`setGplRenderersBase`）、`./realResources`（`clearRealCache`、`fetchReal`、`type RealResponse`）；本地构建产物 `.temp/gpl-renderers-build`（manifest/dist/assets）。
- Produces: 独立 spec（5 个用例 GPLR-20~24）；spec 私有 helper：`installPackageRoute(page, kind)`、`fetchDemoFile(path, what)`、`b64Spec(name, body, type)`、`expectCadReady(page, opts?)`、`expectModelReady(page, opts)`、`collectPageErrors(page)`、`pkgStatus()`。

- [ ] **Step 1: 写 spec 骨架与 helper**

文件头部注释说明：GPLR 真实渲染域（spec 2026-12-30 §5.1）；本地条件跑（`VV_GPL_RENDERERS_DIR` 或 `.temp/gpl-renderers-build`，缺包/离线/版本不符 skip，不进 CI）；样例运行期从 `https://demo.file-viewer.app/example/` 抓取（不提交二进制）；chromium-only；`serviceWorkers: 'block'`。

常量与 helper 规格（逐项实现）：

```ts
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const PKG_DIR = process.env.VV_GPL_RENDERERS_DIR ?? join(REPO_ROOT, '.temp/gpl-renderers-build');
const WEB_PKG = JSON.parse(readFileSync(join(REPO_ROOT, 'apps/web/package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};
const CORE_VERSION = WEB_PKG.dependencies['@file-viewer/core'];
const DEMO_BASE = 'https://demo.file-viewer.app/example/';
const SAME_ORIGIN_BASE = '/gpl-renderers/';
const CROSS_ORIGIN_BASE = 'https://gpl-renderers.test/';
const APP_ORIGIN = 'http://127.0.0.1:4173';
const PKG_HOST = 'gpl-renderers.test';
```

- `pkgStatus(): { ok: boolean; reason?: string }`：`manifest.json` 不存在 → `{ ok: false, reason: '真实可选包缺失：先运行 node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build' }`；读 manifest（try/catch）解析失败或 `manifest.coreVersion !== CORE_VERSION` → `{ ok: false, reason: '真实可选包 coreVersion=... 与宿主 ... 不符，请重建：node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build' }`；否则 `{ ok: true }`。
- `test.use({ serviceWorkers: 'block' });`；`test.beforeEach(({}, testInfo) => { testInfo.skip(testInfo.project.name !== 'chromium', '真实资源用例仅 chromium project'); const st = pkgStatus(); test.skip(!st.ok, st.reason); });`
- `collectPageErrors(page): string[]`：`page.on('pageerror', (err) => errors.push(String(err)))`，须在 `enableWithBase` 前调用。
- `b64Spec(name: string, body: Buffer | Uint8Array, type: string): TextFileSpec` → `{ name, content: '', type, b64: Buffer.from(body).toString('base64') }`。
- `fetchDemoFile(path: string, what: string): Promise<RealResponse>`：拼 `DEMO_BASE + path`，`fetchReal(url, { timeoutMs: 30_000 })` 最多 2 次（网络异常或 429/503 时 `clearRealCache(url)` 后等 1.5s 重试）；仍网络异常 → `test.skip(true, 离线…)` 并 `throw`；429/503 → `test.skip(true, 限流…)` 并 `throw`；其余 `expect(res.status).toBe(200)`、`expect(res.body.length).toBeGreaterThan(0)`；返回 res。
- `installPackageRoute(page, kind: 'same' | 'cross'): Promise<{ hits: string[]; external: string[] }>`：
  - `hits` 记录可选包相对路径 + search（如 `dist/cad/index.js`、`assets/viewer/wasm/model/occt-import-js.wasm`）；`external` 收集不应出现的 http(s) 请求 origin（`APP_ORIGIN` 与包 host 之外，cross 档允许 `https://gpl-renderers.test`，same 档只允许 `APP_ORIGIN`）。
  - `page.context().route(pattern, handler)`：same 档 `pattern = '**/gpl-renderers/**'`、前缀 `/gpl-renderers/`；cross 档 `pattern = 'https://gpl-renderers.test/**'`、前缀 `/`。handler 解码 rel → `resolve(PKG_DIR, rel)` 越界判 403 → 不存在/非文件判 404 → `fulfill({ status: 200, headers: { 'content-type': contentTypeFor(rel), 'access-control-allow-origin': '*', 'cache-control': 'no-store' }, body: readFileSync(abs) })`。MIME 表：`.js/.mjs` `text/javascript; charset=utf-8`、`.json` `application/json; charset=utf-8`、`.wasm` `application/wasm`、`.txt/.md` `text/plain; charset=utf-8`，其余 `application/octet-stream`。
- `enableWithBase(page, base, files)`：`waitAppMounted(page)` → `setGplRenderersBase(page, base)` → `injectDir(page, files)`。
- `expectCadReady(page, opts: { native?: boolean } = {})`：`.vv-viewer-host .cad-shell` 可见 → `.cad-state` 隐藏（60s）→ 零 `.vv-error-card` → `.vv-status-openwith` 含 `CAD 图纸`；`native` 分支：poll `.cad-native-stage` 的 `childElementCount > 0`（60s）后返回；否则轮询 `.cad-stage canvas` 可见且 `getBoundingClientRect()` 宽高 >0 且 canvas 属性 `width/height > 0`；轮询 `.cad-inspector dd` 数字（去非数字字符后 `Number`，取最大）>0。
- `expectModelReady(page, opts: { typeLabel: string; importMode?: string })`：`.vv-viewer-host .model-viewer` 可见 → `data-model-status="ready"`（60s）→ poll 属性 `data-model-mesh-count`（Number）>0 → `.model-state` 隐藏 → `.model-meta strong` 文本等于 `opts.typeLabel` → 若给 `importMode` 则 `toHaveAttribute('data-model-import', importMode)` → `.model-stage canvas` 可见且尺寸（rect + canvas 属性）>0 → 零 `.vv-error-card` → `.vv-status-openwith` 含 `3D 模型`。

- [ ] **Step 2: 写 GPLR-20~24 用例**

- **GPLR-20 CAD DXF + DWG（同源）**：`installPackageRoute(page,'same')`；抓 `drawing.dxf`（`image/vnd.dxf`）、`sample.dwg`（`image/vnd.dwg`）→ `enableWithBase(page, SAME_ORIGIN_BASE, specs)`；依次 `openTreeFile('drawing.dxf')` / `openTreeFile('sample.dwg')` 各 `await expectCadReady(page)`；poll `hits.includes('assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm')`；`hits` 数组包含 `manifest.json`、`dist/cad/index.js`、`assets/viewer/wasm/cad/0.8.5/dwg-worker.js`、`assets/viewer/wasm/cad/0.8.5/libredwg-web.js`、`assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm`；`external` 为 `[]`；`pageErrors` 为 `[]`。
- **GPLR-21 CAD DWF/DWFx（同源，原生面）**：抓 `samples/apache/blocks_and_tables.dwf`（`model/vnd.dwf`）、`samples/autodesk/robot-arm.dwfx`（`application/octet-stream`）→ 各 `openTreeFile` + `await expectCadReady(page, { native: true })`；poll `hits.includes('assets/viewer/wasm/cad/0.8.5/dwfv-render.wasm')`；`hits` 含 `manifest.json`、`dist/cad/index.js`；`external` 空、`pageErrors` 空。（若实测原生面有其它等价内容级信号，按上游真实 DOM 校准断言并在 commit message 记一句；不得降级为仅容器可见。）
- **GPLR-22 3D GLB/glTF/STL/OBJ/PLY（同源）**：抓 `fox.glb`、`model.gltf`、`model.stl`、`model.obj`、`model.ply`（type 见 §3.3 对应 MIME）→ 逐文件 `openTreeFile` + `await expectModelReady(page, { typeLabel })`，typeLabel 依次 `GLB`/`GLTF`/`STL`/`OBJ`/`PLY`；`hits` 含 `manifest.json`、`dist/model/index.js`，且存在 `dist/chunks/GLTFLoader-`、`STLLoader-`、`OBJLoader-`、`PLYLoader-` 前缀命中；`external` 空、`pageErrors` 空。`test.setTimeout(240_000)`。
- **GPLR-23 3D STEP（OCCT wasm worker，同源）**：抓 `model.step`（`application/octet-stream`）→ `openTreeFile('model.step')` → `await expectModelReady(page, { typeLabel: 'STEP', importMode: 'worker' })`；poll `hits.includes('assets/viewer/wasm/model/occt-import-js.wasm')`；`hits` 含 `manifest.json`、`dist/model/index.js`、`assets/viewer/wasm/model/occt-worker.js`、`assets/viewer/wasm/model/occt-import-js.js`、`assets/viewer/wasm/model/occt-import-js.wasm`；`external` 空、`pageErrors` 空。
- **GPLR-24 跨源自托管（`https://gpl-renderers.test/`，CORS）**：`installPackageRoute(page,'cross')`；抓 `drawing.dxf`、`fox.glb`、`sample.dwg` → `enableWithBase(page, CROSS_ORIGIN_BASE, specs)`；依次 `openTreeFile('drawing.dxf')` + `expectCadReady`、`openTreeFile('fox.glb')` + `expectModelReady({ typeLabel: 'GLB' })`、`openTreeFile('sample.dwg')` + `expectCadReady`；poll `hits.includes('assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm')`；`hits` 含 `manifest.json`、`dist/cad/index.js`、`dist/model/index.js`；`external` 空、`pageErrors` 空。

各用例开头 `test.setTimeout(180_000)`（GPLR-22 240_000）；末尾断言 `pageErrors` 为 `[]`。

- [ ] **Step 3: 红灯验证（缺包 skip 与有包运行）**

Run: `VV_GPL_RENDERERS_DIR=/nonexistent pnpm --filter web exec playwright test --config playwright.config.ts b-gpl-renderers-real.spec.ts`
Expected: 5 skipped（CI 形态，整文件加载不报错）。

Run: `pnpm --filter web exec playwright test --config playwright.config.ts b-gpl-renderers-real.spec.ts --project=chromium`
（本地 `.temp/gpl-renderers-build` 在场；缺 `apps/web/build` 时先 `pnpm --filter web build:e2e`）
Expected: PASS（5 用例）。若实测失败，按缺陷修复纪律先定位根因（路由对 worker 子请求、WebGL 环境、上游 DOM 差异等），必要时按 spec §7 处置，不得以弱化断言收场。

- [ ] **Step 4: Commit**

```bash
git add apps/web/e2e/b-gpl-renderers-real.spec.ts
git commit -m "test(e2e): add real renderer coverage for GPL CAD/3D with demo samples"
```

---

### Task 4: GPLR 域文档与索引

**Files:**
- Create: `docs/e2e/gpl-renderers.md`
- Modify: `docs/e2e/README.md`（§2.1 特性域表增行）
- Modify: `tools/gpl-renderers-builder/smoke.mjs`（头注指向真实渲染 spec）

**Interfaces:**
- Consumes: 既有 GPLR-01~06（spec 2026-12-29 §5.6）与 Task 1~3 的 GPLR-07~12、GPLR-20~24。
- Produces: 域文档与索引行（体例对齐 `docs/e2e/file-viewer-foreign-bridge.md` / `grammar-multi-base.md`）。

- [ ] **Step 1: 写 `docs/e2e/gpl-renderers.md`**

至少包含：
- 头注：来源（`docs/superpowers/specs/2026-12-29-gpl-optional-cad-3d-renderers-design.md` §5.6/§5.7 + `docs/superpowers/specs/2026-12-30-gpl-renderers-test-completion-design.md`）；脚本 `apps/web/e2e/b-gpl-renderers.spec.ts`（夹具 GPLR-01~12）与 `apps/web/e2e/b-gpl-renderers-real.spec.ts`（真实 GPLR-20~24）。
- §1 目的与来源：夹具域测 opt-in 设置/整包 manifest 契约/错误卡/懒加载/嵌套派发；真实域测真实上游渲染器（cad-viewer/dwf-viewer/libredwg/three/OCCT wasm）与真实可选包 + demo 样例。
- §2 场景清单：逐条表格（编号/前置/步骤/期望/备注），涵盖 GPLR-01~12 与 GPLR-20~24（可简述 01~06 既有场景 + 详列 07~12 与 20~24）。
- §3 真实渲染域装置：包目录解析与 skip 口径（`VV_GPL_RENDERERS_DIR` / `.temp/gpl-renderers-build`；缺包/版本不符/离线/429/503 skip；404 判红）；同源 `/gpl-renderers/` 与跨源 `https://gpl-renderers.test/` 两档伺服（context 级路由、读盘 MIME/ACAO、hits 证据）；demo 样例 URL 表（10 个文件 + 字节数，注明排除 17MB 的 `house.dwfx`、运行期抓取不入库）；断言纪律（就绪属性 + 解析计数 + 画布/原生面 + 请求证据 + 零错误卡/pageerror；不钉上游 i18n 文案；不读像素）。
- §4 环境与数据：`build:e2e` 前提、`serviceWorkers:'block'`、chromium-only（真实用例）、CI 形态（缺包全 skip）与本地执行命令。
- §5 边界：不覆盖 geo3d/IFC 说明态；不测像素级出图；不在 CI 构建可选包；真实域名第三方可用性（404 判红、离线 skip）。

- [ ] **Step 2: 更新索引与 smoke 注释**

1. `docs/e2e/README.md` §2.1 特性域表末尾（或 `file-viewer 桥接渲染器跨边界` 行附近）加入一行：

```md
| GPL 可选 CAD / 3D 渲染器（opt-in 设置、整包 manifest 契约、真实可选包 + demo 站样例渲染） | [gpl-renderers.md](gpl-renderers.md) | GPLR-01~12（夹具，CI 恒跑）、GPLR-20~24（真实包 + 真实样例，本地条件跑、缺包/离线 skip） | 2026-12-29-gpl-optional-cad-3d-renderers-design.md + 2026-12-30-gpl-renderers-test-completion-design.md |
```

2. `tools/gpl-renderers-builder/smoke.mjs` 头注在「自动化 e2e 夹具见 `apps/web/e2e/b-gpl-renderers.spec.ts`」后补一句：真实包 + demo 样例的真实渲染用自动化为 `apps/web/e2e/b-gpl-renderers-real.spec.ts`（先按上面命令构成本目录后本地运行，缺包/离线 skip，不进 CI）。

- [ ] **Step 3: 验证文档锚与守卫**

Run: `node tools/e2e-scenario-id-guard.mjs check`
Expected: 通过（GPLR- 新编号跨文件唯一）。

- [ ] **Step 4: Commit**

```bash
git add docs/e2e/gpl-renderers.md docs/e2e/README.md tools/gpl-renderers-builder/smoke.mjs
git commit -m "docs(e2e): document GPL renderers domain and real render tests"
```

---

### Task 5: README 维护（对照上次更新后的变更）

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: `git log` 自上次 README 实质更新（`09a0a2fe` 及此后）以来的变更、`apps/web/e2e/settings-groups.ts`（14 组）、`apps/web/src/lib/settings/StorageSection.svelte`（八分类）、`docs/superpowers/specs/2026-12-29-gpl-optional-cad-3d-renderers-design.md`。
- Produces: 与现状一致的 README（功能矩阵 / 文案事实）。

- [ ] **Step 1: 盘点差异**

Run: `git log --oneline 09a0a2fe..HEAD -- README.md apps/web/src/lib/settings apps/web/src/lib/i18n/catalogs docs/superpowers/specs | head -40` 并对照 `README.md` 逐项核对。至少确认以下已发现项：
- 功能矩阵「设置」行写「全屏页十二组」且列表缺 `Markdown`、`网络资源` 两组；现状为 **十四组**（`apps/web/e2e/settings-groups.ts`：外观/语言与辅助功能/字体/代码视图/图表/打开方式/Markdown/布局/搜索与排除/自动刷新/计算/存储与数据/网络资源/关于）。
- 同行「存储与数据：七分类」与 `StorageSection.svelte` 的 **八分类**（读该文件确认八个分类名称后改写）。
- 功能矩阵缺少 GPL 可选 CAD / 3D 渲染器能力行：新增一行（`CAD / 3D 可选渲染器`），说明默认关闭、设置中心「网络资源 → GPL 可选渲染器」填自托管基址保存后刷新生效、`.dxf/.dwg/.dwf/.dwfx/.xps` → `foreign-cad`、28 个模型扩展名 → `foreign-model`（`.gltf` code 保留 open-as 候选）、许可/获取见「发布产物 → GPL 可选 CAD / 3D 渲染器包」。
- 核对「TopBar 计算策略可切换」等陈旧 UI 指称（TopBar 已退役，现状为设置中心「计算」组/状态栏入口，按源码实际改写或删除）。
- 核对「代码/文本」行语言计数与当前生成物/文档口径一致（如与 docs 不一致按当前实况订正，拿不准则不改并在 commit message 说明）。

- [ ] **Step 2: 改写 README 并自查**

只做事实同步，不改结构、不删既有许可/发布章节内容；每条改动有源码/文档依据。

- [ ] **Step 3: 门禁**

Run: `pnpm lint`；`git diff --stat` 只含 README 预期改动。
Expected: lint 通过。

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs(readme): sync settings groups, storage categories and GPL renderers feature row"
```

---

## Final Verification & Rollout（控制器收口）

- 全量相关门禁：`pnpm lint`、`pnpm typecheck`、`pnpm vitest run`（受影响域或无产品变更时抽跑 + 记录）、`node tools/e2e-scenario-id-guard.mjs check`。
- e2e 门禁：`node .temp/e2e-gate/run.mjs --label gpl-tests --spec e2e/b-gpl-renderers.spec.ts --spec e2e/b-gpl-renderers-real.spec.ts`（默认含 `build:e2e`；本机 `.temp/gpl-renderers-build` 在场时真实用例应 PASS）；另跑 `VV_GPL_RENDERERS_DIR=/nonexistent ...` 验证 skip 形态。
- 推送：origin 为 GitHub，按本机约定用 push 包装命令（`push -h` 查看用法）推送 `main`。
- CI：watch 全部 workflow，任一失败即定位修复（修完重推）直至全绿；记录最终 run 链接与结论。
