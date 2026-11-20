import { test, expect, type Page, type Route } from '@playwright/test';
import { PIXEL_PNG_B64, injectDir, openTreeFile } from './b-markdown-html-docs-helpers';
import { tabNamed } from './helpers';

/**
 * b-markdown-external-media — Markdown 外链媒体放行面（MDX- 段续编，接 MDX-01..03 后续 04）：
 * 四条全是「只有浏览器里才成立」的面——会话免确认依赖模块级 Set 的页面生命周期
 * （单测易漏跨实例），AV 分流依赖 sanitize 已迁 src（img 无 src → convertMediaElements
 * 天然跳过），srcset 双分支依赖 src 是否在场的分支判定，AV 免确认替换依赖
 * createExternalMediaElement 的刻意分叉（回填 img 会成破图）。
 *
 * - MDX-04 manual 档外链音视频按扩展名分流：.mp4→「加载视频」、.mp3→「加载音频」，
 *   点击后以 video/audio 元素放行（非图片回填）；分 ①（两件同文档：分流文案 +
 *   逐件点击）与 ②（视频独占文档：点钮后 .md-ext-media 计数 0、img 计数 0）
 * - MDX-05 manual 档 img srcset 双分支：外域 src + 外域 srcset 整串迁
 *   data-vv-external-srcset 并点击回填（src/srcset 两属性同时恢复）；src 可用时
 *   逐候选过滤（外域候选剔除，只剩相对候选）
 * - MDX-06 manual 档会话免确认（图片分支）：同 src 跨文件二次渲染不再出占位按钮，
 *   直接回填 src
 * - MDX-07 manual 档 AV 源的会话免确认替换分支（img → video 元素替换，非回填 src）
 *
 * 来源 spec/plan：spec `docs/superpowers/specs/2026-11-12-markdown-links-and-external-images-design.md`
 * （§3.1 三档放行 / §6 落定 1~2）；plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.5
 * （markdown-external-media 域 4 场景，续 MDX-04）；前序域 spec：
 * `apps/web/e2e/b-markdown-links-media.spec.ts`（MDX-01..03 三档 + MDL-01..04 相对链接）。
 *
 * 链路源码锚：
 * - `packages/vviewer-sanitize/src/sanitize.ts:404-423`（manual 档 IMG：src 迁
 *   data-vv-external-src + 删 src + 拦截标记 data-vv-blocked-external + title 域名提示）、
 *   `:436-484`（srcset 双分支：src 无可用加载源 → 整串迁 data-vv-external-srcset 并删
 *   srcset 属性；src 可用 → else if 分支逐候选过滤，未放行外域候选剔除）
 * - `packages/vviewer-markdown/src/enrich.ts:44-45`（VIDEO_EXTS/AUDIO_EXTS）、
 *   `:341-352`（restoreExternalMedia：回填 src 与 srcset，清 data-vv-external-src/srcset/
 *   blocked-external 与拦截 title）、`:361-372`（createExternalMediaElement：controls +
 *   preload=none + 无 autoplay + maxWidth 100%，alt→aria-label）、`:387-431`
 *   （buildExternalMediaPlaceholders：扩展名→按钮文案、点击放行路径、会话免确认集命中分支）、
 *   `:329-334`（模块级 loadedExternalSrcs 会话集 + __resetExternalMediaSessionForTest）、
 *   `:435-441`（enrichMarkdownDom 幂等：已处理挂 data-md-ext-media 代币）
 * - `apps/web/src/lib/viewer.ts:293-296`（档位 provider 装配，现读设置）、
 *   `apps/web/src/lib/stores/settings.ts:178`（缺省 manual 档——本域不需设置中心切换装置）
 * - 单测对照（行为基线，非本域实现）：`packages/vviewer-markdown/test/enrichExternalMedia.test.ts`
 *   ②③④⑤⑤a（按钮文案分流 / 回填四标记清除 / AV 元素替换 / 会话免确认两分支）、
 *   `packages/vviewer-sanitize/test/sanitizeHtml.test.ts` ①②⑥（manual 整串迁移 / 逐候选过滤）
 *
 * 装置复用：`b-markdown-html-docs-helpers.ts` 的 injectDir/openTreeFile（__vvOpenDirImpl
 * 本地管线）+ PIXEL_PNG_B64（1×1 PNG 夹具）；`helpers.ts` 的 tabNamed（tab 切换）。
 *
 * 断言口径注：
 * ① AV 分流的判据是 video/audio 元素就位（controls + preload=none + src 逐值断言）**且**
 *    img 计数 0——退化为「回填 src」的实现会留下 img（MDX-07 同此判据）；
 * ② 「占位解包」以 .md-ext-media 计数 0 为据（包内 img 由 CSS 隐藏：
 *    `.md-ext-media img { display:none }`，packages/vviewer-markdown/src/css.ts:204）；
 * ③ 会话免确认判据是「零占位按钮 + 直接带 src + 无拦截标记/title」，反向即退回逐次询问；
 * ④ srcset 双分支的两条判据分立：①号整串迁移（data-vv-external-srcset 整串在、srcset 属性不在）、
 *    ②号逐候选过滤（srcset 只剩相对候选、无 data-vv-external-srcset）；
 * ⑤ 跨文件断言按内容锚定（img 的 alt / media 元素的 aria-label 两文档取值不同），
 *    避免 tab 切换过渡窗里读到上一份文档的同名元素造成假通过；
 * ⑥ 外域请求一律 page.route mock（零出网）；阻断 SW（serviceWorkers:'block'）避免 SW 激活后
 *    其 fetch 绕过 route 触发真实 DNS 解析。
 */

test.use({ serviceWorkers: 'block' });

/** 外域媒体 mock（零出网）：图片回 1×1 PNG；音视频回空体——AV 元素 preload=none
 *  本不发起请求，mock 只作兜底防真实 DNS 解析。 */
async function mockExternalMedia(page: Page): Promise<void> {
  await page.route('**external.example.com/**', (route: Route) => {
    const url = route.request().url();
    if (url.endsWith('.png')) {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'image/png' },
        body: Buffer.from(PIXEL_PNG_B64, 'base64')
      });
    }
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
      body: ''
    });
  });
}

/** MDX-04/① 语料：同文档两件外链 AV（markdown 图片语法 → 渲染为 img 后被 sanitize 迁 src） */
const AV_MD = [
  '![视频](https://external.example.com/clip.mp4)',
  '',
  '![音频](https://external.example.com/tone.mp3)',
  ''
].join('\n');

test.describe('b-markdown-external-media 外链媒体放行面（MDX-04..07）', () => {
  test('MDX-04/① 同文档两按钮按扩展名分流（.mp4→加载视频 / .mp3→加载音频），点击后以 video/audio 元素放行（非图片回填）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockExternalMedia(page);
    await injectDir(page, [{ name: 'mdx04-av.md', content: AV_MD }]);
    await openTreeFile(page, 'mdx04-av.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });

    // 分流：两按钮文案按扩展名，aria-label 带域名 hostOf
    const btns = md.locator('.md-ext-media-load');
    await expect(btns).toHaveCount(2);
    const videoBtn = btns.filter({ hasText: '加载视频' });
    const audioBtn = btns.filter({ hasText: '加载音频' });
    await expect(videoBtn).toHaveCount(1);
    await expect(videoBtn).toHaveText('加载视频');
    await expect(videoBtn).toHaveAttribute('aria-label', '加载视频：external.example.com');
    await expect(audioBtn).toHaveCount(1);
    await expect(audioBtn).toHaveText('加载音频');
    await expect(audioBtn).toHaveAttribute('aria-label', '加载音频：external.example.com');

    // 点视频钮 → 占位被 <video> 替换（非 img 回填：视频的 img 不再是 src 回填形态）
    await videoBtn.click();
    await expect(
      md.locator('video[controls][preload="none"][src="https://external.example.com/clip.mp4"]')
    ).toHaveCount(1);
    await expect(md.locator('img[src="https://external.example.com/clip.mp4"]')).toHaveCount(0);
    await expect(md.locator('audio')).toHaveCount(0); // 音频尚未放行
    await expect(md.locator('.md-ext-media')).toHaveCount(1); // 仅音频占位仍在
    await expect(md.locator('.md-ext-media-load')).toHaveCount(1);

    // 点音频钮 → <audio> 元素就位；两件占位均退场、文档内不再有 img
    await audioBtn.click();
    await expect(
      md.locator('audio[controls][preload="none"][src="https://external.example.com/tone.mp3"]')
    ).toHaveCount(1);
    await expect(md.locator('img[src="https://external.example.com/tone.mp3"]')).toHaveCount(0);
    await expect(md.locator('img')).toHaveCount(0);
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MDX-04/② 视频独占文档：点「加载视频」后占位整体退场（.md-ext-media 计数 0、img 计数 0）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockExternalMedia(page);
    await injectDir(page, [
      { name: 'mdx04-video.md', content: '![视频](https://external.example.com/clip.mp4)\n' }
    ]);
    await openTreeFile(page, 'mdx04-video.md');
    const md = page.locator('.vv-markdown');
    await expect(md.locator('.md-ext-media-load')).toBeVisible({ timeout: 20_000 });
    await expect(md.locator('img')).toHaveCount(1); // 放行前：视频以 img 占位形态在
    await md.locator('.md-ext-media-load').click();
    await expect(
      md.locator('video[controls][preload="none"][src="https://external.example.com/clip.mp4"]')
    ).toHaveCount(1);
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(md.locator('img')).toHaveCount(0); // 元素替换：原 img 不复存在
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MDX-05 manual 档 img srcset 双分支：外域整串迁移后点击回填 + src 可用时逐候选过滤（外域候选剔除）', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockExternalMedia(page);
    await injectDir(page, [
      {
        name: 'mdx05-srcset.md',
        content: [
          '<img src="https://external.example.com/pic.png" srcset="https://external.example.com/pic2.png 2x" alt="p">',
          '',
          '<img src="./local.png" srcset="https://external.example.com/pic2.png 2x, ./local.png 1x">',
          ''
        ].join('\n')
      }
    ]);
    await openTreeFile(page, 'mdx05-srcset.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 20_000 });
    const imgs = md.locator('img');
    await expect(imgs).toHaveCount(2);
    const img1 = imgs.nth(0); // ① 外域 src + 外域 srcset（文档序第一位，alt="p"）
    const img2 = imgs.nth(1); // ② 相对 src + 混合候选 srcset（无 alt 属性）
    await expect(img1).toHaveAttribute('alt', 'p');
    await expect(img2).not.toHaveAttribute('alt');

    // ① 整串迁移分支：DOM 无 src/srcset，整串进 data-vv-external-srcset
    await expect(img1).not.toHaveAttribute('src');
    await expect(img1).not.toHaveAttribute('srcset');
    await expect(img1).toHaveAttribute('data-vv-external-src', 'https://external.example.com/pic.png');
    await expect(img1).toHaveAttribute(
      'data-vv-external-srcset',
      'https://external.example.com/pic2.png 2x'
    );
    await expect(img1).toHaveAttribute('data-vv-blocked-external', '1');

    // ② 逐候选过滤分支：src 在场（相对路径）→ srcset 只剩相对候选，外域候选被剔除
    await expect(img2).toHaveAttribute('src', './local.png');
    await expect(img2).toHaveAttribute('srcset', './local.png 1x');
    await expect(img2).not.toHaveAttribute('data-vv-external-srcset');
    await expect(img2).not.toHaveAttribute('data-vv-external-src');
    await expect(img2).not.toHaveAttribute('data-vv-blocked-external');

    // ② 不在占位语义内：全文档仅 ① 带按钮（占位包装内恰 1 个 img = ①）
    await expect(md.locator('.md-ext-media-load')).toHaveCount(1);
    await expect(md.locator('.md-ext-media img')).toHaveCount(1);

    // 点「加载图片」→ src 与 srcset 两属性同时恢复，拦截标记与 title 清除，占位解包
    await md.locator('.md-ext-media-load').click();
    await expect(img1).toHaveAttribute('src', 'https://external.example.com/pic.png');
    await expect(img1).toHaveAttribute('srcset', 'https://external.example.com/pic2.png 2x');
    await expect(img1).not.toHaveAttribute('data-vv-external-src');
    await expect(img1).not.toHaveAttribute('data-vv-external-srcset');
    await expect(img1).not.toHaveAttribute('data-vv-blocked-external');
    await expect(img1).not.toHaveAttribute('title');
    await expect(md.locator('.md-ext-media')).toHaveCount(0);
    await expect(md.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MDX-06 manual 档会话免确认（图片分支）：同 src 跨文件二次渲染直接回填 src、不再出占位按钮', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await mockExternalMedia(page);
    await injectDir(page, [
      { name: 'md-a.md', content: '![外域图](https://external.example.com/pic.png)\n' },
      { name: 'md-b.md', content: '![同一外域图](https://external.example.com/pic.png)\n' }
    ]);
    await openTreeFile(page, 'md-a.md');
    const mdA1 = page.locator('.vv-markdown');
    await expect(mdA1.locator('.md-ext-media-load')).toBeVisible({ timeout: 20_000 });
    await mdA1.locator('.md-ext-media-load').click();
    await expect(mdA1.locator('img[alt="外域图"]')).toHaveAttribute(
      'src',
      'https://external.example.com/pic.png'
    );

    // md-b：同 src 命中会话免确认集 → 直接回填，不再询问
    await openTreeFile(page, 'md-b.md');
    const mdB = page.locator('.vv-markdown');
    const imgB = mdB.locator('img[alt="同一外域图"]');
    await expect(imgB).toHaveAttribute('src', 'https://external.example.com/pic.png', {
      timeout: 20_000
    });
    await expect(imgB).not.toHaveAttribute('data-vv-external-src');
    await expect(imgB).not.toHaveAttribute('data-vv-blocked-external');
    await expect(imgB).not.toHaveAttribute('title');
    await expect(mdB.locator('.md-ext-media')).toHaveCount(0);
    await expect(mdB.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(imgB).toBeVisible();
    await expect(mdB.locator('img[alt="外域图"]')).toHaveCount(0); // md-a 的内容已退场

    // md-a 的放行结果不受影响（切回仍带 src，且不再出占位按钮）
    await tabNamed(page, 'md-a.md').click();
    const mdA2 = page.locator('.vv-markdown');
    const imgA = mdA2.locator('img[alt="外域图"]');
    await expect(imgA).toHaveAttribute('src', 'https://external.example.com/pic.png', {
      timeout: 20_000
    });
    await expect(mdA2.locator('.md-ext-media')).toHaveCount(0);
    await expect(mdA2.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });

  test('MDX-07 manual 档 AV 源的会话免确认替换分支：img → video 元素替换（非回填 src）', async ({ page }) => {
    test.setTimeout(60_000);
    await mockExternalMedia(page);
    await injectDir(page, [
      { name: 'md-a.md', content: '![视频](https://external.example.com/clip.mp4)\n' },
      { name: 'md-b.md', content: '![同一视频](https://external.example.com/clip.mp4)\n' }
    ]);
    await openTreeFile(page, 'md-a.md');
    await expect(page.locator('.vv-markdown .md-ext-media-load')).toBeVisible({ timeout: 20_000 });
    await page.locator('.vv-markdown .md-ext-media-load').click(); // 首放行 → 建立会话免确认集
    await expect(
      page.locator(
        '.vv-markdown video[controls][preload="none"][src="https://external.example.com/clip.mp4"]'
      )
    ).toHaveCount(1);

    // md-b：同 src 命中会话免确认集 → AV 走元素替换（img.replaceWith(video)）
    await openTreeFile(page, 'md-b.md');
    const mdB = page.locator('.vv-markdown');
    await expect(
      mdB.locator(
        'video[aria-label="同一视频"][controls][preload="none"][src="https://external.example.com/clip.mp4"]'
      )
    ).toHaveCount(1);
    await expect(mdB.locator('img')).toHaveCount(0); // 元素替换：原 img 已被换掉（回填实现则为 1）
    await expect(mdB.locator('.md-ext-media')).toHaveCount(0);
    await expect(mdB.locator('.md-ext-media-load')).toHaveCount(0);
    await expect(mdB.locator('video[aria-label="视频"]')).toHaveCount(0); // md-a 的内容已退场
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });
});
