/**
 * tree 族错误码域单源（design 2026-11-28 L1-L9 M21/M22/M23，plan Task 2）：
 * git/s3/dav/tree 四域码清单 + 运行时收窄守卫 + 三行构造器（per-package 自持码
 * 清单形态，不建跨包错误基建包）。本文件只产码与码身份——**不持显示文案**：各码
 * 的用户文案 = 双端 catalogs `errors.<domain>.<code>` 键值（apps/web
 * src/lib/i18n/catalogs/{zh-CN,en}/errors.ts、vscode src/i18n/catalogs/{zh-CN,en}.ts），
 * zh 值与被替换的原中文串逐字节等价（frontend-conventions §3.2）；core 保持零
 * i18n 依赖，译文经 dispatch/errors.ts 的 setCodedErrorText 注入缝求值（M22）。
 *
 * seam 废除（M23）：directGit/directS3/directDav 原 27 条 setXxxText 文案注入缝
 * 的产出只喂 throw 链（rg 全仓调用点判定），本批一并废除——throw 点改挂码上行，
 * setter、双端注入装配行（mountsSync.ts）与旧目录键（mounts.err.*）同步清理，
 * 消除「setter 与 code 双通道并存」的漂移源。码形态：带域前缀点分串；message
 * 兜底 = code（无码路径降级可见，不静默）。
 */

/** 错误参数（string/number only——与结构化克隆兼容，gitWorker 纪律同款）。 */
export type ErrorParams = Record<string, string | number>;

// ---------- git 域（directGit.ts throw 链）----------

export const GIT_ERROR_CODES = [
  'git.rate-limited-github',
  'git.rate-limited-gitlab',
  'git.auth-failed-github',
  'git.auth-failed-gitlab',
  'git.not-found-github',
  'git.not-found-gitlab',
  'git.http-failed-github',
  'git.http-failed-gitlab',
  'git.github-cors-failure',
  'git.gitlab-cors-failure',
  'git.github-dir-truncated',
  'git.github-bfs-limit',
  'git.gitlab-truncated',
  'git.gitlab-project-id-missing',
  'git.github-commit-sha-missing',
  'git.gitlab-tree-not-array',
  'git.gitlab-commit-id-missing'
] as const;

export type GitErrorCode = (typeof GIT_ERROR_CODES)[number];

export function isGitError(e: unknown): e is Error & { code: GitErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, GIT_ERROR_CODES);
}

/** git 有码错误构造器（message 兜底 = code；cause 透传保留底层失败链）。 */
export function gitError(
  code: GitErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: GitErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: GitErrorCode; params?: ErrorParams };
}

// ---------- s3 域（directS3.ts throw 链；含共享传输面 rawFetch 的超时码）----------

export const S3_ERROR_CODES = [
  's3.webcrypto-missing',
  's3.cors-failure',
  's3.virtual-host-ip',
  's3.virtual-host-invalid',
  's3.truncated',
  's3.pagination-limit',
  's3.direct-timeout',
  's3.http-failed'
] as const;

export type S3ErrorCode = (typeof S3_ERROR_CODES)[number];

export function isS3Error(e: unknown): e is Error & { code: S3ErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, S3_ERROR_CODES);
}

/** s3 有码错误构造器（形态同 gitError）。 */
export function s3Error(
  code: S3ErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: S3ErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: S3ErrorCode; params?: ErrorParams };
}

// ---------- dav 域（directDav.ts throw 链）----------

export const DAV_ERROR_CODES = ['dav.http-failed', 'dav.auth-failed', 'dav.cors-failure'] as const;

export type DavErrorCode = (typeof DAV_ERROR_CODES)[number];

export function isDavError(e: unknown): e is Error & { code: DavErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, DAV_ERROR_CODES);
}

/** dav 有码错误构造器（形态同 gitError）。 */
export function davError(
  code: DavErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: DavErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: DavErrorCode; params?: ErrorParams };
}

// ---------- tree 域（tree/remote、singleFile、localFs、localFiles throw 链）----------

export const TREE_ERROR_CODES = [
  'tree.remote-timeout',
  'tree.remote-http-failed',
  'tree.remote-http-failed-path-hint',
  'tree.unknown-path',
  'tree.http-fetch-failed',
  'tree.html-fallback',
  'tree.parent-not-dir',
  'tree.path-not-found',
  'tree.not-directory',
  'tree.not-file'
] as const;

export type TreeErrorCode = (typeof TREE_ERROR_CODES)[number];

export function isTreeError(e: unknown): e is Error & { code: TreeErrorCode; params?: ErrorParams } {
  return isCodedErrorOf(e, TREE_ERROR_CODES);
}

/** tree 有码错误构造器（形态同 gitError）。 */
export function treeError(
  code: TreeErrorCode,
  params?: ErrorParams,
  cause?: unknown
): Error & { code: TreeErrorCode; params?: ErrorParams } {
  return codedError(code, params, cause) as Error & { code: TreeErrorCode; params?: ErrorParams };
}

// ---------- 内部实现 ----------

/** 有码 Error 构造内核（design §5.1 三行模板 + cause 透传；message 兜底 = code）。 */
function codedError(code: string, params: ErrorParams | undefined, cause: unknown): Error {
  const e = cause !== undefined ? new Error(code, { cause }) : new Error(code);
  (e as { code?: string }).code = code;
  (e as { params?: ErrorParams }).params = params;
  return e;
}

/** 码身份判定内核：Error 实例 + code 为域清单成员（鸭子判别与 errorMessageOf 同款）。 */
function isCodedErrorOf(e: unknown, codes: readonly string[]): boolean {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return e instanceof Error && typeof code === 'string' && (codes as readonly string[]).includes(code);
}
