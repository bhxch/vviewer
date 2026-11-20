import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';

const samples = fileURLToPath(new URL('../../../samples/m1', import.meta.url));

const PAYLOADS = [
  { name: 'hello.js', type: 'text/javascript' },
  { name: 'notes.md', type: 'text/markdown' },
  { name: 'pixel.png', type: 'image/png' }
].map((f) => ({ ...f, b64: readFileSync(`${samples}/${f.name}`).toString('base64') }));

/**
 * M1 E2E 通道：Playwright 的 setInputFiles 构造的 File 无 webkitRelativePath，
 * 无法走 webkitdirectory input。改为在页面内 new File + Object.defineProperty 注入相对路径，
 * 调用应用暴露的调试钩子 __vvOpenDirImpl（与真实 input change 同走 openDirectoryViaInput）。
 */
async function openSampleDir(page: Page): Promise<void> {
  // 钩子在 openFlow.svelte.ts 模块求值时挂载，SvelteKit 动态 import 路由组件，
  // 可能晚于 goto 的 load 事件，故先等钩子就绪
  await page.waitForFunction(() => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function');
  await page.evaluate((payloads) => {
    const files = payloads.map(({ name, type, b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const f = new File([bytes], name, { type });
      // webkitRelativePath 是原型上仅 getter 的访问器，Object.assign 会报错；
      // 用 defineProperty 写入同名自有属性遮蔽原型 getter（与真实 input 行为一致）
      Object.defineProperty(f, 'webkitRelativePath', { value: `m1/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
  }, PAYLOADS);
}

test('open folder, render code with hljs and image, restore session after reload', async ({ page }) => {
  await page.goto('/');

  // 打开目录 → 文件树渲染
  await openSampleDir(page);
  await expect(page.locator('.vv-tree')).toBeVisible();
  await expect(page.locator('.vv-tree-row', { hasText: 'hello.js' })).toBeVisible();
  await expect(page.locator('.vv-tree-row', { hasText: 'notes.md' })).toBeVisible();

  // 代码 tab：高亮 span 可见，tab 处于激活态。
  // M2 后 hello.js 走 tree-sitter 主路径产出 ts-* 类 span（解析失败才降级 hljs 整文件
  // 产出 hljs-* 类），两种类名都是高亮管线生效的证据（异步加载 → 按行切分 → 虚拟滚动渲染）
  // 移动视口：树行在抽屉内，开抽屉点击后关闭（drawer.ts）
  // 等待预算 20s（同 b-code-highlight-degrade.spec.ts 的着色锚口径）：着色由
  // tree-sitter worker 异步产出（未落定前状态栏显示「高亮: 解析中…」），Playwright
  // 默认 5s 期望超时在并发负载下偶发打红（实测本用例单次耗时可达 5.1s）——判别力
  // 不变（着色 span 仍必须在场），只放宽等待窗口。
  const drawer1 = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: 'hello.js' }).click();
  await closeDrawerIfOpened(page, drawer1);
  await expect(page.locator('.vv-code-pre [class^="ts-"], .vv-code-pre [class^="hljs-"]').first()).toBeVisible({
    timeout: 20_000
  });
  await expect(page.locator('.vv-tab.active', { hasText: 'hello.js' })).toBeVisible();

  // 防回归：.vv-code-pre 必须有确定高度——宿主高度链断裂时它会解析为 0 高，
  // 内容被 overflow 裁剪成“视觉空白”（虚拟滚动仍渲染但不可见）
  const preBox = await page.locator('.vv-code-pre').boundingBox();
  expect(preBox).not.toBeNull();
  expect(preBox!.height).toBeGreaterThan(0);

  // 图片 tab
  const drawer2 = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: 'pixel.png' }).click();
  await closeDrawerIfOpened(page, drawer2);
  await expect(page.locator('.vv-image img')).toBeVisible();
  await expect(page.locator('.vv-tab.active', { hasText: 'pixel.png' })).toBeVisible();

  // TabBar 关闭：点击 × 后 tab 消失
  await page.locator('.vv-tab', { hasText: 'hello.js' }).locator('.vv-tab-close').click();
  await expect(page.locator('.vv-tab', { hasText: 'hello.js' })).toHaveCount(0);

  // 确定性等待 IndexedDB 会话落盘：close 触发的持久化是异步写，轮询 'vviewer' 库
  // kv store 的快照记录不含 hello.js 后再刷新（固定 sleep 是 flake 向量）。
  // 旧语义→新语义（workspace T3）：快照键 'tabs'（扁平数组）→ 'workspaces'
  // （WorkspacesSnapshot {activeId, workspaces:[{tabs:[…]}]}，按组分桶；旧键
  // 双写已移除、仅存迁移副本不再更新），DB 版本随主题库升 2（v1 open 会
  // VersionError）。断言语义等价：跨全部组的 tab 均不含 hello.js。
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const open = indexedDB.open('vviewer');
        open.onsuccess = () => {
          const db = open.result;
          try {
            const get = db.transaction('kv', 'readonly').objectStore('kv').get('workspaces');
            get.onsuccess = () => {
              const snap = get.result as { workspaces?: { tabs?: { name: string }[] }[] } | undefined;
              const tabs = Array.isArray(snap?.workspaces)
                ? snap.workspaces.flatMap((w) => w.tabs ?? [])
                : undefined;
              resolve(Array.isArray(tabs) && !tabs.some((t) => t.name === 'hello.js'));
              db.close();
            };
            get.onerror = () => {
              resolve(false);
              db.close();
            };
          } catch {
            resolve(false);
            db.close();
          }
        };
        open.onerror = () => resolve(false);
      }),
    undefined,
    { polling: 50 }
  );

  // 会话恢复：webkitdirectory 通道为 rename-only，刷新后恢复为占位 tab → 错误卡/空态
  await page.reload();
  await expect(page.locator('.vv-error-card, .vv-empty').first()).toBeVisible();
  // 未关闭的 tab 以占位形式恢复，hello.js 已关闭不再出现
  await expect(page.locator('.vv-tab', { hasText: 'pixel.png' })).toBeVisible();
  await expect(page.locator('.vv-tab', { hasText: 'hello.js' })).toHaveCount(0);
});
