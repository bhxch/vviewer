// uiTexts.ts — L1 族③（closure Task 11）：render-text 包 UI 文案 setter 缝共用件。
// 包内保持零 i18n 依赖（本文件零外部依赖，纯函数 + 模块级态）；形态照
// vviewer-render-doc uiTexts.ts 先例（closure Task 10，与 vviewer-render-binary
// hex.ts / closure Task 9 单缝同构）：包内**英文缺省** + `setXxxUiTexts(partial
// getter 对象 | null)` per-模块单缝 + 稳定访问函数 xxxUiText；apps/web 与
// apps/vscode 两端各注入各自目录值（catalogs `text.*` 键域，双端对称）。
// 键集与缺省英文表归各消费模块所有（键名不共享），本文件只收 interpolate /
// override 存取的重复件。
//
// getter 为**读取时刻求值**纪律（T9/T10 同款）：注入函数体内取当下 locale 译文，
// locale 切换后对新渲染即时生效（每次 xxxUiText 调用现取，不缓存）。zh 目录值与
// 被替换的中文字面量**逐字节等价**（frontend-conventions §3.2）→ zh locale 渲染
// 输出零变化，既有 e2e 中文锚不翻。带括号插值的拼串拆「骨架键（{占位符}）+ 变量
// params + 前缀/后缀键直拼」——zh 值拼接结果与原模板串逐字节一致。

/** 文案 getter：params 仅供带占位符骨架键（包内对无占位符键恒不传）。 */
export type UiTextGetter = (params?: Record<string, string | number>) => string;

/** 替换 `{placeholder}`（apps/web i18n core 的 interpolate 同构：未提供的占位符保留原样）。 */
export function interpolateUi(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replaceAll(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match
  );
}

/**
 * 单缝工厂：键集 K 由调用方的缺省英文表锁死；返回 set（宿主装配注入，传 null 解绑
 * 回缺省）与 text（包内消费点/单测直读）。Partial 语义：只覆盖所列键，未列键回落
 * 缺省——供 locale 子集与测试选择性注入。
 */
export function makeUiTexts<K extends string>(defaults: Record<K, UiTextGetter>): {
  set(texts: Partial<Record<K, UiTextGetter>> | null): void;
  text(key: K, params?: Record<string, string | number>): string;
} {
  let override: Partial<Record<K, UiTextGetter>> | null = null;
  return {
    set(texts): void {
      override = texts;
    },
    text(key, params): string {
      const getter = override?.[key] ?? defaults[key];
      return interpolateUi(getter(params), params);
    }
  };
}
