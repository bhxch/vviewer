// canonical-license-map.mjs — canonical 标准许可全文映射单源（gen-licenses / license-bundle /
// offline-assets 共用，防多处硬编码表漂移）。
//
// CANONICAL_FILE：SPDX 标识/上游写法 → canonical-licenses/<file>；
// EXPRESSION_ALIASES：非 SPDX 连接符写法/简写别名归一（gen-licenses 与 license-bundle 共用）；
// COMPOSITE_SEPARATOR：复合表达式全文拼接分隔行。
// 所有 value 必须对应 tools/grammar-builder/canonical-licenses/ 下真实文件（单测断言）。
export const CANONICAL_FILE = Object.freeze({
  MIT: 'MIT.txt',
  ISC: 'ISC.txt',
  'Apache-2.0': 'Apache-2.0.txt',
  '0BSD': '0BSD.txt',
  WTFPL: 'WTFPL.txt',
  'MPL-2.0': 'MPL-2.0.txt',
  'CC0-1.0': 'CC0-1.0.txt',
  Unlicense: 'Unlicense.txt',
  'Artistic-2.0': 'Artistic-2.0.txt',
  'CDLA-Permissive-2.0': 'CDLA-Permissive-2.0.txt',
  'EUPL-1.2': 'EUPL-1.2.txt',
  'LGPL-2.1-only': 'LGPL-2.1-only.txt',
  'GPL-3.0-only': 'GPL-3.0-only.txt',
  'GPL-3.0-or-later': 'GPL-3.0-only.txt',
  'GPL-3.0': 'GPL-3.0-only.txt',
  GPLv3: 'GPL-3.0-only.txt',
  'GNU GPL': 'GPL-3.0-only.txt',
  'AGPL-3.0-only': 'AGPL-3.0-only.txt',
  'AGPL-3.0-or-later': 'AGPL-3.0-only.txt',
  AGPLv3: 'AGPL-3.0-only.txt',
  'Apache-2.0 WITH LLVM-exception': 'Apache-2.0-WITH-LLVM-exception.txt',
  'BSD-2-Clause': 'BSD-2-Clause.txt',
  'BSD-3-Clause': 'BSD-3-Clause.txt',
  Zlib: 'Zlib.txt',
  'MIT-0': 'MIT-0.txt',
  'PSF-2.0': 'PSF-2.0.txt',
  'Unicode-3.0': 'Unicode-3.0.txt',
  'Unicode-DFS-2016': 'Unicode-DFS-2016.txt',
  'BSL-1.0': 'BSL-1.0.txt'
});

/** 表达式/简写别名（duck 的 BSD → BSD-2-Clause；MIT & Apache → AND） */
export const EXPRESSION_ALIASES = Object.freeze({
  'MIT & Apache-2.0': 'MIT AND Apache-2.0',
  BSD: 'BSD-2-Clause'
});

/** 复合许可全文拼接分隔行 */
export const COMPOSITE_SEPARATOR = `\n\n${'='.repeat(72)}\n\n`;
