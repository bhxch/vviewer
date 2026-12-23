# zen 退出路径与断点几何 — e2e 场景（shell-zen-breakpoints 域：LZ- 段续编 LZ-16 起）

> 来源 plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.7（域 7 shell-zen-breakpoints）+ spec A `docs/superpowers/specs/2026-11-12-shell-toc-and-collapse-design.md`（zen 目录入口双浮钮 / zenSide 会话态 / 断点分流）与布局自由化 spec 2026-10-19 §2/§3（断点几何）。
>
> 脚本：`apps/web/e2e/b-shell-zen-breakpoints.spec.ts`（新建域文件，未改动任何既有 spec）。
>
> 编号续接：既有 LZ-01..15 落在 `apps/web/e2e/b-layout-zen.spec.ts`（LZ-01~07 + mLZ-01~05）与 `apps/web/e2e/b-layout-zen-deep.spec.ts`（LZ-08/09/11~15 + mLZ-06；2026-12-21 续 LZ-30、2026-12-22 续 LZ-31、2026-12-23 续 LZ-32~35 与 mLZ-07 亦落该文件）；**LZ-10 为顶栏退役后的空号，不复用**。本域自 LZ-16 起续编；LZ-19 / LZ-23 虽走 mobile project，沿用域计划 §3.7 的 LZ- 编号（域内编号段统一，不另起 mLZ- 前缀）。LZ-24..29 为复核补场景（见 §4.3 r5）。
>
> **2026-11-21 补（D-5 缺陷收官）**：本域 §4.4 原登记的两条缺口（SZB-D1 进入 toast 残留 / SZB-D2 移动端 history 守卫未消费）经产品修复——zen 非 `toggleZen` 退出路径收口统一退出通道（`applyZenExitEffects` / `leaveZen`，`AppShell.svelte:594-616`）——后转为正式场景 **SZB-D1 / SZB-D2**（沿用原追踪号作场景号：同一缺口同一号，便于回溯；见 §2 场景清单与 §4.4）。

## 1. 目的与来源

本域补四块既有锚的空隙——它们都是「只有浏览器里、且只在特定断点或特定退出通道下才成立」的语义，纯单测与既有 e2e 都钉不到：

1. **zen 的非 `toggleZen` 退出路径**（LZ-16 / LZ-17）。设置中心「布局」节的「重置专注模式」是第二条退出 zen 的通道：它写设置中心草稿、应用后经 `saveSettings` 订阅链落到 AppShell，**不经 `toggleZen` 的退出分支**。既有锚只有 `toggleZen` 一条退出路径（LZ-05 桌面 Ctrl+Alt+Z / mLZ-01 浮钮 / mLZ-02 返回键），因此「zen 退出时 `zenSide` 会话态是否一并复位」「未落盘的草稿会不会误伤生效态」这两条不变量零覆盖。
2. **601–900px 平板段几何**（LZ-21 / LZ-22 / LZ-26）。playwright 只跑 1280（chromium project）与 375（mobile project）两个视口，**平板段完全无锚**：左栏收抽屉、右栏留在流内、仅右栏折叠钮可见、中缝调宽把手全隐这套断点分流，以及该段左右两侧 zen 浮钮走**不同通道**（左：≤900px 开左抽屉；右：仅 ≤600px 才开右抽屉，601–900px 只置侧），既有 LZ-01..15 与 mLZ-01..06 均未覆盖。
3. **≤600px 手机段右抽屉对照面**（LZ-23）。既有 mTOC-03 钉了 ≤600px 右浮钮的右抽屉通道（返回键两段），但**没有与 601–900px 的「流内放行」构成断点分流对照**，也没有覆盖 zen 全件 chrome 覆盖对抽屉入口浮钮的压制面。
4. **zen 浮钮状态机的未覆盖分支**（LZ-24 / LZ-25 / LZ-27 / LZ-28 / LZ-29）：同侧再点 = 关、异侧切换 = 关旧开新、进入 toast 的断点分档、history 守卫压栈的断点门、zen 内 chrome 全覆盖——五组分支在全库零锚（既有浮钮用例都只点一次、都在单一断点上）。
5. **设置中心退出 zen 的副作用面**（SZB-D1 / SZB-D2，2026-11-21 D-5 补）。`toggleZen` 之外的退出路径此前只复位 `zenSide`：进入 toast 残留至 4.5s 定时器到点（盖住恢复后的 chrome）、移动端 `history.state.vvZen` 守卫项仍在（返回键语义被 `zenPopAction` 劫持）。产品收口到统一退出通道（`applyZenExitEffects` / `leaveZen`）后，这两面成为可执行判据。

对应源码锚（链路自上而下）：

| 环节 | 位置 | 行为 |
| --- | --- | --- |
| zen 进出主路径 | `apps/web/src/lib/AppShell.svelte:610-627` `toggleZen` | 进入分支写盘 zen=true + 弹 toast + `zenGuard.update(true, …)`；**退出分支委派 `leaveZen(viaPopstate)`**（本函数不再自行写盘——先写盘会让 `leaveZen` 的 `loadSettings()` 读到 zen=false 而幂等早退，退出副作用落空） |
| zen 退出副作用层 | `AppShell.svelte:649-653` `applyZenExitEffects(viaPopstate)` | 统一退出通道的本地副作用层（从原退出分支体原样抽出，零新增）：`zenSide = 'none'` / `clearTempTimers()` / `dismissZenToast()` / `zenGuard.update(false, …)`；**不写盘**（写盘归 leaveZen 层，否则设置中心路径 `saveSettings → notify → 同一回调` 无限递归）；退出只重置 zenSide 不关抽屉（中性动作零回滚） |
| zen 退出层 | `AppShell.svelte:665-670` `leaveZen(viaPopstate)` | toggleZen 的对偶（幂等）：`loadSettings()` → 已非 zen 直接返回（不重复写盘）→ `exitZenLayout` → `saveSettings` → `applyZenExitEffects(viaPopstate)` |
| zen 非 toggleZen 退出 | `AppShell.svelte:970-1002` `onSettingsChanged` | `:991` `const prevZen = settings.layout.zen`（旧值捕获须先于副本赋值）→ `:992` `settings = s` → `:1002` `if (prevZen && !s.layout.zen) applyZenExitEffects(false)`——设置中心路径的退出副作用点（**只在真跃迁 true→false 时触发**，否则任意设置变更都会误消费守卫） |
| 草稿写入口 | `apps/web/src/lib/settings/LayoutSection.svelte:37-40` `resetZen`（按钮 `:119`，`aria-label` = `settings.layout.zenResetAria` =「重置专注模式」） | 只写 `draft.layout.zen = false` + `touch()`——**不落盘**；落盘唯一时机是「应用」 |
| 草稿落盘链 | `apps/web/src/lib/SettingsCenter.svelte:176-194` `doApply` → `settingsDraft.commit` → `stores/settings.saveSettings`（`:381-384` 落盘 + 同步 `notify`） | 应用后 AppShell 的 `onSettingsChanged` 订阅被同步调用 → zen 退出 + zenSide 复位 |
| 脏态关闭确认 | `SettingsCenter.svelte:204-213` `requestClose` + `:492-516` 确认条 | 脏态下 Esc 只弹确认条（「应用并关闭 / 放弃并关闭 / 继续编辑」），不直接关页；「放弃并关闭」= `doDiscard()` + `close()`，**不写盘** |
| zen 目录入口浮钮 | `AppShell.svelte:681-692` `toggleZenSide` | `:682-685` 同值再点走 `closeZenSide`（toggle 语义）；`:686` 置 `zenSide`（单值覆盖 = 异侧关旧开新）；`:687-688` 左栏在 ≤900px 复用抽屉状态机；`:689-690` 右栏**仅 ≤600px** 开右抽屉 |
| zen 侧显式关闭 | `AppShell.svelte:699-707` `closeZenSide` | `zenSide` 归位 + **断点下关对应侧抽屉**（Esc / 返回键 / 同侧再点通道，与中性退出分支语义相反） |
| zen chrome 覆盖 | `apps/web/src/app.css:431-433` | `.vv-shell.zen` 下双栏 / 折叠竖条 / 调宽把手 / 抽屉浮钮 / 右抽屉入口全 `display:none`（特异性 (0,3,0)） |
| zen 条件放行 | `app.css:441-444` | `data-zen-side` 在场只放行**对应 aside 本体**（不放行 toggle），并锁栏内切换器 |
| 断点几何（全局样式） | `app.css:349` / `:371-381` / `:382-384` | 基态 `.vv-strip, .vv-colhandle, .vv-collapse-btn` 全隐；≥901px 放开 colhandle 与 collapse-btn；601–900px 只放开 `.vv-collapse-right` |
| 断点几何（壳层样式） | `AppShell.svelte:2085-2125` / `:2126-2156` | ≤900px 左栏抽屉化（`position: fixed` + `translateX(-100%)`，`.drawer` 时 `transform:none`）；≤600px 右栏抽屉化 + `.vv-right-toggle` 入口 |
| toast 断点分档 | `AppShell.svelte:618-620` + `i18n/catalogs/zh-CN/shell.ts:9-10` | `isDrawerBreakpoint()` 为真 → `shell.zen.toastMobile`（「点右下角 ✕ 或按返回键退出」），否则 `toastDesktop`（「按 Esc 或 Ctrl+Alt+Z 退出」） |
| 守卫压栈断点门 | `apps/web/src/lib/zenGuard.ts:66-75` + `AppShell.svelte:620`（进）/ `:653`（退） | 进 zen 仅在 `drawerBreakpoint`（≤900px）时 `arm()` 压 `{vvZen:1}`；≥901px 不压 |

## 2. 场景清单

公共装置（不新造）：`b-markdown-html-docs-helpers.ts` 的 `injectDir`（`__vvOpenDirImpl` 本地管线注入）+ `openTreeFile`（树行点击开文件，**≤900px 的抽屉适配经 `drawer.ts` 的 `openDrawerIfNarrow`/`closeDrawerIfOpened` 成对传递**）；`drawer.ts` 的 `openDrawerIfNarrow`（开左抽屉）；`settings-center.ts` 的 `gotoGroup` / `applySettings`；`tabbar-menu.ts` 的 `primeUiInteractive`（交互就绪门）。本地副本（spec 间不互 import）：`layoutOf` / `zenSideState` / `styleOf` / `leftDrawerOpen` / `sideRightEdge` / `zenGuardState` / `enterZenByKey` / `openSettingsByKey` / `waitZenGuardConsumed` / `resetZenInDraft`。

**与既有锚的重叠备案**（本域不复制既有 spec 的用例体，只在差量处加断言；既有 spec 按约定 5/11 不改）：

| 本域场景 | 既有同族锚 | 差量 |
| --- | --- | --- |
| LZ-19 前半（浮钮退出） | mLZ-04（`b-layout-zen.spec.ts:455-486`） | `data-zen-side` 移除一条（`.vv-drawer-toggle` 回归可见一条与 mLZ-04 同构，保留以满足本域期望清单） |
| LZ-19 后半（返回键退出） | mTOC-02（`b-shell-toc.spec.ts:390-422`） | 「浮钮 vs 返回键」同装置对照 + 守卫重压断言 + 抽屉关闭的渲染态几何判据 |
| LZ-21 的折叠钮/浮钮四条 | UFB-07a/UFB-07c（`b-user-feedback.spec.ts:573-610`） | 同断点带不同宽度；本域差量在 colhandle 全隐、左栏抽屉形态完全出屏、右栏流内三项 |
| LZ-22 的 Esc 两段 | TOC-04（`b-shell-toc.spec.ts:227-233`） | 同一状态机在 601–900px 断点的复跑；本域差量在断点分流（不带 `rightopen`、右栏 `position: static`） |
| LZ-23 的右抽屉通道 | mTOC-03（`b-shell-toc.spec.ts:424-452`） | 与 LZ-22 的断点分流对照 + zen 内 `.vv-right-toggle` 恒隐藏 / 退出后回归 |

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| LZ-16/草稿 | 桌面（chromium）；注入 md 目录并打开（目录数据非空 → zen 双浮钮在场）；Ctrl+Alt+Z 进 zen；点 `.vv-zen-toc-left` 开左侧（`data-zen-side="left"`） | ① Ctrl+, 开设置中心；② 读「应用」态（**否定前提**）；③ `gotoGroup('布局')`；④ 点 `aria-label="重置专注模式"` 的按钮（只改草稿）；⑤ 读节面与生效态 | ① 刚打开时草稿=生效值 → `.vv-sc-apply` **disabled**；② 点重置后：节面切到「非 zen」分支（重置钮计数 0）、脏态成立（`.vv-sc-apply` **enabled**，与①构成可证伪前后对照）；③ **生效态零污染**：`.vv-shell` 仍带 `zen` 类、`data-zen-side="left"` 仍在场、落盘 `vviewer:settings.layout.zen` 仍为 `true`、左栏仍锁目录视图（`.vv-side .vv-tree` 隐藏） | —（本域新增锚） |
| LZ-16/应用 | 同 LZ-16/草稿 ①③④ | ⑤ 点 `.vv-sc-apply`（落盘）；⑥ 读壳层与落盘态 | ① zen 随落盘退出：`.vv-shell.zen` 计数 0、落盘 `layout.zen` = `false`；② **zenSide 复位不变量**：`data-zen-side` 属性移除（读回 `null`）；③ 左栏恢复可见且内容回到树视图（`.vv-side` 可见、`.vv-side .toc` 计数 0、`.vv-side .vv-tree` 可见、`.vv-left-switch` 回归可见——zen 内被 `app.css:443` 锁隐藏） | — |
| SZB-D1 | 桌面（chromium）；注入 md 目录并打开（目录数据非空 → zen 双浮钮在场）；Ctrl+Alt+Z 进 zen；Ctrl+, 开设置中心 → `gotoGroup('布局')` → 点「重置专注模式」（同 LZ-16/应用 装置，差量在断言面） | ① 读 toast（**否定前提**：进入 zen 弹出的退出通道提示在）；② 点 `.vv-sc-apply`（落盘）；③ 读壳层与 toast | ① zen 随落盘退出（`.vv-shell.zen` 计数 0）；② toast **立即收回**（`.vv-toast` 计数 0，**断言超时限定 1s**）——不等 4.5s 定时器到点。应用前 toast 仍在场构成可证伪前后对照；超时须收紧，否则 4.5s 定时器到点会被 5s 默认超时自愈 → 断言恒真 | D-5（原 SZB-D1 登记缺口 → 本轮收口） |
| SZB-D2 | mobile project（375×667 ≤600px）；注入并打开 md（树行点击经抽屉适配）；Ctrl+Alt+Z 进 zen | ① 读 `history.state.vvZen`；② Ctrl+, 开设置中心 → `gotoGroup('布局')` → 点「重置专注模式」→ `.vv-sc-apply`；③ 等守卫消费后复读 | ① 移动断点进 zen **压守卫**（`history.state.vvZen` = 1，`zenGuard.ts:66-75` 的 arm 门）；② zen 随落盘退出（`.vv-shell.zen` 计数 0）；③ 守卫**被消费**（`history.state.vvZen` 读回 null）——`history.back()` 异步落定，必须经 `waitZenGuardConsumed(page)` 轮询（禁同步断言） | D-5（原 SZB-D2 登记缺口 → 本轮收口） |
| LZ-17 | 桌面；进 zen → 点 `.vv-zen-toc-left` 开左侧 → Ctrl+, → `gotoGroup('布局')` → 点「重置专注模式」 | ① Esc（脏态 → 确认条）；② 点「放弃并关闭」；③ 读生效态 | ① 确认条在场（`.vv-sc-confirm` 可见）且设置中心**未关**（脏态下 Esc 不直关）；② 关闭后 `.vv-settings-center` 计数 0；③ **零污染**：`.vv-shell` 仍带 `zen` 类、`data-zen-side="left"` 仍在场、落盘 `layout.zen` 仍为 `true`、左栏仍是目录视图 | — |
| LZ-19 | mobile project（375×667）；注入并打开 md（目录数据非空）；`openDrawerIfNarrow` → 点 `.vv-drawer-zen` 进 zen → 点 `.vv-zen-toc-left` 开左抽屉（`zenSide='left'`，抽屉开） | ① 走浮钮退出（`.vv-zen-exit`）；② 读抽屉几何；③ 等守卫项被消费后对照：重进 zen → 开左抽屉 → `page.goBack()`；④ 退出 zen 后读抽屉几何 | ① 浮钮退出：`.vv-shell.zen` 计数 0、`data-zen-side` 移除、**抽屉开合位不变**（左栏渲染态包围盒右缘 > 0 = 仍在屏内）；② 返回键路径：`.vv-shell.zen` 计数 **1**（zen 保持）、`data-zen-side="left"` 移除、`.vv-shell.drawer` 计数 0、守卫项**重压**（`history.state.vvZen` = 1）；③ 退出 zen 后左栏重新渲染：包围盒右缘 ≤ 0（**完全出屏** = 抽屉确已被 `closeZenSide` 关掉） | — |
| LZ-21 | chromium project 内 `page.setViewportSize({width:700,height:800})`；注入并打开 md | ① 读 700px 下的几何（computed display/position/transform + 包围盒）；② `setViewportSize` 到 1100×800 复测 | ① 700px：`.vv-side` 为 `position: fixed`、包围盒 `x < 0` 且**右缘 ≤ 0**（抽屉形态、完全出屏）；`.vv-right` 为 `position: static`（流内静态定位）且可见、`transform` 为 `none`；`.vv-collapse-right` `display: block`、`.vv-collapse-left` `display: none`；两个 `.vv-colhandle` 均 `display: none`；`.vv-drawer-toggle` 可见、`.vv-right-toggle` 不可见；② 1100px：两个 `.vv-colhandle` 恢复 `display: block`、双折叠钮 `display: block`、`.vv-side` 与 `.vv-right` 均 `position: static`（右栏仍在流内）、`.vv-right-toggle` 仍不可见 | — |
| LZ-22 | chromium project；`setViewportSize({width:700,height:800})` → 注入并打开 md（目录数据非空）→ Ctrl+Alt+Z 进 zen | ① 点 `.vv-zen-toc-right`；② 读壳层与右栏；③ Esc ×2 | ① `.vv-shell.zen[data-zen-side="right"]` 计数 1；② **该段右栏非抽屉**：`.vv-shell.rightopen` 计数 0、`.vv-right` `position: static` 且可见、栏内仅目录（`.vv-right .toc` 可见、`.vv-right-switch` `display: none`）；③ Esc 第一段只关侧（`data-zen-side` 移除、`.vv-shell.zen` 计数 1），第二段退 zen（`.vv-shell.zen` 计数 0、落盘 `layout.zen` = `false`） | — |
| LZ-23 | mobile project（默认 375×667 ≤600px）；注入并打开 md（树行点击经抽屉适配）；Ctrl+Alt+Z 进 zen | ① 点 `.vv-zen-toc-right`；② 读右栏与浮钮；③ **走浮钮退出**（移动端原生通道）；④ 读退出后的浮钮 | ① **右抽屉通道**：`.vv-shell.zen.rightopen` 计数 1（与 LZ-22 的「不带 rightopen」相反）、`data-zen-side="right"` 在场、`.vv-right` `transform` 落定为 `none`（抽屉滑入）、`.vv-right .toc` 可见、`.vv-right-switch` `display: none`；② **zen 内 `.vv-right-toggle` 恒隐藏**（`app.css:433` 全件 chrome 覆盖 (0,3,0) 压过 scoped 媒体查询 (0,2,0)）；③ 退出（浮钮，中性动作）后 `.vv-shell.zen` 计数 0、`.vv-shell.rightopen` 计数 1（抽屉开合位不回滚）；④ 退出 zen 后 `.vv-right-toggle` **回归可见**（≤600px 抽屉入口回来，`AppShell.svelte:2145`） | — |
| LZ-24/桌面 | 桌面（1280px）；进 zen → 点左浮钮（`data-zen-side="left"`，左栏放行 + 栏内目录视图在场） | ① 再点同一个左浮钮；② 读侧态与栏内视图 | ① 同侧再点 = 关（`toggleZenSide :586-589` 同值分支）：`data-zen-side="left"` 移除、`.vv-shell.zen` 计数 **1**（关侧不退 zen）；② 左栏回到 zen chrome 覆盖的隐藏态（`.vv-side` hidden）、栏内目录视图随之撤下（`.vv-side .toc` 计数 0） | — |
| LZ-24/平板 | 平板段（700px，chromium project 内 `setViewportSize`）；进 zen → 点左浮钮（该段左栏走抽屉通道：`drawer` 类在场 + 栏内目录视图在场） | ① 再点同一个左浮钮；② 读侧态与抽屉类；③ Esc 退 zen 后读几何 | ① 同侧再点：`data-zen-side` 移除、`.vv-shell.zen` 计数 1；② **抽屉一并被关**（`.vv-shell.drawer` 计数 0 —— `closeZenSide :606-610` 的断点语义，与 LZ-24/桌面的「无抽屉可关」形成断点对照）；③ 退出 zen 后左栏渲染态包围盒右缘 ≤ 0（完全出屏 = 抽屉确已关闭） | — |
| LZ-25 | 桌面（1280px）；进 zen → 点左浮钮（`data-zen-side="left"`，左栏可见） | ① 点右浮钮；② 读侧态与两栏 | ① 异侧切换 = 关旧开新（`zenSide` 单值覆盖）：`data-zen-side="right"` 在场、`data-zen-side="left"` 移除；② 左栏重新隐藏（条件放行只认当前侧）、右栏放行且栏内仅目录（`.vv-right` 可见、`.vv-right .toc` 可见、`.vv-right-switch` `display: none`）——防「两栏同时放行」的静默几何缺陷 | — |
| LZ-26 | 平板段（700px，chromium project 内 `setViewportSize`）；进 zen → 点左浮钮 | ① 读抽屉通道与右栏；② 与 LZ-22 的右侧分流对照 | ① **左栏走抽屉通道**（该段左右不对称）：`.vv-shell.drawer` 计数 1、`data-zen-side="left"` 在场、`.vv-side` 可见、`.vv-side .toc` 可见、抽屉滑入（渲染态包围盒右缘 > 0）；② 同段右栏仍在流内且**未被放行**：`.vv-right` hidden、`.vv-shell.rightopen` 计数 0——与 LZ-22 的「右浮钮不带 rightopen」构成同段左右对照 | — |
| LZ-27 | 平板段（700px）→ 桌面段（1100px），chromium project 内 `setViewportSize` | ① 700px 进 zen 读 toast 文案；② Esc 退 zen；③ 1100px 进 zen 读 toast 文案 | ① 平板段走**移动端**退出通道文案「已进入专注模式：点右下角 ✕ 或按返回键退出」（`isDrawerBreakpoint()` 为真）；② 桌面段走**桌面**文案「已进入专注模式：按 Esc 或 Ctrl+Alt+Z 退出」——既有锚只在 1280px 断言过桌面文案，平板段分档此前零覆盖 | — |
| LZ-28 | 桌面段（1100px）→ 平板段（700px），chromium project 内 `setViewportSize` | ① 1100px 进 zen 读 `history.state.vvZen`；② Esc 退 zen；③ 700px 进 zen 读 `history.state.vvZen`；④ Esc 退 zen 后复读 | ① 桌面段（≥901px）**不压守卫**（`history.state.vvZen` 为 null）；② 平板段（≤900px）**压守卫**（`history.state.vvZen` = 1，`zenGuard.ts:66-70`）；③ 退出（非 popstate 通道）消费守卫项 → 复读为 null——守卫压栈只认断点，与「是不是移动设备」无关 | — |
| LZ-29 | 桌面（1280px）；进 zen | ① 读调宽把手 / 折叠钮；② Esc 退 zen → 折叠右栏（竖条在场）→ 再进 zen，读折叠竖条 | ① zen 内 chrome 全覆盖：两个 `.vv-colhandle` 与两个 `.vv-collapse-btn` 均 `display: none`（调宽把手 = 误拖调宽入口；折叠钮 = zen 临时触发 `leftCollapsed/rightCollapsed` 落盘）；② 折叠竖条在 DOM 但 `display: none`（`.vv-strip[data-side="right"]` hidden，元素保留） | — |
| LZ-30 | 桌面（chromium）；drop 注入含图 markdown（`zen-overlays.md`：标题 + `needle line` + data: PNG 图）并自动激活 → Ctrl+Alt+Z 进 zen；按序：① Ctrl+Shift+F 开全局搜索（`.vv-gsearch`）→ Esc；② `/` 开文件内搜索（`.vv-search-panel`）→ Esc；③ 点 `img[data-md-lightbox]` 开灯箱（`#md-lightbox-overlay`）→ Esc；④ 无浮层 Esc | ①②③ 每层 Esc **只关对应浮层**且 `.vv-shell.zen` 计数恒 1（全局搜索/文件内搜索/灯箱均入册 `OVERLAY_SELECTOR`；灯箱 id 常量入册修复 `a69c0b3c`）；④ 无浮层 Esc 退 zen：`.vv-shell.zen` 计数 0、落盘 `layout.zen=false`、`.vv-side`/`.vv-right`/`.vv-tabbar`/`.vv-markdown` 均复原可见 | —（2026-12-21 真实资源补强批；导出面板为 MetaPanel in-flow 非浮层，不纳入） |

| LZ-31 | 375×667 窄视口（**双 project**：chromium + mobile）；`openDrawerIfNarrow` 打开左抽屉 → Ctrl+, 开设置中心 → Esc → Ctrl+P 开快速打开 → Esc → Ctrl+Shift+F 开全局搜索 → Esc → 融合菜单腿（见下）→ 最后 `closeDrawerIfOpened` 收抽屉 | ① 设置中心/快速打开/全局搜索可见、抽屉保持开态（`.vv-shell.drawer` + `.vv-side` fixed/transform none）、**遮罩 `.vv-drawer-backdrop` 垫底在场**（D7 P-C4 起，被面板层 30 压住但不撤场）、无横向溢出（`scrollWidth <= innerWidth + 1`）；② Esc 只关浮层（overlay 计数 0）、抽屉与遮罩状态不变；③ **融合菜单腿实测定形**：无键盘通道、触发钮在 tabbar（无 z-index）被抽屉本体（z 20 模态层，宽 min(80vw,300px) 盖住 tabbar 左端；遮罩与抽屉同层同拦截面）覆盖（`elementsFromPoint` 点位 `closest('.vv-side')` 命中）——「抽屉开 × `.vv-tbmenu-pop` 开」叠加窄视口不可达（抽屉是模态层，tabbar 触发面在拦截面内）；锚定可达路径：点遮罩收抽屉 → 触发钮恢复可点 → `openMenu` 浮层可见 → Esc 只关菜单不退 zen；④ 收抽屉后回落关态且遮罩撤场。产品语义：抽屉开合位独立于 overlay（打开 overlay 不自动收抽屉）；遮罩/点外/Esc 关闭已随 D7 落地（LZ-32/33） | —（2026-12-22 簇 5 缺口补强 Task 15，P-C4 partial；2026-12-23 D7 落地扩展遮罩断言 + 评审 F1 补全局搜索/融合菜单腿） |

| LZ-32 | 375×667 窄视口（双 project）；关态起手 → `openDrawerIfNarrow` 开左抽屉 → 点遮罩（`position: {x:340, y:333}`——左抽屉宽 min(80vw,300px)=300，点位落抽屉外遮罩上）→ 复开复点 | ① 关态 `.vv-drawer-backdrop` 计数 0（`{#if}` 门，非恒挂壳）；② 开态遮罩在场且无横向溢出；③ 点遮罩收抽屉（`.vv-shell.drawer` 判据回落）+ 遮罩撤场（计数 0）+ `.vv-shell.zen` 计数恒 0（点外关闭零 zen 联动）；④ 复开复点通道可重复 | —（2026-12-23 D7 P-C4） |

| LZ-33 | 375×667 窄视口（双 project）；① 开抽屉 → Esc；② 开抽屉 → Ctrl+P → Esc；③ 开左抽屉 + `ensureRightDrawer` 开右抽屉 → Esc；④ 开抽屉 → `.vv-drawer-zen` 进 zen → Esc | ① **抽屉层档**：Esc 关抽屉（drawer 判据回落）+ 遮罩撤场 + `.vv-shell.zen` 计数 0（不退 zen——从未进入）；② **浮层优先不变**：Esc 只关快速打开（计数 0），抽屉与遮罩保持；③ **双抽屉同关**：Esc 一次收在场两面（`.vv-shell.rightopen` 计数 0 + 遮罩撤场）；④ **zen 中抽屉态**：遮罩撤场（`{#if}` 非 zen 门），Esc 退 zen（抽屉层不在 zen 的 Esc 链内），退出后抽屉还原进入前开合（mLZ-04 语义）+ 遮罩回归 | —（2026-12-23 D7 P-C4） |

| LZ-34 | 桌面（chromium 1280×720）；boot 后 Ctrl+, 开设置中心 → Esc；Ctrl+Alt+Z 进 zen（自校验重试，LZ-13 口径）→ Esc 退 zen | 全程 `.vv-drawer-backdrop` 计数恒 0——桌面无抽屉机制（浮钮 display:none、drawers 恒 CLOSED、zen 浮钮桌面分支不动抽屉开合位），遮罩判定（断点 × 开合）恒 false；overlay 与 zen 的开合都不引出遮罩（D7 桌面零变化约束） | —（2026-12-23 D7 P-C4） |

| LZ-35（P-D8 补锚，2026-12-23 残余收口批 Task 18；chromium only——桌面右栏 in-flow 几何面，mobile 的 zen 目录入口走右抽屉通道由 LZ-23/mTOC-03 承载） | 桌面（chromium）；drop 注入 `zen-sandbox.html`（沙箱 iframe 载体）→ 进/退 zen 断言；再 drop 注入 `zen-outline.py`（class×1 + 方法×2 + 顶层函数×2 = 5 定义，引用不进视图）→ 右栏切换器出现（大纲到货信号，OUT 域同口径）+ 默认落位目录视图 + `.vv-outline li` 恰 5 → Ctrl+Alt+Z 进 zen | ① HTML 腿：zen 中 `.vv-html-frame` 照常可见（chrome 覆盖只隐侧栏/浮钮，不动查看器内容）、sandbox 属性在场；② 大纲腿：zen 中 `.vv-right` hidden → 点 `.vv-zen-toc-right`（目录数据非空 → 双浮钮在场）→ `data-zen-side="right"` 放行右栏、`.vv-outline` 在场且 `li` 恰 5、`.vv-right-switch` 隐藏（zen 锁目录视图）→ Esc 只关侧（zen 保持、data-zen-side 移除、右栏回隐）→ 再 Esc 退 zen | ① HTML 沙箱 iframe 在 zen 中照常渲染（非浮层 viewer 内容面）；② 代码大纲经 zen 目录入口放行（大纲在 zen 放行的右面板中照常渲染），退出后 rightView 会话态未被 zen 派生改写 → `.vv-right` 复原可见、大纲视图回归（`.vv-outline li` 恰 5）——关闭侧零污染语义（AppShell `rightViewEff` 派生注入不写回会话态） | P-D8（zen × HTML 沙箱/代码大纲——非浮层行为断言与登记；导出面板为 MetaPanel in-flow 非浮层，LZ-30 已明确不纳入，本条同样不构造） |
| mLZ-07（P-E5 显式锚，2026-12-23 残余收口批 Task 18；mobile project 专属） | mobile project（375×667，hasTouch 天然翻转 `any-pointer:coarse`，**天然 coarse 档直证面**）；前置探针守卫（TP-01 mobile 分支同款：coarse 为假即 skip 备案）；`openDrawerIfNarrow` → 抽屉头部 `.vv-drawer-zen` 进 zen（mLZ-01 装置） | ① 读 data-touch 与双浮钮；② 点 `.vv-zen-exit`（移动端原生退出通道）退出；③ 读落盘态；④ reload 复读 | ① zen 中 `html[data-touch="on"]` 保持（触屏档案不因进 zen 撤销）、`.vv-drawer-toggle` / `.vv-right-toggle` 均被 zen chrome 覆盖隐藏；② 退出后 `.vv-shell.zen` 计数 0、data-touch 仍 on、`layout.zen=false` 落盘；③ reload 后 data-touch 仍 on、zen 不落——touch 档（auto 档天然 coarse）与 zen=false 双持久 | P-E5（mobile project 天然 coarse 的触屏×zen 此前仅由 mLZ-01..06 间接覆盖、无 data-touch 断言——TP-10 只钉 chromium 强制档；本条补真机路径显式锚） |

**LZ-31 补注（2026-12-22）**：脚本落 `apps/web/e2e/b-layout-zen-deep.spec.ts`（与本文件同域 LZ- 续段，窄视口 describe 用 `test.use({ viewport: { width: 375, height: 667 } })`，双 project 均跑）。装置复用 `drawer.ts` 的 `openDrawerIfNarrow`/`closeDrawerIfOpened`；键盘快捷键（Ctrl+, / Ctrl+P）走自校验重试（合成键早于 AppShell window keydown 挂载会丢，同 LZ-13/LZ-30 口径）。断言面为抽屉 × overlay 叠加的**状态独立性 + 无横向溢出 + Esc 分层**：overlay 开合不改变抽屉开合位，Esc 只关浮层不关抽屉；抽屉的遮罩/点外/Esc 关闭策略产品未定，未臆造行为。**2026-12-23 D7 落地后扩展**：遮罩断言（开态在场、浮层叠加不撤场、收抽屉后撤场）并入本用例；「无遮罩/Esc/点外关闭」的产品语义注由 LZ-32/33 承接。

**LZ-32/33/34 补注（2026-12-23，D7 P-C4 抽屉语义补全）**：脚本同落 `b-layout-zen-deep.spec.ts`。产品改动面：遮罩 `.vv-drawer-backdrop`（role=presentation 空壳、z 20 抽屉带、`--vv-scrim` 底色；**非浮层不入 OVERLAY_SELECTOR**——该册是 Esc「面板在场」判据，遮罩入册会破 LZ-30/31 分层，由 `appShellZenEsc.test.ts` 源码契约锚钉死）、Esc 链扩 `closeDrawer` 档（`zenEscAction` 纯函数，overlay → 抽屉 → zen）、`closeVisibleDrawers` 关闭转移（断点门控、双开同关）。遮罩可见判定与 Esc 抽屉档同源（`drawerBackdropVisible` 纯函数真值表单测 + LZ-32/33 行为面双锚；**双门维度分工：CSS 媒体门只覆盖「断点 × 开合」，zen 排除单靠 `{#if}`/谓词 zen 参数，两处 zen 门不可删**）；zen 恒无遮罩（zenSide 通道自有浮钮/Esc/返回键关闭链，LZ-19/22/23/24 语义零变化）；返回键不承接抽屉档（`zenPopAction` 不动抽屉开合位）。断点几何语义不变：≤900 左抽屉 / ≤600 右抽屉 / 平板段右栏流内不亮遮罩（LZ-21/22/26 的分流判据零变化）。

**LZ-30 补注（2026-12-21）**：脚本落 `apps/web/e2e/b-layout-zen-deep.spec.ts`（与 LZ-12/13/15 同文件，桌面 chromium-only）。真实缺陷与修法：markdown 灯箱是 `vviewer-lightbox` 包 body 级单例 overlay，包内 document keydown 自行摘除自身；AppShell 的 Esc capture 相快照按 `OVERLAY_SELECTOR` 判「overlay 在场」，此前不认灯箱 → 一次 Esc 同时关灯箱与退 zen（双动作）。修复（commit `a69c0b3c`）：`OVERLAY_SELECTOR` 入册 `#md-lightbox-overlay`（包导出常量 id，不受主题类前缀改写），并补源码契约单测 `appShellZenEsc.test.ts`。**导出面板不纳入**：`MetaPanel` 的 `.meta-export` 是右栏 in-flow 面板（zen 下随 `.vv-right` 隐藏），不是浮层，不臆造 Esc 行为。回归护栏：LZ-12/13/15 与既有 mLZ 链不变。

## 3. 验收行为

- **LZ-16（应用）的核心不变量**：`data-zen-side` 必须随 zen 的落盘退出一并清除。`AppShell.svelte:942`（`if (prevZen && !s.layout.zen) applyZenExitEffects(false)` → 副作用层 `:595` 的 `zenSide = 'none'`）是这条不变量的实现点——设置中心路径不经 `toggleZen` 退出分支，若该行缺失，非 zen 态仍带 `data-zen-side`，后果是「重进 zen 自发开目录栏」与「非 zen 态首个 Esc 被 `closeZenSide` 吞掉」。回归护栏：`appShellZenSide.test.ts`（源码契约面）与本域的行为面互补——单测锁接线，e2e 锁运行时。
- **LZ-16/草稿 与 LZ-17 的草稿语义**：设置中心节组件只写草稿，落盘唯一时机是「应用」（`LayoutSection.svelte:4-10` 头注自陈）。因此「点重置」不得改动任何生效态面：DOM 态（`zen` 类 / `data-zen-side`）与落盘态（`vviewer:settings.layout.zen`）双证；「放弃并关闭」（`doDiscard`）与「应用」（`doApply`）是两条分立路径，前者零写盘。脏态判据须有**否定前提**（打开时 `.vv-sc-apply` disabled → 重置后 enabled）才可证伪。
- **LZ-19 的退出路径差异**：`applyZenExitEffects`（`:594-599`，原 `toggleZen` 退出分支体）承载的是**中性动作**——只重置 `zenSide`，不回滚任何抽屉开合位（实现上无法区分抽屉开合来源：进 zen 前就开着的抽屉不能被退出动作误关）；`closeZenSide`（`:644-652`）是**显式关闭动作**——随侧态一并关掉对应侧抽屉。两条路径语义不同，本域把差异钉成可执行判据：浮钮退出后抽屉仍在屏内（包围盒右缘 > 0），返回键路径后抽屉完全出屏（右缘 ≤ 0）。回归护栏：mLZ-04（进入前开态还原）与 mTOC-02/mTOC-03（返回键两段）语义不变。
- **LZ-24 / LZ-25 的浮钮状态机**：`zenSide` 是单值状态机（`:582` 注释「zenSide 单值天然单开语义」）。同侧再点 = 显式关闭（走 `closeZenSide`，断点下连带关抽屉）；异侧点击 = 关旧开新（单值覆盖）。后者若漏改会出现两栏同时放行（两个 aside 都是 `display: flex`），属静默几何缺陷，故以行为面锚。
- **LZ-21 / LZ-22 / LZ-23 / LZ-26 的断点分流**：同一枚 zen 浮钮在三段视口下走不同分支——桌面（≥901px）只置侧、右栏在流内；平板（601–900px）左浮钮开**左抽屉**、右浮钮只置侧（右栏仍在流内**且不是抽屉**，`toggleZenSide` 的右栏抽屉分支只认 ≤600px）；手机（≤600px）置侧并真开右抽屉。LZ-22 与 LZ-23 构成同源分流的两端对照，LZ-26 补齐平板段左侧那一半，LZ-21 补齐该段的基础几何。
- **LZ-27 / LZ-28 的断点门**：toast 文案与 history 守卫压栈都只认 `isDrawerBreakpoint()`（≤900px），与「是不是移动设备」无关——700px 平板段走移动端退出通道文案、也压守卫项；1100px 桌面段走桌面文案、不压守卫。
- **LZ-23 / LZ-29 的 chrome 覆盖面**：zen 覆盖全部 chrome（含移动端抽屉入口浮钮与中缝调宽把手、折叠钮、折叠竖条），`app.css:431-433` 的特异性 (0,3,0) 压过组件 scoped 媒体查询 (0,2,0)——**zen 内 `.vv-right-toggle` 恒隐藏**，退出 zen 后才回归可见；调宽把手与折叠钮在 zen 内同样恒隐藏（防误拖调宽、防 zen 临时触发折叠落盘）。
- **LZ-32 / LZ-33 / LZ-34 的抽屉遮罩与 Esc 三层链（2026-12-23 D7 P-C4）**：遮罩可见判定与 Esc 可关抽屉**同一条件族**（`shellDrawers.drawerBackdropVisible` 纯函数：断点 × 开合 × zen 真值表）——遮罩在场 ⇔ Esc 的 `closeDrawer` 档可用，两道消费面不会漂移。分层判据：浮层在场 Esc 只关浮层（capture 相快照 `escOverlayAtStart` 判「面板在场」，遮罩不入 `OVERLAY_SELECTOR` 是该判定不被污染的前提）；无浮层 Esc 关抽屉不退 zen；zen 中抽屉态遮罩撤场、Esc 走 zen 侧既有链（抽屉层不在 zen 的 Esc 链内——否则 zenSide 开着时会把抽屉通道关掉而侧态悬挂）。双抽屉同关是「关抽屉层整体」语义（点在外面不落在任一抽屉上，无从区分左右）。LZ-34 钉桌面零变化约束：遮罩判定在桌面恒 false，overlay/zen 开合都不引出遮罩。回归护栏：`shellDrawers.test.ts` / `layout.test.ts` / `appShellZenEsc.test.ts`（源码契约 + 真值表）与本域行为面互补。
- **SZB-D1 / SZB-D2 的统一退出通道（2026-11-21 D-5，取代原 plan 决策 D8「h1 维持现状」）**：设置中心路径退出 zen 现走 `applyZenExitEffects`（`AppShell.svelte:594-599`）——与 `toggleZen` 退出分支同一副作用层，故 toast 立即收回、移动端 `history.state.vvZen` 守卫被消费。判据的可证伪性：SZB-D1 以「应用前 toast 仍在场」作否定前提**且计数断言超时收紧到 1s**（toast 的 4.5s 定时器到点同样会归零——用默认 5s 超时会被定时器自愈，断言恒真：2026-11-21 门禁实证旧产品下 SZB-D1 恒绿）；SZB-D2 以 `waitZenGuardConsumed` 轮询等 `history.back()` 异步落定（禁同步断言）。设置中心路径的跃迁判定只在 zen 真发生 true→false 时触发（`prevZen` 旧值捕获）——否则任意设置变更都会误消费守卫。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-shell-zen-breakpoints.spec.ts`（playwright `testDir: apps/web/e2e`）；LZ-30 落 `apps/web/e2e/b-layout-zen-deep.spec.ts`（桌面 chromium）、LZ-31~33 落同文件（窄视口双 project）、LZ-34 落同文件（桌面 chromium） |
| project | 双 project 分跑：桌面场景（LZ-16/草稿、/应用、SZB-D1、LZ-17、LZ-21、LZ-22、LZ-24/桌面、/平板、LZ-25、LZ-26、LZ-27、LZ-28、LZ-29）只跑 `chromium`（`testInfo.skip(project !== 'chromium')`）；移动场景（LZ-19、SZB-D2、LZ-23）只跑 `mobile`（375×667，`apps/web/playwright.config.ts` projects 段）；LZ-31 窄视口（375×667 经 `test.use`）双 project 均跑（LZ-32/33 同）；LZ-34 桌面场景只跑 `chromium` |
| 预览面 | `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`（playwright.config `webServer` 自动拉起，`baseURL=http://127.0.0.1:4173`） |
| 外网依赖 | **零**。全部用例只读本地注入的目录数据与本地设置，无 CDN / 真网请求，无 `page.route` mock 需求 |
| SW | 无需 `test.use({ serviceWorkers: 'block' })`：本域不触网，SW 激活与否不影响断言 |
| 桌面跳过 | 桌面专属场景在 `mobile` project 下 `testInfo.skip`（`test.beforeEach` 的 `testInfo.skip(testInfo.project.name !== 'chromium', …)`）；移动专属场景在 `chromium` project 下对 `testInfo.skip`（同理 `!== 'mobile'`）——桌面视口无 `.vv-drawer-zen` 抽屉入口、LZ-19/LZ-23 的抽屉语义在 1280px 下不成立 |
| 用例时限 | 桌面 14 个 test（LZ-30/34 增至桌面段）`test.setTimeout(60_000)`、移动 3 个 test `test.setTimeout(90_000)`（md 渲染 + 目录注入 + zen/设置中心链路；默认 30s 在 CI 单 worker 下偏紧） |

### 4.2 数据清单

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| `zen-breakpoints.md` | 3 个 h2（`## 第一节` / `## 第二节` / `## 第三节`）+ 正文段落——目录数据非空即 zen 双浮钮的渲染门（`AppShell.svelte:1876` `tocEntries.length > 0 \|\| outlineDefinitions.length > 0`），栏内目录视图（`.toc`）有实际条目 | 全部 16 个场景 |

目录注入经 `b-markdown-html-docs-helpers.ts` 的 `injectDir`（`__vvOpenDirImpl` 本地管线，虚拟根 `bmd/`），树行点击经 `openTreeFile`——≤900px 视口下由 `drawer.ts` 的 `openDrawerIfNarrow`（开抽屉）→ 点行 → `closeDrawerIfOpened`（返回值成对传递）完成抽屉适配。本域不读仓库树文件，无需 `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 登记。

### 4.3 修订记录

- **r3/r4（LZ-23）**：删掉原期望「`.vv-right-toggle` 可见（手机段右抽屉入口）」——`app.css:431-433` 的 zen 全件 chrome 覆盖（特异性 (0,3,0)）压过 `AppShell.svelte:1957` 的 scoped 媒体查询（(0,2,0)），zen 内该浮钮恒隐藏；`app.css:441-442` 的 zen 放行只放行 aside 本体，不含 toggle。期望改为「zen 内隐藏 + 退出 zen 后回归可见」。
- **LZ-19 setup 补抽屉适配**：mobile project 视口 375px ≤900px，文件树收抽屉，树行点击必须经 `openDrawerIfNarrow` 并把返回值传给 `closeDrawerIfOpened`（与 LZ-23 同款，由 `openTreeFile` 内建）。
- **r5（2026-11-20 门禁回修）**：门禁 `gate-shell-zen-breakpoints` 首轮 6 passed / 1 failed（LZ-19）——失败断言是「返回键路径后抽屉判为关闭」的 computed `transform` 判据。**根因**：`closeZenSide` 后 `.vv-side` 在 zen 态被 `app.css:431` 置 `display: none`，Chrome 对未渲染元素返回的 computed `transform` 是**旧值**（`'none'`），该判据在 zen 态恒不可观测（轮询 5s 恒为 true）。**修法**：抽屉开合改用**渲染态几何**判据——`getBoundingClientRect().right`（关闭态右缘 = 0 ≤ 0；开启态右缘 = 抽屉宽 > 0），并以「退出 zen 让左栏重新渲染」为读数前提；`leftDrawerOpen` 辅助函数同步加 `display:none` 守卫（未渲染不参与「开」判定）。
- **r6（2026-11-20 门禁 r1 回修）**：门禁 `gate-shell-zen-breakpoints-r1` 13 passed / 1 failed（LZ-21）——失败断言是 LZ-21 的「左栏完全出屏」几何读数，实测右缘 94.9 / 123.2 而非 0。**根因**：抽屉开合带 0.2s transform 过渡（`AppShell.svelte:1909-1911`），树行点击后抽屉自动收起（BUG-61）而 `drawer.ts` 的 `isDrawerOpen` 判据（`position: fixed` + `transform: none`）在**过渡中段即读作「已关」**——`closeDrawerIfOpened` 因此不等落定，几何读数落在过渡中间值。**修法**：几何读数一律改落定态轮询 `expect.poll(() => sideRightEdge(page)).toBeLessThanOrEqual(0)`（关闭态右缘收敛到 0 = 完全出屏）；`sideBox.x < 0` 的断言移到轮询之后（落定态 x = -300）。本域其余几何读数（LZ-19 / LZ-24 / LZ-26）本就采用轮询口径，r1 实测全绿。
- **r5 复核意见落实（逐条）**：
  - LZ-23 退出通道由 Esc 改为移动端原生浮钮（`AppShell.svelte:529-531`：移动端退出通道只有浮钮 / 返回键；既有 b-shell-toc.spec.ts:21-22 亦明写「移动无 Esc」）；断言改为「浮钮退出 → zen 计数 0 + `.vv-right-toggle` 回归可见 + 右抽屉开合位不回滚」。
  - LZ-16/草稿 补「重置前 `.vv-sc-apply` disabled」否定前提，使「重置 → 脏态成立」成为可证伪的前后对照；删去与 :200 同值的重复断言，改为「重置后 `.vv-side .vv-tree` 仍隐藏」的差值断言。
  - LZ-21 的负向 transform 断言改为正向「完全出屏」判定（包围盒右缘 ≤ 0）。
  - LZ-19 前半/后半、LZ-21 折叠钮段、LZ-22 的 Esc 段、LZ-23 的右抽屉段与既有 mLZ-04 / mTOC-02 / UFB-07 / TOC-04 / mTOC-03 同族——按「差量 + §2 交叉引用表」处理，本域不复制既有用例体（约定 5/11 禁改既有 spec）。
  - 复核指出的六个零覆盖分支补为 LZ-24（同侧再点 = 关，含桌面/平板两个子情形）、LZ-25（异侧切换 = 关旧开新）、LZ-26（平板段左浮钮 = 左抽屉通道）、LZ-27（toast 断点分档）、LZ-28（守卫压栈断点门）、LZ-29（zen 内 chrome 全覆盖）。
- **r7（2026-11-21 D-5 缺陷收官）**：§4.4 原登记的 SZB-D1 / SZB-D2 两条缺口经产品修复转为正式场景（追踪号沿用作场景号）：
  - **产品**：zen 非 `toggleZen` 退出路径收口统一退出通道——`applyZenExitEffects`（`AppShell.svelte:594-599`，原 `toggleZen` 退出分支体原样抽出，零新增）+ `leaveZen`（`:610-616`，toggleZen 的对偶、幂等）+ `toggleZen` 退出分支委派（`:566-571`，本函数不再自行写盘——先写盘会让 `leaveZen` 的 `loadSettings()` 读到 zen=false 而幂等早退）；设置中心路径按**真跃迁**判定（`:931` 旧值捕获 `prevZen` → `:942` `if (prevZen && !s.layout.zen) applyZenExitEffects(false)`），持久化与本地副作用分离（否则 `saveSettings → notify → 同一回调` 无限递归）。
  - **用例**：新增 SZB-D1（桌面：应用前 toast 在场 → 应用后 `.vv-toast` 计数 0，**断言超时收紧 1s**——默认 5s 超时会被 toast 的 4.5s 定时器自愈，断言恒真：门禁实证旧产品下 SZB-D1 恒绿，应用后 11 次轮询均读到 1 个元素）与 SZB-D2（移动：`history.state.vvZen` = 1 → 设置中心退出后经 `waitZenGuardConsumed` 轮询读回 null——`history.back()` 异步落定，禁同步断言）。两条均在旧产品下实测 RED（SZB-D1 计数断言 1s 超时失败、SZB-D2 守卫未消费），新产品下 GREEN。
  - **锚同步**：本域源码锚行号随 AppShell 结构变更整体位移（+41 ~ +46），§1 表与 §3 验收行为已逐条回写；`docs/design/semantic-components.md` 的 zen toast 锚（`AppShell.svelte:1734` → `:1780`）同步回写（锚点守卫 `designDocAnchors.test.ts`）。

- **r8（2026-12-23 D7 P-C4 抽屉遮罩/点外/Esc 链落地）**：
  - **产品**：遮罩 `.vv-drawer-backdrop`（`{#if}` + 媒体块双门——**维度分工：CSS 媒体门只覆盖「断点 × 开合」，zen 排除单靠 `{#if}`/谓词，两处 zen 门不可删**、z 20 抽屉带、`--vv-scrim` 底色、role=presentation）+ Esc 链扩 `closeDrawer` 档（`zenEscAction`：overlay → 抽屉 → zen）+ `closeVisibleDrawers` 关闭转移——D7 目标行为三条（遮罩/点外、Esc 分层、浮层不收抽屉）全部落地，coverage-matrix §4.3 的 P-C4 残余转 covered（重算归 residuals closure Task 21）。
  - **用例**：LZ-31 扩展遮罩断言；新增 LZ-32（遮罩点外关闭）、LZ-33（Esc 逐层 + 双抽屉同关 + zen 中抽屉态）、LZ-34（桌面无遮罩）。
  - **锚同步**：AppShell 结构变更整体位移（import +2 / Esc 档 +16 / 遮罩 DOM +14 / CSS +55），§1 表 `toggleZen`/`applyZenExitEffects`/`leaveZen`/`onSettingsChanged`/`toggleZenSide`/`closeZenSide`/壳层样式/toast 分档/守卫门与 §2 LZ-23、§4.2 的行号锚逐条回写；`docs/design/semantic-components.md`（抽屉带行 + toast 行 + 表 1 toast 锚）与 `docs/e2e/i18n-locale.md` §1.1（KeyW 锚）同步回写（锚点守卫 `designDocAnchors.test.ts` / `e2eDocAnchors.test.ts`）。

### 4.4 缺口追踪（追踪号沿用作场景号）

| 追踪号 | 缺口 | 源码锚与证据 |
| --- | --- | --- |
| ~~SZB-D1~~ | ~~设置中心路径退出 zen 不复位进入 toast~~ **已收口（2026-11-21 D-5）**：toast 随统一退出通道立即收回 | 现值：`applyZenExitEffects`（`AppShell.svelte:594-599`）的 `dismissZenToast()`（`:597`）——设置中心路径经 `onSettingsChanged` 的跃迁判定（`:942`）进本层；行为面场景 **SZB-D1**（§2） |
| ~~SZB-D2~~ | ~~设置中心路径退出 zen 不消费移动端 history 守卫~~ **已收口（2026-11-21 D-5）**：守卫随统一退出通道被消费 | 现值：`applyZenExitEffects` 的 `zenGuard.update(false, viaPopstate, …)`（`:598`）——同一条跃迁判定进本层；行为面场景 **SZB-D2**（§2） |

两条原为产品语义分歧（plan 决策 D8「h1 维持现状」），经 D-5 修复（用户裁决 3：收口到统一退出通道）后已落正式断言——追踪号沿用作场景号，便于回溯同一缺口。
