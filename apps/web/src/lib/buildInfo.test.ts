// buildInfo.test.ts — 构建期注入值的读取层（define 在 vitest 根不存在 → 恒 null）。
import { describe, expect, it } from 'vitest';
import { appVersion, buildCommit, buildTag } from './buildInfo';

describe('buildInfo 构建期注入读取层', () => {
  it('未注入（vitest 根无 define）→ 三项皆 null，不抛错', () => {
    expect(appVersion()).toBeNull();
    expect(buildCommit()).toBeNull();
    expect(buildTag()).toBeNull();
  });
});
