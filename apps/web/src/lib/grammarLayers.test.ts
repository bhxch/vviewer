import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { GrammarTable } from '@bhxch/vviewer-highlight';
import {
  assembleGrammarLayers,
  deriveQueriesBases,
  fetchGrammarManifest,
  grammarManifestWarmUrls,
  grammarTableHas,
  grammarWarmUrl,
  mergeGrammarLayers,
  resolveSameOriginGrammarBase
} from './grammarLayers';

/**
 * 三层 grammar manifest 合并链（同源 → 服务端 → CDN）的单元测试：
 * 纯函数 mergeGrammarLayers 的 first-wins 与逐条 base 注记契约；
 * fetchGrammarManifest 的失败折叠（非 2xx / 200 text/html SPA fallback / 网络错 →
 * null + warn，不阻塞后续层）；
 * assembleGrammarLayers 的候选层编排（null 层跳过、失败层跳过、layers 如实回报）；
 * grammarWarmUrl 的 wasm URL 拼接（base 已含目录段，防 grammars/ 双拼回归）。
 * fetch 经 vi.stubGlobal 逐 URL 编排，无真实网络。
 */

/** 构造单层最小表：lang → file（按需补 aliases）。 */
function table(entries: Record<string, { file: string; aliases?: string[] }>): GrammarTable {
  return entries;
}

/** fetch 响应桩：ok/status/headers/json 四元组（contentType 缺省无该头）。 */
function res(status: number, body?: unknown, contentType?: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(contentType ? { 'content-type': contentType } : {}),
    json: async () => body
  } as Response;
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mergeGrammarLayers（first-wins 合并）', () => {
  it('命题 1：两层同键取第 1 层条目，base 也为第 1 层', () => {
    const merged = mergeGrammarLayers([
      { base: '/grammars/', table: table({ rust: { file: 'tree-sitter-rust.wasm' } }) },
      { base: 'https://cdn.example.com/g/', table: table({ rust: { file: 'cdn-rust.wasm' } }) }
    ]);
    expect(merged.rust).toEqual({ file: 'tree-sitter-rust.wasm', base: '/grammars/' });
  });

  it('命题 2：第 2 层独有键 base 注记为第 2 层；每条恒有 base（无缺省泄漏）', () => {
    const merged = mergeGrammarLayers([
      { base: '/grammars/', table: table({ rust: { file: 'tree-sitter-rust.wasm' } }) },
      {
        base: 'https://cdn.example.com/g/',
        table: table({
          rust: { file: 'cdn-rust.wasm' },
          zig: { file: 'tree-sitter-zig.wasm', aliases: ['ziglang'] }
        })
      }
    ]);
    expect(merged.zig).toEqual({
      file: 'tree-sitter-zig.wasm',
      aliases: ['ziglang'],
      base: 'https://cdn.example.com/g/'
    });
    // 每个条目都带 base：合并结果不含任何缺 base 的条目
    expect(Object.values(merged).every((e) => typeof e.base === 'string')).toBe(true);
  });

  it('空层列表 → 空表', () => {
    expect(mergeGrammarLayers([])).toEqual({});
  });
});

describe('fetchGrammarManifest（失败折叠为 null + warn）', () => {
  it('命题 3a：HTTP 404 → null + console.warn', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(404)));
    await expect(fetchGrammarManifest('/grammars/manifest.json')).resolves.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('404');
  });

  it('命题 3b：网络 reject → null + console.warn（不抛）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    await expect(fetchGrammarManifest('https://cdn.example.com/g/manifest.json')).resolves.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('命题 3c：200 + { grammars } → 返回表', async () => {
    const manifest = { grammars: table({ go: { file: 'tree-sitter-go.wasm' } }) };
    vi.stubGlobal('fetch', vi.fn(async () => res(200, manifest)));
    await expect(fetchGrammarManifest('/grammars/manifest.json')).resolves.toEqual(manifest.grammars);
    expect(warn).not.toHaveBeenCalled();
  });

  it('200 但无 grammars 字段 → null（视为该层不可用）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(200, {})));
    await expect(fetchGrammarManifest('/grammars/manifest.json')).resolves.toBeNull();
  });

  it('命题 3d：200 + text/html（SPA fallback 兜底 index.html）→ null + warn，不阻塞', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(200, '<!doctype html>', 'text/html; charset=utf-8')));
    await expect(fetchGrammarManifest('/grammars/manifest.json')).resolves.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('non-JSON asset response (SPA fallback?)');
  });
});

describe('assembleGrammarLayers（三层编排）', () => {
  it('命题 4a：serverBase/cdnBase 均 null → 仅取同源层', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === '/grammars/manifest.json'
        ? res(200, { grammars: table({ rust: { file: 'tree-sitter-rust.wasm' } }) })
        : res(404)
    );
    vi.stubGlobal('fetch', fetchMock);
    const { grammars, layers } = await assembleGrammarLayers({
      sameOriginBase: '/grammars/',
      serverBase: null,
      cdnBase: null
    });
    expect(layers).toEqual(['same-origin']);
    expect(grammars.rust).toEqual({ file: 'tree-sitter-rust.wasm', base: '/grammars/' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('命题 4b：server 层 fetch 失败 → 跳层继续 cdn 层，互不阻塞', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/grammars/manifest.json') {
        return res(200, { grammars: table({ rust: { file: 'tree-sitter-rust.wasm' } }) });
      }
      if (url === 'http://srv:8321/grammars/manifest.json') {
        throw new TypeError('Failed to fetch'); // 服务端不可达
      }
      if (url === 'https://cdn.example.com/g/manifest.json') {
        return res(200, { grammars: table({ zig: { file: 'tree-sitter-zig.wasm' } }) });
      }
      return res(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { grammars, layers } = await assembleGrammarLayers({
      sameOriginBase: '/grammars/',
      serverBase: 'http://srv:8321/',
      cdnBase: 'https://cdn.example.com/g/'
    });
    // server 层失败被跳过：layers 只含实际命中的层名
    expect(layers).toEqual(['same-origin', 'cdn']);
    // cdn 层独有键正常并入且 base 注记为 cdn
    expect(grammars.zig).toEqual({ file: 'tree-sitter-zig.wasm', base: 'https://cdn.example.com/g/' });
    // 同源键不受失败层影响
    expect(grammars.rust?.base).toBe('/grammars/');
  });

  it('命题 4c：serverBase 去尾斜杠拼接 /grammars/，三候选 URL 逐一请求', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return res(404);
      })
    );
    const { layers } = await assembleGrammarLayers({
      sameOriginBase: '/grammars/',
      serverBase: 'http://srv:8321', // 无尾斜杠
      cdnBase: 'https://cdn.example.com/g/'
    });
    expect(urls).toEqual([
      '/grammars/manifest.json',
      'http://srv:8321/grammars/manifest.json',
      'https://cdn.example.com/g/manifest.json'
    ]);
    expect(layers).toEqual([]); // 全部 404 → 无命中层
  });
});

describe('同源 grammar 层构建期开关（Task 15 fix：online 关闭避免 404 warn）', () => {
  it('resolveSameOriginGrammarBase：开关启用/缺省（undefined）保持 base；0/false 关闭返回空串', () => {
    expect(resolveSameOriginGrammarBase('/', '1')).toBe('/grammars/');
    expect(resolveSameOriginGrammarBase('/vviewer/', '1')).toBe('/vviewer/grammars/');
    expect(resolveSameOriginGrammarBase('/vviewer/', undefined)).toBe('/vviewer/grammars/');
    expect(resolveSameOriginGrammarBase('/', '0')).toBe('');
    expect(resolveSameOriginGrammarBase('/', 'false')).toBe('');
    expect(resolveSameOriginGrammarBase('/', ' OFF ')).toBe('');
  });

  it('assembleGrammarLayers：sameOriginBase 空串/空白不列同源候选（零同源 manifest fetch）', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return res(404);
      })
    );
    const none = await assembleGrammarLayers({ sameOriginBase: '', serverBase: null, cdnBase: null });
    expect(none).toEqual({ grammars: {}, layers: [] });
    expect(urls).toEqual([]);

    const cdnOnly = await assembleGrammarLayers({
      sameOriginBase: '   ',
      serverBase: null,
      cdnBase: 'https://cdn.example.com/g/'
    });
    expect(cdnOnly).toEqual({ grammars: {}, layers: [] });
    expect(urls).toEqual(['https://cdn.example.com/g/manifest.json']);
  });

  it('online 开关关闭（0）→ 解析 base 为空 → 仅请求 CDN manifest，零同源请求', async () => {
    const base = resolveSameOriginGrammarBase('/vviewer/', '0');
    expect(base).toBe('');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return url === 'https://cdn.example.com/g/manifest.json'
          ? res(200, { grammars: table({ rust: { file: 'rust.wasm' } }) })
          : res(404);
      })
    );
    const { grammars, layers } = await assembleGrammarLayers({
      sameOriginBase: base,
      serverBase: null,
      cdnBase: 'https://cdn.example.com/g/'
    });
    expect(urls).toEqual(['https://cdn.example.com/g/manifest.json']);
    expect(layers).toEqual(['cdn']);
    expect(grammars.rust?.base).toBe('https://cdn.example.com/g/');
  });

  it('源码锚：highlightClient 经 resolveSameOriginGrammarBase 传同源 base；vite.config 注入 online=0 开关', () => {
    // 路径敏感说明：仓库根优先按测试文件位置（__dirname → apps/web/src/lib 上溯 4 级）
    // 锚定，不依赖 vitest 启动 cwd；再以 cwd 相对候选兜底（apps/web 或仓库根运行）。
    // 若移动本测试文件须同步调整相对层级；下方 package.json 存在性断言给出明确失败点。
    const repoRoot = resolve(__dirname, '../../../..');
    expect(existsSync(resolve(repoRoot, 'package.json')), `repoRoot 推导失效：${repoRoot}`).toBe(true);
    const findRepoFile = (relFromRepo: string, cwdFallbacks: string[]): string => {
      const candidates = [
        resolve(repoRoot, relFromRepo),
        ...cwdFallbacks.map((p) => resolve(process.cwd(), p))
      ];
      const found = candidates.find((p) => existsSync(p));
      expect(found, `源码锚不可达：${relFromRepo}（已试 ${candidates.join('；')}）`).toBeTruthy();
      return found!;
    };
    const clientPath = findRepoFile('apps/web/src/lib/highlightClient.ts', [
      'apps/web/src/lib/highlightClient.ts',
      'src/lib/highlightClient.ts'
    ]);
    const clientSrc = readFileSync(clientPath, 'utf8');
    expect(clientSrc).toContain('resolveSameOriginGrammarBase');
    expect(clientSrc).toMatch(/sameOriginBase:\s*resolveSameOriginGrammarBase\(baseUrl\)/);
    const configPath = findRepoFile('apps/web/vite.config.ts', [
      'apps/web/vite.config.ts',
      'vite.config.ts'
    ]);
    const configSrc = readFileSync(configPath, 'utf8');
    expect(configSrc).toContain("'import.meta.env.VV_GRAMMAR_SAME_ORIGIN'");
    expect(configSrc).toMatch(/WEB_VARIANT === 'online' \? '0' : '1'/);
  });
});

describe('grammarTableHas（清单感知判定，spec E 修 2）', () => {
  const TABLE = mergeGrammarLayers([
    {
      base: '/grammars/',
      table: table({
        rust: { file: 'tree-sitter-rust.wasm' },
        csharp: { file: 'tree-sitter-c-sharp.wasm', aliases: ['c-sharp', 'cs'] }
      })
    }
  ]);

  it('canonical 键命中 → true', () => {
    expect(grammarTableHas(TABLE, 'rust')).toBe(true);
  });

  it('别名命中 → true（lang 为别名时同样可本地解析）', () => {
    expect(grammarTableHas(TABLE, 'c-sharp')).toBe(true);
    expect(grammarTableHas(TABLE, 'cs')).toBe(true);
  });

  it('table null（create 在途/rebuild 清窗）→ true fail-open：不拦，交 worker 链既有裁决', () => {
    expect(grammarTableHas(null, 'rust')).toBe(true);
    expect(grammarTableHas(null, 'haskell')).toBe(true);
  });

  it('空表（三层 manifest 全失败）→ 任何 lang 均 false', () => {
    expect(grammarTableHas({}, 'rust')).toBe(false);
    expect(grammarTableHas({}, 'haskell')).toBe(false);
  });

  it('未知语言（清单外）→ false', () => {
    expect(grammarTableHas(TABLE, 'haskell')).toBe(false);
    expect(grammarTableHas(TABLE, '')).toBe(false);
  });

  it('大小写归一：大写变体与 worker 链 canonicalLang 同口径命中（BUG-42 回归锚）', () => {
    // markdown 围栏 lang 原样透传（如 ```Rust），worker 链 canonicalLang 已归一命中——
    // 清单门判定不归一即门比 worker 链严格（误杀已归一语言 → 错误 hljs 降级注记）
    expect(grammarTableHas(TABLE, 'Rust')).toBe(true);
    expect(grammarTableHas(TABLE, 'RUST')).toBe(true);
    expect(grammarTableHas(TABLE, 'CSharp')).toBe(true);
    expect(grammarTableHas(TABLE, 'Haskell')).toBe(false);
  });
});

describe('grammarWarmUrl（wasm 预热 URL 拼接，防 grammars/ 双拼回归）', () => {
  it('同源层条目：<base><file> 直拼，不出现 grammars/grammars 双拼', () => {
    const url = grammarWarmUrl({ base: '/grammars/', file: 'tree-sitter-rust.wasm' });
    expect(url).toBe('/grammars/tree-sitter-rust.wasm');
    expect(url).not.toContain('grammars/grammars');
  });

  it('server/cdn 层条目同理：base 已含目录段，仅拼文件名', () => {
    expect(grammarWarmUrl({ base: 'http://srv:8321/grammars/', file: 'tree-sitter-go.wasm' })).toBe(
      'http://srv:8321/grammars/tree-sitter-go.wasm'
    );
    expect(
      grammarWarmUrl({ base: 'https://cdn.example.com/g/grammars/', file: 'tree-sitter-zig.wasm' })
    ).toBe('https://cdn.example.com/g/grammars/tree-sitter-zig.wasm');
  });

  it('端到端：mergeGrammarLayers 产出的条目直接喂 grammarWarmUrl 得 <层base><file>', () => {
    const merged = mergeGrammarLayers([
      { base: '/grammars/', table: table({ rust: { file: 'tree-sitter-rust.wasm' } }) },
      { base: 'https://cdn.example.com/g/grammars/', table: table({ zig: { file: 'tree-sitter-zig.wasm' } }) }
    ]);
    expect(grammarWarmUrl(merged.rust!)).toBe('/grammars/tree-sitter-rust.wasm');
    expect(grammarWarmUrl(merged.zig!)).toBe('https://cdn.example.com/g/grammars/tree-sitter-zig.wasm');
  });
});

describe('deriveQueriesBases（合并表逐语言 sibling queries base，online 修复）', () => {
  it('同源/server/CDN 条目均按 base 推导 sibling queries/（grammars/ → queries/）', () => {
    const merged = mergeGrammarLayers([
      { base: '/grammars/', table: table({ rust: { file: 'rust.wasm' } }) },
      { base: 'https://cdn.example.com/p1/grammars/', table: table({ go: { file: 'go.wasm' } }) },
      { base: 'https://cdn.example.com/p2/grammars/', table: table({ zig: { file: 'zig.wasm' } }) }
    ]);
    expect(deriveQueriesBases(merged)).toEqual({
      rust: '/queries/',
      go: 'https://cdn.example.com/p1/queries/',
      zig: 'https://cdn.example.com/p2/queries/'
    });
  });

  it('子路径同源 base（/vviewer/grammars/）→ /vviewer/queries/；无法推导的 base 跳过', () => {
    const out = deriveQueriesBases({
      rust: { file: 'rust.wasm', base: '/vviewer/grammars/' },
      odd: { file: 'odd.wasm', base: '' }
    });
    expect(out).toEqual({ rust: '/vviewer/queries/' });
  });

  it('null/空表 → 空对象', () => {
    expect(deriveQueriesBases(null)).toEqual({});
    expect(deriveQueriesBases({})).toEqual({});
  });
});

describe('grammarManifestWarmUrls（命中层 manifest 预热 URL，去重保序）', () => {
  it('按条目来源 base 去重产出 <base>manifest.json', () => {
    const merged = mergeGrammarLayers([
      { base: '/grammars/', table: table({ rust: { file: 'rust.wasm' }, go: { file: 'go.wasm' } }) },
      { base: 'https://cdn.example.com/p1/grammars/', table: table({ zig: { file: 'zig.wasm' } }) }
    ]);
    expect(grammarManifestWarmUrls(merged)).toEqual([
      '/grammars/manifest.json',
      'https://cdn.example.com/p1/grammars/manifest.json'
    ]);
  });

  it('空表 → []', () => {
    expect(grammarManifestWarmUrls({})).toEqual([]);
  });
});
