import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { clearRealCache, fetchReal, realReachable, routeRealPrefix, type RealResponse } from './realResources';
import { setGrammarCdnCustom } from './settings-center';

/**
 * b-real-tree-sitter —— 真实源码 tree-sitter 冒烟与真实 CDN 语法包端到端（spec
 * 2026-12-21-e2e-real-resource-coverage §4.4，TSS-01..05）。
 *
 * 口径（任务简报 task-5-brief.md 定稿）：
 * - 真实源码来自 raw.githubusercontent.com 固定 tag/commit 文件；Node 侧经
 *   `realResources` helper 运行期按 URL 抓取（不提交任何二进制/源码夹具），
 *   经页面内 File + webkitRelativePath 注入本地 store 走完整高亮管线；
 * - 用到 `page.route` 的用例一律 `test.use({ serviceWorkers: 'block' })`（SW 拦截的
 *   请求不进页面路由栈）；真实资源用例仅 chromium project 执行（WTS-01 先例，避免
 *   双 project 重复抓取）；
 * - 网络不可达 / 上游限流（429/503）→ `test.skip(true, 原因)`；资源 404/布局漂移
 *   由用例断言红灯，不得被 skip 掩盖；
 * - CI e2e 构建盘面为 11 语集（javascript/typescript/bash/html/css/json/python/rust/
 *   java/yaml/ocaml），本地全量盘面 296 语；TSS-01/02 取 11 语集除 yaml 外的 10 语
 *   （yaml 排除：BUG-37 CI 敏感 fixme 先例，不在矩阵硬断）；TSS-03 的 go/c/cpp 按
 *   同源 manifest 有无条目决定跳过（本地有、CI 无）。
 *
 * 场景清单（本文件）：
 * - TSS-01 CI 11 语矩阵 A：rust / typescript / python / java / javascript 真实源码 →
 *   tree-sitter（ts-* > 0、hljs-* = 0、状态栏引擎/语言/行数、首行内容一致、无错误卡）
 * - TSS-02 CI 11 语矩阵 B：bash / html / css / json / ocaml 同断言（html 经状态栏
 *   「打开方式」显式切代码渲染器——默认 HTML 预览渲染器不暴露 code 引擎/元数据）
 * - TSS-03 本地扩展语言矩阵：go / c / cpp（按 manifest 有无条目；无 go 整例 skip）
 * - TSS-04 真实 CDN 语法包端到端：同源 manifest 删 java + custom CDN 指 p3 子包 →
 *   真实 p3 manifest 与 java.wasm 命中、tree-sitter 生效、无 hljs 兜底
 * - TSS-05 运行时 wasm 与上游一致：默认直链 200 + wasm 魔数；锁文件实装精确版本
 *   上游字节与仓内 runtime wasm（static 生成物或构建产物）sha256 相同
 */

/** 仓根（apps/web/e2e 上溯三级） */
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/** 运行时直链目录常量所在源文件（版本段） */
const RUNTIME_DIR_SOURCE = join(REPO_ROOT, 'packages/vviewer-markdown/src/highlightDefault.ts');

/** 运行时 wasm 文件名常量所在源文件（文件名段） */
const RUNTIME_FILE_SOURCE = join(REPO_ROOT, 'packages/vviewer-highlight/src/core-parse.ts');

/** 实装面（锁文件：解析后的确切版本） */
const LOCKFILE = join(REPO_ROOT, 'pnpm-lock.yaml');

/**
 * 仓内运行时 wasm 消费面候选（按序取第一个存在者）：
 * - `apps/web/static/web-tree-sitter.wasm` 是 gitignore 生成物（本地工作区拷贝产物，
 *   不在 git 跟踪面，CI e2e 分片盘面无此路径）；
 * - `apps/web/.svelte-kit/output/client/web-tree-sitter.wasm` 与
 *   `apps/web/build/web-tree-sitter.wasm` 是构建产物，CI 经 e2e-web-build /
 *   e2e-web-static artifact 下发，本地与 CI 均在场。
 */
const RUNTIME_WASM_CANDIDATES = [
  join(REPO_ROOT, 'apps/web/static/web-tree-sitter.wasm'),
  join(REPO_ROOT, 'apps/web/.svelte-kit/output/client/web-tree-sitter.wasm'),
  join(REPO_ROOT, 'apps/web/build/web-tree-sitter.wasm')
];

/** 读取仓内 runtime wasm 字节与命中的消费面路径（首存在候选；全缺即响亮失败）。 */
function readRuntimeWasm(): { path: string; bytes: Buffer } {
  for (const path of RUNTIME_WASM_CANDIDATES) {
    if (existsSync(path)) return { path, bytes: readFileSync(path) };
  }
  throw new Error(
    `未找到仓内 runtime wasm，候选路径均不存在：\n${RUNTIME_WASM_CANDIDATES.join('\n')}\n` +
      '（CI e2e 分片无 static 生成物路径，应由构建产物 .svelte-kit/output/client 或 build 提供）'
  );
}

/** 离线探测 URL（只判网络可达；任何 HTTP 响应即 true）。 */
const RAW_PROBE_URL = 'https://raw.githubusercontent.com/rust-lang/rust/1.80.0/library/core/src/option.rs';

/** 真实语法子包 CDN 基座（已发布 npm 包；java 所在包随拆包重分区变化，由用例运行时
 *  探测含 java.wasm 的子包）。子包数来源 = 包内 GRAMMAR_PACK_COUNT 常量（与发布链
 *  VV_NPM_PACKAGE_COUNT 同源），避免写死 6 在包数变化后探测失效。 */
const GRAMMAR_PACK_COUNT = (() => {
  try {
    const src = readFileSync(RUNTIME_DIR_SOURCE, 'utf8');
    const m = /export const GRAMMAR_PACK_COUNT = (\d+)/.exec(src);
    return m ? Math.max(1, Number(m[1])) : 6;
  } catch {
    return 6;
  }
})();
const GRAMMAR_PACKAGE_PREFIXES = Array.from(
  { length: GRAMMAR_PACK_COUNT },
  (_, i) => `https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p${i + 1}/grammars/`
);

/** wasm 文件魔数（\0asm 的十六进制） */
const WASM_MAGIC_HEX = '0061736d';

interface SourceCase {
  lang: string;
  name: string;
  url: string;
}

/** 真实源码表（pinned tag/commit，全部已实测 200） */
const CASE = {
  rust: {
    lang: 'rust',
    name: 'option.rs',
    url: 'https://raw.githubusercontent.com/rust-lang/rust/1.80.0/library/core/src/option.rs'
  },
  typescript: {
    lang: 'typescript',
    name: 'core.ts',
    url: 'https://raw.githubusercontent.com/microsoft/TypeScript/v5.5.4/src/compiler/core.ts'
  },
  python: {
    lang: 'python',
    name: 'decoder.py',
    url: 'https://raw.githubusercontent.com/python/cpython/v3.12.4/Lib/json/decoder.py'
  },
  java: {
    lang: 'java',
    name: 'List.java',
    url: 'https://raw.githubusercontent.com/openjdk/jdk/jdk-22%2B36/src/java.base/share/classes/java/util/List.java'
  },
  javascript: {
    lang: 'javascript',
    name: 'fs.js',
    url: 'https://raw.githubusercontent.com/nodejs/node/v22.0.0/lib/fs.js'
  },
  bash: {
    lang: 'bash',
    name: 'nvm.sh',
    url: 'https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/nvm.sh'
  },
  html: {
    lang: 'html',
    name: 'index.html',
    url: 'https://raw.githubusercontent.com/twbs/bootstrap/v5.3.3/site/content/docs/5.3/examples/carousel/index.html'
  },
  css: {
    lang: 'css',
    name: 'bootstrap.css',
    url: 'https://raw.githubusercontent.com/twbs/bootstrap/v5.3.3/dist/css/bootstrap.css'
  },
  json: {
    lang: 'json',
    name: 'package.json',
    url: 'https://raw.githubusercontent.com/microsoft/vscode/1.85.0/package.json'
  },
  ocaml: {
    lang: 'ocaml',
    name: 'list.ml',
    url: 'https://raw.githubusercontent.com/ocaml/ocaml/5.2.0/stdlib/list.ml'
  },
  go: {
    lang: 'go',
    name: 'print.go',
    url: 'https://raw.githubusercontent.com/golang/go/go1.22.5/src/fmt/print.go'
  },
  c: {
    lang: 'c',
    name: 'fork.c',
    url: 'https://raw.githubusercontent.com/torvalds/linux/v6.10/kernel/fork.c'
  },
  cpp: {
    lang: 'cpp',
    name: 'ParseExpr.cpp',
    url: 'https://raw.githubusercontent.com/llvm/llvm-project/llvmorg-18.1.8/clang/lib/Parse/ParseExpr.cpp'
  }
} as const satisfies Record<string, SourceCase>;

/** TSS-01：CI 11 语矩阵 A（yaml 排除：BUG-37 CI 敏感 fixme 先例） */
const MATRIX_A: readonly SourceCase[] = [
  CASE.rust,
  CASE.typescript,
  CASE.python,
  CASE.java,
  CASE.javascript
];

/** TSS-02：CI 11 语矩阵 B（html 专属 HTML 预览渲染器，测试内经打开方式切代码渲染器） */
const MATRIX_B: readonly SourceCase[] = [
  CASE.bash,
  CASE.html,
  CASE.css,
  CASE.json,
  CASE.ocaml
];

/** TSS-03：本地扩展语言矩阵（CI 11 语集无 go/c/cpp，按 manifest 有无条目跳过） */
const EXTENDED: readonly SourceCase[] = [CASE.go, CASE.c, CASE.cpp];

/** 真实资源用例仅 chromium project 执行（与视口无关；避免双 project 重复抓取，WTS-01 先例）。 */
function skipNonChromium(testInfo: TestInfo): void {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    '真实 tree-sitter 资源用例仅 chromium project 执行（与视口无关，避免双 project 重复抓取）'
  );
}

/** 离线探测：网络不可达 → skip（探针只判可达，404/布局漂移仍由后续断言判红）。 */
async function expectOnline(probeUrl: string, label: string): Promise<void> {
  if (!(await realReachable(probeUrl, 10_000))) {
    test.skip(true, `离线：${label} 不可达（探测 ${probeUrl}）`);
  }
}

/**
 * 抓取真实资源并断言 200：网络异常 → skip；429/503（上游限流/暂不可用）→ skip
 * （WTS-01 先例）；其余非 200（含 404）就地断言失败，不被 skip 掩盖。
 */
async function fetchRealOrSkip(
  url: string,
  what: string,
  timeoutMs?: number,
  allowStatuses: readonly number[] = []
): Promise<RealResponse> {
  let res: RealResponse | undefined;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      res = await fetchReal(url, timeoutMs === undefined ? undefined : { timeoutMs });
      lastErr = undefined;
      if (res.status !== 429 && res.status !== 503) break;
    } catch (err) {
      lastErr = err;
      res = undefined;
    }
    if (attempt === 1) {
      // 上游瞬时限流/网络抖动：仅清除该 URL 的缓存条目重试一次（不丢其它 URL 的预热带，
      // 如 TSS-04 的 p3 manifest/java.wasm 预热缓存），避免一次性抖动变成整例 skip
      clearRealCache(url);
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
  }
  if (res === undefined) {
    const reason = `离线：${what} 抓取失败（${url}）：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`;
    test.skip(true, reason);
    throw lastErr instanceof Error ? lastErr : new Error(reason);
  }
  if (res.status === 429 || res.status === 503) {
    const reason = `${what} 上游限流/暂不可用（HTTP ${res.status}）：${url}`;
    test.skip(true, reason);
    throw new Error(reason);
  }
  if (!allowStatuses.includes(res.status)) {
    expect(res.status, `${what} 应返回 HTTP 200（${url}）`).toBe(200);
  }
  return res;
}

/** 行数口径镜像 buildLineIndex（尾 \n 不产虚行：'a\nb\n' → 2 行、'' → 0 行）。 */
function sourceLineCount(text: string): number {
  if (text === '') return 0;
  const lines = text.split('\n');
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}

interface DecodedSource extends SourceCase {
  text: string;
  lineCount: number;
}

/** 抓取并解码一组真实源码（非空 + 200 断言；任何资源漂移在此红灯）。 */
async function fetchSources(cases: readonly SourceCase[]): Promise<DecodedSource[]> {
  const out: DecodedSource[] = [];
  for (const c of cases) {
    const res = await fetchRealOrSkip(c.url, `${c.lang} 真实源码`);
    const text = res.body.toString('utf8');
    expect(text.length, `${c.lang} 真实源码不得为空（${c.url}）`).toBeGreaterThan(0);
    out.push({ ...c, text, lineCount: sourceLineCount(text) });
  }
  return out;
}

/** 正则转义（文件名进精确名正则）。 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 首页导航 + 注入钩子就绪（__vvOpenDirImpl 由 openFlow 模块级安装）。 */
async function gotoApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
}

interface TextFileSpec {
  name: string;
  content: string;
  type?: string;
}

/**
 * 目录注入（附录惯例：File + webkitRelativePath 经 __vvOpenDirImpl 注入本地 store；
 * 文本经 base64 桥接，与 b-real-fonts 注入通道同构）——不附带 goto，供 TSS-04 在
 * 设置应用后复用同一页面，避免二次导航重置会话状态。
 */
async function injectDir(page: Page, files: TextFileSpec[]): Promise<void> {
  await page.waitForFunction(
    () => typeof (window as unknown as { __vvOpenDirImpl?: unknown }).__vvOpenDirImpl === 'function'
  );
  const payloads = files.map((f) => ({
    name: f.name,
    type: f.type ?? 'text/plain',
    b64: Buffer.from(f.content, 'utf-8').toString('base64')
  }));
  await page.evaluate((ps) => {
    const list = ps.map(({ name, type, b64 }) => {
      const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type });
      Object.defineProperty(f, 'webkitRelativePath', { value: `tss/${name}` });
      return f;
    });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(list);
  }, payloads);
}

/** 树行精确名点击打开文件。 */
async function openFile(page: Page, name: string): Promise<void> {
  await page
    .locator('.vv-tree-row')
    .filter({ hasText: new RegExp(`^\\s*${escapeRe(name)}\\s*$`) })
    .click();
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible();
}

/**
 * 等待当前文件首行渲染且内容与真实源一致（同时防「上一文件 DOM 尚未替换」假绿：
 * 只认 gutter=1 且行体逐字符等于当前源首行）。行体尾部 \r 归一（CRLF 源如
 * TypeScript core.ts）。
 */
async function expectFirstLine(page: Page, text: string): Promise<void> {
  const firstLine = (text.split('\n')[0] ?? '').replace(/\r$/, '');
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const row = document.querySelector('.vv-code-pre .vv-code-line');
          if (!(row instanceof HTMLElement)) return null;
          const gutter = row.querySelector('.vv-code-gutter')?.textContent ?? '';
          const body = (row.querySelector('.vv-code-body')?.textContent ?? '').replace(/\r$/, '');
          return { gutter, body };
        }),
      { timeout: 30_000, message: `等待首行渲染（${firstLine.slice(0, 48)}）` }
    )
    .toEqual({ gutter: '1', body: firstLine });
}

/**
 * .html 默认由 HTML 预览渲染器承接（渲染/源码双视图），外层实例只暴露 markdown
 * 语义的「渲染: 本地」，不暴露 code 引擎与语言/行数元数据。经状态栏「打开方式」
 * 显式切「代码/文本」渲染器（openWithOf 恒在兜底候选），使 html 与其余语言走同一
 * 套 tree-sitter / 状态栏 / 首行 / 行数断言。
 */
async function switchHtmlToCodeRenderer(page: Page): Promise<void> {
  const openwith = page.locator('.vv-status-openwith');
  await expect(openwith).toBeVisible({ timeout: 20_000 });
  await openwith.click();
  const picker = page.locator('.vv-status-picker');
  await expect(picker).toBeVisible();
  await picker.getByRole('menuitem', { name: '代码/文本' }).click();
  await expect(picker).toHaveCount(0);
  await expect(openwith).toContainText('代码/文本');
}

/** 打开一个真实源码文件；html 先切到代码渲染器。 */
async function openSource(page: Page, item: DecodedSource): Promise<void> {
  await openFile(page, item.name);
  if (item.lang === 'html') await switchHtmlToCodeRenderer(page);
}

/** 逐语言 tree-sitter 冒烟断言（矩阵 A/B、本地扩展语言、CDN 包共用）。 */
async function expectTreeSitter(page: Page, item: DecodedSource): Promise<void> {
  // 先锚首行内容（当前文件真正上屏）再断引擎产物，杜绝上一文件 DOM 残留的假绿
  await expectFirstLine(page, item.text);
  await expect(page.locator('.vv-code-pre span[class^="ts-"]').first()).toBeVisible({
    timeout: 30_000
  });
  const statusbar = page.locator('.vv-statusbar');
  await expect(statusbar).toContainText('高亮: tree-sitter', { timeout: 20_000 });
  await expect(statusbar).not.toContainText('高亮: hljs 兜底');
  await expect(statusbar).toContainText(`语言: ${item.lang}`, { timeout: 20_000 });
  await expect(statusbar).toContainText(`行: ${item.lineCount}`, { timeout: 20_000 });
  await expect(page.locator('.vv-code-pre span[class^="hljs-"]')).toHaveCount(0);
  await expect(page.locator('.vv-code-pre .vv-code-line').first()).toBeVisible({ timeout: 20_000 });
  expect(
    await page.locator('.vv-code-pre .vv-code-line').count(),
    `${item.lang} 渲染行数应大于 0`
  ).toBeGreaterThan(0);
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
}

test.describe('b-real-tree-sitter 真实源码冒烟与真实 CDN 语法包（TSS-01..05）', () => {
  // SW 屏蔽：PWA SW 对 /grammars/*.wasm 等注册 CacheFirst，page.route 拦不到经 SW
  // 的请求；屏蔽求确定性（b-grammar-layers / WTS-04 同口径）。
  test.use({ serviceWorkers: 'block' });

  test('TSS-01 CI 11 语矩阵 A：rust/typescript/python/java/javascript 真实源码走 tree-sitter 高亮', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(240_000);
    await expectOnline(RAW_PROBE_URL, 'raw.githubusercontent.com');

    const sources = await fetchSources(MATRIX_A);
    await gotoApp(page);
    await injectDir(
      page,
      sources.map((s) => ({ name: s.name, content: s.text }))
    );
    for (const item of sources) {
      await openSource(page, item);
      await expectTreeSitter(page, item);
    }
  });

  test('TSS-02 CI 11 语矩阵 B：bash/html/css/json/ocaml 真实源码走 tree-sitter 高亮', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(240_000);
    await expectOnline(RAW_PROBE_URL, 'raw.githubusercontent.com');

    const sources = await fetchSources(MATRIX_B);
    await gotoApp(page);
    await injectDir(
      page,
      sources.map((s) => ({ name: s.name, content: s.text }))
    );
    for (const item of sources) {
      await openSource(page, item);
      await expectTreeSitter(page, item);
    }
  });

  test('TSS-03 本地扩展语言矩阵：go/c/cpp 按 manifest 条目存在时走 tree-sitter 高亮（CI 无 go 则整例跳过）', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(180_000);
    await gotoApp(page);

    const manifestRes = await page.request.get('/grammars/manifest.json');
    expect(manifestRes.ok(), '同源 /grammars/manifest.json 应返回 200').toBeTruthy();
    const manifest = (await manifestRes.json()) as { grammars?: Record<string, unknown> };
    const table = manifest.grammars ?? {};
    if (table.go === undefined) {
      test.skip(true, '当前盘面 manifest 无 go grammar（CI 11 语集）→ 本地扩展语言矩阵整例跳过');
    }
    const available = EXTENDED.filter((c) => table[c.lang] !== undefined);
    await expectOnline(RAW_PROBE_URL, 'raw.githubusercontent.com');

    const sources = await fetchSources(available);
    await injectDir(
      page,
      sources.map((s) => ({ name: s.name, content: s.text }))
    );
    for (const item of sources) {
      await openSource(page, item);
      await expectTreeSitter(page, item);
    }
  });

  test('TSS-04 真实 CDN 语法包端到端：同源删 java + custom CDN 指真实含 java 子包 → 真实子包 manifest 与 java.wasm 命中、tree-sitter 生效', async ({
    page
  }, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(180_000);
    await expectOnline(RAW_PROBE_URL, 'raw.githubusercontent.com');

    // 真实语法子包探测（不可达/限流 skip；404/全包均无 java 条目由断言红灯）：
    // p1..p6 拆包重分区后 java 所在包会漂移（0.1.5 起在 p2），运行时找含 java.wasm 的包
    let pkgPrefix = '';
    let pkgManifestUrl = '';
    for (const prefix of GRAMMAR_PACKAGE_PREFIXES) {
      const manifestUrl = `${prefix}manifest.json`;
      const res = await fetchRealOrSkip(
        manifestUrl,
        `CDN 语法子包 manifest（${prefix}）`,
        undefined,
        [404]
      );
      // 子包数取声明值（可能大于当前已上线包数）：单包 404 视为无该包继续探测
      if (res.status === 404) continue;
      const manifest = JSON.parse(res.body.toString('utf8')) as {
        grammars?: Record<string, { file?: string }>;
      };
      if (manifest.grammars?.java?.file === 'java.wasm') {
        pkgPrefix = prefix;
        pkgManifestUrl = manifestUrl;
        break;
      }
    }
    expect(
      pkgPrefix,
      `p1..p${GRAMMAR_PACK_COUNT} 真实语法子包中应有恰含 java.wasm 的发布包`
    ).not.toBe('');
    const pkgJavaWasmUrl = `${pkgPrefix}java.wasm`;
    const pkgJavaWasm = await fetchRealOrSkip(pkgJavaWasmUrl, `CDN java.wasm（${pkgPrefix}）`);
    expect(pkgJavaWasm.body.length, '子包 java.wasm 不得为空').toBeGreaterThan(0);
    expect(pkgJavaWasm.body.subarray(0, 4).toString('hex'), '子包 java.wasm 应为 wasm 字节').toBe(
      WASM_MAGIC_HEX
    );
    const [javaSource] = await fetchSources([CASE.java]);
    if (!javaSource) throw new Error('未能取得 TSS-04 的 Java 真实源码（fetchSources 返回空）');

    // 同源 manifest 删去 java（page.request 不经 page.route，拿到真实同源清单）
    const manifestRes = await page.request.get('/grammars/manifest.json');
    expect(manifestRes.ok(), '同源 /grammars/manifest.json 应返回 200').toBeTruthy();
    const localManifest = (await manifestRes.json()) as { grammars: Record<string, unknown> };
    expect(
      localManifest.grammars.java,
      '同源 manifest 应含 java 条目（删前确认，防清单形态变化导致静默 no-op）'
    ).toBeDefined();
    delete localManifest.grammars.java;
    expect(localManifest.grammars.java, '同源 manifest 的 java 条目应已删除').toBeUndefined();

    // 路由注册须先于 page.goto：真实子包 CDN 走 helper 真实字节；同源 manifest 按谓词只拦
    // 本机 4173 端口的 /grammars/manifest.json（不误伤 CDN manifest）
    const hits = await routeRealPrefix(page, pkgPrefix);
    await page.route(
      (url) => url.pathname === '/grammars/manifest.json' && url.port === '4173',
      (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(localManifest)
        })
    );

    await gotoApp(page);
    await setGrammarCdnCustom(page, pkgPrefix);
    await injectDir(page, [{ name: javaSource.name, content: javaSource.text }]);
    await openSource(page, javaSource);
    await expectTreeSitter(page, javaSource);

    // 因果确证：真实子包 CDN 的 manifest 与 java.wasm 均被浏览器实际请求
    expect(hits.hits, '浏览器应经真实子包 CDN 拉取 manifest.json').toContain(pkgManifestUrl);
    expect(hits.hits, 'java.wasm 应命中真实子包 CDN').toContain(pkgJavaWasmUrl);
  });

  test('TSS-05 运行时 wasm 与上游一致：默认直链 200+魔数，锁文件实装精确版本字节 sha256 与仓内 runtime 相同', async ({}, testInfo) => {
    skipNonChromium(testInfo);
    test.setTimeout(90_000);

    // 被测常量（与 WTS-01 同法：读源码文本 + 正则，零依赖零构建）
    const dirSrc = readFileSync(RUNTIME_DIR_SOURCE, 'utf-8');
    const dirMatch = /DEFAULT_RUNTIME_DIR\s*=\s*(['"`])([^'"`]+)\1/.exec(dirSrc);
    const runtimeDir = dirMatch?.[2];
    if (!runtimeDir) throw new Error(`未在 ${RUNTIME_DIR_SOURCE} 找到 DEFAULT_RUNTIME_DIR 常量`);
    const fileSrc = readFileSync(RUNTIME_FILE_SOURCE, 'utf-8');
    const fileMatch = /RUNTIME_WASM_FILE\s*=\s*(['"`])([^'"`]+)\1/.exec(fileSrc);
    const wasmFile = fileMatch?.[2];
    if (!wasmFile) throw new Error(`未在 ${RUNTIME_FILE_SOURCE} 找到 RUNTIME_WASM_FILE 常量`);
    const runtimeUrl = `${runtimeDir}${wasmFile}`;

    // 实装精确版本（与 WTS-01 同法：pnpm-lock importers → packages/vviewer-highlight → web-tree-sitter → version）
    const lock = readFileSync(LOCKFILE, 'utf-8');
    const importer = /^ {2}packages\/vviewer-highlight:\n((?: {4,}.*\n)*)/m.exec(lock);
    const dep = importer?.[1]
      ? / {6}web-tree-sitter:\n {8}specifier: \S+\n {8}version: (\S+)/.exec(importer[1])
      : null;
    const installed = dep?.[1];
    if (!installed) {
      throw new Error(
        `未能在 ${LOCKFILE} 解析 packages/vviewer-highlight 实装的 web-tree-sitter 精确版本`
      );
    }
    expect(installed, '锁文件实装版本应为完整语义化版本').toMatch(/^\d+\.\d+\.\d+$/);

    // 默认直链（版本段 @<major.minor>）：真网 200 + wasm 魔数（防 200 text/html 兜底页）
    await expectOnline(runtimeUrl, 'jsdelivr 运行时直链');
    const defaultRes = await fetchRealOrSkip(runtimeUrl, '默认运行时直链');
    expect(defaultRes.body.length, '默认直链运行时 wasm 不得为空').toBeGreaterThan(0);
    expect(
      defaultRes.body.subarray(0, 4).toString('hex'),
      `默认直链响应体应为 wasm 魔数 ${WASM_MAGIC_HEX}（${runtimeUrl}）`
    ).toBe(WASM_MAGIC_HEX);

    // 精确版本上游字节 vs 仓内 runtime wasm（精确对拍避免上游补丁漂移假红；候选消费面
    // 见 RUNTIME_WASM_CANDIDATES：本地 static 可读，CI 无该生成物时回落构建产物）
    const exactUrl = `https://cdn.jsdelivr.net/npm/web-tree-sitter@${installed}/${wasmFile}`;
    const exactRes = await fetchRealOrSkip(exactUrl, `web-tree-sitter@${installed} 运行时 wasm`);
    expect(
      exactRes.body.subarray(0, 4).toString('hex'),
      `精确版本上游响应体应为 wasm 魔数 ${WASM_MAGIC_HEX}（${exactUrl}）`
    ).toBe(WASM_MAGIC_HEX);

    const localRuntime = readRuntimeWasm();
    expect(
      localRuntime.bytes.length,
      `仓内 runtime wasm 不得为空（${localRuntime.path}）`
    ).toBeGreaterThan(0);
    expect(
      localRuntime.bytes.subarray(0, 4).toString('hex'),
      `仓内 runtime 应为 wasm 字节（${localRuntime.path}）`
    ).toBe(WASM_MAGIC_HEX);
    const sha256 = (buf: Uint8Array): string => createHash('sha256').update(buf).digest('hex');
    expect(
      sha256(exactRes.body),
      `仓内 runtime wasm（${localRuntime.path}）应与上游 web-tree-sitter@${installed} 字节一致`
    ).toBe(sha256(localRuntime.bytes));
  });
});
