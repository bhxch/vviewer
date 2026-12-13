import { menuConnectServer, openMenu } from './tabbar-menu';
import { tabNamed } from './helpers';
import { test, expect, type Page } from '@playwright/test';
import { startFakeFileServer } from './fake-file-server';

/**
 * QuickOpen 多源扫描域（QO-01..05，docs/e2e/quickopen-multisource.md；富化第三轮）。
 * 多源 = workspace 多根来源扫描（quickOpen.ts 按源序串行 DFS、跨源全局 maxFiles=5000、
 * 排除规则跨源；结果行带「源名 / path」前缀、按 storeId 定位来源打开）。单测已全钉
 * （quickOpen.test.ts 双源拼接/跨源排除/maxFiles/空来源），本域补端到端：双源并存扫描
 * 拼接与源名前缀 / 按 storeId 打开落对来源 / 跨源排除规则 / 空来源态。maxFiles 上限
 * 由单测承载，e2e 不重复布点（spec §2 既有裁决）。
 *
 * QO-05 补**失败降级面**（BUG-27 单目录降级链的端到端侧）：直连族源（GitHub 直连
 * 挂载）列举失败 → 面板状态行透出 quickopen.status.partial（{count} 槽实数）+ 其
 * message 槽承载 quickopen.warn.listFailed 模板的**译文**（底层码 errors.git.* 经
 * quickOpen.ts 的 codedMessageOf 求值——裸码不上屏）。既有 QO-01..04 全是成功路径
 * （QO-04 锚空来源），直连族失败文案零覆盖。
 *
 * 装置：本地源走 __vvOpenDirImpl 注入（t-shell 同款）；remote 走共享单根假服务
 * fake-file-server（审计 R1 M-2 下沉，filetree-src-remove 同款）；直连族源走本文件
 * 内自备的 GitHub 限速 mock + 目录管理页挂载流（形态抄 b-git-direct-stores.spec.ts，
 * spec 之间不得互相 import，故域内副本在本文件内自备）。
 */

async function waitAppMounted(page: Page): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
}

async function openLocalDir(page: Page, files: Array<{ name: string; content: string }>, label: string): Promise<void> {
  await page.evaluate(({ list, label }) => {
    const fs = list.map(({ name, content }) => {
      const f = new File([content], name, { type: 'text/plain' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `${label}/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(fs);
  }, { list: files, label });
}

async function connectForm(page: Page, base: string): Promise<void> {
  await menuConnectServer(page);
  await page.getByLabel('服务器地址').fill(base);
  await page.getByRole('button', { name: '连接', exact: true }).click();
}

async function openQuickOpen(page: Page): Promise<void> {
  await page.keyboard.press('Control+p');
  const input = page.locator('.vv-quickopen-input');
  await expect(page.locator('.vv-quickopen')).toBeVisible();
  await expect(input, '面板输入框自动聚焦（键盘直注前提）').toBeFocused();
}

// ---------- 直连族源失败装置（QO-05；形态抄 b-git-direct-stores.spec.ts 域内副本） ----------

/** GitHub 跨源 mock 的 CORS 响应头（预检放行 + 限速判定读头放行——core ensureGitOk
 *  读 x-ratelimit-remaining，非 expose 则读不到、限速分支永不命中）。 */
const GH_CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,private-token',
  'access-control-allow-methods': 'GET,OPTIONS',
  'access-control-expose-headers': 'link,x-ratelimit-limit,x-ratelimit-remaining'
};

/**
 * GitHub API 限速 mock：全部 GET 一律 403 + x-ratelimit-remaining:0
 * （core directGit.ts ensureGitOk 限速优先判定：429 或 403 且 remaining===0 →
 * 抛 git.rate-limited-github 码）。
 *
 * 断点选点：GitHub 直连 store 的根 listChildren 走 resolveRefFresh → commits 请求
 * （GET /repos/{owner}/{repo}/commits/{ref}）→ 403 命中限速码 → 该源列举失败。
 * 码经 apps/web/src/lib/codedErrors.ts 的 codedMessageOf 求值出
 * errors.git.rate-limited-github 目录译文（quickOpen.ts per-dir catch 缝）。
 */
async function mockGithubRateLimited(page: Page): Promise<void> {
  await page.route('**api.github.com/**', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return void route.fulfill({ status: 200, headers: GH_CORS_HEADERS, body: '' });
    }
    return void route.fulfill({
      status: 403,
      headers: { ...GH_CORS_HEADERS, 'x-ratelimit-remaining': '0', 'x-ratelimit-limit': '60' },
      body: JSON.stringify({ message: 'API rate limit exceeded' })
    });
  });
}

/** ⋯ 菜单通道打开目录管理页（b-git-direct-stores 同款独立副本——spec 之间不得互相 import）。 */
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

/** GitHub 直连挂载表单 fill（类型切 github → mode 强制 direct；必填 label/owner/repo/ref）。 */
async function fillGithubForm(
  page: Page,
  f: { label: string; owner: string; repo: string; ref: string }
): Promise<void> {
  await page.locator('#vv-mm-backend').selectOption('github');
  await page.locator('#vv-mm-label').fill(f.label);
  await page.locator('#vv-mm-owner').fill(f.owner);
  await page.locator('#vv-mm-repo').fill(f.repo);
  await page.locator('#vv-mm-ref').fill(f.ref);
}

/** 挂载表单保存（提交钮 accessible name 精确为「保存」——「保存凭据」是另一按钮；
 *  直连记录纯本地保存，不经网络）。 */
async function saveMountForm(page: Page): Promise<void> {
  await page.locator('.vv-mm-form').getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('.vv-mm-form')).toHaveCount(0);
}

/** 组②「前端配置挂载」行定位。 */
function mountRow(page: Page, label: string) {
  return page.locator('section[aria-label="前端配置挂载"] .vv-mm-item', { hasText: label });
}

/** 「打开」直连挂载并收起面板（openDirectMount → 目录 tab + 工作区来源登记）。 */
async function openMountRow(page: Page, label: string): Promise<void> {
  await mountRow(page, label).getByRole('button', { name: '打开', exact: true }).click();
  await closeMountsPanel(page);
}

test.describe('QuickOpen 多源扫描（QO-01..05）', () => {
  test('QO-01：双源扫描拼接——结果行同时含两源文件且带「源名 / path」前缀', async ({ page }) => {
    const fake = await startFakeFileServer({ files: { 'hello-remote.txt': 'remote body\n' } });
    try {
      await page.goto('/');
      await waitAppMounted(page);
      await openLocalDir(page, [
        { name: 'alpha-local.txt', content: 'local alpha\n' },
        { name: 'beta-local.txt', content: 'local beta\n' }
      ], 'qosrc');
      await connectForm(page, fake.base);
      await openQuickOpen(page);
      const rows = page.locator('.vv-quickopen-row');
      // 两源结果并存（无过滤词 = 全量列表；localfiles 源在先——注入先于连接）
      await expect(rows.filter({ hasText: 'alpha-local.txt' })).toHaveCount(1);
      await expect(rows.filter({ hasText: 'hello-remote.txt' })).toHaveCount(1);
      // 源名前缀形态（QuickOpenPanel 行渲染 {labelOf(storeId)} / {path}）
      await expect(rows.filter({ hasText: 'alpha-local.txt' })).toContainText(' / ');
      await expect(rows.filter({ hasText: 'hello-remote.txt' })).toContainText(' / ');
    } finally {
      await fake.close();
    }
  });

  test('QO-02：按 storeId 打开——过滤词命中 remote 源文件，Enter 后内容落 remote 来源', async ({ page }) => {
    const fake = await startFakeFileServer({ files: { 'hello-remote.txt': 'remote body marker-42\n' } });
    try {
      await page.goto('/');
      await waitAppMounted(page);
      await openLocalDir(page, [{ name: 'alpha-local.txt', content: 'local alpha\n' }], 'qosrc');
      await connectForm(page, fake.base);
      await openQuickOpen(page);
      await page.keyboard.type('hello-remote');
      // 扫描异步：结果行就绪后再 Enter（QuickOpenPanel oninputkey 对空 results
      // 静默落空——3 worker 负载下扫描晚于按键到齐时 Enter 无效果，tab 永不出现）
      await expect(page.locator('.vv-quickopen-row', { hasText: 'hello-remote.txt' })).toBeVisible();
      await page.keyboard.press('Enter');
      // tab 激活放宽 20s（t-open-with dropFile 同批负载口径）：Enter → remote store
      // 建链 → 读文件 → tab 激活，并发负载下可瞬态超默认 5s（QO-02 flaky 实测形态）
      await expect(page.locator('.vv-tab.active', { hasText: 'hello-remote.txt' })).toBeVisible({
        timeout: 20_000
      });
      // 内容来自 remote store（fake server body），非本地同名文件
      await expect(page.locator('.vv-viewer-host')).toContainText('marker-42');
    } finally {
      await fake.close();
    }
  });

  test('QO-03：跨源排除规则——命中排除的两源同名文件均不出现，其余文件在', async ({ page }) => {
    const fake = await startFakeFileServer({ files: { 'secret.txt': 'remote secret\n', 'keep.txt': 'remote keep\n' } });
    try {
      // 排除规则在应用启动读取（settings store）：addInitScript 预写 localStorage（先于首次导航）
      await page.addInitScript(() => {
        localStorage.setItem('vviewer:settings', JSON.stringify({ excludedPatterns: ['secret.txt'] }));
      });
      await page.goto('/');
      await waitAppMounted(page);
      await openLocalDir(page, [{ name: 'secret.txt', content: 'local secret\n' }, { name: 'keep-local.txt', content: 'local keep\n' }], 'qosrc');
      await connectForm(page, fake.base);
      await openQuickOpen(page);
      const rows = page.locator('.vv-quickopen-row');
      await expect(rows.filter({ hasText: 'secret.txt' })).toHaveCount(0);
      await expect(rows.filter({ hasText: 'keep.txt' })).toHaveCount(1);
      await expect(rows.filter({ hasText: 'keep-local.txt' })).toHaveCount(1);
    } finally {
      await fake.close();
    }
  });

  test('QO-04：空来源态——本地空目录来源不拖垮扫描，remote 结果正常列出且无错误态', async ({ page }) => {
    const fake = await startFakeFileServer({ files: { 'only-remote.txt': 'remote only\n' } });
    try {
      await page.goto('/');
      await waitAppMounted(page);
      await openLocalDir(page, [], 'empty-src');
      await connectForm(page, fake.base);
      await openQuickOpen(page);
      const rows = page.locator('.vv-quickopen-row');
      await expect(rows.filter({ hasText: 'only-remote.txt' })).toHaveCount(1);
      await expect(page.locator('.vv-quickopen')).not.toContainText('列出文件失败');
    } finally {
      await fake.close();
    }
  });

  test('QO-05：quickOpen 对直连源的失败降级文案——errors.git.* 译文 + {count} 槽实数 + 非裸码', async ({ page }) => {
    test.setTimeout(90_000);
    // 直连族源（GitHub 直连挂载）列举失败：根 listChildren 的 ref 解析请求恒 403 +
    // x-ratelimit-remaining:0 → core 抛 git.rate-limited-github 码 → quickOpen.ts
    // per-dir catch 缝经 codedMessageOf 求值出 errors.git.rate-limited-github 译文。
    await mockGithubRateLimited(page);
    await page.goto('/');
    await waitAppMounted(page);
    // 同工作区两来源：本地源列举成功 + 直连族源列举失败（失败只降级该源，不整表否决）
    await openLocalDir(page, [{ name: 'keep-local.txt', content: 'local keep\n' }], 'qosrc');
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await fillGithubForm(page, { label: 'e2e github', owner: 'octo', repo: 'repo', ref: 'main' });
    await saveMountForm(page);
    await openMountRow(page, 'e2e github');
    // 来源登记完成锚：目录 tab 落地（= 工作区来源登记，quickOpen 扫描面的前提）
    await expect(tabNamed(page, 'e2e github')).toHaveCount(1);

    await openQuickOpen(page);
    const status = page.locator('.vv-quickopen-status');
    // 正向基线（防空断言）：告警面在场且非空
    await expect(status).toBeVisible();
    await expect(status).toContainText('列举失败');
    expect(((await status.textContent()) ?? '').trim().length).toBeGreaterThan(0);
    // 逐字节：quickopen.warn.listFailed 模板的稳定片段（'目录 {path} 列举失败：{message}'）
    // —— {path} 槽取来源显示名（直连挂载 label），非 '{path}' 字面
    await expect(status).toContainText('目录 e2e github 列举失败：');
    // 逐字节：底层码 errors.git.rate-limited-github 的**译文**（errors.git.* 目录值，
    // 非码本体）——quickOpen.ts 的 codedMessageOf 缝求值结果
    await expect(status).toContainText('GitHub API 限速：额度已用尽');
    // {count} 槽：本路径经 quickopen.status.partial（warns.length=1）→ 槽被实数替换
    await expect(status).toContainText('部分目录无法列出');
    await expect(status).toContainText('1 个已跳过');
    const statusText = (await status.textContent()) ?? '';
    expect(statusText).not.toContain('{count}');
    expect(statusText).not.toContain('{path}');
    expect(statusText).not.toContain('{message}');
    // 负断言：裸码不得上屏（码本体与目录键形态均不得出现——message 兜底 = code 是
    // 本仓核心契约，码一旦上屏即回落暴露）
    await expect(status).not.toContainText('git.rate-limited-github');
    await expect(status).not.toContainText('errors.git.rate-limited-github');
    // 降级语义：失败源不拖累其余来源（本地源文件照常列出）
    await expect(page.locator('.vv-quickopen-row').filter({ hasText: 'keep-local.txt' })).toHaveCount(1);
  });
});
