// blockedImageTitle.test.ts — L1 族③（closure Task 11）：外域拦截 img title
// setter 缝单测。
//
// 缝形态（错误卡文案族缝同构）：包内**英文缺省** + `setBlockedExternalImageTitle(
// getter | null)` 单缝 + 稳定访问函数 blockedExternalImageTitle；apps/web 与
// apps/vscode 两端各注入各自目录值（catalogs `sanitize.blockedImageTitle` 键域，
// 双端对称）。getter 为读取时刻求值纪律——注入函数体内现取当下 locale 译文。
//
// 断言面：
// ① 缺省英文（独立消费方缺省，非显示面契约）；
// ② 注入 zh 求值：逐字节比对双端 catalogs sanitize.blockedImageTitle zh 值（即被
//    替换的包内中文字面量「已拦截外部图片：{host}」）；
// ③ null 解绑；
// ④ DOM：sanitizeHtml 产物 img title 读缝求值（BUG-17 拦截面——sanitizeHtml.test.ts
//    的既有 zh 断言组以文件级 zh 注入承接装配现实，本文件只锚缝本体）。
import { afterEach, describe, expect, it } from 'vitest';
import { blockedExternalImageTitle, sanitizeHtml, setBlockedExternalImageTitle } from '../src/sanitize';

afterEach(() => {
  setBlockedExternalImageTitle(null); // 模块级缝用后即清：缺省态不泄漏
});

describe('blockedExternalImageTitle：缺省英文（包独立消费缺省，非显示面契约）', () => {
  it('英文缺省（{host} 槽插值）', () => {
    expect(blockedExternalImageTitle('tracker.example.com')).toBe('External image blocked: tracker.example.com');
  });
});

describe('setBlockedExternalImageTitle：注入 zh getter 求值（读取时刻求值纪律）', () => {
  it('注入后 zh 求值（与被替换的包内中文字面量逐字节等价）', () => {
    setBlockedExternalImageTitle((host) => `已拦截外部图片：${host}`);
    expect(blockedExternalImageTitle('tracker.example.com')).toBe('已拦截外部图片：tracker.example.com');
  });

  it('getter 读取时刻求值：注入后改闭包变量再求值取新值（locale 切换生效语义）', () => {
    let tpl = (host: string) => `External image blocked: ${host}`;
    setBlockedExternalImageTitle((host) => tpl(host));
    expect(blockedExternalImageTitle('a.example')).toBe('External image blocked: a.example');
    tpl = (host) => `已拦截外部图片：${host}`;
    expect(blockedExternalImageTitle('a.example')).toBe('已拦截外部图片：a.example');
  });

  it('null 解绑恢复缺省英文', () => {
    setBlockedExternalImageTitle((host) => `已拦截外部图片：${host}`);
    expect(blockedExternalImageTitle('a.example')).toBe('已拦截外部图片：a.example');
    setBlockedExternalImageTitle(null);
    expect(blockedExternalImageTitle('a.example')).toBe('External image blocked: a.example');
  });
});

describe('sanitizeHtml DOM：拦截 img title 读缝求值（BUG-17 面）', () => {
  it('缺省英文 title', () => {
    const out = sanitizeHtml('<img src="https://evil.example/pic.png">', {
      externalImage: { policy: 'blocked', allowlist: [] }
    });
    expect(out).toContain('title="External image blocked: evil.example"');
  });

  it('注入 zh 后 title 与原中文逐字节等价（装配恒注入 → zh 渲染输出零变化）', () => {
    setBlockedExternalImageTitle((host) => `已拦截外部图片：${host}`);
    const out = sanitizeHtml('<img src="https://evil.example/pic.png">', {
      externalImage: { policy: 'blocked', allowlist: [] }
    });
    expect(out).toContain('title="已拦截外部图片：evil.example"');
  });
});
