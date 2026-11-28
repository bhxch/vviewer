// catalogs/zh-CN/sanitize.ts — sanitize 域目录（L1 族③，closure Task 11：外域拦截
// img 的 title 域名提示，BUG-17/BUG-40 拦截面）。包内形态：vviewer-sanitize 零 i18n
// 依赖，包内英文缺省 + setBlockedExternalImageTitle 单缝（getter 读取时刻求值）——
// 装配时经 viewer.ts 注入 getter。zh 值与被替换的包内中文字面量**逐字节等价**
// （frontend-conventions §3.2）→ zh locale 渲染输出零变化，既有 e2e 中文锚不翻
// （b-markdown-links-media「已拦截外部图片：external.example.com」）。
export const domain = 'sanitize' as const;

export const messages = {
  'sanitize.img.blockedTitle': '已拦截外部图片：{host}'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
