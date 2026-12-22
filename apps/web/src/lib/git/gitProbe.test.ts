// gitProbe.test.ts — probeGitAvailability 结构测试（git 信息面板 Task 1 Step 1）：
// 向上 ≤5 级命中、根到顶未命中负缓存、.git 为文件的 gitdir: 解析（相对/绝对目标、
// 子树内可达→可用/子树外或不可达→不可用）、负缓存同会话不重试（fake store 调用
// 计数）。probeCache 为模块级：每用例独立 store.id + clearGitProbeCache 双保险。
// 读序（2026-12-22 D1 起）：每级先读 `${dir}/.git` 判形态——`.git` 为文件时内容即
// `gitdir: <target>`，故 fake store 的 gitdir 形态映射键是 `.git` 文件路径本身（非
// `.git/HEAD`）；读失败（.git 为目录/不存在）或非 gitdir: 内容才回落 `.git/HEAD` 读法。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TreeStore } from '@bhxch/vviewer-core';
import { clearGitProbeCache, probeGitAvailability } from './gitProbe';

const enc = new TextEncoder();

interface ProbeStore extends TreeStore {
  reads: string[];
}

function makeProbeStore(seq: number, files: Record<string, string>): ProbeStore {
  const reads: string[] = [];
  const map = new Map(Object.entries(files).map(([k, v]) => [k, enc.encode(v)] as const));
  return {
    id: `fake-${seq}`,
    displayName: () => `fake-${seq}`,
    reads,
    async listChildren() {
      throw new Error('probe 不应触发 listChildren');
    },
    async read(path: string) {
      reads.push(path);
      const hit = map.get(path);
      if (!hit) throw new Error(`文件不存在: ${path}`);
      return hit;
    }
  };
}

const HEAD = 'ref: refs/heads/main\n';

describe('probeGitAvailability 向上探测', () => {
  beforeEach(() => clearGitProbeCache());
  afterEach(() => clearGitProbeCache());

  it('自身目录命中：repoDir 为根（store 根仓库）', async () => {
    const store = makeProbeStore(1, { '.git/HEAD': HEAD });
    const hit = await probeGitAvailability(store, 'README.md');
    expect(hit).toEqual({ repoDir: '' });
    expect(store.reads).toEqual(['.git', '.git/HEAD']);
  });

  it('向上 4 级命中：repoDir 为仓库根目录（目录形态 `.git/HEAD` 回归——先读 `.git` 失败再读 HEAD）', async () => {
    const store = makeProbeStore(2, { 'a/.git/HEAD': HEAD });
    const hit = await probeGitAvailability(store, 'a/b/c/d/f.md');
    expect(hit).toEqual({ repoDir: 'a' });
    expect(store.reads).toEqual([
      'a/b/c/d/.git',
      'a/b/c/d/.git/HEAD',
      'a/b/c/.git',
      'a/b/c/.git/HEAD',
      'a/b/.git',
      'a/b/.git/HEAD',
      'a/.git',
      'a/.git/HEAD'
    ]);
  });

  it('≤5 级上限：仓库在文件目录第 5 级之外探测不到', async () => {
    const store = makeProbeStore(3, { 'p/.git/HEAD': HEAD });
    // 目录链 p/q/r/s/t/u（6 层）：5 级读取止于 p/q——'p' 层 .git 不可达
    const hit = await probeGitAvailability(store, 'p/q/r/s/t/u/v.md');
    expect(hit).toBeNull();
    expect(store.reads).toEqual([
      'p/q/r/s/t/u/.git',
      'p/q/r/s/t/u/.git/HEAD',
      'p/q/r/s/t/.git',
      'p/q/r/s/t/.git/HEAD',
      'p/q/r/s/.git',
      'p/q/r/s/.git/HEAD',
      'p/q/r/.git',
      'p/q/r/.git/HEAD',
      'p/q/.git',
      'p/q/.git/HEAD'
    ]);
  });

  it('根到顶未命中：负缓存后同目录重探零 store 请求', async () => {
    const store = makeProbeStore(4, {});
    expect(await probeGitAvailability(store, 'x/y.md')).toBeNull();
    expect(store.reads).toEqual(['x/.git', 'x/.git/HEAD', '.git', '.git/HEAD']);
    expect(await probeGitAvailability(store, 'x/z.md')).toBeNull();
    expect(store.reads).toEqual(['x/.git', 'x/.git/HEAD', '.git', '.git/HEAD']);
  });

  it('命中缓存：同目录不同文件复用（零新增请求）', async () => {
    const store = makeProbeStore(5, { '.git/HEAD': HEAD });
    await probeGitAvailability(store, 'a.md');
    await probeGitAvailability(store, 'b.md');
    expect(store.reads).toEqual(['.git', '.git/HEAD']);
  });
});

describe('probeGitAvailability .git 为文件（worktree gitdir: 形态）', () => {
  beforeEach(() => clearGitProbeCache());
  afterEach(() => clearGitProbeCache());

  it('`.git` 文件在子树内可达 → 命中（D1：真实形态正分支）', async () => {
    // gitdir: 相对目标以 `.git` 文件所在目录为基——'gitdir' 实体收敛 sub/ 子树内
    const store = makeProbeStore(31, {
      'sub/.git': 'gitdir: gitdir\n',
      'sub/gitdir/HEAD': HEAD
    });
    const hit = await probeGitAvailability(store, 'sub/x.txt');
    expect(hit).toEqual({ repoDir: 'sub' });
    expect(store.reads).toEqual(['sub/.git', 'sub/gitdir/HEAD']);
  });

  it('`.git` 文件 gitdir 指向子树外 → 不命中（保守口径不变）', async () => {
    // 前缀模型拒绝在读可达性之前（模型外不产生第二次读取）；本级失败继续向上，
    // 根级补形态判别（.git）与目录形态（.git/HEAD）两读
    const store = makeProbeStore(32, {
      'sub/.git': 'gitdir: ../main/.git\n',
      'main/.git/HEAD': HEAD
    });
    expect(await probeGitAvailability(store, 'sub/x.txt')).toBeNull();
    expect(store.reads).toEqual(['sub/.git', '.git', '.git/HEAD']);
  });

  it('gitdir: 模型内相对目标（.git 所在目录子树内）store 可达 → 可用', async () => {
    const store = makeProbeStore(11, {
      'wt/.git': 'gitdir: real\n',
      'wt/real/HEAD': HEAD
    });
    const hit = await probeGitAvailability(store, 'wt/code.ts');
    expect(hit).toEqual({ repoDir: 'wt' });
    expect(store.reads).toEqual(['wt/.git', 'wt/real/HEAD']);
  });

  it('gitdir: store 根仓库（dir 根前缀恒涵盖）指向根内实体 → 可用', async () => {
    const store = makeProbeStore(21, {
      '.git': 'gitdir: realgit\n',
      'realgit/HEAD': HEAD
    });
    expect(await probeGitAvailability(store, 'code.ts')).toEqual({ repoDir: '' });
    expect(store.reads).toEqual(['.git', 'realgit/HEAD']);
  });

  it('gitdir: 模型外（../ 指向 store 他处）→ 本级不可用，不触达目标读取', async () => {
    // 评审 I1 保守对齐：目标即便 store 内可达，GitFsAdapter 单根前缀（wt/）表达不了
    // ——按不可用处理（spec §2.2 v1「外链不可达则判定不可用」同款精神）
    const store = makeProbeStore(12, {
      'wt/.git': 'gitdir: ../main/.git/worktrees/wt\n',
      'main/.git/worktrees/wt/HEAD': HEAD
    });
    expect(await probeGitAvailability(store, 'wt/code.ts')).toBeNull();
    expect(store.reads).toEqual(['wt/.git', '.git', '.git/HEAD']);
  });

  it('gitdir: 绝对目标按 store 根相对解释，模型外（dir 非根）→ 本级不可用', async () => {
    const store = makeProbeStore(22, {
      'wt/.git': 'gitdir: /main/.git/worktrees/wt\n',
      'main/.git/worktrees/wt/HEAD': HEAD
    });
    expect(await probeGitAvailability(store, 'wt/code.ts')).toBeNull();
    expect(store.reads).toEqual(['wt/.git', '.git', '.git/HEAD']);
  });

  it('gitdir: 模型内但 store 不可达 → 本级不可用，继续向上直至未命中', async () => {
    const store = makeProbeStore(13, { 'wt/.git': 'gitdir: real\n' });
    expect(await probeGitAvailability(store, 'wt/code.ts')).toBeNull();
    expect(store.reads).toEqual(['wt/.git', 'wt/real/HEAD', '.git', '.git/HEAD']);
  });

  it('gitdir: 路径逃逸（.. 出根）→ 不可达', async () => {
    const store = makeProbeStore(14, { 'wt/.git': 'gitdir: ../../outside\n' });
    expect(await probeGitAvailability(store, 'wt/code.ts')).toBeNull();
    // 逃逸路径不产生第二次读取（resolve 阶段即判不可达）
    expect(store.reads).toEqual(['wt/.git', '.git', '.git/HEAD']);
  });
});
