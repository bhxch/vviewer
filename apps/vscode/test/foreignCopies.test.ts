// foreignCopies.test.ts — VSCode 侧 foreign 纯模块副本行为锚
// （foreignAssets / foreignZoom / foreignWorkerBridge；Task 10 从 web lib 同源复制后补单测）。
//
// 覆盖面：
// - foreignAssets：基座归一（尾斜杠/空白）、per-package 派生、空基座绝不回落 CDN
// - foreignZoom：ctrl+wheel 乘性缩放（rAF 帧合并）、min/max 钳制 no-op、setZoom 缺席兜底、
//   detach 幂等、同 target 重接线先摘旧、provider 异常不毒化后续帧
// - foreignWorkerBridge：跨域 module worker 经同源 blob 引导、就绪标记前缓冲 postMessage、
//   失败标记转标准 error 事件、同源 URL 与外来 blob 直通不缓冲
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FOREIGN_ASSET_PACKAGES,
  normalizeForeignAssetBase,
  resolveForeignAssetBase,
  resolveForeignAssetPackageBase,
  type ForeignAssetPackage
} from '../src/webview/foreignAssets';
import { wireForeignZoom, type ForeignZoomProvider } from '../src/webview/foreignZoom';
import { installForeignWorkerBridge } from '../src/webview/foreignWorkerBridge';

describe('foreignAssets（VSCode 副本）', () => {
  it('resolveForeignAssetBase：null/空/空白 → 空串（绝不回落 CDN）；补尾斜杠', () => {
    expect(resolveForeignAssetBase()).toBe('');
    expect(resolveForeignAssetBase(null)).toBe('');
    expect(resolveForeignAssetBase('')).toBe('');
    expect(resolveForeignAssetBase('   ')).toBe('');
    expect(resolveForeignAssetBase('https://webview/assets/foreign')).toBe(
      'https://webview/assets/foreign/'
    );
    expect(resolveForeignAssetBase('https://webview/assets/foreign/')).toBe(
      'https://webview/assets/foreign/'
    );
    expect(normalizeForeignAssetBase('  https://x.test/a  ')).toBe('https://x.test/a/');
  });

  it('resolveForeignAssetPackageBase：CDN 形态按包替换，合并树同 base，空 base → 空串', () => {
    const cdn = 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/viewer/';
    expect(resolveForeignAssetPackageBase('assets-standard', cdn)).toBe(cdn);
    expect(resolveForeignAssetPackageBase('assets-chm', cdn)).toBe(
      'https://cdn.jsdelivr.net/npm/@file-viewer/assets-chm@3.4.2/viewer/'
    );
    const merged = 'https://webview/assets/foreign/';
    for (const pkg of FOREIGN_ASSET_PACKAGES as readonly ForeignAssetPackage[]) {
      expect(resolveForeignAssetPackageBase(pkg, merged), pkg).toBe(merged);
    }
    expect(resolveForeignAssetPackageBase('assets-chm', '')).toBe('');
    expect(resolveForeignAssetPackageBase('assets-chm')).toBe('');
  });
});

/** 受控 zoom provider 桩：记录调用 + 可编程当前态。 */
function makeProvider(scale = 1, bounds: { minScale?: number; maxScale?: number } = {}) {
  const calls: Array<{ kind: 'setZoom' | 'zoomIn' | 'zoomOut'; value?: number }> = [];
  const provider: ForeignZoomProvider = {
    zoomIn: () => {
      calls.push({ kind: 'zoomIn' });
      return {};
    },
    zoomOut: () => {
      calls.push({ kind: 'zoomOut' });
      return {};
    },
    setZoom: (next) => {
      calls.push({ kind: 'setZoom', value: next });
      scale = next;
      return {};
    },
    getState: () => ({ scale, minScale: bounds.minScale, maxScale: bounds.maxScale })
  };
  return { provider, calls };
}

function wheel(target: HTMLElement, init: WheelEventInit & { ctrlKey?: boolean }): boolean {
  const e = new WheelEvent('wheel', { cancelable: true, bubbles: true, ...init });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 40));

describe('foreignZoom（VSCode 副本）', () => {
  it('ctrl+wheel 放大：preventDefault + 乘性步进 setZoom', async () => {
    const { provider, calls } = makeProvider(1);
    const target = document.createElement('div');
    const detach = wireForeignZoom(target, provider);
    const prevented = wheel(target, { ctrlKey: true, deltaY: -120, deltaMode: 0 });
    await tick();
    expect(prevented).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ kind: 'setZoom', value: expect.closeTo(Math.exp(120 / 1000), 5) });
    detach();
  });

  it('非 ctrl wheel（含 metaKey）不拦截不缩放', async () => {
    const { provider, calls } = makeProvider(1);
    const target = document.createElement('div');
    const detach = wireForeignZoom(target, provider);
    expect(wheel(target, { deltaY: -120 })).toBe(false);
    expect(wheel(target, { metaKey: true, deltaY: -120 })).toBe(false);
    await tick();
    expect(calls).toEqual([]);
    detach();
  });

  it('同帧多事件合并（恰一次 setZoom）；跨帧逐帧各一次；deltaMode 1 按 16px/行', async () => {
    const { provider, calls } = makeProvider(1);
    const target = document.createElement('div');
    const detach = wireForeignZoom(target, provider);
    wheel(target, { ctrlKey: true, deltaY: -100 });
    wheel(target, { ctrlKey: true, deltaY: -100 });
    await tick();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ kind: 'setZoom', value: expect.closeTo(Math.exp(200 / 1000), 5) });
    wheel(target, { ctrlKey: true, deltaY: -3, deltaMode: 1 });
    await tick();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({
      kind: 'setZoom',
      value: expect.closeTo(Math.exp(200 / 1000) * Math.exp(48 / 1000), 5)
    });
    detach();
  });

  it('min/max 钳制：越界 no-op 跳过 setZoom；零 delta 仍拦截但不缩放', async () => {
    const { provider, calls } = makeProvider(2, { minScale: 0.25, maxScale: 2 });
    const target = document.createElement('div');
    const detach = wireForeignZoom(target, provider);
    wheel(target, { ctrlKey: true, deltaY: -120 });
    await tick();
    expect(calls).toEqual([]);
    const prevented = wheel(target, { ctrlKey: true, deltaY: 0 });
    await tick();
    expect(prevented).toBe(true);
    expect(calls).toEqual([]);
    detach();
  });

  it('setZoom 缺席按方向回落 zoomIn/zoomOut', async () => {
    const calls: string[] = [];
    const provider: ForeignZoomProvider = {
      zoomIn: () => {
        calls.push('in');
        return {};
      },
      zoomOut: () => {
        calls.push('out');
        return {};
      },
      getState: () => ({ scale: 1 })
    };
    const target = document.createElement('div');
    const detach = wireForeignZoom(target, provider);
    wheel(target, { ctrlKey: true, deltaY: -100 });
    await tick();
    wheel(target, { ctrlKey: true, deltaY: 100 });
    await tick();
    expect(calls).toEqual(['in', 'out']);
    detach();
  });

  it('detach 摘除幂等；同 target 重接线先摘旧（旧 listener 不再触发）', async () => {
    const first = makeProvider(1);
    const second = makeProvider(1);
    const target = document.createElement('div');
    const detach1 = wireForeignZoom(target, first.provider);
    const detach2 = wireForeignZoom(target, second.provider);
    detach1(); // 已被顶替：幂等空操作，不得摘掉第二接线
    detach1();
    wheel(target, { ctrlKey: true, deltaY: -120 });
    await tick();
    expect(first.calls).toEqual([]);
    expect(second.calls).toHaveLength(1);
    detach2();
    detach2();
    expect(wheel(target, { ctrlKey: true, deltaY: -120 })).toBe(false);
  });

  it('provider 同步抛错不毒化后续帧', async () => {
    let fail = true;
    const provider: ForeignZoomProvider = {
      zoomIn: () => ({}),
      zoomOut: () => ({}),
      setZoom: () => {
        if (fail) throw new Error('boom');
        return {};
      },
      getState: () => ({ scale: 1 })
    };
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = document.createElement('div');
    const detach = wireForeignZoom(target, provider);
    wheel(target, { ctrlKey: true, deltaY: -120 });
    await tick();
    fail = false;
    wheel(target, { ctrlKey: true, deltaY: -120 });
    await tick();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
    detach();
  });
});

const READY_MARKER = '__vvForeignWorkerBridgeReady';
const BOOTSTRAP_ERROR = '__vvForeignWorkerBridgeError';
const CDN_URL = 'https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/viewer/psd.worker.js';

class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  readonly url: string | URL;
  readonly options?: WorkerOptions;
  readonly sent: unknown[] = [];
  constructor(url: string | URL, options?: WorkerOptions) {
    super();
    this.url = url;
    this.options = options;
    FakeWorker.instances.push(this);
  }
  postMessage(data: unknown): void {
    this.sent.push(data);
  }
  terminate(): void {}
}

const blobs: Blob[] = [];
const urlRuntime = URL as unknown as {
  createObjectURL?: (blob: Blob) => string;
};
const originalWorker = (globalThis as { Worker?: unknown }).Worker;
const originalCreateObjectURL = urlRuntime.createObjectURL;

function installBridge(): typeof Worker {
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  installForeignWorkerBridge();
  return window.Worker;
}

function sentOf(w: Worker): unknown[] {
  return FakeWorker.instances.find((i) => i === (w as unknown as FakeWorker))?.sent ?? [];
}

describe('foreignWorkerBridge（VSCode 副本）', () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    blobs.length = 0;
    urlRuntime.createObjectURL = (b: Blob) => {
      blobs.push(b);
      return `blob:mock-${blobs.length}`;
    };
  });

  afterAll(() => {
    (globalThis as { Worker?: unknown }).Worker = originalWorker;
    urlRuntime.createObjectURL = originalCreateObjectURL;
  });

  it('跨域 module worker → 同源 blob 引导：就绪前缓冲 postMessage，就绪标记后按序放行', async () => {
    const Bridged = installBridge();
    const w = new Bridged(CDN_URL, { type: 'module' });
    expect(blobs).toHaveLength(1);
    const script = await blobs[0]?.text();
    expect(script).toContain('import(');
    expect(script).toContain(READY_MARKER);
    w.postMessage('m1');
    w.postMessage('m2');
    expect(sentOf(w)).toEqual([]);
    w.dispatchEvent(new MessageEvent('message', { data: { [READY_MARKER]: true } }));
    expect(sentOf(w)).toEqual(['m1', 'm2']);
    w.postMessage('m3');
    expect(sentOf(w)).toEqual(['m1', 'm2', 'm3']);
  });

  it('bootstrap reject 失败标记 → error 事件收口，缓冲弃置不 flush', () => {
    const Bridged = installBridge();
    const w = new Bridged(CDN_URL, { type: 'module' });
    const errors: string[] = [];
    w.addEventListener('error', (e) => errors.push((e as ErrorEvent).message));
    w.postMessage('first-request');
    expect(sentOf(w)).toEqual([]);
    w.dispatchEvent(
      new MessageEvent('message', {
        data: { [READY_MARKER]: false, [BOOTSTRAP_ERROR]: 'net::ERR_INTERNET_DISCONNECTED' }
      })
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('net::ERR_INTERNET_DISCONNECTED');
    expect(sentOf(w)).toEqual([]);
  });

  it('引导体脚本含 .catch 失败回发（脚本级锚）', async () => {
    const Bridged = installBridge();
    new Bridged(CDN_URL, { type: 'module' });
    const script = await blobs[0]?.text();
    expect(script).toContain(').catch(');
    expect(script).toContain(`${JSON.stringify(READY_MARKER)}: false`);
    expect(script).toContain(JSON.stringify(BOOTSTRAP_ERROR));
  });

  it('同源 URL 与外来 blob 直通不包（零缓冲，不经引导体）', () => {
    const Bridged = installBridge();
    const same = new Bridged(`${location.origin}/libarchive/worker-bundle.js`, { type: 'module' });
    same.postMessage('direct');
    expect(sentOf(same)).toEqual(['direct']);
    const foreign = new Bridged(`blob:${location.origin}/upstream-1`, { type: 'module' });
    foreign.postMessage('first-frame');
    expect(sentOf(foreign)).toEqual(['first-frame']);
    expect(blobs).toHaveLength(0);
  });
});
