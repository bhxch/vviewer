// rendererLabels.test.ts — vscode 侧内置渲染器 label 目录键化锚（registry label 族，
// L1 族①）。断言三面：①label 取目录值（zh 值与包内被替换的中文字面量逐字节等价
// ——frontend-conventions §3.2，zh 渲染输出零变化）；②getter 读取时刻求值（locale
// 切换后新读取即新值——spread 会把 getter 固化为静态值，故本锚同时锁「包装后读取」
// 而非「包装时求值」）；③未列入键表的渲染器原样返回（markdown / pdf / jsonl——
// label 已是通行专名或英文）。机制体与 apps/web/src/lib/rendererLabels.ts 同源复制
// （vscode 不 import apps/web——机制体复制适配，两端测试同构互为镜像锚）。
import { afterEach, describe, expect, it } from 'vitest';
import { codeRenderer } from '@bhxch/vviewer-render-text';
import { htmlRenderer } from '@bhxch/vviewer-render-text/html';
import { imageRenderer } from '@bhxch/vviewer-render-media';
import { avRenderer } from '@bhxch/vviewer-render-media/av';
import { hexRenderer } from '@bhxch/vviewer-render-binary';
import { markdownRenderer } from '@bhxch/vviewer-markdown';
import { withLocalizedLabel } from '../src/webview/rendererLabels';
import { setLocale } from '../src/i18n/core';
import { zhCN } from '../src/i18n/catalogs/zh-CN';
import { en } from '../src/i18n/catalogs/en';

afterEach(() => {
  setLocale('en');
});

describe('withLocalizedLabel（内置渲染器 label 的目录派生 · 扩展侧）', () => {
  it('zh locale：label 取目录值（与包内中文字面量逐字节等价）', () => {
    setLocale('zh-CN');
    expect(withLocalizedLabel(codeRenderer).label).toBe(zhCN['viewer.renderer.code']);
    expect(withLocalizedLabel(codeRenderer).label).toBe('代码/文本');
    expect(withLocalizedLabel(htmlRenderer).label).toBe(zhCN['viewer.renderer.html']);
    expect(withLocalizedLabel(htmlRenderer).label).toBe('HTML 预览');
    expect(withLocalizedLabel(imageRenderer).label).toBe('图片');
    expect(withLocalizedLabel(avRenderer).label).toBe('音视频');
    expect(withLocalizedLabel(hexRenderer).label).toBe(zhCN['viewer.renderer.hex']);
    expect(withLocalizedLabel(hexRenderer).label).toBe('二进制');
  });

  it('en locale：label 取英文目录值（此前 en 下渲染出中文——错误卡 open-as 动作钮中英混排）', () => {
    setLocale('en');
    expect(withLocalizedLabel(htmlRenderer).label).toBe(en['viewer.renderer.html']);
    expect(withLocalizedLabel(htmlRenderer).label).toBe('HTML preview');
    expect(withLocalizedLabel(codeRenderer).label).toBe(en['viewer.renderer.code']);
    expect(withLocalizedLabel(codeRenderer).label).toBe('Code / Text');
    expect(withLocalizedLabel(hexRenderer).label).toBe('Binary');
  });

  it('getter 读取时刻求值（locale 切换后新读取即新值，非包装时快照）', () => {
    setLocale('zh-CN');
    const wrapped = withLocalizedLabel(htmlRenderer);
    expect(wrapped.label).toBe('HTML 预览');
    setLocale('en');
    expect(wrapped.label).toBe('HTML preview');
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
