// libarchiveStore.ts — tar/tgz/tar.gz/tbz2/xz/7z/rar 的 TreeStore 实现（M4 Task 4）。
// libarchive.js（wasm，动态 import）解析；vitest/Node 环境走 worker_threads 入口
// （libarchive-node.mjs），浏览器走 worker bundle（apps/web 由 vite 插件拷贝静态资产，
// 启动时 configureLibarchive({ workerUrl }) 注入路径；未配置则 open 超时报中文错误）。
// 与 zipStore 同构：目录聚合 + naturalCompare（listTreeChildren 共用）、parentChain 深度链
// （前导 'zip'/'libarchive' 段计数，depth ≥ MAX_ARCHIVE_DEPTH 仅拒内嵌归档展开）、
// 加密/不支持格式抛中文错误（dispatcher 兜底错误卡）。worker 生命周期：extract 懒取需
// worker 存活，故 store 暴露可选 close()；T7 已接线——从未点开条目的 store 随 archive
// 实例 destroy 关闭，点开过条目的 store 由 openFlow 在最后一个持有 tab 关闭时关闭。
import type { TreeStore } from '@bhxch/vviewer-core';
import { archiveError, isArchiveError } from './errors';
import {
  MAX_ARCHIVE_DEPTH,
  MAX_ZIP_INPUT_BYTES,
  isArchiveEntry,
  listTreeChildren,
  normalizeArchiveEntryPath
} from './zipStore';

/** libarchive.js 的最窄使用面（主入口自带类型；node 子入口无类型，运行时同构） */
type ArchiveModule = typeof import('libarchive.js');
interface CompressedFileLike {
  name: string;
  size: number;
  extract(): Promise<File>;
}
interface ArchiveReaderLike {
  hasEncryptedData(): Promise<boolean | null>;
  getFilesObject(): Promise<object>;
  close(): Promise<void>;
}

/** 浏览器端 worker 注入（apps/web 启动时配置；未配置时 open 会因 worker 404 超时） */
export interface LibarchiveWorkerOptions {
  workerUrl?: string;
  getWorker?: () => Worker;
}
let workerOptions: LibarchiveWorkerOptions | null = null;

/** 浏览器端注入 libarchive worker 路径/工厂（node 环境无需，模块加载时已自配） */
export function configureLibarchive(opts: LibarchiveWorkerOptions): void {
  workerOptions = { ...opts };
}

/** 环境分流加载：无 Worker（Node/vitest jsdom）→ worker_threads 入口；浏览器 → 主入口 */
let libPromise: Promise<ArchiveModule> | null = null;
async function loadArchiveModule(): Promise<ArchiveModule> {
  libPromise ??= (async (): Promise<ArchiveModule> => {
    if (typeof Worker === 'undefined') {
      // 非字面量 specifier：避免浏览器构建把 worker_threads 依赖打进 bundle（仅 Node 分支执行）
      const nodeEntry = 'libarchive.js/dist/libarchive-node.mjs';
      return (await import(/* @vite-ignore */ nodeEntry)) as ArchiveModule;
    }
    const mod = await import('libarchive.js');
    if (workerOptions) {
      mod.Archive.init({
        workerUrl: workerOptions.workerUrl,
        getWorker: workerOptions.getWorker
      });
    }
    return mod;
  })();
  return libPromise;
}

/** jsdom 全局 File 非结构化克隆安全（comlink 经 worker_threads postMessage 传参），
 * Node 分支用 node:buffer 原生 File 构造 */
async function makeArchiveFile(buffer: Uint8Array, name: string): Promise<File> {
  const part = buffer as Uint8Array<ArrayBuffer>;
  if (typeof Worker === 'undefined') {
    const bufSpec = 'node:buffer';
    const { File: NodeFile } = (await import(/* @vite-ignore */ bufSpec)) as {
      File: new (parts: BlobPart[], name: string) => File;
    };
    return new NodeFile([part], name);
  }
  return new File([part], name);
}

/** 超时拒收错误工厂（L6 Task 5 码化：message 参数改错误工厂——超时拒收直接构造
 * 有码 Error，不再走「message 拼串后转写」的二跳） */
function withTimeout<T>(p: Promise<T>, ms: number, makeError: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(makeError()), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

const OPEN_TIMEOUT_MS = 20_000;
const LIST_TIMEOUT_MS = 60_000;

/** createLibarchiveStore 行为选项 */
export interface LibarchiveStoreOptions {
  /**
   * 构造期不因「任一加密条目」整包拒绝（BUG-12：zip 混合包专用——逐条加密标记由
   * zipStore 的中心目录解析提供，明文条目可读、加密条目在 zipStore.read 拦截）。
   * 7z/rar 等非 zip 容器不开启，维持「已加密整包拒绝」现行为。
   */
  allowEncryptedEntries?: boolean;
}

/** libarchive 错误 → 用户可读值（加密/格式/已关闭/ wasm 崩溃转挂 archive 域码，其余
 * 透传）。文案含「加密不支持预览」段（与 zipStore 及 BIN-08 e2e 断言子串口径一致）。
 * L6 Task 5 码化：转换产物改有码 Error（zh 译文 = catalogs `errors.archive.*`，翻译
 * 在 core 缝按当下 locale 求值）；本包自产有码错误先行透传（嵌套转发面防二跳转换）。 */
export function normalizeLibarchiveError(err: unknown): unknown {
  if (isArchiveError(err)) return err;
  if (err instanceof Error) {
    const m = err.message;
    if (/encrypt/i.test(m)) return archiveError('archive.entry-encrypted');
    if (/already closed/i.test(m)) return archiveError('archive.store-closed');
    if (
      /unrecognized|unknown format|format not|corrupt|invalid/i.test(m) ||
      err.name === 'RuntimeError' ||
      /table index|memory access|out of bounds|unreachable|abort/i.test(m)
    ) {
      // wasm 对垃圾输入可能直接 RuntimeError 崩溃，统一按格式错误呈现（遗留 T8）：
      // 呈现归一，但原始 message 打 console.warn 留排查线索（wasm 报错信息常含
      // 具体格式/内存地址，折叠后无处可查；console 归 T13）
      console.warn('[libarchive] original message before format-error normalization:', m);
      return archiveError('archive.format-unrecognized');
    }
    return err;
  }
  return err;
}

function truncateName(name: string): string {
  return name.length > 24 ? `${name.slice(0, 24)}…` : name;
}

function isCompressedFile(v: unknown): v is CompressedFileLike {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { extract?: unknown }).extract === 'function' &&
    typeof (v as { size?: unknown }).size === 'number'
  );
}

/**
 * 从归档字节构造 TreeStore（libarchive.js wasm 解析，支持 tar/tar.gz/tgz/tbz2/xz/7z/rar；
 * zip 建议走 createZipStore）。懒提取：构造只列条目，read 时经 worker 解压单条目。
 * 目录条目 read 抛错；加密归档默认构造即抛（allowEncryptedEntries 放宽，见
 * LibarchiveStoreOptions）；深度语义与 zipStore 一致（parentChain 为
 * archiveChainOf 提取的前导归档段链，depth ≥ MAX_ARCHIVE_DEPTH 拒展内嵌归档）。
 * 可选 close() 终止 worker——T7 已接线：从未点开过条目的 store 在 archiveRenderer 实例
 * destroy 时关闭；点开过条目的 store 由 openFlow 在最后一个持有它的 tab 关闭时关闭。
 */
export async function createLibarchiveStore(
  buffer: Uint8Array,
  /**
   * 父级归档嵌套链：顶层不传；内层归档传父 store 的链（'zip' / 'libarchive' / 'zip:libarchive'…，
   * 由父 store id 经 archiveChainOf 提取）。
   */
  parentChain?: string,
  /** 归档显示名（displayName 与 id 尾段）；默认 'archive' */
  name?: string,
  /** 行为选项（BUG-12：zip 混合加密包路径传 allowEncryptedEntries 放宽整包拒绝） */
  opts?: LibarchiveStoreOptions
): Promise<TreeStore & { close?(): void }> {
  if (buffer.length > MAX_ZIP_INPUT_BYTES) {
    throw archiveError('archive.archive-oversize', { mb: (buffer.length / (1024 * 1024)).toFixed(0) });
  }
  const mod = await loadArchiveModule();
  const file = await makeArchiveFile(buffer, name ?? 'archive.bin');
  let reader: ArchiveReaderLike;
  try {
    reader = (await withTimeout(mod.Archive.open(file), OPEN_TIMEOUT_MS, () =>
      archiveError('archive.open-timeout', { sec: OPEN_TIMEOUT_MS / 1000 })
    )) as unknown as ArchiveReaderLike;
  } catch (err) {
    throw normalizeLibarchiveError(err);
  }

  try {
    const encrypted = await withTimeout(
      reader.hasEncryptedData(),
      LIST_TIMEOUT_MS,
      () => archiveError('archive.encrypt-check-timeout')
    );
    // 整包拒绝仅默认路径维持（7z/rar 加密等）；zip 混合包经 allowEncryptedEntries 放宽：
    // 加密条目的逐条标记与 read 拦截由 zipStore 的中心目录解析负责（BUG-12）
    if (encrypted === true && !opts?.allowEncryptedEntries) {
      void reader.close();
      throw archiveError('archive.whole-encrypted');
    }

    // 全量条目快照：路径 → 大小（文件记原始大小；目录为 -1 哨兵）+ 懒提取句柄。
    // getFilesObject 返回嵌套对象（键为名称，文件叶为 CompressedFile，目录为普通对象，
    // 空目录为 {}），递归 walk 摊平。
    //
    // 条目名来自归档内容（构造者可任意指定）：libarchive 的列举 API 原样返回
    // pathname（archive_read_next_header 不消毒），上游 getFilesObject 按 '/' 拆成
    // 嵌套对象（utils.ts getObjectPropReference 无消毒）——'..' 段会原样成为对象键。
    // 故聚合期统一按归档内规范化（normalizeArchiveEntryPath：'..' 扁平化到上级、
    // 不越出归档根），使条目树不出现穿越段名（与 jszip 读侧消解后的形态一致）。
    // CompressedFile 句柄原样保留——其 extract() 按原始 pathname 定位条目，解出的
    // 仍是该条目自身的字节（规范化只改「树内路径」，不改条目内容）。
    const content = (await withTimeout(
      reader.getFilesObject(),
      LIST_TIMEOUT_MS,
      () => archiveError('archive.list-timeout')
    )) as object;
    const sizes = new Map<string, number>();
    const handles = new Map<string, CompressedFileLike>();
    const walk = (node: object, rawPrefix: string): void => {
      for (const [key, val] of Object.entries(node)) {
        const rawPath = rawPrefix + key;
        const p = normalizeArchiveEntryPath(rawPath);
        if (isCompressedFile(val)) {
          if (p === '') continue; // 规范化后无路径（条目名全为穿越段）→ 不可寻址，不产节点
          sizes.set(p, val.size);
          handles.set(p, val);
        } else if (typeof val === 'object' && val !== null) {
          // 目录节点：'..' 目录扁平化后无路径 → 不建目录节点，其子项按上级路径继续
          if (p !== '') sizes.set(p, -1);
          walk(val, `${rawPath}/`);
        }
      }
    };
    walk(content, '');

    // 空快照：合法空 tar 极罕见且无预览价值，而垃圾字节流经 libarchive 也常得到空列表，
    // 统一按"无法识别"拒绝，避免渲染一棵无解释的空树
    if (sizes.size === 0) {
      void reader.close();
      throw archiveError('archive.format-unrecognized-or-empty');
    }

    const depth = parentChain ? parentChain.split(':').length : 0;
    // close 幂等防线（遗留 T12，M4 终审 Minor）：引用计数接线（openFlow）与 archive
    // 实例 destroy 可能双调 close()——reader.close 重复调用行为未定义，这里挡住
    let closed = false;
    return {
      id: `libarchive${parentChain ? `:${parentChain}` : ''}:${truncateName(name ?? 'archive')}`,
      displayName: () => name ?? 'archive',
      async listChildren(path) {
        return listTreeChildren(sizes, path);
      },
      async read(path) {
        if (sizes.get(path) === -1) throw archiveError('archive.dir-entry-unreadable', { path });
        // 深度限制只拦"再展开内嵌压缩包"：depth 届满的 store 里普通条目照常可读
        if (depth >= MAX_ARCHIVE_DEPTH && isArchiveEntry(path)) {
          throw archiveError('archive.nesting-depth-exceeded', { max: MAX_ARCHIVE_DEPTH });
        }
        const entry = handles.get(path);
        if (!entry) throw archiveError('archive.path-not-found', { path });
        try {
          const extracted = await withTimeout(entry.extract(), LIST_TIMEOUT_MS, () =>
            archiveError('archive.extract-timeout', { path })
          );
          return new Uint8Array(await extracted.arrayBuffer());
        } catch (err) {
          throw normalizeLibarchiveError(err);
        }
      },
      close() {
        if (closed) return;
        closed = true;
        void reader.close();
      }
    };
  } catch (err) {
    void reader.close();
    // 已是本包有码错误（whole-encrypted/格式/超时/深度/路径等自产面 + normalize 转写
    // 产物）→ 原样上行（防二跳转换）；其余第三方错误再归一。原判据为 message 中文
    // 关键词正则（/加密|无法识别|超时/）——码化后 message 兜底 = code，正则失配，
    // 改码身份判定（行为严格等价：原正则命中的恰为本包自产/转写产物）。
    throw isArchiveError(err) ? err : normalizeLibarchiveError(err);
  }
}
