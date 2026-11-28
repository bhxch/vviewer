// errors.test.ts — L6 收官批 Task 5（design 2026-11-28 §5.1/M21，plan Task 5）：
// render-binary 主线程中文 throw 码化锚 + HexSourceRangeError 收编锚（Task 3
// RemoteComputeError 先例：类保留 + 补挂 code/params）。zh 用户文案 = 双端 catalogs
// `errors.binary.*` 键值（zh 与被替换中文串逐字节等价），包内保持零 i18n 依赖。
//
// M40 worker 面枚举结论（判据链记 docs/e2e/binary-hex-archive.md 备注 + 任务报告）：
// binary.worker.ts 两处协议违约断言（单发任务类型穷尽守卫 / search-chunk 错位回灌）
// 不进 DOM 错误面——英文缺省剔除，不入本清单、不上键。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHex } from '../src/hex';
import { BinaryClient } from '../src/client';
import { createHexSource, HexSourceRangeError } from '../src/hexSource';
import { BINARY_ERROR_CODES, isBinaryError, binaryError, type BinaryErrorCode } from '../src/errors';

// jsdom 无 ResizeObserver（虚拟滚动依赖），全文件 stub（hexGoto.test 同款惯例）
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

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

/** 异步捕获（promise reject 身份断言用） */
async function captureAsync(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('预期 reject，未抛');
}

/** 码身份断言：isBinaryError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: BinaryErrorCode, params?: Record<string, string | number>): void {
  expect(isBinaryError(err), `应判为 binary 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

// ---------- 码单源身份 ----------

describe('binary 码单源（src/errors.ts）', () => {
  it('码清单 3 成员（两主线程 throw 码 + HexSourceRangeError 结构身份码）', () => {
    expect(BINARY_ERROR_CODES).toEqual([
      'binary.render-ctx-size-unknown',
      'binary.client-disposed',
      'binary.range-less-response'
    ]);
  });

  it('binaryError 构造器：message 兜底 = code', () => {
    const e = binaryError('binary.client-disposed');
    expect(e.message).toBe('binary.client-disposed');
    expectCoded(e, 'binary.client-disposed');
  });
});

// ---------- hex.ts renderHex 调用违约断言（错误卡面可达：hexRenderer.render → dispatcher）----------

describe('renderHex 调用违约（size 未知 ctx）', () => {
  it('size 未知的 ctx 拒绝进窗：binary.render-ctx-size-unknown（宁抛不截）', () => {
    const target = document.createElement('div');
    const ctx = {
      size: null,
      head: new Uint8Array(8),
      read: () => Promise.resolve(new Uint8Array(8))
    };
    const err = captureSync(() => renderHex(new Uint8Array(16), target, {}, ctx as never));
    expectCoded(err, 'binary.render-ctx-size-unknown');
  });

  it('ctx 缺省（全量模式）不触发违约', () => {
    const target = document.createElement('div');
    const instance = renderHex(new Uint8Array(16), target);
    instance.destroy();
    expect(true).toBe(true); // 未抛即过（违约守卫只在 ctx 在场且 size 未知时触发）
  });
});

// ---------- client.ts dispose 拒绝（Error 对象路径挂码）----------

describe('BinaryClient dispose 在途拒绝', () => {
  it('dispose 后在途 parseStruct reject：binary.client-disposed', async () => {
    const posted: unknown[] = [];
    const fakeWorker = {
      onmessage: null,
      postMessage: (msg: unknown) => {
        posted.push(msg);
      },
      terminate: () => {}
    } as unknown as Worker;
    const client = new BinaryClient(fakeWorker);
    const p = client.parseStruct(new Uint8Array(8).slice());
    client.dispose();
    const err = await captureAsync(p);
    expectCoded(err, 'binary.client-disposed');
    expect(posted.length).toBe(1); // dispose 前请求已投递
  });
});

// ---------- HexSourceRangeError 收编（类保留 + 补挂 code/params）----------

describe('HexSourceRangeError 收编', () => {
  it('instanceof 类身份与 full 携带不变；补挂 code=binary.range-less-response（结构身份不上键）与 params', () => {
    const full = new Uint8Array(128);
    const e = new HexSourceRangeError(full, 64);
    expect(e).toBeInstanceOf(HexSourceRangeError);
    expect(e.name).toBe('HexSourceRangeError');
    expect(e.full).toBe(full);
    expectCoded(e, 'binary.range-less-response', { got: 128, requested: 64 });
  });

  it('短读违约（read 闭包返回不足）消息为英文缺省（M21 剔除：message 被 structReady/窗口 catch 吞为固定兜底串，不上 DOM）', async () => {
    const FULL = new Uint8Array(2 * 64 * 1024);
    const src = createHexSource(FULL.length, FULL.slice(0, 8), async () => new Uint8Array(4));
    const err = await captureAsync(src.ensure(64 * 1024, 64 * 1024 + 16));
    expect(err).toBeInstanceOf(Error);
    expect(isBinaryError(err)).toBe(false); // 短读不挂 binary 域码（剔除面）
    expect((err as Error).message).toContain('hexSource');
  });
});
