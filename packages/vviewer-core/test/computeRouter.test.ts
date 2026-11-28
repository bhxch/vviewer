import { describe, expect, it, vi } from 'vitest';
import { createComputeRouter, remoteLanguageAdvertised } from '../src/compute/router';
import { computeError, searchError } from '../src/errors';
import type { ComputePolicy, ComputeSource, HighlightInterval } from '../src/compute/types';

function iv(start: number, end: number, capture = 'keyword'): HighlightInterval {
  return { start, end, capture };
}

interface RouterOpts {
  policy: ComputePolicy;
  compute?: boolean;
  base?: string | null;
}

function makeRouter(o: RouterOpts) {
  return createComputeRouter({
    hasCompute: () => o.compute ?? false,
    policy: () => o.policy,
    remote: { base: () => o.base ?? null, token: () => (o.base ? 'tok-1' : null) }
  });
}

const remotePath = (p: string): ComputeSource => ({ path: p, storeId: 'remote:abcd1234' });

describe('routeHighlight 路由矩阵', () => {
  it('policy local：有能力且 src.path 存在也恒走本地（不调 remoteFn）', async () => {
    const remoteFn = vi.fn(async () => [iv(0, 4)]);
    const res = await makeRouter({ policy: 'local', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      async () => [iv(0, 2)],
      remoteFn
    );
    expect(res).toEqual({ where: 'local', ok: true, data: [iv(0, 2)] });
    expect(remoteFn).not.toHaveBeenCalled();
  });

  it('policy local：本地失败如实报错（ok:false + error）', async () => {
    const res = await makeRouter({ policy: 'local' }).routeHighlight(
      { text: 'x' },
      'rust',
      async () => {
        throw new Error('worker 解析失败');
      }
    );
    expect(res).toEqual({ where: 'local', ok: false, error: 'worker 解析失败' });
    expect(res.data).toBeUndefined();
  });

  it('policy remote：无 compute 能力走本地', async () => {
    const localFn = vi.fn(async () => [iv(0, 2)]);
    const res = await makeRouter({ policy: 'remote', compute: false, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      localFn,
      async () => [iv(0, 4)]
    );
    expect(res.where).toBe('local');
    expect(localFn).toHaveBeenCalledOnce();
  });

  it('policy remote：有能力但调用侧未提供 remoteFn → 本地', async () => {
    const res = await makeRouter({ policy: 'remote', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      async () => [iv(0, 2)]
    );
    expect(res).toEqual({ where: 'local', ok: true, data: [iv(0, 2)] });
  });

  it('policy remote：有能力走远程（本地函数不被调用）', async () => {
    const localFn = vi.fn(async () => [iv(0, 2)]);
    const res = await makeRouter({ policy: 'remote', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      localFn,
      async () => [iv(0, 4)]
    );
    expect(res).toEqual({ where: 'remote', ok: true, data: [iv(0, 4)] });
    expect(localFn).not.toHaveBeenCalled();
  });

  it('policy remote：远程失败如实报错、不回退本地（用户显式选择）', async () => {
    const localFn = vi.fn(async () => [iv(0, 2)]);
    const res = await makeRouter({ policy: 'remote', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      localFn,
      async () => {
        throw new Error('HTTP 404');
      }
    );
    expect(res).toEqual({ where: 'remote', ok: false, error: 'HTTP 404' });
    expect(localFn).not.toHaveBeenCalled();
  });

  it('policy auto：无能力走本地', async () => {
    const res = await makeRouter({ policy: 'auto', compute: false, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      async () => [iv(0, 2)],
      async () => [iv(0, 4)]
    );
    expect(res.where).toBe('local');
  });

  it('policy auto：有能力但 src 无 path（本地文件/纯文本）走本地', async () => {
    const remoteFn = vi.fn(async () => [iv(0, 4)]);
    for (const src of [{ text: 'x' }, { storeId: 'localfs:1', pathInStore: 'a.rs' }, {}]) {
      const res = await makeRouter({ policy: 'auto', compute: true, base: 'http://s' }).routeHighlight(
        src,
        'rust',
        async () => [iv(0, 2)],
        remoteFn
      );
      expect(res.where).toBe('local');
    }
    expect(remoteFn).not.toHaveBeenCalled();
  });

  it('policy auto：有能力且 src.path 存在走远程', async () => {
    const res = await makeRouter({ policy: 'auto', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      async () => [iv(0, 2)],
      async (src, lang) => {
        expect(src).toEqual(remotePath('a.rs'));
        expect(lang).toBe('rust');
        return [iv(0, 4)];
      }
    );
    expect(res).toEqual({ where: 'remote', ok: true, data: [iv(0, 4)] });
  });

  it('policy auto：远程失败回退本地（结果标 where: local）', async () => {
    const localFn = vi.fn(async () => [iv(0, 2)]);
    const res = await makeRouter({ policy: 'auto', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      localFn,
      async () => {
        throw new Error('HTTP 500');
      }
    );
    expect(res).toEqual({ where: 'local', ok: true, data: [iv(0, 2)] });
    expect(localFn).toHaveBeenCalledOnce();
  });
});

describe('routeMarkdown 路由矩阵（与 highlight 同构）', () => {
  const opts = { wikilinks: true };

  it('policy auto + src.path：走远程并转发 options', async () => {
    const res = await makeRouter({ policy: 'auto', compute: true, base: 'http://s' }).routeMarkdown(
      remotePath('doc.md'),
      '# hi',
      opts,
      async () => '<h1>local</h1>',
      async (text, o) => {
        expect(text).toBe('# hi');
        expect(o).toEqual(opts);
        return '<h1>remote</h1>';
      }
    );
    expect(res).toEqual({ where: 'remote', ok: true, data: '<h1>remote</h1>' });
  });

  it('policy auto：src 缺省或无 path 走本地', async () => {
    const r = makeRouter({ policy: 'auto', compute: true, base: 'http://s' });
    const remoteFn = vi.fn(async () => '<h1>remote</h1>');
    const a = await r.routeMarkdown(undefined, '# hi', undefined, async () => '<h1>l</h1>', remoteFn);
    const b = await r.routeMarkdown({ text: '# hi' }, '# hi', undefined, async () => '<h1>l</h1>', remoteFn);
    expect(a.where).toBe('local');
    expect(b.where).toBe('local');
    expect(remoteFn).not.toHaveBeenCalled();
  });

  it('policy remote：远程失败不回退', async () => {
    const localFn = vi.fn(async () => '<h1>l</h1>');
    const res = await makeRouter({ policy: 'remote', compute: true, base: 'http://s' }).routeMarkdown(
      remotePath('doc.md'),
      '# hi',
      undefined,
      localFn,
      async () => {
        throw new Error('HTTP 413');
      }
    );
    expect(res).toEqual({ where: 'remote', ok: false, error: 'HTTP 413' });
    expect(localFn).not.toHaveBeenCalled();
  });

  it('policy local：恒本地（远程不可达也不影响）', async () => {
    const res = await makeRouter({ policy: 'local' }).routeMarkdown(
      remotePath('doc.md'),
      '# hi',
      undefined,
      async () => '<h1>l</h1>',
      async () => {
        throw new Error('should not be called');
      }
    );
    expect(res).toEqual({ where: 'local', ok: true, data: '<h1>l</h1>' });
  });
});

describe('routeSearch 路由占位（T4 实现远程）', () => {
  it('policy auto + src.path 走远程；失败回退本地', async () => {
    const r = makeRouter({ policy: 'auto', compute: true, base: 'http://s' });
    const ok = await r.routeSearch(remotePath('a.txt'), 'foo', async () => [], async () => [
      { line: 1, start: 0, end: 3 }
    ]);
    expect(ok).toEqual({ where: 'remote', ok: true, data: [{ line: 1, start: 0, end: 3 }] });

    const localFn = vi.fn(async () => [{ line: 0, start: 0, end: 3 }]);
    const fallback = await r.routeSearch(remotePath('a.txt'), 'foo', localFn, async () => {
      throw new Error('HTTP 404');
    });
    expect(fallback).toEqual({ where: 'local', ok: true, data: [{ line: 0, start: 0, end: 3 }] });
  });
});

describe('remoteCall（apps/web 构造远程请求用）', () => {
  it('无连接返回 null', () => {
    expect(makeRouter({ policy: 'auto', compute: true }).remoteCall('/api/compute/markdown')).toBeNull();
  });

  it('有连接拼 base 与 Bearer 头；无 token 时头为空对象', () => {
    const r = makeRouter({ policy: 'auto', compute: true, base: 'http://127.0.0.1:8321' });
    expect(r.remoteCall('/api/compute/markdown')).toEqual({
      url: 'http://127.0.0.1:8321/api/compute/markdown',
      headers: { authorization: 'Bearer tok-1' }
    });
    const noToken = createComputeRouter({
      hasCompute: () => true,
      policy: () => 'auto',
      remote: { base: () => 'http://s', token: () => null }
    });
    expect(noToken.remoteCall('/api/compute/highlight')).toEqual({
      url: 'http://s/api/compute/highlight',
      headers: {}
    });
  });
});

describe('remoteLanguageAdvertised 服务端语言集合对齐（BUG-06c）', () => {
  const advertised = new Set(['bash', 'c', 'cpp', 'go', 'javascript', 'json', 'python', 'rust', 'typescript']);

  it('auto 下宣告集合外的语言（java）不再尝试远程', () => {
    expect(remoteLanguageAdvertised('java', advertised)).toBe(false);
    expect(remoteLanguageAdvertised('python', advertised)).toBe(true);
  });

  it('集合未知（空集=旧服务端/缓存缺失）保持先试远程的既有行为', () => {
    expect(remoteLanguageAdvertised('java', new Set())).toBe(true);
    expect(remoteLanguageAdvertised('python', new Set())).toBe(true);
  });
});

describe('runRouted 折叠面扩帧（T3 fix：码身份穿透 ComputeResult）', () => {
  it('remoteFn 抛有码错误 → res.error=message + code/params 原样穿透（显式 remote 不回退）', async () => {
    const res = await makeRouter({ policy: 'remote', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      async () => [iv(0, 2)],
      async () => {
        throw computeError('compute.interval-malformed', { detail: '[0,1]' });
      }
    );
    expect(res.ok).toBe(false);
    expect(res.where).toBe('remote');
    expect(res.error).toBe('compute.interval-malformed');
    expect(res.code).toBe('compute.interval-malformed');
    expect(res.params).toEqual({ detail: '[0,1]' });
  });

  it('无码错误折叠 → code/params 不在位（不添空串，消费面回落 message 原逻辑）', async () => {
    const res = await makeRouter({ policy: 'remote', compute: true, base: 'http://s' }).routeHighlight(
      remotePath('a.rs'),
      'rust',
      async () => [iv(0, 2)],
      async () => {
        throw new Error('远程高亮失败: HTTP 500');
      }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toBe('远程高亮失败: HTTP 500');
    expect(res.code).toBeUndefined();
    expect(res.params).toBeUndefined();
  });

  it('本地失败折叠同样穿帧（auto 回退后本地亦有码错误时如实上报）', async () => {
    const res = await makeRouter({ policy: 'auto', compute: true, base: 'http://s' }).routeSearch(
      remotePath('a.txt'),
      'foo[',
      async () => {
        throw searchError('search.invalid-regex', { query: 'foo[' });
      }
    );
    expect(res.ok).toBe(false);
    expect(res.code).toBe('search.invalid-regex');
    expect(res.params).toEqual({ query: 'foo[' });
  });
});
