// degradedViewLabels.test.ts — 降级视图标签显示词派生锚（错误卡族 {mode} 键化）。
// 断言：①zh 取目录值（与包内被替换的中文字面量逐字节等价——§3.2，zh 渲染输出零变化）；
// ②en 取英文目录值（此前包内传中文标签 → en locale 降级卡中英混排
// "degraded to 源码 view"）。
import { afterEach, describe, expect, it } from 'vitest';
import { degradedViewLabel } from './degradedViewLabels';
import { setLocaleInternal } from './i18n/core';

afterEach(() => {
  setLocaleInternal('zh-CN');
});

describe('degradedViewLabel（降级视图标签 → 目录显示词）', () => {
  it('zh locale：显示词取目录值（与包内被替换的中文字面量逐字节等价）', () => {
    setLocaleInternal('zh-CN');
    expect(degradedViewLabel('source')).toBe('源码');
    expect(degradedViewLabel('plainText')).toBe('纯文本');
  });

  it('en locale：英文显示词（en 下不混排中文）', () => {
    setLocaleInternal('en');
    expect(degradedViewLabel('source')).toBe('source');
    expect(degradedViewLabel('plainText')).toBe('plain text');
  });
});
