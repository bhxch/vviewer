// variant.d.mts — variant.mjs 的类型声明。
export type VscodeVariant = 'online' | 'offline';

export declare function normalizeVariant(value: unknown): VscodeVariant;
export declare function parseVariantArg(argv?: readonly string[]): string | null;
export declare function resolveVariant(options?: {
  env?: Record<string, string | undefined>;
  argv?: readonly string[];
}): VscodeVariant;
export declare function vsixFileName(variant: unknown): string;
export declare function parseCdnBases(raw: unknown): string[];
