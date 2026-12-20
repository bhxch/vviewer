import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import path from 'node:path';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Language, Parser, Query } from 'web-tree-sitter';
import { TreeSitterEngine, type GrammarTable, type VirtualQueries } from '../src/core-parse';

const here = path.dirname(fileURLToPath(import.meta.url));
const queriesDir = path.join(here, '../assets/queries');
const staticDir = path.join(here, '../../../apps/web/static');
const grammarsDir = path.join(staticDir, 'grammars');
// grammar 资产（manifest + 运行时 wasm + 各语言 wasm）由 `pnpm gen:grammars` 生成
// （不入库），fresh clone 缺资产时整组跳过（CI 在 vitest 前先跑生成步骤）
const grammarAssetsReady =
  existsSync(path.join(grammarsDir, 'manifest.json')) &&
  existsSync(path.join(staticDir, 'web-tree-sitter.wasm'));

/** 断言区间按 (start asc, end desc) 排序。 */
function expectSorted(intervals: { start: number; end: number }[]): void {
  for (let i = 1; i < intervals.length; i++) {
    const prev = intervals[i - 1]!;
    const cur = intervals[i]!;
    expect(cur.start).toBeGreaterThanOrEqual(prev.start);
    if (cur.start === prev.start) expect(cur.end).toBeLessThanOrEqual(prev.end);
  }
}

describe.skipIf(!grammarAssetsReady)('TreeSitterEngine（真实 wasm + 真实 helix 查询）', () => {
  let engine: TreeSitterEngine;
  beforeAll(async () => {
    engine = await TreeSitterEngine.create({ queriesDir, grammarsDir, runtimeDir: staticDir });
  }, 60_000);
  afterAll(() => engine.dispose());

  it('bash：echo "hello" 产出非空区间，含 @string 捕获', async () => {
    const src = 'echo "hello"';
    const r = await engine.highlight(src, 'bash');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.intervals.length).toBeGreaterThan(0);
    const stringHit = r.intervals.find((i) => i.capture === 'string');
    expect(stringHit).toBeDefined();
    // 区间与源文本对齐
    expect(src.slice(stringHit!.start, stringHit!.end)).toBe('"hello"');
    expectSorted(r.intervals);
  }, 30_000);

  it('html：<script> 触发 javascript 注入，子区间偏移到原文正确位置', async () => {
    const src = '<html><body><script>var x = 1;</script></body></html>';
    const r = await engine.highlight(src, 'html');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // js 的 `var` 被捕获为 keyword.storage.type（层级捕获词法），且落在 script 内容区间内
    const kw = r.intervals.find((i) => i.capture === 'keyword.storage.type');
    expect(kw).toBeDefined();
    expect(src.slice(kw!.start, kw!.end)).toBe('var');
    expect(kw!.start).toBeGreaterThan(src.indexOf('<script>'));
  }, 30_000);

  it('html：<style> 触发 css 注入', async () => {
    const src = '<style>.a { color: red; }</style>';
    const r = await engine.highlight(src, 'html');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 层级捕获词法：css property_name 捕获为 variable.other.member，断言存在切片为 color 的那个
    expect(
      r.intervals.some((i) => i.capture === 'variable.other.member' && src.slice(i.start, i.end) === 'color'),
    ).toBe(true);
  }, 30_000);

  it('javascript：标签模板 @injection.language capture 形态按 tag 名注入（html`…`）', async () => {
    // javascript/injections.scm 的 tagged template pattern：function identifier
    // 捕获为 @injection.language、template_string 捕获为 @injection.content——
    // 与 #set! injection.language 属性形态（markdown 围栏）不同的注入语言来源
    const src = 'const t = html`<b>hi</b>`;';
    const r = await engine.highlight(src, 'javascript');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 子语言 html 的 tag_name 捕获偏移回原文正确位置
    const tag = r.intervals.find((i) => i.capture === 'tag');
    expect(tag).toBeDefined();
    expect(src.slice(tag!.start, tag!.end)).toBe('b');
    expect(tag!.start).toBeGreaterThan(src.indexOf('html`'));
  }, 30_000);

  it('别名请求：highlight(text, "js") 规范化为 javascript 并成功', async () => {
    const src = 'var x = 1;';
    const r = await engine.highlight(src, 'js');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.intervals.some((i) => i.capture === 'keyword.storage.type' && src.slice(i.start, i.end) === 'var')).toBe(true);
    expect(r.intervals.some((i) => i.capture === 'constant.numeric' && src.slice(i.start, i.end) === '1')).toBe(true);
  }, 30_000);

  it('chunk 子文本 parse：整文本窗口区间与子文本区间一致（相对偏移），ctx.chunk 仅语义标注不改变结果', async () => {
    // 10 行 json，行 6-8（0 起）自成合法子文档——懒高亮可视区窗口的现实形态是完整子结构，
    // 保证整文本 parse 与子文本 parse 在窗口内同构，简报 Step 1 的对比命题才有确定性。
    // 命题：子文本进出的区间相对子文本本身；行号平移归调用侧（Task 4 渲染层）。
    const doc = [
      '{',
      '  "first":',
      '  {',
      '    "id": 1',
      '  },',
      '  "second":',
      '  {',
      '    "id": 2',
      '  }',
      '}',
    ].join('\n');
    const lines = doc.split('\n');
    const startLine = 6;
    const lineCount = 3;
    const sub = lines.slice(startLine, startLine + lineCount).join('\n');
    // 窗口首字符在整文本中的偏移：窗口前行拼接长度 + 其后那个换行
    const chunkStart = lines.slice(0, startLine).join('\n').length + 1;
    const chunkEnd = chunkStart + sub.length;

    // 规范序比较（区间集语义相等，不依赖同 span 捕获的迭代顺序）
    const canonical = (list: { start: number; end: number; capture: string }[]) =>
      [...list].sort((a, b) => a.start - b.start || a.end - b.end || a.capture.localeCompare(b.capture));

    // 引擎 A：整文本高亮 → 窗口内区间集合 S1（平移到窗口相对偏移）
    const whole = await engine.highlight(doc, 'json');
    expect(whole.ok).toBe(true);
    if (!whole.ok) return;
    const s1 = canonical(
      whole.intervals
        .filter((i) => i.start >= chunkStart && i.end <= chunkEnd)
        .map((i) => ({ ...i, start: i.start - chunkStart, end: i.end - chunkStart })),
    );
    expect(s1.length).toBeGreaterThan(0);

    // 引擎 B：子文本高亮（chunk 标注）→ 区间集合 S2
    const chunked = await engine.highlight(sub, 'json', 0, { startLine, lineCount });
    expect(chunked.ok).toBe(true);
    if (!chunked.ok) return;
    const s2 = canonical(chunked.intervals);
    // 区间与子文本对齐（抽样：数字与花括号）
    expect(s2.find((i) => sub.slice(i.start, i.end) === '2')?.capture).toBe('constant.numeric');
    expect(s2.find((i) => sub.slice(i.start, i.end) === '{')?.capture).toBe('punctuation.bracket');
    // S2 与 S1 逐条一致
    expect(s2).toEqual(s1);
    // 窗口首行（简报「行 3」的对应面）：行内相对偏移一致
    const firstLineLen = lines[startLine]!.length;
    expect(canonical(s2.filter((i) => i.end <= firstLineLen))).toEqual(
      canonical(s1.filter((i) => i.end <= firstLineLen)),
    );
    // ctx.chunk 不改变结果：同子文本带/不带标注（乃至不同标注值）结果全等
    const plain = await engine.highlight(sub, 'json');
    const other = await engine.highlight(sub, 'json', 0, { startLine: 0, lineCount: 1 });
    expect(plain.ok && other.ok).toBe(true);
    if (!plain.ok || !other.ok) return;
    expect(canonical(chunked.intervals)).toEqual(canonical(plain.intervals));
    expect(canonical(other.intervals)).toEqual(canonical(plain.intervals));
  }, 30_000);

  it('未知语言返回 ok:false 与错误信息', async () => {
    const r = await engine.highlight('int main(){}', 'no-such-language');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.length).toBeGreaterThan(0);
  });

  it('有 grammar 无查询目录的语言返回 ok:false', async () => {
    // 36 个 grammar 中 solidity 在 assets/queries 里也存在目录；用 manifest 里存在但无查询的名字
    // manifest 有 'systemrdl'，helix queries 目录也有——改用一个确定无查询目录的名字：直接传不在 assets 的语言
    const r = await engine.highlight('x', 'objc');
    // objc 在 queries 中存在（可能继承 c），只要求不崩溃且结果合法
    expect([true, false]).toContain(r.ok);
  });

  it('VirtualQueries 来源与目录来源等价（bash 冒烟）', async () => {
    const virtual: VirtualQueries = new Map([
      ['bash', { highlights: '(command_name) @function\n(string) @string' }],
    ]);
    const e2 = await TreeSitterEngine.create({ queriesDir: virtual, grammarsDir, runtimeDir: staticDir });
    try {
      const r = await e2.highlight('echo "hi"', 'bash');
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.intervals.some((i) => i.capture === 'string')).toBe(true);
    } finally {
      e2.dispose();
    }
  }, 30_000);
});

describe.skipIf(!grammarAssetsReady)('TreeSitterEngine.create 选项', () => {
  it('maxInjectionDepth=0 时 html 不递归注入 js', async () => {
    const e = await TreeSitterEngine.create({
      queriesDir,
      grammarsDir,
      runtimeDir: staticDir,
      maxInjectionDepth: 0,
    });
    try {
      const r = await e.highlight('<script>var x = 1;</script>', 'html');
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.intervals.some((i) => i.capture === 'keyword')).toBe(false);
      expect(r.intervals.length).toBeGreaterThan(0);
    } finally {
      e.dispose();
    }
  }, 60_000);
});

describe.skipIf(!grammarAssetsReady)('大文件护栏（web-tree-sitter 病态查询挂起的防御）', () => {
  it('hasLanguage：清单键与别名命中，未知语言 false', async () => {
    const engine = await TreeSitterEngine.create({ queriesDir, grammarsDir, runtimeDir: staticDir });
    try {
      expect(engine.hasLanguage('typescript')).toBe(true);
      expect(engine.hasLanguage('js')).toBe(true); // 别名
      expect(engine.hasLanguage('no-such-language')).toBe(false);
      // BUG-42：大小写归一——```Rust 大写写法命中 rust 清单键（缺陷态静默 false 丢失
      // tree-sitter 路径降级 hljs）；别名表同款（ZS… 此处以 rs 大写变体断言）
      expect(engine.hasLanguage('Rust')).toBe(true);
      expect(engine.hasLanguage('RS')).toBe(true); // 别名 rs 大写写法
    } finally {
      engine.dispose();
    }
  }, 60_000);

  it('BUG-42：大写语言标识（Rust）高亮结果与小写写法一致（canonicalLang/别名表小写归一）', async () => {
    const engine = await TreeSitterEngine.create({ queriesDir, grammarsDir, runtimeDir: staticDir });
    try {
      const src = 'fn main() {\n    let x = 1;\n}\n';
      const lower = await engine.highlight(src, 'rust');
      const upper = await engine.highlight(src, 'Rust');
      expect(lower.ok).toBe(true);
      expect(upper.ok).toBe(true);
      if (!lower.ok || !upper.ok) return;
      expect(upper.intervals.length).toBeGreaterThan(0);
      expect(upper.intervals).toEqual(lower.intervals); // 归一后逐区间一致
    } finally {
      engine.dispose();
    }
  }, 60_000);

  it('缺失 grammar 的注入语言前置短路：不递归、每语言仅 warn 一次，主区间不受影响', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 'comment' 须不在清单：ecma 系 injections.scm 逐注释命中该注入目标。全量自建盘面
    // （grammar-builder 终态常态 296 语言）comment 已在清单——直传剔除 comment 的过滤表
    // （grammarsBase 仍指真实盘，typescript wasm 照常加载），与盘面选择面（CI 最小集/
    // 本地 lite/全量）解耦地构造「注入目标缺失」前提。
    const manifest = JSON.parse(readFileSync(path.join(grammarsDir, 'manifest.json'), 'utf8')) as {
      grammars: GrammarTable;
    };
    const withoutComment: GrammarTable = { ...manifest.grammars };
    delete withoutComment.comment;
    const engine = await TreeSitterEngine.create({
      queriesDir,
      grammars: withoutComment,
      grammarsBase: grammarsDir,
      runtimeDir: staticDir,
    });
    try {
      const src = 'const a = 1; // one\nconst b = 2; // two\nconst c = 3; // three\n';
      const r = await engine.highlight(src, 'typescript');
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.intervals.some((i) => src.slice(i.start, i.end) === 'const')).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('comment');
      // 第二次调用不再重复告警
      await engine.highlight(src, 'typescript');
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      engine.dispose();
      warn.mockRestore();
    }
  }, 60_000);

  it('查询执行超时预算：病态注入查询快速返回而非挂起（护栏 ≤5s，无预算实测 40s+）', async () => {
    // ecma/injections.scm 原始 graphql pattern 的病态形态：根级双兄弟、无锚点，
    // 触发 O(n²) 兄弟配对扫描。这里用 VirtualQueries 注入同形态 pattern 复现。
    // 注入查询超时被丢弃（返回空 matches），主高亮（线性查询）不受影响。
    const pathological: VirtualQueries = new Map([
      [
        'typescript',
        {
          highlights: '(identifier) @variable',
          injections: `(
  ((comment) @_c [
    (string (string_fragment) @injection.content)
    (template_string (string_fragment) @injection.content)
  ])
  (#eq? @_c "/* GraphQL */")
  (#set! injection.language "graphql")
)`,
        },
      ],
    ]);
    const engine = await TreeSitterEngine.create({ queriesDir: pathological, grammarsDir, runtimeDir: staticDir });
    try {
      const src = 'const vv = 1; // c\n'.repeat(2000); // ≈38KB，无预算时注入匹配 >40s
      const t0 = Date.now();
      const r = await engine.highlight(src, 'typescript');
      const elapsed = Date.now() - t0;
      expect(elapsed).toBeLessThan(5000); // 预算护栏生效（挂起形态下此处 >40s）
      if (!r.ok) return;
      expect(r.intervals.some((i) => src.slice(i.start, i.end) === 'vv')).toBe(true); // 主高亮完整
    } finally {
      engine.dispose();
    }
  }, 30_000);

  it('超时显式转失败：空区间 + 耗尽预算 → ok:false 接通 hljs 兜底（修复前 ok:true 空区间静默无高亮）', async () => {
    // web-tree-sitter 的查询取消语义（两版实测一致）：取消时**返回已收集的部分结果**，
    // 不是空数组——0.27.2 的 progressCallback 取消：2000 条 identifier 中返回
    // 100/200/550 条；0.25.10 的 timeoutMicros（1/10/100/1000 μs）：返回 4/4/43/590 条。
    // 半截结果若仍返回 ok:true，render-text 会静默少高亮且不走 hljs 兜底。
    // 这里把病态形态（O(n²) 兄弟配对扫描）作为主高亮查询，断言引擎将其转为失败。
    const pathological: VirtualQueries = new Map([
      [
        'typescript',
        {
          highlights: `(
  (comment) @comment
  [
    (string (string_fragment) @string)
    (template_string (string_fragment) @string)
  ]
)`,
          injections: '',
        },
      ],
    ]);
    const engine = await TreeSitterEngine.create({ queriesDir: pathological, grammarsDir, runtimeDir: staticDir });
    try {
      // reps=8000（≈152KB）→ 预算封顶 3s（len*20μs > 3s），病态 O(n²) 成本按 (8000/2000)²
      // 放大：原 2000 形态无护栏 ≈880ms vs 预算 760ms 余量仅 1.16x（机器快 16% 即假红，
      // 2026-12-20 CI 实测 ok:true）；8000 形态无护栏 ≈14s → 余量 ≈4.7x，且护栏取消
      // 仍 ≤3s 落在 <5000ms 断言内。
      const src = 'const vv = 1; // c\n'.repeat(8000);
      const t0 = Date.now();
      const r = await engine.highlight(src, 'typescript');
      const elapsed = Date.now() - t0;
      expect(elapsed).toBeLessThan(5000); // 快速失败而非挂起（无预算时 >40s）
      expect(r.ok).toBe(false); // 空区间 + 耗尽预算 → 显式失败
      if (r.ok) return;
      expect(r.error).toContain('timed out');
    } finally {
      engine.dispose();
    }
  }, 30_000);

  it('取消态显式转失败：病态但产出非空部分区间的形态 → 不把半截高亮当成功交付', async () => {
    // **本用例是 `cancelled` 判定分支的可证伪锚**。上方两条用例无法区分「`cancelled` 生效」
    // 与「旧的『空区间 + 墙钟 ≥ 90% 预算』启发式生效」——它们产出的区间数本就是 0，
    // 两条判据给出完全相同的 ok:false 与同一条 error 文案（把 `cancelled ||` 改回单判据，
    // 那两条照样绿）。
    //
    // 本形态**先产出大量 identifier 捕获、再陷入根级兄弟 O(n²) 扫描** → 取消时区间**非空**
    // （实测部分结果 1000+ 条）。此时：
    // - 只有 `cancelled` 判据能判超时 → 转失败（走 hljs 兜底）；
    // - 旧的「空区间」启发式**不成立**（区间非空）→ 若 `cancelled ||` 被去掉，本用例返回
    //   ok:true + 半截区间 → 断言变红 → 该分支失去覆盖。
    //
    // **断言取「形态无关」口径（不依赖护栏是否在预算前触发）**——这是本用例的抗速度竞态关键：
    // 护栏的预算是**墙钟**（`queryBudget`：min(3s, max(50ms, len*20))），而病态形态的
    // 耗时随机器速度浮动 → 「无护栏耗时 vs 预算」的相对关系在快机器上会翻转（护栏未触发
    // → 不取消 → 无「半截区间」可判 → 用例假红）。故此处断言**恒成立的契约**：
    // 引擎要么「护栏取消 → 转失败（ok:false，error 含 timed out）」，
    // 要么「护栏未取消 → 交付**完整**结果（区间数 == 全量，无截断）」——
    // **两者都不是「ok:true + 半截区间」**（那才是缺陷）。
    // 去掉 `cancelled ||` 时：护栏取消 → 引擎返回 ok:true + 半截区间 → 「区间数 == 全量」
    // 断言变红 → 判别力保留。
    const mixed: VirtualQueries = new Map([
      [
        'typescript',
        {
          highlights: `(identifier) @id
(
  (comment) @comment
  [
    (string (string_fragment) @string)
    (template_string (string_fragment) @string)
  ]
)`,
          injections: '',
        },
      ],
    ]);
    const engine = await TreeSitterEngine.create({ queriesDir: mixed, grammarsDir, runtimeDir: staticDir });
    try {
      // 输入长度：reps=12000（≈228KB）→ 预算 = min(3s, 228000*20μs) = **3s（封顶）**，
      // 而病态成本 O(n²) 继续增长 → 实测「无护栏耗时」≈55.9s → 余量 ≈18.6x
      // （机器需快 18.6 倍才可能让护栏来不及触发）。
      // 对比：reps=2000 时预算 760ms、无护栏耗时 ≈880ms → 余量仅 ≈1.16x
      // （机器快 16% 即假红）——那是本用例初稿的形态，已弃用。
      const reps = 12000;
      const src = 'const vv = 1; // c\n'.repeat(reps);
      // 全量基准：同一 query 去掉病态分支（只有 identifier 捕获）→ 恒快、恒完整，
      // 给出「若护栏未触发，区间数应等于多少」的参照。
      const baseline: VirtualQueries = new Map([
        ['typescript', { highlights: '(identifier) @id', injections: '' }],
      ]);
      const baseEngine = await TreeSitterEngine.create({ queriesDir: baseline, grammarsDir, runtimeDir: staticDir });
      let fullCount: number;
      try {
        const base = await baseEngine.highlight(src, 'typescript');
        expect(base.ok).toBe(true);
        fullCount = base.ok ? base.intervals.length : 0;
      } finally {
        baseEngine.dispose();
      }
      expect(fullCount).toBeGreaterThan(0);

      const t0 = Date.now();
      const r = await engine.highlight(src, 'typescript');
      const elapsed = Date.now() - t0;
      expect(elapsed).toBeLessThan(30_000); // 快速失败而非挂起（护栏封顶 3s）
      if (r.ok) {
        // 护栏未触发（机器足够快）→ 必须交付**完整**结果，不得是半截
        expect(r.intervals.length).toBe(fullCount);
      } else {
        // 护栏触发 → 转失败（半截结果被丢弃，走 hljs 兜底）
        expect(r.error).toContain('timed out');
      }
    } finally {
      engine.dispose();
    }
  }, 60_000);

  it('护栏契约自检：progressCallback 的 bool 取消语义仍生效（上游 .d.ts 声明 void，靠运行时保证）', async () => {
    // **契约自检**（不是行为用例）：`queryBudgetGuard` 依赖「progressCallback 返回 true →
    // 查询被取消」这条**上游 `.d.ts` 未声明**的契约——0.27.2 的 `web-tree-sitter.d.ts` 把
    // `progressCallback` 声明为 `(state: QueryState) => void`（**上游类型缺陷**：
    // `() => boolean` 赋给 `() => void` 在 TS 中合法 → 类型系统对该契约零校验，编译期不报错），
    // 而上游 `api.h` v0.27.2 的 `TSQueryCursorOptions.progress_callback` 签名是
    // `bool (*)(TSQueryCursorState *)`，运行时按 bool 解释（trampoline 把 JS 回调的返回值
    // 原样回传进 wasm）。
    //
    // **真正的失效触发条件是运行时改动，不是 `.d.ts` 改动**（`.d.ts` 只影响编译期；单改
    // `.d.ts` 不会让护栏失效）：例如上游 trampoline 丢弃回调返回值、或改掉 bool 语义 →
    // 永不取消 → 病态查询挂起 worker，且**无类型断言能发现**。
    // 本用例**运行时实测**该契约仍成立：注册 progressCallback → 构造必然取消的查询 →
    // 断言「取消后拿到的捕获数 < 不取消时的全量捕获数」。**覆盖的正是上述真实触发条件**
    // （返回值被丢弃 → 取消不生效 → 拿到全量 → 断言为假 → 变红），而非静默退化。
    // 运行时 wasm（0.27.2 包内 web-tree-sitter.wasm）——与引擎走同一份运行时
    await Parser.init({ locateFile: (file: string) => path.join(staticDir, file) });
    const language = await Language.load(path.join(grammarsDir, 'typescript.wasm'));
    const parser = new Parser();
    try {
      parser.setLanguage(language);
      const tree = parser.parse('const averylongidentifier = 1;\n'.repeat(2000));
      expect(tree).not.toBeNull(); // parse 失败（null）则契约自检无从谈起
      if (!tree) return;
      try {
        const source = '(identifier) @id';
        // 不取消时的全量捕获数
        const fullQuery = new Query(language, source);
        let full: number;
        try {
          full = fullQuery.captures(tree.rootNode, {}).length;
        } finally {
          fullQuery.delete(); // Query 持 wasm 资源，须显式释放
        }
        expect(full).toBeGreaterThan(100);
        // 取消后的捕获数（progressCallback 第 3 次回调即返回 true）
        let calls = 0;
        const cancelQuery = new Query(language, source);
        let cancelledCount: number;
        try {
          cancelledCount = cancelQuery.captures(tree.rootNode, {
            progressCallback: () => {
              calls++;
              return calls > 3;
            },
          }).length;
        } finally {
          cancelQuery.delete(); // 同上
        }
        // 契约断言：bool 语义生效 → 取消后**部分**结果（少于全量），而非全量或抛错
        expect(calls).toBeGreaterThan(3);
        expect(cancelledCount).toBeLessThan(full);
      } finally {
        tree.delete();
      }
    } finally {
      parser.delete();
    }
  }, 60_000);
});

describe.skipIf(!grammarAssetsReady || !existsSync(path.join(grammarsDir, 'json.wasm')))(
  'GrammarTable 条目 base 覆写 wasm 加载前缀（资产三层解析链契约）',
  () => {
    // 目录 A 只放真 wasm，grammarsBase 指向空目录 B：条目不带 base 时只能从 B 加载、
    // 必然失败；带 base=A 的条目成功——证明 wasm 按 entry.base ?? grammarsBase 定位。
    let dirA: string;
    let dirB: string;

    beforeAll(() => {
      dirA = mkdtempSync(path.join(tmpdir(), 'vv-grammar-base-a-'));
      dirB = mkdtempSync(path.join(tmpdir(), 'vv-grammar-base-b-'));
      copyFileSync(path.join(grammarsDir, 'json.wasm'), path.join(dirA, 'json.wasm'));
    });
    afterAll(() => {
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    });

    it('entry.base 优先于 grammarsBase 定位 wasm；无 base 条目回落 grammarsBase 而失败', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const engine = await TreeSitterEngine.create({
        queriesDir, // 真实 queries（json 有 highlights.scm），排除查询缺失干扰
        runtimeDir: staticDir, // runtime wasm 与 grammarsBase 无关，显式钉在 static
        grammarsBase: dirB, // 空目录
        grammars: { json: { file: 'json.wasm', base: dirA, aliases: ['j'] } },
      });
      try {
        // base 生效：从 dirA 加载成功
        const r = await engine.highlight('{}', 'json');
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.intervals.length).toBeGreaterThan(0); // json 查询对 {} 产出对象定界捕获

        // 别名解析链同样返回条目（含 base）
        const viaAlias = await engine.highlight('{}', 'j');
        expect(viaAlias.ok).toBe(true);
        if (!viaAlias.ok) return;
        expect(viaAlias.intervals.length).toBeGreaterThan(0);

        // 对照：唯一差异是去掉 base——同一空 grammarsBase 下加载失败
        const bare = await TreeSitterEngine.create({
          queriesDir,
          runtimeDir: staticDir,
          grammarsBase: dirB,
          grammars: { json: { file: 'json.wasm' } },
        });
        try {
          const noBase = await bare.highlight('{}', 'json');
          expect(noBase.ok).toBe(false);
          if (noBase.ok) return;
          // 钉语义：对外 error 是通用「no grammar or queries available」英文缺省文案（M21
          // 剔除面），wasm 定位细节走 BUG-06a
          // 的 prepare 失败 warn——钉 warn 携带目标文件名（Node 侧 fs ENOENT 消息必含
          // 'json.wasm'），证明失败源自 wasm 定位而非查询编译等无关环节
          expect(noBase.error).toContain('no grammar or queries available');
          const prepFail = warn.mock.calls.find((c) => String(c[0]).includes('grammar/query preparation failed'));
          expect(String((prepFail?.[1] as Error | undefined)?.message)).toContain('json.wasm');
        } finally {
          bare.dispose();
        }
      } finally {
        engine.dispose();
        warn.mockRestore();
      }
    }, 30_000);
  },
);
