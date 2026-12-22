import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { openMenu } from './tabbar-menu';
import { waitAppMounted } from './helpers';

/**
 * b-mounts-direct-stores S3/DAV 直连挂载链（域 mounts-direct-stores，编号段 MMX-01~19）。
 *
 * 与既有覆盖的分工（不重复）：
 * - b-mounts-manager.spec.ts MM-01~10：直连主链（S3 全链 MM-06 / dav 全链 MM-07）、
 *   测试连接回显、代理注册对账、断连恢复；
 * - b-mounts-deep.spec.ts MM-11~19：S3 分页聚合（MM-15 两页正常链）、大目录性能锚、
 *   dav Range 降级、直连凭据轮换（MM-18）、**proxy/运行时挂载**删除链（MM-19：
 *   seedServerSession + /api/mounts DELETE + root=2 链路，非直连记录面）；
 * - b-git-remote-mounts.spec.ts GIT-01~06：Git 直连族（含 GIT-06 git 记录删除链）。
 *
 * 本域场景清单（逐条对应 test 标题；子情形写成 <编号>/<子情形>）：
 * - MMX-01 失败态 + 手动刷新重试：ListObjectsV2 恒 500 → 状态栏失败文案 + 该源下
 *   无子行 → 切成功态后经 TabBarMenu「刷新当前文件」重试，list 请求计数 +1（重发
 *   而非缓存假象）；
 * - MMX-02 双基址形态：path-style（`{endpoint}/{bucket}`）与 virtual-host
 *   （`{scheme}://{bucket}.{authority}`，无尾斜杠）请求基址分形 + 两条记录 id 不同
 *   → 面板/树各两行不合并；
 * - MMX-03 prefix 语义（S3/DAV 两子情形）：列表前缀参数与读路径前缀回补；
 * - MMX-04 DAV 401 认证提示文案（探测面回显，逐字节）；不落库；
 * - MMX-05 S3 403 httpFailed 文案（zh 模板 label 后无空格）+ 错误体采样 ≤512 字符
 *   （「长体」子情形）；
 * - MMX-06 prefix 变更 → 旧记录清理 / 新记录入册 / id 变更（面板不出现双行）+
 *   新记录生效（旧 prefix 条目不在场）；
 * - MMX-07 S3 列表分页页数上限（MAX_LIST_PAGES=1000）→ 明确报错，不静默半份清单；
 * - MMX-08 S3「IsTruncated=true 但无续传 token」→ 明确报错（与 MMX-07 形态统一，
 *   红线「绝不静默截断」——D-7 起由静默 break 改抛错，半份清单不再呈现）；
 * - MMX-09 DAV 直连**记录**删除链：行消失 / 已开 tab 存活可读 / 刷新落占位
 *   （既有 e2e 的删除链只覆盖 proxy 运行时挂载（MM-19）与 git 直连（GIT-06）；
 *   **占位回落腿与 b-mounts-manager MM-08 尾部同锚**——DAV 特有增量在删除链前半段：
 *   删除记录后 store 实例仍存活、可新读一条未开过的文件）；
 * - MMX-10 prefix 变更（打开态）→ 旧实例释放：旧持有 tab 关闭（状态栏告知去向）+
 *   左栏旧树源消失；
 * - MMX-11 S3 列表越层防御：目录标记对象丢弃 / 越层 CommonPrefix 丢弃 / 嵌套 key
 *   取末段（条目名集合精确判别）；
 * - MMX-12 S3 read 的 Range 两条分支（200 全量切窗 / 206 窗不符重取全量）；
 * - MMX-13 DAV 目录双信号判定（href 尾斜杠但 resourcetype 无 collection → 仍判目录）；
 * - MMX-14 手动刷新 → 整树重建 → 当前工作区全部源重列（现状记录：storeRevisions
 *   分桶只体现在 treeKey 令牌，重建时 FileTree 一次 effect 拉全源）；
 * - MMX-15 畸形响应的两种形态（S3 解析失败抛错进状态栏 / DAV 畸形 XML 静默空列表）；
 * - MMX-16 prefix 前后斜杠归一（表单输入 /sub/ → 列表前缀与读路径均按 sub/）；
 * - MMX-17 virtual-host 寻址 + IP 型 endpoint → 明确寻址配置错误（请求从未发出，
 *   不误报成「CORS 未配置或网络不可达」）。
 * - MMX-18 virtual-host 寻址 + **非 IP 型**非法主机名（4 类 endpoint：越界数字段 /
 *   十六进制段 / 尾点 / 末段数字主机名）→ 二级守卫（URL 解析器判定 new URL(vhost)
 *   抛错）抛寻址配置错误（请求从未发出；不误报 CORS 文案、不误报 IP 型专属文案）。
 * - MMX-19 WebDAV 直连网络不可达 → dav.cors-failure 特征化文案（探测回显面 +
 *   树源留痕面两处逐字节；**不误报 401 认证失败**、**不出裸码**）。
 *
 * 来源 spec/plan：目录挂载 spec §4 阶段三（直连 store）+ §5 阶段四（管理页）+
 * 终审 I-1/I-3（watch 降级 / 凭据轮换释放）；plan Task 1（core 直连工厂）+
 * Task 2（管理页纯逻辑）+ 阶段四 e2e 收口。
 *
 * 链路源码锚：
 * - packages/vviewer-core/src/tree/directS3.ts:65-66（MAX_LIST_PAGES=1000）、
 *   :666-675（ensureOk → httpFailed 文案 + 512 采样）、:722-729（bucketBase：
 *   path-style `${endpoint}/${bucket}` / virtual-host `${scheme}://${bucket}.${authority}`；
 *   virtual-host + IP 型 endpoint 在此**提前抛错**——D-6，请求从未发出）、
 *   :732-741（objectKey / listPrefixOf：挂载前缀回补）、:752（`const url = ${bucketBase()}?${query}`）、
 *   :761-803（listChildren 分页聚合 + 越层防御）、:766-768（pages > MAX_LIST_PAGES →
 *   s3.pagination-limit 码抛错——T2 码上行）、:771/：774/：787（越层防御三分支）、
 *   :790-797（截断但无续传 token → **抛明确错误**：D-7 起不再静默 break）、
 *   :818-823（Range 被无视 → 切窗交付）、
 *   :824-836（206 窗不符 → 重取全量切窗）、:559-562（normalizeMountPrefix）、
 *   :603-621（isIpAuthority：IP 型 endpoint 判定——IPv4/IPv6 形态）、
 *   :602-612（bucketBase 的**两级**守卫：①isIpAuthority 快路径 → s3.virtual-host-ip；
 *   ②URL 解析器判定（isValidVhostUrl：new URL(vhost) 抛 → s3.virtual-host-invalid——
 *   越界数字段 / 十六进制段 / 尾点 / 末段数字主机名四类形态，MMX-18 覆盖））、
 *   （vhost 两形态 / 截断两形态 T2 起码上行——s3.virtual-host-ip /
 *   s3.virtual-host-invalid / s3.truncated /
 *   s3.pagination-limit 码单源 tree/errors.ts，注入缝已废除）；
 * - packages/vviewer-core/src/tree/directDav.ts:149-158（collectionUrl / resourceUrl）、
 *   :161-171（ensureDavOk：401 → dav.auth-failed 码——T2 码上行）、:201（目录双信号：collection 或尾斜杠）、
 *   :70-72（畸形 XML → 静默空数组）、
 *   :182（request → rawFetch 传 davError('dav.cors-failure')——网络层 TypeError 的
 *   特征化码入口；与 :161-171 的状态码分码互斥：不可达面不得误报 401 面）；
 * - packages/vviewer-core/src/tree/directS3.ts:515-537（rawFetch：fetch 的 TypeError
 *   ——网络不可达/CORS 未配置的特征——→ 传域码错误对象；超时另走 s3.direct-timeout）；
 * - apps/web/src/lib/FileTree.svelte:31-57（源级加载失败 → 状态栏一次性提示，失败源
 *   空列表不拖垮其他源）；
 * - apps/web/src/lib/ViewerPane.svelte:1076 → apps/web/src/lib/git/gitProbe.ts:71-105
 *   （渲染完成后对一切来源探 git 仓库——每级先读 '.git' 判形态、非 gitdir: 文件回落
 *   读 '.git/HEAD'（2026-12-22 D1 读序，共两次 404）——对象 GET 断言须排除两者）；
 * - apps/web/src/lib/i18n/catalogs/zh-CN/tree.ts:11（'来源 {label} 加载失败：{message}'）、
 *   zh-CN/errors.ts（T2 起：errors.s3.* / errors.dav.* / errors.git.* / errors.tree.*
 *   码目录——httpFailed/davHttpFailed/davCors/davAuth/s3VirtualHostIp/s3Truncated/
 *   s3PaginationLimit 等文案已自 mounts.err.* 迁入码键）。
 *
 * 装置复用声明：drawer.ts（openDrawerIfNarrow / closeDrawerIfOpened）、tabbar-menu.ts
 * （openMenu）、helpers.ts（waitAppMounted）——跨 spec 装置只此三处；mock 副本（S3
 * ListObjectsV2 XML / DAV PROPFIND multistatus / IndexedDB 直写与直读 / 状态条录制器 /
 * fetch 构造 URL 录制器）一律在本文件内自备（spec 之间不得互相 import）。
 *
 * 断言口径注：
 * - 状态栏提示是 4s 一次性通道（serverConnect.svelte.ts:56 showStatusNotice）→ 统一
 *   经 init script 装的 MutationObserver 录制器读历史（b-sse-size-backfill.spec.ts 同款
 *   装置），不赌瞬时可见；负断言（无失败提示）前必先立正向基线（per-source watch
 *   文案「此源不支持变更推送」），否则录制器空跑会让负断言恒真；
 * - 「请求基址形态」经 fetch 构造 URL 录制器取**应用实际构造的 URL 串**（wire URL 被
 *   浏览器按 URL 标准归一化补 '/'，构造串才反映 bucketBase 拼接口径）；
 * - 树源/条目计数经页内 evaluate 取数（移动端 ≤900px 文件树收抽屉，locator 可见性
 *   口径不适用），且一律经 expect.poll 等网络往返落定（树源要等 listChildren 回包）；
 * - 请求计数一律用服务端请求计数表达（不用 Date.now 跨进程时序断言）；对象 GET 计数
 *   排除 git 可用性探测读（'.git' + '.git/HEAD' 两读，见上面 gitProbe 锚）。
 */

/** 跨源 mock 的 CORS 响应头（页面 origin :4173 → 各 mock 端口均为跨域 fetch；
 * SigV4 带 authorization/x-amz-* 头 → 触发预检，OPTIONS 单独放行）。 */
const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,depth,x-amz-content-sha256,x-amz-date,range',
  'access-control-allow-methods': 'GET,POST,DELETE,PROPFIND,OPTIONS',
  'access-control-expose-headers': 'content-range,content-length,etag'
};

/** 最小 ListObjectsV2 响应（1 文件 + 1 目录；delimiter=/ 语义——Contents 只含顶层
 * key、子目录走 CommonPrefixes 顶层前缀，否则被直连 store 的越层防御丢弃）。 */
const S3_LIST_XML =
  '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
  '<Contents><Key>a.txt</Key><Size>19</Size></Contents>' +
  '<CommonPrefixes><Prefix>sub/</Prefix></CommonPrefixes>' +
  '</ListBucketResult>';

// ---------- 页面内录制器（init script） ----------

/** 状态条历史录制器：MutationObserver 采集 .vv-statusbar 文本变化（4s 一次性提示
 * 通道的可靠读法——b-sse-size-backfill.spec.ts:296 同款装置）。 */
async function installStatusRecorder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __vvStatusTexts: string[] };
    w.__vvStatusTexts = [];
    const collect = (): void => {
      const el = document.querySelector('.vv-statusbar');
      if (el === null) return;
      const text = (el.textContent ?? '').trim();
      if (text === '') return;
      const arr = w.__vvStatusTexts;
      if (arr[arr.length - 1] !== text) arr.push(text);
    };
    new MutationObserver(collect).observe(document, {
      subtree: true,
      childList: true,
      characterData: true
    });
  });
}

/** 状态条历史文本（读录制器） */
function statusTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __vvStatusTexts: string[] }).__vvStatusTexts);
}

/** 等待状态条历史中出现含指定片段的文本（一次性提示的可靠等待面） */
async function expectStatusSeen(page: Page, fragment: string, timeout = 20_000): Promise<void> {
  await expect
    .poll(
      async () => (await statusTexts(page)).some((t) => t.includes(fragment)),
      { timeout, message: `状态条历史未出现片段：${fragment}` }
    )
    .toBe(true);
}

/** fetch 构造 URL 录制器：包裹 window.fetch 记录应用实际构造的 URL 串（wire URL 被
 * 浏览器按 URL 标准归一化补 '/'——构造串才反映 bucketBase 的拼接口径）。 */
async function installFetchRecorder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __vvFetchUrls: string[] };
    w.__vvFetchUrls = [];
    const orig = window.fetch.bind(window) as (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => Promise<Response>;
    window.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
      w.__vvFetchUrls.push(url);
      return orig(input, init);
    }) as typeof window.fetch;
  });
}

/** 读 fetch 构造 URL 历史 */
function fetchUrls(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __vvFetchUrls: string[] }).__vvFetchUrls);
}

// ---------- IndexedDB 读装置（直连记录面 / 会话快照面） ----------

/** 直连挂载记录（mounts store 条目的读回形态——断言面只取关心的字段）。 */
interface MountRecordView {
  id: string;
  kind: string;
  backend: string;
  label: string;
  endpoint: string;
  bucket?: string;
  prefix: string;
  pathStyle?: boolean;
}

/** 会话快照（kv 'workspaces'）读回形态——tab/source 归属断言面。 */
interface WorkspaceSnapshotView {
  activeId: string;
  workspaces: Array<{
    id: string;
    sources: Array<{ kind: string; storeId: string }>;
    tabs: Array<{ id: string; storeId: string; path: string; name: string }>;
  }>;
}

/** 读 IndexedDB mounts store 全部记录（直连挂载记录面断言；库打开逻辑内联于
 * evaluate——页内序列化执行，外层函数引用不可用）。 */
async function readMountRecords(page: Page): Promise<MountRecordView[]> {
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
    return recs as MountRecordView[];
  });
}

/** 读 IndexedDB kv 'workspaces' 会话快照（tab/source 归属与占位恢复链断言；库打开
 * 逻辑内联于 evaluate——页内序列化执行，外层函数引用不可用）。 */
async function readWorkspaceSnapshot(page: Page): Promise<WorkspaceSnapshotView | null> {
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
    const snap = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get('workspaces');
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return snap as WorkspaceSnapshotView | null;
  });
}

// ---------- mock 装置（S3 ListObjectsV2 / DAV PROPFIND） ----------

/** S3 mock 状态（可变——场景内切失败/成功形态与分页形态）。 */
interface S3Mock {
  /** list 响应产出（第 n 次 list 请求，从 1 起）。 */
  list: (n: number, url: string) => { status: number; body: string; headers?: Record<string, string> };
  /** 对象 GET 响应产出（可选——缺省走 files 分发 + 200 全量；Range/206 形态用它分流）。 */
  get?: (
    url: string,
    range: string
  ) => { status: number; body: string; headers?: Record<string, string> };
  /** 对象 GET 分发：请求路径尾段（不含 bucket 段）→ 实体。 */
  files: Record<string, string>;
  /** list 请求 URL 采集（不含 OPTIONS 预检）。 */
  listUrls: string[];
  /** 对象 GET 请求 URL 采集（不含 OPTIONS 预检）。 */
  getUrls: string[];
  /** 对象 GET 的 Range 请求头采集（'' = 未带 Range——全量读）。 */
  rangeLog: string[];
}

/** S3 mock（ListObjectsV2 XML + 对象 GET；按端口匹配——virtual-host 形态的 host 段
 * 带 bucket 前缀，按 URL 谓词匹配端口才收得全两种基址形态）。未命中兜底 404。 */
async function mockS3(page: Page, port: number, mock: S3Mock): Promise<void> {
  await page.route(
    (url) => url.port === String(port),
    (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        return void route.fulfill({ status: 200, headers: CORS_HEADERS, body: '' });
      }
      const url = req.url();
      if (url.includes('list-type=2')) {
        mock.listUrls.push(url);
        const res = mock.list(mock.listUrls.length, url);
        return void route.fulfill({
          status: res.status,
          headers: { ...CORS_HEADERS, 'content-type': 'application/xml', ...(res.headers ?? {}) },
          body: res.body
        });
      }
      mock.getUrls.push(url);
      const range = req.headers()['range'] ?? '';
      mock.rangeLog.push(range);
      if (mock.get !== undefined) {
        const res = mock.get(url, range);
        return void route.fulfill({
          status: res.status,
          headers: { ...CORS_HEADERS, ...(res.headers ?? {}) },
          body: res.body
        });
      }
      const path = new URL(url).pathname;
      for (const [key, body] of Object.entries(mock.files)) {
        if (path.endsWith(`/${key}`)) {
          return void route.fulfill({ status: 200, headers: CORS_HEADERS, body });
        }
      }
      return void route.fulfill({ status: 404, headers: CORS_HEADERS, body: 'not found' });
    }
  );
}

/** DAV mock 状态（可变——场景内切 401/207 形态）。 */
interface DavMock {
  /** PROPFIND 响应产出（第 n 次 PROPFIND 请求，从 1 起）。 */
  propfind: (n: number, url: string) => { status: number; body: string };
  /** 对象 GET 分发：请求路径尾段 → 实体。 */
  files: Record<string, string>;
  /** PROPFIND 请求 URL 采集（不含 OPTIONS 预检）。 */
  propfindUrls: string[];
  /** 对象 GET 请求 URL 采集（不含 OPTIONS 预检）。 */
  getUrls: string[];
}

/** DAV mock（PROPFIND 207 multistatus + 对象 GET；未命中兜底 404）。 */
async function mockDav(page: Page, port: number, mock: DavMock): Promise<void> {
  await page.route(
    (url) => url.port === String(port),
    (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        return void route.fulfill({ status: 200, headers: CORS_HEADERS, body: '' });
      }
      const url = req.url();
      if (req.method() === 'PROPFIND') {
        mock.propfindUrls.push(url);
        const res = mock.propfind(mock.propfindUrls.length, url);
        return void route.fulfill({
          status: res.status,
          headers: { ...CORS_HEADERS, 'content-type': 'application/xml' },
          body: res.body
        });
      }
      mock.getUrls.push(url);
      const path = new URL(url).pathname;
      for (const [key, body] of Object.entries(mock.files)) {
        if (path.endsWith(`/${key}`)) {
          return void route.fulfill({ status: 200, headers: CORS_HEADERS, body });
        }
      }
      return void route.fulfill({ status: 404, headers: CORS_HEADERS, body: 'not found' });
    }
  );
}

/** DAV multistatus 构造（D: 前缀命名空间；条目含集合自身——isSelf 跳过）。 */
function davMultistatus(entries: Array<{ href: string; dir?: boolean; size?: number }>): string {
  const body = entries
    .map(
      (e) =>
        `<D:response><D:href>${e.href}</D:href>` +
        (e.dir
          ? '<D:resourcetype><D:collection/></D:resourcetype>'
          : `<D:resourcetype/><D:getcontentlength>${e.size ?? 3}</D:getcontentlength>`) +
        '</D:response>'
    )
    .join('');
  return `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${body}</D:multistatus>`;
}

// ---------- 页面操作装置 ----------

/** ⋯ 菜单通道打开目录管理页（b-mounts-manager openMountsPanel 同款——本文件独立副本
 * 防跨 spec 耦合）。 */
async function openMountsPanel(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator('button[aria-label="目录管理"]').click();
  await expect(page.locator('.vv-mounts-manager')).toBeVisible();
}

/** 直连挂载表单填充（backend 先选——字段组随 backend 切换；path-style 勾选面仅
 * S3 backend 存在）。 */
async function fillDirectForm(
  page: Page,
  f: {
    backend?: 's3' | 'webdav';
    label: string;
    endpoint: string;
    bucket?: string;
    prefix?: string;
    username?: string;
    secret?: string;
    pathStyle?: boolean;
  }
): Promise<void> {
  await page.locator('#vv-mm-backend').selectOption(f.backend ?? 's3');
  await page.locator('#vv-mm-label').fill(f.label);
  await page.locator('#vv-mm-endpoint').fill(f.endpoint);
  if (f.bucket !== undefined) await page.locator('#vv-mm-bucket').fill(f.bucket);
  if (f.prefix !== undefined) await page.locator('#vv-mm-prefix').fill(f.prefix);
  if (f.username !== undefined) await page.locator('#vv-mm-username').fill(f.username);
  if (f.secret !== undefined) await page.locator('#vv-mm-secret').fill(f.secret);
  if (f.pathStyle !== undefined) {
    const box = page.locator('#vv-mm-pathstyle');
    if (f.pathStyle) await box.check();
    else await box.uncheck();
  }
}

/** 表单保存（提交后表单关闭） */
async function saveForm(page: Page): Promise<void> {
  await page.locator('.vv-mm-form').getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.vv-mm-form')).toHaveCount(0);
}

/** 文件树行定位（.vv-tree-name 精确名——避免目录名/文件名互相命中）。 */
function treeRow(page: Page, name: string) {
  const exact = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return page.locator('.vv-tree-row').filter({ has: page.locator('.vv-tree-name', { hasText: exact }) });
}

/** 文件树行可见断言（≤900px 抽屉断点适配——抽屉开合幂等由 drawer.ts 承担）。 */
async function expectTreeRow(page: Page, name: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await expect(treeRow(page, name)).toBeVisible({ timeout: 20_000 });
  await closeDrawerIfOpened(page, drawer);
}

/** 树源行定位（.vv-tree-src + 标签**精确**匹配——多源在场时按 label 精确选中，
 * 避免 hasText 子串误命中别的源行；源行内含错误徽标与行内错误卡详情块）。 */
function treeSourceRow(page: Page, label: string) {
  const exact = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return page.locator('.vv-tree-src').filter({
    has: page.locator('.vv-tree-src-label', { hasText: exact })
  });
}

/** 该源（.vv-tree-src 标签匹配）下的条目行数（页内取数：DOM 邻接读，不依赖 XPath
 * 引擎；-1 = 源行或其条目组不在场——与「源在、组空」（0）区分）。 */
async function sourceChildRowCount(page: Page, label: string): Promise<number> {
  return page.evaluate((lbl) => {
    const srcs = Array.from(document.querySelectorAll('.vv-tree-src'));
    const src = srcs.find((s) => (s.textContent ?? '').includes(lbl));
    if (src === undefined) return -1;
    const group = src.nextElementSibling;
    if (group === null || !group.classList.contains('vv-tree-group')) return -1;
    return group.querySelectorAll('.vv-tree-row').length;
  }, label);
}

/** 树源行数量（页内取数——移动端文件树收抽屉，locator 可见性口径不适用）。 */
async function treeSourceCount(page: Page, label?: string): Promise<number> {
  return page.evaluate((lbl) => {
    const srcs = Array.from(document.querySelectorAll('.vv-tree-src'));
    if (lbl === undefined) return srcs.length;
    return srcs.filter((s) => (s.textContent ?? '').includes(lbl)).length;
  }, label);
}

/** 该源下的条目名集合（页内取数——树条目名精确判别用；目录优先 + 自然序）。 */
async function treeEntryNames(page: Page, label: string): Promise<string[]> {
  return page.evaluate((lbl) => {
    const srcs = Array.from(document.querySelectorAll('.vv-tree-src'));
    const src = srcs.find((s) => (s.textContent ?? '').includes(lbl));
    if (src === undefined) return [];
    const group = src.nextElementSibling;
    if (group === null || !group.classList.contains('vv-tree-group')) return [];
    return Array.from(group.querySelectorAll('.vv-tree-name')).map((el) => (el.textContent ?? '').trim());
  }, label);
}

/** 单文件 S3 列表 XML（顶层单条目 + 指定 size——size 与实体字节数须一致，否则读窗
 * 按 size 收口会把内容截短）。 */
function s3ListOneFileXml(key: string, size: number): string {
  return (
    '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
    `<Contents><Key>${key}</Key><Size>${size}</Size></Contents>` +
    '</ListBucketResult>'
  );
}

/**
 * git 可用性探测读判定（2026-12-22 D1 读序两读全剥离）：文件渲染完成后对**一切来源**
 * 逐级探 git 仓库（ViewerPane.svelte:1076 → git/gitProbe.ts:71-105）——每级先读
 * '.git' 判形态（'gitdir:' 文件 / 目录 / 不存在三态），非 gitdir: 文件回落读
 * '.git/HEAD'，无 git 仓库时两读皆 404——属探测通道语义，与业务对象读断言无关。
 * pathname 精确段匹配（'/.git' 结尾或 '/.git/' 段），'.gitignore' 等 '.git*' 同名
 * 对象不误伤。
 */
function isGitProbeUrl(u: string): boolean {
  const p = new URL(u).pathname;
  return p.endsWith('/.git') || p.includes('/.git/');
}

/**
 * 对象 GET 的（URL, Range 头）对——排除 git 可用性探测读（isGitProbeUrl，见上）。
 * mock 的 GET 分支同序 push getUrls 与 rangeLog，索引一一对应。
 */
function objectGetPairs(mock: S3Mock): Array<{ url: string; range: string }> {
  return mock.getUrls
    .map((url, i) => ({ url, range: mock.rangeLog[i] ?? '' }))
    .filter((p) => !isGitProbeUrl(p.url));
}

test.describe('b-mounts-direct-stores S3/DAV 直连挂载链', () => {
  test('MMX-01：S3 直连挂载打开失败（ListObjectsV2 500）→ 源下无行 + 状态栏文案 → 手动刷新重试后恢复', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: { 'a.txt': 'const aDirect = 1;\n' },
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await installStatusRecorder(page);
    await mockS3(page, 9111, mock);
    await waitAppMounted(page);

    // 建直连挂载并打开（列表恒 500）
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '失败桶',
      endpoint: 'http://127.0.0.1:9111',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    const row = page.locator('.vv-mm-item', { hasText: '失败桶' });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 失败态：状态栏文案（zh 模板 '{label}请求失败: HTTP {status}{detail}'——label
    // 后无空格；错误体采样入 detail）
    await expectStatusSeen(page, '来源 失败桶 加载失败：S3请求失败: HTTP 500 boom');
    // 源行仍在、该源下无任何子行（失败隔离：空列表而非非空目录假象）
    await expect.poll(() => treeSourceCount(page, '失败桶')).toBe(1);
    await expect.poll(() => sourceChildRowCount(page, '失败桶')).toBe(0);
    expect(mock.listUrls.length).toBeGreaterThan(0);

    // 切成功态 → 菜单「刷新当前文件」重试（TabBarMenu manualRefresh → tabsModel
    // refreshPaths → storeRevisions 自增 → AppShell treeKey 重建 FileTree）
    mock.list = () => ({ status: 200, body: S3_LIST_XML });
    const before = mock.listUrls.length;
    await openMenu(page);
    await page.locator('.vv-tbmenu-pop').getByRole('button', { name: '刷新当前文件', exact: true }).click();
    await expectTreeRow(page, 'a.txt');
    await expectTreeRow(page, 'sub');
    // 重试真的重发（计数 +1——排除缓存回放假象）
    await expect.poll(() => mock.listUrls.length).toBe(before + 1);
  });

  test('MMX-02：S3 path-style=false（虚拟主机）→ 请求基址变为 <bucket>.<host>（无尾斜杠），且与 path-style 记录不同 id（面板两行不合并）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 200, body: S3_LIST_XML }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await installFetchRecorder(page);
    await mockS3(page, 9112, mock);
    await waitAppMounted(page);

    // 同一 endpoint/bucket，path-style 开/关各建一条直连挂载
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '路径式桶',
      endpoint: 'http://s3.mmx.test:9112',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK',
      pathStyle: true
    });
    await saveForm(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '虚拟主机桶',
      endpoint: 'http://s3.mmx.test:9112',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK',
      pathStyle: false
    });
    await saveForm(page);

    // 两条记录 id 不同（pathStyle 入 storeId hash——directS3.ts:506-509）
    const recs = await readMountRecords(page);
    const pathRec = recs.find((r) => r.label === '路径式桶');
    const vhostRec = recs.find((r) => r.label === '虚拟主机桶');
    expect(pathRec).toBeDefined();
    expect(vhostRec).toBeDefined();
    expect(pathRec!.id).not.toBe(vhostRec!.id);
    expect(pathRec!.pathStyle).toBeUndefined(); // 缺省 true 不落字段
    expect(vhostRec!.pathStyle).toBe(false);
    // 面板两行（不合并）
    await expect(page.locator('.vv-mm-item', { hasText: '路径式桶' })).toHaveCount(1);
    await expect(page.locator('.vv-mm-item', { hasText: '虚拟主机桶' })).toHaveCount(1);

    // 打开两条 → 树两行
    await page.locator('.vv-mm-item', { hasText: '路径式桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.locator('.vv-mm-item', { hasText: '虚拟主机桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    // 树源要等两次 listChildren 的网络往返落定才渲染（FileTree 的 roots 在
    // Promise.all 落定后赋值）——轮询等具体状态，不做即时读数
    await expect.poll(() => treeSourceCount(page, '路径式桶')).toBe(1);
    await expect.poll(() => treeSourceCount(page, '虚拟主机桶')).toBe(1);
    await expect.poll(() => treeSourceCount(page)).toBe(2);

    // 请求基址形态（应用构造的 URL 串——path-style：{endpoint}/{bucket}?…；
    // virtual-host：{scheme}://{bucket}.{authority}?…（bucket 后无斜杠））
    const urls = await fetchUrls(page);
    expect(
      urls.some((u) => u.startsWith('http://s3.mmx.test:9112/bkt?') && u.includes('list-type=2')),
      'path-style 请求基址'
    ).toBe(true);
    expect(
      urls.some((u) => u.startsWith('http://bkt.s3.mmx.test:9112?') && u.includes('list-type=2')),
      'virtual-host 请求基址'
    ).toBe(true);
    // 反向：virtual-host 形态不得出现 bucket 路径段（构造串里 bucket 只在 host 段）
    expect(urls.some((u) => u.startsWith('http://bkt.s3.mmx.test:9112/bkt?'))).toBe(false);
  });

  test('MMX-03/S3 直连挂载 prefix（子目录挂载）→ 列表前缀参数与读路径前缀回补', async ({ page }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({
        status: 200,
        body:
          '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
          "<Contents><Key>sub/a.txt</Key><Size>21</Size></Contents>" +
          "<CommonPrefixes><Prefix>sub/d/</Prefix></CommonPrefixes>" +
          '</ListBucketResult>'
      }),
      files: { 'sub/a.txt': 'const aPrefixed = 1;\n' },
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9113, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '子目录桶',
      endpoint: 'http://127.0.0.1:9113',
      bucket: 'bkt',
      prefix: 'sub',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '子目录桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 列表前缀参数 == 'sub/'（mountPrefix 规范化 + 尾分隔符——directS3.ts:630-633）
    await expect.poll(() => mock.listUrls.length).toBeGreaterThan(0);
    const prefixParams = mock.listUrls.map((u) => new URL(u).searchParams.get('prefix'));
    expect(prefixParams.every((p) => p === 'sub/')).toBe(true);
    expect(prefixParams.length).toBeGreaterThan(0);

    // 树渲染：前缀被剥掉后只显挂载内条目（a.txt + 目录 d）
    await expectTreeRow(page, 'a.txt');
    await expectTreeRow(page, 'd');

    // 读文件路径前缀回补（objectKey：mountPrefix + rel）
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'a.txt').click();
    await closeDrawerIfOpened(page, drawer);
    await expect(page.locator('.vv-code-pre')).toContainText('const aPrefixed');
    await expect.poll(() => mock.getUrls.length).toBeGreaterThan(0);
    // 对象读 URL 集合：渲染完成后 ViewerPane 的 git 可用性探测对**一切来源**探 git
    // 仓库——每级 '.git' 形态判别 + '.git/HEAD' 两读（2026-12-22 D1 读序），同前缀下
    // 另有两条探测 GET——经 objectGetPairs 排除后只对对象读断言「前缀回补」。
    const objectReads = objectGetPairs(mock);
    expect(objectReads.length, `实际 GET：${JSON.stringify(mock.getUrls)}`).toBeGreaterThan(0);
    expect(
      objectReads.every((p) => p.url.endsWith('/sub/a.txt')),
      `实际 GET：${JSON.stringify(objectReads)}`
    ).toBe(true);
    // 负锚：不得出现「无前缀」的对象读（/bkt/a.txt——前缀未回补的错法）
    expect(objectReads.some((p) => p.url.endsWith('/bkt/a.txt'))).toBe(false);
  });

  test('MMX-03/DAV：直连挂载 prefix（子目录挂载）→ PROPFIND 目标与读路径前缀回补', async ({ page }) => {
    test.setTimeout(60_000);
    const body = 'const davPrefixed = 1;\n';
    const mock: DavMock = {
      propfind: () => ({
        status: 207,
        body: davMultistatus([
          { href: '/dav/sub/', dir: true },
          { href: '/dav/sub/a.txt', size: body.length },
          { href: '/dav/sub/d/', dir: true }
        ])
      }),
      files: { 'sub/a.txt': body },
      propfindUrls: [],
      getUrls: []
    };
    await mockDav(page, 9114, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      backend: 'webdav',
      label: 'dav 子目录',
      endpoint: 'http://127.0.0.1:9114/dav',
      prefix: 'sub',
      username: 'davuser',
      secret: 'davpass'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: 'dav 子目录' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // PROPFIND 目标 == <endpoint>/sub/（collectionUrl：挂载前缀回补）
    await expect.poll(() => mock.propfindUrls.length).toBeGreaterThan(0);
    expect(mock.propfindUrls.every((u) => new URL(u).pathname === '/dav/sub/')).toBe(true);

    // 树渲染（挂载内条目）
    await expectTreeRow(page, 'a.txt');
    await expectTreeRow(page, 'd');

    // 读文件 URL == <endpoint>/sub/a.txt（resourceUrl：挂载前缀回补）
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'a.txt').click();
    await closeDrawerIfOpened(page, drawer);
    await expect(page.locator('.vv-code-pre')).toContainText('const davPrefixed');
    await expect.poll(() => mock.getUrls.length).toBeGreaterThan(0);
    // 对象读 URL 集合：排除渲染后 git 可用性探测读（'.git' + '.git/HEAD' 两读——
    // ViewerPane.svelte:1076 → git/gitProbe.ts:71-105，对一切来源发）
    const objectReads = mock.getUrls.filter((u) => !isGitProbeUrl(u));
    expect(objectReads.length, `实际 GET：${JSON.stringify(mock.getUrls)}`).toBeGreaterThan(0);
    expect(
      objectReads.every((u) => new URL(u).pathname === '/dav/sub/a.txt'),
      `实际 GET：${JSON.stringify(objectReads)}`
    ).toBe(true);
    // 负锚：不得出现「无前缀」的对象读（/dav/a.txt）
    expect(objectReads.some((u) => new URL(u).pathname === '/dav/a.txt')).toBe(false);
  });

  test('MMX-04：WebDAV 401 → 认证提示文案（探测面回显）', async ({ page }) => {
    test.setTimeout(60_000);
    const mock: DavMock = {
      propfind: () => ({ status: 401, body: '' }),
      files: {},
      propfindUrls: [],
      getUrls: []
    };
    await mockDav(page, 9115, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      backend: 'webdav',
      label: '401 桶',
      endpoint: 'http://127.0.0.1:9115/dav',
      username: 'davuser',
      secret: 'wrongpass'
    });
    await page.getByRole('button', { name: '测试连接' }).click();

    // 探测回显逐字节：'连接失败：' + 'WebDAV 请求失败: HTTP 401' + 认证提示
    await expect(page.locator('.vv-mm-form .vv-mm-probe')).toHaveText(
      '连接失败：WebDAV 请求失败: HTTP 401（认证失败：检查用户名/密码）'
    );
    // 不落库（表单可继续编辑）
    await expect(page.locator('.vv-mm-form')).toBeVisible();
    await expect(page.locator('#vv-mm-secret')).toHaveValue('wrongpass');
    await expect(page.getByText('暂无前端配置挂载。')).toBeVisible();
    expect(mock.propfindUrls.length).toBeGreaterThan(0);
  });

  test('MMX-05：S3 403 → httpFailed 文案（zh 模板 label 后无空格）+ 错误体采样', async ({ page }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 403, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9116, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '403 桶',
      endpoint: 'http://127.0.0.1:9116',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await page.getByRole('button', { name: '测试连接' }).click();

    // 逐字节：'{label}请求失败: HTTP {status}{detail}'——label 后无空格；detail = ' boom'
    await expect(page.locator('.vv-mm-form .vv-mm-probe')).toHaveText(
      '连接失败：S3请求失败: HTTP 403 boom'
    );
  });

  test('MMX-05/长体：S3 403 → 错误体采样 ≤512 字符入消息', async ({ page }) => {
    test.setTimeout(60_000);
    const long = 'x'.repeat(1000);
    const mock: S3Mock = {
      list: () => ({ status: 403, body: long }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9117, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '长体 403 桶',
      endpoint: 'http://127.0.0.1:9117',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await page.getByRole('button', { name: '测试连接' }).click();

    const probe = page.locator('.vv-mm-form .vv-mm-probe');
    await expect(probe).toBeVisible();
    const text = (await probe.textContent()) ?? '';
    const marker = '连接失败：S3请求失败: HTTP 403 ';
    expect(text.startsWith(marker)).toBe(true);
    // 采样上界 512（directS3.ts:63 ERROR_BODY_SNIPPET / :575 slice）
    const detail = text.slice(marker.length);
    expect(detail.length).toBeLessThanOrEqual(512);
    expect(detail.length).toBe(512); // 1000 字符体被截到 512（截断确实发生）
  });

  test('MMX-06：直连挂载 prefix 变更 → 旧记录清理、新记录入册且 id 变更（面板不出现双行）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: (_n, url) => {
        const prefix = new URL(url).searchParams.get('prefix') ?? '';
        // 两个 prefix 各自不同的条目名——「新记录生效」可被条目名判别（不是恒真断言）
        const key = prefix === 'sub/' ? 'sub/new.txt' : 'old.txt';
        return {
          status: 200,
          body:
            '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
            `<Contents><Key>${key}</Key><Size>16</Size></Contents>` +
            '</ListBucketResult>'
        };
      },
      files: { 'old.txt': 'const aOld = 1;\n', 'sub/new.txt': 'const aNew = 1;\n' },
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9118, mock);
    await waitAppMounted(page);

    // 建 prefix='' 的直连挂载并保存
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '前缀变更桶',
      endpoint: 'http://127.0.0.1:9118',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    const before = await readMountRecords(page);
    const oldRec = before.find((r) => r.label === '前缀变更桶');
    expect(oldRec).toBeDefined();
    expect(oldRec!.prefix).toBe('');

    // 编辑：prefix 改 'sub' → 保存（submitForm：id 变 → deleteMount(old.id) + saveDirectMount）
    await page.locator('.vv-mm-item', { hasText: '前缀变更桶' }).getByRole('button', { name: '编辑' }).click();
    await expect(page.locator('.vv-mm-form')).toBeVisible();
    await expect(page.locator('#vv-mm-prefix')).toHaveValue('');
    await page.locator('#vv-mm-prefix').fill('sub');
    await saveForm(page);

    // 面板只余一行（prefix 显示 sub）
    await expect(page.locator('.vv-mm-item', { hasText: '前缀变更桶' })).toHaveCount(1);
    await expect(page.locator('.vv-mm-item', { hasText: '前缀变更桶' })).toContainText('sub');

    // IndexedDB：旧 id 已不存在、新 id 在场、id 变更（prefix 进 hash）
    const after = await readMountRecords(page);
    const newRec = after.find((r) => r.label === '前缀变更桶');
    expect(newRec).toBeDefined();
    expect(newRec!.id).not.toBe(oldRec!.id);
    expect(newRec!.prefix).toBe('sub');
    expect(after.some((r) => r.id === oldRec!.id)).toBe(false);
    expect(after.some((r) => r.id === newRec!.id)).toBe(true);

    // 新记录是活的那个：打开后树按新 prefix（sub/）渲染条目，旧 prefix 条目不在场
    await page.locator('.vv-mm-item', { hasText: '前缀变更桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expectTreeRow(page, 'new.txt');
    await expect(treeRow(page, 'old.txt')).toHaveCount(0);
    // 打开的 tab 归属新 id（快照 tab.storeId）
    await expect
      .poll(async () => {
        const snap = await readWorkspaceSnapshot(page);
        const tabs = snap?.workspaces.flatMap((w) => w.tabs) ?? [];
        return tabs.some((t) => t.storeId === newRec!.id);
      })
      .toBe(true);
  });

  test('MMX-07：S3 列表分页页数上限（病态分页终止分支）→ 明确报错，不静默半份清单、不挂死', async ({
    page
  }) => {
    // 1000 次串行 ListObjectsV2，每次含 SigV4 异步签名——比 GITX-03 的纯 GET 更重，
    // 与 GITX-03 对齐取 180s
    test.setTimeout(180_000);
    const mock: S3Mock = {
      list: (n) => ({
        status: 200,
        body:
          '<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated>' +
          `<NextContinuationToken>tok-${n}</NextContinuationToken>` +
          `<Contents><Key>p${String(n).padStart(4, '0')}.txt</Key><Size>3</Size></Contents>` +
          '</ListBucketResult>',
        // 彻底错开缓存键（URL 各不相同）+ 显式禁缓存
        headers: { 'cache-control': 'no-store' }
      }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await installStatusRecorder(page);
    await mockS3(page, 9119, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '病态分页桶',
      endpoint: 'http://127.0.0.1:9119',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '病态分页桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 明确报错（走目录值——D-7 起页数上限抛域码 s3.pagination-limit，文案取
    // errors.s3.pagination-limit 目录键；此前是 core 内的硬编码英文原文串）
    await expectStatusSeen(page, '来源 病态分页桶 加载失败：S3 列表分页超过上限（1000 页）', 150_000);
    // 该源下无任何子行（整份清单被丢弃，不静默半份）
    await expect.poll(() => treeSourceCount(page, '病态分页桶')).toBe(1);
    await expect.poll(() => sourceChildRowCount(page, '病态分页桶')).toBe(0);
    // list 请求计数恰 1000（第 1001 页在发请求前即抛）
    expect(mock.listUrls.length).toBe(1000);
    // URL 各不相同（续传 token 逐页不同 → 缓存键彻底错开）
    expect(new Set(mock.listUrls).size).toBe(1000);
  });

  test('MMX-08：S3 列表「IsTruncated=true 但无续传 token」→ 明确报错（不静默半份清单，与 MMX-07 形态统一）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({
        status: 200,
        body:
          '<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated>' +
          '<NextContinuationToken></NextContinuationToken>' +
          '<Contents><Key>first.txt</Key><Size>5</Size></Contents>' +
          '<CommonPrefixes><Prefix>firstdir/</Prefix></CommonPrefixes>' +
          '</ListBucketResult>',
        headers: { 'cache-control': 'no-store' }
      }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await installStatusRecorder(page);
    await mockS3(page, 9120, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '无续传桶',
      endpoint: 'http://127.0.0.1:9120',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '无续传桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 明确报错（红线 I「绝不静默截断」：此前是静默 break 只给半份清单，与 MMX-07
    // 的「页数超限抛错」形态不一致——修后两者统一抛明确错误、整份清单丢弃）
    await expectStatusSeen(
      page,
      '来源 无续传桶 加载失败：S3 列表被截断：服务端未下发续传令牌，清单不完整（已中止拉取）'
    );
    // 该源下无任何子行（整份清单被丢弃，不静默半份）
    await expect.poll(() => treeSourceCount(page, '无续传桶')).toBe(1);
    await expect.poll(() => sourceChildRowCount(page, '无续传桶')).toBe(0);
    // 首屏条目不在场（半份清单不再呈现）
    await expect(treeRow(page, 'first.txt')).toHaveCount(0);
    await expect(treeRow(page, 'firstdir')).toHaveCount(0);
    // list 请求计数恰 1（抛错前只发过首页请求——无 token 可续，不翻页）
    expect(mock.listUrls.length).toBe(1);
    // 失败面是状态栏一次性提示（源级加载失败，非文件读失败）——无错误卡片
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MMX-09：DAV 直连记录删除链 → 行消失、已开 tab 存活可读、刷新落占位', async ({ page }) => {
    test.setTimeout(60_000);
    const aBody = 'const davDeleted = 1;\n';
    const bBody = 'const davStillThere = 2;\n';
    const mock: DavMock = {
      propfind: () => ({
        status: 207,
        body: davMultistatus([
          { href: '/dav/', dir: true },
          { href: '/dav/a.txt', size: aBody.length },
          { href: '/dav/b.txt', size: bBody.length }
        ])
      }),
      files: { 'a.txt': aBody, 'b.txt': bBody },
      propfindUrls: [],
      getUrls: []
    };
    await mockDav(page, 9121, mock);
    await waitAppMounted(page);

    // 建 DAV 直连挂载并打开（目录 tab + 文件 tab）
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      backend: 'webdav',
      label: '删除链桶',
      endpoint: 'http://127.0.0.1:9121/dav',
      username: 'davuser',
      secret: 'davpass'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '删除链桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expect(page.locator('.vv-tab', { hasText: '删除链桶' })).toBeVisible();
    await expectTreeRow(page, 'a.txt');
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'a.txt').click();
    await closeDrawerIfOpened(page, drawer);
    await expect(page.locator('.vv-code-pre')).toContainText('const davDeleted');

    // 面板点删除（confirm 接受）→ 行消失
    await openMountsPanel(page);
    const row = page.locator('.vv-mm-item', { hasText: '删除链桶' });
    const dialogText = page
      .waitForEvent('dialog')
      .then((d) => {
        const t = d.message();
        void d.accept();
        return t;
      });
    await row.getByRole('button', { name: '删除' }).click();
    expect(await dialogText).toContain('删除挂载「删除链桶」');
    expect(await dialogText).toContain('相关标签页将无法自动恢复');
    await expect(page.getByText('暂无前端配置挂载。')).toBeVisible();
    await expect(page.locator('.vv-mm-item', { hasText: '删除链桶' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 已开 tab 仍在且内容可读（运行中 tab 不中断——删除只摘记录面）
    await expect(page.locator('.vv-tab', { hasText: '删除链桶' })).toBeVisible();
    await expect(page.locator('.vv-code-pre')).toContainText('const davDeleted');
    // 新读一条未开过的文件：store 实例仍存活（记录删除不影响运行时实例）
    const drawer2 = await openDrawerIfNarrow(page);
    await treeRow(page, 'b.txt').click();
    await closeDrawerIfOpened(page, drawer2);
    await expect(page.locator('.vv-code-pre')).toContainText('const davStillThere');

    // 刷新 → 记录已删 → 来源不重建 → 文件 tab 落占位（需要重新打开）——**同 b-mounts-manager
    // MM-08 尾部的占位回落锚**（占位回落由 AppShell 统一承接，与后端无关；本域的 DAV
    // 特有增量在删除链前半段：删除记录后 store 实例仍存活、可新读一条未开过的文件）
    const recs = await readMountRecords(page);
    expect(recs.some((r) => r.label === '删除链桶')).toBe(false);
    await expect.poll(async () => {
      const snap = await readWorkspaceSnapshot(page);
      const tabs = snap?.workspaces.flatMap((w) => w.tabs) ?? [];
      return tabs.filter((t) => t.path !== '').length;
    }).toBeGreaterThan(0);
    await page.reload();
    await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vv-error-card')).toContainText('需要重新打开');
  });

  test('MMX-10：直连挂载 prefix 变更（打开态）→ 旧实例释放（旧 tab 关闭 + 旧树源消失）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: (_n, url) => {
        const prefix = new URL(url).searchParams.get('prefix') ?? '';
        const key = prefix === 'sub/' ? 'sub/new.txt' : 'old.txt';
        return { status: 200, body: s3ListOneFileXml(key, 16) };
      },
      files: { 'old.txt': 'const aOld = 1;\n', 'sub/new.txt': 'const aNew = 1;\n' },
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await installStatusRecorder(page);
    await mockS3(page, 9122, mock);
    await waitAppMounted(page);

    // 建挂载并打开（目录 tab + 文件 tab → 旧 id 持有 2 个 tab 与一条树源）
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '释放桶',
      endpoint: 'http://127.0.0.1:9122',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '释放桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expectTreeRow(page, 'old.txt');
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'old.txt').click();
    await closeDrawerIfOpened(page, drawer);
    await expect(page.locator('.vv-code-pre')).toContainText('const aOld');
    await expect(page.locator('.vv-tab', { hasText: '释放桶' })).toBeVisible();
    await expect(page.locator('.vv-tab', { hasText: 'old.txt' })).toBeVisible();
    await expect.poll(() => treeSourceCount(page, '释放桶')).toBe(1);

    // 编辑 → prefix 改 'sub' → 保存（id 变更 → 旧记录清理 + 旧实例按旧 id 释放）
    await openMountsPanel(page);
    await page.locator('.vv-mm-item', { hasText: '释放桶' }).getByRole('button', { name: '编辑' }).click();
    await expect(page.locator('.vv-mm-form')).toBeVisible();
    await page.locator('#vv-mm-prefix').fill('sub');
    await saveForm(page);

    // 旧实例释放：持有 tab 关闭（状态栏告知去向）+ 左栏旧树源消失（旧身份已注销）
    await expectStatusSeen(page, '已关闭 2 个标签页（挂载已释放）');
    await expect(page.locator('.vv-tab', { hasText: 'old.txt' })).toHaveCount(0);
    await expect(page.locator('.vv-tab', { hasText: '释放桶' })).toHaveCount(0);
    await expect.poll(() => treeSourceCount(page, '释放桶')).toBe(0);
    // 面板只余新记录一行（prefix=sub）
    await expect(page.locator('.vv-mm-item', { hasText: '释放桶' })).toHaveCount(1);
    await expect(page.locator('.vv-mm-item', { hasText: '释放桶' })).toContainText('sub');

    // 重开 → 新 prefix 生效（旧 prefix 条目不在场）
    await page.locator('.vv-mm-item', { hasText: '释放桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expectTreeRow(page, 'new.txt');
    await expect(treeRow(page, 'old.txt')).toHaveCount(0);
  });

  test('MMX-11：S3 列表越层防御（目录标记对象丢弃 / 越层 CommonPrefix 丢弃 / 嵌套 key 取末段）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({
        status: 200,
        body:
          '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
          '<Contents><Key>top.txt</Key><Size>3</Size></Contents>' +
          // 目录标记对象（key 尾斜杠）→ 丢弃（directS3.ts:663）
          '<Contents><Key>marker/</Key><Size>0</Size></Contents>' +
          // 嵌套 key（服务端无视 delimiter）→ 防御取末段（directS3.ts:665-666）
          '<Contents><Key>nest/deep.txt</Key><Size>3</Size></Contents>' +
          '<CommonPrefixes><Prefix>sub/</Prefix></CommonPrefixes>' +
          // 越层 CommonPrefix（两级）→ 丢弃（directS3.ts:679）
          '<CommonPrefixes><Prefix>over/layer/</Prefix></CommonPrefixes>' +
          '</ListBucketResult>'
      }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9123, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '越层桶',
      endpoint: 'http://127.0.0.1:9123',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '越层桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 条目名集合恰为 {sub, top.txt, deep.txt}：目录标记对象 'marker/' 与越层前缀
    // 'over/layer/' 均不在场；嵌套 key 取末段 'deep.txt'（防御=取末段而非丢弃）
    await expect.poll(async () => (await treeEntryNames(page, '越层桶')).sort()).toEqual([
      'deep.txt',
      'sub',
      'top.txt'
    ]);
  });

  test('MMX-12/200全量：S3 read 的 Range 被无视（服务端回 200 全量）→ 切窗交付同一字节', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const full = 'HEAD-TAIL';
    const mock: S3Mock = {
      list: () => ({ status: 200, body: s3ListOneFileXml('a.txt', full.length) }),
      files: { 'a.txt': full },
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9126, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: 'range 桶',
      endpoint: 'http://127.0.0.1:9126',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: 'range 桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'a.txt').click();
    await closeDrawerIfOpened(page, drawer);

    // Range 确实发出过（服务端无视它回 200 全量 → store 切窗交付：directS3.ts:708-713）
    await expect.poll(() => mock.rangeLog.filter((h) => h.startsWith('bytes=')).length).toBeGreaterThan(0);
    // 内容字节正确（切窗后仍交付全量字节——size 与实体长度一致）
    await expect(page.locator('.vv-code-pre')).toContainText('HEAD-TAIL');
    // 一次对象读完成（200 分支就地切窗，不触发二次取数；git 探测读不计）
    await expect.poll(() => objectGetPairs(mock).length).toBe(1);
  });

  test('MMX-12/206窗不符：S3 read 收到窗段不符的 206 → 重取全量切窗（字节不错位）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const full = 'HEAD-TAIL';
    const mock: S3Mock = {
      list: () => ({ status: 200, body: s3ListOneFileXml('a.txt', full.length) }),
      // 带 Range → 回 206 且声明窗段与请求窗不符（0-2 vs 请求的 0-8）；不带 Range → 全量 200
      get: (_url, range) =>
        range === ''
          ? { status: 200, body: full }
          : { status: 206, body: 'BAD', headers: { 'content-range': `bytes 0-2/${full.length}` } },
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9127, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '206 桶',
      endpoint: 'http://127.0.0.1:9127',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '206 桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'a.txt').click();
    await closeDrawerIfOpened(page, drawer);

    // 字节不错位：交付的是全量真字节（不是 206 的 'BAD' 体）
    await expect(page.locator('.vv-code-pre')).toContainText('HEAD-TAIL');
    await expect(page.locator('.vv-code-pre')).not.toContainText('BAD');
    // 窗段不符 → 重取全量（directS3.ts:714-726）：恰两次对象取数（206 一次 + 全量一次）
    await expect.poll(() => objectGetPairs(mock).length).toBe(2);
    // 首次带 Range、二次不带（重取全量）
    const reads = objectGetPairs(mock);
    expect(reads[0]?.range.startsWith('bytes=')).toBe(true);
    expect(reads[1]?.range ?? '').toBe('');
  });

  test('MMX-13：DAV 目录双信号判定（href 尾斜杠但 resourcetype 无 collection）→ 仍判为目录', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const body = 'HEAD-TAIL';
    const mock: DavMock = {
      propfind: (_n, url) => {
        const path = new URL(url).pathname;
        if (path === '/dav/sub2/') return { status: 207, body: davMultistatus([]) };
        return {
          status: 207,
          body: davMultistatus([
            { href: '/dav/', dir: true },
            { href: '/dav/a.txt', size: body.length },
            // 仅尾斜杠信号（无 collection 标记）→ 仍须判为目录（directDav.ts:201）
            { href: '/dav/sub2/' }
          ])
        };
      },
      files: { 'a.txt': body },
      propfindUrls: [],
      getUrls: []
    };
    await mockDav(page, 9128, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      backend: 'webdav',
      label: '双信号桶',
      endpoint: 'http://127.0.0.1:9128/dav',
      username: 'davuser',
      secret: 'davpass'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '双信号桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expectTreeRow(page, 'sub2');
    await expectTreeRow(page, 'a.txt');

    // 目录行带 caret（▸ 折叠态），文件行 caret 空——目录/文件判定可判别
    await expect(treeRow(page, 'sub2').locator('.vv-tree-caret')).toHaveText('▸');
    await expect(treeRow(page, 'a.txt').locator('.vv-tree-caret')).toHaveText('');

    // 展开目录 → PROPFIND 打到 /dav/sub2/（目录语义，非对象读）
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'sub2').click();
    await closeDrawerIfOpened(page, drawer);
    await expect
      .poll(() => mock.propfindUrls.some((u) => new URL(u).pathname === '/dav/sub2/'))
      .toBe(true);
    expect(mock.getUrls.filter((u) => !isGitProbeUrl(u))).toHaveLength(0);
  });

  test('MMX-14：手动刷新「刷新当前文件」→ 整树重建 → 当前工作区全部源重列（现状记录）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mockA: S3Mock = {
      list: () => ({ status: 200, body: s3ListOneFileXml('a.txt', 19) }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    const mockB: S3Mock = {
      list: () => ({ status: 200, body: s3ListOneFileXml('b.txt', 19) }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9129, mockA);
    await mockS3(page, 9130, mockB);
    await waitAppMounted(page);

    // 两个直连挂载（不同端点 → 两个源），都打开
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '源甲',
      endpoint: 'http://127.0.0.1:9129',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '源乙',
      endpoint: 'http://127.0.0.1:9130',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '源甲' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.locator('.vv-mm-item', { hasText: '源乙' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expect.poll(() => treeSourceCount(page)).toBe(2);

    // 手动刷新（活动 tab = 源乙 的目录 tab）→ storeRevisions[源乙] 自增 → treeKey 变化
    // → {#key treeKey} 重建 FileTree → **当前工作区全部源** 重列（分桶只体现在
    // treeKey 令牌上，重建时 FileTree 一次 effect 拉全源——现状记录，非期望值）
    const beforeA = mockA.listUrls.length;
    const beforeB = mockB.listUrls.length;
    await openMenu(page);
    await page.locator('.vv-tbmenu-pop').getByRole('button', { name: '刷新当前文件', exact: true }).click();
    await expect.poll(() => mockB.listUrls.length).toBeGreaterThan(beforeB);
    await expect.poll(() => mockA.listUrls.length).toBeGreaterThan(beforeA);
  });

  test('MMX-15/S3：S3 列表畸形响应（Contents 缺 Key）→ 抛错进状态栏', async ({ page }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({
        status: 200,
        body:
          '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
          '<Contents><Size>3</Size></Contents></ListBucketResult>'
      }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await installStatusRecorder(page);
    await mockS3(page, 9131, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '畸形桶',
      endpoint: 'http://127.0.0.1:9131',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '畸形桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 解析失败抛错（directS3.ts:466-469：Contents 缺 Key）→ 状态栏原文串（非 i18n）
    await expectStatusSeen(page, '来源 畸形桶 加载失败：s3 list: <Contents> missing <Key>');
    await expect.poll(() => sourceChildRowCount(page, '畸形桶')).toBe(0);
  });

  test('MMX-15/DAV：DAV PROPFIND 畸形 XML → 静默空列表（与 S3 侧解析失败面对照）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: DavMock = {
      propfind: () => ({ status: 207, body: '<not-xml <<<' }),
      files: {},
      propfindUrls: [],
      getUrls: []
    };
    await installStatusRecorder(page);
    await mockDav(page, 9132, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      backend: 'webdav',
      label: '畸形 dav 桶',
      endpoint: 'http://127.0.0.1:9132/dav',
      username: 'davuser',
      secret: 'davpass'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '畸形 dav 桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 静默：源行在场、条目组空、无失败提示、无错误卡（directDav.ts:70-72 parsererror → []）
    await expect.poll(() => treeSourceCount(page, '畸形 dav 桶')).toBe(1);
    await expect.poll(() => sourceChildRowCount(page, '畸形 dav 桶')).toBe(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    await expect
      .poll(async () => (await statusTexts(page)).some((t) => t.includes('此源不支持变更推送')))
      .toBe(true);
    expect((await statusTexts(page)).some((t) => t.includes('加载失败'))).toBe(false);
  });

  test('MMX-16：直连挂载 prefix 归一（表单输入 /sub/ → 列表前缀与读路径均按 sub/）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const body = 'HEAD-TAIL';
    const mock: S3Mock = {
      list: () => ({ status: 200, body: s3ListOneFileXml('sub/a.txt', body.length) }),
      files: { 'sub/a.txt': body },
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await mockS3(page, 9133, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: '归一桶',
      endpoint: 'http://127.0.0.1:9133',
      bucket: 'bkt',
      prefix: '/sub/',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: '归一桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 列表前缀参数归一为 'sub/'（normalizeMountPrefix：去首尾斜杠 + 补尾分隔符）
    await expect.poll(() => mock.listUrls.length).toBeGreaterThan(0);
    const prefixes = mock.listUrls.map((u) => new URL(u).searchParams.get('prefix'));
    expect(prefixes.every((p) => p === 'sub/')).toBe(true);

    // 读路径同样按归一后的前缀回补（'/sub//a.txt' 这类未归一形态不得出现）
    await expectTreeRow(page, 'a.txt');
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'a.txt').click();
    await closeDrawerIfOpened(page, drawer);
    await expect(page.locator('.vv-code-pre')).toContainText('HEAD-TAIL');
    const objectReads = objectGetPairs(mock);
    expect(objectReads.length, `实际 GET：${JSON.stringify(mock.getUrls)}`).toBeGreaterThan(0);
    expect(
      objectReads.every((p) => p.url.endsWith('/sub/a.txt')),
      `实际 GET：${JSON.stringify(objectReads)}`
    ).toBe(true);
  });

  test('MMX-17：S3 virtual-host 寻址 + IP 型 endpoint → 明确寻址配置错误（请求从未发出，不误报 CORS）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 200, body: S3_LIST_XML }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    };
    await installStatusRecorder(page);
    await installFetchRecorder(page);
    await mockS3(page, 9134, mock);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: 'IP桶',
      endpoint: 'http://127.0.0.1:9134',
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK',
      pathStyle: false // virtual-host 寻址 + IP 型 endpoint（寻址配置错误面）
    });
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: 'IP桶' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 明确错误文案（寻址配置错误，非 CORS 泛化文案——请求从未发出，与 CORS 无关）
    await expectStatusSeen(
      page,
      '来源 IP桶 加载失败：S3 虚拟主机寻址不支持 IP 型 endpoint：http://127.0.0.1:9134（桶 bkt）——请改用路径式寻址'
    );
    // 源行仍在、该源下无任何子行（失败隔离：空列表而非非空目录假象）
    await expect.poll(() => treeSourceCount(page, 'IP桶')).toBe(1);
    await expect.poll(() => sourceChildRowCount(page, 'IP桶')).toBe(0);
    // 请求从未发出：mock 侧零 list 请求，且应用未构造出 vhost 形态 URL
    // （`bkt.127.0.0.1` 会被 WHATWG IPv4 解析器判非法主机名——构造即 TypeError）
    expect(mock.listUrls.length, `实际 list 请求：${JSON.stringify(mock.listUrls)}`).toBe(0);
    const urls = await fetchUrls(page);
    expect(urls.some((u) => u.includes('bkt.127.0.0.1')), `实际 fetch URL：${JSON.stringify(urls)}`).toBe(
      false
    );
    // 不是 CORS 泛化文案（缺陷本相：误报「CORS 未配置或网络不可达」）
    expect((await statusTexts(page)).some((t) => t.includes('CORS'))).toBe(false);
  });

  test('MMX-18：S3 virtual-host 非法主机名（4 类 endpoint）→ 寻址配置错误、请求从未发出、非 CORS 文案', async ({
    page
  }) => {
    test.setTimeout(180_000);
    // 4 类「桶名拼接后不是合法主机名」的 endpoint——全部落到 bucketBase 的**二级
    // 守卫**（URL 解析器判定：new URL(vhost) 抛错 → s3.virtual-host-invalid）：
    // 越界数字段 / 十六进制段 / 尾点 / 末段数字主机名。
    // 一级守卫 isIpAuthority（端点本身是 IP 字面量）对这 4 类恒判 false——它们是
    // 二级守卫的专属形态（MMX-17 覆盖的是一级守卫的 IP 型，诊断文案不同）。
    // 覆盖形态数：4 类全跑（表驱动），逐类走「管理页探测面 + 树源错误卡面」双面。
    const makeMock = (): S3Mock => ({
      list: () => ({ status: 200, body: S3_LIST_XML }),
      files: {},
      listUrls: [],
      getUrls: [],
      rangeLog: []
    });
    const forms: Array<{ label: string; port: number; authority: string; mock: S3Mock }> = [
      { label: '越界数字段桶', port: 9135, authority: '999.1.1.1', mock: makeMock() },
      { label: '十六进制段桶', port: 9136, authority: '0x7f.0.0.1', mock: makeMock() },
      { label: '尾点主机名桶', port: 9137, authority: '127.0.0.1.', mock: makeMock() },
      { label: '末段数字主机名桶', port: 9138, authority: 's3.internal.1', mock: makeMock() }
    ];
    await installStatusRecorder(page);
    await installFetchRecorder(page);
    for (const f of forms) await mockS3(page, f.port, f.mock);
    await waitAppMounted(page);

    for (const f of forms) {
      const endpoint = `http://${f.authority}:${f.port}`;
      // s3.virtual-host-invalid 的 zh 译文逐字节（zh-CN/errors.ts:185）——含
      // endpoint 与桶名两个占位符的实参形态。
      const coded = `S3 虚拟主机寻址配置错误：${endpoint}（桶 bkt）——桶名拼接后的地址不合法，请改用路径式寻址`;

      // ---------- 面①：管理页探测回显（表单内「测试连接」） ----------
      await openMountsPanel(page);
      await page.getByRole('button', { name: '＋ 新增挂载' }).click();
      await fillDirectForm(page, {
        label: f.label,
        endpoint,
        bucket: 'bkt',
        username: 'AK',
        secret: 'SK',
        pathStyle: false // virtual-host 寻址（path-style 不勾）
      });
      await page.getByRole('button', { name: '测试连接' }).click();

      // 正向基线（防空断言）：探测回显面在场且非空，且逐字节是寻址配置错误
      const probe = page.locator('.vv-mm-form .vv-mm-probe');
      await expect(probe).toBeVisible({ timeout: 30_000 });
      // 文本**一次读取**再断言：正向基线与两条负断言同源一份字符串——负断言不落在
      // 「元素可能不在场 → 空断言恒真」的口径上
      const probeText = ((await probe.textContent()) ?? '').trim();
      expect(probeText.length, `探测回显为空：${probeText}`).toBeGreaterThan(0);
      expect(probeText).toBe(`连接失败：${coded}`);
      // 负断言（判别点①）：不得是 CORS 泛化文案（缺陷本相——请求从未发出，与 CORS 无关）
      expect(probeText).not.toContain('CORS');
      expect(probeText).not.toContain('网络不可达');
      // 负断言（判别点②）：不得是一级守卫（IP 型）的专属文案——二级守卫须可区分
      expect(probeText).not.toContain('不支持 IP 型 endpoint');

      // ---------- 面②：树源级常驻错误卡（保存 → 打开挂载） ----------
      await saveForm(page);
      await page.locator('.vv-mm-item', { hasText: f.label }).getByRole('button', { name: '打开', exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

      // 正向基线：源行在场 + 错误徽标在场（徽标是详情块的展开触发钮）
      await expect.poll(() => treeSourceCount(page, f.label)).toBe(1);
      const drawer = await openDrawerIfNarrow(page);
      const srcRow = treeSourceRow(page, f.label);
      await expect(srcRow.locator('.vv-tree-src-badge')).toHaveCount(1);
      const detail = srcRow.locator('.vv-error-detail');
      const expectedTreeText = `来源 ${f.label} 加载失败：${coded}`;
      // 展开详情块（幂等重试：整树 effect 重跑会给留痕换时刻、详情块随之收起——
      // 收起即重点徽标再展开；徽标 aria-expanded 与详情块在场同态，不写固定 sleep）
      await expect(async () => {
        if ((await detail.count()) === 0) await srcRow.locator('.vv-tree-src-badge').click();
        await expect(detail).toHaveText(expectedTreeText, { timeout: 5_000 });
      }).toPass({ timeout: 30_000 });
      // 留痕详情文本一次读取 → 正向基线与两条负断言同源（防空断言恒真）
      const detailText = ((await detail.textContent()) ?? '').trim();
      expect(detailText.length, `留痕详情为空：${detailText}`).toBeGreaterThan(0);
      expect(detailText).toBe(expectedTreeText);
      // 负断言（判别点①/② 同款，两面各自独立成立）
      expect(detailText).not.toContain('CORS');
      expect(detailText).not.toContain('网络不可达');
      expect(detailText).not.toContain('不支持 IP 型 endpoint');
      await closeDrawerIfOpened(page, drawer);
      // 失败隔离：源行仍在、该源下无任何子行（空列表而非非空目录假象）
      await expect.poll(() => sourceChildRowCount(page, f.label)).toBe(0);
      // 状态栏通道（4s 一次性提示 → 录制器读历史）
      await expectStatusSeen(page, `来源 ${f.label} 加载失败：${coded}`);

      // ---------- 请求从未发出 ----------
      // ① mock 侧零 list 请求（构造阶段抛错 → 请求根本没发出去）
      expect(f.mock.listUrls.length, `实际 list 请求：${JSON.stringify(f.mock.listUrls)}`).toBe(0);
      // ② 应用未构造出 vhost 形态 URL（fetch 构造 URL 录制器：连 fetch 入口都没走到）
      const urls = await fetchUrls(page);
      expect(
        urls.some((u) => u.includes(`bkt.${f.authority}`)),
        `实际 fetch URL：${JSON.stringify(urls)}`
      ).toBe(false);
    }
  });

  test('MMX-19：WebDAV 直连网络不可达 → dav.cors-failure 特征化文案（不误报 401、不出裸码）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    // 网络层失败特征：route.abort（请求从未成功过——与 b-git-remote-mounts 的
    // GIT-04b「gitlab CORS 失败面」同款装置；主机名不解析 DNS，拦截发生在网络栈
    // 之前 → fetch 以 TypeError 收场 → rawFetch 特征化成域码 dav.cors-failure）
    await page.route('**dav-cors-fail.test/**', (route) => void route.abort());
    await installStatusRecorder(page);
    await waitAppMounted(page);

    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      backend: 'webdav',
      label: 'dav 不可达',
      endpoint: 'http://dav-cors-fail.test/dav',
      username: 'davuser',
      secret: 'davpass'
    });
    await page.getByRole('button', { name: '测试连接' }).click();

    // ① 正向基线（防空断言的前置）：探测错误面在场且非空
    const probe = page.locator('.vv-mm-form .vv-mm-probe');
    await expect(probe).toBeVisible({ timeout: 20_000 });
    const probeText = ((await probe.textContent()) ?? '').trim();
    expect(probeText.length, `探测回显为空：${probeText}`).toBeGreaterThan(0);

    // ② 逐字节：dav.cors-failure 的 zh 译文（网络层不可达 / CORS 未配置）
    expect(probeText).toContain('WebDAV 直连失败：服务器 CORS 未配置或网络不可达');

    // ③ 负断言（判别点）：不误报成 dav.auth-failed（401 认证失败面）
    expect(probeText).not.toContain('401');
    expect(probeText).not.toContain('认证失败');
    expect(probeText).not.toContain('检查用户名/密码');

    // ④ 负断言（判别点）：不出裸码（码本体与目录键两种形态都不得上屏）
    expect(probeText).not.toContain('dav.cors-failure');
    expect(probeText).not.toContain('errors.dav.cors-failure');

    // 树面：保存并打开挂载 → 源级加载失败（状态栏一次性提示 + 常驻留痕详情块）
    await saveForm(page);
    await page.locator('.vv-mm-item', { hasText: 'dav 不可达' }).getByRole('button', { name: '打开', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);

    // 状态栏一次性提示（4s 通道——经录制器读历史，不赌瞬时可见）
    await expectStatusSeen(
      page,
      '来源 dav 不可达 加载失败：WebDAV 直连失败：服务器 CORS 未配置或网络不可达'
    );
    // 失败隔离：源行仍在、该源下无任何子行
    await expect.poll(() => treeSourceCount(page, 'dav 不可达')).toBe(1);
    await expect.poll(() => sourceChildRowCount(page, 'dav 不可达')).toBe(0);

    // 常驻留痕：点源级徽标 → 行内详情块逐字节含同一特征化文案（判别点同样成立）
    const drawer = await openDrawerIfNarrow(page);
    const srcRow = page.locator('.vv-tree-src', { hasText: 'dav 不可达' });
    await expect(srcRow).toHaveCount(1);
    await srcRow.locator('.vv-tree-src-badge').click();
    const detail = srcRow.locator('.vv-error-card--inline .vv-error-detail');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    const detailText = ((await detail.textContent()) ?? '').trim();
    expect(detailText.length, `留痕详情为空：${detailText}`).toBeGreaterThan(0);
    expect(detailText).toContain('WebDAV 直连失败：服务器 CORS 未配置或网络不可达');
    expect(detailText).not.toContain('401');
    expect(detailText).not.toContain('认证失败');
    expect(detailText).not.toContain('dav.cors-failure');
    await closeDrawerIfOpened(page, drawer);
  });
});
