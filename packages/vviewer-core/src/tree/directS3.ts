import type { ByteRange, TreeStore, TreeNode } from '../types';
import { anySignal } from './signals';
import { hash8 } from './singleFile';
import { naturalCompare } from './localFiles';

/**
 * directS3.ts — S3 直连 TreeStore（目录挂载 spec §4 阶段三，plan Task 1）。
 * 浏览器内 SigV4 签名 fetch（WebCrypto SubtleCrypto HMAC-SHA256，零依赖——
 * 异步性由 TreeStore 接口本异步吸收），ListObjectsV2 解析与 GET Range 读同
 * server/storage/src/s3.rs 服务端语义（canonical 化/解析/分页/呈现序逐条对齐，
 * AWS 官方向量双端同值交叉锚）。
 * 分层：store 实现居 core、凭据经参数传入、零 IndexedDB 依赖；持久化在
 * apps/web mountsSync（direct 记录，明文存储+管理页警示面，spec 拍板）。
 * 直连只读：listChildren/read；watch 恒不支持（立即 onError 降级通知）。
 * Range 防线降级（webdav 服务端同款语义）：Range 请求回 200（被无视）时从
 * 全量响应体切出请求窗交付并置 rangeCapable=false——此后 dispatcher 走既有
 * 全量切片通道（!rangeCapable 语义）。
 * CORS：浏览器直连要求 bucket 配 CORS；fetch 网络层失败（TypeError）特征化
 * 为「bucket CORS 未配置或网络不可达」。
 * 寻址约束：virtual-host 寻址（`{bucket}.{host}`）对「桶名拼接后不是合法主机名」
 * 的 endpoint 不可用（`bkt.127.0.0.1` / `bkt.s3.internal.1` / `bkt.999.1.1.1`
 * 等形态被 URL 解析器判非法主机名）——在 bucketBase 提前抛错（请求从未发出），
 * 不让 TypeError 落到上面的 CORS 误特征化里。
 * 截断纪律：清单截断**绝不静默**——页数超限（MAX_LIST_PAGES）与「服务端称截断
 * 却不下发续传 token」两形态都抛明确错误、整份清单丢弃（红线「绝不静默截断」）。
 */

/** S3 直连配置（spec §2 挂载字段集；凭据明文传参，见模块注分层说明）。 */
export interface S3DirectConfig {
  /** 服务端点（如 https://s3.us-east-1.amazonaws.com 或 http://127.0.0.1:9000；尾 '/' 容忍）。 */
  endpoint: string;
  bucket: string;
  /** 挂载子路径：空 = 桶根；非空规范化为 `xxx/`（服务端 normalize_prefix 同款）。 */
  prefix?: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** path-style（`{endpoint}/{bucket}`）缺省 true；false = virtual-host（`{bucket}.{host}`）。 */
  pathStyle?: boolean;
  /** 目录显示名。 */
  label: string;
}

/** createS3DirectStore 选项（region 参与 SigV4；缺省 us-east-1——服务端同款口径）。 */
export interface S3DirectOptions {
  region?: string;
}

/** SigV4 凭证（signS3Get 纯函数签名面；Rust S3Credentials 同形）。 */
export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
}

/** signS3Get 选项：amzDate 显式注入以锚定官方向量；缺省取当下。 */
export interface SignS3Options {
  method?: string;
  region?: string;
  service?: string;
  amzDate?: string;
  /** 业务头（Range 等）：名大小写不敏感，签名内统一小写（服务端同款）。 */
  extraHeaders?: Record<string, string>;
}

const DEFAULT_REGION = 'us-east-1';
const SERVICE = 's3';
/** 分页安全阀（服务端 MAX_LIST_PAGES 同款：防御 IsTruncated 恒 true 病态）。 */
const MAX_LIST_PAGES = 1000;
/** 错误响应体采样上界（排障片段；服务端 ERROR_BODY_SNIPPET 同款）。 */
const ERROR_BODY_SNIPPET = 512;
/** 请求超时（RemoteStore.request 30s 同款对齐）。 */
const REQUEST_TIMEOUT_MS = 30_000;

// ---------- 错误特征化文案注入缝（i18n Task 8，dispatch/errors.ts
// setRenderFailedText 先例）：本包保持零 i18n 依赖（依赖方向 apps/web → core
// 不反转），apps/web 装配时（mountsSync.ts）注入目录 getter——错误抛出时刻现取
// 当下 locale。缺省英文供包内独立消费（无人注入面；apps/web 恒注入故直连错误
// 面恒走目录 zh 值=原值逐字节）。可变态私有、经稳定访问函数导出（directDav
// 同消费），避免可变导出面。 ----------

let webCryptoMissingText: () => string = () =>
  'WebCrypto unavailable: S3 direct signing requires HTTPS or a localhost environment';

/** WebCrypto 缺失文案（apps/web 恒注入故恒走目录；包独立消费回落英文缺省）。 */
export function s3WebCryptoMissingText(): string {
  return webCryptoMissingText();
}

/** 注入 WebCrypto 缺失文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setS3WebCryptoMissingText(getter: (() => string) | null): void {
  webCryptoMissingText = getter ?? (() => 'WebCrypto unavailable: S3 direct signing requires HTTPS or a localhost environment');
}

let s3CorsFailureTextImpl: () => string = () =>
  'S3 direct mount failed: bucket CORS not configured or network unreachable';

/** S3 CORS 特征化文案（注入缝消费面同上）。 */
export function s3CorsFailureText(): string {
  return s3CorsFailureTextImpl();
}

/** 注入 S3 CORS 特征化文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setS3CorsFailureText(getter: (() => string) | null): void {
  s3CorsFailureTextImpl = getter ?? (() => 'S3 direct mount failed: bucket CORS not configured or network unreachable');
}

const S3_VIRTUAL_HOST_IP_DEFAULT = (endpoint: string, bucket: string): string =>
  `S3 virtual-host addressing is not supported for IP endpoints: ${endpoint} (bucket ${bucket}) — use path-style addressing`;

let s3VirtualHostIpTextImpl: (endpoint: string, bucket: string) => string = S3_VIRTUAL_HOST_IP_DEFAULT;

/**
 * S3 virtual-host 寻址遇 IP 型 endpoint 的错误文案（注入缝消费面同上）。
 * 与 s3CorsFailureText **语义不同**：本错误是寻址配置错误（请求从未发出，
 * bucketBase 构造 URL 阶段即抛），CORS 文案说的是「CORS 未配置 / 网络不可达」
 * ——复用会把「endpoint 形态不支持」误报成「CORS 没配」（本缺陷要消除的误导）。
 */
export function s3VirtualHostIpText(endpoint: string, bucket: string): string {
  return s3VirtualHostIpTextImpl(endpoint, bucket);
}

/** 注入 S3 virtual-host IP 型 endpoint 错误文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setS3VirtualHostIpText(getter: ((endpoint: string, bucket: string) => string) | null): void {
  s3VirtualHostIpTextImpl = getter ?? S3_VIRTUAL_HOST_IP_DEFAULT;
}

const S3_VIRTUAL_HOST_INVALID_DEFAULT = (endpoint: string, bucket: string): string =>
  `S3 virtual-host addressing is misconfigured: ${endpoint} (bucket ${bucket}) — the bucket-qualified URL is invalid; use path-style addressing`;

let s3VirtualHostInvalidTextImpl: (endpoint: string, bucket: string) => string = S3_VIRTUAL_HOST_INVALID_DEFAULT;

/**
 * S3 virtual-host 寻址构造出的 URL 非法的错误文案（注入缝消费面同上）。
 * 与 s3VirtualHostIpText 分家：后者是「endpoint 本身是 IP 字面量」这一形态的
 * 专属诊断；本文案覆盖其余「`{bucket}.{authority}` 拼不出合法 URL」的形态
 * （越界数字段 `999.1.1.1` / 十六进制段 `0x7f.0.0.1` / 尾点 `127.0.0.1.` /
 * 末段为数字的主机名 `s3.internal.1` 等——URL 解析器判非法主机名 → fetch 入口
 * 抛 TypeError → 被 rawFetch 的 catch 特征化成「CORS 未配置」泛化文案）。
 * 与 s3CorsFailureText 同样**语义不同**：请求从未发出，与 CORS 无关。
 */
export function s3VirtualHostInvalidText(endpoint: string, bucket: string): string {
  return s3VirtualHostInvalidTextImpl(endpoint, bucket);
}

/** 注入 S3 virtual-host 主机名非法错误文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setS3VirtualHostInvalidText(getter: ((endpoint: string, bucket: string) => string) | null): void {
  s3VirtualHostInvalidTextImpl = getter ?? S3_VIRTUAL_HOST_INVALID_DEFAULT;
}

const S3_TRUNCATED_DEFAULT = (): string =>
  'S3 listing truncated: server reported more results but provided no continuation token (listing incomplete, cannot continue)';

let s3TruncatedTextImpl: () => string = S3_TRUNCATED_DEFAULT;

/**
 * S3 清单截断（服务端 `IsTruncated=true` 却未下发续传 token）文案。
 *
 * 语义：**清单不完整且无法继续**（红线「绝不静默截断」）——此前的静默 `break`
 * 只给半份清单，用户无从分辨「目录就这么多」与「服务端没给完」。与
 * s3PaginationLimitText（页数超限）**形态统一**：两者都抛明确错误、整份清单丢弃。
 */
export function s3TruncatedText(): string {
  return s3TruncatedTextImpl();
}

/** 注入 S3 清单截断文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setS3TruncatedText(getter: (() => string) | null): void {
  s3TruncatedTextImpl = getter ?? S3_TRUNCATED_DEFAULT;
}

const S3_PAGINATION_LIMIT_DEFAULT = (max: number): string => `s3 list: pagination exceeded ${max} pages`;

let s3PaginationLimitTextImpl: (max: number) => string = S3_PAGINATION_LIMIT_DEFAULT;

/**
 * S3 列表分页页数超限文案（`max` = 页数上限常量）。此前是模块内硬编码英文
 * （`directS3.ts` 唯一未缝化的目标类错误）——升缝后 apps/web 恒注入目录值，
 * 包独立消费回落英文缺省。
 */
export function s3PaginationLimitText(max: number): string {
  return s3PaginationLimitTextImpl(max);
}

/** 注入 S3 分页页数超限文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setS3PaginationLimitText(getter: ((max: number) => string) | null): void {
  s3PaginationLimitTextImpl = getter ?? S3_PAGINATION_LIMIT_DEFAULT;
}

let directTimeoutTextImpl: (url: string) => string = (url) => `Direct request timed out (30s): ${url}`;

/** 直连超时文案（注入缝消费面同上）。 */
export function directTimeoutText(url: string): string {
  return directTimeoutTextImpl(url);
}

/** 注入直连超时文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setDirectTimeoutText(getter: ((url: string) => string) | null): void {
  directTimeoutTextImpl = getter ?? ((url) => `Direct request timed out (30s): ${url}`);
}

let httpFailedTextImpl: (label: string, status: number, detail: string) => string = (label, status, detail) =>
  `${label} request failed: HTTP ${status}${detail}`;

/** HTTP 非 2xx 错误文案（S3 面，label 传 'S3'；detail 为调用方拼好的附加段——
 * 采样体；注入缝消费面同上）。 */
export function httpFailedText(label: string, status: number, detail: string): string {
  return httpFailedTextImpl(label, status, detail);
}

/** 注入 HTTP 非 2xx 错误文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setHttpFailedText(getter: ((label: string, status: number, detail: string) => string) | null): void {
  httpFailedTextImpl =
    getter ?? ((label, status, detail) => `${label} request failed: HTTP ${status}${detail}`);
}

let davHttpFailedTextImpl: (status: number, detail: string) => string = (status, detail) =>
  `WebDAV request failed: HTTP ${status}${detail}`;

/** WebDAV HTTP 非 2xx 错误文案（独立缝——i18n 评审 I-1：原与 S3 共用 {label}
 * 模板会把 zh 串「WebDAV 请求失败」的词间空格丢进 label 拼合，尾随空格 label 又
 * 使 en 模板渲染双空格；S3/DAV 拆独立键两侧均逐字节。detail 为调用方拼好的
 * 附加段——认证提示/采样体）。 */
export function davHttpFailedText(status: number, detail: string): string {
  return davHttpFailedTextImpl(status, detail);
}

/** 注入 WebDAV HTTP 非 2xx 错误文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setDavHttpFailedText(getter: ((status: number, detail: string) => string) | null): void {
  davHttpFailedTextImpl = getter ?? ((status, detail) => `WebDAV request failed: HTTP ${status}${detail}`);
}

let davCorsFailureTextImpl: () => string = () =>
  'WebDAV direct mount failed: server CORS not configured or network unreachable';

/** WebDAV CORS 特征化文案（注入缝消费面同上）。 */
export function davCorsFailureText(): string {
  return davCorsFailureTextImpl();
}

/** 注入 WebDAV CORS 特征化文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setDavCorsFailureText(getter: (() => string) | null): void {
  davCorsFailureTextImpl = getter ?? (() => 'WebDAV direct mount failed: server CORS not configured or network unreachable');
}

let davAuthHintTextImpl: () => string = () => ' (authentication failed: check username/password)';

/** WebDAV 401 认证提示文案（注入缝消费面同上）。 */
export function davAuthHintText(): string {
  return davAuthHintTextImpl();
}

/** 注入 WebDAV 401 认证提示文案 getter（apps/web 装配点消费；传 null 恢复缺省）。 */
export function setDavAuthHintText(getter: (() => string) | null): void {
  davAuthHintTextImpl = getter ?? (() => ' (authentication failed: check username/password)');
}

// ---------- WebCrypto 原语（懒取 globalThis.crypto：测试可注入，http 非
// 安全上下文浏览器无 subtle 时报错面收敛在签名入口） ----------

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error(s3WebCryptoMissingText());
  }
  return s;
}

async function sha256Hex(data: string): Promise<string> {
  const digest = await subtle().digest('SHA-256', new TextEncoder().encode(data));
  return hex(new Uint8Array(digest));
}

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await subtle().importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle().sign('HMAC', k, data as BufferSource));
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 当前时刻 x-amz-date（UTC，`YYYYMMDDThhmmssZ`；服务端 amz_date_now 同形）。 */
function amzDateNow(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

// ---------- UriEncode（服务端 percent crate 字符集同构：unreserved
// A-Za-z0-9-._~ 之外全编码；key 段额外保留 '/'；大写十六进制） ----------

function encodeQueryValue(s: string): string {
  return uriEncode(s, false);
}

/** 对象 key 路径编码：逐段 UriEncode、'/' 保留为分隔（纯编码不做归一，服务端同口径）。 */
export function encodeKeyPath(key: string): string {
  return uriEncode(key, true);
}

function uriEncode(s: string, keepSlash: boolean): string {
  const bytes = new TextEncoder().encode(s);
  let out = '';
  for (const b of bytes) {
    const c = String.fromCharCode(b);
    if (
      (b >= 0x41 && b <= 0x5a) || // A-Z
      (b >= 0x61 && b <= 0x7a) || // a-z
      (b >= 0x30 && b <= 0x39) || // 0-9
      b === 0x2d || b === 0x2e || b === 0x5f || b === 0x7e || // - . _ ~
      (keepSlash && b === 0x2f)
    ) {
      out += c;
    } else {
      out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
}

/** 百分号解码（canonical 化与 dav href 消费用；病态 % 序列原样保留）。 */
export function percentDecode(s: string): string {
  if (!s.includes('%')) return s;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// ---------- SigV4 纯函数（服务端 sign_request 的 TS 镜像，官方向量锚定） ----------

/** AWS SigV4 canonical headers 值形态：trim + 内部连续空白折叠为单空格（服务端同款）。 */
function canonicalHeaderValue(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/**
 * canonical URI：path 逐段 decode → UriEncode（'/' 保留为分隔）；空 path → "/"。
 * 对已编码输入幂等（wire URL 与签名走同一编码规则）。
 */
function canonicalUri(path: string): string {
  if (path === '') return '/';
  return path.split('/').map((seg) => uriEncode(percentDecode(seg), true)).join('/');
}

/**
 * canonical query：各对 decode → UriEncode 重编码后按编码名（再按值）排序；
 * 无 '=' 的裸名视为空值（canonical 形态 `name=`）。
 */
function canonicalQuery(query: string): string {
  if (query === '') return '';
  const pairs = query
    .split('&')
    .filter((p) => p !== '')
    .map((pair) => {
      const i = pair.indexOf('=');
      const k = i >= 0 ? pair.slice(0, i) : pair;
      const v = i >= 0 ? pair.slice(i + 1) : '';
      return [encodeQueryValue(percentDecode(k)), encodeQueryValue(percentDecode(v))] as const;
    });
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

/**
 * SigV4 签名（纯函数，AWS 官方向量锚定，与服务端 s3.rs sign_request 同规范）：
 * 返回含 authorization 的请求头表（名全小写，直接作 fetch headers）。
 * 签名头集 host + x-amz-content-sha256 + x-amz-date + 业务头小写化，按名排序
 *（Record 键天然唯一——服务端的同名合并步骤在此输入形态下不可达，略）。
 */
export async function signS3Get(
  url: string,
  creds: S3Credentials,
  opts?: SignS3Options
): Promise<Record<string, string>> {
  const method = opts?.method ?? 'GET';
  const region = opts?.region ?? DEFAULT_REGION;
  const service = opts?.service ?? SERVICE;
  const amzDate = opts?.amzDate ?? amzDateNow();

  // URL 拆解：scheme://authority/path?query（canonical host 含非默认端口）
  const [base, query = ''] = url.split('?') as [string, string?];
  const authorityFull = base.split('://')[1] ?? base;
  const slashAt = authorityFull.indexOf('/');
  const authority = slashAt >= 0 ? authorityFull.slice(0, slashAt) : authorityFull;
  const path = slashAt >= 0 ? authorityFull.slice(slashAt) : '';

  const payloadHash = await sha256Hex('');
  const headers: Array<[string, string]> = [
    ['host', authority],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate]
  ];
  for (const [name, value] of Object.entries(opts?.extraHeaders ?? {})) {
    const lower = name.toLowerCase();
    const at = headers.findIndex(([k]) => k === lower);
    if (at >= 0) headers.splice(at, 1);
    headers.push([lower, canonicalHeaderValue(value)]);
  }
  headers.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const signed = headers.map(([k]) => k).join(';');
  const canonicalHeaders = headers.map(([k, v]) => `${k}:${v}\n`).join('');
  const canonicalRequest = [
    method,
    canonicalUri(path),
    canonicalQuery(query),
    canonicalHeaders,
    signed,
    payloadHash
  ].join('\n');

  const date = amzDate.slice(0, 8);
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256Hex(canonicalRequest)}`;

  const enc = new TextEncoder();
  const kDate = await hmacSha256(enc.encode(`AWS4${creds.secretAccessKey}`), enc.encode(date));
  const kRegion = await hmacSha256(kDate, enc.encode(region));
  const kService = await hmacSha256(kRegion, enc.encode(service));
  const kSigning = await hmacSha256(kService, enc.encode('aws4_request'));
  const signature = hex(await hmacSha256(kSigning, enc.encode(stringToSign)));

  const out: Record<string, string> = {};
  for (const [k, v] of headers) out[k] = v;
  out.authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
  return out;
}

// ---------- ListObjectsV2 字面结构解析（服务端 open_tag/blocks/inner 逐条移植；
// 版本耦合口径同服务端——只认 API 2006-03-01 字面标签名，任意命名空间前缀） ----------

/** 在 xml 中寻找开标签 `<[prefix:]local…>`（名后界须为 '>'/' '/'/'，防前缀碰撞）。 */
function openTag(xml: string, local: string): [number, number, string] | null {
  for (let i = 0; i < xml.length; i++) {
    if (xml[i] !== '<') continue;
    const nameStart = i + 1;
    let j = nameStart;
    while (j < xml.length) {
      const c = xml.charCodeAt(j);
      const isNameChar =
        (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ||
        c === 45 || c === 46 || c === 95 || c === 58; // - . _ :
      if (!isNameChar) break;
      j++;
    }
    if (j >= xml.length) continue;
    const boundary = xml[j];
    if (boundary !== '>' && boundary !== ' ' && boundary !== '/') continue;
    const name = xml.slice(nameStart, j);
    const colon = name.indexOf(':');
    const prefix = colon >= 0 ? name.slice(0, colon + 1) : '';
    if ((colon >= 0 ? name.slice(colon + 1) : name) !== local) continue;
    const gt = xml.indexOf('>', j);
    if (gt < 0) return null;
    return [i, gt + 1, prefix];
  }
  return null;
}

/** 顺序提取所有 `<[p:]local>…</[p:]local>` 块（每块前缀独立识别；截断块终止）。 */
function blocks(xml: string, local: string): string[] {
  const out: string[] = [];
  let rest = xml;
  for (;;) {
    const tag = openTag(rest, local);
    if (tag === null) break;
    const [, end, prefix] = tag;
    const close = `</${prefix}${local}>`;
    const e = rest.indexOf(close, end);
    if (e < 0) break;
    out.push(rest.slice(end, e));
    rest = rest.slice(e + close.length);
  }
  return out;
}

/** 文本内首个 `<[p:]tag>…</[p:]tag>` 内容；自闭合 `<[p:]tag/>` 返回空串。 */
function inner(xml: string, local: string): string | null {
  const tag = openTag(xml, local);
  if (tag === null) return null;
  const [start, end, prefix] = tag;
  if (xml.slice(start, end).endsWith('/>')) return '';
  const close = `</${prefix}${local}>`;
  const e = xml.indexOf(close, end);
  if (e < 0) return null;
  return xml.slice(end, e);
}

/** XML 实体反转义（S3 key 文本域：&amp; &lt; &gt; &quot; &apos; + 数字引用；孤立 '&' 原样）。 */
export function xmlUnescape(s: string): string {
  if (!s.includes('&')) return s;
  let out = '';
  let rest = s;
  for (;;) {
    const i = rest.indexOf('&');
    if (i < 0) break;
    out += rest.slice(0, i);
    const tail = rest.slice(i);
    const semi = tail.indexOf(';');
    let replacement: string | null = null;
    if (semi > 0) {
      const entity = tail.slice(1, semi);
      if (entity.startsWith('#')) {
        const code = /^#x[0-9a-fA-F]+$/i.test(entity)
          ? parseInt(entity.slice(2), 16)
          : /^\d+$/.test(entity.slice(1))
            ? parseInt(entity.slice(1), 10)
            : NaN;
        if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
          try {
            replacement = String.fromCodePoint(code);
          } catch {
            replacement = null;
          }
        }
      } else {
        replacement = ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[entity] ?? null;
      }
    }
    if (replacement === null) {
      out += '&';
      rest = tail.slice(1);
    } else {
      out += replacement;
      rest = tail.slice(semi + 1);
    }
  }
  return out + rest;
}

/** 整数文本 → number（getcontentlength/Size 消费共用；非有限数 → undefined）。 */
export function optInt(s: string | null): number | undefined {
  if (s === null) return undefined;
  const n = Number(s.trim());
  return Number.isFinite(n) ? n : undefined;
}

/** 时间文本 → epoch ms（ISO 8601 / HTTP-date 统一 Date.parse；NaN → undefined）。 */
export function parseTimestamp(s: string | null): number | undefined {
  if (s === null) return undefined;
  const t = Date.parse(s.trim());
  return Number.isNaN(t) ? undefined : t;
}

/** 一页 ListObjectsV2 响应的原始解析面（files/dirs 为挂载前缀未剥离形态）。 */
export interface S3ListPage {
  files: Array<{ key: string; size?: number; mtime?: number }>;
  dirs: string[];
  isTruncated: boolean;
  nextToken?: string;
}

/** ListObjectsV2 XML → 页（服务端 parse_list_v2 同语义：缺 Key 抛错等）。 */
export function parseListV2(xml: string): S3ListPage {
  const files = blocks(xml, 'Contents').map((block) => {
    const key = inner(block, 'Key');
    if (key === null) throw new Error('s3 list: <Contents> missing <Key>');
    const size = optInt(inner(block, 'Size'));
    const mtime = parseTimestamp(inner(block, 'LastModified'));
    return {
      key: xmlUnescape(key),
      ...(size !== undefined ? { size } : {}),
      ...(mtime !== undefined ? { mtime } : {})
    };
  });
  const dirs = blocks(xml, 'CommonPrefixes').map((block) => {
    const prefix = inner(block, 'Prefix');
    if (prefix === null) throw new Error('s3 list: <CommonPrefixes> missing <Prefix>');
    return xmlUnescape(prefix);
  });
  const isTruncated = (inner(xml, 'IsTruncated') ?? '').trim().toLowerCase() === 'true';
  const token = inner(xml, 'NextContinuationToken');
  return {
    files,
    dirs,
    isTruncated,
    ...(token !== null ? { nextToken: xmlUnescape(token) } : {})
  };
}

// ---------- store 工厂 ----------

/** 挂载子路径规范化：空串或 `xxx/`（服务端 normalize_prefix 同款；dav 复用）。 */
export function normalizeMountPrefix(prefix: string | undefined): string {
  const trimmed = (prefix ?? '').replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? '' : `${trimmed}/`;
}

/**
 * 直连 storeId：`s3direct:<hash8(config)>`（hash8 与既有 storeId hash 同函数）。
 * 入参 = 挂载目标身份（endpoint/bucket/prefix/pathStyle），**不含凭据与 label**
 *（凭据轮换/改名不换 id，与 proxy 指纹「同一挂载目标」口径一致）；mountsSync
 * 记录 id 复用此值作天然去重键。
 */
export function s3DirectStoreId(cfg: Pick<S3DirectConfig, 'endpoint' | 'bucket' | 'prefix' | 'pathStyle'>): string {
  const identity = ['s3', cfg.endpoint.trim(), cfg.bucket.trim(), normalizeMountPrefix(cfg.prefix), cfg.pathStyle === false ? 'vhost' : 'path'].join('\u{1f}');
  return `s3direct:${hash8(identity)}`;
}

/** 直连 TreeStore 扩展面：watch 恒不支持（立即 onError，listener 恒不触发）。 */
export interface DirectStore extends TreeStore {
  /**
   * 直连来源无变更推送：立即调用 onError（复用 remote watch-error 的降级通知
   * 语义——UI 提示自动刷新不可用），listener 恒不触发；返回解绑函数（no-op）。
   */
  watch(listener: (paths: string[]) => void, onError?: () => void): () => void;
}

function splitSchemeAuthority(endpoint: string): [string, string] {
  const i = endpoint.indexOf('://');
  if (i < 0) return ['', endpoint];
  const rest = endpoint.slice(i + 3);
  const end = rest.search(/[/?]/);
  return [endpoint.slice(0, i), end >= 0 ? rest.slice(0, end) : rest];
}

/**
 * endpoint 的 authority 是否为 IP 字面量（IPv4 / IPv6）——virtual-host 寻址
 * （`{scheme}://{bucket}.{authority}`）对 IP 型 endpoint **不可用**：`bkt.127.0.0.1`
 * 被 WHATWG IPv4 解析器判非法主机名，fetch 入口抛 TypeError（实测
 * `new URL('http://bkt.127.0.0.1:9000')` → Invalid URL）。
 *
 * 判定链：splitSchemeAuthority 取 authority（无 scheme 的 endpoint 走同路径，
 * 整串即 authority）→ 剥 userinfo（`user:pass@host`）→ 剥端口 → IPv4 四段十进制
 * 点分 / IPv6（方括号形态 `[::1]` 或裸形态含 ':'）。主机名 endpoint 恒 false
 * （合法 vhost 不受影响）。
 */
export function isIpAuthority(endpoint: string): boolean {
  const authority = splitSchemeAuthority(endpoint.trim())[1];
  if (authority === '') return false;
  const at = authority.lastIndexOf('@');
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  if (hostPort.startsWith('[')) {
    // IPv6 字面量形态：`[::1]` / `[::1]:9000`（方括号内为 IPv6 文本）
    return /^\[[0-9a-fA-F:.]+\](:\d+)?$/.test(hostPort);
  }
  const lastColon = hostPort.lastIndexOf(':');
  let host = hostPort;
  if (lastColon >= 0 && /^\d+$/.test(hostPort.slice(lastColon + 1))) {
    host = hostPort.slice(0, lastColon); // 末段全数字 → 视为端口
  }
  if (host.includes(':')) return true; // 裸 IPv6（`::1` / `2001:db8::1`）
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

/**
 * vhost URL 合法性（WHATWG URL 解析器口径 = 浏览器 fetch 入口同口径）：
 * `{bucket}.{authority}` 在多种 authority 形态下**不是合法主机名**——IP 字面量
 * （`bkt.127.0.0.1`）、越界数字段（`bkt.999.1.1.1`）、十六进制段
 * （`bkt.0x7f.0.0.1`）、尾点（`bkt.127.0.0.1.`）、末段为数字的主机名
 * （`bkt.s3.internal.1`——URL 解析器按 IPv4 解析失败）——此时 `new URL` 抛
 * TypeError，fetch 入口同样抛 TypeError → 被 rawFetch 的 catch 特征化成
 * 「CORS 未配置 / 网络不可达」（误导：请求从未发出，与 CORS 无关）。
 *
 * 判据取 URL 解析器本身而非手写 IP 正则：正则窄于真实失效条件
 * （isIpAuthority 只覆盖裸 IPv4/IPv6 字面量，其余形态仍会落到 CORS 泛化文案）。
 */
function isValidVhostUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

/** 统一请求通道：签名注入 + 30s 超时与调用方 signal 合并 + CORS/超时特征化。 */
async function signedFetch(
  url: string,
  creds: S3Credentials,
  opts: { region?: string; extraHeaders?: Record<string, string>; signal?: AbortSignal }
): Promise<Response> {
  const headers = await signS3Get(url, creds, {
    region: opts.region,
    extraHeaders: opts.extraHeaders
  });
  return rawFetch(url, { headers, signal: opts.signal }, s3CorsFailureText());
}

/**
 * raw fetch 包装：30s 超时与调用方 signal 合并（RemoteStore.request 同款形态）；
 * fetch 网络层 TypeError（CORS 拦截/不可达特征）特征化为直连错误；超时与
 * AbortError（取消）原样透传。
 */
export async function rawFetch(
  url: string,
  init: { headers?: Record<string, string>; method?: string; body?: string; signal?: AbortSignal },
  corsMessage: string
): Promise<Response> {
  const timeoutSignal =
    typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
  const merged =
    init.signal && timeoutSignal
      ? anySignal(timeoutSignal, init.signal)
      : (init.signal ?? timeoutSignal);
  try {
    return await fetch(url, { ...init, signal: merged });
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new Error(directTimeoutText(url), { cause: err });
    }
    if (err instanceof TypeError) {
      throw new Error(corsMessage, { cause: err });
    }
    throw err;
  }
}

/** 非 2xx → Error（状态码 + 错误体采样 ≤512 字符入消息，服务端 ensure_status 同款）。 */
async function ensureOk(res: Response, label: string): Promise<void> {
  if (res.status >= 200 && res.status < 300) return;
  let snippet = '';
  try {
    snippet = (await res.text()).slice(0, ERROR_BODY_SNIPPET);
  } catch {
    // 错误体不可读：只用状态码
  }
  throw new Error(httpFailedText(label, res.status, snippet !== '' ? ` ${snippet}` : ''));
}

/**
 * Content-Range 窗段校验（评审 M1 Range 防线）：206 窗响应的 `Content-Range:
 * bytes start-end/total|*` 头与请求窗逐值比对。返回：true=窗段相符；false=
 * 头可读但窗段与请求不符（服务端窗响应不可信）；null=头不可读（CORS 未在
 * Access-Control-Expose-Headers 放行时 headers.get 返回 null）或形态不识别
 * （`bytes *⁠/total`、非 bytes 单位、解析失败）——调用方保持既有 status 判定。
 * 与服务端 WebDAV Range 防线（content-length 比对）的偏差记要：直连侧 206
 * 语义下 Content-Range 是权威窗段，浏览器无 content-length 校验点，可读即校验、
 * 不可读退 status 判定（M1 口径「响应头可读则校验、不可读保持 status 判定」）。
 */
export function contentRangeMatches(header: string | null, start: number, end: number): boolean | null {
  if (header === null) return null;
  const m = /^bytes\s+(\d+)\s*-\s*(\d+)\s*\//.exec(header.trim());
  if (m === null) return null;
  return Number(m[1]) === start && Number(m[2]) === end;
}

/**
 * S3 直连 TreeStore：ListObjectsV2（delimiter=/，分页聚合全量 + 目录优先自然序）
 * 列目录 + Range GET 读文件。接口形态与 RemoteStore 同构（listChildren/read/
 * rangeCapable/watch）；凭据经参数传入（core 零持久化）。
 */
export function createS3DirectStore(cfg: S3DirectConfig, opts?: S3DirectOptions): DirectStore {
  const endpoint = cfg.endpoint.trim().replace(/\/+$/, '');
  const bucket = cfg.bucket.trim();
  const mountPrefix = normalizeMountPrefix(cfg.prefix);
  const creds: S3Credentials = { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey };
  const pathStyle = cfg.pathStyle !== false;
  const region = opts?.region ?? DEFAULT_REGION;
  const id = s3DirectStoreId(cfg);
  // Range 防线降级标记（服务端 WebDavBackend.range_capable 同款语义）：一旦
  // 实测 200 即恒 false——dispatcher 后续走全量切片通道
  let rangeOk = true;

  /**
   * 桶基 URL（不含 query）：path-style `{endpoint}/{bucket}`；virtual-host
   * `{scheme}://{bucket}.{authority}`。
   *
   * virtual-host + 「桶名拼接后不是合法主机名」的 endpoint 在此**提前抛错**
   * （D-6）：`{bucket}.{authority}` 被 URL 解析器判非法主机名 → fetch 入口抛
   * TypeError → 被 rawFetch 的 catch 特征化成「CORS 未配置 / 网络不可达」泛化
   * 文案（误导：请求根本没发出去，与 CORS 无关）。本函数是 vhost URL 的**唯一
   * 构造入口**（list 与 read 都经它），在此抛即「请求从未发出」，错误直陈寻址
   * 配置错误。
   *
   * 两级判据：①isIpAuthority 快路径（endpoint 本身是 IP 字面量——给专属诊断
   * 文案）；②URL 解析器判定（其余形态：越界数字段 / 十六进制段 / 尾点 / 末段
   * 为数字的主机名等——手写 IP 正则覆盖不到的真实失效条件）。
   * 不做 path-style 自动回落（会静默改变用户显式选择的寻址语义）。
   */
  function bucketBase(): string {
    if (pathStyle) return `${endpoint}/${bucket}`;
    if (isIpAuthority(endpoint)) {
      throw new Error(s3VirtualHostIpText(endpoint, bucket));
    }
    const [scheme, authority] = splitSchemeAuthority(endpoint);
    const vhost = `${scheme}://${bucket}.${authority}`;
    if (!isValidVhostUrl(vhost)) {
      throw new Error(s3VirtualHostInvalidText(endpoint, bucket));
    }
    return vhost;
  }

  /** 挂载相对路径 → 对象 key（prefix 前置；空路径 = 挂载根 → 空 key）。 */
  function objectKey(path: string): string {
    const rel = path.replace(/^\/+|\/+$/g, '');
    return rel === '' ? '' : `${mountPrefix}${rel}`;
  }

  /** ListObjectsV2 prefix（恒尾 '/'；空路径 = 挂载前缀自身）。 */
  function listPrefixOf(path: string): string {
    const rel = path.replace(/^\/+|\/+$/g, '');
    return rel === '' ? mountPrefix : `${mountPrefix}${rel}/`;
  }

  /** 一次 ListObjectsV2 请求 → 解析页。 */
  async function listPage(prefix: string, token: string | undefined, signal?: AbortSignal): Promise<S3ListPage> {
    const pairs: Array<[string, string]> = [
      ['list-type', '2'],
      ['delimiter', '/'],
      ['prefix', prefix]
    ];
    if (token !== undefined) pairs.push(['continuation-token', token]);
    const query = pairs.map(([k, v]) => `${encodeQueryValue(k)}=${encodeQueryValue(v)}`).join('&');
    const url = `${bucketBase()}?${query}`;
    const res = await signedFetch(url, creds, { region, signal });
    await ensureOk(res, 'S3');
    return parseListV2(await res.text());
  }

  return {
    id,
    displayName: () => cfg.label,
    async listChildren(path: string): Promise<TreeNode[]> {
      const prefix = listPrefixOf(path);
      const entries: TreeNode[] = [];
      let token: string | undefined;
      for (let pages = 1; ; pages++) {
        if (pages > MAX_LIST_PAGES) {
          throw new Error(s3PaginationLimitText(MAX_LIST_PAGES));
        }
        const page = await listPage(prefix, token);
        for (const f of page.files) {
          if (f.key.endsWith('/')) continue; // 目录标记对象：目录语义由 CommonPrefixes 承载
          const rel = f.key.startsWith(mountPrefix) ? f.key.slice(mountPrefix.length) : f.key;
          // delimiter=/ 下 rel 无 '/'；防御非遵从服务端取末段
          const name = rel.split('/').pop() ?? rel;
          if (name === '') continue;
          entries.push({
            name,
            path: path ? `${path}/${name}` : name,
            kind: 'file',
            ...(f.size !== undefined ? { size: f.size } : {}),
            ...(f.mtime !== undefined ? { mtime: f.mtime } : {})
          });
        }
        for (const p of page.dirs) {
          const rel = p.startsWith(mountPrefix) ? p.slice(mountPrefix.length) : p;
          const name = rel.replace(/\/+$/, '');
          if (name === '' || name.includes('/')) continue; // 挂载前缀自身/越层前缀：防御
          entries.push({ name, path: path ? `${path}/${name}` : name, kind: 'dir' });
        }
        if (!page.isTruncated) break;
        if (page.nextToken !== undefined && page.nextToken !== '') {
          token = page.nextToken;
        } else {
          // 截断但无续传 token（病态服务端形态）：**抛明确错误**，不静默半份清单
          // （红线「绝不静默截断」）——与页数超限形态统一：整份清单丢弃、报错。
          throw new Error(s3TruncatedText());
        }
      }
      // 呈现序与 RemoteStore（服务端排序）一致：目录优先 + 自然序
      return entries.sort((a, b) =>
        a.kind === b.kind ? naturalCompare(a.name, b.name) : a.kind === 'dir' ? -1 : 1
      );
    },
    async read(path: string, readOpts?: { range?: ByteRange; signal?: AbortSignal }) {
      const key = objectKey(path);
      if (key === '') throw new Error(`s3: empty key（${path}）`);
      const base = bucketBase();
      const encoded = encodeKeyPath(key);
      const url = encoded === '' ? base : `${base}/${encoded}`;
      const r = readOpts?.range;
      const res = await signedFetch(url, creds, {
        region,
        extraHeaders: r ? { range: `bytes=${r.start}-${r.end}` } : undefined,
        signal: readOpts?.signal
      });
      await ensureOk(res, 'S3');
      const buf = new Uint8Array(await res.arrayBuffer());
      if (r !== undefined && res.status !== 206) {
        // Range 防线（服务端同款判定）：200 = Range 被无视，body 是全量——
        // 切出请求窗交付并标记降级（此后走 !rangeCapable 全量切片通道）
        rangeOk = false;
        return buf.subarray(r.start, r.end + 1);
      }
      if (
        r !== undefined &&
        res.status === 206 &&
        contentRangeMatches(res.headers.get('content-range'), r.start, r.end) === false
      ) {
        // M1 防线（contentRangeMatches doc）：206 但窗段与请求不符（头可读）——
        // 窗响应不可信：本调用重取全量（无 Range）切出请求窗交付正确字节，并
        // 标记降级（此后走 !rangeCapable 全量切片通道）
        rangeOk = false;
        const full = await signedFetch(url, creds, { region, signal: readOpts?.signal });
        await ensureOk(full, 'S3');
        return new Uint8Array(await full.arrayBuffer()).subarray(r.start, r.end + 1);
      }
      return buf;
    },
    get rangeCapable() {
      return rangeOk;
    },
    watch(listener: (paths: string[]) => void, onError?: () => void): () => void {
      void listener;
      onError?.();
      return () => {};
    }
  };
}
