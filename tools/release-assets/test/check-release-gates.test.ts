// check-release-gates.test.ts — 发布产物硬门（spec §8 / Task 17 评审修复 + §5.4 归档内容断言）单测。
//
// 覆盖：硬门常量为 spec §8 全量口径；资产清单/体积/许可目录/gpl 目录/gpl 单包/桌面安装包
// 分变体门限；缺失资产与旧资产名；--allow-missing-online-vsix 分支（NPM_SCOPE 未配置时
// Release 仍创建）；归档成员/禁止成员/manifest 归类/损坏归档/policyPath 注入；CLI 参数解析。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  RELEASE_HARD_LIMITS_MIB,
  RELEASE_HARD_LIMITS_BYTES,
  checkArchiveRule,
  checkReleaseGates,
  parseCheckReleaseGatesArgs
} from '../check-release-gates.mjs';
import { planReleaseAssets } from '../plan-release-assets.mjs';
import { writeTarZst, writeZip, type ArchiveFile } from './archive-fixtures';

const VERSION = '1.2.3';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_POLICY_PATH = path.resolve(HERE, '../../grammar-builder/grammar-policy.json');

interface PolicySets {
  core: string[];
  gpl: string[];
}

let tmpRoot: string;
let realPolicy: PolicySets;

function readPolicySets(policyPath: string): PolicySets {
  const parsed = JSON.parse(fs.readFileSync(policyPath, 'utf8')) as {
    policies: Array<{ grammar: string; class: string }>;
  };
  return {
    core: parsed.policies.filter((p) => p.class === 'core').map((p) => p.grammar),
    gpl: parsed.policies.filter((p) => p.class === 'gpl').map((p) => p.grammar)
  };
}

function writeFileSize(file: string, bytes: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes, 0x41));
}

function contentText(file: ArchiveFile): string {
  return typeof file.content === 'string'
    ? file.content
    : Buffer.from(file.content).toString('utf8');
}

function coreManifestJson(policy: PolicySets): string {
  return JSON.stringify({
    generatedAt: 'fixture',
    source: 'self-built',
    grammars: Object.fromEntries(
      policy.core.map((lang) => [lang, { file: `${lang}.wasm`, base: './' }])
    )
  });
}

function gplManifestJson(policy: PolicySets): string {
  return JSON.stringify({
    generatedAt: 'fixture',
    source: 'self-built',
    grammars: Object.fromEntries(
      policy.gpl.map((lang) => [lang, { file: `${lang}.wasm`, base: './' }])
    )
  });
}

function rustManifestJson(): string {
  return JSON.stringify({
    schemaVersion: 1,
    js: [],
    rust: [
      { name: 'serde', version: '1.0.0', license: 'MIT OR Apache-2.0', files: ['LICENSE'] },
      {
        name: 'two-versions',
        versions: ['1.0.0', '2.0.0'],
        license: 'MIT',
        files: ['1.0.0/LICENSE', '2.0.0/LICENSE', 'SOURCE-NOTICE']
      }
    ]
  });
}

/** 满足 §5.4 规则表的合规归档成员清单（按真实产物布局）。 */
function compliantArchiveFiles(name: string, policy: PolicySets): ArchiveFile[] {
  const coreLang = policy.core[0] ?? 'core';
  const gplLang = policy.gpl[0] ?? 'gpl';
  if (name === 'grammar-wasm-core.tar.zst') {
    return [
      { path: 'grammars/manifest.json', content: coreManifestJson(policy) },
      { path: `grammars/${coreLang}.wasm`, content: 'fixture-wasm' },
      { path: `queries/${coreLang}/highlights.scm`, content: '(identifier) @variable' },
      { path: 'LICENSES/README.md', content: '# licenses' },
      { path: `LICENSES/${coreLang}/LICENSE`, content: 'license text' },
      { path: 'GRAMMAR_LICENSES.md', content: '# grammar licenses' },
      { path: 'THIRD_PARTY_NOTICES.md', content: '# notices' },
      { path: 'MPL-2.0.txt', content: 'MPL-2.0' },
      { path: 'LICENSE-README.md', content: '# license readme' }
    ];
  }
  if (name === `vviewer-grammars-gpl-${VERSION}.tar.zst`) {
    return [
      { path: 'grammars/manifest.json', content: gplManifestJson(policy) },
      { path: `grammars/${gplLang}.wasm`, content: 'fixture-wasm' },
      { path: `queries/${gplLang}/highlights.scm`, content: '(identifier) @variable' },
      { path: 'LICENSES/README.md', content: '# licenses' },
      { path: `LICENSES/${gplLang}/LICENSE`, content: 'GPL license text' },
      { path: 'SOURCE-MANIFEST.json', content: '{"schemaVersion":1,"grammars":[]}' },
      { path: 'THIRD_PARTY_NOTICES.md', content: '# notices' },
      { path: 'MPL-2.0.txt', content: 'MPL-2.0' },
      { path: 'LICENSE-README.md', content: '# license readme' }
    ];
  }
  if (name === `vviewer-grammars-gpl-source-${VERSION}.tar.zst`) {
    return [
      { path: 'SOURCE-MANIFEST.json', content: '{"schemaVersion":1,"grammars":[]}' },
      { path: 'LICENSES/README.md', content: '# licenses' },
      { path: `LICENSES/${gplLang}/LICENSE`, content: 'GPL license text' },
      { path: 'SOURCE/package.json', content: '{"name":"fixture"}' },
      { path: `SOURCE/queries/${gplLang}/highlights.scm`, content: '(identifier) @variable' },
      { path: 'SOURCE/MPL-2.0.txt', content: 'MPL-2.0' },
      { path: 'SOURCE/LICENSE-README.md', content: '# license readme' },
      { path: 'SOURCE/tools/grammar-builder/build.mjs', content: '// build' },
      { path: 'SOURCE/tools/grammar-builder/gen-sources.mjs', content: '// gen-sources' },
      { path: 'SOURCE/tools/grammar-builder/gen-licenses.mjs', content: '// gen-licenses' },
      { path: 'SOURCE/tools/grammar-builder/grammar-policy.json', content: '{"policies":[]}' },
      { path: 'SOURCE/tools/grammar-builder/canonical-license-map.mjs', content: '// canonical' }
    ];
  }
  if (name === `vviewer-gpl-renderers-${VERSION}.tar.zst`) {
    return [
      { path: 'manifest.json', content: '{"version":"1.2.3"}' },
      { path: 'dist/index.js', content: '// renderer' },
      { path: 'assets/viewer/model/occt-import-js.wasm', content: 'wasm' },
      { path: 'LICENSES/MIT.txt', content: 'MIT' },
      { path: 'THIRD_PARTY_NOTICES.md', content: '# notices' },
      { path: 'SOURCE-MANIFEST.json', content: '{"schemaVersion":1}' }
    ];
  }
  if (name === `vviewer-gpl-renderers-source-${VERSION}.tar.zst`) {
    return [
      { path: 'SOURCE/README.md', content: '# source' },
      { path: 'LICENSES/MIT.txt', content: 'MIT' },
      { path: 'SOURCE-MANIFEST.json', content: '{"schemaVersion":1}' }
    ];
  }
  if (name === `vviewer-rust-licenses-${VERSION}.tar.zst`) {
    return [
      { path: 'manifest.json', content: rustManifestJson() },
      { path: 'README.md', content: '# rust licenses' },
      { path: 'rust/serde/LICENSE', content: 'MIT' },
      { path: 'rust/two-versions/1.0.0/LICENSE', content: 'MIT 1' },
      { path: 'rust/two-versions/2.0.0/LICENSE', content: 'MIT 2' },
      { path: 'rust/two-versions/SOURCE-NOTICE', content: 'notice' }
    ];
  }
  if (name === 'vviewer-offline-linux-x86_64.tar.zst') {
    return [
      { path: 'vviewer', content: 'binary' },
      { path: 'libvviewer-grammars.so', content: 'library' },
      { path: 'README.md', content: '# offline' },
      { path: 'web-dist/index.html', content: '<html></html>' },
      { path: 'web-dist/grammars/manifest.json', content: '{"grammars":{}}' },
      { path: 'web-dist/licenses/manifest.json', content: '{"schemaVersion":1,"js":[],"rust":[]}' },
      { path: 'LICENSES/manifest.json', content: '{"schemaVersion":1,"js":[],"rust":[]}' },
      { path: 'LICENSES/rust/serde/LICENSE', content: 'MIT' },
      { path: 'web-dist/engines/mermaid.mjs', content: '// engine' },
      { path: 'web-dist/foreign-assets/table/table.bin', content: 'asset' }
    ];
  }
  if (name === 'vviewer-web-dist.zip') {
    return [
      { path: 'index.html', content: '<html></html>' },
      { path: 'licenses/manifest.json', content: '{"schemaVersion":1,"js":[],"rust":[]}' },
      { path: 'licenses/THIRD_PARTY_NOTICES.md', content: '# notices' },
      { path: 'licenses/helix/MPL-2.0.txt', content: 'MPL-2.0' },
      { path: 'licenses/js/foo/LICENSE', content: 'MIT' }
    ];
  }
  if (name === 'vviewer-web-dist-offline.zip') {
    return [
      { path: 'index.html', content: '<html></html>' },
      { path: 'grammars/manifest.json', content: '{"grammars":{}}' },
      { path: `queries/${coreLang}/highlights.scm`, content: '(identifier) @variable' },
      { path: 'foreign-assets/table/table.bin', content: 'asset' },
      { path: 'engines/mermaid.mjs', content: '// engine' },
      { path: 'licenses/manifest.json', content: '{"schemaVersion":1,"js":[],"rust":[]}' },
      { path: `licenses/grammars/core/${coreLang}/LICENSE`, content: 'MIT' }
    ];
  }
  if (name === `vviewer-vscode-${VERSION}.vsix`) {
    return [
      // 真实 vsce 产物根级 OPC 元数据（不以 extension/ 开头）
      { path: '[Content_Types].xml', content: '<Types></Types>' },
      { path: 'extension.vsixmanifest', content: '<PackageManifest></PackageManifest>' },
      { path: 'extension/package.json', content: '{"name":"fixture"}' },
      { path: 'extension/extension.js', content: '// extension' },
      { path: 'extension/webview/main.js', content: '// webview' },
      { path: 'extension/licenses/manifest.json', content: '{"schemaVersion":1,"js":[],"rust":[]}' }
    ];
  }
  if (name === `vviewer-vscode-offline-${VERSION}.vsix`) {
    return [
      { path: '[Content_Types].xml', content: '<Types></Types>' },
      { path: 'extension.vsixmanifest', content: '<PackageManifest></PackageManifest>' },
      { path: 'extension/package.json', content: '{"name":"fixture"}' },
      { path: 'extension/extension.js', content: '// extension' },
      { path: 'extension/webview/main.js', content: '// webview' },
      { path: 'extension/licenses/manifest.json', content: '{"schemaVersion":1,"js":[],"rust":[]}' },
      { path: 'extension/webview/assets/grammars/manifest.json', content: '{"grammars":{}}' },
      {
        path: `extension/webview/assets/queries/${coreLang}/highlights.scm`,
        content: '(identifier) @variable'
      },
      { path: 'extension/webview/assets/foreign/table/table.bin', content: 'asset' },
      { path: 'extension/webview/assets/engines/mermaid.mjs', content: '// engine' }
    ];
  }
  throw new Error(`unknown archive fixture: ${name}`);
}

function writeArchiveFile(dir: string, name: string, files: ArchiveFile[]): void {
  const file = path.join(dir, name);
  if (name.endsWith('.zip') || name.endsWith('.vsix')) writeZip(file, files);
  else writeTarZst(file, files);
}

function isArchiveAsset(name: string): boolean {
  return name.endsWith('.tar.zst') || name.endsWith('.zip') || name.endsWith('.vsix');
}

function makeCompliantReleaseFixture(
  opts: { omit?: string; omitOnlineVsix?: boolean; policy?: PolicySets } = {}
): string {
  const policy = opts.policy ?? realPolicy;
  const dir = fs.mkdtempSync(path.join(tmpRoot, 'release-'));
  const plan = planReleaseAssets({ version: VERSION });
  for (const asset of plan.assets) {
    if (opts.omit && asset.name === opts.omit) continue;
    if (opts.omitOnlineVsix && asset.name === `vviewer-vscode-${VERSION}.vsix`) continue;
    if (isArchiveAsset(asset.name)) {
      writeArchiveFile(dir, asset.name, compliantArchiveFiles(asset.name, policy));
    } else {
      writeFileSize(path.join(dir, asset.name), 16);
    }
  }
  return dir;
}

async function problemsForArchive(
  name: string,
  mutate: (files: ArchiveFile[]) => ArchiveFile[],
  opts: { policy?: PolicySets; policyPath?: string; allowMissingOnlineVsix?: boolean } = {}
) {
  const dir = makeCompliantReleaseFixture({ policy: opts.policy });
  writeArchiveFile(dir, name, mutate(compliantArchiveFiles(name, opts.policy ?? realPolicy)));
  return checkReleaseGates({
    version: VERSION,
    releaseDir: dir,
    ...(opts.policyPath ? { policyPath: opts.policyPath } : {}),
    ...(opts.allowMissingOnlineVsix ? { allowMissingOnlineVsix: true } : {})
  });
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-release-gates-'));
  realPolicy = readPolicySets(REAL_POLICY_PATH);
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('RELEASE_HARD_LIMITS_MIB', () => {
  it('覆盖 spec §8 全量硬门（含 server/grammar-lib/offline-server/desktop/GPL/license）', () => {
    expect(RELEASE_HARD_LIMITS_MIB).toEqual({
      vscodeOnline: 50,
      vscodeOffline: 500,
      webOnline: 40,
      webOffline: 500,
      serverBinary: 80,
      grammarLib: 300,
      offlineServerTar: 600,
      desktopOnline: 150,
      desktopOffline: 600,
      gplPackage: 50,
      gplRenderersPackage: 60,
      gplRenderersSource: 150,
      gplRenderersNpm: 200,
      licenseDir: 10
    });
    expect(RELEASE_HARD_LIMITS_BYTES.serverBinary).toBe(80 * 1024 * 1024);
  });
});

describe('checkReleaseGates', () => {
  it('合规 fixture 无问题；缺 online vsix 仅在 allowMissingOnlineVsix 时放行', async () => {
    const releaseDir = makeCompliantReleaseFixture({ omitOnlineVsix: true });
    const problems = (
      await checkReleaseGates({
        version: VERSION,
        releaseDir,
        desktopDir: releaseDir,
        allowMissingOnlineVsix: true
      })
    ).problems;
    expect(problems).toEqual([]);

    const strict = (
      await checkReleaseGates({
        version: VERSION,
        releaseDir,
        desktopDir: releaseDir,
        allowMissingOnlineVsix: false
      })
    ).problems;
    expect(strict.join('\n')).toContain(`vviewer-vscode-${VERSION}.vsix`);
  });

  it('合规 release 归档 fixture 无问题（全部 tar/zip 规则通过）', async () => {
    const releaseDir = makeCompliantReleaseFixture();
    const result = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir
    });
    expect(result.problems).toEqual([]);
    const archiveNames = [
      'grammar-wasm-core.tar.zst',
      `vviewer-grammars-gpl-${VERSION}.tar.zst`,
      `vviewer-grammars-gpl-source-${VERSION}.tar.zst`,
      `vviewer-rust-licenses-${VERSION}.tar.zst`,
      'vviewer-offline-linux-x86_64.tar.zst',
      'vviewer-web-dist.zip',
      'vviewer-web-dist-offline.zip',
      `vviewer-vscode-${VERSION}.vsix`,
      `vviewer-vscode-offline-${VERSION}.vsix`
    ];
    for (const name of archiveNames) {
      expect(result.measured[`archive:${name}`]).toBe(
        compliantArchiveFiles(name, realPolicy).length
      );
    }
  });

  it('每个常驻资产缺失 / 旧 grammar-wasm.tar.zst 在场均报问题', async () => {
    const missing = makeCompliantReleaseFixture({ omit: 'vviewer-offline-linux-x86_64.tar.zst' });
    const missingProblems = (
      await checkReleaseGates({ version: VERSION, releaseDir: missing, desktopDir: missing })
    ).problems.join('\n');
    expect(missingProblems).toContain('vviewer-offline-linux-x86_64.tar.zst');

    const legacy = makeCompliantReleaseFixture();
    writeFileSize(path.join(legacy, 'grammar-wasm.tar.zst'), 4);
    const legacyProblems = (
      await checkReleaseGates({ version: VERSION, releaseDir: legacy, desktopDir: legacy })
    ).problems.join('\n');
    expect(legacyProblems).toContain('grammar-wasm.tar.zst');
  });

  it('各归档缺关键成员分别报问题', async () => {
    const cases: Array<{ archive: string; omit: string; expectText?: string }> = [
      { archive: 'grammar-wasm-core.tar.zst', omit: 'grammars/manifest.json' },
      { archive: `vviewer-grammars-gpl-${VERSION}.tar.zst`, omit: 'SOURCE-MANIFEST.json' },
      {
        archive: `vviewer-grammars-gpl-source-${VERSION}.tar.zst`,
        omit: 'SOURCE/package.json'
      },
      {
        archive: `vviewer-rust-licenses-${VERSION}.tar.zst`,
        omit: 'rust/serde/LICENSE',
        expectText: 'rust/serde/LICENSE'
      },
      {
        archive: 'vviewer-offline-linux-x86_64.tar.zst',
        omit: 'libvviewer-grammars.so'
      },
      { archive: 'vviewer-web-dist.zip', omit: 'licenses/manifest.json' },
      {
        archive: `vviewer-vscode-${VERSION}.vsix`,
        omit: 'extension/extension.js',
        expectText: 'extension.js'
      }
    ];
    for (const c of cases) {
      const { problems } = await problemsForArchive(c.archive, (files) =>
        files.filter((f) => f.path !== c.omit)
      );
      const text = problems.join('\n');
      expect(text).toContain(c.archive);
      expect(text).toContain(c.expectText ?? c.omit);
    }
  });

  it('禁止成员：online web zip 含 grammars/、online vsix 含 webview/assets/grammars/', async () => {
    const forbiddenPrefixes = ['grammars/', 'queries/', 'foreign-assets/', 'engines/'];
    const { problems } = await problemsForArchive('vviewer-web-dist.zip', (files) => [
      ...files,
      ...forbiddenPrefixes.map((prefix) => ({
        path: `${prefix}extra/file.bin`,
        content: 'x'
      }))
    ]);
    const text = problems.join('\n');
    expect(text).toContain('vviewer-web-dist.zip');
    for (const prefix of forbiddenPrefixes) {
      expect(text).toContain(prefix);
    }

    const vsix = await problemsForArchive(
      `vviewer-vscode-${VERSION}.vsix`,
      (files) => [
        ...files,
        { path: 'extension/webview/assets/grammars/ada.wasm', content: 'x' }
      ],
      { allowMissingOnlineVsix: true }
    );
    const vsixText = vsix.problems.join('\n');
    expect(vsixText).toContain(`vviewer-vscode-${VERSION}.vsix`);
    expect(vsixText).toContain('webview/assets/grammars/');
  });

  it('vsix 根级 OPC 元数据成员不阻止逐成员剥 extension/ 前缀（真实 vsce 形态）', async () => {
    const onlineName = `vviewer-vscode-${VERSION}.vsix`;
    const offlineName = `vviewer-vscode-offline-${VERSION}.vsix`;
    for (const name of [onlineName, offlineName]) {
      const files = compliantArchiveFiles(name, realPolicy);
      expect(files.some((f) => f.path === '[Content_Types].xml')).toBe(true);
      expect(files.some((f) => f.path === 'extension.vsixmanifest')).toBe(true);
      // 根级 OPC 成员在场时必需成员（package.json/extension.js/webview/* 等）仍全部命中
      const ok = await problemsForArchive(name, (f) => f);
      expect(ok.problems).toEqual([]);
    }

    // 根级 OPC 成员并存时，extension/webview/assets/grammars/ 仍被剥前缀后命中禁止断言
    const forbidden = await problemsForArchive(onlineName, (files) => [
      ...files,
      { path: 'extension/webview/assets/grammars/ada.wasm', content: 'x' }
    ]);
    const text = forbidden.problems.join('\n');
    expect(text).toContain(onlineName);
    expect(text).toContain('webview/assets/grammars/');
    expect(text).not.toContain('缺必需成员');
  });

  it('stripPrefix 规则的 manifest 按原始成员名读取内容，剥前缀后解析归类', async () => {
    const file = path.join(tmpRoot, 'strip-manifest.zip');
    writeZip(file, [
      {
        path: 'extension/package.json',
        content: JSON.stringify({ grammars: { alpha: { file: 'alpha.wasm', base: './' } } })
      },
      { path: 'extension/extension.js', content: '// extension' }
    ]);
    const rule = {
      name: 'fixture-strip.vsix',
      kind: 'zip',
      stripPrefix: 'extension/',
      required: ['package.json', 'extension.js'],
      manifest: { path: 'package.json', check: 'core-subset' }
    };
    const okProblems: string[] = [];
    await checkArchiveRule({
      rule,
      file,
      policy: { core: new Set(['alpha']), gpl: new Set() },
      problems: okProblems,
      measured: {}
    });
    expect(okProblems).toEqual([]);

    const badProblems: string[] = [];
    await checkArchiveRule({
      rule,
      file,
      policy: { core: new Set(['beta']), gpl: new Set() },
      problems: badProblems,
      measured: {}
    });
    expect(badProblems.join('\n')).toContain('alpha');
    expect(badProblems.join('\n')).not.toContain('内容不可读');
  });

  it('gpl-renderers 归档断言：运行态/源码 tar 缺关键成员判红', async () => {
    const runtimeName = `vviewer-gpl-renderers-${VERSION}.tar.zst`;
    const sourceName = `vviewer-gpl-renderers-source-${VERSION}.tar.zst`;
    expect((await problemsForArchive(runtimeName, (f) => f)).problems).toEqual([]);
    expect((await problemsForArchive(sourceName, (f) => f)).problems).toEqual([]);
    const noAssets = await problemsForArchive(runtimeName, (f) =>
      f.filter((x) => !x.path.startsWith('assets/viewer/'))
    );
    expect(noAssets.problems.join('\n')).toContain(runtimeName);
    const noSource = await problemsForArchive(sourceName, (f) =>
      f.filter((x) => !x.path.startsWith('SOURCE/'))
    );
    expect(noSource.problems.join('\n')).toContain(sourceName);
  });

  it('core manifest 含 gpl 语言 / gpl manifest 集合不等 → 判红', async () => {
    const gplLang = realPolicy.gpl[0];
    if (!gplLang) throw new Error('真实 grammar-policy.json 无 gpl 语言');
    const core = await problemsForArchive('grammar-wasm-core.tar.zst', (files) =>
      files.map((f) => {
        if (f.path !== 'grammars/manifest.json') return f;
        const manifest = JSON.parse(contentText(f));
        manifest.grammars[gplLang] = { file: `${gplLang}.wasm`, base: './' };
        return { ...f, content: JSON.stringify(manifest) };
      })
    );
    const coreText = core.problems.join('\n');
    expect(coreText).toContain('grammar-wasm-core.tar.zst');
    expect(coreText).toContain(gplLang);

    const extraCore = realPolicy.core[0];
    if (!extraCore) throw new Error('真实 grammar-policy.json 无 core 语言');
    const gpl = await problemsForArchive(
      `vviewer-grammars-gpl-${VERSION}.tar.zst`,
      (files) =>
        files.map((f) => {
          if (f.path !== 'grammars/manifest.json') return f;
          const manifest = JSON.parse(contentText(f));
          delete manifest.grammars[gplLang];
          manifest.grammars[extraCore] = { file: `${extraCore}.wasm`, base: './' };
          return { ...f, content: JSON.stringify(manifest) };
        })
    );
    const gplText = gpl.problems.join('\n');
    expect(gplText).toContain(`vviewer-grammars-gpl-${VERSION}.tar.zst`);
    expect(gplText).toContain(gplLang);
    expect(gplText).toContain(extraCore);

    const brokenJson = await problemsForArchive('grammar-wasm-core.tar.zst', (files) =>
      files.map((f) =>
        f.path === 'grammars/manifest.json' ? { ...f, content: '{not json' } : f
      )
    );
    expect(brokenJson.problems.join('\n')).toContain('grammars/manifest.json');
  });

  it('损坏归档 → 报问题不抛异常', async () => {
    const dir = makeCompliantReleaseFixture();
    fs.writeFileSync(path.join(dir, 'grammar-wasm-core.tar.zst'), Buffer.from('not a zstd stream'));
    fs.writeFileSync(path.join(dir, 'vviewer-web-dist.zip'), Buffer.from('not a zip archive'));
    const result = await checkReleaseGates({ version: VERSION, releaseDir: dir });
    const text = result.problems.join('\n');
    expect(text).toContain('grammar-wasm-core.tar.zst');
    expect(text).toContain('vviewer-web-dist.zip');
    expect(text).toContain('归档解析失败');
    expect(result.measured['archive:grammar-wasm-core.tar.zst']).toBeUndefined();
  });

  it('policyPath 可注入（fixture policy）', async () => {
    const policyPath = path.join(tmpRoot, 'fixture-policy.json');
    fs.writeFileSync(
      policyPath,
      JSON.stringify({
        schemaVersion: 1,
        policies: [
          { grammar: 'alpha', class: 'core', license: 'MIT' },
          { grammar: 'beta', class: 'core', license: 'ISC' },
          { grammar: 'gamma', class: 'gpl', license: 'GPL-3.0-only' },
          { grammar: 'delta', class: 'gpl', license: 'AGPL-3.0-only' },
          { grammar: 'epsilon', class: 'exclude', reason: 'fixture' }
        ]
      })
    );
    const policy = readPolicySets(policyPath);
    const releaseDir = makeCompliantReleaseFixture({ policy });
    const ok = await checkReleaseGates({ version: VERSION, releaseDir, policyPath });
    expect(ok.problems).toEqual([]);

    const withDefault = await checkReleaseGates({ version: VERSION, releaseDir });
    const defaultText = withDefault.problems.join('\n');
    expect(defaultText).toContain('alpha');
    expect(defaultText).toContain('gamma');

    const badPolicyPath = path.join(tmpRoot, 'bad-policy.json');
    fs.writeFileSync(badPolicyPath, '{not json');
    const bad = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      policyPath: badPolicyPath
    });
    expect(bad.problems.join('\n')).toContain('grammar-policy');
  });

  it('在场归档均为无 manifest 规则时不加载 grammar-policy（坏 policyPath 不误报）', async () => {
    const releaseDir = fs.mkdtempSync(path.join(tmpRoot, 'lazy-policy-'));
    writeZip(
      path.join(releaseDir, 'vviewer-web-dist.zip'),
      compliantArchiveFiles('vviewer-web-dist.zip', realPolicy)
    );
    const badPolicyPath = path.join(tmpRoot, 'lazy-bad-policy.json');
    fs.writeFileSync(badPolicyPath, '{not json');
    const result = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      policyPath: badPolicyPath
    });
    expect(result.problems.join('\n')).not.toContain('grammar-policy');
  });

  it('仅 rust-licenses 归档（rustManifest，不读 policy）时坏 policyPath 不误报 grammar-policy', async () => {
    const releaseDir = fs.mkdtempSync(path.join(tmpRoot, 'lazy-rust-policy-'));
    const name = `vviewer-rust-licenses-${VERSION}.tar.zst`;
    writeArchiveFile(releaseDir, name, compliantArchiveFiles(name, realPolicy));
    const badPolicyPath = path.join(tmpRoot, 'lazy-rust-bad-policy.json');
    fs.writeFileSync(badPolicyPath, '{not json');
    const result = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      policyPath: badPolicyPath
    });
    const text = result.problems.join('\n');
    expect(text).not.toContain('grammar-policy');
    expect(text).not.toContain(name);
  });

  it('归档 stat 检查失败记为 problem 而非抛出拒绝', async () => {
    const releaseDir = makeCompliantReleaseFixture();
    const target = path.join(releaseDir, 'grammar-wasm-core.tar.zst');
    const originalStatSync = fs.statSync;
    const spy = vi.spyOn(fs, 'statSync').mockImplementation(((
      p: fs.PathLike,
      opts?: fs.StatSyncOptions
    ) => {
      if (typeof p === 'string' && path.resolve(p) === path.resolve(target)) {
        throw new Error('simulated stat failure');
      }
      return originalStatSync.call(fs, p, opts as fs.StatSyncOptions & { throwIfNoEntry: true });
    }) as typeof fs.statSync);
    try {
      const result = await checkReleaseGates({ version: VERSION, releaseDir });
      const text = result.problems.join('\n');
      expect(text).toContain('grammar-wasm-core.tar.zst');
      expect(text).toContain('simulated stat failure');
    } finally {
      spy.mockRestore();
    }
  });

  it('server ≤80MiB / grammar-lib ≤300MiB / offline-server ≤600MiB 硬门', async () => {
    const releaseDir = makeCompliantReleaseFixture();
    const tiny = { serverBinary: 8, grammarLib: 8, offlineServerTar: 8 };
    const { problems } = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, ...tiny }
    });
    const text = problems.join('\n');
    expect(text).toContain('vviewer-linux-x86_64');
    expect(text).toContain('libvviewer-grammars-linux-x86_64.so');
    expect(text).toContain('vviewer-offline-linux-x86_64.tar.zst');
    expect(text).toContain('80MiB');
  });

  it('desktop online ≤150MiB/个、offline ≤600MiB/个（按文件名 `_offline_` 区分）', async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'desktop-'));
    writeFileSize(path.join(dir, `VViewer_${VERSION}_amd64.deb`), 16);
    writeFileSize(path.join(dir, `VViewer_${VERSION}_offline_amd64.deb`), 16);
    const tiny = { desktopOnline: 8, desktopOffline: 12 };
    const { problems } = await checkReleaseGates({
      desktopDir: dir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, ...tiny }
    });
    const text = problems.join('\n');
    expect(text).toContain(`VViewer_${VERSION}_amd64.deb`);
    expect(text).toContain(`VViewer_${VERSION}_offline_amd64.deb`);
    expect(text).toContain('150MiB');
    expect(text).toContain('600MiB');
  });

  it('GPL ≤50MiB 只匹配 GPL 可选包本体，不误伤 gpl-source 源码 tar', async () => {
    const releaseDir = makeCompliantReleaseFixture();
    const ok = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir
    });
    expect(ok.problems).toEqual([]);
    const bad = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplPackage: 10 }
    });
    const text = bad.problems.join('\n');
    expect(text).toContain(`vviewer-grammars-gpl-${VERSION}.tar.zst`);
    expect(text).not.toContain('gpl-source');
  });

  it('GPL 渲染器运行态 tar ≤60MiB，源码 tar 不投包门', async () => {
    const releaseDir = makeCompliantReleaseFixture();
    const ok = await checkReleaseGates({ version: VERSION, releaseDir, desktopDir: releaseDir });
    expect(ok.problems).toEqual([]);
    const bad = await checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplRenderersPackage: 10 }
    });
    const text = bad.problems.join('\n');
    expect(text).toContain(`vviewer-gpl-renderers-${VERSION}.tar.zst`);
    expect(text).toContain('60MiB');
    expect(text).not.toContain('vviewer-gpl-renderers-source-');
  });

  it('gplRenderersDir：必备文件非空、npm ≤200MiB、LICENSES ≤10MiB（缺失/空/超限 fail）', async () => {
    const makePkg = (): string => {
      const dir = fs.mkdtempSync(path.join(tmpRoot, 'gpl-renderers-'));
      writeFileSize(path.join(dir, 'manifest.json'), 8);
      writeFileSize(path.join(dir, 'SOURCE-MANIFEST.json'), 8);
      writeFileSize(path.join(dir, 'THIRD_PARTY_NOTICES.md'), 8);
      writeFileSize(path.join(dir, 'LICENSES/MIT.txt'), 8);
      writeFileSize(path.join(dir, 'dist/index.js'), 8);
      writeFileSize(path.join(dir, 'assets/viewer/wasm/model/occt-import-js.wasm'), 8);
      writeFileSize(path.join(dir, 'SOURCE/README.md'), 8);
      return dir;
    };
    const good = makePkg();
    expect((await checkReleaseGates({ gplRenderersDir: good })).problems).toEqual([]);

    expect(
      (await checkReleaseGates({ gplRenderersDir: path.join(tmpRoot, 'no-such-gpl-renderers') })).problems.join('\n')
    ).toContain('目录缺失');

    for (const rel of ['manifest.json', 'SOURCE-MANIFEST.json', 'THIRD_PARTY_NOTICES.md']) {
      const dir = makePkg();
      fs.rmSync(path.join(dir, rel));
      expect((await checkReleaseGates({ gplRenderersDir: dir })).problems.join('\n'), rel).toContain(rel);
      const empty = makePkg();
      fs.writeFileSync(path.join(empty, rel), '');
      expect((await checkReleaseGates({ gplRenderersDir: empty })).problems.join('\n'), `${rel} empty`).toContain(rel);
    }

    for (const rel of ['dist', 'assets/viewer', 'SOURCE']) {
      const missing = makePkg();
      fs.rmSync(path.join(missing, rel), { recursive: true, force: true });
      expect(
        (await checkReleaseGates({ gplRenderersDir: missing })).problems.join('\n'),
        `${rel} missing`
      ).toContain(rel);
      const empty = makePkg();
      fs.rmSync(path.join(empty, rel), { recursive: true, force: true });
      fs.mkdirSync(path.join(empty, rel), { recursive: true });
      expect(
        (await checkReleaseGates({ gplRenderersDir: empty })).problems.join('\n'),
        `${rel} empty`
      ).toContain(rel);
    }

    const noLic = makePkg();
    fs.rmSync(path.join(noLic, 'LICENSES'), { recursive: true, force: true });
    expect((await checkReleaseGates({ gplRenderersDir: noLic })).problems.join('\n')).toMatch(/LICENSES/);
    const emptyLic = makePkg();
    fs.rmSync(path.join(emptyLic, 'LICENSES'), { recursive: true, force: true });
    fs.mkdirSync(path.join(emptyLic, 'LICENSES'), { recursive: true });
    expect((await checkReleaseGates({ gplRenderersDir: emptyLic })).problems.join('\n')).toMatch(/LICENSES.*空|空.*LICENSES/);

    const overNpm = (await checkReleaseGates({
      gplRenderersDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplRenderersNpm: 8 }
    })).problems.join('\n');
    expect(overNpm).toContain('200MiB');
    const overLic = (await checkReleaseGates({
      gplRenderersDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 1 }
    })).problems.join('\n');
    expect(overLic).toContain('LICENSES');
    expect(overLic).toContain('10MiB');
  });

  it('gplRenderersSourceDir：SOURCE/ + LICENSES/ + SOURCE-MANIFEST.json 非空、≤150MiB、LICENSES ≤10MiB', async () => {
    const makeSrc = (): string => {
      const dir = fs.mkdtempSync(path.join(tmpRoot, 'gpl-renderers-src-'));
      writeFileSize(path.join(dir, 'SOURCE/README.md'), 8);
      writeFileSize(path.join(dir, 'LICENSES/MIT.txt'), 8);
      writeFileSize(path.join(dir, 'SOURCE-MANIFEST.json'), 8);
      return dir;
    };
    const good = makeSrc();
    expect((await checkReleaseGates({ gplRenderersSourceDir: good })).problems).toEqual([]);

    expect(
      (await checkReleaseGates({ gplRenderersSourceDir: path.join(tmpRoot, 'no-such-gpl-renderers-src') })).problems.join('\n')
    ).toContain('目录缺失');

    const noSource = makeSrc();
    fs.rmSync(path.join(noSource, 'SOURCE'), { recursive: true, force: true });
    expect((await checkReleaseGates({ gplRenderersSourceDir: noSource })).problems.join('\n')).toContain('SOURCE');
    const emptySource = makeSrc();
    fs.rmSync(path.join(emptySource, 'SOURCE'), { recursive: true, force: true });
    fs.mkdirSync(path.join(emptySource, 'SOURCE'), { recursive: true });
    expect((await checkReleaseGates({ gplRenderersSourceDir: emptySource })).problems.join('\n')).toContain('SOURCE');

    const noManifest = makeSrc();
    fs.rmSync(path.join(noManifest, 'SOURCE-MANIFEST.json'));
    expect((await checkReleaseGates({ gplRenderersSourceDir: noManifest })).problems.join('\n')).toContain(
      'SOURCE-MANIFEST.json'
    );

    const noLic = makeSrc();
    fs.rmSync(path.join(noLic, 'LICENSES'), { recursive: true, force: true });
    expect((await checkReleaseGates({ gplRenderersSourceDir: noLic })).problems.join('\n')).toMatch(/LICENSES/);

    const overSrc = (await checkReleaseGates({
      gplRenderersSourceDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplRenderersSource: 8 }
    })).problems.join('\n');
    expect(overSrc).toContain('150MiB');
    const overLic = (await checkReleaseGates({
      gplRenderersSourceDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 1 }
    })).problems.join('\n');
    expect(overLic).toContain('LICENSES');
    expect(overLic).toContain('10MiB');
  });

  it('显式体积门文件缺失 fail-closed（--server-binary/--grammar-lib / releaseDir 固定文件）', async () => {
    const missingServer = (
      await checkReleaseGates({
        serverBinaryFile: path.join(tmpRoot, 'missing-server'),
        grammarLibFile: path.join(tmpRoot, 'missing-lib')
      })
    ).problems.join('\n');
    expect(missingServer).toContain('体积硬门文件缺失');
    expect(missingServer).toContain('missing-server');
    expect(missingServer).toContain('missing-lib');

    const emptyDir = fs.mkdtempSync(path.join(tmpRoot, 'empty-release-'));
    const releaseProblems = (
      await checkReleaseGates({ releaseDir: emptyDir })
    ).problems.join('\n');
    expect(releaseProblems).toContain('vviewer-linux-x86_64');
    expect(releaseProblems).toContain('体积硬门文件缺失');
  });

  it('licenses 目录 ≤10MiB（含缺失/空目录 fail-fast）与 gpl 目录 ≤50MiB + LICENSES ≤10MiB', async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'lic-'));
    const lic = path.join(dir, 'licenses');
    writeFileSize(path.join(lic, 'js/a/LICENSE'), 16);
    expect(
      (
        await checkReleaseGates({
          licenseDirs: [lic],
          limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 8 }
        })
      ).problems.join('\n')
    ).toContain('10MiB');
    expect(
      (
        await checkReleaseGates({ licenseDirs: [path.join(dir, 'missing')] })
      ).problems.join('\n')
    ).toContain('licenses');
    fs.mkdirSync(path.join(dir, 'empty'), { recursive: true });
    expect(
      (
        await checkReleaseGates({ licenseDirs: [path.join(dir, 'empty')] })
      ).problems.join('\n')
    ).toContain('空');

    const gpl = path.join(dir, 'gpl');
    writeFileSize(path.join(gpl, 'grammars/jq.wasm'), 16);
    writeFileSize(path.join(gpl, 'LICENSES/jq/LICENSE'), 16);
    expect((await checkReleaseGates({ gplDir: gpl })).problems).toEqual([]);
    expect(
      (
        await checkReleaseGates({
          gplDir: gpl,
          limits: { ...RELEASE_HARD_LIMITS_BYTES, gplPackage: 8 }
        })
      ).problems.join('\n')
    ).toContain('50MiB');
    expect(
      (
        await checkReleaseGates({
          gplDir: gpl,
          limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 8 }
        })
      ).problems.join('\n')
    ).toContain('10MiB');
  });

  it('offline-stage 断言 vviewer / 规范名 grammar 库 / web-dist / LICENSES/rust / README', async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'stage-'));
    fs.mkdirSync(path.join(dir, 'web-dist'), { recursive: true });
    writeFileSize(path.join(dir, 'vviewer'), 4);
    writeFileSize(path.join(dir, 'libvviewer-grammars.so'), 4);
    writeFileSize(path.join(dir, 'LICENSES/rust/serde/LICENSE'), 4);
    writeFileSize(path.join(dir, 'README.md'), 4);
    expect((await checkReleaseGates({ offlineStageDir: dir })).problems).toEqual([]);
    fs.rmSync(path.join(dir, 'LICENSES/rust'), { recursive: true, force: true });
    expect(
      (await checkReleaseGates({ offlineStageDir: dir })).problems.join('\n')
    ).toContain('rust');
  });
});

describe('parseCheckReleaseGatesArgs', () => {
  it('解析 release/desktop/license/gpl/offline/version/allow-missing 参数', () => {
    const opts = parseCheckReleaseGatesArgs([
      '--version',
      VERSION,
      '--release-dir',
      'rel',
      '--desktop-dir',
      'desk',
      '--license-dir',
      'a',
      '--license-dir=b',
      '--gpl-dir',
      'gpl',
      '--gpl-renderers-dir',
      'gpl-renderers',
      '--gpl-renderers-source-dir',
      'gpl-renderers-source',
      '--offline-stage',
      'stage',
      '--allow-missing-online-vsix'
    ]);
    expect(opts).toMatchObject({
      version: VERSION,
      releaseDir: 'rel',
      desktopDir: 'desk',
      licenseDirs: ['a', 'b'],
      gplDir: 'gpl',
      gplRenderersDir: 'gpl-renderers',
      gplRenderersSourceDir: 'gpl-renderers-source',
      offlineStageDir: 'stage',
      allowMissingOnlineVsix: true
    });
    expect(() => parseCheckReleaseGatesArgs(['--unknown'])).toThrow(/未知参数/);
  });
});
