import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { applySettings, openSettings } from './settings-center';

const samples = fileURLToPath(new URL('../../../samples/m2', import.meta.url));

/** samples/m2 的入库样例（b64 携带）+ E2E 内生成的大文件（content 携带） */
interface FilePayload {
  name: string;
  type: string;
  b64?: string;
  content?: string;
}

const SAMPLES: FilePayload[] = [
  { name: 'sample.ts', type: 'text/plain' },
  { name: 'sample.rs', type: 'text/plain' },
  { name: 'sample.mint', type: 'text/plain' },
  { name: 'sample.md', type: 'text/markdown' }
].map((f) => ({ ...f, b64: readFileSync(`${samples}/${f.name}`).toString('base64') }));

/**
 * M2 E2E 通道：复用 m1.spec.ts 的模式——页面内 new File + Object.defineProperty 写
 * webkitRelativePath 后经调试钩子 __vvOpenDirImpl 注入，走真实 openDirectoryViaInput 通道。
 */
async function openDir(page: Page, payloads: FilePayload[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((payloads) => {
    const files = payloads.map(({ name, type, b64, content }) => {
      const f =
        content !== undefined
          ? new File([content], name, { type })
          : new File([Uint8Array.from(atob(b64!), (c) => c.charCodeAt(0))], name, { type });
      // webkitRelativePath 是原型上仅 getter 的访问器，defineProperty 写自有属性遮蔽（与真实 input 一致）
      Object.defineProperty(f, 'webkitRelativePath', { value: `m2/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
  }, payloads);
}

async function openFile(page: Page, name: string): Promise<void> {
  // 移动视口：树行在抽屉内，开抽屉点击后关闭（drawer.ts）
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: name }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

test('sample.ts 走 tree-sitter 主路径（ts-* span），切换代码主题零重解析', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await openDir(page, SAMPLES);
  await openFile(page, 'sample.ts');

  // tree-sitter 生效：ts-<capture> span（hljs 兜底产物是 hljs-*，两者可分辨引擎来源）。
  // helix 查询无裸 keyword 捕获，关键字走 keyword.storage.type / keyword.function 等子类
  const tsSpans = page.locator('.vv-code-pre span[class^="ts-"]');
  await expect(tsSpans.first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-code-pre span[class^="ts-keyword"]').first()).toBeVisible();
  // 引擎状态条实时反映当前引擎（getEngine 透传）
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 }); // M6 状态栏追加执行位置后缀，改含文本断言

  const before = await page.evaluate(() => ({
    count: document.querySelectorAll('.vv-code-pre span[class^="ts-"]').length,
    firstClass: document.querySelector('.vv-code-pre span[class^="ts-"]')?.className ?? '',
    styleText: document.getElementById('vv-code-theme')?.textContent ?? ''
  }));
  expect(before.count).toBeGreaterThan(0);

  // 持有当前 DOM 节点引用，切主题后应仍是同一节点（未重渲染=零重解析的直接证据）
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__vvProbeEl = document.querySelector(
      '.vv-code-pre span[class^="ts-"]'
    );
  });

  // 代码主题切换（设置中心外观组下拉+应用，自 TopBar 迁入）：只整体替换
  // style#vv-code-theme 的 CSS 变量
  await openSettings(page);
  await page.getByLabel('代码主题').selectOption('github_dark');
  await applySettings(page);
  await page.waitForFunction(
    (prev) => (document.getElementById('vv-code-theme')?.textContent ?? '') !== prev,
    before.styleText
  );

  const after = await page.evaluate(() => ({
    count: document.querySelectorAll('.vv-code-pre span[class^="ts-"]').length,
    firstClass: document.querySelector('.vv-code-pre span[class^="ts-"]')?.className ?? '',
    sameNode:
      (window as unknown as { __vvProbeEl?: Element }).__vvProbeEl ===
      document.querySelector('.vv-code-pre span[class^="ts-"]')
  }));
  expect(after.count).toBe(before.count); // span 数量不变
  expect(after.firstClass).toBe(before.firstClass); // 类名不变
  expect(after.sameNode).toBe(true); // 同一 DOM 节点：零重解析
});

test('sample.mint（自建盘面恒无 grammar）自动降级 hljs 整文件', async ({ page }) => {
  await page.goto('/');
  await openDir(page, SAMPLES);

  // mint 在 languages.json 在册（.mint 扩展名检测 mint），但其 grammar 仓不在
  // build-list——任何自建盘面（CI 最小集 / lite / 全量 296）恒无 mint wasm
  // → 引擎无 grammar 报错 → hljs 兜底（原 sample.pl 载体的 perl 在全量盘面已入清单，
  // 前提失效；内容沿用 perl 脚本，hljs 兜底 auto 采样按内容着色）
  await openFile(page, 'sample.mint');
  const hljsSpans = page.locator('.vv-code-pre span[class^="hljs-"]');
  await expect(hljsSpans.first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-code-pre span[class^="ts-"]')).toHaveCount(0);
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: hljs 兜底', { timeout: 20_000 });
  // M3 起 sample.md 归 markdownRenderer（markdown 渲染断言在 m3.spec.ts），不再是 code 降级链的载体
});

test('6MB 文本按降级链走 lazy chunk 可视区懒高亮（tree-sitter 质量，hljs 不介入）', async ({ page }) => {
  await page.goto('/');
  // 19B × 320000 = 6.08MB ∈ (2MB, 200MB] → resolveStrategy = 'lazy'（阶段 4 接替 hljs-block）
  await openDir(page, [{ name: 'big.js', type: 'text/javascript', content: 'const vv = 1; // c\n'.repeat(320000) }]);
  await openFile(page, 'big.js');

  await expect(page.locator('.vv-code-pre .vv-code-line').first()).toBeVisible();
  await expect(page.locator('.vv-code-pre span[class^="ts-"]').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0); // chunk 主路径不落 hljs 兜底
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 });
  // 可视区 chunk 经本地 worker（__vvLastHighlight* 记录 chunk 调用；旧契约「不发起」已反转）
  const lang = await page.evaluate(() => (window as unknown as { __vvLastHighlightLang?: string }).__vvLastHighlightLang);
  expect(lang).toBe('javascript');
});

test('1.9MB 文本 tree-sitter 高亮性能计时（__vvLastHighlightMs，预算 ≤5s=2MB×2.4s/MB，仅记录）', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  // 19B × 100000 = 1.9MB ≤ TREE_SITTER_MAX_BYTES(2MB) → tree-sitter 主路径
  await openDir(page, [{ name: 'big2m.ts', type: 'text/plain', content: 'const vv = 1; // c\n'.repeat(100000) }]);
  await openFile(page, 'big2m.ts');

  const tsSpans = page.locator('.vv-code-pre span[class^="ts-"]');
  await expect(tsSpans.first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 20_000 }); // M6 状态栏追加执行位置后缀，改含文本断言

  const ms = await page.evaluate(() => ({
    ms: (window as unknown as { __vvLastHighlightMs?: number }).__vvLastHighlightMs,
    lang: (window as unknown as { __vvLastHighlightLang?: string }).__vvLastHighlightLang
  }));
  expect(ms.lang).toBe('typescript');
  expect(ms.ms).toBeGreaterThan(0);
  // 性能数值仅记录不阻塞（验收门槛：超标写入报告）
  console.log(`[perf] 1.9MB tree-sitter 高亮耗时（含 worker 往返）: ${Math.round(ms.ms ?? -1)}ms`);
});
