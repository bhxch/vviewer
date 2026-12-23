# i18n 语言与 chrome 面域（语言切换管线 + en locale 无汉字扫描）— e2e 场景（I18N-01~24）

## 1. 目的与来源

本域钉 **i18n 的「行为面」**：locale 切换管线（默认态 → 切 en → 持久化 → 切回），
以及 **en locale 下 chrome 容器不得残留中文**（I18N-06/07/08）。后者是 2026-11-20/21
e2e 缺陷收官批 **P3 组一** 的收口项（用户裁决 7「I18N-08 en locale 错误卡的中文 → 包内中文提 i18n」）。
2026-11-28 L1 收官批补：**I18N-11~17**——T9–T12 + 族③④键化的渲染器 DOM 面
（hex / pdf / xlsx·pptx / jsonl / html·diagram 切钮 / markdown 组件 / 灯箱 / sanitize
拦截 title / av 错误卡 / code 视图超限提示条）纳入 en locale 无汉字扫描（显示面 +
属性面双扫描），见 §3.1「L1-b 收口」。
2026-12-11 补测批补：**I18N-21**——错误卡动作钮的**逐字节英文**（`errors.card.retry` /
`openAsPlainText` / `openAsHex` 三键；同 I18N-08 载体，增量在钮文案本身——「无汉字」
不证明钮文案取的是 en 目录值）；**I18N-20**——全局搜索非法正则状态行的 en 译文面
（`errors.search.invalid-regex` 码译文；载体 = 全局搜索面板状态行 `.vv-gsearch-status`，
码上行后未接翻译缝即落 ASCII 裸码 → 「无汉字」断言抓不到，只有裸码负断言能钉住）；
**I18N-18**——主题导入失败清单的 en 译文面
（`errors.highlight.theme-type-invalid` 码译文；失败清单落 note 的 **title 属性**载体，
可见文本只给「已导入 N 个，失败 M 个」计数——故「无汉字」判据走属性面）。
**I18N-23**——挂载面板**探测面**的 en 译文面（`mounts.probe.*` 族 + `mounts.state.probeFailed*`）：
直连挂载行「测试」探测失败后的三承载面——回显 `.vv-mm-probe`（role=status）、
常驻状态徽标 `.vv-mm-state-badge`（可见文本 + aria-label）、行内详情块
`.vv-error-card--inline` 及其复制钮 `.vv-error-action`；载体 = 域内 S3 mock 恒 500
（探测失败），判定 = 逐字节 en 目录值 + 显示面/属性面双扫描零汉字 + 裸码不上屏
（明细见 §3.8）。
**I18N-22**（既有实现、本批补录域文档）——en locale 直连族错误英文渲染：GitLab 直连挂载清单层 401 → 有码错误 `git.auth-failed-gitlab` → 探测回显 `.vv-mm-probe` 逐字节 `Connection failed: GitLab request failed: HTTP 401 (authentication failed: check token validity and access scope)` + 状态栏历史探针含 `Failed to load source …` + 零汉字 + 裸码负断言。
**I18N-24**（2026-12-21 真实资源补强批）——en 下**动态设置错误面**无汉字：字体 404 错误行（`.vv-settings-font-failed` / `.vv-settings-font-errmsg` 含 `Font download failed` + `404`）与 Open VSX 404 错误 note（`.vv-settings-note` 含 `Open VSX install failed` + `HTTP 404`，title 属性载体）显示面/属性面双扫描零汉字、无 `errors.*` 裸码。

**I18N-25**（2026-12-23 残余收口批 Task 19）——en 动态设置态补全六面（T-I18N5 残余，I18N-24 只锚其中两面）：① 图标导入错误（json 无同批字体 → note title 失败清单逐字节 en 目录值）；② OVX 安装成功提示（mock 全链 → note 逐字节 en 计数文案）；③ 关于构建链接 aria（en 目录插值值逐字节等值）；④ 字体删除确认（`window.confirm` message 逐字节）；⑤ 字体 loadState 徽标（css 源 404 → `Load failed`）；⑥ 存储清除确认（alertdialog aria + 后果文案 en 目录值）。

- 来源 spec/plan：spec
  `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.4
  （I18N-06/07/08 · en locale chrome 面；§3.2 M1 范围切分、§3.1 用户裁决 7）+ plan
  `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 25
  （口径经 §0 修订 #4 / #16 两次订正：**13 组逐组扫 + `renderers` 组跳过**）。2026-11-21
  补：渲染器 label 族键化 → `renderers` 组纳入扫描面（**14 组逐组扫**），并补 I18N-09/10
  两个载体把错误卡族扫描面扩到**降级卡 {mode}** 与**动作钮渲染器 label**两处真实暴露面。
- 现状脚本：`apps/web/e2e/b-i18n-locale.spec.ts`（本域专属文件）。
- **编号段**：`I18N-`（i18n 基建既有段，I18N-01~05 此前无域文档——本域一并收册）。
- 与既有覆盖的分工（不重复）：
  - I18N-01~05：**locale 切换管线**（默认 zh-CN / 切 en 即时翻英 / reload 持久化 /
    切回 zh-CN / 减少动效三态）——本域的前半段；
  - I18N-06~08：**en locale 下的文案面**（设置中心十四组 / 融合菜单 + tab 管理面板 /
    错误卡）——本域的后半段，与前半段同文件续编（不新起 spec 文件）；
  - I18N-09~10：**错误卡族的两处真实暴露面**（降级卡的视图标签 {mode} / 动作钮上的
    渲染器 label）——I18N-08 的载体（截断 SVG）不含这两处，单靠它断言「错误卡族已
    i18n 化」是**覆盖面失真**（扫描面够不着 → 恒绿）；本轮把两处键化后补两个载体
    （降级卡 / 带渲染器 label 动作钮的错误卡）把扫描面真正扩上去。

### 1.1 链路源码锚

> 本表锚点**有机检面**：`apps/web/src/lib/e2eDocAnchors.test.ts`（按语义反查行号锚——代码移位
> 即红；文档锚集与守卫期望表互为穷举，登记面与守卫面不得脱节）。

| 面 | 锚 |
| --- | --- |
| locale 状态与 `t()` | `apps/web/src/lib/i18n/index.svelte.ts`（响应式 `t()`，`$state` locale 镜像）；`apps/web/src/lib/i18n/core.ts`（纯 `translate`） |
| 设置中心分组注册表 | `apps/web/src/lib/SettingsCenter.svelte:70-84`（十四组，组名走 `t('settings.nav.*')`——**挂载期取值**，会话中切语言组名不就地重渲）；`:385-387`（左导航按钮挂 `data-gid={g.id}`——稳定标识符，非显示用途） |
| 设置中心节容器 | `apps/web/src/lib/SettingsCenter.svelte:436`（`<Section draft={draft} touch={touch} />`——同刻只挂载活动组一节）；各节组件自身渲染 `<section class="vv-sc-section">` |
| 融合菜单浮层 | `apps/web/src/lib/TabBarMenu.svelte:257`（`.vv-tbmenu-pop`）；`:273-283`（工作区子项 + `.vv-tbmenu-sub` 就地手风琴） |
| 工作区名承载 | `apps/web/src/lib/WorkspaceList.svelte:91`（`.vv-ws-name`，菜单侧）、`apps/web/src/lib/WorkspaceTabsPanel.svelte:217`（`.vv-wspanel-gname`，面板侧）；`apps/web/src/lib/workspaceStore.ts:18`（默认工作区名 = `默认`，**数据值恒 zh**，D8 审计裁决） |
| tab 管理面板 | `apps/web/src/lib/AppShell.svelte:1500-1504`（`Alt+W` → `wsPanelOpen` 切换，按 `e.code === 'KeyW'` 判定）；`apps/web/src/lib/WorkspaceTabsPanel.svelte:187`（`.vv-wspanel` 根） |
| 错误卡（core） | `packages/vviewer-core/src/dispatch/errorRenderer.ts:136-162`（`buildErrorCard`：标题 / detail / meta 三行 + 动作钮盒）、`:165-176`（`showErrorCard`）、`:195-212`（`errorRenderer` 渲染面：meta 行三片段；行号为 2026-11-28 L1 Task 8 复核——label 键化登记注释三处扩行整移，基线漂移一并订正）；`packages/vviewer-core/src/dispatch/dispatcher.ts:278/283/289/292/295`（失败卡的四个动作：重试 / 以 X 打开 / 以纯文本打开 / 以 hex 打开）、`:627`（渲染失败落卡） |
| 错误卡 i18n 注入 | `apps/web/src/lib/viewer.ts:127-134`（core 错误卡族八缝：标题 / meta 三片段 / 重试 / 以 X 打开 / 以纯文本打开 / 以 hex 打开——选路失败 detail 两缝已废除（2026-11-28 Task 3/M23：产出只喂 throw），该面改挂 dispatch 域码经有码缝求值）、`:116`（`setRenderFailedText`）、`:162-163`（markdown 降级卡；行号为 2026-11-28 L1 Task 12 复核——Task 9/10/11/12 四批 UI 文案注入段置入致整移，基线漂移一并订正）；包内缝定义见 `packages/vviewer-core/src/dispatch/errorRenderer.ts:28-134` |
| 错误卡文案目录 | `apps/web/src/lib/i18n/catalogs/en/errors.ts:13-21`（`errors.card.*`；原 `errors.route.*` 两键随 seam 废除移除，选路失败面键改落文件尾 `errors.dispatch.*` 域段）、`:66-78`（`errors.media.*` 域段——L6 Task 6：`errors.card.mediaDecodeFailed/svgParseFailed` 两键随 M23 seam 废除删除改挂 `errors.media.decode-failed/svg-parse-failed`，五档播放映射改码落 `errors.media.err-*`；L1 closure Task 11 T6 carry：`errors.card.localHlsUnsupported` 随静态缝废除删除改挂 `errors.media.local-hls-unsupported`） |
| 「打开方式」组的渲染器 label | `apps/web/src/lib/settings/RenderersSection.svelte:33-34`（`t('settings.renderers.builtinOption', { label: f.owner.label })` + `{a.label}`）；label 现由目录派生：`apps/web/src/lib/rendererLabels.ts`（内置渲染器 → `get label()` getter 读 `viewer.renderer.*`）+ `apps/web/src/lib/foreignRenderers.ts`（foreign 组 → 既有 `FOREIGN_LABEL_KEYS`）；包内 label 字面量（`packages/vviewer-render-text/src/code/index.ts` 的 `'代码/文本'`、`packages/vviewer-render-doc/src/docx.ts` 的 `'Word 文档（简化视图）'` 等）保留为**包独立消费的缺省** |
| 降级卡的视图标签 {mode} | 包内只传稳定标识：`packages/vviewer-render-text/src/code/index.ts`（`DegradedViewMode = 'source' \| 'plainText'`）+ `packages/vviewer-render-text/src/html.ts`（`mode: 'source'`）；显示词派生：`apps/web/src/lib/degradedViewLabels.ts`（→ `errors.card.viewSource` / `errors.card.viewPlainText`），注入点 `apps/web/src/lib/viewer.ts`（`setDegradedCardDetailText`） |
| en 目录里的中文专名 | `apps/web/src/lib/i18n/catalogs/en/settings.ts:192`（`settings.language.zhCN` = `简体中文`）、`:248`（`settings.fonts.preset.microsoftYaHei` = `微软雅黑 Microsoft YaHei`）、`:251`（`settings.fonts.preset.sourceHanSans` = `思源黑体 Source Han Sans`）；`apps/web/src/lib/fontPresets.ts:77`（`霞鹜文楷 LXGW WenKai`） |
| theme 校验族失败清单（I18N-18） | 校验序（码上行）`packages/vviewer-highlight/src/vscode.ts:94`（`themeValidateFailure('highlight.theme-type-invalid')`）；码单源 `packages/vviewer-highlight/src/errors.ts`；消费面 `apps/web/src/lib/vsixImport.ts:166`（`errors.push(\`${displayName}: ${codedTextOf(v.reason, v.params)}\`)`）；求值 `apps/web/src/lib/codedErrors.ts:36`（`codedTextOf` → `errors.<code>` 目录译文，键缺回落码本体）；呈现面 `apps/web/src/lib/settings/AppearanceSection.svelte:480`（`.vv-settings-note` 的 **title 属性** = `importErrors.join('\n')`——可见文本只有计数文案）；en 译文 `apps/web/src/lib/i18n/catalogs/en/errors.ts:302`（`errors.highlight.theme-type-invalid` = `type must be dark/light/hc-black/hc-light, got {type}`） |
| 本轮新扫描面（L1 族③④ UI 文案缝，I18N-11..17） | hex：`packages/vviewer-render-binary/src/hex.ts:873`（`setHexUiTexts`）；pdf/xlsx/pptx：`packages/vviewer-render-doc/src/pdf.ts:189`（`setPdfUiTexts`）/ `packages/vviewer-render-doc/src/xlsx.ts:42`（`setXlsxUiTexts`）/ `packages/vviewer-render-doc/src/pptx.ts:41`（`setPptxUiTexts`）；jsonl/切钮：`packages/vviewer-render-text/src/jsonl/index.ts:172`（`setJsonlUiTexts`）/ `packages/vviewer-render-text/src/html.ts:50`（`setHtmlViewToggleLabel`）+ `:62`（`setHtmlFrameTitle`）/ `packages/vviewer-render-text/src/diagramFile.ts:260`（`setDiagramViewToggleLabel`）；code 超限提示条（I18N-17）：`packages/vviewer-render-text/src/code/uiTexts.ts:59`（`setCodeUiTexts`，七键单缝）+ 消费点 `packages/vviewer-render-text/src/code/renderCodeWindowed.ts:149/153`（streamLimit/lazy 两分支）+ `packages/vviewer-render-text/src/code/renderCode.ts:112-115`（全量路径 plain/lazy 分支）；markdown（copy/切钮/外域媒体/懒加载/导出 TOC）：`packages/vviewer-markdown/src/pipeline.ts:153`（`setMarkdownUiTexts`）；灯箱 aria：`packages/vviewer-lightbox/src/lightbox.ts:114`（`setLightboxUiTexts`）；外域拦截 title：`packages/vviewer-sanitize/src/sanitize.ts:128`（`blockedExternalImageTitle`）；av 面码化见「错误卡文案目录」行的 `errors.media.*` 域段；code 七键中 e2e 未扫的四键豁免登记见 §2.2 |

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；断言面 = 设置中心节 DOM / 融合菜单浮层 DOM /
tab 管理面板 DOM / 错误卡 DOM / hex·pdf·xlsx·pptx·jsonl·html·diagram·markdown·灯箱渲染器
DOM（I18N-11..15）+ code 超限提示条（I18N-17）+ av 错误卡（I18N-16）+ 挂载面板探测面
（I18N-23）——本域 L1 收官批扩面；**零外网**（失败渲染载体为
页内构造的字节；I18N-15 外域域名走 route mock 回空体、I18N-10 断外网、I18N-23 的 S3 mock
走 route 拦截恒 500）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| I18N-01 | 默认态（无 localStorage 残留） | 开设置中心 → 切到「语言与辅助功能」组 | ① `html[lang]="zh-CN"`；② 节内「界面语言」「减少动效」两控件可见；③ 「界面语言」值 = `zh-CN`、「减少动效」值 = `system`（DEFAULTS 口径） |
| I18N-02 | 默认态 | 同 I18N-01 → 「界面语言」选 `en` → 应用 | ① 同面板内标签**就地翻英**（`Interface language` / `Reduce motion` 可见——响应式 `t()`）；② `html[lang]="en"` |
| I18N-03 | 默认态 | 同 I18N-02 → 关闭 → **reload** → 重开设置中心 | ① 启动接线恢复 `html[lang]="en"`；② 组名随持久化 locale 翻英（`Language & accessibility`）；③ 「Interface language」值 = `en` |
| I18N-04 | 默认态 | 切 en → 关 → 重开 → 切回 `zh-CN` → 应用 | ① 标签复原中文；② `html[lang]="zh-CN"`；③ 再开面板组名复原中文（挂载期 `t()` 随当前 locale） |
| I18N-05 | 默认态 | 「减少动效」依次选 `on` / `off` / `system` → 每次应用 | ① `on`/`off` 显式打标 `html[data-reduce-motion]`；② `system` **移除**该属性（CSS media 块承接） |
| I18N-06 | 切 en（设置中心 UI 管线）→ **关闭并重开面板**（组名是挂载期取值，spec E11） | 按 `data-gid` 逐个点开**十四组**（含「打开方式」组——渲染器 label 族已键化） | 每组 `.vv-sc-section` 的显示面**零汉字行**（元素级白名单除外，见 §3.2）；「打开方式」组另断言候选 label 取 en 目录值（防空断言） |
| I18N-07 | 切 en | ① 打开融合菜单 → 读 `.vv-tbmenu-pop`；② 依次展开「Workspace / Open / Theme」三个就地手风琴子菜单各读一遍；③ `Alt+W` 开 tab 管理面板 → 读 `.vv-wspanel` | ①②③ 三处显示面**零汉字行**（元素级白名单除外） |
| I18N-08 | 切 en | 打开**失败渲染**载体（截断 SVG → `sanitizeSvg` 解析失败 → dispatcher 级错误卡） | ① `.vv-error-card` 可见；② 标题非空（防空断言）；③ 卡片整面（标题 / detail / meta / 动作钮）**零汉字行** |
| I18N-09 | 切 en | 打开**超大 .html**（页内构造 >20MB → html 渲染器降级为源码视图 + 降级卡） | ① `.vv-error-card.vv-oversize-card` 可见；② 标题非空；③ 卡片整面**零汉字行**；④ detail 含 `degraded to source view`（{mode} 代入英文显示词） |
| I18N-10 | 切 en + **断外网**（仅放行预览服务器） | 打开**伪 ZIP 的 .docx**（默认所有者 foreign-word 取不到 CDN 资产 → 渲染失败 → dispatcher 级错误卡；同扩展名候选 = core docx） | ① `.vv-error-card` 可见；② 标题非空；③ 动作钮「Open as Word document (simplified view)」逐字节（渲染器 label 取 en 目录值）；④ 卡片整面**零汉字行** |
| I18N-11 | 切 en | 打开 `samples/m4/sample.bin`（.bin → hex 渲染器） | ① `.vv-hex` 可见且状态行非空（防空断言）；② goto/search 两输入框 placeholder 逐字节取 en 目录值（`Go to (0x10 or 16)` / `Search (hex or text)`）；③ 显示面（`cjkLines`）+ 属性面（`cjkAttrLines`，placeholder/aria-label/title）**双扫描零汉字** |
| I18N-12 | 切 en | 打开 `samples/m4/sample.pdf`（真 PDF 结构） | ① `.vv-pdf-toolbar` 可见；② 页码指示含 `Page 1 / `（en 目录值，防空断言）；③ 显示面 + 属性面（缩放 aria/适配 title）**双扫描零汉字** |
| I18N-13 | 切 en + **office 默认渲染器 seed**（localStorage `rendererDefaults`，t-media 同款——内置默认已改 file-viewer 桥接） | 单次注入并打开 `sample-large.xlsx`（单 sheet 250 行 > 200 上限 → 截断条必现）与 `sample.pptx` | ① xlsx 截断条含 `rows total, showing first`（en 目录值）；② xlsx 显示面零汉字（白名单 = 数据表体 `.vv-xlsx-sheet table` + sheet 名页签 `.vv-xlsx-tab`——样例单元格/页签名是**数据值**）；③ pptx notice 含 `Text outline view`；④ pptx 显示面零汉字（白名单 = `.vv-pptx-slides` 数据域） |
| I18N-14 | 切 en | 单次注入三件文本载体并依次打开：① jsonl（4 短行 + 坏 JSON 70KB 长行 + pretty>40 行合法行）② `.html`（含外域 img）③ `flow.mermaid` 夹具 | ① jsonl：状态条含 `5 lines in total`、`Parse failed` 与 `Line too long` 双徽标各 1、`Expand all` 钮，显示面 + 属性面（status title）零汉字；② html：切钮 `Render`/`Source` 逐字节、iframe title = `page.html render preview`、显示面 + 属性面零汉字；③ frameLocator 显式正断拦截 img title = `External image blocked: media.example.com`（srcdoc 内部不在父页扫描面）；④ diagram：切钮同键表逐字节、显示面零汉字（该渲染器无属性承载面，不跑属性面） |
| I18N-15 | 切 en + **SW 阻断**（`serviceWorkers: 'block'`，防 SW fetch 绕过 route 真实 DNS）+ 外域域名 route mock | md 载体（代码块 + mermaid 图 + 相对链接像素图 + 外域 mp4 图片语法）+ 像素图同目录注入；末尾切 auto 档（设置中心 Markdown 组）开 `clip2.md` | ① copy 徽标 title = `Click to copy code`、切钮 `Source`、AV 占位钮 `Load video` + aria `Load video: media.example.com`（en 目录值）；② 显示面 + 属性面零汉字；③ 放行后 video title 继承占位拦截提示 `External image blocked: media.example.com`（title 继承语义）；④ 灯箱：count = `1/2`（img + mermaid svg 入列，5-4 契约）、6 个控制钮 aria 全英文、属性面零汉字；⑤ 导出 HTML 含 `Table of contents` 且剥 `<style>` 后全文零汉字（导出 CSS 注释是包内固定中文、非显示面）；⑥ auto 档载体 video title = `External media: media.example.com (click to play to start the request)`（applyExternalMediaGuard 面，src 在场路径） |
| I18N-16 | 切 en（不断外网：artplayer/hls.js 是 npm 依赖 bundle 内联） | 单次注入并依次打开伪 `.m3u8` 与伪 `.flv` | ① 本地 HLS 守卫卡（BUG-01 直抛 `media.local-hls-unsupported`）含 `Playing local HLS (m3u8) files is not supported`，卡片整面零汉字；② 伪 flv → video error 面（BUG-54）错误卡含 `MEDIA_ERR_SRC_NOT_SUPPORTED`，整面零汉字。ArtPlayer notice 面（族③缝①）在本环境不可达（触发条件 = loader 装配同步 throw：chromium 恒支持 MSE、依赖内联）——av.test.ts 单测兜底，见 §2.2 |
| I18N-17 | 切 en（用例级 120s 预算：21MB 页内构造 + 窗口首屏） | 页内构造 21MB `.js`（>HLJS_MAX_BYTES=20MB、≤PLAIN_MAX_BYTES=200MB → strategy='lazy'；I18N-09 openBigText 同款行结构化语料，t-hl HL-07 同形态） | ① `.vv-code-oversize-card` 可见（横幅常驻非一次性 toast）；② title 取 en 目录值 `text.code.lazyNotice`（含 `20MB`（{mb} 代入）与 `lazy highlighting`）；③ 横幅整面零汉字。setCodeUiTexts 七键中其余四键豁免登记见 §2.2 |
| I18N-21 | 切 en | 同 I18N-08 载体（截断 SVG → `sanitizeSvg` 解析失败 → dispatcher 级错误卡） | ① `.vv-error-card` 可见 + `.vv-error-actions` 在场 + **动作钮恰三支**（防空断言：动作面为空则「无汉字」恒真）；② 三钮逐字节 `Retry` / `Open as plain text` / `Open as hex`（en 目录 `errors.card.retry` / `errors.card.openAsPlainText` / `errors.card.openAsHex`）；③ detail 含 `SVG parsing failed`（有码 `media.svg-parse-failed` 经 `errors.media.svg-parse-failed` 求值——正断译文在场）；④ 卡面不含裸码（`errors.card.*` 键形态与 `media.svg-parse-failed` 码本体均不上屏）；⑤ 整卡零汉字 |
| I18N-18 | 切 en（切完**重开面板**——组名是挂载期取值，组定位走 `data-gid="appearance"` 稳定标识符） | 设置中心「外观」组 → 颜色主题 file input（`accept=".json,.vsix"`）导入内存构造的非法主题 JSON（`type='neon'`，name/colors 合法 → 失败点唯一落在 type 白名单） | ① `.vv-settings-note` 可见 + 可见文本逐字节 `Imported 0, 1 failed`（en 目录 `settings.appearance.importedPartial`）；② 失败清单落 note 的 **title 属性**，逐字节含 `type must be dark/light/hc-black/hc-light, got neon`（en 目录 `errors.highlight.theme-type-invalid`；前缀 `neon.json: ` = 文件名）；③ 标题与可见文本均不含裸码 `highlight.theme-type-invalid`；④ 外观组**属性面**（placeholder/aria-label/title）零汉字 |
| I18N-20 | 切 en（无服务器 → 全局搜索走**纯前端 grep 通道**；焦点须不在输入域——AppShell 键位分派在 `inField` 判定之后） | 注入含 `.txt` 的本地文件夹（core 的文本扩展名白名单含 txt → grep 本地扫描真读到文件行）→ `Ctrl+Shift+F` 开全局搜索面板 → 正则开关（按钮字面量 `.*` 非翻译锚）→ 查询填非法正则 `[` | ① **正向基线**（防空）：合法查询 `i18nneedle` 出结果分组恰 1 条且路径逐字节 `notes.txt`——证明夹具真被 grep 扫到（否则「报错」可能只是「没扫到文件」）；② 正则开关 `title` 逐字节 `Regular expression`（en 目录 `search.regexTitle`）+ 大小写开关 `title` 逐字节 `Match case`，aria-pressed `false`→`true` 且大小写开关不受影响（钉死「点的确是正则开关」）；③ 状态行 `.vv-gsearch-status` 逐字节含 `Invalid regular expression: [`（en 目录 `errors.search.invalid-regex` = `Invalid regular expression: {query}`，{query} 代入用户原始输入）；④ 状态行文本非空（防空：扫描面为空则「无汉字」恒真）；⑤ 状态行不含裸码 `search.invalid-regex`（码上行后未接翻译缝即为此 ASCII 裸码形态——**「无汉字」断言抓不到，只有本条能钉住**）；⑥ 与 `No results`（`search.noResults` 的 en 值）互斥；⑦ 状态行**显示面零汉字**；⑧ 错误路径清空上轮结果（旧命中不留屏） |
| I18N-23 | 切 en（挂载面板的组名/按钮文案亦随 locale 变——面板本身是挂载期挂载的组件，切 en 后**重开面板**即见英文） | 融合菜单「Mounts」条目开挂载面板 → 新增直连 S3 挂载（端点指向**域内 S3 mock**（端口 9163，ListObjectsV2 恒 500）→ 保存）→ 行内「测试」→ 探测失败 | ① **正向基线**（防空）：`.vv-mm-probe`（role=status）在场且非空；② 回显逐字节含 `Connection failed: S3 request failed: HTTP 500`（en 目录 `mounts.probe.fail` = `Connection failed: {error}`；`{error}` = `errors.s3.http-failed` 的 en 译文 `{label} request failed: HTTP {status}{detail}`）；③ 常驻状态徽标 `.vv-mm-state-badge` 可见文本逐字节 `Test failed`（en 目录 `mounts.state.probeFailed`）+ aria-label 逐字节 `Mount "FailBucket": Test failed, click for details`（en 目录 `mounts.state.probeFailedAria`——a11y 基线 A6：可见文本 ⊂ 可访问名）+ 默认收起态 `aria-expanded="false"`；④ 点徽标 → 行内详情块 `.vv-error-card--inline` 展开（落在 `.vv-mm-item` 内，非浮层）+ `aria-expanded="true"`；⑤ 详情句式逐字节 `Mount "FailBucket" failed its latest test: S3 request failed: HTTP 500`（en 目录 `mounts.probe.failedDetail`）；⑥ 复制钮 `.vv-error-action` 恰一支且逐字节 `Copy details`（en 目录 `mounts.probe.detailCopy`）；⑦ **零汉字**：回显面 + 详情块显示面（`cjkLines`）+ 挂载行属性面（`cjkAttrLines`：徽标 aria-label + 挂载名 title）双扫描；⑧ 负断言：挂载行不含裸码 `s3.http-failed` 与 `errors.*` / `mounts.probe.*` / `mounts.state.*` 键形态 |
| I18N-19 | 切 en | 注入 ZipCrypto 混合包（明文条目 `plain/open.txt` + 加密条目 `secret/locked.txt`，traditional PKWARE；base64 内联常量，域内副本自备——spec 之间不得互相 import）→ 打开 → 归档面板 `.vv-archive` 展开 `secret/` → 点 `locked.txt`（带 `🔒` 标记）→ 归档条目读取失败 | ① **正向基线**（防空）：`.vv-archive` 可见 + `secret/` 目录行可见 + 加密条目行可见且含 `🔒`；② 错误卡 `.vv-error-card` 可见 + `.vv-error-detail` **非空**（防空：扫描面为空则「零汉字」恒真）；③ detail 逐字节含 `Encryption not supported for preview`（en 目录 `errors.archive.entry-encrypted` = `Encryption not supported for preview: this entry is encrypted`）——**逐字节断的是「逐条拦截」而非「整包拒绝」**（整包拒绝的 detail 是 jszip 原文 `Encrypted zip are not supported`，非码化、非本译文 → 断言即红）；④ detail 不含裸码 `archive.entry-encrypted`（码上行后未接翻译缝即为此 ASCII 裸码形态——**「无汉字」断言抓不到，只有本条能钉住**）；⑤ 整卡零汉字 |
| I18N-22 | 切 en（先经 `switchToEnglish`）；域内 GitLab mock（`https://gitlab.test`）：项目探测 200（id=7）、commit 探测 200、**清单层恒 401**；`installStatusHistoryProbe` 录制状态栏历史 | 融合菜单「Mounts」开挂载面板 → 新增直连 GitLab 挂载（endpoint gitlab.test、repo `grp/rp`、ref main）→ 行内「Test」→ 点「Open」并 Esc 关面板 | ① 防空正向前置：`.vv-mm-probe` 可见且非空；② 回显逐字节含 `Connection failed: GitLab request failed: HTTP 401 (authentication failed: check token validity and access scope)`；③ 回显显示面零汉字、无 `git.auth-failed-gitlab` 码本体、无 `errors.git.` 键形态；④ 状态栏历史曾出现 `Failed to load source <label>: GitLab request failed: HTTP 401 (authentication failed: check token validity and access scope)` 且零汉字、无裸码；⑤ 挂载行不含 `errors.*` 键形态 |
| I18N-24 | 切 en；`page.route` 对 `**/fonts.mock/**` 与 `**/open-vsx.org/**` 返回 404（CORS + text/plain），SW block | 设置中心字体组：填 `https://fonts.mock/missing.woff2` 提交 → 断言错误行；外观组：Open VSX 颜色表单填 `pub.none` 提交 → 断言 note | ① 字体错误行 `.vv-settings-font-failed` 可见、`.vv-settings-font-errmsg` 非空且含 `Font download failed` / `404`；显示面 `cjkLines` 与属性面 `cjkAttrLines` 零汉字、文本无 `errors.` 裸码；② OVX note 可见非空且含 `Open VSX install failed` / `HTTP 404`；显示面零汉字、note 根节点 `title` 属性非空且零汉字且无 `errors.` 裸码 |
| I18N-25 · 外观组三面 | 切 en；SW block；`**/open-vsx.org/**` mock 三端点（元数据带版本端点 + manifest + jszip vsix，`b-openvsx.spec.ts` iconVsix 同构、本文件内独立副本） | 外观组（data-gid 定位——组名挂载期翻英）：图标导入 input 传**无同批字体**的 json → 断失败 note；Open VSX 图标表单填 `pub.i18n-icons` 安装 → 断成功 note；关于组读构建块三外链 `aria-label` | ① 图标导入错误：note 逐字 `Imported 0, 1 failed` + title 逐字节 `lone.json: missing font file m.woff (icon theme fonts must be provided together), skipped`（直读 .json 通道 displayName = 文件名）——title 零汉字、无 `vsix.` 裸码；② OVX 成功：note 逐字节 `Installed 1 themes from Open VSX`、显示面零汉字、**失败清单 title 随成功摘除**；③ 构建 aria 逐字节 `Commit abc1234` / `Release v9.9.9-e2e` / `(source) v9.9.9-e2e`（en 目录插值值）+ 关于组属性面零汉字 |
| I18N-25 · 字体与存储组三面 | 切 en；`**/cdn.jsdelivr.net/**` 全域 404（css 预设与切片统一拒，不硬编码具体 URL） | 字体组（data-gid）：Noto Serif SC 预设 jsdelivr 钮 → 断 loadState 徽标；行删除钮（dialog accept）→ 断 confirm 文案；存储组（data-gid）：Web fonts 行 Purge → 断 alertdialog aria + 后果文案 | ④ 删除确认 `window.confirm` message 逐字节 `Delete web font "Noto Serif SC"?`（en 目录 `settings.fonts.deleteConfirm`）、接受后行移除；⑤ loadState 徽标 `.vv-settings-font-status` 逐字含 `Load failed`（css load/error 异步回写）——**零汉字判据只扫徽标**（行内样张文本 `AaBbYyZz…永江流千里…` 是刻意的字形数据面、locale 无关，不入扫描面）；⑥ 存储确认 alertdialog aria 逐字节 `Confirm Delete web fonts`（`Confirm {label}` 插值）+ 后果文案含 `fall back to the default font stack` + 显示面零汉字 + 容器根 aria 零汉字（cjkAttrLines 不含根节点，显式读属性补判） |

### 2.1 恒真性自查（每条断言对应的「产品改动会打红」）

I18N-01~05 的翻红路径见各用例断言本身（值 / 属性 / 文案三类，改任一即红）。I18N-06~08 是
**扫描型断言**（"显示面零汉字"），恒真风险最高——必须逐条给出「什么改动会打红」：

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| I18N-06 十四组逐组扫描 | 任一组的节内容里出现中文文案（漏翻的 `t()` 键、硬编码字面量、拼错的目录键）→ 该组红。**新增分组不会自动让本用例红**——e2e 期望清单 `SETTINGS_GROUP_IDS` 是独立常量（产品加组时它不变 → 仍扫 14 组）；先红的是设置中心域的组序守恒断言（SC-20/21：产品 `data-gid` 序列 ≠ 期望清单），人工同步该清单后本用例才纳入新组 |
| I18N-06「打开方式」组正断言 | 该组下拉的候选渲染器 label 回退成包内中文（label 族键化回退 / 目录键漏注入）→ 选项文本不含 `Word document (simplified view)` → 红 |
| I18N-06 白名单按元素选择器排除 | 白名单元素被挪位/改类名（如 `.vv-settings-preset-name` → 别的类）→ 该元素里的中文重新进扫描面 → 红；白名单元素**新增**中文内容（如给字体预设卡加中文说明）→ 仍被排除（白名单是元素级，不是内容级） |
| I18N-07 菜单首层 + 三个子菜单 | 任一菜单条目回退中文（`t()` 键漏翻 / 硬编码）→ 红；子菜单漏扫（只扫首层）→ 新增子项的中文不被发现（**本用例逐个展开三个子菜单**，覆盖子项文案） |
| I18N-07 tab 管理面板 | 面板 chrome（搜索框 placeholder / 关闭钮 aria / 空态引导 / 「＋ 添加来源」）回退中文 → 红；面板里的工作区名是数据值（白名单）→ 不误报 |
| I18N-08 错误卡整面无汉字 | 错误卡任一格（标题 / detail / meta 行 / 动作钮文案）回退中文 → 红——这正是本轮「包内中文提 i18n」的产品语义守卫 |
| I18N-09 降级卡整面无汉字 + detail 含英文 {mode} | 降级视图标签回退成包内中文（包内传中文标签 / 显示词漏注入 / 目录键错拼）→ 卡片含汉字且 detail 缺 `degraded to source view` → 红 |
| I18N-10 动作钮渲染器 label 逐字节 + 卡片整面无汉字 | 候选渲染器 label 回退成包内中文（label 族键化回退 / 目录键漏注入）→ 动作钮文本 ≠ `Open as Word document (simplified view)` 且卡片含汉字 → 红 |
| I18N-06/07 扫描面非空前置（防空断言） | 扫描面退化为空（容器没渲染出来 / 文本全被白名单摘除 / `innerText` 取空）→ `cjkLines()` 抛错 → 用例红。**此前** `expect(hits).toEqual([])` 在空扫描面上恒绿（I18N-08 有 `.vv-error-title` 非空前置，06/07 无——口径不一） |
| I18N-11 hex placeholder/aria 逐字节 | T9 注入缝回退包内中文缺省 / 目录键漏注入 → placeholder ≠ `Go to (0x10 or 16)`（属性面 cjkAttrLines 抓到汉字或正断言失配）→ 红 |
| I18N-12 pdf 页码指示 + 工具条 aria | T10 缝回退中文 → 页码指示含汉字行 / 属性面命中 → 红 |
| I18N-13 office 截断条 + notice | T10 缝回退中文 → 截断条（不在白名单）含汉字 → 红；截断条未上屏（触发条件破坏）→ toContainText 前置超时 → 红 |
| I18N-14 jsonl 徽标/切钮/iframe title | T11 缝回退中文 → 徽标文本、切钮文本、iframe title 属性任一含汉字 → 红；装置阈值档位破坏（长行 <64KB / pretty ≤40 行）→ 对应正断言超时 → 红 |
| I18N-15 markdown 六面 | T12 缝回退中文 → copy title/切钮/占位钮/aria/灯箱 aria/导出 TOC 标题任一含汉字或失配 → 红；导出产物出现非 CSS 注释的中文（漏翻 `md.ui.*`）→ 剥 style 后 HAN 命中 → 红 |
| I18N-16 av 错误卡族 | av 域码译文回退中文（`errors.media.*` 注入缺失）→ 守卫卡/伪流卡含汉字 → 红 |
| I18N-17 code 超限提示条 | T11 缝回退包内中文缺省 / 目录键漏注入（`text.code.lazyNotice`）→ 横幅 title 含汉字或不含 `lazy highlighting` → 红；横幅承载元素挪位/改类名（`.vv-code-oversize-card`）→ 扫描面空 → `cjkLines()` 抛错 → 红；触发档位破坏（>20MB 不再出横幅）→ toContainText 前置超时 → 红 |
| I18N-21 动作钮逐字节三键 + detail 译文 + 裸码负断言 | 三钮任一文案回退（`errors.card.retry` / `openAsPlainText` / `openAsHex` 漏注入 → 落包内英文缺省，**逐字节文本相同 → 不红**）——故本用例的真实红点是：locale 未真切 en（仍 zh → 钮文案为「重试/以纯文本打开/以 hex 打开」）→ 逐字节失配 → 红；按钮集合变化（code/hex 渲染器未注册 → 少钮；多出候选渲染器 → 多钮）→ 计数断言红；detail 未求值（裸码 `media.svg-parse-failed` 上屏）→ 正断失配 + 负断言红；键形态 `errors.card.*` 裸键上屏 → 负断言红 |
| I18N-18 主题导入失败清单（属性面） | ① locale 未真切 en（`codedTextOf` 按 `errors.highlight.theme-type-invalid` 求值 zh 译文 → 「type 须为 …，收到 neon」）→ title 逐字节失配 → 红；② 该码在 en 目录缺失（`codedTextOf` 回落**码本体** `highlight.theme-type-invalid`）→ 逐字节失配 + 裸码负断言双红；③ 失败清单改挂可见文本 / 改类名（`.vv-settings-note` → 别处）→ note 定位失败 → 红；④ 校验 reason 顺序改（name/type/colors 校验序变化 → 失败点不唯一落在 type）→ title 文案换 → 逐字节失配 → 红；⑤ 属性面（title/aria-label/placeholder）回退中文 → `cjkAttrLines()` 命中 → 红；⑥ 属性面退化为空（note 的 title 移除且外观组无其它三属性元素）→ `cjkAttrLines()` 抛错 → 红（防空断言） |
| I18N-11..15 属性面非空前置（防空断言） | 容器内一个 placeholder/aria-label/title 属性都没有 → `cjkAttrLines()` 抛错 → 用例红（属性面退化为空的恒真防护）；无属性承载面的容器（diagram 视图）不跑属性面（跑即恒真） |
| I18N-20 全局搜索非法正则状态行 | ① locale 未真切 en（`codedMessageOf` 按 `errors.search.invalid-regex` 求值 zh 译文 → 「无效正则表达式: [」）→ 逐字节失配 + 「无汉字」命中 → 红；② 该码在 en 目录缺失（`codedMessageOf` 回落 **message 兜底** = 码本体 `search.invalid-regex`）→ 逐字节失配 + 裸码负断言双红；③ 码上行后折叠面扩帧失效（router 不再穿透 code/params → 面板拿不到码 → 落 `search.failed` 或 `Error` 文本）→ 逐字节失配 → 红；④ core 不再抛有码错误（非法正则被吞成空结果 → 状态行落 `No results`）→ 逐字节失配 + 互斥断言双红；⑤ 触发档位破坏（core 的 `matchRanges` 不再对非法正则构造 `RegExp` → 不抛错）→ 同 ④ → 红；⑥ 承载面改类名（`.vv-gsearch-status` → 别处）→ 定位失败 → 红；⑦ 开关点错（点到大小写开关而非正则开关）→ 非法正则不生效 → 状态行落 `No results` → 逐字节失配 + 互斥断言红；⑧ 状态行退化为空 → 防空断言（文本非空）红；⑨ 状态行回退中文 → `cjkLines()` 命中 → 红 |
| I18N-23 挂载探测面 + 行内详情块 + 复制钮 | ① locale 未真切 en（徽标落 zh「测试失败」、回显落「连接失败：」、详情落「挂载「FailBucket」最近一次测试失败：」、复制钮落「复制详情」）→ 四处逐字节失配 + 「无汉字」命中 → 红；② `mounts.probe.failedDetail` / `mounts.probe.fail` / `mounts.probe.detailCopy` / `mounts.state.probeFailed*` 任一键在 en 目录缺失或错拼 → `lookupMessage` 静默回落 zh-CN → 逐字节失配 → 红；③ 错误码 `s3.http-failed` 在 en 目录缺失（`codedMessageOf` 回落 **message 兜底** = 码本体）→ 回显/详情含 ASCII 裸码 → 裸码负断言红（**「无汉字」抓不到**——码本体是 ASCII）；④ 探测未触发（行内「测试」点错/按钮改文案）→ `.vv-mm-probe` 不在场 → 防空断言（可见 + 非空）红；⑤ 留痕未落盘（`persistRowProbe` 断链）→ 状态列不回 error 态 → 徽标定位失败 → 红；⑥ 详情块改宿主（移出 `.vv-mm-item` → 浮层）→ 归属断言红；⑦ 详情块退化为空（detail 面无文本）→ 防空断言红；⑧ 复制钮文案回退中文（`mounts.probe.detailCopy` 未接缝）→ 逐字节失配 + 「无汉字」命中 → 红；⑨ 回显/详情/属性面任一回退中文 → `cjkLines()` / `cjkAttrLines()` 命中 → 红；⑩ 属性面退化为空（徽标 aria-label 与挂载名 title 同时消失）→ `cjkAttrLines()` 抛错 → 红 |
| I18N-19 归档加密条目错误面 | ① locale 未真切 en（`codedMessageOf` 按 `errors.archive.entry-encrypted` 求值 zh 译文 → 「加密不支持…」）→ 逐字节失配 + 「零汉字」命中 → 红；② 该码在 en 目录缺失（回落 **message 兜底** = 码本体 `archive.entry-encrypted`）→ 逐字节失配 + 裸码负断言双红；③ 归档渲染器不再逐条拦截加密条目（改整包拒绝 → detail 落 jszip 原文 `Encrypted zip are not supported`）→ 逐字节失配 → 红；④ 错误卡不渲染（`showErrorCard` 路径断）→ detail 定位失败 → 红；⑤ 承载元素改类名（`.vv-error-detail` → 别处）→ 定位失败 → 红；⑥ detail 退化为空 → 防空断言（文本非空）红；⑦ 归档面板/条目树不渲染（`.vv-archive` 或 `🔒` 标记缺）→ 正向基线断言红 |

**翻红路径实测**（2026-11-21，本机注入探针跑 `.temp/i18n-probe/probe3.spec.ts`，不入库）：

| 注入点 | 期望 | 实测 |
| --- | --- | --- |
| 设置中心「外观」组内 `.vv-settings-label` | 抓到 | ✅ 抓到 `["中文注入探针"]` |
| 字体组白名单元素 `.vv-settings-preset-name` | 排除 | ✅ 零命中 |
| 字体组**非**白名单元素 `.vv-settings-label` | 抓到 | ✅ 抓到 |
| 语言组白名单 `option[value="zh-CN"]` | 排除 | ✅ 零命中 |
| 语言组**非**白名单 `<option>`（减少动效下拉的第二项） | 抓到 | ✅ 抓到 |
| 菜单白名单 `.vv-ws-name` | 排除 | ✅ 零命中 |
| 菜单条目 `.vv-tbmenu-item` | 抓到 | ✅ 抓到 |
| 错误卡 `.vv-error-detail` | 抓到 | ✅ 抓到 |
| 扫描面为空（空容器 / 容器文本全被白名单摘除） | 抛错（防空断言生效，用例红） | ✅ 抛错 |

（基线态各注入点均为零命中 → 断言非恒真，且白名单**不是**"全排除"式的空断言。）

### 2.2 e2e 不可达面登记（I18N-16 av 面 + I18N-17 code 缝豁免键）

**av 面（I18N-16）**：ArtPlayer notice 面（族③缝① `streamLoaderFailedNoticeText`，loader
装配失败 → `art.notice.show`）在 e2e 环境**不可达**：触发条件是 loader 装配路径**同步
throw**——hls.js / mpegts.js 动态 import 失败（依赖 bundle 内联，恒可加载）或 MSE 不支持
（chromium 恒支持）。运行期清单/分片加载失败走 `Hls.Events.ERROR` → `hlsFatalDecision`
（notice 不参与），本地 `.m3u8` 则在播放器装配前被 BUG-01 守卫直抛（dispatcher 错误卡，
I18N-16 ①）。该句式由包内单测 `packages/vviewer-render-media/test/av.test.ts` ①段机检
兜底——非 e2e 缺口，登记防「扫描面缺口被误读为已覆盖」。同理，伪 `.flv` 的实测失败面是
video 元素 error 事件（BUG-54 统一错误卡）而非 mpegts 运行期 fatal 句式
（`av.fatal.mpegts`，需真流媒体运行期错误）——后者同由 av.test.ts 兜底。

**code 缝豁免键（I18N-17，`setCodeUiTexts` 七键中 e2e 未扫的四键）**：

| 键 | 触发条件 | 豁免理由 | 兜底 |
| --- | --- | --- | --- |
| `plainNotice` | renderCode **全量路径** >PLAIN_MAX_BYTES=200MB | 非 ctx 全量路径 e2e 不可达（t-hl HL-07 同结论：本地 store 走窗口面，>20MB 即 lazy；resolveStrategy 档位由单测锁） | `code.test.ts`（档位）+ `uiTexts.test.ts`（缝级） |
| `streamLimitNotice` | >STREAM_MAX_BYTES=512MB | 页内构造 512MB 内存不可行（I18N-09/17 的 21MB 构造量级已是实测上限）；且该键在 e2e 可观测前提（512MB 文件）本身超出 e2e 环境承载 | `uiTexts.test.ts`（缝级） |
| `scanPercent` / `scanKb` / `scanHitsSuffix` | 搜索后台扫描进度条（in-file-search 扫描期） | **转瞬态**（扫描完成即撤，静态扫描面抓不住稳定呈现窗口；命中后缀还需构造命中集） | `uiTexts.test.ts`（缝级） |
| `errorMetaName` | code 渲染**显式 remote chunk 失败**路径（`renderCode.ts:375/:565`、`renderCodeWindowed.ts:459/:635` 的 showErrorCard meta 行）且 `opts.ext` 缺省 | 双条件叠加：需 remote store + chunk 显式失败注入（fake server 断流装置）+ 无扩展名 code 文件路由，本地渲染无失败面 | `uiTexts.test.ts:130`（缺省英文回读）+ zh 注入镜像 |

（`uiTexts.test.ts` 是缝级机检：zh getter 注入 + 缺省英文回读逐键断言——键面回退包内
中文缺省时 e2e 扫描面抓不到的键，由该层兜「值正确性」，e2e 层豁免只豁「可达性」。）

## 3. 验收行为

### 3.1 本轮 i18n 化的面 = 错误卡族 + 渲染器 label 族（其余包内中文见遗留 L1）

spec §3.2 **M1** 范围切分：本轮**只收错误卡族**（会出现在 `.vv-error-card` 里的包内中文：
标题 / detail / meta 行片段 / 动作钮文案），**不含**：

| 遗留族 | 例子 | 处置 |
| --- | --- | --- |
| **L1-a 渲染器 label 族** | `'代码/文本'` / `'Word 文档（简化视图）'` / `'PowerPoint（文本提纲）'` / `'Excel 表格（简化视图）'` / core `errorRenderer.label` = `'错误'`（9 个包） | **本轮已键化**（见下「L1-a 收口」）：内置渲染器 label 经 `rendererLabels.ts` 派生（zh 值与包内字面量逐字节等价、en 值给英文）；包内字面量保留为**包独立消费的缺省**（不删中文硬编码是包侧中立缺省纪律，非显示面欠账）。core `errorRenderer.label`（`'错误'`）未进注册表 → 不上屏（`ViewerPane` 按 `registry.byId('error')` 取不到 → 指示器隐藏） |
| L1-b hex / jsonl / pdf / office / media 的内部 UI 族 | 各包自己的控件与徽标文案 | **本轮已键化**（见下「L1-b 收口」，2026-11-28 L1 收官批 Task 9–12） |
| L1-c core remote / compute 的错误 message 族 | 网络与计算链的运行期 message | **已收口**（见下「L1-c/L1-d 收口」） |
| L1-d 高亮链 message 族 | computeResult 兜底 / highlightClient | **已收口**（见下「L1-c/L1-d 收口」） |

**L1-a 收口（2026-11-21）**：错误卡动作钮的 `{label}` 此前代入包内中文（en locale 渲染成
「Open as Word 文档（简化视图）」中英混排），且「打开方式」组恒含包内中文 → 该组被跳过
（§3.2）。现按 `FOREIGN_LABEL_KEYS` 先例把内置渲染器 label **键化**（`get label()`
getter 读目录 → 读取时刻求值，locale 切换即生效）：内置 9 条（code / html / image /
av / docx / xlsx / pptx / hex / archive）→ `viewer.renderer.*`；foreign 20 组沿用既有
`FOREIGN_LABEL_KEYS`。**故 I18N-06 的「打开方式」组本轮起纳入扫描面**（§3.2 未扫组清空）。

**L1-b 收口（2026-11-28 L1 收官批）**：hex（T9 `setHexUiTexts`）/ pdf·xlsx·pptx（T10
`setPdfUiTexts` 等三缝）/ jsonl 卡·code 横幅·html/diagram 切钮·沙箱 iframe title（T11
稳定标识缝）/ markdown 组件（T12 `setMarkdownUiTexts`：copy 徽标、图源切钮、外域媒体
title、懒加载占位、导出 TOC 标题）/ 灯箱控制钮 aria / sanitize 外域拦截 title / av
notice·fatal 句式——包内缺省改**英文** + 双端（apps/web / apps/vscode）注入 zh/en 目录值
（zh 值与被替换中文字面量逐字节等价，zh 渲染零变化）。**故 I18N-11..15 与 I18N-17 的扫描面就是这批
键化的 DOM 暴露面**（显示面 `cjkLines` + 属性面 `cjkAttrLines` 双扫描）。

**L1-c/L1-d 收口（L1/L2 批次，2026-12-22 复核）**：core 的网络与计算链、高亮链运行期
message 已全量 **codedError 化**——`tree/remote.ts` 抛 `treeError`、`compute/*.ts`
（`compute/remote.ts`/`compute/search.ts`/`compute/router.ts`）抛
`computeError`/`searchError`/码折叠帧，用户文案一律走双端 catalogs
`errors.<domain>.<code>` 键（core 零 i18n 依赖，`errors.ts` 只产码不持文案）。2026-12-22
复核实据：`vviewer-core` 生产代码（注释除外）唯一中文字面量为
`dispatch/errorRenderer.ts` 的 `errorRenderer.label = '错误'`——core 注册表缺省值，
不上屏（`registry.byId('error')` 取不到 → 指示器隐藏，L1-a 行已记；L2 门禁行级豁免在
案）；`apps/web/src/lib/highlightClient.ts` 零中文 message（高亮失败面全走有码错误/
hljs 降级）。即 core 侧已无真实用户可见中文运行时文案，两族「遗留」定级失效。

**故 I18N-06/07/08/09/10 的断言必须限定在「已 i18n 化的面」**：错误卡族已 i18n 化（core /
render-text / markdown / render-media 四个包的注入缝 + apps/web 与 apps/vscode 双端注入），
其余族仍在包内 → 若把断言扩到包内中文族，必红。本域 §3.2 的「未扫组」与 §3.3 的白名单
就是这条边界的落点。

### 3.2 未扫组登记（I18N-06：十四组逐组扫 + 未扫组清空）

**本轮未扫组 = 空**（`UNSCANNED_GROUP_IDS` 空集，见用例常量）：「打开方式」组
（`data-gid=renderers`）曾因**包内渲染器 label 族**（`'代码/文本'` /
`'Word 文档（简化视图）'` 等）被跳过——该组下拉直接渲染这些 label（`RenderersSection.svelte:33`
的 `t('settings.renderers.builtinOption', { label: f.owner.label })` 与 `:34` 的 `{a.label}`），
en locale 下恒含汉字。**渲染器 label 族键化后（§3.1「L1-a 收口」）该组已无包内中文 →
纳入扫描面**；用例内另加正断言（候选 label 取 en 目录值）防空断言。

| 未扫组 | 理由 | 遗留编号 |
| --- | --- | --- |
| （无） | 「打开方式」组已随 L1-a 键化纳入扫描面（14 组逐组扫） | — |

- **跳过不是白名单糊弄**：白名单是**元素选择器级**的排除（§3.3），整组跳过在此**显式登记**
  （未扫组 + 理由 + 遗留编号），域文档与用例注释双处留痕；本轮未扫组为空集（键化后
  「打开方式」组已可扫）。
- 口径统一为 **14 组**（原 13 组 + 「打开方式」组随 L1-a 键化纳入）。用例内以
  `expect(SCANNED_GROUP_IDS).toHaveLength(14)` 把口径钉死。
- 期望组清单**独立于产品实现**：`apps/web/e2e/settings-groups.ts` 的 `SETTINGS_GROUP_IDS`
  （Task 19 产物，与产品 `data-gid` 一一对应、无重复无缺漏）→ 新增/删除/换序分组必红
  （人工同步点，不静默漂移）。

### 3.3 CJK 判定与元素级白名单

**判定口径**：**汉字**（Unicode 表意文字：CJK 统一表意文字 + 扩展 A + 兼容表意文字，
`U+3400–U+4DBF` / `U+4E00–U+9FFF` / `U+F900–U+FAFF`）。**不含**全角标点与符号——
en 目录的合法文案用 `＋`（新建工作区 / 添加来源）、`…`（自定义…）、`·`（错误卡 meta 行
分隔符）等符号，把它们算作「CJK」即误报。本用例守的是**中文文案残留**，不是符号集。

**扫描面**：容器的 `innerText` 的行——`innerText` 只含**渲染出的文本**，不含 `<style>`
内容（样式表文本非显示面）、不含隐藏元素文本。I18N-11..15 新面追加**属性面**扫描
（`cjkAttrLines`：容器的 `placeholder` / `aria-label` / `title` 属性值）——hex placeholder、
pdf 工具条 aria、沙箱 iframe title、md copy 徽标 title、懒加载 aria 这批本轮键化面**不上
显示面**，只有读属性才可观测；属性面同判据（同 `HAN` 正则）、同防空断言纪律（容器内一
个三属性行都没有时抛错）。数据值不构成汉字源：本域各装置的文件名 / 域名 / md 数据均为
英文自造（工作区名类**数据值白名单**口径见 §3.3 元素级白名单；I18N-13 的样例数据面 =
`.vv-xlsx-sheet table` 表体 + sheet 名页签 + `.vv-pptx-slides` 幻灯片域）。

**防空断言（扫描面非空）**：摘除白名单后扫描面**无非空行**时，`cjkLines()` **抛错**
（用例红）——「无汉字」只在扫描面确非空时才成立；扫描面退化为空（容器没渲染出来 /
文本全被白名单摘除 / `innerText` 取空）时若仍返回「无命中」，该断言就是**恒绿**的
空断言（设计稿 `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md`
§2.3 明禁）。I18N-08/09/10 另有元素级前置（`.vv-error-title` 非空断言），本条是
**全扫描面通用**的兜底。

**白名单 = 元素选择器**（不做字符串黑名单：文案改字即漂移，字符串黑名单会静默失配）。
实现：白名单元素先从 DOM **摘除**、读完 `innerText` 再**原位复位**（逆序复位保原序）。
摘除而非 `display:none`：`<option>` 的 `display:none` **不影响** `select.innerText`
（Chromium 实测：`select.innerText` 恒含全部 option 文本），而白名单里恰有 option。
摘除范围 = 容器的**后代**（`querySelectorAll`）——容器自身不在摘除集内（扫描面选取
时避开白名单元素本身即可）。

| 扫描面 | 白名单选择器 | 原文 | 为什么允许中文 |
| --- | --- | --- | --- |
| 设置中心「语言与辅助功能」组 | `option[value="zh-CN"]` | `简体中文` | **语言专名**：用户在语言列表里找的正是「简体中文」这个专名（en 目录 `settings.language.zhCN` 的设计值，`catalogs/en/settings.ts:192`） |
| 设置中心「字体」组 | `select option` | `微软雅黑 Microsoft YaHei` / `思源黑体 Source Han Sans` | 两个字体族下拉的选项 = **字体族枚举**；族名是字体产品专名（含 CJK 的 family 名按 D8 审计数据值裁决保留原文，`apps/web/src/lib/fonts.ts:10`） |
| 设置中心「字体」组 | `.vv-settings-preset-name` | `霞鹜文楷 LXGW WenKai` | 网络字体**预设卡的产品名**（双语并列保留原文，`apps/web/src/lib/fontPresets.ts:77`） |
| 设置中心「字体」组 | `.vv-settings-font-sample` | `永江流千里` | 字体**样张**（`FONT_SPECIMEN`，`apps/web/src/lib/fonts.ts:64`）= 字体渲染预览的**固定样本数据**（en 态同样要展示 CJK 字形效果，非翻译文案）；设计稿 §8.4 白名单表明列该项 → 白名单按表逐条对齐。落点三处：`FontsSection.svelte:365` / `:405`（槽位落「自定义…」态时的样张行）+ `:513`（管理列表行）；默认态（前两处 `{#if uiCustomMode}` / `{#if codeCustomMode}` 未成立、管理列表无记录）不渲染 → 当前态不误报，但白名单不依赖该巧合 |
| 融合菜单 `.vv-tbmenu-pop` | `.vv-ws-name` | `默认` | 工作区名是**数据值**（会话快照持久化，恒 zh 值不随 locale 变——`apps/web/src/lib/workspaceStore.ts:18` 的 D8 审计裁决） |
| tab 管理面板 `.vv-wspanel` | `.vv-wspanel-gname` | `默认` | 同上（工作区名的面板侧承载） |
| 错误卡 `.vv-error-card` | （无） | — | 错误卡族已全量 i18n 化 → 本面**不留白名单**：任何中文残留都该红 |

**未列入白名单但已知的中文数据值**（默认会话下不出现在上述扫描面，故不构成误报；一旦
出现在扫描面需补白名单条目）：

| 值 | 落点 | 说明 |
| --- | --- | --- |
| `· 根N/…`（`apps/web/src/lib/openFlow.svelte.ts:325`） | 直连远端根的 storeLabel（树源标签 / 状态条 / 工作区面板的路径行） | **标识串非显示文案**（D8 审计裁决：locale 化会使同一 rootIndex/basePath 派生不同 storeId → SSE 双流/双树行/快照恢复链 storeLabel 回环断裂）；默认会话无直连挂载 → 不在扫描面 |

### 3.4 错误卡族的载体选择与边界（I18N-08/09/10）

- **I18N-08 载体 = 截断 SVG**（`makeBrokenSvgBytes`：`<svg xmlns=…>` 开头 + 0x78 填充 → 根元素未闭合 →
  `sanitizeSvg` 的 `DOMParser` 解析得 `parsererror` → 抛错 → **dispatcher 级错误卡**）：
  标题 + detail + meta 行 + **动作钮三支**（重试 / 以纯文本打开 / 以 hex 打开）。
- **`.svg` 只被一个渲染器认领**（`packages/vviewer-render-media/src/image.ts:319` 的
  `extensions: [… 'svg']`）→ 该卡**不出现**「以 <渲染器 label> 打开」动作——**扫描面够不着
  渲染器 label 族**（这正是本轮补 I18N-10 的原因：I18N-08 单独跑无法证明
  「错误卡族已 i18n 化」——动作钮的 `{label}` 面恒绿）。
- **I18N-09 载体 = 超大 .html**（页内构造 21MB > `MARKUP_MAX_BYTES`=20MB → html 渲染器
  跳过净化管线、降级为源码视图 + 降级卡）→ 覆盖**降级卡 detail 句式里的 {mode}**
  （降级视图标签——此前包内传中文标签，en locale 混排成「degraded to 源码 view」）。
  页内构造而非经 evaluate 传字节：20MB 数组序列化过桥极慢；内容按行结构化（降级源码面
  走 code 渲染器懒高亮路径，单行长文本不友好）。
- **I18N-10 载体 = 伪 ZIP 的 .docx + 断外网**（`page.route` 拦截非预览服务器请求 →
  file-viewer 桥接渲染器取不到 CDN 资产 → 渲染失败 → dispatcher 级错误卡）：`.docx` 的
  候选渲染器含 **core docx**（`altExtensions: ['docx']`）→ 卡片出现「以 <渲染器 label>
  打开」动作钮 → 覆盖 I18N-08 够不着的**渲染器 label 族**面。断外网是**去外网依赖**
  （本域外网依赖恒零），不引新依赖。
- **错误卡 meta 行含文件名**：meta 行 = `文件名 · 扩展名片段 [· 二进制标记]` → 载体文件名用
  ASCII（`broken.svg` / `big.html` / `broken.docx`），文件名若含中文属**数据值**（非文案）。
- **I18N-21 的动作钮集合 = 恰三支**（`dispatcher.ts:283-311` `buildRenderErrorActions`
  的生成逻辑，`.svg` 载体）：① `Retry`（渲染失败卡的「重试」**恒在**）；② `Open as plain
  text`（需 `registry.byId('code')` 命中——apps/web 恒注册 code 渲染器）；③ `Open as hex`
  （需 `registry.byId('hex')` 命中**且**失败渲染器非 hex——此载体失败者是 image）。
  **不含**「以 `<渲染器 label>` 打开」支：`.svg` 只被 image 认领（无 altExtensions 声明
  svg）且失败者即它本身 → 同扩展名候选循环里被跳过（与 I18N-10 的 `.docx` 载体对照）。
  三钮顺序 = 重试 → 候选（无）→ 纯文本 → hex（纯文本支排前因 head 全 ASCII →
  `looksTextual` 判文本，`dispatcher.ts:302-310` 的动态排序）。

### 3.5 E11 前置：切 en 后必须关闭并重开面板

设置中心**组名是挂载期取值**（`SettingsCenter.svelte:70-84` 的 `t('settings.nav.*')` 在
`groups` 常量初始化时求值）→ 会话中切语言，组名**不就地重渲**；节内容模板里的 `t()` 才是
响应式的。故 I18N-06 的前置是「切 en → 关闭面板 → **重开**」——重开时组名随当前 locale 翻英。
（I18N-03 已有同款前置：`reload` 后重开面板才见英文组名。）

### 3.6 断言不弱化语义

- 本域**不改产品**即成立：I18N-06/07/08/09/10 断言的是「en locale 下显示面无中文」
  这一**期望**，不是现状锚。Task 21~24 已把错误卡族提 i18n（包内英文缺省 +
  `setXxxText(getter|null)` 注入缝 + apps/web 与 apps/vscode 双端注入），本域是那批改动的
  **消费面守卫**。
- 若将来任何一处回退成中文（漏翻键、硬编码、包内默认值漏注入），本域即红——**红即修产品**，
  不是回退断言。

### 3.7 全局搜索非法正则状态行（I18N-20）的链路与载体边界

**链路**（源码核实，逐环）：

1. **抛码**：`packages/vviewer-core/src/compute/search.ts:97` —— `matchRanges` 在 regex 档
   用 `new RegExp(query, ...)` 构造；构造失败 → `searchError('search.invalid-regex', { query })`
   （**有码**错误，`params.query` = 用户原始输入）。
2. **折叠面扩帧**：`packages/vviewer-core/src/compute/router.ts:117` —— `codedFrameOf` 把
   `code`/`params` 原样挂到失败帧（无码错误两字段缺省，消费面回落 message 原逻辑）。
3. **重抛**：`apps/web/src/lib/globalSearch.ts:275` —— `runGlobalSearch` 造带码 Error 抛出。
4. **求值**：`apps/web/src/lib/codedErrors.ts:18` —— `codedMessageOf` → `errors.<code>` 目录
   译文（**键缺回落 message = 码本体**——即 `search.invalid-regex` 裸码字面）。
5. **呈现面**：`apps/web/src/lib/GlobalSearchPanel.svelte:255` —— `.vv-gsearch-status` 状态行
   的 `{status}` 槽；正则开关在 `:249-253`（`button.vv-gsearch-btn[aria-pressed]` +
   `title={t('search.regexTitle')}`）。
6. **en 目录值**：`apps/web/src/lib/i18n/catalogs/en/errors.ts:201` ——
   `errors.search.invalid-regex` = `Invalid regular expression: {query}`（{query} 代入用户
   原始输入 → 逐字节 `Invalid regular expression: [`）。

**载体边界**：

- **纯前端 grep 通道**：本用例无服务器连接 → router 判 `local` → `grepStoreLocal` 逐行
  `matchRanges`。远程通道（服务器 ripgrep）的非法正则由服务端处理，不经本链路。
- **夹具须含 .txt 内容**：非法正则只在 `grepStoreLocal` 真扫到**文本扩展名白名单**文件的行时
  触发 `matchRanges` 的构造失败（core 的 `TEXT_EXTS` 含 `txt`）。空文件夹 / 非文本扩展名
  → 不进该分支 → 状态行落「无结果」而非错误文案。
- **面板须真开**：`Ctrl+Shift+F` 的键位分派在 AppShell 的 `inField` 判定**之后**（焦点落在
  输入域时被吞）→ 用例先显式 `blur` 归位焦点再按键。
- **与 zh 侧同链路的用例分工**：CMP-13（`b-compute-global-search-pureweb.spec.ts`）钉 zh
  译文逐字节；I18N-20 钉 en 侧零汉字 + 裸码不上屏。**「无汉字」断言单独不足以钉住本面**——
  码本体 `search.invalid-regex` 是 ASCII（无汉字），翻译缝失效时「无汉字」仍恒绿 → 只有
  裸码负断言（+ 逐字节 en 译文正断）能钉住。

### 3.8 挂载面板探测面（I18N-23）的链路与载体边界

**链路**（源码核实，逐环）：

1. **触发**：直连挂载行的「测试」动作 → `MountsManager.svelte` 的 `testRow`（行内
   `rowProbes` 组件内存态 + 落盘 `persistRowProbe`）。
2. **探测**：`probeRecord` → `probeWith` → core 直连 S3 store 的 `listChildren('')` →
   ListObjectsV2 请求 → 本域 S3 mock 恒 500 → `ensureOk` 抛**有码**错误
   `s3.http-failed`（params = `{label:'S3', status:500, detail:' boom'}`）。
3. **求值**：`codedMessageOf` → `errors.s3.http-failed` 目录值（en =
   `'{label} request failed: HTTP {status}{detail}'`；**键缺回落 message = 码本体**——
   与 I18N-20 同款兜底口径，裸码负断言即为此设）。
4. **回显面**：`formatProbeResult` → 目录键 `mounts.probe.fail`（en =
   `'Connection failed: {error}'`）→ `.vv-mm-probe`（`role="status"`，会话内回显面，
   面板一关即失）。
5. **常驻留痕**：落盘 `lastProbe.ok===false` → 直连行状态列 error 态 →
   `.vv-mm-state-badge`（可见文本 `mounts.state.probeFailed` = `'Test failed'`；
   `aria-label` `mounts.state.probeFailedAria` =
   `'Mount "{label}": Test failed, click for details'`——a11y 基线 A6：可见文本 ⊂
   可访问名）。
6. **行内详情块**：点状态徽标 → `.vv-error-card--inline`（落在 `.vv-mm-item` 内，
   非浮层）→ detail 面 `mounts.probe.failedDetail`（en =
   `'Mount "{label}" failed its latest test: {message}'`）+ 复制钮 `.vv-error-action`
   （`mounts.probe.detailCopy` = `'Copy details'`；反馈态 `mounts.probe.detailCopied` /
   `detailCopyFailed` = `'Copied'` / `'Copy failed'`）。

**en 目录值逐字节对照**（`apps/web/src/lib/i18n/catalogs/en/mounts.ts`；zh 侧同名键在
`catalogs/zh-CN/mounts.ts`，zh 值含汉字 → locale 未真切 en 时「无汉字」断言即红）：

| 目录键 | en 值 | 承载面 |
| --- | --- | --- |
| `mounts.probe.fail` | `Connection failed: {error}` | `.vv-mm-probe` |
| `mounts.probe.failedDetail` | `Mount "{label}" failed its latest test: {message}` | 详情块 `.vv-error-detail` |
| `mounts.probe.detailCopy` | `Copy details` | 复制钮 `.vv-error-action` |
| `mounts.probe.detailCopied` | `Copied` | 复制钮反馈态（**本用例不断**——属 MMX-20 zh 侧职责） |
| `mounts.probe.detailCopyFailed` | `Copy failed` | 同上 |
| `mounts.state.probeFailed` | `Test failed` | 状态徽标可见文本 |
| `mounts.state.probeFailedAria` | `Mount "{label}": Test failed, click for details` | 状态徽标 aria-label |
| `errors.s3.http-failed` | `{label} request failed: HTTP {status}{detail}` | 回显与详情块的 `{error}` / `{message}` 槽 |

**载体边界**：

- **零外网**：探测目标端点指向**域内 S3 mock**（端口 9163，`page.route` 拦截该端口的
  全部请求；OPTIONS 预检单独放行 CORS 头，实质请求恒 500）——不连任何真实主机。
- **须为直连挂载**：只有 `kind === 'direct'` 的行才有「测试」动作与探测回显；代理挂载
  无此面。
- **path-style 寻址**：表单默认勾选 path-style（`emptyDraft` 的 `pathStyle: true`）——
  IP 型 endpoint 在虚拟主机寻址下会被 `s3.virtual-host-ip` 提前拦截（请求根本发不出，
  错误面不同），故本载体必须走 path-style（默认值即满足）。
- **挂载名取 ASCII**：`FailBucket`——挂载名是**数据值**，但它进详情句式与徽标
  aria-label 两个**文案面**，故取 ASCII 以免「零汉字」判据被数据值污染。

**与 MMX-20（zh 侧同面）的分工**：MMX-20 钉 zh 侧行内详情块 + 复制钮反馈链
（「复制详情 → 已复制 → 1.5s 复原 → clipboard 不可用 → 复制失败」）；I18N-23 只钉
en 侧**零汉字 + 逐字节 + 裸码不上屏**，**不断反馈态**——同一断言面不在两个用例重复断言。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-i18n-locale.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名） |
| project | `chromium` + `mobile`（375×667）**双 project 全跑**（无 desktop-only skip） |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；playwright config 的 `webServer` 自动拉起 `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`） |
| 外网依赖 | **零**（失败渲染载体为页内构造字节，不读仓库样例文件；I18N-10 额外拦截非预览服务器请求；I18N-23 的 S3 mock 为 `page.route` 拦截——不连任何真实主机） |
| 桌面跳过 | 无（26 个场景编号在 chromium 与 mobile 双 project 同参执行；I18N-22/24/25 取证见本表新增行） |
| 用例时限 | 走 playwright 缺省 30s；错误卡出现等待 20s（降级卡/断网载体 60s；I18N-23 用例级 120s——建挂载 + 探测 + 留痕落盘 + 详情展开） |

### 4.2 夹具与 mock 数据

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| 截断 SVG 字节 | 256B：`<svg xmlns="http://www.w3.org/2000/svg">\n` + 0x78 填充（根元素未闭合）→ `sanitizeSvg` 解析失败 | I18N-08 / I18N-21 |
| 超大 HTML 字节 | **页内构造** 21MB（> `MARKUP_MAX_BYTES` 20MB），每 40 字节一行 → html 渲染器降级为源码视图 + 降级卡 | I18N-09 |
| 伪 ZIP 的 .docx | 8B：`50 4b 03 04 00 00 00 00` → 选路到 foreign-word（.docx 默认所有者）→ 渲染失败 → 错误卡 + core docx 候选动作钮 | I18N-10 |
| 非法主题 JSON | **内存构造**（`setInputFiles` 传 buffer，非仓库样例文件）：`{ name: 'Neon', type: 'neon', colors: { 'editor.background': '#101010' } }` → `validateVscodeTheme` 校验序 name → type → colors，失败点唯一落在 type 白名单（`type` 须 ∈ dark/light/hc-black/hc-light）→ 失败清单一条。文件名 `neon.json`（ASCII，且是失败清单的行前缀——`{displayName}: {译文}` 形态） | I18N-18 |
| 本地 .txt 文件夹 | **页内构造**（`openDirMany` → `__vvOpenDirImpl` 钩子）：`notes.txt`，内容 `i18nneedle alpha\nbeta\n`（ASCII；`.txt` 在 core 的 `TEXT_EXTS` 文本扩展名白名单内 → grep 本地扫描真读到文件行 → 非法正则在 `matchRanges` 触发）。**须含内容**：空文件夹不进 `matchRanges` 分支 → 非法正则不抛错，状态行会落「No results」 | I18N-20 |
| 目录注入 | `__vvOpenDirImpl` 页内钩子（`apps/web/src/lib/openFlow.svelte.ts:385`）注入文件（webkitRelativePath 首段 = `i18n`）→ 树行点击打开 | I18N-08/09/10 |
| 外网拦截 | `page.route('**/*')`：非 `http://127.0.0.1:4173` 的请求一律 abort（桥接渲染器的 CDN 资产取不到 → 渲染必失败） | I18N-10 |
| S3 mock（域内副本） | `page.route` 拦截端口 **9163** 的全部请求：OPTIONS 预检放行（CORS 头 + `access-control-allow-headers` 含 `authorization` 等 SigV4 头），实质请求恒 **500**（body `boom`）→ 直连挂载探测必失败且错误体可断言。**域内副本自备**：spec 之间不得互相 import（eslint `no-restricted-imports` 拦 spec 文件通配） | I18N-23 |
| 直连挂载记录 | **页内构造**（挂载面板表单）：显示名 `FailBucket`（ASCII）、endpoint `http://127.0.0.1:9163`、bucket `bkt`、凭据 `AK`/`SK`、path-style 寻址（表单缺省勾选） | I18N-23 |
| locale 切换 | 设置中心 UI 管线：「语言与辅助功能」组下拉选 `en` → 「应用」→ 落盘（`saveSettings` 订阅链） | I18N-06/07/08/09/10 |

### 4.3 边界与注意事项

1. **断言只覆盖「已 i18n 化的面」**：本轮 i18n 化面 = **错误卡族 + 渲染器 label 族**
   （§3.1）；其余包内中文族（hex·jsonl·pdf·office·media 内部 UI / core remote·compute
   message / 高亮链 message）仍属遗留 L1 → 断言不得扩到那些面。
2. **`renderers` 组本轮起纳入扫描面**（§3.2）：渲染器 label 族键化后该组无包内中文 →
   十四组逐组扫（未扫组为空集）。
3. **CJK 判定只算汉字**：全角符号（`＋` / `…` / `·`）是 en 目录的合法文案用字，算进来即误报。
4. **白名单按元素选择器、不按字符串**：字符串黑名单会随文案改字静默失配（→ 假绿）。
5. **`<option>` 白名单必须摘除而非隐藏**：Chromium 的 `select.innerText` 恒含全部 option
   文本，`display:none` 不生效（实测）。
6. **切换语言后要重开设置中心**：组名是挂载期取值（§3.5）。
7. **错误卡载体文件名用 ASCII**：meta 行含文件名（数据值）。
8. **`Alt+W` 前焦点须不在输入域**：AppShell 的按键分派在 `inField` 判定之后（`AppShell.svelte:1500-1504` 的 Alt+W 分派块，处于 `:1466-1480` 的 `inField` 统一判定之后；2026-12-23 终审重钉——旧锚 `:1402-1405` 实指 KeyZ zen 分支〔`inField` 判定**之前**的组合键放行先例块〕，语义相反；§4.3 不在 e2eDocAnchors 守卫范围〔守卫只覆盖 §1.1〕故静默漂移）
   → 用例在关菜单后直接按 `Alt+W`（焦点在 body / 触发钮）。
9. **域文档与用例注释双处登记未扫组**：域文档 §3.2 + 用例内 `UNSCANNED_GROUP_IDS` 常量与
   注释——避免口径再次漂移（plan §0 修订 #16 的教训：正文三处口径曾不一致）。
