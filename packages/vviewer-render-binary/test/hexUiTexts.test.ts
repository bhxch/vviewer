// hexUiTexts.test.ts — L1 族③（closure Task 9）：hex 面板 UI 文案 setter 缝单测。
//
// 缝形态（brief Interfaces 规格）：`setHexUiTexts(partial getter 对象 | null)` 单缝——
// 22 键聚成一份 HexUiTexts 记录，包内英文缺省，双端装配注入 zh 目录 getter。
// getter 为读取时刻求值纪律（42a50e7 label getter 同款）——注入函数体内取当下
// locale 译文，locale 切换后对新渲染即时生效；本测试以「改闭包变量再求值」模拟。
//
// 断言面（候选3/C3 裁决：zh 值断言迁 app 侧 packageUiTexts.test.ts 直读 catalog，
// 包内不留同源 zh 值表——包测试不得 import apps，值表漂移风险的机制化正解）：
// ① 缺省英文：hexUiText 逐键 + renderHex DOM（placeholder/aria-label/textContent）；
// ② getter 机制：读取时刻求值 / 部分注入回落 / null 解绑恢复缺省（sentinel 值注入，
//    非目录值；模块级全局态用后即清，不泄漏到同文件其他用例）；
// ③ DOM 读缝：注入非缺省值后新建实例渲染注入值（DOM 接线经缝求值；zh 值面归 app 侧）。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { hexUiText, renderHex, setHexUiTexts } from '../src/hex';

// jsdom 无 ResizeObserver（虚拟滚动依赖），全文件 stub（照 hexGoto.test.ts 惯例）
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  setHexUiTexts(null); // 模块级缝用后即清：缺省态不泄漏
});

describe('hexUiText：缺省英文（包独立消费缺省，非显示面契约）', () => {
  it('静态键逐键英文缺省', () => {
    expect(hexUiText('gotoPlaceholder')).toBe('Go to (0x10 or 16)');
    expect(hexUiText('gotoAria')).toBe('Go to offset');
    expect(hexUiText('searchPlaceholder')).toBe('Search (hex or text)');
    expect(hexUiText('searchAria')).toBe('Search (hex bytes or text)');
    expect(hexUiText('caseToggleAria')).toBe('Match case (text search only)');
    expect(hexUiText('prevHitAria')).toBe('Previous match');
    expect(hexUiText('nextHitAria')).toBe('Next match');
    expect(hexUiText('cancel')).toBe('Cancel');
    expect(hexUiText('windowReadFailed')).toBe('Window read failed');
    expect(hexUiText('jumpedToEnd')).toBe('Jumped to end of file');
    expect(hexUiText('noHits')).toBe('No matches');
    expect(hexUiText('truncatedSuffix')).toBe(' (truncated)');
    expect(hexUiText('searchReadFailed')).toBe('Search data read failed');
    expect(hexUiText('evenDigitsRequired')).toBe('Hex digit count must be even');
    expect(hexUiText('cancelled')).toBe('Cancelled');
    expect(hexUiText('structSummary')).toBe('Structure');
    expect(hexUiText('structTruncatedSuffix')).toBe(' (parse timed out, structure incomplete)');
  });

  it('带参键骨架占位符插值（{index}/{total}/{size}/{name}）', () => {
    expect(hexUiText('hitIndexed', { index: 1, total: 2 })).toBe('1/2 hits');
    expect(hexUiText('hitTotal', { total: 45 })).toBe('45 hits');
    expect(hexUiText('rootStatus', { size: '1.0 KB', name: 'ELF' })).toBe('1.0 KB · ELF');
    expect(hexUiText('unknownBinary', { size: '1.0 KB' })).toBe('1.0 KB · Unknown binary');
    expect(hexUiText('parseFailed', { size: '1.0 KB' })).toBe('1.0 KB · Structure parse failed');
  });
});

describe('setHexUiTexts：注入 getter 机制（sentinel 值；zh 值面归 app 侧锚）', () => {
  it('getter 读取时刻求值：注入后改闭包变量，再求值取新值（locale 切换生效语义）', () => {
    let suffix = 'SENTINEL-suffix-before';
    setHexUiTexts({ truncatedSuffix: () => suffix });
    expect(hexUiText('truncatedSuffix')).toBe('SENTINEL-suffix-before');
    suffix = 'SENTINEL-suffix-after'; // 模拟 locale 切换（getter 闭包内现取）
    expect(hexUiText('truncatedSuffix')).toBe('SENTINEL-suffix-after');
  });

  it('部分注入只覆盖所列键，未列键回落缺省英文', () => {
    setHexUiTexts({ cancel: () => 'SENTINEL-cancel' });
    expect(hexUiText('cancel')).toBe('SENTINEL-cancel');
    expect(hexUiText('gotoPlaceholder')).toBe('Go to (0x10 or 16)');
  });

  it('null 解绑恢复缺省英文（注 sentinel → 解绑 → 回缺省）', () => {
    setHexUiTexts({ cancel: () => 'SENTINEL-cancel' });
    expect(hexUiText('cancel')).toBe('SENTINEL-cancel');
    setHexUiTexts(null);
    expect(hexUiText('cancel')).toBe('Cancel');
  });
});

describe('renderHex DOM：工具条与取消按钮读缝求值', () => {
  const MB = new Uint8Array(1 << 20);

  function setup(): { inst: ReturnType<typeof renderHex>; target: HTMLElement } {
    const target = document.createElement('div');
    document.body.append(target);
    const inst = renderHex(MB, target, { createWorker: () => null });
    return { inst, target };
  }

  it('缺省：placeholder/aria-label/取消按钮为英文', () => {
    const { inst, target } = setup();
    const goto = target.querySelector('.vv-hex-goto') as HTMLInputElement;
    const search = target.querySelector('.vv-hex-search') as HTMLInputElement;
    const caseToggle = target.querySelector('.vv-hex-search-case') as HTMLInputElement;
    const prev = target.querySelector('.vv-hex-search-prev') as HTMLButtonElement;
    const next = target.querySelector('.vv-hex-search-next') as HTMLButtonElement;
    const cancel = target.querySelector('.vv-hex-search-cancel') as HTMLButtonElement;
    expect(goto.placeholder).toBe('Go to (0x10 or 16)');
    expect(goto.getAttribute('aria-label')).toBe('Go to offset');
    expect(search.placeholder).toBe('Search (hex or text)');
    expect(search.getAttribute('aria-label')).toBe('Search (hex bytes or text)');
    expect(caseToggle.getAttribute('aria-label')).toBe('Match case (text search only)');
    expect(prev.getAttribute('aria-label')).toBe('Previous match');
    expect(next.getAttribute('aria-label')).toBe('Next match');
    expect(cancel.textContent).toBe('Cancel');
    inst.destroy();
    target.remove();
  });

  it('注入非缺省值后新建实例渲染注入值（DOM 接线读缝求值；zh 值面归 app 侧锚）', () => {
    setHexUiTexts({
      gotoPlaceholder: () => 'SENTINEL-goto-placeholder',
      gotoAria: () => 'SENTINEL-goto-aria',
      searchPlaceholder: () => 'SENTINEL-search-placeholder',
      searchAria: () => 'SENTINEL-search-aria',
      caseToggleAria: () => 'SENTINEL-case-aria',
      prevHitAria: () => 'SENTINEL-prev-aria',
      nextHitAria: () => 'SENTINEL-next-aria',
      cancel: () => 'SENTINEL-cancel'
    });
    const { inst, target } = setup();
    const goto = target.querySelector('.vv-hex-goto') as HTMLInputElement;
    const cancel = target.querySelector('.vv-hex-search-cancel') as HTMLButtonElement;
    expect(goto.placeholder).toBe('SENTINEL-goto-placeholder');
    expect(goto.getAttribute('aria-label')).toBe('SENTINEL-goto-aria');
    expect(cancel.textContent).toBe('SENTINEL-cancel');
    inst.destroy();
    target.remove();
  });
});
