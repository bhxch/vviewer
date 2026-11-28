import { describe, expect, it, afterEach } from 'vitest';
import { errorMessageOf, setCodedErrorText } from './errors';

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
