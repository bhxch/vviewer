# 构建块降级态黑盒锚（SC-22 / SC-23）实现方案（2026-12-20）

> **2026-12-20 已按本方案 + 评审意见实现落地（修订记录与验证证据见 §8）。** 本文原始设计期表述保留作溯源；凡与 §8 冲突处，以 §8 为准（CI 构建顺序改为「变体先、主构建后」、ESLint ignores 补齐、本地 skip 语义收紧、静态伺服 fallback 收窄等）。每一条结论均带 `file:line` 锚；实现阶段按 §6 任务清单逐条执行、按 §5 验证方式判红/绿。

**Goal:** 给「关于节构建信息块」的两个**降级态**补上真正的黑盒 e2e 锚：
- **SC-22 整体缺席态**：构建期无 git 身份 → 「构建信息」整块（label + 提交行 + 标签行）不渲染，关于节其余内容不受影响；
- **SC-23 标签行缺席态**：commit 在场但 tag 不可得 → 只有「提交」行，标签行与「（源码）」链接整体缺席（**这是本仓 CI 部署产物的真实形态**）。

**Architecture:** 同一份 `vite.config.ts` 增加**构建变体**开关（env `VV_BUILD_VARIANT`），把 kit `outDir` / adapter-static `pages`+`assets` / VitePWA `outDir` 一并改到**变体专属目录**（`apps/web/.svelte-kit-variant-<name>` 与 `apps/web/build-variant-<name>`），主产物（`.svelte-kit/`、`apps/web/build/`）零触碰；用**显式空串**（`VV_BUILD_COMMIT=` / `VV_BUILD_TAG=`）而非 unset 注入「不可得」；新增 spec `apps/web/e2e/b-about-build-info.spec.ts` 在 spec 内起**自有静态 HTTP 伺服面（临时端口 origin）** 伺服变体产物，断言关于节 DOM。

**Tech Stack:** Vite 8 + SvelteKit 3（配置全在 `apps/web/vite.config.ts` 的 `sveltekit()` 插件参数里，无 `svelte.config.js`）、`@sveltejs/adapter-static`、Playwright（chromium + mobile 双 project）。

**约束（brief 硬纪律，逐条落位见 §3.8）：** ① JSDoc 块注释内不写含 `*/` 的 spec 文件通配；② 模板串里的字面量「美元符号+花括号」序列需转义；③ **en 目录值不得改动**（已核实 en 侧构建块值为英文，见 §7）。

---

## 0. 事实核实结论（每条均经源码 + 运行时实测核对）

### 0.1 身份注入语义：**显式空串 = 显式不可得，不回退 git 探测**

- `apps/web/vite.gitInfo.ts:79-90` — `resolveBuildIdentity(cwd, envCommit, envTag, probe)`：
  - `:85` `const commit = envCommit === undefined ? undefined : envCommit.trim();`
  - `:87` `const probed: GitInfo = commit === undefined || tag === undefined ? probe(cwd) : { commit: '', tag: '' };`
  - `:89` `return { commit: commit ?? probed.commit, tag: tag ?? probed.tag };`
- 推论（逐条实测）：
  - `env VV_BUILD_COMMIT= VV_BUILD_TAG= node -e …` → `{"c":"","t":"","has":true}`：**空串是「已定义」**，`commit === undefined` 为假 → **不执行 git 探测** → 返回 `''`（`'' ?? x` 得 `''`，`??` 只在 null/undefined 回退）。
  - `env -u VV_BUILD_COMMIT -u VV_BUILD_TAG node -e …` → `{"has":false}`：**unset 才触发探测** → 本仓当前 HEAD 迟于 v0.1.4 无 tag → commit=真 hash、tag='' → 会**误**满足 SC-23 而不满足 SC-22。
  - `apps/web/vite.gitInfo.ts:57-64` `readGitInfo(cwd)`：仅当 `<cwd>/.git` 不存在时才返回空串；本仓有 `.git` → 裸 build 会拿到真 commit。
- 注释同口径：`apps/web/vite.config.ts:44-45`（「env 显式设空串 = 显式不可得，不回退探测——语义见 resolveBuildIdentity 注释」）。

### 0.2 注入是**编译期**的（`define`）→ 降级态必须各自一份**构建产物**

- `apps/web/vite.config.ts:46-50`：`resolveBuildIdentity(repoRoot, process.env.VV_BUILD_COMMIT, process.env.VV_BUILD_TAG)`。
- `apps/web/vite.config.ts:1013-1015`：`define` 块 `__BUILD_COMMIT__: JSON.stringify(BUILD_COMMIT)` / `__BUILD_TAG__: JSON.stringify(BUILD_TAG)`（`JSON.stringify('')` → `""`）。
- `apps/web/src/lib/buildInfo.ts:17-18` 声明 `__BUILD_COMMIT__` / `__BUILD_TAG__`；`:21-27` `buildCommit()` 返回 `null` 当且仅当值不是非空字符串；`:30-36` `buildTag()` 同。
- ⇒ **运行时无法切换**：`define` 在构建期被内联进 bundle，SC-22 与 SC-23 需要**两份独立产物**（也正因此不能复用主套件 4173 的那份）。

### 0.3 渲染门控（两个嵌套 `{#if}`）

- `apps/web/src/lib/settings/AboutSection.svelte:36-37`：`const buildCommitValue = buildCommit(); const buildTagValue = buildTag();`（模块 init 期取值）。
- `:197` `{#if buildCommitValue !== null}` —— **外层门控包住整块**：`:198` 的 `.vv-settings-label`（「构建信息」）、`:199-209` 的「提交」行（`href` :203 = `.../commit/${buildCommitValue}`，`aria-label` :206）。
- `:210` `{#if buildTagValue !== null}` —— **内层门控**只包「标签」行：`:211-228`（release 链 :215、tree「（源码）」链 :221、`aria-label` :224、文本 :225）。
- ⇒ **SC-22** = commit `''` 且 tag `''` → `buildCommitValue === null` → 整块不渲染；**SC-23** = commit 非空、tag `''` → 仅「提交」行，无标签行、无（源码）链。
- 关于节其余内容（**正向防空断言**的落点，不受外层门控影响）：`:89` 的 `settings.about.projectLabel`（zh 值「项目信息」，`zh-CN/settings.ts:442`）、`:116-119` 的 `repoKey` 行（zh「仓库」`:454`）、`:120-123` 的 `licenseKey` 行（zh「许可」`:455`）。

### 0.4 变体构建的**隔离要求**（否则会打坏主产物）

| 必须改道的面 | 锚 | 不改的后果 |
| --- | --- | --- |
| kit `outDir` | `apps/web/vite.config.ts:716-726` 的 `sveltekit({…})`（实现后行号）；`node_modules/@sveltejs/kit/src/core/config/options.js:161` `outDir: string('.svelte-kit')`；`config/index.js:146` `config.outDir = path.resolve(cwd, config.outDir)` | 覆盖 `.svelte-kit/output`（主套件 4173 的 preview 伺服面 + CI artifact `e2e-web-build`） |
| adapter-static `pages` / `assets` | `vite.config.ts:702` `adapter({ fallback: 'index.html' })`（默认值）；`node_modules/@sveltejs/adapter-static/index.js:67-69` `{ pages = 'build', assets = pages, fallback }`、`:73-74` **`rmSync(assets)` + `rmSync(pages)`** | **先删 `apps/web/build`（主静态产物 + artifact `e2e-web-static`）** 再写变体 |
| VitePWA `outDir` | `vite.config.ts:725` `outDir: '.svelte-kit/output/client'`（硬编码） | 变体 sw.js / workbox 写进**主** client 树，污染主产物 precache |
| preview 的 `/index.html` 路径 | `vite.config.ts:348-370`，`:355` `new URL('./build/index.html', …)` | 变体若走 `vite preview` 会伺服主产物 index.html（本方案不用 preview，但保持一致防呆） |
| `check-pwa-build.mjs` 的目录 | `apps/web/scripts/check-pwa-build.mjs:11` `new URL('../build/', import.meta.url)` | 变体构建若跟着跑会检查**主** build；变体脚本不调用它（见 §3.2） |
| `.gitignore` | `.gitignore:7-8` 只忽略 `apps/web/.svelte-kit/` 与 `apps/web/build/`（带尾斜杠，不匹配变体目录） | 变体目录未忽略 → 大体积产物变 untracked 噪音 / 误提交 |

> kit 3 的 `sveltekit()` 插件参数**确实接受 `outDir`**（实测）：
> `split_config({ outDir: '.svelte-kit-variant', paths: { base: '' }, compilerOptions: { runes: true } })` → `svelte_config.outDir === '.svelte-kit-variant'`；`validate_config(...)` 通过（`node_modules/@sveltejs/kit/src/core/config/index.js:23` `split_config`、`:167` `validate_config`）；`public.d.ts:241` `outDir?: string`。
> adapter-static 的 `pages`/`assets` 在其类型 `node_modules/@sveltejs/adapter-static/index.d.ts`（`AdapterOptions`）里是公开选项。

**共享写面（变体构建会写，但无害，须按顺序）**：

- `apps/web/vite.config.ts:292-310` `genSwCleanup()` 写 `static/vv-sw-cleanup.js`（`:290` `SW_CLEANUP_DEST`），内容含 `BUILD_REVISION`（`:39`，分钟级）；`vite.config.ts:181-200` `copyTsQueries` 写 `static/queries`（`:22`）、`:265-271` `copyLibarchiveAssets` 写 `static/libarchive`（`:262`）、`tools/gen-icons.mjs` 写 `static/icons`。这些都是**共享 `static/` 的构建期写**，因此顺序上**主构建先跑、变体构建后跑**——主产物里这些文件是主构建当时拷进去的快照（kit `writeClient` 拷贝），之后的变体构建改写 `static/` 不会回头改主产物。
- `node_modules/@sveltejs/kit/src/core/sync/write_tsconfig/index.js:34` `rootDirs: [root, \`${kit.outDir}/types\`]` 写进 `apps/web/node_modules/$app/tsconfig.json`（`:86-90` `write_parent_tsconfig`）。变体构建（`vite build` → `build/index.js:140` `sync.all(kit, root, manifest_data)` → `sync.js:79-82` → `write_tsconfig`）会把该共享文件的 `rootDirs` 指到变体的 `types` 目录；下一次 `pnpm --filter web typecheck`（`apps/web/package.json:11`：`svelte-kit sync && svelte-check --tsconfig ./tsconfig.json`）的 `sync` 会写回默认 `.svelte-kit/types` → **自愈**。CI 上 typecheck 在 `web` job（另一台 runner），不受 e2e-prep 内变体构建影响。

### 0.5 e2e 侧既有先例（可直接借形）

- **spec 内自起静态伺服面**：`apps/web/e2e/b-sw-runtime-cache.spec.ts:203-260` `startFixture(dir)` 伺服 `apps/web/build`；`:170-186` MIME 表；`:244` `server.listen(0, '127.0.0.1')` → 临时端口，注释 `:28-29`「端口取临时端口（listen(0)），不与 playwright webServer 的 4173 冲突」。
- **`test.use({ serviceWorkers: 'block' })`**：`apps/web/e2e/b-grammar-spa-fallback.spec.ts:41`（SW 屏蔽求确定性）。
- **CDN 全域 abort**：同文件 `:191-192` `page.route('**/cdn.grammars.test/**', route => route.abort())`（仓纪律：不专门 mock CDN 的用例一律 blockCdn，杜绝外网抖动）。
- **缺件 skip**：`apps/web/e2e/b-settings-center.spec.ts:585` `test.skip(!existsSync(BIN), 'release server 未构建…')`。
- **设置中心装置**：`apps/web/e2e/settings-center.ts:20` `SETTINGS_ROOT`、`:23-27` `openSettings(page)`、`:38-40` `gotoGroup(page, '关于')`（**按组名定位，zh locale 限定**；默认 locale 即 zh-CN，`apps/web/src/lib/i18n/core.ts:68`）。
- **SC-07 的断言锚风格**：`b-settings-center.spec.ts:387`（`.vv-settings-label` hasText 构建信息）、`:390-392`（`commitRow` 用 `.vv-about-key` 锚定正则 `/^提交$/`，注释 `:388-389` 说明行级 `hasText` 是子串语义会多命中）、`:400-402`（`tagRow` 同理 `/^标签$/`）、`:403-412`（tag 两链 href 与「（源码）」文本）。
- **`playwright.config.ts:18` `baseURL: 'http://127.0.0.1:4173'`**；`:36-49` projects = chromium + mobile(375×667)。**注意 `apps/web/e2e/helpers.ts:20-26` 的 `waitAppMounted(page)` 内部写死 `page.goto('/')`（相对 baseURL=4173）——不能用于本 spec 的变体 origin**，须自己 `page.goto(base)` 再等 `.vv-tabbar` 可见。

### 0.6 场景编号与 CI 拓扑

- `tools/e2e-scenario-id-guard.mjs:40` `SCAN_ROOTS = ['apps/web/e2e', 'apps/web/e2e-server']`；判据「同一 id 出现在 ≥2 个 spec 文件 → 红」。**SC-22 / SC-23 当前在 spec 文件里零出现**（已 grep 核实）→ 可用；标题必须**以 id 开头**（`SC-22 …`）。
- `.github/workflows/ci.yml:383-390` e2e-prep 的主构建（`pnpm --filter web build`，env `VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/`、`VV_BUILD_COMMIT: abc1234`、`VV_BUILD_TAG: v9.9.9-e2e`）。
- 上传：`:453-459` `e2e-web-build`（`apps/web/.svelte-kit/output`）、`:478-486`（设计期行号；实现后 ci.yml 行号已顺移，按 artifact 名检索）`e2e-web-static`（`apps/web/build`）。e2e job 下载：`:570-596`；消费面自检 `:598-599`。
- `tools/check-e2e-surfaces.mjs:31-82` `CONSUMER_SURFACES`（分片 runner 必备面）+ `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts:124-135` **路径集合锁定**（改清单须同步改该锁定数组）。`e2e-server` job 不跑 consumer 自检（`ci.yml:705` 注释）→ 变体产物不必下发到它。
- `tools/e2e-list-guard.mjs` 的基线在 prep 现场采（非入库文件）→ 新增 spec 的用例自动进基线，**无手工步骤**。

### 0.7 文档登记面（现况）

- `docs/e2e/settings-center.md:1` 标题已写「SC-01~26」；§2 场景清单（`:38-66`）现只列 SC-01~21、SC-24、SC-26（**24 编号**）；§2.1 恒真性自查（`:67-86`）；§4.1 环境（`:117-128`，含「24 个场景 … × 2 project = 48 个 test」与套件行）；§4.2 夹具（`:129-141`，含「构建期注入的 git 身份」行）。
- `docs/e2e/README.md:62` 索引行：`SC-01~09、SC-10~19、SC-20~21、SC-24、SC-26（24 编号，含 SC-06/2）`。
- `docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md:314` 遗留条目已由 `3bb6746` 指向本方案（实现后状态见 §8）。

---

## 1. 方案（选定路线 + 为什么选它 + 为什么选别的）

### 1.1 选定路线：**构建变体产物（另 outDir / 另 adapter 目录）+ spec 内自起静态伺服（临时端口 origin）**

1. **`apps/web/vite.config.ts` 加一个变体开关**：读 `process.env.VV_BUILD_VARIANT`（空/未设 = 主产物，行为逐字不变）。
   - `sveltekit({ outDir: '.svelte-kit-variant-<v>', adapter: adapter({ pages: 'build-variant-<v>', assets: 'build-variant-<v>', fallback: 'index.html' }), … })`
   - `VitePWA({ outDir: '.svelte-kit-variant-<v>/output/client', … })`
   - `serveIndexHtmlInPreview` 的 index 路径同样走变体目录（防呆）
2. **`apps/web/package.json` 加两个 npm 脚本**（照 `build:e2e`（`:9`）的 `env … vite build` 形态）：
   - `build:e2e:variant:no-commit` — `VV_BUILD_VARIANT=no-commit` + `VV_BUILD_COMMIT=` + `VV_BUILD_TAG=`（**两个都显式空串**）
   - `build:e2e:variant:no-tag` — `VV_BUILD_VARIANT=no-tag` + `VV_BUILD_COMMIT=abc1234` + `VV_BUILD_TAG=`（tag 显式空串）
   - 其余 env 与 `build:e2e` 对齐（`VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/`）→ **变体产物 ≡ 主 e2e 产物，唯一变量是身份注入值**。
3. **CI（`.github/workflows/ci.yml`）**：e2e-prep 在主构建步（`:383-390`）之后加一步顺序跑两个变体构建；把 `apps/web/build-variant-no-commit` 与 `apps/web/build-variant-no-tag` 作为两个 artifact 上传（`e2e-web-variant-no-commit` / `e2e-web-variant-no-tag`）；e2e job 下载到同路径（插在 `:576-577` 之后、`:598` 消费面自检之前）。
4. **`tools/check-e2e-surfaces.mjs`** 的 `CONSUMER_SURFACES` 增两条（`apps/web/build-variant-no-commit/index.html`、`apps/web/build-variant-no-tag/index.html`），并同步 `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts:124-135` 的锁定数组 → **分片缺件在跑用例前就红**（「缺件即红」纪律），e2e-prep 的 producer 自检（`ci.yml:447`）也因此要求变体构建步在它之前完成。
5. **新建 spec `apps/web/e2e/b-about-build-info.spec.ts`**：
   - `test.use({ serviceWorkers: 'block' })`（照 `b-grammar-spa-fallback.spec.ts:41`）；
   - `beforeAll` 里对两份变体产物各起一个 node:http 静态伺服（照 `b-sw-runtime-cache.spec.ts:170-186, 203-260, 244`），`listen(0, '127.0.0.1')` → **临时端口、独立 origin**；
   - 每个用例：`page.route('**/cdn.grammars.test/**', r => r.abort())`（照 `b-grammar-spa-fallback.spec.ts:191-192`）→ `page.goto(base)` → `await expect(page.locator('.vv-tabbar')).toBeVisible()` → `openSettings(page)` → `gotoGroup(page, '关于')` → 断言（先正向后负面，见 §3.4）；
   - 变体目录缺失时 `test.skip(!existsSync(dir), '变体产物缺失：先跑 pnpm --filter web build:e2e:variant:no-commit')`（照 `b-settings-center.spec.ts:585`）——CI 上不缺（消费面自检兜底）。
6. **文档**：`docs/e2e/settings-center.md` §2 场景行 + §2.1 恒真性自查行 + §4.1/§4.2；`docs/e2e/README.md:62` 编号列；`docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md:314` 遗留登记指向本方案。

### 1.2 为什么不选其他路线

| 备选 | 否决理由（均经核实） |
| --- | --- |
| **B1. 复用主套件 4173 的那份产物 + 运行时改值** | `define` 是**编译期**常量（`vite.config.ts:1014-1015`），且 `buildInfo.ts` 在模块 init 期取值（`AboutSection.svelte:36-37`）——运行时无从切换。 |
| **B2. 复用主 e2e 产物（`build:e2e`）做 SC-23** | 主产物注入了 `VV_BUILD_TAG=v9.9.9-e2e`（`package.json:9` / `ci.yml:390`）→ 标签行**恒在场**（SC-07 / SC-24 / SC-26 都靠它）→ 不满足 SC-23 的「tag 缺席」形态。必须有**第二份**产物。 |
| **B3. 裸 `pnpm --filter web build`（不注入 env）** | ① 违「H11 铁律：禁裸 build」——裸 build 的默认目录即主产物目录（`.svelte-kit` / `build`，adapter-static `:73-74` 先 `rmSync` `build/`），svelte-kit 立刻坏；② 裸 build 走 git 探测（`vite.gitInfo.ts:57-64`），本仓有 `.git` → 得到 commit=真 hash、tag=''（HEAD 无 tag）→ **只能偶然满足 SC-23，永远得不到 SC-22**（SC-22 需要「无身份」：空串只能显式注入）。 |
| **B4. 改产品代码（把身份改成运行时读 window/localStorage 可覆盖）** | 违反「构建期定型」的产品语义（`buildInfo.ts:15`、`vite.config.ts:41-45` 注释），也把「注入面本身」拆掉——锚点会退化成测一个测试钩子。否。 |
| **B5. 只写 vitest 单测** | 非黑盒、且 root vitest 无 `define`（`buildInfo.ts:13` 注释：typeof 门 → 全返回 null）→ 区分不了「缺身份」与「缺 define」两种状态；既有的 `settingsCenter.test.ts` 只能做源码文本锚（gap-fill §2.1 已判）。 |
| **B6. 起第二个 `vite preview` 伺服变体** | 可行（`b-grammar-layers-server.spec.ts:79,123` 有 spawn `vite preview` 先例），但更重：要 spawn 子进程 + readiness 探测 + 把变体 env 透传给 preview；而 `vite preview` 读的是 kit 的 `outDir/output/server`（`node_modules/@sveltejs/kit/src/exports/vite/preview/index.js:30,86`），还得同步改 `serveIndexHtmlInPreview`。**spec 内静态伺服更简单**，且伺服的是 **adapter-static 部署产物**（与 GitHub Pages / `server --web-dist` 同一形态）。 |
| **B7. 用 Rust server `--web-dist` 伺服变体目录** | 需 `server/target/debug/vviewer` + `VV_SERVER_BIN_PREBUILT`（`ci.yml:626` 才有）；而 settings-center 域除 SC-09（release 二进制，CI 恒 skip）外**零二进制依赖**——引入它不划算。 |

---

## 2. 要改的文件清单

| # | 文件 | 改什么 | 规模 |
| --- | --- | --- | --- |
| 1 | `apps/web/vite.config.ts` | 新增变体开关：读 `VV_BUILD_VARIANT`，据此计算 `kitOutDir` / `adapterPagesDir` 并联动 4 处硬编码（`sveltekit({ outDir, adapter({ pages, assets, fallback }) })`；VitePWA `outDir`；preview index 路径）。**未设 env 时 4 处取值逐字同今日**。 | +~15 行 |
| 2 | `apps/web/package.json` | 在 `build:e2e`（`:9`）旁新增 `build:e2e:variant:no-commit` 与 `build:e2e:variant:no-tag` 两个脚本（`env … vite build`，**不调用** `check-pwa-build.mjs`） | +2 行 |
| 3 | `apps/web/e2e/b-about-build-info.spec.ts`（**新建**） | SC-22 / SC-23 两个用例 + 内置静态伺服（借 `b-sw-runtime-cache.spec.ts:170-186,203-260` 的形态）+ 断言（先正向后负，见 §3.4） | 新文件 ~150 行 |
| 4 | `.github/workflows/ci.yml` | e2e-prep：主构建步（`:383-390`）之后加变体构建步；上传 `e2e-web-variant-no-commit` / `e2e-web-variant-no-tag`（照 `:453-459` 形态）。e2e job：下载两步（插在 `:576-577` 之后、`:598` 消费面自检之前） | +~30 行 |
| 5 | `tools/check-e2e-surfaces.mjs` | `CONSUMER_SURFACES` 增 `apps/web/build-variant-no-commit/index.html`、`apps/web/build-variant-no-tag/index.html`（`type: 'file'`，带 `why`） | +2 条目 |
| 6 | `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts` | `:126-145` 锁定路径数组同步加两条（否则单测红） | +2 行 |
| 7 | `.gitignore` | 增 `apps/web/.svelte-kit-variant-*/` 与 `apps/web/build-variant-*/`（`:7-8` 的尾斜杠模式**不匹配**变体目录） | +2 行 |
| 8 | `docs/e2e/settings-center.md` | §2 场景清单增 SC-22 / SC-23 两行（场景行）；§2.1 恒真性自查增两场景的「什么产品改动会打红」行；§4.1 套件行加 `b-about-build-info.spec.ts`、用例规模 24→26 场景 / 48→52 test；§4.2 夹具增「构建变体产物」行 | +~14 行 |
| 9 | `docs/e2e/README.md` | `:62` 索引行：`SC-01~09、SC-10~19、SC-20~21、**SC-22~23**、SC-24、SC-26（**26** 编号，含 SC-06/2）` | 1 行 |
| 10 | `docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md` | `:314` 遗留条目改写：指向本方案（照 `7fd4dc4` 的订正写法） | 1 行 |

**明确不改**：`apps/web/src/lib/settings/AboutSection.svelte`、`apps/web/src/lib/buildInfo.ts`、`apps/web/vite.gitInfo.ts`（产品运行时代码零改动）；`apps/web/src/lib/i18n/catalogs/en/*.ts`（**en 目录值不动**，已核实无中文）；`apps/web/scripts/check-pwa-build.mjs`（变体脚本不调它）；`tools/diagram-budget.mjs` / `foreign-budget.mjs`（`web` job 门禁，读 `apps/web/build`，与变体无关）。

---

## 3. 关键实现细节（易错点）

### 3.1 `vite.config.ts` 的变体开关（4 处联动，少一处就打坏主产物）

在 `apps/web/vite.config.ts` 顶部（`BUILD_REVISION` 与 `resolveBuildIdentity` 附近）新增：

```ts
// 构建变体（SC-22/SC-23 降级态 e2e 锚专用）：VV_BUILD_VARIANT 非空时，把 kit outDir 与
// adapter-static 的 pages/assets 一起改到变体专属目录；未设时保持主产物路径不变。
const BUILD_VARIANT = (process.env.VV_BUILD_VARIANT ?? '').trim();
const kitOutDir = BUILD_VARIANT ? `.svelte-kit-variant-${BUILD_VARIANT}` : '.svelte-kit';
const adapterPagesDir = BUILD_VARIANT ? `build-variant-${BUILD_VARIANT}` : 'build';
```

然后 4 处引用（**每一处都必须跟着变**）：

1. `sveltekit({ outDir: kitOutDir, adapter: adapter({ pages: adapterPagesDir, assets: adapterPagesDir, fallback: 'index.html' }), paths: { base: kitBase }, compilerOptions: { runes: true } })`（设计期 `:701-713`；实现后为 `:716-726`，并加 `outDir: kitOutDir` 与绝对路径 adapter 目标）。
2. `VitePWA({ … outDir: `${kitOutDir}/output/client`, … })`（现 `:725` 硬编码 `.svelte-kit/output/client`）。
3. `serveIndexHtmlInPreview()` 的 `new URL('./build/index.html', …)`（现 `:355`）→ 用 `adapterPagesDir`（`'./' + adapterPagesDir + '/index.html'`；错误文案 `:358` 同步）。
4. （不需要改）`scripts/check-pwa-build.mjs` —— 变体脚本不调用它。

**⚠️ 易错点：**
- **不要用模板串嵌「美元符号+花括号」的字面量**去写不需要插值的路径；需要插值时才用模板串（见 §3.8 纪律②）。
- adapter-static 的 `rmSync(assets)`/`rmSync(pages)`（`index.js:73-74`）会在**每次构建开头**清目标目录——若变体没设 `pages/assets`，第一条命令就把 `apps/web/build`（主静态产物）删掉。
- kit 的 `write_tsconfig`（`write_tsconfig/index.js:34`）会把 `apps/web/node_modules/$app/tsconfig.json` 的 `rootDirs` 指到变体 `types` 目录 → 这是共享文件的副作用；**下一条 `pnpm --filter web typecheck`（其脚本先跑 `svelte-kit sync`，`package.json:11`）会写回默认值，自愈**；CI 上 typecheck 在独立 runner（`web` job），不受影响。
- **构建顺序**：主构建先、变体构建后（因为 `genSwCleanup` 等会重写共享 `static/`；主产物是主构建当时的快照拷贝，之后变体改写不影响它）。

### 3.2 npm 脚本（命令要逐字对）

`apps/web/package.json`（`build:e2e` 在 `:9`）：

```
"build:e2e:variant:no-commit": "node ../../tools/gen-icons.mjs && env VV_BUILD_VARIANT=no-commit VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/ VV_BUILD_COMMIT= VV_BUILD_TAG= vite build",
"build:e2e:variant:no-tag": "node ../../tools/gen-icons.mjs && env VV_BUILD_VARIANT=no-tag VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/ VV_BUILD_COMMIT=abc1234 VV_BUILD_TAG= vite build"
```

**⚠️ 易错点：**
- `env VAR= cmd` 把 `VAR` 设为**空串**（实测 `{"c":"","t":"","has":true}`）——**不能**写成「省略该 env」或 `env -u`：那会让 `resolveBuildIdentity` 走 `probe`（`:87`）拿到真 commit（`vite.gitInfo.ts:57-64` 有 `.git` 就探测）。
- **不调用** `node scripts/check-pwa-build.mjs`（它硬编码 `../build/`，`check-pwa-build.mjs:11`，跑它等于去校验主产物）。
- 两个脚本都带 `VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/` → 与主 e2e 构建同 env，唯一变量是身份；spec 里对应 `page.route('**/cdn.grammars.test/**', abort)`。
- 本地单跑：`pnpm --filter web build:e2e:variant:no-commit` 等；**不要**在任何 shell 里 `export VV_BUILD_VARIANT=…`——那样 `svelte-kit sync`/`typecheck` 也会跟着变（见 §4 风险）。

### 3.3 端口与伺服：**临时端口（`listen(0)`）**，不占 4173

- 每个变体一个 node:http 静态伺服（两个 server，`beforeAll` 起、`afterAll` 关）：
  - `server.listen(0, '127.0.0.1')` → `(server.address() as AddressInfo).port` → `base = 'http://127.0.0.1:' + port`（照 `b-sw-runtime-cache.spec.ts:244-248`）。
  - **不写死端口号**：临时端口天然避开 4173（主套件 preview）、本地 3 worker 并行、以及并行任务的抢口；无需维护端口占位表。
- 伺服根目录：`fileURLToPath(new URL('../build-variant-no-commit', import.meta.url))` 与 `…-no-tag`（spec 在 `apps/web/e2e/` 下）。
- 路由：`pathname === '/'` → `/index.html`；其余按 MIME 表服务（照 `b-sw-runtime-cache.spec.ts:170-186`：`.html/.js/.mjs/.json/.webmanifest/.wasm/.css/.svg/.png/.ico/.woff/.woff2/.scm/.txt/.map`）；**未知路径回退 `index.html`**（adapter 配了 `fallback: 'index.html'`，SPA 客户端路由兜底）。
- 响应头 `cache-control: no-cache`（照 `b-sw-runtime-cache.spec.ts:238`）。

### 3.4 断言锚点选择（先正向防空 → 后负断言）

**SC-22（`build-variant-no-commit`：`VV_BUILD_COMMIT=''` + `VV_BUILD_TAG=''`）** — 期望：整块不渲染、关于节其余在：

| 序 | 断言 | 锚 |
| --- | --- | --- |
| 1（正向·防空） | `.vv-settings-label` hasText `项目信息` 可见 | `AboutSection.svelte:89` + zh `settings.about.projectLabel` = 「项目信息」（`zh-CN/settings.ts:442`） |
| 2（正向·防空） | `.vv-about-row` 计数 > 0（`await expect(page.locator('.vv-about-row').first()).toBeVisible()`） | 关于节已渲染（`AboutSection.svelte:90-128`） |
| 3（负） | `.vv-settings-label` hasText `构建信息` → `toHaveCount(0)` | `AboutSection.svelte:197-198` 外层门控 |
| 4（负） | `.vv-about-row`（`has: .vv-about-key` hasText `/^提交$/`）→ `toHaveCount(0)` | `:199-200`；**必须用 `.vv-about-key` 锚定正则**（行级 `hasText` 是子串语义，`b-settings-center.spec.ts:388-389` 注释） |
| 5（负） | `.vv-about-row`（`has: .vv-about-key` hasText `/^标签$/`）→ `toHaveCount(0)` | `:211-212` |
| 6（负） | `a[href*="github.com/bhxch/vviewer/commit/"]`、`a[href*="github.com/bhxch/vviewer/tree/"]`、`a[href*="github.com/bhxch/vviewer/releases/tag/"]` 均 `toHaveCount(0)` | 三外链只在这块里（`:203` `:215` `:221`） |

**SC-23（`build-variant-no-tag`：`VV_BUILD_COMMIT=abc1234` + `VV_BUILD_TAG=''`）** — 期望：只有「提交」行：

| 序 | 断言 | 锚 |
| --- | --- | --- |
| 1（正向） | `.vv-settings-label` hasText `构建信息` 可见 | `:197-198` |
| 2（正向·防空） | `.vv-settings-label` hasText `项目信息` 可见 | 同 SC-22 行 1 |
| 3（正向） | `commitRow`（`.vv-about-row` + `.vv-about-key` `/^提交$/`）的 `a`：`href` 逐字等值 `https://github.com/bhxch/vviewer/commit/abc1234`、文本 `abc1234` | `:203, :207`（与 SC-07 `:393-397` 同口径） |
| 4（负） | `.vv-about-row`（`.vv-about-key` `/^标签$/`）→ `toHaveCount(0)` | `:210` 内层门控 |
| 5（负） | `a[href*="github.com/bhxch/vviewer/releases/tag/"]` 与 `a[href*="github.com/bhxch/vviewer/tree/"]` 均 `toHaveCount(0)` | `:215, :221` |
| 6（负） | 文本 `（源码）` `toHaveCount(0)`（`page.getByText('（源码）', { exact: true })`） | `:225`（zh `sourceSuffix`） |

**⚠️ 锚点易错点：**
- 负断言前**先打正向**（防空断言）：若整页没挂载/关于组没切过去，纯负断言（count 0）会**假绿**；行 1-2 的 `项目信息` + `.vv-about-row` 计数 > 0 证明「关于节渲染了、只是构建块没有」。
- **别用 `waitAppMounted`**（`helpers.ts:20-26` 的 `page.goto('/')` 走 baseURL=4173 → 会打到主套件 preview 而不是变体 origin）。自己 `page.goto(base)` + `await expect(page.locator('.vv-tabbar')).toBeVisible()`。
- 开设置中心与切组直接复用 `openSettings(page)` / `gotoGroup(page, '关于')`（`e2e/settings-center.ts:23-27, 38-40`）——它们只用 locator，与 origin 无关；默认 locale 即 zh-CN（`i18n/core.ts:68`），`gotoGroup` 的组名定位在默认 locale 成立（**不切 en**）。
- **无固定 sleep**：全部走 Playwright `expect(...).toHaveCount()/toBeVisible()/toHaveAttribute()` 自动重试；`openSettings` 内部 `openMenu` 自带自校验重试（`e2e/tabbar-menu.ts:39-49`）。
- 每个用例前 `await page.route('**/cdn.grammars.test/**', r => r.abort())`（变体产物注入了该 CDN 基址，默认档会在建高亮 client 时真请求该域 → 仓纪律要求 abort，防外网抖动）。

### 3.5 spec 结构（`apps/web/e2e/b-about-build-info.spec.ts` 新建）

```
顶部：test.use({ serviceWorkers: 'block' });
常量：VARIANT_NO_COMMIT_DIR / VARIANT_NO_TAG_DIR（new URL('../build-variant-…', import.meta.url)）
     MIME 表（抄 b-sw-runtime-cache.spec.ts:170-186）
     startStatic(dir) → { base, close }（listen(0,'127.0.0.1')，照 b-sw-runtime-cache.spec.ts:203-260）
beforeAll：两个 dir 存在才起伺服（否则置 null）
afterAll ：关闭
test('SC-22 …')：test.skip(!srvNoCommit, '变体产物缺失：先跑 pnpm --filter web build:e2e:variant:no-commit')
                → route abort → goto → tabbar 可见 → openSettings → gotoGroup('关于') → 断言表 1..6
test('SC-23 …')：同形（用 srvNoTag / build:e2e:variant:no-tag）→ 断言表 1..6
```

### 3.6 CI 接线（`.github/workflows/ci.yml`）

- **e2e-prep**（在主构建 `:383-390` 之后、`check-e2e-surfaces --stage=producer` `:446-447` **之前**）：
  ```yaml
  - name: 构建变体产物（SC-22/SC-23 降级态 e2e 锚）
    run: |
      pnpm --filter web build:e2e:variant:no-commit
      pnpm --filter web build:e2e:variant:no-tag
  ```
- 上传（照 `:453-459` 形态，`include-hidden-files: true`、`retention-days: 1`、`if-no-files-found: error`）：
  `e2e-web-variant-no-commit` ← `apps/web/build-variant-no-commit`；`e2e-web-variant-no-tag` ← `apps/web/build-variant-no-tag`。
- **e2e job**（插在 `:576-577` 的 `e2e-web-static` 下载之后、`:598-599` 消费面自检之前）：
  ```yaml
  - uses: actions/download-artifact@v8
    with: { name: e2e-web-variant-no-commit, path: apps/web/build-variant-no-commit }
  - uses: actions/download-artifact@v8
    with: { name: e2e-web-variant-no-tag, path: apps/web/build-variant-no-tag }
  ```
- **`e2e-server` job 不动**（它不跑 consumer 自检，`ci.yml:705`）。
- **`web` job 不动**（它只跑 `:102` 的 `pnpm --filter web build`）。

### 3.7 编号与文档（逐条照抄即可）

- **SC-22 / SC-23 当前零占用**（grep 全仓 spec：0 命中）；标题须以 id 开头（`e2e-scenario-id-guard.mjs:40` 的抽取规则）。
- `docs/e2e/settings-center.md` §2 场景清单加两行（列头 = 编号 / 前置 / 步骤 / 期望）：
  - **SC-22** | 构建变体产物 `build-variant-no-commit`（`VV_BUILD_COMMIT=` + `VV_BUILD_TAG=` 双显式空串；spec 内自起静态伺服、临时端口） | 开设置中心 → 关于组 | ① 正向防空：`项目信息` label 可见、`.vv-about-row` 计数 > 0（关于节已渲染）；② `构建信息` label 计数 0；③ 提交行/标签行 0；④ 无 `/commit/`、`/tree/`、`/releases/tag/` 外链
  - **SC-23** | 构建变体产物 `build-variant-no-tag`（`VV_BUILD_COMMIT=abc1234` + `VV_BUILD_TAG=` 显式空串） | 开设置中心 → 关于组 | ① 正向：`构建信息` label 可见、`项目信息` label 可见、提交行链接 `href=https://github.com/bhxch/vviewer/commit/abc1234` 且文本 `abc1234`；② 负：标签行 0、无 `/releases/tag/` 与 `/tree/` 外链、无「（源码）」文本
- §2.1 恒真性自查逐断言行（**什么产品改动会让它变红**）：
  - SC-22 `项目信息` label 可见 / `.vv-about-row` > 0 → 关于节整体不渲染（组件删/路由改/页面加载失败）→ 红（**防空**：防「整页空白时负断言假绿」）
  - SC-22 `构建信息` label 计数 0 / 提交行·标签行 0 / 三外链 0 → ① `AboutSection.svelte:197` 外层 `{#if buildCommitValue !== null}` 门控被去掉；② `buildInfo.ts:23` 的 `!== ''` 判空被去掉（空串当有效 commit）；③ 变体构建的显式空串注入失效（如 env 被 unset → git probe 拿到真 commit）→ 红
  - SC-23 `构建信息` label 可见 → 外层门控被改成 `buildCommitValue !== null && buildTagValue !== null`（tag 缺席时整块消失）→ 红
  - SC-23 提交行 href/文本逐字等值 → commit 注入值丢失，或 href 模板被改（`AboutSection.svelte:203`）→ 红
  - SC-23 标签行 0 / 无 `/releases/tag/` 与 `/tree/` / 无「（源码）」文本 → `AboutSection.svelte:210` 内层 `{#if buildTagValue !== null}` 门控被去掉（null tag 也渲染行）；或 `buildInfo.ts:32` 的 `!== ''` 判空被去掉 → 红
  - SC-23 `项目信息` label 可见 → 关于节不渲染 → 红（防空）
- §4.1 环境：套件行加 `` `apps/web/e2e/b-about-build-info.spec.ts`（SC-22/23，spec 内自起静态伺服、临时端口 origin） ``；用例规模 `24 个场景（… + SC-24/26 两条）` → `26 个场景（… + SC-22/23、SC-24/26 四条）× 2 project = 52 个 test`。
- §4.2 夹具：加一行「构建变体产物（SC-22/23）：`VV_BUILD_VARIANT=no-commit|no-tag` + 显式空串注入 `VV_BUILD_COMMIT=` / `VV_BUILD_TAG=` → `apps/web/build-variant-<name>/`（独立目录，不污染主产物）」「用于 SC-22 / SC-23」。
- `docs/e2e/README.md:62`：`SC-01~09、SC-10~19、SC-20~21、SC-22~23、SC-24、SC-26（26 编号，含 SC-06/2）`。
- `docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md:314`：已指向本方案；实现后把「待实现」改为「已实现」。

### 3.8 三条硬纪律（实现时逐条遵守）

1. **JSDoc 块注释内不出现 spec 文件通配序列**（含 `*/` 会提前闭合块注释 → 整文件语法崩）：注释里若要提「spec 文件通配」就写文字（如「spec 文件通配」），不写驼峰/星号通配写法。
2. **模板串里的字面量「美元符号+花括号」序列需转义**：spec/配置里若在模板串中写死 `$` + `{` 字面量（如日志文案），须写成 `\${`；本方案只在需要插值处用模板串。
3. **en 目录值不得改动**：本方案不动任何 catalog 值；已核实 en 侧 `settings.about.build*` 值为英文（`en/settings.ts:517-523`：`Build info` / `Commit` / `Tag` / `Commit {hash}` / `Release {tag}` / `(source)` / `(source) {tag}`）→ **无「en 值是中文」需上报**。

---

## 4. 风险与回退

| 风险 | 触发条件 | 预防 / 缓解 |
| --- | --- | --- |
| **R1 变体构建打坏主产物** | `vite.config.ts` 4 处联动漏改任一处（kit outDir / adapter pages+assets / VitePWA outDir / preview index） | 单一 `VV_BUILD_VARIANT` 派生两个变量、4 处都引用；**验证**：变体构建前后比对 `apps/web/build/index.html` 与 `.svelte-kit/output/client` 的 mtime/内容未变（见 §5）；CI 上 producer 消费面自检（`ci.yml:446-447`）也会兜 |
| **R2 共享 `$app/tsconfig.json` 被指向变体 types** | 变体构建的 `sync.all` 调 `write_tsconfig`（`write_tsconfig/index.js:34`） | 下一条 `pnpm --filter web typecheck` 先 `svelte-kit sync`（`package.json:11`）写回默认；CI 上 typecheck 在独立 `web` job（不同 runner）。**注意**：任何 shell 里别 `export VV_BUILD_VARIANT`（否则 sync/typecheck 也跑在变体 outDir 上） |
| **R3 共享 `static/` 被变体改写** | `genSwCleanup` 写 `static/vv-sw-cleanup.js`（含分钟级 `BUILD_REVISION`，`vite.config.ts:39,290`）、`copyTsQueries`、`copyLibarchiveAssets`、`gen-icons` | **顺序**：主构建先跑、变体构建后跑（CI 里：主构建 `:383-390` → 变体构建步）；主产物里这些文件是主构建时的拷贝，之后改写无关 |
| **R4 CI 产物与时长增加** | +2 次 `vite build`（e2e-prep）+2 个 artifact（每次下发给 4 个 shard） | 变体产物 ≈ 主静态产物（CI 上只 11 语 wasm，主体是 `_app`）。可选精简：只上传 `index.html` + `_app/immutable` + `manifest.webmanifest` + `icons/`（本 spec 不打开任何文件 → 不读 grammars）；**首选**仍整目录上传（与主产物同形、少一处手工清单） |
| **R5 flaky** | 静态伺服/页面挂载/SW 竞争 | 全部用 `expect` 自动重试（`toHaveCount` / `toBeVisible` / `toHaveAttribute`），**不写固定 sleep**；`serviceWorkers: 'block'`；`listen(0)` 无端口冲突；每个用例独立 `page.route` abort CDN |
| **R6 本地未构建变体 → 测试 skip 掩盖覆盖** | `existsSync(dir)` 为假 | `test.skip` 消息里写死构建命令；**CI 上不缺**（CONSUMER_SURFACES 两条 + 分片 consumer 自检在 `:598-599`，缺件即红） |
| **R7 编号撞名** | 新 id 与他人复用 | 已 grep 核实 SC-22/SC-23 零占用；guard `node tools/e2e-scenario-id-guard.mjs check` 复核 |
| **R8 误改 en 目录** | 有人顺手改 `en/settings.ts` | §3.8③：本方案不改任何 catalog |

**回退**：单次 revert（删 spec、撤 `vite.config.ts` 的 `BUILD_VARIANT` 支路、删两个 npm 脚本、删 CI 两步、删 CONSUMER_SURFACES 两条及锁定数组两条、删 `.gitignore` 两行、撤文档行）。**零产品运行时代码改动**（只改了构建配置的路径分流，默认分支逐字不变）→ 回退风险近零。

---

## 5. 验证方式（跑什么命令 · 判据是什么）

### 5.1 本阶段（设计期）静态自检 —— 已完成 / 已跑

| 命令 | 判据 |
| --- | --- |
| `pnpm typecheck`（根：`tsc -b` + `pnpm --filter web typecheck` + `check-tools-typecheck`） | 0 errors（已跑：svelte-check `1291 FILES 0 ERRORS 0 WARNINGS`；tools 基线外零新增） |
| `pnpm lint`（eslint .） | 0 error（已跑） |
| `node tools/e2e-scenario-id-guard.mjs check` | exit 0（SC-22/SC-23 无重复） |

### 5.2 实现阶段（**不要在本阶段跑 playwright**——与并行任务抢 4173）

| 命令 | 判据 |
| --- | --- |
| `pnpm --filter web build:e2e:variant:no-commit`；`…:no-tag` | exit 0；`apps/web/build-variant-no-commit/index.html`、`apps/web/build-variant-no-tag/index.html` 存在；`.svelte-kit-variant-*/output/client/sw.js` 在**变体**目录（不是 `.svelte-kit/output/client`） |
| 构建前后对比主产物 | `stat -c %Y apps/web/build/index.html` 与 `.svelte-kit/output/client` 的 mtime 不变（**R1 直接判据**）；`apps/web/build/sw.js` 不被改 |
| `node tools/check-e2e-surfaces.mjs --stage=producer`（在变体构建之后） | exit 0（含新增两条 `build-variant-*/index.html`） |
| `pnpm vitest run tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts` | 通过（锁定数组已同步） |
| `pnpm --filter web exec playwright test e2e/b-about-build-info.spec.ts`（需主 e2e 产物 + 两个变体产物先建好；4173 空闲时） | **4 passed**（2 用例 × chromium+mobile 两 project）；SC-22 / SC-23 各 2 |
| 翻红探针（可选、一次性） | ① 把 `no-commit` 变体脚本的 `VV_BUILD_COMMIT=` 改成 `abc1234` → SC-22 应**红**（`构建信息` label 出现）；② 把 `no-tag` 的 `VV_BUILD_TAG=` 改成 `v9.9.9-e2e` → SC-23 应**红**（标签行出现）——证断言真咬住门控 |
| `pnpm --filter web exec playwright test --list`（或 CI e2e-list-guard） | 新增 1 个 spec 文件 / 4 个 test，基线自动对齐（`tools/e2e-list-guard.mjs` 在 prep 现场采基线） |
| `pnpm typecheck` + `pnpm lint`（实现后） | 仍 0 error（`$app/tsconfig.json` 已自愈） |
| CI 实跑 | e2e-prep 变体构建步绿；两 artifact 上/下成功；e2e 4 分片绿；consumer 面自检绿 |

---

## 6. 任务清单（实现阶段逐条执行）

- [x] T1 `apps/web/vite.config.ts`：加 `BUILD_VARIANT` / `kitOutDir` / `adapterPagesDir` 三常量 + 白名单 + 绝对路径 adapter 目标；改 4 处引用（`sveltekit({outDir, adapter({pages,assets,fallback})})`、VitePWA `outDir`、`serveIndexHtmlInPreview` index 路径）；确认未设 env 时逐字等价今日（主构建实测通过）。
- [x] T2 `apps/web/package.json`：加 `build:e2e:variant:no-commit` / `build:e2e:variant:no-tag` + `build:e2e:variants` 汇总脚本。
- [x] T3 `.gitignore` + `eslint.config.js` `globalIgnores`：加变体目录忽略（ESLint 不读 .gitignore；评审 #1）。
- [x] T4 新建 `apps/web/e2e/b-about-build-info.spec.ts`（§3.4 断言表 / §3.5 结构；`test.skip` 带 `!process.env.CI`、导航请求才 fallback）。
- [x] T5 `.github/workflows/ci.yml`：**变体构建步在主构建之前** + 主构建后注入值核验 + 两上传；e2e job 两下载（评审 #2）。
- [x] T6 `tools/check-e2e-surfaces.mjs` 增两条 `CONSUMER_SURFACES`；同步 `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts:124-143` 锁定数组。
- [x] T7 `docs/e2e/settings-center.md`：第 5/38 行 + §2 两行 + §2.1 恒真性行（含本地 skip 暴露）+ §4.1 + §4.2 + §4.3 第 8 条。
- [x] T8 `docs/e2e/README.md:62` 索引行 + `:120` 快照注记；gap-fill `:314` 已指向本方案（实现后更新状态）。
- [x] T9 验证：§8.4 全部静态/构建/单测/门禁项跑绿；翻红探针为编译产物级（未跑 playwright，遵守任务约束）；真机 4 passed 待 CI。


---

## 7. 与初始 brief 的偏差登记（供裁决复核）

| # | brief 原述 | 本方案 | 理由 |
| --- | --- | --- | --- |
| D1 | 「用显式空串注入 `VV_BUILD_COMMIT=` / `VV_BUILD_TAG=`」 | SC-22 两个都空（同 brief）；**SC-23 为 `VV_BUILD_COMMIT=abc1234` + `VV_BUILD_TAG=`**（仅 tag 空） | SC-23 的语义是「commit 在场但 tag 不可得」（`SettingsCenter` 关于节的 `:197` / `:210` 两重门控，§0.3）；commit 若也空就退化成 SC-22 |
| D2 | 「另端口」 | 用**临时端口**（`listen(0,'127.0.0.1')`，照 `b-sw-runtime-cache.spec.ts:244` 先例）而非写死端口号 | 天然避开 4173 主套件 preview 与并行 worker / 并行任务；无需占位表 |
| D3 | 「增加一个「构建变体」脚本，产出独立产物（独立目录）」 | 需同时在 `vite.config.ts` 加 env 开关（`VV_BUILD_VARIANT`）——因为 kit 的 outDir 与 adapter-static 的 pages/assets 都在同一份 config 里，且 adapter-static 每次构建开头 `rmSync` 目标目录（`index.js:73-74`） | 不改 config 就会打坏主产物（`apps/web/build`、`.svelte-kit/output`） |
| D4 | 「非注入构建（裸 build）」（gap-fill 计划 §2.1 原话） | 不用裸 build（违 H11 铁律且走 git 探测拿真 commit，`vite.gitInfo.ts:57-64`）→ 显式空串注入 | 见 §0.1 / §1.2 B3 |
| D5 | en 目录值 | **未改任何目录值**；已核实 en 侧构建块值为英文（`en/settings.ts:517-523`）→ 无「en 值是中文」需上报 | §3.8 ③ |

---

**参照**：`tools/e2e-scenario-id-guard.mjs:31-32`、`tools/check-e2e-surfaces.mjs:31-82`、`apps/web/playwright.config.ts:18,36-49`、`apps/web/e2e/settings-center.ts:20-40`、`apps/web/e2e/b-sw-runtime-cache.spec.ts:170-186,203-260`、`apps/web/e2e/b-grammar-spa-fallback.spec.ts:41,191-192`、`apps/web/e2e/b-settings-center.spec.ts:387-412,585`、`apps/web/vite.config.ts:39,46-50,363-385,716-741,1029-1031`（设计期锚 348-370/701-713/725/1013-1015 → 实现后顺移）、`apps/web/vite.gitInfo.ts:57-64,79-90`、`apps/web/src/lib/buildInfo.ts:17-36`、`apps/web/src/lib/settings/AboutSection.svelte:36-37,89,116-123,197-228`、`.github/workflows/ci.yml（设计期 383-390,446-447,453-459,478-485,570-599；实现后按 step/artifact 名检索）`。

---

## 8. 实现落地记录与评审修订（2026-12-20）

> 本节是实现期（按评审意见逐条修正后）的落地记录。**与 §3/§4/§5 原始设计冲突处，以本节为准**。

### 8.1 落点文件（实现后）

| 文件 | 实现内容 |
| --- | --- |
| `apps/web/vite.config.ts` | `:46-54` `VV_BUILD_VARIANT`（白名单 `[a-z0-9-]+`，非法值配置期抛错）→ `kitOutDir` / `adapterPagesDir` / `adapterPagesAbs`；`:363-385` `serveIndexHtmlInPreview` 走 `adapterPagesDir`；`:716-726` `sveltekit({ outDir, adapter({ pages: adapterPagesAbs, assets: adapterPagesAbs, fallback }) })`；`:741` VitePWA `outDir: `${kitOutDir}/output/client``。未设 env 时三处取值与主产物路径逐字等价（主构建实测通过）。 |
| `apps/web/package.json` | `:10-12` 新增 `build:e2e:variant:no-commit` / `build:e2e:variant:no-tag` / `build:e2e:variants`（后者顺序跑两个变体；两变体不可并行——同写 `static/queries`、`static/vv-sw-cleanup.js`）。 |
| `apps/web/e2e/b-about-build-info.spec.ts`（新建） | `:43` `test.use({ serviceWorkers: 'block' })`；`:73-126` `startStatic`（`listen(0,'127.0.0.1')`，只对 `Accept` 含 `text/html` 的导航请求回退 `index.html`，其余未知路径 404）；`:153` SC-22、`:179` SC-23。 |
| `.github/workflows/ci.yml` | e2e-prep：`构建变体产物（SC-22/SC-23 降级态 e2e 锚）` 步在**主构建之前**、`构建产物注入值核验（主产物 / 两变体）` 步在主构建之后；上传 `e2e-web-variant-no-commit` / `e2e-web-variant-no-tag`；e2e job 在消费面自检之前下载两份。 |
| `tools/check-e2e-surfaces.mjs` + `tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts` | `CONSUMER_SURFACES` 增 `apps/web/build-variant-no-commit/index.html`、`apps/web/build-variant-no-tag/index.html` 两条 + 锁定数组同步（10 → 12 条）。 |
| `.gitignore` / `eslint.config.js` | 两条变体目录忽略（git + ESLint `globalIgnores`——ESLint 不读 .gitignore，缺此项本地 `pnpm lint` 必扫进产物数组 JS 大量报错）。 |
| `docs/e2e/settings-center.md` | 第 5 行脚本行补新 spec；第 38 行公共环境补 SC-22/23 例外；§2 SC-22/23 场景行；§2.1 恒真性自查行（含本地 skip 暴露方式）；§4.1 套件/用例规模 24→26、48→52、定向门禁命令行；§4.2 夹具行；§4.3 第 8 条。 |
| `docs/e2e/README.md` | `:62` 编号列 `SC-01~09、SC-10~19、SC-20~21、SC-22~23、SC-24、SC-26（26 编号，含 SC-06/2）`；`:120` files 计数 110 注明「2026-11-21 当时快照，非承诺值」。 |
| `docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md` | `:314` 遗留条目「待实现」→「已出方案并落地」。 |
| `.temp/e2e-gate/run.mjs`（本机工具，不入库） | web 套件新增 `beforeBuild: pnpm --filter web build:e2e:variants`，主构建其后（与 CI 同序）——本地全量门禁不再漏建变体。 |

### 8.2 评审意见落实对照（「必须修正的问题」逐条）

1. **ESLint 忽略变体目录**：`eslint.config.js` `globalIgnores` 加 `**/build-variant-*/**` 与 `**/.svelte-kit-variant-*/**`。实测两变体产物在位时 `pnpm lint` exit 0。
2. **CI 顺序 + 完整性守卫**：变体构建步挪到主构建**之前**（主构建的 kit `rmSync(output)` + adapter `rmSync(build)` 清掉任何泄漏并写回共享 `static/vv-sw-cleanup.js` 与 `$app/tsconfig.json`）；主构建后加「构建产物注入值核验」步（主产物 / `.svelte-kit/output/client` 含 `v9.9.9-e2e`+`abc1234`；no-commit 两者皆无；no-tag 有 `abc1234` 无 `v9.9.9-e2e`）。变体自身产物不被主构建触碰。
3. **本地 skip 恒绿面**：spec 改为 `test.skip(!existsSync(dir) && !process.env.CI, …)`（CI 缺件硬失败，双保险）；新增 `build:e2e:variants` 汇总脚本；`.temp/e2e-gate/run.mjs` web 套件接入变体构建；`docs/e2e/settings-center.md` §2.1 末行登记本地 skip 的暴露方式。
4. **验证方式补齐**：见 §8.3 表——workflow schema、lint（变体在库时）、`$app/tsconfig.json` rootDirs 回读、产物嵌入值 grep、以及**产品侧门控翻转红探针**（编译产物级，见 §8.4）。
5. **域文档矛盾/缺漏**：第 5 行补新 spec；第 38 行补「SC-22/23 例外：自起静态伺服、不占 4173」；§4.1 定向门禁带新 spec 路径。
6. **过期锚订正**：`b-grammar-spa-fallback.spec.ts:37→:41`、`e2e-scenario-id-guard.mjs:31-32→:40`、`vite.config.ts:701-713→:716-726`（实现后行号）、`ci.yml:478-485→:478-486`（设计期行号）、`i18n/core.ts:16→:68`、gap-fill `:314` 已由 `3bb6746` 改写（T8 只剩 README）。

### 8.3 可选改进落地

- SC-22 正向防空除「项目信息 label + `.vv-about-row` 首行可见」外，另断 `仓库` / `许可` 两行可见（贴 brief 原话）。
- 静态伺服 fallback 收窄：只对 `Accept` 含 `text/html` 的导航请求回退 `index.html`，其余未知路径 404（与 server `serve_index` 的 SWR-DEF-01 同口径）。
- `VV_BUILD_VARIANT` 白名单 `[a-z0-9-]+`（非法值配置期抛错）+ 默认分支注释；adapter 目标用绝对路径（`fileURLToPath(new URL(...))`，消除 cwd 相对 split）。
- 脚本 env 重复（三处 `VV_GRAMMAR_CDN`/身份 env）：保持 plan 原逐字命令（JSON 无法加注释），在 docs/e2e/settings-center.md §4.2 与 spec 头注互指；未抽公共脚本（保持最小改动面）。
- CI 成本：本机全量（297 语）每份变体产物 296MB；CI 11 语档估算约 70MB/份，两份 artifact 上传 1 次、4 shard 各下载 1 次，叠加 e2e-prep 2 次全量 `vite build`；两变体不可并行（同写共享 `static/`）。

### 8.4 验证证据（本机，**未跑 playwright**——遵守任务约束，避免与并行任务抢 4173）

| 检查 | 结果 |
| --- | --- |
| `pnpm --filter web build:e2e:variants` | exit 0；`apps/web/build-variant-no-commit/index.html`、`apps/web/build-variant-no-tag/index.html`、`apps/web/.svelte-kit-variant-{no-commit,no-tag}/output/client/sw.js` 均在位 |
| 变体构建对主产物影响 | 主产物 `apps/web/build/index.html`、`sw.js`、`.svelte-kit/output/client/_app/version.json` sha256 构建前后一致；共享 `static/vv-sw-cleanup.js` 与 `$app/tsconfig.json` 被变体改写（预期副作用），主构建 `pnpm --filter web build:e2e` 后两者恢复主值（rootDirs=`../../.svelte-kit/types`） |
| 注入值反查（产物 `_app/immutable`） | 主产物 `.svelte-kit`/`build`：`abc1234`=1、`v9.9.9-e2e`=1；no-commit：皆 0；no-tag：`abc1234`=1、`v9.9.9-e2e`=0；编译产物 `buildCommit/buildTag`：no-commit 双 `return null`，no-tag `buildCommit → 'abc1234'`、`buildTag → null` |
| `$app/tsconfig.json` rootDirs 回读 | 变体构建后指向 `.svelte-kit-variant-no-tag/types`；`pnpm --filter web typecheck`（`svelte-kit sync` 前置）后回到 `.svelte-kit/types` |
| `pnpm typecheck` | exit 0（svelte-check 1291 FILES 0 ERRORS 0 WARNINGS；check-tools-typecheck 基线外零新增） |
| `pnpm lint`（两变体产物在位） | exit 0 |
| `node tools/check-workflow-schema/check-workflow-schema.mjs` | exit 0（9 个 workflow/action 全过） |
| `node tools/e2e-scenario-id-guard.mjs check` | exit 0（SC-22/23 零冲突） |
| `pnpm vitest run tools/check-e2e-surfaces/test/check-e2e-surfaces.test.ts apps/web/src/lib/buildInfo.test.ts apps/web/src/lib/settingsCenter.test.ts` | 3 files / 55 tests passed |
| `node tools/check-e2e-surfaces.mjs --stage=producer`（变体 + 主产物在位） | exit 0（17 项消费面齐备） |

**产品侧门控翻转红探针（编译产物级）**：临时把 `AboutSection.svelte:197` 外层 `{#if buildCommitValue !== null}` 与 `:210` 内层 `{#if buildTagValue !== null}` 都改成 `{#if true}`，重建两变体后读编译产物：
- 基线：外层 `if_block(ct,e=>{f!==null&&e(lt)})`、内层 `if_block(y,e=>{m!==null&&e(b)})`（f/m = `buildCommit()`/`buildTag()`）；
- 翻转后：两处均变为无条件 `if_block(ct,e=>{e(lt)})` / `if_block(y,e=>{e(b)})` → no-commit 变体里 `f===null` 仍渲染「构建信息」块与提交行（SC-22 的 ②③ 红），no-tag 变体里 `m===null` 仍渲染标签行与 `/releases/tag/`、`/tree/`、「（源码）」（SC-23 的 ③ 红）。
- 还原 `AboutSection.svelte` 后重建（`git diff` 干净），编译产物回到 `f!==null&&e(lt)` / `m!==null&&e(b)` 基线形态。
- 说明：按任务约束未运行 playwright，故未做浏览器端「4 passed / 翻红 4 failed」实跑；编译产物级证据证明两重门控编译进了被测产物且翻转即改变渲染分支。真机 4 passed 留待 CI 或 4173 空闲时补跑。
