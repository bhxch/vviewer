// errorCardText.test.ts — 超大输入降级卡文案族注入缝（i18n 域 markdown）。
//
// 双面契约（frontend-conventions §5 边界⑥）：包单测锚**包内英文缺省**，app 侧注入链
// 渲染由 apps/web（装配点 viewer.ts）与 apps/vscode（assemble.ts）承接——两端各注入
// 各自目录值，zh 目录值与被替换的中文字面量逐字节等价（§3.2）→ zh locale 渲染输出
// 零变化。
//
// 本块另钉「传 null 恢复缺省」——注入缝的复位语义（否则一次注入后包内测试全被污染）。
import { afterEach, describe, expect, it } from 'vitest';
import {
  MARKUP_MAX_BYTES,
  markdownDegradedCardDetailText,
  markdownDegradedCardTitleText,
  markdownRenderer,
  setMarkdownDegradedCardDetailText,
  setMarkdownDegradedCardTitleText
} from '../src/markdownRenderer';

const SOURCE = {
  storeId: 's',
  storeLabel: '样本',
  path: 'demo.md',
  name: 'demo.md'
};
const DET = { ext: 'md', encoding: 'utf-8' as const };

afterEach(() => {
  setMarkdownDegradedCardTitleText(null);
  setMarkdownDegradedCardDetailText(null);
});

describe('降级卡文案族注入缝（包内英文缺省 + 复位语义）', () => {
  it('缺省为包内英文（独立消费方拿英文；apps/web 与 apps/vscode 恒注入目录值）', () => {
    expect(markdownDegradedCardTitleText()).toBe('File is too large, degraded display');
    expect(markdownDegradedCardDetailText(20)).toBe(
      'File exceeds 20MB, rich text rendering was skipped (to avoid blocking), degraded to plain text view.'
    );
  });

  it('注入 getter 后取注入值（app 注入链渲染的核）；传 null 恢复英文缺省', () => {
    setMarkdownDegradedCardTitleText(() => '文件过大，已降级显示');
    setMarkdownDegradedCardDetailText((size) => `文件超过 ${size}MB，富文本渲染已跳过（避免长时间阻塞），已降级为纯文本视图。`);

    expect(markdownDegradedCardTitleText()).toBe('文件过大，已降级显示');
    expect(markdownDegradedCardDetailText(20)).toBe(
      '文件超过 20MB，富文本渲染已跳过（避免长时间阻塞），已降级为纯文本视图。'
    );

    setMarkdownDegradedCardTitleText(null);
    setMarkdownDegradedCardDetailText(null);

    expect(markdownDegradedCardTitleText()).toBe('File is too large, degraded display');
    expect(markdownDegradedCardDetailText(20)).toContain('File exceeds 20MB');
  });

  it('降级卡渲染取注入值（缺省英文 → 注入后中文；大小门阈值经参数传入）', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const big = new Uint8Array(MARKUP_MAX_BYTES + 1); // 内容任意：守卫只看 byteLength

    // 缺省：包内英文（未注入时）
    const degraded = await markdownRenderer.render(big, target, SOURCE, DET);
    expect(target.querySelector('.vv-error-title')?.textContent).toBe(
      'File is too large, degraded display'
    );
    expect(target.querySelector('.vv-error-detail')?.textContent).toBe(
      'File exceeds 20MB, rich text rendering was skipped (to avoid blocking), degraded to plain text view.'
    );
    degraded.destroy();
    target.replaceChildren();

    // 注入：目录值上屏（zh 目录值与被替换的中文字面量逐字节等价）
    setMarkdownDegradedCardTitleText(() => '文件过大，已降级显示');
    setMarkdownDegradedCardDetailText(
      (size) => `文件超过 ${size}MB，富文本渲染已跳过（避免长时间阻塞），已降级为纯文本视图。`
    );
    const injected = await markdownRenderer.render(big, target, SOURCE, DET);
    expect(target.querySelector('.vv-error-title')?.textContent).toBe('文件过大，已降级显示');
    expect(target.querySelector('.vv-error-detail')?.textContent).toBe(
      '文件超过 20MB，富文本渲染已跳过（避免长时间阻塞），已降级为纯文本视图。'
    );
    injected.destroy();
    target.remove();
  });
});
