import { test, expect, type Page } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { tabNamed, waitAppMounted } from './helpers';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';
import { MENU_POP, openMenu } from './tabbar-menu';

/**
 * STR 域（size 回填）：SSE changed / 手动刷新后的 FileSource.size 回填与回落 e2e。
 *
 * 被测面（apps/web/src/lib/tabsModel.svelte.ts）：
 * - refreshPaths（:435）：SSE changed 与手动刷新同通道（serverConnect.svelte.ts:88 /
 *   TabBarMenu.svelte:212 两处调用点）；开头 storeRevisions 自增（:440）驱动左栏
 *   树重建（AppShell.svelte:715 treeKey → :1271 {#key treeKey} 重挂 FileTree，
 *   重挂后 TreeNodeRow 展开态复位 → 树只重新列举根目录）。
 * - ≤1MB 面（:454-470）：size 已知且 ≤FULL_LIMIT（1_048_576）→ rev++ 且
 *   source.size 置 undefined（失效域）→ 重渲染时 dispatcher 侧 size 视为未知
 *   （dispatcher.ts:399-406 跳过 ≤1MB 全量物化分支，只做 8KB head 探测）→
 *   hex 渲染器走 size 未知的全量回退读（hex.ts:795-800 ctx.read 全区间），
 *   增长字节自然上屏；该面不进回填通道（无父目录 tree 请求、无增长提示）。
 * - >1MB 面（:460-462 → :472 → backfillStreamingSizes :578-617）：按父目录分组
 *   listChildren（同目录多 tab 单次请求）→ 条目 size 为有限数且与快照不同 →
 *   copy-on-write 回填 source.size（检出增长再经注入钩子提示「文件已变更」，
 *   tabsModel.svelte.ts:610-613）→ 随后 rev++ 触发恰一轮重渲染（回填先于 rev++，
 *   :611 → :614）。
 * - D8（2026-12-22 残余收口）：回填域统一为「size === undefined（≤1MB 失效后的
 *   失效态 / 打开时树面无 size 的未知态）或 > 1MB 已知」——失效后的 tab 下一次
 *   changed 不再漏出回填队列（修复前旧条件 `size != null && size > FULL_LIMIT`
 *   使失效域吃掉 size 快照后永久失去回填与增长提示）；size === null（真正未知，
 *   如 URL 来源）不进队列、立即 rev++，失效改写守卫仍 `!= null` 不改写。
 * - 回落（:578-583 store 缺失/无 listChildren；:595-600 listChildren 抛错）：放弃
 *   回填、即时 rev++，重渲染仍按陈旧 size 收口，无增长提示。
 * - size 未知（树面条目缺 size）：:603-609 的 typeof fresh.size==='number' 判否 →
 *   不回填、仅 rev++（同样按陈旧 size 收口）。
 * - direct S3/DAV 挂载的 watch 调用点（openFlow.svelte.ts:261 createDirectMountStore
 *   的 store.watch 接线）：DirectStore.watch 契约为立即 onError（watch 恒不支持）
 *   → 回调只 console.warn 不置全局降级旗标——直连来源无 SSE 推送、手动刷新可用
 *   （STR-DIRECT-01 语义锚，按产品现状登记）。
 *
 * 域内自建装置（不抽公共 helper、不 import 他域文件）：假 vviewer 服务器
 * （/api/health、/api/ticket、/api/events SSE 挂连登记 + notifyChanged 注入
 * changed 帧、/api/tree 条目带 size（可省略）/按父目录精确路径 500 失败门、
 * /api/file 206 精确切片且钳 end=min(req.end, len-1)）+ 请求日志自记 pathname/
 * query/Range 头/HTTP 状态/响应体字节/响应体文本（响应体字节按实测切片长度记，
 * 业务读计数据此做「读体过大 / 未按新 size 收口」类断言）。
 *
 * 断言纪律：每个断言都能被一处产品行为变更打红（详见 docs/e2e/sse-size-backfill.md）。
 */

/** 树面条目汇报的 size：数值 = 正常汇报；'omit' = 条目不带 size 字段（size 未知形态） */
type TreeSize = number | 'omit';

interface StrFakeFile {
  bytes: Uint8Array;
  treeSize: TreeSize;
}

/** 请求日志条目（服务器侧自记，不依赖页面网络栈——SW 拦截面不受影响） */
interface StrLogEntry {
  method: string;
  pathname: string;
  /** ?path= 查询参数（/api/tree 的目录、/api/file 的文件路径；根目录为 ''） */
  path: string;
  /** Range 请求头（null = 未带 Range） */
  range: string | null;
  status: number;
  /** 响应体字节数 */
  respBytes: number;
  /** 响应体文本（仅 JSON 类响应记录；二进制体只记字节数） */
  respText: string | null;
}

interface StrFakeServer {
  base: string;
  host: string;
  /** 覆盖某路径的实体字节与树面 size 汇报 */
  setFile(path: string, file: { bytes?: Uint8Array; treeSize?: TreeSize }): void;
  /** 布防：/api/tree?path=<dir> 精确路径返回 <status>（其余路径照常 200） */
  armTreeFailure(dir: string, status: number): void;
  /** 向全部挂连 SSE 客户端注入 changed 帧 */
  notifyChanged(paths: string[]): void;
  /** 向全部挂连 SSE 客户端注入 watch-error 降级帧（服务端 watcher 故障语义） */
  emitWatchError(): void;
  /** 当前挂连的 SSE 客户端数（判 SSE 通道已就绪） */
  sseClientCount(): number;
  /** 当前日志长度（变更前后分界标记） */
  mark(): number;
  logsSince(mark: number): StrLogEntry[];
  close(): Promise<void>;
}

const MB = 1024 * 1024;

/**
 * 探针读 Range：dispatcher 每轮渲染必发一次 head 探测读
 * （HEAD_SIZE=8192 → bytes=0-8191，dispatcher.ts:63/:403；size 已知且 ≤1MB 时
 * 该轮走 pumpFull 单窗读、不发探针读——故「探针读条数」= 「渲染轮数」）。
 * 窗口块读（bytes=0-65535 等 64KB 块）与探针读可区分（块读终点为块尾）。
 */
const PROBE_RANGE = 'bytes=0-8191';

/** ≤1MB 且 size 已知时的 pumpFull 单窗读 Range（dispatcher.ts:93-94，FULL_CHUNK=4MB > 文件长） */
const PUMP_FULL_RANGE = 'bytes=0-65535';

/**
 * 合成文件字节：前 split 字节 0x41、后段 0x42（增长区布点）。
 * 末行偏移 = 总长-16，落在增长区内 → 末行文本含 42（0x42 的十六进制列）。
 */
function makeFile(total: number, split: number): Uint8Array {
  const bytes = new Uint8Array(total);
  bytes.fill(0x41, 0, Math.min(split, total));
  bytes.fill(0x42, Math.min(split, total), total);
  return bytes;
}

/** git 探测通道请求判定（probeGitAvailability 逐级向上探：每级 `.git` 形态判别 + 非
 *  gitdir: 文件回落 `.git/HEAD`——2026-12-22 D1 读序）：非业务读。`.git` 精确段匹配，
 *  `.gitignore` 等 `.git*` 同名文件不误伤。 */
function isGitProbePath(path: string): boolean {
  return path === '.git' || path.endsWith('/.git') || path.startsWith('.git/') || path.includes('/.git/');
}

/** 业务 /api/file 读（剥离 git 探测通道） */
function businessReads(logs: StrLogEntry[]): StrLogEntry[] {
  return logs.filter((l) => l.pathname === '/api/file' && !isGitProbePath(l.path));
}

/** Range 终点（未带 Range = 全量读，视作无界） */
function rangeEnd(entry: StrLogEntry): number {
  const m = entry.range === null ? null : /^bytes=(\d+)-(\d+)$/.exec(entry.range);
  return m === null ? Number.MAX_SAFE_INTEGER : Number(m[2]);
}

/** 某路径的探针读（每渲染轮恰一条） */
function probeReads(logs: StrLogEntry[], path: string): StrLogEntry[] {
  return businessReads(logs).filter((r) => r.path === path && r.range === PROBE_RANGE);
}

/** 某路径业务读的最大 Range 终点（无读时 -1——轮询起点，收口判据的取数面） */
function maxRangeEndOf(logs: StrLogEntry[], path: string): number {
  return businessReads(logs)
    .filter((r) => r.path === path)
    .reduce((m, r) => Math.max(m, rangeEnd(r)), -1);
}

/**
 * 等上一相位的增长提示（4s TTL）在状态条上消退，再清空状态条历史录制器。
 * 清空点必须落在提示消退之后：提示仍在屏时清空历史，下一次 DOM 变更（下一相位的
 * 重渲染活动）会把还在屏上的旧提示文本重新捕获进新历史——相位 D 的「无新提示」
 * 负断言与相位 C 的「新产生」正断言都会被旧提示污染（t7 绿门禁实测，STR-AUTO-01
 * 无此问题因其清空后紧跟的是正断言腿）。
 */
async function waitNoticeGoneAndClearStatusHistory(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (document.querySelector('.vv-statusbar')?.textContent ?? '').includes('文件已变更')
        ),
      { timeout: 15_000, message: '上一相位的增长提示未在 4s TTL 内消退' }
    )
    .toBe(false);
  await page.evaluate(() => {
    (window as unknown as { __vvStatusTexts: string[] }).__vvStatusTexts = [];
  });
}

/** 假 vviewer 文件服务器（域内自建） */
async function startStrFakeServer(): Promise<StrFakeServer> {
  const files = new Map<string, StrFakeFile>();
  const treeFailures = new Map<string, number>();
  const logs: StrLogEntry[] = [];
  const sseClients = new Set<http.ServerResponse>();

  const treeEntries = (dir: string): Array<{ name: string; kind: 'dir' | 'file'; size?: number }> => {
    const out = new Map<string, { name: string; kind: 'dir' | 'file'; size?: number }>();
    for (const [filePath, file] of files) {
      if (dir !== '' && !filePath.startsWith(`${dir}/`)) continue;
      const rel = dir === '' ? filePath : filePath.slice(dir.length + 1);
      const head = rel.split('/')[0]!;
      if (rel.includes('/')) {
        out.set(head, { name: head, kind: 'dir' });
      } else {
        const entry: { name: string; kind: 'dir' | 'file'; size?: number } = { name: head, kind: 'file' };
        if (file.treeSize !== 'omit') entry.size = file.treeSize;
        out.set(head, entry);
      }
    }
    return [...out.values()];
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const cors = { 'Access-Control-Allow-Origin': '*' };
    const pathParam = (url.searchParams.get('path') ?? '').replace(/^\/+|\/+$/g, '');
    const rangeHeader = req.headers.range ?? null;
    const record = (status: number, respBytes: number, respText: string | null): void => {
      logs.push({
        method: req.method ?? 'GET',
        pathname: url.pathname,
        path: pathParam,
        range: rangeHeader,
        status,
        respBytes,
        respText
      });
    };

    if (url.pathname === '/api/health') {
      const body = JSON.stringify({ capabilities: ['file-server'] });
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(body);
      record(200, Buffer.byteLength(body), body);
      return;
    }
    if (url.pathname === '/api/ticket') {
      const body = JSON.stringify({ ticket: 'str-e2e' });
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(body);
      record(200, Buffer.byteLength(body), body);
      return;
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, {
        ...cors,
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      sseClients.add(res);
      res.on('close', () => sseClients.delete(res));
      // 首帧注释：冲刷响应头（writeHead 本身不落 socket），浏览器 EventSource 立即
      // 进入已连接态；注释行不进 onmessage（EventSource 解析器忽略注释）
      res.write(': ping\n\n');
      return; // 保持打开：帧经 notifyChanged 注入
    }
    if (url.pathname === '/api/tree') {
      const failure = treeFailures.get(pathParam);
      if (failure !== undefined) {
        const body = JSON.stringify({ error: `tree ${pathParam} failed` });
        res.writeHead(failure, { ...cors, 'Content-Type': 'application/json' });
        res.end(body);
        record(failure, Buffer.byteLength(body), body);
        return;
      }
      const body = JSON.stringify({ entries: treeEntries(pathParam) });
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(body);
      record(200, Buffer.byteLength(body), body);
      return;
    }
    if (url.pathname === '/api/file') {
      const file = files.get(pathParam);
      if (file === undefined) {
        const body = 'no such file';
        res.writeHead(404, cors);
        res.end(body);
        record(404, Buffer.byteLength(body), null);
        return;
      }
      const bytes = file.bytes;
      const m = rangeHeader === null ? null : /^bytes=(\d+)-(\d+)$/.exec(rangeHeader);
      if (m === null) {
        res.writeHead(200, {
          ...cors,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(bytes.length),
          'Accept-Ranges': 'bytes'
        });
        res.end(bytes);
        record(200, bytes.length, null);
        return;
      }
      const start = Number(m[1]);
      const end = Math.min(Number(m[2]), bytes.length - 1);
      const slice = bytes.subarray(start, end + 1);
      res.writeHead(206, {
        ...cors,
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(slice.length),
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${bytes.length}`
      });
      res.end(slice);
      record(206, slice.length, null);
      return;
    }
    res.writeHead(404, cors);
    res.end();
    record(404, 0, null);
  });

  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    host: `127.0.0.1:${port}`,
    setFile(path, file) {
      const prev = files.get(path);
      files.set(path, {
        bytes: file.bytes ?? prev?.bytes ?? new Uint8Array(0),
        treeSize: file.treeSize ?? prev?.treeSize ?? 'omit'
      });
    },
    armTreeFailure(dir, status) {
      treeFailures.set(dir, status);
    },
    notifyChanged(paths) {
      const frame = `data: ${JSON.stringify({ type: 'changed', paths })}\n\n`;
      for (const client of [...sseClients]) {
        try {
          client.write(frame);
        } catch {
          sseClients.delete(client); // 断连出册，帧由活连承载
        }
      }
    },
    emitWatchError() {
      // 与 notifyChanged 同通道；remote.ts onmessage 收到 {type:'watch-error'} 即
      // close EventSource（不自动重连）并调 error listeners → watchHealth.degraded=true
      const frame = `data: ${JSON.stringify({ type: 'watch-error' })}\n\n`;
      for (const client of [...sseClients]) {
        try {
          client.write(frame);
        } catch {
          sseClients.delete(client);
        }
      }
    },
    sseClientCount() {
      return sseClients.size;
    },
    mark() {
      return logs.length;
    },
    logsSince(mark) {
      return logs.slice(mark);
    },
    close: async () => {
      server.closeAllConnections(); // /api/events 长连接不 end：close() 需配套断连
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  };
}

/**
 * 状态条文本录制器：MutationObserver 记录 .vv-statusbar 的全部历史文本。
 * 用途——「文件已变更」提示只存活 4s（showStatusNotice 默认 duration），点检式
 * 断言会漏检瞬时提示；录制器覆盖整个变更窗口，缺席断言因此不失真。
 */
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

/** 读状态条历史文本（录制器） */
function statusTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __vvStatusTexts: string[] }).__vvStatusTexts);
}

/** 状态条历史里是否出现过匹配文本 */
async function statusEverSeen(page: Page, pattern: RegExp): Promise<boolean> {
  return (await statusTexts(page)).some((t) => pattern.test(t));
}

/** 会话快照（IndexedDB kv 'workspaces'）是否已含指定文件 tab——reload 恢复重连
 *  前置门（persist 异步落盘，不给固定 sleep；b-open-with-more OPEN-03 先例同款）。 */
async function snapshotHasTab(page: Page, name: string): Promise<boolean> {
  return page.evaluate(
    (tabName) =>
      new Promise<boolean>((resolve) => {
        const open = indexedDB.open('vviewer');
        open.onsuccess = () => {
          const db = open.result;
          try {
            const get = db.transaction('kv', 'readonly').objectStore('kv').get('workspaces');
            get.onsuccess = () => {
              const snap = get.result as
                | { workspaces?: { tabs?: { name?: string }[] }[] }
                | undefined;
              const tabs = Array.isArray(snap?.workspaces)
                ? snap.workspaces.flatMap((w) => w.tabs ?? [])
                : [];
              resolve(tabs.some((t) => t.name === tabName));
              db.close();
            };
            get.onerror = () => {
              resolve(false);
              db.close();
            };
          } catch {
            resolve(false);
            db.close();
          }
        };
        open.onerror = () => resolve(false);
      }),
    name
  );
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 文件树行（按 .vv-tree-name 精确名定位，避免目录名/文件名互相命中） */
function treeRow(page: Page, name: string) {
  const exact = new RegExp(`^${escapeRe(name)}$`);
  return page.locator('.vv-tree-row').filter({ has: page.locator('.vv-tree-name', { hasText: exact }) });
}

/** 连接假服务器（TabBarMenu 融合菜单 → 连接服务器 → 表单） */
async function connectFakeServer(page: Page, fake: StrFakeServer): Promise<void> {
  await page.locator('.vv-tabbar-menu .vv-tbmenu-trigger').click();
  await expect(page.locator('.vv-tbmenu-pop')).toBeVisible();
  await page.locator('.vv-tbmenu-pop').getByRole('button', { name: '连接服务器', exact: true }).click();
  const form = page.locator('.vv-tbmenu-pop .vv-server-form');
  await expect(form).toBeVisible();
  await form.getByLabel('服务器地址').fill(fake.base);
  await form.getByRole('button', { name: '连接', exact: true }).click();
  await expect(page.locator('.vv-tab', { hasText: fake.host })).toBeVisible({ timeout: 20_000 });
}

/**
 * 展开目录并打开其中的文件（抽屉断点适配内置）。
 * 目录行点击是 toggle —— 同目录多文件只展开一次（expanded 集合），二次点击会
 * 把目录收起。
 */
async function openTreeFiles(
  page: Page,
  entries: Array<{ dir: string; file: string }>
): Promise<void> {
  const expanded = new Set<string>();
  for (const { dir, file } of entries) {
    const drawer = await openDrawerIfNarrow(page);
    if (!expanded.has(dir)) {
      await treeRow(page, dir).click();
      expanded.add(dir);
    }
    await expect(treeRow(page, file)).toBeVisible({ timeout: 20_000 });
    await treeRow(page, file).click();
    await closeDrawerIfOpened(page, drawer);
    await expect(tabNamed(page, file)).toBeVisible({ timeout: 20_000 });
  }
}

/**
 * 等 SSE 通道挂连**且帧确被浏览器消费**。
 * 两段门：① 服务端挂连计数 > 0（EventSource 已建连）；② 注入一条不命中任何
 * tab 的 changed 帧，待其引发的树重建（storeRevisions++ → 根列举 path=''）出现
 * ——该请求只可能由浏览器侧消费帧后触发，故是「帧已送达并被处理」的浏览器侧
 * 证据（只靠①会把帧注入在浏览器 EventSource 就绪前 → 帧静默丢失）。
 */
async function waitSseReady(page: Page, fake: StrFakeServer): Promise<void> {
  await expect
    .poll(() => fake.sseClientCount(), { timeout: 20_000, message: 'SSE 通道未挂连' })
    .toBeGreaterThan(0);
  const rootsBefore = fake.logsSince(0).filter((l) => l.pathname === '/api/tree' && l.path === '').length;
  fake.notifyChanged(['__heartbeat__/none.bin']); // 不命中任何已开 tab → 只触发树重建
  await expect
    .poll(
      () => fake.logsSince(0).filter((l) => l.pathname === '/api/tree' && l.path === '').length,
      { timeout: 20_000, message: 'SSE 帧未被浏览器消费（心跳帧未引发树重建）' }
    )
    .toBeGreaterThan(rootsBefore);
  await expect(page.locator('.vv-tabbar')).toBeVisible();
}

/** hex 状态行（.vv-hex-status，承载 size 文案 + 结构解析结果） */
function hexStatus(page: Page) {
  return page.locator('.vv-hex-status');
}

/**
 * 等 hex 首屏渲染收口：状态行带上结构解析结果（'· 未知二进制'）——结构解析在
 * hexSource 尾窗 ensure 之后才落，故此信号同时意味着首屏的尾窗读已完成（变更
 * 前后分界标记取在此时，避免把首屏尾窗读误计到变更后）。
 * 耦合面：文案 '· 未知二进制' 出自 hex.ts:750（结构解析失败时为 '· 结构解析失败'）
 * ——文案变更需同步本门（域文档 §6.4 已登记该耦合）。
 */
async function waitHexSettled(page: Page): Promise<void> {
  await expect(hexStatus(page)).toContainText('· 未知二进制', { timeout: 30_000 });
}

// ---------------------------------------------------------------- STR-NEST-01

test('STR-NEST-01: ≤1MB 面 SSE changed 后 size 失效走全量回退读，增长字节上屏且不进回填通道', async ({
  page
}) => {
  test.setTimeout(150_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/small.bin', { bytes: makeFile(64 * 1024, 64 * 1024), treeSize: 64 * 1024 });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'small.bin' }]);
    // 变更前：树面 size=64KB → ≤1MB 面（tabsModel.svelte.ts:468-470 失效域命中）
    await expect(hexStatus(page)).toContainText('64.0 KB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    // 前提判据「变更前 size 快照已知且 ≤1MB」：该形态下 dispatcher 走 pumpFull
    // 单窗读（dispatcher.ts:401-404 → :93-94；远端源传 onReadProgress 故泵路生效，
    // ViewerPane.svelte:911），恰一条 bytes=0-65535 的读（不复发探针读——探针读
    // 只在 size 未知/超限时发）。
    // 若树面 size 未透传到 source.size（FileTree.svelte:19 onopen → AppShell.svelte
    // :1045 addTab），打开即走 size 未知全量回退读（探针读 + 全区间读），本判据
    // 即红 → 「≤1MB 失效域」前提被真正证明，而非因错误原因通过。
    const preReads = businessReads(fake.logsSince(0)).filter((r) => r.path === 'sub/small.bin');
    expect(preReads).toHaveLength(1);
    expect(preReads[0]?.range).toBe(PUMP_FULL_RANGE);
    expect(preReads[0]?.respBytes).toBe(64 * 1024);

    const mark = fake.mark();
    fake.setFile('sub/small.bin', { bytes: makeFile(96 * 1024, 64 * 1024), treeSize: 96 * 1024 });
    fake.notifyChanged(['sub/small.bin']);

    // ① 失效生效：重渲染按实长物化 → 状态行 96.0 KB（未按陈旧 64KB 收口）
    await expect(hexStatus(page)).toContainText('96.0 KB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('64.0 KB');
    // ② 恰一条整文件读（body == 96KB 实长），无读体超过实长（未按旧 size 窗口化）
    await expect
      .poll(
        () =>
          businessReads(fake.logsSince(mark)).filter((r) => r.path === 'sub/small.bin' && r.respBytes === 96 * 1024)
            .length,
        { timeout: 30_000, message: '未观测到整文件全量回退读' }
      )
      .toBeGreaterThanOrEqual(1);
    const reads = businessReads(fake.logsSince(mark)).filter((r) => r.path === 'sub/small.bin');
    expect(Math.max(...reads.map((r) => r.respBytes))).toBeLessThanOrEqual(96 * 1024);
    expect(reads.filter((r) => r.respBytes === 96 * 1024)).toHaveLength(1);
    // ③ 不进回填通道：变更后无父目录 tree 请求（>1MB 面才有 listChildren('sub')）；
    //    树重建只列举根目录（path=''）——缺席断言先证根列举在场，避免恒真
    await expect
      .poll(() => fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === '').length, {
        timeout: 20_000,
        message: '树重建根列举未发生'
      })
      .toBeGreaterThanOrEqual(1);
    expect(fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(0);
    // ④ 增长字节上屏：末行（0x17ff0 = 96KB-16）落在增长区 → 文本含 42
    const dump = page.locator('.vv-hex-dump').first();
    await dump.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(page.locator('.vv-hex-row').filter({ hasText: /^00017ff0/ })).toHaveText(/^00017ff0 {2}42/, {
      timeout: 20_000
    });
    // ⑤ 无增长提示（≤1MB 面不经回填通道 → 无提示钩子调用）；先证状态条在场，
    //    否则「不含」断言会因状态条缺席而恒真
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    // ⑥ 无错误卡片
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // ⑦ 恰一轮重渲染（收尾复核）：探针读每渲染轮恰一条（dispatcher.ts:403），
    //    失效域若退化为「rev++ → 再 rev++」双轮则此计数为 2
    expect(probeReads(fake.logsSince(mark), 'sub/small.bin')).toHaveLength(1);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-BACKFILL-01

test('STR-BACKFILL-01: >1MB 面回填失败（父目录 tree 500）时放弃回填即时重渲染，按陈旧 size 收口且不发增长提示', async ({
  page
}) => {
  test.setTimeout(150_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/big.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'big.bin' }]);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    const mark = fake.mark();
    fake.setFile('sub/big.bin', { bytes: makeFile(3 * MB, 2 * MB), treeSize: 3 * MB });
    fake.armTreeFailure('sub', 500);
    fake.notifyChanged(['sub/big.bin']);

    // ① 回填通道确实发起并失败（tabsModel.svelte.ts:595-600 catch 分支）
    await expect
      .poll(
        () =>
          fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 500).length,
        { timeout: 30_000, message: '未观测到父目录 tree 500' }
      )
      .toBeGreaterThanOrEqual(1);
    // ② 回落即时 rev++ → 重渲染发生：探针读恰一条（每渲染轮一条，dispatcher.ts:403）
    //    ——既证「重渲染已发生」，又证「恰一轮」（双轮则计数为 2）
    await expect
      .poll(() => probeReads(fake.logsSince(mark), 'sub/big.bin').length, {
        timeout: 30_000,
        message: '回落未触发重渲染'
      })
      .toBe(1);
    // ③ 未回填 → 仍按陈旧 size 收口（2.0 MB），不含新 size。
    //    状态行文案本身变更前后同形（陈旧 size 就是 2MB），鉴别力由「配对的
    //    不含 3.0 MB」与「④ 读窗不越陈旧边界」承担（若实现误用新鲜 size，
    //    尾窗读终点会落到 3MB-1 → ④ 即红）
    await expect(hexStatus(page)).toHaveText(/^2\.0 MB ·/);
    await expect(hexStatus(page)).not.toContainText('3.0 MB');
    // ④ 读窗不越陈旧边界（增长区 2MB~3MB 从未被读取）
    const reads = businessReads(fake.logsSince(mark)).filter((r) => r.path === 'sub/big.bin');
    for (const r of reads) {
      expect(rangeEnd(r)).toBeLessThan(2 * MB);
    }
    // ⑤ 回填通道恰一次（byDir 分组：'sub' 一个父目录 → 一次 listChildren）。
    //    计数前提（已知耦合）：树重建重挂 FileTree 后 TreeNodeRow 展开态复位
    //    （TreeNodeRow.svelte:21 局部 $state + AppShell.svelte:715/1271 的
    //    {#key treeKey}）→ 树只重列根目录，不会再列 'sub'；若日后改为展开态
    //    持久化，本计数基线须同步重估
    expect(fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    // ⑥ 无增长提示（回填失败 → 无提示钩子调用）；先证状态条在场，避免恒真
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    // ⑦ 树重建根列举仍 200 → 无「加载失败」提示（失败门只按父目录精确路径布置）
    expect(await statusEverSeen(page, /加载失败/)).toBe(false);
    // ⑧ 失败回落不得落错误卡片
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // ⑨ 恰一轮重渲染（收尾复核，避免快照式计数早于第二轮到达）
    expect(probeReads(fake.logsSince(mark), 'sub/big.bin')).toHaveLength(1);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-BACKFILL-02

test('STR-BACKFILL-02: >1MB 面回填拿到「新鲜条目缺 size」时不回填、只重渲染，仍按陈旧 size 收口且不发增长提示', async ({
  page
}) => {
  test.setTimeout(150_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/big.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'big.bin' }]);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    const mark = fake.mark();
    // 实体换 3MB，但树面条目改为省略 size → 回填拿到的新鲜条目 size 未知
    fake.setFile('sub/big.bin', { bytes: makeFile(3 * MB, 2 * MB), treeSize: 'omit' });
    fake.notifyChanged(['sub/big.bin']);

    // ① 回填通道确实取到列表（200），但条目本身缺 size
    await expect
      .poll(
        () => fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 200).length,
        { timeout: 30_000, message: '未观测到父目录 tree 200' }
      )
      .toBeGreaterThanOrEqual(1);
    const treeHits = fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub');
    const treeBody = JSON.parse(treeHits[treeHits.length - 1]?.respText ?? '{}') as {
      entries: Array<{ name: string; kind: string; size?: number }>;
    };
    const bigEntry = treeBody.entries.find((e) => e.name === 'big.bin');
    expect(bigEntry).toBeDefined();
    expect(bigEntry).not.toHaveProperty('size');
    // ② 只 rev++ → 重渲染按陈旧 size 收口（2.0 MB），不含新 size。状态行文案本身
    //    变更前后同形，鉴别力由配对的不含 3.0 MB 与 ③ 读窗边界承担
    await expect
      .poll(() => probeReads(fake.logsSince(mark), 'sub/big.bin').length, {
        timeout: 30_000,
        message: '未观测到重渲染（探针读）'
      })
      .toBe(1);
    await expect(hexStatus(page)).toHaveText(/^2\.0 MB ·/);
    await expect(hexStatus(page)).not.toContainText('3.0 MB');
    // ③ 读窗不越陈旧边界（实测末字节 2097151）
    const reads = businessReads(fake.logsSince(mark)).filter((r) => r.path === 'sub/big.bin');
    for (const r of reads) {
      expect(rangeEnd(r)).toBeLessThan(2 * MB);
    }
    // ④ 回填通道恰一次（byDir 分组：'sub' 一个父目录 → 一次 listChildren；计数
    //    前提同 BACKFILL-01⑤：树重建后展开态复位、只重列根目录）
    expect(fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    // ⑤ 无增长提示（size 未知 → 不回填 → 无提示钩子调用）；先证状态条在场，避免恒真
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    // ⑥ 无错误卡片
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // ⑦ 恰一轮重渲染（收尾复核）
    expect(probeReads(fake.logsSince(mark), 'sub/big.bin')).toHaveLength(1);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-BACKFILL-03

test('STR-BACKFILL-03: >1MB 面回填按父目录分组，同目录多 tab 合并为一次 listChildren 且三个 tab 各自完成 size 回填', async ({
  page
}) => {
  test.setTimeout(180_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/a.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    fake.setFile('sub/b.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    fake.setFile('other/c.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [
      { dir: 'sub', file: 'a.bin' },
      { dir: 'sub', file: 'b.bin' },
      { dir: 'other', file: 'c.bin' }
    ]);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    const mark = fake.mark();
    for (const p of ['sub/a.bin', 'sub/b.bin', 'other/c.bin']) {
      fake.setFile(p, { bytes: makeFile(3 * MB, 2 * MB), treeSize: 3 * MB });
    }
    fake.notifyChanged(['sub/a.bin', 'sub/b.bin', 'other/c.bin']);

    // ① 同父目录两个 tab 合并为一次 listChildren（tabsModel.svelte.ts:585-592 byDir 分组），
    //    不同父目录各自一次
    await expect
      .poll(
        () =>
          fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub').length +
          fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'other').length,
        { timeout: 30_000, message: '未观测到回填通道的父目录列举' }
      )
      .toBeGreaterThanOrEqual(2);
    // ② 活动 tab（c.bin）的变更轮恰一轮重渲染：探针读恰一条（dispatcher.ts:403）
    await expect
      .poll(() => probeReads(fake.logsSince(mark), 'other/c.bin').length, {
        timeout: 30_000,
        message: '活动 tab 未发生重渲染'
      })
      .toBe(1);
    // ③ 三个 tab 全部完成 copy-on-write 回填（tabsModel.svelte.ts:603-613）→ 各自按新 size 收口
    //    「激活某 tab 恰渲染一轮」以探针读增量判定（dispatcher.ts:403 每轮一条）：
    //    增量口径不依赖此前已渲染几轮（c.bin 已有变更轮），只钉本次激活的轮数
    for (const [name, path] of [
      ['a.bin', 'sub/a.bin'],
      ['b.bin', 'sub/b.bin'],
      ['c.bin', 'other/c.bin']
    ] as const) {
      const probeBefore = probeReads(fake.logsSince(mark), path).length;
      await tabNamed(page, name).click();
      // a11y Task 2：aria-selected 随 role=tab 落内层 .vv-tab-hit（壳 presentation 化）
      await expect(tabNamed(page, name).locator('[role="tab"]')).toHaveAttribute('aria-selected', 'true');
      await expect(hexStatus(page)).toContainText('3.0 MB', { timeout: 30_000 });
      await expect(hexStatus(page)).not.toContainText('2.0 MB');
      await expect(page.locator('.vv-error-card')).toHaveCount(0);
      await expect
        .poll(() => probeReads(fake.logsSince(mark), path).length - probeBefore, {
          timeout: 30_000,
          message: `${name} 激活未渲染或渲染多轮`
        })
        .toBe(1);
    }
    // ④ 回填通道的父目录列举各恰一次（分组契约，不写死请求到达次序；计数前提
    //    同 BACKFILL-01⑤：树重建后展开态复位、只重列根目录）
    expect(fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    expect(fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'other')).toHaveLength(1);
    // ⑤ 回填检出增长 → 提示（顺序随 tab 列表序，不写死具体文件名）
    await expect
      .poll(() => statusEverSeen(page, /文件已变更：(a|b|c)\.bin/), { timeout: 15_000, message: '未见增长提示' })
      .toBe(true);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-SHRINK-01

test('STR-SHRINK-01: >1MB 面文件变小时回填照常生效（按新 size 收口），但增长谓词不成立故不发「文件已变更」提示', async ({
  page
}) => {
  test.setTimeout(150_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/big.bin', { bytes: makeFile(3 * MB, 3 * MB), treeSize: 3 * MB });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'big.bin' }]);
    await expect(hexStatus(page)).toContainText('3.0 MB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    const mark = fake.mark();
    // 实体与树面 size 同步缩为 2MB（两端都 > 1MB，不跨分支边界——跨边界后果见
    // 域文档 §5 的「跨 1MB 分支边界」条目）
    fake.setFile('sub/big.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    fake.notifyChanged(['sub/big.bin']);

    // ① 回填通道确实执行过（tree 200）——证明「无提示」不是因为回填没跑
    await expect
      .poll(
        () => fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 200).length,
        { timeout: 30_000, message: '未观测到父目录 tree 200' }
      )
      .toBeGreaterThanOrEqual(1);
    // ② 回填生效 → 重渲染按新 size 收口（3.0 MB → 2.0 MB）。状态行文案本身
    //    变更前后不同（3.0 → 2.0），此处即有鉴别力
    await expect(hexStatus(page)).toContainText('2.0 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('3.0 MB');
    // ③ 尾窗按新 size 收口：变更后读窗终点恰为 2MB-1（新边界），且不越旧边界
    //    （≤2MB-1 与 ==2MB-1 组合：既禁「越过新边界」，也禁「未按新边界收口」）
    await waitHexSettled(page); // 新实例结构解析收口 → 尾窗读已完成
    const reads = businessReads(fake.logsSince(mark)).filter((r) => r.path === 'sub/big.bin');
    const maxEnd = Math.max(...reads.map(rangeEnd));
    expect(maxEnd).toBeLessThanOrEqual(2 * MB - 1);
    expect(maxEnd).toBe(2 * MB - 1);
    // ④ 回填通道恰一次（byDir 分组：'sub' 一个父目录 → 一次 listChildren；计数
    //    前提同 BACKFILL-01⑤：树重建后展开态复位、只重列根目录）
    expect(fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    // ⑤ grew 谓词不成立 → 无增长提示；先证状态条在场，避免恒真
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    // ⑥ 无错误卡片
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // ⑦ 恰一轮重渲染（收尾复核）
    expect(probeReads(fake.logsSince(mark), 'sub/big.bin')).toHaveLength(1);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-CHANNEL-01

test('STR-CHANNEL-01: 手动刷新通道（TabBarMenu「刷新当前文件」）与 SSE changed 同走 refreshPaths，同样发起父目录 tree 拉取并完成 size 回填', async ({
  page
}) => {
  test.setTimeout(150_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/big.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'big.bin' }]);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    const mark = fake.mark();
    fake.setFile('sub/big.bin', { bytes: makeFile(3 * MB, 2 * MB), treeSize: 3 * MB });
    // 全程不调 notifyChanged（假服务器不推任何帧）——变更只由手动刷新动作触发
    await page.locator('.vv-tabbar-menu .vv-tbmenu-trigger').click();
    await expect(page.locator('.vv-tbmenu-pop')).toBeVisible();
    await page.locator('.vv-tbmenu-pop').getByRole('button', { name: '刷新当前文件' }).click();

    // ① 手动通道同样发起父目录 tree 拉取（TabBarMenu.svelte:212 → tabsModel.svelte.ts:435/:472）
    await expect
      .poll(
        () => fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 200).length,
        { timeout: 30_000, message: '手动刷新未发起父目录 tree 拉取' }
      )
      .toBeGreaterThanOrEqual(1);
    // ② 回填 + 重渲染按新鲜 size 收口（2.0 MB → 3.0 MB）。状态行文案变更前后
    //    不同（2.0 → 3.0），此处即有鉴别力
    await expect(hexStatus(page)).toContainText('3.0 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('2.0 MB');
    // ③ 重渲染确实按新鲜 size 取到尾部（Range 终点 == 3MB-1）
    await expect
      .poll(
        () =>
          businessReads(fake.logsSince(mark)).filter((r) => r.path === 'sub/big.bin' && rangeEnd(r) === 3 * MB - 1)
            .length,
        { timeout: 30_000, message: '未按新 size 取到尾部' }
      )
      .toBeGreaterThan(0);
    // ④ 恰一轮重渲染：探针读恰一条（dispatcher.ts:403，每渲染轮一条）——实现若
    //    退化为「先 rev++ → 回填 → 再 rev++」双轮渲染，此计数为 2 即红
    await expect
      .poll(() => probeReads(fake.logsSince(mark), 'sub/big.bin').length, {
        timeout: 30_000,
        message: '未观测到重渲染（探针读）'
      })
      .toBe(1);
    // ⑤ 回填通道恰一次（手动刷新与 SSE 同为一次 refreshPaths → 一次父目录列举；
    //    计数前提同 BACKFILL-01⑤：树重建后展开态复位、只重列根目录）
    expect(fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    // ⑥ 回填检出增长 → 提示
    await expect
      .poll(() => statusEverSeen(page, /文件已变更：big\.bin/), { timeout: 15_000, message: '未见增长提示' })
      .toBe(true);
    // ⑦ 无错误卡片
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    // ⑧ 恰一轮重渲染（收尾复核）
    expect(probeReads(fake.logsSince(mark), 'sub/big.bin')).toHaveLength(1);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-FILTER-01

test('STR-FILTER-01: SSE 路径过滤（不命中 tab 不刷新/不回填/不提示，命中路径正对照）+ 活动目录 tab 手动刷新全店生效', async ({
  page
}) => {
  test.setTimeout(180_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/a.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    fake.setFile('other/unrelated.bin', { bytes: makeFile(4, 4), treeSize: 4 });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'a.bin' }]);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    // ① 不命中已开 tab 的 changed 帧：refreshPaths 的路径过滤分支
    //    （tabsModel.svelte.ts:448 `!paths.includes(t.source.path) → continue`）——
    //    文件 tab 不 rev++（零业务读/零重渲染）、不进回填通道（无父目录 tree）、
    //    无增长提示。先等 store 级根列举（storeRevisions++ 驱动的树重建）作为
    //    「帧确已送达并被处理」的防空门，否则零读断言可能因帧丢失而恒真。
    const markFilter = fake.mark();
    fake.setFile('sub/a.bin', { bytes: makeFile(3 * MB, 2 * MB), treeSize: 3 * MB });
    fake.notifyChanged(['other/unrelated.bin']);
    await expect
      .poll(
        () => fake.logsSince(markFilter).filter((l) => l.pathname === '/api/tree' && l.path === '').length,
        { timeout: 20_000, message: 'unrelated changed 帧未触发 store 级树重建（帧未被消费）' }
      )
      .toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(800); // 给足若误刷新则重读/重渲落地窗口（brief 800ms 口径）
    expect(
      businessReads(fake.logsSince(markFilter)),
      '不命中已开 tab 的 changed 不得触发业务 /api/file 读'
    ).toHaveLength(0);
    expect(
      fake.logsSince(markFilter).filter((l) => l.pathname === '/api/tree' && l.path === 'sub'),
      '不命中已开 tab 的 changed 不得进入父目录回填通道'
    ).toHaveLength(0);
    expect(
      probeReads(fake.logsSince(markFilter), 'sub/a.bin'),
      '不命中已开 tab 的 changed 不得触发重渲染（探针读）'
    ).toHaveLength(0);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await expect(hexStatus(page)).not.toContainText('3.0 MB');
    // 先证状态条在场（避免「未出现提示」恒真）
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);

    // ② 正对照：命中已开 tab 的 changed 帧照常刷新（回填 + 恰一轮重渲 + 增长提示）
    const markHit = fake.mark();
    fake.notifyChanged(['sub/a.bin']);
    await expect(hexStatus(page)).toContainText('3.0 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('2.0 MB');
    await expect
      .poll(() => probeReads(fake.logsSince(markHit), 'sub/a.bin').length, {
        timeout: 30_000,
        message: '命中路径 changed 未触发重渲染（探针读）'
      })
      .toBe(1);
    expect(
      fake.logsSince(markHit).filter((l) => l.pathname === '/api/tree' && l.path === 'sub').length,
      '命中路径 changed 应进入父目录回填通道'
    ).toBeGreaterThanOrEqual(1);
    await expect
      .poll(() => statusEverSeen(page, /文件已变更：a\.bin/), {
        timeout: 15_000,
        message: '命中路径 changed 未见增长提示'
      })
      .toBe(true);

    // ③ 活动目录 tab 的手动刷新：TabBarMenu.manualRefresh 读到 path='' →
    //    refreshPaths(storeId, []) —— 空 paths 表示「全 store 刷新」（tabsModel.svelte.ts:448
    //    条件 `paths.length > 0` 不成立 → 同 store 文件 tab 不被过滤，照常回填/自增）。
    //    切到初始目录 tab（connectFakeServer 的 addDirStoreTab，名 = fake.host）。
    const dirTab = tabNamed(page, fake.host);
    await dirTab.click();
    await expect(dirTab.locator('[role="tab"]')).toHaveAttribute('aria-selected', 'true');
    fake.setFile('sub/a.bin', { bytes: makeFile(4 * MB, 3 * MB), treeSize: 4 * MB });
    const markDir = fake.mark();
    await openMenu(page);
    await page.locator(MENU_POP).getByRole('button', { name: '刷新当前文件' }).click();
    // /api/tree 请求增加：根列举（store 级树重建）+ 同 store 文件 tab 的父目录回填
    // （若目录 tab 走的是非空 [path] 或空转，path='sub' 不会出现——全店语义的鉴别点）
    await expect
      .poll(
        () => fake.logsSince(markDir).filter((l) => l.pathname === '/api/tree' && l.path === '').length,
        { timeout: 30_000, message: '目录 tab 手动刷新未触发树重建根列举' }
      )
      .toBeGreaterThanOrEqual(1);
    await expect
      .poll(
        () => fake.logsSince(markDir).filter((l) => l.pathname === '/api/tree' && l.path === 'sub').length,
        { timeout: 30_000, message: '目录 tab 手动刷新未对同 store 文件 tab 发起父目录回填（空 paths 全店语义）' }
      )
      .toBeGreaterThanOrEqual(1);
    expect(
      fake.logsSince(markDir).filter((l) => l.pathname === '/api/tree').length,
      '目录 tab 手动刷新应使 /api/tree 请求总数增加'
    ).toBeGreaterThan(0);
    // 切回文件 tab：全店刷新已回填新 size 并上屏（4.0 MB）
    await tabNamed(page, 'a.bin').click();
    await expect(hexStatus(page)).toContainText('4.0 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('3.0 MB');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-AUTO-01

test('STR-AUTO-01: autoRefresh 关闭期 SSE changed 丢弃（零读零重渲无提示），手动刷新仍有效，重开后恢复', async ({
  page
}) => {
  test.setTimeout(180_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/big.bin', { bytes: makeFile(2 * MB, 2 * MB), treeSize: 2 * MB });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'big.bin' }]);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    // 运行期关闭自动刷新：设置中心「自动刷新」组取消勾选 → 应用落盘 autoRefresh=false
    await openSettings(page);
    await gotoGroup(page, '自动刷新');
    await expect(page.locator('.vv-settings-toggle')).toContainText('自动刷新');
    const toggle = page.locator('.vv-settings-toggle input[type="checkbox"]');
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await applySettings(page);
    await closeSettings(page);
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}').autoRefresh)
    ).toBe(false);

    // ① 关闭期 notifyChanged：wireStoreWatch 回调按 autoRefresh 过滤（serverConnect
    //    :89）→ 不调 refreshPaths → 无父目录 tree 拉取、无业务读、无重渲染、无提示
    const markOff = fake.mark();
    fake.setFile('sub/big.bin', { bytes: makeFile(3 * MB, 2 * MB), treeSize: 3 * MB });
    fake.notifyChanged(['sub/big.bin']);
    await page.waitForTimeout(1_500); // 给足 SSE 帧送达 + 若误处理则重读/重渲落地窗口（GIT-04 负缓存同窗口量级）
    expect(businessReads(fake.logsSince(markOff))).toHaveLength(0);
    expect(fake.logsSince(markOff).filter((l) => l.pathname === '/api/tree')).toHaveLength(0);
    await expect(hexStatus(page)).toContainText('2.0 MB');
    await expect(hexStatus(page)).not.toContainText('3.0 MB');
    // 先证状态条在场（避免「未出现提示」恒真）
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);

    // ② 手动刷新「刷新当前文件」不受 autoRefresh 开关限制（TabBarMenu.manualRefresh
    //    直调 refreshPaths）：拉父目录 tree → 回填 3.0 MB + 重渲染 + 增长提示
    const markManual = fake.mark();
    await openMenu(page);
    await page.locator(MENU_POP).getByRole('button', { name: '刷新当前文件' }).click();
    await expect
      .poll(
        () =>
          fake.logsSince(markManual).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 200)
            .length,
        { timeout: 30_000, message: '手动刷新未发起父目录 tree 拉取' }
      )
      .toBeGreaterThanOrEqual(1);
    await expect(hexStatus(page)).toContainText('3.0 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('2.0 MB');
    await expect
      .poll(() => probeReads(fake.logsSince(markManual), 'sub/big.bin').length, {
        timeout: 30_000,
        message: '手动刷新未触发重渲染（探针读）'
      })
      .toBe(1);
    await expect
      .poll(() => statusEverSeen(page, /文件已变更：big\.bin/), { timeout: 15_000, message: '手动刷新未见增长提示' })
      .toBe(true);
    expect(fake.logsSince(markManual).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // ③ 重新开启自动刷新 → SSE changed 恢复生效（无需手动刷新）
    await openSettings(page);
    await gotoGroup(page, '自动刷新');
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await applySettings(page);
    await closeSettings(page);
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}').autoRefresh)
    ).toBe(true);
    // 清状态条录制历史：下一条增长提示须由本次 notifyChanged 新产生
    await page.evaluate(() => {
      (window as unknown as { __vvStatusTexts: string[] }).__vvStatusTexts = [];
    });
    const markOn = fake.mark();
    fake.setFile('sub/big.bin', { bytes: makeFile(4 * MB, 3 * MB), treeSize: 4 * MB });
    fake.notifyChanged(['sub/big.bin']);
    await expect(hexStatus(page)).toContainText('4.0 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('3.0 MB');
    await expect
      .poll(
        () =>
          fake.logsSince(markOn).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 200)
            .length,
        { timeout: 30_000, message: '恢复自动刷新后 SSE 未触发父目录 tree 拉取' }
      )
      .toBeGreaterThanOrEqual(1);
    await expect
      .poll(() => probeReads(fake.logsSince(markOn), 'sub/big.bin').length, {
        timeout: 30_000,
        message: '恢复自动刷新后 SSE 未触发重渲染（探针读）'
      })
      .toBe(1);
    await expect
      .poll(() => statusEverSeen(page, /文件已变更：big\.bin/), {
        timeout: 15_000,
        message: '恢复自动刷新后未见增长提示'
      })
      .toBe(true);
    expect(fake.logsSince(markOn).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-WATCH-01

test('STR-WATCH-01: watch-error 帧置状态栏「自动刷新不可用」；刷新会话恢复重连后提示消失', async ({
  page
}) => {
  test.setTimeout(150_000);
  const fake = await startStrFakeServer();
  try {
    const bytes = new TextEncoder().encode('watch note\n');
    fake.setFile('sub/note.txt', { bytes, treeSize: bytes.length });
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'note.txt' }]);
    await expect(page.locator('.vv-code-pre')).toContainText('watch note', { timeout: 20_000 });
    await waitSseReady(page, fake);

    // ① watch-error 帧（remote.ts onmessage）→ 关闭 EventSource 不自动重连 + 调
    //    error listeners → wireStoreWatch onError 置 watchHealth.degraded=true →
    //    ViewerPane statusbar 显示 viewer.statusbar.watchDegraded「自动刷新不可用」
    fake.emitWatchError();
    const statusbar = page.locator('.vv-statusbar');
    await expect(statusbar).toBeVisible({ timeout: 20_000 });
    await expect(statusbar).toContainText('自动刷新不可用', { timeout: 20_000 });
    await expect
      .poll(() => fake.sseClientCount(), { timeout: 15_000, message: 'watch-error 后旧 SSE 连接未关闭' })
      .toBe(0);
    await page.waitForTimeout(1_200); // > remote.ts 首轮退避 1000ms：确认无自动重连
    expect(fake.sseClientCount()).toBe(0);

    // ② 复位走真实用户路径「刷新页面」：AppShell.restore 以 sessionStorage
    //    lastServer + 会话快照调用 reconnectRemoteStore → 新建 remote store →
    //    wireStoreWatch 创建期复位 watchHealth.degraded=false 并建 SSE watch。
    //    注：同服务器「连接服务器」走存活实例复用分支（connectServer 对同 base +
    //    同 token 的存活 store 只 addDirStoreTab 后 return），不重建 store 不触复位；
    //    reload 才是确定性复位入口。
    await expect
      .poll(() => snapshotHasTab(page, 'note.txt'), { timeout: 20_000, message: '会话快照未落盘 note.txt' })
      .toBe(true);
    await page.reload();
    await expect(tabNamed(page, 'note.txt')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-code-pre')).toContainText('watch note', { timeout: 30_000 });
    await expect(statusbar).toBeVisible({ timeout: 30_000 });
    await expect(statusbar).not.toContainText('自动刷新不可用');
    // 新 SSE 挂连 = 恢复重连的 wireStoreWatch 真执行（store.watch → openEvents）
    await expect
      .poll(() => fake.sseClientCount(), { timeout: 20_000, message: '重连后 SSE watch 未重建' })
      .toBeGreaterThan(0);
    await expect(statusbar).not.toContainText('自动刷新不可用');
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-CROSS-01

test('STR-CROSS-01: 跨 1MB 失效域统一回填——900KB 失效后 changed 经父目录回填新鲜 size（增长提示恰一次），再变更仍回填增长，缩回 <1MB 全量读', async ({
  page
}) => {
  test.setTimeout(300_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/x.bin', { bytes: makeFile(900 * 1024, 900 * 1024), treeSize: 900 * 1024 });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'x.bin' }]);
    await expect(hexStatus(page)).toContainText('900.0 KB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);
    // 前提判据「变更前 size 快照已知且 ≤1MB」（STR-NEST-01 同款）：pumpFull 单窗读
    // 恰 1 条 bytes=0-921599——保证后续相位 A 走的是失效域而非 size 未知全量回退读
    const preReads = businessReads(fake.logsSince(0)).filter((r) => r.path === 'sub/x.bin');
    expect(preReads).toHaveLength(1);
    expect(preReads[0]?.range).toBe('bytes=0-921599');
    expect(preReads[0]?.respBytes).toBe(900 * 1024);

    // —— 相位 A：第一次 changed（900KB → 1.5MB）。≤1MB 已知 → 失效域：即时 rev++ +
    //    size 置 undefined；不进回填通道、无增长提示（与 STR-NEST-01 同面，此处作为
    //    跨域序列的前置腿，产出「失效态」供相位 B 验证 D8 统一回填）
    const markA = fake.mark();
    fake.setFile('sub/x.bin', { bytes: makeFile(1.5 * MB, 900 * 1024), treeSize: 1.5 * MB });
    fake.notifyChanged(['sub/x.bin']);
    await expect(hexStatus(page)).toContainText('1.5 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('900.0 KB');
    await expect
      .poll(() => probeReads(fake.logsSince(markA), 'sub/x.bin').length, {
        timeout: 30_000,
        message: '失效轮未发生重渲染（探针读）'
      })
      .toBe(1);
    // size 失效 → 未知态整文件全量回退读恰 1 条（respBytes == 新实长）
    expect(
      businessReads(fake.logsSince(markA)).filter((r) => r.path === 'sub/x.bin' && r.respBytes === 1.5 * MB)
    ).toHaveLength(1);
    await expect
      .poll(
        () => fake.logsSince(markA).filter((l) => l.pathname === '/api/tree' && l.path === '').length,
        { timeout: 20_000, message: '树重建根列举未发生（帧未被消费防空门）' }
      )
      .toBeGreaterThanOrEqual(1);
    expect(fake.logsSince(markA).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(0);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // —— 相位 B（D8 修复核心）：第二次 changed（实体不变、树面 1.5MB）。失效态
    //    （size === undefined）进回填队列 → 父目录回填新鲜 1.5MB → 增长提示恰一次
    //    → rev++ 恰一次 → 已知 >1MB 流式窗读（无整文件重读、尾窗终点恰 1.5MB-1）
    const markB = fake.mark();
    fake.notifyChanged(['sub/x.bin']);
    await expect
      .poll(
        () => fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub').length,
        { timeout: 30_000, message: '失效态未进入回填通道（D8 统一回填面未生效）' }
      )
      .toBe(1);
    await expect
      .poll(() => statusEverSeen(page, /文件已变更：x\.bin/), {
        timeout: 15_000,
        message: '失效态回填检出增长未见「文件已变更」提示'
      })
      .toBe(true);
    await expect
      .poll(() => probeReads(fake.logsSince(markB), 'sub/x.bin').length, {
        timeout: 30_000,
        message: '回填轮未发生重渲染（探针读）'
      })
      .toBe(1);
    // 读窗按新鲜 size 收口（尾窗终点恰 1.5MB-1），且无整文件重读（窗级增量语义）
    await expect
      .poll(() => maxRangeEndOf(fake.logsSince(markB), 'sub/x.bin'), {
        timeout: 30_000,
        message: '未按新鲜 size 取到尾窗（终点应 1.5MB-1）'
      })
      .toBe(1.5 * MB - 1);
    expect(
      businessReads(fake.logsSince(markB)).filter((r) => r.path === 'sub/x.bin' && r.respBytes === 1.5 * MB)
    ).toHaveLength(0);
    expect(fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // —— 相位 C：第三次 changed（1.5MB → 2MB，已知 >1MB 走既有流式路径）：仍回填
    //    增长（跨域后既有面零回归），提示由本帧新产生（历史在 B 提示消退后清空）
    await waitNoticeGoneAndClearStatusHistory(page);
    const markC = fake.mark();
    fake.setFile('sub/x.bin', { bytes: makeFile(2 * MB, 1.5 * MB), treeSize: 2 * MB });
    fake.notifyChanged(['sub/x.bin']);
    await expect(hexStatus(page)).toContainText('2.0 MB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('1.5 MB');
    await expect
      .poll(() => statusEverSeen(page, /文件已变更：x\.bin/), {
        timeout: 15_000,
        message: '2MB 跨越（已知 >1MB 路径）未见新增长提示'
      })
      .toBe(true);
    await expect
      .poll(() => probeReads(fake.logsSince(markC), 'sub/x.bin').length, {
        timeout: 30_000,
        message: '2MB 轮未发生重渲染（探针读）'
      })
      .toBe(1);
    await expect
      .poll(() => maxRangeEndOf(fake.logsSince(markC), 'sub/x.bin'), {
        timeout: 30_000,
        message: '2MB 轮未按新鲜 size 取到尾窗（终点应 2MB-1）'
      })
      .toBe(2 * MB - 1);
    expect(fake.logsSince(markC).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // —— 相位 D：第四次 changed（2MB → 512KB 缩回 <1MB）：回填照常（新鲜 < 旧，
    //    不发增长提示）→ 写回后已知 ≤1MB → pumpFull 全量单窗读恰 1 条（bytes=0-524287）
    await waitNoticeGoneAndClearStatusHistory(page);
    const markD = fake.mark();
    fake.setFile('sub/x.bin', { bytes: makeFile(512 * 1024, 512 * 1024), treeSize: 512 * 1024 });
    fake.notifyChanged(['sub/x.bin']);
    await expect(hexStatus(page)).toContainText('512.0 KB', { timeout: 30_000 });
    await expect(hexStatus(page)).not.toContainText('2.0 MB');
    await expect
      .poll(
        () => fake.logsSince(markD).filter((l) => l.pathname === '/api/tree' && l.path === 'sub').length,
        { timeout: 30_000, message: '缩小轮未进入回填通道' }
      )
      .toBe(1);
    await expect
      .poll(
        () =>
          businessReads(fake.logsSince(markD)).some(
            (r) => r.path === 'sub/x.bin' && r.range === 'bytes=0-524287' && r.respBytes === 512 * 1024
          ),
        { timeout: 30_000, message: '缩小轮未按新鲜 size 全量单窗读（bytes=0-524287）' }
      )
      .toBe(true);
    expect(
      businessReads(fake.logsSince(markD)).filter((r) => r.path === 'sub/x.bin'),
      '已知 ≤1MB 轮只应有 pumpFull 一条业务读'
    ).toHaveLength(1);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-CROSS-02

test('STR-CROSS-02: 失效态回填失败（父目录 tree 500）→ 回落即时 rev++ 仍未知态全量回退读，不发增长提示', async ({
  page
}) => {
  test.setTimeout(240_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/x.bin', { bytes: makeFile(900 * 1024, 900 * 1024), treeSize: 900 * 1024 });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'x.bin' }]);
    await expect(hexStatus(page)).toContainText('900.0 KB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    // 相位 A：900KB → 2MB changed（≤1MB 已知 → 失效域：即时 rev++ + size 置 undefined，
    // 不进回填通道），产出失效态
    const markA = fake.mark();
    fake.setFile('sub/x.bin', { bytes: makeFile(2 * MB, 900 * 1024), treeSize: 2 * MB });
    fake.notifyChanged(['sub/x.bin']);
    await expect(hexStatus(page)).toContainText('2.0 MB', { timeout: 30_000 });
    await expect
      .poll(() => probeReads(fake.logsSince(markA), 'sub/x.bin').length, {
        timeout: 30_000,
        message: '失效轮未发生重渲染（探针读）'
      })
      .toBe(1);
    expect(fake.logsSince(markA).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // 相位 B（D8 统一回填的失败回落腿）：父目录 tree 布防 500 → changed → 回填通道
    // 发起恰一次且失败 → 回落即时 rev++（恰一轮重渲染）→ size 仍失效 → 未知态整文件
    // 全量回退读；无增长提示、无错误卡
    fake.armTreeFailure('sub', 500);
    const markB = fake.mark();
    fake.notifyChanged(['sub/x.bin']);
    await expect
      .poll(
        () =>
          fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 500)
            .length,
        { timeout: 30_000, message: '失效态未发起回填通道（D8 统一回填面未生效）' }
      )
      .toBe(1);
    await expect
      .poll(() => probeReads(fake.logsSince(markB), 'sub/x.bin').length, {
        timeout: 30_000,
        message: '回填失败回落未即时重渲染（探针读）'
      })
      .toBe(1);
    expect(
      businessReads(fake.logsSince(markB)).filter((r) => r.path === 'sub/x.bin' && r.respBytes === 2 * MB)
    ).toHaveLength(1);
    expect(fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    expect(fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 200))
      .toHaveLength(0);
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-CROSS-03

test('STR-CROSS-03: 失效态回填拿到「新鲜条目缺 size」→ 不写回、即时 rev++ 仍未知态全量回退读，不发增长提示', async ({
  page
}) => {
  test.setTimeout(240_000);
  const fake = await startStrFakeServer();
  try {
    fake.setFile('sub/x.bin', { bytes: makeFile(900 * 1024, 900 * 1024), treeSize: 900 * 1024 });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);
    await openTreeFiles(page, [{ dir: 'sub', file: 'x.bin' }]);
    await expect(hexStatus(page)).toContainText('900.0 KB');
    await waitHexSettled(page);
    await waitSseReady(page, fake);

    // 相位 A：900KB → 2MB changed（≤1MB 已知 → 失效域），产出失效态
    const markA = fake.mark();
    fake.setFile('sub/x.bin', { bytes: makeFile(2 * MB, 900 * 1024), treeSize: 2 * MB });
    fake.notifyChanged(['sub/x.bin']);
    await expect(hexStatus(page)).toContainText('2.0 MB', { timeout: 30_000 });
    await expect
      .poll(() => probeReads(fake.logsSince(markA), 'sub/x.bin').length, {
        timeout: 30_000,
        message: '失效轮未发生重渲染（探针读）'
      })
      .toBe(1);
    expect(fake.logsSince(markA).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // 相位 B（D8 统一回填的条目缺 size 回落腿）：树面条目改省略 size → changed →
    // 回填通道发起（200）但新鲜条目无 size 键 → 不写回、即时 rev++ → 仍未知态整文件
    // 全量回退读（无已知 size 的窗读形态）；无增长提示
    fake.setFile('sub/x.bin', { treeSize: 'omit' });
    const markB = fake.mark();
    fake.notifyChanged(['sub/x.bin']);
    await expect
      .poll(
        () =>
          fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub' && l.status === 200)
            .length,
        { timeout: 30_000, message: '失效态未发起回填通道（D8 统一回填面未生效）' }
      )
      .toBe(1);
    // 证「缺 size」前提：回填拿到的 200 响应体里 x.bin 条目无 size 键（STR-BACKFILL-02
    // 同款判据——排除「写了但没生效」这一错误通过原因）
    const treeHits = fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub');
    const treeBody = JSON.parse(treeHits[treeHits.length - 1]?.respText ?? '{}') as {
      entries: Array<{ name: string; kind: string; size?: number }>;
    };
    const entry = treeBody.entries.find((e) => e.name === 'x.bin');
    expect(entry).toBeDefined();
    expect(entry).not.toHaveProperty('size');
    await expect
      .poll(() => probeReads(fake.logsSince(markB), 'sub/x.bin').length, {
        timeout: 30_000,
        message: '缺 size 回落未即时重渲染（探针读）'
      })
      .toBe(1);
    expect(
      businessReads(fake.logsSince(markB)).filter((r) => r.path === 'sub/x.bin' && r.respBytes === 2 * MB)
    ).toHaveLength(1);
    // 未写回 → 已知 size 的窗读形态不出现：尾窗终点恰 2MB-1 的读缺席（未知态全量
    // 回退读的 Range 终点为无界 MAX_SAFE_INTEGER，不能以「终点 < 2MB-1」判别）
    expect(
      businessReads(fake.logsSince(markB)).some((r) => r.path === 'sub/x.bin' && rangeEnd(r) === 2 * MB - 1),
      'size 仍失效却出现已知 size 尾窗读（终点 2MB-1）——写回守卫失效'
    ).toBe(false);
    expect(fake.logsSince(markB).filter((l) => l.pathname === '/api/tree' && l.path === 'sub')).toHaveLength(1);
    expect(await statusEverSeen(page, /二进制/)).toBe(true);
    expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  } finally {
    await fake.close();
  }
});

// ---------------------------------------------------------------- STR-DIRECT-01

/**
 * 直连 S3 挂载 mock 装置（STR-DIRECT-01 专用，域内自备副本——跨 spec 不得 import，
 * b-mounts-direct-stores.spec.ts 同因同形态）：browser 级 route 拦截 ListObjectsV2
 * XML + 对象 GET（按端口匹配，virtual-host/path-style 两基址形态都收）。
 */
interface DirectS3Mock {
  /** 对象 GET 分发：请求路径尾段 → 实体 */
  files: Record<string, string>;
  /** ListObjectsV2 XML（可变——场景内换树面 size） */
  listXml: string;
  /** list 请求 URL 采集（不含 OPTIONS 预检） */
  listUrls: string[];
  /** 对象 GET Range 头采集（'' = 未带 Range），与 getUrls 同序 */
  getUrls: string[];
  rangeLog: string[];
}

/** 直连 mock 的 CORS 响应头（SigV4 带 authorization/x-amz-* 头 → 触发预检） */
const DIRECT_CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,depth,x-amz-content-sha256,x-amz-date,range',
  'access-control-allow-methods': 'GET,POST,DELETE,PROPFIND,OPTIONS',
  'access-control-expose-headers': 'content-range,content-length,etag'
};

async function mockDirectS3(page: Page, port: number, mock: DirectS3Mock): Promise<void> {
  await page.route(
    (url) => url.port === String(port),
    (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        return void route.fulfill({ status: 200, headers: DIRECT_CORS, body: '' });
      }
      const url = req.url();
      if (url.includes('list-type=2')) {
        mock.listUrls.push(url);
        return void route.fulfill({
          status: 200,
          headers: { ...DIRECT_CORS, 'content-type': 'application/xml' },
          body: mock.listXml
        });
      }
      mock.getUrls.push(url);
      mock.rangeLog.push(req.headers()['range'] ?? '');
      const path = new URL(url).pathname;
      for (const [key, body] of Object.entries(mock.files)) {
        if (path.endsWith(`/${key}`)) {
          return void route.fulfill({ status: 200, headers: DIRECT_CORS, body });
        }
      }
      return void route.fulfill({ status: 404, headers: DIRECT_CORS, body: 'not found' });
    }
  );
}

/** 单文件 ListObjectsV2 XML（顶层条目 + 指定 size——size 与实体字节数须一致） */
function directS3ListXml(key: string, size: number): string {
  return (
    '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
    `<Contents><Key>${key}</Key><Size>${size}</Size></Contents>` +
    '</ListBucketResult>'
  );
}

/** 直连对象 GET 的业务读（URL, Range）对——剥离 git 可用性探测（'.git' 形态两读） */
function directObjectGets(
  mock: DirectS3Mock
): Array<{ url: string; range: string }> {
  return mock.getUrls
    .map((url, i) => ({ url, range: mock.rangeLog[i] ?? '' }))
    .filter((p) => {
      const p2 = new URL(p.url).pathname;
      return !p2.endsWith('/.git') && !p2.includes('/.git/');
    });
}

test('STR-DIRECT-01: direct S3 挂载 watch 调用点语义锚——无 SSE 通道/无未捕获错误，手动刷新可用，失效后经父目录回填新鲜 size（含增长提示）', async ({
  page
}) => {
  // 产品现状口径（语义锚，非缺陷回归）：direct 挂载 store 的 watch 契约为立即
  // onError（DirectStore.watch 恒不支持变更推送），openFlow.svelte.ts:261
  // createDirectMountStore 的接线只 console.warn——不置 watchHealth 全局降级旗标
  // （「自动刷新不可用」是 remote watch-error 专属）、无任何 SSE/EventSource 通道；
  // 手动刷新「刷新当前文件」走 refreshPaths 与 remote 同语义。D8 统一回填对 direct
  // 来源同样成立：size 失效后的手动刷新经父目录 listChildren 回填新鲜 size（S3
  // ListObjectsV2 即其树面），检出增长发「文件已变更」提示。S3 为 direct 类代表
  // （createDirectMountStore 是 S3/DAV/Github/Gitlab 四支共用的单点 watch 接线）。
  test.setTimeout(120_000);
  const pageErrors: Error[] = [];
  page.on('pageerror', (e) => pageErrors.push(e));
  // EventSource 构造录制器：直连来源不得建任何 SSE 通道（比 fetch 录制更准——
  // EventSource 不走 fetch，天然不受应用其它请求污染）
  await page.addInitScript(() => {
    const w = window as unknown as { __vvEventSourceUrls: string[] };
    w.__vvEventSourceUrls = [];
    const Orig = window.EventSource;
    window.EventSource = class extends Orig {
      constructor(url: string | URL, cfg?: EventSourceInit) {
        w.__vvEventSourceUrls.push(String(url));
        super(url, cfg);
      }
    };
  });
  await installStatusRecorder(page);
  const mock: DirectS3Mock = {
    listXml: directS3ListXml('d.bin', 2048),
    files: { 'd.bin': 'A'.repeat(2048) },
    listUrls: [],
    getUrls: [],
    rangeLog: []
  };
  await mockDirectS3(page, 9156, mock);
  await waitAppMounted(page);

  // 建直连挂载（prefix 留空——文件在桶根，父目录 = ''，回填列表与根重建同参但可数）
  await openMenu(page);
  await page.locator('button[aria-label="目录管理"]').click();
  await expect(page.locator('.vv-mounts-manager')).toBeVisible();
  await page.getByRole('button', { name: '＋ 新增挂载' }).click();
  await page.locator('#vv-mm-backend').selectOption('s3');
  await page.locator('#vv-mm-label').fill('锚桶');
  await page.locator('#vv-mm-endpoint').fill('http://127.0.0.1:9156');
  await page.locator('#vv-mm-bucket').fill('bkt');
  await page.locator('#vv-mm-username').fill('AK');
  await page.locator('#vv-mm-secret').fill('SK');
  await page.locator('.vv-mm-form').getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.vv-mm-form')).toHaveCount(0);
  await page.locator('.vv-mm-item', { hasText: '锚桶' }).getByRole('button', { name: '打开', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
  const drawer = await openDrawerIfNarrow(page);
  await expect(treeRow(page, 'd.bin')).toBeVisible({ timeout: 20_000 });
  await treeRow(page, 'd.bin').click();
  await closeDrawerIfOpened(page, drawer);
  await expect(tabNamed(page, 'd.bin')).toBeVisible({ timeout: 20_000 });
  // 打开态：size 快照已知 2048（树面 Size 列透传）→ 已知 ≤1MB pumpFull 单窗读
  await expect(hexStatus(page)).toContainText('2.0 KB', { timeout: 20_000 });
  expect(
    directObjectGets(mock).some((g) => g.range === 'bytes=0-2047'),
    '打开轮未按已知 size 全量单窗读（bytes=0-2047）'
  ).toBe(true);
  // 直连来源语义锚①：per-source「此源不支持变更推送」在场（watch 不支持的产品现状），
  // 且全局降级旗标「自动刷新不可用」不得出现（direct onError 不置全局旗标）
  expect(await statusEverSeen(page, /此源不支持变更推送/)).toBe(true);
  expect(await statusEverSeen(page, /自动刷新不可用/)).toBe(false);

  // 相位 1：实体 2048 → 3072、树面同步 → 手动刷新。已知 ≤1MB → 失效域（即时 rev++，
  // 不进回填通道：list 请求恰 +1 = 根重建），未知态重渲染按实长上屏 3.0 KB，无提示
  mock.files['d.bin'] = 'B'.repeat(3072);
  mock.listXml = directS3ListXml('d.bin', 3072);
  const listsBefore1 = mock.listUrls.length;
  await openMenu(page);
  await page.locator('.vv-tbmenu-pop').getByRole('button', { name: '刷新当前文件' }).click();
  await expect(hexStatus(page)).toContainText('3.0 KB', { timeout: 30_000 });
  await expect(hexStatus(page)).not.toContainText('2.0 KB');
  await expect
    .poll(() => mock.listUrls.length - listsBefore1, {
      timeout: 30_000,
      message: '失效轮 list 请求数异常（≤1MB 已知应只根重建 +1）'
    })
    .toBe(1);
  expect(await statusEverSeen(page, /文件已变更/)).toBe(false);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);

  // 相位 2（D8 统一回填对 direct 来源的成立面）：再次手动刷新（实体/树面不变）。
  // 失效态进回填队列 → 父目录 listChildren（S3 ListObjectsV2）拉新鲜 3072 → 写回 +
  // 增长提示恰一次 → rev++ 恰一轮 → 已知 ≤1MB 全量读；list 请求 +2 = 根重建 +1 与
  // 回填 +1（失效后回填通道重新接通的判别点）
  const listsBefore2 = mock.listUrls.length;
  const getsBefore2 = directObjectGets(mock).length;
  await openMenu(page);
  await page.locator('.vv-tbmenu-pop').getByRole('button', { name: '刷新当前文件' }).click();
  await expect
    .poll(() => mock.listUrls.length - listsBefore2, {
      timeout: 30_000,
      message: '失效态手动刷新未发起回填列表（list 应 +2：根重建 + 回填）'
    })
    .toBe(2);
  // 读形态实况（评审 F1 订正）：mock 对带 Range 的 GET 恒答 200（非 206）→ 打开轮
  // 窗读（bytes=0-2047，rangeCapable 初始 true）即触发 directS3 Range 防线降级
  // （rangeOk=false）。此后：
  // - 相位 1（失效态未知形态）：探针 Range GET（bytes=0-8191，dispatcher 前段）+
  //   无 Range 整对象 GET（streaming 分支 capable=false → readFull → readFullOnce）
  //   两读——并非两读均带 Range；
  // - 相位 2（回填后已知 ≤1MB）：dispatcher ≤1MB 直读分支不发探针，恰一条
  //   readFullOnce 的无 Range 整对象 GET。
  // 「窗口内出现无 Range GET」仅作就绪门（修复前后皆真）；判别式是收尾复核的
  // 「窗口内无任何带 Range 业务 GET」——修复前（失效态不进回填、仍走未知态形态）
  // 该窗口必含探针 Range GET，此断言红（t7-red 实证红于 list +2 同一缺陷面）。
  await expect
    .poll(
      () => directObjectGets(mock).slice(getsBefore2).some((g) => g.range === ''),
      { timeout: 30_000, message: '回填后未出现已知 size 的无 Range 整对象读（就绪门）' }
    )
    .toBe(true);
  await expect
    .poll(() => statusEverSeen(page, /文件已变更：d\.bin/), {
      timeout: 15_000,
      message: 'direct 回填检出增长未见「文件已变更」提示'
    })
    .toBe(true);
  // 收尾复核（判别式，§6.4 口径：先就绪门后精确判）：相位 2 窗口内不得有任何带
  // Range 业务 GET（git 探测两读已剥离）
  expect(
    directObjectGets(mock).slice(getsBefore2).filter((g) => g.range !== ''),
    '相位 2 窗口出现带 Range 业务 GET——回填后已知 size 读形态不符（Range 降级通道应为纯无 Range 读）'
  ).toEqual([]);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);

  // 直连来源语义锚②③：全程零 EventSource（无 SSE 通道）、零未捕获页错误
  expect(await page.evaluate(() => (window as unknown as { __vvEventSourceUrls: string[] }).__vvEventSourceUrls))
    .toEqual([]);
  expect(pageErrors, '直连挂载全程出现未捕获页错误').toEqual([]);
  expect(await statusEverSeen(page, /自动刷新不可用/)).toBe(false);
});


// ---------------------------------------------------------------- STR-TREE-01

test('STR-TREE-01: SSE changed 后树重建展开态复位——用户展开的目录随整树重建收合、打开 tab 不受扰、再展开重拉子树（P-G7）', async ({
  page
}) => {
  test.setTimeout(150_000);
  // P-G7（2026-12-23 残余收口批 Task 18）：refreshPaths 开头的 storeRevisions 自增
  // （tabsModel.svelte.ts:440）驱动 AppShell treeKey → {#key treeKey} 整树重挂
  // （AppShell.svelte:1692）——FileTree/TreeNodeRow 均为重建实例，展开态是局部
  // $state（FileTree.svelte:206 源级折叠、TreeNodeRow.svelte:27 expanded），不持久化、
  // 随重挂复位（源码注释原文「局部 state 不持久化，{#key treeKey} 整树重建时随组件
  // 重建重置」）。既有 STR 用例只把「树重建根列举」当装置前提，未把「用户展开的
  // 目录收合回默认态」钉成用户语义断言——本锚补钉：
  // ① changed 后已展开目录复位（aria-expanded 回 false、子行撤场）；
  // ② 打开中的 tab 不受树重建影响（viewer 域独立于树域）；
  // ③ 重建后重展开照常工作（listChildren 重拉，子行回归）——复位不是「树坏了」。
  const fake = await startStrFakeServer();
  try {
    const txt = (s: string): Uint8Array => new TextEncoder().encode(s);
    fake.setFile('sub/a.txt', { bytes: txt('alpha body\n'), treeSize: 11 });
    fake.setFile('sub/b.txt', { bytes: txt('beta body\n'), treeSize: 10 });
    fake.setFile('other/c.txt', { bytes: txt('gamma body\n'), treeSize: 11 });
    await installStatusRecorder(page);
    await waitAppMounted(page);
    await connectFakeServer(page, fake);

    // SSE 通道先就绪（waitSseReady 的心跳帧本身会引发一次树重建——先于用户展开，
    // 避免把心跳重建误计到 changed 复位腿里）
    await waitSseReady(page, fake);

    // 用户展开 sub/（子行加载在场）——注意目录行点击是 toggle，只点一次。
    // 移动端抽屉纪律：树行点击前先开抽屉（drawer.ts 幂等装置）；收起不点
    // .vv-drawer-toggle（抽屉开着时它被本体盖住，点击永不落地）——依赖打开文件
    // 的 BUG-61 自动收抽屉。
    await openDrawerIfNarrow(page);
    const subRow = treeRow(page, 'sub');
    await subRow.click();
    await expect(treeRow(page, 'a.txt')).toBeVisible({ timeout: 20_000 });
    // aria-expanded 在行钮外层的 li[role=treeitem] 上（TSE-07 同款 closest('li') 读法）
    const subExpanded = (): Promise<string | null> =>
      subRow.evaluate((el) => el.closest('li')?.getAttribute('aria-expanded') ?? null);
    await expect.poll(subExpanded, { timeout: 10_000, message: '展开后 treeitem aria-expanded' }).toBe('true');

    // 打开 a.txt（tab 在场；BUG-61 自动收抽屉——不手动点浮钮收起，见上）
    await treeRow(page, 'a.txt').click();
    await expect(tabNamed(page, 'a.txt')).toBeVisible({ timeout: 20_000 });

    const mark = fake.mark();
    fake.notifyChanged(['sub/a.txt']);

    // ① 树重建根列举在场（正扫防空：先证重建确实发生，复位断言才有解释力）
    await expect
      .poll(
        () => fake.logsSince(mark).filter((l) => l.pathname === '/api/tree' && l.path === '').length,
        { timeout: 20_000, message: 'changed 后树重建根列举未发生' }
      )
      .toBeGreaterThanOrEqual(1);

    // ② 用户展开态复位：sub 行回默认收合（treeitem aria-expanded=false）、子行撤场
    await expect.poll(subExpanded, { timeout: 10_000, message: '重建后 treeitem aria-expanded 复位' }).toBe('false');
    await expect(treeRow(page, 'a.txt')).toHaveCount(0);
    await expect(treeRow(page, 'b.txt')).toHaveCount(0);

    // ③ 打开中的 tab 不受扰（树重建只重挂 FileTree，tab/viewer 域独立）
    await expect(tabNamed(page, 'a.txt')).toBeVisible();

    // ④ 重建后重展开照常：再点一次 sub → listChildren 重拉（path=sub 请求在场）
    //    → 子行回归
    const mark2 = fake.mark();
    await openDrawerIfNarrow(page); // 移动端：重展开前抽屉已随文件打开自动收起
    await subRow.click();
    await expect(treeRow(page, 'a.txt')).toBeVisible({ timeout: 20_000 });
    await expect.poll(subExpanded, { timeout: 10_000, message: '重展开 treeitem aria-expanded' }).toBe('true');
    await expect
      .poll(
        () => fake.logsSince(mark2).filter((l) => l.pathname === '/api/tree' && l.path === 'sub').length,
        { timeout: 20_000, message: '重展开未发起子目录列举' }
      )
      .toBeGreaterThanOrEqual(1);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  } finally {
    await fake.close();
  }
});
