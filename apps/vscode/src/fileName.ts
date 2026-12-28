// fileName.ts — host 与 webview 共享的文件名化纯函数（安全附件名 / 嵌套派发名同口径）。

/** 文件名化：取 basename（'/'、'\\' 分隔符之后），trim 后拒空/纯空白/'.'/'..' → ''。 */
export function fileNameOnly(raw: string | undefined): string {
  if (raw === undefined) return '';
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  const base = trimmed.split(/[\\/]/).pop() ?? '';
  if (base === '' || base === '.' || base === '..') return '';
  return base;
}
