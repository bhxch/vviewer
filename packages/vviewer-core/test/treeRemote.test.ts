import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRemoteStore,
  getRemoteBase,
  getRemoteMeta,
  normalizeServerBase,
  SESSION_LAST_SERVER_KEY,
  type LastServerRecord
} from '../src/tree/remote';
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

/** fetch 响应桩（tree 响应）：仅含 store 用到的 ok/status/json/headers.get */
function treeResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): unknown {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: { get: (name: string) => map.get(name.toLowerCase()) ?? null }
  };
}

/** fetch 响应桩（file 响应）：arrayBuffer + X-VV-* 检测头；status 可选（206 = Range 区间响应） */
function fileResponse(
  bytes: Uint8Array,
  headers: Record<string, string> = {},
  status = 200
): unknown {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: true, // request 只看 res.ok：200（全量）与 206（区间）均按成功交付
    status,
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    headers: { get: (name: string) => map.get(name.toLowerCase()) ?? null }
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createRemoteStore', () => {
  it('derives id from base+label hash and reports dirLabel', () => {
    const store = createRemoteStore('http://127.0.0.1:8321/', null, '样例');
    expect(store.id).toMatch(/^remote:[0-9a-f]{8}$/);
    expect(store.displayName()).toBe('样例');
  });

  it('records the server base for the created store (M7 reconnect recovery)', () => {
    const store = createRemoteStore('http://127.0.0.1:8321/', null, 'srv');
    expect(getRemoteBase(store.id)).toBe('http://127.0.0.1:8321');
    expect(getRemoteBase('localfs:nope')).toBeUndefined();
  });

  it('listChildren GETs /api/tree with Bearer and maps nodes', async () => {
    const fetchMock = vi.fn(async () =>
      treeResponse({
        entries: [
          { name: 'sample.js', kind: 'file', size: 3, mtime: 123 },
          { name: 'sub', kind: 'dir' }
        ]
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = createRemoteStore('http://127.0.0.1:8321', 'tok-1', 'srv');
    const nodes = await store.listChildren('sub');
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8321/api/tree?path=sub', {
      headers: { authorization: 'Bearer tok-1' },
      signal: expect.anything() // request() 挂 30s AbortSignal.timeout
    });
    expect(nodes).toEqual([
      { name: 'sample.js', path: 'sub/sample.js', kind: 'file', size: 3, mtime: 123 },
      { name: 'sub', path: 'sub/sub', kind: 'dir' }
    ]);
  });

  it('omits authorization header when token is null', async () => {
    const fetchMock = vi.fn(async () => treeResponse({ entries: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'srv');
    await store.listChildren('');
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8321/api/tree?path=', {
      headers: {},
      signal: expect.anything()
    });
  });

  it('percent-encodes the path parameter', async () => {
    const fetchMock = vi.fn(async () => treeResponse({ entries: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'srv');
    await store.listChildren('a b/中文.txt');
    expect(fetchMock).toHaveBeenCalledWith(
      `http://127.0.0.1:8321/api/tree?path=${encodeURIComponent('a b/中文.txt')}`,
      { headers: {}, signal: expect.anything() }
    );
  });

  it.each([401, 403, 404])('throws with status code on HTTP %d（T2 码上行：tree.remote-http-failed + params.status）', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async () => treeResponse({ error: 'nope' }, status)));
    const store = createRemoteStore('http://127.0.0.1:8321', 'tok', 'srv');
    const err: unknown = await store.listChildren('x').then(() => null, (e: unknown) => e);
    expect(isTreeError(err)).toBe(true);
    expect(isTreeError(err) && err.code).toBe('tree.remote-http-failed');
    expect(isTreeError(err) && err.params?.status).toBe(status);
  });

  it('read GETs /api/file, returns bytes, and stores X-VV meta', async () => {
    const fetchMock = vi.fn(async () =>
      fileResponse(new Uint8Array([1, 2, 3]), { 'X-VV-Lang': 'python', 'X-VV-Encoding': 'gb18030' })
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = createRemoteStore('http://127.0.0.1:8321', 'tok', 'meta-srv');
    const bytes = await store.read('a.py');
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8321/api/file?path=a.py', {
      headers: { authorization: 'Bearer tok' },
      signal: expect.anything()
    });
    expect(bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(getRemoteMeta(store.id, 'a.py')).toEqual({ lang: 'python', encoding: 'gb18030' });
  });

  it('read without X-VV headers leaves no meta', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => fileResponse(new Uint8Array([9]))));
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'nometa-srv');
    await store.read('plain.txt');
    expect(getRemoteMeta(store.id, 'plain.txt')).toBeUndefined();
  });

  // 终审 I-1：X-VV-Encoding 白名单单源自 ENCODING_VALUES 后，扩列值不再被静默丢弃
  //（shift_jis 曾不在白名单内，asEncoding 返回 undefined）
  it('read with expanded encoding header (shift_jis) stores meta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => fileResponse(new Uint8Array([9]), { 'x-vv-encoding': 'shift_jis' }))
    );
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'sjis-srv');
    await store.read('log.txt');
    expect(getRemoteMeta(store.id, 'log.txt')).toEqual({ encoding: 'shift_jis' });
  });

  it('read with lang-only header stores partial meta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => fileResponse(new Uint8Array([9]), { 'x-vv-lang': 'rust' }))
    );
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'langonly-srv');
    await store.read('Makefile');
    expect(getRemoteMeta(store.id, 'Makefile')).toEqual({ lang: 'rust' });
  });

  it('read errors carry the status code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        json: async () => ({ error: 'path not found' }),
        headers: { get: () => null }
      }))
    );
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'err-srv');
    const err: unknown = await store.read('missing.txt').then(() => null, (e: unknown) => e);
    expect(isTreeError(err) && err.code).toBe('tree.remote-http-failed');
    expect(isTreeError(err) && err.params).toEqual({ status: 404, detail: ': path not found' });
  });

  it('read 带 range：透传 Range 头（bytes=start-end），206 返回区间字节', async () => {
    const slice = Uint8Array.from({ length: 100 }, (_, i) => i);
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      // 桩内校验 Range 头形状：未透传/格式错即在此失败
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers.range).toBe('bytes=100-199');
      return fileResponse(slice, {}, 206);
    });
    vi.stubGlobal('fetch', fetchMock);
    const store = createRemoteStore('http://127.0.0.1:8321', 'tok', 'range-srv');
    const got = await store.read('a.bin', { range: { start: 100, end: 199 } });
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8321/api/file?path=a.bin', {
      headers: { authorization: 'Bearer tok', range: 'bytes=100-199' },
      signal: expect.anything()
    });
    expect(got).toHaveLength(100); // 206：服务器已按区间切片，原样交付
    expect(store.rangeCapable).toBe(true);
  });

  it('read 带 range 但服务器忽略 Range 回 200 全量：原样返回全量（调用方自校验）', async () => {
    const FULL = Uint8Array.from({ length: 256 }, (_, i) => i % 256);
    // 桩忽略 Range 头：回 200 + 全量（老服务器/代理剥离 Range 的形态）
    vi.stubGlobal('fetch', vi.fn(async () => fileResponse(FULL)));
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'full-srv');
    const got = await store.read('a.bin', { range: { start: 0, end: 9 } });
    expect(got).toHaveLength(FULL.length); // 不做客户端切片：spec §2.3 调用方自校验
    expect(got).toEqual(FULL);
  });
});

describe('normalizeServerBase', () => {
  it('prepends http:// when scheme missing and strips trailing slashes', () => {
    expect(normalizeServerBase('127.0.0.1:8321')).toBe('http://127.0.0.1:8321');
    expect(normalizeServerBase('localhost:8321/')).toBe('http://localhost:8321');
    expect(normalizeServerBase(' http://a.b:80/ ')).toBe('http://a.b:80');
    expect(normalizeServerBase('https://example.com')).toBe('https://example.com');
  });

  it('strips the known /api suffix (mistaken paste of an API endpoint)', () => {
    expect(normalizeServerBase('http://127.0.0.1:8321/api')).toBe('http://127.0.0.1:8321');
    expect(normalizeServerBase('127.0.0.1:8321/api/')).toBe('http://127.0.0.1:8321');
    // host 恰为 "api" 不是路径后缀：保留
    expect(normalizeServerBase('http://api')).toBe('http://api');
    // 其他 path（反向代理前缀等）保留原样，交由请求错误信息提示
    expect(normalizeServerBase('http://a.b:80/proxy/api')).toBe('http://a.b:80/proxy/api');
    expect(normalizeServerBase('http://a.b:80/vv')).toBe('http://a.b:80/vv');
  });
});

/** EventSource 桩：记录实例与 URL，测试内手动 emit/fail 驱动回调 */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static reset(): void {
    FakeEventSource.instances = [];
  }
  url: string;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  close(): void {
    this.closed = true;
  }
  emit(data: string): void {
    if (!this.closed) this.onmessage?.({ data });
  }
  fail(): void {
    if (!this.closed) this.onerror?.();
  }
}

/** ticket 响应桩：区分 /api/ticket 与其他请求 */
function ticketFetch(ticket: string | null): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/api/ticket')) {
      if (ticket === null) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ ticket }) };
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as unknown as typeof fetch;
}

/** 刷新微任务队列（ticket fetch 桩立即 resolve，两轮宏任务足够开流） */
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('createRemoteStore watch/close（M5 SSE 变更订阅）', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('watch 换票（带 Bearer）后开 /api/events 流，changed 帧通知监听器', async () => {
    const fetchMock = vi.fn(ticketFetch('tk-1'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.reset();
    const store = createRemoteStore('http://127.0.0.1:8399', 'e2etoken', 'srv');
    const seen: string[][] = [];
    store.watch((paths) => seen.push(paths));
    await flush();
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8399/api/ticket', {
      method: 'POST',
      headers: { authorization: 'Bearer e2etoken' }
    });
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0]!.url).toBe('http://127.0.0.1:8399/api/events?ticket=tk-1');
    FakeEventSource.instances[0]!.emit('{"type":"changed","paths":["sample.js","sub/inner.txt"]}');
    expect(seen).toEqual([['sample.js', 'sub/inner.txt']]);
    store.close();
  });

  it('无 token 时换票请求不带 authorization 头', async () => {
    const fetchMock = vi.fn(ticketFetch('tk-0'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.reset();
    const store = createRemoteStore('http://127.0.0.1:8399', null, 'srv');
    store.watch(() => {});
    await flush();
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8399/api/ticket', {
      method: 'POST',
      headers: {}
    });
    store.close();
  });

  it('换票失败退避重试；错误帧后手动重开并换新票（ticket 一次性，原生重连会永远 401）', async () => {
    vi.useFakeTimers();
    // 首次换票失败，之后每次发新票
    const tickets: (string | null)[] = [null, 'tk-2', 'tk-3'];
    const fetchMock = vi.fn((async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/ticket')) {
        const t = tickets.length > 0 ? tickets.shift()! : 'tk-late'; // 注意 ?? 会把队列里的 null 也吃掉
        if (t === null) return { ok: false, status: 500, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ ticket: t }) };
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as unknown as typeof fetch);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.reset();
    const store = createRemoteStore('http://127.0.0.1:8399', null, 'srv');
    store.watch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.instances).toHaveLength(0); // 首次换票失败：不开流
    await vi.advanceTimersByTimeAsync(1000); // 1s 退避后重试，这次成功
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.instances).toHaveLength(1);
    const first = FakeEventSource.instances[0]!;
    expect(first.url).toBe('http://127.0.0.1:8399/api/events?ticket=tk-2');
    first.emit('{"type":"changed","paths":["a.txt"]}');
    first.fail(); // 连接断开：应关掉并重新换票开新流
    expect(first.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeEventSource.instances).toHaveLength(2); // 新票新流
    expect(FakeEventSource.instances[1]!.url).toBe('http://127.0.0.1:8399/api/events?ticket=tk-3');
    store.close();
  });

  it('watch-error 帧（服务端 watch 降级）断流且不再重连', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(ticketFetch('tk-w')));
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.reset();
    const store = createRemoteStore('http://127.0.0.1:8399', null, 'srv');
    store.watch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    const es = FakeEventSource.instances[0]!;
    es.emit('{"type":"watch-error"}');
    expect(es.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeEventSource.instances).toHaveLength(1); // 无重连
    store.close();
  });

  it('解绑后不再通知；close() 关流且阻断重连', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(ticketFetch('tk-c')));
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.reset();
    const store = createRemoteStore('http://127.0.0.1:8399', null, 'srv');
    const seen: string[][] = [];
    const un = store.watch((paths) => seen.push(paths));
    await vi.advanceTimersByTimeAsync(0);
    const es = FakeEventSource.instances[0]!;
    un();
    es.emit('{"type":"changed","paths":["x.txt"]}');
    expect(seen).toEqual([]);
    store.close();
    expect(es.closed).toBe(true);
    es.fail(); // close 后连接错误也不得重连
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});

describe('RemoteStore 资源生命周期与错误提示（终审批次 B）', () => {
  it('close() 清理 remoteMeta（按 id 前缀）与 remoteBaseById', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      fileResponse(new Uint8Array([1]), { 'x-vv-lang': 'rust' })
    ));
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'close-srv');
    await store.read('a.rs');
    expect(getRemoteMeta(store.id, 'a.rs')).toEqual({ lang: 'rust' });
    expect(getRemoteBase(store.id)).toBe('http://127.0.0.1:8321');
    store.close();
    expect(getRemoteMeta(store.id, 'a.rs')).toBeUndefined();
    expect(getRemoteBase(store.id)).toBeUndefined();
  });

  it('watch-error 帧触发 onError（一次性降级通知）且不再有数据帧', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(ticketFetch('tk-e')));
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.reset();
    const store = createRemoteStore('http://127.0.0.1:8399', null, 'srv');
    const errors: number[] = [];
    store.watch(() => {}, () => errors.push(1));
    await vi.advanceTimersByTimeAsync(0);
    FakeEventSource.instances[0]!.emit('{"type":"watch-error"}');
    expect(errors).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(errors).toHaveLength(1); // 保持静默：不重复通知
    store.close();
  });

  it('request 30s 超时：TimeoutError 转译为有界失败的域码（cause 保留底层失败）', async () => {
    const timeoutErr = new Error('The operation was aborted due to timeout');
    timeoutErr.name = 'TimeoutError';
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw timeoutErr;
    }));
    const store = createRemoteStore('http://127.0.0.1:8321', null, 'slow-srv');
    const err: unknown = await store.read('a.txt').then(() => null, (e: unknown) => e);
    expect(isTreeError(err) && err.code).toBe('tree.remote-timeout');
    expect(isTreeError(err) && (err as { cause?: unknown }).cause).toBe(timeoutErr);
  });

  it('base 带非根 path 时 HTTP 失败走误粘贴提示档码（path-hint 分码）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => treeResponse({ error: 'nope' }, 404)));
    const store = createRemoteStore('http://127.0.0.1:8321/proxy', null, 'path-srv');
    expect(await rejectTreeCode(store.listChildren(''))).toBe('tree.remote-http-failed-path-hint');
    // 无 path 的 base 不带提示（基础档码）
    vi.stubGlobal('fetch', vi.fn(async () => treeResponse({ error: 'nope' }, 404)));
    const plain = createRemoteStore('http://127.0.0.1:8321', null, 'plain-srv');
    expect(await rejectTreeCode(plain.listChildren(''))).toBe('tree.remote-http-failed');
  });
});

describe('SESSION_LAST_SERVER_KEY 跨包存储契约', () => {
  // 字面量锚：该值是 sessionStorage 持久化格式（写入侧 apps/web openFlow.svelte.ts，
  // 读取侧 render-media av.ts 的 HLS 直连鉴权），改名即令既有会话记录静默失配
  it('键名恒为 vviewer-last-server（改值属破坏性变更，需迁移评估）', () => {
    expect(SESSION_LAST_SERVER_KEY).toBe('vviewer-last-server');
  });

  it('LastServerRecord 形状：{ baseUrl, token }，token 空串按无 token 口径归一', () => {
    // 写入侧（openFlow connectServer）与读取侧（openFlow loadLastServer /
    // av readSessionToken）共同遵守的形状——空串 token 与缺失字段等价
    const written = JSON.stringify({ baseUrl: 'http://127.0.0.1:8321', token: null } satisfies LastServerRecord);
    const v = JSON.parse(written) as Partial<LastServerRecord>;
    expect(v.baseUrl).toBe('http://127.0.0.1:8321');
    expect(v.token ?? null).toBeNull();
  });
});
