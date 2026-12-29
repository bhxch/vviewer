// foreignMountCore.test.ts — 共享 foreign 挂载核心行为锚（GPL 可选渲染器 Task 3）：
// ① prepareHost 时序（core import → prepareHost → load）与资产基座切换/恢复；
// ② 顶层 mount 共享串行队列（并发不重叠）与失败不毒化队列。
// mock 面：@file-viewer/core 换最小桩（基座 setter 记 baseEvents + state.base，
// dispatcher 返回统一 handler 记录 events/handlerSeenBase），被测对象是挂载核心的
// 时序与队列簿记，非渲染包本体。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ForeignMountArgs } from '@bhxch/vviewer-render-foreign';
import { createForeignGroupMount, type ForeignPlugin } from './foreignMountCore';

const h = vi.hoisted(() => ({
  state: { base: '' },
  events: [] as string[],
  baseEvents: [] as string[],
  handlerSeenBase: [] as string[],
  // per-test handler 门控钩子（串行队列用例挂起首个 handler；缺省直接放行）
  onHandler: null as null | ((args: unknown[]) => Promise<void> | void)
}));

vi.mock('@file-viewer/core', () => ({
  setDefaultFileViewerAssetBaseUrl: (base: string) => {
    h.state.base = base;
    h.baseEvents.push(base);
  },
  createRendererRegistry: (definitions: readonly unknown[]) => ({ definitions }),
  createFileViewerRendererDispatcher: () => ({
    get: () => async (...args: unknown[]) => {
      h.events.push('handler');
      h.handlerSeenBase.push(h.state.base);
      await h.onHandler?.(args);
      return { unmount: () => {} };
    }
  }),
  findFileViewerZoomProvider: () => null
}));

function plugin(id = 'mock-plugin'): ForeignPlugin {
  return { id, definitions: [], handlers: [] };
}

/** 最小 ForeignMountArgs（bridge render 传入形态的子集）：target 缺省新建容器 */
function args(name: string, target: HTMLElement = document.createElement('div')): ForeignMountArgs {
  return {
    data: new Uint8Array([1]),
    file: new File([new Uint8Array([1])], name),
    name,
    target,
    signal: new AbortController().signal,
    renderNested: async () => {},
    resolveSibling: async () => null
  };
}

beforeEach(() => {
  h.events.length = 0;
  h.baseEvents.length = 0;
  h.handlerSeenBase.length = 0;
  h.onHandler = null;
});

describe('createForeignGroupMount（共享 foreign 挂载核心）', () => {
  it('prepareHost runs after core import and before load; handler receives switched asset base; base restored', async () => {
    const events = h.events;
    const mount = createForeignGroupMount({
      id: 'gpl-test',
      assemblyBase: () => 'https://base.test/',
      assetBaseFor: (ext) => (ext === 'dxf' ? 'https://gpl.test/assets/' : null),
      prepareHost: async (core) => {
        // prepareHost 实参 = 已 import 的 core 命名空间（import 先于 prepareHost）
        expect(typeof core.createRendererRegistry).toBe('function');
        events.push('prepare');
      },
      load: async () => {
        events.push('load');
        return plugin('gpl-test');
      }
    });
    await mount(args('a.dxf'));
    expect(events).toEqual(['prepare', 'load', 'handler']);
    // mock：初始装配基座 → 组资产基座切换（先于 handler）→ finally 恢复装配基座
    expect(h.baseEvents).toEqual([
      'https://base.test/',
      'https://gpl.test/assets/',
      'https://base.test/'
    ]);
    expect(h.handlerSeenBase).toEqual(['https://gpl.test/assets/']);
  });

  it('two top-level mounts are serialized (no overlap) and failure does not poison queue', async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => (releaseFirst = r));
    const started: string[] = [];
    const finished: string[] = [];
    h.onHandler = async (callArgs) => {
      const ext = String(callArgs[2]);
      started.push(ext);
      if (ext === 'dwg') await firstGate;
      finished.push(ext);
    };
    const first = createForeignGroupMount({
      id: 'serial-one',
      assemblyBase: () => 'https://base.test/',
      assetBaseFor: (ext) => (ext === 'dwg' ? 'https://one.test/' : null),
      load: async () => plugin('serial-one')
    });
    const second = createForeignGroupMount({
      id: 'serial-two',
      assemblyBase: () => 'https://base.test/',
      assetBaseFor: (ext) => (ext === 'dxf' ? 'https://two.test/' : null),
      load: async () => plugin('serial-two')
    });

    const p1 = first(args('a.dwg'));
    await vi.waitFor(() => expect(started).toEqual(['dwg']));
    const p2 = second(args('b.dxf'));
    // 释放前给事件循环足够机会：第二个顶层 mount 不得启动（串行队列生效）
    await new Promise((r) => setTimeout(r, 20));
    expect(started).toEqual(['dwg']);
    expect(finished).toEqual([]);

    releaseFirst();
    await Promise.all([p1, p2]);
    expect(started).toEqual(['dwg', 'dxf']);
    expect(finished).toEqual(['dwg', 'dxf']);

    // 失败不毒化队列：load 拒绝后，后续顶层 mount 仍正常执行
    h.onHandler = null;
    h.events.length = 0;
    const failing = createForeignGroupMount({
      id: 'serial-fail',
      assemblyBase: () => 'https://base.test/',
      load: async () => {
        h.events.push('load:fail');
        throw new Error('load failed');
      }
    });
    await expect(failing(args('c.dwg'))).rejects.toThrow('load failed');
    const third = createForeignGroupMount({
      id: 'serial-three',
      assemblyBase: () => 'https://base.test/',
      load: async () => {
        h.events.push('load:three');
        return plugin('serial-three');
      }
    });
    await third(args('d.dxf'));
    expect(h.events).toEqual(['load:fail', 'load:three', 'handler']);
  });

  it('same mount retries load after a load rejection (failed load is not cached)', async () => {
    let attempts = 0;
    const mount = createForeignGroupMount({
      id: 'retry-one',
      assemblyBase: () => 'https://base.test/',
      load: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('manifest failed');
        return plugin('retry-one');
      }
    });
    await expect(mount(args('a.dxf'))).rejects.toThrow('manifest failed');
    expect(h.events).toEqual([]);
    await mount(args('a.dxf'));
    expect(attempts).toBe(2);
    expect(h.events).toEqual(['handler']);
  });
});
