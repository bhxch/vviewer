import { existsSync, readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reroute, reroutePath } from './hooks';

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

  it('base 非空（/vviewer 子路径托管）：根不改写，深链/域根回落 base 根（带 base 前缀满足服务端 startsWith 校验）', () => {
    expect(reroutePath('/vviewer/', '/vviewer/')).toBeUndefined();
    expect(reroutePath('/vviewer/deep/link/path', '/vviewer/')).toBe('/vviewer/');
    expect(reroutePath('/', '/vviewer/')).toBe('/vviewer/');
    // 无尾斜杠根路径 /<base>：回落 ROOT（客户端 slice(base.length) 归 '/'，浏览器 URL 仍保留）
    expect(reroutePath('/vviewer', '/vviewer/')).toBe('/vviewer/');
  });

  it('base 感知接线：ROOT 由 $app/paths 的 resolve("/") 求得（非硬编码 "/"）', () => {
    // vitest 转译 import.meta.url（仓内源码契约先例：双 cwd 兼容根 / apps/web）
    const src = readFileSync(
      [resolvePath('apps/web/src/hooks.ts'), resolvePath('src/hooks.ts')].find((p) => existsSync(p))!,
      'utf8'
    );
    expect(src).toMatch(/import \{ resolve \} from '\$app\/paths';/);
    expect(src).toMatch(/const ROOT = resolve\('\/'\);/);
    expect(src).toMatch(/reroutePath\(url\.pathname, ROOT\)/);
  });
});
