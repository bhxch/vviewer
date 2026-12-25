// diagramEngines.ts — 本地图表引擎适配（spec §2.1 启用集 + §2.6 standalone 形态）。
// API 用法对齐 markpad src/lib/localRenderers.ts；全部动态 import（不进主包），
// import 失败不缓存负结果（允许重试）。CDN 直链四类委派 cdnEngines.ts（spec §6）。
// MermaidTheme（spec 2026-10-23 §9.2 Task 7）：五值为 mermaid 原生主题枚举
//（initialize { theme } 直透）；settings.diagrams.mermaidTheme 的 'auto'（跟随
// 亮暗）在 app 侧解析为本联合，render-text 侧只见具体值。
import { diagramError } from '../errors';
import type { OfflineCdnEngines } from './offlineEngines';

export const MERMAID_THEMES = ['default', 'dark', 'neutral', 'forest', 'base'] as const;
export type MermaidTheme = (typeof MERMAID_THEMES)[number];

let mermaidSeq = 0;

/** mermaid 单入口（全仓唯一 import('mermaid') 点）：失败抛错由分发层降级。
 * L6 Task 5 码化：md 围栏域经 kroki 回退链吸收（内部控制流，Task 4
 * diagram-server-no-svg 先例）、文件域经 diagramFile reasonText 缝求值（T4 已接缝）
 * ——zh 译文 = catalogs `errors.diagram.mermaid-load-failed`（原中文串逐字节等价）。 */
async function renderMermaid(source: string, theme: MermaidTheme): Promise<string> {
  const mermaid = await import('mermaid').then((m) => m.default).catch(() => null);
  if (!mermaid) throw diagramError('diagram.mermaid-load-failed');
  mermaid.initialize({ startOnLoad: false, theme });
  const { svg } = await mermaid.render(`md-mermaid-${(mermaidSeq += 1)}`, source);
  return svg;
}

/** graphviz 本地引擎（spec 2026-10-23 §9.1 双渲染器）：renderer==='hpcc' 走
 * @hpcc-js/wasm-graphviz（在线 CDN 直链，离线变体按 offlineEngines 本地加载；cdnEngines
 * 恒懒加载不进主 chunk）；缺省/其余值走既有 @viz-js/viz 路径——默认
 * settings.diagrams.renderers 为空 → rendererOf 返回 undefined → viz，渲染结果零变化。 */
async function renderGraphviz(
  source: string,
  renderer?: string,
  host?: string,
  offlineEngines?: OfflineCdnEngines
): Promise<string> {
  if (renderer === 'hpcc') {
    return (await import('./cdnEngines')).renderGraphvizHpcc(source, host, offlineEngines);
  }
  const viz = await import('@viz-js/viz');
  const inst = await viz.instance();
  return inst.renderSVGElement(source).outerHTML;
}

async function renderNomnoml(source: string): Promise<string> {
  const nomnoml = await import('nomnoml');
  return nomnoml.renderSvg(source);
}

async function renderMathFence(source: string): Promise<string> {
  const katex = (await import('katex').catch(() => null))?.default;
  // math 无 krokiType：加载失败直上 md 围栏图内失败卡（pipeline
  // markdownDiagramErrorText 缝求值，宿主注入 errorMessageOf）——L6 Task 5 码化
  if (!katex) throw diagramError('diagram.katex-load-failed');
  return katex.renderToString(source, { displayMode: true, throwOnError: true });
}

export type DiagramEngineId =
  | 'mermaid'
  | 'graphviz'
  | 'nomnoml'
  | 'math'
  | 'svgbob'
  // CDN 直链八类（spec §6/§10）：实现另置 cdnEngines.ts（jsdelivr +esm 精确版本），
  // 经下方 switch 动态 import 委派——cdnEngines 恒懒加载不进主 chunk
  | 'excalidraw'
  | 'bpmn'
  | 'vega'
  | 'vegalite'
  | 'wavedrom'
  | 'bytefield'
  | 'dbml'
  | 'd2';

/** svgbob wasm 引擎（spec §7）：glue 构建期生成（gen:svgbob-wasm），init 幂等缓存。 */
let svgbobInit: Promise<{ render: (s: string) => string }> | null = null;
async function renderSvgbob(source: string): Promise<string> {
  svgbobInit ??= import('./svgbob-wasm-gen/svgbob_wasm.js').then(async (m) => {
    await m.default();
    return m;
  }).catch((e: unknown) => { svgbobInit = null; throw e; });
  const mod = await svgbobInit;
  return mod.render(source);
}

export async function renderDiagramEngine(
  engine: DiagramEngineId,
  source: string,
  opts?: {
    mermaidTheme?: MermaidTheme;
    renderer?: string;
    host?: string;
    /** 离线本地引擎配置（Task 15 web / Task 13 VSCode）；缺省 = 既有 CDN 直链 */
    offlineEngines?: OfflineCdnEngines;
  }
): Promise<string> {
  switch (engine) {
    case 'mermaid':
      return renderMermaid(source, opts?.mermaidTheme ?? 'default');
    case 'graphviz':
      return renderGraphviz(source, opts?.renderer, opts?.host, opts?.offlineEngines);
    case 'nomnoml':
      return renderNomnoml(source);
    case 'math':
      return renderMathFence(source);
    case 'svgbob':
      return renderSvgbob(source);
    // CDN 直链引擎族（spec C §3.2，Task 3）：host 透传（缺省 jsdelivr；custom 档经
    // diagramOptions.cdnEnginesHost 注入，settings.cdn.engines 两字段 diff 派发的
    // 重画通道触发即时生效）。本地引擎族（mermaid/graphviz/nomnoml/math/svgbob）
    // 不受 host 影响。
    case 'excalidraw':
      return (await import('./cdnEngines')).renderExcalidrawCdn(source, opts?.host, opts?.offlineEngines);
    case 'bpmn':
      return (await import('./cdnEngines')).renderBpmnCdn(source, opts?.host, opts?.offlineEngines);
    case 'vega':
    case 'vegalite':
      return (await import('./cdnEngines')).renderVegaCdn(source, opts?.host, opts?.offlineEngines);
    case 'wavedrom':
      return (await import('./cdnEngines')).renderWavedromCdn(source, opts?.host, opts?.offlineEngines);
    case 'bytefield':
      return (await import('./cdnEngines')).renderBytefieldCdn(source, opts?.host, opts?.offlineEngines);
    case 'dbml':
      return (await import('./cdnEngines')).renderDbmlCdn(source, opts?.host, opts?.offlineEngines);
    case 'd2':
      return (await import('./cdnEngines')).renderD2Cdn(source, opts?.host, opts?.offlineEngines);
  }
}

/** 就地重渲染 mermaid 容器（外观主题联动）：成功 true；失败保留旧图 false。 */
export async function renderMermaidInto(container: Element, source: string, theme: MermaidTheme): Promise<boolean> {
  try {
    const svg = await renderMermaid(source, theme);
    container.innerHTML = svg;
    return true;
  } catch {
    return false;
  }
}
