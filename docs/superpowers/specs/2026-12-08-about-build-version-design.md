# 关于节构建版本信息（commit 短 hash + tag）— 设计

日期：2026-12-08
范围：`apps/web`（设置中心「关于」节）
状态：已实施

## 1. 意图与动机

「关于」节当前只展示**语义版本**（前端 `package.json` version / 服务端 health version），
不含**构建身份**。用户报障时拿到「0.1.0」无法定位到具体代码状态——本仓版本号长期停在
`0.1.0`（`apps/web/package.json`），版本号无区分度。

补一条构建身份（commit 短 hash，可点击跳 GitHub 对应 commit 页）使「我跑的这份是哪个
commit」可自证；HEAD 恰好落在某个 tag 上时一并显示 tag 名，使「这是不是某个正式发布」
一眼可辨。

## 2. 目标 / 非目标

**目标**
1. 「关于」节最底端展示 commit 短 hash，链接到 GitHub commit 页。
2. HEAD 被 tag 精确命中时，额外显示该 tag 名；tag 名链接到 GitHub release 页，
   其后括号「（源码）」链接到 GitHub tree 页。
3. 构建期信息走既有 `define` 注入通道（与 `__APP_VERSION__` 同源同形态）。
4. 无 git 环境（npm 打包、无 `.git` 拷贝）优雅降级：不显示构建块，绝不抛错。
5. 构建期信息可由环境变量覆写（`VV_BUILD_COMMIT` / `VV_BUILD_TAG`），供 e2e 断言
   固定值——CI 的 e2e 产物由浅克隆 checkout 构建，其 HEAD 是否命中 tag 不确定（见 §7），
   固定注入让 tag 行的 e2e 断言成为恒真断言面而非「碰巧在场」。

**非目标**
- 不做运行时查询 GitHub API（无网环境不可用，且匿名 API 限速）。
- 不改服务端 health 契约（前端构建身份与后端版本无关）。
- 不改「前端版本 / 服务端版本」两行的既有语义与不一致注记。
- 不做「未打 tag 时显示最近 tag + 落后提交数」（口径已裁决为**精确命中才显示**）。

## 3. 现状（实读锚点）

| 面 | 锚 |
|---|---|
| 关于节组件 | `apps/web/src/lib/settings/AboutSection.svelte`（三块：项目信息 / 存储用量与配额 / 持久化存储；最底块为持久化存储） |
| 构建信息读取 | `apps/web/src/lib/buildInfo.ts`（`appVersion()`；`declare const __APP_VERSION__` + `typeof` 守卫，vitest 无 define → `null` → UI 降级「开发构建」） |
| 构建期注入 | `apps/web/vite.config.ts` `define` 块（`__BUILD_REVISION__` / `__APP_VERSION__` 等） |
| 既有外链形态 | `AboutSection.svelte` 三条外链（`REPO_URL` / `LICENSE_URL` / `NOTICES_URL`，均 `target="_blank" rel="noreferrer"`） |
| i18n 目录 | `apps/web/src/lib/i18n/catalogs/{zh-CN,en}/settings.ts` 的 `settings.about.*` 段 |
| 仓库标识 | `REPO_URL = 'https://github.com/bhxch/vviewer'`（已存在于 AboutSection） |
| 本仓 tag 现状 | `v0.1.0`~`v0.1.4`；当前 HEAD `0971ee2` 未被任何 tag 命中（`git describe --tags` → `v0.1.4-81-g0971ee2`） |

## 4. 方案比较与选定

### 4.1 构建身份的数据来源

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）** 构建期 git 注入 | `vite.config.ts` 执行 `git rev-parse --short HEAD` + `git tag --points-at HEAD`，经 `define` 注入 `__BUILD_COMMIT__` / `__BUILD_TAG__` | 与 `__APP_VERSION__` 同源同形态；CI 浅克隆可用（`rev-parse` 不需历史）；无 git 环境降级为空串 |
| B 构建期写生成文件 | 构建脚本落一份 `build-info.json` | 多一个不入库生成物，与本仓「生成物占位铁律」冲突，收益不相称 |
| C 服务端 health 携带 | Rust build.rs 嵌入 git 信息 → health API | 要改 Rust 构建 + 契约；Pages/静态部署无服务端 → 前端拿不到；范围过大 |

### 4.2 tag 口径

**选定：精确命中才显示。** `git tag --points-at HEAD` 命中才显示 tag 名；否则只显示短
hash。语义即「本次构建**就是**这个发布」，避免「最近 tag + 落后 N 个提交」把距离语义
混入版本身份。

### 4.3 tag 的链接形态

**选定：tag 名 → release 页；其后「（源码）」→ tree 页。**

```
标签   v0.1.4（源码）
       ↑        ↑
   release页   tree页
```

- release 页：`https://github.com/bhxch/vviewer/releases/tag/<tag>`——本仓每个发布 tag
  都经 `release.yml` 的 `gh release create` 建过 release，指向的是发布产物页。
- tree 页：`https://github.com/bhxch/vviewer/tree/<tag>`——对该 tag 必定可打开，显示该
  tag 对应的源码树。
- 「（源码）」作为独立链接文字，让「tag 名」与「源码树」两个跳转目标在视觉上可区分；
  它不是 tag 名的一部分，故用括号包裹。

### 4.4 布局

「关于」节最底端新增一个独立分节（`vv-settings-label` + `vv-about-row`），位于持久化
存储块之后：

```
构建信息
  提交    0971ee2        ← 链到 GitHub commit 页
  标签    v0.1.4（源码）  ← 仅当 HEAD 精确命中 tag 时出现
```

用既有的 `.vv-settings-label` / `.vv-about-row` / `.vv-about-key` 三件套，不新增类名
（`.vv-*` 类名是 e2e 锚与红线条目，见 `docs/design/ui-design-system.md` §0）。

### 4.5 文案（i18n）

新增 `settings.about.*` 键，zh-CN / en 两侧同键集、占位符集合相等（聚合机检硬断言）：

| 键 | zh-CN | en |
|---|---|---|
| `settings.about.buildLabel` | 构建信息 | Build info |
| `settings.about.commitKey` | 提交 | Commit |
| `settings.about.tagKey` | 标签 | Tag |
| `settings.about.commitLinkAria` | 提交 {hash} | Commit {hash} |
| `settings.about.tagLinkAria` | 发布 {tag} | Release {tag} |
| `settings.about.sourceSuffix` | （源码） | (source) |
| `settings.about.sourceLinkAria` | （源码）{tag} | (source) {tag} |

commit hash 与 tag 名是**运行时值**（构建期注入），不是文案——按 frontend-conventions
§3.3 不入目录；但「（源码）」是**界面文字**（CJK 字面量禁令覆盖），须走目录。

无障碍（axe `label-content-name-mismatch` 要求「可见文本 ⊆ 可访问名」）：
- 提交链接可见文字是裸 hash（读屏不可解）→ `aria-label` = 「提交 {hash}」，含 hash。
- tag 链接可见文字是 tag 名 → `aria-label` = 「发布 {tag}」，含 tag 名。
- 「（源码）」链接可见文字为「（源码）」→ `aria-label` = 「（源码）{tag}」，**前缀含可见
  文字**（若只写「源码 {tag}」则可见文字不含于可访问名 → axe 判违规）。

## 5. 实施要点

### 5.1 构建期注入（`apps/web/vite.config.ts`）

在既有 `define` 块旁新增：

- `__BUILD_COMMIT__`：`VV_BUILD_COMMIT` 环境变量优先，否则 `git rev-parse --short HEAD`
  的输出；命令失败/无 git → 空串。
- `__BUILD_TAG__`：`VV_BUILD_TAG` 环境变量优先，否则 `git tag --points-at HEAD` 的首行；
  无命中/命令失败 → 空串。

执行面：`node:child_process` 的 `execFileSync`（同步，配置加载期一次），命令不可用时
吞异常并落空串——构建不得因缺 git 而失败。

**注入函数的可测形态**：`git` 调用封在一个导出的纯函数里（如
`apps/web/vite.gitInfo.ts` 的 `readGitInfo(cwd)`），使其可在 vitest 中以**临时 git 仓
fixture** 直测（`tools/grammar-builder/test/build.test.ts` 的本地 git fixture 先例），
而不必真在 CI 里造 tag。函数放 `apps/web/` 根（非 `src/`）——它是构建期 Node 侧代码，
不进浏览器包，且不被 `svelte-check` 的浏览器语义约束。

**环境变量优先的取值顺序**：env 覆盖必须在 git 之前——CI e2e 用它钉死断言值；
本地/CI 常规构建不设该变量，走 git 探测。

### 5.2 读取层（`apps/web/src/lib/buildInfo.ts`）

沿用 `appVersion()` 的既有形态新增两个导出：

- `buildCommit(): string | null` — 空串视为不可得，返回 `null`。
- `buildTag(): string | null` — 同上。

`typeof` 守卫形态照抄现有实现（vitest 根无 `define` → 恒 `null` → 组件不渲染构建块）。

### 5.3 组件（`apps/web/src/lib/settings/AboutSection.svelte`）

- 引入 `buildCommit()` / `buildTag()`，在既有 `frontendVersion` 同款「构建期定型」位置
  取值。
- 最底端新增构建信息块：`commit === null` 时整块不渲染（无 git 环境 → 回到现状版面）。
- commit 短 hash：链接文字即 hash，`href` 为 GitHub commit 页（`/commit/<hash>`），
  `target="_blank" rel="noreferrer"`。
- tag 行：`tag !== null` 时才渲染。tag 名为链接（release 页），其后紧跟「（源码）」链接
  （tree 页）。
- 无障碍：hash 链接的可见文字是裸 hash，读屏不可解 → 加 `aria-label`（走 `t()`，含可见
  文本以满足 axe `label-content-name-mismatch`）。tag 链接与「（源码）」链接同理（见
  §4.5 无障碍段）。
- ESLint 纪律：`svelte/no-navigation-without-resolve` 靠字面量识别绝对 URL，不解析模板
  串里的标识符 → href 需写**完整字面量**（与本文件既三条外链同款注释所述纪律）。
  本次 URL 含运行时 hash/tag，故把「仓库根 + 路径」写成**完整字面量模板**（模板首段
  即完整 `https://github.com/bhxch/vviewer/...` 前缀，运行时值以 `${}` 插在路径段内），
  而非用 `${REPO_URL}` 拼接——后者会被该规则判为内部链接并要求 `resolve()`。
  既有 `REPO_URL` 常量在本文件只用于纯字面量 href，不改为拼接式。

### 5.4 测试与门禁

| 面 | 手段 |
|---|---|
| git 探测 | 新增 `apps/web/vite.gitInfo.ts` + `apps/web/vite.gitInfo.test.ts`：临时 git 仓 fixture（`git init` → commit → tag）直测「命中 tag → 有 tag 值」「未命中 → 空串」「非 git 目录 → 空串不抛错」。 |
| `buildInfo` 读取层 | 新增 `apps/web/src/lib/buildInfo.test.ts`：vitest 根无 define → `buildCommit()` / `buildTag()` 恒 `null`（可测形态）。 |
| 组件契约 | `settingsCenter.test.ts` 的 AboutSection 源码锚用例增补：断言组件引用 `buildCommit()` / `buildTag()`，且 tag 链接与「（源码）」两个跳转目标都在场。 |
| i18n 聚合 | 既有 `catalogs.aggregate.test.ts` 四断言自动覆盖新增键（zh/en 同键集 + 占位符集合相等）。 |
| e2e | `apps/web/e2e/b-settings-center.spec.ts` 的 SC-07 增补断言：构建信息块在场、提交行链接指向 GitHub commit 页、tag 行两个链接目标正确。**tag 行经 `VV_BUILD_TAG` 环境变量固定注入**（e2e 构建注入 `v9.9.9-e2e`）→ 断言恒真。 |
| 门禁 | `pnpm lint` / `pnpm typecheck` / `pnpm vitest run` + 定向 e2e（`.temp/e2e-gate/run.mjs`）。 |

## 6. 文档

- `docs/e2e/settings-center.md`：SC-07 行补「构建信息块」断言面。
- `docs/design/frontend-conventions.md`：不需改（本次不新增交互形态/浮层，不触发语义
  清单登记）。

## 7. 遗留与边界

- **npm 打包无 git**：Web 应用不入 npm（`apps/web` private），但仓库外拷贝构建时可能
  无 `.git` → 构建块整体不渲染。此为设计内降级。
- **CI 浅克隆**：`git rev-parse --short HEAD` 与 `git tag --points-at HEAD` 均只需当前
  HEAD 与本地 tag 引用，浅克隆（`fetch-depth: 1`）下可用；tag 行在 CI 上是否出现取决于
  checkout 是否带 tag 引用，故 e2e 不对 tag 行写死断言。
- **tag 行是「精确命中」**：本地开发态通常不命中（当前 HEAD 落后 v0.1.4 共 81 个提交），
  此时只见短 hash。
