// generatedExtFailFast.test.ts — 构建期「生成物在位」fail-fast（D-1）源码契约。
//
// 缺陷面（spec 2026-11-20 §6.1）：扩展名清单**不入库**——占位（空集）
// （`GENERATED_EXTENSIONS: readonly string[] = []`）由 `pnpm install` 的 postinstall 钩子写
// （模块图可解析用——spec F 构建
// 源头化），真实清单由 `pnpm gen:sources` 就地覆写生成。未跑该步时：
//   · web 构建**静默通过**（只对 queries 树 fail-fast，对清单零检查）→ 产物「无
//     generated 补空位」→ e2e BND-09 恒红，且报错只呈现为「ipynb 落 hex 兜底」，
//     不指向真实原因；
//   · vscode 构建只 `console.warn` → 构建照过、selector 认领面静默缩水。
// 故两侧统一升为 **fail-fast**（spec M16：两侧口径必须一致，否则同一缺陷在 vscode
// 侧继续潜伏），错误文案给出**双指针**修复命令（照 server/grammar-lib/build.rs 缺失提示形态）。
//
// 根 vitest 无 svelte 插件，vite.config.ts 不可安全 import（sveltekit() 插件在模块
// 求值期即被构造）——按仓内既有「源码契约断言」先例（appShellZenSide.test.ts 等）
// 锁定接线；行为面由构建实跑 + e2e BND-08/09 的条件 skip 守卫承接。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 仓库根定位：vitest 会转译 import.meta.url（非 file scheme，foreignRenderers.test.ts
 * 同款结论）→ 按 cwd 向上找工作区标志文件，兼容「仓库根」与「apps/web」双 cwd。
 */
function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(resolve(dir, 'pnpm-workspace.yaml'))) return resolve(dir);
    const up = resolve(dir, '..');
    if (up === dir) break;
    dir = up;
  }
  return process.cwd();
}

const ROOT = repoRoot();

const web = readFileSync(resolve(ROOT, 'apps/web/vite.config.ts'), 'utf8');
const vscodeBuild = readFileSync(resolve(ROOT, 'apps/vscode/build.mjs'), 'utf8');

/**
 * 取自标记起、到下一个**顶层**声明为止的代码块（顶层判据 = 行首无缩进）。
 * 目的：断言只落在目标函数体内，不跨到相邻函数命中同名字符串（否则「文案含双指针」
 * 这类断言会被别处的 `pnpm gen:sources` 误满足 → 恒真）。
 */
function blockOf(src: string, marker: string): string {
  const start = src.indexOf(marker);
  if (start < 0) return '';
  const rest = src.slice(start + marker.length);
  const next = rest.search(/\n(?=\/\*\*|\/\/|function |const |export |import )/);
  return next < 0 ? src.slice(start) : src.slice(start, start + marker.length + next);
}

describe('web 构建期「生成物在位」fail-fast（D-1）', () => {
  it('vite.config.ts 注册生成物在位检查插件（与 queries 树同族位置）', () => {
    expect(web).toContain("name: 'assert-generated-extensions'");
    expect(web).toMatch(/plugins:\s*\[[\s\S]{0,800}?assertGeneratedExtensionsInPlace\(\)/);
  });

  it('缺失与占位空集两态都抛错（任何一种「清单不在位」都不放行）', () => {
    const block = blockOf(web, 'function assertGeneratedExtensionsInPlace');
    expect(block).toMatch(/existsSync\(GENERATED_EXT_PATH\)/);
    expect(block).toMatch(/isPlaceholderGeneratedExtensions\(/);
    expect(block.match(/throw new Error\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('错误文案含双指针修复命令（pnpm gen:sources + gen-sources.mjs --refresh）', () => {
    const block = blockOf(web, 'function assertGeneratedExtensionsInPlace');
    expect(block).toContain('pnpm gen:sources');
    expect(block).toContain('node tools/grammar-builder/gen-sources.mjs --refresh');
  });

  it('失败发生在构建期钩子（buildStart + configureServer），不是运行期兜底', () => {
    const block = blockOf(web, 'function assertGeneratedExtensionsInPlace');
    expect(block).toContain('buildStart()');
    expect(block).toContain('configureServer()');
  });

  it('占位判定锚在生成物数组字面量上（抽得出数组体 → 空即占位）', () => {
    const literal = /const GENERATED_EXT_PLACEHOLDER_RE\s*=\s*(\/.*\/);/.exec(web)?.[1];
    expect(literal, 'vite.config.ts 须声明占位判定正则').toBeTruthy();
    const re = new RegExp(literal!.slice(1, -1));
    const body = (src: string): string => (re.exec(src)?.[1] ?? '').trim();
    // 占位形态（postinstall 写的空集）→ 数组体为空
    expect(body('export const GENERATED_EXTENSIONS: readonly string[] = [];')).toBe('');
    // pnpm gen:sources 产出形态（内联 JSON 数组）→ 数组体非空
    expect(body('export const GENERATED_EXTENSIONS: readonly string[] = ["ipynb","md"];')).not.toBe(
      ''
    );
  });

  it('占位判定对「空数组」与「解析不出」两态都按不在位处理', () => {
    const block = blockOf(web, 'function isPlaceholderGeneratedExtensions');
    expect(block).toMatch(/m === null/);
    expect(block).toMatch(/trim\(\) === ''/);
  });
});

describe('vscode 构建期同一口径（spec M16：两侧都升为 fail，空集不再只 warn）', () => {
  it('占位空集分支是 throw 而非 console.warn（构建不再静默通过）', () => {
    const block = blockOf(vscodeBuild, 'function assertGeneratedExtensionsInPlace');
    expect(block).toContain('throw new Error');
    expect(block).not.toContain('console.warn');
  });

  it('错误文案含双指针修复命令（与 web 侧同文案口径）', () => {
    const block = blockOf(vscodeBuild, 'function assertGeneratedExtensionsInPlace');
    expect(block).toContain('pnpm gen:sources');
    expect(block).toContain('node tools/grammar-builder/gen-sources.mjs --refresh');
  });

  it('构建编排真的调用了该检查（不被旁路）', () => {
    expect(vscodeBuild).toMatch(/assertGeneratedExtensionsInPlace\(REPO_ROOT\)/);
  });

  it('占位判定与 web 侧同形（抽得出数组体 → 空即占位）', () => {
    const literal = /const GENERATED_EXT_PLACEHOLDER_RE\s*=\s*(\/.*\/);/.exec(vscodeBuild)?.[1];
    expect(literal, 'build.mjs 须声明占位判定正则').toBeTruthy();
    const re = new RegExp(literal!.slice(1, -1));
    const body = (src: string): string => (re.exec(src)?.[1] ?? '').trim();
    expect(body('export const GENERATED_EXTENSIONS: readonly string[] = [];')).toBe('');
    expect(body('export const GENERATED_EXTENSIONS: readonly string[] = ["ipynb","md"];')).not.toBe(
      ''
    );
  });
});
