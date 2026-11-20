import { test, expect, type Page } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDirText, openFile, waitAppMounted } from './helpers';
import { menuConnectServer } from './tabbar-menu';
import { setComputePolicy } from './settings-center';

/**
 * 代码高亮引擎降级两态与 compute 路由四短路分支域（render-engine-degrade）。
 *
 * 域中文名：代码高亮引擎降级两态 + compute 路由短路分支。
 * 编号段：ENG-RM-（远程兜住）/ ENG-RF-（失败两态）/ ENG-MP-（MetaPanel 排序）/
 * ENG-PC-（策略门）/ ENG-AD-（宣告集合门）/ ENG-AL-（清单别名命中）/
 * ENG-SP-（来源无服务端 path）/ ENG-CP-（服务端无 compute 能力）。
 * 编号避让：既有 ENG-N1/N2/R1/R3 属 b-code-engine-recovery.spec.ts（只锚 hljs 一态），
 * 本域编号段（RM/RF/MP/PC/AD/AL/SP/CP）与之不冲突（rg 核对 apps/web/e2e 全目录）。
 *
 * 场景清单（与 docs/e2e/render-engine-degrade.md §2 一一对应）：
 * - ENG-RM-01：本地清单外语言 + 远程 compute 可用 → 走远程 tree-sitter，
 *   状态栏出 no-grammar-remote 注记（「语言 sql 本地无 grammar，已用远程 tree-sitter」）。
 * - ENG-RF-01：显式 remote 策略下远程高亮失败 → 如实错误卡（RemoteComputeError），
 *   不静默降级 hljs、无降级注记、状态栏无「执行: 远程」。
 * - ENG-RF-02：auto 策略远程失败回退本地、本地亦无 grammar → hljs 兜底 +
 *   no-grammar-hljs 注记（两态闭环的组合面）。
 * - ENG-MP-01：MetaPanel 语言候选「有 grammar 前置」排序——清单内语言构成序列前缀。
 * - ENG-PC-01：compute policy=local → 远程端点零请求（策略门）。
 * - ENG-AD-01：auto 策略 + 语言不在服务端 computeLanguages 宣告集合 → 远程零请求
 *   （宣告集合门）。
 * - ENG-AL-01：grammar 清单的别名命中——lang 串经服务端 X-VV-Lang 头取别名本身
 *   （'sh'）→ 命中 bash 条目的 aliases 分支 → 本地 tree-sitter 生效且无降级注记。
 * - ENG-SP-01：来源无服务端 path（本地注入文件）→ 裁决恒本地、远程零请求。
 * - ENG-CP-01：服务端未宣告 compute 能力（health 无 'compute'）→ 能力门先于策略门，
 *   恒本地、零远程请求（auto 与 remote 同）。
 *
 * 来源 spec/plan：spec E（docs/superpowers/specs/2026-11-12-code-renderer-engine-fixes-design.md
 * §4 ①②③④⑤ 的降级两态面）与 M6 compute 路由面（packages/vviewer-core/src/compute/router.ts
 * 裁决语义）；既有 ENG-N1/N2（b-code-engine-recovery.spec.ts）只锚 hljs 一态，
 * 本域补 no-grammar-remote 一态与四条独立短路分支。
 *
 * 链路源码锚：
 * - 降级两态判定：packages/vviewer-render-text/src/code/renderCode.ts:523
 *   （!hasLocal && computeWhere==='remote' → engineNote=no-grammar-remote）、
 *   :551-560（RemoteComputeError → showErrorCard + engine='plain' + computeWhere=null）、
 *   :566（!hasLocal → engineNote=no-grammar-hljs → hljs 兜底）；
 *   错误身份收敛 apps/web/src/lib/computeResult.ts:21（where==='remote' → RemoteComputeError）。
 * - 清单感知门与远程尝试门：apps/web/src/lib/highlightClient.ts:319-322
 *   （remoteAttempted = !!src && policy!=='local' && (policy==='remote' ||
 *   remoteLanguageAdvertised(lang, loadComputeLanguages()))）、:328-338（清单外跳过 doomed
 *   worker 往返）、:380-382（hasLocalGrammar）；apps/web/src/lib/grammarLayers.ts:40-48
 *   （grammarTableHas：键命中 + aliases 分支 + 未就绪 fail-open）。
 * - compute 裁决：packages/vviewer-core/src/compute/router.ts:82-93
 *   （:88 policy==='local' → local；:89 !hasCompute||!hasRemoteFn → local（先于 :90 的
 *   policy==='remote' 分支）；:91 hasServerPath ? remote : local）、
 *   :29-31（remoteLanguageAdvertised：宣告集合非空且不含该语言 → false）。
 * - 语言串来源链：packages/vviewer-core/src/tree/remote.ts:388（读 x-vv-lang → remoteMeta.lang）
 *   → packages/vviewer-render-text/src/code/index.ts:87（meta.lang 优先于 det.lang）
 *   → packages/vviewer-render-text/src/code/renderCode.ts:87（opts.lang 优先于 detectLanguage）。
 * - 呈现面：apps/web/src/lib/ViewerPane.svelte:85-89/716-717/747-752（注记两态目录键与
 *   轮询上行）、apps/web/src/lib/MetaPanel.svelte:99-108/277（grammarFirst/rest 分组 + datalist）。
 * - 文案：apps/web/src/lib/i18n/catalogs/zh-CN/viewer.ts:46（执行: {where}）/55-56（高亮: …）/
 *   64（no-grammar-remote）/65（no-grammar-hljs）/68-69（远程/本地）。
 *
 * 装置复用声明：helpers.ts（waitAppMounted/openDirText/openFile）、tabbar-menu.ts
 * （menuConnectServer）、settings-center.ts（setComputePolicy）、drawer.ts（树行点击的
 * 窄视口适配由 helpers.openFile 内部承接）。本域不新造通用装置：mini 假服务器在文件内
 * 自建（既有 fake-file-server.ts 无 compute 端点、无 computeLanguages 宣告、无 X-VV-* 头
 * 暴露面，且 SSE 之外无计数字段），serverHarness.ts 走真二进制需 cargo 产物（本域不 spawn）。
 *
 * 断言口径注：
 * - 「按 X 高亮」= .vv-code-pre span[class^="ts-"]（tree-sitter 产物）vs
 *   span[class^="hljs-"]（hljs 兜底产物）；显式 remote 失败时错误卡 replaceChildren 掉
 *   .vv-code-pre（showErrorCard → target.replaceChildren），故「无 hljs span」与
 *   「错误卡在场」是组合判据（静默降级实现下二者必缺其一）。
 * - 降级注记 = .vv-status-engine-note（状态栏被动文本段，经 getMeta.engineNote →
 *   ViewerPane 250ms 轮询通道上行）——轮询断言一律 expect/poll 或带 timeout 的
 *   toContainText/toHaveText。
 * - 降级非失败：错误卡 .vv-error-card 计数 0（降级注记不落错误卡）。
 * - 「远程请求次数」= mini 假服务器对 POST /api/compute/highlight 的服务端计数
 *   （顺序与 body 同源采集，非页面网络栈观测）。
 * - 策略默认即 auto（apps/web/src/lib/stores/settings.ts:168），auto 场景不切策略：
 *   settings-center 的 setComputePolicy 对同值 select 会因草稿未脏而使「应用」钮保持
 *   disabled（SettingsCenter.svelte:370 canApply=dirty），点击必超时——故 auto 面靠默认
 *   生效，local/remote 面才经 setComputePolicy（真实变更 → 草稿脏 → 应用可点）。
 * - 语言选型以 CI e2e 口径为准：ci.yml:190 的同源清单只含 11 语言
 *   （javascript/typescript/bash/html/css/json/python/rust/java/yaml/ocaml），
 *   本地开发树是 34 条全量——所选语言（python/bash 在集内，sql/haskell 不在集内）
 *   两口径同真，且全篇不做依赖清单语言总数的断言。
 */

const PY_SRC = 'def greet(name):\n    return f"hello {name}"\n\n\ngreet("vviewer")\n';

const SQL_SRC = 'SELECT id, name FROM users WHERE id = 42;\n';

const SH_SRC = '#!/bin/sh\nif [ -f "data.txt" ]; then\n  echo "hello vviewer"\nfi\n';

const MD_SRC = '# 演示文档\n\n## 第一节\n\n内容一。\n\n## 第二节\n\n内容二。\n';

// ---------------------------------------------------------------- mini 假服务器

/** 假服务器文件条目（body + 可选响应头——run.sh 靠 x-vv-lang 把 lang 串钉成别名本身） */
interface MiniFile {
  body: string;
  headers?: Record<string, string>;
}

interface MiniServerOptions {
  /** /api/health 的 capabilities 数组（'compute' 缺席即服务端无 compute 能力） */
  capabilities: string[];
  /** /api/health 的 computeLanguages（缺席即集合未知＝auto 保持先试远程） */
  computeLanguages?: string[];
  /** 假服务器文件表（路径 → 条目） */
  files: Record<string, MiniFile>;
  /** POST /api/compute/highlight 响应形态：'ok' 正常 200 / 'error' 500 */
  highlightMode: 'ok' | 'error';
}

interface MiniServer {
  base: string;
  host: string;
  /** /api/compute/highlight 请求采集（计数 + body 的 path/lang） */
  highlightRequests: Array<{ path: string | null; lang: string | null }>;
  close: () => Promise<void>;
}

/**
 * mini 假服务器（域内自建，端点集仿 e2e/fake-file-server.ts 并补三处）：
 * - /api/compute/highlight：计数 + body 采集（协议 {path,lang} → {intervals,captures}，
 *   核对 apps/web/src/lib/highlightClient.ts:259-287 与 packages/vviewer-core/src/compute/
 *   remote.ts:59-88 的紧凑编码解码）；
 * - /api/health 的 computeLanguages 宣告（server/core/src/health.rs:16-17 形状）；
 * - X-VV-Lang 响应头 + Access-Control-Expose-Headers（真实服务端 server/src/lib.rs:164-182
 *   以 CorsLayer expose_headers（:178-180）暴露 x-vv-lang/x-vv-encoding——非 Expose 头在
 *   CORS 下浏览器读不到，前端 remote.ts:388 会拿到 null）。
 * 另：POST /api/compute/highlight 带 content-type: application/json → 非简单请求必经
 * CORS 预检，故本服务器实现 OPTIONS 预检分支（真实服务端由 axum CorsLayer 放行）。
 */
async function startMiniServer(opts: MiniServerOptions): Promise<MiniServer> {
  const highlightRequests: MiniServer['highlightRequests'] = [];
  const cors: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Expose-Headers': 'x-vv-lang, x-vv-encoding',
    'Access-Control-Max-Age': '600'
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    if (url.pathname === '/api/health') {
      const payload: { capabilities: string[]; computeLanguages?: string[] } = {
        capabilities: opts.capabilities
      };
      if (opts.computeLanguages !== undefined) payload.computeLanguages = opts.computeLanguages;
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
      return;
    }
    if (url.pathname === '/api/ticket') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ticket: 'e2e-mini' }));
      return;
    }
    if (url.pathname === '/api/events') {
      // SSE 挂起不帧：EventSource 建链成功且不触发 watch-error 降级（remote.ts:149-150/289/305
      // 的 watch 换票与 EventSource 通道）——先例 e2e/fake-file-server.ts:31-36
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      return;
    }
    if (url.pathname === '/api/tree') {
      const p = (url.searchParams.get('path') ?? '').replace(/^\/+|\/+$/g, '');
      const prefix = p === '' ? '' : `${p}/`;
      const entries = new Map<string, 'dir' | 'file'>();
      for (const key of Object.keys(opts.files)) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const head = rest.split('/')[0] ?? '';
        if (head === '') continue;
        entries.set(head, rest.includes('/') ? 'dir' : 'file');
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          entries: [...entries].map(([name, kind]) => ({
            name,
            kind,
            ...(kind === 'file'
              ? { size: Buffer.byteLength(opts.files[`${prefix}${name}`]?.body ?? '', 'utf8') }
              : {})
          }))
        })
      );
      return;
    }
    if (url.pathname === '/api/file') {
      const p = (url.searchParams.get('path') ?? '').replace(/^\/+|\/+$/g, '');
      const file = opts.files[p];
      if (file === undefined) {
        res.writeHead(404, cors);
        res.end('no such file');
        return;
      }
      res.writeHead(200, {
        ...cors,
        ...(file.headers ?? {}),
        'Content-Type': 'text/plain; charset=utf-8'
      });
      res.end(file.body);
      return;
    }
    if (url.pathname === '/api/compute/highlight') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      req.on('end', () => {
        let body: { path?: unknown; lang?: unknown };
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            path?: unknown;
            lang?: unknown;
          };
        } catch {
          body = {};
        }
        highlightRequests.push({
          path: typeof body.path === 'string' ? body.path : null,
          lang: typeof body.lang === 'string' ? body.lang : null
        });
        if (opts.highlightMode === 'error') {
          res.writeHead(500, { ...cors, 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'compute unavailable' }));
          return;
        }
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
        // 区间 [0,6) 覆盖 SQL 文本首词 SELECT（capture 'keyword' → span.ts-keyword）
        res.end(JSON.stringify({ intervals: [[0, 6, 0]], captures: ['keyword'] }));
      });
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
    highlightRequests,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  };
}

/** 假服务器文件表：sql（清单外，服务端宣告）、py（清单内）、run.sh（X-VV-Lang: sh 别名） */
const SERVER_FILES: Record<string, MiniFile> = {
  'query.sql': { body: SQL_SRC },
  'query.py': { body: PY_SRC },
  'query2.py': { body: PY_SRC },
  'run.sh': { body: SH_SRC, headers: { 'X-VV-Lang': 'sh' } }
};

/** 连接 mini 假服务器（标签栏融合菜单「连接服务器」→ 填址 → 连接）。
 * 连接成功判据 = 远程来源树的行在场（store 创建 + listChildren 成功） */
async function connectMini(page: Page, fake: MiniServer): Promise<void> {
  await menuConnectServer(page);
  await page.getByLabel('服务器地址').fill(fake.base);
  await page.getByRole('button', { name: '连接', exact: true }).click();
  await expect(page.locator('.vv-tree-row', { hasText: 'query.sql' })).toHaveCount(1, {
    timeout: 20_000
  });
}

/** 等 tree-sitter 产物上屏（ts-* span 到达 = 合并 grammar 清单已就位 + 本地 worker 可用） */
async function waitTreeSitter(page: Page): Promise<void> {
  await expect
    .poll(() => page.locator('.vv-code-pre span[class^="ts-"]').count(), { timeout: 30_000 })
    .toBeGreaterThan(0);
}

/**
 * 打开代码文件并等「激活 tab + 首行标记上屏」——helpers.openFile 只等 tab 存在，
 * 而断言面向激活 tab 的视图：切 tab 后旧视图的 span 可能仍在 DOM（ts-* 计数假阳性），
 * 故补等激活态与内容标记（标记取各文件首行，互不重叠）。
 */
async function openCodeFile(page: Page, name: string, marker: string): Promise<void> {
  await openFile(page, name);
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-code-pre')).toContainText(marker, { timeout: 30_000 });
}

/** 最近一次高亮调试记录（window.__vvLastHighlight*，apps/web/src/lib/highlightClient.ts:239-245） */
async function readHighlightDebug(
  page: Page
): Promise<{ ok: boolean; lang: string; ms: number }> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __vvLastHighlightOk?: boolean;
      __vvLastHighlightLang?: string;
      __vvLastHighlightMs?: number;
    };
    return {
      ok: w.__vvLastHighlightOk === true,
      lang: w.__vvLastHighlightLang ?? '',
      ms: w.__vvLastHighlightMs ?? -1
    };
  });
}

test.beforeEach(async ({ page }) => {
  // CI e2e 构建注入单基 CDN（ci.yml:211 VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/），
  // 该 host 在 e2e 环境不可达（既有噪音）——主动 abort 使合并 grammar 清单恒为「同源一层」，
  // ENG-MP-01 的分组基准（页内 fetch 同源 manifest）与应用侧合并表同源可判。
  await page.route('**/cdn.grammars.test/**', (route) => route.abort());
});

// ---------------------------------------------------------------- ENG-RM-01

test('ENG-RM-01：本地清单外语言 + 远程 compute 可用 → 走远程 tree-sitter，状态栏出 no-grammar-remote 注记', async ({
  page
}) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    computeLanguages: ['sql'],
    files: SERVER_FILES,
    highlightMode: 'ok'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // 清单预热：python 未被服务端宣告（auto 下走纯本地），ts-* 到达 = 合并清单已就位
    // （清单未就绪时 grammarTableHas fail-open=true → 不注记，grammarLayers.ts:40-48）
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    // 目标：sql（清单外 + 服务端已宣告）→ 裁决走远程 tree-sitter
    await openCodeFile(page, 'query.sql', 'SELECT');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 远程', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveText(
      '语言 sql 本地无 grammar，已用远程 tree-sitter',
      { timeout: 20_000 }
    );
    // 降级非失败：不落错误卡
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // 远程端点恰 1 次且 lang 串为 sql（remoteHighlight 的 body {path,lang}）
    expect(fake.highlightRequests.length).toBe(1);
    expect(fake.highlightRequests[0]?.lang).toBe('sql');
    expect(fake.highlightRequests[0]?.path).toBe('query.sql');
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-RF-01

test('ENG-RF-01：显式 remote 策略下远程高亮失败 → 如实错误卡（RemoteComputeError），不静默降级 hljs', async ({
  page
}) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    computeLanguages: ['sql'],
    files: SERVER_FILES,
    highlightMode: 'error'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // 清单预热（auto 默认策略下 python 未被宣告 → 纯本地，不产生远程请求）
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    // 切显式 remote 策略（真实变更 → 设置中心草稿脏 → 应用可点）
    await setComputePolicy(page, 'remote');
    // 失败面：错误卡会 replaceChildren 掉 .vv-code-pre，故此处不等 pre 内容
    await openFile(page, 'query.sql');
    await expect(page.locator('.vv-tab.active', { hasText: 'query.sql' })).toBeVisible({
      timeout: 20_000
    });
    // 真失败：RemoteComputeError → 错误卡（服务端错误信息在场）
    const card = page.locator('.vv-error-card');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.locator('.vv-error-detail')).toContainText('HTTP 500');
    // 显式 remote 失败不静默降级 hljs（错误卡 replaceChildren 掉 .vv-code-pre，
    // 故「无 hljs span」与「错误卡在场」是组合判据）
    await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
    // 真失败非降级：无降级注记（renderCode.ts:566 的 no-grammar-hljs 分支在
    // RemoteComputeError 之后 return）
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    // 失败后 computeWhere 归 null → 状态栏无「执行: 远程」
    await expect(page.locator('.vv-statusbar')).not.toContainText('执行: 远程', { timeout: 20_000 });
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-RF-02

test('ENG-RF-02：auto 策略远程失败回退本地、本地亦无 grammar → hljs 兜底 + no-grammar-hljs 注记', async ({
  page
}) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    computeLanguages: ['sql'],
    files: SERVER_FILES,
    highlightMode: 'error'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // 清单预热（auto 默认策略）
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    // sql：远程失败 → auto 回退本地 → 本地清单亦无 grammar → hljs 兜底
    await openCodeFile(page, 'query.sql', 'SELECT');
    await expect
      .poll(() => page.locator('.vv-code-pre span[class^="hljs-"]').count(), { timeout: 30_000 })
      .toBeGreaterThan(0);
    await expect(page.locator('.vv-code-pre span[class^="ts-"]')).toHaveCount(0);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: hljs', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveText(
      '语言 sql 无 tree-sitter grammar（当前资源清单），已用 hljs 兜底',
      { timeout: 20_000 }
    );
    // 降级非失败：不落错误卡
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // auto 只试一次远程（不重试）
    expect(fake.highlightRequests.length).toBe(1);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-MP-01

test('ENG-MP-01：MetaPanel 语言候选「有 grammar 前置」排序——清单内语言构成序列前缀，清单外全在后', async ({
  page
}, testInfo) => {
  testInfo.skip(testInfo.project.name !== 'chromium', '右栏分段切换器为桌面专属面（移动 project 跳过）');
  test.setTimeout(120_000);
  await waitAppMounted(page);
  await openDirText(page, 'mp-code', 'warm.py', PY_SRC);
  await openDirText(page, 'mp-doc', 'doc.md', MD_SRC);
  // 清单预热：python 走本地 tree-sitter（ts-* 到达 = 合并清单已就位）
  await openCodeFile(page, 'warm.py', 'def greet');
  await waitTreeSitter(page);
  // md TOC → 右栏出现「目录」段钮
  await openFile(page, 'doc.md');
  await expect(page.locator('.vv-tab.active', { hasText: 'doc.md' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-markdown')).toBeVisible({ timeout: 20_000 });
  const tocBtn = page.locator('.vv-right-switch-btn', { hasText: '目录' });
  await expect(tocBtn).toBeVisible({ timeout: 20_000 });
  // 「目录」→「属性」强制 MetaPanel 重新创建（langNames 是组件实例期常量，
  // 首挂载时清单未就绪 → fail-open → 不分组）
  await tocBtn.click();
  await expect(page.locator('.meta-lang-input')).toHaveCount(0); // 目录段在场 → 属性面板已卸载
  const metaBtn = page.locator('.vv-right-switch-btn', { hasText: '属性' });
  await expect(metaBtn).toBeVisible();
  await metaBtn.click();
  await expect(page.locator('.meta-lang-input')).toBeVisible({ timeout: 20_000 });
  // datalist 候选序列（DOM 顺序）
  const seq = await page
    .locator('#vv-lang-datalist option')
    .evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  expect(seq.length).toBeGreaterThan(0);
  // 分组基准：当前同源 manifest（键 + aliases，与 grammarTableHas 同口径；
  // 不写死语言总数——CI 11 语言集与本地 34 条全量皆成立）
  const manifest = await page.evaluate(async () => {
    const res = await fetch('/grammars/manifest.json');
    const body = (await res.json()) as { grammars?: Record<string, { aliases?: string[] }> };
    return body.grammars ?? {};
  });
  const inManifest = (name: string): boolean => {
    const key = name.toLowerCase();
    for (const [lang, entry] of Object.entries(manifest)) {
      if (lang.toLowerCase() === key) return true;
      if ((entry.aliases ?? []).some((a) => a.toLowerCase() === key)) return true;
    }
    return false;
  };
  const grammarFirst = seq.filter(inManifest);
  const rest = seq.filter((n) => !inManifest(n));
  expect(grammarFirst.length).toBeGreaterThan(0);
  expect(rest.length).toBeGreaterThan(0);
  // 分组语义 [..grammarFirst,..rest]：清单内语言构成序列前缀
  expect(seq).toEqual([...grammarFirst, ...rest]);
  // 反向判据：未实现分组时 haskell（清单外）会先于 rust（清单内）
  expect(seq).toContain('rust');
  expect(seq).toContain('haskell');
  expect(seq.indexOf('rust')).toBeLessThan(seq.indexOf('haskell'));
});

// ---------------------------------------------------------------- ENG-PC-01

test('ENG-PC-01：compute policy=local → 远程端点零请求（裁决的策略门）', async ({ page }) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    // python 亦在宣告集合内：本条只由策略门短路（宣告集合门若同时短路，
    // 本条与 ENG-AD-01 不可区分——策略门失效亦零请求 → 恒真断言）
    computeLanguages: ['sql', 'python'],
    files: SERVER_FILES,
    highlightMode: 'ok'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    await setComputePolicy(page, 'local');
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 本地', { timeout: 20_000 });
    // 本地命中，非降级
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // 策略门短路：远程端点零请求
    expect(fake.highlightRequests.length).toBe(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-AD-01

test('ENG-AD-01：auto 策略 + 语言不在服务端 computeLanguages 宣告集合 → 远程零请求（避免白发 400 再回退）', async ({
  page
}) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    computeLanguages: ['sql'],
    files: SERVER_FILES,
    highlightMode: 'ok'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // policy 默认即 auto（不切策略：同值 select 会使设置中心「应用」钮保持 disabled）
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 本地', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // 宣告集合门短路：未宣告语言不发远程请求（零 400 往返）
    expect(fake.highlightRequests.length).toBe(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-AL-01

test('ENG-AL-01：grammar 清单的别名命中——lang 串取别名本身（sh）→ 命中 bash 的 aliases 分支 → 本地 tree-sitter 生效且无降级注记', async ({
  page
}) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    computeLanguages: ['sql'],
    files: SERVER_FILES,
    highlightMode: 'ok'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // 清单预热：清单未就绪则 grammarTableHas fail-open → 别名分支零触达
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    // run.sh：服务端 X-VV-Lang: sh → lang 串为别名本身（扩展名推断会得 'bash'，
    // 那是清单键分支、与 ENG-PC-01/ENG-AD-01 重复——故本条必须由响应头驱动）
    await openCodeFile(page, 'run.sh', 'bin/sh');
    // 高亮调试记录（record 在 routeHighlight 落定时写）：lang 串为别名本身 'sh'
    await expect.poll(async () => (await readHighlightDebug(page)).lang, { timeout: 30_000 }).toBe('sh');
    await expect
      .poll(async () => (await readHighlightDebug(page)).ok, { timeout: 30_000 })
      .toBe(true);
    // 本地 tree-sitter 生效（bash 的 wasm 经别名解析）
    await expect(page.locator('.vv-code-pre span[class^="ts-"]').first()).toBeVisible({
      timeout: 20_000
    });
    await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
    // 别名命中不算清单外 → 不出 no-grammar-hljs 注记
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // 本地命中：远程端点零请求
    expect(fake.highlightRequests.length).toBe(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-SP-01

test('ENG-SP-01：来源无服务端 path（本地注入文件）→ 裁决恒本地、远程端点零请求', async ({ page }) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    computeLanguages: ['sql', 'python'],
    files: SERVER_FILES,
    highlightMode: 'ok'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // 两个本地（非服务器）文件：策略切换对已打开文件不回溯，故分文件各跑一次
    await openDirText(page, 'sp-a', 'spa.py', PY_SRC);
    await openDirText(page, 'sp-b', 'spb.py', PY_SRC);
    // —— auto（默认）——
    await openCodeFile(page, 'spa.py', 'def greet');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 本地', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    expect(fake.highlightRequests.length).toBe(0);
    // —— remote（显式远程）——
    await setComputePolicy(page, 'remote');
    await openCodeFile(page, 'spb.py', 'def greet');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 本地', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    expect(fake.highlightRequests.length).toBe(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-CP-01

test('ENG-CP-01：服务端未宣告 compute 能力 → 能力门先于策略门：恒本地、零远程请求（auto 与 remote 同）', async ({
  page
}) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    // 无 'compute' 能力且不宣告 computeLanguages（集合未知＝auto 保持先试远程，
    // 故本条只由能力门短路）
    capabilities: ['file-server'],
    files: SERVER_FILES,
    highlightMode: 'ok'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // —— auto（默认）——
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 本地', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    expect(fake.highlightRequests.length).toBe(0);
    // —— remote（显式远程：无能力时也回落本地）——
    await setComputePolicy(page, 'remote');
    await openCodeFile(page, 'query2.py', 'def greet');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 本地', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveCount(0);
    expect(fake.highlightRequests.length).toBe(0);
  } finally {
    await fake.close();
  }
});
