import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { connectForm, startStreamFakeServer } from './b-stream-resilience-helpers';

/**
 * fix-pwa E2E 护栏（2026-10-08 缺陷修复批次：BUG-15 / BUG-06 / BUG-16）。
 * 全部用例跑 production build（playwright webServer 为 vite preview，服务 build/ 产物）。
 *
 * 1. BUG-15：precache 清单必须含 index.html——此前 vite-plugin-pwa 生成 manifest
 *    早于 adapter-static 写出 index.html，precache 零 html，sw.js 求值期
 *    createHandlerBoundToURL('index.html') 抛 non-precached-url，NavigationRoute
 *    与 grammars/queries 运行时路由全部静默丢失（残缺 SW），离线 reload 落
 *    chrome-error。护栏断言：precache 有 index.html 键 + 断网 reload 呈现完整应用壳。
 * 2. BUG-06：本地 tree-sitter 主路径整链护栏——本地策略（auto + 本地上传通道）
 *    打开 sample.rs 出现 ts-* span，network 层有 /web-tree-sitter.wasm 与
 *    /grammars/rust.wasm 请求，vv-grammars-* 运行时缓存随请求创建。
 * 3. BUG-16：1MB .bin hex 行虚拟滚动——首屏 DOM 行数受限（不再一次性渲染
 *    6.5 万行），滚动到底末行偏移 0xffff0（行内覆盖至末字节 0xfffff）与 1MB 吻合。
 *    性能数字（PWA-08 的 200ms 预算）含 headless 容器噪声，按场景文档多轮采样
 *    人工回归，不作硬门断言。
 * 4. PWA-10：运行期 manifest / theme-color / 图标契约——link[rel=manifest] href
 *    解析后经 page.request 取 JSON（display standalone / start_url·scope 非空 /
 *    4 图标含 maskable），逐图标 200 + PNG 魔数；theme-color 亮暗 media 双条。
 * 5. PWA-11：SW 接管后离线深链导航仍出应用壳（NavigationRoute precache
 *    index.html 兜底）+ 遍历全部 cache 的 keys() 断言无 /api/* 条目（正扫防空：
 *    缓存条目总数非空）。
 * 6. PWA-12：precache 运行期完整性 + 20MiB 预算（逐条 cache.match 取字节）。
 * 7. PWA-13（2026-12-23 残余收口批 Task 18，P-A8）：context.setOffline 真离线失败面
 *    与本地数据组合——① 离线展开未加载目录：一次性状态栏提示（tree.node.loadFailed，
 *    BUG-24 修复面）+ 节点错误徽标常驻留痕 + aria-expanded 回滚；② 离线打开文件：
 *    有码错误卡（errors.card.title「无法预览此文件」）；③ 离线 reload 后 IDB 字体
 *    FontFace 恢复 + 导入主题（themes store）与设置（localStorage）注入生效——
 *    离线字体/主题组合面。远端面用 b-stream-resilience-helpers 的假服务器（共享
 *    helper，非 spec 互导）；/api 不经任何 SW 路由（PWA-11 同口径），离线即 fetch 失败。
 */

/**
 * SW 首装激活/控制权交接窗口内 evaluate 会命中未就绪的 document——
 * 一律折叠为 null 让外层 expect.poll 重试（照 m7.spec.ts 惯例）。
 */
async function safeEval<T>(page: Page, fn: () => T | Promise<T>): Promise<T | null> {
  try {
    const v = await page.evaluate(fn);
    return (v ?? null) as T | null;
  } catch {
    return null;
  }
}

/** 等待 SW activated 且 precache 填充完成（后续断言的前置状态） */
async function waitSwActivated(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const s = await safeEval(page, async () => {
          const reg = await navigator.serviceWorker.ready;
          const keys = await caches.keys();
          const precache = keys.find((k) => k.startsWith('workbox-precache')) ?? null;
          const entries = precache ? (await (await caches.open(precache)).keys()).length : 0;
          return {
            activated: reg.active?.state === 'activated',
            controlled: navigator.serviceWorker.controller !== null,
            entries
          };
        });
        if (!s || !s.activated || !s.controlled) return null;
        return s.entries;
      },
      { timeout: 30_000, message: '等待 SW activated 且 precache 填充' }
    )
    .toBeGreaterThan(10);
}

test('BUG-15：precache 含 index.html（NavigationRoute 求值前提），运行时缓存路由就位', async ({
  page
}) => {
  await page.goto('/');
  await expect
    .poll(
      async () => {
        const s = await safeEval(page, async () => {
          const reg = await navigator.serviceWorker.ready;
          if (reg.active?.state !== 'activated') return null;
          const keys = await caches.keys();
          const precache = keys.find((k) => k.startsWith('workbox-precache')) ?? null;
          if (!precache) return null;
          const reqs = await (await caches.open(precache)).keys();
          return {
            hasIndex: reqs.some((r) => {
              const p = new URL(r.url).pathname;
              return p === '/index.html' || p.endsWith('/index.html');
            })
          };
        });
        return s ?? null;
      },
      { timeout: 30_000, message: '等待 precache 填充后检查 index.html 键' }
    )
    .toMatchObject({ hasIndex: true });
});

test('BUG-15：SW activated 后断网 reload 呈现完整应用壳（非 chrome-error，controller 在位）', async ({
  page
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await waitSwActivated(page);
  await page.context().setOffline(true);
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 10_000 });
    // 完整应用壳：品牌控件渲染（chrome-error 页面无任何 vv-* 元素）且 SW 控制在位
    await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 10_000 });
    const controlled = await safeEval(page, () => navigator.serviceWorker.controller !== null);
    expect(controlled).toBe(true);
    // 壳内交互就绪：TabBar 可见（应用而非静态残页）
    await expect(page.locator('.vv-tabbar').first()).toBeVisible();
  } finally {
    await page.context().setOffline(false);
  }
});

test('BUG-06：本地策略 sample.rs 走 tree-sitter 主路径（ts-* span + .wasm 请求 + vv-grammars 缓存）', async ({
  page
}) => {
  test.setTimeout(90_000);
  const assetRequests: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('.wasm')) assetRequests.push(u);
  });
  await page.goto('/');
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  // 本地上传通道（本地 store：无服务端，auto 策略落本地 tree-sitter worker）
  await page.evaluate(() => {
    const rs = `fn main() {\n    let x = 42;\n    println!("hello {}", x);\n}\n`;
    const f = new File([rs], 'sample.rs', { type: 'text/plain' });
    Object.defineProperty(f, 'webkitRelativePath', { value: 'fixpwa/sample.rs' });
    (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([f]);
  });
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: 'sample.rs' }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: 'sample.rs' })).toBeVisible();

  // 主路径证据 1：ts-* 语法 span（hljs 兜底产物是 hljs-*，引擎可分辨）
  await expect(page.locator('.vv-code-pre span[class^="ts-keyword"]').first()).toBeVisible({
    timeout: 20_000
  });
  // 主路径证据 2：状态栏引擎指示
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', {
    timeout: 20_000
  });
  // 主路径证据 3：network 层真实发生 runtime 与 grammar wasm 请求（报告缺陷态为零请求）
  expect(assetRequests.some((u) => u.endsWith('/web-tree-sitter.wasm'))).toBe(true);
  expect(assetRequests.some((u) => u.includes('/grammars/') && u.endsWith('/rust.wasm'))).toBe(true);
  // 主路径证据 4：sw.js 求值期异常修复后 grammars 运行时缓存路由真实注册并创建。
  // grammar wasm 经主线程预热通道（worker fetch 不经 SW）进入 CacheFirst——预热
  // 等 serviceWorker.ready（= precache 安装完成，首次访问 30s+）后才发起，
  // 因此先等 SW activated 再轮询缓存。
  await waitSwActivated(page);
  await expect
    .poll(
      async () => {
        const keys = await safeEval(page, () => caches.keys());
        return keys?.filter((k) => k.startsWith('vv-grammars-')).length ?? 0;
      },
      { timeout: 20_000, message: '等待 vv-grammars-* 运行时缓存创建' }
    )
    .toBeGreaterThan(0);
});

test('BUG-16：1MB .bin hex 行虚拟滚动——首屏 DOM 行受限，滚动到底末偏移吻合', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate(() => {
    const bytes = new Uint8Array(1 << 20); // 1MB → 65,536 行
    for (let i = 0; i < bytes.length; i++) bytes[i] = i & 0xff;
    const f = new File([bytes], 'perf-1mb.bin', { type: 'application/octet-stream' });
    Object.defineProperty(f, 'webkitRelativePath', { value: 'fixpwa/perf-1mb.bin' });
    (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([f]);
  });
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: 'perf-1mb.bin' }).click();
  await closeDrawerIfOpened(page, drawer);
  const dump = page.locator('.vv-hex-dump');
  await expect(dump.locator('.vv-hex-row').first()).toBeVisible({ timeout: 15_000 });

  // 虚拟化证据：常驻 DOM 行数远小于总行数 65,536（视口 + 2×10 overscan + 裕量）
  await expect
    .poll(async () => page.locator('.vv-hex-row').count(), {
      timeout: 10_000,
      message: '统计常驻 hex 行数'
    })
    .toBeLessThan(300);

  // 分页按钮语义移除（滚动续读替代）
  await expect(page.locator('.vv-hex-more')).toHaveCount(0);

  // 滚动到底：末行起始偏移 0xffff0（行内覆盖至末字节 0xfffff，与 1MB 吻合）
  await dump.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(
      async () =>
        dump.evaluate((el) => {
          const rows = el.querySelectorAll('.vv-hex-row');
          return rows.length > 0 ? (rows[rows.length - 1] as HTMLElement).textContent!.slice(0, 8) : '';
        }),
      { timeout: 10_000, message: '等待滚动到底后的末行渲染' }
    )
    .toBe('000ffff0');
});

/** manifest 形态收窄（PWA-10 断言面；未知字段不参与断言） */
interface WebManifest {
  display?: string;
  start_url?: string;
  scope?: string;
  icons?: Array<{ src?: string; sizes?: string; type?: string; purpose?: string }>;
}

test('PWA-10：运行期 manifest / theme-color / 图标契约（display·scope·4 图标 PNG 魔数·media 双 meta）', async ({
  page
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.locator('.vv-tabbar')).toBeVisible();

  // link[rel=manifest] 的 href 经浏览器按页面基址解析（%sveltekit.assets% 占位符
  // 在产物中已落真实路径——kit 占位符泄漏守卫另有用例）
  const link = page.locator('link[rel="manifest"]');
  await expect(link).toHaveCount(1);
  const href = await link.evaluate((el) => (el as HTMLLinkElement).href);
  const manifestUrl = new URL(href);
  expect(manifestUrl.origin).toBe(new URL(page.url()).origin);

  const res = await page.request.get(href);
  expect(res.status()).toBe(200);
  const manifest = (await res.json()) as WebManifest;
  expect(manifest.display).toBe('standalone');
  expect(typeof manifest.start_url).toBe('string');
  expect(manifest.start_url!.length).toBeGreaterThan(0);
  expect(typeof manifest.scope).toBe('string');
  expect(manifest.scope!.length).toBeGreaterThan(0);
  const icons = manifest.icons ?? [];
  expect(icons.length, 'manifest.icons 至少 4 项').toBeGreaterThanOrEqual(4);
  expect(
    icons.some((i) => typeof i.purpose === 'string' && i.purpose.includes('maskable')),
    'manifest.icons 须含 purpose=maskable 条目'
  ).toBe(true);

  // 逐图标真实取回：200 + PNG 魔数 89 50 4e 47（相对 src 按 manifest URL 解析）
  for (const icon of icons) {
    expect(typeof icon.src === 'string' && icon.src.length > 0, `图标 src 缺失: ${JSON.stringify(icon)}`).toBe(true);
    const iconUrl = new URL(icon.src!, manifestUrl);
    expect(iconUrl.origin).toBe(manifestUrl.origin);
    const iconRes = await page.request.get(iconUrl.toString());
    expect(iconRes.status(), `图标 ${icon.src} 应 200`).toBe(200);
    const bytes = await iconRes.body();
    expect(bytes.length, `图标 ${icon.src} 非空`).toBeGreaterThan(8);
    expect(Array.from(bytes.subarray(0, 4)), `图标 ${icon.src} PNG 魔数`).toEqual([0x89, 0x50, 0x4e, 0x47]);
  }

  // theme-color：app.html 亮/暗 media 双条（按 prefers-color-scheme 分档）
  const themeMetas = page.locator('meta[name="theme-color"]');
  await expect(themeMetas).toHaveCount(2);
  const metas = await themeMetas.evaluateAll((els) =>
    els.map((el) => ({ media: el.getAttribute('media') ?? '', content: el.getAttribute('content') ?? '' }))
  );
  expect(metas).toEqual(
    expect.arrayContaining([
      { media: '(prefers-color-scheme: light)', content: '#ffffff' },
      { media: '(prefers-color-scheme: dark)', content: '#0d1117' }
    ])
  );
});

test('PWA-11：离线深链仍出应用壳（非 chrome-error），全部缓存无 /api/* 条目', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await waitSwActivated(page);
  await page.context().setOffline(true);
  try {
    // 离线深链导航：precache index.html 的 NavigationRoute 兜底仍渲染完整应用壳
    await page.goto('/deep/link/path?x=1', { waitUntil: 'domcontentloaded', timeout: 15_000 });
    await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 15_000 });
    expect(page.url()).toContain('/deep/link/path?x=1');
    // chrome-error 页无 vv-* 壳；显式断言浏览器错误页容器不在场
    await expect(page.locator('#main-frame-error')).toHaveCount(0);
    const shellAlive = await page.evaluate(() => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function');
    expect(shellAlive, '应用脚本已启动（非静态错误页残片）').toBe(true);

    // 遍历全部 cache 的 keys()：pathname 以 /api/ 开头的条目必须为零
    const cacheScan = await page.evaluate(async () => {
      const names = await caches.keys();
      const paths: string[] = [];
      let total = 0;
      for (const name of names) {
        const reqs = await (await caches.open(name)).keys();
        total += reqs.length;
        for (const req of reqs) paths.push(new URL(req.url).pathname);
      }
      return { names, total, paths };
    });
    // 正扫防空：缓存必须真实非空（否则「无 /api 条目」在空集上恒真）
    expect(cacheScan.names.length, '至少一个 cache').toBeGreaterThan(0);
    expect(cacheScan.total, '缓存条目总数非空').toBeGreaterThan(10);
    expect(cacheScan.paths.filter((p) => p.startsWith('/api/'))).toEqual([]);
  } finally {
    await page.context().setOffline(false);
  }
});

test('PWA-12：precache 运行期完整性与 20MiB 预算（零缺失 / index.html 恰 1 / 条目非空）', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await waitSwActivated(page);

  // 运行期实扫 workbox-precache-*：逐条 cache.match 取字节数（与 scripts/check-pwa-build.mjs
  // 的 20MiB 口径一致）；缺条目/总量超限/条目退化都必须变红
  const scan = await page.evaluate(async () => {
    const names = await caches.keys();
    const name = names.find((n) => n.startsWith('workbox-precache-'));
    if (!name) return null;
    const cache = await caches.open(name);
    const reqs = await cache.keys();
    const missing: string[] = [];
    let total = 0;
    let indexCount = 0;
    for (const req of reqs) {
      const pathname = new URL(req.url).pathname;
      if (pathname === '/' || pathname.endsWith('/index.html')) indexCount++;
      const res = await cache.match(req);
      if (!res) {
        missing.push(req.url);
        continue;
      }
      const blob = await res.blob();
      total += blob.size;
    }
    return { name, count: reqs.length, total, missing, indexCount };
  });
  expect(scan, 'workbox-precache-* 缓存存在').not.toBeNull();
  if (scan === null) return;
  expect(scan.name.startsWith('workbox-precache-')).toBe(true);
  expect(scan.count, 'precache 条目数 > 10').toBeGreaterThan(10);
  expect(scan.missing, 'precache 条目零缺失').toEqual([]);
  expect(scan.total, 'precache 总字节非空').toBeGreaterThan(0);
  expect(scan.total, 'precache 总量 ≤ 20MiB').toBeLessThanOrEqual(20 * 1024 * 1024);
  expect(scan.indexCount, 'index.html 恰 1 条').toBe(1);
});

test('PWA-13：离线失败面与字体/主题组合——setOffline 树展开提示/文件打开错误卡 + 离线 reload 恢复（P-A8）', async ({
  page
}) => {
  test.setTimeout(180_000);
  const enc = new TextEncoder();
  const fake = await startStreamFakeServer({
    'sub/note.txt': enc.encode('hello vviewer\n'),
    'other/gap.bin': new Uint8Array(16)
  });
  const setiPath = new URL(
    '../../../packages/vviewer-highlight/assets/vscode-icons/seti/seti.woff',
    import.meta.url
  );
  const setiB64 = readFileSync(setiPath).toString('base64');
  const faceStates = (family: string): Promise<string[]> =>
    page.evaluate(
      (f) => [...document.fonts].filter((face) => face.family === f).map((face) => face.status),
      family
    );
  try {
    await page.goto('/');
    await waitSwActivated(page);

    // ── 在线基线：连接假服务器 + 展开 sub/（子节点已加载）+ 打开 note.txt（状态栏在场）──
    await connectForm(page, fake.base);
    await expect(page.locator('.vv-tab', { hasText: fake.host })).toBeVisible({ timeout: 20_000 });
    // 移动端抽屉纪律：抽屉开着时 .vv-drawer-toggle 被抽屉本体盖住（点击永不落地——
    // 首轮 mobile 门禁实证 180s 挂死），不可走「点浮钮收抽屉」；收起依赖 BUG-61 的
    // 「打开文件自动收抽屉」。故展开 sub 后直接点 note.txt（自动收抽屉），不手动关。
    await openDrawerIfNarrow(page);
    await page.locator('.vv-tree-row', { hasText: 'sub' }).first().click();
    await expect(page.locator('.vv-tree-row', { hasText: 'note.txt' })).toBeVisible({ timeout: 15_000 });
    await page.locator('.vv-tree-row', { hasText: 'note.txt' }).click();
    await expect(page.locator('.vv-tab.active', { hasText: 'note.txt' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.vv-statusbar')).toBeVisible();
    // other/ 保持折叠未加载（children === null——离线展开才走 listChildren 失败分支）

    // ── 播种离线字体/主题组合：IDB fonts + themes 记录 + localStorage 设置 ──
    await page.evaluate(async ({ b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const cur = JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}') as Record<string, unknown>;
      localStorage.setItem(
        'vviewer:settings',
        JSON.stringify({
          ...cur,
          themeMode: 'light',
          appearanceLight: 'imported:sw-pwa13',
          appearanceDark: 'imported:sw-pwa13',
          fonts: { ...((cur.fonts as object) ?? {}), codeSize: 16 }
        })
      );
      const open = indexedDB.open('vviewer');
      open.onupgradeneeded = () => {
        const d = open.result;
        for (const st of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
          if (!d.objectStoreNames.contains(st)) d.createObjectStore(st);
        }
      };
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(['fonts', 'themes'], 'readwrite');
          tx.objectStore('fonts').put(
            {
              id: 'font:sw-pwa13',
              name: 'SwOfflineFont',
              family: 'SwOfflineFont',
              kind: 'url',
              data: bytes.buffer,
              size: bytes.byteLength,
              enabled: true,
              addedAt: Date.now()
            },
            'font:sw-pwa13'
          );
          tx.objectStore('themes').put(
            {
              id: 'imported:sw-pwa13',
              name: 'SwOfflineTheme',
              kind: 'light',
              colors: { 'editor.background': '#1357ff' },
              tokenColors: [],
              source: 'json',
              addedAt: Date.now()
            },
            'imported:sw-pwa13'
          );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    }, { b64: setiB64 });

    // ── 真离线（context.setOffline）失败面 ──
    await page.context().setOffline(true);
    try {
      // ① 离线展开未加载目录：一次性状态栏提示（BUG-24 修复面）+ 常驻徽标 + 展开回滚
      await openDrawerIfNarrow(page); // 移动端抽屉开着时不可点浮钮收起——本域全程依 BUG-61 自动收抽屉
      const gapRow = page.locator('.vv-tree-row', { hasText: 'gap.bin' });
      await expect(gapRow).toHaveCount(0); // 未加载前子行不在场（负前提）
      await page.locator('.vv-tree-row', { hasText: 'other' }).first().click();
      await expect(page.locator('.vv-statusbar')).toContainText('目录 other 加载失败', { timeout: 10_000 });
      await expect(gapRow).toHaveCount(0); // 失败后子行仍不在场
      // 失败回滚 + 常驻留痕徽标：aria-expanded 在行钮外层的 li[role=treeitem] 上
      // （TSE-07 同款 closest('li') 读法）；徽标是行钮在 li 内的兄弟节点
      const otherRow = page.locator('.vv-tree-row', { hasText: 'other' }).first();
      await expect
        .poll(() => otherRow.evaluate((el) => el.closest('li')?.getAttribute('aria-expanded') ?? ''), {
          timeout: 10_000,
          message: '等待失败回滚（aria-expanded=false）'
        })
        .toBe('false');
      await expect(page.locator('.vv-tree-node-badge')).toBeVisible(); // 常驻留痕徽标
      await expect(page.locator('.vv-tree-node-badge')).toHaveAttribute('aria-expanded', 'false');

      // ② 离线打开文件：有码错误卡（「无法预览此文件」标题 + Failed to fetch 消息）
      await page.locator('.vv-tree-row', { hasText: 'note.txt' }).click();
      await expect(
        page.locator('.vv-error-card', { hasText: '无法预览此文件' }).first()
      ).toBeVisible({ timeout: 15_000 });

      // ③ 离线 reload：SW NavigationRoute 兜底出壳（BUG-15 面）+ 离线字体/主题恢复
      try {
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 });
      } catch {
        // boot 期远端重连探测（3s 超时）等在途活动可致 reload 判定抖动——壳判定交给下方断言
      }
      await expect(page.locator('.vv-tabbar')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('#main-frame-error')).toHaveCount(0);
      // 字体：IDB fonts 记录 → 启动恢复链注册 FontFace（离线无网络仍 loaded）
      await expect
        .poll(() => faceStates('SwOfflineFont'), { timeout: 20_000, message: '离线应恢复 SwOfflineFont FontFace' })
        .toContain('loaded');
      // 设置：fonts.codeSize 16 → style#vv-font CSS 变量注入
      await expect
        .poll(
          () => page.evaluate(() => document.getElementById('vv-font')?.textContent ?? ''),
          { timeout: 20_000 }
        )
        .toContain('--vv-code-font-size: 16px');
      // 主题：appearance='imported:sw-pwa13' → themes store 解析 → style#vv-code-theme 注入
      await expect
        .poll(
          () => page.evaluate(() => document.getElementById('vv-code-theme')?.textContent ?? ''),
          { timeout: 20_000 }
        )
        .toContain('#1357ff');
    } finally {
      await page.context().setOffline(false);
    }
  } finally {
    await fake.close();
  }
});
