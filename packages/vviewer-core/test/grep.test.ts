import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TreeStore, TreeNode } from '../src/types';
import {
  compileGlob,
  GREP_MAX_FILES,
  grepRemote,
  grepStoreLocal,
  type GrepMatch
} from '../src/compute/search';
import { isSearchError, type SearchErrorCode } from '../src/errors';

/** rejects 取域码 helper（T3：错误身份 = search 域码而非注入文案，directGit.test.ts 同款形态）。 */
async function rejectsCode(p: Promise<unknown>): Promise<SearchErrorCode> {
  const err: unknown = await p.then(
    () => {
      throw new Error('expected rejection');
    },
    (e: unknown) => e
  );
  if (!isSearchError(err)) throw new Error(`not a search coded error: ${String(err)}`);
  return err.code;
}

/**
 * 内存 TreeStore 桩：files 映射 path → 文本内容；目录从文件路径的中间段推导。
 * read 未登记路径即抛错（模拟竞态删除）。
 */
function memStore(files: Record<string, string>): TreeStore & { reads: string[] } {
  const all = Object.keys(files);
  const reads: string[] = [];
  function children(path: string): TreeNode[] {
    const prefix = path ? `${path}/` : '';
    const seen = new Map<string, TreeNode>();
    for (const p of all) {
      if (!p.startsWith(prefix)) continue;
      const segs = p.slice(prefix.length).split('/');
      const head = segs[0]!;
      if (segs.length === 1) {
        seen.set(head, { name: head, path: p, kind: 'file' });
      } else if (!seen.has(head)) {
        seen.set(head, { name: head, path: `${prefix}${head}`, kind: 'dir' });
      }
    }
    return [...seen.values()];
  }
  return {
    id: 'mem:test',
    displayName: () => 'mem',
    listChildren: async (p) => children(p),
    read: async (p: string) => {
      reads.push(p);
      const content = files[p];
      if (content === undefined) throw new Error(`not found: ${p}`);
      return new TextEncoder().encode(content);
    },
    reads
  };
}

function paths(matches: GrepMatch[]): string[] {
  return [...new Set(matches.map((m) => m.path))];
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('grepStoreLocal', () => {
  it('递归扫描子目录并给出 1 起行列与行预览', async () => {
    const store = memStore({
      'a.ts': 'const x = 1;\nfindMe here;\n',
      'sub/b.ts': 'deep findMe line\n',
      'sub/deep/c.ts': 'x\nfindMe again\n'
    });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe');
    expect(truncated).toBe(false);
    expect(paths(matches)).toEqual(['a.ts', 'sub/b.ts', 'sub/deep/c.ts']);
    const a = matches.find((m) => m.path === 'a.ts')!;
    expect(a.line).toBe(2);
    expect(a.col).toBe(1);
    expect(a.preview).toBe('findMe here;');
    expect(a.storeId).toBe('mem:test');
  });

  it('按扩展名白名单过滤：文本扩展扫，非文本跳过', async () => {
    const store = memStore({
      'code.ts': 'findMe in ts\n',
      'photo.png': 'findMe in png',
      'noext': 'findMe no ext',
      'data.csv': 'findMe in csv\n'
    });
    const { matches } = await grepStoreLocal(store, 'findMe');
    expect(paths(matches)).toEqual(['code.ts', 'data.csv']);
  });

  it('默认大小写不敏感；caseSensitive 关闭归一', async () => {
    const store = memStore({ 'a.ts': 'Needle HERE\nsmall needle\nNEEDLE up\n' });
    const insensitive = await grepStoreLocal(store, 'needle');
    expect(insensitive.matches.map((m) => m.line)).toEqual([1, 2, 3]);
    const sensitive = await grepStoreLocal(store, 'needle', { caseSensitive: true });
    expect(sensitive.matches.map((m) => m.line)).toEqual([2]);
    const upper = await grepStoreLocal(store, 'NEEDLE', { caseSensitive: true });
    expect(upper.matches.map((m) => m.line)).toEqual([3]);
  });

  it('regex 模式按正则匹配；非法正则抛错（search.invalid-regex，query 动态段入 params）', async () => {
    const store = memStore({ 'a.ts': 'foo123bar\nfoobar\n' });
    const { matches } = await grepStoreLocal(store, 'foo\\d+bar', { regex: true });
    expect(matches.map((m) => m.line)).toEqual([1]);
    expect(await rejectsCode(grepStoreLocal(store, 'foo[', { regex: true }))).toBe('search.invalid-regex');
  });

  it('maxFiles 上限：达到后停止并置 truncated', async () => {
    const store = memStore({
      'a.ts': 'findMe\n',
      'b.ts': 'findMe\n',
      'c.ts': 'findMe\n'
    });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', { maxFiles: 2 });
    expect(paths(matches)).toEqual(['a.ts', 'b.ts']);
    expect(truncated).toBe(true);
  });

  it('maxBytes 上限：累计字节超限停止并置 truncated', async () => {
    const store = memStore({
      'a.ts': 'x'.repeat(100) + '\nfindMe\n',
      'b.ts': 'y'.repeat(100) + '\nfindMe\n',
      'c.ts': 'z'.repeat(100) + '\nfindMe\n'
    });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', { maxBytes: 150 });
    expect(matches.length).toBeGreaterThan(0);
    expect(truncated).toBe(true);
  });

  it('单文件超 maxFileBytes 跳过（声明 size 与实际读取双保险）', async () => {
    const store = memStore({
      'big.ts': `x\nfindMe in big\n${'y'.repeat(50)}`,
      'small.ts': 'findMe in small\n'
    });
    const { matches } = await grepStoreLocal(store, 'findMe', { maxFileBytes: 20 });
    expect(paths(matches)).toEqual(['small.ts']);
  });

  it('限深 maxDepth：超深目录不再下探', async () => {
    const deep: Record<string, string> = {};
    for (let d = 1; d <= 7; d++) {
      deep[`${'lv/'.repeat(d)}f${d}.ts`] = 'findMe deep\n';
    }
    const store = memStore(deep);
    const { matches } = await grepStoreLocal(store, 'findMe', { maxDepth: 5 });
    // 根=0 层；lv(1..5) 可下探 → f1..f5 命中，f6/f7 不达
    expect(paths(matches).length).toBe(5);
  });

  it('命中数达上限即停并置 truncated；onProgress 汇报已扫文件数', async () => {
    const store = memStore({
      'a.ts': 'findMe 1\nfindMe 2\nfindMe 3\n',
      'b.ts': 'findMe 4\n'
    });
    const progress: number[] = [];
    const { matches, truncated } = await grepStoreLocal(
      store,
      'findMe',
      { maxMatches: 2 },
      (done) => progress.push(done)
    );
    expect(matches.length).toBe(2);
    expect(truncated).toBe(true);
    expect(progress[progress.length - 1]).toBeGreaterThanOrEqual(1);
  });

  it('命中数恰达上限不误报截断；出现第 maxMatches+1 个才置 truncated', async () => {
    const exact = memStore({
      'a.ts': 'findMe 1\nfindMe 2\n',
      'b.ts': 'findMe 3\n'
    });
    const ok = await grepStoreLocal(exact, 'findMe', { maxMatches: 3 });
    expect(ok.matches.length).toBe(3);
    expect(ok.truncated).toBe(false); // 恰好 3 个：与服务端「读到第 N+1 个才置位」对齐

    const over = memStore({
      'a.ts': 'findMe 1\nfindMe 2\nfindMe 3\n',
      'b.ts': 'findMe 4\n'
    });
    const cut = await grepStoreLocal(over, 'findMe', { maxMatches: 3 });
    expect(cut.matches.length).toBe(3); // 第 4 个命中被丢弃，只保留前 3 条
    expect(cut.truncated).toBe(true);
  });

  it('col 按 UTF-16 码元计（中文/增补平面字符各按其实际码元数占位）', async () => {
    const store = memStore({
      // "中文needle"：n 在 JS 字符串索引 2 → col 3（BMP 内与字符数一致）
      'zh.ts': '中文needle\n',
      // "😀needle"：😀 占 2 个 UTF-16 码元 → n 在索引 2 → col 3
      'emoji.ts': '😀needle\n'
    });
    const { matches } = await grepStoreLocal(store, 'needle');
    const zh = matches.find((m) => m.path === 'zh.ts')!;
    const emoji = matches.find((m) => m.path === 'emoji.ts')!;
    expect(zh.col).toBe(3);
    expect(emoji.col).toBe(3); // 字符计数会得 2：锁定 UTF-16 码元约定
  });

  it('canceled 回调为真时立即中止（返回已累计结果）', async () => {
    const store = memStore({ 'a.ts': 'findMe\n', 'b.ts': 'findMe\n' });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', {
      canceled: () => true
    });
    expect(matches).toEqual([]);
    expect(truncated).toBe(false);
    expect(store.reads).toEqual([]);
  });

  it('read 抛错的文件跳过不中断整体扫描', async () => {
    const store = memStore({ 'gone.ts': 'x', 'ok.ts': 'findMe here\n' });
    // 让 gone.ts 可列出但读取抛错
    (store as { read: (p: string) => Promise<Uint8Array> }).read = async (p) => {
      if (p === 'gone.ts') throw new Error(' vanished');
      return new TextEncoder().encode('findMe here\n');
    };
    const { matches } = await grepStoreLocal(store, 'findMe');
    expect(paths(matches)).toEqual(['ok.ts']);
  });

  it('默认上限为契约值（2000 文件 / 200MB / 1000 命中）', () => {
    // 常量导出供面板文案与测试引用，锁定契约
    expect(GREP_MAX_FILES).toBe(2000);
  });

  // ---------- exclude 剪枝谓词（D5/C-F10 三入口统一，2026-12-22 残余收口） ----------

  it('exclude 谓词：目录命中整棵子树不入栈，文件命中不读不计上限', async () => {
    const store = memStore({
      'a.ts': 'findMe keep\n',
      'node_modules/x.ts': 'findMe in nm\n',
      'node_modules/deep/y.ts': 'findMe deep\n',
      'skip.log': 'findMe in log\n'
    });
    const excluded = (p: string): boolean => p === 'node_modules' || p === 'skip.log';
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', { exclude: excluded });
    expect(truncated).toBe(false);
    expect(paths(matches)).toEqual(['a.ts']);
    // 被剪枝条目不产生读取（node_modules 子树整体未入栈；skip.log 未读）
    expect(store.reads).toEqual(['a.ts']);
  });

  it('exclude 谓词缺省（opts 不带）：零变化全扫（旧调用面回归护栏）', async () => {
    const store = memStore({ 'a.ts': 'findMe\n', 'sub/b.ts': 'findMe\n' });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', {});
    expect(truncated).toBe(false);
    expect(paths(matches)).toEqual(['a.ts', 'sub/b.ts']);
  });

  it('exclude 谓词下 maxFiles 只数未排除文件（排除条目不消耗上限预算）', async () => {
    const store = memStore({
      'a.ts': 'findMe\n',
      'b.ts': 'findMe\n',
      'node_modules/x.ts': 'findMe\n'
    });
    const excluded = (p: string): boolean => p === 'node_modules';
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', {
      exclude: excluded,
      maxFiles: 2
    });
    expect(truncated).toBe(false);
    expect(paths(matches)).toEqual(['a.ts', 'b.ts']);
  });

  // ---------- glob 包含过滤（C-F5，rg -g 同语义，2026-12-23 残余收口） ----------
  // 判据与 e2e-server /api/search 的 rg 实测黑盒对拍（同一 glob 形态两端同结果）：
  // basename 匹配 / 路径整段锚定 / `**` 跨段 / `!` 排除 / 无效 glob 兜底。

  it("glob '*.ts'（无 / → basename 匹配）：不匹配文件不读不计上限", async () => {
    const store = memStore({
      'a.ts': 'findMe a\n',
      'case.md': 'findMe md\n',
      'cg-ex/keep.txt': 'findMe keep\n'
    });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', { glob: '*.ts' });
    expect(truncated).toBe(false);
    expect(paths(matches)).toEqual(['a.ts']);
    // rg 早过滤对拍面：glob 不匹配的文件不产生读取
    expect(store.reads).toEqual(['a.ts']);
  });

  it("glob 'cg-ex/**'（路径 globstar 全子树）与 'cg-ex/*'（`*` 不跨段）分叉", async () => {
    const store = memStore({
      'cg-ex/keep.txt': 'findMe keep\n',
      'cg-ex/y.log': 'findMe log\n',
      'cg-ex/node_modules/x.txt': 'findMe nm\n'
    });
    const deep = await grepStoreLocal(store, 'findMe', { glob: 'cg-ex/**' });
    expect(paths(deep.matches).sort()).toEqual([
      'cg-ex/keep.txt',
      'cg-ex/node_modules/x.txt',
      'cg-ex/y.log'
    ]);
    const shallow = await grepStoreLocal(store, 'findMe', { glob: 'cg-ex/*' });
    // `*` 不跨 `/`：node_modules 子树不命中（与 e2e-server rg -g 'cg-ex/*' 实测同形）
    expect(paths(shallow.matches).sort()).toEqual(['cg-ex/keep.txt', 'cg-ex/y.log']);
  });

  it("glob 锚定形态：'node_modules/**' 不命中深层同名目录，'**/node_modules/**' 命中", async () => {
    const store = memStore({ 'cg-ex/node_modules/x.txt': 'findMe nm\n' });
    const anchored = await grepStoreLocal(store, 'findMe', { glob: 'node_modules/**' });
    expect(paths(anchored.matches)).toEqual([]); // 含 / 的 glob 对路径整段锚定（rg 实测）
    const globstar = await grepStoreLocal(store, 'findMe', { glob: '**/node_modules/**' });
    expect(paths(globstar.matches)).toEqual(['cg-ex/node_modules/x.txt']);
  });

  it("glob '**/*.md'（首部 globstar 零段目录）命中顶层 md", async () => {
    const store = memStore({ 'case.md': 'findMe md\n', 'sub/deep.md': 'findMe deep\n' });
    const { matches } = await grepStoreLocal(store, 'findMe', { glob: '**/*.md' });
    expect(paths(matches).sort()).toEqual(['case.md', 'sub/deep.md']);
  });

  it("glob '!*.log'（`!` 前缀排除）：命中者不扫，其余全扫", async () => {
    const store = memStore({
      'a.ts': 'findMe a\n',
      'y.log': 'findMe log\n',
      'sub/b.ts': 'findMe b\n'
    });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', { glob: '!*.log' });
    expect(truncated).toBe(false);
    expect(paths(matches).sort()).toEqual(['a.ts', 'sub/b.ts']);
    expect(store.reads).not.toContain('y.log');
  });

  it('glob 与 exclude 谓词共存：两闸按序生效', async () => {
    const store = memStore({
      'a.ts': 'findMe a\n',
      'keep.log': 'findMe log\n',
      'gone.ts': 'findMe gone\n'
    });
    const excluded = (p: string): boolean => p === 'gone.ts';
    const { matches } = await grepStoreLocal(store, 'findMe', {
      glob: '!*.log',
      exclude: excluded
    });
    expect(paths(matches)).toEqual(['a.ts']);
  });

  it('无效 glob（字符类区间倒序 [z-a]）编译失败 → 不过滤兜底（宁可多扫不误剪）', async () => {
    const store = memStore({ 'a.ts': 'findMe a\n', 'b.ts': 'findMe b\n' });
    const { matches, truncated } = await grepStoreLocal(store, 'findMe', { glob: 'x[z-a]' });
    expect(truncated).toBe(false);
    expect(paths(matches).sort()).toEqual(['a.ts', 'b.ts']);
  });

  it('glob 缺省 / 空串：零变化全扫（旧调用面回归护栏）', async () => {
    const store = memStore({ 'a.ts': 'findMe\n', 'b.md': 'findMe\n' });
    const noOpt = await grepStoreLocal(store, 'findMe', {});
    expect(paths(noOpt.matches).sort()).toEqual(['a.ts', 'b.md']);
    const empty = await grepStoreLocal(store, 'findMe', { glob: '' });
    expect(paths(empty.matches).sort()).toEqual(['a.ts', 'b.md']);
  });

  it('compileGlob 纯函数：锚定/basename/字符类/负类不跨段', () => {
    const ts = compileGlob('*.ts');
    expect(ts?.('a.ts')).toBe(true);
    expect(ts?.('sub/b.ts')).toBe(true); // basename 匹配不看目录段
    const anchored = compileGlob('sub/*.ts');
    expect(anchored?.('sub/b.ts')).toBe(true);
    expect(anchored?.('deep/sub/b.ts')).toBe(false); // 含 / 整段锚定（rg 实测口径）
    const q = compileGlob('cg-case.???');
    expect(q?.('cg-case.txt')).toBe(true);
    expect(q?.('cg-case.md')).toBe(false);
    const cls = compileGlob('[a-c]*.md');
    expect(cls?.('case.md')).toBe(true);
    expect(cls?.('deep.md')).toBe(false);
    const neg = compileGlob('[!a]*.md');
    expect(neg?.('case.md')).toBe(true);
    expect(neg?.('a.md')).toBe(false);
    expect(compileGlob('')?.('a.ts')).toBeUndefined(); // 空串 → null → 调用方兜底不过滤
    expect(compileGlob('x[z-a]')).toBeNull(); // 畸形类区间 → RegExp 构造抛错 → null
    const literal = compileGlob('x[');
    expect(literal?.('x[')).toBe(true); // 未闭合类按字面 `[`（常见 glob 宽容形态）
    expect(literal?.('a.ts')).toBe(false);
  });
});

// ---------- grepRemote（NDJSON 流解析） ----------

/** fetch 响应桩：把帧列表按块喂给 body.getReader()（含跨块断行场景）。 */
function ndjsonResponse(chunks: string[], status = 200): unknown {
  let i = 0;
  const encoder = new TextEncoder();
  return {
    ok: status >= 200 && status < 300,
    status,
    body: {
      getReader() {
        return {
          read: async () =>
            i < chunks.length
              ? { done: false, value: encoder.encode(chunks[i++]) }
              : { done: true, value: undefined },
          cancel: async () => {}
        };
      }
    }
  };
}

describe('grepRemote', () => {
  const endpoint = { url: 'http://srv:8321/api/search', headers: { authorization: 'Bearer t' } };

  it('解析 match 帧并透传 truncated（含跨块断行缓冲）', async () => {
    const fetchMock = vi.fn(async () =>
      ndjsonResponse([
        '{"file":"a.ts","line":2,"col":5,"text":"findMe here"}\n{"file":"b.ts","line":9,"col":1,',
        '"text":"findMe too"}\n{"done":true,"truncated":true}\n'
      ])
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await grepRemote(endpoint, { pattern: 'findMe' }, { storeId: 'remote:x' });
    expect(fetchMock).toHaveBeenCalledWith('http://srv:8321/api/search', {
      method: 'POST',
      headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ pattern: 'findMe' }),
      signal: undefined
    });
    expect(res.truncated).toBe(true);
    expect(res.matches).toEqual([
      { storeId: 'remote:x', path: 'a.ts', line: 2, col: 5, preview: 'findMe here' },
      { storeId: 'remote:x', path: 'b.ts', line: 9, col: 1, preview: 'findMe too' }
    ]);
  });

  it('请求体携带 exclude 排除 glob（D5）；缺省不发该字段（旧服务端零变化）', async () => {
    const fetchMock = vi.fn(async () => ndjsonResponse(['{"done":true,"truncated":false}\n']));
    vi.stubGlobal('fetch', fetchMock);
    const globs = ['!**/node_modules/**', '!node_modules', '!*.log'];
    await grepRemote(endpoint, { pattern: 'findMe', exclude: globs }, { storeId: 'r' });
    expect(fetchMock).toHaveBeenCalledWith('http://srv:8321/api/search', {
      method: 'POST',
      headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ pattern: 'findMe', exclude: globs }),
      signal: undefined
    });
    // 缺省：undefined 字段经 JSON.stringify 剥除，body 与历史形状逐字节一致
    await grepRemote(endpoint, { pattern: 'findMe' }, { storeId: 'r' });
    const [, secondInit] = fetchMock.mock.calls[1] as unknown as [string, { body: string }];
    expect(secondInit.body).toBe('{"pattern":"findMe"}');
  });

  it('跨根命中帧的 root 字段透传到命中（单根帧省略 root 字段）', async () => {
    // 多根服务器跨根搜索（search.rs FrameParser）：命中帧携带 "root": <idx>；
    // 单根部署帧无该字段 → 命中不带 root（归属裁决在 globalSearch 调用方）
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        ndjsonResponse([
          '{"file":"a.txt","line":1,"col":1,"text":"hit r0","root":0}\n{"file":"b.txt","line":2,"col":3,"text":"hit r1","root":1}\n{"done":true,"truncated":false}\n'
        ])
      )
    );
    const res = await grepRemote(endpoint, { pattern: 'hit' }, { storeId: 'remote:x' });
    expect(res.matches.map((m) => ({ path: m.path, root: m.root }))).toEqual([
      { path: 'a.txt', root: 0 },
      { path: 'b.txt', root: 1 }
    ]);
  });

  it('非 2xx 抛错（router auto 据此回退本地）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ndjsonResponse([], 501)));
    const p = grepRemote(endpoint, { pattern: 'x' }, { storeId: 'r' });
    await expect(p).rejects.toThrow('search.http-failed'); // message 兜底 = code
    // 状态码动态段由 params 承载（码身份断言 directGit rejectsCode 形态）
    const err: unknown = await p.then(
      () => {
        throw new Error('expected rejection');
      },
      (e: unknown) => e
    );
    expect(isSearchError(err)).toBe(true);
    expect((err as { params?: { status?: number } }).params?.status).toBe(501);
  });

  it('done 帧带 error 时抛错（如 rg 非法正则），并释放底层流', async () => {
    let canceled = 0;
    const encoder = new TextEncoder();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        body: {
          getReader() {
            return {
              read: async () => ({
                done: false,
                value: encoder.encode('{"done":true,"truncated":false,"error":"regex parse error"}\n')
              }),
              cancel: async () => {
                canceled += 1;
              }
            };
          }
        }
      }))
    );
    await expect(grepRemote(endpoint, { pattern: '[' }, { storeId: 'r' })).rejects.toThrow(
      'regex parse error'
    );
    expect(canceled).toBe(1);
  });

  it('透传 AbortSignal 与可选请求字段', async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) => ndjsonResponse(['{"done":true,"truncated":false}\n'])
    );
    vi.stubGlobal('fetch', fetchMock);
    const ac = new AbortController();
    await grepRemote(
      endpoint,
      { pattern: 'x', glob: '*.ts', caseSensitive: true, regex: true, path: 'sub' },
      { storeId: 'r', signal: ac.signal }
    );
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      signal: ac.signal,
      body: JSON.stringify({
        pattern: 'x',
        glob: '*.ts',
        caseSensitive: true,
        regex: true,
        path: 'sub'
      })
    });
  });
});
