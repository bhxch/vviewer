# Markdown 外链媒体放行面 — e2e 场景（MDX- 段续编：MDX-04..07）

> 来源 spec `docs/superpowers/specs/2026-11-12-markdown-links-and-external-images-design.md`（§3.1 外链图片三档放行 / §6 落定 1~2：manual 档 src 迁 `data-vv-external-src`、AV 一律换元素替换）+ plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.5（`markdown-external-media` 域 4 场景，续 MDX-04）。
>
> 脚本：`apps/web/e2e/b-markdown-external-media.spec.ts`（新建域文件，未改动任何既有 spec）。
>
> 前序域：`apps/web/e2e/b-markdown-links-media.spec.ts`（MDX-01..03 三档放行与防线 + MDL-01..04 相对链接）——本域接续 MDX- 编号段，不另起前缀。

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

## 2. 场景清单

公共装置：`b-markdown-html-docs-helpers.ts` 的 `injectDir`（`__vvOpenDirImpl` 本地管线，`webkitRelativePath` 虚拟根 `bmd/`）+ `openTreeFile`（树行点击开文件，窄视口经 `drawer.ts` 抽屉适配）+ `PIXEL_PNG_B64`（1×1 PNG）；`helpers.ts` 的 `tabNamed`（tab 切换）。**默认档位即 `manual`**（`settings.ts:178`），本域不需设置中心档位切换装置。外域请求一律 `page.route` mock（零出网）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| MDX-04/① | 默认 manual 档；`mdx04-av.md` 正文含 `![视频](https://external.example.com/clip.mp4)` 与 `![音频](https://external.example.com/tone.mp3)` | ① 读两个 `.md-ext-media-load` 按钮；② 点「加载视频」；③ 点「加载音频」 | ① 两按钮文案恰为「加载视频」「加载音频」，`aria-label` 恰为「加载视频：external.example.com」「加载音频：external.example.com」；② `video[controls][preload="none"][src="https://external.example.com/clip.mp4"]` 计数 1、`img[src="…clip.mp4"]` 计数 0（**非回填**）、`audio` 计数 0（音频未放行）、`.md-ext-media` 计数 1（仅音频占位仍在）；③ `audio[controls][preload="none"][src="https://external.example.com/tone.mp3"]` 计数 1、`img` 计数 0、`.md-ext-media` 与 `.md-ext-media-load` 计数均 0、无 `.vv-error-card` | —（spec D 新增行为域） |
| MDX-04/② | 默认 manual 档；`mdx04-video.md` 正文只含 `![视频](https://external.example.com/clip.mp4)`（独占文档——把「占位整体退场」的计数判据与分流判据解耦） | ① 读放行前的 `img` 计数；② 点「加载视频」 | ① 放行前 `img` 计数 1（视频以 img 占位形态在）；② `video[controls][preload="none"][src="https://external.example.com/clip.mp4"]` 计数 1、`.md-ext-media` 计数 0、`.md-ext-media-load` 计数 0、`img` 计数 0（元素替换后原 img 不复存在）、无 `.vv-error-card` | — |
| MDX-05 | 默认 manual 档；`mdx05-srcset.md` 正文用裸 HTML（markdown-it `html:true`，`packages/vviewer-markdown-engine/src/engine.ts:49`）：① `<img src="https://external.example.com/pic.png" srcset="https://external.example.com/pic2.png 2x" alt="p">`；② `<img src="./local.png" srcset="https://external.example.com/pic2.png 2x, ./local.png 1x">` | ① 读两 img 的属性；② 点「加载图片」 | ① ①号 img：**无 `src` 属性、无 `srcset` 属性**，`data-vv-external-src` = `https://external.example.com/pic.png`、`data-vv-external-srcset` = `https://external.example.com/pic2.png 2x`（整串）、`data-vv-blocked-external` = `1`；②号 img：`src` = `./local.png`（在场）、`srcset` = `./local.png 1x`（**只剩相对候选**，外域候选被剔除）、**无** `data-vv-external-srcset`、无 `data-vv-blocked-external`、无 `data-vv-external-src`；②号 img **不在占位语义内**：全文档 `.md-ext-media-load` 计数 1（仅①号带按钮）、`.md-ext-media img` 计数 1；② 点钮后：①号 img 的 `src` 与 `srcset` **两属性同时恢复**、`data-vv-external-src`/`-srcset`/`-blocked-external` 与 `title` 均清除、`.md-ext-media` 与 `.md-ext-media-load` 计数 0、无 `.vv-error-card` | — |
| MDX-06 | 默认 manual 档；`md-a.md`（`![外域图](https://external.example.com/pic.png)`）与 `md-b.md`（`![同一外域图](https://external.example.com/pic.png)`，**同一 URL**） | ① md-a 点「加载图片」放行；② 打开 md-b；③ 切回 md-a | ① md-a 的 img 带 `src` = 外域 URL；② md-b 的 img **直接带** `src` = 外域 URL、**无** `data-vv-external-src`、**无** `data-vv-blocked-external`、**无** `title` 拦截文案、`.md-ext-media` 与 `.md-ext-media-load` 计数均 0（不再询问）、img 可见、md-a 的 img 计数 0（md-a 内容已退场）；③ 切回 md-a 后 img 仍带 `src`、`.md-ext-media` 与 `.md-ext-media-load` 计数 0（放行结果不被二次改写）、无 `.vv-error-card` | —（会话集跨渲染实例形态：单测易漏） |
| MDX-07 | 默认 manual 档；`md-a.md`（`![视频](https://external.example.com/clip.mp4)`）与 `md-b.md`（`![同一视频](https://external.example.com/clip.mp4)`，**同一 URL**） | ① md-a 点「加载视频」放行（建立会话免确认集）；② 打开 md-b | ① md-a 出现 `video[controls][preload="none"][src="https://external.example.com/clip.mp4"]`；② md-b 直接出现 `video[aria-label="同一视频"][controls][preload="none"][src="https://external.example.com/clip.mp4"]`（**元素替换**）、**`img` 计数 0**（原 img 已被替换掉——若实现退化为回填 `src` 则 img 计数为 1 且 video 不存在，本条即红）、`.md-ext-media` 与 `.md-ext-media-load` 计数 0、md-a 的 video 计数 0、无 `.vv-error-card` | —（评审 I3 分叉面） |

## 3. 验收行为

本域无既有缺陷编号（MDX-04..07 为 spec D 新增行为域的补强锚），本节以「修复后应有行为（回归验收判据）」形式给出契约清单，逐条对应上表场景。

- **MDX-04 分流判据**：按钮文案与 `aria-label` 双锚（文案错即红，不靠「有按钮」蒙混）；放行形态判据是 **media 元素就位 + `img` 计数 0**——只断言「video 存在」不够：若实现改为回填 `src`，`video` 不会存在；若实现改为 `img→audio/video` 但保留原 `img`，`img` 计数会 > 0。两条合起来把「换元素替换」钉死。
- **MDX-04/① 与 /② 的分工**：①的 `.md-ext-media` 计数在点视频钮后**必然为 1**（音频占位仍在），因此「点视频钮后 `.md-ext-media` 计数 0、img 计数 0」这条判据只能落在独占文档（②）上；两处都写，避免按 ① 的字面口径写出必然红的断言，也避免因此丢掉该判据。
- **MDX-05 双分支判据必须分立**：①号走「整串迁移」——`data-vv-external-srcset` 是**原 srcset 整串**（含相对候选一并延迟到点击后）、`srcset` 属性不在；②号走「逐候选过滤」——`srcset` 属性在且只剩相对候选、`data-vv-external-srcset` 不在。两者互斥，任一实现退化为另一分支即红（①号出现 `data-vv-external-srcset` 缺失、或 ②号 `srcset` 仍含外域候选）。
- **MDX-05 的「②号无占位按钮」判据**：全文档 `.md-ext-media-load` 恰 1 个（归属①号）、`.md-ext-media img` 恰 1 个（②号不在占位包装内）——若实现把「`src` 在场」也当占位处理，②号会多出一个按钮，两条计数即红。
- **MDX-06/07 的会话集判据**：命中免确认集的直接证据是「**零占位按钮** + 直接带 `src`/media 元素」。反向若会话集随渲染实例销毁清空（`__resetExternalMediaSessionForTest` 之外的误清空），md-b 会重新出现占位按钮，`.md-ext-media-load` 计数 0 即红。
- **MDX-07 与 MDX-06 的分支差异**：图片分支回填 `src`（`img` 仍在，计数 1），AV 分支换元素（`img` 计数 0）。两条合起来把 `enrich.ts:396-405` 的 `isVideo || isAudio` 分叉钉死——只做其中一条会让另一条退化为回填而无锚。
- **回归护栏**：MDX-01..03（`b-markdown-links-media.spec.ts`）的三档与防线判据零翻转——本域只加 manual 档的**交互分支**锚，不改档位语义；`enrich.ts` 的幂等代币（`data-md-ext-media`）与 `sanitize` 的 `data-vv-blocked-external` 标记语义均不在本域改动面。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-markdown-external-media.spec.ts`（playwright `testDir: apps/web/e2e`） |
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
