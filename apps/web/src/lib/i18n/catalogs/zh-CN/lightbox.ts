// catalogs/zh-CN/lightbox.ts — lightbox 域目录（L1 族③，closure Task 11：markdown
// 灯箱控制钮 aria-label——导航 2 + 缩放 2 + 重置/关闭 2）。包内形态：
// vviewer-lightbox 零 i18n 依赖，包内英文缺省 + setLightboxUiTexts 单缝（6 键聚一份
// LightboxUiTexts 记录，getter 读取时刻求值）——装配时经 viewer.ts 注入 getter。
// zh 值与被替换的包内中文字面量**逐字节等价**（frontend-conventions §3.2）→ zh
// locale 渲染输出零变化，既有 e2e 中文锚不翻。
export const domain = 'lightbox' as const;

export const messages = {
  'lightbox.aria.prev': '上一张',
  'lightbox.aria.next': '下一张',
  'lightbox.aria.zoomOut': '缩小',
  'lightbox.aria.zoomIn': '放大',
  'lightbox.aria.reset': '重置视图',
  'lightbox.aria.close': '关闭'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
