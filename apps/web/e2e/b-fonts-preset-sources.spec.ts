import { expect, test, type Locator, type Page } from '@playwright/test';
import { WOFF2_B64 } from './font-fixture';
import { gotoGroup, openSettings } from './settings-center';

/**
 * b-fonts-preset-sources 字体预设源矩阵（npmmirror 中文源一键添加 / 403 失败形态的
 * 自然语义 / 源矩阵契约 / LXGW URL 形态 / unpkg URL 形态 / single 失败面 / css 重启
 * 恢复 / family 键遮蔽 / 多族到达序）
 *
 * 编号段：**FNT-（续 12）**——rg 核对：e2e 目录内 FNT- 段已占至 FNT-11，且 FNT-01..11
 * 全部落在 `b-fonts-deep.spec.ts`（FNT-01 在 :95 … FNT-11 在 :601-624；`b-fonts.spec.ts`
 * 的「预设字体」describe 覆盖 jsdelivr 源但标题不带 FNT- 编号）。本域接续 12，不另起前缀。
 *
 * 逐条场景清单：
 * - FNT-12 预设 npmmirror 源一键添加（css 型中文条目 Noto Sans SC）：link href 精确为
 *   npmmirror files 通道 URL、记录 sourceLabel=npmmirror、管理列表标「在线字体」、
 *   `document.fonts` 中出现 family 'Noto Sans SC' 的 @font-face（css 注册生效 ⇔ 样式表
 *   被成功解析应用）、**D-4**：行状态徽标「已载入」+ 记录 loadState=ready、
 *   **T-FN12/D2**：列表条目显示来源标签 npmmirror（数据原样，2026-12-22 起由
 *   「现状锚（不含来源）」翻转为正断言）。
 * - FNT-13 预设 npmmirror 源 403（白名单/权限失败形态）：添加**仍成功**（css 通道无
 *   装载验证面）、link 在位、零 FontFace 注册（样式表未生效）、记录落库、预设行「已添加」
 *   标注 + 三源按钮 disabled（同族第二源不可共存）、**D-4**：行状态徽标「载入失败」+
 *   记录 loadState=error（失败可见，但**仍不阻塞添加**——用户裁决 1）。
 * - FNT-14 预设源矩阵契约：css 型条目恰 3 源（jsdelivr/unpkg/npmmirror）、single 型
 *   条目恰 2 源（西文不设中文源）；css 型行带「在线字体」标注、single 型行不带。
 * - FNT-15 预设 LXGW 文楷的 npmmirror 源 URL 形态（`style.css` 而非 `index.css`）
 *   添加成功——覆盖第二种中文 css 包形态。
 * - FNT-16 预设 unpkg 源 URL 形态（`@fontsource/<pkg>@<ver>/index.css`）——源矩阵三源
 *   里此前唯一缺的一源（既有 e2e 只点过 jsdelivr）；**T-FN12/D2**：列表条目显示 unpkg
 *   来源而非 npmmirror（同族不同源各显各源——来源来自记录而非硬编码）。
 * - FNT-17 预设 single 源的失败面（`addPreset` 的 catch 分支，404 → 错误注记可见 +
 *   记录不落库 + 预设钮保持可点）——与 D10「css 通道失败不可见」的对偶面。
 * - FNT-18 css 型记录的 reload 恢复（`loadEnabledFontFaces` 的 css 分支：link 幂等重建
 *   + css 再次取数）；**T-FN12/D2**：reload 后管理列表条目仍显示来源标签（来源随记录
 *   落库持久，重启恢复不丢）。
 * - FNT-19 `presetAdded` 按 family 键 → **手加同名字体遮蔽预设行**（预设误显「已添加」
 *   + 三源钮全禁用 + 预设从此加不上）——钉现状并登记缺陷项。
 * - FNT-20 多族连点的到达序 + 同族第二源不可共存（强制派发 click 到已禁用钮 →
 *   无第二条记录 / 第二个 link / 零 jsdelivr 请求）。
 *
 * 来源 spec/plan：plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.8
 * （fonts-preset-sources 域，续 FNT-12）+ §6 决策 D10（css 通道失败不可见 → 钉现状 +
 * 登记独立缺陷项）；spec
 * `docs/superpowers/specs/2026-11-12-cdn-packages-and-presets-design.md` §3.3（预设字体
 * 多源契约与「每条多源 + 来源标签可见」拍板）。
 *
 * 链路源码锚：
 * - `apps/web/src/lib/fontPresets.ts:38-43`（SRC.npmmirror：`registry.npmmirror.com/<pkg>/<ver>/files/<file>`；
 *   `:40` SRC.unpkg = `https://unpkg.com/${path}`）、`:46-57`（fontsourceSingle 双源）、
 *   `:60-71`（fontsourceCss 三源）、`:73-91`（FONT_PRESETS 清单）。
 * - `apps/web/src/lib/settings/FontsSection.svelte:195`（`presetAdded` = 记录 family 集合）、
 *   `:200-219`（addPreset：`:201` 早退门、css → `addCssFont(url, family, label)`、
 *   `:209` 成功分支追加 fontRecords、`:214-215` 失败分支**对 single 源可达**）、
 *   `:427-450`（预设行 DOM 面）、`:478-480`（`.vv-settings-note` 注记面）、
 *   `:501-504`（管理列表行的 `.vv-settings-font-status` 载入状态徽标——D-4）、
 *   `:505-510`（管理列表行的 `.vv-settings-font-source` 来源标签——T-FN12/D2）。
 * - `apps/web/src/lib/stores/fontsStore.ts:255-273`（addFontFromUrl：https 门禁 + fetch +
 *   装载验证，失败抛错）、`:311-325`（insertCssLink：挂 load/error 监听回写 loadState）、
 *   `:341-373`（addCssFont：`:335` 注释「不做装载验证」；落库 cssUrl/sourceLabel +
 *   loadState=pending）、`:450-469`（loadEnabledFontFaces 的 css 分支：insertCssLink
 *   幂等重建 + 重新探测落 pending）。
 * - `apps/web/src/lib/AppShell.svelte:851`（onMount）、`:941-945`（启动期
 *   `loadEnabledFontFaces()`）。
 *
 * 装置复用声明：设置中心管线用 `settings-center.ts` 的 `openSettings` / `gotoGroup`
 * （不新造装置）；woff2 字节用 `font-fixture.ts` 的 `WOFF2_B64`（真 woff2——@font-face
 * 的 src 需真格式字节）；本域不读仓库树文件（不需 `tools/check-e2e-surfaces.mjs` 的
 * CONSUMER_SURFACES 登记）；SW 屏蔽沿用 `b-fonts.spec.ts` / `b-fonts-deep.spec.ts` 同口径。
 *
 * 断言口径注：
 * - 链接形态用 **DOM 属性选择器精确 href**（`head link[href="…"]`）+ 页内 evaluate 读
 *   `link.href` 序列化值双锚；并按包名筛出该族的 head link 集合做**等值**比对——
 *   jsdelivr/unpkg/npmmirror 形态不得混。
 * - **「样式表是否生效」以 `document.fonts` 的 @font-face 注册判定**：@font-face 只有在
 *   样式表被**成功解析并应用**后才入 `document.fonts`。**不可**用 `link.sheet` 或
 *   `document.styleSheets` 判定——门禁两轮实测：403 响应下两者同样登记该样式表
 *   （Chromium 为失败的样式表挂空 CSSStyleSheet），成功/失败两侧都非空、不可区分。
 * - **负断言必须带「失败已被观察」的前置门**：`expect.poll(fn).not.toContain(x)` 在首个
 *   采样即成立（Playwright 1.64 `invokePollMatcher`），故 403 场景先等
 *   `cssFailureObserved()`（资源时序条目出现 **且** 观测到 403 / link 的 error 事件），
 *   再做「零 FontFace」的否定。
 * - FNT-14 是**集合等值**断言（排序后逐元素比），非 contains——「恰 3 源 / 恰 2 源」是
 *   契约本体，多一个或少一个源都要红。
 * - 「记录落库」直读 IndexedDB `fonts` store（getAll）取证，不复用管理列表 DOM
 *   （同源面复用会让落库判据失去独立性）。
 * - **D-4 载入状态可见面（断言翻转面）**：css 型记录的 `loadState` 随记录落库
 *   （pending → ready/error，由 link 的 load/error 事件回写），管理列表行有
 *   `.vv-settings-font-status` 徽标（字形 + 文案，不靠颜色单独区分）。FNT-13 的
 *   断言方向已从「钉现状（失败不可见）」翻成「期望（失败可见）」——**但添加仍成功**
 *   （用户裁决 1「补可见面，不阻塞添加」）：不翻成「403 即报错 + 记录不落库」。
 * - **`.vv-settings-note` 选区已收窄到字体节**（`fontsSection(page)`）：全局选法在
 *   字体节内出现第二个注记面后触发 Playwright strict-mode 多元素违规 → 红。
 */

const NPMMIRROR_HOST = 'registry.npmmirror.com';
const UNPKG_HOST = 'unpkg.com';
const JSDELIVR_HOST = 'cdn.jsdelivr.net';

/** Noto Sans SC 的 npmmirror css 入口（字面钉死——不经 FONT_PRESETS 推导：URL 形态
 * 漂移须被本锚抓出而非静默跟随）。 */
const NOTO_NPMMIRROR_CSS =
  'https://registry.npmmirror.com/@fontsource/noto-sans-sc/5.3.1/files/index.css';

/** Noto Sans SC 的 unpkg css 入口（第三源形态：`@fontsource/<pkg>@<ver>/index.css`）。 */
const NOTO_UNPKG_CSS = 'https://unpkg.com/@fontsource/noto-sans-sc@5.3.1/index.css';

/** LXGW WenKai 的 npmmirror css 入口（第二形态：`style.css` 而非 `index.css`）。 */
const LXGW_NPMMIRROR_CSS =
  'https://registry.npmmirror.com/lxgw-wenkai-webfont/1.7.0/files/style.css';

/** JetBrains Mono 的 jsdelivr single 源（woff2 直链：npm 版本段为 `@5.3.0` 形态）。 */
const JETBRAINS_JSDELIVR_WOFF2 =
  'https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2';

/** 手加同名字体用的本地 mock 源（FNT-19：family 键遮蔽预设行）。 */
const MANUAL_FONT_WOFF2 = 'https://fonts.mock/manual-noto-sans-sc.woff2';

/** css 型预设行（中文三族，fontPresets.ts:73-86） */
const CSS_PRESET_FAMILIES = ['LXGW WenKai', 'Noto Sans SC', 'Noto Serif SC'];

/** single 型预设行（西文四族，fontPresets.ts:87-90） */
const SINGLE_PRESET_FAMILIES = ['JetBrains Mono', 'Fira Code', 'Iosevka', 'Inter'];

/** 跨源响应头：ACAO + Timing-Allow-Origin（后者让页内能读到 `responseStatus`——
 * 「浏览器确实看到 403」的页内证据）+ no-store（reload 后必重取，不吃 HTTP 缓存）。 */
const CROSS_ORIGIN_HEADERS = {
  'access-control-allow-origin': '*',
  'timing-allow-origin': '*',
  'cache-control': 'no-store'
} as const;

/** css 源条目（精确字面）。 */
interface CssSourceEntry {
  /** css 入口 URL。 */
  url: string;
  /** 该 css 内 @font-face 的 family。 */
  family: string;
  /** 切片 woff2 URL（css 内 src 指向它）。 */
  sliceUrl: string;
}

/** css 源 mock 命中记录。 */
interface CssSourceMock {
  /** 命中的源请求 URL（按到达序）。 */
  hits: string[];
  /** 指定 css 入口 URL 的命中次数。 */
  cssHits: (cssUrl: string) => number;
}

/**
 * css 源 mock：精确 css 入口 URL → 200 text/css（`@font-face` 指向 mock 切片 woff2）
 * + ACAO/Timing-Allow-Origin/no-store；同域其余 URL → 404（URL 形态漂移时不出网、
 * 且漂移面显式红）。cssStatus=403 即白名单/权限失败形态。
 */
async function mockCssSources(
  page: Page,
  host: string,
  entries: CssSourceEntry[],
  cssStatus: number
): Promise<CssSourceMock> {
  const hits: string[] = [];
  await page.route(`**/${host}/**`, async (route) => {
    const url = route.request().url();
    const entry = entries.find((e) => e.url === url);
    if (!entry) {
      await route.fulfill({ status: 404, headers: { ...CROSS_ORIGIN_HEADERS }, body: 'not found' });
      hits.push(url);
      return;
    }
    if (cssStatus !== 200) {
      await route.fulfill({
        status: cssStatus,
        headers: { ...CROSS_ORIGIN_HEADERS },
        body: 'forbidden'
      });
      hits.push(url);
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CROSS_ORIGIN_HEADERS, 'content-type': 'text/css' },
      body: `@font-face { font-family: '${entry.family}'; src: url('${entry.sliceUrl}') format('woff2'); }`
    });
    hits.push(url);
  });
  for (const entry of entries) {
    await page.route(entry.sliceUrl, (route) =>
      route.fulfill({
        status: 200,
        headers: { ...CROSS_ORIGIN_HEADERS, 'content-type': 'font/woff2' },
        body: Buffer.from(WOFF2_B64, 'base64')
      })
    );
  }
  return { hits, cssHits: (cssUrl) => hits.filter((u) => u === cssUrl).length };
}

/** 源域兜底 mock：记录命中并回 404（防 URL 漂移/误点时出网，且命中数可断言）。 */
async function mockHostCatcher(page: Page, host: string): Promise<{ hits: string[] }> {
  const hits: string[] = [];
  await page.route(`**/${host}/**`, async (route) => {
    hits.push(route.request().url());
    await route.fulfill({ status: 404, headers: { ...CROSS_ORIGIN_HEADERS }, body: 'not found' });
  });
  return { hits };
}

/** single 型源（woff2 直链）mock：真 woff2 字节（200）或 404（失败形态）。 */
async function mockWoff2(
  page: Page,
  url: string,
  status: number
): Promise<{ hits: string[] }> {
  const hits: string[] = [];
  await page.route(url, async (route) => {
    hits.push(route.request().url());
    if (status !== 200) {
      await route.fulfill({ status, headers: { ...CROSS_ORIGIN_HEADERS }, body: 'not found' });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CROSS_ORIGIN_HEADERS, 'content-type': 'font/woff2' },
      body: Buffer.from(WOFF2_B64, 'base64')
    });
  });
  return { hits };
}

/** head 内全部 link 的 href（按 DOM 顺序）。 */
function headLinkHrefs(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('head link')].map((l) => l.href)
  );
}

/** `document.fonts` 内全部 family（CSSOM 原文形态——css 型 @font-face 无引号；JS
 * `FontFace` 族名原文直传，同形态）。 */
function fontFaces(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.fonts].map((f) => f.family));
}

/** IndexedDB `fonts` store 直读（落库判据的独立取证面）。 */
interface FontRecordSnapshot {
  name: string;
  kind: string;
  enabled: boolean;
  cssUrl?: string;
  sourceLabel?: string;
  /** css 型载入状态（D-4）：pending/ready/error；缺省=未探测（非 css 型恒缺省）。 */
  loadState?: string;
}

function readFontRecords(page: Page): Promise<FontRecordSnapshot[]> {
  return page.evaluate(
    () =>
      new Promise<FontRecordSnapshot[]>((resolve) => {
        let settled = false;
        const done = (v: FontRecordSnapshot[]): void => {
          if (settled) return;
          settled = true;
          resolve(v);
        };
        try {
          // 不带版本号 open——以显式版本号 open 会创建/钳死库版本（产品库 v5，见
          // apps/web/src/lib/stores/session.ts:74-92）；库未就绪时回落空数组，由轮询重试。
          const req = indexedDB.open('vviewer');
          req.onerror = () => done([]);
          req.onblocked = () => done([]);
          req.onsuccess = () => {
            const d = req.result;
            try {
              const all = d.transaction('fonts', 'readonly').objectStore('fonts').getAll();
              all.onsuccess = () => {
                done(
                  (all.result as Array<Record<string, unknown>>).map((r) => ({
                    name: String(r.name ?? ''),
                    kind: String(r.kind ?? ''),
                    enabled: r.enabled === true,
                    cssUrl: typeof r.cssUrl === 'string' ? r.cssUrl : undefined,
                    sourceLabel: typeof r.sourceLabel === 'string' ? r.sourceLabel : undefined,
                    loadState: typeof r.loadState === 'string' ? r.loadState : undefined
                  }))
                );
                d.close();
              };
              all.onerror = () => done([]);
            } catch {
              done([]);
            }
          };
        } catch {
          done([]);
        }
      })
  );
}

/** 预设行 DOM 快照（只读面：family 显示名 / 来源按钮标签 / 标注）。 */
interface PresetRowSnapshot {
  name: string;
  sources: string[];
  tags: string[];
}

function readPresetRows(page: Page): Promise<PresetRowSnapshot[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.vv-settings-preset-font')].map((li) => ({
      name: li.querySelector<HTMLElement>('.vv-settings-preset-name')?.textContent?.trim() ?? '',
      sources: [...li.querySelectorAll<HTMLElement>('.vv-settings-preset-head button')].map(
        (b) => b.textContent?.trim() ?? ''
      ),
      tags: [...li.querySelectorAll<HTMLElement>('.vv-settings-preset-tag')].map(
        (s) => s.textContent?.trim() ?? ''
      )
    }))
  );
}

/** 按 family 名取预设行（缺失即断言失败——消息带上已读到的行名，便于定位）。 */
function presetRowOf(rows: PresetRowSnapshot[], family: string): PresetRowSnapshot {
  const row = rows.find((r) => r.name.includes(family));
  expect(
    row,
    `预设行缺失：${family}（已读到：${rows.map((r) => r.name).join(' | ')}）`
  ).toBeTruthy();
  return row!;
}

/** 该 css 入口 URL 的资源时序（浏览器完成取数后条目出现；`responseStatus` 需
 * Timing-Allow-Origin 暴露——mock 响应已带该头）。 */
function cssResourceTiming(
  page: Page,
  cssUrl: string
): Promise<{ count: number; status: number }> {
  return page.evaluate((url) => {
    const entries = performance.getEntriesByName(url) as PerformanceResourceTiming[];
    const statuses = entries.map((e) => e.responseStatus);
    return {
      count: entries.length,
      status: statuses.length > 0 ? Math.max(...statuses) : -1
    };
  }, cssUrl);
}

/** 页内 link 加载事件记录器（load/error）——样式表加载失败的直接证据。安装须在点击
 * 之前（link 由应用侧 `insertCssLink` 插入）。 */
async function installLinkEventWatcher(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __vvLinkEvents: Array<{ href: string; type: string }> };
    w.__vvLinkEvents = [];
    const seen = new WeakSet<HTMLLinkElement>();
    const attach = (el: HTMLLinkElement): void => {
      if (seen.has(el)) return;
      seen.add(el);
      for (const type of ['load', 'error']) {
        el.addEventListener(type, () => w.__vvLinkEvents.push({ href: el.href, type }));
      }
    };
    const obs = new MutationObserver((records) => {
      for (const r of records) {
        for (const node of Array.from(r.addedNodes)) {
          if (node instanceof HTMLLinkElement && node.rel === 'stylesheet') attach(node);
        }
      }
    });
    obs.observe(document.head, { childList: true });
  });
}

/** 已记录的 link 加载事件。 */
function linkEvents(page: Page): Promise<Array<{ href: string; type: string }>> {
  return page.evaluate(
    () =>
      (window as unknown as { __vvLinkEvents?: Array<{ href: string; type: string }> })
        .__vvLinkEvents ?? []
  );
}

/**
 * 失败形态门：浏览器**观测到该 css 入口的失败**——两个彼此独立的充分信号取或：
 * ① 资源时序条目出现且 `responseStatus === 403`（需 `Timing-Allow-Origin` 暴露，
 *    mock 响应已带该头）；② 该 `<link>` 触发 `error` 事件（样式表加载失败时浏览器
 *    在 link 元素上派发）。信号成立后，「样式表未应用 / 零 @font-face」的否定才是
 * 「失败已被观察」之后的否定，而非响应未到时的抢跑恒真。
 */
async function cssFailureObserved(page: Page, cssUrl: string): Promise<boolean> {
  const timing = await cssResourceTiming(page, cssUrl);
  if (timing.count >= 1 && timing.status === 403) return true;
  const events = await linkEvents(page);
  return events.some((e) => e.href === cssUrl && e.type === 'error');
}

/** 网络字体组：填地址（+ 显式名称）→ 提交。 */
async function submitFontUrl(page: Page, url: string, name?: string): Promise<void> {
  await page.locator('input[aria-label="网络字体地址"]').fill(url);
  if (name !== undefined) {
    await page.locator('input[aria-label="网络字体名称（可选）"]').fill(name);
  }
  await page.locator('form.vv-settings-add').locator('button[type="submit"]').click();
}

/**
 * 字体节容器（**收窄 .vv-settings-note 的选区**）：全局选法 `page.locator(
 * '.vv-settings-note')` 在字体节内出现第二个注记面后触发 Playwright strict-mode
 * 多元素违规 → 红。锚为「字体节内含预设字体清单」（节级唯一锚）。
 */
function fontsSection(page: Page): Locator {
  return page.locator('section.vv-sc-section', { has: page.locator('.vv-settings-preset-fonts') });
}

test.describe('b-fonts-preset-sources 字体预设源矩阵（续 FNT-12）', () => {
  // SW 屏蔽：预设 mock 源与 SW 运行时缓存面相邻（b-fonts.spec.ts:238-240 同款口径——
  // SW fetch handler 放行的请求不进页面网络栈，route 拦截不可靠）。
  test.use({ serviceWorkers: 'block' });

  // FNT-12：npmmirror 源一键添加（css 型中文条目 Noto Sans SC）——link href 精确为
  // npmmirror files 通道 URL（jsdelivr/unpkg 形态不得混）、样式表确已应用、记录
  // sourceLabel=npmmirror、管理列表标「在线字体」、css 注册生效（document.fonts 出现
  // 该 family 的 @font-face）。
  test('FNT-12 预设 npmmirror 源一键添加（Noto Sans SC）：link href 为 npmmirror files URL + sourceLabel=npmmirror + 在线字体标注 + 列表来源标签', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock = await mockCssSources(
      page,
      NPMMIRROR_HOST,
      [
        {
          url: NOTO_NPMMIRROR_CSS,
          family: 'Noto Sans SC',
          sliceUrl: 'https://fonts.mock/noto-sans-sc-npmmirror-slice.woff2'
        }
      ],
      200
    );
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'Noto Sans SC' });
    await expect(presetRow).toBeVisible();
    await presetRow.locator('button', { hasText: 'npmmirror' }).click();

    // 提示行：成功文案（css 通道无失败注记面——文案前缀即判别）
    await expect(fontsSection(page).locator('.vv-settings-note')).toHaveText(/^已添加在线字体/, { timeout: 20_000 });

    // link 在位且 href 精确为 npmmirror files 通道 URL
    await expect(page.locator(`head link[href="${NOTO_NPMMIRROR_CSS}"]`)).toHaveCount(1);
    // 该族 head link 集合恰一条且就是 npmmirror 形态（jsdelivr/unpkg 形态混用即红）
    expect((await headLinkHrefs(page)).filter((h) => h.includes('noto-sans-sc'))).toEqual([
      NOTO_NPMMIRROR_CSS
    ]);
    // css 请求恰 1 次（一次点击 → 一次 link 插入 → 一次 css 请求）
    await expect.poll(() => mock.cssHits(NOTO_NPMMIRROR_CSS), { timeout: 20_000 }).toBe(1);

    // css 注册生效：document.fonts 中出现 family 'Noto Sans SC' 的 @font-face
    // （@font-face 只有在样式表被**成功解析并应用**后才入 document.fonts——这是
    // 「样式表生效」的唯一可判别面：`link.sheet` 与 `document.styleSheets` 对失败
    // 加载同样会登记样式表对象，两者在成功/失败两侧都非空，不可作判据，见 §3.2）
    await expect.poll(() => fontFaces(page), { timeout: 20_000 }).toContain('Noto Sans SC');

    // 管理列表：Noto Sans SC 记录 + 「在线字体」标注（体积位，size 恒 0 不显示 0 B）
    const recRow = page
      .locator('.vv-settings-font', {
        has: page.locator('.vv-settings-font-name', { hasText: /^Noto Sans SC$/ })
      })
      .filter({ has: page.locator('input[type="checkbox"]') });
    await expect(recRow).toBeVisible({ timeout: 20_000 });
    await expect(recRow.locator('.vv-settings-font-size')).toHaveText('在线字体');

    // D-4 可见面（css 型成功态）：行状态徽标落「已载入」（link 的 load 事件回写
    // loadState=ready；徽标缺席即 D-4 未落地）
    await expect(recRow.locator('.vv-settings-font-status')).toHaveText(/已载入/, { timeout: 20_000 });

    // 记录落库：IndexedDB fonts store 恰一条，sourceLabel=npmmirror（落库判据独立取证）
    await expect
      .poll(
        async () => (await readFontRecords(page)).filter((r) => r.name === 'Noto Sans SC'),
        { timeout: 20_000 }
      )
      .toEqual([
        expect.objectContaining({
          kind: 'css',
          enabled: true,
          cssUrl: NOTO_NPMMIRROR_CSS,
          sourceLabel: 'npmmirror',
          loadState: 'ready'
        })
      ]);

    // 来源标签可见（T-FN12/D2 修复）：管理列表条目显示记录来源——数据原样（不翻译），
    // 与上一断言钉住的 IndexedDB 落库值（sourceLabel='npmmirror'）一致
    await expect(recRow).toContainText('npmmirror');
  });

  // FNT-13：npmmirror 源 403（白名单/权限失败形态）——css 型通道不做装载验证，
  // 故 403 与 404 同款：添加仍成功、link 在位、记录落库；**D-4 起失败可见**：行状态
  // 徽标落「载入失败」+ 记录 loadState=error（**添加仍成功**——用户裁决「补可见面，
  // 不阻塞添加」，故不翻成「403 即报错 + 记录不落库」）。
  test('FNT-13 预设 npmmirror 源 403：添加仍成功 + link 在位 + 零 FontFace 注册 + 记录落库(loadState=error) + 载入失败徽标 + 已添加态', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock = await mockCssSources(
      page,
      NPMMIRROR_HOST,
      [
        {
          url: NOTO_NPMMIRROR_CSS,
          family: 'Noto Sans SC',
          sliceUrl: 'https://fonts.mock/noto-sans-sc-npmmirror-403-slice.woff2'
        }
      ],
      403
    );
    await page.goto('/');
    await installLinkEventWatcher(page);
    await openSettings(page);
    await gotoGroup(page, '字体');

    const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'Noto Sans SC' });
    await presetRow.locator('button', { hasText: 'npmmirror' }).click();

    // css 请求恰 1 次（一次点击 → 一次 link 插入 → 一次 css 请求）
    await expect.poll(() => mock.cssHits(NOTO_NPMMIRROR_CSS), { timeout: 20_000 }).toBe(1);

    // 门：浏览器已观测到该 403（资源时序条目出现且状态码为 403 / link 触发 error）——
    // 之后的否定才不是「响应未到就恒真」的抢跑
    await expect
      .poll(() => cssFailureObserved(page, NOTO_NPMMIRROR_CSS), { timeout: 20_000 })
      .toBe(true);

    // 提示行是成功文案，不是错误注记（css 通道无失败注记面）；亦无错误态行
    await expect(fontsSection(page).locator('.vv-settings-note')).toHaveText(/^已添加在线字体/, { timeout: 20_000 });
    await expect(page.locator('.vv-settings-font-failed')).toHaveCount(0);

    // link 在位（403 不影响 link 插入——css 通道不做装载验证）
    await expect(page.locator(`head link[href="${NOTO_NPMMIRROR_CSS}"]`)).toHaveCount(1);

    // 零 FontFace 注册（css 403 → 样式表未被解析应用 → 无 @font-face，字形回退缺省）
    // ——门已过（「失败已被观察」），此处是失败落地之后的否定
    await expect.poll(() => fontFaces(page), { timeout: 20_000 }).not.toContain('Noto Sans SC');

    // 记录落库（403 不影响落库）；D-4：载入状态随记录落库（error）
    await expect
      .poll(
        async () => (await readFontRecords(page)).filter((r) => r.name === 'Noto Sans SC'),
        { timeout: 20_000 }
      )
      .toEqual([
        expect.objectContaining({
          kind: 'css',
          enabled: true,
          cssUrl: NOTO_NPMMIRROR_CSS,
          sourceLabel: 'npmmirror',
          loadState: 'error'
        })
      ]);
    // 管理列表条目标「在线字体」
    const recRow = page
      .locator('.vv-settings-font', {
        has: page.locator('.vv-settings-font-name', { hasText: /^Noto Sans SC$/ })
      })
      .filter({ has: page.locator('input[type="checkbox"]') });
    await expect(recRow).toBeVisible({ timeout: 20_000 });
    await expect(recRow.locator('.vv-settings-font-size')).toHaveText('在线字体');

    // D-4 翻转面（css 通道失败**可见**）：行状态徽标落「载入失败」——**添加仍成功**
    // （用户裁决「补可见面，不阻塞添加」），但「压根没拉到」不再静默（徽标缺席即
    // D-4 未落地；徽标落在 link 的 error 事件回写之后，故此断言自带失败已发生的前置）
    await expect(recRow.locator('.vv-settings-font-status')).toHaveText(/载入失败/, { timeout: 20_000 });

    // 预设行已添加态：「已添加」标注 + 三源按钮全 disabled
    await expect(presetRow.locator('.vv-settings-preset-tag', { hasText: /^已添加$/ })).toBeVisible();
    await expect(presetRow.locator('button')).toHaveCount(3);
    for (const label of ['jsdelivr', 'unpkg', 'npmmirror']) {
      await expect(presetRow.locator('button', { hasText: label })).toBeDisabled();
    }

    // 同族第二源不可共存：已添加后该族仍只有一条记录、一个 link（无第二条）
    expect((await readFontRecords(page)).filter((r) => r.name === 'Noto Sans SC')).toHaveLength(1);
    expect((await headLinkHrefs(page)).filter((h) => h.includes('noto-sans-sc'))).toEqual([
      NOTO_NPMMIRROR_CSS
    ]);
  });

  // FNT-14：预设源矩阵契约——css 型恰 3 源、single 型恰 2 源（集合等值断言）。
  // 只读 DOM，不点任何按钮（点钮会改变行态，污染矩阵读数）。
  test('FNT-14 预设源矩阵契约：css 型恰 3 源（jsdelivr/unpkg/npmmirror）+ single 型恰 2 源（西文不设中文源）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    // 先等预设行挂载到位再读（读数无「等节挂载」语义 → 日后懒挂载会假红）
    await expect(page.locator('.vv-settings-preset-font')).toHaveCount(7);
    const rows = await readPresetRows(page);
    // 矩阵行数契约（fontPresets.ts:73-91 共 7 条：css 三族 + single 四族）
    expect(rows).toHaveLength(7);

    // css 型行：来源按钮标签集合恰 {jsdelivr, unpkg, npmmirror}；带「在线字体」标注
    for (const family of CSS_PRESET_FAMILIES) {
      const row = presetRowOf(rows, family);
      expect([...row.sources].sort(), `css 型 ${family} 的来源按钮集合`).toEqual([
        'jsdelivr',
        'npmmirror',
        'unpkg'
      ]);
      expect(row.tags, `css 型 ${family} 的标注集合`).toEqual(['在线字体']);
    }

    // single 型行：来源按钮标签集合恰 {jsdelivr, unpkg}（不得出现 npmmirror）；
    // 且不带「在线字体」标注（该标注是 css 型的排他标记）
    for (const family of SINGLE_PRESET_FAMILIES) {
      const row = presetRowOf(rows, family);
      expect([...row.sources].sort(), `single 型 ${family} 的来源按钮集合`).toEqual([
        'jsdelivr',
        'unpkg'
      ]);
      expect(row.tags, `single 型 ${family} 不得带「在线字体」标注`).toEqual([]);
    }
  });

  // FNT-15：LXGW WenKai 的 npmmirror 源 URL 形态（style.css 而非 @fontsource 系的
  // index.css）——第二种族 css 包形态；URL 形态漂移可被此锚抓出。
  test('FNT-15 预设 LXGW 文楷 npmmirror 源（style.css 形态）添加成功 + link 在位 + css 注册生效', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock = await mockCssSources(
      page,
      NPMMIRROR_HOST,
      [
        {
          url: LXGW_NPMMIRROR_CSS,
          family: 'LXGW WenKai',
          sliceUrl: 'https://fonts.mock/lxgw-wenkai-npmmirror-slice.woff2'
        }
      ],
      200
    );
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'LXGW WenKai' });
    await expect(presetRow).toBeVisible();
    await presetRow.locator('button', { hasText: 'npmmirror' }).click();

    await expect(fontsSection(page).locator('.vv-settings-note')).toHaveText(/^已添加在线字体/, { timeout: 20_000 });

    // link 在位且该族 head link 集合恰一条、形态为 style.css（不是 index.css）
    await expect(page.locator(`head link[href="${LXGW_NPMMIRROR_CSS}"]`)).toHaveCount(1);
    expect((await headLinkHrefs(page)).filter((h) => h.includes('lxgw-wenkai-webfont'))).toEqual([
      LXGW_NPMMIRROR_CSS
    ]);
    await expect.poll(() => mock.cssHits(LXGW_NPMMIRROR_CSS), { timeout: 20_000 }).toBe(1);

    // css 注册生效：document.fonts 中出现 family 'LXGW WenKai' 的 @font-face
    await expect.poll(() => fontFaces(page), { timeout: 20_000 }).toContain('LXGW WenKai');
  });

  // FNT-16：unpkg 源的 URL 形态——源矩阵三源里此前唯一缺的一源（既有 e2e 只点过
  // jsdelivr）。unpkg 入口形态与 npmmirror 不同：`@fontsource/<pkg>@<ver>/index.css`
  // （无 `/files/` 段、无版本路径段）。
  test('FNT-16 预设 unpkg 源 URL 形态（Noto Sans SC）：link href 为 unpkg index.css + sourceLabel=unpkg + 列表显示 unpkg 来源', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock = await mockCssSources(
      page,
      UNPKG_HOST,
      [
        {
          url: NOTO_UNPKG_CSS,
          family: 'Noto Sans SC',
          sliceUrl: 'https://fonts.mock/noto-sans-sc-unpkg-slice.woff2'
        }
      ],
      200
    );
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'Noto Sans SC' });
    await expect(presetRow).toBeVisible();
    await presetRow.locator('button', { hasText: 'unpkg' }).click();

    await expect(fontsSection(page).locator('.vv-settings-note')).toHaveText(/^已添加在线字体/, { timeout: 20_000 });

    // link 在位且 href 精确为 unpkg 形态（该族 head link 集合恰一条 → jsdelivr /
    // npmmirror 形态混用即红）
    await expect(page.locator(`head link[href="${NOTO_UNPKG_CSS}"]`)).toHaveCount(1);
    expect((await headLinkHrefs(page)).filter((h) => h.includes('noto-sans-sc'))).toEqual([
      NOTO_UNPKG_CSS
    ]);
    await expect.poll(() => mock.cssHits(NOTO_UNPKG_CSS), { timeout: 20_000 }).toBe(1);

    // css 注册生效（@font-face 入 document.fonts ⇔ 样式表被成功解析应用）
    await expect.poll(() => fontFaces(page), { timeout: 20_000 }).toContain('Noto Sans SC');

    // 记录落库：sourceLabel=unpkg（来源标签随记录落库）
    await expect
      .poll(
        async () => (await readFontRecords(page)).filter((r) => r.name === 'Noto Sans SC'),
        { timeout: 20_000 }
      )
      .toEqual([
        expect.objectContaining({
          kind: 'css',
          enabled: true,
          cssUrl: NOTO_UNPKG_CSS,
          sourceLabel: 'unpkg'
        })
      ]);

    // 来源标签随记录渲染（T-FN12/D2）：同族不同源各显各源——列表显示 unpkg 而非
    // npmmirror，证明来源文本来自记录 sourceLabel 而非按 family 的硬编码表
    const unpkgRecRow = page
      .locator('.vv-settings-font', {
        has: page.locator('.vv-settings-font-name', { hasText: /^Noto Sans SC$/ })
      })
      .filter({ has: page.locator('input[type="checkbox"]') });
    await expect(unpkgRecRow).toBeVisible({ timeout: 20_000 });
    await expect(unpkgRecRow).toContainText('unpkg');
    await expect(unpkgRecRow).not.toContainText('npmmirror');
  });

  // FNT-17：预设 single 源的失败面（`addPreset` 的 catch 分支，**对 single 源可达**）——
  // 源 404 → 错误注记可见 + 记录不落库 + 预设钮保持可点。与 D10「css 通道失败不可见」
  // 构成对偶（single 通道失败可见）。
  test('FNT-17 预设 single 源 404：错误注记可见 + 记录不落库 + 预设钮保持可点', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const woff2 = await mockWoff2(page, JETBRAINS_JSDELIVR_WOFF2, 404);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'JetBrains Mono' });
    await expect(presetRow).toBeVisible();
    await presetRow.locator('button', { hasText: 'jsdelivr' }).click();

    // 提示行是错误文案（downloadFailed 包裹 HTTP 404），不是「已添加…」
    await expect(fontsSection(page).locator('.vv-settings-note')).toHaveText(/^字体下载失败.*HTTP 404$/, {
      timeout: 20_000
    });
    // 预设通道的失败只有注记面，无错误态行（fontFailures 只服务 URL 添加通道）
    await expect(page.locator('.vv-settings-font-failed')).toHaveCount(0);

    // 源确被请求过一次（失败形态是「取到了 404」而非「没请求」）
    await expect.poll(() => woff2.hits.length, { timeout: 20_000 }).toBe(1);

    // 记录不落库 + 零 FontFace 注册
    expect((await readFontRecords(page)).filter((r) => r.name === 'JetBrains Mono')).toHaveLength(0);
    await expect.poll(() => fontFaces(page), { timeout: 20_000 }).not.toContain('JetBrains Mono');

    // 预设行仍是未添加态（无「已添加」标注、源钮保持可点）
    await expect(presetRow.locator('.vv-settings-preset-tag', { hasText: /^已添加$/ })).toHaveCount(0);
    await expect(presetRow.locator('button', { hasText: 'jsdelivr' })).toBeEnabled();
    // single 型不插 link（css 型才有 link 面）
    expect((await headLinkHrefs(page)).filter((h) => h.includes('jetbrains-mono'))).toEqual([]);
  });

  // FNT-18：css 型记录的 reload 恢复（`loadEnabledFontFaces` 的 css 分支：link 幂等
  // 重建 → css 再次取数）。既有 FNT-09 只覆盖 url/file kind 的 reload 恢复。
  test('FNT-18 css 型记录 reload 恢复：link 重建 + css 再次取数 + 记录仍在', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock = await mockCssSources(
      page,
      NPMMIRROR_HOST,
      [
        {
          url: NOTO_NPMMIRROR_CSS,
          family: 'Noto Sans SC',
          sliceUrl: 'https://fonts.mock/noto-sans-sc-npmmirror-slice.woff2'
        }
      ],
      200
    );
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');
    const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'Noto Sans SC' });
    await presetRow.locator('button', { hasText: 'npmmirror' }).click();
    await expect(fontsSection(page).locator('.vv-settings-note')).toHaveText(/^已添加在线字体/, { timeout: 20_000 });
    await expect.poll(() => mock.cssHits(NOTO_NPMMIRROR_CSS), { timeout: 20_000 }).toBe(1);

    // reload → 启动期 loadEnabledFontFaces 走 css 分支（insertCssLink 幂等重建）
    await page.goto('/');
    await expect.poll(() => mock.cssHits(NOTO_NPMMIRROR_CSS), { timeout: 20_000 }).toBe(2);
    await expect(page.locator(`head link[href="${NOTO_NPMMIRROR_CSS}"]`)).toHaveCount(1);
    // 恢复后样式表重新应用（css 请求再次发生 → @font-face 重新入 document.fonts；
    // 新文档的 document.fonts 起始为空，故此断言即「恢复重建后样式表再次生效」）
    await expect.poll(() => fontFaces(page), { timeout: 20_000 }).toContain('Noto Sans SC');
    // 记录仍在（落库 + 启动恢复）
    expect((await readFontRecords(page)).filter((r) => r.name === 'Noto Sans SC')).toHaveLength(1);

    // 来源标签跨会话仍在（T-FN12/D2）：reload 后管理列表条目仍显示记录来源
    // （sourceLabel 随记录落库，列表读记录渲染——重启恢复不丢来源）
    await openSettings(page);
    await gotoGroup(page, '字体');
    const reloadedRecRow = page
      .locator('.vv-settings-font', {
        has: page.locator('.vv-settings-font-name', { hasText: /^Noto Sans SC$/ })
      })
      .filter({ has: page.locator('input[type="checkbox"]') });
    await expect(reloadedRecRow).toBeVisible({ timeout: 20_000 });
    await expect(reloadedRecRow).toContainText('npmmirror');
  });

  // FNT-19：`presetAdded` 按记录 family 判定（FontsSection.svelte:147）→ **手加一条
  // 同名字体（family===name）会让预设行误显「已添加」并把三个源钮全禁用**——该预设
  // 字体从此加不上（须先删掉手加记录）。钉现状 + 登记缺陷项。
  test('FNT-19 family 键遮蔽：手加同名字体让预设行误显「已添加」+ 三源钮全禁用（预设加不上）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const manual = await mockWoff2(page, MANUAL_FONT_WOFF2, 200);
    const mock = await mockCssSources(
      page,
      NPMMIRROR_HOST,
      [
        {
          url: NOTO_NPMMIRROR_CSS,
          family: 'Noto Sans SC',
          sliceUrl: 'https://fonts.mock/noto-sans-sc-npmmirror-slice.woff2'
        }
      ],
      200
    );
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    // 手加一条名为 'Noto Sans SC' 的字体（URL 通道 + 显式名称）
    await submitFontUrl(page, MANUAL_FONT_WOFF2, 'Noto Sans SC');
    await expect(
      page.locator('.vv-settings-note', { hasText: '已添加字体「Noto Sans SC」' })
    ).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => manual.hits.length, { timeout: 20_000 }).toBe(1);

    // 预设行误显「已添加」+ 三源按钮全禁用（record.family === record.name === family）
    const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'Noto Sans SC' });
    await expect(presetRow.locator('.vv-settings-preset-tag', { hasText: /^已添加$/ })).toBeVisible();
    await expect(presetRow.locator('button')).toHaveCount(3);
    for (const label of ['jsdelivr', 'unpkg', 'npmmirror']) {
      await expect(presetRow.locator('button', { hasText: label })).toBeDisabled();
    }

    // 现状：库里只有那条 url 型手加记录；预设 css 通道零请求（按钮先被禁用，
    // addPreset 的早退门也拦得住 → 预设根本加不上）
    const recs = (await readFontRecords(page)).filter((r) => r.name === 'Noto Sans SC');
    expect(recs).toHaveLength(1);
    expect(recs[0]?.kind).toBe('url');
    expect(mock.cssHits(NOTO_NPMMIRROR_CSS)).toBe(0);
    expect((await headLinkHrefs(page)).filter((h) => h.includes('noto-sans-sc'))).toEqual([]);
    // 手加字体自身的 FontFace 在场（JS FontFace 的 family 原文形态）
    await expect.poll(() => fontFaces(page), { timeout: 20_000 }).toContain('Noto Sans SC');
  });

  // FNT-20：多族连点的**到达序** + 同族第二源不可共存（同域 mock 的命中到达序能力
  // 由此消费）。同族第二源根本点不动（第一个源添加成功后 presetAdded 即含该 family
  // → 三钮全禁用），故用「两个不同族连点」表达到达序；再强制派发 click 到已禁用的
  // 同族钮，验证早退门（addPreset :153）不产生第二条记录 / 第二个 link / 零外源请求。
  test('FNT-20 多族连点到达序 + 同族第二源不可共存（无第二条记录/第二个 link/零外源请求）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    const mock = await mockCssSources(
      page,
      NPMMIRROR_HOST,
      [
        {
          url: NOTO_NPMMIRROR_CSS,
          family: 'Noto Sans SC',
          sliceUrl: 'https://fonts.mock/noto-sans-sc-npmmirror-slice.woff2'
        },
        {
          url: LXGW_NPMMIRROR_CSS,
          family: 'LXGW WenKai',
          sliceUrl: 'https://fonts.mock/lxgw-wenkai-npmmirror-slice.woff2'
        }
      ],
      200
    );
    const jsdelivr = await mockHostCatcher(page, JSDELIVR_HOST);
    await page.goto('/');
    await openSettings(page);
    await gotoGroup(page, '字体');

    const notoRow = page.locator('.vv-settings-preset-font', { hasText: 'Noto Sans SC' });
    const lxgwRow = page.locator('.vv-settings-preset-font', { hasText: 'LXGW WenKai' });

    // 连点两个不同族的 npmmirror 源钮
    await notoRow.locator('button', { hasText: 'npmmirror' }).click();
    await expect.poll(() => mock.cssHits(NOTO_NPMMIRROR_CSS), { timeout: 20_000 }).toBe(1);
    await lxgwRow.locator('button', { hasText: 'npmmirror' }).click();
    await expect.poll(() => mock.cssHits(LXGW_NPMMIRROR_CSS), { timeout: 20_000 }).toBe(1);

    // 到达序：Noto 先于 LXGW（请求到达序，非时间戳——禁 Date.now 跨进程时序断言）
    expect(
      mock.hits.filter((u) => u === NOTO_NPMMIRROR_CSS || u === LXGW_NPMMIRROR_CSS)
    ).toEqual([NOTO_NPMMIRROR_CSS, LXGW_NPMMIRROR_CSS]);
    // head 里两条 link 的顺序与到达序一致
    expect(
      (await headLinkHrefs(page)).filter(
        (h) => h.includes('noto-sans-sc') || h.includes('lxgw-wenkai-webfont')
      )
    ).toEqual([NOTO_NPMMIRROR_CSS, LXGW_NPMMIRROR_CSS]);

    // 同族第二源：强制派发 click 到已禁用的 jsdelivr 钮 → 早退门拦住，无副作用
    await notoRow.locator('button', { hasText: 'jsdelivr' }).dispatchEvent('click');
    await expect.poll(() => mock.cssHits(NOTO_NPMMIRROR_CSS), { timeout: 10_000 }).toBe(1);
    expect(jsdelivr.hits).toEqual([]);
    expect((await readFontRecords(page))).toHaveLength(2);
    expect(
      (await headLinkHrefs(page)).filter(
        (h) => h.includes('noto-sans-sc') || h.includes('lxgw-wenkai-webfont')
      )
    ).toHaveLength(2);
  });
});
