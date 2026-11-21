/* lint 自检样例（必命中 + 合法对照，spec 互导禁令）：e2e 面的 spec 之间不得互相 import。
 * 导入写法用仓内真实形态——**无扩展名**（如 apps/web/e2e/b-a11y-axe.spec.ts 的 './helpers'）：
 * 若夹具写成 './y.spec.ts'，会被 glob 的 `.spec.ts` 支命中，而生产写法是 './y.spec'（只被
 * `.spec` 支命中）——夹具写错即掩盖 glob 配错（夹具绿而生产恒空）。
 * 注：本注释勿出现 `*` 紧跟 `/` 的字面量（会提前闭合块注释 → 解析错误）。
 * 本目录已入 eslint.config.js 的全局 ignores，常规 lint 不扫；
 * tools/lint-selfcheck/test/lint-config.test.ts 以 --stdin --stdin-filename
 * （apps/web/e2e/x.spec.ts 虚拟路径）驱动本样例——「规则块挂上了」与「内容命中了」同时被验。
 * 注意：本注释勿以 eslint 指令形态开头（会被当成文件级配置解析）。 */

import './y.spec'; // 必命中：spec 之间互导（另一 spec 的副作用被引入 → 用例重复注册）
import './helpers'; // 合法对照：非 spec 装置（helper 文件可跨 spec 导入）
