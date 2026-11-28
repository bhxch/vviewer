// catalogs/en/lightbox.ts — lightbox 域 en 目录（D15：全量覆盖，占位符与 zh 一致）。
// L1 族③ closure Task 11：灯箱控制钮 aria setter 缝的 en 侧渲染值（与包内缺省英文
// 同文；zh 侧逐字节等价于被替换的中文字面量，见 zh-CN/lightbox.ts 同段注释）。
export const domain = 'lightbox' as const;

export const messages = {
  'lightbox.aria.prev': 'Previous image',
  'lightbox.aria.next': 'Next image',
  'lightbox.aria.zoomOut': 'Zoom out',
  'lightbox.aria.zoomIn': 'Zoom in',
  'lightbox.aria.reset': 'Reset view',
  'lightbox.aria.close': 'Close'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
