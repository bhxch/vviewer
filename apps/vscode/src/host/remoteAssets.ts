// remoteAssets.ts — VSCode 在线按需资产通道（Task 12）。
//
// 纯 host 侧模块：可被单测直测（fetch / fs / gunzip 全注入）。真实运行期：
// - grammar：多 CDN base manifest 合并（内存缓存）→ 按需下载 wasm 与 queries（含
//   `; inherits:` 父查询目录）到
//   `<globalStorage>/grammars-cache/<versionKey>/<lang>/` 与 `.../queries/<lang>/`；
//   临时文件 + rename 原子落盘；`queries/<lang>/.complete` 为完成标记（写后二次打开/
//   新 provider 实例命中磁盘缓存，零网络请求）
// - foreign 资产：按 `@file-viewer/assets-*@3.4.2` npm tarball 下载 + gunzip + 解包
//   `package/viewer/**` 到 `<globalStorage>/foreign-assets-cache/<versionKey>/<pkg>/`，
//   同样 `.complete` 标记与原子目录替换
// - versionKey 隔离：`cleanup(versionKey)` 删除其他版本目录（grammar 与 foreign）
//
// 注意：host bundle 禁静态 node 内建 import（构建期 unresolved import 门只豁免
// `vscode`）→ 默认 fs/zlib 经变量动态 import 惰性加载；测试全部注入替身。
import type { RemoteLanguageTable } from './protocol';

export type RemoteAssetErrorReason =
  | 'no-cdn-bases'
  | 'manifest-unavailable'
  | 'grammar-not-found'
  | 'download-failed'
  | 'foreign-package-unsupported'
  | 'foreign-download-failed'
  | 'foreign-extract-failed';

export class RemoteAssetError extends Error {
  readonly reason: RemoteAssetErrorReason;
  readonly detail?: string;

  constructor(reason: RemoteAssetErrorReason, detail?: string, cause?: unknown) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = 'RemoteAssetError';
    this.reason = reason;
    this.detail = detail;
    if (cause !== undefined) {
      (this as { cause?: unknown }).cause = cause;
    }
  }
}

/** 透出类型化 reason；非 RemoteAssetError 回落 error.message（或 String）。 */
export function remoteAssetErrorReason(err: unknown): string {
  if (err instanceof RemoteAssetError) return err.reason;
  if (err instanceof Error) return err.message;
  return String(err);
}

export interface FetchResponseLike {
  ok: boolean;
  status?: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal }
) => Promise<FetchResponseLike>;

export interface RemoteStat {
  isDirectory(): boolean;
  isFile?(): boolean;
  size?: number;
}

export interface RemoteFs {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  mkdir(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  rename(from: string, to: string): Promise<void>;
  rm(path: string, opts?: { recursive?: boolean; force?: boolean }): Promise<void>;
  stat(path: string): Promise<RemoteStat>;
}

interface NodeFsPromisesLike {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  mkdir(path: string, opts?: { recursive?: boolean }): Promise<void>;
  readdir(path: string): Promise<string[]>;
  rename(from: string, to: string): Promise<void>;
  rm(path: string, opts?: { recursive?: boolean; force?: boolean }): Promise<void>;
  stat(path: string): Promise<RemoteStat>;
}

/** 变量动态 import 避开 esbuild 静态 node 内建 import 记录（host 门唯一豁免 vscode）。 */
async function importNodeBuiltin<T>(name: string): Promise<T> {
  const spec = ['node', name].join(':');
  return (await import(/* @vite-ignore */ spec)) as T;
}

let defaultFspPromise: Promise<NodeFsPromisesLike> | null = null;

function getDefaultFsp(): Promise<NodeFsPromisesLike> {
  defaultFspPromise ??= importNodeBuiltin<NodeFsPromisesLike>('fs/promises');
  return defaultFspPromise;
}

function defaultRemoteFs(): RemoteFs {
  return {
    readFile: async (p) => new Uint8Array(await (await getDefaultFsp()).readFile(p)),
    writeFile: async (p, data) => {
      await (await getDefaultFsp()).writeFile(p, data);
    },
    mkdir: async (p) => {
      await (await getDefaultFsp()).mkdir(p, { recursive: true });
    },
    readdir: async (p) => (await getDefaultFsp()).readdir(p),
    rename: async (from, to) => {
      await (await getDefaultFsp()).rename(from, to);
    },
    rm: async (p, opts) => {
      await (await getDefaultFsp()).rm(p, {
        recursive: opts?.recursive ?? true,
        force: opts?.force ?? true
      });
    },
    stat: async (p) => (await getDefaultFsp()).stat(p)
  };
}

function defaultFetchImpl(): FetchLike {
  const fetchFn = (
    globalThis as { fetch?: (url: string, init?: { signal?: AbortSignal }) => Promise<unknown> }
  ).fetch;
  if (typeof fetchFn !== 'function') {
    return async () => {
      throw new Error('fetch is unavailable in this runtime');
    };
  }
  return (url, init) => fetchFn(url, init) as Promise<FetchResponseLike>;
}

async function defaultGunzip(data: Uint8Array): Promise<Uint8Array> {
  const zlib = await importNodeBuiltin<{ gunzipSync(input: Uint8Array): Uint8Array }>('zlib');
  return new Uint8Array(zlib.gunzipSync(data));
}

export interface ForeignEnsureResult {
  package: string;
  base: string;
  fromCache: boolean;
}

export interface GrammarReadyResult {
  lang: string;
  entry: { file: string; aliases?: string[]; base: string };
  grammarsBase: string;
  queriesBase: string;
  fromCache: boolean;
}

export interface RemoteAssetProviderOptions {
  /** 宿主 globalStorage 路径（`globalStorageUri.fsPath`） */
  globalStorageUri: string;
  cdnBases: string[];
  versionKey: string;
  foreignBaseUrls?: Record<string, string>;
  /** query 目录别名表（grammar 语言 id → queries 目录名列表；Task 9 查询下载消费） */
  queryDirAliases?: Record<string, string[]>;
  fetchImpl?: FetchLike;
  /** 单次网络请求超时上限（毫秒；默认 30s，<=0/非有限值关闭超时） */
  fetchTimeoutMs?: number;
  fs?: RemoteFs;
  gunzipImpl?: (data: Uint8Array) => Promise<Uint8Array>;
}

const DEFAULT_FETCH_TIMEOUT_MS = 120_000;

interface ManifestGrammarEntry {
  lang: string;
  file: string;
  aliases?: string[];
  sourceBase: string;
}

interface ManifestIndex {
  byLang: Map<string, ManifestGrammarEntry>;
  byAlias: Map<string, string>;
  /** 所有 CDN base 的 manifest 是否全部成功（部分失败时索引残缺，未命中需重拉重试） */
  complete: boolean;
}

interface QueryDirFetchResult {
  /** 命中目录名；null 表示所有 base/候选目录均无查询文件（files 各值为 undefined） */
  dirName: string | null;
  files: Record<string, string | undefined>;
}

const SAFE_SEGMENT_RE = /^[A-Za-z0-9._+-]+$/;
const SAFE_WASM_FILE_RE = /^[A-Za-z0-9._+-]+\.wasm$/i;
const QUERY_FILES = ['highlights.scm', 'injections.scm', 'locals.scm', 'tags.scm'] as const;

function isSafeSegment(value: string): boolean {
  return (
    value !== '' &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\\') &&
    !value.includes('\0') &&
    SAFE_SEGMENT_RE.test(value)
  );
}

/**
 * 规范化 query 目录别名表：key 小写化并按 isSafeSegment 过滤非法目录名，值同样按
 * isSafeSegment 过滤并按小写去重保序，空数组丢弃；畸形输入（非对象、非数组值、非字符串项）
 * 安全忽略。
 */
function normalizeQueryDirAliases(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const lower = key.toLowerCase();
    if (lower === '' || !isSafeSegment(lower) || !Array.isArray(value)) continue;
    const entries = Object.prototype.hasOwnProperty.call(out, lower) ? out[lower]! : [];
    for (const item of value) {
      if (typeof item !== 'string' || !isSafeSegment(item)) continue;
      if (entries.some((existing) => existing.toLowerCase() === item.toLowerCase())) continue;
      entries.push(item);
    }
    if (entries.length > 0) out[lower] = entries;
  }
  return out;
}

function normalizeUrlBase(base: string): string {
  const trimmed = base.trim();
  if (trimmed === '') return '';
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

function joinFsPath(base: string, ...segments: string[]): string {
  const useBackslash = base.includes('\\') && !base.includes('/');
  const sep = useBackslash ? '\\' : '/';
  const head = base.replace(/[\\/]+$/, '');
  const tail = segments.map((s) => s.replace(/^[\\/]+|[\\/]+$/g, '')).filter((s) => s !== '');
  return [head, ...tail].join(sep);
}

function dirBase(pathValue: string): string {
  return pathValue.endsWith('/') || pathValue.endsWith('\\') ? pathValue : `${pathValue}/`;
}

function tempSuffix(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeVersionKey(value: string): string {
  const trimmed = (typeof value === 'string' ? value : '').trim();
  const cleaned = trimmed.replace(/[^A-Za-z0-9._+-]/g, '_');
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? 'dev' : cleaned;
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** 从 grammars/ 基址推导 sibling queries/ 基址（尾斜杠）。 */
export function deriveQueriesBase(grammarsBase: string): string {
  const trimmed = grammarsBase.trim();
  if (trimmed === '') return '';
  const noTrail = trimmed.replace(/\/+$/, '');
  if (/\/grammars$/i.test(noTrail)) {
    return `${noTrail.slice(0, -'grammars'.length)}queries/`;
  }
  return `${noTrail}/queries/`;
}

/** 单条 tar 文件项（已解出数据；仅常规文件）。 */
export interface TarEntry {
  path: string;
  data: Uint8Array;
}

function parseOctal(bytes: Uint8Array, start: number, length: number): number {
  let text = '';
  for (let i = start; i < start + length; i++) {
    const b = bytes[i]!;
    if (b === 0) break;
    text += String.fromCharCode(b);
  }
  const trimmed = text.replace(/[^0-7]/g, '');
  return trimmed === '' ? 0 : parseInt(trimmed, 8);
}

function readCString(bytes: Uint8Array, start: number, length: number): string {
  let end = start;
  const max = Math.min(bytes.length, start + length);
  while (end < max && bytes[end] !== 0) end++;
  return new TextDecoder().decode(bytes.subarray(start, end));
}

/**
 * 解析 PAX 扩展头记录（`<长度> <key>=<value>\n`）。长度与偏移均按 **UTF-8 字节**
 * 计算（非字符索引），非 ASCII 路径不会错切。
 */
function parsePaxRecords(data: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    if (space < 0) break;
    const len = Number.parseInt(decodeUtf8(data.subarray(offset, space)), 10);
    if (!Number.isFinite(len) || len <= 0 || offset + len > data.length) break;
    let end = offset + len;
    if (data[end - 1] === 0x0a) end -= 1;
    const body = data.subarray(space + 1, end);
    const eq = body.indexOf(0x3d);
    if (eq > 0) {
      out.set(decodeUtf8(body.subarray(0, eq)), decodeUtf8(body.subarray(eq + 1)));
    }
    offset += len;
  }
  return out;
}

/** ustar 头校验和：checksum 字段按空格计入，与头部存储值对比（非法头拒绝解析）。 */
function isValidTarChecksum(tar: Uint8Array, offset: number): boolean {
  const stored = parseOctal(tar, offset + 148, 8);
  let sum = 0;
  for (let i = 0; i < 512; i++) {
    sum += i >= 148 && i < 156 ? 0x20 : tar[offset + i]!;
  }
  return stored === sum;
}

/**
 * 解析 tar（ustar + GNU longname + PAX path 覆盖）。仅返回常规文件条目；
 * 路径穿越消毒交给消费方（foreign 解包只取 package/viewer/**）。
 */
export function extractTarEntries(tar: Uint8Array): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  let longName: string | null = null;
  let paxPath: string | null = null;
  let paxSize: number | null = null;
  while (offset + 512 <= tar.length) {
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (tar[offset + i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;
    if (!isValidTarChecksum(tar, offset)) {
      throw new Error(`invalid tar header checksum at offset ${offset}`);
    }
    const typeFlag = String.fromCharCode(tar[offset + 156] || 0x30);
    const rawName = readCString(tar, offset, 100);
    const prefix = readCString(tar, offset + 345, 155);
    const headerName = prefix !== '' ? `${prefix}/${rawName}` : rawName;
    const headerSize = parseOctal(tar, offset + 124, 12);
    const size = paxSize ?? headerSize;
    const dataStart = offset + 512;
    const dataEnd = Math.min(tar.length, dataStart + Math.max(0, size));
    const data = tar.subarray(dataStart, dataEnd);
    if (typeFlag === 'L') {
      longName = decodeUtf8(data).replace(/\0+$/, '').replace(/\n$/, '');
    } else if (typeFlag === 'x') {
      const records = parsePaxRecords(data);
      if (records.has('path')) paxPath = records.get('path')!;
      if (records.has('size')) {
        const n = Number.parseInt(records.get('size')!, 10);
        if (Number.isFinite(n)) paxSize = n;
      }
    } else if (typeFlag === 'g') {
      // PAX global header：忽略
    } else if (typeFlag === '0' || typeFlag === '\0') {
      const path = paxPath ?? longName ?? headerName;
      entries.push({ path, data: data.slice() });
      longName = null;
      paxPath = null;
      paxSize = null;
    } else {
      // 目录（5）/其它特殊类型：不进常规文件表，清空待应用的扩展头状态
      longName = null;
      paxPath = null;
      paxSize = null;
    }
    const padding = size % 512 === 0 ? 0 : 512 - (size % 512);
    offset = dataStart + Math.max(0, size) + padding;
  }
  return entries;
}

async function ensureDir(fs: RemoteFs, dir: string): Promise<void> {
  await fs.mkdir(dir);
}

async function pathExists(fs: RemoteFs, pathValue: string): Promise<RemoteStat | null> {
  try {
    return await fs.stat(pathValue);
  } catch {
    return null;
  }
}

async function writeAtomic(fs: RemoteFs, dest: string, data: Uint8Array): Promise<void> {
  const slash = dest.lastIndexOf('/');
  const backslash = dest.lastIndexOf('\\');
  const idx = Math.max(slash, backslash);
  if (idx > 0) await ensureDir(fs, dest.slice(0, idx));
  const tmp = `${dest}.tmp-${tempSuffix()}`;
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, dest);
  } catch (err: unknown) {
    try {
      await fs.rm(tmp, { recursive: false, force: true });
    } catch {
      /* 临时文件清理失败不掩盖原始错误 */
    }
    throw err;
  }
}

function parseQueryInherits(text: string | undefined): string[] {
  if (text === undefined) return [];
  const parents: string[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    if (!trimmed.startsWith(';')) break;
    const match = /^;\s*inherits\s*:\s*(.+)$/i.exec(trimmed);
    if (!match) continue;
    for (const part of match[1]!.split(',')) {
      const name = part.trim();
      if (name !== '') parents.push(name);
    }
  }
  return parents;
}

/**
 * 从 foreign 资产 CDN 基座（jsdelivr npm 路径）推导 npm registry tarball URL。
 * 例：`https://cdn.jsdelivr.net/npm/@file-viewer/assets-data@3.4.2/viewer/`
 * → `https://registry.npmjs.org/@file-viewer/assets-data/-/assets-data-3.4.2.tgz`
 */
export function deriveNpmTarballUrl(baseUrl: string): string | null {
  const match = /\/npm\/(@[^/]+\/[^/@]+|[^/@]+)@([^/]+)/.exec(baseUrl);
  if (!match) return null;
  const fullName = match[1]!;
  const version = match[2]!;
  const unscoped = fullName.startsWith('@') ? (fullName.split('/')[1] ?? '') : fullName;
  if (unscoped === '' || !isSafeSegment(version)) return null;
  return `https://registry.npmjs.org/${fullName}/-/${unscoped}-${version}.tgz`;
}

class RemoteAssetProviderImpl {
  private readonly storage: string;
  private readonly cdnBases: string[];
  private readonly version: string;
  private readonly foreignBaseUrls: Record<string, string>;
  private readonly queryDirAliases: Record<string, string[]>;
  private readonly fetchImpl: FetchLike;
  private readonly fetchTimeoutMs: number;
  private readonly fs: RemoteFs;
  private readonly gunzipImpl: (data: Uint8Array) => Promise<Uint8Array>;
  private manifestPromise: Promise<ManifestIndex> | null = null;
  /** 残缺 manifest 的强制重拉单飞（部分 base 失败后再次 ensure 用） */
  private manifestRefreshPromise: Promise<ManifestIndex> | null = null;
  private readonly grammarInFlight = new Map<string, Promise<GrammarReadyResult>>();
  private readonly foreignInFlight = new Map<string, Promise<ForeignEnsureResult>>();

  constructor(options: RemoteAssetProviderOptions) {
    this.storage = options.globalStorageUri;
    this.cdnBases = (options.cdnBases ?? []).map(normalizeUrlBase).filter((b) => b !== '');
    this.version = sanitizeVersionKey(options.versionKey);
    this.foreignBaseUrls = { ...(options.foreignBaseUrls ?? {}) };
    this.queryDirAliases = normalizeQueryDirAliases(options.queryDirAliases);
    this.fetchImpl = options.fetchImpl ?? defaultFetchImpl();
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
    this.fs = options.fs ?? defaultRemoteFs();
    this.gunzipImpl = options.gunzipImpl ?? defaultGunzip;
  }

  /**
   * 带超时/中止信号的请求执行器：计时覆盖整个请求（含响应体读取），超时触发
   * AbortController，防止 manifest/资产/查询请求在连接或读体阶段悬挂。
   */
  private async withFetchTimeout<T>(
    run: (init: { signal?: AbortSignal } | undefined) => Promise<T>
  ): Promise<T> {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (controller && Number.isFinite(this.fetchTimeoutMs) && this.fetchTimeoutMs > 0) {
      timer = setTimeout(() => controller.abort(), this.fetchTimeoutMs);
      (timer as unknown as { unref?: () => void }).unref?.();
    }
    try {
      return await run(controller ? { signal: controller.signal } : undefined);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  get grammarCacheRoot(): string {
    return joinFsPath(this.storage, 'grammars-cache', this.version);
  }

  get foreignCacheRoot(): string {
    return joinFsPath(this.storage, 'foreign-assets-cache', this.version);
  }

  private grammarReady(lang: string, file: string, aliases: string[] | undefined, fromCache: boolean): GrammarReadyResult {
    const entry: GrammarReadyResult['entry'] = {
      file,
      ...(aliases && aliases.length > 0 ? { aliases } : {}),
      base: dirBase(joinFsPath(this.grammarCacheRoot, lang))
    };
    return {
      lang,
      entry,
      grammarsBase: dirBase(this.grammarCacheRoot),
      queriesBase: dirBase(joinFsPath(this.grammarCacheRoot, 'queries')),
      fromCache
    };
  }

  private async readCacheMarker(lang: string): Promise<GrammarReadyResult | null> {
    if (!isSafeSegment(lang)) return null;
    const queriesDir = joinFsPath(this.grammarCacheRoot, 'queries', lang);
    const markerPath = joinFsPath(queriesDir, '.complete');
    const markerStat = await pathExists(this.fs, markerPath);
    if (!markerStat) return null;
    let meta: { file?: unknown; aliases?: unknown };
    try {
      meta = JSON.parse(decodeUtf8(await this.fs.readFile(markerPath))) as {
        file?: unknown;
        aliases?: unknown;
      };
    } catch {
      return null;
    }
    if (typeof meta.file !== 'string' || !SAFE_WASM_FILE_RE.test(meta.file)) return null;
    const wasmStat = await pathExists(this.fs, joinFsPath(this.grammarCacheRoot, lang, meta.file));
    if (!wasmStat || wasmStat.isDirectory()) return null;
    const aliases = Array.isArray(meta.aliases)
      ? meta.aliases.filter((a): a is string => typeof a === 'string' && a !== '')
      : undefined;
    return this.grammarReady(lang, meta.file, aliases, true);
  }

  private async tryCacheHit(requested: string): Promise<GrammarReadyResult | null> {
    const key = requested.toLowerCase();
    if (!isSafeSegment(key)) return null;
    const direct = await this.readCacheMarker(key);
    if (direct) return direct;
    const queriesRoot = joinFsPath(this.grammarCacheRoot, 'queries');
    let names: string[];
    try {
      names = await this.fs.readdir(queriesRoot);
    } catch {
      return null;
    }
    for (const name of names) {
      if (name === key || !isSafeSegment(name)) continue;
      const marker = await this.readCacheMarker(name);
      if (marker?.entry.aliases?.some((a) => a.toLowerCase() === key)) return marker;
    }
    return null;
  }

  private async fetchManifestIndex(): Promise<ManifestIndex> {
    if (this.cdnBases.length === 0) {
      throw new RemoteAssetError('no-cdn-bases');
    }
    const results = await Promise.all(
      this.cdnBases.map(async (base) => {
        try {
          return await this.withFetchTimeout(async (init) => {
            const res = await this.fetchImpl(`${base}manifest.json`, init);
            if (!res.ok) return null;
            const contentType = res.headers?.get('content-type') ?? '';
            if (contentType.toLowerCase().includes('text/html')) return null;
            const json = await res.json();
            if (!json || typeof json !== 'object') return null;
            const grammars = (json as { grammars?: unknown }).grammars;
            if (!grammars || typeof grammars !== 'object' || Array.isArray(grammars)) return null;
            return grammars as Record<string, unknown>;
          });
        } catch {
          return null;
        }
      })
    );
    const anySuccess = results.some((r) => r !== null);
    if (!anySuccess) {
      throw new RemoteAssetError('manifest-unavailable');
    }
    const byLang = new Map<string, ManifestGrammarEntry>();
    const byAlias = new Map<string, string>();
    for (let index = 0; index < results.length; index++) {
      const grammars = results[index];
      if (!grammars) continue;
      const base = this.cdnBases[index]!;
      for (const [lang, raw] of Object.entries(grammars)) {
        const key = lang.trim();
        if (!isSafeSegment(key) || byLang.has(key.toLowerCase())) continue;
        if (!raw || typeof raw !== 'object') continue;
        const record = raw as { file?: unknown; aliases?: unknown };
        if (typeof record.file !== 'string') continue;
        const file = record.file.trim();
        if (!SAFE_WASM_FILE_RE.test(file) || !isSafeSegment(file)) continue;
        const aliases = Array.isArray(record.aliases)
          ? record.aliases.filter(
              (a): a is string => typeof a === 'string' && a.trim() !== '' && isSafeSegment(a.trim())
            ).map((a) => a.trim())
          : undefined;
        byLang.set(key.toLowerCase(), {
          lang: key,
          file,
          ...(aliases && aliases.length > 0 ? { aliases } : {}),
          sourceBase: base
        });
        for (const alias of aliases ?? []) {
          const aliasKey = alias.toLowerCase();
          if (!byAlias.has(aliasKey)) byAlias.set(aliasKey, key.toLowerCase());
        }
      }
    }
    return { byLang, byAlias, complete: results.every((r) => r !== null) };
  }

  /**
   * 取 manifest 索引。`forceRefresh`：丢弃残缺缓存并强制重拉（单飞，并发调用共享
   * 同一次重拉）——多基下部分 base 瞬时失败时，未命中语言下次 ensure 可重试恢复
   * （spec §5.3(5)「下次打开可重试」，不得被残缺索引永久判死）。
   */
  private loadManifest(forceRefresh = false): Promise<ManifestIndex> {
    if (forceRefresh) {
      if (!this.manifestRefreshPromise) {
        const pending = this.fetchManifestIndex();
        this.manifestRefreshPromise = pending;
        this.manifestPromise = pending;
        const clear = (): void => {
          if (this.manifestRefreshPromise === pending) this.manifestRefreshPromise = null;
        };
        pending.then(clear, clear);
        pending.catch(() => {
          if (this.manifestPromise === pending) this.manifestPromise = null;
        });
      }
      return this.manifestRefreshPromise;
    }
    if (!this.manifestPromise) {
      const pending = this.fetchManifestIndex();
      this.manifestPromise = pending;
      pending.catch(() => {
        if (this.manifestPromise === pending) this.manifestPromise = null;
      });
    }
    return this.manifestPromise;
  }

  /** 预热合并 manifest（扩展激活/maintenance 时调用；失败静默，下次 ensure 重试） */
  async prefetchManifest(): Promise<void> {
    try {
      await this.loadManifest();
    } catch {
      /* 预取失败不影响 ensure 路径 */
    }
  }

  /**
   * 远端语言表（供 host 推送 remote-grammars）：取合并 manifest 索引，按最终输出键
   * （`entry.lang` 原大小写）字典序输出；仅带非空 aliases 的条目含 `aliases` 字段
   * （否则 `{}`）；`complete` 透传索引完整性（false = 部分 CDN base manifest 失败）。
   */
  async getLanguageTable(): Promise<RemoteLanguageTable> {
    const manifest = await this.loadManifest();
    const entries = [...manifest.byLang.values()].sort((a, b) =>
      a.lang < b.lang ? -1 : a.lang > b.lang ? 1 : 0
    );
    // Object.fromEntries 走 CreateDataProperty：`__proto__` 等原型键成为自有数据属性，
    // 不触发普通对象赋值的原型 setter（否则静默丢条目并污染原型）
    const languages: RemoteLanguageTable['languages'] = Object.fromEntries(
      entries.map((entry): [string, { aliases?: string[] }] => [
        entry.lang,
        entry.aliases && entry.aliases.length > 0 ? { aliases: [...entry.aliases] } : {}
      ])
    );
    return { languages, complete: manifest.complete };
  }

  ensureGrammar(rawLang: string): Promise<GrammarReadyResult> {
    const requested = typeof rawLang === 'string' ? rawLang.trim() : '';
    if (requested === '') {
      return Promise.reject(new RemoteAssetError('grammar-not-found'));
    }
    const key = requested.toLowerCase();
    const existing = this.grammarInFlight.get(key);
    if (existing) return existing;
    const task = this.doEnsureGrammar(requested, key).finally(() => {
      if (this.grammarInFlight.get(key) === task) this.grammarInFlight.delete(key);
    });
    this.grammarInFlight.set(key, task);
    return task;
  }

  private async doEnsureGrammar(requested: string, key: string): Promise<GrammarReadyResult> {
    const cached = await this.tryCacheHit(requested);
    if (cached) return cached;
    if (this.cdnBases.length === 0) {
      throw new RemoteAssetError('no-cdn-bases');
    }
    const lookup = (manifest: ManifestIndex): ManifestGrammarEntry | undefined => {
      const direct = manifest.byLang.get(key);
      const canonicalKey = direct ? key : manifest.byAlias.get(key);
      return direct ?? (canonicalKey ? manifest.byLang.get(canonicalKey) : undefined);
    };
    let manifest = await this.loadManifest();
    let found = lookup(manifest);
    if (!found && !manifest.complete) {
      // 残缺索引（部分 base 瞬时失败）：强制重拉一次再判 grammar-not-found，
      // 否则该 base 的语言在本会话永久不可用（违背「下次打开可重试」）。
      manifest = await this.loadManifest(true);
      found = lookup(manifest);
    }
    if (!found) {
      throw new RemoteAssetError('grammar-not-found', requested);
    }
    const canonical = found.lang;
    const canonicalCache = await this.readCacheMarker(canonical);
    if (canonicalCache) return canonicalCache;

    const wasmPath = joinFsPath(this.grammarCacheRoot, canonical, found.file);
    const existingWasm = await pathExists(this.fs, wasmPath);
    if (!existingWasm || existingWasm.isDirectory()) {
      const wasmUrl = `${normalizeUrlBase(found.sourceBase)}${found.file}`;
      const wasmBytes = await this.fetchBytes(wasmUrl, 'download-failed');
      try {
        await writeAtomic(this.fs, wasmPath, wasmBytes);
      } catch (err: unknown) {
        throw new RemoteAssetError('download-failed', `failed to write ${wasmPath}`, err);
      }
    }

    // 多 base 查询搜索顺序：命中语言的 CDN base 优先，其后按 cdnBases 顺序（拆分包的
    // inherits 父目录可能位于其它子包 base——远程下载按多 base 搜索）
    const queryBases: string[] = [];
    for (const base of this.cdnBases) {
      const derived = deriveQueriesBase(base);
      if (derived !== '' && !queryBases.includes(derived)) queryBases.push(derived);
    }
    const primaryQueriesBase = deriveQueriesBase(found.sourceBase);
    if (primaryQueriesBase !== '') {
      const openIdx = queryBases.indexOf(primaryQueriesBase);
      if (openIdx > 0) queryBases.splice(openIdx, 1);
      if (openIdx !== 0) queryBases.unshift(primaryQueriesBase);
    }
    const rootQueryFiles = await this.downloadQueries(canonical, queryBases);

    // 仅当根语言目录确实下到至少一份查询文件才写 `.complete` 标记：查询路径瞬时
    // 全 404/布局偏差时若照写标记，会永久缓存「无查询」且不再重试（下次开文件直接
    // 命中缓存落 hljs）。无查询语言每次打开会重新探测（代价 3*B 次 404），换可恢复性。
    if (rootQueryFiles > 0) {
      const markerPath = joinFsPath(this.grammarCacheRoot, 'queries', canonical, '.complete');
      const markerBody = JSON.stringify({
        file: found.file,
        ...(found.aliases && found.aliases.length > 0 ? { aliases: found.aliases } : {})
      });
      try {
        await writeAtomic(this.fs, markerPath, encodeUtf8(markerBody));
      } catch (err: unknown) {
        throw new RemoteAssetError('download-failed', `failed to write cache marker ${markerPath}`, err);
      }
    }
    return this.grammarReady(canonical, found.file, found.aliases, false);
  }

  private async fetchBytes(url: string, failureReason: RemoteAssetErrorReason): Promise<Uint8Array> {
    try {
      return await this.withFetchTimeout(async (init) => {
        const res = await this.fetchImpl(url, init);
        if (!res.ok) {
          throw new RemoteAssetError(failureReason, `HTTP ${res.status ?? 'error'} for ${url}`);
        }
        try {
          return new Uint8Array(await res.arrayBuffer());
        } catch (err: unknown) {
          throw new RemoteAssetError(failureReason, `failed to read response body ${url}`, err);
        }
      });
    } catch (err: unknown) {
      if (err instanceof RemoteAssetError) throw err;
      throw new RemoteAssetError(failureReason, `network error for ${url}`, err);
    }
  }

  /** 候选查询目录名：[canonical, ...别名]，过滤非法段并按小写去重保序。 */
  private candidateQueryDirs(dirName: string): string[] {
    const key = dirName.toLowerCase();
    const raw: string[] = [dirName];
    if (Object.prototype.hasOwnProperty.call(this.queryDirAliases, key)) {
      raw.push(...this.queryDirAliases[key]!);
    }
    const out: string[] = [];
    const seen = new Set<string>();
    for (const candidate of raw) {
      if (!isSafeSegment(candidate)) continue;
      const lower = candidate.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(candidate);
    }
    return out;
  }

  /** 单 (base, dirName) 查询目录拉取：返回整组文件或该 base 的致命错误（网络错/非 404 HTTP）。 */
  private async fetchQueryDirFromBase(
    base: string,
    dirName: string
  ): Promise<
    | { files: Record<string, string | undefined>; anyFile: boolean }
    | { error: RemoteAssetError }
  > {
    type QueryFetchOutcome =
      | { kind: 'missing' }
      | { kind: 'http'; status: number }
      | { kind: 'text'; text: string };
    const downloaded: Record<string, string | undefined> = {};
    let anyFile = false;
    for (const file of QUERY_FILES) {
      const url = `${base}${dirName}/${file}`;
      let outcome: QueryFetchOutcome;
      try {
        outcome = await this.withFetchTimeout(async (init): Promise<QueryFetchOutcome> => {
          const res = await this.fetchImpl(url, init);
          if (!res.ok) return { kind: 'http', status: res.status ?? 404 };
          const contentType = res.headers?.get('content-type') ?? '';
          if (contentType.toLowerCase().includes('text/html')) return { kind: 'missing' };
          try {
            return { kind: 'text', text: await res.text() };
          } catch (err: unknown) {
            throw new RemoteAssetError('download-failed', `failed to read query ${url}`, err);
          }
        });
      } catch (err: unknown) {
        return {
          error:
            err instanceof RemoteAssetError
              ? err
              : new RemoteAssetError('download-failed', `network error for ${url}`, err)
        };
      }
      if (outcome.kind === 'http') {
        if (outcome.status === 404) {
          downloaded[file] = undefined;
          continue;
        }
        return {
          error: new RemoteAssetError('download-failed', `HTTP ${outcome.status} for ${url}`)
        };
      }
      if (outcome.kind === 'missing') {
        downloaded[file] = undefined;
        continue;
      }
      downloaded[file] = outcome.text;
      anyFile = true;
    }
    return { files: downloaded, anyFile };
  }

  /**
   * 按多 base 搜索查询目录：每个 base 内按候选目录序（canonical → 别名）尝试；同一
   * (base, 目录) 命中任一查询文件即采用该整组结果（不跨 base、不跨目录拼接）；404/SPA
   * 兜底视为该目录缺失，继续下一候选目录/下一 base；网络错/5xx 跳过该 base 剩余候选
   * 进入下一 base，全无命中且出现过错误抛 download-failed；全 404 返回各文件 undefined
   * （父查询目录缺失容忍，由 core 侧 warn 跳过）。
   */
  private async fetchQueryDirFromBases(
    dirNames: string[],
    queryBases: string[]
  ): Promise<QueryDirFetchResult> {
    let lastError: RemoteAssetError | null = null;
    for (const base of queryBases) {
      for (const dirName of dirNames) {
        const outcome = await this.fetchQueryDirFromBase(base, dirName);
        if ('error' in outcome) {
          lastError = outcome.error;
          break;
        }
        if (outcome.anyFile) return { dirName, files: outcome.files };
      }
    }
    if (lastError) throw lastError;
    return {
      dirName: null,
      files: {
        'highlights.scm': undefined,
        'injections.scm': undefined,
        'locals.scm': undefined,
        'tags.scm': undefined
      }
    };
  }

  /** 下载语言查询与 inherits 父闭包（每个目录名均套别名候选）；返回根语言实际下到的文件数（0 = 无查询）。 */
  private async downloadQueries(lang: string, queryBases: string[]): Promise<number> {
    const visited = new Set<string>();
    const queue: string[] = [lang];
    let rootQueryFiles = 0;
    let isFirstItem = true;
    while (queue.length > 0) {
      const dirName = queue.shift()!;
      // 队列首项恒为根语言 lang（初始 queue=[lang]，之后只追加 inherits 父目录），
      // 故 isFirstItem 等价于旧的 `dirName === lang` 判定。
      const isRootItem = isFirstItem;
      isFirstItem = false;
      if (visited.has(dirName) || !isSafeSegment(dirName)) continue;
      visited.add(dirName);
      const fetched = await this.fetchQueryDirFromBases(
        this.candidateQueryDirs(dirName),
        queryBases
      );
      if (fetched.dirName !== null) {
        // 命中目录（可能是别名目录）也记入 visited：继承链同时含 canonical 与别名时
        // 同一目录只下载/落盘一次。
        visited.add(fetched.dirName);
        for (const file of QUERY_FILES) {
          const text = fetched.files[file];
          if (text === undefined) continue;
          if (isRootItem) rootQueryFiles += 1;
          const localPath = joinFsPath(this.grammarCacheRoot, 'queries', fetched.dirName, file);
          try {
            await writeAtomic(this.fs, localPath, encodeUtf8(text));
          } catch (err: unknown) {
            throw new RemoteAssetError('download-failed', `failed to write query ${localPath}`, err);
          }
        }
      }
      // inherits 闭包取全部查询文件声明并集（highlights/injections/locals/tags）：
      // 任一文件声明的父目录都要随语言缓存，否则运行期该类别查询沿父链 404
      const parents = new Set<string>();
      for (const file of QUERY_FILES) {
        for (const parent of parseQueryInherits(fetched.files[file])) parents.add(parent);
      }
      for (const parent of parents) {
        if (!visited.has(parent)) queue.push(parent);
      }
    }
    return rootQueryFiles;
  }

  ensureForeignAssets(rawPackage: string): Promise<ForeignEnsureResult> {
    const pkg = typeof rawPackage === 'string' ? rawPackage.trim() : '';
    if (!isSafeSegment(pkg) || !Object.prototype.hasOwnProperty.call(this.foreignBaseUrls, pkg)) {
      return Promise.reject(new RemoteAssetError('foreign-package-unsupported', pkg));
    }
    const existing = this.foreignInFlight.get(pkg);
    if (existing) return existing;
    const task = this.doEnsureForeignAssets(pkg).finally(() => {
      if (this.foreignInFlight.get(pkg) === task) this.foreignInFlight.delete(pkg);
    });
    this.foreignInFlight.set(pkg, task);
    return task;
  }

  private async doEnsureForeignAssets(pkg: string): Promise<ForeignEnsureResult> {
    const finalDir = joinFsPath(this.foreignCacheRoot, pkg);
    const markerPath = joinFsPath(finalDir, '.complete');
    const markerStat = await pathExists(this.fs, markerPath);
    if (markerStat && !markerStat.isDirectory()) {
      return { package: pkg, base: dirBase(finalDir), fromCache: true };
    }
    const baseUrl = this.foreignBaseUrls[pkg] ?? '';
    const tarballUrl = deriveNpmTarballUrl(baseUrl);
    if (!tarballUrl) {
      throw new RemoteAssetError('foreign-package-unsupported', pkg);
    }
    let compressed: Uint8Array;
    try {
      compressed = await this.withFetchTimeout(async (init) => {
        const res = await this.fetchImpl(tarballUrl, init);
        if (!res.ok) {
          throw new RemoteAssetError(
            'foreign-download-failed',
            `HTTP ${res.status ?? 'error'} for ${tarballUrl}`
          );
        }
        try {
          return new Uint8Array(await res.arrayBuffer());
        } catch (err: unknown) {
          throw new RemoteAssetError(
            'foreign-download-failed',
            `failed to read tarball ${tarballUrl}`,
            err
          );
        }
      });
    } catch (err: unknown) {
      if (err instanceof RemoteAssetError) throw err;
      throw new RemoteAssetError('foreign-download-failed', `network error for ${tarballUrl}`, err);
    }
    let tarBytes: Uint8Array;
    try {
      tarBytes = await this.gunzipImpl(compressed);
    } catch (err: unknown) {
      throw new RemoteAssetError('foreign-extract-failed', 'invalid gzip stream', err);
    }
    let entries: TarEntry[];
    try {
      entries = extractTarEntries(tarBytes);
    } catch (err: unknown) {
      throw new RemoteAssetError('foreign-extract-failed', 'invalid tar archive', err);
    }
    const files = new Map<string, Uint8Array>();
    for (const entry of entries) {
      let rel: string | null = null;
      if (entry.path.startsWith('package/viewer/')) {
        rel = entry.path.slice('package/viewer/'.length);
      } else if (entry.path.startsWith('viewer/')) {
        rel = entry.path.slice('viewer/'.length);
      }
      if (rel === null || !isSafeRelativePath(rel)) continue;
      files.set(rel, entry.data);
    }
    if (files.size === 0) {
      throw new RemoteAssetError('foreign-extract-failed', 'archive contains no viewer assets');
    }
    const stagingDir = joinFsPath(this.foreignCacheRoot, `${pkg}.tmp-${tempSuffix()}`);
    try {
      await ensureDir(this.fs, stagingDir);
      for (const [rel, data] of files) {
        const dest = joinFsPath(stagingDir, ...rel.split('/'));
        const idx = Math.max(dest.lastIndexOf('/'), dest.lastIndexOf('\\'));
        if (idx > 0) await ensureDir(this.fs, dest.slice(0, idx));
        await this.fs.writeFile(dest, data);
      }
      await this.fs.writeFile(joinFsPath(stagingDir, '.complete'), encodeUtf8('{}'));
      try {
        await this.fs.rm(finalDir, { recursive: true, force: true });
      } catch {
        /* 旧半成品目录清理失败：由 rename 报错承接 */
      }
      await this.fs.rename(stagingDir, finalDir);
    } catch (err: unknown) {
      try {
        await this.fs.rm(stagingDir, { recursive: true, force: true });
      } catch {
        /* 清理失败不掩盖原始错误 */
      }
      throw new RemoteAssetError('foreign-extract-failed', `failed to extract ${pkg}`, err);
    }
    return { package: pkg, base: dirBase(finalDir), fromCache: false };
  }

  /** 扫描磁盘上已完成的 foreign 包缓存（宿主 init 时可预填 per-package base 表）。 */
  async getCachedForeignBases(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    let names: string[];
    try {
      names = await this.fs.readdir(this.foreignCacheRoot);
    } catch {
      return out;
    }
    for (const name of names) {
      if (!isSafeSegment(name)) continue;
      const dir = joinFsPath(this.foreignCacheRoot, name);
      const marker = await pathExists(this.fs, joinFsPath(dir, '.complete'));
      if (marker && !marker.isDirectory()) out[name] = dirBase(dir);
    }
    return out;
  }

  /** 递归删除目录内残留的 `.tmp-*` 临时项（`depth` 控制向下层数）。 */
  private async removeStaleTempEntries(
    dir: string,
    depth: number,
    removed: string[]
  ): Promise<void> {
    let names: string[];
    try {
      names = await this.fs.readdir(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const target = joinFsPath(dir, name);
      if (name.includes('.tmp-')) {
        try {
          await this.fs.rm(target, { recursive: true, force: true });
          removed.push(target);
        } catch {
          /* 单个临时项清理失败不阻断其余 */
        }
        continue;
      }
      if (depth <= 0) continue;
      try {
        const st = await this.fs.stat(target);
        if (st.isDirectory()) await this.removeStaleTempEntries(target, depth - 1, removed);
      } catch {
        /* 探测失败跳过 */
      }
    }
  }

  /**
   * 清理非当前版本目录与残留 `.tmp-*`（grammar 与 foreign 缓存）；返回被删除路径列表。
   * 当前版本目录保留，但递归清理其中残留的原子写临时文件/解包 staging 目录。
   */
  async cleanup(versionKey: string): Promise<string[]> {
    const keep = sanitizeVersionKey(versionKey);
    const removed: string[] = [];
    for (const rootName of ['grammars-cache', 'foreign-assets-cache']) {
      const root = joinFsPath(this.storage, rootName);
      let names: string[];
      try {
        names = await this.fs.readdir(root);
      } catch {
        continue;
      }
      for (const name of names) {
        const target = joinFsPath(root, name);
        if (name === keep) {
          // grammar: <version>/<lang>/+queries/<lang>/ 两级；foreign: <version>/<pkg>/ 无临时文件
          await this.removeStaleTempEntries(
            target,
            rootName === 'grammars-cache' ? 2 : 0,
            removed
          );
          continue;
        }
        try {
          const st = await this.fs.stat(target);
          if (name.includes('.tmp-') || st.isDirectory()) {
            await this.fs.rm(target, { recursive: true, force: true });
            removed.push(target);
          }
        } catch {
          /* 单个旧版本目录清理失败不阻断其余 */
        }
      }
    }
    return removed;
  }
}

function isSafeRelativePath(rel: string): boolean {
  if (rel === '' || rel.startsWith('/') || rel.startsWith('\\') || rel.includes('\0')) return false;
  const segments = rel.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return false;
    // Windows 形态穿越向量：段内反斜杠/盘符冒号、尾部点或空格（Win32 会剥离/按分隔符解释）
    if (seg.includes('\\') || seg.includes(':') || seg.includes('\0')) return false;
    if (seg.endsWith('.') || seg.endsWith(' ')) return false;
  }
  return true;
}

export interface RemoteAssetProvider {
  ensureGrammar(lang: string): Promise<GrammarReadyResult>;
  ensureForeignAssets(pkg: string): Promise<ForeignEnsureResult>;
  getCachedForeignBases(): Promise<Record<string, string>>;
  getLanguageTable(): Promise<RemoteLanguageTable>;
  cleanup(versionKey: string): Promise<string[]>;
  prefetchManifest(): Promise<void>;
}

/** 构造远程资产 provider（host 侧按 globalStorage + 构建期 CDN 配置创建）。 */
export function createRemoteAssetProvider(options: RemoteAssetProviderOptions): RemoteAssetProvider {
  return new RemoteAssetProviderImpl(options);
}
