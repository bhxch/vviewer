# i18n 语言与 chrome 面域（语言切换管线 + en locale 无汉字扫描）— e2e 场景（I18N-01~08）

## 1. 目的与来源

本域钉 **i18n 的「行为面」**：locale 切换管线（默认态 → 切 en → 持久化 → 切回），
以及 **en locale 下 chrome 容器不得残留中文**（I18N-06/07/08）。后者是 2026-11-20/21
e2e 缺陷收官批 **P3 组一** 的收口项（用户裁决 7「I18N-08 en locale 错误卡的中文 → 包内中文提 i18n」）。

- 来源 spec/plan：spec
  `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.4
  （I18N-06/07/08 · en locale chrome 面；§3.2 M1 范围切分、§3.1 用户裁决 7）+ plan
  `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 25
  （口径经 §0 修订 #4 / #16 两次订正：**13 组逐组扫 + `renderers` 组跳过**）。
- 现状脚本：`apps/web/e2e/b-i18n-locale.spec.ts`（本域专属文件）。
- **编号段**：`I18N-`（i18n 基建既有段，I18N-01~05 此前无域文档——本域一并收册）。
- 与既有覆盖的分工（不重复）：
  - I18N-01~05：**locale 切换管线**（默认 zh-CN / 切 en 即时翻英 / reload 持久化 /
    切回 zh-CN / 减少动效三态）——本域的前半段；
  - I18N-06~08：**en locale 下的文案面**（设置中心 13 组 / 融合菜单 + tab 管理面板 /
    错误卡）——本域的后半段，与前半段同文件续编（不新起 spec 文件）。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| locale 状态与 `t()` | `apps/web/src/lib/i18n/index.svelte`（响应式 `t()`，`$state` locale 镜像）；`apps/web/src/lib/i18n/core.ts`（纯 `translate`） |
| 设置中心分组注册表 | `apps/web/src/lib/SettingsCenter.svelte:70-84`（十四组，组名走 `t('settings.nav.*')`——**挂载期取值**，会话中切语言组名不就地重渲）；`:385-387`（左导航按钮挂 `data-gid={g.id}`——稳定标识符，非显示用途） |
| 设置中心节容器 | `apps/web/src/lib/SettingsCenter.svelte:437`（`<Section draft={draft} touch={touch} />`——同刻只挂载活动组一节）；各节组件自身渲染 `<section class="vv-sc-section">` |
| 融合菜单浮层 | `apps/web/src/lib/TabBarMenu.svelte:257`（`.vv-tbmenu-pop`）；`:273-283`（工作区子项 + `.vv-tbmenu-sub` 就地手风琴） |
| 工作区名承载 | `apps/web/src/lib/WorkspaceList.svelte:91`（`.vv-ws-name`，菜单侧）、`apps/web/src/lib/WorkspaceTabsPanel.svelte:218`（`.vv-wspanel-gname`，面板侧）；`apps/web/src/lib/workspaceStore.ts:18`（默认工作区名 = `默认`，**数据值恒 zh**，D8 审计裁决） |
| tab 管理面板 | `apps/web/src/lib/AppShell.svelte:1407-1411`（`Alt+W` → `wsPanelOpen` 切换，按 `e.code === 'KeyW'` 判定）；`apps/web/src/lib/WorkspaceTabsPanel.svelte:187`（`.vv-wspanel` 根） |
| 错误卡（core） | `packages/vviewer-core/src/dispatch/errorRenderer.ts:133-159`（`buildErrorCard`：标题 / detail / meta 三行 + 动作钮盒）、`:162-173`（`showErrorCard`）、`:192-206`（`errorRenderer` 渲染面：meta 行三片段）；`packages/vviewer-core/src/dispatch/dispatcher.ts:302/307/313/316/319`（失败卡的四个动作：重试 / 以 X 打开 / 以纯文本打开 / 以 hex 打开）、`:653`（渲染失败落卡） |
| 错误卡 i18n 注入 | `apps/web/src/lib/viewer.ts:97-104`（core 错误卡族六缝 + 选路失败 detail）、`:90`（`setRenderFailedText`）、`:130-131`（markdown 降级卡）；包内缝定义见 `packages/vviewer-core/src/dispatch/errorRenderer.ts:26-131` |
| 错误卡文案目录 | `apps/web/src/lib/i18n/catalogs/en/errors.ts:13-22`（`errors.card.*` / `errors.route.*`）、`:52-56`（`errors.card.media*` / `svgParseFailed` / `localHlsUnsupported`） |
| 「打开方式」组的包内 label | `apps/web/src/lib/settings/RenderersSection.svelte:33-34`（`t('settings.renderers.builtinOption', { label: f.owner.label })` + `{a.label}`——**代入的是包内中文**）；包内 label 源：`packages/vviewer-render-text/src/code/index.ts:51`（`'代码/文本'`）、`packages/vviewer-render-doc/src/docx.ts:33`（`'Word 文档（简化视图）'`）、`pptx.ts:20`（`'PowerPoint（文本提纲）'`）、`xlsx.ts:88`（`'Excel 表格（简化视图）'`） |
| en 目录里的中文专名 | `apps/web/src/lib/i18n/catalogs/en/settings.ts:192`（`settings.language.zhCN` = `简体中文`）、`:248`（`settings.fonts.preset.microsoftYaHei` = `微软雅黑 Microsoft YaHei`）、`:251`（`settings.fonts.preset.sourceHanSans` = `思源黑体 Source Han Sans`）；`apps/web/src/lib/fontPresets.ts:77`（`霞鹜文楷 LXGW WenKai`） |

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；断言面 = 设置中心节 DOM / 融合菜单浮层 DOM /
tab 管理面板 DOM / 错误卡 DOM；**零外网**（失败渲染载体为页内构造的字节）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| I18N-01 | 默认态（无 localStorage 残留） | 开设置中心 → 切到「语言与辅助功能」组 | ① `html[lang]="zh-CN"`；② 节内「界面语言」「减少动效」两控件可见；③ 「界面语言」值 = `zh-CN`、「减少动效」值 = `system`（DEFAULTS 口径） |
| I18N-02 | 默认态 | 同 I18N-01 → 「界面语言」选 `en` → 应用 | ① 同面板内标签**就地翻英**（`Interface language` / `Reduce motion` 可见——响应式 `t()`）；② `html[lang]="en"` |
| I18N-03 | 默认态 | 同 I18N-02 → 关闭 → **reload** → 重开设置中心 | ① 启动接线恢复 `html[lang]="en"`；② 组名随持久化 locale 翻英（`Language & accessibility`）；③ 「Interface language」值 = `en` |
| I18N-04 | 默认态 | 切 en → 关 → 重开 → 切回 `zh-CN` → 应用 | ① 标签复原中文；② `html[lang]="zh-CN"`；③ 再开面板组名复原中文（挂载期 `t()` 随当前 locale） |
| I18N-05 | 默认态 | 「减少动效」依次选 `on` / `off` / `system` → 每次应用 | ① `on`/`off` 显式打标 `html[data-reduce-motion]`；② `system` **移除**该属性（CSS media 块承接） |
| I18N-06 | 切 en（设置中心 UI 管线）→ **关闭并重开面板**（组名是挂载期取值，spec E11） | 按 `data-gid` 逐个点开**十三组**（十四组去掉「打开方式」组） | 每组 `.vv-sc-section` 的显示面**零汉字行**（元素级白名单除外，见 §3.2） |
| I18N-07 | 切 en | ① 打开融合菜单 → 读 `.vv-tbmenu-pop`；② 依次展开「Workspace / Open / Theme」三个就地手风琴子菜单各读一遍；③ `Alt+W` 开 tab 管理面板 → 读 `.vv-wspanel` | ①②③ 三处显示面**零汉字行**（元素级白名单除外） |
| I18N-08 | 切 en | 打开**失败渲染**载体（截断 SVG → `sanitizeSvg` 解析失败 → dispatcher 级错误卡） | ① `.vv-error-card` 可见；② 标题非空（防空断言）；③ 卡片整面（标题 / detail / meta / 动作钮）**零汉字行** |

### 2.1 恒真性自查（每条断言对应的「产品改动会打红」）

I18N-01~05 的翻红路径见各用例断言本身（值 / 属性 / 文案三类，改任一即红）。I18N-06~08 是
**扫描型断言**（"显示面零汉字"），恒真风险最高——必须逐条给出「什么改动会打红」：

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| I18N-06 十三组逐组扫描 | 任一组的节内容里出现中文文案（漏翻的 `t()` 键、硬编码字面量、拼错的目录键）→ 该组红。**新增分组不会自动让本用例红**——e2e 期望清单 `SETTINGS_GROUP_IDS` 是独立常量（产品加组时它不变 → 仍扫 13 组）；先红的是设置中心域的组序守恒断言（SC-20/21：产品 `data-gid` 序列 ≠ 期望清单），人工同步该清单后本用例才纳入新组 |
| I18N-06 白名单按元素选择器排除 | 白名单元素被挪位/改类名（如 `.vv-settings-preset-name` → 别的类）→ 该元素里的中文重新进扫描面 → 红；白名单元素**新增**中文内容（如给字体预设卡加中文说明）→ 仍被排除（白名单是元素级，不是内容级） |
| I18N-07 菜单首层 + 三个子菜单 | 任一菜单条目回退中文（`t()` 键漏翻 / 硬编码）→ 红；子菜单漏扫（只扫首层）→ 新增子项的中文不被发现（**本用例逐个展开三个子菜单**，覆盖子项文案） |
| I18N-07 tab 管理面板 | 面板 chrome（搜索框 placeholder / 关闭钮 aria / 空态引导 / 「＋ 添加来源」）回退中文 → 红；面板里的工作区名是数据值（白名单）→ 不误报 |
| I18N-08 错误卡整面无汉字 | 错误卡任一格（标题 / detail / meta 行 / 动作钮文案）回退中文 → 红——这正是本轮「包内中文提 i18n」的产品语义守卫 |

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

（基线态各注入点均为零命中 → 断言非恒真，且白名单**不是**"全排除"式的空断言。）

## 3. 验收行为

### 3.1 本轮 i18n 化的面 = 错误卡族（其余包内中文见遗留 L1）

spec §3.2 **M1** 范围切分：本轮**只收错误卡族**（会出现在 `.vv-error-card` 里的包内中文：
标题 / detail / meta 行片段 / 动作钮文案），**不含**：

| 遗留族 | 例子 | 处置 |
| --- | --- | --- |
| **L1-a 渲染器 label 族** | `'代码/文本'` / `'Word 文档（简化视图）'` / `'PowerPoint（文本提纲）'` / `'Excel 表格（简化视图）'` / core `errorRenderer.label` = `'错误'`（9 个包） | 见 §3.2「未扫组登记」与 §3.4 |
| L1-b hex / jsonl / pdf / office / media 的内部 UI 族 | 各包自己的控件与徽标文案 | 遗留（spec §12） |
| L1-c core remote / compute 的错误 message 族 | 网络与计算链的运行期 message | 遗留 |
| L1-d 高亮链 message 族 | computeResult 兜底 / highlightClient | 遗留 |

**故 I18N-06/07/08 的断言必须限定在「已 i18n 化的面」**：错误卡族已 i18n 化（core /
render-text / markdown / render-media 四个包的注入缝 + apps/web 与 apps/vscode 双端注入），
其余族仍在包内 → 若把断言扩到包内中文族，必红。本域 §3.2 的「未扫组」与 §3.3 的白名单
就是这条边界的落点。

### 3.2 未扫组登记（I18N-06：十三组逐组扫 + `renderers` 组跳过）

| 未扫组 | 理由 | 遗留编号 |
| --- | --- | --- |
| `renderers`（「打开方式」，`data-gid=renderers`） | 该组下拉**直接渲染包内渲染器 label 族**：`RenderersSection.svelte:33` 的 `t('settings.renderers.builtinOption', { label: f.owner.label })` 与 `:34` 的 `{a.label}`——`{label}` 代入的仍是包内中文（`'代码/文本'` 等）；en 目录的 `settings.renderers.builtinOption` = `'{label} (built-in default)'`（`catalogs/en/settings.ts:320`）**代入的仍是中文**。且这些扩展名有 `altExtensions` 声明（`code/index.ts:67` 的 `['csv']`、`docx.ts:35`、`pptx.ts:22`、`xlsx.ts:95`）→ `apps/web/src/lib/rendererDefaults.ts:16-29` 必然派生出行 → **该组恒非空**，扫描必红 | **L1-a**（渲染器 label 族） |

- **跳过不是白名单糊弄**：白名单是**元素选择器级**的排除（§3.3），整组跳过在此**显式登记**
  （未扫组 + 理由 + 遗留编号），域文档与用例注释双处留痕。
- 口径统一为 **13 组**（plan §0 修订 #16：正文三处口径曾不一致，首段与 commit message
  已同步）。用例内以 `expect(SCANNED_GROUP_IDS).toHaveLength(13)` 把口径钉死。
- 期望组清单**独立于产品实现**：`apps/web/e2e/settings-groups.ts` 的 `SETTINGS_GROUP_IDS`
  （Task 19 产物，与产品 `data-gid` 一一对应、无重复无缺漏）→ 新增/删除/换序分组必红
  （人工同步点，不静默漂移）。

### 3.3 CJK 判定与元素级白名单

**判定口径**：**汉字**（Unicode 表意文字：CJK 统一表意文字 + 扩展 A + 兼容表意文字，
`U+3400–U+4DBF` / `U+4E00–U+9FFF` / `U+F900–U+FAFF`）。**不含**全角标点与符号——
en 目录的合法文案用 `＋`（新建工作区 / 添加来源）、`…`（自定义…）、`·`（错误卡 meta 行
分隔符）等符号，把它们算作「CJK」即误报。本用例守的是**中文文案残留**，不是符号集。

**扫描面**：容器的 `innerText` 的行——`innerText` 只含**渲染出的文本**，不含 `<style>`
内容（样式表文本非显示面）、不含隐藏元素文本。

**白名单 = 元素选择器**（不做字符串黑名单：文案改字即漂移，字符串黑名单会静默失配）。
实现：白名单元素先从 DOM **摘除**、读完 `innerText` 再**原位复位**（逆序复位保原序）。
摘除而非 `display:none`：`<option>` 的 `display:none` **不影响** `select.innerText`
（Chromium 实测：`select.innerText` 恒含全部 option 文本），而白名单里恰有 option。

| 扫描面 | 白名单选择器 | 原文 | 为什么允许中文 |
| --- | --- | --- | --- |
| 设置中心「语言与辅助功能」组 | `option[value="zh-CN"]` | `简体中文` | **语言专名**：用户在语言列表里找的正是「简体中文」这个专名（en 目录 `settings.language.zhCN` 的设计值，`catalogs/en/settings.ts:192`） |
| 设置中心「字体」组 | `select option` | `微软雅黑 Microsoft YaHei` / `思源黑体 Source Han Sans` | 两个字体族下拉的选项 = **字体族枚举**；族名是字体产品专名（含 CJK 的 family 名按 D8 审计数据值裁决保留原文，`apps/web/src/lib/fonts.ts:10`） |
| 设置中心「字体」组 | `.vv-settings-preset-name` | `霞鹜文楷 LXGW WenKai` | 网络字体**预设卡的产品名**（双语并列保留原文，`apps/web/src/lib/fontPresets.ts:77`） |
| 融合菜单 `.vv-tbmenu-pop` | `.vv-ws-name` | `默认` | 工作区名是**数据值**（会话快照持久化，恒 zh 值不随 locale 变——`apps/web/src/lib/workspaceStore.ts:18` 的 D8 审计裁决） |
| tab 管理面板 `.vv-wspanel` | `.vv-wspanel-gname` | `默认` | 同上（工作区名的面板侧承载） |
| 错误卡 `.vv-error-card` | （无） | — | 错误卡族已全量 i18n 化 → 本面**不留白名单**：任何中文残留都该红 |

**未列入白名单但已知的中文数据值**（默认会话下不出现在上述扫描面，故不构成误报；一旦
出现在扫描面需补白名单条目）：

| 值 | 落点 | 说明 |
| --- | --- | --- |
| `永江流千里`（`FONT_SPECIMEN`，`apps/web/src/lib/fonts.ts:64`） | 字体样张 `.vv-settings-font-sample` | 只在槽位落「自定义…」态时渲染（`FontsSection.svelte:352` / `:392` 的 `{#if uiCustomMode}` / `{#if codeCustomMode}`，样张行 `:365` / `:405`）→ 默认态不在扫描面；样张是**字体渲染预览的固定样本数据**（en 态同样要展示 CJK 字形效果），非翻译文案 |
| `· 根N/…`（`apps/web/src/lib/openFlow.svelte.ts:325`） | 直连远端根的 storeLabel（树源标签 / 状态条 / 工作区面板的路径行） | **标识串非显示文案**（D8 审计裁决：locale 化会使同一 rootIndex/basePath 派生不同 storeId → SSE 双流/双树行/快照恢复链 storeLabel 回环断裂）；默认会话无直连挂载 → 不在扫描面 |

### 3.4 I18N-08 的载体选择与边界

- **载体 = 截断 SVG**（`makeBrokenSvgBytes`：`<svg xmlns=…>` 开头 + 0x78 填充 → 根元素未闭合 →
  `sanitizeSvg` 的 `DOMParser` 解析得 `parsererror` → 抛错 → **dispatcher 级错误卡**）：
  标题 + detail + meta 行 + **动作钮三支**（重试 / 以纯文本打开 / 以 hex 打开）——覆盖面最全。
- **`.svg` 只被一个渲染器认领**（`packages/vviewer-render-media/src/image.ts:319` 的
  `extensions: [… 'svg']`）→ 该卡**不出现**「以 <渲染器 label> 打开」动作。
- **「以 X 打开」动作的 X 是渲染器 label（遗留 L1-a）**：句式已 i18n 化
  （`errors.card.openAs` = `Open as {label}`），但 `{label}` 代入的仍是包内中文
  （如 `Open as Word 文档（简化视图）`）——这是 M1 明确排除的族。本用例选的载体不含该动作，
  故不冲突；若将来 `.svg` 出现同扩展名备选渲染器，该卡会含中文 label → **属 L1-a 遗留面**，
  不是本用例的漏网（届时按 L1-a 补白名单或补 i18n 化）。
- **错误卡 meta 行含文件名**：meta 行 = `文件名 · 扩展名片段 [· 二进制标记]` → 载体文件名用
  ASCII（`broken.svg`），文件名若含中文属**数据值**（非文案）。

### 3.5 E11 前置：切 en 后必须关闭并重开面板

设置中心**组名是挂载期取值**（`SettingsCenter.svelte:70-84` 的 `t('settings.nav.*')` 在
`groups` 常量初始化时求值）→ 会话中切语言，组名**不就地重渲**；节内容模板里的 `t()` 才是
响应式的。故 I18N-06 的前置是「切 en → 关闭面板 → **重开**」——重开时组名随当前 locale 翻英。
（I18N-03 已有同款前置：`reload` 后重开面板才见英文组名。）

### 3.6 断言不弱化语义

- 本域**不改产品**即成立：I18N-06/07/08 断言的是「en locale 下显示面无中文」这一**期望**，
  不是现状锚。Task 21~24 已把错误卡族提 i18n（包内英文缺省 + `setXxxText(getter|null)`
  注入缝 + apps/web 与 apps/vscode 双端注入），本域是那批改动的**消费面守卫**。
- 若将来任何一处回退成中文（漏翻键、硬编码、包内默认值漏注入），本域即红——**红即修产品**，
  不是回退断言。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-i18n-locale.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名） |
| project | `chromium` + `mobile`（375×667）**双 project 全跑**（无 desktop-only skip） |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；playwright config 的 `webServer` 自动拉起 `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`） |
| 外网依赖 | **零**（失败渲染载体为页内构造字节，不读仓库样例文件） |
| 桌面跳过 | 无（8 场景在 chromium 与 mobile 双 project 同参执行） |
| 用例时限 | 走 playwright 缺省 30s；错误卡出现等待 20s |

### 4.2 夹具与 mock 数据

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| 截断 SVG 字节 | 256B：`<svg xmlns="http://www.w3.org/2000/svg">\n` + 0x78 填充（根元素未闭合）→ `sanitizeSvg` 解析失败 | I18N-08 |
| 目录注入 | `__vvOpenDirImpl` 页内钩子（`apps/web/src/lib/openFlow.svelte.ts:385`）注入 `broken.svg`（webkitRelativePath 首段 = `i18n`）→ 树行点击打开 | I18N-08 |
| locale 切换 | 设置中心 UI 管线：「语言与辅助功能」组下拉选 `en` → 「应用」→ 落盘（`saveSettings` 订阅链） | I18N-06/07/08 |

### 4.3 边界与注意事项

1. **断言只覆盖「已 i18n 化的面」**：本轮 i18n 化面 = **错误卡族**（§3.1）；其余包内中文族
   （渲染器 label / hex·jsonl·pdf·office·media 内部 UI / core remote·compute message /
   高亮链 message）仍属遗留 L1 → 断言不得扩到那些面。
2. **`renderers` 组不扫**（§3.2）：该组恒含包内中文 label → 扫描必红。跳过是显式登记，
   不是白名单；该组的 i18n 化属 L1-a。
3. **CJK 判定只算汉字**：全角符号（`＋` / `…` / `·`）是 en 目录的合法文案用字，算进来即误报。
4. **白名单按元素选择器、不按字符串**：字符串黑名单会随文案改字静默失配（→ 假绿）。
5. **`<option>` 白名单必须摘除而非隐藏**：Chromium 的 `select.innerText` 恒含全部 option
   文本，`display:none` 不生效（实测）。
6. **切换语言后要重开设置中心**：组名是挂载期取值（§3.5）。
7. **错误卡载体文件名用 ASCII**：meta 行含文件名（数据值）。
8. **`Alt+W` 前焦点须不在输入域**：AppShell 的按键分派在 `inField` 判定之后（`AppShell.svelte:1373-1376`）
   → 用例在关菜单后直接按 `Alt+W`（焦点在 body / 触发钮）。
9. **域文档与用例注释双处登记未扫组**：域文档 §3.2 + 用例内 `UNSCANNED_GROUP_IDS` 常量与
   注释——避免口径再次漂移（plan §0 修订 #16 的教训：正文三处口径曾不一致）。
