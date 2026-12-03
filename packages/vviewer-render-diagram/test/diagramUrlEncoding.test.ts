import { describe, expect, it } from 'vitest';
import { createKrokiUrl, createPlantumlUrl } from '../src/markdown/diagrams';

const SRC = '术语\n: 定义';

// 基线向量由 pako 2.2.0 实测（2026-12-01，升级前锁定）。
//
// **PlantUML 常量说明（与任务书给定值的差异）**：任务书 Step 4 给的
// `UpPd/OlrQxci59wkc/LaPoS0` 含 `/` 字符——PlantUML 的 base64 字母表是
// `0-9A-Za-z-_`（无 `/`），且仓库 e2e `b-md-diagrams-deep.spec.ts` 的
// `^https://www\.plantuml\.com/plantuml/svg/[0-9A-Za-z_-]+$` 正则亦排除 `/`。
// 该值系基线脚本漏把 `/` 纳入重排字符类所致（`[A-Za-z0-9+]` 少 `/`）。
// 本文件用的是 pako 2.2.0 **实测**输出 `UpPd_OlrQxci59wkc_LaPoS0`
// （实测于升级前的 node_modules/.pnpm/pako@2.2.0），且 pako 3.0.3 产出同串。
//
// PlantUML 走 raw deflate + 字母表重排，kroki 走 deflate + base64url。
// pako 3 若改变压缩输出（字节级），这两个常量会变 → 外部服务器会解析失败。
describe('图表 URL 编码向量（pako 升级回归锚）', () => {
  it('PlantUML 编码向量稳定', async () => {
    const url = await createPlantumlUrl(SRC);
    expect(url).toContain('UpPd_OlrQxci59wkc_LaPoS0');
  });

  it('kroki 编码向量稳定', async () => {
    const url = await createKrokiUrl('https://kroki.io', 'plantuml', SRC);
    expect(url).toContain('eNp7Nmf9i_VruawUnq6b9WRnJwBK-Akt');
  });
});
