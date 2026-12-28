// manifest.test.ts — 扩展清单的 nls 本地化契约（spec H 评审 minor ⑤）。
//
// VSCode 的清单文案走**其自身的 nls 机制**（`package.nls.json` 源语言 + `package.nls.<locale>.json`
// 变体 + 清单里的 `%key%` 占位）——与扩展运行时的 i18n 目录（`src/i18n/catalogs/`）是两套
// 独立机制：前者服务设置界面/命令面板，后者服务 webview 内的运行时文案。
//
// 本组断言：清单里的每个 `%key%` 占位都必须有英文与中文两份译文（缺一 → VSCode 显示
// 原始占位符；vsce 的 patchNLS 遇缺键即抛错）。
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVsixManifest, readSourceManifest } from '../scripts/gen-manifest.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(here, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')) as Record<
  string,
  unknown
>;
const nls = JSON.parse(fs.readFileSync(path.join(appDir, 'package.nls.json'), 'utf8')) as Record<
  string,
  string
>;
const nlsZh = JSON.parse(
  fs.readFileSync(path.join(appDir, 'package.nls.zh-cn.json'), 'utf8')
) as Record<string, string>;

/** 清单里的全部 %key% 占位键 */
function placeholderKeys(): string[] {
  const text = JSON.stringify(manifest);
  return [...new Set([...text.matchAll(/%([\w\d.]+)%/g)].map((m) => m[1]!))];
}

describe('清单 · nls 本地化', () => {
  it('清单含 nls 占位（命令标题 + 设置项 title/description）', () => {
    const keys = placeholderKeys();
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.some((k) => k.startsWith('command.'))).toBe(true);
    expect(keys.some((k) => k.startsWith('configuration.vviewer.'))).toBe(true);
  });

  it('每个占位都有英文译文（vsce 的 patchNLS 缺键即抛）', () => {
    for (const key of placeholderKeys()) {
      expect(nls[key], `缺英文译文：${key}`).toBeTruthy();
    }
  });

  it('每个占位都有中文译文（中文 VSCode 下不得显示原始占位符）', () => {
    for (const key of placeholderKeys()) {
      expect(nlsZh[key], `缺中文译文：${key}`).toBeTruthy();
    }
  });

  it('两份译文的键集一致（无孤立条目——漂移源）', () => {
    expect(Object.keys(nlsZh).sort()).toEqual(Object.keys(nls).sort());
  });

  it('英文译文中不含 CJK（源语言面）', () => {
    for (const [key, value] of Object.entries(nls)) {
      expect(value, `英文译文含 CJK：${key}`).not.toMatch(/[一-鿿]/);
    }
  });
});

describe('清单 · custom editor selector（F5 开发宿主须能接管文件）', () => {
  it('源清单的 customEditors[].selector 非空（评审 important ⑧：selector 只在构建产物清单生成 → F5 宿主不接管任何文件，README 调试步骤与人工冒烟清单无法执行）', () => {
    const editors = (manifest as { contributes?: { customEditors?: Array<{ selector?: unknown[] }> } })
      .contributes?.customEditors ?? [];
    expect(editors.length).toBeGreaterThan(0);
    for (const editor of editors) {
      expect(Array.isArray(editor.selector), 'selector 必须是数组').toBe(true);
      expect(editor.selector!.length, 'selector 不得为空（开发宿主据此认领文件）').toBeGreaterThan(0);
    }
  });

  it('selector 条目形如 { filenamePattern }（VSCode 认领面的唯一形态）', () => {
    const editors = (manifest as { contributes?: { customEditors?: Array<{ selector?: Array<Record<string, unknown>> }> } })
      .contributes?.customEditors ?? [];
    for (const editor of editors) {
      for (const entry of editor.selector ?? []) {
        expect(typeof entry.filenamePattern).toBe('string');
        expect((entry.filenamePattern as string).length).toBeGreaterThan(0);
      }
    }
  });
});

describe('清单 · activationEvents（WebviewPanelSerializer / custom editor 恢复链）', () => {
  it('源清单显式声明 onWebviewPanel 与 onCustomEditor（viewType 同源）', () => {
    const source = readSourceManifest();
    expect(source.activationEvents).toContain('onWebviewPanel:vviewer.viewer');
    expect(source.activationEvents).toContain('onCustomEditor:vviewer.viewer');
  });

  it('VSIX manifest 透传 activationEvents（并照常生成 selector）', () => {
    const source = readSourceManifest();
    const built = buildVsixManifest(source, { extensions: ['md'], owners: { md: 'markdown' } });
    expect(built.activationEvents).toEqual(source.activationEvents);
    const contributes = built.contributes as { customEditors: Array<{ selector: string[] }> };
    expect(contributes.customEditors[0]!.selector).toEqual(['*.md']);
  });

  it('变体隔离（Task 13）：offline 独立扩展 ID 与显示名，online 保留源 manifest displayName', () => {
    const source = readSourceManifest();
    const claimed = { extensions: ['md'], owners: { md: 'markdown' } };
    const online = buildVsixManifest(source, claimed, { variant: 'online' });
    expect(online.name).toBe('vviewer-vscode');
    expect(online.displayName).toBe(source.displayName);
    // 源 displayName 改动应透传到 online，不被硬编码覆盖；offline 仍强制独立显示名
    const renamed = buildVsixManifest(
      { ...source, displayName: 'Custom Viewer' },
      claimed,
      { variant: 'online' }
    );
    expect(renamed.displayName).toBe('Custom Viewer');
    const renamedOffline = buildVsixManifest(
      { ...source, displayName: 'Custom Viewer' },
      claimed,
      { variant: 'offline' }
    );
    expect(renamedOffline.displayName).toBe('VViewer Offline');
    expect(`${String(online.publisher)}.${String(online.name)}`).toBe('bhxch.vviewer-vscode');
    expect(online.activationEvents).toEqual(source.activationEvents);

    const offline = buildVsixManifest(source, claimed, { variant: 'offline' });
    expect(offline.name).toBe('vviewer-vscode-offline');
    expect(offline.displayName).toBe('VViewer Offline');
    expect(`${String(offline.publisher)}.${String(offline.name)}`).toBe(
      'bhxch.vviewer-vscode-offline'
    );
    expect(offline.activationEvents).toEqual(source.activationEvents);
    // 未传 variant（旧调用形态）等价 online
    expect(buildVsixManifest(source, claimed).name).toBe('vviewer-vscode');
  });

  it('缺 onWebviewPanel / onCustomEditor 事件或 activationEvents 非数组 → fail-fast', () => {
    const source = readSourceManifest();
    expect(() =>
      buildVsixManifest(
        { ...source, activationEvents: ['onWebviewPanel:vviewer.viewer'] },
        { extensions: [], owners: {} }
      )
    ).toThrow(/onCustomEditor:vviewer\.viewer/);
    expect(() =>
      buildVsixManifest(
        { ...source, activationEvents: ['onCustomEditor:vviewer.viewer'] },
        { extensions: [], owners: {} }
      )
    ).toThrow(/onWebviewPanel:vviewer\.viewer/);
    expect(() =>
      buildVsixManifest(
        { ...source, activationEvents: undefined },
        { extensions: [], owners: {} }
      )
    ).toThrow(/activationEvents/);
  });
});
