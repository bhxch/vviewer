// pdf-password-race.test.ts — F1（2026-12-23 残余收口批评审收尾）：PasswordException 判定
// 上提到 M1 读失败门之前的竞态序锚。场景（transport 分支）：口令保护 PDF 的 loadingTask
// promise 以 PasswordException 定格 doc-open race，而窗段读失败已在定格窗内先行置位
// m1ReadFailed 门（onReadFailure 回调体置 flag + reject firstReadFailure——race 已被
// 密码拒绝先赢，后者 no-op）→ catch 体进入时 m1ReadFailed=true 且 e=PasswordException：
// 上提前此序走 m1 块 generic 重建（剥 name 身份）→ 裸英文「No password given」上卡；
// 上提后恒产 doc.pdf-encrypted 有码卡（非口令读失败仍走 m1 块，M1 语义零变化——
// e2e 锚 PDF-RANGE-06/PDFX-M1）。
//
// 微任务序构造（本测核心）：render 抵达 race（两 promise 均未决）后，同 tick 内先
// requestDataRange（ctx.read 同步返回已 reject promise → await 续体入队：flag 置位链），
// 再 rejectPassword（race 续体后入队）——排空序 = flag 先置、catch 后进，从外部确定性
// 复现评审窄窗。getDocument 经 vi.waitFor 等待到站（render 的 loadPdfjs await 在前）。
import { describe, expect, it, vi } from 'vitest';
import { isDocError } from '../src/errors';
import type { Detection, FileSource, TreeStore } from '@bhxch/vviewer-core';

interface CapturedTransport {
  requestDataRange(begin: number, end: number): void;
}

const harness = vi.hoisted(() => ({
  captured: { transport: null as CapturedTransport | null },
  rejectPassword: null as ((e: Error) => void) | null
}));

// 双说明符同工厂（jsdom 探针恒选 legacy，modern mock 为保险面——pdf-load-retry 同款；
// vi.mock 被提升到文件顶部，工厂体内联不可提引用）
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  PDFDataRangeTransport: class {},
  getDocument: (cfg: { range?: CapturedTransport }) => {
    harness.captured.transport = cfg.range ?? null;
    return {
      promise: new Promise<never>((_, reject) => {
        harness.rejectPassword = reject;
      }),
      destroy: () => Promise.resolve()
    };
  }
}));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  PDFDataRangeTransport: class {},
  getDocument: (cfg: { range?: CapturedTransport }) => {
    harness.captured.transport = cfg.range ?? null;
    return {
      promise: new Promise<never>((_, reject) => {
        harness.rejectPassword = reject;
      }),
      destroy: () => Promise.resolve()
    };
  }
}));

const { pdfRenderer } = await import('../src/pdf');

const source: FileSource = {
  storeId: 's',
  storeLabel: 's',
  path: 'a.pdf',
  name: 'a.pdf',
  store: { rangeCapable: true } as TreeStore
};
const det = { ext: 'pdf' } as Detection;
const ctxOf = (read: () => Promise<never>) => ({
  size: 1_000_000,
  head: new Uint8Array(16), // 探测块（短于 size → transport 分支）
  read,
  close: async () => {}
});

const waitGetDocument = async (): Promise<Exclude<typeof harness.captured.transport, null>> => {
  await vi.waitFor(() => {
    expect(harness.captured.transport, 'transport 分支应装配（getDocument 收到 range）').not.toBeNull();
  });
  return harness.captured.transport!;
};

describe('PasswordException × M1 读失败并发（F1 竞态序）', () => {
  it('密码拒绝定格 race 且窗段读失败已置 m1 门 → 仍产 doc.pdf-encrypted 有码卡（非裸英文）', async () => {
    const p = pdfRenderer.render(
      new Uint8Array(16),
      document.createElement('div'),
      source,
      det,
      ctxOf(() => Promise.reject(new Error('窗段读失败')))
    );
    const transport = await waitGetDocument();
    // ① 同步触发窗段读失败：await 续体入队（flag 置位链先行）
    transport.requestDataRange(0, 1024);
    // ② 同 tick 随后定格密码拒绝：race 续体后入队 → catch 体进入时 flag 已置
    const pw = new Error('No password given');
    pw.name = 'PasswordException';
    harness.rejectPassword!(pw);

    const err = await p.then(
      () => {
        throw new Error('render 应 reject');
      },
      (e: unknown) => e
    );
    expect(isDocError(err), '应为 doc 族有码错误（F1 上提面）').toBe(true);
    expect((err as { code?: unknown }).code).toBe('doc.pdf-encrypted');
    expect((err as { message?: unknown }).message, '裸英文不得上卡').not.toBe('No password given');
  });

  it('cancelled 窗内密码拒绝维持不加码面（abort/generic 分类语义零变化）', async () => {
    const ac = new AbortController();
    ac.abort(); // 预 aborted：externalSignal.aborted → cancelled=true
    const p = pdfRenderer.render(
      new Uint8Array(16),
      document.createElement('div'),
      source,
      det,
      ctxOf(() => Promise.reject(new Error('窗段读失败'))),
      { signal: ac.signal }
    );
    await waitGetDocument();
    const pw = new Error('No password given');
    pw.name = 'PasswordException';
    harness.rejectPassword!(pw);
    const err = await p.then(
      () => {
        throw new Error('render 应 reject');
      },
      (e: unknown) => e
    );
    // cancelled 门：不产出 doc 码（既有取消分类链不变——错误身份交 dispatch 既有判定）
    expect(isDocError(err), 'cancelled 窗内不得改挂 doc 码').toBe(false);
  });
});
