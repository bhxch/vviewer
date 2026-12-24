// themeJson.ts — 活动主题 JSON → `--vv-ts-*` 捕获色（Task 11）。
//
// host 仅在活动主题来自可读的文本主题扩展时随 ThemePayload 附带 `themeJson` 原始文本
// （见 host/webviewPanel.ts 的 readActiveThemeJson）；本模块在 webview 侧做校验与转换：
// - 合法：validateVscodeTheme → tokenColorsToThemeTable → themeToCssVars（`--vv-ts-*`）
// - 非法（JSON 解析失败 / 结构校验失败）：调用方回落打包主题表（按 kind 缺省令牌）并经
//   `report` 通道可见上报，不静默。
//
// 包根导入仅限本模块（webview bundle 已因 HighlightClient 引包根）；host 侧的
// webview/theme.ts 不得引包根（会把 web-tree-sitter 拖进 host bundle，见 theme.ts 头注）。
import {
  CODE_CAPTURES,
  themeToCssVars,
  tokenColorsToThemeTable,
  validateVscodeTheme
} from '@bhxch/vviewer-highlight';
import type { ThemePayload } from '../host/protocol';
import type { MessageKey, MessageParams } from '../i18n/core';

/** 主题 JSON 注入失败原因（目录键 + 插值参数） */
export interface ThemeJsonFailure {
  reasonKey: MessageKey;
  params?: MessageParams;
}

/** 主题 JSON → 捕获色转换结果 */
export type ThemeJsonConversion =
  | { ok: true; captureCss: string }
  | ({ ok: false } & ThemeJsonFailure);

/**
 * 将 VSCode 主题 JSON 原始文本转换为 `--vv-ts-*` CSS 声明文本。
 *
 * 失败分支一律返回可经目录求值的 reasonKey（解析失败 → errors.theme.json-parse；
 * 校验失败 → errors.highlight.* 码键，与包内校验族单源对齐），不抛错。
 */
export function captureCssFromThemeJson(raw: string): ThemeJsonConversion {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e: unknown) {
    return {
      ok: false,
      reasonKey: 'errors.theme.json-parse',
      params: { message: e instanceof Error ? e.message : String(e) }
    };
  }
  const validated = validateVscodeTheme(parsed);
  if (!validated.ok) {
    return {
      ok: false,
      reasonKey: `errors.${validated.reason}` as MessageKey,
      ...(validated.params !== undefined ? { params: validated.params } : {})
    };
  }
  const table = tokenColorsToThemeTable(validated.theme.tokenColors, [...CODE_CAPTURES]);
  return { ok: true, captureCss: themeToCssVars(table, [...CODE_CAPTURES]) };
}

/** 捕获色解析结果（themeJson 失败时回落打包主题表并携带 failure） */
export interface ResolvedCaptureCss {
  captureCss: string;
  failure?: ThemeJsonFailure;
}

/**
 * 解析本次主题的捕获色 CSS：
 * - `themeJson` 缺省 → 走既有打包主题表（零变化）
 * - `themeJson` 合法 → 精确注入的 `--vv-ts-*`
 * - `themeJson` 非法 → 回落 `loadPackaged()` 并按 kind 缺省令牌 + 返回 failure 供上报
 */
export async function resolveThemeCaptureCss(
  theme: Pick<ThemePayload, 'kind' | 'themeJson'>,
  loadPackaged: () => Promise<string>
): Promise<ResolvedCaptureCss> {
  if (theme.themeJson === undefined) {
    return { captureCss: await loadPackaged() };
  }
  const converted = captureCssFromThemeJson(theme.themeJson);
  if (converted.ok) {
    return { captureCss: converted.captureCss };
  }
  const failure: ThemeJsonFailure = {
    reasonKey: converted.reasonKey,
    ...(converted.params !== undefined ? { params: converted.params } : {})
  };
  return { captureCss: await loadPackaged(), failure };
}
