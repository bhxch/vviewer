// errors.test.ts — L6 收官批 Task 5（design 2026-11-28 §5.1/M21，plan Task 5）：
// render-archive 22 处主线程中文 throw 码化锚——可观测面逐处断言码身份（isArchiveError
// 收窄 + code 精确匹配 + params 形态），降级链内部控制流锚 ARCHIVE_ERROR_CODES 成员
// 身份。zh 用户文案 = 双端 catalogs `errors.archive.*` 键值（zh 与被替换中文串逐字节
// 等价，聚合机检 + e2e 中文锚承接），包内保持零 i18n 依赖。
//
// M40 worker 面备注：本包无我方代码在 worker 执行面 throw（第三方 libarchive.js 英文
// message 经主线程 normalizeLibarchiveError 转写挂码）——判据链记
// docs/e2e/binary-hex-archive.md 备注 + 任务报告。
import { describe, expect, it, vi, afterEach } from 'vitest';
import { createZipStore, normalizeZipError, parseZipCentralDirectory } from '../src/zipStore';
import { normalizeLibarchiveError } from '../src/libarchiveStore';
import { ARCHIVE_ERROR_CODES, isArchiveError, archiveError, type ArchiveErrorCode } from '../src/errors';

// ---------- 断言装置 ----------

/** 同步捕获（throw 身份断言用） */
function captureSync(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('预期同步 throw，未抛');
}

/** 异步捕获（store.read reject 身份断言用） */
async function captureAsync(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('预期 reject，未抛');
}

/** 码身份断言：isArchiveError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: ArchiveErrorCode, params?: Record<string, string | number>): void {
  expect(isArchiveError(err), `应判为 archive 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

// ---------- 码单源身份 ----------

describe('archive 码单源（src/errors.ts）', () => {
  it('码清单 17 成员（含内部控制流/超时码：中心目录自解析三码 + 四超时码 + 空归档变体）', () => {
    expect(ARCHIVE_ERROR_CODES).toEqual([
      'archive.entry-encrypted',
      'archive.zip-central-directory-missing',
      'archive.zip64-encrypted-unsupported',
      'archive.zip-central-directory-corrupt',
      'archive.zip-oversize',
      'archive.archive-oversize',
      'archive.dir-entry-unreadable',
      'archive.nesting-depth-exceeded',
      'archive.path-not-found',
      'archive.store-closed',
      'archive.format-unrecognized',
      'archive.format-unrecognized-or-empty',
      'archive.whole-encrypted',
      'archive.open-timeout',
      'archive.encrypt-check-timeout',
      'archive.list-timeout',
      'archive.extract-timeout'
    ]);
  });

  it('archiveError 构造器：message 兜底 = code，cause 透传保留底层失败链', () => {
    const cause = new Error('underlying');
    const e = archiveError('archive.path-not-found', { path: 'x' }, cause);
    expect(e.message).toBe('archive.path-not-found');
    expect(e.cause).toBe(cause);
    expectCoded(e, 'archive.path-not-found', { path: 'x' });
  });
});

// ---------- zipStore 码化（8 码 12 处）----------

async function makeZip(): Promise<Uint8Array> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file('hello.txt', 'hello vviewer');
  zip.file('nested/inner.txt', 'inner content');
  return (await zip.generateAsync({ type: 'uint8array' })) as Uint8Array;
}

describe('zipStore 码化', () => {
  it('超 200MB 输入：archive.zip-oversize，params.mb 为 toFixed(0) 串', async () => {
    const fake = { length: 201 * 1024 * 1024 } as Uint8Array;
    const err = await captureAsync(createZipStore(fake));
    expectCoded(err, 'archive.zip-oversize', { mb: '201' });
  });

  it('read 目录条目：archive.dir-entry-unreadable 携 path', async () => {
    const store = await createZipStore(await makeZip());
    expectCoded(await captureAsync(store.read('nested')), 'archive.dir-entry-unreadable', { path: 'nested' });
  });

  it('read 未知路径：archive.path-not-found 携 path', async () => {
    const store = await createZipStore(await makeZip());
    expectCoded(await captureAsync(store.read('no/such.txt')), 'archive.path-not-found', { path: 'no/such.txt' });
  });

  it('depth 届满 store 内嵌归档条目：archive.nesting-depth-exceeded 携 max；普通条目放行', async () => {
    const JSZip = (await import('jszip')).default;
    const inner = new JSZip();
    inner.file('plain.txt', 'still readable');
    const nested = new JSZip();
    nested.file('x.txt', 'x');
    inner.file('nested.zip', await nested.generateAsync({ type: 'uint8array' }));
    const store = await createZipStore(await inner.generateAsync({ type: 'uint8array' }), 'zip:zip:zip');
    await expect(store.read('plain.txt')).resolves.toBeInstanceOf(Uint8Array);
    expectCoded(await captureAsync(store.read('nested.zip')), 'archive.nesting-depth-exceeded', { max: 3 });
  });

  it('normalizeZipError：加密条目转 archive.entry-encrypted，其余透传（无码身份）', () => {
    expectCoded(
      normalizeZipError(new Error('Encrypted ZIP: file is encrypted with unsupported algorithm')),
      'archive.entry-encrypted'
    );
    const passthrough = new Error('corrupt zip');
    expect(normalizeZipError(passthrough)).toBe(passthrough);
    expect(isArchiveError(passthrough)).toBe(false);
  });

  it('中心目录自解析：EOCD 缺失 / ZIP64 双哨兵 / CDH 损坏各挂专属码（内部控制流：产出被混合包路径换回 jszip 原错误，锚码清单成员）', () => {
    expectCoded(
      captureSync(() => parseZipCentralDirectory(new TextEncoder().encode('not a zip at all...........'))),
      'archive.zip-central-directory-missing'
    );
    // cdOffset=0xFFFFFFFF 哨兵
    const eocdOffset = new Uint8Array(22);
    eocdOffset.set([0x50, 0x4b, 0x05, 0x06], 0);
    eocdOffset.set([0xff, 0xff], 16);
    eocdOffset.set([0xff, 0xff], 18);
    expectCoded(captureSync(() => parseZipCentralDirectory(eocdOffset)), 'archive.zip64-encrypted-unsupported');
    // total=0xFFFF 哨兵
    const eocdTotal = new Uint8Array(22);
    eocdTotal.set([0x50, 0x4b, 0x05, 0x06], 0);
    eocdTotal.set([0xff, 0xff], 10);
    expectCoded(captureSync(() => parseZipCentralDirectory(eocdTotal)), 'archive.zip64-encrypted-unsupported');
    // CDH magic 损坏（total=1、cdOffset=0 指向非法 CDH）
    const cdh = new Uint8Array(46);
    cdh.set([0x50, 0x4b, 0x02, 0x03], 0); // 期望 0x02014b50，写错 magic
    const buf = new Uint8Array(cdh.length + 22);
    buf.set(cdh, 0);
    buf.set([0x50, 0x4b, 0x05, 0x06], cdh.length);
    buf[cdh.length + 10] = 1; // total entries = 1
    expectCoded(captureSync(() => parseZipCentralDirectory(buf)), 'archive.zip-central-directory-corrupt');
  });
});

// ---------- libarchiveStore 码化（10 码）----------

describe('libarchiveStore 码化', () => {
  it('超 200MB 输入：archive.archive-oversize，params.mb 为 toFixed(0) 串', async () => {
    const fake = { length: 201 * 1024 * 1024 } as Uint8Array;
    const err = await captureAsync(createLibarchiveStoreOf(fake));
    expectCoded(err, 'archive.archive-oversize', { mb: '201' });
  });

  it('normalizeLibarchiveError：加密/已关闭/wasm 崩溃转对应码，其余透传', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expectCoded(normalizeLibarchiveError(new Error('File is encrypted')), 'archive.entry-encrypted');
      expectCoded(normalizeLibarchiveError(new Error('archive already closed')), 'archive.store-closed');
      expectCoded(normalizeLibarchiveError(new Error('unrecognized format')), 'archive.format-unrecognized');
      const wasmCrash = new Error('memory access out of bounds');
      wasmCrash.name = 'RuntimeError';
      expectCoded(normalizeLibarchiveError(wasmCrash), 'archive.format-unrecognized');
      const passthrough = new Error('some other failure');
      expect(normalizeLibarchiveError(passthrough)).toBe(passthrough);
    } finally {
      warn.mockRestore();
    }
  });
});

/** 超限输入在模块加载前即拒绝：createLibarchiveStore 直驱（不触 wasm 加载） */
async function createLibarchiveStoreOf(buffer: Uint8Array): Promise<unknown> {
  const { createLibarchiveStore } = await import('../src/libarchiveStore');
  return createLibarchiveStore(buffer);
}

afterEach(() => {
  vi.restoreAllMocks();
});
