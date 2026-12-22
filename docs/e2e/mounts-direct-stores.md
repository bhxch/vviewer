# S3/DAV 直连挂载链域（MMX-01~19）

## 1. 目的与来源

本域覆盖**浏览器直连**形态的 S3 / WebDAV 挂载（core 直连 store + 目录管理页组②
「前端配置挂载」记录面）的失败/重试链、双基址寻址形态、prefix 语义、三族错误文案、
prefix 变更清理、分页页数上限、无续传 token 的截断形态（**D-7 起与页数超限统一
抛明确错误**，不再静默半份清单），以及 DAV 直连**记录**删除链。

- 来源 spec/plan：目录挂载 spec §4 阶段三（直连 store：`packages/vviewer-core/src/tree/directS3.ts`
  / `directDav.ts`）、§5 阶段四（管理页 `apps/web/src/lib/MountsManager.svelte` +
  `mountsManager.ts` + `mountsSync.ts`）、终审 I-1（直连 watch 恒不支持的 per-source
  降级指示）与 I-3（凭据轮换即释放存活实例）；plan Task 1（core 直连工厂）+
  Task 2（管理页纯逻辑）+ 阶段四 e2e 收口。
- 现状脚本：`apps/web/e2e/b-mounts-direct-stores.spec.ts`（本域专属文件；spec 之间
  不得互相 import，mock 副本内联在本文件内）。
- 与既有覆盖的分工（不重复）：
  - `b-mounts-manager.spec.ts` MM-01~10、MM-20 —— 直连主链（S3 全链 MM-06 / dav 全链
    MM-07）、测试连接回显、代理注册对账、断连恢复、**编辑代理挂载全流程（MM-20：
    编辑预填凭据明文回填 → 改 label 指纹/id 变更 → DELETE 旧 rootIndex + POST 重注册
    新 rootIndex + 旧记录清理 + 行更新；他机注册编辑阻断 offsiteBlock 零注销零重注册
    ——S-D2 补锚，2026-12-22 残余收口批；direct 侧编辑面为 MM-18/MMX-06/MMX-10，
    proxy 侧注册面分叉由 MM-20 承接）**；**MM-08 尾部「记录删除 → 刷新
    落占位」与本域 MMX-09 的占位回落腿同锚**（占位回落由 AppShell 统一承接，与
    后端无关；MMX-09 的 DAV 特有增量在删除链前半段：删除记录后 store 实例仍存活、
    可新读一条未开过的文件）；
  - `b-mounts-deep.spec.ts` MM-11~19 —— S3 分页**正常两页链**（MM-15）、大目录
    性能锚、dav Range 降级（MM-17，DAV 侧 Range 被无视的同款分支）、直连凭据轮换
    （MM-18）、**proxy/运行时挂载**删除链（MM-19：`seedServerSession` +
    `/api/mounts` DELETE + `root=2`，非直连记录面）；
  - `b-git-remote-mounts.spec.ts` GIT-01~06 —— Git 直连族（GIT-06 是 git 记录的
    删除链，与本域 MMX-09 的 DAV 直连记录删除链不同族）。
- 本域覆盖的空白面（19 个场景编号 / 23 个 test）：失败/重试链、双基址形态、prefix
  语义、三族错误文案、prefix 变更清理、prefix 变更时的旧实例释放、分页页数上限、
  无续传 token 形态、DAV 直连记录删除链、S3 越层防御、S3 read 的 Range 两分支、
  DAV 目录双信号判定、刷新面的重列范围、畸形响应的报错/静默两形态、prefix 归一、
  virtual-host 寻址遇 IP 型 endpoint 的寻址配置错误（请求从未发出）、
  **virtual-host 寻址遇非 IP 型非法主机名（4 类 endpoint）的二级守卫文案**
  （`s3.virtual-host-invalid`——与一级守卫的 IP 型文案、CORS 泛化文案三者可区分）、
  **DAV 直连网络不可达面的特征化文案**（`dav.cors-failure`——与 401 认证失败面
  逐字节可区分）。

### 1.1 链路源码锚

| 面 | 锚 |
| --- | --- |
| 分页安全阀 | `packages/vviewer-core/src/tree/directS3.ts:65-66`（`MAX_LIST_PAGES = 1000`）、`:766-768`（`pages > MAX_LIST_PAGES` → 抛 `s3PaginationLimitText(1000)`，文案走目录） |
| 无续传 token 截断 | `directS3.ts:790-797`（**D-7 起抛明确错误** `s3TruncatedText()`——此前是静默 `break` 只给半份清单，红线「绝不静默截断」） |
| 错误文案与体采样 | `directS3.ts:666-675`（`ensureOk`：非 2xx → `httpFailedText(label, status, detail)`，体采样 `slice(0, 512)`（`:67-68` `ERROR_BODY_SNIPPET`）） |
| DAV 错误文案 | `directDav.ts:161-171`（`ensureDavOk`：401 附 `davAuthHintText()`） |
| DAV 网络不可达文案 | `directDav.ts:182`（`request` → `rawFetch(url, …, davError('dav.cors-failure'))`——域码由调用方传入）、`directS3.ts:515-537`（`rawFetch`：fetch 抛 TypeError（网络不可达 / CORS 未配置的特征）→ 抛传入的域码错误对象；超时另走 `s3.direct-timeout`，取消原样透传）、`apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts`（`errors.dav.cors-failure` = `WebDAV 直连失败：服务器 CORS 未配置或网络不可达`）、`apps/web/src/lib/codedErrors.ts`（`codedMessageOf`：有码错误 → `errors.<code>` 目录值求值） |
| 基址形态 | `directS3.ts`（`bucketBase`：path-style `${endpoint}/${bucket}`；virtual-host `${scheme}://${bucket}.${authority}`，无尾 `/`；**virtual-host + 拼不出合法主机名的 endpoint 在此提前抛错**——D-6 两级判据：IP 快路径 + URL 解析器判定）、`isIpAuthority`（IP 型 endpoint 判定，IPv4 四段点分 / IPv6 方括号或裸形态）、`isValidVhostUrl`（URL 解析器口径的主机名合法性判定） |
| 寻址配置错误文案 | `packages/vviewer-core/src/tree/errors.ts`（码单源 `S3_ERROR_CODES`：`s3.virtual-host-ip` / `s3.virtual-host-invalid`——**注入缝已废除**，码上行后由消费面按码求目录值）、`apps/web/src/lib/codedErrors.ts`（`codedMessageOf`：有码错误 → `errors.<code>` 目录值求值，键缺回落原 message）、`apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts:184-185`（`errors.s3.virtual-host-ip` = `S3 虚拟主机寻址不支持 IP 型 endpoint：{endpoint}（桶 {bucket}）——请改用路径式寻址` / `errors.s3.virtual-host-invalid` = `S3 虚拟主机寻址配置错误：{endpoint}（桶 {bucket}）——桶名拼接后的地址不合法，请改用路径式寻址`） |
| 截断两形态文案 | `directS3.ts:125-144`（`setS3TruncatedText` 缝 + 包内英文缺省）、`:146-162`（`setS3PaginationLimitText` 缝 + 包内英文缺省）、`apps/web/src/lib/mountsSync.ts:70-73`（装配注入）、`apps/web/src/lib/i18n/catalogs/zh-CN/mounts.ts:186-187`（`mounts.err.s3Truncated` / `mounts.err.s3PaginationLimit`） |
| prefix 语义 | `directS3.ts:732-741`（`objectKey` / `listPrefixOf`，挂载前缀回补）、`directDav.ts:149-158`（`collectionUrl` / `resourceUrl`） |
| storeId 身份 | `directS3.ts:570-573`（`s3DirectStoreId`：endpoint/bucket/prefix/pathStyle 入 hash，不含凭据与 label）、`directDav.ts:124-127`（`davDirectStoreId`：endpoint/prefix） |
| 失败态呈现 | `apps/web/src/lib/FileTree.svelte:31-57`（源级 `listChildren` 失败 → 状态栏一次性提示，该源为空列表不拖垮其他源） |
| 文案目录 | `apps/web/src/lib/i18n/catalogs/zh-CN/tree.ts:11`（`来源 {label} 加载失败：{message}`）、`zh-CN/mounts.ts:201-204`（`{label}请求失败: HTTP {status}{detail}` / `WebDAV 请求失败: HTTP {status}{detail}` / `WebDAV 直连失败：服务器 CORS 未配置或网络不可达` / `（认证失败：检查用户名/密码）`）、`:91`（`连接失败：{error}`） |
| 注入缝 | `apps/web/src/lib/mountsSync.ts`（`setHttpFailedText` / `setDavHttpFailedText` / `setDavAuthHintText` / `setS3VirtualHostIpText` / `setS3VirtualHostInvalidText` / `setS3TruncatedText` / `setS3PaginationLimitText` 装配） |
| 重试入口 | `apps/web/src/lib/TabBarMenu.svelte:221`（`manualRefresh`）→ `apps/web/src/lib/tabsModel.svelte.ts:435`（`refreshPaths`）→ `:652`（`storeRevisions` 分桶自增）→ `AppShell.svelte:847-849`（`treeKey` 聚合）→ `{#key treeKey}` 重建 FileTree |
| 探测留痕（挂载侧常驻面） | `apps/web/src/lib/mountsSync.ts:197`（`DirectMountRecord.lastProbe` 记录面）、`:392-399`（`saveDirectMountProbe`：先读后写合并落盘）、`apps/web/src/lib/mountsManager.ts:414-421`（`MountRowState` error 态）、`:498-506`（直连行状态派生）、`apps/web/src/lib/MountsManager.svelte:364-383`（探测结果落盘）、`:732-739`（状态列徽标钮）、`:768-777`（行内详情块） |
| 记录变更 | `apps/web/src/lib/MountsManager.svelte:275-318`（`submitForm`：direct 分支 `old.id !== rec.id` → `deleteMount(old.id)` → `saveDirectMount(rec)` → `releaseDirectMountStore(rec.id)`）、`:455-495`（`removeRecord`：删除只摘记录面，运行中 tab 不中断） |
| 占位回落 | `apps/web/src/lib/AppShell.svelte:1165-1196`（`addPlaceholderTab`：记录缺失 → 文件 tab 落占位，read 抛错 → 错误卡片） |
| git 可用性探测 | `apps/web/src/lib/ViewerPane.svelte:1076` → `apps/web/src/lib/git/gitProbe.ts:71-105`（渲染完成后对一切来源逐级探 git 仓库——每级先读 `.git` 判形态、非 gitdir: 文件回落读 `.git/HEAD`，2026-12-22 D1 读序） |
| 越层防御 | `directS3.ts:771`（目录标记对象丢弃）、`:774`（嵌套 key 取末段）、`:787`（越层 CommonPrefix 丢弃）、`directDav.ts:201`（目录双信号） |
| Range 分支 | `directS3.ts:818-823`（200 全量 → 切窗交付）、`:824-836`（206 窗不符 → 重取全量切窗）、`:559-562`（`normalizeMountPrefix` 前缀归一） |
| 畸形响应 | `directS3.ts:529-532`（`<Contents>` 缺 `<Key>` → 抛错）、`directDav.ts:70-72`（parsererror → 静默空数组） |

## 2. 场景清单

场景编号与 spec 内 test 一一对应（test 标题形如 `MMX-01：<中文说明>`；子情形写成
`MMX-03/S3`、`MMX-03/DAV`、`MMX-05/长体`）——一个场景编号可含多个 test 子情形。

| 编号 | 前置 | 步骤 | 期望 |
| --- | --- | --- | --- |
| MMX-01 | mock S3 ListObjectsV2 恒 500（体 `boom`）；直连挂载「失败桶」 | 保存 → 「打开」→ 观察失败态 → 把 mock 切成 200 → 标签栏 ⋯ 菜单「刷新当前文件」 | 状态栏出现 `来源 失败桶 加载失败：S3请求失败: HTTP 500 boom`（label 后无空格）；源行仍在、**该源下无任何子行**；刷新后树渲染 `a.txt` 与 `sub`，且 list 请求计数 **+1**（重发而非缓存假象） |
| MMX-02 | 同一 endpoint/bucket，path-style 开/关各建一条直连挂载 | 保存两条 → 「打开」两条 | 两条记录 id 不同（pathStyle 入 hash）、面板两行不合并、树两源行；请求基址：path-style = `http://s3.mmx.test:9112/bkt?list-type=2…`；virtual-host = `http://bkt.s3.mmx.test:9112?list-type=2…`（**bucket 后无斜杠**），且 virtual-host 形态不得出现 bucket 路径段 |
| MMX-03/S3 | 挂载 prefix=`sub`；mock 按 prefix 返回 `sub/a.txt` 与 `sub/d/` | 保存 → 「打开」→ 点 `a.txt` | list 请求 `prefix` 参数 == `sub/`；树显示 `a.txt` 与目录 `d`；对象读 URL 以 `/sub/a.txt` 结尾 |
| MMX-03/DAV | 挂载 prefix=`sub`；mock PROPFIND 返回 href `/dav/sub/…` | 保存 → 「打开」→ 点 `a.txt` | PROPFIND 目标 path == `/dav/sub/`；树显示 `a.txt` 与 `d`；对象读 URL path == `/dav/sub/a.txt` |
| MMX-04 | mock PROPFIND 恒 401 | WebDAV 表单 → 「测试连接」 | 探测回显逐字节 `连接失败：WebDAV 请求失败: HTTP 401（认证失败：检查用户名/密码）`；**不落库**（表单在场、字段值仍在、组② 仍显示「暂无前端配置挂载。」） |
| MMX-05 | mock ListObjectsV2 → 403 + 体 `boom` | S3 表单 → 「测试连接」 | 探测回显逐字节 `连接失败：S3请求失败: HTTP 403 boom`（zh 模板 label 后无空格） |
| MMX-05/长体 | mock ListObjectsV2 → 403 + 体 1000×`x` | 同上 | 消息中的体片段长度 ≤512 且恰为 512（采样上界真实生效，非原样透传） |
| MMX-06 | 建 prefix=`''` 的直连挂载并保存 | 「编辑」→ prefix 改 `sub` → 保存 → 读 IndexedDB → 「打开」 | 面板只余一行（meta 显示 `sub`）；**新 id ≠ 旧 id**（prefix 进 hash）；mounts store 中旧 id 已不存在、新 id 在场；打开后树按**新** prefix 渲染（旧 prefix 条目不在场）；打开的 tab 归属新 id（快照 `tabs[].storeId`） |
| MMX-07 | mock ListObjectsV2 恒 `IsTruncated=true`，每次下发不同 `NextContinuationToken`（响应头 `cache-control: no-store`） | 保存 → 「打开」 | 状态栏出现 `来源 病态分页桶 加载失败：S3 列表分页超过上限（1000 页）`（**走目录值**——D-7 起经 `setS3PaginationLimitText` 缝取目录，此前是 core 内硬编码英文原文串）；该源下无任何子行；**list 请求计数恰 1000**（第 1001 页在发请求前即抛）；1000 条请求 URL 互不相同（缓存键彻底错开） |
| MMX-08 | mock ListObjectsV2 → `IsTruncated=true` 且 `NextContinuationToken` 为空串 | 保存 → 「打开」 | 状态栏出现 `来源 无续传桶 加载失败：S3 列表被截断：服务端未下发续传令牌，清单不完整（已中止拉取）`（**D-7 翻转**：此前该分支是静默 `break` 只给半份清单）；源行仍在、该源下**无任何子行**、首屏条目不在场（整份清单被丢弃）；list 请求计数恰 1（抛错前只发过首页请求）；无错误卡（失败面是状态栏一次性提示，非文件读失败） |
| MMX-09 | 建 DAV 直连挂载并打开（目录 tab + 文件 tab） | 面板点「删除」（confirm 接受）→ 读文件内容 → 读 IndexedDB → reload | 行消失（组② 显示「暂无前端配置挂载。」）；**已开的目录/文件 tab 仍在且内容可读**（运行中 tab 不中断；再读一条未开过的文件仍可读）；mounts store 中记录已删；reload 后文件 tab 落占位：`.vv-error-card` 可见且含「需要重新打开」（**占位回落腿与 b-mounts-manager MM-08 尾部同锚**——DAV 特有增量在删除链前半段） |
| MMX-10 | 建直连挂载并打开（目录 tab + 文件 tab） | 「编辑」→ prefix 改 `sub` → 保存 | 旧实例被释放：持有 tab 关闭（状态栏「已关闭 2 个标签页（挂载已释放）」）+ **左栏旧树源消失**（旧身份已注销）；面板只余新记录一行；重开后按新 prefix 渲染（旧 prefix 条目不在场） |
| MMX-11 | mock ListObjectsV2 返回：顶层 `top.txt` + 目录标记对象 `marker/` + 嵌套 key `nest/deep.txt` + `CommonPrefixes sub/` + 越层 `CommonPrefixes over/layer/` | 保存 → 「打开」 | 树条目名集合**恰为** `{sub, top.txt, deep.txt}`：目录标记对象丢弃、越层 CommonPrefix 丢弃、嵌套 key **取末段**（防御=取末段而非丢弃） |
| MMX-12/200全量 | mock 对象 GET 回 200 全量（无视 Range） | 打开 → 点文件 | Range 头确实发出过；内容字节正确（切窗交付）；**恰一次对象读**（200 分支就地切窗，不触发二次取数） |
| MMX-12/206窗不符 | mock 对带 Range 的请求回 206 且声明窗段与请求窗不符（`bytes 0-2/9` vs 请求 `0-8`），不带 Range 回 200 全量 | 打开 → 点文件 | 交付的是全量真字节（不是 206 的错窗体）；**恰两次对象读**（206 一次 + 重取全量一次）；首次带 Range、二次不带 |
| MMX-13 | mock PROPFIND 给一个**只有尾斜杠、无 collection 标记**的条目 `/dav/sub2/` | 打开 → 展开 `sub2` | `sub2` 判为目录（行内 caret 为 `▸`，文件行 caret 空）；展开后 PROPFIND 打到 `/dav/sub2/`，**无对象读**（目录语义） |
| MMX-14 | 两个直连挂载（不同端点 → 两个源），都打开 | 菜单「刷新当前文件」 | 刷新触发 `storeRevisions` 自增 → `treeKey` 变化 → `{#key treeKey}` 重建 FileTree → **当前工作区全部源重列**（分桶只体现在 treeKey 令牌上，重建时一次 effect 拉全源）——现状记录 |
| MMX-15/S3 | mock ListObjectsV2 返回 `<Contents>` 缺 `<Key>` | 保存 → 「打开」 | 状态栏出现 `来源 畸形桶 加载失败：s3 list: <Contents> missing <Key>`（core 直抛、非 i18n）；该源下无子行 |
| MMX-15/DAV | mock PROPFIND 返回畸形 XML | 保存 → 「打开」 | **静默**：源行在场、条目组空、无失败提示、无错误卡（与 S3 侧解析失败面对照） |
| MMX-16 | 表单 prefix 填 `/sub/`（带首尾斜杠） | 保存 → 「打开」 → 点文件 | 列表前缀参数归一为 `sub/`；读路径按归一后前缀回补（`/sub/a.txt`，不出现 `/sub//a.txt` 形态） |
| MMX-17 | S3 表单 path-style **不勾**（virtual-host 寻址）+ endpoint 为 IP 型 `http://127.0.0.1:9134` | 保存 → 「打开」 | 状态栏出现 `来源 IP桶 加载失败：S3 虚拟主机寻址不支持 IP 型 endpoint：http://127.0.0.1:9134（桶 bkt）——请改用路径式寻址`（寻址配置错误，**非** CORS 泛化文案）；源行仍在、该源下无任何子行；**list 请求计数恰 0**（请求从未发出——`bucketBase` 构造 URL 阶段即抛错）；应用未构造出 `bkt.127.0.0.1` 形态 URL |
| MMX-18 | S3 表单 path-style **不勾**（virtual-host 寻址）+ endpoint 为 4 类**非 IP 型**非法主机名（越界数字段 `http://999.1.1.1:9135` / 十六进制段 `http://0x7f.0.0.1:9136` / 尾点 `http://127.0.0.1.:9137` / 末段数字主机名 `http://s3.internal.1:9138`） | 表单「测试连接」→ 保存 → 「打开」（逐类跑，**共 4 类**） | 探测回显面逐字节 `连接失败：S3 虚拟主机寻址配置错误：http://999.1.1.1:9135（桶 bkt）——桶名拼接后的地址不合法，请改用路径式寻址`（`s3.virtual-host-invalid` 的 zh 译文——**二级守卫**专属文案）；树面同款（状态栏一次性提示 + 源级常驻留痕逐字节同文案）；**不含** `CORS` / `网络不可达`（负断言·判别点①）；**不含** `不支持 IP 型 endpoint`（负断言·判别点②——与 MMX-17 的一级守卫逐字节可区分）；源行仍在、该源下无任何子行；**list 请求计数恰 0** 且应用未构造出 `bkt.<authority>` 形态 URL（请求从未发出） |
| MMX-19 | endpoint 指向**网络不可达**的 WebDAV 主机（`http://dav-cors-fail.test/dav`，请求经 route.abort 打断——网络层失败特征，与 `b-git-remote-mounts` GIT-04b 的 gitlab CORS 失败面同款装置） | WebDAV 表单 → 「测试连接」 → 保存 → 「打开」 | 探测回显逐字节 `连接失败：WebDAV 直连失败：服务器 CORS 未配置或网络不可达`（`dav.cors-failure` 的 zh 译文，**网络层不可达 / CORS 未配置**的特征化文案）；**不含** `401` 与 `认证失败`（不误报成 `dav.auth-failed` 面）；**不含**裸码 `dav.cors-failure` / 目录键形态 `errors.dav.cors-failure`；树面同款文案：状态栏 `来源 dav 不可达 加载失败：WebDAV 直连失败：服务器 CORS 未配置或网络不可达` + 源级常驻留痕（点徽标展开的行内详情块逐字节同文案、同样不含 401/裸码）；源行仍在、该源下无任何子行 |

## 3. 验收行为

### 3.1 逐场景判据（可执行口径）

- **MMX-01 失败态**：状态栏通道是 4s 一次性提示（`serverConnect.svelte.ts:56`
  `showStatusNotice`），断言经 init script 装的 MutationObserver 录制器读**状态条
  历史**（`b-sse-size-backfill.spec.ts:296` 同款装置），不赌瞬时可见。
  「该源下无子行」经页内 evaluate 读 `.vv-tree-src` 的下一个兄弟节点
  `ul.vv-tree-group` 内的 `.vv-tree-row` 计数（**-1 = 源/组不在场**，与「组空 = 0」
  区分——避免恒真断言）。「刷新重试真的重发」以 **服务端请求计数 +1** 表达
  （刷新前后各取一次 list 请求数），不依赖时间戳。
- **MMX-02 基址形态**：断言**应用构造的 URL 串**而非 wire URL——浏览器按 URL 标准
  会把空 path 归一化成 `/`（`http://bkt.s3.mmx.test:9112/`），构造串
  `http://bkt.s3.mmx.test:9112?…` 才反映 `bucketBase()` 的「无尾斜杠」口径。
  装置：init script 包裹 `window.fetch` 记录入参 URL（不改行为，原样转发）。
  endpoint 用**主机名**而非 IP：`bkt.127.0.0.1` 按 URL 标准是非法主机（IPv4 形态
  解析失败）——IP 端点的 virtual-host 形态由 MMX-17 单独覆盖（走提前抛错面，
  不构造 URL）。
- **MMX-03 prefix**：列表前缀参数经 `URL.searchParams.get('prefix')` 解码后比对
  （wire 形态是 `prefix=sub%2F`）；读路径经 mock 侧记录的对象 GET 请求 URL 断言。
- **MMX-04 / MMX-05 文案**：逐字节断言（`toHaveText`），三族模板的标点形态不同——
  `连接失败：`（全角冒号）/ `请求失败: HTTP`（半角冒号 + 空格）/ label 后**无空格**
  （`S3请求失败`）/ 认证提示用全角括号（`（认证失败：检查用户名/密码）`）。MMX-04
  同时断言「不落库」：表单仍在场、secret 字段值仍在、组② 空态文案可见。
- **MMX-05/长体**：错误体采样上界 512（`directS3.ts:63`/`:575`）——体 1000 字符时
  消息中的体片段长度 ≤512 且恰为 512（证明截断真实发生，而非整段透传）。
- **MMX-06 记录面**：直连记录面断言直读 IndexedDB `mounts` store（`getAll`）——
  旧 id 缺席、新 id 在场、id 变更、面板单行。tab 归属断言直读 kv `workspaces`
  快照的 `tabs[].storeId`（新 id 在场、旧 id 零引用）。
- **MMX-07 分页上限**：报错文案**走目录值**（D-7 起经 `setS3PaginationLimitText`
  缝取 `mounts.err.s3PaginationLimit`，此前是 core 内硬编码英文原文串）；请求计数
  恰 1000 是「第 1001 页在发请求前即抛」的可执行判据。1000 次请求 URL 互不相同
  （续传 token 逐页不同）+ 响应头 `cache-control: no-store`——双重保证计数不被
  缓存回放污染。
- **MMX-08 截断抛错**：D-7 翻转前该分支是静默 `break`（只给半份清单），翻转后与
  MMX-07 **形态统一**（都抛明确错误、整份清单丢弃）。判据三条：①状态栏文案逐字节
  是「清单被截断」错误（`mounts.err.s3Truncated`）且含「未下发续传令牌」；②该源下
  无任何子行、首屏条目不在场（半份清单不再呈现）；③list 请求计数恰 1（抛错前只发过
  首页请求——无 token 可续，不翻页）。错误卡计数 0（源级加载失败走状态栏一次性提示，
  非文件读失败面）。
- **MMX-09 删除链**：确认弹窗文案断言（`删除挂载「…」` + `相关标签页将无法自动恢复`）；
  「已开 tab 存活可读」以**再读一条未开过的文件**证明（记录删除后 store 实例仍存活，
  新读路径真实发出 GET 并渲染内容），不只看旧 tab 的残留 DOM；reload 前的快照
  落盘以轮询 kv `workspaces` 的 `tabs[]` 判定（`persist()` 是异步 IndexedDB 写）。
  占位回落腿（`.vv-error-card` + 「需要重新打开」）与 `b-mounts-manager.spec.ts`
  MM-08 尾部**同锚**（占位回落面由 AppShell 统一承接，与后端无关）——本域的
  DAV 特有增量在删除链前半段，域文档 §1 分工表已登记该同锚关系。
- **MMX-10 旧实例释放**：直连记录 **id 变更**（endpoint/bucket/prefix/pathStyle
  改动 → `s3DirectStoreId` hash 变）时，旧身份已不存在，必须按**旧 id** 释放旧
  存活实例——旧持有 tab 关闭（状态栏「已关闭 N 个标签页（挂载已释放）」，同
  `b-mounts-deep` MM-18 凭据轮换的提示通道）+ 左栏旧树源消失（`unregisterStore`
  摘注册表 → `storeById` 返回 null → AppShell 的 `sources` 丢弃该源）。
- **MMX-11 越层防御**：条目名集合**精确相等**断言（三类畸形 key 的处置各不相同）：
  目录标记对象（key 尾斜杠）丢弃、越层 CommonPrefix（名字含 `/`）丢弃、嵌套 key
  **取末段**（不是丢弃——防御是「层级错位时取末段」）。
- **MMX-12 Range 两分支**：`200` 全量分支（Range 被无视 → 就地切窗交付，一次取数）
  与 `206` 窗段不符分支（`contentRangeMatches` 判 false → 重取全量切窗，两次取数），
  字节不错位是核心判据（错窗体会渲染出错误内容）。
- **MMX-13 目录双信号**：`isDir = resourcetype 含 collection || href 尾斜杠`
  （`directDav.ts:201`）——真实 WebDAV 服务器对集合的表示不统一，尾斜杠信号必须
  独立生效；判据用行内 caret（目录行 `▸` / 文件行空）。
- **MMX-14 刷新面（现状记录）**：`storeRevisions` 按 storeId 分桶，但 `{#key treeKey}`
  重建的是**整个 FileTree**，其一次 effect 拉**当前工作区全部源**的清单——故刷新
  一个源会让同工作区其余源也重发 list。本条记录现状（并非「只重发所涉源」的期望值：
  该期望与 `FileTree.svelte:31-57` 的实现不符）。
- **MMX-15 畸形响应两形态**：S3 侧 `parseListV2` 对 `<Contents>` 缺 `<Key>` **抛错**
  （进状态栏），DAV 侧 `parseMultistatus` 对 parsererror **静默返回空数组**——
  同一族「拿到畸形响应」的两种处置（报错 vs 静默）。
- **MMX-16 prefix 归一**：`normalizeMountPrefix`（去首尾斜杠 + 补尾分隔符）在
  **列表前缀参数**与**读路径前缀回补**两处同时生效——任一处漏归一都会表现为
  「层级错位但能列出东西」，故两条都断言。
- **MMX-17 IP 型 endpoint 的寻址配置错误**：virtual-host 寻址对 IP 型 endpoint
  **不可用**——`{bucket}.{IP}` 被 WHATWG IPv4 解析器判非法主机名
  （实测 `new URL('http://bkt.127.0.0.1:9000')` → Invalid URL），fetch 入口抛
  TypeError 后被 `rawFetch` 的 catch 特征化成「CORS 未配置 / 网络不可达」泛化文案
  （**误导**：请求根本没发出去，与 CORS 无关）。修法是在 `bucketBase()`（vhost URL
  的唯一构造入口）**提前抛错**：`isIpAuthority(endpoint)` 命中即抛
  `mounts.err.s3VirtualHostIp`。判据三条：①状态栏文案逐字节是**寻址配置错误**
  （含 endpoint 与桶名），且**不含** `CORS` 字样（负断言防回退成泛化文案）；
  ②**list 请求计数恰 0**（请求从未发出——不是「发出后失败」）；③应用未构造出
  `bkt.127.0.0.1` 形态 URL（fetch 构造 URL 录制器；构造即 TypeError，
  构造串若出现即说明提前抛错被绕过）。
  不做 path-style 自动回落（会静默改变用户显式选择的寻址语义）。
- **MMX-17 补强 · 守卫判据从「是不是 IP 字面量」换成「vhost URL 是不是合法」**：
  手写 IP 正则窄于真实失效条件——`isIpAuthority` 判 false 的形态里仍有多类拼不出
  合法主机名（越界数字段 `999.1.1.1` / 十六进制段 `0x7f.0.0.1` / 尾点
  `127.0.0.1.` / 末段为数字的主机名 `s3.internal.1`——URL 解析器按 IPv4 解析
  失败），这些形态此前仍走 TypeError → CORS 泛化文案（**D-6 要消除的误导原样
  留存**）。现 `bucketBase()` 两级判据：①`isIpAuthority` 快路径（endpoint 本身是
  IP 字面量 → 专属诊断文案 `mounts.err.s3VirtualHostIp`）；②URL 解析器判定
  （`new URL(vhost)` 抛 → `mounts.err.s3VirtualHostInvalid`，文案泛化为「寻址配置
  错误」）。两级均在构造阶段抛 → 请求从未发出（list 请求计数 0、无 CORS 字样）。
  core 单测锚见 `packages/vviewer-core/test/directS3.test.ts`「virtual-host + 非 IP
  但拼不出合法主机的 endpoint」组（四形态逐个断言 + fetch 零调用）。
- **MMX-18 二级守卫（URL 解析器判定）的黑盒覆盖**：MMX-17 只钉一级守卫
  （`isIpAuthority` 快路径 → `s3.virtual-host-ip`）——**一级守卫判 false 的形态**
  （越界数字段 `999.1.1.1` / 十六进制段 `0x7f.0.0.1` / 尾点 `127.0.0.1.` /
  末段数字主机名 `s3.internal.1`）此前仍会落到 TypeError → CORS 泛化文案
  （D-6 要消除的误导原样留存）。现 `bucketBase()` 的第二级判据用 **URL 解析器
  本身**（`isValidVhostUrl`：`new URL(vhost)` 抛 → `s3.virtual-host-invalid`）——
  判据取解析器而非手写 IP 正则（正则窄于真实失效条件）。
  覆盖形态数：**4 类全跑**（表驱动，逐类走「管理页探测面 + 树源错误卡面」双面）。
  判据五条（负断言前必先立正向基线——错误面在场且非空，防「面根本没渲染」让
  负断言恒真）：
  ①**探测回显面**（`.vv-mm-form .vv-mm-probe`）逐字节 =
  `连接失败：S3 虚拟主机寻址配置错误：{endpoint}（桶 bkt）——桶名拼接后的地址不合法，请改用路径式寻址`
  （`errors.s3.virtual-host-invalid` 的 zh 译文；含 endpoint 与桶名两个占位符实参）；
  ②**树面同款**：状态栏一次性提示（录制器读历史）+ 源级**常驻留痕**
  （点 `.vv-tree-src-badge` 展开的行内详情块 `.vv-error-card--inline .vv-error-detail`）
  逐字节 = `来源 {label} 加载失败：{同上译文}`——两条错误面分属两条消费链
  （管理页 `mountsManager.ts` 的 `codedMessageOf` / 树面 `FileTree.svelte` 的
  `codedMessageOf`），判别点两面各立一次；
  ③**负断言·判别点①**：两面均**不含** `CORS`、**不含** `网络不可达`
  （缺陷本相——请求从未发出，与 CORS 无关；`s3.cors-failure` 的 zh 译文为
  `S3 直连失败：bucket CORS 未配置或网络不可达`）；
  ④**负断言·判别点②**：两面均**不含** `不支持 IP 型 endpoint`
  （`s3.virtual-host-ip` 的专属文案——二级守卫须与一级守卫逐字节可区分）；
  ⑤**请求从未发出**：mock 侧 **list 请求计数恰 0**（构造阶段抛错）+ 应用
  **未构造出** `bkt.{authority}` 形态 URL（fetch 构造 URL 录制器——连 fetch 入口
  都没走到；vhost URL 串一旦被构造即说明提前抛错被绕过）。
  附：源行仍在、该源下无任何子行（失败隔离：空列表而非非空目录假象）。
  两面断言口径：正文**一次读取**（`textContent()`）后再跑正向基线与负断言——
  负断言不落在「元素可能不在场 → 空断言恒真」的口径上；详情块展开走
  `expect(async () => …).toPass()` **幂等重试**（整树 effect 重跑会给留痕换时刻、
  详情块随之收起——收起即重点徽标再展开；徽标 `aria-expanded` 与详情块在场同态），
  不写固定 sleep。
- **MMX-19 DAV 网络不可达面的特征化文案**：`directDav.ts:182` 把域码
  `dav.cors-failure` 交给 `rawFetch`——`rawFetch`（`directS3.ts:515-537`）在 fetch
  抛 **TypeError**（网络层不可达 / CORS 未配置的特征）时抛该码错误，与
  `ensureDavOk`（`:161-171`）按**状态码**分码的路径互斥：**401 才走
  `dav.auth-failed`，其余非 2xx 走 `dav.http-failed`，网络层失败走
  `dav.cors-failure`**。判据四条（负断言前必先立正向基线——错误面在场且非空，
  防「面根本没渲染」让负断言恒真）：
  ①**探测回显面**（`.vv-mm-form .vv-mm-probe`）逐字节含
  `WebDAV 直连失败：服务器 CORS 未配置或网络不可达`（`errors.dav.cors-failure`
  的 zh 译文）；
  ②**不误报 401 面**：回显不含 `401`、不含 `认证失败`、不含 `检查用户名/密码`
  （与 MMX-04 的 `dav.auth-failed` 逐字节可区分）；
  ③**不出裸码**：回显不含码本体 `dav.cors-failure`、不含目录键形态
  `errors.dav.cors-failure`（有码错误须经 `codedMessageOf` 求值为目录值）；
  ④**树面同款**：状态栏一次性提示（经状态条录制器读历史）+ 源级**常驻留痕**
  （点 `.vv-tree-src-badge` 展开的行内详情块 `.vv-error-card--inline
  .vv-error-detail`）逐字节含同一译文，且同样不含 401/裸码——两条错误面
  （探测回显 + 树源留痕）分属两条消费链（`mountsManager.ts` 的 `codedMessageOf` /
  `FileTree.svelte` 的 `codedMessageOf`），判别点两面各立一次。
  不可达面的造法：`page.route` + `route.abort()`（请求从未成功过——与
  `b-git-remote-mounts` GIT-04b 的 gitlab CORS 失败面同款装置；主机名不解析 DNS，
  拦截发生在网络栈之前，fetch 以 TypeError 收场）。

### 3.2 截断面统一（两条合起来的口径）

S3 侧列表截断当前是**两种形态并存、但处置已统一**（D-7）：

- **页数上限 → 明确报错**：超过 `MAX_LIST_PAGES=1000` 抛错，整份清单被丢弃（MMX-07）；
- **无续传 token → 同样明确报错**：`IsTruncated=true` 但续传 token 缺失/空串时
  抛 `mounts.err.s3Truncated`，整份清单被丢弃（MMX-08）。

即：病态分页**恒被识别为错误**——不再出现「只给半份清单、用户无从分辨」的状态。
两条文案均经注入缝取目录值（`setS3TruncatedText` / `setS3PaginationLimitText`），
core 包内英文缺省供独立消费。

### 3.3 实现缺口与本轮处置

**直连记录 id 变更时旧 store 实例未被释放**（本轮最小产品修复）：

- 缺口：`MountsManager.svelte` 的 direct 分支在 `old.id !== rec.id` 时只
  `deleteMount(old.id)` + `saveDirectMount(rec)` + `releaseDirectMountStore(rec.id)`
  ——释放调用传的是**新 id**，对旧 id 是空操作：旧存活实例与其持有 tab 继续按旧
  配置读，左栏残留旧来源行，而面板只剩新记录一行。
- 处置：`releaseDirectMountStore(rec.id)` 之后补
  `if (old !== null && old.id !== rec.id) releaseDirectMountStore(old.id);`——
  旧身份已注销即释放旧实例（关闭其持有 tab + 摘注册表 → 左栏旧树源消失），
  与凭据轮换（终审 I-3，同 id）的释放语义同族。
- 回归锚：MMX-10（打开态改 prefix → 旧 tab 关闭 + 旧树源消失 + 状态栏提示）。
  MMX-06 保留「旧记录清理 / 新记录入册 / id 变更 / 新记录生效」面。

### 3.4 探测结果常驻（lastProbe 落盘，挂载行状态列）

行内「测试」的探测结果此前**只活在管理页组件内存**（`MountsManager.svelte` 的
`rowProbes`）——面板一关就失，用户事后无从判断「这个挂载到底通没通」；而
「打开」链上的失败又只在树源行有 4s 一次性提示（MMX-01/07/08 形态），提示
过后**再无痕迹**。本轮补常驻承载（红线 I「绝不静默截断」的挂载侧载体）：

- **记录面**：`DirectMountRecord` 加可选字段 `lastProbe?: { ok: boolean;
  message: string; at: number }`。IndexedDB `mounts` store 是 out-of-line 键
  （记录体自由 JSON）→ **无 DB 版本迁移**；旧记录无该字段 = 从未探测（**不得
  默认当成功**）。
- **写入点**：仅**行内「测试」**（已存直连记录）落盘；表单内「测试连接」
  （`runProbe`，未落库的草稿）**不落盘**——MMX-04/MMX-05 的表单探测语义不变。
  落盘走 `saveDirectMountProbe`（**先读后写**合并 `lastProbe`：不 put 探测发起
  时的旧快照，否则探测期间的并发编辑会被整体回滚）。
- **状态列**：直连行状态由恒 `direct` 改为派生——`lastProbe.ok === false` →
  `error` 态（`.vv-mm-state[data-state='error']` + 状态列徽标钮）；探测成功或
  从未探测 → `direct` 态（**复位语义**：一次成功探测即抹掉旧失败留痕）。
- **编辑不抹留痕**：编辑挂载（改名/换凭据，**同 id**）**不是**复位路径——
  `draftToDirectRecord`（`mountsManager.ts`）在同 id 时保留 `lastProbe`（否则
  失败留痕会在「改个名」后凭空消失，与「复位 = 一次成功探测」自相矛盾）；id 变了
  （换目标，旧记录在提交侧被删）则留痕**不随迁**（新目标从未探测过）。
- **文案快照**：`message` 是**事件时刻 locale 快照**，locale 切换不回写（与
  对账 `lastError` 同口径，frontend-conventions §5 边界⑤）。
- **留痕详情**：点状态列徽标 → 行内展开错误卡 inline 变体
  （`.vv-error-card--inline`，semantic-components.md §4 登记条目）——与树源行侧
  同形态（行内展开、非浮层、无 z-index）。
- **e2e 归属**：常驻判据（关闭面板再开状态列仍在）落**源级错误留痕域**
  （`TSE-05`，计划 Task 14），本域 MMX 场景不重复覆盖。

### 3.5 已知空白（未覆盖）

- **直连 30s 超时文案**（`mounts.err.directTimeout`「直连请求超时（30s）: {url}」）：
  需 30s 延迟 mock 才能触发，单例成本约 35s，本轮未做——登记为已知空白。
- **S3 目录标记对象的读路径**（`dir/` 标记对象被列表丢弃后不可读）：本轮只钉列表侧
  的丢弃行为（MMX-11）。

## 4. 环境与数据

### 4.1 环境

| 项 | 值 |
| --- | --- |
| 套件 | `apps/web/e2e/b-mounts-direct-stores.spec.ts`（playwright `testDir: apps/web/e2e`，`b-<域slug>` 命名） |
| project | `chromium` + `mobile` **双 project 均跑**（本域断言与视口无关；移动端 ≤900px 文件树收抽屉，树行点击经 `openDrawerIfNarrow`/`closeDrawerIfOpened` 适配，树源/条目计数一律走页内 evaluate） |
| 预览面 | `pnpm vite preview --host 127.0.0.1 --port 4173 --strictPort`（playwright.config `webServer` 自动拉起，`baseURL=http://127.0.0.1:4173`） |
| 外网依赖 | **零**。全部 S3/DAV 目标经 `page.route` 按端口谓词 mock（`127.0.0.1:9111~9134` 与主机名 `s3.mmx.test:9112` / `bkt.s3.mmx.test:9112`）；主机名形态不解析 DNS（route 在网络栈前拦截）；MMX-19 的不可达目标 `dav-cors-fail.test` 同样以 route 拦截 + `route.abort()` 造网络层失败 |
| SW | **不 block**（沿用 `b-mounts-manager` / `b-mounts-deep` 口径）：本域 mock 目标是 `127.0.0.1:91xx` 与 `*.mmx.test`，不在 SW 运行时缓存路由表内（`apps/web/vite.config.ts` 的 runtimeCaching 只覆盖 grammars wasm / jsdelivr npm / file-viewer 资产等窄模式），请求不经 SW 缓存路由，`page.route` 可见；既有 `b-mounts-manager` MM-06/MM-07 同款形态已实证 |
| 桌面跳过 | 无（双 project 均跑；本域无桌面专属断言面） |
| 用例时限 | MMX-01/02/03(S3,DAV)/04/05/05长体/06/08/09/10/11/12(两子情形)/13/14/15(S3,DAV)/16/17/19 `test.setTimeout(60_000)`；**MMX-07 / MMX-18 `test.setTimeout(180_000)`**（MMX-07：1000 次串行 ListObjectsV2，每次含 SigV4 异步签名 `signedFetch`——比 GITX-03 的纯 GET 更重，与 GITX-03 对齐取 180s；MMX-18：4 类形态表驱动，每类走「探测面 + 树面」双轮面板交互，60s 不足）；状态栏轮询上限 150s |

### 4.2 数据清单

| 数据 | 规格 | 用于场景 |
| --- | --- | --- |
| S3 列表 XML（标准形） | `IsTruncated=false` + `Contents a.txt(Size 19)` + `CommonPrefixes sub/`（delimiter=/ 语义：Contents 只含顶层 key，否则被直连 store 越层防御丢弃） | MMX-01、MMX-02 |
| S3 列表 XML（prefix 形） | `Contents sub/a.txt(Size 21)` + `CommonPrefixes sub/d/` | MMX-03/S3 |
| S3 列表 XML（前缀切换形） | 按 `prefix` 参数在 `old.txt(18)` / `sub/new.txt(18)` 间切换（条目名随 prefix 变——「新记录生效」可被条目名判别） | MMX-06、MMX-10 |
| S3 列表 XML（病态分页） | `IsTruncated=true` + `NextContinuationToken=tok-{n}` + 每页一个唯一 key `p{n}.txt`（保证「若分页未被截停则树会有 1000 行」，失败态「0 行」才有判别力）；响应头 `cache-control: no-store` | MMX-07 |
| S3 列表 XML（无续传 token） | `IsTruncated=true` + `<NextContinuationToken></NextContinuationToken>` + `Contents first.txt` + `CommonPrefixes firstdir/` | MMX-08 |
| S3 列表 XML（越层形态） | `Contents top.txt` + `Contents marker/`（目录标记对象）+ `Contents nest/deep.txt`（嵌套 key）+ `CommonPrefixes sub/` + `CommonPrefixes over/layer/`（越层前缀） | MMX-11 |
| S3 列表 XML（畸形） | `<Contents>` 缺 `<Key>`（解析失败面抛错） | MMX-15/S3 |
| S3 错误体 | 403 + `boom`（短）/ 403 + 1000×`x`（长，验 512 采样上界） | MMX-05、MMX-05/长体 |
| S3 对象 GET 响应（Range 两形态） | ① 200 全量（无视 Range → 就地切窗）；② 带 Range → 206 且 `content-range: bytes 0-2/9`（窗段与请求窗 `0-8` 不符 → 重取全量），不带 Range → 200 全量 | MMX-12/200全量、MMX-12/206窗不符 |
| DAV multistatus | `D:` 前缀命名空间；条目含集合自身（`isSelf` 跳过）+ 文件（`getcontentlength` 与实体字节数一致，size 与体不符会截断读窗）+ 目录（`resourcetype/collection`） | MMX-03/DAV、MMX-09 |
| DAV multistatus（双信号变体） | 目录条目只给尾斜杠（`/dav/sub2/`，**无** collection 标记）——目录判定须独立依赖尾斜杠信号 | MMX-13 |
| DAV 错误响应 | PROPFIND 恒 401（空体）/ PROPFIND 畸形 XML（`<not-xml <<<`） | MMX-04、MMX-15/DAV |
| 对象实体 | `const aDirect = 1;\n`(19B) / `const aPrefixed = 1;\n`(21B) / `const davPrefixed = 1;\n`(23B) / `const davDeleted = 1;\n`(22B) / `const davStillThere = 2;\n`(25B) / `const aOld = 1;\n`(18B) / `const aNew = 1;\n`(18B) / `HEAD-TAIL`(9B，Range 两分支的哨兵体) | MMX-01/03/06/09/10/12/16 |
| 直连挂载表单字段 | `#vv-mm-backend`(select: s3/webdav/github/gitlab) / `#vv-mm-label` / `#vv-mm-endpoint` / `#vv-mm-bucket`（仅 S3） / `#vv-mm-pathstyle`（checkbox，仅 S3，缺省 true） / `#vv-mm-prefix` / `#vv-mm-username` / `#vv-mm-secret` | 全部场景 |
| IP 型 endpoint 挂载 | endpoint `http://127.0.0.1:9134` + bucket `bkt` + **path-style 不勾**（virtual-host 寻址）——mock 装置在位但**预期零请求**（提前抛错面） | MMX-17 |
| 非 IP 型非法主机名 endpoint（4 类） | `http://999.1.1.1:9135`（越界数字段）/ `http://0x7f.0.0.1:9136`（十六进制段）/ `http://127.0.0.1.:9137`（尾点）/ `http://s3.internal.1:9138`（末段数字主机名）+ bucket `bkt` + **path-style 不勾**——每个端口各挂一只 mock 装置但**预期零请求**（二级守卫提前抛错面） | MMX-18 |
| 不可达 WebDAV 挂载 | endpoint `http://dav-cors-fail.test/dav`（**无端口、无真实服务**）+ username/secret 任意值——`page.route` 匹配该主机后 `route.abort()`（请求从未成功过 → fetch TypeError → `dav.cors-failure`）；主机名不解析 DNS，拦截发生在网络栈之前 | MMX-19 |
| IndexedDB 装置 | 直读 `mounts` store（`getAll`）与 kv `workspaces` 快照（`get('workspaces')`）；库打开走免版本 open + 五 store 幂等补建（产品建库异步，先到的读需自带补建，否则 `transaction('mounts')` 抛 NotFoundError） | MMX-02、MMX-06、MMX-09、MMX-10 |
| 页内录制器 | 状态条历史（MutationObserver 采 `.vv-statusbar` 文本变化）；fetch 构造 URL（包裹 `window.fetch` 记录入参） | MMX-01/02/07/08/10/15/17/18 |

### 4.3 mock 纪律

- 跨源响应统一带 CORS 头（`access-control-allow-origin: *` + 放行
  `authorization,content-type,depth,x-amz-content-sha256,x-amz-date,range` 与
  `GET,POST,DELETE,PROPFIND,OPTIONS`）——SigV4 带 `authorization`/`x-amz-*` 头、
  PROPFIND 带 `depth`/`content-type`，均触发预检；mock 的 `OPTIONS` 分支单独放行
  （**预检不计入 list/PROPFIND 请求计数**，否则请求数判据会翻倍）。
- 未命中兜底 **404**（不返回 200 空体——静默假绿温床；读错 key 也会显式翻红）。
- 错误响应体参与文案断言（403 的 `boom` / 长体），故错误分支不吞体。
- **对象 GET 计数须排除 git 可用性探测**：文件渲染完成后 `ViewerPane.svelte:1076`
  fire-and-forget 调 `probeGitAvailability`，对**一切来源**逐级探 git 仓库——每级先读
  `.git` 判形态、非 gitdir: 文件回落读 `.git/HEAD`（`git/gitProbe.ts:71-105`，2026-12-22
  D1 读序，无 git 仓库时两读皆 404）——同一前缀下因此多两条同前缀 GET。对象读断言
  （URL 形态、Range 头、取数次数）一律按探测读剥离后统计（`isGitProbeUrl`：pathname
  以 `/.git` 结尾或含 `/.git/` 段——`.gitignore` 等 `.git*` 同名对象不误伤）。
- **Range/206 分支的 mock 分流**：mock 的 GET 分支按「有无 Range 头」分流
  （`get` 钩子），并单独采集 Range 头（`rangeLog`，与 `getUrls` 同序 push，索引
  一一对应）——206 窗段不符分支需要「声明窗 ≠ 请求窗」且 `content-range` 经
  `access-control-expose-headers` 放行（否则 JS 读不到该头 → 走不到不符分支）。
- **网络层失败面的造法（MMX-19）**：不可达面**不建 mock server**——`page.route`
  匹配主机名后 `route.abort()`（与 `b-git-remote-mounts` GIT-04b 同款装置）。
  口径：`route.abort` 使 fetch 以 **TypeError** 收场（浏览器网络层失败特征），
  `rawFetch` 据此抛域码错误（DAV 侧 `dav.cors-failure`）——与「服务端返回非 2xx」
  的状态码分码路径（`dav.auth-failed` / `dav.http-failed`）互斥，两条路径的文案
  判别点正是 MMX-19 的负断言（不含 401 / 不出裸码）。主机名不解析 DNS，拦截发生
  在网络栈之前，**不依赖外网也不依赖本机端口占用**。
