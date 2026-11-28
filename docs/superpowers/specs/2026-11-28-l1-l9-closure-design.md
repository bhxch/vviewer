# vviewer 遗留收官批：L1–L9 全项清零设计（2026-11-28）

> 本文是「设计稿 §12 留档的九项遗留一次清零」的设计产物，不含实现代码。
> 输入：`/tmp/vviewer-l1-l9-handoff-2026-11-28.md`（移交文档）+ 三路勘察报告（L1 全量枚举 / L2·L4·L7 工具链 / L3·L5·L6·L8·L9 落点，2026-11-28）。
> 基线：仓库 `/share/rw/repo/server/vviewer`，branch `main`，HEAD `afa5d7c`（GitHub + GitLab 已同步），工作树仅 `generated-extensions.ts` 一处预期 M（生成物，永不提交）。
> 单源：九项的原始定义与裁决出处一律以 `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §12 为准；本文只写「§12 之外的增量」与推翻裁决的新决策。
> 所有源码锚在勘察轮实测过；行号以勘察时 HEAD 为准，实施中漂移以 rg 重定位为准。

---

## 1. 背景与范围

### 1.1 上一轮留下了什么

e2e 补强批（b8ae909 / CI 46055680893 全绿）把「修缺陷 + 补缺口」收口，设计稿 §12 留档了九项当时裁决「不做/维持现状」的遗留（L1–L9），移交文档给了批次建议 A–E。九项里 L1（包内中文清零）与 L6（core 错误结构化）是两个大面，其余七项点状。

### 1.2 本轮要做什么

**范围 = 九项全部清零，L6 连实现一起做**（用户拍板，见 §3.1）。

工作量分布（勘察后的实际面）：

| 项 | 性质 | 触及面 |
|---|---|---|
| L6 core 错误结构化 | 跨包 API 变更 | 8 个包 121 处 throw（结构化面 ~105 处）+ core 翻译缝（setCodedErrorText）+ 双端注入与目录键（apps/web·vscode）+ 树面 catch 对接（M39）+ worker 执行面枚举与扩帧（M40）+ 错误卡断言翻转面 |
| L1 包内中文清零 | i18n 化收尾 | 族① vscode label 接线、族③④ 部件文案 setter 化 ~60 处 + 双端目录键、族⑦ console 英文化；族②⑤⑥ 已随 L6 落地 |
| L2 packages CJK 门禁 | lint 硬规则 | eslint.config.js 新块 + lint-selfcheck fixtures 登记 |
| L3 树源行重试按钮 | 新交互件 | FileTree 详情块 + refreshPaths 通道复用 + TSE 新用例 |
| L4 e2e-server 守恒 | CI 工程 | e2e-list-guard 扩无分片形态 + ci.yml + npm script |
| L5 GitLab 匹配面归一 | 产品口径变更 | resolveGitCredential + 落库键形态 + GITX-13/16/17 扩断言 |
| L7 .vv-mm-item 展开视觉 | 纯样式 | MountsManager scoped 块 |
| L8 节点级展开失败常驻面 | 新 UI 交互件 | sourceErrors 键设计扩展 + TreeNodeRow 徽标/详情 + mock 装置 + axe 新扫描态 |
| L9 CDN 档 grammar 进 SW 缓存 | SW 路由扩展 | vite.config.ts 新路由 + SWR-ROUTE-11/12 断言翻转 |

### 1.3 为什么一轮做完、为什么 L6 提到 L1 前面

- **门禁墙钟**：全量 e2e 一轮 ~17 分钟且串行独占，拆轮纯等待翻倍；且 L2 依赖 L1 终态、L1 的族②依赖 L6 形态，断言耦合在同批 spec 文件上，拆轮制造冲突。沿用上批「一轮做完、分阶段串行」的编排纪律。
- **L6 与 L1 族②是同一件事的两面**（本文最重要的编排发现）：勘察确认 packages 内 121 处 `throw new Error(` 中，**seam 注入型 16 处**（`throw new Error(xxxText(...))`，文案来自形态② setter 注入）+ **本地字面量 ~89 处**（几乎全中文）+ console/测试若干。这些错误全部经 `errorMessageOf` 进 `.vv-error-card` detail——正是 L1 族②的中文本体。若按移交文档批次先做 L1（给 89 处套 setter 缝），L6 再把这些缝推翻改成 code+params，等于同批代码两倍功、两轮断言翻转。
  **结论：L6 先行，族②错误 message 直接以结构化形态落地（中文文案只进目录，不再存在于包源码），L1 只收剩下的族。**

### 1.4 编排形态

按用户既定偏好走 dynamic-workflows 工作流编排（writing-plans → SDD → 评审 → e2e → 推送 → CI 全链），脚本骨架参考 `.temp/e2e-gate/defect-closure.dwf.ts`（上批七阶段编排）。本批规模介于上批两倍之下，阶段数六 + 随手一项。

---

## 2. 目标 / 非目标 / 反目标

### 2.1 目标

1. **九项全部清零**，§12 登记表逐项标注终态（修掉 / 翻转裁决落新形态）。
2. **包源码 CJK 字面量清零且加机器门禁**：L1 + L6 落完后，`packages/*/src` 不再含中文字符串字面量，L2 lint 块拦住回归（`\u` 转义形态合法）。
3. **错误上行全程保留结构**：core 抛错不再「抛出时刻拍平成字符串」，常驻错误面与错误卡可按 code+params 翻译；zh 渲染输出零变化（zh 目录值与被替换文案逐字节等价），既有中文锚不翻。
4. **CDN 档 grammar 获得离线缓存**：unpkg/cn/default(env) 三档的 wasm 进 `vv-grammars-` 族缓存，custom 档维持「在线直取」既有边界。
5. **GitLab 凭据匹配面与身份面同权归一**：`gitlab.test` 与 `https://gitlab.test/` 落库、匹配全链一致。
6. **树错误面收口**：源级失败可重试、节点级失败有常驻徽标/详情。
7. **e2e 守恒口径覆盖 e2e-server**：18 spec / 94 用例进守恒体系，规格漂移 CI 即红。

### 2.2 非目标

- **不做 IndexedDB 记录迁移 / 双形态兼容读**（L5 用户拍板：直接上新形态，老 credentialKey 记录失配即作废）。
- **不给 CDN 档加「无离线能力」提示文案**（L9 用户拍板：缺陷被消除，提示失去对象；现有 `swHint`/自定义域文案对 custom 档仍成立，不动）。
- **不做真网 e2e**：L9 的新路由断言用 resolveRoute helper 与本地构建产物验证，不碰现网 unpkg/npmmirror（CI 匿名限速盲区，见记忆 `vviewer-ci-only-defect-lessons`）。
- **不推翻 custom 档「在线直取不入缓存 + hint 提示刷新」边界**（vite.config.ts:825-835 既有拍板，SW 规则构建期定型、运行时输入不可预知）。
- **不动形态②的「直接上屏」句式缝**（27 条 setErrorCardTitle 等——它们不经过 throw 链，已是 i18n 形态）。L6 只收编**经 throw 链**的 16 处 seam。
- **不重构 5 个既有 Error 子类为类层级**：`RemoteComputeError` / `DispatchReadError` / `RegistryError` / `HexSourceRangeError` / `HighlightCanceledError` 保留 instanceof 语义，补挂 code 字段对齐新形态。
- 不动 `generated-extensions.ts` 提交纪律（本地 M 永不提交；干净克隆先跑 `pnpm gen:sources`）。

### 2.3 反目标（做到即失败）

- **不得让 zh 渲染输出有任何变化**：zh 目录值与被替换的中文字面量逐字节等价是铁律，既有 e2e 中文锚（`图表文件过大，已降级显示` 等钉文案）不翻。
- **不得为过 L2 门禁而把中文挪进注释或拼接生成**：门禁拦的是字面量，挪进运行时拼接（`'\u4e2d' + '文'`）是反目标——豁免只走「登记数据值 + `\u` 转义」正道。
- **不得引入恒空/恒真断言**：SWR-ROUTE-11 翻转后仍须保留「custom 档不命中」负对照，防规则写宽。
- **不得让新 CI 段依赖外网**：e2e-server baseline 采集复用既有 `--list` 机制，零新增请求面。
- **不得让 core 包引入 i18n 依赖**：包保持零 i18n 依赖，文案只在 app 目录。

---

## 3. 决策记录

### 3.1 用户已拍板（3 条 + 2 条既有偏好沿用）

| # | 议题 | 裁决 |
|---|---|---|
| 1 | L6 是否本轮实现 | **一并做**（推翻「RFC 设计稿留下一批」的默认路径）→ 大批次，走工作流编排 |
| 2 | L5 是否推翻维持现状（d1） | **推翻，落匹配面归一**；**不做迁移、不做双形态兼容读**——老 IndexedDB 记录的 credentialKey 失配即作废，代价已知情 |
| 3 | L9 是「加提示」还是「进缓存」 | **进缓存，消除缺陷**（推翻 M19 的「不入缓存」现状锚与 §12 L9「加提示」建议；提示文案不加） |
| 沿用 | 批次纪律 | 「都做」一轮做完；评审 C/I/M 全修不设递延档；工作流编排全链 |

### 3.2 本文的裁决（作者判断，可推翻）

延续上批编号，从 M20 起。**每条都标了依据**，推翻任意一条只需回复该条编号。

| # | 议题 | 裁决 | 依据 |
|---|---|---|---|
| **M20** | **L6 与 L1 的批次序** | **L6 先行**，族②错误 message 直接以结构化形态落地 | 见 §1.3：先 L1 后 L6 会对同一批 throw 双倍改造 |
| **M21** | **L6 结构化范围** | **只收「会进 DOM 错误面」的 throw**：族②（~90 处）+ 族⑤（av 视频错误映射 5 档）+ 族⑥（highlight 主题校验 reason 8 处）+ 16 处 seam 注入型；**不收**：启动期断言（registry.ts:5,46,64——加载期 throw，崩 app 属开发期错误，不进 UI 错误面）、纯 console 面（族⑦，改英文缺省不上键）、测试文件 | 勘察给出 DOM 判定：throw 链经 `errorMessageOf`（apps/web errors.ts:53-66）进错误卡 detail，web/vscode 同构；启动期/console 不经该链。全量 121 处一刀切会把开发期断言也目录化，键面虚胖 |
| **M22** | **L6 的形态与基建落点** | **per-package 自持码清单**：每包导出 `X_ERROR_CODES = [...] as const` + `isXxxError` 运行时收窄 + 裸 `new Error` 挂 `code`/`params` 字段（gitWorker `codedError` 形态，三行构造器包内自持）；**不建跨包错误基建包**。**翻译缝在 core**（builder check 订正：`errorMessageOf` 定义在 `packages/vviewer-core/src/dispatch/errors.ts:55`，不在 apps/web——勘察报告路径锚有误；`showErrorCard` 同在 core）：core 新增注入缝 `setCodedErrorText((code, params) => string \| undefined)`，`errorMessageOf` 内消费——`e.code` 存在 → 缝求值（键缺/缝未注入回落 `e.message`，无 code 原样）；**双端各自注入**：apps/web 注 `tLoose('errors.<domain>.<code>', params)`，vscode 注自有目录同键——vscode 侧 ~90+ 键随阶段一一起落，否则 vscode 错误卡两 locale 都裸显 code | gitWorker 范式先例证明 per-domain 白名单 + satisfies 锁足够；翻译缝走 core 注入形态与既有 43 条 `setXxxText` 缝同构（core 零 i18n 依赖靠 app 注入），是反目标「core 零 i18n 依赖」下唯一可行形态 |
| **M23** | **L6 的 seam 处置** | **经 throw 链的 16 处 seam 废除**（directGit 10、image 2、directS3 2、av 1、directDav 1），throw 点改 `codedError(code, params)`；对应 setter、双端注入装配行（viewer.ts:106-166 / mountsSync.ts:79-105 / assemble.ts 对应段）与目录键同步清理；**直接上屏的 27 条缝保留**；zh 目录值 = 原 seam 注入的中文串（逐字节等价） | 勘察分族：形态② 43 条缝中只有 16 处产出进 throw 链；废除废缝防「 setter 与 code 双通道并存」的漂移源 |
| **M24** | **L6 目录键域规划** | 新键落 **apps/web catalogs 的 `errors` 域**（`errors.<domain>.<code>`，domain ≈ 包名短横线形态：`git` / `s3` / `dav` / `hex` / `block-stream` / `zip` / `highlight` / `media` / …）；vscode 侧落自有 `errors` 域同键；en 键集 == zh 键集由既有聚合机检锁（catalogs.aggregate.test.ts 五断言 / vscode i18n.test.ts 四断言） | 机检双锁已成体系，无需新机制；domain 前缀与包对应关系写进域文档防键面发散 |
| **M25** | **L1 族③④形态** | **扩形态②**：per-部件 UiTexts 对象/setter 缝 + 包内英文缺省 + 双端注入目录值；hex/pdf/xlsx/pptx/jsonl/lightbox/markdown 组件各立一条注入口；「渲染/源码」类切换钮走**「稳定标识 + app 侧派生」**范式（`setDegradedCardDetailText` 的 mode 先例，code/index.ts:246-257——html.ts:123 已传 `'source'` 稳定标识） | 形态②已验证且机检锁齐备；族③部件文案 ~50 处全量键化是机械面；稳定标识范式已有仓内先例，防「包内硬编码显示词」复发 |
| **M26** | **L1 族④接线** | **双端注入 `PipelineUiTexts`**：注入口（pipeline.ts:83-88 DEFAULT_UI_TEXTS + ctx.ui 覆盖）已存在，apps/web 与 vscode 各自装配目录值，zh 逐字节等价 | 「有缝未接线」的现成案例，纯接线工作量 |
| **M27** | **L1 族① vscode 补齐** | **vscode 侧接 `withLocalizedLabel`** + catalogs 补 `viewer.renderer.*` 9 键（zh 值与包内缺省逐字节等价） | 勘察发现双端不对称：vscode renderers.ts:44 直接 install 未包装，en locale 下 `Open as {label}` 代入中文 label——42a50e7 在 web 侧修掉的混排扩展侧仍在 |
| **M28** | **L1 族⑦ console 处置** | **改英文缺省，不上键**：console.debug/warn 里的中文字面量改英文（约 12 处），不做 i18n | console 不进 DOM，键化是虚胖；但 L2 门禁拦所有 CJK 字面量（含 console 调用实参），必须清 |
| **M29** | **L2 策略与位置** | **L1+L6 落完后拦 packages 全量**：eslint.config.js 新块 `files: ['packages/*/src/**/*.{ts,svelte}']`（packages 无 .svelte，勘察证实——仍写 glob 以防将来），`no-restricted-syntax` 复用块 A 的 `cjkLiteral`/`cjkTemplateElement` selector（TS 面匹配 `raw`，`\u` 转义天然豁免）；**豁免清单登记**：确属数据值的字面量（如需保留的中文测试期望值）以行级 disable + 登记注释走正道；lint-selfcheck 加「packages 面 fixture 必命中 + 合法面不误伤」双件 | 块 A 先例（eslint.config.js:268-291）形态直接复用；「拦全部」在 L1/L6 终态后才可行，故必须排后；lint-selfcheck 同步是 frontend-conventions §3.5 硬要求（规则被顶掉时静默即防线上洞）。packages 块纯 ts 不涉 `.svelte`，runesOptOut 覆盖纪律不触发，但新块仍按「no-restricted-syntax 后块整体覆盖前块」纪律独立成块 |
| **M30** | **L3 重试通道** | **复用 refreshPaths → treeKey → `{#key}` 整树重建**：重试按钮调 `tabStore.refreshPaths(storeId)`（TabBarMenu「刷新当前文件」同源通道，AppShell.svelte:888-890 公式 → :1567 `{#key}`），effect 重跑成功即 `clearSourceError`（清除策略零改动）；**不扩 TreeStore 接口**；按钮落 FileTree.svelte:202-208 详情块 actions 区（「复制」旁） | 勘察确认「源自身 500→200 不触发 effect 重跑」是缺口本体，而 treeKey 通道已完整覆盖「重跑 + 成功自动清」；扩 `reload?()` 接口要动 core API 与所有 store 实现，收益为零。整树重建副作用 = 展开态重置，与「刷新当前文件」行为一致，可接受 |
| **M31** | **L8 键设计** | **sourceErrors 键统一改复合形态**：存储键 `${storeId}\u0000${path}`，值加 `path: string` 字段；**源级 path 为空串**，导出 helper `sourceErrorOf(storeId)` / `nodeErrorOf(storeId, path)` 封装判据；既有消费面（FileTree 徽标/详情、清除通道）改走 helper | 勘察确认现状键=裸 storeId（sourceErrors.svelte.ts:46-61）；节点级键是 storeId+path，双层 Record 或裸拼接都有歧义面，统一复合键 + helper 让两类错误共享一套写/清/判据通道；`\u0000` 分隔防 storeId/path 自身含分隔符歧义（path 以 `/` 开头恒非空串形态，源级空串无碰撞） |
| **M32** | **L8 装置与用例落域** | mock 装置复用 b-mounts-direct-stores.spec.ts 的回调式 mockS3/mockDav（按 `prefix` 分流先例 MMX-06:844），新编「根 200 可列 + 子目录 list 500」形态；**用例落 TSE 域**（b-source-error-surface.spec.ts 扩），编号续 TSE；axe 新增「节点详情展开」扫描态 | 装置能力在（任意 status 可编排）只缺编排；错误面用例聚 TSE 域符合域划分（MMX 是挂载管理域） |
| **M33** | **L4 守恒扩展** | **guard 扩无分片形态**：`SHARD_COUNT = 4` 唯一定义旁增加「single-config 模式」（baseline `{shardCount:1, total, shards:{solo:...}}`），`baseline`/`check` 子命令按 config 类型选择；ci.yml e2e-server 段加 baseline 采集 + check 两步；顺手补根 script `test:e2e-server`（现状无 npm script，唯一入口是 CI 命令 ci.yml:666）；口径 = 18 spec / 94 用例（`--list` 实测，token 计数不可混用——85e349b 教训） | `--list` 命令形态写死在 ci.yml（不在 mjs），故动 ci.yml 是必经面 → workflow schema 检查必跑；npm script 补齐让本地可跑齐 CI 同款命令 |
| **M34** | **L5 归一形态** | **`gitlabHostNormalize` 泛化为 `normalizeGitHost`**（trim → 补 https → 剥尾斜杠，逻辑不变），应用到：① 匹配面 `resolveGitCredential`（mountsSync.ts:463-472）对输入 host 与记录 host 双侧归一后比对；② 凭据落库键 `gitcred:<host>:<owner>` 与 `DirectMountRecord.credentialKey` 统一落归一形态；③ storeId/工厂 hash 输入（现 gitlabHostNormalize 三消费点）改调新名；`:460-461` docstring 同步改写为「归一全链同权」 | 身份面（directGit.ts:360-366）与匹配面同逻辑不同名是漂移源；泛化一处消除三消费点重复。**不做兼容读**（用户拍板）——老记录失配即作废，GITX-13/16/17 三用例扩展「归一形态命中」断言面（`https://gitlab.test` 与 `gitlab.test` 双表单命中同一凭据） |
| **M35** | **L9 路由形态** | **锚 host 的 RegExpRoute，CacheFirst，共享 `vv-grammars-${BUILD_REVISION}`**：新增三条——① `^https://unpkg\.com/...` unpkg 档；② `^https://registry\.npmmirror\.com/...` cn 档（现网 403 白名单申请中，路由照写不误伤）；③ default 档 env 镜像（`VV_GRAMMAR_CDN` 构建期 define 非空时生成，foreign :77 先例形态）；正则 path 段带 `/grammars/` + `.wasm` 判别防 host 内他包流量误收；规则置于 foreign 直链同区，注意与 vv-cdn-engines 通配的先匹配先赢序（unpkg/npmmirror 不在该 pattern 的 jsdelivr 域内，无冲突）；custom 档不写路由（既有边界）；正则具体形态以 `resolveGrammarCdnBases`（cdnProfiles.ts:101-115）实测 URL 为准 | 跨域锚 host 先例目录三条（CDN_ENGINES_PATTERN :60-64 / foreign 直链 :837 / env 镜像 :77）；cacheName 共享同族让既有清理逻辑（:233）零改动；unpkg/cn 档是 **latest 重定向形态**（不带 @version）——CacheFirst 有 latest 漂移风险，**接受**：BUILD_REVISION 换构建即换 cacheName 清旧缓存，漂移窗口以构建轮换为限，写进路由注释 |
| **M36** | **L9 断言翻转面** | SWR-ROUTE-11 翻转：unpkg/cn 两组字面 URL 从「resolveRoute 为 null（不入任何缓存）」改为「命中 `vv-grammars-` 族」；**保留**「custom 档 URL 不命中」负对照（可并入 SWR-ROUTE-12 的对照组）；helper（sw-route-helpers.ts）的 workbox 语义注释不动（语义没变，是路由形态变了）；CDPX-13 断言不动（现文案「自定义域资源在线直取、不进入离线缓存」对 custom 档仍成立，勘察核实 zh-CN/settings.ts:502） | 勘察定位 SWR-ROUTE-11 在 b-sw-runtime-cache.spec.ts:721-765（:739-743 两组跨域字面 URL + 「遗留 L9」注释）；负对照防规则写宽成「unpkg 全站缓存」 |
| **M37** | **L7 视觉微调方向** | 展开详情块（MountsManager.svelte:1160-1171）与行内探测段（:757-762）观感协调：详情块 margin/padding 收敛到与 item 行内 rhythm 一致（`--vv-sp-*` 已令牌化，只调值组合），danger 边框保留（探测失败语义不变）；**不锁像素值**，实施时以截图对照调 | 交接定义「纯外观、无断言依赖」；现有 `flex-wrap: wrap` + `flex: 0 0 100%` 布局骨架不动（M18 既有裁决） |
| **M38** | **L1/L6 期间 en 目录的翻译源** | 族②结构化与族③ setter 化的 en 目录值，由实施 agent 按 zh 值直译英写（本仓无专业译员环节），`en 键集 == zh 键集` 机检锁齐即可 | 既有 43 条缝的 en 值同为实施直译先例；机检锁占位符集合相等，质量风险仅文案可读性 |
| **M39** | **树面 catch 的结构化对接** | **(builder check 产出) 树面两个 catch 同步走翻译缝**：`FileTree.svelte:71` 与 `TreeNodeRow.svelte:62` 改为经 `setCodedErrorText` 缝求值后再存/再显（TSE 留痕 message 存**求值后译文**，值域维持 string、语义明确化）；树相关 core throw 保留在 M21 结构化面内 | 剔出结构化面（备选 b）会让树面 zh 输出从中文变英文缺省串——违反反目标「zh 渲染零变化」且 TSE-02 翻红；走缝保 TSE 锚字节等价，阶段四的 M31 改造不翻阶段一断言 |
| **M40** | **worker 执行面的扩帧判据** | **(builder check 产出) 以「进 DOM 错误面」为唯一判据，实施时枚举定**：worker 通道错误帧现状 `error: string` 拍平、结构化克隆丢自定义字段——抽查 ~85 处中文 throw 绝大多数在主线程，worker 面预计极小；实施时逐条枚举 worker 执行面 throw，进 DOM 错误面的**扩帧纳入本轮**（gitWorker `code?/params?` 显式帧先例 gitClient.ts:112-122，不递延），不进 DOM 的按 M21 剔除并钉域文档 | gitWorker 范式本就含显式错误帧半边（M22 初稿漏引）；「进 DOM 面」判据与 M21 一致，避免范围虚胖也避免漏交付 |
| **M41** | **L9 离线活体用例的装置自适应** | **(builder check 产出) 验收④装置按实测自适应**：先实测 Playwright `context.route` 能否拦截/fulfill SW 发起的请求（L9 落地后首载由 SW 发起，页面级 route 拦不到——现状 `serviceWorkers: 'block'` 形态不再适用）；可行则活体离线用例照写；不可行退**准活体口径**：断言 `vv-grammars-` 缓存含该 wasm + SWR-ROUTE 产物层路由在位 + helper 语义镜像 workbox——三段合起来等价证明离线能力，不算验收削减 | 真网不可碰是硬约束，unpkg.com 无法指向本地伺服；(a)→(c) 都零外网依赖；(c) 的等价性论证写进用例注释 |

### 3.3 移交文档的出入订正

| # | 移交文档表述 | 勘察实测 | 处理 |
|---|---|---|---|
| 1 | L3 前置「要么扩接口要么销毁重建 store」 | `tabStore.refreshPaths` → treeKey 公式 → `{#key}` 整树重建通道已存在且成功自动清错误，无需二选一的重量方案 | M30 采用轻量通道 |
| 2 | L1 建议先清存量再加门禁（L1→L2 序） | 成立，但缺了 L6 依赖：族②清理的正确形态是结构化而非 setter 化 | M20 批次重排为 L6→L1→L2 |
| 3 | L9 建议加提示文案（半天） | 技术障碍（index===0）只约束 RegExpRoute 正则形态，仓内三条锚 host 先例证明跨域可入缓存；且 unpkg 档 latest 漂移有 BUILD_REVISION 轮换兜底 | 用户拍板改「进缓存」，M35/M36 |
| 4 | L4 口径「18 spec / 94 用例」 | 勘察证实（--list 实跑口径）；且 guard 的分片定义/命令形态实际在 ci.yml，扩展面比移交文档预估多一处 | M33 采纳并扩 |
| 5 | L5 受影响面「resolveGitCredential + credentialKey」 | 实测匹配面 docstring（mountsSync.ts:460-461）明写「不预归一」是 Errata ⑨ 钉法——改它还要同步改写这段设计注释 | M34 纳入 |
| 6 | 勘察报告「errorMessageOf 在 apps/web errors.ts:53-66」「错误卡渲染链 web/vscode 同构」 | builder check 实核：`errorMessageOf`/`showErrorCard` 均在 core（dispatch/errors.ts:55、errorRenderer.ts:162），apps/web 无此函数，vscode 无错误卡链只经 setter 注入——本文 M21/M22 初稿路径锚与「vscode 自动生效」表述随勘误订正 | M22 已按 core 注入缝形态重写；§1.2 工作量分布的 L6 触及面补 worker 帧枚举面（M40） |
| 7 | 勘察结论「throw 链全部经 errorMessageOf 进错误卡 detail」 | 树面两个 catch（FileTree.svelte:71 / TreeNodeRow.svelte:62）直接 `err.message` 不经该链，喂 TSE 常驻留痕与节点提示——结构化后此处会裸显 code | M39 树面 catch 同步走翻译缝 |
| 8 | 「重试按钮调 `tabStore.refreshPaths(storeId)`」 | builder check 实核 `refreshPaths` 实为 `(storeId, paths)` 双参——按源现路径传参 | §5.4 已订正 |

---

## 4. 阶段编排

六阶段串行，每阶段独立门禁 + 原子提交；L7 为随手项挂阶段六。**阶段序不可调换的依赖**：L2 依赖 L1+L6 终态（M29）；L1 族②依赖 L6 形态（M20）；L3/L8 共享 sourceErrors 状态域改造，合并一阶段。

| 阶段 | 内容 | 关键产出 | 本阶段门禁 |
|---|---|---|---|
| 一 | **L6 core 错误结构化** | core 各包码清单 + codedError 构造器；~105 处 throw 改造；16 处 throw 链 seam 废除 + 注入装配清理；errorMessageOf 升级；双端 errors 域目录键；5 个 Error 子类补 code；族⑤⑥一并落 | lint + typecheck + vitest（机检断言）+ 定向 e2e（错误卡面） |
| 二 | **L1 包内中文清零** | 族① vscode label 接线；族③④ setter 化 + 双端目录注入；族⑦ console 英文化；I18N-06/07/08 扫描面扩到本轮 i18n 化的面 | 同上 + `pnpm vitest run apps/web/src/lib/i18n/` 机检 + 定向 e2e（hex/pdf/jsonl 面 + I18N 域） |
| 三 | **L2 packages CJK 门禁** | eslint 新块 + lint-selfcheck fixtures 双件 + 全量包扫描清零核验 | lint-selfcheck 测试 + 全量 lint（拦截面生效验证） |
| 四 | **L3+L8 树错误面** | sourceErrors 复合键改造 + helper；FileTree 重试按钮；TreeNodeRow 徽标/详情；S3/DAV 子目录失败 mock；TSE 用例 + axe 扫描态 | lint + typecheck + vitest + 定向 e2e（TSE/MMX 域）+ axe |
| 五 | **L4 e2e-server 守恒** | guard single-config 模式 + 单测；ci.yml baseline/check 段；npm script | guard 单测 + check-workflow-schema + 全量 lint |
| 六 | **L5 + L9 + L7（随手）** | normalizeGitHost 泛化 + 匹配面归一 + GITX 扩断言；SW 三条新路由 + SWR-ROUTE-11/12 翻转；MountsManager 展开态样式微调 | lint + typecheck + vitest + 定向 e2e（GITX/SWR/CDPX 域） |

收口（全阶段完成后）：§6 全链门禁实跑 → `push` → `gh run watch` 盯到绿。域文档（`docs/e2e/*`）与 `docs/e2e/README.md` 索引、语义组件登记（若新增交互组件——L3 重试按钮、L8 节点详情块须先登记 semantic-components.md 再使用，frontend-conventions 纪律）、i18n 目录键随各阶段同步。

---

## 5. 九项设计要点

### 5.1 L6 core 错误结构化（阶段一，最大面）

**目标形态**（每包自持，gitWorker 范式移植）：

```ts
// 每包尾部：码清单 + 收窄守卫 + 构造器（三行模板，不引跨包基建）
export const ZIP_ERROR_CODES = ['zip-encrypted', 'zip-format-unknown', 'zip-oversize', ...] as const;
export type ZipErrorCode = (typeof ZIP_ERROR_CODES)[number];
export function isZipErrorCode(v: unknown): v is ZipErrorCode { ... }
function zipError(code: ZipErrorCode, params?: Record<string, string | number>): Error {
  const e = new Error(`${code}`);  // message 兜底 = code，供无码路径降级
  (e as any).code = code; (e as any).params = params; return e;
}
```

- **上行链不变，翻译缝在 core**：throw → 消费点 catch → `errorMessageOf`（core dispatch/errors.ts:55，经 `setCodedErrorText` 缝求值，M22）→ 错误卡 `{message}` 槽。有 code 时上屏译文 = 目录键 `errors.<domain>.<code>` 的当前 locale 值；`params` 序列化规则（string/number only，与结构化克隆兼容）沿用 gitWorker 纪律。**双端注入装配**：apps/web 与 vscode 的缝注入各随其既有 setter 注入区落位。
- **树面消费点同步升级（M39）**：`FileTree.svelte:71` 与 `TreeNodeRow.svelte:62` 两个 catch 不经 `errorMessageOf`（直接 `err.message` 喂 `tree.src.loadFailed` / `tree.node.loadFailed` 的 `{message}` 槽）——阶段一同步改为经翻译缝求值后再存/再显，否则树面 core throw（tree/remote、singleFile、localFs、directS3/Dav/Git 的读失败）会渲染裸 code，zh 输出变化违反反目标、TSE-02「详情含原始错误 message」断言阶段一即翻红。
- **worker 执行面枚举（M40）**：结构化克隆丢自定义字段，worker 通道错误帧现状全是 `error: string` 拍平（binary.worker.ts:133,179、highlight worker.ts:39,119 等）；gitWorker 范式的 `code?/params?` 显式错误帧（gitClient.ts:112-122）是它的另一半。阶段一实施时重新枚举 worker 执行面的 throw：**进 DOM 错误面的**扩帧纳入本轮（GitWorkerOut 形态先例已在，不递延）；不进 DOM 的按 M21 剔除原则处理并钉域文档。抽查显示 ~85 处中文 throw 绝大多数在主线程，worker 面预计很小。
- **5 个 Error 子类**：保留类定义与 instanceof 消费，构造体内补挂 `code`/`params`（码进各包清单）。
- **改造面**：勘察分族清单的族② ~90 处 + 族⑤ 5 档（`videoErrorMessage` 的 MEDIA_ERR 映射改码档）+ 族⑥ 8 处 + seam 注入型 16 处（废除缝，throw 点直接 `codedError`）。每处中文串拆「骨架 → 目录值（zh 逐字节等价，插值 → `{param}` 占位）+ 变量 → params」。
- **vscode 侧**：错误卡渲染链在 core，vscode 只经 setter 注入文案——`setCodedErrorText` 缝的注入装配与 catalogs `errors` 域键（~90+）随阶段一在 vscode 侧一并落（en==zh 键集机检已有），不做则 vscode 两 locale 裸显 code。
- **断言面**：错误卡文案的既有 e2e 中文锚**不翻**（zh 目录值逐字节等价保证）；en 侧负断言面（I18N-06/07/08 的 en 无汉字扫描）在本阶段只翻 seam 废除涉及的面，扫描面扩展放阶段二统一做。

**验收**：① 任选 5 个域抽查：构造失败态 → 错误卡 detail 显示 zh 译文与改造前逐字节一致；② en locale 下同面无汉字；③ `grep -rn '\p{Han}' packages/*/src` 在 throw/message 产出位清零（注释与族⑦除外——族⑦阶段二清）；④ vitest 全量绿。

### 5.2 L1 包内中文清零（阶段二）

- **族① label**：vscode `renderers.ts:44` 改 `registry.install(withLocalizedLabel(renderer))`（从 apps/web/src/lib/rendererLabels.ts 复制该机制到 vscode 侧——vscode 不 import apps/web，机制体 ~20 行自带），catalogs 补 `viewer.renderer.*` 9 键。包内 9 处 label 字面量**保留**为缺省（依赖方向不反转，M1 既有裁决口径）——L2 门禁对这 9 处**行级豁免登记**（数据缺省值）。
- **族③ 部件文案**（hex 面板 ~30 处、pdf 工具条 6、xlsx 4、pptx 3、html/diagram 切换钮 4、jsonl 卡 ~11、code 视图 ~8、lightbox 6、sanitize 1）：per-部件 UiTexts 缝。切钮走稳定标识范式（M25）——如 hex 面板注入口 `setHexUiTexts(partial getter 对象)`，包内缺省英文，apps/web 注 `t('hex.*')`、vscode 注自有键。
- **族④ markdown**：双端装配 `PipelineUiTexts`（copy 族 6 键 + kroki/official 错误函数 2 + enrich 3 + export TOC 1）。
- **族⑦ console**：~12 处中文改英文缺省。
- **扫描面扩展**：I18N-06/07/08 的 en 无汉字扫描面扩到本轮新 i18n 化的 DOM 面（hex 面板、pdf 工具条、jsonl 卡、lightbox——以实际上屏容器为准，防恒红：包内部件在错误卡外的容器也要进扫描面）。
- **验收**：`rg '\p{Han}' packages/*/src --type ts`（剥注释/测试）仅剩族① 9 处 label 缺省（行级豁免登记）；`pnpm vitest run` 机检双锁绿；I18N 域 e2e 绿。

### 5.3 L2 packages CJK 门禁（阶段三）

按 M29 落块 + fixtures。验收：① 故意在 packages 源码插入中文字面量 → lint 红（fixture 覆盖）；② lint-selfcheck 全绿；③ 全量 `pnpm run lint` 绿；④ git 历史里 §12 L1 行的登记项打终态标注（本轮收口 commit）。

### 5.4 L3 树源行重试按钮（阶段四前半）

- FileTree 详情块 actions 区加「重试」按钮（语义登记 → `tree.src.retry` 键），点击 = `tabStore.refreshPaths(storeId, paths)`（双参，按源现路径传；TabBarMenu「刷新当前文件」同源通道）；effect 重跑成功路径自动 `clearSourceError`（既有 :64），失败路径 `setSourceError` 覆盖旧留痕（既有 :70-76，含 cleanup 竞态防护）。
- TSE 域加用例：「注入根列表 500 → 徽标 + 详情展开 → mock 转 200 → 点重试 → 徽标消失 + 树可列」。axe：详情块结构不动，扫描态无新增。
- 展开态 `detailOpen` 语义核实：重试失败覆盖留痕时 `at` 更新，详情保持展开（现形态记录留痕时刻，天然成立）。

### 5.5 L8 节点级展开失败常驻面（阶段四后半）

- **状态域**：M31 复合键改造；值域 `{storeId, path, label, message, at}`（message 在阶段六后可选升级为 code+params——本阶段维持 string，与源级一致；结构化穿透节点级留 L6 后续，不属本轮硬目标）。
- **TreeNodeRow**：catch（:57-64）改双写——`showStatusNotice`（既有 4s 通道保留）+ `setNodeError`；节点行内渲染徽标 button（复用源级徽标形态）+ `.vv-error-card--inline` 详情块（复用 FileTree 详情块结构，`aria-expanded/controls` 同款）；`expanded` 回滚保留。
- **清除通道**：FileTree 的源 effect 重跑清理（:52-53 untrack 遍历）扩节点键（前缀 storeId 匹配）；节点重试成功（子目录 list 200）清该节点键。**节点级重试按钮不做**（只做常驻留痕；重试 = 折叠后重新展开，天然重触发——在用例注释里钉明）。
- **装置 + 用例**：M32。用例：「根可列 → 展开子目录 → mock 500 → 节点行徽标 + 详情 + notice → mock 转 200 → 重新展开 → 徽标消失」；axe 新扫描态「节点详情展开」。

### 5.6 L4 e2e-server 守恒（阶段五）

M33。验收：① 本地实跑 `test:e2e-server` 产 `--list` → guard baseline → guard check 全绿（94 用例锚定）；② ci.yml 改动过 check-workflow-schema；③ 演练漂移：临时加一条空 spec → check 红（验证守恒面真咬合，演练后还原）。

### 5.7 L5 GitLab 匹配面归一（阶段六）

M34。落库键与匹配键双面归一，GITX-13/16/17 扩断言：「`gitlab.test` 与 `https://gitlab.test/` 两表单落库 → 同一凭据命中」（GITX-17 的 mountRow count 1 断言面自然覆盖，扩凭据命中断言）；新增「老形态记录失配」行为用例（钉作废语义，防后来者当成 bug）。`gitTokenOf` 读链（:494-498）不经匹配面，核实不受影响。

### 5.8 L9 CDN 档 grammar 进 SW 缓存（阶段六）

M35/M36。验收：① SWR-ROUTE-11 翻转绿（unpkg/cn 命中 vv-grammars- 族）；② SWR-ROUTE-12 保留 custom 不命中负对照绿；③ build:e2e 产物 SW 里新路由在位（产物层断言沿用 SWR 域装置）；④ 离线能力用例按 M41 装置自适应——实测 context.route 可拦 SW 请求则写活体用例（首载 → 断网 → 二次渲染成功），否则落准活体口径（缓存含 wasm + 产物层路由在位 + helper 语义镜像，等价性论证进用例注释）；两条路径均零外网依赖。

### 5.9 L7 .vv-mm-item 展开视觉（随手，挂阶段六）

M37。无断言依赖，截图对照微调；semantic-components.md 无新条目（纯样式）。

---

## 6. 验证与收口清单（沿用移交文档 §2，全部实跑）

```bash
pnpm run lint && pnpm run typecheck          # 静态门禁
pnpm vitest run                              # 全量 vitest（226 files；改 eslint 后必跑 lint-selfcheck）
pnpm --filter web build:e2e                  # 禁裸 build
node .temp/e2e-gate/run.mjs --label <L> --no-build   # 定向 / 全量 e2e（串行纪律）
node tools/check-workflow-schema/check-workflow-schema.mjs  # 阶段五必跑
node tools/check-e2e-surfaces.mjs            # 动消费面必跑
node tools/e2e-scenario-id-guard.mjs check   # 动 spec 必跑
node tools/check-build-panic-msg.mjs         # 动 build.rs 必跑（本批预计不触发）
```

推送 `push` → `gh run list --json databaseId,headSha,status,conclusion` 按 headSha 找 CI run（同次推送有 pages-build-deployment 别认错）→ `gh run watch <id> --exit-status` 盯到绿；失败读 `--log-failed` 定位。提交纪律：原子化 + Angular 规范 + 中间态及时 commit；生成物/构建产物不提交；`generated-extensions.ts` 的本地 M 永不提交。

---

## 7. 风险与坑

| # | 风险 | 缓解 |
|---|---|---|
| 1 | L6 改造量大（~105 处），错误卡 zh 锚翻红的连带面广 | zh 目录值逐字节等价纪律 + 每包改造后跑该包定向 e2e（错误卡面）；阶段一结束跑全量 e2e 一次兜底 |
| 2 | seam 废除漏清理注入装配 → 启动期 null 注入崩溃 | 废除 setter 时同步 rg 全仓调用点（双端装配 + 单测 InjectedSeams 断言面） |
| 3 | L9 unpkg 档 latest 漂移 | BUILD_REVISION cacheName 轮换兜底（M35 已写明接受理由）；SWR 域用例注释钉语义 |
| 4 | L5 老记录失配被当 bug 报 | GITX 域加「失配即作废」行为用例钉语义（5.7） |
| 5 | L8 复合键改造破既有 TSE 断言 | 源级行为零变化（helper 封装判据），TSE 既有用例只验 UI 行为不验键形态，预计不翻；翻则以 UI 行为为准修订 |
| 6 | e2e-server baseline 段引入 CI-only 缺陷 | workflow schema 检查 + 演练漂移（5.6）+ 不新增请求面 |
| 7 | 门禁串行被并行任务打破 | 工作流脚本内 e2e 门禁步骤全局串行（4173 端口 + 构建目录独占，记忆 `vviewer-e2e-local-gate`） |
| 8 | L2 拦截误伤生成物 | `generated-extensions.ts` 是生成物且不入库（在库恒占位）——占位内容核实无 CJK 字面量；若生成器将来产出中文（如描述字段），豁免走「生成器输出数据值」登记，不敞开文件级豁免 |

---

## 8. 拍板遗留

无。§3.1 三条用户拍板 + §3.2 廿二条本文裁决（M20–M41，其中 M39–M41 为 builder check 产出的自裁项）已覆盖动工前全部决策点；builder check 四问全部归置为已答/自裁，无新增须拍板项。
