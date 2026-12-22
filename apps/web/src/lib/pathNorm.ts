/**
 * pathNorm.ts — D4 S-F3 通用路径规范化（spec 2026-12-22-residuals-closure §6.1 D4）。
 * 模块级纯函数，无 runes、无 $app 依赖（vitest 直测）：
 * - `normalizeEntryPath`：**外部输入路径**（URL 打开 / 用户粘贴 / markdown 相对链接
 *   与图片的解析结果）的入口归一。`\`→`/`、折叠重复 `/`、消独立 `.` 段、去首尾
 *   `/`、NFC 归一；`decodePercent: true` 时 percent 解码**恰一次**。返回 null 表示
 *   拒绝：解析后仍残留 `..` 段（逃逸尝试）、NUL、或整段消解后为空。**不抛**（坏
 *   percent 序列保留原串，与 markdownLinks 的解码纪律同源）。
 * - `pathIdentityKey`：**tab 路径身份比较键** = `storeId + '\u0000' + 归一路径`
 *   （NFC + 斜杠折叠；内部比较——SSE 命中、恢复/去重、活动对齐、树条目对齐——一律
 *   经它比较，不改任何读取路径）。反斜杠**不做**分隔符转换：store 返回的路径与持久
 *   化快照里的既有路径视为已规范（避免误伤 Linux 合法反斜杠名）。
 * `..` 语义边界：markdown 相对路径的 `..` 由既有 resolver 在根内解析**之后**才进本
 * 函数——本函数只拒绝解析后仍残留的 `..` 段；resolver 已产出的段化输出不含 `..`
 * 段，故该拒绝臂只对外部直拼输入（URL/粘贴）与转换现形的逃逸者生效。
 */

export interface NormalizeOptions {
  /** true 时对输入做 percent 解码恰一次（URL 打开 / 粘贴通道）；缺省 false（markdown 通道保持既有解码口径，不二次解码） */
  decodePercent?: boolean;
}

/** NUL（入口拒收对象；也是身份键的 storeId/path 分隔符） */
const NUL = '\u0000';

/** percent 解码恰一次；非法序列保留原串（decodeURIComponent 抛 URIError 不外泄） */
function decodeOnce(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * 比较拼写折叠：按 `/` 拆段，丢空段（折叠重复斜杠与首尾斜杠）与独立 `.` 段，
 * 逐段 NFC 归一后重join。不解析 `..`（身份键比较专用；入口归一在上层补 `..` 拒收）。
 * NUL 在场原样保留（比较键不拒收遗留拼写；入口归一在上层拒收）。
 */
function foldCompareKey(path: string): string {
  const out: string[] = [];
  for (const seg of path.split('/')) {
    if (seg === '' || seg === '.') continue;
    out.push(seg.normalize('NFC'));
  }
  return out.join('/');
}

/**
 * 外部输入路径归一。返回 null = 拒绝（残留 `..` 段 / NUL / 消解后为空）；
 * 拒绝不抛。transform 顺序：percent 解码（可选，恰一次）→ NUL 检查 → `\`→`/`
 * → 斜杠折叠 + `.` 段消解 + NFC → `..` 段拒收。
 */
export function normalizeEntryPath(raw: string, opts?: NormalizeOptions): string | null {
  const s = opts?.decodePercent === true ? decodeOnce(raw) : raw;
  if (s.includes(NUL)) return null;
  const folded = foldCompareKey(s.replaceAll('\\', '/'));
  if (folded === '') return null;
  if (folded.split('/').includes('..')) return null;
  return folded;
}

/**
 * tab 路径身份键：`storeId + '\u0000' + 归一路径`（NFC + 斜杠折叠）。比较专用：
 * 不拒收、不改读取路径、不迁移既有拼写（store 路径与快照路径视为已规范）。
 */
export function pathIdentityKey(storeId: string, path: string): string {
  return `${storeId}${NUL}${foldCompareKey(path)}`;
}

/**
 * URL 入口归一门（openFlow.openUrl 消费）：段判定收敛到 pathname 分量——首个
 * `?`/`#` 前截断后再过 `normalizeEntryPath`（decodePercent 恰一次）。query/hash
 * 内的 `..`/NUL 是合法参数内容，不构成路径逃逸（评审 Low：整串段判定会误拒
 * `?q=../x` 形态的合法 URL）；pathname 内的 `..`/NUL（含编码现形）仍拒收。
 */
export function normalizeEntryUrlPath(raw: string): string | null {
  return normalizeEntryPath(raw.split(/[?#]/, 1)[0] ?? raw, { decodePercent: true });
}
