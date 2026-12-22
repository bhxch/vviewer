/**
 * 跨文件搜索（M6 T4）：两条实现共用 GrepMatch 形状。
 *
 * - local（grepStoreLocal）：纯前端内存 grep——递归 listChildren（限深 5），
 *   文本扩展名白名单 + 单文件 ≤2MB，逐个 read 后按行扫描；上限 2000 文件 /
 *   200MB 累计 / 1000 命中（超限 truncated + 停止），onProgress 汇报进度，
 *   canceled() 回调支持外部取消（全局搜索面板的代际防护）。
 * - remote（grepRemote）：vviewer 文件服务器 POST /api/search 的 NDJSON 流
 *   （每命中一行 `{"file","line","col","text"}`，终帧 `{"done","truncated"}`，
 *   error 字段可选）→ 展开为 GrepMatch[]。非 2xx / done.error 抛错，由
 *   ComputeRouter 的 auto 策略回退本地（remote 策略如实报错）。
 *
 * 行列约定与服务端一致：line/col 均为 1 起；col 按 UTF-16 码元计（服务端由 rg 的
 * 字节偏移经 encode_utf16 换算，增补平面字符按 2 计）；preview 为命中行文本、
 * 超长截 200 字符。glob 包含过滤（C-F5，2026-12-23 残余收口）：两端同语义（rg -g）——
 * 本地由 compileGlob 编译（含 `/` 按路径整段锚定匹配、否则 basename 匹配，`!` 前缀
 * 排除），在扫描途中过滤（glob 不匹配的文件不读不计上限）；远端 `glob` 字段 rg `-g`
 * 直传。仍无 UI 入口（BUG-21 维持 P2 注记，矩阵以 API 黑盒锚 + 本地对拍单测翻 covered）。
 *
 * 排除（D5/C-F10，2026-12-22 残余收口 spec §6.1）：本地实现经 opts.exclude 谓词
 * 在扫描途中剪枝（目录命中整棵子树跳过、文件命中不读不计上限），谓词由调用方
 * 构造（apps/web excludeMatch.isExcludedPath——共享语义单源在 app 侧，core 不回
 * 依）；远程实现经 RemoteGrepRequest.exclude 把排除 glob 下发服务端（rg
 * `--glob` 早过滤）。
 */

import type { TreeStore } from '../types';
import { searchError } from '../errors';

/** 跨文件搜索命中（服务端 NDJSON 帧与本地扫描的统一形状）。 */
export interface GrepMatch {
  storeId: string;
  path: string;
  /** 命中行（1 起） */
  line: number;
  /** 命中起始列（1 起，UTF-16 码元） */
  col: number;
  /** 命中行文本（截断 200 字符） */
  preview: string;
  /**
   * 多根服务器跨根搜索的命中根索引（server /api/search 命中帧的 root 字段；
   * 单根部署与本地扫描省略 = 根 0）。调用方（globalSearch）据此把命中归属到
   * 正确来源的 store——grepRemote 不做归属（storeId 仅为摊派缺省）。
   */
  root?: number;
}

/** 本地内存 grep 选项与可覆盖上限（maxXxx 主要供测试收紧行为）。 */
export interface GrepLocalOptions {
  caseSensitive?: boolean;
  regex?: boolean;
  /** 累计扫描文件数上限（默认 2000） */
  maxFiles?: number;
  /** 累计字节上限（默认 200MB） */
  maxBytes?: number;
  /** 单文件字节上限，超出跳过（默认 2MB） */
  maxFileBytes?: number;
  /** 目录递归深度上限（根 = 0 层，默认 5） */
  maxDepth?: number;
  /** 命中数上限（默认 1000，与服务端截断一致；恰达上限不算截断，见 grepStoreLocal） */
  maxMatches?: number;
  /** 取消探测：返回 true 时尽快中止（结果作废由调用方代际防护裁决） */
  canceled?: () => boolean;
  /**
   * 排除谓词（D5/C-F10，2026-12-22 残余收口）：入参为条目 store 内相对路径，
   * 返回 true 时该条目不扫——目录命中整棵子树不入栈（与文件树剪枝同语义），
   * 文件命中在读取与上限计数之前跳过（不计入 maxFiles/maxBytes）。调用方
   * （globalSearch）以 apps/web excludeMatch.isExcludedPath 构造，共享排除语义
   * 单源在 app 侧（树/QuickOpen/搜索三入口一致）。
   */
  exclude?: (path: string) => boolean;
  /**
   * 包含过滤 glob（C-F5，2026-12-23 残余收口；rg `-g` 同语义）：线格式与服务端
   * `/api/search` 的 `glob` 字段一致——含 `/` 按路径整段锚定匹配（globset 形态：
   * `sub/**` 全子树、`sub/*` 仅直接子级、`node_modules/**` 不命中深层同名目录——
   * rg 实测口径），不含 `/` 按 basename 匹配；`!` 前缀排除（命中者不扫）。
   * glob 不匹配的文件在读取与上限计数之前跳过（不计 maxFiles/maxBytes，与远端
   * rg 早过滤一致）；无效 glob 编译失败 → 本地不过滤兜底（远端 rg 对非法 glob
   * 报整查错误——本地无 UI 入口，取「宁可多扫不误剪」的保守语义）。
   */
  glob?: string;
}

export const GREP_MAX_FILES = 2000;
export const GREP_MAX_BYTES = 200 * 1024 * 1024;
export const GREP_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const GREP_MAX_DEPTH = 5;
export const GREP_MAX_MATCHES = 1000;
export const GREP_PREVIEW_CHARS = 200;

/**
 * 可搜索的文本扩展名白名单（约 40 项，取自代码渲染器文本集合理念的最常用子集）。
 * core 不依赖 render-text，独立成表；无扩展名 / dotfile 不扫。
 */
const TEXT_EXTS: ReadonlySet<string> = new Set([
  'ts', 'tsx', 'js', 'mjs', 'cjs', 'jsx', 'json', 'jsonc',
  'md', 'markdown', 'txt', 'log', 'csv', 'tsv',
  'css', 'scss', 'less', 'html', 'htm', 'xml', 'svg',
  'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env',
  'py', 'rb', 'rs', 'go', 'java', 'kt', 'swift', 'c', 'h',
  'cpp', 'hpp', 'cs', 'sh', 'sql', 'php', 'lua', 'vue', 'svelte'
]);

function isTextPath(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return false; // 无扩展名或 ".gitignore" 类 dotfile：跳过
  return TEXT_EXTS.has(name.slice(dot + 1).toLowerCase());
}

/**
 * rg `-g` 同语义的 glob 匹配（C-F5）。形态范围：单条 glob（服务端 `glob` 字段即
 * 单条 `-g` 直传）；globset 的 `{a,b}` 交替与多 glob 优先级不在范围（无 UI 入口，
 * 本地实现只对齐文档化子集：`**` 跨段、`*`/`?` 不跨 `/`、`[...]`/`[!...]` 字符类、
 * `!` 前缀排除）。编译失败（字符类不闭合等致 RegExp 构造抛错）返回 null——调用方
 * 按「不过滤」兜底（见 GrepLocalOptions.glob 注）。
 */
export function compileGlob(glob: string): ((path: string) => boolean) | null {
  const negate = glob.startsWith('!');
  const raw = negate ? glob.slice(1) : glob;
  if (raw === '') return null;
  let re: RegExp;
  try {
    re = new RegExp(`^${globToRegExpSource(raw)}$`);
  } catch {
    return null;
  }
  // 含 `/` → 对 store 内相对路径整段匹配（globset 锚定形态）；否则 basename。
  const anchoredPath = raw.includes('/');
  return (path: string): boolean => {
    const subject = anchoredPath ? path : path.slice(path.lastIndexOf('/') + 1);
    return negate ? !re.test(subject) : re.test(subject);
  };
}

/** glob → 正则源码片段：双星段折叠为零或多段目录，双星任意，星/问号不跨 `/`。 */
function globToRegExpSource(glob: string): string {
  let out = '';
  for (let i = 0; i < glob.length; ) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?'; // 双星段：零或多段目录（'**/*.md' 命中顶层 md——rg 实测）
          i += 3;
        } else {
          out += '.*'; // 跨段通配（`a/**` 全子树）
          i += 2;
        }
      } else {
        out += '[^/]*';
        i += 1;
      }
    } else if (c === '?') {
      out += '[^/]';
      i += 1;
    } else if (c === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end < 0) {
        out += '\\['; // 未闭合类按字面 `[`（rg 对畸形 glob 报错；此处交 RegExp 兜底）
        i += 1;
      } else {
        const body = glob.slice(i + 1, end);
        // `[!...]` → `[^...]`；负类补 `/`（与 globset 一致：`?`/负类不跨 `/`）；
        // 形态非法（如 `[z-a]`）由 RegExp 构造抛错 → compileGlob 返回 null
        out += body.startsWith('!') ? `[^${body.slice(1).replace(/\//g, '')}/]` : `[${body}]`;
        i = end + 1;
      }
    } else {
      out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }
  return out;
}

/** 行内命中区间（UTF-16 偏移，左闭右开）；供扫描与面板预览高亮共用。 */
export function matchRanges(
  text: string,
  query: string,
  opts: { caseSensitive?: boolean; regex?: boolean } = {}
): Array<{ start: number; end: number }> {
  if (query === '') return [];
  const out: Array<{ start: number; end: number }> = [];
  if (opts.regex) {
    let re: RegExp;
    try {
      re = new RegExp(query, opts.caseSensitive ? 'g' : 'gi');
    } catch {
      throw searchError('search.invalid-regex', { query });
    }
    for (let m = re.exec(text); m !== null; m = re.exec(text)) {
      out.push({ start: m.index, end: m.index + m[0].length });
      if (m[0].length === 0) re.lastIndex += 1; // 零宽匹配防死循环
    }
    return out;
  }
  const haystack = opts.caseSensitive ? text : text.toLowerCase();
  const needle = opts.caseSensitive ? query : query.toLowerCase();
  for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + 1)) {
    out.push({ start: i, end: i + needle.length });
  }
  return out;
}

function truncatePreview(line: string): string {
  const chars = Array.from(line);
  return chars.length > GREP_PREVIEW_CHARS ? chars.slice(0, GREP_PREVIEW_CHARS).join('') : line;
}

/**
 * 纯前端内存 grep：递归遍历 store（限深），文本白名单 + 单文件大小过滤，
 * 逐个 read 扫描。任一上限触达即置 truncated 并停止；store.read 失败
 * （竞态删除/权限）跳过该文件不中断。
 */
export async function grepStoreLocal(
  store: TreeStore,
  query: string,
  opts: GrepLocalOptions = {},
  onProgress?: (filesDone: number) => void
): Promise<{ matches: GrepMatch[]; truncated: boolean }> {
  const maxFiles = opts.maxFiles ?? GREP_MAX_FILES;
  const maxBytes = opts.maxBytes ?? GREP_MAX_BYTES;
  const maxFileBytes = opts.maxFileBytes ?? GREP_MAX_FILE_BYTES;
  const maxDepth = opts.maxDepth ?? GREP_MAX_DEPTH;
  const maxMatches = opts.maxMatches ?? GREP_MAX_MATCHES;
  // 包含过滤 glob（C-F5）：编译一次逐文件判定；null（无效 glob）= 不过滤兜底
  const globFilter =
    opts.glob !== undefined && opts.glob !== '' ? compileGlob(opts.glob) : undefined;
  const globActive = typeof globFilter === 'function';

  const matches: GrepMatch[] = [];
  let truncated = false;
  let filesDone = 0;
  let bytesTotal = 0;

  // 显式栈 DFS：[目录路径, 深度]；根 = 0 层，depth 达上限的目录不再入栈
  const stack: Array<[string, number]> = [['', 0]];
  walk: while (stack.length > 0) {
    if (opts.canceled?.()) return { matches, truncated: false };
    const [dir, depth] = stack.pop()!;
    let entries;
    try {
      entries = await store.listChildren(dir);
    } catch {
      continue; // 目录消失等瞬时错误：跳过
    }
    // 文件按字典序就地扫描；目录收集后逆序入栈，使下一层仍按字典序出栈
    const subdirs: Array<[string, number]> = [];
    for (const entry of entries) {
      if (entry.kind === 'dir') {
        // 排除谓词（D5）：目录命中即整棵子树剪枝（不入栈，深度不占 maxDepth）
        if (opts.exclude?.(entry.path)) continue;
        if (depth < maxDepth) subdirs.push([entry.path, depth + 1]);
        continue;
      }
      // 排除谓词（D5）：文件命中在白名单/大小/上限判定之前跳过（不读不计上限）
      if (opts.exclude?.(entry.path)) continue;
      // 包含过滤 glob（C-F5）：不匹配的文件在白名单/上限判定之前跳过（不读不计
      // 上限——与远端 rg 早过滤一致，glob 过滤发生在扫描预算之外）
      if (globActive && !globFilter!(entry.path)) continue;
      if (!isTextPath(entry.path)) continue;
      if (entry.size !== undefined && entry.size > maxFileBytes) continue;
      if (filesDone >= maxFiles || bytesTotal >= maxBytes) {
        truncated = true; // 还有待扫文件却触达上限：如实报告不完整
        break walk;
      }
      let bytes: Uint8Array;
      try {
        bytes = await store.read(entry.path);
      } catch {
        continue;
      }
      bytesTotal += bytes.byteLength;
      filesDone += 1;
      onProgress?.(filesDone);
      if (bytes.byteLength > maxFileBytes) continue; // size 缺失时的读取兜底
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const lines = text.split('\n');
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li]!;
        for (const range of matchRanges(line, query, opts)) {
          matches.push({
            storeId: store.id,
            path: entry.path,
            line: li + 1,
            col: range.start + 1,
            preview: truncatePreview(line)
          });
        }
        if (matches.length > maxMatches) {
          // 读到第 maxMatches+1 个命中才证实截断（与服务端语义一致）：
          // 恰好 maxMatches 个不算截断；超出者丢弃，只保留前 maxMatches 条
          matches.pop();
          truncated = true;
          break walk;
        }
      }
    }
    for (let i = subdirs.length - 1; i >= 0; i--) stack.push(subdirs[i]!);
  }
  return { matches, truncated };
}

// ---------- 远端 ripgrep（NDJSON 流） ----------

/** 远程调用描述（与 ComputeRouter.remoteCall 产出同形）。 */
export interface RemoteGrepEndpoint {
  url: string;
  headers: Record<string, string>;
}

/** POST /api/search 请求体（与服务端 SearchRequest 同形）。 */
export interface RemoteGrepRequest {
  pattern: string;
  /** 包含过滤 glob（rg -g 直传；与 exclude 排除字段区分，不混用）。 */
  glob?: string;
  caseSensitive?: boolean;
  regex?: boolean;
  path?: string;
  /**
   * 排除 glob 列表（D5/C-F10，2026-12-22 残余收口）：rg 排除 glob（`!` 前缀，
   * apps/web excludeMatch.toRgExcludeGlobs 从设置 pattern 产出——exact 名两条
   * `!` + '**' + '/p/**' 与 '!p'，`*.ext` 单条）。服务端 rg_args 逐条 `--glob`
   * 早过滤；旧服务端不认识本字段时忽略之——调用方（globalSearch）仍对返回
   * 命中按共享语义事后过滤，两端结果一致。缺省不发（零变化）。
   */
  exclude?: string[];
}

/** NDJSON 帧（子集）：命中帧或终帧。 */
interface GrepFrame {
  file?: unknown;
  line?: unknown;
  col?: unknown;
  text?: unknown;
  done?: unknown;
  truncated?: unknown;
  error?: unknown;
  /** 多根服务器跨根搜索的命中根索引（单根部署省略）。 */
  root?: unknown;
}

function isGrepMatchFrame(f: GrepFrame): f is GrepFrame & { file: string; line: number; col: number; text: string } {
  return (
    typeof f.file === 'string' &&
    typeof f.line === 'number' &&
    typeof f.col === 'number' &&
    typeof f.text === 'string'
  );
}

/**
 * 调用服务器 ripgrep：POST endpoint（body JSON）→ 读 NDJSON 流 → GrepMatch[]。
 * 非 2xx 抛错（含状态码）；终帧 error 字段抛错（如 rg 非法正则）——
 * ComputeRouter auto 策略据此回退本地，remote 策略如实报错。
 * signal 贯穿 fetch 与流读取，供调用方取消。
 */
export async function grepRemote(
  endpoint: RemoteGrepEndpoint,
  request: RemoteGrepRequest,
  opts: { storeId: string; signal?: AbortSignal }
): Promise<{ matches: GrepMatch[]; truncated: boolean }> {
  const res = await fetch(endpoint.url, {
    method: 'POST',
    headers: { ...endpoint.headers, 'content-type': 'application/json' },
    body: JSON.stringify(request),
    signal: opts.signal
  });
  if (!res.ok) throw searchError('search.http-failed', { status: res.status });
  if (!res.body) throw searchError('search.no-stream');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const matches: GrepMatch[] = [];
  let truncated = false;
  let buffer = '';

  const consume = (chunk: string): void => {
    buffer += chunk;
    for (;;) {
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      const raw = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (raw.trim() === '') continue;
      let frame: GrepFrame;
      try {
        frame = JSON.parse(raw) as GrepFrame;
      } catch {
        continue; // 非 JSON 行：忽略（与服务端 skip 语义对齐）
      }
      if (frame.done === true) {
        truncated = frame.truncated === true;
        if (typeof frame.error === 'string' && frame.error !== '') {
          throw new Error(frame.error);
        }
        continue;
      }
      if (isGrepMatchFrame(frame)) {
        matches.push({
          storeId: opts.storeId,
          path: frame.file,
          line: frame.line,
          col: frame.col,
          preview: frame.text,
          // root 字段原样透传（仅帧携带时）：归属裁决在调用方（globalSearch 按
          // 来源 rootIndex/basePath 消歧），本层无来源元数据不做归属
          ...(typeof frame.root === 'number' ? { root: frame.root } : {})
        });
      }
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      consume(decoder.decode(value, { stream: true }));
    }
    consume(decoder.decode()); // 冲出残余多字节序列与最后无换行帧
  } catch (err) {
    // 错误路径（abort / 终帧 error 等）：主动释放底层流，不留悬挂连接
    void reader.cancel().catch(() => {});
    throw err;
  }
  return { matches, truncated };
}
