/**
 * media 域错误码单源（design 2026-11-28 L1-L9 M21 族⑤/§5.1，plan Task 6）：
 * render-media 包 av.ts videoErrorMessage 五档映射 + MSE 守卫 throw + image.ts
 * 双 seam 废除后的码清单 + 运行时收窄守卫 + 三行构造器（形态照 tree/errors.ts
 * 先例，per-package 自持码清单，不建跨包错误基建包）。本文件只产码与码身份——
 * **不持显示文案**：各码的用户文案 = 双端 catalogs `errors.media.*` 键值（apps/web
 * src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、vscode src/i18n/catalogs/{zh-CN,en}.ts），
 * zh 值与被替换的原中文串逐字节等价（frontend-conventions §3.2）；译文求值双通道：
 * ① throw 链码经 core dispatch/errors.ts errorMessageOf（dispatcher 错误卡 /
 * image.ts 超时兜底卡消费）；② av.ts 五档映射码经 setMediaPlaybackFailedText 缝的
 * {message} 槽求值（缝签名不变、产出语义变——双端装配 isMediaErrorCode 分流，
 * 非码 message（HLS/mpegts fatal 文案，遗留 L1）原样进句式）。
 *
 * err-* 五码形态照既有 MediaError DOM 常量语义（MEDIA_ERR_ABORTED=1 /
 * NETWORK=2 / DECODE=3 / SRC_NOT_SUPPORTED=4，kebab 转写 + media. 前缀，default
 * 档 = err-unknown）；mse-unsupported 的 ArtPlayer notice 面句式属族③ UI 文案
 * （Task 11 处理），码先行落位、目录键先行对齐。
 *
 * params 纪律：string/number only（与结构化克隆兼容，gitWorker 纪律同款）；
 * message 兜底 = code（无码路径降级可见，不静默）。
 */

import type { ErrorParams } from '@bhxch/vviewer-core';

/** media 域码清单（9 码：五档播放错误映射 + MSE 守卫 + 本地 HLS 守卫 + 图片解码 + SVG 解析）。 */
export const MEDIA_ERROR_CODES = [
  // HTMLMediaElement error code 五档映射（av.ts videoErrorMessage；经
  // setMediaPlaybackFailedText 缝 {message} 槽求值——形态照 MediaError DOM 常量语义）
  'media.err-aborted',
  'media.err-network',
  'media.err-decode',
  'media.err-src-unsupported',
  'media.err-unknown',
  // MSE 能力守卫（av.ts makeHlsLoader；ArtPlayer notice 面承接，句式族③ Task 11）
  'media.mse-unsupported',
  // 本地 HLS 守卫（av.ts render 本地 m3u8 throw——closure Task 11 T6 carry：原
  // LOCAL_HLS_UNSUPPORTED 静态文案缝废除改码，译文经 errorMessageOf →
  // errors.media.local-hls-unsupported）
  'media.local-hls-unsupported',
  // 图片解码失败（image.ts 解码校验 throw + 超时兜底卡双点同源——双 seam 废除改码）
  'media.decode-failed',
  // SVG 解析失败（image.ts sanitizeSvg throw——seam 废除改码）
  'media.svg-parse-failed'
] as const;

export type MediaErrorCode = (typeof MEDIA_ERROR_CODES)[number];

export function isMediaErrorCode(v: unknown): v is MediaErrorCode {
  return typeof v === 'string' && (MEDIA_ERROR_CODES as readonly string[]).includes(v);
}

export function isMediaError(
  e: unknown
): e is Error & { code: MediaErrorCode; params?: ErrorParams } {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return e instanceof Error && typeof code === 'string' && isMediaErrorCode(code);
}

/** media 有码错误构造器（message 兜底 = code；形态同 tree/errors.ts gitError）。 */
export function mediaError(
  code: MediaErrorCode,
  params?: ErrorParams
): Error & { code: MediaErrorCode; params?: ErrorParams } {
  const e = new Error(code);
  (e as { code?: string }).code = code;
  (e as { params?: ErrorParams }).params = params;
  return e as Error & { code: MediaErrorCode; params?: ErrorParams };
}
