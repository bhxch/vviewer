// gplRenderersAssembly.test.ts — GPL 可选 CAD / 3D 渲染器 viewer.ts 装配接线锚（Task 5）。
// 沿 foreignRenderers.test.ts 的「源序锚 + 镜像装配」双面形态：
// ① viewer.ts 源序：GPL 装配块位于 foreign 20 组 install 之后、codeRenderer install
//    之前，且带 browser 守卫（SSR 恒禁用，gplBase 装配期快照读一次）；
// ② fresh registry 全量镜像 viewer.ts 语句序（diagramFile + foreign 20 组 + 条件 GPL
//    两组 + code（启用时 withGltfCodeCandidate）+ 其它内置 + generated fallback）：
//    禁用 → 现状零变化（gltf→code、无 foreign-cad/model）；启用 → 33 扩展名归 GPL，
//    gltf 的 open-as 候选保留 code，其它归属不变（tsv 仍 foreign-spreadsheet）。
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRegistry, GENERATED_EXTENSIONS } from '@bhxch/vviewer-core';
import { codeRenderer } from '@bhxch/vviewer-render-text';
import { createDiagramFileRenderers } from '@bhxch/vviewer-render-text/diagramFile';
import { markdownRenderer } from '@bhxch/vviewer-markdown';
import { htmlRenderer } from '@bhxch/vviewer-render-text/html';
import { imageRenderer } from '@bhxch/vviewer-render-media';
import { avRenderer } from '@bhxch/vviewer-render-media/av';
import { pdfRenderer } from '@bhxch/vviewer-render-doc';
import { docxRenderer } from '@bhxch/vviewer-render-doc/docx';
import { xlsxRenderer } from '@bhxch/vviewer-render-doc/xlsx';
import { pptxRenderer } from '@bhxch/vviewer-render-doc/pptx';
import { hexRenderer } from '@bhxch/vviewer-render-binary';
import { archiveRenderer } from '@bhxch/vviewer-render-archive';
import { jsonlRenderer } from '@bhxch/vviewer-render-text/jsonl';
import { createForeignFileRenderers } from './foreignRenderers';
import { createGplForeignRenderers, withGltfCodeCandidate } from './gplRenderers';

const GPL_BASE = 'https://gpl.test/pkg/';

function readViewerSource(): string {
  for (const rel of ['apps/web/src/lib/viewer.ts', '../../apps/web/src/lib/viewer.ts', 'src/lib/viewer.ts']) {
    try {
      return readFileSync(resolve(process.cwd(), rel), 'utf8');
    } catch {
      /* 下一候选 */
    }
  }
  throw new Error('apps/web/src/lib/viewer.ts 不可达（装配序锚须在 monorepo 内运行）');
}

/**
 * 镜像 viewer.ts 安装语句序（gplBase = '' 为禁用形态）：
 * diagram → foreign 20 组 → GPL 两组（启用时）→ code（启用时 gltf 候选包装）→
 * 其它内置 → generated fallback。@file-viewer 渲染器本体不在此安装面（mount 懒加载）。
 */
function mirrorViewerInstallOrder(gplBase: string): ReturnType<typeof createRegistry> {
  const registry = createRegistry();
  for (const r of createDiagramFileRenderers({})) registry.install(r);
  for (const r of createForeignFileRenderers({ nestedDispatch: async () => {} })) registry.install(r);
  if (gplBase !== '') {
    for (const r of createGplForeignRenderers({ baseUrl: gplBase, nestedDispatch: async () => {} })) {
      registry.install(r);
    }
  }
  registry.install(gplBase !== '' ? withGltfCodeCandidate(codeRenderer) : codeRenderer);
  registry.install(markdownRenderer);
  registry.install(htmlRenderer);
  registry.install(imageRenderer);
  registry.install(avRenderer);
  registry.install(pdfRenderer);
  registry.install(docxRenderer);
  registry.install(xlsxRenderer);
  registry.install(pptxRenderer);
  registry.install(hexRenderer);
  registry.install(archiveRenderer);
  registry.install(jsonlRenderer);
  registry.installFallbackExtensions('code', GENERATED_EXTENSIONS);
  return registry;
}

describe('viewer.ts 源序锚（GPL 装配块）', () => {
  it('GPL 装配块位于 foreign 桥接 install 之后、codeRenderer install 之前，且带 browser 守卫', () => {
    const src = readViewerSource();
    const foreignAt = src.indexOf('createForeignFileRenderers({ nestedDispatch: foreignNestedDispatch })');
    const gplAt = src.indexOf(
      'createGplForeignRenderers({ baseUrl: gplBase, nestedDispatch: foreignNestedDispatch })'
    );
    const codeAt = src.indexOf(
      "registry.install(gplBase !== '' ? withGltfCodeCandidate(codeRenderer) : codeRenderer)"
    );
    expect(foreignAt).toBeGreaterThan(-1);
    expect(gplAt).toBeGreaterThan(foreignAt);
    expect(codeAt).toBeGreaterThan(gplAt);
    expect(src).toMatch(/const gplBase = browser \? resolveGplRenderersBase\(loadSettings\(\)\) : '';/);
    // 禁用形态不得保留裸 registry.install(codeRenderer) 旧行（否则启用/禁用两路并存）
    expect(src).not.toMatch(/^registry\.install\(codeRenderer\);$/m);
    // 装配周期快照：只在 GPL 块内读一次设置，不随 mount 现读
    expect(src.match(/resolveGplRenderersBase\(loadSettings\(\)\)/g)).toHaveLength(1);
  });
});

describe('镜像装配（禁用 / 启用两态）', () => {
  it('禁用：gltf 归 code、无 foreign-cad/model（现状零变化）', () => {
    const reg = mirrorViewerInstallOrder('');
    expect(reg.byExtension('gltf')?.id).toBe('code');
    expect(reg.byId('foreign-cad')).toBeUndefined();
    expect(reg.byId('foreign-model')).toBeUndefined();
    expect(reg.candidatesOf('gltf').map((r) => r.id)).toEqual(['code']);
    expect(reg.byExtension('dxf')).toBeUndefined();
    expect(reg.byExtension('glb')).toBeUndefined();
  });

  it('启用：33 扩展名归 GPL，gltf 的 open-as 候选含 code，其它归属不变', () => {
    const reg = mirrorViewerInstallOrder(GPL_BASE);
    expect(reg.byExtension('dxf')?.id).toBe('foreign-cad');
    expect(reg.byExtension('xps')?.id).toBe('foreign-cad');
    expect(reg.byExtension('glb')?.id).toBe('foreign-model');
    expect(reg.byExtension('gltf')?.id).toBe('foreign-model');
    expect(reg.byExtension('vtp')?.id).toBe('foreign-model');
    expect(reg.candidatesOf('gltf').map((r) => r.id)).toContain('code');
    expect(reg.candidatesOf('gltf').map((r) => r.id)).toEqual(['foreign-model', 'code']);
    // 其它归属不变（GPL 扩展名与既有 20 组/内置零交集，gltf 唯一兜底交集）
    expect(reg.byExtension('tsv')?.id).toBe('foreign-spreadsheet');
    expect(reg.byExtension('csv')?.id).toBe('foreign-spreadsheet');
    expect(reg.byExtension('txt')?.id).toBe('code');
    expect(reg.byId('foreign-cad')).toBeDefined();
    expect(reg.byId('foreign-model')).toBeDefined();
  });

  it('启用：偏好可把 gltf 切回 code（open-as 候选生效）；禁用时偏好不改归 code', () => {
    const enabled = mirrorViewerInstallOrder(GPL_BASE);
    enabled.setPreferenceResolver((ext) => (ext === 'gltf' ? 'code' : undefined));
    expect(enabled.byExtension('gltf')?.id).toBe('code');

    const disabled = mirrorViewerInstallOrder('');
    disabled.setPreferenceResolver(() => 'code');
    expect(disabled.byExtension('gltf')?.id).toBe('code');
  });
});
