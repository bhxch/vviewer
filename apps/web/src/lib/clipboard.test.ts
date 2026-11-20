// clipboard.test.ts — web 侧剪贴板 helper copyText（计划 Task 11，spec §7.3.5）。
// 语义锚：与 markdown 包先例（packages/vviewer-markdown/src/pipeline.ts:766-771）
// 同款——可选链 writeText；API 不存在或 Promise reject 一律返回 false（调用方据此
// 给失败反馈）。**不做 document.execCommand('copy') 兜底**：与先例一致，只有一条
// 通道，不引入二级降级（execCommand 已废弃、行为不一致）；该约束在本文件被钉死。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard';

// navigator.clipboard / document.execCommand 在 jsdom 下不存在（jsdom 未实现
// 剪贴板 API）→ 逐用例显式定义，避免依赖宿主环境默认态。
function defineClipboard(value: unknown): void {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
}

function defineExecCommand(): ReturnType<typeof vi.fn> {
  const fn = vi.fn(() => true);
  Object.defineProperty(document, 'execCommand', { value: fn, configurable: true });
  return fn;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

describe('copyText：剪贴板写入', () => {
  it('剪贴板 API 不存在 → 返回 false（且不触发 execCommand 兜底）', async () => {
    defineClipboard(undefined);
    const execCommand = defineExecCommand();

    await expect(copyText('hello')).resolves.toBe(false);
    // 无二级降级通道：API 缺失即如实报失败，不静默「假成功」
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('writeText reject（权限被拒等）→ 返回 false', async () => {
    defineClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });

    await expect(copyText('hello')).resolves.toBe(false);
  });

  it('写入成功 → 返回 true，且写入内容与入参一致', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    defineClipboard({ writeText });

    await expect(copyText('hello world')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello world');
  });
});
