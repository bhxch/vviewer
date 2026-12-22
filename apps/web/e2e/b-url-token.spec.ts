import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * b-url-token — `?token=` URL 引导交换域（残余收口 D3；修 docs/spec-deviations.md
 * #2「?token= URL 引导交换未实现」）。场景文档：docs/e2e/app-shell-sources.md §2.1
 * 续编节（TKN-01~04）。行为契约（spec 2026-12-22-residuals-closure-design.md §6.1 D3）：
 * - 启动解析 location.search：非空 token 才生效；base = 显式 http(s) 的 server 参数
 *   ?? 同源 origin；
 * - 剥离同步先于任何网络请求/DOM 消费（history.replaceState，只剥 token/server
 *   两参，保留 path/hash/其余 query）；失败形态（错误 token/非法 server）URL 同样剥离；
 * - 连接走既有 connectServer 通道（health → /api/ticket Bearer 预检 → lastServer
 *   sessionStorage 登记 → store/树）；错误落状态栏一次性提示（无表单挂点的既有通道）；
 * - token 不进 console/DOM 文本/非 document 请求 URL/持久存储（仅 sessionStorage
 *   既有 lastServer 记录）；
 * - 成功后 reload 由既有会话恢复接管（BUG-08 重连通道，URL 已无 token）。
 *
 * 与 restore 的并发仲裁（spec §9 留给 builder 实跑定形）：引导连接在 AppShell 组件
 * 实例化期发起，restore 在 onMount 读 IndexedDB 快照——先后序由 hasUserActivity()
 * 既有分流自然吸收（连接先到 → 判真走 merge；连接后到 → replaceAll 落空快照不伤
 * 后到数据），TKN-01/04 实跑验证两形态均不重复建源、不丢 tab。
 */

const TOKEN = 'tkn-e2e-9f3a-secret';
const BAD_TOKEN = 'tkn-e2e-wrong-abc';
const SAME_ORIGIN_HOST = '127.0.0.1:4173';
const FILE_BODY = 'const vvTokenBoot = 1;\n';

interface RouteMocks {
  /** /api/ticket 请求的 authorization 头采集（Bearer 交换存在性断言） */
  ticketAuths: string[];
}

/** 同源 /api/** mock（TKN-01/04）：health/ticket/tree/file/events 全链 200；
 * route.fulfill 对 EventSource 连接同样生效（MM-05 先例）。 */
async function mockSameOriginServer(page: Page): Promise<RouteMocks> {
  const ticketAuths: string[] = [];
  await page.route('**/api/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/health') {
      return void route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version: '1.0.0-e2e', capabilities: ['file-server'] })
      });
    }
    if (path === '/api/ticket') {
      ticketAuths.push(req.headers()['authorization'] ?? '');
      return void route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticket: 'e2e' })
      });
    }
    if (path === '/api/events') {
      return void route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: ''
      });
    }
    if (path === '/api/tree') {
      return void route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entries: [{ name: 'hello.js', kind: 'file', size: FILE_BODY.length }] })
      });
    }
    if (path === '/api/file') {
      return void route.fulfill({ status: 200, body: FILE_BODY });
    }
    return void route.fulfill({ status: 404, body: '{}' });
  });
  return { ticketAuths };
}

/**
 * 跨源 fake vviewer 文件服务器（t-workspace startFakeServer 先例的 token 门禁版）：
 * health/ticket/tree/file/events + CORS（Authorization 头 → OPTIONS 预检必答）；
 * ticket 校验 `Bearer <TOKEN>` 不符即 401（TKN-03 错误链 + TKN-02 正链共用），
 * 校验记录入 ticketAuths（Bearer 存在性断言）。
 */
async function startFakeServer(): Promise<{
  base: string;
  host: string;
  ticketAuths: string[];
  close: () => Promise<void>;
}> {
  const ticketAuths: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(200, cors);
      res.end();
      return;
    }
    if (url.pathname === '/api/health') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ version: '1.0.0-e2e', capabilities: ['file-server'] }));
      return;
    }
    if (url.pathname === '/api/ticket') {
      ticketAuths.push(req.headers.authorization ?? '');
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.writeHead(401, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid token' }));
        return;
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ticket: 'e2e' }));
      return;
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
      return; // 保持打开、无数据帧（测试结束统一断连）
    }
    if (url.pathname === '/api/tree') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ entries: [{ name: 'remote.js', kind: 'file', size: FILE_BODY.length }] }));
      return;
    }
    if (url.pathname === '/api/file') {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(FILE_BODY);
      return;
    }
    res.writeHead(404, cors);
    res.end();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    host: `127.0.0.1:${port}`,
    ticketAuths,
    close: async () => {
      server.closeAllConnections(); // /api/events 长连接不 end：配套断连（t-workspace 同款）
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  };
}

/** 泄漏面采集：console 消息 + 非 document 请求 URL（document 请求携带 token 是
 * 用户访问本身，不属应用发起面）。 */
function collectLeakSurfaces(page: Page): { consoleMsgs: string[]; nonDocUrls: string[] } {
  const consoleMsgs: string[] = [];
  const nonDocUrls: string[] = [];
  page.on('console', (m) => consoleMsgs.push(m.text()));
  page.on('request', (r) => {
    if (r.resourceType() !== 'document') nonDocUrls.push(r.url());
  });
  return { consoleMsgs, nonDocUrls };
}

/** 泄漏面断言（全 DOM 序列化 + console + 非 document 请求 URL 零 token 字样） */
async function expectNoTokenLeak(page: Page, token: string, surfaces: {
  consoleMsgs: string[];
  nonDocUrls: string[];
}): Promise<void> {
  expect(surfaces.nonDocUrls.some((u) => u.includes(token))).toBe(false);
  expect(surfaces.consoleMsgs.some((m) => m.includes(token))).toBe(false);
  expect((await page.content()).includes(token)).toBe(false);
  // sessionStorage/localStorage 全量 dump 零 token（lastServer 的 sanctioned 通道
  // 由各用例按预期形态单独断言，不在「零泄漏」断言面内）
  const dump = await page.evaluate(() =>
    JSON.stringify({
      session: { ...sessionStorage },
      local: { ...localStorage }
    })
  );
  // sessionStorage lastServer 记录是 spec 明示的唯一豁免通道：先摘除再扫
  const cleaned = dump.replace(token, '');
  expect(cleaned.includes(token)).toBe(false);
}

test('TKN-01：同源 ?token= 引导连接——同步剥离、Bearer 交换、sessionStorage 登记、源入树', async ({
  page
}) => {
  test.setTimeout(60_000);
  const surfaces = collectLeakSurfaces(page);
  const { ticketAuths } = await mockSameOriginServer(page);
  await page.goto(`/?token=${TOKEN}&keep=1#frag`);

  // 连接成功面：目录 tab（host 显示名）+ 树来源行（positive-first）
  await expect(page.locator('.vv-tab', { hasText: SAME_ORIGIN_HOST })).toBeVisible({
    timeout: 15_000
  });
  const drawer = await openDrawerIfNarrow(page);
  await expect(page.locator('.vv-tree-row', { hasText: 'hello.js' })).toBeVisible({
    timeout: 10_000
  });
  await closeDrawerIfOpened(page, drawer);

  // URL 已剥离：只移除 token/server 两参，keep 与 hash 原样保留
  const after = new URL(page.url());
  expect(after.searchParams.get('token')).toBeNull();
  expect(after.searchParams.get('server')).toBeNull();
  expect(after.searchParams.get('keep')).toBe('1');
  expect(after.hash).toBe('#frag');

  // Bearer 交换确实发生（connectServer 预检 + SSE ticket 换票两路）
  expect(ticketAuths.length).toBeGreaterThan(0);
  expect(ticketAuths.every((h) => h === `Bearer ${TOKEN}`)).toBe(true);

  // sessionStorage lastServer 登记（spec 明示的唯一 sanctioned 存储通道）
  const last = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('vviewer-last-server') ?? 'null')
  );
  expect(last).toEqual({ baseUrl: 'http://127.0.0.1:4173', token: TOKEN });

  // 泄漏面：token 不进任何应用发起的请求 URL / console / DOM / 持久存储
  await expectNoTokenLeak(page, TOKEN, surfaces);
});

test('TKN-02：?server= 跨源 fake server 引导连接——显式 http 归一、Bearer 预检、跨源树渲染', async ({
  page
}) => {
  test.setTimeout(60_000);
  const surfaces = collectLeakSurfaces(page);
  const fake = await startFakeServer();
  try {
    await page.goto(`/?server=${encodeURIComponent(fake.base)}&token=${TOKEN}`);

    // 跨源连接成功面：目录 tab（fake host 显示名）+ 树行 + 文件可读
    await expect(page.locator('.vv-tab', { hasText: fake.host })).toBeVisible({
      timeout: 15_000
    });
    const drawer = await openDrawerIfNarrow(page);
    await page.locator('.vv-tree-row', { hasText: 'remote.js' }).click();
    await closeDrawerIfOpened(page, drawer);
    await expect(page.locator('.vv-tab.active', { hasText: 'remote.js' })).toBeVisible();
    await expect(page.locator('.vv-code-pre')).toContainText('vvTokenBoot');

    // URL 已剥离；lastServer 记录指向 fake base
    const after = new URL(page.url());
    expect(after.searchParams.get('token')).toBeNull();
    expect(after.searchParams.get('server')).toBeNull();
    const last = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('vviewer-last-server') ?? 'null')
    );
    expect(last.baseUrl).toBe(fake.base);

    // Bearer 交换确实发生（预检 + SSE 换票）
    expect(fake.ticketAuths.length).toBeGreaterThan(0);
    expect(fake.ticketAuths.every((h) => h === `Bearer ${TOKEN}`)).toBe(true);

    // 泄漏面
    await expectNoTokenLeak(page, TOKEN, surfaces);
  } finally {
    await fake.close();
  }
});

test('TKN-03：错误 token（ticket 401）——既有错误提示、URL 已剥离、全泄漏面零 token、不落 lastServer', async ({
  page
}) => {
  test.setTimeout(60_000);
  const surfaces = collectLeakSurfaces(page);
  const fake = await startFakeServer();
  try {
    await page.goto(`/?server=${encodeURIComponent(fake.base)}&token=${BAD_TOKEN}`);

    // 既有连接错误通道（无表单挂点 → 状态栏一次性提示；文案单源 i18n mounts.connect.authFailed）
    await expect(page.locator('.vv-statusbar')).toContainText(
      '鉴权失败：令牌缺失或错误（HTTP 401）',
      { timeout: 15_000 }
    );

    // 无连接面：无目录 tab / 无树来源行
    await expect(page.locator('.vv-tab', { hasText: fake.host })).toHaveCount(0);

    // URL 已剥离（失败形态同样剥离——token 不在地址栏残留）
    const after = new URL(page.url());
    expect(after.searchParams.get('token')).toBeNull();
    expect(after.searchParams.get('server')).toBeNull();

    // 失败不落 lastServer（鉴权预检失败在 saveLastServer 之前抛出）
    expect(await page.evaluate(() => sessionStorage.getItem('vviewer-last-server'))).toBeNull();

    // 全泄漏面：bad token 不进请求 URL / console / DOM / 存储
    await expectNoTokenLeak(page, BAD_TOKEN, surfaces);
  } finally {
    await fake.close();
  }
});

test('TKN-04：引导连接成功后 reload——会话恢复接管（连接仍在、URL 无 token、目录 tab 不重复）', async ({
  page
}) => {
  test.setTimeout(60_000);
  await mockSameOriginServer(page);
  await page.goto(`/?token=${TOKEN}`);
  await expect(page.locator('.vv-tab', { hasText: SAME_ORIGIN_HOST })).toBeVisible({
    timeout: 15_000
  });

  await page.reload();

  // reload 后引导零动作（URL 已无 token）→ 既有会话恢复（BUG-08 重连通道）接管：
  // 目录 tab + 树行复原，且恰一个目录 tab（不重复建源）
  await expect(page.locator('.vv-tab', { hasText: SAME_ORIGIN_HOST })).toBeVisible({
    timeout: 15_000
  });
  const drawer = await openDrawerIfNarrow(page);
  await expect(page.locator('.vv-tree-row', { hasText: 'hello.js' })).toBeVisible({
    timeout: 10_000
  });
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab', { hasText: SAME_ORIGIN_HOST })).toHaveCount(1);

  // URL 保持干净；lastServer 仍在（重连通道数据源）
  expect(new URL(page.url()).searchParams.get('token')).toBeNull();
  const last = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('vviewer-last-server') ?? 'null')
  );
  expect(last).toEqual({ baseUrl: 'http://127.0.0.1:4173', token: TOKEN });
});
