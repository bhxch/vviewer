// hexUiTexts.test.ts — L1 族③（closure Task 9）：hex 面板 UI 文案 setter 缝单测。
//
// 缝形态（brief Interfaces 规格）：`setHexUiTexts(partial getter 对象 | null)` 单缝——
// 22 键聚成一份 HexUiTexts 记录，包内英文缺省，双端装配注入 zh 目录 getter。
// getter 为读取时刻求值纪律（42a50e7 label getter 同款）——注入函数体内取当下
// locale 译文，locale 切换后对新渲染即时生效；本测试以「改闭包变量再求值」模拟。
//
// 断言面：
// ① 缺省英文：hexUiText 逐键 + renderHex DOM（placeholder/aria-label/textContent）；
// ② 注入 zh 求值：静态键直读 + 带参键（骨架 {占位符} → 包内 interpolate）逐字节比对
//    双端 catalogs zh 值（与 apps/web/src/lib/i18n/catalogs/zh-CN/hex.ts 同源手工镜像）；
// ③ null 解绑恢复缺省（模块级全局态用后即清，不泄漏到同文件其他用例）。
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

/** zh 值镜像（双端 catalogs hex.* 的 zh 值逐字节同源——改目录须同步此处）。 */
function zhGetter(key: string, params?: Record<string, string | number>): string {
  const zh: Record<string, string> = {
    gotoPlaceholder: '跳转 (0x10 或 16)',
    gotoAria: '跳转到偏移',
    searchPlaceholder: '搜索 (hex 或文本)',
    searchAria: '搜索（hex 字节或文本）',
    caseToggleAria: '区分大小写（仅文本搜索）',
    prevHitAria: '上一处命中',
    nextHitAria: '下一处命中',
    cancel: '取消',
    windowReadFailed: '窗口读取失败',
    jumpedToEnd: '已跳至文件尾',
    noHits: '无命中',
    hitIndexed: '{index}/{total} 处命中',
    hitTotal: '{total} 处命中',
    truncatedSuffix: '（截断）',
    searchReadFailed: '搜索数据读取失败',
    evenDigitsRequired: 'hex 位数须为偶数',
    cancelled: '已取消',
    structSummary: '结构',
    structTruncatedSuffix: '（解析超时，结构不完整）',
    rootStatus: '{size} · {name}',
    unknownBinary: '{size} · 未知二进制',
    parseFailed: '{size} · 结构解析失败'
  };
  const tpl = zh[key];
  if (tpl === undefined) throw new Error(`zh 镜像缺键：${key}`);
  if (!params) return tpl;
  return tpl.replaceAll(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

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

describe('setHexUiTexts：注入 zh getter 求值（读取时刻求值纪律）', () => {
  it('注入后逐键 zh 求值；带参键经 params 求值', () => {
    setHexUiTexts({
      gotoPlaceholder: () => zhGetter('gotoPlaceholder'),
      gotoAria: () => zhGetter('gotoAria'),
      searchPlaceholder: () => zhGetter('searchPlaceholder'),
      searchAria: () => zhGetter('searchAria'),
      caseToggleAria: () => zhGetter('caseToggleAria'),
      prevHitAria: () => zhGetter('prevHitAria'),
      nextHitAria: () => zhGetter('nextHitAria'),
      cancel: () => zhGetter('cancel'),
      windowReadFailed: () => zhGetter('windowReadFailed'),
      jumpedToEnd: () => zhGetter('jumpedToEnd'),
      noHits: () => zhGetter('noHits'),
      hitIndexed: (params) => zhGetter('hitIndexed', params),
      hitTotal: (params) => zhGetter('hitTotal', params),
      truncatedSuffix: () => zhGetter('truncatedSuffix'),
      searchReadFailed: () => zhGetter('searchReadFailed'),
      evenDigitsRequired: () => zhGetter('evenDigitsRequired'),
      cancelled: () => zhGetter('cancelled'),
      structSummary: () => zhGetter('structSummary'),
      structTruncatedSuffix: () => zhGetter('structTruncatedSuffix'),
      rootStatus: (params) => zhGetter('rootStatus', params),
      unknownBinary: (params) => zhGetter('unknownBinary', params),
      parseFailed: (params) => zhGetter('parseFailed', params)
    });
    expect(hexUiText('gotoPlaceholder')).toBe('跳转 (0x10 或 16)');
    expect(hexUiText('cancel')).toBe('取消');
    expect(hexUiText('hitIndexed', { index: 1, total: 2 })).toBe('1/2 处命中');
    expect(hexUiText('hitTotal', { total: 45 })).toBe('45 处命中');
    expect(hexUiText('truncatedSuffix')).toBe('（截断）');
    expect(hexUiText('structTruncatedSuffix')).toBe('（解析超时，结构不完整）');
    expect(hexUiText('rootStatus', { size: '1.0 KB', name: 'ELF' })).toBe('1.0 KB · ELF');
    expect(hexUiText('unknownBinary', { size: '1.0 KB' })).toBe('1.0 KB · 未知二进制');
    expect(hexUiText('parseFailed', { size: '1.0 KB' })).toBe('1.0 KB · 结构解析失败');
  });

  it('getter 读取时刻求值：注入后改闭包变量，再求值取新值（locale 切换生效语义）', () => {
    let suffix = ' (truncated)';
    setHexUiTexts({ truncatedSuffix: () => suffix });
    expect(hexUiText('truncatedSuffix')).toBe(' (truncated)');
    suffix = '（截断）'; // 模拟 locale 切换（getter 闭包内现取）
    expect(hexUiText('truncatedSuffix')).toBe('（截断）');
  });

  it('部分注入只覆盖所列键，未列键回落缺省英文', () => {
    setHexUiTexts({ cancel: () => zhGetter('cancel') });
    expect(hexUiText('cancel')).toBe('取消');
    expect(hexUiText('gotoPlaceholder')).toBe('Go to (0x10 or 16)');
  });

  it('null 解绑恢复缺省英文', () => {
    setHexUiTexts({ cancel: () => zhGetter('cancel') });
    expect(hexUiText('cancel')).toBe('取消');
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

  it('注入 zh 后新建实例渲染 zh（装配恒注入 → zh locale 渲染输出与原中文逐字节等价）', () => {
    setHexUiTexts({
      gotoPlaceholder: () => zhGetter('gotoPlaceholder'),
      gotoAria: () => zhGetter('gotoAria'),
      searchPlaceholder: () => zhGetter('searchPlaceholder'),
      searchAria: () => zhGetter('searchAria'),
      caseToggleAria: () => zhGetter('caseToggleAria'),
      prevHitAria: () => zhGetter('prevHitAria'),
      nextHitAria: () => zhGetter('nextHitAria'),
      cancel: () => zhGetter('cancel')
    });
    const { inst, target } = setup();
    const goto = target.querySelector('.vv-hex-goto') as HTMLInputElement;
    const cancel = target.querySelector('.vv-hex-search-cancel') as HTMLButtonElement;
    expect(goto.placeholder).toBe('跳转 (0x10 或 16)');
    expect(goto.getAttribute('aria-label')).toBe('跳转到偏移');
    expect(cancel.textContent).toBe('取消');
    inst.destroy();
    target.remove();
  });
});
