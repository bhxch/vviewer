// blockedImageTitle.test.ts — L1 族③（closure Task 11）：外域拦截 img title
// setter 缝单测。
//
// 缝形态（错误卡文案族缝同构）：包内**英文缺省** + `setBlockedExternalImageTitle(
// getter | null)` 单缝 + 稳定访问函数 blockedExternalImageTitle；apps/web 与
// apps/vscode 两端各注入各自目录值（catalogs `sanitize.blockedImageTitle` 键域，
// 双端对称）。getter 为读取时刻求值纪律——注入函数体内现取当下 locale 译文。
//
// 断言面（候选3/C3 裁决：zh 值断言迁 app 侧 packageUiTexts.test.ts 直读 catalog，
// 包内不留同源 zh 值表——包测试不得 import apps，值表漂移风险的机制化正解）：
// ① 缺省英文（独立消费方缺省，非显示面契约）；
// ② getter 机制：读取时刻求值 / null 解绑（sentinel 值注入，非目录值）；
// ③ DOM：sanitizeHtml 产物 img title 读缝求值（BUG-17 拦截面——缺省英文 +
//    sentinel 注入两态；值面归 app 侧）。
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

describe('setBlockedExternalImageTitle：注入 getter 机制（sentinel 值；zh 值面归 app 侧锚）', () => {
  it('getter 读取时刻求值：注入后改闭包变量再求值取新值（locale 切换生效语义）', () => {
    let tpl = (host: string) => `SENTINEL-title-a: ${host}`;
    setBlockedExternalImageTitle((host) => tpl(host));
    expect(blockedExternalImageTitle('a.example')).toBe('SENTINEL-title-a: a.example');
    tpl = (host) => `SENTINEL-title-b: ${host}`;
    expect(blockedExternalImageTitle('a.example')).toBe('SENTINEL-title-b: a.example');
  });

  it('null 解绑恢复缺省英文（注 sentinel → 解绑 → 回缺省）', () => {
    setBlockedExternalImageTitle((host) => `SENTINEL-title: ${host}`);
    expect(blockedExternalImageTitle('a.example')).toBe('SENTINEL-title: a.example');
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

  it('注入非缺省值后 title 渲染注入值（DOM 接线读缝求值；zh 值面归 app 侧锚）', () => {
    setBlockedExternalImageTitle((host) => `SENTINEL-blocked: ${host}`);
    const out = sanitizeHtml('<img src="https://evil.example/pic.png">', {
      externalImage: { policy: 'blocked', allowlist: [] }
    });
    expect(out).toContain('title="SENTINEL-blocked: evil.example"');
  });
});
