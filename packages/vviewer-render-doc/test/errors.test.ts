// errors.test.ts — L6 收官批 Task 5（design 2026-11-28 §5.1/M21，plan Task 5）：
// render-doc 3 处中文 throw 码化锚（pdf M1 读失败 nullish 兜底为防御分支——消费链
// 经 m1ReadFailed 重抛上错误卡，此处锚 DOC_ERROR_CODES 成员 + docx/pptx 公共面直驱）。
// zh 用户文案 = 双端 catalogs `errors.doc.*` 键值（zh 与被替换中文串逐字节等价），
// 包内保持零 i18n 依赖。
import { describe, expect, it } from 'vitest';
import { assertZipSignature } from '../src/ooxml';
import { DOC_ERROR_CODES, isDocError, docError, type DocErrorCode } from '../src/errors';

// ---------- 断言装置 ----------

/** 同步捕获（throw 身份断言用） */
function captureSync(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('预期同步 throw，未抛');
}

/** 码身份断言：isDocError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: DocErrorCode, params?: Record<string, string | number>): void {
  expect(isDocError(err), `应判为 doc 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

// ---------- 码单源身份 ----------

describe('doc 码单源（src/errors.ts）', () => {
  it('码清单 4 成员（含 pdf M1 读失败门 nullish 兜底防御分支码 + B-17 加密 PDF 面码）', () => {
    expect(DOC_ERROR_CODES).toEqual([
      'doc.pdf-read-window-failed',
      'doc.pptx-invalid',
      'doc.docx-not-ooxml',
      'doc.pdf-encrypted'
    ]);
  });

  it('docError 构造器：message 兜底 = code', () => {
    const e = docError('doc.pdf-read-window-failed');
    expect(e.message).toBe('doc.pdf-read-window-failed');
    expectCoded(e, 'doc.pdf-read-window-failed');
  });

  it('doc.pdf-encrypted 构造器：cause 透传（pdfjs PasswordException 诊断链）', () => {
    const origin = new Error('No password given');
    origin.name = 'PasswordException';
    const e = docError('doc.pdf-encrypted', undefined, origin);
    expectCoded(e, 'doc.pdf-encrypted');
    expect(e.cause).toBe(origin);
  });
});

// ---------- ooxml assertZipSignature（签名码参化：整串单键，原 {kind} 插值仅 docx 单调用方）----------

describe('assertZipSignature 码化', () => {
  it('head 缺 ZIP 签名：doc.docx-not-ooxml（错误卡语义：dispatcher generic）', () => {
    const garbage = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]); // "%PDF-"
    expectCoded(captureSync(() => assertZipSignature(garbage, 'doc.docx-not-ooxml')), 'doc.docx-not-ooxml');
  });

  it('ZIP 签名在场不抛', () => {
    const zipHead = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
    expect(() => assertZipSignature(zipHead, 'doc.docx-not-ooxml')).not.toThrow();
  });
});
