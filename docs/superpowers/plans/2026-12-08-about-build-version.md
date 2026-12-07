# 关于节构建版本信息（commit 短 hash + tag）实施计划（2026-12-08）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在设置中心「关于」节最底端新增「构建信息」块：展示 commit 短 hash（链接到 GitHub commit 页）；HEAD 精确命中 tag 时展示 tag 名（链接到 GitHub release 页）＋「（源码）」链接（链接到 GitHub tree 页）。

**Architecture:** 构建期注入——`apps/web/vite.gitInfo.ts` 用 `node:child_process` 探测 git（`rev-parse --short HEAD` / `tag --points-at HEAD`），经 `apps/web/vite.config.ts` 的 `define` 注入 `__BUILD_COMMIT__` / `__BUILD_TAG__`（与既有 `__APP_VERSION__` 同源同形态）；运行时由 `apps/web/src/lib/buildInfo.ts` 新增 `buildCommit()` / `buildTag()` 以 `typeof` 守卫读取（vitest 根无 define → 恒 null → 组件不渲染构建块）；`AboutSection.svelte` 在持久化存储块之后按需渲染构建信息块。git 探测的**纯函数**形态放 `apps/web/vite.gitInfo.ts`（Node 侧构建期代码，不进浏览器包），以本地 git fixture 直测。

**Tech Stack:** TypeScript / Svelte 5 runes（全局强制）/ Vitest（仓库根 jsdom）/ Playwright 双 project / pnpm monorepo / GitHub Actions。

**Spec:** `docs/superpowers/specs/2026-12-08-about-build-version-design.md`（实现者两份都读；本计划的行号锚来自 2026-12-08 勘察轮，HEAD `0971ee2`，实施时漂移以 rg 重定位为准）。

---

## Global Constraints（每任务隐含）

1. **runes 强制**：所有 `.svelte` / `.svelte.ts` 用 `$state` / `$derived` / `$effect`，禁 legacy 语法（`export let` / `$:` / `svelte-ignore` 绕过）——编译器硬规则（AGENTS.md）。
2. **i18n 双侧同键集**：新增文案必须同时进 `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts` 与 `.../en/settings.ts`，键集相等 + 占位符集合相等由 `catalogs.aggregate.test.ts` 断言③④ 机检（漏一侧即红）。
3. **CJK 字面量禁令**：`apps/web/src/lib/**` 内禁 CJK 字符串字面量（eslint 块 A 四形态）——文案一律走 `t()`；非翻译数据值用 `\u` 转义。
4. **a11y**：链接的 `aria-label` 必须**包含可见文本**（axe `label-content-name-mismatch`）；`aria-label` 走 `t()`（静态属性值禁 CJK）。
5. **红线条目**：不改既有 DOM 结构与 `.vv-*` 类名（`docs/design/ui-design-system.md` §0 红线 1）；复用既有 `.vv-settings-label` / `.vv-about-row` / `.vv-about-key` 三件套，**不新增类名**。
6. **构建不得因缺 git 而失败**：git 命令不可用 / 非仓库目录 → 落空串，UI 降级不渲染构建块。
7. **提交纪律**：原子化 + Angular 规范（`feat`/`fix`/`docs`/`test` 前缀）+ 每任务至少一次 commit；提交信息中文（随项目约定）。
8. **门禁串行**：4173 端口与构建目录独占，e2e 门禁不并行；e2e 构建走 `pnpm --filter web build:e2e`（禁裸 build）。

## Review Focus（spec 未被任务测试覆盖、最易咬人的五类输入）

1. **CI 浅克隆下 tag 缺席**——`actions/checkout` 默认 `fetch-depth: 1`，tag 引用未拉取 → `git tag --points-at HEAD` 返回空 → tag 行不渲染。**不得因此崩构建/抛错**，且 e2e 不得断言 tag 行「必然缺席」（CI 与本地行为不同）。→ Task 2 用 `VV_BUILD_TAG` 固定注入让 e2e 断言恒真。
2. **HEAD 恰在 tag 上 vs 落后多个提交**——`git describe --tags` 会给出 `v0.1.4-81-g0971ee2` 这类**带距离**的串；口径必须是「精确命中才显示」，不能用 describe 的距离串冒充 tag 名。→ Task 1 的 git fixture 覆盖「命中」与「落后」两态。
3. **非 git 目录 / 无 git 可执行文件**——`execFileSync` 抛错（ENOENT / not a git repository）必须被吞掉落空串；且 `<cwd>/.git` 不存在时要**直接跳过 git**（否则 git 向上层目录找仓库，可能报出无关父仓的 commit）。→ Task 1 的第三态 fixture（非 git 目录）+ `.git` 存在性守卫。
4. **可见文本与 aria-label 不一致**——hash 链接可见文字是裸 hash（读屏不可解），tag 链接可见文字是裸 tag 名；`aria-label` 若不含可见文本即 axe 违规。→ Task 3 的组件源码锚断言 + Task 4 的 e2e DOM 断言。
5. **短 hash 链接不可达**——GitHub `/commit/<短hash>` 需 302 到完整 SHA 页才可点开（实测 200）。→ Task 4 断言 href 用短 hash 且指向 `/commit/` 路径。

---

## 0. 基线与前置

- 基线 HEAD：`0971ee2`（main），工作树仅 `docs/superpowers/specs/2026-12-08-about-build-version-design.md` 与本计划两个新增文件为未跟踪态。
- P0 前置（动手前核验，不算任务）：
  - `packages/vviewer-core/src/registry/generated-extensions.ts` 非占位（占位则 `pnpm gen:sources`）。
  - `git status` 除上述新增文件外干净。
- 实施顺序 Task 1 → 4 严格串行（Task 3 依赖 Task 2 的 define 键与 Task 1 的读取函数；Task 4 依赖 Task 3 的 DOM 形态）。

---

### Task 1: git 探测模块（构建期 Node 侧，含 git fixture 单测）

**Files:**
- Create: `apps/web/vite.gitInfo.ts`
- Create: `apps/web/vite.gitInfo.test.ts`
- Modify: `vitest.config.ts`（`test.include` 增一条 `apps/web/*.test.ts`——apps/web 根级测试文件当前不在 include 内）

**Interfaces:**
- Produces: `apps/web/vite.gitInfo.ts` 导出 `readGitInfo(cwd: string): { commit: string; tag: string }`
  - `commit` = `git rev-parse --short HEAD` 的输出（trim 后）；命令失败 / 非 git 目录 → `''`。
  - `tag` = `git tag --points-at HEAD` 输出的**首行**（trim 后）；无命中 / 命令失败 → `''`。
  - 该模块是**构建期 Node 侧**代码（`node:child_process`），只被 `apps/web/vite.config.ts` 引用，不进浏览器包；因此放 `apps/web/` 根而非 `src/`（`src/**` 受浏览器语义与 svelte-check 约束）。

- [ ] **Step 1: 写红测试 `apps/web/vite.gitInfo.test.ts`**

用 `node:child_process` 的 `execFileSync` 在 `mkdtemp` 临时目录里造 git fixture（先例：`tools/grammar-builder/test/build.test.ts` 的本地 git fixture 手法）：

```ts
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGitInfo } from './vite.gitInfo';

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
  });
}
```

三个用例（各自建自己的 fixture 目录，`afterEach` 里 `rmSync(dir, { recursive: true, force: true })`）：

1. **HEAD 精确命中 tag** → fixture：`git init` → `git commit --allow-empty -m init` → `git tag v1.2.3`；断言 `readGitInfo(dir).tag === 'v1.2.3'`，且 `.commit` 匹配 `/^[0-9a-f]{7,}$/`。
2. **HEAD 落后于 tag**（不得给出带距离的 describe 串）→ fixture：commit → `git tag v1.0.0` → 再 commit 一次；断言 `readGitInfo(dir).tag === ''`（**不是** `'v1.0.0-1-g…'`），且 `.commit` 匹配 `/^[0-9a-f]{7,}$/`。
3. **非 git 目录** → fixture：`mkdtemp` 空目录（不 `git init`）；断言 `readGitInfo(dir)` 返回 `{ commit: '', tag: '' }` 且**不抛错**。

- [ ] **Step 2: 跑测试确认 FAIL（模块不存在）**

Run: `pnpm vitest run apps/web/vite.gitInfo.test.ts`
Expected: FAIL —— `Failed to resolve import "./vite.gitInfo"`（若报「no test files found」，说明 Step 3 的 vitest include 尚未加，先做 Step 3 再回来）。

- [ ] **Step 3: 扩 `vitest.config.ts` 的 `test.include`**

在 `test.include` 数组里 `'apps/web/src/**/*.test.ts'` 之后加一行 `'apps/web/*.test.ts'`（apps/web 根级 `.test.ts` 当前不被收集；本仓 vitest 用例惯例在 `src/` 或 `tools/*/test/`，本文件按「模块与用例同目录」放在 apps/web 根，故需显式纳入）。**只加这一行，不动其他 include 项。**

- [ ] **Step 4: 再跑测试确认 FAIL（模块不存在）**

Run: `pnpm vitest run apps/web/vite.gitInfo.test.ts`
Expected: FAIL —— `Failed to resolve import "./vite.gitInfo"`。

- [ ] **Step 5: 实现 `apps/web/vite.gitInfo.ts`**

```ts
// vite.gitInfo.ts — 构建期 git 身份探测（Node 侧；仅被 vite.config.ts 引用，不进浏览器包）。
// 用途：关于节「构建信息」块显示 commit 短 hash + HEAD 精确命中的 tag。
// 降级：git 不可用 / 非仓库目录 → 落空串（UI 按「不可得」处理，不渲染构建块）。
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** git 探测结果（两项皆空串 = 不可得） */
export interface GitInfo {
  /** commit 短 hash（如 0971ee2） */
  commit: string;
  /** HEAD 精确命中的 tag 名（如 v0.1.4）；未命中则空串 */
  tag: string;
}

/** 执行一条 git 命令并取 stdout（trim 后）；命令不可用/失败 → 空串 */
function gitOut(cwd: string, args: string[]): string {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/**
 * 读取构建点的 git 身份。
 * - commit：`git rev-parse --short HEAD`。
 * - tag：`git tag --points-at HEAD` 的首行——**精确命中**口径；HEAD 落后于某 tag 时返回
 *   空串（不用 `git describe --tags` 的带距离串冒充 tag 名）。
 *
 * 前置守卫：`<cwd>/.git` 不存在（目录 / worktree 皆为该形态）→ 直接返回空串，
 * 不执行 git——否则 git 会向上层目录找仓库，可能命中**无关的父仓**并报出错的 commit。
 */
export function readGitInfo(cwd: string): GitInfo {
  if (!existsSync(join(cwd, '.git'))) return { commit: '', tag: '' };
  const tagLines = gitOut(cwd, ['tag', '--points-at', 'HEAD']);
  const tag = tagLines === '' ? '' : (tagLines.split('\n')[0] ?? '').trim();
  return { commit: gitOut(cwd, ['rev-parse', '--short', 'HEAD']), tag };
}
```

**cwd 的取法（Task 2 接线时必须一致）**：传**仓库根**（`apps/web/vite.config.ts` 的 `../..` 即仓根），不是进程 cwd——`pnpm --filter web build` 的 cwd 是 `apps/web`，那里没有 `.git`，守卫会误判为非仓库。

- [ ] **Step 6: 跑测试确认 PASS**

Run: `pnpm vitest run apps/web/vite.gitInfo.test.ts`
Expected: PASS —— 3 个用例全绿（命中 tag / 落后 tag / 非 git 目录）。

- [ ] **Step 7: 类型与 lint 校验**

Run: `pnpm typecheck && pnpm lint`
Expected: 两者均 0 error（`vite.gitInfo.ts` 走 `apps/web/tsconfig.json` 的 `include: ["src","test","*",…]`——`*` 覆盖 apps/web 根级 `.ts`；node 内建模块类型由该 tsconfig 的 `types: ["node", …]` 提供）。

- [ ] **Step 8: 提交**

```bash
git add apps/web/vite.gitInfo.ts apps/web/vite.gitInfo.test.ts vitest.config.ts
git commit -m "feat(web): 构建期 git 身份探测模块——commit 短 hash 与精确命中 tag

关于节要显示构建身份，git 探测必须可测且不可因缺 git 而失败。抽出纯
readGitInfo(cwd) 并以本地 git fixture 直测三态（命中 tag / 落后 tag / 非
git 目录），构建期据此落空串降级。"
```

---

### Task 2: 构建期注入（vite define）与运行时读取层

**Files:**
- Modify: `apps/web/vite.config.ts`（`define` 块旁新增两键；文件顶部 import `readGitInfo`）
- Modify: `apps/web/src/lib/buildInfo.ts`（新增 `buildCommit()` / `buildTag()`）
- Create: `apps/web/src/lib/buildInfo.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `readGitInfo(cwd): GitInfo`。
- Produces:
  - `apps/web/src/lib/buildInfo.ts` 导出 `buildCommit(): string | null` 与 `buildTag(): string | null`；空串视为不可得 → `null`；`typeof` 守卫形态照抄既有 `appVersion()`（vitest 根无 define → 恒 `null`）。
  - `apps/web/vite.config.ts` 的 `define` 新增 `__BUILD_COMMIT__` / `__BUILD_TAG__`（均为字符串；不可得时为空串）。

- [ ] **Step 1: 写红测试 `apps/web/src/lib/buildInfo.test.ts`**

```ts
// buildInfo.test.ts — 构建期注入值的读取层（define 在 vitest 根不存在 → 恒 null）。
import { describe, expect, it } from 'vitest';
import { appVersion, buildCommit, buildTag } from './buildInfo';

describe('buildInfo 构建期注入读取层', () => {
  it('未注入（vitest 根无 define）→ 三项皆 null，不抛错', () => {
    expect(appVersion()).toBeNull();
    expect(buildCommit()).toBeNull();
    expect(buildTag()).toBeNull();
  });
});
```

- [ ] **Step 2: 跑测试确认 FAIL**

Run: `pnpm vitest run apps/web/src/lib/buildInfo.test.ts`
Expected: FAIL —— `buildCommit is not a function`（或 import 解析失败）。

- [ ] **Step 3: 实现 `apps/web/src/lib/buildInfo.ts` 的两个读取函数**

在该文件既有 `declare const __APP_VERSION__` 之后追加：

```ts
// 构建期注入的 git 身份（vite define：__BUILD_COMMIT__ / __BUILD_TAG__，vite.config.ts）。
// 空串 = 探测不可得（无 git / 非仓库）→ 读取层归 null，UI 不渲染构建块。
declare const __BUILD_COMMIT__: string | undefined;
declare const __BUILD_TAG__: string | undefined;

/** commit 短 hash（构建期注入）；不可得返回 null */
export function buildCommit(): string | null {
  try {
    return typeof __BUILD_COMMIT__ === 'string' && __BUILD_COMMIT__ !== '' ? __BUILD_COMMIT__ : null;
  } catch {
    return null;
  }
}

/** HEAD 精确命中的 tag 名（构建期注入）；不可得返回 null */
export function buildTag(): string | null {
  try {
    return typeof __BUILD_TAG__ === 'string' && __BUILD_TAG__ !== '' ? __BUILD_TAG__ : null;
  } catch {
    return null;
  }
}
```

（`try/catch` 与 `typeof` 守卫形态与既有 `appVersion()` 逐字同款——vitest 根下 `__BUILD_COMMIT__` 未定义，裸标识符读取会抛 `ReferenceError`，守卫 + catch 双保险。）

- [ ] **Step 4: 在 `apps/web/vite.config.ts` 注入两键**

文件顶部 import 区加：

```ts
import { readGitInfo } from './vite.gitInfo';
```

在既有 `const BUILD_REVISION = …` 之后加：

```ts
// 构建点 git 身份（关于节构建信息块）：短 hash + HEAD 精确命中的 tag。
// 环境变量优先（e2e 需固定注入值才能对 tag 行做恒真断言——CI 浅克隆不带 tag 引用）。
// 探测不可得（无 git / 非仓库）→ 空串，读取层归 null，UI 不渲染构建块。
const GIT_INFO = readGitInfo(fileURLToPath(new URL('../..', import.meta.url)));
const BUILD_COMMIT = process.env.VV_BUILD_COMMIT ?? GIT_INFO.commit;
const BUILD_TAG = process.env.VV_BUILD_TAG ?? GIT_INFO.tag;
```

`define` 块内既有 `__APP_VERSION__` 之后加两行：

```ts
    // 构建点 git 身份（关于节构建信息块；不可得为空串）
    __BUILD_COMMIT__: JSON.stringify(BUILD_COMMIT),
    __BUILD_TAG__: JSON.stringify(BUILD_TAG),
```

- [ ] **Step 5: 跑测试确认 PASS**

Run: `pnpm vitest run apps/web/src/lib/buildInfo.test.ts`
Expected: PASS —— 1 个用例绿（三项皆 null）。

- [ ] **Step 6: 类型与 lint 校验**

Run: `pnpm typecheck && pnpm lint`
Expected: 两者均 0 error。

- [ ] **Step 7: 提交**

```bash
git add apps/web/vite.config.ts apps/web/src/lib/buildInfo.ts apps/web/src/lib/buildInfo.test.ts
git commit -m "feat(web): 构建期注入 commit 短 hash 与精确 tag 到运行时

关于节要显示构建身份，需构建期定型。沿用 __APP_VERSION__ 同源通道新增
__BUILD_COMMIT__ / __BUILD_TAG__，读取层以 typeof 守卫归 null 降级；环境
变量优先供 e2e 固定注入。"
```

---

### Task 3: 「关于」节构建信息块（组件 + i18n 双侧目录）

**Files:**
- Modify: `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts`（`settings.about.*` 段尾部增 7 键）
- Modify: `apps/web/src/lib/i18n/catalogs/en/settings.ts`（同位置增同 7 键）
- Modify: `apps/web/src/lib/settings/AboutSection.svelte`（引入读取函数 + 渲染构建块）
- Modify: `apps/web/src/lib/settingsCenter.test.ts`（AboutSection 源码锚用例增补）

**Interfaces:**
- Consumes: Task 2 的 `buildCommit()` / `buildTag()`。
- Produces: 7 个新 i18n 键（zh-CN / en 两侧同键集、同占位符集）：

| 键 | zh-CN | en |
|---|---|---|
| `settings.about.buildLabel` | 构建信息 | Build info |
| `settings.about.commitKey` | 提交 | Commit |
| `settings.about.tagKey` | 标签 | Tag |
| `settings.about.commitLinkAria` | 提交 {hash} | Commit {hash} |
| `settings.about.tagLinkAria` | 发布 {tag} | Release {tag} |
| `settings.about.sourceSuffix` | （源码） | (source) |
| `settings.about.sourceLinkAria` | （源码）{tag} | (source) {tag} |

占位符说明：`{hash}` = commit 短 hash；`{tag}` = tag 名。

- [ ] **Step 1: 在 zh-CN 目录增 7 键**

`apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts` 的 `settings.about.*` 段尾（`'settings.about.persistDenied'` 之后、`// —— 网络资源节` 注释之前）插入：

```ts
  'settings.about.buildLabel': '构建信息',
  'settings.about.commitKey': '提交',
  'settings.about.tagKey': '标签',
  'settings.about.commitLinkAria': '提交 {hash}',
  'settings.about.tagLinkAria': '发布 {tag}',
  'settings.about.sourceSuffix': '（源码）',
  'settings.about.sourceLinkAria': '（源码）{tag}',
```

- [ ] **Step 2: 在 en 目录增同 7 键（键名与占位符完全一致）**

`apps/web/src/lib/i18n/catalogs/en/settings.ts` 的 `settings.about.*` 段尾（同位置）插入：

```ts
  'settings.about.buildLabel': 'Build info',
  'settings.about.commitKey': 'Commit',
  'settings.about.tagKey': 'Tag',
  'settings.about.commitLinkAria': 'Commit {hash}',
  'settings.about.tagLinkAria': 'Release {tag}',
  'settings.about.sourceSuffix': '(source)',
  'settings.about.sourceLinkAria': '(source) {tag}',
```

- [ ] **Step 3: 跑 i18n 聚合机检确认 PASS**

Run: `pnpm vitest run apps/web/src/lib/i18n/catalogs.aggregate.test.ts`
Expected: PASS —— 四断言（键数/首段/en 同键集/占位符集合相等）全绿（en 少一侧即红，故两侧必须同批加）。

- [ ] **Step 4: 在 `AboutSection.svelte` 写红测试（源码锚，`apps/web/src/lib/settingsCenter.test.ts`）**

在既有 `it('AboutSection：版本并列与不一致注记 + 未连接降级 + estimate/persist + 致谢链接 + persist 钩子说明（域 C 抽取：文案走 t() + 目录值双锁）')` 用例内追加断言：

```ts
    // 构建信息块（commit 短 hash + 精确命中 tag；构建期注入，运行时可能不可得）
    expect(src).toMatch(/buildCommit\(\)/);
    expect(src).toMatch(/buildTag\(\)/);
    expect(src).toContain("t('settings.about.buildLabel')");
    expect(src).toContain("t('settings.about.commitLinkAria'");
    expect(src).toContain("t('settings.about.tagLinkAria'");
    expect(src).toContain("t('settings.about.sourceSuffix')");
    expect(src).toContain('github.com/bhxch/vviewer/commit/');
    expect(src).toContain('github.com/bhxch/vviewer/releases/tag/');
    expect(src).toContain('github.com/bhxch/vviewer/tree/');
    expect(zhSettings['settings.about.buildLabel']).toBe('构建信息');
    expect(zhSettings['settings.about.commitKey']).toBe('提交');
    expect(zhSettings['settings.about.tagKey']).toBe('标签');
    expect(zhSettings['settings.about.sourceSuffix']).toBe('（源码）');
```

（`zhSettings` 已在该测试文件顶部 import，无需新增 import。）

- [ ] **Step 5: 跑测试确认 FAIL（组件尚未渲染）**

Run: `pnpm vitest run apps/web/src/lib/settingsCenter.test.ts`
Expected: FAIL —— `expect(src).toMatch(/buildCommit\(\)/)` 不成立。

- [ ] **Step 6: 实现 `AboutSection.svelte` 的构建信息块**

a) 顶部 import 区（既有 `import { appVersion } from '../buildInfo';`）改为：

```ts
  import { appVersion, buildCommit, buildTag } from '../buildInfo';
```

b) 既有 `const frontendVersion = appVersion();` 之后加：

```ts
  const buildCommitValue = buildCommit(); // 构建期定型；不可得 → null（不渲染构建块）
  const buildTagValue = buildTag(); // HEAD 精确命中才非 null
```

c) 模板：`</section>` 之前（持久化存储块的 `{#if persistNote}` 之后）插入：

```svelte
  {#if buildCommitValue !== null}
    <div class="vv-settings-label">{t('settings.about.buildLabel')}</div>
    <div class="vv-about-row">
      <span class="vv-about-key">{t('settings.about.commitKey')}</span>
      <span>
        <a
          href={`https://github.com/bhxch/vviewer/commit/${buildCommitValue}`}
          target="_blank"
          rel="noreferrer"
          aria-label={t('settings.about.commitLinkAria', { hash: buildCommitValue })}
        >{buildCommitValue}</a>
      </span>
    </div>
    {#if buildTagValue !== null}
      <div class="vv-about-row">
        <span class="vv-about-key">{t('settings.about.tagKey')}</span>
        <span>
          <a
            href={`https://github.com/bhxch/vviewer/releases/tag/${buildTagValue}`}
            target="_blank"
            rel="noreferrer"
            aria-label={t('settings.about.tagLinkAria', { tag: buildTagValue })}
          >{buildTagValue}</a>
          <a
            href={`https://github.com/bhxch/vviewer/tree/${buildTagValue}`}
            target="_blank"
            rel="noreferrer"
            aria-label={t('settings.about.sourceLinkAria', { tag: buildTagValue })}
          >{t('settings.about.sourceSuffix')}</a>
        </span>
      </div>
    {/if}
  {/if}
```

**ESLint 纪律（必读）**：`svelte/no-navigation-without-resolve` 靠**字面量**识别绝对 URL，不解析模板串里的标识符——故 href 必须写成**完整字面量前缀**的模板串（`https://github.com/bhxch/vviewer/commit/` 整段写死，运行时值只插在路径段内），**不得**写成 `` `${REPO_URL}/commit/…` ``（会被判为内部链接并要求 `resolve()`）。本文件既有的 `REPO_URL` 常量只用于纯字面量 href，不改为拼接式。

- [ ] **Step 7: 跑测试确认 PASS**

Run: `pnpm vitest run apps/web/src/lib/settingsCenter.test.ts`
Expected: PASS —— AboutSection 用例绿。

- [ ] **Step 8: 类型与 lint 校验**

Run: `pnpm typecheck && pnpm lint`
Expected: 两者均 0 error（svelte-check 覆盖 `AboutSection.svelte` 的模板类型；`t()` 的占位符参数由 `TFunction` 类型锁——传 `{ hash }` / `{ tag }` 须与目录值里的占位符名逐字一致，错了编译期即红）。

- [ ] **Step 9: 提交**

```bash
git add apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts apps/web/src/lib/i18n/catalogs/en/settings.ts apps/web/src/lib/settings/AboutSection.svelte apps/web/src/lib/settingsCenter.test.ts
git commit -m "feat(web): 关于节底部展示构建版本——commit 链接与 tag/源码跳转

用户报障时需要自证构建身份。构建块置于持久化存储块之后，commit 短 hash
链到 GitHub commit 页；HEAD 精确命中 tag 时，tag 名链到 release 页、其后
「（源码）」链到 tree 页。三链接均带含可见文本的 aria-label。"
```

---

### Task 4: e2e 断言（构建信息块在场 + 链接目标）与域文档登记

**Files:**
- Modify: `apps/web/e2e/b-settings-center.spec.ts`（SC-07 用例增补断言）
- Modify: `docs/e2e/settings-center.md`（SC-07 行补「构建信息块」断言面；§1.1 链路源码锚表补 `apps/web/vite.gitInfo.ts` 一行）

**Interfaces:**
- Consumes: Task 3 的 DOM 形态；Task 2 的 `VV_BUILD_COMMIT` / `VV_BUILD_TAG` 环境变量通道。
- Produces: e2e 恒真断言面（tag 行经固定注入值断言，不依赖 CI checkout 是否带 tag 引用）。

- [ ] **Step 1: 在 e2e 构建脚本注入固定值**

`apps/web/package.json` 的 `build:e2e` 脚本改为：

```json
    "build:e2e": "node ../../tools/gen-icons.mjs && env VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/ VV_BUILD_COMMIT=abc1234 VV_BUILD_TAG=v9.9.9-e2e vite build && node scripts/check-pwa-build.mjs",
```

（`VV_BUILD_COMMIT` / `VV_BUILD_TAG` 为 Task 2 建的覆写通道；CI 的 e2e 构建走 `ci.yml` 的 `pnpm --filter web build`（非 `build:e2e`），故 CI 侧需在同一步注入同值——见 Step 2。）

- [ ] **Step 2: 在 CI e2e 构建步注入同值**

`.github/workflows/ci.yml` 的 e2e-prep job 内 `- run: pnpm --filter web build`（其 `env:` 已有 `VV_GRAMMAR_CDN`）补两行：

```yaml
        env:
          VV_GRAMMAR_CDN: https://cdn.grammars.test/grammars/
          VV_BUILD_COMMIT: abc1234
          VV_BUILD_TAG: v9.9.9-e2e
```

- [ ] **Step 3: 写 e2e 断言（`apps/web/e2e/b-settings-center.spec.ts` 的 SC-07 用例内，追加在既有 health 摘要断言之后）**

```ts
    // 构建信息块（构建期注入的 git 身份；e2e 构建注入固定值 → tag 行恒在场）
    await expect(page.locator('.vv-settings-label', { hasText: '构建信息' })).toBeVisible();
    const commitRow = page.locator('.vv-about-row', { hasText: '提交' });
    await expect(commitRow.locator('a')).toHaveAttribute(
      'href',
      'https://github.com/bhxch/vviewer/commit/abc1234'
    );
    await expect(commitRow.locator('a')).toHaveText('abc1234');
    // aria-label 须含可见文本（axe label-content-name-mismatch 口径）
    await expect(commitRow.locator('a')).toHaveAttribute('aria-label', /abc1234/);
    const tagRow = page.locator('.vv-about-row', { hasText: '标签' });
    await expect(tagRow.locator('a').first()).toHaveAttribute(
      'href',
      'https://github.com/bhxch/vviewer/releases/tag/v9.9.9-e2e'
    );
    await expect(tagRow.locator('a').first()).toHaveAttribute('aria-label', /v9\.9\.9-e2e/);
    await expect(tagRow.locator('a').nth(1)).toHaveAttribute(
      'href',
      'https://github.com/bhxch/vviewer/tree/v9.9.9-e2e'
    );
    await expect(tagRow.locator('a').nth(1)).toHaveText('（源码）');
    await expect(tagRow.locator('a').nth(1)).toHaveAttribute('aria-label', /（源码）/);
```

注意：`hasText: '提交'` 会同时命中「提交」行；断言用 `toHaveAttribute` 精确比 URL。

- [ ] **Step 4: 跑定向 e2e 确认 PASS**

Run: `node .temp/e2e-gate/run.mjs --label about-build --spec e2e/b-settings-center.spec.ts`
Expected: PASS —— SC-07 用例绿（构建产物含注入的固定值）。**注意**：门禁执行器会自动跑 `pnpm --filter web build:e2e`（含 Step 1 的注入），无需手工先构建。

- [ ] **Step 5: 更新域文档 `docs/e2e/settings-center.md`**

a) §2 场景清单表 SC-07 行的「期望」列末尾追加：`；⑤ 构建信息块（commit 短 hash 链接 GitHub commit 页；HEAD 命中 tag 时 tag 名链 release 页 +「（源码）」链 tree 页）`。

b) §1.1 链路源码锚表增一行：

```
| 构建期 git 探测 | `apps/web/vite.gitInfo.ts`：`readGitInfo(cwd)`（commit 短 hash + HEAD 精确命中 tag；不可得 → 空串）、`apps/web/vite.config.ts` 的 `define` 注入 `__BUILD_COMMIT__` / `__BUILD_TAG__` |
```

- [ ] **Step 6: 提交**

```bash
git add apps/web/package.json .github/workflows/ci.yml apps/web/e2e/b-settings-center.spec.ts docs/e2e/settings-center.md
git commit -m "test(e2e): 关于节补构建信息块断言——commit 与 tag 双链接目标

CI 浅克隆不带 tag 引用，tag 行是否在场随环境而变；e2e 构建注入固定
VV_BUILD_COMMIT / VV_BUILD_TAG，使两个跳转目标的断言成为恒真面。"
```

---

## 5. 收口（全部任务完成后）

- [ ] **Step 1: 全量单测**

Run: `pnpm vitest run`
Expected: 全部 PASS（含新增 3 个测试文件与既有 2000+ 用例）。

- [ ] **Step 2: lint + typecheck**

Run: `pnpm lint && pnpm typecheck`
Expected: 0 error / 0 warning（typecheck 含 svelte-check，输出 0E0W）。

- [ ] **Step 3: e2e 全量（web 套件）**

Run: `node .temp/e2e-gate/run.mjs --label about-build-final`
Expected: PASS（web 套件全量；CI e2e 为分片跑法，本地全量约 17 分钟）。

- [ ] **Step 4: 构建产物自检（人眼）**

Run: `pnpm --filter web build:e2e && grep -o 'abc1234' apps/web/build/_app/immutable/assets/*.js | head -3`（或直接 `rg 'abc1234' apps/web/build`）
Expected: 产物含注入的 commit 值 → 注入通道端到端连通。

- [ ] **Step 5: 提交收口（若 Step 1–4 有改动）**

```bash
git add -A && git commit -m "chore(web): 关于节构建版本信息批收口"
```
