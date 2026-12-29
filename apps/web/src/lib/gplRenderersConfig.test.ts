import { describe, expect, it } from 'vitest';
import {
  GPL_RENDERER_SPECS,
  gplRenderersBaseOk,
  normalizeGplRenderersBase,
  resolveGplRenderersBase
} from './gplRenderersConfig';

describe('GPL_RENDERER_SPECS', () => {
  it('exactly cad + model with fixed ids and extensions (33 unique)', () => {
    expect(GPL_RENDERER_SPECS.map((s) => s.kind)).toEqual(['cad', 'model']);
    expect(GPL_RENDERER_SPECS.map((s) => s.id)).toEqual(['foreign-cad', 'foreign-model']);
    expect(GPL_RENDERER_SPECS[0]!.extensions).toEqual(['dxf', 'dwg', 'dwf', 'dwfx', 'xps']);
    expect(GPL_RENDERER_SPECS[1]!.extensions).toHaveLength(28);
    const all = GPL_RENDERER_SPECS.flatMap((s) => s.extensions);
    expect(new Set(all).size).toBe(33);
    expect(GPL_RENDERER_SPECS.map((s) => s.exportName)).toEqual(['cadRenderer', 'modelRenderer']);
    expect(GPL_RENDERER_SPECS.map((s) => s.entry)).toEqual(['dist/cad/index.js', 'dist/model/index.js']);
  });
});

describe('gplRenderersBaseOk', () => {
  it('accepts empty (disabled), https dir URL, same-origin dir path', () => {
    for (const ok of ['', 'https://example.com/gpl-renderers/', 'https://cdn.example/gpl/', '/gpl-renderers/']) {
      expect(gplRenderersBaseOk(ok), ok).toBe(true);
    }
  });
  it('rejects unsafe or malformed values', () => {
    for (const bad of [
      ' ', 'https://example.com/gpl-renderers', 'http://example.com/gpl/', '//example.com/gpl/',
      'javascript:alert(1)/', 'data:text/javascript,1/', 'blob:https://x/y/', '/a b/', 'https://x/a?b=/',
      'https://x/a#b/', 'https://user:pw@x/a/', 'gpl-renderers/',
      '/gpl/?x=/', '/gpl/#frag/', '/a\\b/'
    ]) {
      expect(gplRenderersBaseOk(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('normalizeGplRenderersBase / resolveGplRenderersBase', () => {
  it('trims; returns valid string unchanged; invalid -> empty string', () => {
    expect(normalizeGplRenderersBase('  https://x/gpl/  ')).toBe('https://x/gpl/');
    expect(normalizeGplRenderersBase('/local/')).toBe('/local/');
    expect(normalizeGplRenderersBase('http://x/')).toBe('');
    expect(normalizeGplRenderersBase(42)).toBe('');
    expect(normalizeGplRenderersBase('')).toBe('');
  });
  it('resolve reads settings.gplRenderers.base through normalize', () => {
    expect(resolveGplRenderersBase({ gplRenderers: { base: 'https://x/gpl/' } })).toBe('https://x/gpl/');
    expect(resolveGplRenderersBase({ gplRenderers: { base: 'bad' } })).toBe('');
  });
});
