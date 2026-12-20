// apps/web/src/lib/vsixImport.test.ts — 主题库存储 + JSON/VSIX 导入解析单测。
// zip 构造用真实 jszip（devDependency，与 render-archive 的 ^3.10.1 对齐）；
// IndexedDB 用 fake-indexeddb/auto（session.test.ts 同款先例）。
// 注意：fake-indexeddb 的 'vviewer' 库在本文件内持久，故 v1 升版迁移用例
// 必须最先声明执行（后续用例再开新版时不再触发 upgrade）。
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  deleteTheme,
  listIconThemes,
  listThemes as listImportedThemes,
  loadSession,
  putTheme,
  type ImportedTheme
} from './stores/session';
import { MAX_FONT_BYTES } from './stores/fontsStore';
import { setLocaleInternal } from './i18n/core';
import { importIconThemeFiles, importThemeFiles, listVsixThemes, MAX_THEME_JSON_BYTES } from './vsixImport';

const NIGHT_OWL = JSON.stringify({
  name: 'Night Owl',
  type: 'dark',
  colors: { 'editor.background': '#011627' },
  tokenColors: [{ scope: 'comment', settings: { foreground: '#5f7a61' } }]
});
const DAY_OWL = JSON.stringify({ name: 'Day Owl', type: 'light', colors: { 'editor.background': '#fbfbfb' } });
const PKG = (themes: unknown): string => JSON.stringify({ name: 'owl-themes', contributes: { themes } });

async function zipToVsixFile(entries: Record<string, string>): Promise<File> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(entries)) zip.file(path, content);
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  // jszip 类型面为 Uint8Array<ArrayBufferLike>（BlobPart 拒收）；运行时是自有
  // ArrayBuffer，拷贝一层即得 Uint8Array<ArrayBuffer>（零断言，量级 KB 无感）
  return new File([new Uint8Array(bytes)], 'owl.vsix');
}

const GOOD_VSIX_ENTRIES = {
  'extension/package.json': PKG([
    { label: 'Night Owl', path: './themes/night-owl.json' },
    { label: 'Day Owl', path: 'themes\\day-owl.json' }
  ]),
  'extension/themes/night-owl.json': NIGHT_OWL,
  'extension/themes/day-owl.json': DAY_OWL
};

describe('session themes store（IndexedDB v1→v2 迁移与 CRUD）', () => {
  it('v1 既有 kv 数据升级到 v2 后保留，themes store 可写', async () => {
    // 手工以 v1 形态建库写入（升版前的存量用户形态）
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('vviewer', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => {
        const tx = req.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put([{ id: 't1', path: 'a.txt' }], 'tabs');
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
    // 新代码以 v2 打开：kv 存量可读、themes 可写（升版不丢数据）
    const { tabs } = await loadSession();
    expect(tabs).toEqual([{ id: 't1', path: 'a.txt' }]);
    const t: ImportedTheme = {
      id: 'imported:migrate1',
      name: 'Migrated',
      kind: 'dark',
      colors: { 'editor.background': '#000000' },
      tokenColors: [],
      source: 'json',
      addedAt: 1
    };
    await putTheme(t);
    expect(await listImportedThemes()).toContainEqual(t);
    await deleteTheme(t.id);
    expect(await listImportedThemes()).not.toContainEqual(t);
  });
});

describe('listVsixThemes（多主题 VSIX 预览列举）', () => {
  it('列出 contributes.themes 两条，路径剥 ./ 且反斜杠转正斜杠', async () => {
    const list = await listVsixThemes(await zipToVsixFile(GOOD_VSIX_ENTRIES));
    expect(list).toEqual([
      { label: 'Night Owl', path: 'themes/night-owl.json' },
      { label: 'Day Owl', path: 'themes/day-owl.json' }
    ]);
  });

  it('缺 contributes.themes / 缺 package.json → 报「未找到主题」', async () => {
    const noThemes = await zipToVsixFile({ 'extension/package.json': JSON.stringify({ name: 'x' }) });
    await expect(listVsixThemes(noThemes)).rejects.toThrow('未找到主题');
    const noPkg = await zipToVsixFile({ 'extension/themes/night-owl.json': NIGHT_OWL });
    await expect(listVsixThemes(noPkg)).rejects.toThrow('未找到主题');
  });
});

describe('importThemeFiles', () => {
  it('合法 vsix：两条全部导入成功（source vsix、id 形态、入库可查）', async () => {
    const { imported, errors } = await importThemeFiles([await zipToVsixFile(GOOD_VSIX_ENTRIES)]);
    expect(errors).toEqual([]);
    expect(imported).toMatchObject([
      { name: 'Night Owl', kind: 'dark', source: 'vsix' },
      { name: 'Day Owl', kind: 'light', source: 'vsix' }
    ]);
    for (const t of imported) expect(t.id).toMatch(/^imported:[0-9a-z]{8}$/);
    const stored = await listImportedThemes();
    for (const t of imported) expect(stored.find((s) => s.id === t.id)).toMatchObject({ name: t.name });
  });

  it('无 contributes.themes → errors 含「未找到主题」，无导入', async () => {
    const noThemes = await zipToVsixFile({ 'extension/package.json': JSON.stringify({ name: 'x' }) });
    const { imported, errors } = await importThemeFiles([noThemes]);
    expect(imported).toEqual([]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('未找到主题');
  });

  it('单主题 JSON 超 1MB → 该条报错跳过，其余成功', async () => {
    const big = JSON.stringify({
      name: 'Big',
      type: 'dark',
      colors: { 'editor.background': '#011627', filler: 'x'.repeat(MAX_THEME_JSON_BYTES) }
    });
    const entries = {
      'extension/package.json': PKG([
        { label: 'Big', path: './themes/big.json' },
        { label: 'Night Owl', path: './themes/night-owl.json' }
      ]),
      'extension/themes/big.json': big,
      'extension/themes/night-owl.json': NIGHT_OWL
    };
    const { imported, errors } = await importThemeFiles([await zipToVsixFile(entries)]);
    expect(imported.map((t) => t.name)).toEqual(['Night Owl']);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('Big');
    expect(errors[0]).toContain('1MB');
  });

  it('坏 JSON 主题 → 报错跳过其余成功', async () => {
    const entries = {
      'extension/package.json': PKG([
        { label: 'Broken', path: './themes/broken.json' },
        { label: 'Night Owl', path: './themes/night-owl.json' }
      ]),
      'extension/themes/broken.json': '{ not json',
      'extension/themes/night-owl.json': NIGHT_OWL
    };
    const { imported, errors } = await importThemeFiles([await zipToVsixFile(entries)]);
    expect(imported.map((t) => t.name)).toEqual(['Night Owl']);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('Broken');
  });

  it('主题 JSON 缺 name 时用清单 label 兜底（真实 VSIX 主题常无 name）', async () => {
    const nameless = JSON.stringify({ type: 'dark', colors: { 'editor.background': '#011627' } });
    const entries = {
      'extension/package.json': PKG([{ label: 'Label Wins', path: './themes/nameless.json' }]),
      'extension/themes/nameless.json': nameless
    };
    const { imported, errors } = await importThemeFiles([await zipToVsixFile(entries)]);
    expect(errors).toEqual([]);
    expect(imported[0]).toMatchObject({ name: 'Label Wins', kind: 'dark', source: 'vsix' });
  });

  it('.json 单文件直读：合法入库（source json），deleteTheme 删除生效', async () => {
    const { imported, errors } = await importThemeFiles([new File([NIGHT_OWL], 'my-owl.json')]);
    expect(errors).toEqual([]);
    expect(imported[0]).toMatchObject({ name: 'Night Owl', kind: 'dark', source: 'json' });
    const ids = (await listImportedThemes()).map((t) => t.id);
    expect(ids).toContain(imported[0]!.id);
    await deleteTheme(imported[0]!.id);
    expect((await listImportedThemes()).map((t) => t.id)).not.toContain(imported[0]!.id);
  });

  it('.json 缺 name → 文件名基名兜底；坏 JSON / 不支持类型 → 报错不中断', async () => {
    const nameless = JSON.stringify({ type: 'dark', colors: { 'editor.background': '#011627' } });
    const { imported, errors } = await importThemeFiles([
      new File([nameless], 'fallback-name.json'),
      new File(['{ not json'], 'bad.json'),
      new File(['hello'], 'readme.txt')
    ]);
    expect(imported).toMatchObject([{ name: 'fallback-name', source: 'json' }]);
    expect(errors.length).toBe(2);
    expect(errors[0]).toContain('bad.json');
    expect(errors[1]).toContain('readme.txt');
  });

  describe('校验拒绝 reason 码化译文缝（L1 族⑥）', () => {
    afterEach(() => {
      setLocaleInternal('zh-CN'); // 回落文件缺省 locale，不污染后续用例
    });

    it('zh 译文与包内被替换中文逐字节等价', async () => {
      setLocaleInternal('zh-CN');
      const badType = JSON.stringify({ name: 'BadType', type: 'bogus', colors: { 'editor.background': '#111111' } });
      const { imported, errors } = await importThemeFiles([new File([badType], 'bad-type.json')]);
      expect(imported).toEqual([]);
      expect(errors.length).toBe(1);
      expect(errors[0]).toBe('bad-type.json: type 须为 dark/light/hc-black/hc-light，收到 bogus');
    });

    it('en locale 下英文文案（此前裸中文串）', async () => {
      setLocaleInternal('en');
      const badType = JSON.stringify({ name: 'BadType', type: 'bogus', colors: { 'editor.background': '#111111' } });
      const { imported, errors } = await importThemeFiles([new File([badType], 'bad-type.json')]);
      expect(imported).toEqual([]);
      expect(errors.length).toBe(1);
      expect(errors[0]).toBe('bad-type.json: type must be dark/light/hc-black/hc-light, got bogus');
    });
  });
});

// ---------- importIconThemeFiles（图标主题 json/vsix 双通道，字体同批校验） ----------

// 图标主题夹具：fontCharacter 经 JSON 转义落为单字符 U+E001；fonts[].src 为带
// './' 前缀的相对路径（导入按基名关联，brief 定口径，防前缀差异）
const ICON_THEME = JSON.stringify({
  iconDefinitions: { file: { fontCharacter: '\\e001' } },
  fonts: [{ id: 'seti', src: ['./seti.woff'] }],
  fileExtensions: { js: 'file' }
});
const FONT_BYTES = 'FAKE-FONT-BYTES';
const ICON_PKG = (iconThemes: unknown): string => JSON.stringify({ name: 'owl-icons', contributes: { iconThemes } });

describe('importIconThemeFiles', () => {
  it('①json+woff 同批：入库成功，fonts.data 为 ArrayBuffer 且按基名关联', async () => {
    const { imported, errors } = await importIconThemeFiles([
      new File([ICON_THEME], 'my-icons.json'),
      new File([FONT_BYTES], 'seti.woff')
    ]);
    expect(errors).toEqual([]);
    expect(imported).toMatchObject([{ name: 'my-icons', source: 'json' }]);
    expect(imported[0]!.fonts).toEqual([{ path: 'seti.woff', format: 'woff', data: expect.any(ArrayBuffer) }]);
    expect(new TextDecoder().decode(imported[0]!.fonts[0]!.data)).toBe(FONT_BYTES);
    expect(imported[0]!.manifest.fileExtensions.get('js')).toMatchObject({ char: '\ue001' });
    expect((await listIconThemes()).map((t) => t.id)).toContain(imported[0]!.id);
  });

  it('②缺字体：主题整条拒绝（不部分入库），errors 含主题文件名与缺失字体名', async () => {
    const before = (await listIconThemes()).length;
    const { imported, errors } = await importIconThemeFiles([new File([ICON_THEME], 'my-icons.json')]);
    expect(imported).toEqual([]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('my-icons.json');
    expect(errors[0]).toContain('seti.woff');
    expect((await listIconThemes()).length).toBe(before);
  });

  it('③vsix 内 contributes.iconThemes 完整流：包内字体按基名关联入库', async () => {
    const entries = {
      'extension/package.json': ICON_PKG([{ label: 'Owl Icons', path: './icons/owl.json' }]),
      'extension/icons/owl.json': ICON_THEME,
      'extension/icons/seti.woff': FONT_BYTES
    };
    const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(entries)]);
    expect(errors).toEqual([]);
    expect(imported).toMatchObject([{ name: 'Owl Icons', source: 'vsix' }]);
    expect(imported[0]!.fonts[0]).toMatchObject({ path: 'seti.woff', format: 'woff' });
    expect(imported[0]!.fonts[0]!.data.byteLength).toBe(FONT_BYTES.length);
  });

  it('④vsix 只有 contributes.themes（颜色主题）→「扩展包内未找到图标主题」', async () => {
    const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(GOOD_VSIX_ENTRIES)]);
    expect(imported).toEqual([]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('未找到图标主题');
  });

  it('⑤多主题 vsix：全导入并列（各自字体独立关联）', async () => {
    const themeA = JSON.stringify({
      iconDefinitions: { file: { fontCharacter: '\\e001' } },
      fonts: [{ id: 'a', src: ['./a.woff'] }]
    });
    const themeB = JSON.stringify({
      iconDefinitions: { folder: { fontCharacter: '\\e002' } },
      fonts: [{ id: 'b', src: ['b.woff'] }]
    });
    const entries = {
      'extension/package.json': ICON_PKG([
        { label: 'Icons A', path: './icons/a.json' },
        { label: 'Icons B', path: './icons/b.json' }
      ]),
      'extension/icons/a.json': themeA,
      'extension/icons/a.woff': FONT_BYTES,
      'extension/icons/b.json': themeB,
      'extension/icons/b.woff': 'FONT-B-BYTES'
    };
    const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(entries)]);
    expect(errors).toEqual([]);
    expect(imported.map((t) => t.name)).toEqual(['Icons A', 'Icons B']);
    expect(imported[0]!.fonts[0]!.path).toBe('a.woff');
    expect(imported[1]!.fonts[0]!.path).toBe('b.woff');
  });

  it('⑥vsix 内 src 点名非字体条目（package.json）→ 不作字体关联，缺字体拒绝', async () => {
    const theme = JSON.stringify({
      iconDefinitions: { file: { fontCharacter: '\\e001' } },
      fonts: [{ id: 'x', src: ['../package.json'] }]
    });
    const entries = {
      'extension/package.json': ICON_PKG([{ label: 'Bad Src', path: './icons/bad.json' }]),
      'extension/icons/bad.json': theme
    };
    const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(entries)]);
    expect(imported).toEqual([]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('Bad Src');
    expect(errors[0]).toContain('package.json');
    expect(errors[0]).toContain('缺少字体');
  });

  it('⑦字体超 30MB：该主题整条拒绝且 errors 含字体名（30MB 闸逐字体生效）', async () => {
    const big = new Uint8Array(MAX_FONT_BYTES + 1);
    const { imported, errors } = await importIconThemeFiles([
      new File([ICON_THEME], 'my-icons.json'),
      new File([big], 'seti.woff')
    ]);
    expect(imported).toEqual([]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('my-icons.json');
    expect(errors[0]).toContain('seti.woff');
    expect(errors[0]).toContain('30MB');
  });

  it('⑧清单 label 为 NLS 占位符 %key% → 读 extension/package.nls.json 解析显示名', async () => {
    const entries = {
      'extension/package.json': ICON_PKG([{ label: '%iconLabel%', path: './icons/i.json' }]),
      'extension/package.nls.json': JSON.stringify({ iconLabel: 'Friendly Icons' }),
      'extension/icons/i.json': ICON_THEME,
      'extension/icons/seti.woff': FONT_BYTES
    };
    const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(entries)]);
    expect(errors).toEqual([]);
    expect(imported[0]!.name).toBe('Friendly Icons');
  });

  it('⑨NLS 缺键/空串/非字符串/坏 JSON/缺 nls 文件 → 回落原占位符；普通 label 不受影响', async () => {
    const cases: Array<string | undefined> = [
      JSON.stringify({ other: 'X' }),
      JSON.stringify({ iconLabel: '' }),
      JSON.stringify({ iconLabel: 42 }),
      '{ not json',
      undefined
    ];
    for (const nls of cases) {
      const entries: Record<string, string> = {
        'extension/package.json': ICON_PKG([{ label: '%iconLabel%', path: './icons/i.json' }]),
        'extension/icons/i.json': ICON_THEME,
        'extension/icons/seti.woff': FONT_BYTES
      };
      if (nls !== undefined) entries['extension/package.nls.json'] = nls;
      const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(entries)]);
      expect(errors).toEqual([]);
      expect(imported[0]!.name).toBe('%iconLabel%');
    }
    const plain = {
      'extension/package.json': ICON_PKG([{ label: 'Plain Icons', path: './icons/i.json' }]),
      'extension/package.nls.json': JSON.stringify({ Plain: 'Other' }),
      'extension/icons/i.json': ICON_THEME,
      'extension/icons/seti.woff': FONT_BYTES
    };
    const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(plain)]);
    expect(errors).toEqual([]);
    expect(imported[0]!.name).toBe('Plain Icons');
  });

  it('⑩vsix 图标主题 fonts[].src 对象形态（[{ path, format }]）→ 字体按基名关联成功', async () => {
    const theme = JSON.stringify({
      iconDefinitions: { file: { fontCharacter: '\\e001', fontId: 'seti' } },
      fonts: [{ id: 'seti', src: [{ path: './seti.woff', format: 'woff' }] }],
      fileExtensions: { js: 'file' }
    });
    const entries = {
      'extension/package.json': ICON_PKG([{ label: 'Obj Src', path: './icons/obj.json' }]),
      'extension/icons/obj.json': theme,
      'extension/icons/seti.woff': FONT_BYTES
    };
    const { imported, errors } = await importIconThemeFiles([await zipToVsixFile(entries)]);
    expect(errors).toEqual([]);
    expect(imported[0]!.fonts).toEqual([{ path: 'seti.woff', format: 'woff', data: expect.any(ArrayBuffer) }]);
    expect(new TextDecoder().decode(imported[0]!.fonts[0]!.data)).toBe(FONT_BYTES);
  });
});
