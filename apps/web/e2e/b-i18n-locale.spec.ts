import { test, expect, type Locator, type Page } from '@playwright/test';
import { openDirBytes, openFile, waitAppMounted } from './helpers';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';
import { SETTINGS_GROUP_IDS } from './settings-groups';
import { MENU_POP, openMenu } from './tabbar-menu';

/**
 * b-i18n-locale 语言与减少动效域（i18n 基建 spec，I18N- 域，b- 前缀）：
 *
 * - I18N-01 默认 zh-CN：html[lang]=zh-CN（app.html 静态兜底 + 启动接线同值）、
 *   「语言与辅助功能」节标签中文
 * - I18N-02 切 en（UI 管线：下拉→应用→订阅链）：节标签就地翻英 + html[lang]=en
 * - I18N-03 reload 持久化：en 落盘 → 重载后启动接线恢复 html[lang]=en，
 *   组名（SettingsCenter 挂载期 t()）随持久化 locale 翻英
 * - I18N-04 切回 zh-CN：en↔zh 双向往返，html[lang] 与标签双侧复原
 * - I18N-05 减少动效三态：on/off 显式打标 html[data-reduce-motion]，
 *   system 移除属性（CSS media 块承接=现状语义）
 * - I18N-06 en locale 设置中心 14 组 chrome 无汉字（含 `renderers`「打开方式」组——
 *   渲染器 label 族已键化，apps/web 装配层派生 label → 该组无包内中文 → 未扫组清空）
 * - I18N-07 en locale 融合菜单 + tab 管理面板 chrome 无汉字
 * - I18N-08 en locale 错误卡无汉字（本轮 i18n 化面 = 错误卡族的核心断言）
 * - I18N-09 en locale 降级卡无汉字（超大输入降级为源码视图，{mode} 显示词已键化）
 * - I18N-10 en locale 错误卡动作钮无汉字（动作钮上的渲染器 label 已键化）
 *
 * 每用例独立 context（Playwright 默认）→ localStorage 净空，I18N-01 默认态
 * 不受同文件前序用例污染；I18N-03/04 内部自建 en 前置（UI 管线复走，不依赖
 * 跨用例持久化）。
 */

/** 「语言与辅助功能」节内控件锚（zh/en 双语通用：getByLabel 走目录值） */
function languageSelect(page: Page, label: string) {
  return page.getByLabel(label);
}

async function gotoLanguageA11y(page: Page, groupLabel: string): Promise<void> {
  await gotoGroup(page, groupLabel);
  await expect(page.locator('.vv-sc-section').first()).toBeVisible();
}

// ───────────────────────── en locale chrome 面扫描器（I18N-06/07/08 共用） ─────────────────────────

/**
 * 汉字判定：Unicode 表意文字（CJK 统一表意文字 + 扩展 A + 兼容表意文字）。
 *
 * **不含**全角标点与符号（U+FF00–U+FFEF / U+3000–U+303F）：en 目录的合法文案
 * 用 '＋'（新建工作区 / 添加来源）、'…'（自定义…）、'·'（错误卡 meta 行分隔符）
 * 等符号——把它们算作「CJK」即误报。本用例守的是**中文文案残留**，不是符号集。
 */
const HAN = /[㐀-䶿一-鿿豈-﫿]/;

/**
 * 扫容器**显示面**里的汉字行（en locale 下 CJK 残留检测）。
 *
 * - 扫描面 = 容器 `innerText` 的行：不含 `<style>` 内容（样式表文本非显示面）、
 *   不含隐藏元素文本（innerText 只算渲染出的文本）。
 * - 白名单 = **元素选择器**（按 spec §8.4 口径，不做字符串黑名单——文案改字即
 *   漂移，字符串黑名单会静默失配）。实现：白名单元素先从 DOM **摘除**、读完
 *   `innerText` 再**原位复位**。
 * - 摘除而非 `display:none`：`<option>` 的 `display:none` 不影响
 *   `select.innerText`（Chromium 实测：select.innerText 恒含全部 option 文本），
 *   而白名单里恰有 option（locale 显示名）。
 *
 * **防空断言（扫描面非空）**：摘除白名单后的扫描面**无非空行**时**抛错**——
 * 「无汉字」只在扫描面确非空时才成立；扫描面退化为空（容器没渲染出来 / 文本全被
 * 白名单摘除 / innerText 取空）时必须**变红**，而不是恒绿（设计稿
 * docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md
 * §2.3「不得引入恒空/恒真断言」）。
 */
async function cjkLines(
  container: Locator,
  whitelist: string[] = [],
  label = '扫描面'
): Promise<string[]> {
  const text = await container.evaluate((node, selectors) => {
    const el = node as HTMLElement;
    const removed: { node: Element; parent: Node; next: Node | null }[] = [];
    for (const selector of selectors) {
      for (const hit of Array.from(el.querySelectorAll(selector))) {
        // 祖先已被摘除时其后代已脱链（isConnected=false）→ 跳过，避免重复摘除
        if (!hit.isConnected) continue;
        const parent = hit.parentNode;
        if (parent === null) continue;
        removed.push({ node: hit, parent, next: hit.nextSibling });
        parent.removeChild(hit);
      }
    }
    const out = el.innerText;
    // 逆序复位：后摘除者先归位，其 nextSibling 锚点此时已复位（原序还原）
    for (let i = removed.length - 1; i >= 0; i--) {
      const entry = removed[i];
      if (entry === undefined) continue;
      const anchor = entry.next !== null && entry.next.isConnected ? entry.next : null;
      entry.parent.insertBefore(entry.node, anchor);
    }
    return out;
  }, whitelist);
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    throw new Error(
      `CJK 扫描面为空（${label}）：摘除白名单 ${JSON.stringify(whitelist)} 后扫描面` +
        '文本无非空行——「无汉字」在空扫描面上恒真，须变红'
    );
  }
  return lines.filter((line) => HAN.test(line));
}

/**
 * 设置中心的**未扫组**登记（显式登记，非白名单糊弄——见域文档
 * docs/e2e/i18n-locale.md §3.2「未扫组登记」）。
 *
 * 「打开方式」组（data-gid=renderers）曾因**包内渲染器 label 族**（`'代码/文本'` /
 * `'Word 文档（简化视图）'` 等，遗留 L1）而跳过——该组下拉直接渲染这些 label，
 * en locale 下恒含汉字。渲染器 label 族键化后（`rendererLabels.ts`：内置渲染器
 * label 经目录键派生，foreign 组经既有 FOREIGN_LABEL_KEYS）该组已无包内中文 →
 * **本轮起纳入扫描面**，未扫组清空。
 */
const UNSCANNED_GROUP_IDS = new Set<string>([]);

/** 本轮扫描面：十四组逐组扫（未扫组为空）。 */
const SCANNED_GROUP_IDS = SETTINGS_GROUP_IDS.filter((id) => !UNSCANNED_GROUP_IDS.has(id));

/**
 * 设置中心各组的元素级白名单（en locale 下**故意**出现汉字的元素）：
 *
 * - `languageA11y`：`option[value="zh-CN"]` —— locale 显示名「简体中文」
 *   （en 目录 `settings.language.zhCN` 的**语言专名**，按设计保留原文：用户在
 *   语言列表里找的正是「简体中文」这个专名）。
 * - `fonts`：`select option` —— 两个字体族下拉的选项 = **字体族枚举**（族名是
 *   字体产品专名，含 CJK 的 family 名按 D8 审计数据值裁决保留原文）；
 *   `.vv-settings-preset-name` —— 网络字体预设卡的**产品名**（'霞鹜文楷
 *   LXGW WenKai'，双语并列保留原文）；
 *   `.vv-settings-font-sample` —— 字体**样张**（`FONT_SPECIMEN` = 'AaBbYyZz 0123
 *   永江流千里 0OIl1|'，apps/web/src/lib/fonts.ts:64）是字体渲染预览的**固定样本
 *   数据**（en 态同样要展示 CJK 字形效果，非翻译文案）——设计稿
 *   docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md
 *   §8.4 白名单表明列该项（样张三处落点：FontsSection.svelte:365 / :405 的槽位
 *   样张、:509 的管理列表行）。默认态不渲染（仅「自定义…」态渲染），但白名单按
 *   设计稿逐条对齐，不依赖当前态的巧合。
 */
const SETTINGS_GROUP_WHITELIST: Readonly<Record<string, readonly string[]>> = {
  languageA11y: ['option[value="zh-CN"]'],
  fonts: ['select option', '.vv-settings-preset-name', '.vv-settings-font-sample']
};

/** 融合菜单白名单：`.vv-ws-name` —— 工作区名是**数据值**（会话快照持久化，
 *  恒 zh「默认」，不随 locale 变——workspaceStore.ts 的 D8 审计裁决）。 */
const MENU_WHITELIST = ['.vv-ws-name'];

/** tab 管理面板白名单：`.vv-wspanel-gname` —— 同上（工作区名的面板侧承载）。 */
const WS_PANEL_WHITELIST = ['.vv-wspanel-gname'];

/** 切 en（UI 管线复走：设置中心「语言与辅助功能」组下拉 → 应用 → 关面板）。
 *  切完**必须重开面板**才能看到翻英的组名（组名是挂载期 t() 取值，spec E11）。 */
async function switchToEnglish(page: Page): Promise<void> {
  await openSettings(page);
  await gotoLanguageA11y(page, '语言与辅助功能');
  await languageSelect(page, '界面语言').selectOption('en');
  await applySettings(page);
  await closeSettings(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
}

/** 截断 XML（根元素未闭合）：sanitizeSvg 的 DOMParser 解析得 parsererror →
 *  抛错 → dispatcher 级错误卡（标题 + detail + meta + 动作钮三支）。 */
function makeBrokenSvgBytes(): Uint8Array {
  const head = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">\n');
  const out = new Uint8Array(256);
  out.set(head);
  out.fill(0x78, head.length); // 'x'
  return out;
}

/**
 * 页内构造超大 .html（>MARKUP_MAX_BYTES=20MB）→ html 渲染器降级为源码视图 +
 * 降级卡（I18N-09 载体）。
 *
 * 页内构造而非经 evaluate 传字节：20MB 的数组序列化过桥极慢（openDirBytes 的
 * `Array.from(bytes)` 路径）。内容按行结构化（每 40 字节一行）——降级源码面走
 * code 渲染器的懒高亮路径，单行长文本对该路径不友好（既有 degrade e2e 同用行
 * 结构化语料）。
 */
async function openBigHtml(page: Page, name: string): Promise<void> {
  await page.evaluate((n) => {
    const size = 21 * 1024 * 1024; // > MARKUP_MAX_BYTES（20MB）
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i += 40) bytes.fill(0x61, i, Math.min(i + 39, size));
    for (let i = 39; i < size; i += 40) bytes[i] = 0x0a;
    const f = new File([bytes], n, { type: 'text/html' });
    Object.defineProperty(f, 'webkitRelativePath', { value: `i18n/${n}` });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([f]);
  }, name);
}

test.describe('b-i18n-locale 语言与减少动效', () => {
  test('I18N-01 · 默认 zh-CN：html[lang]=zh-CN + 节标签中文', async ({ page }) => {
    await waitAppMounted(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');

    await openSettings(page);
    await gotoLanguageA11y(page, '语言与辅助功能');
    await expect(languageSelect(page, '界面语言')).toBeVisible();
    await expect(languageSelect(page, '减少动效')).toBeVisible();
    // 默认值：locale zh-CN / reduceMotion system（DEFAULTS 口径）
    await expect(languageSelect(page, '界面语言')).toHaveValue('zh-CN');
    await expect(languageSelect(page, '减少动效')).toHaveValue('system');
  });

  test('I18N-02 · 切 en（UI 管线）：节标签就地翻英 + html[lang]=en', async ({ page }) => {
    await waitAppMounted(page);
    await openSettings(page);
    await gotoLanguageA11y(page, '语言与辅助功能');

    await languageSelect(page, '界面语言').selectOption('en');
    await applySettings(page);

    // 响应式 t()（$state locale 镜像）：同面板内标签即时翻英
    await expect(languageSelect(page, 'Interface language')).toBeVisible();
    await expect(languageSelect(page, 'Reduce motion')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('I18N-03 · reload 持久化 en：启动接线恢复 html[lang] + 组名翻英', async ({ page }) => {
    await waitAppMounted(page);
    await openSettings(page);
    await gotoLanguageA11y(page, '语言与辅助功能');
    await languageSelect(page, '界面语言').selectOption('en');
    await applySettings(page);
    await closeSettings(page);

    await page.reload();
    // 装置口径（修复轮 M-6）：与全 spec 一致走 waitAppMounted（注入钩子就绪 +
    // tabbar 可见）显式等水合，不靠后序 toHaveAttribute 的自动重试隐式兜
    await waitAppMounted(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // 设置中心挂载期 t()（groups 注册表 init 取当下 locale）随持久化 en 翻英
    await openSettings(page);
    await gotoLanguageA11y(page, 'Language & accessibility');
    await expect(languageSelect(page, 'Interface language')).toHaveValue('en');
  });

  test('I18N-04 · 切回 zh-CN：en↔zh 双向往返复原', async ({ page }) => {
    await waitAppMounted(page);
    await openSettings(page);
    await gotoLanguageA11y(page, '语言与辅助功能');
    await languageSelect(page, '界面语言').selectOption('en');
    await applySettings(page);
    await closeSettings(page);

    // 重开（en 态导航）→ 切回 zh-CN
    await openSettings(page);
    await gotoLanguageA11y(page, 'Language & accessibility');
    await languageSelect(page, 'Interface language').selectOption('zh-CN');
    await applySettings(page);
    await expect(languageSelect(page, '界面语言')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');

    // 再开：组名复原中文（挂载期 t() 随当前 locale）
    await closeSettings(page);
    await openSettings(page);
    await gotoLanguageA11y(page, '语言与辅助功能');
    await expect(languageSelect(page, '界面语言')).toHaveValue('zh-CN');
  });

  test('I18N-05 · 减少动效三态：on/off 显式打标 + system 属性移除', async ({ page }) => {
    await waitAppMounted(page);
    await openSettings(page);
    await gotoLanguageA11y(page, '语言与辅助功能');

    const html = page.locator('html');

    await languageSelect(page, '减少动效').selectOption('on');
    await applySettings(page);
    await expect(html).toHaveAttribute('data-reduce-motion', 'on');

    await languageSelect(page, '减少动效').selectOption('off');
    await applySettings(page);
    await expect(html).toHaveAttribute('data-reduce-motion', 'off');

    // 跟随系统：属性移除（CSS @media prefers-reduced-motion 块承接）
    await languageSelect(page, '减少动效').selectOption('system');
    await applySettings(page);
    expect(await html.getAttribute('data-reduce-motion')).toBeNull();
  });

  // ─────────────────── en locale chrome 面（I18N-06/07/08） ───────────────────

  test('I18N-06 · en locale 设置中心 14 组 chrome 无汉字（含「打开方式」组——渲染器 label 族已键化）', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 扫描面口径：十四组逐组扫（组序期望清单 = 产品的 data-gid 序列，见
    // ./settings-groups；新增组必红——期望清单需人工同步）
    expect(SCANNED_GROUP_IDS).toHaveLength(14);
    expect(UNSCANNED_GROUP_IDS.has('renderers')).toBe(false);

    // 组名是挂载期 t() 取值 → 切 en 后**重开面板**组名才翻英（spec E11）
    await openSettings(page);
    for (const gid of SCANNED_GROUP_IDS) {
      const nav = page.locator(`.vv-sc-navitem[data-gid="${gid}"]`);
      await nav.click();
      await expect(nav).toHaveAttribute('aria-current', 'true');
      const section = page.locator('.vv-sc-section').first();
      await expect(section).toBeVisible();
      const hits = await cjkLines(
        section,
        [...(SETTINGS_GROUP_WHITELIST[gid] ?? [])],
        `设置中心组 ${gid}`
      );
      expect(hits, `设置中心组 ${gid} 的节内容含汉字`).toEqual([]);
    }

    // 「打开方式」组的正断言（防空断言）：该组扫描面非空且候选渲染器 label 取
    // en 目录值——内置渲染器 label 族键化前此处是包内中文字面量（恒含汉字）
    const renderersNav = page.locator('.vv-sc-navitem[data-gid="renderers"]');
    await renderersNav.click();
    await expect(renderersNav).toHaveAttribute('aria-current', 'true');
    const renderersSection = page.locator('.vv-sc-section').first();
    await expect(renderersSection).toBeVisible();
    await expect(
      renderersSection.locator('option').filter({ hasText: 'Word document (simplified view)' })
    ).toHaveCount(1);
  });

  test('I18N-07 · en locale 融合菜单 + tab 管理面板 chrome 无汉字', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 融合菜单首层
    await openMenu(page);
    const pop = page.locator(MENU_POP);
    await expect(pop).toBeVisible();
    expect(await cjkLines(pop, MENU_WHITELIST, '融合菜单首层'), '融合菜单首层含汉字').toEqual([]);

    // 三个就地手风琴子菜单（工作区 / 打开 / 主题）逐一展开后各扫一遍
    // （就地手风琴：同刻至多一个展开，展开下一个即收起上一个）
    for (const sub of ['Workspace', 'Open', 'Theme']) {
      const row = pop.getByRole('button', { name: sub, exact: true });
      await row.click();
      await expect(row).toHaveAttribute('aria-expanded', 'true');
      expect(
        await cjkLines(pop, MENU_WHITELIST, `融合菜单「${sub}」子菜单`),
        `融合菜单「${sub}」子菜单含汉字`
      ).toEqual([]);
    }
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);

    // tab 管理面板（Alt+W）
    await page.keyboard.press('Alt+KeyW');
    const panel = page.locator('.vv-wspanel');
    await expect(panel).toBeVisible();
    expect(
      await cjkLines(panel, WS_PANEL_WHITELIST, 'tab 管理面板'),
      'tab 管理面板含汉字'
    ).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  });

  test('I18N-08 · en locale 错误卡无汉字（标题/detail/meta/动作钮全项）', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 失败渲染载体：截断 SVG → sanitizeSvg 解析失败 → dispatcher 级错误卡
    // （标题 + detail + meta 行 + 动作钮三支：本轮 i18n 化面 = 错误卡族）
    await openDirBytes(page, 'i18n', 'broken.svg', makeBrokenSvgBytes());
    await openFile(page, 'broken.svg');

    const card = page.locator('.vv-error-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    // 标题非空（防空断言：卡片在场但标题空 → 扫描面为空即恒绿）
    await expect(card.locator('.vv-error-title')).not.toBeEmpty();
    expect(await cjkLines(card, [], '错误卡'), '错误卡含汉字').toEqual([]);
  });

  test('I18N-09 · en locale 降级卡无汉字（超大输入降级卡的视图标签已键化）', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 超大 .html（>MARKUP_MAX_BYTES=20MB）→ html 渲染器跳过净化管线、降级为源码
    // 视图 + 降级卡。降级卡 detail 句式里的 {mode} = 降级视图标签——包内只传稳定
    // 标识（'source'），显示词按 locale 派生（此前 en 下混排成「源码」）。
    await openBigHtml(page, 'big.html');
    await openFile(page, 'big.html');

    const card = page.locator('.vv-error-card.vv-oversize-card');
    await expect(card).toBeVisible({ timeout: 60_000 });
    await expect(card.locator('.vv-error-title')).not.toBeEmpty();
    expect(await cjkLines(card, [], '降级卡'), '降级卡含汉字').toEqual([]);
    // 正断言：{mode} 代入的是英文显示词（负断言防「扫描面为空即恒绿」）
    await expect(card.locator('.vv-error-detail')).toContainText('degraded to source view');
  });

  test('I18N-10 · en locale 错误卡动作钮无汉字（渲染器 label 族已键化）', async ({ page }) => {
    // 断外网（仅放行预览服务器）：.docx 的默认所有者（file-viewer 桥接的
    // foreign-word）取不到 CDN 资产 → 渲染失败 → dispatcher 级错误卡；同扩展名
    // 的候选渲染器（core docx）以「以 <渲染器 label> 打开」动作钮上屏——该 label
    // 此前是包内中文字面量（en 下混排成「Open as Word 文档（简化视图）」）。
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith('http://127.0.0.1:4173')) return route.continue();
      return route.abort();
    });
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 伪 ZIP 头（.docx 扩展名 → 选路到 foreign-word；内容必然渲染失败）
    await openDirBytes(page, 'i18n', 'broken.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]));
    await openFile(page, 'broken.docx');

    const card = page.locator('.vv-error-card');
    await expect(card).toBeVisible({ timeout: 60_000 });
    await expect(card.locator('.vv-error-title')).not.toBeEmpty();
    // 动作钮在卡内（渲染器 label 族的暴露面）——正断言防「扫描面为空即恒绿」：
    // 候选渲染器（core docx）的 label 此前是包内中文字面量（en 下混排成
    // 「Open as Word 文档（简化视图）」），现取 en 目录值
    await expect(card.locator('.vv-error-action').filter({ hasText: 'Open as' }).first()).toHaveText(
      'Open as Word document (simplified view)'
    );
    expect(await cjkLines(card, [], '错误卡动作钮'), '错误卡动作钮含汉字').toEqual([]);
  });
});
