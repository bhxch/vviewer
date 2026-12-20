import { expect, test, type TestInfo } from '@playwright/test';
import { FONT_PRESETS } from '../src/lib/fontPresets';
import { fetchReal, realReachable } from './realResources';

/**
 * b-real-fonts 真实字体 e2e（spec 2026-12-21-e2e-real-resource-coverage §4.3）。
 *
 * 口径：
 * - 真实字体字节在 Node 侧用 `realResources` helper 按 URL 运行期抓取（不提交二进制），
 *   经 `page.route` 下发真实字节走完整产品管线；
 * - 用到 `page.route` 的用例一律 `test.use({ serviceWorkers: 'block' })`；
 * - 真实资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取——WTS-01 先例）；
 * - 网络不可达 → `test.skip(true, 原因)`；探测只判网络可达（任何 HTTP 响应都算可达），
 *   资源 404 由用例断言红灯而非被 skip 掩盖。
 *
 * 场景清单（本文件）：FNT-25 真实字体来源健康检查（Task 3 续 FNT-21..24/26）。
 */

/** 真实资源用例仅 chromium project 执行（与视口无关；避免双 project 重复抓取，WTS-01 先例）。 */
function skipNonChromium(testInfo: TestInfo): void {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '真实字体资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取）'
  );
}

test.describe('b-real-fonts 真实字体生效与来源健康（FNT-21..）', () => {
  // SW 屏蔽：route 拦截外部资源请求时 SW fetch handler 放行的请求不进页面网络栈
  // （b-fonts.spec.ts 同口径）。
  test.use({ serviceWorkers: 'block' });

  // FNT-25：真实字体来源健康检查——逐条 fetchReal 7 个预设的全部 14 个源 URL
  // （jsdelivr / unpkg / npmmirror 三源），断言 200 且 content-type 为字体/CSS，
  // woff2 字节长度 > 1000。把「源 URL 漂移」（如 single 型缺 @ 版本段 404）变成
  // 确定性红灯。
  test('FNT-25: 字体预设 7 族 14 源真实可达与内容类型正确（真网，skipIf offline）', async ({}, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(120_000);

    const probeUrl = 'https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/package.json';
    if (!(await realReachable(probeUrl))) {
      test.skip(true, '离线：真实字体源不可达');
    }

    // 对 FONT_PRESETS 全部预设的全部 sources 逐条抓取（7 族：css 型 3 族 ×3 源 +
    // single 型 4 族 ×2 源，实为 17 条源；标题中「14 源」沿 spec/plan 既定文案）
    const sources = FONT_PRESETS.flatMap((preset) =>
      preset.sources.map((source) => ({
        family: preset.family,
        kind: preset.kind,
        label: source.label,
        url: source.url
      }))
    );
    expect(sources.length, 'FONT_PRESETS 源清单不得为空').toBeGreaterThan(0);

    for (const source of sources) {
      const res = await fetchReal(source.url, { timeoutMs: 20_000 });
      const tag = `${source.family} ${source.label} ${source.url}`;
      expect(res.status, `${tag} 状态码`).toBe(200);
      const contentType = (res.headers['content-type'] ?? '').toLowerCase();
      if (source.url.endsWith('.woff2')) {
        expect(contentType, `${tag} content-type 应为字体形态`).toContain('font');
        expect(res.body.length, `${tag} woff2 字节长度应 > 1000`).toBeGreaterThan(1000);
      } else {
        expect(source.url.endsWith('.css'), `${tag} 非 woff2 源应为 .css`).toBe(true);
        expect(contentType, `${tag} content-type 应为 CSS 形态`).toContain('css');
      }
    }
  });
});
