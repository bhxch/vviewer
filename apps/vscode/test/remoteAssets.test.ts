// remoteAssets.test.ts — VSCode 在线按需资产通道（Task 12）。
//
// 覆盖面：
// - host 远程资产 provider：多基 manifest 合并、wasm/queries 下载（含 inherits 父查询）、
//   原子落盘、缓存命中、版本失效、失败 reason、foreign 资产 tarball 下载解包与缓存
// - 构建期配置解析（VV_VSCODE_CDN_BASES / VV_VSCODE_VERSION / variant）与 webview 在线策略
// - GrammarEnsurer：缺失语言触发 ensure、在飞去重、失败不重试（reset 可重试）、离线不发请求
// - collectGrammarCandidates：文档语言与围栏语言提取
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { makeTar, makeTarHeader, nodeRemoteFs } from './remoteFixtures';
import {
  RemoteAssetError,
  createRemoteAssetProvider,
  deriveQueriesBase,
  extractTarEntries,
  remoteAssetErrorReason,
  type FetchLike,
  type FetchResponseLike
} from '../src/host/remoteAssets';
import {
  parseCdnBases,
  resolveRemoteAssetConfig
} from '../src/host/remoteConfig';
import { normalizeVscodeVariant, resolveBuildVariant } from '../src/buildVariant';
import {
  getRemoteAssetPolicy,
  isRemoteAssetsEnabled,
  setRemoteAssetPolicy
} from '../src/webview/remotePolicy';
import {
  GrammarEnsurer,
  remoteTableHasLanguage,
  type GrammarEnsureResult
} from '../src/webview/remoteAssetFlow';
import { HostBridge } from '../src/webview/dispatchHost';
import { VSCODE_LANGUAGE_ID_GRAMMAR, collectGrammarCandidates } from '../src/webview/assets';
import {
  DEFAULT_WEBVIEW_SETTINGS,
  type AssetUris,
  type GrammarAssetEntry,
  type RemoteLanguageTable
} from '../src/host/protocol';

const tempDirs: string[] = [];

async function mkTemp(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `vv-remote-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  setRemoteAssetPolicy(null);
  for (const dir of tempDirs.splice(0)) {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

interface Route {
  status?: number;
  body?: string | Uint8Array;
  contentType?: string;
  error?: Error;
}

function makeResponse(body: string | Uint8Array, status = 200, contentType = 'application/octet-stream'): FetchResponseLike {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    json: async () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
    text: async () => new TextDecoder().decode(bytes),
    arrayBuffer: async () => bytes.slice().buffer
  };
}

function makeFetch(routes: Record<string, Route>): { fetchImpl: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    calls.push(url);
    const route = routes[url];
    if (!route) return makeResponse('', 404, 'text/plain');
    if (route.error) throw route.error;
    return makeResponse(route.body ?? '', route.status ?? 200, route.contentType);
  };
  return { fetchImpl, calls };
}

const GRAMMARS = {
  bash: { file: 'bash.wasm', aliases: ['sh', 'zsh'] },
  python: { file: 'python.wasm', aliases: ['py'] }
};

function manifestBody(grammars: Record<string, unknown>): string {
  return JSON.stringify({ grammars });
}

describe('remote provider · grammar 按需下载与缓存', () => {
  it('多基合并 manifest、下载 wasm 与 queries（含 inherits 父目录）并原子落盘', async () => {
    const storage = await mkTemp('grammar');
    const baseA = 'https://cdn-a.test/p1/grammars/';
    const baseB = 'https://cdn-b.test/p2/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${baseA}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${baseB}manifest.json`]: { body: manifestBody({ python: GRAMMARS.python }), contentType: 'application/json' },
      [`${baseB}python.wasm`]: { body: new Uint8Array([1, 2, 3, 4]) },
      [`https://cdn-b.test/p2/queries/python/highlights.scm`]: {
        body: '; inherits: ecma\n(function_definition) @function\n',
        contentType: 'text/plain'
      },
      [`https://cdn-b.test/p2/queries/python/injections.scm`]: { body: '', contentType: 'text/plain' },
      [`https://cdn-b.test/p2/queries/python/tags.scm`]: { body: '', contentType: 'text/plain' },
      [`https://cdn-b.test/p2/queries/ecma/highlights.scm`]: {
        body: '(identifier) @variable\n',
        contentType: 'text/plain'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [baseA, baseB],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    const result = await provider.ensureGrammar('python');
    expect(result.lang).toBe('python');
    expect(result.entry).toEqual({
      file: 'python.wasm',
      aliases: ['py'],
      base: `${storage}/grammars-cache/v1/python/`
    });
    expect(result.grammarsBase).toBe(`${storage}/grammars-cache/v1/`);
    expect(result.queriesBase).toBe(`${storage}/grammars-cache/v1/queries/`);
    expect(result.fromCache).toBe(false);
    expect(fs.readFileSync(`${storage}/grammars-cache/v1/python/python.wasm`)).toEqual(
      Buffer.from([1, 2, 3, 4])
    );
    expect(
      fs.readFileSync(`${storage}/grammars-cache/v1/queries/python/highlights.scm`, 'utf8')
    ).toContain('inherits: ecma');
    // inherits 父目录一并缓存（否则运行期 worker fetch 父查询 404）
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/ecma/highlights.scm`)).toBe(true);
    // 原子写：不留临时文件
    const allFiles = [
      ...fs.readdirSync(`${storage}/grammars-cache/v1/python`),
      ...fs.readdirSync(`${storage}/grammars-cache/v1/queries/python`)
    ];
    for (const name of allFiles) expect(name).not.toContain('.tmp-');
    // 只拉过一次每个资源（无重复）
    expect(calls.filter((u) => u.endsWith('manifest.json'))).toHaveLength(2);
    expect(calls.filter((u) => u.endsWith('python.wasm'))).toHaveLength(1);
  });

  it('inherits 闭包扫描 injections/locals/tags 并下载 locals.scm', async () => {
    const storage = await mkTemp('inherits-all');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${base}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${base}bash.wasm`]: { body: new Uint8Array([1]) },
      [`https://cdn-a.test/p1/queries/bash/highlights.scm`]: { body: '(identifier) @variable\n', contentType: 'text/plain' },
      [`https://cdn-a.test/p1/queries/bash/injections.scm`]: { body: '; inherits: injparent\n(x) @x\n', contentType: 'text/plain' },
      [`https://cdn-a.test/p1/queries/bash/locals.scm`]: { body: '; inherits: locparent\n(y) @y\n', contentType: 'text/plain' },
      [`https://cdn-a.test/p1/queries/bash/tags.scm`]: { body: '; inherits: tagparent\n(z) @z\n', contentType: 'text/plain' },
      [`https://cdn-a.test/p1/queries/injparent/injections.scm`]: { body: '(a) @a\n', contentType: 'text/plain' },
      [`https://cdn-a.test/p1/queries/locparent/locals.scm`]: { body: '(b) @b\n', contentType: 'text/plain' },
      [`https://cdn-a.test/p1/queries/tagparent/tags.scm`]: { body: '(c) @c\n', contentType: 'text/plain' }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await provider.ensureGrammar('bash');
    const root = `${storage}/grammars-cache/v1/queries`;
    expect(fs.existsSync(`${root}/bash/locals.scm`)).toBe(true);
    expect(fs.existsSync(`${root}/injparent/injections.scm`)).toBe(true);
    expect(fs.existsSync(`${root}/locparent/locals.scm`)).toBe(true);
    expect(fs.existsSync(`${root}/tagparent/tags.scm`)).toBe(true);
    expect(calls).toContain('https://cdn-a.test/p1/queries/bash/locals.scm');
  });

  it('fetch 超时触发 AbortController：manifest/foreign 请求不悬挂', async () => {
    const storage = await mkTemp('fetch-timeout');
    const signals: Array<AbortSignal | undefined> = [];
    const fetchImpl: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        signals.push(init?.signal);
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const grammarProvider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: ['https://slow.test/grammars/'],
      versionKey: 'v1',
      fetchImpl,
      fetchTimeoutMs: 10,
      fs: nodeRemoteFs()
    });
    await expect(grammarProvider.ensureGrammar('bash')).rejects.toMatchObject({
      reason: 'manifest-unavailable'
    });
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0]?.aborted).toBe(true);

    const foreignProvider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: {
        'assets-data': 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.4.2/viewer/'
      },
      fetchImpl,
      fetchTimeoutMs: 10,
      fs: nodeRemoteFs()
    });
    await expect(foreignProvider.ensureForeignAssets('assets-data')).rejects.toMatchObject({
      reason: 'foreign-download-failed'
    });
    expect(signals[1]?.aborted).toBe(true);

    // 响应头已回但响应体悬挂：计时覆盖读体阶段，仍会被 abort
    const bodySignals: Array<AbortSignal | undefined> = [];
    const hangBodyFetch: FetchLike = (_url, init) => {
      bodySignals.push(init?.signal);
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({}),
        text: async () => '',
        arrayBuffer: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })
      });
    };
    const bodyProvider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: {
        'assets-data': 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.4.2/viewer/'
      },
      fetchImpl: hangBodyFetch,
      fetchTimeoutMs: 10,
      fs: nodeRemoteFs()
    });
    await expect(bodyProvider.ensureForeignAssets('assets-data')).rejects.toMatchObject({
      reason: 'foreign-download-failed'
    });
    expect(bodySignals[0]?.aborted).toBe(true);
  });

  it('cleanup 清理旧版本、残留 .tmp-*（当前版本内与根级）', async () => {
    const storage = await mkTemp('cleanup-tmp');
    const base = 'https://cdn-a.test/p1/grammars/';
    const routes: Record<string, Route> = {
      [`${base}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${base}bash.wasm`]: { body: new Uint8Array([1]) },
      [`https://cdn-a.test/p1/queries/bash/highlights.scm`]: { body: 'x', contentType: 'text/plain' }
    };
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: makeFetch(routes).fetchImpl,
      fs: nodeRemoteFs()
    });
    await provider.ensureGrammar('bash');
    fs.writeFileSync(`${storage}/grammars-cache/v1/queries/bash/highlights.scm.tmp-abc`, 'x');
    fs.mkdirSync(`${storage}/grammars-cache/v1/queries/tmpdir.tmp-def`, { recursive: true });
    fs.mkdirSync(`${storage}/foreign-assets-cache/v1/assets-data.tmp-xyz`, { recursive: true });
    fs.writeFileSync(`${storage}/foreign-assets-cache/.tmp-root`, 'x');
    const removed = await provider.cleanup('v1');
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/bash/highlights.scm.tmp-abc`)).toBe(false);
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/tmpdir.tmp-def`)).toBe(false);
    expect(fs.existsSync(`${storage}/foreign-assets-cache/v1/assets-data.tmp-xyz`)).toBe(false);
    expect(fs.existsSync(`${storage}/foreign-assets-cache/.tmp-root`)).toBe(false);
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/bash/highlights.scm`)).toBe(true);
    expect(removed.length).toBeGreaterThanOrEqual(4);
  });

  it('缓存命中：二次调用与重建 provider 均不再发起网络请求', async () => {
    const storage = await mkTemp('cache-hit');
    const base = 'https://cdn-a.test/p1/grammars/';
    const routes: Record<string, Route> = {
      [`${base}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${base}bash.wasm`]: { body: new Uint8Array([9, 9]) },
      [`https://cdn-a.test/p1/queries/bash/highlights.scm`]: { body: 'x', contentType: 'text/plain' }
    };
    const first = makeFetch(routes);
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: first.fetchImpl,
      fs: nodeRemoteFs()
    });
    const r1 = await provider.ensureGrammar('bash');
    expect(r1.fromCache).toBe(false);
    const before = first.calls.length;
    const r2 = await provider.ensureGrammar('bash');
    expect(r2.fromCache).toBe(true);
    expect(first.calls.length).toBe(before);

    const second = makeFetch(routes);
    const provider2 = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: second.fetchImpl,
      fs: nodeRemoteFs()
    });
    const r3 = await provider2.ensureGrammar('bash');
    expect(r3.fromCache).toBe(true);
    expect(second.calls).toEqual([]);
  });

  it('别名请求解析到规范语言，回填 aliases 与本地 base', async () => {
    const storage = await mkTemp('alias');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl } = makeFetch({
      [`${base}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${base}bash.wasm`]: { body: new Uint8Array([1]) },
      [`https://cdn-a.test/p1/queries/bash/highlights.scm`]: { body: 'x', contentType: 'text/plain' }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    const result = await provider.ensureGrammar('SH');
    expect(result.lang).toBe('bash');
    expect(result.entry.aliases).toEqual(['sh', 'zsh']);
    expect(result.entry.base.endsWith('/grammars-cache/v1/bash/')).toBe(true);
  });

  it('语言不存在 → grammar-not-found；manifest 全失败 → manifest-unavailable；单基失败继续', async () => {
    const storage = await mkTemp('failures');
    const baseA = 'https://cdn-a.test/p1/grammars/';
    const baseB = 'https://cdn-b.test/p2/grammars/';
    const { fetchImpl } = makeFetch({
      [`${baseA}manifest.json`]: { error: new Error('offline') },
      [`${baseB}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [baseA, baseB],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(provider.ensureGrammar('nim')).rejects.toMatchObject({
      reason: 'grammar-not-found'
    });

    const providerDown = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: ['https://down.test/grammars/'],
      versionKey: 'v2',
      fetchImpl: makeFetch({}).fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(providerDown.ensureGrammar('bash')).rejects.toMatchObject({
      reason: 'manifest-unavailable'
    });

    const noBases = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      fetchImpl: makeFetch({}).fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(noBases.ensureGrammar('bash')).rejects.toMatchObject({ reason: 'no-cdn-bases' });
  });

  it('多基 manifest 部分失败：残缺索引不永久判死，未命中语言重拉 manifest 后可恢复', async () => {
    const storage = await mkTemp('manifest-retry');
    const baseA = 'https://cdn-a.test/p1/grammars/';
    const baseB = 'https://cdn-b.test/p2/grammars/';
    let manifestARequests = 0;
    const fetchImpl: FetchLike = async (url) => {
      if (url === `${baseA}manifest.json`) {
        manifestARequests += 1;
        if (manifestARequests <= 2) return makeResponse('', 503, 'text/plain');
        return makeResponse(manifestBody({ python: GRAMMARS.python }), 200, 'application/json');
      }
      if (url === `${baseB}manifest.json`) {
        return makeResponse(manifestBody({ bash: GRAMMARS.bash }), 200, 'application/json');
      }
      if (url === `${baseA}python.wasm`) {
        return makeResponse(new Uint8Array([1]), 200, 'application/wasm');
      }
      if (url === 'https://cdn-a.test/p1/queries/python/highlights.scm') {
        return makeResponse('(identifier) @variable\n', 200, 'text/plain');
      }
      return makeResponse('', 404, 'text/plain');
    };
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [baseA, baseB],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    // 首次 ensure：初始拉取 + 残缺索引触发的一次强制重拉均拿不到 A 包 → grammar-not-found
    await expect(provider.ensureGrammar('python')).rejects.toMatchObject({
      reason: 'grammar-not-found'
    });
    expect(manifestARequests).toBe(2);
    // 再次 ensure（模拟下次打开）：残缺缓存触发重拉，A 包恢复 → 成功
    await expect(provider.ensureGrammar('python')).resolves.toMatchObject({ lang: 'python' });
    expect(manifestARequests).toBe(3);
  });

  it('全部 base manifest 成功（complete）时未命中语言不重拉 manifest（无多余请求）', async () => {
    const storage = await mkTemp('manifest-complete');
    const baseA = 'https://cdn-a.test/p1/grammars/';
    const baseB = 'https://cdn-b.test/p2/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${baseA}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${baseB}manifest.json`]: { body: manifestBody({ python: GRAMMARS.python }), contentType: 'application/json' }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [baseA, baseB],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(provider.ensureGrammar('nim')).rejects.toMatchObject({ reason: 'grammar-not-found' });
    await expect(provider.ensureGrammar('nim')).rejects.toMatchObject({ reason: 'grammar-not-found' });
    expect(calls.filter((u) => u.endsWith('manifest.json'))).toHaveLength(2);
  });

  it('wasm 下载失败 → download-failed 且不留半成品；修复后可重试', async () => {
    const storage = await mkTemp('wasm-fail');
    const base = 'https://cdn-a.test/p1/grammars/';
    const routes: Record<string, Route> = {
      [`${base}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${base}bash.wasm`]: { status: 500, body: '' },
      [`https://cdn-a.test/p1/queries/bash/highlights.scm`]: { body: 'x', contentType: 'text/plain' }
    };
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: makeFetch(routes).fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(provider.ensureGrammar('bash')).rejects.toMatchObject({ reason: 'download-failed' });
    expect(fs.existsSync(`${storage}/grammars-cache/v1/bash/bash.wasm`)).toBe(false);
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/bash/.complete`)).toBe(false);

    routes[`${base}bash.wasm`] = { body: new Uint8Array([7]) };
    const retryProvider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: makeFetch(routes).fetchImpl,
      fs: nodeRemoteFs()
    });
    const result = await retryProvider.ensureGrammar('bash');
    expect(result.entry.file).toBe('bash.wasm');
    expect(fs.existsSync(`${storage}/grammars-cache/v1/bash/bash.wasm`)).toBe(true);
  });

  it('queries 网络错 → 失败可重试（不写完成标记）', async () => {
    const storage = await mkTemp('queries-fail');
    const base = 'https://cdn-a.test/p1/grammars/';
    const routes: Record<string, Route> = {
      [`${base}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${base}bash.wasm`]: { body: new Uint8Array([1]) },
      [`https://cdn-a.test/p1/queries/bash/highlights.scm`]: { error: new Error('net down') }
    };
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: makeFetch(routes).fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(provider.ensureGrammar('bash')).rejects.toMatchObject({ reason: 'download-failed' });
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/bash/.complete`)).toBe(false);
    expect(fs.existsSync(`${storage}/grammars-cache/v1/bash/bash.wasm`)).toBe(true);
    routes['https://cdn-a.test/p1/queries/bash/highlights.scm'] = { body: 'x', contentType: 'text/plain' };
    const retry = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: makeFetch(routes).fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(retry.ensureGrammar('bash')).resolves.toMatchObject({ lang: 'bash' });
  });

  it('非法 manifest 条目（路径穿越/空 file）被拒', async () => {
    const storage = await mkTemp('bad-entry');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl } = makeFetch({
      [`${base}manifest.json`]: {
        body: manifestBody({
          evil: { file: '../evil.wasm' },
          empty: { file: '' },
          ok: { file: 'sub/evil.wasm' },
          bash: { file: 'bash.wasm' }
        }),
        contentType: 'application/json'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(provider.ensureGrammar('evil')).rejects.toMatchObject({
      reason: 'grammar-not-found'
    });
    await expect(provider.ensureGrammar('empty')).rejects.toMatchObject({
      reason: 'grammar-not-found'
    });
    await expect(provider.ensureGrammar('ok')).rejects.toMatchObject({
      reason: 'grammar-not-found'
    });
  });

  it('versionKey 隔离 + cleanup 删除其他版本目录（grammar 与 foreign 缓存）', async () => {
    const storage = await mkTemp('cleanup');
    const base = 'https://cdn-a.test/p1/grammars/';
    const routes: Record<string, Route> = {
      [`${base}manifest.json`]: { body: manifestBody({ bash: GRAMMARS.bash }), contentType: 'application/json' },
      [`${base}bash.wasm`]: { body: new Uint8Array([1]) },
      [`https://cdn-a.test/p1/queries/bash/highlights.scm`]: { body: 'x', contentType: 'text/plain' }
    };
    const v1 = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl: makeFetch(routes).fetchImpl,
      fs: nodeRemoteFs()
    });
    await v1.ensureGrammar('bash');
    // 造旧 foreign 版本目录
    fs.mkdirSync(`${storage}/foreign-assets-cache/v0/assets-data`, { recursive: true });
    fs.writeFileSync(`${storage}/foreign-assets-cache/v0/assets-data/.complete`, '{}');
    const v2 = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v2',
      fetchImpl: makeFetch(routes).fetchImpl,
      fs: nodeRemoteFs()
    });
    await v2.ensureGrammar('bash');
    expect(fs.existsSync(`${storage}/grammars-cache/v1`)).toBe(true);
    expect(fs.existsSync(`${storage}/grammars-cache/v2`)).toBe(true);
    const removed = await v2.cleanup('v2');
    expect(removed.some((p) => p.endsWith('/grammars-cache/v1'))).toBe(true);
    expect(removed.some((p) => p.endsWith('/foreign-assets-cache/v0'))).toBe(true);
    expect(fs.existsSync(`${storage}/grammars-cache/v1`)).toBe(false);
    expect(fs.existsSync(`${storage}/grammars-cache/v2`)).toBe(true);
    expect(fs.existsSync(`${storage}/foreign-assets-cache/v0`)).toBe(false);
  });

  it('queries 别名目录回退：CDN 只有 queries/protobuf 时 proto 下载成功并写 canonical 完成标记', async () => {
    const storage = await mkTemp('alias-query');
    const base = 'https://cdn-a.test/p1/grammars/';
    const routes: Record<string, Route> = {
      [`${base}manifest.json`]: {
        body: manifestBody({ proto: { file: 'proto.wasm' } }),
        contentType: 'application/json'
      },
      [`${base}proto.wasm`]: { body: new Uint8Array([1, 2, 3]) },
      'https://cdn-a.test/p1/queries/protobuf/highlights.scm': {
        body: '(identifier) @variable\n',
        contentType: 'text/plain'
      },
      'https://cdn-a.test/p1/queries/protobuf/injections.scm': {
        body: '',
        contentType: 'text/plain'
      },
      'https://cdn-a.test/p1/queries/protobuf/tags.scm': {
        body: '',
        contentType: 'text/plain'
      }
    };
    const first = makeFetch(routes);
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      queryDirAliases: { proto: ['protobuf'] },
      fetchImpl: first.fetchImpl,
      fs: nodeRemoteFs()
    });
    const result = await provider.ensureGrammar('proto');
    expect(result.lang).toBe('proto');
    expect(result.fromCache).toBe(false);
    expect(result.queriesBase).toBe(`${storage}/grammars-cache/v1/queries/`);
    expect(
      fs.existsSync(`${storage}/grammars-cache/v1/queries/protobuf/highlights.scm`)
    ).toBe(true);
    expect(
      fs.readFileSync(`${storage}/grammars-cache/v1/queries/protobuf/highlights.scm`, 'utf8')
    ).toContain('identifier');
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/proto/.complete`)).toBe(true);
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/proto/highlights.scm`)).toBe(false);

    const second = makeFetch(routes);
    const provider2 = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      queryDirAliases: { proto: ['protobuf'] },
      fetchImpl: second.fetchImpl,
      fs: nodeRemoteFs()
    });
    const cached = await provider2.ensureGrammar('proto');
    expect(cached.fromCache).toBe(true);
    expect(second.calls).toEqual([]);
  });

  it('候选不跨目录拼接：canonical 仅 highlights、别名有 injections 时只采 canonical 组', async () => {
    const storage = await mkTemp('alias-no-mix');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${base}manifest.json`]: {
        body: manifestBody({ proto: { file: 'proto.wasm' } }),
        contentType: 'application/json'
      },
      [`${base}proto.wasm`]: { body: new Uint8Array([1]) },
      'https://cdn-a.test/p1/queries/proto/highlights.scm': {
        body: '(canonical) @x\n',
        contentType: 'text/plain'
      },
      'https://cdn-a.test/p1/queries/protobuf/highlights.scm': {
        body: '(alias) @x\n',
        contentType: 'text/plain'
      },
      'https://cdn-a.test/p1/queries/protobuf/injections.scm': {
        body: '(alias_injections) @x\n',
        contentType: 'text/plain'
      },
      'https://cdn-a.test/p1/queries/protobuf/tags.scm': {
        body: '(alias_tags) @x\n',
        contentType: 'text/plain'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      queryDirAliases: { proto: ['protobuf'] },
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await provider.ensureGrammar('proto');
    const root = `${storage}/grammars-cache/v1/queries`;
    expect(fs.readFileSync(`${root}/proto/highlights.scm`, 'utf8')).toContain('canonical');
    expect(fs.existsSync(`${root}/proto/.complete`)).toBe(true);
    expect(fs.existsSync(`${root}/protobuf`)).toBe(false);
    expect(fs.existsSync(`${root}/proto/injections.scm`)).toBe(false);
    expect(calls.some((u) => u.includes('/queries/protobuf/'))).toBe(false);
  });

  it('inherits 父目录同样走别名候选', async () => {
    const storage = await mkTemp('alias-inherits');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${base}manifest.json`]: {
        body: manifestBody({ x: { file: 'x.wasm' } }),
        contentType: 'application/json'
      },
      [`${base}x.wasm`]: { body: new Uint8Array([1]) },
      'https://cdn-a.test/p1/queries/x/highlights.scm': {
        body: '; inherits: proto\n(x) @x\n',
        contentType: 'text/plain'
      },
      'https://cdn-a.test/p1/queries/protobuf/highlights.scm': {
        body: '(parent) @p\n',
        contentType: 'text/plain'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      queryDirAliases: { proto: ['protobuf'] },
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await provider.ensureGrammar('x');
    const root = `${storage}/grammars-cache/v1/queries`;
    expect(fs.readFileSync(`${root}/protobuf/highlights.scm`, 'utf8')).toContain('parent');
    expect(fs.existsSync(`${root}/proto`)).toBe(false);
    expect(fs.existsSync(`${root}/x/.complete`)).toBe(true);
    expect(calls).toContain('https://cdn-a.test/p1/queries/proto/highlights.scm');
    expect(calls).toContain('https://cdn-a.test/p1/queries/protobuf/highlights.scm');
  });

  it('inherits 链同时含 canonical 与别名命中同一目录时只下载一次（visited 记命中目录）', async () => {
    const storage = await mkTemp('alias-visited');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${base}manifest.json`]: {
        body: manifestBody({ x: { file: 'x.wasm' } }),
        contentType: 'application/json'
      },
      [`${base}x.wasm`]: { body: new Uint8Array([1]) },
      'https://cdn-a.test/p1/queries/x/highlights.scm': {
        body: '; inherits: proto, protobuf\n(x) @x\n',
        contentType: 'text/plain'
      },
      'https://cdn-a.test/p1/queries/protobuf/highlights.scm': {
        body: '(parent) @p\n',
        contentType: 'text/plain'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      queryDirAliases: { proto: ['protobuf'] },
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await provider.ensureGrammar('x');
    expect(calls.filter((u) => u === 'https://cdn-a.test/p1/queries/protobuf/highlights.scm')).toHaveLength(1);
    expect(calls.filter((u) => u.startsWith('https://cdn-a.test/p1/queries/protobuf/'))).toHaveLength(4);
  });

  it('非法别名目录条目（路径穿越/非法段）被过滤且从不请求，畸形形态安全忽略', async () => {
    const storage = await mkTemp('alias-invalid');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${base}manifest.json`]: {
        body: manifestBody({ proto: { file: 'proto.wasm' } }),
        contentType: 'application/json'
      },
      [`${base}proto.wasm`]: { body: new Uint8Array([1]) }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      queryDirAliases: {
        PROTO: ['../evil', 'proto/protobuf', '..', '.', 'bad dir', '', 'protobuf', 'PROTOBUF', 42, null],
        other: 'not-an-array'
      } as unknown as Record<string, string[]>,
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await provider.ensureGrammar('proto');
    // key 小写化 + 大小写去重：canonical 与 protobuf 各试一轮，PROTOBUF 不重复请求
    expect(calls.filter((u) => u.includes('/queries/proto/'))).toHaveLength(4);
    expect(calls.filter((u) => u.includes('/queries/protobuf/'))).toHaveLength(4);
    for (const url of calls) {
      expect(url).not.toContain('evil');
      expect(url).not.toContain('proto/protobuf');
      expect(url).not.toContain('bad');
      expect(url).not.toContain('/queries/PROTOBUF/');
      expect(url).not.toContain('/queries/./');
    }
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/proto/.complete`)).toBe(false);

    // 非对象别名表同样安全忽略
    const storage2 = await mkTemp('alias-malformed');
    const malformedProvider = createRemoteAssetProvider({
      globalStorageUri: storage2,
      cdnBases: [base],
      versionKey: 'v1',
      queryDirAliases: null as unknown as Record<string, string[]>,
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(malformedProvider.ensureGrammar('proto')).resolves.toMatchObject({ lang: 'proto' });
  });

  it('别名表 key 同样经 isSafeSegment 过滤（与值对称）', async () => {
    const storage = await mkTemp('alias-key-invalid');
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: ['https://cdn-a.test/p1/grammars/'],
      versionKey: 'v1',
      queryDirAliases: {
        '../evil': ['protobuf'],
        'bad key': ['evil'],
        'proto/': ['evil'],
        PROTO: ['protobuf', 'PROTOBUF']
      } as unknown as Record<string, string[]>,
      fetchImpl: makeFetch({}).fetchImpl,
      fs: nodeRemoteFs()
    });
    const normalized = (
      provider as unknown as { queryDirAliases: Record<string, string[]> }
    ).queryDirAliases;
    expect(Object.keys(normalized)).toEqual(['proto']);
    expect(normalized['proto']).toEqual(['protobuf']);
  });
});

describe('remote provider · 远端语言表 getLanguageTable（Task 10）', () => {
  it('getLanguageTable 输出合并语言表与 complete 标记', async () => {
    const storage = await mkTemp('lang-table');
    const baseA = 'https://cdn-a.test/p1/grammars/';
    const baseB = 'https://cdn-b.test/p2/grammars/';
    const { fetchImpl } = makeFetch({
      [`${baseA}manifest.json`]: {
        // 插入序非字典序：验证输出键排序
        body: manifestBody({
          rust: { file: 'rust.wasm' },
          python: { file: 'python.wasm', aliases: ['py'] }
        }),
        contentType: 'application/json'
      },
      [`${baseB}manifest.json`]: {
        body: manifestBody({ bash: { file: 'bash.wasm' } }),
        contentType: 'application/json'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [baseA, baseB],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    const table = await provider.getLanguageTable();
    expect(table).toEqual({
      languages: {
        bash: {},
        python: { aliases: ['py'] },
        rust: {}
      },
      complete: true
    });
    expect(Object.keys(table.languages)).toEqual(['bash', 'python', 'rust']);
    expect('aliases' in table.languages['rust']!).toBe(false);
  });

  it('getLanguageTable：按最终输出键（entry.lang 原大小写）排序', async () => {
    const storage = await mkTemp('lang-table-case');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl } = makeFetch({
      [`${base}manifest.json`]: {
        // 插入序与大小写排序均与旧「小写 byLang 键排序」结果相反
        body: manifestBody({
          bash: { file: 'bash.wasm' },
          Rust: { file: 'rust.wasm' }
        }),
        contentType: 'application/json'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    const table = await provider.getLanguageTable();
    expect(Object.keys(table.languages)).toEqual(['Rust', 'bash']);
  });

  it('getLanguageTable：manifest 键 __proto__ 保持为自有数据属性（不触发原型 setter、不污染原型）', async () => {
    const storage = await mkTemp('lang-table-proto-key');
    const base = 'https://cdn-a.test/p1/grammars/';
    const { fetchImpl } = makeFetch({
      [`${base}manifest.json`]: {
        body: manifestBody({ ['__proto__']: { file: 'proto.wasm' }, rust: { file: 'rust.wasm' } }),
        contentType: 'application/json'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    const table = await provider.getLanguageTable();
    expect(Object.prototype.hasOwnProperty.call(table.languages, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(table.languages)).toBe(Object.prototype);
    expect(table.languages['__proto__']).toEqual({});
    expect(Object.keys(table.languages)).toEqual(['__proto__', 'rust']);
    expect(({} as Record<string, unknown>).aliases).toBeUndefined();
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it('getLanguageTable：单 base manifest 404 → 另一 base 的表 + complete=false', async () => {
    const storage = await mkTemp('lang-table-partial');
    const baseA = 'https://cdn-a.test/p1/grammars/';
    const baseB = 'https://cdn-b.test/p2/grammars/';
    const { fetchImpl } = makeFetch({
      // baseA 无路由 → 404；baseB 正常
      [`${baseB}manifest.json`]: {
        body: manifestBody({
          python: { file: 'python.wasm', aliases: ['py'] },
          rust: { file: 'rust.wasm' }
        }),
        contentType: 'application/json'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [baseA, baseB],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await expect(provider.getLanguageTable()).resolves.toEqual({
      languages: {
        python: { aliases: ['py'] },
        rust: {}
      },
      complete: false
    });
  });
});

describe('remote provider · foreign 资产按需下载', () => {
  const pkgBase = 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.4.2/viewer/';
  const tarballUrl = 'https://registry.npmjs.org/@file-viewer/assets-data/-/assets-data-3.4.2.tgz';

  it('下载 tarball 并仅解出 viewer/** 到版本化缓存，二次命中不再请求', async () => {
    const storage = await mkTemp('foreign');
    const tar = makeTar([
      { path: 'package/package.json', content: '{"name":"@file-viewer/assets-data"}' },
      { path: 'package/viewer/wasm/data/sql-wasm.wasm', content: new Uint8Array([4, 5, 6]) },
      { path: 'package/viewer/file-viewer-asset-pack.json', content: '{}' },
      { path: 'package/README.md', content: 'readme' }
    ]);
    const { fetchImpl, calls } = makeFetch({ [tarballUrl]: { body: tar } });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: { 'assets-data': pkgBase },
      fetchImpl,
      gunzipImpl: async (data) => data,
      fs: nodeRemoteFs()
    });
    const result = await provider.ensureForeignAssets('assets-data');
    expect(result.base).toBe(`${storage}/foreign-assets-cache/v1/assets-data/`);
    expect(calls).toEqual([tarballUrl]);
    expect(fs.existsSync(`${storage}/foreign-assets-cache/v1/assets-data/wasm/data/sql-wasm.wasm`)).toBe(true);
    expect(fs.existsSync(`${storage}/foreign-assets-cache/v1/assets-data/package.json`)).toBe(false);
    expect(fs.existsSync(`${storage}/foreign-assets-cache/v1/assets-data/.complete`)).toBe(true);

    const before = calls.length;
    const again = await provider.ensureForeignAssets('assets-data');
    expect(again.base).toBe(result.base);
    expect(calls.length).toBe(before);

    // 新 provider 实例同样命中磁盘缓存
    const secondFetch = makeFetch({ [tarballUrl]: { body: tar } });
    const provider2 = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: { 'assets-data': pkgBase },
      fetchImpl: secondFetch.fetchImpl,
      gunzipImpl: async (data) => data,
      fs: nodeRemoteFs()
    });
    await provider2.ensureForeignAssets('assets-data');
    expect(secondFetch.calls).toEqual([]);
  });

  it('默认 gunzip 可解真实 gzip 流', async () => {
    const storage = await mkTemp('foreign-gzip');
    const tar = makeTar([{ path: 'package/viewer/a.txt', content: 'hello' }]);
    const gz = new Uint8Array(zlib.gzipSync(tar));
    const { fetchImpl } = makeFetch({ [tarballUrl]: { body: gz } });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: { 'assets-data': pkgBase },
      fetchImpl,
      fs: nodeRemoteFs()
    });
    await provider.ensureForeignAssets('assets-data');
    expect(fs.readFileSync(`${storage}/foreign-assets-cache/v1/assets-data/a.txt`, 'utf8')).toBe('hello');
  });

  it('失败面：非法包名 / HTTP 失败 / 空包/损坏 tar 各有稳定 reason', async () => {
    const storage = await mkTemp('foreign-fail');
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: { 'assets-data': pkgBase },
      fetchImpl: makeFetch({ [tarballUrl]: { status: 503, body: '' } }).fetchImpl,
      gunzipImpl: async (data) => data,
      fs: nodeRemoteFs()
    });
    await expect(provider.ensureForeignAssets('../evil')).rejects.toMatchObject({
      reason: 'foreign-package-unsupported'
    });
    await expect(provider.ensureForeignAssets('assets-data')).rejects.toMatchObject({
      reason: 'foreign-download-failed'
    });

    const emptyTar = makeTar([{ path: 'package/package.json', content: '{}' }]);
    const emptyProvider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v2',
      foreignBaseUrls: { 'assets-data': pkgBase },
      fetchImpl: makeFetch({ [tarballUrl]: { body: emptyTar } }).fetchImpl,
      gunzipImpl: async (data) => data,
      fs: nodeRemoteFs()
    });
    await expect(emptyProvider.ensureForeignAssets('assets-data')).rejects.toMatchObject({
      reason: 'foreign-extract-failed'
    });

    const badGunzip = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v3',
      foreignBaseUrls: { 'assets-data': pkgBase },
      fetchImpl: makeFetch({ [tarballUrl]: { body: new Uint8Array([1, 2, 3]) } }).fetchImpl,
      gunzipImpl: async () => {
        throw new Error('bad gzip');
      },
      fs: nodeRemoteFs()
    });
    await expect(badGunzip.ensureForeignAssets('assets-data')).rejects.toMatchObject({
      reason: 'foreign-extract-failed'
    });
  });
});

describe('remote provider · 纯函数辅助', () => {
  it('deriveQueriesBase：从 grammars/ 基址推导 sibling queries/ 基址', () => {
    expect(deriveQueriesBase('https://cdn.test/p1@1.0.0/grammars')).toBe(
      'https://cdn.test/p1@1.0.0/queries/'
    );
    expect(deriveQueriesBase('https://cdn.test/p1@1.0.0/grammars/')).toBe(
      'https://cdn.test/p1@1.0.0/queries/'
    );
    expect(deriveQueriesBase('https://cdn.test/assets/')).toBe('https://cdn.test/assets/queries/');
  });

  it('extractTarEntries 支持 GNU longname 与 PAX path 覆盖', () => {
    const tar = makeTar([{ path: 'package/viewer/x.txt', content: 'abc' }]);
    const entries = extractTarEntries(tar);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.path).toBe('package/viewer/x.txt');
    expect(new TextDecoder().decode(entries[0]!.data)).toBe('abc');

    const header = (name: string, size: number, type: string): Uint8Array =>
      makeTarHeader({ name, size, type });
    const pad = (data: Uint8Array): Uint8Array => {
      const rem = data.length % 512;
      return rem === 0 ? data : new Uint8Array([...data, ...new Uint8Array(512 - rem)]);
    };
    const enc = (t: string): Uint8Array => new TextEncoder().encode(t);

    // GNU longname：L 头携带下一文件的长路径
    const longPath = 'package/viewer/very-long-name.txt';
    const lData = enc(`${longPath}\0`);
    const body = enc('long');
    const gnuTar = new Uint8Array([
      ...header('././@LongLink', lData.length, 'L'),
      ...pad(lData),
      ...header('truncated', body.length, '0'),
      ...pad(body),
      ...new Uint8Array(1024)
    ]);
    expect(extractTarEntries(gnuTar).map((e) => e.path)).toEqual([longPath]);

    // PAX path 覆盖
    const paxPath = 'package/viewer/pax-real.txt';
    const payload = `path=${paxPath}\n`;
    let paxRecord = '';
    for (let digits = 1; digits < 5; digits++) {
      const len = digits + 1 + payload.length;
      if (String(len).length === digits) {
        paxRecord = `${len} ${payload}`;
        break;
      }
    }
    const paxData = enc(paxRecord);
    const paxBody = enc('pax!');
    const paxTar = new Uint8Array([
      ...header('PaxHeaders/x', paxData.length, 'x'),
      ...pad(paxData),
      ...header('package/viewer/ignored.txt', paxBody.length, '0'),
      ...pad(paxBody),
      ...new Uint8Array(1024)
    ]);
    expect(extractTarEntries(paxTar).map((e) => e.path)).toEqual([paxPath]);
  });

  it('extractTarEntries 校验头校验和：篡改头字节拒绝解析', () => {
    const tar = makeTar([{ path: 'package/viewer/a.txt', content: 'hi' }]);
    const corrupted = tar.slice();
    corrupted[0] = (corrupted[0] ?? 0) ^ 0xff;
    expect(() => extractTarEntries(corrupted)).toThrow(/checksum/);
  });

  it('extractTarEntries PAX 记录按字节长度解析（非 ASCII 路径不错切）', () => {
    const paxPath = 'package/viewer/目录/文件.txt';
    const payloadBytes = new TextEncoder().encode(`path=${paxPath}\n`);
    let recordLen = payloadBytes.length + 2;
    for (let digits = 1; digits < 6; digits++) {
      recordLen = digits + 1 + payloadBytes.length;
      if (String(recordLen).length === digits) break;
    }
    const prefix = new TextEncoder().encode(`${recordLen} `);
    const paxData = new Uint8Array(prefix.length + payloadBytes.length);
    paxData.set(prefix, 0);
    paxData.set(payloadBytes, prefix.length);
    const body = new TextEncoder().encode('pax!');
    const pad = (data: Uint8Array): Uint8Array => {
      const rem = data.length % 512;
      return rem === 0 ? data : new Uint8Array([...data, ...new Uint8Array(512 - rem)]);
    };
    const paxTar = new Uint8Array([
      ...makeTarHeader({ name: 'PaxHeaders/x', size: paxData.length, type: 'x' }),
      ...pad(paxData),
      ...makeTarHeader({ name: 'package/viewer/ignored.txt', size: body.length }),
      ...pad(body),
      ...new Uint8Array(1024)
    ]);
    expect(extractTarEntries(paxTar).map((e) => e.path)).toEqual([paxPath]);
  });

  it('remoteAssetErrorReason 透出类型化 reason', () => {
    expect(remoteAssetErrorReason(new RemoteAssetError('manifest-unavailable'))).toBe(
      'manifest-unavailable'
    );
    expect(remoteAssetErrorReason(new Error('plain error'))).toBe('plain error');
  });
});

describe('remote config · 构建期注入解析与在线策略', () => {
  it('VV_VSCODE_CDN_BASES 多基拆分（| / 逗号 / 空白）+ VV_VSCODE_VERSION', () => {
    expect(parseCdnBases('https://a/x/grammars/ | https://b/y/grammars/\nhttps://c/z/grammars/')).toEqual([
      'https://a/x/grammars/',
      'https://b/y/grammars/',
      'https://c/z/grammars/'
    ]);
    const config = resolveRemoteAssetConfig({
      VV_VSCODE_CDN_BASES: 'https://a/x/grammars/|https://b/y/grammars/',
      VV_VSCODE_VERSION: '0.1.5'
    });
    expect(config.variant).toBe('online');
    expect(config.cdnBases).toEqual(['https://a/x/grammars/', 'https://b/y/grammars/']);
    expect(config.versionKey).toBe('0.1.5');
    expect(config.foreignBaseUrls['assets-standard']).toBe(
      'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/viewer/'
    );
    expect(Object.keys(config.foreignBaseUrls)).toHaveLength(10);
  });

  it('offline 变体与缺省值', () => {
    expect(resolveRemoteAssetConfig({ VV_VSCODE_VARIANT: 'offline' })).toMatchObject({
      variant: 'offline',
      cdnBases: [],
      versionKey: 'dev'
    });
    expect(resolveRemoteAssetConfig({ VV_VSCODE_VARIANT: 'offline' }).queryDirAliases).toEqual({});
    expect(normalizeVscodeVariant('OFFLINE')).toBe('offline');
    expect(normalizeVscodeVariant(undefined)).toBe('online');
    expect(resolveBuildVariant({ VV_VSCODE_VARIANT: 'offline' })).toBe('offline');
    expect(resolveBuildVariant({})).toBe('online');
  });

  it('queryDirAliases：第二参数规范化（key 小写 + 过滤非字符串/空值），缺省为 {}', () => {
    expect(resolveRemoteAssetConfig({}).queryDirAliases).toEqual({});
    expect(resolveRemoteAssetConfig({}, { proto: ['protobuf'] }).queryDirAliases).toEqual({
      proto: ['protobuf']
    });
    expect(
      resolveRemoteAssetConfig({}, { Proto: ['protobuf', '', 42] }).queryDirAliases
    ).toEqual({ proto: ['protobuf'] });
    expect(
      resolveRemoteAssetConfig({ VV_VSCODE_VARIANT: 'offline' }, { Proto: ['protobuf'] })
        .queryDirAliases
    ).toEqual({ proto: ['protobuf'] });
  });

  it('queryDirAliases：大小写异形 key 合并去重排序；原型键不崩溃；显式 null 兜底', () => {
    const merged = resolveRemoteAssetConfig(
      {},
      { Proto: ['beta', 'alpha', ''], proto: ['alpha', 'gamma', 42] }
    ).queryDirAliases;
    expect(merged).toEqual({ proto: ['alpha', 'beta', 'gamma'] });

    const protoKeys = JSON.parse(
      '{"__proto__":["old"],"constructor":["ctor"],"toString":["str"]}'
    ) as Record<string, unknown>;
    let resolved: ReturnType<typeof resolveRemoteAssetConfig> | undefined;
    expect(() => {
      resolved = resolveRemoteAssetConfig({}, protoKeys);
    }).not.toThrow();
    const aliases = resolved!.queryDirAliases!;
    expect(Object.keys(aliases).sort()).toEqual(['__proto__', 'constructor', 'tostring']);
    expect(aliases['__proto__']).toEqual(['old']);
    expect(aliases['constructor']).toEqual(['ctor']);
    expect(aliases['tostring']).toEqual(['str']);

    expect(
      resolveRemoteAssetConfig({}, null as unknown as Record<string, unknown>).queryDirAliases
    ).toEqual({});
    expect(
      resolveRemoteAssetConfig({}, [] as unknown as Record<string, unknown>).queryDirAliases
    ).toEqual({});
  });

  it('webview 策略：可注入覆盖；离线（offline）不启用远程请求', () => {
    expect(getRemoteAssetPolicy()).toBe('online');
    expect(isRemoteAssetsEnabled()).toBe(true);
    setRemoteAssetPolicy('offline');
    expect(getRemoteAssetPolicy()).toBe('offline');
    expect(isRemoteAssetsEnabled()).toBe(false);
    setRemoteAssetPolicy('online');
    expect(isRemoteAssetsEnabled()).toBe(true);
  });
});

function makeAssets(grammars: AssetUris['grammars'] = {}): AssetUris {
  return {
    grammarsBase: 'https://webview/assets/grammars/',
    queriesBase: 'https://webview/assets/queries/',
    runtimeDir: 'https://webview/assets/',
    grammars,
    binaryWorkerUrl: 'https://webview/binary-worker.js',
    pdfWorkerModernUrl: 'https://webview/pdf/pdf.worker.min.mjs',
    pdfWorkerLegacyUrl: 'https://webview/pdf/pdf.worker.legacy.min.mjs',
    fontsBase: 'https://webview/fonts/',
    katexCssUrl: 'https://webview/katex.min.css',
    katexExportCssUrl: 'https://webview/katex.export.css',
    themesUrl: 'https://webview/assets/themes.json',
    highlightWorkerSourceUrl: 'https://webview/highlight-worker.js',
    libarchiveWorkerUrl: 'https://webview/assets/libarchive/worker-bundle.js',
    foreignAssetsBase: null
  };
}

describe('GrammarEnsurer · 缺失语言按需 ensure 与去重', () => {
  it('缺失语言发 ensure；在飞去重；ready 后更新表与 queriesBases 并通知重高亮', async () => {
    const assets = makeAssets({});
    let resolveBridge!: (value: GrammarEnsureResult) => void;
    const bridge = {
      ensureGrammar: vi.fn(
        () =>
          new Promise<GrammarEnsureResult>((resolve) => {
            resolveBridge = resolve;
          })
      )
    };
    const onGrammarReady = vi.fn();
    const ensurer = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge,
      remoteEnabled: true,
      onGrammarReady
    });
    const p1 = ensurer.ensure('python');
    const p2 = ensurer.ensure('Python');
    expect(bridge.ensureGrammar).toHaveBeenCalledTimes(1);
    expect(ensurer.isPending('python')).toBe(true);
    const entry: GrammarAssetEntry = {
      file: 'python.wasm',
      aliases: ['py'],
      base: 'https://webview/storage/grammars-cache/v1/python/'
    };
    resolveBridge({
      ok: true,
      lang: 'python',
      entry,
      grammarsBase: 'https://webview/storage/grammars-cache/v1/',
      queriesBase: 'https://webview/storage/grammars-cache/v1/queries/'
    });
    await expect(p1).resolves.toBe(true);
    await expect(p2).resolves.toBe(true);
    expect(assets.grammars['python']).toEqual(entry);
    expect(assets.queriesBases?.['python']).toBe(
      'https://webview/storage/grammars-cache/v1/queries/'
    );
    expect(onGrammarReady).toHaveBeenCalledTimes(1);
    // 已就绪不再发请求
    await expect(ensurer.ensure('python')).resolves.toBe(true);
    expect(bridge.ensureGrammar).toHaveBeenCalledTimes(1);
  });

  it('失败 → hljs 回退且同语言不重复请求；reset 后可重试', async () => {
    const assets = makeAssets({});
    const bridge = {
      ensureGrammar: vi.fn(async () => ({ ok: false as const, reason: 'grammar-not-found' }))
    };
    const onFailure = vi.fn();
    const onGrammarReady = vi.fn();
    const ensurer = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge,
      remoteEnabled: true,
      onGrammarReady,
      onFailure
    });
    await expect(ensurer.ensure('nim')).resolves.toBe(false);
    await expect(ensurer.ensure('nim')).resolves.toBe(false);
    expect(bridge.ensureGrammar).toHaveBeenCalledTimes(1);
    expect(onFailure).toHaveBeenCalledWith('nim', 'grammar-not-found');
    expect(onGrammarReady).not.toHaveBeenCalled();
    ensurer.reset();
    await expect(ensurer.ensure('nim')).resolves.toBe(false);
    expect(bridge.ensureGrammar).toHaveBeenCalledTimes(2);
  });

  it('离线策略 / 非 tree-sitter 引擎不发 ensure', async () => {
    const assets = makeAssets({});
    const bridge = {
      ensureGrammar: vi.fn(async () => ({ ok: false as const, reason: 'should-not-call' }))
    };
    const offline = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge,
      remoteEnabled: false,
      onGrammarReady: vi.fn()
    });
    await expect(offline.ensure('python')).resolves.toBe(false);
    const hljs = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS, highlightEngine: 'hljs' }),
      bridge,
      remoteEnabled: true,
      onGrammarReady: vi.fn()
    });
    await expect(hljs.ensure('python')).resolves.toBe(false);
    expect(bridge.ensureGrammar).not.toHaveBeenCalled();
  });

  it('设置覆盖优先：热切到 tree-sitter 时传入 next settings 立即发 ensure（不被旧 settings 拦下）', async () => {
    const assets = makeAssets({});
    const entry: GrammarAssetEntry = {
      file: 'python.wasm',
      base: 'https://webview/storage/grammars-cache/v1/python/'
    };
    const bridge = {
      ensureGrammar: vi.fn(async () => ({
        ok: true as const,
        lang: 'python',
        entry,
        grammarsBase: 'https://webview/storage/grammars-cache/v1/',
        queriesBase: 'https://webview/storage/grammars-cache/v1/queries/'
      }))
    };
    const ensurer = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS, highlightEngine: 'hljs' }),
      bridge,
      remoteEnabled: true,
      onGrammarReady: vi.fn()
    });
    await expect(
      ensurer.ensure('python', { ...DEFAULT_WEBVIEW_SETTINGS, highlightEngine: 'tree-sitter' })
    ).resolves.toBe(true);
    expect(bridge.ensureGrammar).toHaveBeenCalledWith('python');
  });

  it('本地已有 grammar（别名命中）不发 ensure', async () => {
    const assets = makeAssets({ bash: { file: 'bash.wasm', aliases: ['sh'] } });
    const bridge = {
      ensureGrammar: vi.fn(async () => ({ ok: false as const, reason: 'no' }))
    };
    const ensurer = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge,
      remoteEnabled: true,
      onGrammarReady: vi.fn()
    });
    await expect(ensurer.ensure('sh')).resolves.toBe(true);
    expect(bridge.ensureGrammar).not.toHaveBeenCalled();
  });

  it('远端表完整且缺该语言：不发 ensure、返回 false、无失败回调', async () => {
    const assets = makeAssets({});
    const bridge = {
      ensureGrammar: vi.fn(async () => ({ ok: false as const, reason: 'should-not-call' }))
    };
    const onFailure = vi.fn();
    const table: RemoteLanguageTable = { languages: { python: {} }, complete: true };
    const ensurer = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge,
      remoteEnabled: true,
      onFailure,
      getRemoteTable: () => table
    });
    await expect(ensurer.ensure('cobol')).resolves.toBe(false);
    expect(bridge.ensureGrammar).not.toHaveBeenCalled();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('远端表完整但为空（{languages:{}, complete:true}）：抑制 ensure、返回 false、无桥调用', async () => {
    const bridge = {
      ensureGrammar: vi.fn(async () => ({ ok: false as const, reason: 'should-not-call' }))
    };
    const onFailure = vi.fn();
    const table: RemoteLanguageTable = { languages: {}, complete: true };
    const ensurer = new GrammarEnsurer({
      assets: makeAssets({}),
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge,
      remoteEnabled: true,
      onFailure,
      getRemoteTable: () => table
    });
    await expect(ensurer.ensure('python')).resolves.toBe(false);
    expect(bridge.ensureGrammar).not.toHaveBeenCalled();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('远端表命中别名：正常发 ensure', async () => {
    const assets = makeAssets({});
    const entry: GrammarAssetEntry = {
      file: 'python.wasm',
      aliases: ['py'],
      base: 'https://webview/storage/grammars-cache/v1/python/'
    };
    const bridge = {
      ensureGrammar: vi.fn(async () => ({
        ok: true as const,
        lang: 'python',
        entry,
        grammarsBase: 'https://webview/storage/grammars-cache/v1/',
        queriesBase: 'https://webview/storage/grammars-cache/v1/queries/'
      }))
    };
    const table: RemoteLanguageTable = {
      languages: { python: { aliases: ['py'] } },
      complete: true
    };
    const ensurer = new GrammarEnsurer({
      assets,
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge,
      remoteEnabled: true,
      onGrammarReady: vi.fn(),
      getRemoteTable: () => table
    });
    await expect(ensurer.ensure('py')).resolves.toBe(true);
    expect(bridge.ensureGrammar).toHaveBeenCalledWith('py');
  });

  it('远端表残缺（complete:false）或无表：保持按需 ensure', async () => {
    const entry: GrammarAssetEntry = {
      file: 'cobol.wasm',
      base: 'https://webview/storage/grammars-cache/v1/cobol/'
    };
    const makeBridge = () => ({
      ensureGrammar: vi.fn(async () => ({
        ok: true as const,
        lang: 'cobol',
        entry,
        grammarsBase: 'https://webview/storage/grammars-cache/v1/',
        queriesBase: 'https://webview/storage/grammars-cache/v1/queries/'
      }))
    });
    const partial: RemoteLanguageTable = { languages: { python: {} }, complete: false };
    const partialBridge = makeBridge();
    const partialEnsurer = new GrammarEnsurer({
      assets: makeAssets({}),
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge: partialBridge,
      remoteEnabled: true,
      onGrammarReady: vi.fn(),
      getRemoteTable: () => partial
    });
    await expect(partialEnsurer.ensure('cobol')).resolves.toBe(true);
    expect(partialBridge.ensureGrammar).toHaveBeenCalledTimes(1);

    const noTableBridge = makeBridge();
    const noTableEnsurer = new GrammarEnsurer({
      assets: makeAssets({}),
      getSettings: () => ({ ...DEFAULT_WEBVIEW_SETTINGS }),
      bridge: noTableBridge,
      remoteEnabled: true,
      onGrammarReady: vi.fn(),
      getRemoteTable: () => null
    });
    await expect(noTableEnsurer.ensure('cobol')).resolves.toBe(true);
    expect(noTableBridge.ensureGrammar).toHaveBeenCalledTimes(1);
  });

  it('remoteTableHasLanguage 大小写不敏感、trim 后匹配规范名与别名', () => {
    const table: RemoteLanguageTable = {
      languages: { python: { aliases: [' py '] }, rust: {} },
      complete: true
    };
    expect(remoteTableHasLanguage(table, 'python')).toBe(true);
    expect(remoteTableHasLanguage(table, 'Python')).toBe(true);
    expect(remoteTableHasLanguage(table, 'PY')).toBe(true);
    expect(remoteTableHasLanguage(table, ' py ')).toBe(true);
    expect(remoteTableHasLanguage(table, 'RUSt')).toBe(true);
    expect(remoteTableHasLanguage(table, 'cobol')).toBe(false);
    expect(remoteTableHasLanguage(table, '')).toBe(false);
  });
});

describe('assets · collectGrammarCandidates', () => {
  const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

  it('markdown 文档提取围栏语言并过滤本地已有语言', () => {
    const doc = {
      name: 'a.md',
      languageId: 'markdown',
      bytes: enc('# T\n\n```python\nprint(1)\n```\n\n~~~rust\nfn main(){}\n~~~\n\n```bash\nls\n```\n')
    };
    const table = { bash: { file: 'bash.wasm' } };
    expect(collectGrammarCandidates(doc, table)).toEqual(['python', 'rust']);
  });

  it('代码文件按 languageId 收集；plaintext/markdown 不收集', () => {
    expect(
      collectGrammarCandidates(
        { name: 'a.py', languageId: 'python', bytes: enc('print(1)') },
        {}
      )
    ).toEqual(['python']);
    expect(
      collectGrammarCandidates(
        { name: 'a.txt', languageId: 'plaintext', bytes: enc('hello') },
        {}
      )
    ).toEqual([]);
  });

  it('二进制/超大文档不扫围栏；重复语言去重；围栏 info 形态归一', () => {
    expect(
      collectGrammarCandidates(
        { name: 'bin', languageId: undefined, bytes: new Uint8Array([0, 1, 2, 0]) },
        {}
      )
    ).toEqual([]);
    expect(
      collectGrammarCandidates(
        {
          name: 'a.md',
          languageId: 'markdown',
          bytes: enc('```{.python title="x"}\n```\n```python\n```\n')
        },
        {}
      )
    ).toEqual(['python']);
  });
});

describe('HostBridge · 在线资产 ensure id 配对（Task 12）', () => {
  it('ensureGrammar / ensureForeignAssets 发消息并按 id 解析 ready/failed', async () => {
    const posted: Record<string, unknown>[] = [];
    const bridge = new HostBridge({ api: { postMessage: (m) => posted.push(m as Record<string, unknown>) } });
    const g1 = bridge.ensureGrammar('python');
    const g2 = bridge.ensureGrammar('nim');
    const f1 = bridge.ensureForeignAssets('assets-data');
    expect(posted[0]).toMatchObject({ kind: 'ensure-grammar', lang: 'python' });
    expect(posted[1]).toMatchObject({ kind: 'ensure-grammar', lang: 'nim' });
    expect(posted[2]).toMatchObject({ kind: 'ensure-foreign-assets', package: 'assets-data' });
    const id0 = posted[0]!.id as number;
    const id1 = posted[1]!.id as number;
    const id2 = posted[2]!.id as number;
    expect(new Set([id0, id1, id2]).size).toBe(3);

    const entry = { file: 'python.wasm', aliases: ['py'], base: 'https://webview/cache/python/' };
    bridge.handleMessage({
      kind: 'grammar-ready',
      id: id0,
      lang: 'python',
      entry,
      grammarsBase: 'https://webview/cache/',
      queriesBase: 'https://webview/cache/queries/'
    });
    bridge.handleMessage({ kind: 'grammar-failed', id: id1, lang: 'nim', reason: 'grammar-not-found' });
    bridge.handleMessage({
      kind: 'foreign-assets-ready',
      id: id2,
      package: 'assets-data',
      base: 'https://webview/cache/assets-data/'
    });
    await expect(g1).resolves.toEqual({
      ok: true,
      lang: 'python',
      entry,
      grammarsBase: 'https://webview/cache/',
      queriesBase: 'https://webview/cache/queries/'
    });
    await expect(g2).resolves.toEqual({ ok: false, reason: 'grammar-not-found' });
    await expect(f1).resolves.toEqual({
      ok: true,
      package: 'assets-data',
      base: 'https://webview/cache/assets-data/'
    });

    const f2 = bridge.ensureForeignAssets('assets-data');
    const id3 = posted[3]!.id as number;
    bridge.handleMessage({
      kind: 'foreign-assets-failed',
      id: id3,
      package: 'assets-data',
      reason: 'foreign-download-failed'
    });
    await expect(f2).resolves.toEqual({ ok: false, reason: 'foreign-download-failed' });
  });

  it('foreign ensure 超时 → ok:false timeout 且清理 pending（迟到回执忽略）', async () => {
    const posted: Record<string, unknown>[] = [];
    const bridge = new HostBridge({
      api: { postMessage: (m) => posted.push(m as Record<string, unknown>) }
    });
    const result = await bridge.ensureForeignAssets('assets-data', 10);
    expect(result).toEqual({ ok: false, reason: 'timeout' });
    const id = posted[0]!.id as number;
    // 迟到回执不抛错（pending 已清理）
    bridge.handleMessage({
      kind: 'foreign-assets-ready',
      id,
      package: 'assets-data',
      base: 'https://webview/cache/assets-data/'
    });
  });

  it('foreign 缓存可被 getCachedForeignBases 枚举（宿主 init 预填 per-package base）', async () => {
    const storage = await mkTemp('foreign-list');
    const tar = makeTar([{ path: 'package/viewer/a.txt', content: 'hello' }]);
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: { 'assets-data': 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.4.2/viewer/' },
      fetchImpl: makeFetch({
        'https://registry.npmjs.org/@file-viewer/assets-data/-/assets-data-3.4.2.tgz': { body: tar }
      }).fetchImpl,
      gunzipImpl: async (data) => data,
      fs: nodeRemoteFs()
    });
    expect(await provider.getCachedForeignBases()).toEqual({});
    await provider.ensureForeignAssets('assets-data');
    expect(await provider.getCachedForeignBases()).toEqual({
      'assets-data': `${storage}/foreign-assets-cache/v1/assets-data/`
    });
  });
});

describe('assets · VSCode languageId / 扩展名归一（Task 12 fix）', () => {
  const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
  const bytes = enc('hello');

  it('常见异构 languageId 与扩展名映射（shellscript/typescriptreact/javascriptreact/bat/makefile/objective-c*）', () => {
    const cand = (name: string, languageId?: string): string[] =>
      collectGrammarCandidates({ name, languageId, bytes }, {});
    expect(cand('a.sh', 'shellscript')).toEqual(['bash']);
    expect(cand('a.tsx', 'typescriptreact')).toEqual(['tsx']);
    expect(cand('a.jsx', 'javascriptreact')).toEqual(['javascript']);
    expect(cand('a.bat', 'bat')).toEqual(['batch']);
    expect(cand('Makefile', 'makefile')).toEqual(['make']);
    expect(cand('a.mm', 'objective-cpp')).toEqual(['cpp']);
    expect(cand('a.m', 'objective-c')).toEqual(['c']);
    expect(cand('a.py', 'python')).toEqual(['python']);
    expect(cand('a.d.ts', 'typescript')).toEqual(['typescript']);
    expect(cand('a.txt', 'plaintext')).toEqual([]);
    expect(cand('CMakeLists.txt', undefined)).toEqual(['cmake']);
    // 扩展名与 Objective-C 冲突的 matlab/metamath 由 languageId 显式映射保住
    expect(cand('a.m', 'matlab')).toEqual(['matlab']);
    expect(cand('a.mm', 'metamath')).toEqual(['metamath']);
    // 仅无效映射（无 coffee/handlebars grammar）已移除
    expect(VSCODE_LANGUAGE_ID_GRAMMAR['coffeescript']).toBeUndefined();
    expect(VSCODE_LANGUAGE_ID_GRAMMAR['handlebars']).toBeUndefined();
  });

  it('大文件 languageId 缺失时按文件名扩展名兜底；未知语言透传；本地已有语言过滤', () => {
    const big = new Uint8Array(2 * 1024 * 1024).fill(0x61);
    expect(
      collectGrammarCandidates({ name: 'big.py', languageId: undefined, bytes: big }, {})
    ).toEqual(['python']);
    // 大文件 languageId 缺失：.m/.mm 经 detectLanguage 归属 matlab/metamath（清单真实 grammar）
    expect(
      collectGrammarCandidates({ name: 'big.m', languageId: undefined, bytes: big }, {})
    ).toEqual(['matlab']);
    expect(
      collectGrammarCandidates({ name: 'big.mm', languageId: undefined, bytes: big }, {})
    ).toEqual(['metamath']);
    expect(
      collectGrammarCandidates({ name: 'a.unknownext', languageId: 'unknown-lang', bytes }, {})
    ).toEqual(['unknown-lang']);
    expect(
      collectGrammarCandidates(
        { name: 'a.tsx', languageId: 'typescriptreact', bytes },
        { tsx: { file: 'tsx.wasm' } }
      )
    ).toEqual([]);
    expect(collectGrammarCandidates({ name: 'a.unknown', languageId: undefined, bytes }, {})).toEqual(
      []
    );
  });
});

describe('remote provider · 多 base 父查询搜索与 Windows 路径消毒（Task 12 fix）', () => {
  it('拆分 CDN 布局：主包仅含语言 queries，inherits 父目录 ecma/_javascript 从另一子包 base 搜索下载', async () => {
    const storage = await mkTemp('split-inherits');
    const base1 = 'https://cdn.test/p1/grammars/';
    const base2 = 'https://cdn.test/p2/grammars/';
    const { fetchImpl, calls } = makeFetch({
      [`${base1}manifest.json`]: {
        body: manifestBody({ javascript: { file: 'javascript.wasm', aliases: ['js'] } }),
        contentType: 'application/json'
      },
      [`${base2}manifest.json`]: {
        body: manifestBody({ python: { file: 'python.wasm' } }),
        contentType: 'application/json'
      },
      [`${base1}javascript.wasm`]: { body: new Uint8Array([1, 2, 3]) },
      [`https://cdn.test/p1/queries/javascript/highlights.scm`]: {
        body: '; inherits: ecma, _javascript\n(identifier) @variable\n',
        contentType: 'text/plain'
      },
      [`https://cdn.test/p1/queries/javascript/injections.scm`]: {
        body: '',
        contentType: 'text/plain'
      },
      [`https://cdn.test/p2/queries/ecma/highlights.scm`]: {
        body: '(identifier) @variable\n',
        contentType: 'text/plain'
      },
      [`https://cdn.test/p2/queries/_javascript/highlights.scm`]: {
        body: '(property_identifier) @property\n',
        contentType: 'text/plain'
      }
    });
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [base1, base2],
      versionKey: 'v1',
      fetchImpl,
      fs: nodeRemoteFs()
    });
    const result = await provider.ensureGrammar('javascript');
    expect(result.lang).toBe('javascript');
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/javascript/highlights.scm`)).toBe(true);
    expect(fs.existsSync(`${storage}/grammars-cache/v1/queries/ecma/highlights.scm`)).toBe(true);
    expect(
      fs.readFileSync(`${storage}/grammars-cache/v1/queries/_javascript/highlights.scm`, 'utf8')
    ).toContain('property_identifier');
    expect(calls).toContain('https://cdn.test/p1/queries/javascript/highlights.scm');
    expect(calls).toContain('https://cdn.test/p2/queries/ecma/highlights.scm');
    expect(calls).toContain('https://cdn.test/p2/queries/_javascript/highlights.scm');
    // 父目录在主包缺失时先试 p1 再落 p2
    expect(calls.indexOf('https://cdn.test/p1/queries/ecma/highlights.scm')).toBeGreaterThan(-1);
    expect(calls.indexOf('https://cdn.test/p2/queries/ecma/highlights.scm')).toBeGreaterThan(
      calls.indexOf('https://cdn.test/p1/queries/ecma/highlights.scm')
    );
  });

  it('tar 解包拒绝 Windows 形态恶意路径（段内反斜杠/冒号/尾部点或空格），仅保留合法文件', async () => {
    const storage = await mkTemp('tar-win');
    const tar = makeTar([
      { path: 'package/viewer/evil\\..\\..\\escape.txt', content: 'bad' },
      { path: 'package/viewer/C:\\evil.txt', content: 'bad' },
      { path: 'package/viewer/trail-dot./x.txt', content: 'bad' },
      { path: 'package/viewer/trail-space /x.txt', content: 'bad' },
      { path: 'package/viewer/sub/..\\evil.txt', content: 'bad' },
      { path: 'package/viewer/ok/safe.txt', content: 'good' }
    ]);
    const provider = createRemoteAssetProvider({
      globalStorageUri: storage,
      cdnBases: [],
      versionKey: 'v1',
      foreignBaseUrls: {
        'assets-data': 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.4.2/viewer/'
      },
      fetchImpl: makeFetch({
        'https://registry.npmjs.org/@file-viewer/assets-data/-/assets-data-3.4.2.tgz': {
          body: tar
        }
      }).fetchImpl,
      gunzipImpl: async (data) => data,
      fs: nodeRemoteFs()
    });
    await provider.ensureForeignAssets('assets-data');
    const baseDir = `${storage}/foreign-assets-cache/v1/assets-data`;
    expect(fs.existsSync(`${baseDir}/ok/safe.txt`)).toBe(true);
    expect(fs.readFileSync(`${baseDir}/ok/safe.txt`, 'utf8')).toBe('good');
    expect(fs.readdirSync(baseDir).sort()).toEqual(['.complete', 'ok']);
    expect(fs.readdirSync(`${baseDir}/ok`)).toEqual(['safe.txt']);
    expect(fs.existsSync(`${baseDir}/escape.txt`)).toBe(false);
    expect(fs.existsSync(`${baseDir}/evil.txt`)).toBe(false);
  });
});
