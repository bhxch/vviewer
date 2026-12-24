// archive.ts — 压缩包树渲染器（M4 Task 3 zip / Task 4 tar·7z·rar）。
// render 内按 magic 分派：PK 头走 jszip（createZipStore），其余走 libarchive.js wasm
// （createLibarchiveStore，绑定清单见 zipStore 的 ARCHIVE_BINDINGS：tar/gz/bz2/xz 系、
// cab/ar/cpio/xar/lha/7z/rar 及 zip/rar 容器等 wasm 实测支持格式）。自带简单树 UI（<details>
// 懒展开），点击文件条目派发可取消的 'vv-open-entry' CustomEvent（web 的
// openFlow.bindArchiveOpenEvents / VSCode webview archive 条目监听者消费），不改
// Renderer 接口、不与宿主耦合；mountArchiveTree 独立导出供 web 侧复用。
//
// store 归属契约（Task 10）：事件为 cancelable——监听者调用 preventDefault() 表示接管
// store（打开包内条目预览，store 留活）；无监听者/监听者未接管（未 preventDefault）
// 时 entryOpened 不置位，实例 destroy 立即 close store（终止 libarchive worker），
// 杜绝死交互下的 worker 泄漏。宿主侧预览全部销毁时可经 releaseArchiveStore 显式
// 释放（同时清缓存条目，防同 buffer 重渲染复用已关闭 store）。
//
// 构造失败（加密/无法识别）抛中文错误，由 dispatcher 的错误卡兜底。
import type { FileSource, Detection, RenderedInstance, Renderer, TreeStore, TreeNode } from '@bhxch/vviewer-core';
import { createZipStore, archiveChainOf, ARCHIVE_BINDINGS } from './zipStore';
import { createLibarchiveStore } from './libarchiveStore';

/** 点击包内文件条目时派发的窗口事件名 */
export const ARCHIVE_OPEN_EVENT = 'vv-open-entry';

/**
 * 归档 store 轻量缓存：以 buffer 对象身份为键（WeakMap，不阻止 GC）。
 * 同一 buffer 引用再次 render（同 tab 重挂载等）时复用已解析 store，免
 * worker/wasm 重解析。entryOpened 随缓存条目走（而非随渲染实例）：复用同一
 * store 的多个实例共享"是否派发过条目"的状态，destroy 的释放接线语义与 M4
 * 一致——从未派发过才 close（并弃掉缓存条目，防复用已关闭的 store）。
 * 现状 ViewerPane 每次渲染重读文件（新 buffer 身份），命中主要来自同一对象的
 * 复用路径（测试/未来滚动恢复重挂载）；buffer 可回收时 WeakMap 条目随之消失。
 */
interface CachedArchive {
  store: TreeStore;
  entryOpened: boolean;
}
const storeCache = new WeakMap<Uint8Array, CachedArchive>();
/** store → 缓存键（buffer 身份）反查：releaseArchiveStore 据此清缓存条目。 */
const bufferByStore = new WeakMap<TreeStore, Uint8Array>();
/** close 幂等护栏：同一 store 实例只终止一次底层 worker（release + destroy 交错不重入）。 */
const closedStores = new WeakSet<TreeStore>();

function closeStoreOnce(store: TreeStore): void {
  if (closedStores.has(store)) return;
  closedStores.add(store);
  store.close?.();
}

/**
 * 显式释放归档 store（宿主侧最后持有者销毁时调用）：清 storeCache 条目并 close
 * （幂等）。web 端由 tab 关闭路径 `store.close?.()` 承接、不调用本函数；VSCode 单面板
 * 预览经此收口（否则同 buffer 重渲染会复用已关闭 store）。
 */
export function releaseArchiveStore(store: TreeStore): void {
  const buffer = bufferByStore.get(store);
  if (buffer !== undefined && storeCache.get(buffer)?.store === store) {
    storeCache.delete(buffer);
  }
  bufferByStore.delete(store);
  closeStoreOnce(store);
}

/** ARCHIVE_OPEN_EVENT 的 detail 形状。size（io-streaming 计划 2 Task 4）：条目
 * 字节数（TreeNode.size 透传），供打开链路写入 Tab.source.size；null = 条目无大小信息。 */
export interface ArchiveOpenDetail {
  store: TreeStore;
  path: string;
  name: string;
  size?: number | null;
}

/** zip magic：'PK' + 03/05/07（普通/空/分卷 zip）；其余格式交给 libarchive 识别 */
function isZipMagic(buffer: Uint8Array): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)
  );
}

/**
 * 在 target 内挂载包内条目树：目录为可折叠 <details>（首次展开时 listChildren 懒加载），
 * 文件为可点击行（onopen 回调）。返回实例 destroy。
 * 样式复用全局 .vv-tree / .vv-tree-row 类（app.css）。
 */
export function mountArchiveTree(
  target: HTMLElement,
  store: TreeStore,
  onopen: (path: string, name: string, size: number | null) => void
): { destroy(): void } {
  const root = document.createElement('ul');
  root.className = 'vv-tree vv-archive';
  target.replaceChildren(root);
  let destroyed = false;

  async function expandInto(list: HTMLElement, path: string): Promise<void> {
    const kids = await store.listChildren(path);
    if (destroyed) return;
    const frag = document.createDocumentFragment();
    for (const node of kids) frag.append(nodeRow(node));
    list.replaceChildren(frag);
  }

  function nodeRow(node: TreeNode): HTMLElement {
    if (node.kind === 'dir') {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.className = 'vv-tree-row';
      const caret = document.createElement('span');
      caret.className = 'vv-tree-caret';
      caret.textContent = '▸';
      const name = document.createElement('span');
      name.className = 'vv-tree-name';
      name.textContent = node.name;
      summary.append(caret, name);
      const list = document.createElement('ul');
      list.className = 'vv-tree';
      details.append(summary, list);
      // 首次展开懒加载子项；summary 的 open 状态由 details 原生维护
      details.addEventListener('toggle', () => {
        if (details.open && list.childElementCount === 0) void expandInto(list, node.path);
      });
      return details;
    }
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'vv-tree-row';
    const caret = document.createElement('span');
    caret.className = 'vv-tree-caret';
    const name = document.createElement('span');
    name.className = 'vv-tree-name';
    const label = node.size !== undefined ? `${node.name}（${node.size} B）` : node.name;
    // 加密条目锁形标记（BUG-12）：点击后 read 抛「加密不支持预览」，由错误卡片呈现
    name.textContent = node.encrypted ? `🔒 ${label}` : label;
    row.append(caret, name);
    row.onclick = () => onopen(node.path, node.name, node.size ?? null);
    return row;
  }

  void expandInto(root, '');
  return {
    destroy() {
      destroyed = true;
      root.remove();
    }
  };
}

export const archiveRenderer: Renderer = {
  id: 'archive',
  // label 包内中文缺省（L1 族①登记）：app 侧经 rendererLabels.ts 目录键化派生显示
  // （zh 值逐字节等价，viewer.renderer.archive），包独立消费保留本缺省；L2 门禁行级豁免
  // Task 15 落。
  // eslint-disable-next-line no-restricted-syntax -- L2 门禁豁免（族① label 缺省，登记见上）
  label: '压缩包',
  // 绑定清单单一事实源 ARCHIVE_BINDINGS（zipStore 导出且冻结，ARCHIVE_EXTS 嵌套展开门
  // 同源派生；剔除 zst/tzst/zipx 理由见其注释）。展开拷贝：Renderer.extensions 为可变
  // 数组类型，冻结清单以内容单源（registry 只读，运行时无二份修改面）
  extensions: [...ARCHIVE_BINDINGS],
  async render(buffer: Uint8Array, target: HTMLElement, source: FileSource, _det: Detection): Promise<RenderedInstance> {
    // 递归深度接线：由来源 store id 的前导归档段（zip/libarchive）推导父链（顶层归档的
    // store 是 localfiles/single 等非归档来源 → 链空 → depth 0；包内第 n 层归档 → depth n-1）
    const parentChain = archiveChainOf(source.storeId);
    let cached = storeCache.get(buffer);
    if (!cached) {
      const store = isZipMagic(buffer)
        ? await createZipStore(buffer, parentChain || undefined, source.name)
        : await createLibarchiveStore(buffer, parentChain || undefined, source.name);
      cached = { store, entryOpened: false };
      storeCache.set(buffer, cached);
      bufferByStore.set(store, buffer);
    }
    const { store } = cached;
    // 本 buffer 的 store 是否派发过包内条目点击：派发过的由内层 tab 持有（懒读），
    // 其释放接线在 openFlow 的 tab 关闭路径；未派发过的实例无任何人引用，destroy 即关闭
    // mount 抛错（极端 DOM 异常）时同步释放：未派发过的 store 不留悬挂 worker
    let tree: { destroy(): void };
    try {
      tree = mountArchiveTree(target, store, (path, name, size) => {
        // 解耦通道：包内文件点击 → 可取消窗口事件；监听者 preventDefault() 即接管 store
        //（打开预览/内层 tab）；无监听者或未接管时 entryOpened 保持 false，实例 destroy
        // 即关闭 store（worker 不泄漏）。size 随事件透传（io-streaming Task 4）。
        const ev = new CustomEvent<ArchiveOpenDetail>(ARCHIVE_OPEN_EVENT, {
          detail: { store, path, name, size },
          cancelable: true
        });
        window.dispatchEvent(ev);
        if (ev.defaultPrevented) cached!.entryOpened = true;
      });
    } catch (err) {
      if (!cached.entryOpened) {
        storeCache.delete(buffer);
        bufferByStore.delete(store);
        closeStoreOnce(store);
      }
      throw err;
    }
    const instance: RenderedInstance & { getMeta(): { size: number } } = {
      // BUG-04 握手点 2 代工：archive 实例暴露大小（状态栏「大小」段）
      getMeta: () => ({ size: buffer.length }),
      destroy() {
        tree.destroy();
        // worker 释放收口（T7）：没有内层 tab 持有（从未点开过条目）的 libarchive store
        // 在实例 destroy 时立即 close（终止 worker），并弃掉缓存条目防复用已关闭 store；
        // zip store 无 close，可选调用为 no-op（加密 zip 混合包的 store 有 close，同语义）
        if (!cached.entryOpened) {
          storeCache.delete(buffer);
          bufferByStore.delete(store);
          closeStoreOnce(store);
        }
      }
    };
    return instance;
  }
};
