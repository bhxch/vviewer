import { afterEach, describe, expect, it } from 'vitest';
import { codedMessageOf } from './codedErrors';
import { messages as zhMessages } from './i18n/catalogs/zh-CN';

/** 有码 Error 构造（design 2026-11-28 §5.1 codedError 形态；message 兜底=code）。 */
function codedError(code: string, params?: Record<string, string | number>): Error {
  const e = new Error(code);
  (e as { code?: string }).code = code;
  (e as { params?: Record<string, string | number> }).params = params;
  return e;
}

/** 键存在态用临时挂键直测真实 translate 查表（本任务不落真实 errors.* 码域键；
 *  *.test.ts 直读 catalogs 是 lint 块 A 豁免的既定形态）。 */
const FAKE_KEY = 'errors.test.t1-sample';
const catalog = zhMessages as unknown as Record<string, string>;

afterEach(() => {
  delete catalog[FAKE_KEY];
});

describe('codedMessageOf', () => {
  it('键存在 → errors.<code> 目录值按当下 locale 插值', () => {
    catalog[FAKE_KEY] = '样例 {n}';
    expect(codedMessageOf(codedError('test.t1-sample', { n: 7 }))).toBe('样例 7');
  });

  it('键缺 → 回落 e.message', () => {
    const e = codedError('test.t1-missing');
    e.message = '兜底话';
    expect(codedMessageOf(e)).toBe('兜底话');
  });

  it('无码 → 回落 e.message（原逻辑）', () => {
    expect(codedMessageOf(new Error('原话'))).toBe('原话');
  });
});
