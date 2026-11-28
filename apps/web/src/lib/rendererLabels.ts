// rendererLabels.ts — 内置渲染器 label 的目录派生（registry label 族键化）。
//
// 背景：内置渲染器的 label 此前是包内中文字面量（'代码/文本' / 'HTML 预览' /
// '二进制' …）——en locale 下错误卡动作钮渲染成「Open as HTML 预览」，中英混排。
// 本模块按 FOREIGN_LABEL_KEYS 先例（foreignRenderers.ts 的 20 组桥接渲染器）把
// 该族**键化**：包内字面量保留（包独立消费的中性缺省，依赖方向不反转），app 侧
// 经目录值派生显示。
//
// 形态与先例一致：渲染器对象经 `get label()` getter 派生（读取时刻求值 → locale
// 切换后新读取即新值；spread 会把 getter 固化为静态值，故此处显式写 getter）。
// registry / dispatcher / 消费点零改动——装配方即对 label 求值处生效（错误卡
// open-as 动作钮、「打开方式」下拉、状态栏渲染器指示器同源生效）。
import type { Renderer } from '@bhxch/vviewer-core';
import { translate as t, type MessageKey } from './i18n/core';

/**
 * 需要本地化的内置渲染器 label 的目录键映射（渲染器 id 即键尾）——
 * FOREIGN_LABEL_KEYS 的内置版。zh 值与包内被替换的字面量**逐字节等价**
 * （frontend-conventions §3.2）→ zh locale 渲染输出零变化；en 值给英文 label
 * （此前 en 下渲染出中文）。
 *
 * 未列入者沿用包内 label：图表渲染器（label 为通行专名 'Graphviz' / 'Mermaid' 等）
 * 与 markdown / pdf / jsonl（label 本身即英文或技术名）——无需本地化。
 */
const BUILTIN_LABEL_KEYS = {
  code: 'viewer.renderer.code',
  html: 'viewer.renderer.html',
  image: 'viewer.renderer.image',
  av: 'viewer.renderer.av',
  docx: 'viewer.renderer.docx',
  xlsx: 'viewer.renderer.xlsx',
  pptx: 'viewer.renderer.pptx',
  hex: 'viewer.renderer.hex',
  archive: 'viewer.renderer.archive',
  // 第 10 键（L1 族①扩展 B，design 2026-11-28 Task 7 全量 e2e 复核裁决）：
  // errorRenderer 注册 label '错误'（core dispatch/errorRenderer.ts，包内中文缺省）
  // 键化——错误卡片场景的 label 同族同治。
  error: 'viewer.renderer.error'
} as const satisfies Record<string, MessageKey>;

/**
 * 渲染器 label 本地化包装：命中目录键的渲染器返回 label 经目录派生的派生对象
 * （其余字段原样透传——extensions / altExtensions / sniff / render 语义不变）；
 * 未命中的原样返回（图表与英文 label 渲染器）。
 */
export function withLocalizedLabel(renderer: Renderer): Renderer {
  const key = BUILTIN_LABEL_KEYS[renderer.id as keyof typeof BUILTIN_LABEL_KEYS];
  if (key === undefined) return renderer;
  return {
    ...renderer,
    // label getter 走目录现取（spread 会把 getter 固化为静态值——locale 派生显示面
    // 必须保持读取时求值，同 foreignRenderers.ts 的 withSingleFileShpGuard 注）
    get label() {
      return t(key);
    }
  };
}
