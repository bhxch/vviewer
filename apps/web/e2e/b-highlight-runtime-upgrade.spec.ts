import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * b-highlight-runtime-upgrade —— 围栏高亮运行时（web-tree-sitter）直链一致性用例。
 *
 * 观测对象：默认围栏高亮所用运行时 CDN 直链的**版本段**与**文件名段**，必须与仓库
 * 实装的 web-tree-sitter 版本同版本线。
 *
 * 直链由两处常量拼成（两处都要校准——只校一处即漏掉另一半的脱钩面）：
 * - 目录常量 DEFAULT_RUNTIME_DIR（packages/vviewer-markdown/src/highlightDefault.ts）：
 *   形如 https://cdn.jsdelivr.net/npm/<包名>@<版本段>/ ——**版本段**在此。
 * - 文件名常量 RUNTIME_WASM_FILE（packages/vviewer-highlight/src/core-parse.ts）：
 *   形如 web-tree-sitter.wasm ——**文件名段**在此（Parser.init 经 locateFile 于
 *   runtimeDir 下取用该名）。
 *
 * 风险背景：0.25 → 0.27 那次更名（运行时文件 tree-sitter.wasm → web-tree-sitter.wasm）
 * 是「版本段与文件名脱钩 → 静默降级 hljs」的原型——直链一旦 404，引擎初始化抛错，
 * createEngine 外层 catch 吞掉并回 null，围栏高亮静默降级 hljs，仓内无人察觉
 * （降级链语义见 docs/e2e/code-highlight-degrade.md §7）。既有 e2e 的真网锚只覆盖
 * grammar / 引擎 / foreign 资产，不含运行时自身。
 *
 * 读法（三面同源、防自证——三面各自独立取数，不得互相推导）：
 * - 被测常量：读上述两处**源码文本**取字面量（**不 import 这些模块**——它们经
 *   @bhxch/vviewer-highlight 拖起 web-tree-sitter 原生运行时，Node 侧 import 会引入
 *   构建产物依赖；读源码文本零依赖零构建）。
 * - 声明面（版本范围）：packages/vviewer-highlight/package.json 的
 *   dependencies['web-tree-sitter']（当前形如 ~0.27.2）。
 * - 实装面（确切版本）：pnpm-lock.yaml 的 importers 段 packages/vviewer-highlight →
 *   web-tree-sitter → version（当前 0.27.2）；取不到时回退 packages 段的
 *   web-tree-sitter@版本 解析条目。
 *
 * 断言分层：
 * - 本地段（纯本地、零外网、恒绿）：直链可解析出「包名 / 版本段 / 文件名」三段，
 *   版本段与文件名两段非空；版本段与实装版本同版本线（major.minor 一致、实装版本落在
 *   版本段区间内、声明范围与实装版本不漂移）；文件名段 == 更名后的新名，且与版本段
 *   所属版本线的文件名规则相符（0.25 线旧名 tree-sitter.wasm，0.26+ 线新名
 *   web-tree-sitter.wasm——两名互不兼容且无别名）。
 * - 真网段（可 skip，不判红）：配对 URL 必须命中 200 且响应体带 wasm 魔数（防 200
 *   text/html 兜底页）；版本段换成不存在的版本、以及换成真实存在但文件名不配套的旧
 *   版本线，同形 URL 都必须 404（跨版错配证伪）。真网不可达 / CDN 限流（429、503）
 *   → skip 并注明原因，不得因真网抖动判红。
 */

/** 仓根（apps/web/e2e 上溯三级） */
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/** 直链目录常量所在源文件（版本段） */
const RUNTIME_DIR_SOURCE = join(
  REPO_ROOT,
  'packages/vviewer-markdown/src/highlightDefault.ts'
);

/** 运行时 wasm 文件名常量所在源文件（文件名段） */
const RUNTIME_FILE_SOURCE = join(REPO_ROOT, 'packages/vviewer-highlight/src/core-parse.ts');

/** web-tree-sitter 依赖声明面（包清单） */
const HIGHLIGHT_PKG = join(REPO_ROOT, 'packages/vviewer-highlight/package.json');

/** 实装面（锁文件：解析后的确切版本） */
const LOCKFILE = join(REPO_ROOT, 'pnpm-lock.yaml');

/** 运行时包名（直链 URL 的包名段） */
const RUNTIME_PKG_NAME = 'web-tree-sitter';

/** 更名后的运行时文件名（0.26+ 线；0.25 线为 tree-sitter.wasm） */
const RUNTIME_WASM_NAME = 'web-tree-sitter.wasm';

/** 旧版运行时文件名（0.25 线）——跨版错配证伪的对照名 */
const LEGACY_RUNTIME_WASM_NAME = 'tree-sitter.wasm';

/** 旧版本线（该线的运行时文件名为旧名，与新名互不兼容且无别名） */
const LEGACY_VERSION_LINE = '0.25';

/** wasm 文件魔数（\0asm 的十六进制）——真网段防「200 text/html 兜底页」 */
const WASM_MAGIC_HEX = '0061736d';

/** 跨版错配证伪用的不存在版本段（真网必 404） */
const BOGUS_VERSION = '0.0.0-wts01-missing';

/** 直链 URL 形态：https://cdn.jsdelivr.net/npm/<包名>@<版本段>/<文件名> */
const CDN_URL_RE = /^https:\/\/cdn\.jsdelivr\.net\/npm\/([^@/]+)@([^/]+)\/(.+)$/;

interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

/** 版本段（允许 partial：'0.27' → major 0 / minor 27 / patch null） */
interface VersionSegment {
  major: number;
  minor: number;
  patch: number | null;
}

/** 完整版本号解析：'0.27.2' → {0,27,2}；非完整版本号返回 null */
function parseSemVer(text: string): SemVer | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(text.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/** 版本段解析（partial 允许）：'0.27' / '0.27.2' → VersionSegment；非法形态返回 null */
function parseVersionSegment(text: string): VersionSegment | null {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: m[3] === undefined ? null : Number(m[3])
  };
}

/** 版本比较：a < b → 负数，a == b → 0，a > b → 正数 */
function compareSemVer(a: SemVer, b: SemVer): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/**
 * 简化 semver 范围判定——只覆盖本仓实际出现的形态（^ ~ >= > <= < = 与 partial 版本：
 * '~0.27.2' / '^0.27.2' / '0.27.2' / '0.27' / '>=0.27.0'）。不支持的形态**抛错**
 * （响亮失败，逼着补判定而不是静默放行）。
 *
 * partial 语义按 npm：'0.27' ≡ '>=0.27.0 <0.28.0'；'0' ≡ '>=0.0.0 <1.0.0'。
 */
function satisfies(version: SemVer, range: string): boolean {
  const m = /^(\^|~|>=|<=|>|<|=)?\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(range.trim());
  if (!m) throw new Error(`unsupported semver range: ${range}`);
  const op = m[1] ?? '';
  const major = Number(m[2]);
  const minor = m[3] === undefined ? undefined : Number(m[3]);
  const patch = m[4] === undefined ? undefined : Number(m[4]);
  const base: SemVer = { major, minor: minor ?? 0, patch: patch ?? 0 };

  if (op === '<=') return compareSemVer(version, base) <= 0;
  if (op === '<') return compareSemVer(version, base) < 0;
  if (op === '>') return compareSemVer(version, base) > 0;
  if (op === '>=') return compareSemVer(version, base) >= 0;

  // 区间形态（'' / '=' / '~' / '^'）：下界含、上界不含
  let upper: SemVer | null;
  if (op === '' || op === '=') {
    if (minor === undefined) upper = { major: major + 1, minor: 0, patch: 0 };
    else if (patch === undefined) upper = { major, minor: minor + 1, patch: 0 };
    else upper = null; // 精确版本：下界即等值
  } else if (op === '~') {
    upper =
      minor === undefined
        ? { major: major + 1, minor: 0, patch: 0 }
        : { major, minor: minor + 1, patch: 0 };
  } else {
    // '^'
    if (major > 0) upper = { major: major + 1, minor: 0, patch: 0 };
    else if (minor === undefined) upper = { major: 1, minor: 0, patch: 0 };
    else upper = { major, minor: minor + 1, patch: 0 };
  }

  if (compareSemVer(version, base) < 0) return false;
  if (upper && compareSemVer(version, upper) >= 0) return false;
  return true;
}

/** 直链目录常量（源码文本读法，零依赖零构建） */
function readRuntimeDir(): string {
  const src = readFileSync(RUNTIME_DIR_SOURCE, 'utf-8');
  const m = /DEFAULT_RUNTIME_DIR\s*=\s*(['"`])([^'"`]+)\1/.exec(src);
  const value = m?.[2];
  if (!value) throw new Error(`未在 ${RUNTIME_DIR_SOURCE} 找到 DEFAULT_RUNTIME_DIR 常量`);
  return value;
}

/** 运行时 wasm 文件名常量（源码文本读法，零依赖零构建） */
function readRuntimeWasmFile(): string {
  const src = readFileSync(RUNTIME_FILE_SOURCE, 'utf-8');
  const m = /RUNTIME_WASM_FILE\s*=\s*(['"`])([^'"`]+)\1/.exec(src);
  const value = m?.[2];
  if (!value) throw new Error(`未在 ${RUNTIME_FILE_SOURCE} 找到 RUNTIME_WASM_FILE 常量`);
  return value;
}

/** 声明版本范围（包清单面）：dependencies['web-tree-sitter'] */
function readDeclaredRange(): string {
  const pkg = JSON.parse(readFileSync(HIGHLIGHT_PKG, 'utf-8')) as {
    dependencies?: Record<string, string>;
  };
  const range = pkg.dependencies?.[RUNTIME_PKG_NAME];
  if (!range) throw new Error(`${HIGHLIGHT_PKG} 未声明 ${RUNTIME_PKG_NAME} 依赖`);
  return range;
}

/**
 * 实装版本（锁文件面）：importers 段 packages/vviewer-highlight → web-tree-sitter →
 * version；取不到时回退 packages 段的 web-tree-sitter@版本 解析条目。
 */
function readInstalledVersion(): string {
  const lock = readFileSync(LOCKFILE, 'utf-8');
  const importer = /^ {2}packages\/vviewer-highlight:\n((?: {4,}.*\n)*)/m.exec(lock);
  const dep = importer?.[1]
    ? / {6}web-tree-sitter:\n {8}specifier: \S+\n {8}version: (\S+)/.exec(importer[1])
    : null;
  if (dep?.[1]) return dep[1];
  const resolution = /^ {2}web-tree-sitter@(\d+\.\d+\.\d+[^:\s]*):$/m.exec(lock);
  if (resolution?.[1]) return resolution[1];
  throw new Error(`未能在 ${LOCKFILE} 解析实装 ${RUNTIME_PKG_NAME} 版本`);
}

/**
 * 版本线 → 该线运行时文件名的规则（0.25 线旧名 tree-sitter.wasm；0.26+ 线新名
 * web-tree-sitter.wasm）。真网实测：0.25/0.25.10 的 web-tree-sitter.wasm 恒 404，
 * 0.26/0.27/0.27.2 的 tree-sitter.wasm 恒 404——两套命名互不兼容且无别名。
 */
function expectedWasmName(versionLine: string): string {
  return versionLine === LEGACY_VERSION_LINE
    ? LEGACY_RUNTIME_WASM_NAME
    : RUNTIME_WASM_NAME;
}

interface ProbeOk {
  ok: true;
  status: number;
  headHex: string;
}

interface ProbeErr {
  ok: false;
  error: string;
}

type ProbeResult = ProbeOk | ProbeErr;

/**
 * 真网探测（Node 侧 request fixture——不经 page.evaluate、不受页面 route/SW 影响）。
 * 网络层异常（DNS/超时/代理拒绝）归为不可达（ok:false）→ 上层 skip，不判红。
 */
async function probe(request: APIRequestContext, url: string): Promise<ProbeResult> {
  try {
    const res = await request.get(url, {
      timeout: 20_000,
      maxRedirects: 3,
      failOnStatusCode: false
    });
    const body = await res.body();
    return { ok: true, status: res.status(), headHex: body.subarray(0, 4).toString('hex') };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 真网段结论：skip 原因非空即跳过（网络不可达 / CDN 限流），其余情形断言已就地执行 */
interface NetOutcome {
  skip: string | null;
}

/**
 * 真网段：配对 URL 必须命中且是 wasm 字节；版本段被换掉后同形 URL 必须 404。
 * 真网不可达 / CDN 限流 → 返回 skip 原因（不判红）；可达但形态不对 → 就地断言失败。
 */
async function checkRuntimeOverNetwork(
  request: APIRequestContext,
  realUrl: string,
  mismatchUrls: { label: string; url: string }[]
): Promise<NetOutcome> {
  const real = await probe(request, realUrl);
  if (!real.ok) {
    return {
      skip: `真网不可达（${realUrl} 请求异常：${real.error}）——WTS-01 真网段跳过；本地段恒绿`
    };
  }
  if (real.status === 429 || real.status === 503) {
    return { skip: `jsdelivr 限流/暂不可用（HTTP ${real.status}）——WTS-01 真网段跳过` };
  }
  // 正向（防空断言的对照面）：配对 URL 真网命中，且响应体是 wasm 字节（防 200 text/html 兜底页）
  expect(real.status, `配对直链必须命中（200）：${realUrl}`).toBe(200);
  expect(real.headHex, `配对直链的响应体应是 wasm（魔数 ${WASM_MAGIC_HEX}）：${realUrl}`).toBe(
    WASM_MAGIC_HEX
  );

  // 跨版错配证伪：版本段被换掉后，同形 URL 必 404
  for (const { label, url } of mismatchUrls) {
    const mismatch = await probe(request, url);
    if (!mismatch.ok) {
      return {
        skip: `真网中途不可达（${url} 请求异常：${mismatch.error}）——WTS-01 真网段跳过`
      };
    }
    expect(mismatch.status, `${label} 必须 404：${url}`).toBe(404);
  }
  return { skip: null };
}

test.describe('b-highlight-runtime-upgrade 运行时直链版本一致性', () => {
  test('WTS-01：默认围栏高亮的 CDN 直链版本段与实装 web-tree-sitter 版本一致（跨版错配必 404）', async ({
    request
  }, testInfo) => {
    // 与视口无关的纯链路用例（桌面基准 only——避免真网请求在双 project 重复打，
    // 口径同 b-diagram-file-2「图表引擎渲染面与视口无关」）
    testInfo.skip(
      testInfo.project.name !== 'chromium',
      '与视口无关的纯链路用例：仅 chromium project 执行（真网请求不重复打）'
    );
    test.setTimeout(60_000);

    // ---------- 段一：本地段（纯本地、零外网、恒绿） ----------

    // ① 正向基线（防空断言的对照面）：直链由目录常量与文件名常量拼成，可解析出
    //    「包名 / 版本段 / 文件名」三段，且版本段与文件名两段非空。
    const runtimeDir = readRuntimeDir();
    const runtimeWasmFile = readRuntimeWasmFile();
    expect(runtimeDir.endsWith('/'), '直链目录常量应以 / 结尾（目录形态）').toBe(true);
    expect(runtimeWasmFile.length, '运行时文件名常量不得为空').toBeGreaterThan(0);

    const runtimeUrl = `${runtimeDir}${runtimeWasmFile}`;
    const parsed = CDN_URL_RE.exec(runtimeUrl);
    expect(
      parsed,
      `直链应形如 https://cdn.jsdelivr.net/npm/<包名>@<版本段>/<文件名>，实得 ${runtimeUrl}`
    ).not.toBeNull();
    const [, pkgName = '', versionSegmentText = '', fileName = ''] = parsed ?? [];
    expect(versionSegmentText.length, '直链的版本段不得为空').toBeGreaterThan(0);
    expect(fileName.length, '直链的文件名段不得为空').toBeGreaterThan(0);
    expect(pkgName, '直链的包名段应为 web-tree-sitter').toBe(RUNTIME_PKG_NAME);
    expect(versionSegmentText, '直链的版本段应为版本号形态（数字.数字[.数字]）').toMatch(
      /^\d+\.\d+(\.\d+)?$/
    );

    const segment = parseVersionSegment(versionSegmentText);
    expect(segment, `版本段应可解析：${versionSegmentText}`).not.toBeNull();

    // 三面取数：声明面（包清单）、实装面（锁文件）、被测常量（直链）
    const declared = readDeclaredRange();
    const installed = readInstalledVersion();
    const installedVer = parseSemVer(installed);
    expect(installedVer, `实装版本应为完整版本号，实得 ${installed}`).not.toBeNull();
    const installedFull = installedVer as SemVer;

    // ② 声明面与实装面不得漂移（包清单 ~0.27.2 ↔ 锁文件 0.27.2）
    expect(
      satisfies(installedFull, declared),
      `实装版本 ${installed} 应落在声明范围 ${declared} 内（清单与锁文件不得漂移）`
    ).toBe(true);

    // ③ 核心断言（纯本地、零外网）：直链版本段 == 实装版本（同版本线）。
    //    同版本线的判据：major.minor 一致，且实装版本落在版本段区间内
    //    （partial 版本段如 '0.27' 记为 >=0.27.0 <0.28.0；钉死 patch 的版本段
    //    则要求 patch 也一致）。
    expect(
      segment?.major,
      `直链版本段的主版本号须与实装版本 ${installed} 一致（跨版本线即静默降级 hljs）`
    ).toBe(installedFull.major);
    expect(
      segment?.minor,
      `直链版本段的次版本号须与实装版本 ${installed} 一致（跨版本线即静默降级 hljs）`
    ).toBe(installedFull.minor);
    expect(
      satisfies(installedFull, versionSegmentText),
      `实装版本 ${installed} 应落在直链版本段 ${versionSegmentText} 的区间内`
    ).toBe(true);
    if (segment?.patch !== null && segment?.patch !== undefined) {
      expect(segment.patch, `直链版本段钉死了 patch，须与实装版本 ${installed} 一致`).toBe(
        installedFull.patch
      );
    }

    // ④ 文件名段须是更名后的新名（0.25 系的 tree-sitter.wasm 与之互不兼容且无别名——
    //    沿用旧名即 404 → 引擎初始化失败 → 静默降级 hljs）
    expect(fileName, '直链的文件名段应为更名后的 web-tree-sitter.wasm').toBe(RUNTIME_WASM_NAME);
    expect(fileName, '直链的文件名段应满足「包名 + .wasm」的更名后命名规则').toBe(
      `${RUNTIME_PKG_NAME}.wasm`
    );
    // ⑤ 文件名段须与版本段所属版本线的文件名规则相符（跨版脱钩的第二维）
    expect(
      fileName,
      `版本段 ${versionSegmentText} 所属版本线的运行时文件名应为 ${expectedWasmName(
        `${segment?.major}.${segment?.minor}`
      )}`
    ).toBe(expectedWasmName(`${segment?.major}.${segment?.minor}`));

    // ---------- 段二：真网段（不可达即 skip，不判红） ----------

    // 配对直链 = 目录常量 + 文件名常量；错配 URL = 目录常量换版本段 + 同一文件名
    const prefix = runtimeDir.slice(0, runtimeDir.length - versionSegmentText.length - 1);
    expect(`${prefix}${versionSegmentText}/`, '直链尾段应为「版本段/」').toBe(runtimeDir);
    const realUrl = `${prefix}${versionSegmentText}/${fileName}`;
    const mismatchUrls = [
      {
        label: `版本段换成不存在的 ${BOGUS_VERSION} 的错配直链`,
        url: `${prefix}${BOGUS_VERSION}/${fileName}`
      },
      {
        label: `版本段换成真实旧版本线 ${LEGACY_VERSION_LINE}（其运行时文件名为旧名 ${LEGACY_RUNTIME_WASM_NAME}）的错配直链`,
        url: `${prefix}${LEGACY_VERSION_LINE}/${fileName}`
      }
    ];

    const outcome = await checkRuntimeOverNetwork(request, realUrl, mismatchUrls);
    if (outcome.skip !== null) {
      test.skip(true, outcome.skip);
    }
  });
});
