# 字体预设源矩阵域（npmmirror / unpkg 中文源、失败形态、源矩阵契约、URL 形态、重启恢复）+ 真实字体生效（FNT-21~26，2026-12-21）+ 上传格式矩阵（FNT-27，2026-12-23）— e2e 场景（FNT-12~27）

## 1. 目的与来源

本域覆盖**设置中心「字体」组的预设网络字体**（`apps/web/src/lib/fontPresets.ts` 清单 +
`FontsSection.svelte` 一键添加 UI）上一段尚无浏览器端锚的行为面：

- **npmmirror / unpkg 中文源一键添加**：`fontPresets.ts:60-71` 的 `fontsourceCss` 是 css 型条目的
  **中文可达性通道**（jsdelivr / unpkg / npmmirror 三源），既有 e2e 只点过 jsdelivr 源；
- **403 失败形态的自然语义**：css 型通道**全程不 fetch css**（`fontsStore.ts:396-425` 只做
  重名/逗号/URL/https 门禁后落库 + 插 `<link>`，`:335` 注释自陈「不做装载验证」）→ 源不可达时
  「添加成功但无字形」是**设计语义**而非缺陷；
- **css 通道失败的可见面（D-4，2026-11-21 缺陷收官）**：css 型记录随落库带
  `loadState`（pending/ready/error，缺省=未探测），`<link>` 挂 load/error 监听回写终态
  （先读后写，不覆盖并发启停），管理列表行有 `.vv-settings-font-status` 状态徽标 →
  「压根没拉到」不再静默。**添加仍成功**（用户裁决 1「补可见面，不阻塞添加」）——
  失败可见 ≠ 失败阻塞：403 仍落库、仍插 link、仍标「已添加」；
- **single 源失败面的对偶**：single 型走 `addFontFromUrl`（有装载验证），源 404 → 错误注记可见 +
  记录不落库（与 css 通道的「状态徽标可见但仍落库」构成对偶：两者可见面形态不同、
  「是否阻塞添加」也不同）；
- **源矩阵契约**：css 型条目**恰 3 源**（jsdelivr/unpkg/npmmirror）、single 型条目**恰 2 源**
  （西文不设中文源）；
- **URL 形态**：npmmirror 走 `files/` 通道（`index.css` / `style.css` 两形态），unpkg 走
  `@fontsource/<pkg>@<ver>/index.css` 形态；
- **css 型记录的重启恢复**：`loadEnabledFontFaces` 的 css 分支（link 幂等重建 + css 再次取数
  + **重新探测**：状态落 pending 后由 load/error 回写终态，上次会话结论不跨会话固化）；
- **family 键遮蔽**：`presetAdded` 按记录 `family` 判定 → 手加同名字体会让预设行误显「已添加」。

- 来源 spec/plan：plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.8
  （fonts-preset-sources 域，续 FNT-12）+ §6 决策 D10；spec
  `docs/superpowers/specs/2026-11-12-cdn-packages-and-presets-design.md` §3.3（预设字体多源
  契约与「每条多源 + 来源标签可见」拍板）；**D-4 缺陷修复**：spec
  `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §6.4（用户
  裁决 1「补可见面，不阻塞添加」）+ plan
  `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 4。
- 现状脚本：`apps/web/e2e/b-fonts-preset-sources.spec.ts`（本域专属文件；spec 之间不得互相
  import，mock 副本内联在本文件内）。
- **编号段**：`FNT-`（续 12）。rg 核对：FNT-01..11 落在 `b-fonts-deep.spec.ts`（2026-12-23
  残余收口批 Task 19 起 FNT-27 亦落该文件——上传通道格式矩阵）；`b-fonts.spec.ts` 的「预设
  字体」describe 覆盖 jsdelivr 源但标题不带 FNT- 编号。本域接续 12，不另起前缀。
- 与既有覆盖的分工（不重复）：`b-fonts.spec.ts` 的「预设字体」describe 覆盖 **jsdelivr 源**
  的 single/css 添加、启停（css 启停=link 插拔）与删除回落；`b-fonts-deep.spec.ts` FNT-11 覆盖
  **css 源 404** 形态（同款「添加成功 + link 在位 + 零 FontFace 注册 + 在线标注」口径，D-4
  起另加「载入失败徽标 + loadState=error」）；
  FNT-07 走的是「手输 URL」通道而非预设钮。本域补的是**npmmirror / unpkg 通道**、
  **403 形态**、**源矩阵契约**、**URL 形态**、**single 源失败面**、**css 重启恢复**、
  **family 键遮蔽**与**多族到达序**。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| npmmirror URL 构造 | `apps/web/src/lib/fontPresets.ts:38-44`（`SRC.npmmirror`：`https://registry.npmmirror.com/<pkg>/<ver>/files/<file>`） |
| unpkg URL 构造 | `fontPresets.ts:40`（`SRC.unpkg`：`https://unpkg.com/${path}`） |
| css 型三源 | `fontPresets.ts:60-71`（`fontsourceCss`：jsdelivr / unpkg / npmmirror 三个 `source.label` + `source.url`） |
| single 型双源 | `fontPresets.ts:46-57`（`fontsourceSingle`：jsdelivr / unpkg 两个源，无中文源；woff2 直链版本段为 **npm 规范 `@ver` 形态** `pkg@ver/files/…`——`6eb06295` 修复：旧 `pkg/ver/files/…` 全部 404） |
| 预设清单 | `fontPresets.ts:73-91`（7 条：css 型 3 条 —— LXGW WenKai / Noto Sans SC / Noto Serif SC；single 型 4 条 —— JetBrains Mono / Fira Code / Iosevka / Inter）；`:73-84` LXGW 的 npmmirror 源为 `.../lxgw-wenkai-webfont/1.7.0/files/style.css` |
| 一键添加 | `apps/web/src/lib/settings/FontsSection.svelte:200-223`（`addPreset`：`:201` 早退门 `fontBusy \|\| presetAdded.has(family)`；css → `addCssFont(source.url, preset.family, source.label)`；`:209` 成功分支追加 `fontRecords`；`:214-215` 失败分支**对 single 源可达**） |
| 已添加态判定键 | `FontsSection.svelte:195`（`presetAdded` = 记录 `family` 集合）+ `:443`（按钮 `disabled={fontBusy \|\| presetAdded.has(preset.family)}`） |
| 预设行 DOM 面 | `FontsSection.svelte:427-445`（`.vv-settings-preset-font` / `.vv-settings-preset-name` / `.vv-settings-preset-tag` / 逐 `source` 渲染的来源按钮，按钮可见文本即 `source.label`；`:434-436` css 型行带「在线字体」标注；`:437-439` 已添加态「已添加」标注） |
| 注记面 | `FontsSection.svelte:478-480`（`.vv-settings-note` role="status"——预设通道的**唯一**失败注记面；错误态行 `fontFailures` 只服务 URL 添加通道） |
| **载入状态徽标面（D-4）** | `FontsSection.svelte:501-504`（管理列表行的 `.vv-settings-font-status`：字形 + 文案双通道承载状态，`data-load-state` 为稳定判别符 pending/ready/error/unknown；`:109-121` 文案键映射 `:123-134` 字形映射）+ `apps/web/src/lib/i18n/catalogs/{zh-CN,en}/settings.ts`（`settings.fonts.loadState.pending/ready/error/unknown`） |
| **来源标签面（T-FN12/D2）** | `FontsSection.svelte:505-510`（管理列表行的 `.vv-settings-font-source`：`rec.sourceLabel` 非空才渲染——数据原样不翻译，样式 scoped 于该组件）+ `apps/web/src/lib/i18n/catalogs/{zh-CN,en}/settings.ts`（`settings.fonts.sourceLabel`）+ `apps/web/src/lib/stores/fontsStore.ts:57`（字段声明）、`:422`（addCssFont 落库点） |
| css 型添加管线 | `apps/web/src/lib/stores/fontsStore.ts:389-425`（`addCssFont`：重名/逗号/URL/https 门禁 → 落库（`cssUrl` / `sourceLabel` / **`loadState='pending'`**）→ 插 link；`addCssFont` 声明 `:396`、落库 `:421-422`） |
| single 型添加管线 | `fontsStore.ts:307-...`（`addFontFromUrl`：https 门禁 + fetch + 装载验证；非 2xx → `throw new Error('HTTP <status>')` → 被 `errors.fonts.downloadFailed` 包裹；FontFace 族名原文直传见 `ensureFontFace` `:239` `new FontFace(rec.name, rec.data)`——`083cd935` 修复字面引号缺陷） |
| link 插拔 | `fontsStore.ts:366-...`（`insertCssLink`：`link.id = vv-font-css-<id>`、`rel=stylesheet`、`href=cssUrl`，append 进 `document.head`；**挂 load/error 监听**回写 `loadState`） |
| **载入状态回写（D-4）** | `fontsStore.ts:347-...`（`writeLoadState`：**先读后写**——读当前记录 → 合并 `loadState` → 再 put（不 put 插入时的旧快照，否则覆盖用户并发启停）；记录已删除则跳过）+ `:93-102`（`normalizeFontRecord`：缺失/非法 `loadState` 归「未探测」，**不得默认当 ready**）+ `:202`（订阅面 `subscribeFontRecords`） |
| 启动恢复 | `fontsStore.ts:511-...`（`loadEnabledFontFaces`：kind==='css' → 状态落 `pending` + `insertCssLink(rec)` 幂等重建 → load/error 回写终态）+ `apps/web/src/lib/AppShell.svelte:916`（onMount）、`:1013`（启动期调用） |
| 文案目录 | `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts:222-223`（`暂无网络字体` / `已添加字体「{name}」`）、`:258-265`（`在线字体` / `从 {label} 添加 {name}` / `已添加` / `已添加在线字体 {name}（切片 css，断网回退缺省）` / `已添加 {name}（入库离线可用）`）、`:227-231`（载入状态四态文案）；`zh-CN/errors.ts:73`（`errors.fonts.downloadFailed` = `字体下载失败（字体源需开启 CORS）：{message}`） |
| 记录落库面 | `apps/web/src/lib/stores/session.ts:60`（`FONTS = 'fonts'` store）、`:74-92`（库 `vviewer` v5，`fonts` store 无 keyPath、自管键） |

## 2. 场景清单

公共环境：default 套件（vite preview :4173）；`test.use({ serviceWorkers: 'block' })`；**零外网**
（npmmirror / unpkg / jsdelivr 域全部 mock，未命中 URL 兜底 404）；断言面 = 设置中心「字体」组
DOM + `document.head` link + `document.fonts`（@font-face 注册）+ link 的 load/error 事件 +
资源时序 + IndexedDB
`fonts` store（落库判据**不复用**管理列表 DOM——同源面复用会让落库判据失去独立性）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| FNT-12 | mock `https://registry.npmmirror.com/@fontsource/noto-sans-sc/5.3.1/files/index.css` → 200 `text/css`（`@font-face` family `'Noto Sans SC'`，src 指向 mock 切片 woff2）+ ACAO/Timing-Allow-Origin/no-store；mock 该切片 → 200 `font/woff2`（真 woff2 字节） | 设置中心 →「字体」组 → Noto Sans SC 预设行的 **npmmirror** 源钮 | ① 提示行为**成功**文案（`^已添加在线字体`）；② `document.head` 内存在 `link[href="https://registry.npmmirror.com/@fontsource/noto-sans-sc/5.3.1/files/index.css"]`；③ 该族 head link 集合**恰一条**且就是 npmmirror 形态（jsdelivr/unpkg 形态混用即红）；④ css 请求**恰 1 次**；⑤ `document.fonts` 中出现 family `'Noto Sans SC'` 的 @font-face（css 注册生效 ⇔ 样式表被成功解析应用，见 §3.2）；⑥ 管理列表出现 Noto Sans SC 记录且体积位显示「在线字体」；⑦ IndexedDB `fonts` store 恰一条该 family 记录，`kind='css'`、`enabled=true`、`cssUrl` = npmmirror 入口、`sourceLabel='npmmirror'`；⑧ **D-4**：行状态徽标落「已载入」（`.vv-settings-font-status`）+ 记录 `loadState='ready'`（link 的 load 事件回写）；⑨ **来源标签可见（T-FN12/D2 修复）**：管理列表条目文本**含**来源标签 `npmmirror`（来自记录 `sourceLabel`、数据原样不翻译，见 §3.4） |
| FNT-13 | 同 FNT-12 装置，但 npmmirror css 入口 → **403**（白名单/权限失败形态） | 同上，点 Noto Sans SC 预设行的 npmmirror 源钮 | ① css 请求恰 1 次；② **门**：浏览器已观测到该 403（资源时序条目出现且 `responseStatus===403`，或该 link 触发 `error` 事件）——之后的否定才不是抢跑；③ 提示行是**成功**文案（不是错误注记），且无错误态行（`.vv-settings-font-failed` 计数 0）；④ `document.head` 内**存在**该 npmmirror link 节点；⑤ `document.fonts` 中**无** family `'Noto Sans SC'` 的 @font-face（403 → 样式表未被解析应用 → 零注册，字形回退缺省）；⑥ 记录落库（IndexedDB 恰一条 `kind='css'` / `cssUrl` = npmmirror 入口 / `sourceLabel='npmmirror'` / **`loadState='error'`**），管理列表条目标「在线字体」；⑦ 预设行出现「已添加」标注、**三源按钮全 disabled**；⑧ 同族第二源不可共存：该族仍**恰一条**记录、**恰一个** link；⑨ **D-4 翻转面**：行状态徽标落「**载入失败**」（`.vv-settings-font-status`，字形 + 文案）——**添加仍成功**（不落库失败/不报错），但「压根没拉到」不再静默 |
| FNT-14 | 无 mock 需求（只读 DOM，**不点任何按钮**） | 设置中心 →「字体」组，遍历 `.vv-settings-preset-font` 行 | ① 预设行**恰 7** 行（css 三族 + single 四族；先等行挂载到位再读）；② css 型行（LXGW WenKai / Noto Sans SC / Noto Serif SC）来源按钮标签集合**恰** `{jsdelivr, unpkg, npmmirror}`（排序后逐元素比——集合等值，非 contains）；③ css 型行标注集合**恰** `{在线字体}`；④ single 型行（JetBrains Mono / Fira Code / Iosevka / Inter）来源按钮标签集合**恰** `{jsdelivr, unpkg}`（**不得**出现 npmmirror——西文条目不设中文源）；⑤ single 型行标注集合**恰为空**（「在线字体」是 css 型的排他标记） |
| FNT-15 | mock `https://registry.npmmirror.com/lxgw-wenkai-webfont/1.7.0/files/style.css` → 200 `text/css`（`@font-face` family `'LXGW WenKai'`）+ ACAO 等；mock 该切片 → 200 `font/woff2` | 设置中心 →「字体」组 → 霞鹜文楷行的 **npmmirror** 源钮 | ① 提示行显示「已添加在线字体」；② `document.head` 内存在 `link[href="https://registry.npmmirror.com/lxgw-wenkai-webfont/1.7.0/files/style.css"]`；③ 该族 head link 集合**恰一条**且形态为 `style.css`（**不是** `index.css`——第二种族中文 css 包形态，URL 漂移可被此锚抓出）；④ css 请求恰 1 次；⑤ `document.fonts` 中出现 family `'LXGW WenKai'` 的 @font-face（样式表被成功解析应用） |
| FNT-16 | mock `https://unpkg.com/@fontsource/noto-sans-sc@5.3.1/index.css` → 200 `text/css`（`@font-face` family `'Noto Sans SC'`）+ ACAO 等；mock 该切片 → 200 `font/woff2` | 设置中心 →「字体」组 → Noto Sans SC 预设行的 **unpkg** 源钮 | ① 提示行显示「已添加在线字体」；② `document.head` 内存在 `link[href="https://unpkg.com/@fontsource/noto-sans-sc@5.3.1/index.css"]`（第三源形态：无 `/files/` 段、版本是 `@ver` 形态）；③ 该族 head link 集合**恰一条**且就是 unpkg 形态（jsdelivr/npmmirror 形态混用即红）；④ css 请求恰 1 次；⑤ `document.fonts` 含 family `'Noto Sans SC'`（样式表被成功解析应用）；⑥ 记录落库且 `sourceLabel='unpkg'`；⑦ **来源标签随记录渲染（T-FN12/D2）**：列表条目显示 `unpkg` 且**不含** `npmmirror`——同族不同源各显各源，证明来源文本来自记录 `sourceLabel` 而非按 family 的硬编码表 |
| FNT-17 | mock `https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2`（JetBrains Mono 的 jsdelivr single 源；`@ver` 形态，`6eb06295` 订正）→ **404** | 设置中心 →「字体」组 → JetBrains Mono 预设行的 **jsdelivr** 源钮 | ① 提示行是**错误**文案（`^字体下载失败.*HTTP 404$`——`errors.fonts.downloadFailed` 包裹），**不是**「已添加…」；② 无错误态行（预设通道的失败只有注记面，`fontFailures` 只服务 URL 添加通道）；③ 源确被请求过一次（失败形态是「取到了 404」而非「没请求」）；④ **记录不落库**（IndexedDB 该 family 零记录）；⑤ 零 FontFace 注册；⑥ 预设行仍是未添加态（无「已添加」标注、源钮保持**可点**）；⑦ single 型不插 link（该族 head link 集合为空） |
| FNT-18 | 同 FNT-12 装置（npmmirror 200） | 点 Noto Sans SC 的 npmmirror 源钮 → `page.goto('/')` 重载 | ① 首次添加后 css 请求恰 1 次；② 重载后 css 请求累计**恰 2 次**（首次 + `loadEnabledFontFaces` 的 css 分支 `insertCssLink` 幂等重建 → 再次取数）；③ 重载后 `document.head` 内 link 恰一条（重建而非重复）；④ `document.fonts` 再次含 family `'Noto Sans SC'`（新文档起始为空 → 即「恢复重建后样式表再次生效」）；⑤ 记录仍在（IndexedDB 一条）；⑥ **来源标签跨会话仍在（T-FN12/D2）**：reload 后管理列表条目仍显示来源 `npmmirror`（`sourceLabel` 随记录落库，列表读记录渲染） |
| FNT-19 | mock `https://fonts.mock/manual-noto-sans-sc.woff2` → 200 真 woff2；mock npmmirror 入口（用于观测「预设根本没点」） | 设置中心 →「字体」组 → 网络字体地址填该 woff2 + **名称显式填 `Noto Sans SC`** → 提交 | ① 提示行「已添加字体「Noto Sans SC」」；② **预设行误显「已添加」**且**三源按钮全 disabled**（`presetAdded` 按记录 `family` 判定，而 url 型记录的 `family===name==='Noto Sans SC'`）；③ 库里**只有那一条 url 型记录**（`kind='url'`），无 css 记录；④ npmmirror 通道**零请求**、该族 head link 集合为空（按钮先被禁用 → 预设从此加不上）；⑤ 手加字体自身的 FontFace 在场（JS `FontFace` 族名原文直传，无引号形态 `Noto Sans SC`——`083cd935` 后与 css 型 @font-face 同态、不可再以引号区分；判别以记录 `kind='url'`/渲染面为准） |
| FNT-20 | mock npmmirror 两个族（Noto Sans SC `index.css` + LXGW WenKai `style.css`）→ 200；mock `cdn.jsdelivr.net` 域为兜底 404（记录命中） | 设置中心 →「字体」组 → **连点两个不同族**的 npmmirror 源钮 → 强制 `dispatchEvent('click')` 到已禁用的同族 jsdelivr 钮 | ① 两族 css 请求各恰 1 次；② **到达序**：mock 命中序列 == `[Noto 入口, LXGW 入口]`（请求到达序，非时间戳——禁 `Date.now` 跨进程时序断言）；③ head 里两条 link 的顺序与到达序一致；④ 强制派发 click 到已禁用的同族钮后：**无第二条记录**（库恰 2 条）、**无第二个 link**（该族 link 恰 2 条）、**零 jsdelivr 请求**（早退门 `addPreset:201` 拦下） |

## 3. 验收行为

- **FNT-12（npmmirror 通道的 URL 形态与落库形态）**：验收判据是**五处独立取证**——
  ① DOM 属性选择器精确 href（`head link[href="…"]`）；② 该族 head link **集合等值**（恰一条、
  就是 npmmirror 形态）——只断言「某个 link 在场」无法区分「点了 npmmirror 钮却插了 jsdelivr
  的 link」；③ `document.fonts` 的 family 命中（CSSOM 原文形态：css 型 @font-face 与 JS
  `FontFace` 均为无引号原文族名——`083cd935` 修复后 JS `FontFace` 族名原文直传，两侧形态
  不可区分，判别以记录 `kind='css'`/`cssUrl` 与渲染面为准；`b-fonts.spec.ts:339-345` 亦已
  改为原文同形；@font-face 入表 ⇔ 样式表被成功解析应用，见 §3.2）；④ IndexedDB `fonts` store 直读钉
  `sourceLabel='npmmirror'` / `kind='css'` / `cssUrl` 精确值（落库判据**不走**管理列表 DOM——
  后者与 `addPreset` 同源，复用会让「落库」失去独立性）。
- **FNT-13（403 形态的自然语义 + D-4 失败可见）**：css 型通道不做装载验证，故 403 与 404
  同款：**添加成功 + link 在位 + 记录落库**。**D-4 起（2026-11-21 缺陷收官）失败面可见**：
  记录随落库带 `loadState`（403 → link 的 `error` 事件回写 `error`），管理列表行有
  `.vv-settings-font-status` 徽标落「载入失败」。**断言方向已从「钉现状（失败不可见）」
  翻成「期望（失败可见）」**——但**添加仍成功**（用户裁决 1「补可见面，不阻塞添加」）：
  不翻成「403 即报错 + 记录不落库 + 预设钮可重加」。
  - **负断言的前置门（关键）**：`expect.poll(fn).not.toContain(x)` 在**首个采样**即成立
    （Playwright 1.64 `lib/matchers/expect.js` 的 `invokePollMatcher`：matcher 返回 pass=false
    即视为通过），故「样式表未应用 / 零 @font-face」的否定必须放在**失败已被观察**之后。门 =
    `cssFailureObserved()`——两个**彼此独立的充分信号取或**：① 资源时序条目出现且
    `PerformanceResourceTiming.responseStatus === 403`（需 `Timing-Allow-Origin` 暴露——mock
    响应已带该头）；② 该 `<link>` 触发 `error` 事件（样式表加载失败时浏览器在 link 元素上
    派发；页内 `MutationObserver` 监听 head 新增 link 的 load/error，安装于点击之前）。任一
    信号成立即证明「浏览器已观测到该失败」，其后的否定不再是抢跑恒真。
  - 「样式表未生效」的判据用 `document.fonts` 的 @font-face 缺席（**不**用 `link.sheet` /
    `document.styleSheets`——两者对失败加载同样登记样式表对象，见 §3.2）。
  - 「成功而非错误」的判据取**文案前缀**（`^已添加在线字体`）+ 错误态行计数 0
    （`.vv-settings-font-failed`）——css 通道**无失败注记面**（失败分支
    `FontsSection.svelte:214-215` 对 css 源不可达），**失败可见走的是行状态徽标而非注记面**。
  - **回写不得覆盖并发变更**：loadState 回写是「先读后写」（读当前记录 → 合并 → put），
    用户在 link 事件到达前启停该字体时，`enabled` 不被插入时的旧快照回滚（单测锚：
    `apps/web/src/lib/stores/fontsStore.test.ts` 的「回写不覆盖并发变更」用例）。
  - 回归护栏：FNT-11（`b-fonts-deep.spec.ts:640-673`，404 形态）与本条（403 形态）互补，
    任一被改成「403/404 即报错」都会红。
- **FNT-14（源矩阵契约）**：判据是**集合等值**（排序后逐元素比），不是 `contains`——
  「恰 3 源 / 恰 2 源」是契约本体：多一个源（西文条目被误加中文源）或少一个源（中文源被
  下掉）都必须红。行数断言（恰 7）把矩阵的「条目侧」也钉住（增删条目即红）。
  读数前先等 `.vv-settings-preset-font` 计数到 7（节挂载语义）——否则日后引入懒挂载/过渡时
  会以与真实缺陷无关的方式假红。行缺失时的报错消息带上已读到的行名列表（定位用）。
- **FNT-15 / FNT-16（两族 URL 形态）**：判据是**该族 head link 集合等值** + `document.fonts`
  family 命中（样式表被成功解析应用）。只断言「存在一个 link」无法区分 `style.css` 与
  `index.css`、或 unpkg 与 npmmirror 的形态漂移。
- **FNT-17（single 源失败面）**：这是 `addPreset` **唯一可达的失败分支**（single 源走
  `addFontFromUrl`，有装载验证）。判据：注记文案是 `errors.fonts.downloadFailed` 包裹的错误文案
  （**不是**「已添加…」）、源确被请求过一次（区分「取到 404」与「没请求」）、**记录不落库**、
  零 FontFace、预设钮**保持可点**（失败不写 `fontRecords` → `presetAdded` 不含该 family）。
  与 D10「css 通道失败不可见」构成对偶：single 通道失败**可见**。
- **FNT-18（css 型记录的重启恢复）**：`loadEnabledFontFaces` 的 css 分支走 `insertCssLink`
  幂等重建（`fontsStore.ts:514-527`；D-4 起另落 `loadState='pending'` → 由 load/error 回写
  终态，**上次会话的结论不跨会话固化**），故 css 被**再次取数**（累计恰 2 次）。判据用**请求计数**
  表达「恢复重建」而非时间戳。mock 响应带 `no-store`（不吃 HTTP 缓存 → 重载必重取，计数确定）。
- **FNT-19（family 键遮蔽）**：**钉现状 + 登记缺陷项**（见 §3.5）。判据是「预设行误显『已添加』
  + 三源钮全禁用 + 库里只有那条 url 型记录 + npmmirror 通道零请求 + 无 link」。
- **FNT-20（到达序 + 同族第二源不可共存）**：到达序用**请求到达序**表达（mock 侧命中序列，
  禁 `Date.now` 跨进程时序断言）。同族第二源根本点不动（第一个源添加成功后 `presetAdded` 即含
  该 family → 三钮全禁用），故用「两个不同族连点」表达到达序；再**强制派发 click** 到已禁用的
  同族钮，验证 `addPreset:201` 的早退门不产生第二条记录 / 第二个 link / 零 jsdelivr 请求
  （jsdelivr 域兜底 mock 记录命中 → 断言零命中，保证零外网）。
- **§3.2 「样式表是否生效」的判据（口径两轮订正）**：用 **`document.fonts` 的 @font-face 注册**
  （@font-face 只有在样式表被成功解析并应用后才入 `document.fonts`）。**不可**用 `link.sheet`
  或 `document.styleSheets` 判定——门禁两轮实测把两个候选都证伪了：
  - 首版用 `link.sheet != null` 作「未应用」判据 → 403 响应下实测 `sheet` 仍**非 null**
    （Chromium 给失败的样式表挂空 CSSStyleSheet）；
  - 二版改用 `document.styleSheets`（以为失败加载的样式表不进该列表）→ 门禁 r1 实测
    `document.styleSheets` **仍含**该 npmmirror URL（received 数组第 5 项），即该列表在
    成功/失败两侧都会登记该 link 的样式表对象。
  两个 DOM 面在两侧都非空 → 不可区分；可区分面只有「@font-face 是否入 `document.fonts`」
  与「link 的 load/error 事件 + 资源时序状态码」。
- **§3.3 css 字体通道失败可见面（D-4 · 2026-11-21 缺陷收官，已闭合）**：原缺口是
  **css 字体通道失败不可见**（403/404 均「添加成功」，管理列表只标「在线字体」，用户无法从
  UI 区分「字体已装上」与「字体压根没拉到」）。**修法（用户裁决 1「补可见面，不阻塞添加」）**：
  ① 记录落 `loadState`（pending/ready/error；缺省=**未探测**，不得默认当 ready）；② `<link>`
  挂 load/error 监听回写终态（**先读后写**，不覆盖并发启停）；③ 管理列表行有
  `.vv-settings-font-status` 徽标（字形 + 文案）。**断言方向随之翻转**：FNT-13/FNT-11 从
  「钉现状（失败不可见）」翻成「期望（失败可见）」，但**添加仍成功**——未翻成「错误注记可见
  + 记录不落库」（那会失去「不做装载验证」的离线语义，spec C §3.3 落定项）。
- **§3.4 `sourceLabel` 落库 + 列表可见出口（原并入 D10 缺陷项，2026-12-22 已闭合）**：
  `sourceLabel` 落库（`fontsStore.ts:422`），管理列表行有可见出口——**T-FN12/D2 修复
  （spec `2026-12-22-residuals-closure-design.md` §6.1 D2）**：`FontsSection.svelte` 管理列表行在
  `rec.sourceLabel` 非空时渲染 `.vv-settings-font-source`（i18n 键
  `settings.fonts.sourceLabel` zh「来源」/ en `Source` + 数据原样值，不翻译）；
  无该字段的旧记录/本地字体（url/file 通道不落 sourceLabel）不渲染该行。断言面随之翻转：
  FNT-12 ⑨ 从「现状锚（条目文本不含来源）」翻成「正断言（含来源标签）」；FNT-16 ⑦ 钉
  「同族不同源各显各源」（来源来自记录 `sourceLabel` 而非按 family 的硬编码表）；FNT-18 ⑥ 钉
  「reload 后来源仍显示」（随记录落库持久，重启恢复不丢）。
- **§3.5 family 键遮蔽（独立缺陷项，本域新增登记）**：`presetAdded` 按记录 `family` 判定
  （`FontsSection.svelte:195`），而 url/file 型记录的 `family === name`（`fontsStore.ts:283-292`，`family: name` 在 `:286`；css 型同形 `:415`）
  → **手加一条同名记录就会让对应预设行误显「已添加」并禁用全部源钮**，该预设字体从此加不上
  （须先删掉手加记录）。连带后果：`addCssFont` 的同名门禁（`fontsStore.ts:401-404`）经预设路径
  根本不可达（按钮先被禁用 + `addPreset:201` 早退）。FNT-19 钉现状，修复方向建议：预设行按
  「记录的 `kind==='css' && cssUrl` 属于本预设任一源」判定已添加态，或让 url/file 型记录的
  `family` 与 `name` 解耦。
- **全域回归护栏**：本域全部场景**零外网**（npmmirror / unpkg / jsdelivr 域整体 mock，同域
  其余 URL 兜底 404——URL 形态漂移时既不出网、也显式红）；`serviceWorkers: 'block'` 强制
  （字体资产与 SW 运行时缓存面相邻，SW fetch handler 放行的请求 `page.route` 拦不到——
  `b-fonts.spec.ts:238-240` 已知边界）。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-fonts-preset-sources.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名；本域专属文件，不与他域 spec 互相 import） |
| project | `chromium` + `mobile`（375×667）**双 project 全跑**，**无 desktop-only skip**（本域断言与视口无关；设置中心在 ≤900px 视口可用——`b-cdn-profiles` CDNP 域同款设备先例；无文件树交互，不涉抽屉适配） |
| 预览面 | `http://127.0.0.1:4173`（`use.baseURL`；playwright.config `webServer` 自动拉起 `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`） |
| 外网依赖 | **零**。npmmirror（`registry.npmmirror.com`）/ unpkg（`unpkg.com`）/ jsdelivr（`cdn.jsdelivr.net`）域整体经 `page.route` mock；切片 woff2 走 `fonts.mock` mock；**同域其余 URL 兜底 404**（URL 形态漂移时不出网且显式红）；切片字节取自本仓 `font-fixture.ts` 的 `WOFF2_B64`（真 woff2，@font-face 的 src 需真格式） |
| SW | `test.use({ serviceWorkers: 'block' })` **强制**（字体资产与 SW 运行时缓存面相邻；SW 的 fetch handler 放行的请求不进页面网络栈，`page.route` 拦截不可靠——`b-fonts.spec.ts:238-240` / `b-fonts-deep.spec.ts:599` 同款口径） |
| 桌面跳过 | 无（九场景在 chromium 与 mobile 双 project 同参执行） |
| 用例时限 | 九场景均 `test.setTimeout(60_000)`；落定轮询上限 20s（css 请求命中 / 「失败已被观察」门 / `document.fonts` family / IndexedDB 落库读 / DOM 可见性）；FNT-20 的「强制派发 click 后无副作用」轮询 10s |

### 4.2 夹具与 mock 数据

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| npmmirror css（Noto Sans SC） | 200 `text/css` + ACAO/Timing-Allow-Origin/no-store；体 `@font-face { font-family: 'Noto Sans SC'; src: url('https://fonts.mock/noto-sans-sc-npmmirror-slice.woff2') format('woff2'); }` | FNT-12、FNT-18、FNT-19、FNT-20 |
| npmmirror css（Noto Sans SC · 403 形态） | 403 + ACAO 等 + 体 `forbidden`（**非 2xx 不被浏览器当样式表解析应用** → 零 @font-face 注册；注意样式表**对象**仍会被登记，见 §3.2） | FNT-13 |
| npmmirror css（LXGW WenKai） | 200 `text/css` + ACAO 等；体 `@font-face { font-family: 'LXGW WenKai'; src: url('https://fonts.mock/lxgw-wenkai-npmmirror-slice.woff2') format('woff2'); }` | FNT-15、FNT-20 |
| unpkg css（Noto Sans SC） | 200 `text/css` + ACAO 等；体 `@font-face { font-family: 'Noto Sans SC'; src: url('https://fonts.mock/noto-sans-sc-unpkg-slice.woff2') format('woff2'); }` | FNT-16 |
| 切片 woff2 | 200 `font/woff2` + ACAO 等；体 = `font-fixture.ts` 的 `WOFF2_B64` 解码字节（KaTeX_Size3-Regular.woff2，3624B——只作字体字节载体，与 family 字形无语义绑定） | 全部 css 型场景 |
| single 源 woff2（JetBrains Mono · jsdelivr） | 404（`not found`）——single 通道的失败形态 | FNT-17 |
| 手加字体 woff2 | 200 `font/woff2` + ACAO 等（真 woff2 字节） | FNT-19 |
| 兜底 | 同域其余 URL → 404 + ACAO 等 + 体 `not found`（不返回 200 空体——静默假绿温床；URL 漂移时读错 key 也会显式翻红） | 全部 |
| 落库取证 | IndexedDB `vviewer` 库 `fonts` store（无 keyPath、自管键）`getAll()` 直读（含 css 型记录的 `loadState`——D-4）；**不带版本号 open**（以显式版本号 open 会创建/钳死库版本——产品库 v5，见 `session.ts:74-92`）；库未就绪时回落空数组，由轮询重试 | FNT-12/13/16/17/18/19/20 |
| 失败观测 | 资源时序 `performance.getEntriesByName(cssUrl)`（条目 + `responseStatus`，需 mock 响应带 `Timing-Allow-Origin: *`）+ 页内 `MutationObserver` 记录 head 新增 `<link>` 的 `load`/`error` 事件（安装于点击之前） | FNT-13 |

### 4.3 边界与注意事项

1. **URL 字面钉死、不经 `FONT_PRESETS` 推导**：本域把各源入口写成字面常量（mock 与断言共用
   同一字面）——若改从 `FONT_PRESETS` 推导，URL 漂移会被「静默跟随」，本域的 URL 形态锚即失效
   （既有 `b-fonts.spec.ts` 用 `FONT_PRESETS` 取 URL 是为了「真实 URL 走真实添加管线」，与本域的
   「形态钉」目的不同，故不混用）。
2. **「样式表已生效」用 `document.fonts` 的 @font-face 注册**：`link.sheet` 与 `document.styleSheets`
   在 403 响应下**同样**登记该样式表（门禁两轮实测证伪，见 §3.2），两侧都非空、不可区分；
   只有 @font-face 入 `document.fonts` 才代表样式表被成功解析应用。
3. **负断言必须带「失败已被观察」的前置门**：`expect.poll(fn).not.toContain(x)` 首个采样即成立，
   故 403 场景先等 `cssFailureObserved()`（资源时序条目 + 403/error 信号），再做否定。
4. **css 请求命中计数用 route 侧记录**（`route.request().url()` 入参），不用 `page.on('request')`
   ——样式表请求由浏览器网络栈发起，route 侧计数与请求一一对应，且不受 SW 干扰（本域已屏蔽 SW）。
   命中记录落在 `route.fulfill` **之后**（响应已送达），使 FNT-13 的负断言以「响应确已处理」为前置。
5. **`document.fonts` 的 family 形态分两族**：css 型 @font-face 的 family 是 CSSOM 原文
   （`Noto Sans SC`，无引号）；JS `FontFace` 族名亦为原文族名（`fontsStore.ts:239` `new FontFace(rec.name, rec.data)`，`083cd935` 修复后不再带字面引号；`document.fonts` 两侧均为无引号原文形态，FNT-19 改以记录/渲染面作判别）。**历史注**：旧实现 `quotedFamily` 在 `FontFace` 族名上包字面引号导致真实字体永不生效（FNT-21/22/24/26 暴露），已移除。
6. **FNT-14 不点任何按钮**：点钮会改变行态（已添加标注 + 按钮 disabled），污染矩阵读数；
   该场景只读 DOM，故无需 mock 任何源。读数前先等行数到 7（节挂载语义）。
7. **FNT-20 的强制派发 click**：`locator.dispatchEvent('click')` 绕过 actionability 检查
   （禁用态按钮也能派发）——断言落在**副作用面**（无第二条记录 / 第二个 link / 零 jsdelivr 请求），
   故无论事件是否触发 handler，早退门生效时断言恒成立、被绕过时断言变红。
8. **本域不在模块求值期读仓库树文件**（woff2 字节来自 `font-fixture.ts` 的内嵌 base64，
   不读盘）→ 无需在 `tools/check-e2e-surfaces.mjs` 的 `CONSUMER_SURFACES` 登记。
9. **域索引已同步（2026-12-21）**：`docs/e2e/README.md` §2.1 已收录本域行（FNT-12~26）；真实资源场景 FNT-21..26 详表见 `docs/e2e/real-resources.md`。
10. **D-4 徽标断言的读法**：`.vv-settings-font-status` 徽标只对 **css 型**记录存在（url/file
    通道「先装载验证后入库」，失败不落库，状态恒为已就绪语义 → 无徽标）；徽标文本取
    **字形 + 文案**（不靠颜色单独区分），故断言用**子串**（`/载入失败/`、`/已载入/`）而非全等
    （字形在前）；`data-load-state` 是稳定判别符（pending/ready/error/unknown），旧记录无该
    字段 → 渲染为「未探测」，**不得默认当 ready**。


## 5. 真实字体生效场景（FNT-21~26，2026-12-21 真实资源补强批）

脚本 `apps/web/e2e/b-real-fonts.spec.ts`（`test.use({ serviceWorkers: 'block' })`、仅 chromium project、离线 `realReachable` skip、真实字节 Node 侧 `realResources.fetchReal` 运行期抓取 + `routeRealPrefix` 下发，不提交二进制；完整场景/URL 表见 `real-resources.md` §4/§5）。本批同时修复两处产品缺陷：single 型预设 URL 缺 `@` 版本段（`6eb06295`）与 `FontFace` 族名带字面引号（`083cd935`）；并同步既有单测/字体 e2e 的 family 形态断言（英文原文族名）。

| 编号 | 前置/步骤概要 | 期望（生效三证） |
| --- | --- | --- |
| FNT-21 | URL 添加真实 JetBrains Mono woff2（`RealMono`）→ 代码槽应用 → reload → 删除 | `document.fonts.load` faces 非空全 loaded + `check` true；canvas 同串 vs 回退宽度差 > 0.5；`.vv-code-pre` computed fontFamily 首项 `RealMono`；reload 后仍 loaded；删除后 face 归 0 / 回默认栈 / 宽度差 < 0.5 |
| FNT-22 | 真实预设 single 一键添加（JetBrains Mono + Inter jsdelivr 真 URL）→ Inter 入代码槽 | hits 命中真实 woff2；faces loaded/check、宽度差（`"Inter", serif` vs `serif`）> 0.5、computed 首项 `Inter` |
| FNT-23 | 真实 CSS 预设 LXGW WenKai（jsdelivr style.css + `@import` + 切片）→ 界面字体槽 | `.vv-settings-font-status[data-load-state="ready"]` 可见；hits 含 style.css；`load(…,'汉字测试')` loaded + check true；拉丁串 48px 宽度差 > 0.5；`--vv-ui-font: "LXGW WenKai",` + body computed 首项；reload 后 link 重建恰 1 且 fontReady 仍真 |
| FNT-24 | Node 取真实 Fira Code woff2 字节 → `setInputFiles` 上传为 `RealUpload.woff2` | note 已添加；faces loaded/check、canvas 宽度差 > 0.5；reload 后仍 loaded |
| FNT-25 | 逐条 `fetchRealOrSkip` `FONT_PRESETS` 全部 **7 族 17 条源**（css 3×3 + single 4×2；网络异常/429/503 单 URL 清缓存重试一次，仍失败 skip；非 200/404 红灯） | 每条 200；woff2 源 content-type 含 `font` 且字节 > 1000；css 源 content-type 含 `css`（源 URL 漂移确定性红灯；标题已订正为「7 族 17 源」） |
| FNT-26 | 真实字体 `RealMono` × 代码字号 16 × 行高 24 × 301 行文件 | `--vv-code-font-size: 16px` / `--vv-code-line-height: 24px`；行盒 24px；computed 首项 RealMono；宽度差保持；点击代码区按 `j` scrollTop=24、顶行 `data-line=1` |

## 6. 上传通道格式矩阵（FNT-27，2026-12-23 残余收口批 Task 19）

脚本 `apps/web/e2e/b-fonts-deep.spec.ts`（`test.use({ serviceWorkers: 'block' })` 同域口径；双
project 同参执行、零外网）。FNT-06/24 只锚 woff2 一型——ttf / otf / woff 与损坏文件此前未测
（T-FN5 残余）。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| FNT-27 | 真字节来源为仓内既有字体资产（不提交二进制、不外网）：katex dist 的 `KaTeX_Main-Regular.ttf/.woff` + `@file-viewer/renderer-typst` 资产的 `LibertinusSerif-Regular.otf`（均 apps/web 直接依赖、pnpm 布局稳定路径）；上传 input accept `.ttf,.otf,.woff,.woff2` | ① ttf → ② woff → ③ otf 逐一 `setInputFiles` 上传 → ④ 上传损坏文件（非字体字节挂 `.ttf` 名） | ① 每格式：note 逐字「已添加字体「<stem>」」+ 行样张可见 + `document.fonts` 含该 family + 启用项进代码字体下拉（`<stem>（网络）`）；② 损坏文件：FontFace.load reject → note 含「字体解析失败」（`errors.fonts.parseFailed`，先装载验证后入库的拒收面——FNT-06 只锚同名/30MB 两门禁）+ 零记录 + 零 FontFace；③ 三格式既有记录不受拒收影响 |

**FNT-27 补注**：三格式名取文件名去扩展名（`katex-ttf` / `katex-woff` / `libertinus-otf`——
ttf 与 woff 若同 stem 会撞 FNT-06 的同名门禁，夹具命名即规避）。
