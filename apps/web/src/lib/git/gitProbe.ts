// gitProbe.ts — git 仓库可用性探测（主线程 store.read 直读，零 worker 启动成本——brief
// 裁决）：从文件目录向上 ≤5 级，每级先读 `${dir}/.git` 判形态（`gitdir:` 文件 → 解析
// 指向；读失败/非 gitdir: → 目录形态读 `${dir}/.git/HEAD`），命中即返回仓库根
// （repoDir）；模块级目录缓存 + 负缓存（同会话不重试）。
//
// 裁决备案（Review Focus）：可用性只随目录定（.git 在不在），缓存不掺 HEAD 内容——
// 切分支不影响可用性判定，HEAD 现值由信息卡读取时经 worker 现取。
//
// `.git` 为文件的 worktree/子模块形态（Global Constraints v1；2026-12-22 D1 起真实
// 可达）：`.git` 文件内容为 `gitdir: <path>`——解析指向并在 store 内可达（指向目录下
// 再读 HEAD 成功）才判可用；不可达/路径逃逸 → 本级不命中继续向上（外层可能是独立
// 仓库）。保守对齐（评审 I1，spec §2.2 v1「外链不可达则判定不可用」同款精神）：
// gitdir 实体还必须落在 `.git` 所在目录的前缀模型内——GitFsAdapter 以 repoDir 为
// 单根前缀供数（isogit dir:'/' 的全部 fs 路径映射进该前缀），指向 store 他处
// （../main/.git 之类，git 原生 worktree 的 `gitdir:` 写的是宿主绝对路径、按 store
// 根相对解释后必在模型外）即便可达，worker 链的路径映射也表达不了（越界 throw）。
// 模型内形态（指向自身子树内实体）isogit 的 discoverGitdir 原生跟随，worker 侧无需特判。
//
// 来源天然不可用推演（补充上下文实测口径）：url/single 来源的 path 无目录层级（文件
// 自身目录 = 根），probe 在根读 `.git`/`.git/HEAD`——single/url store 只对自身唯一文件可读，
// 其余 throw → 未命中负缓存，行为自然正确；zip 来源若含完整 .git 则 probe 与后续
// worker 链路天然可用（无需来源特判）。服务端侧：/api/file 读取不过滤 dot 路径
//（storage LocalFs「寻址/读取不过滤」），默认配置下列表也含 dot 条目；--hidden 服务器
// 下仅 stat 型推导受限（isogit 松散对象/包读取走 read 通道，不受影响）。
//
// 失败口径：探测把一切读取失败（404/解析失败/store 瞬态失联）视为「此处无 .git」——
// 失联会话内 git 段不出现且负缓存不重试，重开文件亦然（知情取舍：探测通道保持零
// 重试噪声，store 恢复后重开同目录文件需刷新会话才再探测）。

import type { TreeStore } from '@bhxch/vviewer-core';

export interface GitProbeHit {
  /** 仓库根的 store 相对路径（'' = store 根；GitFsAdapter 的 repoPrefix 原样消费） */
  repoDir: string;
}

/** 命中缓存：目录 → 仓库根。null 值 = 负缓存（同会话不重试）。 */
const probeCache = new Map<string, GitProbeHit | null>();

/** 探测上限（Global Constraints：向上 ≤5 级，含文件自身目录）。 */
const MAX_LEVELS = 5;

/** 测试与会话释放面（store 关闭后缓存随 storeRelease 生命周期失效的场景）。 */
export function clearGitProbeCache(): void {
  probeCache.clear();
}

/** 文件路径 → 目录前缀（i<=0 归 ''：根目录文件/无层级 path）。模块内私有（probe 向上
 *  逐级的基点；probe 上行面的 fileDir 字段已随 fixwave 复审清账删除——上行只带
 *  repoDir，worker 协议面的 probe-head 帧同无目录参数）。 */
function dirOf(filePath: string): string {
  const i = filePath.lastIndexOf('/');
  return i <= 0 ? '' : filePath.slice(0, i);
}

function parentOf(dir: string): string | null {
  if (dir === '') return null; // 根已到顶
  const i = dir.lastIndexOf('/');
  return i <= 0 ? '' : dir.slice(0, i);
}

function gitHeadPath(dir: string): string {
  return dir === '' ? '.git/HEAD' : `${dir}/.git/HEAD`;
}

/** 目录的 `.git` 路径（形态判别读法）：dir='' 即 store 根。 */
function gitDotPath(dir: string): string {
  return dir === '' ? '.git' : `${dir}/.git`;
}

/** 目录探测：先读 `${dir}/.git` 判形态——内容以 `gitdir:` 开头即文件形态（worktree/
 *  子模块），解析指向并验证「前缀模型内 + store 内可达」后判可用；读失败（`.git` 为
 *  目录/不存在）或非 gitdir: 内容回落既有 `${dir}/.git/HEAD` 目录形态读法，命中即
 *  返回。失败口径保持：一切读取失败 = 本级无可用 `.git`（继续向上）。 */
async function probeDir(store: TreeStore, dir: string): Promise<GitProbeHit | null> {
  let dotgit: Uint8Array | null = null;
  try {
    dotgit = await store.read(gitDotPath(dir));
  } catch {
    // 目录形态或不存在 → 回落 `.git/HEAD` 读法（本级是否可用由该读定）
  }
  if (dotgit !== null) {
    const text = new TextDecoder().decode(dotgit);
    if (text.startsWith('gitdir:')) {
      const target = resolveGitdirTarget(dir, text.slice('gitdir:'.length).trim());
      if (target === null) return null; // 路径逃逸（.. 出根）→ 本级不可用
      // 前缀模型判定（评审 I1 保守对齐）：gitdir 实体须在 .git 所在目录子树内——这是
      // GitFsAdapter 单根前缀供数能表达的域；dir=''（store 根仓库）时根前缀恒涵盖。
      // 判定在读可达性之前：模型外不产生第二次读取。
      if (dir !== '' && !target.startsWith(`${dir}/`)) return null;
      try {
        await store.read(target === '' ? 'HEAD' : `${target}/HEAD`);
      } catch {
        return null; // gitdir: 指向 store 内不可达 → 本级不可用（v1）
      }
      return { repoDir: dir };
    }
  }
  try {
    await store.read(gitHeadPath(dir));
  } catch {
    return null; // 404/throw → 上一级（brief 口径：一切读取失败 = 此处无可用 .git）
  }
  return { repoDir: dir };
}

/**
 * gitdir: 目标 → store 相对路径：相对目标以 `.git` 文件所在目录为基；绝对目标（宿主
 * 绝对路径在 store 内无意义）以 store 根为基。逐段消 '.'/'..'（与 gitFs 的
 * resolveRelPath 同构），逃出基链 → null（不可达）。结果是否落在 `.git` 所在目录的
 * 前缀模型内（adapter 可表达域）由 probeDir 消费侧判定——本函数只管路径归一。
 */
function resolveGitdirTarget(dir: string, target: string): string | null {
  const trimmed = target.replace(/\/+$/, '');
  if (trimmed === '') return null;
  // 先入基段再逐段消解：相对目标的 '..' 消的是 .git 所在目录的祖先链
  const segs: string[] = target.startsWith('/') || dir === '' ? [] : dir.split('/');
  for (const raw of trimmed.split('/')) {
    if (raw === '' || raw === '.') continue;
    if (raw === '..') {
      if (segs.length === 0) return null;
      segs.pop();
      continue;
    }
    segs.push(raw);
  }
  return segs.join('/');
}

/**
 * 探测 store 内某文件所在目录向上 ≤5 级是否有可用 git 仓库。结果按目录缓存（键含
 * store.id——同名目录跨 store 不误命中；brief 口径「缓存键=目录路径」的实例隔离补强），
 * 未命中负缓存同会话不重试（同目录重复探测零 store 请求）。
 */
export async function probeGitAvailability(store: TreeStore, filePath: string): Promise<GitProbeHit | null> {
  const dir = dirOf(filePath);
  const key = `${store.id}\u0000${dir}`;
  if (probeCache.has(key)) return probeCache.get(key) ?? null;
  let cur: string | null = dir;
  let hit: GitProbeHit | null = null;
  for (let level = 0; level < MAX_LEVELS && cur !== null; level++) {
    hit = await probeDir(store, cur);
    if (hit) break;
    cur = parentOf(cur);
  }
  const result = hit;
  probeCache.set(key, result);
  return result;
}
