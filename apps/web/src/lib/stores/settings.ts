import type { ComputePolicy } from '@bhxch/vviewer-core';
import { resolveDiagramType, type DiagramMode } from '@bhxch/vviewer-render-diagram';
import { MERMAID_THEMES, type MermaidTheme } from '@bhxch/vviewer-render-diagram';
import { DEFAULT_LAYOUT, sanitizeLayout, type LayoutSettings } from '../layout';
import { LOCALES, type Locale } from '../i18n/core';
import { enginesHostOk, grammarsMultiBaseOk } from '../cdnProfiles';
import { gplRenderersBaseOk } from '../gplRenderersConfig';

/** mermaid 主题设置白名单（spec 2026-10-23 §9.2）：'auto' 跟随外观亮暗（现状语义，
 * 消费侧 viewer.ts 注入器/AppShell 派发经 resolveMermaidTheme 解析），其余为 mermaid
 * 原生主题显式固定。 */
export const MERMAID_THEME_VALUES: readonly (MermaidTheme | 'auto')[] = ['auto', ...MERMAID_THEMES];

/** reduceMotion 三态白名单（i18n 基建 D11）：'system'=跟随系统 prefers-reduced-motion
 * （现状语义，CSS media 块承接），'on'=减弱（:root[data-reduce-motion="on"] 块），
 * 'off'=照常（media 块经 :root:not([data-reduce-motion="off"]) 排除）。
 * normalizeSettings 与 settingsDraft 校验同源消费；AppShell 接线写 html dataset。 */
export const REDUCE_MOTION_VALUES = ['system', 'on', 'off'] as const;
export type ReduceMotion = (typeof REDUCE_MOTION_VALUES)[number];

/** 外链图片三档白名单（spec D §3.1）：blocked=剥除占位（BUG-17 现行）；manual=src 迁
 * data 属性+占位「加载图片」点击放行（默认档——相较旧版默认拦截为放行诉求的知情
 * 取舍，hint 文案标注防线语义变化）；auto=直接放行。与 vviewer-sanitize 包的
 * EXTERNAL_IMAGE_POLICIES 字面一致（包零 app 依赖，两侧各自单测锁字面）。 */
export const MARKDOWN_EXTERNAL_IMAGE_POLICIES = ['blocked', 'manual', 'auto'] as const;
export type MarkdownExternalImagePolicy = (typeof MARKDOWN_EXTERNAL_IMAGE_POLICIES)[number];

/** 图表渲染设置（spec 2026-10-19 §2.1）：krokiHost 空串 = 用注册表 DEFAULT_KROKI_HOST；
 * modes 键 = 图表类型 id/别名，值覆盖注册表 defaultMode（Task 7 面板消费）；
 * krokiVia 为 kroki 消费通道（spec 2026-10-23 §8.3）：client=前端直连 kroki img，
 * server=经部署侧 /api/kroki 代发（能力缺失时管线自动回落 client）；
 * renderers 键 = 图表类型 id，值 = 本地渲染器覆盖（spec 2026-10-23 §9.1，仅注册表
 * 宣告 renderers 的类型——graphviz: viz-js/hpcc；空/未命中 = 注册表默认 viz-js）；
 * mermaidTheme 为 mermaid 主题（spec 2026-10-23 §9.2）：'auto'=跟随外观亮暗。 */
export interface DiagramsSettings {
  krokiHost: string;
  krokiVia: 'client' | 'server';
  mermaidTheme: 'auto' | MermaidTheme;
  modes: Record<string, DiagramMode>;
  renderers: Record<string, string>;
}

/** 字体设置（spec 2026-10-19 字体系统 §2.1）：family '' = 默认栈；字号 px，
 * clamp 范围见 UI_SIZE_RANGE/CODE_SIZE_RANGE。双槽语义：ui* 作用于 body 继承面，
 * code* 作用于 .vv-code-pre/.vv-hex-dump。 */
export interface FontsSettings {
  uiFamily: string;
  uiSize: number;
  codeFamily: string;
  codeSize: number;
}

/** 图标主题出现范围键（图标主题 spec §3.1）：settingsDraft 的白名单镜像
 * （validateSettings 节块 + collectUnknownPaths 键级）同源消费。 */
export const ICON_THEME_SCOPE_KEYS = ['tree', 'tabs', 'quickOpen', 'search'] as const;

/** 图标主题设置（图标主题 spec §3.1，Task 3）：theme 单选且不随亮暗切换
 * （'none' 关闭 = 现状无图标 / 'seti' 内置预置 / 'imported:<id>' 导入记录 id）；
 * scopes 为出现范围四开关（默认仅文件树开启）。 */
export interface IconThemesSettings {
  theme: 'none' | 'seti' | `imported:${string}`;
  scopes: Record<(typeof ICON_THEME_SCOPE_KEYS)[number], boolean>;
}

/** 存储与数据节（远端下载确认门 spec §6.4，计划 2 Task 5）：remoteDownloadConfirmMb
 * 为远端全量物化（R1/R2）下载前的确认阈值，MB 计，clamp 范围见 STORAGE_MB_RANGE；
 * size 未知的不定态下载不适用确认门（无前置数字）。 */
export interface StorageSettings {
  remoteDownloadConfirmMb: number;
}

/** grammars CDN 档位白名单（spec C §3.2 落定）：default=构建期 env 注入（jsdelivr 子包
 * 多基）；unpkg=缺省重定向形态；cn=npmmirror files 通道（白名单申请中，落地前不可用）；
 * custom=用户多基输入（逐基 /grammars/ 结尾校验）。normalizeSettings 与 settingsDraft
 * 校验同源消费。 */
export const GRAMMAR_CDN_PROFILES = ['default', 'unpkg', 'cn', 'custom'] as const;
export type GrammarCdnProfile = (typeof GRAMMAR_CDN_PROFILES)[number];
/** engines/foreign CDN 档位白名单（spec C §3.2 落定：两档——jsdelivr +esm 转换端点与
 * unpkg/npmmirror 不兼容，不提供 unpkg/cn 预设）。 */
export const ENGINE_CDN_PROFILES = ['default', 'custom'] as const;
export type EngineCdnProfile = (typeof ENGINE_CDN_PROFILES)[number];

/** 网络资源 CDN 节（spec C §3.2 落定字段集，6 键）：grammars 四档 + engines/foreign
 * 两档，各自 custom 值（空串 = 未启用走缺省）。档位解析纯函数在 cdnProfiles.ts。
 * foreign 生效语义=切档保存后刷新页面生效（装配级快照）；grammars 切档经 AppShell
 * 订阅 diff 触发 highlightClient 重建；engines 切档经重画派发触发即时生效。 */
export interface CdnSettings {
  grammars: GrammarCdnProfile;
  grammarsCustom: string;
  engines: EngineCdnProfile;
  enginesCustom: string;
  foreign: EngineCdnProfile;
  foreignCustom: string;
}

/** GPL 可选 CAD / 3D 渲染器节（spec 2026-12-29 §5.4）：base 空串 = 禁用；非空须为
 * 以 / 结尾的 https 地址或同源绝对路径 /…/（非 //），校验单源 gplRenderersConfig。 */
export interface GplRenderersSettings {
  base: string;
}

/** Markdown 渲染节（spec D §3.1）：externalImages 外链图片三档（白名单任意档按
 * auto，判定在 sanitize 包 T2 落地）；externalImagesAllowlist 域名白名单（条目
 * 归一纯函数 normalizeMarkdownAllowlist 单源——trim/lowercase/拒空、空白、`/`、
 * `:`/去重保序，端口不参与匹配）。 */
export interface MarkdownSettings {
  externalImages: MarkdownExternalImagePolicy;
  externalImagesAllowlist: string[];
}

export interface Settings {
  themeMode: 'light' | 'dark' | 'system';
  /** 亮/暗模式下各自记忆的外观主题（'default' | 'vscode:…' 内置名 | 'imported:<id>'）；
   * 非 default 时代码槽由外观的 tokenColors 表接管（theme.ts applyAppearance） */
  appearanceLight: string;
  appearanceDark: string;
  /** 亮/暗模式下各自记忆的代码主题（键名需存在于 @bhxch/vviewer-highlight 的 themes.json） */
  codeThemeLight: string;
  codeThemeDark: string;
  excludedPatterns: string[];
  autoRefresh: boolean;
  /** 代码/纯文本视图自动换行（设置中心「代码视图」节、状态栏「换行」开关、Alt+Z）：
   * ViewerPane 经 dispatch 透传初值，运行期变更订阅后在存活实例上 setWordWrap 原地切换 */
  codeWordWrap: boolean;
  /** 计算策略（M6）：auto=远程文件优先远程计算（失败回退本地）；local/remote=显式指定 */
  computePolicy: ComputePolicy;
  diagrams: DiagramsSettings;
  fonts: FontsSettings;
  /** 图标主题节（图标主题 spec §3.1，Task 3）：单选主题 + 出现范围四开关，
   * AppShell 单订阅联动（reactToIconsChange）+ FileIcon 消费。 */
  iconThemes: IconThemesSettings;
  /** 布局节（spec 2026-10-19 布局自由化 §2）：折叠/宽度/chrome 可见性/zen。
   * 类型与白名单在 lib/layout.ts（纯函数可单测）；AppShell 消费。 */
  layout: LayoutSettings;
  /** 存储与数据节（远端下载确认门 spec §6.4，计划 2 Task 5）：远端下载确认阈值。
   * UI 在 SettingsCenter「存储与数据」节；ViewerPane 泵启动前消费。 */
  storage: StorageSettings;
  /** 网络资源 CDN 节（spec C §3.2，Task 3）：三作用面档位 + custom 值 6 键。
   * UI 在 SettingsCenter「网络资源」节（存储与数据之后）；消费面 highlightClient
   * 重建 / cdnEngines host / foreignAssets 覆写（cdnProfiles.ts 解析）。 */
  cdn: CdnSettings;
  /** GPL 可选 CAD / 3D 渲染器节（spec 2026-12-29 §5.4）：可选包自托管目录 base URL
   * （空 = 禁用）。UI 在「网络资源」节；装配期 viewer.ts 经 resolveGplRenderersBase 消费。 */
  gplRenderers: GplRenderersSettings;
  /** 默认渲染器偏好（同一扩展名有多个可用渲染器时）：小写扩展名 → 渲染器 id，
   * '' 或缺省 = 内置默认（注册表扩展名所有者）。改回默认写 ''（mergeDraftOnto 删键
   * 不传播）。UI 在 SettingsCenter「打开方式」节；viewer.ts 注入
   * registry.setPreferenceResolver 消费——id 不是该扩展名候选时自动回落内置默认。 */
  rendererDefaults: Record<string, string>;
  /** 界面语言（i18n 基建 D3）：'zh-CN' 默认（不设 'auto'——CI 浏览器默认 locale
   * en-US 会使全量 e2e 中文锚整体翻转）。AppShell 启动/订阅接线 setLocale 写
   * html[lang]；类型单源 i18n/core 的 LOCALES。UI 在「语言与辅助功能」节。 */
  locale: Locale;
  /** 减少动效（i18n 基建 D11）：三态白名单见 REDUCE_MOTION_VALUES。AppShell 接线
   * 写 html data-reduce-motion（system=移除属性，CSS media 块承接）。 */
  reduceMotion: ReduceMotion;
  /** Markdown 渲染节（spec D §3.1）：外链图片三档 + 域名白名单。UI 在设置中心
   * 「Markdown」节；消费面 sanitize 档位 provider 每渲染现读 loadSettings（T5 装配）。 */
  markdown: MarkdownSettings;
}

const KEY = 'vviewer:settings';
/**
 * 全字段默认值（键集 = Settings 键集，TS 静态锁全键——缺键编译错、多键不可能）。
 * FE-3 起导出：settingsDraft 的白名单 SETTINGS_KEYS 以 Object.keys(DEFAULTS)
 * 派生（键集运行时唯一真相，「新增字段忘登记白名单→导入静默丢字段」不可再发生）；
 * 键序与原手工清单逐键一致（localStorage 落盘字节面零漂移）。
 */
export const DEFAULTS: Settings = {
  themeMode: 'system',
  appearanceLight: 'default',
  appearanceDark: 'default',
  codeThemeLight: 'onelight',
  codeThemeDark: 'serika-dark',
  excludedPatterns: [],
  autoRefresh: true,
  codeWordWrap: false,
  computePolicy: 'auto',
  diagrams: { krokiHost: '', krokiVia: 'client', mermaidTheme: 'auto', modes: {}, renderers: {} },
  fonts: { uiFamily: '', uiSize: 16, codeFamily: '', codeSize: 13 },
  iconThemes: { theme: 'none', scopes: { tree: true, tabs: false, quickOpen: false, search: false } },
  layout: DEFAULT_LAYOUT,
  storage: { remoteDownloadConfirmMb: 512 },
  cdn: { grammars: 'default', grammarsCustom: '', engines: 'default', enginesCustom: '', foreign: 'default', foreignCustom: '' },
  gplRenderers: { base: '' },
  rendererDefaults: {},
  locale: 'zh-CN',
  reduceMotion: 'system',
  markdown: { externalImages: 'manual', externalImagesAllowlist: [] }
};

const POLICIES: readonly ComputePolicy[] = ['auto', 'local', 'remote'];
/** rendererDefaults 键/值形态（normalizeSettings 与 settingsDraft 校验同源）：键为小写
 * 无点扩展名；值为渲染器 id（注册表 id 均为小写连字符形态），'' = 内置默认。 */
export const RENDERER_DEFAULT_EXT_RE = /^[a-z0-9][a-z0-9_+-]*$/;
export const RENDERER_DEFAULT_ID_RE = /^(?:[a-z0-9][a-z0-9-]*)?$/;
/** 字号 clamp 范围（spec §2.1：uiSize 10–28 / codeSize 9–28） */
export const UI_SIZE_RANGE = [10, 28] as const;
export const CODE_SIZE_RANGE = [9, 28] as const;
/** 远端下载确认阈值 clamp 范围（spec §6.4：MB 计，1–4096；默认 512） */
export const STORAGE_MB_RANGE = [1, 4096] as const;

function defaults(): Settings {
  return {
    ...DEFAULTS,
    excludedPatterns: [...DEFAULTS.excludedPatterns],
    diagrams: {
      krokiHost: DEFAULTS.diagrams.krokiHost,
      krokiVia: DEFAULTS.diagrams.krokiVia,
      mermaidTheme: DEFAULTS.diagrams.mermaidTheme,
      modes: { ...DEFAULTS.diagrams.modes },
      renderers: { ...DEFAULTS.diagrams.renderers }
    },
    fonts: { ...DEFAULTS.fonts },
    iconThemes: { theme: DEFAULTS.iconThemes.theme, scopes: { ...DEFAULTS.iconThemes.scopes } },
    layout: { ...DEFAULTS.layout },
    storage: { ...DEFAULTS.storage },
    cdn: { ...DEFAULTS.cdn },
    gplRenderers: { ...DEFAULTS.gplRenderers },
    rendererDefaults: { ...DEFAULTS.rendererDefaults },
    markdown: {
      externalImages: DEFAULTS.markdown.externalImages,
      externalImagesAllowlist: [...DEFAULTS.markdown.externalImagesAllowlist]
    }
  };
}

/** 字号 clamp（脏值 typeof 守卫后四舍五入夹紧；非有限数字归位默认）。导出供面板
 * 字号输入同口径消费（终审 M-2：13.7 → 14，输入侧与白名单侧不再一处取整一处截断） */
export function clampSize(v: unknown, range: readonly [number, number] | readonly number[], dflt: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return dflt;
  return Math.min(range[1]!, Math.max(range[0]!, Math.round(v)));
}

/**
 * markdown 域名白名单归一（spec D §3.1 程序化判定单源，不用单一正则）：入参数组
 * 逐条 string → trim → lowercase → 拒空串/含空白/含 `/`/含 `:`（端口不参与匹配，
 * 见 sanitize 包 T2 判定）→ 去重保序。消费方：normalizeSettings、settingsDraft
 * validateSettings（逐条归一前后一致性裁决）与 MarkdownSection 添加条目预归一。
 */
export function normalizeMarkdownAllowlist(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') continue;
    const t = item.trim().toLowerCase();
    if (t === '' || /\s/.test(t) || t.includes('/') || t.includes(':')) continue;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * 白名单规范化（loadSettings 的唯一实现体，Task 2 起导出共享）：未知键原样
 * 透传不剔除（历史行为——settings.test.ts 锁定），已知字段逐个校验/归位/clamp。
 * 消费方：loadSettings（localStorage 读回）与 settingsDraft.ts 的
 * replaceImported/applyJson（导入与 JSON 视图的同一规范化语义）。
 */
export function normalizeSettings(partial: Record<string, unknown>): Settings {
  const s = { ...defaults(), ...(partial as Partial<Settings>) };
  // computePolicy 白名单校验：旧版本/手改 localStorage 的非法值回落默认
  if (!POLICIES.includes(s.computePolicy)) s.computePolicy = DEFAULTS.computePolicy;
  if (typeof s.codeWordWrap !== 'boolean') s.codeWordWrap = DEFAULTS.codeWordWrap;
  // locale/reduceMotion 枚举白名单（i18n 基建 D3/D11）：枚举外脏值（含 JSON 非字符串
  // 脏值——includes 对任意类型安全）字段级归位默认（zh-CN/system=既有现状语义，
  // 既有用户零迁移）
  if (!LOCALES.includes(s.locale)) s.locale = DEFAULTS.locale;
  if (!REDUCE_MOTION_VALUES.includes(s.reduceMotion)) s.reduceMotion = DEFAULTS.reduceMotion;
  // 外观槽格式白名单（spec 2026-10-12 §2.3）：'default' 或 'vscode:'/'imported:'
  // 前缀；存在性校验（内置名单/imported id）由注入期 warn+回退兜底，此处只挡格式
  for (const key of ['appearanceLight', 'appearanceDark'] as const) {
    const v = s[key];
    // typeof 守卫前置：非字符串脏值（如 JSON 里的数字）走字段级归位，
    // 否则 startsWith 抛 TypeError 被外层 try/catch 兜成整体回落 defaults()
    if (typeof v !== 'string' || (v !== 'default' && !v.startsWith('vscode:') && !v.startsWith('imported:'))) {
      s[key] = DEFAULTS[key];
    }
  }
  // diagrams 节白名单（spec §2.1）：host 必须 http(s):// 或空；krokiVia 二枚举
  //（spec §8.3，脏值归位 client=直发现状）；mermaidTheme 六值白名单（spec §9.2，
  // 脏值归位 'auto'=跟随亮暗现状）；modes 键须在注册表、值须五枚举（'official'
  // 官方服务器档，2026-10-30——注册表能力门控面由设置 UI 按 officialServer 旗标出
  // option，白名单只挡枚举外值，与 'server' 同款先例）；
  // renderers（spec §9.1）键须在注册表、值须命中该类型注册表 renderers 选择面
  //（per-type 数据驱动而非扁平枚举——hpcc 仅 graphviz 合法），非法键值剔除=默认 viz-js
  const d = s.diagrams ?? DEFAULTS.diagrams;
  s.diagrams = {
    krokiHost: typeof d.krokiHost === 'string' && /^https?:\/\//.test(d.krokiHost) ? d.krokiHost : '',
    krokiVia: d.krokiVia === 'server' ? 'server' : 'client',
    mermaidTheme: MERMAID_THEME_VALUES.includes(d.mermaidTheme as MermaidTheme | 'auto')
      ? (d.mermaidTheme as MermaidTheme | 'auto')
      : 'auto',
    modes: Object.fromEntries(
      Object.entries(typeof d.modes === 'object' && d.modes !== null ? d.modes : {}).flatMap(([k, v]): [string, DiagramMode][] => {
        const t = resolveDiagramType(k);
        return t && (v === 'local' || v === 'kroki' || v === 'server' || v === 'official' || v === 'source') ? [[k, v]] : [];
      })
    ),
    renderers: Object.fromEntries(
      Object.entries(typeof d.renderers === 'object' && d.renderers !== null ? d.renderers : {}).flatMap(([k, v]): [string, string][] => {
        const t = resolveDiagramType(k);
        return typeof v === 'string' && t?.renderers?.includes(v) ? [[k, v]] : [];
      })
    )
  };
  // fonts 节白名单（字体系统 spec §2.1）：family 非字符串归空栈；字号 clamp
  //（uiSize 10–28 / codeSize 9–28），脏 JSON 字段级归位不抛
  const f = s.fonts ?? DEFAULTS.fonts;
  s.fonts = {
    uiFamily: typeof f.uiFamily === 'string' ? f.uiFamily : DEFAULTS.fonts.uiFamily,
    uiSize: clampSize(f.uiSize, UI_SIZE_RANGE, DEFAULTS.fonts.uiSize),
    codeFamily: typeof f.codeFamily === 'string' ? f.codeFamily : DEFAULTS.fonts.codeFamily,
    codeSize: clampSize(f.codeSize, CODE_SIZE_RANGE, DEFAULTS.fonts.codeSize)
  };
  // iconThemes 节白名单（图标主题 spec §3.1，Task 3）：theme 三态白名单（'none'/
  // 'seti'/'imported:' 前缀，脏值归 'none' = 无图标现状语义，仿 appearance 槽的
  // 格式白名单口径）；scopes 四键逐键布尔化归位（未知键剔除不落盘、非布尔归位
  // 默认——同 fonts 节「脏 JSON 字段级归位不抛」口径）
  const it = typeof s.iconThemes === 'object' && s.iconThemes !== null ? s.iconThemes : DEFAULTS.iconThemes;
  // scopes 二级防御（节脏值 42 后 it.scopes 为 undefined 不可再取键）：非对象回落
  // 默认同型值（false 分支不落 {}，免联合类型属性访问报错）
  const its = typeof it.scopes === 'object' && it.scopes !== null ? it.scopes : DEFAULTS.iconThemes.scopes;
  s.iconThemes = {
    theme:
      it.theme === 'none' || it.theme === 'seti' || (typeof it.theme === 'string' && it.theme.startsWith('imported:'))
        ? (it.theme as IconThemesSettings['theme'])
        : DEFAULTS.iconThemes.theme,
    scopes: {
      tree: typeof its.tree === 'boolean' ? its.tree : DEFAULTS.iconThemes.scopes.tree,
      tabs: typeof its.tabs === 'boolean' ? its.tabs : DEFAULTS.iconThemes.scopes.tabs,
      quickOpen: typeof its.quickOpen === 'boolean' ? its.quickOpen : DEFAULTS.iconThemes.scopes.quickOpen,
      search: typeof its.search === 'boolean' ? its.search : DEFAULTS.iconThemes.scopes.search
    }
  };
  // layout 节白名单（布局自由化 spec §2）：字段级归位 + 宽度 clamp，
  // 校验数学在 lib/layout.ts sanitizeLayout（可单测），此处只接线
  s.layout = sanitizeLayout(s.layout);
  // storage 节白名单（远端下载确认门 spec §6.4，计划 2 Task 5）：阈值 MB 计
  // clamp 1–4096（脏 JSON 字段级归位默认 512，同 fonts 字号口径）；节脏值回落
  // 默认形态，不拖垮其余字段
  const st = typeof s.storage === 'object' && s.storage !== null ? s.storage : DEFAULTS.storage;
  s.storage = {
    remoteDownloadConfirmMb: clampSize(st.remoteDownloadConfirmMb, STORAGE_MB_RANGE, DEFAULTS.storage.remoteDownloadConfirmMb)
  };
  // cdn 节白名单（spec C §3.2，Task 3）：grammars 四档 / engines·foreign 两档枚举
  // 归位 default（现状语义=构建期 env 注入）；custom 值非字符串归空串，字符串值
  // 形态校验（grammarsCustom 多基逐基 /grammars/ 结尾 / engines·foreignCustom 以 /
  // 结尾 https URL）失败归空串（=未启用走缺省，防手改 localStorage 注入畸形 URL）——
  // 校验单源 cdnProfiles（grammarsMultiBaseOk/enginesHostOk，可单测）。UI 错误态与
  // settingsDraft 白名单镜像同口径。
  const cd = typeof s.cdn === 'object' && s.cdn !== null ? s.cdn : DEFAULTS.cdn;
  s.cdn = {
    grammars: GRAMMAR_CDN_PROFILES.includes(cd.grammars) ? cd.grammars : DEFAULTS.cdn.grammars,
    grammarsCustom: typeof cd.grammarsCustom === 'string' && grammarsMultiBaseOk(cd.grammarsCustom) ? cd.grammarsCustom : '',
    engines: ENGINE_CDN_PROFILES.includes(cd.engines) ? cd.engines : DEFAULTS.cdn.engines,
    enginesCustom: typeof cd.enginesCustom === 'string' && enginesHostOk(cd.enginesCustom) ? cd.enginesCustom : '',
    foreign: ENGINE_CDN_PROFILES.includes(cd.foreign) ? cd.foreign : DEFAULTS.cdn.foreign,
    foreignCustom: typeof cd.foreignCustom === 'string' && enginesHostOk(cd.foreignCustom) ? cd.foreignCustom : ''
  };
  // gplRenderers 节白名单（spec 2026-12-29 §5.4）：base 须为字符串且经 gplRenderersBaseOk
  //（空串=禁用；非空须以 / 结尾的 https 地址或同源绝对路径 /…/，非 //），非法/脏类型
  // 归空串（=禁用，防手改 localStorage 注入畸形 URL）；校验单源 gplRenderersConfig。
  const gp = typeof s.gplRenderers === 'object' && s.gplRenderers !== null ? s.gplRenderers : DEFAULTS.gplRenderers;
  s.gplRenderers = {
    base: typeof gp.base === 'string' && gplRenderersBaseOk(gp.base) ? gp.base : ''
  };
  // rendererDefaults 白名单：只挡形态（键小写扩展名、值渲染器 id 或 ''），不查注册表——
  // 该 id 能否渲染该扩展名由 registry.byExtension 消费时裁决（非候选回落所有者），
  // settings 不依赖渲染器装配；节脏值回落空表，不拖垮其余字段
  const rd = s.rendererDefaults;
  s.rendererDefaults = Object.fromEntries(
    Object.entries(typeof rd === 'object' && rd !== null && !Array.isArray(rd) ? rd : {}).flatMap(([k, v]): [string, string][] =>
      RENDERER_DEFAULT_EXT_RE.test(k) && typeof v === 'string' && RENDERER_DEFAULT_ID_RE.test(v) ? [[k, v]] : []
    )
  );
  // markdown 节白名单（spec D §3.1）：externalImages 三档枚举（枚举外/脏类型归位
  // 'manual'=逐张确认现状语义，字段级归位不拖垮同节其余字段）；allowlist 逐条
  // normalizeMarkdownAllowlist（trim→lowercase→拒空/空白/':'/'/'→去重保序），
  // 归一纯函数单源（settingsDraft 校验镜像与 MarkdownSection 输入预归一同源消费）
  const md = typeof s.markdown === 'object' && s.markdown !== null ? s.markdown : DEFAULTS.markdown;
  s.markdown = {
    externalImages: MARKDOWN_EXTERNAL_IMAGE_POLICIES.includes(md.externalImages)
      ? md.externalImages
      : DEFAULTS.markdown.externalImages,
    externalImagesAllowlist: normalizeMarkdownAllowlist(md.externalImagesAllowlist)
  };
  return s;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    return normalizeSettings(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return defaults();
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
  notify(s);
}

// ---------- 变更订阅（BUG-05 前置基建） ----------
// 普通 .ts 不能用 runes（计划已核实文件后缀），以回调集合实现发布订阅：
// saveSettings 落盘后同步通知；AppShell 等订阅方据此刷新响应式副本。

type SettingsListener = (s: Settings) => void;

const listeners = new Set<SettingsListener>();

/**
 * 订阅设置变更（saveSettings 触发）；返回退订函数。
 * 回调收到的是深一层的副本（excludedPatterns 数组、diagrams.modes 均拷贝），
 * 订阅方改动不回灌。
 */
export function onSettingsChanged(cb: SettingsListener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function notify(s: Settings): void {
  for (const cb of listeners) {
    cb({
      ...s,
      excludedPatterns: [...s.excludedPatterns],
      diagrams: { ...s.diagrams, modes: { ...s.diagrams.modes }, renderers: { ...s.diagrams.renderers } },
      fonts: { ...s.fonts },
      iconThemes: { theme: s.iconThemes.theme, scopes: { ...s.iconThemes.scopes } },
      layout: { ...s.layout },
      storage: { ...s.storage },
      cdn: { ...s.cdn },
      gplRenderers: { ...s.gplRenderers },
      rendererDefaults: { ...s.rendererDefaults },
      markdown: { ...s.markdown, externalImagesAllowlist: [...s.markdown.externalImagesAllowlist] }
    });
  }
}
