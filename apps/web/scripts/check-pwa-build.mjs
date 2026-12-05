// check-pwa-build.mjs —— PWA build 产物断言（Task 1，M7）：sw.js / manifest.webmanifest
// 存在、图标齐全、工作箱 precache 条目 > 10、运行时缓存策略就位。
// 由 apps/web 的 build 脚本在 vite build 之后自动执行，产物缺失即 build 失败。
// 脆弱性（遗留 T2）：sw.js 断言按"压缩后的 workbox generateSW 输出"逐字匹配
// （url:"…" 键不带引号、cacheName:"vv-grammars-…"）——workbox 升级若改输出格式，
// 本脚本会误报失败（fail-safe 方向：断言变严不会漏放坏产物）。m7.spec 的
// caches 断言（precache 名 + 条目数，走真实 Cache API）作运行期兜底。
import { existsSync, readFileSync, statSync } from 'node:fs';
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
// B-1：precache **字节总量**闸。此前 precache 侧只有「条目数 > 10」与 workbox 的
// 单文件 2MiB 上限，**无总量闸**——而 tools/diagram-budget.mjs 只统计
// `diagram-engines*` / `git-engine*` 前缀的 chunk，其余进 precache 的 chunk
// （含 pako 3 的独立 chunk BDC_IGj3.js，25,460 B）**不被任何字节门计入**：
// 逐个都低于单文件上限，合起来却可无界膨胀。本条按 precache 清单逐条 stat
// 产物求和（清单 URL 相对 build 根），断总量上限。
//
// 阈值口径：按**现状留足余量**定（不拍贴着现状的数）——现状 12.02MiB
// （184 条），阈值 20MiB，余量约 1.66×。放宽理由：precache 是离线首装的
// 实际下载量，膨胀直接抬升用户首次离线可用成本；但门禁也不该因常规依赖
// 抖动（几个 chunk 换 hash）就红，故留约 2/3 余量。**不得放宽门禁**——
// 真超限即处置 precache 闭包（补 globIgnores）或减依赖。
const PRECACHE_TOTAL_BUDGET_BYTES = 20 * 1024 * 1024;
// 清单 URL 相对 build 根（workbox 产物形如 "index.html" / "_app/immutable/..."）；
// 以 '/' 开头者去掉前导斜杠（子路径托管 VV_BASE_PATH 下清单 URL 仍相对 sw.js 所在根）。
const precacheSizes = precacheUrls.map((u) => {
  const rel = u.replace(/^\/+/, '');
  const file = `${build}/${rel}`;
  if (!existsSync(file)) return { url: u, size: 0, missing: true };
  return { url: u, size: statSync(file).size, missing: false };
});
const missingPrecache = precacheSizes.filter((e) => e.missing);
if (missingPrecache.length > 0) {
  // 清单条目在产物面上不存在 = 清单与产物不同步（workbox 装的 URL 取不到），
  // 比总量超限更严重：离线取该资源直接 404。
  fail(
    `precache 清单有 ${missingPrecache.length} 条在产物面上不存在：\n` +
      missingPrecache.slice(0, 5).map((e) => `  ${e.url}`).join('\n')
  );
}
const precacheTotalBytes = precacheSizes.reduce((sum, e) => sum + e.size, 0);
const mib = (n) => (n / 1024 / 1024).toFixed(2);
if (precacheTotalBytes > PRECACHE_TOTAL_BUDGET_BYTES) {
  const worst = [...precacheSizes].sort((a, b) => b.size - a.size).slice(0, 10);
  console.error(
    `[check-pwa-build] ✗ precache 字节总量 ${mib(precacheTotalBytes)}MiB 超预算 ${mib(PRECACHE_TOTAL_BUDGET_BYTES)}MiB（${precacheUrls.length} 条）`
  );
  console.error('  体积降序前 10 条：');
  for (const e of worst) console.error(`  ${e.url} ${mib(e.size)}MiB`);
  console.error('处置：收 precache 闭包（vite.config 的 globIgnores）或减依赖——不得放宽门禁。');
  process.exit(1);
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
  `[check-pwa-build] ✓ sw.js + manifest.webmanifest + icons 齐全，precache ${precacheUrls.length} 条 / ${mib(precacheTotalBytes)}MiB（预算 ${mib(PRECACHE_TOTAL_BUDGET_BYTES)}MiB），运行时缓存 vv-grammars/vv-queries@${revision} 就位`
);
