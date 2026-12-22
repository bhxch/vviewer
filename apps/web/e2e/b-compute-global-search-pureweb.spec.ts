import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * compute-global-search 域 · 纯前端档补缺（docs/e2e/compute-global-search.md
 * CMP-10/11 与 BUG-11 验收行为）：静态服务器（vite preview :4173，默认配置）
 * 提供页面、全程零 /api/ 请求；本地文件夹经调试钩子 window.__vvOpenDirImpl
 * 注入（与真实 input change 同路径，域文档 4.3 边界 10 的复核口径）。
 *
 * 覆盖：
 * - CMP-10：本地文件夹搜索按文件分组；>2MB 文件与二进制扩展名被过滤（二者均含
 *   关键词但不进结果，证明过滤生效而非无命中）
 * - CMP-11/BUG-11：2050 文件触达 2000 文件扫描上限——截断提示止点正确（第 2000
 *   个文件的命中在列、第 2001 个含关键词文件缺席）；终态出现「建议改用服务器模式」
 *   引导（SERVER_SEARCH_HINT，BUG-11 修复主体）；新一轮搜索进度阶段不携带上轮遗留
 *   的「已达上限」字样（BUG-11 验收 3）
 * - CMP-13：非法正则（'['）→ 状态行上屏 errors.search.invalid-regex 的 zh 译文
 *   「无效正则表达式: [」——码上行后接翻译缝（codedMessageOf）的黑盒护栏；与
 *   「无结果」互斥、且不落裸码字面
 * - CMP-14（D5/C-F10 excludedPatterns 三入口统一，2026-12-22 残余收口 spec §6.1）：
 *   设置中心加入 node_modules 与 *.log 后三入口一致——文件树隐藏（目录整棵子树）、
 *   QuickOpen 不列、本地全局搜索无命中（三者共用 excludeMatch 单一事实源）；正向
 *   基线先行（排除前三入口全部命中），取消排除恢复、reload 后排除持久
 * - CMP-16（D6/C-F7 挂载根降级横幅，2026-12-22 残余收口 spec §6.1）：s3 直连挂载根
 *   （IndexedDB 记录 + 快照恢复链）参与全局搜索——「该根不可服务端搜索」横幅
 *   （search.mountDegradedHint）zh/en 目录值逐字节、零远端 /api/ 请求（挂载根
 *   不白发注定失败的远端搜索）、本地补扫仍出命中、无错误卡
 * - CMP-17（S-C2 补锚，2026-12-22 残余收口批）：Aa/`.*` 开关的 UI 实匹配（大小写
 *   敏感 4→2、正则 4→字面量 0 的语义分叉）+ 多根归属（两来源同名路径不并组、
 *   打开各归各源）；挂载根降级提示腿由 CMP-16 承接不重复
 */

/** 页内构造 File（带 webkitRelativePath）经 __vvOpenDirImpl 注入（同 b-app-shell-sources 通道） */
async function injectDir(page: Page, label: string, build: string): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate(
    ({ label, build }) => {
      const make = (name: string, content: string | Uint8Array): File => {
        const f = new File([content as unknown as BlobPart], name, { type: 'text/plain' });
        Object.defineProperty(f, 'webkitRelativePath', { value: `${label}/${name}` });
        return f;
      };
      const files = new Function('make', `return [${build}];`)(make) as File[];
      (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
    },
    { label, build }
  );
}

async function openGlobalSearch(page: Page, query: string): Promise<void> {
  await page.keyboard.press('Control+Shift+F');
  await expect(page.locator('.vv-gsearch')).toBeVisible();
  await page.getByLabel('全局搜索内容').fill(query);
}

/** 设置中心「搜索与排除」逐条加入排除 pattern 并应用落盘（CMP-14 三入口一致共用） */
async function addExclusions(page: Page, patterns: string[]): Promise<void> {
  await openSettings(page);
  await gotoGroup(page, '搜索与排除');
  const addInput = page.getByLabel('添加排除规则');
  for (const p of patterns) {
    await addInput.fill(p);
    await page.getByRole('button', { name: '添加', exact: true }).click();
  }
  await applySettings(page);
  await closeSettings(page);
}

/** 设置中心逐条删除排除 pattern 并应用落盘（CMP-14「取消后恢复」共用） */
async function removeExclusions(page: Page, patterns: string[]): Promise<void> {
  await openSettings(page);
  await gotoGroup(page, '搜索与排除');
  for (const p of patterns) {
    await page.getByRole('button', { name: `删除排除规则 ${p}` }).click();
  }
  await applySettings(page);
  await closeSettings(page);
}

// ---------- CMP-16 挂载根装置（自备副本——spec 间不得互相 import） ----------

/** 直连挂载跨源 mock 的 CORS 响应头（SigV4 带 authorization/x-amz-* 头 → 预检放行；
 * b-mounts-direct-stores CORS_HEADERS 的最小自备副本）。 */
const M_CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,x-amz-content-sha256,x-amz-date',
  'access-control-allow-methods': 'GET,OPTIONS'
};

/** FNV-1a hash8（core singleFile.ts 同算法镜像——b-mounts-manager MM-08 同款）：
 * s3direct storeId = 记录 id（身份串不含凭据与 label），快照 storeId 须与直连工厂
 * 精确闭环（身份串 ['s3', endpoint, bucket, prefix, pathStyle 形态].join('\u{1f}')）。 */
function hash8(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * S3 直连挂载 mock（ListObjectsV2 + 对象 GET；按端口匹配——MMX mockS3 的前缀感知
 * 最小自备副本）。list 响应按 prefix 参数从 files 派生（delimiter=/ 语义：顶层
 * key 进 Contents、子目录进 CommonPrefixes——嵌套 key 会被直连 store 越层防御丢弃）；
 * 对象 GET 按 pathname 尾段分发；未命中兜底 404（防读错 key 拿空串的静默假绿）。
 * listUrls/getUrls 采集供「本地补扫确实触达 mock」正向证明（零 /api/ 断言的防空转）。
 */
async function mockDirectS3(
  page: Page,
  port: string,
  files: Record<string, string>,
  listUrls: string[],
  getUrls: string[]
): Promise<void> {
  await page.route(
    (url) => url.port === port,
    (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        return void route.fulfill({ status: 200, headers: M_CORS, body: '' });
      }
      const u = new URL(req.url());
      if (req.method() === 'GET' && u.search.includes('list-type=2')) {
        listUrls.push(req.url());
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
        const body =
          `<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>` +
          `${contents.join('')}${prefixes.join('')}</ListBucketResult>`;
        return void route.fulfill({
          status: 200,
          headers: { ...M_CORS, 'content-type': 'application/xml' },
          body
        });
      }
      getUrls.push(req.url());
      const path = u.pathname;
      for (const [key, body] of Object.entries(files)) {
        if (path.endsWith(`/${key}`)) {
          return void route.fulfill({ status: 200, headers: M_CORS, body });
        }
      }
      return void route.fulfill({ status: 404, headers: M_CORS, body: 'not found' });
    }
  );
}

/**
 * IndexedDB 直写直连挂载记录 + workspace 快照（b-mounts-manager MM-08 恢复链装置
 * 的最小自备副本）：reload 后 AppShell 按 storeId 查记录重建直连 store，目录 tab
 * （path===''）使来源进入 FileTree/全局搜索 sources。onupgradeneeded 五 store 幂等
 * 补建（免版本 open——产品建库是异步的，evaluate 先到时防空库 NotFoundError）。
 */
async function seedDirectMountWorkspace(
  page: Page,
  rec: Record<string, unknown>,
  snap: Record<string, unknown>
): Promise<void> {
  await page.evaluate(async ({ rec, snap }) => {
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
    const put = (store: string, value: unknown, key: string): Promise<void> =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(value, key);
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      });
    await put('mounts', rec, (rec as { id: string }).id);
    await put('kv', snap, 'workspaces');
    db.close();
  }, { rec, snap });
}

test('CMP-10：本地文件夹搜索按文件分组，>2MB 与二进制文件被过滤不进搜索（全程零 /api/ 请求）', async ({
  page
}) => {
  test.setTimeout(120_000);
  const apiRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) apiRequests.push(r.url());
  });

  await page.goto('/');
  // 4 件均含 needle：2 个小文本应命中，>2MB 的 .js 与二进制 .bin 必须被过滤
  await injectDir(
    page,
    'cgweb',
    `
    make('small-a.txt', 'needle one\\nplain\\nneedle two\\n'),
    make('small-b.txt', 'needle three\\n'),
    make('big.js', 'const pad = 1;\\n'.repeat(150000) + 'needle in big\\n'),
    make('data.bin', new Uint8Array([0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65, 0x00, 0x01, 0xff]))
    `
  );
  await expect(page.locator('.vv-tree-row', { hasText: 'small-a.txt' })).toBeVisible({ timeout: 10_000 });

  await openGlobalSearch(page, 'needle');
  const status = page.locator('.vv-gsearch-status');
  await expect(status).toContainText('3 个命中', { timeout: 30_000 });

  // 按文件分组：仅两个小文本；>2MB 与二进制件（含关键词）不在分组中
  const groups = page.locator('.vv-gsearch-file-path');
  await expect(groups.filter({ hasText: 'small-a.txt' })).toHaveCount(1);
  await expect(groups.filter({ hasText: 'small-b.txt' })).toHaveCount(1);
  await expect(groups).toHaveCount(2);
  await expect(page.locator('.vv-gsearch-file-path', { hasText: 'big.js' })).toHaveCount(0);
  await expect(page.locator('.vv-gsearch-file-path', { hasText: 'data.bin' })).toHaveCount(0);

  expect(apiRequests).toEqual([]); // 纯前端判定：全程零 /api/ 请求
});

test('CMP-11/BUG-11：2050 文件触达 2000 上限——止点正确、出现服务器模式引导、进度阶段无遗留截断字样', async ({
  page
}) => {
  test.setTimeout(240_000);
  await page.goto('/');

  // bulk2/：2050 个文件，bulk-0050 起每逢 50 含 bulkword（41 个）；第 2001 个含关键词
  // 文件为 bulk-2050.txt，用于验证截断止点（恰止于第 2000 个文件）
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate(() => {
    const files: File[] = [];
    for (let i = 1; i <= 2050; i++) {
      const name = `bulk-${String(i).padStart(4, '0')}.txt`;
      const content = i % 50 === 0 ? 'bulkword here\n' : 'filler text\n';
      const f = new File([content], name, { type: 'text/plain' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `bulk2/${name}` });
      files.push(f);
    }
    (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
  });
  await expect(page.locator('.vv-tree-row', { hasText: 'bulk-0001.txt' })).toBeVisible({ timeout: 10_000 });

  // ① 首轮搜索至终态：40 个命中（恰止于第 2000 个文件）+ 截断提示 + 服务器模式引导
  await openGlobalSearch(page, 'bulkword');
  const status = page.locator('.vv-gsearch-status');
  await expect(status).toContainText('40 个命中（结果不完整，已达上限）', { timeout: 60_000 });
  await expect(page.locator('.vv-gsearch-hint')).toContainText('建议在标签栏连接服务器', { timeout: 5_000 });

  const groups = page.locator('.vv-gsearch-file-path');
  await expect(groups.filter({ hasText: 'bulk-2000.txt' })).toHaveCount(1); // 第 2000 个文件的命中在列
  await expect(groups.filter({ hasText: 'bulk-2050.txt' })).toHaveCount(0); // 第 2001 个含关键词文件缺席

  // ② BUG-11 验收 3：新一轮搜索的进度阶段（「已扫描 N 个文件…」）不得携带上轮遗留
  //    的「（结果不完整，已达上限）」。2050 个小文件扫描窗口仅百毫秒级——在页内装
  //    5ms 间隔采样器（避免 evaluate 往返漏采），换无命中查询保持全程扫描宽度
  await page.evaluate(() => {
    const w = window as unknown as { __vvStatusSamples?: string[]; __vvStatusTimer?: ReturnType<typeof setInterval> };
    w.__vvStatusSamples = [];
    w.__vvStatusTimer = setInterval(() => {
      const text = document.querySelector('.vv-gsearch-status')?.textContent ?? '';
      if (text !== '') w.__vvStatusSamples!.push(text);
    }, 5);
  });
  await page.getByLabel('全局搜索内容').fill('zzz-no-such-hit');
  await expect(status).toContainText('无结果（结果不完整，已达上限）', { timeout: 60_000 });
  const progressSamples = await page.evaluate(() => {
    const w = window as unknown as { __vvStatusSamples?: string[]; __vvStatusTimer?: ReturnType<typeof setInterval> };
    clearInterval(w.__vvStatusTimer);
    return (w.__vvStatusSamples ?? []).filter((t) => t.includes('已扫描'));
  });
  expect(progressSamples.length).toBeGreaterThan(0); // 进度阶段被采样到
  for (const sample of progressSamples) {
    expect(sample).not.toContain('已达上限'); // 修复前：进度阶段即携带上轮截断遗留
  }
  // 第二轮终态：无结果但同样触达上限 → 截断提示与引导均在
  await expect(status).toContainText('无结果（结果不完整，已达上限）');
  await expect(page.locator('.vv-gsearch-hint')).toContainText('建议在标签栏连接服务器');
});

test('CMP-13：全局搜索非法正则 → errors.search.invalid-regex 有码译文上屏（zh 逐字节）', async ({
  page
}) => {
  test.setTimeout(120_000);
  await page.goto('/');

  // 夹具：含 .txt 的本地文件夹。非法正则只在 grepStoreLocal 扫到文件行时才触发
  // matchRanges 的 RegExp 构造失败（无文本文件则不进该分支，故必须给到内容文件）；
  // 关键词取本用例专属串，避免与其它用例的残留语料串扰命中计数
  await injectDir(
    page,
    'cgre',
    `
    make('regex-a.txt', 'cgregexhit one\\nplain\\n')
    `
  );
  await expect(page.locator('.vv-tree-row', { hasText: 'regex-a.txt' })).toBeVisible({ timeout: 10_000 });

  // ① 正向基线（防空断言）：面板在场、状态行在场、合法查询能出结果
  await openGlobalSearch(page, 'cgregexhit');
  const status = page.locator('.vv-gsearch-status');
  await expect(status).toContainText('1 个命中', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(1);

  // ② 正则开关：按钮字面量 '.*' 为非翻译锚（locale 无关），aria-pressed 表开合态
  //    （GlobalSearchPanel.svelte:249-253）。大小写开关（Aa）同为 aria-pressed 按钮，
  //    故另断言其不受影响——两条合起来钉死「点的确是正则开关」
  const regexToggle = page.locator('.vv-gsearch-btn', { hasText: '.*' });
  const caseToggle = page.locator('.vv-gsearch-btn', { hasText: 'Aa' });
  await expect(regexToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'false');
  await regexToggle.click();
  await expect(regexToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'false');

  // ③ 非法正则 '[' → 码上行的 zh 译文上屏（catalogs/zh-CN/errors.ts:228 逐字节）
  await page.getByLabel('全局搜索内容').fill('[');
  await expect(status).toContainText('无效正则表达式: [', { timeout: 30_000 });

  // ④ 负断言：不得退化为「无结果」（search.noResults 的 zh 值）——两者互斥
  await expect(status).not.toContainText('无结果');
  // ⑤ 负断言：不得落裸码字面（码上行后未接翻译缝即为此形态——本用例钉的回归）
  await expect(status).not.toContainText('search.invalid-regex');
  // 附带：错误路径清空上轮结果（matches 归零 → 结果区不渲染），旧命中不留屏
  await expect(page.locator('.vv-gsearch-results')).toHaveCount(0);
});

test('CMP-14：excludedPatterns 三入口一致——树隐藏/QuickOpen 不列/本地搜索无命中；取消恢复、reload 持久', async ({
  page
}) => {
  test.setTimeout(180_000);
  await page.goto('/');

  // 夹具（嵌套 webkitRelativePath 注入）：keep.txt 命中；skip.log（log 在文本
  // 白名单内——排除生效前可扫）与 node_modules/inner.txt（目录子树）均含关键词，
  // 排除后三者全隐/全不命中，证明过滤生效而非语料本身无命中
  const fixture = `
    make('keep.txt', 'needle here\\n'),
    make('skip.log', 'needle in log\\n'),
    make('node_modules/inner.txt', 'needle deep\\n')
  `;
  await injectDir(page, 'cgex', fixture);

  // ① 正向基线（防空断言）：树三项在列（node_modules 子树展开可见 inner.txt）、
  //    QuickOpen 三行、本地搜索 3 命中/3 文件分组。树行点击经抽屉适配（mobile 档
  //    ≤900px 树收进左抽屉，关闭态下点击落空——drawer.ts 同款先例）
  const tree = page.locator('.vv-tree-row');
  await expect(tree.filter({ hasText: 'keep.txt' })).toBeVisible({ timeout: 10_000 });
  const drawer = await openDrawerIfNarrow(page);
  await tree.filter({ hasText: 'node_modules' }).click();
  await expect(tree.filter({ hasText: 'inner.txt' })).toBeVisible();
  await closeDrawerIfOpened(page, drawer); // 还内容区给 QuickOpen/搜索面板（桌面空操作）

  await page.keyboard.press('Control+p');
  await expect(page.locator('.vv-quickopen')).toBeVisible();
  const qrows = page.locator('.vv-quickopen-row');
  await expect(qrows).toHaveCount(3);
  await expect(qrows.filter({ hasText: 'inner.txt' })).toHaveCount(1);
  await page.keyboard.press('Escape');

  await openGlobalSearch(page, 'needle');
  const status = page.locator('.vv-gsearch-status');
  await expect(status).toContainText('3 个命中', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(3);
  await page.keyboard.press('Escape');

  // ② 设置中心加入排除 node_modules 与 *.log（应用落盘，settings.excludedPatterns）
  await addExclusions(page, ['node_modules', '*.log']);

  // ③ 三入口一致：树隐藏（排除规则入 treeKey → 整树重建，目录行整棵消失）、
  //    QuickOpen 只剩 keep.txt、本地搜索仅 keep.txt 命中
  await expect(tree.filter({ hasText: 'node_modules' })).toHaveCount(0);
  await expect(tree.filter({ hasText: 'skip.log' })).toHaveCount(0);
  await expect(tree.filter({ hasText: 'keep.txt' })).toBeVisible();

  await page.keyboard.press('Control+p');
  await expect(page.locator('.vv-quickopen')).toBeVisible();
  await expect(qrows).toHaveCount(1);
  await expect(qrows.filter({ hasText: 'keep.txt' })).toHaveCount(1);
  await page.keyboard.press('Escape');

  await openGlobalSearch(page, 'needle');
  await expect(status).toContainText('1 个命中', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-file-path', { hasText: 'keep.txt' })).toHaveCount(1);
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // ④ reload 持久：排除设置经 localStorage 存活整页重载——重载后重新注入同形
  //    目录（注入源为内存态，重载即失），树在持久化排除下只显 keep.txt、搜索同
  await page.reload();
  await injectDir(page, 'cgex', fixture);
  const tree2 = page.locator('.vv-tree-row');
  await expect(tree2.filter({ hasText: 'keep.txt' })).toBeVisible({ timeout: 10_000 });
  await expect(tree2.filter({ hasText: 'node_modules' })).toHaveCount(0);
  await expect(tree2.filter({ hasText: 'skip.log' })).toHaveCount(0);
  await openGlobalSearch(page, 'needle');
  await expect(status).toContainText('1 个命中', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // ⑤ 取消排除（逐条删除）→ 三入口恢复基线形态
  await removeExclusions(page, ['node_modules', '*.log']);
  await expect(tree2.filter({ hasText: 'node_modules' })).toBeVisible();
  await expect(tree2.filter({ hasText: 'skip.log' })).toBeVisible();
  await expect(tree2.filter({ hasText: 'keep.txt' })).toBeVisible();
  await openGlobalSearch(page, 'needle');
  await expect(status).toContainText('3 个命中', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(3);
});

test('CMP-16：挂载根全局搜索降级横幅（C-F7）——s3 直连挂载根零远端请求、本地补扫命中、zh/en 目录值', async ({
  page
}) => {
  test.setTimeout(180_000);
  const apiRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) apiRequests.push(r.url());
  });

  // 夹具：s3 直连挂载桶，根 + 子目录各一文件、共 3 行含专属关键词（子目录腿证明
  // 本地补扫确实递归了挂载根而非只扫顶层）。Size 由 mock 按实体字节数派生（ASCII
  // 逐字节等长——size 谎报会把读窗截在窗外，MM-06 截断实证同款纪律）。
  const mFiles: Record<string, string> = {
    'mroot-a.txt': 'mrootneedle alpha\nmrootneedle gamma\n',
    'sub/mroot-b.txt': 'filler line\nmrootneedle beta\n'
  };
  const listUrls: string[] = [];
  const getUrls: string[] = [];
  await mockDirectS3(page, '9161', mFiles, listUrls, getUrls);

  // 直连挂载记录 + workspace 快照（storeId = core s3DirectStoreId 同公式闭环）；
  // reload 走 MM-08 同款恢复链：AppShell 按记录重建直连 store，目录 tab 使来源入
  // 全局搜索 sources（s3direct: 前缀 → isMountRootStoreId 恒挂载根）
  const recId = `s3direct:${hash8(['s3', 'http://127.0.0.1:9161', 'bkt', '', 'path'].join('\u{1f}'))}`;
  await page.goto('/');
  await expect(page.locator('.vv-tabbar')).toBeVisible();
  await seedDirectMountWorkspace(
    page,
    {
      id: recId,
      kind: 'direct',
      backend: 's3',
      label: 'cgm挂载桶',
      endpoint: 'http://127.0.0.1:9161',
      bucket: 'bkt',
      prefix: '',
      username: 'AK',
      secret: 'SK',
      createdAt: 1700000000000
    },
    {
      activeId: 'w1',
      workspaces: [
        {
          id: 'w1',
          name: '默认',
          createdAt: 1700000000000,
          sources: [{ kind: 'direct', storeId: recId, storeLabel: 'cgm挂载桶' }],
          tabs: [
            {
              id: 't1',
              storeId: recId,
              storeLabel: 'cgm挂载桶',
              path: '',
              name: 'cgm挂载桶',
              kind: 'rename-only',
              scrollTop: 0,
              active: false
            }
          ],
          activeTabId: 't1'
        }
      ]
    }
  );
  await page.reload();

  // ① zh 腿（默认 locale）：恢复链就绪（树行在列）→ 挂载根搜索
  await expect(page.locator('.vv-tree-row', { hasText: 'mroot-a.txt' })).toBeVisible({ timeout: 20_000 });
  await openGlobalSearch(page, 'mrootneedle');
  const status = page.locator('.vv-gsearch-status');
  await expect(status).toContainText('3 个命中', { timeout: 30_000 });

  // ② 降级横幅：search.mountDegradedHint zh 目录值逐字节。本场景无截断（不触发
  //    serverSearchHint）、无 501 降级（degraded）、无服务端引擎徽标（未连接）——
  //    提示条唯一 → toHaveCount(1) 钉死断言的不是混入的其它 hint
  const hint = page.locator('.vv-gsearch-hint');
  await expect(hint).toHaveCount(1);
  await expect(hint).toHaveText('该根不可服务端搜索，已切换浏览器内搜索');

  // ③ 本地补扫命中仍出结果：两文件分组（根文件 + 子目录文件）
  const groups = page.locator('.vv-gsearch-file-path');
  await expect(groups).toHaveCount(2);
  await expect(groups.filter({ hasText: 'mroot-a.txt' })).toHaveCount(1);
  await expect(groups.filter({ hasText: 'sub/mroot-b.txt' })).toHaveCount(1);
  // 本地扫描确实触达 mock（根列表 + 子目录列表 ≥2 次、对象 GET 在场）——
  // 「零远端请求」的正向对照：不是「零扫描」的恒真假绿
  expect(listUrls.length).toBeGreaterThanOrEqual(2);
  expect(getUrls.some((u) => u.endsWith('/mroot-a.txt'))).toBe(true);

  // ④ 无错误卡 + 全程零 /api/ 请求（挂载根不白发注定失败的远端搜索——
  //    runGlobalSearch 对挂载根来源不进远端成员、走浏览器内本地扫描）
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(apiRequests).toEqual([]);
  await page.keyboard.press('Escape');

  // ⑤ en 腿：locale 切 en（settings localStorage 落盘——与设置中心 applySettings
  //    同键同形）→ reload 复用同一 IndexedDB 记录/快照走恢复链（MM-08 同款）；
  //    html[lang]=en 前置防「en 断言实际跑在 zh 下」的恒红假象
  await page.evaluate(() => {
    const raw = localStorage.getItem('vviewer:settings');
    const s: Record<string, unknown> = raw === null ? {} : (JSON.parse(raw) as Record<string, unknown>);
    s.locale = 'en';
    localStorage.setItem('vviewer:settings', JSON.stringify(s));
  });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.vv-tree-row', { hasText: 'mroot-a.txt' })).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Control+Shift+F');
  await expect(page.locator('.vv-gsearch')).toBeVisible();
  await page.locator('.vv-gsearch-input').fill('mrootneedle');
  await expect(status).toContainText('3 matches', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-hint')).toHaveCount(1);
  await expect(page.locator('.vv-gsearch-hint')).toHaveText(
    'This root cannot be searched server-side; switched to in-browser search'
  );
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(2);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(apiRequests).toEqual([]);
});

// ---------------------------------------------------------------- CMP-17（S-C2）

// S-C2 补锚（2026-12-22 残余收口批）：Aa/`.*` 的 UI 实匹配与多根归属——CMP-13 只锚
// 非法正则错误面、CMP-07（报告轮）只在服务器档记录过开关现象，两开关的真实过滤效果
// 与「不同来源同名路径不并组、打开各归各源」（GlobalSearchPanel rows/counts 键带
// storeId，T4 多源语义）此前零 UI e2e 锚。挂载根降级提示腿由 CMP-16 既有场景承接
// （zh/en 目录值逐字节），此处不重复布点。
test('CMP-17：全局搜索 Aa/.* 实匹配与多根归属——大小写/正则过滤真实生效，同名路径各归各源', async ({
  page
}) => {
  test.setTimeout(180_000);
  await page.goto('/');

  // 两来源（rootA 先注入）各一个同名 casefile.txt，四行语料两两对称：大写行 + 小写行。
  // 同名路径是归属判别的最锐形态——分组键带 storeId，不并组即多根归属成立。
  await injectDir(
    page,
    'cg17a',
    `
    make('casefile.txt', 'Cg17Needle upper\\ncg17needle lower\\n')
    `
  );
  await injectDir(
    page,
    'cg17b',
    `
    make('casefile.txt', 'Cg17Needle beta\\ncg17needle gamma\\n')
    `
  );
  await expect(page.locator('.vv-tree-row', { hasText: 'casefile.txt' }).first()).toBeVisible({
    timeout: 10_000
  });

  // ① 正向基线（Aa 关，大小写不敏感）：4 命中、2 分组（同名路径不并组 = 多根归属成立）
  await openGlobalSearch(page, 'cg17needle');
  const status = page.locator('.vv-gsearch-status');
  await expect(status).toContainText('4 个命中', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(2);
  await expect(page.locator('.vv-gsearch-file-path', { hasText: 'casefile.txt' })).toHaveCount(2);

  // ② Aa 实匹配（大小写敏感开）：仅小写行命中——4 → 2
  const caseToggle = page.locator('.vv-gsearch-btn', { hasText: 'Aa' });
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'false');
  await caseToggle.click();
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText('2 个命中', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-file-path')).toHaveCount(2); // 两根各余 1 行

  // ③ .* 实匹配（正则语义）：Aa 复位、开正则后 'cg17ne.dle' 按正则命中 4 行
  await caseToggle.click();
  await expect(caseToggle).toHaveAttribute('aria-pressed', 'false');
  const regexToggle = page.locator('.vv-gsearch-btn', { hasText: '.*' });
  await expect(regexToggle).toHaveAttribute('aria-pressed', 'false');
  await regexToggle.click();
  await expect(regexToggle).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('全局搜索内容').fill('cg17ne.dle');
  await expect(status).toContainText('4 个命中', { timeout: 30_000 });

  // ④ 正则关 = 字面量语义：同一查询无命中（点语义分叉被钉死，非法正则错误面 CMP-13 已锚）
  await regexToggle.click();
  await expect(regexToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('无结果', { timeout: 30_000 });
  await expect(page.locator('.vv-gsearch-results')).toHaveCount(0);

  // ⑤ 多根归属·打开面：恢复基线查询，两分组各点一条命中——内容各归各源
  //   （open() 按 m.storeId 定位来源；rootA 内容 'upper' / rootB 内容 'beta' 恰各一次）
  await page.getByLabel('全局搜索内容').fill('cg17needle');
  await expect(status).toContainText('4 个命中', { timeout: 30_000 });
  const rows = page.locator('.vv-gsearch-row');
  await expect(rows).toHaveCount(4);
  await rows.nth(0).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'casefile.txt' })).toBeVisible();
  const first = await page.locator('.vv-code-pre').innerText();
  await rows.nth(2).click();
  const second = await page.locator('.vv-code-pre').innerText();
  // 判别式归属（innerText 首行是行号 gutter，不能按行拆）——两次打开的内容恰各含
  // 一个根的专属标记串（upper=rootA / beta=rootB），交叉串扰即翻红
  const texts = [first, second];
  expect(texts.filter((t) => t.includes('Cg17Needle upper'))).toHaveLength(1);
  expect(texts.filter((t) => t.includes('Cg17Needle beta'))).toHaveLength(1);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});
