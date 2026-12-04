// check-pwa-build.mjs —— PWA build 产物断言（Task 1，M7）：sw.js / manifest.webmanifest
// 存在、图标齐全、工作箱 precache 条目 > 10、运行时缓存策略就位。
// 由 apps/web 的 build 脚本在 vite build 之后自动执行，产物缺失即 build 失败。
// 脆弱性（遗留 T2）：sw.js 断言按"压缩后的 workbox generateSW 输出"逐字匹配
// （url:"…" 键不带引号、cacheName:"vv-grammars-…"）——workbox 升级若改输出格式，
// 本脚本会误报失败（fail-safe 方向：断言变严不会漏放坏产物）。m7.spec 的
// caches 断言（precache 名 + 条目数，走真实 Cache API）作运行期兜底。
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const build = fileURLToPath(new URL('../build/', import.meta.url));
const fail = (msg) => {
  console.error(`[check-pwa-build] ✗ ${msg}`);
  process.exit(1);
};

for (const f of [
  'sw.js',
  'manifest.webmanifest',
  'icons/pwa-192.png',
  'icons/pwa-512.png',
  'icons/pwa-maskable-192.png',
  'icons/pwa-maskable-512.png'
]) {
  if (!existsSync(`${build}/${f}`)) fail(`缺少产物 ${f}`);
}

const manifest = JSON.parse(readFileSync(`${build}/manifest.webmanifest`, 'utf8'));
if (manifest.name !== 'vviewer') fail(`manifest.name 应为 vviewer，实际 ${manifest.name}`);
if (manifest.display !== 'standalone') fail('manifest.display 应为 standalone');
const icons = manifest.icons ?? [];
if (
  icons.length !== 4
  || !icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')
  || !icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')
  || !icons.some((i) => i.sizes === '192x192' && i.purpose === 'maskable')
  || !icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')
) {
  fail(`manifest.icons 应含 192/512 的 any+maskable 四项，实际 ${JSON.stringify(icons)}`);
}

const sw = readFileSync(`${build}/sw.js`, 'utf8');
// 产物为压缩后的 workbox generateSW 输出：precache 清单形如 {url:"...",revision:"..."}（键不带引号）
const precacheUrls = [...sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]);
if (precacheUrls.length <= 10) {
  fail(`工作箱 precache 条目应 > 10，实际 ${precacheUrls.length}`);
}
// BUG-15 硬断言：index.html 必须在 precache（NavigationRoute 的
// createHandlerBoundToURL 要求），否则 sw.js 求值期抛 non-precached-url，
// 导航兜底与运行时缓存路由全部静默丢失（离线 reload 落 chrome-error 的根因）
if (!precacheUrls.includes('index.html')) {
  fail('precache 清单缺少 index.html（导航兜底将失效，离线不可用）');
}
// index.html 只有 additionalManifestEntries 单一来源（vite.config globPatterns
// 已排除 html）：恰出现 1 次。glob 回归抓到它会形成同 URL 双 revision 条目，
// workbox 不去重 → SW 求值期 add-to-cache-list-conflicting-entries → 完全死 SW
const indexEntries = precacheUrls.filter((u) => u === 'index.html').length;
if (indexEntries !== 1) {
  fail(`precache 中 index.html 应恰好出现 1 次，实际 ${indexEntries}（重复条目将触发 add-to-cache-list-conflicting-entries 死 SW）`);
}
// NavigationRoute 须真实注册（压缩产物形如 registerRoute(new e.NavigationRoute(...)）
if (!/registerRoute\(new [a-zA-Z]+\.NavigationRoute\(/.test(sw)) {
  fail('sw.js 缺少 NavigationRoute 注册（离线导航兜底未生成）');
}
// cacheName 拼构建修订号（vite.config BUILD_REVISION，构建期确定）：断言前缀即可，
// 修订号每次构建刷新，sw.js 内形如 cacheName:"vv-grammars-0.1.0-xxx"
for (const [name] of [
  ['vv-grammars'],
  ['vv-queries'],
  ['vv-runtime'], // BUG-06 配套：/web-tree-sitter.wasm 的 CacheFirst（主线程预热通道）
  ['vv-diagram-svgbob'], // spec §7：svgbob 前端 wasm 引擎 CacheFirst（重构丢规则时构建期拦截）
  ['vv-worker-wasm'], // 残余 A7：worker 图同源 wasm（rpgp/mp4v-decoder/ts tree-sitter）CacheFirst（同上拦截）
  ['vv-cdn-engines'], // spec §6：CDN 图表引擎（jsdelivr +esm）CacheFirst（同上拦截）
  ['vv-foreign-assets'] // spec §6.2 计划 3 Task 3：foreign 渲染资产（assets-* CDN 直链 + 同源预留槽）CacheFirst（同上拦截）
]) {
  if (!sw.includes(`cacheName:"${name}-`)) fail(`sw.js 缺少运行时缓存 ${name}-<revision>`);
}
if (!sw.includes('registerRoute')) fail('sw.js 缺少 registerRoute（运行时缓存未生成）');
const revision = sw.match(/cacheName:"vv-grammars-([^"]+)"/)?.[1];
if (!revision) fail('sw.js 运行时缓存 cacheName 缺少构建修订号');

console.log(
  `[check-pwa-build] ✓ sw.js + manifest.webmanifest + icons 齐全，precache ${precacheUrls.length} 条，运行时缓存 vv-grammars/vv-queries@${revision} 就位`
);
