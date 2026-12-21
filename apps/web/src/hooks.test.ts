import { describe, expect, it } from 'vitest';
import { reroute } from './hooks';

/** Reroute 钩子入参最小构造（纯函数直测，无需 SvelteKit 运行时） */
function rerouteOf(href: string): Promise<void | string> {
  return Promise.resolve(reroute({ url: new URL(href), fetch }));
}

describe('reroute 深链回落（单页查看器任意路径 → AppShell 路由 `/`）', () => {
  it('根路径不改写（返回 undefined，保持原 URL 路由）', async () => {
    await expect(rerouteOf('http://localhost/')).resolves.toBeUndefined();
  });

  it('根路径带查询串仍不改写（查询不参与路由判定）', async () => {
    await expect(rerouteOf('http://localhost/?x=1')).resolves.toBeUndefined();
  });

  it('任意深链路径改写为 `/`（静态 SPA fallback 下仍渲染应用壳，PWA-11）', async () => {
    await expect(rerouteOf('http://localhost/deep/link/path?x=1')).resolves.toBe('/');
    await expect(rerouteOf('http://localhost/a/b/c')).resolves.toBe('/');
  });
});
