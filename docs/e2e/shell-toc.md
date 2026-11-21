# 壳层目录视图（TOC 域：左栏树|目录切换 + 目录视图零污染）— e2e 场景（TOC-01~11）

> 来源 spec A `docs/superpowers/specs/2026-11-12-shell-toc-and-collapse-design.md`（左栏视图切换器 / 目录视图装配件 / zen 目录入口）+ spec `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.1（P3 组一壳层缺口：TOC-08/09/10 左栏视图零污染）+ plan `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 16。
>
> 脚本：`apps/web/e2e/b-shell-toc.spec.ts`（既有域文件续编，**未新建 spec 文件**——用户裁决 4「破例续进既有 spec 文件，域完整性优先」）。
>
> 编号段：`TOC-`（含 `mTOC-` 移动子段）。既有 TOC-01~07 + mTOC-01~03 见本文件 §2；**TOC-08/09/10 为 2026-11-21 新增**（本轮补缺）；**TOC-11 为 2026-11-22 新增**（渲染失败通道的空态归属）。
>
> **2026-11-21 补（P3 组一缺口收口）**：TOC-08/09/10 落定前先跑出**产品缺陷**——「切文件后左栏目录视图被一次瞬时空态静默踢回树视图且不可恢复」。修法与翻转面见 §3.1（**断言方向从「现状」改成「期望」**，未弱化产品语义换绿）。
>
> **2026-11-22 补（渲染失败通道）**：TOC-11 落定前跑出**产品缺陷**——「切到渲染失败的 tab 后左栏滞留在空目录视图且回不去树视图（死胡同）」。修法与翻转面见 §3.1 末条与 §3.3 第 3 条（失败渲染同样是「落定空态」，归属当前 tab）。

## 1. 目的与来源

本域钉**左栏视图切换器**（树 | 目录 segmented 两钮）与**目录视图装配件**（`TocView`）的壳层语义。既有 TOC-01~07 已覆盖「切换器可见可切 / FileTree hidden 保留实例 / aria-pressed 翻转 / zen 目录入口双浮钮 / 折叠钮几何」；**TOC-08/09/10 补的是「视图状态在切文件时的连续性」这一块空隙**：

1. **目录视图条目数与源文件 h2 数一致**（TOC-08）——此前无任何断言把「左栏目录里看到的条目」与「源文件里真实的标题数」钉在一起：条目数错（多一条、少一条、串源）都不会被任何既有锚发现。
2. **切文件后目录条目换源、树仍 hidden 且实例保留**（TOC-09）——「目录视图」是**会话态**（`leftView`，不进 settings/快照），用户在左栏选了「目录」后再切文件，这个选择**理应保持**；此前零覆盖 → 缺陷可以长期静默（见 §3.1 的实况）。
3. **切回树后目录 count 0、树可见**（TOC-10）——视图往返的**收口**面：切回「树」后目录视图必须真的卸载（不是「树与目录同时在场」也不是「目录项残留成幽灵条目」）。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| 左栏视图会话态 | `apps/web/src/lib/AppShell.svelte:184`（`leftView = $state<'tree' \| 'toc'>('tree')`——会话态，不进 settings/快照）、`:197`（`leftViewEff` 派生：zen 开左栏时强制目录视图，**不改写** `leftView`） |
| 左栏目录视图空态校正 | `AppShell.svelte:297-319`：`:297-311` 注释（口径与归属判据）、`:312-319` effect 本体——`leftViewEff === 'toc'` 且无目录数据 → 归位 `'tree'`；**归属判据**（`tocTabId` vs 当前激活 tab）见 §3.1 |
| 目录数据与其归属 | `AppShell.svelte:160`（`tocEntries`）、`:166`（`tocTabId`——目录数据的**归属 tab id**，随数据一并上行）、`:1644-1647`（`ontoc` 接线：数据 + 归属一并落 state） |
| 目录数据上行（ViewerPane 侧） | `apps/web/src/lib/ViewerPane.svelte:48`（`ontoc?: (entries: TocEntry[], tabId: string \| null) => void`  prop 契约）、`:1054`（渲染完成 → `ontoc?.(readToc?.() ?? [], current.id)`——**落定**报告，归属当前渲染的 tab）、`:1148`（渲染失败 catch → `ontoc?.([], current.id)`——失败渲染的**落定空态**报告，归属当前 tab）、`:1183`（cleanup → `ontoc?.([], current.id)`——切文件途中的清理报告，归属**上一** tab）、`:788`（目录 tab 落定空态报告） |
| 树容器（hidden 保留实例） | `AppShell.svelte:1584`（`<div hidden={leftViewEff !== 'tree'}>`——目录视图下 FileTree **仍挂载**，只是 hidden；展开态与快照恢复面跨视图保留） |
| 目录视图装配件 | `AppShell.svelte:1612`（左栏 `<TocView>` 渲染点）、`apps/web/src/lib/TocView.svelte`（三分支装配件：`.vv-outline` / `.toc` / `.meta-panel`）、`apps/web/src/lib/Toc.svelte:62`（`<nav class="toc">`）、`:68`（条目 `<li class="level-N">`） |
| 切换器 | `AppShell.svelte` 的 `.vv-left-switch` / `.vv-left-switch-btn`（显隐门 = 目录数据非空，与右栏目录钮同源；`aria-pressed` 表激活段） |

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；断言面 = 左栏 DOM（`.vv-side .toc` / `.vv-side .vv-tree` / `.vv-left-switch-btn`）；**零外网**（本地源经 `__vvOpenDirImpl` 注入）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| TOC-01 | 注入 md（3 个 h2）并打开 | 桌面左栏切换器「树 → 目录 → 树」 | ① 切换器可见；② 树钮 `aria-pressed="true"`、目录钮 `false`，切换后翻转；③ 目录视图下 `.vv-side .vv-tree` **hidden 且 count 1**（保留实例，非 count 0）；④ 切回树后 `.vv-side .toc` **count 0**、树可见 |
| TOC-02 | 注入 `.py`（PY_OUTLINE 载体）并打开 | 左栏切目录 | ① 切换器可见；② 左栏渲染**代码大纲**（`.vv-side .vv-outline`）而非 md TOC——outline 优先互斥；③ 大纲条目 5 条（引用过滤后）；④ 右栏同源同显（同一 `outlineDisplayed` 单值下行） |
| TOC-03 | 注入 `.txt` 并打开 | 读左栏 | ① 切换器 **count 0**（无目录数据 → 显隐门闭）；② 左栏保持纯树（`.vv-side .vv-tree` 可见） |
| TOC-04 | md 在场 | `Ctrl+Alt+Z` 进 zen → 点右浮钮 → 两次 Esc | ① zen 在场；② 右浮钮可见、`aria-pressed` 翻转；③ `data-zen-side="right"` 放行右栏，**栏内仅目录**（右栏切换器与折叠钮 hidden——元素在 DOM）；④ 浮钮不压住所开栏（包围盒不相交）；⑤ Esc 两段退出（先关侧、退 zen） |
| TOC-05 | md 在场 | zen → 左浮钮 → 两次 Esc | 同 TOC-04 的左栏同构（切换器/树隐、目录在场、浮钮不压栏、Esc 两段） |
| TOC-05/2 | `.txt`（无目录数据） | 进 zen | 双浮钮**均不渲染**（count 0）——zen 显隐门空态面 |
| TOC-06 | 60 文件树 + 40 h2 长目录 md | 滚动左右滚动体（含 `.toc` 内滚） | ① 折叠钮包围盒（x/y/width/height）滚动前后**逐值不变**；② 滚动确已发生（`scrollTop > 0`——防「滚动体不可滚」的假绿面） |
| TOC-07 | md 在场 | 读左右两栏的切换器与折叠钮包围盒 | 手写相交判定（至少一轴分离即不相交）判定为**不相交** |
| **TOC-08** | 注入 **两个** md：`toc-a.md`（**3** 个 h2）、`toc-b.md`（**2** 个 h2），两 tab 均打开、切回 A 源 | 左栏切「目录」 | ① 切换器可见、`.vv-side .toc` 可见；② `.vv-side .toc li` **恰 3 条**（= A 源 h2 数）；③ 条目文本逐条为 `['甲一','甲二','甲三']`（文本判据——两源条目数相同时计数无法分辨「换源」与「残留上一源」） |
| **TOC-09** | 同 TOC-08 装置（目录视图已在场，A 源 3 条） | 标签栏切到 `toc-b.md` | ① `.vv-side .toc li` 换源为 **2** 条；② 条目文本为 `['乙一','乙二']`（不是 A 的 3 条残留）；③ `.vv-side .vv-tree` 仍 **hidden 且 count 1**（视图切换不卸载 FileTree）；④ 目录钮 `aria-pressed="true"`（左栏仍是目录视图，未被静默翻回「树」） |
| **TOC-10** | 同 TOC-09 装置（切文件后仍在目录视图，B 源 2 条） | 点左栏「树」钮 | ① `.vv-side .toc` **count 0**（目录视图真卸载，非幽灵条目）；② `.vv-side .vv-tree` **可见**（树视图回显） |
| **TOC-11** | 注入 `toc-a.md`（3 个 h2）+ `bad.bin`（**读必失败**的 File：覆写 `arrayBuffer`/`slice`）双 tab 在场；回 md tab → 左栏切「目录」 | 标签栏切到 `bad.bin`（渲染失败 → 错误卡） | ① `.vv-error-card` 可见（失败面确在）；② `.vv-side .vv-tree` **可见**（失败渲染是「落定空态」→ 归属当前 tab → 校正 effect 归位 `'tree'`）；③ `.vv-side .toc` **count 0**（空目录视图卸载——修复前左栏滞留在空目录视图且回不去树视图，死胡同） |
| mTOC-01 | md 在场 | ≤900px 抽屉形态开左抽屉 | 抽屉头下方切换器可见可切，`aria-pressed` 随点翻转 |
| mTOC-02 | md 在场 | ☰ 抽屉头进 zen → 左浮钮 → 两次返回键 | 返回键先关侧（`closeZenSide` 含关抽屉 + `zenGuard` 重压 `history.state.vvZen===1`）再退 zen（两段） |
| mTOC-03 | md 在场 | 进 zen → 右浮钮 → 两次返回键 | ≤600px 右抽屉通道同构（移动无 Esc，返回键承接） |

### 2.1 恒真性自查（每条断言对应的「产品改动会打红」）

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| TOC-08 条目数 = 3 且文本逐条对上 | md TOC 提取漏一条/多一条（h2 未入目录或重复计入，计数红）；左栏目录渲染的是**右栏**的旧数据或上一文件的数据（文本红）；`.toc` 渲染分支被 outline 抢占（`.toc` 消失，计数红） |
| TOC-09 条目换源为 B（2 条 + 文本） | 切文件后 `tocEntries` 未随新 tab 更新（仍 A 的 3 条 → 计数与文本双红）；切文件时把上一文件的目录**残留**在前端（文本红） |
| TOC-09 树仍 hidden + count 1 | 目录视图改成**卸载** FileTree（count 0 → 断言红——判据是保留实例不是卸载）；树容器被移出 `.vv-side`（选择器失配 → count 0 红） |
| TOC-09 目录钮 `aria-pressed="true"` | 左栏目录视图在切文件后被静默翻回「树」（`aria-pressed` 红——**本域的核心缺陷判据**，见 §3.1） |
| TOC-10 `.toc` count 0 + 树可见 | 目录视图切回树后仍留在 DOM（count 红）；切回树时把树也隐藏（可见性红） |
| TOC-11 树可见 + `.toc` count 0（渲染失败后归位） | 渲染失败（读失败）路径**不上报目录空态** → 空态归属停在上一 tab → 校正 effect 判为「切文件途中的瞬时空态」→ 不归位 `'tree'` → 树仍 hidden（可见性红）+ 空目录视图滞留（count 红，**死胡同**：切换器随数据消失，用户回不去树视图）；反之若把「失败」误当**瞬时空态**而不归位、或是把**切换成功**的瞬时空态误当落定空态而归位（会误踢用户选的目录视图——TOC-09 的 `aria-pressed` 红） |
| TOC-01/03/05 的既有断言 | 见各条注释所述锚；本轮**零改动**（TOC-01 断言在 Task 12 树源行徽标落地后仍绿——徽标是源行的**子元素**，不是树容器的新增行） |

## 3. 验收行为

### 3.1 TOC-09 暴露的产品缺陷与修法（**断言翻转面**）

**缺陷（现状锚 → 期望翻转）**：用户在左栏选了「目录」视图，随后切到另一个文件——**左栏静默退回树视图**，且不可恢复（要再点一次「目录」）。

- **根因**：`AppShell.svelte` 的「左栏目录视图空态校正」effect 以 `tocEntries.length === 0` 判「目录数据消失 → 归位 `'tree'`」。但切文件过程中目录数据会**短暂**为空：`ViewerPane` 的渲染 effect cleanup 先把上一 tab 的目录清空（`ontoc?.([])`），新文件的内容随后才渲染完并上行新数据。这段窗口里「空」的成因是**清理上一源**，不是**当前文件没有目录数据**——两者在数组上不可区分，空态校正因此误判并把用户的目录视图踢回树视图。
- **修法（2026-11-21，本轮随 Task 16 落地）**：给目录数据加**归属**——`ViewerPane` 的 `ontoc` 上行时一并带出该数据的归属 tab id（`:1054` 渲染完成 → 归属当前 tab；`:1148` 渲染失败 catch → 归属当前 tab；`:1183` cleanup 清理 → 归属**上一** tab；`:788` 目录 tab → 归属该目录 tab），`AppShell` 落 `tocTabId`（`:166`）并在校正 effect 里加**归属判据**（`:312-319`）：空态归属当前激活 tab（或当前无激活 tab）才归位 `'tree'`；归属上一 tab = 切文件途中的清理报告（瞬时态）→ **保持目录视图**等新数据到位。
  - 目录 tab 的落定空态必须显式上报（`:788`）：否则切到目录 tab（无目录数据可报）时左栏会滞留在目录视图——切换器随数据消失，用户回不去树视图。
  - **渲染失败（错误卡）同样是落定空态**（`:1148`，2026-11-22 补）：`ViewerPane` 的 render catch 路径此前只清了大纲（`onoutline?.([])`）而**不上报目录空态**——归属判据拿到的仍是 cleanup 的上一 tab 归属（≠ 当前激活 tab）→ 判为「瞬时空态」→ 不归位；叠加切换器随数据消失 + 树容器 hidden → 左栏滞留在**空目录视图**且无任何回树视图的出口（死胡同）。补 `ontoc?.([], current.id)` 后归属 = 当前激活 tab → 校正 effect 归位 `'tree'`（详见 §3.3 第 3 条）。
    - **哪条失败路径走这个 catch**（口径订正，2026-11-22 实查）：**读失败**（`store.read` 失败 → dispatch 抛 `DispatchReadError` 读失败身份 → 向上 reject → ViewerPane catch）与「目录 tab / 宿主未挂」之外的其它 effect 内异常。**渲染器失败**（损坏 docx / 解码失败 / 不支持类型）**不走**这个 catch：dispatcher 内部 catch 就地内构错误卡并以「错误卡实例」正常 resolve（`rendererId: errorRenderer.id` 返回面）→ 走 ViewerPane 的**成功**路径 → 目录空态已在成功路径带归属上报（`:1054`）→ 该分支本就无归属缺口。缺口只在 catch 面。
  - `!host` 是**瞬时态**（宿主未挂/已卸），不上报——加载途中的空态不得当落定态。
- **断言翻转面**：TOC-09 的四条期望中，①②③（条目换源 / 树 hidden 保留 / 条目文本）在修复前后都成立；**④「目录钮 `aria-pressed="true"`」与「树仍 hidden」是修复前恒红、修复后恒绿**的期望断言——即本轮的「期望」锚。修复前的实测：`切到 B 源后 .vv-side .toc li` 计数为 **0**（目录视图已被踢回树视图，左栏渲染的是树而非目录），修复后为 **2**。
- **未弱化语义**：本轮**没有**把任何既有断言改弱——TOC-01~07 与 mTOC-01~03 一字未动，仍全绿；新断言是「期望」方向（目录视图跨文件切换保持），不是把现状锚换个写法。

**TOC-11 暴露的产品缺陷（2026-11-22）与修法**：

- **缺陷**：用户在左栏选了「目录」视图，随后切到一个**渲染失败**（读失败 → 错误卡）的 tab——左栏**滞留在空目录视图且回不去树视图**（死胡同）：目录数据清空 → 切换器随数据消失（`AppShell.svelte:1553` 显隐门）→ 无从切回；树容器 `hidden`（`:1584`，`leftViewEff !== 'tree'`）→ 树也不可见；`leftView` 只由切换器点击与校正 effect 改写 → 无任何出口。
- **根因**：catch 路径不上报目录空态 → 空态归属停在 cleanup 报的**上一 tab** → 校正 effect 的归属判据（`tocTabId !== activeTabId`）判为「切文件途中的瞬时空态」→ **不归位** `'tree'`。失败渲染本应是「落定空态」（当前 tab 确实无目录数据）。
- **修法**：catch 路径补 `ontoc?.([], current.id)`（`ViewerPane.svelte:1148`，与同 catch 内 `onoutline?.([])` 对称）→ 归属 = 当前激活 tab → 校正 effect 归位 `'tree'`（树回显，目录视图卸载）。
- **断言翻转面**：TOC-11 的②③（树可见 / `.toc` count 0）**修复前恒红、修复后恒绿**——实测（同一断言、同一装置）：修复前 `.vv-side .vv-tree` 为 hidden（断言红），修复后可见、`.vv-side .toc` count 0。①（错误卡可见）是前置基线，确保失败面确在。
- **未弱化语义**：TOC-01~10 与 mTOC-01~03 一字未动；TOC-11 是**新增**的「期望」方向断言（失败渲染须归位树视图），不是把现状锚换个写法。

### 3.2 其他判据要点

- **「hidden 保留实例」与「卸载」不可混判**：目录视图下 FileTree 是 `<div hidden>` 保留实例（`AppShell.svelte:1584`），树侧条目**在 DOM 层面天然存在**——判据必须用 `toBeHidden()` + `toHaveCount(1)`，**不能**用 count 0 判树卸载；反之目录侧在树态时 `.vv-side .toc` 确为 count 0（TOC-01 已用）。
- **「切文件」走标签栏而非树行**：目录视图下树是 hidden（不可点），切文件面走标签栏切 tab（`.vv-tab` / `.vv-tab.active`）。两个 md 先都打开（两个 tab 在场），再切 tab——避免「切文件」这一前置动作本身依赖被测视图。
- **条目数与条目文本双判据**：TOC-08/09 同时断言 `li` 计数与条目文本。计数单独用会在「两源条目数相同」时失去分辨力（本域特意取 3 与 2 两个不同数，且文本判据独立于计数）。
- **TOC-10 的前置形态**：切回树之前先确认仍在目录视图（切文件后条目数 = B 的 2 条），否则「点树钮」可能点在一个已经不在目录视图的面板上（恒真风险）。
- **「渲染失败」要造在 catch 面**：TOC-11 的失败载体是**读失败**（注入 File 覆写 `arrayBuffer`/`slice` → `store.read` 必失败 → dispatch 抛 `DispatchReadError` → ViewerPane 的 render catch）。**渲染器失败**（损坏 svg / 解码失败）由 dispatcher 内部 catch 就地内构错误卡并以「错误卡实例」正常 resolve → 走成功路径 → 无归属缺口，用它做载体会得到恒绿断言（假绿面）。

### 3.3 已知边界（本域不覆盖，非缺陷结论）

1. **代码大纲通道的空态归属不钉**：md 目录（`getToc`）是**渲染完成即落定**的报告，空态归属可判；代码大纲（`getOutline`）是**异步到货**（tree-sitter 全量 parse 后填充，轮询 250ms），实例 API 无「已定空」信号可辨（`ViewerPane.svelte` 的 outline 轮询注释自陈：空 `[]` 不上行）。因此**代码文件**切文件时左栏目录视图仍可能被空态校正带走——本轮只修 md 目录通道（TOC-08/09/10 的载体即 md），代码通道的同类语义待大纲通道有落定信号后再收（未登记为缺陷结论，登记为已知边界）。
2. **移动视口不跑本域三条新场景**：TOC-08/09/10 限定 chromium（桌面）——移动端左栏收抽屉，目录视图的抽屉形态面由 mTOC-01 覆盖，切文件通道与桌面同源。
3. **渲染失败（错误卡）分支的空态归属——已销号（2026-11-22）**：本条曾作为未覆盖分支登记（修复前 `ViewerPane` 的 render catch 路径**不上报目录空态**：只清大纲 `onoutline?.([])`，目录未清）——后果是左栏**死胡同**：切到渲染失败的 tab 时，归属判据拿到的仍是 cleanup 的**上一 tab** 归属（≠ 当前激活 tab）→ 判为「切文件途中的瞬时空态」→ 不归位 `'tree'`；叠加切换器显隐门（`AppShell.svelte:1553`，目录数据非空才渲染）与树容器 hidden（`:1584`）→ 左栏滞留在**空目录视图**且无任何回树视图的出口。**修法**：`ViewerPane` catch 路径补 `ontoc?.([], current.id)`（`:1148`，与同 catch 内 `onoutline?.([])` 对称）——失败渲染同样是「落定空态」，归属当前 tab → `tocTabId === activeTabId` → 校正 effect 归位 `'tree'`。该分支**已销号**（不再列为已知边界）：**TOC-11** 覆盖（读失败面，断言见 §2/§3.1）。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-shell-toc.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名；本域专属文件） |
| project | chromium（桌面 1280）+ mobile（375×667）；**TOC-01~11 限 chromium**（`testInfo.skip(project !== 'chromium')`），mTOC-01~03 限 mobile |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；playwright config 的 `webServer` 自动拉起 `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`） |
| 外网依赖 | **零**（本地源经 `__vvOpenDirImpl` 注入） |
| 桌面跳过 | TOC-01~11 在 mobile project 下 skip；mTOC-01~03 在 chromium project 下 skip |
| 用例时限 | TOC-06 单独 `test.setTimeout(60_000)`（60 文件树 + 长目录双溢出面）；TOC-11 单独 `test.setTimeout(90_000)`（双 tab 往返 + 失败重渲染），其余用例走默认时限 |

### 4.2 夹具与数据

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| `DEMO_MD` | 1 个 h1 + 3 个 h2（md TOC 载体，目录 4 项） | TOC-01/04/05/05-2/07、mTOC-01~03 |
| `LONG_TOC_MD` | 40 个 h2（目录 40 项，`.toc` 内滚溢出） | TOC-06 |
| `PY_OUTLINE` | class + 同级 def + 顶层 def + 引用调用（引用过滤后 5 条定义） | TOC-02 |
| `TOC_SRC_A_MD` / `TOC_SRC_B_MD` | 两个 md 源，**h2 数不同**（A = 3、B = 2），文件名 `toc-a.md` / `toc-b.md` | TOC-08/09/10、TOC-11（复用 A） |
| `bad.bin`（TOC-11 专用） | 注入的 File 覆写 `arrayBuffer`/`slice` → `store.read` 必失败（读失败 → ViewerPane render catch → 错误卡） | TOC-11 |
| 60 文件树 | `f00.txt`~`f59.txt`（左滚动体真溢出） | TOC-06 |

### 4.3 边界与注意事项

1. **零计数断言必须先立正向基线**：TOC-10 的「`.toc` count 0」在「切文件后仍在目录视图且条目数 = 2」之后才做，否则「目录视图早已被踢回树视图」会让该断言恒真。
2. **树 hidden 判据用 `toBeHidden()` + `toHaveCount(1)` 组合**：单用 `toBeHidden()` 分不清「元素不在场」与「在场但隐藏」（前者 `toBeHidden()` 也成立——假绿面）。
3. **切换器文案随 locale 变**：`.vv-left-switch-btn` 的文本走 `t('shell.left.tree')` / `t('shell.left.toc')`，本域用中文 `hasText: '树'` / `hasText: '目录'` 定位（默认 locale zh-CN；e2e 域的既有口径）。
4. **本域不读仓库树文件**（无 fixture 字节需求）→ 无需在 `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 登记。
5. **本域零产品改动面（2026-11-21 修复前）**：TOC-08/09/10 的修复只动 `AppShell.svelte`（校正 effect 的归属判据）与 `ViewerPane.svelte`（`ontoc` 上行带归属 tab id），不新增 UI 元素、不改类名（`.vv-*` e2e 锚不动，semantic-components.md §6 红线 1），无需语义清单新登记条目。
6. **TOC-11 的产品改动面**：`ViewerPane.svelte` 的 render catch 路径补一行 `ontoc?.([], current.id)`（`:1148`）——不改 UI 元素、不改类名；连带 `docs/design/semantic-components.md` 的状态条锚点行号随代码位移同步（`:1299` → `:1307`，语义组件清单的 file:line 锚点守卫强制同步，单源防漂移）。
