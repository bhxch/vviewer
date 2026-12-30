// gen-e2e-compute-langs.test.ts — compute 生效语言集导出脚本的单测（Task 12 ⑤）。
//
// 覆盖面：grammar-lib 真值模式（effective-langs 文件 → 排序 + source 标记）/
// effective-langs 非法输入（非 JSON / 空数组 / 非字符串项）抛错 / 无 effective-langs
// 时启发式回退（临时 manifest + 源树 + queries fixture，标记 heuristic）/ parseCliArgs
// 解析三参数与 env 回落 / CLI 端到端退出码（0 成功、4 漂移、1 非法、3 校验目标缺失）。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildEffectivePayload,
  computeEffectiveLanguages,
  parseCliArgs,
  parseEffectiveLangsText
} from '../../gen-e2e-compute-langs.mjs';

const SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'gen-e2e-compute-langs.mjs'
);

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-gen-compute-langs-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('gen-e2e-compute-langs', () => {
  it('grammar-lib 模式取 effective-langs 文件语言集合并排序，source 标记 grammar-lib', () => {
    withTempDir((dir) => {
      const effectiveFile = path.join(dir, 'grammar-effective.json');
      fs.writeFileSync(effectiveFile, JSON.stringify({ languages: ['b', 'a'] }));
      const parsed = parseEffectiveLangsText(fs.readFileSync(effectiveFile, 'utf8'));
      expect(parsed).toEqual(['a', 'b']);

      const payload = buildEffectivePayload({
        effectiveLangs: JSON.parse(fs.readFileSync(effectiveFile, 'utf8')),
        generatedAt: '2026-12-30T00:00:00.000Z'
      });
      expect(payload.source).toBe('grammar-lib');
      expect(payload.languages).toEqual(['a', 'b']);
      expect(payload.counts).toEqual({ effective: 2 });
      expect(payload.note).toBeTruthy();
      expect(payload.generatedAt).toBe('2026-12-30T00:00:00.000Z');
    });
  });

  it('effective-langs 非法（非 JSON/空数组/非字符串项）抛错', () => {
    expect(() => parseEffectiveLangsText('not json')).toThrow(/JSON/);
    expect(() => parseEffectiveLangsText(JSON.stringify({ languages: [] }))).toThrow(/空/);
    expect(() => parseEffectiveLangsText(JSON.stringify({ languages: ['a', 1] }))).toThrow(/字符串/);
    expect(() => parseEffectiveLangsText(JSON.stringify({ languages: ['a', ''] }))).toThrow(/字符串/);
    expect(() => parseEffectiveLangsText(JSON.stringify(['a', null]))).toThrow(/字符串/);
    expect(() => parseEffectiveLangsText(JSON.stringify({ nope: ['a'] }))).toThrow();
    expect(() => buildEffectivePayload({ effectiveLangs: { languages: [] } })).toThrow();
    expect(() => buildEffectivePayload({ effectiveLangs: { languages: ['a', 1] } })).toThrow();
    expect(() => buildEffectivePayload({ effectiveLangs: 'a' })).toThrow();
  });

  it('未提供 effective-langs 时走启发式并标记 heuristic', () => {
    withTempDir((dir) => {
      const manifestPath = path.join(dir, 'manifest.json');
      fs.writeFileSync(
        manifestPath,
        JSON.stringify({
          grammars: [
            { name: 'b-lang', dir: 'b', subpath: '' },
            { name: 'a-lang', dir: 'a', subpath: '' },
            { name: 'c-lang', dir: 'c', subpath: '' }
          ]
        })
      );
      const sourcesRoot = path.join(dir, 'sources', 'grammars');
      for (const rel of ['a', 'b']) {
        fs.mkdirSync(path.join(sourcesRoot, rel, 'src'), { recursive: true });
        fs.writeFileSync(path.join(sourcesRoot, rel, 'src', 'parser.c'), '');
      }
      // c 缺源树 → 不进入 built
      const queriesRoot = path.join(dir, 'queries');
      const queryFixtures: Array<[string, string]> = [
        ['a', '(identifier) @variable'],
        ['b', '  \n'],
        ['c', '(identifier) @variable']
      ];
      for (const [rel, content] of queryFixtures) {
        fs.mkdirSync(path.join(queriesRoot, rel), { recursive: true });
        fs.writeFileSync(path.join(queriesRoot, rel, 'highlights.scm'), content);
      }

      const heuristic = computeEffectiveLanguages({ manifestPath, sourcesRoot, queriesRoot });
      expect(heuristic).toMatchObject({
        counts: { manifest: 3, built: 2, registered: 1 },
        languages: ['a-lang']
      });
      const payload = buildEffectivePayload({ heuristic, generatedAt: '2026-12-30T00:00:00.000Z' });
      expect(payload.source).toBe('heuristic');
      expect(payload.languages).toEqual(['a-lang']);
      expect(payload.counts).toEqual({ manifest: 3, built: 2, registered: 1 });
      expect(payload.sources.manifest).toContain('manifest.json');

      // core manifest 缺失 → error 分支（CLI 侧对应退出码 2，本地降级面）
      const missing = computeEffectiveLanguages({
        manifestPath: path.join(dir, 'missing.json'),
        sourcesRoot,
        queriesRoot
      });
      expect(missing.error).toContain('core manifest 不存在');
    });
  });

  it('parseCliArgs 解析 --effective-langs / --out / --check', () => {
    expect(
      parseCliArgs(
        ['--effective-langs', 'eff.json', '--out', 'out.json', '--check', 'check.json'],
        {}
      )
    ).toEqual({ effectiveLangsPath: 'eff.json', outPath: 'out.json', checkPath: 'check.json' });
    expect(parseCliArgs([], {})).toEqual({
      effectiveLangsPath: null,
      outPath: null,
      checkPath: null
    });
    expect(parseCliArgs([], { VV_GRAMMAR_EFFECTIVE_LANGS: 'env.json' }).effectiveLangsPath).toBe(
      'env.json'
    );
    // CLI 显式参数优先于 env
    expect(
      parseCliArgs(['--effective-langs', 'cli.json'], { VV_GRAMMAR_EFFECTIVE_LANGS: 'env.json' })
        .effectiveLangsPath
    ).toBe('cli.json');
    expect(() => parseCliArgs(['--effective-langs'], {})).toThrow();
    expect(() => parseCliArgs(['--out'], {})).toThrow();
    expect(() => parseCliArgs(['--check'], {})).toThrow();
  });

  it('CLI：--effective-langs 导出并校验，退出码 0/3/4/1 语义保持', () => {
    withTempDir((dir) => {
      const effectiveFile = path.join(dir, 'grammar-effective.json');
      fs.writeFileSync(effectiveFile, JSON.stringify({ languages: ['b', 'a'] }));
      const outFile = path.join(dir, 'out', 'compute-languages.json');
      const run = (args: string[], env?: NodeJS.ProcessEnv) =>
        spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

      const r1 = run(['--effective-langs', effectiveFile, '--out', outFile]);
      expect(r1.status, r1.stderr).toBe(0);
      const written = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      expect(written.source).toBe('grammar-lib');
      expect(written.languages).toEqual(['a', 'b']);

      // env 回落等价于 --effective-langs
      const rEnv = run(['--out', outFile], { VV_GRAMMAR_EFFECTIVE_LANGS: effectiveFile });
      expect(rEnv.status, rEnv.stderr).toBe(0);

      const r2 = run(['--effective-langs', effectiveFile, '--check', outFile]);
      expect(r2.status, r2.stderr).toBe(0);

      // 校验目标不存在 → 3
      const rMissing = run(['--effective-langs', effectiveFile, '--check', path.join(dir, 'nope.json')]);
      expect(rMissing.status).toBe(3);

      // 语言集漂移 → 4
      fs.writeFileSync(outFile, JSON.stringify({ languages: ['a'] }));
      const r3 = run(['--effective-langs', effectiveFile, '--check', outFile]);
      expect(r3.status).toBe(4);

      // 非法 effective-langs（空数组 / 非 JSON）→ 1
      fs.writeFileSync(effectiveFile, JSON.stringify({ languages: [] }));
      expect(run(['--effective-langs', effectiveFile]).status).toBe(1);
      fs.writeFileSync(effectiveFile, 'not json');
      expect(run(['--effective-langs', effectiveFile]).status).toBe(1);
      expect(run(['--effective-langs', path.join(dir, 'absent.json')]).status).toBe(1);
    });
  });
});
