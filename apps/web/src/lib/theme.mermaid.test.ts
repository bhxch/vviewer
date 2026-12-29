// theme.mermaid.test.ts — mermaid 主题映射与外观派发（Task 5，spec §2.3）。
// 映射纯函数主测在此（apps/web/src/lib/theme.ts 单一来源）；render-text 侧不持副本，
// 注入通道透传断言见 packages/vviewer-render-text/src/markdown/pipeline.mermaidTheme.test.ts。
import { expect, it } from 'vitest';
import { applyAppearanceFromSettings, resolveMermaidTheme } from './theme';
import type { MermaidTheme } from '@bhxch/vviewer-render-diagram';
import type { Settings } from './stores/settings';
import { DEFAULT_LAYOUT } from './layout';

it('resolveMermaidTheme 映射：dark→dark，light→default', () => {
  expect(resolveMermaidTheme('dark')).toBe('dark');
  expect(resolveMermaidTheme('light')).toBe('default');
});

/** 最小 Settings 构造（未覆盖字段取与 stores/settings DEFAULTS 一致的合法值）。 */
function settings(over: Partial<Settings> = {}): Settings {
  return {
    themeMode: 'light',
    appearanceLight: 'default',
    appearanceDark: 'default',
    codeThemeLight: 'onelight',
    codeThemeDark: 'serika-dark',
    excludedPatterns: [],
    autoRefresh: true,
    codeWordWrap: false,
    computePolicy: 'auto',
    diagrams: { krokiHost: '', krokiVia: 'client', mermaidTheme: 'auto', modes: {}, renderers: {} },
    fonts: { uiFamily: '', uiSize: 16, codeFamily: '', codeSize: 13 },
    iconThemes: { theme: 'none', scopes: { tree: true, tabs: false, quickOpen: false, search: false } },
    layout: { ...DEFAULT_LAYOUT },
    storage: { remoteDownloadConfirmMb: 512 },
    cdn: { grammars: 'default', grammarsCustom: '', engines: 'default', enginesCustom: '', foreign: 'default', foreignCustom: '' },
    gplRenderers: { base: '' },
    rendererDefaults: {},
    locale: 'zh-CN',
    reduceMotion: 'system',
    markdown: { externalImages: 'manual', externalImagesAllowlist: [] },
    ...over
  };
}

it('applyAppearanceFromSettings 派发 vv:appearance-applied：detail.mermaidTheme 随生效亮暗（Task 6 注入器/markdownRenderer 同源消费）', () => {
  const seen: Array<MermaidTheme | undefined> = [];
  const on = (ev: Event): void => {
    seen.push((ev as CustomEvent<{ mermaidTheme?: MermaidTheme }>).detail?.mermaidTheme);
  };
  document.addEventListener('vv:appearance-applied', on);
  try {
    applyAppearanceFromSettings(settings({ themeMode: 'dark' }));
    expect(seen).toEqual(['dark']);
    applyAppearanceFromSettings(settings({ themeMode: 'light' }));
    expect(seen).toEqual(['dark', 'default']);
  } finally {
    document.removeEventListener('vv:appearance-applied', on);
  }
});

it('用户显式 mermaidTheme（非 auto）：外观切换派发用户主题值（spec §9.2，显式设置不被亮暗联动覆盖回 default/dark）', () => {
  const seen: Array<MermaidTheme | undefined> = [];
  const on = (ev: Event): void => {
    seen.push((ev as CustomEvent<{ mermaidTheme?: MermaidTheme }>).detail?.mermaidTheme);
  };
  document.addEventListener('vv:appearance-applied', on);
  try {
    applyAppearanceFromSettings(settings({ themeMode: 'dark', diagrams: { krokiHost: '', krokiVia: 'client', mermaidTheme: 'forest', modes: {}, renderers: {} } }));
    expect(seen).toEqual(['forest']);
  } finally {
    document.removeEventListener('vv:appearance-applied', on);
  }
});
