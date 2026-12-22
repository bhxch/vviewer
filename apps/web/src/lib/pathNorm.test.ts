// pathNorm.test.ts — D4 S-F3 入口路径归一与 tab 路径身份键单测（六形态矩阵 +
// 幂等 + 拒绝不抛 + 键语义）。规约出处：spec 2026-12-22-residuals-closure §6.1 D4。
import { describe, expect, it } from 'vitest';
import { normalizeEntryPath, normalizeEntryUrlPath, pathIdentityKey } from './pathNorm';

describe('normalizeEntryPath——六形态矩阵', () => {
  it('形态① 重复 `/`：折叠重复斜杠并去首尾（已规范输入原样返回）', () => {
    expect(normalizeEntryPath('a//b.md')).toBe('a/b.md');
    expect(normalizeEntryPath('/a/b/')).toBe('a/b');
    expect(normalizeEntryPath('//a//b//')).toBe('a/b');
    expect(normalizeEntryPath('a/b.md')).toBe('a/b.md');
  });

  it('形态② `.` 段：独立段消解（含 `..` 子串的合法名不受影响）', () => {
    expect(normalizeEntryPath('a/./b.md')).toBe('a/b.md');
    expect(normalizeEntryPath('./a/b.md')).toBe('a/b.md');
    expect(normalizeEntryPath('a/b.md/.')).toBe('a/b.md');
    expect(normalizeEntryPath('a./b.md')).toBe('a./b.md'); // `.` 非独立段
  });

  it('形态③ 反斜杠 → 斜杠（Windows 拼写）；转换后现形的 `..` 段拒收', () => {
    expect(normalizeEntryPath('a\\b.md')).toBe('a/b.md');
    expect(normalizeEntryPath('sub\\dir\\x.md')).toBe('sub/dir/x.md');
    expect(normalizeEntryPath('..\\x.md')).toBeNull(); // `\` 转换后成为 `..` 段 → 拒
  });

  it('形态④ percent 编码仅在 decodePercent: true 时解码恰一次（坏序列保留原串不抛）', () => {
    expect(normalizeEntryPath('a%20b.md')).toBe('a%20b.md'); // 缺省不解码
    expect(normalizeEntryPath('a%20b.md', { decodePercent: true })).toBe('a b.md');
    expect(normalizeEntryPath('a%2Fb.md', { decodePercent: true })).toBe('a/b.md');
    expect(normalizeEntryPath('bad%2Z.md', { decodePercent: true })).toBe('bad%2Z.md');
    expect(normalizeEntryPath('a%2520b.md', { decodePercent: true })).toBe('a%20b.md'); // 恰一次
  });

  it('形态⑤ NFC/NFD：归一为 NFC 比较拼写（NFC 输入原样）', () => {
    const nfc = 'caf\u00e9.md'; // NFC：é = U+00E9 单码点
    const nfd = 'cafe\u0301.md'; // NFD：e + 组合尖音 U+0301
    expect(normalizeEntryPath(nfd)).toBe(nfc);
    expect(normalizeEntryPath(nfc)).toBe(nfc);
  });

  it('形态⑥ `..` 段与 NUL 拒绝（返回 null 不抛；编码形态解码后现形同样拒）', () => {
    expect(normalizeEntryPath('a/../b.md')).toBeNull();
    expect(normalizeEntryPath('..')).toBeNull();
    expect(normalizeEntryPath('a/b/..')).toBeNull();
    expect(normalizeEntryPath('x\u0000y.md')).toBeNull();
    expect(normalizeEntryPath('%00', { decodePercent: true })).toBeNull();
    expect(normalizeEntryPath('%2e%2e%2fsecret.md', { decodePercent: true })).toBeNull(); // %2e%2e%2f 解码后现形独立 '..' 段
    expect(normalizeEntryPath('a%2f%2e%2e%2fb.md', { decodePercent: true })).toBeNull();
  });

  it('空/退化输入（整段消解后为空）→ null（空串不是文件路径身份）', () => {
    expect(normalizeEntryPath('')).toBeNull();
    expect(normalizeEntryPath('/')).toBeNull();
    expect(normalizeEntryPath('.')).toBeNull();
    expect(normalizeEntryPath('./')).toBeNull();
  });

  it('幂等：任一 accepted 输出再归一恒等（decode 两态都幂等）', () => {
    const inputs = ['a//b.md', '/a/b/', 'a/./b.md', 'a\\b.md', 'cafe\u0301.md', 'a%20b.md', 'a/b.md'];
    for (const raw of inputs) {
      for (const opts of [undefined, { decodePercent: true }] as const) {
        const once = normalizeEntryPath(raw, opts);
        expect(once, `raw=${JSON.stringify(raw)} opts=${JSON.stringify(opts ?? {})} 首轮被拒`).not.toBeNull();
        expect(normalizeEntryPath(once!, opts), `raw=${JSON.stringify(raw)} 二轮不等`).toBe(once);
      }
    }
  });

  it('拒绝不抛：畸形输入恒返回 null/字符串、永不 throw；段判定非子串判定（`..foo`/`a..b.md` 放行）', () => {
    const weird = ['\u0000', '%%%%', '%', '..', '...md', 'a..b.md', '..foo', '\\\\', '\\\\..\\\\', 'a\\u0000\\b'];
    for (const raw of weird) {
      let r: string | null = 'unset';
      expect(() => {
        r = normalizeEntryPath(raw, { decodePercent: true });
      }, `raw=${JSON.stringify(raw)} 抛出`).not.toThrow();
      expect(r === null || typeof r === 'string', `raw=${JSON.stringify(raw)} 返回形态异常`).toBe(true);
    }
    // 合法文件名含 '..' 子串（非独立段）必须放行——过度拦截是越权防护的反面故障
    expect(normalizeEntryPath('..foo')).toBe('..foo');
    expect(normalizeEntryPath('a..b.md')).toBe('a..b.md');
  });
});

describe('pathIdentityKey——tab 路径身份键（storeId + \\u0000 + 归一路径，比较专用不拒收）', () => {
  it('NFC/NFD 同键；重复 `/` 与 `.` 段同键（变体拼写互中）', () => {
    expect(pathIdentityKey('s', 'caf\u00e9.md')).toBe(pathIdentityKey('s', 'cafe\u0301.md'));
    expect(pathIdentityKey('s', 'a//b.md')).toBe(pathIdentityKey('s', 'a/b.md'));
    expect(pathIdentityKey('s', 'a/./b.md')).toBe(pathIdentityKey('s', 'a/b.md'));
  });

  it('storeId 参与键（跨 store 不互中）；键形 = storeId + NUL + 归一路径（spec 契约形）', () => {
    expect(pathIdentityKey('s1', 'a.md')).not.toBe(pathIdentityKey('s2', 'a.md'));
    expect(pathIdentityKey('s1', 'a.md')).toBe('s1\u0000a.md');
    expect(pathIdentityKey('s1', '/a/b//')).toBe('s1\u0000a/b');
  });

  it('反斜杠不做分隔符转换（Linux 合法反斜杠名不误伤——store 侧路径视为已规范）', () => {
    expect(pathIdentityKey('s', 'a\\b.md')).not.toBe(pathIdentityKey('s', 'a/b.md'));
    expect(pathIdentityKey('s', 'a\\b.md')).toBe('s\u0000a\\b.md');
  });

  it('比较键不拒收：任意遗留拼写产键不抛（NUL 在场也不抛）', () => {
    for (const p of ['', 'a//b', 'x\u0000y.md', 'cafe\u0301.md', '..', 'a/./b']) {
      expect(() => pathIdentityKey('s', p)).not.toThrow();
    }
    expect(pathIdentityKey('s', '')).toBe('s\u0000'); // 目录 tab（path=''）同键互中
  });
});

describe('normalizeEntryUrlPath——URL 门 pathname 分量收敛（评审 Low③）', () => {
  it('query/hash 内含 `..` 的合法 URL 放行（段判定只看首个 ?/# 之前的 pathname）', () => {
    expect(normalizeEntryUrlPath('https://h/a.md?q=../x')).toBe('https:/h/a.md');
    expect(normalizeEntryUrlPath('https://h/a.md#../../frag')).toBe('https:/h/a.md');
    expect(normalizeEntryUrlPath('https://h/a.md?q=%2e%2e')).toBe('https:/h/a.md');
  });

  it('pathname 内的 `..`/编码现形 `..`/NUL 仍拒收', () => {
    expect(normalizeEntryUrlPath('https://h/docs/../secret.md')).toBeNull();
    expect(normalizeEntryUrlPath('https://h/docs/%2e%2e/secret.md')).toBeNull();
    expect(normalizeEntryUrlPath('https://h/a%00b.md')).toBeNull();
    expect(normalizeEntryUrlPath('https://h/%2e%2e/x#q=..')).toBeNull();
  });
});
