/**
 * excludeMatch.ts — excludedPatterns 共享排除判定（D5/C-F10 三入口统一，2026-12-22
 * 残余收口 spec §6.1）。文件树（FileTree/TreeNodeRow）、快速打开（quickOpen）与
 * 全局搜索（globalSearch 本地过滤 / 远程 exclude 下发 + 事后过滤）共用本模块，
 * 单一事实源防三入口语义漂移。
 *
 * 语义基线（2026-12-22 前现状逐字保持，任务红线 2）：
 *   pattern 与条目名（basename）全等，或 `*.后缀` 通配（name.endsWith(p.slice(1))，
 *   如 `*.log` 匹配 `a.log`、也匹配名为 `.log` 的条目——历史奇异形态保真）。
 */

/** 名字级判定：与既有 FileTree.svelte / TreeNodeRow.svelte excluded()、
 * quickOpen.ts excludedName() 逐字同语义。 */
export function isExcludedName(name: string, patterns: readonly string[]): boolean {
  return patterns.some((p) => name === p || (p.startsWith('*.') && name.endsWith(p.slice(1))));
}

/** 路径级判定：任一段 basename 命中即排除（目录名命中即整棵子树剪枝的路径形态）。 */
export function isExcludedPath(path: string, patterns: readonly string[]): boolean {
  return path.split('/').some((seg) => isExcludedName(seg, patterns));
}

/**
 * pattern 是否可安全转换为 rg 排除 glob。可转换集 = 既有名字语义能表达的形态：
 * - 空串、`!` 开头（rg glob 否定前缀冲突）、含 `/`（名字语义下 basename 永不含
 *   `/`，等同 no-op）、glob 元字符 `?`/`[`/`]`/`{`/`}`（rg 分别按单字符通配/
 *   字符类/花括号交替扩义，超出字面语义）——一律不可转换；
 * - `*` 只允许两种形态：无 `*`（exact 名）或恰在位置 0 且第二字符为 `.` 的
 *   `*.后缀`（后缀通配）。`*foo`/`*` 在名字语义下是字面全等（现实条目名不含
 *   `*`，永不命中），而 rg glob 会把 `*` 当通配扩义（`!*foo` 会剪掉
 *   `barfoo`；`!*` 剪全部）——评审 F1 实证的新旧服务端不一致面，跳过下发。
 * 不可转换的 pattern 不下发服务端，命中排除仍由客户端 isExcludedPath 事后过滤
 * 承担——保证新服务端（早过滤）与旧服务端（客户端过滤）结果一致（任务红线 1）。
 */
function toRgGlobConvertible(p: string): boolean {
  if (
    p === '' ||
    p.startsWith('!') ||
    p.includes('/') ||
    p.includes('?') ||
    p.includes('[') ||
    p.includes(']') ||
    p.includes('{') ||
    p.includes('}')
  ) {
    return false;
  }
  if (!p.includes('*')) return true; // exact 名
  // 恰一个 `*` 且在 `*.` 形态位置（第二字符必须为 `.`——评审 F1：`*foo` 的
  // 字面语义与 rg 通配语义相悖，不可下发）
  return p[0] === '*' && p[1] === '.' && p.indexOf('*', 1) === -1;
}

/**
 * 排除 pattern → /api/search `exclude` 字段线格式（rg 排除 glob，`!` 前缀，D5）。
 * 形态映射（p 为 pattern；块注释内不写星号紧跟斜杠的字面——会提前终止注释）：
 * - exact 名 p → 两条：目录子树 glob（`!` + `**` + `/` + p + `/**`）与同名
 *   basename glob（`!` + p）——前者覆盖 p 目录内全部文件，后者覆盖名为 p 的
 *   文件与目录本身（basename 命中即剪）；
 * - `*.ext` → 单条 basename glob（`!` + p）——rg 的 basename glob 匹配即剪，
 *   同名目录一并剪除（实测 rg 15.2）。
 * Rust 侧 rg_args 逐条 `--glob` 直传（已带否定前缀），grep_args 按形态翻译为
 * `--exclude` / `--exclude-dir`。不可转换 pattern 跳过（见 toRgGlobConvertible）。
 */
export function toRgExcludeGlobs(patterns: readonly string[]): string[] {
  const out: string[] = [];
  for (const p of patterns) {
    if (!toRgGlobConvertible(p)) continue;
    if (p.startsWith('*.')) {
      out.push(`!${p}`);
      continue;
    }
    out.push(`!**/${p}/**`);
    out.push(`!${p}`);
  }
  return out;
}
