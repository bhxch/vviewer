import { resolve } from '$app/paths';
import type { Reroute } from '@sveltejs/kit/hooks';

/**
 * SvelteKit reroute 钩子：单页查看器只有 `/` 一条路由（全部会话状态存于本地存储），
 * 静态托管 SPA fallback（adapter-static fallback: 'index.html'）会把任意导航路径
 * 交给同一应用壳。此前未知路径经 kit 路由解析落默认 404 页——在线与离线深链均
 * 不出壳（PWA NavigationRoute 离线兜底的 index.html 也被 404 页吃掉，PWA-11）。
 *
 * base 感知（`paths.base` / VV_BASE_PATH 子路径托管，如 `/vviewer`）：`resolve('/')`
 * 给出带 base 的根路径（base='' → '/'，base='/vviewer' → '/vviewer/'），与
 * highlightClient.ts 同一 base-aware 先例。reroute 返回的 pathname 必须仍带 base——
 * 核过 kit 3.5.3 源码：客户端 get_url_path 对 reroute 结果做 `slice(base.length)`
 * 取内部路由路径（'/vviewer/'.slice(8) === '/'），服务端 respond.js 先校验
 * `resolved_path.startsWith(base)` 再剥离 base（返回裸 '/' 会不满足前缀直接 404）。
 *
 * reroute 只改写「内部路由解析所用 URL」（浏览器地址栏保留原路径，深链语义不丢），
 * 非 ROOT 路径统一路由到 ROOT 的应用壳；查询串/哈希不参与 pathname 判定。
 * 边界：preview 静态服务器下未知 `/api/*` 或 `/_app/*` 路径也会被改写并返回 200
 * 应用壳（非 404）；API 面由 SW denylist / 服务端路由优先保证。
 */
const ROOT = resolve('/');

/** 纯路径归一（导出供单测直测 base 非空形态）：根路径不改写，其余一律回落 root。
 * base 非空时无尾斜杠根路径 `/<base>` 也回落 `ROOT`（`/<base>/` 经 kit 归一）。 */
export function reroutePath(pathname: string, root: string): string | undefined {
  return pathname === root ? undefined : root;
}

export const reroute: Reroute = ({ url }) => reroutePath(url.pathname, ROOT);
