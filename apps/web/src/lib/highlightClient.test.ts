// highlightClient.test.ts — 应用级 HighlightClient 单例（apps/web/src/lib/highlightClient.ts）
// 的**代际守卫**与**重建门控**直测（评审 minor：generation 单飞与 detach 相位语义此前
// 无任何直接单测——apps/web/src/lib 下无 highlightClient 直测文件）。
//
// 本文件覆盖：
//   ① 代际守卫：重建（generation+1）后，**在途旧代际** create 落定即废弃——旧产物
//      不落袋（不 attach、不写语法清单），旧 promise 以 superseded 报错；新代际产物
//      才落袋（spec C §3.2「代际计数防在途旧 promise 落袋覆盖新 client 的 attach 面」
//      的行为面锚）。
//   ② 重建门控（限流器）：健康 client + 显式动作（无 force）→ no-op（不 dispose、不
//      重建）；force → 重建并 dispose 旧实例。
//   ③ 相位语义（detach 不放行 waiters）在包侧另有直测：
//      packages/vviewer-render-text/test/attachPhase.test.ts。
//
// 依赖桩（SvelteKit 虚拟模块/runes 模块/资产链/worker 类）见下方 vi.mock —— 本文件
// 只锁「代际与门控」语义，不重复资产链与 worker 行为面。
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  /** 每次 assembleGrammarLayers 调用的放行器（按调用序） */
  assetResolvers: [] as Array<() => void>,
  /** 构造出的 HighlightClient 桩实例（按构造序） */
  constructed: [] as string[],
  /** 构造时传入的 WorkerInit 选项（按构造序；queriesBases 透传断言用） */
  inits: [] as Array<Record<string, unknown> | undefined>,
  /** dispose 过的实例 id */
  disposed: [] as string[],
  /** 高亮能力判据输入（loadCapabilities / loadComputeLanguages 桩） */
  capabilities: [] as string[],
  computeLanguages: [] as string[],
  /** computePolicy 桩（withDebug 高亮路由门读取） */
  policy: 'auto' as 'local' | 'auto' | 'remote',
  /** 上次连接服务器桩（remoteCall 需 base 非 null） */
  lastServer: null as { baseUrl: string; token: string | null } | null,
  /** 合并 grammar 表桩（assembleGrammarLayers 返回） */
  grammars: {
    rust: { file: 'rust.wasm', base: 'https://cdn.example.com/p1/grammars/', aliases: [] }
  } as Record<string, { file: string; base: string; aliases?: string[] }>
}));

vi.mock('./openFlow.svelte', () => ({
  loadCapabilities: () => mocks.capabilities,
  loadComputeLanguages: () => mocks.computeLanguages,
  loadLastServer: () => mocks.lastServer
}));

vi.mock('./stores/settings', () => ({
  loadSettings: () => ({
    computePolicy: mocks.policy,
    cdn: { grammars: 'default', grammarsCustom: '' }
  })
}));

vi.mock('./grammarLayers', () => ({
  assembleGrammarLayers: () =>
    new Promise((resolve) => {
      mocks.assetResolvers.push(() =>
        resolve({
          grammars: mocks.grammars,
          layers: ['cdn']
        })
      );
    }),
  resolveSameOriginGrammarBase: (baseUrl: string) => `${baseUrl}grammars/`,
  grammarTableHas: () => true,
  grammarWarmUrl: (entry: { base: string; file: string }) => `${entry.base}${entry.file}`,
  deriveQueriesBases: () => ({ rust: 'https://cdn.example.com/p1/queries/' }),
  grammarManifestWarmUrls: () => ['https://cdn.example.com/p1/grammars/manifest.json']
}));

vi.mock('@bhxch/vviewer-highlight', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@bhxch/vviewer-highlight')>();
  class FakeHighlightClient {
    readonly id: string;
    constructor(_worker: unknown, init?: Record<string, unknown>) {
      this.id = `fake-${mocks.constructed.length + 1}`;
      mocks.constructed.push(this.id);
      mocks.inits.push(init);
    }
    async highlight() {
      return [];
    }
    isInitFailed(): boolean {
      return false;
    }
    dispose(): void {
      mocks.disposed.push(this.id);
    }
  }
  return { ...actual, HighlightClient: FakeHighlightClient };
});

/** worker 桩（jsdom 无 Worker；本文件不测 worker 行为） */
class FakeWorker {
  postMessage(): void {}
  terminate(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
}

describe('应用级 highlightClient 单例 · 代际守卫与重建门控', () => {
  beforeEach(() => {
    mocks.assetResolvers.length = 0;
    mocks.constructed.length = 0;
    mocks.inits.length = 0;
    mocks.disposed.length = 0;
    mocks.capabilities = [];
    mocks.computeLanguages = [];
    mocks.policy = 'auto';
    mocks.lastServer = null;
    mocks.grammars = {
      rust: { file: 'rust.wasm', base: 'https://cdn.example.com/p1/grammars/', aliases: [] }
    };
    vi.stubGlobal('Worker', FakeWorker);
    vi.resetModules(); // 模块级状态（clientPromise/generation/grammarManifest）复位
  });

  it('① 代际守卫：重建后在途旧代际 create 落定即废弃（不落袋、superseded 报错），新代际产物才 attach', async () => {
    const mod = await import('./highlightClient');
    const stale = mod.ensureHighlightClient(); // 创建在途（资产层 pending）
    expect(stale).not.toBeNull();
    expect(mocks.assetResolvers.length).toBe(1);

    // 重建（force）：代际 +1 → 旧代际产物作废
    mod.recreateHighlightClient({ force: true });
    expect(mocks.assetResolvers.length).toBe(2); // 新代际 create 已起

    // 放行旧代际的资产层 → create 的代际检查命中（gen !== generation）→ 抛 superseded
    mocks.assetResolvers[0]!();
    await expect(stale).rejects.toThrow(/superseded/);
    expect(mocks.constructed).toEqual([]); // 旧代际**未构造**产物（不落袋）

    // 放行新代际 → 产物落袋（attach 面由它接管）
    mocks.assetResolvers[1]!();
    const fresh = await mod.ensureHighlightClient();
    expect(fresh).not.toBeNull();
    expect(mocks.constructed).toEqual(['fake-1']); // 只有新代际产物被构造
    expect(mocks.disposed).toEqual([]); // 无需 dispose（旧代际无产物）
  });

  it('② 重建门控：健康 client + 显式动作（无 force）→ no-op（不 dispose、不重建）', async () => {
    const mod = await import('./highlightClient');
    const pending = mod.ensureHighlightClient();
    expect(pending).not.toBeNull();
    mocks.assetResolvers[0]!();
    const client = await pending;
    expect(client).not.toBeNull();
    expect(mocks.constructed).toEqual(['fake-1']);

    // 显式动作（无 force）：健康态 → 门即限流器 → no-op
    mod.recreateHighlightClient();
    expect(mocks.disposed).toEqual([]); // 旧实例未被 dispose（未重建）
    expect(mocks.constructed).toEqual(['fake-1']); // 未新建实例
    expect(mocks.assetResolvers.length).toBe(1); // 未重跑资产链
  });

  it('③ 重建（force）：旧实例被 dispose，新代际重新起资产链', async () => {
    const mod = await import('./highlightClient');
    const pending = mod.ensureHighlightClient();
    mocks.assetResolvers[0]!();
    await pending;
    expect(mocks.constructed).toEqual(['fake-1']);

    mod.recreateHighlightClient({ force: true });
    expect(mocks.disposed).toEqual(['fake-1']); // 旧实例 dispose
    expect(mocks.assetResolvers.length).toBe(2); // 新代际起资产链
  });

  it('④ queriesBases 透传：合并条目的 sibling queries base 传给 HighlightClient（online 高亮修复）', async () => {
    const mod = await import('./highlightClient');
    const pending = mod.ensureHighlightClient();
    mocks.assetResolvers[0]!();
    await pending;
    expect(mocks.inits[0]?.queriesBases).toEqual({
      rust: 'https://cdn.example.com/p1/queries/'
    });
  });
});

/**
 * 高亮远程能力门（spec §5.6）：withDebug 的 remoteAttempted 门与高亮路由能力判据
 * 拆分——compute-highlight 或旧服务端 compute + 非空 computeLanguages 才走远程；
 * 无高亮能力 auto 零远程请求；显式 remote 有高亮能力（无 compute）仍走远程。
 */
describe('应用级 highlightClient 单例 · 高亮远程能力判据（spec §5.6）', () => {
  const SRC = { path: 'a.js', storeId: 'remote:abc' } as const;
  const ENCODED = { intervals: [[0, 3, 0]], captures: ['keyword'] };
  const DECODED = [{ start: 0, end: 3, capture: 'keyword' }];

  beforeEach(() => {
    mocks.assetResolvers.length = 0;
    mocks.constructed.length = 0;
    mocks.inits.length = 0;
    mocks.disposed.length = 0;
    mocks.capabilities = [];
    mocks.computeLanguages = [];
    mocks.policy = 'auto';
    mocks.lastServer = null;
    mocks.grammars = {
      rust: { file: 'rust.wasm', base: 'https://cdn.example.com/p1/grammars/', aliases: [] }
    };
    vi.stubGlobal('Worker', FakeWorker);
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function mountAttachedClient() {
    const mod = await import('./highlightClient');
    const pending = mod.ensureHighlightClient();
    expect(pending).not.toBeNull();
    mocks.assetResolvers[0]!();
    await pending;
    const rt = await import('@bhxch/vviewer-render-text');
    const client = rt.getHighlightClient();
    expect(client).not.toBeNull();
    return client!;
  }

  it('auto + compute-highlight 新能力（无 compute）+ 语言已宣告：走远程 POST，where=remote', async () => {
    mocks.policy = 'auto';
    mocks.capabilities = ['file-server', 'compute-highlight'];
    mocks.computeLanguages = ['javascript'];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
      Promise.resolve(new Response(JSON.stringify(ENCODED), { status: 200 }))
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = await mountAttachedClient();
    const onWhere = vi.fn();
    await expect(
      client.highlight('const a = 1;', 'javascript', { src: SRC, onWhere })
    ).resolves.toEqual(DECODED);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://s:8321/api/compute/highlight');
    expect(onWhere).toHaveBeenCalledWith('remote');
  });

  it('auto + 旧服务端 compute + 非空语言表：走远程 POST', async () => {
    mocks.policy = 'auto';
    mocks.capabilities = ['file-server', 'compute'];
    mocks.computeLanguages = ['javascript'];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(ENCODED), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = await mountAttachedClient();
    const onWhere = vi.fn();
    await expect(
      client.highlight('const a = 1;', 'javascript', { src: SRC, onWhere })
    ).resolves.toEqual(DECODED);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onWhere).toHaveBeenCalledWith('remote');
  });

  it('auto + compute 但语言表为空：零远程请求，where=local', async () => {
    mocks.policy = 'auto';
    mocks.capabilities = ['file-server', 'compute'];
    mocks.computeLanguages = [];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(ENCODED), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = await mountAttachedClient();
    const onWhere = vi.fn();
    await expect(
      client.highlight('const a = 1;', 'javascript', { src: SRC, onWhere })
    ).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onWhere).toHaveBeenCalledWith('local');
  });

  it('auto + 无 compute 且无 compute-highlight（语言表非空亦然）：零远程请求，where=local', async () => {
    mocks.policy = 'auto';
    mocks.capabilities = ['file-server'];
    mocks.computeLanguages = ['javascript'];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(ENCODED), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = await mountAttachedClient();
    const onWhere = vi.fn();
    await expect(
      client.highlight('const a = 1;', 'javascript', { src: SRC, onWhere })
    ).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onWhere).toHaveBeenCalledWith('local');
  });

  it('auto + compute-highlight 但语言未在宣告集合：零远程请求，where=local', async () => {
    mocks.policy = 'auto';
    mocks.capabilities = ['file-server', 'compute-highlight'];
    mocks.computeLanguages = ['python'];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(ENCODED), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = await mountAttachedClient();
    const onWhere = vi.fn();
    await expect(
      client.highlight('const a = 1;', 'javascript', { src: SRC, onWhere })
    ).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onWhere).toHaveBeenCalledWith('local');
  });

  it('显式 remote + compute-highlight（无 compute）：能力判据独立于 markdown 的 compute，仍走远程', async () => {
    mocks.policy = 'remote';
    mocks.capabilities = ['file-server', 'compute-highlight'];
    mocks.computeLanguages = ['javascript'];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(ENCODED), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = await mountAttachedClient();
    await expect(client.highlight('const a = 1;', 'javascript', { src: SRC })).resolves.toEqual(DECODED);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('显式 remote + 无高亮能力：能力门先于策略门，零远程请求回落本地（ENG-CP-01 语义）', async () => {
    mocks.policy = 'remote';
    mocks.capabilities = ['file-server'];
    mocks.computeLanguages = [];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(ENCODED), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = await mountAttachedClient();
    const onWhere = vi.fn();
    await expect(
      client.highlight('const a = 1;', 'javascript', { src: SRC, onWhere })
    ).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onWhere).toHaveBeenCalledWith('local');
  });

  it('显式 remote + compute-highlight 但远程 500：不静默本地，抛 RemoteComputeError', async () => {
    mocks.policy = 'remote';
    mocks.capabilities = ['file-server', 'compute-highlight'];
    mocks.computeLanguages = ['javascript'];
    mocks.lastServer = { baseUrl: 'http://s:8321', token: 't' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('err', { status: 500 }))
    );
    const client = await mountAttachedClient();
    await expect(client.highlight('const a = 1;', 'javascript', { src: SRC })).rejects.toThrow(/HTTP 500/);
  });
});

/**
 * PWA 查询缓存预热（spec 2026-12-24 §5.3）：主线程按与 worker remoteQueryLoader 同语义
 *（canonical 查询目录 → languages.json 别名目录，首个命中目录整组胜出）预热 queries 文件；
 * inherits 父目录同样走别名候选。别名目录（proto→protobuf 等 16 个 grammar）不回退时
 * 预热 404，vv-queries-* 缓存为空，离线重开回落 hljs。
 */
describe('应用级 highlightClient 单例 · PWA 查询预热目录别名回退', () => {
  const QUERIES_BASE = 'https://cdn.example.com/p1/queries/';

  beforeEach(() => {
    mocks.assetResolvers.length = 0;
    mocks.constructed.length = 0;
    mocks.inits.length = 0;
    mocks.disposed.length = 0;
    mocks.capabilities = [];
    mocks.computeLanguages = [];
    mocks.policy = 'auto';
    mocks.lastServer = null;
    mocks.grammars = {};
    vi.stubGlobal('Worker', FakeWorker);
    // jsdom navigator 无 serviceWorker：整体替换为已受控 SW 桩（afterServiceWorkerControl 直接 resolve）
    vi.stubGlobal('navigator', {
      serviceWorker: {
        ready: Promise.resolve(),
        controller: {},
        addEventListener: () => {}
      }
    });
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(routes: Record<string, string>): { calls: string[] } {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      const body = routes[url];
      if (body !== undefined) {
        return new Response(body, { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      return new Response('', { status: 404, headers: { 'content-type': 'text/plain' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    return { calls };
  }

  async function attachWithGrammars(
    grammars: Record<string, { file: string; base: string; aliases?: string[] }>
  ) {
    mocks.grammars = grammars;
    const mod = await import('./highlightClient');
    const pending = mod.ensureHighlightClient();
    expect(pending).not.toBeNull();
    mocks.assetResolvers[0]!();
    await pending;
    const rt = await import('@bhxch/vviewer-render-text');
    const client = rt.getHighlightClient();
    expect(client).not.toBeNull();
    return client!;
  }

  it('别名目录回退：proto 的查询仅存于 protobuf 时，按 protobuf 整组三文件预热', async () => {
    const { calls } = stubFetch({
      [`${QUERIES_BASE}protobuf/highlights.scm`]: '(identifier) @variable\n',
      [`${QUERIES_BASE}protobuf/injections.scm`]: '(comment) @comment\n',
      [`${QUERIES_BASE}protobuf/tags.scm`]: '(function_definition name: (identifier) @definition.function)\n'
    });
    const client = await attachWithGrammars({
      proto: { file: 'proto.wasm', base: 'https://cdn.example.com/p1/grammars/' }
    });
    await client.highlight('message M {}', 'proto');
    await vi.waitFor(() => {
      expect(calls).toContain(`${QUERIES_BASE}protobuf/tags.scm`);
    });
    expect(calls).toEqual(
      expect.arrayContaining([
        `${QUERIES_BASE}proto/highlights.scm`,
        `${QUERIES_BASE}proto/injections.scm`,
        `${QUERIES_BASE}proto/tags.scm`,
        `${QUERIES_BASE}protobuf/highlights.scm`,
        `${QUERIES_BASE}protobuf/injections.scm`,
        `${QUERIES_BASE}protobuf/tags.scm`
      ])
    );
  });

  it('首个命中目录整组胜出，不跨目录拼接：canonical 有 highlights 时不再请求别名目录', async () => {
    const { calls } = stubFetch({
      [`${QUERIES_BASE}proto/highlights.scm`]: '(identifier) @variable\n',
      [`${QUERIES_BASE}protobuf/highlights.scm`]: '(identifier) @alias\n',
      [`${QUERIES_BASE}protobuf/injections.scm`]: '(comment) @comment\n'
    });
    const client = await attachWithGrammars({
      proto: { file: 'proto.wasm', base: 'https://cdn.example.com/p1/grammars/' }
    });
    await client.highlight('message M {}', 'proto');
    await vi.waitFor(() => {
      expect(calls).toEqual(
        expect.arrayContaining([
          `${QUERIES_BASE}proto/highlights.scm`,
          `${QUERIES_BASE}proto/injections.scm`,
          `${QUERIES_BASE}proto/tags.scm`
        ])
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.some((url) => url.includes('/protobuf/'))).toBe(false);
  });

  it('inherits 父目录同样走别名回退：query 的查询仅存于 tsq 时预热 tsq 整组文件', async () => {
    const { calls } = stubFetch({
      [`${QUERIES_BASE}protobuf/highlights.scm`]: '; inherits: query\n(identifier) @variable\n',
      [`${QUERIES_BASE}tsq/highlights.scm`]: '(identifier) @variable\n'
    });
    const client = await attachWithGrammars({
      proto: { file: 'proto.wasm', base: 'https://cdn.example.com/p1/grammars/' }
    });
    await client.highlight('message M {}', 'proto');
    await vi.waitFor(() => {
      expect(calls).toContain(`${QUERIES_BASE}tsq/highlights.scm`);
    });
    expect(calls).toEqual(
      expect.arrayContaining([
        `${QUERIES_BASE}query/highlights.scm`,
        `${QUERIES_BASE}tsq/highlights.scm`,
        `${QUERIES_BASE}tsq/injections.scm`,
        `${QUERIES_BASE}tsq/tags.scm`
      ])
    );
  });
});
