// buildInfo.test.ts — 构建期注入值的读取层（define 在 vitest 根不存在 → 恒 null）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appVersion, buildCommit, buildTag } from './buildInfo';

afterEach(() => {
  // stub 不得泄漏到同文件其它用例（否则「未注入」用例会被前一个用例的 stub 污染）。
  vi.unstubAllGlobals();
});

describe('buildInfo 构建期注入读取层', () => {
  it('未注入（vitest 根无 define）→ 三项皆 null，不抛错', () => {
    expect(appVersion()).toBeNull();
    expect(buildCommit()).toBeNull();
    expect(buildTag()).toBeNull();
  });

  it('注入非空 commit → 原样返回；注入空串 tag → 归 null（空串 = 不可得）', () => {
    // buildInfo.ts 里的 `declare const` 是**类型态**声明、编译后擦除，运行期读的
    // 就是全局标识符——故 stub 全局即可模拟 vite define 的注入效果。
    vi.stubGlobal('__BUILD_COMMIT__', 'abc1234');
    vi.stubGlobal('__BUILD_TAG__', '');

    expect(buildCommit()).toBe('abc1234');
    expect(buildTag()).toBeNull();
  });
});
