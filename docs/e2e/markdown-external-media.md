# Markdown 外链媒体放行面 + 相对链接跨 store 面 — e2e 场景（MDX- 段续编：MDX-04..07；MDL-05、MDL-06）

> 来源 spec `docs/superpowers/specs/2026-11-12-markdown-links-and-external-images-design.md`（§3.1 外链图片三档放行 / §6 落定 1~2：manual 档 src 迁 `data-vv-external-src`、AV 一律换元素替换）+ plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.5（`markdown-external-media` 域 4 场景，续 MDX-04）。
>
> 脚本：`apps/web/e2e/b-markdown-external-media.spec.ts`（新建域文件，未改动任何既有 spec）。
>
> 前序域：`apps/web/e2e/b-markdown-links-media.spec.ts`（MDX-01..03 三档放行与防线 + MDL-01..04 相对链接）——本域接续 MDX- 编号段，不另起前缀。
>
> **MDL-05 追加**（2026-11-21，spec `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §9.2 / 决策 M8，plan `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 27）：相对链接域的**跨 store 同名路径**补一条锚（用例落在前序域文件 `b-markdown-links-media.spec.ts` 的 MDL 段，场景行记在本文件——MDL-01..04 此前无域文档行，MDL-05 起在本文件登记）。
>
> **MDL-06 追加**（2026-12-23，spec `docs/superpowers/specs/2026-12-22-residuals-closure-design.md` §6.2 M-B6 补锚）：外链 `<a>` 的 **web 真实点击导航语义**补一条锚（用例同样落在 `b-markdown-links-media.spec.ts` 的 MDL 段——MDL-03 只锚分类面不实点，本条实点 mock 域链接断言原生同 tab 导航离场）。

## 1. 目的与来源

`manual` 档（缺省档位，`apps/web/src/lib/stores/settings.ts:178`）下，外链媒体不是「直接加载」也不是「一律拒绝」，而是**逐件询问**：渲染层先剥掉加载源（DOM 无 `src`/`srcset` 即不发外域请求，BUG-17 防线真实维持），再按扩展名给出「加载图片 / 加载视频 / 加载音频」按钮，用户点击才放行。本域把这层交互的四条**只有浏览器里才成立**的语义钉成可执行判据：

1. **AV 扩展名分流**（MDX-04）：`.mp4`/`.webm`/`.ogg`→「加载视频」，`.mp3`/`.wav`/`.flac`/`.m4a`→「加载音频」，其余→「加载图片」。分流的关键前提是 `sanitize` 已把 `src` 迁走——`img` 无 `src` → `enrich` 的 img→video 自动转换天然跳过 → 按钮文案与放行形态由占位构建层单独裁决。
2. **img 的 srcset 双分支**（MDX-05）：`src` 待确认（无可用加载源）时 `srcset` **整串**迁 `data-vv-external-srcset`（点击回填时一并还原）；`src` 可用（内域/白名单）时 `srcset` 与 blocked 同口径**逐候选过滤**（未放行的外域候选剔除）。两条分支由「`src` 是否在场」分流，判据必须分立。
3. **会话免确认的图片回填分支**（MDX-06）：同 `src` 在同一页面会话内二次渲染不再出占位按钮，直接回填 `src`。会话集是**包内模块级** `Set`（`packages/vviewer-markdown/src/enrich.ts:329`）——页面生命周期、不持久化、不随渲染实例销毁清空，故该面单测易漏「跨实例」形态。
4. **会话免确认的 AV 元素替换分支**（MDX-07）：命中会话集且源为 AV 扩展名时走 `img.replaceWith(video/audio)` **元素替换**而非回填 `src`——回填 `img` 会成破图（`enrich.ts:397-399` 注释自陈）。两条免确认分支的落点不同，是本域必须分条覆盖的原因。

对应源码锚（链路自上而下）：

| 环节 | 位置 | 行为 |
| --- | --- | --- |
| 净化（档位分流） | `packages/vviewer-sanitize/src/sanitize.ts:404-423` | manual 档：`src` 迁 `data-vv-external-src`、删 `src`、打 `data-vv-blocked-external` + `title` 域名提示 |
| 净化（srcset 双分支） | `packages/vviewer-sanitize/src/sanitize.ts:436-484` | `src` 无可用加载源 → 整串迁 `data-vv-external-srcset` 并删 `srcset`；`src` 可用 → `else if` 逐候选过滤，外域未放行候选剔除 |
| 占位构建 | `packages/vviewer-markdown/src/enrich.ts:387-431` | 扩展名 → 按钮文案与 `aria-label`（含域名）；点击放行（AV 换元素 / 图片回填）；会话集命中 → 直接放行 |
| 元素替换 | `packages/vviewer-markdown/src/enrich.ts:361-372` | `createExternalMediaElement`：`controls` + `preload=none` + 无 `autoplay` + `maxWidth:100%`，`alt`→`aria-label` |
| 图片回填 | `packages/vviewer-markdown/src/enrich.ts:341-352` | `restoreExternalMedia`：回填 `src`/`srcset`，清 `data-vv-external-src`/`-srcset`/`-blocked-external` 与拦截 `title` |
| 会话集 | `packages/vviewer-markdown/src/enrich.ts:329-334` | 模块级 `loadedExternalSrcs`（页面生命周期）+ `__resetExternalMediaSessionForTest` |
| 档位装配 | `apps/web/src/lib/viewer.ts:293-296` | `setExternalImagePolicyProvider` 现读设置 → 下一次渲染生效 |

### 1.1 MDL-05 追加：相对链接的跨 store 语义（钉构造性形态）

相对链接的站内解析与打开**两侧都恒绑当前文件的 `source.store`**：resolver 只在源 store 内探测目标是否存在，opener 只用源 store 打开 `target.path`。因此「别的 store 里存在同名文件」**不构成接管理由**——源 store 缺该文件即落 missing 提示。

对应源码锚：

| 环节 | 位置 | 行为 |
| --- | --- | --- |
| 解析（resolver） | `apps/web/src/lib/viewer.ts:376-378` | `resolveRelativeLinkTarget((source as FileSource).store, source.path, href)`——恒取源 store |
| 存在性探测 | `apps/web/src/lib/markdownLinks.ts:57-75` | `probeStorePath` 只查传入 store（`listChildren` 未命中 → `read` 兜底）；命中即按 kind 分流 file/dir |
| 打开（opener） | `apps/web/src/lib/viewer.ts:379-384` | file → `addTab(store, target.path, …)`；directory → `addDirStoreTab(store)`；missing → 状态栏提示 `notice.openflow.relativeMissing`（文案取 `target.path ?? href`） |
| 目标形态 | `packages/vviewer-markdown/src/relativeLinks.ts:13-16` | `RelativeLinkTarget` 的 `storeId` 是**装饰字段**——opener 完全不读它 |
| store 身份 | `packages/vviewer-core/src/tree/localFiles.ts:42` | store id = `localfiles:${prefix}`（`webkitRelativePath` 首段）——前缀不同即不同 store |

**「不接管」由什么保证**（三点勘察结论，写进用例注释防后来者误读 `storeId`）：

1. 当前由「resolver / opener 双侧都绑 `source.store`」保证，**不是**由 `RelativeLinkTarget.storeId` 保证——opener（`apps/web/src/lib/viewer.ts:379-384`）**完全不读** `target.storeId`。将来若引入跨 store 解析，会**静默把别的 store 的路径开到源 store**。
2. 场景前提是**源 store 缺该文件**；若两个 store 都有同名文件，行为是就近打开源 store 的同名文件（不是 missing）——那种装置会绿但测的不是本条。
3. missing 文案取 `target.path ?? href`；解析失败（越根 / 纯锚）时退化为原始 href。本例为正常解析路径。

### 1.2 MDL-06 追加：外链分类与原生导航语义（钉「不加也不管」形态）

外链 `<a>` 的接管面按 `isRelativeLinkHref` 分类：空串 / 页内锚（`#`）/ 协议相对（`//host`）/ 任意 scheme（http/https/mailto/data/blob/tel…）**不接管**；接管绑定（`data-vv-rel-link` 代币 + click preventDefault）只落在站内相对候选上。外链的「导航语义」= **原生形态原样保留**：产品既不接管也不注入 `target`/`rel`（全仓无 `target=_blank` 注入点——sanitize 的 URI 白名单只放行 http/https/mailto href，不改写属性；markdown 引擎按 CommonMark 输出裸 `<a href>`），点击即浏览器默认同 tab 导航。

| 环节 | 位置 | 行为 |
| --- | --- | --- |
| 分类不命中 | `packages/vviewer-markdown/src/relativeLinks.ts:46-50`（`isRelativeLinkHref`） | 任意 scheme（含 http/https）/ `//host` / `#` 锚 / 空串 → false，wire 循环 `continue`（`:65`）——无代币无监听 |
| href 保留 | `packages/vviewer-sanitize/src/sanitize.ts`（`ALLOWED_URI_REGEXP`） | http/https/mailto href 放行原样保留；`javascript:`/`data:` 连属性剥除 |
| 导航语义 | 产品零代码（原生行为） | 无 `target`/`rel` 注入——点击为浏览器默认同 tab 导航；`page.url()` 变化即「未接管 + 无弹窗」的黑盒证据 |

## 2. 场景清单

公共装置：`b-markdown-html-docs-helpers.ts` 的 `injectDir`（`__vvOpenDirImpl` 本地管线，`webkitRelativePath` 虚拟根 `bmd/`）+ `openTreeFile`（树行点击开文件，窄视口经 `drawer.ts` 抽屉适配）+ `PIXEL_PNG_B64`（1×1 PNG）；`helpers.ts` 的 `tabNamed`（tab 切换）。**默认档位即 `manual`**（`settings.ts:178`），本域不需设置中心档位切换装置。外域请求一律 `page.route` mock（零出网）。

**MDL-05 的追加装置**（在 `apps/web/e2e/b-markdown-links-media.spec.ts` 内就地实现，不改共享 helper）：`injectDirWithPrefix(page, rootName, files)`——与 `injectDir` 同通道（`__vvOpenDirImpl`），但**虚拟根目录名可传**且**不 page.goto**（`injectDir` 每次调用都重载页面，重载会洗掉已注入的 store，故同页第二份目录必须走它）。两处细节是本条能成立的前提：① 根目录名**不带尾斜杠**（拼成 `storeB/same.md`）——多一个斜杠会让 store 内路径变成 `/same.md`（剥根后残留前导斜杠，core `localFiles.ts:27`），两个 store 就不再是「同名路径」，跨 store 解析根本命中不了，用例会退化成测不到接管的空断言；② 虚拟根不同即不同 store（`localFiles.ts:42` 的 `localfiles:${prefix}`）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| MDX-04/① | 默认 manual 档；`mdx04-av.md` 正文含 `![视频](https://external.example.com/clip.mp4)` 与 `![音频](https://external.example.com/tone.mp3)` | ① 读两个 `.md-ext-media-load` 按钮；② 点「加载视频」；③ 点「加载音频」 | ① 两按钮文案恰为「加载视频」「加载音频」，`aria-label` 恰为「加载视频：external.example.com」「加载音频：external.example.com」；② `video[controls][preload="none"][src="https://external.example.com/clip.mp4"]` 计数 1、`img[src="…clip.mp4"]` 计数 0（**非回填**）、`audio` 计数 0（音频未放行）、`.md-ext-media` 计数 1（仅音频占位仍在）；③ `audio[controls][preload="none"][src="https://external.example.com/tone.mp3"]` 计数 1、`img` 计数 0、`.md-ext-media` 与 `.md-ext-media-load` 计数均 0、无 `.vv-error-card` | —（spec D 新增行为域） |
| MDX-04/② | 默认 manual 档；`mdx04-video.md` 正文只含 `![视频](https://external.example.com/clip.mp4)`（独占文档——把「占位整体退场」的计数判据与分流判据解耦） | ① 读放行前的 `img` 计数；② 点「加载视频」 | ① 放行前 `img` 计数 1（视频以 img 占位形态在）；② `video[controls][preload="none"][src="https://external.example.com/clip.mp4"]` 计数 1、`.md-ext-media` 计数 0、`.md-ext-media-load` 计数 0、`img` 计数 0（元素替换后原 img 不复存在）、无 `.vv-error-card` | — |
| MDX-05 | 默认 manual 档；`mdx05-srcset.md` 正文用裸 HTML（markdown-it `html:true`，`packages/vviewer-markdown-engine/src/engine.ts:49`）：① `<img src="https://external.example.com/pic.png" srcset="https://external.example.com/pic2.png 2x" alt="p">`；② `<img src="./local.png" srcset="https://external.example.com/pic2.png 2x, ./local.png 1x">` | ① 读两 img 的属性；② 点「加载图片」 | ① ①号 img：**无 `src` 属性、无 `srcset` 属性**，`data-vv-external-src` = `https://external.example.com/pic.png`、`data-vv-external-srcset` = `https://external.example.com/pic2.png 2x`（整串）、`data-vv-blocked-external` = `1`；②号 img：`src` = `./local.png`（在场）、`srcset` = `./local.png 1x`（**只剩相对候选**，外域候选被剔除）、**无** `data-vv-external-srcset`、无 `data-vv-blocked-external`、无 `data-vv-external-src`；②号 img **不在占位语义内**：全文档 `.md-ext-media-load` 计数 1（仅①号带按钮）、`.md-ext-media img` 计数 1；② 点钮后：①号 img 的 `src` 与 `srcset` **两属性同时恢复**、`data-vv-external-src`/`-srcset`/`-blocked-external` 与 `title` 均清除、`.md-ext-media` 与 `.md-ext-media-load` 计数 0、无 `.vv-error-card` | — |
| MDX-06 | 默认 manual 档；`md-a.md`（`![外域图](https://external.example.com/pic.png)`）与 `md-b.md`（`![同一外域图](https://external.example.com/pic.png)`，**同一 URL**） | ① md-a 点「加载图片」放行；② 打开 md-b；③ 切回 md-a | ① md-a 的 img 带 `src` = 外域 URL；② md-b 的 img **直接带** `src` = 外域 URL、**无** `data-vv-external-src`、**无** `data-vv-blocked-external`、**无** `title` 拦截文案、`.md-ext-media` 与 `.md-ext-media-load` 计数均 0（不再询问）、img 可见、md-a 的 img 计数 0（md-a 内容已退场）；③ 切回 md-a 后 img 仍带 `src`、`.md-ext-media` 与 `.md-ext-media-load` 计数 0（放行结果不被二次改写）、无 `.vv-error-card` | —（会话集跨渲染实例形态：单测易漏） |
| MDX-07 | 默认 manual 档；`md-a.md`（`![视频](https://external.example.com/clip.mp4)`）与 `md-b.md`（`![同一视频](https://external.example.com/clip.mp4)`，**同一 URL**） | ① md-a 点「加载视频」放行（建立会话免确认集）；② 打开 md-b | ① md-a 出现 `video[controls][preload="none"][src="https://external.example.com/clip.mp4"]`；② md-b 直接出现 `video[aria-label="同一视频"][controls][preload="none"][src="https://external.example.com/clip.mp4"]`（**元素替换**）、**`img` 计数 0**（原 img 已被替换掉——若实现退化为回填 `src` 则 img 计数为 1 且 video 不存在，本条即红）、`.md-ext-media` 与 `.md-ext-media-load` 计数 0、md-a 的 video 计数 0、无 `.vv-error-card` | —（评审 I3 分叉面） |
| MDL-05 | **两个 store**：store A（虚拟根 `bmd/`）只含 `a.md`（正文 `[same](./same.md)`，**源 store 缺 `same.md`**）；store B（虚拟根 `storeB/`）含同名 `same.md`（正文「这是 store B 的同名文件」）——虚拟根不同即不同 store（`packages/vviewer-core/src/tree/localFiles.ts:42` store id = `localfiles:${prefix}`） | ① 树里确认 store B 的**根级**恰有一个条目 `same.md`（根级条目 path === name → 钉的正是「同名路径 same.md」）；② 打开 store A 的 `a.md`，点 `[same]` 链接 | ② 状态栏含「目标不存在：same.md」（`notice.openflow.relativeMissing`，文案取 `target.path ?? href`）；tab 计数与点击前一致、`tabNamed(page,'same.md')` 计数 0（缺失目标不开新 tab）；**页面无「这是 store B 的同名文件」文本**（防串 store 的硬判据）；无 `.vv-error-card` | —（缺口补齐：spec M8 钉构造性形态——resolver/opener 双侧恒绑 `source.store`） |
| MDL-06 | 注入 `ext/ext.md`（`[站内](./b.md)` + `[外域](https://links.mock/ext-page)`）与 `ext/b.md`；`page.route` 兑现 `https://links.mock/**`（落地页含 `EXT-LANDING-23` 判别文本，零真实出网） | ① 断言同文档相对链接带 `data-vv-rel-link` 接管代币（正对照）；② 断言外链 a：无代币、**无 `target` 属性、无 `rel` 属性**（产品不加弹窗/rel 注入——全仓无 target=_blank 注入点，sanitize/markdown 引擎均不改写外链属性）；③ 真实点击外链 | ③ 同 tab 导航离场：`page.url()` 变为 `https://links.mock/ext-page` + 落地页判别文本可见（此两断言为直接判据——导航真实完成非中断在途）；无弹窗接管由 URL 变更**反证**（target=_blank 形态下 popup 另开、本页 URL 不变）；「无状态栏 missing 提示」不设独立断言——该提示只在接管面产生，导航离场后状态栏已不可达（结构性成立，由 ③ 的失败模式覆盖：接管存在则 preventDefault 不导航、URL 断言红） | —（M-B6 补锚：MDL-03 只锚分类面，本条补点击后导航语义） |

## 3. 验收行为

本域无既有缺陷编号（MDX-04..07 为 spec D 新增行为域的补强锚），本节以「修复后应有行为（回归验收判据）」形式给出契约清单，逐条对应上表场景。

- **MDX-04 分流判据**：按钮文案与 `aria-label` 双锚（文案错即红，不靠「有按钮」蒙混）；放行形态判据是 **media 元素就位 + `img` 计数 0**——只断言「video 存在」不够：若实现改为回填 `src`，`video` 不会存在；若实现改为 `img→audio/video` 但保留原 `img`，`img` 计数会 > 0。两条合起来把「换元素替换」钉死。
- **MDX-04/① 与 /② 的分工**：①的 `.md-ext-media` 计数在点视频钮后**必然为 1**（音频占位仍在），因此「点视频钮后 `.md-ext-media` 计数 0、img 计数 0」这条判据只能落在独占文档（②）上；两处都写，避免按 ① 的字面口径写出必然红的断言，也避免因此丢掉该判据。
- **MDX-05 双分支判据必须分立**：①号走「整串迁移」——`data-vv-external-srcset` 是**原 srcset 整串**（含相对候选一并延迟到点击后）、`srcset` 属性不在；②号走「逐候选过滤」——`srcset` 属性在且只剩相对候选、`data-vv-external-srcset` 不在。两者互斥，任一实现退化为另一分支即红（①号出现 `data-vv-external-srcset` 缺失、或 ②号 `srcset` 仍含外域候选）。
- **MDX-05 的「②号无占位按钮」判据**：全文档 `.md-ext-media-load` 恰 1 个（归属①号）、`.md-ext-media img` 恰 1 个（②号不在占位包装内）——若实现把「`src` 在场」也当占位处理，②号会多出一个按钮，两条计数即红。
- **MDX-06/07 的会话集判据**：命中免确认集的直接证据是「**零占位按钮** + 直接带 `src`/media 元素」。反向若会话集随渲染实例销毁清空（`__resetExternalMediaSessionForTest` 之外的误清空），md-b 会重新出现占位按钮，`.md-ext-media-load` 计数 0 即红。
- **MDX-07 与 MDX-06 的分支差异**：图片分支回填 `src`（`img` 仍在，计数 1），AV 分支换元素（`img` 计数 0）。两条合起来把 `enrich.ts:396-405` 的 `isVideo || isAudio` 分叉钉死——只做其中一条会让另一条退化为回填而无锚。
- **回归护栏**：MDX-01..03（`b-markdown-links-media.spec.ts`）的三档与防线判据零翻转——本域只加 manual 档的**交互分支**锚，不改档位语义；`enrich.ts` 的幂等代币（`data-md-ext-media`）与 `sanitize` 的 `data-vv-blocked-external` 标记语义均不在本域改动面。
- **MDL-05 的判据分工**（三段缺一不可）：① **missing 提示**（「目标不存在：same.md」）证明解析绑的是源 store；② **tab 计数不变 + `tabNamed('same.md')` 计数 0**证明没有把「同名路径」当成可打开目标；③ **页面无 store B 的正文文本**是防串 store 的硬判据——只断言 ①② 时，若实现改成「去别的 store 取内容显示」仍可能绿，③ 把这条路堵死。
- **MDL-05 的装置有效性判据**：用例先断言 store B 的**根级**恰有一个条目 `same.md`（根级条目 path === name）。这条不是形式主义——**路径不同就不是同名路径**，跨 store 解析根本命中不了，用例会退化成测不到接管的空断言；装置没生效（第二份注入失败）时同样假绿。
- **MDL-05 的打红点**：把解析侧改成查另一个 store（模拟将来引入跨 store 解析的缺陷形态）→ 解析返回 `file` → opener 在源 store 打开 `same.md` → 新开同名 tab、源 store 读不到该路径（视图转「无法预览此文件 未知路径: same.md」）→ 状态栏无 missing 提示、tab 计数 +1、`tabNamed('same.md')` 计数 1 → 用例变红（chromium + mobile 双 project 均红，其余 18 条仍绿）。
- **MDL-06 的判据分工**（三段缺一不可）：① **正对照先行**（同文档相对链接带 `data-vv-rel-link`）——装置失效（wire 未跑）时外链的「无代币」会退化为恒真，正对照堵死这条路；② **无 `target`/`rel` 属性**——「原生导航语义维持」是产品裁决的**零注入**形态（不是「加 target=_blank 更安全」），改注入即红；③ **点击后 `page.url()` 变为外链 URL + 落地文本可见**（直接断言仅此两件）——接管面若存在（分类放宽把外链也接管），preventDefault 后走 resolver/opener，页面不导航、状态栏出提示，URL 断言即红；`target=_blank` 误注入时点击开 popup、本页 URL 不变，同样红。「无弹窗」「无 missing 提示」为上述判据的反证/结构性推论，不设独立断言。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-markdown-external-media.spec.ts`（playwright `testDir: apps/web/e2e`）；**MDL-05/MDL-06 用例落在 `apps/web/e2e/b-markdown-links-media.spec.ts`**（MDL 域文件，续 MDL-05/06；现 MDL-01..06）——双 project 同跑，无桌面专属场景 |
| project | `chromium`（桌面默认视口）与 `mobile`（375×667）双 project 均跑——本域无桌面专属场景：树行点击经 `openDrawerIfNarrow`/`closeDrawerIfOpened` 适配（`drawer.ts`），断言全为文本/属性/计数，无窄视口几何面 |
| 预览面 | `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`（playwright.config `webServer` 自动拉起，`baseURL=http://127.0.0.1:4173`） |
| 外网依赖 | **零**。外域媒体请求（`https://external.example.com/**`）一律 `page.route` mock：`.png` 回 1×1 PNG 字节，其余（`.mp4`/`.mp3`）回空体——AV 元素 `preload="none"` 本不发起请求，mock 只作兜底防真实 DNS 解析 |
| SW | `test.use({ serviceWorkers: 'block' })`：SW 激活后其 `fetch` 会绕过 `page.route`，外域请求将真实出网解析 DNS；阻断 SW 保证 mock 拦截确定性与零出网（与 `b-cdn-profiles`/`b-grammar-layers` 同口径） |
| 桌面跳过 | 无（`testInfo.skip` 未使用；5 个用例在 mobile project 同样成立——树行点击/抽屉适配后交互链与桌面同构） |
| 用例时限 | 全部 5 个 test `test.setTimeout(60_000)`（markdown 渲染链含引擎动态 import + 净化/富化管线 + 树注入）。默认 30s 上限在 CI 单 worker 下偏紧，显式放宽到 60s（对齐 `b-path-normalize` 的 60_000 先例；本域无 1000 次级串行请求面，不需要 180s 档） |

### 4.2 数据清单

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| `mdx04-av.md` | `![视频](https://external.example.com/clip.mp4)` + 空行 + `![音频](https://external.example.com/tone.mp3)`（markdown 图片语法 → 渲染为 `img` → 被 sanitize 迁 `src`） | MDX-04/① |
| `mdx04-video.md` | `![视频](https://external.example.com/clip.mp4)`（独占文档） | MDX-04/② |
| `mdx05-srcset.md` | 裸 HTML 两行（各自独立 HTML 块）：① `<img src="https://external.example.com/pic.png" srcset="https://external.example.com/pic2.png 2x" alt="p">`；② `<img src="./local.png" srcset="https://external.example.com/pic2.png 2x, ./local.png 1x">`——② 的 `./local.png` **刻意不注入真实文件**：相对候选只用于验证「外域候选被剔除、相对候选留存」，缺失时相对图片解析失败保留原 `src`（`markdownRenderer.ts:262-283` 的 catch 兜底），`src` 值恒为 `./local.png` 可逐值断言 | MDX-05 |
| `md-a.md` / `md-b.md` | 同一外域 URL `https://external.example.com/pic.png`（图片分支，MDX-06）与 `https://external.example.com/clip.mp4`（AV 分支，MDX-07）；两文档的图片 alt 互异（`外域图` / `同一外域图`；`视频` / `同一视频`）供跨文件断言按内容锚定，规避 tab 切换过渡窗的假通过 | MDX-06、MDX-07 |
| `PIXEL_PNG_B64` | 1×1 PNG（`b-markdown-html-docs-helpers` 共享夹具）——`page.route` 兑现体 | MDX-04..07 的 mock 兑现体 |
| `a.md`（store A，虚拟根 `bmd/`） | `# 源页 a` + 空行 + `[same](./same.md)`——**只有链接，没有同名文件**（源 store 缺 `same.md` 是本条的前提） | MDL-05 |
| `same.md`（store B，虚拟根 `storeB/`） | `# 同名文件` + 空行 + `这是 store B 的同名文件`——正文文本是「串 store」的判据锚（页面上出现即红）；**路径与 store A 缺的那个同名**（根级条目 path === name） | MDL-05 |
