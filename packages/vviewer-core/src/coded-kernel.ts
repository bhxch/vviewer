/**
 * 有码 Error 内核单源（候选 1 收敛，2026-11-29）：ErrorParams 类型 + codedError
 * 构造内核 + isCodedErrorOf 判定内核。原 core 包内 errors.ts 与 tree/errors.ts
 * 各持一份逐字节相同的私有副本（同包双份漂移源），本模块收敛为一处，函数体与
 * 签名逐字节不变；两域文件改 import，对外公共导出（码清单 / 类型联合 /
 * isXxxError / 域构造器签名）零变化。其余 12 包 errors.ts 的同形内核副本为
 * per-package 自持形态（design 2026-11-28 M22 拍板不动，不建跨包错误基建包），
 * 本模块仅 core 包内共享，不经 index.ts 对外导出。
 */

/** 错误参数（string/number only——与结构化克隆兼容，gitWorker 纪律同款）。 */
export type ErrorParams = Record<string, string | number>;

/** 有码 Error 构造内核（design §5.1 三行模板 + cause 透传；message 兜底 = code）。 */
export function codedError(code: string, params: ErrorParams | undefined, cause: unknown): Error {
  const e = cause !== undefined ? new Error(code, { cause }) : new Error(code);
  (e as { code?: string }).code = code;
  (e as { params?: ErrorParams }).params = params;
  return e;
}

/** 码身份判定内核：Error 实例 + code 为域清单成员（鸭子判别与 errorMessageOf 同款）。 */
export function isCodedErrorOf(e: unknown, codes: readonly string[]): boolean {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return e instanceof Error && typeof code === 'string' && (codes as readonly string[]).includes(code);
}
