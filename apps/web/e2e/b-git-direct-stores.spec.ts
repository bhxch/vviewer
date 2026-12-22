import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, ensureRightDrawer, openDrawerIfNarrow } from './drawer';
import { openMenu } from './tabbar-menu';
import { waitAppMounted } from './helpers';

/**
 * b-git-direct-stores Git 远端直连 store 与凭据库（域「Git 远端直连 store 与凭据库」，
 * slug=git-direct-stores；计划 docs/superpowers/plans/2026-11-28-l1-l9-closure Task 21
 * （L5 匹配面归一），31 场景 GITX-01..31 + 复核补入 11 场景 GITX-32..42 + L5 归一批
 * 2 场景 GITX-43..44 + 归一三面批 1 场景 GITX-45 + 补测批 2 场景 GITX-46..47
 * = 47 场景 / 51 test）。
 *
 * 编号段说明：既有 b-git-panel.spec.ts 占 GIT-01..12（本地 Git 面板）、
 * b-git-remote-mounts.spec.ts 占 GIT-01..06（含 04b，Git 直连）——GIT- 段双域并存，
 * 仓库无编号唯一性自动守卫；按 e2e 硬约定 §11「不改既有 spec」，本域另起 GITX- 段
 * （是否全局重编号见计划 §6 待拍板项 D1）。
 *
 * 场景清单（编号 → 一句话）：
 * - GITX-01 GitHub 清单 truncated:true → 逐目录 BFS 全量分层，子目录展开纯内存切片（零新增请求）
 * - GITX-02 GitHub 目录级 truncated → 状态栏「绝不静默截断」文案，源下无任何子行
 * - GITX-03 GitHub BFS 逐目录请求超 1000 上限 → 超限文案，请求恰停在 1000 次
 * - GITX-04 GitHub prefix 子目录下钻 + 路径回补（树为挂载相对、raw URL 回补仓库相对）
 * - GITX-05 GitHub raw 401 → git/blobs 兜底（内容可读、blob sha 取自清单、PAT 头带上）
 * - GITX-06 raw 404 且 blobs 也 404 → 404 共用 notFound 文案落错误卡（非通用 HTTP 文案）
 * - GITX-07 GitHub 探测面文案四分岔（429 / 403+限速头 / 401 / 403 无限速头）
 * - GITX-08 40 位 commit sha 作 ref → 零 commits 请求，raw URL 的 ref 槽就是该 sha
 * - GITX-09 GitHub 探测 truncated:true → 部分计数 + 截断注记，且探测不做 BFS
 * - GITX-10 GitLab 2 万条目上限 → 截断文案，tree 请求恰停在 200 次
 * - GITX-11 GitLab 分页退化（Link 头不可读）→ page 参数顺序走页直到短页，全量无遗漏
 * - GITX-12 GitLab prefix 挂载 → tree 带 path 参数、条目路径归一回补、files/raw 全路径 %2F 编码
 * - GITX-13 凭据库三级匹配：精确 owner → 通配 '*' → 匿名
 * - GITX-14 组④重提同键覆盖即轮换 → 立即释放引用该凭据的直连实例
 * - GITX-15 组④删除凭据 → 立即释放引用实例 + 徽标实时查库即消（同会话再打开不带旧 token）
 * - GITX-16 GitLab 数字 id 项目 → namespace 为空 → 只有通配凭据能命中
 * - GITX-17 GitLab 自建域主机名归一（三形态恒同 storeId，不产生第二行）
 * - GITX-18 git 挂载的编辑预填形态（git 字段回填、PAT 不回填、访问方式禁用 + 直连提示）
 * - GITX-19 组④凭据表单必填校验与删除确认文案
 * - GITX-20 GitHub raw 403（无限速头）→ 同样走 git/blobs 兜底，且与限速分支严格分流
 * - GITX-21 读清单里不存在的路径 → 404 特征化文案，且零 raw/blobs 请求
 * - GITX-22 GitHub prefix 多段下钻（'a/b'）：两次非递归 trees + 一次 recursive
 * - GITX-23 GitHub commits 响应缺 sha → 形态异常文案（不静默当空 ref）
 * - GITX-24 GitLab tree 响应非数组 → 形态异常文案
 * - GITX-25 GitLab 项目响应缺数字 id → 形态异常文案
 * - GITX-26 GitLab 侧错误族文案（401 认证 / 404 共用 notFound / 429 限速）
 * - GITX-27 GitLab commits 响应缺 commit id → 形态异常文案（形态异常四缝的最后一缝）
 * - GITX-28 GitHub prefix 下钻的「段缺失 / 非 tree」→ notFound 分支（一次非递归 trees 后即抛）
 * - GITX-29 GitHub 多段下钻的「中间树 truncated」→ 目录级截断文案（drill 侧截断防线）
 * - GITX-30 GitLab tree 条目 path 的相对 prefix 形态：与仓库相对形态归一收敛为同一形态
 * - GITX-31 GitHub 探测面（probe）的 prefix 下钻路径（探测请求序列含一次非递归下钻）
 * - GITX-32 GitLab 读取面 404（files/raw）→ 共用 notFound 文案落错误卡
 * - GITX-33 GitLab 读取面 401（files/raw）→ 认证提示文案落错误卡
 * - GITX-34 GitLab 打开面（清单层）401 / 429 → 状态栏认证提示 / 限速文案
 * - GITX-35 显式 PAT 优先于凭据库（gitTokenOf 三态优先级第一档）
 * - GITX-36 GitLab namespace 派生的精确命中（项目路径剥末段 → namespace）
 * - GITX-37 GitHub submodule（type='commit'）条目在递归清单与 BFS 路径中均被跳过
 * - GITX-38 prefix 下钻 + 清单截断 → BFS 分层的 mountPrefix 回补（组合面）
 * - GITX-39 raw URL 的逐段 encodeURIComponent（文件名含空格 / #）
 * - GITX-40 Git 挂载 prefix 变更 → storeId 变更 → 旧记录清理（面板不出现双行）
 * - GITX-41 组④凭据表单的「更新既有凭据」标题（同 host+owner 命中既有条目）
 * - GITX-42 GitHub 凭据库主机归一匹配（'https://github.com' 条目与挂载侧 'github.com'
 *   同键命中——L5 翻转原「逐字匹配恒匿名」口径，2026-11-29）
 * - GITX-43 GitLab 双表单落库（'gitlab.test' 与 'https://gitlab.test/'）→ 归一同键
 *   同一凭据条目，两形态挂载均命中
 * - GITX-44 老形态（原文键）凭据条目失配即作废——新挂载匿名、条目不迁移（L5 无迁移
 *   无兼容读，用户拍板）
 * - GITX-45 GitLab 凭据三面一致（直读 IndexedDB）：落库键**归一形态**（id =
 *   'gitcred:https://gitlab.test:grp'）/ 展示面**原文**（行显示 'gitlab.test:grp'，
 *   不含带 scheme 的归一串）/ 直连记录 credentialKey **归一形态**
 *   （'https://gitlab.test:grp'）——GITX-44 只钉老形态不迁移面，本条钉归一形态
 *   新建条目的三面一致
 * - GITX-46 通配凭据跨拼写命中（条目 host='gitlab.test' + owner='*' ↔ 挂载
 *   host='https://gitlab.test/'）——归一后的通配条目跨拼写命中，读请求带
 *   PRIVATE-TOKEN，且不误取同主机另一 owner 的精确条目 / 另一主机的通配条目
 * - GITX-47 GitHub 直连网络不可达（fetch 抛 TypeError）→ git.github-cors-failure
 *   特征化文案整段逐字节（探测面 + 树源级常驻详情块两处），且不出 GitLab 侧同码
 *   文案片段、不出裸码（码形态与目录键形态均不得上屏）
 * - GITX-48 直连挂载来源的 Git 面板三态（S-E4 补锚，2026-12-22 残余收口批）：
 *   S3 带 `.git/HEAD` 对象 → Git 钮出现（probe 两读命中）；DAV 无 `.git` 两读皆
 *   404 → 切换器整体不出现；GitHub 直连清单外路径清单 miss 即抛（零 raw 探测读）
 *   → 不可用、切换器不出现
 *
 * 来源 spec/plan：docs/superpowers/plans/2026-11-19-e2e-strengthening.md §3.1
 * （GITX- 段 31 场景 + mock 纪律）；既有直连域脚本 apps/web/e2e/b-git-remote-mounts.spec.ts
 * （GIT-01..06 全链先例）。
 *
 * 链路源码锚（packages/vviewer-core/src/tree/directGit.ts）：
 * - 清单层：:623 githubDrillSubtree（prefix 逐段下钻，段缺失/非 tree → notFound，
 *   中间树 truncated → 目录级截断）/ :653 githubBfsCollect（truncated 后逐目录 BFS，
 *   目录级 truncated 抛错、请求数 >1000 抛超限）/ :719 sliceManifestChildren（切片零请求）
 * - 读取层：:834-891 read（raw 优先 → 401/403/404 走 git/blobs 兜底，blob sha 取自清单；
 *   清单 miss 直接抛 notFound 且零网络请求）
 * - 探测面：:1034 probeGithubDirect（ref 解析 + drill + 单次 recursive 采样，**不做 BFS**）/
 *   :1051 probeGitlabDirect（项目 id → commit id → tree 首页采样）
 * - 错误面：:426 ensureGitOk（限速优先 → 401 → 404 共用 notFound → 其余 + 采样体 ≤512）
 * - 装配面：apps/web/src/lib/mountsSync.ts:71-90（12 个文案注入缝）/ :408 resolveGitCredential
 *   （精确 owner → 通配 '*' → 匿名；host 双侧 normalizeGitHost 归一——L5 匹配面归一）/
 *   :439 gitTokenOf；apps/web/src/lib/mountsManager.ts
 *   :215 namespace 派生（数字 id 项目 → ''）/ :446-458 recordHasCredential（credentialKey
 *   只作候选——实时查凭据库命中才显示「凭据已存」）/ :652 formatProbeResult；
 *   apps/web/src/lib/MountsManager.svelte:483-520 submitCredForm（重提同键覆盖即轮换 +
 *   释放持有实例）/ :526-547 removeCredential（删除条目 → 释放引用该凭据的存活实例）；
 *   apps/web/src/lib/openFlow.svelte.ts:289 openDirectMount（存活实例复用）/ :302
 *   releaseDirectMountStore。
 *
 * 装置复用声明（spec 之间不得互相 import —— 以下均为本文件内独立副本，形态照
 * b-git-remote-mounts.spec.ts:32-315）：hash8（FNV-1a，与 core singleFile.ts 同算法）/
 * mockGithub / mockGitlab / seedMountRecord / seedSnapshot / openMountsPanel /
 * fillGithubForm / fillGitlabForm / seeTreeRow。跨 spec 共享的通用装置只取引用
 * drawer.ts（openDrawerIfNarrow / closeDrawerIfOpened）与 tabbar-menu.ts（openMenu）
 * 与 helpers.ts（waitAppMounted）——三者是 helper 模块非 spec 文件，不构成用例重复注册。
 *
 * mock 纪律（计划 §3.1）：
 * ① route 处理器必须先判 req.method()==='OPTIONS' 并回 200 + CORS 头
 *    （access-control-allow-origin: * + access-control-allow-headers:
 *    authorization,content-type,private-token）——带凭据的跨域请求浏览器先发预检，
 *    漏应答则浏览器直接拒绝响应，所有带凭据的 raw/blobs 断言全红；
 * ② 响应头必须含 access-control-expose-headers: link,x-ratelimit-limit,x-ratelimit-remaining
 *    ——ensureGitOk 限速判定（读 x-ratelimit-remaining）与 parseLinkNext 分页读头的前提；
 * ③ 未命中形态一律兜底 404（防静默假绿）。
 *
 * 断言口径注：
 * - 状态栏一次性提示 4s 自动消失（apps/web/src/lib/serverConnect.svelte.ts:56
 *   showStatusNotice 默认 duration=4000）——「提示曾出现」用 addInitScript +
 *   MutationObserver 探针记录历史文案（expectStatusContains 轮询），不与 4s 窗口赛跑，
 *   也不用裸 sleep；同法用于「全程无截断文案」的否定断言。
 * - 请求次数/顺序一律用 mock 侧请求日志表达（不用 Date.now 跨进程时序）。
 * - 树行断言经 drawer.ts 适配 ≤900px 抽屉断点（seeTreeRow / clickTreeRow）。
 * - **trees 响应的条目数组在 `tree` 键下**（GitHub trees API 形态——core 读 `t.tree`，
 *   directGit.ts:676/:704）：条目数组放顶层会被 core 读成**空清单且不报错**（树空、
 *   零子行、无失败提示）——mock 的 map 值因此支持「条目数组」（自动包成
 *   `{sha,truncated:false,tree:[…]}`）与「完整响应体」两形态（2026-11-20 首轮门禁
 *   实证：六个 GitHub 场景因顶层数组静默读成空清单而红）。
 * - **confirm 对话框：监听先挂、点击后等**：`window.confirm` 的 dialog 事件会让
 *   Playwright 的 click actionability 一直等它被处理——「先 await click 再 await
 *   dialog.accept()」互锁至超时；正确形态是先挂 `page.waitForEvent('dialog').then(
 *   d => {…; void d.accept(); …})`，再 click，最后 await 那个 promise 取文案
 *   （b-git-remote-mounts.spec.ts:589 同款；2026-11-20 首轮门禁实证三例 click 超时）。
 * - GITX-13 的三级匹配三态需要「匿名」态在**通配条目入库前**落库（通配条目对同 host
 *   全部 owner 生效——mountsSync.ts:420），故 carol 挂载先于通配条目保存、bob 挂载后于
 *   通配条目保存；alice 挂载在精确条目入库后保存。产品语义不变，详见域文档 §3。
 */

const GIT_CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,private-token',
  'access-control-allow-methods': 'GET,OPTIONS',
  'access-control-expose-headers': 'link,x-ratelimit-limit,x-ratelimit-remaining'
};

/** GitHub 固定身份（40 位 commit sha——sha8 断言用）。 */
const GH_COMMIT = '1234567890abcdef1234567890abcdef12345678';
const GH_SHA8 = GH_COMMIT.slice(0, 8);
/** GitLab 数字项目 id（/projects/{id}/... 路径段）。 */
const GL_PID = 42;

/**
 * FNV-1a hash8（core singleFile.ts 同算法镜像；b-git-remote-mounts :32 先例）：
 * e2e 侧预置快照 storeId 需与 githubDirectStoreId / gitlabDirectStoreId 精确闭环
 * （identity = kind\u001fowner\u001frepo\u001fref\u001fnormalizeMountPrefix(prefix)）。
 */
function hash8(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** GitHub storeId（githubDirectStoreId 同公式镜像——快照直写用）。 */
function githubStoreId(owner: string, repo: string, ref: string, prefix: string): string {
  const norm = prefix === '' ? '' : `${prefix.replace(/^\/+|\/+$/g, '')}/`;
  return `githubdirect:${hash8(['github', owner, repo, ref, norm].join('\u001f'))}`;
}

/** mock 侧请求记录（url + 鉴权头）。 */
interface MockCall {
  url: string;
  auth: string;
}

interface GithubMockOpts {
  /** commits 端点按 ref 分发的 sha（缺省用 commitsSha）。 */
  commitsByRef?: Record<string, string>;
  /** commits 端点缺省 sha；null = 响应无 sha 键（GITX-23 形态异常面）。 */
  commitsSha?: string | null;
  /** commits 端点状态码（非 200 直接失败）。 */
  commitsStatus?: number;
  /** commits 端点附加响应头（403 限速形态 x-ratelimit-remaining:0）。 */
  commitsHeaders?: Record<string, string>;
  /** 非递归 trees 响应：sha → 响应体。 */
  trees?: Record<string, unknown>;
  /** 非递归 trees 缺省响应体（sha 未命中时）。 */
  treesDefault?: unknown;
  /** 非递归 trees 动态生成（按到达序出队号生成条目——BFS 队列扩张面用）。 */
  treesDynamic?: (seq: number, sha: string) => unknown;
  /** recursive trees 响应：sha → 响应体。 */
  recursiveTrees?: Record<string, unknown>;
  /** recursive trees 缺省响应体。 */
  recursiveDefault?: unknown;
  /** git/blobs 响应：blob sha → base64 内容。 */
  blobs?: Record<string, string>;
  /** git/blobs 端点状态码（非 200 直接失败）。 */
  blobsStatus?: number;
  /** raw 端点状态码（非 200 直接失败——401/403/404 形态）。 */
  rawStatus?: number;
  /** raw 端点附加响应头（403 限速形态）。 */
  rawHeaders?: Record<string, string>;
  /** raw 文件：仓库相对 path（sha 段之后）→ 内容。 */
  files?: Record<string, string>;
  /** api.github.com 全部请求日志。 */
  apiCalls?: MockCall[];
  /** raw.githubusercontent.com 全部请求日志。 */
  rawCalls?: MockCall[];
  /** 非递归 trees 请求的 sha 到达序（BFS 请求序断言）。 */
  treeShas?: string[];
}

/**
 * trees 响应体归一：GitHub trees API 的**条目数组在响应体的 `tree` 键下**
 * （core 读 `t.tree`——directGit.ts:676/:704），顶层数组会被读成空清单。
 * map 的值因此支持两形态：「条目数组」（本文件各场景的紧凑写法）与「完整响应体」
 * （需要 `truncated` 标记时用）；数组形态统一包成 `{sha,truncated:false,tree:[]}`。
 */
function treesBody(value: unknown, sha: string): unknown {
  if (Array.isArray(value)) return { sha, truncated: false, tree: value };
  return value;
}

async function mockGithub(page: Page, opts: GithubMockOpts = {}): Promise<void> {
  const apiCalls = opts.apiCalls ?? [];
  const rawCalls = opts.rawCalls ?? [];
  const treeShas = opts.treeShas ?? [];
  await page.route('**api.github.com/**', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body: '' });
    }
    const url = req.url();
    const u = new URL(url);
    const path = u.pathname;
    apiCalls.push({ url, auth: req.headers()['authorization'] ?? '' });

    const commits = /^\/repos\/([^/]+)\/([^/]+)\/commits\/([^/]+)$/.exec(path);
    if (commits !== null) {
      const ref = commits[3] ?? '';
      if (opts.commitsStatus !== undefined && opts.commitsStatus !== 200) {
        return void route.fulfill({
          status: opts.commitsStatus,
          headers: { ...GIT_CORS_HEADERS, ...(opts.commitsHeaders ?? {}) },
          body: JSON.stringify({ message: 'err' })
        });
      }
      // commitsSha 显式 null = 响应无 sha 键（GITX-23 形态异常面）——不能用 ?? 链
      let sha: string | null;
      if (opts.commitsByRef !== undefined && opts.commitsByRef[ref] !== undefined) {
        sha = opts.commitsByRef[ref] ?? null;
      } else if (opts.commitsSha !== undefined) {
        sha = opts.commitsSha;
      } else {
        sha = GH_COMMIT;
      }
      return void route.fulfill({
        status: 200,
        headers: GIT_CORS_HEADERS,
        body: JSON.stringify(sha === null ? {} : { sha })
      });
    }

    const tree = /^\/repos\/[^/]+\/[^/]+\/git\/trees\/([^/]+)$/.exec(path);
    if (tree !== null) {
      const sha = tree[1] ?? '';
      if (u.searchParams.get('recursive') === '1') {
        const body = treesBody(opts.recursiveTrees?.[sha] ?? opts.recursiveDefault, sha);
        return void route.fulfill({
          status: 200,
          headers: GIT_CORS_HEADERS,
          body: JSON.stringify(body ?? { sha, truncated: false, tree: [] })
        });
      }
      treeShas.push(sha);
      if (opts.treesDynamic !== undefined) {
        const body = opts.treesDynamic(treeShas.length, sha);
        return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body: JSON.stringify(body) });
      }
      const body = treesBody(opts.trees?.[sha] ?? opts.treesDefault, sha);
      return void route.fulfill({
        status: 200,
        headers: GIT_CORS_HEADERS,
        body: JSON.stringify(body ?? { sha, truncated: false, tree: [] })
      });
    }

    const blob = /^\/repos\/[^/]+\/[^/]+\/git\/blobs\/([^/]+)$/.exec(path);
    if (blob !== null) {
      if (opts.blobsStatus !== undefined && opts.blobsStatus !== 200) {
        return void route.fulfill({
          status: opts.blobsStatus,
          headers: GIT_CORS_HEADERS,
          body: JSON.stringify({ message: 'Not Found', detail: 'blob err' })
        });
      }
      const b64 = opts.blobs?.[blob[1] ?? ''];
      if (b64 === undefined) {
        return void route.fulfill({
          status: 404,
          headers: GIT_CORS_HEADERS,
          body: JSON.stringify({ message: 'Not Found' })
        });
      }
      return void route.fulfill({
        status: 200,
        headers: GIT_CORS_HEADERS,
        body: JSON.stringify({ content: b64, encoding: 'base64' })
      });
    }

    return void route.fulfill({
      status: 404,
      headers: GIT_CORS_HEADERS,
      body: JSON.stringify({ message: 'not found' })
    });
  });

  await page.route('**raw.githubusercontent.com/**', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body: '' });
    }
    const url = req.url();
    rawCalls.push({ url, auth: req.headers()['authorization'] ?? '' });
    if (opts.rawStatus !== undefined && opts.rawStatus !== 200) {
      return void route.fulfill({
        status: opts.rawStatus,
        headers: { ...GIT_CORS_HEADERS, ...(opts.rawHeaders ?? {}) },
        body: 'raw error'
      });
    }
    const segs = new URL(url).pathname.split('/').filter((s) => s !== '');
    const rel = segs
      .slice(3)
      .map((s) => decodeURIComponent(s))
      .join('/');
    const body = opts.files?.[rel];
    if (body !== undefined) {
      return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body });
    }
    return void route.fulfill({ status: 404, headers: GIT_CORS_HEADERS, body: 'not found' });
  });
}

interface GitlabMockOpts {
  /** 实例基址（route glob 与请求基址断言用）。 */
  host: string;
  /** 项目响应 id；null = 响应无 id（GITX-25 形态异常面）。 */
  projectId?: number | null;
  /** 项目端点状态码。 */
  projectStatus?: number;
  /** 项目端点附加响应头。 */
  projectHeaders?: Record<string, string>;
  /** commits 响应 id；null = 响应无 id（GITX-27 形态异常面）。 */
  commitId?: string | null;
  /** commits 端点状态码。 */
  commitStatus?: number;
  /** commits 端点附加响应头。 */
  commitHeaders?: Record<string, string>;
  /** tree 响应按页分发（page 从 1 起；Link 头恒不发 → 退化 page 参数路径）。 */
  treePages?: (page: number) => unknown;
  /** tree 固定响应体（覆盖 treePages——非数组形态 GITX-24 用）。 */
  treeBody?: unknown;
  /** tree 端点状态码。 */
  treeStatus?: number;
  /** files/raw 内容：仓库相对 path → 内容。 */
  files?: Record<string, string>;
  /** files/raw 端点状态码（401/404 读取面错误族）。 */
  rawStatus?: number;
  /** 全部请求日志。 */
  apiCalls?: MockCall[];
  /** tree 请求 URL 序列（分页顺序断言）。 */
  treeUrls?: string[];
  /** files/raw 请求日志。 */
  rawCalls?: MockCall[];
}

async function mockGitlab(page: Page, opts: GitlabMockOpts): Promise<void> {
  const apiCalls = opts.apiCalls ?? [];
  const treeUrls = opts.treeUrls ?? [];
  const rawCalls = opts.rawCalls ?? [];
  await page.route(`**${opts.host}/**`, (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body: '' });
    }
    const url = req.url();
    const u = new URL(url);
    const path = u.pathname;
    const auth = req.headers()['private-token'] ?? '';
    apiCalls.push({ url, auth });

    if (/^\/api\/v4\/projects\/[^/]+$/.test(path)) {
      if (opts.projectStatus !== undefined && opts.projectStatus !== 200) {
        return void route.fulfill({
          status: opts.projectStatus,
          headers: { ...GIT_CORS_HEADERS, ...(opts.projectHeaders ?? {}) },
          body: JSON.stringify({ message: 'err' })
        });
      }
      const id = opts.projectId === undefined ? GL_PID : opts.projectId;
      return void route.fulfill({
        status: 200,
        headers: GIT_CORS_HEADERS,
        body: JSON.stringify(id === null ? {} : { id })
      });
    }

    if (/^\/api\/v4\/projects\/[^/]+\/repository\/commits\/[^/]+$/.test(path)) {
      if (opts.commitStatus !== undefined && opts.commitStatus !== 200) {
        return void route.fulfill({
          status: opts.commitStatus,
          headers: { ...GIT_CORS_HEADERS, ...(opts.commitHeaders ?? {}) },
          body: JSON.stringify({ message: 'err' })
        });
      }
      const id = opts.commitId === undefined ? 'e'.repeat(40) : opts.commitId;
      return void route.fulfill({
        status: 200,
        headers: GIT_CORS_HEADERS,
        body: JSON.stringify(id === null ? {} : { id })
      });
    }

    if (/^\/api\/v4\/projects\/[^/]+\/repository\/tree$/.test(path)) {
      treeUrls.push(url);
      if (opts.treeStatus !== undefined && opts.treeStatus !== 200) {
        return void route.fulfill({
          status: opts.treeStatus,
          headers: GIT_CORS_HEADERS,
          body: JSON.stringify({ message: 'err' })
        });
      }
      if (opts.treeBody !== undefined) {
        return void route.fulfill({
          status: 200,
          headers: GIT_CORS_HEADERS,
          body: JSON.stringify(opts.treeBody)
        });
      }
      const page = Number(u.searchParams.get('page') ?? '1');
      const body = opts.treePages !== undefined ? opts.treePages(page) : [];
      return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body: JSON.stringify(body) });
    }

    const raw = /^\/api\/v4\/projects\/[^/]+\/repository\/files\/(.+)\/raw$/.exec(path);
    if (raw !== null) {
      rawCalls.push({ url, auth });
      if (opts.rawStatus !== undefined && opts.rawStatus !== 200) {
        return void route.fulfill({
          status: opts.rawStatus,
          headers: GIT_CORS_HEADERS,
          body: JSON.stringify({ message: 'err' })
        });
      }
      const rel = decodeURIComponent(raw[1] ?? '');
      const body = opts.files?.[rel];
      if (body !== undefined) {
        return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body });
      }
    }

    return void route.fulfill({ status: 404, headers: GIT_CORS_HEADERS, body: '{}' });
  });
}

/** 状态栏一次性提示历史捕获（addInitScript + MutationObserver 探针）。
 *  状态栏提示 4s 自动消失（serverConnect.svelte.ts:56）——「提示曾出现」是本域
 *  多处场景的可观测点（源级加载失败面），探针记录历史文案消除断言时序竞速。 */
async function installStatusProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __vvStatusTexts?: string[] };
    w.__vvStatusTexts = [];
    const obs = new MutationObserver(() => {
      const el = document.querySelector('.vv-statusbar');
      if (el === null) return;
      const txt = (el.textContent ?? '').trim();
      if (txt === '') return;
      const list = w.__vvStatusTexts ?? [];
      if (list[list.length - 1] !== txt) list.push(txt);
      w.__vvStatusTexts = list;
    });
    obs.observe(document, { childList: true, subtree: true, characterData: true });
  });
}

async function statusTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __vvStatusTexts?: string[] }).__vvStatusTexts ?? []);
}

/** 「状态栏曾出现某文案」断言（轮询探针历史，不与 4s 自动消失窗口赛跑）。预算
 * 20s→60s（2026-11-28 门禁负载批订正）：慢路径（GITX-03 BFS 打满 1000 请求）
 * 实测 solo 已 12s，并发门禁/宿主构建负载下线性放大越 20s——谓词不变，预算对齐
 * 本文件用例级 180s 口径；命中即返回，不影响快路径。 */
async function expectStatusContains(page: Page, needle: string): Promise<void> {
  await expect
    .poll(async () => (await statusTexts(page)).join('\n'), { timeout: 60_000 })
    .toContain(needle);
}

/** 「状态栏全程未出现某文案」断言（探针历史全量扫描）。 */
async function expectStatusNotContains(page: Page, needle: string): Promise<void> {
  expect((await statusTexts(page)).join('\n')).not.toContain(needle);
}

/** ⋯ 菜单通道打开目录管理页（b-git-remote-mounts :222 同款——本文件独立副本；
 *  加「已开则不重复 toggle」守卫：菜单条目是 toggle 语义，开态直点会收起面板）。 */
async function openMountsPanel(page: Page): Promise<void> {
  if ((await page.locator('.vv-mounts-manager').count()) > 0) return;
  await openMenu(page);
  await page.locator('button[aria-label="目录管理"]').click();
  await expect(page.locator('.vv-mounts-manager')).toBeVisible();
}

/** 关闭目录管理页（Esc 通道）。 */
async function closeMountsPanel(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
}

/** GitHub 表单 fill（#vv-mm-* 镜像 b-git-remote-mounts :229 形态——backend select 先选 github）。 */
async function fillGithubForm(
  page: Page,
  f: { label: string; owner: string; repo: string; ref: string; prefix?: string; token?: string }
): Promise<void> {
  await page.locator('#vv-mm-backend').selectOption('github');
  await page.locator('#vv-mm-label').fill(f.label);
  await page.locator('#vv-mm-owner').fill(f.owner);
  await page.locator('#vv-mm-repo').fill(f.repo);
  await page.locator('#vv-mm-ref').fill(f.ref);
  if (f.prefix !== undefined) await page.locator('#vv-mm-prefix').fill(f.prefix);
  if (f.token !== undefined) await page.locator('#vv-mm-secret').fill(f.token);
}

/** GitLab 表单 fill（host 复用 #vv-mm-endpoint 字段）。 */
async function fillGitlabForm(
  page: Page,
  f: { label: string; host: string; project: string; ref: string; prefix?: string; token?: string }
): Promise<void> {
  await page.locator('#vv-mm-backend').selectOption('gitlab');
  await page.locator('#vv-mm-label').fill(f.label);
  await page.locator('#vv-mm-endpoint').fill(f.host);
  await page.locator('#vv-mm-repo').fill(f.project);
  await page.locator('#vv-mm-ref').fill(f.ref);
  if (f.prefix !== undefined) await page.locator('#vv-mm-prefix').fill(f.prefix);
  if (f.token !== undefined) await page.locator('#vv-mm-secret').fill(f.token);
}

/** 挂载表单保存（提交按钮 accessible name 精确为「保存」——「保存凭据」是另一按钮）。 */
async function saveMountForm(page: Page): Promise<void> {
  await page.locator('.vv-mm-form').getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('.vv-mm-form')).toHaveCount(0);
}

/** 组②（前端配置挂载）行定位。 */
function mountRow(page: Page, label: string) {
  return page.locator('section[aria-label="前端配置挂载"] .vv-mm-item', { hasText: label });
}

/** 组④（Git 凭据）行定位。 */
function credRow(page: Page, key: string) {
  return page.locator('section[aria-label="Git 凭据"] .vv-mm-item', { hasText: key });
}

/** 「打开」挂载并收起面板。 */
async function openMountRow(page: Page, label: string): Promise<void> {
  await mountRow(page, label).getByRole('button', { name: '打开', exact: true }).click();
  await closeMountsPanel(page);
}

/** 新增一条 Git 凭据（组④表单——host/owner/token 三必填）。 */
async function addCredential(
  page: Page,
  c: { host: string; owner: string; token: string }
): Promise<void> {
  await page.getByRole('button', { name: '＋ 添加凭据' }).click();
  await page.locator('#vv-mm-cred-host').fill(c.host);
  await page.locator('#vv-mm-cred-owner').fill(c.owner);
  await page.locator('#vv-mm-cred-token').fill(c.token);
  await page.locator('.vv-mm-form').getByRole('button', { name: '保存凭据' }).click();
  await expect(credRow(page, `${c.host}:${c.owner}`)).toBeVisible();
}

/** 树行可见断言的抽屉适配（b-git-remote-mounts :303 同款）。 */
async function seeTreeRow(page: Page, text: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await expect(page.locator('.vv-tree-row', { hasText: text }).first()).toBeVisible();
  await closeDrawerIfOpened(page, drawer);
}

/** 树行点击（抽屉适配）。 */
async function clickTreeRow(page: Page, text: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: text }).first().click();
  await closeDrawerIfOpened(page, drawer);
}

/** 源行可见断言（源级加载失败面：源行仍在、子行全无）。 */
async function seeSourceRow(page: Page, label: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await expect(page.locator('.vv-tree-src-label', { hasText: label }).first()).toBeVisible();
  await closeDrawerIfOpened(page, drawer);
}

/** IndexedDB 直写 `mounts` store（b-git-remote-mounts :255 同款——五 store 幂等补建）。 */
async function seedMountRecord(page: Page, rec: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (rec) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('vviewer');
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('mounts', 'readwrite');
      tx.objectStore('mounts').put(rec, (rec as { id: string }).id);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, rec);
}

/**
 * git 可用性探测读的判定（**排除项**）：文件渲染完成后 fire-and-forget 探 git 仓库
 * （ViewerPane.svelte:1076 → git/gitProbe.ts:71-105），对**一切来源**逐级发——每级
 * 先读 `.git` 判形态，非 gitdir: 文件回落读 `.git/HEAD`（2026-12-22 D1 读序，无 git
 * 仓库时两读皆 404）——远端 git 直连挂载的清单面永不含 `.git`（GitLab tree API 不
 * 暴露），两读恒 404 → 负缓存不再重试（gitProbe.ts 失败口径）。它与业务内容读不同源，
 * 去重/计数断言须排除（b-mounts-direct-stores.spec.ts 的 isGitProbeUrl 同款排除口径）。
 * URL 形态：GitLab 通道路径段全路径 encodeURIComponent（directGit.ts:1004-1006）→
 * `.git`（形态判别读）与 `.git` + `%2F` + `HEAD`（回落读，`%2F` 亦可能小写 `%2f`）——
 * `.git` 按完整路径段匹配（段界 `%2f`/`/`/串尾/`?`/`#`），`.gitignore` 等 `.git*`
 * 同名业务文件不误伤。
 */
function isGitProbeRead(url: string): boolean {
  return /(?:%2f|\/)\.git(?:%2f|\/|$|\?|#)/i.test(url);
}

/**
 * GitLab 读取面请求筛选（files/raw 通道）——**排除 git 可用性探测读**（见 isGitProbeRead）。
 * 读请求条数**不作精确值断言**：GitLab 清单条目不带 size（core 的 loadManifest 不收
 * size——directGit.ts:960-963）→ source.size 恒 null → dispatcher 走「head 探测 +
 * 全量补拉」两段读（dispatcher.ts:429-433/:556-560），且渲染 effect 可能重跑一轮
 * 再添一次 head 读——总条数受时序影响（非本域契约）。稳定判据取三条：读目标 URL
 * **去重后恰 1 个**（读只落在目标文件上——错寻址即翻红）、请求数 **≥2**（两段读形态
 * 在，退化为单请求即翻红）、鉴权头（带 / 不带 PRIVATE-TOKEN）。
 */
function gitlabReadCalls(apiCalls: MockCall[]): MockCall[] {
  return apiCalls.filter((c) => c.url.includes('/repository/files/') && !isGitProbeRead(c.url));
}

/** IndexedDB 直读 `mounts` store 全量（记录面断言——旧记录清理链用；b-mounts-manager
 *  同款读法）。返回 records 数组（kind 判别在调用侧做）。 */
async function readMountRecords(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('vviewer');
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const recs = await new Promise<unknown[]>((resolve, reject) => {
      const tx = db.transaction('mounts', 'readonly');
      const req = tx.objectStore('mounts').getAll();
      req.onsuccess = () => resolve(req.result as unknown[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return recs as Array<Record<string, unknown>>;
  });
}

/** IndexedDB 直写 kv 'workspaces' 快照（b-git-remote-mounts :279 同款）。 */
async function seedSnapshot(page: Page, snap: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (snap) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('vviewer');
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(snap, 'workspaces');
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, snap);
}

/** 等快照落库含某路径的 tab（刷新恢复链的前置门——persist 是 300ms 尾随防抖的异步面）。 */
async function waitSnapshotHasPath(page: Page, path: string): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(async (p) => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open('vviewer');
            req.onupgradeneeded = () => {
              const d = req.result;
              for (const s of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
                if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
              }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          const snap = await new Promise<unknown>((resolve, reject) => {
            const tx = db.transaction('kv', 'readonly');
            const req = tx.objectStore('kv').get('workspaces');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          db.close();
          const ws = (snap as { workspaces?: Array<{ tabs?: Array<{ path?: string }> }> } | undefined)
            ?.workspaces;
          return (ws ?? []).some((w) => (w.tabs ?? []).some((t) => t.path === p));
        }, path),
      { timeout: 20_000 }
    )
    .toBe(true);
}

test.describe('b-git-direct-stores Git 远端直连 store 与凭据库', () => {
  test('GITX-01：GitHub 清单 truncated:true → 逐目录 BFS 全量分层，子目录展开为纯内存切片（零新增请求）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    const treeShas: string[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      treeShas,
      recursiveDefault: { truncated: true, tree: [] },
      trees: {
        [GH_COMMIT]: [{ path: 'docs', type: 'tree', sha: 'aaaa1111' }],
        aaaa1111: [{ path: 'guide.md', type: 'blob', sha: 'bbbb2222', size: 8 }]
      },
      files: { 'docs/guide.md': '# guide\n\nGITX01 body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    // 根层：只有目录行 'docs'（BFS 收 blob → 切片出目录）
    await seeTreeRow(page, 'docs');
    const bfsShas = treeShas.slice();
    expect(bfsShas).toEqual([GH_COMMIT, 'aaaa1111']); // 到达序：commit sha → 子目录 sha
    const beforeExpand = treeShas.length;

    // 展开 'docs' → 纯内存切片（sliceManifestChildren 零请求）
    await clickTreeRow(page, 'docs');
    await seeTreeRow(page, 'guide.md');
    expect(treeShas.length).toBe(beforeExpand); // 非递归 trees 计数不变（2→2）

    // 读文件：raw URL ref 槽 = commit sha + 仓库相对路径回补
    await clickTreeRow(page, 'guide.md');
    await expect(page.locator('.vv-viewer-host')).toContainText('GITX01 body', { timeout: 20_000 });
    expect(rawCalls.some((c) => c.url.includes(`/${GH_COMMIT}/docs/guide.md`))).toBe(true);
    expect(rawCalls.every((c) => !c.url.includes('/main/'))).toBe(true);
    // 全程无任何截断文案（截断防线：BFS 分层不产出截断提示）
    await expectStatusNotContains(page, '截断');
    expect(apiCalls.some((c) => c.url.includes('/commits/main'))).toBe(true);
  });

  test('GITX-02：GitHub 目录级 truncated → 状态栏「绝不静默截断」文案，源下无任何子行', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const treeShas: string[] = [];
    await mockGithub(page, {
      treeShas,
      recursiveDefault: { truncated: true, tree: [] },
      // 非递归响应带一个 ghost 条目：目录级 truncated 防线若失效（未抛错而静默收下
      // 这份清单），ghost.txt 会渲染成树行 → 「源下无任何子行」断言立即翻红
      treesDefault: { truncated: true, tree: [{ path: 'ghost.txt', type: 'blob', sha: 'g1' }] }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await expectStatusContains(
      page,
      '来源 e2e github 加载失败：GitHub 树清单不完整：tree API 目录级 truncated（清单截断，无法继续拉取）'
    );
    // 源行仍在（失败隔离语义：本源空列表不拖垮其他源），但源下无任何子行（非空目录假象）
    await seeSourceRow(page, 'e2e github');
    expect(await page.locator('.vv-tree-row').count()).toBe(0);
    // BFS 内首个目录请求即撞 truncated → 只发一次非递归 trees
    expect(treeShas).toEqual([GH_COMMIT]);
  });

  test('GITX-03：GitHub BFS 逐目录请求超 1000 上限 → 超限文案，且请求恰停在 1000 次', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const treeShas: string[] = [];
    await mockGithub(page, {
      treeShas,
      recursiveDefault: { truncated: true, tree: [] },
      // 非递归 trees 每次返回 1 个 tree 条目（sha 递增 hex）→ BFS 队列持续扩张到 >1000 目录
      treesDynamic: (seq) => {
        const child = `d${seq.toString(16).padStart(8, '0')}`;
        return {
          sha: child,
          truncated: false,
          tree: [{ path: `dir${seq}`, type: 'tree', sha: child }]
        };
      }
    });

    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await expectStatusContains(
      page,
      '来源 e2e github 加载失败：GitHub 树清单不完整：BFS 逐目录请求超过 1000 次上限（清单截断，无法继续拉取）'
    );
    // 请求恰停在 1000 次（第 1001 次不发——抛错在发请求之前）
    expect(treeShas.length).toBe(1000);
    // 到达序形态：首个请求 sha = commit sha，其后为严格递增的子目录 sha 序列
    expect(treeShas[0]).toBe(GH_COMMIT);
    const tail = treeShas.slice(1);
    expect(tail).toEqual(Array.from({ length: 999 }, (_, i) => `d${(i + 1).toString(16).padStart(8, '0')}`));
    expect(tail.every((s, i) => i === 0 || s > (tail[i - 1] ?? ''))).toBe(true);
  });

  test('GITX-04：GitHub prefix 子目录下钻 + 路径回补（树为挂载相对、raw URL 回补仓库相对）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      trees: { [GH_COMMIT]: [{ path: 'docs', type: 'tree', sha: 'cccc3333' }] },
      recursiveTrees: {
        cccc3333: { truncated: false, tree: [{ path: 'guide.md', type: 'blob', sha: 'dddd4444', size: 8 }] }
      },
      files: { 'docs/guide.md': '# guide\n\nGITX04 body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'docs'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await seeTreeRow(page, 'guide.md');
    // 树只有挂载相对形态（prefix 层 'docs' 不再出现）
    expect(await page.locator('.vv-tree-row', { hasText: 'docs' }).count()).toBe(0);
    expect(await page.locator('.vv-tree-row').count()).toBe(1);

    // api 请求序列恰 3 条：commits → 非递归下钻 → recursive（prefix 单段无第二次下钻）
    expect(apiCalls.length).toBe(3);
    expect(apiCalls[0]?.url).toContain('/repos/octo/repo/commits/main');
    expect(apiCalls[1]?.url).toContain(`/repos/octo/repo/git/trees/${GH_COMMIT}`);
    expect(apiCalls[1]?.url).not.toContain('recursive=1');
    expect(apiCalls[2]?.url).toContain('/repos/octo/repo/git/trees/cccc3333?recursive=1');

    // 读文件：raw URL 回补仓库相对路径
    await clickTreeRow(page, 'guide.md');
    await expect(page.locator('.vv-viewer-host')).toContainText('GITX04 body', { timeout: 20_000 });
    expect(rawCalls.some((c) => c.url.includes(`/${GH_COMMIT}/docs/guide.md`))).toBe(true);
  });

  test('GITX-05：GitHub raw 401 → git/blobs 兜底（内容可读、blob sha 取自清单、PAT 头带上）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      rawStatus: 401,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      blobs: { blob1111: 'YmxvYiBib2R5' } // base64('blob body')
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      token: 'PAT1'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('blob body', { timeout: 20_000 });

    // blobs 兜底：sha 段 == 清单里的 blob sha（零额外寻址）+ PAT 头带上
    const blobCalls = apiCalls.filter((c) => c.url.includes('/git/blobs/'));
    expect(blobCalls.length).toBe(1);
    expect(blobCalls[0]?.url).toContain('/git/blobs/blob1111');
    expect(blobCalls[0]?.auth).toBe('Bearer PAT1');
    // raw 只发一次（不回退重试 raw）
    expect(rawCalls.length).toBe(1);
    expect(rawCalls[0]?.auth).toBe('Bearer PAT1');
  });

  test('GITX-06：raw 404 且 blobs 也 404 → 404 共用 notFound 文案落错误卡（非通用 HTTP 文案）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockGithub(page, {
      rawStatus: 404,
      blobsStatus: 404,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-error-card')).toBeVisible();
    await expect(page.locator('.vv-error-detail')).toContainText(
      'GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）'
    );
    // 404 分支不带错误体采样片段（ensureGitOk 的 404 分支不取 snippet）
    await expect(page.locator('.vv-error-detail')).not.toContainText('Not Found', { timeout: 20_000 });
    await expect(page.locator('.vv-error-detail')).not.toContainText('blob err', { timeout: 20_000 });
  });

  test('GITX-07：GitHub 探测面文案四分岔（429 / 403+限速头 → 限速；401 → 认证；403 无限速头 → 普通 HTTP 失败）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await installStatusProbe(page);
    await waitAppMounted(page);
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    const probe = page.locator('.vv-mm-form .vv-mm-probe');

    // ① 429 → 限速
    await mockGithub(page, { commitsStatus: 429 });
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(probe).toContainText('连接失败：GitHub API 限速：额度已用尽', { timeout: 20_000 });

    // ② 403 + x-ratelimit-remaining:0 → 限速（限速优先于普通 HTTP 失败面）
    await page.locator('#vv-mm-ref').fill('dev');
    await mockGithub(page, { commitsStatus: 403, commitsHeaders: { 'x-ratelimit-remaining': '0' } });
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(probe).toContainText('连接失败：GitHub API 限速：额度已用尽', { timeout: 20_000 });

    // ③ 401 → 认证提示
    await page.locator('#vv-mm-ref').fill('rel1');
    await mockGithub(page, { commitsStatus: 401 });
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(probe).toContainText(
      '连接失败：GitHub 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）'
    );

    // ④ 403 无限速头 → 普通 HTTP 失败（不得误判限速）
    await page.locator('#vv-mm-ref').fill('rel2');
    await mockGithub(page, { commitsStatus: 403 });
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(probe).toContainText('连接失败：GitHub 请求失败: HTTP 403', { timeout: 20_000 });
    await expect(probe).not.toContainText('限速', { timeout: 20_000 });
  });

  test('GITX-08：40 位 commit sha 作 ref → 零 commits 请求（ref 直用），raw URL 的 ref 槽就是该 sha', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const sha40 = 'abcdef0123456789abcdef0123456789abcdef01';
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      files: { 'a.txt': 'sha ref body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: sha40 });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('sha ref body', { timeout: 20_000 });

    // 零 commits 请求（isHex40 直用分支）
    expect(apiCalls.filter((c) => c.url.includes('/commits/')).length).toBe(0);
    // trees 请求恰 1 次（recursive 清单）
    expect(apiCalls.filter((c) => c.url.includes('/git/trees/')).length).toBe(1);
    // raw URL 的 ref 槽 == 该 sha（不含 /main/ 之类 ref 文本）
    expect(rawCalls.length).toBe(1);
    expect(rawCalls[0]?.url).toContain(`/${sha40}/a.txt`);
    expect(rawCalls[0]?.url).not.toContain('/main/');
  });

  test('GITX-09：GitHub 探测 truncated:true → 部分计数 + 截断注记，且探测不做 BFS（trees 请求恰 1 次）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      recursiveDefault: {
        truncated: true,
        tree: [
          { path: 'a.txt', type: 'blob', sha: 'b1' },
          { path: 'b.txt', type: 'blob', sha: 'b2' }
        ]
      }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await page.getByRole('button', { name: '测试连接' }).click();

    await expect(page.locator('.vv-mm-form .vv-mm-probe')).toContainText(
      new RegExp(`连接成功：2 个文件，ref ${GH_SHA8}，延迟 \\d+ ms（清单已截断，以上为部分计数）`)
    );
    // 探测不触发 BFS 分层：trees 请求恰 1 次（单次 recursive 采样）
    const treeCalls = apiCalls.filter((c) => c.url.includes('/git/trees/'));
    expect(treeCalls.length).toBe(1);
    expect(treeCalls[0]?.url).toContain('recursive=1');
  });

  test('GITX-10：GitLab 2 万条目上限 → 截断文案，tree 请求恰停在 200 次', async ({ page }) => {
    test.setTimeout(120_000);
    const treeUrls: string[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeUrls,
      treePages: (page) =>
        Array.from({ length: 100 }, (_, i) => ({
          id: `g${page}_${i}`,
          name: `f${page}_${i}.txt`,
          type: 'blob',
          path: `f${page}_${i}.txt`
        }))
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await expectStatusContains(
      page,
      '来源 e2e gitlab 加载失败：GitLab 树清单超过 20000 条目上限（清单截断，无法继续拉取）'
    );
    // 上限即停：tree 请求恰 200 次（第 201 页不发）
    expect(treeUrls.length).toBe(200);
    // 分页参数判据用 '&page='（URL 里恒有 per_page=100——用 'page=' 会误命中它）
    expect(treeUrls[0]).not.toContain('&page=');
    expect(treeUrls[199]).toContain('&page=200');
  });

  test('GITX-11：GitLab 分页退化（Link 头不可读）→ page 参数顺序走页直到短页，全量条目无遗漏', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const treeUrls: string[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeUrls,
      treePages: (p) =>
        p === 1
          ? Array.from({ length: 100 }, (_, i) => ({
              id: `g1_${i}`,
              name: `f1_${i}.txt`,
              type: 'blob',
              path: `f1_${i}.txt`
            }))
          : [
              { id: 'g2_0', name: 'g2_a.txt', type: 'blob', path: 'g2_a.txt' },
              { id: 'g2_1', name: 'g2_b.txt', type: 'blob', path: 'g2_b.txt' },
              { id: 'g2_2', name: 'g2_c.txt', type: 'blob', path: 'g2_c.txt' }
            ]
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    // 两页共 103 条 blob 全部出现在树里（树渲染完成 = 两页请求均已落袋）
    await expect(page.locator('.vv-tree-row')).toHaveCount(103);
    await seeTreeRow(page, 'f1_0.txt');
    await seeTreeRow(page, 'g2_c.txt');
    // 请求 URL 序列：首页（无 page=）→ &page=2（严格顺序、无并发）
    expect(treeUrls.length).toBe(2);
    expect(treeUrls[0]).not.toContain('&page='); // 分页参数判据用 '&page='（恒有 per_page=100）
    expect(treeUrls[1]).toContain('&page=2');
  });

  test('GITX-12：GitLab prefix 挂载 → tree 带 path 参数、条目路径归一回补、files/raw 全路径 %2F 编码', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const treeUrls: string[] = [];
    const rawCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeUrls,
      rawCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'sub/a.txt' }],
      files: { 'sub/a.txt': 'gitlab prefix body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main',
      prefix: 'sub'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    // 条目路径归一回补：树行显示 'a.txt'（不是 'sub/a.txt'）
    await expect(page.locator('.vv-tree-row .vv-tree-name')).toHaveText('a.txt');
    expect(await page.locator('.vv-tree-row', { hasText: 'sub/a.txt' }).count()).toBe(0);
    // tree 请求带 path=sub（清单层下钻）——树渲染完成即请求已落袋
    expect(treeUrls.length).toBe(1);
    expect(treeUrls[0]).toContain('path=sub');
    // 读文件：files/{全路径%2F编码}/raw?ref=main
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gitlab prefix body', { timeout: 20_000 });
    expect(rawCalls.some((c) => c.url.includes('/repository/files/sub%2Fa.txt/raw?ref=main'))).toBe(true);
  });

  test('GITX-13：凭据库三级匹配——精确 owner → 通配 \'*\' → 匿名', async ({ page }) => {
    test.setTimeout(90_000);
    const rawCalls: MockCall[] = [];
    const aliceSha = 'a'.repeat(40);
    const bobSha = 'b'.repeat(40);
    const carolSha = 'c'.repeat(40);
    await mockGithub(page, {
      rawCalls,
      commitsByRef: { 'alice-main': aliceSha, 'bob-main': bobSha, 'carol-main': carolSha },
      recursiveTrees: {
        [aliceSha]: { truncated: false, tree: [{ path: 'alice.txt', type: 'blob', sha: 'shaA', size: 5 }] },
        [bobSha]: { truncated: false, tree: [{ path: 'bob.txt', type: 'blob', sha: 'shaB', size: 5 }] },
        [carolSha]: { truncated: false, tree: [{ path: 'carol.txt', type: 'blob', sha: 'shaC', size: 5 }] }
      },
      files: { 'alice.txt': 'alice body\n', 'bob.txt': 'bob body\n', 'carol.txt': 'carol body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // ① 精确条目入库
    await addCredential(page, { host: 'github.com', owner: 'alice', token: 'T1' });
    // ② alice 挂载（精确命中 T1）
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'alice mount', owner: 'alice', repo: 'repo', ref: 'alice-main' });
    await saveMountForm(page);
    await expect(mountRow(page, 'alice mount').getByText('凭据已存')).toBeVisible();
    // ③ carol 挂载在通配条目入库前保存 → 记录面 credentialKey 落空 = 匿名
    //    （通配条目对同 host 全部 owner 生效——mountsSync.ts:420；匿名态必须先于通配落库才可观测）
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'carol mount', owner: 'carol', repo: 'repo', ref: 'carol-main' });
    await saveMountForm(page);
    // 存在性锚先行：挂载行必须在场，徽标缺席才只可能由「凭据已存不在场」造成
    await expect(mountRow(page, 'carol mount')).toBeVisible();
    await expect(mountRow(page, 'carol mount').getByText('凭据已存')).toHaveCount(0);
    // ④ 通配条目入库 → bob 挂载回落通配
    await addCredential(page, { host: 'github.com', owner: '*', token: 'T2' });
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'bob mount', owner: 'bob', repo: 'repo', ref: 'bob-main' });
    await saveMountForm(page);
    await expect(mountRow(page, 'bob mount').getByText('凭据已存')).toBeVisible();

    // 逐个打开读文件 → 读请求头分别钉死
    await openMountRow(page, 'alice mount');
    await clickTreeRow(page, 'alice.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('alice body', { timeout: 20_000 });

    await openMountsPanel(page);
    await openMountRow(page, 'bob mount');
    await clickTreeRow(page, 'bob.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('bob body', { timeout: 20_000 });

    await openMountsPanel(page);
    await openMountRow(page, 'carol mount');
    await clickTreeRow(page, 'carol.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('carol body', { timeout: 20_000 });

    const authOf = (file: string): string | undefined =>
      rawCalls.find((c) => c.url.includes(`/${file}`))?.auth;
    expect(authOf('alice.txt')).toBe('Bearer T1'); // 精确优先
    expect(authOf('bob.txt')).toBe('Bearer T2'); // 通配回落
    expect(authOf('carol.txt')).toBe(''); // 未命中 = 匿名（无 authorization 头）
  });

  test('GITX-14：组④重提同键覆盖即轮换 → 立即释放引用该凭据的直连实例（无需编辑挂载即可生效）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      rawCalls,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      files: { 'a.txt': 'rot body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await addCredential(page, { host: 'github.com', owner: 'alice', token: 'T1' });
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'rot mount', owner: 'alice', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'rot mount');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('rot body', { timeout: 20_000 });
    expect(rawCalls[rawCalls.length - 1]?.auth).toBe('Bearer T1');
    // 目录 + 文件两个 tab
    expect(await page.locator('.vv-tab').count()).toBe(2);

    // 组④重提同键（同 host+owner）覆盖为 T2 → 立即释放引用该凭据的直连实例
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 添加凭据' }).click();
    await page.locator('#vv-mm-cred-host').fill('github.com');
    await page.locator('#vv-mm-cred-owner').fill('alice');
    await page.locator('#vv-mm-cred-token').fill('T2');
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存凭据' }).click();
    await expect(credRow(page, 'github.com:alice')).toHaveCount(1); // 同键覆盖不增行

    await expectStatusContains(page, '已关闭 2 个标签页（挂载已释放）');
    await expect(page.locator('.vv-tab')).toHaveCount(0);

    // 再点「打开」→ 旧实例已摘除 → 新实例持新凭据
    await openMountRow(page, 'rot mount');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('rot body', { timeout: 20_000 });
    expect(rawCalls[rawCalls.length - 1]?.auth).toBe('Bearer T2');
  });

  test('GITX-15：组④删除凭据 → 立即释放引用实例 + 徽标实时查库即消（同会话再打开不带旧 token）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      rawCalls,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      files: { 'a.txt': 'del body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await addCredential(page, { host: 'github.com', owner: 'alice', token: 'T1' });
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'del mount', owner: 'alice', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'del mount');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('del body', { timeout: 20_000 });
    expect(rawCalls[rawCalls.length - 1]?.auth).toBe('Bearer T1');

    // 删除凭据（confirm 接受）→ 释放引用该凭据的存活实例
    // confirm 对话框：监听必须在 click 之前挂上并在其中处理——click 的 actionability
    // 会等对话框被处理，「先 await click 再处理对话框」会互锁至超时
    // （b-git-remote-mounts.spec.ts:589 同款形态）。
    await openMountsPanel(page);
    const dialogText = page
      .waitForEvent('dialog')
      .then((d) => {
        const text = d.message();
        void d.accept();
        return text;
      });
    await credRow(page, 'github.com:alice').getByRole('button', { name: '删除' }).click();
    expect(await dialogText).toContain('删除 Git 凭据「github.com:alice」？');
    expect(await dialogText).toContain('引用它的挂载将降级为匿名');
    await expect(credRow(page, 'github.com:alice')).toHaveCount(0);
    // 释放实例：目录 + 文件两个持有 tab 被关闭（状态栏既有 notice 告知去向）
    await expectStatusContains(page, '已关闭 2 个标签页（挂载已释放）');
    await expect(page.locator('.vv-tab')).toHaveCount(0);
    // 徽标实时查凭据库：条目已删 → 「凭据已存」即时消失（不再需要重新保存挂载）
    await expect(mountRow(page, 'del mount')).toBeVisible();
    await expect(mountRow(page, 'del mount').getByText('凭据已存')).toHaveCount(0);

    // 同会话再「打开」→ 旧实例已摘除 → 新实例查库未命中 = 匿名（无 authorization 头）
    await openMountRow(page, 'del mount');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('del body', { timeout: 20_000 });
    expect(rawCalls[rawCalls.length - 1]?.auth).toBe('');

    // 刷新 → 新实例 → 仍查库未命中 = 匿名（无 authorization 头）——与同会话一致
    await waitSnapshotHasPath(page, 'a.txt');
    await page.reload();
    await expect(page.locator('.vv-viewer-host')).toContainText('del body', { timeout: 20_000 });
    expect(rawCalls[rawCalls.length - 1]?.auth).toBe('');
  });

  test('GITX-16：GitLab 数字 id 项目 → namespace 为空 → 只有通配凭据能命中', async ({ page }) => {
    test.setTimeout(90_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      apiCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'gl numeric body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // 子情形 A：仅通配条目 → 数字 id 项目（namespace=''）命中通配 → PRIVATE-TOKEN 带上
    await addCredential(page, { host: 'https://gitlab.test', owner: '*', token: 'GLT' });
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl numeric',
      host: 'https://gitlab.test',
      project: '42',
      ref: 'main'
    });
    await saveMountForm(page);
    await expect(mountRow(page, 'gl numeric').getByText('凭据已存')).toBeVisible();
    await openMountRow(page, 'gl numeric');
    // 清单面已落袋（树渲染完成 = /projects + /tree 各恰 1 次——精确计数非恒真）
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.length).toBe(2);
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl numeric body', { timeout: 20_000 });
    // 读请求三条独立口径（条数非精确值——见 gitlabReadCalls 注）
    const reads = gitlabReadCalls(apiCalls);
    expect(new Set(reads.map((c) => c.url)).size).toBe(1); // 读只落在目标文件上
    expect(reads.length).toBeGreaterThanOrEqual(2); // head 探测 + 全量补拉两段读
    expect(apiCalls.every((c) => c.auth === 'GLT')).toBe(true); // 全部带 PRIVATE-TOKEN

    // 子情形 B：删掉通配条目 → 释放引用实例 + 徽标实时查库即消（不再需要「重新保存
    // 挂载」）→ 匿名
    await openMountsPanel(page);
    const dialogHandled = page.waitForEvent('dialog').then((d) => void d.accept());
    await credRow(page, 'https://gitlab.test:*').getByRole('button', { name: '删除' }).click();
    await dialogHandled;
    await expect(credRow(page, 'https://gitlab.test:*')).toHaveCount(0);
    // 删除即释放引用该通配条目的直连实例（持有 tab 关闭——状态栏既有 notice 告知）
    await expectStatusContains(page, '已关闭 2 个标签页（挂载已释放）');
    // 存在性锚先行：挂载行必须在场，徽标缺席才只可能由「凭据已存不在场」造成
    // （记录面 credentialKey 仍在场 → 徽标实时查库即消）
    await expect(mountRow(page, 'gl numeric')).toBeVisible();
    await expect(mountRow(page, 'gl numeric').getByText('凭据已存')).toHaveCount(0);

    const mark = apiCalls.length;
    await openMountRow(page, 'gl numeric');
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.slice(mark).length).toBe(2); // projects + tree（精确计数）
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl numeric body', { timeout: 20_000 });
    const tail = apiCalls.slice(mark);
    const tailReads = gitlabReadCalls(tail);
    expect(new Set(tailReads.map((c) => c.url)).size).toBe(1); // 读只落在目标文件上
    expect(tailReads.length).toBeGreaterThanOrEqual(2); // head 探测 + 全量补拉两段读
    expect(tail.every((c) => c.auth === '')).toBe(true); // 查库未命中 = 匿名（无 PRIVATE-TOKEN）
  });

  test('GITX-17：GitLab 自建域主机名归一（无 scheme / 带 scheme / 尾斜杠恒同 storeId，不产生第二行）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      apiCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'gl host body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl host',
      host: 'gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl host',
      host: 'https://gitlab.test/',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);

    // 归一后同 storeId → 只一行（不是两行）
    await expect(mountRow(page, 'gl host')).toHaveCount(1);
    await expect(page.locator('section[aria-label="前端配置挂载"] .vv-mm-item')).toHaveCount(1);

    // 请求基址恒为 https://gitlab.test/api/v4/…（无 scheme 被补 https、尾斜杠被剥）
    await openMountRow(page, 'gl host');
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.length).toBe(2); // projects + tree（精确计数非恒真）
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl host body', { timeout: 20_000 });
    const reads = gitlabReadCalls(apiCalls);
    expect(new Set(reads.map((c) => c.url)).size).toBe(1); // 读只落在目标文件上
    expect(reads.length).toBeGreaterThanOrEqual(2); // head 探测 + 全量补拉两段读
    expect(apiCalls.every((c) => c.url.startsWith('https://gitlab.test/api/v4/'))).toBe(true);
  });

  test('GITX-18：git 挂载的编辑预填形态（git 字段回填、PAT 不回填、访问方式禁用 + 仅支持浏览器直连提示）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockGithub(page, { recursiveDefault: { truncated: false, tree: [] } });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'edit mount',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'docs'
    });
    await saveMountForm(page);
    await mountRow(page, 'edit mount').getByRole('button', { name: '编辑' }).click();

    // git 字段回填
    await expect(page.locator('#vv-mm-label')).toHaveValue('edit mount');
    await expect(page.locator('#vv-mm-owner')).toHaveValue('octo');
    await expect(page.locator('#vv-mm-repo')).toHaveValue('repo');
    await expect(page.locator('#vv-mm-ref')).toHaveValue('main');
    await expect(page.locator('#vv-mm-prefix')).toHaveValue('docs');
    // PAT 不回填（凭据库引用语义——明文不落表单）
    await expect(page.locator('#vv-mm-secret')).toHaveValue('');
    // 访问方式 select 禁用 + 「仅支持浏览器直连」提示
    await expect(page.locator('#vv-mm-mode')).toBeDisabled();
    await expect(page.locator('.vv-mm-form')).toContainText('GitHub/GitLab 挂载仅支持浏览器直连', { timeout: 20_000 });
  });

  test('GITX-19：组④凭据表单必填校验（host/owner/token 逐项标错且不落库）与删除确认文案', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 添加凭据' }).click();
    // 三项全空直接保存 → 逐项必填提示 + 不落库
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存凭据' }).click();
    await expect(page.locator('.vv-mm-form .vv-mm-issue')).toHaveCount(3);
    await expect(page.locator('.vv-mm-form .vv-mm-issue')).toHaveText(['必填', '必填', '必填']);
    await expect(page.locator('section[aria-label="Git 凭据"] .vv-mm-empty')).toContainText('暂无 Git 凭据。', { timeout: 20_000 });

    // 补齐 → 落库一行
    await page.locator('#vv-mm-cred-host').fill('github.com');
    await page.locator('#vv-mm-cred-owner').fill('alice');
    await page.locator('#vv-mm-cred-token').fill('T1');
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存凭据' }).click();
    await expect(credRow(page, 'github.com:alice')).toBeVisible();

    // 删除确认文案 + 取消 → 条目保留
    const cancelText = page
      .waitForEvent('dialog')
      .then((d) => {
        const text = d.message();
        void d.dismiss();
        return text;
      });
    await credRow(page, 'github.com:alice').getByRole('button', { name: '删除' }).click();
    expect(await cancelText).toContain('删除 Git 凭据「github.com:alice」？');
    expect(await cancelText).toContain('引用它的挂载将降级为匿名');
    await expect(credRow(page, 'github.com:alice')).toHaveCount(1);

    // 删除确认 + 接受 → 该行消失
    const acceptHandled = page.waitForEvent('dialog').then((d) => void d.accept());
    await credRow(page, 'github.com:alice').getByRole('button', { name: '删除' }).click();
    await acceptHandled;
    await expect(credRow(page, 'github.com:alice')).toHaveCount(0);
  });

  test('GITX-20：GitHub raw 403（无限速头）→ 同样走 git/blobs 兜底，且与 429/403+remaining:0 的限速分支严格分流', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    // 子情形 A：raw 恒 403 且不带 x-ratelimit-remaining → blobs 兜底
    await mockGithub(page, {
      apiCalls,
      rawStatus: 403,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      blobs: { blob1111: 'YmxvYiBib2R5' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('blob body', { timeout: 20_000 });
    const blobCalls = apiCalls.filter((c) => c.url.includes('/git/blobs/'));
    expect(blobCalls.length).toBe(1);
    expect(blobCalls[0]?.url).toContain('/git/blobs/blob1111');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // 子情形 B：raw 恒 403 且带 x-ratelimit-remaining:0 → 限速文案（不兜底）
    // 另起一条挂载 + 另一个文件名（子情形 A 的源仍在树上，同名行会歧义）
    await mockGithub(page, {
      apiCalls,
      rawStatus: 403,
      rawHeaders: { 'x-ratelimit-remaining': '0' },
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'b.txt', type: 'blob', sha: 'blob2222', size: 9 }]
      },
      blobs: { blob2222: 'YmxvYiBib2R5' }
    });
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'lim github', owner: 'octo', repo: 'repo', ref: 'dev' });
    await saveMountForm(page);
    await openMountRow(page, 'lim github');
    await clickTreeRow(page, 'b.txt');
    await expect(page.locator('.vv-error-card')).toBeVisible();
    await expect(page.locator('.vv-error-detail')).toContainText('GitHub API 限速：额度已用尽', { timeout: 20_000 });
    const blobCalls2 = apiCalls.filter((c) => c.url.includes('/git/blobs/'));
    expect(blobCalls2.length).toBe(1); // 限速分支不再兜底（仍只有子情形 A 那一次）
  });

  test('GITX-21：读清单里不存在的路径 → 404 特征化文案，且零 raw/blobs 请求（「清单为准」语义）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      files: { 'a.txt': 'present body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    // 装置：githubdirect 记录 + workspaces 快照（tab 的 path = 清单里不存在的 ghost.txt）
    const recId = githubStoreId('octo', 'repo', 'main', '');
    await seedMountRecord(page, {
      id: recId,
      kind: 'direct',
      backend: 'github',
      label: 'ghost mount',
      endpoint: 'https://github.com/octo/repo',
      prefix: '',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      createdAt: 1700000000000
    });
    await seedSnapshot(page, {
      activeId: 'w1',
      workspaces: [
        {
          id: 'w1',
          name: '默认',
          createdAt: 1700000000000,
          sources: [{ kind: 'direct', storeId: recId, storeLabel: 'ghost mount' }],
          tabs: [
            {
              id: 't1',
              storeId: recId,
              storeLabel: 'ghost mount',
              path: 'ghost.txt',
              name: 'ghost.txt',
              kind: 'rename-only',
              scrollTop: 0,
              active: true
            }
          ],
          activeTabId: 't1'
        }
      ]
    });

    await page.reload();
    await expect(page.locator('.vv-error-card')).toBeVisible();
    await expect(page.locator('.vv-error-detail')).toContainText(
      'GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）'
    );
    // 清单 miss 分支零网络请求（核心不变量——本场景的主判据）
    expect(rawCalls.length).toBe(0);
    expect(apiCalls.filter((c) => c.url.includes('/git/blobs/')).length).toBe(0);
    // 清单层：prefix 空 → 清单只走 recursive（无非递归下钻请求）
    const treeCalls = apiCalls.filter((c) => c.url.includes('/git/trees/'));
    const commitCalls = apiCalls.filter((c) => c.url.includes('/commits/'));
    expect(treeCalls.length).toBeGreaterThanOrEqual(1); // 清单确已拉取
    expect(treeCalls.every((c) => c.url.includes('recursive=1'))).toBe(true);
    expect(commitCalls.length).toBeGreaterThanOrEqual(1); // ref 确已解析
    // 总量上界：一次 ref 解析 + 一次清单 + 各自至多一次并发重复
    // （树源加载与文件读两条并发 async 路径共享 store 实例的 manifestCache，
    //  键 ${ref}\u001f${sha}——谁先落袋不确定，故不写死恰 1 次）
    expect(commitCalls.length + treeCalls.length).toBeLessThanOrEqual(4);
  });

  test('GITX-22：GitHub prefix 多段下钻（\'a/b\'）：逐段取子树 sha，两次非递归 trees + 一次 recursive', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      trees: {
        [GH_COMMIT]: [{ path: 'a', type: 'tree', sha: 'aaaa1111' }],
        aaaa1111: [{ path: 'b', type: 'tree', sha: 'bbbb2222' }]
      },
      recursiveTrees: {
        bbbb2222: { truncated: false, tree: [{ path: 'g.md', type: 'blob', sha: 'cccc3333', size: 8 }] }
      },
      files: { 'a/b/g.md': '# g\n\nGITX22 body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'a/b'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await seeTreeRow(page, 'g.md');
    // 两段 prefix 都不出现在树里（树只有挂载相对形态）
    await expect(page.locator('.vv-tree-row .vv-tree-name')).toHaveText('g.md');
    expect(await page.locator('.vv-tree-row').count()).toBe(1);

    // api 请求序列恰 4 条：commits → 非递归 GH_COMMIT → 非递归 aaaa1111 → recursive bbbb2222
    expect(apiCalls.length).toBe(4);
    expect(apiCalls[0]?.url).toContain('/repos/octo/repo/commits/main');
    expect(apiCalls[1]?.url).toContain(`/repos/octo/repo/git/trees/${GH_COMMIT}`);
    expect(apiCalls[1]?.url).not.toContain('recursive=1');
    expect(apiCalls[2]?.url).toContain('/repos/octo/repo/git/trees/aaaa1111');
    expect(apiCalls[2]?.url).not.toContain('recursive=1');
    expect(apiCalls[3]?.url).toContain('/repos/octo/repo/git/trees/bbbb2222?recursive=1');

    // 读文件：raw URL 回补仓库相对路径 a/b/g.md
    await clickTreeRow(page, 'g.md');
    await expect(page.locator('.vv-viewer-host')).toContainText('GITX22 body', { timeout: 20_000 });
    expect(rawCalls.some((c) => c.url.includes(`/${GH_COMMIT}/a/b/g.md`))).toBe(true);
  });

  test('GITX-23：GitHub commits 响应缺 sha → 形态异常文案（不静默当空 ref）', async ({ page }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    await mockGithub(page, { apiCalls, commitsSha: null });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await page.getByRole('button', { name: '测试连接' }).click();

    await expect(page.locator('.vv-mm-form .vv-mm-probe')).toContainText(
      '连接失败：GitHub commits API 响应缺少 sha（ref=main）'
    );
    // ref 未解析前不进入清单层：无任何 trees 请求
    expect(apiCalls.filter((c) => c.url.includes('/git/trees/')).length).toBe(0);
    // 不落库（表单可继续编辑）
    await expect(page.locator('.vv-mm-form')).toHaveCount(1);
  });

  test('GITX-24：GitLab tree 响应非数组 → 形态异常文案（自建实例返回 HTML 错误页形态）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const treeUrls: string[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeUrls,
      treeBody: { message: 'login' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await expectStatusContains(page, '来源 e2e gitlab 加载失败：GitLab tree API 响应非数组');
    // 冗余防线：形态异常不产出半份清单（响应体是对象、本就产不出条目）；
    // 真正的判别落在状态栏文案 + 「tree 请求恰 1 次」（非数组即抛，不重试不翻页）
    expect(treeUrls.length).toBe(1);
    await seeSourceRow(page, 'e2e gitlab');
    expect(await page.locator('.vv-tree-row').count()).toBe(0);
  });

  test('GITX-25：GitLab 项目响应缺数字 id → 形态异常文案', async ({ page }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, { host: 'https://gitlab.test', apiCalls, projectId: null });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await page.getByRole('button', { name: '测试连接' }).click();

    await expect(page.locator('.vv-mm-form .vv-mm-probe')).toContainText(
      '连接失败：GitLab 项目响应缺少数字 id（project=grp/rp）'
    );
    // 项目 id 未解析前不再往下走：无 commits / tree 请求
    expect(apiCalls.filter((c) => c.url.includes('/commits/')).length).toBe(0);
    expect(apiCalls.filter((c) => c.url.includes('/repository/tree')).length).toBe(0);
  });

  test('GITX-26：GitLab 侧错误族文案（401 → 认证提示、404 → 共用 notFound、429 → 限速）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await installStatusProbe(page);
    await waitAppMounted(page);
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    const probe = page.locator('.vv-mm-form .vv-mm-probe');

    // ① 401 → 认证提示
    await mockGitlab(page, { host: 'https://gitlab.test', projectStatus: 401 });
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(probe).toContainText(
      '连接失败：GitLab 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）'
    );

    // ② 404 → 共用 notFound 单键
    await page.locator('#vv-mm-repo').fill('grp/rp2');
    await mockGitlab(page, { host: 'https://gitlab.test', projectStatus: 404 });
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(probe).toContainText(
      '连接失败：GitLab 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）'
    );

    // ③ 429 → 限速（GitLab 措辞与 GitHub 分键）
    await page.locator('#vv-mm-repo').fill('grp/rp3');
    await mockGitlab(page, { host: 'https://gitlab.test', projectStatus: 429 });
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(probe).toContainText('连接失败：GitLab 请求限速：请稍后重试或配置访问令牌', { timeout: 20_000 });

    // 三条均不含 GitHub 前缀
    await expect(probe).not.toContainText('GitHub 请求失败', { timeout: 20_000 });
  });

  test('GITX-27：GitLab commits 响应缺 commit id → 形态异常文案（形态异常四缝的最后一缝）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, { host: 'https://gitlab.test', apiCalls, commitId: null });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await page.getByRole('button', { name: '测试连接' }).click();

    await expect(page.locator('.vv-mm-form .vv-mm-probe')).toContainText(
      '连接失败：GitLab commits API 响应缺少 id（ref=main）'
    );
    // commit id 未解析前不再往下走：无 tree 请求
    expect(apiCalls.filter((c) => c.url.includes('/repository/tree')).length).toBe(0);
  });

  test('GITX-28/A：GitHub prefix 下钻的「段缺失」→ notFound 分支（一次非递归 trees 请求后即抛）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      trees: { [GH_COMMIT]: [] }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'docs'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await expectStatusContains(
      page,
      '来源 e2e github 加载失败：GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）'
    );
    // 下钻段失败即停：不进 recursive 清单层、无 raw 请求
    const treeCalls = apiCalls.filter((c) => c.url.includes('/git/trees/'));
    expect(treeCalls.length).toBe(1);
    expect(treeCalls[0]?.url).not.toContain('recursive=1');
    expect(rawCalls.length).toBe(0);
  });

  test('GITX-28/B：GitHub prefix 下钻的「段存在但非 tree」→ notFound 分支（同一缝、不同触发点）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      trees: { [GH_COMMIT]: [{ path: 'docs', type: 'blob', sha: 'x' }] }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'docs'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await expectStatusContains(
      page,
      '来源 e2e github 加载失败：GitHub 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）'
    );
    const treeCalls = apiCalls.filter((c) => c.url.includes('/git/trees/'));
    expect(treeCalls.length).toBe(1);
    expect(treeCalls[0]?.url).not.toContain('recursive=1');
    expect(rawCalls.length).toBe(0);
  });

  test('GITX-29：GitHub 多段下钻的「中间树 truncated」→ 目录级截断文案（drill 侧截断防线）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      trees: {
        [GH_COMMIT]: [{ path: 'a', type: 'tree', sha: 'aaaa1111' }],
        aaaa1111: { truncated: true, tree: [] }
      }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'a/b'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await expectStatusContains(
      page,
      '来源 e2e github 加载失败：GitHub 树清单不完整：tree API 目录级 truncated（清单截断，无法继续拉取）'
    );
    // 非递归 trees 恰 2 次（第一段成功、第二段即抛）；无 recursive trees、无 raw
    const treeCalls = apiCalls.filter((c) => c.url.includes('/git/trees/'));
    expect(treeCalls.length).toBe(2);
    expect(treeCalls.every((c) => !c.url.includes('recursive=1'))).toBe(true);
    expect(rawCalls.length).toBe(0);
  });

  test('GITX-30/A：GitLab tree 条目 path 的仓库相对形态 → 归一为挂载相对形态', async ({ page }) => {
    test.setTimeout(60_000);
    const treeUrls: string[] = [];
    const rawCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeUrls,
      rawCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'sub/a.txt' }],
      files: { 'sub/a.txt': 'gl rel body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main',
      prefix: 'sub'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await expect(page.locator('.vv-tree-row .vv-tree-name')).toHaveText('a.txt');
    // tree 请求带 path=sub（树渲染完成即请求已落袋）
    expect(treeUrls.length).toBe(1);
    expect(treeUrls[0]).toContain('path=sub');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl rel body', { timeout: 20_000 });
    expect(rawCalls.some((c) => c.url.includes('/repository/files/sub%2Fa.txt/raw?ref=main'))).toBe(true);
  });

  test('GITX-30/B：GitLab tree 条目 path 的相对 prefix 形态 → 与仓库相对形态产出完全一致', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const treeUrls: string[] = [];
    const rawCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeUrls,
      rawCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'sub/a.txt': 'gl rel body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main',
      prefix: 'sub'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await expect(page.locator('.vv-tree-row .vv-tree-name')).toHaveText('a.txt');
    // tree 请求带 path=sub（树渲染完成即请求已落袋）
    expect(treeUrls.length).toBe(1);
    expect(treeUrls[0]).toContain('path=sub');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl rel body', { timeout: 20_000 });
    // 相对 prefix 形态同样被回补为仓库相对路径（不被二次前缀污染）
    expect(rawCalls.some((c) => c.url.includes('/repository/files/sub%2Fa.txt/raw?ref=main'))).toBe(true);
  });

  test('GITX-31：GitHub 探测面（probe）的 prefix 下钻路径（探测请求序列含一次非递归下钻）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      trees: { [GH_COMMIT]: [{ path: 'docs', type: 'tree', sha: 'cccc3333' }] },
      recursiveTrees: {
        cccc3333: { truncated: false, tree: [{ path: 'guide.md', type: 'blob', sha: 'dddd4444', size: 8 }] }
      }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'docs'
    });
    await page.getByRole('button', { name: '测试连接' }).click();

    await expect(page.locator('.vv-mm-form .vv-mm-probe')).toContainText(
      new RegExp(`连接成功：1 个文件，ref ${GH_SHA8}，延迟 \\d+ ms`)
    );
    // 探测请求序列恰 3 条：commits → 非递归下钻 → recursive（prefix 单段、无 BFS 分层）
    expect(apiCalls.length).toBe(3);
    expect(apiCalls[0]?.url).toContain('/repos/octo/repo/commits/main');
    expect(apiCalls[1]?.url).toContain(`/repos/octo/repo/git/trees/${GH_COMMIT}`);
    expect(apiCalls[1]?.url).not.toContain('recursive=1');
    expect(apiCalls[2]?.url).toContain('/repos/octo/repo/git/trees/cccc3333?recursive=1');
  });

  test('GITX-32：GitLab 读取面 404（files/raw）→ 共用 notFound 文案落错误卡', async ({ page }) => {
    test.setTimeout(60_000);
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      rawStatus: 404,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'never served\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-error-card')).toBeVisible();
    // C2 合并单码：GitLab/GitHub 侧 404 均走 git.not-found，平台词经 {platform}
    // 参数注入——渲染串与拆分前逐字节等价（锚不翻）
    await expect(page.locator('.vv-error-detail')).toContainText(
      'GitLab 请求失败: HTTP 404（仓库、ref 或路径不存在：检查 owner/repo/ref/prefix）'
    );
    // 404 分支不带错误体采样片段（ensureGitOk 的 404 分支不取 snippet）
    await expect(page.locator('.vv-error-detail')).not.toContainText('"message"', { timeout: 20_000 });
  });

  test('GITX-33：GitLab 读取面 401（files/raw）→ 认证提示文案落错误卡', async ({ page }) => {
    test.setTimeout(60_000);
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      rawStatus: 401,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'never served\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-error-card')).toBeVisible();
    await expect(page.locator('.vv-error-detail')).toContainText(
      'GitLab 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）'
    );
    // GitLab 措辞与 GitHub 分键——不出 GitHub 前缀
    await expect(page.locator('.vv-error-detail')).not.toContainText('GitHub', { timeout: 20_000 });
  });

  test('GITX-34/A：GitLab 打开面（清单层）401 → 状态栏认证提示（与探测面分键同串）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeStatus: 401,
      treePages: () => []
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await expectStatusContains(
      page,
      '来源 e2e gitlab 加载失败：GitLab 请求失败: HTTP 401（认证失败：令牌无效或无权访问该资源）'
    );
  });

  test('GITX-34/B：GitLab 打开面（清单层）429 → 状态栏限速文案（GitLab 措辞与 GitHub 分键）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      treeStatus: 429,
      treePages: () => []
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'e2e gitlab',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e gitlab');

    await expectStatusContains(page, '来源 e2e gitlab 加载失败：GitLab 请求限速：请稍后重试或配置访问令牌');
    await expectStatusNotContains(page, 'GitHub API 限速');
  });

  test('GITX-35：显式 PAT 优先于凭据库（gitTokenOf 三态优先级第一档）', async ({ page }) => {
    test.setTimeout(60_000);
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      rawCalls,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      files: { 'a.txt': 'explicit pat body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // 库条目在场（alice=T1）
    await addCredential(page, { host: 'github.com', owner: 'alice', token: 'T1' });
    // 同 owner 的挂载显式填 PAT2 → 记录存 secret 不建库条目 → 读请求用 PAT2
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'pat mount',
      owner: 'alice',
      repo: 'repo',
      ref: 'main',
      token: 'PAT2'
    });
    await saveMountForm(page);
    await expect(mountRow(page, 'pat mount').getByText('凭据已存')).toBeVisible();
    await openMountRow(page, 'pat mount');

    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('explicit pat body', { timeout: 20_000 });
    // 显式 PAT 优先：不是库里的 T1
    expect(rawCalls.length).toBe(1);
    expect(rawCalls[0]?.auth).toBe('Bearer PAT2');
  });

  test('GITX-36：GitLab namespace 派生的精确命中（项目路径剥末段 → namespace）', async ({ page }) => {
    test.setTimeout(60_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      apiCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'gl ns body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // 精确条目：host + namespace（= 项目路径剥末段 'grp/rp' → 'grp'）
    await addCredential(page, { host: 'https://gitlab.test', owner: 'grp', token: 'GLT' });
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl ns',
      host: 'https://gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await expect(mountRow(page, 'gl ns').getByText('凭据已存')).toBeVisible();
    await openMountRow(page, 'gl ns');
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.length).toBe(2); // projects + tree（精确计数非恒真）
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl ns body', { timeout: 20_000 });
    const reads = gitlabReadCalls(apiCalls);
    expect(new Set(reads.map((c) => c.url)).size).toBe(1); // 读只落在目标文件上
    expect(reads.length).toBeGreaterThanOrEqual(2); // head 探测 + 全量补拉两段读
    // 精确 namespace 命中（不是通配回落）——请求带 PRIVATE-TOKEN
    expect(apiCalls.every((c) => c.auth === 'GLT')).toBe(true);
  });

  test('GITX-37/A：GitHub submodule（type=\'commit\'）条目在递归清单中被跳过', async ({ page }) => {
    test.setTimeout(60_000);
    await mockGithub(page, {
      recursiveDefault: {
        truncated: false,
        tree: [
          { path: 'mod', type: 'commit', sha: 'sub1' },
          { path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }
        ]
      },
      files: { 'a.txt': 'submodule skip body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    // submodule 条目不落树（无递归面——反目标）
    await seeTreeRow(page, 'a.txt');
    expect(await page.locator('.vv-tree-row').count()).toBe(1);
    expect(await page.locator('.vv-tree-row', { hasText: 'mod' }).count()).toBe(0);
  });

  test('GITX-37/B：GitHub submodule（type=\'commit\'）条目在 BFS 分层路径中同样被跳过', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockGithub(page, {
      recursiveDefault: { truncated: true, tree: [] },
      treesDefault: {
        truncated: false,
        tree: [
          { path: 'mod', type: 'commit', sha: 'sub1' },
          { path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }
        ]
      },
      files: { 'a.txt': 'submodule skip body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    // BFS 路径同样只收 blob——submodule 既不入清单也不入队
    await seeTreeRow(page, 'a.txt');
    expect(await page.locator('.vv-tree-row').count()).toBe(1);
    expect(await page.locator('.vv-tree-row', { hasText: 'mod' }).count()).toBe(0);
  });

  test('GITX-38：prefix 下钻 + 清单截断 → BFS 分层的 mountPrefix 回补（组合面）', async ({ page }) => {
    test.setTimeout(60_000);
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      rawCalls,
      trees: {
        [GH_COMMIT]: [{ path: 'docs', type: 'tree', sha: 'cccc3333' }],
        cccc3333: [{ path: 'guide.md', type: 'blob', sha: 'dddd4444', size: 8 }]
      },
      // drilled 子树自身的清单被截断 → BFS 从子树 sha 起展开
      recursiveTrees: { cccc3333: { truncated: true, tree: [] } },
      files: { 'docs/guide.md': '# guide\n\nGITX38 body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, {
      label: 'e2e github',
      owner: 'octo',
      repo: 'repo',
      ref: 'main',
      prefix: 'docs'
    });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    // BFS 收集的 blob 路径带 mountPrefix 回补 → 树面仍是挂载相对形态
    await seeTreeRow(page, 'guide.md');
    expect(await page.locator('.vv-tree-row', { hasText: 'docs' }).count()).toBe(0);
    // raw 面是仓库相对形态（回补后的全路径）
    await clickTreeRow(page, 'guide.md');
    await expect(page.locator('.vv-viewer-host')).toContainText('GITX38 body', { timeout: 20_000 });
    expect(rawCalls.some((c) => c.url.includes(`/${GH_COMMIT}/docs/guide.md`))).toBe(true);
  });

  test('GITX-39：raw URL 的逐段 encodeURIComponent（文件名含空格 / #）', async ({ page }) => {
    test.setTimeout(60_000);
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      rawCalls,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a b#c.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      files: { 'a b#c.txt': 'encoded name body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');

    await clickTreeRow(page, 'a b#c.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('encoded name body', { timeout: 20_000 });
    // 逐段编码：空格 → %20、# → %23（'#' 不改 URL 语义——不进 fragment）
    expect(rawCalls.length).toBe(1);
    expect(rawCalls[0]?.url).toContain('/a%20b%23c.txt');
  });

  test('GITX-40：Git 挂载 prefix 变更 → storeId 变更 → 旧记录清理（面板不出现双行）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockGithub(page, { recursiveDefault: { truncated: false, tree: [] } });
    await installStatusProbe(page);
    await waitAppMounted(page);

    const oldId = githubStoreId('octo', 'repo', 'main', '');
    const newId = githubStoreId('octo', 'repo', 'main', 'docs');

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'edit mount', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await expect(mountRow(page, 'edit mount')).toHaveCount(1);

    // 编辑改 prefix → id 变 → 旧记录必须被删（MountsManager.svelte:300-303）
    await mountRow(page, 'edit mount').getByRole('button', { name: '编辑' }).click();
    await page.locator('#vv-mm-prefix').fill('docs');
    await saveMountForm(page);

    // 面板只余一行（不是旧配置行 + 新配置行两行）
    await expect(mountRow(page, 'edit mount')).toHaveCount(1);
    await expect(page.locator('section[aria-label="前端配置挂载"] .vv-mm-item')).toHaveCount(1);

    // 记录面：旧 id 缺席、新 id 在场、且只有一条 direct 记录
    const records = await readMountRecords(page);
    const direct = records.filter((r) => r.kind === 'direct');
    expect(direct.length).toBe(1);
    expect(direct[0]?.id).toBe(newId);
    expect(records.some((r) => r.id === oldId)).toBe(false);
  });

  test('GITX-41：组④凭据表单的「更新既有凭据」标题（同 host+owner 命中既有条目）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await addCredential(page, { host: 'github.com', owner: 'alice', token: 'T1' });

    // ① 命中既有条目（host+owner 逐字相同）→ 标题切「更新既有凭据」
    await page.getByRole('button', { name: '＋ 添加凭据' }).click();
    await page.locator('#vv-mm-cred-host').fill('github.com');
    await page.locator('#vv-mm-cred-owner').fill('alice');
    await expect(page.locator('.vv-mm-form h3')).toHaveText('更新既有凭据（同 host+owner 覆盖）');

    // ② owner 改成未命中的值 → 标题回落「＋ 添加凭据」
    await page.locator('#vv-mm-cred-owner').fill('bob');
    await expect(page.locator('.vv-mm-form h3')).toHaveText('＋ 添加凭据');

    // ③ host 改成同主机的另一写法（尾斜杠——归一后同键）→ 标题仍为「更新既有凭据」
    //   （L5 匹配面归一：credOverwrite 与落库键同一 normalizeGitHost 口径）
    await page.locator('#vv-mm-cred-owner').fill('alice');
    await page.locator('#vv-mm-cred-host').fill('github.com/');
    await expect(page.locator('.vv-mm-form h3')).toHaveText('更新既有凭据（同 host+owner 覆盖）');

    // ④ host 改成真正异主机 → 回落「＋ 添加凭据」
    await page.locator('#vv-mm-cred-host').fill('gitlab.example.com');
    await expect(page.locator('.vv-mm-form h3')).toHaveText('＋ 添加凭据');
  });

  test('GITX-42：GitHub 凭据库主机归一匹配（\'https://github.com\' 条目与挂载侧 \'github.com\' 同键命中——L5 翻转逐字匹配）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      rawCalls,
      recursiveDefault: {
        truncated: false,
        tree: [{ path: 'a.txt', type: 'blob', sha: 'blob1111', size: 9 }]
      },
      files: { 'a.txt': 'normalized host body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // 凭据条目 host 写成 'https://github.com'——落库键经 normalizeGitHost 归一为
    // 'https://github.com:alice'，与挂载侧 resolveGitCredential('github.com') 归一后同键
    //（L5 匹配面归一——翻转原「逐字比对不归一恒匿名」口径，2026-11-29 用户拍板）
    await addCredential(page, { host: 'https://github.com', owner: 'alice', token: 'T1' });
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'normalized mount', owner: 'alice', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    // 归一命中 → 记录面 credentialKey 在场 → 行徽标在场
    await expect(mountRow(page, 'normalized mount')).toBeVisible();
    await expect(mountRow(page, 'normalized mount').getByText('凭据已存')).toBeVisible();

    await openMountRow(page, 'normalized mount');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('normalized host body', { timeout: 20_000 });
    // 命中 → 读请求带 Bearer T1
    expect(rawCalls.length).toBe(1);
    expect(rawCalls[0]?.auth).toBe('Bearer T1');
  });

  test('GITX-43：GitLab 双表单落库（\'gitlab.test\' 与 \'https://gitlab.test/\'）→ 归一同键同一凭据，两形态挂载均命中', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      apiCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'gl dual-form body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // ① 条目以无 scheme 形态落库 → 行 host 列显示原文 'gitlab.test:grp'（展示面原文，
    //    落库键 id 已归一 'gitcred:https://gitlab.test:grp'）
    await page.getByRole('button', { name: '＋ 添加凭据' }).click();
    await page.locator('#vv-mm-cred-host').fill('gitlab.test');
    await page.locator('#vv-mm-cred-owner').fill('grp');
    await page.locator('#vv-mm-cred-token').fill('T1');
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存凭据' }).click();
    await expect(credRow(page, 'gitlab.test:grp')).toBeVisible();

    // ② 同 host 以带 scheme + 尾斜杠形态重提 → 归一后同键 →「更新既有凭据」标题 + 不增行
    await page.getByRole('button', { name: '＋ 添加凭据' }).click();
    await page.locator('#vv-mm-cred-host').fill('https://gitlab.test/');
    await page.locator('#vv-mm-cred-owner').fill('grp');
    await expect(page.locator('.vv-mm-form h3')).toHaveText('更新既有凭据（同 host+owner 覆盖）');
    await page.locator('#vv-mm-cred-token').fill('T2');
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存凭据' }).click();
    await expect(page.locator('section[aria-label="Git 凭据"] .vv-mm-item')).toHaveCount(1);

    // ③ 挂载表单以另一形态（无 scheme）建挂载（token 留空走凭据库）→ 归一命中同一条目
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl dual-form',
      host: 'gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    await expect(mountRow(page, 'gl dual-form').getByText('凭据已存')).toBeVisible();

    // ④ 打开读文件 → 命中的是重提后的 T2（同一条目——双表单落库收敛为一凭据）
    await openMountRow(page, 'gl dual-form');
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.length).toBe(2); // projects + tree（精确计数非恒真）
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl dual-form body', { timeout: 20_000 });
    const reads = gitlabReadCalls(apiCalls);
    expect(new Set(reads.map((c) => c.url)).size).toBe(1); // 读只落在目标文件上
    expect(reads.length).toBeGreaterThanOrEqual(2); // head 探测 + 全量补拉两段读
    expect(apiCalls.every((c) => c.auth === 'T2')).toBe(true); // 全部带重提后的 PRIVATE-TOKEN
  });

  test('GITX-44：老形态（原文键）凭据条目失配即作废——新挂载匿名、条目不迁移（L5 无迁移无兼容读）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      apiCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'gl legacy body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);
    // L5 前的老形态条目：id/键为表单原文 'gitlab.test'（无 scheme——旧「原文 trim 落库」
    // 口径的产物），IndexedDB 直写、不经任何迁移（seed 须在导航完成后——IDB 上下文限制）
    await seedMountRecord(page, {
      id: 'gitcred:gitlab.test:grp',
      kind: 'gitcred',
      host: 'gitlab.test',
      owner: 'grp',
      token: 'T1',
      createdAt: 1
    });

    await openMountsPanel(page); // listMounts 漏斗 → recordCache 镜像载入老条目
    // 新挂载（host 表单原文同为 'gitlab.test'）→ 匹配面按 normalizeGitHost 归一查
    // 'gitcred:https://gitlab.test:grp' → 老形态键不在场 → 失配即作废 = 匿名双缺省
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl legacy',
      host: 'gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    // 存在性锚先行：挂载行必须在场，徽标缺席才只可能由「凭据已存不在场」造成
    await expect(mountRow(page, 'gl legacy')).toBeVisible();
    await expect(mountRow(page, 'gl legacy').getByText('凭据已存')).toHaveCount(0);

    await openMountRow(page, 'gl legacy');
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.length).toBe(2); // projects + tree（精确计数非恒真）
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl legacy body', { timeout: 20_000 });
    expect(apiCalls.every((c) => c.auth === '')).toBe(true); // 失配作废 = 匿名（无 PRIVATE-TOKEN）

    // 无迁移：老条目仍按原 id 原形态在库（不作键改写，也不生成归一键副本）
    const recs = await readMountRecords(page);
    const legacy = recs.find((r) => r.kind === 'gitcred');
    expect(legacy).toMatchObject({ id: 'gitcred:gitlab.test:grp', host: 'gitlab.test', token: 'T1' });
    expect(recs.filter((r) => r.kind === 'gitcred')).toHaveLength(1);
  });

  test('GITX-45：GitLab 凭据三面一致（落库键归一 / 展示面原文 / 直连记录 credentialKey 归一——直读 IndexedDB）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      apiCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'gl three-face body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // ① 组④表单新建凭据（host 原文 'gitlab.test'——无 scheme、owner 'grp'、token T1）：
    //    落库键经 normalizeGitHost 归一（MountsManager.svelte:594-601），而 rec.host
    //    保留表单原文（仅展示面用）——本条把这两面与直连记录面一并直读钉死
    await page.getByRole('button', { name: '＋ 添加凭据' }).click();
    await page.locator('#vv-mm-cred-host').fill('gitlab.test');
    await page.locator('#vv-mm-cred-owner').fill('grp');
    await page.locator('#vv-mm-cred-token').fill('T1');
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存凭据' }).click();

    // ② 展示面：组④该行在场（防空基线——否则「直读不到」与「不存在」同形），
    //    且显示**原文** host（'gitlab.test'）。判别点：展示面若被改成归一形态
    //    （'https://gitlab.test:grp'）则本负断言翻红——credRow 用 hasText 子串
    //    匹配（'https://gitlab.test:grp' 亦含 'gitlab.test:grp' 子串 → 行仍能定位，
    //    故负断言才是真正的判别面，不能只靠行可见）
    const credItem = credRow(page, 'gitlab.test:grp');
    await expect(credItem).toBeVisible();
    await expect(credItem).toContainText('gitlab.test:grp');
    await expect(credItem).not.toContainText('https://gitlab.test');

    // ③ 落库键：直读 IndexedDB `mounts` store → gitcred 条目 id **逐字**等于归一形态
    //    （'gitlab.test' → normalizeGitHost → 'https://gitlab.test'；id = gitcred:<host>:<owner>）
    await expect
      .poll(
        async () => {
          const recs = await readMountRecords(page);
          return recs
            .filter((r) => r.kind === 'gitcred')
            .map((r) => r.id)
            .join('|');
        },
        { timeout: 20_000 }
      )
      .toBe('gitcred:https://gitlab.test:grp');

    // ④ 建直连挂载（host 原文 'gitlab.test'、项目 'grp/rp' → namespace 'grp'、token 留空
    //    → 走凭据库匹配面）：匹配面 resolveGitCredential 双侧归一后同键命中
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl three-face',
      host: 'gitlab.test',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    // 挂载行在场（存在性锚先行——徽标缺席才只可能由「凭据未命中」造成）
    await expect(mountRow(page, 'gl three-face')).toBeVisible();
    // 徽标在场 = credentialKey 真解析到凭据条目（recordHasCredential 实时查库命中）
    await expect(mountRow(page, 'gl three-face').getByText('凭据已存')).toBeVisible();

    // ⑤ 直连记录面：直读 IndexedDB → 该挂载记录的 credentialKey **逐字**等于归一形态串
    //    （直连记录 id/storeId 与 host 原文无关——凭据引用面才是归一形态的载体）
    await expect
      .poll(
        async () => {
          const recs = await readMountRecords(page);
          const direct = recs.find((r) => r.kind === 'direct' && r.label === 'gl three-face');
          return direct?.credentialKey ?? '';
        },
        { timeout: 20_000 }
      )
      .toBe('https://gitlab.test:grp');

    // ⑥ 引用链闭合：打开挂载读文件 → 读请求带该条目的 PRIVATE-TOKEN: T1
    //    （credentialKey 真解析到条目而非仅字符串落库）；请求数 > 0 防「零命中恒真」
    await openMountRow(page, 'gl three-face');
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.length).toBeGreaterThanOrEqual(2); // projects + tree（防零请求恒真）
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl three-face body', { timeout: 20_000 });
    expect(apiCalls.every((c) => c.auth === 'T1')).toBe(true); // 全部请求只带该条目的 token
  });

  test('GITX-46：通配凭据跨拼写命中（条目 host=gitlab.test + owner=\'*\' ↔ 挂载 host=https://gitlab.test/）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const apiCalls: MockCall[] = [];
    await mockGitlab(page, {
      host: 'https://gitlab.test',
      apiCalls,
      treePages: () => [{ id: 'fid1', name: 'a.txt', type: 'blob', path: 'a.txt' }],
      files: { 'a.txt': 'gl wildcard cross body\n' }
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    // ① 通配条目以「无 scheme」拼写落库（owner='*'）——落库键经 normalizeGitHost 归一
    //    为 'gitcred:https://gitlab.test:*'（展示面仍是原文 'gitlab.test:*'）
    await addCredential(page, { host: 'gitlab.test', owner: '*', token: 'GLT' });
    // ② 干扰条目两个：同主机**另一 owner** 的精确条目 + **另一主机**的通配条目——
    //    通配分支命中的是本 host 的 '*' 条目，两者都不该被取（负断言的对象）
    await addCredential(page, { host: 'gitlab.test', owner: 'other', token: 'OTHERT' });
    await addCredential(page, { host: 'other.test', owner: '*', token: 'FOREIGN' });

    // ③ 防空基线：组④恰 3 行（正向在场锚——负断言不得空断言）
    await expect(page.locator('section[aria-label="Git 凭据"] .vv-mm-item')).toHaveCount(3);
    await expect(credRow(page, 'gitlab.test:*')).toBeVisible();
    // 通配徽标在场（证明它是 owner='*' 的通配条目而非精确条目）
    await expect(
      credRow(page, 'gitlab.test:*').locator('.vv-mm-badge[data-kind="wildcard"]')
    ).toBeVisible();
    // 目标 owner（挂载项目路径剥末段派生出的 namespace='grp'）的**精确**条目缺席
    // ——缺席才使「命中」只可能来自通配分支（精确分支先查且无此条目）
    await expect(credRow(page, 'gitlab.test:grp')).toHaveCount(0);

    // ④ 挂载以「带 scheme + 尾斜杠」拼写建（token 留空 → 走凭据库匹配面）
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGitlabForm(page, {
      label: 'gl wildcard cross',
      host: 'https://gitlab.test/',
      project: 'grp/rp',
      ref: 'main'
    });
    await saveMountForm(page);
    // 挂载行在场（存在性锚先行——徽标缺席才只可能由「未命中」造成）
    await expect(mountRow(page, 'gl wildcard cross')).toBeVisible();
    // 命中成立：徽标在场（credentialKey 命中归一后的通配条目 → 实时查库命中）
    await expect(mountRow(page, 'gl wildcard cross').getByText('凭据已存')).toBeVisible();

    // ⑤ 判别点：读请求头带上**该通配条目**的 token（GitLab 侧走 PRIVATE-TOKEN 头）
    await openMountRow(page, 'gl wildcard cross');
    await seeTreeRow(page, 'a.txt');
    expect(apiCalls.length).toBe(2); // projects + tree（精确计数非恒真）
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-code-pre')).toContainText('gl wildcard cross body', {
      timeout: 20_000
    });
    const reads = gitlabReadCalls(apiCalls);
    expect(new Set(reads.map((c) => c.url)).size).toBe(1); // 读只落在目标文件上
    expect(reads.length).toBeGreaterThanOrEqual(2); // head 探测 + 全量补拉两段读
    expect(reads.every((c) => c.auth === 'GLT')).toBe(true); // 读请求带通配条目的 PRIVATE-TOKEN
    // 负断言（判别点）：通配不得误取别的条目——两个干扰条目的 token 均不上请求头
    expect(apiCalls.some((c) => c.auth === 'OTHERT')).toBe(false);
    expect(apiCalls.some((c) => c.auth === 'FOREIGN')).toBe(false);
    expect(apiCalls.every((c) => c.auth === 'GLT')).toBe(true); // 全部请求只带通配条目的 token
  });

  test('GITX-47：GitHub 直连网络不可达 → git.github-cors-failure 特征化文案（整段逐字节 + 裸码负断言）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    // 网络层不可达形态：route.abort = 浏览器网络栈失败（fetch 抛 TypeError）——
    // b-git-remote-mounts GIT-04b 同款（GitHub 域名固定无法指 fake host，只能拦
    // 真实域名形态，route 先于网络零出网）。请求落在 api.github.com 上——直连链的
    // 第一跳是 ref 解析的 commits 请求（directGit.ts githubResolveRef → rawFetch）。
    const aborted: string[] = [];
    await mockGithub(page, {}); // 先装本文件既有 GitHub mock 装置（形态齐备）
    // Playwright 的路由匹配是「后注册者先命中」（RouteHandler 以 unshift 入队，
    // 命中即 return）——故 abort 路由须**后**注册才能覆盖 mock 的 fulfill 处置
    // （GITX-07 逐次换 mock 同款依赖）。若误序（abort 在先），mock 会正常应答，
    // 探测面将回显「连接成功：…」——逐字节断言立即翻红（无静默假绿）。
    await page.route('**api.github.com/**', (route) => {
      aborted.push(route.request().url());
      return void route.abort();
    });
    await installStatusProbe(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });

    // ── 面一：探测面（测试连接回显；GIT-04b 的 GitHub 侧对偶——GitLab 侧此前
    //      只有前缀级断言，GitHub 侧零断言，本条补齐）──
    const probe = page.locator('.vv-mm-form .vv-mm-probe');
    await page.getByRole('button', { name: '测试连接' }).click();
    // 正向基线（防空断言）：错误面在场且非空
    await expect(probe).toBeVisible();
    expect(((await probe.textContent()) ?? '').trim().length).toBeGreaterThan(0);
    // 逐字节：GitHub 侧特征化文案**整段**（目录值取自
    // apps/web/src/lib/i18n/catalogs/zh-CN/errors.ts 的 errors.git.github-cors-failure
    // =「GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）」；前缀
    // 「连接失败：」来自 mounts.probe.fail = 「连接失败：{error}」）
    await expect(probe).toHaveText(
      '连接失败：GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）'
    );
    // 负断言（判别点）：GitLab 侧同码文案片段不得出现（两版文案不同——目录值
    // errors.git.gitlab-cors-failure =「GitLab 直连失败：实例 CORS 未配置或网络不可达
    // （自建实例需管理员放行本站来源与 GET 方法）」；两版共享片段仅「网络不可达」，
    // 故判别锚取平台词「GitLab」与 CORS 引导段「实例 CORS 未配置」——本条钉的是
    // GitHub 侧专属面）
    await expect(probe).not.toContainText('GitLab');
    await expect(probe).not.toContainText('实例 CORS 未配置');
    // 负断言：裸码不得上屏（码形态与目录键形态均不得出现——message 兜底 = code
    // 是本仓核心契约，码一旦上屏即回落暴露）
    await expect(probe).not.toContainText('git.github-cors-failure');
    await expect(probe).not.toContainText('errors.git.github-cors-failure');

    // ── 面二：树源级常驻错误面（打开挂载 → 源级 listChildren 失败 → 留痕 + 徽标
    //      + 行内详情块；详情块是常驻承载，不与状态栏 4s 窗口赛跑）──
    await saveMountForm(page); // direct 挂载纯本地保存（不经网络）
    await openMountRow(page, 'e2e github');
    await seeSourceRow(page, 'e2e github'); // 源行在场（存在性锚先行）
    // 状态栏（一次性提示通道，4s 自动消失——用页内录制器读历史，不与窗口赛跑）：
    // 与常驻详情块同文案，两面互补
    await expectStatusContains(
      page,
      '来源 e2e github 加载失败：GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）'
    );
    const drawer = await openDrawerIfNarrow(page);
    const srcRow = page.locator('.vv-tree-src', { hasText: 'e2e github' });
    await expect(srcRow.locator('.vv-tree-src-badge')).toBeVisible(); // 源级留痕在场
    await srcRow.locator('.vv-tree-src-badge').click();
    const detail = srcRow.locator('.vv-error-detail');
    await expect(detail).toBeVisible();
    expect(((await detail.textContent()) ?? '').trim().length).toBeGreaterThan(0);
    // 逐字节：详情块文案 = 目录键 tree.src.loadFailed（「来源 {label} 加载失败：{message}」）
    // + errors.git.github-cors-failure 的 zh 译文
    await expect(detail).toHaveText(
      '来源 e2e github 加载失败：GitHub 直连失败：网络不可达（api.github.com 恒支持 CORS）'
    );
    await expect(detail).not.toContainText('GitLab');
    await expect(detail).not.toContainText('实例 CORS 未配置');
    await expect(detail).not.toContainText('git.github-cors-failure');
    await expect(detail).not.toContainText('errors.git.github-cors-failure');
    await closeDrawerIfOpened(page, drawer);

    // 网络层形态锚：确有 api.github.com 请求被拦下，且第一跳是 ref 解析的
    // commits 请求（不可达发生在 rawFetch 的 TypeError → CORS 码转换面）
    expect(aborted.length).toBeGreaterThan(0);
    expect(aborted.some((u) => u.includes('/commits/'))).toBe(true);
  });

  // ─────────────────────────────── GITX-48（S-E4 补锚，2026-12-22 残余收口批）──
  // 直连挂载来源的 Git 面板三态：GIT-14 只锚远端 server 来源，直连 S3/DAV/Git 挂载
  // 来源的 Git 段显隐此前零锚。三态判据均为右栏三元切换器（AppShell：Git 钮 =
  // gitInfo 非 null，探测可用才出现；无目录数据文件无 Git 时切换器整体不渲染）：
  // ① 有仓库——S3 直连桶带 `.git/HEAD` 对象（纯前端 git 链对任意 store 皆可达）：
  //    probe 两读（`.git` 404 形态判别 → `.git/HEAD` 200 命中）→ Git 钮出现；
  // ② 无仓库——DAV 直连无 `.git`：两读皆 404 → 切换器整体不出现（同 GIT-04 无
  //    .git 来源口径）；
  // ③ 不可用——GitHub 直连：清单永不含 `.git`（tree API 不暴露），read 对清单外
  //    路径清单 miss 即抛（零网络请求，GITX-21 同语义）→ 探测收敛 null → 切换器
  //    不出现，且 raw 通道零 `.git` 探测读（短路面证据）。

  /** S3 直连 mock（GITX-48 专用自备副本——b-mounts-direct-stores mockS3 的最小形态；
   * 按端口匹配收 virtual-host/path-style 两种基址；未命中兜底 404 防静默假绿）。 */
  async function mockS3ForGit(
    page: Page,
    port: string,
    files: Record<string, string>,
    getUrls: string[]
  ): Promise<void> {
    const cors: Record<string, string> = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type,x-amz-content-sha256,x-amz-date',
      'access-control-allow-methods': 'GET,OPTIONS'
    };
    await page.route(
      (url) => url.port === port,
      (route) => {
        const req = route.request();
        if (req.method() === 'OPTIONS') return void route.fulfill({ status: 200, headers: cors, body: '' });
        const u = new URL(req.url());
        if (req.method() === 'GET' && u.search.includes('list-type=2')) {
          // delimiter=/ 语义（MMX mock 纪律：嵌套 key 进 CommonPrefixes——越层
          // key 直排 Contents 会被直连 store 越层防御改写，树形失真）
          const prefix = u.searchParams.get('prefix') ?? '';
          const contents: string[] = [];
          const prefixes: string[] = [];
          for (const key of Object.keys(files).sort()) {
            if (!key.startsWith(prefix)) continue;
            const rest = key.slice(prefix.length);
            const slash = rest.indexOf('/');
            if (slash === -1) {
              contents.push(`<Contents><Key>${key}</Key><Size>${files[key]!.length}</Size></Contents>`);
            } else {
              prefixes.push(`<CommonPrefixes><Prefix>${prefix}${rest.slice(0, slash + 1)}</Prefix></CommonPrefixes>`);
            }
          }
          return void route.fulfill({
            status: 200,
            headers: { ...cors, 'content-type': 'application/xml' },
            body:
              `<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>` +
              `${contents.join('')}${prefixes.join('')}</ListBucketResult>`
          });
        }
        getUrls.push(req.url());
        const path = u.pathname;
        for (const [key, body] of Object.entries(files)) {
          if (path.endsWith(`/${key}`)) {
            return void route.fulfill({ status: 200, headers: cors, body });
          }
        }
        return void route.fulfill({ status: 404, headers: cors, body: 'not found' });
      }
    );
  }

  /** DAV 直连 mock（GITX-48 专用自备副本：PROPFIND 207 + 对象 GET，未命中 404）。 */
  async function mockDavForGit(
    page: Page,
    origin: string,
    files: Record<string, string>,
    getUrls: string[]
  ): Promise<void> {
    const cors: Record<string, string> = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type,depth',
      'access-control-allow-methods': 'GET,PROPFIND,OPTIONS'
    };
    const MULTISTATUS = `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">
      <D:response><D:href>/dav/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
      <D:response><D:href>/dav/one.txt</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>12</D:getcontentlength></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
    </D:multistatus>`;
    await page.route(`**${origin}/**`, (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return void route.fulfill({ status: 200, headers: cors, body: '' });
      if (req.method() === 'PROPFIND') {
        return void route.fulfill({ status: 207, headers: { ...cors, 'content-type': 'application/xml' }, body: MULTISTATUS });
      }
      getUrls.push(req.url());
      const path = new URL(req.url()).pathname;
      for (const [key, body] of Object.entries(files)) {
        if (path.endsWith(`/${key}`)) {
          return void route.fulfill({ status: 200, headers: cors, body });
        }
      }
      return void route.fulfill({ status: 404, headers: cors, body: 'not found' });
    });
  }

  /** 直连 S3/WebDAV 表单 fill（#vv-mm-* 字段；b-mounts-manager fillS3Form 形态）。 */
  async function fillDirectStoreForm(
    page: Page,
    f: { backend: 's3' | 'webdav'; label: string; endpoint: string; bucket?: string; username?: string; secret?: string }
  ): Promise<void> {
    await page.locator('#vv-mm-backend').selectOption(f.backend);
    await page.locator('#vv-mm-label').fill(f.label);
    await page.locator('#vv-mm-endpoint').fill(f.endpoint);
    if (f.bucket !== undefined) await page.locator('#vv-mm-bucket').fill(f.bucket);
    if (f.username !== undefined) await page.locator('#vv-mm-username').fill(f.username);
    if (f.secret !== undefined) await page.locator('#vv-mm-secret').fill(f.secret);
  }

  test('GITX-48：直连挂载来源的 Git 面板三态——S3 带 .git 可用 / DAV 无 .git 与 GitHub 清单外路径不可用', async ({
    page
  }) => {
    test.setTimeout(120_000);

    // ── ① 有仓库：S3 直连桶带 `.git/HEAD`（worktree 型纯对象仓库的探测可达面）──
    const s3Urls: string[] = [];
    await mockS3ForGit(
      page,
      '9171',
      { '.git/HEAD': 'ref: refs/heads/main\n', 'a.txt': 'gitbucket body\n' },
      s3Urls
    );
    await waitAppMounted(page);
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectStoreForm(page, {
      backend: 's3',
      label: 'git-s3-e2e',
      endpoint: 'http://127.0.0.1:9171',
      bucket: 'gitbkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveMountForm(page);
    await openMountRow(page, 'git-s3-e2e');
    await clickTreeRow(page, 'a.txt');
    await expect(page.locator('.vv-viewer-host')).toContainText('gitbucket body', { timeout: 20_000 });

    // 探测两读证据（`.git` 形态判别 404 → `.git/HEAD` 200 命中）后 Git 钮出现
    await expect
      .poll(() => s3Urls.some((u) => u.endsWith('/.git/HEAD')), { timeout: 10_000 })
      .toBe(true);
    expect(s3Urls.some((u) => u.endsWith('/.git'))).toBe(true);
    await ensureRightDrawer(page, true); // ≤600px 右栏收抽屉：先开再断言（桌面 no-op）
    const sw1 = page.locator('.vv-right-switch');
    await expect(sw1).toBeVisible({ timeout: 10_000 });
    await expect(sw1.getByRole('button', { name: 'Git', exact: true })).toBeVisible();
    await expect(sw1.getByRole('button', { name: '属性', exact: true })).toBeVisible();
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    await ensureRightDrawer(page, false); // 关右抽屉还内容区（mobile 背景 backdrop 会挡菜单触发钮）

    // ── ② 无仓库：DAV 直连无 `.git` → 两读皆 404 → 切换器整体不出现 ──
    const davUrls: string[] = [];
    await mockDavForGit(page, 'http://127.0.0.1:9172', { 'one.txt': 'dav plain\n' }, davUrls);
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectStoreForm(page, {
      backend: 'webdav',
      label: 'plain-dav-e2e',
      endpoint: 'http://127.0.0.1:9172/dav',
      username: 'davuser',
      secret: 'pass'
    });
    await saveMountForm(page);
    await openMountRow(page, 'plain-dav-e2e');
    await clickTreeRow(page, 'one.txt');
    await expect(page.locator('.vv-viewer-host')).toContainText('dav plain', { timeout: 20_000 });

    // 探测两读均已发生（负断言防空探测未跑的假绿）后：切换器整体不出现（同 GIT-04）
    await expect
      .poll(
        () =>
          davUrls.some((u) => u.endsWith('/.git')) && davUrls.some((u) => u.endsWith('/.git/HEAD')),
        { timeout: 10_000 }
      )
      .toBe(true);
    await expect(page.locator('.vv-right-switch')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // ── ③ 不可用：GitHub 直连——清单外路径清单 miss 即抛（零 raw 请求）→ 探测
    //    收敛 null，切换器不出现；raw 通道零 `.git` 探测读为短路面证据 ──
    const apiCalls: MockCall[] = [];
    const rawCalls: MockCall[] = [];
    await mockGithub(page, {
      apiCalls,
      rawCalls,
      recursiveDefault: { truncated: false, tree: [{ path: 'notes.md', type: 'blob', sha: 'n1', size: 16 }] },
      files: { 'notes.md': 'github notes\n' }
    });
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'gh-nogit-e2e', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'gh-nogit-e2e');
    await clickTreeRow(page, 'notes.md');
    await expect(page.locator('.vv-viewer-host')).toContainText('github notes', { timeout: 20_000 });

    await expect(page.locator('.vv-right-switch')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // 短路面证据：raw 通道只有业务内容读，零 `.git` 探测读（清单 miss 即抛——
    // 探测不白发注定失败的请求；isGitProbeRead 是本文件既有判定器）
    expect(rawCalls.length).toBeGreaterThan(0);
    expect(rawCalls.every((c) => !isGitProbeRead(c.url))).toBe(true);
  });
});
