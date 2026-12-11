// e2eDocAnchors.test.ts — e2e 域文档 §1.1「链路源码锚」表的 file:line 锚点守卫。
//
// 背景：docs/e2e/*.md 的源码锚是**现状实测**登记（每条带 file:行号），但此前无任何
// 报警面——代码一动锚点即静默漂移。实测漂移实例（i18n-locale.md）：42a50e7 / 7b780e3
// 两改后 viewer.ts 整体移位 ~16 行（:97-104→:113-122、:90→:106、:130-131→:150-151）、
// en/errors.ts 的 media 键差 3 行（:52-56→:55-59），且「core 错误卡族六缝」的计数
// 与实况（8 缝 + 选路失败 detail 2 缝）不符——读者按锚点跳源码落到错行，无从察觉。
// 对照先例：语义清单文档的锚有 designDocAnchors.test.ts 守，e2e 域文档此前没有。
//
// 本测试按**语义**反查锚点（不锚行号本身，只锚该行/该区间仍承载该语义）：
//   ① 文档 §1.1 表的每条行号锚 → 该行（区间取并集）仍含预期 token；
//   ② 文档锚集与本文件期望表**互为穷举**（文档多一条 / 少一条即红）——防登记面与
//      代码面脱节，也防期望表腐化成一潭死水。
//
// 口径：本守卫只覆盖 docs/e2e/i18n-locale.md 的 §1.1 表（域文档逐个铺开，量随文档增长；
// 其它域文档的锚尚未纳入——纳入时按同法追加期望条目）。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../../..');
const docPath = path.join(repoRoot, 'docs/e2e/i18n-locale.md');
const doc = readFileSync(docPath, 'utf8');

/** 一条源码锚：文件 + 行号规格（规格形态与文档书写同构，便于两边同法归一）。 */
interface Anchor {
  /** 仓库相对路径 */
  file: string;
  /** 行号规格：'' = 仅文件（无行号）；'123' = 单行；'123-456' = 区间；'1/2/3' = 多行 */
  spec: string;
}

/** 文档 §1.1 表体（自小节标题起至下一个 `## ` 标题前）。 */
function section11(): string {
  const start = doc.indexOf('### 1.1 链路源码锚');
  expect(start, '文档缺 §1.1 小节').toBeGreaterThan(-1);
  const end = doc.indexOf('\n## ', start);
  return doc.slice(start, end === -1 ? undefined : end);
}

/**
 * 单元格内的源码锚：显式路径（可带行号）与简写 `:N`（继承同格前一个路径）。
 * 路径须以 .svelte / .ts 结尾（仓内源码后缀），行号规格形如 `:123` / `:123-456` /
 * `:1/2/3`（多行并列）。
 */
const ANCHOR_RE = /(?:([\w./-]+\.(?:svelte|ts))((?::\d+(?:-\d+)?)+(?:\/\d+)*)?)|(?::(\d+(?:-\d+)?))/g;

/** 拆行号规格为逐条（`1/2/3` → ['1','2','3']；区间 `123-456` 保留为一条）。 */
function splitSpec(spec: string): string[] {
  const body = spec.replace(/^:/, '');
  if (body === '') return [];
  return body.split('/');
}

/** 归一键：同一条锚在文档与期望表两侧落同一个键（便于集合比对）。 */
function key(a: Anchor): string {
  return `${a.file}#${a.spec}`;
}

/** 解析 §1.1 表内所有单元格，收集源码锚（去重）。 */
function docAnchors(): Anchor[] {
  const found = new Map<string, Anchor>();
  for (const line of section11().split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|');
    for (const cell of cells) {
      // 简写 `:N` 继承**同格**前一个显式路径
      let currentFile = '';
      ANCHOR_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = ANCHOR_RE.exec(cell)) !== null) {
        if (m[1]) {
          currentFile = m[1];
          const specs = splitSpec(m[2] ?? '');
          if (specs.length === 0) {
            // 仅文件（无行号）——只守文件存在性
            const a = { file: currentFile, spec: '' };
            found.set(key(a), a);
          }
          for (const spec of specs) {
            const a = { file: currentFile, spec };
            found.set(key(a), a);
          }
        } else if (m[3] && currentFile) {
          const a = { file: currentFile, spec: m[3] };
          found.set(key(a), a);
        }
      }
    }
  }
  return [...found.values()];
}

/**
 * 期望表：每条锚 + 该锚必须仍承载的语义 token（正则，对该行或该区间并集匹配）。
 * token 取**稳定标识**（函数名 / 目录键 / 类名），不取易漂移的展示文案。
 */
const EXPECTED: Array<{ file: string; spec: string; token?: RegExp }> = [
  // locale 状态与 t()
  { file: 'apps/web/src/lib/i18n/index.svelte.ts', spec: '' },
  { file: 'apps/web/src/lib/i18n/core.ts', spec: '' },
  // 设置中心分组注册表 / 节容器
  { file: 'apps/web/src/lib/SettingsCenter.svelte', spec: '70-84', token: /settings\.nav\./ },
  { file: 'apps/web/src/lib/SettingsCenter.svelte', spec: '385-387', token: /data-gid=\{g\.id\}/ },
  { file: 'apps/web/src/lib/SettingsCenter.svelte', spec: '437', token: /activeGroup\.content/ },
  // 融合菜单浮层
  { file: 'apps/web/src/lib/TabBarMenu.svelte', spec: '257', token: /vv-tbmenu-pop/ },
  { file: 'apps/web/src/lib/TabBarMenu.svelte', spec: '273-283', token: /WorkspaceList/ },
  // 工作区名承载
  { file: 'apps/web/src/lib/WorkspaceList.svelte', spec: '91', token: /vv-ws-name/ },
  { file: 'apps/web/src/lib/WorkspaceTabsPanel.svelte', spec: '218', token: /vv-wspanel-gname/ },
  { file: 'apps/web/src/lib/workspaceStore.ts', spec: '18', token: /DEFAULT_WORKSPACE_NAME/ },
  // tab 管理面板
  { file: 'apps/web/src/lib/AppShell.svelte', spec: '1407-1411', token: /KeyW/ },
  { file: 'apps/web/src/lib/WorkspaceTabsPanel.svelte', spec: '187', token: /vv-wspanel/ },
  // 错误卡（core）
  { file: 'packages/vviewer-core/src/dispatch/errorRenderer.ts', spec: '136-162', token: /buildErrorCard/ },
  { file: 'packages/vviewer-core/src/dispatch/errorRenderer.ts', spec: '165-176', token: /showErrorCard/ },
  { file: 'packages/vviewer-core/src/dispatch/errorRenderer.ts', spec: '195-212', token: /errorRenderer/ },
  { file: 'packages/vviewer-core/src/dispatch/dispatcher.ts', spec: '278', token: /showErrorCard/ },
  { file: 'packages/vviewer-core/src/dispatch/dispatcher.ts', spec: '283', token: /errorCardRetryText/ },
  { file: 'packages/vviewer-core/src/dispatch/dispatcher.ts', spec: '289', token: /errorCardOpenAsText/ },
  { file: 'packages/vviewer-core/src/dispatch/dispatcher.ts', spec: '292', token: /errorCardOpenAsPlainText/ },
  { file: 'packages/vviewer-core/src/dispatch/dispatcher.ts', spec: '295', token: /errorCardOpenAsHexText/ },
  { file: 'packages/vviewer-core/src/dispatch/dispatcher.ts', spec: '627', token: /showErrorCard/ },
  // 错误卡 i18n 注入
  { file: 'apps/web/src/lib/viewer.ts', spec: '127-134', token: /setErrorCardTitleText/ },
  { file: 'apps/web/src/lib/viewer.ts', spec: '116', token: /setRenderFailedText/ },
  { file: 'apps/web/src/lib/viewer.ts', spec: '162-163', token: /setMarkdownDegradedCardTitleText/ },
  {
    file: 'packages/vviewer-core/src/dispatch/errorRenderer.ts',
    spec: '28-134',
    token: /ERROR_CARD_TITLE_DEFAULT/
  },
  // 错误卡文案目录
  { file: 'apps/web/src/lib/i18n/catalogs/en/errors.ts', spec: '13-21', token: /errors\.card\.title/ },
  // 本轮新扫描面（L1 族③④ UI 文案缝，I18N-11..16）——docs/e2e/i18n-locale.md §1.1
  // 尾行同源（2026-11-28 L1 收官批 Task 14 扩面登记）
  { file: 'packages/vviewer-render-binary/src/hex.ts', spec: '873', token: /setHexUiTexts/ },
  { file: 'packages/vviewer-render-doc/src/pdf.ts', spec: '189', token: /setPdfUiTexts/ },
  { file: 'packages/vviewer-render-doc/src/xlsx.ts', spec: '42', token: /setXlsxUiTexts/ },
  { file: 'packages/vviewer-render-doc/src/pptx.ts', spec: '41', token: /setPptxUiTexts/ },
  { file: 'packages/vviewer-render-text/src/jsonl/index.ts', spec: '172', token: /setJsonlUiTexts/ },
  { file: 'packages/vviewer-render-text/src/code/uiTexts.ts', spec: '59', token: /setCodeUiTexts/ },
  { file: 'packages/vviewer-render-text/src/code/renderCodeWindowed.ts', spec: '149', token: /streamLimitNotice/ },
  { file: 'packages/vviewer-render-text/src/code/renderCodeWindowed.ts', spec: '153', token: /lazyNotice/ },
  { file: 'packages/vviewer-render-text/src/code/renderCode.ts', spec: '112-115', token: /plainNotice/ },
  { file: 'packages/vviewer-render-text/src/html.ts', spec: '50', token: /setHtmlViewToggleLabel/ },
  { file: 'packages/vviewer-render-text/src/html.ts', spec: '62', token: /setHtmlFrameTitle/ },
  { file: 'packages/vviewer-render-text/src/diagramFile.ts', spec: '260', token: /setDiagramViewToggleLabel/ },
  { file: 'packages/vviewer-markdown/src/pipeline.ts', spec: '153', token: /setMarkdownUiTexts/ },
  { file: 'packages/vviewer-lightbox/src/lightbox.ts', spec: '114', token: /setLightboxUiTexts/ },
  { file: 'packages/vviewer-sanitize/src/sanitize.ts', spec: '128', token: /blockedExternalImageTitle/ },
  {
    file: 'apps/web/src/lib/i18n/catalogs/en/errors.ts',
    spec: '66-78',
    token: /errors\.media\.err-aborted/
  },
  // 「打开方式」组的渲染器 label
  {
    file: 'apps/web/src/lib/settings/RenderersSection.svelte',
    spec: '33-34',
    token: /settings\.renderers\.builtinOption/
  },
  { file: 'apps/web/src/lib/rendererLabels.ts', spec: '' },
  { file: 'apps/web/src/lib/foreignRenderers.ts', spec: '' },
  { file: 'packages/vviewer-render-text/src/code/index.ts', spec: '' },
  { file: 'packages/vviewer-render-doc/src/docx.ts', spec: '' },
  // 降级卡的视图标签 {mode}
  { file: 'packages/vviewer-render-text/src/html.ts', spec: '' },
  { file: 'apps/web/src/lib/degradedViewLabels.ts', spec: '' },
  { file: 'apps/web/src/lib/viewer.ts', spec: '' },
  // en 目录里的中文专名
  {
    file: 'apps/web/src/lib/i18n/catalogs/en/settings.ts',
    spec: '192',
    token: /settings\.language\.zhCN/
  },
  {
    file: 'apps/web/src/lib/i18n/catalogs/en/settings.ts',
    spec: '248',
    token: /settings\.fonts\.preset\.microsoftYaHei/
  },
  {
    file: 'apps/web/src/lib/i18n/catalogs/en/settings.ts',
    spec: '251',
    token: /settings\.fonts\.preset\.sourceHanSans/
  },
  { file: 'apps/web/src/lib/fontPresets.ts', spec: '77', token: /LXGW WenKai/ },
  // theme 校验族失败清单（I18N-18）——docs/e2e/i18n-locale.md §1.1 末行同源
  {
    file: 'packages/vviewer-highlight/src/vscode.ts',
    spec: '94',
    token: /highlight\.theme-type-invalid/
  },
  { file: 'packages/vviewer-highlight/src/errors.ts', spec: '' },
  {
    file: 'apps/web/src/lib/vsixImport.ts',
    spec: '141',
    token: /codedTextOf\(v\.reason, v\.params\)/
  },
  { file: 'apps/web/src/lib/codedErrors.ts', spec: '36', token: /codedTextOf/ },
  {
    file: 'apps/web/src/lib/settings/AppearanceSection.svelte',
    spec: '480',
    token: /importErrors\.join/
  },
  {
    file: 'apps/web/src/lib/i18n/catalogs/en/errors.ts',
    spec: '300',
    token: /errors\.highlight\.theme-type-invalid/
  }
];

/** 取锚定行文本：区间取并集（单行取该行）。 */
function anchoredText(abs: string, spec: string): string {
  const lines = readFileSync(abs, 'utf8').split('\n');
  const parts = spec.split('-').map(Number);
  const from = parts[0] ?? 0;
  if (parts.length > 1) {
    const to = parts[1] ?? from;
    return lines.slice(from - 1, to).join('\n');
  }
  return lines[from - 1] ?? '';
}

describe('e2e 域文档 §1.1 源码锚守卫（i18n-locale.md：锚漂移此前无报警面）', () => {
  it('文档锚集与期望表互为穷举（登记面与守卫面不得脱节）', () => {
    const docKeys = new Set(docAnchors().map(key));
    const expKeys = new Set(EXPECTED.map(key));
    const missing = [...expKeys].filter((k) => !docKeys.has(k));
    const extra = [...docKeys].filter((k) => !expKeys.has(k));
    expect(missing, `期望表有、文档无（文档漏登记）：\n${missing.join('\n')}`).toEqual([]);
    expect(extra, `文档有、期望表无（登记面新增锚点未入守卫）：\n${extra.join('\n')}`).toEqual([]);
    expect(docKeys.size).toBeGreaterThanOrEqual(30);
  });

  it('每条锚定文件在仓内存在（文件改名即红）', () => {
    for (const a of EXPECTED) {
      expect(existsSync(path.join(repoRoot, a.file)), `锚点文件缺失：${a.file}`).toBe(true);
    }
  });

  it('每条行号锚仍承载该语义（锚点漂移即红）', () => {
    for (const a of EXPECTED) {
      if (!a.token) continue;
      const abs = path.join(repoRoot, a.file);
      const text = anchoredText(abs, a.spec);
      expect(
        text,
        `${a.file}:${a.spec} 不再承载该语义（锚点漂移）→ ${text.trim().slice(0, 80)}`
      ).toMatch(a.token);
    }
  });
});
