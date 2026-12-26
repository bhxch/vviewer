// merge-rust-licenses.test.ts — 将 cargo metadata + license-bundle 产出的 rust 许可全文
// 并入既有 licenses/ 目录（桌面资源 / offline server LICENSES/）单测。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mergeRustLicenses } from '../merge-rust-licenses.mjs';

let tmpRoot: string;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-merge-rust-'));
});
afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('mergeRustLicenses', () => {
  it('复制 rust/ 树并合并 manifest.json 的 rust 段（保留既有 js 段），幂等覆盖旧 rust', () => {
    const rustDir = path.join(tmpRoot, 'rust-licenses');
    fs.mkdirSync(path.join(rustDir, 'rust/serde'), { recursive: true });
    fs.writeFileSync(path.join(rustDir, 'rust/serde/LICENSE-MIT'), 'serde mit\n');
    const rustManifest = {
      schemaVersion: 1,
      js: [],
      rust: [{ name: 'serde', version: '1.0.0', licenseSource: 'file', files: ['LICENSE-MIT'] }]
    };
    fs.writeFileSync(path.join(rustDir, 'manifest.json'), JSON.stringify(rustManifest));

    const target = path.join(tmpRoot, 'licenses');
    fs.mkdirSync(path.join(target, 'js/alpha'), { recursive: true });
    fs.writeFileSync(path.join(target, 'js/alpha/LICENSE'), 'alpha\n');
    fs.mkdirSync(path.join(target, 'rust/stale'), { recursive: true });
    fs.writeFileSync(path.join(target, 'rust/stale/LICENSE'), 'stale\n');
    const targetManifest = {
      schemaVersion: 1,
      js: [{ name: 'alpha', licenseSource: 'file', files: ['LICENSE'] }],
      rust: []
    };
    fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(targetManifest));

    const result = mergeRustLicenses({ rustLicensesDir: rustDir, targetLicensesDir: target });
    expect(result.rustEntries).toBe(1);
    expect(fs.readFileSync(path.join(target, 'rust/serde/LICENSE-MIT'), 'utf8')).toBe('serde mit\n');
    expect(fs.existsSync(path.join(target, 'rust/stale'))).toBe(false);
    const merged = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));
    expect(merged.js.map((e: { name: string }) => e.name)).toEqual(['alpha']);
    expect(merged.rust.map((e: { name: string }) => e.name)).toEqual(['serde']);
  });

  it('目标无 manifest 时新建；缺少 rust/manifest 或 rust 为空时 fail-fast', () => {
    const rustDir = path.join(tmpRoot, 'rust-only-2');
    fs.mkdirSync(path.join(rustDir, 'rust/serde'), { recursive: true });
    fs.writeFileSync(path.join(rustDir, 'rust/serde/LICENSE'), 'serde\n');
    fs.writeFileSync(path.join(rustDir, 'manifest.json'), JSON.stringify({ schemaVersion: 1, js: [], rust: [{ name: 'serde' }] }));
    const target = path.join(tmpRoot, 'fresh');
    mergeRustLicenses({ rustLicensesDir: rustDir, targetLicensesDir: target });
    const merged = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));
    expect(merged.js).toEqual([]);
    expect(merged.rust).toHaveLength(1);

    const bad = path.join(tmpRoot, 'bad-rust');
    fs.mkdirSync(bad, { recursive: true });
    expect(() => mergeRustLicenses({ rustLicensesDir: bad, targetLicensesDir: target })).toThrow(/manifest|rust/);
    fs.writeFileSync(path.join(bad, 'manifest.json'), JSON.stringify({ schemaVersion: 1, js: [], rust: [] }));
    expect(() => mergeRustLicenses({ rustLicensesDir: bad, targetLicensesDir: target })).toThrow(/rust/);
  });
});
