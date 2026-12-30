// archive-members.mjs — 归档成员读取（纯 Node，无第三方依赖）。
//
// 供 check-release-gates 的归档内容断言复用：
//   - inspectTarZst(filePath, { readMembers? })：fs.createReadStream → createZstdDecompress
//     流式增量解析 tar（512 字节头；magic 为 ustar\0 时才读 ustar prefix、PAX x/g 的
//     path=/size=、GNU L longname；octal 与 base-256 size；校验头 checksum；两个全零块
//     结束）。仅常规文件（typeflag 0 / \0 / 7）进入 members；目录项与 PAX/GNU/K 元数据
//     项不入。仅捕获 readMembers 命中成员的字节（≤4MiB），跳过其余数据不缓冲。
//   - inspectZip(filePath, { readMembers? })：尾部扫描 EOCD（0x06054b50）→ 中央目录
//     （0x02014b50）逐条取名字（UTF-8 flag bit 11 优先，否则 latin1）与本地头偏移；
//     支持 zip64 EOCD 定位器/记录与 zip64 extra（0x0001）64 位字段；不支持的 zip64
//     形态明确抛错（含 zip64 字样），不静默返回空列表。readMembers 命中时读本地头
//     + 原始数据，method 0 原样 / method 8 inflateRawSync（≤4MiB，校验长度与 CRC32）。
//     目录项与符号链接（unix mode 0xA000）不入 members（与 tar 排除 typeflag 2 一致）。
//
// 成员名规范：去前导 ./（可重复）、去尾部 /；仅常规文件进 members。
// 错误一律 `[archive] <filePath>: <reason>`。
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const TAR_BLOCK = 512;
const MAX_CAPTURE_BYTES = 4 * 1024 * 1024;
const MAX_META_BYTES = 4 * 1024 * 1024;

const SIG_LOCAL = 0x04034b50;
const SIG_CD = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;

function normalizeMemberName(name) {
  let n = name;
  while (n.startsWith('./')) n = n.slice(2);
  while (n.endsWith('/')) n = n.slice(0, -1);
  if (n === '.') n = '';
  return n;
}

function normalizeReadSet(readMembers) {
  const set = new Set();
  for (const name of readMembers ?? []) {
    if (typeof name !== 'string') continue;
    const normalized = normalizeMemberName(name);
    if (normalized.length > 0) set.add(normalized);
  }
  return set;
}

function wrapArchiveError(filePath, err) {
  const prefix = `[archive] ${filePath}: `;
  const message = err instanceof Error ? err.message : String(err);
  if (message.startsWith(prefix)) return err instanceof Error ? err : new Error(message);
  const wrapped = new Error(`${prefix}${message}`);
  if (err instanceof Error) wrapped.cause = err;
  return wrapped;
}

function bigToSafeNumber(value, label) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${label} 超出安全整数范围`);
  }
  return Number(value);
}

// ---------------------------------------------------------------------------
// tar.zst（流式）
// ---------------------------------------------------------------------------

function readCString(buf, offset, length) {
  const slice = buf.subarray(offset, offset + length);
  const nul = slice.indexOf(0);
  return (nul === -1 ? slice : slice.subarray(0, nul)).toString('utf8');
}

function isZeroBlock(block) {
  for (let i = 0; i < block.length; i += 1) {
    if (block.readUInt8(i) !== 0) return false;
  }
  return true;
}

function parseTarNumber(buf, offset, length, label) {
  const first = buf.readUInt8(offset);
  if ((first & 0x80) !== 0) {
    // base-256：首字节最高位为二进制标记（0xff 为负数）
    if (first === 0xff) throw new Error(`tar ${label} 为负数`);
    let value = BigInt(first & 0x7f);
    for (let i = 1; i < length; i += 1) {
      value = (value << 8n) | BigInt(buf.readUInt8(offset + i));
    }
    return bigToSafeNumber(value, `tar ${label}`);
  }
  const end = offset + length;
  let i = offset;
  while (i < end) {
    const b = buf.readUInt8(i);
    if (b !== 0 && b !== 0x20) break;
    i += 1;
  }
  let digits = '';
  while (i < end) {
    const b = buf.readUInt8(i);
    if (b < 0x30 || b > 0x37) break;
    digits += String.fromCharCode(b);
    i += 1;
  }
  for (; i < end; i += 1) {
    const b = buf.readUInt8(i);
    if (b !== 0 && b !== 0x20) throw new Error(`tar ${label} 字段含非法字符`);
  }
  if (digits.length === 0) return 0;
  const parsed = Number.parseInt(digits, 8);
  if (!Number.isSafeInteger(parsed)) throw new Error(`tar ${label} 超出安全整数范围`);
  return parsed;
}

function parsePaxRecords(buf) {
  const records = Object.create(null);
  let offset = 0;
  while (offset < buf.length) {
    if (buf.readUInt8(offset) === 0) break; // 尾部 NUL 填充
    const sp = buf.indexOf(0x20, offset);
    if (sp === -1) throw new Error('PAX 记录缺少长度分隔空格');
    const lenStr = buf.subarray(offset, sp).toString('ascii');
    if (!/^[0-9]+$/.test(lenStr)) throw new Error(`PAX 记录长度非法：${lenStr}`);
    const len = Number(lenStr);
    if (!Number.isSafeInteger(len) || len <= 0 || offset + len > buf.length) {
      throw new Error(`PAX 记录长度越界：${lenStr}`);
    }
    const rec = buf.subarray(offset, offset + len);
    if (rec.readUInt8(rec.length - 1) !== 0x0a) {
      throw new Error('PAX 记录缺少换行结尾');
    }
    const body = rec.subarray(sp - offset + 1, rec.length - 1).toString('utf8');
    const eq = body.indexOf('=');
    if (eq === -1) throw new Error('PAX 记录缺少 =');
    const key = body.slice(0, eq);
    if (key.length === 0) throw new Error('PAX 记录 key 为空');
    if (!(key in records)) records[key] = body.slice(eq + 1);
    offset += len;
  }
  return records;
}

function parsePaxSize(raw) {
  if (!/^[0-9]+$/.test(raw)) throw new Error(`PAX size 非法：${raw}`);
  const size = Number(raw);
  if (!Number.isSafeInteger(size)) throw new Error('PAX size 超出安全整数范围');
  return size;
}

class TarParser {
  constructor(readMembers) {
    this.readMembers = readMembers;
    this.members = [];
    this.contents = Object.create(null);
    this.state = 'header'; // 'header' | 'data' | 'pad' | 'done'
    this.headerBuf = Buffer.alloc(TAR_BLOCK);
    this.headerFill = 0;
    this.sawZero = false;
    this.ended = false;
    this.dataRemaining = 0;
    this.padRemaining = 0;
    this.dataMode = null; // 'capture' | 'meta' | 'skip'
    this.currentName = null;
    this.captureChunks = [];
    this.metaChunks = [];
    this.metaType = null;
    this.nextPax = Object.create(null);
    this.globalPax = Object.create(null);
    this.gnuName = null;
  }

  write(chunk) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    let offset = 0;
    while (offset < buf.length) {
      if (this.state === 'done') return;
      if (this.state === 'header') {
        const need = TAR_BLOCK - this.headerFill;
        const take = Math.min(need, buf.length - offset);
        buf.copy(this.headerBuf, this.headerFill, offset, offset + take);
        this.headerFill += take;
        offset += take;
        if (this.headerFill === TAR_BLOCK) {
          this.headerFill = 0;
          this.processHeader(this.headerBuf);
        }
        continue;
      }
      if (this.state === 'pad') {
        const take = Math.min(this.padRemaining, buf.length - offset);
        this.padRemaining -= take;
        offset += take;
        if (this.padRemaining === 0) this.finishEntry();
        continue;
      }
      // state === 'data'
      const take = Math.min(this.dataRemaining, buf.length - offset);
      const slice = buf.subarray(offset, offset + take);
      if (this.dataMode === 'capture') this.captureChunks.push(Buffer.from(slice));
      else if (this.dataMode === 'meta') this.metaChunks.push(Buffer.from(slice));
      this.dataRemaining -= take;
      offset += take;
      if (this.dataRemaining === 0) {
        if (this.padRemaining === 0) this.finishEntry();
        else this.state = 'pad';
      }
    }
  }

  finish() {
    if (!this.ended) throw new Error('tar 流提前结束（缺少两个全零结束块，疑似截断）');
  }

  startData({ mode, size, name = null }) {
    this.dataMode = mode;
    this.currentName = name;
    this.dataRemaining = size;
    this.padRemaining = (TAR_BLOCK - (size % TAR_BLOCK)) % TAR_BLOCK;
    this.state = 'data';
  }

  finishEntry() {
    const mode = this.dataMode;
    const currentName = this.currentName;
    this.dataMode = null;
    this.currentName = null;
    this.state = 'header';
    if (mode === 'capture') {
      const data = Buffer.concat(this.captureChunks);
      this.captureChunks = [];
      this.contents[currentName] = data.toString('utf8');
    } else if (mode === 'meta') {
      const data = Buffer.concat(this.metaChunks);
      this.metaChunks = [];
      const type = this.metaType;
      this.metaType = null;
      this.handleMetadata(type, data);
    }
  }

  handleMetadata(type, data) {
    if (type === 'x' || type === 'g') {
      const records = parsePaxRecords(data);
      const target = type === 'x' ? this.nextPax : this.globalPax;
      if (records.path !== undefined) target.path = records.path;
      if (records.size !== undefined) target.size = parsePaxSize(records.size);
    } else if (type === 'L') {
      const nul = data.indexOf(0);
      const name = (nul === -1 ? data : data.subarray(0, nul)).toString('utf8');
      if (name.length > 0) this.gnuName = name;
    }
    // 'K'（GNU longlink）不入成员也不用于取名
  }

  processHeader(block) {
    if (isZeroBlock(block)) {
      if (this.sawZero) {
        this.ended = true;
        this.state = 'done';
      } else {
        this.sawZero = true;
      }
      return;
    }
    if (this.sawZero) {
      throw new Error('结束零块之后出现非零 tar 头（归档损坏）');
    }
    const stored = parseTarNumber(block, 148, 8, 'checksum');
    let computed = 0;
    for (let i = 0; i < TAR_BLOCK; i += 1) {
      computed += i >= 148 && i < 156 ? 0x20 : block.readUInt8(i);
    }
    if (stored !== computed) {
      throw new Error(`tar 头 checksum 不匹配（stored ${stored}, computed ${computed}）`);
    }
    const typeCode = block.readUInt8(156);
    const typeflag = typeCode === 0 ? '\0' : String.fromCharCode(typeCode);
    const headerSize = parseTarNumber(block, 124, 12, 'size');
    if (typeflag === 'x' || typeflag === 'g' || typeflag === 'L' || typeflag === 'K') {
      if (headerSize > MAX_META_BYTES) {
        throw new Error(`tar 元数据条目过大（${headerSize} 字节）`);
      }
      this.metaType = typeflag;
      if (headerSize === 0) {
        this.metaType = null;
        this.handleMetadata(typeflag, Buffer.alloc(0));
      } else {
        this.metaChunks = [];
        this.startData({ mode: 'meta', size: headerSize });
      }
      return;
    }
    const name = readCString(block, 0, 100);
    // 仅 POSIX ustar（magic "ustar\0"）在 345 处有 prefix；old GNU 该区为 atime/ctime
    const magic = block.subarray(257, 263).toString('latin1');
    const prefix = magic === 'ustar\0' ? readCString(block, 345, 155) : '';
    const ustarName = prefix.length > 0 ? `${prefix}/${name}` : name;
    const paxPath = this.nextPax.path ?? this.globalPax.path;
    const paxSize = this.nextPax.size ?? this.globalPax.size;
    const entryName = paxPath ?? this.gnuName ?? ustarName;
    const entrySize = paxSize ?? headerSize;
    this.nextPax = Object.create(null);
    this.gnuName = null;

    const isRegular =
      (typeflag === '0' || typeflag === '\0' || typeflag === '7') && !entryName.endsWith('/');
    if (isRegular) {
      const normalized = normalizeMemberName(entryName);
      if (normalized.length > 0) {
        this.members.push(normalized);
        if (this.readMembers.has(normalized) && entrySize <= MAX_CAPTURE_BYTES) {
          if (entrySize === 0) {
            this.contents[normalized] = '';
          } else {
            this.captureChunks = [];
            this.startData({ mode: 'capture', size: entrySize, name: normalized });
            return;
          }
        }
      }
    }
    if (entrySize > 0) this.startData({ mode: 'skip', size: entrySize });
  }
}

/**
 * 流式读取 tar.zst 成员清单，并按需解码 readMembers 命中成员（UTF-8，≤4MiB）。
 * @param {string} filePath
 * @param {{ readMembers?: string[] }} [options]
 * @returns {Promise<{ members: string[], contents: Record<string, string> }>}
 */
export async function inspectTarZst(filePath, options = {}) {
  try {
    const parser = new TarParser(normalizeReadSet(options?.readMembers));
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        try {
          parser.write(chunk);
          callback();
        } catch (err) {
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      }
    });
    await pipeline(fs.createReadStream(filePath), zlib.createZstdDecompress(), sink);
    parser.finish();
    return { members: parser.members, contents: parser.contents };
  } catch (err) {
    throw wrapArchiveError(filePath, err);
  }
}

// ---------------------------------------------------------------------------
// zip（EOCD + 中央目录；支持 zip64）
// ---------------------------------------------------------------------------

async function readAt(fh, position, length, what) {
  if (!Number.isSafeInteger(position) || position < 0 || length < 0) {
    throw new Error(`zip 读取范围非法（${what}）`);
  }
  const buf = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await fh.read(buf, filled, length - filled, position + filled);
    if (bytesRead === 0) throw new Error(`zip 截断（${what}）`);
    filled += bytesRead;
  }
  return buf;
}

function readU64Field(buf, offset, label) {
  return bigToSafeNumber(buf.readBigUInt64LE(offset), `zip64 ${label}`);
}

function findExtraField(extra, id) {
  let p = 0;
  while (p + 4 <= extra.length) {
    const fieldId = extra.readUInt16LE(p);
    const size = extra.readUInt16LE(p + 2);
    if (p + 4 + size > extra.length) throw new Error('中央目录 extra 字段损坏');
    if (fieldId === id) return extra.subarray(p + 4, p + 4 + size);
    p += 4 + size;
  }
  return null;
}

function parseZip64Extra(extra, sentinels) {
  const z64 = findExtraField(extra, 0x0001);
  if (z64 === null) {
    throw new Error('zip64 extra 字段 0x0001 缺失（不支持的 zip64 形态）');
  }
  let q = 0;
  const nextU64 = (label) => {
    if (q + 8 > z64.length) throw new Error(`zip64 extra 字段截断（${label}）`);
    const value = z64.readBigUInt64LE(q);
    q += 8;
    return bigToSafeNumber(value, `zip64 ${label}`);
  };
  const out = { ...sentinels };
  if (sentinels.needUncompressed) out.uncompressedSize = nextU64('uncompressed size');
  if (sentinels.needCompressed) out.compressedSize = nextU64('compressed size');
  if (sentinels.needOffset) out.localOffset = nextU64('local header offset');
  if (sentinels.needDisk) {
    if (q + 4 > z64.length) throw new Error('zip64 extra 字段截断（disk start）');
    out.diskStart = z64.readUInt32LE(q);
  }
  return out;
}

async function readZipMember(fh, entry, fileSize) {
  if ((entry.flags & 0x0001) !== 0) {
    throw new Error(`不支持加密 zip 成员：${entry.name}`);
  }
  if (entry.uncompressedSize > MAX_CAPTURE_BYTES) return undefined;
  if (entry.localOffset < 0 || entry.localOffset + 30 > fileSize) {
    throw new Error(`zip 本地头越界：${entry.name}`);
  }
  const local = await readAt(fh, entry.localOffset, 30, `本地头 ${entry.name}`);
  if (local.readUInt32LE(0) !== SIG_LOCAL) {
    throw new Error(`zip 本地头签名非法：${entry.name}`);
  }
  const localNameLen = local.readUInt16LE(26);
  const localExtraLen = local.readUInt16LE(28);
  const dataOffset = entry.localOffset + 30 + localNameLen + localExtraLen;
  if (dataOffset + entry.compressedSize > fileSize) {
    throw new Error(`zip 成员数据越界：${entry.name}`);
  }
  const compressed = await readAt(fh, dataOffset, entry.compressedSize, `成员数据 ${entry.name}`);
  let data;
  if (entry.method === 0) {
    data = compressed;
  } else if (entry.method === 8) {
    try {
      data = zlib.inflateRawSync(compressed, { maxOutputLength: MAX_CAPTURE_BYTES });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`zip 成员的 deflate 解压失败（${entry.name}）：${reason}`, { cause: err });
    }
  } else {
    throw new Error(`不支持的 zip 压缩方法 ${entry.method}：${entry.name}`);
  }
  if (data.length !== entry.uncompressedSize) {
    throw new Error(`zip 成员解压长度与中央目录不符：${entry.name}`);
  }
  const actualCrc = zlib.crc32(data) >>> 0;
  if (actualCrc !== (entry.crc >>> 0)) {
    throw new Error(`zip 成员 CRC32 不匹配：${entry.name}`);
  }
  return data.toString('utf8');
}

/**
 * 读取 zip 成员清单，并按需解压 readMembers 命中成员（UTF-8，≤4MiB）。
 * @param {string} filePath
 * @param {{ readMembers?: string[] }} [options]
 * @returns {Promise<{ members: string[], contents: Record<string, string> }>}
 */
export async function inspectZip(filePath, options = {}) {
  let fh;
  try {
    const readSet = normalizeReadSet(options?.readMembers);
    fh = await fs.promises.open(filePath, 'r');
    const stat = await fh.stat();
    const fileSize = stat.size;
    if (fileSize < 22) throw new Error('zip 文件过小，缺少 EOCD');

    const tailLen = Math.min(fileSize, 22 + U16_MAX);
    const tailStart = fileSize - tailLen;
    const tail = await readAt(fh, tailStart, tailLen, 'EOCD 尾部');
    let eocdIdx = -1;
    let fallbackIdx = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) !== SIG_EOCD) continue;
      const commentLen = tail.readUInt16LE(i + 20);
      if (i + 22 + commentLen === tail.length) {
        eocdIdx = i;
        break;
      }
      if (fallbackIdx === -1 && i + 22 + commentLen <= tail.length) fallbackIdx = i;
    }
    if (eocdIdx === -1) eocdIdx = fallbackIdx;
    if (eocdIdx === -1) throw new Error('未找到 zip EOCD 签名（损坏或截断）');

    const eocdOffset = tailStart + eocdIdx;
    const diskNo = tail.readUInt16LE(eocdIdx + 4);
    const cdDisk = tail.readUInt16LE(eocdIdx + 6);
    const entriesOnDisk = tail.readUInt16LE(eocdIdx + 8);
    let totalEntries = tail.readUInt16LE(eocdIdx + 10);
    let cdSize = tail.readUInt32LE(eocdIdx + 12);
    let cdOffset = tail.readUInt32LE(eocdIdx + 16);
    const zip64Sentinel =
      diskNo === U16_MAX ||
      cdDisk === U16_MAX ||
      entriesOnDisk === U16_MAX ||
      totalEntries === U16_MAX ||
      cdSize === U32_MAX ||
      cdOffset === U32_MAX;

    if (zip64Sentinel) {
      if (eocdOffset < 20) {
        throw new Error('zip64 EOCD 哨兵存在但定位器缺失（不支持的 zip64 形态）');
      }
      const locator = await readAt(fh, eocdOffset - 20, 20, 'zip64 EOCD 定位器');
      if (locator.readUInt32LE(0) !== SIG_ZIP64_LOCATOR) {
        throw new Error('zip64 EOCD 哨兵存在但定位器缺失（不支持的 zip64 形态）');
      }
      const zip64EocdDisk = locator.readUInt32LE(4);
      const zip64EocdOffset = readU64Field(locator, 8, 'EOCD 记录偏移');
      const totalDisks = locator.readUInt32LE(16);
      if (zip64EocdDisk !== 0 || totalDisks !== 1) {
        throw new Error('不支持多磁盘 zip64 归档');
      }
      if (zip64EocdOffset + 56 > fileSize) {
        throw new Error('zip64 EOCD 记录越界（截断的 zip64 归档）');
      }
      const rec = await readAt(fh, zip64EocdOffset, 56, 'zip64 EOCD 记录');
      if (rec.readUInt32LE(0) !== SIG_ZIP64_EOCD) {
        throw new Error('zip64 EOCD 记录签名非法');
      }
      const recordSize = readU64Field(rec, 4, 'EOCD 记录大小');
      if (recordSize < 44) throw new Error('zip64 EOCD 记录大小非法');
      if (zip64EocdOffset + 12 + recordSize > fileSize) {
        throw new Error('zip64 EOCD 记录越界（截断的 zip64 归档）');
      }
      const zDiskNo = rec.readUInt32LE(16);
      const zCdDisk = rec.readUInt32LE(20);
      if (zDiskNo !== 0 || zCdDisk !== 0) throw new Error('不支持多磁盘 zip64 归档');
      const zEntriesOnDisk = readU64Field(rec, 24, '本磁盘条目数');
      totalEntries = readU64Field(rec, 32, '总条目数');
      if (zEntriesOnDisk !== totalEntries) {
        throw new Error('zip64 EOCD 本磁盘条目数与总条目数不一致（不支持多磁盘 zip64 归档）');
      }
      cdSize = readU64Field(rec, 40, '中央目录大小');
      cdOffset = readU64Field(rec, 48, '中央目录偏移');
    } else if (diskNo !== 0 || cdDisk !== 0) {
      throw new Error('不支持多磁盘 zip 归档');
    } else if (entriesOnDisk !== totalEntries) {
      throw new Error('zip EOCD 本磁盘条目数与总条目数不一致（不支持多磁盘 zip 归档）');
    }

    if (cdOffset + cdSize > fileSize) {
      throw new Error('zip 中央目录越界（损坏或截断）');
    }
    if (totalEntries > 0 && cdSize === 0) {
      throw new Error('zip 中央目录为空但条目数非零');
    }
    if (totalEntries > Math.floor(cdSize / 46)) {
      throw new Error('zip 中央目录条目数超过目录大小可容纳上限');
    }
    const cd = await readAt(fh, cdOffset, cdSize, '中央目录');
    const members = [];
    const requested = [];
    let pos = 0;
    for (let i = 0; i < totalEntries; i += 1) {
      if (pos + 46 > cd.length) throw new Error(`zip 中央目录在第 ${i} 条处截断`);
      if (cd.readUInt32LE(pos) !== SIG_CD) {
        throw new Error(`zip 中央目录第 ${i} 条签名非法`);
      }
      const flags = cd.readUInt16LE(pos + 8);
      const method = cd.readUInt16LE(pos + 10);
      const crc = cd.readUInt32LE(pos + 16);
      const compressedSize32 = cd.readUInt32LE(pos + 20);
      const uncompressedSize32 = cd.readUInt32LE(pos + 24);
      const nameLen = cd.readUInt16LE(pos + 28);
      const extraLen = cd.readUInt16LE(pos + 30);
      const commentLen = cd.readUInt16LE(pos + 32);
      const diskStart16 = cd.readUInt16LE(pos + 34);
      const externalAttrs = cd.readUInt32LE(pos + 38);
      const localOffset32 = cd.readUInt32LE(pos + 42);
      const headerEnd = pos + 46;
      const entryEnd = headerEnd + nameLen + extraLen + commentLen;
      if (entryEnd > cd.length) throw new Error(`zip 中央目录第 ${i} 条截断`);
      const nameBytes = cd.subarray(headerEnd, headerEnd + nameLen);
      const extra = cd.subarray(headerEnd + nameLen, headerEnd + nameLen + extraLen);
      pos = entryEnd;

      const needUncompressed = uncompressedSize32 === U32_MAX;
      const needCompressed = compressedSize32 === U32_MAX;
      const needOffset = localOffset32 === U32_MAX;
      const needDisk = diskStart16 === U16_MAX;
      let compressedSize = compressedSize32;
      let uncompressedSize = uncompressedSize32;
      let localOffset = localOffset32;
      let diskStart = diskStart16;
      if (needUncompressed || needCompressed || needOffset || needDisk) {
        const z64 = parseZip64Extra(extra, {
          needUncompressed,
          needCompressed,
          needOffset,
          needDisk,
          compressedSize,
          uncompressedSize,
          localOffset,
          diskStart
        });
        compressedSize = z64.compressedSize;
        uncompressedSize = z64.uncompressedSize;
        localOffset = z64.localOffset;
        diskStart = z64.diskStart;
      }
      if (diskStart !== 0) throw new Error('不支持多磁盘 zip 归档');

      const useUtf8 = (flags & 0x0800) !== 0;
      const rawName = nameBytes.toString(useUtf8 ? 'utf8' : 'latin1');
      const unixMode = (externalAttrs >>> 16) & 0xf000;
      const isDir = rawName.endsWith('/') || unixMode === 0x4000;
      if (isDir || unixMode === 0xa000) continue; // 目录 / 符号链接不入成员
      const normalized = normalizeMemberName(rawName);
      if (normalized.length === 0) continue;
      members.push(normalized);
      if (readSet.has(normalized)) {
        requested.push({
          name: normalized,
          flags,
          method,
          crc,
          compressedSize,
          uncompressedSize,
          localOffset
        });
      }
    }

    const contents = Object.create(null);
    for (const entry of requested) {
      const value = await readZipMember(fh, entry, fileSize);
      if (value !== undefined) contents[entry.name] = value;
    }
    return { members, contents };
  } catch (err) {
    throw wrapArchiveError(filePath, err);
  } finally {
    if (fh) {
      try {
        await fh.close();
      } catch {
        // 忽略关闭失败，避免掩盖主流程错误
      }
    }
  }
}
