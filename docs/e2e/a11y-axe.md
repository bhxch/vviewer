# 全页可达性 axe 扫描域（A11Y-01~18）— e2e 场景

> 来源：a11y 重构 spec Task 2（`@axe-core/playwright` 全页扫描；本域首份域文档于 2026-12-21 真实资源补强批一并收册）。既有 A11Y-01~14 散在 `apps/web/e2e/b-a11y-axe.spec.ts` 头注与用例标题内，此前无域文档；本轮补 **A11Y-15**（设置中心剩余九组）并建立本文档。**2026-12-23 补（残余收口批 Task 19，T-A11Y3）**：新增 **A11Y-16**（设置中心十四组 × 亮/暗 AA 对比度扫描）、**A11Y-17**（动态弹层态 A 档+AA 双扫描）、**A11Y-18**（en locale 与 dark 模式全扫）；A11Y-16 首捕真缺陷（存储禁用行行级 opacity 混底 < AA）→ 产品修复 `3029a810`（§3.3）。
>
> 脚本：`apps/web/e2e/b-a11y-axe.spec.ts`（playwright `testDir: apps/web/e2e`，chromium + mobile 双 project 各跑一遍）。
>
> 编号段：`A11Y-`。

## 1. 目的与来源

本域用 `@axe-core/playwright` 对 vviewer 的静态态与动态面板态做全页可达性扫描，规则集固定为 **wcag2a + wcag21a**（A 档；`color-contrast` 属 AA 档不在集内，由对比度机检承接），**断言零 violation**（D9 口径）：

- 扫出的违规必须**真修产品**——不允许 `AxeBuilder.exclude(...)` / `withRules(...)` 豁免；
- 虚拟滚动区域只扫可视 DOM（axe 对 `display:none` 天然跳过）；面板态扫前均等待挂载/加载完成（各态打开装置内置 `toBeVisible` 守卫）；
- 夹具选无外联载荷（markdown 不含图表围栏、code 走 `build:e2e` 的 CDN 注入面），零网络依赖（axe-core 本地打包，CI 默认套件自动覆盖）；
- 双 project（桌面 1280 + mobile 375×667）各跑一遍：抽屉/触屏形态若引出额外违规按 D9 真修；确属移动形态固有且桌面已覆盖的，允许**用例级** `test.skip` 限定 project 并注明理由（用例级取舍，不是规则豁免）。

### 1.1 验收口径

1. 每个扫描态 `expect(results.violations).toEqual([])`，失败信息内联 `id`/`impact`/`target`/`failureSummary` 便于定位；多组循环用例在消息前缀带组名。
2. **正扫防空**：设置中心组态用例先断言目标组激活项文本正确、节区可见且 `textContent` 非空（空节点集上 axe 零违规是恒真假象）。
3. **违规即修产品**：本批 A11Y-15 实证扫出并修掉一处真实违规（`label-content-name-mismatch`，见 §3.1）。

## 2. 场景清单

| 编号 | 扫描态 | 期望 |
| --- | --- | --- |
| A11Y-01 | 空壳态（应用挂载完成首页） | wcag2a + wcag21a 零 violation |
| A11Y-02 | 打开 markdown 样例 | 零 violation |
| A11Y-03 | 打开 code 语料 | 零 violation |
| A11Y-04 | 设置中心默认态（激活组「外观」） | 零 violation；设置中心组扫描链的首态 |
| A11Y-05 | QuickOpen 开启（Ctrl+P） | 零 violation |
| A11Y-06 | 目录管理面板开启 | 零 violation |
| A11Y-07 | 全局搜索面板开启（Ctrl+Shift+F） | 零 violation |
| A11Y-08 | TabBarMenu 融合菜单展开 | 零 violation |
| A11Y-09 | 设置中心「语言与辅助功能」组 | 零 violation（Task 3 披露的 `gotoGroup` 扩展位） |
| A11Y-10 | 设置中心「网络资源」组 | 零 violation（spec C 新节） |
| A11Y-11 | 设置中心「Markdown」组 | 零 violation（spec D 新增节） |
| A11Y-12 | 文件树 + 展开的错误详情（源级错误常驻面：直连 S3 清单恒 500 → 源行徽标 → 行内详情块） | 零 violation；徽标 aria-label / aria-expanded 语义在位 |
| A11Y-13 | 文件树 + 节点级展开失败详情（L8 节点级常驻错误面） | 零 violation |
| A11Y-14 | 设置中心「关于」组（含构建信息块三外链） | 零 violation；三外链 aria 可见文字包含关系由 axe `label-content-name-mismatch` 裁决 |
| A11Y-15 | 设置中心**剩余九组**：字体 / 代码视图 / 图表 / 打开方式 / 布局 / 搜索与排除 / 自动刷新 / 计算 / 存储与数据 | 每组激活项文本正确、节区可见且非空（正扫防空）后零 violation；九组 + 既有五组（外观 A11Y-04、语言与辅助功能 A11Y-09、网络资源 A11Y-10、Markdown A11Y-11、关于 A11Y-14）= 设置中心十四组全覆盖（守恒注记见用例：新增分组须同步本清单或补独立扫描态） |
| A11Y-16 | 设置中心（开页后亮暗经外观组控件定态）；AA 档扩展首态 | 十四组（`data-gid` 全集，locale 无关）× 亮/暗双模式逐一 `withRules(['color-contrast'])` 扫描，每组节区可见 + 非空（正扫防空）后零违规；收尾回归锚：禁用挂载行 `.vv-storage-cat-disabled` computed `opacity === '1'`（行级 opacity 弱化文本的缺陷形态一去不返——文本弱化已改 token，见 §3.3） |
| A11Y-17 | 设置中心 + 动态弹层装置（脏态 Esc 确认 / 存储清除确认 / 导入确认含高版本警告 / 导入错误 alertdialog / 主题导入失败 note / JSON 校验错误态——六态顺序铺开、各态先正断言在场再扫） | 六态各跑 A 档（wcag2a+wcag21a）+ AA（color-contrast）双扫描零违规（亮全态）；暗色复扫三代表态（清除确认 / 导入错误 / JSON 错误——alertdialog/警告/note 三类视觉形态各一）；收尾经「未应用的修改」确认条放弃关闭（JSON buffer 态 canApply 真脏） |
| A11Y-18 | en locale（UI 管线切语言 → 重开面板）与 dark 模式（`emulateMedia` + reload） | ① en：设置中心默认组 + 存储组（含禁用行）+ 清除确认弹层（en 文案长度与 zh 不同，换行形态不复用 zh 结论）A 档 + AA 双扫描零违规；② dark：空壳态 + 设置中心默认组 A 档全扫零违规（A11Y-01/04 的 dark 对应态） |

## 3. 验收行为

### 3.1 A11Y-15 暴露并修复的产品缺陷（2026-12-21）

- **缺陷**：字体组「预设网络字体」来源按钮（jsdelivr / unpkg / npmmirror）的 `aria-label` 此前写作 `添加 {name}（来源 {label}）`（en：`Add {name} ({label})`）。axe `label-content-name-mismatch`（wcag21a 档）按词元归属时剥除括号内内容 → 按钮**可见文本** `jsdelivr`/`unpkg`/`npmmirror` 不在可访问名中 → 违规（双 project 同报）。
- **修复**（commit `bf4bf7a4`）：目录文案改为 `从 {label} 添加 {name}`（zh）/`Add {name} from {label}`（en），使可见来源文本作为连续词元包含在可访问名中；源目录 `zh-CN/settings.ts` 与 `en/settings.ts` 同步。
- **回归**：A11Y-15 字体组扫描转绿；预设字体 e2e（FNT-12..14 等按钮定位按可见文本 / 既有断言）同步复核绿。

### 3.2 回归护栏

- A11Y-03/04/05~14 为既有基准；A11Y-15 的九组守恒注记提醒：设置中心十四组 = 已扫 5 + 本用例 9；新增分组时先红的是设置中心组序守恒断言（SC-20/21），人工同步组清单时须同步本域扫描清单。
- 规则集变更（升 AA `color-contrast`）不在本域当前范围，需另行立项；本域零豁免的纪律不得放宽。

## 4. 环境与数据

- **套件**：`apps/web/e2e/b-a11y-axe.spec.ts`；默认套件（vite preview :4173），chromium + mobile 双 project 全跑。
- **扫描实现**：`new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze()`；零 `exclude` / 零 `withRules`。
- **夹具**：markdown 样例（标题/段落/列表/引用/表格）、code 样例为页内文字构造；A11Y-12/13 的失败源走 route mock（S3 清单恒 500 / 节点读取失败，域内副本自备，零外网）；A11Y-15 只操作设置中心本地 UI。
- **与设置中心域的关系**：组态扫描覆盖设置中心渲染面，不重复 SC 域的功能断言；SC 域只管组序/草稿/导入导出/存储/键盘等行为。

### 3.3 A11Y-16 首捕并修复的产品缺陷（2026-12-23）

- **缺陷**：存储「挂载配置」禁用行以**行级 `opacity: 0.5`** 弱化——muted 文本（`--ui-fg-muted`）混底后亮 2.04:1 / 暗 2.43:1（最差 2.04:1），双双 < 4.5 AA（axe `color-contrast` 十四组 × 亮暗全扫首捕；token 配对机检 `contrast.test.ts` 只测 token 直配、测不到 opacity 混底，故漏网）。
- **修复**（`3029a810`）：行级 opacity 去除，文本弱化改走 token（muted 亮 5.25:1 / 暗 6.15:1，与设计系统 §2.3 表同值）；禁用观感由「清除」钮 `[disabled]` 自身 opacity .5（§2.3 disabled 豁免面）承担——符合 ui-design-system §2.4「opacity 弱化禁用于文本——一律 `color: var(--ui-fg-muted)`」既有规则（该行此前即违规态）。类名保留（SC-06 断言锚不动）。
- **回归**：A11Y-16 双模式全组扫描转绿 + computed `opacity === '1'` 锚；SC-06 禁用行断言（class + 清除钮 disabled）不受影响。
- **对比度数字口径（2026-12-23 评审订正）**：本节初稿误记「亮 3.41:1 / 暗 6.17:1」为不可复算值——按 WCAG 公式复算（muted/fg 各自与底色 50% α 混合后取混色对底色比值）：修复前 muted 混底亮 **2.04:1**（#b2b6bb on #ffffff）/ 暗 **2.43:1**（#4c535b on #0d1117，axe 面板上报 2.42 为舍入差），最差 **2.04:1**；fg 混底亮 3.16:1；修复后 muted 亮 5.25:1 / 暗 **6.15:1**（与 ui-design-system §2.3 表同值）。
- **组件等价说明（评审 F2）**：A11Y-17 未逐一扫描的三处动态 note（图标导入失败 note / OVX 安装成功·失败 note）与已扫⑤（主题导入失败 note）同为 `.vv-settings-note` 组件样式（同注释块同 token 面）——组件级对比度由⑤承载，不逐 note 重复布点。
