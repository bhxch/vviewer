# QuickOpen 多源扫描域（QO-01..05；富化第三轮）

## 1. 范围与来源

2026-10-13 报告 §6.2 WSX 行缺口：「QuickOpen Ctrl+P 多源扩域（设计承诺扫描全部源、
结果带源名前缀）无 e2e」。多源 = workspace 多根来源扫描（`quickOpen.ts` 按源序串行
DFS、跨源全局 maxFiles=5000、排除规则跨源；结果行带「源名 / path」前缀、按 storeId
定位来源打开）。单测已全钉（`quickOpen.test.ts` 双源拼接/跨源排除/maxFiles/空来源），
本域补端到端；maxFiles 上限由单测承载，e2e 不重复布点。

**QO-05 补失败降级面**（BUG-27 单目录降级链的端到端侧）：直连族源（GitHub 直连挂载）
列举失败 → 面板状态行透出 `quickopen.status.partial`（`{count}` 槽被实数替换），其
message 槽承载 `quickopen.warn.listFailed` 模板的**译文**（底层码 `errors.git.*` 经
`quickOpen.ts` 的 `codedMessageOf` 求值——裸码不上屏）。QO-01..04 全是成功路径
（QO-04 锚空来源），直连族失败文案零覆盖。

**D5 排除语义单源化（2026-12-23，2026-12-22 残余收口 spec §6.1）**：排除判定自本批
起收编共享模块 `apps/web/src/lib/excludeMatch.ts`（`isExcludedName`——`excludedName`
改为委托再导出，导出名与行为零变化）；文件树（`FileTree`/`TreeNodeRow`）、QuickOpen
与全局搜索三入口同一事实源，全局搜索自此消费排除设置（本地剪枝 + 远程
`/api/search` `exclude` 字段 + 客户端事后过滤）。三入口一致性的端到端场景落在
`docs/e2e/compute-global-search.md` CMP-14（本地）与 CMP-15（远程），本域 QO-03
的 QuickOpen 侧断言不变。

### 1.1 链路源码锚

| 语义 | 锚 |
| --- | --- |
| 扫描告警缝（per-dir catch → `codedMessageOf` → warn 模板；失败子树跳过、兄弟层与其余来源继续） | `apps/web/src/lib/quickOpen.ts:50-60` |
| 码 → 文案求值（`errors.<code>` 目录值；键缺回落 message 链） | `apps/web/src/lib/codedErrors.ts:18-28` |
| 面板状态行（warns 非空 → partial 模板，`{count}` = warns.length、message = warns[0]） | `apps/web/src/lib/QuickOpenPanel.svelte:52-64` |
| 文案键（partial / listFailed 模板字面） | `apps/web/src/lib/i18n/catalogs/zh-CN/quickopen.ts:18`、`apps/web/src/lib/i18n/catalogs/zh-CN/quickopen.ts:23` |
| 码目录值（`errors.git.rate-limited-github` 译文） | `apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts:163` |
| 直连族限速码 throw 点（403 且 `x-ratelimit-remaining===0` → 限速优先于认证/404/httpFailed） | `packages/vviewer-core/src/tree/directGit.ts:188-195` |

## 2. 场景清单

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| QO-01 | 本地注入源（2 文件）+ remote 单根假服务（1 文件）并存 | Ctrl+P 开面板，无过滤词 | 结果行同时含两源文件；行带「源名 / path」前缀（`.vv-quickopen-path`） |
| QO-02 | 同上 | 过滤词命中 remote 文件 → Enter | 打开的 tab 数据落 remote store（内容断言 `marker-42`） |
| QO-03 | localStorage 预写 `vviewer:settings.excludedPatterns=['secret.txt']`（addInitScript 先于首次导航） | Ctrl+P | 命中排除的两源同名文件均不出现；其余文件在 |
| QO-04 | 本地空目录来源 + remote 1 文件 | Ctrl+P | 空来源不拖垮扫描：remote 结果在、无错误态 |
| QO-05 | 本地源（1 文件）+ GitHub 直连挂载源（`api.github.com` 恒 403 + `x-ratelimit-remaining: 0` → 该源列举失败） | Ctrl+P 开面板 | 状态行透出失败告警面：partial 模板译文「部分目录无法列出（1 个已跳过）：目录 e2e github 列举失败：GitHub API 限速：额度已用尽…」；`{count}`/`{path}`/`{message}` 三槽均被实数/实值替换（无 `{count}` 字面）；裸码 `git.rate-limited-github` 与目录键 `errors.git.rate-limited-github` 均不上屏；失败源不拖累其余来源（本地源文件照常列出） |

## 3. 装置

本地源走 `__vvOpenDirImpl` 注入（t-shell 同款，label 决定 `localfiles:<label>` storeId）；
remote 走共享单根假服务 `fake-file-server`（审计 R1 M-2 下沉，filetree-src-remove
同款；`/api/health`+`/api/ticket`+`/api/events`(SSE 挂起)+`/api/tree`+`/api/file`）。
连接表单沿 `getByLabel('服务器地址')` + 「连接」按钮（t-srv 同款）。
键盘直注前置断言：面板输入框自动聚焦（`.vv-quickopen-input` toBeFocused）——
typing 依赖该焦点（实跑修正：无此前置时键全落空、Enter 开不出文件）。

**直连族失败源（QO-05 域内副本）**：GitHub 限速 mock（`page.route('**api.github.com/**')`，
GET 恒 403 + `x-ratelimit-remaining: 0`；响应头须带 `access-control-expose-headers`
放行限速读头，否则 `ensureGitOk` 读不到 remaining、限速分支永不命中）+ 目录管理页
挂载流（⋯ 菜单 →「目录管理」→「＋ 新增挂载」→ 类型切 GitHub（强制 direct）→ 填
label/owner/repo/ref →「保存」→「打开」）。直连记录保存纯本地不经网络；「打开」经
`openDirectMount` 建目录 tab 并登记工作区来源（= quickOpen 扫描面的前提）。
形态抄 `b-git-direct-stores.spec.ts`，**spec 之间不得互相 import**，故域内副本在
本文件内自备。

## 4. 已知边界

- 排除规则命中形态为文件名精确相等或 `*.ext` 后缀（共享模块 `excludeMatch`
  的 `isExcludedName` 二分支——D5 起为三入口单一事实源），目录名前缀形态不在
  快扫面。
- BUG-27（单目录列举失败一票否决整表）**已修**：per-dir catch 降级为告警 + 跳过该
  子树（`quickOpen.ts` 的 `onWarn`），其余来源与其余条目照常可列可开。QO-05 钉告警
  文案面（译文非裸码 + `{count}` 槽实数 + 失败源不拖累其余来源）。
- 面板状态行只承载**首个**失败目录的文案（`warns[0]`，见 §1.1 面板锚）：多目录同时
  失败时其余失败目录文案不上屏，`{count}` 仍为失败目录总数——本域不重复布点。
