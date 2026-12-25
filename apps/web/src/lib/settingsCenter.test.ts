// settingsCenter.test.ts — 统一设置中心骨架与既有节迁移（settings center spec §2）。
// 根 vitest 无 svelte 插件，SettingsCenter/各节组件不可挂载——按既有「源码契约断言」
// 先例（fonts.test.ts / appShellZenEsc.test.ts 同形态）锁定分组注册表形状、组序、
// 五节组件 props 契约与 AppShell/标签栏动作簇接线；运行时行为由 Task 5 e2e
// b-settings-center.spec 收口。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// i18n 目录（Task 4 域 A 抽取）：融合菜单设置条目锚的对目录值双锁（对齐其余锚文件口径）
import { messages as zhTabs } from './i18n/catalogs/zh-CN/tabs';
// 域 C 抽取（Task 6）：组名/中心骨架/节组件文案源码锚改 t() 新形态 + 目录 zh 值双锁
import { messages as zhSettings } from './i18n/catalogs/zh-CN/settings';

// vitest 会转译 import.meta.url（metaStore.test 同款处理）：双 cwd 兼容根/apps/web
function readSrc(relFromWeb: string): string {
  return readFileSync(
    [`apps/web/${relFromWeb}`, relFromWeb].map((p) => resolve(p)).find((p) => existsSync(p))!,
    'utf8'
  );
}

describe('SettingsCenter 分组注册表（spec §2 定稿序的在 Task 1 在场组）', () => {
  const src = readSrc('src/lib/SettingsCenter.svelte');

  it('注册表数组驱动：{ id, label, content } 形态，content 为 svelte Component（新分组零骨架改动）', () => {
    expect(src).toMatch(/interface SettingsGroup|type SettingsGroup/);
    expect(src).toMatch(/import \{[^}]*type Component[^}]*\} from 'svelte'/);
    expect(src).toMatch(/content: Component<\{ draft: Settings; touch\(\): void \}>/);
    // 注册表本体是 const 数组（非 if/else 散落分支）
    expect(src).toMatch(/const groups: SettingsGroup\[\] = \[/);
  });

  it('组序（spec §2 定稿序，Task 1 在场组）：外观→字体→图表→Markdown→搜索与排除→自动刷新→计算（域 C 抽取：组名走 t()，键序 + 目录值双锁；markdown 组为 spec D §3.1 十三→十四组明示翻转，插在打开方式之后）', () => {
    const ids = ['appearance', 'fonts', 'diagrams', 'markdown', 'search', 'autorefresh', 'compute'];
    const pos = ids.map((id) => src.indexOf(`id: '${id}'`));
    for (const p of pos) expect(p).toBeGreaterThan(-1);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    // 组名锚改 t() 键形态（原 label: '<组名>' 字面量不再在源码），目录键序对应原组名序
    const navKeys = ['appearance', 'fonts', 'diagrams', 'markdown', 'search', 'autorefresh', 'compute'];
    const kpos = navKeys.map((k) => src.indexOf(`t('settings.nav.${k}')`));
    for (const p of kpos) expect(p).toBeGreaterThan(-1);
    expect([...kpos].sort((a, b) => a - b)).toEqual(kpos);
    // markdown 组插在打开方式（renderers）之后、布局（layout）之前（spec D §3.1）
    const renderersPos = src.indexOf("id: 'renderers'");
    const markdownPos = src.indexOf("id: 'markdown'");
    const layoutPos = src.indexOf("id: 'layout'");
    expect(markdownPos).toBeGreaterThan(renderersPos);
    expect(markdownPos).toBeLessThan(layoutPos);
    // 目录 zh 值双锁：原组名字面量逐字节保留于目录
    expect(zhSettings['settings.nav.appearance']).toBe('外观');
    expect(zhSettings['settings.nav.fonts']).toBe('字体');
    expect(zhSettings['settings.nav.diagrams']).toBe('图表');
    expect(zhSettings['settings.nav.markdown']).toBe('Markdown');
    expect(zhSettings['settings.nav.search']).toBe('搜索与排除');
    expect(zhSettings['settings.nav.autorefresh']).toBe('自动刷新');
    expect(zhSettings['settings.nav.compute']).toBe('计算');
  });

  it('左导航与右内容均由注册表 each 驱动（含键盘 ↑↓ 切组，spec §2 分组导航键盘可达）', () => {
    expect(src).toMatch(/\{#each groups as g \(g\.id\)\}/);
    expect(src).toMatch(/ArrowDown|ArrowUp/);
  });

  it('全屏 overlay 骨架：dialog 角色 + 容器/窗兜底双 Esc 通道 + 关闭焦点还原（域 C 抽取：aria 走 t() + 目录值双锁）', () => {
    expect(src).toContain('class="vv-settings-center"');
    expect(src).toMatch(/role="dialog"/);
    // 原锚 aria-label="设置"：改 t() 键形态 + 目录 zh 值双锁
    expect(src).toMatch(/aria-label=\{t\('settings\.center\.title'\)\}/);
    expect(zhSettings['settings.center.title']).toBe('设置');
    // 容器 keydown（合成 Esc 派发目标即根元素）+ window 兜底（target 在面板外），
    // 与 SettingsPanel/GlobalSearchPanel 同仓库 dialog 模式
    expect(src).toMatch(/function onRootKeydown[\s\S]*?e\.key === 'Escape'/);
    expect(src).toMatch(/!rootEl\.contains\(e\.target\)/);
    expect(src).toMatch(/document\.activeElement/); // 关闭前记录焦点，卸载后还原
  });
});

describe('五节组件契约（既有 SettingsPanel 五节片段组件化，统一 { draft, touch } props；域 C 抽取后锚 = t() 新形态 + 目录值双锁）', () => {
  const cases: readonly [string, string[], [string, string][]][] = [
    [
      'AppearanceSection.svelte',
      [
        "t('settings.appearance.lightAria')",
        "t('settings.appearance.darkAria')",
        "t('settings.appearance.codeThemeLabel')",
        "t('settings.appearance.importTheme')",
        'themeOptions'
      ],
      [
        ['settings.appearance.lightAria', '亮色界面主题'],
        ['settings.appearance.darkAria', '暗色界面主题'],
        ['settings.appearance.codeThemeLabel', '代码主题'],
        ['settings.appearance.importTheme', '导入主题…']
      ]
    ],
    [
      'FontsSection.svelte',
      [
        "t('settings.fonts.uiSelectAria')",
        "t('settings.fonts.codeSelectAria')",
        "t('settings.fonts.uiSizeAria')",
        "t('settings.fonts.codeSizeAria')",
        "t('settings.fonts.urlAria')"
      ],
      [
        ['settings.fonts.uiSelectAria', '界面字体族'],
        ['settings.fonts.codeSelectAria', '代码字体族'],
        ['settings.fonts.uiSizeAria', '界面字号（px）'],
        ['settings.fonts.codeSizeAria', '代码字号（px）'],
        ['settings.fonts.urlAria', '网络字体地址']
      ]
    ],
    [
      'DiagramsSection.svelte',
      ["t('settings.diagrams.krokiAria')", "t('settings.diagrams.modesRow')", 'DIAGRAM_TYPES'],
      [
        ['settings.diagrams.krokiAria', 'Kroki 服务地址'],
        ['settings.diagrams.modesRow', '渲染模式']
      ]
    ],
    [
      'SearchSection.svelte',
      [
        "t('settings.search.addAria')",
        "t('settings.search.removeAria'",
        "t('settings.search.presetAria'",
        "t('settings.search.empty')"
      ],
      [
        ['settings.search.addAria', '添加排除规则'],
        ['settings.search.removeAria', '删除排除规则 {pattern}'],
        ['settings.search.presetAria', '加入预设排除规则 {pattern}'],
        ['settings.search.empty', '暂无排除规则']
      ]
    ],
    ['AutoRefreshSection.svelte', ["t('settings.autorefresh.label')", 'type="checkbox"'], [['settings.autorefresh.label', '自动刷新']]],
    [
      'ComputeSection.svelte',
      ["t('settings.compute.selectAria')", 'auto', 'local', 'remote'],
      [['settings.compute.selectAria', '计算策略']]
    ]
  ];

  for (const [file, tokens, catalogLocks] of cases) {
    it(`${file}：draft/touch props 契约 + 既有字段绑定迁移（同 schema 字段同绑定语义；文案锚走 t() 键 + 目录 zh 值双锁）`, () => {
      const src = readSrc(`src/lib/settings/${file}`);
      expect(src).toMatch(/draft: Settings; touch\(\): void/);
      expect(src).toMatch(/touch\(\)/);
      for (const token of tokens) expect(src).toContain(token);
      for (const [key, value] of catalogLocks) expect(zhSettings[key as keyof typeof zhSettings]).toBe(value);
    });
  }
});

describe('MarkdownSection 契约（spec D §3.1：外链图片三档 + 域名白名单）', () => {
  const src = readSrc('src/lib/settings/MarkdownSection.svelte');

  it('draft/touch props 契约 + 三档 select（option 枚举字面）+ 白名单 chip 列表（文案走 t() 键 + 目录 zh 值双锁）', () => {
    expect(src).toMatch(/draft: Settings; touch\(\): void/);
    expect(src).toMatch(/touch\(\)/);
    for (const key of [
      'settings.markdown.extImagesRow',
      'settings.markdown.extImagesAria',
      'settings.markdown.extImagesBlocked',
      'settings.markdown.extImagesManual',
      'settings.markdown.extImagesAuto',
      'settings.markdown.extImagesHint',
      'settings.markdown.allowlistRow',
      'settings.markdown.allowlistAria',
      'settings.markdown.allowlistAdd',
      'settings.markdown.allowlistRemove',
      'settings.markdown.allowlistHint'
    ]) {
      expect(src).toContain(`t('${key}'`);
    }
    expect(src).toContain("t('settings.markdown.allowlistRemove', { domain: entry })");
    // 三档 option 枚举字面 + handler 写 draft.markdown.externalImages
    expect(src).toContain('value={draft.markdown.externalImages}');
    for (const v of ['blocked', 'manual', 'auto']) expect(src).toContain(`value="${v}"`);
    expect(src).toMatch(/function onExternalImagesChange[\s\S]*?touch\(\)/);
    // 白名单 chip 列表镜像 SearchSection 形态 + 添加走 normalizeMarkdownAllowlist 归一
    expect(src).toContain('vv-settings-patterns');
    expect(src).toContain('vv-settings-pattern');
    expect(src).toContain('normalizeMarkdownAllowlist');
    expect(src).toMatch(/function removeEntry[\s\S]*?touch\(\)/);
    // 目录 zh 值双锁（zh 定稿逐字节）
    expect(zhSettings['settings.markdown.extImagesRow']).toBe('外链图片');
    expect(zhSettings['settings.markdown.extImagesAria']).toBe('外链图片加载策略');
    expect(zhSettings['settings.markdown.extImagesBlocked']).toBe('禁止');
    expect(zhSettings['settings.markdown.extImagesManual']).toBe('手动确认');
    expect(zhSettings['settings.markdown.extImagesAuto']).toBe('自动加载');
    expect(zhSettings['settings.markdown.allowlistRow']).toBe('域名白名单');
    expect(zhSettings['settings.markdown.allowlistAria']).toBe('白名单域名输入');
    expect(zhSettings['settings.markdown.allowlistAdd']).toBe('添加');
    expect(zhSettings['settings.markdown.allowlistRemove']).toBe('移除 {domain}');
  });

  it('issue 文案双锁（settingsDraft 报告面同源键）', () => {
    expect(zhSettings['settings.issue.externalImages']).toBe('外链图片档位必须是：{values}');
    expect(zhSettings['settings.issue.allowlistEntry']).toBe('白名单条目必须是域名（不含路径、空白或端口）');
  });
});

describe('DiagramsSection 渲染器第二列（spec 2026-10-23 §9.1，Task 6；域 C 抽取后循环变量 t→dt 让位 + aria 走 t() 键）', () => {
  const src = readSrc('src/lib/settings/DiagramsSection.svelte');

  it('渲染器 select 按行门控：{#if dt.renderers?.length} 包裹（graphviz 行有、mermaid 等单渲染器行无）', () => {
    // 根 vitest 无 svelte 插件不可挂载，源码契约锚形态（本文件既有先例）；注册表侧
    // 「仅 graphviz 宣告 renderers」由 packages/vviewer-render-text diagrams.test.ts 锁定。
    // 域 C 抽取（Task 6）：循环变量 t 让位改名 dt（i18n t() 导入后遮蔽让位纪律），aria 走 t() 键
    expect(src).toMatch(/\{#if dt\.renderers\?\.length\}\s*<select/);
    expect(src).toContain("t('settings.diagrams.rendererAria', { id: dt.id })");
    // 渲染器 select 必须先于模式 select 出现（同一 label 行内第二列），且模式 select 不被吞并
    expect(src).toMatch(/settings\.diagrams\.rendererAria[\s\S]*?settings\.diagrams\.modeAria/);
    // 目录 zh 值双锁：原 aria 模板字面量逐字节保留于目录（运行时渲染 'graphviz 渲染器' 同形）
    expect(zhSettings['settings.diagrams.rendererAria']).toBe('{id} 渲染器');
    expect(zhSettings['settings.diagrams.modeAria']).toBe('{id} 渲染模式');
  });

  it('绑定 draft.diagrams.renderers[dt.id]（缺省回注册表首项=默认渲染器），改动走 touch', () => {
    expect(src).toContain('draft.diagrams.renderers[dt.id] ?? dt.renderers[0]');
    expect(src).toMatch(/function onDiagramRendererChange[\s\S]*?touch\(\)/);
    expect(src).toContain("t('settings.diagrams.rendererAria', { id: dt.id })");
  });
});

describe('AppShell 接线（Ctrl+, 双入口 + overlay 判定入册）', () => {
  const src = readSrc('src/lib/AppShell.svelte');

  it('SettingsCenter 由 AppShell 挂载（{#if} 条件挂载，在 DOM 即开）', () => {
    expect(src).toContain("import SettingsCenter from './SettingsCenter.svelte'");
    expect(src).toMatch(/\{#if settingsCenterOpen\}[\s\S]*?<SettingsCenter/);
  });

  it('Ctrl+, 全局键位改指新页（AppShell onKey 内，非输入焦点才接管——原 TopBar 语义）', () => {
    expect(src).toMatch(/e\.key === ','/);
    expect(src).toMatch(/if \(\(e\.ctrlKey \|\| e\.metaKey\) && !e\.shiftKey && !e\.altKey && e\.key === ','\)\s*\{\s*e\.preventDefault\(\);\s*toggleSettingsCenter\(\);/);
  });

  it('OVERLAY_SELECTOR 入册 .vv-settings-center，退役 .vv-settings（zen Esc 优先级判定依赖）', () => {
    expect(src).toContain("'.vv-settings-center'");
    expect(src).not.toMatch(/'\.vv-settings'/); // 精确旧条目不得残留（-center 前缀不算）
  });

  it('⚙ 入口经 TopBar onsettings 回调切换新页；关闭统一走组件实例 requestClose（脏态裁决不绕过）', () => {
    expect(src).toMatch(/onsettings=\{\(\) => toggleSettingsCenter\(\)\}/);
    expect(src).toMatch(/bind:this=\{settingsCenterEl\}/);
    expect(src).toMatch(/toggleSettingsCenter[\s\S]{0,200}settingsCenterEl\?\.requestClose\(\)/);
  });
});

describe('草稿模型与 UI/JSON 双视图接线（settings center spec §3，Task 2）', () => {
  const src = readSrc('src/lib/SettingsCenter.svelte');

  it('消费 settingsDraft 全接口：openDraft/draftToJson/applyJson/isDirty/commit', () => {
    expect(src).toContain("from './settingsDraft'");
    for (const fn of ['openDraft', 'draftToJson', 'applyJson', 'isDirty', 'commit']) {
      expect(src).toMatch(new RegExp(`\\b${fn}\\(`));
    }
  });

  it('视图切换：表单/JSON 双钮（aria-pressed），表单→JSON 即重序列化、JSON→表单先 parse+校验', () => {
    expect(src).toMatch(/aria-pressed=\{view === 'form'\}/);
    expect(src).toMatch(/aria-pressed=\{view === 'json'\}/);
    // 表单→JSON：丢弃手编缓冲 = 显示 draft 的格式化序列化
    expect(src).toMatch(/function showJson[\s\S]{0,200}jsonDirtyBuffer = null/);
    // JSON→表单：applyJson 失败置 jsonErrors 停留（不丢文本——文本存于手编缓冲）
    expect(src).toMatch(/function leaveJson[\s\S]{0,300}if \(!r\.ok\)\s*\{\s*jsonErrors = r\.errors;\s*return false;/);
  });

  it('JSON 视图：等宽 textarea + 行号栏，手编缓冲原样保留（非法标错不丢文本；域 C 抽取：aria 走 t() + 目录值双锁）', () => {
    expect(src).toContain("aria-label={t('settings.center.jsonAreaAria')}");
    expect(zhSettings['settings.center.jsonAreaAria']).toBe('设置 JSON');
    expect(src).toContain('vv-sc-gutter');
    expect(src).toMatch(/jsonDirtyBuffer = \(e\.currentTarget as HTMLTextAreaElement\)\.value/);
  });

  it('应用/放弃统一入口：应用走 mergeDraftOnto→commit（saveSettings 链）并刷新脏态基准；放弃还原 openDraft', () => {
    expect(src).toMatch(
      /function doApply[\s\S]*?commit\(mergeDraftOnto\(loadSettings\(\), draftBase, draft\)\);[\s\S]*?applied = loadSettings\(\);/
    );
    expect(src).toMatch(/function doDiscard[\s\S]*?draft = openDraft\(applied\);/);
    expect(src).toContain('disabled={!canApply}');
  });

  it('I-2 外部变更订阅：onSettingsChanged 重置脏态基准（applied），draft 出发快照（draftBase）独立留存供应用 diff', () => {
    expect(src).toMatch(/onSettingsChanged\(\(s: Settings\) =>\s*\{\s*applied = s;/);
    expect(src).toMatch(/let draftBase = \$state<Settings>\(openDraft\(/);
    // 放弃/应用成功后出发快照同步重置（diff 基准不悬在已被替换的旧快照上）
    expect(src).toMatch(/function doDiscard[\s\S]*?draftBase = openDraft\(applied\);/);
    expect(src).toMatch(/draft = openDraft\(applied\);\s*draftBase = openDraft\(applied\);/);
  });

  it('脏态关闭确认（spec §3）：requestClose 导出 + 确认条（应用并关闭/放弃并关闭；域 C 抽取：文案走 t() + 目录值双锁）', () => {
    expect(src).toMatch(/export function requestClose\(\): void/);
    expect(src).toMatch(/role="alertdialog"/);
    expect(src).toContain("t('settings.center.applyAndClose')");
    expect(src).toContain("t('settings.center.discardAndClose')");
    expect(zhSettings['settings.center.applyAndClose']).toBe('应用并关闭');
    expect(zhSettings['settings.center.discardAndClose']).toBe('放弃并关闭');
    // 全部关闭路径（✕/容器 Esc/窗兜底 Esc）均走 requestClose 而非直关
    expect(src).toMatch(/onclick=\{requestClose\}/);
    expect(src).toMatch(/function onRootKeydown[\s\S]{0,600}requestClose\(\)/);
    expect(src).toMatch(/!rootEl\.contains\(e\.target\)[\s\S]{0,400}requestClose\(\)/);
  });

  it('节组件 touch 契约落点：节改动只使 JSON 派生失效（不落盘），落盘统一在应用', () => {
    expect(src).toMatch(/function touch\(\): void\s*\{\s*jsonDirtyBuffer = null;/);
  });
});

describe('评审带入项（Task 1+2 review：M1 必做 / L2·L6 顺手）', () => {
  const appearance = readSrc('src/lib/settings/AppearanceSection.svelte');
  const src = readSrc('src/lib/SettingsCenter.svelte');

  it('M1：外观组亮暗模式三态控件（spec §2 外观组定义；TopBar 快切并存双写同字段；域 C 抽取：aria 走 t() + 目录值双锁）', () => {
    expect(appearance).toContain("aria-label={t('settings.appearance.modeLabel')}");
    expect(zhSettings['settings.appearance.modeLabel']).toBe('亮暗模式');
    for (const v of ['system', 'light', 'dark']) {
      expect(appearance).toContain(`value="${v}"`);
    }
    expect(appearance).toMatch(/draft\.themeMode = /); // 写 draft（非直写 saveSettings）
    expect(appearance).toMatch(/draft\.themeMode = [^;]+;\s*touch\(\)/);
  });

  it('L2：应用成功后复位脏态关闭确认条（残留即失实）', () => {
    // 有界匹配：确认条复位必须落在 doApply 函数体内（后文「继续编辑」钮也有
    // confirmClose = false，无界 [\s\S]*? 会空泛命中）
    expect(src).toMatch(/function doApply[\s\S]{0,900}?confirmClose = false;/);
  });

  it('L6：应用成功后 draft 以规范化 applied 重建（非法 krokiHost 等应用后不再永脏）', () => {
    expect(src).toMatch(/applied = loadSettings\(\);[\s\S]{0,300}?draft = openDraft\(applied\);/);
  });
});

describe('导入/导出（settings center spec §4，Task 3）', () => {
  const src = readSrc('src/lib/SettingsCenter.svelte');

  it('消费 settingsDraft 导入导出全接口（parse/摘要/合并/替换/导出构造）', () => {
    expect(src).toContain("from './settingsDraft'");
    for (const fn of ['buildExportFile', 'exportFileName', 'parseImportFile', 'importGroupDiffs', 'mergeImported', 'replaceImported']) {
      expect(src).toMatch(new RegExp(`\\b${fn}\\(`));
    }
  });

  it('导出：Blob + a[download]（文件名出自纯函数，内容为当前生效值）', () => {
    expect(src).toMatch(/new Blob\(/);
    expect(src).toMatch(/\.download = exportFileName\(/);
    expect(src).toMatch(/function onExport[\s\S]{0,400}loadSettings\(\)/);
  });

  it('导入：隐藏 file input → parseImportFile；失败报错弹层（不部分应用）、成功开摘要对话框（域 C 抽取：aria 走 t() + 目录值双锁）', () => {
    expect(src).toMatch(/type="file"[^>]*hidden/);
    expect(src).toMatch(/aria-label=\{t\('settings\.center\.importErrorAria'\)\}/);
    expect(src).toMatch(/aria-label=\{t\('settings\.center\.importModal'\)\}/);
    expect(zhSettings['settings.center.importErrorAria']).toBe('导入设置错误');
    expect(zhSettings['settings.center.importModal']).toBe('导入设置');
    expect(src).toMatch(/function onImportFile[\s\S]{0,300}parseImportFile\(/);
  });

  it('导入对话框：合并/替换 radio 二选一 + 变更摘要渲染 + 内容资产注记（域 C 抽取：文案走 t() + 目录值双锁）', () => {
    expect(src).toContain('type="radio"');
    expect(src).toContain("t('settings.center.mergeMode')");
    expect(src).toContain("t('settings.center.replaceMode')");
    expect(zhSettings['settings.center.mergeMode']).toBe('合并（缺项保留现状）');
    expect(zhSettings['settings.center.replaceMode']).toBe('替换（整体覆盖为导入值）');
    expect(src).toMatch(/importGroupDiffs\(/);
    expect(src).toContain("t('settings.center.assetsHint')");
    expect(zhSettings['settings.center.assetsHint']).toContain('内容资产');
  });

  it('确认导入走统一应用链（doApply→commit→saveSettings）；Esc 先关导入弹层再关页', () => {
    expect(src).toMatch(/function confirmImport[\s\S]{0,700}doApply\(\)/);
    expect(src).toMatch(/function onRootKeydown[\s\S]{0,600}importPreview[\s\S]{0,200}requestClose\(\)/);
  });
});

describe('新分组补全（settings center spec §2 定稿序，Task 4）', () => {
  const src = readSrc('src/lib/SettingsCenter.svelte');

  it('九组注册序：布局在图表/搜索之间；存储与数据在计算/关于之间（域 C 抽取：组名走 t()，键序 + 目录值双锁）', () => {
    const ids = [
      'appearance',
      'fonts',
      'diagrams',
      'layout',
      'search',
      'autorefresh',
      'compute',
      'storage',
      'about'
    ];
    const pos = ids.map((id) => src.indexOf(`id: '${id}'`));
    for (const p of pos) expect(p).toBeGreaterThan(-1);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    const navKeys = [
      'appearance',
      'fonts',
      'diagrams',
      'layout',
      'search',
      'autorefresh',
      'compute',
      'storage',
      'about'
    ];
    const kpos = navKeys.map((k) => src.indexOf(`t('settings.nav.${k}')`));
    for (const p of kpos) expect(p).toBeGreaterThan(-1);
    expect([...kpos].sort((a, b) => a - b)).toEqual(kpos);
    expect(zhSettings['settings.nav.layout']).toBe('布局');
    expect(zhSettings['settings.nav.storage']).toBe('存储与数据');
    expect(zhSettings['settings.nav.about']).toBe('关于');
  });

  it('节间互链通道：SettingsCenter setContext 提供导航（关于↔存储与数据互链）', () => {
    expect(src).toMatch(/setContext\(SETTINGS_NAV_KEY/);
  });
});

describe('Task 4 新节组件契约', () => {
  it('LayoutSection：draft/touch 契约 + 四布尔/两宽度/touchMode 三态 select/zen 重置（clampWidth 同口径；域 C 抽取：文案走 t() + 目录值双锁）', () => {
    const src = readSrc('src/lib/settings/LayoutSection.svelte');
    expect(src).toMatch(/draft: Settings; touch\(\): void/);
    expect(src).toMatch(/touch\(\)/);
    for (const key of [
      'settings.layout.tabBar',
      'settings.layout.leftCollapse',
      'settings.layout.rightCollapse',
      'settings.layout.touchRow',
      'settings.layout.touchAria',
      'settings.layout.touchAuto',
      'settings.layout.touchOn',
      'settings.layout.touchOff',
      'settings.layout.touchHint'
    ]) {
      expect(src).toContain(`t('${key}')`);
    }
    expect(zhSettings['settings.layout.tabBar']).toBe('显示标签栏');
    expect(zhSettings['settings.layout.leftCollapse']).toBe('折叠文件树（左栏）');
    expect(zhSettings['settings.layout.rightCollapse']).toBe('折叠属性面板（右栏）');
    expect(zhSettings['settings.layout.touchRow']).toBe('触屏适配');
    expect(zhSettings['settings.layout.touchAria']).toBe('触屏适配模式');
    expect(zhSettings['settings.layout.touchAuto']).toBe('自动感应');
    expect(zhSettings['settings.layout.touchOn']).toBe('强制触屏');
    expect(zhSettings['settings.layout.touchOff']).toBe('强制桌面');
    expect(zhSettings['settings.layout.touchHint']).toBe(
      '自动：检测到触屏输入时常显悬浮控件并加大触控目标，布局仍按宽度断点判定；强制触屏/强制桌面覆盖自动检测。外接鼠标为主的混合设备选强制桌面，触屏笔记本保持自动。'
    );
    expect(src).toContain('clampWidth');
    expect(src).toContain('resetZen');
    // 触屏适配 select 三态（spec B §3.2）：option value 枚举字面 + handler 写 draft.layout.touchMode
    expect(src).toContain("value={draft.layout.touchMode}");
    for (const v of ['auto', 'touch', 'desktop']) expect(src).toContain(`value="${v}"`);
    expect(src).toMatch(/onTouchModeChange/);
  });

  it('StorageSection：七分类行 + 挂载配置禁用态 + 确认面板门 + 设置/出厂后重载（域 C 抽取：文案走 t() + 目录值双锁）', () => {
    const src = readSrc('src/lib/settings/StorageSection.svelte');
    for (const cat of ['settings', 'sessions', 'dirhandle', 'themes', 'fonts', 'mounts', 'runtime-cache']) {
      expect(src).toContain(`'${cat}'`);
    }
    expect(src).toMatch(/purgeCategory\(/);
    expect(src).toMatch(/factoryReset\(/);
    // 挂载配置行禁用态（Spec 5 前向兼容）——原锚「挂载配置」字面量改 t() 键形态
    expect(src).toMatch(/vv-storage-cat-disabled[\s\S]{0,400}catMounts'\)[\s\S]{0,600}disabled/);
    expect(zhSettings['settings.storage.catMounts']).toBe('挂载配置');
    // 确认面板（红色危险调+列明后果）与重载收尾——原锚「此操作不可恢复」改目录模板双锁
    expect(src).toMatch(/role="alertdialog"/);
    expect(src).toMatch(/function confirmPurge[\s\S]{0,700}location\.reload\(\)/);
    expect(src).toContain("t('settings.storage.consequenceFactory')");
    expect(zhSettings['settings.storage.consequenceFactory']).toContain('此操作不可恢复');
    // 互链跳转（关于节用量显示）
    expect(src).toMatch(/navTo\('about'\)/);
  });

  it('AboutSection：版本并列与不一致注记 + 未连接降级 + estimate/persist + 致谢链接 + persist 钩子说明（域 C 抽取：文案走 t() + 目录值双锁）', () => {
    const src = readSrc('src/lib/settings/AboutSection.svelte');
    expect(src).toMatch(/appVersion\(\)/);
    expect(src).toMatch(/loadServerHealth\(\)/);
    expect(src).toMatch(/versionMismatch/);
    // 服务端版本不可得降级——原锚「未连接」字面量改 t() 键形态 + 目录 zh 值双锁
    expect(src).toContain("t('settings.about.notConnected')");
    expect(zhSettings['settings.about.notConnected']).toBe('未连接');
    expect(src).toMatch(/collectStorageInfo\(/);
    expect(src).toMatch(/persistedState|info\.persisted/);
    expect(src).toMatch(/requestPersistent\(\)/);
    expect(src).toContain('THIRD_PARTY_NOTICES.md');
    // 许可/致谢链接指向站点本地 /licenses/（base 感知；构建产物根下 licenses/ 由 vite 生成）
    expect(src).toMatch(/import \{ resolve \} from '\$app\/paths'/);
    expect(src).toMatch(/const baseUrl = resolve\('\/'\)/);
    expect(src).toContain('licenses/LICENSE');
    expect(src).toContain('licenses/THIRD_PARTY_NOTICES.md');
    expect(src).not.toContain('https://github.com/bhxch/vviewer/blob/main/LICENSE');
    expect(src).not.toContain('https://github.com/bhxch/vviewer/blob/main/THIRD_PARTY_NOTICES.md');
    expect(src).toMatch(/navTo\('storage'\)/);
    // usageDetails 细分行存在性由数据驱动（details 非 null 渲染）
    expect(src).toMatch(/detailEntries/);
    // 构建信息块（commit 短 hash + 精确命中 tag；构建期注入，运行时可能不可得）
    expect(src).toMatch(/buildCommit\(\)/);
    expect(src).toMatch(/buildTag\(\)/);
    // 降级门控（spec 目标 4「无 git → 不显示构建块」）：构建块整体挂在 commit 门控内，
    // tag 行再挂一层 tag 门控——两处门控被删时（构建块恒在场）本组断言即红，
    // 堵住「只有人工阅读担保」的空洞
    expect(src).toContain('{#if buildCommitValue !== null}');
    expect(src).toContain('{#if buildTagValue !== null}');
    expect(src).toContain("t('settings.about.buildLabel')");
    // 两行键名文案（「提交」「标签」）的唯一来源——消费点锚死，防改键后行标题静默失配
    expect(src).toContain("t('settings.about.commitKey')");
    expect(src).toContain("t('settings.about.tagKey')");
    expect(src).toContain("t('settings.about.commitLinkAria'");
    expect(src).toContain("t('settings.about.tagLinkAria'");
    expect(src).toContain("t('settings.about.sourceSuffix')");
    expect(src).toContain('github.com/bhxch/vviewer/commit/');
    expect(src).toContain('github.com/bhxch/vviewer/releases/tag/');
    expect(src).toContain('github.com/bhxch/vviewer/tree/');
    expect(zhSettings['settings.about.buildLabel']).toBe('构建信息');
    expect(zhSettings['settings.about.commitKey']).toBe('提交');
    expect(zhSettings['settings.about.tagKey']).toBe('标签');
    expect(zhSettings['settings.about.sourceSuffix']).toBe('（源码）');
  });
});

describe('storageHealth 共享模块导出面（spec §2.1/§2.2 接口契约）', () => {
  it('collectStorageInfo/purgeCategory/factoryReset/requestPersistent/persistedState/formatBytes 全量导出', async () => {
    const mod = await import('./storageHealth');
    for (const fn of [
      'collectStorageInfo',
      'purgeCategory',
      'factoryReset',
      'requestPersistent',
      'persistedState',
      'formatBytes',
      'tryRequestPersistentSilent',
      'isPrecacheCacheName'
    ]) {
      expect(typeof (mod as Record<string, unknown>)[fn]).toBe('function');
    }
  });
});

describe('TopBar 退役宿主迁移（顶栏退役 Task 3 + 标签栏收敛 Task 1：原 TopBar 精简面接续）', () => {
  const shell = readSrc('src/lib/AppShell.svelte');
  const actions = readSrc('src/lib/TabBarMenu.svelte');

  it('TopBar.svelte 已删除（退役组件文件不存在，rg 零残留口径锁定）', () => {
    expect(existsSync(resolve('apps/web/src/lib/TopBar.svelte'))).toBe(false);
  });

  it('亮暗显式三显项写入路径归壳层（setThemeMode + applyAppearance/applyFonts + fonts reaction）；onSettingsChanged 单订阅不双挂', () => {
    expect(shell).toContain('function setThemeMode');
    expect(shell).toContain('applyAppearanceFromSettings');
    expect(shell).toContain('applyFontsFromSettings');
    expect(shell).toContain('reactToFontsChange');
    expect(shell.match(/onSettingsChanged\(/g)?.length).toBe(1);
  });

  it('代码主题下拉与计算策略下拉不回迁（aria-label 仅在设置中心各节出现）', () => {
    expect(shell).not.toContain('计算策略');
    expect(actions).not.toContain('计算策略');
    expect(actions).not.toContain('代码主题');
    expect(actions).not.toContain('themeOptions');
  });

  it('⚙ 入口走 onsettings 回调（宿主 TabBarMenu 融合菜单，props 声明；设置项 onclick 体内经 menuOpen=false 后回调）', () => {
    expect(actions).toMatch(/onsettings\(\): void/);
    // 文案入 i18n 目录（Task 4 域 A 抽取）：源码锚改指 t() key + 目录 zh 值双锁
    expect(actions).toMatch(/aria-label=\{t\('tabs\.menu\.settings'\)\}[\s\S]{0,200}onsettings\(\)/);
    expect(zhTabs['tabs.menu.settings']).toBe('设置');
  });
});
