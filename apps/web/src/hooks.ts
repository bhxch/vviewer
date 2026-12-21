import type { Reroute } from '@sveltejs/kit/hooks';

/**
 * SvelteKit reroute 钩子：单页查看器只有 `/` 一条路由（全部会话状态存于本地存储），
 * 静态托管 SPA fallback（adapter-static fallback: 'index.html'）会把任意导航路径
 * 交给同一应用壳。此前未知路径经 kit 路由解析落默认 404 页——在线与离线深链均
 * 不出壳（PWA NavigationRoute 离线兜底的 index.html 也被 404 页吃掉，PWA-11）。
 *
 * reroute 只改写「内部路由解析所用 URL」（浏览器地址栏保留原路径，深链语义不丢），
 * 非 `/` 路径统一路由到 `/` 的 AppShell。
 */
export const reroute: Reroute = ({ url }) => {
  return url.pathname === '/' ? undefined : '/';
};
