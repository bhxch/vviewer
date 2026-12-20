// jsdom31-blob-compat.ts — vitest 全局 setup：jsdom 31 × Vitest 5.1.2 的 Blob 桥接兼容。
//
// 背景：Vitest 的 jsdom 环境把 `URL.createObjectURL` 包了一层，遇到 jsdom Blob 时经
// `jsdom/lib/generated/idl/utils.js` 的 `implForWrapper` 取内部字节再转 Node Blob。
// jsdom 31 删除了该生成的 utils 模块，impl 改由
// `jsdom/lib/generated/idl/webidl2js-internals.js` 的 `implForWrapper` 暴露 →
// Vitest 5.1.2（含 5.2.0-beta.3）取不到实现、抛
// 「Vitest cannot read the bytes of a jsdom Blob」。
//
// 本桩只在原实现抛出该错误时兜底：经新入口取 `_bytes` 转 Node Blob 后交 Node 的
// `URL.createObjectURL`；jsdom ≤30（原路径可用）与所有非 Blob 调用保持原行为。
import { createRequire } from 'node:module';
import { Blob as NodeBlob } from 'node:buffer';
import { URL as NodeURL } from 'node:url';

interface BlobImpl {
  _bytes?: Uint8Array;
  _buffer?: Uint8Array;
}
type ImplForWrapper = (wrapper: unknown) => BlobImpl | null | undefined;

let implForWrapper: ImplForWrapper | undefined;
try {
  const req = createRequire(import.meta.url);
  const internals = req('jsdom/lib/generated/idl/webidl2js-internals.js') as {
    implForWrapper?: ImplForWrapper;
  };
  implForWrapper = internals.implForWrapper;
} catch {
  /* jsdom <31：无需补丁 */
}

const runtimeURL = globalThis.URL as unknown as {
  createObjectURL?: (blob: unknown) => string;
};
const originalCreateObjectURL = runtimeURL?.createObjectURL;
const getImpl = implForWrapper;
if (typeof originalCreateObjectURL === 'function' && getImpl) {
  runtimeURL.createObjectURL = (blob: unknown): string => {
    try {
      return originalCreateObjectURL(blob);
    } catch (error) {
      if (!(error instanceof TypeError) || !error.message.includes('jsdom Blob')) throw error;
      const impl = getImpl(blob);
      const bytes = impl?._bytes ?? impl?._buffer;
      if (!bytes) throw error;
      const type = (blob as { type?: unknown }).type;
      return NodeURL.createObjectURL(
        new NodeBlob([bytes as Uint8Array<ArrayBuffer>], { type: typeof type === 'string' ? type : '' })
      );
    }
  };
}
