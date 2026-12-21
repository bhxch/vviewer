/**
 * realResources — 真实外部资源抓取 helper（非 spec 文件；spec 自动收集面不含它）。
 *
 * 口径（spec 2026-12-21-e2e-real-resource-coverage §3.1 选定方案 B / §4.1）：
 * - 真实资源在**运行期按 URL 引入，不提交任何二进制**；
 * - Node 测试进程用 Playwright `request.newContext({ proxy })` 抓取真实 URL（本机走
 *   `HTTPS_PROXY` 等 env 代理，CI 无代理即直连），缓存后经 `page.route` 下发真实字节
 *   给浏览器——浏览器保持离线/确定性，贯穿完整产品管线；
 * - 网络不可达 → `realReachable` 返回 false 供 spec `test.skip(true, 原因)`；
 *   探测**只判网络可达**（任何 HTTP 响应都算可达），资源 404 必须让用例红而非被 skip
 *   掩盖。
 */
import { request, type APIRequestContext, type Page } from '@playwright/test';

/** 代理配置（`readProxyFromEnv` 产出；形如 `http://user:pass@host:port` 拆段）。 */
export interface ProxyConfig {
  /** 代理地址（`<protocol>//<host>:<port>`） */
  server: string;
  /** 用户名（若有；已 decodeURIComponent） */
  username?: string;
  /** 密码（若有；已 decodeURIComponent） */
  password?: string;
}

/** 一次真实资源抓取的结果（HTTP 错误状态照常返回，仅网络异常抛错）。 */
export interface RealResponse {
  /** 请求的 URL（缓存键；重定向跟随后的最终地址不入此字段） */
  url: string;
  /** HTTP 状态码（2xx/4xx/5xx 原样返回） */
  status: number;
  /** 响应头（原始小写键形态；`routeReal` 下发前再剔逐跳头） */
  headers: Record<string, string>;
  /** 响应体（已解压的原始字节） */
  body: Buffer;
}

/** 真实资源抓取选项。 */
export interface RealFetchOptions {
  /** 单次请求超时（ms，缺省 30_000） */
  timeoutMs?: number;
}

/** 真实资源抓取失败（含 URL 与底层原因；仅网络/超时等传输层异常，不含 HTTP 错误状态）。 */
export class RealResourceError extends Error {
  /** 失败的 URL */
  readonly url: string;

  constructor(url: string, cause: unknown) {
    const reason =
      cause instanceof Error
        ? cause.message
        : typeof cause === 'string'
          ? cause
          : (() => {
              try {
                return JSON.stringify(cause);
              } catch {
                return String(cause);
              }
            })();
    super(`真实资源抓取失败（${url}）：${reason}`, cause === undefined ? undefined : { cause });
    this.name = 'RealResourceError';
    this.url = url;
  }
}

/** 从 env 解析代理配置；无代理 env 返回 undefined（CI 直连）。 */
export function readProxyFromEnv(env: NodeJS.ProcessEnv = process.env): ProxyConfig | undefined {
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
    const raw = env[key]?.trim();
    if (!raw) continue;
    try {
      const normalized = raw.includes('://') ? raw : `http://${raw}`;
      const parsed = new URL(normalized);
      if (!parsed.hostname) continue;
      const proxy: ProxyConfig = { server: `${parsed.protocol}//${parsed.host}` };
      if (parsed.username) proxy.username = decodeURIComponent(parsed.username);
      if (parsed.password) proxy.password = decodeURIComponent(parsed.password);
      return proxy;
    } catch {
      // 该 env 值不可解析 → 试下一个候选变量
    }
  }
  return undefined;
}

/** 模块级单例 APIRequestContext（进程结束自然销毁）。 */
let contextPromise: Promise<APIRequestContext> | undefined;

function getContext(): Promise<APIRequestContext> {
  contextPromise ??= request.newContext({
    proxy: readProxyFromEnv(),
    maxRedirects: 20,
    timeout: 30_000
  });
  return contextPromise;
}

/** 模块级响应缓存 + in-flight 去重（同一 worker 进程内同 URL 只抓一次）。 */
const cache = new Map<string, Promise<RealResponse>>();

/** 清空/清单个真实资源响应缓存（测试用；不销毁请求上下文）。 */
export function clearRealCache(url?: string): void {
  if (url === undefined) cache.clear();
  else cache.delete(url);
}

async function doFetch(url: string, opts?: RealFetchOptions): Promise<RealResponse> {
  const timeout = opts?.timeoutMs ?? 30_000;
  try {
    const ctx = await getContext();
    const res = await ctx.get(url, { timeout });
    const body = await res.body();
    return { url, status: res.status(), headers: res.headers(), body };
  } catch (err) {
    if (err instanceof RealResourceError) throw err;
    throw new RealResourceError(url, err);
  }
}

/**
 * 抓取真实 URL（GET，跟随重定向，默认 30s 超时）。
 * 模块级缓存 + in-flight 去重；网络异常抛 `RealResourceError`（含 URL），HTTP 错误
 * 状态照常返回 `RealResponse`。失败不入缓存（后续调用可重试）。
 */
export async function fetchReal(url: string, opts?: RealFetchOptions): Promise<RealResponse> {
  const cached = cache.get(url);
  if (cached) return cached;
  const pending = doFetch(url, opts).catch((err: unknown) => {
    if (cache.get(url) === pending) cache.delete(url);
    throw err;
  });
  cache.set(url, pending);
  return pending;
}

/** 探测真实 URL 是否网络可达（短超时）：任何 HTTP 响应（含 4xx/5xx）即 true；抛错即 false。 */
export async function realReachable(url: string, timeoutMs = 10_000): Promise<boolean> {
  try {
    const res = await fetchReal(url, { timeoutMs });
    return res.status > 0;
  } catch {
    return false;
  }
}

/** `routeReal` 的匹配器：string=URL 前缀；RegExp=完整 URL；函数收 URL。 */
export type RealUrlMatcher = string | RegExp | ((url: URL) => boolean);

function toUrlPredicate(match: RealUrlMatcher): (url: URL) => boolean {
  if (typeof match === 'string') return (url) => url.href.startsWith(match);
  if (match instanceof RegExp) {
    const flags = match.flags.replace(/[gy]/g, '');
    const re = new RegExp(match.source, flags);
    return (url) => re.test(url.href);
  }
  return match;
}

/** 逐跳头（APIRequestContext 返回已解压 body，下发前必须剔除以免浏览器二次解码/长度不符）。 */
const HOP_BY_HOP_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive'
]);

function filterFulfillHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out;
}

/**
 * 注册 `page.route`：命中的请求用 `fetchReal` 抓真实响应并 `fulfill`（透传状态码与
 * 过滤后的响应头——保留 content-type/CORS 等，剔除逐跳头）；上游抓取失败时回 502
 * 让 UI 断言给出可见错误。返回命中日志（每次命中请求的 URL，按到达序）。
 */
export async function routeReal(
  page: Page,
  match: RealUrlMatcher,
  opts?: RealFetchOptions
): Promise<{ hits: string[] }> {
  const hits: string[] = [];
  await page.route(toUrlPredicate(match), async (route) => {
    const url = route.request().url();
    hits.push(url);
    let res: RealResponse;
    try {
      res = await fetchReal(url, opts);
    } catch (err) {
      await route.fulfill({
        status: 502,
        contentType: 'text/plain',
        body: String(err)
      });
      return;
    }
    // fulfill 移出 try：成功分支的 fulfill 抛错不得再落入 catch 触发二次 fulfill(502)
    await route.fulfill({
      status: res.status,
      headers: filterFulfillHeaders(res.headers),
      body: res.body
    });
  });
  return { hits };
}

/** 同 `routeReal`，前缀匹配形态（string 即前缀的显式别名）。 */
export async function routeRealPrefix(
  page: Page,
  prefix: string,
  opts?: RealFetchOptions
): Promise<{ hits: string[] }> {
  return routeReal(page, prefix, opts);
}
