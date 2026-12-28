// assets.ts — 高亮资产解析（spec H T4）。
//
// 资产三段（RF 5：三者同族绝对 URL，不得混用相对路径）：
// - `grammarsBase`：grammar wasm 目录基址（尾斜杠）——`Language.load(joinPath(entry.base ?? grammarsBase, entry.file))`
//   （packages/vviewer-highlight/src/core-parse.ts:417）
// - `queriesBase`：queries 目录基址（**必带尾斜杠**）——`fetch(`${queriesBase}${lang}/${name}`)`
//   （core-parse.ts:484）
// - `runtimeDir`：含 `web-tree-sitter.wasm` 的目录基址（尾斜杠）——`Parser.init({ locateFile: (f) => joinPath(runtimeDir, f) })`
//   （core-parse.ts:210）
//
// 清单条目可带 `base`（Task 12：GPL 本地目录与在线缓存条目的 wasm 目录前缀；
// worker 侧 `entry.base ?? grammarsBase` 优先条目 base）。本地内置 manifest 无 base → 回落
// `grammarsBase`。
import type { GrammarTable } from '@bhxch/vviewer-highlight';
import { detectLanguage } from '@bhxch/vviewer-highlight/langdetect';
import type { AssetUris } from '../host/protocol';

/** 资产三段（绝对 URL + 尾斜杠） */
export interface AssetBases {
  grammarsBase: string;
  queriesBase: string;
  runtimeDir: string;
}

/**
 * manifest → GrammarTable。
 *
 * 取 `{ file, aliases?, base? }`：`base` 若在场（GPL 本地目录 / 在线缓存条目）原样保留
 * （worker 侧 `entry.base ?? grammarsBase`）；manifest 里的校验字段（abi/sha256——渲染侧
 * 不消费）丢弃。
 */
export function toGrammarTable(manifest: unknown): GrammarTable {
  const table: GrammarTable = {};
  if (!manifest || typeof manifest !== 'object') return table;
  const grammars = (manifest as { grammars?: unknown }).grammars;
  if (!grammars || typeof grammars !== 'object') return table;
  for (const [lang, raw] of Object.entries(grammars as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as { file?: unknown; aliases?: unknown; base?: unknown };
    if (typeof entry.file !== 'string' || entry.file === '') continue;
    const aliases = Array.isArray(entry.aliases)
      ? entry.aliases.filter((a): a is string => typeof a === 'string')
      : undefined;
    const base = typeof entry.base === 'string' && entry.base !== '' ? entry.base : undefined;
    table[lang] = {
      file: entry.file,
      ...(aliases && aliases.length > 0 ? { aliases } : {}),
      ...(base !== undefined ? { base } : {})
    };
  }
  return table;
}

/** 资产三段（自 AssetUris 取——已是 asWebviewUri 绝对 URL） */
export function resolveAssetBases(assets: AssetUris): AssetBases {
  return {
    grammarsBase: assets.grammarsBase,
    queriesBase: assets.queriesBase,
    runtimeDir: assets.runtimeDir
  };
}

/**
 * 语言是否在本地 grammar 清单内（canonical 键或条目别名）。
 *
 * 清单感知门（apps/web 同款语义）：清单外的语言跳过注定失败的 worker 往返 → 落 hljs
 * 兜底（**不静默**——降级原因经可见面呈现）。
 */
export function hasLocalGrammar(table: GrammarTable, lang: string): boolean {
  if (!lang) return false;
  // 大小写归一（评审 minor：web 侧 grammarLayers 已按 BUG-42 归一，vscode 侧此前大小写
  // 敏感 → 两侧判定口径分叉，如 'Python' 在 web 侧命中、扩展侧不命中）
  const key = lang.toLowerCase();
  if (table[key]) return true;
  for (const [name, entry] of Object.entries(table)) {
    if (name.toLowerCase() === key) return true;
    if (entry.aliases?.some((a) => a.toLowerCase() === key)) return true;
  }
  return false;
}

/** 围栏语言扫描的文档字节上限（超过不扫围栏——避免大文档全量解码/扫描拖慢打开） */
export const MAX_FENCE_SCAN_BYTES = 1024 * 1024;

/**
 * VSCode `languageId` → grammar 语言（canonical）次级映射。VSCode 内置语言 id 有一部分
 * 与 tree-sitter manifest 键不同（`shellscript`/`typescriptreact`/`javascriptreact`/
 * `bat`/`makefile`/`objective-c*` 等），直接拿 languageId 发 ensure 必然 `grammar-not-found`。
 */
export const VSCODE_LANGUAGE_ID_GRAMMAR: Readonly<Record<string, string>> = {
  shellscript: 'bash',
  typescriptreact: 'tsx',
  javascriptreact: 'javascript',
  bat: 'batch',
  makefile: 'make',
  'objective-c': 'objc',
  'objective-cpp': 'objc',
  csharp: 'c-sharp',
  fsharp: 'fsharp',
  // 显式保留 matlab/metamath 的 languageId 归属：两者扩展名 `.m`/`.mm` 与 Objective-C
  // 族冲突，扩展名兜底会落到 objc（见 EXTENSION_GRAMMAR_OVERRIDE），languageId 优先不误伤
  matlab: 'matlab',
  metamath: 'metamath'
};

/**
 * 扩展名级语法覆盖：大文件无 languageId 时 `.m`/`.mm` 按 Objective-C/C++ 兜底
 * （冲突的 matlab/metamath 由上方 languageId 显式映射保住）。
 */
const EXTENSION_GRAMMAR_OVERRIDE: Readonly<Record<string, string>> = {
  m: 'objc',
  mm: 'objc'
};

/** 无扩展名/特殊文件名（大小写不敏感）→ grammar 语言 */
const FILE_NAME_GRAMMAR: Readonly<Record<string, string>> = {
  makefile: 'make',
  gnumakefile: 'make',
  dockerfile: 'dockerfile',
  containerfile: 'dockerfile',
  'cmakelists.txt': 'cmake',
  bashrc: 'bash',
  bash_profile: 'bash',
  profile: 'bash',
  zshrc: 'bash',
  zprofile: 'bash',
  zshenv: 'bash'
};

/** 文件名（含路径）→ 语法语言候选：完整文件名/多段后缀 + 末段扩展名交给 detectLanguage。 */
export function grammarLanguageForFileName(
  fileName: string,
  bytes?: Uint8Array
): string | null {
  const base = (fileName.split(/[\\/]/).pop() ?? fileName).trim().toLowerCase();
  if (base === '') return null;
  const strippedDot = base.startsWith('.') ? base.slice(1) : base;
  const special = FILE_NAME_GRAMMAR[base] ?? FILE_NAME_GRAMMAR[strippedDot];
  if (special) return special;
  const extIndex = base.lastIndexOf('.');
  if (extIndex > 0) {
    const overridden = EXTENSION_GRAMMAR_OVERRIDE[base.slice(extIndex + 1)];
    if (overridden) return overridden;
  }
  if (strippedDot !== base) {
    const overridden = EXTENSION_GRAMMAR_OVERRIDE[strippedDot];
    if (overridden) return overridden;
  }
  const candidates: string[] = [base];
  if (strippedDot !== base) candidates.push(strippedDot);
  let dot = base.indexOf('.', 1);
  while (dot !== -1 && dot < base.length - 1) {
    candidates.push(base.slice(dot + 1));
    dot = base.indexOf('.', dot + 1);
  }
  for (const candidate of candidates) {
    const hit = detectLanguage(candidate);
    if (hit) return hit.toLowerCase();
  }
  // 无扩展名脚本可经 shebang 首行兜底（detectLanguage 的 text 分支）
  if (bytes && bytes.byteLength > 0) {
    const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.byteLength, 512)));
    if (head.startsWith('#!')) {
      const hit = detectLanguage('', head);
      if (hit) return hit.toLowerCase();
    }
  }
  return null;
}

/**
 * 文档 → grammar 语言：
 * 1. VSCode languageId 显式异构映射（shellscript→bash / typescriptreact→tsx / objective-cpp→objc…）
 * 2. 文件名扩展名经 `detectLanguage()`（大文件 languageId 缺失也走此路）
 * 3. 回落原始 languageId（未知语言透传，由 ensure 失败走 hljs 可见降级）
 */
export function grammarLanguageForDocument(
  doc: Pick<GrammarCandidateDoc, 'name' | 'languageId' | 'bytes'>
): string | null {
  const languageId = (doc.languageId ?? '').trim().toLowerCase();
  if (languageId === 'plaintext' || languageId === 'plain' || languageId === 'text') return null;
  const mapped = VSCODE_LANGUAGE_ID_GRAMMAR[languageId];
  if (mapped) return mapped;
  const byExtension = grammarLanguageForFileName(doc.name, doc.bytes);
  if (byExtension) return byExtension;
  if (languageId !== '' && languageId !== 'markdown' && languageId !== 'md') return languageId;
  return null;
}

/** 文档候选形态（main.ts 单文件源直传） */
export interface GrammarCandidateDoc {
  name: string;
  languageId?: string;
  bytes: Uint8Array;
}

function looksBinary(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.byteLength, 8192);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

function parseFenceLanguage(rest: string): string {
  let info = rest.trim();
  if (info === '') return '';
  if (info.startsWith('{') && info.endsWith('}')) info = info.slice(1, -1).trim();
  const first = info.split(/\s+/)[0] ?? '';
  const lang = first.replace(/^\./, '').replace(/[},]+$/, '').trim().toLowerCase();
  return VSCODE_LANGUAGE_ID_GRAMMAR[lang] ?? lang;
}

function scanFenceLanguages(text: string): string[] {
  const out: string[] = [];
  let open: { char: string; len: number } | null = null;
  for (const line of text.split('\n')) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    const marker = match[1]!;
    const rest = match[2] ?? '';
    if (open) {
      if (marker[0] === open.char && marker.length >= open.len && rest.trim() === '') {
        open = null;
      }
      continue;
    }
    open = { char: marker[0]!, len: marker.length };
    const lang = parseFenceLanguage(rest);
    if (lang !== '') out.push(lang);
  }
  return out;
}

/**
 * 收集当前文档可能需要 grammar 的语言候选（去重、保序、跳过本地已有语言）。
 *
 * - markdown：扫描 fenced code block 的 info 语言（` ```python ` / ` ```{.python} ` 形态）；
 *   二进制或超过 `MAX_FENCE_SCAN_BYTES` 的大文档不扫
 * - 其它代码/文本文件：扩展名经 `detectLanguage()` 得 grammar 语言，VSCode 异构
 *   languageId 经映射表归一；大文件 languageId 缺失时仍按文件名扩展名兜底
 * - plaintext / 二进制不收集；未知语言回落原始 languageId 透传
 */
export function collectGrammarCandidates(
  doc: GrammarCandidateDoc,
  table: GrammarTable
): string[] {
  const bytes = doc.bytes;
  if (!bytes || bytes.byteLength === 0) return [];
  if (looksBinary(bytes)) return [];
  const languageId = (doc.languageId ?? '').trim().toLowerCase();
  if (languageId === 'plaintext' || languageId === 'plain') return [];
  const out: string[] = [];
  const add = (raw: string): void => {
    const lang = raw.trim().toLowerCase();
    if (lang === '' || lang === 'plaintext' || lang === 'plain' || lang === 'text') return;
    if (hasLocalGrammar(table, lang)) return;
    if (out.includes(lang)) return;
    out.push(lang);
  };
  const detectedByExt = grammarLanguageForFileName(doc.name, bytes);
  const isMarkdownDoc =
    languageId === 'markdown' ||
    languageId === 'md' ||
    (languageId === '' && detectedByExt === 'markdown');
  if (isMarkdownDoc) {
    if (bytes.byteLength > MAX_FENCE_SCAN_BYTES) return [];
    const text = new TextDecoder().decode(bytes);
    for (const lang of scanFenceLanguages(text)) add(lang);
    return out;
  }
  const resolved = grammarLanguageForDocument({
    name: doc.name,
    languageId,
    bytes
  });
  if (resolved) add(resolved);
  return out;
}
