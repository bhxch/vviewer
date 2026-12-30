// license-bundle.test.ts — 运行时依赖许可全文采集/写盘单测（fixture 临时目录，不依赖网络与真实锁文件）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ALLOWED_RUNTIME_LICENSES,
  checkLicenseBundle,
  collectJsLicenseEntries,
  collectJsRuntimeClosure,
  collectRuntimeDepNames,
  collectRustLicenseEntries,
  hasRealCopyrightLine,
  isAllowedRuntimeLicense,
  main,
  writeLicenseBundle
} from '../license-bundle.mjs';
import { CANONICAL_FILE } from '../../grammar-builder/canonical-license-map.mjs';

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
      dual-or:
        specifier: ^1.1.0
        version: 1.1.0
      mpl-pmel:
        specifier: ^1.2.0
        version: 1.2.0
      apache-clean:
        specifier: ^1.3.0
        version: 1.3.0
      combo-and:
        specifier: ^1.4.0
        version: 1.4.0
      copy-author:
        specifier: ^1.0.0
        version: 1.0.0
      copy-contrib:
        specifier: ^1.0.0
        version: 1.0.0
      copy-real:
        specifier: ^1.0.0
        version: 1.0.0
      copy-repo:
        specifier: ^1.0.0
        version: 1.0.0
      mystery-lic:
        specifier: ^1.5.0
        version: 1.5.0
      no-license:
        specifier: ^1.6.0
        version: 1.6.0
      gpl-no-file:
        specifier: ^1.7.0
        version: 1.7.0
      gpl-or-mit:
        specifier: ^1.8.0
        version: 1.8.0
      gpl-or-eupl:
        specifier: ^1.8.1
        version: 1.8.1
      gpl-real-file:
        specifier: ^1.9.0
        version: 1.9.0
      duck-bsd:
        specifier: ^1.10.0
        version: 1.10.0
      bsd3-pkg:
        specifier: ^1.11.0
        version: 1.11.0
      zlib-pkg:
        specifier: ^1.12.0
        version: 1.12.0
      mit0-pkg:
        specifier: ^1.13.0
        version: 1.13.0
      psf-pkg:
        specifier: ^1.14.0
        version: 1.14.0
      unicode3-pkg:
        specifier: ^1.15.0
        version: 1.15.0
      unicode-dfs-pkg:
        specifier: ^1.16.0
        version: 1.16.0
      bsl-pkg:
        specifier: ^1.17.0
        version: 1.17.0
      slash-js:
        specifier: ^1.18.0
        version: 1.18.0
      multi-same:
        specifier: ^1.0.0
        version: 1.0.0
      multi-diff:
        specifier: ^1.0.0
        version: 1.0.0
      mpl-multi:
        specifier: ^1.0.0
        version: 1.0.0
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
      multi-same:
        specifier: ^2.0.0
        version: 2.0.0
      multi-diff:
        specifier: ^2.0.0
        version: 2.0.0
      mpl-multi:
        specifier: ^2.0.0
        version: 2.0.0

packages: {}

snapshots:
  alpha@1.0.0:
    dependencies:
      gamma: 4.0.0
  beta@2.0.0: {}
  dual-or@1.1.0: {}
  mpl-pmel@1.2.0: {}
  apache-clean@1.3.0: {}
  combo-and@1.4.0: {}
  copy-author@1.0.0: {}
  copy-contrib@1.0.0: {}
  copy-real@1.0.0: {}
  copy-repo@1.0.0: {}
  mystery-lic@1.5.0: {}
  no-license@1.6.0: {}
  gpl-no-file@1.7.0: {}
  gpl-or-mit@1.8.0: {}
  gpl-or-eupl@1.8.1: {}
  gpl-real-file@1.9.0: {}
  duck-bsd@1.10.0: {}
  bsd3-pkg@1.11.0: {}
  zlib-pkg@1.12.0: {}
  mit0-pkg@1.13.0: {}
  psf-pkg@1.14.0: {}
  unicode3-pkg@1.15.0: {}
  unicode-dfs-pkg@1.16.0: {}
  bsl-pkg@1.17.0: {}
  slash-js@1.18.0: {}
  multi-same@1.0.0: {}
  multi-same@2.0.0: {}
  multi-diff@1.0.0: {}
  multi-diff@2.0.0: {}
  mpl-multi@1.0.0: {}
  mpl-multi@2.0.0: {}
  '@scope/child@3.0.0': {}
  dev-only@1.0.0: {}
  gamma@4.0.0: {}
`;

function writeFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function writePackage(dir: string, name: string, version: string, license?: string): void {
  const pkg: Record<string, unknown> = { name, version };
  if (license !== undefined) pkg.license = license;
  writeFile(path.join(dir, 'package.json'), JSON.stringify(pkg));
}

let tmpRoot: string;
let repoRoot: string;
let lockPath: string;
let canonicalDir: string;
let altCanonicalDir: string;
let metadataPath: string;
let metadataNoResolvePath: string;
let metadataSecondPath: string;
let extrasDir: string;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-license-bundle-'));
  repoRoot = path.join(tmpRoot, 'repo');
  lockPath = path.join(repoRoot, 'pnpm-lock.yaml');
  writeFile(lockPath, LOCK);

  // 默认 canonical 目录（repoRoot/tools/grammar-builder/canonical-licenses），测试用可判别标记文本
  canonicalDir = path.join(repoRoot, 'tools/grammar-builder/canonical-licenses');
  const canonicalFixtures: Array<[string, string]> = [
    ['MIT.txt', 'CANONICAL MIT\n'],
    ['ISC.txt', 'CANONICAL ISC\n'],
    ['Apache-2.0.txt', 'CANONICAL APACHE\n'],
    ['MPL-2.0.txt', 'CANONICAL MPL\n'],
    ['GPL-3.0-only.txt', 'CANONICAL GPL\n'],
    ['EUPL-1.2.txt', 'CANONICAL EUPL\n'],
    ['BSD-2-Clause.txt', 'CANONICAL BSD2\n'],
    ['BSD-3-Clause.txt', 'CANONICAL BSD3\n'],
    ['Zlib.txt', 'CANONICAL ZLIB\n'],
    ['MIT-0.txt', 'CANONICAL MIT0\n'],
    ['PSF-2.0.txt', 'CANONICAL PSF\n'],
    ['Unicode-3.0.txt', 'CANONICAL UNICODE3\n'],
    ['Unicode-DFS-2016.txt', 'CANONICAL DFS\n'],
    ['BSL-1.0.txt', 'CANONICAL BSL\n'],
    ['Unlicense.txt', 'CANONICAL UNLICENSE\n']
  ];
  for (const [file, text] of canonicalFixtures) {
    writeFile(path.join(canonicalDir, file), text);
  }

  // 覆写用 canonical 目录（--canonical-licenses / canonicalLicensesDir）
  altCanonicalDir = path.join(tmpRoot, 'alt-canonical');
  const altCanonicalFixtures: Array<[string, string]> = [
    ['MIT.txt', 'ALT MIT\n'],
    ['ISC.txt', 'ALT ISC\n'],
    ['Apache-2.0.txt', 'ALT APACHE\n'],
    ['MPL-2.0.txt', 'ALT MPL\n'],
    ['GPL-3.0-only.txt', 'ALT GPL\n']
  ];
  for (const [file, text] of altCanonicalFixtures) {
    writeFile(path.join(altCanonicalDir, file), text);
  }

  // 直接依赖 alpha：根 node_modules，含 LICENSE + NOTICE（真实文件）
  writePackage(path.join(repoRoot, 'node_modules/alpha'), 'alpha', '1.0.0', 'MIT');
  writeFile(path.join(repoRoot, 'node_modules/alpha/LICENSE'), 'alpha license\n');
  writeFile(path.join(repoRoot, 'node_modules/alpha/NOTICE'), 'alpha notice\n');

  // 有声明许可但缺许可文件：按声明回退 canonical 全文（覆盖真实仓库缺失包的全部声明模式）
  writePackage(path.join(repoRoot, 'node_modules/beta'), 'beta', '2.0.0', 'ISC');
  writePackage(path.join(repoRoot, 'node_modules/dual-or'), 'dual-or', '1.1.0', 'MIT OR Apache-2.0');
  writePackage(path.join(repoRoot, 'node_modules/mpl-pmel'), 'mpl-pmel', '1.2.0', 'MPL-2.0 OR LicenseRef-PMEL');
  writePackage(path.join(repoRoot, 'node_modules/apache-clean'), 'apache-clean', '1.3.0', 'Apache-2.0');
  writePackage(path.join(repoRoot, 'node_modules/combo-and'), 'combo-and', '1.4.0', 'MIT AND Apache-2.0');

  // COPYRIGHT 兜底 fixture：无版权行（有 author+repository / 仅 repository / contributors）、有真实版权行
  for (const [name, pkgExtra, licenseText] of [
    [
      'copy-author',
      { author: 'Alice <a@example.com>', repository: 'https://example.com/a.git' },
      'Permission is hereby granted, free of charge, to any person obtaining a copy\nof this software.\n'
    ],
    [
      'copy-contrib',
      { contributors: ['Bob <b@example.com>', { name: 'Carol', url: 'https://carol.example' }] },
      'Permission is hereby granted, free of charge.\n'
    ],
    ['copy-real', {}, '# Copyright (c) 2024 Real Author\n\nPermission is hereby granted, free of charge.\n'],
    ['copy-repo', { repository: 'https://example.com/b.git' }, 'MIT body without copyright line\n']
  ] as Array<[string, Record<string, unknown>, string]>) {
    const dir = path.join(repoRoot, `node_modules/.pnpm/${name}@1.0.0/node_modules/${name}`);
    writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', license: 'MIT', ...pkgExtra })
    );
    writeFile(path.join(dir, 'LICENSE'), licenseText);
  }

  // 缺许可文件且声明许可无法解析/缺失：必须 fail-fast
  writePackage(path.join(repoRoot, 'node_modules/mystery-lic'), 'mystery-lic', '1.5.0', 'LicenseRef-Custom');
  writePackage(path.join(repoRoot, 'node_modules/no-license'), 'no-license', '1.6.0');

  // 许可政策门：禁止许可（GPL）无论有无文件均 fail-fast；OR 无允许分支（GPL/EUPL）也 fail-fast
  writePackage(path.join(repoRoot, 'node_modules/gpl-no-file'), 'gpl-no-file', '1.7.0', 'GPL-3.0-only');
  writePackage(path.join(repoRoot, 'node_modules/gpl-or-mit'), 'gpl-or-mit', '1.8.0', 'GPL-3.0-only OR MIT');
  writePackage(path.join(repoRoot, 'node_modules/gpl-or-eupl'), 'gpl-or-eupl', '1.8.1', 'GPL-3.0-only OR EUPL-1.2');
  writePackage(path.join(repoRoot, 'node_modules/gpl-real-file'), 'gpl-real-file', '1.9.0', 'GPL-3.0-only');
  writeFile(path.join(repoRoot, 'node_modules/gpl-real-file/LICENSE'), 'gpl license\n');

  // 允许清单扩充项：缺许可文件按 canonical 回退（duck BSD 别名 / 斜杠 OR / 新 canonical 文本）
  writePackage(path.join(repoRoot, 'node_modules/duck-bsd'), 'duck-bsd', '1.10.0', 'BSD');
  writePackage(path.join(repoRoot, 'node_modules/bsd3-pkg'), 'bsd3-pkg', '1.11.0', 'BSD-3-Clause');
  writePackage(path.join(repoRoot, 'node_modules/zlib-pkg'), 'zlib-pkg', '1.12.0', 'Zlib');
  writePackage(path.join(repoRoot, 'node_modules/mit0-pkg'), 'mit0-pkg', '1.13.0', 'MIT-0');
  writePackage(path.join(repoRoot, 'node_modules/psf-pkg'), 'psf-pkg', '1.14.0', 'PSF-2.0');
  writePackage(path.join(repoRoot, 'node_modules/unicode3-pkg'), 'unicode3-pkg', '1.15.0', 'Unicode-3.0');
  writePackage(path.join(repoRoot, 'node_modules/unicode-dfs-pkg'), 'unicode-dfs-pkg', '1.16.0', 'Unicode-DFS-2016');
  writePackage(path.join(repoRoot, 'node_modules/bsl-pkg'), 'bsl-pkg', '1.17.0', 'BSL-1.0');
  writePackage(path.join(repoRoot, 'node_modules/slash-js'), 'slash-js', '1.18.0', 'MIT/Apache-2.0');

  // importer 就近的 scoped 依赖：LICENSE.md
  writePackage(path.join(repoRoot, 'packages/app/node_modules/@scope/child'), '@scope/child', '3.0.0', 'Apache-2.0');
  writeFile(path.join(repoRoot, 'packages/app/node_modules/@scope/child/LICENSE.md'), 'child license\n');

  // alpha 的传递依赖 gamma：只存在于 pnpm store（.pnpm）
  writePackage(path.join(repoRoot, 'node_modules/.pnpm/gamma@4.0.0/node_modules/gamma'), 'gamma', '4.0.0', 'MIT');
  writeFile(path.join(repoRoot, 'node_modules/.pnpm/gamma@4.0.0/node_modules/gamma/LICENSE'), 'gamma license\n');

  // JS 同名多版本：正文一致（multi-same）、正文不同（multi-diff）、MPL 多版本（mpl-multi）
  for (const [name, version, license, text] of [
    ['multi-same', '1.0.0', 'MIT', 'same license\n'],
    ['multi-same', '2.0.0', 'MIT', 'same license\n'],
    ['multi-diff', '1.0.0', 'MIT', 'diff one\n'],
    ['multi-diff', '2.0.0', 'MIT', 'diff two\n'],
    ['mpl-multi', '1.0.0', 'MPL-2.0', 'mpl one\n'],
    ['mpl-multi', '2.0.0', 'MPL-2.0', 'mpl two\n']
  ] as Array<[string, string, string, string]>) {
    const dir = path.join(repoRoot, `node_modules/.pnpm/${name}@${version}/node_modules/${name}`);
    writePackage(dir, name, version, license);
    writeFile(path.join(dir, 'LICENSE'), text);
  }

  // extras：模拟 grammar/helix 许可等已生成目录，合并进 bundle 根
  extrasDir = path.join(tmpRoot, 'extras');
  writeFile(path.join(extrasDir, 'grammar/clojure/LICENSE'), 'grammar license\n');

  // cargo metadata fixture：workspace 成员 + 正常运行时依赖 serde（真实文件）+ 缺许可文件但声明可解析的 crate + 无法解析的 crate + 仅 dev 的 devcrate
  const wsId = 'path+file:///repo/server#vviewer@0.1.0';
  const serdeId = 'registry+https://github.com/rust-lang/crates.io-index#serde@1.0.0';
  const missingId = 'registry+https://github.com/rust-lang/crates.io-index#missing-crate@0.2.0';
  const apacheId = 'registry+https://github.com/rust-lang/crates.io-index#apache-crate@0.2.1';
  const unknownId = 'registry+https://github.com/rust-lang/crates.io-index#unknown-crate@0.2.2';
  const nolcId = 'registry+https://github.com/rust-lang/crates.io-index#nolc-crate@0.2.3';
  const nocpId = 'registry+https://github.com/rust-lang/crates.io-index#nocp-crate@0.2.9';
  const gplId = 'registry+https://github.com/rust-lang/crates.io-index#gpl-crate@0.2.4';
  const slashDualId = 'registry+https://github.com/rust-lang/crates.io-index#slash-dual@0.2.5';
  const slashApacheId = 'registry+https://github.com/rust-lang/crates.io-index#slash-apache@0.2.6';
  const slashUnlicenseId = 'registry+https://github.com/rust-lang/crates.io-index#slash-unlicense@0.2.7';
  const unicodeAndId = 'registry+https://github.com/rust-lang/crates.io-index#unicode-and@0.2.8';
  const devId = 'registry+https://github.com/rust-lang/crates.io-index#devcrate@0.3.0';
  const serdeDir = path.join(tmpRoot, 'registry/serde-1.0.0');
  const missingDir = path.join(tmpRoot, 'registry/missing-crate-0.2.0');
  const apacheDir = path.join(tmpRoot, 'registry/apache-crate-0.2.1');
  const unknownDir = path.join(tmpRoot, 'registry/unknown-crate-0.2.2');
  const nolcDir = path.join(tmpRoot, 'registry/nolc-crate-0.2.3');
  const nocpDir = path.join(tmpRoot, 'registry/nocp-crate-0.2.9');
  const gplDir = path.join(tmpRoot, 'registry/gpl-crate-0.2.4');
  const slashDualDir = path.join(tmpRoot, 'registry/slash-dual-0.2.5');
  const slashApacheDir = path.join(tmpRoot, 'registry/slash-apache-0.2.6');
  const slashUnlicenseDir = path.join(tmpRoot, 'registry/slash-unlicense-0.2.7');
  const unicodeAndDir = path.join(tmpRoot, 'registry/unicode-and-0.2.8');
  const devDir = path.join(tmpRoot, 'registry/devcrate-0.3.0');
  writeFile(path.join(serdeDir, 'Cargo.toml'), '[package]\nname = "serde"\n');
  writeFile(path.join(serdeDir, 'LICENSE-APACHE'), 'serde apache\n');
  writeFile(path.join(serdeDir, 'LICENSE-MIT'), 'serde mit\n');
  writeFile(path.join(missingDir, 'Cargo.toml'), '[package]\nname = "missing-crate"\n');
  writeFile(path.join(apacheDir, 'Cargo.toml'), '[package]\nname = "apache-crate"\n');
  writeFile(path.join(unknownDir, 'Cargo.toml'), '[package]\nname = "unknown-crate"\n');
  writeFile(path.join(nolcDir, 'Cargo.toml'), '[package]\nname = "nolc-crate"\n');
  writeFile(path.join(nocpDir, 'Cargo.toml'), '[package]\nname = "nocp-crate"\n');
  writeFile(path.join(nocpDir, 'LICENSE'), 'MIT body without copyright line\n');
  writeFile(path.join(gplDir, 'Cargo.toml'), '[package]\nname = "gpl-crate"\n');
  writeFile(path.join(slashDualDir, 'Cargo.toml'), '[package]\nname = "slash-dual"\n');
  writeFile(path.join(slashApacheDir, 'Cargo.toml'), '[package]\nname = "slash-apache"\n');
  writeFile(path.join(slashUnlicenseDir, 'Cargo.toml'), '[package]\nname = "slash-unlicense"\n');
  writeFile(path.join(unicodeAndDir, 'Cargo.toml'), '[package]\nname = "unicode-and"\n');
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
          authors: ['Serde Author <serde@example.com>'],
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
          name: 'apache-crate',
          version: '0.2.1',
          id: apacheId,
          license: 'Apache-2.0',
          manifest_path: path.join(apacheDir, 'Cargo.toml')
        },
        {
          name: 'unknown-crate',
          version: '0.2.2',
          id: unknownId,
          license: 'LicenseRef-Mystery',
          manifest_path: path.join(unknownDir, 'Cargo.toml')
        },
        {
          name: 'nolc-crate',
          version: '0.2.3',
          id: nolcId,
          manifest_path: path.join(nolcDir, 'Cargo.toml')
        },
        {
          name: 'nocp-crate',
          version: '0.2.9',
          id: nocpId,
          license: 'MIT',
          authors: [],
          repository: 'https://example.com/nocp.git',
          manifest_path: path.join(nocpDir, 'Cargo.toml')
        },
        {
          name: 'gpl-crate',
          version: '0.2.4',
          id: gplId,
          license: 'GPL-3.0-only',
          manifest_path: path.join(gplDir, 'Cargo.toml')
        },
        {
          name: 'slash-dual',
          version: '0.2.5',
          id: slashDualId,
          license: 'MIT/Apache-2.0',
          manifest_path: path.join(slashDualDir, 'Cargo.toml')
        },
        {
          name: 'slash-apache',
          version: '0.2.6',
          id: slashApacheId,
          license: 'Apache-2.0/MIT',
          manifest_path: path.join(slashApacheDir, 'Cargo.toml')
        },
        {
          name: 'slash-unlicense',
          version: '0.2.7',
          id: slashUnlicenseId,
          license: 'Unlicense/MIT',
          manifest_path: path.join(slashUnlicenseDir, 'Cargo.toml')
        },
        {
          name: 'unicode-and',
          version: '0.2.8',
          id: unicodeAndId,
          license: '(MIT OR Apache-2.0) AND Unicode-3.0',
          manifest_path: path.join(unicodeAndDir, 'Cargo.toml')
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
              { name: 'apache-crate', pkg: apacheId, dep_kinds: [{ kind: null }] },
              { name: 'unknown-crate', pkg: unknownId, dep_kinds: [{ kind: null }] },
              { name: 'nolc-crate', pkg: nolcId, dep_kinds: [{ kind: null }] },
              { name: 'nocp-crate', pkg: nocpId, dep_kinds: [{ kind: null }] },
              { name: 'gpl-crate', pkg: gplId, dep_kinds: [{ kind: null }] },
              { name: 'slash-dual', pkg: slashDualId, dep_kinds: [{ kind: null }] },
              { name: 'slash-apache', pkg: slashApacheId, dep_kinds: [{ kind: null }] },
              { name: 'slash-unlicense', pkg: slashUnlicenseId, dep_kinds: [{ kind: null }] },
              { name: 'unicode-and', pkg: unicodeAndId, dep_kinds: [{ kind: null }] },
              { name: 'devcrate', pkg: devId, dep_kinds: [{ kind: 'dev' }] }
            ]
          },
          { id: serdeId, deps: [] },
          { id: missingId, deps: [] },
          { id: apacheId, deps: [] },
          { id: unknownId, deps: [] },
          { id: nolcId, deps: [] },
          { id: nocpId, deps: [] },
          { id: gplId, deps: [] },
          { id: slashDualId, deps: [] },
          { id: slashApacheId, deps: [] },
          { id: slashUnlicenseId, deps: [] },
          { id: unicodeAndId, deps: [] },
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

  // 第二个 metadata（模拟 desktop 壳 workspace）：多 --rust-metadata 合并支持
  metadataSecondPath = path.join(tmpRoot, 'cargo-metadata-second.json');
  writeFile(
    metadataSecondPath,
    JSON.stringify({
      packages: [
        {
          name: 'second',
          version: '0.5.0',
          license: 'MIT',
          manifest_path: path.join(tmpRoot, 'registry/second-0.5.0/Cargo.toml')
        }
      ]
    })
  );
  writeFile(path.join(tmpRoot, 'registry/second-0.5.0/Cargo.toml'), '[package]\nname = "second"\n');
  writeFile(path.join(tmpRoot, 'registry/second-0.5.0/LICENSE'), 'second license\n');
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('ALLOWED_RUNTIME_LICENSES / isAllowedRuntimeLicense', () => {
  it('导出运行时允许清单（与 THIRD_PARTY_NOTICES 政策同源）', () => {
    expect([...ALLOWED_RUNTIME_LICENSES]).toEqual([
      'MIT',
      'ISC',
      'BSD-2-Clause',
      'BSD-3-Clause',
      'Apache-2.0',
      'MPL-2.0',
      'CC0-1.0',
      'Unlicense',
      'Artistic-2.0',
      'Apache-2.0 WITH LLVM-exception',
      'Zlib',
      'MIT-0',
      'PSF-2.0',
      'Unicode-3.0',
      'Unicode-DFS-2016',
      'BSL-1.0',
      'CDLA-Permissive-2.0'
    ]);
  });

  it('SPDX 表达式：OR 任一可接受分支、AND 全部分支、LicenseRef/未列出不允许；含扩充项/斜杠/BSD 别名', () => {
    for (const ok of [
      'MIT',
      'ISC',
      'BSD-2-Clause',
      'BSD-3-Clause',
      // duck 的 package.json 声明 BSD（实际 LICENSE 为 BSD-2-Clause）按别名归一
      'BSD',
      'Apache-2.0 WITH LLVM-exception',
      'MPL-2.0 OR LicenseRef-PMEL',
      'MIT OR Apache-2.0',
      '(MIT OR GPL-3.0-or-later)',
      'Apache-2.0 AND ISC',
      'MIT AND BSD-3-Clause',
      'Zlib OR MIT OR Apache-2.0',
      // OR 任一可接受分支即可（真实仓库 jszip 为 MIT OR GPL-3.0-or-later；adler2 为 0BSD OR MIT OR Apache-2.0）
      'GPL-3.0-only OR MIT',
      '0BSD OR MIT OR Apache-2.0',
      // 扩充允许项与真实仓库声明形态
      'Zlib',
      'MIT-0',
      'PSF-2.0',
      'Unicode-3.0',
      'Unicode-DFS-2016',
      'BSL-1.0',
      '(MIT AND Zlib)',
      '(MIT OR Apache-2.0) AND Unicode-3.0',
      '(MIT OR Apache-2.0) AND Unicode-DFS-2016',
      'Apache-2.0 OR BSL-1.0',
      'CDLA-Permissive-2.0',
      // cargo metadata 斜杠双许可简写按 OR 语义
      'MIT/Apache-2.0',
      'Apache-2.0/MIT',
      'Unlicense/MIT'
    ]) {
      expect(isAllowedRuntimeLicense(ok), ok).toBe(true);
    }
    for (const bad of [
      'GPL-3.0-only',
      'AGPL-3.0-only',
      'LGPL-2.1-only',
      'EUPL-1.2',
      '0BSD',
      'WTFPL',
      'GPL-3.0-only AND MIT',
      'MIT AND GPL-3.0-only',
      'Zlib AND GPL-3.0-only',
      'GPL-3.0-only OR EUPL-1.2',
      'GPL-3.0-only OR LicenseRef-Custom',
      'LicenseRef-PMEL',
      'LicenseRef-Custom',
      'UNKNOWN',
      ''
    ]) {
      expect(isAllowedRuntimeLicense(bad), bad).toBe(false);
    }
  });
});

describe('collectJsLicenseEntries', () => {
  it('收集运行时依赖闭包并标记真实文件；缺文件按声明许可回退 canonical（含 OR 优先允许分支、AND 复合）', () => {
    const entries = collectJsLicenseEntries({ lockPath, repoRoot });
    expect(entries.map((e) => e.name)).toEqual([
      '@scope/child',
      'alpha',
      'apache-clean',
      'beta',
      'bsd3-pkg',
      'bsl-pkg',
      'combo-and',
      'copy-author',
      'copy-contrib',
      'copy-real',
      'copy-repo',
      'dual-or',
      'duck-bsd',
      'gamma',
      'gpl-no-file',
      'gpl-or-eupl',
      'gpl-or-mit',
      'gpl-real-file',
      'mit0-pkg',
      'mpl-multi',
      'mpl-multi',
      'mpl-pmel',
      'multi-diff',
      'multi-diff',
      'multi-same',
      'multi-same',
      'mystery-lic',
      'no-license',
      'psf-pkg',
      'slash-js',
      'unicode-dfs-pkg',
      'unicode3-pkg',
      'zlib-pkg'
    ]);

    const byName = new Map(entries.map((e) => [e.name, e]));

    const alpha = byName.get('alpha');
    expect(alpha?.license).toBe('MIT');
    expect(alpha?.declaredLicense).toBe('MIT');
    expect(alpha?.licenseSource).toBe('file');
    expect(alpha?.fallbackReason).toBeNull();
    expect(alpha?.files.map((f) => path.basename(f)).sort()).toEqual(['LICENSE', 'NOTICE']);
    expect(alpha?.files.every((f) => path.isAbsolute(f))).toBe(true);

    expect(byName.get('@scope/child')?.licenseSource).toBe('file');
    expect(byName.get('@scope/child')?.files.map((f) => path.basename(f))).toEqual(['LICENSE.md']);
    expect(byName.get('gamma')?.licenseSource).toBe('file');
    expect(byName.get('gamma')?.files.map((f) => path.basename(f))).toEqual(['LICENSE']);

    // 缺文件 + 声明可解析：条目保留 files=[]，记录 canonical 回退元数据
    const beta = byName.get('beta');
    expect(beta?.license).toBe('ISC');
    expect(beta?.declaredLicense).toBe('ISC');
    expect(beta?.licenseSource).toBe('canonical');
    expect(beta?.fallbackReason).toBe('license-file-missing');
    expect(beta?.files).toEqual([]);
    expect(beta?.canonicalFiles.map((f) => path.basename(f))).toEqual(['ISC.txt']);

    const dualOr = byName.get('dual-or');
    expect(dualOr?.declaredLicense).toBe('MIT OR Apache-2.0');
    expect(dualOr?.licenseSource).toBe('canonical');
    expect(dualOr?.canonicalFiles.map((f) => path.basename(f))).toEqual(['MIT.txt']);

    const mplPmel = byName.get('mpl-pmel');
    expect(mplPmel?.declaredLicense).toBe('MPL-2.0 OR LicenseRef-PMEL');
    expect(mplPmel?.licenseSource).toBe('canonical');
    expect(mplPmel?.canonicalFiles.map((f) => path.basename(f))).toEqual(['MPL-2.0.txt']);

    expect(byName.get('apache-clean')?.canonicalFiles.map((f) => path.basename(f))).toEqual(['Apache-2.0.txt']);
    expect(byName.get('combo-and')?.canonicalFiles.map((f) => path.basename(f))).toEqual(['MIT.txt', 'Apache-2.0.txt']);

    // 缺文件 + 声明无法解析/缺失：保留 missing 标记，由 write 汇总 fail-fast
    const mystery = byName.get('mystery-lic');
    expect(mystery?.declaredLicense).toBe('LicenseRef-Custom');
    expect(mystery?.licenseSource).toBe('missing');
    expect(mystery?.fallbackReason).toBe('license-file-missing');
    expect(mystery?.files).toEqual([]);
    expect(mystery?.canonicalFiles).toEqual([]);

    const noLicense = byName.get('no-license');
    expect(noLicense?.declaredLicense).toBe('UNKNOWN');
    expect(noLicense?.licenseSource).toBe('missing');
    expect(noLicense?.files).toEqual([]);

    // 政策门：GPL 无文件不回退 canonical；GPL-3.0-only OR MIT 优先选允许清单内的 MIT 分支
    const gplNoFile = byName.get('gpl-no-file');
    expect(gplNoFile?.declaredLicense).toBe('GPL-3.0-only');
    expect(gplNoFile?.licenseSource).toBe('missing');
    expect(gplNoFile?.files).toEqual([]);
    expect(gplNoFile?.canonicalFiles).toEqual([]);

    const gplOrMit = byName.get('gpl-or-mit');
    expect(gplOrMit?.declaredLicense).toBe('GPL-3.0-only OR MIT');
    expect(gplOrMit?.licenseSource).toBe('canonical');
    expect(gplOrMit?.canonicalFiles.map((f) => path.basename(f))).toEqual(['MIT.txt']);

    // OR 无任何允许分支（GPL 与 EUPL 均不在允许清单）不得回退
    const gplOrEupl = byName.get('gpl-or-eupl');
    expect(gplOrEupl?.declaredLicense).toBe('GPL-3.0-only OR EUPL-1.2');
    expect(gplOrEupl?.licenseSource).toBe('missing');
    expect(gplOrEupl?.files).toEqual([]);
    expect(gplOrEupl?.canonicalFiles).toEqual([]);

    // 真实文件存在时 collect 仍标 file；政策门在 write 阶段拒绝
    const gplReal = byName.get('gpl-real-file');
    expect(gplReal?.declaredLicense).toBe('GPL-3.0-only');
    expect(gplReal?.licenseSource).toBe('file');
    expect(gplReal?.files.map((f) => path.basename(f))).toEqual(['LICENSE']);

    // 允许清单扩充项 / BSD 别名 / 斜杠简写：缺文件按 canonical 回退
    for (const [name, canonicalFile] of [
      ['duck-bsd', 'BSD-2-Clause.txt'],
      ['bsd3-pkg', 'BSD-3-Clause.txt'],
      ['zlib-pkg', 'Zlib.txt'],
      ['mit0-pkg', 'MIT-0.txt'],
      ['psf-pkg', 'PSF-2.0.txt'],
      ['unicode3-pkg', 'Unicode-3.0.txt'],
      ['unicode-dfs-pkg', 'Unicode-DFS-2016.txt'],
      ['bsl-pkg', 'BSL-1.0.txt'],
      ['slash-js', 'MIT.txt']
    ] as Array<[string, string]>) {
      const entry = byName.get(name);
      expect(entry?.declaredLicense, name).toBeTruthy();
      expect(entry?.licenseSource, name).toBe('canonical');
      expect(entry?.fallbackReason, name).toBe('license-file-missing');
      expect(entry?.files, name).toEqual([]);
      expect(entry?.canonicalFiles.map((f) => path.basename(f)), name).toEqual([canonicalFile]);
    }
  });

  it('canonicalLicensesDir 可覆写默认 canonical 目录', () => {
    const entries = collectJsLicenseEntries({ lockPath, repoRoot, canonicalLicensesDir: altCanonicalDir });
    const dualOr = entries.find((e) => e.name === 'dual-or');
    expect(dualOr?.licenseSource).toBe('canonical');
    expect(dualOr?.canonicalFiles).toEqual([path.join(altCanonicalDir, 'MIT.txt')]);
  });

  it('package.json 缺 version 时回落 lock 的 baseVersion', () => {
    const base = path.join(tmpRoot, 'no-version-pkg');
    const lock = path.join(base, 'pnpm-lock.yaml');
    writeFile(
      lock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      no-version:
        specifier: ^1.2.3
        version: 1.2.3

packages: {}

snapshots:
  no-version@1.2.3: {}
`
    );
    const dir = path.join(base, 'node_modules/.pnpm/no-version@1.2.3/node_modules/no-version');
    writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'no-version', license: 'MIT' }));
    writeFile(path.join(dir, 'LICENSE'), 'no version license\n');
    const entries = collectJsLicenseEntries({ lockPath: lock, repoRoot: base });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: 'no-version', version: '1.2.3', licenseSource: 'file' });
  });
});

describe('collectRustLicenseEntries', () => {
  it('按 cargo metadata 运行时闭包收集；缺文件按声明许可回退 canonical，排除 workspace 与 dev', () => {
    const entries = collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir });
    expect(entries.map((e) => e.name)).toEqual([
      'apache-crate',
      'gpl-crate',
      'missing-crate',
      'nocp-crate',
      'nolc-crate',
      'serde',
      'slash-apache',
      'slash-dual',
      'slash-unlicense',
      'unicode-and',
      'unknown-crate'
    ]);

    const serde = entries.find((e) => e.name === 'serde');
    expect(serde?.version).toBe('1.0.0');
    expect(serde?.license).toBe('MIT OR Apache-2.0');
    expect(serde?.declaredLicense).toBe('MIT OR Apache-2.0');
    expect(serde?.licenseSource).toBe('file');
    expect(serde?.fallbackReason).toBeNull();
    expect(serde?.files.map((f) => path.basename(f)).sort()).toEqual(['LICENSE-APACHE', 'LICENSE-MIT']);

    const missing = entries.find((e) => e.name === 'missing-crate');
    expect(missing?.version).toBe('0.2.0');
    expect(missing?.declaredLicense).toBe('MIT');
    expect(missing?.licenseSource).toBe('canonical');
    expect(missing?.fallbackReason).toBe('license-file-missing');
    expect(missing?.files).toEqual([]);
    expect(missing?.canonicalFiles.map((f) => path.basename(f))).toEqual(['MIT.txt']);

    const apache = entries.find((e) => e.name === 'apache-crate');
    expect(apache?.declaredLicense).toBe('Apache-2.0');
    expect(apache?.licenseSource).toBe('canonical');
    expect(apache?.canonicalFiles.map((f) => path.basename(f))).toEqual(['Apache-2.0.txt']);

    const unknown = entries.find((e) => e.name === 'unknown-crate');
    expect(unknown?.declaredLicense).toBe('LicenseRef-Mystery');
    expect(unknown?.licenseSource).toBe('missing');
    expect(unknown?.files).toEqual([]);

    const nolc = entries.find((e) => e.name === 'nolc-crate');
    expect(nolc?.declaredLicense).toBe('UNKNOWN');
    expect(nolc?.licenseSource).toBe('missing');

    const gpl = entries.find((e) => e.name === 'gpl-crate');
    expect(gpl?.declaredLicense).toBe('GPL-3.0-only');
    expect(gpl?.licenseSource).toBe('missing');
    expect(gpl?.files).toEqual([]);
    expect(gpl?.canonicalFiles).toEqual([]);

    // 斜杠双许可简写按 OR 归一 → canonical 回退；Unicode AND 复合两者均可解析
    for (const [name, canonicalFiles] of [
      ['slash-dual', ['MIT.txt']],
      ['slash-apache', ['Apache-2.0.txt']],
      ['slash-unlicense', ['Unlicense.txt']],
      ['unicode-and', ['MIT.txt', 'Unicode-3.0.txt']]
    ] as Array<[string, string[]]>) {
      const entry = entries.find((e) => e.name === name);
      expect(entry?.licenseSource, name).toBe('canonical');
      expect(entry?.canonicalFiles.map((f) => path.basename(f)), name).toEqual(canonicalFiles);
    }
  });

  it('metadata 无 resolve/workspace_members 时按 packages 全集收集（fixture 最小形态）', () => {
    const entries = collectRustLicenseEntries({ metadataPath: metadataNoResolvePath, canonicalLicensesDir: canonicalDir });
    expect(entries.map((e) => e.name)).toEqual(['solo']);
    expect(entries[0]?.licenseSource).toBe('file');
    expect(entries[0]?.files.map((f) => path.basename(f))).toEqual(['LICENSE']);
  });
});

describe('writeLicenseBundle', () => {
  it('写真实文件与 canonical 回退文件、合并 extras、清理旧 js/rust，并在 manifest/返回值标明回退', () => {
    const outDir = path.join(tmpRoot, 'out-ok');
    // 旧残留应被清理
    writeFile(path.join(outDir, 'js/stale/LICENSE'), 'stale\n');

    const allJs = collectJsLicenseEntries({ lockPath, repoRoot });
    const allRust = collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir });
    const js = allJs.filter((e) => e.licenseSource !== 'missing' && isAllowedRuntimeLicense(e.declaredLicense));
    const rust = allRust.filter((e) => e.licenseSource !== 'missing' && isAllowedRuntimeLicense(e.declaredLicense));
    const summary = writeLicenseBundle({ outDir, js, rust, extras: [extrasDir] });

    // 真实文件
    expect(fs.readFileSync(path.join(outDir, 'js/alpha/LICENSE'), 'utf8')).toBe('alpha license\n');
    expect(fs.readFileSync(path.join(outDir, 'js/alpha/NOTICE'), 'utf8')).toBe('alpha notice\n');
    expect(fs.readFileSync(path.join(outDir, 'js/@scope/child/LICENSE.md'), 'utf8')).toBe('child license\n');
    expect(fs.readFileSync(path.join(outDir, 'js/gamma/LICENSE'), 'utf8')).toBe('gamma license\n');
    expect(fs.readFileSync(path.join(outDir, 'rust/serde/LICENSE-MIT'), 'utf8')).toBe('serde mit\n');
    expect(fs.readFileSync(path.join(outDir, 'rust/serde/LICENSE-APACHE'), 'utf8')).toBe('serde apache\n');

    // canonical 回退文件（按声明许可优先允许分支/AND 复合拼接）
    expect(fs.readFileSync(path.join(outDir, 'js/beta/LICENSE-canonical.txt'), 'utf8')).toBe('CANONICAL ISC\n');
    expect(fs.readFileSync(path.join(outDir, 'js/dual-or/LICENSE-canonical.txt'), 'utf8')).toBe('CANONICAL MIT\n');
    expect(fs.readFileSync(path.join(outDir, 'js/mpl-pmel/LICENSE-canonical.txt'), 'utf8')).toBe('CANONICAL MPL\n');
    // MPL-2.0 §3.2 源码获取说明（spec §5.5 B：LICENSES/<comp>/SOURCE-NOTICE）
    const mplNotice = fs.readFileSync(path.join(outDir, 'js/mpl-pmel/SOURCE-NOTICE'), 'utf8');
    expect(mplNotice).toContain('MPL-2.0 Source Notice');
    expect(mplNotice).toContain('mpl-pmel@1.2.0');
    expect(mplNotice).toContain('MPL-2.0 OR LicenseRef-PMEL');
    expect(mplNotice).toContain('https://registry.npmjs.org/mpl-pmel/-/mpl-pmel-1.2.0.tgz');
    expect(fs.existsSync(path.join(outDir, 'js/beta/SOURCE-NOTICE'))).toBe(false);
    expect(fs.readFileSync(path.join(outDir, 'js/apache-clean/LICENSE-canonical.txt'), 'utf8')).toBe('CANONICAL APACHE\n');
    // OR 优先允许清单内分支：GPL-3.0-only OR MIT 选 MIT 并通过
    expect(fs.readFileSync(path.join(outDir, 'js/gpl-or-mit/LICENSE-canonical.txt'), 'utf8')).toBe('CANONICAL MIT\n');
    const combo = fs.readFileSync(path.join(outDir, 'js/combo-and/LICENSE-canonical.txt'), 'utf8');
    expect(combo).toContain('CANONICAL MIT');
    expect(combo).toContain('='.repeat(72));
    expect(combo).toContain('CANONICAL APACHE');
    expect(fs.existsSync(path.join(outDir, 'js/beta/LICENSE'))).toBe(false);

    expect(fs.readFileSync(path.join(outDir, 'rust/missing-crate/LICENSE-canonical.txt'), 'utf8')).toBe('CANONICAL MIT\n');
    expect(fs.readFileSync(path.join(outDir, 'rust/apache-crate/LICENSE-canonical.txt'), 'utf8')).toBe('CANONICAL APACHE\n');

    // 允许清单扩充项 / BSD 别名 / 斜杠简写的 canonical 回退文件
    for (const [rel, content] of [
      ['js/duck-bsd/LICENSE-canonical.txt', 'CANONICAL BSD2\n'],
      ['js/bsd3-pkg/LICENSE-canonical.txt', 'CANONICAL BSD3\n'],
      ['js/zlib-pkg/LICENSE-canonical.txt', 'CANONICAL ZLIB\n'],
      ['js/mit0-pkg/LICENSE-canonical.txt', 'CANONICAL MIT0\n'],
      ['js/psf-pkg/LICENSE-canonical.txt', 'CANONICAL PSF\n'],
      ['js/unicode3-pkg/LICENSE-canonical.txt', 'CANONICAL UNICODE3\n'],
      ['js/unicode-dfs-pkg/LICENSE-canonical.txt', 'CANONICAL DFS\n'],
      ['js/bsl-pkg/LICENSE-canonical.txt', 'CANONICAL BSL\n'],
      ['js/slash-js/LICENSE-canonical.txt', 'CANONICAL MIT\n'],
      ['rust/slash-dual/LICENSE-canonical.txt', 'CANONICAL MIT\n'],
      ['rust/slash-apache/LICENSE-canonical.txt', 'CANONICAL APACHE\n'],
      ['rust/slash-unlicense/LICENSE-canonical.txt', 'CANONICAL UNLICENSE\n']
    ] as Array<[string, string]>) {
      expect(fs.readFileSync(path.join(outDir, rel), 'utf8'), rel).toBe(content);
    }
    const unicodeAnd = fs.readFileSync(path.join(outDir, 'rust/unicode-and/LICENSE-canonical.txt'), 'utf8');
    expect(unicodeAnd).toContain('CANONICAL MIT');
    expect(unicodeAnd).toContain('='.repeat(72));
    expect(unicodeAnd).toContain('CANONICAL UNICODE3');

    // extras 合并与旧残留清理
    expect(fs.readFileSync(path.join(outDir, 'grammar/clojure/LICENSE'), 'utf8')).toBe('grammar license\n');
    expect(fs.existsSync(path.join(outDir, 'js/stale'))).toBe(false);

    // 输出清单 manifest 标明回退字段
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    const mBeta = manifest.js.find((e: { name: string }) => e.name === 'beta');
    expect(mBeta).toMatchObject({
      licenseSource: 'canonical',
      declaredLicense: 'ISC',
      fallbackReason: 'license-file-missing',
      files: ['LICENSE-canonical.txt', 'COPYRIGHT']
    });
    const mMpl = manifest.js.find((e: { name: string }) => e.name === 'mpl-pmel');
    expect(mMpl).toMatchObject({
      version: '1.2.0',
      sourceNotice: 'SOURCE-NOTICE',
      files: ['LICENSE-canonical.txt', 'SOURCE-NOTICE', 'COPYRIGHT']
    });
    const mAlpha = manifest.js.find((e: { name: string }) => e.name === 'alpha');
    expect(mAlpha).toMatchObject({
      licenseSource: 'file',
      declaredLicense: 'MIT',
      fallbackReason: null,
      files: ['LICENSE', 'NOTICE', 'COPYRIGHT']
    });
    const mRust = manifest.rust.find((e: { name: string }) => e.name === 'missing-crate');
    expect(mRust).toMatchObject({
      licenseSource: 'canonical',
      declaredLicense: 'MIT',
      fallbackReason: 'license-file-missing',
      files: ['LICENSE-canonical.txt', 'COPYRIGHT']
    });

    // 返回值标明 canonical 回退项（js 计数为写出的 manifest 条目数，多版本合并时小于输入条目数）
    expect(summary.js).toBe(manifest.js.length);
    expect(summary.rust).toBe(rust.length);
    expect(summary.fallbacks.map((f) => `${f.kind}/${f.name}`)).toEqual(
      expect.arrayContaining(['js/beta', 'js/dual-or', 'js/gpl-or-mit', 'js/mpl-pmel', 'rust/missing-crate'])
    );
  });

  it('缺许可文件且声明许可缺失/无法解析为 canonical 时抛错列名，且不留下半成品', () => {
    const outDir = path.join(tmpRoot, 'out-fail');
    const js = collectJsLicenseEntries({ lockPath, repoRoot });
    const rust = collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir });

    let err: Error | undefined;
    try {
      writeLicenseBundle({ outDir, js, rust, extras: [] });
    } catch (e) {
      err = e as Error;
    }
    expect(err).toBeInstanceOf(Error);
    for (const name of [
      'mystery-lic',
      'no-license',
      'gpl-no-file',
      'gpl-or-eupl',
      'gpl-real-file',
      'unknown-crate',
      'nolc-crate',
      'gpl-crate'
    ]) {
      expect(err?.message).toContain(name);
    }
    expect(err?.message).toContain('GPL-3.0-only');
    expect(err?.message).toContain('EUPL-1.2');
    // 可解析且允许的 canonical 条目不得被误报为缺失
    expect(err?.message).not.toContain('beta');
    expect(err?.message).not.toContain('gpl-or-mit');
    expect(err?.message).not.toContain('rust/missing-crate');
    expect(fs.existsSync(path.join(outDir, 'js', 'alpha'))).toBe(false);
  });

  it('政策门：GPL 无文件、OR 无允许分支、真实文件 + 禁止许可均 fail-fast（列名称 + license）', () => {
    const allJs = collectJsLicenseEntries({ lockPath, repoRoot });
    const byName = new Map(allJs.map((e) => [e.name, e]));
    const cases: Array<[string, string]> = [
      ['gpl-no-file', 'GPL-3.0-only'],
      ['gpl-or-eupl', 'GPL-3.0-only OR EUPL-1.2'],
      ['gpl-real-file', 'GPL-3.0-only']
    ];
    for (const [name, declared] of cases) {
      const outDir = path.join(tmpRoot, `out-policy-${name}`);
      let err: Error | undefined;
      try {
        writeLicenseBundle({ outDir, js: [byName.get(name)], rust: [], extras: [] });
      } catch (e) {
        err = e as Error;
      }
      expect(err).toBeInstanceOf(Error);
      expect(err?.message).toContain(name);
      expect(err?.message).toContain(declared);
      expect(fs.existsSync(path.join(outDir, 'js', name))).toBe(false);
    }
  });

  it('条目的许可文件路径不存在且声明无法解析时按缺失抛错', () => {
    let err: Error | undefined;
    try {
      writeLicenseBundle({
        outDir: path.join(tmpRoot, 'out-nonexistent'),
        js: [
          {
            name: 'ghost-pkg',
            license: 'LicenseRef-Ghost',
            declaredLicense: 'LicenseRef-Ghost',
            files: [path.join(tmpRoot, 'nope/LICENSE')]
          }
        ],
        rust: [],
        extras: []
      });
    } catch (e) {
      err = e as Error;
    }
    expect(err?.message).toContain('ghost-pkg');
  });

  it('writeLicenseBundle 可用 canonicalLicensesDir 覆写对 raw entries 的 canonical 解析', () => {
    const outDir = path.join(tmpRoot, 'out-alt');
    writeLicenseBundle({
      outDir,
      js: [{ name: 'raw-isc', license: 'ISC', files: [] }],
      rust: [],
      extras: [],
      canonicalLicensesDir: altCanonicalDir
    });
    expect(fs.readFileSync(path.join(outDir, 'js/raw-isc/LICENSE-canonical.txt'), 'utf8')).toBe('ALT ISC\n');
  });
});

describe('JS 同名多版本分组', () => {
  function multiJs(): ReturnType<typeof collectJsLicenseEntries> {
    return collectJsLicenseEntries({ lockPath, repoRoot }).filter((e) =>
      ['multi-same', 'multi-diff', 'mpl-multi'].includes(e.name)
    );
  }

  it('JS 同名多版本许可正文一致：合并 js/<pkg>/ 并记 versions', () => {
    const outDir = path.join(tmpRoot, 'out-js-multi-same');
    writeLicenseBundle({ outDir, js: multiJs(), rust: [], extras: [] });
    expect(fs.readFileSync(path.join(outDir, 'js/multi-same/LICENSE'), 'utf8')).toBe('same license\n');
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    const entry = manifest.js.find((e: { name: string }) => e.name === 'multi-same');
    expect(entry).toMatchObject({ versions: ['1.0.0', '2.0.0'], files: ['LICENSE', 'COPYRIGHT'] });
    expect(fs.readFileSync(path.join(outDir, 'js/multi-same/COPYRIGHT'), 'utf8')).toContain(
      'Version: 1.0.0, 2.0.0\n'
    );
    expect(entry.version).toBeUndefined();
    expect(fs.existsSync(path.join(outDir, 'js/multi-same/1.0.0'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'js/multi-same/2.0.0'))).toBe(false);
  });

  it('JS 同名多版本正文不同：按版本分目录且 manifest 逐版本', () => {
    const outDir = path.join(tmpRoot, 'out-js-multi-diff');
    writeLicenseBundle({ outDir, js: multiJs(), rust: [], extras: [] });
    expect(fs.readFileSync(path.join(outDir, 'js/multi-diff/1.0.0/LICENSE'), 'utf8')).toBe('diff one\n');
    expect(fs.readFileSync(path.join(outDir, 'js/multi-diff/2.0.0/LICENSE'), 'utf8')).toBe('diff two\n');
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.js.filter((e: { name: string }) => e.name === 'multi-diff')).toEqual([
      expect.objectContaining({ name: 'multi-diff', version: '1.0.0', files: ['1.0.0/LICENSE', '1.0.0/COPYRIGHT'] }),
      expect.objectContaining({ name: 'multi-diff', version: '2.0.0', files: ['2.0.0/LICENSE', '2.0.0/COPYRIGHT'] })
    ]);
    expect(fs.readFileSync(path.join(outDir, 'js/multi-diff/1.0.0/COPYRIGHT'), 'utf8')).toContain('Version: 1.0.0\n');
    expect(fs.readFileSync(path.join(outDir, 'js/multi-diff/2.0.0/COPYRIGHT'), 'utf8')).toContain('Version: 2.0.0\n');
  });

  it('MPL 多版本分目录：SOURCE-NOTICE 带版本前缀', () => {
    const outDir = path.join(tmpRoot, 'out-js-mpl-multi');
    writeLicenseBundle({ outDir, js: multiJs(), rust: [], extras: [] });
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    const entries = manifest.js.filter((e: { name: string }) => e.name === 'mpl-multi');
    expect(entries).toEqual([
      expect.objectContaining({
        name: 'mpl-multi',
        version: '1.0.0',
        files: ['1.0.0/LICENSE', '1.0.0/SOURCE-NOTICE', '1.0.0/COPYRIGHT']
      }),
      expect.objectContaining({
        name: 'mpl-multi',
        version: '2.0.0',
        files: ['2.0.0/LICENSE', '2.0.0/SOURCE-NOTICE', '2.0.0/COPYRIGHT']
      })
    ]);
    expect(entries[0].files).toContain('1.0.0/SOURCE-NOTICE');
    expect(fs.existsSync(path.join(outDir, 'js/mpl-multi/1.0.0/SOURCE-NOTICE'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'js/mpl-multi/2.0.0/SOURCE-NOTICE'))).toBe(true);
  });

  it('JS 同名同版本内容冲突 fail-fast', () => {
    const base = path.join(tmpRoot, 'js-same-version-conflict');
    const fileA = path.join(base, 'a/LICENSE');
    const fileB = path.join(base, 'b/LICENSE');
    writeFile(fileA, 'license A\n');
    writeFile(fileB, 'license B\n');
    expect(() =>
      writeLicenseBundle({
        outDir: path.join(base, 'out'),
        js: [
          { name: 'dup-js', version: '1.0.0', license: 'MIT', declaredLicense: 'MIT', files: [fileA] },
          { name: 'dup-js', version: '1.0.0', license: 'MIT', declaredLicense: 'MIT', files: [fileB] }
        ],
        rust: [],
        extras: []
      })
    ).toThrow(/同名同版本/);
  });

  it('MPL 同名多版本正文一致：合并目录、SOURCE-NOTICE 无版本前缀且 manifest 记 versions + sourceNotice', () => {
    const base = path.join(tmpRoot, 'mpl-merge');
    const licenseFile = path.join(base, 'src/LICENSE');
    writeFile(licenseFile, 'mpl shared body without copyright\n');
    const outDir = path.join(base, 'out');
    const mplEntry = (version: string) => ({
      name: 'mpl-merge',
      version,
      license: 'MPL-2.0',
      declaredLicense: 'MPL-2.0',
      licenseSource: 'file',
      fallbackReason: null,
      files: [licenseFile],
      canonicalFiles: []
    });
    const summary = writeLicenseBundle({
      outDir,
      js: [mplEntry('1.0.0'), mplEntry('2.0.0')],
      rust: [],
      extras: []
    });
    expect(summary.js).toBe(1);
    expect(fs.existsSync(path.join(outDir, 'js/mpl-merge/1.0.0'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'js/mpl-merge/2.0.0'))).toBe(false);
    const notice = fs.readFileSync(path.join(outDir, 'js/mpl-merge/SOURCE-NOTICE'), 'utf8');
    expect(notice).toContain('Component (npm package): mpl-merge@1.0.0, 2.0.0');
    expect(notice).toContain('https://registry.npmjs.org/mpl-merge/-/mpl-merge-1.0.0.tgz');
    expect(notice).toContain('https://registry.npmjs.org/mpl-merge/-/mpl-merge-2.0.0.tgz');
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.js).toEqual([
      expect.objectContaining({
        name: 'mpl-merge',
        versions: ['1.0.0', '2.0.0'],
        sourceNotice: 'SOURCE-NOTICE',
        files: ['LICENSE', 'SOURCE-NOTICE', 'COPYRIGHT']
      })
    ]);
    expect(manifest.js[0].version).toBeUndefined();
  });

  it('同名多版本 licenseSource 混合（file vs canonical）视为不同签名 → 按版本分目录', () => {
    const base = path.join(tmpRoot, 'mixed-license-source');
    const fileLicense = path.join(base, 'src/LICENSE');
    writeFile(fileLicense, 'shared body\n');
    const canonDir = path.join(base, 'canonical');
    writeFile(path.join(canonDir, 'MIT.txt'), 'shared body\n');
    const outDir = path.join(base, 'out');
    writeLicenseBundle({
      outDir,
      js: [
        {
          name: 'mixed-src',
          version: '1.0.0',
          license: 'MIT',
          declaredLicense: 'MIT',
          licenseSource: 'file',
          fallbackReason: null,
          files: [fileLicense],
          canonicalFiles: []
        },
        {
          name: 'mixed-src',
          version: '2.0.0',
          license: 'MIT',
          declaredLicense: 'MIT',
          licenseSource: 'canonical',
          fallbackReason: 'license-file-missing',
          files: [],
          canonicalFiles: [path.join(canonDir, 'MIT.txt')]
        }
      ],
      rust: [],
      extras: [],
      canonicalLicensesDir: canonDir
    });
    expect(fs.readFileSync(path.join(outDir, 'js/mixed-src/1.0.0/LICENSE'), 'utf8')).toBe('shared body\n');
    expect(fs.readFileSync(path.join(outDir, 'js/mixed-src/2.0.0/LICENSE-canonical.txt'), 'utf8')).toBe(
      'shared body\n'
    );
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.js).toEqual([
      expect.objectContaining({
        name: 'mixed-src',
        version: '1.0.0',
        files: ['1.0.0/LICENSE', '1.0.0/COPYRIGHT']
      }),
      expect.objectContaining({
        name: 'mixed-src',
        version: '2.0.0',
        files: ['2.0.0/LICENSE-canonical.txt', '2.0.0/COPYRIGHT']
      })
    ]);
  });

  it('同名同版本内容冲突 fail-fast 发生在清理旧输出之前（既有完整 bundle 不被破坏）', () => {
    const base = path.join(tmpRoot, 'conflict-preserve-old');
    const outDir = path.join(base, 'out');
    const goodLicense = path.join(base, 'good/LICENSE');
    writeFile(goodLicense, 'good license\n');
    writeLicenseBundle({
      outDir,
      js: [
        {
          name: 'keep-me',
          version: '1.0.0',
          license: 'MIT',
          declaredLicense: 'MIT',
          licenseSource: 'file',
          fallbackReason: null,
          files: [goodLicense],
          canonicalFiles: []
        }
      ],
      rust: [],
      extras: []
    });
    const beforeManifest = fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8');
    const fileA = path.join(base, 'a/LICENSE');
    const fileB = path.join(base, 'b/LICENSE');
    writeFile(fileA, 'license A\n');
    writeFile(fileB, 'license B\n');
    expect(() =>
      writeLicenseBundle({
        outDir,
        js: [
          {
            name: 'dup-js',
            version: '1.0.0',
            license: 'MIT',
            declaredLicense: 'MIT',
            licenseSource: 'file',
            fallbackReason: null,
            files: [fileA],
            canonicalFiles: []
          },
          {
            name: 'dup-js',
            version: '1.0.0',
            license: 'MIT',
            declaredLicense: 'MIT',
            licenseSource: 'file',
            fallbackReason: null,
            files: [fileB],
            canonicalFiles: []
          }
        ],
        rust: [],
        extras: []
      })
    ).toThrow(/同名同版本/);
    expect(fs.readFileSync(path.join(outDir, 'js/keep-me/LICENSE'), 'utf8')).toBe('good license\n');
    expect(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8')).toBe(beforeManifest);
  });
});

describe('CLI main（rust-only / 多 --rust-metadata）', () => {
  it('--rust-only 跳过 JS 采集、合并多个 cargo metadata 的 rust 许可全文并写 manifest', () => {
    const outDir = path.join(tmpRoot, 'out-rust-only');
    main([
      '--out',
      outDir,
      '--rust-only',
      '--rust-metadata',
      metadataNoResolvePath,
      `--rust-metadata=${metadataSecondPath}`,
      '--canonical-licenses',
      canonicalDir
    ]);
    expect(fs.existsSync(path.join(outDir, 'js'))).toBe(false);
    expect(fs.readFileSync(path.join(outDir, 'rust/solo/LICENSE'), 'utf8')).toBe('solo license\n');
    expect(fs.readFileSync(path.join(outDir, 'rust/second/LICENSE'), 'utf8')).toBe('second license\n');
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.js).toEqual([]);
    expect(manifest.rust.map((e: { name: string }) => e.name)).toEqual(['second', 'solo']);
  });

  it('未知参数仍抛错；--rust-only 缺 --out 抛用法错误', () => {
    expect(() => main(['--out', path.join(tmpRoot, 'out-bad'), '--unknown'])).toThrow(/未知参数/);
    expect(() => main(['--rust-only'])).toThrow(/用法|--out/);
  });

  it('CLI 值参数拒绝以 -- 开头的下一个参数', () => {
    for (const flag of ['--out', '--rust-metadata', '--extra', '--canonical-licenses']) {
      expect(() => main([flag, '--out', 'x']), flag).toThrow(/下一个参数以 -- 开头/);
    }
    expect(() => main(['--out', 'x', '--rust-metadata', '--lock', 'foo'])).toThrow(/--rust-metadata.*--lock/);
  });
});


describe('Task 2 minor 收口：锁解析共用、隔离、extras 冲突、Rust license_file/多版本、CLI', () => {
  it('collectRuntimeDepNames 与 check-notices 共用锁解析：跳过 dev/optional/workspace link', () => {
    const lock = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      runtime-a:
        specifier: ^1.0.0
        version: 1.0.0
      '@scope/rt':
        specifier: ^2.0.0
        version: 2.0.0
    devDependencies:
      dev-only:
        specifier: ^1.0.0
        version: 1.0.0
    optionalDependencies:
      opt-only:
        specifier: ^1.0.0
        version: 1.0.0
  packages/app:
    dependencies:
      '@bhxch/vviewer-core':
        specifier: workspace:*
        version: link:../core
      linked-other:
        specifier: workspace:*
        version: link:../other
      runtime-b:
        specifier: ^3.0.0
        version: 3.0.0

packages: {}
`;
    expect(collectRuntimeDepNames(lock)).toEqual(['runtime-a', '@scope/rt', 'runtime-b']);
  });

  it('repoRoot 缺 canonical-licenses 时不回落到模块默认真实仓库目录（隔离）', () => {
    const isoRoot = path.join(tmpRoot, 'isolated-repo');
    writeFile(
      path.join(isoRoot, 'pnpm-lock.yaml'),
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      iso-mit:
        specifier: ^1.0.0
        version: 1.0.0

packages: {}
`
    );
    writePackage(path.join(isoRoot, 'node_modules/iso-mit'), 'iso-mit', '1.0.0', 'MIT');
    const entries = collectJsLicenseEntries({ lockPath: path.join(isoRoot, 'pnpm-lock.yaml'), repoRoot: isoRoot });
    const iso = entries.find((e) => e.name === 'iso-mit');
    expect(iso?.licenseSource).toBe('missing');
    expect(iso?.canonicalFiles).toEqual([]);
    expect(() =>
      writeLicenseBundle({ outDir: path.join(isoRoot, 'out-isolated'), js: entries, rust: [], extras: [] })
    ).toThrow(/iso-mit/);
  });

  it('extras 目录缺失/非目录/含保留路径（manifest.json、js、rust）均 fail-fast', () => {
    const outDir = path.join(tmpRoot, 'out-extras-check');
    expect(() =>
      writeLicenseBundle({ outDir, js: [], rust: [], extras: [path.join(tmpRoot, 'no-such-extras')] })
    ).toThrow(/extras 目录不存在/);
    const fileExtra = path.join(tmpRoot, 'file-extra');
    writeFile(fileExtra, 'x');
    expect(() => writeLicenseBundle({ outDir, js: [], rust: [], extras: [fileExtra] })).toThrow(/extras 不是目录/);
    for (const reserved of ['manifest.json', 'js', 'rust']) {
      const extra = path.join(tmpRoot, `reserved-${reserved.replace('.', '-')}`);
      if (reserved === 'manifest.json') writeFile(path.join(extra, reserved), '{}');
      else writeFile(path.join(extra, reserved, 'x/LICENSE'), 'x\n');
      expect(() => writeLicenseBundle({ outDir, js: [], rust: [], extras: [extra] })).toThrow(
        new RegExp(`extras 目录含保留路径.*${reserved.replace('.', '\\.')}`)
      );
    }
  });

  it('canonical 映射单源：所有映射文件在仓库 canonical-licenses 存在', () => {
    const canonicalDir = path.join(constRoot(), 'tools/grammar-builder/canonical-licenses');
    for (const file of new Set(Object.values(CANONICAL_FILE))) {
      expect(fs.existsSync(path.join(canonicalDir, file)), file).toBe(true);
    }
  });

  it('Rust license_file 不再冒充 declaredLicense：有 license 时附加文件，无 license 时 UNKNOWN 且政策门拒绝', () => {
    const base = path.join(tmpRoot, 'rust-license-file');
    const crateDir = path.join(base, 'crate');
    writeFile(path.join(crateDir, 'Cargo.toml'), '[package]\nname = "lc"\n');
    writeFile(path.join(crateDir, 'LICENSE.custom'), 'custom license text\n');
    const metadataPath = path.join(base, 'metadata.json');
    writeFile(
      metadataPath,
      JSON.stringify({
        packages: [
          {
            name: 'lc',
            version: '1.0.0',
            license: 'MIT',
            license_file: 'LICENSE.custom',
            manifest_path: path.join(crateDir, 'Cargo.toml')
          },
          {
            name: 'lc-only-file',
            version: '1.0.1',
            license_file: 'LICENSE.custom',
            manifest_path: path.join(crateDir, 'Cargo.toml')
          }
        ]
      })
    );
    const entries = collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir });
    const lc = entries.find((e) => e.name === 'lc');
    expect(lc?.declaredLicense).toBe('MIT');
    expect(lc?.files.map((f) => path.basename(f))).toEqual(['LICENSE.custom']);
    const onlyFile = entries.find((e) => e.name === 'lc-only-file');
    expect(onlyFile?.declaredLicense).toBe('UNKNOWN');
    expect(onlyFile?.licenseSource).toBe('file');
    expect(() => writeLicenseBundle({ outDir: path.join(base, 'out'), js: [], rust: entries, extras: [] })).toThrow(
      /lc-only-file.*license-not-allowed|license-not-allowed.*lc-only-file/
    );
  });

  it('Rust 同名多版本同 crate 目录：内容一致合并写入并记录 versions；内容不一致 fail-fast', () => {
    const base = path.join(tmpRoot, 'rust-multi-version');
    const crateDir = path.join(base, 'crate');
    writeFile(path.join(crateDir, 'Cargo.toml'), '[package]\nname = "dup"\n');
    writeFile(path.join(crateDir, 'LICENSE'), 'same license text\n');
    const metadataPath = path.join(base, 'metadata.json');
    writeFile(
      metadataPath,
      JSON.stringify({
        packages: [
          { name: 'dup', version: '1.0.0', license: 'MIT', manifest_path: path.join(crateDir, 'Cargo.toml') },
          { name: 'dup', version: '2.0.0', license: 'MIT', manifest_path: path.join(crateDir, 'Cargo.toml') }
        ]
      })
    );
    const entries = collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir });
    expect(entries.map((e) => e.version)).toEqual(['1.0.0', '2.0.0']);
    const outDir = path.join(base, 'out');
    const summary = writeLicenseBundle({ outDir, js: [], rust: entries, extras: [] });
    expect(summary.rust).toBe(1);
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.rust).toHaveLength(1);
    expect(manifest.rust[0]).toMatchObject({ name: 'dup', versions: ['1.0.0', '2.0.0'] });
    expect(manifest.rust[0].version).toBeUndefined();

    // 不同目录模拟同名 crate 两版本随附不同许可内容
    const diffDir = path.join(base, 'crate2');
    writeFile(path.join(diffDir, 'Cargo.toml'), '[package]\nname = "dup2"\n');
    writeFile(path.join(diffDir, 'LICENSE.A'), 'license A\n');
    const diffDir2 = path.join(base, 'crate2-v2');
    writeFile(path.join(diffDir2, 'Cargo.toml'), '[package]\nname = "dup2"\n');
    writeFile(path.join(diffDir2, 'LICENSE.B'), 'license B\n');
    const meta3 = path.join(base, 'metadata3.json');
    writeFile(
      meta3,
      JSON.stringify({
        packages: [
          { name: 'dup2', version: '1.0.0', license: 'MIT', manifest_path: path.join(diffDir, 'Cargo.toml') },
          { name: 'dup2', version: '2.0.0', license: 'MIT', manifest_path: path.join(diffDir2, 'Cargo.toml') }
        ]
      })
    );
    const diffEntries = collectRustLicenseEntries({ metadataPath: meta3, canonicalLicensesDir: canonicalDir });
    const diffOut = path.join(base, 'out-diff');
    const diffSummary = writeLicenseBundle({ outDir: diffOut, js: [], rust: diffEntries, extras: [] });
    expect(diffSummary.rust).toBe(2);
    expect(fs.readFileSync(path.join(diffOut, 'rust/dup2/1.0.0/LICENSE.A'), 'utf8')).toBe('license A\n');
    expect(fs.readFileSync(path.join(diffOut, 'rust/dup2/2.0.0/LICENSE.B'), 'utf8')).toBe('license B\n');
    const diffManifest = JSON.parse(fs.readFileSync(path.join(diffOut, 'manifest.json'), 'utf8'));
    expect(diffManifest.rust).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'dup2', version: '1.0.0', files: ['1.0.0/LICENSE.A', '1.0.0/COPYRIGHT'] }),
        expect.objectContaining({ name: 'dup2', version: '2.0.0', files: ['2.0.0/LICENSE.B', '2.0.0/COPYRIGHT'] })
      ])
    );
  });

  it('CLI 多 --rust-metadata 同名 crate 多版本：mergeRustEntries 保留版本并在 manifest 记录 versions', () => {
    const base = path.join(tmpRoot, 'rust-cli-multi');
    const crateDir = path.join(base, 'crate');
    writeFile(path.join(crateDir, 'Cargo.toml'), '[package]\nname = "cli-dup"\n');
    writeFile(path.join(crateDir, 'LICENSE'), 'same license\n');
    const m1 = path.join(base, 'm1.json');
    const m2 = path.join(base, 'm2.json');
    writeFile(
      m1,
      JSON.stringify({
        packages: [{ name: 'cli-dup', version: '1.0.0', license: 'MIT', manifest_path: path.join(crateDir, 'Cargo.toml') }]
      })
    );
    writeFile(
      m2,
      JSON.stringify({
        packages: [{ name: 'cli-dup', version: '2.0.0', license: 'MIT', manifest_path: path.join(crateDir, 'Cargo.toml') }]
      })
    );
    const outDir = path.join(base, 'out');
    main(['--out', outDir, '--rust-only', '--rust-metadata', m1, '--rust-metadata', m2, '--canonical-licenses', canonicalDir]);
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.rust).toHaveLength(1);
    expect(manifest.rust[0]).toMatchObject({ name: 'cli-dup', versions: ['1.0.0', '2.0.0'] });
  });

  it('CLI --canonical-licenses 缺失/非目录与 --extra 缺失报错；未知参数报错', () => {
    const out = path.join(tmpRoot, 'out-cli');
    expect(() => main(['--out', out, '--canonical-licenses', path.join(tmpRoot, 'no-canon')])).toThrow(/不存在/);
    const canonFile = path.join(tmpRoot, 'canon-file');
    writeFile(canonFile, 'x');
    expect(() => main(['--out', out, '--canonical-licenses', canonFile])).toThrow(/不是目录/);
    expect(() => main(['--out', out, '--rust-only', '--extra', path.join(tmpRoot, 'no-extra')])).toThrow(
      /extras 目录不存在/
    );
    expect(() => main(['--out', out, '--bogus'])).toThrow(/未知参数/);
  });
});

function constRoot(): string {
  return process.cwd();
}


describe('MPL-2.0 SOURCE-NOTICE（Rust crate / 版本分目录）', () => {
  it('rust MPL crate 写 SOURCE-NOTICE（版本/checksum/crates.io 归档）；多版本分目录各自落位', () => {
    const outDir = path.join(tmpRoot, 'out-rust-mpl-notice');
    const rust = [
      {
        name: 'selectors',
        version: '0.25.0',
        declaredLicense: 'MPL-2.0',
        license: 'MPL-2.0',
        licenseSource: 'canonical',
        files: [],
        canonicalFiles: [],
        repository: 'https://github.com/servo/servo',
        checksum: 'a'.repeat(64)
      }
    ];
    writeLicenseBundle({ outDir, rust, extras: [], canonicalLicensesDir: canonicalDir });
    const notice = fs.readFileSync(path.join(outDir, 'rust/selectors/SOURCE-NOTICE'), 'utf8');
    expect(notice).toContain('Rust crate');
    expect(notice).toContain('selectors@0.25.0');
    expect(notice).toContain('https://crates.io/api/v1/crates/selectors/0.25.0/download');
    expect(notice).toContain('https://github.com/servo/servo');
    expect(notice).toContain('a'.repeat(64));
  });
});

describe('COPYRIGHT 兜底与真实版权行判定（②a）', () => {
  it('hasRealCopyrightLine：Markdown 前缀算数、占位与条款散文化不算', () => {
    expect(hasRealCopyrightLine('# Copyright (c) 2024 Foo')).toBe(true);
    expect(hasRealCopyrightLine('* Copyright (c) 2024 Foo')).toBe(true);
    expect(hasRealCopyrightLine('> © 2024 Foo')).toBe(true);
    expect(hasRealCopyrightLine('Copyright (c) Feross Aboukhadijeh, and other contributors.')).toBe(true);
    expect(hasRealCopyrightLine('Copyright (c) <year> <copyright holders>')).toBe(false);
    expect(hasRealCopyrightLine('Copyright [yyyy] [name of copyright owner]')).toBe(false);
    expect(
      hasRealCopyrightLine(
        'copyright notice that is included in or attached to the work\n' +
          'copyright license to reproduce, prepare Derivative Works of,\n' +
          '(c) You must retain, in the Source form of any Derivative Works\n' +
          'copyright notice and this permission notice appear in all copies.\n' +
          'retain the above copyright notice\n' +
          '(c) retain the above copyright notice in all copies.'
      )
    ).toBe(false);
    // 真实 canonical MPL-2.0 全文的 `(c) under Patent Claims ...` 是许可条款散文，不算版权行
    const realMpl = fs.readFileSync(
      path.join(constRoot(), 'tools/grammar-builder/canonical-licenses/MPL-2.0.txt'),
      'utf8'
    );
    expect(hasRealCopyrightLine(realMpl)).toBe(false);
    expect(hasRealCopyrightLine('MIT License\n\nPermission is hereby granted...')).toBe(false);
  });

  it('hasRealCopyrightLine：真实 Artistic-2.0 canonical 正文（许可文档自身版权/条款散文）不算版权行', () => {
    const realArtistic = fs.readFileSync(
      path.join(constRoot(), 'tools/grammar-builder/canonical-licenses/Artistic-2.0.txt'),
      'utf8'
    );
    expect(hasRealCopyrightLine(realArtistic)).toBe(false);
    expect(hasRealCopyrightLine('    (c)  allow anyone who receives a copy of the Modified Version to')).toBe(false);
    expect(hasRealCopyrightLine('    Copyright Holder, and derivatives of that collection and/or of')).toBe(false);
  });

  it('hasRealCopyrightLine：真实 Unicode-3.0 / Unicode-DFS-2016 / Zlib canonical 模板版权行不算，回退条目仍生成 COPYRIGHT', () => {
    const realCanonicalDir = path.join(constRoot(), 'tools/grammar-builder/canonical-licenses');
    for (const file of ['Unicode-3.0.txt', 'Unicode-DFS-2016.txt', 'Zlib.txt']) {
      const text = fs.readFileSync(path.join(realCanonicalDir, file), 'utf8');
      expect(hasRealCopyrightLine(text), file).toBe(false);
    }
    const outDir = path.join(tmpRoot, 'out-copyright-canonical-templates');
    const fixtures: Array<[string, string]> = [
      ['unicode3-fallback', 'Unicode-3.0'],
      ['unicode-dfs-fallback', 'Unicode-DFS-2016'],
      ['zlib-fallback', 'Zlib']
    ];
    writeLicenseBundle({
      outDir,
      js: fixtures.map(([name, license]) => ({
        name,
        version: '1.0.0',
        license,
        declaredLicense: license,
        licenseSource: 'canonical',
        fallbackReason: 'license-file-missing',
        files: [],
        canonicalFiles: [path.join(realCanonicalDir, `${license}.txt`)]
      })),
      rust: [],
      extras: [],
      canonicalLicensesDir: realCanonicalDir
    });
    for (const [name, license] of fixtures) {
      expect(fs.readFileSync(path.join(outDir, `js/${name}/COPYRIGHT`), 'utf8')).toBe(
        `Version: 1.0.0\nLicense: ${license} (canonical)\n`
      );
    }
  });

  it('canonical Artistic-2.0 回退条目（真实 canonical 全文）生成 COPYRIGHT 归属元数据', () => {
    const realCanonicalDir = path.join(constRoot(), 'tools/grammar-builder/canonical-licenses');
    const outDir = path.join(tmpRoot, 'out-copyright-artistic');
    writeLicenseBundle({
      outDir,
      js: [
        {
          name: 'artistic-fallback',
          version: '1.0.0',
          license: 'Artistic-2.0',
          declaredLicense: 'Artistic-2.0',
          licenseSource: 'canonical',
          fallbackReason: 'license-file-missing',
          files: [],
          canonicalFiles: [path.join(realCanonicalDir, 'Artistic-2.0.txt')]
        }
      ],
      rust: [],
      extras: [],
      canonicalLicensesDir: realCanonicalDir
    });
    expect(fs.readFileSync(path.join(outDir, 'js/artistic-fallback/COPYRIGHT'), 'utf8')).toBe(
      'Version: 1.0.0\nLicense: Artistic-2.0 (canonical)\n'
    );
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.js.find((e: { name: string }) => e.name === 'artistic-fallback')).toMatchObject({
      name: 'artistic-fallback',
      version: '1.0.0',
      licenseSource: 'canonical',
      files: ['LICENSE-canonical.txt', 'COPYRIGHT']
    });
  });

  it('无真实版权行的条目生成 COPYRIGHT（Author 或 Upstream repository）并进 manifest files', () => {
    const js = collectJsLicenseEntries({ lockPath, repoRoot }).filter((e) => e.name === 'copy-author');
    expect(js).toHaveLength(1);
    expect((js[0] as unknown as { author?: string }).author).toBe('Alice <a@example.com>');
    const outDir = path.join(tmpRoot, 'out-copyright-author');
    writeLicenseBundle({ outDir, js, rust: [], extras: [] });
    const copyright = fs.readFileSync(path.join(outDir, 'js/copy-author/COPYRIGHT'), 'utf8');
    expect(copyright).toContain('Author: Alice <a@example.com>\n');
    expect(copyright).toContain('Upstream repository: https://example.com/a.git\n');
    expect(copyright).toContain('Version: 1.0.0\n');
    expect(copyright).toContain('License: MIT (file)\n');
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    const entry = manifest.js.find((e: { name: string }) => e.name === 'copy-author');
    expect(entry).toMatchObject({ name: 'copy-author', version: '1.0.0', files: ['LICENSE', 'COPYRIGHT'] });
  });

  it('只有 repository 无 author 的条目 COPYRIGHT 写 Upstream repository 行', () => {
    const js = collectJsLicenseEntries({ lockPath, repoRoot }).filter((e) => e.name === 'copy-repo');
    expect(js).toHaveLength(1);
    expect((js[0] as unknown as { author?: string }).author).toBeUndefined();
    const outDir = path.join(tmpRoot, 'out-copyright-repo');
    writeLicenseBundle({ outDir, js, rust: [], extras: [] });
    const copyright = fs.readFileSync(path.join(outDir, 'js/copy-repo/COPYRIGHT'), 'utf8');
    expect(copyright).toContain('Upstream repository: https://example.com/b.git\n');
    expect(copyright).not.toContain('Author:');
    expect(copyright).toContain('Version: 1.0.0\n');
    expect(copyright).toContain('License: MIT (file)\n');
  });

  it('已有真实版权行的条目不生成 COPYRIGHT', () => {
    const js = collectJsLicenseEntries({ lockPath, repoRoot }).filter((e) => e.name === 'copy-real');
    expect(js).toHaveLength(1);
    const outDir = path.join(tmpRoot, 'out-copyright-real');
    writeLicenseBundle({ outDir, js, rust: [], extras: [] });
    expect(fs.existsSync(path.join(outDir, 'js/copy-real/COPYRIGHT'))).toBe(false);
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    const entry = manifest.js.find((e: { name: string }) => e.name === 'copy-real');
    expect(entry).toMatchObject({ name: 'copy-real', version: '1.0.0', files: ['LICENSE'] });
  });

  it('Rust 条目缺版权行生成 COPYRIGHT 含 Upstream repository', () => {
    const rust = collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir }).filter(
      (e) => e.name === 'nocp-crate'
    );
    expect(rust).toHaveLength(1);
    expect((rust[0] as unknown as { authors?: string }).authors).toBeUndefined();
    const outDir = path.join(tmpRoot, 'out-rust-copyright');
    writeLicenseBundle({ outDir, js: [], rust, extras: [] });
    const copyright = fs.readFileSync(path.join(outDir, 'rust/nocp-crate/COPYRIGHT'), 'utf8');
    expect(copyright).toContain('Upstream repository: https://example.com/nocp.git\n');
    expect(copyright).not.toContain('Author:');
    expect(copyright).toContain('Version: 0.2.9\n');
    expect(copyright).toContain('License: MIT (file)\n');
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    const entry = manifest.rust.find((e: { name: string }) => e.name === 'nocp-crate');
    expect(entry).toMatchObject({ name: 'nocp-crate', files: ['LICENSE', 'COPYRIGHT'] });
  });

  it('Rust 条目有 authors 时 COPYRIGHT 写 Author 行', () => {
    const rust = collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir }).filter(
      (e) => e.name === 'serde'
    );
    expect(rust).toHaveLength(1);
    expect((rust[0] as unknown as { authors?: string }).authors).toBe('Serde Author <serde@example.com>');
    const outDir = path.join(tmpRoot, 'out-rust-authors');
    writeLicenseBundle({ outDir, js: [], rust, extras: [] });
    const copyright = fs.readFileSync(path.join(outDir, 'rust/serde/COPYRIGHT'), 'utf8');
    expect(copyright).toContain('Author: Serde Author <serde@example.com>\n');
    expect(copyright).not.toContain('Upstream repository:');
    expect(copyright).toContain('Version: 1.0.0\n');
    expect(copyright).toContain('License: MIT OR Apache-2.0 (file)\n');
  });

  it('Rust 条目走 PACKAGE_METADATA_OVERRIDES 兜底（libappindicator-sys@0.10.0）：COPYRIGHT 含 Upstream repository，非匹配版本不沿用', () => {
    const overrideRoot = path.join(tmpRoot, 'rust-override-fixture');
    const v10Dir = path.join(overrideRoot, 'libappindicator-sys-0.10.0');
    const v09Dir = path.join(overrideRoot, 'libappindicator-sys-0.9.0');
    writeFile(path.join(v10Dir, 'Cargo.toml'), '[package]\nname = "libappindicator-sys"\n');
    writeFile(path.join(v09Dir, 'Cargo.toml'), '[package]\nname = "libappindicator-sys"\n');
    const overrideMeta = path.join(overrideRoot, 'cargo-metadata.json');
    writeFile(
      overrideMeta,
      JSON.stringify({
        packages: [
          {
            name: 'libappindicator-sys',
            version: '0.10.0',
            license: 'Apache-2.0 OR MIT',
            authors: [],
            repository: null,
            manifest_path: path.join(v10Dir, 'Cargo.toml')
          },
          {
            name: 'libappindicator-sys',
            version: '0.9.0',
            license: 'Apache-2.0 OR MIT',
            authors: [],
            repository: null,
            manifest_path: path.join(v09Dir, 'Cargo.toml')
          }
        ]
      })
    );
    const entries = collectRustLicenseEntries({ metadataPath: overrideMeta, canonicalLicensesDir: canonicalDir });
    const matched = entries.find((e) => e.version === '0.10.0');
    expect(matched?.repository).toBe('https://github.com/tauri-apps/libappindicator-rs');
    expect((matched as unknown as { authors?: string }).authors).toBeUndefined();
    expect(matched?.licenseSource).toBe('canonical');
    const other = entries.find((e) => e.version === '0.9.0');
    expect(other?.repository).toBeUndefined();
    expect((other as unknown as { authors?: string }).authors).toBeUndefined();

    const outDir = path.join(tmpRoot, 'out-rust-override');
    writeLicenseBundle({
      outDir,
      js: [],
      rust: matched ? [matched] : [],
      extras: [],
      canonicalLicensesDir: canonicalDir
    });
    const copyright = fs.readFileSync(path.join(outDir, 'rust/libappindicator-sys/COPYRIGHT'), 'utf8');
    expect(copyright).toContain('Upstream repository: https://github.com/tauri-apps/libappindicator-rs\n');
    expect(copyright).not.toContain('Author:');
    expect(copyright).toContain('Version: 0.10.0\n');
    expect(copyright).toContain('License: Apache-2.0 OR MIT (canonical)\n');
  });

  it('collectJsLicenseEntries author：contributors 字符串/对象拼接回退', () => {
    const js = collectJsLicenseEntries({ lockPath, repoRoot }).filter((e) => e.name === 'copy-contrib');
    expect(js).toHaveLength(1);
    const author = 'Bob <b@example.com>, Carol (https://carol.example)';
    expect((js[0] as unknown as { author?: string }).author).toBe(author);
    const outDir = path.join(tmpRoot, 'out-copyright-contrib');
    writeLicenseBundle({ outDir, js, rust: [], extras: [] });
    const copyright = fs.readFileSync(path.join(outDir, 'js/copy-contrib/COPYRIGHT'), 'utf8');
    expect(copyright).toContain(`Author: ${author}\n`);
    expect(copyright).not.toContain('Upstream repository:');
  });

  it('canonical 回退条目缺版权行也写 COPYRIGHT：仅 Version/License 有值行，License 记 canonical 来源', () => {
    const js = collectJsLicenseEntries({ lockPath, repoRoot }).filter((e) => e.name === 'beta');
    expect(js).toHaveLength(1);
    const outDir = path.join(tmpRoot, 'out-copyright-canonical');
    writeLicenseBundle({ outDir, js, rust: [], extras: [] });
    const copyright = fs.readFileSync(path.join(outDir, 'js/beta/COPYRIGHT'), 'utf8');
    expect(copyright).toBe('Version: 2.0.0\nLicense: ISC (canonical)\n');
  });
});

describe('collectJsRuntimeClosure / checkLicenseBundle（②b）', () => {
  let workRoot: string;
  let closureRepo: string;
  let closureLock: string;
  let bundleRepo: string;
  let bundleLock: string;
  let bundleCanonicalDir: string;
  let rustMetaA: string;
  let rustMetaB: string;

  function cloneBundle(src: string, label: string): string {
    const dest = path.join(workRoot, `clone-${label}`);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(src, dest, { recursive: true });
    return dest;
  }

  interface ManifestEntry {
    name: string;
    version?: string;
    versions?: string[];
    files: string[];
    [key: string]: unknown;
  }

  interface Manifest {
    schemaVersion: number;
    js: ManifestEntry[];
    rust: ManifestEntry[];
  }

  function readManifest(dir: string): Manifest {
    return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Manifest;
  }

  function writeManifest(dir: string, manifest: unknown): void {
    writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }

  function buildJsBundle(label: string): string {
    const outDir = path.join(workRoot, `js-bundle-${label}`);
    const js = collectJsLicenseEntries({
      lockPath: bundleLock,
      repoRoot: bundleRepo,
      canonicalLicensesDir: bundleCanonicalDir
    });
    writeLicenseBundle({ outDir, js, rust: [], extras: [], canonicalLicensesDir: bundleCanonicalDir });
    return outDir;
  }

  function buildRustBundle(label: string, metadataPaths: string[]): string {
    const outDir = path.join(workRoot, `rust-bundle-${label}`);
    const rust = [];
    for (const metadataPath of metadataPaths) {
      rust.push(...collectRustLicenseEntries({ metadataPath, canonicalLicensesDir: canonicalDir }));
    }
    writeLicenseBundle({ outDir, js: [], rust, extras: [], canonicalLicensesDir: canonicalDir });
    return outDir;
  }

  beforeAll(() => {
    workRoot = path.join(tmpRoot, 'task4');

    // 闭包 fixture：peer 后缀版本与非 semver URL 版本
    closureRepo = path.join(workRoot, 'closure-repo');
    closureLock = path.join(closureRepo, 'pnpm-lock.yaml');
    writeFile(
      closureLock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      foo:
        specifier: ^1.2.3
        version: 1.2.3(peer@1)
      url-pkg:
        specifier: https://cdn.example/url-pkg-0.5.0.tgz
        version: https://cdn.example/url-pkg-0.5.0.tgz

packages: {}

snapshots:
  'foo@1.2.3(peer@1)':
    dependencies:
      peer: 1.0.0
  'url-pkg@https://cdn.example/url-pkg-0.5.0.tgz': {}
  peer@1.0.0: {}
`
    );

    // 通过形态 JS bundle fixture：真实版权行 / COPYRIGHT(Author) / COPYRIGHT(Upstream repository) /
    // 同名多版本合并（versions）/ 同名多版本分目录（<version>/COPYRIGHT）
    bundleRepo = path.join(workRoot, 'bundle-repo');
    bundleLock = path.join(bundleRepo, 'pnpm-lock.yaml');
    bundleCanonicalDir = path.join(bundleRepo, 'tools/grammar-builder/canonical-licenses');
    writeFile(path.join(bundleCanonicalDir, 'ISC.txt'), 'CANONICAL ISC\n');
    writeFile(
      bundleLock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      ck-alpha:
        specifier: ^1.0.0
        version: 1.0.0
      ck-beta:
        specifier: ^2.0.0
        version: 2.0.0
      ck-gamma:
        specifier: ^4.0.0
        version: 4.0.0
      ck-merge:
        specifier: ^1.0.0
        version: 1.0.0
      ck-multi:
        specifier: ^1.0.0
        version: 1.0.0
  packages/app:
    dependencies:
      ck-merge:
        specifier: ^2.0.0
        version: 2.0.0
      ck-multi:
        specifier: ^2.0.0
        version: 2.0.0

packages: {}

snapshots:
  ck-alpha@1.0.0: {}
  ck-beta@2.0.0: {}
  ck-gamma@4.0.0: {}
  ck-merge@1.0.0: {}
  ck-merge@2.0.0: {}
  ck-multi@1.0.0: {}
  ck-multi@2.0.0: {}
`
    );

    // ck-alpha：真实版权行 + 第二个无版权行的 NOTICE 文件
    writePackage(path.join(bundleRepo, 'node_modules/ck-alpha'), 'ck-alpha', '1.0.0', 'MIT');
    writeFile(path.join(bundleRepo, 'node_modules/ck-alpha/LICENSE'), 'Copyright (c) 2024 CK Alpha\nMIT body\n');
    writeFile(path.join(bundleRepo, 'node_modules/ck-alpha/NOTICE'), 'alpha notice body\n');

    // ck-gamma：无版权行 + author → COPYRIGHT(Author)
    const gammaDir = path.join(bundleRepo, 'node_modules/.pnpm/ck-gamma@4.0.0/node_modules/ck-gamma');
    writeFile(
      path.join(gammaDir, 'package.json'),
      JSON.stringify({ name: 'ck-gamma', version: '4.0.0', license: 'MIT', author: 'Gamma Author <g@example.com>' })
    );
    writeFile(path.join(gammaDir, 'LICENSE'), 'MIT body without copyright\n');

    // ck-beta：缺许可文件 → canonical 回退 + repository → COPYRIGHT(Upstream repository)
    const betaDir = path.join(bundleRepo, 'node_modules/ck-beta');
    writeFile(
      path.join(betaDir, 'package.json'),
      JSON.stringify({
        name: 'ck-beta',
        version: '2.0.0',
        license: 'ISC',
        repository: 'https://example.com/ck-beta.git'
      })
    );

    // ck-merge：同名两版本许可正文一致（有真实版权行）→ 合并目录 + manifest versions
    for (const version of ['1.0.0', '2.0.0']) {
      const dir = path.join(bundleRepo, `node_modules/.pnpm/ck-merge@${version}/node_modules/ck-merge`);
      writePackage(dir, 'ck-merge', version, 'MIT');
      writeFile(path.join(dir, 'LICENSE'), 'Copyright (c) 2024 CK Merge\nsame license\n');
    }

    // ck-multi：同名两版本许可正文不同（无版权行 + author）→ 分版本目录 + <version>/COPYRIGHT
    for (const [version, text] of [
      ['1.0.0', 'multi one body\n'],
      ['2.0.0', 'multi two body\n']
    ] as Array<[string, string]>) {
      const dir = path.join(bundleRepo, `node_modules/.pnpm/ck-multi@${version}/node_modules/ck-multi`);
      writeFile(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'ck-multi', version, license: 'MIT', author: 'Multi Author <m@example.com>' })
      );
      writeFile(path.join(dir, 'LICENSE'), text);
    }

    // Rust metadata fixture：两个 metadata 合并（r-one 无版权行+author / r-two 真实版权行 / r-three 无版权行+author）
    const rustRegistry = path.join(workRoot, 'rust-registry');
    const rOneDir = path.join(rustRegistry, 'r-one-1.0.0');
    writeFile(path.join(rOneDir, 'Cargo.toml'), '[package]\nname = "r-one"\n');
    writeFile(path.join(rOneDir, 'LICENSE'), 'one license without copyright\n');
    const rTwoDir = path.join(rustRegistry, 'r-two-2.0.0');
    writeFile(path.join(rTwoDir, 'Cargo.toml'), '[package]\nname = "r-two"\n');
    writeFile(path.join(rTwoDir, 'LICENSE'), 'Copyright (c) 2024 R Two\nsecond license\n');
    const rThreeDir = path.join(rustRegistry, 'r-three-3.0.0');
    writeFile(path.join(rThreeDir, 'Cargo.toml'), '[package]\nname = "r-three"\n');
    writeFile(path.join(rThreeDir, 'LICENSE'), 'third license without copyright\n');

    rustMetaA = path.join(workRoot, 'rust-meta-a.json');
    writeFile(
      rustMetaA,
      JSON.stringify({
        packages: [
          {
            name: 'r-one',
            version: '1.0.0',
            license: 'MIT',
            authors: ['Rust Author <r@example.com>'],
            manifest_path: path.join(rOneDir, 'Cargo.toml')
          },
          {
            name: 'r-two',
            version: '2.0.0',
            license: 'MIT',
            manifest_path: path.join(rTwoDir, 'Cargo.toml')
          }
        ]
      })
    );
    rustMetaB = path.join(workRoot, 'rust-meta-b.json');
    writeFile(
      rustMetaB,
      JSON.stringify({
        packages: [
          {
            name: 'r-three',
            version: '3.0.0',
            license: 'MIT',
            authors: ['Three <t@example.com>'],
            manifest_path: path.join(rThreeDir, 'Cargo.toml')
          }
        ]
      })
    );
  });

  it('collectJsRuntimeClosure 返回闭包全部 name/baseVersion/lockVersion（含 peer 后缀与非 semver URL）', () => {
    const closure = collectJsRuntimeClosure({ lockPath: closureLock, repoRoot: closureRepo });
    expect(closure).toEqual([
      { name: 'foo', baseVersion: '1.2.3', lockVersion: '1.2.3(peer@1)' },
      { name: 'peer', baseVersion: '1.0.0', lockVersion: '1.0.0' },
      {
        name: 'url-pkg',
        baseVersion: 'https://cdn.example/url-pkg-0.5.0.tgz',
        lockVersion: 'https://cdn.example/url-pkg-0.5.0.tgz'
      }
    ]);
  });

  it('collectJsRuntimeClosure 缺省 lockPath 取 <repoRoot>/pnpm-lock.yaml，相对 lockPath 按 repoRoot 解析', () => {
    const expected = collectJsRuntimeClosure({ lockPath: closureLock, repoRoot: closureRepo });
    expect(expected.length).toBeGreaterThan(0);
    expect(collectJsRuntimeClosure({ repoRoot: closureRepo })).toEqual(expected);
    expect(collectJsRuntimeClosure({ lockPath: 'pnpm-lock.yaml', repoRoot: closureRepo })).toEqual(expected);
  });

  it('checkLicenseBundle 通过真实形态 fixture bundle', () => {
    const bundleDir = buildJsBundle('pass');
    const manifest = readManifest(bundleDir);
    expect(manifest.js.length).toBe(6);
    expect(fs.existsSync(path.join(bundleDir, 'js/ck-gamma/COPYRIGHT'))).toBe(true);
    expect(fs.existsSync(path.join(bundleDir, 'js/ck-multi/1.0.0/COPYRIGHT'))).toBe(true);

    const res = checkLicenseBundle({
      bundleDir,
      expect: ['js'],
      lockPath: bundleLock,
      repoRoot: bundleRepo,
      canonicalLicensesDir: bundleCanonicalDir
    });
    expect(res.problems).toEqual([]);
    expect(res.checked).toBe(manifest.js.length);
  });

  it('checkLicenseBundle 缺版本/缺文件/空文本/缺版权行分别报问题', () => {
    const base = buildJsBundle('bad-base');
    const opts: { expect: Array<'js' | 'rust'>; lockPath: string; repoRoot: string } = {
      expect: ['js'],
      lockPath: bundleLock,
      repoRoot: bundleRepo
    };

    // 缺版本（同名多版本）：删掉 ck-multi@2.0.0 的 manifest 条目
    const missingVersion = cloneBundle(base, 'missing-version');
    const m1 = readManifest(missingVersion);
    m1.js = m1.js.filter((e) => !(e.name === 'ck-multi' && e.version === '2.0.0'));
    writeManifest(missingVersion, m1);
    const r1 = checkLicenseBundle({ bundleDir: missingVersion, ...opts });
    expect(r1.problems).toEqual(['JS 闭包缺失许可条目：ck-multi@2.0.0']);

    // 缺文件
    const missingFile = cloneBundle(base, 'missing-file');
    fs.rmSync(path.join(missingFile, 'js/ck-alpha/LICENSE'));
    const r2 = checkLicenseBundle({ bundleDir: missingFile, ...opts });
    expect(r2.problems).toContain('缺许可文本文件：js/ck-alpha/LICENSE');

    // 空文本（仅 NOTICE 空白，LICENSE 仍有真实版权行 → 不报缺版权行）
    const emptyFile = cloneBundle(base, 'empty-file');
    fs.writeFileSync(path.join(emptyFile, 'js/ck-alpha/NOTICE'), '  \n');
    const r3 = checkLicenseBundle({ bundleDir: emptyFile, ...opts });
    expect(r3.problems).toEqual(['许可文本为空：js/ck-alpha/NOTICE']);

    // 缺版权行：删掉 COPYRIGHT 且从 manifest files 移除
    const noCopyright = cloneBundle(base, 'no-copyright');
    const m4 = readManifest(noCopyright);
    const gamma = m4.js.find((e) => e.name === 'ck-gamma');
    if (!gamma) throw new Error('ck-gamma manifest entry missing');
    gamma.files = gamma.files.filter((f) => f !== 'COPYRIGHT');
    writeManifest(noCopyright, m4);
    fs.rmSync(path.join(noCopyright, 'js/ck-gamma/COPYRIGHT'));
    const r4 = checkLicenseBundle({ bundleDir: noCopyright, ...opts });
    expect(r4.problems).toEqual(['缺版权行：js/ck-gamma']);

    // COPYRIGHT 仅 Version/License 行（无 Author/Upstream repository/真实版权行）→ 仍判缺版权行
    const metaMissing = cloneBundle(base, 'meta-missing');
    fs.writeFileSync(
      path.join(metaMissing, 'js/ck-gamma/COPYRIGHT'),
      'Version: 4.0.0\nLicense: MIT (file)\n'
    );
    const r5 = checkLicenseBundle({ bundleDir: metaMissing, ...opts });
    expect(r5.problems).toEqual(['缺版权行：js/ck-gamma']);

    // 多余条目 + 路径越界
    const extra = cloneBundle(base, 'extra');
    writeFile(path.join(extra, 'js/ck-extra/LICENSE'), 'Copyright (c) 2024 Extra\n');
    const m6 = readManifest(extra);
    m6.js.push({ name: 'ck-extra', version: '1.0.0', files: ['LICENSE'] });
    m6.js.push({ name: 'ck-escape', version: '1.0.0', files: ['../ck-alpha/LICENSE'] });
    writeManifest(extra, m6);
    const r6 = checkLicenseBundle({ bundleDir: extra, ...opts });
    expect(r6.problems).toContain('JS 许可条目多余：ck-extra@1.0.0');
    expect(r6.problems.some((p) => p.includes('许可文件路径越界'))).toBe(true);

    // manifest 缺失或非法 JSON
    const badManifest = cloneBundle(base, 'bad-manifest');
    fs.writeFileSync(path.join(badManifest, 'manifest.json'), '{not json');
    const r7 = checkLicenseBundle({ bundleDir: badManifest, ...opts });
    expect(r7.problems).toEqual([`manifest 缺失或非法：${path.join(badManifest, 'manifest.json')}`]);
    expect(r7.checked).toBe(0);
  });

  it('checkLicenseBundle xlsx 类 URL 锁版本按 versionMatches 匹配不误报', () => {
    const urlRepo = path.join(workRoot, 'url-repo');
    const urlLock = path.join(urlRepo, 'pnpm-lock.yaml');
    writeFile(
      urlLock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      url-pkg:
        specifier: https://cdn.example/url-pkg-0.5.0.tgz
        version: https://cdn.example/url-pkg-0.5.0.tgz

packages: {}

snapshots:
  'url-pkg@https://cdn.example/url-pkg-0.5.0.tgz': {}
`
    );
    writePackage(path.join(urlRepo, 'node_modules/url-pkg'), 'url-pkg', '0.5.0', 'MIT');
    writeFile(path.join(urlRepo, 'node_modules/url-pkg/LICENSE'), 'Copyright (c) 2024 URL Pkg\nMIT body\n');

    const outDir = path.join(workRoot, 'url-bundle');
    const js = collectJsLicenseEntries({ lockPath: urlLock, repoRoot: urlRepo });
    expect(js.map((e) => `${e.name}@${e.version}`)).toEqual(['url-pkg@0.5.0']);
    writeLicenseBundle({ outDir, js, rust: [], extras: [] });

    const res = checkLicenseBundle({ bundleDir: outDir, expect: ['js'], lockPath: urlLock, repoRoot: urlRepo });
    expect(res.problems).toEqual([]);

    // manifest 条目缺版本/空版本：不得被 URL 锁版本 includes('') 误匹配，明确报缺版本
    const noVersionDir = cloneBundle(outDir, 'url-no-version');
    const mNoVersion = readManifest(noVersionDir);
    for (const e of mNoVersion.js) delete e.version;
    writeManifest(noVersionDir, mNoVersion);
    const noVersion = checkLicenseBundle({
      bundleDir: noVersionDir,
      expect: ['js'],
      lockPath: urlLock,
      repoRoot: urlRepo
    });
    expect(noVersion.problems).toEqual([
      'manifest 条目缺版本：js/url-pkg',
      'JS 闭包缺失许可条目：url-pkg@https://cdn.example/url-pkg-0.5.0.tgz'
    ]);

    const emptyVersionDir = cloneBundle(outDir, 'url-empty-version');
    const mEmptyVersion = readManifest(emptyVersionDir);
    for (const e of mEmptyVersion.js) e.version = '';
    writeManifest(emptyVersionDir, mEmptyVersion);
    const emptyVersion = checkLicenseBundle({
      bundleDir: emptyVersionDir,
      expect: ['js'],
      lockPath: urlLock,
      repoRoot: urlRepo
    });
    expect(emptyVersion.problems).toEqual([
      'manifest 条目缺版本：js/url-pkg',
      'JS 闭包缺失许可条目：url-pkg@https://cdn.example/url-pkg-0.5.0.tgz'
    ]);
  });

  it('package.json 缺 author/repository 的 @paged-media/introspect-wasm 走归属兜底生成 COPYRIGHT', () => {
    const metaRepo = path.join(workRoot, 'meta-override-repo');
    const metaLock = path.join(metaRepo, 'pnpm-lock.yaml');
    writeFile(
      metaLock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      '@paged-media/introspect-wasm':
        specifier: ^0.73.4
        version: 0.73.4

packages: {}

snapshots:
  '@paged-media/introspect-wasm@0.73.4': {}
`
    );
    const pkgDir = path.join(metaRepo, 'node_modules/@paged-media/introspect-wasm');
    writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({ name: '@paged-media/introspect-wasm', version: '0.73.4', license: 'MIT' })
    );
    writeFile(path.join(pkgDir, 'LICENSE'), 'MIT body without copyright\n');
    const js = collectJsLicenseEntries({ lockPath: metaLock, repoRoot: metaRepo });
    expect(js).toHaveLength(1);
    expect(js[0]?.repository).toBe('https://github.com/paged-media/paged');
    const outDir = path.join(workRoot, 'meta-override-bundle');
    writeLicenseBundle({ outDir, js, rust: [], extras: [] });
    expect(fs.readFileSync(path.join(outDir, 'js/@paged-media/introspect-wasm/COPYRIGHT'), 'utf8')).toContain(
      'Upstream repository: https://github.com/paged-media/paged\n'
    );
  });

  it('PACKAGE_METADATA_OVERRIDES 按 name@version 精确匹配：其它版本不沿用旧归属', () => {
    const metaRepo = path.join(workRoot, 'meta-override-other-repo');
    const metaLock = path.join(metaRepo, 'pnpm-lock.yaml');
    writeFile(
      metaLock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      '@paged-media/introspect-wasm':
        specifier: ^0.73.5
        version: 0.73.5

packages: {}

snapshots:
  '@paged-media/introspect-wasm@0.73.5': {}
`
    );
    const pkgDir = path.join(metaRepo, 'node_modules/@paged-media/introspect-wasm');
    writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({ name: '@paged-media/introspect-wasm', version: '0.73.5', license: 'MIT' })
    );
    writeFile(path.join(pkgDir, 'LICENSE'), 'MIT body without copyright\n');
    const js = collectJsLicenseEntries({ lockPath: metaLock, repoRoot: metaRepo });
    expect(js).toHaveLength(1);
    expect(js[0]?.repository).toBeUndefined();
    expect(js[0]?.author).toBeUndefined();
  });

  it('checkLicenseBundle --expect rust 覆盖比对', () => {
    const bundleDir = buildRustBundle('pass', [rustMetaA, rustMetaB]);
    const manifest = readManifest(bundleDir);
    expect(manifest.rust.map((e) => e.name)).toEqual(['r-one', 'r-three', 'r-two']);

    // 缺 rust metadata 参数
    const noMeta = checkLicenseBundle({
      bundleDir,
      expect: ['rust'],
      lockPath: bundleLock,
      repoRoot: bundleRepo
    });
    expect(noMeta.problems).toEqual(['--expect rust 需要 --rust-metadata']);

    // 一致通过（多 metadata 合并）
    const ok = checkLicenseBundle({
      bundleDir,
      expect: ['rust'],
      lockPath: bundleLock,
      repoRoot: bundleRepo,
      rustMetadataPaths: [rustMetaA, rustMetaB],
      canonicalLicensesDir: canonicalDir
    });
    expect(ok.problems).toEqual([]);
    expect(ok.checked).toBe(manifest.rust.length);

    // 缺 crate
    const missingDir = cloneBundle(bundleDir, 'rust-missing');
    const mMissing = readManifest(missingDir);
    mMissing.rust = mMissing.rust.filter((e) => e.name !== 'r-two');
    writeManifest(missingDir, mMissing);
    const missing = checkLicenseBundle({
      bundleDir: missingDir,
      expect: ['rust'],
      rustMetadataPaths: [rustMetaA, rustMetaB],
      canonicalLicensesDir: canonicalDir
    });
    expect(missing.problems).toEqual(['Rust 闭包缺失许可条目：r-two@2.0.0']);

    // 多 crate
    const extraDir = cloneBundle(bundleDir, 'rust-extra');
    writeFile(path.join(extraDir, 'rust/r-extra/LICENSE'), 'Copyright (c) 2024 Extra\n');
    const mExtra = readManifest(extraDir);
    mExtra.rust.push({ name: 'r-extra', version: '9.9.9', files: ['LICENSE'] });
    writeManifest(extraDir, mExtra);
    const extra = checkLicenseBundle({
      bundleDir: extraDir,
      expect: ['rust'],
      rustMetadataPaths: [rustMetaA, rustMetaB],
      canonicalLicensesDir: canonicalDir
    });
    expect(extra.problems).toEqual(['Rust 许可条目多余：r-extra@9.9.9']);
  });

  it('checkLicenseBundle 接受 COPYRIGHT 仅含真实版权行（无 Author/Upstream 行）', () => {
    const dir = cloneBundle(buildJsBundle('pass'), 'copyright-real-line');
    fs.writeFileSync(path.join(dir, 'js/ck-gamma/COPYRIGHT'), 'Copyright (c) 2024 Real Holder\n');
    const res = checkLicenseBundle({
      bundleDir: dir,
      expect: ['js'],
      lockPath: bundleLock,
      repoRoot: bundleRepo
    });
    expect(res.problems).toEqual([]);
  });

  it('checkLicenseBundle 拒绝 schemaVersion !== 1 与 js/rust 非数组', () => {
    const base = buildJsBundle('pass');
    const manifestPathOf = (dir: string) => path.join(dir, 'manifest.json');

    const badSchema = cloneBundle(base, 'bad-schema-version');
    const mSchema = readManifest(badSchema);
    mSchema.schemaVersion = 2;
    writeManifest(badSchema, mSchema);
    expect(
      checkLicenseBundle({ bundleDir: badSchema, expect: ['js'], lockPath: bundleLock, repoRoot: bundleRepo })
    ).toEqual({ problems: [`manifest 缺失或非法：${manifestPathOf(badSchema)}`], checked: 0 });

    for (const key of ['js', 'rust'] as const) {
      const badArray = cloneBundle(base, `bad-${key}-shape`);
      const mBad = readManifest(badArray);
      (mBad as unknown as Record<string, unknown>)[key] = {};
      writeManifest(badArray, mBad);
      expect(
        checkLicenseBundle({ bundleDir: badArray, expect: ['js'], lockPath: bundleLock, repoRoot: bundleRepo }),
        key
      ).toEqual({ problems: [`manifest 缺失或非法：${manifestPathOf(badArray)}`], checked: 0 });
    }
  });

  it('expect 仅 js 时仍对 rust 条目做结构与版权检查', () => {
    const dir = cloneBundle(buildJsBundle('pass'), 'rust-structural');
    const m = readManifest(dir);
    m.rust.push({ name: 'r-ghost', version: '1.0.0', files: ['LICENSE'] });
    writeManifest(dir, m);
    const res = checkLicenseBundle({
      bundleDir: dir,
      expect: ['js'],
      lockPath: bundleLock,
      repoRoot: bundleRepo
    });
    expect(res.problems).toEqual(
      expect.arrayContaining([
        '缺条目目录：rust/r-ghost',
        '缺许可文本文件：rust/r-ghost/LICENSE',
        '缺版权行：rust/r-ghost'
      ])
    );
    expect(res.checked).toBe(m.js.length + m.rust.length);
  });

  it('分版本条目版权检查只看自身版本目录，根目录游离 COPYRIGHT 不掩盖缺失', () => {
    const dir = cloneBundle(buildJsBundle('pass'), 'split-stray-root-copyright');
    const m = readManifest(dir);
    const v1 = m.js.find((e) => e.name === 'ck-multi' && e.version === '1.0.0');
    if (!v1) throw new Error('ck-multi@1.0.0 manifest entry missing');
    v1.files = v1.files.filter((f) => f !== '1.0.0/COPYRIGHT');
    writeManifest(dir, m);
    fs.rmSync(path.join(dir, 'js/ck-multi/1.0.0/COPYRIGHT'));
    writeFile(path.join(dir, 'js/ck-multi/COPYRIGHT'), 'Copyright (c) 2024 Stray Root\n');
    const res = checkLicenseBundle({
      bundleDir: dir,
      expect: ['js'],
      lockPath: bundleLock,
      repoRoot: bundleRepo
    });
    expect(res.problems).toEqual(['缺版权行：js/ck-multi']);
  });

  it('checked 计数覆盖 js+rust 全部被检查条目（含格式非法条目）', () => {
    const dir = cloneBundle(buildJsBundle('pass'), 'malformed-count');
    const m = readManifest(dir);
    m.rust.push({ name: '', files: ['LICENSE'] });
    m.rust.push({ name: 'missing-files' } as unknown as ManifestEntry);
    writeManifest(dir, m);
    const res = checkLicenseBundle({
      bundleDir: dir,
      expect: ['js'],
      lockPath: bundleLock,
      repoRoot: bundleRepo
    });
    expect(res.checked).toBe(m.js.length + m.rust.length);
    expect(res.problems).toEqual([
      `manifest 缺失或非法：${path.join(dir, 'manifest.json')}（rust 条目缺少 name/files）`,
      `manifest 缺失或非法：${path.join(dir, 'manifest.json')}（rust 条目缺少 name/files）`
    ]);
  });
});
