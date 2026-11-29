// uiTexts.test.ts — L1 族③（closure Task 11）：jsonl 卡 + code 视图文案 setter 缝单测。
//
// 缝形态（与 hexUiTexts.test.ts / closure Task 9、doc uiTexts.test.ts / Task 10 同构）：
// per-模块单缝 `setJsonlUiTexts` / `setCodeUiTexts`（partial getter 对象 | null），
// 包内英文缺省，双端装配注入目录 getter（catalogs `text.*` 键域，双端对称）。
// getter 为读取时刻求值纪律（T9/T10 同款）——注入函数体内现取当下 locale 译文。
//
// 断言面（候选3/C3 裁决：zh 值断言迁 app 侧 packageUiTexts.test.ts 直读 catalog，
// 包内不留同源 zh 值表——包测试不得 import apps，值表漂移风险的机制化正解）：
// ① 缺省英文：jsonlUiText/codeUiText 逐键 + 带参键骨架 {占位符} 插值；
// ② getter 机制：读取时刻求值 / 部分注入回落 / null 解绑（sentinel 值注入，
//    非目录值；模块级全局态用后即清）；
// ③ DOM：jsonl 全量模式经 jsonlRenderer.render 直 render（failed/oversize 徽标、
//    状态条拼串、状态条 title）——缺省英文 + sentinel 注入两态（渲染接线读缝，
//    zh 值面归 app 侧）。code 视图的 DOM 面（超限提示条/扫描进度条）由 code.test.ts
//    既有断言组覆盖（随缺省英文调整），errorMetaName 消费点在远程高亮错误卡
//    （mock 面重，缝级断言承接口径）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Detection, FileSource } from '@bhxch/vviewer-core';
import { attachHighlightClient } from '../src/code';
import { codeUiText, setCodeUiTexts } from '../src/code/uiTexts';
import { jsonlRenderer, jsonlUiText, setJsonlUiTexts } from '../src/jsonl/index';

const source: FileSource = {
  storeId: 'local',
  storeLabel: 'local',
  path: '/x.jsonl',
  name: 'x.jsonl',
  store: {} as FileSource['store']
};
const det: Detection = { ext: 'jsonl', encoding: 'utf-8' };
const enc = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

/** jsdom 无 ResizeObserver，stub 之（jsonl-render.test.ts 同款） */
function stubResizeObserver(): void {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  );
}


afterEach(() => {
  // 模块级缝用后即清：缺省态不泄漏到同文件其他用例
  setJsonlUiTexts(null);
  setCodeUiTexts(null);
  attachHighlightClient(null);
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('jsonlUiText：缺省英文（包独立消费缺省，非显示面契约）', () => {
  it('静态键逐键英文缺省', () => {
    expect(jsonlUiText('streamLimitSuffix')).toBe(' · Streaming limit reached; consider opening as hex');
    expect(jsonlUiText('statusTitle')).toBe('Failed lines are counted progressively while scrolling');
    expect(jsonlUiText('badgeParseFailed')).toBe('Parse failed');
    expect(jsonlUiText('badgeLineTruncated')).toBe('Line too long, truncated (first 64KB)');
    expect(jsonlUiText('badgeLineOversize')).toBe('Line too large (>1MB)');
    expect(jsonlUiText('expandAll')).toBe('Expand all');
  });

  it('带参键骨架占位符插值（{count}）', () => {
    expect(jsonlUiText('failedBadge', { count: 2 })).toBe(' · 2 line(s) failed to parse');
    expect(jsonlUiText('capNotice', { count: 400 })).toBe('Display truncated (400 lines)');
    expect(jsonlUiText('totalLines', { count: 3 })).toBe('3 lines in total');
    expect(jsonlUiText('loadedLines', { count: 2048 })).toBe('2048 lines loaded');
  });
});

describe('codeUiText：缺省英文（包独立消费缺省，非显示面契约）', () => {
  it('静态键英文缺省；带参键骨架 {占位符} 插值', () => {
    expect(codeUiText('errorMetaName')).toBe('Code');
    expect(codeUiText('plainNotice', { mb: 200 })).toBe(
      'File exceeds 200MB, shown as plain text with virtual scrolling (no syntax highlighting)'
    );
    expect(codeUiText('lazyNotice', { mb: 2 })).toBe(
      'File exceeds 2MB, lazy highlighting for the visible region (parsed incrementally while scrolling; coloring follows shortly)'
    );
    expect(codeUiText('streamLimitNotice', { mb: 512 })).toBe(
      'File exceeds 512MB, streaming render limit reached (index stopped advancing); consider opening as hex'
    );
    expect(codeUiText('scanPercent', { percent: 42 })).toBe('Scanning 42%');
    expect(codeUiText('scanKb', { kb: 7 })).toBe('Scanning · 7 KB scanned');
    expect(codeUiText('scanHitsSuffix', { hits: 3 })).toBe(' (3 hits)');
  });
});

describe('setJsonlUiTexts / setCodeUiTexts：注入 getter 机制（sentinel 值；zh 值面归 app 侧锚）', () => {
  it('getter 读取时刻求值：注入后改闭包变量，再求值取新值（locale 切换生效语义）', () => {
    let expand = 'SENTINEL-expand-before';
    setJsonlUiTexts({ expandAll: () => expand });
    expect(jsonlUiText('expandAll')).toBe('SENTINEL-expand-before');
    expand = 'SENTINEL-expand-after'; // 模拟 locale 切换（getter 闭包内现取）
    expect(jsonlUiText('expandAll')).toBe('SENTINEL-expand-after');
  });

  it('部分注入只覆盖所列键，未列键回落缺省英文', () => {
    setJsonlUiTexts({ expandAll: () => 'SENTINEL-expand-all' });
    expect(jsonlUiText('expandAll')).toBe('SENTINEL-expand-all');
    expect(jsonlUiText('badgeParseFailed')).toBe('Parse failed');
    setCodeUiTexts({ errorMetaName: () => 'SENTINEL-error-meta' });
    expect(codeUiText('errorMetaName')).toBe('SENTINEL-error-meta');
    expect(codeUiText('scanPercent', { percent: 1 })).toBe('Scanning 1%');
  });

  it('null 解绑恢复缺省英文（注 sentinel → 解绑 → 回缺省）', () => {
    setJsonlUiTexts({ expandAll: () => 'SENTINEL-expand-all' });
    setCodeUiTexts({ errorMetaName: () => 'SENTINEL-error-meta' });
    expect(jsonlUiText('expandAll')).toBe('SENTINEL-expand-all');
    expect(codeUiText('errorMetaName')).toBe('SENTINEL-error-meta');
    setJsonlUiTexts(null);
    setCodeUiTexts(null);
    expect(jsonlUiText('expandAll')).toBe('Expand all');
    expect(codeUiText('errorMetaName')).toBe('Code');
  });
});

describe('renderJsonl DOM：徽标/状态条/状态条 title 读缝求值（全量模式）', () => {
  /** jsonlRenderer.render 按 Renderer 接口返回 RenderedInstance；getMeta 为鸭子扩展 */
  type JsonlInstance = ReturnType<typeof jsonlRenderer.render> extends Promise<infer T> ? T : never;

  it('缺省英文：failed/oversize 徽标与状态条为英文', async () => {
    stubResizeObserver();
    const oversize = 'x'.repeat(1_048_576);
    const text = '{"a":1}\nnot json\n' + oversize + '\n';
    const host = document.createElement('div');
    document.body.append(host);
    const inst = (await jsonlRenderer.render(enc(text), host, source, det)) as JsonlInstance;
    const cards = host.querySelectorAll('.vv-jsonl-card');
    expect(cards.length).toBe(3);
    expect(cards[1]!.querySelector('.vv-jsonl-badge')?.textContent).toBe('Parse failed');
    expect(cards[2]!.querySelector('.vv-jsonl-badge')?.textContent).toBe('Line too large (>1MB)');
    expect(host.querySelector('.vv-jsonl-status')?.textContent).toBe('3 lines in total · 1 line(s) failed to parse');
    inst.destroy();
  });

  it('注入非缺省值后新建实例渲染注入值（DOM 接线读缝求值；zh 值面归 app 侧锚）', async () => {
    stubResizeObserver();
    setJsonlUiTexts({
      badgeParseFailed: () => 'SENTINEL-parse-failed',
      badgeLineOversize: () => 'SENTINEL-line-oversize',
      totalLines: (params) => `SENTINEL-total/${params?.count}`,
      failedBadge: (params) => ` · SENTINEL-failed/${params?.count}`,
      statusTitle: () => 'SENTINEL-status-title'
    });
    const oversize = 'x'.repeat(1_048_576);
    const text = '{"a":1}\nnot json\n' + oversize + '\n';
    const host = document.createElement('div');
    document.body.append(host);
    const inst = (await jsonlRenderer.render(enc(text), host, source, det)) as JsonlInstance;
    const cards = host.querySelectorAll('.vv-jsonl-card');
    expect(cards[1]!.querySelector('.vv-jsonl-badge')?.textContent).toBe('SENTINEL-parse-failed');
    expect(cards[2]!.querySelector('.vv-jsonl-badge')?.textContent).toBe('SENTINEL-line-oversize');
    const status = host.querySelector('.vv-jsonl-status')!;
    expect(status.textContent).toBe('SENTINEL-total/3 · SENTINEL-failed/1');
    expect(status.getAttribute('title')).toBe('SENTINEL-status-title');
    inst.destroy();
  });
});
