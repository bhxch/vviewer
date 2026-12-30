import { resolve } from '$app/paths';
import { browser } from '$app/env';

// kit 3 移除了 `$app/paths` 的 `base` 字符串导出：以 `resolve('/')` 求得
// 「<base>/」前缀（base='' 时为 '/'，子路径托管时为 '/<base>/'），静态资产
// URL（grammars/queries/runtime wasm）由它拼接，语义与 kit2 的 `${base}/...` 一致。
const baseUrl = resolve('/');
import {
  HighlightClient,
  deriveQueriesBaseFromEntryBase,
  queryDirAliasesForGrammar,
  queryInheritParents
} from '@bhxch/vviewer-highlight';
import {
  attachHighlightClient,
  detachHighlightClient,
  type CodeHighlightClient,
  type HighlightCallContext
} from '@bhxch/vviewer-render-text';
import {
  createComputeRouter,
  decodeHighlightResponse,
  encodeCanceled,
  remoteLanguageAdvertised,
  type ComputeRouter,
  type ComputeSource,
  type HighlightInterval
} from '@bhxch/vviewer-core';
import { resolveHighlightResult } from './computeResult';
import {
  assembleGrammarLayers,
  deriveQueriesBases,
  grammarManifestWarmUrls,
  grammarTableHas,
  grammarWarmUrl,
  resolveSameOriginGrammarBase,
  type MergedGrammarTable
} from './grammarLayers';
import { resolveGrammarCdnBases } from './cdnProfiles';
import { loadCapabilities, loadComputeLanguages, loadLastServer } from './openFlow.svelte';
import { hasHighlightComputeCapability } from './serverCapsCache';
import { translate as t } from './i18n/core';
import { loadSettings } from './stores/settings';
import {
  registerRecreateHighlightClient,
  shouldRecreateHighlightClient
} from './highlightRecreate';

/**
 * 应用级 HighlightClient 单例：随首个调用方惰性创建（viewer.ts 启动时预热），
 * 注入 render-text 的 codeRenderer；tab 切换经 cancelHighlight() 取消未完成请求。
 * 失败（如 worker 创建失败）保持 rejected，不重试——渲染端自行降级 hljs；
 * manifest 各层加载失败经 grammarLayers 跳层折叠，不再导致整体 rejected。
 *
 * M6：注入前经 compute router 路由——远程 store 文件（有服务端 path 语义）在
 * auto/remote 策略且服务器宣告高亮能力时（compute-highlight，或旧服务端兼容判据
 * compute + 非空 computeLanguages；auto 还须语言在非空宣告集合内）走
 * POST /api/compute/highlight，其余走本地 tree-sitter worker；结果统一带执行
 * 位置回调（状态栏指示）。
 * 注入语言不再路由豁免：服务端已接线 injections（阶段 1），auto 下注入语言
 * 同样走远程；显式 remote 仍远程。
 *
 * P2 资产三层解析链（spec §3）：grammar manifest 按同源 → 服务端 → CDN 逐层
 * fetch 并 first-wins 合并（grammarLayers.ts），条目 base 标明 wasm 来源层。
 * 服务端层为连接时快照——create() 随首次调用只跑一次，会话中新连接的服务器
 * 不会进入资产链，需刷新页面生效（compute 路由则实时读取，与此不同）。
 * CDN 层档位（spec C §3.2 Task 3）：settings.cdn.grammars 运行时解析（default 档
 * 回构建期 env 多基注入）——档位变更经 recreateHighlightClient({ force: true }) 重建（AppShell
 * 订阅 diff 接线；代际计数防在途旧 promise 落袋），服务端层仍为连接时快照。
 */

let clientPromise: Promise<HighlightClient> | null = null;
/** clientPromise 是否已落定（成功或失败）：cancelHighlight 的「迟到 cancelAll」防护开关 */
let clientSettled = false;
/** 创建期失败标志（spec E 修 3，重建门控三源之一）：ensureHighlightClient catch 置
 * true（attach null 终态）、成功落定置 false。显式动作（切渲染器/切语言）经 failed-态
 * 门控判定时读它——创建失败过门重建，健康态 no-op。 */
let creationFailed = false;
/** 代际计数（spec C §3.2 档位变更重建，Review Focus 2 竞态防线）：rebuild 时代递增，
 * 旧代际 create 的落定路径发现代际不符即废弃产物（dispose 不落袋）——防在途旧
 * promise 覆盖新 client 的 attach 面/语法清单。 */
let generation = 0;
/** 当前存活 client 实例（rebuild 时同步 dispose 旧实例；在途 promise 的产物由
 * 代际守卫废弃）。 */
let currentClient: HighlightClient | null = null;

/** 在途远程高亮的中止控制器（cancelHighlight 随 tab 切换一并 abort，不等无主响应）。 */
let remoteAbort: AbortController | null = null;

/** grammar manifest（create() 三层合并后缓存）：主线程预热 grammar wasm 查条目用（base 标来源层）。 */
let grammarManifest: MergedGrammarTable | null = null;

/**
 * 清单感知判定（spec E 修 2）：lang 是否在当前 grammar 合并表快照内（canonical 键
 * 或条目别名）。清单门消费方：withDebug 包装（hasLocalGrammar 注入面 + localFn
 * 门）与 MetaPanel 候选前置排序。manifest 未就绪（create 在途/rebuild 清窗）→
 * true fail-open——不拦，交 worker 链既有裁决（grammarTableHas 契约）。
 */
export function hasGrammar(lang: string): boolean {
  return grammarTableHas(grammarManifest, lang);
}

/** 已预热资产 URL：同一资产仅首个调用触发预热（控制权交接前监听/定时器不随调用累积） */
const warmedUrls = new Set<string>();
/** 已预热查询目录键（`<queriesBase>\0<lang>`）——每语言仅首调用发起一轮预热 */
const warmedQueryKeys = new Set<string>();
/** worker remoteQueryLoader 实际请求的查询文件集（与 core-parse 同口径） */
const QUERY_WARM_FILES = ['highlights.scm', 'injections.scm', 'tags.scm'] as const;

/**
 * 等待 SW 控制权就位后 resolve（controllerchange 或 10s 兜底）。
 * 等待条件是 controller 就位而非 ready：实测 ready（SW active）resolve 时
 * clientsClaim 的控制权尚未传播到本页（controller 仍 null），此刻 fetch 不经 SW；
 * controllerchange 后才真正受控。10s 兜底防 claim 缺失时永不预热（fetch 至多有
 * 浏览器 HTTP 缓存收益）。
 */
function afterServiceWorkerControl(): Promise<void> {
  return navigator.serviceWorker.ready.then(
    () =>
      new Promise<void>((resolve) => {
        if (navigator.serviceWorker.controller) return resolve();
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
        setTimeout(resolve, 10_000);
      })
  );
}

/**
 * 主线程预热高亮 wasm 资产（BUG-06 离线闭环的主通道）：grammar/runtime wasm 由
 * worker 内 fetch，Chrome 对 module worker 的控制语义实测不经页面 SW（路由已注册、
 * 主线程 fetch 即建缓存，worker fetch 则绕过）——主线程 fetch 是资产进入
 * vv-grammars 与 vv-runtime 运行时 CacheFirst 缓存的唯一通道，离线重开依赖此缓存。
 * 按 URL 幂等（warmedUrls）：稳定期 controller 在位直接 fetch 命中 CacheFirst。
 * 无 SW 注册时 ready 永挂，预热自然不执行。
 */
function warmHighlightAsset(url: string): void {
  if (!('serviceWorker' in navigator) || warmedUrls.has(url)) return;
  warmedUrls.add(url);
  void afterServiceWorkerControl()
    .then(() => fetch(url))
    .catch(() => {});
}

/**
 * 查询目录候选名：canonical 目录优先，缺失时回退 languages.json 的 grammar → 语言键别名目录
 *（与 worker remoteQueryLoader 同源：proto→protobuf、jinja2→jinja/nunjucks 等 16 个 grammar）。
 * 过滤非法目录段并去重保序。
 */
function candidateQueryDirs(dir: string): string[] {
  const out: string[] = [];
  for (const candidate of [dir, ...queryDirAliasesForGrammar(dir)]) {
    if (!candidate || out.includes(candidate) || /[\\/]/.test(candidate) || candidate.includes('..')) continue;
    out.push(candidate);
  }
  return out;
}

async function fetchQueryWarmFile(
  queriesBase: string,
  dir: string,
  file: string
): Promise<string | undefined> {
  try {
    const res = await fetch(`${queriesBase}${dir}/${file}`);
    if (!res.ok) return undefined;
    if ((res.headers.get('content-type') ?? '').includes('text/html')) return undefined;
    return await res.text();
  } catch {
    return undefined;
  }
}

/**
 * 主线程预热某语言的查询资产（spec §5.3：online 构建无同源 queries，PWA 需缓存
 * 访问过的 queries）。与 wasm 同因：module worker 内 fetch 不经页面 SW，首访未受控
 * 会话的 queries 不会进缓存 → 离线重开必缺；故由主线程按与 worker 相同的 sibling
 * queries base、目录别名回退与 `; inherits:` 闭包逐文件预热（进 vv-queries-* CacheFirst）。
 * 目录候选语义与 worker 一致：逐候选目录整组拉取三文件，首个含任一文件的目录胜出
 *（不跨目录拼接）；inherits 父目录同样走候选目录。按 `<queriesBase>\0<lang>` 幂等；
 * 仅 SW 可用时执行。
 */
function warmGrammarQueries(lang: string, entry: { base: string }): void {
  if (!('serviceWorker' in navigator)) return;
  const queriesBase = deriveQueriesBaseFromEntryBase(entry.base);
  if (!queriesBase) return;
  const warmKey = `${queriesBase}\u0000${lang}`;
  if (warmedQueryKeys.has(warmKey)) return;
  warmedQueryKeys.add(warmKey);
  void afterServiceWorkerControl()
    .then(async () => {
      const pending: string[] = [lang];
      const seen = new Set<string>();
      while (pending.length > 0) {
        const requested = pending.shift();
        if (!requested || seen.has(requested)) continue;
        const candidates = candidateQueryDirs(requested);
        if (candidates.length === 0) continue;
        seen.add(requested);
        let texts: Array<string | undefined> | null = null;
        for (const dir of candidates) {
          const fetched = await Promise.all(
            QUERY_WARM_FILES.map((file) => fetchQueryWarmFile(queriesBase, dir, file))
          );
          if (fetched.some((text) => text !== undefined)) {
            texts = fetched;
            break;
          }
        }
        if (!texts) continue;
        for (const text of texts) {
          if (!text) continue;
          for (const parent of queryInheritParents(text)) {
            if (!seen.has(parent)) pending.push(parent);
          }
        }
      }
    })
    .catch(() => {});
}

/** 预热用：按 canonical 键或别名解析合并表条目（别名请求也能预热到正确目录）。 */
function resolveGrammarEntryForWarm(
  rawLang: string
): { name: string; entry: MergedGrammarTable[string] } | null {
  const table = grammarManifest;
  if (!table) return null;
  const key = rawLang.toLowerCase();
  for (const [name, entry] of Object.entries(table)) {
    if (name.toLowerCase() === key) return { name, entry };
    if (entry.aliases?.some((a) => a.toLowerCase() === key)) return { name, entry };
  }
  return null;
}

/**
 * 惰性创建/获取单例；SSR 下返回 null（Worker 仅存在于浏览器端）。
 * 代际守卫（spec C §3.2 rebuild）：创建时刻的代际号捕获进 promise 闭包——rebuild
 * 后旧代际落定的产物废弃（dispose 不落袋不写状态），成功路径转发新代际 promise。
 */
export function ensureHighlightClient(): Promise<HighlightClient> | null {
  if (!browser) return null;
  if (!clientPromise) {
    const gen = generation;
    clientPromise = create(gen)
      .then((c) => {
        if (gen !== generation) {
          // 旧代际产物（rebuild 已发）：废弃不落袋——dispose 并转发新代际 client
          //（预热等旧持有者自然续接，不拿到废弃实例）
          try {
            c.dispose();
          } catch {
            /* 废弃路径 dispose 失败静默 */
          }
          return ensureHighlightClient() as Promise<HighlightClient>;
        }
        clientSettled = true;
        creationFailed = false; // 成功落定：清除创建期失败标志（重建门控三源之一归零）
        return c;
      })
      .catch((e: unknown) => {
        if (gen !== generation) {
          // 旧代际失败：新代际 create 已接管，不再走「attach null 解绑」通道
          //（会污染新代际的 attach 面）——warn 留痕后 rethrow 由既有持有者自接
          console.warn('[vviewer] stale highlight client creation failed (superseded by rebuild)', e);
          throw e;
        }
        // BUG-06 可观测：创建期失败（worker 创建等；manifest 各层失败已在 grammarLayers
        // 跳层折叠，不再走到这里）同样显式上报，不再零提示静默降级 hljs；
        // rethrow 保持既有 rejected 语义（不重试）
        console.error(`[vviewer] tree-sitter worker failed to load: ${e instanceof Error ? e.message : String(e)}`);
        // 同步放行渲染端 attach 等待者（render-text waitForAttachedClient）：
        // 创建失败即解绑，降级 hljs 路径不必等超时（attachHighlightClient(null) 语义）
        clientSettled = true;
        creationFailed = true; // 创建期失败标志（重建门控三源之一）：显式动作可过门重建
        attachHighlightClient(null);
        throw e;
      });
  }
  return clientPromise;
}

/**
 * 重建单点（spec E 修 3，原名 rebuildHighlightClient，更名 recreateHighlightClient 扩门）：CDN 档位变更传
 * { force: true }（manifest 是 create() 快照，档位变更无条件重建）；切渲染器/切语言
 * 的显式动作（neutral hook 触发面，highlightRecreate.ts 反转导入环）经 failed-态
 * 门控——健康 client + 显式动作 = no-op（门即限流器），任一 failed 态过门重建：
 * creationFailed（创建期失败，attach null 终态）/ currentClient 毒化（isInitFailed，
 * 无 client 视为 false）/ grammarManifest 空表（worker 健康、三层 manifest 全失败的
 * 不 reject 形态，spec §6 第 2 条；manifest null（在途/rebuild 清窗）不算空表）。
 *
 * 过门后先 detach 相位回 pending（dispose 之前——HL-09 族竞态防线，Review Focus 3）：
 * 重渲染的 waitForAttachedClient 挂起等**新** client，不拿已 dispose 旧实例；create
 * 失败经 ensureHighlightClient 既有 catch → attach(null) → failed 相位放行 → hljs。
 * 既有 rebuild 主体原样保留：dispose 旧 client（cancelAll+worker.terminate）+ 重置
 * 单例 + ensureHighlightClient() 重 create；代际计数防在途旧 promise 落袋覆盖新
 * client（CDN 层构建秒级创建窗口内二次切档/旧 create 落定均被代际守卫废弃）。
 */
export function recreateHighlightClient(opts?: { force?: boolean }): void {
  if (!browser) return;
  if (
    !shouldRecreateHighlightClient({
      force: opts?.force === true,
      creationFailed,
      clientInitFailed: currentClient?.isInitFailed() ?? false,
      grammarTableEmpty: grammarManifest !== null && Object.keys(grammarManifest).length === 0
    })
  ) {
    return; // 健康 client + 显式动作：no-op（门即限流器）
  }
  // 相位回 pending（在 dispose 前）：重渲染的 attach 等待者等新 client——不放行
  // waiters 本身，attach 成功时统一放行（超时放行/失败 failed 放行走既有兜底）
  detachHighlightClient();
  generation += 1;
  // 在途远程高亮一并中止（与 cancelHighlight 的 tab 切换同语义——销毁路径对称）：
  // 切档重建时在途的远程 fetch 跑完后响应只会落入已被替换的旧渲染管线（无主连接）
  remoteAbort?.abort();
  remoteAbort = null;
  const prevPromise = clientPromise;
  clientPromise = null;
  clientSettled = false;
  grammarManifest = null;
  if (currentClient) {
    try {
      currentClient.dispose(); // cancelAll + worker.terminate（client.ts dispose）
    } catch (e: unknown) {
      console.warn('[vviewer] stale highlight client dispose failed', e);
    }
    currentClient = null;
  }
  // 在途旧 promise：落定路径由代际守卫废弃（成功产物 dispose / 失败静默），此处
  // 仅消费防 unhandled rejection
  void prevPromise?.catch(() => {});
  void ensureHighlightClient();
}

/**
 * tab 切换时取消全部未完成高亮请求（client 尚未创建则无事可做）。
 * clientPromise 未决（创建期资产链在途）时**必须跳过**而非排队延迟 cancel：
 * CDN 层构建使创建窗口可达秒级，窗口内的 tab 切换排队的 cancelAll 会在 attach
 * 完成后落袋——误杀 attach 后新活动 tab 刚发出的首个合法 chunk 请求
 *（HighlightCanceledError → 泵按「用户已切走」停机且无重触发 → 永久「解析中…」，
 * HL-09 在 CDN 构建下实测 3/3 复现）。语义等价性：client 未创建必无在途 worker
 * 请求可取消；等待中的渲染端 attach 等待者由 destroyed 检查逐出自灭。
 */
export function cancelHighlight(): void {
  remoteAbort?.abort(); // 在途远程高亮一并中止（router 按 remote 失败折叠，auto 回退本地）
  remoteAbort = null;
  if (!clientPromise || !clientSettled) return;
  void clientPromise.then((c) => c.cancelAll()).catch(() => {});
}

/** E2E 观测用的最近一次高亮计时记录（__vv 前缀调试约定，生产无读取方）。 */
interface HighlightDebug {
  __vvHighlightClient?: HighlightClient;
  __vvLastHighlightMs?: number;
  __vvLastHighlightLang?: string;
  __vvLastHighlightOk?: boolean;
}

const computeRouterRemote = {
  base: () => loadLastServer()?.baseUrl ?? null,
  token: () => loadLastServer()?.token ?? null
};

/** 高亮远程能力判据（spec 2026-12-24 §5.6）：compute-highlight，或旧服务端
 * compute + 非空 computeLanguages；与 markdown/diagram 的 compute 判据解耦。 */
function hasHighlightCapability(): boolean {
  return hasHighlightComputeCapability(loadCapabilities(), loadComputeLanguages());
}

/** 应用侧 compute 路由单例：能力/策略/远程端点实时读取（连接与设置变化即时生效）。
 * M7 起同时供 viewer.ts 的 markdown 后端注入使用（保持 compute 判据不变）。 */
export const computeRouter: ComputeRouter = createComputeRouter({
  hasCompute: () => loadCapabilities().includes('compute'),
  policy: () => loadSettings().computePolicy,
  remote: computeRouterRemote
});

/** 高亮专用路由：能力判据用 hasHighlightCapability（区别于 computeRouter 的
 * compute 判据），routeHighlight 走本实例；markdown/diagram 仍走 computeRouter。 */
const highlightRouter: ComputeRouter = createComputeRouter({
  hasCompute: hasHighlightCapability,
  policy: () => loadSettings().computePolicy,
  remote: computeRouterRemote
});

/**
 * 远程高亮：POST /api/compute/highlight（Bearer），body {path, lang}。
 * 响应为紧凑编码 {intervals: [[s,e,ci]...], captures: [name...]}，
 * 经 decodeHighlightResponse 展开为 HighlightInterval[]。
 * 未连接服务器或无服务端 path 抛错——router 的 auto 会回退本地，
 * remote 策略如实报错（不静默回退）。
 */
async function remoteHighlight(
  src: ComputeSource,
  lang: string
): Promise<HighlightInterval[]> {
  const call = highlightRouter.remoteCall('/api/compute/highlight');
  if (!call) throw new Error(t('errors.highlight.noServer'));
  if (!src.path) throw new Error(t('errors.highlight.needsPath'));
  // 挂 tab 级 abort：cancelHighlight（tab 切换）时中止在途请求，不留无主连接
  const ac = new AbortController();
  remoteAbort = ac;
  try {
    const res = await fetch(call.url, {
      method: 'POST',
      headers: { ...call.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ path: src.path, lang }),
      signal: ac.signal
    });
    if (!res.ok) throw new Error(t('errors.highlight.http', { status: res.status }));
    return decodeHighlightResponse(await res.json());
  } finally {
    if (remoteAbort === ac) remoteAbort = null;
  }
}

/**
 * 给注入渲染端的 client 包一层计时 + compute 路由：highlight 先问 router
 * （本地 tree-sitter worker vs 远程端点），完成后把耗时与执行位置写入
 * window.__vvLastHighlight*（E2E 性能断言读它）。
 * 原始实例经 window.__vvHighlightClient 暴露（E2E 语言可用性探测用）——BUG-63
 * 兑现本注释与 HighlightDebug 的悬空声明：create() 单例装配点即挂载点。
 */
function withDebug(client: HighlightClient): CodeHighlightClient {
  const dbg = window as unknown as HighlightDebug;
  dbg.__vvHighlightClient = client;
  return {
    highlight(text, lang, ctx?: HighlightCallContext) {
      const t0 = performance.now();
      // 首次调用某语言时主线程预热其 grammar wasm 与 queries（进 vv-grammars-* /
      // vv-queries-* CacheFirst）；两预热函数均按 URL/键幂等，同语言重复调用为 no-op
      const warmEntry = resolveGrammarEntryForWarm(lang);
      if (warmEntry) {
        warmHighlightAsset(grammarWarmUrl(warmEntry.entry));
        warmGrammarQueries(warmEntry.name, warmEntry.entry);
      }
      const record = (ok: boolean): void => {
        dbg.__vvLastHighlightMs = performance.now() - t0;
        dbg.__vvLastHighlightLang = lang;
        dbg.__vvLastHighlightOk = ok;
      };
      const src = ctx?.src;
      const policy = loadSettings().computePolicy;
      // 装配 remoteFn 即"本调用尝试过远程"（policy 非 local，且具备高亮远程能力
      // spec §5.6：compute-highlight 或旧服务端 compute + 非空语言表；auto 下还须
      // 语言在服务端宣告集合内——空表视为集合未知，remoteLanguageAdvertised 放行
      // 先试远程；显式 remote 是用户选择，不做集合门控，失败如实错误卡片不静默
      // 降级）。服务端已接线 injections（阶段 1），auto 不再豁免注入语言。
      // auto 回退本地时 where 为 local，据此在状态栏之外补一条 console.warn 留痕。
      // 能力与语言表各只读一次（避免同一调用内反复访问 sessionStorage）。
      const computeLanguages = loadComputeLanguages();
      const remoteAttempted =
        !!src &&
        policy !== 'local' &&
        hasHighlightComputeCapability(loadCapabilities(), computeLanguages) &&
        (policy === 'remote' || remoteLanguageAdvertised(lang, new Set(computeLanguages)));
      // runRouted 从不 reject（失败折叠为 ok:false），onFulfilled 内统一回调；
      // 结果身份收敛进 resolveHighlightResult：取消重建 HighlightCanceledError
      //（render-text 以该类型静默丢弃），显式 remote 失败抛 RemoteComputeError
      //（render-text 以该类型显示错误卡，不降级 hljs）。
      // 清单感知门（spec E 修 2）落在 localFn 闭包内：routeHighlight 裁决先于门
      // ——远程可用不拦（远程优先），门只拦本地 worker 链的 doomed 往返。
      const localFn = (): Promise<HighlightInterval[]> => {
        // ctx.chunk 透传（spec §5.1 子文本窗口语义标注）：lazy chunk 调用的
        // text 即该窗口子文本，worker 侧仅作 debug 语义标注，区间仍相对 text
        if (!hasGrammar(lang)) {
          // 清单外：跳过注定失败的 worker 往返（worker manifest=同一合并表，
          // ok:false 必然）——折叠为普通本地失败 → resolveHighlightResult 抛普通
          // Error → renderCode 捕获走 hljs 兜底（并按 hasLocalGrammar 置降级注记）
          return Promise.reject(
            new Error(`[vviewer] lang '${lang}' not in grammar manifest, skipping local worker (manifest-aware gate)`)
          );
        }
        return client
          .highlight(text, lang, ctx?.chunk ? { chunk: ctx.chunk } : undefined)
          .catch((err: unknown) => {
            if (err instanceof Error && err.name === 'HighlightCanceled') throw encodeCanceled(err);
            throw err;
          });
      };
      return highlightRouter
        .routeHighlight(
          src ? { ...src, text } : { text },
          lang,
          localFn,
          // 服务端已接线 injections（阶段 1），auto 不再豁免注入语言：
          // remoteAttempted 即装配 remoteFn，无注入语言豁免。
          remoteAttempted ? (s, l) => remoteHighlight(s, l) : undefined
        )
        .then((res) => {
          ctx?.onWhere?.(res.where);
          record(res.ok);
          if (remoteAttempted && res.where === 'local') {
            // auto 回退：远程失败已由 router 折叠，本地高亮兜住可用性；
            // 状态栏 where 已回 local，这里补可观测痕迹（one-off 提示最小实现）
            console.warn(`[vviewer] remote highlight failed, fell back to local: ${res.error ?? 'unknown reason'}`);
          }
          return resolveHighlightResult(res);
        });
    },
    // 大纲/撤销面直连本地 worker client（code-outline Task 3 接线补齐）：T2 渲染端
    // 契约「真实 HighlightClient 均有 outline/cancelOutline」的前提是 attach 面透传
    // ——本包装此前只转发 highlight，可选鸭子被拆穿成恒 undefined → 大纲静默 []。
    // spec §2 非目标裁决「服务端大纲（compute 通道）不做」：不经 computeRouter 远程
    // 路由，与 highlight 的调试计时/预热面解耦，直通本地 worker 即终态。
    outline(text, lang) {
      return client.outline(text, lang);
    },
    cancelOutline(lang) {
      client.cancelOutline(lang);
    },
    // 清单感知判定注入口（spec E 修 2）：renderCode/renderCodeWindowed 经此取
    // 「本地 worker 能否解析 lang」——降级两态结构化注记（no-grammar-remote /
    // no-grammar-hljs）的判定基准；manifest 未就绪 fail-open（零行为变化）
    hasLocalGrammar(lang) {
      return hasGrammar(lang);
    }
  };
}

async function create(gen: number): Promise<HighlightClient> {
  // 三层资产解析链（spec §3）：同源 → 服务端（连接时快照，会话中新连接需刷新
  // 页面才进入资产链）→ CDN。各层失败跳层不阻塞；同名语言 first-wins 归更近层。
  // CDN 层 base 改运行时解析（spec C §3.2 Task 3）：settings.cdn 档位（default 档
  // 回构建期 env 注入值——vite define 静态替换；多基 `|` 分隔逐基展开为 cdn-p<i>
  // 子包层）。档位变更经 recreateHighlightClient() 重建（本函数以新代际号重跑）。
  const cdnBases = resolveGrammarCdnBases(loadSettings(), import.meta.env.VV_GRAMMAR_CDN ?? '');
  if (cdnBases === null) {
    // 防御性保留（应用链路不可达）：非法 custom 值先经 loadSettings → normalizeSettings
    // 归位为空串（stores/settings.ts:342，形态校验失败即归空，防手改 localStorage 注入
    // 畸形 URL），resolveGrammarCdnBases 因此走「custom + 空串」分支回落构建期缺省
    // base（cdnProfiles.ts:109），不产生 null。故此处 warn 不是「校验失败」的常态留痕，
    // 而是绕过归位防线时的兜底（CDN 层缺席 + 留痕）。归位防线不可移除。
    console.warn('[vviewer] custom grammar CDN bases failed validation; CDN layer omitted');
  }
  const serverBase = loadLastServer()?.baseUrl ?? null;
  const { grammars, layers } = await assembleGrammarLayers({
    sameOriginBase: resolveSameOriginGrammarBase(baseUrl),
    serverBase,
    cdnBase: cdnBases && cdnBases.length > 0 ? cdnBases : null
  });
  if (layers.length === 0) {
    // BUG-06 可观测：三层全部失败时本地 tree-sitter 必然全链不可用，显式留痕
    // （create 单例只跑一次，此 error 天然一次性；不 reject——hljs 降级仍可用）
    console.error('[vviewer] all three grammar asset layers failed (same-origin/server/CDN); local highlighting will fall back to hljs');
  }
  // 代际守卫（assemble 完成后、任何状态写入前）：rebuild 已发生即废弃本产物
  //（dispose 不 attach 不写 manifest——防旧 create 覆盖新代际的 attach 面与语法清单）
  if (gen !== generation) {
    throw new Error('highlight client creation superseded by rebuild');
  }
  grammarManifest = grammars;
  // 逐语言 queries base（sibling `queries/`，随条目来源层）：online 变体不落同源
  // `static/queries`，worker 只认单值 queriesBase 会对全部语言 404 → 全链回落 hljs；
  // 显式传 queriesBases 启用 core-parse 的 `map 命中 > entry.base 推导 > 单值回落` 链。
  const queriesBases = deriveQueriesBases(grammars);
  const worker = new Worker(new URL('./ts-worker.ts', import.meta.url), { type: 'module' });
  const client = new HighlightClient(
    worker,
    {
      grammars,
      grammarsBase: `${baseUrl}grammars/`, // 第 1 层缺省 base；合并表每条已带 base，实际不再回落
      queriesBase: `${baseUrl}queries/`, // 同源 queries 缺省/回落 base；online 下无该目录，实际由 queriesBases 接管
      queriesBases,
      // runtime 随 base：子路径托管（Pages）下 worker 内 Parser.init 按
      // locateFile(joinPath(runtimeDir, file)) 取 /<base>/web-tree-sitter.wasm，
      // 根绝对 '/' 在子路径下 404 → init 失败 → 全部高亮静默回退 hljs
      runtimeDir: baseUrl, // web-tree-sitter runtime 位于 static/web-tree-sitter.wasm（base='' 时即 '/'）
      // worker init 阶段探针开关（Task 9 spike 取证面）：?vvWorkerDebug=1 时各 init 阶段
      // （wasm fetch/queries/engine ready）经 init-progress 帧 → console.debug 留痕，用于
      // 定位 init 静默挂起；缺省 false——线上握手无 debug 键、零探针帧，协议行为不变
      debug: new URLSearchParams(location.search).has('vvWorkerDebug')
    },
    // BUG-06 可观测：worker 脚本/消息错误经显式标签上报——此前该类失败零提示
    // 静默降级 hljs，是「本地 tree-sitter 全链失效却无任何痕迹」的主要观测障碍
    (reason) => {
      console.error(`[vviewer] tree-sitter worker failed to load: ${reason}`);
    }
  );
  currentClient = client;
  attachHighlightClient(withDebug(client));
  // 预热 runtime wasm：同上，worker 内 fetch 不经 SW，主线程预热使其进 vv-runtime-*
  // CacheFirst（离线重开代码文件的 runtime 来源）
  warmHighlightAsset(`${baseUrl}web-tree-sitter.wasm`);
  // 预热各命中层 manifest：create() 启动期的 manifest fetch 早于 SW 接管（首访未受控），
  // 且 online 产物无同源 manifest 可 precache——控制权就位后再拉一次，使其进
  // vv-grammars-* CacheFirst，离线重开才能完成三层装配（spec §5.3 PWA 缓存）。
  for (const url of grammarManifestWarmUrls(grammars)) warmHighlightAsset(url);
  return client;
}

// neutral hook 注册（spec E 修 3，模块加载时单点接线）：tabsModel 的 setRendererOverride/
// setHighlightLang 经 requestHighlightRecreate() 触发显式动作重建——不直 import 本模块
//（导入环 tabsModel→highlightClient→openFlow.svelte→tabsModel 实查成立，hook 反转）
registerRecreateHighlightClient(recreateHighlightClient);
