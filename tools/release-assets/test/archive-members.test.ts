// archive-members.test.ts — 归档成员读取模块（tar.zst 流式 + zip 中央目录）单测。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inspectTarZst, inspectZip } from '../archive-members.mjs';
import {
  makeTarBytes,
  makeZipBytes,
  writeTarZst,
  writeZip,
  writeZip64Bytes
} from './archive-fixtures';

let tmpRoot: string;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-archive-members-'));
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('inspectTarZst', () => {
  it('inspectTarZst 列出常规文件、规范化 ./ 与目录项、支持 PAX path 与 GNU longname', async () => {
    const plainFile = path.join(tmpRoot, 'plain.tar.zst');
    const ustarLong = `ustar/${'seg/'.repeat(25)}file.txt`;
    writeTarZst(
      plainFile,
      [
        { path: './a.txt', content: 'A' },
        { path: './dir/', content: '' },
        { path: './dir/b.txt', content: 'B' },
        { path: 'c/d.txt', content: 'D' },
        { path: ustarLong, content: 'U' }
      ],
      { dirs: ['./emptydir/'] }
    );
    const plain = await inspectTarZst(plainFile);
    expect(plain.members).toEqual(['a.txt', 'dir/b.txt', 'c/d.txt', ustarLong]);
    expect(plain.contents).toEqual({});

    const paxFile = path.join(tmpRoot, 'pax.tar.zst');
    writeTarZst(
      paxFile,
      [
        { path: 'pax/one.txt', content: 'p1' },
        { path: 'pax/二.txt', content: 'p2' }
      ],
      { pax: true, paxSize: true, paxGlobal: true }
    );
    const paxResult = await inspectTarZst(paxFile, { readMembers: ['pax/one.txt', 'pax/二.txt'] });
    expect(paxResult.members).toEqual(['pax/one.txt', 'pax/二.txt']);
    expect(paxResult.contents).toEqual({ 'pax/one.txt': 'p1', 'pax/二.txt': 'p2' });

    const gnuPath = `gnu/${'long-'.repeat(30)}name.txt`;
    const gnuFile = path.join(tmpRoot, 'gnu.tar.zst');
    writeTarZst(gnuFile, [{ path: gnuPath, content: 'G' }], { gnuLongName: true });
    const gnu = await inspectTarZst(gnuFile, { readMembers: [gnuPath] });
    expect(gnu.members).toEqual([gnuPath]);
    expect(gnu.contents[gnuPath]).toBe('G');

    const b256File = path.join(tmpRoot, 'b256.tar.zst');
    writeTarZst(b256File, [{ path: 'big-size.txt', content: 'b256' }], { base256Size: true });
    const b256 = await inspectTarZst(b256File, { readMembers: ['big-size.txt'] });
    expect(b256.members).toEqual(['big-size.txt']);
    expect(b256.contents['big-size.txt']).toBe('b256');
  });

  it('inspectTarZst readMembers 解码指定成员内容、忽略未请求成员', async () => {
    const exact = 'e'.repeat(4 * 1024 * 1024);
    const file = path.join(tmpRoot, 'read.tar.zst');
    writeTarZst(file, [
      { path: './keep/a.txt', content: 'hello 世界' },
      { path: 'keep/b.txt', content: 'should not be read' },
      { path: 'keep/big.txt', content: `${exact}x` },
      { path: 'keep/exact.txt', content: exact }
    ]);
    const result = await inspectTarZst(file, {
      readMembers: ['./keep/a.txt', 'keep/big.txt', 'keep/exact.txt']
    });
    expect(result.members).toEqual(['keep/a.txt', 'keep/b.txt', 'keep/big.txt', 'keep/exact.txt']);
    expect(result.contents['keep/a.txt']).toBe('hello 世界');
    expect(result.contents['keep/b.txt']).toBeUndefined();
    expect(result.contents['keep/big.txt']).toBeUndefined();
    expect(result.contents['keep/exact.txt']).toBe(exact);
    expect(Object.keys(result.contents).sort()).toEqual(['keep/a.txt', 'keep/exact.txt']);
  });
});

describe('inspectZip', () => {
  it('inspectZip 列出成员并读取指定成员内容；支持子目录与 UTF-8 名', async () => {
    const file = path.join(tmpRoot, 'sample.zip');
    writeZip(file, [
      { path: './index.html', content: '<html>' },
      { path: 'assets/', content: '' },
      { path: 'sub/dir/file.txt', content: 'deflated 内容', deflate: true },
      { path: 'utf8-测试.txt', content: '你好，世界' },
      { path: 'stored.txt', content: 'STORE-OK' },
      { path: 'big.txt', content: `x${'y'.repeat(4 * 1024 * 1024)}`, deflate: true }
    ]);
    const result = await inspectZip(file, {
      readMembers: ['sub/dir/file.txt', 'utf8-测试.txt', 'stored.txt', 'big.txt']
    });
    expect(result.members).toEqual([
      'index.html',
      'sub/dir/file.txt',
      'utf8-测试.txt',
      'stored.txt',
      'big.txt'
    ]);
    expect(result.contents).toEqual({
      'sub/dir/file.txt': 'deflated 内容',
      'utf8-测试.txt': '你好，世界',
      'stored.txt': 'STORE-OK'
    });
    expect(result.contents['index.html']).toBeUndefined();
    expect(result.contents['big.txt']).toBeUndefined();

    // 未置 UTF-8 flag（bit 11）时按 latin1 解码名字
    const latinFile = path.join(tmpRoot, 'latin1.zip');
    writeZip(latinFile, [{ path: 'café.txt', content: 'L' }], { utf8: false });
    expect((await inspectZip(latinFile)).members).toEqual(['café.txt']);
  });

  it('损坏/截断归档抛明确错误（含文件名）', async () => {
    const zipBytes = makeZipBytes([{ path: 'a.txt', content: 'A'.repeat(200) }]);
    const truncatedZip = path.join(tmpRoot, 'truncated.zip');
    fs.writeFileSync(truncatedZip, zipBytes.subarray(0, Math.floor(zipBytes.length / 2)));
    await expect(inspectZip(truncatedZip)).rejects.toThrow(/\[archive\]/);
    await expect(inspectZip(truncatedZip)).rejects.toThrow(truncatedZip);

    const cutEocd = path.join(tmpRoot, 'cut-eocd.zip');
    fs.writeFileSync(cutEocd, zipBytes.subarray(0, zipBytes.length - 8));
    await expect(inspectZip(cutEocd)).rejects.toThrow(cutEocd);

    const tarZst = zlib.zstdCompressSync(makeTarBytes([{ path: 'a.txt', content: 'A'.repeat(200) }]));
    const truncatedTar = path.join(tmpRoot, 'truncated.tar.zst');
    fs.writeFileSync(truncatedTar, tarZst.subarray(0, Math.floor(tarZst.length / 2)));
    await expect(inspectTarZst(truncatedTar)).rejects.toThrow(/\[archive\]/);
    await expect(inspectTarZst(truncatedTar)).rejects.toThrow(truncatedTar);

    const rawNoEnd = Buffer.from(makeTarBytes([{ path: 'a.txt', content: 'A' }])).subarray(
      0,
      -1024
    );
    const noEnd = path.join(tmpRoot, 'no-end-blocks.tar.zst');
    fs.writeFileSync(noEnd, zlib.zstdCompressSync(rawNoEnd));
    await expect(inspectTarZst(noEnd)).rejects.toThrow(noEnd);
    await expect(inspectTarZst(noEnd)).rejects.toThrow(/截断|结束/);

    const rawTar = Buffer.from(makeTarBytes([{ path: 'a.txt', content: 'A' }]));
    rawTar.writeUInt8(rawTar.readUInt8(100) ^ 0x01, 100);
    const badChecksum = path.join(tmpRoot, 'bad-checksum.tar.zst');
    fs.writeFileSync(badChecksum, zlib.zstdCompressSync(rawTar));
    await expect(inspectTarZst(badChecksum)).rejects.toThrow(/checksum/i);
    await expect(inspectTarZst(badChecksum)).rejects.toThrow(badChecksum);

    const missing = path.join(tmpRoot, 'does-not-exist.zip');
    await expect(inspectZip(missing)).rejects.toThrow(missing);
  });

  it('zip64 EOCD/extra 支持或明确 fail-closed', async () => {
    const file = path.join(tmpRoot, 'zip64.zip');
    writeZip64Bytes(file, [
      { path: 'zip64/hello.txt', content: 'zip64 payload' },
      { path: 'zip64/deflated.txt', content: 'deflated zip64'.repeat(10), deflate: true }
    ]);
    const result = await inspectZip(file, {
      readMembers: ['zip64/hello.txt', 'zip64/deflated.txt']
    });
    expect(result.members).toEqual(['zip64/hello.txt', 'zip64/deflated.txt']);
    expect(result.contents).toEqual({
      'zip64/hello.txt': 'zip64 payload',
      'zip64/deflated.txt': 'deflated zip64'.repeat(10)
    });

    // EOCD 哨兵但缺 zip64 定位器 → 必须以含 zip64 的明确错误 fail-closed，不得静默返回空列表
    const brokenFile = path.join(tmpRoot, 'zip64-missing-locator.zip');
    const bytes = Buffer.from(makeZipBytes([{ path: 'a.txt', content: 'A' }]));
    const eocdOffset = bytes.length - 22;
    bytes.writeUInt16LE(0xffff, eocdOffset + 10);
    bytes.writeUInt32LE(0xffffffff, eocdOffset + 16);
    fs.writeFileSync(brokenFile, bytes);
    await expect(inspectZip(brokenFile)).rejects.toThrow(/zip64/i);
    await expect(inspectZip(brokenFile)).rejects.toThrow(brokenFile);
  });
});
