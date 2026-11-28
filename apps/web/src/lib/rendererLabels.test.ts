// rendererLabels.test.ts — 内置渲染器 label 目录键化锚（registry label 族）。
// 断言三面：①label 取目录值（zh 值与包内被替换的中文字面量逐字节等价——§3.2）；
// ②getter 读取时刻求值（locale 切换后新读取即新值——spread 会把 getter 固化为
// 静态值，故本锚同时锁「包装后读取」而非「包装时求值」）；③未列入键表的渲染器
// 原样返回（图表渲染器 / markdown / pdf / jsonl——label 已是通行专名或英文）。
import { afterEach, describe, expect, it } from 'vitest';
import { codeRenderer } from '@bhxch/vviewer-render-text';
import { htmlRenderer } from '@bhxch/vviewer-render-text/html';
import { hexRenderer } from '@bhxch/vviewer-render-binary';
import { markdownRenderer } from '@bhxch/vviewer-markdown';
import { errorRenderer } from '@bhxch/vviewer-core';
import { withLocalizedLabel } from './rendererLabels';
import { setLocaleInternal } from './i18n/core';
import { messages as zhViewer } from './i18n/catalogs/zh-CN/viewer';
import { messages as enViewer } from './i18n/catalogs/en/viewer';

afterEach(() => {
  setLocaleInternal('zh-CN');
});

describe('withLocalizedLabel（内置渲染器 label 的目录派生）', () => {
  it('zh locale：label 取目录值（与包内中文字面量逐字节等价）', () => {
    setLocaleInternal('zh-CN');
    expect(withLocalizedLabel(codeRenderer).label).toBe(zhViewer['viewer.renderer.code']);
    expect(withLocalizedLabel(codeRenderer).label).toBe('代码/文本');
    expect(withLocalizedLabel(htmlRenderer).label).toBe(zhViewer['viewer.renderer.html']);
    expect(withLocalizedLabel(hexRenderer).label).toBe(zhViewer['viewer.renderer.hex']);
  });

  it('en locale：label 取英文目录值（此前 en 下渲染出中文——错误卡动作钮中英混排）', () => {
    setLocaleInternal('en');
    expect(withLocalizedLabel(htmlRenderer).label).toBe(enViewer['viewer.renderer.html']);
    expect(withLocalizedLabel(htmlRenderer).label).toBe('HTML preview');
    expect(withLocalizedLabel(codeRenderer).label).toBe(enViewer['viewer.renderer.code']);
  });

  it('getter 读取时刻求值（locale 切换后新读取即新值，非包装时快照）', () => {
    setLocaleInternal('zh-CN');
    const wrapped = withLocalizedLabel(htmlRenderer);
    expect(wrapped.label).toBe('HTML 预览');
    setLocaleInternal('en');
    expect(wrapped.label).toBe('HTML preview');
  });

  it('第 10 键（error，L1 族①扩展 B）：errorRenderer label 目录派生（zh 逐字节等价 + en 直译）', () => {
    setLocaleInternal('zh-CN');
    expect(withLocalizedLabel(errorRenderer).label).toBe(zhViewer['viewer.renderer.error']);
    expect(withLocalizedLabel(errorRenderer).label).toBe('错误');
    setLocaleInternal('en');
    expect(withLocalizedLabel(errorRenderer).label).toBe(enViewer['viewer.renderer.error']);
    expect(withLocalizedLabel(errorRenderer).label).toBe('Error');
  });

  it('未列入键表的渲染器原样返回（markdown label 本身即英文；身份不变）', () => {
    expect(withLocalizedLabel(markdownRenderer)).toBe(markdownRenderer);
  });

  it('其余字段原样透传（id / extensions / altExtensions 不受影响）', () => {
    const wrapped = withLocalizedLabel(codeRenderer);
    expect(wrapped.id).toBe(codeRenderer.id);
    expect(wrapped.extensions).toEqual(codeRenderer.extensions);
    expect(wrapped.altExtensions).toEqual(codeRenderer.altExtensions);
    expect(typeof wrapped.render).toBe('function');
  });
});
