// vite.gitInfo.test.ts — 构建期 git 身份探测的直测（本地 git fixture）。
// 不依赖网络与真实仓库：每个用例在 mkdtemp 临时目录里造 git 仓（commit/tag），
// 断言「HEAD 精确命中 tag」「HEAD 落后于 tag」「非 git 目录」三态，以及实现自身的
// 降级契约：非仓库根不误命中父仓、git 命令失败/不可用皆落空串不抛错、多 tag 取首行。
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGitInfo, resolveBuildIdentity, type GitInfo } from './vite.gitInfo';

/** 在 cwd 里跑一条 git 命令（作者/提交者身份写死，避开机器上的全局 git 配置依赖） */
function git(cwd: string, args: string[]): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t'
    }
  });
}

/** 跑一条 git 命令并取 stdout（trim 后）——用于断言 git 自身的输出基准 */
function gitOut(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim();
}

/** 本文件用过的临时目录（afterEach 逐个 rm） */
const created: string[] = [];

/** 造一个临时目录（用例内各自一份；afterEach 统一清理） */
function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vv-gitinfo-'));
  created.push(dir);
  return dir;
}

afterEach(() => {
  while (created.length > 0) {
    const dir = created.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

describe('readGitInfo（构建期 git 身份探测）', () => {
  it('HEAD 精确命中 tag → tag 为该 tag 名，commit 为短 hash', () => {
    const dir = tmpDir();
    git(dir, ['init']);
    git(dir, ['commit', '--allow-empty', '-m', 'init']);
    git(dir, ['tag', 'v1.2.3']);

    const info = readGitInfo(dir);
    expect(info.tag).toBe('v1.2.3');
    expect(info.commit).toMatch(/^[0-9a-f]{7,}$/);
  });

  it('HEAD 落后于 tag → tag 为空串（不给带距离的 describe 串），commit 仍为短 hash', () => {
    const dir = tmpDir();
    git(dir, ['init']);
    git(dir, ['commit', '--allow-empty', '-m', 'init']);
    git(dir, ['tag', 'v1.0.0']);
    git(dir, ['commit', '--allow-empty', '-m', 'second']);

    const info = readGitInfo(dir);
    expect(info.tag).toBe('');
    expect(info.commit).toMatch(/^[0-9a-f]{7,}$/);
  });

  it('非 git 目录 → 两项皆空串且不抛错', () => {
    const dir = tmpDir();

    expect(readGitInfo(dir)).toEqual({ commit: '', tag: '' });
  });

  it('仓库子目录（非仓库根）→ 落空串，不命中上层父仓的 commit', () => {
    // 守卫语义：<cwd>/.git 不存在即判「非仓库」——否则 git 会向上层目录找仓库，
    // 命中无关的父仓并报出错的 commit/tag（此例中父仓有 commit 且带 tag）。
    const repo = tmpDir();
    git(repo, ['init']);
    git(repo, ['commit', '--allow-empty', '-m', 'init']);
    git(repo, ['tag', 'v9.9.9']);
    const sub = join(repo, 'sub');
    mkdirSync(sub);

    expect(readGitInfo(sub)).toEqual({ commit: '', tag: '' });
  });

  it('多个 tag 同指 HEAD → 取 git 输出的首行（不返回全部 / 不拼接）', () => {
    const dir = tmpDir();
    git(dir, ['init']);
    git(dir, ['commit', '--allow-empty', '-m', 'init']);
    git(dir, ['tag', 'v1.0.0']);
    git(dir, ['tag', 'v2.0.0']);

    // 与 git 自身在本仓的输出顺序对齐（git 的 tag 排序受全局 tag.sort 配置影响，
    // 故此处比对 git 的实际首行而非写死某个 tag 名）
    const first = gitOut(dir, ['tag', '--points-at', 'HEAD']).split('\n')[0] ?? '';
    expect(first).not.toBe('');
    expect(readGitInfo(dir).tag).toBe(first);
  });

  it('仓库无 commit（HEAD 未出生）→ git 命令失败 → 两项皆空串', () => {
    const dir = tmpDir();
    git(dir, ['init']);

    expect(readGitInfo(dir)).toEqual({ commit: '', tag: '' });
  });

  it('git 命令不可用 → 两项皆空串且不抛错', () => {
    // 缺 git 不得让构建失败（全局约束）：git 不在 PATH 上时 execFileSync 抛 ENOENT，
    // 由 gitOut 的 catch 兜住 → 空串。
    const dir = tmpDir();
    git(dir, ['init']);
    git(dir, ['commit', '--allow-empty', '-m', 'init']);
    const savedPath = process.env.PATH;
    process.env.PATH = '';
    try {
      expect(readGitInfo(dir)).toEqual({ commit: '', tag: '' });
    } finally {
      process.env.PATH = savedPath;
    }
  });
});

describe('resolveBuildIdentity（env 优先 + 惰性探测 + trim）', () => {
  it('两项 env 都给 → 原值返回且**不探测** git（惰性：省掉两个 git 子进程）', () => {
    let calls = 0;
    const probe = (): GitInfo => {
      calls += 1;
      return { commit: 'probed', tag: 'v-probed' };
    };
    const info = resolveBuildIdentity('/nonexistent', 'abc1234', 'v9.9.9-e2e', probe);
    expect(info).toEqual({ commit: 'abc1234', tag: 'v9.9.9-e2e' });
    expect(calls).toBe(0);
  });

  it('env 缺一项 → 只探测**一次**，缺项由探测补位、已给项保持 env 值', () => {
    let calls = 0;
    const probe = (): GitInfo => {
      calls += 1;
      return { commit: 'probed', tag: 'v-probed' };
    };
    expect(resolveBuildIdentity('/nonexistent', 'abc1234', undefined, probe)).toEqual({
      commit: 'abc1234',
      tag: 'v-probed'
    });
    expect(calls).toBe(1);
    expect(resolveBuildIdentity('/nonexistent', undefined, 'v9.9.9-e2e', probe)).toEqual({
      commit: 'probed',
      tag: 'v9.9.9-e2e'
    });
    expect(calls).toBe(2);
  });

  it('两项 env 都缺 → 探测一次，两项皆取探测值', () => {
    let calls = 0;
    const probe = (): GitInfo => {
      calls += 1;
      return { commit: 'probed', tag: 'v-probed' };
    };
    expect(resolveBuildIdentity('/nonexistent', undefined, undefined, probe)).toEqual({
      commit: 'probed',
      tag: 'v-probed'
    });
    expect(calls).toBe(1);
  });

  it('env 纯空白 → trim 后为空串（显式不可得，不回退探测）', () => {
    let calls = 0;
    const probe = (): GitInfo => {
      calls += 1;
      return { commit: 'probed', tag: 'v-probed' };
    };
    expect(resolveBuildIdentity('/nonexistent', '   ', '\t\n', probe)).toEqual({
      commit: '',
      tag: ''
    });
    expect(calls).toBe(0);
  });

  it('env 显式空串 → 空串（`??` 语义：显式不可得，不回退探测）', () => {
    let calls = 0;
    const probe = (): GitInfo => {
      calls += 1;
      return { commit: 'probed', tag: 'v-probed' };
    };
    expect(resolveBuildIdentity('/nonexistent', '', '', probe)).toEqual({ commit: '', tag: '' });
    expect(calls).toBe(0);
  });

  it('env 带首尾空白 → trim 后取值（注入值不含空白）', () => {
    const info = resolveBuildIdentity('/nonexistent', '  abc1234 ', '\tv9.9.9-e2e\n', () => ({
      commit: 'probed',
      tag: 'v-probed'
    }));
    expect(info).toEqual({ commit: 'abc1234', tag: 'v9.9.9-e2e' });
  });

  it('返回值恒为 string（不可得为空串，不产出 undefined——define 通道要求字符串字面量）', () => {
    const info = resolveBuildIdentity('/nonexistent', undefined, undefined, () => ({
      commit: '',
      tag: ''
    }));
    expect(typeof info.commit).toBe('string');
    expect(typeof info.tag).toBe('string');
  });
});
