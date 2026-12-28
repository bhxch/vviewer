// check-size.d.mts — check-size.mjs 的类型声明。
import type { PathLike } from 'node:fs';
import type { VscodeVariant } from './variant.mjs';

export declare const VARIANT_SIZE_LIMITS: Readonly<Record<VscodeVariant, number>>;
export declare const SIZE_LIMIT_BYTES: number;
export declare const VARIANT_DIST_LIMITS: Readonly<Record<VscodeVariant, number>>;
export declare const LICENSE_DIR_LIMIT_BYTES: number;

export declare function sizeLimitForVariant(variant: unknown): number;
export declare function distLimitForVariant(variant: unknown): number;
export declare function dirSize(dir: PathLike): number;
/** ≤ 语义：字节数等于上限通过，超过上限抛错 */
export declare function assertUnderLimit(bytes: number, limit?: number, label?: string): number;
export declare function assertLicenseDirSize(licensesDir: PathLike, limit?: number): number;
export declare function parseByteLimit(
  raw: string | number | undefined | null,
  label?: string
): number | null;
export declare function resolveDistLimit(options?: {
  variant?: unknown;
  env?: Record<string, string | undefined>;
  argv?: readonly string[];
}): number;
export declare function checkSize(options?: {
  distDir?: PathLike;
  vsixPath?: PathLike;
  variant?: unknown;
  limit?: number;
  distLimit?: number;
  licensesDir?: PathLike;
}): {
  variant: VscodeVariant;
  distBytes: number;
  vsixBytes: number | null;
  licenseBytes: number;
  distLimit: number;
  vsixLimit: number;
};
