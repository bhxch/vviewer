# Git 远端直连 store 与凭据库域（GITX-01~47）

## 1. 目的与来源

本域覆盖 **GitHub / GitLab 浏览器直连**只读 store（core `directGit.ts` 双工厂）+
**组④ Git 凭据库**（`mountsSync.ts` / `mountsManager.ts` / `MountsManager.svelte`）
的完整形态面：清单层的**截断防线四处**（BFS 目录级 truncated、BFS 1000 请求上限、
GitLab 2 万条目上限、prefix drill 中间树 truncated）、**prefix 下钻与路径回补**
（单段/多段、仓库相对↔挂载相对两形态归一）、**raw→blobs 兜底**（401/403/404 三态
与限速分流）、**分页退化**（Link 头不可读 → page 参数顺序走页）、**凭据三级匹配**
（精确 owner → 通配 `*` → 匿名）与**轮换/删除生命周期**（重提同键覆盖即释放实例、
删除凭据即释放引用实例且徽标实时查库即消）、**响应形态异常四缝**（GitHub commits 缺 sha /
GitLab 项目缺 id / GitLab commits 缺 id / GitLab tree 非数组）。

- 来源 spec/plan：`docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.1
  （git-direct-stores 域，GITX- 段 31 场景 + mock 纪律）；既有直连族脚本
  `apps/web/e2e/b-git-remote-mounts.spec.ts`（GIT-01~06 全链先例）。
- 现状脚本：`apps/web/e2e/b-git-direct-stores.spec.ts`（本域专属文件；spec 之间不得
  互相 import，mock/hash8/IndexedDB 装置副本内联在本文件内）。
- **编号段说明**：`GIT-` 段在仓内**双域并存**——`b-git-panel.spec.ts` 占 GIT-01~14
  （本地 Git 面板）、`b-git-remote-mounts.spec.ts` 占 GIT-01~06（Git 直连）；仓库无
  编号唯一性自动守卫。按 e2e 硬约定 §11「不改既有 spec」，本域另起 `GITX-` 段
  （是否全局重编号见计划 §6 待拍板项 D1）。兄弟域 `b-mounts-direct-stores.spec.ts`
  已在注释中按 `GITX-03` 交叉引用本域，编号口径一致。
- 与既有覆盖的分工（不重复）：
  - `b-git-remote-mounts.spec.ts` GIT-01~06 —— Git 直连**主链 happy path**（GitHub
    全链、GIT-02 凭据库重提覆盖后的**编辑保存**释放链、GIT-03 探测限速/认证、GIT-04
    GitLab Link 两页链、GIT-05 快照恢复查库、GIT-06 记录删除链）；
  - `b-mounts-direct-stores.spec.ts` MMX-01~09 —— S3/DAV 直连族（与本域 Git 侧
    失败/重试链、prefix 语义、删除链各成一面）；
  - `b-git-panel.spec.ts` GIT-01~14 —— 本地 Git 仓库信息面板（isomorphic-git 侧，与
    远端直连无关）。
- 本域补的空白面（三十余个）：截断防线四处（BFS 侧两处 + GitLab 上限 + drill 侧）、
  prefix 下钻与两形态归一、raw→blobs 兜底与限速分流、GitLab 分页退化、凭据三级匹配
  三态、凭据轮换的**无需编辑挂载**即释放、凭据删除的**即时释放 + 徽标实时查库即消**
（D-8 翻转面）、GitLab 主机名
  归一、git 表单编辑预填、组④表单必填与删除确认、响应形态异常四缝、探测面与打开面
  的语义分离（探测不做 BFS、探测也走 prefix 下钻），以及**复核补入的十一面**
  （GITX-32~42：GitLab 读取面 404/401、GitLab 打开面 401/429、显式 PAT 优先于凭据库、
  GitLab namespace 精确命中、GitHub submodule 条目跳过（递归清单 + BFS 两路径）、
  prefix + 截断 → BFS 的 mountPrefix 回补组合面、raw URL 逐段 encodeURIComponent、
  Git 侧 prefix 变更 → storeId 变更 → 旧记录清理、组④「更新既有凭据」标题、
  GitHub 凭据库主机归一匹配），以及 **L5 匹配面归一批两面**（GITX-43~44，2026-11-29：
  GitLab 双表单落库归一同键同一凭据、老形态原文键失配即作废——用户拍板翻转 d1
  「维持现状」，无迁移无兼容读），以及**归一三面一致面**（GITX-45：归一形态新建条目的
  **落库键**（id=`gitcred:https://gitlab.test:grp`）/ **展示面**（行显示原文
  `gitlab.test:grp`，不含带 scheme 的归一串）/ **直连记录 credentialKey**
  （`https://gitlab.test:grp`）三面直读 IndexedDB 钉死——GITX-43/44 只覆盖「归一后
  命中」与「老形态不迁移」两个侧面，归一形态**新建条目**的落库键与 credentialKey
  此前无直读断言），以及**补测批的通配跨拼写面**（GITX-46：通配条目
  `gitlab.test` + owner=`*` 与挂载 `https://gitlab.test/` 跨拼写命中——既有 GITX-13/16
  的通配条目与挂载侧**拼写相同**、GITX-42/43 的跨拼写只覆盖**精确 owner** 档，本条补
  「通配 owner 档 × 跨拼写」这一未覆盖组合），以及**补测批的 GitHub 网络不可达面**（GITX-47：
  `git.github-cors-failure` 特征化文案整段逐字节 + GitLab 侧同码文案片段负断言 +
  裸码不得上屏——GitHub 侧此前零断言，GitLab 侧只有 GIT-04b 的前缀级断言），以及
  **直连挂载来源的 Git 面板三态**（GITX-48，S-E4 补锚 2026-12-22 残余收口批：S3 带
  `.git/HEAD` 对象探测可用 → Git 钮出现 / DAV 无 `.git` 两读皆 404 → 切换器整体不
  出现 / GitHub 直连清单外路径清单 miss 即抛零 raw 探测读 → 不可用——GIT-14 只锚
  远端 server 来源，直连 S3/DAV/Git 的 Git 段显隐由本条承接）。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| GitHub 清单层 | `packages/vviewer-core/src/tree/directGit.ts:780`（`fetchManifest`：drill → recursive=1 → truncated 则 BFS）、`:623`（`githubDrillSubtree`：prefix 逐段取子树 sha，段缺失/非 tree → notFound，中间树 truncated → 目录级截断）、`:653`（`githubBfsCollect`：逐目录 BFS，目录级 truncated 抛错、请求数 >1000 抛超限）、`:698`（`githubNormalizeRecursive`：blob 收集 + mountPrefix 回补） |
| GitHub 切片层 | `directGit.ts:719`（`sliceManifestChildren`：清单按挂载相对 path 切片，子目录 listChildren 恒纯内存零请求）、`:809-833`（`listChildren`：根层强制重解析 ref，manifestCache 键 `${ref}\u001f${sha}`） |
| GitHub 读取层 | `directGit.ts:834-891`（`read`：raw 优先且 ref 槽取解析后 sha；401/403/404 → `git/blobs` 兜底且 blob sha 取自清单；清单 miss 直接抛 notFound **零网络请求**）、`:408`（`isHex40`：40 位 sha 作 ref 零请求直用） |
| GitHub 探测面 | `directGit.ts:1034-1045`（`probeGithubDirect`：ref 解析 → drill → **单次** recursive 采样，**不做 BFS**）、`:568`（`githubResolveRef`）、`:582-587`（commits 缺 sha → 形态异常文案） |
| GitLab 清单层 | `directGit.ts:934-974`（`loadManifest`：per_page=100 顺序拉；Link rel=next follow、Link 不可读退化 page 参数；`seenEntries >= 20000` 抛截断文案）、`:548`（`parseLinkNext`）、`:501`（`gitlabTreeUrl`：prefix 非空加 `path=`）、`:956-963`（条目 path 两形态归一 + mountPrefix 回补） |
| GitLab 读取面 | `directGit.ts:997-1013`（`read`：`files/{encodeURIComponent(全路径)}/raw?ref=`，`/` → `%2F`）、`:536-539`（项目响应缺数字 id → 形态异常文案）、`:1064-1068`（commits 缺 id → 形态异常文案）、`:947-950`（tree 非数组 → 形态异常文案） |
| 错误族与文案缝 | `directGit.ts:426-445`（`ensureGitOk`：限速优先（429 / 403 且 `x-ratelimit-remaining===0`）→ 401 → 404 共用 notFound → 其余 + 体采样 ≤512）、`:613-615`（`githubNotFoundText`）、`:104-124`（`normalizeGitHost`：trim → 补 https → 剥尾 `/`；原名 `gitlabHostNormalize`，L5 泛化导出——凭据匹配面与落库键同权归一）、`:137-148`（`gitlabDirectStoreId`：hash 输入内归一） |
| 截断文案缝 | `directGit.ts:300-348`（四个注入缝：`githubDirTruncatedText` / `githubBfsLimitText` / `gitlabTruncatedText` / `gitNotFoundHintText`），常量 `:88`（`GITLAB_MAX_ENTRIES=20_000`）、`:86`（`GITLAB_PER_PAGE=100`）、`:90`（`GITHUB_MAX_BFS_REQUESTS=1000`） |
| 网络不可达面（CORS 特征化，GITX-47 锚） | `packages/vviewer-core/src/tree/directS3.ts:515-537`（`rawFetch`：fetch 抛 `TypeError` → 抛调用方给定的 CORS 码——网络层不可达的唯一特征化转换点；`TimeoutError` 另走 `s3.direct-timeout`）、`directGit.ts:343-350`（`githubResolveRef` 的 rawFetch 传码点 `git.github-cors-failure`——直连链第一跳即 commits 请求）、`:367-374`（`githubFetchTree` 同码）、`apps/web/src/lib/codedErrors.ts:18-27`（`codedMessageOf`：有码错误 → `errors.<code>` 目录值，键缺回落 message 提取链）、`apps/web/src/lib/mountsSync.ts:45-52`（`setCodedErrorText` 注入缝——core 侧 `errorMessageOf` 的求值口）、`apps/web/src/lib/FileTree.svelte:97-117`（源级失败 → 状态栏一次性提示 + 源级留痕 + 行内详情块）、`apps/web/src/lib/mountsManager.ts:660-666`（探测面 catch → `codedMessageOf` → `formatProbeResult` 回显） |
| 装配面（凭据） | `apps/web/src/lib/mountsSync.ts:71-90`（12 个文案注入缝 → 目录 zh 值）、`:415-435`（`resolveGitCredential`：精确 owner → 通配 `*` → 未命中匿名；host 双侧 normalizeGitHost 归一——L5 匹配面归一，老形态原文键失配即作废）、`:447-462`（`gitCredentialTokenByKey` / `gitTokenOf`：显式 secret 优先 → 库条目 → 匿名；**精确键查库不经匹配面**） |
| 装配面（表单/记录） | `apps/web/src/lib/mountsManager.ts:185-234`（`draftToDirectRecord`：github `resolveGitCredential('github.com', owner)`；gitlab `namespace = 项目路径剥末段`（数字 id 项目 → `''`））、`:295-346`（`draftFromRecord`：git 字段回填、PAT 不回填）、`:446-458`（`recordHasCredential`：`secret` 非空恒在；git direct 的 `credentialKey` 只作候选——**实时查凭据库**命中才在，D-8）、`:469-505`（`assembleMountRows` 行装配，`:489` 取 `recordHasCredential`）、`:652-659`（`formatProbeResult`：`okGit` + `probe.truncated` 注记） |
| 装配面（生命周期） | `apps/web/src/lib/MountsManager.svelte:483-520`（`submitCredForm`：重提同键覆盖 → 遍历记录 `releaseDirectMountStore`）、`:526-547`（`removeCredential`：删除条目 → **释放引用该凭据的存活实例**（D-8：`:540-545` 遍历 `credentialKey` 命中的直连记录 `releaseDirectMountStore`））、`:298-312`（direct 分支保存 → 释放实例）、`:667-676`（mode select 禁用 + `gitProxyBlock` 提示）、`apps/web/src/lib/openFlow.svelte.ts:289-291`（`openDirectMount`：存活实例复用）、`:302-309`（`releaseDirectMountStore`：关闭持有 tab + 状态栏提示）、`apps/web/src/lib/tabsModel.svelte.ts`（`unregisterStore`：无持有者才摘除） |
| 呈现面 | `apps/web/src/lib/FileTree.svelte:31-57`（源级 `listChildren` 失败 → 状态栏一次性提示 + 该源空列表）、`apps/web/src/lib/TreeNodeRow.svelte:47-66`（子目录展开失败 → 状态栏 + 展开态回滚）、`packages/vviewer-core/src/dispatch/dispatcher.ts:615` + `dispatch/errorRenderer.ts:41`（读失败 → `.vv-error-card` / `.vv-error-detail`）、`apps/web/src/lib/serverConnect.svelte.ts:56`（`showStatusNotice` 默认 4s 自动消失） |
| 文案目录 | `apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts:192`（`GitHub 请求失败: HTTP {status}{detail}`）、`:193`（`GitLab 请求失败: HTTP {status}{detail}`）、`:194-195`（双平台认证提示）、`:196`（404 共用 `gitNotFound` 单键）、`:197-198`（GitHub 限速）、`:199`（GitLab 限速）、`:203`（目录级 truncated）、`:204`（BFS 超限）、`:205`（GitLab 2 万上限）、`:208-211`（四缝形态异常）、`:215-216`（探测回显 + 截断注记）、`:228`（`gitProxyBlock`）、`:242-243`（凭据删除确认）；`zh-CN/notice.ts:13`（`已关闭 {n} 个标签页（挂载已释放）`）、`zh-CN/tree.ts:11`（`来源 {label} 加载失败：{message}`）；网络不可达特征化文案（seam 废除后错误族文案在 errors 域目录）：`zh-CN/errors.ts:172`（`errors.git.github-cors-failure` = `GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）`）、`:173`（`errors.git.gitlab-cors-failure` = `GitLab 直连失败：实例 CORS 未配置或网络不可达（自建实例需管理员放行本站来源与 GET 方法）`） |

## 2. 场景清单

场景编号与 spec 内 test 一一对应（test 标题形如 `GITX-01：<中文说明>`；子情形写成
`GITX-28/A`、`GITX-28/B`、`GITX-30/A`、`GITX-30/B`、`GITX-34/A`、`GITX-34/B`、
`GITX-37/A`、`GITX-37/B`）——一个场景编号可含多个 test 子情形；本域共
**47 个场景编号 / 51 个 test**。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| GITX-01 | mock GitHub：commits/main→`{sha}`；recursive trees→`{truncated:true,tree:[]}`；非递归 trees 按 sha 分发（commit sha→`[{path:'docs',type:'tree'}]`、子目录 sha→`[{path:'guide.md',type:'blob'}]`） | 建挂载 → 打开 → 展开 `docs` → 点 `guide.md` | 根层渲染目录行 `docs`；展开后出现 `guide.md` 且**非递归 trees 请求计数不变（2→2，纯内存切片零请求）**；raw URL 含 `/<commit sha>/docs/guide.md` 且内容渲染；**全程状态条历史中无任何「截断」文案**；BFS 到达序 = `[commit sha, 子目录 sha]` |
| GITX-02 | recursive 与非递归 trees 均返回 `truncated:true`，且非递归响应**带一个 ghost 条目** `ghost.txt`（防线若失效则它会落成树行） | 建挂载 → 打开 | 状态条出现 `来源 e2e github 加载失败：GitHub 树清单不完整：tree API 目录级 truncated（清单截断，无法继续拉取）`；**源行仍在、该源下无任何子行**（ghost 条目因防线生效而从未被收集——判别力来自 mock 里的 ghost 条目）；非递归 trees 请求恰 1 次 |
| GITX-03 | recursive→`truncated:true`；非递归 trees 每次返回 1 个 tree 条目（sha 递增 hex，队列持续扩张） | 建挂载 → 打开 | 状态条出现 `…BFS 逐目录请求超过 1000 次上限（清单截断，无法继续拉取）`；**非递归 trees 请求恰 1000 次**（第 1001 次在发请求前即抛）；到达序 = 首个请求 sha == commit sha，其后 999 个为**严格递增**的子目录 sha 序列（排除并发塌缩） |
| GITX-04 | 挂载 prefix=`docs`；非递归 trees/commit sha→`[{path:'docs',type:'tree',sha:'cccc3333'}]`；recursive cccc3333→`[{path:'guide.md',type:'blob'}]` | 建挂载 → 打开 → 点 `guide.md` | **api 请求序列恰 3 条**：commits → 非递归 trees/commit sha → recursive trees/cccc3333（prefix 单段无第二次下钻）；树只显示 `guide.md`（`docs` 层不出现）；raw URL 含 `/<commit sha>/docs/guide.md`（路径回补） |
| GITX-05 | raw 恒 401；`git/blobs/{清单 blob sha}`→`{content:<base64>}`；挂载 token 填 PAT | 建挂载（填 PAT）→ 打开 → 点 `a.txt` | 内容正确渲染（base64 解码）；**blobs 请求恰 1 次且 sha 段 == 清单里的 blob sha**（零额外寻址）；blobs 请求带 `authorization: Bearer <PAT>`；**raw 只发一次**（不回退重试 raw） |
| GITX-06 | raw 恒 404；`git/blobs/{sha}` 恒 404 | 建挂载 → 打开 → 点 `a.txt` | `.vv-error-card` 可见且 `.vv-error-detail` 含 `GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）`；**不含错误体采样片段**（404 分支不取 snippet） |
| GITX-07 | 依次把 commits 端点 mock 成 429 / 403+`x-ratelimit-remaining:0` / 401 / 403（无限速头），每次换 ref | 每次点「测试连接」 | 429 与 403+限速头 → `连接失败：GitHub API 限速：额度已用尽…`；401 → `连接失败：GitHub 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）`；403 无限速头 → `连接失败：GitHub 请求失败: HTTP 403` 且**不含「限速」二字**（不得误判限速） |
| GITX-08 | 挂载 ref 填 40 位 hex sha（不提供 commits 响应） | 建挂载 → 打开 → 点 `a.txt` | **api 请求日志中无任何 `/commits/` 请求**（ref 直用）；trees 请求恰 1 次；raw URL 的 ref 槽 == 该 sha（不含 `/main/` 之类 ref 文本） |
| GITX-09 | recursive trees→`{truncated:true, tree:[2 个 blob]}` | 点「测试连接」 | 探测回显 `连接成功：2 个文件，ref <8位>，延迟 N ms（清单已截断，以上为部分计数）`；**trees 请求恰 1 次**（探测不做 BFS 分层） |
| GITX-10 | GitLab tree 端点恒返回满页 100 条且**不带 Link 头**（退化 page 参数路径），每页 100 条唯一条目 | 建 GitLab 挂载 → 打开 | 状态条出现 `来源 e2e gitlab 加载失败：GitLab 树清单超过 20000 条目上限（清单截断，无法继续拉取）`；**tree 请求恰 200 次**（第 201 页不发，不静默半份清单） |
| GITX-11 | GitLab tree 首页恰 100 条且不带 Link 头；`page=2` 返回 3 条短页 | 建 GitLab 挂载 → 打开 | tree 请求 URL 序列 = 首页（无 `page=`）→ `…&page=2`（严格顺序、无并发）；**两页共 103 条 blob 全部出现在树里**（行计数恰 103）；请求日志无第三条 tree 请求 |
| GITX-12 | 挂载 prefix=`sub`；tree 返回条目 `path='sub/a.txt'`（仓库相对形态） | 建 GitLab 挂载 → 打开 → 点 `a.txt` | tree 请求 URL 含 `path=sub`；树行显示 `a.txt`（**不是 `sub/a.txt`**）；读文件 raw URL == `/api/v4/projects/<pid>/repository/files/sub%2Fa.txt/raw?ref=main`（全路径 `%2F` 编码） |
| GITX-13 | 组④加精确条目 `github.com:alice`=T1 与通配条目 `github.com:*`=T2 | 分别以 owner=alice / bob / carol 建三个挂载并打开读文件 | alice 的 raw 请求带 `Bearer T1`（精确优先）；bob 带 `Bearer T2`（通配回落）；carol 请求**无 authorization 头**（未命中=匿名）；alice/bob 行显示「凭据已存」、carol 行不显示（详见 §3.2 的落库顺序口径） |
| GITX-14 | 组④加 `github.com:alice`=T1 → 建挂载并打开（目录 + 文件 2 个 tab）→ 组④**重提同键**=T2 | 保存凭据后**不编辑挂载** | 凭据保存后**立即**该挂载的 2 个 tab 被关闭且状态条出现 `已关闭 2 个标签页（挂载已释放）`；再点「打开」后 raw 请求带 `Bearer T2`（旧实例已因最后一个持有 tab 关闭而从注册表摘除 → 新实例持新凭据） |
| GITX-15 | 凭据 T1 + 挂载并打开（保持 tab 存活） | 组④删除凭据（confirm 接受）→ 同会话再「打开」→ 最后 reload | 删除确认框含 `删除 Git 凭据「github.com:alice」？` 与 `引用它的挂载将降级为匿名`；凭据行消失；**引用实例立即释放**（目录 + 文件 2 个持有 tab 被关闭，状态条出现 `已关闭 2 个标签页（挂载已释放）`）；**挂载行「凭据已存」即时消失**（徽标实时查凭据库——条目已删即查不到，不再需要重新保存挂载）；同会话再「打开」→ 旧实例已摘除 → raw **不带** authorization 头（查库未命中 = 匿名）；reload 后仍不带 |
| GITX-16 | 子情形 A：组④仅加通配条目 `https://gitlab.test:*`，挂载 host=`https://gitlab.test`、项目=`42`（无 `/`）；子情形 B：删掉通配条目（**不再需要重新保存挂载**） | A 打开读文件 → B 删凭据 + 再打开 | A：请求带 `PRIVATE-TOKEN`（命中通配），挂载行显示「凭据已存」；**清单面恰 2 请求**（projects + tree，精确计数，取在树渲染完成时点）+ 读请求三条口径（目标 URL 去重恰 1 个 / 条数 ≥2 / 全部带 PRIVATE-TOKEN；已排除 git 可用性探测读，见 §3.2）；B：删除即**释放引用实例**（2 个持有 tab 关闭）+ **「凭据已存」徽标即时消失**（徽标实时查凭据库；存在性锚先行——行必须在场，徽标缺席才只可能由徽标不在场造成），再打开的请求**不带** `PRIVATE-TOKEN`（namespace 为空 → 精确面恒不命中；通配条目已删 → 查库未命中），B 段同口径（读请求 URL 去重恰 1 个 / 条数 ≥2 / 全部无 PRIVATE-TOKEN） |
| GITX-17 | 先以 host=`gitlab.test`（无 scheme）建挂载并打开；再以 host=`https://gitlab.test/`（尾斜杠）建第二条 | 面板读行数 + 打开读文件 | 面板**只出现一行**该挂载（归一后同 storeId 去重，非两行）；请求基址恒为 `https://gitlab.test/api/v4/…`（无 scheme 被补 https、尾斜杠被剥）；**清单面恰 2 请求**（projects + tree，精确计数，取在树渲染完成时点）+ 读请求三条口径（URL 去重恰 1 个 / 条数 ≥2 / 基址恒归一后形态；已排除 git 可用性探测读，见 §3.2） |
| GITX-18 | 建一条 github 挂载（token 留空走凭据库） | 面板点「编辑」 | 预填 label/owner/repo/ref/prefix；**PAT 框 `#vv-mm-secret` 为空**（凭据库引用语义不回填明文）；「访问方式」select `#vv-mm-mode` **禁用**并显示 `GitHub/GitLab 挂载仅支持浏览器直连` |
| GITX-19 | 组④「＋ 添加凭据」 | 直接保存（三项全空）→ 补齐 host/owner/token 保存一条 → 点删除（一次取消、一次接受） | 三项缺失各出现必填提示（`必填` ×3）且**凭据列表仍为空**（不落库）；删除确认框含 `删除 Git 凭据「github.com:alice」？` 与 `引用它的挂载将降级为匿名`；取消则条目保留、接受则该行消失 |
| GITX-20 | 子情形 A：raw 恒 403 且**不带** `x-ratelimit-remaining`；子情形 B：raw 恒 403 且带 `x-ratelimit-remaining:0` | A 读文件 → B 另建挂载读文件 | A：内容正确渲染（base64 解码）、**blobs 请求恰 1 次**且 sha 段 == 清单 blob sha、**无限速文案**；B：**无 blobs 请求**、错误文案为 `GitHub API 限速：额度已用尽…`（证明「403 无限速头走兜底 / 403+限速头走限速」不是同一分支） |
| GITX-21 | 装置：IndexedDB 直写 `githubdirect:` 记录 + `workspaces` 快照（tab 的 path 为清单里不存在的 `ghost.txt`）；mock commits→`{sha}`、recursive trees→不含 `ghost.txt` 的清单、raw→内容 | reload 触发恢复链读该 tab | 恢复的 tab 落错误卡：`.vv-error-detail` 含 `GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）`；**主判据：raw 请求计数 0、blobs 请求计数 0**（清单 miss 分支零网络请求——核心不变量）；**辅助判据**：清单请求 ≥1 且**全部是 recursive**（prefix 空 → 无非递归下钻），ref 解析请求 ≥1，且两类请求**总量 ≤4**（一次 ref 解析 + 一次清单 + 各自至多一次并发重复——树源加载与文件读两条并发 async 路径共享 store 实例的 `manifestCache`，谁先落袋不确定，故不写死恰 1） |
| GITX-22 | 挂载 prefix=`a/b`；非递归 trees/commit sha→`[{path:'a',type:'tree'}]`；trees/aaaa1111→`[{path:'b',type:'tree'}]`；recursive bbbb2222→`[{path:'g.md',type:'blob'}]` | 建挂载 → 打开 → 点 `g.md` | **api 请求序列恰 4 条**：commits → 非递归 commit sha → 非递归 aaaa1111 → recursive bbbb2222；树只显示 `g.md`（两段 prefix 都不出现在树里）；raw URL 含 `/<commit sha>/a/b/g.md`（仓库相对回补） |
| GITX-23 | mock commits/main → `200 {}`（无 sha 键） | 点「测试连接」 | 探测回显 `连接失败：GitHub commits API 响应缺少 sha（ref=main）`；**不落库**（表单可继续编辑）；**无任何 trees 请求**（ref 未解析前不进入清单层） |
| GITX-24 | mock GitLab tree 端点 → `200 {"message":"login"}`（对象而非数组） | 建 GitLab 挂载 → 打开 | 状态条出现 `来源 e2e gitlab 加载失败：GitLab tree API 响应非数组`；**tree 请求恰 1 次**（非数组即抛，不重试不翻页）；「源下无任何子行」为**冗余防线**（响应体是对象本就产不出条目），真正的判别在状态栏文案与请求计数 |
| GITX-25 | mock `/api/v4/projects/{enc}` → `200 {}`（无 id） | 点「测试连接」 | 探测回显 `连接失败：GitLab 项目响应缺少数字 id（project=grp/rp）`；**无 commits / tree 请求**（项目 id 未解析前不再往下走） |
| GITX-26 | 依次把 GitLab `/api/v4/projects/<enc>` mock 成 401 / 404 / 429，每次换 project | 逐次点「测试连接」 | 401 → `连接失败：GitLab 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）`；404 → `连接失败：GitLab 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）`（共用 `errors.git.not-found` 单码）；429 → `连接失败：GitLab 请求限速：请稍后重试或配置访问令牌`；**三条均不含 GitHub 前缀** |
| GITX-27 | mock `/api/v4/projects/{enc}`→`{id:42}`；`/repository/commits/main`→`200 {}`（无 id） | 点「测试连接」 | 探测回显 `连接失败：GitLab commits API 响应缺少 id（ref=main）`；**无 tree 请求**（commit id 未解析前不再往下走）；与 GITX-25 合起来闭合「响应形态异常四缝」 |
| GITX-28/A | 子情形 A：prefix=`docs`，非递归 trees/commit sha 返回 `[]`（段不存在） | 建挂载 → 打开 | 落 404 特征化文案 `GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）`；**非递归 trees 请求恰 1 次**（下钻段失败即停，不进 recursive 清单层）、无 recursive trees 请求、无 raw 请求 |
| GITX-28/B | 子情形 B：同上但返回 `[{path:'docs',type:'blob',sha:'x'}]`（段存在但非 tree） | 同上 | **同一缝文案**（单缝）、触发点不同（`entry.type !== 'tree'`）；请求面判据同 A（恰 1 次非递归 trees、零 raw） |
| GITX-29 | prefix=`a/b`；非递归 trees/commit sha→`[{path:'a',type:'tree'}]`；trees/aaaa1111→`{truncated:true,tree:[]}`（中间树截断） | 建挂载 → 打开 | 状态条出现 `来源 e2e github 加载失败：GitHub 树清单不完整：tree API 目录级 truncated（清单截断，无法继续拉取）`（与 BFS 侧同串）；**非递归 trees 请求恰 2 次**（第一段成功、第二段即抛）且无 recursive trees 请求、无 raw 请求 |
| GITX-30/A | 子情形 A（仓库相对形态）：prefix=`sub`，tree 返回 `path='sub/a.txt'` | 建 GitLab 挂载 → 打开 → 点 `a.txt` | tree 请求 URL 含 `path=sub`；树行显示 `a.txt`（挂载相对）；raw URL == `/api/v4/projects/<pid>/repository/files/sub%2Fa.txt/raw?ref=main`（回补后同为 `sub/a.txt`） |
| GITX-30/B | 子情形 B（相对 prefix 形态）：同上但 tree 返回 `path='a.txt'` | 同上 | **与 A 产出完全一致**（行名、raw URL、tree URL 三面全同）——「相对形态不被二次前缀污染」的不变量 |
| GITX-31 | 挂载 prefix=`docs`；commits/main→`{sha}`；非递归 trees/commit sha→`[{path:'docs',type:'tree',sha:'cccc3333'}]`；recursive cccc3333→`[{path:'guide.md',type:'blob'}]` | 点「测试连接」 | **探测请求序列恰 3 条**：commits → 非递归 trees/commit sha → recursive trees/cccc3333；探测回显 `连接成功：1 个文件，ref <8位>，延迟 N ms`；无第二次非递归下钻（prefix 单段）、无 BFS 分层请求（探测与打开路径同构但不做 BFS） |
| GITX-32 | GitLab 挂载；mock files/raw 恒 404 | 建挂载 → 打开 → 点 `a.txt` | 错误卡可见且 `.vv-error-detail` 含 `GitLab 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）`（**跨平台共用 `errors.git.not-found` 单码**——平台词经 `{platform}` 参数注入，渲染串与拆分前逐字节等价）；不含错误体采样片段 |
| GITX-33 | GitLab 挂载；mock files/raw 恒 401 | 同上 | 错误卡 `.vv-error-detail` 含 `GitLab 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）`；**不含「GitHub」字样**（双平台分键） |
| GITX-34/A | GitLab 挂载；mock tree 端点恒 401（**打开面/清单层**，非探测面） | 建挂载 → 打开 | 状态条出现 `来源 e2e gitlab 加载失败：GitLab 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）` |
| GITX-34/B | GitLab 挂载；mock tree 端点恒 429 | 同上 | 状态条出现 `来源 e2e gitlab 加载失败：GitLab 请求限速：请稍后重试或配置访问令牌`；状态条历史中**不含** `GitHub API 限速`（双平台措辞分键） |
| GITX-35 | 组④加 `github.com:alice`=T1；同 owner 的挂载**表单显式填 PAT2** | 建挂载 → 打开 → 读文件 | 读请求头为 `Bearer PAT2`（**显式 PAT 优先于凭据库**——不是库里的 T1）；raw 请求恰 1 次；挂载行显示「凭据已存」 |
| GITX-36 | 组④加 `https://gitlab.test:grp`=GLT；挂载 host=`https://gitlab.test`、项目=`grp/rp` | 建挂载 → 打开 → 读文件 | **namespace 派生精确命中**（项目路径剥末段 `grp/rp` → `grp`）：请求带 `PRIVATE-TOKEN`；清单面恰 2 请求（树渲染完成时点）+ 读请求三条口径（URL 去重恰 1 个 / 条数 ≥2 / 全部带 PRIVATE-TOKEN；已排除 git 可用性探测读，见 §3.2）；行显示「凭据已存」 |
| GITX-37/A | GitHub 清单含 `type:'commit'` 的 submodule 条目 `mod` + 一个 blob | 建挂载 → 打开 | 树**只有** blob 行（`a.txt`），submodule 条目不落树（无递归面——反目标）；行计数恰 1 |
| GITX-37/B | 同上但走 **BFS 分层路径**（recursive 截断 → 逐目录展开） | 同上 | BFS 路径同样只收 blob：submodule 既不入清单也不入队；行计数恰 1 |
| GITX-38 | prefix=`docs`；drill 后子树清单被截断 → BFS 分层 | 建挂载 → 打开 → 读文件 | BFS 收集的 blob 路径**带 mountPrefix 回补**：树面是挂载相对（`guide.md`，`docs` 层不出现）、raw 面是仓库相对（`/<commit sha>/docs/guide.md`）——BFS 路径的回补（`:682`）与递归路径的回补（`:706`）是两段代码，本条把两者组合压到 |
| GITX-39 | GitHub 清单含文件名 `a b#c.txt`（空格 + `#`） | 建挂载 → 打开 → 点该文件 | raw URL 含 `/a%20b%23c.txt`（**逐段 encodeURIComponent**——`#` 不进 fragment、空格不破 URL 语义）；内容正确渲染；raw 请求恰 1 次 |
| GITX-40 | GitHub 挂载 prefix='' → 保存 → 「编辑」改 prefix=`docs` → 保存 | 面板读行数 + 直读 IndexedDB `mounts` store | 面板**只余一行**（不是旧配置行 + 新配置行）；记录面：direct 记录恰 1 条、其 id == 新 id（prefix 进 hash）、**旧 id 缺席**（`MountsManager.svelte:300-303` 的 `deleteMount(old.id)` 清理链） |
| GITX-41 | 组④加 `github.com:alice`；点「＋ 添加凭据」填同 host+owner | 读组④表单标题 | 命中既有条目 → 表单标题为 `更新既有凭据（同 host+owner 覆盖）`；host 改同主机另一写法（`github.com/` 尾斜杠——归一后同键）标题仍为 `更新既有凭据`；host 改成真正异主机（`gitlab.example.com`）或 owner 改成未命中值 → 标题回落 `＋ 添加凭据`（`credOverwrite` 派生与落库键同一 normalizeGitHost 口径——L5） |
| GITX-42 | 组④加 **host=`https://github.com`** 的 `alice` 条目；挂载 owner=alice（挂载侧恒按 `github.com` 匹配） | 建挂载 → 打开 → 读文件 | 凭据库主机**归一匹配**（L5 翻转原「逐字比对不归一恒匿名」口径，2026-11-29 用户拍板）：条目落库键归一为 `https://github.com:alice`，与挂载侧 `github.com` 归一后**同键命中** → 读请求带 `Bearer T1`；行显示「凭据已存」 |
| GITX-43 | 组④先以 host=`gitlab.test`（无 scheme）加 `grp` 条目=T1，再以 host=`https://gitlab.test/`（带 scheme + 尾斜杠）重提同 owner=T2；挂载 host=`gitlab.test`、项目=`grp/rp`（token 留空） | 读组④行数与覆盖标题 → 建挂载 → 打开 → 读文件 | 重提时标题为 `更新既有凭据`（归一后同键命中既有条目）；组④**恒 1 行**（双表单落库收敛为同一条目）；挂载行显示「凭据已存」（归一命中）；读请求带 `PRIVATE-TOKEN: T2`（命中的是**重提后**的同一条目） |
| GITX-44 | IndexedDB 直写 L5 前老形态条目（id=`gitcred:gitlab.test:grp` 原文键、host=`gitlab.test`、token=T1）；挂载 host=`gitlab.test`、项目=`grp/rp`（token 留空） | 建挂载 → 打开 → 读文件 → 直读 `mounts` store | 老形态原文键与归一查询键（`gitcred:https://gitlab.test:grp`）不相交 → **失配即作废**：挂载行**不显示**「凭据已存」（存在性锚先行）、读请求**无** `PRIVATE-TOKEN`（匿名）；**无迁移**：老条目仍按原 id 原形态在库（键不改写、不生成归一键副本，gitcred 记录恰 1 条） |
| GITX-45 | 组④表单新建凭据 host=`gitlab.test`（无 scheme）+ owner=`grp`（token=`T1`）；挂载 host=`gitlab.test`、项目=`grp/rp`（token 留空 → 走凭据库匹配面） | 读组④行文本 → 直读 `mounts` store → 建挂载 → 打开 → 读文件 → 再直读 `mounts` store | ①**展示面**：组④该行在场（防空基线——否则「直读不到」与「不存在」同形），文本含**原文** `gitlab.test:grp` 且**不含**归一形态的带 scheme 串 `https://gitlab.test`（判别点：`credRow` 用 `hasText` 子串匹配，归一串亦含 `gitlab.test:grp` 子串 → 行仍能定位，负断言才是真判别面）；②**落库键**：直读到的 gitcred 条目 id **逐字**等于归一形态 `gitcred:https://gitlab.test:grp`（`normalizeGitHost` 补 scheme 后落库）；③**直连记录面**：直连挂载记录的 `credentialKey` **逐字**等于归一形态 `https://gitlab.test:grp`（匹配面双侧归一同键命中）；④挂载行显示「凭据已存」（credentialKey 真解析到条目，非仅字符串落库）；⑤**判别点**：读请求头带 `PRIVATE-TOKEN: T1`（引用链闭合） |
| GITX-46 | 组④加三条：host=`gitlab.test` + owner=`*`（token=`GLT`）、host=`gitlab.test` + owner=`other`（token=`OTHERT`，干扰）、host=`other.test` + owner=`*`（token=`FOREIGN`，干扰）；挂载 host=`https://gitlab.test/`、项目=`grp/rp`（token 留空） | 读组④行 → 建挂载 → 打开 → 读文件 | ①**防空基线**：组④恰 3 行、通配行在场且带通配徽标（`.vv-mm-badge[data-kind="wildcard"]`）、目标 owner 的精确条目 `gitlab.test:grp` **缺席**（缺席才使命中只可能来自通配分支）；②挂载行显示「凭据已存」（归一后跨拼写命中）；③**判别点**：读请求头带 `PRIVATE-TOKEN: GLT`（读只落在目标文件上、去重后恰 1 个 URL、条数 ≥2）；④**负断言**：两个干扰条目的 token 均**不上**任何请求头，全部请求只带 `GLT`（通配不误取别的条目） |
| GITX-47 | `api.github.com` 全请求 `route.abort`（网络层不可达——fetch 抛 `TypeError`；GitHub 域名固定，只能拦真实域名形态） | 建 GitHub 挂载 → 「测试连接」→ 保存 → 打开（树源级 listChildren 失败） | ①**探测面** `.vv-mm-probe` **逐字节**等于 `连接失败：GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）`（`errors.git.github-cors-failure` 的 zh 译文整段）；②**状态栏**出现 `来源 e2e github 加载失败：GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）`；③**树源级常驻详情块**（点徽标展开）`.vv-error-detail` 逐字节等于同一译文（`tree.src.loadFailed` 前缀 + 该译文）；④**负断言（判别点）**：两面均**不含** GitLab 侧同码文案片段（`GitLab` / `实例 CORS 未配置`——两版共享片段仅「网络不可达」）；⑤**负断言**：两面均不含裸码（`git.github-cors-failure` 与目录键形态 `errors.git.github-cors-failure` 都不得上屏——message 兜底 = code 是核心契约）；⑥**防空基线**：错误面在场且文本非空；⑦网络层形态锚：确有 `api.github.com` 请求被拦下且第一跳是 `/commits/`（ref 解析） |
| GITX-48 | 三态各一装置：① S3 直连桶带 `.git/HEAD` 对象（`ref: refs/heads/main`；delimiter=/ 语义 list）+ `a.txt`；② DAV 直连（PROPFIND `one.txt`，无 `.git`）；③ GitHub 直连（递归清单仅 `notes.md`） | 各建挂载 → 打开 → 点文件读内容 → 读右栏三元切换器（`.vv-right-switch`）与探测请求证据 | ① `a.txt` 渲染后 probe 两读证据（GET `.git` 404 形态判别 + GET `.git/HEAD` 200）→ 切换器出现且含 **Git** 钮与**属性**钮（probe 命中 repoDir 为空串（store 根仓库）——纯前端 git 链对任意 store 皆可达）、零错误卡；② `one.txt` 渲染后 probe 两读皆发（均 404）→ **切换器整体不出现**（同 GIT-04 无 .git 来源口径）、零错误卡；③ `notes.md` 渲染后切换器不出现，且 raw 通道**零 `.git` 探测读**（`isGitProbeRead` 全负——清单外路径清单 miss 即抛、探测不白发注定失败的请求，GITX-21 同语义）、raw 通道确有业务内容读（防空基线） |

## 3. 验收行为

### 3.1 逐场景判据（可执行口径）

- **截断防线四处（GITX-02/03/10/29）**：四处抛点不同但文案族不同，判据一律是
  **状态条历史中出现指定文案**（`addInitScript` + MutationObserver 录制器读历史，
  `b-sse-size-backfill.spec.ts:296` / 兄弟域 `b-mounts-direct-stores.spec.ts:88`
  同款装置）——状态栏是 4s 一次性提示通道（`serverConnect.svelte.ts:56`），不赌瞬时
  可见、也不用裸 sleep。四处各配一个**请求计数上限**作独立判据（GITX-02 恰 1 次非递归
  trees / GITX-03 恰 1000 次 / GITX-10 恰 200 次 tree / GITX-29 恰 2 次非递归 trees），
  「上限即停、不静默半份清单」由此可执行。
- **BFS 到达序（GITX-03）**：判据是**到达序形态**而非单纯计数——首个请求 sha == commit
  sha（BFS 队列初值是 commit sha，故非纯递增），其后为严格递增的子目录 sha 序列。
  该形态排除「并发塌缩」实现（并发下发会使到达序乱序且计数远小于 1000）。
- **纯内存切片（GITX-01）**：展开子目录前后**非递归 trees 请求计数不变**（2→2），
  证 `sliceManifestChildren` 走清单切片而非重新下钻；配合「全程无截断文案」的否定
  断言（同为状态条历史全量扫描）。
- **prefix 下钻与回补（GITX-04/22/28/29/30/31）**：判据是 **api 请求序列的条数与顺序**
  （3 条 / 4 条 / 1 条 / 2 条 / 2 条 / 3 条），每条断言 URL 段（commit sha / 子树 sha /
  `recursive=1` / `path=`）与「无第二次下钻」。路径回补判据是 **raw URL 的路径段**
  （`/<commit sha>/docs/guide.md`、`/<commit sha>/a/b/g.md`、
  `/repository/files/sub%2Fa.txt/raw?ref=main`）——树面恒挂载相对、raw 面恒仓库相对。
- **raw→blobs 兜底（GITX-05/06/20）**：判据分三层——**内容是否渲染**、**blobs 请求的
  sha 段是否等于清单里的 blob sha**（零额外寻址）、**鉴权头是否带上**（PAT → `Bearer`）。
  raw 401/403/404 三态均走兜底；**限速判定在兜底之前**（`directGit.ts:870-875`），
  故 403+`x-ratelimit-remaining:0` 直接抛限速文案且**不产生 blobs 请求**——GITX-20 的
  A/B 两子情形合起来钉死这两条分支互斥。raw 请求计数恰 1 证明「不回退重试 raw」。
- **404 共用单键（GITX-06/21/28）**：三处（真 404 / 清单 miss / prefix 段缺失或非 tree）
  文案**逐字节同串**（`errors.git.not-found` 单码 + `{platform}` 参数注入）；GITX-21 与 GITX-28 的差异在
  **请求面**：清单 miss 零 raw/blobs 请求（`entry === undefined` 直接抛，`:848-851`），
  prefix 段失败则已发过 1 次非递归 trees 请求。GITX-06 另断言**错误卡不含错误体采样
  片段**（404 分支不取 snippet）。
- **分页退化（GITX-11）**：Link 头不可读（mock 不下发 `link` 响应头）时退化 page 参数
  路径，判据是 **tree 请求 URL 序列**（首页无 `page=` → `&page=2`）+ **树行计数恰 103**
  （两页全量条目无遗漏）+ 无第三条 tree 请求（短页即止）。
- **凭据三级匹配（GITX-13）**：判据是**读请求的鉴权头**（精确 / 通配 / 无头三态）+
  **行徽标**（「凭据已存」在场/缺席）。落库顺序口径见 §3.2。
- **轮换 / 删除生命周期（GITX-14/15）**：两者判据同形——**「不编辑挂载」也会立即释放**：
  凭据保存（轮换）/ 凭据删除后 tab 数归零 + 状态条 `已关闭 2 个标签页（挂载已释放）`，
  再「打开」后读请求头按**当下库态**解析（轮换 → 新 token；删除 → 无 authorization 头
  = 匿名——旧实例已从注册表摘除）。删除另断**徽标实时查库**：条目删除后台账行
  「凭据已存」即时消失（`recordHasCredential` 实时查 `gitCredentialTokenByKey`）——
  **不再需要「重新保存挂载」才落空**。
- **形态异常四缝（GITX-23/25/27/24）**：四缝分别是 GitHub commits 缺 sha / GitLab 项目
  缺数字 id / GitLab commits 缺 id / GitLab tree 非数组；判据是**探测/状态条的专属文案**
  + **「未解析前不再往下走」的请求面缺席**（GITX-23 无 trees、GITX-25 无 commits/tree、
  GITX-27 无 tree、GITX-24 源下无子行）。四缝均**不静默降级**（不把异常当空 ref/空清单）。
- **探测面语义（GITX-09/23/25/27/31）**：探测走**独立函数**（`probeGithubDirect` /
  `probeGitlabDirect`），**不建 store 实例**（免缓存副作用）。判据分两面：**回显文案**
  （`连接成功：N 个文件，ref <8位>，延迟 N ms` + 截断注记）与**请求面**
  （GITX-09 恰 1 次 trees 且不做 BFS；GITX-31 与打开路径同构地走一次 prefix 下钻）。
- **GitLab 主机名归一（GITX-17）**：判据是**面板行数恰 1**（同 storeId 去重，不是两行）
  + **请求基址串**恒为 `https://gitlab.test/api/v4/…`（无 scheme 被补 https、尾斜杠被剥）。
- **git 表单编辑预填（GITX-18）**：判据是**字段值回填**（label/owner/repo/ref/prefix）
  + **PAT 不回填**（`#vv-mm-secret` 空——凭据库引用语义）+ **mode select 禁用**与
  `GitHub/GitLab 挂载仅支持浏览器直连` 提示。注：未连接服务器时 mode select 亦因
  `last === null` 禁用，故**判别性锚是 gitProxyBlock 提示文案**（git 专属）。
- **复核补入的十一面判据（GITX-32~42）**：
  - **GitLab 读取面错误族（32/33）**：读失败落**错误卡**（`.vv-error-detail`），404 与
    GitHub 侧**同码**（共用 `errors.git.not-found` 单码，平台词经参数注入）、401 是 GitLab 自己的认证
    提示；判据含「不含 GitHub 字样」（双平台分键）与「不含错误体采样片段」。
  - **GitLab 打开面错误族（34/A、34/B）**：清单层（`loadManifest` 内 `ensureGitOk`）
    的 401/429 落**状态栏**（源级加载失败面），与 GITX-26 的探测面同键不同面；
    429 的措辞与 GitHub 分键（状态条历史中不含 `GitHub API 限速`）。
  - **显式 PAT 优先（35）**：`gitTokenOf` 三态优先级第一档——表单填 token 时记录存
    `secret` 且**不建库条目**，读请求头是表单里的 PAT 而非库里的 token。
  - **namespace 精确命中（36）**：`namespace = 项目路径剥末段`（`grp/rp` → `grp`）的
    切片逻辑由「请求带 PRIVATE-TOKEN」钉死，与 GITX-16 的通配回落构成两态对照。
  - **submodule 跳过（37/A、37/B）**：两条路径（递归清单归一 + BFS 收集）都只收 blob，
    `type:'commit'` 条目既不入清单也不入队（无递归面——反目标）。
  - **prefix + 截断 → BFS 的回补组合（38）**：BFS 路径的 `mountPrefix` 回补（`:682`）
    与递归路径的回补（`:706`）是两段代码，本条把两者组合到同一场景（树面挂载相对、
    raw 面仓库相对）。
  - **raw URL 逐段编码（39）**：`repoPath.split('/').map(encodeURIComponent).join('/')`
    的编码分支（`#` → `%23`、空格 → `%20`）由「文件名含空格与 #」触发。
  - **Git 侧配置变更的记录清理（40）**：prefix 变更 → storeId 变更 → 旧记录必须被删
    （`MountsManager.svelte:300-303`）。判据落在**面板行数 + IndexedDB 记录面**
    （旧 id 缺席、新 id 在场、direct 记录恰 1 条），与 MMX-06 的 S3 侧同款。
  - **组④覆盖语义标题（41）**：`credOverwrite` 派生（同 host+owner 命中既有条目，
    host 段与落库键同一 normalizeGitHost 归一口径——L5）→ 表单标题在
    「＋ 添加凭据」与「更新既有凭据（同 host+owner 覆盖）」之间切换。
  - **GitHub 凭据库主机归一匹配（42）**：L5 匹配面归一（2026-11-29 用户拍板翻转 d1
    「维持现状」）——条目落库键与查询键双侧 normalizeGitHost 同权归一，条目 host
    写成 `https://github.com` 与挂载侧 `github.com` **同键命中**（本条是原「逐字
    匹配恒匿名」钉现状轮次的**断言方向翻转**，该轮原文已在 GITX-42 行内预告）。
  - **GitLab 双表单落库归一同键（43）**：判据两层——组④行数恒 1（同键覆盖）+ 读
    请求带**重提后**的 token（T2，证明命中的是同一条目而非两条并存）。
  - **老形态失配作废（44）**：判据三层——徽标不在场（存在性锚先行）、读请求无
    PRIVATE-TOKEN（匿名）、IndexedDB 直读老条目仍按原 id 原形态在库（**无迁移**
    ——不改写老键、不生成归一键副本）。读链 `gitTokenOf → gitCredentialTokenByKey`
    是 credentialKey 精确键查库、**不经匹配面归一**——已携老形态 credentialKey 的
    既有记录在老条目仍在库时照常取到 token（mountsSync.test directConfigOf 锚钉死），
    本条只钉「新挂载匹配面」的失配语义。
  - **归一形态新建条目的三面一致（45）**：判据是**三个面的逐字等值**——①**落库键**
    （IndexedDB 直读 gitcred 条目 id == `gitcred:https://gitlab.test:grp`，归一形态：
    `normalizeGitHost` 补 scheme 后落库）；②**展示面**（组④该行文本含**原文**
    `gitlab.test:grp`，且**不含**归一形态的带 scheme 串 `https://gitlab.test`——
    `rec.host` 保留表单原文，仅展示面用）；③**直连记录面**（直读直连挂载记录的
    `credentialKey` == `https://gitlab.test:grp`，归一形态）。展示面的负断言是真正的
    **判别点**：`credRow` 以 `hasText` 子串匹配定位行，归一串 `https://gitlab.test:grp`
    亦含 `gitlab.test:grp` 子串 → 行仍能定位，只有负断言能把「展示面被改成归一形态」
    这一回归翻红。三面之外再补**引用链闭合**（徽标「凭据已存」在场 + 读请求头带
    `PRIVATE-TOKEN: T1`）——`recordHasCredential` 实时查库命中 + `gitTokenOf` 取到
    条目 token，证明 `credentialKey` 真解析到条目而非仅字符串落库。与 GITX-44 互补：
    44 钉老形态**不迁移**，本条钉归一形态**新建条目**的落库键与引用键。
  - **通配凭据跨拼写命中（46）**：判据分三层——**命中存在性**（挂载行「凭据已存」
    在场，跨拼写经 normalizeGitHost 归一后与通配条目同键）、**读请求鉴权头**
    （`PRIVATE-TOKEN: GLT`——通配条目 token 真正上头，非仅徽标在场）、**负断言**
    （同主机另一 owner 的精确条目与另一主机的通配条目之 token 均不上任何请求头）。
    命中分支的判别锚是「目标 owner 的精确条目**缺席**」——`resolveGitCredential`
    先查精确 owner 再回落通配 `*`，精确条目缺席才使命中只可能来自通配分支（否则
    本条会退化成 GITX-36 的精确命中面）。既有 GITX-13/16 的通配条目与挂载侧**拼写
    相同**、GITX-42/43 的跨拼写只覆盖**精确 owner** 档——本条补「通配 owner 档 ×
    跨拼写」这一未覆盖组合。
  - **网络不可达 → CORS 特征化文案（47）**：判据分三层——**逐字节**（探测面
    `.vv-mm-probe` 与树源级常驻详情块 `.vv-error-detail` 各等于
    `errors.git.github-cors-failure` 的 zh 译文整段，前缀分别为 `mounts.probe.fail`
    与 `tree.src.loadFailed`）、**判别负断言**（GitLab 侧同码文案片段缺席——两版
    共享片段仅「网络不可达」，故判别锚取平台词与 CORS 引导段）、**裸码负断言**
    （码形态与目录键形态均不得上屏）。GitLab 侧此前只有 GIT-04b 的**前缀级**断言
    （`连接失败：GitLab 直连失败：实例 CORS 未配置或网络不可达`——尾部可操作引导段
    改错不翻红），本条把 GitHub 侧从零断言补到整段逐字节，并补齐两侧共有的裸码
    负断言。三个呈现面（探测面 / 状态栏 / 常驻详情块）同文案，判别力来自**负断言**
    而非正面文案（正面文案两平台共享前缀，负断言才钉住「GitHub 侧专属面」）。

### 3.2 已知口径与边界（现状记录，非缺陷）

- **GitLab 清单面请求计数的取样点**：GitLab 的根 `listChildren` **每次都重拉清单**
  （`loadManifest` 无缓存——GitLab 无 commits 解析的廉价探测面，重拉即刷新，
  `directGit.ts:982-987`），而文件 tab 的新增会让文件树的来源派生重算 → 根
  `listChildren` 再跑一轮 → **树请求再发一次**。故本域对 GitLab 挂载的清单面
  请求计数一律取在**树渲染完成、尚未点开文件**的时点（projects + tree = 2）。
- **GitLab 读取面条数不作精确值断言**：GitLab 清单条目不带 size（core 的
  `loadManifest` 只收 path/sha——`directGit.ts:960-963`）→ `source.size` 恒 null →
  dispatcher 走「head 探测 + 全量补拉」两段读（`dispatcher.ts:429-433` 与
  `:556-560`），且渲染 effect 可能再重跑一轮添一次 head 读——实测总条数为 3
  （2026-11-20 第二轮门禁：12/12 样本一致），但该条数受渲染时序影响、非本域契约，
  精确值断言会在时序漂移时假红。故读请求改用三条稳定判据：**目标 URL 去重后恰 1 个**
  （读只落在目标文件上——错寻址即翻红）、**条数 ≥2**（两段读形态在，退化为单请求即
  翻红）、**鉴权头**（带 / 不带 `PRIVATE-TOKEN`）。GitHub 侧因清单条目带 size
  （`source.size` 已知）走单次全量读，读请求恰 1 次是可作精确值断言的。
- **GitLab 读取面的请求计数须排除 git 可用性探测读**：文件渲染完成后
  `ViewerPane.svelte:1076` fire-and-forget 调 `probeGitAvailability`，对**一切来源**逐级
  探 git 仓库——每级先读 `.git` 判形态、非 gitdir: 文件回落读 `.git/HEAD`
  （`git/gitProbe.ts:71-105`，2026-12-22 D1 读序）——远端 git 直连挂载的清单面
  永不含 `.git`（GitLab tree API 不暴露 `.git`），两读恒 404 → 负缓存同会话不重试
  （`gitProbe.ts` 失败口径）。其 URL 形态是**全路径 encodeURIComponent 之后**的
  `.git`（形态判别读）与 `.git%2FHEAD`（回落读，`%2F` 亦可能小写 `%2f`）
  （`directGit.ts:1004-1006`），故按 `/.git/HEAD` **字面**过滤不命中——须按编码形态
  判定（`isGitProbeRead`：`.git` 按完整路径段匹配，段界 `%2f`/`/`/串尾/`?`/`#`，
  `.gitignore` 等 `.git*` 同名业务文件不误伤）。该读与业务内容读不同源：去重/条数
  断言一律排除后统计（`b-mounts-direct-stores.spec.ts` 的 `isGitProbeUrl` 同款口径——
  S3/DAV 侧 URL 未编码，pathname 段匹配即命中）。该探测读是**渲染后**的
  fire-and-forget，落地时刻受时序影响，故只能「排除」不能「断言其存在」。GitHub 侧
  read 为清单门控（清单未含的 path 本地即抛 not-found，零网络请求）——探测读在
  GitHub 侧不产生请求，剥离逻辑对齐 GitLab 形态防御性保留。

- **GITX-13 三级匹配的落库顺序**：产品语义是「精确 owner → 通配 `*` → 未命中=匿名」
  （`mountsSync.ts:413-422`），**通配条目对同 host 的全部 owner 生效**。因此「匿名」
  态只在**该 host 下尚无任何命中条目时**可观测：三个挂载中 alice（精确）在精确条目
  入库后保存、bob（通配）在通配条目入库后保存、**carol（匿名）在通配条目入库前保存**
  （记录面 `credentialKey` 落空 → 匿名）。若三个挂载都在通配条目入库后保存，carol 会
  同样回落通配——这是产品语义而非缺陷，故本域按上述顺序落断言（产品行为未改动）。
- **GITX-15/16 的「徽标实时查库」（D-8 翻转面，2026-11-21）**：`hasCredential`
  （`recordHasCredential`，`mountsManager.ts:446-458`）对 git direct 记录以
  `credentialKey` 作**候选**——实时查凭据库（`gitCredentialTokenByKey`）命中才显示
  「凭据已存」；`secret` 非空的记录（挂载自带 PAT / S3·WebDAV 密钥）恒显示。凭据条目
  删除后台账**即时消失**，不再需要「重新保存挂载」才落空。本条是 2026-11-20
  「钉现状」轮次断言方向的**翻转**：原口径为「记录面 `credentialKey` 在场即显示徽标；
  删除后同会话复用存活实例仍带旧 token，刷新才真降级」。
- **GITX-18 的 mode select 禁用**：未连接服务器时 `disabled={last === null || isGitBackend}`
  两个条件同时成立，禁用状态本身不区分 git 与非 git；git 专属判别锚是
  `mounts.form.gitProxyBlock` 提示（`MountsManager.svelte:651-660`）。

### 3.3 全域回归护栏

- 既有直连族 `b-git-remote-mounts.spec.ts` GIT-01~06 的**全链 happy path**（GitHub 匿名
  全链、GIT-02 编辑保存释放链、GIT-04 GitLab Link 两页链、GIT-05 快照恢复查库）零翻转：
  本域只新增失败/边界形态与凭据生命周期形态，不改主链语义。
- 截断文案四处**互不串味**：BFS 侧超限文案（`BFS 逐目录请求超过 1000 次上限`）与目录级
  truncated 文案（`tree API 目录级 truncated`）分属两键，GITX-02/29 断前者/后者、
  GITX-03 断前者；GitLab 2 万条目文案第三键（`GitLab 树清单超过 20000 条目上限`）。
- 凭据库三处生命周期动作（重提覆盖 / 删除 / 保存挂载）各自独立：GITX-14 断「重提覆盖
  即释放并换新 token」、GITX-15 断「删除即释放 + 徽标即消 + 降级匿名」、GITX-16 断
  「删除通配条目即释放 + 徽标即消 + 查库未命中 = 匿名」——三者的状态条/请求头后果互不
  覆盖。**「保存挂载即释放并按当下库态重建凭据引用」链**（直连保存 → 释放同 id 实例）
  由兄弟域 `b-git-remote-mounts.spec.ts` GIT-02 ⑤ 钉死（本域 GITX-16 子情形 B 原以
  「编辑保存」兼测该链，D-8 翻转后该步不再必要——徽标直接消失，保存步从用例移除）。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-git-direct-stores.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名；spec 之间不互相 import，mock/hash8/IndexedDB 装置副本内联在本文件内） |
| project | `chromium` + `mobile` **双 project 均跑**（本域断言与视口无关；移动端 ≤900px 文件树收抽屉，树行点击经 `openDrawerIfNarrow`/`closeDrawerIfOpened` 适配，`.vv-tree-row` / `.vv-tree-src-label` 计数与状态条历史读取均走页内 evaluate，与视口无关） |
| 预览面 | `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`（playwright.config `webServer` 自动拉起，`baseURL=http://127.0.0.1:4173`）；本域**不连服务器**（直连挂载不经服务器注册面，仅用 `vite preview` 伺服前端） |
| 外网依赖 | **零**。GitHub 目标经 `page.route` 拦 `api.github.com` + `raw.githubusercontent.com`（真实域名形态——GitHub 域名固定无法指 fake host）；GitLab 目标经 `page.route` 拦自建域 `https://gitlab.test/**`（route 在网络栈前拦截，不解析 DNS） |
| SW | **不 block**（沿用 `b-git-remote-mounts` / `b-mounts-direct-stores` 口径）：mock 目标为 `api.github.com` / `raw.githubusercontent.com` / `gitlab.test`，不在 SW 运行时缓存路由表内（`apps/web/vite.config.ts` 的 runtimeCaching 只覆盖 grammars wasm / jsdelivr npm / file-viewer 资产等窄模式），请求不经 SW 缓存路由，`page.route` 可见 |
| 桌面跳过 | 无（双 project 均跑；本域无桌面专属断言面） |
| 用例时限 | 绝大多数 `test.setTimeout(60_000)`；GITX-10 `120_000`（200 页 × 100 条目串行拉取）；**GITX-03 `180_000`**（1000 次串行 route 往返不可忽略，与兄弟域 MMX-07 对齐取 180s）；GITX-13/14/15/16/21 `90_000`（多轮挂载打开/读/刷新链）；状态条历史轮询上限 20s；全域 47 个场景编号 / 51 个 test × 2 project = 102 次执行 |

### 4.2 数据清单

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| GitHub commit sha | `GH_COMMIT = 1234567890abcdef1234567890abcdef12345678`（40 位 hex；sha8 = `12345678` 用于探测回显断言）；GITX-08 另用 `abcdef0123456789abcdef0123456789abcdef01` | 全部 GitHub 场景 |
| GitHub 清单（截断形） | recursive trees → `{truncated:true, tree:[]}`；非递归 trees 按 sha 分发（commit sha→目录条目、子树 sha→blob 条目）；BFS 形：每次返回 1 个 tree 条目（sha = `d{seq 十六进制补 8 位}`，队列持续扩张） | GITX-01/02/03 |
| GitHub 清单（prefix 形） | 单段：commit sha→`[{path:'docs',type:'tree',sha:'cccc3333'}]`，recursive cccc3333→`[{path:'guide.md',type:'blob',sha:'dddd4444'}]`；多段：commit sha→`[{path:'a',…}]`、aaaa1111→`[{path:'b',…}]`、recursive bbbb2222→`[{path:'g.md',…}]`；截断形：aaaa1111→`{truncated:true,tree:[]}`；段缺失：commit sha→`[]`；段非 tree：commit sha→`[{path:'docs',type:'blob'}]` | GITX-04/22/28/29/31 |
| GitHub 清单（正常形） | recursive trees → `{truncated:false, tree:[{path:'a.txt',type:'blob',sha:'blob1111',size:9}]}`；GITX-09 形：2 个 blob + `truncated:true`；GITX-13 形：按 ref 分发三个 commit sha（`a`×40 / `b`×40 / `c`×40），各带 1 个 blob（`alice.txt`/`bob.txt`/`carol.txt`）；GITX-37 形：含 `type:'commit'` 的 submodule 条目 `mod`；GITX-39 形：文件名 `a b#c.txt` | GITX-05/06/08/09/12(github 侧)/13/14/15/16/17/18/20/21/22/37/39 |
| GitHub 非递归 trees（drill/BFS 面） | **条目数组在响应体的 `tree` 键下**（core 读 `t.tree`）——mock 的 map 值支持「条目数组」与「完整响应体」两形态，数组形态自动包成 `{sha,truncated:false,tree:[…]}`；GITX-02 形：带 ghost 条目 `ghost.txt`（防线失效则它落成树行）；GITX-29 形：`aaaa1111` → `{truncated:true,tree:[]}`（中间树截断）；GITX-38 形：drill 子树清单截断 → BFS 从子树 sha 起展开 | GITX-01/02/04/22/28/29/31/37/38 |
| GitHub blobs 响应 | `{content:'YmxvYiBib2R5', encoding:'base64'}`（= `blob body`）；sha 段恒取自清单里的 blob sha | GITX-05/20 |
| GitHub raw 响应 | 正常：按仓库相对 path 分发（`docs/guide.md`、`a.txt`、`a/b/g.md`、`alice.txt`/`bob.txt`/`carol.txt`）；异常态：恒 401 / 恒 403（可带 `x-ratelimit-remaining:0`）/ 恒 404 | GITX-01/04/05/06/08/13/14/15/20/21/22 |
| GitHub 网络不可达响应 | `api.github.com` 全请求 `route.abort()`（网络层失败——fetch 抛 `TypeError`；mock 装置先装、abort 路由**后**注册以覆盖其 fulfill 处置）；被拦请求的 URL 收进数组作形态锚（判第一跳是 `/commits/`） | GITX-47 |
| GitLab 项目/提交响应 | `/projects/{enc}`→`{id:42}`（缺 id 形→`{}`）；`/repository/commits/main`→`{id:'e'×40}`（缺 id 形→`{}`） | GITX-10/11/12/16/17/24/25/26/27/30 |
| GitLab tree 响应 | 满页形：每页 100 条唯一条目（`f{page}_{i}.txt`）、**不带 Link 头**（退化 page 参数路径）；短页形：首页 100 条 + `page=2` 3 条；prefix 形：条目 `path='sub/a.txt'`（仓库相对）或 `path='a.txt'`（相对 prefix）；非数组形：`{"message":"login"}`；错误态：tree 恒 401 / 恒 429（打开面清单层） | GITX-10/11/12/16/17/24/30/34 |
| GitLab files/raw 响应 | 按解码后的仓库相对 path 分发（`sub/a.txt`、`a.txt`）；URL 恒含 `%2F` 编码；错误态：恒 404 / 恒 401（读取面错误族） | GITX-12/16/17/30/32/33 |
| 直连挂载表单字段 | `#vv-mm-backend`(select: github/gitlab) / `#vv-mm-label` / `#vv-mm-owner`（github） / `#vv-mm-endpoint`（gitlab host） / `#vv-mm-repo`（repo 或项目） / `#vv-mm-ref` / `#vv-mm-secret`（PAT，可空） / `#vv-mm-prefix` | 全部场景 |
| 挂载记录面读回 | IndexedDB `mounts` store 直读（`getAll`）——Git 侧配置变更的旧记录清理链用（旧 id 缺席 / 新 id 在场 / direct 记录恰 1 条）；凭据库侧读 gitcred 条目 id（落库键归一形态逐字等值） | GITX-40/44/45 |
| 组④凭据表单字段 | `#vv-mm-cred-host` / `#vv-mm-cred-owner`（`*` 通配） / `#vv-mm-cred-token` / 「＋ 添加凭据」「保存凭据」「删除」 | GITX-13/14/15/16/19/41/43/45/46 |
| IndexedDB 装置 | 直写 `mounts` store（`githubdirect:` 记录）与 kv `workspaces` 快照（tab 的 path = `ghost.txt`）；库打开走免版本 open + 五 store 幂等补建 | GITX-21 |
| 页内录制器 | 状态条历史（MutationObserver 采 `.vv-statusbar` 文本变化，4s 一次性提示通道的可靠读法） | GITX-01/02/03/10/24/28/29/47 |

### 4.3 mock 纪律

- **预检必答**：route 处理器**先判 `req.method()==='OPTIONS'` 并回 200 + CORS 头**
  （`access-control-allow-origin: *` +
  `access-control-allow-headers: authorization,content-type,private-token` +
  `access-control-allow-methods: GET,OPTIONS`）——带凭据的跨域请求浏览器先发预检，
  漏应答则浏览器直接拒绝响应，所有带凭据的 raw/blobs 断言全红。预检**不计入**任何
  请求计数（api/raw/tree 各计数只统计真实 GET）。
- **Expose 头必带**：响应头含
  `access-control-expose-headers: link,x-ratelimit-limit,x-ratelimit-remaining`
  ——`ensureGitOk` 的限速判定（读 `x-ratelimit-remaining`）与 `parseLinkNext` 的分页
  读头都以「跨域可读该响应头」为前提；漏 Expose 则限速判定恒不成立（403 无限速文案）
  且分页恒走退化路径。
- **未命中兜底 404**：未命中形态一律 404（不返回 200 空体——静默假绿温床，读错
  key/path 也会显式翻红）。
- **trees 响应的条目数组在 `tree` 键下**：GitHub trees API 的响应体是
  `{sha, truncated, tree:[…]}`（core 读 `t.tree`——`directGit.ts:676`/`:704`）；把条目
  数组放在**顶层**会被 core 读成空清单且**不报错**（树空、零子行、无失败提示）——
  mock 侧因此提供两形态入口：map 的值可直接给条目数组（自动包成
  `{sha,truncated:false,tree:[…]}`）或给完整响应体（需 `truncated` 标记时用）。
- **confirm 对话框：监听先挂、点击后等**：`window.confirm` 触发的 dialog 事件会让
  Playwright 的 click actionability 一直等它被处理——「先 `await click` 再
  `await dialog.accept()`」会互锁至用例超时（2026-11-20 首轮门禁实证：GITX-15/16/19
  三例 click 超时）。正确形态是先 `page.waitForEvent('dialog').then(d => {…; void
  d.accept(); …})` 挂上处理器，再 click，最后 await 那个 promise 取文案
  （`b-git-remote-mounts.spec.ts:589` 同款）。
- **GitLab 恒不发 Link 头**：本域 GitLab mock 不下发 `link` 响应头，分页恒走
  `page` 参数退化路径（GITX-10/11 的判据即建立在此）。
- **网络不可达用 abort 模拟，且 abort 路由须后注册**：GitHub 域名固定无法指 fake
  host（只能拦 `api.github.com` 真实域名形态），网络层不可达以 `route.abort()`
  表达——浏览器网络栈失败 → fetch 抛 `TypeError` → `rawFetch` 转 CORS 特征化码
  （`directS3.ts:528-534`）。Playwright 的路由匹配是「**后注册者先命中**」（RouteHandler
  以 `unshift` 入队，命中即 return）——故 mock 装置先装、`abort` 路由后注册才能覆盖
  mock 的 fulfill 处置（与 GITX-07 逐次换 mock 的依赖同源）。若误序（abort 在先），
  mock 会正常应答、探测面回显「连接成功：…」——逐字节断言立即翻红，无静默假绿。
- **跨平台同码文案必须作判别负断言**：GitHub/GitLab 的 CORS 特征化文案**两版不同**
  （`api.github.com 恒支持 CORS` ↔ `实例 CORS 未配置…自建实例需管理员放行`），但
  **共享片段**为「网络不可达」——故正面文案相同片段不能作判别锚，判别必须落在
  平台词与平台专属引导段上（负断言），否则「两平台串味」不翻红。
