import { test, expect, type Page } from '@playwright/test';
import { ensureRightDrawer } from './drawer';
import { openDirBytes, openFile, openRightIfNarrow, waitAppMounted } from './helpers';

/**
 * 编码探测升级 e2e（议题三，ENC-01~05）：Task 7（d5915e2）UTF-32 BOM 识别 +
 * Task 8（4e70590）chardet 精判分层的端到端实证（ENC-03..05 补 UTF-16BE /
 * UTF-32BE / UTF-8 BOM+中文+搜索矩阵）：
 * - ENC-01 Shift-JIS 文本（无 BOM、非 UTF-8 → 初始判 gb18030）→ 精判翻转
 *   shift_jis，编码行显示 + 解码无乱码；
 * - ENC-02 UTF-32LE BOM（FF FE 00 00 为 FF FE 的前缀包含，Task 7 前置判）→
 *   编码行 utf-32le + 定长解码内容正确。
 * - ENC-06 跨渲染器编码展示（S-G6 补锚，2026-12-22 残余收口批）：同一 GB18030 /
 *   UTF-16LE BOM 文件在 code/markdown/hex 三渲染器的编码面（code·markdown getMeta
 *   同帧保持精判编码；hex 无 getMeta 编码行收敛为不显示、不误报）。
 *
 * 校准事实（简报锚的实测修正，2026-10-28，Task 8 probe 佐证）：
 * ① ENC-01 fixture 换真 cp932 样本——简报原样本（ASCII 头 + あ×40 的 0x82 0x60）
 *   高度重复字节上 chardet 2.2.0 analyse[0] 实为 windows-1252:98（sbcs Latin
 *   ngram 误报，置信度 0–100 量纲），mbcs Shift_JIS 弱匹配仅 10 分垫底——精判
 *   不会采纳，该 fixture 下断言 shift_jis 必败。改用「日本語のテキスト。
 *   // comment\n」×3 的 cp932 字节（87B，与 packages/vviewer-core/test/encodingRefine.test.ts
 *   sjisBytes 同源），实测 analyse[0] = Shift_JIS:100 居首（次位 windows-1252:60），
 *   ≥ CONFIDENCE_MIN(90) 且在白名单 → det.encoding 翻转 shift_jis。
 * ② 断言锚：编码行走 .meta-panel 宽锚 toContainText（MetaPanel.svelte 编码行
 *   `<div class="meta-row"><dt>编码</dt><dd>{fileMeta.encoding}</dd></div>`，
 *   fileMeta 由渲染实例 getMeta 上行，dispatcher 在 render 前完成精判——
 *   dispatcher.ts:316 初始精判 + redetectWithFull 同源，无需更窄锚）；内容锚
 *   .vv-code-pre 为 code 域既有用法（t-md/t-hl/b-code-highlight-degrade 同款）。
 *   精判就位后 renderCode 以 shift_jis/utf-32le 解码（decodeText 单源，Task 7），
 *   编码行与内容同帧转绿，两锚无时序分叉。
 * ③ ENC-02 的 utf-32le 精判无关（refineEncoding 门控仅 gb18030）：BOM 直判即定案，
 *   decodeText 剥 BOM 后按 4 字节码元定长解码，非法码点才落 U+FFFD——'AB' 正常。
 *
 * 通道：目录注入经 __vvOpenDirImpl 只建目录 tab（helpers.ts openDirBytes，组名 enc）
 * ——文件 tab 须补树行点击打开（helpers.ts openFile）；≤900px 文件树、≤600px 右栏
 * （MetaPanel）各收进抽屉，经 helpers openFile/openRightIfNarrow 适配；default 套件
 * chromium+mobile 双 project 全跑。
 */

/** 「日本語のテキスト。// comment\n」×3 的 Shift-JIS（cp932）字节（87B）——与
 * encodingRefine.test.ts sjisBytes 同源；Task 8 probe 实测 analyse[0] =
 * [{confidence:100, name:'Shift_JIS', lang:'ja'}, …]。 */
function sjisBytes(): Uint8Array {
  return new Uint8Array([
    0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x82, 0xcc, 0x83, 0x65, 0x83, 0x4c, 0x83, 0x58, 0x83, 0x67,
    0x81, 0x42, 0x2f, 0x2f, 0x20, 0x63, 0x6f, 0x6d, 0x6d, 0x65, 0x6e, 0x74, 0x0a, 0x93, 0xfa, 0x96,
    0x7b, 0x8c, 0xea, 0x82, 0xcc, 0x83, 0x65, 0x83, 0x4c, 0x83, 0x58, 0x83, 0x67, 0x81, 0x42, 0x2f,
    0x2f, 0x20, 0x63, 0x6f, 0x6d, 0x6d, 0x65, 0x6e, 0x74, 0x0a, 0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea,
    0x82, 0xcc, 0x83, 0x65, 0x83, 0x4c, 0x83, 0x58, 0x83, 0x67, 0x81, 0x42, 0x2f, 0x2f, 0x20, 0x63,
    0x6f, 0x6d, 0x6d, 0x65, 0x6e, 0x74, 0x0a
  ]);
}

/** 注入 → 开文件 tab → 断言编码行与解码内容（20s 与套件负载口径一致） */
async function openAndAssert(page: Page, name: string, bytes: Uint8Array, encoding: string, content: string): Promise<void> {
  await waitAppMounted(page);
  await openDirBytes(page, 'enc', name, bytes);
  await openFile(page, name);
  await openRightIfNarrow(page);
  await expect(page.locator('.meta-panel')).toContainText(encoding, { timeout: 20_000 });
  await expect(page.locator('.vv-code-pre')).toContainText(content, { timeout: 20_000 });
}

/**
 * 右抽屉关闭（状态驱动终态判定）：transform 读数在 software rendering 下会被主线程
 * 忙等（编码精判/渲染）冻结在过渡中间值——ensureRightDrawer 的 transform 口径会把
 * 「正在开」误读成「已关」而 no-op，随后 backdrop 拦截后续树行点击（本轮门禁实证）。
 * backdrop 随 drawers 状态翻转即消失（非 transform 驱动），是唯一可靠终态信号。
 */
async function closeRightDrawer(page: Page): Promise<void> {
  const hasBackdrop = await page.evaluate(
    () => document.querySelectorAll('.vv-drawer-backdrop').length > 0
  );
  if (!hasBackdrop) return;
  await page.locator('.vv-right-toggle').click();
  await expect
    .poll(() => page.evaluate(() => document.querySelectorAll('.vv-drawer-backdrop').length), {
      timeout: 5_000
    })
    .toBe(0);
}

test.describe('编码探测升级（ENC）', () => {
  test('ENC-01 Shift-JIS 文本：精判 shift_jis + 无乱码', async ({ page }) => {
    test.setTimeout(60_000);
    // 无 BOM、严格 UTF-8 校验失败 → 初始 gb18030 → chardet 精判 Shift_JIS:100
    // 翻转（校准①）；正确解码必现「日本語のテキスト」，误判解码则为 mojibake
    await openAndAssert(page, 'sjis.txt', sjisBytes(), 'shift_jis', '日本語のテキスト');
  });

  test('ENC-02 UTF-32LE BOM 文件：编码行 utf-32le + 定长解码内容正确', async ({ page }) => {
    test.setTimeout(60_000);
    // BOM（FF FE 00 00）+ 'AB'（41 00 00 00 42 00 00 00）：Task 7 前置判 +
    // decodeText 定长解码（校准③，精判门控不涉 utf-32le）
    const b = new Uint8Array([0xff, 0xfe, 0x00, 0x00, 0x41, 0, 0, 0, 0x42, 0, 0, 0]);
    await openAndAssert(page, 'u32.txt', b, 'utf-32le', 'AB');
  });

  test('ENC-03 UTF-16BE BOM 文件：编码行 utf-16be + 解码内容正确', async ({ page }) => {
    test.setTimeout(60_000);
    // BOM（FE FF）+ 'AB'（00 41 00 42）：BOM 直判 utf-16be；TextDecoder('utf-16be')
    // 自动剥 BOM → 正文 AB（无 U+FEFF 残留）
    const b = new Uint8Array([0xfe, 0xff, 0x00, 0x41, 0x00, 0x42]);
    await openAndAssert(page, 'u16be.txt', b, 'utf-16be', 'AB');
  });

  test('ENC-04 UTF-32BE BOM 文件：编码行 utf-32be + 定长解码内容正确', async ({ page }) => {
    test.setTimeout(60_000);
    // BOM（00 00 FE FF）+ 'AB'（00 00 00 41 00 00 00 42）：BOM 直判 + decodeText
    // utf-32be 定长解码（消费侧显式剥 BOM，对齐 TextDecoder 语义）
    const b = new Uint8Array([0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00, 0x42]);
    await openAndAssert(page, 'u32be.txt', b, 'utf-32be', 'AB');
  });

  test('ENC-05 UTF-8 BOM + 中文文件：编码行 utf-8、正文无 BOM 残留且搜索命中 1', async ({ page }) => {
    test.setTimeout(60_000);
    // BOM（EF BB BF）+ UTF-8 '编码测试\n'：编码行 utf-8；TextDecoder('utf-8') 剥
    // BOM → 首字符码点须为 '编'（非 U+FEFF）；/ 搜索「编码」计数 1/1
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('编码测试\n')]);
    await openAndAssert(page, 'u8bom.txt', bytes, 'utf-8', '编码测试');
    const firstBody = page.locator('.vv-code-line[data-line="0"] .vv-code-body');
    await expect(firstBody).toHaveText('编码测试', { timeout: 20_000 });
    const firstCodePoint = await firstBody.evaluate((el) => (el.textContent ?? '').codePointAt(0));
    expect(firstCodePoint).not.toBe(0xfeff);
    expect(firstCodePoint).toBe('编'.codePointAt(0));

    // 窄视口右栏抽屉先收（SearchPanel 在查看区，浮动面板不被抽屉遮挡）
    await ensureRightDrawer(page, false);
    await page.keyboard.press('/');
    await expect(page.locator('.vv-search-panel')).toBeVisible();
    await expect(page.locator('.vv-search-input')).toBeFocused();
    await page.keyboard.insertText('编码');
    await expect(page.locator('.vv-search-count')).toHaveText('1/1', { timeout: 10_000 });
  });

  // C-K2 补锚（2026-12-23 残余收口批，ENC-07）：chardet 精判白名单语言矩阵——
  // cp1252 / euc-kr / big5 三语言经产品链路（gb18030 初始 → chardet analyse ≥90
  // 置信 + 白名单 → 翻转 → TextDecoder 解码）各翻各的标签。样本校准（2026-12-23
  // probe，chardet 2.2.0 实测）：cp1252 需「拉丁后缀高频词 + 0x80-0x9F 区排版字符
  // （弯引号/破折号/省略号）」才能上 98 分（纯西文自然文本 34~79 分过不了
  // CONFIDENCE_MIN=90——ENC-01 校准①的同款纪律）；euc-kr/big5 双字节区自然句
  // 即 100 分。三样本同时是 packages/vviewer-detect 真探针单测的同一组字节
  // （单测直打 refineEncoding，本锚走 dispatcher→MetaPanel 产品面）。
  test('ENC-07 chardet 白名单语言矩阵：cp1252/euc-kr/big5 精判翻转 + 解码无乱码', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await waitAppMounted(page);

    // cp1252（windows-1252）：葡萄牙语后缀高频词 ×100 + 弯引号/单引号/破折号/省略号
    // （0x93/0x94/0x91/0x92/0x97/0x85——与 iso-8859-1 的判别面），135→14.8KB
    const cp1252Text =
      'informação ação não associação então estão coração região nação função educação comunicação decisão pressão expansão união “aspas” ‘singles’—traço…\n';
    const cp1252Map: Record<string, number> = {
      '“': 0x93,
      '”': 0x94,
      '‘': 0x91,
      '’': 0x92,
      '—': 0x97,
      '…': 0x85
    };
    const cp1252 = new Uint8Array(
      Array.from(cp1252Text.repeat(100), (ch) => cp1252Map[ch] ?? ch.charCodeAt(0))
    );

    // euc-kr：「안녕하세요. 이것은 인코딩 테스트 텍스트입니다.\n」×3（141B；
    // python euc_kr 编码器生成，analyse 实测 EUC-KR:100 居首）
    const euckr = new Uint8Array([
      0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x2e, 0x20, 0xc0, 0xcc, 0xb0,
      0xcd, 0xc0, 0xba, 0x20, 0xc0, 0xce, 0xc4, 0xda, 0xb5, 0xf9, 0x20, 0xc5, 0xd7, 0xbd, 0xba,
      0xc6, 0xae, 0x20, 0xc5, 0xd8, 0xbd, 0xba, 0xc6, 0xae, 0xc0, 0xd4, 0xb4, 0xcf, 0xb4, 0xd9,
      0x2e, 0x0a, 0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x2e, 0x20, 0xc0,
      0xcc, 0xb0, 0xcd, 0xc0, 0xba, 0x20, 0xc0, 0xce, 0xc4, 0xda, 0xb5, 0xf9, 0x20, 0xc5, 0xd7,
      0xbd, 0xba, 0xc6, 0xae, 0x20, 0xc5, 0xd8, 0xbd, 0xba, 0xc6, 0xae, 0xc0, 0xd4, 0xb4, 0xcf,
      0xb4, 0xd9, 0x2e, 0x0a, 0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x2e,
      0x20, 0xc0, 0xcc, 0xb0, 0xcd, 0xc0, 0xba, 0x20, 0xc0, 0xce, 0xc4, 0xda, 0xb5, 0xf9, 0x20,
      0xc5, 0xd7, 0xbd, 0xba, 0xc6, 0xae, 0x20, 0xc5, 0xd8, 0xbd, 0xba, 0xc6, 0xae, 0xc0, 0xd4,
      0xb4, 0xcf, 0xb4, 0xd9, 0x2e, 0x0a
    ]);

    // big5：「這是一段繁體中文測試文字，用於編碼偵測。\n」×3（123B；python big5
    // 编码器生成，analyse 实测 Big5:100 居首、ISO-8859-1:25 次席）
    const big5 = new Uint8Array([
      0xb3, 0x6f, 0xac, 0x4f, 0xa4, 0x40, 0xac, 0x71, 0xc1, 0x63, 0xc5, 0xe9, 0xa4, 0xa4, 0xa4,
      0xe5, 0xb4, 0xfa, 0xb8, 0xd5, 0xa4, 0xe5, 0xa6, 0x72, 0xa1, 0x41, 0xa5, 0xce, 0xa9, 0xf3,
      0xbd, 0x73, 0xbd, 0x58, 0xb0, 0xbb, 0xb4, 0xfa, 0xa1, 0x43, 0x0a, 0xb3, 0x6f, 0xac, 0x4f,
      0xa4, 0x40, 0xac, 0x71, 0xc1, 0x63, 0xc5, 0xe9, 0xa4, 0xa4, 0xa4, 0xe5, 0xb4, 0xfa, 0xb8,
      0xd5, 0xa4, 0xe5, 0xa6, 0x72, 0xa1, 0x41, 0xa5, 0xce, 0xa9, 0xf3, 0xbd, 0x73, 0xbd, 0x58,
      0xb0, 0xbb, 0xb4, 0xfa, 0xa1, 0x43, 0x0a, 0xb3, 0x6f, 0xac, 0x4f, 0xa4, 0x40, 0xac, 0x71,
      0xc1, 0x63, 0xc5, 0xe9, 0xa4, 0xa4, 0xa4, 0xe5, 0xb4, 0xfa, 0xb8, 0xd5, 0xa4, 0xe5, 0xa6,
      0x72, 0xa1, 0x41, 0xa5, 0xce, 0xa9, 0xf3, 0xbd, 0x73, 0xbd, 0x58, 0xb0, 0xbb, 0xb4, 0xfa,
      0xa1, 0x43, 0x0a
    ]);

    // 三语言各翻各标签 + 按该标签解码无乱码（误判解码必 mojibake——与 ENC-01 同判据）
    await openAndAssert(page, 'k2-cp1252.txt', cp1252, 'windows-1252', 'informação');
    await closeRightDrawer(page);
    await openAndAssert(page, 'k2-euckr.txt', euckr, 'euc-kr', '안녕하세요');
    await closeRightDrawer(page);
    await openAndAssert(page, 'k2-big5.txt', big5, 'big5', '這是一段繁體中文');
  });

  // S-G6 补锚（2026-12-22 残余收口批）：跨渲染器编码展示——同一非 UTF-8 文件在
  // code / markdown / hex 三渲染器下的编码面。dispatcher 渲染前精判单源（三渲染器
  // 共用同一 det.encoding），code 与 markdown 实例 getMeta 上行编码（状态栏「编码:」
  // 段 + MetaPanel 编码行同帧一致）；hex 实例无 getMeta → readInstanceMeta 单次读取
  // 走「无 meta」支路（metaLabel ''、编码行收敛为不显示）——不误报 utf-8 是本锚的
  // 负断言对象（MetaPanel.svelte 编码行仅 fileMeta.encoding 在场才渲染）。
  test('ENC-06 跨渲染器编码展示：同一 GB18030 / UTF-16LE BOM 文件在 code/markdown/hex 的编码面一致', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await waitAppMounted(page);

    // GB18030 件（「中文测试 gb」：GB2312 双字节 + ASCII；无 BOM 非 UTF-8 → 精判
    // gb18030，ENC-01 同款判定链）与 UTF-16LE BOM 件（BOM 直判，decodeText 剥 BOM）
    const gb = new Uint8Array([
      0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4, 0x20, 0x67, 0x62, 0x0a
    ]);
    const utf16le = (() => {
      const body = 'u16 cross\n';
      const b = new Uint8Array(2 + body.length * 2);
      b[0] = 0xff;
      b[1] = 0xfe;
      for (let i = 0; i < body.length; i++) {
        b[2 + i * 2] = body.charCodeAt(i) & 0xff;
        b[3 + i * 2] = body.charCodeAt(i) >> 8;
      }
      return b;
    })();
    await openDirBytes(page, 'enc6a', 'cross-gb.txt', gb);
    await openDirBytes(page, 'enc6b', 'cross-u16.txt', utf16le);

    // ── GB18030 件：code → markdown → hex ──
    await openFile(page, 'cross-gb.txt');
    await openRightIfNarrow(page);
    await expect(page.locator('.meta-panel')).toContainText('gb18030', { timeout: 20_000 });
    await expect(page.locator('.vv-code-pre')).toContainText('中文测试', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('编码: gb18030');

    // markdown override：同一精判编码随实例 getMeta 保持，正文按 gb18030 解码无乱码
    await page.locator('.meta-openwith').selectOption('markdown');
    await expect(page.locator('.vv-markdown')).toContainText('中文测试', { timeout: 20_000 });
    await expect(page.locator('.meta-panel')).toContainText('gb18030', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('编码: gb18030');
    await expect(page.locator('.meta-openwith-manual')).toHaveCount(1); //（手动）徽标

    // hex override：字节面渲染；编码行随 getMeta 缺席收敛为不显示（不误报 utf-8/
    // gb18030），状态栏元数据段同样退场
    await page.locator('.meta-openwith').selectOption('hex');
    await expect(page.locator('.vv-hex')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.meta-panel .meta-row', { hasText: '编码' })).toHaveCount(0);
    await expect(page.locator('.meta-panel')).not.toContainText('utf-8');
    await expect(page.locator('.vv-statusbar')).not.toContainText('编码: gb18030');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);

    // ── UTF-16LE BOM 件：code → markdown → hex（BOM 直判跨渲染器同链）──
    // mobile 右抽屉先收（backdrop 会拦截树行点击——UFB/ENC 抽屉适配惯例）
    await closeRightDrawer(page);
    await openFile(page, 'cross-u16.txt');
    await openRightIfNarrow(page);
    await expect(page.locator('.meta-panel')).toContainText('utf-16le', { timeout: 20_000 });
    await expect(page.locator('.vv-code-pre')).toContainText('u16 cross', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('编码: utf-16le');

    await page.locator('.meta-openwith').selectOption('markdown');
    await expect(page.locator('.vv-markdown')).toContainText('u16 cross', { timeout: 20_000 });
    await expect(page.locator('.meta-panel')).toContainText('utf-16le', { timeout: 20_000 });
    await expect(page.locator('.vv-statusbar')).toContainText('编码: utf-16le');

    await page.locator('.meta-openwith').selectOption('hex');
    await expect(page.locator('.vv-hex')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.meta-panel .meta-row', { hasText: '编码' })).toHaveCount(0);
    await expect(page.locator('.meta-panel')).not.toContainText('utf-16le');
    await expect(page.locator('.vv-statusbar')).not.toContainText('编码: utf-16le');
    await expect(page.locator('.vv-error-card')).toHaveCount(0);
  });
});
