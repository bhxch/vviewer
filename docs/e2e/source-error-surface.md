# 源级错误常驻留痕域（树源行错误徽标 + 行内详情块 + 挂载行状态列常驻）— e2e 场景（TSE-01~09 + TSE-12 + TSE-15 + MMX-20）

## 1. 目的与来源

红线 I「绝不静默截断」此前**只有状态栏 4s 一次性提示**承载（`serverConnect.svelte.ts` 的
`showStatusNotice(text, duration = 4000)`）：提示一过就静默——用户切走页面、或提示自动消失后，
**再没有任何痕迹**表明这个来源的清单是半份的（spec §7.1 问题陈述）。本域钉 P2「常驻错误面」
（用户裁决 8「做常驻错误面」）的两个承载位：

- **树源行错误徽标 + 行内详情块**（`FileTree.svelte`）：来源级清单加载失败 → 源行留徽标，
  点开得行内详情块（原始错误文案 + 可复制详情）。留痕载体是 `apps/web/src/lib/sourceErrors.svelte.ts`
  状态域（M31 复合键改造：按 `${storeId}\u0000${path}` 复合键记键，源级 path 空串——节点级
  载体 Task 18 接线；`$state` 属性级写 + `delete` 清键）。
- **挂载行状态列**（`MountsManager.svelte`）：直连挂载最近一次「测试」探测失败的**持久化**留痕
  （记录面 `DirectMountRecord.lastProbe`）。面板关闭再打开仍在——这是「持久化 vs 组件内存」的分野。

- 来源 spec/plan：spec
  `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §7（P2 常驻错误面：
  §7.2 现状约束 / §7.3 设计 / §7.4 断言）+ plan
  `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 14（编号前缀 `TSE-`；
  场景数 5；**TSE-04 的恢复触发器钉死为标签栏菜单「刷新当前文件」**）。
- 现状脚本：`apps/web/e2e/b-source-error-surface.spec.ts`（本域专属文件；spec 之间不得互相 import，
  mock 副本内联在本文件内）。
- **编号段**：`TSE-`（Tree Source Error）。rg 核对：`TSE-` 全仓空闲；`SRC-` 已被占用 10 处
  （`sidebar-shell-actions.md` 域），故不另起 `SRC-` 续段。本域自成体系，不与既有编号段混用。
- 与既有覆盖的分工（不重复）：
  - `b-mounts-direct-stores.spec.ts` MMX-01（S3 清单恒 500）：钉「状态栏失败文案 + 该源下无行 +
    手动刷新重试后恢复」——**一次性提示面**，且恢复通道只验「重发请求」；
  - 本域钉**常驻面**：徽标在场、详情块可展开可复制、恢复后徽标消失、挂载行状态列常驻。
    两域互补：状态栏提示是「刚刚发生」，常驻留痕是「错误仍在」（**两面互补，不互相替代**）。
  - `b-mounts-manager.spec.ts` MM-01~10：直连主链（测试连接回显等），钉的是**会话内回显**；
    本域 TSE-05 钉的是**落盘后的常驻**（面板重开仍在）。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| 留痕状态域 | `apps/web/src/lib/sourceErrors.svelte.ts:95`（`sourceErrors = $state<Record<string, SourceError>>({})`；M31 起键 = `${storeId}\u0000${path}` 复合键）、`:102-104`（`setSourceError`：属性级写）、`:110-112`（`clearSourceError`：`delete` 清键——徽标以「键是否存在」为判据，留空壳会让徽标常驻）、`:128-135`（`sourceErrorOf` / `nodeErrorOf` 读判据）、`:143-147`（`clearSourceErrorsNotIn`：源移除按 storeId 前缀清源级+节点级）、`:151-196`（**C5 重试跟随信号** `retryFollow` 域：`:175` `markRetryFollow` 置位 / `:181` `consumeRetryFollow` 一次性消费 / `:186` `discardRetryFollow` 成功弃位 / `:192` `clearRetryFollowNotIn` 源移除剪除——信号活在模块域过 `{#key}` 整树重建，TSE-08） |
| 源加载 effect（留痕的写与清） | `apps/web/src/lib/FileTree.svelte:59-124`：`:84-87` 成功 → `clearSourceError(store.id)` + `discardRetryFollow`；`:102-114` 失败 → `showStatusNotice(t('tree.src.loadFailed', …))` + `setSourceError(store.id, label, message)` + **C5 重试跟随**（`:110-113` `consumeRetryFollow` 命中 → 局部 `detailOpen` 跟随写新留痕 at——isDetailOpen 判据零改动）；`:66-72` 源被移除 → `untrack` 内 `clearSourceErrorsNotIn` + `clearRetryFollowNotIn` 清不在场留痕/信号；`:121-123` cleanup 置 `cancelled`（竞态提前返回**不得**写留痕） |
| 源行错误徽标 | `FileTree.svelte:234-241`：`<button class="vv-tree-src-badge">` + 内层 `<span aria-hidden="true">!</span>`（**字形通道**，状态不靠颜色单独区分，a11y 基线 A7）+ `aria-label={t('tree.src.badgeFailedAria', { label })}`（**可读名称通道**，A6）+ `aria-expanded` / `aria-controls` |
| 行内详情块 | `FileTree.svelte:250-273`：`.vv-error-card--inline` 作**源行的子元素**（不打断 `.vv-tree-src + .vv-tree-group` 邻接）、`aria-live="polite"`（`:255`）、无 role（不引入 `aria-required-children` 风险）；`:126-132` 展开态记**留痕时刻**（布尔态会留陈旧 true）；`:140-144` `detailId(storeId)`；`:146-152` 详情文案复用 i18n 键 `tree.src.loadFailed` |
| 重试钮（L3 + C5） | `FileTree.svelte:184-199`（`retrySource`：`:197` `markRetryFollow` 置跟随信号 + `:198` `tabStore.refreshPaths(storeId, [])`）；`:257-271` actions 段重试置首 |
| 复制详情 | `FileTree.svelte:154-175`（文案走 `t()`：复制/已复制/复制失败；1.5s 复原，连点重置计时）+ `apps/web/src/lib/clipboard.ts:13-22`（`copyText`：`navigator.clipboard?.writeText` 可选链；API 不存在或 reject → 返回 `false`，**不做 execCommand 兜底**） |
| 徽标样式 | `FileTree.svelte:288-293`（`.vv-tree-src` 加 `flex-wrap: wrap`——否则详情块被压在同一行内，「行内展开」不成立，spec M18）、`:308-334`（徽标：danger 边框/文字 + 字形；钮盒 24px 触控档 WCAG 2.2 AA 2.5.8，视觉环 16px 由 `::before` 承担）、`:339-350`（`.vv-error-card--inline`：`flex: 0 0 100%` + `box-sizing: border-box` + `align-self: flex-start`） |
| 节点行错误徽标（节点级常驻面，L8） | `TreeNodeRow.svelte:177-184`（`<button class="vv-tree-node-badge">` + 内层 `<span aria-hidden="true">!</span>` 字形通道 + `aria-label={t('tree.node.badgeFailedAria', { name: node.name })}` 可读名称通道 + `aria-expanded` / `aria-controls`）、`:190-197`（行内详情块 `.vv-error-card--inline` 作 **li 的子元素**、`aria-live="polite"`；actions 段仅「复制详情」——节点级不设重试钮；展开守卫 `:185-199`）、`:228-245`（`.vv-tree-node-badge` 样式：**固定 `width: 24px; height: 24px`**（`:234-235`）触控档 WCAG 2.2 AA 2.5.8——**非 min-* 写法**，故 `min-width`/`min-height` 计算值恒 `auto`；视觉环 16px 由 `::before`（`:246-253`，`inset: 4px`）承担）、`:260-275`（节点级 `.vv-error-card--inline` 副本） |
| 节点级留痕键（path 分段隔离，615e150） | `apps/web/src/lib/sourceErrors.svelte.ts:114-135`：`setNodeError(storeId, path, label, message)` 写 `errorKey(storeId, path)`（`:64-66`：`${storeId}\u0000${path}`——**path 段是隔离维度**）、`clearNodeError(storeId, path)` 按 path 精确删键（`:123-125`——**不得按 store 连坐清**）、`nodeErrorOf(storeId, path)` 按 path 精确读（`:133-135`）；键形态说明见文件头 `:13-17`（源级 path 恒空串、节点级 path 恒非空 → 两域永不碰撞）；`TreeNodeRow.svelte:41-43`（`nodeError = $derived(nodeErrorOf(store.id, node.path))`——**按 path 取留痕**，非按 store）、`:78`（展开成功 → `clearNodeError(store.id, node.path)`）、`:91`（展开失败 → `setNodeError(store.id, node.path, node.name, message)`）。**TSE-09 的判别面**：同源两个子目录各自失败时两枚留痕必须按 path 分键并存（TSE-09） |
| 挂载行状态列 | `apps/web/src/lib/MountsManager.svelte:728-750`：`.vv-mm-state[data-state={row.state.code}]`；error 态渲染 `.vv-mm-state-badge`（「测试失败」+ `aria-label` 含挂载名，展开触发钮 + `aria-expanded`/`aria-controls`）；`:771-787` 挂载行内详情块（同一 `.vv-error-card--inline`，落在 `.vv-mm-item` 内；id = `vv-mm-probe-detail-<recordId>`；文案 `mounts.probe.failedDetail`）；`:399-403` 展开判据记**留痕时刻** at（挂载级新留痕不自动重开——与树源级 C5 刻意分歧）；`:407-409` `probeDetailId`；`:435-447` 复制反馈链（`copyText` → 文案改「已复制」/「复制失败」→ 1.5s 后复原） |
| 探测与落盘 | `MountsManager.svelte:378-384`（`testRow` → `probeRecord`）、`:364-376`（`persistRowProbe` → `saveDirectMountProbe` → `reloadRecords`）；`apps/web/src/lib/mountsSync.ts:197`（`lastProbe?: { ok, message, at }`）、`:392-399`（`saveDirectMountProbe`：**先读后写**合并 `lastProbe` 再 put，不覆盖并发编辑） |
| 状态派生与复位 | `apps/web/src/lib/mountsManager.ts:514-518`：`lastProbe?.ok === false` → `{ code: 'error', message }`，否则 `{ code: 'direct' }`（**一次成功探测即复位**）；旧记录无 `lastProbe` = 从未探测（不默认当成功） |
| 恢复通道（treeKey 重建） | `apps/web/src/lib/AppShell.svelte:907-909`（`treeKey = 源数 | 各源 storeRevisions | 排除规则`）、`:1586`（`{#key treeKey}` 整树重建）；`apps/web/src/lib/tabsModel.svelte.ts:435`（`refreshPaths`：`storeRevisions[storeId]++`）；`apps/web/src/lib/TabBarMenu.svelte:221-224`（`manualRefresh` → `tabStore.refreshPaths`）、`:340-352`（菜单条目「刷新当前文件」） |
| 文案目录 | `apps/web/src/lib/i18n/catalogs/zh-CN/tree.ts`（`tree.src.loadFailed` = `来源 {label} 加载失败：{message}`；`tree.src.badgeFailedAria` / `detailCopy` / `detailCopied` / `detailCopyFailed`）、`catalogs/zh-CN/mounts.ts`（`mounts.state.probeFailed` = `测试失败`、`mounts.state.probeFailedAria`、`mounts.probe.failedDetail` / `detailCopy` / `detailCopied` / `detailCopyFailed`） |

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；断言面 = 文件树源行 DOM + 挂载行状态列 DOM +
状态栏历史录制器 + 剪贴板 hook；**零外网**（直连源走 `page.route` mock）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| TSE-01 | mock `http://127.0.0.1:9161` 的 S3 `ListObjectsV2` → **恒 500**（体 `boom`）；建直连 S3 挂载「失败桶」（path-style 缺省） | 「打开」把该挂载开进文件树（清单请求 500） | ① 树源行内**恰一个** `.vv-tree-src-badge`；② 徽标可见文本为字形 `!`（字形通道，非纯色）；③ 徽标 `aria-label` 含源名「失败桶」（可读名称通道）；④ 徽标 `aria-expanded="false"`（默认收起）；⑤ **状态栏一次性提示仍在**（历史含 `S3请求失败: HTTP 500` 与源名）；⑥ 源行在场、该源下**零子行**（失败隔离：空列表而非非空目录假象）；⑦ **触控目标 ≥24×24**（WCAG 2.2 AA 2.5.8 底线，设计系统 §6.4「指针环境 ≥24px」——钮盒 16×16 → 24×24 升档的可验证锚；渲染盒 `boundingBox` + 声明值 `toHaveCSS` 双读） |
| TSE-02 | 同 TSE-01 装置 | 点源行徽标 | ① `.vv-error-card--inline` 可见；② 徽标 `aria-expanded="true"`；③ 详情块含**原始错误 message**（`HTTP 500` + `boom`）与源名；④ 详情块是**源行的子元素**（`parentElement.classList` 含 `vv-tree-src`——不打断 `.vv-tree-src + .vv-tree-group` 邻接）；⑤ 徽标 `aria-controls` == 详情块 `id` |
| TSE-03 | 同 TSE-01 装置（hook `navigator.clipboard.writeText` 记录落点） | 点徽标展开详情 → 点「复制详情」→ 等 1.5s+ → 把 `navigator.clipboard` 遮蔽为不可用 → 再点一次 | ① 复制钮文案 `复制详情` → `已复制`；② 复制内容 = 详情文案（含 `HTTP 500` 与源名）；③ 1.5s 后文案复原为 `复制详情`（反馈态不留常驻）；④ clipboard 不可用时文案变 `复制失败`（**不留假成功**） |
| TSE-04 | 同 TSE-01 装置；随后把 mock 切 **200**（`S3_LIST_XML`） | 标签栏菜单 → 「刷新当前文件」 | ① 树重列成功（`a.txt` 行可见 + 清单请求计数 +1——**真重发，不是缓存假象**）；② 源行仍**恰一个**；③ 该源行内**零徽标**（留痕已清——源行在场 → 零计数不是「源行不在场」的恒空假象）；④ 全树 `.vv-tree-src-badge` 计数 0 |
| TSE-05 | mock 清单恒 500；建直连挂载「失败桶」（**不**开进树） | 挂载行点「测试」→ 关面板（Esc）→ 重开面板（菜单「目录管理」） | ① 状态列 `data-state="error"`，徽标钮文案 `测试失败`；② 关面板再开后，状态列**仍是** `error` 态（**常驻判据**：持久化 vs 组件内存的分野）；③ 会话内回显面 `.vv-mm-probe` 已随面板关闭消失（零计数）——状态列仍在即证明常驻来自记录面落盘（`lastProbe`），不是组件内存；④ **状态徽标触控目标 ≥24px**（WCAG 2.2 AA 2.5.8 底线，设计系统 §6.4——`min-height: 24px` 升档的可验证锚；渲染盒 `boundingBox` 读高/宽） |
| TSE-06（**L3 补入**，commit c1b2926） | mock 清单恒 500；建直连挂载并开进树；源行徽标展开详情块 | mock 切 200 → 点详情块「**重试**」钮 | ① 源真重列成功（`a.txt` 行可见 + 清单请求计数 +1——正向基线先立，防「树还没重建」的空白态恒真假象）；② 源行恰一个 + 该源行零徽标（留痕已清）；③ 全树 `.vv-tree-src-badge` 计数 0 + `.vv-error-card--inline` 计数 0（详情块随 `{#key}` 整树重建关闭）。**通道**：`retrySource → tabStore.refreshPaths(storeId, []) → storeRevisions 自增 → treeKey 变 → 整树重建 → 源加载 effect 重跑 → 成功 clearSourceError`——不扩 TreeStore 接口 |
| TSE-07（**L8 补入**，commit 615e150+0215f0c，id 订正 b894dcb） | prefix 分流 mock（根 prefix=`''` 恒 200；`sub/` 随开关切 500/200——MMX-06 先例形态，本文件内自备）；建挂载开进树 | 展开子目录 `sub`（500）→ 点节点行徽标 → mock 转 200 → 重新展开 | ① 失败面只在子目录：源级徽标零计数（**node 留痕不上溢源级**——`nodeErrorOf` 与 `sourceErrorOf` 键域分野）；② 节点行徽标在场：字形 `!` + aria-label 含节点名 + `aria-expanded=false` 收起态（源级三通道同构）；③ `sub` 行 treeitem `aria-expanded=false`（BUG-24 展开回滚语义保留）；④ 失败后子树不渲染（`inner.txt` 不在场）；⑤ 状态栏一次性提示仍在（「目录 sub 加载失败」+ 「S3请求失败: HTTP 500」——「刚刚发生」面双写不互替）；⑥ 点徽标 → 行内详情块展开（含 HTTP 500 / boom / sub），详情块是**节点行 li 的子元素**（源级同构）；⑦ 徽标 `aria-controls` = 详情块 id；id 形态钉死：`vv-tree-node-detail-` 前缀 + 裸 `:` 恰 1 个（分隔符）+ 以 `:sub` 结尾（encodeURIComponent 产物段内无裸 `:`——`'-'` 分隔的 store/path 可碰撞形态由此钉死）；⑧ **零重试钮**（裁决钉明：重试 = 折叠后重新展开——children 保持 null，toggle 再入加载分支天然重触发；防未来误加重试钮绕过天然通道），actions 恰一个（复制详情）；⑨ mock 转 200 重新展开 → 子树可列 + 请求真重发 + 节点徽标与详情块归零（清除契约） |
| TSE-08（**C5 补入**，2026-11-29 候选 5） | mock 清单恒 500（`boom`）；建直连挂载并开进树；源行徽标展开详情块 | mock 切 502（`retry-boom`）→ 点详情块「**重试**」→ 失败；随后显式关闭详情（徽标 toggle）→ 徽标重开 → mock 切 503（`third-boom`）→ 再点重试 → 再失败 | ① 重试请求真重发（清单请求计数 +1——refreshPaths 通道，不是缓存假象）；② **详情自动重开**（`.vv-error-card--inline` 可见 + 徽标 `aria-expanded="true"`）且内容为**新留痕 message**（含 `HTTP 502` / `retry-boom` ≠ 首轮 `HTTP 500` / `boom`——「自动重开」非恒真）；③ 显式关闭后（详情计数 0）再重试失败**仍自动重开**（跟随最新失败：含 `HTTP 503` / `third-boom`）。**通道**：`retrySource → markRetryFollow（模块域信号，过整树重建存活）→ refreshPaths → treeKey 变 → 整树重建 → 新实例源加载 effect 失败分支 consumeRetryFollow 命中 → 局部 detailOpen 跟随写新留痕 at`——isDetailOpen「记留痕时刻」判据零改动；节点级不涉（无重试动作面，范围裁决 TreeNodeRow 不动） |
| TSE-12（**2026-12-13 补测批**） | prefix 分流 mock（同 TSE-07 形态，本文件内自备）：根（`prefix=''`）恒 200 → 根条目可列；`sub/`（`prefix='sub/'`）恒 500 → 展开子目录触发节点级失败留痕 | 展开子目录 `sub`（500）→ 节点级徽标在场 | ① **正向基线先立**：根清单成功、`a.txt`/`sub` 行可列、源级徽标零计数（失败面只在子目录；防「树还没列出来」的空白态恒真假象）；② 节点徽标在场：`sub` 行内恰一枚（`-1` 哨兵防「行不在场」零计数恒真）+ 全树 `.vv-tree-node-badge` 恰一枚（被量对象唯一，不与源级徽标混淆）；③ 徽标可见且归属 `sub` 行 li（`closest('li')` 内含 `.vv-tree-name` = `sub`——防误量到别的元素）；④ **渲染盒 `boundingBox` 宽/高各 ≥24px**（声明对但被外层样式压扁同样要红）；⑤ **声明值 `toHaveCSS('width','24px')` + `toHaveCSS('height','24px')`**（**按源码实际写法**：`TreeNodeRow.svelte:228-245` 用的是固定 `width/height: 24px`，**非 `min-*` 写法** → `min-width`/`min-height` 计算值恒 `auto`，断言 `'24px'` 必假红；固定宽高 ≥24px 不弱于 min-* 下限） |
| TSE-09（**2026-12-13 补测批**，615e150 复合键 path 段隔离的判别面） | 双子目录 prefix 分流 mock（TSE-07 prefix 分流形态的扩展，本文件内自备）：根（`prefix=''`）恒 200 → 根清单含 `subA/` 与 `subB/` **两个**目录前缀；`subA/` 与 `subB/` 各自恒 500 且**失败体各不相同**（`boom-subA` / `boom-subB`）；建挂载开进树 | 展开 `subA`（500）→ 展开 `subB`（500）→ 点两枚徽标看详情 → 把 `subA/` 切回 200 → 重新展开 `subA` | ① **正向基线先立**：根清单成功、`a.txt`/`subA`/`subB` 三行可列、源级徽标零计数 + 全树节点徽标零计数（失败面还没发生时）；② **两枚节点徽标同时在场**（全树 `.vv-tree-node-badge` 恰 2 枚——单键覆盖实现下这里只会有 1 枚）；③ 两枚徽标**各自落在自己的节点行**内（`closest('li')` 行的 `.vv-tree-name` 分别为 `subA`/`subB`，不混行），且各自 `aria-controls` 详情 id 末段为 `:subA` / `:subB` 且**互不相同**（复合键 path 段的 DOM 投影；同键实现下两枚会指向同一个 id）；④ **两条留痕内容互不相同**：subA 详情含 `boom-subA` 不含 `boom-subB`、subB 详情含 `boom-subB` 不含 `boom-subA`（失败体不同 → 单键覆盖下两枚徽标会显示同一条 message，本断言翻红）；⑤ 双写之「刚刚发生」面：状态栏历史里两次失败各自的失败体都在（`boom-subA` / `boom-subB`）；⑥ **恢复段**：只把 `subA/` 切 200 → 重新展开 `subA` → 子树真可列（`innerA.txt` 行可见）+ 该 prefix 请求真重发（计数 +1）→ subA 行徽标归零（留痕已清）而 **subB 行仍恰一枚**（一个节点的恢复不影响另一个节点的留痕）+ 全树恰 1 枚且那枚仍归属 `subB` 行（归属不漂移）；⑦ 负断言：树源行徽标计数 0（node 留痕不上溢源级——源级 path='' 与节点级 path 分域） |
| TSE-15（**2026-12-13 补测批**） | mock 的 list 响应按请求序号切形态：第 1 次（探测）恒 500 → 探测失败，其后 200；建直连 S3 挂载（面板在位，不开进树） | ① 点挂载行「**测试**」→ 探测失败（状态列落 error 态 + 「测试失败」徽标）；② **再点一次「测试」**（mock 已切成功形态） | ① **正向基线先立**：首次探测失败后状态列 `data-state="error"` 且 `.vv-mm-state-badge` 文本为「测试失败」（防空断言）；② 第二次探测成功后状态列 `data-state="direct"`（复位——`mountsManager.ts:515-518` 的 `lastProbe?.ok === false → error，否则 direct`）；③ `.vv-mm-state-badge` 计数归 0（error 态专属徽标不再渲染）；④ 面板内 `.vv-mm-state[data-state="error"]` 计数 0（不留陈旧 error 态行） |
| MMX-20（**2026-12-14 补测批**，挂载级详情块面） | mock 清单恒 500（体 `boom`）；建直连 S3 挂载「失败桶」（**不**开进树，面板在位）；剪贴板 hook 记落点 | ① 点挂载行「**测试**」→ 探测失败（状态列落 error 态 + 「测试失败」徽标）；② **点状态徽标** → 行内详情块展开；③ 点详情块「**复制详情**」→ 等 1.5s+ | ① **正向基线先立**：状态列 `data-state="error"` + `.vv-mm-state-badge` 文本「测试失败」，且徽标三通道在位（`aria-label` 含挂载名 + `aria-expanded="false"` 默认收起——防空断言）；② 点徽标 → `.vv-error-card--inline` 可见 + 徽标 `aria-expanded="true"`；③ **详情块是挂载行 `.vv-mm-item` 的后代**（`closest('.vv-mm-item')` 内含 `.vv-mm-state-badge`——与徽标同宿主行，行内展开不浮层化）；④ 详情块 id 形态钉死 `vv-mm-probe-detail-<recordId>` 前缀（与树源级 `vv-tree-src-detail-` / 节点级 `vv-tree-node-detail-` 三段互不撞）+ 徽标 `aria-controls` == 详情块 `id`；⑤ **详情块文本含句式与失败 message 原文**：「最近一次测试失败」+ 挂载名「失败桶」+ `HTTP 500` + 失败体 `boom`（`mounts.probe.failedDetail` =「挂载「{label}」最近一次测试失败：{message}」，`{message}` = `errors.s3.http-failed` 求值串「S3请求失败: HTTP 500 boom」）；⑥ **复制反馈链**：详情块内恰一个动作钮（无「重试」——挂载级重试通道是行内「测试」钮）→「复制详情」→「**已复制**」→ **1.5s 后复原为「复制详情」**（用 `toHaveText(..., { timeout })` 重试表达，不写死 sleep）；⑦ 复制落点 = 挂载级详情文案（含句式 + 挂载名 + `boom`——**与树源级文案不同源**）；⑧ **负断言**：详情块不含目录键形态 `mounts.probe.` / 有码错误码本体 `s3.http-failed` / 未填槽位 `{message}` `{label}` |

### 2.1 恒真性自查（每条断言对应的「产品改动会打红」）

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| TSE-01 徽标计数 1 + 字形 `!` + `aria-label` 含源名 + `aria-expanded=false` | 删掉 `FileTree.svelte` 的徽标分支；徽标改成纯色/纯图标无字形（字形断言红）；`aria-label` 去掉源名或删掉（可读名称断言红）；徽标默认展开（`aria-expanded` 断言红） |
| TSE-01 状态栏提示仍在 | 把 `FileTree.svelte` 的 `showStatusNotice` 调用删掉（**常驻面不得吞掉一次性提示**——两面互补）；或改掉 S3 失败文案形态（`S3请求失败: HTTP 500` 片段红） |
| TSE-01 源行在 + 零子行 | 失败源不再登记进 `roots`（源行计数红）；失败源塞入占位/缓存条目（子行计数红） |
| TSE-01 徽标触控目标 ≥24×24（`boundingBox` + `toHaveCSS` 24px） | 徽标钮盒回退到 16×16（WCAG 2.2 AA 2.5.8 底线不达——**本域此前只断言字形/aria，对尺寸完全不敏感，升档产品变更零断言承载**）；或外层样式把 24px 钮盒压扁（渲染盒断言红）；或声明值与渲染值脱钩（双读互证） |
| TSE-02 详情块可见 + `aria-expanded=true` + 含原始 message | 详情块改为浮层/移到源行外（可见性或父子断言红）；详情只放摘要不落原始 message（文案断言红）；徽标点击不再联动展开（`aria-expanded` 红） |
| TSE-02 详情块是源行子元素 + `aria-controls` 指向 | 详情块改作 `.vv-tree-src` 的**兄弟**（`parentElement` 断言红——会打断 `.vv-tree-src + .vv-tree-group` 邻接，既有锚 `t-workspace.spec.ts:294/304` 会红）；`aria-controls` 与详情块 id 脱钩 |
| TSE-03 `已复制` → 复原 → `复制失败` | `copyText` 改为恒返回 true（失败分支红）；`copyText` 改为恒 false（成功分支红）；反馈计时器去掉或时长改 0（复原断言红）；复制内容换成别的文案（内容断言红） |
| TSE-04 重列成功 + 请求计数 +1 | 「刷新当前文件」不再触发源重发（计数红）；清单失败时回落到缓存假象（`a.txt` 仍可见但计数不增 → 计数断言红） |
| TSE-04 徽标消失 | `clearSourceError` 从成功路径移除 / 改成「只在源移除时清」（徽标计数红——**陈旧徽标无人负责清**）；或 `{#key treeKey}` 重建改成不重建（整树不重跑 → 徽标残留红） |
| TSE-05 状态列 error 态常驻 | `lastProbe` 不落盘（重开面板回 `direct` 态 → 红）；`saveDirectMountProbe` 用旧快照 put 覆盖并发编辑（单测面）；成功探测不复位（复位语义丢失——本域以失败态为主判据，复位语义由 `mountsManager.test.ts` 单测承担） |
| TSE-05 `.vv-mm-probe` 零计数（会话面已消失） | 把探测回显也落盘/跨面板复原（该断言红——常驻判据要求「状态列常驻」与「会话回显消失」成对，否则常驻判据失去分野意义） |
| TSE-05 状态徽标触控目标 ≥24px（`boundingBox`） | 状态徽标高度回退到 ~22.4px（**此前只断言徽标文案，对高度完全不敏感——升档产品变更零断言承载**）；或徽标被外层样式压扁 |
| TSE-06 重试钮真重发 + 留痕清（**L3**） | 重试钮改走缓存假象（请求计数不增断言红）；refreshPaths 通道断（树不重建，`a.txt` 不可见红）；成功后 `clearSourceError` 丢失（徽标零计数断言红）；`{#key}` 整树重建改局部重渲（详情块不复位——计数 0 断言红） |
| TSE-08 重试失败详情自动重开显新 message + 显式关闭后再失败仍重开（**C5**） | `retrySource` 丢 `markRetryFollow`（失败后详情保持关闭——`toBeVisible` 断言红，**本用例先红即此形态**）；跟随信号改组件局部态（过不了 `{#key}` 重建——同红）；信号成功分支不弃位（后续无关失败凭空自开——显式关闭轮的「重试失败仍重开」仍绿但首次失败自开，由 TSE-01 `aria-expanded=false` 收起态断言钉住）；自动重开显示旧留痕内容（`HTTP 502`/`retry-boom` 文案断言红）；显式关闭永久抑制后续重试失败的自动重开（503 轮 `toBeVisible` 红） |
| TSE-07 节点级徽标/详情/清除契约（**L8**） | node 留痕上溢源级（源级徽标零计数断言红）；节点徽标字形/aria-label/aria-expanded 三通道任一退化（对应断言红）；详情块不挂节点行 li 下（父子断言红）；id 分隔符回退 `'-'` 可碰撞形态（裸 `:` 计数断言红）；误加重试钮（零重试钮断言红）；重新展开成功不清留痕（徽标归零断言红） |
| TSE-12 节点级徽标触控目标 ≥24×24（`boundingBox` + `toHaveCSS` width/height 24px） | 节点徽标钮盒回退到 16×16（WCAG 2.2 AA 2.5.8 底线不达——**节点级此前只断言字形/aria，对尺寸完全不敏感，升档产品变更零断言承载**）；或外层样式把 24px 钮盒压扁（渲染盒断言红）；或声明值与渲染值脱钩（双读互证）；或徽标改挂到别的行（归属断言红） |
| TSE-15 挂载行一次成功探测即复位（状态列回落 direct 态、徽标消失） | 探测成功却不复位（`lastProbe.ok===true` 后状态派生仍判 error——**此前复位逻辑只由 `mountsManager.test.ts` 单测承担，黑盒零覆盖**）；或复位到别的态值（`data-state` 逐字等值断言红）；或 error 态徽标残留（徽标计数断言红）；或面板内留陈旧 error 行（负断言红） |
| TSE-09 两枚节点徽标并存互不覆盖 + 其一恢复不影响另一（**615e150 复合键 path 段隔离**） | 留痕键回退成「同 store 单一键」（节点留痕按 store 而非 store+path 记）→ 第二次失败覆盖第一次（全树徽标计数断言红：只剩 1 枚）；或键分段丢失致两枚指向同一留痕（详情内容断言红：两边显示同一条 message）；或徽标渲染时按 store 而非 path 取留痕（归属断言红：两枚都挂在同一个节点行）；或 `clearNodeError` 按 store 清（**清一个节点连带清掉另一个**——subB 徽标残留断言红）；或节点留痕上溢源级（源级徽标零计数断言红） |
| MMX-20 挂载行详情块展开 + 句式/message + 复制反馈链 | 详情块改浮层化/移出 `.vv-mm-item`（父子断言红）；详情文案只放摘要不落失败 message 原文（`HTTP 500`/`boom` 断言红）；`mounts.probe.failedDetail` 的 `{message}`/`{label}` 槽未填（未填槽位负断言红）；徽标点击不再联动展开（`aria-expanded` 红）；详情 id 段回退（`vv-mm-probe-detail-` 前缀断言红）；`aria-controls` 与详情块 id 脱钩（相等断言红）；复制钮恒返回 true/恒 false（反馈态断言红）；反馈计时器去掉或时长改 0（复原断言红）；复制落点换成别的文案（复制内容断言红）；错误消息回落裸码（`s3.http-failed` 负断言红）；目录键形态漏上屏（`mounts.probe.` 负断言红） |

## 3. 验收行为

- **TSE-01（常驻面 + 一次性面并存）**：判据是**三通道同时在场**——① 徽标（DOM + 字形 +
  可读名称）；② 状态栏一次性提示（录制器读历史，不赌瞬时可见——提示 4s 即逝）；③ 失败隔离
  （源行在、其下零子行）。**「状态栏提示仍在」是本域的显式断言**：常驻面是**新增**承载，
  不是替换——把一次性提示删掉（改用常驻面取代）会让本域红，这是有意钉住的产品语义。
  徽标计数用**页内 evaluate**（`badgeCountInSource`：先定位源行再数其子元素）：源行不在场时返回
  `-1`（与「源在、零徽标」的 `0` 区分）——避免「源行根本没渲染 → 徽标计数 0」的恒空假象。
- **TSE-02（详情块是源行的子元素）**：这是**结构断言**而非样式断言——详情块若改为源行的兄弟，
  会打断 `.vv-tree-src + .vv-tree-group` 的既有邻接（既有 e2e 锚 `t-workspace.spec.ts:294/304`
  依赖该邻接）。判据取 `parentElement.classList` 含 `vv-tree-src` + 徽标 `aria-controls` 与详情块
  `id` 相等——两者合起来把「徽标 ↔ 详情」的展开关系钉成可机检的不变量。
- **TSE-03（复制反馈不留假成功）**：剪贴板写入经**页内 hook**（实例属性遮蔽原型方法，MD-08 同款）：
  成功路径记录落点并断言内容 = 详情文案（含原始错误 message）；失败路径把 `navigator.clipboard`
  遮蔽为 `undefined` → `copyText` 的可选链短路 → 返回 `false` → 文案 `复制失败`。
  **不依赖浏览器的剪贴板权限授予状态**（headless Chromium 的权限授予行为不稳定 → 用例会假红）。
  「1.5s 后复原」用 `toHaveText('复制详情', { timeout: 10_000 })` 的重试等待表达，不写死 sleep。
- **TSE-04（清除策略的判据）**：**源自身 500→200 不会让加载 effect 重跑**（该 effect 的依赖只有
  `sources` 与 `excludedPatterns`——`FileTree.svelte:47` 取 `sources`、`excluded()` 读
  `excludedPatterns`）→ 恢复通道必须走 `treeKey` 重建：**标签栏菜单「刷新当前文件」**
  （`TabBarMenu.svelte:349` → `manualRefresh` → `tabStore.refreshPaths` → `storeRevisions[storeId]++`
  → `treeKey` 变 → `{#key treeKey}` 重建 FileTree → effect 重跑 → 成功 → `clearSourceError`）。
  断言顺序**先立正向基线后做零计数**：`a.txt` 行可见 + 清单请求计数 +1（证明真重发、且源重列成功）
  → 源行仍恰一个 → 该源行内零徽标。否则「树尚未重建 → 源行不在场 → 徽标零计数」会让否定恒真。
  `{#key treeKey}` 重建的是 **FileTree 组件**，而 `sourceErrors` 是**模块级状态域**——所以
  「重建后徽标仍在（未被清）」正是清除策略缺失的可观测形态。
- **TSE-05（常驻判据 = 持久化 vs 组件内存的分野）**：探测**只由用户点「测试」触发**（无自动探测）
  → 「常驻」判据的前置步骤必须写明「先点一次测试」。判据是**成对**的：关面板再开后
  ① 状态列**仍在** `error` 态（来自记录面 `lastProbe` 落盘）；② 会话内回显面 `.vv-mm-probe`
  **已消失**（组件内存 `rowProbes` 随面板销毁）。只断言①会漏掉「面板内存恰好还在」的伪常驻；
  只断言②则与本域主题无关。落盘链路：`testRow` → `probeRecord` → `persistRowProbe` →
  `saveDirectMountProbe`（**先读后写**合并 `lastProbe`，不覆盖并发编辑）→ `reloadRecords`
  → 重开面板时 `onMount → reloadRecords → listMounts` 从 IndexedDB 读回（记录体自由 JSON，
  `mounts` store 是 out-of-line 键 → **无需 DB 版本迁移**）。
- **TSE-08（重试失败详情自动重开 = 跟随最新失败，C5）**：重试钮**只存在于详情块内** →
  点击重试即详情开着，即「关注最新结果」的证据——失败落地时详情**自动重开**显**新**留痕
  message。兴趣信号活在**模块域**（`sourceErrors.svelte.ts` retryFollow）：重试触发
  refreshPaths → `{#key}` 整树重建，组件局部 `detailOpen` 在新实例重置为空——「重试时详情
  开着」这一事实只有模块态能跨实例携带（留痕域跨重建存活同款先例）。新实例失败分支一次性
  消费信号 → 局部 `detailOpen` 跟随写新留痕 at（isDetailOpen 判据零改动）。三口生命周期：
  retrySource 置位 / effect 成功分支弃位（残留会让后续无关失败凭空自开——菜单「刷新当前文件」
  TSE-04 通道无信号，失败维持关闭，语义不变）/ 源移除随在场清理剪除（直连挂载 id 是目标指纹
  「凭据轮换/改名不换 id」，同挂载重开 id 复活，陈旧信号必须随移除剪掉）。节点级不涉：无重试
  动作面（重试 = 重新展开天然重触发），范围裁决 TreeNodeRow 不动。
- **TSE-12（节点级尺寸护栏 = 源级 TSE-01 的对称面）**：判据是**渲染盒 + 声明值双读**——
  `boundingBox`（渲染盒：声明值对但被外层样式压扁同样要红）与 `toHaveCSS`（声明值）互证，
  缺任一读数都留盲区。**声明值按源码实际写法断言**：`TreeNodeRow.svelte:228-245` 的
  `.vv-tree-node-badge` 用的是**固定 `width: 24px; height: 24px`**（非 `min-*` 写法，与源级
  `.vv-tree-src-badge` 同构）→ 未声明的 `min-width`/`min-height` 计算值恒为 `auto`，断言
  `'24px'` 必假红；固定宽高 ≥24px 不弱于 `min-*` 下限，故按实际声明形态断言。前置**必须先立
  正向基线**（根清单成功、根条目可列、源级徽标零计数 → 失败面只在子目录；节点徽标行内恰一枚
  + 全树恰一枚 → 被量对象唯一），否则「徽标不在场 → 量不到元素」会让尺寸断言空转；徽标归属
  `sub` 行 li 一层断言防误量到别的元素。移动端（≤900px）树收抽屉 → 量盒前经
  `openDrawerIfNarrow` 开抽屉、量完 `closeDrawerIfOpened` 还原（与 TSE-01 同款适配）。
- **TSE-09（同源多节点留痕并存互不覆盖 = 615e150 复合键 path 段隔离的判别面）**：本条钉的
  是**留痕键的分段语义**，不是又一个单节点场景——TSE-07 只造一个失败节点，无法区分
  「按 path 分键」与「单键覆盖」。判据是**三段合成**：① **共存**（全树节点徽标恰 2 枚——
  单键覆盖实现下第二次失败会覆盖第一次，只剩 1 枚）；② **各归其主**（两枚徽标分别落在
  `subA` / `subB` 自己的行 li 内，且各自 `aria-controls` 详情 id 末段为 `:subA` / `:subB`
  且互不相同——复合键 path 段的 DOM 投影；同键实现下两枚会指向同一个 id）；③ **内容不串**
  （两个失败体的失败文案不同：`boom-subA` / `boom-subB`——subA 详情含 `boom-subA` 不含
  `boom-subB`，反之亦然；单键覆盖下两枚徽标会显示同一条 message）。**「失败体不同」是
  本条的关键设计**：若两处失败体相同，内容级判据就退化为恒真（两枚显示同一条文案也
  「看起来对」）。④ **恢复隔离**：`subA` 恢复（切 200 + 重新展开）后，subA 留痕清、**subB
  留痕仍在**（`clearNodeError` 必须按 path 清，不得按 store 连坐清）。移动端（≤900px）树收
  抽屉 → 树行点击经 `openDrawerIfNarrow` / `closeDrawerIfOpened` 适配（与 TSE-07 同款）。
- **MMX-20（挂载级行内详情块 = 状态徽标点开后的第二层承载）**：与 TSE-05 分工明确——TSE-05 钉
  「状态列**常驻**」（面板关再开仍在），本条钉「点开状态徽标后的**详情块本体**」：TSE-05 从未点开
  状态徽标，挂载级详情块面此前零 e2e 覆盖（与树源级 TSE-02/TSE-03 是**不同目录键、不同 DOM
  宿主、不同 id 段**：挂载级 `mounts.probe.*` 族 + `.vv-mm-item` 宿主 + `vv-mm-probe-detail-` id 段）。
  判据分四层：① **展开关系**（徽标 `aria-expanded` 翻转 + `aria-controls` == 详情块 `id` +
  id 前缀钉死）；② **宿主结构**（详情块是 `.vv-mm-item` 的后代且与状态徽标同宿主行——行内展开
  不浮层化、不打断挂载行的 flex-wrap 布局）；③ **文案承载**（句式「最近一次测试失败」+ 挂载名
  + 失败 message 原文 `HTTP 500` / `boom`——`{message}` 槽装的是 `errors.s3.http-failed` 的
  求值串，**裸码不得上屏**由负断言钉住）；④ **复制反馈链**（`复制详情` → `已复制` → 1.5s 后
  复原 `复制详情`，复制落点 = 挂载级详情文案）。**展开判据记留痕时刻**（`MountsManager.svelte:399-403`）
  ——挂载级与树源级的「新的失败留痕自动重开」**刻意分歧**（树源级跟随重试信号自动重开，TSE-08；
  挂载级新留痕不自动重开，MMX-21 待落）——本条只钉「首次点开」，不涉该分歧。移动端（375px）不涉
  抽屉：挂载面板是 `position: fixed; inset: 0` 的全屏层，与文件树抽屉无关（同 TSE-05/TSE-15）。
- **回归护栏**：本域零外网、零产品改动面（只读既有常驻面）；`b-mounts-direct-stores.spec.ts`
  MMX-01（一次性提示面）与本域（常驻面）互补——任一被改成「只有其中一面」都会红。
  `b-a11y-axe.spec.ts` 另立一态扫「文件树 + 展开的错误详情」（A11Y 域，Task 15）——本域不重复
  axe 断言。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-source-error-surface.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名；本域专属文件，不与他域 spec 互相 import） |
| project | `chromium` + `mobile`（375×667）**双 project 全跑**（无 desktop-only skip）；移动端文件树收抽屉 → 树内点击经 `drawer.ts` 的 `openDrawerIfNarrow` / `closeDrawerIfOpened` 适配；树源/徽标计数走页内 evaluate（可见性口径不适用） |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；playwright config 的 `webServer` 自动拉起 `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`） |
| 外网依赖 | **零**。直连源 endpoint `http://127.0.0.1:9161` 经 `page.route` mock（同域其余 URL 兜底 404） |
| SW | 不屏蔽（与 `b-mounts-direct-stores.spec.ts` 同款环境——mock 走页面网络栈，SW 的运行时缓存路由不覆盖该 origin） |
| 桌面跳过 | 无（12 场景在 chromium 与 mobile 双 project 同参执行——2026-12-13 补测批加入 TSE-12 / TSE-09 / TSE-15，2026-12-14 补测批加入 MMX-20） |
| 用例时限 | 场景均 `test.setTimeout(60_000)`（TSE-08 两轮失败重试 90_000）；落定轮询上限 20s（徽标出现 / 状态列 error 态 / 状态栏历史命中 / 树行可见 / 详情重开） |

### 4.2 夹具与 mock 数据

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| S3 清单失败态 | 500 + CORS 头 + 体 `boom`（`access-control-allow-origin: *` + `allow-headers` 含 SigV4 头——页面 origin :4173 与 mock 端口跨域且带 authorization → 触发预检，OPTIONS 单独放行 200） | TSE-01~03、TSE-04（失败段）、TSE-05、TSE-06（失败段）、TSE-07（`sub/` 段）、TSE-08（首轮；其 502/`retry-boom`、503/`third-boom` 轮同装置改 status/body——message 随失败轮次换是「新留痕」内容的判据面）、MMX-20（挂载级探测失败留痕——`{message}` 槽装 `errors.s3.http-failed` 求值串「S3请求失败: HTTP 500 boom」） |
| S3 清单成功态 | 200 + `content-type: application/xml` + 体 `S3_LIST_XML`（1 文件 `a.txt` + 1 目录前缀 `sub/`） | TSE-04（恢复段）、TSE-06（恢复段）、TSE-07（根段） |
| prefix 分流 mock（TSE-07 / TSE-12 复用） | 同一 S3Mock 按 `prefix` 查询参数分流：根 `''` 恒 200、`sub/` 随 `subListFails` 开关切 500（`boom`）/ 200（`SUB_LIST_XML`，1 文件 `inner.txt`）——MMX-06 先例形态，本文件内自备（spec 互导禁令不破；TSE-12 只用 500 段，`subListFails` 恒真） | TSE-07、TSE-12 |
| 双子目录 prefix 分流 mock（TSE-09 专属） | 同一 S3Mock 按 `prefix` 查询参数分流：根 `''` 恒 200 → 体 `S3_LIST_TWO_SUBS_XML`（1 文件 `a.txt` + **2** 目录前缀 `subA/` 与 `subB/`）；`subA/` 与 `subB/` 各自恒 500 且**失败体不同**（`boom-subA` / `boom-subB`——内容级判据的关键：失败体相同则「两枚留痕内容互不相同」退化为恒真）；`subA/` 可切 200 → 体 `SUB_A_LIST_XML`（1 文件 `subA/innerA.txt`，恢复段用） | TSE-09 |
| 直连挂载记录 | 后端 s3、label「失败桶」、endpoint `http://127.0.0.1:9161`、bucket `bkt`、username `AK`、secret `SK`、path-style 缺省（表单勾选态默认勾选 → `pathStyle` 缺省 true → 请求基址 `{endpoint}/{bucket}`） | 全部 |
| 状态栏历史 | init script 装的 `MutationObserver` 采集 `.vv-statusbar` 文本变化（4s 一次性提示的可靠读法——`b-mounts-direct-stores.spec.ts:118-137` 同款装置） | TSE-01 |
| 剪贴板落点 | 页内 hook `navigator.clipboard.writeText`（成功路径记录到 `window.__vvCopied`）；失败路径把 `navigator.clipboard` 以 getter 遮蔽为 `undefined` | TSE-03、MMX-20 |

### 4.3 边界与注意事项

1. **「源清单失败」的唯一装置是 S3 mock**：本域不新造失败装置（spec §7.4「失败装置（不新造）」），
   复用 MMX-01 的 mock **形态**并在**本文件内独立实现**（spec 之间不得互相 import）。
2. **徽标计数必须绑定源行**：用 `badgeCountInSource`（先定位源行再数其子徽标，源行不在场返回 `-1`），
   不用全局 `.vv-tree-src-badge` 计数做「零徽标」判据（多源场景下全局计数会被他源徽标污染）。
3. **零计数断言必须先立正向基线**：TSE-04 的「徽标消失」在「源重列成功 + 源行在场」之后才做；
   TSE-05 的「`.vv-mm-probe` 零计数」以「状态列仍在」为前提成对断言。
4. **「重试」按钮（**遗留 L3 → 已落，2026-11-29 commit c1b2926**）**：原登记「`listChildren` 无现成
   重试入口、需扩 core 接口」被推翻——复用既有 `refreshPaths → treeKey → {#key}` 整树重建通道
   （不扩 TreeStore 接口），源级详情块新增「重试」钮（TSE-06 钉契约）；恢复通道二选一：菜单
   「刷新当前文件」（TSE-04）或详情块「重试」（TSE-06），同走 `treeKey` 重建。
5. **树节点级展开失败（**遗留 L8 → 已落，2026-11-29 commit 615e150+0215f0c**）**：`TreeNodeRow`
   侧徽标 + 行内详情 + axe 扫描态由 L8 批补齐，TSE-07 钉契约（sourceErrors 复合键
   `${storeId}\u0000${path}` + `nodeErrorOf` helper，节点级与源级键域分野——留痕不上溢）。
6. **详情块无 role**：`.vv-error-card--inline` 不带 role（纯文本 + 按钮）——不引入
   `aria-required-children` 风险；首次出现加 `aria-live="polite"`（读屏可达）。axe 零违规由
   A11Y 域的独立扫描态承担（Task 15），本域不重复 axe 断言。
7. **本域不读仓库树文件**（无 fixture 字节需求）→ 无需在 `tools/check-e2e-surfaces.mjs` 的
   `CONSUMER_SURFACES` 登记。
8. **重试失败详情自动重开（**候选 C5 → 已落，2026-11-29**）**：T17 登记的「自动重开如需
   产品化另立任务」由候选 5 批兑现——重试失败产生新留痕（at 换新）时详情自动跟随新留痕
   展开（TSE-08 钉契约）；折叠态语义按裁决保持「跟随最新失败」：显式关闭后再重试失败仍
   自动重开。首次失败（无重试动作）不自动开——TSE-01 `aria-expanded=false` 收起态断言
   钉住「不凭空自开」。
