import { describe, expect, it, afterEach } from 'vitest';
import {
  errorMessageOf,
  abortReadError,
  classifyDispatchError,
  DispatchReadError,
  isAbortError
} from '../src/dispatch/errors';
import {
  errorCardMetaBinaryText,
  errorCardMetaExtText,
  errorCardMetaNoExtText,
  errorCardOpenAsHexText,
  errorCardOpenAsPlainText,
  errorCardOpenAsText,
  errorCardRetryText,
  errorCardTitleText,
  setErrorCardMetaBinaryText,
  setErrorCardMetaExtText,
  setErrorCardMetaNoExtText,
  setErrorCardOpenAsHexText,
  setErrorCardOpenAsPlainText,
  setErrorCardOpenAsText,
  setErrorCardRetryText,
  setErrorCardTitleText
} from '../src/dispatch/errorRenderer';
import {
  errorRoutingUnsupportedExtText,
  errorRoutingUnsupportedTypeText,
  setErrorRoutingUnsupportedExtText,
  setErrorRoutingUnsupportedTypeText
} from '../src/dispatch/dispatcher';

describe('classifyDispatchError（错误身份与字节映射：纯身份三分类）', () => {
  it('AbortError 双形态 → abort（jsdom DOMException 非 Error 子类环境兜底形态并判）', () => {
    expect(classifyDispatchError(new DOMException('Read cancelled', 'AbortError'))).toBe('abort');
    expect(classifyDispatchError(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe('abort');
  });

  it('DispatchReadError → read（其 message 来自被包装原始错误，身份由 name 判别）', () => {
    const e = new DispatchReadError(new Error('net down'));
    expect(e.name).toBe('DispatchReadError');
    expect(e.message).toBe('net down');
    expect(classifyDispatchError(e)).toBe('read');
  });

  it('普通 Error / 非 Abort 的 DOMException / 非 Error 值 → generic', () => {
    expect(classifyDispatchError(new Error('boom'))).toBe('generic');
    expect(classifyDispatchError(new DOMException('普通 DOM 异常', 'SyntaxError'))).toBe('generic');
    expect(classifyDispatchError('str')).toBe('generic');
    expect(classifyDispatchError(null)).toBe('generic');
    expect(classifyDispatchError(undefined)).toBe('generic');
  });

  it('abortReadError：统一抛出形态（DOMException AbortError「Read cancelled」，isAbortError 恒真；message 为内部身份携带面不上屏，i18n Task 7 同日志串英文化口径）', () => {
    const e = abortReadError();
    expect(e.name).toBe('AbortError');
    expect(e.message).toBe('Read cancelled');
    expect(isAbortError(e)).toBe(true);
  });
});

describe('errorMessageOf（错误卡文案提取）', () => {
  it('Error 取 message；带 string message 的普通对象取 message（上游诊断错误形态）', () => {
    expect(errorMessageOf(new Error('boom'))).toBe('boom');
    expect(errorMessageOf({ name: 'PptxDiagnosticError', message: '解析失败' })).toBe('解析失败');
  });
  it('无 message 的对象序列化；基础类型 String()；空串回落注入兜底缺省（apps/web 装配注入目录值「渲染失败」，包内缺省英文）', () => {
    expect(errorMessageOf({ code: 42 })).toBe('{"code":42}');
    expect(errorMessageOf('raw')).toBe('raw');
    expect(errorMessageOf(undefined)).toBe('undefined');
    expect(errorMessageOf(new Error(''))).toBe('Render failed');
    expect(errorMessageOf({ message: '' })).toBe('Render failed');
  });
  it('不可序列化对象（循环引用）回落 String()', () => {
    const o: { self?: unknown } = {};
    o.self = o;
    expect(errorMessageOf(o)).toBe('[object Object]');
  });
});

// ---------- 错误卡文案族注入缝（i18n：core 英文缺省 / app 注入链 双面契约） ----------
//
// 双面契约（frontend-conventions §5 边界⑥）：core 单测锚**包内英文缺省**，
// app 侧注入链渲染由 apps/web（e2e I18N-08）与 apps/vscode（assemble 接线）承接。
// 本块另钉「传 null 恢复缺省」——注入缝的复位语义（否则一次注入后包内测试全被污染）。

describe('错误卡文案族注入缝（包内英文缺省 + 复位语义）', () => {
  afterEach(() => {
    setErrorCardTitleText(null);
    setErrorCardMetaNoExtText(null);
    setErrorCardMetaExtText(null);
    setErrorCardMetaBinaryText(null);
    setErrorCardRetryText(null);
    setErrorCardOpenAsText(null);
    setErrorCardOpenAsPlainText(null);
    setErrorCardOpenAsHexText(null);
    setErrorRoutingUnsupportedTypeText(null);
    setErrorRoutingUnsupportedExtText(null);
  });

  it('缺省为包内英文（独立消费方拿英文；apps/web 与 apps/vscode 恒注入目录值）', () => {
    expect(errorCardTitleText()).toBe('Unable to preview this file');
    expect(errorCardMetaNoExtText()).toBe('no extension');
    expect(errorCardMetaExtText('txt')).toBe('extension ".txt"');
    expect(errorCardMetaBinaryText()).toBe('· detected as binary');
    expect(errorCardRetryText()).toBe('Retry');
    expect(errorCardOpenAsText('hex')).toBe('Open as hex');
    expect(errorCardOpenAsPlainText()).toBe('Open as plain text');
    expect(errorCardOpenAsHexText()).toBe('Open as hex');
    expect(errorRoutingUnsupportedTypeText()).toBe(
      'Unsupported file type (no extension and content could not be recognized)'
    );
    expect(errorRoutingUnsupportedExtText('xyz')).toBe('Unsupported extension ".xyz"');
  });

  it('注入 getter 后取注入值（app 注入链渲染的核）；传 null 恢复英文缺省', () => {
    setErrorCardTitleText(() => '无法预览此文件');
    setErrorCardMetaNoExtText(() => '无扩展名');
    setErrorCardMetaExtText((ext) => `扩展名 ".${ext}"`);
    setErrorCardMetaBinaryText(() => '· 检测为二进制');
    setErrorCardRetryText(() => '重试');
    setErrorCardOpenAsText((label) => `以 ${label} 打开`);
    setErrorCardOpenAsPlainText(() => '以纯文本打开');
    setErrorCardOpenAsHexText(() => '以 hex 打开');
    setErrorRoutingUnsupportedTypeText(() => '不支持的文件类型（无扩展名且无法识别内容）');
    setErrorRoutingUnsupportedExtText((ext) => `不支持的扩展名 ".${ext}"`);

    expect(errorCardTitleText()).toBe('无法预览此文件');
    expect(errorCardMetaNoExtText()).toBe('无扩展名');
    expect(errorCardMetaExtText('txt')).toBe('扩展名 ".txt"');
    expect(errorCardMetaBinaryText()).toBe('· 检测为二进制');
    expect(errorCardRetryText()).toBe('重试');
    expect(errorCardOpenAsText('hex')).toBe('以 hex 打开');
    expect(errorCardOpenAsPlainText()).toBe('以纯文本打开');
    expect(errorCardOpenAsHexText()).toBe('以 hex 打开');
    expect(errorRoutingUnsupportedTypeText()).toBe('不支持的文件类型（无扩展名且无法识别内容）');
    expect(errorRoutingUnsupportedExtText('xyz')).toBe('不支持的扩展名 ".xyz"');

    setErrorCardTitleText(null);
    setErrorCardMetaNoExtText(null);
    setErrorCardMetaExtText(null);
    setErrorCardMetaBinaryText(null);
    setErrorCardRetryText(null);
    setErrorCardOpenAsText(null);
    setErrorCardOpenAsPlainText(null);
    setErrorCardOpenAsHexText(null);
    setErrorRoutingUnsupportedTypeText(null);
    setErrorRoutingUnsupportedExtText(null);

    expect(errorCardTitleText()).toBe('Unable to preview this file');
    expect(errorCardMetaExtText('txt')).toBe('extension ".txt"');
    expect(errorRoutingUnsupportedExtText('xyz')).toBe('Unsupported extension ".xyz"');
  });
});

