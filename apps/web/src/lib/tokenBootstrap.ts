/**
 * tokenBootstrap.ts — `?token=` URL 引导参数的读取与剥离（残余收口 D3，修
 * docs/spec-deviations.md #2）：应用启动解析 location.search，存在非空 token 时
 * 立即（同步、在任何网络请求/DOM 消费之前）经 history.replaceState 剥离
 * token/server 两参数，返回 { base, token } 交启动接线（AppShell 组件实例化期）
 * 走既有 connectServer 通道（health → /api/ticket 预检 → lastServer 登记 →
 * store/树）。
 *
 * 纯 .ts 模块：无 runes、无 DOM 依赖（history 走全局，调用方守卫浏览器环境），
 * vitest 直测（tokenBootstrap.test.ts）；经 openFlow façade 再导出消费。
 *
 * 语义（spec D3 逐条）：
 * - 触发条件 = 非空 token（trim 后非空；空/纯空白 = 无引导，URL 原样不动）；
 * - 剥离只移除 token/server 两参，保留 path、hash 与其余 query；replaceState 在
 *   返回前同步执行——非法 server / 错误 token 等一切失败形态 URL 同样剥离
 *  （token 只允许存活在本函数的局部变量里）；
 * - server 仅接受显式 http:/https: 的可解析 URL，归一沿用 core 既有
 *   normalizeServerBase（去尾斜杠/剥 /api 尾段）；javascript: 等危险协议、
 *   不可解析串、缺 scheme 裸 host 一律非法 → 不连接 + 状态栏提示（invalid-server）
 *   ——「?server=」契约要求显式 scheme，静默补 http:// 是降级面，连接表单的
 *   宽容归一不适用于 URL 参数通道；
 * - server 缺失/空值 → base = 同源 loc.origin；origin 非 http/https（file:// 等
 *   无服务形态）→ 放弃引导 + 状态栏提示（unsupported-origin）。
 */
import { normalizeServerBase } from '@bhxch/vviewer-core';

/** 引导失败原因（调用方据此取状态栏提示文案；两种原因都不发起连接） */
export type TokenBootstrapIssue = 'invalid-server' | 'unsupported-origin';

/** 引导参数解析结果：base 为归一后的连接地址，token 已 trim。 */
export interface TokenBootstrap {
  base: string;
  token: string;
}

/**
 * 读取并剥离 URL 中的 token/server 引导参数（同步 replaceState）；无 token 返回
 * null。onIssue 可选承接两种失败原因（非法 server / 页面 origin 不支持），供
 * 调用方出状态栏提示——函数自身不依赖 i18n/DOM 提示通道（纯模块边界）。
 */
export function takeTokenBootstrap(
  loc: Pick<Location, 'href' | 'origin' | 'protocol'>,
  onIssue?: (issue: TokenBootstrapIssue) => void
): TokenBootstrap | null {
  let url: URL;
  try {
    url = new URL(loc.href);
  } catch {
    return null; // href 不可解析（理论不可达）：无参可剥，放弃引导
  }
  // 两参先读后删（删除前读值，顺序不可换）
  const token = (url.searchParams.get('token') ?? '').trim();
  const rawServer = (url.searchParams.get('server') ?? '').trim();
  if (token === '') return null; // 无 token：不剥离（spec 触发条件 = 非空 token）
  // 剥离先于 server 校验与返回：失败形态（非法 server/错误 token）URL 同样干净。
  // history.state 原样透传（zen 守卫等历史项状态不因剥离丢失）。
  url.searchParams.delete('token');
  url.searchParams.delete('server');
  history.replaceState(history.state, '', url.href);
  // server 参数：仅接受显式 http:/https: 可解析 URL → core 归一；其余非法 →
  // 不连接 + 提示（见头注契约说明）
  if (rawServer !== '') {
    let parsed: URL | null = null;
    try {
      parsed = new URL(rawServer);
    } catch {
      // 不可解析串：保持 null → 走 invalid-server 分支
    }
    if (parsed === null || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
      onIssue?.('invalid-server');
      return null;
    }
    return { base: normalizeServerBase(rawServer), token };
  }
  // 缺省 server：同源引导。origin 非 http/https（file:// 等无服务形态）→ 无可用
  // 连接目标，放弃并提示
  if (loc.protocol !== 'http:' && loc.protocol !== 'https:') {
    onIssue?.('unsupported-origin');
    return null;
  }
  return { base: loc.origin, token };
}
