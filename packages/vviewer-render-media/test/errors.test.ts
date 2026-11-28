// errors.test.ts — L6 收官批 Task 6（design 2026-11-28 §5.1/M21 族⑤，plan Task 6）：
// render-media 8 码锚——av.ts videoErrorMessage 五档映射改码（经 setMediaPlaybackFailedText
// 缝 {message} 槽求值，缝签名不变产出语义变）、MSE 守卫 throw 码化、image.ts 双 seam
// 废除改码。zh 用户文案 = 双端 catalogs `errors.media.*` 键值（zh 与被替换中文串逐字节
// 等价），包内保持零 i18n 依赖。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileSource } from '@bhxch/vviewer-core';
import { mediaError, MEDIA_ERROR_CODES, isMediaError, isMediaErrorCode, type MediaErrorCode } from '../src/errors';
import { videoErrorMessage, mediaPlaybackFailedText, setMediaPlaybackFailedText } from '../src/av';
import { imageRenderer, sanitizeSvg } from '../src/image';
import { errorMessageOf } from '@bhxch/vviewer-core';

// ---------- 断言装置 ----------

/** 同步捕获（throw 身份断言用） */
function captureSync(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('预期同步 throw，未抛');
}

/** 码身份断言：isMediaError 收窄命中 + code 精确 + params 形态（缺省 undefined） */
function expectCoded(err: unknown, code: MediaErrorCode, params?: Record<string, string | number>): void {
  expect(isMediaError(err), `应判为 media 族有码错误，实际：${String(err)}`).toBe(true);
  expect((err as { code?: unknown }).code).toBe(code);
  expect((err as { params?: unknown }).params).toEqual(params);
}

// ---------- 码单源身份 ----------

describe('media 码单源（src/errors.ts）', () => {
  it('码清单 9 成员（五档映射 + MSE 守卫 + 本地 HLS 守卫 + 图片解码 + SVG 解析）', () => {
    expect(MEDIA_ERROR_CODES).toEqual([
      'media.err-aborted',
      'media.err-network',
      'media.err-decode',
      'media.err-src-unsupported',
      'media.err-unknown',
      'media.mse-unsupported',
      'media.local-hls-unsupported',
      'media.decode-failed',
      'media.svg-parse-failed'
    ]);
  });

  it('isMediaErrorCode：清单成员命中 / 非成员与非串排除', () => {
    expect(isMediaErrorCode('media.err-decode')).toBe(true);
    expect(isMediaErrorCode('media.nope')).toBe(false);
    expect(isMediaErrorCode(null)).toBe(false);
    expect(isMediaErrorCode(3)).toBe(false);
  });

  it('mediaError 构造器：message 兜底 = code；isMediaError 收窄', () => {
    const e = mediaError('media.decode-failed');
    expect(e.message).toBe('media.decode-failed');
    expectCoded(e, 'media.decode-failed');
    expect(isMediaErrorCode(e.code)).toBe(true);
  });
});

// ---------- videoErrorMessage 五档映射改码（M21 族⑤：形态照 MediaError DOM 常量语义）----------

describe('videoErrorMessage：HTMLMediaElement error code → media 域码', () => {
  it('code 1-4 照 DOM 常量语义映射，default 档 err-unknown', () => {
    expect(videoErrorMessage(1)).toBe('media.err-aborted');
    expect(videoErrorMessage(2)).toBe('media.err-network');
    expect(videoErrorMessage(3)).toBe('media.err-decode');
    expect(videoErrorMessage(4)).toBe('media.err-src-unsupported');
    expect(videoErrorMessage(undefined)).toBe('media.err-unknown');
    expect(videoErrorMessage(null)).toBe('media.err-unknown');
  });

  it('映射码全部是域清单成员（缝求值键 `errors.<code>` 对齐目录）', () => {
    for (const code of [1, 2, 3, 4, undefined, null].map((c) => videoErrorMessage(c as number | null | undefined))) {
      expect(isMediaErrorCode(code), code).toBe(true);
    }
  });
});

// ---------- setMediaPlaybackFailedText 缝：{message} 槽改缝内求值（签名不变）----------

describe('setMediaPlaybackFailedText 缝（签名不变；{message} 槽现承载 media.err-* 码或运行期 message）', () => {
  afterEach(() => {
    setMediaPlaybackFailedText(null);
  });

  it('缺省英文句式原样包 {message}（缝未装配面回落不静默；码形态下独立消费方见 raw code）', () => {
    expect(mediaPlaybackFailedText('boom')).toBe('Unable to play this media: boom');
    expect(mediaPlaybackFailedText('media.err-decode')).toBe('Unable to play this media: media.err-decode');
  });

  it('注入 getter 后取注入值；传 null 恢复缺省（复位语义不变）', () => {
    setMediaPlaybackFailedText((message) => `n：${message}`);
    expect(mediaPlaybackFailedText('boom')).toBe('n：boom');
    setMediaPlaybackFailedText(null);
    expect(mediaPlaybackFailedText('boom')).toBe('Unable to play this media: boom');
  });
});

// ---------- image.ts 双 seam 废除改码（throw 链 + 超时兜底卡双点同源经码身份）----------

describe('image.ts 码化（seam 废除：setImageDecodeFailedText/setSvgParseFailedText）', () => {
  function fakeSource(name: string, _type: string): FileSource {
    return {
      storeId: 'localfiles:s', storeLabel: 's', path: name, name,
      store: { id: 'x', displayName: () => 'x', listChildren: async () => [], read: async () => new Uint8Array() }
    };
  }

  it('解码校验失败 throw → media.decode-failed（dispatcher 错误卡经 errorMessageOf 求值）', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    (HTMLImageElement.prototype as { decode?: unknown }).decode = () =>
      Promise.reject(new DOMException('bad', 'EncodingError'));
    const thrown = await imageRenderer
      .render(new Uint8Array(8), target, fakeSource('broken.jpg', 'image/jpeg'), { ext: 'jpg' } as never)
      .then(() => null, (e: unknown) => e);
    expectCoded(thrown, 'media.decode-failed');
    // 缝未装配（core 独立消费）回落 message=code；装配后按 `errors.media.decode-failed` 译文
    expect(errorMessageOf(thrown)).toBe('media.decode-failed');
    target.replaceChildren();
  });

  it('超时兜底卡 detail 与 throw 面同码同源（errorMessageOf 求值后同句）', async () => {
    vi.useFakeTimers();
    const target = document.createElement('div');
    document.body.append(target);
    (HTMLImageElement.prototype as { decode?: unknown }).decode = () => new Promise(() => {});
    const p = imageRenderer.render(new Uint8Array(8), target, fakeSource('slow.png', 'image/png'), { ext: 'png' } as never);
    await vi.advanceTimersByTimeAsync(10_000);
    const instance = await p;
    (target.querySelector('.vv-image img') as HTMLImageElement).dispatchEvent(new Event('error'));
    const detail = target.querySelector('.vv-error-card .vv-error-detail')?.textContent;
    expect(detail, '兜底卡 detail 与 throw 面同码（未装配缝时均为 code）').toBe('media.decode-failed');
    instance.destroy();
    vi.useRealTimers();
    target.replaceChildren();
  });

  it('sanitizeSvg 解析失败 → media.svg-parse-failed', () => {
    expectCoded(captureSync(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg">')), 'media.svg-parse-failed');
    expect(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>')).not.toThrow();
  });
});
