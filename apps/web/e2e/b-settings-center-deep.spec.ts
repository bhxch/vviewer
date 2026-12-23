import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { injectDir, openTreeFile } from './b-markdown-html-docs-helpers';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import {
  SETTINGS_ROOT,
  applySettings,
  closeSettings,
  gotoGroup,
  openSettings
} from './settings-center';
import { readSettingsGroupIds, SETTINGS_GROUP_IDS } from './settings-groups';

/**
 * b-settings-center-deep 设置中心补强（SC-10~SC-21，续 b-settings-center
 * SC-01~09；本轮补强验证：边界/负路径/组合交互/性能锚/组序守恒）。与既有覆盖分工（不重复）：
 * - SC-10 图表组 UI 表单管线：18 语言模式网格+kroki host 应用落盘+非法 host
 *   读回归位+source 模式文档级生效（b-md-diagrams 走 localStorage 直写通道，
 *   此处走设置中心 UI 全用户管线——面板管线此前无 e2e）；
 * - SC-11 导入合并字段级语义细断言（I-1 修复 18ad55a 的行为锚：节内单字段
 *   覆盖、其余字段保留、modes 增量合并；SC-04 仅骨架两键）；
 * - SC-12 外部直写落盘不被应用覆盖（I-2 mergeDraftOnto 的手工外部变更通道：
 *   外部新增变更保留+草稿变更写入三方共存；SC-06 走存储管理 purge 通道防复活）；
 * - SC-13 JSON 校验三分类：未知字段/类型不符/clamp 截断三条各自可见+修复后
 *   四舍五入落值（SC-02 仅语法错误形态）；
 * - SC-14 schemaVersion 2 高版本导入警告面（尽力合并不阻断）+settings 缺失
 *   错误弹层（SC-04 仅类型违规阻断）；
 * - SC-15/16 存储七分类矩阵补全：会话快照/目录授权句柄（kv 键精确圈定+句柄
 *   保留语义）、导入主题清除引用实时回落 default+运行时缓存清普通保 precache
 *   区分断言（SC-06 仅字体+设置两分类实测）；
 * - SC-17 导出往返：a[download] 文件名/文件形状（schemaVersion+exportedAt+
 *   settings 全形）+导入以文件为准重建未应用草稿；
 * - SC-18 脏态负路径：Esc 连按不绕过确认、切组不弹确认、头部 ✕ 同确认通道
 *   （SC-05 仅三选正路径）；
 * - SC-19 性能锚（宽松上界冒烟）：大 draft 打开/九组逐组切换/JSON 视图大文本
 *   序列化与回切时限；
 * - SC-20 组序守恒：左导航 data-gid 序列 = e2e 期望清单，切组与切 en locale
 *   （关闭并重开面板，组名是挂载期取值）后恒等；
 * - SC-21 期望清单与产品 data-gid 一一对应：独立来源、无重复、无缺漏。
 * - SC-29 存储「导入图标主题」分类清除 + 引用回落：导入 json+woff 同批图标主题
 *   并启用（树 glyph + folder caret 替代 + document.fonts 导入家族）→ 存储节清除
 *   导入图标主题 → 槽位回落 none、IDB iconThemes 空、树图标消失/caret 回归、
 *   导入字体 face 注销、重开面板读回 none（themes 分类 SC-16 的图标主题对应面）。
 * - SC-32 嵌套节校验（T-SC3）：iconThemes/cdn/layout/markdown/storage 五节点径
 *   违规（未知字段/枚举/布尔/白名单条目/clamp）逐条可见 → 修复后放行且归一化
 *   落值（clamp 480/4096、枚举原样）——SC-13 只锚顶层三分类，五嵌套节此前仅单测。
 * - SC-33 多组同改整体放弃（T-SC5，BF#5）：外观+字体+布局三组各改一笔后
 *   「放弃并关闭」一次清空全部组草稿——三组落盘值/生效面均回默认（SC-05/18
 *   只锚单字段放弃与负路径，多组整体放弃无专例）。
 * - SC-34 导入负路径三型（T-SC8）：不可解析 JSON / 顶层非对象 / schemaVersion
 *   非法（非数字）——前两型报错弹层不部分应用，schemaVersion 非法为警告注记
 *   不阻断（尽力合并；SC-14 只锚高版本警告与缺 settings）。
 */

/** 图标主题存储键清单（IDB iconThemes store；SC-29 清除后空断言） */
function iconThemeKeys(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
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
        const rq = db.transaction('iconThemes', 'readonly').objectStore('iconThemes').getAllKeys();
        rq.onsuccess = () => resolve(rq.result as string[]);
        rq.onerror = () => reject(rq.error);
      });
    } finally {
      db.close();
    }
  });
}

/** 树行精确名定位（.vv-tree-name 全等——hasText 子串会同时命中同名前缀行） */
function treeRowByName(page: Page, name: string): ReturnType<Page['locator']> {
  const exact = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return page
    .locator('.vv-tree-row')
    .filter({ has: page.locator('.vv-tree-name', { hasText: exact }) });
}

/** 图标主题夹具字体字节（vendor seti.woff——ICON-04/06 Mini 夹具同源） */
const WOFF_PATH = new URL(
  '../../../packages/vviewer-highlight/assets/vscode-icons/seti/seti.woff',
  import.meta.url
);

/** 持久化设置（vviewer:settings 单键对象；b-settings-center 同款） */
function savedSettings(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}'));
}

/** style#vv-font 注入文本（b-settings-center 同款；SC-33 字号回落断言用） */
function fontCss(page: Page): Promise<string> {
  return page.evaluate(() => document.getElementById('vv-font')?.textContent ?? '');
}

/** 导入文件构造（spec §4 导出同形；schemaVersion 可调供高版本警告面用例） */
function exportFile(settings: Record<string, unknown>, schemaVersion = 1): Buffer {
  return Buffer.from(
    JSON.stringify({ schemaVersion, exportedAt: '2026-10-22T00:00:00.000Z', settings })
  );
}

/** kv store 现存键清单（分类删除精确圈定的读取面；种子同通道直构） */
function kvKeys(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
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
        const rq = db.transaction('kv', 'readonly').objectStore('kv').getAllKeys();
        rq.onsuccess = () => resolve(rq.result as string[]);
        rq.onerror = () => reject(rq.error);
      });
    } finally {
      db.close();
    }
  });
}

/** kv 直构种子（页面加载后 evaluate 写入；b-wsx-recovery 同通道，自带五 store 幂等
 * 补建防早挂载竞态；免版本 open——产品 db() 先升满版后显式旧版本会 VersionError） */
async function seedKv(page: Page, entries: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (es) => {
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
        const tx = db.transaction('kv', 'readwrite');
        for (const [k, v] of Object.entries(es)) tx.objectStore('kv').put(v, k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }, entries);
}

/** 按稳定 id 切组（data-gid 定位——组名随 locale 变、id 不变；切组后断言激活项
 * 落在同一 id 上，避免「点了没生效」被后续序列断言吞掉） */
async function gotoGroupById(page: Page, gid: string): Promise<void> {
  await page.locator(`.vv-sc-navitem[data-gid="${gid}"]`).click();
  await expect(page.locator('.vv-sc-navitem.active')).toHaveAttribute('data-gid', gid);
}

test.describe('b-settings-center-deep 设置中心补强', () => {
  test('SC-10 图表组 UI 表单管线：模式网格应用落盘、source 模式文档级生效、非法 host 读回归位', async ({
    page
  }) => {
    // 拦掉真实 kroki.io：source 模式不应有任何网络面（环境无关）
    await page.route('**kroki.io/**', (route) => route.abort());
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '图表');

    // 30 类型模式网格（DIAGRAM_TYPES 注册表全量，spec §10 扩容 18→30），行=注册表
    // id；graphviz 行带渲染器 select（spec §9.1）且含「服务端」档（server 旗标），
    // plantuml 行含「官方服务器」档（officialServer 旗标，2026-10-30 第五档），
    // 其余类型按旗标出 本地/Kroki/源码 档集；plantuml/d2 默认 kroki（defaultMode），
    // mermaid/math/wavedrom 默认 local（Task 9 承接：扩容后网格行数锚同步 18→30）
    const grid = page.locator('.vv-diagram-mode-grid');
    await expect(grid.locator('.vv-diagram-mode-item')).toHaveCount(30);
    for (const id of ['mermaid', 'graphviz', 'plantuml', 'math']) {
      // 锚定整词：hasText 子串匹配会把 c4plantuml 误收进 'plantuml'（strict violation）
      await expect(
        grid.locator('.vv-diagram-mode-lang', { hasText: new RegExp(`^${id}$`) })
      ).toBeVisible();
    }
    await expect(page.locator('select[aria-label="plantuml 渲染模式"]')).toHaveValue('kroki');
    await expect(page.locator('select[aria-label="graphviz 渲染模式"]')).toHaveValue('local');
    // 官方服务器档仅 officialServer 旗标类型出 option（plantuml 有、mermaid 无）
    await expect(
      page.locator('select[aria-label="plantuml 渲染模式"] option[value="official"]')
    ).toHaveCount(1);
    await expect(
      page.locator('select[aria-label="mermaid 渲染模式"] option[value="official"]')
    ).toHaveCount(0);

    // UI 改 host+plantuml→source：应用后按注册表 id 键落盘（白名单合法形态）。
    // spec §8.3/§9.2 起 diagrams 节落盘含全形五键（krokiVia/mermaidTheme 恒默认
    // 归一值、renderers 空 = 注册表默认）——toEqual 全形断言（Task 9 承接补全）
    await page.getByLabel('Kroki 服务地址').fill('http://kroki.mock');
    await page.locator('select[aria-label="plantuml 渲染模式"]').selectOption('source');
    await applySettings(page);
    const saved = (await savedSettings(page)) as {
      diagrams?: {
        krokiHost?: string;
        krokiVia?: string;
        mermaidTheme?: string;
        modes?: Record<string, string>;
        renderers?: Record<string, string>;
      };
    };
    expect(saved.diagrams).toEqual({
      krokiHost: 'http://kroki.mock',
      krokiVia: 'client',
      mermaidTheme: 'auto',
      modes: { plantuml: 'source' },
      renderers: {}
    });
    await closeSettings(page);

    // 文档级生效（重开文档管线）：source 模式=无切换钮+源码面板展开+视图隐藏无 img
    await injectDir(page, [
      { name: 'sc10-plantuml.md', content: '```plantuml\nAlice -> Bob: hi\n```\n' }
    ]);
    await openTreeFile(page, 'sc10-plantuml.md');
    const wrap = page.locator('.vv-markdown .md-diagram').first();
    await expect(wrap.locator('.md-diagram-lang')).toHaveText('plantuml');
    await expect(wrap.locator('.md-diagram-toggle')).toHaveCount(0);
    await expect(wrap.locator('.md-diagram-source')).toBeVisible();
    await expect(wrap.locator('.md-diagram-source code')).toContainText('Alice -> Bob: hi');
    await expect(wrap.locator('.md-diagram-view')).toBeHidden();
    await expect(wrap.locator('.md-diagram-view img')).toHaveCount(0);

    // 非法 host（非 http(s):// 前缀）：表单路径 apply 不经 normalize 落盘，但
    // doApply 后 draft 以 loadSettings() 重建——输入框立即回落空（读回归位默认）
    await openSettings(page);
    await gotoGroup(page, '图表');
    await page.getByLabel('Kroki 服务地址').fill('kroki.example');
    await applySettings(page);
    await expect(page.getByLabel('Kroki 服务地址')).toHaveValue('');
    await closeSettings(page);
  });

  test('SC-11 导入合并字段级语义：节内单字段覆盖其余保留、modes 增量合并、字段级 diff 可见', async ({
    page
  }) => {
    // 现状：codeSize=16 + plantuml=kroki（I-1 行为锚的现状面）
    await page.addInitScript(() => {
      localStorage.setItem(
        'vviewer:settings',
        JSON.stringify({ fonts: { codeSize: 16 }, diagrams: { modes: { plantuml: 'kroki' } } })
      );
    });
    await page.goto('/');
    await openSettings(page);
    const importInput = page.locator('.vv-sc-navactions input[type="file"]');

    // ① fonts 节仅携 uiSize：合并后 uiSize 覆盖、codeSize 保留 16（节整体覆盖会退默认）
    await importInput.setInputFiles({
      name: 'sc11a.json',
      mimeType: 'application/json',
      buffer: exportFile({ fonts: { uiSize: 20 } })
    });
    await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
    await expect(
      page.locator('.vv-sc-importline', { hasText: 'fonts.uiSize: 16 → 20' })
    ).toBeVisible(); // 字段级 diff（非节整体）；现状 uiSize=16（stores/settings.ts DEFAULTS）
    await page.getByRole('button', { name: '导入并应用' }).click();
    let saved = (await savedSettings(page)) as {
      fonts?: { uiSize?: number; codeSize?: number };
      diagrams?: { modes?: Record<string, string> };
    };
    expect(saved.fonts?.uiSize).toBe(20);
    expect(saved.fonts?.codeSize).toBe(16);

    // ② diagrams.modes 仅携 graphviz：增量合并——graphviz 新增、plantuml 保留
    await importInput.setInputFiles({
      name: 'sc11b.json',
      mimeType: 'application/json',
      buffer: exportFile({ diagrams: { modes: { graphviz: 'source' } } })
    });
    await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
    await expect(
      page.locator('.vv-sc-importline', { hasText: '+ diagrams.modes.graphviz = source' })
    ).toBeVisible();
    await page.getByRole('button', { name: '导入并应用' }).click();
    saved = await savedSettings(page);
    expect(saved.diagrams?.modes).toEqual({ plantuml: 'kroki', graphviz: 'source' });
    await closeSettings(page);
  });

  test('SC-12 应用不覆盖外部变更：外部直写与草稿变更三方共存（mergeDraftOnto 手工通道）', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);
    // 草稿两笔变更（相对出发快照）：外观暗色+代码字号 27
    await page.getByLabel('亮暗模式').selectOption('dark');
    await gotoGroup(page, '字体');
    const size = page.locator('input[aria-label="代码字号（px）"]');
    await size.fill('27');
    await size.press('Enter');
    // 打开期间外部直写（模拟他方标签页绕过订阅链落盘）——不重置内存 applied，
    // 脏态照常；合并只把草稿相对出发快照的变更字段写上，外部字段保留
    await page.evaluate(() => {
      const cur = JSON.parse(localStorage.getItem('vviewer:settings') ?? '{}');
      cur.autoRefresh = false;
      localStorage.setItem('vviewer:settings', JSON.stringify(cur));
    });
    await expect(page.locator('.vv-sc-dirty')).toHaveText('未应用');
    await applySettings(page);
    const saved = (await savedSettings(page)) as {
      themeMode?: string;
      autoRefresh?: boolean;
      fonts?: { codeSize?: number };
    };
    expect(saved.themeMode).toBe('dark'); // 草稿变更写入
    expect(saved.fonts?.codeSize).toBe(27);
    expect(saved.autoRefresh).toBe(false); // 外部变更保留（整体写回会复活 true）
    await closeSettings(page);
  });

  test('SC-13 JSON 校验三分类：未知字段/类型不符/clamp 截断各自可见，修复后四舍五入落值', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);
    const area = page.locator('textarea[aria-label="设置 JSON"]');
    await page.locator('.vv-sc-viewbtn', { hasText: 'JSON' }).click();
    await area.fill(JSON.stringify({ nope: 1, autoRefresh: 'yes', fonts: { uiSize: 99 } }));
    await page.locator('.vv-sc-apply').click();

    // 三条问题全量收集且各自可见（field 径+消息文案）
    const errors = page.locator('.vv-sc-jsonerrors .vv-sc-jsonerror');
    await expect(errors).toHaveCount(3);
    const lineOf = (field: string) =>
      page.locator('.vv-sc-jsonerror', { has: page.locator('code', { hasText: field }) });
    await expect(lineOf('nope')).toContainText('未知字段');
    await expect(lineOf('autoRefresh')).toContainText('应为布尔值');
    await expect(lineOf('fonts.uiSize')).toContainText('超出范围 10–28，将截断为 28');

    // 阻断语义：标错停留 JSON 视图（SC-02 同口径轻锚），修复为界内小数后放行
    await area.fill(JSON.stringify({ fonts: { uiSize: 27.6 } }));
    await page.locator('.vv-sc-apply').click();
    await expect(page.locator('.vv-sc-jsonerrors')).toHaveCount(0);
    const saved = (await savedSettings(page)) as { fonts?: { uiSize?: number } };
    expect(saved.fonts?.uiSize).toBe(28); // clampSize 四舍五入落值
    await closeSettings(page);
  });

  test('SC-14 schemaVersion 2 高版本导入警告面（尽力合并）+ settings 缺失错误弹层', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);
    const importInput = page.locator('.vv-sc-navactions input[type="file"]');

    // 高版本文件：警告注记可见但不阻断，合并应用照常
    await importInput.setInputFiles({
      name: 'future.json',
      mimeType: 'application/json',
      buffer: exportFile({ themeMode: 'dark' }, 2)
    });
    await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
    await expect(page.locator('.vv-settings-warn')).toContainText('schemaVersion 2 > 1');
    await expect(page.locator('.vv-sc-importkey', { hasText: 'themeMode' })).toBeVisible();
    await page.getByRole('button', { name: '导入并应用' }).click();
    expect((await savedSettings(page)).themeMode).toBe('dark');

    // settings 缺失：明确报错弹层，不部分应用
    await importInput.setInputFiles({
      name: 'nosec.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, exportedAt: '2026-10-22T00:00:00.000Z' }))
    });
    const err = page.getByRole('alertdialog', { name: '导入设置错误' });
    await expect(err).toContainText('缺少 settings 对象');
    await err.getByRole('button', { name: '关闭' }).click();
    expect((await savedSettings(page)).themeMode).toBe('dark'); // 原值未动
    await closeSettings(page);
  });

  test('SC-15 存储矩阵·会话快照与目录授权句柄：kv 键精确圈定，句柄跨会话清除不连带', async ({
    page
  }) => {
    await page.goto('/');
    // 三键直构（tabs/workspaces=会话快照两键；dirHandle=句柄键）
    await seedKv(page, {
      workspaces: { workspaces: [], activeWorkspace: 'w1' },
      tabs: [{ id: 't1', path: '/a.md' }],
      dirHandle: {}
    });
    await openSettings(page);
    await gotoGroup(page, '存储与数据');

    // 会话快照行：占用估算已载入（非「…」占位）
    const sessions = page.locator('.vv-storage-cat', { hasText: '会话快照' });
    await expect(sessions.locator('.vv-storage-catsize')).not.toHaveText('…');

    // 清会话：确认文案列明「目录授权句柄保留」；两键删、句柄键不动
    await sessions.getByRole('button', { name: '清除' }).click();
    const confirmSessions = page.getByRole('alertdialog', { name: '清除会话快照确认' });
    await expect(confirmSessions).toContainText('目录授权句柄保留');
    await confirmSessions.getByRole('button', { name: '确认清除' }).click();
    await expect(page.locator('.vv-settings-note', { hasText: '已清除 2 项' })).toBeVisible();
    await expect
      .poll(async () => (await kvKeys(page)).filter((k) => k !== 'dirHandle'))
      .toEqual([]);
    await expect.poll(async () => (await kvKeys(page)).includes('dirHandle')).toBe(true);

    // 清句柄：确认文案「不再自动恢复」；删后 kv 全空
    const handles = page.locator('.vv-storage-cat', { hasText: '目录授权句柄' });
    await handles.getByRole('button', { name: '清除' }).click();
    const confirmHandles = page.getByRole('alertdialog', { name: '清除目录授权确认' });
    await expect(confirmHandles).toContainText('不再自动恢复');
    await confirmHandles.getByRole('button', { name: '确认清除' }).click();
    await expect(page.locator('.vv-settings-note', { hasText: '已清除 1 项' })).toBeVisible();
    await expect.poll(async () => kvKeys(page)).toEqual([]);
    await closeSettings(page);
  });

  test('SC-16 存储矩阵·导入主题清除引用实时回落 + 运行时缓存清普通保 precache 区分', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);

    // 外观节导入主题+暗色槽引用（t-theme 同通道；为存储清除提供引用回落前驱）
    await gotoGroup(page, '外观');
    await page.locator('.vv-sc-section input[type="file"][accept=".json,.vsix"]').setInputFiles({
      name: 'probe16.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          name: 'Probe16',
          type: 'dark',
          colors: { 'editor.background': '#165052' },
          tokenColors: []
        })
      )
    });
    await expect(page.locator('.vv-settings-note', { hasText: '已导入 1 个主题' })).toBeVisible();
    await page.getByLabel('暗色界面主题').selectOption({ label: 'Probe16（暗）' });
    await applySettings(page);
    expect(
      ((await savedSettings(page)).appearanceDark as string).startsWith('imported:')
    ).toBe(true);

    // 存储节：导入主题 1 条→清除→引用实时回落 default（订阅链，无需重载）+store 空
    await gotoGroup(page, '存储与数据');
    // name span 精确匹配：hasText 子串会同时命中新增的「导入图标主题」分类行（Task 4）
    const themesCat = page
      .locator('.vv-storage-cat')
      .filter({ has: page.locator('.vv-storage-catname', { hasText: /^导入主题$/ }) });
    await expect(themesCat).toContainText('（1 条）'); // 全角括号锚定避免「10 条」子串误配（产品渲染全角，StorageSection）
    await themesCat.getByRole('button', { name: '清除' }).click();
    const confirmThemes = page.getByRole('alertdialog', { name: '删除导入主题确认' });
    await expect(confirmThemes).toContainText('回落「默认」');
    await confirmThemes.getByRole('button', { name: '确认清除' }).click();
    await expect(page.locator('.vv-settings-note', { hasText: '已清除 1 项' })).toBeVisible();
    await expect
      .poll(() => savedSettings(page))
      .toEqual(expect.objectContaining({ appearanceDark: 'default' }));
    await expect(themesCat).toContainText('（0 条）');

    // 运行时缓存：伪造普通缓存+precache 名缓存各一→清除只删普通、precache 保留
    //（区分断言；清除断言不锚计数——同源真实运行时缓存名随并行域用例浮动）
    await page.evaluate(async () => {
      await (await caches.open('vv-sc16-runtime')).put('/sc16', new Response('x'));
      await (await caches.open('workbox-precache-sc16-fake')).put('/sc16-pre', new Response('y'));
    });
    const runtime = page.locator('.vv-storage-cat', { hasText: '运行时缓存' });
    await runtime.getByRole('button', { name: '清除' }).click();
    const confirmRuntime = page.getByRole('alertdialog', { name: '清除运行时缓存确认' });
    await expect(confirmRuntime).toContainText('precache 保留');
    await confirmRuntime.getByRole('button', { name: '确认清除' }).click();
    await expect
      .poll(async () => page.evaluate(async () => (await caches.keys()).includes('vv-sc16-runtime')))
      .toBe(false);
    await expect
      .poll(async () =>
        page.evaluate(async () => (await caches.keys()).includes('workbox-precache-sc16-fake'))
      )
      .toBe(true);

    // 收尾：清除把 applied 改了而草稿未动（I-2 如实显形）——Esc 弹确认条，放弃并关闭
    await page.keyboard.press('Escape');
    const stale = page.getByRole('alertdialog', { name: '未应用的修改' });
    await expect(stale).toBeVisible();
    await stale.getByRole('button', { name: '放弃并关闭' }).click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    expect(
      ((await savedSettings(page)) as { appearanceDark?: string }).appearanceDark
    ).toBe('default');
  });

  test('SC-17 导出往返：文件名/文件形状锚定，导入以文件为准重建未应用草稿', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('vviewer:settings', JSON.stringify({ autoRefresh: false }));
    });
    await page.goto('/');
    await openSettings(page);

    // 导出：a[download] 文件名 vviewer-settings-YYYYMMDD.json；内容 = schemaVersion
    // +exportedAt+settings 全形（loadSettings 规范化值）
    const dlPromise = page.waitForEvent('download', { timeout: 15_000 });
    await page.getByRole('button', { name: '导出…' }).click();
    const dl = await dlPromise;
    expect(dl.suggestedFilename()).toMatch(/^vviewer-settings-\d{8}\.json$/);
    const file = JSON.parse(readFileSync(await dl.path(), 'utf-8')) as {
      schemaVersion: number;
      exportedAt: string;
      settings: { autoRefresh?: boolean; themeMode?: string };
    };
    expect(file.schemaVersion).toBe(1);
    expect(typeof file.exportedAt).toBe('string');
    expect(file.settings.autoRefresh).toBe(false);

    // 未应用草稿（亮暗=dark 脏态不落盘）→ 导入同一文件（合并）→ 导入值整体胜出：
    // 草稿被以文件为准重建，themeMode 回落文件中的 system，未应用改动不残留
    await gotoGroup(page, '外观');
    await page.getByLabel('亮暗模式').selectOption('dark');
    await expect(page.locator('.vv-sc-dirty')).toHaveText('未应用');
    await page.locator('.vv-sc-navactions input[type="file"]').setInputFiles({
      name: 'roundtrip.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(file))
    });
    await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
    await page.getByRole('button', { name: '导入并应用' }).click();
    const saved = (await savedSettings(page)) as { themeMode?: string; autoRefresh?: boolean };
    expect(saved.themeMode).toBe('system');
    expect(saved.autoRefresh).toBe(false);
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'system'); // 订阅链即时回退
    await expect(page.locator('.vv-sc-dirty')).toHaveCount(0); // 应用后脏态清
    await closeSettings(page);
  });

  test('SC-18 脏态负路径：Esc 连按不绕过确认、切组不弹确认、头部 ✕ 同确认通道', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    const uiSize = page.locator('input[aria-label="界面字号（px）"]');
    await uiSize.fill('20');
    await uiSize.press('Enter');
    await expect(page.locator('.vv-sc-dirty')).toHaveText('未应用');

    // Esc 弹确认条后连按：不绕过、不误关（确认条开着 canApply 仍真，requestClose 幂等）
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('alertdialog', { name: '未应用的修改' });
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(confirm).toBeVisible();
    await expect(page.locator(SETTINGS_ROOT)).toBeVisible();

    // 继续编辑→条关；切组不触发确认、脏态跨组保留
    await confirm.getByRole('button', { name: '继续编辑' }).click();
    await expect(confirm).toHaveCount(0);
    await gotoGroup(page, '布局');
    await expect(page.getByRole('alertdialog', { name: '未应用的修改' })).toHaveCount(0);
    await expect(page.locator('.vv-sc-dirty')).toHaveText('未应用');
    await expect(page.locator(SETTINGS_ROOT)).toBeVisible();

    // 头部 ✕（关闭设置）与 Esc 同一 requestClose 通道：同样弹确认
    await page.locator('button[aria-label="关闭设置"]').click();
    await expect(page.getByRole('alertdialog', { name: '未应用的修改' })).toBeVisible();

    // 放弃并关闭收尾：草稿丢弃、落盘值不动（键缺省回落默认 16）
    await page
      .getByRole('alertdialog', { name: '未应用的修改' })
      .getByRole('button', { name: '放弃并关闭' })
      .click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    const saved = (await savedSettings(page)) as { fonts?: { uiSize?: number } };
    expect(saved.fonts?.uiSize ?? 16).toBe(16);
  });

  test('SC-19 性能锚（宽松上界冒烟）：大 draft 打开/九组切换/JSON 视图大文本序列化时限', async ({
    page
  }) => {
    // 2000 项排除规则（合法白名单形态）→ draft JSON 约 2000+ 行
    const big = Array.from({ length: 2000 }, (_, i) => `pattern-${i}-${'x'.repeat(24)}`);
    await page.addInitScript((patterns) => {
      localStorage.setItem('vviewer:settings', JSON.stringify({ excludedPatterns: patterns }));
    }, big);
    await page.goto('/');

    // 打开时长：⚙ 点击→全屏页可见（纯 DOM，双核 CI 宽松上界 2s）
    const t0 = Date.now();
    await openSettings(page);
    expect(Date.now() - t0).toBeLessThan(2000);

    // 九组逐组切换（每步激活态断言）整轮 4s 上界
    const labels = [
      '外观',
      '字体',
      '图表',
      '布局',
      '搜索与排除',
      '自动刷新',
      '计算',
      '存储与数据',
      '关于'
    ];
    const t1 = Date.now();
    for (const label of labels) {
      await gotoGroup(page, label);
      await expect(page.locator('.vv-sc-navitem.active')).toHaveText(label);
    }
    expect(Date.now() - t1).toBeLessThan(4000);

    // JSON 视图大 draft 序列化：textarea 渲染全量文本+行号栏 2000+ 行+回切表单解析，4s 上界
    const t2 = Date.now();
    await page.locator('.vv-sc-viewbtn', { hasText: 'JSON' }).click();
    const area = page.locator('textarea[aria-label="设置 JSON"]');
    await expect
      .poll(async () => (await area.inputValue()).length, { timeout: 10_000 })
      .toBeGreaterThan(50_000);
    expect(await page.locator('.vv-sc-gutter span').count()).toBeGreaterThan(2000);
    await page.locator('.vv-sc-viewbtn', { hasText: '表单' }).click();
    await expect(page.locator('.vv-sc-viewbtn.active')).toHaveText('表单');
    expect(Date.now() - t2).toBeLessThan(4000);
    await closeSettings(page);
  });

  test('SC-20 组序守恒：data-gid 序列 = e2e 期望清单，切组与切 locale（重开面板）后恒等', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);

    // 首次读数（zh 态）：左导航分组按钮的 data-gid 序列（稳定标识符，不随 locale 变）
    const before = await readSettingsGroupIds(page);
    expect(before).toEqual([...SETTINGS_GROUP_IDS]);

    // 切若干组（按 data-gid 定位——组名随 locale 变，id 不变）
    for (const gid of ['fonts', 'search', 'compute', 'about']) {
      await gotoGroupById(page, gid);
    }
    // 切组不改变分组项集合（导航是分组项的稳定序列，与激活项无关）
    expect(await readSettingsGroupIds(page)).toEqual(before);

    // 切 en locale：语言组 → 界面语言 → 应用 → 关闭 → **重开面板**
    // 组名是**挂载期取值**（frontend-conventions §5 边界⑩）：会话内切语言组名不就地
    // 重渲，必须关闭并重开面板才翻英——本用例据此复刻 spec E11 的操作序
    await gotoGroupById(page, 'languageA11y');
    await page.getByLabel('界面语言').selectOption('en');
    await applySettings(page);
    await closeSettings(page);
    await openSettings(page);

    // 重开后组名翻英（**证明面板确实以 en 重新挂载**：面板没重开时「两次序列相等」
    // 同样成立 → 不加这条，序列恒等就是恒真断言）
    await expect(page.locator('.vv-sc-navitem[data-gid="languageA11y"]')).toHaveText(
      'Language & accessibility'
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    // 序列恒等：两次读数相等，且都等于 e2e 期望清单（新增/换序分组必红——人工
    // 同步清单，不会静默漂移）
    const after = await readSettingsGroupIds(page);
    expect(after).toEqual(before);
    expect(after).toEqual([...SETTINGS_GROUP_IDS]);
  });

  test('SC-21 期望清单与产品 data-gid 一一对应：独立来源、无重复、无缺漏', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);

    const product = await readSettingsGroupIds(page);

    // ① 一一对应：产品序列与 e2e 期望清单严格相等（含顺序与内容）
    expect(product).toEqual([...SETTINGS_GROUP_IDS]);

    // ② 无重复：两侧各自不得有重复 id
    expect(new Set(product).size).toBe(product.length);
    expect(new Set(SETTINGS_GROUP_IDS).size).toBe(SETTINGS_GROUP_IDS.length);

    // ③ 无缺漏：双向包含（产品多出的 / 期望多出的，两侧各为空）
    const expectedSet = new Set<string>(SETTINGS_GROUP_IDS);
    expect(product.filter((id) => !expectedSet.has(id))).toEqual([]);
    expect([...SETTINGS_GROUP_IDS].filter((id) => !product.includes(id))).toEqual([]);

    // ④ 无空 id：data-gid 缺失时读取兜底为空串（readSettingsGroupIds 的 ?? ''）
    expect(product.filter((id) => id.trim() === '')).toEqual([]);

    // ⑤ 期望清单来源独立于产品实现（结构性断言）：清单模块不得 import 产品侧模块
    // （产品组表在 SettingsCenter.svelte 内，e2e 侧读不到）——期望清单必须是人肉
    // 维护的独立常量，否则「新增组后守卫自动跟随」退化成自我循环（产品改组 → 期望
    // 跟着改 → 断言恒绿）
    const src = readFileSync(
      fileURLToPath(new URL('./settings-groups.ts', import.meta.url)),
      'utf-8'
    );
    const imports = [...src.matchAll(/^\s*import[^;]*?from\s+['"]([^'"]+)['"]/gm)].map(
      (m) => m[1] ?? ''
    );
    expect(imports.filter((p) => /SettingsCenter|\$lib|\.\.?\/src/.test(p))).toEqual([]);
    // 期望数组以**字面量**声明（不从产品推导）
    const block = /export const SETTINGS_GROUP_IDS = \[([\s\S]*?)\] as const;/.exec(src)?.[1] ?? '';
    expect([...block.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '')).toEqual([
      ...SETTINGS_GROUP_IDS
    ]);
  });

  test('SC-29 存储「导入图标主题」分类清除 + 引用回落：IDB 空 / 槽位 none / 树图标消失 caret 回归 / 字体 face 注销', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '外观');

    // 导入图标主题（Mini 形状 json+woff 同批；folderNames.pkg + hidesExplorerArrows
    // → 目录行 caret 被 folder 图标替代，清除后 caret 回归的对照面）
    const iconFixture = JSON.stringify({
      name: 'Sc29',
      fonts: [{ id: 'm', src: ['./m.woff'], format: 'woff' }],
      iconDefinitions: {
        _folder: { fontCharacter: '\\ea0b', fontColor: '#8a9199' },
        ts: { fontCharacter: '\\e6e4', fontColor: '#519aba' }
      },
      fileExtensions: { ts: 'ts' },
      folderNames: { pkg: '_folder' },
      hidesExplorerArrows: true
    });
    await page.locator('.vv-settings-center input[type="file"][accept*="woff"]').setInputFiles([
      { name: 'sc29.json', mimeType: 'application/json', buffer: Buffer.from(iconFixture) },
      { name: 'm.woff', mimeType: 'font/woff', buffer: readFileSync(WOFF_PATH) }
    ]);
    await expect(page.locator('.vv-settings-note')).toHaveText('已导入 1 个图标主题');
    await expect(page.locator('.vv-settings-theme-name', { hasText: 'Sc29' })).toBeVisible();
    await page.getByLabel('图标主题', { exact: true }).selectOption({ label: 'Sc29（json）' });
    await applySettings(page);
    await closeSettings(page);
    expect(
      ((await savedSettings(page)).iconThemes as { theme?: string } | undefined)?.theme?.startsWith(
        'imported:'
      )
    ).toBe(true);

    // 注入目录并展开 pkg：正向前驱——源头/目录/子行 glyph + caret 替代 + 字体家族登记
    await injectDir(page, [{ name: 'pkg/app.ts', content: 'const a = 1;\n' }]);
    const dirRow = treeRowByName(page, 'pkg');
    await expect(dirRow).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vv-tree-src .vv-file-icon')).toHaveCount(1);
    await expect(dirRow.locator('.vv-tree-caret')).toHaveCount(0);
    await expect(dirRow.locator('.vv-file-icon')).toHaveCount(1);
    await expect(dirRow.locator('.vv-file-icon')).not.toHaveText('');
    const drawer = await openDrawerIfNarrow(page);
    await dirRow.click();
    const childRow = page.locator('.vv-tree-row', { hasText: 'app.ts' });
    await expect(childRow).toBeVisible();
    await expect(childRow.locator('.vv-file-icon')).toHaveCount(1);
    await expect(childRow.locator('.vv-file-icon')).toHaveText('\ue6e4');
    await closeDrawerIfOpened(page, drawer);
    expect(
      await page.evaluate(() =>
        [...document.fonts].some((f) => f.family.includes('vv-iconfont-imported:'))
      )
    ).toBe(true);
    // 正向前置：IDB iconThemes 确有一条记录（后续清除后的空断言非空集恒真）
    await expect.poll(async () => (await iconThemeKeys(page)).length).toBeGreaterThan(0);

    // 存储与数据 → 导入图标主题行（精确名）→ 确认清除
    await openSettings(page);
    await gotoGroup(page, '存储与数据');
    const iconThemesCat = page
      .locator('.vv-storage-cat')
      .filter({ has: page.locator('.vv-storage-catname', { hasText: /^导入图标主题$/ }) });
    await expect(iconThemesCat).toContainText('（1 条）');
    await iconThemesCat.getByRole('button', { name: '清除' }).click();
    const confirm = page.getByRole('alertdialog', { name: '删除导入图标主题确认' });
    await expect(confirm).toContainText('回落「无」');
    await confirm.getByRole('button', { name: '确认清除' }).click();
    await expect(page.locator('.vv-settings-note', { hasText: '已清除 1 项' })).toBeVisible();

    // 清除后四通道：IDB 空 / 设置槽位回落 none / 运行时图标与字体注销 / caret 回归
    await expect.poll(() => iconThemeKeys(page)).toEqual([]);
    await expect
      .poll(async () => ((await savedSettings(page)).iconThemes as { theme?: string } | undefined)?.theme)
      .toBe('none');
    await expect.poll(() => page.locator('.vv-tree .vv-file-icon').count()).toBe(0);
    await expect(dirRow.locator('.vv-tree-caret')).toHaveText('▾');
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.fonts].some((f) => f.family.includes('vv-iconfont-imported:'))
        )
      )
      .toBe(false);

    // 脏态披露（I-2：purge 改 applied 而草稿未动——SC-16 同款收尾）：Esc 确认条 →
    // 放弃并关闭；重开面板读回生效槽位 none + 导入图标列表清空
    await page.keyboard.press('Escape');
    const stale = page.getByRole('alertdialog', { name: '未应用的修改' });
    await expect(stale).toBeVisible();
    await stale.getByRole('button', { name: '放弃并关闭' }).click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);

    await openSettings(page);
    await gotoGroup(page, '外观');
    await expect(page.getByLabel('图标主题', { exact: true })).toHaveValue('none');
    await expect(page.locator('.vv-settings-theme')).toHaveCount(0);
    await closeSettings(page);
    // 面板关闭后树面仍无图标（持久回落而非仅面板态）
    await expect(page.locator('.vv-tree .vv-file-icon')).toHaveCount(0);
    await expect(dirRow.locator('.vv-tree-caret')).toHaveText('▾');
  });

  test('SC-30 左导航键盘：ArrowDown/ArrowUp 切组（含首尾循环）、视图随组切换、Esc 关闭后焦点回面板外连通元素', async ({
    page
  }) => {
    test.setTimeout(60_000);
    // 先开一个文件，确保 close() 焦点回落的 .vv-viewer-host 落点真实存在
    await injectDir(page, [{ name: 'focus.txt', content: 'focus target\n' }]);
    await openTreeFile(page, 'focus.txt');
    await openSettings(page);

    const active = page.locator('.vv-sc-navitem.active');
    await expect(active).toHaveCount(1);
    await expect(active).toHaveAttribute('data-gid', 'appearance');
    await expect(active).toHaveAttribute('aria-current', 'true');

    // 聚焦左导航当前组按钮（↑↓ 由 <nav onkeydown> 承接）
    const firstNav = page.locator('.vv-sc-navitem').first();
    await firstNav.focus();
    await expect(firstNav).toHaveAttribute('data-gid', 'appearance');

    // ArrowDown → 下一组 languageA11y，视图内容同步切换
    await page.keyboard.press('ArrowDown');
    await expect(active).toHaveCount(1);
    await expect(active).toHaveAttribute('data-gid', 'languageA11y');
    await expect(active).toHaveAttribute('aria-current', 'true');
    await expect(active).toHaveText('语言与辅助功能');
    await expect(page.locator('.vv-sc-content select[aria-label="界面语言"]')).toBeVisible();

    // ArrowUp → 回到首组 appearance，视图内容回到外观节
    await page.keyboard.press('ArrowUp');
    await expect(active).toHaveAttribute('data-gid', 'appearance');
    await expect(active).toHaveText('外观');
    await expect(page.locator('.vv-sc-content select[aria-label="亮暗模式"]')).toBeVisible();

    // 首组再 ArrowUp → 循环到末组 about（及其内容）
    await page.keyboard.press('ArrowUp');
    await expect(active).toHaveCount(1);
    await expect(active).toHaveAttribute('data-gid', 'about');
    await expect(active).toHaveText('关于');
    await expect(active).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.vv-sc-content .vv-about-row').first()).toBeVisible();

    // 末组 ArrowDown → 循环回首组 appearance
    await page.keyboard.press('ArrowDown');
    await expect(active).toHaveAttribute('data-gid', 'appearance');
    await expect(page.locator('.vv-sc-content select[aria-label="亮暗模式"]')).toBeVisible();

    // Esc 关闭面板：焦点落在面板外且 connected 的元素上（.vv-viewer-host 回落）
    await page.keyboard.press('Escape');
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const el = document.activeElement;
          return {
            connected: el instanceof HTMLElement && el.isConnected,
            inSettings: el instanceof Element && el.closest('.vv-settings-center') !== null,
            isHost: el instanceof Element && el.classList.contains('vv-viewer-host')
          };
        })
      )
      .toMatchObject({ connected: true, inSettings: false, isHost: true });
  });

  test('SC-32 嵌套节校验：iconThemes/cdn/layout/markdown/storage 五节点径违规逐条可见，修复后归一化放行', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);
    const area = page.locator('textarea[aria-label="设置 JSON"]');
    await page.locator('.vv-sc-viewbtn', { hasText: 'JSON' }).click();

    // 五嵌套节各携违规：iconThemes（未知字段+scopes 布尔脏值）/ cdn（枚举+custom
    // 形态）/ layout（clamp 越界）/ markdown（外链档位+白名单条目）/ storage（阈值
    // clamp）——违规互不重叠，逐条断 field 径 + 消息文案（validateSettings 白名单
    // 镜像的嵌套半，此前仅 settingsDraft.test 单测覆盖）
    await area.fill(
      JSON.stringify({
        iconThemes: { bogus: 1, scopes: { tree: 'yes' } },
        cdn: { grammars: 'nope', enginesCustom: 'not-a-url' },
        layout: { leftWidth: 99999 },
        markdown: { externalImages: 'sometimes', externalImagesAllowlist: ['http://x.com'] },
        storage: { remoteDownloadConfirmMb: 99999 }
      })
    );
    await page.locator('.vv-sc-apply').click();

    // 八条问题全量收集且各在一条错误行（field 点径 + 文案；code 径**锚定全等**——
    // markdown.externalImages 是 externalImagesAllowlist[i] 的前缀，子串匹配 strict 撞双）
    const errors = page.locator('.vv-sc-jsonerrors .vv-sc-jsonerror');
    await expect(errors).toHaveCount(8);
    const lineOf = (field: string) =>
      page.locator('.vv-sc-jsonerror', {
        has: page.locator('code', {
          hasText: new RegExp(`^${field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
        })
      });
    await expect(lineOf('iconThemes.bogus')).toContainText('未知字段');
    await expect(lineOf('iconThemes.scopes.tree')).toContainText('应为布尔值');
    await expect(lineOf('cdn.grammars')).toContainText('须为 default / unpkg / cn / custom 之一');
    await expect(lineOf('cdn.enginesCustom')).toContainText('须为以 / 结尾的 https 地址');
    await expect(lineOf('layout.leftWidth')).toContainText('将修正为 480');
    await expect(lineOf('markdown.externalImages')).toContainText('外链图片档位必须是');
    await expect(lineOf('markdown.externalImagesAllowlist[0]')).toContainText(
      '白名单条目必须是域名'
    );
    await expect(lineOf('storage.remoteDownloadConfirmMb')).toContainText(
      '超出范围 1–4096，将截断为 4096'
    );

    // 阻断语义：标错停留 JSON 视图（SC-02/13 同口径轻锚）
    await expect(page.locator('.vv-sc-viewbtn.active')).toHaveText('JSON');

    // 修复为全合法值后放行：storage 阈值以「四舍五入可入界」小数过校验（4095.6
    // →4096，clamp 落值语义同 SC-13 的 27.6→28）；layout 宽为严格等值校验（sanitize
    // 后逐键比对，小数即使可入界也标错——SC-32 首段的 99999 越界同判据），修复用
    // 界内整数 480；枚举/布尔/形态值原样
    await area.fill(
      JSON.stringify({
        iconThemes: { scopes: { tree: false } },
        cdn: { grammars: 'unpkg', enginesCustom: 'https://cdn.example.com/engines/' },
        layout: { leftWidth: 480 },
        markdown: {
          externalImages: 'manual',
          externalImagesAllowlist: ['img.example.com']
        },
        storage: { remoteDownloadConfirmMb: 4095.6 }
      })
    );
    await page.locator('.vv-sc-apply').click();
    await expect(page.locator('.vv-sc-jsonerrors')).toHaveCount(0);
    const saved = (await savedSettings(page)) as {
      iconThemes?: { scopes?: { tree?: boolean } };
      cdn?: { grammars?: string; enginesCustom?: string };
      layout?: { leftWidth?: number };
      markdown?: { externalImages?: string; externalImagesAllowlist?: string[] };
      storage?: { remoteDownloadConfirmMb?: number };
    };
    expect(saved.iconThemes?.scopes?.tree).toBe(false);
    expect(saved.cdn?.grammars).toBe('unpkg');
    expect(saved.cdn?.enginesCustom).toBe('https://cdn.example.com/engines/');
    expect(saved.layout?.leftWidth).toBe(480); // clampWidth 夹紧落值
    expect(saved.markdown?.externalImages).toBe('manual');
    expect(saved.markdown?.externalImagesAllowlist).toEqual(['img.example.com']);
    expect(saved.storage?.remoteDownloadConfirmMb).toBe(4096); // clampSize 夹紧落值
    await closeSettings(page);
  });

  test('SC-33 多组同改整体放弃（BF#5）：外观+字体+布局三组各改一笔，放弃后三组全回默认', async ({
    page
  }) => {
    await page.goto('/');
    await openSettings(page);

    // 三组各改一笔（草稿跨组累积、不落盘）：外观暗色 / 字体界面字号 20 / 布局隐藏标签栏
    await page.getByLabel('亮暗模式').selectOption('dark');
    await gotoGroup(page, '字体');
    await page.locator('input[aria-label="界面字号（px）"]').fill('20');
    await page.locator('input[aria-label="界面字号（px）"]').press('Enter');
    await gotoGroup(page, '布局');
    await page.locator('input[aria-label="显示标签栏"]').uncheck();
    await expect(page.locator('.vv-sc-dirty')).toHaveText('未应用'); // 切组不丢草稿

    // 整体放弃：三组草稿一次清空（BF#5 专例——SC-05/18 只锚单字段与负路径）
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('alertdialog', { name: '未应用的修改' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '放弃并关闭' }).click();
    await expect(page.locator(SETTINGS_ROOT)).toHaveCount(0);

    // 三组生效面全回默认：主题 system / 界面字号 16px（UI_SIZE 默认）/ 标签栏在场；落盘键缺省
    //（未应用过即无键——loadSettings 回落 DEFAULTS）
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'system');
    await expect(page.locator('.vv-tabbar')).toBeVisible();
    await expect.poll(() => fontCss(page)).toContain('--vv-ui-font-size: 16px');
    const saved = (await savedSettings(page)) as {
      themeMode?: string;
      fonts?: { uiSize?: number };
      layout?: { tabBarVisible?: boolean };
    };
    expect(saved.themeMode).toBeUndefined();
    expect(saved.fonts?.uiSize).toBeUndefined();
    expect(saved.layout?.tabBarVisible).toBeUndefined();

    // 重开面板读回默认值（草稿确被丢弃，非仅未生效）：三控件回到出厂态
    await openSettings(page);
    await expect(page.getByLabel('亮暗模式')).toHaveValue('system');
    await gotoGroup(page, '字体');
    await expect(page.locator('input[aria-label="界面字号（px）"]')).toHaveValue('16');
    await gotoGroup(page, '布局');
    await expect(page.locator('input[aria-label="显示标签栏"]')).toBeChecked();
    await closeSettings(page);
  });

  test('SC-34 导入负路径三型：不可解析 JSON / 顶层非对象报错弹层不部分应用，schemaVersion 非法警告不阻断', async ({
    page
  }) => {
    await page.goto('/');
    // 现状值（阻断型的「原值未动」对照锚）
    await page.addInitScript(() => {
      localStorage.setItem('vviewer:settings', JSON.stringify({ themeMode: 'light' }));
    });
    await page.goto('/');
    await openSettings(page);
    const importInput = page.locator('.vv-sc-navactions input[type="file"]');

    // ① 不可解析 JSON：语法错误进报错弹层（(JSON) 径 + 行号缺省形态），不部分应用
    await importInput.setInputFiles({
      name: 'broken.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"settings": ')
    });
    const err = page.getByRole('alertdialog', { name: '导入设置错误' });
    await expect(err).toBeVisible();
    await expect(err.locator('.vv-sc-jsonerror code')).toHaveText('(JSON)');
    await expect(err.locator('.vv-sc-jsonerror')).toContainText('JSON 语法错误');
    await err.getByRole('button', { name: '关闭' }).click();
    expect((await savedSettings(page)).themeMode).toBe('light'); // 原值未动

    // ② 顶层非对象（数组）：明确「必须是 JSON 对象」，不部分应用
    await importInput.setInputFiles({
      name: 'array.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([1, 2, 3]))
    });
    await expect(err).toBeVisible();
    await expect(err.locator('.vv-sc-jsonerror')).toContainText('导入文件必须是 JSON 对象');
    await err.getByRole('button', { name: '关闭' }).click();
    expect((await savedSettings(page)).themeMode).toBe('light'); // 原值未动

    // ③ schemaVersion 非法（非数字字面）：警告注记不阻断，尽力合并照常应用
    // （exportFile 便利器只出数字版本，此处按 parseImportFile 输入形状直构）
    await importInput.setInputFiles({
      name: 'badschema.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({ schemaVersion: '2', exportedAt: 'x', settings: { themeMode: 'dark' } })
      )
    });
    await expect(page.getByRole('dialog', { name: '导入设置' })).toBeVisible();
    await expect(page.locator('.vv-settings-warn')).toHaveText(
      'schemaVersion 非法（"2"），按当前版本处理'
    );
    await page.getByRole('button', { name: '导入并应用' }).click();
    expect((await savedSettings(page)).themeMode).toBe('dark'); // 尽力合并生效
    await closeSettings(page);
  });
});
