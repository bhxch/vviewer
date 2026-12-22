import { describe, expect, it } from 'vitest';

// excludeMatch.test.ts — D5/C-F10 excludedPatterns 三入口统一（2026-12-22 残余收口
// spec §6.1 D5）：共享排除判定与 rg 排除 glob 转换的单测。
// - isExcludedName 与既有 FileTree/TreeNodeRow excluded()、quickOpen excludedName()
//   逐字同语义（名字全等或 `*.后缀` 结尾匹配）——历史行为零变化；
// - isExcludedPath 为路径形态（任一段 basename 命中即排除，目录整棵剪枝语义）；
// - toRgExcludeGlobs 产出 /api/search exclude 字段的线格式（rg 排除 glob，`!` 前缀），
//   与客户端事后过滤（isExcludedPath）语义等价——不可表达为 rg glob 的 pattern
//   （含 /、glob 元字符、`!` 开头）跳过不下发，由客户端事后过滤兜底，保证新旧
//   服务端两侧结果一致。

import { isExcludedName, isExcludedPath, toRgExcludeGlobs } from './excludeMatch';

describe('isExcludedName（与 FileTree/TreeNodeRow/quickOpen 既有语义逐字一致）', () => {
  it('全名相等命中', () => {
    expect(isExcludedName('node_modules', ['node_modules'])).toBe(true);
    expect(isExcludedName('.git', ['.git'])).toBe(true);
  });

  it('全名不等不命中（前缀命中不算）', () => {
    expect(isExcludedName('.github', ['.git'])).toBe(false);
    expect(isExcludedName('node_modulesX', ['node_modules'])).toBe(false);
    expect(isExcludedName('a', ['ab'])).toBe(false);
  });

  it('`*.后缀` 通配：以 name 结尾匹配', () => {
    expect(isExcludedName('a.log', ['*.log'])).toBe(true);
    expect(isExcludedName('x.tar.gz', ['*.tar.gz'])).toBe(true);
    expect(isExcludedName('log', ['*.log'])).toBe(false);
    expect(isExcludedName('alog', ['*.log'])).toBe(false);
  });

  it('历史奇异形态保真：name 恰为 `.log` 时 endsWith(`.log`) 命中（现状逐字）', () => {
    // p.startsWith('*.') && name.endsWith(p.slice(1)) —— name '.log' 结尾恰为 '.log'
    expect(isExcludedName('.log', ['*.log'])).toBe(true);
  });

  it('空规则不排除；非 `*.` 开头的 pattern 只按全名相等', () => {
    expect(isExcludedName('node_modules', [])).toBe(false);
    expect(isExcludedName('node_modules', ['node_modules', '*.log'])).toBe(true);
    expect(isExcludedName('a*b', ['a*b'])).toBe(true); // 无 glob 语义：字面全等
    expect(isExcludedName('axb', ['a*b'])).toBe(false);
  });
});

describe('isExcludedPath（任一段 basename 命中即排除）', () => {
  it('目录段命中：整棵子树路径排除', () => {
    expect(isExcludedPath('node_modules/pkg/index.js', ['node_modules'])).toBe(true);
    expect(isExcludedPath('node_modules', ['node_modules'])).toBe(true);
    expect(isExcludedPath('src/node_modules/deep/a.ts', ['node_modules'])).toBe(true);
  });

  it('文件 basename 命中：全名与 `*.后缀` 两形态', () => {
    expect(isExcludedPath('sub/secret.txt', ['secret.txt'])).toBe(true);
    expect(isExcludedPath('logs/app.log', ['*.log'])).toBe(true);
    expect(isExcludedPath('app.log', ['*.log'])).toBe(true);
  });

  it('目录名带后缀形态：任一段命中即排除（`*.log` 排除名为 `x.log` 的目录下文件）', () => {
    expect(isExcludedPath('dir.log/a.txt', ['*.log'])).toBe(true);
    expect(isExcludedPath('keep/sub.txt/inner.md', ['*.txt'])).toBe(true);
  });

  it('未命中：路径与 pattern 无关', () => {
    expect(isExcludedPath('src/lib/main.ts', ['node_modules', '*.log'])).toBe(false);
    expect(isExcludedPath('a/node_modulesX/b.ts', ['node_modules'])).toBe(false);
    expect(isExcludedPath('', ['node_modules'])).toBe(false);
  });
});

describe('toRgExcludeGlobs（/api/search exclude 线格式：rg 排除 glob）', () => {
  it('exact 名 → `!**/p/**` + `!p` 两条（目录子树 + 同名文件/目录）', () => {
    expect(toRgExcludeGlobs(['node_modules'])).toEqual(['!**/node_modules/**', '!node_modules']);
    expect(toRgExcludeGlobs(['.git'])).toEqual(['!**/.git/**', '!.git']);
  });

  it('`*.ext` → `!*.ext` 单条（rg 的 basename glob 同步剪除同名目录）', () => {
    expect(toRgExcludeGlobs(['*.log'])).toEqual(['!*.log']);
    expect(toRgExcludeGlobs(['*.tar.gz'])).toEqual(['!*.tar.gz']);
  });

  it('多 pattern 按序展开', () => {
    expect(toRgExcludeGlobs(['node_modules', '*.log'])).toEqual([
      '!**/node_modules/**',
      '!node_modules',
      '!*.log'
    ]);
  });

  it('空列表与空串 pattern', () => {
    expect(toRgExcludeGlobs([])).toEqual([]);
    expect(toRgExcludeGlobs([''])).toEqual([]);
  });

  it('不可表达为 rg glob 的 pattern 跳过（客户端事后过滤兜底，两侧语义一致）', () => {
    expect(toRgExcludeGlobs(['a/b'])).toEqual([]); // 含 / ：名字语义下 no-op
    expect(toRgExcludeGlobs(['foo*bar'])).toEqual([]); // 中缀 glob 元字符：rg 会扩义
    expect(toRgExcludeGlobs(['*.l*g'])).toEqual([]); // `*.` 形态外的第二个 `*`
    expect(toRgExcludeGlobs(['a?b'])).toEqual([]); // `?` 元字符
    expect(toRgExcludeGlobs(['a[b]'])).toEqual([]); // 字符类元字符
    expect(toRgExcludeGlobs(['a{b,c}'])).toEqual([]); // 花括号交替：rg 会扩义
    expect(toRgExcludeGlobs(['!important'])).toEqual([]); // `!` 开头与否定前缀冲突
    expect(toRgExcludeGlobs(['data*'])).toEqual([]); // `*` 非 `*.` 前缀形态
    expect(toRgExcludeGlobs(['*'])).toEqual([]); // 裸 `*`：rg 剪全部，名字语义 no-op
    expect(toRgExcludeGlobs(['*foo'])).toEqual([]); // `*` 后非 `.`：rg 扩义剪 `barfoo`，名字语义字面全等
  });
});
