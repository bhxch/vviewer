// catalogs/en/sanitize.ts — sanitize 域 en 目录（D15：全量覆盖，占位符与 zh 一致）。
// L1 族③ closure Task 11：外域拦截 title setter 缝的 en 侧渲染值（与包内缺省英文
// 同文；zh 侧逐字节等价于被替换的中文字面量，见 zh-CN/sanitize.ts 同段注释）。
export const domain = 'sanitize' as const;

export const messages = {
  'sanitize.img.blockedTitle': 'External image blocked: {host}'
} as const satisfies Record<`${typeof domain}.${string}`, string>;
