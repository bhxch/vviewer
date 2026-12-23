import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { openDirBytes, openDirText, openFile, waitAppMounted } from './helpers';
import { applySettings, closeSettings, openCdnGroup, setForeignCdnCustom } from './settings-center';
import { realPptx } from './pptx-fixture';
import { injectDir } from './b-markdown-html-docs-helpers';
import { fetchReal, realReachable } from './realResources';

/**
 * b-cdn-profiles-ext —— CDN 档位预设与校验面扩展域（CDPX-01~13）。
 *
 * 域中文名：CDN 档位预设与校验面（unpkg/cn 预设档 URL 形态、切档生效时机、
 * 版本解析信息面与缓存、engines/foreign/多基输入校验、脏 localStorage 归位、
 * 非法 custom 值回落缺省 base）。
 *
 * 来源 spec/plan：
 * - spec C §3.2（CDN 档位预设与包拆分）：docs/superpowers/specs/2026-11-14-spec-C-cdn-packages-and-presets-design.md
 * - plan 2026-11-14-spec-C-cdn-packages-and-presets.md（Task 3/5 的产品侧落地）
 * - 本域 e2e 计划：docs/superpowers/plans/2026-11-19-e2e-strengthening.md §3.2
 *   （CDPX-01~13 场景表；本文件按该表逐条落地，含 r4 三处关键修订）
 *
 * 逐条场景清单（与本文件 test 一一对应）：
 * - CDPX-01 unpkg 档：CDN 层请求 URL 精确形态（host=unpkg.com + /@bhxch/vviewer-grammars-full-p1/grammars/ + 无版本段）+ java 走 tree-sitter（wasm 来自 unpkg 档 base）
 * - CDPX-02 cn 档：请求 URL 精确形态（/latest/files/grammars/manifest.json）+ 白名单 403 跳层 warn 恰一条（按 host 分流）+ hljs 兜底 + cnWarn 警示行
 * - CDPX-03 档位 default→unpkg 应用后重建：已打开文档不立即重算（可证伪：若被重渲染必翻成 tree-sitter）+ 新开文档走 unpkg 档 base
 * - CDPX-04/缓存热 「重新解析」钮绕开版本缓存强制重解析（计数 1→2 + 版本行翻成新值 + 缓存分段被覆盖写）
 * - CDPX-04/清缓存后 清 localStorage 后「重新解析」触发第二次请求（计数 1→2）+ 版本行仍显示解析值
 * - CDPX-04/解析期间 延迟 mock 生效窗口内「重新解析」钮 disabled，解析结束恢复 enabled，全程无「解析失败」
 * - CDPX-05 版本解析失败态：「解析失败（运行中使用缺省重定向地址）」+ 运行时 CDN URL 仍为不带版本段的重定向形态
 * - CDPX-06 版本解析结果独立缓存（localStorage 'vviewer:cdn-versions' 分段写入）+ 重开设置零新增请求 + settings.cdn 仍 6 键
 * - CDPX-07/① cn 档版本解析走 npmmirror registry 的 /latest 端点（URL 形态断言）
 * - CDPX-07/② cn 档版本解析 403 → 解析失败文案
 * - CDPX-08 engines custom 档非法输入错误态（http 协议 / 缺尾斜杠各一次 role="status" 错误行 + aria-invalid，改合法即消错）
 * - CDPX-09 foreign custom 档非法输入错误态（独立档位的同款校验错误行）
 * - CDPX-10 grammars 多基输入「部分段非法」错误态（every 语义）
 * - CDPX-11 custom 档 + 非法自定义值应用后的实际生效语义：回落构建期 default base（而非 CDN 层缺席）+ 不出现校验失败 warn
 * - CDPX-12 脏 localStorage 的 cdn 节归位（枚举外档位回落 default、畸形 custom 值归空串）
 * - CDPX-13 档位面板契约（grammars 四档 / engines·foreign 各两档 + 三条提示文案 + 落盘并在刷新后保持）
 * - CDPX-14 版本解析 200 但响应体无 version 字段 → 解析失败分支（cdnProfiles.ts:195 分支）
 * - CDPX-15 grammars custom 值缺尾斜杠 → 归一补斜杠后判合法 + 运行时 base 被补斜杠
 * - CDPX-16 engines custom 非法值应用后运行时回落缺省引擎域（custom 域零命中）
 * - CDPX-17 foreign custom 非法值应用并刷新后回落缺省资产链（非法域零命中）
 * - CDPX-18 版本信息面 / 「重新解析」钮 / cnWarn 的负向渲染条件（default·custom 档不出现）
 * - CDPX-19 草稿切档不应用 → 运行时不变（运行时层仍命中缺省 base，unpkg 零命中）
 * - CDPX-20（Task 17，B-40）foreign custom 域真资产端到端：镜像域回源真实
 *   assets-standard → pptx 幻灯片面（自定义域成功面，域内唯一真网例外已显式钉）
 * - CDPX-21（Task 17，B-40）foreign 全阻断：资产组收口引导失败错误卡、零资产组
 *   照常渲染（阻断面双向锚）
 *
 * 链路源码锚：
 * - apps/web/src/lib/cdnProfiles.ts:86-88 unpkgGrammarsBases、:91-93 npmmirrorGrammarsBases、
 *   :100-114 resolveGrammarCdnBases（四档）、:29 CDN_VERSIONS_CACHE_KEY、
 *   :152-163 resolveCdnPackVersions（force 通道：绕开缓存/成功覆盖写/失败删段）、:165-184 readCache/writeCache、
 *   :186-199 resolvePackVersion（unpkg=package.json / cn=npmmirror /latest）
 * - apps/web/src/lib/grammarLayers.ts:66-86 fetchGrammarManifest（:70 403 warn 文案 / :82-84 catch warn）、
 *   :95-118 assembleGrammarLayers（:104-107 cdnBase 多基展开）
 * - apps/web/src/lib/highlightClient.ts:388-402 create()（运行时 base = resolveGrammarCdnBases(loadSettings(), env)）、
 *   :392-396 null → warn 'custom grammar CDN bases failed validation'、:328-338 清单感知门
 * - apps/web/src/lib/AppShell.svelte:886-889（前值捕获）、:912-914（grammars diff → recreateHighlightClient({force:true})）
 * - apps/web/src/lib/settings/CdnSection.svelte:17-25（三档实时校验）、:39-50（输入回调）、
 *   :57-71（resolveVersions + $effect）、:78-83/:124-128/:149-153（三 select 档位集）、
 *   :104-118（版本信息面 + 重新解析钮，:114 disabled={resolving}）、:119/:170/:171（三条提示行）
 * - apps/web/src/lib/stores/settings.ts:71-80（档位白名单）、:333-347（normalizeSettings cdn 归位）
 * - 文案：apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts:493-501（grammarsError/hostError/三条提示/cnWarn/versionFailed）
 *
 * 装置复用声明（不新造）：
 * - helpers.ts：waitAppMounted / openDirText / openFile（含 ≤900px 抽屉适配）
 * - settings-center.ts：openCdnGroup / applySettings / closeSettings
 * - 域内自建变体：selectCdnProfile（**只切草稿不应用**——settings-center.ts 的 set*Custom
 *   皆自带应用，本域 CDPX-04/06/07/13 需要「草稿态即触发版本解析」与「不落盘」的语义）
 * - 本文件不 import 其他 spec 文件（避免重复注册用例）
 *
 * 断言口径注：
 * 1. **console warn 一律按 host 分流**：route.abort() 使 fetch reject → 仍走
 *    grammarLayers.ts:82-84 的 catch → 照样产出一条含该 host URL 的 warn（文案
 *    'failed to load, skipping this asset layer'）。故禁止任何全局 warn 计数断言，
 *    只收含目标域名的条目（形态照 b-grammar-layers.spec.ts:311-322）。
 * 2. **默认先 abort 构建期缺省层**：default 档每次 create() 都会真请求
 *    https://cdn.grammars.test/grammars/manifest.json（构建期 env VV_GRAMMAR_CDN 注入，
 *    CI e2e job 已设——见 .github/workflows/ci.yml:211）。本域默认 abort 短路守住零外网；
 *    **CDPX-11 为域级唯一例外**（其断言目标正是「回落缺省 base」→ 改为记录命中 URL 后
 *    abort，命中即证明回落）。
 * 3. **零外网**：所有外部请求经 page.route mock/abort；真网锚不在本域。
 * 4. **CDPX-03 可证伪设计**：同源 manifest 剥离 java（同源恒无 java）+ unpkg 提供 java。
 *    若 recreateHighlightClient 触发了 doc1 重渲染，doc1 的 java 会解析到 → 引擎段翻成
 *    「高亮: tree-sitter」→ 本条红；若 rebuild 未发生则 unpkg manifest 未被请求 → 同样红。
 *    doc1 的断言必须在切 tab / 开 doc2 之前完成。
 * 5. **CDPX-04 的 disabled 断言依赖延迟 mock**：resolving 只在 await 期间为真，瞬时 mock
 *    下窗口在 Playwright 首次轮询前即闭合 → 必须靠 fulfill 前延迟撑开窗口（默认 300ms；
 *    disabled 子情形提到 1500ms 以保证轮询窗口可观测——无延迟时该断言不可观测，禁断言）。
 * 6. **CDPX-04 缓存热子情形钉的是「钮不得是空操作」**：「重新解析」走 force 通道绕开
 *    版本缓存强制重解析——请求计数必 1→2，且版本行从首次解析值翻成新值（请求序版本值
 *    装置：9.9.9 → 8.8.8）。仍是旧值 ⇒ 按钮是空操作 ⇒ 红；计数未增 ⇒ 未重发 ⇒ 红。
 * 7. **CDPX-11/12/16/17 的非法值不得拼进运行时 URL**：落盘值经 normalizeSettings 归位后
 *    运行时读的是归位后的值（loadSettings），故断言「缺省 base 被命中 + 非法域零命中」。
 * 8. **构建期单子包前置**：e2e 构建只注入 VV_GRAMMAR_CDN（ci.yml:211），未注入
 *    VV_GRAMMAR_PACK_COUNT → vite.config.ts:868 兜底 '1'，故本域断言按**单子包**
 *    形态钉（URL 恒 '-p1'、版本缓存 count 恒 1、首次解析请求数恒 1）。多子包形态
 *    由 grammar-multi-base 域（b-grammar-multi-base.spec.ts GRF-09~12）覆盖。
 * 9. **host 不单列断言**：命中集合由 page.route 的 host glob 约束（如 unpkg.com 域的
 *    双星 host glob），单列 `expect(host).toBe(...)` 会被 glob 自证（恒真）。URL 形态
 *    一律用**整条 URL 逐字比对**（scheme+host+path 一次钉全，仍可因 scheme/path 不符而红）。
 */
test.use({ serviceWorkers: 'block' });

/** java 载荷（短小、语法特征明确：tree-sitter 与 hljs 均可识别） */
const JAVA_SRC = [
  'package com.vviewer.demo;',
  '',
  'public class Hello {',
  '    public static String greet(String name) {',
  '        return "hello " + name;',
  '    }',
  '}'
].join('\n');

/** 跨源 mock 的 CORS 头（缺 ACAO 时 fetch 被浏览器 CORS 拦掉） */
const ACAO = { 'access-control-allow-origin': '*' } as const;

/** 构建期缺省 CDN 层 base（env 注入；CI e2e job 已设 VV_GRAMMAR_CDN） */
const DEFAULT_CDN_BASE = 'https://cdn.grammars.test/grammars/';

/**
 * excalidraw +esm 最小 stub（CDPX-16：engines 非法 custom 值回落缺省 jsdelivr 域）：
 * renderExcalidrawCdn 调 exportToSvg({data}) → 返回带探针标记的 svg——渲染成功即证明
 * 引擎从**缺省**域加载（真引擎字节不在 e2e 可达面，stub 满足「import 自该域并产出
 * SVG」的锚定语义，形态同 b-cdn-profiles.spec.ts 的 CDNP-03）。
 */
const EXCALIDRAW_STUB = [
  'export async function exportToSvg(opts) {',
  `  return { outerHTML: '<svg data-cdn-host="default"><text>stub</text></svg>' };`,
  '}'
].join('\n');

/** 含 excalidraw 围栏的 md（CDPX-16 载体） */
const MD_EXCALIDRAW = [
  '# cdpx16',
  '',
  '```excalidraw',
  '{"elements":[],"appState":{},"files":null}',
  '```',
  ''
].join('\n');

// ---------------------------------------------------------------- 装置

/**
 * 构建期缺省 CDN 层短路（域级硬约束）：default 档每次 create() 都真请求该域，
 * 不短路则违反零外网。命中 URL 记入 hits（CDPX-11 用它证明回落缺省 base）。
 */
async function abortDefaultCdnLayer(page: Page, hits: string[] = []): Promise<void> {
  await page.route('**/cdn.grammars.test/**', (route) => {
    hits.push(route.request().url());
    return route.abort();
  });
}

/**
 * 同源 grammar manifest mock：剥离 java（java 只能来自 CDN 档层）。
 * 分流正则排除本域用到的全部外部 host（缺省层 / unpkg / npmmirror / custom 域），
 * 且同源 mock **先注册**、外部 mock 后注册（Playwright 路由按注册倒序优先）。
 */
async function mockOriginManifestWithoutJava(page: Page, request: APIRequestContext): Promise<void> {
  const res = await request.get('/grammars/manifest.json');
  expect(res.ok()).toBeTruthy();
  const manifest = (await res.json()) as { grammars: Record<string, unknown> };
  delete manifest.grammars.java;
  await page.route(
    /\/\/(?!cdn\.grammars\.test|unpkg\.com|registry\.npmmirror\.com|a\.test|x\.test|bad\.test)[^/]*\/grammars\/manifest\.json$/,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(manifest)
      })
  );
}

interface UnpkgMockOpts {
  /** 命中 URL 记录（请求形态断言面） */
  hits: string[];
  /** java.wasm 真实字节（经 request.get('/grammars/java.wasm') 取同源产物） */
  javaWasm: Buffer;
  /**
   * package.json 形态：undefined = 不伺服（abort，版本解析失败）；
   * 否则 status 200 + version（版本解析成功）/ status 404（子包未发布形态）。
   * delay.ms 为 fulfill 前显式延迟（撑开 resolving 窗口——CDPX-04 依赖）。
   * versions[] = 按请求序给出版本值（每次请求现读）——用于把「请求是否真的发出」
   * 钉成版本行可观测的取值差异（CDPX-04/缓存热、CDPX-14）。
   */
  packageJson?: { status: number; version?: string; versions?: string[]; delay?: { ms: number } };
}

/** unpkg.com mock：manifest 提供 java、wasm 伺服真实字节、package.json 可配 */
async function mockUnpkg(page: Page, opts: UnpkgMockOpts): Promise<void> {
  let pkgReqIndex = 0;
  await page.route('**/unpkg.com/**', async (route) => {
    const url = route.request().url();
    opts.hits.push(url);
    const path = new URL(url).pathname;
    if (path.endsWith('/package.json')) {
      const cfg = opts.packageJson;
      if (cfg === undefined) {
        await route.abort();
        return;
      }
      const delayMs = cfg.delay?.ms ?? 0;
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      // 请求序取值（versions[] 现读）→ 每次请求返回可区分的版本号
      const version = cfg.versions?.[pkgReqIndex] ?? cfg.version;
      pkgReqIndex += 1;
      await route.fulfill({
        status: cfg.status,
        contentType: 'application/json',
        headers: { ...ACAO },
        body: JSON.stringify(version === undefined ? {} : { version })
      });
      return;
    }
    if (path.endsWith('/grammars/manifest.json')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { ...ACAO },
        body: JSON.stringify({ grammars: { java: { file: 'java.wasm', aliases: [] } } })
      });
      return;
    }
    if (path.endsWith('/grammars/java.wasm')) {
      await route.fulfill({ status: 200, contentType: 'application/wasm', headers: { ...ACAO }, body: opts.javaWasm });
      return;
    }
    await route.abort();
  });
}

interface NpmmirrorMockOpts {
  hits: string[];
  /** grammar manifest 状态（403 = 白名单未批形态） */
  manifestStatus: number;
  /** registry /latest 形态：undefined = 不伺服（abort）；否则 status + version */
  latest?: { status: number; version?: string };
}

/** registry.npmmirror.com mock：manifest 可配 403、/latest 可配版本解析形态 */
async function mockNpmmirror(page: Page, opts: NpmmirrorMockOpts): Promise<void> {
  await page.route('**/registry.npmmirror.com/**', async (route) => {
    const url = route.request().url();
    opts.hits.push(url);
    const path = new URL(url).pathname;
    if (path.endsWith('/latest')) {
      const cfg = opts.latest;
      if (cfg === undefined) {
        await route.abort();
        return;
      }
      await route.fulfill({
        status: cfg.status,
        contentType: 'application/json',
        headers: { ...ACAO },
        body: JSON.stringify(cfg.version === undefined ? {} : { version: cfg.version })
      });
      return;
    }
    if (path.endsWith('/grammars/manifest.json')) {
      await route.fulfill({
        status: opts.manifestStatus,
        contentType: 'application/json',
        headers: { ...ACAO },
        body: opts.manifestStatus === 200 ? JSON.stringify({ grammars: {} }) : 'forbidden'
      });
      return;
    }
    await route.abort();
  });
}

/** 只切草稿不应用（域内自建变体——settings-center.ts 的 set*Custom 皆自带应用） */
async function selectCdnProfile(page: Page, profile: 'default' | 'unpkg' | 'cn' | 'custom'): Promise<void> {
  await page.getByLabel('语法高亮 CDN 档位').selectOption(profile);
}

/** 版本信息面行（「子包版本：…」+「重新解析」钮所在 hint 行） */
function versionRow(page: Page): Locator {
  return page.locator('.vv-settings-hint').filter({ hasText: '子包版本' });
}

/** 「重新解析」钮（版本信息面内） */
function refreshButton(page: Page): Locator {
  return page.getByRole('button', { name: '重新解析' });
}

/** 高亮调试位（window.__vvLastHighlightOk / __vvLastHighlightLang） */
async function readHighlightDebug(page: Page): Promise<{ ok?: boolean; lang?: string }> {
  return page.evaluate(() => {
    const dbg = window as unknown as { __vvLastHighlightOk?: boolean; __vvLastHighlightLang?: string };
    return { ok: dbg.__vvLastHighlightOk, lang: dbg.__vvLastHighlightLang };
  });
}

/** 收集「跳层 warn」条目（按 host 分流断言用——禁全局计数） */
function collectLayerWarns(page: Page): string[] {
  const warns: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'warning' && msg.text().includes('skipping this asset layer')) {
      warns.push(msg.text());
    }
  });
  return warns;
}

/** 一次注入多文件（同 label 的二次 openDirText 会被 storeId 去重吞掉——CDNP-05 先例）
 *  注意：JAVA_SRC 是 Node 侧常量，必须经 evaluate 实参传入——页内闭包取不到模块作用域变量。 */
async function injectJavaFiles(page: Page, group: string, names: string[]): Promise<void> {
  await page.evaluate(
    ({ g, ns, src }) => {
      const files = ns.map((n) => {
        const cls = n.replace('.java', '');
        const f = new File([src.replace('Hello', cls)], n, { type: 'text/x-java-source' });
        Object.defineProperty(f, 'webkitRelativePath', { value: `${g}/${n}` });
        return f;
      });
      return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl(files);
    },
    { g: group, ns: names, src: JAVA_SRC }
  );
}

/** 打开单个 java 文件（注入 + 树行点击；≤900px 抽屉适配由 helpers.openFile 承接） */
async function openJava(page: Page, group: string, name: string): Promise<void> {
  await openDirText(page, group, name, JAVA_SRC);
  await openFile(page, name);
}

// ---------------------------------------------------------------- 场景

test('CDPX-01：unpkg 档——CDN 层请求 URL 精确形态（unpkg.com + /@bhxch/vviewer-grammars-full-p1/grammars/ + 无版本段）+ java 走 tree-sitter', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  await mockOriginManifestWithoutJava(page, request);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  await mockUnpkg(page, { hits: unpkgHits, javaWasm });

  await page.goto('/');
  await waitAppMounted(page);
  // 切档并应用——不应用则运行时 base 仍是构建期 env，永不请求 unpkg.com
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg');
  await applySettings(page);
  await closeSettings(page);

  await openJava(page, 'cdpx1', 'Hello.java');
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 30_000 });
  await expect
    .poll(() => readHighlightDebug(page), { timeout: 30_000, message: '等待 java 高亮成功（wasm 来自 unpkg 档 base）' })
    .toEqual({ ok: true, lang: 'java' });

  // 请求 URL 精确断言：整条 URL 逐字比对（scheme+host+path 一次钉全）。
  // 不单列 host 断言——命中集合由路由 glob '**/unpkg.com/**' 约束，host 断言会被
  // glob 自证（恒真）；整条 URL 比对仍可因 scheme/path 形态不符而红。
  const manifestUrls = unpkgHits.filter((u) => u.endsWith('/grammars/manifest.json'));
  expect(manifestUrls.length, 'unpkg manifest 请求未发生').toBeGreaterThan(0);
  for (const u of manifestUrls) {
    expect(u, `unpkg manifest URL 形态：${u}`).toBe(
      'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/manifest.json'
    );
  }
  // 无版本段（集合面断言——命中集合里不得有任何带版本段的 URL）
  expect(
    unpkgHits.filter((u) => /vviewer-grammars-full-p1@/.test(u)),
    '运行时 URL 不得含版本段（解析值只供核对 latest，不进运行时 URL）'
  ).toHaveLength(0);
  // wasm 也来自 unpkg 档 base（证明 java 的 wasm 落 unpkg 侧而非同源）
  const wasmUrls = unpkgHits.filter((u) => u.endsWith('/grammars/java.wasm'));
  expect(wasmUrls.length, 'unpkg java.wasm 请求未发生').toBeGreaterThan(0);
  for (const u of wasmUrls) {
    expect(u, `unpkg java.wasm URL 形态：${u}`).toBe(
      'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/java.wasm'
    );
  }
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('CDPX-02：cn 档——请求 URL 精确形态（/latest/files/grammars/manifest.json）+ 白名单 403 跳层 warn 恰一条 + hljs 兜底 + cnWarn 警示行', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const cnHits: string[] = [];
  const warns = collectLayerWarns(page);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await abortDefaultCdnLayer(page);
  await mockOriginManifestWithoutJava(page, request);
  // 白名单未批形态：cn 层 manifest 403（runtime 层与版本解析 /latest 均 403）
  await mockNpmmirror(page, { hits: cnHits, manifestStatus: 403 });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'cn');
  await applySettings(page);

  // ④ 设置面板 cn 档警示行（面板仍开时断言——文案 zh-CN/settings.ts:498）
  await expect(
    page.locator('.vv-settings-hint').filter({ hasText: '中国源需 npmmirror 白名单（申请中），落地前不可用' })
  ).toBeVisible();
  await closeSettings(page);

  await openJava(page, 'cdpx2', 'Hello.java');
  // ③ 高亮降级为 hljs 兜底 + 高亮位 ok=false
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: hljs 兜底', { timeout: 30_000 });
  await expect
    .poll(() => readHighlightDebug(page), { timeout: 30_000, message: '等待 cn 层不可达后 java 降级落定' })
    .toEqual({ ok: false, lang: 'java' });

  // ① 请求 URL 精确形态（cn 档与 unpkg 档形态不同，不可混）——整条 URL 逐字比对
  // （host 不单列断言：命中集合由路由 glob 约束，host 断言会被 glob 自证）
  const manifestUrls = cnHits.filter((u) => u.endsWith('/grammars/manifest.json'));
  expect(manifestUrls.length, 'npmmirror manifest 请求未发生').toBeGreaterThan(0);
  for (const u of manifestUrls) {
    expect(u, `cn manifest URL 形态：${u}`).toBe(
      'https://registry.npmmirror.com/@bhxch/vviewer-grammars-full-p1/latest/files/grammars/manifest.json'
    );
  }
  // ② 跳层 warn 恰一条（按 host 分流——缺省层 cdn.grammars.test 的 warn 不计入）
  await expect
    .poll(
      () => warns.filter((w) => w.includes('registry.npmmirror.com')).length,
      { timeout: 30_000, message: '等待 npmmirror 层的跳层 warn' }
    )
    .toBeGreaterThanOrEqual(1);
  expect(
    warns.filter((w) => w.includes('registry.npmmirror.com') && w.includes('HTTP 403')),
    `npmmirror 跳层 warn 恰一条（实得 ${JSON.stringify(warns.filter((w) => w.includes('registry.npmmirror.com')))})`
  ).toHaveLength(1);
  // ⑤ 无错误卡、页面无未捕获异常
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  expect(pageErrors, '页面无未捕获异常').toEqual([]);
});

test('CDPX-03：档位 default→unpkg 应用后重建——已打开文档不立即重算（可证伪：若被重渲染必翻成 tree-sitter）+ 新开文档走 unpkg 档 base', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  await mockOriginManifestWithoutJava(page, request);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  await mockUnpkg(page, { hits: unpkgHits, javaWasm });

  await page.goto('/');
  await waitAppMounted(page);
  // ① 切档前基线：doc1 落 hljs 兜底 + no-grammar-hljs 注记（同源恒无 java + 缺省层 abort）
  await injectJavaFiles(page, 'cdpx3', ['Hello.java', 'Hello2.java']);
  await openFile(page, 'Hello.java');
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: hljs 兜底', { timeout: 30_000 });
  await expect
    .poll(() => readHighlightDebug(page), { timeout: 30_000, message: '等待切档前 java 无 grammar 的降级落定' })
    .toEqual({ ok: false, lang: 'java' });
  const engineNote = page.locator('.vv-status-engine-note');
  await expect.poll(() => engineNote.count(), { timeout: 30_000, message: '等待 no-grammar-hljs 注记上行' }).toBe(1);
  await expect(engineNote).toContainText('java');
  await expect(engineNote).toContainText('无 tree-sitter grammar');

  // ② 切档并应用（不刷新）→ 立刻断言 doc1（仍为活动 tab）未被重算
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg');
  await applySettings(page);
  await closeSettings(page);
  // 证明 rebuild 确实发生（unpkg manifest 被请求）——否则「未重算」是空断言
  await expect
    .poll(
      () => unpkgHits.filter((u) => u.endsWith('/grammars/manifest.json')).length,
      { timeout: 30_000, message: '等待切档后的新 client 拉取 unpkg manifest（rebuild 发生的证据）' }
    )
    .toBeGreaterThanOrEqual(1);
  // doc1 仍为 hljs 兜底 + 注记仍在场（若被重渲染必翻成 tree-sitter → 本条红）
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: hljs 兜底');
  await expect(page.locator('.vv-statusbar')).not.toContainText('高亮: tree-sitter');
  await expect(engineNote).toBeVisible();
  await expect(engineNote).toContainText('无 tree-sitter grammar');
  // 「未被重算」的网络侧硬证据：doc1 若被重渲染，java 会从 unpkg 层解析到 → 必拉
  // unpkg 的 java.wasm（同源已剥离 java，wasm 别无来处）——零命中即未被重算
  expect(
    unpkgHits.filter((u) => u.endsWith('/grammars/java.wasm')).length,
    'doc1 未被重算（重渲染必拉 unpkg java.wasm）'
  ).toBe(0);

  // ③ 新开文档走新 client（unpkg 档 base）
  await openFile(page, 'Hello2.java');
  await expect(page.locator('.vv-statusbar')).toContainText('高亮: tree-sitter', { timeout: 30_000 });
  await expect
    .poll(() => readHighlightDebug(page), { timeout: 30_000, message: '等待 doc2 的 java 高亮成功（unpkg 档 wasm）' })
    .toEqual({ ok: true, lang: 'java' });
  const wasmUrls = unpkgHits.filter((u) => u.endsWith('/grammars/java.wasm'));
  expect(wasmUrls.length, 'unpkg java.wasm 请求未发生').toBeGreaterThanOrEqual(1);
  for (const u of wasmUrls) {
    expect(new URL(u).pathname, `unpkg java.wasm 路径形态：${u}`).toBe(
      '/@bhxch/vviewer-grammars-full-p1/grammars/java.wasm'
    );
  }
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
});

test('CDPX-04/缓存热：「重新解析」钮绕开版本缓存强制重解析（计数 1→2 + 版本行翻成新值 + 缓存分段被覆盖写）', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const pkgDelay = { ms: 300 };
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  // 请求序版本值：第 1 次请求 → 9.9.9；第 2 次 → 8.8.8；第 3 次 → 7.7.7。
  // 「强制重解析是否真的发了请求」由此变成可观测的取值差异：缓存热那次点击若真的
  // 取了数，版本行会从 9.9.9 翻成 8.8.8（仍是 9.9.9 ⇒ 按钮是空操作 ⇒ 红）。
  await mockUnpkg(page, {
    hits: unpkgHits,
    javaWasm,
    packageJson: { status: 200, versions: ['9.9.9', '8.8.8', '7.7.7'], delay: pkgDelay }
  });
  const pkgHits = (): number => unpkgHits.filter((u) => u.endsWith('/package.json')).length;

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg'); // 草稿变更即触发 $effect 解析（无需应用）
  await expect(versionRow(page)).toContainText('9.9.9', { timeout: 30_000 });
  expect(pkgHits(), '首次解析的 package.json 请求数').toBe(1);

  // 缓存热：点「重新解析」→ force 通道绕开缓存强制重解析 → 必须发请求（计数 1→2）
  // 且版本行翻成新值（8.8.8）——「按钮是空操作」即本条红
  await refreshButton(page).click();
  await expect(versionRow(page)).toContainText('8.8.8', { timeout: 30_000 });
  await expect(versionRow(page)).not.toContainText('9.9.9');
  await expect
    .poll(() => pkgHits(), { timeout: 30_000, message: '等待强制重解析的第二次 package.json 请求' })
    .toBe(2);
  // 成功重解析 → 该 profile 缓存分段被覆盖写（新值，不是首次解析的旧值）
  const cache = await page.evaluate(() => {
    const raw = localStorage.getItem('vviewer:cdn-versions');
    return raw === null ? null : (JSON.parse(raw) as unknown);
  });
  expect(cache, '强制重解析成功后该 profile 缓存分段应被覆盖写为新解析值').toEqual({
    unpkg: { count: 1, versions: ['8.8.8'] }
  });
});

test('CDPX-04/清缓存后：清 localStorage 后「重新解析」触发第二次请求（计数 1→2）+ 版本行仍显示解析值', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  await mockUnpkg(page, {
    hits: unpkgHits,
    javaWasm,
    packageJson: { status: 200, version: '9.9.9', delay: { ms: 300 } }
  });
  const pkgHits = (): number => unpkgHits.filter((u) => u.endsWith('/package.json')).length;

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg');
  await expect(versionRow(page)).toContainText('9.9.9', { timeout: 30_000 });
  expect(pkgHits(), '首次解析的 package.json 请求数').toBe(1);

  // 清缓存 → 再点「重新解析」→ 必须发出第二次请求
  await page.evaluate(() => localStorage.removeItem('vviewer:cdn-versions'));
  await refreshButton(page).click();
  await expect.poll(() => pkgHits(), { timeout: 30_000, message: '等待清缓存后的第二次 package.json 请求' }).toBe(2);
  await expect(versionRow(page)).toContainText('9.9.9');
  await expect(versionRow(page)).not.toContainText('解析失败');
});

test('CDPX-04/解析期间：延迟 mock 窗口内「重新解析」钮 disabled，解析结束恢复 enabled，全程无「解析失败」', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  await mockUnpkg(page, {
    hits: unpkgHits,
    javaWasm,
    // 延迟撑开 resolving 窗口（瞬时 mock 下按钮 disabled 窗口在首次轮询前即闭合）
    packageJson: { status: 200, version: '9.9.9', delay: { ms: 1500 } }
  });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg');
  // 解析在途：按钮 disabled + 版本行处于「解析中…」（不得出现「解析失败」）
  await expect(refreshButton(page)).toBeDisabled();
  await expect(versionRow(page)).toContainText('解析中');
  await expect(versionRow(page)).not.toContainText('解析失败');
  // 解析结束：按钮恢复 enabled + 版本行显示解析值
  await expect(refreshButton(page)).toBeEnabled({ timeout: 30_000 });
  await expect(versionRow(page)).toContainText('9.9.9', { timeout: 30_000 });
  await expect(versionRow(page)).not.toContainText('解析失败');
});

test('CDPX-05：版本解析失败态——显示「解析失败（运行中使用缺省重定向地址）」且运行时 CDN URL 仍为不带版本段的重定向形态', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  await mockOriginManifestWithoutJava(page, request);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  // package.json 形态可变（mock 每次请求现读）：先 200 带版本（成功分支对照），
  // 再切 404（子包未发布形态 → 解析失败分支）
  const pkg = { status: 200, version: '9.9.9' };
  await mockUnpkg(page, { hits: unpkgHits, javaWasm, packageJson: pkg });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg');
  // 成功分支对照：版本行显示解析值
  await expect(versionRow(page)).toContainText('9.9.9', { timeout: 30_000 });
  // 切 404 + 清版本缓存 → 重解析 → 失败分支
  pkg.status = 404;
  await page.evaluate(() => localStorage.removeItem('vviewer:cdn-versions'));
  await refreshButton(page).click();
  await expect(versionRow(page)).toContainText('解析失败（运行中使用缺省重定向地址）', { timeout: 30_000 });
  // 失败分支判别：版本号随失败分支消失（对照成功分支的 9.9.9）——不是「行内无数字」
  // 的恒真断言，而是「成功分支取值 → 失败分支取值」的两态差异
  await expect(versionRow(page)).not.toContainText('9.9.9');

  // 应用 → 运行时 CDN 层请求 URL 仍为重定向形态（无 @version 段）
  await applySettings(page);
  await closeSettings(page);
  await openJava(page, 'cdpx5', 'Hello.java');
  await expect
    .poll(
      () => unpkgHits.filter((u) => u.endsWith('/grammars/manifest.json')).length,
      { timeout: 30_000, message: '等待应用后运行时层的 unpkg manifest 请求' }
    )
    .toBeGreaterThan(0);
  const manifestUrls = unpkgHits.filter((u) => u.endsWith('/grammars/manifest.json'));
  for (const u of manifestUrls) {
    expect(u, `运行时 manifest URL 形态（不得含版本段）：${u}`).toBe(
      'https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/manifest.json'
    );
  }
  // 无版本段（集合面断言）
  expect(
    unpkgHits.filter((u) => /vviewer-grammars-full-p1@/.test(u)),
    '运行时 URL 不得含版本段（解析值只供核对 latest，不进运行时 URL）'
  ).toHaveLength(0);
});

test('CDPX-06：版本解析结果独立缓存——localStorage 分段写入，重开设置零新增请求且仍显示缓存版本，settings.cdn 仍 6 键', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  await mockUnpkg(page, {
    hits: unpkgHits,
    javaWasm,
    packageJson: { status: 200, version: '9.9.9', delay: { ms: 300 } }
  });
  const pkgHits = (): number => unpkgHits.filter((u) => u.endsWith('/package.json')).length;

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg');
  await expect(versionRow(page)).toContainText('9.9.9', { timeout: 30_000 });
  expect(pkgHits(), '首次解析的 package.json 请求数').toBe(1);
  await applySettings(page);
  await closeSettings(page);

  // 重开设置中心（CDN 节重新挂载 → $effect 再跑）→ 缓存命中 → 零新增请求
  await openCdnGroup(page);
  await expect(versionRow(page)).toContainText('9.9.9', { timeout: 30_000 });
  expect(pkgHits(), '重开设置后 package.json 请求数（缓存命中应零新增）').toBe(1);

  // 缓存分段写入形态
  const cache = await page.evaluate(() => {
    const raw = localStorage.getItem('vviewer:cdn-versions');
    return raw === null ? null : (JSON.parse(raw) as unknown);
  });
  expect(cache, '版本缓存键 vviewer:cdn-versions 未写入').toEqual({
    unpkg: { count: 1, versions: ['9.9.9'] }
  });

  // settings.cdn 仍只 6 键（版本结果不扩 settings.cdn 字段集）
  const cdnKeys = await page.evaluate(() => {
    const raw = localStorage.getItem('vviewer:settings');
    const parsed = raw === null ? null : (JSON.parse(raw) as { cdn?: Record<string, unknown> });
    return Object.keys(parsed?.cdn ?? {}).sort();
  });
  expect(cdnKeys).toEqual(['engines', 'enginesCustom', 'foreign', 'foreignCustom', 'grammars', 'grammarsCustom']);
});

test('CDPX-07/①：cn 档版本解析走 npmmirror registry 的 /latest 端点（URL 形态断言，不带 /files 段）', async ({
  page
}) => {
  test.setTimeout(120_000);
  const cnHits: string[] = [];
  await abortDefaultCdnLayer(page);
  await mockNpmmirror(page, { hits: cnHits, manifestStatus: 403, latest: { status: 200, version: '8.8.8' } });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'cn');
  await expect(versionRow(page)).toContainText('8.8.8', { timeout: 30_000 });

  // 请求 URL 精确断言：registry latest 端点（整条 URL 逐字比对；host 不单列断言——
  // 命中集合由路由 glob 约束，host 断言会被 glob 自证）
  const latestUrls = cnHits.filter((u) => u.endsWith('/latest'));
  expect(latestUrls.length, 'npmmirror /latest 请求未发生').toBeGreaterThan(0);
  for (const u of latestUrls) {
    expect(u, `latest URL 形态：${u}`).toBe('https://registry.npmmirror.com/@bhxch/vviewer-grammars-full-p1/latest');
  }
  // 版本解析与运行时是两条 URL——不得请求 …/latest/files/… 形态的版本解析 URL
  expect(
    cnHits.filter((u) => u.includes('/latest/files/')),
    `版本解析不得请求 /latest/files/ 形态 URL（实得 ${JSON.stringify(cnHits)}）`
  ).toHaveLength(0);
});

test('CDPX-07/②：cn 档版本解析白名单 403 → 版本行显示「解析失败（运行中使用缺省重定向地址）」', async ({
  page
}) => {
  test.setTimeout(120_000);
  const cnHits: string[] = [];
  await abortDefaultCdnLayer(page);
  await mockNpmmirror(page, { hits: cnHits, manifestStatus: 403, latest: { status: 200, version: '8.8.8' } });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'cn');
  await expect(versionRow(page)).toContainText('8.8.8', { timeout: 30_000 });

  // 换 mock 为 403 + 清版本缓存 → 重解析 → 解析失败文案
  await page.unroute('**/registry.npmmirror.com/**');
  const blockedHits: string[] = [];
  await mockNpmmirror(page, { hits: blockedHits, manifestStatus: 403, latest: { status: 403 } });
  await page.evaluate(() => localStorage.removeItem('vviewer:cdn-versions'));
  await refreshButton(page).click();
  await expect(versionRow(page)).toContainText('解析失败（运行中使用缺省重定向地址）', { timeout: 30_000 });
  // 失败分支判别：版本号随失败分支消失（对照成功分支的 8.8.8）——两态取值差异，
  // 而非「行内无数字」的恒真断言
  await expect(versionRow(page)).not.toContainText('8.8.8');
  // 仍走 registry latest 端点（不是 /files 形态）
  expect(blockedHits.filter((u) => u.endsWith('/latest')).length, '重解析的 latest 请求未发生').toBeGreaterThan(0);
  expect(blockedHits.filter((u) => u.includes('/latest/files/')), '版本解析不得请求 /latest/files/ 形态 URL').toHaveLength(0);
});

test('CDPX-08：engines custom 档非法输入——http 协议与缺尾斜杠各打一次 role="status" 错误行 + aria-invalid，改合法即消错', async ({
  page
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await page.getByLabel('图表引擎 CDN 档位').selectOption('custom');
  const input = page.getByLabel('图表引擎自定义地址');
  // 错误行定位到 engines 输入框（label 的相邻兄弟）——避免与 foreign 同文案互相顶替
  const errorRow = page.locator('label:has(input[aria-label="图表引擎自定义地址"]) + .vv-settings-note[role="status"]');
  await expect(errorRow).toHaveCount(0);

  // 非法输入一：http 协议
  await input.fill('http://cdn.example.com/npm/');
  await expect(errorRow).toBeVisible();
  await expect(errorRow).toHaveText('地址不合法：需为以 / 结尾的 https 地址');
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  // 非法输入二：缺尾斜杠（https 但不以 / 结尾）
  await input.fill('https://cdn.example.com/npm');
  await expect(errorRow).toBeVisible();
  await expect(errorRow).toHaveText('地址不合法：需为以 / 结尾的 https 地址');
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  // 改合法 → 错误行消失 + aria-invalid 复位
  await input.fill('https://cdn.example.com/npm/');
  await expect(errorRow).toHaveCount(0);
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
});

test('CDPX-09：foreign custom 档非法输入——独立档位的同款校验错误行（定位到 foreign 输入框，不被 engines 顶替）', async ({
  page
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await page.getByLabel('外部文档资产 CDN 档位').selectOption('custom');
  const input = page.getByLabel('外部文档资产自定义地址');
  // 错误行定位到 foreign 输入框（label 的相邻兄弟）——与 engines 档位同文案，须防顶替
  const errorRow = page.locator('label:has(input[aria-label="外部文档资产自定义地址"]) + .vv-settings-note[role="status"]');
  await expect(errorRow).toHaveCount(0);

  await input.fill('https://assets.example.com/fv'); // 缺尾斜杠
  await expect(errorRow).toBeVisible();
  await expect(errorRow).toHaveText('地址不合法：需为以 / 结尾的 https 地址');
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  // 补上尾斜杠 → 错误行消失
  await input.fill('https://assets.example.com/fv/');
  await expect(errorRow).toHaveCount(0);
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
});

test('CDPX-10：grammars 多基输入「部分段非法」——一段以 /grammars/ 结尾 + 一段不结尾 → 整值判非法（every 语义）', async ({
  page
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'custom');
  const input = page.getByLabel('语法高亮自定义地址');
  const errorRow = page.locator('label:has(input[aria-label="语法高亮自定义地址"]) + .vv-settings-note[role="status"]');
  await expect(errorRow).toHaveCount(0);

  await input.fill('https://a.test/grammars/|https://b.test/wasm/');
  await expect(errorRow).toBeVisible();
  await expect(errorRow).toHaveText('地址不合法：每段需以 /grammars/ 结尾，多段以 | 分隔');
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  // 第二段改合法 → 整值合法 → 错误行消失 + aria-invalid 复位（实时校验双向）
  await input.fill('https://a.test/grammars/|https://b.test/grammars/');
  await expect(errorRow).toHaveCount(0);
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
});

test('CDPX-11：custom 档 + 非法自定义值应用后——回落构建期 default base（缺省层被命中）且非法域零命中、无校验失败 warn', async ({
  page
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  const warns = collectLayerWarns(page);
  // 域级例外的缺省层装置：记录命中 URL 后 abort——命中即证明回落缺省 base
  let phase: 'before' | 'after' = 'before';
  const defaultHits: Array<{ url: string; phase: 'before' | 'after' }> = [];
  await page.route('**/cdn.grammars.test/**', (route) => {
    defaultHits.push({ url: route.request().url(), phase });
    return route.abort();
  });
  const badHits: string[] = [];
  await page.route('**/bad.test/**', (route) => {
    badHits.push(route.request().url());
    return route.abort();
  });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'custom');
  await page.getByLabel('语法高亮自定义地址').fill('https://bad.test/wasm/');
  // 错误态可见（表单视图不阻断应用）
  await expect(
    page.locator('label:has(input[aria-label="语法高亮自定义地址"]) + .vv-settings-note[role="status"]')
  ).toBeVisible();

  phase = 'after';
  await applySettings(page);
  await closeSettings(page);

  // ① 应用后运行时回落构建期缺省 base（apply 后的命中才算数——启动期命中不作数）
  await expect
    .poll(
      () => defaultHits.filter((h) => h.phase === 'after').length,
      { timeout: 30_000, message: '等待应用后缺省层的 runtime 请求' }
    )
    .toBeGreaterThanOrEqual(1);
  expect(
    defaultHits.filter((h) => h.phase === 'after').map((h) => h.url),
    '应用后运行时 CDN base 应回落构建期缺省 base'
  ).toContain(`${DEFAULT_CDN_BASE}manifest.json`);
  // ② 非法值不得拼进运行时 URL
  expect(badHits, '非法 custom 值不得拼进运行时 URL').toHaveLength(0);
  // ③ 无「custom grammar CDN bases failed validation」warn（null 分支在应用链路上不可达）
  expect(
    warns.filter((w) => w.includes('custom grammar CDN bases failed validation')),
    `不应出现校验失败 warn（实得 ${JSON.stringify(warns.filter((w) => w.includes('custom grammar CDN bases')))})`
  ).toHaveLength(0);
  expect(pageErrors, '页面无未捕获异常').toEqual([]);
});

test('CDPX-12：脏 localStorage 的 cdn 节归位——枚举外档位回落 default、畸形 custom 值归空串，页面不崩不误生效', async ({
  page
}) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  const xTestHits: string[] = [];
  await page.route('**/x.test/**', (route) => {
    xTestHits.push(route.request().url());
    return route.abort();
  });
  await abortDefaultCdnLayer(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'vviewer:settings',
      JSON.stringify({
        cdn: {
          grammars: 'evil-profile',
          grammarsCustom: 'https://x.test/wasm/',
          engines: 'unpkg',
          enginesCustom: 'http://x.test/',
          foreign: 'custom',
          foreignCustom: 'not-a-url'
        }
      })
    );
  });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);

  // grammars 档位：枚举外归位 default
  await expect(page.getByLabel('语法高亮 CDN 档位')).toHaveValue('default');
  // grammars 自定义输入框：default 档下不渲染（条件块未挂载——非 hidden 保留形态）
  await expect(page.getByLabel('语法高亮自定义地址')).toHaveCount(0);
  // engines 档位：engines 无 unpkg 档 → 归位 default
  await expect(page.getByLabel('图表引擎 CDN 档位')).toHaveValue('default');
  // foreign 档位：'custom' 在枚举内 → 保留；但畸形 custom 值归空串
  await expect(page.getByLabel('外部文档资产 CDN 档位')).toHaveValue('custom');
  await expect(page.getByLabel('外部文档资产自定义地址')).toHaveValue('');
  // grammars 切 custom 后看归位后的自定义值（畸形值不得留在草稿里）
  await selectCdnProfile(page, 'custom');
  await expect(page.getByLabel('语法高亮自定义地址')).toHaveValue('');
  // 设置面板无报错行（归位后不产生校验错误态）
  await expect(page.locator('.vv-settings-note[role="status"]')).toHaveCount(0);
  // 畸形值不得拼进运行时 URL
  expect(xTestHits, '脏 custom 值不得发起任何请求').toHaveLength(0);
  expect(pageErrors, '页面无未捕获异常').toEqual([]);
});

test('CDPX-13：档位面板契约——grammars 四档 / engines·foreign 各两档（不提供 unpkg/cn）+ 三条提示文案在场 + 档位落盘并在刷新后保持', async ({
  page
}) => {
  test.setTimeout(120_000);
  // 零外网：unpkg 版本解析请求一律 abort（面板切到 unpkg 会触发解析）
  await page.route('**/unpkg.com/**', (route) => route.abort());
  await abortDefaultCdnLayer(page);

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);

  const optionValues = async (label: string): Promise<string[]> =>
    page
      .getByLabel(label)
      .locator('option')
      .evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  expect(await optionValues('语法高亮 CDN 档位')).toEqual(['default', 'unpkg', 'cn', 'custom']);
  expect(await optionValues('图表引擎 CDN 档位')).toEqual(['default', 'custom']);
  expect(await optionValues('外部文档资产 CDN 档位')).toEqual(['default', 'custom']);

  // 三条提示文案在场
  await expect(
    page.locator('.vv-settings-hint').filter({ hasText: '语法高亮切档保存后立即重建，当前已打开文档在下次渲染时生效' })
  ).toBeVisible();
  await expect(
    page.locator('.vv-settings-hint').filter({ hasText: '外部文档资产基座为装配级快照：保存后刷新页面生效' })
  ).toBeVisible();
  await expect(
    page.locator('.vv-settings-hint').filter({ hasText: '自定义域资源在线直取、不进入离线缓存；档位变更后建议刷新页面' })
  ).toBeVisible();

  // 切档并应用 → 落盘
  await selectCdnProfile(page, 'unpkg');
  await applySettings(page);
  await closeSettings(page);
  const stored = await page.evaluate(() => {
    const raw = localStorage.getItem('vviewer:settings');
    const parsed = raw === null ? null : (JSON.parse(raw) as { cdn?: { grammars?: string } });
    return parsed?.cdn?.grammars ?? null;
  });
  expect(stored, '应用后 settings.cdn.grammars 应落盘为 unpkg').toBe('unpkg');

  // 刷新后档位保持
  await waitAppMounted(page);
  await openCdnGroup(page);
  await expect(page.getByLabel('语法高亮 CDN 档位')).toHaveValue('unpkg');
});

test('CDPX-14：版本解析 200 但响应体无 version 字段 → 版本行显示「解析失败（运行中使用缺省重定向地址）」', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  await abortDefaultCdnLayer(page);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  // mock 现读：先 200 带 version（成功分支对照）→ 再把 version 置空（body '{}'，
  // 命中 cdnProfiles.ts:195 的「200 但响应体无 version 字段」分支——非 2xx 分支由
  // CDPX-05（404）/CDPX-07（403）覆盖，网络错分支同归 null）
  const pkg = { status: 200, version: '9.9.9' as string | undefined };
  await mockUnpkg(page, { hits: unpkgHits, javaWasm, packageJson: pkg });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg');
  // 成功分支对照：版本行显示解析值
  await expect(versionRow(page)).toContainText('9.9.9', { timeout: 30_000 });
  // 切「200 无 version 字段」+ 清版本缓存 → 重解析 → 失败分支
  pkg.version = undefined;
  await page.evaluate(() => localStorage.removeItem('vviewer:cdn-versions'));
  await refreshButton(page).click();
  await expect(versionRow(page)).toContainText('解析失败（运行中使用缺省重定向地址）', { timeout: 30_000 });
  // 失败分支判别：版本号随失败分支消失（对照成功分支的 9.9.9）
  await expect(versionRow(page)).not.toContainText('9.9.9');
});

test('CDPX-15：grammars custom 值缺尾斜杠 → 归一补斜杠后判合法（无错误行），运行时 base 被补斜杠', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const aTestHits: string[] = [];
  await abortDefaultCdnLayer(page);
  await mockOriginManifestWithoutJava(page, request);
  // custom 域 mock：manifest 伺服 + 命中记录（供「归一补斜杠」判别）
  await page.route('**/a.test/**', async (route) => {
    const url = route.request().url();
    aTestHits.push(url);
    if (new URL(url).pathname.endsWith('/grammars/manifest.json')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { ...ACAO },
        body: JSON.stringify({ grammars: {} })
      });
    }
    return route.abort();
  });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'custom');
  const input = page.getByLabel('语法高亮自定义地址');
  const errorRow = page.locator('label:has(input[aria-label="语法高亮自定义地址"]) + .vv-settings-note[role="status"]');
  await input.fill('https://a.test/grammars'); // 缺尾斜杠
  // parseMultiBase（cdnProfiles.ts:49-55）逐基补 '/' → 归一后逐基以 /grammars/ 结尾
  // → grammarsMultiBaseOk 判合法（grammars 侧真实口径，与 engines/foreign 的
  // 「必须以 / 结尾」相反——错误文案字面与实现不一致，此处钉实现口径）
  await expect(errorRow).toHaveCount(0);
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');

  // 应用 → 运行时 base 归一为 'https://a.test/grammars/' → manifest URL 带斜杠
  await applySettings(page);
  await closeSettings(page);
  await openJava(page, 'cdpx15', 'Hello.java');
  await expect
    .poll(
      () => aTestHits.filter((u) => u.endsWith('/grammars/manifest.json')).length,
      { timeout: 30_000, message: '等待运行时 custom base 的 manifest 请求' }
    )
    .toBeGreaterThan(0);
  for (const u of aTestHits.filter((x) => x.endsWith('/grammars/manifest.json'))) {
    // 未归一时 URL 形如 'https://a.test/grammarsmanifest.json'（无斜杠）→ 此处红
    expect(u, `运行时 base 归一补斜杠后的 manifest URL：${u}`).toBe('https://a.test/grammars/manifest.json');
  }
});

test('CDPX-16：engines custom 非法值应用后运行时回落缺省引擎域（custom 域零命中 + 缺省 jsdelivr 被请求）', async ({
  page
}) => {
  test.setTimeout(180_000);
  const customHits: string[] = [];
  const defaultHits: string[] = [];
  // 非法 custom 域（http 协议 → enginesHostOk 失败 → 归位空串 → 回落缺省）
  await page.route('**/cdn-engines.test/**', (route) => {
    customHits.push(route.request().url());
    return route.abort();
  });
  // 缺省引擎域（jsdelivr）：伺服 excalidraw stub（使引擎请求可观测且渲染成功）
  await page.route('**/cdn.jsdelivr.net/**', (route) => {
    defaultHits.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      headers: { ...ACAO },
      body: EXCALIDRAW_STUB
    });
  });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await page.getByLabel('图表引擎 CDN 档位').selectOption('custom');
  await page.getByLabel('图表引擎自定义地址').fill('http://cdn-engines.test/npm/');
  // 错误态可见（表单视图不阻断应用）
  await expect(
    page.locator('label:has(input[aria-label="图表引擎自定义地址"]) + .vv-settings-note[role="status"]')
  ).toBeVisible();
  await applySettings(page);
  await closeSettings(page);

  // 打开含 excalidraw 围栏的 md → 引擎 import 必须落缺省 jsdelivr 域
  await openDirText(page, 'cdpx16', 'diagram.md', MD_EXCALIDRAW);
  await openFile(page, 'diagram.md');
  await expect
    .poll(
      () => defaultHits.filter((u) => u.includes('/@excalidraw/utils@0.1.5/+esm')).length,
      { timeout: 60_000, message: '等待引擎 import 落缺省 jsdelivr 域' }
    )
    .toBeGreaterThan(0);
  // 引擎真从缺省域加载并出图（stub 探针标记）
  await expect(page.locator('.vv-markdown [data-cdn-host="default"]')).toBeVisible({ timeout: 60_000 });
  // 非法 custom 域零命中（运行时回落缺省，不拼非法 host）
  expect(customHits, '非法 engines custom 值不得拼进运行时 URL').toHaveLength(0);
});

test('CDPX-17：foreign custom 非法值应用并刷新后回落缺省资产链（非法域零命中 + 缺省 jsdelivr 资产域被请求）', async ({
  page
}) => {
  test.setTimeout(180_000);
  const customHits: string[] = [];
  const defaultHits: string[] = [];
  await page.route('**/x.test/**', (route) => {
    customHits.push(route.request().url());
    return route.abort();
  });
  await page.route('**/cdn.jsdelivr.net/**', (route) => {
    defaultHits.push(route.request().url());
    return route.abort();
  });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await page.getByLabel('外部文档资产 CDN 档位').selectOption('custom');
  await page.getByLabel('外部文档资产自定义地址').fill('not-a-url');
  await expect(
    page.locator('label:has(input[aria-label="外部文档资产自定义地址"]) + .vv-settings-note[role="status"]')
  ).toBeVisible();
  await applySettings(page);
  await closeSettings(page);
  // foreign 是装配级快照：保存后刷新生效
  await waitAppMounted(page);

  // 打开 pptx（真 PPTX 夹具运行时构造——presentation 组必拉 assets-standard 资产）
  const pptxBytes = realPptx(['CDPX-17 触发页']);
  await page.evaluate((bytes) => {
    const f = new File([new Uint8Array(bytes)], 'cdpx17.pptx', {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    });
    Object.defineProperty(f, 'webkitRelativePath', { value: 'cdpx17/cdpx17.pptx' });
    return (window as unknown as { __vvOpenDirImpl: (f: File[]) => void }).__vvOpenDirImpl([f]);
  }, [...pptxBytes]);
  await openFile(page, 'cdpx17.pptx');
  await expect
    .poll(
      () => defaultHits.filter((u) => u.includes('/npm/@file-viewer/')).length,
      { timeout: 60_000, message: '等待 foreign 资产请求落缺省 jsdelivr 链' }
    )
    .toBeGreaterThanOrEqual(1);
  // 非法 foreign 域零命中（回落缺省链，不拼非法 base）
  expect(customHits, '非法 foreign custom 值不得拼进运行时 URL').toHaveLength(0);
});

test('CDPX-18：版本信息面 / 「重新解析」钮 / cnWarn 的负向渲染条件——default·custom 档不出现版本行与重解析钮，非 cn 档不出现 cnWarn', async ({
  page
}) => {
  test.setTimeout(90_000);
  await abortDefaultCdnLayer(page);
  // 零外网：cn/unpkg 档的版本解析请求一律 abort
  await page.route('**/registry.npmmirror.com/**', (route) => route.abort());
  await page.route('**/unpkg.com/**', (route) => route.abort());
  const cnWarn = page.locator('.vv-settings-hint').filter({ hasText: '中国源需 npmmirror 白名单' });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  // default 档：版本行 / 重解析钮 / cnWarn 均不渲染（条件块未挂载——非 hidden 保留形态）
  await expect(versionRow(page)).toHaveCount(0);
  await expect(refreshButton(page)).toHaveCount(0);
  await expect(cnWarn).toHaveCount(0);
  // custom 档：同上（版本信息面只对 unpkg/cn 渲染）
  await selectCdnProfile(page, 'custom');
  await expect(versionRow(page)).toHaveCount(0);
  await expect(refreshButton(page)).toHaveCount(0);
  await expect(cnWarn).toHaveCount(0);
  // cn 档：版本行 + 重解析钮 + cnWarn 均渲染
  await selectCdnProfile(page, 'cn');
  await expect(versionRow(page)).toBeVisible();
  await expect(refreshButton(page)).toBeVisible();
  await expect(cnWarn).toBeVisible();
  // unpkg 档：版本行 + 重解析钮渲染，但 cnWarn 不渲染
  await selectCdnProfile(page, 'unpkg');
  await expect(versionRow(page)).toBeVisible();
  await expect(refreshButton(page)).toBeVisible();
  await expect(cnWarn).toHaveCount(0);
});

test('CDPX-19：草稿切档不应用 → 运行时不变（运行时层仍命中缺省 base，unpkg 运行时层零命中）', async ({
  page,
  request
}) => {
  test.setTimeout(120_000);
  const unpkgHits: string[] = [];
  const defaultHits: string[] = [];
  await abortDefaultCdnLayer(page, defaultHits);
  await mockOriginManifestWithoutJava(page, request);
  const javaWasm = await (await request.get('/grammars/java.wasm')).body();
  await mockUnpkg(page, { hits: unpkgHits, javaWasm });

  await page.goto('/');
  await waitAppMounted(page);
  await openCdnGroup(page);
  await selectCdnProfile(page, 'unpkg'); // 只切草稿，不应用
  // 草稿不落盘：已生效值不得变成 unpkg（未应用过则无 vviewer:settings 键）
  const persisted = await page.evaluate(() => {
    const raw = localStorage.getItem('vviewer:settings');
    const parsed = raw === null ? null : (JSON.parse(raw) as { cdn?: { grammars?: string } });
    return parsed?.cdn?.grammars ?? null;
  });
  expect(persisted, '草稿态不得落盘为 unpkg').not.toBe('unpkg');
  // 放弃草稿（脏态关闭确认条）——面板关闭后运行时仍按已生效值走
  await page.keyboard.press('Escape');
  await page.locator('.vv-sc-confirm').getByRole('button', { name: '放弃' }).click();
  await expect(page.locator('.vv-settings-center')).toHaveCount(0);

  // 打开 .java → 运行时 CDN 层仍命中构建期缺省 base，unpkg 运行时层零命中
  await openJava(page, 'cdpx19', 'Hello.java');
  await expect
    .poll(() => defaultHits.length, { timeout: 30_000, message: '等待缺省层 runtime 请求' })
    .toBeGreaterThan(0);
  expect(
    unpkgHits.filter((u) => u.endsWith('/grammars/manifest.json') || u.endsWith('/grammars/java.wasm')).length,
    '草稿未应用 → 运行时 CDN 层不得请求 unpkg'
  ).toBe(0);
});

// ---- Task 17（B-40 CDN 自定义域/全阻断补锚，CDPX-20/21）----

test('CDPX-20：foreign custom 域真资产端到端——镜像域伺服真实 assets-standard → pptx 落幻灯片面', async ({
  page
}, testInfo) => {
  test.setTimeout(240_000);
  testInfo.skip(testInfo.project.name !== 'chromium', '真网镜像面（桌面基准，FO 系同口径）');
  // 真网前置：镜像域的回源目标即真实 jsdelivr——不可达时对离线容错 skip（CDPX 域
  // 「零外网」约定外的唯一例外，例外理由在此显式钉：本锚的语义是「自定义域端到端
  // 成功面」，假字节伺服只能证明请求命中、证明不了资产装载成功）
  if (!(await realReachable('https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/package.json'))) {
    test.skip(true, '离线：真实 CDN 不可达');
  }
  const mirrorHits: string[] = [];
  // 镜像域：/viewer/<rest> → 回源真实 jsdelivr assets-standard@3.4.2 同路径
  //（fetchReal 模块级缓存 + 逐跳头剔除，realResources 机制复用）
  const mirror = page.route('**/foreign-mirror.test/**', async (route) => {
    const url = new URL(route.request().url());
    const rest = url.pathname.replace(/^\/viewer\//, '');
    mirrorHits.push(url.href);
    try {
      const res = await fetchReal(
        `https://cdn.jsdelivr.net/npm/@file-viewer/assets-standard@3.4.2/viewer/${rest}`
      );
      await route.fulfill({
        status: res.status,
        headers: {
          'content-type': res.headers['content-type'] ?? 'application/octet-stream',
          'access-control-allow-origin': '*'
        },
        body: res.body
      });
    } catch (err) {
      await route.fulfill({ status: 502, headers: { 'access-control-allow-origin': '*' }, body: String(err) });
    }
  });
  // 缺省 jsdelivr foreign 域全 abort：镜像命中即证明资产**全部**来自自定义域（零兜底）
  await page.route('**/cdn.jsdelivr.net/**', (route) => route.abort());

  await page.goto('/');
  await waitAppMounted(page);
  // foreign custom 档：保存 → 刷新生效（装配级快照语义，CDNP-04 同流程）
  await setForeignCdnCustom(page, 'https://foreign-mirror.test/viewer/');
  await page.reload();
  await waitAppMounted(page);

  await openDirBytes(page, 'cdpx20', 'cdpx20.pptx', realPptx(['CDPX-20 首页', 'CDPX-20 次页']));
  await openFile(page, 'cdpx20.pptx');

  // 真实资产经镜像域装载成功：presentation 引擎逐页幻灯片（成功面 = 404 伺服的
  // CDNP-04 之上的增量锚：自定义域不但被命中，还能完整承载 foreign 资产链）
  const host = page.locator('.vv-viewer-host');
  await expect(host.locator('.pptx-viewer-shell')).toBeVisible({ timeout: 120_000 });
  await expect(host.locator('.slide').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.vv-error-card')).toHaveCount(0);
  await mirror;
  expect(
    mirrorHits.some((u) => u.includes('/vendor/')),
    `镜像域资产命中（实得 ${JSON.stringify(mirrorHits.slice(0, 5))}…）`
  ).toBe(true);
});

test('CDPX-21：foreign 全阻断——资产组收口引导失败错误卡、零资产组照常渲染（阻断面双向锚）', async ({
  page
}) => {
  test.setTimeout(120_000);
  // jsdelivr 全 abort（foreign 资产唯一缺省域，e2e 构建无 env 注入）：
  // ① 零资产组（email/epub/ofd 随 dist 打包）不受阻断影响——eml 照常渲染（阻断
  //    不误伤无外呼渲染器）；
  // ② 资产组（presentation→assets-standard pptx worker）收口为引导失败错误卡
  //    （FOM-CDN-01 同款「foreign worker bootstrap failed」归因串）
  await page.route('**/cdn.jsdelivr.net/**', (route) => route.abort());

  const EML = [
    'From: CDPX Probe <probe@example.invalid>',
    'To: CDPX Receiver <receiver@example.invalid>',
    'Subject: CDPX-21 blocked-mail',
    'Date: Mon, 02 Jan 2006 15:04:05 -0700',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'CDPX-21 body text.',
    ''
  ].join('\n');
  await page.goto('/');
  await waitAppMounted(page);
  // 两文件一次注入（__vvOpenDirImpl 同 label 二次注入会同 storeId 去重吞掉第二批
  // ——FOM 系 injectDir 单批多文件惯例）
  await injectDir(page, [
    { name: 'blocked.eml', content: EML, type: 'text/plain' },
    {
      name: 'blocked.pptx',
      content: '',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      b64: Buffer.from(realPptx(['CDPX-21 触发页'])).toString('base64')
    }
  ]);

  // ① 零资产组照常渲染（阻断面负向控制——若阻断误伤无外呼渲染器即红）
  await openFile(page, 'blocked.eml');
  const host = page.locator('.vv-viewer-host');
  await expect(host.locator('.email-viewer')).toBeVisible({ timeout: 45_000 });
  await expect(host.locator('.email-header h2')).toHaveText('CDPX-21 blocked-mail');

  // ② 资产组收口错误卡（worker 不可达 → 引擎诊断错误 → dispatcher 错误卡）。
  // detail 形态随引擎诊断通道而异（pptx 引擎自有 worker 失败面两态「PPTX Worker
  // 启动失败。」/「PPTX Worker 运行失败。」——viewer.js 实查，阻断下实测命中运行
  // 态条；wordperfect 走桥接层 'foreign worker bootstrap failed'——FOM-CDN-01 已锚
  // 后者归因），此处钉「失败有界收口」本体：卡在、detail 非空且指向 worker、引擎壳缺席
  await openFile(page, 'blocked.pptx');
  const card = host.locator('.vv-error-card');
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.locator('.vv-error-detail')).toHaveText(/Worker/i, { timeout: 15_000 });
  await expect(host.locator('.pptx-viewer-shell')).toHaveCount(0);
});
