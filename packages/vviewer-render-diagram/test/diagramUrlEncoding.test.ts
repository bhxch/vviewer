import { describe, expect, it } from 'vitest';
import { createKrokiUrl, createPlantumlUrl } from '../src/markdown/diagrams';

/**
 * 图表 URL 编码向量回归锚（Review Focus #1）。
 *
 * 两条向量锚的是**两类不同的漂移**，不可互相替代：
 *
 * ① SRC_SHORT（`术语\n: 定义`）——**hash 不敏感**类。
 *    实测（2026-12-04）：pako2 默认 ≡ pako2 `legacyHash:false` ≡ pako3 默认 ≡
 *    pako3 `legacyHash:true`，四种组合输出**逐字节相同**（distinct = 1）。
 *    故本向量锚的是「**短输入的编码管线结构未变**」——字母表重排、base64url
 *    变换、raw-vs-zlib 头尾这几件事没被改坏；它**对 hash 默认值翻转完全不敏感**，
 *    将来 pako 再翻一次 hash 默认值本向量仍会绿。
 *
 * ② SRC_DRIFT（`@startuml\nAlice -> Bob: hello\n@enduml`）——**hash 敏感**类。
 *    实测（2026-12-04）：四组合产出 **2 个不同值**（pako2 默认 ≡ pako3 `legacyHash:true`
 *    为一组，pako3 默认 ≡ pako2 `legacyHash:false` 为另一组）。
 *    pako 2.2.0 → 3.0.3 的默认 hash 翻转（classic zlib hash → ANZAC++ hash，
 *    上游 CHANGELOG 3.0.0「`legacyHash` default is now `false`」）正是被本向量锚住
 *    的那类漂移：**压缩输出字节改变 → 生成的 URL 改变 → 外部服务器（PlantUML 官方 /
 *    kroki.io）收到不同 payload**。本向量钉的是 **pako 3.0.3 的实测值**。
 *
 * 两类漂移的可解码性：两版输出都是**合法 DEFLATE 流**（实测 pako2/pako3 互解、
 * node zlib inflateRaw 均还原原文），且两版 URL 打真实服务器 plantuml.com /
 * kroki.io **均返 HTTP 200、返回 SVG 的 md5 各自相同**——即字节漂移不引入
 * 外部可解析性风险，但 URL 字节确实变了（缓存键/可复现性维度）。
 *
 * 常量取值说明（PlantUML 侧）：
 * 任务书 Step 4 原给的 `UpPd/OlrQxci59wkc/LaPoS0` 含 `/`，而 PlantUML 的 base64
 * 字母表是 `0-9A-Za-z-_`（无 `/`），仓库 e2e 的
 * `^https://www\.plantuml\.com/plantuml/svg/[0-9A-Za-z_-]+$` 同样排除 `/`——
 * 该值系基线脚本重排正则漏把 `/` 纳入字符类所致（`/[A-Za-z0-9+]/g`），非真实输出。
 * 本文件用升级前（pako 2.2.0）**实测**值。
 */

const SRC_SHORT = '术语\n: 定义';
const SRC_DRIFT = '@startuml\nAlice -> Bob: hello\n@enduml';

describe('图表 URL 编码向量（pako 升级回归锚）', () => {
  describe('短输入向量——锚「编码管线结构未变」（hash 不敏感类）', () => {
    it('PlantUML 编码向量稳定', async () => {
      const url = await createPlantumlUrl(SRC_SHORT);
      expect(url).toContain('UpPd_OlrQxci59wkc_LaPoS0');
    });

    it('kroki 编码向量稳定', async () => {
      const url = await createKrokiUrl('https://kroki.io', 'plantuml', SRC_SHORT);
      expect(url).toContain('eNp7Nmf9i_VruawUnq6b9WRnJwBK-Akt');
    });
  });

  describe('漂移向量——锚「hash 默认翻转致压缩输出漂移」（hash 敏感类）', () => {
    // 断言用 payload 段全串比较（`toBe`）而非 `toContain`：本向量常量长度
    // （PlantUML 52 / kroki 60）恰等于完整 payload 长度，且 URL 前缀内最长
    // 字母表连续段仅 8 < 常量长度，故 `toContain` 本已等价于全串比较；
    // 但 `toBe` 直接锚在 payload 段上，判别语义更明确、不受前缀形态影响，
    // 断言强度只增不减。
    it('PlantUML 编码向量锚在 pako 3.0.3 实测值', async () => {
      const url = await createPlantumlUrl(SRC_DRIFT);
      expect(url.split('/svg/')[1]).toBe('SoWkIImgAStDuNBCoKnELT2rKt3AJx9Io4ZDoSddSaZDIodDpG40');
    });

    it('kroki 编码向量锚在 pako 3.0.3 实测值', async () => {
      const url = await createKrokiUrl('https://kroki.io', 'plantuml', SRC_DRIFT);
      expect(url.split('/svg/')[1]).toBe('eNpzKC5JLCopzc3hcszJTE5V0LVTcMpPslLISM3JyedySM1LKc3NAQDwtwyg');
    });
  });
});
