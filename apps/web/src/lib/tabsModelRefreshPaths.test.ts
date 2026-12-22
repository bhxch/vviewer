// tabsModelRefreshPaths.test.ts — refreshPaths / backfillStreamingSizes 分支域源码
// 契约锚（D8 P-G6 跨 1MB 失效域统一回填；根 vitest 无 svelte 插件，.svelte.ts 含
// $state 不可在 vitest 直测导入——ReferenceError，仓库先例
// i18n/index.svelte.contract.test.ts 与 watchHealth.test.ts 同因同形态），以文本
// 断言锁分支形态；运行期行为由 e2e b-sse-size-backfill.spec.ts
// STR-CROSS-01..03 / STR-DIRECT-01 收口。
//
// 锁定的分支契约（断言 ↔ 产品行为一一对应；前两条是 D8 修复核心，改前红）：
// 1. 回填域统一（D8）：refreshPaths 的回填队列条件为
//    `size === undefined || size > FULL_LIMIT_BYTES`——undefined（≤1MB 失效后的
//    失效态 / 打开时树面无 size 的未知态）与 >1MB 已知同入父目录回填，失效后的
//    tab 不再永久失去回填与「文件已变更」增长提示（修复前失效态漏进队列）；
// 2. 旧流式条件（`size != null && size > FULL_LIMIT_BYTES`）退场：旧形态只认
//    已知大数值，是「失效域吃掉 size 快照后永久失去回填」的直接成因；
// 3. size === null（真正未知，如 URL 来源）语义保持：不进回填队列（条件只认
//    `=== undefined`，null 两臂皆假）、不被失效改写（改写守卫仍 `!= null`）；
// 4. ≤1MB 已知失效域语义保持（e8bbdd6）：即时 rev++ + copy-on-write 置 undefined；
// 5. 回填先于 rev++（恰一轮重渲染的代码序锚）：backfillStreamingSizes 的 size
//    写回行在 `tab.rev++` 行之前；回填通道在命中收集后整批异步执行；
// 6. 回填失败/条目无 size 回落即时 rev++：store 缺失/无 listChildren 守卫与
//    listChildren 抛错 catch 两回落分支都即时 rev++（不阻塞刷新通道）；
// 7. 增长提示恰一次（不重复）：提示调用点全文件唯一、位于写回之后且由 grew 谓词
//    门控——写回前提是新鲜 size 与快照不同（`fresh.size !== tab.source.size`，
//    失效态 undefined 对任意有限新鲜 size 恒成立），同一检测点不重复提示；写回
//    不以旧 size 已知为前提（守卫无 `tab.source.size != null`）。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// vitest 会转译 import.meta.url（watchHealth.test 同款处理）：双 cwd 兼容根/apps/web
const SRC = readFileSync(
  ['apps/web/src/lib/tabsModel.svelte.ts', 'src/lib/tabsModel.svelte.ts']
    .map((p) => resolve(p))
    .find((p) => existsSync(p))!,
  'utf8'
);

/** 函数体窗口：自签名行至首个行首 `}`（内层块均有缩进，watchHealth.test.ts 同款；
 * refreshPaths 是类方法（闭于 `\n  }`），backfillStreamingSizes 是模块顶层函数
 * （闭于 `\n}`）。String.search（索引恒为 number，无 RegExpMatchArray 可选字段
 * 访问——svelte-check noUncheckedIndexedAccess 口径）。 */
function fnWindow(src: string, signature: RegExp, close: string): string {
  const at = src.search(signature);
  expect(at, `函数窗口未命中：${signature}`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf(close, at);
  expect(end, '函数窗口未找到闭合').toBeGreaterThan(at);
  return src.slice(at, end + close.length);
}

describe('refreshPaths 分支域源码契约锚（D8 P-G6 回填域统一）', () => {
  const refresh = fnWindow(
    SRC,
    /refreshPaths\(storeId: string, paths: string\[\]\): void \{/,
    '\n  }'
  );

  it('回填域统一：size undefined（失效态）与 >1MB 已知同入回填队列（D8 修复核心；改前红）', () => {
    expect(refresh).toMatch(
      /t\.source\.path !== '' &&\s*\n\s*t\.source\.size !== null &&\s*\n\s*\(t\.source\.size === undefined \|\| t\.source\.size > FULL_LIMIT_BYTES\)/
    );
    expect(refresh).toMatch(/streaming\.push\(t\)/);
    expect(refresh).toMatch(/if \(streaming\.length > 0\) void backfillStreamingSizes\(storeId, streaming\)/);
  });

  it('旧流式条件（size != null 且 >1MB 才入队）退场——失效态不再漏出回填队列（改前红）', () => {
    expect(refresh).not.toMatch(/t\.source\.size != null && t\.source\.size > FULL_LIMIT_BYTES/);
  });

  it('size === null（真正未知）不进回填队列也不被失效改写（语义保持）', () => {
    // 队列条件有显式 `!== null` 前置臂（null 被排除；`=== undefined` 不匹配 null、
    // 数值臂对 null 恒 false）；断言队列判定不含任何 `== null` 宽等 admit 臂
    expect(refresh).toMatch(/t\.source\.size !== null &&\s*\(t\.source\.size === undefined/);
    expect(refresh).not.toMatch(/t\.source\.size == null[^&]*&& t\.source\.size > FULL_LIMIT_BYTES/);
    // 失效改写守卫仍 `!= null`：null 不改写；≤1MB 已知才置 undefined（失效域不扩）
    expect(refresh).toMatch(/t\.source\.size != null && t\.source\.size <= FULL_LIMIT_BYTES/);
    expect(refresh).toMatch(/t\.source = \{ \.\.\.t\.source, size: undefined \}/);
  });

  it('≤1MB 已知失效域即时 rev++ 语义保持（e8bbdd6 回归锚）', () => {
    // 失效改写发生在即时 `t.rev++` 之后（同轮重渲染走失效态，不排队）
    const revAt = refresh.indexOf('t.rev = (t.rev ?? 0) + 1');
    const invalidateAt = refresh.indexOf('t.source = { ...t.source, size: undefined }');
    expect(revAt).toBeGreaterThan(-1);
    expect(invalidateAt).toBeGreaterThan(revAt);
  });

  it('SSE 命中按路径身份键过滤（D4 S-F3 语义保持）+ 目录 tab 全店语义保持', () => {
    expect(refresh).toMatch(/paths\.length > 0 && !changedKeys\.has\(pathIdentityKey\(storeId, t\.source\.path\)\)/);
    expect(refresh).toMatch(/storeRevisions\[storeId\] = \(storeRevisions\[storeId\] \?\? 0\) \+ 1/);
  });
});

describe('backfillStreamingSizes 回落与提示域源码契约锚（D8 P-G6）', () => {
  const backfill = fnWindow(
    SRC,
    /async function backfillStreamingSizes\(storeId: string, tabs: Tab\[\]\): Promise<void> \{/,
    '\n}'
  );

  it('回填先于 rev++：size 写回行在 tab.rev++ 行之前（恰一轮重渲染的代码序锚）', () => {
    const writeAt = backfill.indexOf('tab.source = { ...tab.source, size:');
    const revAt = backfill.indexOf('tab.rev = (tab.rev ?? 0) + 1', Math.max(writeAt, 0));
    expect(writeAt).toBeGreaterThan(-1);
    expect(revAt).toBeGreaterThan(writeAt);
  });

  it('回填失败回落即时 rev++：store 缺失/无 listChildren 守卫与 listChildren 抛错 catch', () => {
    expect(backfill).toMatch(/!store \|\| typeof store\.listChildren !== 'function'/);
    expect(backfill).toMatch(/for \(const t of tabs\) t\.rev = \(t\.rev \?\? 0\) \+ 1;/);
    expect(backfill).toMatch(/catch \{[\s\S]*?for \(const t of group\) t\.rev = \(t\.rev \?\? 0\) \+ 1;/);
  });

  it('新鲜条目守卫：仅有限数值 size 且与快照不同才写回（缺 size / null / 非有限数不写回）', () => {
    expect(backfill).toMatch(/typeof fresh\.size === 'number'/);
    expect(backfill).toMatch(/Number\.isFinite\(fresh\.size\)/);
    expect(backfill).toMatch(/fresh\.size !== tab\.source\.size/);
    // 写回不以旧 size 已知为前提（D8：失效态 undefined 的 tab 同样可被写回新鲜 size
    // ——守卫不得含 `tab.source.size != null` 之类已知性要求）
    expect(backfill).not.toMatch(/tab\.source\.size != null/);
  });

  it('增长提示恰一次：调用点全文件唯一、由 grew 谓词门控、序为 grew → 写回 → 提示 → rev++', () => {
    expect((SRC.match(/sseChangedNotice\?\./g) ?? []).length).toBe(1);
    const grewAt = backfill.indexOf('const grew = fresh.size > (tab.source.size ?? 0)');
    const writeAt = backfill.indexOf('tab.source = { ...tab.source, size:');
    const noticeAt = backfill.indexOf('sseChangedNotice?.(');
    expect(grewAt).toBeGreaterThan(-1);
    expect(writeAt).toBeGreaterThan(grewAt);
    expect(noticeAt).toBeGreaterThan(writeAt);
    expect(backfill).toMatch(/if \(grew\) sseChangedNotice\?\./);
  });

  it('按父目录分组合并 listChildren（同目录多 tab 单次请求）语义保持', () => {
    expect(backfill).toMatch(/const byDir = new Map<string, Tab\[\]>\(\)/);
    expect(backfill).toMatch(/pathIdentityKey\(storeId, e\.path\) === tabKey/);
  });
});
