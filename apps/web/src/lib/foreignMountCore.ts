// foreignMountCore.ts — 共享 foreign 渲染器挂载核心（从 foreignRenderers.ts 抽出，
// 20 组既有 foreign 渲染器与 GPL 可选渲染器共用）。
//
// 承载：@file-viewer/core 懒加载与全局资产基座状态（coreModule/appliedAssetBase）、
// 顶层 mount 串行队列（mountQueueTail）与嵌套 target 豁免（nestedForeignTargets）、
// 组内 dispatcher 装配、mount 体（handler 调用 + zoom 接线 + 基座切换/恢复 + dispose）。
// 共享状态全部模块级单例——20 组与 GPL 可选组共享同一 core 实例、同一基座簿记与同一
// 串行队列，跨组基座切换不交叉。
//
// 组内 mount 装配：懒加载 core + 渲染器插件（各一次），按 definitions×handlers 建
// 组内 dispatcher；mount 时扩展名取 handler 直调。context 形态依探针（contracts/
// types.d.ts FileRenderContext）：filename/sourceFile/signal + renderNestedBuffer——
// 嵌套回调适配为 ForeignMountArgs.renderNested（计划 2 契约面），返回 undefined
// 安全（core disposeFileViewerRendered(undefined) no-op，宿主随外层实例统一销毁）。
//
// 资产基座（计划 3 Task 3，T2 探针裁决）：权威机制 = core 全局
// setDefaultFileViewerAssetBaseUrl，per-mount options 形态作废。装配级一次（幂等
// 护栏）：首个组 dispatcher 建成时把解析链首层基座设为全局缺省；此后 mount 期按
// 组的资产包归属切换（终审修复 I1：基座切换+handler 调用整体入全局队列按序执行，
// 见下「mount 串行队列」注——「setter+handler 同步块 run-to-completion 原子」仅
// 对 9/10 组的同步前奏成立，spreadsheet 组强制串行）。
// ForeignMountArgs.assetBaseUrl 透传契约保留（bridge 测试锚）但装配不填——
// setter 已权威，透传留作外部注入缝。
import {
  disposeForeignRendered,
  type ForeignMount,
  type ForeignMountArgs,
  type ForeignMountResult
} from '@bhxch/vviewer-render-foreign';
import { wireForeignZoom } from './foreignZoom';
import { translate as t } from './i18n/core';
// type-only：编译期擦除，零运行时 chunk 影响
import type {
  FileRenderContext,
  FileRenderHandler,
  FileViewerRenderedInstance,
  FileViewerRendererDispatcher,
  FileViewerRendererPlugin,
  RendererDefinition
} from '@file-viewer/core';

export type ForeignPlugin = FileViewerRendererPlugin<FileRenderHandler<FileViewerRenderedInstance, HTMLDivElement>>;
type ForeignHandler = ForeignPlugin['handlers'] extends readonly (infer E)[] | undefined ? (E extends { handler: infer F } ? F : never) : never;
type ForeignDispatcher = FileViewerRendererDispatcher<ForeignHandler>;

/** 由文件名取小写扩展名（registry 归一语义同款：小写无点）。 */
export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

/**
 * Uint8Array → ArrayBuffer：恒拷贝。foreign handler 侧可能滞留/转交该 buffer
 * （解析器闭包持有、wasm 侧转移），绝不与 dispatcher 持有的全量 buffer 共享底层
 * ArrayBuffer——重渲染/open-as 重入的字节面不受 mount 侧破坏。收窄标注运行时
 * 不变量：vviewer 管线字节恒为 ArrayBuffer backed（store.read/物化泵产出）。
 */
function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

/** renderNestedBuffer 的 type 实参为裸扩展名（探针：email 传 getAttachmentExtension、
 * openDocument 传 odt/odp/rtf）——合成文件名供分派/下载兜底使用。空/空白 type
 * （T2 评审 M2：'attachment.' 尾点非法文件名）回落裸 'attachment'。导出仅测试锚用，
 * 装配面不另消费。 */
export function nestedName(type: string): string {
  const raw = type.trim();
  if (raw.includes('.')) return raw;
  const ext = raw.toLowerCase();
  return ext ? `attachment.${ext}` : 'attachment';
}

/**
 * 文件名化：取 basename（'/'、'\' 分隔符之后的部分），拒空/纯空白/'.'/'..'。
 * 派发名与下载落盘名共用此口径——落盘名含路径成分会让浏览器按目录语义落盘，
 * 派发名含路径成分会把 'z/evil' 这类后缀派成扩展名（registry 无此扩展名 →
 * 白白绕一圈路由）。导出仅测试锚用，装配面经 nestedDispatchName 消费。
 */
export function fileNameOnly(raw: string | undefined): string {
  if (raw === undefined) return '';
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  const base = trimmed.split(/[\\/]/).pop() ?? '';
  if (base === '' || base === '.' || base === '..') return '';
  return base;
}

/**
 * 嵌套派发名（= 路由依据 + 下载兜底落盘名）：
 * - 优先取上游 renderNestedBuffer 第 4 参 context.filename 里的附件**原名**
 *   （上游 email 渲染器把原名放在该参：`{ ...context, filename: attachment.name }`
 *   —— dist email.js:526-533；此前适配器只取三参、原名被丢弃，落盘名退化为
 *   扩展名派生的 'attachment.<ext>'，FOM-EX-08）；
 * - 原名须文件名化（fileNameOnly）： basename + 拒 '.'/'..'/空——防合成名携带
 *   路径成分（PAT-EX-01：恶意附件名 'x.z/evil' 不得派成扩展名 'z/evil'、
 *   不得落成 'attachment.z/evil'）；
 * - 原名不可用（缺失/纯空白/仅路径成分）时回落扩展名派生名 nestedName(type)，
 *   该派生名同样经文件名化（type 形如 'z/evil' 的恶意后缀不带出路径成分）。
 *
 * 派发名同时是嵌套派发的 source.name（viewer.ts:104-107）——错误卡的
 * '.vv-error-meta' 亦随之显示原名。
 */
export function nestedDispatchName(type: string, rawName?: string): string {
  const fromRaw = fileNameOnly(rawName);
  if (fromRaw !== '') return fromRaw;
  return fileNameOnly(nestedName(type)) || 'attachment';
}

let coreModule: typeof import('@file-viewer/core') | null = null;
let appliedAssetBase: string | null = null;

function applyForeignAssetBase(base: string): void {
  if (!coreModule || appliedAssetBase === base) return;
  coreModule.setDefaultFileViewerAssetBaseUrl(base);
  appliedAssetBase = base;
}

// ---- mount 串行队列（终审修复 I1：spreadsheet 组基座切换交叉窗口）----
//
// renderer-spreadsheet dist 的 handler 首语句 `await loadEVirtTable(documentRef)`
// 先于 xlsx worker URL 解析——窗口内另一组 mount 切走全局基座 → xlsx worker URL
// 挂错包 → 404 降级主线程。其余 9 组 handler 在同步前奏内即完成 worker/wasm URL
// 解析（JS run-to-completion 使「基座切换+前奏」天然原子，本就安全）；spreadsheet
// 组窗口跨 await，必须串行。修法：顶层 mount 的「基座切换+handler 调用（含等待）」
// 整体入全局队列按序执行——任何组的切换-解析窗互不交叉。
//
// 嵌套豁免（死锁防线）：foreign handler 会 await context.renderNestedBuffer（email
// 附件预览 dist 实测 await）→ nestedDispatch → 可再入 foreign mount（eml 内嵌
// eml/odt 等，spec §6.4 深度限 3 的设计面）。嵌套调用发生时队列必被祖先 mount
// 任务占据，再入队即死锁——renderNestedBuffer（嵌套分派唯一入口）登记 target，
// mount 入口识别嵌套 target 即内联执行（祖先任务占队期间无其他顶层任务可交叉，
// 内联任务结束在 finally 恢复祖先基座）。并发兄弟嵌套同时跨组的基座交叉为已知
// 残余边界（email 附件预览 UI 单激活槽实测互斥，不叠加）。
const nestedForeignTargets = new WeakSet<HTMLElement>();
let mountQueueTail: Promise<unknown> = Promise.resolve();

export interface ForeignGroupMountSpec {
  id: string;
  load: () => Promise<ForeignPlugin>;
  /** 扩展名 → 该次 mount 需切换到的资产基座（null = 保持当前基座不动；省略等价恒 null） */
  assetBaseFor?: (ext: string) => string | null;
  /** 装配级缺省基座（首次装配写入全局基座；mount finally 恢复兜底值） */
  assemblyBase: () => string;
  /** 核心 import 之后、load 之前的宿主预备钩子（GPL 可选包写 host core 全局槽） */
  prepareHost?: (core: typeof import('@file-viewer/core')) => Promise<void> | void;
}

export function createForeignGroupMount(spec: ForeignGroupMountSpec): ForeignMount {
  let dispatcher: Promise<ForeignDispatcher> | null = null;
  const loadDispatcher = (): Promise<ForeignDispatcher> => {
    if (dispatcher) return dispatcher;
    const pending = (async () => {
      let core: typeof import('@file-viewer/core');
      let plugin: ForeignPlugin;
      if (spec.prepareHost) {
        // 有 prepareHost 时顺序固定：import core → await prepareHost(core) → await load()
        // （GPL 可选包全局槽须先于可选包 entry 求值；潜在耗时载入不再与 core 并行）
        core = await import('@file-viewer/core');
        await spec.prepareHost(core);
        plugin = await spec.load();
      } else {
        // 无 prepareHost 保持既有并行加载顺序（20 组零行为变化）
        [core, plugin] = await Promise.all([import('@file-viewer/core'), spec.load()]);
      }
      coreModule = core;
      if (appliedAssetBase === null) {
        // 装配级一次（幂等护栏）：链首层基座（env 显式 → 同源预留槽 → 运行时覆写 →
        // 缺省 CDN）——装配时读当下 settings（spec C §3.2 foreign 切档拍板：保存后
        // 刷新页面生效，重新装配即读到新档）
        appliedAssetBase = spec.assemblyBase();
        core.setDefaultFileViewerAssetBaseUrl(appliedAssetBase);
      }
      const registry = core.createRendererRegistry((plugin.definitions ?? []) as readonly RendererDefinition[]);
      return core.createFileViewerRendererDispatcher<ForeignHandler>({ registry, handlers: plugin.handlers ?? [] });
    })();
    // 失败不缓存 rejected promise：错误卡「重试」/重渲染须能重走 load（GPL 可选包
    // manifest 失败可重拉、entry 失败带 ?retry=n 重试，spec 2026-12-29 §5.3/§5.7；
    // 同组首次 load 失败后不得永久卡死在该次拒绝上）。自引用守卫防误清新一轮 pending。
    const tracked = pending.catch((err: unknown) => {
      if (dispatcher === tracked) dispatcher = null;
      throw err;
    });
    dispatcher = tracked;
    return tracked;
  };
  const mountBody = async (args: ForeignMountArgs): Promise<ForeignMountResult> => {
    const d = await loadDispatcher();
    const ext = extOf(args.name);
    const handler = d.get(ext);
    if (!handler) throw new Error(t('viewer.foreign.noHandler', { ext, name: args.name }));
    // 组资产包基座切换（assetBaseFor 返回 null = 无资产组，保持当前基座不动）；与
    // handler 直调同步块执行（顶层任务由队列保证无交叉，见「mount 串行队列」注）
    const targetBase = spec.assetBaseFor?.(ext) ?? null;
    const savedBase = appliedAssetBase;
    if (targetBase) applyForeignAssetBase(targetBase);
    const context: FileRenderContext = {
      filename: args.name,
      sourceFile: args.file,
      signal: args.signal,
      renderNestedBuffer: async (nestedBuffer, nestedType, nestedTarget, nestedCtx) => {
        // 嵌套 target 登记（见「mount 串行队列」注）：嵌套 foreign mount 据此豁免
        // 队列内联执行，防祖先任务占队死锁
        nestedForeignTargets.add(nestedTarget);
        // 嵌套字节恒拷贝（toArrayBuffer 同款不变量，见上）：上游 email 的附件
        // buffer 与 vviewer 渲染器的字节面不得共享底层 ArrayBuffer——渲染器可能
        // transfer/detach 它（pdfjs getDocument({data}) 零拷贝 transfer），打穿
        // 上游附件字节面（其 sizeLabel/后续读取拿到零长 buffer）。
        const nestedBytes = new Uint8Array(nestedBuffer).slice();
        // 派发名取附件原名（第 4 参 context.filename，经文件名化消毒）——原名此前
        // 被丢弃、落盘名为扩展名派生的 attachment.<ext>（FOM-EX-08）。
        await args.renderNested(nestedBytes, nestedDispatchName(nestedType, nestedCtx?.filename), nestedTarget);
        return undefined;
      }
    };
    try {
      const rendered = await handler(toArrayBuffer(args.data), args.target as HTMLDivElement, ext, context);
      // ctrl+wheel 缩放接线（zoom provider 宿主消费缝，2026-11-10）：上游渲染器把
      // 缩放能力注册为 zoom provider（core registerFileViewerZoomProvider）但不接
      // 任何事件——事件面由宿主驱动。此前零消费 ⇒ ctrl+滚轮落浏览器默认整页缩放
      // （缩放整个 vviewer UI 而非文档内容）。mount resolve 时渲染器 root 已 append
      // （同步段 replaceChildren 后才 resolve），provider 可发现；无 provider 的组
      // （email/epub 等）短路零干预。接线/摘除的幂等与生命周期语义见 foreignZoom.ts。
      const zoomProvider = coreModule?.findFileViewerZoomProvider(args.target);
      const detachZoom = zoomProvider ? wireForeignZoom(args.target, zoomProvider) : null;
      return {
        destroy: () => {
          detachZoom?.();
          disposeForeignRendered(rendered);
        }
      };
    } finally {
      // 基座恢复：嵌套内联任务交还祖先基座；顶层任务恢复进入前值（下一 mount
      // 自带切换，resting 值无消费面）
      if (targetBase) applyForeignAssetBase(savedBase ?? spec.assemblyBase());
    }
  };
  return (args: ForeignMountArgs): Promise<ForeignMountResult> => {
    // 嵌套重入：内联执行（见「mount 串行队列」注死锁防线）
    if (nestedForeignTargets.has(args.target)) return mountBody(args);
    // 顶层 mount：基座切换+handler 调用整体入队（见「mount 串行队列」注）；前序
    // 任务失败不阻断后续（防毒队列），本任务结果原样透传调用方
    const task = mountQueueTail.then(() => mountBody(args));
    mountQueueTail = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  };
}
