# 触屏适配档案（TP 域：三态切换 + 触屏档案常显与加大目标 + 中缝把手热区升档 + 档案×zen + 触屏真实手势 + 手机档状态栏让位）— e2e 场景（TP-01~16）

> 来源 spec B `docs/superpowers/specs/2026-11-12-touch-profile-design.md`（自动感应 + 三态设置 + 触屏档案）+ spec `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.2（P3 组一：TP-08/09 触控目标断言）+ plan `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 18 + spec `docs/superpowers/specs/2026-12-22-residuals-closure-design.md` §6.1 D9（TP-11~15 触屏真实手势，P-E4）。
>
> 脚本：`apps/web/e2e/b-touch-profile.spec.ts`（域独占文件，TP-01~15 全域在此）。
>
> 编号段：`TP-`（Touch Profile）。既有 TP-01~07 见本文件 §2；**TP-08/09 为 2026-11-21 新增**（P3 组一补缺）；**TP-10 为 2026-12-22 新增**（簇 5 缺口补强 Task 15，P-E5 partial）；**TP-11~14 为 2026-12-22/23 新增**（残余收口 Task 8，D9 P-E4 触屏真实手势）；**TP-15 为 2026-12-23 新增**（Task 8 评审 F3 失连自愈钉腿）。
>
> **2026-11-21 补（P3 组一缺口收口）**：TP-08/09 落点。此前本域**零域文档**（场景散在 spec 文件里）——本文件是该域的**首份**域文档，收录既有 TP-01~07 与本轮新增的 TP-08/09。

## 1. 目的与来源

本域钉**触屏档案**（`data-touch` 属性驱动的交互优化层）的四条语义主线：

1. **档案何时生效**（TP-01/02/03/07）：三态设置（auto / touch / desktop）→ `html[data-touch]` 的翻转与落盘；auto 档按 `any-pointer: coarse` 感知；强制桌面档在 coarse 在场时**仍回收**档案（媒介查询挡不住的回收路径）；运行时 `matchMedia` change 热更新。
2. **档案下界面变成什么样**（TP-04/05/06/10）：hover 依赖控件**恒显**（FileTree 源行删除钮、工作区操作簇、管理面板关闭钮）、点击目标**加大**（菜单条目 8px 档、抽屉浮钮 ≥40px）；触屏档案 × zen 组合（TP-10：zen 保持 data-touch、zen 规则隐藏把手、浮层 Esc 分层、退出后热区恢复与 reload 持久）。
3. **触控目标的尺寸底线**（TP-08/09，本轮新增）：中缝调宽把手 `.vv-colhandle` 在触屏档案下热区 6px → 24px（WCAG 2.2 AA 2.5.8 底线档）；标签栏滚动箭头 `.vv-tabbar-arrow` **维持 24×24**（用户裁决 5：放大有溢出/盖行风险）。
4. **触屏真实手势行为面**（TP-11~15，2026-12-22 Task 8，D9 P-E4）：中缝把手**真实触屏拖宽**（clamp 预览/落盘/reload）；tab **指针拖排**（原位拒/区尾受理/越区回弹，与 HTML5 drop 同一 `reorderIds` 数学）；tab **长按菜单**（与拖排互斥、pending 期 slop 容忍、松手不重排不关菜单、拖动不触发菜单）；**pointercancel 清理**；**失连自愈**（TP-15：被拖 tab 卸载后状态机残态清理防楔死）。此前 P-E4 为 gap：TP-09 只断几何与 `touch-action` 声明值，SCRL-08 只断溢出条横滑滚动，tab 重排只有鼠标 HTML5 drag（TA/TAX 系）——触屏端两条真实手势（拖宽/拖排/长按菜单）零行为锚。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| 档案状态域（runes 单例） | `apps/web/src/lib/touchProfile.svelte.ts`：`touchProfileState`（mode / coarse / touchPoints）、`initTouchProfileProbe()`（`matchMedia('(any-pointer: coarse)')` 探测 + `change` 监听）、`applyTouchDataset()`（`html[data-touch]` 的**唯一写点**：`on` → 置 `data-touch="on"`，`off` → 删属性）、`syncTouchProfile(s)`（设置 → 档案同步） |
| 纯判定函数 | `apps/web/src/lib/touchProfile.ts:11-15` 的 `resolveTouchActive(mode, coarse, touchPoints)`（`mode==='touch'` → true / `'desktop'` → false / `'auto'` → `coarse && touchPoints > 0`） |
| 设置字段（单源在 layout 节） | `apps/web/src/lib/layout.ts:28-36`（`DEFAULT_LAYOUT.touchMode = 'auto'`）、`:60-75`（`sanitizeLayout` 归位，`touchMode` 走 `TOUCH_MODES` 枚举白名单脏值归位）；设置面 `apps/web/src/lib/settings/LayoutSection.svelte:42-45`（写 draft）、`:108`（`<select aria-label={t('settings.layout.touchAria')}>`） |
| 档案常显面（CSS） | `apps/web/src/app.css:490`（`html[data-touch='on'] .vv-ws-actions { opacity: 1; }`）、`:544`（`.vv-wspanel-close`）、`:640-641`（`.vv-tabbar-menu .vv-tbmenu-trigger` / `.vv-tbmenu-item { padding-block: 8px; }`） |
| 抽屉浮钮升档 | `apps/web/src/lib/AppShell.svelte:2043-2044`（`:global(html[data-touch='on']) .vv-drawer-toggle, .vv-right-toggle { min-width: 40px; min-height: 40px; }`——scoped 块写法，故用 `:global()`） |
| 中缝把手（基态） | `apps/web/src/app.css:349`（`.vv-strip, .vv-colhandle, .vv-collapse-btn { display: none; }` 基态隐藏）、`:376-380`（`@media (min-width: 901px)` 块内 `.vv-colhandle { display: block; flex: none; width: 6px; cursor: col-resize; touch-action: none; position: relative; }` + `::after` 视觉线 `left: 2px; width: 2px`）、`:390`（**升档规则** `html[data-touch='on'] .vv-colhandle { min-width: 24px; }`）、`:440-442`（zen 内 `.vv-shell.zen .vv-colhandle { display: none; }`） |
| 中缝把手（DOM） | `apps/web/src/lib/AppShell.svelte:1623-1640`（左侧·调文件树宽，`data-side="left"`）、`:1653-1670`（右侧·调属性面板宽，`data-side="right"`）；两侧同款 CSS |
| 把手无障碍名 | `apps/web/src/lib/i18n/catalogs/zh-CN/shell.ts:45-48`（`shell.colhandle.treeAria` / `metaAria` / `title`）、`catalogs/en/shell.ts:44-47` |
| 标签栏滚动箭头 | `apps/web/src/app.css:581-587`（`.vv-tabbar-arrow { width: 24px; height: 24px; border: 1px solid; border-radius: var(--vv-radius-full); … }` + 左右定位）、`apps/web/src/lib/TabBar.svelte:522-533`（左箭头 `{#if vis.left}` 条件挂载）、`:621-632`（右箭头 `{#if vis.right}`） |
| 箭头可见性重算 | `TabBar.svelte:318`（`vis = $state({left:false,right:false})`）、`:320-323`（`updateVis()` → `arrowVisibility(scrollLeft, clientWidth, scrollWidth)`）、`:328-344`（ResizeObserver + scroll + resize 三通道重算的 `$effect`） |
| tab 指针手势状态机（D9，2026-12-23） | `TabBar.svelte`（「触屏/笔 tab 指针手势」段）：`PTR_MOVE_PX=8` / `PTR_HOLD_MS=500` 常数、`ptrDown/ptrMove/ptrUp/ptrCancel`（单状态机，`ptrMode: pending→drag|menu`）、受理门（`scroller.scrollWidth - clientWidth > 1` → 退出不转拖）、`touchmove` 认领否决器（drag 态 `preventDefault`，挂触发起始元素）、失连自愈（`ptrDown` 占用分支探测在途手势起始元素 `isConnected`，失连清残态接管——评审 F3，TP-15）、`ptrSwallowNextClick`（drag/menu 松手合成 click 抑制，文档 capture 只吞 `.vv-tab` 上的 click）、落点判定复用 `dropRejected`（= HTML5 drop 同一 `reorderIds` 数学）；模板接线 `.vv-tab` 壳 `onpointerdown/move/up/cancel` |
| CDP 触摸合成装置 | `apps/web/e2e/touch.ts`（helper 形态，跨 spec 可导入）：`openTouchSession`（`Input.dispatchTouchEvent` 跨帧会话）、`touchDrag`/`touchPinch`、`touchSettle`（两帧落盘等待——派发晚于 send 返回的实证处理）、头注载 2026-12-23 探针实证（pointerType=touch 无需 setTouchEmulationEnabled / touchEnd 所列触点=被抬起手指 / 溢出条横滑首帧 pointercancel 滚动接管胜出） |

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；断言面 = `html[data-touch]` 属性 / DOM 计算样式 / 元素包围盒；**零外网**（本地源经 `__vvOpenDirImpl` 注入）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| TP-01 | 应用挂载完成（init 通道 + 壳层可见） | 读 `html` 的 `data-touch` 属性 | ① mobile project：`html[data-touch="on"]`（hasTouch 天然翻转 `any-pointer: coarse`）；② chromium project（fine pointer）：`html` **无** `data-touch` 属性（auto 档不吃档案）；③ mobile 分支带前置探针守卫：`matchMedia('(any-pointer: coarse)')` 为假则 skip 备案（BUG-26 先例形态） |
| TP-02 | 注入目录（`src-a/solo.txt`） | 设置中心 → 布局组 → 触屏适配模式 `touch` → 应用 → 关闭；再切 `desktop` | ① touch 档：`html[data-touch="on"]`，FileTree 源行删除钮 `opacity: 1`（无 hover 揭示）；② desktop 档：属性消失，删除钮回 hover 语义（悬停 1 / 指针移出 0）；③ `localStorage.vviewer:settings` 的 `layout.touchMode === 'desktop'`（落盘） |
| TP-03 | `goto` 前 CDP `Emulation.setTouchEmulationEnabled`（coarse 在场） | auto → desktop → auto | ① auto 档：coarse 在场吃档案（`data-touch="on"`）；② desktop 档：**coarse 在场仍回收**（属性消失 + 删除钮 `opacity: 0`，无 hover）；③ 回 auto：属性回归（强制桌面档核心语义——媒介查询挡不住的回收路径） |
| TP-04 | chromium：强制 `touch` 档；mobile：天然 coarse | chromium：开融合菜单 → 读首个 `.vv-tbmenu-item` 的 `paddingTop`；mobile：读 `.vv-drawer-toggle` 包围盒 | ① chromium：`paddingTop === '8px'`（菜单条目 8px 档在 >600px 视口下经 `data-touch` 等价通道生效）；② mobile：抽屉浮钮包围盒宽高 **均 ≥ 40**（32px 基态即红，升档实证） |
| TP-05 | mobile project；注入目录 | 开左抽屉 → 读源行删除钮 `opacity` | `opacity === '1'`——无 hover 恒显（既有 `hover:none` 断言迁移后保持的 mobile 直证版） |
| TP-06 | chromium；强制 `touch` 档 | 开菜单 → 工作区子菜单 → 读 `.vv-ws-actions`；`Alt+W` 开管理面板 → 读 `.vv-wspanel-close`；再切 `desktop` 档复测 | ① touch 档：两处 `opacity === '1'`（指针移出内容区后仍恒显）；② desktop 档：两处回落 `opacity === '0'`（证明断言非恒真；设置中心开合会带走管理面板，需按需重开） |
| TP-07 | chromium；`goto` 前 CDP 触摸模拟**开** | 关触摸模拟 → 再开 | ① 关：`data-touch` 属性消失（`matchMedia` change 热更新，`touchProfile.svelte.ts` 的 `mq.addEventListener('change', sync)` 路径）；② 再开：属性回归（双向热更新） |
| **TP-08** | 造 tab 条溢出（注入 25 文件 + 连开 25 tab，回卷 `scrollLeft=0`） | 读右侧滚动箭头 `.vv-tabbar-arrow[data-side="right"]` | ① 箭头**可见**（`{#if vis.right}` 条件挂载的溢出前提成立）；② 声明值 `width`/`height` 均 `24px`；③ 渲染包围盒宽高**均恰为 24**（button 的 UA `box-sizing: border-box` → 1px 边框含在 24px 内，声明值与渲染值合一） |
| **TP-09** | chromium only；两个把手在场（`count === 2`） | 强制 `touch` 档 → 逐个读把手；再强制 `desktop` 档 → 逐个读把手 | ① touch 档：两个把手各**可见**、包围盒宽 **≥ 24**、`touch-action === 'none'`、视觉线伪元素 `::after` 的 `width === '2px'` 且 `left === '2px'`（**视觉线宽不变**，热区向右生长）；② desktop 档：两个把手包围盒宽**恰为 6**（基态回落——证明升档由触屏档案门控，而非全局改宽） |
| **TP-10** | chromium only（mobile project 把手恒隐，见 §3.3）；强制 `touch` 档（`data-touch="on"`）→ Ctrl+Alt+Z 进 zen | ① 读 data-touch 与 `.vv-colhandle` computed display；② zen 中 Ctrl+, 开设置中心 → Esc；Ctrl+P 开快速打开 → Esc；③ 无浮层 Esc 退 zen，读 data-touch/`layout.zen`/把手热区；④ reload 复读 | ① zen 中 `data-touch="on"` 保持、两个 `.vv-colhandle` 均 `display: none`（`.vv-shell.zen` 规则隐藏）；② 设置中心/快速打开浮层 Esc 只关浮层、`.vv-shell.zen` 保持 1、`data-touch` 仍 on；③ 退出 zen 后 `.vv-shell.zen` 计数 0、`data-touch` 仍 on、`layout.zen=false` 落盘、把手可见且热区 **≥ 24** + `touch-action: none` + `::after` 2px/left 2px；④ reload 后 `data-touch="on"`、zen 不落、把手热区仍 **≥ 24**（touch 档与 zen=false 持久） |
| **TP-11** | chromium only（把手 ≥901px 段恒显，mobile 恒隐同 TP-09）；goto 前 CDP `Emulation.setTouchEmulationEnabled`（coarse 在场 → auto 档吃档案 → 把手热区 24px，起点坐标可靠） | ① CDP touch 单指按把手中心拖 +400 → 拖拽中读 `--vv-side-w`；② 松手读 localStorage；③ 重取把手中心反拖 -400；④ reload 复读 | ① 拖拽中实时预览 **480**（260+400 → `clampWidth` 上限；`touchSettle` 两帧后读——派发晚于 send 返回）且落盘值仍为初始态（拖拽途中学不写盘）；② 松手 `layout.leftWidth === 480` 落盘；③ 反向拖 **180**（480-400 → 下限）并落盘；④ reload 后渲染宽与落盘值均 180 |
| **TP-12** | chromium only；注入 ttab/aa/bb/cc/dd 开 4 文件 tab，右键固定 cc（序 [cc,ttab,aa,bb,dd]——pin 语义 TA 锚承载，此处只造 pinned 区） | CDP touch 单指序列四腿：① aa 起拖 +12px（自身内）；② bb 拖到 ttab 左沿；③ aa 拖到 cc 左沿；④ cc 拖到 ttab 右沿——各腿拖拽中读 `.vv-tab-dragover` 指示、松手读组序 | ① 原位拒：无指示、序不变（fromId===toId）；② 普通区受理：拖拽中指示在 ttab 且 `data-drop-before="true"`，松手提交 **[cc,bb,ttab,aa,dd]**、指示清零；③ 越入 pinned 区拒（回弹）：无指示、序不变；④ pinned 越区尾拒：无指示、序不变——与 HTML5 drop 同一 `reorderIds` 拒绝数学（TAX-02/03 的触屏镜像） |
| **TP-13** | chromium only；注入 ttab/aa/bb 开 2 文件 tab | CDP touch：① aa 上按住 650ms（>500ms 阈值）；② 按住中 +2px 微动；③ 松手；Esc；④ bb 上起拖即 +40px 竖移后等 650ms；⑤ bb 上 touchStart → +3px（pending 期 ≤slop）→ 等 650ms | ① 按住中既有右键菜单 `.vv-tabctx` 开启（探针实证桌面 Chromium 长按无 contextmenu 合成——菜单由 pointer 状态机开启）且含「关闭」项；② 微动不转拖（无指示）、菜单保持（互斥）；③ 松手**不重排**、**菜单不关**（松手合成 click 被抑制——不抑制则 click 落菜单首项「关闭」直接关 tab）；④ 拖动中 650ms 后**无菜单**（长按计时已清）且序不变；⑤ pending 期 slop 容忍：微动不取消计时，650ms 后**菜单照开**且无拖拽指示（评审 F1——②走 menu 态早退分支，本腿钉 `dist <= PTR_MOVE_PX` 的 pending 分支） |
| **TP-14** | chromium only；同 TP-13 装置 | 合成 `PointerEvent` 派发（CDP 无直接 pointercancel 注入通道）：① pointerdown(id 99) → 100ms → pointercancel → 等 700ms；② pointerdown(id 98) → pointermove 到 bb 左沿 → pointercancel；③ 真实 CDP 长按 bb | ① pending 被 cancel：**菜单永不出现**（长按计时清）、序不变；② drag 态被 cancel：`.vv-tab-dragover` 1 → **0**（dragFromId/dragOver 复位）、序不变；③ 状态机未污染：真实长按照常开菜单、松手菜单保持、Esc 收净、序不变 |
| **TP-15** | chromium only；注入 ttab/aa/bb 开 2 文件 tab | ① A 指（CDP touch）拖 aa 起拖悬到 bb 左沿（指示在场）；② 鼠标点 aa 关闭钮（click 通道不经状态机）→ aa 卸载；③ A 指移到状态栏（非 tab 面）抬起——pointerup 不落任何 `.vv-tab`；④ bb 上真实 CDP 长按 | ① 拖拽指示在场（drag 态确认）；② 序 [ttab,bb]；④ **菜单照常开启**（失连自愈：ptrDown 探测在途手势起始元素 `isConnected` 失连 → 清残态接管——无自愈则 ptrId 滞留吞掉全部后续触屏 tab 手势）、无残留指示、序不变、Esc 收净 |
| **TP-16**（P-C7 补锚，2026-12-23 残余收口批 Task 18） | 打开文件（状态栏在 ViewerPane 内——须先有打开的 tab）；双 project 分支 | mobile：读 `.vv-statusbar` computed `padding-left/right`；读 `.vv-right-toggle` 包围盒。chromium：读同一状态栏 padding | ① mobile（375px ≤600px 档，app.css `@media (max-width:600px)` 规则）：`.vv-statusbar` `padding-left`/`padding-right` 均 **40px**——状态栏文本不再入浮钮之下（走查 medium 缺陷面：375×667 实测左右钮各压住行首/行尾 ~30px 的让位修复面）；② mobile：`.vv-right-toggle` 包围盒宽高均 **≥40**（TP-04 只锚 `.vv-drawer-toggle`——`html[data-touch='on']` 升档规则同时覆盖两个浮钮，右浮钮为其未锚兄弟）；③ chromium（1280px，>600px 档）：`.vv-statusbar` padding-left/right 均 **10px**（基态 `padding: 2px 10px`）——证明 40px 让位由 ≤600px 断点门控而非全局改值（双档对照） |

### 2.1 恒真性自查（每条断言对应的「产品改动会打红」）

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| TP-08 箭头可见 | 箭头改成常显（`{#if vis.right}` 去掉）→ 「溢出前提」判据失效；或箭头被移到滚动容器内（随 scrollLeft 位移）→ 回卷后不可见 |
| TP-08 包围盒 24×24 | 箭头改小（触屏目标跌破 24px 底线）→ 宽度红；箭头放大（用户裁决 5 明令不放大，放大会溢出/盖行）→ 宽度红；`box-sizing` 改成 content-box → 渲染盒 26×26 红（声明值仍 24，渲染值红） |
| TP-09 把手 count 2 | 左右把手任一被条件移除（如右栏默认折叠时移除右把手）→ count 红 |
| TP-09 touch 档宽 ≥24 | 升档规则 `html[data-touch='on'] .vv-colhandle { min-width: 24px; }` 被删/被改小 → 宽度红（**已实测翻红**：见 §3.1）；升档改到 `@media (min-width:901px)` 块内但选择器漏 `html[data-touch='on']` 前缀 → 桌面档也会变 24 → desktop 档的 6px 断言红 |
| TP-09 `touch-action: none` | 基态 `touch-action` 被改成 `auto`/`pan-y` → 触屏拖拽把手被滚动接管，红 |
| TP-09 `::after` 2px / left 2px | 有人把「视觉线」改成整条 24px 宽的可见条（热区与视觉合一）→ 伪元素宽度红；视觉线左偏移改动 → `left` 红 |
| TP-09 desktop 档宽 = 6 | 升档写成全局 `.vv-colhandle { min-width: 24px }`（漏档案门控）→ 桌面语义被污染，红 |
| TP-01~07 的既有断言 | 见各用例注释所述锚；本轮**零改动**（TP-08/09 只新增用例，不动既有断言） |
| TP-10 data-touch 保持 | 进/退 zen 误删 `data-touch` 或未恢复 touch 档 → 属性断言红；zen 隐藏规则被 `.vv-colhandle` 触屏升档盖过（`min-width` 不影响 display）→ display 断言红；设置/快速打开 Esc 连带退 zen → `.vv-shell.zen` 计数红；退出热区升档丢失（`html[data-touch='on']` 规则失效/退出未还原）→ 宽 ≥24 红；reload 未恢复 touchMode/zen=false → 属性/类/热区红 |
| TP-11 拖拽中预览 480 | `startDrag` 触屏路径断（pointerType 门/捕获缺失）→ 拖宽不动 → 260 红；`clampWidth` 上限改值 → 480 红；实时预览改「松手才生效」→ 拖拽中读数 260 红 |
| TP-11 拖拽途中学不写盘 | `moveDrag` 改为逐 move 落盘 → 松手前落盘值 480 红 |
| TP-11 松手落盘 + reload 恢复 | `endDrag` 不调 `updateLayout` → localStorage 红；持久化链断（saveSettings/sanitizeLayout）→ reload 后读数红 |
| TP-12 受理与拒绝 | pointer 状态机拆掉（touch/pen 不进机器）→ 全腿无指示、序不变，②的受理腿红；落点判定换掉 `dropRejected`（不复用 `reorderIds`）→ 拒绝腿与 HTML5 drop 数学漂移即红；受理门误放溢出条 → 与 SCRL-08 抢手势（见 §3.4） |
| TP-12 松手提交 | `ptrUp` 不按 `dragOver` 提交（或提交后又清）→ ②序不变红 |
| TP-13 长按开菜单 | 计时器阈值改值（500ms 档）→ 650ms 后无菜单红；菜单开在错误坐标/tab（`ptrX/ptrY` 未随行）→ 菜单项断言红 |
| TP-13 松手不重排不关菜单 | 松手合成 click 未抑制（`e.preventDefault()` + `ptrSwallowNextClick` 双保险拆一且另一失效）→ click 落菜单首项「关闭」→ tab 关闭序变红 / 菜单消失红 |
| TP-13 拖动不触发菜单 | 转 drag 分支不清长按计时 → 650ms 后菜单出现红（互斥破） |
| TP-14 pointercancel 清理 | `ptrCancel` 不清计时 → ①700ms 后菜单出现红；不清 drag 态 → ②指示残留红、（真实滚动接管时）误提交重排；cancel 后状态变量不复位 → ③真实长按失效红 |
| TP-13 ⑤ pending slop 容忍 | `dist <= PTR_MOVE_PX` 分支改坏（如阈值归 0、或任意 move 即清计时/转拖）→ 微动后 650ms 无菜单（⑤红）；转拖则无菜单 +（落点在 tab 上时）指示红 |
| TP-15 失连自愈 | `ptrDown` 占用分支无失连探测（`ptrEl.isConnected` 检查缺失）→ 残态滞留吞掉后续手势 → ④菜单永不出现红；探测存在但清理不净（漏清 dragFromId/dragOver/timer）→ ④残留指示红或误动作；清理误伤正常并发（第二指在活元素上被接管）→ TP-12/13 相关腿红（回归护栏） |
| TP-16 状态栏让位 | `@media (max-width:600px)` 的 40px 让位规则被删/改小 → mobile 的 40px 断言红；让位改成全局（无断点门）→ chromium 的 10px 基态断言红；`.vv-right-toggle` 的 `html[data-touch='on']` 升档规则被删 → mobile ≥40 断言红（32px 基态即红） |

## 3. 验收行为

### 3.1 TP-09 的产品改动与断言方向（**期望锚**，非现状锚）

- **缺陷（现状锚 → 期望翻转）**：`.vv-colhandle` 的热区只有 **6px**（`app.css:376-377` 的 `width: 6px`），远低于 WCAG 2.2 AA SC 2.5.8「Target Size (Minimum)」的 24×24 CSS px 底线——触屏用户在 ≥901px 段的触屏笔记本上几乎点不中这条把手。
- **产品改动（2026-11-20 复核补列，Task 17 落地，commit `e5bc31a`）**：`app.css:390` 新增 `html[data-touch='on'] .vv-colhandle { min-width: 24px; }`（6px → 24px）。**视觉线宽不变**——2px 的 accent 线仍在 `::after`（`left: 2px; width: 2px`），只长热区、热区向右生长。落点为**全局**规则（`app.css` 非 scoped，裸属性选择器免 `:global`；`:global()` 是 `AppShell.svelte` scoped 块的写法），且**不再包一层媒体查询**——把手的 `display: block` 只在 `@media (min-width: 901px)` 段内，≤900px 恒隐 → `min-width` 在窄段无生效对象。
- **断言方向**：TP-09 是**期望锚**（新用例，断言「应当 ≥24px」），不是把现状换个写法。既有 TP-01~07 **一字未动**（本轮无「改产品导致既有断言翻红」的情形，未弱化任何产品语义换绿）。
- **翻红路径实测（2026-11-21）**：用 `page.addStyleTag` 抵消升档规则（`html[data-touch='on'] .vv-colhandle { min-width: 0 !important; }`）后，探针实测把手宽度由 **24px 回落 6px** → TP-09 的「宽 ≥24」断言即红。断言非恒真。

### 3.2 TP-08 的现状锚与「不放大」决策

- **现状锚**：`.vv-tabbar-arrow` 的声明与渲染盒均 **24×24**（`app.css:581-584`；button 的 UA `box-sizing: border-box` → 1px 边框含在 24px 内，探针实测渲染盒 24×24）。该值已在 WCAG 2.2 AA 2.5.8 的底线上。
- **不放大（用户裁决 5）**：滚动箭头 absolute 浮置于滚动区两端（`left/right: 4px`），放大有**溢出/盖行**风险（盖住末枚 tab）→ 本轮**只扩 `.vv-colhandle`**。TP-08 把「维持 24×24」钉成断言：日后若有人顺手放大箭头（值变 24→28），TP-08 即红。
- **箭头只在溢出时在场**：箭头由 `{#if vis.left}` / `{#if vis.right}` 条件挂载（`TabBar.svelte:522/621`），**仅在 tab 条溢出时出现** → TP-08 必须先造溢出（25 文件 + 25 tab 的装置，见 §4.2）。

### 3.3 断点门与已知边界（本域不覆盖，非缺陷结论）

1. **TP-09 只能在 chromium project 断**：把手 `display: block` 只在 `@media (min-width: 901px)` 段内（`app.css:371-381`；601–900px 段（`:382-384`）只重开右侧条，≤900px 恒隐）→ playwright 的 mobile project（375×667）下把手**恒 `display:none`**（探针实测：包围盒 0×0，`touch-action` 回落 `auto`）。mobile 分支 `testInfo.skip` 并注明理由——**用例级取舍，不是规则豁免**。
2. **手机用户吃不到这次升档**：≤900px 段把手本就不存在（拖拽调宽在窄段被禁用，`AppShell` 的 `startDrag` 同条件）。升档的实际受益者是**宽屏触屏设备**（触屏笔记本 / 带触摸屏的台式机，触屏档案设计 §1 的核心动机场景）。
3. **zen 内把手恒隐**：`app.css:440-442` 的 `.vv-shell.zen .vv-colhandle { display: none; }` → 断言须在**非 zen 态**取（本域全程非 zen）。
4. **`.vv-tabbar-arrow` 的常显化未做**：触屏档案设计 §3.3.1 ①把「SCRL 箭头 hover/focus 显隐——触屏档案下常显或点滚动体边缘唤出」列为**裁量项**，本轮未落地 → 登记为已知边界，非缺陷结论。

### 3.4 TP-12/13 的两条实现裁决（2026-12-23，D9 落地口径）

1. **溢出条受理门（触屏拖排 × SCRL-08 同轴让位）**：tab 触屏拖排与触屏横滑滚动（SCRL-08 钉档：溢出条 touch swipe → scrollLeft 前移）是**同一手势**（tab 条上的水平位移）——位移 >8px 转拖排会让溢出条再无可滚之路。裁决：pointer 状态机在 `scroller.scrollWidth - clientWidth > 1`（横向溢出在场）时**退出手势不转拖**，滚动语义独占溢出条；非溢出条无可滚之路，拖排独占。探针实证（2026-12-23）：溢出条上 10 步横滑，首帧位移即 pointercancel、滚动接管恒胜出——让位是顺势裁决而非逆势对抗；非溢出条无认领面，拖排确定性成立。
2. **drag 态 touchmove 认领否决器**：诊断实证（2026-12-23）Chromium 认领 pan 手势的判据是 **touch-action（auto）而非实际可滚性**——`scrollWidth === clientWidth` 的非溢出条上横移首帧同样 pointercancel。防御：`ptrDown` 时在触发起始元素挂 `passive:false` 的 `touchmove` 监听，`ptrMode === 'drag'` 时 `preventDefault()` 否决该帧认领（指针流存活、拖排可持续）；pending/menu 态不拦（tap 语义与系统手势让位）。受理门保证溢出条路径永不进 drag 态 → SCRL-08 的横滑不被 preventDefault，滚动照常。
3. **松手合成 click 双重抑制**：探针实证桌面 Chromium 触屏松手恒合成 click（pointerup → click）。drag/menu 分支松手 `e.preventDefault()`（指针事件规范：取消 pointerup 抑制兼容鼠标事件与 click）+ `ptrSwallowNextClick()`（文档 capture 级 click 监听，只吞 `.vv-tab` 上的 click，350ms 兜底摘除）双保险——不抑制则长按松手的 click 落在菜单浮层区域（菜单锚在指点位），而 drag 松手的 click 会激活落点 tab。pending（tap）分支不抑制，激活语义不变。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-touch-profile.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名；本域专属文件） |
| project | chromium（桌面 1280）+ mobile（375×667 hasTouch）；**TP-02/03/06/07/09/10/11/12/13/14/15 限 chromium**，TP-05 限 mobile，TP-01/04/08 双 project 跑（TP-04 按 project 分支断言） |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；playwright config 的 `webServer` 自动拉起 `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`） |
| 外网依赖 | **零**（本地源经 `__vvOpenDirImpl` 注入） |
| 用例规模 | 15 场景 = **15 个 test 声明**（TP-01/04/08 双 project 分支，其余单 project；`--list` 口径为 30 个执行——每声明 × 2 project 列出，运行期再按 project 取舍 skip）；实测 **18 passed / 12 skipped**（2026-12-23 评审修后全域复跑）；skip 清单：mobile 侧 TP-02/03/06/07（chromium 三态/CDP coarse 对照语义）+ TP-09~15（把手 ≥901px 段才渲染 / 桌面拖拽坐标基准），chromium 侧 TP-05（mobile 直证面） |
| 装置 | 目录注入 `__vvOpenDirImpl`（域内局部函数，随例复制——先例均为文件内局部函数未导出）；设置管线 `e2e/settings-center.ts`；抽屉 `e2e/drawer.ts`；菜单 `e2e/tabbar-menu.ts`；CDP 触摸模拟（TP-03/07，**独立 test 隔离**：`enable` 不 `disable`、page 每 test 重建即隔离）；CDP 触摸合成 `e2e/touch.ts`（TP-11~14，`openTouchSession`/`touchDrag`/`touchSettle`/`centerOf`）；右键 pin 与菜单项点击装置为 t-tab-actions `openTabMenu`/`runMenuItem`/`tabNames` 的域内副本（spec 互导禁令） |

### 4.2 夹具与数据

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| `solo.txt` | 单文件源（源行删除钮载体） | TP-02/03 |
| `ovf-01.txt`~`ovf-25.txt` | 25 枚同名族文件（零补零名，两两互不为子串——树行 `hasText` 定位无歧义）；连开 25 tab + 目录 tab = 26 枚，撑出 tab 条溢出 | TP-08 |

### 4.3 边界与注意事项

1. **溢出装置是域内副本**：源装置在 `b-tabbar-scroll.spec.ts` 的 `openOverflowTabs`（未导出），且 **spec 之间禁互导**（计划 Task 38 的 eslint `no-restricted-imports` 守卫）→ 本域复制副本，25 枚的量取既有实测档（桌面 1280 下 15 枚实测仅溢出 374px，余量不足）。
2. **连开 tab 会把 `scrollLeft` 带到最右端**（激活滚入行为，SCRL-05）→ 装置统一 `setScrollLeft(0)` 回卷后再断言箭头可见；不回卷则右箭头在滚定态恒不可见（假红面）。
3. **切换档案档位用设置中心管线**（`selectTouchMode`：开面板 → 布局组 → select → 应用 → 关闭）——`layout.touchMode` 只在**应用**时落盘，直接改 DOM 或跳过设置面都拿不到真实档案态。
4. **「视觉线宽不变」用伪元素断言**：`toHaveCSS('width', '2px', { pseudo: 'after' })` —— `::after` 的 `left`/`width` 是视觉线的唯一载体，热区升档**不得**动它。
5. **本域不读仓库树文件**（无 fixture 字节需求）→ 无需在 `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 登记。
6. **本域零产品改动面（2026-11-21）**：TP-08/09 只新增用例，不改 `AppShell.svelte` / `app.css` / `TabBar.svelte`（升档的 CSS 改动在 Task 17 已落地并单独提交）→ 不新增 UI 元素、不改类名（`.vv-*` e2e 锚不动），无需语义清单新登记条目。
7. **TP-10（2026-12-22 簇 5 缺口补强）**：产品打标值为 `data-touch="on"`（`touchProfile.svelte.ts:48` 唯一写点，off 删属性）——不是 `data-touch="touch"`；任务书措辞按实测产品语义订正。mobile project 天然 coarse 的触屏×zen 路径由 `mLZ-01..06` 间接覆盖；TP-10 限 chromium 是因为 `.vv-colhandle` 只在 ≥901px 段渲染（mobile 375px 恒 `display:none`，见 §3.3），而非规避规则覆盖。残余（zen 期触屏拖拽/长按 P-E4、移动抽屉×overlay P-C4）见 `coverage-matrix.md` §4.3——**P-E4 已于 2026-12-23 由 TP-11~14 收口**（zen 期例外见下条）。
8. **TP-11~14（2026-12-23 残余收口 Task 8，P-E4）边界**：
   - **限 chromium**：TP-11 沿 TP-09 口径（把手 ≥901px 段才渲染）；TP-12/13/14 沿 TA-02/THEME-03 桌面基准惯例（375px 下多 tab 拖拽坐标不可靠）。触屏语义由 CDP touch 注入真实成立（`touch.ts` 探针实证 pointerType='touch'、长按/合成 click 行为面），非鼠标路径换皮。
   - **溢出条上触屏拖排不可达（受理门，§3.4 裁决 1）**：溢出条的横滑由 SCRL-08 独占（滚动语义），拖排只在非溢出条受理——移动端溢出条的 tab 重排走箭头/管理面板，非缺陷结论。
   - **`touchSettle` 的由来**：CDP `dispatchTouchEvent` 的派生 pointer 事件派发可能晚于 send 返回（TP-11 实测两帧 move 后立读宽为 460 非 480），send 与读 DOM 之间须等两帧——`touch.ts` 的 `touchSettle` 承担。
   - **TP-14 用合成 `PointerEvent`**：CDP 无 pointercancel 直接注入通道；合成事件只验**产品清理处理器**（Svelte 委托接得合成事件——`bubbles:true` 必带），浏览器侧真实 cancel 由溢出条横滑的滚动接管面承担（探针实证首帧即 cancel，TP-12 受理门让位后该路径不进 drag 态）。
   - **TP-15（评审 F3，失连自愈）**：楔死前置条件用「鼠标点关闭钮」（click 通道不经状态机——`ptrDown` 对 mouse 早退）关掉被拖 tab；A 指（CDP touch）up 前先移到状态栏（非 tab 面），pointerup 不落任何 `.vv-tab` → 状态机收尾 handler 不触发。自愈判定面 = 下一次 `ptrDown` 探测在途手势起始元素 `isConnected`；修前实测 RED（④菜单永不出现）、修后 GREEN。
