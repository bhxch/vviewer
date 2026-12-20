import { describe, expect, it } from 'vitest';
import {
  matchIconTheme,
  normalizeIconTheme,
  validateVscodeIconTheme,
  VSCODE_LANG_EXT,
  type NormalizedIconTheme,
} from '../src/vscodeIcon';

/** 校验通过则返回归一化主题，否则炸出 reason（仿 vscode.test.ts 的 r.ok 收窄，集中一处）。 */
function ok(r: ReturnType<typeof validateVscodeIconTheme>): NormalizedIconTheme {
  if (!r.ok) throw new Error(`期望通过校验: ${r.reason}`);
  return r.theme;
}

/** 字形占位：fontCharacter 用私用区真实单字符（\u{e0xx} 各不相同便于断言来源层）。 */
const c = (n: number) => String.fromCodePoint(0xe000 + n);

describe('validateVscodeIconTheme', () => {
  it('① 完整主题：validate ok 且五表/回退键/开关/fonts 归一化正确', () => {
    const t = ok(
      validateVscodeIconTheme({
        name: 'Test Icons',
        iconDefinitions: {
          _file: { fontCharacter: c(1), fontColor: '#a074c4' },
          _folder: { fontCharacter: c(2) },
          _folder_open: { fontCharacter: c(3) },
          _ts: { fontCharacter: c(4), fontColor: '#519aba', fontSize: '16px', fontId: 'testfont' },
          _js: { fontCharacter: c(5) },
          _pn: { fontCharacter: c(6) },
          _src: { fontCharacter: c(7) },
        },
        fonts: [{ id: 'testfont', src: './fonts/test.woff2', format: 'woff2' }],
        fileExtensions: { ts: '_ts', js: '_js' },
        fileNames: { 'package.json': '_pn' },
        languageIds: { typescript: '_ts' },
        folderNames: { src: '_src' },
        folderNamesExpanded: { src: '_src' },
        hidesExplorerArrows: true,
      }),
    );
    expect(t.name).toBe('Test Icons');
    expect(t.fileExtensions.get('ts')).toEqual({ char: c(4), color: '#519aba', fontSize: '16px', fontId: 'testfont' });
    expect(t.fileExtensions.get('js')?.char).toBe(c(5));
    expect(t.fileNames.get('package.json')?.char).toBe(c(6));
    expect(t.languageIds.get('typescript')?.char).toBe(c(4));
    expect(t.folderNames.get('src')?.char).toBe(c(7));
    expect(t.folderNamesExpanded.get('src')?.char).toBe(c(7));
    expect(t._file).toEqual({ char: c(1), color: '#a074c4' });
    expect(t._folder?.char).toBe(c(2));
    expect(t._folder_open?.char).toBe(c(3));
    expect(t.hidesExplorerArrows).toBe(true);
    // src 单字符串形态归一化为数组
    expect(t.fonts).toEqual([{ id: 'testfont', src: ['./fonts/test.woff2'], format: 'woff2' }]);
    expect(t.fontsById.get('testfont')).toEqual({ src: ['./fonts/test.woff2'], format: 'woff2' });
  });

  it('② 缺 iconDefinitions / 形状垃圾 / 定义全坏 → 拒', () => {
    expect(validateVscodeIconTheme({ name: 'x', fonts: [] }).ok).toBe(false);
    expect(validateVscodeIconTheme(null).ok).toBe(false);
    expect(validateVscodeIconTheme('icons').ok).toBe(false);
    expect(validateVscodeIconTheme([]).ok).toBe(false);
    expect(validateVscodeIconTheme(42).ok).toBe(false);
    // 定义存在但逐条被剔（非单字符）→ 过滤后全空才拒（容错口径）
    expect(validateVscodeIconTheme({ iconDefinitions: { bad: { fontCharacter: 'ab' } } }).ok).toBe(false);
  });

  it('②′ 校验 reason 码化（L1 族⑥）：拒绝分支 reason = highlight.icon-theme-* 码', () => {
    expect(validateVscodeIconTheme(null)).toEqual({ ok: false, reason: 'highlight.icon-theme-not-object' });
    expect(
      validateVscodeIconTheme({ iconDefinitions: { bad: { fontCharacter: 'ab' } } })
    ).toEqual({ ok: false, reason: 'highlight.icon-theme-definitions-empty' });
  });

  it('③ fontColor 非法色值剔该定义（COLOR_VALUE_RE 同口径），合法定义保留', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          good: { fontCharacter: c(1), fontColor: '#519aba' },
          badStr: { fontCharacter: c(2), fontColor: 'red;}' }, // 含 ;} 的注入值 → 整条剔
          badNum: { fontCharacter: c(3), fontColor: 42 }, // 数字 → 整条剔
          badUrl: { fontCharacter: c(4), fontColor: 'url(https://evil)' }, // 非 hex/rgb 形态 → 整条剔
        },
        fileExtensions: { a: 'good', b: 'badStr', cc: 'badNum', d: 'badUrl' },
      }),
    );
    expect([...t.fileExtensions.keys()]).toEqual(['a']);
    expect(t.fileExtensions.get('a')?.color).toBe('#519aba');
  });

  it('④ fontCharacter 非单字符拒该定义；码点安全（emoji 代理对算单字符）；CSS 转义解码；非法码点拒', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          good: { fontCharacter: c(1) },
          emoji: { fontCharacter: '😀' }, // U+1F600 代理对 → [...str].length === 1 → 合法
          cssEscape: { fontCharacter: '\\E003' }, // 官方主题转义文本形态 → 解码 U+E003 → 合法
          multi: { fontCharacter: 'ab' }, // 两字符 → 剔
          empty: { fontCharacter: '' }, // 空 → 剔
          num: { fontCharacter: 42 }, // 非 string → 剔
          quote: { fontCharacter: '"' }, // content:"…" 串内可截断 CSS → 注入兜底剔
          backslash: { fontCharacter: '\\' }, // 同上
          ctrl: { fontCharacter: '\n' }, // 控制符 → 剔
          overflow: { fontCharacter: '\\110000' }, // 码点 > U+10FFFF → 非法 → 剔
          surrogate: { fontCharacter: '\\D800' }, // 码点落代理区 → 非法 → 剔
        },
        fileExtensions: {
          good: 'good',
          emoji: 'emoji',
          cssEscape: 'cssEscape',
          multi: 'multi',
          empty: 'empty',
          num: 'num',
          quote: 'quote',
          backslash: 'backslash',
          ctrl: 'ctrl',
          overflow: 'overflow',
          surrogate: 'surrogate',
        },
      }),
    );
    expect([...t.fileExtensions.keys()].sort()).toEqual(['cssescape', 'emoji', 'good']); // 表键已 lowercase
    expect(t.fileExtensions.get('cssescape')?.char).toBe('\u{E003}'); // 解码为真实字符存储
  });

  it('④b CSS 转义解码：小写 hex/1 位 hex 命中，非法码点（超界/代理区）拒', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          lower: { fontCharacter: '\\e0ab' }, // 小写 hex → U+E0AB
          oneDigit: { fontCharacter: '\\A' }, // 1 位 → U+000A 换行 → 解码后控制符 → 注入兜底拒
          sixDigit: { fontCharacter: '\\10FFFF' }, // 上界本身合法
          over: { fontCharacter: '\\110000' }, // 超界拒
          surrogate: { fontCharacter: '\\DFFF' }, // 代理区拒
        },
        fileExtensions: {
          lower: 'lower',
          oneDigit: 'oneDigit',
          sixDigit: 'sixDigit',
          over: 'over',
          surrogate: 'surrogate',
        },
      }),
    );
    expect(t.fileExtensions.get('lower')?.char).toBe('\u{E0AB}');
    expect(t.fileExtensions.get('sixdigit')?.char).toBe('\u{10FFFF}'); // 表键 lowercase
    expect([...t.fileExtensions.keys()].sort()).toEqual(['lower', 'sixdigit']); // oneDigit/over/surrogate 剔
    // CSS 规范的尾随空白终结形态（"\E003 "）同样解码，空格被吃
    const trail = ok(
      validateVscodeIconTheme({
        iconDefinitions: { t: { fontCharacter: '\\E003 ' } },
        fileExtensions: { t: 't' },
      }),
    );
    expect(trail.fileExtensions.get('t')?.char).toBe('\u{E003}');
  });

  it('⑤ fonts.src 绝对路径/协议前缀拒：逐 src 过滤、全坏剔字体、fontId 悬空连带剔定义', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          a: { fontCharacter: c(1), fontId: 'keep' },
          b: { fontCharacter: c(2), fontId: 'drop' }, // drop 字体全 src 坏 → 悬空 → 连带剔
          d: { fontCharacter: c(3), fontId: 'ghost' }, // 引用从未存在的字体 → 悬空 → 剔
          e: { fontCharacter: c(4) }, // 无 fontId 不受影响
        },
        fonts: [
          { id: 'drop', src: 'http://evil.com/x.woff2' }, // 协议前缀 → 字体剔
          { id: 'data', src: 'data:font/woff2;base64,AAA' }, // data: → 字体剔
          { id: 'keep', src: ['/abs/x.woff', './fonts/ok.woff2'] }, // 混合：剔 /abs 留相对
          { id: 'bad id";x', src: './ok.woff' }, // id 含注入字符（进 font-family）→ 字体剔
          { id: 'fmt', src: './f.woff2', format: 'woff2"};evil' }, // format 注入 → format 剔、字体留
        ],
        fileExtensions: { a: 'a', b: 'b', d: 'd', e: 'e' },
      }),
    );
    expect(t.fonts).toEqual([
      { id: 'keep', src: ['./fonts/ok.woff2'] },
      { id: 'fmt', src: ['./f.woff2'] },
    ]);
    expect([...t.fileExtensions.keys()].sort()).toEqual(['a', 'e']);
  });

  it('⑤b 双字体主题：glyph.fontId 随命中定义透出，fontsById 按字体 id 索引元数据', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          a: { fontCharacter: c(1), fontId: 'f1' },
          b: { fontCharacter: c(2), fontId: 'f2' },
        },
        fonts: [
          { id: 'f1', src: './fonts/one.woff2', format: 'woff2' },
          { id: 'f2', src: ['./fonts/two.woff'], weight: 'bold' },
        ],
        fileExtensions: { a: 'a', b: 'b' },
      }),
    );
    expect(t.fontsById.get('f1')).toEqual({ src: ['./fonts/one.woff2'], format: 'woff2' });
    expect(t.fontsById.get('f2')).toEqual({ src: ['./fonts/two.woff'], weight: 'bold' });
    expect(t.fontsById.size).toBe(2);
    const hitA = matchIconTheme(t, { kind: 'file', name: 'x.a' });
    const hitB = matchIconTheme(t, { kind: 'file', name: 'y.b' });
    expect(hitA).toMatchObject({ char: c(1), fontId: 'f1' }); // per-definition font-family 依据
    expect(hitB).toMatchObject({ char: c(2), fontId: 'f2' });
  });

  it('⑤c src 注入面负向闸：引号/分号/括号/花括号/反斜杠/空白/尖括号等字符 → 该 src 拒', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          ok: { fontCharacter: c(1), fontId: 'ok' },
          m: { fontCharacter: c(2), fontId: 'evil' }, // evil 字体仅剩坏 src → 悬空 → 连带剔
        },
        fonts: [
          { id: 'ok', src: 'fonts/ok.woff2' },
          { id: 'evil', src: ['f";x.woff', 'f(x).woff', 'f{x}.woff', 'a b.woff', 'f\\x.woff', 'f<x>.woff'] },
        ],
        fileExtensions: { ok: 'ok', m: 'm' },
      }),
    );
    expect(t.fonts).toEqual([{ id: 'ok', src: ['fonts/ok.woff2'] }]);
    expect([...t.fileExtensions.keys()]).toEqual(['ok']);
  });

  it('⑤d fonts.src 对象形态（VSCode 官方 [{ path, format }]）：路径归一为字符串数组、format 上提、fontId 保留', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: { _ts: { fontCharacter: c(1), fontId: 'fi' } },
        fonts: [{ id: 'fi', src: [{ path: './file-icons.woff2', format: 'woff2' }] }],
        fileExtensions: { ts: '_ts' },
      }),
    );
    expect(t.fonts).toEqual([{ id: 'fi', src: ['./file-icons.woff2'], format: 'woff2' }]);
    expect(t.fontsById.get('fi')).toEqual({ src: ['./file-icons.woff2'], format: 'woff2' });
    expect(t.fileExtensions.get('ts')).toEqual({ char: c(1), fontId: 'fi' });
  });

  it('⑤e fonts.src 混合形态：字符串与对象并存两路径均保留；顶层 format 优先于对象 format，非法对象 format 不用', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: { a: { fontCharacter: c(1), fontId: 'mix' }, b: { fontCharacter: c(2), fontId: 'badfmt' } },
        fonts: [
          { id: 'mix', src: ['./a.woff', { path: './b.woff2', format: 'woff2' }] },
          { id: 'top', src: { path: './c.woff2', format: 'woff2' }, format: 'woff' },
          { id: 'badfmt', src: [{ path: './d.woff2', format: 'woff2"};evil' }] },
        ],
        fileExtensions: { a: 'a', b: 'b' },
      }),
    );
    expect(t.fonts).toEqual([
      { id: 'mix', src: ['./a.woff', './b.woff2'], format: 'woff2' },
      { id: 'top', src: ['./c.woff2'], format: 'woff' },
      { id: 'badfmt', src: ['./d.woff2'] },
    ]);
  });

  it('⑤f fonts.src 对象坏 path 剔除（绝对路径/协议/缺 path）：该 src 剔且全坏剔字体、fontId 悬空连带剔定义', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          good: { fontCharacter: c(1), fontId: 'good' },
          ghost: { fontCharacter: c(2), fontId: 'allbad' },
        },
        fonts: [
          {
            id: 'good',
            src: [{ path: '/abs.woff' }, { path: 'https://x/y.woff' }, { format: 'woff2' }, { path: './ok.woff2', format: 'woff2' }],
          },
          { id: 'allbad', src: [{ path: '/abs.woff' }, { path: 'https://x/y.woff' }, { format: 'woff2' }] },
        ],
        fileExtensions: { good: 'good', ghost: 'ghost' },
      }),
    );
    expect(t.fonts).toEqual([{ id: 'good', src: ['./ok.woff2'], format: 'woff2' }]);
    expect([...t.fileExtensions.keys()]).toEqual(['good']);
  });
});

describe('matchIconTheme', () => {
  it('⑥ 优先级 fileNames > fileExtensions > languageIds（反向表）> _file', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          byName: { fontCharacter: c(1) },
          byExt: { fontCharacter: c(2) },
          byLang: { fontCharacter: c(3) },
          _file: { fontCharacter: c(4) },
        },
        fileNames: { 'a.ts': 'byName' },
        fileExtensions: { ts: 'byExt' },
        languageIds: { javascript: 'byLang' }, // 注意：'ts' 已被 fileExtensions 占位，语言层用 js 证位次
      }),
    );
    expect(matchIconTheme(t, { kind: 'file', name: 'a.ts' })?.char).toBe(c(1)); // 精确名最先
    expect(matchIconTheme(t, { kind: 'file', name: 'b.ts' })?.char).toBe(c(2)); // 后缀次之
    expect(matchIconTheme(t, { kind: 'file', name: 'c.js' })?.char).toBe(c(3)); // 反向表 javascript
    expect(matchIconTheme(t, { kind: 'file', name: 'zzz' })?.char).toBe(c(4)); // 无后缀 → _file 回退
  });

  it('⑦ 多级后缀 .d.ts 全后缀尝试且最长优先', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          dts: { fontCharacter: c(1) },
          ts: { fontCharacter: c(2) },
          _file: { fontCharacter: c(3) },
        },
        fileExtensions: { 'd.ts': 'dts', ts: 'ts' },
      }),
    );
    expect(matchIconTheme(t, { kind: 'file', name: 'foo.d.ts' })?.char).toBe(c(1)); // 'd.ts' 先于 'ts'
    expect(matchIconTheme(t, { kind: 'file', name: 'bar.ts' })?.char).toBe(c(2));
    expect(matchIconTheme(t, { kind: 'file', name: 'x.spec.ts' })?.char).toBe(c(2)); // 'spec.ts' miss → 'ts'
    expect(matchIconTheme(t, { kind: 'file', name: 'lib.d.tsx' })?.char).toBe(c(3)); // 全 miss → _file
  });

  it('⑧ folder/folderExpanded 各自命中，未命中回退 _folder/_folder_open（大小写不敏感）', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          srcDir: { fontCharacter: c(1) },
          srcDirOpen: { fontCharacter: c(2) },
          _folder: { fontCharacter: c(3) },
          _folder_open: { fontCharacter: c(4) },
        },
        folderNames: { src: 'srcDir' },
        folderNamesExpanded: { src: 'srcDirOpen' },
      }),
    );
    expect(matchIconTheme(t, { kind: 'folder', name: 'src' })?.char).toBe(c(1));
    expect(matchIconTheme(t, { kind: 'folderExpanded', name: 'src' })?.char).toBe(c(2));
    expect(matchIconTheme(t, { kind: 'folder', name: 'other' })?.char).toBe(c(3));
    expect(matchIconTheme(t, { kind: 'folderExpanded', name: 'other' })?.char).toBe(c(4));
    expect(matchIconTheme(t, { kind: 'folder', name: 'SRC' })?.char).toBe(c(1)); // 查表大小写不敏感
  });

  it('⑧b 简装主题展开态跨向回退：folderNamesExpanded 缺 → folderNames → _folder（对齐 VSCode）', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          srcDir: { fontCharacter: c(1) },
          _folder: { fontCharacter: c(2) },
        },
        folderNames: { src: 'srcDir' },
      }),
    );
    expect(matchIconTheme(t, { kind: 'folder', name: 'src' })?.char).toBe(c(1));
    expect(matchIconTheme(t, { kind: 'folderExpanded', name: 'src' })?.char).toBe(c(1)); // expanded miss → folderNames
    expect(matchIconTheme(t, { kind: 'folderExpanded', name: 'other' })?.char).toBe(c(2)); // → _folder_open miss → _folder
  });

  it('③b 主题侧大写键 lowercase 存储（对齐 VSCode），查询侧命中', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          ts: { fontCharacter: c(1) },
          dir: { fontCharacter: c(2) },
        },
        fileExtensions: { TS: 'ts' },
        folderNames: { SRC: 'dir' },
      }),
    );
    expect(t.fileExtensions.get('ts')?.char).toBe(c(1)); // 键已小写
    expect(t.fileExtensions.has('TS')).toBe(false);
    expect(t.folderNames.get('src')?.char).toBe(c(2));
    expect(matchIconTheme(t, { kind: 'file', name: 'a.ts' })?.char).toBe(c(1));
    expect(matchIconTheme(t, { kind: 'folder', name: 'src' })?.char).toBe(c(2));
  });

  it('⑨ languageIds 反向表命中；表外扩展/表外语言静默跳过', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          py: { fontCharacter: c(1) },
          ts: { fontCharacter: c(2) },
          _file: { fontCharacter: c(3) },
        },
        languageIds: { python: 'py', typescript: 'ts', cobol: 'py' }, // cobol 不在反向表
      }),
    );
    expect(matchIconTheme(t, { kind: 'file', name: 'main.py' })?.char).toBe(c(1)); // py→python 命中
    expect(matchIconTheme(t, { kind: 'file', name: 'app.ts' })?.char).toBe(c(2)); // ts→typescript 命中
    expect(matchIconTheme(t, { kind: 'file', name: 'x.mjs' })?.char).toBe(c(3)); // mjs→javascript 未配 → 静默落 _file
    expect(matchIconTheme(t, { kind: 'file', name: 'main.qq' })?.char).toBe(c(3)); // 反向表外扩展：静默
    expect(matchIconTheme(t, { kind: 'file', name: 'a.cbl' })?.char).toBe(c(3)); // 主题配了 cobol 但表无 cbl：静默
  });

  it('⑩ 无 _file 且无任何命中 → null（hidesExplorerArrows 缺省 false）', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: { other: { fontCharacter: c(1) } },
        fileExtensions: { x: 'other' },
      }),
    );
    expect(matchIconTheme(t, { kind: 'file', name: 'nope.zzz' })).toBeNull();
    expect(matchIconTheme(t, { kind: 'file', name: 'nope' })).toBeNull();
    expect(matchIconTheme(t, { kind: 'folder', name: 'nope' })).toBeNull();
    expect(matchIconTheme(t, { kind: 'folderExpanded', name: 'nope' })).toBeNull();
    expect(t.hidesExplorerArrows).toBe(false);
  });

  it('查表大小写不敏感：fileNames/fileExtensions 查前 lowercase（对齐 VSCode）', () => {
    const t = ok(
      validateVscodeIconTheme({
        iconDefinitions: {
          mk: { fontCharacter: c(1) },
          ts: { fontCharacter: c(2) },
        },
        fileNames: { makefile: 'mk' },
        fileExtensions: { ts: 'ts' },
      }),
    );
    expect(matchIconTheme(t, { kind: 'file', name: 'Makefile' })?.char).toBe(c(1));
    expect(matchIconTheme(t, { kind: 'file', name: 'MAKEFILE' })?.char).toBe(c(1));
    expect(matchIconTheme(t, { kind: 'file', name: 'A.TS' })?.char).toBe(c(2));
  });
});

describe('normalizeIconTheme（IndexedDB 记录端重建入口）', () => {
  it('垃圾输入不炸：返回空主题（容错，不抛）', () => {
    const t = normalizeIconTheme('垃圾');
    expect(t.name).toBe('');
    expect(t.fileNames.size).toBe(0);
    expect(t.fileExtensions.size).toBe(0);
    expect(t.languageIds.size).toBe(0);
    expect(t.folderNames.size).toBe(0);
    expect(t.folderNamesExpanded.size).toBe(0);
    expect(t._file).toBeUndefined();
    expect(t._folder).toBeUndefined();
    expect(t._folder_open).toBeUndefined();
    expect(t.hidesExplorerArrows).toBe(false);
    expect(t.fonts).toEqual([]);
    expect(t.fontsById.size).toBe(0);
  });
  it('hidesExplorerArrows 非 true 一律归 false；与 validate 产形一致', () => {
    const raw = {
      name: 'x',
      hidesExplorerArrows: 'yes',
      iconDefinitions: { _file: { fontCharacter: c(1) } },
    };
    expect(normalizeIconTheme(raw).hidesExplorerArrows).toBe(false);
    expect(normalizeIconTheme({ ...raw, hidesExplorerArrows: true }).hidesExplorerArrows).toBe(true);
  });
});

describe('VSCODE_LANG_EXT（vendored 反向表锚点）', () => {
  it('typescript 不含 tsx（归 typescriptreact）；javascript 含 jsx/mjs/cjs', () => {
    expect(VSCODE_LANG_EXT['typescript']).toEqual(['.ts', '.mts', '.cts']);
    expect(VSCODE_LANG_EXT['typescriptreact']).toEqual(['.tsx']);
    expect(VSCODE_LANG_EXT['javascript']).toEqual(['.js', '.es6', '.jsx', '.mjs', '.cjs']);
    expect(VSCODE_LANG_EXT['javascriptreact']).toEqual(['.jsx']);
    expect(VSCODE_LANG_EXT['python']).toContain('.py');
    expect(VSCODE_LANG_EXT['shellscript']).toContain('.sh');
  });
  it('表自洽：≥40 个主流 id，值非空且元素均以 . 开头', () => {
    const entries = Object.entries(VSCODE_LANG_EXT);
    expect(entries.length).toBeGreaterThanOrEqual(40);
    for (const [id, exts] of entries) {
      expect(id.trim().length, `语言 id ${id} 非空`).toBeGreaterThan(0);
      expect(exts.length, `${id} 扩展非空`).toBeGreaterThan(0);
      for (const ext of exts) expect(ext.startsWith('.'), `${id}: ${ext} 以点开头`).toBe(true);
    }
  });
});

// ── vendor Seti 资产（assets/vscode-icons/seti/，Task 4 Step 1）──
// 「预置 Seti 校验必须过 validateVscodeIconTheme（vendor 件入库前 JSONC 规范化）
// ——单测直接 import vendor JSON 断言 ok」（plan Review Focus）。

import seti from '../assets/vscode-icons/seti/seti-icon-theme.json';

describe('vendored Seti（vscode 1.141.0 theme-seti）', () => {
  it('validateVscodeIconTheme 直接 ok；字体 src 字符串形态且 format 上提', () => {
    const r = validateVscodeIconTheme(seti);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.theme.fonts).toHaveLength(1);
    const font = r.theme.fonts[0]!;
    expect(font.id).toBe('seti');
    expect(font.src).toEqual(['./seti.woff']);
    expect(font.format).toBe('woff');
    expect(r.theme.fileExtensions.size).toBe(238);
    expect(r.theme.fileNames.size).toBe(101);
    expect(r.theme.languageIds.size).toBe(83);
    expect(r.theme._file).toBeDefined(); // 顶层 file 关联 → _file 别名（vendor 修改③）
    expect(r.theme.hidesExplorerArrows).toBe(false); // 上游无此键（README 备注）
  });

  it('匹配向量：常见扩展命中、无匹配回退 _file、目录无图标（纯 caret 语义）', () => {
    const t = normalizeIconTheme(seti);
    expect(matchIconTheme(t, { kind: 'file', name: 'app.js' })).not.toBeNull();
    expect(matchIconTheme(t, { kind: 'file', name: 'main.ts' })).not.toBeNull();
    expect(matchIconTheme(t, { kind: 'file', name: 'README.md' })).not.toBeNull();
    // 回退链终点：未知扩展 → _file（顶层 file 关联的别名定义）
    const unknown = matchIconTheme(t, { kind: 'file', name: 'no-match.xyz' });
    expect(unknown).not.toBeNull();
    expect(unknown).toEqual(t._file);
    // 上游无 folder 关联：目录不产图标（caret 规则落「维持现状」分支）
    expect(matchIconTheme(t, { kind: 'folder', name: 'src' })).toBeNull();
    expect(matchIconTheme(t, { kind: 'folderExpanded', name: 'src' })).toBeNull();
  });
});
