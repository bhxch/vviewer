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

/**
 * git 子进程用的 env：继承当前环境，但剔除会把 git 指向**另一个仓库**的三个变量
 * （GIT_DIR / GIT_WORK_TREE / GIT_INDEX_FILE）——构建机恰设了它们时，git 会去操作
 * 被指向的仓、报出错的 commit，正是下方 `.git` 守卫要防的那类失败。
 */
function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return env;
}

/** 执行一条 git 命令并取 stdout（trim 后）；命令不可用/失败 → 空串 */
function gitOut(cwd: string, args: string[]): string {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: gitEnv()
    }).trim();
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
 *
 * **调用前提**：cwd 必须是**仓库根**——守卫只看 `<cwd>/.git` 是否存在，传子目录会落
 * 空串（探测不到，而非报出父仓的值）。
 */
export function readGitInfo(cwd: string): GitInfo {
  if (!existsSync(join(cwd, '.git'))) return { commit: '', tag: '' };
  const tagLines = gitOut(cwd, ['tag', '--points-at', 'HEAD']);
  // `gitOut` 已 trim，空串 split 首元素即 ''；`?? ''` 保留（noUncheckedIndexedAccess
  // 使下标取值为 string | undefined）。
  const tag = tagLines.split('\n')[0] ?? '';
  return { commit: gitOut(cwd, ['rev-parse', '--short', 'HEAD']), tag };
}

/**
 * 构建身份解析：env 优先，缺的项才走 git 探测。
 *
 * - **env 优先**：env 值取 `.trim()`（纯空白 env 归空串——原样注入会渲染出「看似空白
 *   的 commit」）。
 * - **`??` 语义保留**：env **显式设成空串**表示「显式不可得」，**不**回退到 git 探测
 *   （trim 后空串仍是空串）；只有 env **未设**（undefined）的项才由探测补位。
 * - **惰性探测**：两项 env 都给定时不执行 git（否则每次 config 加载白 fork 两个 git
 *   子进程、结果被丢弃）；缺任一项才探测**一次**（两项都缺时也只探一次）。
 *
 * 返回值恒为 string（不可得为空串）——`define` 通道要求字符串字面量，
 * `JSON.stringify(undefined)` 会得到 undefined（而非字符串）静默废掉 define。
 */
export function resolveBuildIdentity(
  cwd: string,
  envCommit: string | undefined,
  envTag: string | undefined,
  probe: (cwd: string) => GitInfo = readGitInfo
): GitInfo {
  const commit = envCommit === undefined ? undefined : envCommit.trim();
  const tag = envTag === undefined ? undefined : envTag.trim();
  const probed: GitInfo =
    commit === undefined || tag === undefined ? probe(cwd) : { commit: '', tag: '' };
  return { commit: commit ?? probed.commit, tag: tag ?? probed.tag };
}
