// sourceErrors.test.ts — sourceErrors 状态域单测（M31 复合键改造，plan Task 16）。
//
// 形态备案：.svelte.ts 的 runes（$state）在根 vitest（无 svelte 插件）不可编译求值，
// 此前本域不进 vitest 直测（行为验证落 e2e TSE-01~05）。M31 后键判据从「裸 storeId
// 存在性」变为「`${storeId}\u0000${path}` 复合键形态」，键形状与清除范围需要行为
// 直测面，故以 **globalThis.$state 恒等桩 + beforeAll 动态导入**承接：模块体对状态
// 只做属性级写与 delete（文件头约束 2），恒等桩下普通对象的属性写/delete 语义与
// $state 深层代理一致；桩不含响应性语义（代理触发重渲不在直测面），仍由 e2e TSE
// 收口。桩必须在模块体求值（动态导入）前置位——静态导入会被提升到桩之前。
//
// 模块级单例（sourceErrors 常驻留痕）跨用例共享 → beforeEach 全清兜底。

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SourceError } from './sourceErrors.svelte';

type SourceErrorsModule = typeof import('./sourceErrors.svelte');
let mod: SourceErrorsModule;

beforeAll(async () => {
  // $state 恒等桩：编译器宏在纯 TS 运行时是未绑定标识符，落到 globalThis.$state。
  vi.stubGlobal('$state', <T>(initial: T): T => initial);
  mod = await import('./sourceErrors.svelte');
});

beforeEach(() => {
  for (const key of Object.keys(mod.sourceErrors)) delete mod.sourceErrors[key];
});

describe('复合键读写', () => {
  it('setSourceError 落复合键（storeId+\\u0000+空 path），裸键形态不复存在', () => {
    mod.setSourceError('s1', 'src-a', 'boom');
    expect(mod.sourceErrorOf('s1')?.message).toBe('boom');
    expect(Object.keys(mod.sourceErrors)).toContain('s1\u0000');
    expect(Object.keys(mod.sourceErrors)).not.toContain('s1');
  });

  it('源级与节点级同源共存不碰撞（分隔符防歧义，双条独立留痕）', () => {
    mod.setSourceError('s1', 'src-a', 'src boom');
    mod.setNodeError('s1', '/a.md', 'a.md', 'node boom');
    const src = mod.sourceErrorOf('s1');
    const node = mod.nodeErrorOf('s1', '/a.md');
    expect(src).toBeDefined();
    expect(node).toBeDefined();
    expect(src).not.toBe(node);
    expect(src?.message).toBe('src boom');
    expect(node?.message).toBe('node boom');
    expect(Object.keys(mod.sourceErrors)).toHaveLength(2);
  });

  it('path 恒非空（TreeNode.path 原形，根子节点即裸名）→ 节点键永不退化成源键', () => {
    mod.setNodeError('s1', '/x', 'x', 'm');
    expect(Object.keys(mod.sourceErrors)).toEqual(['s1\u0000/x']);
    expect(mod.sourceErrorOf('s1')).toBeUndefined();
  });
});

describe('源级兼容（旧调用面签名不变，源级行为零变化）', () => {
  it('setSourceError(storeId, label, message) 三参签名不变，值域补 path 空串', () => {
    mod.setSourceError('s1', 'src-a', 'boom');
    const err: SourceError | undefined = mod.sourceErrorOf('s1');
    expect(err).toMatchObject({ storeId: 's1', label: 'src-a', message: 'boom', path: '' });
    expect(typeof err?.at).toBe('number');
    expect(err?.at).toBeGreaterThan(0);
  });

  it('clearSourceError 删键（徽标判据=键存在），缺席无操作不抛', () => {
    mod.setSourceError('s1', 'src-a', 'boom');
    mod.clearSourceError('s1');
    expect(mod.sourceErrorOf('s1')).toBeUndefined();
    expect(Object.keys(mod.sourceErrors)).toHaveLength(0);
    expect(() => mod.clearSourceError('ghost')).not.toThrow();
  });

  it('同源重写覆盖旧留痕（单条，不累积）', () => {
    mod.setSourceError('s1', 'src-a', 'first');
    mod.setSourceError('s1', 'src-a', 'second');
    expect(Object.keys(mod.sourceErrors)).toHaveLength(1);
    expect(mod.sourceErrorOf('s1')?.message).toBe('second');
  });
});

describe('node 域 set/clear', () => {
  it('setNodeError(storeId, path, label, message) 落复合键，值带 path', () => {
    mod.setNodeError('s2', '/a/b.md', 'b.md', 'deny');
    expect(mod.nodeErrorOf('s2', '/a/b.md')).toMatchObject({
      storeId: 's2',
      path: '/a/b.md',
      label: 'b.md',
      message: 'deny'
    });
  });

  it('clearNodeError 只清该节点键，同源其他节点与源级留痕不受牵连', () => {
    mod.setSourceError('s2', 'src-b', 'src');
    mod.setNodeError('s2', '/a.md', 'a.md', 'm1');
    mod.setNodeError('s2', '/c.md', 'c.md', 'm2');
    mod.clearNodeError('s2', '/a.md');
    expect(mod.nodeErrorOf('s2', '/a.md')).toBeUndefined();
    expect(mod.nodeErrorOf('s2', '/c.md')?.message).toBe('m2');
    expect(mod.sourceErrorOf('s2')).toBeDefined();
  });

  it('未知 path 查询返回 undefined；clearNodeError 缺席无操作', () => {
    expect(mod.nodeErrorOf('s2', '/nope')).toBeUndefined();
    expect(() => mod.clearNodeError('s2', '/nope')).not.toThrow();
  });

  it('setNodeError 同节点重写覆盖（单条）', () => {
    mod.setNodeError('s2', '/a.md', 'a.md', 'old');
    mod.setNodeError('s2', '/a.md', 'a.md', 'new');
    expect(mod.nodeErrorOf('s2', '/a.md')?.message).toBe('new');
    expect(Object.keys(mod.sourceErrors)).toHaveLength(1);
  });
});

describe('前缀清理（源移除 → 该源全部留痕同清）', () => {
  it('clearSourceErrorsNotIn：不在场源的源级+节点级一并清，在场源原样保留', () => {
    mod.setSourceError('s1', 'src-a', 'keep');
    mod.setNodeError('s1', '/a.md', 'a.md', 'keep-node');
    mod.setSourceError('s2', 'src-b', 'drop');
    mod.setNodeError('s2', '/b.md', 'b.md', 'drop-node');
    mod.setNodeError('s3', '/c.md', 'c.md', 'drop-node-only');
    mod.clearSourceErrorsNotIn(new Set(['s1']));
    expect(Object.keys(mod.sourceErrors)).toEqual(['s1\u0000', 's1\u0000/a.md']);
    expect(mod.sourceErrorOf('s2')).toBeUndefined();
    expect(mod.nodeErrorOf('s2', '/b.md')).toBeUndefined();
    expect(mod.nodeErrorOf('s3', '/c.md')).toBeUndefined();
    expect(mod.sourceErrorOf('s1')?.message).toBe('keep');
    expect(mod.nodeErrorOf('s1', '/a.md')?.message).toBe('keep-node');
  });

  it('在场集为空 → 全清；全在场 → 无操作', () => {
    mod.setSourceError('s1', 'src-a', 'm');
    mod.setNodeError('s1', '/a.md', 'a.md', 'n');
    mod.clearSourceErrorsNotIn(new Set());
    expect(Object.keys(mod.sourceErrors)).toHaveLength(0);
    mod.setSourceError('s1', 'src-a', 'm');
    mod.clearSourceErrorsNotIn(new Set(['s1']));
    expect(mod.sourceErrorOf('s1')).toBeDefined();
  });
});
