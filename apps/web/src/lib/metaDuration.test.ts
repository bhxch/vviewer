import { describe, expect, it } from 'vitest';
import { clockText } from './metaDuration';

// metaDuration.test.ts — D10 B-12 时长显示纯函数（评审 F2）：>1h 的 h:mm:ss 泛化
// 此前无锚（e2e MEDIA-13 只锚 2s WAV 的 0:02 与 mp4 亚秒档）；m:ss 段补纯函数边界。

describe('clockText：秒 → m:ss / h:mm:ss（MetaPanel 时长行通式）', () => {
  it('>1h 泛化 h:mm:ss：3661→1:01:01、3600→1:00:00、7325→2:02:05', () => {
    expect(clockText(3661)).toBe('1:01:01');
    expect(clockText(3600)).toBe('1:00:00');
    expect(clockText(7325)).toBe('2:02:05');
  });

  it('m:ss 段向下取整：0→0:00、59.9→0:59、60→1:00、119.99→1:59', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(59.9)).toBe('0:59');
    expect(clockText(60)).toBe('1:00');
    expect(clockText(119.99)).toBe('1:59');
  });

  // 现状边界注记（评审 F2，产品不改）：本函数直收亚秒恒落 0:00；亚秒档由 MetaPanel
  // durationText 承接（sec<1 → 目录 `{seconds} 秒`，toFixed(1)）。故 0.97s（toFixed(1)
  // → "1.0"）显示「1.0 秒」，恰 1.0s 起走本函数 → 「0:01」——「1.0 秒 ↔ 0:01」存在
  // 显示形态切换缝（且 0.95 因浮点 toFixed(1) 亦为 "0.9"），现状如此、非缺陷。
  it('亚秒直收落 0:00（亚秒档由组件 durationText 承接——现状注记见上）', () => {
    expect(clockText(0.16)).toBe('0:00');
    expect(clockText(0.97)).toBe('0:00');
  });
});
