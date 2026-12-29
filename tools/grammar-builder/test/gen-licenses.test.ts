// gen-licenses.test.ts — grammar 许可策略校验与许可生成物（spec §5.1 / §5.5）。
// 全部用例自足：fixture 临时目录造源树/manifest/policy，不依赖网络、不入库的全量源树
// 或 server/grammars-manifest.json（生成物）。唯一读盘的是入库策略 grammar-policy.json。
import { describe, expect, it, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadPolicy, validatePolicy, buildLicenseArtifacts } from '../gen-licenses.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoPolicyPath = path.join(here, '..', 'grammar-policy.json');
const canonicalDir = path.join(here, '..', 'canonical-licenses');
const MIT_TEXT = fs.readFileSync(path.join(canonicalDir, 'MIT.txt'), 'utf8');
const GPL3_TEXT = fs.readFileSync(path.join(canonicalDir, 'GPL-3.0-only.txt'), 'utf8');
const APACHE_TEXT = fs.readFileSync(path.join(canonicalDir, 'Apache-2.0.txt'), 'utf8');

interface PolicyEntry {
  grammar: string;
  class: 'core' | 'gpl' | 'exclude';
  license?: string;
  reason?: string;
  notes?: string;
  [key: string]: unknown;
}
interface GrammarPolicy {
  schemaVersion: number;
  policies: PolicyEntry[];
}
interface IndexEntry {
  grammar: string;
  class: string;
  license: string | null;
  declaredLicense: string;
  notes: string | null;
  reason: string | null;
  licenseFile: string | null;
  canonicalCompanionFile: string | null;
  licenseSource: string;
  licenseMismatch: boolean;
  canonicalTemplateFile: string | null;
  canonicalLicenseNote: string | null;
  canonicalCopyrightPlaceholder?: boolean;
  upstreamCopyright?: string | null;
  declaredAuthor?: string | null;
  upstreamSource?: { url: string; commit: string; subpath: string } | null;
  copyrightFile?: string | null;
  upstreamFile: string | null;
  fallbackReason: string | null;
}
interface LicenseIndex {
  schemaVersion: number;
  grammars: IndexEntry[];
}
interface ManifestGrammar {
  name: string;
  dir: string;
  subpath: string;
  cSymbol: string;
  queries?: boolean;
  [key: string]: unknown;
}
interface GrammarManifest {
  note?: string;
  generatedAt?: string;
  grammars: ManifestGrammar[];
}

const tempRoots: string[] = [];
afterEach(() => {
  for (const dir of tempRoots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function writePolicy(file: string, policies: PolicyEntry[]): void {
  writeJson(file, { schemaVersion: 1, policies });
}

/** 4 语言 fixture：alpha=core(上游 LICENSE) / beta=gpl(上游 COPYING) / gamma=exclude / delta=core(无文本→canonical ISC) */
function makeFixture() {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'vv-gen-licenses-'));
  tempRoots.push(root);
  const sourcesDir = path.join(root, 'sources');
  const outRoot = path.join(root, 'out');

  fs.mkdirSync(path.join(sourcesDir, 'alpha'), { recursive: true });
  fs.writeFileSync(path.join(sourcesDir, 'alpha', 'LICENSE'), MIT_TEXT);
  writeJson(path.join(sourcesDir, 'alpha', 'package.json'), { license: 'MIT' });

  fs.mkdirSync(path.join(sourcesDir, 'beta'), { recursive: true });
  fs.writeFileSync(path.join(sourcesDir, 'beta', 'COPYING'), GPL3_TEXT);
  writeJson(path.join(sourcesDir, 'beta', 'package.json'), { license: 'GPL-3.0-only' });

  fs.mkdirSync(path.join(sourcesDir, 'gamma'), { recursive: true });

  fs.mkdirSync(path.join(sourcesDir, 'delta'), { recursive: true });
  writeJson(path.join(sourcesDir, 'delta', 'package.json'), { license: 'ISC' });

  const grammars: ManifestGrammar[] = [
    { name: 'alpha', dir: 'alpha', subpath: '', cSymbol: 'tree_sitter_alpha', queries: true },
    { name: 'beta', dir: 'beta', subpath: '', cSymbol: 'tree_sitter_beta', queries: true },
    { name: 'gamma', dir: 'gamma', subpath: '', cSymbol: 'tree_sitter_gamma', queries: true },
    { name: 'delta', dir: 'delta', subpath: '', cSymbol: 'tree_sitter_delta', queries: false },
  ];
  const manifest: GrammarManifest = { note: 'fixture manifest', generatedAt: '2026-01-01T00:00:00.000Z', grammars };
  const manifestPath = path.join(root, 'grammars-manifest.json');
  writeJson(manifestPath, manifest);

  const policies: PolicyEntry[] = [
    { grammar: 'alpha', class: 'core', license: 'MIT', notes: 'fixture alpha note' },
    { grammar: 'beta', class: 'gpl', license: 'GPL-3.0-only' },
    { grammar: 'gamma', class: 'exclude', reason: 'no license found' },
    { grammar: 'delta', class: 'core', license: 'ISC' },
  ];
  const policyPath = path.join(root, 'grammar-policy.json');
  writePolicy(policyPath, policies);

  return { root, sourcesDir, outRoot, manifestPath, policyPath, manifest, policies };
}

describe('loadPolicy', () => {
  it('读取合法策略 JSON 并原样返回', () => {
    const fx = makeFixture();
    const policy = loadPolicy(fx.policyPath) as GrammarPolicy;
    expect(policy).toEqual({ schemaVersion: 1, policies: fx.policies });
  });

  it('schemaVersion 非 1 / policies 非数组 / 条目缺 grammar 均显式报错', () => {
    const fx = makeFixture();
    writeJson(fx.policyPath, { schemaVersion: 2, policies: [] });
    expect(() => loadPolicy(fx.policyPath)).toThrow(/schemaVersion/);
    writeJson(fx.policyPath, { schemaVersion: 1, policies: {} });
    expect(() => loadPolicy(fx.policyPath)).toThrow(/policies/);
    writeJson(fx.policyPath, { schemaVersion: 1, policies: [{ class: 'core' }] });
    expect(() => loadPolicy(fx.policyPath)).toThrow(/grammar/);
  });
});

describe('validatePolicy（缺条目 / 重复 / 未知 class 抛错）', () => {
  it('策略覆盖全部 manifest 语言时通过并返回策略', () => {
    const fx = makeFixture();
    const policy = loadPolicy(fx.policyPath) as GrammarPolicy;
    expect(() => validatePolicy(policy, fx.manifest.grammars.map((g) => g.name))).not.toThrow();
  });

  it('manifest 语言缺 policy 条目 → 抛错并点名缺失 grammar', () => {
    const fx = makeFixture();
    const policy = { schemaVersion: 1, policies: fx.policies.filter((p) => p.grammar !== 'delta') };
    expect(() => validatePolicy(policy, fx.manifest.grammars.map((g) => g.name))).toThrow(/missing policy entry.*delta/);
  });

  it('重复条目 → 抛错', () => {
    const fx = makeFixture();
    const dupEntry: PolicyEntry = { grammar: 'alpha', class: 'core', license: 'MIT' };
    const policy = { schemaVersion: 1, policies: [...fx.policies, dupEntry] };
    expect(() => validatePolicy(policy, ['alpha'])).toThrow(/duplicate.*alpha/);
  });

  it('未知 class → 抛错', () => {
    const policy = {
      schemaVersion: 1,
      policies: [{ grammar: 'alpha', class: 'copyleft', license: 'MIT' }],
    };
    expect(() => validatePolicy(policy as never, ['alpha'])).toThrow(/unknown class.*copyleft/);
  });
});

describe('buildLicenseArtifacts（core manifest / 许可全文 / index / 汇总表）', () => {
  it('coreManifest 仅含 core（排除 gpl/exclude），结构同原 manifest 且落盘', () => {
    const fx = makeFixture();
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };

    expect(result.coreManifest.grammars.map((g) => g.name)).toEqual(['alpha', 'delta']);
    expect(result.coreManifest.note).toBe(fx.manifest.note);
    expect(result.coreManifest.grammars).toEqual(fx.manifest.grammars.filter((g) => g.name !== 'beta' && g.name !== 'gamma'));

    const onDisk = JSON.parse(fs.readFileSync(path.join(fx.outRoot, 'server', 'grammars-core-manifest.json'), 'utf8')) as GrammarManifest;
    expect(onDisk).toEqual(result.coreManifest);
  });

  it('LICENSE 全文复制（core 与 gpl 均有）；exclude 不写 LICENSE；缺失回退 canonical 文本', () => {
    const fx = makeFixture();
    buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    });
    const licensesRoot = path.join(fx.outRoot, 'server', 'grammar-licenses');

    // 上游文本逐字节复制（core alpha / gpl beta）
    expect(fs.readFileSync(path.join(licensesRoot, 'alpha', 'LICENSE'), 'utf8')).toBe(MIT_TEXT);
    expect(fs.readFileSync(path.join(licensesRoot, 'beta', 'LICENSE'), 'utf8')).toBe(GPL3_TEXT);

    // exclude（groovy 同类）不分发：不产 LICENSE 目录
    expect(fs.existsSync(path.join(licensesRoot, 'gamma', 'LICENSE'))).toBe(false);

    // 正常匹配（非 mismatch）不产 LICENSE-canonical.txt 伴生文件
    expect(fs.existsSync(path.join(licensesRoot, 'alpha', 'LICENSE-canonical.txt'))).toBe(false);

    // delta 源目录在但无 LICENSE/COPYING/README → canonical ISC 全文
    const deltaText = fs.readFileSync(path.join(licensesRoot, 'delta', 'LICENSE'), 'utf8');
    expect(deltaText).toContain('Permission to use, copy, modify, and/or distribute this software');
    expect(deltaText).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });

  it('index 含每条目的 class/license/licenseSource/file 并落盘 index.json', () => {
    const fx = makeFixture();
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };

    expect(result.index.schemaVersion).toBe(1);
    expect(result.index.grammars.map((g) => g.grammar)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
    const byName = new Map(result.index.grammars.map((g) => [g.grammar, g]));
    expect(byName.get('alpha')).toMatchObject({
      class: 'core',
      license: 'MIT',
      notes: 'fixture alpha note',
      licenseSource: 'upstream',
      licenseFile: 'server/grammar-licenses/alpha/LICENSE',
      canonicalCompanionFile: null,
      licenseMismatch: false,
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/MIT.txt',
      canonicalLicenseNote: null,
      upstreamFile: 'alpha/LICENSE',
      fallbackReason: null,
    });
    expect(byName.get('beta')).toMatchObject({
      class: 'gpl',
      license: 'GPL-3.0-only',
      notes: null,
      licenseSource: 'upstream',
      licenseFile: 'server/grammar-licenses/beta/LICENSE',
      canonicalCompanionFile: null,
      licenseMismatch: false,
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/GPL-3.0-only.txt',
      canonicalLicenseNote: null,
      upstreamFile: 'beta/COPYING',
    });
    expect(byName.get('gamma')).toMatchObject({
      class: 'exclude',
      license: null,
      notes: null,
      licenseSource: 'none',
      licenseFile: null,
      canonicalCompanionFile: null,
      licenseMismatch: false,
      canonicalTemplateFile: null,
      reason: 'no license found',
    });
    expect(byName.get('gamma')?.canonicalLicenseNote).toBeTruthy();
    expect(byName.get('delta')).toMatchObject({
      class: 'core',
      license: 'ISC',
      notes: null,
      licenseSource: 'canonical',
      licenseFile: 'server/grammar-licenses/delta/LICENSE',
      canonicalCompanionFile: null,
      licenseMismatch: false,
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/ISC.txt',
      canonicalLicenseNote: null,
      upstreamFile: null,
      fallbackReason: 'license-file-missing',
    });

    const onDisk = JSON.parse(fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'index.json'), 'utf8')) as LicenseIndex;
    expect(onDisk).toEqual(result.index);
  });

  it('GRAMMAR_LICENSES.md 含 class 列并标注 canonical 回退', () => {
    const fx = makeFixture();
    buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    });
    const md = fs.readFileSync(path.join(fx.outRoot, 'server', 'GRAMMAR_LICENSES.md'), 'utf8');
    expect(md).toMatch(/\| grammar \| class \| license \| license file \| license source \|/);
    expect(md).toMatch(/\| alpha \| core \| MIT \| .* \| upstream \|/);
    expect(md).toMatch(/\| beta \| gpl \| GPL-3\.0-only \| .* \| upstream \|/);
    expect(md).toMatch(/\| gamma \| exclude \|/);
    expect(md).toMatch(/\| delta \| core \| ISC \| \(canonical\) \| canonical \|/);
  });

  it('源树整目录缺失时回退 canonical 并记录 fallbackReason=source-missing', () => {
    const fx = makeFixture();
    fs.rmSync(path.join(fx.sourcesDir, 'delta'), { recursive: true, force: true });
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const delta = result.index.grammars.find((g) => g.grammar === 'delta');
    expect(delta).toMatchObject({ licenseSource: 'canonical', fallbackReason: 'source-missing' });
    expect(fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'delta', 'LICENSE'), 'utf8')).toContain('ISC License');
  });

  it('canonical 回退支持 SPDX 表达式（Apache-2.0 WITH LLVM-exception）', () => {
    const fx = makeFixture();
    writePolicy(fx.policyPath, [
      { grammar: 'alpha', class: 'core', license: 'Apache-2.0 WITH LLVM-exception' },
      { grammar: 'beta', class: 'gpl', license: 'GPL-3.0-only' },
      { grammar: 'gamma', class: 'exclude', reason: 'no license found' },
      { grammar: 'delta', class: 'core', license: 'Apache-2.0 WITH LLVM-exception' },
    ]);
    buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    });
    const text = fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'delta', 'LICENSE'), 'utf8');
    expect(text).toContain('Apache License');
    expect(text).toContain('LLVM Exceptions to the Apache 2.0 License');
  });

  it('上游 LICENSE 仅为 SPDX 标识单行时回退 canonical 全文（保留 upstreamFile 留痕）', () => {
    const fx = makeFixture();
    fs.writeFileSync(path.join(fx.sourcesDir, 'alpha', 'LICENSE'), 'SPDX-License-Identifier: MIT\n');
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const alpha = result.index.grammars.find((g) => g.grammar === 'alpha');
    expect(alpha).toMatchObject({
      license: 'MIT',
      licenseSource: 'canonical',
      fallbackReason: 'upstream-spdx-stub',
      licenseMismatch: false,
      canonicalCompanionFile: null,
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/MIT.txt',
      upstreamFile: 'alpha/LICENSE',
    });
    const text = fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'alpha', 'LICENSE'), 'utf8');
    expect(text).toContain('Permission is hereby granted, free of charge');
  });

  it('上游许可族与 policy 不一致：licenseMismatch + LICENSE-canonical.txt 伴生 + notes 透传', () => {
    const fx = makeFixture();
    const cases = [
      {
        policyLicense: 'GPL-3.0-or-later',
        canonicalFile: 'GPL-3.0-only.txt',
        textNeedle: 'GNU GENERAL PUBLIC LICENSE',
        notes: 'jq 形态：上游文件与 policy GPL 冲突',
      },
      {
        policyLicense: 'EUPL-1.2',
        canonicalFile: 'EUPL-1.2.txt',
        textNeedle: 'EUROPEAN UNION PUBLIC LICENCE v. 1.2',
        notes: 'spade 形态：上游 MIT 与 policy EUPL 冲突',
      },
    ];
    for (const c of cases) {
      writePolicy(fx.policyPath, [
        { grammar: 'alpha', class: 'core', license: c.policyLicense, notes: c.notes },
        { grammar: 'beta', class: 'gpl', license: 'GPL-3.0-or-later' },
        { grammar: 'gamma', class: 'exclude', reason: 'no license found' },
        { grammar: 'delta', class: 'core', license: 'ISC' },
      ]);
      const result = buildLicenseArtifacts({
        sourcesDir: fx.sourcesDir,
        manifestPath: fx.manifestPath,
        policyPath: fx.policyPath,
        outRoot: fx.outRoot,
      }) as { index: LicenseIndex; coreManifest: GrammarManifest };
      const byName = new Map(result.index.grammars.map((g) => [g.grammar, g]));
      expect(byName.get('alpha')).toMatchObject({
        license: c.policyLicense,
        notes: c.notes,
        licenseSource: 'upstream',
        licenseMismatch: true,
        licenseFile: 'server/grammar-licenses/alpha/LICENSE',
        canonicalCompanionFile: 'server/grammar-licenses/alpha/LICENSE-canonical.txt',
        canonicalTemplateFile: `tools/grammar-builder/canonical-licenses/${c.canonicalFile}`,
        canonicalLicenseNote: null,
        upstreamFile: 'alpha/LICENSE',
      });
      const licensesRoot = path.join(fx.outRoot, 'server', 'grammar-licenses');
      // 上游原文件保留为 LICENSE（溯源）；canonical 伴生文件为 policy 许可全文
      expect(fs.readFileSync(path.join(licensesRoot, 'alpha', 'LICENSE'), 'utf8')).toBe(MIT_TEXT);
      const companion = fs.readFileSync(path.join(licensesRoot, 'alpha', 'LICENSE-canonical.txt'), 'utf8');
      expect(companion).toContain(c.textNeedle);
      if (c.canonicalFile === 'GPL-3.0-only.txt') expect(companion).toBe(GPL3_TEXT);

      // beta 上游 GPL-3.0-only 全文与 policy GPL-3.0-or-later 同族 → 不 mismatch、无伴生文件
      expect(byName.get('beta')).toMatchObject({
        license: 'GPL-3.0-or-later',
        notes: null,
        licenseMismatch: false,
        canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/GPL-3.0-only.txt',
        canonicalCompanionFile: null,
      });
      expect(fs.existsSync(path.join(licensesRoot, 'beta', 'LICENSE-canonical.txt'))).toBe(false);
    }
  });

  it('GPLv3 短声明非全文（nginx 形态）→ licenseMismatch + canonical 全文伴生', () => {
    const fx = makeFixture();
    const notice =
      'GPLv3 License\n\nNGINX Configuration grammar\n\nThis program is free software: you can redistribute it and/or modify\n' +
      'it under the terms of the GNU General Public License as published by\nthe Free Software Foundation, either version 3 of the License, or\n' +
      '(at your option) any later version.\n';
    fs.writeFileSync(path.join(fx.sourcesDir, 'alpha', 'LICENSE'), notice);
    writePolicy(fx.policyPath, [
      { grammar: 'alpha', class: 'gpl', license: 'GPL-3.0-only', notes: 'nginx 形态' },
      { grammar: 'beta', class: 'gpl', license: 'GPL-3.0-only' },
      { grammar: 'gamma', class: 'exclude', reason: 'no license found' },
      { grammar: 'delta', class: 'core', license: 'ISC' },
    ]);
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const alpha = result.index.grammars.find((g) => g.grammar === 'alpha');
    expect(alpha).toMatchObject({
      license: 'GPL-3.0-only',
      notes: 'nginx 形态',
      licenseSource: 'upstream',
      licenseMismatch: true,
      canonicalCompanionFile: 'server/grammar-licenses/alpha/LICENSE-canonical.txt',
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/GPL-3.0-only.txt',
    });
    const dir = path.join(fx.outRoot, 'server', 'grammar-licenses', 'alpha');
    expect(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8')).toBe(notice);
    expect(fs.readFileSync(path.join(dir, 'LICENSE-canonical.txt'), 'utf8')).toBe(GPL3_TEXT);
  });

  it('README 仅短许可声明（ptx 形态：## License / MIT）→ licenseMismatch + canonical 伴生', () => {
    const fx = makeFixture();
    fs.rmSync(path.join(fx.sourcesDir, 'alpha', 'LICENSE'));
    fs.writeFileSync(path.join(fx.sourcesDir, 'alpha', 'README.md'), '# fixture grammar\n\n## License\n\nMIT\n');
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const alpha = result.index.grammars.find((g) => g.grammar === 'alpha');
    expect(alpha).toMatchObject({
      license: 'MIT',
      licenseSource: 'upstream',
      licenseMismatch: true,
      upstreamFile: 'alpha/README.md',
      canonicalCompanionFile: 'server/grammar-licenses/alpha/LICENSE-canonical.txt',
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/MIT.txt',
    });
    expect(
      fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'alpha', 'LICENSE-canonical.txt'), 'utf8'),
    ).toBe(MIT_TEXT);
  });

  it('多许可候选按 policy 族择优（LICENSE-APACHE + LICENSE-MIT 且 policy=MIT → LICENSE-MIT）', () => {
    const fx = makeFixture();
    fs.rmSync(path.join(fx.sourcesDir, 'alpha', 'LICENSE'));
    fs.writeFileSync(path.join(fx.sourcesDir, 'alpha', 'LICENSE-APACHE'), APACHE_TEXT);
    fs.writeFileSync(path.join(fx.sourcesDir, 'alpha', 'LICENSE-MIT'), MIT_TEXT);
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const alpha = result.index.grammars.find((g) => g.grammar === 'alpha');
    expect(alpha).toMatchObject({
      license: 'MIT',
      licenseSource: 'upstream',
      licenseMismatch: false,
      upstreamFile: 'alpha/LICENSE-MIT',
      canonicalCompanionFile: null,
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/MIT.txt',
    });
    const dir = path.join(fx.outRoot, 'server', 'grammar-licenses', 'alpha');
    expect(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8')).toBe(MIT_TEXT);
    expect(fs.existsSync(path.join(dir, 'LICENSE-canonical.txt'))).toBe(false);
  });

  it('复合 SPDX 表达式（MIT OR Apache-2.0）：canonicalTemplateFile 为 null 并说明，全文拼接', () => {
    const fx = makeFixture();
    writePolicy(fx.policyPath, [
      { grammar: 'alpha', class: 'core', license: 'MIT OR Apache-2.0' },
      { grammar: 'beta', class: 'gpl', license: 'GPL-3.0-only' },
      { grammar: 'gamma', class: 'exclude', reason: 'no license found' },
      { grammar: 'delta', class: 'core', license: 'MIT OR Apache-2.0' },
    ]);
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const byName = new Map(result.index.grammars.map((g) => [g.grammar, g]));
    // alpha 上游 MIT 全文满足 OR 表达式之一 → 不 mismatch；无单一 canonical 文件，note 说明组成文件
    expect(byName.get('alpha')).toMatchObject({
      license: 'MIT OR Apache-2.0',
      licenseMismatch: false,
      canonicalTemplateFile: null,
      canonicalCompanionFile: null,
    });
    expect(byName.get('alpha')?.canonicalLicenseNote).toMatch(/composite SPDX expression.*MIT\.txt.*Apache-2\.0\.txt/);
    // delta 无上游文件 → canonical 拼接全文（MIT + Apache-2.0）
    expect(byName.get('delta')).toMatchObject({
      license: 'MIT OR Apache-2.0',
      licenseSource: 'canonical',
      licenseMismatch: false,
      canonicalTemplateFile: null,
      canonicalCompanionFile: null,
    });
    expect(byName.get('delta')?.canonicalLicenseNote).toMatch(/MIT\.txt.*Apache-2\.0\.txt/);
    const text = fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'delta', 'LICENSE'), 'utf8');
    expect(text).toContain('MIT License');
    expect(text).toContain('Apache License');
  });

  it('manifest 语言缺 policy 条目 → 在写盘前 fail-fast', () => {
    const fx = makeFixture();
    writePolicy(fx.policyPath, fx.policies.filter((p) => p.grammar !== 'delta'));
    expect(() =>
      buildLicenseArtifacts({
        sourcesDir: fx.sourcesDir,
        manifestPath: fx.manifestPath,
        policyPath: fx.policyPath,
        outRoot: fx.outRoot,
      }),
    ).toThrow(/missing policy entry.*delta/);
    expect(fs.existsSync(path.join(fx.outRoot, 'server', 'grammars-core-manifest.json'))).toBe(false);
  });
});

describe('grammar-policy.json（入库策略）', () => {
  const policy = loadPolicy(repoPolicyPath) as GrammarPolicy;

  it('覆盖 server manifest 全部 301 个语言：core 289 / gpl 11 / exclude 1', () => {
    expect(policy.schemaVersion).toBe(1);
    const names = policy.policies.map((p) => p.grammar);
    expect(new Set(names).size).toBe(names.length);
    expect(() => validatePolicy(policy, names)).not.toThrow();
    const counts: Record<string, number> = {};
    for (const p of policy.policies) counts[p.class] = (counts[p.class] ?? 0) + 1;
    expect(policy.policies.length).toBe(301);
    expect(counts).toEqual({ core: 289, gpl: 11, exclude: 1 });
  });

  it('gpl 集与 exclude 集精确符合 spec §5.1 审计裁决', () => {
    const gpl = policy.policies.filter((p) => p.class === 'gpl').map((p) => p.grammar).sort();
    expect(gpl).toEqual(['blueprint', 'drools', 'gas', 'hare', 'jinja2', 'jq', 'nginx', 'prolog', 'slint', 'spade', 'vala']);
    const exclude = policy.policies.filter((p) => p.class === 'exclude').map((p) => p.grammar);
    expect(exclude).toEqual(['groovy']);
    // 缺口 5 语（wasm 构建失败但仍是 server manifest 语言）同属 core，避免 core manifest 丢语言
    for (const name of ['djot', 'gitcommit', 'ink', 'nim', 'wit']) {
      expect(policy.policies.find((p) => p.grammar === name)?.class, name).toBe('core');
    }
  });

  it('声明冲突语言保留 policy notes（jq/spade/slint/nginx），供 index 透传', () => {
    const notesOf = new Map(policy.policies.map((p) => [p.grammar, p.notes]));
    for (const name of ['jq', 'spade', 'slint', 'nginx']) {
      expect(typeof notesOf.get(name), name).toBe('string');
      expect((notesOf.get(name) ?? '').length, name).toBeGreaterThan(0);
    }
    expect(notesOf.get('nginx')).toContain('GPLv3');
    expect(notesOf.get('jq')).toContain('BSD-3-Clause');
  });

  it('审计许可归类（CC0/Unlicense/LLVM-exception/Artistic-2.0/ptx MIT/MPL 与 gpl 归一 SPDX）', () => {
    const licenseOf = new Map(policy.policies.map((p) => [p.grammar, p.license]));
    expect(licenseOf.get('clojure')).toBe('CC0-1.0');
    expect(licenseOf.get('janet-simple')).toBe('CC0-1.0');
    expect(licenseOf.get('fish')).toBe('Unlicense');
    expect(licenseOf.get('wast')).toBe('Apache-2.0 WITH LLVM-exception');
    expect(licenseOf.get('wat')).toBe('Apache-2.0 WITH LLVM-exception');
    expect(licenseOf.get('pod')).toBe('Artistic-2.0');
    expect(licenseOf.get('ptx')).toBe('MIT');
    expect(licenseOf.get('ink')).toBe('MPL-2.0');
    expect(licenseOf.get('inko')).toBe('MPL-2.0');
    expect(licenseOf.get('nim')).toBe('MPL-2.0');
    expect(licenseOf.get('nginx')).toBe('GPL-3.0-only');
    expect(licenseOf.get('drools')).toBe('AGPL-3.0-only');
    expect(licenseOf.get('prolog')).toBe('AGPL-3.0-or-later');
    expect(licenseOf.get('vala')).toBe('LGPL-2.1-only');
    expect(licenseOf.get('spade')).toBe('EUPL-1.2');
    expect(licenseOf.get('slint')).toBe('GPL-3.0-only');
    expect(licenseOf.get('blueprint')).toBe('GPL-3.0-only');
    expect(licenseOf.get('gas')).toBe('GPL-3.0-only');
    expect(licenseOf.get('hare')).toBe('GPL-3.0-only');
    expect(licenseOf.get('jinja2')).toBe('GPL-3.0-or-later');
    expect(licenseOf.get('jq')).toBe('GPL-3.0-or-later');
    expect(licenseOf.get('groovy') ?? null).toBeNull();

    for (const p of policy.policies) {
      if (p.class === 'exclude') {
        expect(p.reason, `${p.grammar} exclude 须有 reason`).toBeTruthy();
      } else {
        expect(typeof p.license === 'string' && p.license.length > 0, `${p.grammar} 须有 license`).toBe(true);
      }
    }
  });

  it('26 条声明不一致 core 语言按 LICENSE 正文审计改记（2026-12-30）', () => {
    const licenseOf = new Map(policy.policies.map((p) => [p.grammar, p.license]));
    const notesOf = new Map(policy.policies.map((p) => [p.grammar, p.notes ?? '']));
    const expected: Record<string, string> = {
      amber: 'MIT', circom: 'MIT', csv: 'MIT', dart: 'MIT', dockerfile: 'MIT',
      gowork: 'MIT', jjdescription: 'MIT', ledger: 'MIT', llvm: 'MIT', move: 'MIT',
      opencl: 'MIT', pug: 'MIT', spicedb: 'MIT', werk: 'MIT',
      cel: 'Apache-2.0', gn: 'Apache-2.0', quint: 'Apache-2.0', yara: 'Apache-2.0',
      hoon: 'BSD-3-Clause', slisp: 'BSD-2-Clause', perl: 'Artistic-2.0',
      fennel: 'CC0-1.0', hosts: 'Unlicense', passwd: 'Unlicense', elvish: '0BSD',
      ptx: 'MIT'
    };
    expect(Object.keys(expected)).toHaveLength(26);
    for (const [grammar, license] of Object.entries(expected)) {
      expect(licenseOf.get(grammar), grammar).toBe(license);
      expect(notesOf.get(grammar), grammar).toContain('2026-12-30');
    }
    expect(notesOf.get('ptx')).toContain('README');
  });
});

describe('gen-licenses 补充场景（Task 1/3 终审 minor 收口）', () => {
  it('loadPolicy 非法 JSON 显式报错', () => {
    const fx = makeFixture();
    fs.writeFileSync(fx.policyPath, '{not json\n');
    expect(() => loadPolicy(fx.policyPath)).toThrow(/非法 JSON/);
  });

  it('validatePolicy 拒绝 manifest 中不存在的 stale 策略条目', () => {
    const fx = makeFixture();
    const policy = { schemaVersion: 1, policies: [...fx.policies, { grammar: 'stale-lang', class: 'core', license: 'MIT' }] };
    expect(() => validatePolicy(policy as never, fx.manifest.grammars.map((g) => g.name))).toThrow(
      /stale policy entry.*stale-lang/,
    );
  });

  it('许可文件定位：subpath 目录与 LICENSES/<SPDX>.txt 兜底', () => {
    const fx = makeFixture();
    fs.mkdirSync(path.join(fx.sourcesDir, 'eps', 'crates', 'eps'), { recursive: true });
    fs.writeFileSync(path.join(fx.sourcesDir, 'eps', 'crates', 'eps', 'LICENSE'), MIT_TEXT);
    fs.mkdirSync(path.join(fx.sourcesDir, 'lam', 'LICENSES'), { recursive: true });
    fs.writeFileSync(path.join(fx.sourcesDir, 'lam', 'LICENSES', 'MIT.txt'), MIT_TEXT);
    const manifest = {
      ...fx.manifest,
      grammars: [
        ...fx.manifest.grammars,
        { name: 'eps', dir: 'eps', subpath: 'crates/eps', cSymbol: 'tree_sitter_eps', queries: true },
        { name: 'lam', dir: 'lam', subpath: '', cSymbol: 'tree_sitter_lam', queries: true },
      ],
    };
    writeJson(fx.manifestPath, manifest);
    writePolicy(fx.policyPath, [
      ...fx.policies,
      { grammar: 'eps', class: 'core', license: 'MIT' },
      { grammar: 'lam', class: 'core', license: 'MIT' },
    ]);
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const byName = new Map(result.index.grammars.map((g) => [g.grammar, g]));
    expect(byName.get('eps')).toMatchObject({
      licenseSource: 'upstream',
      upstreamFile: 'eps/crates/eps/LICENSE',
    });
    expect(byName.get('lam')).toMatchObject({
      licenseSource: 'upstream',
      upstreamFile: 'lam/LICENSES/MIT.txt',
    });
  });

  it('canonical 占位符标记 + COPYRIGHT + 上游 URL/commit + declaredAuthor 留痕（languages.toml）', () => {
    const fx = makeFixture();
    writeJson(path.join(fx.sourcesDir, 'delta', 'package.json'), {
      license: 'ISC',
      author: 'Fixture Author <author@example.invalid>',
    });
    const languagesTomlPath = path.join(fx.root, 'languages.toml');
    fs.writeFileSync(
      languagesTomlPath,
      [
        '[[grammar]]',
        'name = "delta"',
        'source = { git = "https://example.invalid/delta", rev = "' + 'b'.repeat(40) + '", subpath = "grammars/delta" }',
        '',
      ].join('\n'),
    );
    const result = buildLicenseArtifacts({
      sourcesDir: fx.sourcesDir,
      manifestPath: fx.manifestPath,
      policyPath: fx.policyPath,
      outRoot: fx.outRoot,
      languagesTomlPath,
    }) as { index: LicenseIndex; coreManifest: GrammarManifest };
    const delta = result.index.grammars.find((g) => g.grammar === 'delta');
    expect(delta).toMatchObject({
      licenseSource: 'canonical',
      canonicalCopyrightPlaceholder: true,
      upstreamCopyright: null,
      declaredAuthor: 'Fixture Author <author@example.invalid>',
      upstreamSource: {
        url: 'https://example.invalid/delta',
        commit: 'b'.repeat(40),
        subpath: 'grammars/delta',
      },
      copyrightFile: 'server/grammar-licenses/delta/COPYRIGHT',
      canonicalTemplateFile: 'tools/grammar-builder/canonical-licenses/ISC.txt',
      licenseFile: 'server/grammar-licenses/delta/LICENSE',
    });
    const license = fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'delta', 'LICENSE'), 'utf8');
    expect(license).toContain('Copyright (c) <year> <copyright holders>');
    const copyright = fs.readFileSync(path.join(fx.outRoot, 'server', 'grammar-licenses', 'delta', 'COPYRIGHT'), 'utf8');
    expect(copyright).toContain('Author: Fixture Author <author@example.invalid>');
    expect(copyright).toContain('Upstream: https://example.invalid/delta @ ' + 'b'.repeat(40));
    // 上游 LICENSE 模板占位（非 canonical 回退）不标 canonicalCopyrightPlaceholder
    expect(result.index.grammars.find((g) => g.grammar === 'alpha')?.canonicalCopyrightPlaceholder).toBe(false);
    // 副本 COPYRIGHT 位于 outRoot 下（licenseFile 路径相对 outRoot 派生）
    expect(delta?.licenseFile).toBe(
      `${path.relative(fx.outRoot, path.join(fx.outRoot, 'server', 'grammar-licenses', 'delta', 'LICENSE')).split(path.sep).join('/')}`,
    );
  });

  it('canonical-licenses 目录注释/文本完整：WTFPL 版本与版权头、0BSD 直引号、README 占位符说明、映射文件齐全', async () => {
    const { CANONICAL_FILE } = await import('../canonical-license-map.mjs');
    for (const file of new Set(Object.values(CANONICAL_FILE))) {
      expect(fs.existsSync(path.join(canonicalDir, file)), file).toBe(true);
    }
    const wtfpl = fs.readFileSync(path.join(canonicalDir, 'WTFPL.txt'), 'utf8');
    expect(wtfpl).toContain('Version 2, December 2004');
    expect(wtfpl).toContain('Copyright (C) 2004 Sam Hocevar');
    const zeroBsd = fs.readFileSync(path.join(canonicalDir, '0BSD.txt'), 'utf8');
    expect(zeroBsd).toContain('"AS IS"');
    expect(zeroBsd).not.toContain('\u201cAS IS\u201d');
    const readme = fs.readFileSync(path.join(canonicalDir, 'README.md'), 'utf8');
    expect(readme).toContain('<year> <copyright holders>');
    expect(readme).toContain('canonicalCopyrightPlaceholder');
  });
});
