// catalogs/zh-CN/av.ts — av 域目录（L1 族③，closure Task 11：render-media 包
// ArtPlayer notice / fatal 句式——loader 装配失败 notice 1 + HLS fatal 骨架与未知档
// 2 + mpegts fatal 1）。包内形态：vviewer-render-media 零 i18n 依赖，包内英文缺省 +
// setStreamLoaderFailedNoticeText / setHlsFatalText / setMpegtsFatalText 三缝（getter
// 读取时刻求值）——装配时经 viewer.ts 注入 getter。zh 值与被替换的包内中文字面量
// **逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染输出零变化。
//
// notice 的 {message} 槽承载 raw message 或 media 域码（media.mse-unsupported 守卫
// throw，T6 码先行）——码形态由装配 getter 以 isMediaErrorCode 分流缝内求译文
// （errors.media.*，键见 errors 域同段）。fatal 句式产出进媒体播放失败错误卡 detail
// 的 {message} 槽（errors.card.mediaPlaybackFailed 句式同链上游）。
export const domain = 'av' as const;

export const messages = {
  'av.notice.loaderFailed': '流播放器加载失败：{message}',
  'av.fatal.hls': 'HLS 流错误：{details}',
  'av.fatal.hlsUnknown': 'HLS 流错误：未知错误',
  'av.fatal.mpegts': '流播放错误（{errorType}），播放已终止'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
