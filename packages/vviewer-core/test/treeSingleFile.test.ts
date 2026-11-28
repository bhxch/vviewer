import { describe, it, expect, vi, afterEach } from 'vitest';
import { createSingleFileStore } from '../src/tree/singleFile';
import { createUrlStore } from '../src/tree/singleFile';
import { isTreeError, type TreeErrorCode } from '../src/tree/errors';

/** rejects 取域码 helper（T2：树域错误身份 = 域码）。 */
async function rejectTreeCode(p: Promise<unknown>): Promise<TreeErrorCode> {
  const err: unknown = await p.then(
    () => {
      throw new Error('expected rejection');
    },
    (e: unknown) => e
  );
  if (!isTreeError(err)) throw new Error(`not a tree coded error: ${String(err)}`);
  return err.code;
}

describe('createSingleFileStore', () => {
  it('reads file bytes and lists single root node', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'a.bin');
    const store = createSingleFileStore(file);
    expect(store.id.startsWith('single:a.bin:3:')).toBe(true);
    expect(store.displayName()).toBe('a.bin');
    const nodes = await store.listChildren('');
    // 注：实现携带 mtime（File.lastModified），比 brief 原测试多断言该字段
    expect(nodes).toEqual([
      { name: 'a.bin', path: 'a.bin', kind: 'file', size: 3, mtime: file.lastModified }
    ]);
    expect(await store.read('a.bin')).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('rejects unknown path（T2 码上行：tree.unknown-path + params.path）', async () => {
    const store = createSingleFileStore(new File([new Uint8Array([1])], 'a.bin'));
    const err: unknown = await store.read('b.bin').then(() => null, (e: unknown) => e);
    expect(isTreeError(err) && err.code).toBe('tree.unknown-path');
    expect(isTreeError(err) && err.params?.path).toBe('b.bin');
  });

  it('signal 预先 aborted → 入口立即 reject（取消统一 DOMException AbortError）', async () => {
    // File.arrayBuffer() 无 signal 形参：取消只能入口截断（localFiles 同款语义）。
    // 错误身份统一为 DOMException('Read cancelled', 'AbortError')——message 为内部身份面（Task 7 英文化，判定只看 name），
    // 调用方按 err.name === 'AbortError' 判别取消（非读失败）
    const store = createSingleFileStore(new File([new Uint8Array([1])], 'a.bin'));
    const controller = new AbortController();
    controller.abort();
    await expect(
      store.read('a.bin', { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError', message: 'Read cancelled' });
  });
});

describe('createUrlStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches bytes lazily and derives node name from url', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'text/plain; charset=utf-8' },
      arrayBuffer: async () => new Uint8Array([9, 8, 7]).buffer
    }));
    vi.stubGlobal('fetch', fetchMock);
    const store = createUrlStore('https://example.com/dir/log%20file.txt?v=1');
    expect(store.id).toMatch(/^url:[0-9a-f]{8}$/);
    expect(store.displayName()).toBe('https://example.com/dir/log%20file.txt?v=1');
    expect(await store.listChildren('')).toEqual([
      { name: 'log file.txt', path: 'log file.txt', kind: 'file' }
    ]);
    expect(await store.read('log file.txt')).toEqual(new Uint8Array([9, 8, 7]));
    // 流式硬化：fetch 增 init 形参透传 signal（无 signal 时为 { signal: undefined }），
    // URL 断言语义不变
    expect(fetchMock).toHaveBeenCalledWith('https://example.com/dir/log%20file.txt?v=1', {
      signal: undefined
    });
  });

  it('throws with reason on http failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(0)
      }))
    );
    const store = createUrlStore('https://example.com/missing.txt');
    const err: unknown = await store.read('missing.txt').then(() => null, (e: unknown) => e);
    expect(isTreeError(err) && err.code).toBe('tree.http-fetch-failed');
    expect(isTreeError(err) && err.params?.status).toBe(404);
  });

  it('rejects 200 text/html fallback for non-html name (BUG-29)', async () => {
    // 伺服层 SPA fallback：裸路径 200 + text/html（index.html 内容）不再被当文件
    // 内容静默渲染——抛「疑似目录或 404 页面」，走读取失败错误卡片
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'text/html; charset=utf-8' },
      arrayBuffer: async () => new TextEncoder().encode('<!doctype html><html>…').buffer
    }));
    vi.stubGlobal('fetch', fetchMock);
    const store = createUrlStore('https://example.com/samples/m1/hello.js');
    expect(await rejectTreeCode(store.read('hello.js'))).toBe('tree.html-fallback');
    // 失败尝试不留缓存：同 store 后续重试仍重新 fetch
    expect(await rejectTreeCode(store.read('hello.js'))).toBe('tree.html-fallback');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('allows 200 text/html for intentional .html preview (BUG-29 exemption)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/html' },
        arrayBuffer: async () => new TextEncoder().encode('<h1>hi</h1>').buffer
      }))
    );
    const store = createUrlStore('https://example.com/page.html');
    await expect(store.read('page.html')).resolves.toBeDefined();
  });

  it('signal 预先 aborted → fetch 未发起即 reject（取消统一 DOMException AbortError）', async () => {
    // 预 abort 分支与 createSingleFileStore 同款入口截断：取消不产生网络等待，
    // 错误身份统一 DOMException AbortError（message「Read cancelled」，Task 7 英文化）
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const store = createUrlStore('https://example.com/a.txt');
    const controller = new AbortController();
    controller.abort();
    await expect(
      store.read('a.txt', { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError', message: 'Read cancelled' });
    expect(fetchMock).not.toHaveBeenCalled(); // 入口截断在 fetch 之前
  });
});
