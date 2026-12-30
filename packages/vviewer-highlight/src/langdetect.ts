import languagesTable from '../assets/languages.json';

/**
 * 语言检测：扩展名精确表（helix languages.json 的 fileTypes）+ shebang 首行检测。
 * 返回值对齐 grammar wasm 清单键（languages.json 的 grammar 字段，缺省用语言键名）。
 */

interface LangEntry {
  fileTypes?: string[];
  shebangs?: string[];
  grammar?: string;
}

/** `#!/usr/bin/env python3` → `python`（路径与 env/-flags 剥离，捕获段排除点与数字以剥版本号） */
const SHEBANG_RE = /^#!\s*(?:\S*[/\\](?:env\s+(?:-\S+\s+)*)?)?([^\s.\d]+)/;

let extToLang: Map<string, string> | null = null;
let shebangToLang: Map<string, string> | null = null;

/**
 * 构建查询表（模块级懒加载：首次 detectLanguage 调用时构建一次）。
 * BUG-65：跨语言重复扩展（pl/v/fs/bas/properties/cl/sc 等）的胜者必须是字典序最小
 * 语言名——按语言名排序迭代 + first-wins，与服务端 detect.rs LANG_BY_EXT（BTreeMap
 * 排序迭代 + entry().or_insert）同语义同结果（pl→perl 而非 prolog；languages.json
 * 中 prolog 条目先于 perl，插入序首表会把 .pl 首表误判 prolog）。
 */
function buildTables(): void {
  if (extToLang && shebangToLang) return;
  extToLang = new Map();
  shebangToLang = new Map();
  const entries = Object.entries(languagesTable as Record<string, LangEntry>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  for (const [name, entry] of entries) {
    const lang = entry.grammar ?? name;
    for (const ft of entry.fileTypes ?? []) {
      const ext = ft.toLowerCase();
      if (!extToLang.has(ext)) extToLang.set(ext, lang);
    }
    for (const sb of entry.shebangs ?? []) {
      if (!shebangToLang.has(sb)) shebangToLang.set(sb, lang);
    }
  }
}

/**
 * 检测语言：ext 优先查 fileTypes 精确表；未命中且给了 text 时用首行 shebang
 * 映射 languages.json 的 shebangs 字段。都未命中返回 null。
 */
export function detectLanguage(ext: string, text?: string): string | null {
  buildTables();
  const hit = extToLang!.get(ext.toLowerCase());
  if (hit) return hit;
  if (text !== undefined && text.startsWith('#!')) {
    const newline = text.indexOf('\n');
    const firstLine = newline < 0 ? text : text.slice(0, newline);
    const m = SHEBANG_RE.exec(firstLine);
    if (m) return shebangToLang!.get(m[1]!) ?? null;
  }
  return null;
}

let grammarToQueryDirs: Map<string, string[]> | null = null;

/**
 * grammar 名 → 对应查询目录名列表（languages.json 中 `grammar` 字段命中的语言键，字典序）。
 * helix 查询树按 language 名（如 `protobuf` / `markdown.inline` / `jinja` / `nunjucks`）
 * 存放，而 grammar wasm 清单键是 grammar 名（`proto` / `markdown_inline` / `jinja2`）——
 * 远程查询加载在 canonical 目录缺失时按本表回退别名目录名。
 *
 * 同源规则：VSCode 扩展构建期 `apps/vscode/scripts/collect-assets.mjs` 的
 * `deriveQueryDirAliases`（写入 `dist/remote-assets.json` 的 `queryDirAliases`）与本节
 * 派生自同一 `languages.json`（grammar→language 映射）且规则一致。刻意差异：本表
 * 全量收录（含 grammar 小写 === 语言键小写的 canonical 项），由 `core-parse.ts` 查询
 * 加载时滤掉与 canonical 同名目录；`deriveQueryDirAliases` 直接排除 canonical 相同项。
 */
export function queryDirAliasesForGrammar(grammar: string): string[] {
  if (!grammarToQueryDirs) {
    grammarToQueryDirs = new Map();
    for (const [name, entry] of Object.entries(languagesTable as Record<string, LangEntry>)) {
      const key = (entry.grammar ?? name).toLowerCase();
      const list = grammarToQueryDirs.get(key) ?? [];
      list.push(name);
      grammarToQueryDirs.set(key, list);
    }
    for (const list of grammarToQueryDirs.values()) list.sort();
  }
  return grammarToQueryDirs.get(grammar.toLowerCase()) ?? [];
}

/** 语言手动指定候选集（spec §4.2）：canonical 名（grammar 字段优先，缺省键名），
 * 字典序去重——datalist 建议用，非校验用（宽松透传，引擎链自兜底）。 */
export function detectableLanguageNames(): string[] {
  const names = new Set<string>();
  for (const [name, entry] of Object.entries(languagesTable as Record<string, LangEntry>)) {
    names.add(entry.grammar ?? name);
  }
  return [...names].sort();
}
