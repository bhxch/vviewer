// errors.test.ts — L6 收官批 Task 5（design 2026-11-28 §5.1/M21，plan Task 5）：
// render-foreign 1 处中文 throw 码化锚（TypeError 实例身份保留——bridge.test instanceof
// 锚依赖；码/params 字段补挂，HexSourceRangeError 收编同款形态）。zh 用户文案 = 双端
// catalogs `errors.foreign.*` 键值（zh 与被替换中文串逐字节等价），包内保持零 i18n 依赖。
import { describe, expect, it } from 'vitest';
import { FOREIGN_ERROR_CODES, isForeignError, foreignError, type ForeignErrorCode } from '../src/errors';

// ---------- 断言装置 ----------

/** 码身份断言：isForeignError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: ForeignErrorCode, params?: Record<string, string | number>): void {
  expect(isForeignError(err), `应判为 foreign 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

describe('foreign 码单源（src/errors.ts）', () => {
  it('码清单 1 成员', () => {
    expect(FOREIGN_ERROR_CODES).toEqual(['foreign.render-args-incomplete']);
  });

  it('foreignError 构造器：message 兜底 = code', () => {
    const e = foreignError('foreign.render-args-incomplete');
    expect(e.message).toBe('foreign.render-args-incomplete');
    expectCoded(e, 'foreign.render-args-incomplete');
  });
});
