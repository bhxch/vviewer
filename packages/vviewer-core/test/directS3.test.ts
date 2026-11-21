// directS3.test.ts — S3 直连 TreeStore（目录挂载 spec §4 阶段三，plan Task 1）。
// SigV4 纯函数以 AWS 官方向量锚定（与 server/storage/src/s3.rs Rust 实现同例
// 交叉锚：WebCrypto HMAC 输出与 Rust hmac 一致，期望值直接复用 Rust 测试里的
// 签名值）；ListObjectsV2 解析对齐服务端语义（parse_list_v2 字面结构同例）。
// fetch mock 形态照 treeRemote.test.ts 先例（仅含 store 用到的响应面）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import {
  contentRangeMatches,
  createS3DirectStore,
  isIpAuthority,
  parseListV2,
  rawFetch,
  s3DirectStoreId,
  s3PaginationLimitText,
  s3VirtualHostInvalidText,
  setS3PaginationLimitText,
  setS3TruncatedText,
  setS3VirtualHostInvalidText,
  setS3VirtualHostIpText,
  signS3Get,
  type S3Credentials
} from '../src/tree/directS3';

// jsdom 环境的 crypto 可能缺 subtle（node webcrypto 兜底；生产浏览器恒有）
beforeEach(() => {
  if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const AK = 'AKIAIOSFODNN7EXAMPLE';
const SK = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
const CREDS: S3Credentials = { accessKeyId: AK, secretAccessKey: SK };
/** AWS 官方向量的空载 SHA-256（GET/HEAD payload 恒空）。 */
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

/** XML 响应桩：text + arrayBuffer（ListObjectsV2 用）。 */
function xmlResponse(xml: string, status = 200): unknown {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => xml,
    arrayBuffer: async () => new TextEncoder().encode(xml).buffer as ArrayBuffer,
    headers: { get: () => null }
  };
}

/** 字节响应桩：arrayBuffer + 状态码（Range 206 判定用）。 */
function bytesResponse(bytes: Uint8Array, status = 200, headers: Record<string, string> = {}): unknown {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    text: async () => '',
    headers: { get: (name: string) => map.get(name.toLowerCase()) ?? null }
  };
}

function testStore() {
  return createS3DirectStore({
    endpoint: 'http://127.0.0.1:9000',
    bucket: 'bkt',
    prefix: 'sub',
    accessKeyId: AK,
    secretAccessKey: SK,
    label: '样例桶'
  });
}

describe('signS3Get（AWS 官方向量交叉锚）', () => {
  it('GET Bucket Lifecycle 向量：authorization 与 Rust 实现同值', async () => {
    const headers = await signS3Get('https://examplebucket.s3.amazonaws.com?lifecycle', CREDS, {
      amzDate: '20130524T000000Z'
    });
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, ' +
        'SignedHeaders=host;x-amz-content-sha256;x-amz-date, ' +
        'Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543'
    );
  });

  it('GET Bucket (List Objects) 向量：query 规范化排序（prefix=J&max-keys=2 → max-keys=2&prefix=J）', async () => {
    const headers = await signS3Get(
      'https://examplebucket.s3.amazonaws.com?prefix=J&max-keys=2',
      CREDS,
      { amzDate: '20130524T000000Z' }
    );
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, ' +
        'SignedHeaders=host;x-amz-content-sha256;x-amz-date, ' +
        'Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7'
    );
  });

  it('注 x-amz-content-sha256=空载哈希 / x-amz-date / host（非默认端口含端口号）', async () => {
    const headers = await signS3Get('http://127.0.0.1:9000/bkt/a.txt', CREDS, {
      amzDate: '20130524T000000Z'
    });
    expect(headers['x-amz-content-sha256']).toBe(EMPTY_SHA256);
    expect(headers['x-amz-date']).toBe('20130524T000000Z');
    expect(headers.host).toBe('127.0.0.1:9000');
  });

  it('业务头（Range）参与签名：小写化入 SignedHeaders', async () => {
    const headers = await signS3Get('https://examplebucket.s3.amazonaws.com/a.txt', CREDS, {
      amzDate: '20130524T000000Z',
      extraHeaders: { Range: 'bytes=0-3' }
    });
    expect(headers.range).toBe('bytes=0-3');
    expect(headers.authorization).toMatch(
      /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, /
    );
  });

  it('缺省 amzDate 生成当下 UTC 形态（YYYYMMDDThhmmssZ）', async () => {
    const headers = await signS3Get('https://examplebucket.s3.amazonaws.com', CREDS);
    expect(headers['x-amz-date']).toMatch(/^\d{8}T\d{6}Z$/);
  });
});

describe('isIpAuthority（virtual-host 寻址的 IP 型 endpoint 判定：D-6 前置条件）', () => {
  it('IPv4 字面量（含端口 / 无端口 / 无 scheme）→ true', () => {
    expect(isIpAuthority('http://127.0.0.1:9000')).toBe(true);
    expect(isIpAuthority('https://127.0.0.1')).toBe(true);
    expect(isIpAuthority('127.0.0.1:9000')).toBe(true);
    expect(isIpAuthority('192.168.1.10')).toBe(true);
  });

  it('IPv6 字面量（方括号形态 / 裸形态 / 带端口）→ true', () => {
    expect(isIpAuthority('http://[::1]:9000')).toBe(true);
    expect(isIpAuthority('http://[2001:db8::1]')).toBe(true);
    expect(isIpAuthority('::1')).toBe(true);
    expect(isIpAuthority('2001:db8::1')).toBe(true);
  });

  it('主机名 endpoint → false（合法 vhost 不受影响）', () => {
    expect(isIpAuthority('http://s3.example.test:9000')).toBe(false);
    expect(isIpAuthority('http://s3.example.test')).toBe(false);
    expect(isIpAuthority('s3.example.test:9000')).toBe(false);
    expect(isIpAuthority('http://s3.amazonaws.com')).toBe(false);
  });

  it('非 IP 形态的边缘输入 → false（段数不足 / 段值越界 / 数字主机名）', () => {
    expect(isIpAuthority('http://127.0.0')).toBe(false);
    expect(isIpAuthority('http://999.1.1.1')).toBe(false);
    expect(isIpAuthority('http://1234.1.1.1')).toBe(false);
    expect(isIpAuthority('')).toBe(false);
  });

  it('userinfo 形态剥除后仍按 host 判定（`user:pass@127.0.0.1` → true）', () => {
    expect(isIpAuthority('http://user:pass@127.0.0.1:9000')).toBe(true);
    expect(isIpAuthority('http://user:pass@s3.example.test')).toBe(false);
  });
});

describe('contentRangeMatches（M1 Range 防线纯函数：206 窗响应的窗段校验）', () => {
  it('三态：相符 true / 可读但不符 false / 不可读或不识别 null（保持 status 判定）', () => {
    expect(contentRangeMatches('bytes 2-4/9', 2, 4)).toBe(true);
    expect(contentRangeMatches('bytes 2-4/*', 2, 4)).toBe(true);
    expect(contentRangeMatches('bytes  2 - 4 / 9', 2, 4)).toBe(true); // 宽松空白
    expect(contentRangeMatches('bytes 0-4/9', 2, 4)).toBe(false);
    expect(contentRangeMatches('bytes 2-5/9', 2, 4)).toBe(false);
    expect(contentRangeMatches(null, 2, 4)).toBeNull(); // 头不可读（CORS 未 expose）
    expect(contentRangeMatches('bytes */9', 2, 4)).toBeNull(); // `*` 窗段形态不识别
    expect(contentRangeMatches('garbage', 2, 4)).toBeNull();
    expect(contentRangeMatches('items 2-4/9', 2, 4)).toBeNull(); // 非 bytes 单位
  });
});

describe('parseListV2（与服务端 parse_list_v2 同例对齐）', () => {
  it('字面结构锚：Contents/CommonPrefixes/IsTruncated/NextContinuationToken + 实体反转义', () => {
    const xml = `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
      <IsTruncated>true</IsTruncated>
      <NextContinuationToken>tok/1=</NextContinuationToken>
      <Contents><Key>sub/a.txt</Key><LastModified>2019-02-19T21:48:39.000Z</LastModified><Size>314</Size></Contents>
      <Contents><Key>sub/b&amp;c.txt</Key></Contents>
      <Contents><Key>sub/m/</Key><Size>0</Size></Contents>
      <CommonPrefixes><Prefix>sub/dir/</Prefix></CommonPrefixes>
    </ListBucketResult>`;
    const page = parseListV2(xml);
    expect(page.files).toEqual([
      { key: 'sub/a.txt', size: 314, mtime: 1_550_612_919_000 },
      { key: 'sub/b&c.txt' },
      { key: 'sub/m/', size: 0 }
    ]);
    expect(page.dirs).toEqual(['sub/dir/']);
    expect(page.isTruncated).toBe(true);
    expect(page.nextToken).toBe('tok/1=');
  });

  it('Contents 缺 Key 抛错（对齐服务端语义）', () => {
    expect(() => parseListV2('<Contents><Size>1</Size></Contents>')).toThrow(/missing <Key>/);
  });
});

describe('createS3DirectStore', () => {
  it('storeId 形态 s3direct:<hash8>，凭据不参与（轮换不改 id）；displayName 取 label', () => {
    const store = testStore();
    expect(store.id).toMatch(/^s3direct:[0-9a-f]{8}$/);
    expect(store.displayName()).toBe('样例桶');
    const rotated = createS3DirectStore({
      endpoint: 'http://127.0.0.1:9000',
      bucket: 'bkt',
      prefix: 'sub',
      accessKeyId: 'other',
      secretAccessKey: 'other',
      label: '样例桶'
    });
    expect(rotated.id).toBe(store.id);
    const other = s3DirectStoreId({
      endpoint: 'http://127.0.0.1:9000',
      bucket: 'bkt2',
      prefix: 'sub'
    });
    expect(other).not.toBe(store.id);
    expect(s3DirectStoreId({ endpoint: 'http://127.0.0.1:9000', bucket: 'bkt', prefix: 'sub' })).toBe(
      store.id
    );
  });

  it('listChildren：分页聚合 + 目录标记对象不浮现 + 目录优先自然序 + prefix 剥离', async () => {
    const page1 = `<ListBucketResult>
      <IsTruncated>true</IsTruncated>
      <NextContinuationToken>tok/1=</NextContinuationToken>
      <Contents><Key>sub/b.txt</Key><LastModified>2019-02-19T21:48:39.000Z</LastModified><Size>314</Size></Contents>
      <Contents><Key>sub/marker/</Key><Size>0</Size></Contents>
      <CommonPrefixes><Prefix>sub/dir2/</Prefix></CommonPrefixes>
      <CommonPrefixes><Prefix>sub/dir10/</Prefix></CommonPrefixes>
    </ListBucketResult>`;
    const page2 = `<ListBucketResult>
      <IsTruncated>false</IsTruncated>
      <Contents><Key>sub/a.txt</Key><Size>7</Size></Contents>
      <Contents><Key>sub/b&amp;c.txt</Key><Size>1</Size></Contents>
    </ListBucketResult>`;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) =>
      String(input).includes('continuation-token') ? xmlResponse(page2) : xmlResponse(page1)
    );
    vi.stubGlobal('fetch', fetchMock);
    const nodes = await testStore().listChildren('');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url1, init1] = fetchMock.mock.calls[0]!;
    const headers1 = init1!.headers as Record<string, string>;
    expect(url1).toBe('http://127.0.0.1:9000/bkt?list-type=2&delimiter=%2F&prefix=sub%2F');
    expect(headers1['x-amz-content-sha256']).toBe(EMPTY_SHA256);
    expect(headers1.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\//);
    const [url2] = fetchMock.mock.calls[1]!;
    expect(url2).toBe(
      'http://127.0.0.1:9000/bkt?list-type=2&delimiter=%2F&prefix=sub%2F&continuation-token=tok%2F1%3D'
    );
    expect(nodes).toEqual([
      { name: 'dir2', path: 'dir2', kind: 'dir' },
      { name: 'dir10', path: 'dir10', kind: 'dir' },
      { name: 'a.txt', path: 'a.txt', kind: 'file', size: 7 },
      { name: 'b&c.txt', path: 'b&c.txt', kind: 'file', size: 1 },
      { name: 'b.txt', path: 'b.txt', kind: 'file', size: 314, mtime: 1_550_612_919_000 }
    ]);
  });

  it('listChildren：服务端称截断却不下发续传 token → 抛明确错误（不静默半份清单）', async () => {
    // 红线「绝不静默截断」：此前是静默 break（只给半份清单，用户无从分辨「目录就
    // 这么多」与「服务端没给完」），与「页数超限抛错」形态不一致；修后两者统一
    // 抛明确错误、整份清单丢弃。
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse(
        '<ListBucketResult><IsTruncated>true</IsTruncated>' +
          '<NextContinuationToken></NextContinuationToken>' +
          '<Contents><Key>sub/a.txt</Key><Size>3</Size></Contents>' +
          '</ListBucketResult>'
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(testStore().listChildren('')).rejects.toThrow(
      /S3 listing truncated: server reported more results but provided no continuation token/
    );
    // 只发过首页请求（不翻页——无 token 可续），且不返回半份条目
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('注入缝 setS3TruncatedText：抛出的文案取注入值（传 null 回落包内英文缺省）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse(
        '<ListBucketResult><IsTruncated>true</IsTruncated>' +
          '<NextContinuationToken></NextContinuationToken>' +
          '</ListBucketResult>'
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    setS3TruncatedText(() => '注入的截断文案');
    try {
      await expect(testStore().listChildren('')).rejects.toThrow('注入的截断文案');
    } finally {
      setS3TruncatedText(null);
    }
    await expect(testStore().listChildren('')).rejects.toThrow(/S3 listing truncated/);
  });

  it('分页页数超限：第 1001 页发请求前即抛明确错误（包内英文缺省文案）', async () => {
    // MAX_LIST_PAGES=1000 的安全阀：页数超限与「无续传 token」形态统一（都抛错）
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse(
        '<ListBucketResult><IsTruncated>true</IsTruncated>' +
          '<NextContinuationToken>tok</NextContinuationToken>' +
          '</ListBucketResult>'
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(testStore().listChildren('')).rejects.toThrow(
      's3 list: pagination exceeded 1000 pages'
    );
    // 恰 1000 次列表请求（第 1001 页在发请求前即抛）
    expect(fetchMock).toHaveBeenCalledTimes(1000);
  });

  it('注入缝 setS3PaginationLimitText：文案 getter 取注入值（传 null 回落包内英文缺省）', () => {
    setS3PaginationLimitText((max) => `注入的分页上限文案 ${max}`);
    try {
      expect(s3PaginationLimitText(1000)).toBe('注入的分页上限文案 1000');
    } finally {
      setS3PaginationLimitText(null);
    }
    expect(s3PaginationLimitText(1000)).toBe('s3 list: pagination exceeded 1000 pages');
  });

  it('listChildren 子目录路径拼入 list prefix；virtual-host 形态（pathStyle: false）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>')
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = createS3DirectStore({
      endpoint: 'http://s3.example.test:9000',
      bucket: 'bkt',
      accessKeyId: AK,
      secretAccessKey: SK,
      label: 'vhost',
      pathStyle: false
    });
    await store.listChildren('dir/sub');
    const [url] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      'http://bkt.s3.example.test:9000?list-type=2&delimiter=%2F&prefix=dir%2Fsub%2F'
    );
  });

  it('virtual-host + IP 型 endpoint：listChildren 提前抛寻址配置错误（请求从未发出）', async () => {
    // D-6：`{bucket}.{IP}` 被 WHATWG IPv4 解析器判非法主机名 → fetch 入口 TypeError
    // → 被 rawFetch 的 catch 特征化成「CORS 未配置」泛化文案（误导）。修法是在
    // bucketBase（vhost URL 的唯一构造入口）就抛明确错误，请求从未发出。
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>')
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = createS3DirectStore({
      endpoint: 'http://127.0.0.1:9000',
      bucket: 'bkt',
      accessKeyId: AK,
      secretAccessKey: SK,
      label: 'vhost-ip',
      pathStyle: false
    });
    await expect(store.listChildren('dir/sub')).rejects.toThrow(
      /virtual-host addressing is not supported for IP endpoints: http:\/\/127\.0\.0\.1:9000 \(bucket bkt\)/
    );
    // 请求从未发出（不是「发出后失败」）
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('virtual-host + IP 型 endpoint：read 同样提前抛错（bucketBase 是唯一构造入口）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => bytesResponse(new Uint8Array([1])));
    vi.stubGlobal('fetch', fetchMock);
    const store = createS3DirectStore({
      endpoint: 'http://127.0.0.1:9000',
      bucket: 'bkt',
      accessKeyId: AK,
      secretAccessKey: SK,
      label: 'vhost-ip',
      pathStyle: false
    });
    await expect(store.read('a.txt')).rejects.toThrow(/virtual-host addressing is not supported for IP endpoints/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('注入缝 setS3VirtualHostIpText：抛出的文案取注入值（传 null 回落包内英文缺省）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>')
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = createS3DirectStore({
      endpoint: 'http://127.0.0.1:9000',
      bucket: 'bkt',
      accessKeyId: AK,
      secretAccessKey: SK,
      label: 'vhost-ip',
      pathStyle: false
    });
    setS3VirtualHostIpText((endpoint, bucket) => `注入文案 ${endpoint} ${bucket}`);
    try {
      await expect(store.listChildren('')).rejects.toThrow('注入文案 http://127.0.0.1:9000 bkt');
    } finally {
      setS3VirtualHostIpText(null);
    }
    await expect(store.listChildren('')).rejects.toThrow(
      /S3 virtual-host addressing is not supported for IP endpoints/
    );
  });

  // D-6 补强：寻址守卫的判据从「authority 是不是 IP 字面量」换成「构造出的
  // vhost URL 是不是合法」——手写 IP 正则窄于真实失效条件（isIpAuthority 判
  // false 的形态里仍有多类拼不出合法主机名 → 落到 CORS 泛化文案）。
  it('virtual-host + 非 IP 但拼不出合法主机的 endpoint：提前抛寻址配置错误（请求从未发出）', async () => {
    // 四类形态：越界数字段 / 十六进制段 / 尾点 / 末段为数字的主机名
    // （末段为数字 → URL 解析器按 IPv4 解析 → 段数或取值不合即失败）
    const endpoints = [
      'http://999.1.1.1:9000',
      'http://0x7f.0.0.1:9000',
      'http://127.0.0.1.:9000',
      'http://s3.internal.1:9000'
    ];
    for (const endpoint of endpoints) {
      const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
        xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>')
      );
      vi.stubGlobal('fetch', fetchMock);
      const store = createS3DirectStore({
        endpoint,
        bucket: 'bkt',
        accessKeyId: AK,
        secretAccessKey: SK,
        label: 'vhost-invalid',
        pathStyle: false
      });
      await expect(store.listChildren(''), endpoint).rejects.toThrow(
        /S3 virtual-host addressing is misconfigured/
      );
      // 请求从未发出（不是「发出后失败」——更不是 CORS 问题）
      expect(fetchMock, endpoint).not.toHaveBeenCalled();
    }
  });

  it('virtual-host + 合法主机名 endpoint：不受寻址守卫影响（正常发请求）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>')
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = createS3DirectStore({
      endpoint: 'http://s3.example.test:9000',
      bucket: 'bkt',
      accessKeyId: AK,
      secretAccessKey: SK,
      label: 'vhost-ok',
      pathStyle: false
    });
    await store.listChildren('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe('http://bkt.s3.example.test:9000?list-type=2&delimiter=%2F&prefix=');
  });

  it('注入缝 setS3VirtualHostInvalidText：抛出的文案取注入值（传 null 回落包内英文缺省）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>')
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = createS3DirectStore({
      endpoint: 'http://s3.internal.1:9000',
      bucket: 'bkt',
      accessKeyId: AK,
      secretAccessKey: SK,
      label: 'vhost-invalid',
      pathStyle: false
    });
    setS3VirtualHostInvalidText((endpoint, bucket) => `注入文案 ${endpoint} ${bucket}`);
    try {
      await expect(store.listChildren('')).rejects.toThrow('注入文案 http://s3.internal.1:9000 bkt');
    } finally {
      setS3VirtualHostInvalidText(null);
    }
    await expect(store.listChildren('')).rejects.toThrow(
      /S3 virtual-host addressing is misconfigured/
    );
    expect(s3VirtualHostInvalidText('http://s3.internal.1:9000', 'bkt')).toMatch(
      /bucket-qualified URL is invalid/
    );
  });

  it('read 全量：GET 对象 URL，字节原样交付，无 Range 头；初始 rangeCapable=true', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => bytesResponse(new Uint8Array([1, 2, 3])));
    vi.stubGlobal('fetch', fetchMock);
    const store = testStore();
    expect(store.rangeCapable).toBe(true);
    const bytes = await store.read('a.txt');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:9000/bkt/sub/a.txt');
    expect((init!.headers as Record<string, string>).range).toBeUndefined();
    expect((init!.headers as Record<string, string>).authorization).toBeDefined();
    expect(init!.signal).toBeDefined();
    expect(bytes).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('read Range 206：区间字节原样交付，rangeCapable 保持 true', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      bytesResponse(new Uint8Array([3, 4, 5]), 206, { 'Content-Range': 'bytes 2-4/9' })
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = testStore();
    const bytes = await store.read('a.txt', { range: { start: 2, end: 4 } });
    const [, init] = fetchMock.mock.calls[0]!;
    expect((init!.headers as Record<string, string>).range).toBe('bytes=2-4');
    expect(bytes).toEqual(new Uint8Array([3, 4, 5]));
    expect(store.rangeCapable).toBe(true);
  });

  it('read Range 非 206：从全量响应切出请求窗交付，rangeCapable 翻 false（后续走全量切片通道）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => bytesResponse(new Uint8Array([1, 2, 3, 4, 5]), 200));
    vi.stubGlobal('fetch', fetchMock);
    const store = testStore();
    const bytes = await store.read('a.txt', { range: { start: 2, end: 4 } });
    expect(bytes).toEqual(new Uint8Array([3, 4, 5]));
    expect(store.rangeCapable).toBe(false);
  });

  it('read Range 206 + Content-Range 可读且窗段相符：原样交付（M1 防线零变化）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      bytesResponse(new Uint8Array([3, 4, 5]), 206, { 'Content-Range': 'bytes 2-4/9' })
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = testStore();
    expect(await store.read('a.txt', { range: { start: 2, end: 4 } })).toEqual(new Uint8Array([3, 4, 5]));
    expect(store.rangeCapable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('read Range 206 + Content-Range 可读但窗段不符：重取全量切窗交付，rangeCapable 翻 false（M1 防线，评审带入②）', async () => {
    // 病态服务端：206 + 谎报窗段（回体不是请求窗）
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      (init!.headers as Record<string, string>).range !== undefined
        ? bytesResponse(new Uint8Array([9, 9, 9]), 206, { 'Content-Range': 'bytes 0-2/9' })
        : bytesResponse(new Uint8Array([1, 2, 3, 4, 5]), 200)
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = testStore();
    const bytes = await store.read('a.txt', { range: { start: 2, end: 4 } });
    expect(bytes).toEqual(new Uint8Array([3, 4, 5])); // 重取全量后切出正确窗
    expect(store.rangeCapable).toBe(false); // 后续走全量切片通道
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, init2] = fetchMock.mock.calls[1]!;
    expect((init2!.headers as Record<string, string>).range).toBeUndefined(); // 重取无 Range
  });

  it('read Range 206 + Content-Range 不可读（CORS 未 expose）：保持 status 判定（既有行为零变化）', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      bytesResponse(new Uint8Array([3, 4, 5]), 206)
    );
    vi.stubGlobal('fetch', fetchMock);
    const store = testStore();
    expect(await store.read('a.txt', { range: { start: 2, end: 4 } })).toEqual(new Uint8Array([3, 4, 5]));
    expect(store.rangeCapable).toBe(true);
  });

  it('非 2xx：抛含状态码与错误体片段的 Error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
        xmlResponse('<?xml version="1.0"?><Error><Code>NoSuchKey</Code></Error>', 404)
      )
    );
    await expect(testStore().read('nope.txt')).rejects.toThrow(/HTTP 404.*NoSuchKey/s);
  });

  it('CORS TypeError 特征化：网络层失败报「bucket CORS 未配置或网络不可达」（包内缺省值断言为英文——apps/web 恒注入 zh 目录值，i18n Task 8 注入缝双面契约）', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      throw new TypeError('Failed to fetch');
    }));
    await expect(testStore().read('a.txt')).rejects.toThrow(
      'S3 direct mount failed: bucket CORS not configured or network unreachable'
    );
  });

  it('watch 恒不支持：立即通知 onError，listener 不触发，解绑函数可安全调用', async () => {
    const onError = vi.fn();
    const listener = vi.fn();
    const store = testStore();
    const unsubscribe = store.watch(listener, onError);
    expect(onError).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('rawFetch 双信号合并（终审 M-1：AbortSignal.any 存在性守卫）', () => {
  it('any 缺失（Safari 17.0–17.3 形态）回退手写桥接：源 abort 传播到合并信号，非直通', async () => {
    const g = AbortSignal as unknown as { any?: unknown };
    const original = g.any;
    delete g.any;
    try {
      const caller = new AbortController();
      let seen: AbortSignal | null | undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          seen = init?.signal;
          caller.abort(); // 模拟调用方取消在请求期间到达
          return xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>');
        })
      );
      await rawFetch('http://127.0.0.1:9000/bkt?list-type=2', { signal: caller.signal }, 'cors');
      expect(seen).toBeDefined();
      expect(seen).not.toBe(caller.signal); // 与超时信号合并（非单源直通）
      expect(seen!.aborted).toBe(true); // 桥接传播：源 abort 即 merged abort
    } finally {
      if (original === undefined) delete g.any;
      else g.any = original;
    }
  });

  it('any 存在时走原生通道：合并信号随源 abort（超时+调用方双源在合并中）', async () => {
    const caller = new AbortController();
    let seen: AbortSignal | null | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        seen = init?.signal;
        caller.abort();
        return xmlResponse('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>');
      })
    );
    await rawFetch('http://127.0.0.1:9000/bkt?list-type=2', { signal: caller.signal }, 'cors');
    expect(seen).toBeDefined();
    expect(seen!.aborted).toBe(true);
  });
});
