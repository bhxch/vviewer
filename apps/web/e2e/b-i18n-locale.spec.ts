import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { openDirBytes, openFile, openRightIfNarrow, waitAppMounted } from './helpers';
import { applySettings, closeSettings, gotoGroup, openSettings } from './settings-center';
import { SETTINGS_GROUP_IDS } from './settings-groups';
import { MENU_POP, openMenu } from './tabbar-menu';
import { goodPng } from './png-fixture';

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
 * - I18N-11 en locale hex 面板无汉字（T9 setHexUiTexts 面：placeholder/aria/状态行——
 *   显示面 innerText + 属性面 placeholder/aria-label/title 双扫描）
 * - I18N-12 en locale pdf 工具条无汉字（T10 面：页码指示/缩放 aria/适配 title）
 * - I18N-13 en locale office 面无汉字（T10 面：xlsx 截断条 + pptx notice；
 *   数据表/幻灯片文本是样例数据值，白名单排除——同 MENU_WHITELIST 口径）
 * - I18N-14 en locale render-text 面无汉字（T11 稳定标识面：jsonl 卡状态条/徽标 +
 *   html/diagram 切钮 + html 沙箱 iframe title——iframe 内部的 sanitize 拦截 title
 *   不在父页扫描面，frameLocator 显式正断）
 * - I18N-15 en locale markdown 组件面无汉字（T12 PipelineUiTexts 面：copy 徽标 title/
 *   图源切钮/外域媒体占位与放行 title/懒加载按钮与 aria/灯箱 aria + 导出 TOC 标题）
 * - I18N-16 en locale av 面无汉字（本地 HLS 守卫卡有码译文 + 伪流 fatal 卡句式——
 *   错误卡族；ArtPlayer notice 面在本环境不可达，av.test.ts 单测兜底，见用例注）
 * - I18N-17 en locale code 视图超限提示条无汉字（lazyNotice——setCodeUiTexts 面的
 *   可达键；plainNotice/streamLimitNotice/扫描进度三键/errorMetaName 豁免登记见域
 *   文档 §2.2 与用例注）
 * - I18N-21 en locale 错误卡动作钮**逐字节**英文（errors.card.retry /
 *   openAsPlainText / openAsHex 三键——与 I18N-08 同载体，增量在钮文案本身：
 *   「无汉字」不证明钮文案是英文目录值）
 * - I18N-18 en locale 主题导入失败清单无汉字（errors.highlight.theme-* 译文面——
 *   失败清单落 note 的 **title 属性**载体，可见文本只给计数文案）
 * - I18N-20 en locale 全局搜索非法正则状态行无汉字（errors.search.invalid-regex
 *   译文面——状态行载体；码上行后未接翻译缝即落裸码字面）
 * - I18N-19 en locale 归档加密条目读取失败卡无汉字（errors.archive.entry-encrypted
 *   译文面——归档域码；码未接翻译缝时 detail 落码本体 ASCII，「无汉字」抓不到）
 * - I18N-23 en locale 挂载面板探测面 + 行内详情块 + 复制钮无汉字（mounts.probe.* 族
 *   ——直连挂载行「测试」探测失败的三承载面：回显 .vv-mm-probe（role=status）、
 *   常驻状态徽标 .vv-mm-state-badge、行内详情块 .vv-error-card--inline 及其复制钮
 *   .vv-error-action）
 *
 * I18N-11..17 的「无汉字」判据同 06/07/08：`\p{Han}` 负断言 helper（cjkLines 显示面
 * + cjkAttrLines 属性面）复用不重写；每个新面先实开对应 UI 态（样例文件/页内构造
 * 装置取自既有 spec 先例）确保断言不恒空。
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
 * 扫容器**属性面**里的汉字（en locale 下 CJK 残留检测；I18N-11..17 新面扩展）。
 *
 * cjkLines 扫的是 `innerText` 显示面，而 hex 面板 placeholder/aria（T9）、pdf 工具条
 * aria/title（T10）、html 沙箱 iframe title（T11）、md copy 徽标 title 与懒加载 aria
 * （T12）这批本轮 i18n 化面**不上显示面**——placeholder/aria-label/title 属性值
 * 只有读属性才可观测。本 helper 与 cjkLines 同判据（同 HAN 正则）、同白名单纪律
 * （按元素选择器排除），只是扫描面从文本节点换成三属性。
 *
 * **防空断言（属性面非空）**：容器内一个三属性行都没有时抛错——属性面退化为空
 * （容器没渲染 / 选择器失配）时「无汉字」恒真，必须变红。
 *
 * 注：属性值可含**数据值**（iframe title 的 {name}=文件名、懒加载 aria 的 {host}=
 * 域名）——本 spec 各装置的文件名/域名均英文自造，数据值不构成汉字源。
 */
async function cjkAttrLines(container: Locator, label = '扫描面'): Promise<string[]> {
  const attrs = await container.evaluate((node) => {
    const out: string[] = [];
    for (const el of Array.from((node as HTMLElement).querySelectorAll('[placeholder], [aria-label], [title]'))) {
      for (const name of ['placeholder', 'aria-label', 'title'] as const) {
        const value = el.getAttribute(name);
        if (value !== null) out.push(`${el.tagName.toLowerCase()}[${name}]=${value}`);
      }
    }
    return out;
  });
  if (attrs.length === 0) {
    throw new Error(
      `CJK 属性扫描面为空（${label}）：容器内没有任何 placeholder/aria-label/title 属性——` +
        '「无汉字」在空属性面上恒真，须变红'
    );
  }
  return attrs.filter((line) => HAN.test(line));
}

/**
 * 样例读取（t-media.spec.ts 同款形态）：samples/m4 的 pdf/xlsx/pptx/bin 四件经
 * readFileSync 进页内 File 注入——真实渲染器输入（pdf.js 解析真 PDF 结构、SheetJS
 * 读真 xlsx zip），页内构造替代品不可行。
 */
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const sampleOf = (name: string): Uint8Array => new Uint8Array(readFileSync(`${REPO_ROOT}/samples/m4/${name}`));

/**
 * 多文件一次注入（openDirBytes 的多文件变体，t-media openDir 同构）：一个用例扫
 * 多个 UI 面时全部文件**单次**注入——__vvOpenDirImpl 是「选目录」通道（走真实
 * openDirectoryViaInput），同用例二次调用会另起注入流，树行不按第二次调用刷新
 * （实测 I18N-13/14 调绿轮）。路由按扩展名，type 仅作 File MIME 标注。
 */
async function openDirMany(
  page: Page,
  files: { name: string; type: string; bytes: Uint8Array }[]
): Promise<void> {
  await page.evaluate(
    (list) => {
      const fs = list.map(({ name, type, bytes }) => {
        const f = new File([new Uint8Array(bytes)], name, { type });
        Object.defineProperty(f, 'webkitRelativePath', { value: `i18n/${name}` });
        return f;
      });
      return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(fs);
    },
    files.map((f) => ({ ...f, bytes: Array.from(f.bytes) }))
  );
}

/**
 * 外域媒体 mock（零出网；b-markdown-external-media 的 mockExternalMedia 简化形）：
 * md 面装置的外域域名请求回空体——占位放行面只断元素与属性，不依赖响应内容；
 * 阻断 SW（I18N-15 test.use）防 SW fetch 绕过 route 触发真实 DNS 解析。
 */
async function mockExternalHost(page: Page, host: string): Promise<void> {
  await page.route(`**${host}/**`, (route) => route.fulfill({ status: 200, body: '' }));
}

/**
 * S3 mock（域内副本自备——spec 之间不得互相 import，eslint no-restricted-imports
 * 拦 spec 文件通配）：I18N-23 直连挂载「测试」探测的**失败载体**——ListObjectsV2
 * 恒 500。
 *
 * 形态与源级错误面域的 S3 mock 同款（跨源 CORS 头 + OPTIONS 预检放行；页面 origin
 * :4173 → mock 端口跨域 fetch，SigV4 带 authorization/x-amz-* 头触发预检），
 * 差异是本域只需「恒失败」一种形态（不切成功/失败开关）。
 */
const S3_MOCK_CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,depth,x-amz-content-sha256,x-amz-date,range',
  'access-control-allow-methods': 'GET,POST,DELETE,PROPFIND,OPTIONS',
  'access-control-expose-headers': 'content-range,content-length,etag'
};

/** S3 mock 端口（与仓内既有 e2e mock 端口不撞）。 */
const S3_MOCK_PORT = 9163;

/** S3 mock：所有请求恒 500（body 'boom'）→ 直连探测必失败，且失败体可断言。 */
async function mockS3AlwaysFailing(page: Page, port: number): Promise<void> {
  await page.route(
    (url) => url.port === String(port),
    (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        return void route.fulfill({ status: 200, headers: S3_MOCK_CORS_HEADERS, body: '' });
      }
      return void route.fulfill({
        status: 500,
        headers: { ...S3_MOCK_CORS_HEADERS, 'content-type': 'application/xml' },
        body: 'boom'
      });
    }
  );
}

/** 直连挂载的显示名（ASCII——挂载名是**数据值**，但它进详情句式与徽标 aria-label，
 *  故取 ASCII 以便「零汉字」判据只落文案面、不被数据值污染）。 */
const I18N_MOUNT_LABEL = 'FailBucket';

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
 * 页内构造超大文本文件（21MB，> 各渲染器 20MB 档阈值）：
 * - .html（>MARKUP_MAX_BYTES=20MB）→ html 渲染器降级为源码视图 + 降级卡（I18N-09
 *   载体）；
 * - .js（>HLJS_MAX_BYTES=20MB、≤PLAIN_MAX_BYTES=200MB → strategy='lazy'）→ code
 *   渲染器窗口面 + 懒高亮超限提示条（I18N-17 载体，t-hl HL-07 同款形态）。
 *
 * 页内构造而非经 evaluate 传字节：20MB 的数组序列化过桥极慢（openDirBytes 的
 * `Array.from(bytes)` 路径）。内容按行结构化（每 40 字节一行）——降级源码面走
 * code 渲染器的懒高亮路径，单行长文本对该路径不友好（既有 degrade e2e 同用行
 * 结构化语料）。
 */
async function openBigText(page: Page, name: string, mime: string): Promise<void> {
  await page.evaluate(
    ({ n, m }) => {
      const size = 21 * 1024 * 1024; // > MARKUP_MAX_BYTES / HLJS_MAX_BYTES（均 20MB）
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i += 40) bytes.fill(0x61, i, Math.min(i + 39, size));
      for (let i = 39; i < size; i += 40) bytes[i] = 0x0a;
      const f = new File([bytes], n, { type: m });
      Object.defineProperty(f, 'webkitRelativePath', { value: `i18n/${n}` });
      return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([f]);
    },
    { n: name, m: mime }
  );
}

/**
 * 加密 zip 夹具（ZipCrypto 混合包：明文条目 plain/open.txt + 加密条目 secret/locked.txt）
 * —— base64 内联常量（本机 zip CLI 两阶段产出：plain/open.txt not encrypted、
 * secret/locked.txt encrypted(traditional PKWARE)，zipinfo -v 核对过）。
 *
 * 域内副本自备：**spec 之间不得互相 import**（eslint no-restricted-imports 拦
 * spec 文件通配），故本域自带一份与 binary-hex-archive 域 BIN-08 同形态的夹具
 * （同款字节、base64 内联——350B zip，无需外部文件）。
 */
const ENCRYPTED_ZIP_B64 =
  'UEsDBAoAAAAAAJwiSV0gt/KOEAAAABAAAAAOAAAAcGxhaW4vb3Blbi50eHRwbGFpbiBvcGVuIHRleHQKUEsDBAoACQAAAJwiSV1B3lP+HgAAABIAAAARABwAc2VjcmV0L2xvY2tlZC50eHRVVAkAAyj7x2oo+8dqdXgLAAEE7AMAAATpAwAAnjfYs5V1FyjCcLehdbDzMkxzpVHwhxsQ56XafbiFUEsHCEHeU/4eAAAAEgAAAFBLAQIeAwoAAAAAAJwiSV0gt/KOEAAAABAAAAAOAAAAAAAAAAEAAACkgQAAAABwbGFpbi9vcGVuLnR4dFBLAQIeAwoACQAAAJwiSV1B3lP+HgAAABIAAAARABgAAAAAAAEAAACkgTwAAABzZWNyZXQvbG9ja2VkLnR4dFVUBQADKPvHanV4CwABBOwDAAAE6QMAAFBLBQYAAAAAAgACAJMAAAC1AAAAAAA=';

/** base64 → 字节（atob 逐字符取码位；Node 与浏览器两侧同款语义）。 */
const b64Bytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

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
    await openBigText(page, 'big.html', 'text/html');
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

  test('I18N-21 · en locale 错误卡动作钮逐字节英文（errors.card.retry / openAsPlainText / openAsHex 三键）', async ({ page }) => {
    // 载体与 I18N-08 同（截断 SVG → sanitizeSvg 解析失败 → dispatcher 级错误卡）；
    // 增量 = **动作钮逐字节**（I18N-08 只断「整卡无汉字」，不断钮文案本身）。
    await waitAppMounted(page);
    await switchToEnglish(page);

    await openDirBytes(page, 'i18n', 'broken.svg', makeBrokenSvgBytes());
    await openFile(page, 'broken.svg');

    const card = page.locator('.vv-error-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    // 标题非空（防空断言：卡片在场但标题空 → 扫描面为空即恒绿）
    await expect(card.locator('.vv-error-title')).not.toBeEmpty();

    // 动作组在场（防空断言：动作钮面为空 → 下面的逐字节与「无汉字」断言皆恒真）
    const actions = card.locator('.vv-error-actions');
    await expect(actions).toBeVisible();
    const buttons = card.locator('.vv-error-action');
    // 按钮集合 = 三支（dispatcher.ts:283-311 buildRenderErrorActions 的生成逻辑）：
    // ① errorCardRetryText() —— 渲染失败卡的「重试」恒在；
    // ② 「以纯文本打开」—— 需 registry.byId('code') 命中（apps/web 恒注册 code 渲染器）；
    // ③ 「以 hex 打开」—— 需 registry.byId('hex') 命中且失败渲染器非 hex（此处失败者是 image）。
    // **不在场**：「以 <渲染器 label> 打开」—— .svg 仅 image 认领且失败者即它本身，
    //   同扩展名候选循环里 alt.id === renderer.id 被跳过（域文档 §3.4 同款裁决；
    //   I18N-10 的载体 .docx 才有那一支）。
    await expect(buttons).toHaveCount(3);
    // 逐字节：三钮各取 en 目录值（errors.card.retry / openAsPlainText / openAsHex；
    // apps/web/src/lib/viewer.ts:131-134 注入）。顺序 = 重试 → 候选（无）→ 纯文本 → hex
    // （纯文本支排前因 head 全 ASCII → looksTextual 判文本，dispatcher.ts:302-310）。
    await expect(buttons.nth(0)).toHaveText('Retry');
    await expect(buttons.nth(1)).toHaveText('Open as plain text');
    await expect(buttons.nth(2)).toHaveText('Open as hex');

    // detail 面：有码错误（media.svg-parse-failed）经有码缝求值为目录译文 —— 正断译文
    // 在场，为下面的裸码负断言配正锚（码若未求值，detail 会显示码本体）。
    await expect(card.locator('.vv-error-detail')).toContainText('SVG parsing failed');
    // 负断言：卡面不含裸码 —— 「errors.card.*」派生的键形态与有码错误的码本体均不得上屏。
    const cardText = await card.innerText();
    expect(cardText, '卡面漏出 errors.card.* 裸键形态').not.toContain('errors.card.');
    expect(cardText, '卡面漏出 media.svg-parse-failed 码本体').not.toContain('media.svg-parse-failed');

    // 整卡零汉字（错误卡族已全量 i18n 化 → 本面无白名单）
    expect(await cjkLines(card, [], '错误卡'), '错误卡含汉字').toEqual([]);
  });

  // ─────────────── 本轮 i18n 化 DOM 面（I18N-11..14，T9/T10/T11 面） ───────────────

  /**
   * office 内置渲染器偏好 seed（t-media.spec.ts seedCoreOfficeRenderers 同款）：
   * docx/pptx/xlsx 内置默认已改 file-viewer 桥接还原——T10 的 .vv-xlsx/.vv-pptx
   * DOM 面要显式把默认渲染器拨回 vviewer 自有实现才上屏。locale 由后续
   * switchToEnglish 走 UI 管线落盘，两键互不覆盖（applySettings 只 patch locale 字段）。
   */
  async function seedOfficeDefaults(page: Page): Promise<void> {
    await page.addInitScript(() => {
      localStorage.setItem(
        'vviewer:settings',
        JSON.stringify({ rendererDefaults: { docx: 'docx', pptx: 'pptx', xlsx: 'xlsx' } })
      );
    });
  }

  test('I18N-11 · en locale hex 面板无汉字（placeholder/aria/状态行——显示面+属性面双扫描）', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 装置：samples/m4/sample.bin（.bin → hex 渲染器；m4 BIN-01 同款路由）
    await openDirBytes(page, 'i18n', 'sample.bin', sampleOf('sample.bin'));
    await openFile(page, 'sample.bin');

    const hex = page.locator('.vv-hex');
    await expect(hex).toBeVisible({ timeout: 20_000 });
    await expect(hex.locator('.vv-hex-status')).not.toBeEmpty();
    // 正断言（防空断言）：工具条两输入框 placeholder 取 en 目录值（T9 setHexUiTexts
    // 面——placeholder/aria 不上显示面，cjkLines 扫不到，须显式属性断言）
    await expect(hex.locator('.vv-hex-goto')).toHaveAttribute('placeholder', 'Go to (0x10 or 16)');
    await expect(hex.locator('.vv-hex-search')).toHaveAttribute('placeholder', 'Search (hex or text)');
    expect(await cjkLines(hex, [], 'hex 面板'), 'hex 面板显示面含汉字').toEqual([]);
    expect(await cjkAttrLines(hex, 'hex 面板'), 'hex 面板属性面含汉字').toEqual([]);
  });

  test('I18N-12 · en locale pdf 工具条无汉字（页码指示/缩放 aria/适配 title）', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 装置：samples/m4/sample.pdf（真 PDF 结构，pdf.js 解析；b-media-office-viewer 同源）
    await openDirBytes(page, 'i18n', 'sample.pdf', sampleOf('sample.pdf'));
    await openFile(page, 'sample.pdf');

    const pdf = page.locator('.vv-pdf');
    await expect(pdf.locator('.vv-pdf-toolbar')).toBeVisible({ timeout: 30_000 });
    // 正断言（防空断言）：页码指示取 en 目录值（'Page {current} / {total}'）
    await expect(pdf.locator('.vv-pdf-page-indicator')).toContainText('Page 1 / ');
    expect(await cjkLines(pdf, [], 'pdf 面板'), 'pdf 面板显示面含汉字').toEqual([]);
    expect(await cjkAttrLines(pdf, 'pdf 面板'), 'pdf 面板属性面含汉字').toEqual([]);
  });

  test('I18N-13 · en locale office 面无汉字（xlsx 截断条 + pptx notice；样例数据面白名单排除）', async ({ page }) => {
    await seedOfficeDefaults(page);
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 两件样例**单次注入**（openDirMany——同用例二次注入通道不可用，见 helper 注）
    await openDirMany(page, [
      {
        name: 'large.xlsx',
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes: sampleOf('sample-large.xlsx')
      },
      {
        name: 'sample.pptx',
        type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        bytes: sampleOf('sample.pptx')
      }
    ]);

    // xlsx（samples/m4/sample-large.xlsx：单 sheet A1:C250 > MAX_ROWS_PER_SHEET=200
    // → 截断条必现；t-media MEDIA-09 同源基准）。白名单 = 数据表 + sheet 名页签——
    // 样例单元格文本/页签名（'序号'/'项目 199' 等）是**数据值**（D8 审计口径：渲染
    // 输入数据不随 locale 翻译，同 MENU_WHITELIST 的工作区名），不是 chrome 文案；
    // 扫描面守住的是截断条（T10 i18n 化目标）与工具 chrome。
    await openFile(page, 'large.xlsx');
    const xlsx = page.locator('.vv-xlsx');
    await expect(xlsx.locator('.vv-xlsx-truncated').first()).toContainText(
      'rows total, showing first',
      { timeout: 30_000 }
    );
    // 白名单细到**表体**（.vv-xlsx-sheet table）：截断条挂 sheet 内（buildSheetDom
    // 的 frag 同体），摘整个 sheet 会连截断条一起摘掉 → 扫描面空；表体才是数据值
    expect(await cjkLines(xlsx, ['.vv-xlsx-sheet table', '.vv-xlsx-tab'], 'xlsx 面板'), 'xlsx 面板含汉字').toEqual([]);

    // pptx（samples/m4/sample.pptx：提纲卡幻灯片文本是样例数据值，slides 域排除；
    // notice 是 T10 i18n 化目标，正断言防扫描面为空）
    await openFile(page, 'sample.pptx');
    const pptx = page.locator('.vv-pptx');
    await expect(pptx.locator('.vv-pptx-notice')).toContainText('Text outline view', { timeout: 30_000 });
    expect(await cjkLines(pptx, ['.vv-pptx-slides'], 'pptx 面板'), 'pptx 面板含汉字').toEqual([]);
  });

  test('I18N-14 · en locale render-text 面无汉字（jsonl 卡 + html/diagram 切钮 + 沙箱 iframe title）', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 三件文本载体**单次注入**（openDirMany；text 面一次到位后逐个 openFile）
    const long = 'x'.repeat(70 * 1024);
    const jsonlText = [
      '{"id":1,"msg":"alpha"}',
      '{"id":2,"msg":"beta"}',
      `{"id":3,"msg":"${long}`, // 坏 JSON（缺闭合）→ failed + truncated
      '{"id":4,"msg":"gamma"}',
      `{"id":5,"arr":[${Array.from({ length: 50 }, (_, i) => i).join(',')}]}` // pretty>40 行 → 折叠
    ].join('\n');
    const htmlText =
      '<!doctype html><html><body><h1>ok</h1><img src="https://media.example.com/pic.png"></body></html>';
    const mermaidText = readFileSync(`${REPO_ROOT}/apps/web/e2e/fixtures/diagram-file/flow.mermaid`, 'utf-8');
    await openDirMany(page, [
      { name: 'events.jsonl', type: 'text/plain', bytes: new TextEncoder().encode(jsonlText) },
      { name: 'page.html', type: 'text/plain', bytes: new TextEncoder().encode(htmlText) },
      { name: 'flow.mermaid', type: 'text/plain', bytes: new TextEncoder().encode(mermaidText) }
    ]);

    // ① jsonl 卡：4 条短行 + 1 条坏 JSON 70KB 长行（parse 失败 + raw>64KB →
    // 'Parse failed' + 'Line too long, truncated (first 64KB)' 双徽标）+ 1 条
    // pretty>40 行的合法行（折叠 → 'Expand all' 钮）。T11 jsonlUiText 面：徽标/
    // 状态条/展开钮三承载面全部非空（badge 挂 failed 卡、expand 挂折叠卡——
    // 装置形态按 jsonl/parse.ts 阈值档位构造）。
    await openFile(page, 'events.jsonl');
    const jsonl = page.locator('.vv-jsonl');
    await expect(jsonl).toBeVisible({ timeout: 20_000 });
    // 正断言（防空断言）：状态条 totalLines、双徽标、展开钮取 en 目录值
    await expect(jsonl.locator('.vv-jsonl-status')).toContainText('5 lines in total');
    await expect(jsonl.locator('.vv-jsonl-badge').filter({ hasText: 'Parse failed' })).toHaveCount(1);
    await expect(jsonl.locator('.vv-jsonl-badge').filter({ hasText: 'Line too long' })).toHaveCount(1);
    await expect(jsonl.locator('.vv-jsonl-expand').first()).toHaveText('Expand all');
    expect(await cjkLines(jsonl, [], 'jsonl 卡'), 'jsonl 卡含汉字').toEqual([]);
    expect(await cjkAttrLines(jsonl, 'jsonl 卡'), 'jsonl 卡属性面含汉字').toEqual([]);

    // ② html 切钮 + 沙箱 iframe title（T11 htmlUiText 面）；外域 img 触发 sanitize
    // 拦截标记。iframe 内部文档不在父页扫描面（innerText 不跨 iframe）——拦截 img
    // 的 title 用 frameLocator 显式正断。
    await openFile(page, 'page.html');
    const html = page.locator('.vv-html').filter({ has: page.locator('.vv-html-toolbar') });
    await expect(html).toBeVisible({ timeout: 20_000 });
    await expect(html.locator('.vv-html-btn-rendered')).toHaveText('Render');
    await expect(html.locator('.vv-html-btn-source')).toHaveText('Source');
    await expect(html.locator('iframe')).toHaveAttribute('title', 'page.html render preview');
    expect(await cjkLines(html, [], 'html 视图'), 'html 视图含汉字').toEqual([]);
    expect(await cjkAttrLines(html, 'html 视图'), 'html 视图属性面含汉字').toEqual([]);
    await expect(page.frameLocator('.vv-html iframe').locator('img[data-vv-blocked-external]')).toHaveAttribute(
      'title',
      'External image blocked: media.example.com'
    );

    // ③ diagram 切钮（.mermaid → diagramFile 渲染器，切钮键表与 html.ts 共用；
    // 本地 mermaid 引擎渲染零网络，b-diagram-file DIA-FILE-03 同款路由）。同页此刻
    // 两个 .vv-html 在场（前段 html tab 未关），活跃 tab 容器经 :visible 定位。
    await openFile(page, 'flow.mermaid');
    const diagram = page.locator('.vv-html:visible');
    await expect(diagram.locator('.vv-html-toolbar')).toBeVisible({ timeout: 30_000 });
    await expect(diagram.locator('.vv-html-btn-source')).toHaveText('Source');
    // 扫描面只取渲染器 chrome（toolbar 切钮）；.vv-html-content 是用户文件内容（本夹具
    // flow.mermaid 的节点标签本身即中文「开始/处理/结束」）——mermaid 13 起标签渲染为
    // HTML 文本节点，Chromium innerText 会收进扫描面（12 的 SVG <text> 不进），故按
    // 用户数据面白名单摘除；toolbar 保证摘除后扫描面非空。
    expect(
      await cjkLines(diagram, ['.vv-html-content'], 'diagram 视图'),
      'diagram 视图含汉字'
    ).toEqual([]);
    // diagramFile 渲染器无属性承载面（图 SVG 内联，无 iframe/placeholder/aria——
    // 切钮 i18n 落在按钮文本，上面 toHaveText 已断），不跑属性面（防空断言纪律：
    // 空属性面跑 cjkAttrLines 会恒真）
  });

  // ─────── 本轮 i18n 化 DOM 面（I18N-15/16，T12 + 族③面） ───────
  // SW 阻断：外域媒体 mock 经 page.route 放行面之外，PWA SW 的 fetch 会绕过
  // route 触发真实 DNS 解析（b-markdown-external-media 同款口径），故本组
  // serviceWorkers: 'block'。
  test.describe('markdown/av 面', () => {
    test.use({ serviceWorkers: 'block' });

    test('I18N-15 · en locale markdown 组件面无汉字（copy/切钮/外域媒体/懒加载/灯箱 aria/导出 TOC）', async ({ page }) => {
      await mockExternalHost(page, 'media.example.com');
      await waitAppMounted(page);
      await switchToEnglish(page);

      // 装置：md（代码块 + mermaid 图 + 相对链接像素图 + 外域 mp4 图片语法）与像素图
      // 同目录注入（b-md-export openSampler 形态；外域 AV 链接写法取 MDX-04 先例）；
      // clip2.md 是 auto 档载体（用例末尾切档后断 externalMediaTitle 面）
      const md = [
        '# I18N sampler',
        '',
        '```js',
        'const alpha = 1;',
        '```',
        '',
        '```mermaid',
        'graph TD; A-->B;',
        '```',
        '',
        '![pixel](sampler-pixel.png)',
        '',
        '![clip](https://media.example.com/clip.mp4)',
        ''
      ].join('\n');
      await page.evaluate(
        ({ text, png }) => {
          const mk = (content: BlobPart, name: string, type: string): File => {
            const f = new File([content], name, { type });
            Object.defineProperty(f, 'webkitRelativePath', { value: `i18n/${name}` });
            return f;
          };
          return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([
            mk(text, 'sampler.md', 'text/markdown'),
            mk('![clip](https://media.example.com/clip2.mp4)\n', 'clip2.md', 'text/markdown'),
            mk(new Uint8Array(png), 'sampler-pixel.png', 'image/png')
          ]);
        },
        { text: md, png: Array.from(goodPng(64, 32)) }
      );
      await openFile(page, 'sampler.md');

      const mdRoot = page.locator('.vv-markdown');
      await expect(mdRoot).toBeVisible({ timeout: 20_000 });
      // 五步管线异步面落定（b-md-export openSampler 口径）
      await expect(mdRoot.locator('.md-code-lang').first()).toBeAttached({ timeout: 20_000 });
      await expect(mdRoot.locator('.md-diagram-view svg')).toBeVisible({ timeout: 30_000 });

      // 正断言（防空断言，T12 PipelineUiTexts 面）：copy 徽标 title / 图源切钮 /
      // AV 占位钮文本与懒加载 aria 取 en 目录值
      await expect(mdRoot.locator('.md-code-lang').first()).toHaveAttribute('title', 'Click to copy code');
      await expect(mdRoot.locator('.md-diagram-toggle')).toHaveText('Source');
      const videoBtn = mdRoot.locator('button', { hasText: 'Load video' });
      await expect(videoBtn).toHaveCount(1);
      await expect(videoBtn).toHaveAttribute('aria-label', 'Load video: media.example.com');
      expect(await cjkLines(mdRoot, [], 'markdown 组件'), 'markdown 组件含汉字').toEqual([]);
      expect(await cjkAttrLines(mdRoot, 'markdown 组件'), 'markdown 组件属性面含汉字').toEqual([]);

      // 放行面：点击 AV 占位钮 → video 元素替换（createExternalMediaElement 的
      // title 继承语义：manual 档占位 img 的 sanitize 拦截提示随替换继承到 video）。
      // externalMediaTitle（applyExternalMediaGuard 面）只在 src 在场路径打——manual
      // 档 src 已迁 data 属性，该面在用例末尾 auto 档载体上断（见 setAutoPolicy 段）。
      await videoBtn.click();
      await expect(
        mdRoot.locator('video[controls][preload="none"][src="https://media.example.com/clip.mp4"]')
      ).toBeAttached({ timeout: 20_000 });
      await expect(
        mdRoot.locator('video[title="External image blocked: media.example.com"]')
      ).toHaveCount(1);

      // 灯箱 aria 面（族③面）：像素图点击 → 6 控制钮 aria 全英文 + 计数
      // （gallery = img + mermaid 图 svg 两项——runLightbox 对 .md-diagram-view svg
      // 同款接线，5-4 契约行为）
      await mdRoot.locator('img[data-md-lightbox][src^="blob:"]').click();
      const overlay = page.locator('#md-lightbox-overlay');
      await expect(overlay).toBeVisible();
      await expect(overlay.locator('.md-lightbox-count')).toHaveText('1/2');
      expect(await overlay.locator('button[aria-label]').count()).toBeGreaterThanOrEqual(6);
      await expect(overlay.locator('button[aria-label="Close"]')).toHaveCount(1);
      expect(await cjkAttrLines(overlay, '灯箱'), '灯箱 aria 含汉字').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(overlay).toHaveCount(0);

      // 导出 TOC 标题（md.ui.tocTitle）：导出产物是下载 Blob 非 DOM——字符串级判据
      // （md 数据全英文自造 → 整份导出 HTML 无汉字）；en 态导出钮/右栏切换文本
      const rightOpened = await openRightIfNarrow(page);
      // 右栏目录/属性互斥（有标题 md 默认目录视图）——切「属性」段导出钮才在场
      // （b-md-export openExportArea 同款；切换器不在场时超时吞掉即 no-op）
      await page
        .locator('.vv-right-switch-btn', { hasText: 'Properties' })
        .click({ timeout: 3_000 })
        .catch(() => {});
      const exportBtn = page.locator('.meta-export-btn', { hasText: 'Export HTML' });
      await expect(exportBtn).toBeVisible({ timeout: 10_000 });
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        exportBtn.click()
      ]);
      const exported = readFileSync(await download.path(), 'utf-8');
      expect(exported).toContain('Table of contents');
      // 扫描面口径 = 非 <style> 文本：导出 CSS（exportBaseCss）内注释是包内中文
      // 固定注释——CSS 注释不渲染（非显示面，同 cjkLines 不扫 <style> 的口径）；
      // 剥 style 后整份文档断无汉字（toc 标题/正文/壳全部在内）
      const noStyle = exported.replace(/<style[\s\S]*?<\/style>/g, '');
      expect(HAN.test(noStyle), '导出 HTML（剥 style）含汉字').toBe(false);
      if (rightOpened) await page.locator('.vv-right-toggle').click();

      // externalMediaTitle 面（applyExternalMediaGuard，src 在场路径）：切 auto 档
      // （外链图片加载策略，设置中心 Markdown 组；组名 zh/en 同形）→ auto 档下外域
      // .mp4 img 的 src 保留在场 → convertMediaElements 转 video + guard 打 en 模板
      // title。sampler.md 的 manual 档占位/放行断言不受影响（此前已完成）。
      await openSettings(page);
      await gotoGroup(page, 'Markdown');
      await page.getByLabel('External image loading policy').selectOption('auto');
      await applySettings(page);
      await closeSettings(page);
      await openFile(page, 'clip2.md');
      const autoMd = page.locator('.vv-markdown:visible');
      await expect(autoMd).toBeVisible({ timeout: 20_000 });
      await expect(
        autoMd.locator('video[controls][preload="none"][src="https://media.example.com/clip2.mp4"]')
      ).toBeAttached({ timeout: 20_000 });
      await expect(
        autoMd.locator('video[title="External media: media.example.com (click to play to start the request)"]')
      ).toHaveCount(1);
    });

    test('I18N-16 · en locale av 面无汉字（本地 HLS 守卫卡 + 伪流 fatal 卡——错误卡族）', async ({ page }) => {
      // 两载体**单次注入**（openDirMany）：
      // ① 本地 .m3u8 → BUG-01 守卫直抛（HLS 仅支持 remote store 直连）→ dispatcher
      //    级错误卡，有码 errors.media.local-hls-unsupported（av 域错误卡译文面）；
      // ② 伪 .flv → mpegts loader 装配成功、容器探测失败 → 运行期 ERROR → onFatal
      //    升级错误卡（av.fatal.mpegts 句式 'Stream playback error (...); playback
      //    stopped'，族③缝）。
      // ArtPlayer notice 面（streamLoaderFailedNoticeText，族③缝①）在本 e2e 环境
      // **不可达**：触发条件是 loader 装配同步 throw（hls.js/mpegts.js 动态 import
      // 失败或 MSE 不支持）——chromium 恒支持 MSE、依赖 bundle 内联；该句式由包内
      // 单测 av.test.ts ①段机检兜底（登记：非 e2e 缺口）。
      await waitAppMounted(page);
      await switchToEnglish(page);
      await openDirMany(page, [
        {
          name: 'stream.m3u8',
          type: 'application/vnd.apple.mpegurl',
          bytes: new TextEncoder().encode('#EXTM3U\n#EXT-X-VERSION:3\n')
        },
        {
          name: 'broken.flv',
          type: 'video/x-flv',
          bytes: new Uint8Array([0x46, 0x4c, 0x56, 0x01, 0, 0, 0, 0])
        }
      ]);

      // ① 本地 HLS 守卫卡（I18N-08 错误卡族扫描 + av 域码正断言防空）
      await openFile(page, 'stream.m3u8');
      const guardCard = page.locator('.vv-error-card:visible');
      await expect(guardCard).toBeVisible({ timeout: 30_000 });
      await expect(guardCard).toContainText('Playing local HLS (m3u8) files is not supported');
      expect(await cjkLines(guardCard, [], '本地 HLS 守卫卡'), '本地 HLS 守卫卡含汉字').toEqual([]);

      // ② 伪流 fatal 卡（同页前一 tab 错误卡随 tab 切换转 hidden，:visible 取本 tab）。
      // 实测路径：伪 flv 容器未过 mpegts 探测即 video 元素 error 事件（BUG-54 面）
      // → 统一错误卡，句式 'Unable to play this media: ... (MEDIA_ERR_SRC_NOT_SUPPORTED)'
      // （en 目录值）——mpegts fatal 句式（av.fatal.mpegts）需真流媒体运行期错误，
      // 单测兜底面见用例头注
      await openFile(page, 'broken.flv');
      const fatalCard = page.locator('.vv-error-card:visible');
      await expect(fatalCard).toBeVisible({ timeout: 60_000 });
      await expect(fatalCard).toContainText('MEDIA_ERR_SRC_NOT_SUPPORTED');
      expect(await cjkLines(fatalCard, [], '伪流 fatal 卡'), '伪流 fatal 卡含汉字').toEqual([]);
    });

    test('I18N-17 · en locale code 视图超限提示条无汉字（lazyNotice——setCodeUiTexts 面）', async ({ page }) => {
      // setCodeUiTexts 七键的可达性切分（域文档 §2.2 同口径）：lazyNotice 可达扫本
      // 用例；plainNotice（renderCode 全量路径 >200MB——非 ctx 全量路径 e2e 不可达，
      // t-hl HL-07 同结论）/ streamLimitNotice（>STREAM_MAX_BYTES=512MB，页内构造
      // 内存不可行）/ scanPercent·scanKb·scanHitsSuffix（搜索后台扫描期转瞬态）/
      // errorMetaName（仅 remote chunk 显式失败 + ext 缺省双条件，本地渲染无失败面）
      // 均登记豁免，缝级由 uiTexts.test.ts 单测机检兜底。
      test.setTimeout(120_000);
      await waitAppMounted(page);
      await switchToEnglish(page);

      // 21MB .js（>HLJS_MAX_BYTES=20MB、≤PLAIN_MAX_BYTES=200MB → strategy='lazy'）
      // → code 渲染器窗口面 + 懒高亮超限提示条（openBigText 与 I18N-09 big.html
      // 同款行结构化语料；t-hl HL-07 同形态——横幅常驻非一次性 toast）
      await openBigText(page, 'big.js', 'text/javascript');
      await openFile(page, 'big.js');

      const notice = page.locator('.vv-code-oversize-card');
      await expect(notice).toBeVisible({ timeout: 90_000 });
      // 正断言（防空断言）：title 取 en 目录值（text.code.lazyNotice，{mb} 代入 20）
      await expect(notice.locator('.vv-error-title')).toContainText('20MB');
      await expect(notice.locator('.vv-error-title')).toContainText('lazy highlighting');
      expect(await cjkLines(notice, [], 'code 超限提示条'), 'code 超限提示条含汉字').toEqual([]);
    });
  });

  /**
   * I18N-18：en locale 主题导入失败清单无汉字（errors.highlight.theme-* 译文面）
   *
   * 载体与 ICON-10 同族（内存构造 type 越界的 theme JSON 经颜色主题 file input 导入），
   * 断言面不同：ICON-10 钉 zh 逐字节译文，本用例钉 en 侧零汉字 + 裸码不上屏。
   *
   * 呈现载体（源码确认）：失败清单落 `.vv-settings-note` 的 **title 属性**
   * （AppearanceSection.svelte:480 —— importErrors.join('\n')），可见文本只有计数
   * 文案（importNote = settings.appearance.importedPartial）。故「无汉字」判据走
   * **属性面**（cjkAttrLines），可见文本面另以计数文案逐字节断言兜住。
   */
  test('I18N-18：en locale 主题导入失败清单无汉字（errors.highlight.theme-* 译文面）', async ({ page }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 组名是**挂载期**取值（SettingsCenter 组注册表在组件初始化时 t() 求值）——切 en
    // 后必须**重开面板**组名才翻英（spec E11）；组名随 locale 变，定位走 data-gid
    // 稳定标识符（不改用组名文案锚）。
    await openSettings(page);
    const nav = page.locator('.vv-sc-navitem[data-gid="appearance"]');
    await nav.click();
    await expect(nav).toHaveAttribute('aria-current', 'true');
    const section = page.locator('.vv-sc-section').first();
    await expect(section).toBeVisible();

    // 颜色主题导入口：accept 精确匹配 .json,.vsix（图标主题 input 的 accept 含 .json，
    // 泛选会 strict 撞双元素——t-theme.spec.ts:555 同款判别）
    await page.locator('.vv-sc-section input[type="file"][accept=".json,.vsix"]').setInputFiles({
      name: 'neon.json',
      mimeType: 'application/json',
      // 合法 JSON + 合法 name + 合法 colors，仅 type 越界——validateVscodeTheme 校验序
      // name → type → colors（packages/vviewer-highlight/src/vscode.ts:90-99），失败点
      // 唯一落在 type 白名单（vviewer-highlight 的校验 reason 是**码**，非文案）
      buffer: Buffer.from(
        JSON.stringify({ name: 'Neon', type: 'neon', colors: { 'editor.background': '#101010' } })
      )
    });

    const note = section.locator('.vv-settings-note');
    await expect(note).toBeVisible();
    // 正向（防空断言）：失败面在位且走 en 目录值——可见文本只有失败计数
    // （settings.appearance.importedPartial = 'Imported {ok}, {failed} failed'）
    await expect(note).toHaveText('Imported 0, 1 failed');
    // 失败清单本体落 title 属性：逐字节断 en 目录值（含文件名前缀——
    // vsixImport.ts importThemeText 的 displayName 形态）
    // （errors.highlight.theme-type-invalid = 'type must be dark/light/hc-black/hc-light, got {type}'，
    //  {type} 代入 neon）
    await expect(note).toHaveAttribute(
      'title',
      'neon.json: type must be dark/light/hc-black/hc-light, got neon'
    );
    const failureList = await note.getAttribute('title');
    expect((failureList ?? '').trim().length, '失败清单 title 属性非空').toBeGreaterThan(0);
    // 负断言：裸码不上屏（码经 codedTextOf 求值 errors.* 目录译文，标题与可见文本均无码本体）
    await expect(note).not.toHaveAttribute('title', /highlight\.theme-type-invalid/);
    await expect(note).not.toContainText('highlight.theme-type-invalid');

    // 属性面零汉字：失败清单在 title 属性上 → 扫外观组的属性面（cjkAttrLines 扫
    // placeholder/aria-label/title 三属性；note 的 title 失败清单在本扫描面内）
    expect(await cjkAttrLines(section, '外观组属性面'), '外观组属性面含汉字').toEqual([]);
  });

  /**
   * I18N-19：en locale 归档加密条目读取失败卡无汉字（errors.archive.entry-encrypted 译文面）
   *
   * 链路（源码核实）：归档渲染器（packages/vviewer-render-archive）打开加密条目时
   * 抛**有码**错误 `archive.entry-encrypted`（码单源 packages/vviewer-render-archive/src/errors.ts:31）
   * → 经 core 的 errorMessageOf 缝求 `errors.archive.entry-encrypted` 目录值
   * （en 目录值 = 'Encryption not supported for preview: this entry is encrypted'，
   * apps/web/src/lib/i18n/catalogs/en/errors.ts:226）→ 错误卡 detail 上屏英文译文。
   *
   * 与 BIN-08（zh 侧同链路的逐字节断言「加密不支持」）互补：本条钉 **en 侧零汉字
   * + 裸码不上屏**——码上行后若未接翻译缝，卡面落的是码本体
   * `archive.entry-encrypted`（ASCII → 「无汉字」断言抓不到），故必须叠加裸码负断言。
   *
   * 载体：ZipCrypto 混合包（明文条目 plain/open.txt + 加密条目 secret/locked.txt），
   * 与 binary-hex-archive 域 BIN-08 同款字节（域内副本自备——spec 之间不得互相
   * import，eslint no-restricted-imports 拦 spec 文件通配）。
   */
  test('I18N-19：en locale 归档加密条目错误卡无汉字（errors.archive.entry-encrypted 译文面）', async ({
    page
  }) => {
    test.setTimeout(90_000);
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 夹具：加密混合包（base64 内联常量，本文件上方）
    await openDirBytes(page, 'i18n', 'encrypted-entries.zip', b64Bytes(ENCRYPTED_ZIP_B64));
    await openFile(page, 'encrypted-entries.zip');

    // 归档面板在位 → 展开加密目录 → 点加密条目 → 错误卡
    const pane = page.locator('.vv-archive');
    await expect(pane).toBeVisible({ timeout: 30_000 });
    await pane.locator('summary.vv-tree-row', { hasText: 'secret' }).click();
    const lockedRow = pane.locator('.vv-tree-row', { hasText: 'locked.txt' });
    await expect(lockedRow).toBeVisible();
    await expect(lockedRow).toContainText('🔒');
    await lockedRow.click();

    const card = page.locator('.vv-error-card');
    await expect(card).toBeVisible({ timeout: 30_000 });
    // 正向基线（防空断言）：detail 面在场且非空——否则「零汉字」在空扫描面上恒真
    const detail = card.locator('.vv-error-detail');
    await expect(detail).toBeVisible();
    await expect(detail).not.toBeEmpty();
    // 逐字节：en 目录译文上屏
    await expect(detail).toContainText('Encryption not supported for preview');
    // 负断言：裸码不上屏（码未接缝时的形态）
    await expect(detail).not.toContainText('archive.entry-encrypted');
    // 零汉字（\\p{Han} 负断言 helper —— cjkLines 是本文件局部 helper，不跨文件 import）
    expect(await cjkLines(card, [], '归档加密条目错误卡')).toEqual([]);
  });

  /**
   * I18N-20：en locale 全局搜索非法正则状态行无汉字（errors.search.invalid-regex 译文面）
   *
   * 链路（源码核实）：core 的 matchRanges（packages/vviewer-core/src/compute/search.ts:97）
   * 在 regex 档用 `new RegExp(query)` 构造失败时抛**有码**错误
   * `search.invalid-regex`（params = { query } = 用户原始输入）→ 纯前端 grep 路径
   * （无服务器 → router 判 local → grepStoreLocal 逐行 matchRanges）→ router 折叠面
   * 扩帧穿透 code/params（packages/vviewer-core/src/compute/router.ts 的 codedFrameOf）
   * → runGlobalSearch 重抛带码 Error（apps/web/src/lib/globalSearch.ts:275-285）→
   * 面板 catch 经 codedMessageOf 求 `errors.search.invalid-regex` 目录值
   * （apps/web/src/lib/codedErrors.ts:18；en 目录值 = 'Invalid regular expression: {query}'，
   * apps/web/src/lib/i18n/catalogs/en/errors.ts:201）→ 状态行上屏英文译文。
   *
   * 与 CMP-13（zh 侧同链路的逐字节断言）互补：I18N-20 钉 **en 侧零汉字 + 裸码不上屏**
   * ——码上行后若未接翻译缝，面板落的是码本体（ASCII，无汉字 → 「无汉字」断言抓不到，
   * 只有裸码负断言能钉住）。
   *
   * 载体：本地文件夹注入（__vvOpenDirImpl → localfiles store）——纯前端 grep 通道
   * （无服务器连接 → router 判 local）。非法正则只在 grepStoreLocal 真扫到**文本扩展名
   * 白名单**文件的行时触发 matchRanges 的构造失败（core 的 TEXT_EXTS 白名单含 txt），
   * 故夹具必须给到含内容的 .txt 文件（空文件夹 → 不进该分支 → 状态行落「无结果」）。
   */
  test('I18N-20：en locale 全局搜索非法正则状态行无汉字（errors.search.invalid-regex 译文面）', async ({
    page
  }) => {
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 夹具：含 .txt 的本地文件夹（纯前端 grep 通道——无服务器 → router 判 local；
    // .txt 在 core 的文本扩展名白名单内 → grepStoreLocal 真读到文件行）
    await openDirMany(page, [
      { name: 'notes.txt', type: 'text/plain', bytes: new TextEncoder().encode('i18nneedle alpha\nbeta\n') }
    ]);

    // 焦点归位到 body：AppShell 的键位分派在 inField 判定**之后**（焦点落在输入域
    // 时 Ctrl+Shift+F 被吞——AppShell.svelte 的 inField 分支）→ 设置中心关闭后的
    // 焦点归位不保证落在 body，显式 blur 一次
    await page.evaluate(() => {
      const el = document.activeElement;
      if (el instanceof HTMLElement) el.blur();
    });
    // 打开全局搜索面板（Ctrl+Shift+F）
    await page.keyboard.press('Control+Shift+F');
    const panel = page.locator('.vv-gsearch');
    await expect(panel).toBeVisible();
    const input = panel.locator('.vv-gsearch-input');

    // 正向基线（防空断言）：夹具真被本地 grep 扫到（结果分组在场）——否则后续的
    // 「非法正则报错」可能只是「根本没扫到文件」的另一种表现（状态行落「No results」）
    await input.fill('i18nneedle');
    await expect(panel.locator('.vv-gsearch-file-path')).toHaveCount(1, { timeout: 30_000 });
    await expect(panel.locator('.vv-gsearch-file-path')).toHaveText('notes.txt');

    // 正则开关：按钮字面量 '.*' / 'Aa' 是**非翻译锚**（locale 无关）；title 逐字节
    // 断 en 目录值（catalogs/en/search.ts 的 search.regexTitle / search.caseTitle）——
    // 两个 aria-pressed 按钮同形，字面量 + title 两条合起来钉死「点的确是正则开关」
    const regexToggle = panel.locator('.vv-gsearch-btn', { hasText: '.*' });
    const caseToggle = panel.locator('.vv-gsearch-btn', { hasText: 'Aa' });
    await expect(regexToggle).toHaveAttribute('title', 'Regular expression');
    await expect(caseToggle).toHaveAttribute('title', 'Match case');
    await expect(regexToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(caseToggle).toHaveAttribute('aria-pressed', 'false');
    await regexToggle.click();
    await expect(regexToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(caseToggle).toHaveAttribute('aria-pressed', 'false');

    // 填非法正则 '['（未闭合字符类 → new RegExp 构造失败 → core 抛
    // search.invalid-regex → 折叠面穿透 → 面板 catch 求 en 目录译文）
    await input.fill('[');

    const status = panel.locator('.vv-gsearch-status');
    await expect(status).toBeVisible();
    // 逐字节 en 目录值（errors.search.invalid-regex = 'Invalid regular expression: {query}'，
    // {query} 代入用户原始输入 '['）
    await expect(status).toContainText('Invalid regular expression: [', { timeout: 30_000 });
    // 防空断言：状态行文本非空（扫描面为空则后续「无汉字」恒真）
    const statusText = (await status.innerText()).trim();
    expect(statusText.length, '全局搜索状态行文本非空').toBeGreaterThan(0);
    // 负断言：不得落裸码字面（码上行后未接翻译缝即为此形态——codedError 的 message
    // 兜底即码本体；该形态是 ASCII → 上面的「无汉字」断言抓不到，只有本条能钉住）
    await expect(status).not.toContainText('search.invalid-regex');
    // 与「无结果」互斥（search.noResults 的 en 值）——非法正则若被吞成空结果即红
    await expect(status).not.toContainText('No results');
    // 显示面零汉字（状态行容器整面：状态文案 + 可能的引擎徽标/降级提示条）
    expect(await cjkLines(status, [], '全局搜索状态行'), '全局搜索状态行含汉字').toEqual([]);
    // 错误路径清空上轮结果（matches 归零 → 结果区不渲染），旧命中不留屏
    await expect(panel.locator('.vv-gsearch-results')).toHaveCount(0);
  });

  /**
   * I18N-23：en locale 挂载面板探测面 + 行内详情块 + 复制钮无汉字（mounts.probe.* 族）
   *
   * 链路（源码核实，逐环）：
   * 1. **探测**：直连挂载行「测试」→ MountsManager.svelte 的 testRow → probeRecord
   *    （mountsManager.ts）→ probeWith → core 直连 S3 store 的 ListObjectsV2 → 本域
   *    mock 恒 500 → 有码错误 `s3.http-failed` → codedMessageOf 求
   *    `errors.s3.http-failed` 目录值（en = '{label} request failed: HTTP {status}{detail}'）。
   * 2. **探测回显面**：`.vv-mm-probe`（role=status）——formatProbeResult → 目录键
   *    `mounts.probe.fail`（en = 'Connection failed: {error}'）。
   * 3. **常驻留痕**：persistRowProbe → saveDirectMountProbe → 记录面 lastProbe.ok===false
   *    → 直连行状态列 error 态 → `.vv-mm-state-badge`（可见文本 `mounts.state.probeFailed`
   *    = 'Test failed'；aria-label `mounts.state.probeFailedAria`）。
   * 4. **行内详情块**：点状态徽标 → `.vv-error-card--inline`（落在 `.vv-mm-item` 内），
   *    detail 面 = `mounts.probe.failedDetail`（en = 'Mount "{label}" failed its latest
   *    test: {message}'），复制钮 `.vv-error-action` = `mounts.probe.detailCopy`
   *    （en = 'Copy details'）。
   *
   * 与 MMX-20（zh 侧同面 + 复制钮「已复制 / 复制失败」反馈链）分工：本用例只断 en 侧
   * **零汉字 + 逐字节 + 裸码不上屏**；复制钮的 1.5s 反馈态属 MMX-20 职责，此处不断
   * （同一断言面不在两个用例重复断言）。
   */

/**
 * GitLab mock（域内副本自备——spec 之间不得互相 import，eslint no-restricted-imports
 * 拦 spec 文件通配）：I18N-22 直连族 en 侧错误渲染的**失败载体**——清单层恒 401。
 *
 * 形态与 Git 直连域的 mock 同款（跨源 CORS 头 + OPTIONS 预检放行；页面 origin
 * :4173 → mock host 跨域 fetch，PRIVATE-TOKEN 头触发预检），差异是本域只需
 * 「清单层 401」一种形态。
 */
const GIT_CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'private-token,content-type',
  'access-control-allow-methods': 'GET,HEAD,OPTIONS',
  'access-control-expose-headers': 'x-total,link'
};

/** GitLab mock host（与仓内既有 e2e mock host 不撞——mock 靠 page.route 拦截，不占端口）。 */
const GITLAB_MOCK_HOST = 'https://gitlab.test';

/** GitLab mock：项目探测 200（取 id）→ commit 探测 200（取 sha）→ **清单层恒 401**。 */
async function mockGitlabTreeUnauthorized(page: Page): Promise<void> {
  await page.route(`**${GITLAB_MOCK_HOST}/**`, (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return void route.fulfill({ status: 200, headers: GIT_CORS_HEADERS, body: '' });
    }
    const path = new URL(req.url()).pathname;
    if (/^\/api\/v4\/projects\/[^/]+$/.test(path)) {
      return void route.fulfill({
        status: 200,
        headers: GIT_CORS_HEADERS,
        body: JSON.stringify({ id: 7 })
      });
    }
    if (/^\/api\/v4\/projects\/[^/]+\/repository\/commits\/[^/]+$/.test(path)) {
      return void route.fulfill({
        status: 200,
        headers: GIT_CORS_HEADERS,
        body: JSON.stringify({ id: 'e'.repeat(40) })
      });
    }
    // 清单层（tree）恒 401 → ensureGitOk 走 401 分支 → errors.git.auth-failed-gitlab
    return void route.fulfill({
      status: 401,
      headers: GIT_CORS_HEADERS,
      body: JSON.stringify({ message: 'unauthorized' })
    });
  });
}

/**
 * 状态栏一次性提示**历史捕获**探针（addInitScript + MutationObserver）：状态栏提示
 * 4s 自动消失（apps/web/src/lib/serverConnect.svelte.ts:56）——「提示曾出现」是本域
 * 断言口径，不能与消失窗口赛跑。
 */
async function installStatusHistoryProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __vvStatusHistory?: string[] };
    w.__vvStatusHistory = [];
    const scan = (): void => {
      const el = document.querySelector('.vv-statusbar');
      if (el !== null) {
        const text = (el.textContent ?? '').trim();
        if (text.length > 0) w.__vvStatusHistory?.push(text);
      }
    };
    new MutationObserver(scan).observe(document, {
      childList: true,
      subtree: true,
      characterData: true
    });
  });
}

/** 「状态栏曾出现某文案」断言（轮询探针历史）。 */
async function expectStatusHistoryContains(page: Page, needle: string): Promise<void> {
  await expect
    .poll(
      async () =>
        await page.evaluate((n: string) =>
          (window as unknown as { __vvStatusHistory?: string[] }).__vvStatusHistory?.some((t) =>
            t.includes(n)
          ) ?? false
        , needle),
      { timeout: 30_000 }
    )
    .toBe(true);
}

  /**
   * I18N-22：en locale 直连族错误卡英文渲染（GitLab 清单层 401 → 状态栏英文逐字节
   * + 零汉字 + 非裸码）
   *
   * 链路（源码核实，逐环）：
   *
   * 1. **载体**：直连 GitLab 挂载（backend='gitlab'）→ 清单层 tree 请求恒 401
   *    （域内 mock 自备，不跨文件 import）→ core 的 ensureGitOk 走 **401 分支** →
   *    抛有码错误 `git.auth-failed-gitlab`（packages/vviewer-core/src/tree/directGit.ts
   *    的错误面；限速分支在 429，不在本条）。
   * 2. **上屏**：源级加载失败 → 状态栏一次性提示（4s 自动消失）→ 模板
   *    `tree.src.loadFailed`（zh: '来源 {label} 加载失败：{message}'；en:
   *    'Failed to load source {label}: {message}'）→ {message} = 有码错误的
   *    **译文**（codedMessageOf → 目录键 `errors.git.auth-failed-gitlab`）。
   * 3. **en 目录值**：apps/web/src/lib/i18n/catalogs/en/errors.ts:146
   *    'GitLab request failed: HTTP {status} (authentication failed: check token
   *    validity and access scope)'（{status} 代入 401）。
   *
   * **本用例的守卫价值**：apps/web/src/lib/i18n/core.ts 的 lookupMessage 在 en 侧
   * 缺键时**静默回落 zh-CN**——en 键被删/改错/漏翻译 → 界面回落中文，而聚合机检
   * （apps/web/src/lib/i18n/catalogs.aggregate.test.ts）只查 key 集与占位符集合，
   * **不查 zh/en 文本差异** → 该类误改只能靠本用例的「零汉字」负断言兜住。
   *
   * 与 zh 侧同链路断言（GITX-34/A，在 Git 直连域）互补：那条钉 zh 逐字节，本条钉
   * **en 侧渲染**（逐字节英文 + 零汉字 + 不出裸码）。
   */
  test('I18N-22：en locale 直连族错误英文渲染（GitLab 401 → 状态栏逐字节英文 + 零汉字 + 非裸码）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    await mockGitlabTreeUnauthorized(page);
    await installStatusHistoryProbe(page);
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 挂载面板（融合菜单「Mounts」条目——aria-label 取 en 目录值 tabs.menu.mounts）
    await openMenu(page);
    await page.locator(`${MENU_POP} button[aria-label="Mounts"]`).click();
    const panel = page.locator('.vv-mounts-manager');
    await expect(panel).toBeVisible();

    // 建一条直连 GitLab 挂载（endpoint=实例 host、repo=项目路径、ref 公共）
    // 「＋ Add mount」按钮：面板内 .vv-mm-add 有三支（加挂载 / 授权文件夹 / 加凭据）
    // → 按 accessible name 限定，避免 strict mode 冲突
    await panel.getByRole('button', { name: '＋ Add mount' }).click();
    await page.locator('#vv-mm-backend').selectOption('gitlab');
    await page.locator('#vv-mm-label').fill(I18N_MOUNT_LABEL);
    await page.locator('#vv-mm-endpoint').fill(GITLAB_MOCK_HOST);
    await page.locator('#vv-mm-repo').fill('grp/rp');
    await page.locator('#vv-mm-ref').fill('main');
    await panel
      .locator('.vv-mm-form', { has: page.locator('#vv-mm-label') })
      .locator('button[type="submit"]')
      .click();
    await expect(page.locator('.vv-mm-form')).toHaveCount(0);

    const row = page.locator('.vv-mm-item', { hasText: I18N_MOUNT_LABEL });
    await expect(row).toBeVisible({ timeout: 20_000 });

    // 行内「测试」→ 探测失败（清单层 401 → 有码错误 auth-failed-gitlab）
    await row.locator('.vv-mm-actions').getByRole('button', { name: 'Test', exact: true }).click();

    // ① 正向基线（防空断言）：探测回显面在场且非空——否则「零汉字」在空扫描面上恒真
    const probe = row.locator('.vv-mm-probe');
    await expect(probe).toBeVisible({ timeout: 30_000 });
    await expect(probe).not.toBeEmpty();
    // 逐字节：回显句式取 en 目录值（mounts.probe.fail = 'Connection failed: {error}'；
    // {error} = errors.git.auth-failed-gitlab 的 en 译文）
    await expect(probe).toContainText(
      'Connection failed: GitLab request failed: HTTP 401 (authentication failed: check token validity and access scope)'
    );

    // 探测面文本 + 汉字扫描**先做完再关面板**（Escape 后探测回显面随面板卸载而消失）
    const probeText = ((await probe.textContent()) ?? '').trim();
    expect(await cjkLines(probe, [], '直连族探测回显面'), '直连族探测回显面含汉字').toEqual([]);
    expect(HAN.test(probeText), '直连族探测回显面含汉字').toBe(false);
    // 裸码负断言（探测面）：码上行后未接翻译缝 → 落的是码本体或目录键形态
    // （两者均为 ASCII，**「无汉字」抓不到** → 只有本组负断言能钉住）
    expect(probeText, '探测回显面漏出裸码形态').not.toContain('git.auth-failed-gitlab');
    expect(probeText, '探测回显面漏出目录键形态').not.toContain('errors.git.');

    // ② 状态栏：源级加载失败提示取 en 目录值（tree.src.loadFailed）——**须先打开该
    //    挂载源**（挂载面板的「Open」钮 → 源入树 → 树源加载清单层失败 → 状态栏
    //    提示；只点行内「测试」走的是探测面，不触状态栏）。状态栏 4s 自动消失，
    //    故断「探针历史曾出现」而非当前 DOM。
    await row.getByRole('button', { name: 'Open', exact: true }).click();
    // 关挂载面板（Escape）——面板开着时源入树路径不触发清单层加载
    await page.keyboard.press('Escape');
    await expect(page.locator('.vv-mounts-manager')).toHaveCount(0);
    await expectStatusHistoryContains(
      page,
      `Failed to load source ${I18N_MOUNT_LABEL}: GitLab request failed: HTTP 401 (authentication failed: check token validity and access scope)`
    );

    // ③ 零汉字：状态栏历史全量扫描——en 缺键回落 zh-CN 时命中
    const statusHistory = await page.evaluate(
      () => (window as unknown as { __vvStatusHistory?: string[] }).__vvStatusHistory ?? []
    );
    expect(statusHistory.length, '状态栏探针历史为空（防空：提示曾出现的断言需真实捕获）').toBeGreaterThan(0);
    const hanInStatus = statusHistory.filter((t) => HAN.test(t));
    expect(hanInStatus, `状态栏历史含汉字：${JSON.stringify(hanInStatus)}`).toEqual([]);

    // ④ 裸码负断言（状态栏历史面）
    for (const t of statusHistory) {
      expect(t, '状态栏历史漏出裸码形态').not.toContain('git.auth-failed-gitlab');
      expect(t, '状态栏历史漏出目录键形态').not.toContain('errors.git.');
    }
  });

  test('I18N-23：en locale 挂载面板探测面 + 行内详情块 + 复制钮无汉字（mounts.probe.* 族）', async ({
    page
  }) => {
    test.setTimeout(120_000);
    // 探测失败载体：S3 mock 恒 500（域内副本自备，不跨文件 import）
    await mockS3AlwaysFailing(page, S3_MOCK_PORT);
    await waitAppMounted(page);
    await switchToEnglish(page);

    // 挂载面板（融合菜单「Mounts」条目——aria-label 取 en 目录值 tabs.menu.mounts）
    await openMenu(page);
    await page.locator(`${MENU_POP} button[aria-label="Mounts"]`).click();
    const panel = page.locator('.vv-mounts-manager');
    await expect(panel).toBeVisible();

    // 建一条直连 S3 挂载（端点指向 mock → 清单请求恒 500 → 行内「测试」探测必失败）
    // 「＋ Add mount」按钮：面板内 .vv-mm-add 有三支（加挂载 / 授权文件夹 / 加凭据）
    // → 按 accessible name 限定，避免 strict mode 冲突
    await panel.getByRole('button', { name: '＋ Add mount' }).click();
    await page.locator('#vv-mm-backend').selectOption('s3');
    await page.locator('#vv-mm-label').fill(I18N_MOUNT_LABEL);
    await page.locator('#vv-mm-endpoint').fill(`http://127.0.0.1:${S3_MOCK_PORT}`);
    await page.locator('#vv-mm-bucket').fill('bkt');
    await page.locator('#vv-mm-username').fill('AK');
    await page.locator('#vv-mm-secret').fill('SK');
    await panel
      .locator('.vv-mm-form', { has: page.locator('#vv-mm-label') })
      .locator('button[type="submit"]')
      .click();
    await expect(page.locator('.vv-mm-form')).toHaveCount(0);

    const row = page.locator('.vv-mm-item', { hasText: I18N_MOUNT_LABEL });
    await expect(row).toBeVisible({ timeout: 20_000 });

    // 行内「测试」→ 探测失败（en 侧回显 + 常驻 error 态状态徽标）
    await row.locator('.vv-mm-actions').getByRole('button', { name: 'Test', exact: true }).click();

    // ① 正向基线（防空断言）：探测回显面在场且非空——否则「零汉字」在空扫描面上恒真
    const probe = row.locator('.vv-mm-probe');
    await expect(probe).toBeVisible({ timeout: 30_000 });
    await expect(probe).not.toBeEmpty();
    await expect(probe).toHaveAttribute('role', 'status');
    // 逐字节：回显句式取 en 目录值（mounts.probe.fail = 'Connection failed: {error}'；
    // {error} = errors.s3.http-failed 的 en 译文 '{label} request failed: HTTP {status}{detail}'）
    await expect(probe).toContainText('Connection failed: S3 request failed: HTTP 500');

    // ② 探测失败态：常驻状态徽标——可见文本逐字节取 en 目录值（mounts.state.probeFailed
    //    = 'Test failed'）；aria-label 逐字节取 en 目录值（mounts.state.probeFailedAria
    //    = 'Mount "{label}": Test failed, click for details'——a11y 基线 A6：
    //    可见文本 ⊂ 可访问名）；默认收起态
    const badge = row.locator('.vv-mm-state-badge');
    await expect(badge).toBeVisible({ timeout: 20_000 });
    await expect(row.locator('.vv-mm-state')).toHaveAttribute('data-state', 'error');
    await expect(badge).toHaveText('Test failed');
    await expect(badge).toHaveAttribute(
      'aria-label',
      `Mount "${I18N_MOUNT_LABEL}": Test failed, click for details`
    );
    await expect(badge).toHaveAttribute('aria-expanded', 'false');

    // ③ 行内详情块（点状态徽标展开）：句式逐字节 + 复制钮 label 逐字节
    await badge.click();
    const detail = row.locator('.vv-error-card--inline');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    // 详情块落在 .vv-mm-item 内（行内常驻面，非浮层）
    const insideRow = await detail.evaluate(
      (el) => el.parentElement?.classList.contains('vv-mm-item') ?? false
    );
    expect(insideRow).toBe(true);
    const detailText = detail.locator('.vv-error-detail');
    await expect(detailText).not.toBeEmpty();
    await expect(detailText).toContainText(
      `Mount "${I18N_MOUNT_LABEL}" failed its latest test: S3 request failed: HTTP 500`
    );
    const copyBtn = detail.locator('.vv-error-action');
    await expect(copyBtn).toHaveCount(1);
    await expect(copyBtn).toHaveText('Copy details');

    // ④ 零汉字：显示面（回显 + 详情块）+ 属性面（徽标 aria-label / 挂载名 title）双扫描
    expect(await cjkLines(probe, [], '挂载探测回显面'), '挂载探测回显面含汉字').toEqual([]);
    expect(await cjkLines(detail, [], '挂载行内详情块'), '挂载行内详情块含汉字').toEqual([]);
    expect(await cjkAttrLines(row, '挂载行属性面'), '挂载行属性面含汉字').toEqual([]);

    // ⑤ 负断言：裸码不得上屏（码上行后未接翻译缝即落码本体 ASCII——「无汉字」抓不到，
    //    只有本条能钉住）；键形态与码本体均不上屏
    const rowText = await row.innerText();
    expect(rowText, '挂载行漏出 s3.http-failed 码本体').not.toContain('s3.http-failed');
    expect(rowText, '挂载行漏出 errors.* 键形态').not.toContain('errors.s3.');
    expect(rowText, '挂载行漏出 mounts.probe.* 键形态').not.toContain('mounts.probe.');
    expect(rowText, '挂载行漏出 mounts.state.* 键形态').not.toContain('mounts.state.');
  });

  test.describe('en locale 动态错误面（I18N-24）', () => {
    // 外域 404 mock 经 page.route 下发：阻断 SW 防 SW fetch 绕过 route 触发真实 DNS（域惯例）
    test.use({ serviceWorkers: 'block' });

    test('I18N-24 · en locale 字体与 Open VSX 动态错误面无汉字（404 请求 mock）', async ({ page }) => {
      test.setTimeout(60_000);
      await page.route('**/fonts.mock/**', (route) =>
        route.fulfill({
          status: 404,
          headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain' },
          body: 'not found'
        })
      );
      await page.route('**/open-vsx.org/**', (route) =>
        route.fulfill({
          status: 404,
          headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain' },
          body: 'not found'
        })
      );
      await waitAppMounted(page);
      await switchToEnglish(page);

      // ① 字体组：404 网络字体地址 → 错误行可见、非空、零汉字、无裸 errors.* 码
      await openSettings(page);
      const fontsNav = page.locator('.vv-sc-navitem[data-gid="fonts"]');
      await fontsNav.click();
      await expect(fontsNav).toHaveAttribute('aria-current', 'true');
      const urlInput = page.locator('.vv-settings-add input');
      await expect(urlInput).toHaveAttribute('aria-label', 'Web font URL');
      await urlInput.fill('https://fonts.mock/missing.woff2');
      await page.locator('form.vv-settings-add button[type="submit"]').click();
      const failedRow = page.locator('.vv-settings-font-failed');
      await expect(failedRow).toBeVisible({ timeout: 20_000 });
      const errMsg = failedRow.locator('.vv-settings-font-errmsg');
      await expect(errMsg).not.toBeEmpty();
      await expect(errMsg).toContainText('Font download failed');
      await expect(errMsg).toContainText('404');
      const errText = await failedRow.innerText();
      expect(errText).not.toContain('errors.');
      expect(await cjkLines(failedRow, [], '字体错误行')).toEqual([]);
      expect(await cjkAttrLines(failedRow, '字体错误行属性面')).toEqual([]);

      // ② 外观组：Open VSX 安装 404 → note 可见文本非空、零汉字、无裸 errors.* 码
      const appearanceNav = page.locator('.vv-sc-navitem[data-gid="appearance"]');
      await appearanceNav.click();
      await expect(appearanceNav).toHaveAttribute('aria-current', 'true');
      const colorForm = page.locator('form.vv-settings-ovx').first();
      const ovxInput = colorForm.locator('input');
      await expect(ovxInput).toHaveAttribute('aria-label', 'Install a color theme from Open VSX');
      await ovxInput.fill('pub.none');
      await colorForm.locator('button[type="submit"]').click();
      const note = page.locator('.vv-settings-note');
      await expect(note).toBeVisible({ timeout: 20_000 });
      await expect(note).not.toBeEmpty();
      await expect(note).toContainText('Open VSX install failed');
      await expect(note).toContainText('HTTP 404');
      const noteText = await note.innerText();
      expect(noteText).not.toContain('errors.');
      // 失败清单 title 属性载体（note 根节点自身挂 title：cjkAttrLines 的 querySelectorAll
      // 不含根节点，故显式读属性断言非空 + 逐条零汉字判据）
      const noteTitle = await note.getAttribute('title');
      expect((noteTitle ?? '').trim().length, '错误 note title 属性非空').toBeGreaterThan(0);
      expect(HAN.test(noteTitle ?? ''), '错误 note title 属性含汉字').toBe(false);
      expect(noteTitle ?? '').not.toContain('errors.');
      expect(await cjkLines(note, [], 'Open VSX 错误 note')).toEqual([]);
    });
  });

  /**
   * I18N-25：en locale 动态设置态补全（T-I18N5 残余——I18N-24 只锚字体 404 错误行
   * 与 OVX 404 note 两面）。六面逐一：
   * ① 图标导入错误（缺字体拒收 → note title 失败清单逐字节 en 目录值）
   * ② OVX 安装成功提示（mock 全链 → note 逐字节 en 计数文案）
   * ③ 关于构建链接 aria（en 目录插值值逐字节等值——构建注入恒在场面）
   * ④ 字体删除确认（window.confirm message 逐字节 en 目录值）
   * ⑤ 字体 loadState 徽标（css 源 404 → 「Load failed」徽标）
   * ⑥ 存储清除确认（alertdialog aria + 后果文案 en 目录值）
   * 判据统一：en 目录值逐字节 + 零汉字（cjkLines/cjkAttrLines）+ 裸码不上屏。
   */
  test.describe('en locale 动态设置态（I18N-25）', () => {
    test.use({ serviceWorkers: 'block' });

    test('I18N-25 · 外观组三面：图标导入错误 / OVX 安装成功提示 / 关于构建链接 aria', async ({ page }) => {
      test.setTimeout(60_000);
      // OVX 安装成功提示：mock 元数据/manifest/vsix 三端点（b-openvsx iconVsix 同构、
      // 本文件内独立副本——真实 woff 字节复用 vendor seti）
      const WOFF = new URL(
        '../../../packages/vviewer-highlight/assets/vscode-icons/seti/seti.woff',
        import.meta.url
      );
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      zip.file(
        'extension/package.json',
        JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'I18N Mini', path: './icons/mini.json' }] } })
      );
      zip.file(
        'extension/icons/mini.json',
        JSON.stringify({
          name: 'I18N Mini',
          iconDefinitions: { f: { fontCharacter: '\\e6da' } },
          fonts: [{ id: 'm', src: ['./m.woff'] }],
          fileExtensions: { ts: 'f' }
        })
      );
      zip.file('extension/icons/m.woff', readFileSync(WOFF));
      const vsix = await zip.generateAsync({ type: 'nodebuffer' });
      await page.route('**/open-vsx.org/**', async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === '/api/pub/i18n-icons') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              version: '1.0.0',
              files: {
                manifest: 'https://open-vsx.org/api/pub/i18n-icons/1.0.0/file/m.manifest',
                download: 'https://open-vsx.org/api/pub/i18n-icons/1.0.0/file/x.vsix'
              }
            })
          });
          return;
        }
        if (pathname.endsWith('.manifest')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ name: 'mini-icons', contributes: { iconThemes: [{ label: 'I18N Mini', path: './icons/mini.json' }] } })
          });
          return;
        }
        if (pathname.endsWith('.vsix')) {
          await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: vsix });
          return;
        }
        await route.fulfill({ status: 404, contentType: 'text/plain', body: 'not mocked' });
      });

      await waitAppMounted(page);
      await switchToEnglish(page);
      await openSettings(page);

      // ① 图标导入错误：json 无同批字体 → fontMissing 拒收（整条拒绝零入库）
      const appearanceNav = page.locator('.vv-sc-navitem[data-gid="appearance"]');
      await appearanceNav.click();
      await expect(appearanceNav).toHaveAttribute('aria-current', 'true');
      const iconInput = page.locator('.vv-settings-center input[type="file"][accept*="woff"]');
      await iconInput.setInputFiles({
        name: 'lone.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({
            name: 'Lone',
            iconDefinitions: { f: { fontCharacter: '\\e6db' } },
            fonts: [{ id: 'm', src: ['./m.woff'] }],
            fileExtensions: { ts: 'f' }
          })
        )
      });
      const note = page.locator('.vv-settings-note');
      await expect(note).toBeVisible();
      // 逐字节 en 目录值：settings.appearance.importedPartial + errors.vsix.fontMissing
      await expect(note).toHaveText('Imported 0, 1 failed');
      // 直读 .json 通道 displayName = 文件名（非主题 name——vsixImport.ts:205）
      await expect(note).toHaveAttribute(
        'title',
        'lone.json: missing font file m.woff (icon theme fonts must be provided together), skipped'
      );
      expect(await note.getAttribute('title')).not.toContain('vsix.');
      expect(HAN.test((await note.getAttribute('title')) ?? ''), '图标导入错误 title 含汉字').toBe(false);

      // ② OVX 安装成功提示：mock 全链走通 → en 计数文案逐字节
      const colorForm = page.locator('form.vv-settings-ovx').filter({
        has: page.getByLabel('Install an icon theme from Open VSX')
      });
      await colorForm.locator('input').fill('pub.i18n-icons');
      await colorForm.locator('button[type="submit"]').click();
      await expect(note).toHaveText('Installed 1 themes from Open VSX', { timeout: 20_000 });
      expect(await cjkLines(note, [], 'OVX 成功 note')).toEqual([]);
      // 失败清单随成功清空（title 摘除——②的 note 与①共用节点，title 应已不在）
      expect(await note.getAttribute('title')).toBeNull();

      // ③ 关于构建链接 aria（en）：三外链 aria-label 逐字节 en 目录插值值
      // （构建期注入 abc1234/v9.9.9-e2e → 构建块恒在场；en 目录
      // settings.about.commitLinkAria='Commit {hash}' / tagLinkAria='Release {tag}' /
      // sourceLinkAria='(source) {tag}'）
      const aboutNav = page.locator('.vv-sc-navitem[data-gid="about"]');
      await aboutNav.click();
      await expect(aboutNav).toHaveAttribute('aria-current', 'true');
      const commitRow = page.locator('.vv-about-row', {
        has: page.locator('.vv-about-key', { hasText: /^Commit$/ })
      });
      const tagRow = page.locator('.vv-about-row', {
        has: page.locator('.vv-about-key', { hasText: /^Tag$/ })
      });
      await expect(commitRow.locator('a')).toHaveAttribute('aria-label', 'Commit abc1234');
      await expect(tagRow.locator('a').first()).toHaveAttribute('aria-label', 'Release v9.9.9-e2e');
      await expect(tagRow.locator('a').nth(1)).toHaveAttribute('aria-label', '(source) v9.9.9-e2e');
      const aboutSection = page.locator('.vv-sc-section').first();
      expect(await cjkAttrLines(aboutSection, '关于组属性面(en)')).toEqual([]);
      await closeSettings(page);
    });

    test('I18N-25 · 字体与存储组三面：loadState 徽标 / 删除确认 / 存储清除确认', async ({ page }) => {
      test.setTimeout(60_000);
      // css 型字体源 404（loadState 徽标载体；css 添加成功后 load/error 异步回写）
      // ——jsdelivr 全域 404：预设 css 与切片统一拒（不硬编码具体 css URL）
      await page.route('**/cdn.jsdelivr.net/**', (route) =>
        route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: 'not found' })
      );
      await waitAppMounted(page);
      await switchToEnglish(page);
      await openSettings(page);

      // ⑤ 字体 loadState 徽标：css 预设（Noto Serif SC）404 → 行徽标「Load failed」
      const fontsNav = page.locator('.vv-sc-navitem[data-gid="fonts"]');
      await fontsNav.click();
      await expect(fontsNav).toHaveAttribute('aria-current', 'true');
      const presetRow = page.locator('.vv-settings-preset-font', { hasText: 'Noto Serif SC' });
      await presetRow.locator('button', { hasText: 'jsdelivr' }).click();
      const recRow = page
        .locator('.vv-settings-font', {
          has: page.locator('.vv-settings-font-name', { hasText: /^Noto Serif SC$/ })
        })
        .filter({ has: page.locator('input[type="checkbox"]') });
      const badge = recRow.locator('.vv-settings-font-status');
      await expect(badge).toHaveText(/Load failed/, { timeout: 20_000 });
      // 零汉字判据只扫状态徽标（行内样张文本 AaBbYyZz…永江流千里… 是刻意的字形
      // 数据面、locale 无关——非文案，不入扫描面）
      expect(HAN.test((await badge.textContent()) ?? ''), 'loadState 徽标含汉字').toBe(false);

      // ④ 字体删除确认：window.confirm message 逐字节 en 目录值
      let confirmMessage: string | null = null;
      page.once('dialog', async (d) => {
        confirmMessage = d.message();
        await d.accept();
      });
      await recRow.locator('.vv-settings-remove').click();
      await expect
        .poll(() => confirmMessage, { timeout: 10_000 })
        .toBe('Delete web font "Noto Serif SC"?');
      await expect(recRow).toHaveCount(0); // 接受后行移除（确认真承接删除）

      // ⑥ 存储清除确认：网络字体分类 → alertdialog aria + 后果文案 en 目录值
      const storageNav = page.locator('.vv-sc-navitem[data-gid="storage"]');
      await storageNav.click();
      await expect(storageNav).toHaveAttribute('aria-current', 'true');
      const fontsCat = page
        .locator('.vv-storage-cat')
        .filter({ has: page.locator('.vv-storage-catname', { hasText: /^Web fonts$/ }) });
      await fontsCat.getByRole('button', { name: 'Purge', exact: true }).click();
      const confirm = page.getByRole('alertdialog', { name: 'Confirm Delete web fonts' });
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText('fall back to the default font stack');
      expect(await cjkLines(confirm, [], '存储清除确认(en)')).toEqual([]);
      // 容器根 aria-label 自身（cjkAttrLines 不含根节点）：逐字节 en 目录插值值 + 零汉字
      const confirmAria = await confirm.getAttribute('aria-label');
      expect(confirmAria).toBe('Confirm Delete web fonts');
      expect(HAN.test(confirmAria ?? ''), '清除确认 aria 含汉字').toBe(false);
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await closeSettings(page);
    });
  });
});
