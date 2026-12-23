# 图标主题与 Open VSX 通道 e2e — 场景（ICON / OVX 两子域）

> 来源：spec `docs/superpowers/specs/2026-10-31-icon-themes-design.md`（§2 数据面 / §3 消费面 / §6 Open VSX 安装与更新通道）+ plan `docs/superpowers/plans/2026-10-31-icon-themes.md`（Task 4 ICON-01..05、Task 5 OVX-01..05）。本文档为该域收册文档：既有 ICON-01..05 与 OVX-01..05 转录现状脚本，ICON-06..09 为测绘差距新增锚（匹配链三面 / 手动 VSIX 导入通道），ICON-10 为导入校验失败面新增锚（theme 校验码译文上屏 + 失败计数）。**2026-12-21 补**：OVX-05 迁移为 `realResources` helper 下发真实字节（保留原编号）+ 新增 OVX-06..11 真实插件场景（`b-real-openvsx.spec.ts`，详表见 `real-resources.md` §4）；产品修复 `fonts[].src` 对象形态与 NLS `%key%` 标签解析（commit `1b0ef68b`）。**2026-12-23 补（残余收口批 Task 19）**：新增 ICON-11（vsix 直导错误面三型：缺字体/坏 JSON/超 1MB）、ICON-12（vsix 直导 reload 持久）、OVX-12（vsix 直链形态 + http/外域/非法输入拒绝）、OVX-13（元数据/manifest 异常四型 + 网络失败引导 + 多主题更新原子回滚）——T-IC4/T-IC8/T-IC9 残余翻 covered。

## 1. 目的与来源

- **现状 e2e 文件**：`apps/web/e2e/b-icon-themes.spec.ts`（ICON-01..05 + ICON-04 附损坏字体回退 + ICON-06..10）、`apps/web/e2e/b-openvsx.spec.ts`（OVX-01..04 全 mock + OVX-05 真网经 helper 下发、chromium-only）、`apps/web/e2e/b-real-openvsx.spec.ts`（OVX-06..11 真实插件，SW block + 离线探测 skip + chromium-only）。
- **实现锚**：匹配链 `packages/vviewer-highlight/src/vscodeIcon.ts:392-421`（`matchIconTheme`：fileNames 精确名命中即返回 `:406-407` > fileExtensions 多级后缀枚举 `:408-411`（`fileSuffixes` 最长优先 `:187-193`）> languageIds 反向表 `:412-419`（`EXT_TO_LANGS`，VSCODE_LANG_EXT vendored 表 `:169-181`：typescript → ['.ts','.mts','.cts']）> `_file` 回退 `:420`；查表键 lowercase；字体源归一见 `srcPathOf` `:220` / `sanitizeFonts` `:234`）；导入管线 `apps/web/src/lib/vsixImport.ts:356-...`（`.json`/`.vsix`/字体分派，`importIconVsixFile` 读 `contributes.iconThemes[].path`；NLS 标签 `resolveNlsLabel` `:85`、`readVsixContributions` `:110`、校验失败清单消费 `:166`）；存储 `apps/web/src/lib/stores/session.ts:50/201`（`source: 'json' | 'vsix'`）；导入 UI `apps/web/src/lib/settings/AppearanceSection.svelte:550-552`（图标主题 file input `accept=".json,.woff,.woff2,.ttf,.otf,.vsix"`）。
- **校验链锚（ICON-10）**：`packages/vviewer-highlight/src/vscode.ts:83-102`（`validateVscodeTheme` 校验序 name → type → colors；type 白名单 `THEME_TYPES` = dark/light/hc-black/hc-light，非法 type 落 `themeValidateFailure('highlight.theme-type-invalid', { type })`）；码单源 `packages/vviewer-highlight/src/errors.ts:36`；消费面 `apps/web/src/lib/vsixImport.ts:166`（`errors.push(\`${displayName}: ${codedTextOf(v.reason, v.params)}\`)`——文件名前缀 + 码译文）；求值 helper `apps/web/src/lib/codedErrors.ts:36-43`（按 `errors.<code>` 键查当下 locale 目录，键缺回落码本体）；目录值 `apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts:341`（type 校验译文）与 `settings.ts:129`（计数文案）；呈现面 `apps/web/src/lib/settings/AppearanceSection.svelte:159-167`（`importErrors` / `importNote` 写入）与 `:479-483`（`.vv-settings-note` 可见文本 = 计数文案；**失败清单只落 `title` tooltip 载体**，非可见文本）。
- **测绘差距**（本文档新增面）：现 ICON-01..05 只覆盖 seti 预置/scopes/导入 json 通道/零位移，**匹配链内部优先级零 e2e 锚**（fileNames 压扩展名、languageIds 反向表、多级后缀——均为单测面）；**手动 file input 直导 .vsix 通道零锚**（ICON-04 只锚 json+字体同批，OVX-01 只锚网络 mock 路 vsix）。

## 2. 场景清单

### 2.1 既有面（现状脚本已锚）

| 编号 | 落点 | 锚要 |
| --- | --- | --- |
| ICON-01 | `b-icon-themes.spec.ts:224` | seti 预置默认仅文件树：文件行 `.vv-file-icon` 非空字形、源头行/tab 零图标（上游 Seti 无 folder 关联）；tabs 开关双向补断言 |
| ICON-02 | `b-icon-themes.spec.ts:257` | scopes 门控：关 tree 开 tabs → 树零图标 / tab 图标在场 |
| ICON-03 | `b-icon-themes.spec.ts:270` | quickOpen/search 作用域：Ctrl+P 行首、Ctrl+Shift+F 仅文件头行首图标（命中行不加） |
| ICON-04 | `b-icon-themes.spec.ts:296` | 导入 json+字体同批（Mini 夹具）→ folder 图标 + caret 替代（hidesExplorerArrows）+ 删除回退 none；附损坏字体 fontsOk=false 回退纯 caret（`:375`） |
| ICON-05 | `b-icon-themes.spec.ts:345` | 无匹配文件零位移：未命中行无图标元素且行高亚像素一致 |
| OVX-01..05 | `b-openvsx.spec.ts:147-332` | 安装生效 / manifest 预检快错零整包下载 / 更新闭环（v1→v2 引用 id 不变+运行时刷新）/ 30MB 超限拒 / 真网冒烟 skipIf offline |

### 2.2 新增面（测绘差距锚）

| 编号 | 前置条件 | 步骤 | 期望 |
| --- | --- | --- | --- |
| ICON-06 | Mini 夹具变体：`iconDefinitions { x: charX, y: charY }` + `fileNames { 'app.ts': 'x' }` + `fileExtensions { ts: 'y' }`（两字形不同码点）；注入含 `app.ts` 目录 | 选主题应用 → 读 `app.ts` 树行 `.vv-file-icon` 字形 | 命中 **x**（精确名压过扩展名）：fileNames 全名精确命中即短路返回（`vscodeIcon.ts:406-407` 在后缀枚举之前）——`.vv-file-icon` toHaveText charX，非 fileExtensions 的 charY |
| ICON-07/lang | Mini 夹具变体：`iconDefinitions { t: charT }` + `languageIds { typescript: 't' }`（无 fileExtensions）；注入 `app.ts` | 选主题应用 → 读树行字形 | 树行命中 t（`.vv-file-icon` toHaveText charT）：反向表匹配输入 = 文件名扩展名本身（`.ts` → `EXT_TO_LANGS` → 'typescript'，`vscodeIcon.ts:412-419`），零 detect 依赖。机制注：树是默认唯一开启作用域、文件未打开时 detect 链不参与——「四作用域一致生效」由该零 detect 依赖直接推得，作用域开关显隐面归 ICON-02/03 既有锚，本行不逐作用域重复布点 |
| ICON-07/表外 | 同夹具追加 `languageIds { zig: 'z' }`；注入 `code.zig` | 读 `code.zig` 树行 | 表外 id 静默零渲染：`.vv-file-icon` 计数 0 且无 `_file` 回退时不渲染元素（反向表层 `vscodeIcon.ts:412-420` 落空后 `:420` 尾回退 null）、零位移（ICON-05 同锚）、无报错无 console error |
| ICON-08 | Mini 夹具变体：`iconDefinitions { dt: charDT, ts: charTS }` + `fileExtensions { 'd.ts': 'dt', ts: 'ts' }`；注入 `a.d.ts` 与 `b.ts` | 选主题应用 → 分别读两行字形 | `a.d.ts` 命中 **charDT**：多级扩展名全后缀尝试最长优先（`fileSuffixes('a.d.ts')` = ['d.ts','ts']，`:187-193`；先试 `.d.ts` 再 `.ts`）——专属字形非单级 `.ts` 字形；`b.ts` 对照命中 charTS（单级路径不回归） |
| ICON-09 | jszip Node 侧构造含 `contributes.iconThemes[].path` + 字体的小 vsix 夹具（`b-openvsx.spec.ts:35-52` iconVsix 同构） | 图标主题导入区 file input `setInputFiles([xxx.vsix])`（`AppearanceSection.svelte:550-552` accept 含 .vsix）→ 选新主题应用 → 读树字形与已导入列表 | 导入生效：`.vv-settings-note`「已导入 1 个图标主题」、select label 带「（vsix）」后缀（source 投影，OVX-01 `:171` 同锚）、树行字形在场；记录 `source='vsix'`（`session.ts:50`）——与 OVX-01 网络路产物同型（同一 `importIconVsixFile` 内核），区别仅在 vsix 由本机 file input 直供 |
| ICON-10 | 颜色主题 JSON 内存构造（`{name:'Neon', type:'neon', colors:{'editor.background':'#101010'}}`：合法 JSON / 合法 name / 合法 colors，仅 type 越出白名单，保证失败点唯一落在 type 校验）；文件名字面量 `neon.json` 决定失败清单的 `displayName` 前缀；零字体依赖（不进字体分支） | 设置中心「外观」组 → 颜色主题 file input（`accept=".json,.vsix"`，`AppearanceSection.svelte:460`）`setInputFiles([neon.json])` | 导入校验失败面四件：① 失败计数「已导入 0 个，失败 1 个」逐字节在 `.vv-settings-note` 可见文本（`settings.appearance.importedPartial`）；② 失败清单落 note 的 `title` tooltip 载体 = `neon.json: type 须为 dark/light/hc-black/hc-light，收到 neon`（`errors.highlight.theme-type-invalid` 的 zh 译文，`codedTextOf` 按码求值）；③ 裸码 `highlight.theme-type-invalid` 不上屏（标题与可见文本皆无）；④ 失败主题未入库（导入列表零行——计数 0 的旁证面） |
| ICON-11 | jszip 变体 vsix 夹具（清单条目在、包内资源可控：`withFont=false` 剥字体 / `themeJson` 注入坏 JSON / 注入 >1MB pad JSON）；图标主题导入区 file input | ① 导入缺字体 vsix（清单引用 m.woff、包内无）→ ② 导入坏 JSON vsix → ③ 导入超 1MB vsix | 三型各自：note 逐字「已导入 0 个，失败 1 个」+ title 失败清单逐字节（①「Variant Icons: 缺少字体文件 m.woff（图标主题字体须同批提供），已跳过」裸码 `vsix.fontMissing` 不上屏；②「Variant Icons: 主题 JSON 解析失败」；③「Variant Icons: 主题 JSON 超过 1MB 上限，已跳过」）+ `.vv-settings-theme` 计数 0（整条拒绝零入库）（T-IC4 残余半：错误面此前仅单测） |
| ICON-12 | 同 ICON-09 成功链路（`iconVsixFixture`，字形 `\ue6d5`）+ 注入 `app.ts` 目录 | 导入 → 选为当前主题应用 → 树字形断言 → `page.reload()` → 重注入目录 → 重开面板读 select | reload 持久：重载后 IDB 重建图标主题 + 设置槽位持久 → 树行字形照常渲染（`\ue6d5`）；重开面板下拉仍含该导入主题 option（T-IC4 残余半：手动 vsix 通道此前无 reload 恢复锚——OVX-07 只锚网络路 origin 通道） |

### 2.3 真实插件面（OVX-05 迁移 + OVX-06..11，2026-12-21）

脚本 `apps/web/e2e/b-real-openvsx.spec.ts`（OVX-06..11）与 `apps/web/e2e/b-openvsx.spec.ts`（OVX-05 迁移）。公共口径：`test.use({ serviceWorkers: 'block' })`；`realReachable('https://open-vsx.org/api/zhuangtongfa/material-theme', 8000)` 离线 skip；`routeRealPrefix(page, 'https://open-vsx.org/')` 在 `page.goto` 前注册；仅 chromium project；真实字节运行期抓取、不提交二进制（完整场景表与 URL 表见 `real-resources.md` §4/§5）。

| 编号 | 落点 | 锚要 |
| --- | --- | --- |
| OVX-05（迁移） | `b-openvsx.spec.ts:317` | 保留原编号与原断言（真拉 One Dark Pro 安装成功 + 列表行）；探测换 `realReachable`、路由 `routeRealPrefix` 下发真实字节、chromium-only；OVX-01..04 mock 不受影响 |
| OVX-06 | `b-real-openvsx.spec.ts:117` | 标识形态安装 `zhuangtongfa.material-theme` → note「已从 Open VSX 安装 5 个主题」、无错误 title；行 pill 对拍线上 `<live>`；选 One Dark Pro（暗）应用 → `--ui-bg: #282c34;` + body 背景 `rgb(40, 44, 52)` |
| OVX-07 | `:156` | `vscode.vscode-theme-seti` 真实图标主题（对象型 `src` + `%themeLabel%` NLS）→ option `Seti (Visual Studio Code)（vsix）` 且 `%themeLabel%` 零命中；树行单字符 glyph、`vv-iconfont-imported:` face loaded、computed family 含前缀；reload 后仍渲染；删除后回 none |
| OVX-08 | `:216` | `file-icons.file-icons` 多字体图标主题 → 2 主题入库；选 `File Icons（vsix）` → `.vv-file-icon` 非空；`vv-iconfont-imported:` 前缀 face ≥2 且至少一个 loaded；computed family 多字族形态 |
| OVX-09 | `:251` | 固定 `@3.20.6` 安装 → 检查更新读线上最新 → 更新 → 1 行 pill 刷 live / 4 行仍 3.20.6、引用 value 不变、应用仍注入 `--ui-bg: #282c34;` |
| OVX-10 | `:311` | `esbenp.prettier-vscode` 非主题扩展 → 预检拒绝（note「该扩展不含主题」）、`.vsix` 请求计数 0、零主题行 |
| OVX-11 | `:330` | 页面 URL `https://open-vsx.org/extension/zhuangtongfa/material-theme` 安装成功（5 主题）；不存在标识 `no-such-publisher.no-such-ext-xyz` 真实 HTTP 404 错误面（不崩、不落库） |
| OVX-12 | `b-openvsx.spec.ts:342`（mock 面） | vsix 直链形态 `…/api/{p}/{e}/{v}/file/*.vsix` 安装成功（元数据走带版本端点、@version 固定入 origin pill）；http 直链 / 外域 https 直链 / 非 URL 非标识输入 / open-vsx.org 域内形态不识别四类拒绝 | 拒绝各型 note 文案（仅支持 https 链接 / 仅支持 open-vsx.org 链接 / 无法识别的输入 / 无法识别的 open-vsx.org 链接）且 **open-vsx.org 零网络请求**（输入解析即拒，预检/下载从未发生）+ 零主题行；直链形态正向对照：请求计数 > 0 + note「已从 Open VSX 安装 1 个主题」+ 行 pill `v1.0.0`（T-IC8：直链形态与拒绝面此前仅 openVsx.test 单测） |
| OVX-13 | `b-openvsx.spec.ts:400`（mock 面，元数据形状按段切换） | 安装期四型异常（缺 manifest / manifest 不可解析 / 缺 download / 缺 version）→ 网络失败（route.abort）→ 多主题更新原子回滚（v1 单主题 OVX Mini → 线上翻 v2 双主题 Alpha/Beta 无同名 → 检查更新 → 更新） | 四型各型 note 文案（元数据缺少 manifest 文件 / 该扩展不含主题 / 元数据缺少 vsix 下载地址 / 元数据缺少版本号）；网络失败引导逐字「Open VSX 安装失败（需网络与 CORS，或改用手动导入 vsix）」；回滚：note 含「包内未找到同名主题「OVX Mini」」+ 列表仍仅 OVX Mini v1.0.0 一行（Alpha/Beta 临时记录零残留）+ reload 后仍一行（IDB 端零半截状态）（T-IC9：四型异常/网络失败引导/原子回滚此前仅单测） |

## 3. 验收行为

- **ICON-06..08 匹配链**：三锚共同锁「VSCode 语义优先级」（spec §3.2 匹配链首位）在真实 DOM 渲染层生效，字形断言用 `toHaveText(码点字符)` 精确比对（Mini 夹具各定义码点互异，禁用「有无图标」的弱断言——弱断言区分不了命中层级）。**编号落法备案**：ICON-07 无本体行——正反两面（命中/表外静默）无共同断言面，按 README §3.2 条 3 后缀约定拆 `ICON-07/lang`、`ICON-07/表外` 双行落（与 SRC-05 本体+双变体的落法不同源，特此注记）；编号段口径 ICON-01~09 不变。回归护栏：ICON-05 零位移锚（夹具均无 `_file` 时未命中行零元素）与 ICON-01 seti 面零翻转。
- **ICON-07/表外静默**：断言面为「零渲染 + 零报错」（无 console error、无错误卡），对齐 spec §3.4「表外 id 无匹配（静默，不报错）」。
- **ICON-09**：与 OVX-01 的分界 = vsix 来源通道（file input vs Open VSX 下载），导入内核/校验链/入库记录同一（spec §6.2「复用既有导入管线内核」）——本锚只断通道入口与产物等价性，不重复 OVX-01 的预检/下载断言。
- **ICON-10 校验失败面**：断言面为「计数文案（逐字节）+ 失败清单（title tooltip 载体）+ 裸码不上屏 + 未入库」四件。计数与失败清单**分处两个载体**（可见文本 vs `title` 属性）——断言用 `toHaveText` / `toHaveAttribute` 分开下刀，负断言（裸码）先有正向（note 面在场 + 计数文案非空 + title 全文逐字节）做防空断言。译文取自 i18n 目录值而非硬编码包内中文串（`codedTextOf` 按 `errors.<code>` 求值——包内 reason 裸串在 en locale 混排的历史问题面）。
- **回归护栏**：ICON-04 附损坏字体回退（`b-icon-themes.spec.ts:375`）与 OVX-02 预检快错为负路径既有基准，匹配链改动后定向复跑。

## 4. 环境与数据

- **通道与装置**：default 套件双 project；settings-center 装置（`openSettings`/`gotoGroup('外观')`/`applySettings`，`e2e/settings-center.ts` 草稿统一落盘）；目录注入 openDir + 树行精确名定位（`b-icon-themes.spec.ts:67-97` 同构）；Mini 夹具基座见 `b-icon-themes.spec.ts:36-58`（`fontCharacter` 用 CSS 转义形 `\xe6··`，JSON.parse 后落单字符；无 `_file` 键使未命中回退链落空）。
- **ICON-10 夹具**：颜色主题 JSON 内存构造（`setInputFiles` 的 buffer 形态）——只需一个 .json 文件，无字体、无 vsix；失败清单文案含文件名，故文件名字面量 `neon.json` 即断言的一部分（换名即换期望值）。
- **字体字节**：夹具 woff 复用 vendor `packages/vviewer-highlight/assets/vscode-icons/seti/seti.woff`（ICON-04/ OVX-01 同源先例）；ICON-09 vsix 夹具的字体项同源打包。
- **前置**：`node tools/fetch-e2e-corpus.mjs`（幂等）+ `pnpm --filter web build:e2e`（H11 铁律：产品代码改动后必须重建）。
- **移动端形态**：树行断言前 `openDrawerIfNarrow` 适配（ICON-04 展开流程先例）；设置面板断言与视口无关（居中面板双 project 同参）。
- **真网项**：ICON-* 与 OVX-01..04 全离线（mock / file input，零网络依赖）；OVX-05 与 OVX-06..11 为真网项（运行期经 `realResources` helper 抓取真实字节、`page.route` 下发）：OVX-05 保留原编号迁移为 `realReachable` 探测 + `routeRealPrefix` + chromium-only；OVX-06..11 离线 skip + 404 不 skip（OVX-11 显式断言真实 404 错误面）。
