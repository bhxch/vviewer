import { test, expect, type Page, type Route } from '@playwright/test';
import {
  PIXEL_PNG_B64,
  injectDir,
  openTreeFile,
  type TextFileSpec
} from './b-markdown-html-docs-helpers';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { tabNamed } from './helpers';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';

/**
 * b-markdown-links-media — spec D（markdown 外链媒体三档放行 + 相对链接站内导航）e2e 锚批：
 * - MDX- 外链媒体域（spec §4 ①②）：
 *   MDX-01 默认 manual 档占位与防线（外域请求 0 判据 + 占位形态元素级断言，五类向量
 *   同观察窗承防——元素级剥除矩阵由 sanitizeHtml/markdownSanitize 单测承接，e2e 不重复落笔）
 *   MDX-02 点击「加载图片」放行（防线时序判据：放行前零/放行后恰 1 条外域请求）
 *   MDX-03 blocked/auto 档与白名单优先（每档独立 test，设置中心 Markdown 组 UI 管线
 *   应用后重开文件重渲染——设置变更不回溯重渲已打开文档）
 * - MDL- 相对链接域（spec §4 ③④）：装置按计划评审 ② 修正——链接须从子目录文件出发
 *   才能命中（根文件 ../ 弹空越根返回 null），injectDir 子路径经 localFiles store
 *   rel 剥根建树（core localFiles.ts:27-38 实查）
 *   MDL-01 同目录/上级/hash 形态新 tab 打开（hash 跨文件 fragment 丢弃不定位，§6 落定 4）
 *   MDL-02 缺失目标状态栏提示（期望串含完整解析路径 sub/missing.md——opener 不取
 *   basename，T5 Interfaces 锁口径；计划评审二轮 ①）
 *   MDL-03 不接管面：外域/页内锚无 data-vv-rel-link（分类面断言，不实点外域防导航离场）
 *   MDL-04 wikilink 升级可点（[[b]] 裸名经 .md 变体探测命中 b.md）
 *   MDL-05 跨 store 同名路径不接管（钉构造性形态：resolver/opener 双侧恒绑 source.store）
 *   MDL-06 外链 <a> 真实点击原生导航（无接管代币/无 target/rel 注入、同 tab 离场——
 *   M-B6「web 真实点击」补锚，mock 域零出网；直接断言 = URL 变更 + 落地文本，
 *   无弹窗由 URL 变更反证、无 missing 提示为离场的结构性推论不设独立断言）
 */

/** 外域请求收集器（t-md BUG-40 同款 inline 形态：request 事件发起即触发，不依赖响应） */
function trackExternal(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('external.example')) urls.push(req.url());
  });
  return urls;
}

const V = 'http://external.example.com';

/** MDX-01 装置内容：外域 img + 五类等价向量（t-md BUG-40 content 同款语料形态） */
function vectorsContent(): string {
  return [
    `<img alt="plain" src="${V}/pic.png">`,
    '',
    `<video controls poster="${V}/poster.jpg"></video>`,
    '',
    `<svg><image href="${V}/svg-img.png"></image><image xlink:href="${V}/svg-xlink.png"></image></svg>`,
    '',
    `<div style="background:url(${V}/bg.png)">行内样式 url 外联</div>`,
    '',
    `<table background="${V}/tbg.png"><tr><td>表格背景外联</td></tr></table>`,
    '',
    `<p><input type="image" src="${V}/input.png" alt="input 外联"></p>`,
    ''
  ].join('\n');
}

/** 设置中心「Markdown」组：外链图片档位切换（UI 管线应用后落盘） */
async function setExternalImages(page: Page, policy: 'blocked' | 'manual' | 'auto'): Promise<void> {
  await openSettings(page);
  await gotoGroup(page, 'Markdown');
  await page.getByLabel('外链图片加载策略').selectOption(policy);
  await applySettings(page);
  await closeSettings(page);
}

/** 设置中心「Markdown」组：blocked 档 + 域名白名单逐条添加（chip 列表） */
async function setBlockedWithAllowlist(page: Page, domains: string[]): Promise<void> {
  await openSettings(page);
  await gotoGroup(page, 'Markdown');
  await page.getByLabel('外链图片加载策略').selectOption('blocked');
  const input = page.getByLabel('白名单域名输入');
  for (const d of domains) {
    await input.fill(d);
    await page.locator('form.vv-settings-add').getByRole('button', { name: '添加' }).click();
  }
  await applySettings(page);
  await closeSettings(page);
}

/** 树内子目录文件打开：目录行展开（TreeNodeRow 默认折叠）→ 文件行点击 */
async function openNestedTreeFile(page: Page, dir: string, name: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: dir }).first().click();
  await page.locator('.vv-tree-row', { hasText: name }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

/**
 * 目录注入（虚拟根目录名可传）：`__vvOpenDirImpl` 本地管线，与 helpers 的 injectDir
 * 同款（同一注入通道），两处差别：
 * 1. 根目录名可传——`injectDir` 固定 `bmd/`，而 MDL-05 需要**两个 store**：
 *    core `localFiles.ts:42` 的 store id = `localfiles:${prefix}`，前缀不同即不同
 *    store（`openDirectoryViaInput` 取 `webkitRelativePath` 首段作 label）。
 * 2. **不 page.goto**——`injectDir` 每次调用都重载页面，重载会把已注入的 store
 *    洗掉（页面态重建），故同页第二份目录走本 helper。
 *
 * 根目录名**不带尾斜杠**（拼接形如 `storeB/same.md`）：多一个斜杠会让 store 内路径
 * 变成 `/same.md`（剥根后剩前导斜杠，core `localFiles.ts:27`），两个 store 的同名
 * 路径就不再「同名」——本域要钉的正是同名路径。
 */
async function injectDirWithPrefix(page: Page, rootName: string, files: TextFileSpec[]): Promise<void> {
  const payloads = files.map((f) => ({
    name: f.name,
    type: f.type ?? (f.name.endsWith('.md') ? 'text/markdown' : 'text/html'),
    b64: f.b64 ?? Buffer.from(f.content, 'utf-8').toString('base64')
  }));
  await page.evaluate(
    ({ root: r, ps }) => {
      const list = ps.map(({ name, type, b64 }) => {
        const f = new File([Uint8Array.from(atob(b64!), (c) => c.charCodeAt(0))], name, { type });
        // webkitRelativePath 是原型上仅 getter 的访问器，defineProperty 写自有属性遮蔽（与真实 input 一致）
        Object.defineProperty(f, 'webkitRelativePath', { value: `${r}/${name}` });
        return f;
      });
      (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(list);
    },
    { root: rootName, ps: payloads }
  );
}

test.describe('b-markdown-links-media 外链媒体域（MDX）', () => {
  test('MDX-01 默认 manual 档：外域请求 0（观察窗判据）+ 占位构建元素级断言（含五类向量同窗防线）', async ({
    page
  }) => {
    const external = trackExternal(page); // 监听先于注入装载（t-md BUG-40 同款时序）
    await injectDir(page, [{ name: 'mdx01-vectors.md', content: vectorsContent() }]);
    await openTreeFile(page, 'mdx01-vectors.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1_500); // 网络观察窗：覆盖属性加载触发的外域请求
    expect(external).toEqual([]); // manual 档下 DOM 无 src 即不发请求（BUG-17 防线真实维持）

    // 占位形态元素级断言（enrich buildExternalMediaPlaceholders 产出面）
    const img = md.locator('img[alt="plain"]');
    await expect(img).not.toHaveAttribute('src'); // DOM 无 src=不发请求的 DOM 判据
    await expect(img).toHaveAttribute('data-vv-external-src', `${V}/pic.png`); // 原值迁移
    await expect(img).toHaveAttribute('data-vv-blocked-external', '1');
    await expect(img).toHaveAttribute('title', '已拦截外部图片：external.example.com');
    const wrap = md.locator('.md-ext-media');
    await expect(wrap).toBeVisible();
    const btn = md.locator('.md-ext-media-load');
    await expect(btn).toHaveCount(1);
    await expect(btn).toHaveText('加载图片');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MDX-02 点击「加载图片」放行：route fulfill + 外域请求恰 1 条（放行前零/放行后一的防线时序）', async ({
    page
  }) => {
    await page.route('**external.example.com**/pic.png', (route: Route) =>
      route.fulfill({
        status: 200,
        headers: { 'content-type': 'image/png' },
        body: Buffer.from(PIXEL_PNG_B64, 'base64')
      })
    );
    const external = trackExternal(page);
    await injectDir(page, [{ name: 'mdx02-load.md', content: `![外域图](${V}/pic.png)` }]);
    await openTreeFile(page, 'mdx02-load.md');
    const md = page.locator('.vv-markdown');
    await expect(md.locator('.md-ext-media-load')).toBeVisible({ timeout: 20_000 });
    expect(external).toEqual([]); // 放行前零请求
    await md.locator('.md-ext-media-load').click();

    // 放行后：src 回填 → 恰 1 条外域请求（防线下界；双击防抖+解包后无第二来源）
    await expect(md.locator('img')).toHaveAttribute('src', `${V}/pic.png`);
    await expect(md.locator('img')).toBeVisible(); // wrapper 解包后 img 不再 CSS 隐藏
    await expect(md.locator('.md-ext-media')).toHaveCount(0); // 解包
    await expect(md.locator('img')).not.toHaveAttribute('data-vv-external-src');
    await expect(md.locator('img')).not.toHaveAttribute('data-vv-blocked-external');
    await expect
      .poll(() => external.length, { timeout: 10_000 })
      .toBe(1);
  });

  test('MDX-03① blocked 档：占位仍在（无按钮）+ 零请求（applySettings 后重开文件重渲染）', async ({
    page
  }) => {
    await injectDir(page, [{ name: 'mdx03-blocked.md', content: `![外域图](${V}/pic.png)` }]);
    await setExternalImages(page, 'blocked');
    const external = trackExternal(page);
    await openTreeFile(page, 'mdx03-blocked.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1_500);
    expect(external).toEqual([]);
    const img = md.locator('img');
    await expect(img).not.toHaveAttribute('src');
    await expect(img).toHaveAttribute('data-vv-blocked-external', '1'); // BLOCKED_EXTERNAL_CSS 虚线占位形态
    await expect(img).toBeVisible();
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
  });

  test('MDX-03② blocked + 白名单：命中域名 src 在场直接可见（白名单优先于档位，route fulfill）', async ({
    page
  }) => {
    await page.route('**external.example.com**/pic.png', (route: Route) =>
      route.fulfill({
        status: 200,
        headers: { 'content-type': 'image/png' },
        body: Buffer.from(PIXEL_PNG_B64, 'base64')
      })
    );
    await injectDir(page, [{ name: 'mdx03-allow.md', content: `![外域图](${V}/pic.png)` }]);
    await setBlockedWithAllowlist(page, ['external.example.com']);
    await openTreeFile(page, 'mdx03-allow.md');
    const md = page.locator('.vv-markdown');
    const img = md.locator('img');
    await expect(img).toHaveAttribute('src', `${V}/pic.png`);
    await expect(img).toBeVisible(); // 直接加载（无占位无确认）
    await expect(img).not.toHaveAttribute('data-vv-blocked-external');
    await expect(img).not.toHaveAttribute('data-vv-external-src');
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
  });

  test('MDX-03③ auto 档：src 在场零按钮零占位（钩子 IMG 分支直接放行）', async ({
    page
  }) => {
    await injectDir(page, [{ name: 'mdx03-auto.md', content: `![外域图](${V}/pic.png)` }]);
    await setExternalImages(page, 'auto');
    await openTreeFile(page, 'mdx03-auto.md');
    const md = page.locator('.vv-markdown');
    const img = md.locator('img');
    await expect(img).toHaveAttribute('src', `${V}/pic.png`);
    await expect(img).not.toHaveAttribute('data-vv-blocked-external');
    await expect(img).not.toHaveAttribute('data-vv-external-src');
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
  });
});

test.describe('b-markdown-links-media 相对链接域（MDL）', () => {
  /** MDL 装置（计划评审 ② 修正形态）：自子目录文件出发——根文件 ../ 弹空越根
   * 返回 null（markdownImages.ts:27-29），链接须命中须从 sub/a.md 出发；
   * 第四链接 [x](./missing.md) 供 MDL-02 缺失用例（missing.md 不注入）；
   * 外域/页内锚两链接供 MDL-03 不接管面分类断言。 */
  const INDEX_MD = [
    '# 目录页 a',
    '',
    '[b](./b.md) · [up](../sub/b.md) · [c](c.md#frag) · [x](./missing.md)',
    '',
    '[外域](https://example.org/page) · [锚](#目录页-a)',
    ''
  ].join('\n');
  const B_MD = '# 页面 b\n\n这是 b 的正文内容锚。\n';
  const C_MD = '# 页面 c\n\nc 的正文内容。\n';
  /** MDL-05 装置语料：store A 的源文件（正文一个指向 ./same.md 的相对链接） */
  const A_MD = '# 源页 a\n\n[same](./same.md)\n';
  /** MDL-05 装置语料：store B 的同名文件（内容作「串 store」判据的锚文本） */
  const SAME_MD = '# 同名文件\n\n这是 store B 的同名文件\n';

  async function injectIndex(page: Page): Promise<void> {
    await injectDir(page, [
      { name: 'sub/a.md', content: INDEX_MD },
      { name: 'sub/b.md', content: B_MD },
      { name: 'sub/c.md', content: C_MD }
    ]);
    await openNestedTreeFile(page, 'sub', 'a.md');
  }

  test('MDL-01 同目录/上级/hash 形态：站内导航新 tab 打开且渲染目标内容', async ({ page }) => {
    await injectIndex(page);
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    // 注入装置自开目录 tab（addDirStoreTab）：计数断言取打开前基线做相对比较
    const tabsBefore = await page.locator('.vv-tab').count();

    // [b](./b.md) → sub/b.md：新 tab 激活且渲染 b.md 内容（addTab 恒新建语义）
    await md.getByRole('link', { name: 'b', exact: true }).click();
    await expect(tabNamed(page, 'b.md')).toBeVisible();
    await expect(page.locator('.vv-tab')).toHaveCount(tabsBefore + 1);
    await expect(page.locator('.vv-markdown')).toContainText('这是 b 的正文内容锚');

    // [up](../sub/b.md) → ../ 弹回根再入 sub = sub/b.md：切回 a.md 后点击，新 tab 内容同为 b.md
    await tabNamed(page, 'sub/a.md').click();
    await md.getByRole('link', { name: 'up', exact: true }).click();
    await expect(page.locator('.vv-tab')).toHaveCount(tabsBefore + 2);
    await expect(page.locator('.vv-tab.active', { hasText: 'b.md' })).toBeVisible();
    await expect(page.locator('.vv-markdown')).toContainText('这是 b 的正文内容锚');

    // [c](c.md#frag) → sub/c.md（hash 丢弃）：打开即成（跨文件 fragment hash 不定位，
    // §6 落定 4——无锚滚动行为断言，记档不硬断）
    await tabNamed(page, 'sub/a.md').click();
    await md.getByRole('link', { name: 'c', exact: true }).click();
    await expect(page.locator('.vv-tab.active', { hasText: 'c.md' })).toBeVisible();
    await expect(page.locator('.vv-tab')).toHaveCount(tabsBefore + 3);
    await expect(page.locator('.vv-markdown')).toContainText('c 的正文内容');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MDL-02 缺失目标：状态栏提示含完整解析路径 sub/missing.md（opener 不取 basename）', async ({
    page
  }) => {
    await injectIndex(page);
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    const tabsBefore = await page.locator('.vv-tab').count();
    await md.getByRole('link', { name: 'x', exact: true }).click();
    await expect(page.locator('.vv-statusbar')).toContainText('目标不存在：sub/missing.md');
    // 缺失目标不开新 tab（仅提示）
    await expect(page.locator('.vv-tab')).toHaveCount(tabsBefore);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MDL-03 不接管面：外域/页内锚无 data-vv-rel-link（分类面断言，不实点外域防导航离场）', async ({
    page
  }) => {
    await injectIndex(page);
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    // 相对链接已接管（分类命中：b/up/c/missing 四相对链接）
    await expect(md.locator('a[data-vv-rel-link]')).toHaveCount(4);
    // 外域与页内锚不接管（isRelativeLinkHref 分类不命中——spec §3.2；反向选择器
    // 断言避并 heading 自产 a.anchor 同前缀干扰）
    const externalA = md.locator('a[href="https://example.org/page"]');
    await expect(externalA).toBeVisible();
    await expect(externalA).not.toHaveAttribute('data-vv-rel-link');
    await expect(md.locator('a[href^="#"][data-vv-rel-link]')).toHaveCount(0);
  });

  test('MDL-04 wikilink 升级可点：[[b]] 裸名经 .md 变体探测打开 b.md（升级后 a.md-wikilink 保 raw 文本）', async ({
    page
  }) => {
    await injectDir(page, [
      { name: 'wiki.md', content: '正文含 [[b]] 与 [[b|别名]] 两个跨文件 wikilink。\n' },
      { name: 'b.md', content: B_MD }
    ]);
    await openTreeFile(page, 'wiki.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    // 死链 span 升级为 a.md-wikilink（textContent=raw 维持、data-wikilink-path 恒写）
    await expect(md.locator('span.md-wikilink-dead')).toHaveCount(0);
    const wikis = md.locator('a.md-wikilink');
    await expect(wikis).toHaveCount(2);
    await expect(wikis.nth(0)).toHaveText('[[b]]');
    await expect(wikis.nth(1)).toHaveText('[[b|别名]]');
    await expect(wikis.nth(0)).toHaveAttribute('data-wikilink-path', 'b');
    // 点击裸名 wikilink → .md 变体探测命中 b.md → 新 tab 打开
    await wikis.nth(0).click();
    await expect(tabNamed(page, 'b.md')).toBeVisible();
    await expect(page.locator('.vv-markdown')).toContainText('这是 b 的正文内容锚');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  /**
   * MDL-05 跨 store 同名路径不接管（spec M8：钉**构造性形态**——resolver 与 opener
   * 双侧都恒绑 `source.store`）：
   * - store A（虚拟根 `bmd`）只含 `a.md`（正文 `[same](./same.md)`）——**源 store 缺
   *   `same.md`**；
   * - store B（虚拟根 `storeB`）含同名 `same.md`（正文「这是 store B 的同名文件」）。
   *   两次注入建两个 store（core `localFiles.ts:42` store id = `localfiles:${prefix}`，
   *   虚拟根不同即不同 store）。
   *
   * 三点勘察结论（写进注释防后来者误读 `RelativeLinkTarget.storeId`）：
   * 1. 「不接管」当前由「resolver / opener 双侧都绑 `source.store`」保证，**不是**由
   *    `RelativeLinkTarget.storeId` 保证——opener（`apps/web/src/lib/viewer.ts:379-384`）
   *    **完全不读** `target.storeId`（它是**装饰字段**）。将来若引入跨 store 解析，会
   *    **静默把别的 store 的路径开到源 store**。
   * 2. 本场景的前提是**源 store 缺该文件**；若 A、B 都有 `same.md`，行为是就近打开
   *    A 的同名文件（不是 missing）——那种装置会绿但测的不是本条。
   * 3. missing 文案取 `target.path ?? href`；解析失败（越根 / 纯锚）时退化为原始
   *    href。本例为正常解析路径（`a.md` + `./same.md` → `same.md`）。
   */
  test('MDL-05 跨 store 同名路径不接管：源 store 缺该文件 → missing 提示（另一 store 的同名文件不被接管）', async ({
    page
  }) => {
    // 装置：store A（虚拟根 bmd）只含 a.md；store B（虚拟根 storeB）含同名 same.md
    await injectDir(page, [{ name: 'a.md', content: A_MD }]);
    await injectDirWithPrefix(page, 'storeB', [{ name: 'same.md', content: SAME_MD }]);
    // 装置有效性（否则「未被接管」是恒真断言——第二份注入没生效时本用例会假绿）：
    // store B 的**根级**恰有一个条目 same.md。根级条目的树行名即其 store 内路径
    // （localFiles store 的根级条目 path === name）——故此处钉的正是「同名路径
    // same.md」：路径不同（如多一个前导斜杠）时跨 store 解析根本命中不了，
    // 本用例会退化成测不到接管的空断言。
    const storeBGroup = page
      .locator('.vv-tree-src', { hasText: 'storeB' })
      .locator('xpath=following-sibling::ul[1]');
    await expect(storeBGroup.locator('.vv-tree-row')).toHaveCount(1);
    await expect(storeBGroup.locator('.vv-tree-row')).toHaveText('same.md');

    await openTreeFile(page, 'a.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    const tabsBefore = await page.locator('.vv-tab').count();

    await md.getByRole('link', { name: 'same', exact: true }).click();
    // 解析恒绑源 store → 源 store 缺 same.md → missing 提示（不跨 store 接管）
    await expect(page.locator('.vv-statusbar')).toContainText('目标不存在：same.md');
    await expect(page.locator('.vv-tab')).toHaveCount(tabsBefore); // 缺失目标不开新 tab
    await expect(tabNamed(page, 'same.md')).toHaveCount(0);
    // 防串 store 的硬判据：store B 的同名文件内容一个字符都不许出现在页面上
    await expect(page.locator('body')).not.toContainText('这是 store B 的同名文件');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  /**
   * MDL-06（M-B6 补锚）外链 `<a>` 真实点击的导航语义：isRelativeLinkHref 分类
   * 不命中（relativeLinks.ts:46-50——任意 scheme 不接管）→ **不绑接管监听、不加
   * target/rel**（sanitize 与 markdown 引擎都不改写外链 a 的属性，全仓无
   * target=_blank 注入点——「web 真实点击」此前只有 MDL-03 的分类面断言，本条
   * 补点击后的真实导航：原生同 tab 导航照常发生 = 不接管（直接断言 = page.url()
   * 变更 + 落地文本；「无弹窗」由 URL 变更反证——popup 形态本页 URL 不变；
   * 「无 missing 提示」不设独立断言：该提示只在接管面产生，导航离场后状态栏
   * 不可达，属结构性推论）。链接指向 mock 域（links.mock）经 page.route fulfill 兑现，
   * 零真实出网；点击后应用页面被导航替换属本条**有意**的终态（导航语义本身
   * 就是断言对象），故本条放在用例末尾、导航后不再回应用做断言。
   */
  test('MDL-06 外链 <a> 真实点击原生导航：无接管代币/无 target/rel 注入、同 tab 导航离场（URL 变更反证无弹窗接管；missing 提示通道随离场不可达）', async ({
    page
  }) => {
    const mdText = [
      '# 外链点击探针',
      '',
      '[站内](./b.md) · [外域](https://links.mock/ext-page)',
      ''
    ].join('\n');
    await injectDir(page, [
      { name: 'ext/ext.md', content: mdText },
      { name: 'ext/b.md', content: B_MD }
    ]);
    // mock 兑现体在 goto 前注册（route 跨导航持续生效；links.mock 为不可解析
    // 保留域名——未被 route 拦到即真实 DNS 失败，弹窗/导航断言会如实红）
    await page.route('https://links.mock/**', (route: Route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!DOCTYPE html><html><body><h1 id="vv-ext-landing">EXT-LANDING-23</h1></body></html>'
      })
    );
    await openNestedTreeFile(page, 'ext', 'ext.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });

    // 正先：同文档相对链接已接管（data-vv-rel-link 代币在场——MDL-01 同判据）
    const relA = md.locator('a[href="./b.md"]');
    await expect(relA).toHaveAttribute('data-vv-rel-link', '');
    // 外链分类面：无接管代币；且**无 target/rel 注入**（产品语义=原生导航语义
    // 维持——全仓无 target=_blank 注入点，sanitize/markdown 引擎不改写外链属性）
    const extA = md.locator('a[href="https://links.mock/ext-page"]');
    await expect(extA).toHaveCount(1);
    await expect(extA).not.toHaveAttribute('data-vv-rel-link');
    await expect(extA).not.toHaveAttribute('target');
    await expect(extA).not.toHaveAttribute('rel');

    // 真实点击：同 tab 导航离场（直接断言 = page.url() 变为外链 URL + 落地文本；
    // 无弹窗由 URL 变更反证——target=_blank 时 URL 不变、popup 另开；missing 提示
    // 不设独立断言：接管面才产生，导航离场即结构性不可达）
    await Promise.all([page.waitForURL('https://links.mock/ext-page'), extA.click()]);
    expect(page.url()).toBe('https://links.mock/ext-page');
    // mock 兑现体可达（导航真实完成，非中断在途）：落地页判别文本在
    await expect(page.locator('#vv-ext-landing')).toHaveText('EXT-LANDING-23');
  });
});
