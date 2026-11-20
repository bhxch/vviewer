// clipboard.ts — web 侧剪贴板 helper（计划 Task 11，spec §7.3.5）。
// 形态照 markdown 包先例（packages/vviewer-markdown/src/pipeline.ts:766-771）：
// navigator.clipboard?.writeText 可选链——API 不存在（非安全上下文 / 权限缺失）
// 或 Promise reject 一律返回 false，调用方据此给失败反馈（不留「假成功」）。
// **不做 document.execCommand('copy') 兜底**：与先例一致，只有一条通道，不引入
// 二级降级（execCommand 已废弃、行为与权限模型不一致）。
// 无 runes 纯 .ts 模块（vitest 直测）。

/**
 * 写入文本到系统剪贴板。
 * @returns 写入成功返回 true；剪贴板 API 不存在或写入失败（reject）返回 false。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    const p = navigator.clipboard?.writeText(text);
    if (!p) return false; // API 不存在（非安全上下文等）——如实报失败
    await p;
    return true;
  } catch {
    return false; // 权限被拒等 reject 形态
  }
}
