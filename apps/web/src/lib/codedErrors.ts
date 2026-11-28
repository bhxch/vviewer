/**
 * 有码错误 → 用户文案（design 2026-11-28 L1-L9 M22/§5.1）：供树面 catch 等不经
 * errorMessageOf 的消费点使用的求值 helper（FileTree/TreeNodeRow 现状直接
 * err.message，T2 对接后续任务消费）。判别与 core errorMessageOf 同款（鸭子
 * `e.code` 非空 string）；apps/web 侧按当下 locale 取 `errors.<domain>.<code>`
 * 目录值——tLoose 形态循 gitClient workerErrorOf 先例；键缺（translate 对未知
 * key 抛错）回落 core errorMessageOf（同源 message 提取，不重复实现）。
 */
import { errorMessageOf } from '@bhxch/vviewer-core';
import { translate as t } from './i18n/core';

/** t 的松散签名（gitClient workerErrorOf 先例）：键为 `errors.${code}` 动态派生、
 *  params 与 core 缝同款 string | number——占位符与键的对齐由码域清单与目录聚合
 *  机检锁死（后续任务落码域时逐键登记）。 */
type LooseT = (key: string, params?: Record<string, string | number>) => string;
const tLoose = t as unknown as LooseT;

export function codedMessageOf(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  if (typeof code === 'string' && code !== '') {
    try {
      return tLoose(`errors.${code}`, (err as { params?: Record<string, string | number> }).params);
    } catch {
      // 键缺：translate 未知 key 抛错 → 回落 message（core errorMessageOf 同判别无缝重复求值无害）
    }
  }
  return errorMessageOf(err);
}

/**
 * 有码结果 → 用户文案（design 2026-11-28 L1 Task 8/扩展 A，theme 校验 reason 族）：
 * 非 Error 的码化失败结果（highlight validateVscodeTheme/validateVscodeIconTheme 的
 * `{ ok: false, reason, params }`）求值 helper——codedMessageOf 同款 tLoose 缝
 * （键 = `errors.${reason}` 派生）；键缺回落码本体（可发现，不静默空串）。
 */
export function codedTextOf(code: string, params?: Record<string, string | number>): string {
  try {
    return tLoose(`errors.${code}`, params);
  } catch {
    // 键缺：translate 未知 key 抛错 → 回落码本体
    return code;
  }
}
