import { describe, expect, it, afterEach } from 'vitest';
import { errorMessageOf, setCodedErrorText } from './errors';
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
