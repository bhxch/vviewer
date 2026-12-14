import { test, expect, type Locator, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { openMenu } from './tabbar-menu';
import { waitAppMounted } from './helpers';

/**
 * b-source-error-surface 源级/节点级错误留痕域（常驻错误面 TSE-01~07）。
 *
 * 域定位：红线 I「绝不静默截断」的**常驻承载**面。此前源级失败只有状态栏 4s
 * 一次性提示（serverConnect.svelte.ts 的 showStatusNotice），提示一过即静默——
 * 用户事后无从判断「这个来源的清单是不是半份的」。本域钉三个常驻面：
 * ①**树源行错误徽标 + 行内详情块**（FileTree.svelte；来源级清单加载失败留痕，
 *    状态域 apps/web/src/lib/sourceErrors.svelte.ts）；
 * ②**挂载行状态列**（MountsManager.svelte；直连挂载最近一次「测试」探测结果的
 *    持久化留痕，记录面 mountsSync.ts 的 lastProbe 字段）；
 * ③**树节点行错误徽标 + 行内详情块**（TreeNodeRow.svelte；子目录展开失败留痕——
 *    同一状态域的 node 域 helper，L8 Task 18 接线：catch 双写 showStatusNotice +
 *    setNodeError，展开成功 clearNodeError 清留痕）。
 *
 * 来源 spec/plan：spec
 * `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md`
 * §7（P2 常驻错误面：§7.3 设计 / §7.4 断言）+ plan
 * `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md`
 * Task 14（编号前缀 TSE-；场景数 5；TSE-04 的恢复触发器钉死为标签栏菜单
 * 「刷新当前文件」）。
 *
 * 场景清单（逐条对应 test 标题）：
 * - TSE-01 源清单失败 → 树源行出现错误徽标（字形 + aria-label）+ **状态栏一次性
 *   提示仍在**（两面互补，不互相替代）；
 * - TSE-02 点击徽标 → 行内详情块展开（含原始错误 message；详情块是**源行的子
 *   元素**，不打断 .vv-tree-src + .vv-tree-group 邻接）；
 * - TSE-03 详情块「复制详情」钮 → 文案变「已复制」（1.5s 后复原）；clipboard API
 *   不可用时变「复制失败」（不留假成功）；
 * - TSE-04 失败 → 源恢复 → 徽标消失（清除策略的判据：effect 重跑成功即清留痕）；
 * - TSE-06 详情块「重试」钮 → 徽标消失 + 树可列（L3 树源行重试：refreshPaths
 *   通道的行内直达入口，与 TSE-04 菜单「刷新当前文件」同源不同入口——留痕
 *   恢复动作就地可达，不必先摸到标签栏菜单）；
 * - TSE-05 挂载行状态列常驻：点「测试」失败 → 状态列 error 态 → **关闭面板再
 *   打开，状态列仍在**（持久化 vs 组件内存的分野）；
 * - TSE-08 重试失败 → 详情**自动重开**显示新留痕 message（C5 候选 5：重试钮只在
 *   详情块内，点击重试即表达「关注最新结果」——跟随信号活在模块域过 `{#key}`
 *   整树重建，新实例源加载 effect 失败分支消费信号 → 局部 detailOpen 跟随写新
 *   留痕 at）；显式关闭后再重试失败**仍自动重开**（跟随最新失败）；
 * - TSE-07 节点级展开失败常驻面（L8 Task 18）：根可列 → 展开子目录 mock 500 →
 *   节点行徽标 + 行内详情 + 状态栏 notice（双写两面）→ mock 转 200 → 重新展开
 *   → 徽标消失（展开成功清留痕）；节点级**零重试钮**断言钉明（重试 = 折叠后
 *   重新展开——children 保持 null，toggle 再入加载分支天然重触发）。
 * - TSE-12 节点级徽标触控目标 ≥24×24（与源级 TSE-01 对称的尺寸护栏）：展开子目录
 *   失败 → 节点徽标在场 → 渲染盒 boundingBox（宽/高 ≥24）+ 声明值 toHaveCSS
 *   双读；节点级此前只断言字形/aria（对尺寸完全不敏感）→ 尺寸回退零断言承载。
 * - TSE-09 同源两个子目录各自失败 → **两枚节点徽标并存互不覆盖**；其一恢复不影响
 *   另一（615e150 复合键 `${storeId}\u0000${path}` 的 **path 段隔离**判别面）：根清单
 *   含 subA/ 与 subB/ 两个目录前缀 → 各自 list 500（**失败体不同**：boom-subA /
 *   boom-subB）→ 两枚徽标同存且各归其主（行 li 归属 + 详情 id 末段 :subA / :subB
 *   互不相同 + 两条留痕内容互不串）→ 只把 subA 切回 200 重新展开 → subA 留痕清、
 *   **subB 留痕仍在**（clearNodeError 按 path 清，不得按 store 连坐清）。
 * - TSE-15 挂载行「一次成功探测即复位」：探测失败 → 状态列 error 态 + 「测试失败」徽标
 *   → mock 切成功形态 → **再点一次「测试」** → 状态列回落 direct 态（逐字节等值，非
 *   「不等于 error」的弱判据）+ 徽标消失 + 面板内零陈旧 error 态行 + 探测回显
 *   （.vv-mm-probe role=status）的失败修饰类撤除（证明第二次探测**真的成功**，
 *   而非仅状态列重算）；复位语义此前只由 mountsManager.test.ts 单测承担，黑盒零覆盖；
 * - MMX-20 挂载行行内详情块（探测失败留痕）+「复制详情」钮反馈链：点「测试」探测失败
 *   → 状态徽标在场 → **点开徽标** → 行内详情块（.vv-error-card--inline，落在
 *   .vv-mm-item 内，id 段 `vv-mm-probe-detail-`）展开，文本含「挂载「{label}」最近一次
 *   测试失败：{message}」句式 + 失败 message 原文 → 详情块内「复制详情」钮 →
 *   文案变「已复制」→ 1.5s 后复原为「复制详情」；负断言：详情块不含目录键形态 /
 *   有码错误码本体 / 未填槽位。
 *
 * 失败装置（不新造）：复用 `b-mounts-direct-stores.spec.ts` 的 MMX-01 S3-500 mock
 * 形态（**本文件内独立副本——spec 之间不得互相 import**）：让某个直连源的清单
 * 请求返回 500 → 树源行徽标出现。端口取 9161（与既有 e2e mock 端口不撞）。
 * TSE-07 另备 **prefix 分流**形态（MMX-06:844 先例——list 请求按 `prefix` 查询参数
 * 分流）：根 list 恒 200、`sub/` list 先 500 后可切 200，本文件内自备。
 * TSE-09 沿用该形态扩展为**双子目录**（`subA/` 与 `subB/` 各自独立开关 + 各自不同
 * 的失败体——失败体相同则「两条留痕内容互不相同」的内容级判据退化为恒真）。
 *
 * 链路源码锚：
 * - apps/web/src/lib/sourceErrors.svelte.ts（状态域：setSourceError / clearSourceError
 *   按 `${storeId}\u0000${path}` 复合键记留痕（M31），源级 path 空串；$state 属性级写，
 *   delete 清键；sourceErrorOf/nodeErrorOf 读判据）；
 * - apps/web/src/lib/FileTree.svelte:59-124（源加载 effect：成功 → clearSourceError
 *   + discardRetryFollow；失败 → showStatusNotice + setSourceError + C5 重试跟随
 *   （:104-113 一带：consumeRetryFollow 命中 → detailOpen 跟随写新留痕 at——
 *   TSE-08）；:66-72 源移除 → untrack + clearSourceErrorsNotIn /
 *   clearRetryFollowNotIn 按 storeId 剪）、:134-138（isDetailOpen：留痕时刻判据
 *   零改动）、:196-199（retrySource → markRetryFollow +
 *   tabStore.refreshPaths(storeId, [])——TSE-06/TSE-08 的行内恢复入口）、
 *   :234-241（源行错误徽标 button：字形「!」+ aria-label「来源 {label} 加载失败，
 *   点击查看详情」+ aria-expanded/aria-controls）、:250-273（行内详情块
 *   .vv-error-card--inline：源行的**子元素**、aria-live=polite、重试置首 + 复制钮
 *   文案反馈 1.5s 复原）；
 * - apps/web/src/lib/TreeNodeRow.svelte:66-93（toggle：catch 双写 :86-92——
 *   showStatusNotice 保留 :87 + setNodeError 常驻留痕 :91（L8 Task 18），expanded
 *   回滚保留 :92；成功路径 clearNodeError 清该节点留痕 :78（清除契约））、
 *   :174-199（节点行徽标 button `.vv-tree-node-badge` :174-184：字形「!」+
 *   aria-expanded/controls，id 由 storeId+path 各段 encodeURIComponent 后以 ':' 拼
 *   接（':' 必编码 %3A 而 '-' 恰保留不编码——裸 '-' 分隔可碰撞，fix round 1 清偿；
 *   ':' 分隔段内无裸 ':' → 裸 ':' 恰为分隔符一枚、切分可逆不碰撞；兼消毒文件名
 *   非法 id 字符））+ 行内详情块 `.vv-error-card--inline`
 *   :185-199（li 子元素、aria-live=polite；actions 段仅「复制详情」——节点级
 *   重试 = 折叠后重新展开，天然重触发，不设独立重试钮））+ 徽标样式
 *   TreeNodeRow.svelte:228-245（`.vv-tree-node-badge`：**固定 `width: 24px;
 *   height: 24px`** 触控档（WCAG 2.2 AA 2.5.8，设计系统 §6.4）——非 min-* 写法，
 *   故 min-width/min-height 计算值恒 'auto'，TSE-12 按实际声明形态断言
 *   width/height）+ :246-253（::before 视觉环 16px，inset 4px））；
 * - apps/web/src/lib/sourceErrors.svelte.ts:114-135（节点级留痕的**按 path 分段**：
 *   setNodeError :118-120 写 `errorKey(storeId, path)`、clearNodeError :123-125 按
 *   path 精确删键（**不得按 store 连坐清**）、nodeErrorOf :133-135 按 path 精确读；
 *   键构造 :64-66 = `${storeId}\u0000${path}`——path 段是同源多节点的隔离维度，
 *   键形态说明见文件头 :13-17。TSE-09 的判别面即此）；
 * - apps/web/src/lib/MountsManager.svelte:378-384（行内「测试」→ probeRecord）、
 *   :364-376（探测结果落盘 saveDirectMountProbe → reloadRecords）、
 *   :719-741（状态列 .vv-mm-state[data-state]；error 态渲染 .vv-mm-state-badge
 *   「测试失败」按钮）、:762-778（挂载行内详情块 .vv-error-card--inline）；
 * - apps/web/src/lib/mountsSync.ts:197（DirectMountRecord.lastProbe 字段）、
 *   :388-399（saveDirectMountProbe：先读后写合并 lastProbe 再 put）、
 *   apps/web/src/lib/mountsManager.ts:512-518（直连行状态派生：lastProbe.ok===false
 *   → {code:'error'}，否则 {code:'direct'} 复位语义）；
 * - apps/web/src/lib/AppShell.svelte:888-889（treeKey = 源数 | 各源 storeRevisions |
 *   排除规则）、:1567（{#key treeKey} 整树重建通道）、:1564-1566（树源加载失败
 *   → 状态栏一次性提示）；
 * - apps/web/src/lib/TabBarMenu.svelte:341-352（菜单「刷新当前文件」→ manualRefresh
 *   → tabStore.refreshPaths → storeRevisions 自增 → treeKey 变 → 树重建；TSE-04
 *   入口——TSE-06 的详情块重试钮直达同一 refreshPaths 通道，不经菜单）；
 * - apps/web/src/lib/clipboard.ts（copyText：可选链 writeText，失败返回 false）。
 *
 * 断言口径注：
 * - 状态栏提示是 4s 一次性通道 → 经 init script 装的 MutationObserver 录制器读
 *   历史（b-mounts-direct-stores.spec.ts / b-sse-size-backfill.spec.ts 同款装置），
 *   不赌瞬时可见；
 * - 树源行/徽标计数走**页内 evaluate 或 DOM count**（移动端 ≤900px 文件树收抽屉，
 *   可见性口径不适用）；需要点击树内元素时经 drawer.ts 的 openDrawerIfNarrow 适配；
 * - 「徽标消失」判据必须**先立正向基线**（源重列成功、源行仍在）再做零计数断言，
 *   否则「树尚未重建 → 源行不在场 → 徽标零计数」会让否定恒真；
 * - 剪贴板写入经页内 hook（实例属性遮蔽原型方法，MD-08 同款）：成功路径 hook
 *   writeText 记录落点，失败路径把 navigator.clipboard 遮蔽为 undefined 走可选链
 *   短路——不依赖浏览器的剪贴板权限授予状态。
 */

/** 跨源 mock 的 CORS 响应头（页面 origin :4173 → mock 端口为跨域 fetch；SigV4 带
 * authorization/x-amz-* 头 → 触发预检，OPTIONS 单独放行）。 */
const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,depth,x-amz-content-sha256,x-amz-date,range',
  'access-control-allow-methods': 'GET,POST,DELETE,PROPFIND,OPTIONS',
  'access-control-expose-headers': 'content-range,content-length,etag'
};

/** 最小 ListObjectsV2 响应（1 文件 + 1 目录；delimiter=/ 语义——子目录走
 * CommonPrefixes 顶层前缀，否则被直连 store 的越层防御丢弃）。 */
const S3_LIST_XML =
  '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
  '<Contents><Key>a.txt</Key><Size>19</Size></Contents>' +
  '<CommonPrefixes><Prefix>sub/</Prefix></CommonPrefixes>' +
  '</ListBucketResult>';

/** 子目录 sub 的 ListObjectsV2 响应（prefix=sub/ 的 list 回包——1 文件，供
 *  TSE-07 展开成功后的子树可列正向基线）。 */
const SUB_LIST_XML =
  '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
  '<Contents><Key>sub/inner.txt</Key><Size>19</Size></Contents>' +
  '</ListBucketResult>';

/** 双子目录根清单（TSE-09）：1 文件 + **两个**目录前缀（subA/ 与 subB/）——同源
 *  两个子目录各自失败的载体（复合键 path 段隔离的判别面：两个节点的留痕必须
 *  按 path 分键并存，而非单键互相覆盖）。 */
const S3_LIST_TWO_SUBS_XML =
  '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
  '<Contents><Key>a.txt</Key><Size>19</Size></Contents>' +
  '<CommonPrefixes><Prefix>subA/</Prefix></CommonPrefixes>' +
  '<CommonPrefixes><Prefix>subB/</Prefix></CommonPrefixes>' +
  '</ListBucketResult>';

/** 子目录 subA 的 ListObjectsV2 响应（prefix=subA/ 的 list 回包——1 文件，供
 *  TSE-09「subA 恢复」后的子树可列正向基线）。 */
const SUB_A_LIST_XML =
  '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
  '<Contents><Key>subA/innerA.txt</Key><Size>19</Size></Contents>' +
  '</ListBucketResult>';

/** S3 mock 端口（与仓内既有 e2e mock 端口不撞）。 */
const MOCK_PORT = 9161;

/** 直连挂载的显示名（树源行 label / 徽标 aria-label / 状态列 aria-label 的取值）。 */
const MOUNT_LABEL = '失败桶';

/** S3 mock 状态（可变——场景内切失败/成功形态）。 */
interface S3Mock {
  /** list 响应产出（第 n 次 list 请求，从 1 起）。 */
  list: (n: number, url: string) => { status: number; body: string; headers?: Record<string, string> };
  /** 对象 GET 分发：请求路径尾段（不含 bucket 段）→ 实体。 */
  files: Record<string, string>;
  /** list 请求 URL 采集（不含 OPTIONS 预检）。 */
  listUrls: string[];
  /** 对象 GET 请求 URL 采集（不含 OPTIONS 预检）。 */
  getUrls: string[];
}

// ---------- 页面内录制器（init script） ----------

/** 状态条历史录制器：MutationObserver 采集 .vv-statusbar 文本变化（4s 一次性提示
 * 通道的可靠读法——b-mounts-direct-stores.spec.ts:118-137 同款装置）。 */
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

// ---------- mock 装置（S3 ListObjectsV2） ----------

/** S3 mock（ListObjectsV2 XML + 对象 GET；按端口匹配。未命中兜底 404）。 */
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

// ---------- 页面操作装置 ----------

/** ⋯ 菜单通道打开目录管理页（本文件独立副本防跨 spec 耦合）。 */
async function openMountsPanel(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator('button[aria-label="目录管理"]').click();
  await expect(page.locator('.vv-mounts-manager')).toBeVisible();
}

/** 直连挂载表单填充（backend 先选——字段组随 backend 切换）。 */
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

/** 挂载行定位（.vv-mm-item 精确含挂载名）。 */
function mountRow(page: Page, label: string) {
  return page.locator('.vv-mm-item', { hasText: label });
}

/** 建一条直连 S3 挂载（清单恒 500 的失败源）。 */
async function createFailingMount(page: Page): Promise<void> {
  await openMountsPanel(page);
  await page.getByRole('button', { name: '＋ 新增挂载' }).click();
  await fillDirectForm(page, {
    label: MOUNT_LABEL,
    endpoint: `http://127.0.0.1:${MOCK_PORT}`,
    bucket: 'bkt',
    username: 'AK',
    secret: 'SK'
  });
  await saveForm(page);
  await expect(mountRow(page, MOUNT_LABEL)).toBeVisible();
}

/** 把直连挂载「打开」进文件树（→ 树源行出现；清单请求走 mock）。 */
async function openMountInTree(page: Page): Promise<void> {
  await mountRow(page, MOUNT_LABEL).getByRole('button', { name: '打开', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
}

/** 树源行数量（页内取数——移动端文件树收抽屉，locator 可见性口径不适用）。 */
async function treeSourceCount(page: Page, label?: string): Promise<number> {
  return page.evaluate((lbl) => {
    const srcs = Array.from(document.querySelectorAll('.vv-tree-src'));
    if (lbl === undefined) return srcs.length;
    return srcs.filter((s) => (s.textContent ?? '').includes(lbl)).length;
  }, label);
}

/** 该源（.vv-tree-src 标签匹配）下的条目行数（-1 = 源行或其条目组不在场——
 * 与「源在、组空」（0）区分）。 */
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

/** 该源行内的错误徽标数（页内取数：零计数断言的「源在不在场」前提可同读）。 */
async function badgeCountInSource(page: Page, label: string): Promise<number> {
  return page.evaluate((lbl) => {
    const srcs = Array.from(document.querySelectorAll('.vv-tree-src'));
    const src = srcs.find((s) => (s.textContent ?? '').includes(lbl));
    if (src === undefined) return -1;
    return src.querySelectorAll('.vv-tree-src-badge').length;
  }, label);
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

/** 该树行（.vv-tree-name 精确名）行内的节点错误徽标数（页内取数——移动端树收抽屉
 *  可见性口径不适用；-1 = 行不在场，与「行在、零徽标」（0）区分防零计数恒真）。 */
async function nodeBadgeCountInRow(page: Page, name: string): Promise<number> {
  return page.evaluate((lbl) => {
    const rows = Array.from(document.querySelectorAll('.vv-tree-row'));
    const row = rows.find((r) =>
      Array.from(r.querySelectorAll('.vv-tree-name')).some((n) => (n.textContent ?? '').trim() === lbl)
    );
    if (row === undefined) return -1;
    return row.parentElement?.querySelectorAll('.vv-tree-node-badge').length ?? 0;
  }, name);
}

/** 全树节点级徽标数（DOM count 口径——移动端树收抽屉，可见性口径不适用）。
 *  与「行内计数」互补：行内计数钉归属、全树计数钉「共存枚数」（单键覆盖实现下
 *  两枚会退化成一枚 → 全树计数断言恰 2 即判别点）。 */
async function nodeBadgeCount(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelectorAll('.vv-tree-node-badge').length);
}

/** 节点级徽标 → 归属行名 + aria-controls 详情 id（徽标与行钮同 li——行级作用域判据；
 *  详情 id 末段 = node.path（encodeURIComponent 后的路径段）——复合键 path 段的 DOM 投影）。 */
async function nodeBadgeOwners(page: Page): Promise<{ name: string; controls: string }[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.vv-tree-node-badge')).map((b) => {
      const li = b.closest('li');
      const name = li === null ? '' : (li.querySelector('.vv-tree-name')?.textContent ?? '').trim();
      return { name, controls: b.getAttribute('aria-controls') ?? '' };
    })
  );
}

/** 某节点路径（node.path）的节点级徽标（按 aria-controls 详情 id 末段定位——详情 id
 *  = `vv-tree-node-detail-<encodeURIComponent(storeId)>:<encodeURIComponent(node.path)>`，
 *  路径段恒以 `:<path>` 结尾；TSE-07 已钉该 id 形态）。两枚徽标并存时全树 locator
 *  会歧义，本定位器按路径段唯一命中。 */
function nodeBadgeOfPath(page: Page, path: string): Locator {
  return page.locator(`.vv-tree-node-badge[aria-controls$=":${path}"]`);
}

/** 某节点路径（node.path）的行内详情块（按详情块 id 末段定位——同 nodeBadgeOfPath）。 */
function nodeDetailOfPath(page: Page, path: string): Locator {
  return page.locator(`.vv-error-card--inline[id$=":${path}"]`);
}

// ---------- 剪贴板装置 ----------

/** hook 剪贴板写入（实例属性遮蔽原型方法；无 clipboard 环境则整体替换）——
 *  MD-08 同款。不依赖浏览器的剪贴板权限授予状态。 */
async function installClipboardSpy(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __vvCopied?: string[] };
    w.__vvCopied = [];
    const spy = (text: string): Promise<void> => {
      w.__vvCopied!.push(text);
      return Promise.resolve();
    };
    const clip = (navigator as { clipboard?: Clipboard }).clipboard;
    if (clip) {
      Object.defineProperty(clip, 'writeText', { configurable: true, value: spy });
    } else {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: spy }
      });
    }
  });
}

/** 剪贴板 API 遮蔽为不可用（可选链短路 → copyText 返回 false → 失败反馈）。
 *  用 getter 覆盖原型访问器：实例自有属性遮蔽 Navigator.prototype 的 getter。 */
async function disableClipboard(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get: () => undefined
    });
  });
}

/** 读剪贴板写入历史（hook 落点） */
function copiedTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __vvCopied?: string[] }).__vvCopied ?? []);
}

test.describe('b-source-error-surface 源级/节点级错误留痕域', () => {
  test('TSE-01：源清单失败 → 树源行出现错误徽标（字形 + aria-label），状态栏一次性提示仍在', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await installStatusRecorder(page);
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);

    // 徽标在场：树源行内恰一个（DOM count 口径——移动端树收抽屉，可见性不适用）
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL), { timeout: 20_000 }).toBe(1);
    const badge = page.locator('.vv-tree-src-badge');
    // 字形通道（「!」）——状态不靠颜色单独区分（a11y 基线 A7）
    await expect(badge).toHaveText('!', { timeout: 20_000 });
    // 可读名称通道（aria-label 含源名——a11y 基线 A6）
    await expect(badge).toHaveAttribute('aria-label', new RegExp(MOUNT_LABEL));
    // 未展开态：aria-expanded=false（徽标是展开触发钮，默认收起）
    await expect(badge).toHaveAttribute('aria-expanded', 'false');
    // 触控目标 ≥24px（WCAG 2.2 AA 2.5.8 底线，设计系统 §6.4「指针环境 ≥24px」）：
    // 徽标钮盒 16×16 → 24×24（视觉环仍 16px，由 ::before 承担——字形/位置不变）。
    // **尺寸回退可翻红**：本域此前只断言字形/aria（对尺寸完全不敏感）→ 该升档产品
    // 变更零断言承载，钮盒回退到 16×16 不会让任何用例翻红。测渲染盒（boundingBox）
    // 而非只测声明值——声明值对了但被外层样式压扁同样要红。
    const drawer = await openDrawerIfNarrow(page);
    await expect(badge).toBeVisible();
    const badgeBox = await badge.boundingBox();
    expect(badgeBox).not.toBeNull();
    expect(badgeBox!.width).toBeGreaterThanOrEqual(24);
    expect(badgeBox!.height).toBeGreaterThanOrEqual(24);
    await expect(badge).toHaveCSS('width', '24px');
    await expect(badge).toHaveCSS('height', '24px');
    await closeDrawerIfOpened(page, drawer);

    // 状态栏的一次性提示仍在（两面互补：状态栏是「刚刚发生」，徽标是「错误仍在」）
    await expectStatusSeen(page, 'S3请求失败: HTTP 500');
    await expectStatusSeen(page, MOUNT_LABEL);

    // 失败隔离：源行在、该源下无任何子行（空列表而非非空目录假象）
    await expect.poll(() => treeSourceCount(page, MOUNT_LABEL)).toBe(1);
    await expect.poll(() => sourceChildRowCount(page, MOUNT_LABEL)).toBe(0);
    expect(mock.listUrls.length).toBeGreaterThan(0);
  });

  test('TSE-02：点击徽标 → 行内详情块展开（含原始错误 message；详情块是源行的子元素）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL), { timeout: 20_000 }).toBe(1);

    const drawer = await openDrawerIfNarrow(page);
    const badge = page.locator('.vv-tree-src-badge');
    await badge.click();

    // 详情块展开（错误卡 inline 变体）
    const detail = page.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    // 含原始错误 message（拍平文案原样上屏——结构化诊断不在本轮）
    await expect(detail).toContainText('HTTP 500');
    await expect(detail).toContainText('boom');
    await expect(detail).toContainText(MOUNT_LABEL);
    // 详情块是**源行的子元素**（不打断 .vv-tree-src + .vv-tree-group 邻接——
    // 既有 e2e 锚 t-workspace.spec.ts:294/304 不受影响）
    const parentIsSrcRow = await detail.evaluate(
      (el) => el.parentElement?.classList.contains('vv-tree-src') ?? false
    );
    expect(parentIsSrcRow).toBe(true);
    // 徽标的 aria-controls 指向详情块 id（展开关系可机检）
    const controls = await badge.getAttribute('aria-controls');
    const detailId = await detail.getAttribute('id');
    expect(controls).toBe(detailId);
    expect(detailId).not.toBeNull();
    await closeDrawerIfOpened(page, drawer);
  });

  test('TSE-03：详情块「复制详情」钮 → 文案变「已复制」（1.5s 后复原）；clipboard 不可用时变「复制失败」', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL), { timeout: 20_000 }).toBe(1);

    const drawer = await openDrawerIfNarrow(page);
    await page.locator('.vv-tree-src-badge').click();
    const detail = page.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    // T17 起详情块 actions 段两钮（重试置首 + 复制）：copy 用位置锚 nth(1)——
    // 文案反馈态（复制详情→已复制→复制详情）会变，文本过滤定位会失配（hasText
    // 通道翻红），位置锚不受反馈态影响；重试钮恒 first 与核心错误卡同序
    const copyBtn = detail.locator('.vv-error-action').nth(1);
    await expect(copyBtn).toHaveText('复制详情');

    // 成功路径：hook clipboard.writeText（不依赖浏览器权限授予状态）
    await installClipboardSpy(page);
    await copyBtn.click();
    await expect(copyBtn).toHaveText('已复制');
    // 复制内容 = 详情文案（含原始错误 message）
    const copied = await copiedTexts(page);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain('HTTP 500');
    expect(copied[0]).toContain(MOUNT_LABEL);
    // 1.5s 后复原（反馈态是会话内的，不留常驻「已复制」）
    await expect(copyBtn).toHaveText('复制详情', { timeout: 10_000 });

    // 失败路径：clipboard API 不可用 → 可选链短路 → copyText 返回 false
    await disableClipboard(page);
    await copyBtn.click();
    await expect(copyBtn).toHaveText('复制失败');
    await closeDrawerIfOpened(page, drawer);
  });

  test('TSE-04：失败 → 源恢复 → 标签栏菜单「刷新当前文件」重建整树 → 徽标消失', async ({ page }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL), { timeout: 20_000 }).toBe(1);

    // 切成功态 → 菜单「刷新当前文件」（TabBarMenu manualRefresh → tabStore.refreshPaths
    // → storeRevisions 自增 → AppShell treeKey 变 → {#key treeKey} 重建 FileTree →
    // 源加载 effect 重跑 → 成功 → clearSourceError）
    mock.list = () => ({ status: 200, body: S3_LIST_XML });
    const before = mock.listUrls.length;
    await openMenu(page);
    await page.locator('.vv-tbmenu-pop').getByRole('button', { name: '刷新当前文件', exact: true }).click();

    // 正向基线先立：源真重列成功（不是缓存假象，也不是「树还没重建」的空白态）
    await expectTreeRow(page, 'a.txt');
    await expect.poll(() => mock.listUrls.length).toBe(before + 1);
    await expect.poll(() => treeSourceCount(page, MOUNT_LABEL)).toBe(1);
    // 留痕已清：该源行内零徽标（源行在场 → 零计数不是「源行不在场」的恒空假象）
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL)).toBe(0);
    await expect(page.locator('.vv-tree-src-badge')).toHaveCount(0);
  });

  test('TSE-06：详情块「重试」钮 → mock 转 200 → 点重试 → 徽标消失 + 树可列', async ({ page }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL), { timeout: 20_000 }).toBe(1);

    // 徽标展开详情块（移动端树收抽屉 → 先开抽屉再点击）
    const drawer = await openDrawerIfNarrow(page);
    await page.locator('.vv-tree-src-badge').click();
    const detail = page.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });

    // 切成功态 → 点详情块「重试」（FileTree retrySource → tabStore.refreshPaths(storeId, [])
    // → storeRevisions 自增 → treeKey 变 → {#key treeKey} 重建 FileTree → 源加载 effect
    // 重跑 → 成功 → clearSourceError。[] = 整 store 刷新（TabBarMenu 目录 tab 同参先例），
    // storeRevisions 自增才是 treeKey 通道，paths 只面 tab 重渲）
    mock.list = () => ({ status: 200, body: S3_LIST_XML });
    const before = mock.listUrls.length;
    await detail.locator('.vv-error-action', { hasText: '重试' }).click();

    // 正向基线先立：源真重列成功（不是「树还没重建」的空白态恒真假象）+ 树可列
    await expectTreeRow(page, 'a.txt');
    await expect.poll(() => mock.listUrls.length).toBe(before + 1);
    await expect.poll(() => treeSourceCount(page, MOUNT_LABEL)).toBe(1);
    // 徽标消失（留痕已清）+ 详情块随整树重建关闭（{#key} 重建 → detailOpen 局部态重置）
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL)).toBe(0);
    await expect(page.locator('.vv-tree-src-badge')).toHaveCount(0);
    await expect(page.locator('.vv-error-card--inline')).toHaveCount(0);
    await closeDrawerIfOpened(page, drawer);
  });

  test('TSE-07：根可列 → 展开子目录 mock 500 → 节点行徽标 + 行内详情 + notice → 转 200 重新展开 → 徽标消失（L8 节点级常驻面）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    // prefix 分流装置（MMX-06:844 先例）：list 请求按 prefix 查询参数分流——
    // 根（prefix=''）恒 200；sub/（prefix='sub/'）随 subListFails 切 500/200。
    // 装置形态与既有 S3Mock 同构（本文件内自备，spec 互导禁令不破）
    let subListFails = true;
    const mock: S3Mock = {
      list: (_n, url) => {
        const prefix = new URL(url).searchParams.get('prefix') ?? '';
        if (prefix === 'sub/') {
          return subListFails ? { status: 500, body: 'boom' } : { status: 200, body: SUB_LIST_XML };
        }
        return { status: 200, body: S3_LIST_XML };
      },
      files: {},
      listUrls: [],
      getUrls: []
    };
    await installStatusRecorder(page);
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);

    // 正向基线先立：根清单成功（源行在、根条目可列、源级零徽标——失败面只在子目录，
    // 源级徽标零计数是「node 留痕不上溢源级」的判据面）
    await expectTreeRow(page, 'a.txt');
    await expectTreeRow(page, 'sub');
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL)).toBe(0);

    // 展开子目录 sub → list（prefix=sub/）500 → 节点级双写
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'sub').click();
    // 节点行徽标在场（行内恰一个；-1 哨兵防「行不在场」零计数恒真假象）
    await expect.poll(() => nodeBadgeCountInRow(page, 'sub'), { timeout: 20_000 }).toBe(1);
    const badge = page.locator('.vv-tree-node-badge');
    // 字形 + 可读名称（含节点名）+ 收起态（详情默认折叠——源级徽标同款三通道）
    await expect(badge).toHaveText('!', { timeout: 20_000 });
    await expect(badge).toHaveAttribute('aria-label', new RegExp('sub'));
    await expect(badge).toHaveAttribute('aria-expanded', 'false');
    // expanded 回滚保留（BUG-24 既有语义）：sub 行 treeitem aria-expanded=false
    const liExpanded = await treeRow(page, 'sub').evaluate((el) => el.closest('li')?.getAttribute('aria-expanded'));
    expect(liExpanded).toBe('false');
    // 失败后子树不渲染（inner.txt 不在场）
    expect(await nodeBadgeCountInRow(page, 'inner.txt')).toBe(-1);

    // 双写之「刚刚发生」面：状态栏一次性提示经录制器读历史（4s 即逝通道）
    await expectStatusSeen(page, '目录 sub 加载失败');
    await expectStatusSeen(page, 'S3请求失败: HTTP 500');

    // 点徽标 → 行内详情块展开（消费 nodeErrorOf 留痕——源级同构形态）
    await badge.click();
    const detail = page.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    await expect(detail).toContainText('HTTP 500');
    await expect(detail).toContainText('boom');
    await expect(detail).toContainText('sub');
    // 详情块是节点行 li 的子元素（与源级「详情块是源行子元素」同构）
    const parentIsNodeLi = await detail.evaluate((el) => el.parentElement?.tagName === 'LI');
    expect(parentIsNodeLi).toBe(true);
    // 徽标 aria-controls 指向详情块 id；id 分段形态钉住（fix round 1）：':' 分隔——
    // encodeURIComponent 产物段内无裸 ':'（':' 必编码 %3A）→ id 中裸 ':' 计数恰 1
    // 即分隔符，path 段精确 = ':sub'；裸 '-' 分隔的可碰撞形态（store `a`+path `b-c`
    // ≡ store `a-b`+path `c`）由此断言钉死不再回归
    const controls = await badge.getAttribute('aria-controls');
    const detailId = await detail.getAttribute('id');
    expect(controls).toBe(detailId);
    expect(detailId).not.toBeNull();
    expect(detailId!.startsWith('vv-tree-node-detail-')).toBe(true);
    expect((detailId!.match(/:/g) ?? []).length).toBe(1);
    expect(detailId!.endsWith(':sub')).toBe(true);
    // 节点级**零重试钮**（裁决钉明：重试 = 折叠后重新展开——children 保持 null，
    // toggle 再入加载分支天然重触发 listChildren；防未来误加重试钮绕过天然通道）。
    // actions 段恰一个动作钮（复制详情——复用 tree.src.detail 系文案键）
    await expect(detail.locator('.vv-error-action', { hasText: '重试' })).toHaveCount(0);
    await expect(detail.locator('.vv-error-action')).toHaveCount(1);
    await closeDrawerIfOpened(page, drawer);

    // mock 转 200 → 重新展开：展开成功清留痕（清除契约）→ 徽标消失 + 子树可列
    subListFails = false;
    const subUrls = () => mock.listUrls.filter((u) => new URL(u).searchParams.get('prefix') === 'sub/').length;
    const before = subUrls();
    const drawer2 = await openDrawerIfNarrow(page);
    await treeRow(page, 'sub').click();
    // 正向基线先立：子树真重列成功（不是缓存/空白态假象）+ 请求真的重发
    await expectTreeRow(page, 'inner.txt');
    await expect.poll(subUrls).toBe(before + 1);
    // 留痕已清：节点行零徽标 + 详情块随留痕清除消失（键判据，同源级 TSE-04 语义）
    await expect.poll(() => nodeBadgeCountInRow(page, 'sub')).toBe(0);
    await expect(page.locator('.vv-tree-node-badge')).toHaveCount(0);
    await expect(page.locator('.vv-error-card--inline')).toHaveCount(0);
    await closeDrawerIfOpened(page, drawer2);
  });

  test('TSE-12：节点级徽标触控目标 ≥24×24（与源级 TSE-01 对称的尺寸护栏）', async ({ page }) => {
    test.setTimeout(60_000);
    // prefix 分流装置（同 TSE-07 形态，本文件内自备）：根（prefix=''）恒 200 →
    // 根条目可列；sub/（prefix='sub/'）恒 500 → 展开子目录触发节点级失败留痕，
    // 徽标在场（本用例的前置：尺寸护栏必须在徽标真在场时量，否则量不到元素）。
    const mock: S3Mock = {
      list: (_n, url) => {
        const prefix = new URL(url).searchParams.get('prefix') ?? '';
        if (prefix === 'sub/') return { status: 500, body: 'boom' };
        return { status: 200, body: S3_LIST_XML };
      },
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);

    // 正向基线先立：根清单成功 → 根条目可列（防「树还没列出来」的空白态恒真假象；
    // 也证明失败面只在子目录——根级成功不产生任何徽标）
    await expectTreeRow(page, 'a.txt');
    await expectTreeRow(page, 'sub');
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL)).toBe(0);

    // 展开子目录 sub → list(prefix=sub/) 500 → 节点级留痕 → 节点徽标在场
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'sub').click();
    await expect.poll(() => nodeBadgeCountInRow(page, 'sub'), { timeout: 20_000 }).toBe(1);
    // 全树节点徽标恰一枚（DOM count 口径——移动端树收抽屉，可见性口径不适用；
    // 「行内恰一枚」+「全树恰一枚」双读 → 被量对象唯一，不与源级徽标混淆）
    await expect(page.locator('.vv-tree-node-badge')).toHaveCount(1);

    const badge = page.locator('.vv-tree-node-badge');
    await expect(badge).toBeVisible();
    // 被量的是**节点级**徽标（挂在 sub 行的 li 内、与该行 .vv-tree-name 同 li）——
    // 防误量到别的元素（源级徽标 class 不同，此处再钉一层归属关系）
    const inSubLi = await badge.evaluate((el) => {
      const li = el.closest('li');
      if (li === null) return false;
      return Array.from(li.querySelectorAll('.vv-tree-name')).some(
        (n) => (n.textContent ?? '').trim() === 'sub'
      );
    });
    expect(inSubLi).toBe(true);

    // 触控目标 ≥24×24（WCAG 2.2 AA 2.5.8 底线，设计系统 §6.4「指针环境 ≥24px」）：
    // 渲染盒双读——boundingBox（渲染盒：声明值对但被外层样式压扁同样要红）+
    // toHaveCSS（声明值）。**尺寸回退可翻红**：节点级徽标此前只断言字形/aria
    // （对尺寸完全不敏感）→ 钮盒回退到 16×16 不会让任何用例翻红，本用例补上该护栏。
    // 声明值口径说明（**按源码实际写法断言**）：TreeNodeRow.svelte:228-245 的
    // .vv-tree-node-badge 用的是**固定 `width: 24px; height: 24px`**（非 min-* 写法，
    // 与源级 .vv-tree-src-badge 同构）→ 未声明的 min-width/min-height 计算值恒为
    // 'auto'，断言 '24px' 必假红；固定宽高 ≥24px 不弱于 min-* 下限，故按实际声明
    // 形态断言 width/height（视觉环仍 16px，由 ::before 承担——钮盒 24px 不变视觉）。
    const box = await badge.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(24);
    expect(box!.height).toBeGreaterThanOrEqual(24);
    await expect(badge).toHaveCSS('width', '24px');
    await expect(badge).toHaveCSS('height', '24px');
    await closeDrawerIfOpened(page, drawer);
  });

  test('TSE-09：同源两个子目录各自失败 → 两枚节点徽标并存互不覆盖；其一恢复不影响另一（615e150 复合键 path 段隔离）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    // 双子目录 prefix 分流 mock（TSE-07 prefix 分流形态的扩展：两个子目录各自独立
    // 开关 + 各自独立的失败体）。**失败体不同是「互不覆盖」的内容级判据**：若实现
    // 按单键覆盖（同 store 同一键），两枚徽标的详情会显示同一条 message（后写覆盖
    // 先写）——「两枚并存 + 内容各归其主」合起来才钉死「按 path 分键」。
    let subAFails = true;
    const mock: S3Mock = {
      list: (_n, url) => {
        const prefix = new URL(url).searchParams.get('prefix') ?? '';
        if (prefix === 'subA/') {
          return subAFails ? { status: 500, body: 'boom-subA' } : { status: 200, body: SUB_A_LIST_XML };
        }
        if (prefix === 'subB/') return { status: 500, body: 'boom-subB' };
        return { status: 200, body: S3_LIST_TWO_SUBS_XML };
      },
      files: {},
      listUrls: [],
      getUrls: []
    };
    await installStatusRecorder(page);
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);

    // 正向基线先立：根清单成功 → 根条目可列（两个子目录行都在场）+ 源级零徽标
    // （失败面只在子目录；源级徽标零计数是「node 留痕不上溢源级」的判据面）
    await expectTreeRow(page, 'a.txt');
    await expectTreeRow(page, 'subA');
    await expectTreeRow(page, 'subB');
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL)).toBe(0);
    await expect.poll(() => nodeBadgeCount(page)).toBe(0);

    // 依次展开两个子目录 → 各自 list 500 → 两条节点级留痕（复合键 path 段 = 'subA' /
    // 'subB'，与源级 path='' 分域）
    const drawer = await openDrawerIfNarrow(page);
    await treeRow(page, 'subA').click();
    await expect.poll(() => nodeBadgeCountInRow(page, 'subA'), { timeout: 20_000 }).toBe(1);
    // 双写之「刚刚发生」面：subA 的失败提示在状态栏历史里（录制器读历史，不赌瞬时可见；
    // 紧跟其后断言 → 状态栏文本尚未被 subB 的提示顶掉）
    await expectStatusSeen(page, 'boom-subA');
    await treeRow(page, 'subB').click();
    await expect.poll(() => nodeBadgeCountInRow(page, 'subB'), { timeout: 20_000 }).toBe(1);
    await expectStatusSeen(page, 'boom-subB');

    // 判别点①：两枚节点徽标**同时在场**（全树恰 2 枚）——单键覆盖实现下这里只会有 1 枚
    await expect(page.locator('.vv-tree-node-badge')).toHaveCount(2);
    // 判别点②：两枚徽标各自落在**自己的节点行**内（行级作用域，不混行），且各自的
    // 详情 id 带自己的 path 段且互不相同（复合键 path 段的 DOM 投影：同键实现下
    // 两枚的 aria-controls 会指向同一个 id）
    const owners = await nodeBadgeOwners(page);
    expect(owners.map((o) => o.name).sort()).toEqual(['subA', 'subB']);
    const controlsByName = new Map(owners.map((o) => [o.name, o.controls]));
    expect(controlsByName.get('subA') ?? '').toMatch(/:subA$/);
    expect(controlsByName.get('subB') ?? '').toMatch(/:subB$/);
    expect(controlsByName.get('subA')).not.toBe(controlsByName.get('subB'));
    // 判别点③：两条留痕的**内容**互不相同——subA 详情载自己的失败体，subB 详情载
    // 自己的（若共用一键，两边会显示同一条 message → 本断言翻红）
    const badgeA = nodeBadgeOfPath(page, 'subA');
    const badgeB = nodeBadgeOfPath(page, 'subB');
    await expect(badgeA).toHaveAttribute('aria-label', /subA/);
    await expect(badgeB).toHaveAttribute('aria-label', /subB/);
    await badgeA.click();
    await expect(nodeDetailOfPath(page, 'subA')).toBeVisible({ timeout: 20_000 });
    await expect(nodeDetailOfPath(page, 'subA')).toContainText('boom-subA');
    await expect(nodeDetailOfPath(page, 'subA')).not.toContainText('boom-subB');
    await badgeB.click();
    await expect(nodeDetailOfPath(page, 'subB')).toBeVisible({ timeout: 20_000 });
    await expect(nodeDetailOfPath(page, 'subB')).toContainText('boom-subB');
    await expect(nodeDetailOfPath(page, 'subB')).not.toContainText('boom-subA');
    await closeDrawerIfOpened(page, drawer);

    // —— 恢复段：只把 subA 的 mock 切回 200 → 重新展开 subA → 其留痕被清 ——
    subAFails = false;
    const subAUrls = () =>
      mock.listUrls.filter((u) => new URL(u).searchParams.get('prefix') === 'subA/').length;
    const before = subAUrls();
    const drawer2 = await openDrawerIfNarrow(page);
    await treeRow(page, 'subA').click();
    // 正向基线：subA 真重列成功（子树可列 + 请求真重发）——不是「徽标恰好消失」的假象
    await expectTreeRow(page, 'innerA.txt');
    await expect.poll(subAUrls).toBe(before + 1);
    // subA 留痕已清（行内零徽标）· subB 留痕不受牵连（行内仍恰一枚）——「一个节点的
    // 恢复不影响另一个节点的留痕」正是按 path 分键的语义面
    await expect.poll(() => nodeBadgeCountInRow(page, 'subA'), { timeout: 20_000 }).toBe(0);
    await expect.poll(() => nodeBadgeCountInRow(page, 'subB'), { timeout: 20_000 }).toBe(1);
    await expect(page.locator('.vv-tree-node-badge')).toHaveCount(1);
    // 残留的那一枚仍是 subB 的（归属不漂移）
    const ownersAfter = await nodeBadgeOwners(page);
    expect(ownersAfter.map((o) => o.name)).toEqual(['subB']);
    // 负断言：树源行徽标计数 0（node 留痕不上溢源级——源级 path='' 与节点级 path 分域）
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL)).toBe(0);
    await expect(page.locator('.vv-tree-src-badge')).toHaveCount(0);
    await closeDrawerIfOpened(page, drawer2);
  });

  test('TSE-08：重试失败 → 详情自动重开显新留痕 message；显式关闭后再重试失败仍自动重开（C5）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);
    await openMountInTree(page);
    await expect.poll(() => badgeCountInSource(page, MOUNT_LABEL), { timeout: 20_000 }).toBe(1);

    const drawer = await openDrawerIfNarrow(page);
    const badge = page.locator('.vv-tree-src-badge');
    const detail = page.locator('.vv-error-card--inline');
    await badge.click();
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(detail).toContainText('HTTP 500');

    // —— C5 点①：点重试 → 失败（留痕覆盖、at 换新）→ 详情自动重开显**新** message ——
    mock.list = () => ({ status: 502, body: 'retry-boom' });
    const before1 = mock.listUrls.length;
    await detail.locator('.vv-error-action', { hasText: '重试' }).click();
    // 请求真重发（refreshPaths 通道整树重建，不是缓存假象）
    await expect.poll(() => mock.listUrls.length).toBe(before1 + 1);
    // 详情自动重开（现实现：detailOpen 记旧留痕时刻、at 换新对不上 → 详情保持
    // 关闭——本断言先红即 C5 缺口的直接证据；整树重建不关抽屉，可见性口径成立）
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    // 显示的是**新**留痕内容（message 随失败轮次换：502/retry-boom ≠ 500/boom——
    // 「自动重开」非恒真：开着的若是旧留痕内容同样翻红）
    await expect(detail).toContainText('HTTP 502');
    await expect(detail).toContainText('retry-boom');

    // —— C5 点②：显式关闭 → 再重试失败 → 仍自动重开（跟随最新失败）——
    await badge.click();
    await expect(detail).toHaveCount(0);
    // 重试钮只存在于详情块内 → 徽标重开详情以达重试入口（显式关闭不抑制后续
    // 重试失败的自动重开——「跟随最新失败」裁决钉死面）
    await badge.click();
    await expect(detail).toBeVisible({ timeout: 20_000 });
    mock.list = () => ({ status: 503, body: 'third-boom' });
    const before2 = mock.listUrls.length;
    await detail.locator('.vv-error-action', { hasText: '重试' }).click();
    await expect.poll(() => mock.listUrls.length).toBe(before2 + 1);
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(detail).toContainText('HTTP 503');
    await expect(detail).toContainText('third-boom');
    await closeDrawerIfOpened(page, drawer);
  });

  test('TSE-05：挂载行「测试」失败 → 状态列 error 态；关闭面板再打开，状态列仍在（常驻）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);

    // 行内「测试」→ 探测失败 → 状态列落 error 态（探测只由用户点「测试」触发，
    // 无自动探测——「常驻」判据的前置步骤必须先点一次测试）
    await mountRow(page, MOUNT_LABEL).getByRole('button', { name: '测试', exact: true }).click();
    const state = mountRow(page, MOUNT_LABEL).locator('.vv-mm-state');
    await expect(state).toHaveAttribute('data-state', 'error', { timeout: 20_000 });
    await expect(mountRow(page, MOUNT_LABEL).locator('.vv-mm-state-badge')).toHaveText('测试失败');
    // 触控目标 ≥24px（WCAG 2.2 AA 2.5.8 底线，设计系统 §6.4）：挂载行状态徽标
    // min-height 24px（实测高 ~22.4px → 24）。**尺寸回退可翻红**：本域此前只断言
    // 徽标文案，对高度完全不敏感 → 该升档产品变更零断言承载。
    const mmBadge = mountRow(page, MOUNT_LABEL).locator('.vv-mm-state-badge');
    await expect(mmBadge).toBeVisible();
    const mmBox = await mmBadge.boundingBox();
    expect(mmBox).not.toBeNull();
    expect(mmBox!.height).toBeGreaterThanOrEqual(24);
    expect(mmBox!.width).toBeGreaterThanOrEqual(24);

    // 关闭面板再打开：状态列仍在（常驻判据 = 持久化 vs 组件内存的分野）
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await openMountsPanel(page);
    const reopened = mountRow(page, MOUNT_LABEL);
    await expect(reopened.locator('.vv-mm-state')).toHaveAttribute('data-state', 'error', {
      timeout: 20_000
    });
    await expect(reopened.locator('.vv-mm-state-badge')).toHaveText('测试失败');
    // 会话内回显面（组件内存 rowProbes）已随面板关闭消失——状态列仍在即证明
    // 常驻来自记录面落盘（lastProbe），不是组件内存
    await expect(reopened.locator('.vv-mm-probe')).toHaveCount(0);
  });

  /**
   * TSE-15：挂载行「一次成功探测即复位」——失败探测后探测成功 → 状态列回落
   *
   * 链路（源码核实）：apps/web/src/lib/mountsManager.ts:515-518 —— 状态派生读
   * `record.lastProbe`：`lastProbe?.ok === false` → `{ code: 'error' }`，
   * 否则（缺省=从未探测 / ok=true=最近一次成功）→ `{ code: 'direct' }`。
   * 即**一次成功探测即复位**，不留陈旧 error 态。
   *
   * 与 TSE-05（失败探测后常驻）互补：TSE-05 钉「失败态常驻」，本条钉「成功探测
   * 把它复位」——复位逻辑此前只由 mountsManager.test.ts 单测承担（黑盒零覆盖）。
   *
   * 载体：直连 S3 挂载；mock 的 list 响应按「前 N 次失败、之后成功」切形态
   * （mock 的 list 回调带请求序号 n —— 场景内切失败/成功形态即靠它）。
   */
  test('TSE-15：挂载行一次成功探测即复位——失败探测 → 探测成功 → 状态列回落 direct 态、徽标消失', async ({
    page
  }) => {
    test.setTimeout(90_000);
    // mock：第一次 list（探测）恒 500 → 探测失败；其后成功
    const mock: S3Mock = {
      list: (n) =>
        n <= 1
          ? { status: 500, body: 'boom' }
          : { status: 200, body: '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>' },
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    // 建挂载（面板在位）
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillDirectForm(page, {
      label: MOUNT_LABEL,
      endpoint: `http://127.0.0.1:${MOCK_PORT}`,
      bucket: 'bkt',
      username: 'AK',
      secret: 'SK'
    });
    await saveForm(page);
    await expect(mountRow(page, MOUNT_LABEL)).toBeVisible();

    // ① 探测失败 → 状态列 error 态 + 徽标在场（防空断言）
    await mountRow(page, MOUNT_LABEL).getByRole('button', { name: '测试', exact: true }).click();
    const state = mountRow(page, MOUNT_LABEL).locator('.vv-mm-state');
    await expect(state).toHaveAttribute('data-state', 'error', { timeout: 20_000 });
    await expect(mountRow(page, MOUNT_LABEL).locator('.vv-mm-state-badge')).toHaveText('测试失败');

    // ② 再探测一次（此时 mock 已切成功形态）→ 状态列复位 direct 态
    await mountRow(page, MOUNT_LABEL).getByRole('button', { name: '测试', exact: true }).click();
    await expect(state).toHaveAttribute('data-state', 'direct', { timeout: 20_000 });

    // ③ 状态徽标消失（error 态专属徽标不再渲染）
    await expect(mountRow(page, MOUNT_LABEL).locator('.vv-mm-state-badge')).toHaveCount(0);

    // ④ 负断言：面板内不留陈旧 error 态行
    await expect(page.locator('.vv-mm-state[data-state="error"]')).toHaveCount(0);
  });

  /**
   * MMX-20：挂载行行内详情块（探测失败留痕）+「复制详情」钮反馈链
   *
   * 链路（源码核实）：apps/web/src/lib/MountsManager.svelte:741-748（error 态渲染
   *   `.vv-mm-state-badge` 按钮——可见文本「测试失败」+ aria-label「挂载「{label}」测试失败，
   *   点击查看详情」+ aria-expanded/aria-controls）、:771-787（行内详情块
   *   `.vv-error-card--inline`，id = `vv-mm-probe-detail-<recordId>`，落在 `.vv-mm-item`
   *   内；详情文案走目录键 `mounts.probe.failedDetail` =「挂载「{label}」最近一次测试失败：
   *   {message}」；actions 段恰一个「复制详情」钮）、:399-403（展开判据记**留痕时刻**
   *   at——挂载级与树源级「新的失败留痕自动重开」刻意分歧，MMX-21 覆盖）、:435-447
   *   （复制反馈链：`copyText` → 文案改「已复制」/「复制失败」→ 1.5s 后复原）。
   *
   * 与 TSE-05 的分工：TSE-05 钉「状态列常驻」（面板关再开仍在）；本条钉「点开状态徽标
   *   之后的行内详情块本体」——TSE-05 从未点开状态徽标，挂载级详情块面此前零 e2e 覆盖
   *   （与树源级 TSE-02/TSE-03 是**不同目录键、不同 DOM 宿主、不同 id 段**）。
   *
   * 失败体与错误 message 的来源：探测走 S3 list（`probeRecord` → `probeWith` →
   *   `store.listChildren('')` → `ensureOk(res,'S3')` → 有码错误 `s3.http-failed`）→
   *   `codedMessageOf` 求值 `errors.s3.http-failed` =「S3请求失败: HTTP 500{detail}」，
   *   detail = 错误体采样（「 boom」）→ 落盘 `lastProbe.message` → 详情块 `{message}` 槽。
   *   故详情块全文 =「挂载「失败桶」最近一次测试失败：S3请求失败: HTTP 500 boom」。
   */
  test('MMX-20：挂载行行内详情块（探测失败留痕）+「复制详情」钮反馈链', async ({ page }) => {
    test.setTimeout(60_000);
    const mock: S3Mock = {
      list: () => ({ status: 500, body: 'boom' }),
      files: {},
      listUrls: [],
      getUrls: []
    };
    await mockS3(page, MOCK_PORT, mock);
    await waitAppMounted(page);

    await createFailingMount(page);

    // ① 正向基线（防空断言的锚）：点「测试」→ 探测失败 → 状态列 error 态 + 徽标「测试失败」
    const row = mountRow(page, MOUNT_LABEL);
    await row.getByRole('button', { name: '测试', exact: true }).click();
    await expect(row.locator('.vv-mm-state')).toHaveAttribute('data-state', 'error', { timeout: 20_000 });
    const badge = row.locator('.vv-mm-state-badge');
    await expect(badge).toHaveText('测试失败');
    // 展开触发钮三通道（与树源级同构）：可读名称含挂载名 + 默认收起态
    await expect(badge).toHaveAttribute('aria-label', new RegExp(MOUNT_LABEL));
    await expect(badge).toHaveAttribute('aria-expanded', 'false');

    // ② 点状态徽标 → 行内详情块展开（错误卡 inline 变体）
    await badge.click();
    const detail = row.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    // 详情块是**挂载行 .vv-mm-item 的后代**（行内展开，不浮层化、不移出宿主行）——
    // 且与状态徽标同宿主行（`closest('.vv-mm-item')` 内含 `.vv-mm-state-badge`）
    const hostOk = await detail.evaluate((el) => {
      const host = el.closest('.vv-mm-item');
      return host !== null && host.querySelector('.vv-mm-state-badge') !== null;
    });
    expect(hostOk).toBe(true);
    // 徽标 aria-controls 指向详情块 id；id 形态钉死（`vv-mm-probe-detail-<recordId>` 段与
    // 树源级 `vv-tree-src-detail-` / 节点级 `vv-tree-node-detail-` 三段互不撞）
    const controls = await badge.getAttribute('aria-controls');
    const detailId = await detail.getAttribute('id');
    expect(detailId).not.toBeNull();
    expect(detailId!.startsWith('vv-mm-probe-detail-')).toBe(true);
    expect(controls).toBe(detailId);

    // ③ 详情块文本含句式与失败 message 原文（探测失败体逐字节上屏）
    await expect(detail).toContainText('最近一次测试失败');
    await expect(detail).toContainText(MOUNT_LABEL);
    await expect(detail).toContainText('HTTP 500');
    await expect(detail).toContainText('boom');

    // ④ 「复制详情」钮 → 文案变「已复制」→ 1.5s 后复原为「复制详情」
    // 动作钮按**类锚**定位（文案过滤定位会在反馈态失配：'复制详情' → '已复制'）；
    // 挂载级详情块恰一个动作钮（无「重试」——挂载级的重试通道是行内「测试」钮）
    await expect(detail.locator('.vv-error-action')).toHaveCount(1);
    const copyBtn = detail.locator('.vv-error-action').first();
    await expect(copyBtn).toHaveText('复制详情');
    // 成功路径：hook clipboard.writeText（不依赖浏览器权限授予状态）
    await installClipboardSpy(page);
    await copyBtn.click();
    await expect(copyBtn).toHaveText('已复制');
    // 复制落点 = 挂载级详情文案（含句式 + 挂载名 + 失败 message 原文）
    const copied = await copiedTexts(page);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain('最近一次测试失败');
    expect(copied[0]).toContain(MOUNT_LABEL);
    expect(copied[0]).toContain('boom');
    // 1.5s 后复原（反馈态不留常驻「已复制」）——用 expect 重试表达，不写死 sleep
    await expect(copyBtn).toHaveText('复制详情', { timeout: 10_000 });

    // ⑤ 负断言：详情块不含裸码形态（目录键形态 / 有码错误码本体）+ 无未填槽位
    await expect(detail).not.toContainText('mounts.probe.');
    await expect(detail).not.toContainText('s3.http-failed');
    await expect(detail).not.toContainText('{message}');
    await expect(detail).not.toContainText('{label}');
  });
});
