# GPL 可选 CAD / 3D 渲染器 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按方案 A 把 file-viewer 的 CAD 与 3D 渲染器作为独立 GPL 可选包（`@bhxch/vviewer-gpl-renderers`）接入 vviewer web/desktop：主资产保持 Apache-2.0 干净，用户显式配置 base URL 后运行期按需加载。

**Architecture:** 新 `tools/gpl-renderers-builder/` 从钉版 npm 包/source 归档构建自包含可选包（ESM + host-core 静态 shim + 资产切片 + `LICENSES/` + `SOURCE/`）；`apps/web` 新增设置键、纯配置模块、共享 foreign 挂载核心与 GPL 加载器，在 `viewer.ts` 装配期按设置快照注册 lazy 包装渲染器；发布链新增 GPL 渲染器 runtime/source 资产与独立 npm 发布 job，web-release-gate 加 negative 断言。

**Tech Stack:** TypeScript 7.1 / Svelte 5 runes / SvelteKit 3 / Vite 8 (rolldown) / vitest 5 / Playwright / Node 26 scripts / GitHub Actions。

**Spec:** `docs/superpowers/specs/2026-12-29-gpl-optional-cad-3d-renderers-design.md`（实现者必须同时读设计稿；本计划从设计稿推导，任务里的精确值优先）。

## Global Constraints

- Svelte 全局强制 runes：新增/修改 `.svelte` 与 `.svelte.ts` 只用 `$state`/`$derived`/`$props`/`$effect` 等，禁 legacy 语法与 `svelte-ignore` 绕过（AGENTS.md）。
- 前端 UI 改动遵循 `docs/design/frontend-conventions.md`（§3 i18n：zh-CN/en 双侧对称、key 三段 `{域}.{模块}.{语义}`、非显示串不进目录；§4 a11y：role=status 等）与 `docs/design/semantic-components.md`（复用清单；新增 `role="status"` 行先登记表 1 后使用，`designDocAnchors.test.ts` 守锚）。
- 主 workspace（根 `package.json` / `apps/web/package.json` / `pnpm-lock.yaml`）**不得**新增任何 copyleft 渲染器依赖：`@file-viewer/renderer-cad`、`@file-viewer/renderer-3d`、`@flyfish-dev/cad-viewer`、`dwf-viewer`、`@mlightcad/libredwg-web`、`occt-import-js` 一律只在构建器临时目录安装/解包。
- 上游版本钉 `@file-viewer/core@3.4.2` 同版：`@file-viewer/renderer-cad@3.4.2`、`@file-viewer/renderer-3d@3.4.2`、`@file-viewer/geometry-engine@3.4.2`、`@flyfish-dev/cad-viewer@0.8.5`、`dwf-viewer@0.6.8`、`@mlightcad/libredwg-web@0.7.9`、`occt-import-js@0.0.23`、`three@0.187.0`、`@file-viewer/assets-cad@3.4.2`、`@file-viewer/assets-model@3.4.2`。
- 渲染器 id 固定 `foreign-cad` / `foreign-model`；扩展名集合固定：cad = `dxf,dwg,dwf,dwfx,xps`（5）；model = `glb,gltf,obj,stl,ply,fbx,dae,3ds,3mf,amf,usd,usda,usdc,usdz,kmz,step,stp,iges,igs,ifc,3dm,brep,pcd,wrl,vrml,xyz,vtk,vtp`（28）。合计 33，唯一与 `GENERATED_EXTENSIONS` 交集为 `gltf`。
- 设置键固定 `gplRenderers.base`（默认 `''` = 禁用）；合法值：`https://…/` 或同源绝对路径 `/…/`（非 `//`），无空白/query/hash，以 `/` 结尾。
- 可选包 `manifest.json`：`schemaVersion: 1`、`coreVersion: "3.4.2"`、`assetsBase: "assets/viewer/"`、`renderers` 恰为 `{cad, model}` 两键（`id/entry/export/extensions` 与宿主常量表逐字一致）；整包契约，任一不符整份拒绝（fail-closed）。
- 许可/源码：`LICENSES/` 全文 + `THIRD_PARTY_NOTICES.md` + `SOURCE-MANIFEST.json` + `SOURCE/`；npm 包同 tarball 附 `SOURCE/`；Release 出 `vviewer-gpl-renderers-<ver>.tar.zst` 与 `vviewer-gpl-renderers-source-<ver>.tar.zst`（gpl / gpl-source 类别）。
- 重试边界：manifest fetch 可重拉；entry import 失败重试追加 `?retry=<n>`；chunk 级失败不承诺同页重试成功，错误文案须提示刷新页面。
- 提交：Conventional Commits；每个 task 结束时提交一次（测试 + 实现 + 文档同 task）；不 push。
- 验证命令统一 `pnpm vitest run <paths>`（根 vitest config 已含 `tools/*/test`、`apps/web/src/**`）；不要跑全量 e2e 代替单测。

## Review Focus

1. **恶意/畸形 base URL**：`gplRenderers.base` 为空、含空白、`//host/`、`javascript:`、`data:`、无尾斜杠时必须保持禁用，绝不产生动态 import 或网络请求。（Task 1/2 测试钉死）
2. **manifest 整包契约**：缺 `cad`/`model` 任一键、多键、`extensions` 不一致、`coreVersion` 错误、`entry` 含 `../` 或 scheme 时必须整体拒绝且不 import entry；不得出现「部分可用」。（Task 4 测试钉死）
3. **主线程/渲染健壮性**：可选包不可达、entry/chunk 加载失败、宿主全局槽缺失、handler 抛错时走既有错误卡，不白屏不悬挂，且资产基座在失败后仍恢复（finally）。（Task 3/4/10 钉死）
4. **资产基座交叉**：GPL 组与既有 foreign 组并发 mount / 嵌套派发时共享串行队列，GPL 基座不泄漏给后续组。（Task 3 钉死）
5. **`.gltf` 与禁用态**：未启用时 `.gltf` 仍归 `code` 且无 GPL 扩展名被认领；启用后 `.gltf` 归 `foreign-model` 但 `code` 仍是 open-as 候选；en/zh label 齐备。（Task 4/5/10 钉死）

---

### Task 1: 纯配置模块 `gplRenderersConfig` 与规格 JSON

**Files:**
- Create: `apps/web/src/lib/gplRenderersSpecs.json`
- Create: `apps/web/src/lib/gplRenderersConfig.ts`
- Test: `apps/web/src/lib/gplRenderersConfig.test.ts`

**Interfaces:**
- Produces: `GPL_RENDERER_SPECS: readonly GplRendererSpec[]`（顺序 `cad`, `model`）、`GPL_RENDERER_KINDS: readonly ['cad','model']`、`type GplRendererKind = 'cad' | 'model'`、`gplRenderersBaseOk(value: string): boolean`、`normalizeGplRenderersBase(raw: unknown): string`、`resolveGplRenderersBase(settings: { gplRenderers: { base: string } }): string`。
- `GplRendererSpec = { kind: 'cad'|'model'; id: 'foreign-cad'|'foreign-model'; entry: string; exportName: 'cadRenderer'|'modelRenderer'; labelKey: 'viewer.renderer.foreign-cad'|'viewer.renderer.foreign-model'; extensions: readonly string[] }`（从 JSON 读取 `kind/id/entry/export/labelKey/extensions`，字段名映射 `export`→`exportName`）。

- [ ] **Step 1: Write the failing test** `apps/web/src/lib/gplRenderersConfig.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import {
  GPL_RENDERER_SPECS,
  gplRenderersBaseOk,
  normalizeGplRenderersBase,
  resolveGplRenderersBase
} from './gplRenderersConfig';

describe('GPL_RENDERER_SPECS', () => {
  it('exactly cad + model with fixed ids and extensions (33 unique)', () => {
    expect(GPL_RENDERER_SPECS.map((s) => s.kind)).toEqual(['cad', 'model']);
    expect(GPL_RENDERER_SPECS.map((s) => s.id)).toEqual(['foreign-cad', 'foreign-model']);
    expect(GPL_RENDERER_SPECS[0]!.extensions).toEqual(['dxf', 'dwg', 'dwf', 'dwfx', 'xps']);
    expect(GPL_RENDERER_SPECS[1]!.extensions).toHaveLength(28);
    const all = GPL_RENDERER_SPECS.flatMap((s) => s.extensions);
    expect(new Set(all).size).toBe(33);
    expect(GPL_RENDERER_SPECS.map((s) => s.exportName)).toEqual(['cadRenderer', 'modelRenderer']);
    expect(GPL_RENDERER_SPECS.map((s) => s.entry)).toEqual(['dist/cad/index.js', 'dist/model/index.js']);
  });
});

describe('gplRenderersBaseOk', () => {
  it('accepts empty (disabled), https dir URL, same-origin dir path', () => {
    for (const ok of ['', 'https://example.com/gpl-renderers/', 'https://cdn.example/gpl/', '/gpl-renderers/']) {
      expect(gplRenderersBaseOk(ok), ok).toBe(true);
    }
  });
  it('rejects unsafe or malformed values', () => {
    for (const bad of [
      ' ', 'https://example.com/gpl-renderers', 'http://example.com/gpl/', '//example.com/gpl/',
      'javascript:alert(1)/', 'data:text/javascript,1/', 'blob:https://x/y/', '/a b/', 'https://x/a?b=/',
      'https://x/a#b/', 'https://user:pw@x/a/', 'gpl-renderers/'
    ]) {
      expect(gplRenderersBaseOk(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('normalizeGplRenderersBase / resolveGplRenderersBase', () => {
  it('trims; returns valid string unchanged; invalid -> empty string', () => {
    expect(normalizeGplRenderersBase('  https://x/gpl/  ')).toBe('https://x/gpl/');
    expect(normalizeGplRenderersBase('/local/')).toBe('/local/');
    expect(normalizeGplRenderersBase('http://x/')).toBe('');
    expect(normalizeGplRenderersBase(42)).toBe('');
    expect(normalizeGplRenderersBase('')).toBe('');
  });
  it('resolve reads settings.gplRenderers.base through normalize', () => {
    expect(resolveGplRenderersBase({ gplRenderers: { base: 'https://x/gpl/' } })).toBe('https://x/gpl/');
    expect(resolveGplRenderersBase({ gplRenderers: { base: 'bad' } })).toBe('');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/web/src/lib/gplRenderersConfig.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: Implement JSON + module**

`gplRenderersSpecs.json` 内容即 Global Constraints 的 33 扩展名与 `entry/export/labelKey/id`，键为 `cad`/`model`。`gplRenderersConfig.ts`：`gplRenderersBaseOk` 实现规则——`value === ''` 真；含空白假；以 `/` 开头时 `!/^\/\//.test(value) && value.endsWith('/')`；否则 `new URL(value)` 须 `protocol === 'https:'`、`hostname !== ''`、`username === ''`、`password === ''`、无 `search`/`hash`、`pathname.endsWith('/')` 且原串以 `/` 结尾。`normalizeGplRenderersBase`：非字符串 → `''`；`trim()` 后空 → `''`；`gplRenderersBaseOk(v)` → `v`，否则 `''`。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run apps/web/src/lib/gplRenderersConfig.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/gplRenderersSpecs.json apps/web/src/lib/gplRenderersConfig.ts apps/web/src/lib/gplRenderersConfig.test.ts
git commit -m "feat(web): add GPL renderer specs and base URL validation config"
```

---

### Task 2: 设置 schema、归一/校验、CdnSection 输入与 i18n

**Files:**
- Modify: `apps/web/src/lib/stores/settings.ts`（`Settings` 类型、`DEFAULTS`、`defaults()`、`normalizeSettings`）
- Modify: `apps/web/src/lib/settingsDraft.ts`（`validateSettings`）
- Modify: `apps/web/src/lib/settings/CdnSection.svelte`（末尾新增一行输入 + 错误行 + 两条 hint）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts` 与 `apps/web/src/lib/i18n/catalogs/en/settings.ts`
- Modify: `docs/design/semantic-components.md`（表 1 登记 CdnSection 新 `role="status"` 行，按现有行格式）
- Test: `apps/web/src/lib/stores/settings.test.ts`、`apps/web/src/lib/settingsDraft.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `gplRenderersBaseOk`。
- Produces: `Settings.gplRenderers: { base: string }`；`DEFAULTS.gplRenderers = { base: '' }`；`normalizeSettings` 非法/缺省 → `{ base: '' }`；`validateSettings` 对 `gplRenderers.base` 非空非法 → issue `{ field: 'gplRenderers.base', message: t('settings.issue.gplRenderersBase') }`。

- [ ] **Step 1: Write failing tests**

在 `settings.test.ts` 增加：
```ts
it('gplRenderers.base 归一：合法 https/同源路径保留，非法/脏类型归空', () => {
  expect(normalizeSettings({ gplRenderers: { base: 'https://x/gpl/' } }).gplRenderers).toEqual({ base: 'https://x/gpl/' });
  expect(normalizeSettings({ gplRenderers: { base: '/local/' } }).gplRenderers).toEqual({ base: '/local/' });
  for (const bad of ['http://x/', 'https://x/no-slash', 'javascript:x/', 123, null]) {
    expect(normalizeSettings({ gplRenderers: { base: bad } }).gplRenderers).toEqual({ base: '' });
  }
  expect(normalizeSettings({}).gplRenderers).toEqual({ base: '' });
});
```
在 `settingsDraft.test.ts` 增加：
```ts
it('gplRenderers 校验镜像：非法 base 标红阻断；合法/空通过；未知键报错', () => {
  expect(validateSettings({ gplRenderers: { base: 'https://x/gpl/' } })).toEqual([]);
  expect(validateSettings({ gplRenderers: { base: '' } })).toEqual([]);
  const bad = validateSettings({ gplRenderers: { base: 'http://x/' } });
  expect(bad.some((i) => i.field === 'gplRenderers.base')).toBe(true);
  const extra = validateSettings({ gplRenderers: { base: '', foo: 1 } });
  expect(extra.some((i) => i.field === 'gplRenderers.foo')).toBe(true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run apps/web/src/lib/stores/settings.test.ts apps/web/src/lib/settingsDraft.test.ts`
Expected: FAIL（`gplRenderers` 不存在/断言失败）。

- [ ] **Step 3: Implement schema + normalize + validate + UI + i18n**

- `settings.ts`：`DEFAULTS` 新增 `gplRenderers: { base: '' }`；`defaults()` 展开 copy；`normalizeSettings` 在 cdn 节后加 `gplRenderers` 节白名单（对象守卫 + `typeof base === 'string' && gplRenderersBaseOk(base)` 否则 `''`）。
- `settingsDraft.ts`：`validateSettings` 加 `raw.gplRenderers` 分支（非对象→`mustBeObject`；未知键→`unknownField`；`base` 非字符串或非空且 `!gplRenderersBaseOk` → `settings.issue.gplRenderersBase`；空串合法）。
- `CdnSection.svelte`：新增 `gplRenderersInvalid = $derived(draft.gplRenderers.base !== '' && !gplRenderersBaseOk(draft.gplRenderers.base))`；`onGplRenderersInput` 写入 `draft.gplRenderers.base = (e.currentTarget as HTMLInputElement).value.trim(); touch();`；在 `</section>` 前追加：
  - `<label class="vv-settings-theme-row"><span>{t('settings.cdn.gplLabel')}</span><input type="text" value={draft.gplRenderers.base} placeholder={t('settings.cdn.gplPlaceholder')} oninput={onGplRenderersInput} aria-label={t('settings.cdn.gplInputLabel')} aria-invalid={gplRenderersInvalid} /></label>`
  - `{#if gplRenderersInvalid}<div class="vv-settings-note" role="status">{t('settings.cdn.gplError')}</div>{/if}`
  - 两条 `<div class="vv-settings-hint">{t('settings.cdn.gplHint')}</div>` 与 `gplLicenseHint`。
- i18n zh/en 双侧新增键（key 与 zh 值）：
  `settings.cdn.gplLabel`: `GPL 可选渲染器（CAD / 3D）` / `GPL optional renderers (CAD / 3D)`；
  `settings.cdn.gplInputLabel`: `GPL 可选渲染器包地址` / `GPL optional renderers package URL`；
  `settings.cdn.gplPlaceholder`: `https://example.com/gpl-renderers/`（两侧同值）；
  `settings.cdn.gplError`: `地址不合法：需为以 / 结尾的 https 地址或同源路径` / `Invalid URL: must be an https URL or same-origin path ending with /`；
  `settings.cdn.gplHint`: `留空 = 不启用。解包可选包为静态目录后填入其地址；保存后刷新页面生效` / `Empty = disabled. Unpack the optional package as a static directory and enter its URL; takes effect after saving and reloading`；
  `settings.cdn.gplLicenseHint`: `可选包含 AGPL-3.0 / GPL-3.0 / LGPL-2.1 组件，许可全文与对应源码随包提供（LICENSES/、SOURCE/）` / `The optional package contains AGPL-3.0 / GPL-3.0 / LGPL-2.1 components; license texts and corresponding sources ship with it (LICENSES/, SOURCE/)`；
  `settings.issue.gplRenderersBase`: `须为空或以 / 结尾的 https 地址 / 同源路径` / `Must be empty or an https URL / same-origin path ending with /`。
- 编辑后执行 `rg -n 'role="status"' apps/web/src/lib/settings/CdnSection.svelte` 取新行号，在 `docs/design/semantic-components.md` 表 1 按既有格式追加该锚点行（语义：GPL 可选渲染器 URL 校验提示）。

- [ ] **Step 4: Run tests**

Run: `pnpm vitest run apps/web/src/lib/stores/settings.test.ts apps/web/src/lib/settingsDraft.test.ts apps/web/src/lib/designDocAnchors.test.ts apps/web/src/lib/i18n`
Expected: PASS（若有既存测试断言 DEFAULTS 精确键集，按新增 `gplRenderers` 同步更新期望）。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/stores/settings.ts apps/web/src/lib/settingsDraft.ts apps/web/src/lib/settings/CdnSection.svelte apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts apps/web/src/lib/i18n/catalogs/en/settings.ts docs/design/semantic-components.md apps/web/src/lib/stores/settings.test.ts apps/web/src/lib/settingsDraft.test.ts
git commit -m "feat(web): add GPL optional renderers setting and settings UI"
```

---

### Task 3: 抽取共享 foreign 挂载核心 `foreignMountCore`

**Files:**
- Create: `apps/web/src/lib/foreignMountCore.ts`
- Modify: `apps/web/src/lib/foreignRenderers.ts`
- Test: `apps/web/src/lib/foreignMountCore.test.ts`
- Regression: `apps/web/src/lib/foreignRenderers.test.ts`、`apps/web/src/lib/foreignRenderersMount.test.ts` 必须原样通过

**Interfaces:**
- Produces（供 Task 4 用）：
  ```ts
  export type ForeignPlugin = FileViewerRendererPlugin<FileRenderHandler<FileViewerRenderedInstance, HTMLDivElement>>;
  export interface ForeignGroupMountSpec {
    id: string;
    load: () => Promise<ForeignPlugin>;
    assetBaseFor?: (ext: string) => string | null;
    assemblyBase: () => string;
    prepareHost?: (core: typeof import('@file-viewer/core')) => Promise<void> | void;
  }
  export function createForeignGroupMount(spec: ForeignGroupMountSpec): ForeignMount;
  ```
- 共享状态（模块级单例）：`coreModule`、`appliedAssetBase`、`mountQueueTail`、`nestedForeignTargets` 全部只在 `foreignMountCore.ts` 持有；`foreignRenderers.ts` 删除这些私有副本，`pluginMount(load, groupId)` 改为委托：
  ```ts
  createForeignGroupMount({
    id: groupId,
    load,
    assetBaseFor: (ext) => { const pkg = foreignGroupAssetPackage(groupId, ext); return pkg ? resolveForeignAssetPackageBase(pkg, assemblyForeignBase()) : null; },
    assemblyBase: assemblyForeignBase
  })
  ```
- 语义保持：无 `prepareHost` 时顺序与旧实现一致（`Promise.all([import('@file-viewer/core'), load()])`）；有 `prepareHost` 时顺序为 `import('@file-viewer/core')` → `await prepareHost(core)` → `await load()`；顶层 mount 仍入共享串行队列，嵌套 target 豁免；基座切换/恢复/zoom/dispose 逻辑逐字迁移。

- [ ] **Step 1: Write failing test** `apps/web/src/lib/foreignMountCore.test.ts`

mock `@file-viewer/core` 记录事件（`vi.hoisted`）：`setDefaultFileViewerAssetBaseUrl` 更新 `state.base` 并 push `base:<v>`，`createRendererRegistry`/`createFileViewerRendererDispatcher` 让 handler push `handler:<state.base>` 并返回 `{ unmount: () => {} }`，`findFileViewerZoomProvider: () => null`。测试：
```ts
it('prepareHost runs after core import and before load; handler receives switched asset base; base restored', async () => {
  const events: string[] = [];
  const mount = createForeignGroupMount({
    id: 'gpl-test',
    assemblyBase: () => 'https://base.test/',
    assetBaseFor: (ext) => (ext === 'dxf' ? 'https://gpl.test/assets/' : null),
    prepareHost: async () => { events.push('prepare'); },
    load: async () => { events.push('load'); return plugin({ handler }); }
  });
  await mount(args({ name: 'a.dxf' }));
  expect(events).toEqual(['prepare', 'load', 'handler']);
  // events from mock: base switch to gpl before handler, restored to base after
  expect(h.baseEvents).toEqual(['https://base.test/', 'https://gpl.test/assets/', 'https://base.test/']);
  expect(h.handlerSeenBase).toEqual(['https://gpl.test/assets/']);
});
it('two top-level mounts are serialized (no overlap) and failure does not poison queue', async () => {
  // first mount handler gated by promise; start m2 before releasing m1; assert start/end order
  // then third mount after a rejecting load still succeeds
});
```
（测试 helper `args()` 构造最小 `ForeignMountArgs`：`data: new Uint8Array([1])`, `file: new File([new Uint8Array([1])], name)`, `name`, `target: document.createElement('div')`, `signal: new AbortController().signal`, `renderNested: async () => {}`, `resolveSibling: async () => null`。）

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/web/src/lib/foreignMountCore.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: Implement extraction**

把 `foreignRenderers.ts:133-255` 的状态与 `pluginMount` 主体移入 `foreignMountCore.ts` 并参数化；`foreignRenderers.ts` 保留 `FOREIGN_GROUP_ASSET_PACKAGE`、`assemblyForeignBase`、`FOREIGN_GROUPS`、`wireDesignOrDataSeam`、`withSingleFileShpGuard`、`createForeignFileRenderers` 等，行为不变。注意 `foreignRenderers.ts` 不再 import `disposeForeignRendered`/`markForeignNestedDepth` 等仅核心使用的符号（保持 lint 无未用 import）。

- [ ] **Step 4: Run tests**

Run: `pnpm vitest run apps/web/src/lib/foreignMountCore.test.ts apps/web/src/lib/foreignRenderers.test.ts apps/web/src/lib/foreignRenderersMount.test.ts`
Expected: 全部 PASS（回归测试不得修改断言）。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/foreignMountCore.ts apps/web/src/lib/foreignRenderers.ts apps/web/src/lib/foreignMountCore.test.ts
git commit -m "refactor(web): extract shared foreign mount core for optional renderers"
```

---

### Task 4: GPL 运行期加载器、渲染器工厂与 i18n

**Files:**
- Create: `apps/web/src/lib/gplRenderers.ts`
- Create: `apps/web/src/lib/gplRenderers.test.ts`
- Modify: `apps/web/vite.config.ts`（define `import.meta.env.VV_FILE_VIEWER_CORE_VERSION`）
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/viewer.ts`、`en/viewer.ts`、`zh-CN/errors.ts`、`en/errors.ts`
- Modify: `apps/web/src/lib/foreignRenderers.test.ts`（label key 计数：`viewer.renderer.foreign-*` 20 → 22，注释同步）

**Interfaces:**
- Consumes: Task 1 的 specs/validation；Task 3 的 `createForeignGroupMount`；`@bhxch/vviewer-render-foreign` 的 `wrapFileViewerRenderer`；`./foreignAssets` 的 `resolveForeignAssetBase`（用于 assemblyBase 快照）。
- Produces:
  ```ts
  export const HOST_CORE_SYMBOL: symbol; // Symbol.for('vviewer.file-viewer-host-core.v1')
  export const HOST_CORE_ASSETS_SYMBOL: symbol; // Symbol.for('vviewer.file-viewer-host-core-assets.v1')
  export interface GplManifest { schemaVersion: 1; coreVersion: string; assetsBase: string; renderers: { cad: GplManifestRenderer; model: GplManifestRenderer } }
  export interface GplManifestRenderer { id: string; entry: string; export: string; extensions: string[] }
  export function validateGplManifest(raw: unknown, expectedCoreVersion: string): GplManifest;
  export type GplModuleImporter = (url: string) => Promise<unknown>;
  export function __setGplLoaderHooksForTest(hooks: { importModule?: GplModuleImporter; fetchManifest?: (url: string) => Promise<unknown>; resolveHostCore?: () => Promise<{ core: unknown; assets: unknown }> } | null): void;
  export function loadGplPlugin(kind: GplRendererKind, baseUrl: string): Promise<ForeignPlugin>;
  export function createGplForeignRenderers(opts: { baseUrl: string; nestedDispatch: NestedDispatch }): Renderer[];
  export function withGltfCodeCandidate(codeRenderer: Renderer): Renderer; // 原样返回新对象，altExtensions 追加 'gltf'（去重保序）
  ```
- 运行期读取 `HOST_CORE_VERSION`：`(import.meta as { env?: { VV_FILE_VIEWER_CORE_VERSION?: string } }).env?.VV_FILE_VIEWER_CORE_VERSION ?? ''`；`vite.config.ts` 在 define 块加 `'import.meta.env.VV_FILE_VIEWER_CORE_VERSION': JSON.stringify(hostCoreVersion)`，值从 `apps/web/package.json` 读 `dependencies['@file-viewer/core']`（`JSON.parse(readFileSync(...,'utf8'))`）。
- loader 行为（按设计 §5.3）：全局槽先写再 import——`loadGplPlugin` 调 `hooks.resolveHostCore()`（缺省实现 `async () => { const [core, assets] = await Promise.all([import('@file-viewer/core'), import('@file-viewer/core/assets')]); return { core, assets }; }`）并把返回的 core/assets 命名空间写入两个 `Symbol.for` 槽，然后才 `importModule(entryUrl)`；manifest 按 base 成功缓存；整份校验（键集恰 `{cad, model}`、字段与 `GPL_RENDERER_SPECS` 逐字、coreVersion 精确匹配、entry 合法相对路径）；entry URL = `new URL(entry, base).href`；成功结果按 `base + '|' + kind` 缓存；失败不写成功缓存；entry import 失败重试（第 2+ 次）URL 追加 `?retry=<n>`（n 从 1 递增）；错误消息全部经 `translate`（`./i18n/core`）取自 catalogs：`errors.gplRenderers.manifestFailed`、`invalidManifest`（`{reason}`）、`coreMismatch`（`{expected}` `{actual}`）、`loadFailed`（`{reason}`，zh 文案末尾含「若持续失败请刷新页面重试」/ en 含 "reload the page"）。
- `createGplForeignRenderers`：逐 spec 构造 `wrapFileViewerRenderer({ id, label: '', extensions, nestedDispatch, mount: createForeignGroupMount({ id, load: () => loadGplPlugin(kind, baseUrl), assetBaseFor: () => new URL(assetsBase, baseUrl).href, assemblyBase: () => resolveForeignBase(loadSettings()), prepareHost: async (core) => { const assets = await import('@file-viewer/core/assets'); (globalThis as any)[HOST_CORE_SYMBOL] = core; (globalThis as any)[HOST_CORE_ASSETS_SYMBOL] = assets; } }) })`；label 用 getter `t(spec.labelKey)`（同 `foreignRenderers.ts:624-631` 形态）。`assetsBase` 来自最近一次成功加载该 base 的 manifest（manifest 缓存保存 `{ manifest, base }`；load 阶段写入；assetBaseFor 读取缓存 manifest 的 `assetsBase ?? 'assets/viewer/'`；未加载前 mount 不会调用 assetBaseFor 因为 load 在 dispatcher 构建时先于 handler 调用？注意顺序：pluginMount 的 `loadDispatcher` 调 `load()`，在 `mountBody` 里 `d.handler` 之前；在 `mountBody` 中 `assetBaseFor` 是在 `await loadDispatcher()` 之后调用，故 manifest 已在缓存；测试须验证该顺序）。

- [ ] **Step 1: Write failing tests** `gplRenderers.test.ts`

覆盖（用 `__setGplLoaderHooksForTest`，`beforeEach` 设 `vi.stubEnv('VV_FILE_VIEWER_CORE_VERSION', '3.4.2')`，`afterEach` 清 hooks/`vi.unstubAllEnvs()`）：
```ts
const validManifest = { schemaVersion: 1, coreVersion: '3.4.2', assetsBase: 'assets/viewer/', renderers: {
  cad: { id: 'foreign-cad', entry: 'dist/cad/index.js', export: 'cadRenderer', extensions: ['dxf','dwg','dwf','dwfx','xps'] },
  model: { id: 'foreign-model', entry: 'dist/model/index.js', export: 'modelRenderer', extensions: [/* 28 与同表 */] }
}};
```
- `validateGplManifest`：合法通过；缺 `model`、多 `extra`、cad extensions 改一项、coreVersion '9.9.9'、entry `'../evil.js'`、entry `'https://evil/x.js'`、非对象/非法 schema 全部 throw，且错误 message 含对应 catalog 文案片段。
- `loadGplPlugin` 顺序/全局槽：hooks `resolveHostCore` 返回 `{core: coreSentinel, assets: assetsSentinel}`；`importModule` 断言 `(globalThis as any)[HOST_CORE_SYMBOL] === coreSentinel` 且 assets 槽同样，然后返回 `{ schemaVersion: 1, rendererId: spec.id, [spec.exportName]: fakePlugin }`；`fetchManifest` 返回 validManifest；断言 `await loadGplPlugin('cad', BASE)` 等于 fakePlugin。
- 成功缓存：连续两次 `loadGplPlugin('cad', BASE)` 仅一次 manifest fetch、一次 import。
- entry 重试：`importModule` 第一次 reject，第二次成功；断言第二次调用的 URL 为 `${BASE}dist/cad/index.js?retry=1`；manifest 只 fetch 一次。
- manifest fetch failure：`fetchManifest` 非 JSON/抛错第二次成功 → 重新请求；错误 message 含 `manifestFailed` 文案。
- 导出校验失败：模块缺 exportName / rendererId 不符 / schemaVersion 不符 → throw 且含 `loadFailed` 文案。
- `createGplForeignRenderers`：返回 2 个 renderer，ids/extensions 与 specs 一致；`label` 等于 zh viewer catalog 对应键；`withGltfCodeCandidate(codeRenderer).altExtensions` 含 `csv` 与 `gltf`（原对象未变）。
- 测试中 `fetchManifest` 返回 Promise.resolve(validManifest) 避免真实 fetch。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/web/src/lib/gplRenderers.test.ts`
Expected: FAIL。

- [ ] **Step 3: Implement module + vite define + i18n**

i18n 新增：
- viewer zh: `'viewer.renderer.foreign-cad': 'CAD 图纸'`、`'viewer.renderer.foreign-model': '3D 模型'`；en 对应 `'CAD drawings'`、`'3D models'`。
- errors zh: `'errors.gplRenderers.manifestFailed': '无法加载 GPL 可选渲染器清单：{base}'`、`'errors.gplRenderers.invalidManifest': 'GPL 可选渲染器包清单不合法：{reason}'`、`'errors.gplRenderers.coreMismatch': 'GPL 可选渲染器包与当前版本不兼容（期望 {expected}，实际 {actual}）'`、`'errors.gplRenderers.loadFailed': 'GPL 可选渲染器加载失败：{reason}。若持续失败请刷新页面重试'`；en 对等翻译（含 "{base}" 等相同占位符）。
- `foreignRenderers.test.ts` 中 `viewer.renderer.foreign-*` 计数 20 → 22（`!foreign-` 仍 10）。

- [ ] **Step 4: Run tests**

Run: `pnpm vitest run apps/web/src/lib/gplRenderers.test.ts apps/web/src/lib/foreignRenderers.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/gplRenderers.ts apps/web/src/lib/gplRenderers.test.ts apps/web/vite.config.ts apps/web/src/lib/i18n/catalogs/zh-CN/viewer.ts apps/web/src/lib/i18n/catalogs/en/viewer.ts apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts apps/web/src/lib/i18n/catalogs/en/errors.ts apps/web/src/lib/foreignRenderers.test.ts
git commit -m "feat(web): add GPL optional renderer loader and bridge factory"
```

---

### Task 5: `viewer.ts` 装配接线与 `.gltf` 候选保留

**Files:**
- Modify: `apps/web/src/lib/viewer.ts`（在 foreign 20 组 install 之后、`codeRenderer` install 之前）
- Test: `apps/web/src/lib/gplRenderersAssembly.test.ts`（新建）
- 必要时更新：`docs/e2e/i18n-locale.md` 等行号锚（仅当 anchor 测试因行移漂移）

**Interfaces:**
- Consumes: Task 4 的 `createGplForeignRenderers`、`withGltfCodeCandidate`；Task 1 的 `resolveGplRenderersBase`。
- Produces: `viewer.ts` 中装配块（顺序锚：diagram → foreign 20 → GPL（启用时）→ code → … → fallback）：
  ```ts
  const gplBase = browser ? resolveGplRenderersBase(loadSettings()) : '';
  if (gplBase !== '') {
    for (const r of createGplForeignRenderers({ baseUrl: gplBase, nestedDispatch: foreignNestedDispatch })) registry.install(r);
  }
  registry.install(gplBase !== '' ? withGltfCodeCandidate(codeRenderer) : codeRenderer);
  ```

- [ ] **Step 1: Write failing test** `apps/web/src/lib/gplRenderersAssembly.test.ts`

读 `viewer.ts` 源码断言锚 + 镜像注册表行为：
```ts
it('viewer.ts 源序：GPL 装配块位于 foreign 桥接 install 之后、codeRenderer install 之前，且带 browser 守卫', () => {
  const src = readFileSync(resolve('apps/web/src/lib/viewer.ts'), 'utf8');
  const foreignAt = src.indexOf('createForeignFileRenderers({ nestedDispatch: foreignNestedDispatch })');
  const gplAt = src.indexOf('createGplForeignRenderers({ baseUrl: gplBase, nestedDispatch: foreignNestedDispatch })');
  const codeAt = src.indexOf('registry.install(gplBase !== \'\' ? withGltfCodeCandidate(codeRenderer) : codeRenderer)');
  expect(foreignAt).toBeGreaterThan(-1);
  expect(gplAt).toBeGreaterThan(foreignAt);
  expect(codeAt).toBeGreaterThan(gplAt);
  expect(src).toMatch(/const gplBase = browser \? resolveGplRenderersBase\(loadSettings\(\)\) : '';/);
});
it('镜像装配：禁用 → gltf 归 code、无 foreign-cad/model；启用 → 33 扩展名归 GPL，gltf 的 open-as 候选含 code', () => {
  const reg = createRegistry();
  // 按 viewer 序安装 diagramFile/20 组/GPL(2)/code/…/fallback（可复用 diagramFile/foreign 真实工厂）
  // disabled:
  //   expect(reg.byExtension('gltf')?.id).toBe('code'); expect(reg.byId('foreign-cad')).toBeUndefined();
  // enabled:
  //   expect(reg.byExtension('dxf')?.id).toBe('foreign-cad');
  //   expect(reg.byExtension('glb')?.id).toBe('foreign-model');
  //   expect(reg.byExtension('gltf')?.id).toBe('foreign-model');
  //   expect(reg.candidatesOf('gltf').map(r => r.id)).toContain('code');
  //   expect(reg.byExtension('tsv')?.id).toBe('foreign-spreadsheet'); // 其它归属不变
});
```
镜像安装复用现有 `foreignRenderers.test.ts` 的安装清单（复制其最小镜像：diagramFile + foreign 20 组 + 新增 GPL 两组 + code + 其它内置 + fallback；不 require jest mock，直接 import 真实工厂）。GPL renderer 可由 `createGplForeignRenderers` 构造（当前测试环境无 `VV_FILE_VIEWER_CORE_VERSION`，无妨，只有 load 时才读）。`createGplForeignRenderers` 的 label getter 依赖 catalogs 已有 key。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/web/src/lib/gplRenderersAssembly.test.ts`
Expected: FAIL（装配块/镜像断言失败）。

- [ ] **Step 3: Implement `viewer.ts` wiring**

按 Interfaces 代码块插入；确认 `browser` 已在 `viewer.ts` 导入（existing `import { browser } from '$app/env'`）。确保 GPL 块在 `for (const r of createForeignFileRenderers...)` 之后、`registry.install(codeRenderer)` 之前；保留既有注释风格说明「GPL 可选渲染器：设置快照装配期读一次，未配置零影响；gltf 为 33 扩展名与 GENERATED_EXTENSIONS 唯一交集，启用后 code 保留为候选」。

- [ ] **Step 4: Run tests + build gates**

Run: `pnpm vitest run apps/web/src/lib/gplRenderersAssembly.test.ts apps/web/src/lib/foreignRenderers.test.ts apps/web/src/lib/e2eDocAnchors.test.ts apps/web/src/lib/designDocAnchors.test.ts`
Expected: PASS；若 `e2eDocAnchors.test.ts` 因 `viewer.ts` 行号漂移失败，更新 `docs/e2e/i18n-locale.md` §1.1 对应行号（或锚定行内容）后重跑。
然后：
Run: `pnpm --filter web build && node tools/foreign-budget.mjs --check`
Expected: 构建成功、budget 门禁 PASS（若 budget 报新 chunk 问题，按既有 foreign 分组规则修正并在 task 报告说明）。

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/viewer.ts apps/web/src/lib/gplRenderersAssembly.test.ts docs/e2e/i18n-locale.md
git commit -m "feat(web): wire GPL optional renderers into viewer assembly"
```

---

### Task 6: 构建器（一）pins 校验、包树/许可/源码组装

**Files:**
- Create: `tools/gpl-renderers-builder/pins.json`
- Create: `tools/gpl-renderers-builder/pins.mjs`
- Create: `tools/gpl-renderers-builder/tree.mjs`
- Test: `tools/gpl-renderers-builder/test/pins.test.ts`、`tools/gpl-renderers-builder/test/tree.test.ts`

**Interfaces:**
- `pins.json` schema（`schemaVersion: 1`）：
  ```json
  {
    "schemaVersion": 1,
    "coreVersion": "3.4.2",
    "packages": { "<name>": { "version": "...", "integrity": "sha512-...", "license": "..." } },
    "assets": { "cad": { "package": "@file-viewer/assets-cad", "version": "3.4.2", "integrity": "sha512-...", "slice": ["viewer/wasm/cad/0.8.5/"] }, "model": { "package": "@file-viewer/assets-model", "version": "3.4.2", "integrity": "sha512-...", "slice": ["viewer/wasm/model/"] } },
    "sourceArchives": { "<id>": { "component": "...", "url": "https://codeload.github.com/...", "sha256": "...", "store": "archive" | "extract-subdir", "extractPath": "...", "extractDest": "..." } }
  }
  ```
  初始 `packages` 必含（integrity 由实现者用 `npm view <pkg>@<ver> --registry=https://registry.npmjs.org> dist.integrity` 补齐，并递归补全所有打包依赖，含 `loglevel` 等）：
  `@file-viewer/renderer-cad@3.4.2`、`@file-viewer/renderer-3d@3.4.2`、`@file-viewer/geometry-engine@3.4.2`、`@flyfish-dev/cad-viewer@0.8.5`、`dwf-viewer@0.6.8`、`@mlightcad/libredwg-web@0.7.9`、`occt-import-js@0.0.23`、`three@0.187.0`、`dxf-parser@1.1.2`、`@mlightcad/shx-parser@1.4.5`。`sourceArchives` 必含（来自上游 `CORRESPONDING_SOURCE_NOTICE.txt`，shas 已核）：
  - `file-viewer-cad` url `https://codeload.github.com/flyfish-dev/file-viewer/tar.gz/0220e12d8891d146c3649cb9592317d3238e5602` sha256 `f4673fa00c42ad51ab5531906368707f5b925cae116cc214cb373a18435ab421` `store: extract-subdir` extractPath `*/packages/build-support/cad-source-snapshots/3.4.2` extractDest `cad-source-snapshots/3.4.2`
  - `cad-viewer` url `https://codeload.github.com/flyfish-dev/cad-viewer/tar.gz/af311b5597651fa408694836bb256cff970d401c` sha256 `6cc0a7d236c1a0458066bb48077d1fe2721b7265536c1d6dc91d175a417e5204` store `archive`
  - `dwf-viewer` url `https://codeload.github.com/flyfish-dev/dwf-viewer/tar.gz/274e7c86af0c97c569176c43ff317e92b0e30584` sha256 `e98577a7f4b5434d975d2e00c8560e3ba53e3890c89bb6f85c357709d630df7c` store `archive`
  - `libredwg-web` url `https://codeload.github.com/mlightcad/libredwg-web/tar.gz/b70b5573a6bf2345e5fb10f2adff7fb74a8123c5` sha256 `af350d628535a2842262af5b49d50568b6dae62854667e13bb9f161b26c00431` store `archive`
  - `occt-import-js` url `https://codeload.github.com/kovacsv/occt-import-js/tar.gz/c2148e54b456b571238d35cac037d304053d64b2` sha256 `2bd3799b2ac56cbf3f0df6300a51c8890e137bd001462702b356f621e33ff192` store `archive`
  - `occt` url `https://codeload.github.com/Open-Cascade-SAS/OCCT/tar.gz/d2abb6d844231cb8f29be6894440874a4700e4a5` sha256 `2715d89a1bc44dfd34dab88f729c445ea93f6b57d6539b0c89614a80ae144a6c` store `archive`
- `pins.mjs` exports:
  - `loadPins(pinsPath): Promise<Pins>`（读 JSON，schema 校验失败抛 `pins: ...`）。
  - `validatePins(pins, { hostCoreVersion, specsJson }): void`：schemaVersion===1；`coreVersion === hostCoreVersion`；specs 每 kind 的资产 slice 在 `pins.assets[kind]`；每个 `license` 匹配 `/^(AGPL|GPL|LGPL)/` 的包必须被某 `sourceArchives[*].component` 引用；每个 `sourceArchives` 条目字段完整（url 以 https:// 开头、sha256 64hex）；若 license 不在允许清单（AGPL-3.0-only/GPL-3.0/LGPL-2.1/Apache-2.0/MIT/ISC/BSD-2-Clause/BSD-3-Clause）抛。
  - `fetchRegistryPackage({ name, version, integrity, cacheDir, registry, fetchImpl }): Promise<{ dir, tarball }>`：GET `${registry}/${name}/${version}` 取 `dist.tarball`/`dist.integrity`（与 pins integrity 不一致抛）；下载 tarball 校验 sha512 base64 == integrity 的 `sha512-...`；用 `tar -xzf` 解包到 `cacheDir/<safe-name>-<version>/package` 返回 `dir`；缓存命中直接返回。
  - `fetchSourceArchive(entry, { cacheDir, fetchImpl }): Promise<string>`：下载到 cache（若已存在仍校验 sha256），sha256 不匹配抛；返回路径。
- `tree.mjs` exports:
  - `buildManifest(specsJson, coreVersion): GplManifest`（键 `cad`/`model` 来自 specs JSON，`renderers[kind] = { id, entry, export: spec.export, extensions }`，顶层 `{ schemaVersion:1, coreVersion, assetsBase:'assets/viewer/', renderers }`）。
  - `assembleLegalTree({ outDir, version, pins, specsJson, packageDirs, sourceFiles, builderDir, canonicalLicensesDir }): Promise<void>`：写 `manifest.json`；写 `README.md`（获取、自托管目录布局、设置中心路径 `网络资源 → GPL 可选渲染器`、保存后刷新、许可/源码说明，含版本占位）；写 `LICENSES/<component>/...`（对每个 packageDirs 里存在的 `LICENSE`/`NOTICE`/`CORRESPONDING_SOURCE_NOTICE.txt` 复制，并对 copyleft 许可从 `canonicalLicensesDir` 复制规范全文 `AGPL-3.0-only.txt`/`GPL-3.0-only.txt`/`LGPL-2.1-only.txt`，再写 `LICENSES/README.md` 索引）；写 `THIRD_PARTY_NOTICES.md`（表头 `| 组件 | 版本 | 许可 | 用途 | 源码引用 |`，逐 package 行 + 逐 sourceArchive 说明）；写 `SOURCE/<store>`（archive 文件拷贝为 `SOURCE/archives/<id>.tar.gz`；extract-subdir 的由调用方解好的目录树写入 `SOURCE/<extractDest>`）；把 `builderDir` 关键源（`pins.json`、`pins.mjs`、`tree.mjs`、`bundle.mjs`、`build.mjs`、`renderer-specs` 引用、测试）拷入 `SOURCE/build/gpl-renderers-builder/`；写 `SOURCE/BUILDING.md`（工具链/命令：npm tarball 版本、Vite、构建命令）；写 `SOURCE-MANIFEST.json`（数组：`{ file, sha256, bytes, source: { id, url?, component, license } }`，对 outDir 中已存在的 `dist/**`、`assets/**` 文件逐条记录；缺失 dist/assets 时只记录已存在文件，CLI 会在 bundle 后调用最终生成）。
  - `writePackageJson({ outDir, version }): Promise<void>`：`name: "@bhxch/vviewer-gpl-renderers"`、`version`、`type: "module"`、`license: "SEE LICENSE IN LICENSES/README.md"`、`files: ["dist","assets","manifest.json","LICENSES","THIRD_PARTY_NOTICES.md","SOURCE","SOURCE-MANIFEST.json","README.md"]`，`contentHash` = sha256(按相对路径排序拼接的「相对路径\0sha256(file)\n」排除 `package.json`)，写入 `package.json`；返回前确保稳定。
- 测试 fixture：用 `mkdtemp` 造假 package 目录（含 `package.json`、`LICENSE`、`NOTICE`）和假 source 文件；断言 `validatePins` 各失败（缺 copyleft source、版本不符、未知许可、sha 格式错）；断言 `assembleLegalTree` 产出文件集合/内容/`SOURCE-MANIFEST` 行/`contentHash` 稳定（两次调用相同）；断言缺失 `LICENSES/` 或源码时抛错；另用真实 `pins.json` 跑 `loadPins`+`validatePins`（不联网）通过。

- [ ] **Step 1: Write failing tests**（按上述断言，先写 `pins.test.ts`、`tree.test.ts`）
- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run tools/gpl-renderers-builder`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: Implement `pins.json`、`pins.mjs`、`tree.mjs`**
- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm vitest run tools/gpl-renderers-builder`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add tools/gpl-renderers-builder/pins.json tools/gpl-renderers-builder/pins.mjs tools/gpl-renderers-builder/tree.mjs tools/gpl-renderers-builder/test/pins.test.ts tools/gpl-renderers-builder/test/tree.test.ts
git commit -m "feat(tools): add GPL renderers pins validation and package tree assembly"
```

---

### Task 7: 构建器（二）Vite 打包、host-core shim、资产切片与 CLI

**Files:**
- Create: `tools/gpl-renderers-builder/bundle.mjs`
- Create: `tools/gpl-renderers-builder/build.mjs`
- Test: `tools/gpl-renderers-builder/test/bundle.test.ts`、`tools/gpl-renderers-builder/test/build.test.ts`

**Interfaces:**
- `bundle.mjs` exports:
  - `bundleRenderers({ outDir, specsJson, packageDirs, workDir }): Promise<{ chunks: string[] }>`：构造临时 entry 源码（每 kind：`import mod from '<upstreamPkg>'; export const schemaVersion = 1; export const rendererId = '<id>'; export const <exportName> = mod;`，upstreamPkg 映射 cad→`@file-viewer/renderer-cad`、model→`@file-viewer/renderer-3d`），用项目根 `vite` 的 `build()`（`configFile: false`、`resolve.alias` 把每个 pinned package 名映射到其解包 `package` 目录、`build.write: false`? 或直接写 outDir 临时子目录后整理到 `outDir/dist/<kind>/`；`rollupOptions.output` ESM + `chunkFileNames: 'chunks/[name]-[hash].js'`、`entryFileNames: '[name]/index.js'`、`assetFileNames`；`external: ['@file-viewer/core','@file-viewer/core/assets']`）；构建后扫描输出 chunk 中的 external 命名导入，写 `outDir/dist/host-core.js` / `host-core-assets.js`（`const __host = globalThis[Symbol.for('vviewer.file-viewer-host-core.v1')];` 等；缺槽抛 Error）并把 chunk 内 bare specifier 重写为相对 shim 路径（按 chunk 所在目录相对深度的 `'../host-core.js'` 等；若 chunk 在 `dist/chunks/` 则 `'../host-core.js'`）；入口 `dist/cad/index.js`、`dist/model/index.js` 相对 chunk 路径保持。
  - `checkRelativeRefs(outDir): string[]`：扫描输出 JS 中静态/动态相对 import 与 `new URL('...', import.meta.url)`，返回缺失目标列表（空=通过）；用于构建后自检与测试直接调用。
  - `copyAssetSlice({ outDir, assetsPackages, specsJson }): Promise<void>`：按 pins.assets[kind].slice 目录（`viewer/wasm/cad/0.8.5/`、`viewer/wasm/model/`）把解包 assets 包中内容拷到 `outDir/assets/viewer/wasm/...`（保持包内 `viewer/` 之后的路径，即 `outDir/assets/viewer/wasm/cad/0.8.5/...`、`outDir/assets/viewer/wasm/model/...`），不拷其他别名目录；若 slice 文件缺失抛。
- `build.mjs` CLI：`node tools/gpl-renderers-builder/build.mjs --version <ver> --out <dir> [--work-dir <dir>] [--registry <url>] [--pins <path>]`；流程：loadPins/validatePins（hostCoreVersion 由读 `apps/web/package.json` 的 `dependencies['@file-viewer/core']` 得到）→ 解析并下载 pins.packages（`fetchRegistryPackage`）→ 下载 assets 包解包 → bundle 前确保 outDir 为空/新建 → `bundleRenderers` → `copyAssetSlice` → `assembleLegalTree`（含 source archives 下载/提取；`sourceFiles` 传已下载路径与提取回调）→ 二次写 `SOURCE-MANIFEST` 覆盖 dist/assets + 校验相对引用非空则抛 → `writePackageJson` → 打印 `{ version, files, bytes, contentHash }` JSON 摘要。CLI 失败退出码 1。
- test：fixture 包（`@file-viewer/renderer-cad` 导出 `cadRenderer`，`renderer-3d` 导出 `modelRenderer`，依赖一个本地 fake `three` 子模块与动态 import chunk），跑 `bundleRenderers` 断言 `dist/cad/index.js` 存在、导出的 `schemaVersion=1`、`rendererId`、shim 文件含 `Symbol.for('vviewer.file-viewer-host-core.v1')` 且覆盖所有被引用导出名；动态 import 的 chunk 文件存在且保留相对 import；`checkRelativeRefs` 对删掉 chunk 的副本返回非空、对产出返回 `[]`。`copyAssetSlice` fixture 断言只拷 0.8.5 与 model、不拷 0.8.0。`build.test.ts` 用 fake pins registry fetch 注入运行 CLI 核心函数（导出 `runBuild(options)` 供测试）断言输出目录有 manifest/LICENSES/SOURCE/package.json 且 contentHash 稳定。
- 额外手动步骤（本 task 必做一次）：运行真实构建
  `node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build --work-dir .temp/gpl-renderers-work`
  预期成功并打印摘要；记录 `dist/`、`assets/`、总字节数到 task 报告。若 pins 缺依赖，按报错补齐 pins 后重跑（只允许补 pins，不改代码绕过）。

- [ ] **Step 1: Write failing tests**
- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run tools/gpl-renderers-builder/test/bundle.test.ts tools/gpl-renderers-builder/test/build.test.ts`
Expected: FAIL。

- [ ] **Step 3: Implement `bundle.mjs`、`build.mjs`**
- [ ] **Step 4: Run tests + real build**

Run: `pnpm vitest run tools/gpl-renderers-builder`
Expected: PASS。
Run: `node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build --work-dir .temp/gpl-renderers-work`
Expected: exit 0，输出包含 `manifest.json`、`dist/cad/index.js`、`dist/model/index.js`、`assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm`、`assets/viewer/wasm/model/occt-import-js.wasm`；将实测体积写入报告。

- [ ] **Step 5: Commit**

```bash
git add tools/gpl-renderers-builder/bundle.mjs tools/gpl-renderers-builder/build.mjs tools/gpl-renderers-builder/test/bundle.test.ts tools/gpl-renderers-builder/test/build.test.ts tools/gpl-renderers-builder/pins.json
git commit -m "feat(tools): bundle GPL CAD/3D renderers package with host-core shims"
```

---

### Task 8: 发布门禁与资产矩阵（planner / release gates / web gate / 隔离门）

**Files:**
- Modify: `tools/release-assets/plan-release-assets.mjs`
- Modify: `tools/release-assets/check-release-gates.mjs`
- Modify: `tools/web-release-gate.mjs`
- Create: `tools/check-notices/check-gpl-isolation.mjs`
- Modify: `.github/workflows/ci.yml`（在 `check-notices.mjs --strict` 后加一行 `node tools/check-notices/check-gpl-isolation.mjs`）
- Test: `tools/release-assets/test/plan-release-assets.test.ts`、`tools/release-assets/test/check-release-gates.test.ts`、`tools/web-release-gate/test/web-release-gate.test.ts`、`tools/check-notices/test/check-gpl-isolation.test.ts`

**Interfaces:**
- `RELEASE_SIZE_GATES_MIB` 增 `gplRenderersPackage: 60`、`gplRenderersSource: 150`、`gplRenderersNpm: 200`；`planReleaseAssets({version})` 增：
  - `gpl`: `vviewer-gpl-renderers-${v}.tar.zst` source `artifacts/gpl-renderers-assets/vviewer-gpl-renderers-${v}.tar.zst` note `'GPL 可选 CAD/3D 渲染器包（dist/assets/LICENSES/manifest）'`
  - `gpl-source`: `vviewer-gpl-renderers-source-${v}.tar.zst` source `artifacts/gpl-renderers-assets/vviewer-gpl-renderers-source-${v}.tar.zst` note `'GPL 可选 CAD/3D 渲染器对应源码（GPLv3 §6(d) 同渠道履约）'`
  - `COPRESENT_GROUPS` 增 `{ name: 'gpl-renderers', categories: ['gpl', 'gpl-source'] }`；资产总数 23（core 11 / offline 8 / gpl 2 / gpl-source 2）。
- `checkReleaseGates(opts)` 增 `gplRenderersDir?: string`、`gplRenderersSourceDir?: string` 与 CLI `--gpl-renderers-dir`、`--gpl-renderers-source-dir`；校验：目录存在、`manifest.json`/`LICENSES/`/`SOURCE-MANIFEST.json`/`THIRD_PARTY_NOTICES.md`（source 目录：`SOURCE/` + `LICENSES/` + `SOURCE-MANIFEST.json`）非空、size ≤对应 `gplRenderersPackage`/`gplRenderersSource` 门限、`LICENSES/` ≤ licenseDir；`releaseDir` 扫描中 `vviewer-gpl-renderers-<ver>.tar.zst` 套 60MiB 门、`vviewer-gpl-renderers-source-<ver>.tar.zst` 不投包门。
- `checkWebRelease` 对 online/offline 均新增 forbidden 断言：listFiles 任一路径满足 `/gpl-renderers/i`、含子串 `assets/viewer/wasm/cad/`、basename `occt-import-js.wasm`、或 `/^licenses\/gpl-renderers\//` → 报错（`[web-release-gate] 主构建不得包含 GPL 可选渲染器产物：...`）。
- `check-gpl-isolation.mjs`：CLI + 导出 `checkGplIsolation({ lockPath, packageJsonPaths }): string[]`；默认检查根 `pnpm-lock.yaml` 与 `apps/web/package.json`、根 `package.json`；禁词表 `@file-viewer/renderer-cad`、`@file-viewer/renderer-3d`、`@flyfish-dev/cad-viewer`、`dwf-viewer`、`@mlightcad/libredwg-web`、`occt-import-js` 以包名/引号/路径形态命中任一文件即报违规；通过返回 `[]`，CLI 违规 exit 1。

- [ ] **Step 1: Update/add failing tests** 按上述期望更新现有测试并新增 isolation 测试（fixture 临时 lock/package json：含禁词 → 非空；干净 → `[]`；注意 `renderer-cad` 命中边界）。
- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run tools/release-assets tools/web-release-gate tools/check-notices`
Expected: FAIL。

- [ ] **Step 3: Implement planner/gates/web gate/isolation + ci.yml step**
- [ ] **Step 4: Run tests**

Run: `pnpm vitest run tools/release-assets tools/web-release-gate tools/check-notices`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add tools/release-assets/plan-release-assets.mjs tools/release-assets/check-release-gates.mjs tools/web-release-gate.mjs tools/check-notices/check-gpl-isolation.mjs .github/workflows/ci.yml tools/release-assets/test/plan-release-assets.test.ts tools/release-assets/test/check-release-gates.test.ts tools/web-release-gate/test/web-release-gate.test.ts tools/check-notices/test/check-gpl-isolation.test.ts
git commit -m "feat(tools): add GPL renderers release assets gates and isolation check"
```

---

### Task 9: release workflow 接线、wiring 工具与文档

**Files:**
- Modify: `.github/workflows/release.yml`
- Modify: `tools/check-release-wiring/check-release-wiring.mjs`（及 `tools/check-release-wiring/test/check-release-wiring.test.ts`）
- Modify: `README.md`（发布产物表与 GPL 可选段）
- Modify: `THIRD_PARTY_NOTICES.md`（末尾注记 GPL 可选渲染器不在主分发面，许可与源码见包内 `LICENSES/`/`SOURCE/`；不新增主仓依赖行）
- Modify: `docs/release-license-runbook.md`

**Interfaces:**
- `release.yml` 新增 job `gpl-renderers`（needs checkout/setup-node/pnpm install；run `node tools/gpl-renderers-builder/build.mjs --version "$VERSION" --out dist-gpl-renderers --work-dir "$RUNNER_TEMP/gpl-renderers-work"`；stage 运行态 tar `vviewer-gpl-renderers-${VERSION}.tar.zst`（`manifest.json dist assets LICENSES THIRD_PARTY_NOTICES.md SOURCE-MANIFEST.json`）与 source tar `vviewer-gpl-renderers-source-${VERSION}.tar.zst`（`SOURCE LICENSES SOURCE-MANIFEST.json`）；跑 `check-release-gates.mjs --gpl-renderers-dir dist-gpl-renderers --gpl-renderers-source-dir stage-source`（并按需 `--license-dir` 等 existing?）；upload artifact `gpl-renderers-assets`）与 job `publish-gpl-renderers`（`if: vars.NPM_SCOPE != ''`，needs `gpl-renderers`，permissions contents read + id-token write，setup-node 不设 registry-url；下载 artifact 后重新 `pnpm install --frozen-lockfile` 并运行构建/打包？简化：由 `gpl-renderers` upload `dist-gpl-renderers` dir artifact 供 publish job 直接 npm publish；publish job 判定：`npm view "$PKG@$VERSION" version` 不存在 → `npm publish ./dist-gpl-renderers --access public --provenance`；存在 → 比较线上 `contentHash` 与本地 `package.json.contentHash`，相等跳过，不等 exit 1）；`release` job `needs` 增 `gpl-renderers`, `publish-gpl-renderers`，`if` 增 `needs['publish-gpl-renderers'].result != 'failure'`，下载 artifact 并拷贝两 tar 到 `release-assets/`，release notes 增一段（照 grammar GPL 段句式）。
- `check-release-wiring` 增加对 release.yml 中新产物名/版本号注入的比对（若其既有校验面含资产名清单，加入 `vviewer-gpl-renderers-${VERSION}.tar.zst` / `-source-`；实现者读该工具后按现有模式接线并补测试）。
- README：发布产物表增两行（gpl/gpl-source）；资产矩阵计数 21 → 23、`core 11 / offline 8 / gpl 2 / gpl-source 2`；新增「GPL 可选 CAD / 3D 渲染器包（默认关闭，显式 opt-in）」小节（获取、自托管目录布局、设置中心路径 `网络资源 → GPL 可选渲染器`、保存后刷新、许可/源码、与 offline/vsix/部署边界）；体积参考表增三行门限。
- runbook：新增 GPL 渲染器条目（许可履约文件、首次发布前手工前置：staged 占位认领包名 + 配置 Trusted Publisher 绑定 `bhxch/vviewer` / `release.yml` / 验证窗；tag 重跑幂等语义与内容漂移 fail）。

- [ ] **Step 1: Write/update failing tests**（wiring 测试断言新 job/资产名被识别；既有测试若有资产数/键断言同步更新）
- [ ] **Step 2: Run tests to verify fail**

Run: `pnpm vitest run tools/check-release-wiring`
Expected: FAIL。

- [ ] **Step 3: Implement release.yml + wiring + docs**
- [ ] **Step 4: Run tests & CLI wiring check**

Run: `pnpm vitest run tools/check-release-wiring && pnpm check:release-wiring`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/release.yml tools/check-release-wiring/check-release-wiring.mjs tools/check-release-wiring/test/check-release-wiring.test.ts README.md THIRD_PARTY_NOTICES.md docs/release-license-runbook.md
git commit -m "feat(release): wire GPL renderers assets and npm publish job"
```

---

### Task 10: e2e 夹具与 spec、手动冒烟脚本、全链验证

**Files:**
- Create: `apps/web/e2e/b-gpl-renderers.spec.ts`
- Create: `tools/gpl-renderers-builder/smoke.mjs`（文档化手动脚本；不纳入 CI）
- Modify: `docs/e2e/` 若新增 e2e 文档锚要求（按现有 e2e 文档惯例，可选；若新增须同步 anchor 测试）
- 可能更新：`apps/web/e2e/settings-center.ts`（新增 `setGplRenderersBase(page, value)` helper 若复用）

**Interfaces:**
- e2e fixture 通过 `test.use({ serviceWorkers: 'block' })` + `page.route('https://gpl-fixture.test/**', ...)` 提供：
  - `/manifest.json` → `application/json`，内容为 valid manifest（coreVersion 取当前 `apps/web/package.json` 的 `@file-viewer/core` 版本 `3.4.2`，entry `dist/cad/index.js` / `dist/model/index.js`，export `cadRenderer`/`modelRenderer`，extensions 同 Task 1 specs）
  - `/dist/cad/index.js`、`/dist/model/index.js` → `text/javascript`，内容导出 `schemaVersion = 1`、`rendererId`、对应插件：handler 在 target 上设置 `data-gpl-fixture="cad"|"model"` 并返回 `{ unmount() {} }`（插件定义需满足 dispatcher：每插件 `definitions: [{ id: 'cad'|'model', extensions: [...] }]`，`handlers: [{ rendererId: 'cad'|'model', handler }]` — 采用 `createFileViewerRendererDispatcher` 契约的最小形态；实现者可按现有 foreign 测试 fixture 校准）。
  - 所有响应加 `access-control-allow-origin: *`。
- e2e 用例（zh locale，桌面 project 为主；涉及 open-as 菜单的按现有 helper）：
  1. 设置中心「网络资源」输入非法 `http://x/` → 内联错误 `role=status` 可见；合法 `https://gpl-fixture.test/` → 应用 → 刷新；打开 `.dxf` → `.vv-viewer-host` 内 `[data-gpl-fixture="cad"]` 可见且状态栏/指示器显示 `CAD 图纸`；打开 `.glb` → `[data-gpl-fixture="model"]` 可见。
  2. 启用后 `.gltf` 归 `foreign-model`（fixture 标记），open-as 候选含 code 并可切回 code 视图（按现有 b-error-card-open-as / openWith 流程，断言 code 渲染面出现）。
  3. 禁用（清空设置→刷新）→ `.gltf` 回 code 兜底（无 fixture 标记）；`.dxf` 不出现 cad fixture（无 GPL 渲染器认领，走既有探测/错误路径）。
  4. manifest 失败（route 返回 404 或缺 `model` 键）→ 打开 `.dxf` 出现错误卡（含「GPL 可选渲染器」错误文案），随后打开一个 `.ts` 文件正常渲染（不影响其它文件）；重试可再次请求 manifest（计数增加）。
  5. 未配置时页面加载不发任何 `gpl-fixture.test` 请求（监听 page.on('request') 断言）。
- 夹具 `.dxf`/`.glb`/`.gltf`/`.ts` 文件可用 `injectDir` + `openTreeFile`（读现有 helper 的 `TextFileSpec`；二进制可用 base64? 现有 helper supports Bytes? 参考 b-foreign-office-2 的 `readFileSync` b64 直通；实现者按 helper 能力写入小字节数组）。
- `smoke.mjs`：注释说明手动用法（先运行 Task 7 真实构建到目录，`node tools/gpl-renderers-builder/smoke.mjs --dir .temp/gpl-renderers-build --port 4174` 起静态服务 + 打开说明/playwright 可选）；用 node http 提供 package 目录+测试样例时需设置 `http://`？设计 baseOk 只允许 https/同源；smoke 可将包目录复制到 apps/web build 下的同源路径或提示用本地反向代理；脚本至少校验 package 目录结构/manifest 与关键文件大小（纯 Node，不依赖浏览器）。实现者保持脚本简单、可重复运行、失败 exit 1。

**全链验证（本 task Step 4 必跑）**
- `pnpm vitest run`（全仓单测；若耗时过长至少运行受影响目录 + 记录全量结果）
- `pnpm typecheck`、`pnpm lint`、`pnpm check:release-wiring`
- `node tools/check-notices/check-notices.mjs --strict && node tools/check-notices/check-gpl-isolation.mjs`
- `pnpm --filter web build && node tools/foreign-budget.mjs --check`
- 本地 e2e 门禁按仓内纪律（`.temp/e2e-gate/run.mjs` 或 README 指引）跑新增 spec（先 `pnpm --filter web build:e2e` 按需；e2e 全量 ~17min 可只跑 `b-gpl-renderers.spec.ts` + 受影响 settings/CDN spec，全量是否跑由控制器裁决）。

- [ ] **Step 1: Write failing e2e spec**
- [ ] **Step 2: Run spec to verify it fails**

Run: `pnpm --filter web exec playwright test --config playwright.config.ts b-gpl-renderers.spec.ts`（需先构建 e2e web；按仓库 e2e 门禁说明执行）
Expected: FAIL（未接线时无 fixture 标记/设置不存在等）。

- [ ] **Step 3: Implement helpers/fixture/spec + smoke.mjs**
- [ ] **Step 4: Run spec + full verification commands**
- [ ] **Step 5: Commit**

```bash
git add apps/web/e2e/b-gpl-renderers.spec.ts apps/web/e2e/settings-center.ts tools/gpl-renderers-builder/smoke.mjs
git commit -m "test(e2e): cover GPL optional CAD/3D renderers opt-in flow"
```
