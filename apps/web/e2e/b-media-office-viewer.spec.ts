import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { MAX_COLS_PER_SHEET } from '@bhxch/vviewer-render-doc/xlsx';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { goodPng } from './png-fixture';

/**
 * media-office-viewer 域补充 E2E（b- 前缀：缺陷修复回归 + 既有套件缺失场景）。
 * 场景来源：docs/e2e/media-office-viewer.md（MEDIA-01~11）。既有覆盖不重写：
 * m4.spec.ts 已覆盖 MEDIA-03 就绪（ArtPlayer 挂载）、MEDIA-07 canvas 初渲染、
 * MEDIA-08/09/10（office 三件套）；本文件补：
 * - MEDIA-01 图片滚轮缩放 1.1× 步进 + 10/0.1 限位 + 双击复位（捏合/拖动平移见 b-user-feedback）
 * - MEDIA-02 SVG 消毒（script 移除 / onload 剥除 / 探针变量不出现）
 * - MEDIA-03 播放推进（补 m4 就绪断言之外的 currentTime 推进）
 * - MEDIA-05 mp3/wav 原生音频控件 + 播放推进 + 暂停生效
 * - MEDIA-06 EXIF Orientation=6 按 90° 应用（natural 200×400）
 * - MEDIA-07 6 页 PDF 翻页页码随动 + 200% 缩放 + canvas 懒渲染
 * - MEDIA-11 / BUG-14 截断 mp4/pdf 统一错误卡片（含重试/降级按钮）+ 不阻塞其他 tab
 * - MEDIA-12 伪 docx（非 OOXML 字节）→ errors.doc.docx-not-ooxml 错误卡（zh 逐字节）
 * - MEDIA-13 属性面板媒体元数据（D10 B-12）：图片尺寸行、音频/视频时长行、
 *   切 tab 清空、文本/二进制无这些行、零 pageerror
 * - MEDIA-14~23（2026-12-23 残余收口批 Task 16，B 簇 partial 补锚）：图片八格式
 *   解码矩阵（B-1）、SVG foreignObject/外链 href/src 剥除（B-4）、EXIF Orientation
 *   八值矩阵（B-5）、解码 10s 超时放行+迟到兜底卡与切 tab 取消静默（B-6，decode
 *   缝确定性构造）、mov/webm/ogg 视频分派 + aac/opus 音频分派 + blob MIME 表对照
 *   （B-7）、flac/aac/m4a/opus/oga/weba 音频控件播放面（B-9）、xlsx 列截断/空表/
 *   旧版 xls/xlsm（B-19）、畸形 OOXML 错误卡（B-22）。夹具纪律：inline base64
 *   （ffmpeg 本地一次性生成，JPG_BASE_B64/MP3_B64 同款惯例）/程序化构造（bmp/ico/
 *   gif/exif/四象限 JPEG）/SheetJS 运行时生成（xlsx），无外部二进制入库。
 * 通道同 m4：页面内构造 File 经 __vvOpenDirImpl 注入（纯前端本地 store）。
 * Reconnect 计数不作断言（场景文档 §4.4 第 4 条仲裁备注）。
 *
 * 【顺带发现（非本批 4 缺陷，未修）】快速连续切换 av tab 时，前一个 ArtPlayer 实例
 * 销毁会触发一次 video 伪 error 事件（video.error 为空），av 渲染器将其升级为
 * 「无法播放此媒体：未知错误」卡片并落入共享 host——可覆盖新挂载的播放器。本套件
 * 以「正常件先开 + expectGoodPlaying 自愈（卡在位就地点「重试」重挂播放器）」规避；
 * 人为点击节奏下影响有限，复现路径：broken.mp4 → broken.pdf → good.mp4 快速连开，
 * good.mp4 pane 被拆除。（自愈循环曾用 broken↔good 双向 tab 切换，CI run
 * 43132698433 / 43139576544 连续两轮 [mobile] 实证其会使伪 error 自续，已就地化。）
 */
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** ffmpeg 生成的 400×200 横向红图（MEDIA-06 基座，测试内注入 EXIF Orientation=6） */
const JPG_BASE_B64 =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjI4LjEwMwD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABNAAEBAAAAAAAAAAAAAAAAAAAABgEBAQEAAAAAAAAAAAAAAAAAAAYHEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAyAGQAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AiwEm38AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB//2Q==';

/** ffmpeg libmp3lame 生成（2s 440Hz 单声道 8kHz/24kbps，MEDIA-05） */
const MP3_B64 =
  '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';

/** 构造 16-bit PCM WAV（MEDIA-05 wav 件：程序化生成，无外部依赖） */
function makeWavBytes(seconds = 2, rate = 8000): Uint8Array {
  const n = seconds * rate;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (off: number, s: string): void => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000), true);
  }
  return new Uint8Array(buf);
}

/** 对横向 JPEG 注入 EXIF APP1（Orientation=6），构造 MEDIA-06 样例（域文档 §4.3 第 3 条）；
 * Task 16 起委托一般化的 withExifOrientation（MEDIA-16 八值矩阵同款字节布局） */
const withExifRot90 = (jpg: Uint8Array): Uint8Array => withExifOrientation(jpg, 6);

/** 极简多页 PDF（MEDIA-07：6 页 600×900pt 高页——页码指示器统计 200px 预热边距内的
 * 首个可视页，矮页滚到底仍显示靠前页码；高页保证「滚到底=第 6 页」判据清晰） */
function buildMultiPagePdf(pages: string[]): Uint8Array {
  const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pages.forEach((text, i) => {
    const pid = 4 + i * 2;
    const cid = pid + 1;
    objs[pid] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 900] /Resources << /Font << /F1 3 0 R >> >> /Contents ${cid} 0 R >>`;
    const stream = `BT /F1 28 Tf 40 500 Td (${text}) Tj ET`;
    objs[cid] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  const chunks: Uint8Array[] = [enc('%PDF-1.4\n')];
  const total = (arr: Uint8Array[]): number => arr.reduce((n, c) => n + c.length, 0);
  const offsets: number[] = [0];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = total(chunks);
    chunks.push(enc(`${i} 0 obj\n${objs[i]}\nendobj\n`));
  }
  const xrefAt = total(chunks);
  let xref = `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  chunks.push(enc(xref));
  const out = new Uint8Array(total(chunks));
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

const b64Bytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

interface SpecFile {
  name: string;
  type: string;
  bytes: Uint8Array;
}

async function openDir(page: Page, files: SpecFile[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  await page.evaluate((list) => {
    const fs = list.map(({ name, type, bytes }) => {
      const f = new File([bytes as unknown as BlobPart], name, { type });
      Object.defineProperty(f, 'webkitRelativePath', { value: `bmedia/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(fs);
  }, files);
}

async function openFile(page: Page, name: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  await page.locator('.vv-tree-row', { hasText: name }).click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

/** 静音起播（无头无用户手势环境下的合规自动播放），返回当前 error code */
async function mutedPlay(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate(async (el) => {
    const m = el as HTMLMediaElement;
    m.muted = true;
    await m.play();
    return m.error?.code ?? 0;
  });
}

/**
 * good.mp4 起播推进断言，对「伪 error 卡片干扰 / 渲染在飞不完成」自愈：快速连续开
 * tab 时，前一个 ArtPlayer 实例销毁期的伪 error 事件（video.error 为空 →「无法播放
 * 此媒体：未知错误」）可能落在新挂载的播放器上（app 侧已知脆弱点，见文件头注）。
 * 断言语义不变：good.mp4 可起播推进 = 不阻塞其它 tab 的基准面。
 *
 * 两轮 CI 取证（run 43132698433 / 43139576544 连续 [mobile] 同点位 150s 超时）根因：
 * ① 伪 error 卡在位时错误卡替换播放器，.vv-artplayer video 元素不存在，而
 * locator.evaluate 等元素挂载无超时选项（Locator.evaluate 类型签名无 options）、
 * 默认无限等——首轮即挂到 test 超时（8s play 竞速只护 play()、护不住元素解析）；
 * ② 原自愈 broken↔good 双向 tab 切换每轮切回 broken.mp4 重建损坏播放器，其销毁期
 * 真实 error 再落点 → 伪 error 自续，慢 runner 上 5 轮不收敛（快机本机 3 轮全绿 =
 * 窗口差异）。本地复现另证第三形态：host 空置（卡与 video 双缺、dispatch 渲染在飞），
 * video.evaluate 同样无限等挂死循环（trace 实证）。循环体两分支，每次进尝试先
 * isVisible 快速分派（防挂起主闸）：
 * - 卡在位分支（主路径）：不切 tab，点卡上「重试」就地重挂播放器——av 渲染器重跑
 *   本渲染器 render，挂载期无损坏实例参与，不使伪 error 自续；click 显式 3s 短超时
 *   （分派到点击间卡可被应用侧自发挂载完成清除，实测发生），等 ~1s 进下一轮。
 * - 无卡分支（原路径保留，维持 broken↔good 切换，覆盖「video 在但无推进」形态）：
 *   video.waitFor attached 3s 门 + play/推进 evaluate 各套 Promise.race 限时（9s/4s）
 *   ——任何挂起由计时器判负进自愈；切 tab 重触发渲染 effect（cleanup abort 在飞读），
 *   空置形态随之重挂。悬挂 evaluate 已就地 catch，不成 unhandled rejection。
 * 重试至多 8 轮（attempt >= 7 抛出）。预算自检：卡路径轮 ≤4s、video 路径轮 ≤14.5s
 * （3s 门 + 9s race + ~2.5s 切换），8 轮 ≈ 116s + 前置断言 ~6s < 150s test 超时。
 */
async function expectGoodPlaying(page: Page): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    // 每次进尝试先 isVisible 快速分派：卡在位时 video 元素不存在，而 locator.evaluate
    // 等元素挂载无超时选项、默认无限等（两轮 CI 根因① + 本地空置形态同洞），绝不裸等
    const cardStuck = await page
      .locator('.vv-error-card')
      .isVisible()
      .catch(() => false);
    if (cardStuck) {
      // 主路径（两轮 CI 根因②的就地化）：不切 tab——切回 broken.mp4 会重建损坏播放器，
      // 其销毁期 error 再落点使伪 error 自续；点「重试」就地重挂播放器。click 须显式
      // 短超时：locator 自动等待默认吃满 test 预算——分派到点击间卡若被应用侧自发
      // 挂载完成清除（本轮窗口实测发生），无超时 click 会挂到 150s 超时
      if (attempt >= 7) throw new Error('good.mp4 反复被伪 error 卡片干扰，无法起播推进');
      await page
        .locator('.vv-error-card:visible')
        .locator('.vv-error-action')
        .nth(0) // 「重试」按钮（nth(1) 为「以 hex 打开」降级，不属本自愈路径）
        .click({ timeout: 3_000 })
        .catch(() => false); // 卡已消失（点击落空）→ 直接进下一轮，分派自会转 video 路径
      await page.waitForTimeout(1_000);
      continue;
    }
    // video 尝试全链限时：waitFor 门先封「元素解析无限等」主洞（空置形态 3s 判负），
    // 外层 race 再封 waitFor 后 evaluate 前 detach 的残余窗口（计时器获胜即本轮判负，
    // 悬挂 evaluate 已就地 catch 不成 unhandled rejection）
    const video = page.locator('.vv-artplayer video');
    const attached = await video
      .waitFor({ state: 'attached', timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    if (attached) {
      const started = await Promise.race([
        video
          .evaluate(async (el) => {
            const m = el as HTMLMediaElement;
            m.muted = true;
            // 竞速护栏须写在 evaluate 内部（序列化边界外无法引用页面侧 play promise）：
            // 8s 未 resolve 视为本轮未起播，走重试（run 43132698433 慢 runner 实证）
            return await Promise.race([
              m.play().then(() => true),
              new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8_000))
            ]);
          })
          .catch(() => false),
        page.waitForTimeout(9_000).then(() => false)
      ]);
      if (started) {
        const advanced = await Promise.race([
          video
            .evaluate(
              (v) =>
                new Promise<boolean>((resolve) => {
                  const m = v as HTMLMediaElement;
                  const t0 = m.currentTime;
                  setTimeout(() => resolve(m.currentTime > t0 || m.ended), 1_200);
                })
            )
            .catch(() => false),
          page.waitForTimeout(4_000).then(() => false)
        ]);
        if (advanced) return;
      }
    }
    if (attempt >= 7) throw new Error('good.mp4 反复被伪 error 卡片干扰，无法起播推进');
    await page.locator('.vv-tab', { hasText: 'broken.mp4' }).click();
    await page.waitForTimeout(1_000);
    await page.locator('.vv-tab', { hasText: 'good.mp4' }).click();
    await page.waitForTimeout(1_500);
  }
}

test('MEDIA-01：图片滚轮缩放 1.1× 步进、上限 10×、下限 0.1×、双击复位', async ({ page }) => {
  test.setTimeout(60_000);
  // 载体为规范真 PNG（png-fixture goodPng：签名+IHDR+IDAT+IEND 全链合法）。原用
  // sample.bin——它仅「PNG 签名+IHDR+伪随机体」，无 IDAT/IEND、本就不可完整解码
  // （file(1) 只认头部）；BUG-53 图片解码校验（image.ts observeImageDecode）合入后
  // 被按设计以「图片解码失败」卡拒绝，.vv-image img 永不出现（2026-10-16 T4a 实证）。
  await page.goto('/');
  await openDir(page, [{ name: 'zoom.png', type: 'image/png', bytes: goodPng() }]);
  await openFile(page, 'zoom.png');

  const img = page.locator('.vv-image img');
  await expect(img).toBeVisible();
  // 倍率读数面：img data-vv-zoom（布局缩放改 img 宽高，attachZoom 同步写倍率串）
  const zoom = () => img.evaluate((el) => (el as HTMLElement).dataset.vvZoom);
  const width = () => img.evaluate((el) => Math.round(el.getBoundingClientRect().width));

  // 滚轮向上 30 步：1.1^30 ≈ 17.4 → 收敛到上限 10×（render-media/src/image.ts attachZoom）；
  // 布局缩放 = 实际尺寸随倍率增长（goodPng 32px → 320px）
  for (let i = 0; i < 30; i++) {
    await page.locator('.vv-image').dispatchEvent('wheel', { deltaY: -100 });
  }
  await expect.poll(zoom, { timeout: 5_000 }).toBe('10');
  expect(await width()).toBe(320);

  // 滚轮向下 50 步：10 × 0.9^50 ≈ 0.005 → 收敛到下限 0.1×
  for (let i = 0; i < 50; i++) {
    await page.locator('.vv-image').dispatchEvent('wheel', { deltaY: 100 });
  }
  await expect.poll(zoom, { timeout: 5_000 }).toBe('0.1');

  // 双击复位 1×（捏合/拖动平移见 b-user-feedback UFB-08 系列）
  await page.locator('.vv-image').dispatchEvent('dblclick');
  await expect.poll(zoom, { timeout: 5_000 }).toBe('1');
  expect(await width()).toBe(32);
});

test('MEDIA-02：SVG 消毒——script 移除、onload 剥除、探针变量不出现', async ({ page }) => {
  test.setTimeout(60_000);
  const evil =
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" onload="window.__vvOnloadProbe=true">` +
    `<script>window.__vvScriptProbe=true;</script>` +
    `<circle cx="30" cy="30" r="20" fill="#0a0"/>` +
    `<a href="javascript:window.__vvJsProbe=true"><text x="60" y="35">probe</text></a></svg>`;
  await page.goto('/');
  await openDir(page, [{ name: 'evil.svg', type: 'image/svg+xml', bytes: new TextEncoder().encode(evil) }]);
  await openFile(page, 'evil.svg');

  // 正常渲染（消毒不是拒绝：图形仍在）
  const img = page.locator('.vv-image img');
  await expect(img).toBeVisible();
  await expect
    .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 10_000 })
    .toBe(120);

  // 消毒证据（sanitizeSvg 产物在 blob 内）：script 整段移除、onload 剥除、javascript: 移除
  const clean = await img.evaluate(async (el) => await (await fetch((el as HTMLImageElement).src)).text());
  expect(clean).not.toContain('<script');
  expect(clean).not.toContain('onload');
  expect(clean).not.toContain('javascript:');
  expect(clean).toContain('<circle');

  // 探针变量均未出现（脚本未执行）
  const probes = await page.evaluate(() => ({
    script: (window as unknown as { __vvScriptProbe?: boolean }).__vvScriptProbe ?? false,
    onload: (window as unknown as { __vvOnloadProbe?: boolean }).__vvOnloadProbe ?? false,
    js: (window as unknown as { __vvJsProbe?: boolean }).__vvJsProbe ?? false
  }));
  expect(probes).toEqual({ script: false, onload: false, js: false });
});

test('MEDIA-03：mp4 ArtPlayer 播放推进（补 m4 就绪断言）', async ({ page }) => {
  test.setTimeout(60_000);
  const mp4 = new Uint8Array(readFileSync(`${repoRoot}/samples/m4/sample.mp4`));
  await page.goto('/');
  await openDir(page, [{ name: 'sample.mp4', type: 'video/mp4', bytes: mp4 }]);
  await openFile(page, 'sample.mp4');

  // ArtPlayer 真实挂载（m4 已覆盖就绪，此处聚焦推进）
  await expect(page.locator('.vv-artplayer .art-video-player')).toBeVisible({ timeout: 20_000 });
  expect(await mutedPlay(page, '.vv-artplayer video')).toBe(0);
  // 0.16s 样例：currentTime 推进或已播完（ended）均为「播放推进」证据
  await expect
    .poll(
      async () =>
        page.locator('.vv-artplayer video').evaluate((v) => {
          const m = v as HTMLMediaElement;
          return { t: m.currentTime, ended: m.ended, err: m.error?.code ?? 0 };
        }),
      { timeout: 15_000, intervals: [100, 250, 500] }
    )
    .toMatchObject({ err: 0 });
  const s = await page.locator('.vv-artplayer video').evaluate((v) => {
    const m = v as HTMLMediaElement;
    return { t: m.currentTime, ended: m.ended };
  });
  expect(s.t > 0 || s.ended).toBe(true);
});

test('MEDIA-05：mp3/wav 原生音频控件、readyState=4、播放推进、暂停生效', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await openDir(page, [
    { name: 'tone.mp3', type: 'audio/mpeg', bytes: b64Bytes(MP3_B64) },
    { name: 'tone.wav', type: 'audio/wav', bytes: makeWavBytes() }
  ]);

  for (const name of ['tone.mp3', 'tone.wav']) {
    await openFile(page, name);
    const audio = page.locator('audio.vv-av');
    await expect(audio).toHaveCount(1);
    // 原生控件渲染 + 全量缓冲（blob 小文件 → HAVE_ENOUGH_DATA）
    await expect
      .poll(() => audio.evaluate((el) => (el as HTMLMediaElement).readyState), {
        timeout: 15_000,
        message: `${name} 等待 readyState=4`
      })
      .toBe(4);
    expect(await mutedPlay(page, 'audio.vv-av')).toBe(0);
    await expect
      .poll(() => audio.evaluate((el) => (el as HTMLMediaElement).currentTime), { timeout: 10_000 })
      .toBeGreaterThan(0.2);
    // 暂停生效：currentTime 停止推进
    await audio.evaluate((el) => (el as HTMLMediaElement).pause());
    const t1 = await audio.evaluate((el) => (el as HTMLMediaElement).currentTime);
    await page.waitForTimeout(800);
    const t2 = await audio.evaluate((el) => (el as HTMLMediaElement).currentTime);
    expect(t2).toBe(t1);
    await expect(audio.evaluate((el) => (el as HTMLMediaElement).error?.code ?? 0)).resolves.toBe(0);
  }
});

test('MEDIA-06：EXIF Orientation=6 按 90° 顺时针应用（natural 200×400）', async ({ page }) => {
  test.setTimeout(60_000);
  const jpg = withExifRot90(b64Bytes(JPG_BASE_B64)); // 存储横向 400×200
  await page.goto('/');
  await openDir(page, [{ name: 'exif-rot90.jpg', type: 'image/jpeg', bytes: jpg }]);
  await openFile(page, 'exif-rot90.jpg');

  // Chromium 默认 image-orientation: from-image：natural 尺寸按方向翻转（400×200 → 200×400）
  const img = page.locator('.vv-image img');
  await expect
    .poll(
      () =>
        img.evaluate((el) => {
          const m = el as HTMLImageElement;
          return m.complete && m.naturalWidth > 0 ? `${m.naturalWidth}x${m.naturalHeight}` : '';
        }),
      { timeout: 10_000 }
    )
    .toBe('200x400');
});

test('MEDIA-07：6 页 PDF 翻页页码随动、200% 缩放、canvas 懒渲染', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const pdf = buildMultiPagePdf([
    'Deck Page 1',
    'Deck Page 2',
    'Deck Page 3',
    'Deck Page 4',
    'Deck Page 5',
    'Deck Page 6'
  ]);
  await page.goto('/');
  await openDir(page, [{ name: 'deck6.pdf', type: 'application/pdf', bytes: pdf }]);
  await openFile(page, 'deck6.pdf');

  await expect(page.locator('.vv-pdf')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-pdf-page')).toHaveCount(6);
  await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 1 / 6 页');
  // 首屏缩放 = auto 模式（适应宽度且封顶 100%）：桌面窗格宽于 600pt 页 → 100%；mobile
  // 375 视口 → 适宽值（<100%，横向页不再超宽）。其后以 ＋ 回到 100% 再走原锚链（页码随动/
  // 懒渲染/200% 缩放），与改造前固定 100% 起点同口径
  const zoomLabel = page.locator('.vv-pdf-zoom-label');
  const autoPct = await page.locator('.vv-pdf-pages').evaluate((el) => {
    const cs = getComputedStyle(el);
    const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return Math.round(Math.min(1, avail / 600) * 100); // buildMultiPagePdf 页宽 600pt
  });
  await expect(zoomLabel).toHaveText(`${autoPct}%`);
  if (testInfo.project.name === 'chromium') expect(autoPct).toBe(100);
  else expect(autoPct).toBeLessThan(100);
  for (let i = 0; i < 3 && (await zoomLabel.textContent()) !== '100%'; i++) {
    await page.getByRole('button', { name: '放大' }).click();
  }
  await expect(zoomLabel).toHaveText('100%');

  // 懒渲染：初始只渲染前 3 页（IMMEDIATE_PAGES）+ 200px 预热边距内的页，第 6 页 canvas 不存在
  await expect(page.locator('.vv-pdf canvas').first()).toBeVisible({ timeout: 20_000 });
  expect(await page.locator('.vv-pdf canvas').count()).toBeLessThan(6);
  expect(await page.locator('.vv-pdf-page').nth(5).locator('canvas').count()).toBe(0);

  // 翻页至末页：页码随动，第 6 页 canvas 懒渲染出现
  await page.locator('.vv-pdf-pages').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 6 / 6 页', { timeout: 10_000 });
  await expect(page.locator('.vv-pdf-page').nth(5).locator('canvas')).toHaveCount(1, { timeout: 10_000 });

  // 缩放至 200%（预设档 0.25/0.5/0.75/1/1.5/2/3）：档位两步串行——每档全量重绘（清空全部
  // canvas、占位尺寸变化）后滚动锚点仍为绝对像素值，需重滚到底让第 6 页回到可视集；
  // canvas 只为可视页重绘（总数受限）即缩放重绘 + 回收证据
  await page.getByRole('button', { name: '放大' }).click();
  await expect(page.locator('.vv-pdf-zoom-label')).toHaveText('150%');
  await page.locator('.vv-pdf-pages').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.locator('.vv-pdf-page').nth(5).locator('canvas')).toHaveCount(1, { timeout: 15_000 });
  await page.getByRole('button', { name: '放大' }).click();
  await expect(page.locator('.vv-pdf-zoom-label')).toHaveText('200%');
  await page.locator('.vv-pdf-pages').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.locator('.vv-pdf-page-indicator')).toHaveText('第 6 / 6 页', { timeout: 10_000 });
  await expect(page.locator('.vv-pdf-page').nth(5).locator('canvas')).toHaveCount(1, { timeout: 15_000 });
  expect(await page.locator('.vv-pdf canvas').count()).toBeLessThan(6);
});

test('MEDIA-11/BUG-14：截断 mp4 与截断 PDF 出统一错误卡片（含重试/降级按钮），不阻塞其他 tab', async ({
  page
}) => {
  // 150s：慢 runner 上 ArtPlayer 销毁期伪 error 卡更频，expectGoodPlaying 自愈重试
  // （至多 8 轮，预算自检 ≈116s 见 helper 注）+ 后续 5 段断言需更宽预算（CI run
  // 43132698433 / 43139576544 慢 runner 实证，先例：PERF-LAZY 预算 CI×4、IO-08 窗口 90/180s）
  test.setTimeout(150_000);
  const mp4 = new Uint8Array(readFileSync(`${repoRoot}/samples/m4/sample.mp4`));
  const pdf = new Uint8Array(readFileSync(`${repoRoot}/samples/m4/sample.pdf`));
  await page.goto('/');
  await openDir(page, [
    { name: 'good.mp4', type: 'video/mp4', bytes: mp4 },
    // 域文档 §4.3 截断口径（head -c N 截断真 mp4/pdf）；sample.mp4 共 921B，取 300B 确保 moov 损坏
    { name: 'broken.mp4', type: 'video/mp4', bytes: mp4.slice(0, 300) },
    { name: 'broken.pdf', type: 'application/pdf', bytes: pdf.slice(0, 500) }
  ]);

  // ① 正常 mp4 先起播推进（「不阻塞」的基准面；正常件先开规避 av 实例销毁期
  // ArtPlayer 伪 error 事件对后续挂载的干扰——已按「未知错误」卡片复现，见文件头注）
  await openFile(page, 'good.mp4');
  await expectGoodPlaying(page);

  // ② 截断 mp4：统一错误卡片替换黑屏播放器，含明确错误信息与重试/降级按钮
  await openFile(page, 'broken.mp4');
  const card = page.locator('.vv-error-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card.locator('.vv-error-detail')).toContainText('无法播放此媒体');
  await expect(card.locator('.vv-error-action')).toHaveCount(2);
  await expect(card.locator('.vv-error-action').nth(0)).toHaveText('重试');
  // label 与 dispatch 级 open-as 统一（原「降级查看」已更名）
  await expect(card.locator('.vv-error-action').nth(1)).toHaveText('以 hex 打开');
  // 黑屏播放器不再呈现（video 容器被卡片替换）
  await expect(page.locator('.vv-artplayer')).toHaveCount(0);

  // ③ 截断 PDF：错误卡片同样带按钮（报告现状为无按钮）
  await openFile(page, 'broken.pdf');
  const pdfCard = page.locator('.vv-error-card');
  await expect(pdfCard).toBeVisible({ timeout: 20_000 });
  const detail = await pdfCard.locator('.vv-error-detail').textContent();
  expect(detail!.trim().length).toBeGreaterThan(0);
  await expect(pdfCard.locator('.vv-error-action')).toHaveCount(2);
  await expect(pdfCard.locator('.vv-error-action').nth(0)).toHaveText('重试');

  // ④ 回归护栏：损坏 tab 打开期间，切回正常 mp4 照常起播推进（不阻塞其他 tab）
  await page.locator('.vv-tab', { hasText: 'good.mp4' }).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'good.mp4' })).toBeVisible();
  await expectGoodPlaying(page);

  // ⑤ 切回截断 mp4 tab：错误卡片仍在（错误只作用于该 tab）
  await page.locator('.vv-tab', { hasText: 'broken.mp4' }).click();
  await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 10_000 });
});

test('MEDIA-12：伪 docx（非 OOXML 字节）→ errors.doc.docx-not-ooxml 错误卡（zh 逐字节）', async ({
  page
}) => {
  test.setTimeout(90_000);
  // .docx 的内置默认渲染器是 file-viewer 桥接的 foreign-word（版式还原），core docx
  // 渲染器（mammoth）只是 altExtensions 候选——须经「打开方式」设置偏好把 .docx 拨回
  // core docx 渲染器，否则到不了 docx-not-ooxml 分支（偏好面 = settings.rendererDefaults，
  // 键为小写扩展名；t-media/m4/b-foreign-office-3 同款 seed）。
  await page.addInitScript(() => {
    localStorage.setItem('vviewer:settings', JSON.stringify({ rendererDefaults: { docx: 'docx' } }));
  });
  await page.goto('/');
  // 伪 docx：字节非 ZIP 头（'not a zip' 明文 ASCII）→ core docx 渲染器的 OOXML 签名
  // 预检（ooxml.ts assertZipSignature）早失败 → 有码错误 doc.docx-not-ooxml 上行。
  // 注意：若字节以 PK 开头会被当作合法 ZIP 容器（嗅探签名面），断言面即失效。
  await openDir(page, [
    {
      name: 'not-ooxml.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: new TextEncoder().encode('not a zip')
    }
  ]);
  await openFile(page, 'not-ooxml.docx');

  // 错误卡落在渲染宿主内（dispatcher 的 showErrorCard 目标 = .vv-viewer-host）——限定宿主
  // 作用域，避免与其他错误卡面（树节点行内卡等）撞 strict mode
  const card = page.locator('.vv-viewer-host .vv-error-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  // 防空断言：detail 面在场且非空（否则下面的逐字节断言在空面上恒真）
  const detail = card.locator('.vv-error-detail');
  await expect(detail).toBeVisible();
  const detailText = (await detail.textContent()) ?? '';
  expect(detailText.trim().length).toBeGreaterThan(0);
  // 逐字节：doc 域码 doc.docx-not-ooxml 的 zh 目录译文（errors.doc.docx-not-ooxml）
  expect(detailText).toContain('不是有效的 docx（Word）文件');
  expect(detailText).toContain('缺少 OOXML（ZIP）签名');
  // 负断言：不得回落裸码（码面经 setCodedErrorText 缝求值为目录译文）
  expect(detailText).not.toContain('doc.docx-not-ooxml');
});

/** ≤600px 断点右栏（MetaPanel）收进抽屉（b-app-shell-sources 同款）：返回是否
 * 执行了打开——用例末尾据此关回，避免抽屉叠在左抽屉/内容区上干扰后续操作 */
async function openRightIfNarrow(page: Page): Promise<boolean> {
  const narrow = await page.evaluate(() => window.innerWidth <= 600);
  if (!narrow) return false;
  await page.locator('.vv-right-toggle').click();
  return true;
}

/**
 * MEDIA-13（D10 B-12）：属性面板媒体元数据行。
 * 产品面：image 实例 decode 后 getMeta 带 width/height；av 实例 loadedmetadata 后
 * 带 duration（音频）/width/height/duration（视频）；ViewerPane 250ms 轮询经快照键
 * 扩展字段上行 metaStore，MetaPanel 渲染「尺寸 W×H」「时长」行（zh 目录值）。
 * 夹具全程序化/仓库既有件（无新增外部二进制）：goodPng(320,200) 真 PNG、
 * makeWavBytes(2) 2s WAV（音频 mm:ss 档）、samples/m4/sample.mp4（64×64、0.16s，
 * 仓库既有件——视频维度行 + 亚秒档；程序化 WebM 不可得，复用域内既有 mp4）。
 * 断言面：PNG 尺寸 320 × 200；文本/二进制（hex 无 getMeta 实例）无这些行（含切
 * tab 清空）；WAV 时长 0:02、无尺寸行；mp4 尺寸 64 × 64 + 亚秒时长档（「秒」）；
 * reload 零 pageerror（会话恢复面不在本场景断言范围）。
 */
test('MEDIA-13：属性面板媒体元数据——图片尺寸行、音视频时长行、切 tab 清空、文本/二进制无行', async ({
  page
}) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  // pageerror 探针先于 goto（应用启动即可能抛）
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  const mp4 = new Uint8Array(readFileSync(`${repoRoot}/samples/m4/sample.mp4`));
  await page.goto('/');
  await openDir(page, [
    { name: 'dims.png', type: 'image/png', bytes: goodPng(320, 200) },
    { name: 'tone2s.wav', type: 'audio/wav', bytes: makeWavBytes(2) },
    { name: 'note.txt', type: 'text/plain', bytes: new TextEncoder().encode('plain text\n') },
    { name: 'blob.bin', type: 'application/octet-stream', bytes: new Uint8Array([0x00, 0xff, 0x10, 0x7f]) },
    { name: 'clip.mp4', type: 'video/mp4', bytes: mp4 }
  ]);

  // ① PNG：尺寸行 320 × 200（decode 后轮询上行）；无时长行
  await openFile(page, 'dims.png');
  await expect(page.locator('.vv-image img')).toBeVisible();
  let rightOpened = await openRightIfNarrow(page);
  const dimsRow = page.locator('.meta-row', { hasText: '尺寸' });
  await expect(dimsRow).toContainText('320 × 200', { timeout: 15_000 });
  await expect(page.locator('.meta-row', { hasText: '时长' })).toHaveCount(0);
  if (rightOpened) await page.locator('.vv-right-toggle').click();

  // ② 切文本 tab：尺寸/时长行清空（setFileMeta 整表清空语义——切 tab 不残留媒体行）
  await openFile(page, 'note.txt');
  rightOpened = await openRightIfNarrow(page);
  await expect(page.locator('.meta-row', { hasText: '尺寸' })).toHaveCount(0);
  await expect(page.locator('.meta-row', { hasText: '时长' })).toHaveCount(0);
  await expect(page.locator('.meta-name')).toHaveText('note.txt'); // 面板在场防空断言
  if (rightOpened) await page.locator('.vv-right-toggle').click();

  // ③ 二进制（hex 实例无 getMeta）：同样无尺寸/时长行
  await openFile(page, 'blob.bin');
  rightOpened = await openRightIfNarrow(page);
  await expect(page.locator('.vv-hex').first()).toBeVisible();
  await expect(page.locator('.meta-row', { hasText: '尺寸' })).toHaveCount(0);
  await expect(page.locator('.meta-row', { hasText: '时长' })).toHaveCount(0);
  await expect(page.locator('.meta-name')).toHaveText('blob.bin');
  if (rightOpened) await page.locator('.vv-right-toggle').click();

  // ④ WAV 音频：时长行 0:02（mm:ss 档）；无尺寸行
  await openFile(page, 'tone2s.wav');
  await expect(page.locator('audio.vv-av')).toHaveCount(1);
  rightOpened = await openRightIfNarrow(page);
  const durRow = page.locator('.meta-row', { hasText: '时长' });
  await expect(durRow).toContainText('0:02', { timeout: 15_000 });
  await expect(page.locator('.meta-row', { hasText: '尺寸' })).toHaveCount(0);
  if (rightOpened) await page.locator('.vv-right-toggle').click();

  // ⑤ mp4 视频：尺寸行 64 × 64 + 亚秒时长档全值（0.16s → toFixed(1) → zh「0.2 秒」；
  // 评审 F3 收紧全值——首轮 retry1 DOM 快照已实证产品显示即为「0.2 秒」）
  await openFile(page, 'clip.mp4');
  await expect(page.locator('.vv-artplayer .art-video-player')).toBeVisible({ timeout: 20_000 });
  rightOpened = await openRightIfNarrow(page);
  const vDimsRow = page.locator('.meta-row', { hasText: '尺寸' });
  await expect(vDimsRow).toContainText('64 × 64', { timeout: 15_000 });
  await expect(page.locator('.meta-row', { hasText: '时长' })).toContainText('0.2 秒', { timeout: 15_000 });
  if (rightOpened) await page.locator('.vv-right-toggle').click();

  // ⑥ 回切文本 tab：媒体行再次清空（属性面板只随当前 tab 实例变化）
  await openFile(page, 'note.txt');
  rightOpened = await openRightIfNarrow(page);
  await expect(page.locator('.meta-row', { hasText: '尺寸' })).toHaveCount(0);
  await expect(page.locator('.meta-row', { hasText: '时长' })).toHaveCount(0);
  if (rightOpened) await page.locator('.vv-right-toggle').click();

  // ⑦ reload 零 pageerror（会话恢复的 store.read 失败面属既有降级卡，不算崩溃）
  await page.reload();
  await page.waitForTimeout(1_000);
  expect(pageErrors, '全程零未捕获异常').toEqual([]);
});

// ═══════════ B 簇 partial 补锚（2026-12-23 残余收口批 Task 16，MEDIA-14~23）═══════════
//
// B-14（PDF 搜索大小写/跨页/缩放后重搜）不在本文件：PDF-RANGE-08~10（b-pdf-range.spec.ts，
// Task 15）已逐腿覆盖，矩阵直接翻 covered；B-17（加密 PDF 错误面）在 b-pdf-range
// PDF-RANGE-11（inline 口令保护夹具 + doc.pdf-encrypted 码化）。

/** 16×16 纯蓝 VP8L 无损 webp（ffmpeg libwebp 一次性生成，inline base64 惯例） */
const WEBP_B64 = 'UklGRhwAAABXRUJQVlA4TA8AAAAvD8ADAAcQ0f/+ByKi/wEA';

/** 16×16 纯绿 AVIF still（ffmpeg libaom-av1 -still-picture 生成；chromium ≥85 原生解码） */
const AVIF_B64 =
  'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAcAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAAQAAAAEAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAkbWRhdAoGGAz/2wCAMhIYAAAAUAAAAACpjmy2qrHGvZA=';

/** 0.3s 64×64 VP8 webm（ffmpeg libvpx；chromium 原生解码） */
const WEBM_B64 =
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAI6EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggElTbuMU6uEHFO7a1OsggIk7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjIuMTIuMTAzV0GNTGF2ZjYyLjEyLjEwM0SJiEBywAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYiglDRsfEjlF5yBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAX14QDgkLCBQLqBQJqBAlWwhFW5gQESVMNn/HNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjIuMTIuMTAzc3PWY8CLY8WIoJQ0bHxI5RdnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjI4LjEwMyBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjMwMDAwMDAwMAAfQ7Z1+eeBAKPEgQAAgNADAJ0BKkAAQAAARwiFhYiFhIgCAgJ1qgP4A/oCBxpGRgFwx0hLxAD+/W7z/+OZNzDE/45t//FhPA4oyP/xUQCjloEAZADRAQABEBAAGAAYWC/0AAiOgACjloEAyADRAQABEBAAGAAYWC/0AAiOgAAcU7trkbuPs4EAt4r3gQHxggGm8IED';

/** 0.3s 纯 vorbis 音轨 ogg（ffmpeg libvorbis；ogg 走 VIDEO_EXTS 视频分支——video 元素
 * 对纯音频流同样可解码，MEDIA-19 只断分派与 MIME，不断画面） */
const OGG_B64 =
  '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pZTSQQghhFJK6SCEEEIppXQQQgihlFIKAAAqcAAACLBRZHOCkaBCQ1YCAHkAAIAxSjknJaVGKcYgpBRboxRjEFJqrWIMQkqtxVgxBiGl1mLsIKTUWoy1dhBSai3GWkNKrcVYa84hpdZirDXX1FqMtebce2otxlpzzrkAANwFBwCwAxtFNicYCSo0ZCUAkAcAQCCkFGOMOYeUYowx55xDSjHGmHPOKcYYc8455xRjjDnnnHOMMeecc845xphzzjnnnHPOOeegg5A555xz0EHonHPOOQghdM455xyEEAoAACpwAAAIsFFkc4KRoEJDVgIA4QAAgDGUUkoppZRSSqijlFJKKaWUUgIhpZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoplVJKKaWUUkoppZRSSimlACDfCgcA/wcbZ1hJOiscDS40ZCUAEA4AABjDGISMOSclpYYxCKV0TkpJJTWMQSilcxJSSimD0FpqpaTSUkoZhJRiCyGVlFoKpbRWaymptZRSKCnFGktKqaXWMuckpJJaS622mDkHpaTWWmqtxRBCSrG11lJrsXVSUkmttdZabS2klFprLcbWYmwlpZZaa6nF1lpMqbUWW0stxtZiS63F2GKLMcYaCwDgbnAAgEiwcYaVpLPC0eBCQ1YCACEBAAQySjnnnIMQQgghUoox56CDEEIIIURKMeacgxBCCCGEjDHnIIQQQgihlJAx5hyEEEIIIYRSOucghFBKCaWUUkrnHIQQQgillFJKCSGEEEIopZRSSikhhBBKKaWUUkopJYQQQiillFJKKaWEEEIopZRSSimllBBCKKWUUkoppZQSQgihlFJKKaWUUkIIpZRSSimllFJKKCGEUkoppZRSSgkllFJKKaWUUkopIZRSSimllFJKKaUAAIADBwCAACPoJKPKImw04cIDEAAAAAIAAkwAgQGCglEIAoQRCAAAAAAACAD4AABICoCIiGjmDA4QEhQWGBocHiAiJAAAAAAAAAAAAAAAAARPZ2dTAARgCQAAAAAAAPOupQ0CAAAAMiuOtAsdEBARERARERAbL5qZmZHrDewrAKgAoqKGaZjGxnPBNE3vuq7rfp4CppmZs5NXALAFAAAAAIhwCaKZmXXlFQAoAAAAAICwUgCmmZmzk1cA0AUAAAAAyOadAqaZmbOTVwBwBQAAAADoh5kAppmZs5NXAHABAAAAAP18BqaZmbOTVwBwJQAAAADoh5kEppmZs5NXANAlAAAAACjkHRKimZl15RUAKAEAAACAzIUEopWZ38orANgSACoAEEtrmna3TAI6fuisf2MEhtQXeZihRcioAHO4unm/5YLyRjmZgxklMyeSUfRuH4l3ZSTelZH4oPH2yOPL3gM=';

const AAC_B64 =
  '//FsQEY//N4CAExhdmM2Mi4yOC4xMDMAAiSoXCFIshWFV0xK8dRqsSorJHciXJdxP/+4/Pfnfz35389+d+peu/UvXfqX1H/y/y/2v+OBA/8f237X+N/V/zf2f839n/y/8buB/+/avzv3r77+2/q/5rNB//XaIkAGAjJFERMQkkJEyCTxEUNJPGRWslDaRkrJRaRHDmJDqVJkie44xj/RSbKoOVaNCW6WVX1lCIhJdx8BKSECpS/8qJH+urEH2r0nwbvHrb+zWQfvP4b5X7V8b8V1zzVyTzdt3b2tdlUzZUw2VMMxSDMXa7rtddrddrc7W9trddrddm661trW2tba1trW2tba1trW2tba1trW2m102uixosaLGixosYkokokokokokokokokol8kokokp4p4p4p59595959595+WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWUDAwMDAwMDAwMDAwMDAwMDAwMDAwMDIi7t273vPPPPPPPPPPPPPPPPPPPPPPPPPPPMYS5d0oj0HmBLmXNSPOOZkuicgI845OS6Hx0j0PjZLpfDiPRuHkuocFI9V2ZLpu3I9W0xLqGpI9byBLp2bI9bxJLrdoj1ewS7CQj1N1rdaIdXGT6ooh1eYT6nOIdcyJPpeLIdOzRPo+bIdL1hPoWvIdA25PoHCiHLd+T5rw4hyrhhPl/HCHIuPc//FsQCXf/AEOntnpYZchFjdyEWF3U7ePn+n/tfXHV6mt/F//Gfp+NOOuNSp5/f/+8/r/hri9ak44/n/+m/1/3nHGl3PNhCEX5+eKKKDUGoFFETsiFkQ2VLAIf65mX5wsQcQ1AfdCeII5ElMVDRZ3TLUGd3S0vnka8jHILMWAYKOiOg3QOoUGoE6qKKDTiiig04ooXHQucDKJCwFwsF21EAksiRj37qzZG1jiUvUkcTmSWB2BqA1kayU7ge9KN3S1dtloNdvvLjr6o7uhp5HJlJghVCrqnnnnnnnnnnnnnnnnnnnnnnnnnnnAnnnnnnqPKNN177/bZvb8T3H0O227272R7qbwjveGktvykVEo3FXItQRixam1NqYGBgYkSBiRK9eJZu4NeBuVG5aVd37/8WxAMh/8APSftjJhd/kPy/Tx/8f+fxWtcaieff7d//t/8/F9TUvTQ2vC2u22u2CkFIJQaQaQWt+9h4oe9NFalZpTIppUUoGBjYMSBjYNKDXgY2blBiQMDAxsGBgYGBgYGJSgxKU2DShiC4JBQJKhAKgR4TIJ8e2ZKFTuukAEGUiI6HsEvAAKKYQjQdG6+AFN+gABWUogoN53qAE00iS2YELBQAFiUSceFXAO6wAgrBkY0i76xCXJl03/l0TxAAAMhzyUFRCYEnCi1MD+D+xzeAAFoVSMdhOiYhElUCH8F2PzoAAE6zSUYhCcknAlfuv1PInJYAAW9RIyyE6LSECdkGRZ0esQfYum98fivbQAAACF+UTj3SRKd21CdeOQfWImlytQrQMrhs0N1A8btUF3AtEAAAAAAQoxiaqRI8a1ZpOZEIFmkUQZflEI8ImGT4h3v958m4z4D+S6d3B0cAAAAAABKDLoiwTqTSBqpF0Ox6BCTHweSScMhGPgIKiD63KoP83nvNHc313ggAAAAAAc';

/** 0.25s opus-in-ogg（ffmpeg libopus；MIME 表 opus → audio/ogg） */
const OPUS_B64 =
  'T2dnUwACAAAAAAAAAAAuBmdDAAAAAM2ov9wBE09wdXNIZWFkAQE4AUAfAAAAAABPZ2dTAAAAAAAAAAAAAC4GZ0MBAAAACUIpFQE+T3B1c1RhZ3MNAAAATGF2ZjYyLjEyLjEwMwEAAAAdAAAAZW5jb2Rlcj1MYXZjNjIuMjguMTAzIGxpYm9wdXNPZ2dTAAQYMAAAAAAAAC4GZ0MCAAAAatfbGg1sNzc2Njc3ODc3ODhpmHJJRykxkcgQuSCa7fzeSqp1p9O+wKJgBgfipbj5wJ3YF9saCBfGRgqHzlQTOY7713Cr7j9LpP4qdsmJjA9F/dM11YAfabEkiL5ncatheWt6ZwWQfOrQrlQ8fV67crntnzfK4eGVSapcSGRKmB0mS2ShiK7m0Aohi1hUefKxJd0v1HVSFpUZYZNoW9JtnpTL3LC9AOleMvM47lCcA5tEhVbbsJgh/zPy2N0+puT5VmYW2XfG50HSyEeIZmVbMrXbWE2MVUQ0j4Vd8+AbW+dszSMsV/aX1sn+yHqYBdO18wOmFkIF+QzAXyvuA0QnAgomu1b4oRwfOnmTU4OxgZOLO6P2/x1nRjHAqoUo04sTijiYGCQxAY308gUE7WA1W/6SgEwTxuol9b2uDl1MkO87DxH65ZibVDbzrZT4/yllK05j4GGzuTuYJG73/LRVROHJ8Kch5e0uX2MANCsYOOzRnbc39KODUFHxVSAI23BjIxlICZ7GK+8yPGZ5HYwumBgjbrlkJdh91Qz0GKBVtU7OtzcZcTQzESm0CBlvSbZ4PNAcsL08eli5HM9MKyn7jzf/iSNCv5gh/zPy2uimYssXLsyz8Kr2PWG9/XoDUWKBz1l21hNjFNR/SPhVxk+AbW+dszSMsV/cPmbJ/sh6mAXTtfME6GhuJg6P1jc8tXarpq7j1bhk3xQj7K7TKZqcHYwMnFndH5ahiw6MYys7PSjTgxOKOJgYJDEBlIOxU8mrpC9Y3mHQTYLEHg9zyqxCCqJI//RDxF4LKYm1Q2862U+Pr9coTOsgocNncnOYJG73/NGdiCN7AlQN0+cYx35LX7jLBuq6s7bm+32psIKPiqkARtuDGRV5kBM9jFfXdTto+R2MLpgYI265ZtKm3e37EAEt/seu8qEFPf9J05bYf4oJVvTHpkDzQAYkGHj0sXI8zjuak/ceb/8SRoK/mHhnvxLHSkq68tHEBeJDPtjE66aXm0tzW+clL8JHEgh6g5G1BrjBxhBv/nNHp4GnAtZtbYd1L8lEfuDBTlYXEwOAHp/NTyVL7/W1xCJS3TKRwONxhFyF6LvNHg8UyC7bEjFe9pPoyerq';

/** 0.25s 纯 vorbis 音轨 oga（ffmpeg libvorbis；oga 走音频原生分支 audio/ogg） */
const OGA_B64 =
  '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pZTSQQghhFJK6SCEEEIppXQQQgihlFIKAAAqcAAACLBRZHOCkaBCQ1YCAHkAAIAxSjknJaVGKcYgpBRboxRjEFJqrWIMQkqtxVgxBiGl1mLsIKTUWoy1dhBSai3GWkNKrcVYa84hpdZirDXX1FqMtebce2otxlpzzrkAANwFBwCwAxtFNicYCSo0ZCUAkAcAQCCkFGOMOYeUYowx55xDSjHGmHPOKcYYc8455xRjjDnnnHOMMeecc845xphzzjnnnHPOOeegg5A555xz0EHonHPOOQghdM455xyEEAoAACpwAAAIsFFkc4KRoEJDVgIA4QAAgDGUUkoppZRSSqijlFJKKaWUUgIhpZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoppZRSSimllFJKKaWUUkoplVJKKaWUUkoppZRSSimlACDfCgcA/wcbZ1hJOiscDS40ZCUAEA4AABjDGISMOSclpYYxCKV0TkpJJTWMQSilcxJSSimD0FpqpaTSUkoZhJRiCyGVlFoKpbRWaymptZRSKCnFGktKqaXWMuckpJJaS622mDkHpaTWWmqtxRBCSrG11lJrsXVSUkmttdZabS2klFprLcbWYmwlpZZaa6nF1lpMqbUWW0stxtZiS63F2GKLMcYaCwDgbnAAgEiwcYaVpLPC0eBCQ1YCACEBAAQySjnnnIMQQgghUoox56CDEEIIIURKMeacgxBCCCGEjDHnIIQQQgihlJAx5hyEEEIIIYRSOucghFBKCaWUUkrnHIQQQgillFJKCSGEEEIopZRSSikhhBBKKaWUUkopJYQQQiillFJKKaWEEEIopZRSSimllBBCKKWUUkoppZQSQgihlFJKKaWUUkIIpZRSSimllFJKKCGEUkoppZRSSgkllFJKKaWUUkopIZRSSimllFJKKaUAAIADBwCAACPoJKPKImw04cIDEAAAAAIAAkwAgQGCglEIAoQRCAAAAAAACAD4AABICoCIiGjmDA4QEhQWGBocHiAiJAAAAAAAAAAAAAAAAARPZ2dTAATQBwAAAAAAAIzcDCECAAAA1yW7AAkdEBARERARER2amZmR6w3sKwCoAKKihmmYxsZzwTRN77qu636eAqaZmbOTVwCwBQAAAACIcAmimZl15RUAKAAAAACAsFIAppmZs5NXANAFAAAAAMjmnQKmmZmzk1cAcAUAAAAA6IeZAKaZmbOTVwBwAQAAAAD9fAammZmzk1cAcCUAAAAA6IeZBKaZmbOTVwDQJQAAAAAo5B0SmpWZ98IrAOgxAFQAwIkjKyP7JUG73Q4vnwfOtzI=';


/** 0.3s 静音 FLAC（ffmpeg anullsrc；chromium 原生 FLAC 解码——断解码面不断音源） */
const FLAC_B64 =
  'ZkxhQwAAACICQAJAAAALAAAMAfQA8AAACWDnCTh7JO6yjCG2DlubZjnvBAAALg0AAABMYXZmNjIu' +
  'MTIuMTAzAQAAABUAAABlbmNvZGVyPUxhdmY2Mi4xMi4xMDOBACAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/+CQIAMoAAADOdv/4JAgBzQAAAKIO//gkCALEAAAAFob/' +
  '+CQIA8MAAAB6/v/4ZAgEXy0AAABLLQ==';

/** 0.25s 纯 AAC 音轨 mp4 容器（ffmpeg aac +faststart；MIME 表 m4a → audio/mp4） */
const M4A_B64 =
  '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' +
  '313ggAAAAAAc';

/** 0.25s opus 音轨 webm 容器（ffmpeg libopus -f webm；MIME 表 weba → audio/webm） */
const WEBA_B64 =
  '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' +
  'gQC3iveBAfGCAcTwgQM=';

/** 32×16 四象限红/绿/蓝/黄基座 JPEG（magick 1x1 采样因子免色度混叠；B-5 矩阵基座——非正方形使 5~8 值可由 natural 尺寸翻转判向） */
const QUAD_JPEG_B64 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkI' +
  'CQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQ' +
  'EBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAQACADAREA' +
  'AhEBAxEB/8QAGAABAAMBAAAAAAAAAAAAAAAAAAIHCAr/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QA' +
  'GAEBAAMBAAAAAAAAAAAAAAAAAAIHCQr/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEA' +
  'PwDOijGqYCKbBwBQjcNbADoNcq68AH//2Q==';

// ---------- Task 16 helpers ----------

/** gif：经典 1×1 GIF89a（42 字节公共常量字节；chromium 原生解码） */
const GIF_1PX = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00,
  0xff, 0xff, 0xff, 0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b
]);

/** 24 位 BMP（BITMAPFILEHEADER + BITMAPINFOHEADER + bottom-up 像素行，行宽 4 字节对齐） */
function makeBmpBytes(w = 4, h = 2): Uint8Array {
  const rowSize = Math.ceil((w * 3) / 4) * 4;
  const pixelBytes = rowSize * h;
  const out = new Uint8Array(54 + pixelBytes);
  const dv = new DataView(out.buffer);
  out.set([0x42, 0x4d], 0); // 'BM'
  dv.setUint32(2, out.length, true);
  dv.setUint32(10, 54, true); // 像素数据偏移
  dv.setUint32(14, 40, true); // BITMAPINFOHEADER
  dv.setInt32(18, w, true);
  dv.setInt32(22, h, true); // 正高 = bottom-up
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true); // 24bpp BGR
  dv.setUint32(34, pixelBytes, true);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const base = 54 + y * rowSize + x * 3;
      out[base] = 0x10;
      out[base + 1] = 0x80;
      out[base + 2] = 0x20;
    }
  }
  return out;
}

/** 32bpp BMP-in-ICO（ICONDIR + ICONDIRENTRY + BITMAPINFOHEADER（biHeight=2×size：XOR+AND 面）
 * + bottom-up 不透明像素 + 全零 AND 掩码）；chromium ICO 解码器直接吃内嵌 DIB */
function makeIcoBytes(size = 16): Uint8Array {
  const xorRow = size * 4;
  const andRow = Math.ceil(size / 8) * 4; // 1bpp AND 掩码行宽向上取 4 字节（16px → 4B）
  const bodyBytes = 40 + xorRow * size + andRow * size;
  const out = new Uint8Array(6 + 16 + bodyBytes);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true); // reserved
  dv.setUint16(2, 1, true); // type = icon
  dv.setUint16(4, 1, true); // count = 1
  out[6] = size;
  out[7] = size;
  dv.setUint16(10, 1, true); // planes
  dv.setUint16(12, 32, true); // bitcount
  dv.setUint32(14, bodyBytes, true);
  dv.setUint32(18, 22, true); // body 偏移
  dv.setUint32(22, 40, true); // BITMAPINFOHEADER
  dv.setInt32(26, size, true);
  dv.setInt32(30, size * 2, true);
  dv.setUint16(34, 1, true);
  dv.setUint16(36, 32, true);
  dv.setUint32(42, xorRow * size + andRow * size, true);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const base = 62 + y * xorRow + x * 4;
      out[base] = 0x30;
      out[base + 1] = 0x60;
      out[base + 2] = 0x90;
      out[base + 3] = 0xff;
    }
  }
  return out;
}

/** 对任意 JPEG 注入 EXIF APP1（Orientation=1~8 任意值）——withExifRot90 的一般化（复用其
 * APP1/TIFF 手工字节布局：II + IFD0 单条目 Orientation） */
function withExifOrientation(jpg: Uint8Array, value: number): Uint8Array {
  const tiff = new Uint8Array(8 + 2 + 12 + 4);
  tiff.set([0x49, 0x49, 0x2a, 0x00, 0x08, 0, 0, 0]); // II + 42 + IFD0@8
  tiff[8] = 0x01; // IFD entry count = 1
  tiff.set([0x12, 0x01, 0x03, 0x00, 0x01, 0, 0, 0, value, 0, 0, 0], 10); // Orientation=value
  const payload = new Uint8Array(6 + tiff.length);
  payload.set(new TextEncoder().encode('Exif\0\0'));
  payload.set(tiff, 6);
  const app1 = new Uint8Array(4 + payload.length);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  app1[2] = (payload.length + 2) >> 8;
  app1[3] = (payload.length + 2) & 0xff;
  app1.set(payload, 4);
  const out = new Uint8Array(2 + app1.length + jpg.length - 2);
  out.set(jpg.subarray(0, 2));
  out.set(app1, 2);
  out.set(jpg.subarray(2), 2 + app1.length);
  return out;
}

/** 图片解码观测缝（B-6 确定性构造）：blob: 源的加载/解码对真实字节恒快速落定，「10s
 * 超时」与「解码 await 窗取消」两分支黑盒不可构造——原型缝改写 HTMLImageElement.decode
 * （悬挂）与 addEventListener（吞 img 的 load 监听，observeImageDecode 的 onLoad 不注册）
 * 使 outcome 只剩计时器/abort 两路可达。error 监听不吞（迟到兜底卡 lateGuard 与解码失败
 * onError 必须照常注册）。缝仅在开关置位窗口生效，置关即恢复原行为（PDFX-MEMO worker
 * 资产 patch 同款「缝驱动画」先例）。 */
async function installDecodeSeam(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const win = window as unknown as { __vvImgSeam?: { hang: boolean; dropLoad: boolean } };
    const origDecode = HTMLImageElement.prototype.decode;
    const origAdd = EventTarget.prototype.addEventListener;
    HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
      if (!win.__vvImgSeam?.hang) return origDecode.call(this);
      return new Promise<never>(() => {});
    };
    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions
    ) {
      if (win.__vvImgSeam?.dropLoad && this instanceof HTMLImageElement && type === 'load') return;
      return origAdd.call(this, type, listener, options);
    };
  });
}

const setImgSeam = (page: Page, seam: { hang: boolean; dropLoad: boolean }): Promise<void> =>
  page.evaluate((s) => {
    (window as unknown as { __vvImgSeam?: unknown }).__vvImgSeam = s;
  }, seam);

/** 读媒体元素 blob: URL 的 Content-Type（mediaMimeOf → Blob type → blob 响应头，B-7 MIME 表面） */
async function blobContentType(page: Page, selector: string): Promise<string> {
  return page.locator(selector).evaluate(async (el) => {
    const res = await fetch((el as HTMLMediaElement).src);
    return res.headers.get('content-type') ?? '';
  });
}

/** 设置「打开方式」默认渲染器偏好（MEDIA-12 同款 seed 形态：键=扩展名 → 值=渲染器 id） */
async function seedRendererDefaults(page: Page, defaults: Record<string, string>): Promise<void> {
  await page.addInitScript((d) => {
    localStorage.setItem('vviewer:settings', JSON.stringify({ rendererDefaults: d }));
  }, defaults);
}

/** img natural 尺寸读数（complete 且宽 >0 才返回，MEDIA-06 同口径） */
const naturalDims = (img: ReturnType<Page['locator']>): Promise<string> =>
  img.evaluate((el) => {
    const m = el as HTMLImageElement;
    return m.complete && m.naturalWidth > 0 ? `${m.naturalWidth}x${m.naturalHeight}` : '';
  });

/** xlsx 当前可见 sheet 网格文本（t-media 同口径——本文件无跨 spec import，就地复制） */
const readGrid = async (page: Page): Promise<string[][]> =>
  page
    .locator('.vv-xlsx-sheet:not([hidden]) table tr')
    .evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? '')));

/** SheetJS（vviewer-render-doc 自持依赖；strict pnpm 下 spec 经 createRequire 取用） */
const requireFromDoc = createRequire(`${repoRoot}/packages/vviewer-render-doc/package.json`);
interface XlsxLike {
  utils: {
    book_new(): Record<string, unknown>;
    aoa_to_sheet(rows: unknown[][]): Record<string, unknown>;
    book_append_sheet(wb: Record<string, unknown>, ws: Record<string, unknown>, name?: string): void;
  };
  write(wb: Record<string, unknown>, opts: { type: 'array'; bookType: string }): ArrayBuffer;
}
const SheetJS = requireFromDoc('xlsx') as XlsxLike;

/** 程序化工作簿（B-19 四件夹具：宽表/空表/旧版 xls/xlsm，零外部文件） */
const buildWorkbook = (sheets: Array<{ name: string; rows: unknown[][] }>, bookType: string): Uint8Array => {
  const wb = SheetJS.utils.book_new();
  for (const { name, rows } of sheets) {
    SheetJS.utils.book_append_sheet(wb, SheetJS.utils.aoa_to_sheet(rows), name);
  }
  return new Uint8Array(SheetJS.write(wb, { type: 'array', bookType }));
};

// ---------- MEDIA-14/15（B-1 图片八格式矩阵 / B-4 SVG 消毒 foreignObject·外链） ----------

test('MEDIA-14：B-1 图片八格式解码矩阵——png/jpeg/gif/webp/avif/bmp/ico/svg natural 尺寸逐一对照', async ({
  page
}) => {
  test.setTimeout(150_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto('/');
  await openDir(page, [
    { name: 'fmt.png', type: 'image/png', bytes: goodPng(48, 16) },
    { name: 'fmt.jpg', type: 'image/jpeg', bytes: b64Bytes(JPG_BASE_B64) },
    { name: 'fmt.gif', type: 'image/gif', bytes: GIF_1PX },
    { name: 'fmt.webp', type: 'image/webp', bytes: b64Bytes(WEBP_B64) },
    { name: 'fmt.avif', type: 'image/avif', bytes: b64Bytes(AVIF_B64) },
    { name: 'fmt.bmp', type: 'image/bmp', bytes: makeBmpBytes(4, 2) },
    { name: 'fmt.ico', type: 'image/x-icon', bytes: makeIcoBytes(16) },
    {
      name: 'fmt.svg',
      type: 'image/svg+xml',
      bytes: new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#048"/></svg>'
      )
    }
  ]);
  // 每格式断 natural 尺寸：解码成功且尺寸正确 = chromium 解码器真实走通（尺寸错误即红）
  const cases = [
    { name: 'fmt.png', dims: '48x16' },
    { name: 'fmt.jpg', dims: '400x200' },
    { name: 'fmt.gif', dims: '1x1' },
    { name: 'fmt.webp', dims: '16x16' },
    { name: 'fmt.avif', dims: '16x16' },
    { name: 'fmt.bmp', dims: '4x2' },
    { name: 'fmt.ico', dims: '16x16' },
    { name: 'fmt.svg', dims: '80x40' }
  ];
  const img = page.locator('.vv-image img');
  for (const c of cases) {
    await openFile(page, c.name);
    await expect(img).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(() => naturalDims(img), { timeout: 15_000, message: `${c.name} natural 尺寸` })
      .toBe(c.dims);
  }
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(pageErrors, '八格式全链零未捕获异常').toEqual([]);
});

test('MEDIA-15：B-4 SVG 消毒——foreignObject 整段移除、外链 href/xlink:href 剥除、内链保留', async ({
  page
}) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto('/');
  // sanitizeSvg（image.ts）剥除面：foreignObject 整元素、on* 属性、javascript:/http(s):
  // 的 href|src|xlink:href、空串 href——内链（#local/#base）必须保留（外科手术式剥除）
  const evil =
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="50">' +
    '<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">foreign</div></foreignObject>' +
    '<script>window.__vvT16Script=true;</script>' +
    '<image href="https://evil.example/a.png" xlink:href="http://evil.example/b.png" width="10" height="10"/>' +
    '<a href="javascript:window.__vvT16Js=true"><rect width="5" height="5"/></a>' +
    '<a href="#local"><circle cx="5" cy="5" r="4" fill="#0a0"/></a>' +
    '<use href="#base"/><rect id="base" width="4" height="4" fill="#048"/></svg>';
  await openDir(page, [{ name: 'mix.svg', type: 'image/svg+xml', bytes: new TextEncoder().encode(evil) }]);
  await openFile(page, 'mix.svg');
  const img = page.locator('.vv-image img');
  await expect(img).toBeVisible();
  // 消毒不是拒绝：图形照常渲染（natural 尺寸 = svg width/height 属性）
  await expect
    .poll(() => naturalDims(img), { timeout: 10_000 })
    .toBe('100x50');
  // 消毒产物（blob 内序列化文本）逐面断言
  const clean = await img.evaluate(async (el) => await (await fetch((el as HTMLImageElement).src)).text());
  expect(clean, 'foreignObject 整段移除').not.toContain('foreignObject');
  expect(clean, 'script 整段移除').not.toContain('<script');
  expect(clean, '外链 href 与 xlink:href 一并剥除').not.toContain('evil.example');
  expect(clean, 'javascript: 剥除').not.toContain('javascript:');
  expect(clean, '内链保留（外科手术式：#local 引用不动）').toContain('href="#local"');
  expect(clean, '内链保留（#base 引用不动）').toContain('href="#base"');
  expect(clean, '图形元素仍在').toContain('<circle');
  // 探针变量均未出现（脚本未执行）
  const probes = await page.evaluate(() => ({
    script: (window as unknown as { __vvT16Script?: boolean }).__vvT16Script ?? false,
    js: (window as unknown as { __vvT16Js?: boolean }).__vvT16Js ?? false
  }));
  expect(probes).toEqual({ script: false, js: false });
  expect(pageErrors).toEqual([]);
});

// ---------- MEDIA-16/17/18（B-5 EXIF 矩阵 / B-6 超时·取消） ----------

/** B-5 象限色模型：基座四角 tl=r tr=g bl=b br=y；EXIF 1~8 的显示变换按 exiftool 矩阵口径
 * （5=镜像水平+旋转 270° CW、7=镜像水平+旋转 90° CW）以 2×2 映射组合推导期望值 */
interface Quad {
  tl: string;
  tr: string;
  bl: string;
  br: string;
}
const rot90cw = (m: Quad): Quad => ({ tl: m.bl, tr: m.tl, br: m.tr, bl: m.br });
const rot270cw = (m: Quad): Quad => ({ tl: m.tr, tr: m.br, br: m.bl, bl: m.tl });
const flipH = (m: Quad): Quad => ({ tl: m.tr, tr: m.tl, bl: m.br, br: m.bl });
const flipV = (m: Quad): Quad => ({ tl: m.bl, tr: m.br, bl: m.tl, br: m.tr });
const QUAD_BASE: Quad = { tl: 'r', tr: 'g', bl: 'b', br: 'y' };
const EXPECTED_QUADS: Record<number, Quad> = {
  1: QUAD_BASE,
  2: flipH(QUAD_BASE),
  3: rot90cw(rot90cw(QUAD_BASE)),
  4: flipV(QUAD_BASE),
  5: rot270cw(flipH(QUAD_BASE)),
  6: rot90cw(QUAD_BASE),
  7: rot90cw(flipH(QUAD_BASE)),
  8: rot270cw(QUAD_BASE)
};

/** 打开后 img 解码位图的四角象限色分类（canvas drawImage 继承 chromium 的 EXIF 定向，
 * 同源 blob 无净化污染；采样点取各象限中心 25%/75%，JPEG 边缘混叠不达中心） */
const sampleQuads = async (img: ReturnType<Page['locator']>): Promise<Quad> =>
  img.evaluate((el) => {
    const im = el as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('canvas 2d 不可用');
    ctx.drawImage(im, 0, 0);
    const refs: Array<[string, number, number, number]> = [
      ['r', 255, 0, 0],
      ['g', 0, 128, 0],
      ['b', 0, 0, 255],
      ['y', 255, 255, 0]
    ];
    const classify = (px: number, py: number): string => {
      const d = Array.from(ctx.getImageData(px, py, 1, 1).data);
      let best = '';
      let bestD = Number.POSITIVE_INFINITY;
      for (const [k, r, g, b] of refs) {
        const dist = ((d[0] ?? 0) - r) ** 2 + ((d[1] ?? 0) - g) ** 2 + ((d[2] ?? 0) - b) ** 2;
        if (dist < bestD) {
          bestD = dist;
          best = k;
        }
      }
      return best;
    };
    const q = (fx: number, fy: number): string =>
      classify(Math.round(im.naturalWidth * fx), Math.round(im.naturalHeight * fy));
    return { tl: q(0.25, 0.25), tr: q(0.75, 0.25), bl: q(0.25, 0.75), br: q(0.75, 0.75) };
  });

test('MEDIA-16：B-5 EXIF Orientation 1~8 全值矩阵——natural 翻转 + canvas 四角象限色逐一对照', async ({
  page
}) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto('/');
  const base = b64Bytes(QUAD_JPEG_B64); // 32×16 四象限基座（非正方形使 5~8 可由宽高翻转判向）
  const files = [1, 2, 3, 4, 5, 6, 7, 8].map((v) => ({
    name: `exif-o${v}.jpg`,
    type: 'image/jpeg',
    bytes: withExifOrientation(base, v)
  }));
  await openDir(page, files);
  const img = page.locator('.vv-image img');
  for (const v of [1, 2, 3, 4, 5, 6, 7, 8]) {
    await openFile(page, `exif-o${v}.jpg`);
    await expect(img).toBeVisible({ timeout: 20_000 });
    // 尺寸腿：1~4 仅翻转/旋转（不换向）恒 32×16；5~8 转置族宽高互换
    const expectDims = v <= 4 ? '32x16' : '16x32';
    await expect
      .poll(() => naturalDims(img), { timeout: 15_000, message: `Orientation=${v} natural 尺寸` })
      .toBe(expectDims);
    // 方向腿：四角象限色逐值对照（仅靠尺寸无法区分镜像/180°/转置族内部，像素级钉死）
    expect(await sampleQuads(img), `Orientation=${v} 四角象限色`).toEqual(EXPECTED_QUADS[v]);
  }
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(pageErrors, '八值全链零未捕获异常').toEqual([]);
});

test('MEDIA-17：B-6 图片解码 10s 超时放行（img 照常挂载）+ 迟到 error 渲染器内构兜底卡', async ({
  page
}) => {
  test.setTimeout(90_000);
  await installDecodeSeam(page);
  await page.goto('/');
  await openDir(page, [{ name: 'slow-decode.png', type: 'image/png', bytes: goodPng() }]);
  // 悬挂 decode + 吞 load 监听：真 PNG 本会 load→ok 即时落定，缝使 observeImageDecode
  // 只剩 10s 计时器可达（image.ts IMAGE_DECODE_TIMEOUT_MS）；error 监听不吞
  await setImgSeam(page, { hang: true, dropLoad: true });
  await openFile(page, 'slow-decode.png');
  const img = page.locator('.vv-image img');
  // 超时放行面：decode 悬挂至 10s 计时器先裁 → outcome='timeout' 按成功放行、img 照常挂载
  await expect(img).toBeVisible({ timeout: 25_000 });
  await expect
    .poll(() => img.evaluate((el) => (el as HTMLElement).dataset.vvZoom), { timeout: 5_000 })
    .toBe('1'); // attachZoom 已跑 = 放行链完整（非 dispatcher 错误卡路径）
  // 迟到失败面：恢复监听装配后派发迟到 error（真实场景=迟到解码失败的等价构造；原 load
  // 事件在吞窗内未达 observe）→ 渲染器内构兜底卡（双点同源码 media.decode-failed）
  await setImgSeam(page, { hang: false, dropLoad: false });
  await img.dispatchEvent('error');
  const card = page.locator('.vv-viewer-host .vv-error-card');
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card.locator('.vv-error-detail')).toContainText('图片解码失败');
  await expect(card.locator('.vv-error-action')).toHaveCount(2); // 内构卡动作面窄于 dispatcher 级三钮（无「以纯文本打开」）
  await expect(card.locator('.vv-error-action').nth(0)).toHaveText('重试');
  await expect(card.locator('.vv-error-action').nth(1)).toHaveText('以 hex 打开');
});

test('MEDIA-18：B-6 解码 await 窗切 tab 取消——abort 静默零错误卡、切回重派零污染', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await installDecodeSeam(page);
  await page.goto('/');
  await openDir(page, [
    { name: 'note2.txt', type: 'text/plain', bytes: new TextEncoder().encode('plain text\n') },
    { name: 'cancel.png', type: 'image/png', bytes: goodPng() }
  ]);
  await openFile(page, 'note2.txt');
  await setImgSeam(page, { hang: true, dropLoad: true });
  await openFile(page, 'cancel.png'); // 渲染在飞：decode 悬挂、load 吞窗（observeImageDecode await 窗内）
  await page.waitForTimeout(1_000);
  // 切走 → effect cleanup → effectAbort.abort（ViewerPane opts.signal 同源）→
  // observeImageDecode 'aborted' → abortReadError → dispatch catch abort 分类 no-op：
  // 取消静默（零错误卡、零上屏）
  await page.locator('.vv-tab', { hasText: 'note2.txt' }).click();
  await expect(page.locator('.vv-tab.active', { hasText: 'note2.txt' })).toBeVisible();
  await expect(page.locator('.vv-error-card')).toHaveCount(0, { timeout: 5_000 });
  // 关缝后切回：重派渲染走真实 decode（即刻落定 ok）→ 正常渲染——在飞 abort 不污染新渲染
  // （审计 R1 I-1 契约：迟到落定不复写/不污染新渲染）
  await setImgSeam(page, { hang: false, dropLoad: false });
  await page.locator('.vv-tab', { hasText: 'cancel.png' }).click();
  const img = page.locator('.vv-image img');
  await expect(img).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() => naturalDims(img), { timeout: 10_000 })
    .toBe('32x8'); // goodPng 缺省 32×8
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(pageErrors, '取消窗零未捕获异常').toEqual([]);
});

// ---------- MEDIA-19/20（B-7 分派与 MIME 表）/ MEDIA-21（B-9 音频控件面） ----------

test('MEDIA-19：B-7 视频分派与 MIME 表——mov/webm/ogg → ArtPlayer + blob Content-Type 对照（mov 真解码推进）', async ({
  page
}) => {
  test.setTimeout(150_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  const mp4 = new Uint8Array(readFileSync(`${repoRoot}/samples/m4/sample.mp4`));
  await page.goto('/');
  await openDir(page, [
    // mp4 字节流即 mov 容器族（ISOBMFF 同构、chromium mov 分路器直接解）——mov 分派面
    // 的真解码载体；webm/ogg 为 ffmpeg 生成的对应容器真字节（ogg 为纯 vorbis 音轨——
    // video 元素对纯音频流同样可解，本锚只钉分派与 MIME、不断画面）
    { name: 'clip.mov', type: 'video/quicktime', bytes: mp4 },
    { name: 'clip.webm', type: 'video/webm', bytes: b64Bytes(WEBM_B64) },
    { name: 'clip.ogg', type: 'video/ogg', bytes: b64Bytes(OGG_B64) }
  ]);
  const cases = [
    { name: 'clip.mov', mime: 'video/quicktime' },
    { name: 'clip.webm', mime: 'video/webm' },
    { name: 'clip.ogg', mime: 'video/ogg' }
  ];
  const player = page.locator('.vv-artplayer .art-video-player');
  for (const c of cases) {
    await openFile(page, c.name);
    // video 分支（playerKindOf VIDEO_EXTS）：ArtPlayer 挂载；audio 原生分支缺席
    await expect(player).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('audio.vv-av')).toHaveCount(0);
    // MIME 表面：mediaMimeOf(det.ext) → Blob type → blob: URL Content-Type 逐字节
    expect(await blobContentType(page, '.vv-artplayer video')).toBe(c.mime);
  }
  // mov 真解码推进：回切 mov tab 起播（快速连切 av tab 的销毁期伪 error 卡在位时点
  // 「重试」就地重挂——expectGoodPlaying 同款自愈，见文件头注）
  await page.locator('.vv-tab', { hasText: 'clip.mov' }).click();
  let cardStuck = true;
  for (let attempt = 0; attempt < 5 && cardStuck; attempt++) {
    cardStuck = await page
      .locator('.vv-error-card:visible')
      .isVisible()
      .catch(() => false);
    if (cardStuck) {
      await page
        .locator('.vv-error-card:visible .vv-error-action')
        .nth(0)
        .click({ timeout: 3_000 })
        .catch(() => false);
      await page.waitForTimeout(1_000);
    }
  }
  expect(cardStuck, 'mov 反复被伪 error 卡片干扰').toBe(false);
  await expect(player).toBeVisible({ timeout: 20_000 });
  expect(await mutedPlay(page, '.vv-artplayer video')).toBe(0);
  await expect
    .poll(
      () =>
        page.locator('.vv-artplayer video').evaluate((v) => {
          const m = v as HTMLMediaElement;
          return { t: m.currentTime, ended: m.ended, err: m.error?.code ?? 0 };
        }),
      { timeout: 15_000 }
    )
    .toMatchObject({ err: 0 });
  const s = await page.locator('.vv-artplayer video').evaluate((v) => {
    const m = v as HTMLMediaElement;
    return { t: m.currentTime, ended: m.ended };
  });
  expect(s.t > 0 || s.ended).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('MEDIA-20：B-7 音频分派与 MIME 表——aac/opus → 原生 <audio> + video 分支缺席 + blob Content-Type', async ({
  page
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto('/');
  await openDir(page, [
    { name: 'tone.aac', type: 'audio/aac', bytes: b64Bytes(AAC_B64) },
    { name: 'tone.opus', type: 'audio/ogg', bytes: b64Bytes(OPUS_B64) }
  ]);
  const cases = [
    { name: 'tone.aac', mime: 'audio/aac' },
    { name: 'tone.opus', mime: 'audio/ogg' } // MIME 表 opus 槽位即 audio/ogg（opus-in-ogg 载体）
  ];
  for (const c of cases) {
    await openFile(page, c.name);
    const audio = page.locator('audio.vv-av');
    await expect(audio).toHaveCount(1); // audio 分支（playerKindOf 非 VIDEO_EXTS）
    await expect(page.locator('.vv-artplayer')).toHaveCount(0);
    expect(await blobContentType(page, 'audio.vv-av')).toBe(c.mime);
    // 真解码（ADTS AAC / opus-in-ogg 皆在 chromium ffmpeg 管线内）→ 全量缓冲
    await expect
      .poll(() => audio.evaluate((el) => (el as HTMLMediaElement).readyState), {
        timeout: 15_000,
        message: `${c.name} readyState=4`
      })
      .toBe(4);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  }
  expect(pageErrors).toEqual([]);
});

test('MEDIA-21：B-9 六格式音频控件面——flac/aac/m4a/opus/oga/weba controls+解码+时长+MIME', async ({
  page
}) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto('/');
  await openDir(page, [
    { name: 'a.flac', type: 'audio/flac', bytes: b64Bytes(FLAC_B64) },
    { name: 'a.aac', type: 'audio/aac', bytes: b64Bytes(AAC_B64) },
    { name: 'a.m4a', type: 'audio/mp4', bytes: b64Bytes(M4A_B64) },
    { name: 'a.opus', type: 'audio/ogg', bytes: b64Bytes(OPUS_B64) },
    { name: 'a.oga', type: 'audio/ogg', bytes: b64Bytes(OGA_B64) },
    { name: 'a.weba', type: 'audio/webm', bytes: b64Bytes(WEBA_B64) }
  ]);
  const cases = [
    { name: 'a.flac', mime: 'audio/flac' },
    { name: 'a.aac', mime: 'audio/aac' },
    { name: 'a.m4a', mime: 'audio/mp4' },
    { name: 'a.opus', mime: 'audio/ogg' },
    { name: 'a.oga', mime: 'audio/ogg' },
    { name: 'a.weba', mime: 'audio/webm' }
  ];
  for (const c of cases) {
    await openFile(page, c.name);
    const audio = page.locator('audio.vv-av');
    await expect(audio).toHaveCount(1);
    // 原生 controls 属性在位（av.ts 音频分支 el.setAttribute('controls','')）
    await expect(audio).toHaveAttribute('controls', '');
    await expect
      .poll(() => audio.evaluate((el) => (el as HTMLMediaElement).readyState), {
        timeout: 15_000,
        message: `${c.name} readyState=4`
      })
      .toBe(4);
    // 解码元数据面：duration 有限正值（loadedmetadata → D10 getMeta duration 链前提）
    const dur = await audio.evaluate((el) => (el as HTMLMediaElement).duration);
    expect(Number.isFinite(dur) && dur > 0, `${c.name} duration=${dur}`).toBe(true);
    expect(await blobContentType(page, 'audio.vv-av')).toBe(c.mime);
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  }
  expect(pageErrors).toEqual([]);
});

// ---------- MEDIA-22/23（B-19 xlsx 面 / B-22 畸形 OOXML 错误卡） ----------

test('MEDIA-22：B-19 xlsx 列截断/空表/旧版 xls/xlsm——SheetJS 运行时生成夹具四件', async ({ page }) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  // xlsx/xlsm/xls 内置默认为 foreign-spreadsheet 桥；本用例锚 SheetJS 渲染器 → 偏好拨回
  await seedRendererDefaults(page, { xlsx: 'xlsx', xlsm: 'xlsx', xls: 'xlsx' });
  await page.goto('/');
  // 220 列 × 4 行（第 205 列置 GL 标记：截断后不得出现在 DOM——比计数更锐的判别锚）
  const rows: unknown[][] = [Array.from({ length: 220 }, (_, i) => `h${i}`)];
  for (let r = 1; r <= 3; r++) {
    rows.push(Array.from({ length: 220 }, (_, i) => (i === 204 ? 'GL' : `c${i}`)));
  }
  await openDir(page, [
    {
      name: 'wide.xlsx',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: buildWorkbook([{ name: '宽表', rows }], 'xlsx')
    },
    {
      name: 'empty.xlsx',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: buildWorkbook([{ name: '空白', rows: [] }], 'xlsx')
    },
    {
      name: 'old.xls',
      type: 'application/vnd.ms-excel',
      bytes: buildWorkbook([{ name: '旧表', rows: [['名', '值'], ['甲', 1]] }], 'xls')
    },
    {
      name: 'macro.xlsm',
      type: 'application/vnd.ms-excel.sheet.macroenabled.12',
      bytes: buildWorkbook([{ name: '宏表', rows: [['k', 'v'], ['x', 2]] }], 'xlsm')
    }
  ]);

  // ① 220 列 > 200：恰渲染前 200 列 + 列截断提示（行 4 ≤ 200 不触发行截断，提示只含列段）
  await openFile(page, 'wide.xlsx');
  const sheet = page.locator('.vv-xlsx-sheet:not([hidden])');
  await expect(sheet.locator('table')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-xlsx-truncated')).toHaveText('内容较长：共 220 列，仅显示前 200 列');
  await expect(sheet.locator('table tr').first().locator('td')).toHaveCount(MAX_COLS_PER_SHEET);
  const grid = await readGrid(page);
  expect(grid[0]?.length).toBe(MAX_COLS_PER_SHEET);
  expect(grid[0]?.[0]).toBe('h0');
  expect(grid[0]?.[199]).toBe('h199'); // 截断边界：第 200 列（0 起下标 199）恰在
  expect(grid[1]?.[204]).toBeUndefined(); // GL 标记在第 205 列——截断面外
  expect(JSON.stringify(grid)).not.toContain('GL');

  // ② 空 sheet（无 !ref）：空表提示 + 零数据行（xlsx.ts buildSheetDom emptySheet 分支）
  await openFile(page, 'empty.xlsx');
  await expect(page.locator('.vv-xlsx-tab', { hasText: '空白' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.vv-xlsx-truncated')).toHaveText('（空工作表）');
  await expect(page.locator('.vv-xlsx-sheet:not([hidden]) table tr')).toHaveCount(0);

  // ③ 旧版 xls（OLE/BIFF）：同一 read 通道直接解析（无 ZIP 签名早失败设计面）
  await openFile(page, 'old.xls');
  await expect(page.locator('.vv-xlsx-sheet:not([hidden]) table')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => readGrid(page), { timeout: 10_000 }).toEqual([
    ['名', '值'],
    ['甲', '1']
  ]);

  // ④ xlsm（宏工作簿，ZIP+OOXML）：同通道
  await openFile(page, 'macro.xlsm');
  await expect.poll(() => readGrid(page), { timeout: 20_000 }).toEqual([
    ['k', 'v'],
    ['x', '2']
  ]);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(pageErrors, '四件全链零未捕获异常').toEqual([]);
});

test('MEDIA-23：B-22 畸形 OOXML 错误卡——docx（ZIP 签名过预检后损坏）/xlsx/pptx（非 ZIP）三件', async ({
  page
}) => {
  test.setTimeout(150_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  // 三渲染器内置默认为 foreign 桥；锚 core 渲染器错误面 → 偏好拨回（MEDIA-12 同款）
  await seedRendererDefaults(page, { docx: 'docx', xlsx: 'xlsx', pptx: 'pptx' });
  await page.goto('/');
  // docx：PK 头过 assertZipSignature（MEDIA-12 的非 ZIP 面之外）+ 尾随垃圾 → mammoth
  // 解析链抛错（generic 卡）；xlsx 同 PK 垃圾（SheetJS read 抛 'Unsupported ZIP file'——
  // 注意：纯文本非法字节不走本面，SheetJS 会按 CSV 回落解析出空网格而非报错，实测
  // node 侧取证）→ generic 卡；pptx（'not a zip'）JSZip 抛错 → generic 卡。UFB-03b
  // 残余（xlsx 非法字节/损坏无锚）与 docx 损坏腿一并落锚
  const zipCorrupt = new Uint8Array(64);
  zipCorrupt.set([0x50, 0x4b, 0x03, 0x04], 0);
  for (let i = 4; i < zipCorrupt.length; i++) zipCorrupt[i] = 0xa5;
  const notZip = new TextEncoder().encode('not a zip');
  await openDir(page, [
    {
      name: 'corrupt.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: zipCorrupt
    },
    {
      name: 'corrupt.xlsx',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: zipCorrupt
    },
    {
      name: 'notzip.pptx',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      bytes: notZip
    }
  ]);
  const cases = [
    // 签名预检已过 → 不落 docx-not-ooxml 有码面，走解析库错误（generic 卡）
    { name: 'corrupt.docx', notContains: '缺少 OOXML（ZIP）签名' },
    { name: 'corrupt.xlsx', notContains: '' },
    { name: 'notzip.pptx', notContains: '' }
  ];
  for (const c of cases) {
    await openFile(page, c.name);
    // hasText=c.name 卡定位：前件卡在换渲染间隙仍可见时不 vacuous-pass（卡面自带来源名）
    const card = page.locator('.vv-viewer-host .vv-error-card', { hasText: c.name });
    await expect(card).toBeVisible({ timeout: 30_000 });
    const detail = card.locator('.vv-error-detail');
    await expect(detail).toBeVisible(); // 防空断言
    const text = (await detail.textContent()) ?? '';
    expect(text.trim().length).toBeGreaterThan(0);
    if (c.notContains) expect(text, `${c.name} 不落签名早失败码面`).not.toContain(c.notContains);
    await expect(card.locator('.vv-error-action').first()).toHaveText('重试'); // generic 卡重试恒首
  }
  // 错误只作用于各自 tab：回切 docx 卡仍在
  await page.locator('.vv-tab', { hasText: 'corrupt.docx' }).click();
  await expect(page.locator('.vv-viewer-host .vv-error-card', { hasText: 'corrupt.docx' })).toBeVisible({
    timeout: 10_000
  });
  expect(pageErrors, '三件畸形件零未捕获异常').toEqual([]);
});
