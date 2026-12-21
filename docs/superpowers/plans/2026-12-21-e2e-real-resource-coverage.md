# e2e 真实资源验证与功能点覆盖补强 Implementation Plan (2026-12-21)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用「运行期按 URL 抓取真实资源、不提交二进制」的方式补齐 OpenVSX / 字体生效 / tree-sitter 冒烟 / 真实媒体与 URL 源 e2e，并把功能点覆盖矩阵补到 ≥95%、覆盖关键组合场景；同时修复真实资源暴露的产品缺陷。

**Architecture:** Node 侧 `request.newContext({ proxy })` 代理感知抓取真实资源并缓存，经 `page.route` 完整下发浏览器（浏览器保持离线确定性，SW block 的 spec 使用）；产品侧按既有导入/字体/高亮管线消费真实字节。覆盖度用 `docs/e2e/coverage-matrix.md` 逐 FP 登记、可复算。

**Tech Stack:** Playwright 1.66（chromium + mobile project）/ TypeScript strict / Vitest / pnpm，SvelteKit 3 web 产物。

**Spec:** `docs/superpowers/specs/2026-12-21-e2e-real-resource-coverage-design.md`

## Global Constraints

1. 真实资源一律运行期 URL 抓取，**不得把字体/vsix/源码/图片等二进制或大文件提交入库**。
2. 真实资源用例：网络不可达时 `test.skip(true, 原因)`；探测只判可达性，资源 404/布局漂移应红不得 skip。
3. 使用 `page.route` 的 spec 必须 `test.use({ serviceWorkers: 'block' })`；纯链路真网用例仅 chromium project（`testInfo.project.name !== 'chromium'` 时 skip）。
4. 场景编号全局唯一（`node tools/e2e-scenario-id-guard.mjs check`）；新增编号段见各 Task。
5. 既有 e2e 纪律：product code 改动后必须 `pnpm --filter web build:e2e`（禁裸 build）；e2e 门禁 `node .temp/e2e-gate/run.mjs --label X [--no-build] [--spec e2e/foo.spec.ts]` 串行执行，4173 端口/构建目录单例不得并行。
6. runes 强制（`AGENTS.md`）：新增 `.svelte`/`.svelte.ts` 一律 runes；本批不改 UI 文案（若必须改，先加载 `docs/design/frontend-conventions.md`）。
7. Angular commit，原子化，why 先于 what。
8. 既有 `b-fonts-preset-sources.spec.ts` 顶部 URL 常量镜像随 `fontPresets.ts` 修复同步；既有单测断言按新契约收紧。
9. 任何新 e2e 必须可证伪：正断言（面在场/非空）先于负断言。
10. `realResources.ts` 只放 helper（不带 `.spec.`）；spec 之间不得互相 import。

## Review Focus

1. **真实抓取细节**：redirect 跟随（OpenVSX vsix 302 → eclipsecontent）、gzip/br 解压后剔除 `content-encoding`/`content-length` 再 `fulfill`、CORS 头透传、缓存与 in-flight 去重、超时与代理环境变量解析（无代理=直连）。
2. **字体「生效」假阳性**：只断 `document.fonts` 列表或 `style#vv-font` 文本不够；必须 `document.fonts.load/check` + FontFace `status==='loaded'` + computed `fontFamily` + canvas 宽度差（真实字节 vs 回退字体宽度不同）。
3. **真实图标主题边界**：`fonts[].src` 对象/字符串混合、`format` 归属、坏路径拒绝、`fontId` 悬空剔除、NLS `%key%` 缺键/坏 JSON 回落——真实 seti（单字体、NLS label）与 file-icons（多字体 fontId）双面。
4. **确定性**：真实用例不得依赖上一条用例的浏览器状态/缓存；页面 route 必须在首次请求前注册；真实资源不可达时整例 skip 而非半红；双 project 不重复抓取。
5. **迁移回归**：`b-fonts-preset-sources` 常量、`vb-openvsx` OVX-05、`b-foreign-office*`/`b-user-feedback` 外网 CDN 失败用例改造后定向复跑无回归。

---

### Task 1: `realResources.ts` helper + 字体预设 URL 修复 + FNT-25 来源健康锚

**Files:**
- Create: `apps/web/e2e/realResources.ts`
- Create: `apps/web/e2e/b-real-fonts.spec.ts`（本 task 先落 FNT-25，Task 3 续 FNT-21..24/26）
- Modify: `apps/web/src/lib/fontPresets.ts`
- Modify: `apps/web/src/lib/fontPresets.test.ts`
- Modify: `apps/web/e2e/b-fonts-preset-sources.spec.ts`（URL 常量镜像，约 :104-110）

**Interfaces:**
- Produces（Task 2..8 消费）:
  ```ts
  export interface ProxyConfig { server: string; username?: string; password?: string }
  export interface RealResponse { url: string; status: number; headers: Record<string, string>; body: Buffer }
  export interface RealFetchOptions { timeoutMs?: number }
  export function readProxyFromEnv(env?: NodeJS.ProcessEnv): ProxyConfig | undefined
  export function clearRealCache(): void
  export async function fetchReal(url: string, opts?: RealFetchOptions): Promise<RealResponse>
  export async function realReachable(url: string, timeoutMs?: number): Promise<boolean>
  export async function routeReal(
    page: Page,
    match: string | RegExp | ((url: URL) => boolean),
    opts?: RealFetchOptions
  ): Promise<{ hits: string[] }>
  export async function routeRealPrefix(page: Page, prefix: string, opts?: RealFetchOptions): Promise<{ hits: string[] }>
  ```
  - `match` 为 string 时按 URL 前缀匹配；RegExp 匹配完整 URL；函数收 `URL`。
  - `fetchReal`：`request.newContext({ proxy: readProxyFromEnv(), maxRedirects: 20 })`（模块级单例上下文，进程结束自然销毁）；`get(url, { timeout: opts?.timeoutMs ?? 30_000 })`；模块级缓存 + in-flight 去重；网络异常抛含 URL 的 Error；HTTP 错误状态照常返回 `RealResponse`。
  - `routeReal`：命中请求 `fetchReal` 后 `route.fulfill({ status, headers: 过滤后的头, body })`；过滤掉 `content-encoding`/`content-length`/`transfer-encoding`/`connection`/`keep-alive`；保留其余（含 `content-type`、`access-control-allow-origin`）。上游 fetch 抛错时 `fulfill({ status: 502, contentType: 'text/plain', body: String(err) })`。`hits` 记每次请求 URL。
  - `realReachable`：`fetchReal` 成功且 `status > 0` 即 true（任何 HTTP 响应都算可达）；抛错 false。

- [ ] **Step 1: 写 FNT-25 失败测试**（`apps/web/e2e/b-real-fonts.spec.ts`，`test.use({ serviceWorkers: 'block' })`，chromium-only skip）
  - 探测：`if (!(await realReachable('https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/package.json'))) test.skip(true, '离线：真实字体源不可达')`；随后同一测试内对 `FONT_PRESETS` 全部 `sources` 调 `fetchReal(s.url)`（`timeoutMs: 20_000`），断言 `res.status === 200`、`content-type` 含 `font`（`.woff2` 源）或 `css`（`.css` 源），且 woff2 字节长度 > 1000。测试标题 `FNT-25: 字体预设 7 族 17 源真实可达与内容类型正确（真网，skipIf offline）`。
- [ ] **Step 2: 实施 helper 并运行 FNT-25，确认因 URL 404 而红**（`pnpm --filter web build:e2e` 不需要——仅 spec/helper 新增；`node .temp/e2e-gate/run.mjs --label t1 --no-build --spec e2e/b-real-fonts.spec.ts` 预期 4 个 single 源 404 红）。
- [ ] **Step 3: 修 `fontPresets.ts`**：`fontsourceSingle` 的 `file` 改为 `` `${pkg}@${ver}/files/${pkg.replace('@fontsource/', '')}-latin-400-normal.woff2` ``。
- [ ] **Step 4: 更新单测与镜像常量**：
  - `fontPresets.test.ts`：对 single 型断言 `s.url` 匹配 `^https://(cdn\.jsdelivr\.net/npm|unpkg\.com)/@fontsource/[^/]+@5\.\d+\.\d+/files/[^/]+-latin-400-normal\.woff2$`，删除原 `/@5\.\d+\.\d+|@1\.\d+\.\d+|\//` 的宽泛兜底；css 型保留原断言。
  - `b-fonts-preset-sources.spec.ts` 的 `JETBRAINS_JS_DELIVR_SINGLE`（约 :108）改为 `https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2`；rg 全文件确认无其他 `/5.3.0/` 形态残留。
- [ ] **Step 5: 运行**：`pnpm exec vitest run apps/web/src/lib/fontPresets.test.ts` 绿；重跑 FNT-25 绿；`node tools/e2e-scenario-id-guard.mjs check` 绿。
- [ ] **Step 6: Commit** `fix(fonts): 字体预设 single 型 URL 修正 @ 版本段并补真网来源健康锚`（include helper、spec、fontPresets、tests、常量镜像）。

### Task 2: 图标主题对象型 `fonts[].src` + NLS 标签解析（产品修复）

**Files:**
- Modify: `packages/vviewer-highlight/src/vscodeIcon.ts`（`sanitizeFonts` 约 :215-240）
- Modify: `packages/vviewer-highlight/test/vscodeIcon.test.ts`
- Modify: `apps/web/src/lib/vsixImport.ts`（`readVsixContributions` 约 :82-110）
- Modify: `apps/web/src/lib/vsixImport.test.ts`

**Interfaces:**
- `IconThemeFont` 形状不变 `{ id; src: string[]; format?; weight?; style? }`；`src` 归一化仍为相对路径字符串数组。
- `readVsixContributions(store, key)` 返回的 `label` 已是 NLS 解析后的显示名。

- [ ] **Step 1: 写失败单测**
  - `vscodeIcon.test.ts` 新增：`fonts:[{id:'fi', src:[{path:'./file-icons.woff2', format:'woff2'}]}]` + `iconDefinitions:{ _ts:{ fontCharacter:c(1), fontId:'fi' } }` + `fileExtensions:{ ts:'_ts' }` → `ok`，`t.fonts` 等于 `[{ id:'fi', src:['./file-icons.woff2'], format:'woff2' }]`，`t.fileExtensions.get('ts')` 保留 `fontId:'fi'`；混合 `src: ['./a.woff', {path:'./b.woff2', format:'woff2'}]` → 两路径均保留；对象 `{path:'/abs.woff'}`、`{path:'https://x/y.woff'}`、`{format:'woff2'}` 无 path → 剔除该 src（全坏则剔字体）。
  - `vsixImport.test.ts` 新增：vsix package.json `iconThemes:[{label:'%iconLabel%', path:'./icons/i.json'}]` + `extension/package.nls.json` `{"iconLabel":"Friendly Icons"}` → `imported[0].name === 'Friendly Icons'`；缺该 key → name 为 `%iconLabel%`；nls JSON 损坏 → 回落 `%iconLabel%`；无 `%...%` 的普通 label 不受影响。再补一条 vsix 图标主题 `fonts[].src` 为对象形态 → `imported[0].fonts[0]` 关联成功（bytes 存在）。
- [ ] **Step 2: 运行确认红**：`pnpm exec vitest run packages/vviewer-highlight/test/vscodeIcon.test.ts apps/web/src/lib/vsixImport.test.ts`（预期新用例红）。
- [ ] **Step 3: 实现**
  - `vscodeIcon.ts`：新增 `function srcPathOf(raw: unknown): string | undefined`（string 原样；非数组对象取 `.path` string）；`sanitizeFonts` 中把 `rawSrc` 归一为元素数组后 `map(srcPathOf)` 过滤 `typeof === 'string' && isRelativeFontSrc`；`format` 取 `f.format`（若合法）否则取首个对象 src 的 `.format`（`FONT_FORMAT_RE` 合法才用）。
  - `vsixImport.ts`：新增 `async function resolveNlsLabel(store: ZipReader, label: string): Promise<string>`：label 非 `/^%(.+)%$/` 原样返回；否则尝试读 `extension/package.nls.json`，`JSON.parse` 得对象后取 `obj[key]` 非空 string 替换，读不到/解析失败/缺键回落原 label；`readVsixContributions` 构造 entry 时 `await resolveNlsLabel(store, rawLabel)`。
- [ ] **Step 4: 运行单测绿**（同上命令）。
- [ ] **Step 5: 触发 web 构建**：`pnpm --filter web build:e2e`（产品代码变更）。
- [ ] **Step 6: Commit** `fix(icons): 支持 VSCode 字体源对象形态并解析 NLS 标签占位符`（include 4 文件）。

### Task 3: 真实字体生效 e2e（FNT-21..24、26）

**Files:**
- Modify: `apps/web/e2e/b-real-fonts.spec.ts`（续 Task 1 的 FNT-25）

**Interfaces:** 消费 Task 1 `fetchReal` / `routeRealPrefix` / `realReachable`；`b-real-fonts.spec.ts` 内自建小 helper（不可 import 其他 spec）：
- `measure(page, fontCss, text)`：页内 canvas `measureText`，返回 width；比较真实字体与**与失败回退相同锚点**的通用族宽度：`"Family", sans-serif` vs `sans-serif`（JetBrains Mono/Fira Code/LXGW）或 `"Family", serif` vs `serif`（Inter 比例字体），要求差值 > 0.5（若未加载，带名与裸通用族解析到同一字体 → 差为 0）。字体渲染后 `await document.fonts.ready`。
- `fontReady(page, family, text?)`：`page.evaluate(async ({family,text}) => { const faces = await document.fonts.load(\`16px "${family}"\`, text ?? 'AaBbYyZz0123'); return { families: faces.map(f=>f.family), statuses: faces.map(f=>f.status) } }, ...)` → **faces.length > 0 且全部 status === 'loaded'**（不单靠 `document.fonts.check`：无匹配 @font-face 时 check 可返回 true，不能作证据）。
- `injectDir/openFile` 内联（照 `b-markdown-html-docs-helpers.ts` 通道）。

**用例（描述以 `test.describe` 包裹，`test.use({ serviceWorkers: 'block' })`，首行 `testInfo.skip(testInfo.project.name !== 'chromium', '真实资源用例仅 chromium project')`；网络探测失败 skip）**：

- [ ] **Step 1: 编写 FNT-21..FNT-24、FNT-26（先红）**
  - 探测：`realReachable('https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/package.json')`。
  - **FNT-21 真实 URL 字体全链**：route prefix `https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/`；打开设置→字体；填「网络字体地址」`https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2`、名称 `RealMono`；提交；等 `.vv-settings-note` 含 `已添加字体「RealMono」`。断言 `fontReady('RealMono')`、canvas 宽度差；选代码字体族 `RealMono` → 应用；`style#vv-font` 含 `--vv-code-font: "RealMono",`；开一个代码文件后 `.vv-code-pre` computed `fontFamily` 首项为 `"RealMono"`（`getComputedStyle(el).fontFamily.startsWith('"RealMono"')`）且 canvas 以该 family 量 `const a = 1;` 与回退不等。`page.reload()` 后（无需重开文件）`fontReady('RealMono')` 仍 true。删除（dialog accept）后 `document.fonts` 无 RealMono face、canvas 宽度差回 0（`"RealMono", sans-serif` 与 `sans-serif` 等宽）、`style#vv-font` 回默认栈（apply 后）。
  - **FNT-22 真实预设 single 一键添加（Jsdelivr）**：route 两个真实 URL（JetBrains Mono + Inter）；点预设行 `JetBrains Mono` 的 `jsdelivr` 按钮 → note `已添加 JetBrains Mono`、face loaded；点 `Inter` 的 `jsdelivr` → 选代码字体族 `Inter`（网络项 label `Inter（网络）` 存在）→ apply → `fontReady('Inter')` + canvas 宽度差（`"Inter", serif` vs `serif`）+ computed `fontFamily` 首项 `"Inter"`。**此用例必须走真实 URL（不 mock 字节）**。
  - **FNT-23 真实 CSS 预设（LXGW WenKai）**：route prefix `https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/`；点 `LXGW WenKai` 预设 `jsdelivr` 按钮 → note `已添加在线字体`；等待管理行 `.vv-settings-font-status[data-load-state="ready"]`（对应行含 LXGW WenKai）；`document.fonts.load('16px "LXGW WenKai"', '汉字测试')` 得 loaded + `check` true；canvas 量拉丁串 `'The quick brown fox 0123456789'` 在 `'48px "LXGW WenKai", sans-serif'` 与 `'48px sans-serif'` 下宽度差 > 0.5（CJK 字形等宽，拉丁宽度差才可证负载）；选界面字体族 `LXGW WenKai` → apply → `body` computed `fontFamily` 首项 `"LXGW WenKai"`；reload 后 link 重建且 `fontReady('LXGW WenKai','汉字测试')` 为真。
  - **FNT-24 真实字节本地上传**：`fetchReal('https://cdn.jsdelivr.net/npm/@fontsource/fira-code@5.3.0/files/fira-code-latin-400-normal.woff2')`；`input[type=file]` `setInputFiles({ name:'RealUpload.woff2', mimeType:'font/woff2', buffer: res.body })`；note `已添加字体「RealUpload」`；`fontReady('RealUpload')` + canvas 宽度差 + reload 后仍 `fontReady`。
  - **FNT-26 真实字体 × 字号 16 × 行高 × 行映射**：用 `FNT-21` 方式添加真实字体并选代码槽；字号输入 16 回车 → 应用 → 打开 301 行文件 `.vv-code-line` 盒高 24px、computed fontFamily 首项 `"RealMono"`、`j` 滚动一格 24px、顶行 `data-line=1`。
- [ ] **Step 2: 构建并跑定向门禁**（Task 2 已 build）：`node .temp/e2e-gate/run.mjs --label t3 --no-build --spec e2e/b-real-fonts.spec.ts`。如果 FNT-22 红且错误是 404，检查 Task 1 修复是否已进构建。
- [ ] **Step 3: 失败修复**；全绿后 commit `test(e2e): 真实字体生效验证（FNT-21..26）`。

### Task 4: 真实 OpenVSX e2e（OVX-06..11）

**Files:**
- Create: `apps/web/e2e/b-real-openvsx.spec.ts`

**Interfaces:** 消费 `realReachable`、`routeRealPrefix`、`fetchReal`；`test.use({ serviceWorkers: 'block' })`；settings-center helpers 可直接 import（`./settings-center`）。

- [ ] **Step 1: 编写用例**
  - 公共前置：`testInfo.skip(project !== 'chromium')`；`if (!(await realReachable('https://open-vsx.org/api/zhuangtongfa/material-theme'))) test.skip(...)`；每个用例顶部 `await routeRealPrefix(page, 'https://open-vsx.org/')`（route 在 `page.goto` 前）。
  - **OVX-06 真实颜色主题安装并生效**：设置→外观→「从 Open VSX 安装颜色主题」填 `zhuangtongfa.material-theme` → 提交 → `.vv-settings-note` 匹配 `/已从 Open VSX 安装 5 个主题/`；列表行含 `One Dark Pro` 且版本 pill `v<live version>`（用 `fetchReal` 取真实 meta.version 断言）；`亮色界面主题` 选 `One Dark Pro（暗）` → apply → close；断言 `#vv-code-theme` textContent 含 `--ui-bg: #282c34;` 且 `getComputedStyle(document.body).backgroundColor === 'rgb(40, 44, 52)'`；无错误卡。
  - **OVX-07 真实图标主题（seti，对象型 src + NLS label）**：设置→外观→「从 Open VSX 安装图标主题」填 `vscode.vscode-theme-seti` → 提交 → note 含 `已从 Open VSX 安装 1 个主题`；图标主题下拉出现 option label `Seti (Visual Studio Code)（vsix）`（`%themeLabel%` 不得上屏）；选它 → apply → close；注入 `app.ts` 目录并等待树；断言 `treeRowByName('app.ts') .vv-file-icon` 文本为单字符（长度 1，非空），`document.fonts` 存在 `family` 以 `vv-iconfont-imported:` 开头且 `status==='loaded'` 的 face，`getComputedStyle(iconEl).fontFamily` 含 `vv-iconfont-imported:`；`page.reload()` 后图标仍渲染；删除该主题（设置列表删除钮 + dialog accept → apply）后图标区无 `.vv-file-icon` 或回 none。
  - **OVX-08 真实多字体图标主题（file-icons）**：同上安装 `file-icons.file-icons`（note 含 `/已从 Open VSX 安装 2 个主题/`）；选 `File Icons（vsix）` → apply；注入 `main.c` 目录；断言 `.vv-file-icon` 文本非空；`document.fonts` 中 `vv-iconfont-imported:` 前缀 face 数 ≥ 2（多字体），至少一个 loaded；`getComputedStyle(iconEl).fontFamily` 含 `vv-iconfont-imported:` 且末尾带 `-<index>` 或属于多字族之一（断言正则 `/vv-iconfont-imported:[^"]+(?:-\d+)?/`）。
  - **OVX-09 真实更新闭环（固定旧版 → 检查 → 更新）**：填 `zhuangtongfa.material-theme@3.20.6` 安装 → 行 pill `v3.20.6`；`检查更新主题 One Dark Pro` → 出现 `更新主题 One Dark Pro 到 3.20.7` 钮 → 点击 → note `已更新「One Dark Pro」到 v3.20.7`、pill `v3.20.7`；记录 `select` 引用 value 更新前后相等（关面板前读）。
  - **OVX-10 真实非主题扩展预检拒绝**：`page.on('request')` 统计 `/\.vsix$/` 请求；填 `esbenp.prettier-vscode` 提交 → note 含 `该扩展不含主题`；`.vsix` 请求数为 0；列表无新增。
  - **OVX-11 页面 URL 形态 + 真实 404**：① 填 `https://open-vsx.org/extension/zhuangtongfa/material-theme` 安装成功（note 安装 5 个主题）；② 另开设置填 `no-such-publisher.no-such-ext-xyz` 提交 → 错误注记含 `Open VSX 安装失败` 与 `404`（文案取 zh 目录 `errors.openvsx.httpDetail` 实际形态），无异常卡死、无新增主题行。
- [ ] **Step 2: 跑定向门禁** `--spec e2e/b-real-openvsx.spec.ts`（Task 2 的 build 已含图标修复；spec 变更无需重建 → `--no-build`）。若 OVX-07/08 因产品缺陷红，回 Task 2 补修并重建。
- [ ] **Step 3: 迁移 OVX-05（spec §4.2）**：在 `b-openvsx.spec.ts` 中把 OVX-05 的探测改为 `realReachable`、用 `routeRealPrefix(page, 'https://open-vsx.org/')` 下发真实字节，并加 `testInfo.project.name !== 'chromium'` skip（真网请求不双打）；保留原场景号与「已从 Open VSX 安装 \d+ 个主题 + One Dark 行可见」断言。定向复跑该 spec 确认原 OVX-01..04 mock 用例不受影响。
- [ ] **Step 4: commit** `test(e2e): 真实 Open VSX 插件安装/更新/预检 e2e（OVX-06..11）`（含 OVX-05 迁移）。

### Task 5: tree-sitter 冒烟 e2e（TSS-01..05）

**Files:**
- Create: `apps/web/e2e/b-real-tree-sitter.spec.ts`

**Interfaces:** 消费 `fetchReal` / `realReachable` / `routeRealPrefix`；源码 URL 常量表内联；`injectDir/openFile` 内联；`setGrammarCdnCustom` 从 `./settings-center` import。

**真实源码表（pinned tag/commit，全部已实测 200）**：
- rust: `https://raw.githubusercontent.com/rust-lang/rust/1.80.0/library/core/src/option.rs`
- typescript: `https://raw.githubusercontent.com/microsoft/TypeScript/v5.5.4/src/compiler/core.ts`
- javascript: `https://raw.githubusercontent.com/nodejs/node/v22.0.0/lib/fs.js`
- python: `https://raw.githubusercontent.com/python/cpython/v3.12.4/Lib/json/decoder.py`
- java: `https://raw.githubusercontent.com/openjdk/jdk/jdk-22%2B36/src/java.base/share/classes/java/util/List.java`
- go: `https://raw.githubusercontent.com/golang/go/go1.22.5/src/fmt/print.go`
- c: `https://raw.githubusercontent.com/torvalds/linux/v6.10/kernel/fork.c`
- cpp: `https://raw.githubusercontent.com/llvm/llvm-project/llvmorg-18.1.8/clang/lib/Parse/ParseExpr.cpp`
- bash: `https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/nvm.sh`
- html: `https://raw.githubusercontent.com/twbs/bootstrap/v5.3.3/site/content/docs/5.3/examples/carousel/index.html`（7908B，已实测 200）
- css: `https://raw.githubusercontent.com/twbs/bootstrap/v5.3.3/dist/css/bootstrap.css`
- json: `https://raw.githubusercontent.com/microsoft/vscode/1.85.0/package.json`
- yaml: `https://raw.githubusercontent.com/actions/checkout/v4/.github/workflows/test.yml`
- ocaml: `https://raw.githubusercontent.com/ocaml/ocaml/5.2.0/stdlib/list.ml`

- [ ] **Step 1: 编写用例**（chromium-only skip；探测 `realReachable('https://raw.githubusercontent.com/rust-lang/rust/1.80.0/library/core/src/option.rs')` 失败 skip；文件顶部统一 `test.use({ serviceWorkers: 'block' })`）。
  - **TSS-01 CI 11 语矩阵 A（rust/typescript/python/java/javascript；yaml 排除：BUG-37 CI 敏感 fixme 先例，勿在矩阵硬断）**：逐个 `injectDir` 注入真实文件（各自独立 dir 或一次注入多个文件）→ 开文件 → 等 `span[class^="ts-"]` 首个可见（30s）→ 状态栏 `高亮: tree-sitter`、无 `高亮: hljs 兜底`；`hljs-*` span 数 0；`.vv-code-pre` 行数/内容长度>0（第一行文本可见）；无错误卡。
  - **TSS-02 CI 11 语矩阵 B（bash/html/css/json/ocaml）**：同断言；html/css 等按真实盘面存在 grammar（CI 11 含）必跑。
  - **TSS-03 本地扩展语言矩阵（go/c/cpp，按 manifest 有无条目决定 skip）**：读取 `/grammars/manifest.json`（page.request）确认对应条目存在（本地有，CI 无 → skip 该语言），注入真实源码断言 tree-sitter + ts-* 且无 hljs。若 go 在 CI 无 grammar 则整例 skip（`test.skip` 在确认缺失后调用）。
  - **TSS-04 真实 CDN 语法包端到端（java 经 p3）**：`await routeRealPrefix(page, 'https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p3/grammars/')`；同源 manifest 用 `page.route` 拦截 `http://127.0.0.1:4173/grammars/manifest.json`（用谓词 `url.pathname === '/grammars/manifest.json' && url.port === '4173'`）并返回删去 `java` 的本地 manifest（通过 `page.request.get('/grammars/manifest.json')` 取）；打开 `/` → `setGrammarCdnCustom(page, 'https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p3/grammars/')`；注入真实 java 源码并打开；断言请求命中真实 p3 manifest 与 `java.wasm`（`page.on('request')` 或 route hits），状态栏 `高亮: tree-sitter`、ts-* > 0、hljs-* 0、无错误卡。
  - **TSS-05 运行时 wasm 与上游一致**：读仓库 `packages/vviewer-markdown/src/highlightDefault.ts` 的 `DEFAULT_RUNTIME_DIR` 与 `packages/vviewer-highlight/src/core-parse.ts` 的 `RUNTIME_WASM_FILE`（fs 读+正则，照 WTS-01），得到默认直链 URL；`fetchReal(url)` 断言 200 + wasm 魔数 `00 61 73 6d`；按 WTS-01 同法读 `pnpm-lock.yaml` importers 段 `packages/vviewer-highlight → web-tree-sitter → version` 得实装精确版本 `<ver>`（当前 0.27.3），`fetchReal('https://cdn.jsdelivr.net/npm/web-tree-sitter@<ver>/web-tree-sitter.wasm')` 取精确版本上游字节；再读 `apps/web/static/web-tree-sitter.wasm` 字节，`createHash('sha256')` 断言两者 sha256 相等（运行期真实资源与仓内 runtime 字节同一）。注：`apps/web/static/web-tree-sitter.wasm` 是 gitignore 生成物（build.mjs 从 node_modules 拷贝）；本机可能停留在旧 0.27.2 字节而 lockfile 已是 0.27.3——实现前先从 `node_modules/.pnpm/web-tree-sitter@*/node_modules/web-tree-sitter/web-tree-sitter.wasm` 刷新该生成物并重建（不提交），以暴露真实漂移而非环境陈旧假红；若刷新后 CDN @0.27 字节仍不等，记录为真实缺陷不得 skip。
- [ ] **Step 2: 跑定向门禁**（`--no-build --spec e2e/b-real-tree-sitter.spec.ts`）；若 TSS-04 或某语言暴露产品问题（如 html/css 语法未走 tree-sitter），记录并按 systematic-debugging 修产品代码 + 重建。
- [ ] **Step 3: commit** `test(e2e): 真实源码 tree-sitter 冒烟与真实 CDN 语法包端到端（TSS-01..05）`。

### Task 6: 真实媒体 / URL 源资源（RRL-01..04）

**Files:**
- Create: `apps/web/e2e/b-real-resources.spec.ts`

**真实资源（均已实测 200）**：
- PNG `https://raw.githubusercontent.com/github/explore/main/topics/rust/rust.png`（12746B）
- PDF `https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf`（13264B）
- DOCX `https://raw.githubusercontent.com/python-openxml/python-docx/master/tests/test_files/test.docx`（31773B）
- XLSX `https://raw.githubusercontent.com/pandas-dev/pandas/main/pandas/tests/io/data/excel/test1.xlsx`（12074B）
- PPTX `https://raw.githubusercontent.com/scanny/python-pptx/master/tests/test_files/test.pptx`（37859B）
- ZIP `https://raw.githubusercontent.com/bhxch/vviewer/main/samples/m4/sample.zip`（1393B，含嵌套链，已实测 200）

**Interfaces:** 消费 `realReachable` / `routeRealPrefix`；URL 打开 UI 流程读 `t-shell.spec.ts` SHELL-04 现成做法。

- [ ] **Step 1: 编写用例**（`test.use({ serviceWorkers: 'block' })`；chromium-only skip；探测 raw.githubusercontent.com 可达）
  - **RRL-01 真实图片 + PDF 经 URL 源打开**：route prefix `https://raw.githubusercontent.com/github/explore/main/topics/rust/rust.png` 与 `https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf`；按 SHELL-04 的「打开 URL」入口分别打开 → 图片 `.vv-image img` 可见且 `naturalWidth > 0`；PDF 渲染 canvas/容器可见（按 m4/b-media 选择器）、无 `.vv-error-card`。
  - **RRL-02 真实 Office + ZIP 经 URL 源打开**：Office 默认 foreign 桥需 CDN 资产（离线环境会挂起）；先在设置中心「打开方式」组把 `.docx` / `.xlsx` / `.pptx 默认渲染器` combobox 设为内建简化渲染器（`Word 文档（简化视图）` / `Excel 表格（简化视图）` / `PowerPoint（文本提纲）`，选项 label 见 `viewer.renderer.*`；b-user-feedback UFB-06 先例）并 apply，再 route 对应 URL、逐个经 URL 打开 DOCX/XLSX/PPTX/ZIP；分别断言 `.vv-docx` / `.vv-xlsx` / `.vv-pptx` 可见、ZIP `.vv-archive` 条目树可见；全部无 `.vv-error-card`、URL 源读取确实命中（route hits 含 URL）。
  - **RRL-03 真实 markdown 外链图片**：默认外链档为 manual（无需改设置）：route 该真实 PNG URL；注入 md `![r](https://raw.githubusercontent.com/github/explore/main/topics/rust/rust.png)` 并打开；初始 `.md-ext-media-load` 占位按钮「加载图片」在场且零真实请求；点击放行后 `.vv-markdown img[src="该URL"]` 可见且 `naturalWidth > 0`、占位 `.md-ext-media` 清零、无错误卡。
  - **RRL-04 真实文本经 URL 源打开**：route `https://raw.githubusercontent.com/torvalds/linux/v6.10/kernel/fork.c`（C 源码，octet-stream 内容）；打开 URL → 代码页可见、状态栏语言为 c、有 ts-* span（或 hljs 依据盘面但应 tree-sitter 本地有 c）、行内容首行含 `/*`/`#include`，无错误卡。
- [ ] **Step 2: 跑定向门禁并修**；commit `test(e2e): 真实图片/PDF/Office/文本经 URL 源与真实外链图 e2e（RRL-01..04）`。

### Task 7: 真实资源组合（COMBO-01 主题×字体×tree-sitter×字号）

**Files:**
- Create: `apps/web/e2e/b-real-combos.spec.ts`

- [ ] **Step 1: 编写 COMBO-01**（`serviceWorkers:'block'`、chromium-only、离线探测 skip）：
  - route `https://open-vsx.org/` 真实（helper）、`https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/` 真实（helper）。
  - 注入真实 Rust 源码（`option.rs`）并打开 → 等 ts-* > 0、`高亮: tree-sitter`。
  - 记录初始 `.vv-code-pre .ts-keyword` 首个 computed color 与 `body` background。
  - 安装真实 One Dark Pro 颜色主题并选槽应用（照 OVX-06）→ 断言 `#vv-code-theme` 含 `--ui-bg: #282c34;`，body computed background 变 `rgb(40, 44, 52)`，`.ts-keyword` computed color 与初始不同且等于主题映射的 keyword 变量解析值（从 `#vv-code-theme` 文本读 `--vv-ts-keyword:` 值并转 rgb 比对，或至少断言 computed color 变化且非空）。
  - 通过真实字体 URL 添加 `RealMono` 并选代码槽 → apply → `.vv-code-pre` computed `fontFamily` 首项 `"RealMono"`、canvas 宽度差、ts-* 仍 > 0、行内容未变。
  - 把代码字号改 18 并 apply → 行高 `max(16, round(18*1.5))=27px` 且 `.vv-code-line` 盒高 27、字体仍 RealMono、ts-* 仍完整、无错误卡。
- [ ] **Step 2: 跑定向门禁并修**；commit `test(e2e): 真实主题×字体×tree-sitter 组合生效锚（COMBO-01）`。

### Task 8: 缺口批 A — 编码矩阵 / autoRefresh·watch-error / worktree Git

**Files:**
- Modify: `apps/web/e2e/b-encoding-detect.spec.ts`（ENC-03..05）
- Modify: `apps/web/e2e/b-sse-size-backfill.spec.ts`（STR-AUTO-01、STR-WATCH-01；扩展 fake server 支持注入 `watch-error` 帧）
- Modify: `apps/web/e2e/b-git-panel.spec.ts`（GIT-13 worktree `.git` 文件）

- [ ] **Step 1: 写失败用例（先跑确认红，或直接实现后跑）**
  - **ENC-03 UTF-16BE BOM**：`new Uint8Array([0xfe,0xff,0x00,0x41,0x00,0x42])` → MetaPanel 编码 `utf-16be`、内容 `AB`。
  - **ENC-04 UTF-32BE BOM**：`[0x00,0x00,0xfe,0xff,0x00,0x00,0x00,0x41,0x00,0x00,0x00,0x42]` → `utf-32be`、`AB`。
  - **ENC-05 UTF-8 BOM + 中文 + 搜索**：`[0xef,0xbb,0xbf,...utf8('编码测试\n')]` → 编码 `utf-8`、正文 `编码测试`、首字符非 U+FEFF（`code point 首字 === '编'.codePointAt(0)`）、`/` 搜索 `编码` 计 1。三例均沿用 `openAndAssert`（双 project 可跑）。
  - **STR-AUTO-01 `autoRefresh=false` 运行期丢弃 SSE 且手动刷新仍有效**：复用 STR-CHANNEL-01 的 server/setup；开文件；设置中心「自动刷新」组 `.vv-settings-toggle input[type=checkbox]` 取消勾选并 apply（`settings.autorefresh.label` 文案可读）；`fake.notifyChanged([路径])` 后等短窗口 → 断言无刷新读/无重渲染/无增长提示（日志 mark 后无 `/api/file` 业务读）；再触发菜单「刷新当前文件」→ 有读且完成。恢复 autoRefresh=true → 再 notify → 刷新生效。
  - **STR-WATCH-01 watch-error 正向提示与重连复位**：扩展 fake server：`/api/events` 支持 `emitWatchError()` 写一帧 `data: {"type":"watch-error"}\n\n`（`packages/vviewer-core/src/tree/remote.ts:252-264` 的 onmessage JSON 帧；收到即 close 不自动重连并置 `watchHealth.degraded=true`）；连接 + 开文件后触发 → 状态栏出现 zh `viewer.statusbar.watchDegraded` = `自动刷新不可用`（`ViewerPane.svelte:60-66`）；再经同一入口重新连接（`menuConnectServer` 同服务器/或 `page.reload()` 走会话恢复重连 → `wireStoreWatch` 创建期复位 degraded=false）→ 状态栏提示消失。按实际恢复路径实现并注释。
  - **GIT-13 真实 worktree `.git` 文件形态（保守规则负例 + 对照）**：在 `buildGitFixture` 夹具中追加 `git worktree add ../wt -b wt-branch`（写在 server root 下、与 repo1 同级；git 写出的 `.git` 文件 gitdir 指向主仓 `.git/worktrees/wt`，在 `wt/` 子树外 → `gitProbe` 前缀模型保守判不可用；语义单测已由 `gitProbe.test.ts` 覆盖）。打开 `wt/a.txt` → Git 段不出现（Git 切换钮无）、无错误卡、文件正常渲染；对照打开 `repo1/a.txt` → Git 段出现、信息卡可见。
- [ ] **Step 2: 定向门禁** `--no-build --spec e2e/b-encoding-detect.spec.ts --spec e2e/b-sse-size-backfill.spec.ts --spec e2e/b-git-panel.spec.ts`（注意 gate 一次只跑一个套件/多 spec 同属 web 套件可一起传多个 `--spec`；实际 gate 支持多个 spec 同套件）。若发现产品缺陷按 systematic-debugging 修复并 rebuild。
- [ ] **Step 3: commit** `test(e2e): 编码矩阵、autoRefresh/watch-error 运行期与 worktree Git 缺口（ENC-03..05/STR-AUTO-01/STR-WATCH-01/GIT-13）`。

### Task 9: 缺口批 B — zen×浮层 / PWA 契约 / a11y 补面 / 设置存储图标主题

**Files:**
- Modify: `apps/web/e2e/b-layout-zen-deep.spec.ts`（LZ-30）
- Modify: `apps/web/e2e/fix-pwa.spec.ts`（PWA-10、PWA-11）
- Modify: `apps/web/e2e/b-a11y-axe.spec.ts`（A11Y-15）
- Modify: `apps/web/e2e/b-settings-center-deep.spec.ts`（SC-29 存储「导入图标主题」分类清除 + 引用回落）

- [ ] **Step 1: 编写用例**
  - **LZ-30 zen × 全局搜索/文件内搜索/灯箱/导出浮层 Esc 顺序**：`waitApp` 后进 zen（Ctrl+Alt+Z）；开全局搜索（Ctrl+Shift+F）→ Esc 只关 `.vv-gsearch`、zen 仍 `.vv-shell.zen`；开文件内搜索（开文件后 `/`，面板 `.vv-search-panel`）→ Esc 只关搜索面板；开 markdown 灯箱（注入含图 md 点击图片）→ Esc 只关灯箱；退出 zen 后界面恢复。若某浮层不在 `OVERLAY_SELECTOR` 导致一次 Esc 退 zen，即产品缺陷 → 修 AppShell 列表 + 单测。
  - **PWA-10 运行期 manifest/theme-color/图标契约**：`page.goto('/')` 后读 `link[rel=manifest]` href → `page.request.get(href)` JSON 断言 `display==='standalone'`、`start_url`/`scope` 非空、`icons` 至少 4 项（含 `purpose` 含 `maskable` 条目）；逐个 `page.request.get(icon.src)` 200 + PNG 魔数 `89 50 4e 47`；`meta[name=theme-color]` 数量 ≥2/-media 形态按 `apps/web/app.html` 实查。
  - **PWA-11 离线深链与 `/api/*` 不入缓存**：等 SW active+controller（复用 `fix-pwa.spec.ts` 内 helper）；`context.setOffline(true)`；`page.goto('/deep/link/path?x=1')` → 仍渲染应用壳（`.vv-tabbar` 可见、非 chrome-error）；遍历 `caches.keys()` 的各 cache `keys()` 断言无 pathname 以 `/api/` 开头的条目；恢复 online。
  - **A11Y-15 设置中心剩余 9 组 axe 扫描**：按 `SETTINGS_GROUP_IDS` 遍历尚未在 A11Y-09..14 覆盖的 `fonts/code/diagrams/renderers/markdown/layout/search/autorefresh/compute/storage`（核对已有 A11Y-09..14 实际覆盖组，去掉已扫；若 `storage` 已被扫则略）；每组打开、`waitFor` 稳定后 `@axe-core/playwright` 扫描 wcag2a+wcag21a，断言 `violations` 为空（明细输出组名）。若暴露违规按产品缺陷修复（或确认须显式白名单并记录 docs）；扫描面防空：断言组内容非空。
  - **SC-29 存储「导入图标主题」分类清除 + 引用回落**：导入一个图标主题（复用 ICON-09 的 vsix 夹具通道或导 JSON+woff 同批），选为当前图标主题并 apply；设置→存储与数据→清除「导入图标主题」分类确认（读 `StorageSection.svelte` aria/文案）；断言图标主题槽回 `none`、树图标消失/caret 回归、IDB iconThemes 空、无残留 `document.fonts` vv-iconfont face。
- [ ] **Step 2: 定向门禁** `--no-build --spec ...` 逐个/合并跑；修失败（含潜在产品缺陷修复 + `build:e2e` 重建）。
- [ ] **Step 3: commit** `test(e2e): zen×浮层/PWA 运行期契约/a11y 剩余组/存储图标主题清除（LZ-30/PWA-10..11/A11Y-15/SC-29）`。

### Task 10: 组合与缺口补强 II（EXP-COMB-01 / MD-18 / SC-30 / THEME-08 / I18N-24 / PWA-12）

**Files:**
- Modify: `apps/web/e2e/b-md-export.spec.ts`（EXP-COMB-01）
- Modify: `apps/web/e2e/b-markdown-html-docs-pipeline.spec.ts` 或同域 spec（MD-18）
- Modify: `apps/web/e2e/b-settings-center-deep.spec.ts`（SC-30）
- Modify: `apps/web/e2e/b-theme-system.spec.ts`（THEME-08）
- Modify: `apps/web/e2e/b-i18n-locale.spec.ts`（I18N-24）
- Modify: `apps/web/e2e/fix-pwa.spec.ts`（PWA-12）

- [ ] **Step 1: 编写用例**
  - **EXP-COMB-01 导出 × 自定义字体/字号/主题**：设置中心字体节通过真实 mock URL（`WOFF2_B64`，route https://fonts.mock/export-font.woff2）添加 `ExportFont` 并选代码槽 + 代码字号 16 apply；打开含代码/KaTeX/mermaid 的导出样例 md；导出 HTML（按 `b-md-export.spec.ts` download 捕获手法）→ 导出文档内 `style` 含 `--vv-code-font` 且点名 `ExportFont`、`--vv-code-font-size: 16px`；再导出 PDF → 隐藏 srcdoc iframe 的 style 同样含字体变量 + `@page A4`；无交互壳。
  - **MD-18 >20MB Markdown 降级**：页内构造 21MB（行结构化，仿 `b-i18n-locale.spec.ts` openBigText 的 40B 行）× `.md` 注入打开 → 断言降级提示/错误卡出现（含 20MB 文案，按 HTML I18N-09 实况口径）、源码视图可见（`.vv-code-pre` 或降级视图）、导出区两钮不存在句柄（导出不可用）、无白屏；不 OOM。
  - **SC-30 设置中心左导航键盘**：打开设置；聚焦左导航当前组按钮（或根内使导航获得焦点）；按 ArrowDown → active 组切下一组（`data-gid` 序列与 active 类/组名可读断言）且视图区内容切换；ArrowUp 回到首组；循环（首组 ArrowUp → 末组）；Esc 关闭后焦点还原到打开前元素（`document.activeElement` 在面板外且 connected）。
  - **THEME-08 外观页删除已导入颜色主题 + 引用回落**：通过外观节 file input 导入含独特颜色（如 `editor.background: #123456`）的主题 JSON（b-theme-system B-THEME-2 夹具同款），选入亮/暗槽 apply → `#vv-code-theme` 含该色；点击该主题行删除钮（aria-label `删除已导入主题 <name>`，dialog accept）→ 行移除、槽位 select 回 `default`、apply/样式注入回默认主题（不含 #123456）、reload 后保持无死引用。
  - **I18N-24 en locale 动态错误面零汉字**：切 en；设置→字体，填入 404 的真实网络字体地址（route 404）→ 错误行/注记可见文本非空且零汉字、无裸 `errors.` 码；同一 locale 下设置→外观 Open VSX 安装，route `**/open-vsx.org/**` 404 响应 → 错误 note 文本可见且零汉字（逐字节英文目录值或至少零汉字 + 非空）；扫描面先正断言非空。
  - **PWA-12 precache 运行期完整性与 20MiB 预算**：等 SW active+controller；page.evaluate 打开 `workbox-precache-*` cache，遍历全部条目 `cache.match(req)`：全部命中且 blob.size 总和 ≤ 20MiB（与 `scripts/check-pwa-build.mjs` 20MiB 口径一致）；`index.html` 恰 1 条；条目数 > 10；零缺失条目。
- [ ] **Step 2: 跑定向门禁**（`--no-build --spec e2e/b-md-export.spec.ts --spec e2e/b-theme-system.spec.ts --spec e2e/b-settings-center-deep.spec.ts --spec e2e/b-i18n-locale.spec.ts --spec e2e/fix-pwa.spec.ts --spec e2e/b-markdown-html-docs-pipeline.spec.ts`，或分组串行）；若暴露产品缺陷修产品 + build:e2e + 回归。
- [ ] **Step 3: commit** `test(e2e): 导出字体组合/大 Markdown 降级/设置键盘/主题删除回落/en 动态面/precache 预算（EXP-COMB-01/MD-18/SC-30/THEME-08/I18N-24/PWA-12）`。

### Task 11: 基线 4 failed 本地可跑化（foreign CDN 资产走 helper）

**Files:**
- Modify: `apps/web/e2e/b-foreign-office.spec.ts`、`apps/web/e2e/b-foreign-office-2.spec.ts`、`apps/web/e2e/b-user-feedback.spec.ts`

- [ ] **Step 1: 复现确认**：`node .temp/e2e-gate/run.mjs --label t10-repro --no-build --spec e2e/b-foreign-office.spec.ts` 中 FO-04 红（错误文本 `Failed to fetch dynamically imported module: https://cdn.jsdelivr.net/npm/@file-viewer/assets-iwork@3.4.2/...`）。
- [ ] **Step 2: 改造**：三个 spec 的 CDN 资产（`https://cdn.jsdelivr.net/npm/@file-viewer/`）一律经 `routeRealPrefix` Node 侧真实抓取下发：
  - `b-foreign-office.spec.ts` / `b-foreign-office-2.spec.ts` 整文件 `test.use({ serviceWorkers: 'block' })`（全文件均 foreign 测试、无 SW 依赖）；`beforeEach` 中 `realReachable('https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/package.json')` 失败则 skip，成功则 `routeRealPrefix(page, 'https://cdn.jsdelivr.net/npm/@file-viewer/')`。
  - `b-user-feedback.spec.ts` 仅在 `UFB-03` describe 内 `test.use({ serviceWorkers: 'block' })` 并在该 describe 的 beforeEach 注册同样 route/探测（勿影响文件内其他非 CDN 用例）；UFB-03a/03b 均覆盖。
  - 若 worker 内请求不被 page.route 拦截（实现期实测），改用 `page.context().route` 或调整断言超时；以定向实测为准。
  - 同步检查 `b-foreign-office*` 里其他需要 CDN 的用例（如 FO-01/02/03 等）在 route 存在后不再假红/假绿。
- [ ] **Step 3: 定向复跑三条 spec 全绿**；commit `fix(e2e): foreign CDN 资产经 Node 侧真实抓取下发，本机基线 4 红转绿`。

### Task 12: 覆盖矩阵与域文档同步

**Files:**
- Create: `docs/e2e/coverage-matrix.md`
- Create: `docs/e2e/real-resources.md`（本批 OVX-06..11/FNT-21..26/TSS-01..05/RRL-01..04/COMBO-01 场景登记，含真实 URL 表与不提交声明）
- Modify: `docs/e2e/README.md`（§2.1 索引表新增两行：真实资源验证域、覆盖矩阵）
- Modify: 各落点域文档（`icon-themes-openvsx.md` 补 OVX-06..11；`fonts-preset-sources.md` 补 FNT-21..26；`code-highlight-degrade.md` 补 TSS-01..05；`shell-zen-breakpoints.md` 补 LZ-30；`settings-center.md` 补 SC-29 + 八分类订正；`i18n-locale.md` 补 I18N-22 漂移；`tab-actions-enrichment.md` 补 TAX-11..13 漂移；`sse-size-backfill.md` 补 STR-AUTO-01/STR-WATCH-01；`pwa-mobile-performance.md` 补 PWA-10/11；`git-panel.md` 补 GIT-13；a11y 域若新建文档则单独登记 A11Y-15 并索引）

- [ ] **Step 1: 生成 `coverage-matrix.md`**：按六簇汇总各探索报告 FP（约 240-260 条），逐条定状态（covered/partial/gap/excluded），写入本批新锚后重算覆盖率；给出计算式与数字（目标 ≥95%）；列出 excluded 理由与残余 gap。**以源码/实测为准复核探索报告条目，不照单全收。**
- [ ] **Step 2: 域文档与索引同步**；校验 `node tools/e2e-scenario-id-guard.mjs check`、`node tools/e2e-list-guard.mjs` 相关守恒不变（新增用例后 total 增加，本地 baseline 按需重采？仅 CI 用；至少 `playwright test --list` 成功）。
- [ ] **Step 3: commit** `docs(e2e): 功能点覆盖矩阵 ≥95% 与真实资源场景登记`。

### Task 13: 全量门禁与收口

- [ ] **Step 1: 构建**：`node .temp/e2e-gate/run.mjs --label final --spec e2e/b-real-fonts.spec.ts` 会重建（或先 `pnpm --filter web build:e2e` 后 `--no-build`）。产品代码最后一次改动后必须重建。
- [ ] **Step 2: 定向全量新增/修改 spec 门禁串行通过**（不要并行）。
- [ ] **Step 3: 全量门禁**：`node .temp/e2e-gate/run.mjs --label final-full`（含 build）；对失败按 baseline 对比分诊：仅允许「与 baseline 同类环境性 skip/excluded + 本批已登记 skip」，任何新增红必须修（代码或断言）后重跑。
- [ ] **Step 4: 单测/lint/typecheck**：`pnpm exec vitest run`（或受影响文件 + 全量）、`pnpm lint`、`pnpm typecheck`；场景守卫/README/外链检查按 CI 清单。
- [ ] **Step 5: 全量复核与 commit**（docs/fixes；必要时 closing commit）。

### Task 14: 评审与推送

- [ ] **Step 1: 终审**（whole-branch review / 或按仓库惯例专项评审），C/I/M 问题全修（不设递延档，参 memory `feedback-fix-all-deferred-minors`）。
- [ ] **Step 2: 提交**：原子 commit；推送到 origin（GitHub）用 `push` 包装命令（按本机环境说明）；若需私有仓库 `push -p`。
- [ ] **Step 3: 记录**：更新 memory（项目决策/本轮终态）并汇报结果（基线、新增覆盖、发现并修复的缺陷、覆盖率、门禁结果）。

### Task 15: 簇 5 缺口补强（SWR-DATA-01 / LZ-31 / TP-10 / STR-FILTER-01）+ 矩阵更新

**Files:**
- Modify: `apps/web/e2e/b-sw-runtime-cache.spec.ts`（SWR-DATA-01：P-B9）
- Modify: `apps/web/e2e/b-layout-zen-deep.spec.ts`（LZ-31：P-C4）
- Modify: `apps/web/e2e/b-touch-profile.spec.ts`（TP-10：P-E5）
- Modify: `apps/web/e2e/b-sse-size-backfill.spec.ts`（STR-FILTER-01：P-G6）
- Modify: `docs/e2e/coverage-matrix.md`（P-B9/P-C4/P-E5/P-G6 状态与计数、§3/§4.3、summary）、对应域文档（sw-runtime-cache.md / shell-zen-breakpoints.md / touch-profile.md / sse-size-backfill.md）、`docs/e2e/fonts-preset-sources.md:89,147` 订正 addPreset 锚为 201

- [ ] **Step 1: SWR-DATA-01（P-B9 换版 + 本地数据保持）**：复用 `b-sw-runtime-cache.spec.ts` 的 `startFixture(BUILD_DIR)` + `SWR-CLEAN-01` 的 REV 改写换版装置。换版前：设置中心字体组把代码字号改 16 并 apply（落 localStorage）；经 IDB `vviewer` 的 `fonts` store 直写一条合法字体记录（读 vendor `packages/vviewer-highlight/assets/vscode-icons/seti/seti.woff` 字节，`{ id, name:'SwFont', family:'SwFont', kind:'url', data:ArrayBuffer, size, enabled:true, addedAt }`，记录形态对齐 `apps/web/src/lib/stores/fontsStore.ts`），reload 一次确认 `style#vv-font` 含 16px 且 `document.fonts` 有 `SwFont` face；随后 `setRevRewrite(rev, rev2)` + reload 等新 REV SW 接管（`vv-worker-wasm-${rev2}` 存在，同 SWR-CLEAN-01 轮询），断言：localStorage 设置仍在且 `style#vv-font` 仍含 `--vv-code-font-size: 16px`、IDB `fonts` store 仍 1 条且 `document.fonts` 仍恢复 `SwFont` face、页面无 chrome-error（`.vv-tabbar` 可见）。注释写明「本地数据保持 = 设置（localStorage）+ 字体（IDB）+ FontFace 恢复」。
- [ ] **Step 2: LZ-31（P-C4 抽屉 × overlay 叠加）**：在 `b-layout-zen-deep.spec.ts` 新增窄视口 describe（`test.use({ viewport: { width: 375, height: 667 } })`，可双 project 跑或 mobile-only 视稳定性）：打开左抽屉（`.vv-drawer-toggle`）→ 开设置中心（Ctrl+, 或菜单入口）→ 断言 `.vv-settings-center` 可见且抽屉仍开、无横向溢出（`document.documentElement.scrollWidth <= innerWidth + 1`）；Esc/关闭面板后抽屉仍保持开态；再开快速打开（Ctrl+P）→ `.vv-quickopen` 可见、Esc 只关它、抽屉状态不变；最后收抽屉。若产品行为（如打开 overlay 自动收抽屉）与预期不同，按实测产品语义断言并在注释记录；残余（抽屉遮罩/点外关闭产品未定）在矩阵 §4 登记。
- [ ] **Step 3: TP-10（P-E5 触屏档案 × zen）**：在 `b-touch-profile.spec.ts` 用 `selectTouchMode(page,'touch')` 置触屏档；断言 `data-touch='touch'`；进 zen（桌面 chromium 用 Ctrl+Alt+Z；mobile 或用既有 mLZ 浮钮路径可 skip mobile 并注理由）→ zen 中 `data-touch` 仍为 touch、`.vv-colhandle` 仍隐（触屏档 zen 规则）、设置/快速打开浮层 Esc 只关浮层；退出 zen 后 `.vv-shell` 非 zen、`data-touch` 仍 touch、`.vv-colhandle` 热区恢复触屏档（几何 ≥24 或 computed 同 TP-09 断言）；reload 后 touch 档与 zen=false 持久。
- [ ] **Step 4: STR-FILTER-01（P-G6 SSE 路径过滤 + 目录 tab 手动刷新）**：复用 `b-sse-size-backfill.spec.ts` 的 `StrFakeServer`：开文件 `sub/a.bin`；`mark()` 后 `notifyChanged(['other/unrelated.bin'])` → 等 800ms 业务读为 0、无重渲/无增长提示；正对照 `notifyChanged(['sub/a.bin'])` → 有业务读刷新；活动目录 tab（初始目录 tab）点开（或切到目录 tab）后经 TabBarMenu「刷新当前文件」→ `/api/tree` list 请求增加（目录全店刷新）。direct S3/DAV watch 与跨 1MB 边界留残余登记。
- [ ] **Step 5: 更新矩阵与域文档**：`coverage-matrix.md`：P-B9 gap→partial/covered（视断言范围；换版+设置+IDB+FontFace 恢复为核心覆盖）、P-C4 gap→partial、P-E5 gap→partial、P-G6 gap→partial；重算簇 5 与总表（预期簇 5 核心 ≥95%、总核心 ~97%），更新 §3 组合矩阵与 §4.3 残余（P-C4 遮罩/点外策略、P-G6 direct watch/跨 1MB、P-E4/P-H4 真机手势等）；同步 sw-runtime-cache.md/shell-zen-breakpoints.md/touch-profile.md/sse-size-backfill.md 场景行与 README 如需；顺带订正 fonts-preset-sources.md:89,147 `addPreset:153`→`:201`。
- [ ] **Step 6: 门禁**：`node .temp/e2e-gate/run.mjs --label t15 --no-build --spec e2e/b-sw-runtime-cache.spec.ts --spec e2e/b-layout-zen-deep.spec.ts --spec e2e/b-touch-profile.spec.ts --spec e2e/b-sse-size-backfill.spec.ts`；若产品缺陷修产品 + build:e2e + 回归；commit `test(e2e): 簇 5 缺口补强（SWR-DATA-01/LZ-31/TP-10/STR-FILTER-01）与矩阵更新`。

### Task 16: 余量缺口与组合补强 III（SC-31 / BIN-11 / MRK-COMBO-01 / GIT-14）

**Files:**
- Modify: `apps/web/e2e/b-settings-center.spec.ts`（SC-31 关于节：持久化申请拒绝、版本不一致警示、关于↔存储互链、许可/致谢外链）
- Modify: `apps/web/e2e/b-binary-hex-archive.spec.ts`（BIN-11 损坏/截断 zip 错误面）
- Modify: `apps/web/e2e/b-real-combos.spec.ts`（MRK-COMBO-01 真实外链图 × markdown 渲染/TOC/KaTeX/mermaid/搜索/灯箱）
- Modify: `apps/web/e2e/b-git-panel.spec.ts`（GIT-14 Git 面板 × 服务端 SSE changed 实时刷新）
- Modify: `docs/e2e/coverage-matrix.md`（T-SC14 gap→covered、B-36 gap→partial、S-E4 gap→partial；重算汇总与 §3/§4）、`docs/e2e/settings-center.md` / `binary-hex-archive.md` / `git-panel.md` / `real-resources.md` 或 `markdown-html-docs.md` 场景行；README 如涉计数同步。

- [ ] **Step 1: SC-31**（b-settings-center.spec.ts，双 project）：`addInitScript` mock `navigator.storage`（`persisted:()=>false`, `persist:()=>false`, `estimate` 正常返回）并注入 `sessionStorage['vv:server-health']` version `9.9.9-mismatch`；打开 关于 组：① `.vv-settings-warn` 可见且文本含前端版本与服务端 `9.9.9-mismatch`（`settings.about.mismatch` 句式，读目录值/按两端版本断言）；② 状态行含 `未持久化`；点击 `申请持久化存储` 按钮 → `.vv-settings-note` 可见且为 `persistDenied` 文案；③ 点击 `存储与数据 →` linklike 按钮 → 左导航 active `data-gid=storage` 且存储节内容可见；④ 许可/第三方致谢两条外链 href 正确（LICENSE / THIRD_PARTY_NOTICES）、`target=_blank`、`rel` 含 noreferrer。
- [ ] **Step 2: BIN-11**（b-binary-hex-archive.spec.ts）：注入截断 zip（MIXED_ZIP_B64 字节截半或取前 30B 命名 `truncated.zip`）→ 打开后不崩溃，出现 `.vv-error-card` 且 `.vv-error-detail` 非空、无 `.vv-archive` 正常条目树、无未捕获错误；另注入伪 zip（`b'not a zip'` 命名 `fake.zip`）→ 同样错误卡/降级，不挂起。如产品表现为 `.vv-archive` 内错误行而非 error card，按实测断言并注释。
- [ ] **Step 3: MRK-COMBO-01**（b-real-combos.spec.ts，chromium-only，SW block）：route 真实 PNG `https://raw.githubusercontent.com/github/explore/main/topics/rust/rust.png`（`routeRealPrefix`），离线探测 raw 可达；注入 md 含 `# Real Combo`、`## Sub`、真实外链图 `![real](PNG_URL)`、mermaid 围栏 `graph TD; A-->B;`、KaTeX `$E=mc^2$`、代码围栏；打开后断言：TOC 面板/标题可见、`.katex` 渲染、mermaid svg 可见；初始 `.md-ext-media-load`（加载图片）占位且无外链请求；点击放行 → `img[src=PNG_URL]` `naturalWidth>0`、占位清零、有 `data-md-lightbox`；点击该图 → `#md-lightbox-overlay` 可见且 `img.md-lightbox` 源为该 URL，Esc 关闭；`/` 搜索 md 中词命中计数 ≥1；全程无错误卡、无 pageerror，route hits 含 PNG URL。
- [ ] **Step 4: GIT-14**（b-git-panel.spec.ts）：connect → 打开 `repo1/crlf.txt` → Git 段显示 clean（`.vv-git-dot-clean`）；Node 侧 `writeFileSync` 追加一行修改该文件（保留原内容备份，测试 finally 还原）→ 服务端 watcher SSE changed → 期望同一 tab 无切换即刷新为 modified（`.vv-git-dot-modified` 可见 / 状态行 `已修改`，timeout 30s）。若在飞 SSE 时序需先等 SSE 挂连（如 /api/events 请求或首帧），按现有 server harness 可用手段等待。
- [ ] **Step 5: 矩阵与文档**：按实际断言更新 `coverage-matrix.md`：T-SC14 gap→covered（或 partial，按覆盖面）、B-36 gap→partial（残余 200MB/rar/7z 等）、S-E4 gap→partial（残留直连 S3/DAV/Git 挂载态），同步 §1.2 汇总/计算过程/§3 组合矩阵/§4.2、§4.3；总数重算预期 covered 257 / partial 69 / gap 7 / excluded 2 =335；核心 326/333=97.90%，严格 257/333=77.18%（以实际为准）；更新对应域文档场景行与 README 若引用数字（rg 全量同步旧数）。
- [ ] **Step 6: 门禁**：`node .temp/e2e-gate/run.mjs --label t16 --no-build --spec e2e/b-settings-center.spec.ts --spec e2e/b-binary-hex-archive.spec.ts --spec e2e/b-real-combos.spec.ts --spec e2e/b-git-panel.spec.ts`；若产品缺陷修产品+build:e2e+回归；`pnpm exec vitest run apps/web/src/lib/designDocAnchors.test.ts apps/web/src/lib/e2eDocAnchors.test.ts`；scenario guard；commit `test(e2e): 关于节余量/损坏 zip/真实外链图组合/Git SSE 刷新（SC-31/BIN-11/MRK-COMBO-01/GIT-14）与矩阵更新`。
