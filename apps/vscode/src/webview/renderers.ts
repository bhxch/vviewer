// renderers.ts — VSCode 渲染器安装序（**单一来源**）。
//
// 为什么单源（评审 important ③）：custom editor 的 `selector`（扩展接管哪些扩展名）与
// 运行时注册表（打开时哪个渲染器认领）**必须同源**——认领面大于 selector → 用户双击
// 某扩展名不接管；小于 selector → 接管后无渲染器（错误卡片）。
//
// 此前安装序在**三处**各抄一份（webview 装配层 / selector 生成脚本 / 单测）→ 只在装配层
// 加一个渲染器，selector 静默缺该扩展名且无测试变红。本模块把安装序收成一处，装配层与
// 生成脚本共用；`apps/vscode/test/extensions.test.ts` 以「装配层实际注册表 vs 生成脚本
// 输出」做跨文件守卫。
//
// 装序铁律：**专有渲染器先于 generated 兜底安装**（`installFallbackExtensions` 遇已认领
// 扩展名即跳过——`md`/`markdown` 归 markdown 渲染器、`html`/`htm` 归 html 渲染器；
// code 渲染器显式不认领这两类）。
//
// Task 9（spec 2026-12-24 §5.8）：补齐 archive / Office 三件套 / diagramFile；foreign 20 组
// 由 Task 10 插在 diagramFile 之后、code 之前（槽位已按 web 端 viewer.ts 同序预留）。
import {
  createRegistry,
  GENERATED_EXTENSIONS,
  type Registry,
  type Renderer
} from '@bhxch/vviewer-core';
import { codeRenderer } from '@bhxch/vviewer-render-text';
import {
  createDiagramFileRenderers,
  type DiagramFileRenderOpts
} from '@bhxch/vviewer-render-text/diagramFile';
import { htmlRenderer } from '@bhxch/vviewer-render-text/html';
import { jsonlRenderer } from '@bhxch/vviewer-render-text/jsonl';
import { markdownRenderer } from '@bhxch/vviewer-markdown';
import { imageRenderer } from '@bhxch/vviewer-render-media';
import { avRenderer } from '@bhxch/vviewer-render-media/av';
import { pdfRenderer } from '@bhxch/vviewer-render-doc';
import { docxRenderer } from '@bhxch/vviewer-render-doc/docx';
import { xlsxRenderer } from '@bhxch/vviewer-render-doc/xlsx';
import { pptxRenderer } from '@bhxch/vviewer-render-doc/pptx';
import { hexRenderer } from '@bhxch/vviewer-render-binary';
import { archiveRenderer } from '@bhxch/vviewer-render-archive';
import type { NestedDispatch } from '@bhxch/vviewer-render-foreign';
import { withLocalizedLabel } from './rendererLabels';

/** diagramFile server 档 remoteCall 类型（同包 `DiagramFileRenderOpts['remoteCall']`） */
export type DiagramFileRemoteCall = NonNullable<DiagramFileRenderOpts['remoteCall']>;

/** VSCode 注册表装配依赖（Task 10 的 foreignNestedDispatch 与 Task 9 的 diagramFile remoteCall） */
export interface VscodeRegistryDeps {
  /** foreign 嵌套附件分派（Task 10 接线；Task 9 仅保留接口槽位） */
  foreignNestedDispatch?: NestedDispatch;
  /** diagramFile server 档 remoteCall（扩展无服务端——缺省不注入，server 档回落既有链） */
  diagramFileRemoteCall?: DiagramFileRemoteCall;
}

/**
 * 静态内置渲染器集（安装序即数组序）——diagramFile 29 型由 `createDiagramFileRenderers`
 * 先于本表安装；foreign 20 组由 Task 10 插在 diagramFile 之后（本表之前）。
 */
export const VSCODE_RENDERERS: readonly Renderer[] = [
  codeRenderer,
  markdownRenderer,
  htmlRenderer,
  imageRenderer,
  avRenderer,
  pdfRenderer,
  docxRenderer,
  xlsxRenderer,
  pptxRenderer,
  hexRenderer,
  archiveRenderer,
  jsonlRenderer
];

/** 在给定注册表上安装完整 VSCode 渲染器集 + generated 兜底（装配层与 selector 生成共用） */
export function installVscodeRenderers(registry: Registry, deps: VscodeRegistryDeps = {}): void {
  // label 目录键化包装（L1 族①，web 侧 viewer.ts install 包装点同款）：内置渲染器
  // label 经 webview/rendererLabels.ts 的 get label() getter 从目录派生（读取时刻
  // 求值），en locale 下错误卡 open-as 动作钮不再中英混排；未命中键表的渲染器
  // 原样透传。
  const install = (renderer: Renderer): void => registry.install(withLocalizedLabel(renderer));

  // diagramFile 29 型置顶：installFallbackExtensions 按「专有先注册、generated 补空位」
  // 跳过已认领扩展名，顺序颠倒则 code 的 generated 补空位先行认领 dot/mermaid/mmd/
  // bpmn/dbml 等（均在 GENERATED_EXTENSIONS 内）。remoteCall 由装配层注入；扩展无
  // 服务端时缺省 undefined → server 档按既有链回落 local/kroki/source（diagramFile）。
  for (const renderer of createDiagramFileRenderers({ remoteCall: deps.diagramFileRemoteCall })) {
    install(renderer);
  }

  // Task 10 插槽：foreign 桥接渲染器（createForeignFileRenderers）在此安装——须先于
  // code/hex 抢注 eml/wasm 等扩展名（web 端 viewer.ts 同序）。

  for (const renderer of VSCODE_RENDERERS) install(renderer);

  // Office 三件套的包内定义为「候选声明」（extensions: [] + altExtensions：.docx/.xlsx/
  // .pptx 在 web 端归 foreign 组所有者，core 简化视图作为替代候选）。VSCode 在 foreign
  // 未安装（Task 9）时须把三者补为扩展名所有者，否则 selector 不接管、样本无法分派到
  // core 渲染器；Task 10 的 foreign 先注册后本步自动 skip（保持 web 同序内置默认）。
  for (const renderer of [docxRenderer, xlsxRenderer, pptxRenderer]) {
    const exts = renderer.altExtensions ?? [];
    if (exts.length > 0) registry.installFallbackExtensions(renderer.id, exts);
  }

  registry.installFallbackExtensions('code', GENERATED_EXTENSIONS);
}

/** 建一个装了完整 VSCode 渲染器的注册表（装配层与 selector 生成共用） */
export function createVscodeRegistry(deps: VscodeRegistryDeps = {}): Registry {
  const registry = createRegistry();
  installVscodeRenderers(registry, deps);
  return registry;
}

/** 旧名兼容别名（== `createVscodeRegistry()`；selector 脚本与旧测试零改或更新为显式调用） */
export function createMvpRegistry(): Registry {
  return createVscodeRegistry();
}
