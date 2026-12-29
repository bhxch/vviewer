# vviewer 语义交互复用清单

版本：2026-11-12（首版，Task 12 成文）。
适用范围：`apps/web`（Svelte 5 runes）与消费 `packages/vviewer-core` 错误通道的渲染包。
规范基线：`apps/web/src/lib/AppShell.svelte`（OVERLAY_SELECTOR）、`apps/web/src/app.css`（z-index/焦点环/通道视觉类）。所有「现状」断言均来自本仓库代码实读与 rg 实测，标注为 `文件:行号`。

成文纪律（aelrova SEMANTIC-COMPONENTS 同款）：**每条规则要么有机检载体（编译器/ESLint/Vitest/e2e axe），要么落在 frontend-conventions.md 的 PR 必查清单，二者皆无不写入**。本清单是交互形态的**唯一登记处**——条款正文不复抄进 AGENTS.md 或其他文档（单源防漂移）。

---

## 0. 机械规则（先于一切规则）

1. **新建任何交互组件/浮层/菜单/确认/提示之前，必须先 grep 本清单**（类名锚、通道名、档位名），命中即复用既有形态，不得裸写同义实现。
2. **新增条目先登记后使用**：清单里没有的形态，先在本文补登记（形态锚/z-index/关闭通道/机检锚五要素，见 §7 模板），再写代码。评审按「登记先于实现」核对。
3. 红线冲突时以 `ui-design-system.md` §0 实施红线优先（OVERLAY_SELECTOR 入册类名、`.vv-*` e2e 锚、data-\* 锚不可动——本清单的类名全部同时是红线锚）。

**载体**：规则 1/2 无通用机检（属「新建动作是否发生」的语义判断），落在 frontend-conventions.md PR 必查清单第 3 条；规则 3 的消费面行为有既有 e2e/单测机检（§2 逐条列载）。

---

## 1. 浮层注册表（OVERLAY_SELECTOR）

**现值**（`AppShell.svelte:840-860`，12 类，join(', ') 后被 `anyOverlayOpen()` 实读 DOM 消费；2026-12-23 终审重推）：

| # | 类名 | 宿主组件 | 挂载形态 | 关闭通道 |
|---|---|---|---|---|
| 1 | `.vv-settings-center` | SettingsCenter.svelte | AppShell `{#if}` 条件挂载 | Esc / 关闭钮 / 应用并关闭 |
| 2 | `.vv-mounts-manager` | MountsManager.svelte | 同上（Ctrl+Alt+M） | 容器 keydown + window 兜底双 Esc（表单在场先关表单） |
| 3 | `.vv-gsearch` | GlobalSearchPanel.svelte | 同上（Ctrl+Shift+F） | Esc |
| 4 | `.vv-quickopen` | QuickOpenPanel.svelte | 同上（Ctrl+P） | Esc |
| 5 | `.vv-wspanel` | WorkspaceTabsPanel.svelte | 同上（Alt+W） | Esc |
| 6 | `.vv-search-panel` | SearchPanel.svelte（文件内搜索条） | ViewerPane 内 absolute | Esc |
| 7 | `.vv-wscreate` | WorkspaceCreateModal.svelte | `.vv-wscreate-panel` fixed 浮层（app.css:407-415 visibility 通道） | 外点关闭（JS 层）+ Esc |
| 8 | `.vv-remotesrc` | RemoteSourceModal.svelte | WorkspaceCreateModal 内嵌 | Esc |
| 9 | `.vv-tabctx` | TabContextMenu.svelte | fixed（指针坐标） | Esc / 外点 |
| 10 | `.vv-tbmenu-pop` | TabBarMenu.svelte | fixed（触发钮 rect clamp，AppShell ≤600px 档同源） | Esc / 外点 / 移动端返回键 |
| 11 | `.vv-status-picker` | ViewerPane.svelte（状态栏打开方式浮层） | absolute（状态栏上方） | Esc / 外点 |
| 12 | `#md-lightbox-overlay` | packages/vviewer-lightbox/src/lightbox.ts（markdown 灯箱，body 级单例 overlay；id 常量 `LIGHTBOX_OVERLAY_ID`，id 选择器恒 `#md-lightbox-overlay`） | body 级单例（主题类前缀可能改写 class，故以 id 入册） | Esc / 点击关闭（灯箱自带 document keydown Esc 摘除自身；AppShell capture 相快照须先判 overlay 在场，缺册一次 Esc 会「关灯箱 + 退 zen」双动作，LZ-30） |

**规则与理由**：

1. **新浮层（同位面板/菜单/拾取器形态）必须入册**。OVERLAY_SELECTOR 是运行时行为通道，不是装饰清单：`anyOverlayOpen()` 决定桌面 Esc 的优先级（面板在场先关面板再退 zen）与移动端返回键判定（`closeTopOverlayForZen`，history 守卫）。漏入册 = zen 态下 Esc/返回键行为破损。`ui-design-system.md` §0 红线 2 同款：入册类名改名即破坏功能。
2. **退役条目随宿主删除**：`.vv-ws-pop` 已随标签栏收敛删除（工作区子菜单随融合菜单宿主浮层同生命周期）、`.vv-tbact-pop` 随迁 `.vv-tbmenu-pop`。登记表与代码同步是义务。
3. `.vv-settings-center` 曾有「AppShell 平级挂载不入册」的历史注释（app.css:432-433），现值已在册（AppShell.svelte:841）——以 AppShell 源码为权威。

**机检载体**：单测源码锚先例 `mountsManagerUi.test.ts:143-147`（断言 OVERLAY_SELECTOR 数组体含 `.vv-mounts-manager`）；zen Esc 分层行为 e2e（b-layout-zen / b-layout-zen-deep）；axe 面板态扫描（b-a11y-axe A11Y-04~09 覆盖 1/2/3/4/10 五类浮层）。新浮层入册核对本身落 PR 必查清单第 3 条。

---

## 2. z-index 档位（现状实测，rg 全仓盘点）

取现值口径：`rg "z-index" apps/web packages`（2026-11-12 实测，`node_modules`/构建产物除外）。**新浮层按表取值，禁止新开档位**；同档新成员须与既有成员语义同层（面板配面板、菜单配菜单）。

| 档 | 值 | 成员（文件:行） | 语义 |
|---|---|---|---|
| 行内盖 | 1 | `.vv-tabbar-arrow`（app.css:589）；tab 滚动渐隐上的箭头（app.css:599-601） | 容器内局部盖序 |
| 抽屉带 | 20 | `.vv-side` 抽屉态（AppShell.svelte:2098）、`.vv-right` ≤600px 抽屉态（:2135）、`.vv-drawer-toggle`（:2113）、`.vv-right-toggle`（:2150）、`.vv-drawer-backdrop`（:2082，D7 P-C4 抽屉遮罩——见下方登记条目）、`.vv-dl-progress` / `.vv-dl-confirm`（app.css:176/203，查看器内 absolute） | 压过 ArtPlayer `.art-video`（上游 absolute z-index:10）——PWA-09/2、MEDIA-11 修复口径 |
| zen 浮钮 | 25 | `.vv-zen-exit`（AppShell.svelte:2296，≤900px 断点块内）、`.vv-zen-toc-btn`（AppShell.svelte:2214，全断点通用） | 刻意低于面板层 30：面板在场时返回键先关面板的视觉一致；zen 目录入口浮钮（spec A Task 4）与退出钮语义同层，禁新开档位 |
| 面板层 | 30 | overlay 族：`.vv-settings-center`（SettingsCenter.svelte:530）、`.vv-mounts-manager`（MountsManager.svelte:1028）、`.vv-gsearch`（GlobalSearchPanel.svelte:330）、`.vv-quickopen`（QuickOpenPanel.svelte:208）、`.vv-wscreate-panel`（app.css:509-512）、`.vv-wspanel`（app.css:516）、`.vv-status-picker`（app.css:722）、`.vv-git-blame-pop`（app.css:844） | 同位面板/浮层/拾取器基准档 |
| 确认/模态 | 31 / 32 | `.vv-sc-confirm` 31（SettingsCenter.svelte:731）、`.vv-sc-modal` 32（:751） | 面板层之上的次级弹层 |
| chrome 条 | 50 | `.vv-chrome-off` / `.vv-chrome-temp`（app.css:410/415） | 标签栏隐藏后的临时条 |
| 通知/搜索 | 60 | `.vv-toast`（AppShell.svelte:1903）、`.vv-search-panel`（app.css:337） | 瞬态告知与搜索条 |
| 菜单 | 90 | `.vv-tabctx`（app.css:692）、`.vv-chromemenu`（app.css:439）、`.vv-tbmenu-pop`（app.css:616） | 瞬态操作面，不被任何浮层压住 |
| 灯箱 | 100 | `.md-lightbox-overlay`（packages/vviewer-markdown/src/markdown.css:78；`css.ts` `RUNTIME_LIGHTBOX_CSS` 运行时同值） | markdown 包承载，全站最高 |

> **退役档 5（竖条钮）**：`.vv-collapse-btn` 随 spec A §4.3 折叠钮固定重排（2026-11-14）改入 aside 固定 header 行流内（AppShell.svelte scoped header 行规则 + app.css 尺寸/透明度规则），`position:absolute; top:6px`/`right:6px` 与 `z-index:5` 声明全部退役——本表为现状实测档位，退役档不保留占位行（登记表与代码同步是义务，§1 规则 2 同源）。

**机检载体**：无通用机检（CSS 值盘点性规则）；档位核对落 PR 必查清单第 3 条。既有档位间关系有行为面机检：zen 返回键分层（b-layout-zen-deep LZ-12）、灯箱画廊（markdown e2e）。

**登记条目：抽屉遮罩（§7 模板；2026-12-23 登记——「先登记后使用」，§0 规则 2；D7 P-C4，residuals closure spec Task 6）**

| 类名/通道 | 宿主组件 | z-index 档 | OVERLAY 入册(是/否) | 关闭通道 | 机检载体 |
|---|---|---|---|---|---|
| `.vv-drawer-backdrop`（抽屉遮罩——窄断点抽屉视觉在场的点外关闭面，**非浮层**） | `AppShell.svelte`（shell 直下、`.vv-body` 之前的 `{#if drawerBackdropActive()}` 条件挂载，markup `:1593`；样式同文件基态 display:none `:2078` + ≤900px `.drawer` / ≤600px `.rightopen` 媒体块两道门 `:2105`/`:2142`；判定/转移纯模块 `apps/web/src/lib/shellDrawers.ts` `drawerBackdropVisible`/`closeVisibleDrawers`——**双门维度分工：CSS 媒体门只覆盖「断点 × 开合」两维，zen 排除单靠 `{#if}`/谓词 zen 参数，两处 zen 门不可删**（删了 zen 目录入口开侧——zenSide 复用抽屉通道 `drawers.leftOpen=true`——会出现悬挂遮罩，点外关闭即「关抽屉不关侧」半开态）） | 20（抽屉带成员——置 `.vv-body` 之前，同档 DOM 序在后 = 抽屉/浮钮/右抽屉盖住遮罩；底色复用 `--vv-scrim` 令牌零新档） | **否**（非浮层：该册是 Esc「面板在场」判定通道，遮罩入册会让浮层在场时 Esc 的 overlay 档失真——LZ-30/31 语义依赖；不入册由 `appShellZenEsc.test.ts` 源码契约锚钉死） | 点遮罩 = `closeDrawersFromBackdrop`（关断点下视觉在场的抽屉，双开同关）；Esc 同动作面（`zenEscAction` 新档 `closeDrawer`，插在 overlay 与 zen 之间，layout.ts 纯函数）；zen 不渲染（`{#if}` 含非 zen 门）——zen 目录入口开侧走 zenSide 自有通道（浮钮/Esc/返回键）不受遮罩影响 | 单测：`shellDrawers.test.ts`（可见判定/关闭转移真值表）+ `layout.test.ts`（closeDrawer 档插位）+ `appShellZenEsc.test.ts`（不入册契约 + drawerOpen 接线源码锚）；e2e：LZ-31 扩展（遮罩在场与浮层叠加）、LZ-32（点外关闭/关态无遮罩）、LZ-33（Esc 浮层→抽屉→zen 逐层）、LZ-34（桌面无遮罩），均落 `apps/web/e2e/b-layout-zen-deep.spec.ts` |

---

## 3. 菜单 / 下拉模式

**先例：TabBarMenu（融合菜单，`.vv-tbmenu-pop`）**：

1. **瞬态菜单不用 `role="menu"`**：条目均为原生 `button`（键盘天然可达、Tab 序可达），menu 角色反而要求 roving tabindex/方向键管理（svelte `a11y_interactive_supports_focus` 警告面）。展开态经触发钮 `aria-expanded` 表达（TabBarMenu.svelte:246-249 注释原文口径）。
2. **触发钮 aria-label 与可见文本必须包含**（axe `label-content-name-mismatch` 曾真违规真修）：现形态 `工作区：{name}`（可见文本 `{name} ▾`，chevron 为 aria-hidden 不进 name）。
3. **右键菜单三件同款**：`.vv-tabctx` / `.vv-chromemenu` / `.vv-tbmenu-pop` 共用「fixed + min-width 11em/10em + 4px padding + 纵向 flex + `--vv-shadow-2` + z 90」形态（app.css:420-425/579/650）。
4. **role=menu 仅用于无可见表单语义的纯拾取浮层**：`.vv-status-picker`（role=menu + aria-label「打开方式」，无可见文本故无 mismatch 面——ViewerPane.svelte 状态栏浮层）。
5. 就地手风琴子菜单（TabBarMenu sub 单槽同刻至多展开、父项 aria-expanded）——新增多级导航沿用该形态，不引入 flyout 定位层。

**机检载体**：`svelte/valid-compile`（编译器 a11y 警告 → lint error）；axe 全页扫描 A11Y-08（TabBarMenu 展开态）与 A11Y-05~07（各浮层态）零违规断言；`svelte/require-each-key`（菜单条目 each key 稳定标识符）。

## 4. 确认卡 / 错误卡 / 状态条通道（反馈三通道）

信息按性质择通道，不发明第四条：

| 通道 | 形态锚 | 适用 | 现状成员（穷举见下方表 1/表 2） |
|---|---|---|---|
| **错误卡** | `.vv-error-card`（title/detail/meta/actions 四段，app.css:162-172）；**inline 变体 `.vv-error-card--inline`**（行内展开，复用 `.vv-error-card` 视觉段；与浮层形态**同视觉语言、同文案来源（目录值）**，仅承载位置不同——行内而非内容区卡片） | 渲染失败/加载失败等阻断性错误；**来源级/记录级/节点级**的错误留痕（inline 变体，仍属错误卡通道，**不是第四类通道**） | core dispatcher `showErrorCard`（packages/vviewer-core/src/dispatch/errorRenderer.ts:165-176）+ `errorRenderer` 兜底渲染器（:195-213）+ svelte:boundary failed 片段（AppShell.svelte:1564-1573 复用 `.vv-error-*` 视觉 + 「重载」）；inline 变体 `.vv-error-card--inline` **树源行侧 + 挂载直连行侧 + 树节点行侧均已实现**（2026-11-21 登记 + Task 12/13 实施，`FileTree.svelte:258` / `MountsManager.svelte:777`——见下方登记条目；树源行侧 actions 段 2026-11-28 增「重试」动作，见下方条目补注；树节点行侧 2026-11-29 L8 Task 18 实施，`TreeNodeRow.svelte:193`——见下方条目补注） |
| **确认卡** | `.vv-dl-confirm`（role=alertdialog，DownloadConfirmCard.svelte:33）；`.vv-sc-confirm`（设置中心脏态条，z 31）；`.vv-storage-confirm`（role=alertdialog 危险确认面板，StorageSection.svelte:271-275，accent/danger 描边） | 不可逆/大代价动作前置确认 | 组件卡三形态（下载确认门 / 设置脏态关闭确认 / 存储七分类清除与恢复出厂确认面板）+ 原生轻确认 8 处（表 2） |
| **状态条** | `.vv-statusbar`（role=status，ViewerPane.svelte:1326；2026-11-28 T2 读取失败卡对接 errorMessageOf 加行后行号回填；2026-12-23 锚点漂移回填——1986c159 抽屉遮罩改动使 blame 浮层区前移 16 行，e2eDoc/designDoc 锚守卫实测红后订正）；`.vv-toast`（zen 进入提示，z 60，AppShell.svelte:1903 role=status）；各面板内 `role="status"` 行 | 一次性非阻断反馈 | `showStatusNotice`（AppShell/serverConnect 出口）+ `showZenToast`（AppShell.svelte:593-601）；读屏可达行 32 处穷举见表 1 |

**登记条目：错误卡 inline 变体（§7 模板；2026-11-21 登记——「先登记后使用」，§0 规则 2）**

| 类名/通道 | 宿主组件 | z-index 档 | OVERLAY 入册(是/否) | 关闭通道 | 机检载体 |
|---|---|---|---|---|---|
| `.vv-error-card--inline`（错误卡 inline 变体） | 树源行（`FileTree.svelte:258` 的 `.vv-tree-src` 内，行内展开；徽标钮 `:237-244`，样式 `.vv-tree-src-badge` `:311-337`（钮盒 24px 触控档 + ::before 16px 视觉环）/ `.vv-error-card--inline` `:342-353`——**2026-11-21 实施锚已回填，2026-11-28 L3 重试钮随 Task 17 回填，2026-11-29 C5 重试跟随随候选 5 Task 5 回填**）+ 挂载直连行（`MountsManager.svelte:777` 的 `.vv-mm-item` 内，行内展开；触发钮 = 状态列徽标 `:741-748`（`.vv-mm-state-badge`），样式 `.vv-mm-state-badge` `:1144-1164`（min-height 24px 触控档）/ `.vv-error-card--inline` `:1169-1180`——**2026-11-21 Task 13 实施锚已回填**）+ 树节点行（`TreeNodeRow.svelte:193` 的失败行 li 内，行内展开；触发钮 = 节点徽标 `:177-187`（`.vv-tree-node-badge`），样式 `.vv-tree-node-badge` `:231-257`（钮盒 24px 触控档 + ::before 16px 视觉环）/ `.vv-error-card--inline` `:259-275`——**2026-11-29 L8 Task 18 实施锚已回填**） | 无（in-flow，**不新开档位**） | **否**（非浮层，不参与 Esc 优先级与移动端返回键判定） | 无独立关闭通道：由宿主触发钮切换展开/收起（同宿主既有折叠语义） | 树源行侧：e2e 锚 `.vv-error-card--inline` 展开态 + axe 扫描态（计划 Task 14/15 落）；挂载行侧：e2e 锚 TSE-05「挂载行状态列常驻」（计划 Task 14 落）；树节点行侧：e2e 锚 TSE-07（`b-source-error-surface.spec.ts`）+ axe 扫描态 A11Y-13（`b-a11y-axe.spec.ts`「文件树 + 节点级展开失败详情」）——**2026-11-29 Task 18 回填**；**登记期无通用机检**，落 frontend-conventions.md §6 评审必查 A3 |

> **树源行侧 actions 段补注（2026-11-28，L3 树源行重试 Task 17——复用登记，非新条目）**：详情块 actions 段（`.vv-error-actions`，`FileTree.svelte:260-274`）在既有「复制详情」钮之前增「重试」动作钮（`.vv-error-action` 置首，排法照核心错误卡 actions 段「重试恒 first」既有先例——errorRenderer `ErrorCardAction` 同语义：label 为文案、onClick 执行重试）。文案键 `tree.src.retry`（tree 域自持，与 `errors.card.retry`/`git.retry` 等「同文案各落各键」域口径一致）；机检锚 e2e TSE-06（`b-source-error-surface.spec.ts`：点重试 → refreshPaths 通道整树重建 → 徽标消失 + 树可列）+ TSE-08（2026-11-29 C5 候选 5：重试失败 → 详情自动重开显新留痕——跟随信号模块域 `sourceErrors.svelte.ts` retryFollow，重建存活、新实例失败分支消费）+ 既有 A11Y-12 展开态 axe 扫描（actions 段结构未动，回归面）。仍属错误卡通道的 actions 段成员，不新增通道、不入 OVERLAY_SELECTOR。

> **树节点行侧补注（2026-11-29，L8 节点级展开失败常驻面 Task 18——复用登记，非新条目）**：节点级是 inline 变体第三宿主侧（`TreeNodeRow.svelte`，递归行）：TreeNodeRow 的 toggle catch **双写**（`showStatusNotice` 一次性通道保留 + `setNodeError` 常驻留痕，状态域 `sourceErrors.svelte.ts` node 域 helper——`nodeErrorOf`/`clearNodeError`；子目录 list 成功即清留痕，源移除由 FileTree 前缀清兜底），失败行渲染徽标钮（`.vv-tree-node-badge` `:177-187`，字形「!」+ aria-expanded/aria-controls，24px 触控档 + ::before 16px 视觉环——源级 `.vv-tree-src-badge` 同构形态）+ 行内详情块（`.vv-error-card--inline` `:190`，li 子元素、aria-live=polite）。详情块 id 由 storeId+path **各段 encodeURIComponent 后以 ':' 拼接**（':' 必编码 %3A、'-' 恰保留不编码——裸 '-' 分隔可碰撞：store `a`+path `b-c` ≡ store `a-b`+path `c`，同一棵树多本地目录源可共存，fix round 1 清偿；':' 分隔段内无裸 ':' → 裸 ':' 恰为分隔符一枚、切分逐段 decode 可逆 → 不碰撞；递归组件每实例恰一节点 path 在 store 内唯一；编码兼消毒文件名空格等非法 id 字符）。actions 段**仅「复制详情」**——节点级**不设重试钮**（裁决：重试 = 折叠后重新展开，children 保持 null → toggle 再入加载分支天然重触发 listChildren；用例 TSE-07 零重试钮断言钉明）；复制键复用 `tree.src.detail*`（frontend-conventions §3.1「同值同动作跨组件复用同键」先例口径），徽标 aria 键 `tree.node.badgeFailedAria`（tree 域自持对称键），详情句式复用 `tree.node.loadFailed`（状态栏提示同键同源）。机检锚 e2e TSE-07 + axe 新扫描态 A11Y-13（见上方登记条目机检载体列）。不入 OVERLAY_SELECTOR、不新开 z-index 档（in-flow；徽标 ⇒ 展开已回滚，详情块独占一行的 flex 排布仅失败行生效——正常行 DOM/布局零变化）。

**表 1：读屏可达通道成员（`role="status"` 27 处 + `aria-live="polite"` 5 处；rg 2026-11-19 复核穷举 + spec C Task 3 新增点 2026-11-14 同步登记 + spec D 评审 minor 新增点 2026-11-19 同步登记 + 常驻错误面 Task 12/13 的两处 inline 详情块 2026-11-21 同步登记 + css 字体载入状态徽标 2026-11-22 同步登记 + 节点级 inline 详情块 2026-11-29 同步登记（L8 Task 18）+ GPL 可选渲染器 URL 校验提示 2026-12-30 同步登记，新增点同步登记本表）**

| 成员（文件:行） | 语义 |
|---|---|
| ViewerPane.svelte:1326 | 状态栏（含引擎指示/通知面） |
| AppShell.svelte:1903 | zen 进入 toast（`.vv-toast`） |
| WorkspaceCreateModal.svelte:203 | 创建流提示（note） |
| MetaPanel.svelte:340 | 导出结果回显 |
| DownloadProgressCard.svelte:39 / :53 | 下载完成/进行中双态（另经 aria-label 双通道） |
| GlobalSearchPanel.svelte:255 | 全局搜索计数（aria-live="polite"） |
| QuickOpenPanel.svelte:164 | 快开状态行（aria-live="polite"） |
| MountsManager.svelte:767 / :921 | 组② 直连行探测回显 / 表单探测回显 |
| MountsManager.svelte:777 | 组② 直连行**探测失败留痕详情块**（错误卡 inline 变体，aria-live="polite"） |
| FileTree.svelte:258 | 树源行**源加载失败留痕详情块**（错误卡 inline 变体，aria-live="polite"；actions 段含重试 + 复制详情两钮——2026-11-28 L3 补注见 §4 条目） |
| TreeNodeRow.svelte:193 | 树节点行**展开失败留痕详情块**（错误卡 inline 变体，aria-live="polite"；actions 段仅复制详情——节点级无重试钮，2026-11-29 L8 Task 18 补注见 §4 条目） |
| SettingsCenter.svelte:371 / :447 | 脏态提示 / JSON 视图校验警示 |
| AppearanceSection.svelte:440 / :454 / :480 | 亮槽警示 / 暗槽警示 / 导入错误摘要 |
| FontsSection.svelte:479 / :501 / :543 | 字体操作提示（note）/ css 字体载入状态徽标（异步回写 loadState → 徽标文案翻转）/ 网络字体错误行 |
| CdnSection.svelte:108 / :152 / :177 | 网络资源节 custom 地址实时校验错误行（grammars / engines / foreign 三处同文案双用） |
| CdnSection.svelte:196 | GPL 可选渲染器 URL 校验提示 |
| StorageSection.svelte:285 / :295 | 清除操作提示 / 用量统计中 |
| AboutSection.svelte:105 / :183 / :199 | 版本不一致警示 / 持久化状态行 / 持久化结果 |
| LayoutSection.svelte:117 | 布局 zen 说明（note） |
| MarkdownSection.svelte:88 | 外链图片白名单非法条目提示（spec D 评审 minor：非法条目此前静默丢弃、用户零反馈） |

> 口径注：表 1 为 apps/web 属性写法穷举；packages 侧 setAttribute 动态形态（vviewer-render-text jsonl/index.ts:204、vviewer-lightbox lightbox.ts:239）另计，不入本表穷举口径。

**表 2：原生轻确认成员（`window.confirm` 8 处 + 裸 `confirm(` 1 处，同义形态；rg 2026-11-19 复核穷举；确认文案一律走 t()，CJK lint 静态属性/字面量臂拦非 t() 面）**

| 成员（文件:行） | 确认动作 |
|---|---|
| MountsManager.svelte:475 | 挂载记录删除（含异地提示拼合） |
| MountsManager.svelte:637 | Git 凭据删除（spec I 评审 minor ④：token 明文不可找回+引用挂载降级匿名——删除后果声明，键 mounts.cred.deleteConfirm） |
| MountsManager.svelte:531 | 本机授权来源清除 |
| TabBar.svelte:206 | 远端文件另存为阈值确认（saveAsTab confirm 回调） |
| FileTree.svelte:212 | 树源行移除（裸 `confirm(` 形态，语义同 window.confirm） |
| WorkspaceList.svelte:56 | 工作区删除 |
| AppearanceSection.svelte:176 | 导入代码主题删除 |
| AppearanceSection.svelte:244 | 导入图标主题删除 |
| FontsSection.svelte:287 | 网络字体删除 |

**规则**：

1. 阻断性错误走错误卡；一次性告知走状态条/toast；危险动作走确认卡——三类不得互相替代（错误不得静默降级为 toast，确认不得降级为 toast）。原生 `window.confirm` 仅限表 2 已登记的轻量删除/代价类动作，新组件卡类确认走组件形态不新增原生 confirm。
2. 状态条/toast 文案为**事件时刻取值**（历史提示不随 locale 回写，见 frontend-conventions.md 已知边界 ③⑤）。
3. 异步结果必须对读屏可达：容器 `role="status"` 或 aria-live（成员以表 1 为穷举单源，新增点同步登记）；下载进度另经 `aria-label` 双通道（DownloadProgressCard.svelte:39/53）。
4. **错误卡的 inline 变体（`.vv-error-card--inline`）仍是错误卡通道的变体，不是第四类通道**：承载「来源级/记录级/节点级」错误的**常驻留痕**（错误发生后不随一次性提示消失）；与浮层形态同视觉语言、同文案来源（目录值），承载位置在行内展开。**不入 OVERLAY_SELECTOR**（非浮层）、**不新开 z-index 档**（in-flow，无 z-index）。留痕面与状态条/toast 的一次性提示**互补不互相替代**——前者是「错误仍在」的常驻证据，后者是「刚刚发生」的即时反馈。

**机检载体**：role/aria 结构经 axe 面板态扫描（A11Y-02~09）与 valid-compile；文案经 CJK 三形态 lint（静态属性值臂拦非 t() 的 aria）；表 1/表 2 的**新增点核对**落 PR 必查清单第 2 条（axe 不扫动态注入时机）；错误卡 inline 变体的机检锚（e2e 展开态 + axe 扫描态）随 Task 12/13 实现回填上方登记条目（登记期落 PR 必查清单第 3 条）。

## 5. 焦点环 token

1. **全局统一焦点环**（app.css:104）：`:where(button, input, select, summary, [tabindex], a[href]):focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -1px; }`——`:where` 零特异性（显式处理者可覆盖），offset 负值防浮层贴边裁剪，`a[href]` 补档覆盖 markdown 链接。新交互件**不另写焦点样式**，缺焦点环即全局规则缺 `:focus-visible` 路径（如改用非五类元素承载交互）——先修元素形态再谈环。
2. **禁裸 `outline: none` / `outline-hidden` 抹焦点**（含 `::-moz-focus-inner` 类重置）。本仓未借 aelrova 的 outline 禁令 lint 规则（v1 不做 prettier/规则面扩张），该禁令落 PR 必查清单第 7 条。
3. hover 才显现的控件必须同时被 `:focus-within`/`:focus-visible` 显现（ui-design-system §7 既有规则；现状成员：`.vv-ws-actions`/`.vv-wspanel-close`/`.vv-collapse-btn`/`.vv-tab-close` 族）。
4. 焦点环色的可见性由对比度机检承接：`--ui-accent`/`--ui-bg` 非文本 ≥3:1 配对在测（tools/design-tokens/test/contrast.test.ts）。

**机检载体**：焦点环色值 = contrast.test.ts 非文本配对机检；`svelte/valid-compile`（交互元素的编译器 a11y 面）；裸 outline 抹焦点与 hover 键盘等价**新增点**落 PR 必查清单第 7 条。

---

## 6. 交互件与 e2e 锚关系（改前必读）

- 本清单全部类名（`.vv-error-*`、`.vv-tabctx`、`.vv-tbmenu-pop`、`.vv-status-picker`、`.vv-dl-confirm` 等）同时是 e2e 主锚点：**只允许改样式规则本身，不得改名/删除/合并元素**（ui-design-system §0 红线 1 同源）。
- 抽屉开合判定的 computed transform 通道（e2e/drawer.ts）、断点冻结（≤900/≤600）见 ui-design-system §0 红线 4，本清单不重复载。
- 新交互件的 e2e 锚命名沿用 `.vv-<域>-<件>` 惯例；注册进本清单时在「机检载体」列写明锚名。

---

## 7. 新条目登记模板

```
| 类名/通道 | 宿主组件 | z-index 档 | OVERLAY 入册(是/否) | 关闭通道 | 机检载体 |
```

登记位置：浮层/菜单入 §1/§2 对应表行；新通道类型（第四类反馈面等）先在 §4 增节、再补行为规格与机检锚。登记 PR 与实现 PR 同笔提交（「先登记后使用」可 diff 核对）。

---

## 附：证据清单

- 实读：`apps/web/src/lib/AppShell.svelte:840-860`（OVERLAY_SELECTOR 现值 12 类；终点 2026-12-23 终审订正——前稿 918 为 awk `\];` 误匹配后文），`:1564-1573`（boundary failed 片段）、`:2072-2313`（抽屉/toast/zen-exit z 值）、`apps/web/src/app.css:104/162-172/176/203/337/362/410-420/439-441/509-516/589-601/616/692/722/844`、`packages/vviewer-core/src/dispatch/errorRenderer.ts`（全文，内联样式 :149/:154）、`DownloadConfirmCard.svelte:33`、`TabBarMenu.svelte:246-262`、`GlobalSearchPanel.svelte:255`、`DownloadProgressCard.svelte:39-60`、`packages/vviewer-markdown/src/markdown.css:78`。（2026-12-23 终审重推：§2 z 表与实读行不在 designDoc/e2eDoc 锚守卫范围〔守卫只覆盖表 1 role/confirm 行〕，Task 3 机械平移后本项按源码实测逐锚重推——含批次 artplayer 注释 +8 平移与预存漂移两类）
- rg 实测（2026-11-19 复核；读屏通道计数 2026-11-22 增量复核，2026-12-30 GPL 可选渲染器设置新增点同步复核）：`z-index` 全仓（apps/web/src + packages，值域 1/20/25/30/31/32/50/60/90/100 全档定位，竖条钮档 5 已随 spec A 退役）；`role="status"` 27 处 DOM 点（rg 33 行含 6 条注释引用行——CdnSection.svelte:4/:17、DownloadProgressCard.svelte:60、FontsSection.svelte:198/:499/:508）+ `aria-live="polite"` 4 处（表 1 穷举口径；2026-11-21 常驻错误面 Task 12/13 两处 inline 详情块新增后同步登记；2026-11-29 L8 Task 18 增量复核 5 处——TreeNodeRow.svelte 节点详情块新增同步登记）；`window.confirm` 8 处 + 裸 `confirm(` 1 处（表 2 穷举口径）；`svelte-ignore a11y-*` 依据注释五处；`OVERLAY_SELECTOR` 消费面（mountsManagerUi.test.ts:143-147 源码锚）。
- 登记（非现状实测）：`.vv-error-card--inline` 错误卡 inline 变体的登记条目（2026-11-21）依据设计稿 `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §7.3.1 与实施计划 `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 9（p2-semantic-reg）——登记先于使用（§0 规则 2），树源行侧实施锚已随 Task 12 回填（`FileTree.svelte:258`；2026-11-28 T2 M39 对接 codedMessageOf 加行后行号回填、2026-11-29 C5 重试跟随随候选 5 Task 5 回填），挂载行侧实施锚已随 Task 13 回填（`MountsManager.svelte:777`，触发钮 = 状态列徽标 `:741-748`），机检锚（e2e 展开态 + axe 扫描态）待 Task 14/15。
