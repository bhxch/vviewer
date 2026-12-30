// license-bundle.d.mts — tools/license-bundle/license-bundle.mjs 的 TS 声明。
// apps/web/vite.variantAssets.mjs 在 checkJs 下 import 本工具（构建期生成 licenses/js/）；
// 声明文件隔离 .mjs 实现体（tools 自身 checkJs 关闭，apps/web 继承 $app/tsconfig checkJs
// 开启，若无声明会把整个工具实现体拉进严格检查产生大量无关报错）。
export interface LicenseEntry {
  name: string;
  version: string;
  license: string;
  declaredLicense: string;
  licenseSource: 'file' | 'canonical' | 'missing';
  fallbackReason: 'license-file-missing' | null;
  files: string[];
  canonicalFiles: string[];
  author?: string;
  repository?: string;
  gitHead?: string;
}

export interface RustLicenseEntry {
  name: string;
  version: string;
  license: string;
  declaredLicense: string;
  licenseSource: 'file' | 'canonical' | 'missing';
  fallbackReason: 'license-file-missing' | null;
  files: string[];
  canonicalFiles: string[];
  authors?: string;
  repository?: string;
  checksum?: string;
}

export interface LicenseBundleSummary {
  js: number;
  rust: number;
  fallbacks: Array<{ kind: 'js' | 'rust'; name: string; declaredLicense: string }>;
}

export interface JsRuntimeClosureItem {
  name: string;
  baseVersion: string;
  lockVersion: string;
}

export interface CheckLicenseBundleResult {
  problems: string[];
  checked: number;
}

export declare const ALLOWED_RUNTIME_LICENSES: readonly string[];

export declare function isAllowedRuntimeLicense(license: string | null | undefined): boolean;

export declare function hasRealCopyrightLine(text: string): boolean;

export declare function collectRuntimeDepNames(lockText: string): string[];

export declare function collectJsRuntimeClosure(options?: {
  lockPath?: string;
  repoRoot?: string;
}): JsRuntimeClosureItem[];

export declare function checkLicenseBundle(options?: {
  bundleDir?: string;
  expect?: Array<'js' | 'rust'>;
  lockPath?: string;
  repoRoot?: string;
  rustMetadataPaths?: string[];
  canonicalLicensesDir?: string;
}): CheckLicenseBundleResult;

export declare function collectJsLicenseEntries(options: {
  lockPath: string;
  repoRoot: string;
  canonicalLicensesDir?: string;
}): LicenseEntry[];

export declare function collectRustLicenseEntries(options: {
  metadataPath: string;
  canonicalLicensesDir?: string;
}): RustLicenseEntry[];

export declare function writeLicenseBundle(options: {
  outDir: string;
  js?: unknown[];
  rust?: unknown[];
  extras?: string | string[];
  canonicalLicensesDir?: string;
}): LicenseBundleSummary;

export declare function main(argv?: string[]): LicenseBundleSummary | null;
