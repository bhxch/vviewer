import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page, type Route } from '@playwright/test';
import { hash8 } from '@bhxch/vviewer-core';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { openMenu } from './tabbar-menu';

/**
 * b-pdf-range —— pdf Range transport 域 e2e 锚（spec §6.6，io-streaming plan5 Task 2；
 * 编写 only——实跑移交统一验证阶段，全局约束）。
 *
 * T1 已落地面（pdf.ts streaming:true + createPdfRangeTransport）：capable + size 已知 +
 * buffer 短于 size（>1MB 探测块形态）→ PDFDataRangeTransport（requestRange → ctx.read
 * 窗段，[begin,end) → ByteRange end 含换算）；回退矩阵（size null → memoizedFullRead 全量
 * 补拉；!rangeCapable / 本地 ≤1MB / ≤1MB → data 路径）；M1 收口（非 abort mid-load 读失败且
 * 文档未开 → loadingTask.destroy → render reject → 错误卡片；abort 静默）。
 *
 * 锚清单（PDF-RANGE-00~10）：
 * - 00 夹具生成器入库守卫（binary 夹具不入库的确定性再生前提）；
 * - 01 渐进锚（远端 R1 通道 + linearized 夹具 + 中段窗口悬挂）：首屏 canvas 出现先于
 *   「全量字节已传」——悬挂带内窗口被请求但永不应答（全量不可达是构造保证而非竞态），
 *   Range 请求下限 + 探测块形态 + 已传字节上界断言；
 * - 02 size 未知回退：树条目/快照双缺 size（b-save-as DL-PROG-02 同款形态）→
 *   memoizedFullRead 单次全量补拉（请求形态：探测块 + 单条 0- 起全量 Range，零窗口流）；
 * - 03 非 Range store 回退：directDav 200 无视 Range → rangeOk=false 降级（探测块带
 *   Range 被答 200 全量 + 全量补拉无 Range 头）→ data 路径渲染；
 * - 04 本地文件（≤1MB 小体量）：localFiles 全量交付（byteLength===size）→ data 路径，
 *   远端服务器零 /api/file 请求（本地 >1MB 实态走 transport——File.slice 零网络，
 *   终审 I-1 对齐，单测锚钉死）；
 * - 05 取消锚：渐进装载期关闭 tab（effectAbort → 实例 destroy → readAbort.abort +
 *   loadingTask.destroy）→ 后续 Range 窗口请求停止（增长→停止的前后对照）+ 取消静默
 *   （不落错误卡）。注：transport 渐进装载零全量物化、无泵无进度卡，取消面即 tab 关闭
 *   （进度卡取消是 pumpFull 物化泵的取消面，归 b-save-as DL-PROG 域）；
 * - 06 M1 读失败退化锚：route.abort 中段窗口（探测块放行、其后全部 abort——非 abort
 *   读失败、文档未开）→ 错误卡片出现（M1 destroy 收口路径）而非悬挂；
 * - 07 S3 直连形态锚：mockS3 遵从 Range（206 + Content-Range 精确窗段）→ directS3
 *   rangeCapable 维持 true → transport 分支可达（Range 窗口 ≥2 + 首屏渲染）。
 *   落点判定：directS3 的 e2e 形态锚走默认套件 page.route mock（b-mounts-manager MM-06
 *   先例，mock 不验签）——e2e-server 套件（真实 serve 实例）无 S3 真源可依赖，不在彼处
 *   落锚；本锚即 S3 直连的套件落点。
 * - 08~10 PDF 内搜索锚（M-E5，2026-12-23 残余收口批 Task 15；同为夹具消费方——
 *   每页标题串给出跨页 12 命中的已知分布、页前缀行串给出单页大计数的已知分布）：
 *   08 跨页精确计数（`linearized fixture` 恰 12 = 每页标题恰 1，Enter 步进 12 次
 *   页码指示器逐页随动 1→12；`p01-l` 恰为夹具原始字节中的页 1 行数——期望值自
 *   夹具字节推导而非硬编码，生成器改动即红）；09 大小写开关（Aa 透传 instance.search
 *   → searchPdfPages caseSensitive：小写 query 不敏感 12 / 敏感 0、大写 query 敏感
 *   12——BUG-23 代码域先例的 PDF 域等价锚）；10 缩放后重搜（200% 档重绘后 Aa 切换
 *   重搜计数恒 12——页文本缓存不受缩放影响、零重排双计数；Enter 命中页闪现在
 *   缩放后视口仍成立）；11 加密 PDF 错误面（B-17，2026-12-23 残余收口批 Task 16：
 *   inline 口令保护夹具 → doc.pdf-encrypted 有码错误卡 + 零未捕获异常；口令输入
 *   非目标，pdf.ts catch 新增 PasswordException 码化映射）。
 *
 * 夹具（linearized PDF，binary 不入库，corpus 惯例 gitignore + 生成脚本圈定）：
 * - apps/web/e2e/fixtures/corpus/pdf-linearized/progressive.pdf——由
 *   tools/gen-e2e-pdf-linearized.py 生成（uv run tools/gen-e2e-pdf-linearized.py，
 *   12 页 600×900pt / 1,576,058B / 确定性重跑等值，生成时 sha256
 *   83bd9a3714002e443e8dda6b0fde4509bc18cad6fc3a36302cd9047dc5f0ded4）。
 *   在场性（M-E2，2026-12-23 接入）：本地门禁执行器（.temp/e2e-gate/run.mjs，本地
 *   工件）在 web 套件跑前缺夹具即 `uv run tools/gen-e2e-pdf-linearized.py` 自动补
 *   （语料拉取同款形态：生成失败打 NOTICE 继续不拦路）；CI 由 e2e-prep-corpus job
 *   生成（ci.yml `uv run tools/gen-e2e-pdf-linearized.py`，同语料缓存键）。故本地
 *   全量门禁与 CI 中本文件用例不再静默 skip。
 * - 线性化前提：startxref 自文件头线性化字典后取（不走文件尾扫描）、/N=12 使
 *   numPages 免尾区读取。统一验证阶段实测勘误（无悬挂全伺服抓取请求序）：pdfjs
 *   6.4.299 对本夹具的 transport 装配在文档打开/首屏期间按 64KB 窗段逆序扫描主窗体
 *   （chunk 22→2）再补拉（1,3,5）——「文档打开只需首屏段+尾部主 xref」原前提不成立。
 *   R-01/R-05 悬挂带重定基为 [196608,458752)（窗段 3-6）：首屏所需窗段全在带外，
 *   IMMEDIATE_PAGES 的 pages 2-3 内容流居带内（canvas 恒 1），全量永不可达。
 * - 缺失容错：existsSync 守卫 skip（fetch-e2e-corpus 同款；门禁/CI 已自动生成，
 *   守卫只作裸环境兜底——skip 文案携带可再生命令，禁无提示空心化）。
 *
 * mock 形态沿先例：R1 远端通道 = mini 假 vviewer 服务器（b-save-as 同款端点集：health/
 * tree/file/ticket/events，Range 206 切片 + 逐窗延时/悬挂形态）+ 旧键 'tabs' 快照预置
 * 恢复；directDav/directS3 = page.route mock（b-mounts-manager MM-06/07 同款，表单→
 * PROPFIND/ListObjectsV2 探测→保存→打开→树行点击）。桌面专属（仅 chromium project，
 * b-save-as 同款跳过——mounts 表单/树行点击为桌面交互面）。
 */

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
/** 线性化夹具（corpus 路线：binary 不入库，生成脚本见 tools/gen-e2e-pdf-linearized.py） */
const FIXTURE_PATH = `${repoRoot}/apps/web/e2e/fixtures/corpus/pdf-linearized/progressive.pdf`;
const GENERATOR_PATH = `${repoRoot}/tools/gen-e2e-pdf-linearized.py`;
/** 夹具缺失说明（统一验证阶段的再生命令，skip 原因透出） */
const FIXTURE_HINT = '线性化夹具未生成——uv run tools/gen-e2e-pdf-linearized.py（PEP-723 inline 依赖 pikepdf）';

const fixtureBytes = (): Buffer => readFileSync(FIXTURE_PATH);
const hasFixture = existsSync(FIXTURE_PATH);

// ---------- 加密 PDF 夹具（PDF-RANGE-11，B-17；inline 字节惯例：binary 不入库） ----------

/**
 * 口令保护 PDF（1 页 300×200pt，pikepdf R6 AES-256，用户口令 vv-e2e-pass / owner
 * 口令另设）。inline base64 常量（无外部二进制入库；生成器一次性：`pikepdf.new()` +
 * add_blank_page + save(encryption=Encryption(user=…, owner=…, R=6))，与本仓
 * tools/gen-e2e-pdf-linearized.py 同库同款 PEP-723 用法）。pdfjs 侧遇 /Encrypt 字典
 * 且 loadingTask 无 onPassword 回调 → PasswordException（PDF-RANGE-11 的触发前提）。
 */
const ENCRYPTED_PDF_B64 =
  'JVBERi0xLjcKJb/3ov4KMSAwIG9iago8PCAvRXh0ZW5zaW9ucyA8PCAvQURCRSA8PCAvQmFzZVZlcnNpb24gLzEuNyAvRXh0ZW5zaW9uTGV2ZWwgOCA+PiA+PiAvUGFnZXMgMiAwIFIgL1R5cGUgL0NhdGFsb2cgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL0NvdW50IDEgL0tpZHMgWyAzIDAgUiBdIC9UeXBlIC9QYWdlcyA+PgplbmRvYmoKMyAwIG9iago8PCAvQ29udGVudHMgNCAwIFIgL01lZGlhQm94IFsgMCAwIDMwMCAyMDAgXSAvUGFyZW50IDIgMCBSIC9SZXNvdXJjZXMgPDwgPj4gL1R5cGUgL1BhZ2UgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCAzMiAvRmlsdGVyIC9GbGF0ZURlY29kZSA+PgpzdHJlYW0KMOqTJyRp0GN7V5FQdibK5yYd9BUoyAKtoz9VkijepcIKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8IC9DRiA8PCAvU3RkQ0YgPDwgL0F1dGhFdmVudCAvRG9jT3BlbiAvQ0ZNIC9BRVNWMyAvTGVuZ3RoIDMyID4+ID4+IC9GaWx0ZXIgL1N0YW5kYXJkIC9MZW5ndGggMjU2IC9PIDxkMjUyNDc4MDNkMDVjZDI5NGI4ZTNkMDlkOGY0OWMzZWY3YjFlN2RlM2Y3NTdhZWZiMDM1YjI3NTMxOWM3Njg1MmI0YzZlYTY4MTU0OGFhMzk1YmRhOTVlZGZjMjIzMTY+IC9PRSA8Zjg3N2NlZDUxNDI1Zjc5OGQ1MWY0NmZhNzA4MzQ0Zjc1MGE5N2FkMTUxMmI0MjdiNWRmNTM1ZDYwNWNlYjQ5ZT4gL1AgLTEwMjggL1Blcm1zIDwxM2QyM2JkYWU5YTFjYTA1ZTM4ZDdmZTZlOTE5ZDIwYj4gL1IgNiAvU3RtRiAvU3RkQ0YgL1N0ckYgL1N0ZENGIC9VIDw1M2ZiOGQyMjlkODVmMzFlMzdmNTVjOTZiMGNjNjQ5N2ZjM2IxMzg3NGE2NTMxMWQzNWU3MzM1YWRkYzgzNjcyYTk5MDgyYjU3M2I0ZjdhMjhiNDYwYWVjZDg0ZWNlYjU+IC9VRSA8YTBhN2ZmNjUzMzM5NzY2MmUyMTMyNzBjZTgyZjI0MTZkNzQ5N2M3ZmY2Njg1MDJhYWU1M2MxMDE4MTFjODE3ND4gL1YgNSA+PgplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDE1IDAwMDAwIG4gCjAwMDAwMDAxMzAgMDAwMDAgbiAKMDAwMDAwMDE4OSAwMDAwMCBuIAowMDAwMDAwMjk1IDAwMDAwIG4gCjAwMDAwMDAzOTggMDAwMDAgbiAKdHJhaWxlciA8PCAvUm9vdCAxIDAgUiAvU2l6ZSA2IC9JRCBbPGQ3NTVlODRkODNkZGE1ODY0YjY1ZjQ2NTU3Nzk1NTQzPjxkNzU1ZTg0ZDgzZGRhNTg2NGI2NWY0NjU1Nzc5NTU0Mz5dIC9FbmNyeXB0IDUgMCBSID4+CnN0YXJ0eHJlZgo5NDgKJSVFT0YK';

const b64Bytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// ---------- R1 远端通道：mini 假 vviewer 服务器（b-save-as 同款端点集，Range 形态扩展） ----------

interface FileRequestLog {
  /** 请求的 path（统一验证阶段新增：git 可用性探测后台读——每级 `.git` 形态判别 +
   *  `.git/HEAD` 回落两读，2026-12-22 D1 读序——按 path 过滤隔离出计量面的锚） */
  path: string;
  range: string | null;
  start: number | null;
  end: number | null;
  served: boolean;
  servedLen: number;
}

interface FakeVVServer {
  base: string;
  fileRequests: FileRequestLog[];
  servedBytes: number;
  close(): Promise<void>;
}

async function startFakeVVServer(
  fileName: string,
  bytes: Uint8Array,
  opts: {
    treeSize?: number;
    omitTreeSize?: boolean;
    /** 逐窗延时 ms（慢泵形态：R-05 取消锚的持续请求流来源） */
    windowDelayMs?: number;
    /** 悬挂带集合 [start, end)：带内窗口请求记日志后永不应答（R-01/R-05 渐进锚——
     * 全量不可达的构造保证）。多段形态：悬挂带只落奇数窗段（3、5）——统一验证阶段
     * 实测（无悬挂全伺服抓序）：pdfjs 6.4.299 对本夹具的文档打开依赖完整偶数窗段
     * 逆序扫描（chunk 22→2，任一偶数段悬挂即冻结 doc-open，首屏永不可达），奇数段
     * 3/5 仅由 IMMEDIATE_PAGES pages 2-3 的异步渲染按需请求——悬挂 3/5 首屏 canvas=1
     * 可达且全量不可达 */
    hangRanges?: Array<[number, number]>;
  } = {}
): Promise<FakeVVServer> {
  const fileRequests: FileRequestLog[] = [];
  let servedBytes = 0;
  const server = http.createServer((req, res) => {
    res.on('error', () => {}); // 客户端 abort（取消锚）后写已毁 socket：吞 ECONNRESET 防进程崩
    const url = new URL(req.url ?? '/', 'http://localhost');
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (url.pathname === '/api/health') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ capabilities: ['file-server'] }));
      return;
    }
    if (url.pathname === '/api/tree') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      const entry: Record<string, unknown> = { name: fileName, kind: 'file' };
      if (opts.omitTreeSize === true) {
        // 树条目省略 size：FileSource.size null（size 未知回退的干净 mock 形态）
      } else if (opts.treeSize !== undefined) {
        entry.size = opts.treeSize;
      } else {
        entry.size = bytes.length;
      }
      res.end(JSON.stringify({ entries: [entry] }));
      return;
    }
    if (url.pathname === '/api/file') {
      const reqPath = url.searchParams.get('path') ?? '';
      const range = req.headers.range ?? null;
      const m = range !== null ? /bytes=(\d+)-(\d*)/.exec(range) : null;
      // 非目标 path 一律 404（git 可用性探测会读 <dir>/.git/HEAD——真服务端语义；
      // 404 使探测负缓存静默收敛，其字节不进 servedBytes 计量、请求带 path 供过滤）
      if (reqPath !== fileName) {
        fileRequests.push({ path: reqPath, range, start: null, end: null, served: false, servedLen: 0 });
        res.writeHead(404, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
        return;
      }
      const start = m !== null ? Math.min(Number(m[1]), Math.max(bytes.length - 1, 0)) : null;
      const endSrv =
        m !== null && m[2] !== undefined && m[2] !== ''
          ? Math.min(Number(m[2]), bytes.length - 1)
          : bytes.length - 1;
      if (
        opts.hangRanges !== undefined &&
        start !== null &&
        opts.hangRanges.some(([hs, he]) => start >= hs && start < he)
      ) {
        // 悬挂带：记日志（served=false）后不 response.end——请求保持打开（浏览器侧
        // fetch pending；测试收尾 closeAllConnections 统一清偿）
        fileRequests.push({ path: reqPath, range, start, end: endSrv, served: false, servedLen: 0 });
        return;
      }
      const chunk =
        start !== null ? bytes.subarray(start, endSrv + 1) : bytes.subarray(0, bytes.length);
      const write = (): void => {
        if (res.writableEnded || res.destroyed) return; // 客户端已 abort（取消锚）：静默丢弃
        res.writeHead(start !== null ? 206 : 200, {
          ...cors,
          'Content-Type': 'application/octet-stream',
          ...(start !== null ? { 'Content-Range': `bytes ${start}-${endSrv}/${bytes.length}` } : {}),
          'Content-Length': String(chunk.length)
        });
        res.end(chunk);
      };
      fileRequests.push({ path: reqPath, range, start, end: endSrv, served: true, servedLen: chunk.length });
      servedBytes += chunk.length;
      if (opts.windowDelayMs !== undefined && opts.windowDelayMs > 0) {
        setTimeout(write, opts.windowDelayMs);
      } else {
        write();
      }
      return;
    }
    if (url.pathname === '/api/ticket') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ticket: 'e2e' }));
      return;
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
      return; // 保持打开、无数据帧：SSE 挂起（测试结束统一断连）
    }
    res.writeHead(404, cors);
    res.end();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    fileRequests,
    get servedBytes(): number {
      return servedBytes;
    },
    close: async () => {
      server.close();
      server.closeAllConnections();
    }
  };
}

// ---------- 会话预置（旧键 'tabs' 快照恢复，b-save-as seedRemoteTabs 同款） ----------

interface SeedTab {
  path: string;
  name: string;
  size?: number;
  active?: boolean;
}

async function seedRemoteTabs(
  page: Page,
  opts: { base: string; tabs: SeedTab[]; withLastServer?: boolean }
): Promise<void> {
  const storeId = `remote:${hash8(`${opts.base}:e2e-fake`)}`;
  await page.addInitScript(
    (seed) => {
      if (seed.withLastServer) {
        sessionStorage.setItem('vviewer-last-server', JSON.stringify({ baseUrl: seed.base, token: null }));
      }
      const open = indexedDB.open('vviewer');
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('kv')) open.result.createObjectStore('kv');
      };
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('kv', 'readwrite');
        const entries = seed.tabs.map((t, i) => ({
          id: `t${i}`,
          storeId: seed.storeId,
          storeLabel: 'e2e-fake',
          ...(seed.withLastServer ? { storeBase: seed.base } : {}),
          kind: 'rename-only' as const,
          scrollTop: 0,
          active: t.active ?? false,
          path: t.path,
          name: t.name,
          ...(t.size !== undefined ? { size: t.size } : {})
        }));
        tx.objectStore('kv').put(entries, 'tabs');
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      };
    },
    { base: opts.base, storeId, tabs: opts.tabs, withLastServer: opts.withLastServer ?? true }
  );
}

// ---------- 本地注入（b-media-office-viewer 同款 __vvOpenDirImpl 通道） ----------

/** 极简多页 PDF（R-04 本地件：2 页小体量——localFiles 全量交付形态，无体量前提） */
function makeLocalPdf(pages: string[]): Uint8Array {
  const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pages.forEach((text, i) => {
    const pid = 4 + i * 2;
    const cid = pid + 1;
    objs[pid] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 900] /Resources << /Font << /F1 3 0 R >> >> /Contents ${cid} 0 R >>`;
    const stream = `BT /F1 28 Tf 40 500 Td (${text}) Tj ET`;
    objs[cid] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  const chunks: Uint8Array[] = [enc('%PDF-1.4\n')];
  const total = (arr: Uint8Array[]): number => arr.reduce((n, c) => n + c.length, 0);
  const offsets: number[] = [0];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = total(chunks);
    chunks.push(enc(`${i} 0 obj\n${objs[i]}\nendobj\n`));
  }
  const xrefAt = total(chunks);
  let xref = `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  chunks.push(enc(xref));
  const out = new Uint8Array(total(chunks));
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

interface SpecFile {
  name: string;
  type: string;
  bytes: Uint8Array;
}

async function openDir(page: Page, files: SpecFile[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((list) => {
    const fs = list.map(({ name, type, bytes }) => {
      const f = new File([bytes as unknown as BlobPart], name, { type });
      Object.defineProperty(f, 'webkitRelativePath', { value: `bmedia/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(fs);
  }, files);
}

async function openTreeFile(page: Page, name: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: name }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

// ---------- 直连 mock（b-mounts-manager MM-06/07 同款形态；allow-headers 增 range） ----------

/** 跨源 mock CORS 头（Range GET 携自定义头 range/authorization → 预检须放行 range）。 */
const DIRECT_CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,depth,range,x-amz-content-sha256,x-amz-date',
  'access-control-allow-methods': 'GET,PROPFIND,OPTIONS'
};

/** 目录管理面板（⋯ 菜单通道，b-mounts-manager openMountsPanel 同款） */
async function openMountsPanel(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator('button[aria-label="目录管理"]').click();
  await expect(page.locator('.vv-mounts-manager')).toBeVisible();
}

interface DavMock {
  /** 业务对象 GET 请求日志（Range 头原样；PROPFIND 不入；git 探测读经
   *  isGitProbePath 剥离不入账——见该函数注） */
  gets: Array<{ range: string | null; path: string }>;
}

/** git 可用性探测读判定（2026-12-22 D1 读序两读全剥离）：文件渲染完成后对挂载来源
 *  逐级探 git 仓库（ViewerPane → git/gitProbe.ts:71-105）——每级先读 `.git` 判形态、
 *  非 gitdir: 文件回落读 `.git/HEAD`。本 mock 恒 200 全量兜底（降级形态前提），探测
 *  两读被答 200 且 `.git/HEAD` 读「成功」会让探测误判命中——Git 段点亮属既有保守
 *  口径的 mock 形态副产物，PDF-RANGE-03 不激活 Git 段故零交互面；记账面上剥离两读，
 *  业务读断言对未来探测读序再变更免疫。pathname 精确段匹配（b-mounts-direct-stores
 *  isGitProbeUrl 同款），`.gitignore` 等 `.git*` 同名对象不误伤。 */
function isGitProbePath(p: string): boolean {
  return p.endsWith('/.git') || p.includes('/.git/');
}

/** WebDAV mock：PROPFIND 207（单 PDF 条目）+ 对象 GET 恒 200 全量（无视 Range——
 * directDav.read 的 Range 防线：200 → rangeOk=false 降级 + 全量切片交付）。 */
async function mockDavIgnoringRange(page: Page, origin: string, fileName: string, bytes: Uint8Array): Promise<DavMock> {
  const gets: Array<{ range: string | null; path: string }> = [];
  const MULTISTATUS = `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">
    <D:response><D:href>/dav/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
    <D:response><D:href>/dav/${fileName}</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>${bytes.length}</D:getcontentlength></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
  </D:multistatus>`;
  await page.route(`**${origin}/**`, (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return void route.fulfill({ status: 200, headers: DIRECT_CORS, body: '' });
    }
    if (req.method() === 'PROPFIND') {
      return void route.fulfill({ status: 207, headers: DIRECT_CORS, body: MULTISTATUS });
    }
    if (req.method() === 'GET') {
      const path = new URL(req.url()).pathname;
      // git 探测读（'.git' 形态判别 + '.git/HEAD' 回落）不入业务计量面
      if (!isGitProbePath(path)) {
        gets.push({ range: req.headers()['range'] ?? null, path });
      }
      // 恒 200 全量（Range 头若在场即被无视）——降级形态的 mock 前提
      return void route.fulfill({
        status: 200,
        headers: { ...DIRECT_CORS, 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) },
        body: Buffer.from(bytes)
      });
    }
    return void route.fulfill({ status: 404, headers: DIRECT_CORS, body: 'not found' });
  });
  return { gets };
}

interface S3Mock {
  /** 对象 GET 请求日志（Range 头原样；ListObjectsV2 不入；path 供 git 探测隔离计量） */
  gets: Array<{ range: string | null; path: string }>;
}

/** S3 mock：ListObjectsV2（单 PDF 条目）+ 对象 GET 遵从 Range（206 + Content-Range
 * 精确窗段；无 Range 头 200 全量）——directS3 rangeCapable 维持 true 的 transport 形态。
 * mock 不验签（SigV4 头存在性归 MM-06，本域不重复）。 */
async function mockS3WithRanges(page: Page, origin: string, key: string, bytes: Uint8Array): Promise<S3Mock> {
  const gets: Array<{ range: string | null; path: string }> = [];
  const LIST_XML = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <Name>bkt</Name><Prefix></Prefix><KeyCount>1</KeyCount><MaxKeys>1000</MaxKeys>
  <IsTruncated>false</IsTruncated>
  <Contents><Key>${key}</Key><Size>${bytes.length}</Size></Contents>
</ListBucketResult>`;
  await page.route(`**${origin}/**`, (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return void route.fulfill({ status: 200, headers: DIRECT_CORS, body: '' });
    }
    if (req.url().includes('list-type=2')) {
      return void route.fulfill({
        status: 200,
        headers: { ...DIRECT_CORS, 'content-type': 'application/xml' },
        body: LIST_XML
      });
    }
    if (req.method() === 'GET') {
      const range = req.headers()['range'] ?? null;
      gets.push({ range, path: new URL(req.url()).pathname });
      const m = range !== null ? /bytes=(\d+)-(\d*)/.exec(range) : null;
      if (m === null) {
        return void route.fulfill({
          status: 200,
          headers: { ...DIRECT_CORS, 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) },
          body: Buffer.from(bytes)
        });
      }
      const start = Math.min(Number(m[1]), bytes.length - 1);
      const end =
        m[2] !== undefined && m[2] !== '' ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1;
      const slice = Buffer.from(bytes.subarray(start, end + 1));
      return void route.fulfill({
        status: 206,
        headers: {
          ...DIRECT_CORS,
          'content-type': 'application/octet-stream',
          'content-range': `bytes ${start}-${end}/${bytes.length}`,
          'content-length': String(slice.length)
        },
        body: slice
      });
    }
    return void route.fulfill({ status: 404, headers: DIRECT_CORS, body: 'not found' });
  });
  return { gets };
}

// ---------- 桌面专属 + 夹具守卫 ----------

test.describe('b-pdf-range PDF-RANGE 域锚（spec §6.6）', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'chromium', '桌面视口专属（仅 chromium project）');
  });

  test('PDF-RANGE-00 夹具生成器入库守卫：linearized 夹具由库内脚本确定性再生（binary 不入库）', async () => {
    // 生成器必须入库（夹具的确定性来源）；夹具本体在 gitignore 的 corpus 目录，本地
    // 门禁与 CI 已自动生成（见文首「在场性」注），缺失时 01/02/03/05/06/07/08/09/10
    // 逐用例 skip（skip 文案带可再生命令）——本锚防「脚本漂移出库」的静默空心化
    expect(existsSync(GENERATOR_PATH)).toBe(true);
  });

  test('PDF-RANGE-01 渐进锚：linearized 远端样例首屏渲染先于全量到达（悬挂带内窗口被请求而未应答）', async ({ page }) => {
    test.setTimeout(120_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    // 悬挂带（64KB 窗段对齐语义：pdfjs 窗口请求 start 恒为 64KB 倍数）。统一验证阶段
    // 依实测（无悬挂全伺服的请求序抓取 + 三轮分段悬挂实证）重定基：pdfjs 6.4.299 对
    // 本夹具的文档打开依赖完整偶数窗段逆序扫描（chunk 22→2，任一偶数段悬挂即冻结
    // doc-open，首屏永不可达）——「文档打开只需文件头首屏段 + 尾部主 xref」的原构造
    // 前提不成立。悬挂带改双段奇数窗段（chunk 3、5，IMMEDIATE_PAGES pages 2-3 内容流
    // 的非扫描段）：文档打开（偶数扫描 + 首屏段 + 尾段）不受悬挂影响，page 1 渲染
    // （chunk 1 自首屏后补拉序应答）→ canvas 1，pages 2-3 永久 pending ⇒ canvas 恒 1；
    // 带内窗段被按需渲染触达而永不应答 ⇒ 全量到达在构造上不可达
    const HANG: Array<[number, number]> = [
      [196_608, 262_144], // chunk 3（page 2 内容流第二段）
      [327_680, 393_216] // chunk 5（page 3 内容流中段）
    ];
    const srv = await startFakeVVServer('prog.pdf', bytes, { hangRanges: HANG });
    await seedRemoteTabs(page, {
      base: srv.base,
      tabs: [
        { path: '', name: 'e2e-fake', active: false },
        { path: 'prog.pdf', name: 'prog.pdf', size: bytes.length, active: true }
      ]
    });
    await page.goto('/');

    // transport 装配（probe 8KB 探测块 → pdfjs 窗段请求）→ 首屏 canvas
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });
    // 文档打开（numPages 自线性化 /N）+ 首页渲染；悬挂带卡住 pages 2-3（IMMEDIATE_PAGES）
    // 的内容流窗段 ⇒ canvas 恒 1（首屏先于全量的 UI 面证据）
    await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 12 页');
    expect(await page.locator('.vv-pdf canvas').count()).toBe(1);

    // 悬挂带窗段被请求而未应答（pages 2-3 按需渲染触达带内窗段）——「全量字节
    // 已传」不可达的请求面证据
    await expect
      .poll(
        () =>
          srv.fileRequests.some(
            (r) => r.path === 'prog.pdf' && !r.served && r.start !== null && HANG.some(([hs, he]) => r.start! >= hs && r.start! < he)
          ),
        { timeout: 30_000, message: '悬挂带窗口未被请求——transport 窗段流未成立' }
      )
      .toBe(true);

    // 请求形态断言（目标 path 计量；.git/HEAD git 探测 404 已由 fake 隔离出计量面）：
    // - 全部 prog.pdf 请求均带 Range 头（探测块 + 窗段——零「无 Range 全量拉取」混入）
    // - 首请求恰为 dispatcher 探测块 bytes=0-8191
    // - 存在探测块之后的窗段（start ≥ 8192，transport 窗段流证据）
    const reqs = srv.fileRequests.filter((r) => r.path === 'prog.pdf');
    expect(reqs.length).toBeGreaterThanOrEqual(3); // 探测块 + ≥2 窗段（Range 请求数下限）
    for (const r of reqs) expect(r.range).toMatch(/^bytes=\d+-\d*$/);
    expect(reqs[0]!.range).toBe('bytes=0-8191');
    expect(reqs[0]!.servedLen).toBe(8192);
    expect(reqs.some((r) => r.start !== null && r.start >= 8192)).toBe(true);
    // 首窗字节断言：已传字节有界（< 总量——悬挂带窗段永不应答，全量不可达）
    expect(srv.servedBytes).toBeGreaterThan(100_000); // 窗段真实交付（非单发小读）
    expect(srv.servedBytes).toBeLessThan(bytes.length);
    await srv.close();
  });

  test('PDF-RANGE-02 size 未知回退：memoizedFullRead 单次全量补拉（探测块 + 单条 0- 起全量 Range，零窗口流）', async ({ page }) => {
    test.setTimeout(90_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    // 双缺 size（树条目省略 + 快照无 size）= FileSource.size null 的干净 mock 形态
    //（b-save-as DL-PROG-02 同款）；remote store 恒 rangeCapable，回退判定走 ctx.size===null
    const srv = await startFakeVVServer('mystery.pdf', bytes, { omitTreeSize: true });
    await seedRemoteTabs(page, {
      base: srv.base,
      tabs: [{ path: '', name: 'e2e-fake', active: false }, { path: 'mystery.pdf', name: 'mystery.pdf', active: true }]
    });
    await page.goto('/');

    // data 路径渲染（补拉全量后 getDocument({data})）
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 12 页');

    // 请求形态：恰两条——探测块 bytes=0-8191 + pdf.ts memoizedFullRead 的
    // {0, MAX_SAFE_INTEGER} 全量补拉（Range bytes=0-9007199254740991，服务端钳制回全量）；
    // 渲染完成后零新增（data 路径零按需窗——transport 未装配的请求面证据）。
    // 统一验证阶段重定基：git 可用性探测（渲染完成后 fire-and-forget 读 .git/HEAD，
    // 无 Range、404 负缓存）是既有后台面——按 path 过滤后计量目标文件请求
    const progReqs = (): FileRequestLog[] => srv.fileRequests.filter((r) => r.path === 'mystery.pdf');
    await expect.poll(() => progReqs().length, { timeout: 20_000 }).toBe(2);
    const [probe, full] = [progReqs()[0]!, progReqs()[1]!];
    expect(probe.range).toBe('bytes=0-8191');
    expect(probe.servedLen).toBe(8192);
    expect(full.range).toMatch(/^bytes=0-\d+$/);
    expect(full.servedLen).toBe(bytes.length); // 服务端钳制：单条全量应答
    await page.waitForTimeout(800);
    expect(progReqs().length).toBe(2);
    await srv.close();
  });

  test('PDF-RANGE-03 非 Range store 回退：directDav 200 无视 Range → rangeOk=false 降级全量（探测块带 Range 被答 200 + 全量补拉无 Range 头）', async ({ page }) => {
    test.setTimeout(120_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    const origin = 'http://127.0.0.1:9021';
    const dav = await mockDavIgnoringRange(page, origin, 'prog.pdf', bytes);

    // 挂载表单全链（MM-07 同款：表单 → PROPFIND 探测 → 保存 → 打开 → 树行点击）
    await page.goto('/');
    await expect(page.locator('.vv-tabbar')).toBeVisible();
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await page.locator('#vv-mm-backend').selectOption('webdav');
    await page.locator('#vv-mm-label').fill('e2e dav pdf');
    await page.locator('#vv-mm-endpoint').fill(`${origin}/dav`);
    await page.locator('#vv-mm-username').fill('davuser');
    await page.locator('#vv-mm-secret').fill('davpass');
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(page.locator('.vv-mm-form').getByText(/连接成功：根目录 1 个条目，延迟 \d+ ms/)).toBeVisible();
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存' }).click();
    await expect(page.locator('.vv-mm-form')).toHaveCount(0);
    await page.locator('.vv-mm-item', { hasText: 'e2e dav pdf' }).getByRole('button', { name: '打开' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expect(page.locator('.vv-tab.active', { hasText: 'e2e dav pdf' })).toBeVisible();
    await openTreeFile(page, 'prog.pdf');

    // 降级全量后 data 路径渲染（headOnly + full 补拉 → byteLength === size）
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 12 页');

    // 请求形态：恰两条业务对象 GET（统一验证阶段重定基）——①探测块带 Range 头、被答
    // 200 全量（directDav Range 防线：status!==206 → rangeOk=false + 全量切片交付）；
    // ②dispatcher 降级补拉=泵单窗 bytes=0-(size-1)（pumpCapable 在 dispatch 入口先于
    // 探测降级捕获——仍走 pumpFull 单窗，被答 200 后店内切片交付整窗，数据面=全量）。
    // git 可用性探测读（渲染完成后 fire-and-forget：'.git' 形态判别 + '.git/HEAD'
    // 回落两读，2026-12-22 D1 读序；mock 200 兜底均被答 PDF 字节）经 mock 记录面
    // isGitProbePath 剥离不入账——业务计数对探测读序再变更免疫。序稳定：探测块
    // （dispatch 首读）→ 泵窗（dispatch 内）；渲染完成后零新增（!capable 全量切片
    // ctx 的 data 路径零按需窗）
    await expect.poll(() => dav.gets.length, { timeout: 20_000 }).toBe(2);
    expect(dav.gets[0]!.range).toBe('bytes=0-8191');
    expect(dav.gets[1]!.range).toBe(`bytes=0-${bytes.length - 1}`);
    await page.waitForTimeout(800);
    expect(dav.gets.length).toBe(2);
  });

  test('PDF-RANGE-04 本地文件 data 路径：localFiles 全量交付（byteLength===size）→ 渲染成功且远端零 /api/file', async ({ page }) => {
    test.setTimeout(90_000);
    const pdf = makeLocalPdf(['Local Page 1', 'Local Page 2']);
    // 在场远端服务器（last-server 预置，健康探测可达）作为「零 Range 读」的对照面：
    // 本地渲染全程其 /api/file 计数必须为 0
    const srv = await startFakeVVServer('unused.pdf', pdf);
    await seedRemoteTabs(page, { base: srv.base, tabs: [{ path: '', name: 'e2e-fake', active: false }] });
    await page.goto('/');
    await openDir(page, [{ name: 'local2.pdf', type: 'application/pdf', bytes: pdf }]);
    await openTreeFile(page, 'local2.pdf');

    await expect(page.locator('.vv-pdf')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-pdf-page')).toHaveCount(2);
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 2 页');
    expect(srv.fileRequests).toHaveLength(0); // 零 Range 读（本地来源不触远端文件通道）
    await srv.close();
  });

  test('PDF-RANGE-05 取消锚：渐进装载期关闭 tab → 后续 Range 窗口请求停止 + 取消静默（不落错误卡）', async ({ page }) => {
    test.setTimeout(150_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    // 悬挂带（奇数窗段 3、5，R-01 同款重定基构造）+ 逐窗 250ms 延时：首屏窗段（带外）
    // 真实交付而带内窗段永不应答——关闭时刻在飞悬挂窗在场且全量不可达，「停止/静默」
    // 断言非空转。统一验证阶段重定基注：pdfjs 6.4.299 对本夹具的文档打开依赖完整偶数
    // 扫描（R-01 头注实测序），「关闭前请求流持续增长」的原前提不可达（首屏后仅剩
    // 带内悬挂窗）——前提改锚「带内窗段已请求未应答」（渐进装载未完成的构造保证），
    // 「停止」语义（关闭后零新增请求）与「取消静默」语义不变
    const HANG_BANDS: Array<[number, number]> = [
      [196_608, 262_144], // chunk 3
      [327_680, 393_216] // chunk 5
    ];
    const srv = await startFakeVVServer('prog.pdf', bytes, {
      windowDelayMs: 250,
      hangRanges: HANG_BANDS
    });
    await seedRemoteTabs(page, {
      base: srv.base,
      tabs: [
        { path: '', name: 'e2e-fake', active: false },
        { path: 'prog.pdf', name: 'prog.pdf', size: bytes.length, active: true }
      ]
    });
    await page.goto('/');

    // 首屏出现（带外窗段 × 250ms ≈ 2.5s + 渲染）
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });
    // 「停止」的非空转前提：带内窗段已请求未应答（在飞窗在场——销毁后其应答面即断）
    await expect
      .poll(
        () =>
          srv.fileRequests.some(
            (r) =>
              r.path === 'prog.pdf' &&
              !r.served &&
              r.start !== null &&
              HANG_BANDS.some(([hs, he]) => r.start! >= hs && r.start! < he)
          ),
        { timeout: 30_000, message: '悬挂带窗口未被请求——渐进装载未完成的构造前提不成立' }
      )
      .toBe(true);

    // 关闭 tab：effect cleanup abort（effectAbort）+ 实例 destroy（readAbort.abort +
    // loadingTask.destroy）→ 在飞读 abort 身份静默、worker 终止、窗段请求停止
    await page.locator('.vv-tab', { hasText: 'prog.pdf' }).locator('.vv-tab-close').click();
    await expect(page.locator('.vv-tab', { hasText: 'prog.pdf' })).toHaveCount(0);

    // 结算窗 300ms：worker 终止（destroy 异步消息）与销毁前沿发的最后窗段请求到达——
    // 之后才采样基线，防「销毁竞态尾请求」误计为未停止
    await page.waitForTimeout(300);

    // 请求停止：1.5s 观察窗内计数走平（在飞悬挂窗已随销毁中止，无新窗段请求）
    const countAtClose = srv.fileRequests.length;
    await page.waitForTimeout(1_500);
    expect(srv.fileRequests.length).toBe(countAtClose);
    // 取消静默（abort 不落错误卡——T1 abort 身份收口）：无错误卡片残留
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    await srv.close();
  });

  test('PDF-RANGE-06 M1 读失败退化锚：中段窗口 route.abort（非 abort 读失败、文档未开）→ 错误卡片出现而非悬挂', async ({ page }) => {
    test.setTimeout(120_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    const srv = await startFakeVVServer('prog.pdf', bytes);
    // 探测块（dispatcher 层）与无 Range 的 git 可用性探测放行到真服务器，其后全部
    // 带 Range 的 /api/file（pdfjs 窗段）abort：fetch 以 TypeError('Failed to fetch')
    // reject（非 AbortError 身份）→ ctx.read 包装标 DispatchReadError → pdf.ts
    // requestRange catch 判非 abort → onReadFailure → docOpened=false 门控 →
    // loadingTask.destroy → render reject（M1 收口，abort 身份剥离见 pdf.ts）→
    // dispatch catch 错误卡片。统一验证阶段注：git 探测（.git/HEAD，无 Range）是渲染
    // 完成后的既有后台面——只 abort 带窗请求使 abort 计量面纯净且探测链不受扰
    const aborted: string[] = [];
    // 统一验证阶段实证：Playwright URL glob 对带 query 的请求不匹配（'**/api/file'
    // 不命中 /api/file?path=…）——route 全程未触发（aborted=0，服务端全中）。改正则匹配
    await page.route(/\/api\/file/, (route: Route) => {
      const range = route.request().headers()['range'] ?? null;
      if (range === null || range === 'bytes=0-8191') return void route.continue(); // 探测块/git 探测放行
      aborted.push(range);
      return void route.abort();
    });
    await seedRemoteTabs(page, {
      base: srv.base,
      tabs: [
        { path: '', name: 'e2e-fake', active: false },
        { path: 'prog.pdf', name: 'prog.pdf', size: bytes.length, active: true }
      ]
    });
    await page.goto('/');

    // M1 收口路径（错误卡片 + 重试按钮出现）而非 render 永久悬挂——卡片出现本身即
    // 「非悬挂」证据；abort 窗口在场即 transport 窗段流已装配的证据
    const card = page.locator('.vv-error-card');
    await expect(card).toBeVisible({ timeout: 30_000 });
    expect(aborted.length).toBeGreaterThanOrEqual(1);
    expect(aborted.every((r) => r.startsWith('bytes='))).toBe(true);
    const detail = await card.locator('.vv-error-detail').textContent();
    expect(detail!.trim().length).toBeGreaterThan(0);
    await expect(card.locator('.vv-error-action').first()).toHaveText('重试');
    await srv.close();
  });

  test('PDF-RANGE-07 S3 直连形态锚：mockS3 遵从 Range（206 精确窗段）→ directS3 transport 渐进装载（Range 窗口 ≥2 + 首屏）', async ({ page }) => {
    test.setTimeout(150_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    const origin = 'http://127.0.0.1:9022';
    const s3 = await mockS3WithRanges(page, origin, 'prog.pdf', bytes);

    // 挂载表单全链（MM-06 同款：S3 直连缺省类型，填 endpoint/bucket/ak/sk）
    await page.goto('/');
    await expect(page.locator('.vv-tabbar')).toBeVisible();
    await openMountsPanel(page);
    await page.getByRole('button', { name: '＋ 新增挂载' }).click();
    await page.locator('#vv-mm-label').fill('e2e s3 pdf');
    await page.locator('#vv-mm-endpoint').fill(origin);
    await page.locator('#vv-mm-bucket').fill('bkt');
    await page.locator('#vv-mm-username').fill('AKIDEXAMPLE');
    await page.locator('#vv-mm-secret').fill('wJalrXUtnFEMI');
    await page.getByRole('button', { name: '测试连接' }).click();
    await expect(page.locator('.vv-mm-form').getByText(/连接成功：根目录 1 个条目，延迟 \d+ ms/)).toBeVisible();
    await page.locator('.vv-mm-form').getByRole('button', { name: '保存' }).click();
    await expect(page.locator('.vv-mm-form')).toHaveCount(0);
    await page.locator('.vv-mm-item', { hasText: 'e2e s3 pdf' }).getByRole('button', { name: '打开' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expect(page.locator('.vv-tab.active', { hasText: 'e2e s3 pdf' })).toBeVisible();
    await openTreeFile(page, 'prog.pdf');

    // transport 分支可达：探测块（Range 206 精确窗段）→ pdfjs 窗段请求（恒 206 应答，
    // rangeOk 不降级）→ 首屏渲染。统一验证阶段重定基：git 可用性探测（.git/HEAD，无
    // Range）是渲染完成后的既有后台面，按 path 过滤后计量目标对象请求
    const objGets = (): { range: string | null }[] => s3.gets.filter((g) => g.path.endsWith('/prog.pdf'));
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 12 页');
    await expect
      .poll(() => objGets().length, { timeout: 30_000, message: 'S3 对象 GET 窗口数未增长（transport 窗段流未成立）' })
      .toBeGreaterThanOrEqual(4);
    // 形态断言：全部对象 GET 带 Range 头（探测块 + 窗段，零无 Range 全量拉取混入）；
    // 首请求恰为探测块（bytes=0-8191 → 206 + Content-Range 精确匹配，rangeCapable 维持 true 的前提）
    for (const g of objGets()) expect(g.range).toMatch(/^bytes=\d+-\d*$/);
    expect(objGets()[0]!.range).toBe('bytes=0-8191');
  });

  // ---------- PDF-RANGE-08~10：PDF 内搜索锚（M-E5；夹具的 12 页标题/页前缀行给出已知分布） ----------

  /** 文件内搜索面板元素（BUG-23 b-in-file-search 同款定位口径） */
  const searchCount = (p: Page): ReturnType<Page['locator']> => p.locator('.vv-search-count');
  const caseToggle = (p: Page): ReturnType<Page['locator']> =>
    p.locator('.vv-search-btn[title="区分大小写"]');
  const searchInput = (p: Page): ReturnType<Page['locator']> => p.locator('.vv-search-input');

  test('PDF-RANGE-08 搜索跨页精确计数：标题串 12 页每页恰 1（Enter 步进页码逐页随动），页前缀行恰为夹具字节推导的单页行数', async ({
    page
  }) => {
    test.setTimeout(180_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    // 单页命中期望值自夹具原始字节推导（内容流未压缩，页 1 行串 `p01-l` 在字节中的
    // 出现数 = 页 1 命中数；不硬编码行数——生成器填充密度一改即红，重生成即自愈）
    const page1Lines = bytes.toString('latin1').split('p01-l').length - 1;
    expect(page1Lines, '夹具自证：页 1 行串在原始字节中在场').toBeGreaterThan(0);
    await page.goto('/');
    await openDir(page, [{ name: 'prog.pdf', type: 'application/pdf', bytes: new Uint8Array(bytes) }]);
    await openTreeFile(page, 'prog.pdf');
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 12 页');

    // 跨页分布：每页标题恰含一次 `linearized fixture` → 恰 12 命中（首命中即页 1）
    await page.keyboard.press('/');
    await expect(page.locator('.vv-search-panel')).toBeVisible();
    await searchInput(page).fill('linearized fixture');
    await expect(searchCount(page)).toHaveText('1/12', { timeout: 20_000 });

    // 步进逐页随动（命中 i 的页号 = i+1）：Enter 推进 → 计数 k/12 递进，且第 k 个
    // 页 wrap 当场带上命中闪现类（gotoMatch 滚到对应页 wrap——1200ms 闪现窗内取
    // 类断言，per-page 落点即「每页恰 1」的 UI 面证据；不用页码指示器做逐步锚——
    // 指示器取「可视页集合最小页」，前一页的余边仍在 200px 预热边距内时恒显示
    // k-1，语义与命中页不同源）
    for (let k = 2; k <= 12; k++) {
      await page.keyboard.press('Enter');
      await expect(searchCount(page)).toHaveText(`${k}/12`);
      await expect(page.locator('.vv-pdf-page').nth(k - 1)).toHaveClass(/vv-pdf-page-hit/, {
        timeout: 3_000
      });
    }

    // 单页大计数：`p01-l` 只出现在页 1 行串 → 总数恰为推导值，且首命中跳回页 1
    await searchInput(page).fill('p01-l');
    await expect(searchCount(page)).toHaveText(`1/${page1Lines}`, { timeout: 20_000 });
    await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 12 页', {
      timeout: 10_000
    });
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-search-panel')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('PDF-RANGE-09 搜索大小写开关：Aa 透传 caseSensitive（小写 query 不敏感 12/敏感 0，大写 query 敏感 12）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    await page.goto('/');
    await openDir(page, [{ name: 'prog.pdf', type: 'application/pdf', bytes: new Uint8Array(bytes) }]);
    await openTreeFile(page, 'prog.pdf');
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });

    // 缺省不敏感：小写 query 命中每页标题的大写 `PDF-RANGE` → 恰 12
    await page.keyboard.press('/');
    await expect(page.locator('.vv-search-panel')).toBeVisible();
    await expect(caseToggle(page)).toHaveAttribute('aria-pressed', 'false');
    await searchInput(page).fill('pdf-range');
    await expect(searchCount(page)).toHaveText('1/12', { timeout: 20_000 });

    // 开→敏感：切换即重搜（跳过防抖）——标题全大写，小写 query 敏感口径零命中
    await caseToggle(page).click();
    await expect(caseToggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(searchCount(page)).toHaveText('无结果', { timeout: 20_000 });

    // 敏感口径下大写 query 恢复 12（大小写通路双向可辨：同一 query 串大小写敏感切换
    // 12→0，query 换大写又 12——计数漂移只能来自 caseSensitive 透传链）
    await searchInput(page).fill('PDF-RANGE');
    await expect(searchCount(page)).toHaveText('1/12', { timeout: 20_000 });

    // 关→不敏感回 12；全链零错误卡
    await caseToggle(page).click();
    await expect(caseToggle(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(searchCount(page)).toHaveText('1/12', { timeout: 20_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-search-panel')).toHaveCount(0);
  });

  test('PDF-RANGE-10 缩放后重搜：200% 档重绘后 Aa 切换重搜计数恒 12 且命中页闪现仍在（文本缓存不受缩放影响）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    test.skip(!hasFixture, FIXTURE_HINT);
    const bytes = fixtureBytes();
    await page.goto('/');
    await openDir(page, [{ name: 'prog.pdf', type: 'application/pdf', bytes: new Uint8Array(bytes) }]);
    await openTreeFile(page, 'prog.pdf');
    await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 60_000 });
    const zoomLabel = page.locator('.vv-pdf-zoom-label');

    // 先搜索拿基准 12（MEDIA-07 口径：桌面 chromium 首屏 auto 档 = 100%）
    await expect(zoomLabel).toHaveText('100%');
    await page.keyboard.press('/');
    await expect(page.locator('.vv-search-panel')).toBeVisible();
    await searchInput(page).fill('linearized fixture');
    await expect(searchCount(page)).toHaveText('1/12', { timeout: 20_000 });

    // 缩放至 200%（预设档 100→150→200 两步，MEDIA-07 同款按钮链）；全量重绘发生在前
    await page.getByRole('button', { name: '放大' }).click();
    await expect(zoomLabel).toHaveText('150%');
    await page.getByRole('button', { name: '放大' }).click();
    await expect(zoomLabel).toHaveText('200%');

    // 缩放后重搜 ×2（Aa 切换即重搜、跳过防抖）：文本缓存与缩放无关，计数不得漂移
    // （若缩放触发了重复提取/双计数，此处即红）
    await caseToggle(page).click();
    await expect(searchCount(page)).toHaveText('1/12', { timeout: 20_000 });
    await caseToggle(page).click();
    await expect(searchCount(page)).toHaveText('1/12', { timeout: 20_000 });

    // 命中页闪现在缩放后视口仍成立（gotoMatch → page-wrap 高亮类，m4 同款断言）
    await page.keyboard.press('Enter');
    await expect(page.locator('.vv-pdf-page-hit')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-search-panel')).toHaveCount(0);
  });

  test('PDF-RANGE-11 加密 PDF 错误面（B-17）：doc.pdf-encrypted 有码错误卡 + 零未捕获异常（口令输入非目标）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    // pageerror 探针先于 goto（应用启动即可能抛）
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    await page.goto('/');
    await openDir(page, [
      { name: 'enc.pdf', type: 'application/pdf', bytes: b64Bytes(ENCRYPTED_PDF_B64) }
    ]);
    await openTreeFile(page, 'enc.pdf');

    // 错误卡落在渲染宿主内（dispatcher showErrorCard 目标 = .vv-viewer-host，MEDIA-12
    // 同款作用域限定）。本地 ≤1MB data 路径（非 transport）——本锚只钉错误面：
    // pdfjs 遇口令保护文件在 loadingTask 无 onPassword 回调时 reject PasswordException，
    // pdf.ts catch 改挂 doc.pdf-encrypted 码（B-17 处置：口令输入非目标，错误卡有码
    // 明示不支持输入密码；残余收口 spec §6.2）
    const card = page.locator('.vv-viewer-host .vv-error-card');
    await expect(card).toBeVisible({ timeout: 30_000 });
    const detail = card.locator('.vv-error-detail');
    await expect(detail).toBeVisible(); // 防空断言（detail 空则逐字节断言恒真）
    const text = (await detail.textContent()) ?? '';
    expect(text.trim().length).toBeGreaterThan(0);
    // 有码面：errors.doc.pdf-encrypted 的 zh 目录译文逐段命中
    expect(text).toContain('PDF 已加密');
    expect(text).toContain('不支持输入密码');
    // 双重否定面：pdfjs 裸英文消息与裸码都不得外泄（裸英文=码化前形态；裸码=缝失效形态）
    expect(text).not.toContain('No password given');
    expect(text).not.toContain('doc.pdf-encrypted');
    // generic 卡动作面：重试恒首
    await expect(card.locator('.vv-error-action').first()).toHaveText('重试');
    // 加密面零未捕获异常（PasswordException 原型链非 Error 子类的旧形态下曾可直接炸主路径）
    expect(pageErrors, '全程零未捕获异常').toEqual([]);
  });
});
