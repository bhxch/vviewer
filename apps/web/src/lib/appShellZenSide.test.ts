// appShellZenSide.test.ts — AppShell zen 目录侧（spec A §4.2/§8）源码契约：
// ① 非 toggleZen 路径退出 zen 时的 zenSide 复位（评审 important ⑩）；
// ② zen 目录浮钮随侧栏收边移动（评审 important ⑪）。
//
// 根 vitest 无 svelte 插件，AppShell 不可挂载——按既有「源码契约断言」先例
// （appShellZenEsc.test.ts/appShellZenMobile.test.ts/appShellFontScroll.test.ts）
// 锁定接线；行为面由 e2e b-shell-toc（TOC-04/05）+ b-layout-zen 收口。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function readSrc(relFromWeb: string): string {
  return readFileSync(
    [`apps/web/${relFromWeb}`, relFromWeb].map((p) => resolve(p)).find((p) => existsSync(p))!,
    'utf8'
  );
}

const src = readSrc('src/lib/AppShell.svelte');
const css = src.slice(src.indexOf('<style>'));

describe('zen 退出的侧栏复位（评审 important ⑩：设置中心「重置专注模式」同样退出 zen）', () => {
  it('设置订阅内：zen 真跃迁（true→false）即走统一退出副作用层（非 toggleZen 路径亦不留残留）', () => {
    // 设置中心「重置专注模式」写 draft.layout.zen=false → 应用 → saveSettings →
    // onSettingsChanged 订阅 → settings 副本刷新。此路径不经 toggleZen，故须在订阅
    // 内走统一退出通道 applyZenExitEffects——否则 zenSide 残留（非 zen 态仍带
    // data-zen-side：重进 zen 自发开栏；非 zen 态首个 Esc 被 closeZenSide 吞掉），
    // 且进入 toast 残留至 4.5s 定时器到点、移动端 history.state.vvZen 守卫项仍在。
    // 旧值捕获（prevZen）须先于副本赋值（照 prevMermaidTheme 先例）；跃迁判定只在
    // 真发生 true→false 时触发——任意设置变更都触发会在守卫在位时误 history.back()。
    expect(src).toMatch(
      /const prevZen = settings\.layout\.zen;[\s\S]{0,600}?settings = s;[\s\S]{0,600}?if \(prevZen && !s\.layout\.zen\) applyZenExitEffects\(false\);/
    );
  });

  it('退出副作用层口径与 toggleZen 退出分支一致：只复位本态、不关抽屉（中性动作零回滚）', () => {
    // D-5：toggleZen 退出分支体已抽为 applyZenExitEffects（统一退出通道）——该层
    // 不得引入抽屉开合（关抽屉会违反「退出前开态还原」语义）
    const body = src.match(/function applyZenExitEffects\([\s\S]*?\n[ ]{2}\}/)?.[0] ?? '';
    expect(body).not.toBe('');
    expect(body).not.toContain('drawers =');
    expect(body).not.toContain('leftOpen');
    expect(body).not.toContain('rightOpen');
  });

  it('退出副作用层的复位仍在（两条路径都复位，无遗漏面）', () => {
    expect(src).toMatch(/zenSide = 'none';\s*clearTempTimers\(\);\s*dismissZenToast\(\);/);
  });
});

describe('zen 目录浮钮随侧栏收边（评审 important ⑪：position:fixed 锚视口缘压住目录条目）', () => {
  it('浮钮仍是 fixed 定位（基态形态不变）', () => {
    expect(css).toMatch(/\.vv-zen-toc-btn \{[^}]*position: fixed;/);
    expect(css).toMatch(/\.vv-zen-toc-left \{[^}]*left: 12px;/);
    expect(css).toMatch(/\.vv-zen-toc-right \{[^}]*right: 12px;/);
  });

  it('桌面档（>900px，两栏在流内）：对应侧开启即外移该侧浮钮（外移量=栏宽）', () => {
    expect(css).toMatch(
      /@media \(min-width: 901px\)[\s\S]{0,400}?\.vv-zen-toc-left\[data-zen-open='1'\] \{\s*left: calc\(var\(--vv-side-w, 260px\) \+ 12px\);/
    );
    expect(css).toMatch(
      /@media \(min-width: 901px\)[\s\S]{0,600}?\.vv-zen-toc-right\[data-zen-open='1'\] \{\s*right: calc\(var\(--vv-right-w, 230px\) \+ 12px\);/
    );
  });

  it('抽屉档（≤900px 左栏 / ≤600px 右栏）：覆盖式抽屉 → 外移量=抽屉宽', () => {
    expect(css).toMatch(
      /@media \(max-width: 900px\)[\s\S]{0,300}?\.vv-zen-toc-left\[data-zen-open='1'\] \{\s*left: calc\(min\(80vw, 300px\) \+ 12px\);/
    );
    expect(css).toMatch(
      /@media \(max-width: 600px\)[\s\S]{0,300}?\.vv-zen-toc-right\[data-zen-open='1'\] \{\s*right: calc\(min\(80vw, 300px\) \+ 12px\);/
    );
  });

  it('开关态经按钮自属性 data-zen-open 表达（**不用兄弟选择器 `~`**——Svelte 的 css_unused_selector 分析判其未用并从产物剪除，实测规则消失）', () => {
    expect(src).toMatch(/vv-zen-toc-left[\s\S]{0,400}?data-zen-open=\{zenSide === 'left' \? '1' : undefined\}/);
    expect(src).toMatch(/vv-zen-toc-right[\s\S]{0,400}?data-zen-open=\{zenSide === 'right' \? '1' : undefined\}/);
    expect(css).not.toMatch(/~\s*\.vv-zen-toc-(left|right)/);
  });

  it('栏宽变量内联在浮钮上（浮钮与 aside 是兄弟节点——aside 上的变量取不到）', () => {
    expect(src).toMatch(
      /class="vv-zen-toc-btn vv-zen-toc-left"[\s\S]{0,400}?style="--vv-side-w: \{leftW\}px; --vv-right-w: \{rightW\}px"/
    );
  });
});
