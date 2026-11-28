// catalogs/en/av.ts — av 域 en 目录（D15：全量覆盖，占位符与 zh 一致）。
// L1 族③ closure Task 11：render-media ArtPlayer notice / fatal 句式 setter 缝的
// en 侧渲染值（与包内缺省英文同文；zh 侧逐字节等价于被替换的中文字面量，见
// zh-CN/av.ts 同段注释）。
export const domain = 'av' as const;

export const messages = {
  'av.notice.loaderFailed': 'Stream player failed to load: {message}',
  'av.fatal.hls': 'HLS stream error: {details}',
  'av.fatal.hlsUnknown': 'HLS stream error: unknown error',
  'av.fatal.mpegts': 'Stream playback error ({errorType}); playback stopped'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
