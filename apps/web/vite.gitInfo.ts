// vite.gitInfo.ts — 构建期 git 身份探测（Node 侧；仅被 vite.config.ts 引用，不进浏览器包）。
// 用途：关于节「构建信息」块显示 commit 短 hash + HEAD 精确命中的 tag。
// 降级：git 不可用 / 非仓库目录 → 落空串（UI 按「不可得」处理，不渲染构建块）。
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** git 探测结果（两项皆空串 = 不可得） */
export interface GitInfo {
  /** commit 短 hash（如 0971ee2） */
  commit: string;
  /** HEAD 精确命中的 tag 名（如 v0.1.4）；未命中则空串 */
  tag: string;
}

/** 执行一条 git 命令并取 stdout（trim 后）；命令不可用/失败 → 空串 */
function gitOut(cwd: string, args: string[]): string {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/**
 * 读取构建点的 git 身份。
 * - commit：`git rev-parse --short HEAD`。
 * - tag：`git tag --points-at HEAD` 的首行——**精确命中**口径；HEAD 落后于某 tag 时返回
 *   空串（不用 `git describe --tags` 的带距离串冒充 tag 名）。
 *
 * 前置守卫：`<cwd>/.git` 不存在（普通目录 / 被拷贝的源码树皆为该形态）→ 直接返回空串，
 * 不执行 git——否则 git 会向上层目录找仓库，可能命中**无关的父仓**并报出错的 commit。
 * worktree 的 `.git` 是**文件**而非目录，但 `existsSync` 对二者同判为「在」→ 守卫同样
 * 放行，worktree 正常支持。
 */
export function readGitInfo(cwd: string): GitInfo {
  if (!existsSync(join(cwd, '.git'))) return { commit: '', tag: '' };
  const tagLines = gitOut(cwd, ['tag', '--points-at', 'HEAD']);
  const tag = tagLines === '' ? '' : (tagLines.split('\n')[0] ?? '').trim();
  return { commit: gitOut(cwd, ['rev-parse', '--short', 'HEAD']), tag };
}
