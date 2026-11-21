// e2e-scenario-id-guard.test.ts — 场景编号唯一性守卫脚本的单测（spec 2026-11-20 §11.4 ① M15）。
//
// 覆盖面：id 语法（段数 / 尾随字母 / 子情形段 / 非场景号标题）、抽取面（test 与 describe 一并抽、
// 标题字面量跨行可抽、动态模板跳过）、冲突判据（跨文件才判冲突）、基线比对（基线内放行 /
// 基线外判红 / 条目消解只提示）、CLI 态（无子命令默认 check / baseline 显式采集 / 未知子命令），
// 以及仓内实况（落库基线与当前扫描逐条一致 + 若干具名锚点的跨文件覆盖）。
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASELINE_FILE,
  SCAN_ROOTS,
  buildBaseline,
  collectScenarioIndex,
  compareWithBaseline,
  extractScenarioId,
  extractScenarioIds,
  findCrossFileDuplicates,
  listSpecFiles
} from '../../e2e-scenario-id-guard.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = path.join(REPO_ROOT, 'tools/e2e-scenario-id-guard.mjs');
const BASELINE_PATH = path.join(REPO_ROOT, 'tools/e2e-scenario-id-guard', BASELINE_FILE);

function tmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `vv-scenario-id-${prefix}-`));
}

/** 跑 CLI 拿退出码与输出（spawnSync 不抛——非零退出码正是本守卫要断言的形态） */
function runCli(args: string[]): { status: number; stdout: string; stderr: string } {
  const r = spawnSync('node', [SCRIPT, ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

describe('extractScenarioId（id 语法）', () => {
  it('2 段（GIT-01 形态）→ 取到 id', () => {
    expect(extractScenarioId('GIT-01 面板渲染：仓库概览卡片在位')).toBe('GIT-01');
  });

  it('3 段（SWR-ROUTE-01 / ENG-RM-01 / PDFX-CARD-01 形态）→ 取到 id', () => {
    expect(extractScenarioId('SWR-ROUTE-01 路由命中缓存')).toBe('SWR-ROUTE-01');
    expect(extractScenarioId('ENG-RM-01 渲染管理器策略')).toBe('ENG-RM-01');
    expect(extractScenarioId('PDFX-CARD-01 卡片渲染')).toBe('PDFX-CARD-01');
  });

  it('4 段（仓内 SAV-CONF-EQ-01 形态）→ 取到 id（段数不设上限）', () => {
    expect(extractScenarioId('SAV-CONF-EQ-01 另存对话框确认')).toBe('SAV-CONF-EQ-01');
    expect(extractScenarioId('SAV-CONF-EQ-CTRL-01 另存对话框确认（Ctrl 键）')).toBe(
      'SAV-CONF-EQ-CTRL-01'
    );
  });

  it('尾随字母保留：UFB-01a 与 UFB-01b 是两个场景（不折叠成 UFB-01）', () => {
    expect(extractScenarioId('UFB-01a 自动换行：长行按宽度折行')).toBe('UFB-01a');
    expect(extractScenarioId('UFB-01b 自动换行：手动换行标记生效')).toBe('UFB-01b');
    expect(extractScenarioId('UFB-04b 平板右栏折叠')).toBe('UFB-04b');
  });

  it('移动端命名段（mTOC-01 / mLZ-01：小写前缀 + 大写段）→ 取到 id', () => {
    expect(extractScenarioId('mTOC-01：≤900px 抽屉形态')).toBe('mTOC-01');
    expect(extractScenarioId('mLZ-01：☰ 抽屉头部进 zen')).toBe('mLZ-01');
  });

  it('三种分隔符（· / ：/ : ）均取到同一 id（分隔符不参与 id）', () => {
    expect(extractScenarioId('FNT-12· 预设源一键添加')).toBe('FNT-12');
    expect(extractScenarioId('FNT-12：预设源一键添加')).toBe('FNT-12');
    expect(extractScenarioId('FNT-12: 预设源一键添加')).toBe('FNT-12');
  });

  it('子情形段不并入 id（/缓存热、/2、/BUG-12 都是同一场景的另一条断言）', () => {
    expect(extractScenarioId('CDPX-04/缓存热：「重新解析」钮绕开版本缓存')).toBe('CDPX-04');
    expect(extractScenarioId('SRV-05/2: 跨源部署下 X-VV 头 JS 可读')).toBe('SRV-05');
    expect(extractScenarioId('BUG-04/SHELL-12：状态栏字段')).toBe('BUG-04');
    expect(extractScenarioId('SRV-02/04/08/09 接口契约')).toBe('SRV-02');
  });

  it('非场景号标题 → null（普通描述 / 文件名形态 describe / 单词）', () => {
    expect(extractScenarioId('打开即出预览，空态提示在位')).toBeNull();
    expect(extractScenarioId('b-save-as-2 另存为管线')).toBeNull();
    expect(extractScenarioId('VSCode webview 冒烟（VSW-01~08）')).toBeNull();
    expect(extractScenarioId('1.9MB 文本按降级链走')).toBeNull();
  });
});

describe('extractScenarioIds（抽取面）', () => {
  it('test() 标题抽到 id', () => {
    expect(extractScenarioIds("test('BIN-04：ELF 二进制进入 hex 视图', async () => {})")).toEqual([
      'BIN-04'
    ]);
  });

  it('describe() 标题一并抽（只挂 describe 上的场景号不漏）', () => {
    const src = [
      "test.describe('SRV-05/BUG-04 状态栏与服务端检测头一致', () => {",
      "  test('状态栏值与 X-VV 头一致', async () => {});",
      '});'
    ].join('\n');
    expect(extractScenarioIds(src)).toEqual(['SRV-05']);
  });

  it('标题字面量跨行也抽得到（行级正则会把它漏成盲区）', () => {
    const src = ["test.fixme(", "  'PWA-06/2: 离线壳缓存命中',", '  async () => {}', ');'].join('\n');
    expect(extractScenarioIds(src)).toEqual(['PWA-06']);
  });

  it('动态模板标题跳过（编号运行期才成形，不参与编号守恒）', () => {
    expect(extractScenarioIds('test(`${prefix}probe`, async () => {})')).toEqual([]);
    expect(extractScenarioIds('test(`DIA-KROKI-01/${t.id}: 直发 kroki.io`, async () => {})')).toEqual(
      []
    );
  });

  it('无插值的模板字面量按静态标题处理', () => {
    expect(extractScenarioIds('test(`MMX-03 挂载树渲染`, async () => {})')).toEqual(['MMX-03']);
  });

  it('无标题参数的钩子调用不产出 id', () => {
    expect(extractScenarioIds('test.beforeAll(async () => {});')).toEqual([]);
    expect(extractScenarioIds('test.use({ viewport: { width: 800 } });')).toEqual([]);
  });
});

describe('冲突判据（跨文件同 id 才算冲突）', () => {
  it('同文件多次出现不判冲突（域内子情形系列合法）', () => {
    const index = new Map([['MMX-03', new Set(['apps/web/e2e/a.spec.ts'])]]);
    expect(findCrossFileDuplicates(index)).toEqual([]);
  });

  it('同一个 id 出现在 ≥2 个不同 spec 文件 → 冲突', () => {
    const index = new Map([
      ['GIT-01', new Set(['apps/web/e2e/b-git-panel.spec.ts', 'apps/web/e2e/b-git-remote-mounts.spec.ts'])]
    ]);
    expect(findCrossFileDuplicates(index)).toEqual([
      {
        id: 'GIT-01',
        files: ['apps/web/e2e/b-git-panel.spec.ts', 'apps/web/e2e/b-git-remote-mounts.spec.ts']
      }
    ]);
  });
});

describe('compareWithBaseline（基线比对）', () => {
  const baseline = {
    scanRoots: SCAN_ROOTS,
    conflicts: { 'GIT-01': ['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts'] }
  };

  it('基线内的冲突放行（added 空）', () => {
    const { added, drifted } = compareWithBaseline(
      [{ id: 'GIT-01', files: ['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts'] }],
      baseline
    );
    expect(added).toEqual([]);
    expect(drifted).toEqual([]);
  });

  it('基线外的跨文件重号 → 判红（added 非空）', () => {
    const { added } = compareWithBaseline(
      [
        { id: 'GIT-01', files: ['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts'] },
        { id: 'FOO-01', files: ['apps/web/e2e/c.spec.ts', 'apps/web/e2e/d.spec.ts'] }
      ],
      baseline
    );
    expect(added.map((a: { id: string }) => a.id)).toEqual(['FOO-01']);
  });

  it('基线条目又多出第三个文件 → 判红（该文件不在基线条目内）', () => {
    const { added } = compareWithBaseline(
      [
        {
          id: 'GIT-01',
          files: ['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts', 'apps/web/e2e/e.spec.ts']
        }
      ],
      baseline
    );
    expect(added).toHaveLength(1);
    expect(added[0]?.newFiles).toEqual(['apps/web/e2e/e.spec.ts']);
  });

  it('基线条目的冲突被消解 → 只提示不判红（drifted，added 空）', () => {
    const { added, drifted } = compareWithBaseline([], baseline);
    expect(added).toEqual([]);
    expect(drifted.map((d: { id: string }) => d.id)).toEqual(['GIT-01']);
  });

  it('基线条目的文件集缩小（只剩一个文件，冲突已解）→ 只提示不判红', () => {
    const { added, drifted } = compareWithBaseline(
      [{ id: 'GIT-01', files: ['apps/web/e2e/a.spec.ts'] }],
      baseline
    );
    expect(added).toEqual([]);
    expect(drifted).toHaveLength(1);
    expect(drifted[0]?.reason).toBe('changed');
  });

  it('已判红的条目不重复出现在漂移提示里', () => {
    const { added, drifted } = compareWithBaseline(
      [
        {
          id: 'GIT-01',
          files: ['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts', 'apps/web/e2e/c.spec.ts']
        }
      ],
      baseline
    );
    expect(added.map((a: { id: string }) => a.id)).toEqual(['GIT-01']);
    expect(drifted).toEqual([]);
  });

  it('基线条目形态异常（非数组）→ 该 id 视同基线外，判红而非崩', () => {
    const { added } = compareWithBaseline(
      [{ id: 'GIT-01', files: ['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts'] }],
      { conflicts: { 'GIT-01': 'oops' } }
    );
    expect(added.map((a: { id: string }) => a.id)).toEqual(['GIT-01']);
  });
});

describe('buildBaseline（基线快照形态）', () => {
  it('确定性输出：id 升序、文件列表升序（重采后与落库文件逐字一致）', () => {
    const payload = buildBaseline([
      { id: 'GIT-02', files: ['apps/web/e2e/b.spec.ts', 'apps/web/e2e/a.spec.ts'] },
      { id: 'GIT-01', files: ['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts'] }
    ]);
    expect(Object.keys(payload.conflicts)).toEqual(['GIT-01', 'GIT-02']);
    expect(payload.conflicts['GIT-02']).toEqual(['apps/web/e2e/a.spec.ts', 'apps/web/e2e/b.spec.ts']);
  });
});

describe('CLI 态', () => {
  it('无子命令 → 等价 check（退出码与输出一致）', () => {
    const bare = runCli([]);
    const explicit = runCli(['check']);
    expect(bare.status).toBe(0);
    expect(explicit.status).toBe(0);
    expect(bare.stdout).toBe(explicit.stdout);
  });

  it('baseline <dir> 显式采集 → 产出与落库 baseline.json 一致', () => {
    const dir = tmpDir('baseline');
    const r = runCli(['baseline', dir]);
    expect(r.status).toBe(0);
    const produced = fs.readFileSync(path.join(dir, BASELINE_FILE), 'utf8');
    expect(produced).toBe(fs.readFileSync(BASELINE_PATH, 'utf8'));
  });

  it('基线外的跨文件重号 → 退出码 1（空基线跑真实仓：既有冲突全部落在基线外）', () => {
    const dir = tmpDir('empty-baseline');
    fs.writeFileSync(
      path.join(dir, BASELINE_FILE),
      `${JSON.stringify({ scanRoots: SCAN_ROOTS, conflicts: {} }, null, 2)}\n`
    );
    const r = runCli(['check', dir]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('基线外的新增跨文件重号');
  });

  it('未知子命令 → 退出码 2', () => {
    const r = runCli(['nope']);
    expect(r.status).toBe(2);
  });
});

describe('仓内实况（落库基线与当前扫描一致）', () => {
  it('扫描面内 spec 文件可枚举（两套目录均有文件）', () => {
    const files = listSpecFiles(REPO_ROOT);
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((f: string) => f.startsWith('apps/web/e2e/'))).toBe(true);
    expect(files.some((f: string) => f.startsWith('apps/web/e2e-server/'))).toBe(true);
  });

  it('当前扫描的跨文件重号与落库基线逐条一致（零新增冲突）', () => {
    const duplicates = findCrossFileDuplicates(collectScenarioIndex(REPO_ROOT));
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    const { added } = compareWithBaseline(duplicates, baseline);
    expect(added).toEqual([]);
    expect(buildBaseline(duplicates)).toEqual(baseline);
  });

  it('具名锚点：describe 与 test 两侧同号（GIT-01 双域）确在基线内', () => {
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    expect(baseline.conflicts['GIT-01']).toEqual([
      'apps/web/e2e/b-git-panel.spec.ts',
      'apps/web/e2e/b-git-remote-mounts.spec.ts'
    ]);
  });

  it('具名锚点：跨行字面量（PWA-06：t-pwa.spec.ts 的 test.fixme 标题在下一行）确在基线内', () => {
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    expect(baseline.conflicts['PWA-06']).toEqual([
      'apps/web/e2e/b-pwa-mobile-performance.spec.ts',
      'apps/web/e2e/t-pwa.spec.ts'
    ]);
  });

  it('具名锚点：describe 标题挂号的场景（CMP-02：describe 与 test 各挂一份）确在基线内', () => {
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    expect(baseline.conflicts['CMP-02']).toEqual([
      'apps/web/e2e-server/b-compute-global-search-server.spec.ts',
      'apps/web/e2e-server/t-cmp.spec.ts'
    ]);
  });
});
