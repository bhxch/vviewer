/**
 * SW 产物层路由解析共享 helper（**非 spec 文件**）。
 *
 * 抽出背景（docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md
 * Task 29 / design §10.1）：`b-sw-runtime-cache.spec.ts` 内的产物层解析器三件套
 * （`parseRoutes` / `resolveRoute` / `literalPrefix` + `RouteRow` 类型）是**纯函数**、
 * 零副作用、零域特有假设 → 零逻辑改动抽出成独立 helper，供产物层路由断言跨 spec 复用。
 *
 * **导入口径**（与 `docs/e2e/README.md` §3.2 第 7 条同源）：
 * - **helper 文件（不带 `.spec.` / `.test.`）可跨 spec 导入**——既有形态：
 *   `b-stream-resilience-helpers.ts`（SCAN/JVL/DEG 三域共用）、
 *   `b-markdown-html-docs-helpers.ts`、`helpers.ts` / `drawer.ts` / `settings-center.ts`。
 * - **spec 文件之间不可互相导入**——spec 顶层即注册用例，跨 spec import 会重复注册并
 *   污染报告（该禁令由 eslint `no-restricted-imports` 机器化，见 plan Task 38）。
 * 本文件**不带 `.spec.`** → Playwright 默认 `testMatch` 不收 → 不影响 `--list` 的
 * files 计数（`tools/e2e-list-guard.mjs` 的守恒口径不受影响）。
 *
 * **本文件是产物层解析器，不是运行时装置**：假静态服务器、合成探针、产物内 BUILD_REVISION
 * 改写等**域特有装置**仍留在各自 spec 内自建（口径见 docs/e2e/sw-runtime-cache.md §2.3）。
 */

/** 产物层路由表的一行（`registerRoute` 调用解析结果） */
export interface RouteRow {
  kind: 'navigation' | 'cache';
  /** 正则源码（不含首尾斜杠） */
  source: string;
  /** 处理器构造名（CacheFirst / NavigationRoute） */
  handler: string;
  cacheName: string | null;
  /** 路由方法（产物里为 "GET"） */
  method: string | null;
  /** CacheableResponsePlugin 的 statuses 白名单 */
  statuses: number[] | null;
  /** ExpirationPlugin 的 maxEntries */
  maxEntries: number | null;
  /** ExpirationPlugin 的 purgeOnQuotaError */
  purgeOnQuotaError: boolean | null;
}

/**
 * 解析构建产物 sw.js 的 registerRoute 调用表（含 plugins 段与 method 参数）。
 * 压缩产物的命名空间字母随打包变化，故一律按「new <ns>.<Ctor>(」形态匹配，不写死字母。
 *
 * **静默失配加固**：解析依赖产物里的三种字面量形态（`registerRoute(` / `cacheName:"` /
 * `CacheableResponsePlugin({statuses:[`）——workbox 升级改压缩形态时解析器会**静默失配**
 * （失效模式是「解析到 0 条路由」而非明确报错，下游断言随之恒空/恒红且难定位）。
 * 故解析到 0 条时**显式抛错**，把「形态失配」当场暴露成明确错误。
 */
export function parseRoutes(sw: string): RouteRow[] {
  const rows: RouteRow[] = [];
  const KEY = 'registerRoute(';
  const NAV = /^new\s+[A-Za-z_$][\w$]*\.NavigationRoute\(/;
  const CTOR = /^,\s*new\s+[A-Za-z_$][\w$]*\.([A-Za-z][\w$]*)\(/;
  let idx = 0;
  for (;;) {
    const at = sw.indexOf(KEY, idx);
    if (at === -1) break;
    const j = at + KEY.length;
    if (NAV.test(sw.slice(j, j + 80))) {
      rows.push({
        kind: 'navigation',
        source: '',
        handler: 'NavigationRoute',
        cacheName: null,
        method: null,
        statuses: null,
        maxEntries: null,
        purgeOnQuotaError: null
      });
      idx = j + 1;
      continue;
    }
    if (sw[j] !== '/') {
      idx = j + 1;
      continue;
    }
    let k = j + 1;
    let source = '';
    // 字符类 [..] 内的 '/' 不是正则结束符（评审修复引入的排除正则含 [^/]+）——
    // 提取循环补字符类状态，类内 '/' 不截断
    let inClass = false;
    while (k < sw.length) {
      const ch = sw[k] as string;
      if (ch === '\\') {
        source += ch + (sw[k + 1] ?? '');
        k += 2;
        continue;
      }
      if (ch === '[' && !inClass) inClass = true;
      else if (ch === ']' && inClass) inClass = false;
      else if (ch === '/' && !inClass) break;
      source += ch;
      k += 1;
    }
    const tail = sw.slice(k + 1, k + 600);
    const ctor = CTOR.exec(tail);
    const cm = /cacheName:"([^"]+)"/.exec(tail);
    const st = /CacheableResponsePlugin\(\{statuses:\[([^\]]*)\]\}/.exec(tail);
    const me = /ExpirationPlugin\(\{maxEntries:(\d+)/.exec(tail);
    const po = /purgeOnQuotaError:(!0|!1|true|false)/.exec(tail);
    const method = /,"([A-Z]+)"\)/.exec(tail);
    rows.push({
      kind: 'cache',
      source,
      handler: ctor?.[1] ?? '?',
      cacheName: cm?.[1] ?? null,
      method: method?.[1] ?? null,
      statuses: st ? (st[1] ?? '').split(',').map((s) => Number(s.trim())) : null,
      maxEntries: me ? Number(me[1]) : null,
      purgeOnQuotaError: po ? po[1] === '!0' || po[1] === 'true' : null
    });
    idx = k + 1;
  }
  if (rows.length === 0) {
    throw new Error(
      'sw.js 解析到 0 条 registerRoute 路由：产物形态已变（workbox 升级改压缩形态等）导致解析器静默失配——此处显式抛错，避免下游断言恒空/恒红而无明确报错'
    );
  }
  return rows;
}

/**
 * 按 workbox 的匹配语义解析首个命中路由（先匹配先赢）：
 * 正则对完整 URL（href）匹配；跨域请求必须从头匹配（workbox RegExpRoute：
 * 跨域且 match.index !== 0 时不接管）。
 *
 * **「跨域且」这个限定是承重语义，不得简化**（迁出时的原注释原文照录，见上）：
 * `index === 0` **只是跨域时的附加条件**，**同源不要求**（同源分支只看正则是否命中）。
 * grammar 路由的 pattern 是路径型（`/\/grammars\/.*\.wasm$/`，不锚 host），对同源 URL
 * （如 `http://127.0.0.1:4173/grammars/bash.wasm`）的匹配位置**不为 0**——同源命中靠的
 * 正是「同源不要求 index===0」。若有人据注释把实现收紧成**无条件** `index === 0`，
 * 同源 `/grammars/` 用例不再命中（产物层「同源命中 / 跨域不命中」对照用例直接红）。
 */
export function resolveRoute(
  rows: RouteRow[],
  url: string,
  origin: string
): RouteRow | null {
  const u = new URL(url);
  for (const r of rows) {
    if (r.kind !== 'cache') continue;
    const m = new RegExp(r.source).exec(u.href);
    if (!m) continue;
    if (u.origin !== origin && m.index !== 0) continue;
    return r;
  }
  return null;
}

/**
 * 绝对 URL 路由的「字面前缀」：按正则源码逐字符扫描——转义字符（\x）按字面取，
 * 遇到未转义的正则元字符即止。例：`^https:\/\/cdn\.jsdelivr\.net\/npm\/.*`
 * → 字面前缀 `https://cdn.jsdelivr.net/npm/`（末尾 `.*` 为通配，不入前缀）。
 * 用于「元字符已转义、按字面匹配」的判定，不依赖任何特定主机的启发式。
 */
export function literalPrefix(source: string): string | null {
  if (!source.startsWith('^')) return null;
  let out = '';
  let i = 1;
  for (; i < source.length; i += 1) {
    const ch = source[i] as string;
    if (ch === '\\') {
      out += source[i + 1] ?? '';
      i += 1;
      continue;
    }
    if ('.*+?()[]{}|^$'.includes(ch)) break;
    out += ch;
  }
  return out.startsWith('http') ? out : null;
}
