# Git 信息面板 e2e — 场景（GIT 域）

> 来源：spec `docs/superpowers/specs/2026-10-31-git-panel-design.md`（§2 机制 isomorphic-git 纯前端 / §3 四信息面 / §8 实现裁决记档）+ plan `docs/superpowers/plans/2026-10-31-git-panel.md`（Task 2 GIT-01..04、Task 3 GIT-05..08）。本文档为该域收册文档：既有 GIT-01..08 转录现状脚本，GIT-09..12 为测绘差距新增锚（detached HEAD / blame 200 截断 / diff 截断上限 / untracked 无 diff 提示态），GIT-13 为 `.git` 文件形态锚——worktree gitdir 指向子树外的保守负例（2026-12-21 补强批）+ 子树内 gitdir 实体正例 GIT-13/正（2026-12-22 D1 修复批），GIT-14 为远端来源 Git 面板 × 服务端 watcher SSE changed 实时刷新锚（2026-12-22 Task 16）。

## 1. 目的与来源

- **现状 e2e 文件**：`apps/web/e2e/b-git-panel.spec.ts`（GIT-01..14；夹具先例：mkdtemp + execSync 真实 git 仓库——三 commit 两作者、CRLF 钉死 `core.autocrlf=false`、未提交改动、untracked、无 .git 对照目录；serverHarness 全链路连接）。
- **实现锚**：探测 `apps/web/src/lib/git/gitProbe.ts`（向上 ≤5 级，每级先读 `.git` 判形态——`gitdir:` 文件解析指向并校验「子树前缀内 + store 内可达」，读失败/非 gitdir: 内容回落读 `.git/HEAD`；目录缓存/负缓存）+ `gitWorker.ts:273-280`（probe-head：detached → `ok:true` 无 branch）；信息卡 `apps/web/src/lib/GitSection.svelte:379`（分支位 `{phase.headOk ? (phase.branch ?? '（游离 HEAD）') : '不可用'}`）、`:397-398`（blame 说明行插值 `BLAME_MAX_COMMITS`）、`:76-82`（diffLabel 模式标注）、`:222`（untracked diff empty 态 note「未跟踪文件无 diff（HEAD 树无此路径）」）；截断常量 `apps/web/src/lib/git/gitDiff.ts:20/24`（`DIFF_MAX_ROWS=2000` / `BLAME_MAX_COMMITS=200`）+ `:291-293`（截断尾注文案「diff 过大已截断（上限 N 行 / …KB），仅显示前段」）。
- **测绘差距**（本文档新增面）：GIT-01..08 全部常规分支/干净仓库形态，**detached HEAD（spec §3.1）、blame 200 截断（spec §3.2）、diff 截断（spec §3.3——现仅 `gitDiff.test.ts:227-228` 常量语义单测，e2e 零锚）、untracked 无 diff 提示态（spec §3.3——GIT-03 只锚状态行，diff 折叠区提示态零锚）**四面零覆盖。

## 2. 场景清单

### 2.1 既有面（现状脚本已锚）

| 编号 | 落点 | 锚要 |
| --- | --- | --- |
| GIT-01 | `b-git-panel.spec.ts:236` | 信息卡字段（分支 main / CRLF 文件状态 clean 红线 / 末次提交短 hash=c2 该文件口径 / 作者 / 相对时间 / subject）+ 三元切换器显隐合并、默认落位属性 |
| GIT-02 | `b-git-panel.spec.ts:263` | touched 保持 + modified 黄点（切文件 Git 段随行） |
| GIT-03 | `b-git-panel.spec.ts:282` | untracked：灰点 + 「未跟踪」+ 末次提交「无（未跟踪文件）」 |
| GIT-04 | `b-git-panel.spec.ts:294` | 无 .git 来源：切换器整体不出现 + probe 负缓存（二次打开零新增 .git 请求，route 计数=4——nogit 级与根级各 2：`.git` 形态判别 + `.git/HEAD`，2026-12-22 D1 读序） |
| GIT-05 | `b-git-panel.spec.ts:349` | diff modified 模式：工作区 vs HEAD，+/− 行着色计数钉死（1+1−） |
| GIT-06 | `b-git-panel.spec.ts:370` | diff clean 模式：HEAD^ vs HEAD（blobAt 首父链） |
| GIT-07 | `b-git-panel.spec.ts:388` | 文件历史 ≤50 列表 + 展开详情（full hash / 提交者 / 逐提交 diff 基线=文件史前条目）+ 单开互斥 |
| GIT-08 | `b-git-panel.spec.ts:415` | blame hover 浮层字段（作者/日期/subject/未提交哨兵）+ 滚动即收 + 先滚后悬两段式 |

### 2.2 新增面（测绘差距锚）

| 编号 | 前置条件 | 步骤 | 期望 |
| --- | --- | --- | --- |
| GIT-09 | 夹具 repo 追加 `git checkout --detach`（beforeAll 装置期对独立小 repo 或专用文件执行，不污染 GIT-01..08 的 main 分支载体）→ 连接打开该 repo 文件 → 激活 Git 段 | 读信息卡分支位 | detached HEAD（spec §3.1）：分支位显示「（游离 HEAD）」非分支名（`gitWorker.ts:276` currentBranch detached → `{ok:true}` 无 branch → `GitSection.svelte:379` 兜底文案——**注：实现为固定文案，非任务简报所拟「短 hash 标注」，以实读为准**）；状态/末次提交行不受游离态影响（clean + 短 hash 照常） |
| GIT-10 | 夹具 repo3：单文件 201 次快提交（`execSync` 循环 append+commit，beforeAll 一次性构造；末次提交后文件 clean）→ 打开该文件激活 Git 段 | ① 读 blame 说明行；② hover 任一行读浮层包围盒；③ 对照：切 GIT-01 夹具的 crlf.txt（2 提交，未超限）读同一说明行 | ① 说明行文案含「文件历史超 200 提交仅最近 200 参与归属」（`GitSection.svelte:398` 插值 `{BLAME_MAX_COMMITS}`=200，gitDiff.ts:24）；② hover 浮层不越窗：fixed 定位浮层 boundingBox 完整落在视口内（四边 ≤ 视口边界，spec §3.2 浮层不越窗）；③ **常驻模板对照**：未超限文件同文案在场——说明行为固定模板非条件文案（渲染条件仅 `phase.commit !== null`，`:397`），「超 200」措辞为模板常量、不随当前文件历史数变化 |
| GIT-11 | 夹具 repo4：文件首提交少量行 + 第二提交追加 >2000 行（如 2500 行）未提交（modified）→ 打开激活 Git 段展开 diff | ① 读折叠钮与 diff 区；② 读 `.vv-git-diff-stat` 统计与着色行计数 | 截断尾注可见：`.vv-git-diff-trunc` 含「diff 过大已截断（上限 2000 行」（gitDiff.ts:291-293 + DIFF_MAX_ROWS:20）；stat 按**全量口径**钉死（gitDiff.ts:210/220「全量统计（含截断未显示部分——git diff --stat 同口径）」知情裁决）：夹具全量 +2500/−0 与窗内着色 1999 add **刻意不等，两面各自钉死**（2026-11-03 复审回写：原拟「stat=窗内着色行数」期望与实现矛盾，e2e 按实读行为落地，实现改窗内口径时本锚红即再回写）；渲染行数 ≤2000 有界 |
| GIT-12 | GIT-03 装置（untracked `new.txt`）→ 打开激活 Git 段 | ① 读 diff 折叠钮文案；② 点开折叠区读内容 | ① 折叠钮标注「（未跟踪文件无 diff）」（`GitSection.svelte:80` diffLabel `commit === null` 分支）；② 展开后为提示态非空 diff：`.vv-git-diff-row-add`/`-del` 计数 0、note「未跟踪文件无 diff（HEAD 树无此路径）」可见（`GitSection.svelte:222` empty 态）——无截断尾注、无报错卡 |
| GIT-13 | 夹具 `buildGitFixture` 追加真实 `git worktree add ../wt -b wt-branch`：`wt/.git` 为**文件**，内容 `gitdir: <fixtureRoot>/repo1/.git/worktrees/wt`；连接后打开 `wt/a.txt`（`page.route` 计数 `.git` 读取） | ① 探测链路已跑：`wt/.git`（形态判别）+ 根 `.git` + 根 `.git/HEAD` 三次读取（2026-12-22 D1 读序，同 GIT-04 计数门）；② **保守判不可用**：`.vv-right-switch` 计数 0、`Git` 切换钮计数 0、`.vv-git` 计数 0、零 `.vv-error-card`，正文正常渲染（真实机制：probe 先读 `wt/.git` → 读到 `gitdir:` 内容 → 解析目标（宿主绝对路径按 store 根相对解释）→ **前缀模型拒绝**（目标不以 `wt/` 开头）→ 本级不可用不触达目标读取，继续向上根级两读皆 404）；③ 主仓对照：折叠 `wt` 后打开 `repo1/a.txt` → Git 钮出现、`.vv-git` 信息卡可见、分支行含 `main` |
| GIT-13/正 | 夹具 `buildGitFixture` 追加 `sub/`（2026-12-22 D1）：真实 git 仓库（`init -b main` + 单 commit，HEAD/objects/refs/index 完整）平移 `.git` 目录为 `sub/gitdir-entity/` 实体 + 手写 `sub/.git` 文件内容 `gitdir: gitdir-entity`（相对目标收敛 `sub/` 子树内——git 原生 worktree 写宿主绝对路径必在模型外，正例须手工构造）；连接后打开 `sub/x.txt`（`page.route` 计数 `.git` 读取） | ① 探测正分支通道证据：`sub/.git` 文件读取已发生（形态判别读法）、`sub/.git/HEAD` 从未发生（.git 是普通文件，读它必 404）；② **判可用**：Git 钮出现（probe 命中 repoDir=`sub`）、`.vv-git` 信息卡可见、分支行 `main`、状态行「无改动」（clean 点）、末次提交短 hash = `sub` 唯一提交、说明行「sub worktree-form carrier commit」（worker 链 isogit 全命令经 discoverGitdir 原生跟随 gitdir 文件，适配层前缀映射 `sub/gitdir-entity/…`） |
| GIT-14 | 真实 server（serverHarness，`--root` 夹具）connect → 打开 `repo1/crlf.txt` → 激活 Git 段；先 `page.waitForResponse('/api/events', 200)` 等 SSE 挂连；Node `writeFileSync` 追加一行修改工作区（原字节备份，finally 还原） | ① 初始 `.vv-git-dot-clean` + 状态行「无改动」；② 写文件后同 tab 无切换：`.vv-git-dot-modified` 可见 + 状态行「已修改」（timeout 30s；服务端 watcher 500ms debounce → SSE changed → `refreshPaths` rev++ → GitSection rev 重拉）；③ 同一 tab 保持 active、tab 数不增；finally 还原原字节 |

## 3. 验收行为

- **GIT-09**：游离 HEAD 是只读探测的合法形态（`ok:true` 非 error），分支位文案为行为级验收基准；回归护栏：GIT-01 分支名 main 锚零翻转（同函数正常分支路径）。
- **GIT-10**：截断标注的验收形态是「常驻模板」——说明行渲染条件仅为有历史（`phase.commit !== null`，`GitSection.svelte:397`），文案固定含「超 200…仅最近 200」措辞，**不随当前文件真实历史数变化**：超限 repo3 文件与未超限 crlf.txt 对照（步骤③）读同一文案，两处同时在场即为「恒显」的可执行落点（若未来改为真值插值——未超限时措辞变化或行隐藏——本锚按行为变化处置并回写本文档）。浮层不越窗为 spec §3.2 几何承诺。夹具规模备案：201 commit `execSync` 循环在装置期秒级完成（CI runner 自带 git），单 repo 独立构造防污染既有夹具的 oid 断言（GIT-01/07 短 hash 锚）。
- **GIT-11**：截断是渲染层有界承诺（spec §3.3「>2000 行或 >200KB 截断 + 尾注」），stat 统计为全量口径（gitDiff.ts:210/220「全量统计（含截断未显示部分——git diff --stat 同口径）」知情裁决；2026-11-03 复审回写：原「计数窗内钉死防『统计全量、显示截断』错位」期望与实现矛盾——全量统计是实现的备案语义非错位，e2e 按 stat +2500/−0 全量与窗内着色 1999 两面各自钉死落地）；2500 行载体只触发行数门（工作区 ≈47KB < 200KB），bytes 门由单测向量覆盖不在 e2e 重复。
- **GIT-12**：提示态替代空 diff（spec §3.3「untracked 文件无 diff（提示态）」）；回归护栏：GIT-03 状态行锚、GIT-05/06 两模式折叠钮文案锚零翻转（diffLabel 三分支互斥）。
- **全域回归护栏**：右面板三元切换器为 OUT/GIT 两域共享组件——本文档任何锚落点后与 `b-code-outline` 定向同跑（切换器显隐合并与 touched 台账双域互证）。
- **GIT-13（`.git` 文件形态，2026-12-21 负例 + 2026-12-22 D1 正例）**：负例覆盖 `.git` 为文件、`gitdir:` 指向子树外的**保守不可用**分支——probe 先读 `wt/.git` 判形态读到 `gitdir:` 内容，解析目标（宿主绝对路径按 store 根相对解释）后**前缀模型拒绝**（目标不以 `wt/` 开头）→ 本级不可用不触达目标读取，判不可用、无 Git 段、不报错误卡；同 store 的 `repo1/a.txt` 目录形态 `.git` 正对照可用。正例（GIT-13/正）覆盖 **gitdir 指向子树内实体的判可用分支**（D1 起真实 store 可达——2026-12-21 批时该分支为产品缺口，`gitProbe.ts` 先读 `.git/HEAD` 导致 `.git` 文件形态读失败即判不可用，仅 fake store 单测可达；D1 修复为先读 `.git` 判形态）：`sub/.git` 文件相对目标收敛 `sub/` 子树内，probe 命中 repoDir=`sub`，Git 段出现 + 信息卡字段可读，worker 链 isogit discoverGitdir 原生跟随。读取失败口径不变：一切读失败 = 本级无仓库继续向上；坏指针等分支由单测覆盖（E1 矩阵状态由 Task 21 统一重算）。
- **GIT-14（远端来源 Git 面板 × SSE changed 实时刷新，2026-12-22）**：覆盖 remote store（serverHarness 连接）下 GitSection 的 `rev` 重拉链——服务端 notify watcher 检测工作区修改后经 SSE changed 推送，`refreshPaths` 使活动 tab `rev++`，`GitSection` `$effect` 依赖 `rev` 重拉信息卡，状态 clean→modified 无需切换 tab。残余直连 S3/DAV/Git 挂载来源的 Git 段显隐已由 **GITX-48**（2026-12-22 残余收口批 S-E4，`docs/e2e/git-direct-stores.md` §2）承接：S3 带 `.git/HEAD` 对象探测可用（Git 钮出现）/ DAV 无 `.git` 两读皆 404（切换器整体不出现）/ GitHub 直连清单外路径清单 miss 即抛零 raw 探测读（不可用）。

## 4. 环境与数据

- **通道**：server 套件形态保持 GIT-01..08 既有口径——`serverHarness.startVviewerServer`（mkdtemp 夹具为 `--root`，preview :4173 前端跨源连接，token/CORS 同款）；双 project 端口错开（chromium 8501 / mobile 8551）；打开文件走树点击真实全链路（连接→树→store→渲染→probe→GitSection）。
- **夹具扩展清单**（`buildGitFixture` 同期装置，均 `execSync` 构造）：repo2（GIT-09：单 commit + `checkout --detach`）；repo3（GIT-10：`e2e-blame.txt` 201 commits——首提交建文件、循环 200 次 `git commit --allow-empty -am` 或 append 空行提交）；repo4（GIT-11：`big-diff.txt` 首提交 1 行、第二提交追加 2500 行后保持未提交）；sub（GIT-13/正：单 commit 真仓库平移 `.git` 目录为 `gitdir-entity/` 实体 + 手写 `sub/.git` 文件相对目标——见 §2.2 该行）。注意 repo3 循环提交须改文件内容才计入 filepath 过滤 log（`git commit -a` 前追加换行即可）；各 repo 互不共享 HEAD。
- **移动端形态**：mobile ≤600px 右栏在抽屉内——Git 段交互断言保持抽屉展开（GIT-05..07 `openGitSection` 先例：段内交互全在展开态进行，操作代码区前才收抽屉）；GIT-10 浮层几何锚在 mobile 视口同样适用（375px 更易越窗，双 project 都断）。
- **离线确定性**：isomorphic-git 纯前端读 `.git` 字节，全链零网络（spec §2.1——不依赖 health capabilities、服务端零改动）；server 实例提供文件通道与 `/api/events` SSE watcher 通道（GIT-14：等 `/api/events` 200 挂连后写文件触达 changed；写文件在 `finally` 还原原字节，避免污染同夹具后续用例）。构建前置 `pnpm --filter web build:e2e`。
