/* lint 自检样例（必命中，packages CJK 门禁 L2 块）：字符串字面量与模板串静态段
 * 两臂各一处必命中。本目录已入 eslint.config.js 的全局 ignores，常规 lint 不扫；
 * 且 L2 块的挂载面只作用 packages 各包 src 子树——fixtures 路径不落该 glob，
 * lint-config.test.ts 以 --stdin --stdin-filename（packages 路径形态）驱动本样例
 * （块挂载与内容命中同时被验）。
 * 注意：本注释勿以 eslint 指令形态开头（会被当成文件级配置解析），也不得写含
 * 「星号斜杠」的 glob 字面（会提前闭合本块注释，实测解析错误）。 */

export const BAD_LABEL = '包内中文字面量'; // cjkLiteral 臂必命中
export const BAD_TPL = `模板静态段 ${1 + 1} 段后中文`; // cjkTemplateElement 臂必命中
