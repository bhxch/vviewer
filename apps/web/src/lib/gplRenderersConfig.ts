// gplRenderersConfig.ts — GPL 可选 CAD / 3D 渲染器宿主绑定表与 base URL 校验
// （spec 2026-12-29-gpl-optional-cad-3d-renderers-design.md §5.3）。纯 .ts、零
// $app/零 DOM/零 store import：settings 归一、装配期读取、loader manifest 校验与
// vitest 直测共享同一份常量与校验规则。
import rawSpecs from './gplRenderersSpecs.json';

export type GplRendererKind = 'cad' | 'model';

export interface GplRendererSpec {
  readonly kind: GplRendererKind;
  readonly id: 'foreign-cad' | 'foreign-model';
  readonly entry: string;
  readonly exportName: 'cadRenderer' | 'modelRenderer';
  readonly labelKey: 'viewer.renderer.foreign-cad' | 'viewer.renderer.foreign-model';
  readonly extensions: readonly string[];
}

/** 默认 base（空串 = 禁用，不发起任何可选包请求）。 */
export const GPL_RENDERERS_DEFAULT_BASE = '';

/** 渲染器 kind 固定顺序（manifest 整包成对契约，恰为 cad + model）。 */
export const GPL_RENDERER_KINDS: readonly ['cad', 'model'] = ['cad', 'model'];

/**
 * 宿主绑定表（由 gplRenderersSpecs.json 单源驱动，字段名映射 export → exportName）。
 * 与可选包 manifest 校验同源：键集、id、extensions、entry、export 逐字段比对。
 */
export const GPL_RENDERER_SPECS: readonly GplRendererSpec[] = GPL_RENDERER_KINDS.map((kind) => {
  const spec = rawSpecs[kind];
  return {
    kind,
    id: spec.id as GplRendererSpec['id'],
    entry: spec.entry,
    exportName: spec.export as GplRendererSpec['exportName'],
    labelKey: spec.labelKey as GplRendererSpec['labelKey'],
    extensions: spec.extensions
  };
});

/**
 * base URL 合法性：空串合法（禁用）；非空不得含空白；同源绝对路径须 `/…/`、非
 * `//` 协议相对且不含 `?`/`#`/反斜杠；其余须为 https URL（有 hostname、无 userinfo、无 query/hash、
 * pathname 以 `/` 结尾且原串以 `/` 结尾）。
 */
export function gplRenderersBaseOk(value: string): boolean {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  if (/\s/.test(value)) return false;
  if (value.startsWith('/')) {
    return !/^\/\//.test(value) && !/[?#\\]/.test(value) && value.endsWith('/');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.hostname !== '' &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === '' &&
    url.pathname.endsWith('/') &&
    value.endsWith('/')
  );
}

/** 归一：非字符串 → ''；trim 后空 → ''；合法保留（要求已带尾斜杠）→ 否则 ''。 */
export function normalizeGplRenderersBase(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const value = raw.trim();
  if (value === '') return '';
  return gplRenderersBaseOk(value) ? value : '';
}

/** 从 settings.gplRenderers.base 读取并归一（非法手改值归空 = 禁用）。 */
export function resolveGplRenderersBase(settings: { gplRenderers: { base: string } }): string {
  return normalizeGplRenderersBase(settings?.gplRenderers?.base);
}
