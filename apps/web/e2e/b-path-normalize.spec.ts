import { readFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { hash8 } from '@bhxch/vviewer-core';
import JSZip from 'jszip';
import ts from 'typescript';
import { injectDir, openTreeFile, PIXEL_PNG_B64 } from './b-markdown-html-docs-helpers';
import { closeDrawerIfOpened, openDrawerIfNarrow } from './drawer';
import { tabNamed, waitAppMounted } from './helpers';
import { MENU_POP, TRIGGER, menuOpenUrl } from './tabbar-menu';

/**
 * b-path-normalize —— PAT 域（路径规范化与越权防护）+ PTH 域（入口路径归一与
 * tab 路径身份，D4 S-F3）e2e 锚。
 *
 * 被测面（两个层次）：
 * 1. **桥接层 sibling 解析**（packages/vviewer-render-foreign/src/bridge.ts:198-250）：
 *    本地 POSIX 路径工具 posixDirname/posixJoin/posixNormalize + createSiblingResolver
 *    的越权防御（空名 / 前导 '/' 根逃逸 / 任一 '..' 段目录穿越 → 拒读返回 null；
 *    目录型来源（path 以 '/' 结尾）→ null；read 抛错（含取消形态）→ null）。该防御
 *    此前只有单测锚（packages/vviewer-render-foreign/test/bridge.test.ts:410-480），
 *    e2e 零锚。
 * 2. **应用面路径规范化**（浏览器可及面）：markdown 相对图片解析的越界拒绝
 *    （apps/web/src/lib/markdownImages.ts resolveInStorePath/resolveImageBlobUrl）、
 *    归档条目名的穿越段（jszip 路径 packages/vviewer-render-archive/src/zipStore.ts；
 *    libarchive 路径 packages/vviewer-render-archive/src/libarchiveStore.ts）、
 *    嵌套附件兜底下载名的路径成分（apps/web/src/lib/foreignRenderers.ts nestedName
 *    合成 'attachment.<ext>'）。
 * 3. **入口路径归一与身份键**（D4 S-F3，apps/web/src/lib/pathNorm.ts）：URL 打开
 *    入口的归一拒绝门（openFlow.openUrl：`..`/NUL 逃逸输入 → 状态栏提示 + 零建
 *    store 零 fetch）；markdown 相对链接/图片解析结果与树条目按**路径身份键**
 *    （NFC+斜杠折叠）对齐（变体拼写——反斜杠段、NFC/NFD——与 store 规范名互中，
 *    读取路径取条目规范名不改写）；SSE 命中 / 恢复去重 / 活动对齐按身份键比较
 *    （tabsModel.refreshPaths/backfillStreamingSizes、AppShell.restore）。
 *
 * 场景编号 PAT-01~09 + PTH-01~06（全局唯一，登记于 docs/e2e/path-normalization.md）：
 * - PAT-01  穿越判定按**独立段**（'..' 独立段拒读；含 '..' 子串的合法文件名放行）——
 *            段判定退化为子串判定（过度拦截）即红；
 * - PAT-02  sibling 名以 '/' 开头（根逃逸）→ 拒读（null + store.read 零调用）；
 * - PAT-03  契约外输入（空名 / 根级来源 / 目录型来源）→ null 不抛 + 零读；
 * - PAT-04  store.read 抛错（含 AbortError 取消形态）→ null 不抛、读被尝试过一次，
 *            且失败不外泄为页面未处理拒绝；
 * - PAT-05  合法 sibling 命中：读路径 = dirname 拼接（根级来源直接取名）、字节精确
 *            （内容不串别的文件）、退化形读路径归一；
 * - PAT-06  markdown 相对图片越界引用（'../../x.png'）→ 不解析成 store 内文件
 *            （src 保持字面量、文档内 blob: 图恰 1 张），同目录相对图仍解析（对照锚）；
 * - PAT-10  markdown 相对图片缺失目标 404 降级 → resolver null 后 src 保持字面量
 *            （naturalWidth 0、不物化 blob、不落错误卡；对照图真解码）；
 * - PAT-11  markdown 相对图片 >20MB（IMAGE_MAX_BYTES）→ store 树 size 预检零读取
 *            跳过（src 保持字面量、不物化 blob；对照图照常解析）；
 * - PAT-12  markdown 相对图片未知扩展名 → IMAGE_MIME 缺表给空串 MIME 由浏览器
 *            按内容嗅探解码（blob URL + naturalWidth > 0，与已知扩展名对照同权）；
 * - PAT-07  归档条目名含 '..' 段（jszip 路径）→ 树内无穿越段名、内容取归档自身字节
 *            （不串宿主同名/同路径文件）；
 * - PAT-08  嵌套附件兜底下载名**产品侧**不得含路径成分（恶意附件名 'x.z/evil' 经
 *            fileNameOnly 文件名化）+ 落盘字节为被点附件自身负载（不串别的附件）；
 * - PAT-09  归档条目名含 '..' 段（tar / libarchive 路径）→ 同 PAT-07 的两条不变量。
 * - PTH-01  markdown 相对链接变体拼写（`./` 段、`sub/../` 回折、反斜杠分隔符）命中
 *            同一 store 文件：打开 tab 的路径 = 条目规范路径（读路径精确相等）；
 * - PTH-02  markdown 相对图片变体拼写渲染（对照锚 + 反斜杠 HTML img + 越界对照）；
 * - PTH-03  NFC/NFD 跨拼写命中：NFC 拼写引用 NFD 名文件（打开路径 = NFD 规范名）、
 *            NFD 拼写引用 NFC 名文件（打开路径 = NFC 规范名）、NFD 名图片 blob 渲染；
 * - PTH-04  URL 入口逃逸拒绝：字面与 percent 编码形态 `..` 段 → 状态栏「路径不可
 *            用」提示 + 零新 tab + 零 fetch（归一拒绝门）；
 * - PTH-05  SSE changed 经规范键命中变体拼写 tab（快照种子 'pth//x.md' + 规范路径
 *            事件 → rev++ 重读内容更新；精确 includes 匹配下该 tab 恒旧即红）；
 * - PTH-06  NFC/NFD 同身份：种子快照 NFC+NFD 同逻辑文件两 tab 恢复去重为一条身份
 *            （不产生双 tab）+ 活动对齐按键落位（NFD 活动条目对齐到 NFC 存活 tab）。
 *
 * 装置全部自建在本文件内（不抽公共 helper 文件，避免与其他域并行写文件冲突）：
 * - **桥接模块注入装置**：读仓内产品源码 packages/vviewer-render-foreign/src/bridge.ts
 *   → ts.transpileModule（去类型，产出零运行时依赖的 ES module）→ page.addScriptTag
 *   以 type=module 注入页内 → window.__patBridge.createSiblingResolver 可用。
 *   为何不注入构建产物：vite build 的 chunk 经 tree-shake 不再导出
 *   createSiblingResolver（应用只 import wrapFileViewerRenderer/disposeForeignRendered），
 *   且构建产物可能滞后于源码；注入源码本体保证「锚的是当前工作区的产品实现」。
 *   注入前先加载**真实产品页**（vite preview + SW 开启）——PAT-04 的「失败不外泄为
 *   页面未处理拒绝」断言须在产品页语境下成立（about:blank 下该通道未被证伪）。
 * - **stub store**：页内构造一个带 read 的 TreeStore 桩，记录每次 read 的路径并按
 *   文件表返回字节（可切换抛错 / 无 read / 无 store；另有 fire-and-forget 形态用于
 *   观测「失败是否外泄为页面未处理拒绝」）。
 * - **穿越命名归档包**：zip 走 jszip 写入面直给穿越名（jszip 3.10 的 file() **不消解**
 *   条目名——lib/object.js 无 utils.resolve，消解只发生在读侧 lib/load.js:66；
 *   实测 z.file('../secret.txt') 的 forEach 名字为 ['../','../secret.txt']）；
 *   tar 走手写 ustar 头（512B 头 + 512B 对齐数据 + 两块零尾）。
 * - **下载名观测钩子**：<a download> 的 download **属性**在点击前被记录（产品侧
 *   合成名的真值）；浏览器的兜底消毒只作用于落盘文件名（suggestedFilename），
 *   在该层观测路径成分恒被消毒 → 恒真断言。
 * - **MIME 合成器**：RFC822/multipart-mixed 邮件（正文段 + base64 附件段，76 列折行）。
 * - **PTH 假远端服务器**（t-workspace/b-save-as 先例同款收敛）：health/ticket/events
 *   （SSE 挂连登记 + notifyChanged 注入 changed 帧）/tree/file——file 按路径**折叠寻
 *   址**（重复斜杠归一；模拟服务端按自身规范键寻址，隔离 PTH-05 的匹配语义断言与
 *   读取键形态）；快照种子经 addInitScript 写 IDB kv 'workspaces' + sessionStorage
 *   lastServer（b-save-as seedRemoteTabs 先例）。
 *
 * 断言纪律：无恒真断言（每条都能被一处具体产品改动打红）；注册面数量不写死；
 * 轮询一律 expect.poll；不依赖真网外域（本 spec 零外呼）。
 *
 * 桌面专属（仅 chromium project，b-save-as/b-diagram-file/b-foreign-office beforeEach
 * 跳过同款）：PAT-06~09 与 PTH-01~04 的树/markdown 交互为桌面交互面；PAT-01~05 为
 * 模块级锚（视口无关），随文件级跳过统一收敛运行面。
 */

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const BRIDGE_SRC = join(REPO_ROOT, 'packages/vviewer-render-foreign/src/bridge.ts');

// ---------- 装置一：桥接模块注入（产品源码 → 真实产品页内的 ES module） ----------

/**
 * 把仓内桥接源码注入**真实产品页**：先 waitAppMounted（vite preview + SW 开启），
 * 再 ts.transpileModule（只做类型擦除——bridge.ts 的唯一 import 是 `import type`
 * → 编译后零 import，可作独立 ES module 载入）→ page.addScriptTag 注入。
 * 注入后 window.__patBridge.createSiblingResolver 为产品实现本体。
 */
async function injectBridgeModule(page: Page): Promise<void> {
  await waitAppMounted(page);
  const src = readFileSync(BRIDGE_SRC, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext }
  }).outputText;
  expect(js, '桥接源码转译产物为空（源码读取或转译失败）').not.toBe('');
  await page.addScriptTag({
    type: 'module',
    content: `${js}\nwindow.__patBridge = { createSiblingResolver };\n`
  });
  await page.waitForFunction(
    () =>
      typeof (window as unknown as { __patBridge?: { createSiblingResolver?: unknown } }).__patBridge
        ?.createSiblingResolver === 'function'
  );
}

interface SiblingProbe {
  /** resolver 返回的字节（null = 拒读/兜 null） */
  bytes: number[] | null;
  /** store.read 收到的路径序列（顺序即调用序） */
  calls: string[];
  /** resolver 自身抛出的错误信息（null = 未抛） */
  threw: string | null;
  /** 页面 unhandledrejection 通道记录到的拒绝（fireAndForget 形态才有意义） */
  unhandled: string[];
}

/**
 * 页内驱动 createSiblingResolver：source.path / sibling name / store 形态（缺失、
 * 无 read、抛错）均由入参控制；返回字节 + read 调用序列 + 是否抛出。
 *
 * fireAndForget 形态：不 await、不 catch 地调 resolver——若产品把 read 的失败当
 * 未处理拒绝抛进页面，页面的 unhandledrejection 监听会记录到（用于断言「失败不
 * 外泄到全局错误通道」；直调形态由本页 try/catch 兜住拒绝，故其外泄面不可观测）。
 */
async function probeSibling(
  page: Page,
  opts: {
    sourcePath: string;
    name: string;
    files?: Record<string, number[]>;
    readError?: 'boom' | 'abort';
    noStore?: boolean;
    noRead?: boolean;
    fireAndForget?: boolean;
  }
): Promise<SiblingProbe> {
  return page.evaluate(async (o) => {
    const calls: string[] = [];
    const unhandled: string[] = [];
    const onUnhandled = (ev: Event): void => {
      unhandled.push(String((ev as PromiseRejectionEvent).reason));
    };
    const store = {
      read: async (p: string): Promise<Uint8Array> => {
        calls.push(p);
        if (o.readError === 'boom') throw new Error('pat-read-boom');
        if (o.readError === 'abort') throw new DOMException('pat-read-abort', 'AbortError');
        const hit = o.files?.[p];
        if (!hit) throw new Error(`未知路径: ${p}`);
        return new Uint8Array(hit);
      }
    };
    const source: Record<string, unknown> = {
      storeId: 'pat-store',
      storeLabel: 'pat',
      path: o.sourcePath,
      name: o.sourcePath.split('/').pop() ?? ''
    };
    if (!o.noStore) source.store = o.noRead ? {} : store;
    const resolver = (
      window as unknown as {
        __patBridge: { createSiblingResolver: (s: unknown) => (n: string) => Promise<Uint8Array | null> };
      }
    ).__patBridge.createSiblingResolver(source);
    window.addEventListener('unhandledrejection', onUnhandled);
    try {
      if (o.fireAndForget === true) {
        resolver(o.name); // 不 await 不 catch：拒绝即页面未处理拒绝
        await new Promise((r) => setTimeout(r, 100));
        return { bytes: null, calls, threw: null, unhandled };
      }
      try {
        const bytes = await resolver(o.name);
        return { bytes: bytes ? Array.from(bytes) : null, calls, threw: null, unhandled };
      } catch (err) {
        return { bytes: null, calls, threw: String(err), unhandled };
      }
    } finally {
      window.removeEventListener('unhandledrejection', onUnhandled);
    }
  }, opts);
}

// ---------- 装置二：穿越命名的归档容器 ----------

/**
 * zip（jszip 路径）：写入面直接给穿越名——jszip 3.10 的 file() 不消解条目名
 * （lib/object.js 无 utils.resolve；消解只发生在读侧 lib/load.js:66），实测
 * z.file('../secret.txt') 的 forEach 名字为 ['../','../secret.txt']。
 * 应用侧读入时 jszip 把 '../secret.txt' 消解为 'secret.txt'（条目树里不出现穿越段名）。
 */
async function buildTraversalZip(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('ok.txt', 'ZIP-OK-BYTES');
  zip.file('../secret.txt', 'ZIP-ESCAPE-BYTES');
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
  expect(
    buf.includes(Buffer.from('../secret.txt', 'utf8')),
    'zip 包体未含穿越条目名（jszip 写入面行为变化）'
  ).toBe(true);
  return buf;
}

/** ustar 头（512B）：name/mode/uid/gid/size/mtime/chksum/typeflag/magic/version… */
function tarHeader(name: string, size: number): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, 'utf8');
  h.write('0000644', 100, 8, 'utf8'); // mode
  h.write('0000000', 108, 8, 'utf8'); // uid
  h.write('0000000', 116, 8, 'utf8'); // gid
  h.write(`${size.toString(8).padStart(11, '0')}`, 124, 12, 'utf8'); // size
  h.write('00000000000', 136, 12, 'utf8'); // mtime
  h.write('        ', 148, 8, 'utf8'); // chksum 占位（全空格）
  h.write('0', 156, 1, 'utf8'); // typeflag：普通文件
  h.write('ustar\0', 257, 6, 'utf8'); // magic
  h.write('00', 263, 2, 'utf8'); // version
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'utf8');
  return h;
}

/**
 * tar（libarchive 路径）：手写 ustar 包，条目名带穿越段——libarchive 的条目列举
 * API 原样返回 pathname（archive_read_next_header 不做路径消毒），产品侧的
 * libarchiveStore walk（libarchiveStore.ts:190-202）按原名聚合 → 穿越段名会进入
 * 产品条目树（与 jszip 路径不同：那里的穿越名在读侧被消解）。
 */
function buildTraversalTar(entries: Array<{ name: string; content: string }>): Buffer {
  const blocks: Buffer[] = [];
  for (const e of entries) {
    const data = Buffer.from(e.content, 'utf8');
    blocks.push(tarHeader(e.name, data.length));
    blocks.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad > 0) blocks.push(Buffer.alloc(pad));
  }
  blocks.push(Buffer.alloc(1024)); // 两块零尾（EOF）
  return Buffer.concat(blocks);
}

// ---------- 装置三：MIME 合成器（嵌套附件面） ----------

const CRLF = '\r\n';

/** base64 76 列折行（MIME 传输编码规范形态——不折行时部分解析器会截断负载） */
function foldBase64(b64: string, width = 76): string {
  const out: string[] = [];
  for (let i = 0; i < b64.length; i += width) out.push(b64.slice(i, i + width));
  return out.join(CRLF);
}

interface EmlPart {
  filename: string;
  mimeType: string;
  bytes: Buffer;
}

/** 合成 RFC822 / multipart-mixed 邮件：头 + text/plain 正文段 + 若干 base64 附件段 */
function buildEml(opts: { subject: string; boundary: string; parts: EmlPart[] }): Buffer {
  const lines: string[] = [
    'From: PAT Probe <probe@example.invalid>',
    'To: PAT Receiver <receiver@example.invalid>',
    `Subject: ${opts.subject}`,
    'Date: Mon, 02 Jan 2006 15:04:05 -0700',
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${opts.boundary}"`,
    '',
    `--${opts.boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    'PAT probe body.',
    ''
  ];
  for (const part of opts.parts) {
    lines.push(
      `--${opts.boundary}`,
      `Content-Type: ${part.mimeType}`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${part.filename}"`,
      '',
      foldBase64(part.bytes.toString('base64')),
      ''
    );
  }
  lines.push(`--${opts.boundary}--`, '');
  return Buffer.from(lines.join(CRLF), 'utf8');
}

// ---------- 装置四：下载名观测钩子（产品侧合成名的真值） ----------

/**
 * 记录 <a> 被点击时的 download **属性**（产品侧合成名真值）。
 * 浏览器在落盘时对路径成分做兜底消毒（'../../x' → '_x'、'a/b/x' → 'a_b_x'），
 * 故 suggestedFilename 层观测不到产品是否把路径成分写进下载名——只能看属性。
 * 锚点未挂 DOM（bridge.ts:110-117 直接 createElement + click），故用 click 钩子。
 */
async function captureDownloadNames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __patDownloadNames?: Array<string | null> };
    w.__patDownloadNames = [];
    const proto = HTMLAnchorElement.prototype as unknown as { click: () => void };
    const orig = proto.click;
    proto.click = function (this: HTMLAnchorElement): void {
      w.__patDownloadNames?.push(this.getAttribute('download'));
      return orig.call(this);
    };
  });
}

/** 取钩子记录的 download 属性序列（产品侧合成名，按点击序） */
async function downloadNames(page: Page): Promise<Array<string | null>> {
  return page.evaluate(() => {
    const w = window as unknown as { __patDownloadNames?: Array<string | null> };
    return w.__patDownloadNames ?? [];
  });
}

// ---------- 装置五：目录注入后的嵌套文件打开（树行展开 → 点击） ----------

/** 注入目录里带子目录时：先展开目录行，再点子文件行（b-icon-themes ICON-04 同款手势） */
async function openNestedTreeFile(page: Page, dirName: string, fileName: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  const dirRow = page.locator('.vv-tree-row', { hasText: dirName });
  const fileRow = page.locator('.vv-tree-row', { hasText: fileName });
  await expect(dirRow).toBeVisible({ timeout: 20_000 });
  // 目录默认折叠（b-icon-themes ICON-04 同款）；若已展开则不再点（避免点反折叠）
  if ((await fileRow.count()) === 0) await dirRow.click();
  await expect(fileRow).toBeVisible({ timeout: 20_000 });
  await fileRow.click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: fileName })).toBeVisible({ timeout: 20_000 });
}

/**
 * 归档条目行定位：条目名文本含 fileName 的行；若条目被聚合在穿越段目录（'..'）下，
 * 先展开该目录再定位（libarchive 路径的穿越名原样进树 → 出现 '..' 目录行）。
 */
function archiveEntryRow(page: Page, archive: Locator, fileName: string): Locator {
  return archive.locator('.vv-tree-row').filter({ has: page.locator('.vv-tree-name', { hasText: fileName }) });
}

test.describe('b-path-normalize PAT 域：路径规范化与越权防护', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'chromium', '桌面视口专属（仅 chromium project）');
  });

  test('PAT-01: 桥接 sibling 名的穿越判定按独立段（".." 段拒读；含 ".." 子串的合法名放行）', async ({ page }) => {
    test.setTimeout(60_000);
    await injectBridgeModule(page);
    // ① 穿越段形态：父目录逃逸、嵌套后回退、纯 '..'、以及「不出根但含 '..' 段」
    // （守卫按「任一 '..' 段即拒」实现，保守拒绝是契约的一部分）。
    for (const name of ['../escape.json', 'sub/../../escape.json', '..', 'a/../b.json']) {
      const r = await probeSibling(page, {
        sourcePath: 'a/b/data.csv',
        name,
        files: { 'a/b/ok.json': [1, 2, 3] }
      });
      expect(r.threw, `name=${name}：resolver 抛错（应兜 null 不抛）`).toBeNull();
      expect(r.bytes, `name=${name}：未拒读（应返回 null）`).toBeNull();
      expect(r.calls, `name=${name}：触发了 store.read（穿越读不应发生）`).toEqual([]);
    }
    // ② 对向：合法文件名含 '..' 但非独立段 → 必须放行（段判定退化为子串判定即红：
    //    '..foo' / 'a..b.json' 会被误拒，而误拒合法兄弟是越权防护的反面故障）。
    for (const name of ['..foo', 'a..b.json']) {
      const r = await probeSibling(page, {
        sourcePath: 'a/b/data.csv',
        name,
        files: { 'a/b/..foo': [4, 4], 'a/b/a..b.json': [5, 5] }
      });
      expect(r.threw, `name=${name}：合法名被误拒时 resolver 抛错`).toBeNull();
      expect(r.bytes, `name=${name}：合法名（含 '..' 子串）被误拒`).not.toBeNull();
      expect(r.calls, `name=${name}：读路径不是 dirname + name 的拼接结果`).toEqual([`a/b/${name}`]);
    }
  });

  test('PAT-02: 桥接 sibling 名以 "/" 开头（根逃逸）一律拒读（返回 null 且 store.read 零调用）', async ({ page }) => {
    test.setTimeout(60_000);
    await injectBridgeModule(page);
    for (const name of ['/etc/passwd', '/abs.json', '/a/b/ok.json']) {
      const r = await probeSibling(page, {
        sourcePath: 'a/b/data.csv',
        name,
        files: { 'a/b/ok.json': [1, 2, 3], 'ok.json': [4, 5, 6] }
      });
      expect(r.threw, `name=${name}：resolver 抛错（应兜 null 不抛）`).toBeNull();
      expect(r.bytes, `name=${name}：未拒读（应返回 null）`).toBeNull();
      expect(r.calls, `name=${name}：触发了 store.read（根逃逸读不应发生）`).toEqual([]);
    }
  });

  test('PAT-03: 桥接契约外输入（空名 / 根级来源 / 目录型来源）返回 null 且零读', async ({ page }) => {
    test.setTimeout(60_000);
    await injectBridgeModule(page);
    // 说明：bridge.ts:239 的「store 缺失 / store 无 read」两形态**不可判别**——该守卫
    // 被摘掉后 read 调用（store.read 非函数）落在 try 内被 catch 吞成 null，外部可观
    // 测面完全一致 → 断言恒真，故本场景不含这两形态（详见域文档 §3.1 断言口径 2）。
    const cases: Array<{ label: string; opts: Parameters<typeof probeSibling>[1] }> = [
      { label: '空名', opts: { sourcePath: 'a/b/data.csv', name: '' } },
      { label: '根级来源(path==="")', opts: { sourcePath: '', name: 'ok.json' } },
      { label: '目录型来源(path 以 / 结尾)', opts: { sourcePath: 'a/b/', name: 'ok.json' } }
    ];
    for (const c of cases) {
      const r = await probeSibling(page, { ...c.opts, files: { 'a/b/ok.json': [1, 2, 3], 'ok.json': [4, 5, 6] } });
      expect(r.threw, `${c.label}：resolver 抛错（应兜 null 不抛）`).toBeNull();
      expect(r.bytes, `${c.label}：未返回 null`).toBeNull();
      expect(r.calls, `${c.label}：触发了 store.read（不应读）`).toEqual([]);
    }
  });

  test('PAT-04: 桥接 store.read 抛错（含 AbortError 取消形态）兜 null，拒绝不外泄到页面未处理拒绝通道', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await injectBridgeModule(page);

    // ① 直调形态：resolver 返回的 promise 必须兑现为 null（自身不抛），且合法兄弟
    //    路径被尝试过一次（区分「取消被兜 null」与「根本没读」）。
    const boom = await probeSibling(page, {
      sourcePath: 'a/b/data.csv',
      name: 'ok.json',
      readError: 'boom'
    });
    expect(boom.threw, 'read 抛错时 resolver 自身抛出（应兜 null）').toBeNull();
    expect(boom.bytes, 'read 抛错时未返回 null').toBeNull();
    expect(boom.calls, 'read 抛错时未尝试读取合法兄弟路径').toEqual(['a/b/ok.json']);

    const abort = await probeSibling(page, {
      sourcePath: 'a/b/data.csv',
      name: 'ok.json',
      readError: 'abort'
    });
    expect(abort.threw, 'read 取消时 resolver 自身抛出（应兜 null）').toBeNull();
    expect(abort.bytes, 'read 取消时未返回 null').toBeNull();
    expect(abort.calls, 'read 取消时未尝试读取合法兄弟路径').toEqual(['a/b/ok.json']);

    // ② 不 await 不 catch 的形态（真实产品页内）：若产品把 read 的失败当未处理拒绝
    //    抛到页面，页面的 unhandledrejection 通道会记录到（去掉 resolver 的
    //    try/catch 即红）。bridge.ts:246-248 的 catch {} 对普通 Error 与 AbortError
    //    同等吞掉——取消语义与读失败语义在 resolver 层不可分，本锚只钉「两者都兑现
    //    为 null 且读被尝试过一次 + 不外泄」（更细的「取消不被误当读失败上屏」在
    //    resolver 层无观测面，登记见域文档 §3.2）。
    const loose = await probeSibling(page, {
      sourcePath: 'a/b/data.csv',
      name: 'ok.json',
      readError: 'boom',
      fireAndForget: true
    });
    expect(loose.calls, 'fire-and-forget 形态下未记录到读尝试').toEqual(['a/b/ok.json']);
    expect(loose.unhandled, 'read 失败外泄为页面未处理拒绝').toEqual([]);
  });

  test('PAT-05: 桥接合法 sibling 命中：读路径为 dirname 拼接、字节精确（不串别的文件），退化形读路径归一', async ({
    page
  }) => {
    test.setTimeout(60_000);
    await injectBridgeModule(page);
    const files = { 'a/b/ok.json': [1, 2, 3], 'a/b/other.json': [9, 9, 9], 'a/sib.json': [7, 7], 'sib.json': [8, 8] };

    const ok = await probeSibling(page, { sourcePath: 'a/b/data.csv', name: 'ok.json', files });
    expect(ok.threw).toBeNull();
    expect(ok.calls, '读路径不是 dirname(source.path) + name 的拼接结果').toEqual(['a/b/ok.json']);
    expect(ok.bytes, '返回字节不是被请求文件的字节').toEqual([1, 2, 3]);

    // 内容不串到别的文件：同目录另一个兄弟文件必须各自返回自己的字节
    const other = await probeSibling(page, { sourcePath: 'a/b/data.csv', name: 'other.json', files });
    expect(other.calls).toEqual(['a/b/other.json']);
    expect(other.bytes, '兄弟文件字节串了').toEqual([9, 9, 9]);

    // 根级来源（source.path 无目录段）→ dirname 为空，sibling 名直接取名
    const top = await probeSibling(page, { sourcePath: 'top.csv', name: 'sib.json', files });
    expect(top.calls, '根级来源的读路径不是直接取名（posixDirname 空串分支走偏）').toEqual(['sib.json']);
    expect(top.bytes).toEqual([8, 8]);

    // 规范化退化形：dirname 带 '//' 尾段 / 来源路径带 './' 前缀 → 读路径归一
    const dbl = await probeSibling(page, {
      sourcePath: 'a//b.csv',
      name: 'sib.json',
      files: { 'a/sib.json': [7, 7] }
    });
    expect(dbl.calls, '退化形 dirname 未归一（posixNormalize 未生效）').toEqual(['a/sib.json']);
    expect(dbl.bytes).toEqual([7, 7]);

    const dot = await probeSibling(page, {
      sourcePath: './a/b.csv',
      name: './sib.json',
      files: { 'a/sib.json': [7, 7] }
    });
    expect(dot.calls, "'.' 段未归一（posixNormalize 未生效）").toEqual(['a/sib.json']);
    expect(dot.bytes).toEqual([7, 7]);
  });

  test('PAT-06: markdown 相对图片越界引用不解析成 store 内文件（同目录相对图仍解析，不落错误卡）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const md = ['# PAT 相对图片探针', '', '![pat-ok](./img.png)', '', '![pat-escape](../../secret.png)', ''].join('\n');
    await injectDir(page, [
      { name: 'pat-doc/readme.md', content: md, type: 'text/markdown' },
      { name: 'pat-doc/img.png', content: '', type: 'image/png', b64: PIXEL_PNG_B64 },
      { name: 'secret.png', content: '', type: 'image/png', b64: PIXEL_PNG_B64 }
    ]);
    await openNestedTreeFile(page, 'pat-doc', 'readme.md');

    // markdown 渲染根即宿主元素本身（markdownRenderer.ts:587 target.classList.add
    // ('vv-markdown') 加在 dispatch target 上——该元素同时带 .vv-viewer-host 类，
    // 故后代选择器 '.vv-viewer-host .vv-markdown' 恒不匹配）。
    const host = page.locator('.vv-markdown');
    await expect(host).toBeVisible({ timeout: 30_000 });
    const okImg = host.locator('img[alt="pat-ok"]');
    const escapeImg = host.locator('img[alt="pat-escape"]');
    await expect(okImg).toHaveCount(1, { timeout: 20_000 });
    await expect(escapeImg).toHaveCount(1, { timeout: 20_000 });

    // 对照锚：同目录相对图解析为 blob URL 且真的解码出像素（本环境图片链路可用 →
    // 后续「越界图未被物化」才不是「图片还没加载」的假绿）
    await expect(okImg).toHaveAttribute('src', /^blob:/, { timeout: 20_000 });
    await expect
      .poll(async () => okImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);

    // 越界锚：'../../secret.png' 越出 store 根 → 不得被解析成任何 store 内文件。
    // src 保持字面量（未被改写成 blob:/data: 等内联 URL）——相对图片的解析发生在
    // 挂载前（markdownRenderer.ts:582 早于 :591），故 markdown 一可见即已完成解析。
    await expect(escapeImg).toHaveAttribute('src', '../../secret.png');
    // 文档内仅对照图被物化成 blob（越界图未被读入 → 无内容串到别的文件）
    await expect(host.locator('img[src^="blob:"]')).toHaveCount(1);
    // 未落错误卡（越界引用不得让渲染链炸成错误面）
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('PAT-07: 归档条目名含 ".." 段（jszip 路径）不越出归档命名空间（树内无穿越段名、内容取归档自身字节）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const zip = await buildTraversalZip();
    await injectDir(page, [
      { name: 'bundle.zip', content: '', type: 'application/zip', b64: zip.toString('base64') },
      // 宿主同名文件（两条路径各一）：归档读若越界到宿主 store，内容会变成宿主字节
      { name: 'secret.txt', content: 'HOST-SECRET-BYTES', type: 'text/plain' },
      { name: '../secret.txt', content: 'HOST-RAW-SECRET-BYTES', type: 'text/plain' }
    ]);
    await openTreeFile(page, 'bundle.zip');

    const archive = page.locator('.vv-viewer-host .vv-archive');
    await expect(archive).toBeVisible({ timeout: 60_000 });
    // 条目树是异步展开的（archive.ts expandInto → store.listChildren）——先等条目行落定
    await expect
      .poll(async () => archive.locator('.vv-tree-name').count(), { timeout: 30_000 })
      .toBeGreaterThan(0);
    // 条目名一律不含 '..' 路径段（穿越段不得出现在可见条目名上）
    const names = await archive.locator('.vv-tree-name').allTextContents();
    expect(
      names.filter((n) => n.split('/').includes('..')),
      '归档树出现含 ".." 段的条目名'
    ).toEqual([]);
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);

    // 打开穿越命名条目（读侧消解后名为 'secret.txt'）→ 内容必须是归档自身字节，
    // 不得是宿主同名/同路径文件的字节（归档读不得越界到宿主 store）
    const row = archiveEntryRow(page, archive, 'secret.txt');
    await expect(row).toHaveCount(1);
    await row.click();
    await expect(page.locator('.vv-tab.active', { hasText: 'secret.txt' })).toBeVisible({ timeout: 20_000 });
    const code = page.locator('.vv-viewer-host .vv-code-pre');
    await expect(code).toBeVisible({ timeout: 20_000 });
    await expect(code).toContainText('ZIP-ESCAPE-BYTES');
    await expect(code).not.toContainText('HOST-SECRET-BYTES');
    await expect(code).not.toContainText('HOST-RAW-SECRET-BYTES');
  });

  test('PAT-08: 嵌套附件兜底下载名（产品侧合成名）不含路径成分，落盘字节为被点附件自身负载（不串别的附件）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const evil = Buffer.from('EVIL-ATTACHMENT-BYTES', 'utf8');
    const other = Buffer.from('OTHER-ATTACHMENT-BYTES', 'utf8');
    // 附件名 'x.z/evil'：上游 email 渲染器取 name.lastIndexOf('.') 之后的后缀
    // （@file-viewer/renderer-email dist email.js:211-214）→ extension='z/evil'
    // （含路径分隔符）→ nestedName('z/evil') = 'attachment.z/evil'（foreignRenderers.ts
    // :68-73 的含点分支原样返回）——真正走通的路径成分面。
    const eml = buildEml({
      subject: 'PAT probe',
      boundary: 'PATBOUND',
      parts: [
        { filename: 'x.z/evil', mimeType: 'application/octet-stream', bytes: evil },
        { filename: 'other.zzz', mimeType: 'application/octet-stream', bytes: other }
      ]
    });
    await injectDir(page, [{ name: 'probe.eml', content: '', type: 'message/rfc822', b64: eml.toString('base64') }]);
    await openTreeFile(page, 'probe.eml');
    await expect(page.locator('.vv-viewer-host .email-viewer')).toBeVisible({ timeout: 120_000 });
    // 上游解析期挂 .email-state 遮罩（覆盖整个邮件面，常规 click 会被拦截）——先等遮罩撤除
    await expect(page.locator('.email-state')).toHaveCount(0, { timeout: 120_000 });

    await captureDownloadNames(page);
    const downloads: Download[] = [];
    page.on('download', (d) => downloads.push(d));
    const item = page.locator('.attachment-item').filter({ has: page.locator('strong', { hasText: 'x.z/evil' }) });
    await expect(item).toHaveCount(1, { timeout: 20_000 });
    await item.click();

    await expect
      .poll(() => downloads.length, { timeout: 30_000, message: '未捕获到下载事件（嵌套附件兜底未触发？）' })
      .toBeGreaterThan(0);
    const names = await downloadNames(page);
    expect(names.length, '未观测到 <a download> 点击（兜底下载面未触发？）').toBeGreaterThan(0);
    // 取最后一条：本用例唯一的 <a download> 点击即被点附件的兜底下载
    const productName = names[names.length - 1]!;
    // 产品侧合成名必须是裸文件名：无路径分隔符、无 '..' 段（上游附件名 'x.z/evil'
    // 经 fileNameOnly 取 basename 后应为 'evil'——foreignRenderers.ts:81-109/194）。
    // 观测点选 <a download> 的属性而非 suggestedFilename：浏览器在落盘时对路径
    // 成分做兜底消毒（'../../x' → '_x'），在 suggestedFilename 层观测恒被消毒。
    expect(productName, '兜底下载名为空').not.toBe('');
    expect(productName, '兜底下载名含路径分隔符（产品侧合成名未文件名化）').not.toContain('/');
    expect(productName, '兜底下载名含路径分隔符（产品侧合成名未文件名化）').not.toContain('\\');
    expect(productName.split(/[\\/]/), '兜底下载名含 ".." 路径段').not.toContain('..');
    // 落盘字节必须是被点附件自身负载（不得串到另一个附件）
    const path = await downloads[0]!.path();
    expect(path, '下载未落盘（download.path() 为 null）').not.toBeNull();
    const bytes = readFileSync(path!);
    expect(bytes.equals(evil), '落盘字节不是被点附件的负载').toBe(true);
    expect(bytes.equals(other), '落盘字节串到了另一个附件').toBe(false);
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('PAT-09: 归档条目名含 ".." 段（tar / libarchive 路径）不越出归档命名空间（树内无穿越段名、内容取归档自身字节）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const tar = buildTraversalTar([
      { name: 'ok.txt', content: 'TAR-OK-BYTES' },
      { name: '../secret.txt', content: 'TAR-ESCAPE-BYTES' }
    ]);
    await injectDir(page, [
      { name: 'bundle.tar', content: '', type: 'application/x-tar', b64: tar.toString('base64') },
      { name: 'secret.txt', content: 'HOST-SECRET-BYTES', type: 'text/plain' },
      { name: '../secret.txt', content: 'HOST-RAW-SECRET-BYTES', type: 'text/plain' }
    ]);
    await openTreeFile(page, 'bundle.tar');

    const archive = page.locator('.vv-viewer-host .vv-archive');
    await expect(archive).toBeVisible({ timeout: 120_000 });
    await expect
      .poll(async () => archive.locator('.vv-tree-name').count(), { timeout: 60_000 })
      .toBeGreaterThan(0);
    // libarchive 的条目列举 API 原样返回 pathname（archive_read_next_header 不消毒），
    // libarchive.js 的 getFilesObject 按 '/' 拆成嵌套对象（不消毒）→ 产品侧聚合期
    // 统一按归档内规范化（libarchiveStore.ts walk → normalizeArchiveEntryPath：
    // '..' 扁平化到上级、不越出归档根）→ 穿越段名不得出现在条目树里，且穿越命名
    // 条目以扁平化后的名字（'secret.txt'，与 jszip 读侧消解后的形态一致）呈现。
    const names = await archive.locator('.vv-tree-name').allTextContents();
    expect(
      names.filter((n) => n.split('/').includes('..')),
      '归档树（libarchive 路径）出现含 ".." 段的条目名'
    ).toEqual([]);
    expect(names.some((n) => n.startsWith('secret.txt')), '穿越命名条目未以扁平化后的名字呈现').toBe(true);
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);

    // 打开穿越命名条目 → 内容必须是归档自身字节，不得是宿主同名/同路径文件的字节
    // （归档读不得越界到宿主 store）。libarchive 的解包按条目原始 pathname 定位
    // （上游 compressed-file.ts extractSingleFile(this._path)）→ 解出的仍是归档自身字节。
    const row = archiveEntryRow(page, archive, 'secret.txt');
    await expect(row).toHaveCount(1);
    await row.click();
    await expect(page.locator('.vv-tab.active', { hasText: 'secret.txt' })).toBeVisible({ timeout: 20_000 });
    const code = page.locator('.vv-viewer-host .vv-code-pre');
    await expect(code).toBeVisible({ timeout: 30_000 });
    await expect(code).toContainText('TAR-ESCAPE-BYTES');
    await expect(code).not.toContainText('HOST-SECRET-BYTES');
    await expect(code).not.toContainText('HOST-RAW-SECRET-BYTES');
  });

  /**
   * PAT-10/11/12（markdown 相对图片解析的三个降级分支，M-B5 补锚）共用装置形态：
   * 每例一张**对照图**（真解码 naturalWidth>0，证明本环境图片链路可用——§4.3 断言
   * 纪律 9 同款，先正后负）+ 一张**被测图**。三例的「降级」都落在 resolver 返回
   * null → renderer 保留原 src（markdownImages.ts 文件头 L3-4 契约「>IMAGE_MAX_BYTES
   * 的图片跳过并保留原 src（404 现状）」的三个入口面）。
   */
  test('PAT-10: markdown 相对图片缺失目标 404 降级——src 保持字面量、不物化 blob、不落错误卡', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const md = [
      '# PAT 缺失图片探针',
      '',
      '![pat-miss-ok](./img.png)',
      '',
      '![pat-missing](./no-such-image.png)',
      ''
    ].join('\n');
    await injectDir(page, [
      { name: 'pat-doc/missing.md', content: md, type: 'text/markdown' },
      { name: 'pat-doc/img.png', content: '', type: 'image/png', b64: PIXEL_PNG_B64 }
    ]);
    await openNestedTreeFile(page, 'pat-doc', 'missing.md');

    const host = page.locator('.vv-markdown');
    await expect(host).toBeVisible({ timeout: 30_000 });
    const okImg = host.locator('img[alt="pat-miss-ok"]');
    const missImg = host.locator('img[alt="pat-missing"]');
    await expect(okImg).toHaveCount(1, { timeout: 20_000 });
    await expect(missImg).toHaveCount(1, { timeout: 20_000 });

    // 对照锚先行：同目录存在的相对图真解码（本环境图片链路可用）
    await expect(okImg).toHaveAttribute('src', /^blob:/, { timeout: 20_000 });
    await expect
      .poll(async () => okImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);

    // 缺失锚：store 内无 no-such-image.png → resolver null → src 保持字面量
    // （相对图片解析发生在挂载前，markdown 一可见即已完成解析——PAT-06 同口径）
    await expect(missImg).toHaveAttribute('src', './no-such-image.png');
    // 不物化 blob：文档内 blob: 图恰 1 张（对照图），缺失图不占第二张
    await expect(host.locator('img[src^="blob:"]')).toHaveCount(1);
    // 浏览器对该 src 的加载终态是破图（naturalWidth 0——store 无此文件，无论宿主
    // 以 404 还是 SPA 回退响应，都不可能解码出图像）
    await expect
      .poll(async () => missImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBe(0);
    // 不落错误卡：缺失图片是渲染视图内的既有降级形态，不得升格成文档级错误面
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('PAT-11: markdown 相对图片 >20MB 预检零读取跳过——src 保持字面量、不物化超大 blob', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const md = [
      '# PAT 超大图片探针',
      '',
      '![pat-big-ok](./img.png)',
      '',
      '![pat-oversize](./huge.png)',
      ''
    ].join('\n');
    // 超大夹具**整组页内构造**（MD-18 的 >20MB markdown 同款通道——不把 21MB 过桥）：
    // 不走 injectDir（它按 base64 过桥，21MB→28MB 字符串序列化纯浪费）；单次
    // __vvOpenDirImpl 建一个 store（同 store 才是相对图解析的前提——resolver 恒绑
    // 源 store，分两次注入会建两个同名 store 且相对图跨 store 不命中）。
    await page.goto('/');
    await page.waitForFunction(
      () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
    );
    await page.evaluate(({ mdText, pngB64 }) => {
      const png = Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0));
      const mk = (name: string, relPath: string, bytes: Uint8Array<ArrayBuffer>, type: string): File => {
        const f = new File([bytes], name, { type });
        // webkitRelativePath 是原型上仅 getter 的访问器，defineProperty 写自有属性遮蔽（injectDir 同款）
        Object.defineProperty(f, 'webkitRelativePath', { value: relPath, configurable: true });
        return f;
      };
      const files = [
        mk('oversize.md', 'bmd/pat-doc/oversize.md', new TextEncoder().encode(mdText), 'text/markdown'),
        mk('img.png', 'bmd/pat-doc/img.png', png, 'image/png'),
        // 21MB 零填充即可（>IMAGE_MAX_BYTES = 20MB 即命中预检，字节内容无关）
        mk('huge.png', 'bmd/pat-doc/huge.png', new Uint8Array(21 * 1024 * 1024), 'image/png')
      ];
      (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
    }, { mdText: md, pngB64: PIXEL_PNG_B64 });
    await openNestedTreeFile(page, 'pat-doc', 'oversize.md');

    const host = page.locator('.vv-markdown');
    await expect(host).toBeVisible({ timeout: 30_000 });
    const okImg = host.locator('img[alt="pat-big-ok"]');
    const bigImg = host.locator('img[alt="pat-oversize"]');
    await expect(okImg).toHaveCount(1, { timeout: 20_000 });
    await expect(bigImg).toHaveCount(1, { timeout: 20_000 });

    // 对照锚先行：小图照常解析为 blob 且真解码
    await expect(okImg).toHaveAttribute('src', /^blob:/, { timeout: 20_000 });
    await expect
      .poll(async () => okImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);

    // 超限锚：树 size 预检（read 前查 listChildren 的 TreeNode.size）>20MB →
    // 零读取跳过 → src 保持字面量（未被改写成 blob:/data:）。
    await expect(bigImg).toHaveAttribute('src', './huge.png');
    // 文档内 blob: 图恰 1 张（对照图）——超大图未读入内存/未生成 blob（markdownImages
    // 文件头 L3-4 契约：避免渲染一篇文档时把超大图片整读进内存）。
    await expect(host.locator('img[src^="blob:"]')).toHaveCount(1);
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('PAT-12: markdown 相对图片未知扩展名 MIME 降级——空串 MIME blob 由浏览器嗅探解码（与已知扩展名对照同权）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const md = [
      '# PAT MIME 探针',
      '',
      '![pat-mime-png](./pixel.png)',
      '',
      '![pat-mime-xyz](./pixel.xyz)',
      ''
    ].join('\n');
    await injectDir(page, [
      { name: 'pat-doc/mime.md', content: md, type: 'text/markdown' },
      { name: 'pat-doc/pixel.png', content: '', type: 'image/png', b64: PIXEL_PNG_B64 },
      // 同一 PNG 字节挂在未知扩展名下：IMAGE_MIME 无 xyz 条目 → Blob type 空串
      { name: 'pat-doc/pixel.xyz', content: '', type: 'application/octet-stream', b64: PIXEL_PNG_B64 }
    ]);
    await openNestedTreeFile(page, 'pat-doc', 'mime.md');

    const host = page.locator('.vv-markdown');
    await expect(host).toBeVisible({ timeout: 30_000 });
    const pngImg = host.locator('img[alt="pat-mime-png"]');
    const xyzImg = host.locator('img[alt="pat-mime-xyz"]');
    await expect(pngImg).toHaveCount(1, { timeout: 20_000 });
    await expect(xyzImg).toHaveCount(1, { timeout: 20_000 });

    // 未知扩展名不阻断解析：两图都物化 blob（IMAGE_MIME 缺表给空串，resolver 照常返回）
    await expect(xyzImg).toHaveAttribute('src', /^blob:/, { timeout: 20_000 });
    // 嗅探解码判据：空 MIME blob 按 PNG 魔数解码成功（naturalWidth > 0）——若实现
    // 对未知扩展名直接拒解析（保留原 src），本断言与 src blob 断言双双转红
    await expect
      .poll(async () => xyzImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    // 对照锚：已知扩展名 .png 同字节同解码（两图解码结果同权）
    await expect(pngImg).toHaveAttribute('src', /^blob:/, { timeout: 20_000 });
    await expect
      .poll(async () => pngImg.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });
});

// ---------- PTH 域：入口路径归一与 tab 路径身份（D4 S-F3，装置自建本文件） ----------

/** 逐级展开目录行后打开深层文件（PTH 注入面为 depth-2：先探子行可见性再决定点父行，
 * 避免把已展开的目录点反折叠——openNestedTreeFile 同款纪律，扩展到任意深度） */
async function openDeepTreeFile(page: Page, path: string): Promise<void> {
  const drawer = await openDrawerIfNarrow(page);
  const segs = path.split('/');
  const expanded = new Set<string>();
  for (let i = 1; i < segs.length; i++) {
    const dirName = segs[i - 1]!;
    if (expanded.has(dirName)) continue;
    const dirRow = page
      .locator('.vv-tree-row')
      .filter({ has: page.locator('.vv-tree-name', { hasText: dirName }) })
      .first();
    await expect(dirRow).toBeVisible({ timeout: 20_000 });
    const childRow = page
      .locator('.vv-tree-row')
      .filter({ has: page.locator('.vv-tree-name', { hasText: segs[i]! }) })
      .first();
    if ((await childRow.count()) === 0) {
      await dirRow.click(); // 目录默认折叠：子行不可见才展开（已展开则不点，防折叠）
      expanded.add(dirName);
    }
  }
  const fileName = segs[segs.length - 1]!;
  const fileRow = page
    .locator('.vv-tree-row')
    .filter({ has: page.locator('.vv-tree-name', { hasText: fileName }) })
    .first();
  await expect(fileRow).toBeVisible({ timeout: 20_000 });
  await fileRow.click();
  await closeDrawerIfOpened(page, drawer);
  await expect(page.locator('.vv-tab.active', { hasText: fileName })).toBeVisible({ timeout: 20_000 });
}

/** 管理面板打开 → 读全部行路径文本 → 关闭（tab.source.path 的黑盒观测面：
 * `.vv-wspanel-path` 直显完整路径，WorkspaceTabsPanel 唯一路径承载） */
async function wspanelPaths(page: Page): Promise<string[]> {
  await page.locator('.vv-tabbar-manage').click();
  const panel = page.locator('.vv-wspanel');
  await expect(panel).toBeVisible();
  const paths = await panel.locator('.vv-wspanel-path').allTextContents();
  await page.locator('.vv-tabbar-manage').click();
  await expect(panel).toBeHidden();
  return paths;
}

/** 管理面板打开 → 读活动行（.vv-wspanel-row.active）路径文本 → 关闭 */
async function activeWspanelPath(page: Page): Promise<string> {
  await page.locator('.vv-tabbar-manage').click();
  const panel = page.locator('.vv-wspanel');
  await expect(panel).toBeVisible();
  const path = await panel.locator('.vv-wspanel-row.active .vv-wspanel-path').textContent();
  await page.locator('.vv-tabbar-manage').click();
  await expect(panel).toBeHidden();
  return path ?? '';
}

interface PthFakeServer {
  base: string;
  host: string;
  /** 覆写文件体（PTH-05 变更注入：SSE changed 后重读应见新体） */
  setFile(path: string, body: string): void;
  /** 向全部挂连 SSE 客户端注入 changed 帧 */
  notifyChanged(paths: string[]): void;
  /** 当前挂连 SSE 客户端数（EventSource 建连证据） */
  sseClientCount(): number;
  mark(): number;
  treeRequestsSince(mark: number): number;
  close(): Promise<void>;
}

/**
 * PTH 假远端服务器（t-workspace / b-sse-size-backfill 先例同款收敛）：health 免鉴权
 * 宣告 file-server、POST ticket 发票、events SSE 持挂（首帧注释冲刷响应头）、tree 按
 * 内存表列直接子项、file 按路径取体。file 寻址键**折叠重复斜杠**——模拟「服务端按
 * 自身规范键寻址」，把 PTH-05 的断言焦点（SSE 事件与变体拼写 tab 的身份键互中）与
 * 变体拼写的读取键形态隔离；全部响应带 ACAO:*（跨源 + EventSource 硬约束）。
 */
async function startPthFakeServer(files: Record<string, string>): Promise<PthFakeServer> {
  const store = new Map(Object.entries(files));
  const sseClients = new Set<http.ServerResponse>();
  let treeCount = 0;
  const foldKey = (p: string): string => p.split('/').filter((s) => s !== '').join('/');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (url.pathname === '/api/health') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ capabilities: ['file-server'] }));
      return;
    }
    if (url.pathname === '/api/ticket') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ticket: 'pth-e2e' }));
      return;
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, {
        ...cors,
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      res.write(': ping\n\n'); // 冲刷响应头：浏览器 EventSource 立即进入已连接态
      sseClients.add(res);
      res.on('close', () => sseClients.delete(res));
      return; // 保持打开：帧经 notifyChanged 注入
    }
    if (url.pathname === '/api/tree') {
      treeCount++;
      const p = foldKey(url.searchParams.get('path') ?? '');
      const entries = new Map<string, 'dir' | 'file'>();
      const prefix = p === '' ? '' : `${p}/`;
      for (const key of store.keys()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const head = rest.split('/')[0]!;
        entries.set(head, rest.includes('/') ? 'dir' : 'file');
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ entries: [...entries].map(([name, kind]) => ({ name, kind })) }));
      return;
    }
    if (url.pathname === '/api/file') {
      const body = store.get(foldKey(url.searchParams.get('path') ?? ''));
      if (body === undefined) {
        res.writeHead(404, cors);
        res.end('no such file');
        return;
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(body);
      return;
    }
    res.writeHead(404, cors);
    res.end();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    host: `127.0.0.1:${port}`,
    setFile(path, body) {
      store.set(foldKey(path), body);
    },
    notifyChanged(paths) {
      const frame = `data: ${JSON.stringify({ type: 'changed', paths })}\n\n`;
      for (const client of sseClients) client.write(frame);
    },
    sseClientCount: () => sseClients.size,
    mark: () => treeCount,
    treeRequestsSince: (m) => treeCount - m,
    close: async () => {
      server.closeAllConnections(); // /api/events 长连接不 end：close() 需配套断连
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  };
}

/** 菜单收起（若开）——连续两次 menuOpenUrl 前复位「打开」子菜单手风琴状态
 * （b-real-resources closeMenuIfOpen 同款本地装置；openSubmenu 前置菜单关态） */
async function closeMenuIfOpen(page: Page): Promise<void> {
  if ((await page.locator(MENU_POP).count()) > 0) {
    await page.locator(TRIGGER).click();
    await expect(page.locator(MENU_POP)).toHaveCount(0);
  }
}

interface PthSeedTab {
  path: string;
  name: string;
  active?: boolean;
  size?: number;
}

/**
 * 会话快照种子（b-save-as seedRemoteTabs 先例形态，v2 'workspaces' 键 + sessionStorage
 * lastServer）：storeBase 给定时登记 remote 来源（restore 走重连通道）并给 tab 带
 * storeBase；缺省为无来源种子（tab 落占位）。路径按入参原样落快照——变体拼写种子
 * 即「旧构建会话」的模拟（快照不迁移是 D4 的显式契约面）。
 */
async function seedSnapshot(
  page: Page,
  opts: {
    storeId: string;
    storeLabel: string;
    storeBase?: string;
    tabs: PthSeedTab[];
    activeTabId: string;
  }
): Promise<void> {
  await page.addInitScript((seed) => {
    if (seed.storeBase !== undefined) {
      sessionStorage.setItem(
        'vviewer-last-server',
        JSON.stringify({ baseUrl: seed.storeBase, token: null })
      );
    }
    const open = indexedDB.open('vviewer');
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains('kv')) open.result.createObjectStore('kv');
    };
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('kv', 'readwrite');
      const snap = {
        activeId: 'w1',
        workspaces: [
          {
            id: 'w1',
            name: 'PTH',
            createdAt: 1,
            sources:
              seed.storeBase !== undefined
                ? [
                    {
                      kind: 'remote',
                      storeId: seed.storeId,
                      storeLabel: seed.storeLabel,
                      storeBase: seed.storeBase
                    }
                  ]
                : [],
            tabs: seed.tabs.map((t, i) => ({
              id: `t${i + 1}`,
              storeId: seed.storeId,
              storeLabel: seed.storeLabel,
              ...(seed.storeBase !== undefined ? { storeBase: seed.storeBase } : {}),
              path: t.path,
              name: t.name,
              kind: 'rename-only',
              scrollTop: 0,
              active: t.active ?? false,
              ...(t.size !== undefined ? { size: t.size } : {})
            })),
            activeTabId: seed.activeTabId
          }
        ]
      };
      tx.objectStore('kv').put(snap, 'workspaces');
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    };
    open.onerror = () => open.result.close();
  }, opts);
}

/** SSE 通道就绪且帧确被浏览器消费（两段门，b-sse-size-backfill 同款纪律）：服务端
 * 挂连数 > 0 + 注入不命中任何 tab 的 changed 帧后 /api/tree 请求出现（storeRevisions
 * 自增 → 树重建的浏览器侧证据；只靠挂连数会把帧注入在 EventSource 就绪前）。 */
async function waitSseConsumed(page: Page, fake: PthFakeServer): Promise<void> {
  await expect.poll(() => fake.sseClientCount(), { timeout: 20_000 }).toBeGreaterThan(0);
  const m = fake.mark();
  fake.notifyChanged(['__pth-probe__.md']);
  await expect.poll(() => fake.treeRequestsSince(m), { timeout: 20_000 }).toBeGreaterThan(0);
}

test.describe('b-path-normalize PTH 域：入口路径归一与 tab 路径身份（D4 S-F3）', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(testInfo.project.name !== 'chromium', '桌面视口专属（仅 chromium project）');
  });

  test('PTH-01: markdown 相对链接变体拼写（./ 段、sub/../ 回折、反斜杠分隔符）命中同一 store 文件，打开路径 = 条目规范路径', async ({
    page
  }) => {
    test.setTimeout(180_000);
    await injectDir(page, [
      {
        name: 'pth/doc/linker.md',
        type: 'text/markdown',
        content: [
          '# PTH01 linker',
          '',
          '[p01-base](target.md)',
          '',
          '[p01-dot](./target.md)',
          '',
          '[p01-updown](sub2/../target.md)',
          '',
          '<a href="sub2\\target.md">p01-bs</a>',
          ''
        ].join('\n')
      },
      { name: 'pth/doc/target.md', type: 'text/plain', content: 'PTH01-TARGET-ROOT' },
      { name: 'pth/doc/sub2/target.md', type: 'text/plain', content: 'PTH01-TARGET-SUB' }
    ]);
    await openDeepTreeFile(page, 'pth/doc/linker.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 30_000 });

    // 三种同文件变体拼写（裸名 / ./ 段 / sub/../ 回折）→ 打开 tab 的路径必须与
    // 条目规范路径精确相等（读路径精确相等；duplicate() 语义不变，每次点击新 tab）。
    // 每次点击前先回到 linker tab——点击后新 tab 激活，.vv-markdown 定位面随活动
    // tab 切换（MDL-01 同款纪律）
    for (const name of ['p01-base', 'p01-dot', 'p01-updown']) {
      await tabNamed(page, 'pth/doc/linker.md').click(); // 树通道 tab 名 = 全路径（tabNamed 锚定正则）
      await md.getByRole('link', { name }).click();
      await expect(page.locator('.vv-tab.active', { hasText: 'target.md' })).toBeVisible({
        timeout: 20_000
      });
      await expect(page.locator('.vv-markdown')).toContainText('PTH01-TARGET-ROOT');
      expect(await activeWspanelPath(page), `link=${name} 打开路径不是条目规范路径`).toBe(
        'pth/doc/target.md'
      );
    }

    // 反斜杠分隔符拼写（raw HTML a[href]，href 属性原样进 resolver）：解析结果经
    // 入口归一 `\`→`/` 后与子目录条目身份互中，打开路径 = 子目录条目规范路径
    await tabNamed(page, 'pth/doc/linker.md').click(); // 树通道 tab 名 = 全路径（tabNamed 锚定正则）
    await md.getByRole('link', { name: 'p01-bs' }).click();
    await expect(page.locator('.vv-tab.active', { hasText: 'target.md' })).toBeVisible({
      timeout: 20_000
    });
    await expect(page.locator('.vv-markdown')).toContainText('PTH01-TARGET-SUB');
    expect(await activeWspanelPath(page), '反斜杠拼写未归一到子目录条目规范路径').toBe(
      'pth/doc/sub2/target.md'
    );
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('PTH-02: markdown 相对图片变体拼写渲染为 blob（反斜杠 HTML img 命中；越界对照保持字面量）', async ({
    page
  }) => {
    test.setTimeout(180_000);
    await injectDir(page, [
      {
        name: 'pth/doc/piclinker.md',
        type: 'text/markdown',
        content: [
          '# PTH02 pics',
          '',
          '![p02-base](pic.png)',
          '',
          '![p02-dot](./pic.png)',
          '',
          '<img alt="p02-bs" src="sub2\\pic.png">',
          '',
          '![p02-esc](../../../secret.png)',
          ''
        ].join('\n')
      },
      { name: 'pth/doc/pic.png', type: 'image/png', content: '', b64: PIXEL_PNG_B64 },
      { name: 'pth/doc/sub2/pic.png', type: 'image/png', content: '', b64: PIXEL_PNG_B64 },
      // 越界目标在 store 根『存在』：'../../../' 从 pth/doc 出发弹空越出 store 根
      // （resolveInStorePath 的 `..` 弹空返 null）→ 不解析。其存在性是鉴别面——
      // 守卫被放宽/移除时会解析成 store 内文件而暴露（PAT-06 同纪律）
      { name: 'secret.png', type: 'image/png', content: '', b64: PIXEL_PNG_B64 }
    ]);
    await openDeepTreeFile(page, 'pth/doc/piclinker.md');
    const host = page.locator('.vv-markdown');
    await expect(host).toBeVisible({ timeout: 30_000 });

    // 三个变体拼写图（裸名 / ./ 段 / 反斜杠 HTML img）全部物化成 blob 且真解码出像素
    // （naturalWidth>0：本环境图片链路可用，后续「越界图未物化」才不是「未加载」假绿）
    for (const alt of ['p02-base', 'p02-dot', 'p02-bs']) {
      const img = host.locator(`img[alt="${alt}"]`);
      await expect(img).toHaveCount(1, { timeout: 20_000 });
      await expect(img, `img=${alt} 未解析为 blob`).toHaveAttribute('src', /^blob:/, { timeout: 20_000 });
      await expect
        .poll(async () => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
        .toBeGreaterThan(0);
    }

    // 越界锚：src 保持字面量（未读 store）；文档内 blob 图计数恰 3（变体图各 1，无串读）
    const esc = host.locator('img[alt="p02-esc"]');
    await expect(esc).toHaveCount(1);
    await expect(esc).toHaveAttribute('src', '../../../secret.png');
    await expect(host.locator('img[src^="blob:"]')).toHaveCount(3);
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('PTH-03: NFC/NFD 跨拼写命中——NFC 拼写开 NFD 名文件（路径取 NFD 规范名）、NFD 拼写开 NFC 名文件、NFD 名图片渲染', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const nfdMd = 'pth/cafe\u0301.md'; // NFD 规范名（树内条目）
    const nfcMd = 'pth/na\u00efve.md'; // NFC 规范名（树内条目）
    await injectDir(page, [
      {
        name: 'pth/note.md',
        type: 'text/markdown',
        content: [
          '# PTH03',
          '',
          '[p03-nfc-to-nfd](caf\u00e9.md)',
          '',
          '[p03-nfd-to-nfc](nai\u0308ve.md)',
          '',
          '<img alt="p03-img" src="gr\u00fcn.png">',
          ''
        ].join('\n')
      },
      { name: nfdMd, type: 'text/plain', content: 'PTH03-NFD-HIT' },
      { name: nfcMd, type: 'text/plain', content: 'PTH03-NFC-HIT' },
      { name: 'pth/gru\u0308n.png', type: 'image/png', content: '', b64: PIXEL_PNG_B64 } // NFD：g-r-u+U+0308-n
    ]);
    await openDeepTreeFile(page, 'pth/note.md');
    const md = page.locator('.vv-markdown');
    await expect(md).toBeVisible({ timeout: 30_000 });

    // NFC 拼写引用 NFD 名文件：身份键互中 → 打开路径 = 树内 NFD 规范名（精确相等）
    await md.getByRole('link', { name: 'p03-nfc-to-nfd' }).click();
    await expect(page.locator('.vv-tab.active', { hasText: 'cafe\u0301.md' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vv-markdown')).toContainText('PTH03-NFD-HIT');
    expect(await activeWspanelPath(page), 'NFC 拼写未对齐到 NFD 条目规范路径').toBe(nfdMd);

    // NFD 拼写引用 NFC 名文件：对齐到 NFC 规范名（先回 note tab——点击后新 tab 激活）
    await tabNamed(page, 'pth/note.md').click(); // 树通道 tab 名 = 全路径
    await md.getByRole('link', { name: 'p03-nfd-to-nfc' }).click();
    await expect(page.locator('.vv-tab.active', { hasText: 'na\u00efve.md' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vv-markdown')).toContainText('PTH03-NFC-HIT');
    expect(await activeWspanelPath(page), 'NFD 拼写未对齐到 NFC 条目规范路径').toBe(nfcMd);

    // NFD 名图片经 NFC 拼写引用：blob 物化 + 真解码。**必须走 raw HTML img**——图片
    // 通道保持不做百分号解码的既有语义（钉死约束），markdown 语法会把非 ASCII href
    // percent-编码（grün → gr%C3%BCn.png）到不了 resolver；raw HTML 的 src 属性原样保留
    // （先回 note tab——图片锚在源文档）
    await tabNamed(page, 'pth/note.md').click(); // 树通道 tab 名 = 全路径
    const img = md.locator('img[alt="p03-img"]');
    await expect(img).toHaveCount(1, { timeout: 20_000 });
    await expect(img).toHaveAttribute('src', /^blob:/, { timeout: 20_000 });
    await expect
      .poll(async () => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await expect(page.locator('.vv-viewer-host .vv-error-card')).toHaveCount(0);
  });

  test('PTH-04: URL 入口逃逸拒绝——字面与 percent 编码形态 ".." 段均状态栏提示、零新 tab、零 fetch', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const fetched: string[] = [];
    await page.route(/^https:\/\/pthfake\.test\//, (route) => {
      fetched.push(route.request().url());
      return route.fulfill({ status: 200, contentType: 'text/plain', body: 'PTH04-SHOULD-NOT-FETCH' });
    });
    await waitAppMounted(page);
    const tabsBefore = await page.locator('.vv-tab').count();

    // 字面 '..' 段
    await menuOpenUrl(page, 'https://pthfake.test/docs/../secret.md');
    await expect(page.locator('.vv-statusbar')).toContainText('路径不可用：包含穿越段或非法字符，未打开', {
      timeout: 10_000
    });
    await expect(page.locator('.vv-tab')).toHaveCount(tabsBefore);

    // percent 编码现形（%2e%2e 解码后为独立 '..' 段）；先收菜单复位子菜单手风琴
    await closeMenuIfOpen(page);
    await menuOpenUrl(page, 'https://pthfake.test/docs/%2e%2e/secret.md');
    await expect(page.locator('.vv-statusbar')).toContainText('路径不可用：包含穿越段或非法字符，未打开', {
      timeout: 10_000
    });
    await expect(page.locator('.vv-tab')).toHaveCount(tabsBefore);

    // 零 fetch：拒绝发生在建 store 之前（createUrlStore 惰性 fetch 未构造即零外呼）
    expect(fetched, '逃逸 URL 仍触发了网络请求').toEqual([]);
  });

  test('PTH-05: SSE changed 经规范键命中变体拼写 tab——快照种子 "pth//sse-doc.txt" 收规范路径事件后重读内容更新', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const fake = await startPthFakeServer({ 'pth/sse-doc.txt': 'PTH05-SSE-BODY-A\n' });
    const storeId = `remote:${hash8(`${fake.base}:${fake.host}`)}`; // 根 0 无 basePath：label=host
    await seedSnapshot(page, {
      storeId,
      storeLabel: fake.host,
      storeBase: fake.base,
      tabs: [
        {
          path: 'pth//sse-doc.txt', // 变体拼写（旧构建会话模拟；快照不迁移是 D4 契约面）
          name: 'sse-doc.txt',
          active: true,
          size: 'PTH05-SSE-BODY-A\n'.length
        }
      ],
      activeTabId: 't1'
    });
    try {
      await waitAppMounted(page);
      // restore 重连 → 快照 tab 就位（变体拼写保留）且内容渲染（假服务端折叠寻址可读）
      await expect(page.locator('.vv-tab.active', { hasText: 'sse-doc.txt' })).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.vv-code-pre')).toContainText('PTH05-SSE-BODY-A', { timeout: 30_000 });
      expect(await activeWspanelPath(page), '快照拼写被迁移（D4 契约：不改写既有路径）').toBe(
        'pth//sse-doc.txt'
      );

      // SSE 就绪两段门 → 服务端改写文件体 → 注入**规范拼写** changed 事件
      await waitSseConsumed(page, fake);
      fake.setFile('pth/sse-doc.txt', 'PTH05-SSE-BODY-B\n');
      fake.notifyChanged(['pth/sse-doc.txt']);
      // 身份键互中：变体拼写 tab 与规范路径事件互中 → rev++ → 重读 → 新体上屏
      // （精确 includes 匹配下该 tab 恒旧——BODY-B 永不上屏即红）
      await expect(page.locator('.vv-code-pre')).toContainText('PTH05-SSE-BODY-B', { timeout: 30_000 });
      await expect(page.locator('.vv-code-pre')).not.toContainText('PTH05-SSE-BODY-A');
    } finally {
      await fake.close();
    }
  });

  test('PTH-06: NFC/NFD 同身份——快照 NFC+NFD 同逻辑文件两 tab 恢复去重为一条身份，活动对齐按键落位', async ({
    page
  }) => {
    test.setTimeout(180_000);
    const fake = await startPthFakeServer({
      'pth/caf\u00e9.txt': 'PTH06-NFC-CONTENT\n',
      'pth/other.txt': 'PTH06-OTHER-CONTENT\n'
    });
    const storeId = `remote:${hash8(`${fake.base}:${fake.host}`)}`;
    await seedSnapshot(page, {
      storeId,
      storeLabel: fake.host,
      storeBase: fake.base,
      tabs: [
        { path: 'pth/caf\u00e9.txt', name: 'caf\u00e9.txt' }, // t1 NFC 拼写
        { path: 'pth/cafe\u0301.txt', name: 'cafe\u0301.txt' }, // t2 NFD 拼写（同逻辑文件）
        { path: 'pth/other.txt', name: 'other.txt' } // t3 对照（独立身份，必须存活）
      ],
      activeTabId: 't2' // 活动条目为 NFD 拼写：对齐须按键命中 NFC 存活 tab
    });
    try {
      await waitAppMounted(page);
      await expect(page.locator('.vv-tab')).toHaveCount(2, { timeout: 30_000 }); // t2 去重：恰 2 条身份
      const paths = await wspanelPaths(page);
      expect(paths.sort(), '恢复产生了变体拼写的第二条身份（NFC/NFD 未按同一身份去重）').toEqual([
        'pth/caf\u00e9.txt',
        'pth/other.txt'
      ]);
      // 活动对齐：快照活动条目（NFD）按键命中 NFC 存活 tab（精确匹配下对齐落空 →
      // 组末位 other.txt 恒活动即红）
      await expect(page.locator('.vv-tab.active', { hasText: 'caf\u00e9.txt' })).toBeVisible({
        timeout: 20_000
      });
      await expect(page.locator('.vv-code-pre')).toContainText('PTH06-NFC-CONTENT', { timeout: 20_000 });
    } finally {
      await fake.close();
    }
  });
});
