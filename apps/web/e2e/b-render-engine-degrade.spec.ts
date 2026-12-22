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
 *   状态栏出 no-grammar-remote 注记（「语言 cabal 本地无 grammar，已用远程 tree-sitter」）。
 * - ENG-RM-02：>2MB 远程文件走窗口流式（lazy chunk）——文件读通道按 Range 返 206 切片，
 *   compute/highlight 按 body.range 回 baseLine（区间基准），滚到第 200 行后
 *   chunk(startLine=200) 仍走远程 tree-sitter（零回落 hljs）。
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
 * - 窗口流式（>2MB）链路锚（ENG-RM-02）：分派侧
 *   packages/vviewer-core/src/dispatch/dispatcher.ts:592-619（rangeCapable 来源走
 *   StreamCtx：size=source.size、head 探测窗、read 闭包透传区间）、
 *   packages/vviewer-render-text/src/code/index.ts:102-105（size>2MB → 窗口路径）、
 *   packages/vviewer-render-text/src/code/strategy.ts:89/109-113（TREE_SITTER_MAX_BYTES
 *   = 2MB；>2MB 且 ≤200MB → lazy）；渲染侧
 *   packages/vviewer-render-text/src/code/renderCodeWindowed.ts:437-499（chunk 路由：
 *   :447 router+computeSrc 门、:450 携 {startLine,lineCount} 调路由、:475 baseLine 与
 *   请求 startLine 不符（或区间越出 chunk 长度）→ 落行级 hljs 兜底、:480-493 合并区间
 *   并置 no-grammar-remote 注记）；路由侧
 *   apps/web/src/lib/highlightRouter.ts:82-160（:114-127 请求体携 range、:130-133 读
 *   baseLine、缺字段兜 0、:140-146 解码 + 会话缓存）、区间平移
 *   packages/vviewer-highlight/src/lines.ts:185-195（mergeChunkLines 按 baseLine 平移）。
 *   文件读通道：packages/vviewer-core/src/tree/remote.ts:377-397（Range: bytes=start-end
 *   透传，206 回区间字节）。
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
 * - 语言选型与盘面选择面解耦（cxx 全量自建 2026-12-01 起，本地盘面为 296 语言全量，
 *   CI e2e 口径 ci.yml:190 为 11 语言最小集）：清单外前提由「结构缺席」语言构造——
 *   cabal/mint 在 languages.json 在册但其 grammar 仓不在 grammar-builder build-list，
 *   任何自建盘面恒不在清单；清单内前提用 python/bash（两口径同真），全篇不做依赖
 *   清单语言总数的断言。（原载体 sql/haskell 在全量盘面已入清单，前提失效。）
 */

const PY_SRC = 'def greet(name):\n    return f"hello {name}"\n\n\ngreet("vviewer")\n';

// cabal 载体内容沿用 SQL 形态文本：远程应答区间为合成值（与内容无关），断言定点
// [0,6)='SELECT'，扩展名 .cabal 才是清单外语义的驱动面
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
  /** /api/compute/highlight 请求采集（计数 + body 的 path/lang + range 基准）
   *  startLine = 请求体 range.startLine（无 range 字段 = 全文件请求 → null）；
   *  baseLine = 本次响应的区间基准（无 range 分支 = null） */
  highlightRequests: Array<{
    path: string | null;
    lang: string | null;
    startLine: number | null;
    baseLine: number | null;
  }>;
  /**
   * /api/file 的**全部**读采集（每请求一条：区间 + 响应状态）。
   *
   * - status 206 = 按 Range 窗切片；status 200 = **无 Range 头的全量读**（客户端
   *   退回整文件拉取的形态）。
   * - 无 Range 头的 200 分支**必须入采集**：只收 206 条目时「每次都是 206」是
   *   同义反复（恒真），证不了「读通道确为 Range 切片」。
   */
  fileReads: Array<{ path: string; start: number; end: number; status: number }>;
  close: () => Promise<void>;
}

/**
 * mini 假服务器（域内自建，端点集仿 e2e/fake-file-server.ts 并补四处）：
 * - /api/compute/highlight：计数 + body 采集（协议 {path,lang} → {intervals,captures}，
 *   核对 apps/web/src/lib/highlightClient.ts:259-287 与 packages/vviewer-core/src/compute/
 *   remote.ts:59-88 的紧凑编码解码）；ENG-RM-02 起增 body.range 分支：回
 *   {intervals,captures,baseLine}（baseLine = range.startLine），区间相对 chunk 首行；
 * - /api/health 的 computeLanguages 宣告（server/core/src/health.rs:16-17 形状）；
 * - X-VV-Lang 响应头 + Access-Control-Expose-Headers（真实服务端 server/src/lib.rs:164-182
 *   以 CorsLayer expose_headers（:178-180）暴露 x-vv-lang/x-vv-encoding——非 Expose 头在
 *   CORS 下浏览器读不到，前端 remote.ts:388 会拿到 null）；
 * - /api/file 的 Range 读：Range: bytes=start-end → 206 + Content-Range + Accept-Ranges
 *   + Content-Length（形态照 b-stream-resilience-helpers.ts 的 serveSlice；真实服务端
 *   server/core/src/file.rs:99-114 同形），206 响应仍带文件自身的 X-VV-* 头；
 *   **无 Range 头的 200 全量分支同样入采集**（fileReads）——只采 206 时「每次都是
 *   206」是恒真断言，证不了「读通道确为 Range 切片」。
 * 另：POST /api/compute/highlight 带 content-type: application/json → 非简单请求必经
 * CORS 预检，故本服务器实现 OPTIONS 预检分支（真实服务端由 axum CorsLayer 放行）。
 */
async function startMiniServer(opts: MiniServerOptions): Promise<MiniServer> {
  const highlightRequests: MiniServer['highlightRequests'] = [];
  const fileReads: MiniServer['fileReads'] = [];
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
      const bytes = Buffer.from(file.body, 'utf8');
      // Range 读（ENG-RM-02 装置一）：Range: bytes=start-end → 206 + Content-Range +
      // Accept-Ranges + Content-Length（窗内字节原样交付）；无 Range → 200 全量。
      // 真实服务端同形：server/core/src/file.rs:83-114（206 窗 + Content-Range）。
      const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
      if (range !== null) {
        const start = Number(range[1]);
        const end = Math.min(Number(range[2]), bytes.length - 1);
        if (!Number.isFinite(start) || start >= bytes.length || start > end) {
          res.writeHead(416, { ...cors, 'Content-Range': `bytes */${bytes.length}` });
          res.end();
          return;
        }
        const slice = bytes.subarray(start, end + 1);
        fileReads.push({ path: p, start, end, status: 206 });
        res.writeHead(206, {
          ...cors,
          ...(file.headers ?? {}),
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(slice.length),
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${bytes.length}`
        });
        res.end(slice);
        return;
      }
      // 无 Range 头 = 全量读（客户端退回整文件拉取）——**入采集**：断言「读通道
      // 确为 Range 切片」要能看见这类退化读，否则「每次都是 206」恒真
      fileReads.push({ path: p, start: 0, end: bytes.length - 1, status: 200 });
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
        let body: { path?: unknown; lang?: unknown; range?: unknown };
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            path?: unknown;
            lang?: unknown;
            range?: unknown;
          };
        } catch {
          body = {};
        }
        // range 分支（ENG-RM-02 装置二）：body.range.startLine = chunk 首行的全文件
        // 0 基行号（apps/web/src/lib/highlightRouter.ts:121-126 随参透传）——响应
        // 区间相对 chunk 首行，基准由响应体 baseLine 表达（渲染侧 renderCodeWindowed.ts:475
        // 以 baseLine 与请求 startLine 比对，不符即落行级 hljs 兜底）。
        const rawRange = body.range;
        const startLine =
          typeof rawRange === 'object' &&
          rawRange !== null &&
          typeof (rawRange as { startLine?: unknown }).startLine === 'number' &&
          Number.isFinite((rawRange as { startLine: number }).startLine)
            ? (rawRange as { startLine: number }).startLine
            : null;
        const record: MiniServer['highlightRequests'][number] = {
          path: typeof body.path === 'string' ? body.path : null,
          lang: typeof body.lang === 'string' ? body.lang : null,
          startLine,
          baseLine: null
        };
        highlightRequests.push(record);
        if (opts.highlightMode === 'error') {
          res.writeHead(500, { ...cors, 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'compute unavailable' }));
          return;
        }
        // 区间 [0,6) 覆盖 SQL 文本首词 SELECT（capture 'keyword' → span.ts-keyword）
        const payload: { intervals: number[][]; captures: string[]; baseLine?: number } = {
          intervals: [[0, 6, 0]],
          captures: ['keyword']
        };
        if (startLine !== null) {
          payload.baseLine = startLine;
          record.baseLine = startLine;
        }
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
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
    fileReads,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  };
}

/** 假服务器文件表：cabal（清单外·结构缺席，服务端宣告）、py（清单内）、run.sh（X-VV-Lang: sh 别名） */
const SERVER_FILES: Record<string, MiniFile> = {
  'query.cabal': { body: SQL_SRC },
  'query.py': { body: PY_SRC },
  'query2.py': { body: PY_SRC },
  'run.sh': { body: SH_SRC, headers: { 'X-VV-Lang': 'sh' } }
};

/**
 * >2MB 的 .cabal 载体夹具（ENG-RM-02）：40 000 行 × 64B = 2 560 000B ≈ 2.44MiB >
 * TREE_SITTER_MAX_BYTES（2MiB，packages/vviewer-render-text/src/code/strategy.ts:89）
 * → 走窗口流式（lazy chunk）路径而非整文件 tree-sitter 路径。
 * 程序生成（不把 2.5MB 字面量写进 spec）；每行首词恒为 SELECT —— 远程应答的区间
 * [0,6) 恰覆盖 chunk 首行首词（capture 'keyword' → span.ts-keyword），故任意
 * chunk（含 startLine=200 的那个）的首行着色形态一致，断言可定点到具体行号。
 * 内容沿用 SQL 形态文本（区间合成与语法无关）；清单外语义由 .cabal 扩展名驱动。
 */
function buildBigCabal(rows: number): string {
  const head = 'SELECT id, name FROM users WHERE id = 42; -- ';
  const line = `${head}${'x'.repeat(63 - head.length)}\n`; // 恰 64B/行（含换行）
  return line.repeat(rows);
}

/** 连接 mini 假服务器（标签栏融合菜单「连接服务器」→ 填址 → 连接）。
 * 连接成功判据 = 远程来源树的行在场（store 创建 + listChildren 成功） */
async function connectMini(page: Page, fake: MiniServer): Promise<void> {
  await menuConnectServer(page);
  await page.getByLabel('服务器地址').fill(fake.base);
  await page.getByRole('button', { name: '连接', exact: true }).click();
  await expect(page.locator('.vv-tree-row', { hasText: 'query.cabal' })).toHaveCount(1, {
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
    computeLanguages: ['cabal'],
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
    // 目标：cabal（清单外·结构缺席 + 服务端已宣告）→ 裁决走远程 tree-sitter
    await openCodeFile(page, 'query.cabal', 'SELECT');
    await waitTreeSitter(page);
    await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 远程', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveText(
      '语言 cabal 本地无 grammar，已用远程 tree-sitter',
      { timeout: 20_000 }
    );
    // 降级非失败：不落错误卡
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // 远程端点恰 1 次且 lang 串为 cabal（remoteHighlight 的 body {path,lang}）
    expect(fake.highlightRequests.length).toBe(1);
    expect(fake.highlightRequests[0]?.lang).toBe('cabal');
    expect(fake.highlightRequests[0]?.path).toBe('query.cabal');
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- ENG-RM-02

/**
 * ENG-RM-02：>2MB 远程文件走窗口流式（lazy chunk）路由——两套装置：
 * ① 文件读通道 Range → 206 切片（server/core/src/file.rs:83-114 同形）；
 * ② compute/highlight 按 body.range 回 baseLine（区间相对 chunk 首行，基准由响应体
 *    表达——highlightRouter.ts:121-133；206 只在文件读通道，compute 是 POST body
 *    range，恒 200）。
 *
 * 打红点：服务端把 baseLine 错回 0（旧服务端 wholeFile 应答形态）→ 渲染侧
 * renderCodeWindowed.ts:475 命中 → 该 chunk 落行级 hljs 兜底 → ts-* 计数 0 /
 * hljs-* 计数 >0 → 用例变红。
 */
test('ENG-RM-02：>2MB 远程文件懒 chunk 路由——文件读通道 206 切片 + compute body range/baseLine 对齐（零回落 hljs）', async ({
  page
}) => {
  test.setTimeout(180_000);
  const BIG_ROWS = 40_000; // 40 000 × 64B = 2 560 000B > 2MiB（TREE_SITTER_MAX_BYTES）
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    computeLanguages: ['cabal'],
    files: { ...SERVER_FILES, 'big.cabal': { body: buildBigCabal(BIG_ROWS) } },
    highlightMode: 'ok'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // 清单预热：python 未被服务端宣告（auto 下走纯本地），ts-* 到达 = 合并清单已就位
    // （清单未就绪时 grammarTableHas fail-open=true → 注记与判定全失真）
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    // 打开 >2MB 的 big.cabal → 窗口流式路径（code/index.ts:102-105 size>2MB → 窗口）
    await openFile(page, 'big.cabal');
    await expect(page.locator('.vv-tab.active', { hasText: 'big.cabal' })).toBeVisible({
      timeout: 20_000
    });
    const pre = page.locator('.vv-code-pre');
    await expect(pre).toBeVisible({ timeout: 30_000 });
    // 索引推进到 EOF（行数上屏）——滚动高度据此定档，未到 EOF 时 scrollTop 会被钳
    await expect(page.locator('.vv-statusbar')).toContainText(`行: ${BIG_ROWS}`, { timeout: 60_000 });
    // 首块 chunk（startLine=0）远程命中 → ts-* 产物上屏（窗口路径的远程分支）
    await expect(pre.locator('span[class^="ts-"]').first()).toBeVisible({ timeout: 30_000 });
    // 滚到第 200 行（chunk 粒度 200 行 → chunkKey=200；首块 chunkKey=0 无区分度）。
    // 行高 20px（codeSize 13 → round(13×1.5)=20，theme.ts:369-371）
    await pre.evaluate((el) => {
      el.scrollTop = 200 * 20;
    });
    // 第 200 行（0 基行号 → data-line="200"）是 chunk(startLine=200) 的首行：
    // 该 chunk 的远程区间落在它身上，文本为行首词 SELECT
    const line200 = pre.locator('.vv-code-line[data-line="200"]');
    await expect(line200).toBeVisible({ timeout: 30_000 });
    await expect(line200.locator('span[class^="ts-"]').first()).toHaveText('SELECT', {
      timeout: 30_000
    });
    // 零回落 hljs：整页无行级 hljs 兜底产物（baseLine 错回 0 即此面翻红）
    await expect(pre.locator('span[class^="hljs-"]')).toHaveCount(0);
    // 状态栏：执行位置 = 远程；注记 = 语言 cabal 本地无 grammar，已用远程 tree-sitter
    await expect(page.locator('.vv-statusbar')).toContainText('执行: 远程', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveText(
      '语言 cabal 本地无 grammar，已用远程 tree-sitter',
      { timeout: 20_000 }
    );
    // 降级非失败：不落错误卡
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // 装置一：文件读通道确为 Range 切片（每次都是 206 窗响应，非 200 全量）
    // 采集含假服务器的**无 Range 200 分支**（见 fileReads doc）→ 本组断言是真
    // 判据：客户端退回整文件拉取即出现 200 条目 → 变红（此前只采 206，
    // 「每次都是 206」是恒真的同义反复）。
    expect(fake.fileReads.length).toBeGreaterThan(0);
    expect(fake.fileReads.filter((r) => r.status === 206).length).toBeGreaterThan(0);
    // 大文件（>2MB 窗口流式路径）的读：每次都是 206 窗——「内存有界」属性的
    // 承重断言（整量 200 读 = 整文件拉取回归）
    const bigReads = fake.fileReads.filter((r) => r.path === 'big.cabal');
    expect(bigReads.length).toBeGreaterThan(0);
    expect(
      bigReads.filter((r) => r.status === 200),
      'big.cabal 出现 200 全量读（>2MB 窗口流式退化为整文件拉取）'
    ).toEqual([]);
    expect(
      fake.fileReads.filter((r) => r.status === 200),
      '文件读通道出现 200 全量读（Range 切片选路回归）'
    ).toEqual([]);
    // 装置二：compute 请求带 range，且每个响应的 baseLine 与请求的 range.startLine 恒等
    const ranged = fake.highlightRequests.filter((r) => r.startLine !== null);
    expect(ranged.length).toBeGreaterThan(0);
    // 出现 >0 的 startLine → 确证走的是懒 chunk（首块 startLine=0）而非整文件通道
    expect(ranged.some((r) => (r.startLine ?? 0) > 0)).toBe(true);
    for (const r of ranged) {
      expect(r.baseLine).toBe(r.startLine);
    }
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
    computeLanguages: ['cabal'],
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
    await openFile(page, 'query.cabal');
    await expect(page.locator('.vv-tab.active', { hasText: 'query.cabal' })).toBeVisible({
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
    computeLanguages: ['cabal'],
    files: SERVER_FILES,
    highlightMode: 'error'
  });
  try {
    await waitAppMounted(page);
    await connectMini(page, fake);
    // 清单预热（auto 默认策略）
    await openCodeFile(page, 'query.py', 'def greet');
    await waitTreeSitter(page);
    // cabal：远程失败 → auto 回退本地 → 本地清单亦无 grammar（结构缺席）→ hljs 兜底
    await openCodeFile(page, 'query.cabal', 'SELECT');
    await expect
      .poll(() => page.locator('.vv-code-pre span[class^="hljs-"]').count(), { timeout: 30_000 })
      .toBeGreaterThan(0);
    await expect(page.locator('.vv-code-pre span[class^="ts-"]')).toHaveCount(0);
    await expect(page.locator('.vv-statusbar')).toContainText('高亮: hljs', { timeout: 20_000 });
    await expect(page.locator('.vv-status-engine-note')).toHaveText(
      '语言 cabal 无 tree-sitter grammar（当前资源清单），已用 hljs 兜底',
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
  // 反向判据：未实现分组时 mint（清单外·结构缺席）会先于 rust（清单内）
  expect(seq).toContain('rust');
  expect(seq).toContain('mint');
  expect(seq.indexOf('rust')).toBeLessThan(seq.indexOf('mint'));
});

// ---------------------------------------------------------------- ENG-PC-01

test('ENG-PC-01：compute policy=local → 远程端点零请求（裁决的策略门）', async ({ page }) => {
  test.setTimeout(120_000);
  const fake = await startMiniServer({
    capabilities: ['file-server', 'compute'],
    // python 亦在宣告集合内：本条只由策略门短路（宣告集合门若同时短路，
    // 本条与 ENG-AD-01 不可区分——策略门失效亦零请求 → 恒真断言）
    computeLanguages: ['cabal', 'python'],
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
    computeLanguages: ['cabal'],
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
    computeLanguages: ['cabal'],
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
    computeLanguages: ['cabal', 'python'],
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

// ---------------------------------------------------------------- ENG-INJ-01/02
// C-B6 补锚（2026-12-23 残余收口批）：**真实**注入嵌入高亮——矩阵 C-B6 残余
// 「真实嵌入高亮如 html 内 js/css、markdown 围栏注入无 e2e」。既有 GRF-04/08 只
// mock injections.scm 的缺失面（查询资产加载机制），ENG-AL-01 只锚清单别名；
// 本组在真实盘面（html/markdown 语法 + 注入查询 + 内嵌语言 wasm 全在场）打开
// 载体文件，断言内嵌区域的捕获类来自**子语法**的查询（html 基础查询与 markdown
// 主语法查询都不产 @keyword.function / @variable.other.member 形态捕获——类名
// 即注入归属的直接判据）。本地注入通道（ENG-SP-01 同款，无服务端 path），
// 裁决恒本地 tree-sitter。markdown 围栏腿按 manifest 条目存在性门控（CI 11 语
// 盘面无 markdown → 整例跳过，TSS-03 同款口径；本地全量 296 语在跑）。

/** 经状态栏「打开方式」切「代码/文本」渲染器（html/md 默认渲染器不是 code——
 * b-real-tree-sitter.spec.ts switchHtmlToCodeRenderer 同款装置的本文件自备副本） */
async function switchToCodeRenderer(page: Page): Promise<void> {
  const openwith = page.locator('.vv-status-openwith');
  await expect(openwith).toBeVisible({ timeout: 20_000 });
  await openwith.click();
  const picker = page.locator('.vv-status-picker');
  await expect(picker).toBeVisible();
  await picker.getByRole('menuitem', { name: '代码/文本' }).click();
  await expect(picker).toHaveCount(0);
}

test('ENG-INJ-01：html 内嵌 <script>/<style> 真实注入——内嵌 js/css 各归其子语法捕获（C-B6）', async ({
  page
}) => {
  test.setTimeout(120_000);
  await waitAppMounted(page);
  const html = [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '  <style>',
    '    body { color: crimson; background: ivory; }',
    '  </style>',
    '</head>',
    '<body>',
    '  <p>injection demo</p>',
    '  <script>',
    '    function greet(name) {',
    '      return "hello " + name;',
    '    }',
    '    greet("injection");',
    '  </script>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
  await openDirText(page, 'enginj', 'inj-embed.html', html);
  await openFile(page, 'inj-embed.html');
  await switchToCodeRenderer(page);
  await expect(page.locator('.vv-tab.active', { hasText: 'inj-embed.html' })).toBeVisible({
    timeout: 20_000
  });
  await expect(page.locator('.vv-code-pre')).toContainText('function greet', {
    timeout: 30_000
  });
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', {
    timeout: 30_000
  });
  await expect(page.locator('.vv-statusbar')).toContainText('语言: html', { timeout: 30_000 });

  // 内嵌 js 面：`function` 的 keyword 捕获来自 javascript 子语法（html 基础查询
  // 不产该捕获——注入归属判据）；内嵌 css 面：选择器 tag 捕获与值 constant 来自
  // css 子语法（2026-12-23 页内探针实证：css 查询的属性名捕获实际呈 ts-variable
  // ——`:36` 的条件 @variable 模式覆盖 `:33` 的 @variable.other.member；类名即
  // 注入归属判据，html 基础查询对 style raw_text 无任何捕获）
  const fnLine = page.locator('.vv-code-line', { hasText: 'function greet' });
  await expect(fnLine.locator('span[class*="ts-keyword"]').first()).toBeVisible({
    timeout: 20_000
  });
  const cssLine = page.locator('.vv-code-line', { hasText: 'color: crimson' });
  await expect(cssLine.locator('span[class*="ts-tag"]').first()).toBeVisible({
    timeout: 20_000
  });
  await expect(
    cssLine.locator('span[class*="ts-constant"]').first(),
    'css 值（crimson）的 constant 捕获来自 css 子语法'
  ).toBeVisible();
  await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('ENG-INJ-02：markdown 围栏注入真实高亮——fenced block 按信息串装配子语法（C-B6；CI 11 语盘面无 markdown 整例跳过）', async ({
  page
}) => {
  test.setTimeout(120_000);
  await waitAppMounted(page);
  const manifest = await page.request.get('/grammars/manifest.json');
  expect(manifest.ok(), '同源 /grammars/manifest.json 应 200').toBeTruthy();
  const table = ((await manifest.json()) as { grammars?: Record<string, unknown> }).grammars ?? {};
  if (table.markdown === undefined) {
    test.skip(true, '当前盘面 manifest 无 markdown grammar（CI 11 语集）→ 围栏注入腿整例跳过');
  }
  const md = [
    '# 注入演示',
    '',
    '```javascript',
    'function fenceGreet(name) {',
    '  return "hi " + name;',
    '}',
    '```',
    '',
    '正文段落。',
    ''
  ].join('\n');
  await openDirText(page, 'enginj', 'inj-fence.md', md);
  await openFile(page, 'inj-fence.md');
  await switchToCodeRenderer(page);
  await expect(page.locator('.vv-tab.active', { hasText: 'inj-fence.md' })).toBeVisible({
    timeout: 20_000
  });
  await expect(page.locator('.vv-code-pre')).toContainText('function fenceGreet', {
    timeout: 30_000
  });
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', {
    timeout: 30_000
  });
  await expect(page.locator('.vv-statusbar')).toContainText('语言: markdown', {
    timeout: 30_000
  });

  // 围栏内容面：`function` 的 keyword 捕获来自 javascript 子语法（markdown 主语法
  // 查询不产该捕获——injection.language 信息串装配的归属判据）
  const fenceLine = page.locator('.vv-code-line', { hasText: 'function fenceGreet' });
  await expect(fenceLine.locator('span[class*="ts-keyword"]').first()).toBeVisible({
    timeout: 20_000
  });
  // 围栏外的 md 主语法仍由 markdown 查询着色（ATX 标题捕获——markdown highlights）
  const h1 = page.locator('.vv-code-line', { hasText: '注入演示' });
  await expect(h1.locator('span[class^="ts-"]').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});
