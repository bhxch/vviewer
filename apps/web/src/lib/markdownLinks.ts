// markdownLinks.ts — spec D §3.2 markdown 相对链接站内解析（app 侧纯函数）。
// markdownImages.ts 抽出模式同款：无 $app 依赖可 vitest 直测；resolveInStorePath
// 复用自 ./markdownImages——链接与图片同一 join 语义单源。
import type { TreeStore } from '@bhxch/vviewer-core';
import type { RelativeLinkTarget } from '@bhxch/vviewer-markdown';
import { resolveInStorePath } from './markdownImages';
import { normalizeEntryPath, pathIdentityKey } from './pathNorm';

/**
 * 相对 href → store 内路径（spec D §3.2 解析式）：query/hash 剥离（跨文件 fragment
 * hash 丢弃——§6 落定 4 MVP 不自动定位）→ URL 解码（markdown-it 对 CJK href 百分号
 * 编码，decode 失败保留原串）→ resolveInStorePath join。`./`/`../` 逐段规范、越
 * store 根返回 null。前导 `/` = store 根相对（spec §3.2 拍板，与图片面 isAbsoluteSrc
 * 的「根相对不进 resolver」刻意不同权）：resolveInStorePath 以当前文件目录为基会把
 * 前导 `/` 当空段吞掉（`sub/a.md`+`/top.md` → `sub/top.md`），此处以空基（store 根）
 * 显式归一。
 */
export function resolveRelativeLinkPath(sourcePath: string, href: string): string | null {
  const stripped = href.replace(/[?#][\s\S]*$/, '');
  if (stripped === '') return null;
  let decoded = stripped;
  try {
    decoded = decodeURIComponent(stripped);
  } catch {
    /* 非法百分号序列：保留原串 */
  }
  const base = decoded.startsWith('/') ? '' : sourcePath;
  const p = resolveInStorePath(base, decoded);
  return p === '' ? null : p; // 空结果（'./' 弹空、纯根 '/' 等）非站内目标
}

/** 探测命中产物：kind 分流用 + path 为**应当读取/打开的路径**（树命中 = 条目规范名；
 * 平铺 store read 兜底 = 解析原拼写——read 键与原始名对齐，不做 NFC 改写）。 */
interface ProbeHit {
  kind: 'file' | 'dir';
  path: string;
}

/** 存在性探测（§6 落定 6 + D4 S-F3 身份键）：listChildren(dir) 按**路径身份键**
 * （NFC+斜杠折叠，pathNorm）对齐命中——文档拼写与树内规范名变体互中（NFC/NFD、
 * 反斜杠段），命中按 TreeNode.kind 返回并携带条目规范路径；折叠拼写树查 miss 且
 * 归一确曾改变拼写（cmp !== path）→ 对解析原拼写补一次 read 兜底（字面反斜杠名
 * 与同名目录并存的角落：树查按折叠拼写 miss 不代表原拼写 miss；仅该分支多一次
 * 读，常规 missing 请求数不变）；listChildren 失败（平铺 store）→ read 兜底（成
 * 功=file，路径用解析原拼写；失败含目录目标一律 null）。 */
async function probeStorePath(store: TreeStore, path: string): Promise<ProbeHit | null> {
  const cmp = normalizeEntryPath(path) ?? path;
  try {
    const dir = cmp.includes('/') ? cmp.slice(0, cmp.lastIndexOf('/')) : '';
    const node = (await store.listChildren(dir)).find(
      (n) => pathIdentityKey(store.id, n.path) === pathIdentityKey(store.id, cmp)
    );
    if (node) return { kind: node.kind, path: node.path };
    if (cmp !== path) {
      try {
        await store.read(path);
        return { kind: 'file', path };
      } catch {
        return null;
      }
    }
    return null;
  } catch {
    try {
      await store.read(path);
      return { kind: 'file', path };
    } catch {
      return null; // read 失败（含目录目标/AbortError）= missing——渲染取消不误报
    }
  }
}

/**
 * 相对 href → RelativeLinkTarget（存在性探测 §6 落定 6 + D4 S-F3 身份键）：解析
 * 后经 probeStorePath 按**路径身份键**对齐树条目（变体拼写互中），命中即按
 * TreeNode.kind 分流 file/dir 且路径取条目规范名；未命中且末段无扩展名 → 试
 * `path+'.md'`（wikilink `[[file]]` 无扩展名形态，变体探测递归一次）；listChildren
 * 失败（平铺 store）→ read 兜底（成功=file；失败含目录目标=missing）。未命中返回
 * { kind: 'missing', path: 解析后完整路径 }（提示文案消费）；解析 null（越根/纯锚）
 * 返回 { kind: 'missing' }（无解析路径可示）。
 */
export async function resolveRelativeLinkTarget(
  store: TreeStore,
  sourcePath: string,
  href: string
): Promise<RelativeLinkTarget> {
  const path = resolveRelativeLinkPath(sourcePath, href);
  if (path === null) return { kind: 'missing' };
  const hit = await probeStorePath(store, path);
  if (hit !== null) {
    return hit.kind === 'file'
      ? { kind: 'file', storeId: store.id, path: hit.path }
      : { kind: 'directory', storeId: store.id, path: hit.path };
  }
  const base = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1) : path;
  if (!base.includes('.')) {
    const mdPath = `${path}.md`;
    const mdHit = await probeStorePath(store, mdPath);
    if (mdHit !== null) {
      return mdHit.kind === 'file'
        ? { kind: 'file', storeId: store.id, path: mdHit.path }
        : { kind: 'directory', storeId: store.id, path: mdHit.path };
    }
  }
  return { kind: 'missing', path };
}
