// tokenBootstrap.test.ts — `?token=` URL 引导参数读取/剥离（残余收口 D3，修
// docs/spec-deviations.md #2）纯模块直测：锁定「非空 token 才生效 / 同步
// replaceState 只剥 token+server 两参（保留 path/hash/其余 query）/ 非法 server
// （javascript:·ftp:·不可解析串）不连接 / 合法 server 经 core 归一 / 缺省回落
// 同源 / origin 非 http(s) 放弃 / 重复调用幂等（第二次返回 null）」。replaceState
// 经 spy 观察（透传真件时 jsdom 应用后 location 可观测——spy 须在用例自身的
// URL 铺设之后创建，铺设的 replaceState 不计入断言）。
import { describe, expect, it, vi, afterEach } from 'vitest';
import { takeTokenBootstrap, type TokenBootstrapIssue } from './tokenBootstrap';

const ORIGIN = window.location.origin;

/** history.replaceState 透传 spy（jsdom 真件包裹：调用计数 + jsdom 应用 URL） */
function spyReplaceState(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(window.history, 'replaceState');
}

afterEach(() => {
  vi.restoreAllMocks();
  // 用例间互不串味：把 location 复位为无参形态（此时 spy 已还原，真件执行）
  window.history.replaceState(null, '', '/');
});

describe('takeTokenBootstrap（D3 ?token= URL 引导读取/剥离）', () => {
  it('非空 token 缺省 server：base=同源 origin，replaceState 同步剥离且保留其余 query 与 hash', () => {
    window.history.replaceState(null, '', '/some/path?token=T&keep=1#frag');
    const spy = spyReplaceState();
    const boot = takeTokenBootstrap(window.location);
    expect(boot).toEqual({ base: ORIGIN, token: 'T' });
    // 剥离同步发生在返回前：仅移除 token/server 两参，path/hash/其余 query 原样
    expect(spy).toHaveBeenCalledTimes(1);
    const calledUrl = spy.mock.calls[0]![2] as string;
    expect(calledUrl).toContain('/some/path');
    expect(calledUrl).toContain('keep=1');
    expect(calledUrl).toContain('#frag');
    expect(calledUrl).not.toContain('token=');
    expect(calledUrl).not.toContain('server=');
    // jsdom 已应用：location 实际干净
    expect(window.location.search).toBe('?keep=1');
    expect(window.location.hash).toBe('#frag');
    expect(window.location.pathname).toBe('/some/path');
  });

  it('无 token 参数：返回 null 且不动 URL（replaceState 零调用）', () => {
    window.history.replaceState(null, '', '/?keep=1');
    const spy = spyReplaceState();
    expect(takeTokenBootstrap(window.location)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?keep=1');
  });

  it('空/纯空白 token：返回 null 且不动 URL（spec 触发条件 = 非空 token）', () => {
    window.history.replaceState(null, '', '/?token=');
    let spy = spyReplaceState();
    expect(takeTokenBootstrap(window.location)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/?token=%20');
    spy = spyReplaceState();
    spy.mockClear(); // spyOn 复用既有实例：清掉上一段铺设（第二次 replaceState）的计数
    expect(takeTokenBootstrap(window.location)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    // 无 token 不剥离：URL 原样保留（含空白 token 参数本身）
    expect(window.location.search).toBe('?token=%20');
  });

  it('非法 server（javascript:）不连接：null + invalid-server 提示，URL 仍被剥离', () => {
    window.history.replaceState(null, '', '/?token=T&server=javascript:alert(1)');
    const spy = spyReplaceState();
    const issues: TokenBootstrapIssue[] = [];
    expect(takeTokenBootstrap(window.location, (i) => issues.push(i))).toBeNull();
    expect(issues).toEqual(['invalid-server']);
    // 剥离先于 server 校验：失败形态 URL 也必须干净（token 不残留）
    expect(spy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
  });

  it('非法 server（ftp: 与不可解析串）不连接：null + invalid-server', () => {
    const issues: TokenBootstrapIssue[] = [];
    window.history.replaceState(null, '', '/?token=T&server=ftp://x');
    expect(takeTokenBootstrap(window.location, (i) => issues.push(i))).toBeNull();
    window.history.replaceState(null, '', '/?token=T&server=not%20a%20url');
    expect(takeTokenBootstrap(window.location, (i) => issues.push(i))).toBeNull();
    // 缺 scheme 的裸 host:port 同样不连接（?server= 契约要求显式 http/https——
    // 静默补 http:// 是降级面，连接表单的宽容归一不适用于 URL 参数通道）
    window.history.replaceState(null, '', '/?token=T&server=127.0.0.1:9001');
    expect(takeTokenBootstrap(window.location, (i) => issues.push(i))).toBeNull();
    expect(issues).toEqual(['invalid-server', 'invalid-server', 'invalid-server']);
    expect(window.location.search).toBe('');
  });

  it('合法 http(s) server：经 core normalizeServerBase 归一（去尾斜杠/剥 /api 尾段）', () => {
    window.history.replaceState(null, '', '/?token=T&server=http://127.0.0.1:9001/');
    expect(takeTokenBootstrap(window.location)).toEqual({
      base: 'http://127.0.0.1:9001',
      token: 'T'
    });
    window.history.replaceState(null, '', '/?token=T&server=https://srv.example.com/api');
    expect(takeTokenBootstrap(window.location)).toEqual({
      base: 'https://srv.example.com',
      token: 'T'
    });
    // 两次调用各剥一次：URL 最终干净（server 段两形态均已移除）
    expect(window.location.search).toBe('');
  });

  it('server 空值视同缺失：回落同源 origin', () => {
    window.history.replaceState(null, '', '/?token=T&server=');
    expect(takeTokenBootstrap(window.location)).toEqual({ base: ORIGIN, token: 'T' });
    expect(window.location.search).toBe('');
  });

  it('origin 非 http/https（file: 等）：null + unsupported-origin，URL 仍被剥离', () => {
    const issues: TokenBootstrapIssue[] = [];
    // 直构 loc 形参（jsdom 无法落在 file: 协议）；href/origin/protocol 与真实
    // file: 页面同形（origin 为字符串 'null'）。jsdom 真件对跨 origin 的
    // replaceState 拒绝（SecurityError——真浏览器同源恒合法），本用例改记率型
    // spy：只断言剥离 URL 的计算，不落 jsdom location。
    const loc = {
      href: 'file:///srv/app/index.html?token=T',
      origin: 'null',
      protocol: 'file:'
    };
    const spy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    expect(takeTokenBootstrap(loc, (i) => issues.push(i))).toBeNull();
    expect(issues).toEqual(['unsupported-origin']);
    expect(spy).toHaveBeenCalledTimes(1);
    const calledUrl = spy.mock.calls[0]![2] as string;
    expect(calledUrl).toBe('file:///srv/app/index.html');
  });

  it('重复调用幂等：剥离后同一 loc 再调返回 null（token 已不在 URL）', () => {
    window.history.replaceState(null, '', '/?token=T');
    expect(takeTokenBootstrap(window.location)).toEqual({ base: ORIGIN, token: 'T' });
    expect(takeTokenBootstrap(window.location)).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('token 值 trim 后回传：URL 编码与首尾空白不进连接凭据', () => {
    window.history.replaceState(null, '', '/?token=%20abc%20');
    expect(takeTokenBootstrap(window.location)).toEqual({ base: ORIGIN, token: 'abc' });
  });
});
