// errors.test.ts — L6 收官批 Task 6（design 2026-11-28 §5.1/M21/M40，plan Task 6）：
// highlight 域码单源锚——本域仅 HighlightCanceledError 结构身份码一员（M21/M40
// 枚举结论：client.ts 8 处 reject / core-parse.ts:220 / queries.ts:75,145 消费链
// 终于 console + hljs 兜底，不进 DOM 错误面，英文缺省不上键；判据链钉
// docs/e2e/code-highlight-degrade.md §7）。取消类保留类身份 + instanceof 锚。
import { describe, expect, it } from 'vitest';
import { HighlightClient, HighlightCanceledError } from '../src/client';
import { HIGHLIGHT_ERROR_CODES, isHighlightErrorCode } from '../src/errors';

describe('highlight 码单源（src/errors.ts）', () => {
  it('码清单 1 成员（HighlightCanceledError 结构身份码，不上键）', () => {
    expect(HIGHLIGHT_ERROR_CODES).toEqual(['highlight.canceled']);
  });

  it('isHighlightErrorCode：清单成员命中 / 非成员与非串排除', () => {
    expect(isHighlightErrorCode('highlight.canceled')).toBe(true);
    expect(isHighlightErrorCode('highlight.failed')).toBe(false);
    expect(isHighlightErrorCode(null)).toBe(false);
    expect(isHighlightErrorCode(42)).toBe(false);
  });
});

describe('HighlightCanceledError 收编（保留类 + 补码，T3 RemoteComputeError 先例）', () => {
  /** 空转 worker 桩：仅满足构造签名，不回任何消息 */
  function stubWorker(): Worker {
    return {
      postMessage: () => {},
      terminate: () => {},
      onmessage: null,
      onerror: null,
      onmessageerror: null
    } as unknown as Worker;
  }

  it('类身份保留（name=HighlightCanceled / instanceof），补挂 code=highlight 域结构身份码', () => {
    const err = new HighlightCanceledError();
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('HighlightCanceled');
    expect(err.code).toBe('highlight.canceled');
    expect(isHighlightErrorCode(err.code)).toBe(true);
  });

  it('disposed client 的 highlight/outline 短路 reject 仍为取消身份（含码）', async () => {
    const client = new HighlightClient(stubWorker());
    client.dispose();
    await expect(client.highlight('x', 'js')).rejects.toSatisfy((e: unknown) => {
      expect(e).toBeInstanceOf(HighlightCanceledError);
      expect((e as { code?: string }).code).toBe('highlight.canceled');
      return true;
    });
    await expect(client.outline('x', 'js')).rejects.toSatisfy((e: unknown) => {
      expect(e).toBeInstanceOf(HighlightCanceledError);
      return true;
    });
  });
});
