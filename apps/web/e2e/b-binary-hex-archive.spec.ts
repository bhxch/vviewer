import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { hash8 } from '@bhxch/vviewer-core';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { tabNamed } from './helpers';

/**
 * binary-hex-archive 域补充 E2E（b- 前缀：缺陷修复回归 + 既有套件缺失场景）。
 * 场景来源：docs/e2e/binary-hex-archive.md（BIN-01~10）。既有覆盖不重写：
 * m4.spec.ts 已覆盖 BIN-01/03（hex 三列 + PNG 结构树）、BIN-05/06/07（zip 条目树、
 * 递归预览、深度限制）、BIN-09（tar）、BIN-02/BUG-16 由 fix-pwa.spec.ts 覆盖
 * （1MB 虚拟滚动 + 末偏移）；本文件补：
 * - BIN-04：ELF 二进制结构树（magic/class/endian/type/machine/entry 与 ELF 头逐字段吻合，
 *   构造值即 readelf -h 的解析口径，本机已用 readelf 对同构字节核对）
 * - BIN-08 / BUG-12：ZipCrypto 混合包（plain/open.txt 明文 + secret/locked.txt 加密）
 *   不整包拒绝：条目树完整、加密条目 🔒 标记、点击报「加密不支持」、明文条目照常预览
 * - BIN-10 / BUG-13（树点击入口 + 正常命名对照）：zip 改名 .txt 后经 magic 预检
 *   重定向压缩包渲染器展示条目树，而非 code 渲染二进制乱码；URL 入口在服务端模式
 *   套件（e2e-server/b-binary-hex-archive.spec.ts）覆盖
 * - BIN-11（Task 16）：截断 zip（EOCD 缺失）与伪 zip 字节 → 错误卡（detail 非空、
 *   无条目树、无 pageerror），不挂起
 * - BIN-11（错误面）：截断 zip（仅前 30B，EOCD 缺失）与伪 zip（`not a zip`）均不崩溃、
 *   落 .vv-error-card 且 detail 非空、无 .vv-archive 条目树、无未捕获 pageerror
 * - BIN-12~13（Task 17，B-26）：结构树其余 magic 矩阵（JPEG/GIF/PDF/GZIP/PE/Mach-O/
 *   Java class，字段值与 struct.ts 解析口径逐字吻合）+ ZIP EOCD 尾窗（>8KB 归档的
 *   EOCD 在 head 覆盖不到的尾部——tail 反向扫描锚，扫描缺失即无 EOCD 节点）
 * - BIN-14~15（Task 17，B-30）：hex 窗口模式搜索的中途取消（忙碌态可观测 → 取消 →
 *   「已取消」+ 忙碌复位 + 后续搜索可用）与供数失败（读失败 → abort 收口 →
 *   「搜索数据读取失败」+ 忙碌复位 + 零错误卡零 pageerror）——装置为延迟 Range 假
 *   服务器 + 远端 tab 快照预置（FOM-3 mini server 同构，自建不抽公共 helper）
 * - BIN-16~19（Task 17，B-36）：zip64 真渲染（zip64 extra 条目，jszip 直读）/ 加密
 *   zip64 哨兵错误面（自解析分支 zip64-encrypted-unsupported 回退原错误卡）/
 *   200MB 上限错误卡（页内构造 201MB，零 CDP 传输）/ 7z·cpio 真渲染（嵌入常量经
 *   libarchive worker 解码；本机 7z 26.04 产出，GNU cpio newc 产出）。
 *   残余（如实登记 coverage-matrix §4.3）：rar/cab 真渲染——本机无 rar 压缩器
 *   （专有），7z 26.04 CAB 打包 E_NOTIMPL；rar4/CAB-stored 手工构造经 libarchive
 *   wasm 静默拒读（无错误信息可迭代），不提交外部二进制 → 登记残余。EOCD 截断
 *   后缀（预算耗尽）同残余——budgetMs 黑盒不可控（默认 2s 无确定性耗尽输入），
 *   struct 单测覆盖。
 * 通道同 m4：页面内构造 File 经 __vvOpenDirImpl 注入（纯前端本地 store；压缩包一律
 * 前端 jszip/libarchive 本地解包，偏差 #7 架构前提）；BIN-14/15 为远端来源（R1），
 * 走 mini 假服务器 + IndexedDB tab 快照预置（b-foreign-office-3 同构装置）。
 */
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
/** 两阶段构造的 ZipCrypto 混合包（本机 zip CLI 产出，zipinfo -v 验证：
 * plain/open.txt not encrypted、secret/locked.txt encrypted(traditional PKWARE)，
 * unzip -t -P wordcipher 双条目 OK） */
const MIXED_ZIP_B64 =
  'UEsDBAoAAAAAAJwiSV0gt/KOEAAAABAAAAAOAAAAcGxhaW4vb3Blbi50eHRwbGFpbiBvcGVuIHRleHQKUEsDBAoACQAAAJwiSV1B3lP+HgAAABIAAAARABwAc2VjcmV0L2xvY2tlZC50eHRVVAkAAyj7x2oo+8dqdXgLAAEE7AMAAATpAwAAnjfYs5V1FyjCcLehdbDzMkxzpVHwhxsQ56XafbiFUEsHCEHeU/4eAAAAEgAAAFBLAQIeAwoAAAAAAJwiSV0gt/KOEAAAABAAAAAOAAAAAAAAAAEAAACkgQAAAABwbGFpbi9vcGVuLnR4dFBLAQIeAwoACQAAAJwiSV1B3lP+HgAAABIAAAARABgAAAAAAAEAAACkgTwAAABzZWNyZXQvbG9ja2VkLnR4dFVUBQADKPvHanV4CwABBOwDAAAE6QMAAFBLBQYAAAAAAgACAJMAAAC1AAAAAAA=';

/** 最小 ELF64 可执行头（64B）：字段值与 readelf -h 对同构字节的解析一致——
 * Class ELF64 / Data little endian / Type EXEC / Machine x86-64 / Entry 0x401000 */
function makeElf64(): Uint8Array {
  const b = new Uint8Array(64);
  b[0] = 0x7f;
  b.set(new TextEncoder().encode('ELF'), 1);
  b[4] = 2; // ELFCLASS64
  b[5] = 1; // little endian
  b[6] = 1; // EV_CURRENT
  const v = new DataView(b.buffer);
  v.setUint16(16, 2, true); // e_type = ET_EXEC
  v.setUint16(18, 62, true); // e_machine = EM_X86_64
  v.setUint32(20, 1, true); // e_version
  v.setBigUint64(24, 0x401000n, true); // e_entry
  return b;
}

const b64Bytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// ---------- Task 17（B-26/B-30/B-36）夹具与装置 ----------

/** 最小 JPEG（SOI + APP0 JFIF 段）：struct.ts JPEG 分支断言口径——soi/APP0 JFIF */
function makeJpeg(): Uint8Array {
  const b = new Uint8Array(32);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe0; // SOI + APP0
  b[4] = 0x00; b[5] = 0x10; // APP0 段长 16
  b.set(new TextEncoder().encode('JFIF'), 6);
  return b;
}

/** 最小 GIF89a（逻辑屏幕 4×3，GCT 缺席）：version/width/height 与 flags 断言口径 */
function makeGif(): Uint8Array {
  const b = new Uint8Array(13);
  b.set(new TextEncoder().encode('GIF89a'), 0);
  const v = new DataView(b.buffer);
  v.setUint16(6, 4, true); // width（LE）
  v.setUint16(8, 3, true); // height（LE）
  b[10] = 0x00; // flags：无 GCT
  return b;
}

/** 最小 PDF 头（%PDF-1.7）：header/version 断言口径 */
function makePdf(): Uint8Array {
  const b = new Uint8Array(16);
  b.set(new TextEncoder().encode('%PDF-1.7'), 0);
  return b;
}

/** 最小 GZIP（method=deflate、mtime=0、OS=Unix）：method/os 断言口径 */
function makeGzip(): Uint8Array {
  const b = new Uint8Array(12);
  b[0] = 0x1f; b[1] = 0x8b; b[2] = 8; b[3] = 0x00; // magic + deflate + flags 0
  b[9] = 3; // OS = Unix
  return b;
}

/** 最小 PE（DOS 头 + e_lfanew=0x40 → PE\0\0 + machine=x64 + 3 sections） */
function makePe(): Uint8Array {
  const b = new Uint8Array(128);
  b[0] = 0x4d; b[1] = 0x5a; // 'MZ'
  const v = new DataView(b.buffer);
  v.setUint32(0x3c, 0x40, true); // e_lfanew
  b.set([0x50, 0x45, 0x00, 0x00], 0x40); // PE\0\0
  v.setUint16(0x44, 0x8664, true); // machine = AMD64
  v.setUint16(0x46, 3, true); // numberOfSections
  return b;
}

/** 最小 Mach-O 64（cf fa ed fe + cpu x86_64 + filetype execute）：struct.ts Mach-O
 * 分支 magic 恒 BE 读（u32(head,0,false)），le:true 变体的 cpu/filetype 才按 LE 读 */
function makeMacho(): Uint8Array {
  const b = new Uint8Array(32);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0xcffaedfe, false); // magic BE 写出 cf fa ed fe（u32 BE 读命中 0xcffaedfe）
  v.setUint32(4, 0x01000007, true); // cputype = x86_64（le 变体 LE 读）
  v.setUint32(8, 0, true); // cpusubtype
  v.setUint32(12, 2, true); // filetype = MH_EXECUTE
  v.setUint32(16, 5, true); // ncmds
  return b;
}

/** 最小 Java class / fat binary magic（cafebabe）：Mach-O 分支 root value 断言口径 */
function makeClassMagic(): Uint8Array {
  const b = new Uint8Array(16);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0xcafebabe, false); // BE 字节序 cafebabe（u32 big-endian 读数命中）
  return b;
}

/**
 * 大体量 stored zip（单条目，EOCD 落在 8KB head 覆盖不到的尾部）——BIN-13 EOCD
 * 尾窗扫描锚：payloadSize 取 16384 使 EOCD 绝对偏移 ≈ 16204 > 8192（STRUCT_HEAD_BYTES），
 * 头内反向扫描必空手，tail 反向扫描才命中。返回各字段精确值供 DOM 断言对照。
 */
function makeTailZip(payloadSize: number): {
  bytes: Uint8Array;
  cdSize: number;
  eocdOffset: number;
  entries: number;
} {
  const name = new TextEncoder().encode('a.txt');
  const local = new Uint8Array(30 + name.length + payloadSize);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); // PK\3\4
  lv.setUint16(8, 0, true); // method stored
  lv.setUint32(18, payloadSize, true); // compressed size
  lv.setUint32(22, payloadSize, true); // uncompressed size
  lv.setUint16(26, name.length, true);
  local.set(name, 30);
  const cdSize = 46 + name.length;
  const cd = new Uint8Array(cdSize);
  const cv = new DataView(cd.buffer);
  cv.setUint32(0, 0x02014b50, true); // PK\1\2
  cv.setUint16(8, 0, true); // flags
  cv.setUint16(10, 0, true); // method stored
  cv.setUint32(20, payloadSize, true);
  cv.setUint32(24, payloadSize, true);
  cv.setUint16(28, name.length, true);
  cv.setUint32(42, 0, true); // local header offset
  cd.set(name, 46);
  const eocdOffset = local.length + cdSize;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // PK\5\6
  ev.setUint16(8, 1, true); // entries
  ev.setUint16(10, 1, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, local.length, true); // cdOffset
  const bytes = new Uint8Array(eocdOffset + 22);
  bytes.set(local, 0);
  bytes.set(cd, local.length);
  bytes.set(eocd, eocdOffset);
  return { bytes, cdSize, eocdOffset, entries: 1 };
}

/** 加密 zip64 哨兵包（PK\3\4 本地头 + CDH flags bit0 + uncompSize 0xFFFFFFFF）：
 * PK magic 入口走 jszip 分支 → loadAsync 抛 Encrypted → 中心目录自解析命中 zip64
 * 哨兵 → zip64-encrypted-unsupported 回退原错误 → dispatcher 错误卡（zipStore.ts
 * :184/:198 分支，详值见 BIN-17 断言） */
const ZIP64_ENCRYPTED_B64 =
  'UEsDBBQAAQAAAAAAAAAAAAAA//////////8RAAAAc2VjcmV0L2xvY2tlZC50eHRQSwECFAAUAAEAAAAAAAAAAAAAAAAAAAD/////EQAAAAAAAAAAAAAAAAAAAAAAc2VjcmV0L2xvY2tlZC50eHRQSwUGAAAAAAEAAQA/AAAALwAAAAAA';

/** zip64 真渲染包（zip64 extra 条目，stored 双条目）：python zipfile force_zip64 产出，
 * jszip（产品 zip 分支解码器）本机实读通过——条目树 + 明文预览双断言（BIN-16） */
const ZIP64_STORED_B64 =
  'UEsDBC0AAAAAAAAAIQCQwe52//////////8JABQAaGVsbG8udHh0AQAQAA4AAAAAAAAADgAAAAAAAABoZWxsbyB2dmlld2VyClBLAwQtAAAAAAAAACEAzVm8+f//////////CQAUAG5vdGVzLnR4dAEAEAAKAAAAAAAAAAoAAAAAAAAAbm90ZSBsaW5lClBLAQItAy0AAAAAAAAAIQCQwe52DgAAAA4AAAAJAAAAAAAAAAAAAACAAQAAAABoZWxsby50eHRQSwECLQMtAAAAAAAAACEAzVm8+QoAAAAKAAAACQAAAAAAAAAAAAAAgAFJAAAAbm90ZXMudHh0UEsFBgAAAAACAAIAbgAAAI4AAAAAAA==';

/** 7z 包（双条目 stored 内容，7-Zip 26.04 产出，libarchive wasm 本机实读通过） */
const SEVEN_Z_B64 =
  'N3q8ryccAASvQZy7ggAAAAAAAAAgAAAAAAAAAH4XRM8BABdoZWxsbyB2dmlld2VyCm5vdGUgbGluZQoAAACBMweuD8/Hr2gP6+qcvzY9/nXb5jZNUtQZGc7eWDeAZuhj+bwVOx5ZP+8q7kpDHr9akmFeXZhsXM//iNCAOS6sBim4bW49Lc81BrRK9ZyR2Ty5a9nLx9fecmxjbet1+okoAAAAFwYcAQlmAAcLAQABIwMBAQVdABAAAAx+CgG2JvXdAAA=';

/** cpio 包（newc 格式双条目，GNU cpio -H newc 产出，libarchive wasm 本机实读通过） */
const CPIO_B64 =
  'MDcwNzAxMDA4NENERDEwMDAwODFBNDAwMDAwM0VDMDAwMDAzRTkwMDAwMDAwMTZCMkIzRUVDMDAwMDAwMEUwMDAwMDAwMDAwMDAwMDMyMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDBBMDAwMDAwMDBoZWxsby50eHQAaGVsbG8gdnZpZXdlcgoAADA3MDcwMTAwODRDREQyMDAwMDgxQTQwMDAwMDNFQzAwMDAwM0U5MDAwMDAwMDE2QjJCM0VFQzAwMDAwMDBBMDAwMDAwMDAwMDAwMDAzMjAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwQTAwMDAwMDAwbm90ZXMudHh0AG5vdGUgbGluZQoAADA3MDcwMTAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDEwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwQjAwMDAwMDAwVFJBSUxFUiEhIQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

// ---------- mini 假 vviewer 服务器（R1 远端面，Range + 延迟；BIN-14/15 装置） ----------

interface MiniRangeServer {
  base: string;
  /** '/api/file' 请求记录：`${path} :: ${rangeHeader ?? '(no-range)'}` */
  fileRequests: string[];
  close(): Promise<void>;
}

/**
 * 单文件假 vviewer 服务器（b-foreign-office-3 startFakeVVServer 同构的最小变体）：
 * /api/health|tree|file|ticket|events 五端点；/api/file 支持 Range（206 + Content-Range）
 * 且每请求延迟 delayMs——hex 窗口模式搜索按 1MB 步进逐块 Range 拉取，延迟把「忙碌态」
 * 撑到可观测窗口（无延迟时 8MB 扫描毫秒级完成，取消按钮瞬时消失不可断言）。
 */
async function startMiniRangeServer(
  file: { name: string; bytes: Buffer; delayMs: number }
): Promise<MiniRangeServer> {
  const fileRequests: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const cors: Record<string, string> = { 'Access-Control-Allow-Origin': '*' };
    if (url.pathname === '/api/health') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ capabilities: ['file-server'] }));
      return;
    }
    if (url.pathname === '/api/tree') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ entries: [{ name: file.name, kind: 'file', size: file.bytes.length }] }));
      return;
    }
    if (url.pathname === '/api/file') {
      const p = (url.searchParams.get('path') ?? '').replace(/^\/+|\/+$/g, '');
      const range = req.headers.range ?? null;
      fileRequests.push(`${p} :: ${range ?? '(no-range)'}`);
      const chunk =
        p === file.name
          ? (() => {
              const m = range !== null ? /bytes=(\d+)-(\d*)/.exec(range) : null;
              const start = m !== null ? Math.min(Number(m[1]), Math.max(file.bytes.length - 1, 0)) : 0;
              const end =
                m !== null && m[2] !== undefined && m[2] !== ''
                  ? Math.min(Number(m[2]), file.bytes.length - 1)
                  : file.bytes.length - 1;
              return { start, end, body: file.bytes.subarray(start, end + 1), ranged: m !== null };
            })()
          : null;
      if (chunk === null) {
        res.writeHead(404, cors);
        res.end('no such file');
        return;
      }
      // 延迟撑开忙碌/进度窗口（BIN-14 取消态可观测的前提）
      setTimeout(() => {
        res.writeHead(chunk.ranged ? 206 : 200, {
          ...cors,
          'Content-Type': 'application/octet-stream',
          ...(chunk.ranged ? { 'Content-Range': `bytes ${chunk.start}-${chunk.end}/${file.bytes.length}` } : {}),
          'Content-Length': String(chunk.body.length)
        });
        res.end(chunk.body);
      }, file.delayMs);
      return;
    }
    if (url.pathname === '/api/ticket') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ticket: 'e2e' }));
      return;
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
      return; // SSE 挂起、无数据帧（测试结束统一断连）
    }
    res.writeHead(404, cors);
    res.end();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    fileRequests,
    close: async () => {
      server.close();
      server.closeAllConnections();
    }
  };
}

/** 远端 tab 快照预置（b-foreign-office-3 seedRemoteTabs 同构单文件版） */
async function seedRemoteBinTab(
  page: Page,
  opts: { base: string; path: string; size: number }
): Promise<void> {
  const storeId = `remote:${hash8(`${opts.base}:e2e-fake`)}`;
  await page.addInitScript(
    (seed) => {
      const w = window as unknown as Record<string, unknown>;
      w.__vvSeedReady = false;
      sessionStorage.setItem('vviewer-last-server', JSON.stringify({ baseUrl: seed.base, token: null }));
      const open = indexedDB.open('vviewer');
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('kv')) open.result.createObjectStore('kv');
      };
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('kv', 'readwrite');
        const entries = [
          {
            id: 't0',
            storeId: seed.storeId,
            storeLabel: 'e2e-fake',
            storeBase: seed.base,
            kind: 'rename-only' as const,
            scrollTop: 0,
            active: true,
            path: '',
            name: 'e2e-fake'
          },
          {
            id: 't1',
            storeId: seed.storeId,
            storeLabel: 'e2e-fake',
            storeBase: seed.base,
            kind: 'rename-only' as const,
            scrollTop: 0,
            active: false,
            path: seed.path,
            name: seed.path,
            size: seed.size
          }
        ];
        tx.objectStore('kv').put(entries, 'tabs');
        tx.oncomplete = () => {
          db.close();
          w.__vvSeedReady = true;
        };
        tx.onerror = () => {
          db.close();
          w.__vvSeedReady = true;
        };
      };
    },
    { base: opts.base, storeId, path: opts.path, size: opts.size }
  );
}

/** 等快照写库完成 */
async function waitSeedReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as unknown as { __vvSeedReady?: boolean }).__vvSeedReady === true,
    undefined,
    { timeout: 30_000 }
  );
}

/** hex 搜索状态位文本（.vv-hex-search-status 的 textContent） */
async function hexSearchStatus(page: Page): Promise<string> {
  return (await page.locator('.vv-hex-search-status').textContent()) ?? '';
}

async function openDir(page: Page, files: Array<{ name: string; type: string; bytes: Uint8Array }>): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((list) => {
    const fs = list.map(({ name, type, bytes }) => {
      const f = new File([bytes as unknown as BlobPart], name, { type });
      Object.defineProperty(f, 'webkitRelativePath', { value: `bbin/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(fs);
  }, files);
}

async function openFile(page: Page, name: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: name }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

/** 展开压缩包树内目录（details summary 首次展开懒加载子项），同 m4 惯例 */
async function expandArchiveDir(page: Page, dir: string): Promise<void> {
  await page.locator('.vv-archive summary.vv-tree-row', { hasText: dir }).click();
}

test('BIN-04：ELF 二进制进入 hex 视图，结构树字段与 ELF 头逐字段吻合', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await openDir(page, [{ name: 'sample.elf', type: 'application/octet-stream', bytes: makeElf64() }]);
  await openFile(page, 'sample.elf');

  // hex 视图（.elf 扩展名路由 hexRenderer），状态行识别为 ELF
  await expect(page.locator('.vv-hex-row').first()).toBeVisible();
  await expect(page.locator('.vv-hex-status')).toContainText('ELF');

  // 结构树：结构 → ELF 展开，叶子字段与头字节一致（readelf -h 同构字节核对：
  // Magic 7f 45 4c 46 / Class ELF64 / Data little endian / Type EXEC / Machine x86-64 /
  // Entry point 0x401000）
  await page.locator('.vv-hex-struct > summary').click();
  await page.locator('.vv-hex-struct summary', { hasText: 'ELF' }).click();
  await expect(page.locator('.vv-hex-struct')).toContainText('magic = 7f 45 4c 46');
  await expect(page.locator('.vv-hex-struct')).toContainText('class = 64-bit');
  await expect(page.locator('.vv-hex-struct')).toContainText('endian = little');
  await expect(page.locator('.vv-hex-struct')).toContainText('type = executable');
  await expect(page.locator('.vv-hex-struct')).toContainText('machine = x86-64');
  await expect(page.locator('.vv-hex-struct')).toContainText('entry = 4198400'); // 0x401000
});

test('BIN-08/BUG-12：加密混合包不整包拒绝——条目树完整、🔒 标记、加密条目报错、明文可预览', async ({
  page
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await openDir(page, [
    { name: 'encrypted-entries.zip', type: 'application/zip', bytes: b64Bytes(MIXED_ZIP_B64) }
  ]);
  await openFile(page, 'encrypted-entries.zip');

  const pane = page.locator('.vv-archive');
  // ① 不再整包拒绝：包内条目树渲染，plain/ 与 secret/ 均出现
  await expect(pane.locator('summary.vv-tree-row', { hasText: 'plain' })).toBeVisible({ timeout: 20_000 });
  await expect(pane.locator('summary.vv-tree-row', { hasText: 'secret' })).toBeVisible();

  // ② 加密条目逐条标记（锁形）
  await expandArchiveDir(page, 'secret');
  const lockedRow = pane.locator('.vv-tree-row', { hasText: 'locked.txt' });
  await expect(lockedRow).toBeVisible();
  await expect(lockedRow).toContainText('🔒');

  // ③ 点击加密条目报「加密不支持」（错误只作用于该条目）
  await lockedRow.click();
  await expect(page.locator('.vv-tab.active', { hasText: 'locked.txt' })).toBeVisible();
  await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-error-card')).toContainText('加密不支持');

  // ④ 同包明文条目照常预览（独立 code tab、内容正确，参照 BIN-06 口径）
  await page.locator('.vv-tab', { hasText: 'encrypted-entries.zip' }).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'encrypted-entries.zip' })).toBeVisible();
  await expandArchiveDir(page, 'plain');
  const openRow = pane.locator('.vv-tree-row', { hasText: 'open.txt' });
  await expect(openRow).toBeVisible();
  await expect(openRow).not.toContainText('🔒');
  await openRow.click();
  await expect(page.locator('.vv-tab.active', { hasText: 'open.txt' })).toBeVisible();
  await expect(page.locator('.vv-code-pre')).toContainText('plain open text');
});

test('BIN-10/BUG-13（树点击入口）：zip 改名 .txt 经 magic 预检重定向压缩包渲染器；正常命名不回归', async ({
  page
}) => {
  test.setTimeout(90_000);
  const zipBytes = new Uint8Array(readFileSync(`${repoRoot}/samples/m4/sample.zip`)); // 头部 504b0304
  await page.goto('/');
  await openDir(page, [
    { name: 'zip-as-txt.txt', type: 'text/plain', bytes: zipBytes },
    { name: 'control.zip', type: 'application/zip', bytes: zipBytes }
  ]);

  // ① 入口一（树点击）：改名件不以 code 渲染二进制乱码，而是重定向压缩包渲染器出条目树
  await openFile(page, 'zip-as-txt.txt');
  const pane = page.locator('.vv-archive');
  await expect(pane.locator('.vv-tree-row', { hasText: 'hello.txt' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-code-pre')).toHaveCount(0);

  // 可继续 BIN-06 式递归预览
  await pane.locator('.vv-tree-row', { hasText: 'hello.txt' }).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'hello.txt' })).toBeVisible();
  await expect(page.locator('.vv-code-pre')).toContainText('hello vviewer');

  // ③ 对照回归：正常命名的 .zip 仍直接进入压缩包渲染器
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: 'control.zip' }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: 'control.zip' })).toBeVisible();
  await expect(page.locator('.vv-archive .vv-tree-row', { hasText: 'notes.md' })).toBeVisible({
    timeout: 20_000
  });
});

test('BIN-11（错误面）：截断 zip（EOCD 缺失）与伪 zip 均落错误卡不崩、无条目树、无未捕获错误', async ({
  page
}) => {
  test.setTimeout(90_000);
  // 未捕获错误探针须先于 goto 挂载（渲染异常若逃出 dispatcher 才会被观测到）
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/');
  // 截断夹具：MIXED_ZIP_B64 取前 30 字节（保留 PK\x03\x04 头 → 走 jszip 分支，
  // loadAsync 因 EOCD 缺失抛错且非 encrypt 分支 → dispatcher 错误卡兜底）。
  const truncated = b64Bytes(MIXED_ZIP_B64).slice(0, 30);
  const fake = new TextEncoder().encode('not a zip');
  await openDir(page, [
    { name: 'truncated.zip', type: 'application/zip', bytes: truncated },
    { name: 'fake.zip', type: 'application/zip', bytes: fake }
  ]);

  // ① truncated.zip：错误卡 + detail 非空 + 无 .vv-archive 正常条目树
  await openFile(page, 'truncated.zip');
  await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.vv-error-card')).toHaveCount(1);
  await expect(page.locator('.vv-error-card .vv-error-detail')).toHaveText(/\S/, {
    timeout: 15_000
  });
  await expect(page.locator('.vv-archive')).toHaveCount(0);

  // ② fake.zip：非 zip 魔数走 libarchive 分支 → 格式错误归一为错误卡（不挂起、不崩）
  await openFile(page, 'fake.zip');
  await expect(page.locator('.vv-tab.active', { hasText: 'fake.zip' })).toBeVisible();
  await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.vv-error-card')).toHaveCount(1);
  await expect(page.locator('.vv-error-card .vv-error-detail')).toHaveText(/\S/, {
    timeout: 15_000
  });
  await expect(page.locator('.vv-error-card .vv-error-detail')).toContainText('无法识别的压缩包格式');
  await expect(page.locator('.vv-archive')).toHaveCount(0);

  // 全程无未捕获页面错误（错误面由 dispatcher 错误卡承接，不冒泡逃逸）
  expect(pageErrors).toEqual([]);
});

test('BIN-12：结构树其余 magic 矩阵——JPEG/GIF/PDF/GZIP/PE/Mach-O/Java class 逐格式识别与字段吻合', async ({
  page
}) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openDir(page, [
    { name: 'photo.jpg.bin', type: 'application/octet-stream', bytes: makeJpeg() },
    { name: 'anim.gif.bin', type: 'application/octet-stream', bytes: makeGif() },
    { name: 'doc.pdf.bin', type: 'application/octet-stream', bytes: makePdf() },
    { name: 'log.gz.bin', type: 'application/octet-stream', bytes: makeGzip() },
    { name: 'app.exe.bin', type: 'application/octet-stream', bytes: makePe() },
    { name: 'lib.dylib.bin', type: 'application/octet-stream', bytes: makeMacho() },
    { name: 'App.class.bin', type: 'application/octet-stream', bytes: makeClassMagic() }
  ]);

  const assertStruct = async (name: string, statusText: string, fields: string[]): Promise<void> => {
    await openFile(page, name);
    await expect(page.locator('.vv-hex-status')).toContainText(statusText);
    await page.locator('.vv-hex-struct > summary').click();
    await expect(page.locator('.vv-hex-struct')).toContainText(fields[0]!, { timeout: 10_000 });
    for (const f of fields) await expect(page.locator('.vv-hex-struct')).toContainText(f);
  };

  // JPEG：SOI + APP0 JFIF（struct.ts:251-259 解析口径）
  await assertStruct('photo.jpg.bin', 'JPEG', ['marker = APP0 JFIF']);
  // GIF：版本/宽高（LE 直读）+ GCT 位
  await assertStruct('anim.gif.bin', 'GIF', ['version = GIF89a', 'width = 4', 'height = 3', 'no-GCT']);
  // PDF：%PDF-1.7 头
  await assertStruct('doc.pdf.bin', 'PDF', ['version = 1.7']);
  // GZIP：deflate 方法 + mtime=0
  await assertStruct('log.gz.bin', 'GZIP', ['method = deflate']);
  // PE：DOS magic + e_lfanew 沿链 PEHeader（machine x64 / sections）
  await assertStruct('app.exe.bin', 'PE', ['dosMagic = MZ', 'machine = x64', 'numberOfSections = 3']);
  // Mach-O 64：cpuType/filetype（cf fa ed fe LE）
  await assertStruct('lib.dylib.bin', 'Mach-O', ['cpuType = x86_64', 'filetype = execute']);
  // Java class（cafebabe）：同 Mach-O magic 分支，root value 区分 'fat binary / Java class'
  await openFile(page, 'App.class.bin');
  await expect(page.locator('.vv-hex-status')).toContainText('Mach-O');
  await page.locator('.vv-hex-struct > summary').click();
  await expect(page.locator('.vv-hex-struct')).toContainText('fat binary / Java class');
  await expect(page.locator('.vv-hex-struct')).toContainText('magic = ca fe ba be');
});

test('BIN-13：ZIP EOCD 尾窗扫描——EOCD 在 8KB head 之外的 >8KB 归档仍出 EOCD 节点（entries/CD 大小吻合）', async ({
  page
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  // EOCD 绝对偏移 = 30 + 4(name) + 16384(payload) + 50(cd) = 16468 > 8192 head 窗——
  // 头内反向扫描必空手（tail 参数引入前的旧实现即此形态），EOCD 节点缺席即红
  const zip = makeTailZip(16_384);
  expect(zip.eocdOffset).toBeGreaterThan(8192);
  await openDir(page, [{ name: 'big-stored.zip.bin', type: 'application/octet-stream', bytes: zip.bytes }]);
  await openFile(page, 'big-stored.zip.bin');

  await expect(page.locator('.vv-hex-status')).toContainText('ZIP', { timeout: 20_000 });
  await page.locator('.vv-hex-struct > summary').click();
  await page.locator('.vv-hex-struct summary', { hasText: 'ZIP' }).click();
  // EOCD 子字段：entries 与 centralDirectorySize（精确值与手工构造逐字节吻合）
  await expect(page.locator('.vv-hex-struct')).toContainText('entries = 1', { timeout: 10_000 });
  await expect(page.locator('.vv-hex-struct')).toContainText(`centralDirectorySize = ${zip.cdSize}`);
  // EOCD 节点在场即证明扫描落在尾窗（head 内无 PK\5\6——EOCD 只存在于尾部 22B）
  await expect(page.locator('.vv-hex-struct')).toContainText('EOCD');
});

test('BIN-14：hex 窗口搜索中途取消——忙碌态可观测、取消即「已取消」+ 忙碌复位、后续搜索照常可用', async ({
  page
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  // 8MB 全 'A'（首 7 字节插 'pattern' 作第二段搜索的命中布点——大小写开关默认
  // 敏感，布点必须与针同字面）——窗口搜索按 1MB 步进 Range 拉取，每请求延迟
  // 250ms 把忙碌窗口撑到 ≥2s 可靠可观测（无延迟时毫秒级完成，取消态无法锚）
  const big = Buffer.alloc(8 * 1024 * 1024, 0x41);
  big.write('pattern', 0);
  const srv = await startMiniRangeServer({ name: 'big.bin', bytes: big, delayMs: 250 });
  try {
    await seedRemoteBinTab(page, { base: srv.base, path: 'big.bin', size: big.length });
    await page.goto('/');
    await waitSeedReady(page);
    await expect(tabNamed(page, 'big.bin')).toBeVisible({ timeout: 30_000 });
    await tabNamed(page, 'big.bin').click();
    await expect(page.locator('.vv-hex-row').first()).toBeVisible({ timeout: 30_000 });

    // 无命中针（纯文本、非 hex 形）触发窗口搜索：忙碌态 = 取消钮可见 + 进度分式状态位
    const search = page.locator('.vv-hex-search');
    await search.fill('zzzzzz');
    await search.press('Enter');
    const cancelBtn = page.locator('.vv-hex-search-cancel');
    await expect(cancelBtn).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => hexSearchStatus(page), { timeout: 15_000, message: '忙碌态进度分式未出现' })
      .toMatch(/^\d+\//);

    // 中途取消：状态位「已取消」+ 忙碌复位（取消钮隐藏）
    await cancelBtn.click();
    await expect(page.locator('.vv-hex-search-status')).toHaveText('已取消', { timeout: 10_000 });
    await expect(cancelBtn).toBeHidden();

    // 后续搜索照常可用：'pattern'（大小写不敏感）命中布点 → 「N 处命中」状态位
    await search.fill('pattern');
    await search.press('Enter');
    await expect
      .poll(() => hexSearchStatus(page), { timeout: 60_000, message: '取消后的新搜索未产出命中状态位' })
      .toContain('处命中');

    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  } finally {
    await srv.close();
  }
});

test('BIN-15：hex 窗口搜索供数失败——读失败经 abort 收口「搜索数据读取失败」+ 忙碌复位，零错误卡零未捕获', async ({
  page
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  const big = Buffer.alloc(8 * 1024 * 1024, 0x41);
  const srv = await startMiniRangeServer({ name: 'big.bin', bytes: big, delayMs: 250 });
  try {
    await seedRemoteBinTab(page, { base: srv.base, path: 'big.bin', size: big.length });
    await page.goto('/');
    await waitSeedReady(page);
    await expect(tabNamed(page, 'big.bin')).toBeVisible({ timeout: 30_000 });
    await tabNamed(page, 'big.bin').click();
    await expect(page.locator('.vv-hex-row').first()).toBeVisible({ timeout: 30_000 });

    const search = page.locator('.vv-hex-search');
    await search.fill('zzzzzz');
    await search.press('Enter');
    const cancelBtn = page.locator('.vv-hex-search-cancel');
    await expect(cancelBtn).toBeVisible({ timeout: 15_000 });

    // 忙碌中断供：此后所有 /api/file abort → search-need 的 read 闭包 reject →
    // client abortWindowSearch → onDone 携 error → hex 固定状态位（不落错误卡片）
    await page.route('**/api/file*', (route) => route.abort());
    await expect(page.locator('.vv-hex-search-status')).toHaveText('搜索数据读取失败', { timeout: 30_000 });
    await expect(cancelBtn).toBeHidden();

    // 失败面收敛：不落错误卡（读失败在状态位收口，不逃逸 dispatcher）；恢复供数
    // 后新搜索照常发起（unroute 摘除 abort handler → 恢复延迟 Range 供数 → 忙碌
    // 态重新可观测）并经取消收口「已取消」——UI 不悬挂的活性证据
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
    await page.unroute('**/api/file*');
    await search.fill('pattern');
    await search.press('Enter');
    await expect(cancelBtn).toBeVisible({ timeout: 15_000 });
    await cancelBtn.click();
    await expect(page.locator('.vv-hex-search-status')).toHaveText('已取消', { timeout: 10_000 });

    expect(pageErrors).toEqual([]);
  } finally {
    await srv.close();
  }
});

test('BIN-16：zip64 真渲染——zip64 extra 条目包落 jszip 分支：条目树完整、明文条目照常预览', async ({
  page
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await openDir(page, [{ name: 'zip64-stored.zip', type: 'application/zip', bytes: b64Bytes(ZIP64_STORED_B64) }]);
  await openFile(page, 'zip64-stored.zip');

  const pane = page.locator('.vv-archive');
  await expect(pane.locator('.vv-tree-row', { hasText: 'hello.txt' })).toBeVisible({ timeout: 20_000 });
  await expect(pane.locator('.vv-tree-row', { hasText: 'notes.txt' })).toBeVisible();

  // 明文条目递归预览（BIN-06 口径）：zip64 解包路径与常规 zip 同语义
  await pane.locator('.vv-tree-row', { hasText: 'hello.txt' }).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'hello.txt' })).toBeVisible();
  await expect(page.locator('.vv-code-pre')).toContainText('hello vviewer');
});

test('BIN-17：加密 zip64 哨兵包落错误卡——自解析分支 zip64 哨兵回退原错误（不崩、不挂起、无条目树）', async ({
  page
}) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/');
  await openDir(page, [
    { name: 'zip64-encrypted.zip', type: 'application/zip', bytes: b64Bytes(ZIP64_ENCRYPTED_B64) }
  ]);
  await openFile(page, 'zip64-encrypted.zip');

  // jszip 对加密条目整包抛错（'Encrypted zip are not supported'）→ 中心目录自解析
  // 命中 uncompSize 0xFFFFFFFF zip64 哨兵（zipStore.ts:184/:198）→ 回退原错误 →
  // dispatcher 错误卡。错误 detail 为 jszip 第三方英文串（非我方有码面，如实断言）。
  await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.vv-error-card')).toHaveCount(1);
  await expect(page.locator('.vv-error-card .vv-error-detail')).toHaveText(/Encrypted/, { timeout: 15_000 });
  await expect(page.locator('.vv-archive')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('BIN-18：200MB 上限错误卡——201MB 输入拒解析（jszip 分支 zip-n / libarchive 分支 archive-n）', async ({
  page
}) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/');
  // 页内构造 201MB（BUG-55 同款：evaluate 参数走 CDP 序列化不可用，File 在页面内
  // 包裹页内 buffer——零跨进程传输）。超限即 store 构造首行拒绝（zipStore.ts
  // MAX_ZIP_INPUT_BYTES：createZipStore 与 createLibarchiveStore 共用同一常数，
  // 先于任何解压），不进行内存解析。两分支各锚一面：
  // ① oversize.zip 首四字节 PK\3\4（isZipMagic 命中）→ createZipStore → zip-n 文案；
  // ② oversize.cpio 全零（非 PK magic）→ createLibarchiveStore → archive-n 文案。
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate(() => {
    const mk = (name: string, magic: Uint8Array | null): File => {
      const bytes = new Uint8Array(201 * 1024 * 1024); // 201MB > 200MB 上限
      if (magic) bytes.set(magic, 0);
      const f = new File([bytes], name, { type: 'application/zip' });
      Object.defineProperty(f, 'webkitRelativePath', { value: `bbin/${name}` });
      return f;
    };
    const pk = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([
      mk('oversize.zip', pk),
      mk('oversize.cpio', null)
    ]);
  });
  await openFile(page, 'oversize.zip');

  const card = page.locator('.vv-error-card');
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card).toHaveCount(1);
  // 有码错误 errors.archive.zip-n（zh 译文逐字节口径：含上限值与现值插值）
  await expect(card.locator('.vv-error-detail')).toHaveText(/zip 超过 200MB 上限（当前 201MB）/, {
    timeout: 30_000
  });
  await expect(page.locator('.vv-archive')).toHaveCount(0);

  // ② libarchive 分支：全零 .cpio → archive-n 文案（同一常数，同一拒解析语义）
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: 'oversize.cpio' }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(tabNamed(page, 'oversize.cpio')).toBeVisible();
  await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.vv-error-card')).toHaveCount(1);
  await expect(page.locator('.vv-error-card .vv-error-detail')).toHaveText(
    /归档超过 200MB 上限（当前 201MB）/,
    { timeout: 30_000 }
  );
  expect(pageErrors).toEqual([]);
});

test('BIN-19：7z/cpio 真渲染——libarchive 分支解码嵌入包：条目树完整、条目内容照常预览', async ({
  page
}) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openDir(page, [
    { name: 'tiny.7z', type: 'application/x-7z-compressed', bytes: b64Bytes(SEVEN_Z_B64) },
    { name: 'tiny.cpio', type: 'application/x-cpio', bytes: b64Bytes(CPIO_B64) }
  ]);

  const pane = page.locator('.vv-archive');
  // ① 7z：libarchive worker 解码（7-Zip 26.04 产出，libarchive wasm 本机实读通过）
  await openFile(page, 'tiny.7z');
  await expect(pane.locator('.vv-tree-row', { hasText: 'hello.txt' })).toBeVisible({ timeout: 20_000 });
  await expect(pane.locator('.vv-tree-row', { hasText: 'notes.txt' })).toBeVisible();
  await pane.locator('.vv-tree-row', { hasText: 'hello.txt' }).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'hello.txt' })).toBeVisible();
  await expect(page.locator('.vv-code-pre')).toContainText('hello vviewer');

  // ② cpio：newc 格式（GNU cpio 产出）同 libarchive 分支
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: 'tiny.cpio' }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: 'tiny.cpio' })).toBeVisible();
  await expect(pane.locator('.vv-tree-row', { hasText: 'hello.txt' })).toBeVisible({ timeout: 20_000 });
  await expect(pane.locator('.vv-tree-row', { hasText: 'notes.txt' })).toBeVisible();
  await pane.locator('.vv-tree-row', { hasText: 'notes.txt' }).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'notes.txt' })).toBeVisible();
  await expect(page.locator('.vv-code-pre')).toContainText('note line');
});
