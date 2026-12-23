# 设置中心（SC 域：十四组导航 / 草稿双视图 / 导入导出 / 存储管理 / 组序守恒）— e2e 场景（SC-01~31 + SC-32~34）

> 来源 spec `docs/superpowers/specs/2026-10-19-settings-center-design.md`（设置中心：全屏页 + 草稿语义 + 分组导航 + 导入导出 + 存储管理 + 关于分节）+ spec `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.3（P3 组一：SC-20/21 设置中心组序守恒，用户裁决 6）+ plan `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 19（`data-gid` 落地）/ Task 20（SC-20/21）。
>
> 脚本：`apps/web/e2e/b-settings-center.spec.ts`（SC-01~09 + SC-24/26 + SC-31）+ `apps/web/e2e/b-settings-center-deep.spec.ts`（SC-10~21 + SC-29/30 + SC-32~34）+ `apps/web/e2e/b-about-build-info.spec.ts`（SC-22/23，自起静态伺服、临时端口 origin）。
>
> 编号段：`SC-`（Settings Center）。
>
> **2026-11-21 补（P3 组一缺口收口）**：SC-20/21 落点。此前本域**零域文档**（场景散在两个 spec 文件里）——本文件是该域的**首份**域文档，收录既有 SC-01~19 与本轮新增的 SC-20/21。
>
> **2026-12-21 补（真实资源 / 覆盖补强批）**：新增 **SC-29**（存储「导入图标主题」分类清除 + 引用回落）与 **SC-30**（左导航键盘 ↑↓ 循环 + 关闭焦点还原）；存储分类口径由七分类订正为**八分类**（`StorageSection.svelte` 已含 `icon-themes`「导入图标主题」）。跨域落点：THEME-08 → `theme-system.md`；I18N-24 → `i18n-locale.md`；EXP-COMB-01 + MD-18 → `markdown-html-docs.md`；PWA-10..12 → `pwa-mobile-performance.md`；STR-AUTO-01/STR-WATCH-01 → `sse-size-backfill.md`；GIT-13 → `git-panel.md`；ENC-03..05 → `renderer-picker-signature-encoding.md`；A11Y-15 → `a11y-axe.md`；LZ-30 → `shell-zen-breakpoints.md`；OVX-05 迁移与 OVX-06..11 → `icon-themes-openvsx.md` / `real-resources.md`；FNT-21..26 → `fonts-preset-sources.md` / `real-resources.md`；TSS-01..05 → `code-highlight-degrade.md` / `real-resources.md`；RRL-01..04 / COMBO-01 → `real-resources.md`。`SC-27/SC-28` 为旧计划表预留空号（未落地，不复用），故新编号从 SC-29 起。
>
> **2026-12-22 补（Task 16 余量缺口）**：新增 **SC-31**（关于节余量：前后端版本不一致 warn、申请持久化 deny/grant 两分支、关于↔存储互链、许可/致谢外链）；T-SC14 gap→covered。
>
> **2026-12-23 补（残余收口批 Task 19，T 簇四条 partial）**：新增 **SC-32**（T-SC3 嵌套节校验：iconThemes/cdn/layout/markdown/storage 五节点径违规 → 归一化放行）、**SC-33**（T-SC5 多组同改整体放弃专例，BF#5）、**SC-34**（T-SC8 导入负路径三型：不可解析 JSON / 顶层非对象 / schemaVersion 非法警告）；**SC-09 扩容**（T-SC12：恢复出厂前种子 IDB themes/iconThemes/fonts/mounts 四 store，清除断言三空 + mounts no-op 保留——Spec 5 前向兼容口径）。T-SC3/5/8/12 → 矩阵 covered。

## 1. 目的与来源

本域钉**设置中心**（全屏 overlay `.vv-settings-center`，`role=dialog` name=设置）的六条语义主线：

1. **骨架与双入口**（SC-01）：融合菜单「设置」/ Ctrl+, 两个入口开合同一页；左导航十四组定稿序（**组序守恒的判据在 SC-20/21**）。
2. **草稿与双视图**（SC-02/13/18）：打开即深拷贝草稿；表单 ↔ JSON 共享同一草稿；非法 JSON 阻断（停留标错 + 文本不丢 + 应用拦截）；校验三分类（未知字段 / 类型不符 / clamp 截断）。
3. **应用链与订阅链**（SC-03/12/17）：草稿 → `mergeDraftOnto` → `commit` → `saveSettings` 订阅链；应用时打开期间的**外部直写**不被整体写回覆盖；导出往返以文件为准重建未应用草稿。
4. **导入导出**（SC-04/11/14）：合并 / 替换两路径、字段级 diff、高版本 `schemaVersion` 尽力合并告警、`settings` 缺失报错弹层。
5. **脏态关闭三选**（SC-05/18）：Esc 与头部 ✕ 同一 `requestClose` 通道，脏态弹确认条（继续编辑 / 放弃并关闭 / 应用并关闭）。
6. **存储管理与组序守恒**（SC-06/06-2/07/15/16/24 + **SC-20/21** + **SC-29/30**）：存储**八分类**矩阵（含「导入图标主题」`icon-themes` 分类清除与引用回落，SC-29）、关于分节的用量 / 持久化 / health 摘要 / 构建块外链 `aria-label` 逐字等值；左导航 `data-gid` 序列与 e2e 期望清单一一对应；左导航键盘 ↑↓ 切组（含首尾循环）与 Esc 关闭焦点还原（SC-30）。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| 设置中心组件 | `apps/web/src/lib/SettingsCenter.svelte`：`:60-69` 组序与稳定 id 注释、`:70-85` 十四组组表（`groups`）、`:87-88` `activeId` / `activeGroup`、`:96-101` `applied` / `draftBase` / `draft` 三快照、`:179-198` `doApply`（`mergeDraftOnto` → `commit` → `saveSettings` 订阅链）、`:200-202` `doDiscard`、`:210` `requestClose`、`:233` 导出文件构造、`:259` 导入 diff、`:263-273` 导入确认 → `doApply`、`:313-346` `onNavKeydown`（ArrowDown/ArrowUp 取模循环 + 切换 active）与 `close()` 焦点还原（`:343` `prev.focus()` / `:346` `.vv-viewer-host` 回落）、`:373-375` 应用 / 放弃 / 关闭钮、`:381-393` 左导航（`data-gid={g.id}` 在 `:387`）、`:614-648` 布局 CSS（`.vv-sc-body` / `.vv-sc-nav` / `.vv-sc-navitem`）、`:816-819` ≤600px 段导航宽 116px |
| 分组导航 context | `apps/web/src/lib/settings/nav.ts:1-13`（`SETTINGS_NAV_KEY` / `useSettingsNav`；「关于 ↔ 存储与数据」两节互链） |
| 关于节组件 | `apps/web/src/lib/settings/AboutSection.svelte`（构建信息块三外链的 `aria-label` 绑定：`settings.about.commitLinkAria` / `tagLinkAria` / `sourceLinkAria`，各带 `{hash}` / `{tag}` 插值参数；构建期注入的 git 身份经 `apps/web/src/lib/buildInfo.ts` 的 `buildCommit()` / `buildTag()` 取值） |
| 组名目录值 | `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts:15-28` / `catalogs/en/settings.ts:14-27`（`settings.nav.*` 十四项，两侧同序） |
| e2e 装置 | `apps/web/e2e/settings-center.ts`：`:20` `SETTINGS_ROOT`、`:23-27` `openSettings`、`:38-40` `gotoGroup`（**按组名**定位，仅供 zh locale 用例）、`:43-46` `applySettings`、`:49-52` `closeSettings` |
| e2e 期望清单 | `apps/web/e2e/settings-groups.ts`：`:19-34` `SETTINGS_GROUP_IDS`（十四项，**独立于产品实现**）、`:40-44` `readSettingsGroupIds`（读 `.vv-sc-navitem` 的 `data-gid` 序列；`data-gid` 缺失兜底空串） |
| 构建期 git 探测 | `apps/web/vite.gitInfo.ts`：`readGitInfo(cwd)`（commit 短 hash + HEAD 精确命中 tag；不可得 → 空串）、`apps/web/vite.config.ts` 的 `define` 注入 `__BUILD_COMMIT__` / `__BUILD_TAG__` |
| 稳定标识符纪律 | `docs/design/frontend-conventions.md` §3.3（非显示用途一律用稳定标识符）、§5 边界⑩（组名 init 期 `t()` 不就地重渲） |
| 组序依据 | spec `2026-10-19-settings-center-design.md:33`（九组定稿序：外观/字体/图表/布局/搜索与排除/自动刷新/计算/存储与数据/关于）+ 后续插入——语言与辅助功能（外观后）、代码视图（字体后）、打开方式（图表后）、网络资源（存储与数据后）、Markdown（打开方式后）→ 十四组 |

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；断言面 = 设置中心 DOM（`.vv-settings-center` / `.vv-sc-navitem` / `.vv-sc-section`）、`localStorage.vviewer:settings`、IndexedDB kv 键面；**零外网**（SC-06 的网络字体经 `page.route` 拦截，SC-09 自起本地 server，二进制经 `e2eServerBin` 解析）。**SC-22/23 例外**：spec 内自起静态伺服（`listen(0)` 临时端口、独立 origin）伺服构建变体产物，不占 4173、不用 `waitAppMounted`（其 `page.goto('/')` 走 baseURL=4173）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| SC-01 | 应用挂载完成（tabbar 可见） | 融合菜单「设置」条目开页 → 读左导航 → 切「字体」组 → Esc 关闭 → Ctrl+, 再开再关 | ① 全屏页 + `role=dialog` name=设置 双通道在位；② **左导航 `data-gid` 序列 = 十四项期望清单**（组序断言 2026-11-21 由手写中文组名数组翻转而来，见 §3.1）；③ 默认激活「外观」；④ 切组后字体节表单在位且激活项文本跟随；⑤ Esc 直关（无脏态）；⑥ Ctrl+, 二次开合 |
| SC-02 | 开设置中心 | 外观组改代码主题 → 切 JSON 视图 → 填非法 JSON → 切表单 / 点应用 → 填合法 JSON → 应用 | ① 表单改动即时反映 JSON 视图；② 非法 JSON：停留 JSON 视图 + 标错可见 + **文本不丢** + 应用被拦截（面板仍在）；③ 合法 JSON 应用落盘 `themeMode=dark`；④ 应用后非脏 → Esc 直关 |
| SC-03 | 开设置中心 | 外观暗色 + 字体代码字号 16 + 布局隐藏标签栏 → 一次应用 | ① 切组不丢草稿（脏态标「未应用」）；② 应用后三线同时生效：`html[data-theme-mode=dark]`、字号 CSS 变量 16px、`.vv-tabbar` 隐藏；③ 落盘三键齐；④ chromium 另断：左栏宽度输入 400 → 落盘 + `.vv-side` 实际变宽（mobile 视口左栏在抽屉内，不适用） |
| SC-04 | 开设置中心 | 导入 merge 文件 → 导入 replace 文件 → 导入类型违规文件 | ① 合并：缺项保留现状（`themeMode` 仍 system）；② 替换：整体覆盖（`themeMode=light`，被合并写入的 `autoRefresh` 回落默认）；③ 类型违规：报错弹层含字段名，**不部分应用**（原值不动） |
| SC-05 | 开设置中心 → 字体组 | 改界面字号 20（脏态）→ Esc → 继续编辑 → Esc → 放弃并关闭 → 重开改脏 → Esc → 应用并关闭 | ① 脏态 Esc 弹内联 `alertdialog`「未应用的修改」；② 继续编辑：留页、确认条关；③ 放弃并关闭：草稿丢弃、落盘值不动（键缺省回落默认 16）；④ 应用并关闭：草稿落盘 20 且字号 CSS 变量即时生效 |
| SC-06 | 网络字体地址经 `page.route` 拦截返 WOFF2 | 加字体 → 选为代码字体族 → 应用 → 存储组查「挂载配置」行 → 清「网络字体」分类 → 回字体组 | ① 字体添加即时生效（CSS 变量 `--vv-code-font: "x"`）；② 挂载配置行禁用态（class + 清除钮 disabled）；③ 清除走确认面板（列明「槽位回落默认字体栈」）→ 即时回退（订阅链，无需再应用）；④ 字体组回退空态「暂无网络字体」；⑤ 清除后草稿相对新生效值显脏（I-2 如实显形）→ 走「应用并关闭」，**已删引用不复活**（落盘槽位保持 `''`） |
| SC-06/2 | 开设置中心 → 字体组 | 改代码字号 16 → 应用 → 存储组清「设置」分类 | ① 清除走确认面板（列明「全部回落默认值」）→ **面板关闭**；② `localStorage.vviewer:settings` 键被删（回落 null）；③ 字号回落 DEFAULTS 13px |
| SC-07 | `navigator.storage` mock（estimate 递增 / persisted=true）+ `sessionStorage.vv:server-health` 注入 | 开设置中心 → 关于组 | ① health 摘要四行（服务端版本 / 能力 / 搜索引擎 / 数据根）读会话缓存；② 用量行「1.3 MB / 64.7 MB」+ `usageDetails` 细分行（IndexedDB / caches）；③ 持久化状态行「已持久化」；④ 点「刷新」→ 用量递增（1.4 MB）；⑤ 构建信息块（commit 短 hash 链接 GitHub commit 页；HEAD 命中 tag 时 tag 名链 release 页 +「（源码）」链 tree 页）——**e2e 经固定注入恒在场**（构建期注入 `VV_BUILD_COMMIT` / `VV_BUILD_TAG`，见 §4.2；无 git 的普通构建下该块整体不渲染） |
| SC-08 | 应用挂载完成 | 未开设置中心时查两个 select → 融合菜单「设置」开页 → 主题子菜单切「亮」 | ① 全局无「代码主题」「计算策略」两个 select（两下拉已迁入设置中心）；② 菜单「设置」指向设置中心；③ 亮暗快切保留（与设置中心双写同字段）：`html[data-theme-mode=light]` + 落盘 `themeMode=light` |
| SC-09 | chromium only；server 二进制在位（经 `e2eServerBin` 解析：CI 恒在、本地缺件 skip） | 独立 origin（:4183）自起 server → 预置 SW + 设置 + 伪缓存 + **IDB 四 store 种子**（themes/iconThemes/fonts/mounts 各一条，T-SC12 扩容）→ 存储组「恢复出厂…」 | ① 确认面板措辞最强（「此操作不可恢复」）→ 执行 → 面板关闭并重载；② 设置回落默认（localStorage 键被删）；③ 字号回落 13px；④ 伪缓存被清；⑤ **用户数据 store 清除面**：themes/iconThemes/fonts 三 store 全清（种子前置防空恒真）、**mounts 记录保留**（Spec 5 前向兼容 no-op，`storageHealth.factoryReset` 不含该分类） |
| SC-10 | 真实 kroki.io 全部 abort（环境无关） | 图表组：30 类型模式网格 → 改 host + plantuml→source → 应用 → 打开 plantuml md → 改非法 host → 应用 | ① 模式网格 30 行（注册表全量），行=注册表 id；② plantuml 默认 kroki / graphviz 默认 local；「官方服务器」档仅 officialServer 类型出 option；③ 应用后落盘 `diagrams` 五键全形；④ source 模式文档级生效（无切换钮 + 源码面板展开 + 视图无 img）；⑤ 非法 host 不落盘，输入框立即回落空（读回归位） |
| SC-11 | 预置 `fonts.codeSize=16` + `diagrams.modes.plantuml=kroki` | 导入只携 `fonts.uiSize` 的文件 → 再导入只携 `diagrams.modes.graphviz` 的文件 | ① 节内单字段覆盖、其余字段保留（`codeSize` 仍 16）；② 字段级 diff 行可见（`fonts.uiSize: 16 → 20`）；③ `modes` **增量合并**（graphviz 新增、plantuml 保留） |
| SC-12 | 开设置中心 | 草稿两笔变更（暗色 + 代码字号 27）→ 打开期间外部直写 `autoRefresh=false` → 应用 | ① 脏态照常（外部直写不重置草稿）；② 应用后三方共存：草稿变更写入 + 外部字段保留（**整体写回会复活 true**，故断言 false） |
| SC-13 | 开设置中心 → JSON 视图 | 填「未知字段 + 类型不符 + 超范围」三错 → 修一处再应用 | ① 三条问题全量收集且各自可见（字段路径 + 消息文案）；② 标错期间停留 JSON 视图；③ 修成界内小数后放行，落值四舍五入（27.6 → 28） |
| SC-14 | 开设置中心 | 导入 `schemaVersion=2` 文件 → 导入缺 `settings` 的文件 | ① 高版本：警告注记可见（`schemaVersion 2 > 1`）但**不阻断**，尽力合并后应用；② 缺 `settings`：报错弹层（alertdialog）含「缺少 settings 对象」，**不部分应用**（原值不动） |
| SC-15 | kv 直构三键（`workspaces` / `tabs` / `dirHandle`） | 存储组：清「会话快照」→ 清「目录授权句柄」 | ① 会话快照行用量非占位；② 清会话确认文案列明「目录授权句柄保留」→ 清两键、句柄键不动；③ 清句柄 → kv 全空（会话键不被连带复活） |
| SC-16 | 外观组导入主题 + 暗色槽引用 → 存储组清「导入主题」→ 伪缓存两类 | 清导入主题 → 清运行时缓存 → 收尾 Esc | ① 清导入主题确认文案含「回落「默认」」→ 引用实时回落 default（订阅链）+ 条目数归零；② 清运行时缓存：**普通缓存清、precache 保留**（区分断言）；③ 清除改了 applied 而草稿未动 → Esc 弹确认条 → 放弃并关闭，落盘保持回落 |
| SC-17 | 预置 `autoRefresh=false` | 导出 → 制造未应用草稿（暗色）→ 导入同一文件 | ① 导出文件名 `vviewer-settings-YYYYMMDD.json`、内容 = `schemaVersion` + `exportedAt` + `settings` 全形；② 导入以文件为准**重建草稿**（未应用改动不残留），主题回落文件值，`html[data-theme-mode]` 同步回落 |
| SC-18 | 开设置中心 → 字体组改脏 | Esc 连按 → 继续编辑 → 切组 → 头部 ✕ | ① Esc 弹确认条后连按**不绕过、不误关**；② 继续编辑后条关；③ **切组不弹确认**、脏态跨组保留；④ 头部 ✕ 与 Esc 同一通道（同样弹确认）；⑤ 放弃并关闭后落盘值不动 |
| SC-19 | 预置 2000 条排除规则（大 draft） | 开面板 → 九组逐组切换 → JSON 视图 → 回表单 | ① 打开 <2s；② 九组逐组切换整轮 <4s（每步断言激活项文本）；③ JSON 视图序列化全量文本（>50000 字符）+ 行号栏 >2000 行，回切表单 <4s（**宽松上界冒烟**，非性能承诺） |
| **SC-20** | 开设置中心（zh 态） | 读 `data-gid` 序列 → 切四组 → 语言组切 en → 应用 → 关闭 → **重开面板** → 再读序列 | ① 首次序列 = 期望清单；② 切组不改变分组项集合；③ 重开后组名翻英（`Language & accessibility`）+ `html[lang]=en`（**证明面板确实以 en 重新挂载**）；④ 两次序列**相等**且都等于期望清单 |
| **SC-21** | 开设置中心 | 读 `data-gid` 序列 → 与 e2e 期望清单对账 → 读期望清单模块源码 | ① 严格相等（顺序 + 内容）；② 两侧各自无重复 id；③ 双向包含（产品多出的 / 期望多出的均为空）；④ 无空 id（`data-gid` 缺失兜底空串）；⑤ **期望清单来源独立于产品实现**（模块 import 面不含产品侧、期望数组以字面量声明） |
| **SC-24** | 开设置中心 → 关于组（e2e 注入构建恒在场构建信息块） | 读构建块三条外链的 `aria-label` | ① 三链接在场（防空）；② commit 链 `aria-label` **逐字等值** `提交 abc1234`；③ release 页链逐字等值 `发布 v9.9.9-e2e`；④ 「（源码）」链逐字等值 `（源码）v9.9.9-e2e`（**含 tag 值 → 丢 `{tag}` 插值即红**）；⑤ 三条 `aria-label` 均不含裸码形态（未求值目录键字面 / 未插值占位符残留） |
| **SC-26** | 开设置中心 → 关于组（e2e 注入构建恒在场构建信息块） | 读构建块三条外链的 `target` / `rel` 属性 | ① 三链接在场（防空）；② 三条 `target` **逐字等值** `_blank`（单值枚举，非 token 列表）；③ 三条 `rel` 匹配 `/noreferrer/`（**正则**而非等值：rel 是无序 token 列表，追加 `noopener` 语义等价不假红，缺 `noreferrer` 必红）；④ 三条 `rel` 属性在且非空串（空 rel 即红） |
| **SC-22** | 构建变体产物 `build-variant-no-commit`（`VV_BUILD_COMMIT=` + `VV_BUILD_TAG=` 双显式空串；spec 内自起静态伺服、`listen(0)` 临时端口 origin） | 开设置中心 → 关于组 | ① 正向防空：`项目信息` label 可见、`.vv-about-row` 首行可见、`仓库` / `许可` 行可见（关于节已渲染）；② `构建信息` label 计数 0；③ 提交行 / 标签行（按 `.vv-about-key` 锚定正则 `/^提交$/`、`/^标签$/`）计数 0；④ 无 `github.com/bhxch/vviewer/commit/`、`/tree/`、`/releases/tag/` 外链（三处均 count 0） |
| **SC-23** | 构建变体产物 `build-variant-no-tag`（`VV_BUILD_COMMIT=abc1234` + `VV_BUILD_TAG=` 显式空串；spec 内自起静态伺服、`listen(0)` 临时端口 origin） | 开设置中心 → 关于组 | ① 正向：`构建信息` label 可见、`项目信息` label 可见；② 提交行链接 `href` 逐字等值 `https://github.com/bhxch/vviewer/commit/abc1234` 且文本 `abc1234`；③ 负：标签行计数 0、无 `/releases/tag/` 与 `/tree/` 外链、无可见文本「（源码）」 |
| **SC-29** | 外观组导入 json+woff 同批图标主题（`Sc29`，含 folderNames.pkg + hidesExplorerArrows + `\ea0b`/`\e6e4` 字形）→ 选为当前图标主题并应用；注入 `pkg/app.ts` 展开目录 | ① 正向前驱（防空集恒真）：note「已导入 1 个图标主题」、树源行/目录/子行 glyph（子行 `\ue6e4`）、目录行 `.vv-tree-caret` 计数 0（被 folder 图标替代）、`document.fonts` 含 `vv-iconfont-imported:`、IDB iconThemes 非空；② 存储与数据 →「导入图标主题」行「（1 条）」→ 清除 → alertdialog「删除导入图标主题确认」含「回落「无」」→ 确认清除 →「已清除 1 项」；③ 四通道回落：IDB `iconThemes` 空、持久化 `iconThemes.theme === 'none'`、树 `.vv-file-icon` 计数 0、目录 caret 回归 `▾`、导入字体 face 注销；④ 脏态确认条（I-2）→「放弃并关闭」→ 重开面板图标主题 select = `none`、导入列表空，关闭后树面仍持久无图标 |
| **SC-30** | 注入打开 `focus.txt`（使关闭焦点回落 `.vv-viewer-host` 真实存在）→ 开设置中心（默认激活 appearance，`aria-current=true`）→ 聚焦首个 `.vv-sc-navitem` | ① ArrowDown → active 切 `data-gid=languageA11y`（文案「语言与辅助功能」，内容 `select[aria-label="界面语言"]` 可见）；② ArrowUp → 回 `appearance`（「亮暗模式」可见）；③ 首组再 ArrowUp → 循环到末组 `about`（「关于」+ `.vv-about-row` 可见）；④ 末组 ArrowDown → 循环回首组 `appearance`；⑤ Esc 关闭 → 设置根卸载且 `document.activeElement` 为面板外且 `isConnected` 的 `.vv-viewer-host`（焦点还原） |
| **SC-31** | `addInitScript` mock `navigator.storage`（初始 `persisted=false`/`persist=false`，`estimate` 正常返回；`window.__vvPersistOk` 可翻 true 作 grant 对照）+ `sessionStorage.vv:server-health` 注入 version=`9.9.9-mismatch` → 开设置中心 → 关于组 | ① 前端版本行含 `apps/web/package.json` version、服务端版本行含 `9.9.9-mismatch`，`.vv-settings-warn` 可见 `role=status` 且逐字「前端（<web>）与服务端（9.9.9-mismatch）版本不一致」；② 状态行含「未持久化」→ 点「申请持久化存储」→ `.vv-settings-note` 逐字 `settings.about.persistDenied`；翻 mock 为授予 → 点「刷新」读回「已持久化」→ 再申请 → note 逐字 `settings.about.persistGranted`；③ 许可/第三方致谢外链 href 精确（LICENSE / THIRD_PARTY_NOTICES.md）、`target=_blank`、`rel` 含 noreferrer；④ 点 linklike「存储与数据 →」→ 左导航 active `data-gid=storage` + `.vv-storage-cats` / `.vv-storage-cat` 可见 |
| **SC-32** | 开设置中心 → JSON 视图（zh 态） | 填五嵌套节违规 JSON（iconThemes 未知字段 + scopes 布尔脏值 / cdn 枚举脏值 + custom 形态脏值 / layout 宽度越界 / markdown 外链档位脏值 + 白名单条目含路径 / storage 阈值越界）→ 应用 → 修为合法值再应用 | ① 八条问题全量收集且各在一条错误行（field 点径 + 文案；`markdown.externalImages` 与 `…Allowlist[0]` 前缀撞名 → code 径**锚定全等**匹配）；② 标错停留 JSON 视图（阻断）；③ 修复后放行且归一化落值：`scopes.tree=false` 原样、`grammars=unpkg` / `enginesCustom` 形态值原样、`leftWidth=480` / `remoteDownloadConfirmMb=4096` clamp 截断、allowlist 归一保留（T-SC3：五嵌套节此前仅 settingsDraft 单测，e2e 由本条起锚；layout 宽为严格等值校验——小数即使可入界也标错） |
| **SC-33** | 开设置中心 | 外观暗色 + 字体界面字号 20 + 布局隐藏标签栏（三组各改一笔，切组不丢草稿）→ Esc → 「放弃并关闭」 | ① 脏态跨三组保留（「未应用」）；② 整体放弃后三组生效面全回默认：`data-theme-mode=system`、`--vv-ui-font-size: 16px`、`.vv-tabbar` 在场；③ 落盘三键缺省（`themeMode` / `fonts.uiSize` / `layout.tabBarVisible` 均 undefined——草稿确被丢弃非仅未生效）；④ 重开面板三控件读回出厂态（system / 16 / 勾选）（T-SC5，BF#5：多组同改后整体放弃此前无专例——SC-05/18 只锚单字段与负路径） |
| **SC-34** | 预置 `themeMode=light` → 开设置中心 | 导入不可解析 JSON 文件 → 导入顶层数组文件 → 导入 `schemaVersion:"2"`（字符串字面）文件 | ① 不可解析：报错弹层 `(JSON)` 径 + 「JSON 语法错误」，**不部分应用**（原值未动）；② 顶层数组：报错弹层「导入文件必须是 JSON 对象」，不部分应用；③ schemaVersion 非法（非数字）：`.vv-settings-warn` 逐字「schemaVersion 非法（"2"），按当前版本处理」——**警告不阻断**，尽力合并照常应用（`themeMode=dark` 落盘）（T-SC8：三型此前仅 parseImportFile 单测，e2e 由本条起锚；SC-14 只锚高版本数字警告与缺 settings） |

### 2.1 恒真性自查（关键断言对应的「产品改动会打红」）

本域既有断言的翻红路径写在各用例注释内（锚点逐条随代码演进）；下表只列**组序守恒面**（SC-01 翻转后的断言 + 本轮新增的 SC-20/21）。

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| SC-01 `data-gid` 序列 = 期望清单 | 新增 / 删除 / 换序任一分组 → 序列与清单不再相等 → 红（人工同步清单，**不会静默漂移**）；产品删掉 `data-gid` 属性 → 读取兜底空串 → 红 |
| SC-20 首次序列 = 期望清单 | 同上（与 SC-01 同源断言，跨文件双保险） |
| SC-20 切组后序列不变 | 导航改成「按激活项过滤分组项」（只渲染当前组及邻组）→ 序列变短 → 红 |
| SC-20 重开后组名翻英 | 组名改 `t()` 为**响应式**（`groups` 改 `$derived`）→ 本断言仍绿（增强不误红）；反过来，**面板未重开**（重开通道坏掉 / 关闭未卸载）→ 组名仍是中文 → 红（实测探针见 §3.2） |
| SC-20 两次序列相等 | 组表在会话中被改写（按 locale / 按最近使用重排）→ 两次读数不等 → 红 |
| SC-21 严格相等 | 期望清单与产品任一侧漂移 → 红（实测探针见 §3.3） |
| SC-21 无重复 | 产品给两个分组同 id（或期望清单写重）→ 重复计数不等 → 红 |
| SC-21 无缺漏（双向包含） | 产品多出未登记分组 / 期望清单多写了不存在的分组 → 对应侧非空 → 红 |
| SC-21 无空 id | 产品漏挂 `data-gid` → 读取兜底空串 → 红 |
| SC-21 期望清单来源独立 | 期望清单模块改为从产品侧 import 组表（或期望数组改由产品推导）→ import 面 / 字面量声明两条断言红 |
| SC-24 `aria-label` 逐字等值 | ① 目录值退化为不含插值（`sourceLinkAria` 改成「（源码）」——**SC-07 的正则子串判据与 axe label-content-name-mismatch 均仍绿**，本用例红）；② 组件漏传插值参数（`t()` 无 params → `aria-label` 落「（源码）{tag}」原文）→ 逐字等值红 + 负断言红；③ 插值参数键名写错（`{tag}` 写成 `{tagx}`）→ 同 ② 红；④ 换用 en 目录值渲染（locale 未真切 zh）→ 逐字等值红；⑤ `aria-label` 属性整体移除 → 取值为 null → 逐字等值红 |
| SC-26 `target` 逐字等值 `_blank` | ① 改 `target="_self"`（同标签页打开）→ 等值红；② `target` 属性整体移除（无属性 → 取值 null）→ 红；③ 改成 `target="_blank " ` 之类带尾空格的变体 → 等值红（**逐字等值**才有判别力，用正则 `/blank/` 会放过） |
| SC-26 `rel` 含 `noreferrer` | ① `rel` 属性整体移除 → 属性缺失 → `toHaveAttribute` 判不匹配 → 红（**语义后果**：来源页 URL 作为 Referer 交给 github，且 `target="_blank"` 下新页可经 `window.opener` 回访本页）；② `rel="noopener"`（缺 `noreferrer`）→ 正则不匹配 → 红；③ `rel=""` → 正则不匹配 + 空串负断言**双红**；④ `rel="noreferrer noopener"` / `"noopener noreferrer"`（追加或调序）→ **仍绿**（正则判据有意放行——rel 是无序 token 列表，语义等价不该假红） |
| SC-22 正向防空（`项目信息` label、`.vv-about-row` 首行、`仓库` / `许可` 行） | 关于节整体不渲染（组件删 / 路由改 / 页面加载失败 / 没切到关于组）→ 正向断言红 → 不会因整页空白让负断言假绿 |
| SC-22 `构建信息` label 计数 0 / 提交行·标签行 0 / 三外链 0 | ① `AboutSection.svelte:197` 外层 `{#if buildCommitValue !== null}` 门控被去掉；② `buildInfo.ts:23` 的 `!== ''` 判空被去掉（空串当有效 commit）；③ 变体构建的显式空串注入失效（如 env 被 unset → git probe 拿到真 commit / 另一变体产物被伺服错）→ 构建块出现 → 红 |
| SC-23 `构建信息` label 可见 / `项目信息` label 可见 | 外层门控被改成 `buildCommitValue !== null && buildTagValue !== null`（tag 缺席时整块消失）→「构建信息」不可见 → 红；关于节整体不渲染 → 红（防空） |
| SC-23 提交行 href / 文本逐字等值 | commit 注入值丢失（变体脚本 env 被改空 / define 丢失），或 href 模板被改（`AboutSection.svelte:203`）→ 逐字等值红 |
| SC-23 标签行 0 / 无 `/releases/tag/` 与 `/tree/` 外链 / 无「（源码）」文本 | `AboutSection.svelte:210` 内层 `{#if buildTagValue !== null}` 门控被去掉（null tag 也渲染行，外链变 `…/tag/` 与 `…/tree/`）；或 `buildInfo.ts:32` 的 `!== ''` 判空被去掉（空串 tag 当有效 tag）→ 标签行 / 外链 / 「（源码）」文本出现 → 红 |
| SC-22/23 本地缺件 skip 的暴露方式 | 本地未构建变体产物时两条用例 skip（消息写 `pnpm --filter web build:e2e:variants`）→ **本地可能静默缺覆盖**（暴露面见下）：`pnpm lint` / typecheck 不报、`--list` 计数不变；CI 不缺（`tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 两条 + e2e job 消费面自检缺件即红；spec 内 `test.skip(!existsSync(dir) && !process.env.CI, …)` 在 CI 下缺件**硬失败**）。本地全量门禁执行器 `.temp/e2e-gate/run.mjs` 的 web 套件构建已接入 `build:e2e:variants`（变体先、主构建后）→ 非 `--no-build` 时恒构建；`--no-build` 定向门禁需先手工跑一次 `pnpm --filter web build:e2e:variants` |

## 3. 验收行为

### 3.1 SC-01 的翻转面（**有意翻转**，D20 口径登记在案的先例）

- **原断言**：手写中文组名数组 `toEqual(['外观','语言与辅助功能',…14 项])`。
- **翻转后**：读左导航按钮的 `data-gid` 序列，与 e2e 侧独立清单 `SETTINGS_GROUP_IDS` 比对（`apps/web/e2e/settings-groups.ts`）。
- **翻转理由**：组名走 `t()`，**随 locale 变**（会话内切语言组名不就地重渲，重开面板才翻英——frontend-conventions §5 边界⑩）→ 钉中文组名的断言在 en locale 下必假红；且中文组名与产品组表**双写**，新增分组时断言更新点散落在断言体内。
- **配套产品改动**（Task 19，commit `8a372e9`）：`SettingsCenter.svelte:387` 给导航按钮挂 `data-gid={g.id}`——**稳定标识符**（非显示用途，frontend-conventions §3.3），不随 locale 变。
- **组序依据不变**：十四组定稿序 = spec `2026-10-19-settings-center-design.md:33` 的九组 + 五次明示插入（见 §1.1 末行）。
- **翻转不弱化产品语义**：改的是**断言的判别口径**（显示串 → 稳定 id），不是改产品的组序或组集；期望清单与产品组表**互不引用**（产品组表在 `.svelte` 局部常量内，e2e 侧读不到），故新增分组必红、不会自我循环。

### 3.2 SC-20 的组序守恒口径与 locale 交互

- **判据**：`data-gid` 序列在「切组」与「切 locale」两种操作后恒等，且等于 e2e 期望清单。
- **E11（挂载期取值）**：组名是 `groups` 常量数组的 **init 期 `t()` 取值**（`SettingsCenter.svelte:60-69` 注释自陈）→ 会话内切语言组名**不就地重渲**，必须**关闭并重开面板**（或 reload）才翻英。SC-20 据此复刻操作序：语言组切 en → 应用 → 关闭 → 重开 → 再读。
- **非恒真保证**：重开后断言组名已翻英（`Language & accessibility`）且 `html[lang]=en` —— 若面板没真正重开（关闭未卸载 / 重开通道坏掉），该断言红，序列恒等不会退化成恒真。
  - **实测探针（2026-11-21）**：临时删掉重开面板那一步 → SC-20 在「组名翻英」断言处即红（`Expected: "Language & accessibility"` / `element(s) not found`），双 project 均红。
- **跨 locale 的定位口径**：en locale 下 `gotoGroup`（`e2e/settings-center.ts:38-40`，按**组名**匹配）失效 → 本域改用 `[data-gid="…"]` 定位（`gotoGroupById`），并断言激活项的 `data-gid` 同步（避免「点了没生效」被后续序列断言吞掉）。

### 3.3 SC-21 的结构性断言与其边界

- **为什么不是「新增组后守卫自动跟随」**：断言「新增一个组后 `data-gid` 序列断言会红」不可行——测试不能改产品（e2e 不得改产品代码）。故改为**结构性断言**：期望 id 数组 **等于** 产品 `data-gid` 序列，且期望数组的来源是**独立于 `SettingsCenter.svelte` 的一处常量**（`apps/web/e2e/settings-groups.ts`）。
- **五条断言**：① 严格相等（顺序 + 内容）；② 两侧各自无重复；③ 双向包含（无缺漏 / 无多出）；④ 无空 id（`data-gid` 缺失时读取兜底空串）；⑤ 来源独立性（模块 import 面不含产品侧模块 + 期望数组以**字面量**声明）。
- **实测探针（2026-11-21）**：
  - 把期望清单里的 `fonts` / `code` 换序 → SC-20 与 SC-21 双双在「序列 = 期望清单」断言处红（双 project 各红一次 + 重试一次）。
  - 给期望清单模块加一行 `import { SETTINGS_NAV_KEY } from '../src/lib/settings/nav';` → SC-21 在「来源独立性」断言处红。
- **已知边界**：第⑤条是**源码文本级**的结构守卫（扫 import 语句与字面量声明），能挡住「期望清单改为从产品推导」，但不是形式化的独立性证明；产品组表若日后被抽到**可被 e2e import** 的独立模块，则该守卫的适用性需重评（届时的正确形态是继续坚持「期望清单人肉维护、与产品组表互不引用」）。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-settings-center.spec.ts`（SC-01~09 + SC-24/26 + SC-31）+ `apps/web/e2e/b-settings-center-deep.spec.ts`（SC-10~21 + SC-29/30）+ `apps/web/e2e/b-about-build-info.spec.ts`（SC-22/23，spec 内自起静态伺服、临时端口 origin） |
| project | chromium（桌面 1280）+ mobile（375×667 hasTouch）；**SC-09 限 chromium**（自起独立 origin 实例，且需 server 二进制在位，经 `e2eServerBin` 解析），其余双 project 跑 |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；playwright config 的 `webServer` 自动拉起 `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`）；**SC-22/23 例外**：spec 内 `node:http` 静态伺服两份构建变体（`listen(0)` 临时端口、独立 origin），不经 4173 |
| 外网依赖 | **零**（SC-06 的网络字体经 `page.route` 拦截返本地 WOFF2 base64；SC-10 的 kroki.io 全量 abort；SC-09 自起本地 server :4183；SC-22/23 的 `cdn.grammars.test` 全域 abort） |
| 用例规模 | 32 个场景（SC-01~09 十条 + SC-10~21 十二条 + SC-22/23 两条 + SC-24/26 两条 + SC-29/30 两条 + SC-31~34 四条）× 2 project = 64 个 test（SC-09 限 chromium）；原 22 场景面定向门禁实测 **43 passed / 1 skipped**（唯一的 skip 是 SC-09 的 project 级取舍：mobile 不跑独立 origin 实例）；SC-22/23 本地缺变体产物时 skip（CI 不缺、缺件硬失败），SC-24 / SC-26 均为纯 DOM 断言（无时序面）；SC-29/SC-30 经 t9-fix（78 passed / 8 skipped，含 SC-29）与 t10a（121 passed / 3 skipped，含 SC-30）双 project 定向门禁全绿；SC-31 经 t16 双 project 定向门禁全绿 |
| 装置 | `e2e/settings-center.ts`（开页 / 切组 / 应用 / 关闭）、`e2e/settings-groups.ts`（期望清单 + `data-gid` 序列读取）、`e2e/tabbar-menu.ts`（融合菜单）、`e2e/b-markdown-html-docs-helpers.ts`（`injectDir` / `openTreeFile`，SC-10 注入 md 源）；`b-about-build-info.spec.ts` 内置静态伺服（域特有装置，照 `b-sw-runtime-cache.spec.ts` 的 `startFixture` 形态收窄） |
| 定向门禁 | `node .temp/e2e-gate/run.mjs --label p3-sc --spec e2e/b-settings-center.spec.ts --spec e2e/b-settings-center-deep.spec.ts --spec e2e/b-about-build-info.spec.ts --no-build`（门禁执行器为本机工具，不入库——`.temp/` 在 `.gitignore`；`--no-build` 时须先备好主产物与两份变体产物 `pnpm --filter web build:e2e:variants`） |

### 4.2 夹具与数据

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| `sc10-plantuml.md` | ```plantuml``` 围栏图（source 模式文档级生效的载体） | SC-10 |
| `vviewer:settings` 直写 | 预置 `fonts.codeSize=16` / `diagrams.modes.plantuml=kroki` / `excludedPatterns` 2000 条 / `autoRefresh=false` / `themeMode` | SC-11/12/16/17/19 |
| kv 直构种子 | `workspaces` / `tabs` / `dirHandle` 三键（`seedKv` 自带五 store 幂等补建） | SC-15 |
| `navigator.storage` mock | `estimate` 递增 + `persisted=true` + `persist=true` | SC-07 |
| `navigator.storage` mock（deny/grant 对照） | 初始 `persisted=false` + `persist=false`（`window.__vvPersistOk` 可翻 true 作授予对照）+ `estimate` 正常返回 | SC-31 |
| `sessionStorage.vv:server-health` | `{version, capabilities, searchEngine, roots}` 注入 | SC-07 / SC-31（version=`9.9.9-mismatch` 触发版本不一致 warn） |
| 构建期注入的 git 身份 | `VV_BUILD_COMMIT=abc1234` / `VV_BUILD_TAG=v9.9.9-e2e`（本地 `build:e2e` 脚本与 CI e2e-prep 构建步**两处同值**）→ 构建信息块的 commit/tag 断言成恒真面 | SC-07 / SC-24 |
| 构建变体产物（SC-22/23） | `VV_BUILD_VARIANT=no-commit` + 双显式空串 `VV_BUILD_COMMIT=` / `VV_BUILD_TAG=` → `apps/web/build-variant-no-commit/`；`VV_BUILD_VARIANT=no-tag` + `VV_BUILD_COMMIT=abc1234` + `VV_BUILD_TAG=` → `apps/web/build-variant-no-tag/`（显式空串 = 显式不可得、不回退 git 探测；两份产物独立目录，不污染主产物；`pnpm --filter web build:e2e:variants` 顺序构建） | SC-22 / SC-23 |
| 伪运行时缓存 | `caches.open('vv-sc16-runtime')` + `workbox-precache-sc16-fake` 两类名 | SC-16 |
| 导入文件 | `{schemaVersion, exportedAt, settings}` 形（`exportFile` 局部构造，`schemaVersion` 可调） | SC-04/11/13/14/16/17 |

### 4.3 边界与注意事项

1. **组名定位只供 zh locale**：`gotoGroup`（按组名匹配）在 en locale 下失效 → 跨 locale 用例一律用 `data-gid`（本域新增的 `gotoGroupById`）。既有 zh locale 用例沿用 `gotoGroup` 不动。
2. **`data-gid` 是唯一稳定判别口**：组名（显示串）随 locale 变、`groups` 组表在 `.svelte` 局部常量内 e2e 读不到 → 任何新增的跨 locale 断言都应取 `data-gid`（frontend-conventions §3.3）。
3. **期望清单是人工同步点**：新增 / 删除 / 换序分组必须同步 `apps/web/e2e/settings-groups.ts`，否则 SC-01 与 SC-20 同时红（这是**设计意图**，不是缺陷）。
4. **SC-09 的独立 origin**：自起 server 于 :4183 并用独立临时目录，避免 SW 注销 / 清缓存波及 4173 共享源的并行用例。**二进制解析（2026-12-20 修 CI 盲区，同 BUG-39 模板）**：经 `e2eServerBin.ts` 统一解析（env `VV_E2E_SERVER_BIN` → 本地 debug/release 按 mtime 取较新），CI 由 e2e job env 指向下发的 debug 产物 → **CI 下缺件直接抛错红**（不再恒 skip），本地缺件仍 skip 并给指引；`waitHealthy` 抬到 180s（debug 冷启动实测 ~40-51s），`test.setTimeout` 抬到 240s。
5. **本域零产品改动面（2026-11-21，SC-20/21）**：本轮只新增用例与文档，`data-gid` 的产品改动在 Task 19 已落地（commit `8a372e9`）→ 不新增 UI 元素、不改类名（`.vv-*` e2e 锚不动），无需语义清单新登记条目。
6. **SC-24 的零产品改动面（2026-12-13）**：只新增 e2e 用例与文档行；断言面全在既有 DOM（`.vv-about-row` 的 `aria-label` 属性）→ 不动产品代码、不动目录值。**判据升到「逐字等值」的后果**：zh 目录文案若被改写（如 `settings.about.commitLinkAria` 从「提交 {hash}」改成别的措辞），本用例即红——这是**设计意图**（SC-07 的正则子串判据放过了这类漂移），改文案时须同步本用例的期望串。
7. **SC-26 的零产品改动面（2026-12-13）**：只新增 e2e 用例与文档行；断言面全在既有 DOM（`target` / `rel` 属性）→ 不动产品代码、不动目录值。**判据分档**：`target` 是单值枚举 → **逐字等值** `'_blank'`；`rel` 是**无序 token 列表** → 用**正则** `/noreferrer/`（追加 `noopener` 或调序与 `'noreferrer'` 语义等价，不该假红；缺 `noreferrer` 必红）。现状三条链的 `rel` 均写作单 token `rel="noreferrer"`（`AboutSection.svelte:205/217/223`）——`noreferrer` 在现代浏览器已隐含 `noopener` 语义（目标页拿不到 `window.opener`）。
8. **SC-22/23 的零产品改动面（2026-12-20）**：只新增构建变体路径开关（`vite.config.ts` 的 `VV_BUILD_VARIANT`，未设时主产物路径逐字不变）、两份构建变体产物、新 spec 与 CI/文档接线；不动 `AboutSection.svelte` / `buildInfo.ts` / `vite.gitInfo.ts`，不动目录值（en 侧构建块值为英文，未改）。**缺件语义**：本地缺变体产物时 skip（覆盖缺口暴露面见 §2.1 末行），CI 下缺件硬失败（`test.skip` 条件带 `!process.env.CI` + 消费面自检双保险）。**静态伺服收窄**：只对导航请求（`Accept` 含 `text/html`）回退 `index.html`，其余未知路径 404（与 server `serve_index` 的 SWR-DEF-01 同口径）。

9. **SC-31 的零产品改动面（2026-12-22 Task 16）**：只新增 e2e 用例与文档行；断言面全在既有 DOM（`.vv-settings-warn` / `.vv-about-row` / `.vv-settings-note` / `.vv-storage-cats`）与目录值，不动产品代码、目录值。前端版本期望直读 `apps/web/package.json`（构建期 `__APP_VERSION__` 同源），服务端版本由会话缓存注入，warn 逐字句式对目录值漂移敏感。
