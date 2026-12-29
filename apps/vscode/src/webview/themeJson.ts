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
  validateVscodeTheme,
  type ThemeValidateErrorCode
} from '@bhxch/vviewer-highlight';
import type { ThemePayload } from '../host/protocol';
import type { MessageKey, MessageParams } from '../i18n/core';

/** 校验失败码 → 目录键静态映射（避免 `errors.${reason}` 字符串强转绕过键校验） */
const THEME_VALIDATION_MESSAGE_KEYS: Record<ThemeValidateErrorCode, MessageKey> = {
  'highlight.theme-not-object': 'errors.highlight.theme-not-object',
  'highlight.theme-name-required': 'errors.highlight.theme-name-required',
  'highlight.theme-type-invalid': 'errors.highlight.theme-type-invalid',
  'highlight.theme-empty': 'errors.highlight.theme-empty',
  'highlight.icon-theme-not-object': 'errors.highlight.icon-theme-not-object',
  'highlight.icon-theme-definitions-empty': 'errors.highlight.icon-theme-definitions-empty'
};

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
      reasonKey: THEME_VALIDATION_MESSAGE_KEYS[validated.reason],
      ...(validated.params !== undefined ? { params: validated.params } : {})
    };
  }
  const table = tokenColorsToThemeTable(validated.theme.tokenColors, [...CODE_CAPTURES]);
  const captureCss = themeToCssVars(table, [...CODE_CAPTURES]);
  if (captureCss.trim() === '') {
    // 仅 colors 无 tokenColors（或无可映射规则）→ 捕获色为空：回落打包主题表
    return { ok: false, reasonKey: 'errors.theme.no-token-colors' };
  }
  return { ok: true, captureCss };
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

/** 主题 JSON 回落上报入口（英文诊断日志 + 本地化用户提示） */
export interface ThemeJsonReportDeps {
  warn: (message: string) => void;
  report: (level: 'warn', message: string) => void;
  text: (key: MessageKey, params?: MessageParams) => string;
  /** 用户可见提示通道（webview 提示条；缺省仅诊断日志） */
  notice?: (message: string) => void;
}

/**
 * 上报主题 JSON 注入失败：诊断日志/host 报告只用稳定码 + 参数（英文，不混排本地化
 * 文案）；用户可见提示经目录求值 `notice.theme.fallback` 走 webview 提示条。
 */
export function reportThemeJsonFailure(
  failure: ThemeJsonFailure,
  deps: ThemeJsonReportDeps
): void {
  const params = failure.params ? ` ${JSON.stringify(failure.params)}` : '';
  const diagnostic = `active theme JSON rejected: ${failure.reasonKey}${params}`;
  deps.warn(`[vviewer] ${diagnostic}`);
  deps.report('warn', diagnostic);
  const reason = deps.text(failure.reasonKey, failure.params);
  deps.notice?.(deps.text('notice.theme.fallback', { reason }));
}
