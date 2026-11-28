// uiTexts.test.ts — L1 族③（closure Task 11）：jsonl 卡 + code 视图文案 setter 缝单测。
//
// 缝形态（与 hexUiTexts.test.ts / closure Task 9、doc uiTexts.test.ts / Task 10 同构）：
// per-模块单缝 `setJsonlUiTexts` / `setCodeUiTexts`（partial getter 对象 | null），
// 包内英文缺省，双端装配注入目录 getter（catalogs `text.*` 键域，双端对称）。
// getter 为读取时刻求值纪律（T9/T10 同款）——注入函数体内现取当下 locale 译文。
//
// 断言面：
// ① 缺省英文：jsonlUiText/codeUiText 逐键 + 带参键骨架 {占位符} 插值；
// ② 注入 zh 求值：逐字节比对双端 catalogs text.* zh 值（与
//    apps/web/src/lib/i18n/catalogs/zh-CN/text.ts 同源手工镜像，即被替换的包内
//    中文字面量本体）；
// ③ 读取时刻求值 / ④ 部分注入回落 / ⑤ null 解绑（模块级全局态用后即清）；
// ⑥ DOM：jsonl 全量模式经 jsonlRenderer.render 直 render（failed/oversize 徽标、
//    状态条「共 N 行 · N 行解析失败」、状态条 title）——zh 注入后逐字节等价。
//    code 视图的 DOM 面（超限提示条/扫描进度条）由 code.test.ts 既有断言组覆盖
//    （随缺省英文调整），errorMetaName 消费点在远程高亮错误卡（mock 面重，缝级
//    断言承接口径）。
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

/** zh 值镜像（双端 catalogs text.* 的 zh 值逐字节同源——改目录须同步此处）。 */
function zhGetter(key: string, params?: Record<string, string | number>): string {
  const zh: Record<string, string> = {
    // —— jsonl（10 键）——
    streamLimitSuffix: ' · 已达流式上限，建议以 hex 打开',
    statusTitle: '失败行数随滚动解析渐进统计',
    failedBadge: ' · {count} 行解析失败',
    badgeParseFailed: '解析失败',
    badgeLineTruncated: '行过长，已截断（前 64KB）',
    badgeLineOversize: '行过大（>1MB）',
    capNotice: '已截断显示（{count} 行）',
    expandAll: '展开全部',
    totalLines: '共 {count} 行',
    loadedLines: '已加载 {count} 行',
    // —— code（7 键）——
    plainNotice: '文件超过 {mb}MB，已按纯文本虚拟滚动显示（不做语法高亮）',
    lazyNotice: '文件超过 {mb}MB，已按可视区懒高亮显示（滚动到即增量解析，稍候即着色）',
    streamLimitNotice: '文件超过 {mb}MB，已达流式渲染上限（索引停止推进），建议以 hex 打开',
    scanPercent: '扫描中 {percent}%',
    scanKb: '扫描中 · 已扫描 {kb} KB',
    scanHitsSuffix: '（已命中 {hits} 处）',
    errorMetaName: '代码'
  };
  const tpl = zh[key];
  if (tpl === undefined) throw new Error(`zh 镜像缺键：${key}`);
  if (!params) return tpl;
  return tpl.replaceAll(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** zh 全键注入（两缝各一；getter 读取时刻求值形态与装配一致） */
function injectZh(): void {
  setJsonlUiTexts({
    streamLimitSuffix: () => zhGetter('streamLimitSuffix'),
    statusTitle: () => zhGetter('statusTitle'),
    failedBadge: (params) => zhGetter('failedBadge', params),
    badgeParseFailed: () => zhGetter('badgeParseFailed'),
    badgeLineTruncated: () => zhGetter('badgeLineTruncated'),
    badgeLineOversize: () => zhGetter('badgeLineOversize'),
    capNotice: (params) => zhGetter('capNotice', params),
    expandAll: () => zhGetter('expandAll'),
    totalLines: (params) => zhGetter('totalLines', params),
    loadedLines: (params) => zhGetter('loadedLines', params)
  });
  setCodeUiTexts({
    plainNotice: (params) => zhGetter('plainNotice', params),
    lazyNotice: (params) => zhGetter('lazyNotice', params),
    streamLimitNotice: (params) => zhGetter('streamLimitNotice', params),
    scanPercent: (params) => zhGetter('scanPercent', params),
    scanKb: (params) => zhGetter('scanKb', params),
    scanHitsSuffix: (params) => zhGetter('scanHitsSuffix', params),
    errorMetaName: () => zhGetter('errorMetaName')
  });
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

describe('setJsonlUiTexts / setCodeUiTexts：注入 zh getter 求值（读取时刻求值纪律）', () => {
  it('注入后逐键 zh 求值（与被替换的包内中文字面量逐字节等价）', () => {
    injectZh();
    expect(jsonlUiText('streamLimitSuffix')).toBe(' · 已达流式上限，建议以 hex 打开');
    expect(jsonlUiText('statusTitle')).toBe('失败行数随滚动解析渐进统计');
    expect(jsonlUiText('failedBadge', { count: 1 })).toBe(' · 1 行解析失败');
    expect(jsonlUiText('badgeParseFailed')).toBe('解析失败');
    expect(jsonlUiText('badgeLineTruncated')).toBe('行过长，已截断（前 64KB）');
    expect(jsonlUiText('badgeLineOversize')).toBe('行过大（>1MB）');
    expect(jsonlUiText('capNotice', { count: 400 })).toBe('已截断显示（400 行）');
    expect(jsonlUiText('expandAll')).toBe('展开全部');
    expect(jsonlUiText('totalLines', { count: 3 })).toBe('共 3 行');
    expect(jsonlUiText('loadedLines', { count: 2048 })).toBe('已加载 2048 行');
    expect(codeUiText('errorMetaName')).toBe('代码');
    expect(codeUiText('plainNotice', { mb: 200 })).toBe('文件超过 200MB，已按纯文本虚拟滚动显示（不做语法高亮）');
    expect(codeUiText('lazyNotice', { mb: 2 })).toBe('文件超过 2MB，已按可视区懒高亮显示（滚动到即增量解析，稍候即着色）');
    expect(codeUiText('streamLimitNotice', { mb: 512 })).toBe('文件超过 512MB，已达流式渲染上限（索引停止推进），建议以 hex 打开');
    expect(codeUiText('scanPercent', { percent: 42 })).toBe('扫描中 42%');
    expect(codeUiText('scanKb', { kb: 7 })).toBe('扫描中 · 已扫描 7 KB');
    expect(codeUiText('scanHitsSuffix', { hits: 3 })).toBe('（已命中 3 处）');
  });

  it('getter 读取时刻求值：注入后改闭包变量，再求值取新值（locale 切换生效语义）', () => {
    let expand = 'Expand all';
    setJsonlUiTexts({ expandAll: () => expand });
    expect(jsonlUiText('expandAll')).toBe('Expand all');
    expand = '展开全部'; // 模拟 locale 切换（getter 闭包内现取）
    expect(jsonlUiText('expandAll')).toBe('展开全部');
  });

  it('部分注入只覆盖所列键，未列键回落缺省英文', () => {
    setJsonlUiTexts({ expandAll: () => zhGetter('expandAll') });
    expect(jsonlUiText('expandAll')).toBe('展开全部');
    expect(jsonlUiText('badgeParseFailed')).toBe('Parse failed');
    setCodeUiTexts({ errorMetaName: () => zhGetter('errorMetaName') });
    expect(codeUiText('errorMetaName')).toBe('代码');
    expect(codeUiText('scanPercent', { percent: 1 })).toBe('Scanning 1%');
  });

  it('null 解绑恢复缺省英文', () => {
    injectZh();
    expect(jsonlUiText('expandAll')).toBe('展开全部');
    expect(codeUiText('errorMetaName')).toBe('代码');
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

  it('注入 zh 后新建实例渲染 zh（装配恒注入 → zh locale 渲染输出与原中文逐字节等价）', async () => {
    stubResizeObserver();
    injectZh();
    const oversize = 'x'.repeat(1_048_576);
    const text = '{"a":1}\nnot json\n' + oversize + '\n';
    const host = document.createElement('div');
    document.body.append(host);
    const inst = (await jsonlRenderer.render(enc(text), host, source, det)) as JsonlInstance;
    const cards = host.querySelectorAll('.vv-jsonl-card');
    expect(cards[1]!.querySelector('.vv-jsonl-badge')?.textContent).toBe('解析失败');
    expect(cards[2]!.querySelector('.vv-jsonl-badge')?.textContent).toBe('行过大（>1MB）');
    const status = host.querySelector('.vv-jsonl-status')!;
    expect(status.textContent).toBe('共 3 行 · 1 行解析失败');
    expect(status.getAttribute('title')).toBe('失败行数随滚动解析渐进统计');
    inst.destroy();
  });
});
