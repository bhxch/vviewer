// settingsDraft.ts — 设置草稿模型纯函数（settings center spec §3/§4，Task 2/3）。
// 无 runes 的纯 .ts 模块（vitest 直测）：深拷贝/序列化/parse+白名单镜像校验/脏态/
// 提交/导入合并与替换/导出文件构造与导入解析/导入变更摘要/草稿变更合并
// （mergeDraftOnto——I-2 复活路径防护）。UI（SettingsCenter.svelte）
// 持有 draft（$state 深代理）并统一在「应用」时走 commit → saveSettings 集中订阅链。
//
// 校验语义 = loadSettings 白名单的镜像（spec §3：未知字段标红不静默丢弃、类型不
// 符标红、clamp 类越界提示将截断）——归一化实现复用 settings.normalizeSettings
// （同一白名单单源），此处只负责「报告」；三类问题同为阻断错误（校验失败不部分
// 应用，spec §4 导入同纪律），修复后应用时经 normalizeSettings 规范化落值。
import { resolveDiagramType } from '@bhxch/vviewer-render-diagram';
import { CODE_SIZE_RANGE, DEFAULTS, ENGINE_CDN_PROFILES, GRAMMAR_CDN_PROFILES, ICON_THEME_SCOPE_KEYS, MARKDOWN_EXTERNAL_IMAGE_POLICIES, MERMAID_THEME_VALUES, normalizeMarkdownAllowlist, normalizeSettings, REDUCE_MOTION_VALUES, RENDERER_DEFAULT_EXT_RE, RENDERER_DEFAULT_ID_RE, saveSettings, STORAGE_MB_RANGE, UI_SIZE_RANGE, type Settings } from './stores/settings';
import type { MermaidTheme } from '@bhxch/vviewer-render-diagram';
import { LOCALES, translate as t, type Locale } from './i18n/core';
import { sanitizeLayout } from './layout';
import { enginesHostOk, grammarsMultiBaseOk } from './cdnProfiles';
import { gplRenderersBaseOk } from './gplRenderersConfig';

/** 校验问题（field 为顶层字段名或 `节.字段` 点径；'' = JSON 整体语法/形态错误） */
export interface SettingsIssue {
  field: string;
  message: string;
}

/** Draft = Settings 的深拷贝语义别名（独立类型仅作文档；隔离由 openDraft 保证） */
export type Draft = Settings;

export type JsonApplyResult = { ok: true } | { ok: false; errors: SettingsIssue[] };

/**
 * 已知顶层字段白名单（FE-3 起自 DEFAULTS 派生，非手工清单）：DEFAULTS: Settings
 * 已被 TS 静态锁全键（缺键编译错、多键不可能），Object.keys(DEFAULTS) 即键集的
 * 运行时唯一真相——「新增字段忘登记白名单 → 导入静默丢字段（用户数据丢失类
 * 缺陷）」自派生起不可再发生。键序 = DEFAULTS 字面量插入序（与原手工清单逐键
 * 一致，pickKnown 输出键序不变，localStorage 落盘字节面零漂移）。
 */
const SETTINGS_KEYS: readonly (keyof Settings)[] = Object.keys(DEFAULTS) as (keyof Settings)[];

/** 白名单拣选（L1 顺手项）：导入路径只取已知键——normalizeSettings 对未知键原样
 * 透传（loadSettings 历史行为），不拣选会让导入文件的自造字段落进 localStorage。 */
function pickKnown(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of SETTINGS_KEYS) {
    if (k in raw) out[k] = raw[k];
  }
  return out;
}

const THEME_MODES: readonly string[] = ['light', 'dark', 'system'];
const POLICIES: readonly string[] = ['auto', 'local', 'remote'];
const DIAGRAM_MODES: readonly string[] = ['local', 'kroki', 'server', 'source'];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** JSON 值深拷贝（Settings 全形为纯 JSON 值；$state 代理读入即解包） */
function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 打开草稿（spec §3：深拷贝生效 settings——此后两视图只改 draft） */
export function openDraft(settings: Settings): Draft {
  return deepClone(settings);
}

/** 序列化（表单 → JSON 视图）：格式化输出（2 空格缩进），spec §3「即格式化」 */
export function draftToJson(draft: Draft): string {
  return JSON.stringify(draft, null, 2);
}

/**
 * JSON 文本 position → 行号（1 起；V8 新版错误信息不一定携带 position，
 * 携带时 UI 拼行号提示——spec §3「错误含行号提示」的纯函数部分）
 */
export function jsonLineOf(text: string, position: number): number {
  const upto = text.slice(0, Math.max(0, Math.min(position, text.length)));
  return upto.split('\n').length;
}

// ---------- 白名单镜像校验（报告层；归一化在 settings.normalizeSettings） ----------

function appearanceFormatOk(v: unknown): boolean {
  return typeof v === 'string' && (v === 'default' || v.startsWith('vscode:') || v.startsWith('imported:'));
}

/** iconThemes.theme 白名单镜像（图标主题 spec §3.1）：'none' / 'seti' / 'imported:' 前缀
 * 形态，与 normalizeSettings 的归位闸同口径。 */
function iconThemeValueOk(v: unknown): boolean {
  return v === 'none' || v === 'seti' || (typeof v === 'string' && v.startsWith('imported:'));
}

/** clamp 类数值检查：范围内（含四舍五入可入界的小数）合法；越界报目标截断值 */
function checkClampedNumber(issues: SettingsIssue[], field: string, v: unknown, range: readonly [number, number] | readonly number[]): void {
  if (v === undefined) return;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    issues.push({ field, message: t('settings.issue.mustBeNumber') });
    return;
  }
  const rounded = Math.round(v);
  const clamped = Math.min(range[1]!, Math.max(range[0]!, rounded));
  if (clamped !== rounded) {
    issues.push({ field, message: t('settings.issue.outOfRange', { min: range[0]!, max: range[1]!, clamped }) });
  }
}

/**
 * 白名单镜像校验（spec §3）：未知字段/类型不符/clamp 越界三类问题全量收集，
 * 供 JSON 视图与导入对话框标红。与 normalizeSettings 的「静默归位」互补：
 * 本函数回答「哪里不合法」，normalizeSettings 回答「合法值如何落」。
 */
export function validateSettings(raw: unknown): SettingsIssue[] {
  if (!isObj(raw)) return [{ field: '', message: t('settings.issue.rootMustBeObject') }];
  const issues: SettingsIssue[] = [];
  for (const k of Object.keys(raw)) {
    if (!SETTINGS_KEYS.includes(k as keyof Settings)) issues.push({ field: k, message: t('settings.issue.unknownField') });
  }
  if (raw.themeMode !== undefined && !THEME_MODES.includes(raw.themeMode as string)) {
    issues.push({ field: 'themeMode', message: t('settings.issue.mustBeOneOf', { values: THEME_MODES.join(' / ') }) });
  }
  for (const slot of ['appearanceLight', 'appearanceDark'] as const) {
    if (raw[slot] !== undefined && !appearanceFormatOk(raw[slot])) {
      issues.push({ field: slot, message: t('settings.issue.appearanceSlot') });
    }
  }
  for (const slot of ['codeThemeLight', 'codeThemeDark'] as const) {
    if (raw[slot] !== undefined && typeof raw[slot] !== 'string') {
      issues.push({ field: slot, message: t('settings.issue.mustBeStringTheme') });
    }
  }
  if (raw.excludedPatterns !== undefined) {
    if (!Array.isArray(raw.excludedPatterns) || !raw.excludedPatterns.every((p) => typeof p === 'string')) {
      issues.push({ field: 'excludedPatterns', message: t('settings.issue.mustBeStringArray') });
    }
  }
  if (raw.autoRefresh !== undefined && typeof raw.autoRefresh !== 'boolean') {
    issues.push({ field: 'autoRefresh', message: t('settings.issue.mustBeBoolean') });
  }
  if (raw.codeWordWrap !== undefined && typeof raw.codeWordWrap !== 'boolean') {
    issues.push({ field: 'codeWordWrap', message: t('settings.issue.mustBeBoolean') });
  }
  if (raw.computePolicy !== undefined && !POLICIES.includes(raw.computePolicy as string)) {
    issues.push({ field: 'computePolicy', message: t('settings.issue.mustBeOneOf', { values: POLICIES.join(' / ') }) });
  }
  // locale/reduceMotion 枚举镜像（i18n 基建 D3/D11，validateSettings 逐字段手写
  // ——SETTINGS_KEYS 白名单自 DEFAULTS 派生只管键集，枚举校验不自动覆盖）：
  // 与 normalizeSettings 归位闸同口径，脏值标红阻断
  if (raw.locale !== undefined && !LOCALES.includes(raw.locale as Locale)) {
    issues.push({ field: 'locale', message: t('settings.issue.mustBeOneOf', { values: LOCALES.join(' / ') }) });
  }
  if (raw.reduceMotion !== undefined && !(REDUCE_MOTION_VALUES as readonly string[]).includes(raw.reduceMotion as string)) {
    issues.push({ field: 'reduceMotion', message: t('settings.issue.mustBeOneOf', { values: REDUCE_MOTION_VALUES.join(' / ') }) });
  }
  if (raw.diagrams !== undefined) {
    if (!isObj(raw.diagrams)) {
      issues.push({ field: 'diagrams', message: t('settings.issue.mustBeObject') });
    } else {
      const d = raw.diagrams;
      for (const k of Object.keys(d)) {
        if (k !== 'krokiHost' && k !== 'krokiVia' && k !== 'mermaidTheme' && k !== 'modes' && k !== 'renderers') {
          issues.push({ field: `diagrams.${k}`, message: t('settings.issue.unknownField') });
        }
      }
      if (d.krokiHost !== undefined && d.krokiHost !== '' && !(typeof d.krokiHost === 'string' && /^https?:\/\//.test(d.krokiHost))) {
        issues.push({ field: 'diagrams.krokiHost', message: t('settings.issue.krokiHost') });
      }
      if (d.krokiVia !== undefined && d.krokiVia !== 'client' && d.krokiVia !== 'server') {
        issues.push({ field: 'diagrams.krokiVia', message: t('settings.issue.krokiVia') });
      }
      // mermaidTheme 白名单镜像（spec §9.2）：'auto' + 五枚举（与 normalizeSettings
      // 同源单表 MERMAID_THEME_VALUES 裁决）
      if (d.mermaidTheme !== undefined && !MERMAID_THEME_VALUES.includes(d.mermaidTheme as MermaidTheme | 'auto')) {
        issues.push({ field: 'diagrams.mermaidTheme', message: t('settings.issue.mermaidTheme') });
      }
      if (d.modes !== undefined) {
        if (!isObj(d.modes)) {
          issues.push({ field: 'diagrams.modes', message: t('settings.issue.mustBeObject') });
        } else {
          for (const [k, v] of Object.entries(d.modes)) {
            if (!resolveDiagramType(k)) issues.push({ field: `diagrams.modes.${k}`, message: t('settings.issue.unknownDiagramType') });
            else if (!DIAGRAM_MODES.includes(v as string)) {
              issues.push({ field: `diagrams.modes.${k}`, message: t('settings.issue.diagramMode', { values: DIAGRAM_MODES.join(' / ') }) });
            }
          }
        }
      }
      // renderers 白名单镜像（spec §9.1）：键同 modes 口径（注册表），值须命中该
      // 类型注册表 renderers 选择面（per-type——与 normalizeSettings 同源单表裁决）
      if (d.renderers !== undefined) {
        if (!isObj(d.renderers)) {
          issues.push({ field: 'diagrams.renderers', message: t('settings.issue.mustBeObject') });
        } else {
          for (const [k, v] of Object.entries(d.renderers)) {
            const dt = resolveDiagramType(k);
            if (!dt) issues.push({ field: `diagrams.renderers.${k}`, message: t('settings.issue.unknownDiagramType') });
            else if (!dt.renderers || !dt.renderers.includes(v as string)) {
              issues.push({ field: `diagrams.renderers.${k}`, message: t('settings.issue.unsupportedRenderer') });
            }
          }
        }
      }
    }
  }
  if (raw.fonts !== undefined) {
    if (!isObj(raw.fonts)) {
      issues.push({ field: 'fonts', message: t('settings.issue.mustBeObject') });
    } else {
      const f = raw.fonts;
      for (const k of Object.keys(f)) {
        if (k !== 'uiFamily' && k !== 'uiSize' && k !== 'codeFamily' && k !== 'codeSize') {
          issues.push({ field: `fonts.${k}`, message: t('settings.issue.unknownField') });
        }
      }
      for (const fam of ['uiFamily', 'codeFamily'] as const) {
        if (f[fam] !== undefined && typeof f[fam] !== 'string') issues.push({ field: `fonts.${fam}`, message: t('settings.issue.fontFamily') });
      }
      checkClampedNumber(issues, 'fonts.uiSize', f.uiSize, UI_SIZE_RANGE);
      checkClampedNumber(issues, 'fonts.codeSize', f.codeSize, CODE_SIZE_RANGE);
    }
  }
  // iconThemes 白名单镜像（图标主题 spec §3.1，Task 3）：theme 三态 / scopes 四键
  // 布尔，与 normalizeSettings 归位闸同口径（未知键 = 白名单外不落盘）
  if (raw.iconThemes !== undefined) {
    if (!isObj(raw.iconThemes)) {
      issues.push({ field: 'iconThemes', message: t('settings.issue.mustBeObject') });
    } else {
      const it = raw.iconThemes;
      for (const k of Object.keys(it)) {
        if (k !== 'theme' && k !== 'scopes') {
          issues.push({ field: `iconThemes.${k}`, message: t('settings.issue.unknownField') });
        }
      }
      if (it.theme !== undefined && !iconThemeValueOk(it.theme)) {
        issues.push({ field: 'iconThemes.theme', message: t('settings.issue.iconTheme') });
      }
      if (it.scopes !== undefined) {
        if (!isObj(it.scopes)) {
          issues.push({ field: 'iconThemes.scopes', message: t('settings.issue.mustBeObject') });
        } else {
          for (const [k, v] of Object.entries(it.scopes)) {
            if (!(ICON_THEME_SCOPE_KEYS as readonly string[]).includes(k)) {
              issues.push({ field: `iconThemes.scopes.${k}`, message: t('settings.issue.unknownField') });
            } else if (typeof v !== 'boolean') {
              issues.push({ field: `iconThemes.scopes.${k}`, message: t('settings.issue.mustBeBoolean') });
            }
          }
        }
      }
    }
  }
  if (raw.layout !== undefined) {
    if (!isObj(raw.layout)) {
      issues.push({ field: 'layout', message: t('settings.issue.mustBeObject') });
    } else {
      const l = raw.layout;
      const sanitized = sanitizeLayout(l);
      for (const k of Object.keys(l)) {
        if (!(k in sanitized)) {
          issues.push({ field: `layout.${k}`, message: t('settings.issue.unknownField') });
        } else if (sanitized[k as keyof typeof sanitized] !== l[k]) {
          // 归位/夹紧差异 = 布尔脏值或宽度越界（clamp 类），报目标值
          issues.push({ field: `layout.${k}`, message: t('settings.issue.layoutSanitized', { value: JSON.stringify(sanitized[k as keyof typeof sanitized]) }) });
        }
      }
    }
  }
  // storage 白名单镜像（远端下载确认门 spec §6.4，计划 2 Task 5）：单字段节，
  // 阈值 clamp 1–4096 与 normalizeSettings 的 clampSize 归位闸同口径
  if (raw.storage !== undefined) {
    if (!isObj(raw.storage)) {
      issues.push({ field: 'storage', message: t('settings.issue.mustBeObject') });
    } else {
      const st = raw.storage;
      for (const k of Object.keys(st)) {
        if (k !== 'remoteDownloadConfirmMb') {
          issues.push({ field: `storage.${k}`, message: t('settings.issue.unknownField') });
        }
      }
      checkClampedNumber(issues, 'storage.remoteDownloadConfirmMb', st.remoteDownloadConfirmMb, STORAGE_MB_RANGE);
    }
  }
  // cdn 白名单镜像（spec C §3.2，Task 3）：grammars 四档 / engines·foreign 两档枚举；
  // custom 值非空时形态校验（grammarsCustom 多基逐基 /grammars/ 结尾；engines·foreign
  // Custom 以 / 结尾 https URL）——与 normalizeSettings 归位闸同源单表（cdnProfiles
  // 校验函数）裁决，脏值标红阻断
  if (raw.cdn !== undefined) {
    if (!isObj(raw.cdn)) {
      issues.push({ field: 'cdn', message: t('settings.issue.mustBeObject') });
    } else {
      const cd = raw.cdn;
      for (const k of Object.keys(cd)) {
        if (k !== 'grammars' && k !== 'grammarsCustom' && k !== 'engines' && k !== 'enginesCustom' && k !== 'foreign' && k !== 'foreignCustom') {
          issues.push({ field: `cdn.${k}`, message: t('settings.issue.unknownField') });
        }
      }
      if (cd.grammars !== undefined && !(GRAMMAR_CDN_PROFILES as readonly string[]).includes(cd.grammars as string)) {
        issues.push({ field: 'cdn.grammars', message: t('settings.issue.mustBeOneOf', { values: GRAMMAR_CDN_PROFILES.join(' / ') }) });
      }
      if (cd.engines !== undefined && !(ENGINE_CDN_PROFILES as readonly string[]).includes(cd.engines as string)) {
        issues.push({ field: 'cdn.engines', message: t('settings.issue.mustBeOneOf', { values: ENGINE_CDN_PROFILES.join(' / ') }) });
      }
      if (cd.foreign !== undefined && !(ENGINE_CDN_PROFILES as readonly string[]).includes(cd.foreign as string)) {
        issues.push({ field: 'cdn.foreign', message: t('settings.issue.mustBeOneOf', { values: ENGINE_CDN_PROFILES.join(' / ') }) });
      }
      for (const [k, ok] of [['grammarsCustom', grammarsMultiBaseOk], ['enginesCustom', enginesHostOk], ['foreignCustom', enginesHostOk]] as const) {
        const v = cd[k];
        if (v !== undefined && v !== '' && !(typeof v === 'string' && ok(v))) {
          issues.push({ field: `cdn.${k}`, message: k === 'grammarsCustom' ? t('settings.issue.cdnGrammarsBase') : t('settings.issue.cdnHost') });
        }
      }
    }
  }
  // gplRenderers 白名单镜像（spec 2026-12-29 §5.4）：非对象报 mustBeObject；未知键报
  // unknownField；base 非字符串或非空且不合法报 gplRenderersBase（空串合法=禁用），
  // 与 normalizeSettings 归位闸同源单函数（gplRenderersConfig.gplRenderersBaseOk）裁决
  if (raw.gplRenderers !== undefined) {
    if (!isObj(raw.gplRenderers)) {
      issues.push({ field: 'gplRenderers', message: t('settings.issue.mustBeObject') });
    } else {
      const gp = raw.gplRenderers;
      for (const k of Object.keys(gp)) {
        if (k !== 'base') {
          issues.push({ field: `gplRenderers.${k}`, message: t('settings.issue.unknownField') });
        }
      }
      if (gp.base !== undefined && !(typeof gp.base === 'string' && gplRenderersBaseOk(gp.base))) {
        issues.push({ field: 'gplRenderers.base', message: t('settings.issue.gplRenderersBase') });
      }
    }
  }
  // rendererDefaults 白名单镜像（与 normalizeSettings 同源形态正则）：键小写扩展名、
  // 值渲染器 id 或 ''（内置默认）；候选合法性由注册表消费时裁决，此处不查注册表
  if (raw.rendererDefaults !== undefined) {
    if (!isObj(raw.rendererDefaults)) {
      issues.push({ field: 'rendererDefaults', message: t('settings.issue.rendererDefaultsShape') });
    } else {
      for (const [k, v] of Object.entries(raw.rendererDefaults)) {
        if (!RENDERER_DEFAULT_EXT_RE.test(k)) {
          issues.push({ field: `rendererDefaults.${k}`, message: t('settings.issue.rendererExt') });
        } else if (typeof v !== 'string' || !RENDERER_DEFAULT_ID_RE.test(v)) {
          issues.push({ field: `rendererDefaults.${k}`, message: t('settings.issue.rendererId') });
        }
      }
    }
  }
  // markdown 白名单镜像（spec D §3.1）：externalImages 三档枚举（与 normalizeSettings
  // 同源单表 MARKDOWN_EXTERNAL_IMAGE_POLICIES 裁决）；allowlist mustBeStringArray 后
  // 逐条经 normalizeMarkdownAllowlist 单条归一——归一前后一致（仅 trim/大小写归一）
  // 不报，含空白/`/`/`:`/空串报（field 下标点径 markdown.externalImagesAllowlist[i]），
  // 与 normalizeSettings 归位闸同源单函数裁决
  if (raw.markdown !== undefined) {
    if (!isObj(raw.markdown)) {
      issues.push({ field: 'markdown', message: t('settings.issue.mustBeObject') });
    } else {
      const md = raw.markdown;
      for (const k of Object.keys(md)) {
        if (k !== 'externalImages' && k !== 'externalImagesAllowlist') {
          issues.push({ field: `markdown.${k}`, message: t('settings.issue.unknownField') });
        }
      }
      if (md.externalImages !== undefined && !(MARKDOWN_EXTERNAL_IMAGE_POLICIES as readonly string[]).includes(md.externalImages as string)) {
        issues.push({
          field: 'markdown.externalImages',
          message: t('settings.issue.externalImages', { values: MARKDOWN_EXTERNAL_IMAGE_POLICIES.join(' / ') })
        });
      }
      if (md.externalImagesAllowlist !== undefined) {
        if (!Array.isArray(md.externalImagesAllowlist) || !md.externalImagesAllowlist.every((p) => typeof p === 'string')) {
          issues.push({ field: 'markdown.externalImagesAllowlist', message: t('settings.issue.mustBeStringArray') });
        } else {
          for (const [i, entry] of md.externalImagesAllowlist.entries()) {
            const normalized = normalizeMarkdownAllowlist([entry]);
            if (normalized.length !== 1 || normalized[0] !== (entry as string).trim().toLowerCase()) {
              issues.push({ field: `markdown.externalImagesAllowlist[${i}]`, message: t('settings.issue.allowlistEntry') });
            }
          }
        }
      }
    }
  }
  return issues;
}

/**
 * 应用 JSON 文本到 draft（spec §3：parse+校验，非法返回错误不部分应用）。
 * 成功 = 白名单规范化整体写回 draft（缺项字段补默认——JSON 视图为完整文档编辑）。
 */
export function applyJson(draft: Draft, text: string): JsonApplyResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const m = /position\s+(\d+)/i.exec(msg);
    const at = m ? t('settings.json.atLine', { line: jsonLineOf(text, Number(m[1])) }) : '';
    return { ok: false, errors: [{ field: '', message: t('settings.json.syntaxError', { at, msg }) }] };
  }
  const issues = validateSettings(parsed);
  if (issues.length > 0) return { ok: false, errors: issues };
  Object.assign(draft, normalizeSettings(parsed as Record<string, unknown>));
  return { ok: true };
}

/** 稳定序列化（键序无关的深度比较——draft 与 applied 的来源路径键序一致，但
 * 不苛求；clamp 后 13.7/14 之类数值以字面比较） */
function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** 脏态（spec §3）：draft 与最近应用值深度不等即脏（键序无关） */
export function isDirty(draft: Draft, settings: Settings): boolean {
  return stableStringify(draft) !== stableStringify(settings);
}

/** 提交（spec §3：应用统一走 saveSettings 集中订阅链）；deep copy 入库。
 * 入参为完整设置值——「应用」侧以 mergeDraftOnto 先行合并（复活路径防护，I-2），
 * 本函数只负责落盘与订阅广播。 */
export function commit(s: Settings): void {
  saveSettings(deepClone(s));
}

/**
 * 把 draft 相对其出发快照（baseline）的变更字段合并到 base（提交时刻的最新生效值）
 * 上，返回合并结果（不改动三个入参；I-2 复活路径防护的纯函数核）：
 * - 变更判定 = 与 baseline 的深度比较（stableStringify）；变更字段取 draft 值
 *   （数组整组、标量直接），对象节内递归一层至 diagrams.modes（depth < 2）；
 * - 未变字段保留 base——外部在设置页打开期间经 saveSettings 落盘的变更
 *   （如存储管理 purge 的引用回落）不被草稿中的陈旧字段复活；
 * - base 与 baseline 相等（无外部变更）时结果恒等于 draft（原 commit(draft)
 *   语义不变）；用户改动与外部变更撞同一字段时 draft 值胜（后写优先）。
 */
export function mergeDraftOnto(base: Settings, baseline: Settings, draft: Settings): Settings {
  const out = deepClone(base);
  mergeChanged(
    out as unknown as Record<string, unknown>,
    baseline as unknown as Record<string, unknown>,
    draft as unknown as Record<string, unknown>,
    0
  );
  return out;
}

/** mergeDraftOnto 的递归体：draft 相对 baseline 有差异的叶子字段写入 target。
 * 顶层只走白名单键（draft 未知键不入结果）；节内信任 Settings 同构契约
 * （fonts/layout 全形，diagrams.modes/renderers 任意图类型键均合法——新增键按
 * 「baseline 缺键 = 变更」落位），删键不传播（target 保留 base 的键，与
 * mergeImported 的 modes 合并缺项保留口径对称）。 */
function mergeChanged(
  target: Record<string, unknown>,
  baseline: Record<string, unknown>,
  draft: Record<string, unknown>,
  depth: number
): void {
  for (const k of depth === 0 ? SETTINGS_KEYS : Object.keys(draft)) {
    const dv = draft[k];
    const tv = target[k];
    if (depth < 2 && isObj(dv) && isObj(baseline[k]) && isObj(tv)) {
      mergeChanged(tv as Record<string, unknown>, baseline[k] as Record<string, unknown>, dv, depth + 1);
    } else if (stableStringify(dv) !== stableStringify(baseline[k])) {
      target[k] = dv;
    }
  }
}

/**
 * 字段级覆盖（I1 终审勘误口径，spec §4「字段级覆盖，缺项保留现状」的落地形态）：
 * raw 在场且规范化结果在案的键取规范化值覆盖 target；raw 在场但规范化剔除的键
 * （顶层未知字段/modes 非法值——normalizeSettings 重建节时剔除）忽略，current
 * 保留。双方均为对象且未到深度上限时递归（节 → diagrams.modes 一层），数组与
 * 标量整值覆盖（excludedPatterns 整组替换）。
 */
function mergeFields(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  raw: Record<string, unknown>,
  depth: number
): void {
  for (const k of Object.keys(raw)) {
    if (!(k in source)) continue;
    const rv = raw[k];
    if (depth < 2 && isObj(rv) && isObj(source[k]) && isObj(target[k])) {
      mergeFields(target[k] as Record<string, unknown>, source[k] as Record<string, unknown>, rv, depth + 1);
    } else {
      target[k] = source[k];
    }
  }
}

/**
 * 导入合并（spec §4「白名单字段级覆盖，导入缺项保留现状」；2026-10-19 终审 I1
 * 勘误：字段 = 节内字段级而非节整体——对象节内递归一层至 diagrams.modes，数组
 * 整组覆盖，标量直接覆盖；导入缺项保留 current）。在场字段取导入值经
 * normalizeSettings 规范化后的结果，非法字段同口径取规范化值（顶层归默认/节内
 * clamp；modes 非法值被剔除即不覆盖——严格阻断在导入对话框层 validateSettings），
 * 未知字段忽略。
 */
export function mergeImported(current: Settings, imported: unknown): Settings {
  const out = deepClone(current);
  if (!isObj(imported)) return out;
  const raw = imported as Record<string, unknown>;
  const norm = normalizeSettings(pickKnown(raw));
  mergeFields(out as unknown as Record<string, unknown>, norm as unknown as Record<string, unknown>, raw, 0);
  return out;
}

/**
 * 导入替换（spec §4：校验通过后整体覆盖为导入规范化结果）。非对象输入回落
 * 全默认；缺项/脏字段由 normalizeSettings 补默认（「整体覆盖」语义：现状不保留）；
 * 白名单外未知字段拣选剔除（L1 顺手项——不落盘）。
 */
export function replaceImported(imported: unknown): Settings {
  return normalizeSettings(isObj(imported) ? pickKnown(imported) : {});
}

// ---------- 导入/导出文件（spec §4，Task 3） ----------

/** 导出文件形状（spec §4：{ schemaVersion: 1, exportedAt, settings }） */
export interface SettingsExportFile {
  schemaVersion: number;
  exportedAt: string;
  settings: Settings;
}

/** 当前 schema 版本（首版；更高版本文件走「尽力合并」降级路径并警告） */
export const SETTINGS_SCHEMA_VERSION = 1;

/** 导出文件构造（纯函数；Blob 下载与 a[download] 接线在 SettingsCenter UI 层） */
export function buildExportFile(settings: Settings, exportedAt: string): SettingsExportFile {
  return { schemaVersion: SETTINGS_SCHEMA_VERSION, exportedAt, settings: deepClone(settings) };
}

/** 导出文件名（spec §4：vviewer-settings-YYYYMMDD.json，本地日期补零） */
export function exportFileName(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `vviewer-settings-${y}${m}${d}.json`;
}

export type ImportParseResult =
  | { ok: true; settings: Record<string, unknown>; warnings: string[] }
  | { ok: false; errors: SettingsIssue[] };

/**
 * 导入文件解析（spec §4 管线前半：parse → schemaVersion 兼容检查 → 白名单校验）。
 * 校验口径与 JSON 视图同源（validateSettings），差异仅在未知字段：JSON 视图阻断，
 * 导入降为警告（pickKnown 在 merge/replace 侧确保不落盘——「警告不静默丢弃」）。
 * 类型/枚举/clamp 类问题仍阻断（校验失败不部分应用）。通过时 settings 原样透传
 * （规范化在 merge/replace 内做），版本警告随结果携带供对话框注记。
 */
export function parseImportFile(text: string): ImportParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [{ field: '', message: t('settings.json.syntaxError', { at: '', msg }) }] };
  }
  if (!isObj(parsed)) return { ok: false, errors: [{ field: '', message: t('settings.import.notObject') }] };
  const warnings: string[] = [];
  const v = parsed.schemaVersion;
  if (v === undefined) {
    warnings.push(t('settings.import.missingSchema'));
  } else if (typeof v !== 'number' || !Number.isFinite(v)) {
    warnings.push(t('settings.import.badSchema', { value: JSON.stringify(v) ?? 'null' }));
  } else if (v > SETTINGS_SCHEMA_VERSION) {
    warnings.push(
      t('settings.import.newerSchema', { version: v, current: SETTINGS_SCHEMA_VERSION })
    );
  }
  const rawSettings = parsed.settings;
  if (!isObj(rawSettings)) {
    return { ok: false, errors: [{ field: 'settings', message: t('settings.import.missingSettings') }] };
  }
  const unknownPaths = new Set(collectUnknownPaths(rawSettings));
  const issues = validateSettings(rawSettings);
  const errors = issues.filter((i) => !unknownPaths.has(i.field));
  for (const p of unknownPaths) warnings.push(t('settings.import.unknownFieldWarn', { path: p }));
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, settings: rawSettings, warnings };
}

/** 白名单外字段路径收集（顶层 + 已知节的一级键 + diagrams.modes 键级），与
 * validateSettings 的 field 记法一致——导入侧据此把未知字段降级为警告 */
function collectUnknownPaths(raw: Record<string, unknown>): string[] {
  const paths: string[] = [];
  for (const k of Object.keys(raw)) {
    if (!SETTINGS_KEYS.includes(k as keyof Settings)) paths.push(k);
  }
  const allowed: Record<string, readonly string[]> = {
    diagrams: ['krokiHost', 'krokiVia', 'mermaidTheme', 'modes', 'renderers'],
    fonts: ['uiFamily', 'uiSize', 'codeFamily', 'codeSize'],
    iconThemes: ['theme', 'scopes'],
    layout: Object.keys(sanitizeLayout({})),
    storage: ['remoteDownloadConfirmMb'],
    cdn: ['grammars', 'grammarsCustom', 'engines', 'enginesCustom', 'foreign', 'foreignCustom'],
    gplRenderers: ['base'],
    markdown: ['externalImages', 'externalImagesAllowlist']
  };
  for (const [sec, keys] of Object.entries(allowed)) {
    const v = raw[sec];
    if (isObj(v)) {
      for (const k of Object.keys(v)) {
        if (!keys.includes(k)) paths.push(`${sec}.${k}`);
      }
    }
  }
  // iconThemes.scopes 键级（与 diagrams.modes 键级同款二级路径记法）
  const iconScopes = isObj(raw.iconThemes) ? (raw.iconThemes as Record<string, unknown>).scopes : undefined;
  if (isObj(iconScopes)) {
    for (const k of Object.keys(iconScopes)) {
      if (!(ICON_THEME_SCOPE_KEYS as readonly string[]).includes(k)) paths.push(`iconThemes.scopes.${k}`);
    }
  }
  const modes = isObj(raw.diagrams) ? (raw.diagrams as Record<string, unknown>).modes : undefined;
  if (isObj(modes)) {
    for (const k of Object.keys(modes)) {
      if (!resolveDiagramType(k)) paths.push(`diagrams.modes.${k}`);
    }
  }
  const renderers = isObj(raw.diagrams) ? (raw.diagrams as Record<string, unknown>).renderers : undefined;
  if (isObj(renderers)) {
    for (const k of Object.keys(renderers)) {
      if (!resolveDiagramType(k)) paths.push(`diagrams.renderers.${k}`);
    }
  }
  return paths;
}

// ---------- 导入变更摘要（spec §4：对话框逐组 diff 列表） ----------

/** 单组变更摘要：added/removed/changed 为人类可读 diff 行（UI 原样渲染） */
export interface ImportGroupDiff {
  key: string;
  added: string[];
  removed: string[];
  changed: string[];
}

function previewValue(v: unknown): string {
  if (typeof v === 'string') return v.length > 40 ? `${v.slice(0, 39)}…` : v;
  const s = JSON.stringify(v) ?? 'null';
  return s.length > 40 ? `${s.slice(0, 39)}…` : s;
}

/** 值级 diff（深度 ≤3：settings 组至多 diagrams.modes.<type> 两级嵌套） */
function diffInto(key: string, a: unknown, b: unknown, d: ImportGroupDiff, depth: number): void {
  if (stableStringify(a) === stableStringify(b)) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    const setA = new Set(a);
    for (const x of b) if (!setA.has(x)) d.added.push(`+ ${previewValue(x)}`);
    const setB = new Set(b);
    for (const x of a) if (!setB.has(x)) d.removed.push(`- ${previewValue(x)}`);
    return;
  }
  if (isObj(a) && isObj(b) && depth < 3) {
    for (const sk of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const av = (a as Record<string, unknown>)[sk];
      const bv = (b as Record<string, unknown>)[sk];
      if (stableStringify(av) === stableStringify(bv)) continue;
      if (av === undefined) d.added.push(`+ ${key}.${sk} = ${previewValue(bv)}`);
      else if (bv === undefined) d.removed.push(`- ${key}.${sk}`);
      else if (isObj(av) && isObj(bv)) diffInto(`${key}.${sk}`, av, bv, d, depth + 1);
      else d.changed.push(`${key}.${sk}: ${previewValue(av)} → ${previewValue(bv)}`);
    }
    return;
  }
  d.changed.push(`${key}: ${previewValue(a)} → ${previewValue(b)}`);
}

/**
 * 导入变更摘要（spec §4「逐组新增/修改计数，关键字段 diff 列表」的纯函数部分）：
 * 仅列导入在场且与现状有差异的组；对照值取 mergeImported 的真实合并结果（I1
 * 字段级口径同源——摘要即所选「合并」路径的真实效果预览）。
 */
export function importGroupDiffs(current: Settings, importedSettings: unknown): ImportGroupDiff[] {
  if (!isObj(importedSettings)) return [];
  const next = mergeImported(current, importedSettings);
  const cur = current as unknown as Record<string, unknown>;
  const nx = next as unknown as Record<string, unknown>;
  const diffs: ImportGroupDiff[] = [];
  for (const k of SETTINGS_KEYS) {
    if (!(k in importedSettings)) continue;
    const d: ImportGroupDiff = { key: k, added: [], removed: [], changed: [] };
    diffInto(k, cur[k], nx[k], d, 0);
    if (d.added.length > 0 || d.removed.length > 0 || d.changed.length > 0) diffs.push(d);
  }
  return diffs;
}
