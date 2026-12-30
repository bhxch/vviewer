// archive-fixtures.ts — 发布归档单测的纯 JS 构造器（tar.zst / zip / zip64）。
// 零第三方依赖；Task 6（archive-members.test.ts）与 Task 7（check-release-gates.test.ts）共用。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export interface ArchiveFile {
  path: string;
  content: string | Uint8Array;
  /** 仅 zip：该成员用 deflate（method 8）写入（缺省跟随 opts.deflate ?? false） */
  deflate?: boolean;
  /** 仅 zip：写为符号链接条目（external attrs 高 16 位 mode 0o120777） */
  symlink?: boolean;
}

export interface TarFixtureOptions {
  /** 为每个常规文件写 PAX x 扩展头（path= 记录），常规头用占位名 */
  pax?: boolean;
  /** 配合 pax：额外写 size= 记录并把常规头 size 字段置 0，强制读取方用 PAX size */
  paxSize?: boolean;
  /** 为每个常规文件写 GNU L（longname）头，常规头用占位名 */
  gnuLongName?: boolean;
  /** 在归档开头写一个 PAX g 全局头（含无害 comment 记录），验证 g 头不入成员 */
  paxGlobal?: boolean;
  /** 额外写入的目录项（typeflag 5；尾部无 / 会自动补） */
  dirs?: string[];
  /** 常规文件 size 字段用 base-256 编码替代 octal */
  base256Size?: boolean;
  /** 写 old GNU 头（magic "ustar "，345/357 处写 atime/ctime 垃圾字节） */
  oldGnu?: boolean;
  /** 常规文件 typeflag 用 '7'（contiguous） */
  contiguous?: boolean;
  /** makeTarBytes 直接返回 zstd 压缩结果（缺省返回裸 tar） */
  compress?: boolean;
}

export interface ZipFixtureOptions {
  /** true：强制 UTF-8 flag bit 11；false：强制 latin1；缺省：名字含非 ASCII 时置位 */
  utf8?: boolean;
  /** true：所有常规文件用 deflate（method 8）；缺省 store */
  deflate?: boolean;
}

const TAR_BLOCK = 512;

function toBytes(content: string | Uint8Array): Buffer {
  return typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content);
}

function padTarBlock(data: Buffer): Buffer {
  const rem = data.length % TAR_BLOCK;
  if (rem === 0) return data;
  return Buffer.concat([data, Buffer.alloc(TAR_BLOCK - rem, 0)]);
}

function writeTarOctal(buf: Buffer, offset: number, length: number, value: number): void {
  const digits = length - 1;
  const str = value.toString(8).padStart(digits, '0');
  if (str.length > digits) throw new Error(`archive-fixtures: tar 字段溢出（value=${value}）`);
  buf.write(str, offset, digits, 'ascii');
}

function writeTarBase256(buf: Buffer, offset: number, length: number, value: number): void {
  let v = BigInt(value);
  for (let i = length - 1; i >= 0; i -= 1) {
    buf.writeUInt8(Number(v & 0xffn), offset + i);
    v >>= 8n;
  }
  if (v !== 0n) throw new Error(`archive-fixtures: base-256 字段溢出（value=${value}）`);
  // 首字节最高位置 1 标记二进制编码
  buf.writeUInt8((buf.readUInt8(offset) & 0x7f) | 0x80, offset);
}

function splitUstarPath(fullPath: string): { name: string; prefix: string } {
  if (Buffer.byteLength(fullPath, 'utf8') <= 100) return { name: fullPath, prefix: '' };
  for (let i = 0; i < fullPath.length; i += 1) {
    if (fullPath.charAt(i) !== '/') continue;
    const prefix = fullPath.slice(0, i);
    const name = fullPath.slice(i + 1);
    if (prefix.length === 0 || name.length === 0) continue;
    if (Buffer.byteLength(prefix, 'utf8') <= 155 && Buffer.byteLength(name, 'utf8') <= 100) {
      return { name, prefix };
    }
  }
  throw new Error(`archive-fixtures: 路径超出 ustar 长度上限（${fullPath}）`);
}

interface TarHeaderInput {
  name: string;
  prefix?: string;
  size: number;
  typeflag?: string;
  base256?: boolean;
  oldGnu?: boolean;
}

function makeTarHeader(input: TarHeaderInput): Buffer {
  const header = Buffer.alloc(TAR_BLOCK, 0);
  const nameBytes = Buffer.from(input.name, 'utf8');
  if (nameBytes.length > 100) {
    throw new Error(`archive-fixtures: tar name 超 100 字节（${input.name}）`);
  }
  nameBytes.copy(header, 0);
  writeTarOctal(header, 100, 8, 0o644);
  writeTarOctal(header, 108, 8, 0);
  writeTarOctal(header, 116, 8, 0);
  if (input.base256) writeTarBase256(header, 124, 12, input.size);
  else writeTarOctal(header, 124, 12, input.size);
  writeTarOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header.write(input.typeflag ?? '0', 156, 1, 'ascii');
  if (input.oldGnu) {
    // old GNU 头：magic "ustar " + version " \0"，345/357 处为 atime/ctime 而非 ustar prefix
    header.write('ustar ', 257, 6, 'ascii');
    header.writeUInt8(0x20, 263);
    header.writeUInt8(0, 264);
    header.write('ATIMEGARBAGE', 345, 12, 'ascii');
    header.write('CTIMEGARBAGE', 357, 12, 'ascii');
  } else {
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    const prefix = input.prefix ?? '';
    if (prefix.length > 0) {
      const prefixBytes = Buffer.from(prefix, 'utf8');
      if (prefixBytes.length > 155) {
        throw new Error(`archive-fixtures: tar prefix 超 155 字节（${prefix}）`);
      }
      prefixBytes.copy(header, 345);
    }
  }
  let sum = 0;
  for (let i = 0; i < TAR_BLOCK; i += 1) sum += header.readUInt8(i);
  header.write(sum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header.writeUInt8(0, 154);
  header.writeUInt8(0x20, 155);
  return header;
}

function paxRecord(key: string, value: string): Buffer {
  const body = Buffer.from(` ${key}=${value}\n`, 'utf8');
  let len = body.length + 1;
  while (String(len).length + body.length !== len) len = String(len).length + body.length;
  return Buffer.concat([Buffer.from(String(len), 'ascii'), body]);
}

/**
 * 构造 tar / tar.zst 字节。files 中 path 以 `/` 结尾的条目写为目录项（typeflag 5）。
 * 缺省返回裸 tar；opts.compress 为 true 时返回 zstd 压缩结果。
 */
export function makeTarBytes(files: ArchiveFile[], opts: TarFixtureOptions = {}): Uint8Array {
  const parts: Buffer[] = [];
  const oldGnu = opts.oldGnu ?? false;
  const regularTypeflag = opts.contiguous ? '7' : '0';
  if (opts.paxGlobal) {
    const globalData = paxRecord('comment', 'fixture-global');
    parts.push(
      makeTarHeader({ name: 'pax_global_header', size: globalData.length, typeflag: 'g', oldGnu }),
      padTarBlock(globalData)
    );
  }
  let index = 0;
  for (const file of files) {
    if (file.path.endsWith('/')) {
      const { name, prefix } = splitUstarPath(file.path);
      parts.push(makeTarHeader({ name, prefix, size: 0, typeflag: '5', oldGnu }));
      continue;
    }
    const data = toBytes(file.content);
    if (opts.pax) {
      const records = [paxRecord('path', file.path)];
      if (opts.paxSize) records.push(paxRecord('size', String(data.length)));
      const paxData = Buffer.concat(records);
      parts.push(
        makeTarHeader({ name: `PaxHeaders/${index}`, size: paxData.length, typeflag: 'x', oldGnu }),
        padTarBlock(paxData)
      );
      parts.push(
        makeTarHeader({
          name: `pax-fallback-${index}`,
          size: opts.paxSize ? 0 : data.length,
          typeflag: regularTypeflag,
          base256: opts.base256Size,
          oldGnu
        }),
        padTarBlock(data)
      );
    } else if (opts.gnuLongName) {
      const longData = Buffer.concat([Buffer.from(file.path, 'utf8'), Buffer.from([0])]);
      parts.push(
        makeTarHeader({ name: '././@LongLink', size: longData.length, typeflag: 'L', oldGnu }),
        padTarBlock(longData)
      );
      parts.push(
        makeTarHeader({
          name: `gnu-fallback-${index}`,
          size: data.length,
          typeflag: regularTypeflag,
          base256: opts.base256Size,
          oldGnu
        }),
        padTarBlock(data)
      );
    } else {
      const { name, prefix } = splitUstarPath(file.path);
      parts.push(
        makeTarHeader({
          name,
          prefix,
          size: data.length,
          typeflag: regularTypeflag,
          base256: opts.base256Size,
          oldGnu
        }),
        padTarBlock(data)
      );
    }
    index += 1;
  }
  for (const dir of opts.dirs ?? []) {
    const dirPath = dir.endsWith('/') ? dir : `${dir}/`;
    const { name, prefix } = splitUstarPath(dirPath);
    parts.push(makeTarHeader({ name, prefix, size: 0, typeflag: '5', oldGnu }));
  }
  parts.push(Buffer.alloc(TAR_BLOCK * 2, 0));
  const tar = Buffer.concat(parts);
  return opts.compress ? zlib.zstdCompressSync(tar) : tar;
}

export function writeTarZst(
  filePath: string,
  files: ArchiveFile[],
  opts: TarFixtureOptions = {}
): void {
  const tar = makeTarBytes(files, { ...opts, compress: false });
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, zlib.zstdCompressSync(tar));
}

interface ZipBuiltEntry {
  nameBytes: Buffer;
  localHeader: Buffer;
  centralHeader: Buffer;
  centralExtra: Buffer;
  data: Buffer;
}

function zipNameBytes(
  rawName: string,
  opts: ZipFixtureOptions
): { bytes: Buffer; flags: number } {
  let hasNonAscii = false;
  for (let i = 0; i < rawName.length; i += 1) {
    if (rawName.charCodeAt(i) > 0x7f) {
      hasNonAscii = true;
      break;
    }
  }
  const useUtf8 = opts.utf8 ?? hasNonAscii;
  const bytes = Buffer.from(rawName, useUtf8 ? 'utf8' : 'latin1');
  const flags = useUtf8 ? 0x0800 : 0;
  return { bytes, flags };
}

function buildZipEntries(
  files: ArchiveFile[],
  opts: ZipFixtureOptions,
  zip64: boolean
): ZipBuiltEntry[] {
  const built: ZipBuiltEntry[] = [];
  let offset = 0;
  for (const file of files) {
    const isDir = file.path.endsWith('/');
    const raw = isDir ? Buffer.alloc(0) : toBytes(file.content);
    const useDeflate = !isDir && (file.deflate ?? opts.deflate ?? false);
    const method = useDeflate ? 8 : 0;
    const compressed = useDeflate ? zlib.deflateRawSync(raw) : raw;
    const crc = zlib.crc32(raw) >>> 0;
    const { bytes: nameBytes, flags } = zipNameBytes(file.path, opts);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(zip64 ? 45 : 20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);
    const localOffset = offset;
    offset += localHeader.length + nameBytes.length + compressed.length;

    let centralExtra = Buffer.alloc(0);
    let cCompressed = compressed.length;
    let cUncompressed = raw.length;
    let cLocalOffset = localOffset;
    if (zip64) {
      centralExtra = Buffer.alloc(4 + 24);
      centralExtra.writeUInt16LE(0x0001, 0);
      centralExtra.writeUInt16LE(24, 2);
      centralExtra.writeBigUInt64LE(BigInt(raw.length), 4);
      centralExtra.writeBigUInt64LE(BigInt(compressed.length), 12);
      centralExtra.writeBigUInt64LE(BigInt(localOffset), 20);
      cCompressed = 0xffffffff;
      cUncompressed = 0xffffffff;
      cLocalOffset = 0xffffffff;
    }
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(zip64 ? 45 : 20, 4);
    centralHeader.writeUInt16LE(zip64 ? 45 : 20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(cCompressed, 20);
    centralHeader.writeUInt32LE(cUncompressed, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(centralExtra.length, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    const externalAttrs = isDir
      ? (0o040755 << 16) >>> 0
      : file.symlink
        ? (0o120777 << 16) >>> 0
        : (0o100644 << 16) >>> 0;
    centralHeader.writeUInt32LE(externalAttrs, 38);
    centralHeader.writeUInt32LE(cLocalOffset, 42);
    built.push({ nameBytes, localHeader, centralHeader, centralExtra, data: compressed });
  }
  return built;
}

function assembleZip(entries: ZipBuiltEntry[], zip64: boolean): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let cdOffset = 0;
  for (const e of entries) {
    locals.push(e.localHeader, e.nameBytes, e.data);
    centrals.push(e.centralHeader, e.nameBytes, e.centralExtra);
    cdOffset += e.localHeader.length + e.nameBytes.length + e.data.length;
  }
  const localsBuffer = Buffer.concat(locals);
  const centralBuffer = Buffer.concat(centrals);
  const count = entries.length;
  if (!zip64) {
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(count, 8);
    eocd.writeUInt16LE(count, 10);
    eocd.writeUInt32LE(centralBuffer.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    eocd.writeUInt16LE(0, 20);
    return Buffer.concat([localsBuffer, centralBuffer, eocd]);
  }
  const zip64Eocd = Buffer.alloc(56);
  zip64Eocd.writeUInt32LE(0x06064b50, 0);
  zip64Eocd.writeBigUInt64LE(44n, 4);
  zip64Eocd.writeUInt16LE(45, 12);
  zip64Eocd.writeUInt16LE(45, 14);
  zip64Eocd.writeUInt32LE(0, 16);
  zip64Eocd.writeUInt32LE(0, 20);
  zip64Eocd.writeBigUInt64LE(BigInt(count), 24);
  zip64Eocd.writeBigUInt64LE(BigInt(count), 32);
  zip64Eocd.writeBigUInt64LE(BigInt(centralBuffer.length), 40);
  zip64Eocd.writeBigUInt64LE(BigInt(cdOffset), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeUInt32LE(0, 4);
  locator.writeBigUInt64LE(BigInt(cdOffset + centralBuffer.length), 8);
  locator.writeUInt32LE(1, 16);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(0xffff, 8);
  eocd.writeUInt16LE(0xffff, 10);
  eocd.writeUInt32LE(0xffffffff, 12);
  eocd.writeUInt32LE(0xffffffff, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([localsBuffer, centralBuffer, zip64Eocd, locator, eocd]);
}

/** 构造 zip 字节（store 或 deflate；单磁盘、无 zip64）。 */
export function makeZipBytes(files: ArchiveFile[], opts: ZipFixtureOptions = {}): Uint8Array {
  return assembleZip(buildZipEntries(files, opts, false), false);
}

/** 构造最小 zip64 zip：中央目录条目带 extra 0x0001 哨兵，EOCD 哨兵 + zip64 EOCD/定位器。 */
export function makeZip64Bytes(files: ArchiveFile[], opts: ZipFixtureOptions = {}): Uint8Array {
  return assembleZip(buildZipEntries(files, opts, true), true);
}

export function writeZip(
  filePath: string,
  files: ArchiveFile[],
  opts: ZipFixtureOptions = {}
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, makeZipBytes(files, opts));
}

export function writeZip64Bytes(
  filePath: string,
  files: ArchiveFile[],
  opts: ZipFixtureOptions = {}
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, makeZip64Bytes(files, opts));
}
