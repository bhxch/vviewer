// collect-assets.d.mts — collect-assets.mjs 的类型声明（TS 侧 import 该 .mjs 时消费）。
// 实现本体是 .mjs（构建脚本，Node 直跑）；声明文件让 apps/vscode/test/*.test.ts
// 以类型安全方式直测其纯函数（vitest 直解析 .mjs 可跑；tsc 侧靠本声明）。
import type { PathLike } from 'node:fs';
import type { VscodeVariant } from './variant.mjs';

export type { VscodeVariant };

export interface PdfWorkerPlan {
  id: string;
  pkgRel: string;
  outRel: string;
  src: string;
  bytes: number;
}

export interface PlannedFile {
  src: string;
  destRel: string;
  bytes: number;
}

export interface PlannedGrammarFile extends PlannedFile {
  grammar: string;
}

export interface JsLicenseEntry {
  name: string;
  license: string;
  declaredLicense: string;
  licenseSource: string;
  fallbackReason: string | null;
  files: string[];
  canonicalFiles: string[];
}

export interface RemoteAssetsMeta {
  variant: VscodeVariant;
  cdnBases: string[];
  versionKey: string;
  queryDirAliases: Record<string, string[]>;
}

export interface AssetPlan {
  variant: VscodeVariant;
  repoRoot: string;
  grammars: null | {
    sourceDir: string;
    languages: string[];
    manifest: Record<string, unknown>;
    files: PlannedGrammarFile[];
  };
  queries: null | {
    sourceDir: string;
    languages: string[];
    dirs: Array<{ lang: string; src: string; destRel: string }>;
    missing: string[];
  };
  foreign: null | {
    sourceDir: string;
    files: PlannedFile[];
    bytes: number;
  };
  engines: null | {
    sourceDir: string;
    ids: string[];
    files: PlannedFile[];
    bytes: number;
  };
  licenses: {
    js: JsLicenseEntry[];
    helix: PlannedFile[];
    notices: PlannedFile;
    grammarCore: PlannedFile[] | null;
    foreign: PlannedFile[] | null;
    engines: PlannedFile[] | null;
  };
  remoteAssets: RemoteAssetsMeta;
}

export interface PlanAssetsOptions {
  variant?: unknown;
  repoRoot?: string;
  env?: Record<string, string | undefined>;
  lockPath?: string;
  jsLicenseEntries?: JsLicenseEntry[];
}

export interface CollectAssetsSummary {
  variant: VscodeVariant;
  outDir: string;
  webviewDir: string;
  languages: number;
  queryLanguages: number;
  queryMissing: string[];
  pdfWorkers: Array<{ id: string; outRel: string; bytes: number }>;
  libarchive: { dest: string; files: Array<{ file: string; bytes: number }>; bytes: number };
  fonts: number;
  themes: string[];
  /** svgbob wasm 引擎资产：packaged=false = 未跑 gen:svgbob-wasm（构建走条件桩，按设计降级） */
  svgbob: { packaged: boolean; bytes: number };
  foreign: { files: number; bytes: number } | null;
  engines: { ids: string[]; files: number; bytes: number } | null;
  licenses: {
    dir: string;
    bytes: number;
    js: number;
    grammarCore: number;
    foreign: number;
    engines: number;
  };
  remoteAssets: RemoteAssetsMeta;
}

export declare const REPO_ROOT: string;
export declare const LANGUAGES_ASSET_REL: string;
export declare const ASSET_SOURCES: {
  grammars: string;
  runtimeWasm: string;
  queries: string;
  languages: string;
  themes: string;
  icon: string;
  grammarPolicy: string;
  grammarLicenses: string;
  notices: string;
  svgbobWasm: string;
  svgbobWasmFile: string;
  svgbobGlueFile: string;
};
export declare const FULL_GRAMMAR_BUILD_COMMAND: string;
export declare const OFFLINE_NO_WASM_CORE_GAPS: readonly string[];
export declare const FIX_COMMANDS: {
  grammars: string;
  queries: string;
  runtimeWasm: string;
  themes: string;
  languages: string;
  icon: string;
  packages: string;
  svgbobWasm: string;
  libarchive: string;
  policy: string;
  grammarLicenses: string;
  offlineForeign: string;
  offlineEngines: string;
  helixLicense: string;
  notices: string;
};
export declare const OFFLINE_ENGINE_IDS: readonly string[];
export declare const OFFLINE_ASSET_DEFAULTS: Readonly<{
  foreignDir: string;
  enginesDir: string;
}>;
export declare const OFFLINE_FOREIGN_DEST_REL: string;
export declare const HELIX_LICENSE_FILES: ReadonlyArray<{
  srcRel: string;
  destRel: string;
}>;
export declare const PDF_WORKERS: ReadonlyArray<{ id: string; pkgRel: string; outRel: string }>;
export declare const LIBARCHIVE_FILES: string[];
export declare const LIBARCHIVE_DEST: string;
export declare const PACKAGED_THEMES: string[];
export declare const KATEX_FONT_EXT: string;

export declare function missingSourceError(what: string, fix: string): Error;
export declare function readGrammarManifest(grammarsDir: PathLike): {
  languages: string[];
  manifest: Record<string, unknown>;
};
export declare function selectQueryLanguages(
  languages: readonly string[],
  queriesDir: PathLike
): { selected: string[]; missing: string[] };
export declare function selectOfflineQueryDirs(
  availableDirs: readonly string[],
  options?: {
    languagesTable?: Record<string, { grammar?: string }> | null;
    nonCoreLanguages?: readonly string[];
  }
): string[];
export declare function planOfflineGrammars(options?: { repoRoot?: string }): {
  sourceDir: string;
  languages: string[];
  manifest: Record<string, unknown>;
  files: PlannedGrammarFile[];
  nonCoreLanguages: string[];
};
export declare function planOfflineQueries(options?: {
  repoRoot?: string;
  coreLanguages?: readonly string[];
  nonCoreLanguages?: readonly string[];
}): {
  sourceDir: string;
  languages: string[];
  dirs: Array<{ lang: string; src: string; destRel: string }>;
  missing: string[];
};
export declare function readLanguagesTable(
  repoRoot?: string
): Record<string, { grammar?: string }>;
export declare function deriveQueryDirAliases(
  languagesTable: Record<string, { grammar?: string }>
): Record<string, string[]>;
export declare function buildRemoteAssetsMeta(options?: {
  variant?: unknown;
  env?: Record<string, string | undefined>;
  repoRoot?: string;
}): RemoteAssetsMeta;
export declare function planAssets(options?: PlanAssetsOptions): AssetPlan;
export declare function planPdfWorkers(pdfjsDir: PathLike): PdfWorkerPlan[];
export declare function collectLibarchiveAssets(
  libarchiveDistDir: PathLike,
  webviewDir: PathLike
): { dest: string; files: Array<{ file: string; bytes: number }>; bytes: number };
export declare function listKatexFonts(katexDistDir: PathLike): string[];
export declare function buildKatexExportCss(katexDistDir: PathLike): string;
export declare function trimThemes(
  themes: Record<string, unknown>,
  keys?: readonly string[]
): Record<string, unknown>;
export declare function assertIcon(iconPath: PathLike): { path: string; bytes: number };
export declare function collectSvgbobWasm(
  genDir: PathLike,
  webviewDir: PathLike
): { packaged: boolean; bytes: number };
export declare function resolvePkgDir(
  pkgName: string,
  fromDir: PathLike | PathLike[],
  mode?: 'root' | 'entry'
): string;
export declare function collectAssets(
  options?: PlanAssetsOptions & {
    outDir?: string;
  }
): CollectAssetsSummary;
