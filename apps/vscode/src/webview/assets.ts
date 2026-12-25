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

/** 文档候选形态（main.ts 单文件源直传） */
export interface GrammarCandidateDoc {
  name?: string;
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
  return first.replace(/^\./, '').replace(/[},]+$/, '').trim().toLowerCase();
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
 * - 其它代码类 languageId：直接候选该语言；plaintext / 未知不收集
 */
export function collectGrammarCandidates(
  doc: GrammarCandidateDoc,
  table: GrammarTable
): string[] {
  const bytes = doc.bytes;
  if (!bytes || bytes.byteLength === 0) return [];
  if (looksBinary(bytes)) return [];
  const languageId = (doc.languageId ?? '').trim().toLowerCase();
  if (languageId === '') return [];
  if (languageId === 'plaintext' || languageId === 'plain') return [];
  const out: string[] = [];
  const add = (raw: string): void => {
    const lang = raw.trim().toLowerCase();
    if (lang === '' || lang === 'plaintext' || lang === 'plain' || lang === 'text') return;
    if (hasLocalGrammar(table, lang)) return;
    if (out.includes(lang)) return;
    out.push(lang);
  };
  if (languageId === 'markdown' || languageId === 'md') {
    if (bytes.byteLength > MAX_FENCE_SCAN_BYTES) return [];
    const text = new TextDecoder().decode(bytes);
    for (const lang of scanFenceLanguages(text)) add(lang);
    return out;
  }
  add(languageId);
  return out;
}
