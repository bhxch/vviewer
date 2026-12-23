// license-bundle.test.ts — 运行时依赖许可全文采集/写盘单测（fixture 临时目录，不依赖网络与真实锁文件）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collectJsLicenseEntries, collectRustLicenseEntries, writeLicenseBundle } from '../license-bundle.mjs';

const LOCK = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      alpha:
        specifier: ^1.0.0
        version: 1.0.0
      beta:
        specifier: ^2.0.0
        version: 2.0.0
    devDependencies:
      dev-only:
        specifier: ^1.0.0
        version: 1.0.0
  packages/app:
    dependencies:
      '@bhxch/vviewer-core':
        specifier: workspace:*
        version: link:../core
      '@scope/child':
        specifier: ^3.0.0
        version: 3.0.0

packages: {}

snapshots:
  alpha@1.0.0:
    dependencies:
      gamma: 4.0.0
  beta@2.0.0: {}
  '@scope/child@3.0.0': {}
  dev-only@1.0.0: {}
  gamma@4.0.0: {}
`;

function writeFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

let tmpRoot: string;
let repoRoot: string;
let lockPath: string;
let metadataPath: string;
let metadataNoResolvePath: string;
let extrasDir: string;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-license-bundle-'));
  repoRoot = path.join(tmpRoot, 'repo');
  lockPath = path.join(repoRoot, 'pnpm-lock.yaml');
  writeFile(lockPath, LOCK);

  // 直接依赖 alpha：根 node_modules，含 LICENSE + NOTICE
  writeFile(path.join(repoRoot, 'node_modules/alpha/package.json'), JSON.stringify({ name: 'alpha', version: '1.0.0', license: 'MIT' }));
  writeFile(path.join(repoRoot, 'node_modules/alpha/LICENSE'), 'alpha license\n');
  writeFile(path.join(repoRoot, 'node_modules/alpha/NOTICE'), 'alpha notice\n');

  // 直接依赖 beta：有 package.json 许可字段但缺许可文件
  writeFile(path.join(repoRoot, 'node_modules/beta/package.json'), JSON.stringify({ name: 'beta', version: '2.0.0', license: 'ISC' }));

  // importer 就近的 scoped 依赖：LICENSE.md
  writeFile(
    path.join(repoRoot, 'packages/app/node_modules/@scope/child/package.json'),
    JSON.stringify({ name: '@scope/child', version: '3.0.0', license: 'Apache-2.0' })
  );
  writeFile(path.join(repoRoot, 'packages/app/node_modules/@scope/child/LICENSE.md'), 'child license\n');

  // alpha 的传递依赖 gamma：只存在于 pnpm store（.pnpm）
  writeFile(
    path.join(repoRoot, 'node_modules/.pnpm/gamma@4.0.0/node_modules/gamma/package.json'),
    JSON.stringify({ name: 'gamma', version: '4.0.0', license: 'MIT' })
  );
  writeFile(path.join(repoRoot, 'node_modules/.pnpm/gamma@4.0.0/node_modules/gamma/LICENSE'), 'gamma license\n');

  // extras：模拟 grammar/helix 许可等已生成目录，合并进 bundle 根
  extrasDir = path.join(tmpRoot, 'extras');
  writeFile(path.join(extrasDir, 'grammar/clojure/LICENSE'), 'grammar license\n');

  // cargo metadata fixture：workspace 成员 + 正常运行时依赖 serde + 缺许可文件的 missing-crate + 仅 dev 的 devcrate
  const wsId = 'path+file:///repo/server#vviewer@0.1.0';
  const serdeId = 'registry+https://github.com/rust-lang/crates.io-index#serde@1.0.0';
  const missingId = 'registry+https://github.com/rust-lang/crates.io-index#missing-crate@0.2.0';
  const devId = 'registry+https://github.com/rust-lang/crates.io-index#devcrate@0.3.0';
  const serdeDir = path.join(tmpRoot, 'registry/serde-1.0.0');
  const missingDir = path.join(tmpRoot, 'registry/missing-crate-0.2.0');
  const devDir = path.join(tmpRoot, 'registry/devcrate-0.3.0');
  writeFile(path.join(serdeDir, 'Cargo.toml'), '[package]\nname = "serde"\n');
  writeFile(path.join(serdeDir, 'LICENSE-APACHE'), 'serde apache\n');
  writeFile(path.join(serdeDir, 'LICENSE-MIT'), 'serde mit\n');
  writeFile(path.join(missingDir, 'Cargo.toml'), '[package]\nname = "missing-crate"\n');
  writeFile(path.join(devDir, 'Cargo.toml'), '[package]\nname = "devcrate"\n');
  writeFile(path.join(devDir, 'LICENSE'), 'dev only\n');

  metadataPath = path.join(tmpRoot, 'cargo-metadata.json');
  writeFile(
    metadataPath,
    JSON.stringify({
      packages: [
        {
          name: 'vviewer',
          version: '0.1.0',
          id: wsId,
          license: 'Apache-2.0',
          manifest_path: path.join(repoRoot, 'server/Cargo.toml')
        },
        {
          name: 'serde',
          version: '1.0.0',
          id: serdeId,
          license: 'MIT OR Apache-2.0',
          manifest_path: path.join(serdeDir, 'Cargo.toml')
        },
        {
          name: 'missing-crate',
          version: '0.2.0',
          id: missingId,
          license: 'MIT',
          manifest_path: path.join(missingDir, 'Cargo.toml')
        },
        {
          name: 'devcrate',
          version: '0.3.0',
          id: devId,
          license: 'MIT',
          manifest_path: path.join(devDir, 'Cargo.toml')
        }
      ],
      workspace_members: [wsId],
      resolve: {
        nodes: [
          {
            id: wsId,
            deps: [
              { name: 'serde', pkg: serdeId, dep_kinds: [{ kind: null }] },
              { name: 'missing-crate', pkg: missingId, dep_kinds: [{ kind: null }] },
              { name: 'devcrate', pkg: devId, dep_kinds: [{ kind: 'dev' }] }
            ]
          },
          { id: serdeId, deps: [] },
          { id: missingId, deps: [] },
          { id: devId, deps: [] }
        ]
      }
    })
  );

  // 无 resolve/workspace_members 的最小 metadata：按 packages 全集返回
  metadataNoResolvePath = path.join(tmpRoot, 'cargo-metadata-minimal.json');
  writeFile(
    metadataNoResolvePath,
    JSON.stringify({
      packages: [
        {
          name: 'solo',
          version: '0.4.0',
          license: 'MIT',
          manifest_path: path.join(tmpRoot, 'registry/solo-0.4.0/Cargo.toml')
        }
      ]
    })
  );
  writeFile(path.join(tmpRoot, 'registry/solo-0.4.0/Cargo.toml'), '[package]\nname = "solo"\n');
  writeFile(path.join(tmpRoot, 'registry/solo-0.4.0/LICENSE'), 'solo license\n');
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('collectJsLicenseEntries', () => {
  it('收集运行时依赖闭包（含传递依赖与 importer 就近 scoped 包），跳过 dev 与 workspace 链接', () => {
    const entries = collectJsLicenseEntries({ lockPath, repoRoot });
    expect(entries.map((e) => e.name)).toEqual(['@scope/child', 'alpha', 'beta', 'gamma']);

    const byName = new Map(entries.map((e) => [e.name, e]));
    expect(byName.get('alpha')?.license).toBe('MIT');
    expect(byName.get('alpha')?.files.map((f) => path.basename(f)).sort()).toEqual(['LICENSE', 'NOTICE']);
    expect(byName.get('alpha')?.files.every((f) => path.isAbsolute(f))).toBe(true);

    expect(byName.get('@scope/child')?.license).toBe('Apache-2.0');
    expect(byName.get('@scope/child')?.files.map((f) => path.basename(f))).toEqual(['LICENSE.md']);

    expect(byName.get('gamma')?.license).toBe('MIT');
    expect(byName.get('gamma')?.files.map((f) => path.basename(f))).toEqual(['LICENSE']);

    // 缺 LICENSE 不静默跳过，也不在 collect 阶段中断：条目保留 files=[] 供 write 汇总报错
    expect(byName.get('beta')?.license).toBe('ISC');
    expect(byName.get('beta')?.files).toEqual([]);
  });
});

describe('collectRustLicenseEntries', () => {
  it('按 cargo metadata 的运行时依赖闭包收集同目录许可文件，排除 workspace 成员与 dev 依赖', () => {
    const entries = collectRustLicenseEntries({ metadataPath });
    expect(entries.map((e) => e.name)).toEqual(['missing-crate', 'serde']);

    const serde = entries.find((e) => e.name === 'serde');
    expect(serde?.version).toBe('1.0.0');
    expect(serde?.license).toBe('MIT OR Apache-2.0');
    expect(serde?.files.map((f) => path.basename(f)).sort()).toEqual(['LICENSE-APACHE', 'LICENSE-MIT']);

    const missing = entries.find((e) => e.name === 'missing-crate');
    expect(missing?.version).toBe('0.2.0');
    expect(missing?.license).toBe('MIT');
    expect(missing?.files).toEqual([]);
  });

  it('metadata 无 resolve/workspace_members 时按 packages 全集收集（fixture 最小形态）', () => {
    const entries = collectRustLicenseEntries({ metadataPath: metadataNoResolvePath });
    expect(entries.map((e) => e.name)).toEqual(['solo']);
    expect(entries[0]?.files.map((f) => path.basename(f))).toEqual(['LICENSE']);
  });
});

describe('writeLicenseBundle', () => {
  it('写 js/<pkg>/<license-file>、rust/<crate>/<license-file>，合并 extras，并清理旧 js/rust', () => {
    const outDir = path.join(tmpRoot, 'out-ok');
    // 旧残留应被清理
    writeFile(path.join(outDir, 'js/stale/LICENSE'), 'stale\n');

    const js = collectJsLicenseEntries({ lockPath, repoRoot }).filter((e) => e.name !== 'beta');
    const rust = collectRustLicenseEntries({ metadataPath }).filter((e) => e.name !== 'missing-crate');
    writeLicenseBundle({ outDir, js, rust, extras: [extrasDir] });

    expect(fs.readFileSync(path.join(outDir, 'js/alpha/LICENSE'), 'utf8')).toBe('alpha license\n');
    expect(fs.readFileSync(path.join(outDir, 'js/alpha/NOTICE'), 'utf8')).toBe('alpha notice\n');
    expect(fs.readFileSync(path.join(outDir, 'js/@scope/child/LICENSE.md'), 'utf8')).toBe('child license\n');
    expect(fs.readFileSync(path.join(outDir, 'js/gamma/LICENSE'), 'utf8')).toBe('gamma license\n');
    expect(fs.readFileSync(path.join(outDir, 'rust/serde/LICENSE-MIT'), 'utf8')).toBe('serde mit\n');
    expect(fs.readFileSync(path.join(outDir, 'rust/serde/LICENSE-APACHE'), 'utf8')).toBe('serde apache\n');
    expect(fs.readFileSync(path.join(outDir, 'grammar/clojure/LICENSE'), 'utf8')).toBe('grammar license\n');
    expect(fs.existsSync(path.join(outDir, 'js/stale'))).toBe(false);
  });

  it('缺许可文件的条目抛错并列出包名/crate 名，且不留下半成品', () => {
    const outDir = path.join(tmpRoot, 'out-fail');
    const js = collectJsLicenseEntries({ lockPath, repoRoot });
    const rust = collectRustLicenseEntries({ metadataPath });

    let err: Error | undefined;
    try {
      writeLicenseBundle({ outDir, js, rust, extras: [] });
    } catch (e) {
      err = e as Error;
    }
    expect(err).toBeInstanceOf(Error);
    expect(err?.message).toContain('beta');
    expect(err?.message).toContain('missing-crate');
    expect(fs.existsSync(path.join(outDir, 'js', 'alpha'))).toBe(false);
  });

  it('条目的许可文件路径不存在时同样按缺许可文件抛错', () => {
    let err: Error | undefined;
    try {
      writeLicenseBundle({
        outDir: path.join(tmpRoot, 'out-nonexistent'),
        js: [{ name: 'ghost-pkg', license: 'MIT', files: [path.join(tmpRoot, 'nope/LICENSE')] }],
        rust: [],
        extras: []
      });
    } catch (e) {
      err = e as Error;
    }
    expect(err?.message).toContain('ghost-pkg');
  });
});
