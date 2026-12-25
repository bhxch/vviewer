import { MENU_POP, openMenu, openSubmenu } from './tabbar-menu';
import { accessSync, constants as fsConstants, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';
import { assertPortFree, stopServer, waitHealthy } from './serverHarness';
import { SERVER_BIN, SERVER_BIN_INFO } from './e2eServerBin';
import { WOFF2_B64 } from './font-fixture';
import {
  applySettings,
  closeSettings,
  gotoGroup,
  openSettings,
  SETTINGS_ROOT
} from './settings-center';
import { readSettingsGroupIds, SETTINGS_GROUP_IDS } from './settings-groups';

/**
 * b-settings-center 统一设置中心冒烟（settings center spec 2026-10-19，plan Task 5）：
 * - SC-01 骨架与双入口：⋯ 菜单「设置」/Ctrl+, 开合、十四组定稿序、切组、Esc 关闭
 *   （组序断言 2026-11-20 P3 Task 19 翻转：由手写中文组名数组改为导航按钮
 *    data-gid 稳定 id 序列——组名随 locale 变、id 不变；翻转面见用例内注释，
 *    域文档 docs/e2e/settings-center.md 待 SC-20/21 任务创建后登记）
 * - SC-02 表单↔JSON 双视图：表单改动即时反映 JSON、非法 JSON 阻断（停留标错+
 *   文本不丢+应用拦截）、合法 JSON 应用落盘
 * - SC-03 应用订阅链三线生效：外观+字体+布局一次提交（订阅链 diff 注入语义）；
 *   chromium 另断布局宽度应用生效（移动视口左栏在抽屉内，宽度断言不适用）
 * - SC-04 导入合并/替换两路径 + 校验失败阻断（不部分应用）
 * - SC-05 脏态关闭确认（继续编辑/放弃并关闭/应用并关闭三选一）
 * - SC-06 存储管理分类清除：字体清除 UI 回退（实时回落+列表空态）；设置清除
 *   重载回落默认；挂载配置禁用态（Spec 5 前向兼容裁决的骨架核验）；I-2 外部
 *   变更显脏 + 应用不复活已删引用（mergeDraftOnto 防护的端到端证明）
 * - SC-07 关于分节：estimate mock 用量+刷新、persist 状态行、health 摘要注入、
 *   构建信息块（commit 短 hash + tag 双链接目标；构建期注入固定值 → tag 行恒在场）
 * - SC-24 关于节构建块三外链 aria-label 逐字等值（含 {hash}/{tag} 插值）：补
 *   SC-07 正则子串判据的洞——丢插值（如 sourceLinkAria 退化为「（源码）」）即红
 * - SC-26 关于节构建块三外链 target="_blank" / rel 含 noreferrer 契约：外链开新标签
 *   且不带 Referer（缺 rel → 来源页 URL 泄漏给 github + opener 可回访本页）
 * - SC-31 关于节余量：版本不一致 warn、持久化申请 deny/grant 两分支、关于↔存储互链、
 *   许可/致谢外链 href/target/rel
 * - SC-08 常驻条精简回归：代码主题/计算策略两下拉迁出、⋯ 菜单「设置」指向设置中心、
 *   亮暗快切保留（双写同字段）
 * - SC-09 恢复出厂（**本文件最后**；且跑在独立 origin——spawn server :4183（二进制经 e2eServerBin），
 *   chromium-only，无二进制跳过）：SW 注销+清缓存会破坏共享源后续用例，独立
 *   origin 是「顺序保证」的强化形态（plan 裁决预留），文件内仍置最后双保险。
 */

/** style#vv-font 注入文本（b-fonts 同手法：style 元素 innerText 恒空串）。 */
function fontCss(page: Page): Promise<string> {
  return page.evaluate(() => document.getElementById('vv-font')?.textContent ?? '');
}

/** 持久化设置（vviewer:settings 单键对象）。 */
function savedSettings(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}'));
}

/** 导入文件构造（spec §4 导出同形：schemaVersion+exportedAt+settings）。 */
function exportFileBuffer(settings: Record<string, unknown>): Buffer {
  return Buffer.from(
    JSON.stringify({ schemaVersion: 1, exportedAt: '2026-10-19T00:00:00.000Z', settings })
  );
}

/**
 * IDB store 键清单直读（SC-09 恢复出厂种子面；b-settings-center-deep 同款内联
 * ——spec 之间不得互相 import；免版本 open + 五 store 幂等补建防早挂载竞态）。
 */
function storeKeys(page: Page, store: string): Promise<string[]> {
  return page.evaluate(async (st) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('vviewer');
      open.onupgradeneeded = () => {
        const d = open.result;
        for (const s of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise<string[]>((resolve, reject) => {
        const rq = db.transaction(st, 'readonly').objectStore(st).getAllKeys();
        rq.onsuccess = () => resolve(rq.result as string[]);
        rq.onerror = () => reject(rq.error);
      });
    } finally {
      db.close();
    }
  }, store);
}

/**
 * 四 store 种子（SC-09 恢复出厂的脏数据面扩容，T-SC12）：themes/iconThemes/fonts/
 * mounts 各一条记录——fonts 记录 enabled:false（启动恢复不建 face，免 FontFace
 * 报错噪声）、mounts 为 proxy 形态占位（连接服务器前 sync 不消费，SC-09 不连服）。
 */
async function seedUserStores(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('vviewer');
      open.onupgradeneeded = () => {
        const d = open.result;
        for (const s of ['kv', 'themes', 'fonts', 'mounts', 'iconThemes']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['themes', 'iconThemes', 'fonts', 'mounts'], 'readwrite');
        tx.objectStore('themes').put(
          {
            id: 'imported:sc09theme',
            name: 'Sc09 Theme',
            kind: 'dark',
            colors: { 'editor.background': '#101010' },
            tokenColors: [],
            source: 'json',
            addedAt: 1
          },
          'imported:sc09theme'
        );
        tx.objectStore('iconThemes').put(
          {
            id: 'imported:sc09icon',
            name: 'Sc09 Icons',
            manifest: { iconDefinitions: {}, fileExtensions: {} },
            fonts: [],
            source: 'json',
            addedAt: 1
          },
          'imported:sc09icon'
        );
        tx.objectStore('fonts').put(
          {
            id: 'f-sc09',
            name: 'Sc09Font',
            family: 'Sc09Font',
            kind: 'file',
            data: new ArrayBuffer(8),
            size: 8,
            enabled: false,
            addedAt: 1
          },
          'f-sc09'
        );
        tx.objectStore('mounts').put(
          {
            id: 'm-sc09',
            kind: 'proxy',
            backend: 'webdav',
            label: 'Sc09Mount',
            endpoint: 'https://dav.example/',
            prefix: '/',
            username: 'u',
            secret: 'p',
            fingerprint: 'seed',
            serverBase: 'https://dav.example',
            createdAt: 1
          },
          'm-sc09'
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
}

test.describe('b-settings-center 统一设置中心', () => {
  test('SC-01 骨架与双入口：融合菜单「设置」/Ctrl+, 开合、十四组定稿序、切组、Esc 关闭', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.vv-tabbar')).toBeVisible();

    // 入口① 融合菜单「设置」条目（标签栏收敛 Task 1 后 ⚙ 宿主为 TabBarMenu）：全屏页 + role=dialog 双通道
    await openMenu(page);
    await page.locator(MENU_POP).getByRole('button', { name: '设置', exact: true }).click();
    const root = page.locator(SETTINGS_ROOT);
    await expect(root).toBeVisible();
    await expect(page.getByRole('dialog', { name: '设置' })).toBeVisible();

    // 定稿序（spec §2）按**稳定标识符**断言：导航按钮挂 data-gid={g.id}（组名随
    // locale 变，id 不变——frontend-conventions §3.3 非显示用途取稳定标识符）。
    // 期望 id 序列落 e2e 侧独立清单（./settings-groups 的 SETTINGS_GROUP_IDS），
    // 与产品组表（SettingsCenter.svelte 内的局部常量）互不引用——新增/换序分组
    // 必须人工同步清单，本断言随即翻红，不会静默漂移。
    //
    // 翻转面（2026-11-20 P3 Task 19，**有意翻转**，D20 口径登记在案的先例）：原断言
    // 是手写中文组名数组 toEqual([…14 项])——组名随 locale 变（重开面板才翻英）、
    // 且与产品组表双写；现改为 data-gid 序列断言（id 数组）。组序依据不变：
    // 「语言与辅助功能」插在外观之后、「代码视图」（自动换行）插在字体之后、
    // 「打开方式」（默认渲染器偏好）插在图表之后、「网络资源」（spec C §3.2，Task 3
    // ——十二→十三组为 D20 明示翻转）插在存储与数据之后、markdown 组插在打开方式
    // 之后（spec D §3.1，十三→十四组为 D20 明示翻转——D20 先例同款） + 默认外观组激活
    const gids = await readSettingsGroupIds(page);
    expect(gids).toEqual([...SETTINGS_GROUP_IDS]);
    await expect(page.locator('.vv-sc-navitem.active')).toHaveText('外观');

    // 切组：字体节表单在位（节组件按注册表激活渲染）
    await gotoGroup(page, '字体');
    await expect(page.locator('input[aria-label="界面字号（px）"]')).toBeVisible();
    await expect(page.locator('.vv-sc-navitem.active')).toHaveText('字体');

    // Esc 关闭（非脏直关）
    await closeSettings(page);

    // 入口② Ctrl+,：开合（新页挂载即聚焦根元素，非输入焦点——inField 守卫不拦）
    await page.keyboard.press('Control+,');
    await expect(root).toBeVisible();
    await page.keyboard.press('Control+,');
    await expect(root).toHaveCount(0);
  });

  test('SC-02 表单↔JSON 双视图：表单反映 JSON、非法阻断不丢文本、合法应用', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);
    const root = page.locator(SETTINGS_ROOT);
    const area = page.locator('textarea[aria-label="设置 JSON"]');
    const viewBtn = (label: string) => page.locator('.vv-sc-viewbtn', { hasText: label });

    // 表单改动（外观组代码主题=默认激活组）→ JSON 视图即时反映（共享同一草稿）
    await page.getByLabel('代码主题').selectOption('gruvbox');
    await viewBtn('JSON').click();
    await expect(area).toHaveValue(/"codeThemeLight": "gruvbox"/);

    // 非法 JSON：切回表单被拦（停留 JSON 标错），文本原样保留；「应用」同样拦截
    await area.fill('{"themeMode": ');
    await viewBtn('表单').click();
    await expect(page.locator('.vv-sc-jsonerrors')).toBeVisible();
    await expect(page.locator('.vv-sc-viewbtn.active')).toHaveText('JSON');
    await expect(area).toHaveValue('{"themeMode": ');
    await page.locator('.vv-sc-apply').click();
    await expect(page.locator('.vv-sc-jsonerrors')).toBeVisible();
    await expect(root).toBeVisible();

    // 修复为合法 JSON：应用成功（白名单规范化整体写回——缺项补默认），落盘生效
    await area.fill('{"themeMode": "dark"}');
    await page.locator('.vv-sc-apply').click();
    expect((await savedSettings(page)).themeMode).toBe('dark');
    await closeSettings(page); // 应用后非脏 → Esc 直关
  });

  test('SC-03 应用订阅链三线生效：外观+字体+布局一次提交', async ({ page }, testInfo) => {
    await page.goto('/');
    await openSettings(page);

    // 三组各改一笔（草稿不落盘）：外观暗色 / 字体代码字号 16 / 布局隐藏标签栏
    await page.getByLabel('亮暗模式').selectOption('dark');
    await gotoGroup(page, '字体');
    await page.locator('input[aria-label="代码字号（px）"]').fill('16');
    await page.locator('input[aria-label="代码字号（px）"]').press('Enter');
    await gotoGroup(page, '布局');
    await page.locator('input[aria-label="显示标签栏"]').uncheck();
    await expect(page.locator('.vv-sc-dirty')).toHaveText('未应用'); // 切组不丢草稿

    // 一次提交三线生效（统一 saveSettings 订阅链，diff 分发各注入器）
    await applySettings(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'dark');
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font-size: 16px');
    await expect(page.locator('.vv-tabbar')).toBeHidden(); // chrome-off = visibility:hidden
    const saved = (await savedSettings(page)) as {
      themeMode?: string;
      fonts?: { codeSize?: number };
      layout?: { tabBarVisible?: boolean };
    };
    expect(saved.themeMode).toBe('dark');
    expect(saved.fonts?.codeSize).toBe(16);
    expect(saved.layout?.tabBarVisible).toBe(false);

    // chromium 另断：宽度 number input 应用后生效（LZ-02 拖拽通道互补的表单半；
    // bbox 含 1px 边框故 400→401，精确值以持久化字段断言）
    if (testInfo.project.name === 'chromium') {
      await page.locator('input[aria-label="左栏宽度（px）"]').fill('400');
      await page.locator('input[aria-label="左栏宽度（px）"]').press('Enter');
      await applySettings(page);
      expect(
        ((await savedSettings(page)) as { layout?: { leftWidth?: number } }).layout?.leftWidth
      ).toBe(400);
      await expect
        .poll(async () => (await page.locator('.vv-side').boundingBox())?.width ?? -1)
        .toBeGreaterThan(399);
    }
  });

  test('SC-04 导入合并/替换两路径 + 校验失败阻断', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);
    const importInput = page.locator('.vv-sc-navactions input[type="file"]');

    // 合并路径：仅携带两键（缺项保留现状）
    await importInput.setInputFiles({
      name: 'merge.json',
      mimeType: 'application/json',
      buffer: exportFileBuffer({ autoRefresh: false, fonts: { codeSize: 16 } })
    });
    await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
    await expect(page.locator('.vv-sc-importkey', { hasText: 'autoRefresh' })).toBeVisible();
    await expect(page.locator('.vv-sc-importkey', { hasText: /^fonts$/ })).toBeVisible();
    await expect(page.locator('input[name="vv-import-mode"][value="merge"]')).toBeChecked();
    await page.getByRole('button', { name: '导入并应用' }).click();
    let saved = (await savedSettings(page)) as {
      autoRefresh?: boolean;
      themeMode?: string;
      fonts?: { codeSize?: number };
    };
    expect(saved.autoRefresh).toBe(false);
    expect(saved.fonts?.codeSize).toBe(16);
    expect(saved.themeMode).toBe('system'); // 缺项保留现状（默认值未被导入文件整体覆盖）

    // 替换路径：整体覆盖为导入值（现状不保留）
    await importInput.setInputFiles({
      name: 'replace.json',
      mimeType: 'application/json',
      buffer: exportFileBuffer({ themeMode: 'light' })
    });
    await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
    await page.locator('input[name="vv-import-mode"][value="replace"]').check();
    await page.getByRole('button', { name: '导入并应用' }).click();
    saved = await savedSettings(page);
    expect(saved.themeMode).toBe('light');
    expect(saved.autoRefresh).toBe(true); // 替换后回落默认（合并写入的 false 不保留）
    expect((saved.fonts as { codeSize?: number })?.codeSize).toBe(13);

    // 校验失败阻断：类型违规报错弹层，不部分应用
    await importInput.setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: exportFileBuffer({ computePolicy: 'nope' })
    });
    const errDialog = page.getByRole('alertdialog', { name: '导入设置错误' });
    await expect(errDialog).toBeVisible();
    await expect(errDialog).toContainText('computePolicy');
    await errDialog.getByRole('button', { name: '关闭' }).click();
    expect((await savedSettings(page)).themeMode).toBe('light'); // 原值未动
    await closeSettings(page);
  });

  test('SC-05 脏态关闭确认：继续编辑/放弃并关闭/应用并关闭', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    const uiSize = page.locator('input[aria-label="界面字号（px）"]');
    const fillDirty = async (): Promise<void> => {
      await uiSize.fill('20');
      await uiSize.press('Enter');
      await expect(page.locator('.vv-sc-dirty')).toHaveText('未应用');
    };

    // Esc → 确认条（内联 alertdialog，选择语义）；继续编辑留页
    await fillDirty();
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('alertdialog', { name: '未应用的修改' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '继续编辑' }).click();
    await expect(page.locator(SETTINGS_ROOT)).toBeVisible();

    // 放弃并关闭：草稿丢弃、落盘值不动（未应用过则键缺省——loadSettings 回落默认 16）
    await page.keyboard.press('Escape');
    await confirm.getByRole('button', { name: '放弃并关闭' }).click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    const discarded = (await savedSettings(page)) as { fonts?: { uiSize?: number } };
    expect(discarded.fonts?.uiSize ?? 16).toBe(16);

    // 应用并关闭：草稿落盘后关页
    await openSettings(page);
    await gotoGroup(page, '字体');
    await fillDirty();
    await page.keyboard.press('Escape');
    await confirm.getByRole('button', { name: '应用并关闭' }).click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    expect(((await savedSettings(page)) as { fonts?: { uiSize?: number } }).fonts?.uiSize).toBe(20);
    await expect.poll(() => fontCss(page)).toContain('--vv-ui-font-size: 20px');
  });

  test('SC-06 存储管理：字体分类清除 UI 回退 + 挂载配置禁用态', async ({ page }) => {
    await page.route('https://fonts.mock/x.woff2', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'content-type': 'font/woff2', 'access-control-allow-origin': '*' },
        body: Buffer.from(WOFF2_B64, 'base64')
      })
    );
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    await page.locator('input[aria-label="网络字体地址"]').fill('https://fonts.mock/x.woff2');
    await page.locator('form.vv-settings-add').locator('button[type="submit"]').click();
    await expect(page.locator('.vv-settings-note', { hasText: '已添加字体「x」' })).toBeVisible();
    await page.locator('select[aria-label="代码字体族"]').selectOption('x');
    await applySettings(page);
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font: "x",');

    // 存储与数据：挂载配置行禁用态（Spec 5 前向兼容裁决的骨架核验）
    await gotoGroup(page, '存储与数据');
    const mounts = page.locator('.vv-storage-cat', { hasText: '挂载配置' });
    await expect(mounts).toHaveClass(/vv-storage-cat-disabled/);
    await expect(mounts.getByRole('button', { name: '清除' })).toBeDisabled();

    // 网络字体分类清除：确认面板（列明后果）→ 即时生效（订阅链回退，无需再应用）
    const fontsCat = page.locator('.vv-storage-cat', { hasText: '网络字体' });
    await expect(fontsCat).toContainText('1 条');
    await fontsCat.getByRole('button', { name: '清除' }).click();
    const confirm = page.getByRole('alertdialog', { name: '删除网络字体确认' });
    await expect(confirm).toContainText('槽位回落默认字体栈');
    await confirm.getByRole('button', { name: '确认清除' }).click();
    await expect(page.locator('.vv-settings-note', { hasText: '已清除 1 项' })).toBeVisible();
    await expect.poll(() => fontCss(page)).not.toContain('"x"');

    // 字体组 UI 回退：管理列表回落空态（字体节重挂载重读 IndexedDB）
    await gotoGroup(page, '字体');
    await expect(page.locator('.vv-settings-empty', { hasText: '暂无网络字体' })).toBeVisible();

    // I-2 终审修复后语义（更正此前「不点应用即无复活路径」披露——打开期间应用
    // 整体写回旧 draft 正是复活路径）：外部 purge 经 onSettingsChanged 重置脏态
    // 基准，draft 中已清除的 codeFamily='x' 相对新生效值显脏（如实显形）→ Esc 弹
    // 确认条；「应用并关闭」走 mergeDraftOnto（draft 相对出发快照无字体引用改动
    // → 不覆盖 purge 回落值），已删引用不复活，落盘槽位保持回落（''）
    await page.keyboard.press('Escape');
    const staleConfirm = page.getByRole('alertdialog', { name: '未应用的修改' });
    await expect(staleConfirm).toBeVisible();
    await staleConfirm.getByRole('button', { name: '应用并关闭' }).click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    expect(
      ((await savedSettings(page)) as { fonts?: { codeFamily?: string } }).fonts?.codeFamily
    ).toBe('');
  });

  test('SC-06/2 存储管理：设置分类清除重载回落默认', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    await page.locator('input[aria-label="代码字号（px）"]').fill('16');
    await page.locator('input[aria-label="代码字号（px）"]').press('Enter');
    await applySettings(page);
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font-size: 16px');

    await gotoGroup(page, '存储与数据');
    await page
      .locator('.vv-storage-cat', { hasText: /^设置/ })
      .getByRole('button', { name: '清除' })
      .click();
    const confirm = page.getByRole('alertdialog', { name: '清除设置确认' });
    await expect(confirm).toContainText('全部回落默认值');
    await confirm.getByRole('button', { name: '确认清除' }).click();

    // 重载回落 DEFAULTS：键被删、注入回默认字号（13px）
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('vviewer:settings'))).toBeNull();
    await expect.poll(() => fontCss(page)).toContain('--vv-code-font-size: 13px');
  });

  test('SC-07 关于分节：estimate mock 用量+刷新、persist 状态行、health 摘要', async ({ page }) => {
    // estimate/persist mock（Task 3+4 报告移交形态）：usage 随调用次数递增供「刷新」可判定；
    // health 摘要经 sessionStorage 会话缓存注入（connectServer 写入侧由服务端套件覆盖）
    await page.addInitScript(() => {
      let calls = 0;
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: {
          estimate: async () => {
            calls += 1;
            return {
              usage: 1_234_567 + calls * 100_000,
              quota: 67_890_123,
              usageDetails: { indexedDB: 1000, caches: 2000 }
            };
          },
          persisted: async () => true,
          persist: async () => true
        }
      });
      sessionStorage.setItem(
        'vv:server-health',
        JSON.stringify({
          version: '0.9.9-e2e',
          capabilities: ['file-server', 'compute'],
          searchEngine: 'rg',
          roots: 2
        })
      );
    });
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '关于');

    // health 摘要（会话缓存读取）：版本/能力/搜索引擎/数据根并列
    await expect(page.locator('.vv-about-row', { hasText: '服务端版本' })).toContainText('0.9.9-e2e');
    await expect(page.locator('.vv-about-row', { hasText: '能力' })).toContainText('file-server');
    await expect(page.locator('.vv-about-row', { hasText: '搜索引擎' })).toContainText('rg');
    await expect(page.locator('.vv-about-row', { hasText: '数据根' })).toContainText('2 个');

    // 构建信息块（构建期注入的 git 身份；e2e 构建注入固定值 → tag 行恒在场）
    await expect(page.locator('.vv-settings-label', { hasText: '构建信息' })).toBeVisible();
    // 两行按行内键 span 精确定位（键名「提交」「标签」+ 锚定正则）：行级 hasText 是
    // 子串语义，将来任一行取值含「提交」/「标签」即多命中 → strict-mode 断言红
    const commitRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^提交$/ })
    });
    await expect(commitRow.locator('a')).toHaveAttribute(
      'href',
      'https://github.com/bhxch/vviewer/commit/abc1234'
    );
    await expect(commitRow.locator('a')).toHaveText('abc1234');
    // aria-label 须含可见文本（axe label-content-name-mismatch 口径）
    await expect(commitRow.locator('a')).toHaveAttribute('aria-label', /abc1234/);
    const tagRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^标签$/ })
    });
    await expect(tagRow.locator('a').first()).toHaveAttribute(
      'href',
      'https://github.com/bhxch/vviewer/releases/tag/v9.9.9-e2e'
    );
    await expect(tagRow.locator('a').first()).toHaveAttribute('aria-label', /v9\.9\.9-e2e/);
    await expect(tagRow.locator('a').nth(1)).toHaveAttribute(
      'href',
      'https://github.com/bhxch/vviewer/tree/v9.9.9-e2e'
    );
    await expect(tagRow.locator('a').nth(1)).toHaveText('（源码）');
    await expect(tagRow.locator('a').nth(1)).toHaveAttribute('aria-label', /（源码）/);

    // estimate 聚合 + usageDetails 细分（formatBytes：1_334_567→1.3 MB / 67_890_123→64.7 MB）
    const usageRow = page.locator('.vv-about-row', { hasText: '已用 / 配额' });
    await expect(usageRow).toContainText('1.3 MB / 64.7 MB');
    // usageDetails 细分行（.vv-about-detail 限定——'IndexedDB · kv' 等汇总行同屏）
    await expect(
      page.locator('.vv-about-row.vv-about-detail', { hasText: /^indexedDB/ })
    ).toContainText('1000 B');
    await expect(
      page.locator('.vv-about-row.vv-about-detail', { hasText: /^caches/ })
    ).toContainText('2.0 KB');

    // 持久化状态行（mock persisted=true）+ 刷新钮重算（usage 递增 → 数值变化）
    await expect(page.locator('.vv-about-row', { hasText: '状态' })).toContainText('已持久化');
    const before = await usageRow.textContent();
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    await expect(usageRow).not.toHaveText(before ?? '');
    await expect(usageRow).toContainText('1.4 MB');
  });

  test('SC-31 关于节余量：版本不一致警示、持久化申请 deny/grant、关于↔存储互链、许可/致谢外链', async ({
    page
  }) => {
    // 前端版本来自构建期注入的 apps/web/package.json version（vite define __APP_VERSION__），
    // 测试直读同文件作期望（不硬编码版本号）；服务端版本经会话缓存注入为不相等值触发 warn。
    const webVersion = (
      JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
        version: string;
      }
    ).version;
    const serverVersion = '9.9.9-mismatch';
    await page.addInitScript((sv) => {
      const w = window as unknown as { __vvPersistOk?: boolean };
      w.__vvPersistOk = false; // 初始：未持久化 + persist 申请被拒
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: {
          estimate: async () => ({
            usage: 2_048,
            quota: 1_048_576,
            usageDetails: { indexedDB: 1024 }
          }),
          persisted: async () => w.__vvPersistOk === true,
          persist: async () => w.__vvPersistOk === true
        }
      });
      sessionStorage.setItem(
        'vv:server-health',
        JSON.stringify({
          version: sv,
          capabilities: ['file-server', 'compute'],
          searchEngine: 'rg',
          roots: 1
        })
      );
    }, serverVersion);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '关于');

    // ① 前后端版本不一致警示（settings.about.mismatch 插值句式逐字：前端 package version + 服务端注入值）
    const frontRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^前端版本$/ })
    });
    const serverRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^服务端版本$/ })
    });
    await expect(frontRow).toContainText(webVersion);
    await expect(serverRow).toContainText(serverVersion);
    const warn = page.locator('.vv-settings-warn');
    await expect(warn).toBeVisible();
    await expect(warn).toHaveAttribute('role', 'status');
    await expect(warn).toHaveText(`前端（${webVersion}）与服务端（${serverVersion}）版本不一致`);

    // ② 持久化状态行「未持久化」→ 点击申请（persist=false）→ persistDenied note
    const statusRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^状态$/ })
    });
    await expect(statusRow).toContainText('未持久化');
    await page.getByRole('button', { name: '申请持久化存储', exact: true }).click();
    const note = page.locator('.vv-settings-note');
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute('role', 'status');
    await expect(note).toHaveText(
      '未获授予：浏览器按启发式判定（站点互动/通知/装为 PWA 可提高授予率）——安装为 PWA 通常自动持久化'
    );
    await expect(statusRow).toContainText('未持久化');

    // 对照 grant 分支：mock 翻为已授予 → 刷新读回「已持久化」→ 再申请出 persistGranted
    await page.evaluate(() => {
      (window as unknown as { __vvPersistOk?: boolean }).__vvPersistOk = true;
    });
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    await expect(statusRow).toContainText('已持久化');
    await page.getByRole('button', { name: '申请持久化存储', exact: true }).click();
    await expect(note).toHaveText(
      '已授予持久化存储：字体/主题/会话快照/离线缓存不再被磁盘压力驱逐'
    );

    // ③ 许可 / 第三方致谢：指向站点本地 /licenses/（base 感知；Task 15），新标签 + rel 含 noreferrer
    const licenseRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^许可$/ })
    });
    const noticesRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^第三方致谢$/ })
    });
    const licenseLink = licenseRow.locator('a');
    await expect(licenseLink).toHaveAttribute('href', '/licenses/LICENSE');
    await expect(licenseLink).toHaveAttribute('target', '_blank');
    await expect(licenseLink).toHaveAttribute('rel', /noreferrer/);
    const noticesLink = noticesRow.locator('a');
    await expect(noticesLink).toHaveAttribute('href', '/licenses/THIRD_PARTY_NOTICES.md');
    await expect(noticesLink).toHaveAttribute('target', '_blank');
    await expect(noticesLink).toHaveAttribute('rel', /noreferrer/);
    // 本地许可可访问且内容非空（构建产物 licenses/ 静态可读）
    const licenseRes = await page.request.get('/licenses/LICENSE');
    expect(licenseRes.status()).toBe(200);
    expect(await licenseRes.text()).toContain('Apache License');
    const noticesRes = await page.request.get('/licenses/THIRD_PARTY_NOTICES.md');
    expect(noticesRes.status()).toBe(200);
    expect((await noticesRes.text()).trim().length).toBeGreaterThan(0);

    // ④ 关于 ↔ 存储互链：linklike 按钮跳 storage 组（左导航 active data-gid + 存储节内容可见）
    await page.getByRole('button', { name: '存储与数据 →', exact: true }).click();
    const active = page.locator('.vv-sc-navitem.active');
    await expect(active).toHaveAttribute('data-gid', 'storage');
    await expect(active).toHaveText('存储与数据');
    await expect(page.locator('.vv-storage-cats')).toBeVisible();
    await expect(page.locator('.vv-storage-cat').first()).toBeVisible();
  });

  test('SC-24 关于节构建块三外链 aria-label 逐字等值（含 {hash}/{tag} 插值，防插值丢失退化）', async ({
    page
  }) => {
    // 观测面：关于节「构建信息」块的三条外链，其 aria-label 是**逐字等值**于
    // zh 目录文案（各含 commit 短 hash / tag 值的插值），而非仅「包含」该值。
    //
    // 补的洞：SC-07 只用**正则子串**断 aria-label（/abc1234/、/v9\.9\.9-e2e/、
    // /（源码）/）→ 把 sourceLinkAria 的目录值改成「（源码）」（丢掉 {tag} 插值），
    // SC-07 仍绿、axe label-content-name-mismatch 也仍绿（可见文本未变）。
    // 本用例把判据升到逐字等值 → 丢插值即红。
    //
    // 前置：构建期注入的 git 身份（e2e 构建注入 VV_BUILD_COMMIT=abc1234 /
    // VV_BUILD_TAG=v9.9.9-e2e → 构建块恒在场；无注入构建下整块不渲染，本用例
    // 首条正向断言即红——不静默跳过）
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '关于');

    // 两行按行内键 span 精确定位（键名「提交」「标签」+ 锚定正则）：行级 hasText 是
    // 子串语义，将来任一行取值含「提交」/「标签」即多命中 → strict-mode 断言红
    const commitRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^提交$/ })
    });
    const tagRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^标签$/ })
    });

    // ① 正向（防空断言）：构建块三链接均在场
    await expect(page.locator('.vv-settings-label', { hasText: '构建信息' })).toBeVisible();
    await expect(commitRow.locator('a')).toHaveCount(1);
    await expect(tagRow.locator('a')).toHaveCount(2); // release 页链 + 「（源码）」链
    const commitLink = commitRow.locator('a');
    const releaseLink = tagRow.locator('a').first();
    const sourceLink = tagRow.locator('a').nth(1);

    // ②③④ 逐字等值（zh 目录值 + 插值后的完整串；目录值见
    // apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts：
    // settings.about.commitLinkAria='提交 {hash}' / tagLinkAria='发布 {tag}' /
    // sourceLinkAria='（源码）{tag}'——全角括号，sourceSuffix='（源码）' 只是可见文本）
    await expect(commitLink).toHaveAttribute('aria-label', '提交 abc1234');
    await expect(releaseLink).toHaveAttribute('aria-label', '发布 v9.9.9-e2e');
    await expect(sourceLink).toHaveAttribute('aria-label', '（源码）v9.9.9-e2e');

    // ⑤ 负断言：三条 aria-label 均不含裸码形态——既不含未求值的目录键字面
    // （settings.about.*LinkAria 上屏 = 有码缝失守），也不含未插值的占位符残留
    // （{hash}/{tag} 未替换 = 插值参数漏传 / 键名写错的退化形态）
    const labels = await Promise.all(
      [commitLink, releaseLink, sourceLink].map(
        async (link) => (await link.getAttribute('aria-label')) ?? ''
      )
    );
    for (const label of labels) {
      expect(label).not.toBe(''); // 防空：属性在且非空
      expect(label).not.toMatch(/settings\.about\.(?:commitLinkAria|tagLinkAria|sourceLinkAria)/);
      expect(label).not.toMatch(/\{(?:hash|tag)\}/);
    }
  });

  test('SC-08 常驻条精简回归：两下拉迁出、⋯ 菜单「设置」指向设置中心、亮暗快切保留', async ({
    page
  }) => {
    await page.goto('/');
    await expect(page.locator('.vv-tabbar')).toBeVisible();

    // 代码主题/计算策略下拉迁出设置中心（设置中心 Task 1；常驻条无表单控件，
    // 未开设置中心时全局无这两个 select）
    await expect(page.locator('select[aria-label="代码主题"]')).toHaveCount(0);
    await expect(page.locator('select[aria-label="计算策略"]')).toHaveCount(0);

    // 融合菜单「设置」条目指向设置中心
    await openMenu(page);
    await page.locator(MENU_POP).getByRole('button', { name: '设置', exact: true }).click();
    await expect(page.locator(SETTINGS_ROOT)).toBeVisible();
    await closeSettings(page);

    // 亮暗快切保留（融合菜单主题子菜单与设置中心亮暗模式控件双写同字段；三显项
    // 直选即收菜单，再切需重开子菜单）
    await openSubmenu(page, '主题');
    await expect(page.locator(MENU_POP).getByRole('button', { name: '跟随系统' })).toHaveText(
      '✓ 跟随系统'
    );
    await page.locator(MENU_POP).getByRole('button', { name: '亮' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'light');
    await expect.poll(() => savedSettings(page)).toEqual(expect.objectContaining({ themeMode: 'light' }));
  });

  test('SC-26：关于节构建块三外链的 target="_blank" / rel 含 noreferrer 契约', async ({ page }) => {
    // 观测面：关于节「构建信息」块的三条外链（commit 页 / release 页 / tree 源码页）
    // 全部以 target="_blank" 开新标签，且 rel 含 noreferrer。
    //
    // 契约含义（读 apps/web/src/lib/settings/AboutSection.svelte 确认现状：构建块
    // :197-229，三链接的 target/rel 落在 :204-205 / :216-217 / :222-223）：
    //  - rel 缺 noreferrer → 跨站导航把本页 URL 作为 Referer 交给 github（来源页泄漏面）；
    //  - target="_blank" 下新页默认可经 window.opener 回访本页（现代浏览器里
    //    rel="noreferrer" 同时隐含 noopener，两条一并覆盖）。
    // 现状：三条链的 rel 均写作 rel="noreferrer"（**单 token**，非
    // 'noreferrer noopener'）——故本用例对 rel 用**正则**而非等值：rel 是无序
    // token 列表，追加 noopener 或调换顺序与 'noreferrer' 语义等价，不该假红；
    // 而缺 noreferrer（含 rel=""）必须红。target 则**逐字等值** '_blank'
    // （'_self' / '_blank ' / 大小写变体都要被区分）。
    //
    // 前置：构建期注入的 git 身份（e2e 构建注入 VV_BUILD_COMMIT=abc1234 /
    // VV_BUILD_TAG=v9.9.9-e2e → 构建块恒在场；无注入构建下整块不渲染，本用例
    // 首条正向断言即红——不静默跳过）
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '关于');

    // 两行按行内键 span 精确定位（键名「提交」「标签」+ 锚定正则）：行级 hasText 是
    // 子串语义，将来任一行取值含「提交」/「标签」即多命中 → strict-mode 断言红
    const commitRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^提交$/ })
    });
    const tagRow = page.locator('.vv-about-row', {
      has: page.locator('.vv-about-key', { hasText: /^标签$/ })
    });

    // ① 正向（防空断言）：构建块恒在场 + 三条外链在场
    await expect(page.locator('.vv-settings-label', { hasText: '构建信息' })).toBeVisible();
    await expect(commitRow.locator('a')).toHaveCount(1);
    await expect(tagRow.locator('a')).toHaveCount(2); // release 页链 + 「（源码）」tree 页链
    const links = [commitRow.locator('a'), tagRow.locator('a').first(), tagRow.locator('a').nth(1)];

    for (const link of links) {
      // ② target 逐字等值 '_blank'（等值而非包含：'_self'、'_blank '（带尾空格）、
      //    '_BLANK' 都必须红）
      await expect(link).toHaveAttribute('target', '_blank');
      // ③ rel 含 noreferrer（**正则**而非等值——理由见上：rel 是无序 token 列表，
      //    'noreferrer noopener' / 'noopener noreferrer' 与 'noreferrer' 语义等价；
      //    属性缺失时 Playwright 的 toHaveAttribute 直接判不匹配 → 红）
      await expect(link).toHaveAttribute('rel', /noreferrer/);
    }

    // ④ 负断言：rel 非空（属性缺失取 null、空串同样算「无 rel」→ 契约退化为
    //    「不带 rel 跳转」）。与 ③ 分工：③ 判「值含 noreferrer」，④ 单独把
    //    「属性在 / 属性非空」拎出来（失败信息更直白，且防空断言已证链接在场）
    for (const link of links) {
      const rel = await link.getAttribute('rel');
      expect(rel).not.toBeNull(); // 属性在
      expect((rel ?? '').trim()).not.toBe(''); // 属性非空
    }
  });

  // 恢复出厂（spec §2.2 最高危动作）：**本文件最后** + 独立 origin（spawn server
  // :4183，二进制经 e2eServerBin 解析）——SW 注销与清缓存只作用于该源，不波及
  // 4173 共享源的并行用例（计划裁决预留「放最后或独立 project 顺序保证」的强化
  // 形态：origin 隔离彻底，文件内置底仍保留）。CI 缺件硬失败、本地缺件跳过。
  test('SC-09 恢复出厂：全分类+缓存清空+SW 注销+重载回落全新会话', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', '自起独立 origin 实例仅桌面基准（HL-04/2 前例）');
    const specDir = dirname(fileURLToPath(import.meta.url));
    // 二进制解析统一走 ./e2eServerBin（2026-12-20 修 CI 盲区，同 BUG-39 模板）：
    // CI 由 job env VV_E2E_SERVER_BIN 指向 e2e-prep 下发的 debug 产物，本地回落
    // debug/release 按 mtime 取较新者——不再硬编码 release（CI 只产 debug → 此前
    // 该用例在 CI 恒 skip）。CI 下缺件直接抛错红，不许 skip；mobile project 的
    // skip 保持在二进制守卫之前（CI 下 mobile 维持 skipped 而非 failed）。
    const BIN = SERVER_BIN;
    const binHint = `server 二进制 ${BIN}（来源：${SERVER_BIN_INFO.source}；${SERVER_BIN_INFO.reason}）`;
    if (!existsSync(BIN)) {
      if (process.env.CI) {
        throw new Error(
          `SC-09 缺 server 二进制：${binHint}。CI 侧应由 e2e-prep 的 ` +
            'cargo build --manifest-path server/Cargo.toml 产出 debug 产物，经 artifact ' +
            'e2e-server-bin 下发到 server/target/debug/vviewer，并由 e2e job 的 ' +
            'VV_E2E_SERVER_BIN 指向它——缺件即断言面破损，不许 skip。'
        );
      }
      test.skip(
        true,
        `server 二进制未构建：${binHint}；cargo build --manifest-path server/Cargo.toml（或 cargo build --release --manifest-path server/Cargo.toml）后可用`
      );
    }
    try {
      accessSync(BIN, fsConstants.X_OK);
    } catch {
      throw new Error(`SC-09 的 server 二进制无执行位：${binHint}；chmod +x 或重新 cargo build 后重试`);
    }
    // debug 二进制冷启动实测 ~40-51s（BUG-39 同口径）
    test.setTimeout(240_000);
    console.debug(
      `[SC-09] 选中 ${binHint}，mtime=${SERVER_BIN_INFO.mtimeMs === null ? 'n/a' : new Date(SERVER_BIN_INFO.mtimeMs).toISOString()}`
    );

    const root = mkdtempSync(join(tmpdir(), 'sc-factory-'));
    writeFileSync(join(root, 'note.md'), '# factory\n');
    const BASE = 'http://127.0.0.1:4183'; // 避开 4173（主套件）/4174（e2e-server）/4178-4182（t-hl/t-md）
    await assertPortFree(BASE);
    const server = spawn(
      BIN,
      ['serve', '--root', root, '--web-dist', resolve(specDir, '../build'), '--port', '4183'],
      { stdio: 'ignore' }
    );
    try {
      await waitHealthy(BASE, 180_000);
      await page.goto(`${BASE}/`);
      await expect(page.locator('.vv-tabbar')).toBeVisible();

      // 预置三面脏数据：SW 激活 + 设置落盘 + 伪造运行时缓存
      await expect
        .poll(
          async () =>
            page.evaluate(async () => {
              const regs = await navigator.serviceWorker.getRegistrations();
              return regs.some((r) => r.active?.state === 'activated');
            }),
          { timeout: 30_000 }
        )
        .toBe(true);
      await page.evaluate(() => void caches.open('vv-sc-probe').then((c) => c.put('/probe', new Response('x'))));
      // IDB 四 store 种子（T-SC12）：themes/iconThemes/fonts/mounts 各一条——恢复
      // 出厂此前只种子 settings/cache/SW，用户数据 store 的清除面仅单测锁定
      await seedUserStores(page);
      // 正向前置：四 store 种子确实在库（后续空断言非空集恒真）
      await expect.poll(async () => (await storeKeys(page, 'themes')).length).toBe(1);
      await expect.poll(async () => (await storeKeys(page, 'iconThemes')).length).toBe(1);
      await expect.poll(async () => (await storeKeys(page, 'fonts')).length).toBe(1);
      await expect.poll(async () => (await storeKeys(page, 'mounts')).length).toBe(1);
      await openSettings(page);
      await gotoGroup(page, '字体');
      await page.locator('input[aria-label="代码字号（px）"]').fill('16');
      await page.locator('input[aria-label="代码字号（px）"]').press('Enter');
      await applySettings(page);
      await expect(page.locator(SETTINGS_ROOT)).toBeVisible(); // 应用后留页继续操作
      await gotoGroup(page, '存储与数据');

      // 恢复出厂：确认面板措辞最强（不可恢复）→ 执行 → 重载全新会话
      await page.getByRole('button', { name: '恢复出厂…' }).click();
      const confirm = page.getByRole('alertdialog', { name: '恢复出厂确认' });
      await expect(confirm).toContainText('此操作不可恢复');
      await confirm.getByRole('button', { name: '确认恢复出厂（不可恢复）' }).click();

      await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0); // 重载已发生
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('vviewer:settings')))
        .toBeNull(); // 设置回落默认
      await expect.poll(() => fontCss(page)).toContain('--vv-code-font-size: 13px');
      // 用户数据 store 清除面（T-SC12）：themes/iconThemes/fonts 三 store 全清；
      // mounts 是 Spec 5 前向兼容的 no-op 分类（storageHealth.factoryReset 不含
      // purgeCategory('mounts')，单测锁同口径）——种子记录原样保留，非「漏清」
      await expect.poll(async () => storeKeys(page, 'themes')).toEqual([]);
      await expect.poll(async () => storeKeys(page, 'iconThemes')).toEqual([]);
      await expect.poll(async () => storeKeys(page, 'fonts')).toEqual([]);
      await expect.poll(async () => storeKeys(page, 'mounts')).toEqual(['m-sc09']);
      // 伪造缓存被清（重载新页面不会重建该名）；SW 注册面已在 storageHealth 单测
      // 锁全序列——重载后 PWA 自动重注册属预期行为，此处不断言注册数（竞态面）
      await expect
        .poll(async () => page.evaluate(async () => (await caches.keys()).includes('vv-sc-probe')))
        .toBe(false);
    } finally {
      await stopServer(server, 'sc-factory');
      rmSync(root, { recursive: true, force: true });
    }
  });
});
