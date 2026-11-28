import { describe, expect, it, afterEach } from 'vitest';
import { errorMessageOf, setCodedErrorText } from './errors';
import { DispatchReadError } from './errors';
import { RemoteComputeError } from '../compute/remote';
import { RegistryError } from '../registry/registry';
import {
  COMPUTE_ERROR_CODES,
  DISPATCH_ERROR_CODES,
  REGISTRY_ERROR_CODES,
  SEARCH_ERROR_CODES,
  computeError,
  dispatchError,
  isComputeError,
  isDispatchError,
  isRegistryError,
  isSearchError,
  searchError
} from '../errors';
import {
  DAV_ERROR_CODES,
  GIT_ERROR_CODES,
  S3_ERROR_CODES,
  TREE_ERROR_CODES,
  davError,
  gitError,
  isDavError,
  isGitError,
  isS3Error,
  isTreeError,
  s3Error,
  treeError
} from '../tree/errors';

/** 有码 Error 构造（design 2026-11-28 §5.1 codedError 形态；message 兜底=code）。 */
function codedError(code: string, params?: Record<string, string | number>): Error {
  const e = new Error(code);
  (e as { code?: string }).code = code;
  (e as { params?: Record<string, string | number> }).params = params;
  return e;
}

afterEach(() => setCodedErrorText(null));

describe('errorMessageOf 有码求值缝（setCodedErrorText）', () => {
  it('无 code 的 Error → message 原样（原逻辑不变）', () => {
    expect(errorMessageOf(new Error('原始错误'))).toBe('原始错误');
  });

  it('有码 Error 且缝注入 → 缝按 (code, params) 求值返回译文', () => {
    setCodedErrorText((code, params) => `译文:${code}:${params?.n ?? ''}`);
    expect(errorMessageOf(codedError('x.y', { n: 1 }))).toBe('译文:x.y:1');
  });

  it('缝为 null（未注入）→ 回落 e.message', () => {
    const e = codedError('x.y');
    e.message = '兜底话';
    expect(errorMessageOf(e)).toBe('兜底话');
  });

  it('键缺（缝返回 undefined）→ 回落 e.message', () => {
    setCodedErrorText(() => undefined);
    const e = codedError('x.y');
    e.message = '兜底话';
    expect(errorMessageOf(e)).toBe('兜底话');
  });

  it('非 Error 值 → String(e)', () => {
    expect(errorMessageOf('裸串')).toBe('裸串');
    expect(errorMessageOf(42)).toBe('42');
  });

  it('code 为空串 → 视同无码，原逻辑', () => {
    const e = new Error('原话');
    (e as { code?: string }).code = '';
    expect(errorMessageOf(e)).toBe('原话');
  });

  it('有码非 Error 桥接对象（PptxDiagnosticError 形态）缝未命中 → 回落 message 字段（dispatcher 既有锚零回归）', () => {
    expect(
      errorMessageOf({ name: 'PptxDiagnosticError', code: 'PPTX_NO_RENDERABLE_SLIDES', message: '解析失败' })
    ).toBe('解析失败');
    setCodedErrorText(() => undefined);
    expect(
      errorMessageOf({ name: 'PptxDiagnosticError', code: 'PPTX_NO_RENDERABLE_SLIDES', message: '解析失败' })
    ).toBe('解析失败');
  });
});

describe('tree 族码域清单（T2：design 2026-11-28 M21/M22 抽查）', () => {
  it('gitError 构造挂 code/params（message 兜底 = code），isGitError 收窄与 code 存在', () => {
    const e = gitError('git.http-failed-github', { status: 500, detail: ' boom' });
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe('git.http-failed-github');
    expect((e as { code?: unknown }).code).toBe('git.http-failed-github');
    expect((e as { params?: unknown }).params).toEqual({ status: 500, detail: ' boom' });
    expect(GIT_ERROR_CODES).toContain('git.http-failed-github');
    expect(isGitError(e)).toBe(true);
    if (isGitError(e)) {
      expect(e.code).toBe('git.http-failed-github');
      expect(e.params?.status).toBe(500);
    }
    // 域不相交：s3 码不收窄进 git
    expect(isGitError(new Error('plain'))).toBe(false);
    expect(isGitError(s3Error('s3.cors-failure'))).toBe(false);
  });

  it('四域清单与守卫两两不相交（git/s3/dav/tree）', () => {
    expect(S3_ERROR_CODES).toContain('s3.http-failed');
    expect(DAV_ERROR_CODES).toContain('dav.http-failed');
    expect(TREE_ERROR_CODES).toContain('tree.unknown-path');
    expect(isS3Error(s3Error('s3.http-failed', { label: 'S3', status: 500, detail: '' }))).toBe(true);
    expect(isDavError(davError('dav.http-failed', { status: 500, detail: '' }))).toBe(true);
    expect(isTreeError(treeError('tree.unknown-path', { path: 'a.bin' }))).toBe(true);
    expect(isS3Error(treeError('tree.unknown-path', { path: 'a.bin' }))).toBe(false);
    expect(isDavError(s3Error('s3.http-failed', { label: 'S3', status: 500, detail: '' }))).toBe(false);
    expect(isTreeError(gitError('git.rate-limited-github'))).toBe(false);
    const all = [...GIT_ERROR_CODES, ...S3_ERROR_CODES, ...DAV_ERROR_CODES, ...TREE_ERROR_CODES];
    expect(new Set(all).size).toBe(all.length);
  });

  it('有码错误经 errorMessageOf 缝求值（码域抽查：git.http-failed-github 挂码经缝）', () => {
    setCodedErrorText((code, params) => `译文:${code}:${params?.status ?? ''}`);
    expect(
      errorMessageOf(gitError('git.http-failed-github', { status: 404, detail: '' }))
    ).toBe('译文:git.http-failed-github:404');
  });
});

describe('T3 四域码清单（compute/search/dispatch/registry：design 2026-11-28 M21/M22）', () => {
  it('computeError 构造挂 code/params（message 兜底 = code），isComputeError 收窄', () => {
    const e = computeError('compute.interval-malformed', { detail: '[0,1]' });
    expect(e.message).toBe('compute.interval-malformed');
    expect(e.code).toBe('compute.interval-malformed');
    expect(e.params).toEqual({ detail: '[0,1]' });
    expect(COMPUTE_ERROR_CODES).toContain('compute.interval-malformed');
    expect(isComputeError(e)).toBe(true);
    expect(isComputeError(new Error('plain'))).toBe(false);
    expect(isSearchError(computeError('compute.response-not-object'))).toBe(false);
  });

  it('searchError 构造挂 code/params，isSearchError 收窄', () => {
    const e = searchError('search.http-failed', { status: 501 });
    expect(e.message).toBe('search.http-failed');
    expect(e.code).toBe('search.http-failed');
    expect(e.params).toEqual({ status: 501 });
    expect(SEARCH_ERROR_CODES).toContain('search.http-failed');
    expect(isSearchError(e)).toBe(true);
    expect(isSearchError(new Error('plain'))).toBe(false);
  });

  it('dispatchError 构造挂 code/params，isDispatchError 收窄（路由失败/调用方违约码）', () => {
    const e = dispatchError('dispatch.unsupported-ext', { ext: 'xyz' });
    expect(e.message).toBe('dispatch.unsupported-ext');
    expect(e.code).toBe('dispatch.unsupported-ext');
    expect(e.params).toEqual({ ext: 'xyz' });
    expect(DISPATCH_ERROR_CODES).toContain('dispatch.unsupported-ext');
    expect(DISPATCH_ERROR_CODES).toContain('dispatch.buffer-or-read-required');
    expect(isDispatchError(e)).toBe(true);
    expect(isDispatchError(new Error('plain'))).toBe(false);
  });

  it('RemoteComputeError 构造体补挂 code（instanceof 消费零改动，message 原样）', () => {
    const e = new RemoteComputeError('远程高亮失败: HTTP 500');
    expect(e).toBeInstanceOf(RemoteComputeError);
    expect(e.name).toBe('RemoteComputeFailed');
    expect(e.message).toBe('远程高亮失败: HTTP 500');
    expect(e.code).toBe('compute.remote-failed');
    expect(COMPUTE_ERROR_CODES).toContain('compute.remote-failed');
    expect(isComputeError(e)).toBe(true);
  });

  it('RemoteComputeError 构造器携折叠帧码（T3 fix：decode 码穿透，卡面缝可求值译文）', () => {
    const e = new RemoteComputeError('compute.interval-malformed', {
      code: 'compute.interval-malformed',
      params: { detail: '[0,1]' }
    });
    expect(e.code).toBe('compute.interval-malformed');
    expect(e.params).toEqual({ detail: '[0,1]' });
    expect(isComputeError(e)).toBe(true);
    // 无携码：缺省结构身份码保持（无码路径回落 message 原逻辑）
    expect(new RemoteComputeError('远程高亮失败: HTTP 500').code).toBe('compute.remote-failed');
  });

  it('DispatchReadError 构造体补挂 code（message 仍为底层求值串；无键码键缺回落 message，底层 detail 不擦除）', () => {
    const e = new DispatchReadError(new Error('net down'));
    expect(e.name).toBe('DispatchReadError');
    expect(e.message).toBe('net down');
    expect(e.code).toBe('dispatch.read-failed');
    expect(DISPATCH_ERROR_CODES).toContain('dispatch.read-failed');
    expect(isDispatchError(e)).toBe(true);
    setCodedErrorText(() => undefined);
    expect(errorMessageOf(e)).toBe('net down');
  });

  it('RegistryError 构造体补挂 code/params（启动期断言英文化、不上键；isRegistryError 收窄）', () => {
    const e = new RegistryError('bin', 'a', 'b');
    expect(e.message).toBe(
      'Extension ".bin" is already registered by renderer "a"; rejecting duplicate registration of "b"'
    );
    expect(e.code).toBe('registry.duplicate-extension');
    expect(e.params).toEqual({ ext: 'bin', existing: 'a', incoming: 'b' });
    expect(REGISTRY_ERROR_CODES).toContain('registry.duplicate-extension');
    expect(isRegistryError(e)).toBe(true);
    expect(isRegistryError(new Error('plain'))).toBe(false);
  });

  it('有码错误经 errorMessageOf 缝求值（dispatch 域抽查）', () => {
    setCodedErrorText((code, params) => `译文:${code}:${params?.ext ?? ''}`);
    expect(
      errorMessageOf(dispatchError('dispatch.unsupported-ext', { ext: 'xyz' }))
    ).toBe('译文:dispatch.unsupported-ext:xyz');
  });

  it('四域清单互不相交，且与 T2 tree 族四清单无交（码单源纪律）', () => {
    const t3: readonly string[] = [...COMPUTE_ERROR_CODES, ...SEARCH_ERROR_CODES, ...DISPATCH_ERROR_CODES, ...REGISTRY_ERROR_CODES];
    const t2: readonly string[] = [...GIT_ERROR_CODES, ...S3_ERROR_CODES, ...DAV_ERROR_CODES, ...TREE_ERROR_CODES];
    expect(new Set(t3).size).toBe(t3.length);
    expect(t3.filter((c) => t2.includes(c))).toEqual([]);
  });
});
