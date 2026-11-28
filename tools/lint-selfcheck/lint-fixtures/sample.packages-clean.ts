/* lint 自检样例（合法，packages CJK 门禁 L2 块）：packages 面仅有的两条豁免正道——
 * \u 转义数据值（raw 形态无 CJK 字符，D8 审计；正则字面量同此不拦）与行级
 * disable + 登记注释（族① label 包内缺省形态）。行级豁免指令只在 L2 块挂载的
 * packages 路径下被消费（reportUnusedDisableDirectives 全局为 error——本样例换
 * 任意非 packages 路径驱动即因指令未使用而红，故断言必须经 packages 虚拟路径）。
 * 注意：本注释勿以 eslint 指令形态开头（会被当成文件级配置解析）。 */

/** 非翻译数据值（族名样张，运行时值含 CJK 但非文案、不随 locale）：\u 转义形态。 */
export const FAMILY_SAMPLE = '\u56fe\u7247';

/** 与 i18n 收口扫描同一码位区间的正则：source 无 CJK raw 字符，不拦。 */
export const CJK_RANGE = /[\u4e00-\u9fff]/;

// label 包内中文缺省（L1 族①登记）：app 侧经目录键化派生显示（zh 值逐字节等价），
// 包独立消费保留本缺省；L2 门禁行级豁免（登记注释 + 指令成对，Task 15 落）。
// eslint-disable-next-line no-restricted-syntax -- L2 门禁豁免（族① label 缺省，登记见上）
export const LABEL = '压缩包';
