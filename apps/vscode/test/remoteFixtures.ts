// remoteFixtures.ts — remote assets 测试共享夹具（nodeRemoteFs / makeTar / tar 头构造）。
// 供 remoteAssets.test.ts 与 webviewPanel.test.ts 共用，避免同构 helper 双份漂移。
import fsp from 'node:fs/promises';
import type { RemoteFs } from '../src/host/remoteAssets';

/** 真实 node fs/promises 适配为 RemoteFs（测试用） */
export function nodeRemoteFs(): RemoteFs {
  return {
    readFile: async (p) => new Uint8Array(await fsp.readFile(p)),
    writeFile: async (p, data) => {
      await fsp.writeFile(p, data);
    },
    mkdir: async (p) => {
      await fsp.mkdir(p, { recursive: true });
    },
    readdir: async (p) => fsp.readdir(p),
    rename: async (from, to) => {
      await fsp.rename(from, to);
    },
    rm: async (p, opts) => {
      await fsp.rm(p, { recursive: opts?.recursive ?? true, force: opts?.force ?? true });
    },
    stat: async (p) => fsp.stat(p)
  };
}

/** 构造单个 ustar 头（带合法校验和；`name` 最多 100 字节） */
export function makeTarHeader(options: {
  name: string;
  size: number;
  type?: string;
}): Uint8Array {
  const header = new Uint8Array(512);
  const put = (value: string, offset: number, length: number): void => {
    header.set(new TextEncoder().encode(value).subarray(0, length), offset);
  };
  put(options.name, 0, 100);
  put('0000644\0', 100, 8);
  put('0000000\0', 108, 8);
  put('0000000\0', 116, 8);
  put(`${options.size.toString(8).padStart(11, '0')}\0`, 124, 12);
  put(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136, 12);
  put('        ', 148, 8);
  put(options.type ?? '0', 156, 1);
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  let sum = 0;
  for (const b of header) sum += b;
  put(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
  return header;
}

/** 构造最小 ustar tar（供 foreign tarball 解包测试；无需外部依赖） */
export function makeTar(
  files: Array<{ path: string; content: string | Uint8Array }>
): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const file of files) {
    const data =
      typeof file.content === 'string' ? new TextEncoder().encode(file.content) : file.content;
    const header = makeTarHeader({ name: file.path, size: data.length });
    blocks.push(header, data);
    const rem = data.length % 512;
    if (rem !== 0) blocks.push(new Uint8Array(512 - rem));
  }
  blocks.push(new Uint8Array(1024));
  const total = blocks.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const b of blocks) {
    out.set(b, offset);
    offset += b.length;
  }
  return out;
}
