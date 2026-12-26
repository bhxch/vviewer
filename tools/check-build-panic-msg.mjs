#!/usr/bin/env node
// tools/check-build-panic-msg.mjs — server/grammar-lib/build.rs 的 panic 文案文本门禁（PKG-02）。
//
// 背景（spec F「构建源头化」+ spec 2026-12-24 §5.6）：grammar 编译入口位于
// server/grammar-lib/build.rs（原 core 的 grammar 编译已迁出）。该脚本编译期读取三类输入：
//   ① `tools/grammar-builder/grammar-policy.json`（**入库**许可策略单一事实源，
//      spec §5.1——缺失仅属仓库损坏，文案只需指明文件名）；
//   ② `server/grammars-core-manifest.json`（gen-licenses 产物，**不入库**）——缺失
//      文案必须把用户引回 `pnpm gen:sources` / `gen-sources.mjs --refresh` 与
//      `gen-licenses.mjs`，否则首次构建只看到「文件缺失」而无从生成；
//   ③ `packages/vviewer-highlight/assets/queries/`（gen-sources 产物，**不入库**）。
//
// 为什么用文本门禁而不是 Rust 单测：build.rs 是**构建脚本**，panic 发生在编译期
// （crate 根本编译不出来）→ `#[should_panic]` 无法覆盖。故把契约前置成本地/CI
// 秒级可跑的文本门禁——形态照 tools/check-workflow-schema/check-workflow-schema.mjs
// （纯文本解析、零依赖）。
//
// 规则：
//   R1（PANIC_COUNT） `server/grammar-lib/build.rs` 恰 3 处 `panic!`（policy 缺失 +
//      core manifest 缺失 + queries 目录缺失）。多一处 → 新增 panic 未归类（漏检）；
//      少一处 → 某处 panic 被改成 expect/unwrap 而逃出门禁。
//   R2（PANIC_RULE）三处 panic 必须各归其位（policy / manifest / queries 各恰一处）：
//      按文案字面量中的缺失面指针识别，未识别或重复即违规。
//   R3（PANIC_MARKERS）manifest 与 queries 两处 panic 的**文案字面量**（不是注释、
//      不是邻近代码）同时含 `pnpm gen:sources`、`gen-sources.mjs --refresh` 双指针与
//      「不入库」语义词。
//   R4（PANIC_MARKERS）policy panic 的文案字面量含 `grammar-policy.json` 指针
//      （tracked 策略文件，不适用 gen 指针）。
//
// 为什么只在**字符串字面量**里找指针：指针若写在 panic 内的注释里，编译期错误输出
// 里根本没有它 → 门禁却放行，等于没拦。故先做 Rust 源码切分（code / string /
// comment 三类区间），只在字面量内容上判定；同一原因下注释里的 `panic!` 与字符串里
// 的 `panic!` 都**不计入** panic 计数。
//
// 用法：node tools/check-build-panic-msg.mjs
// 退出码：0 = 全过；1 = 有违规（逐条打印规则 + 位置 + 修法提示）。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..');

/** 受检文件（仓库相对路径）。 */
export const TARGET_REL = 'server/grammar-lib/build.rs';

/** 期望的 panic 处数（policy + core manifest + queries 三类缺失面各一处）。 */
export const EXPECTED_PANIC_COUNT = 3;

/**
 * manifest / queries 两处生成物 panic 文案必含的标记（needle 是**字面量内**的
 * 字面串，不是正则）。desc 只用于违规提示文案。
 */
export const REQUIRED_MARKERS = [
  { id: 'GEN_CMD', needle: 'pnpm gen:sources', desc: '（gen:sources 生成入口指针）' },
  { id: 'REFRESH_CMD', needle: 'gen-sources.mjs --refresh', desc: '（gen-sources 刷新参数指针）' },
  { id: 'NOT_COMMITTED', needle: '不入库', desc: '（「生成物不入版本库」语义词）' },
];

/** tracked 策略文件 panic 的必含指针（policy 非 gen 产物，不适用 REQUIRED_MARKERS）。 */
export const POLICY_MARKERS = [
  { id: 'POLICY_POINTER', needle: 'grammar-policy.json', desc: '（许可策略单一事实源文件名指针）' },
];

/**
 * 三处 panic 的归类规则：matcher 为文案字面量内用于识别缺失面的子串。
 * 顺序即仓内 build.rs 的 panic 出现顺序（policy → manifest → queries）。
 */
export const PANIC_RULES = [
  {
    id: 'POLICY',
    matcher: 'grammar-policy',
    label: 'grammar-policy.json 缺失或不可读',
    markers: POLICY_MARKERS,
  },
  {
    id: 'MANIFEST',
    matcher: 'grammars-core-manifest.json',
    label: 'grammars-core-manifest.json 缺失',
    markers: REQUIRED_MARKERS,
  },
  {
    id: 'QUERIES',
    matcher: 'queries 资产目录',
    label: 'queries 资产目录缺失',
    markers: REQUIRED_MARKERS,
  },
];

/** 违规规则 id。 */
export const RULE_IDS = {
  PANIC_COUNT: 'PANIC_COUNT',
  PANIC_RULE: 'PANIC_RULE',
  PANIC_MARKERS: 'PANIC_MARKERS',
};

// ---------------------------------------------------------------- Rust 源码切分

/** 原始字符串起始：r"..." / r#"..."#（哈希数任意）。 */
const RAW_STRING_RE = /r(#*)"/y;
/** 字符字面量：'x' / '\n' / '\''（生命周期 'a 不匹配——无收尾引号）。 */
const CHAR_LITERAL_RE = /'(\\.|[^\\'])'/y;

/**
 * 解 Rust 字符串转义（只处理文案判定需要的常见形态；未知转义保留原字符）。
 * @param {string} s 字符串字面量**内**的原文
 * @returns {string} 解转义后的文本
 */
function unescapeRust(s) {
  return s.replace(/\\(u\{[0-9a-fA-F]+\}|.)/g, (_, g) => {
    if (g.startsWith('u{')) return String.fromCodePoint(parseInt(g.slice(2, -1), 16));
    switch (g) {
      case 'n': return '\n';
      case 't': return '\t';
      case 'r': return '\r';
      case '0': return '\0';
      case '\\': return '\\';
      case '"': return '"';
      case "'": return "'";
      default: return g;
    }
  });
}

/**
 * 把 Rust 源码切成 code / string / comment 三类区间。
 *
 * 为什么需要：panic 计数与文案判定都必须在「**代码**」与「**字面量**」上分别成立，
 * 朴素正则分不清「注释里提到 panic!」「字符串里写着 panic!」——前者不是一处 panic，
 * 后者更不是；而「panic 里的注释写着指针」又是必须被拦的（编译期输出里没有它）。
 *
 * @param {string} src Rust 源码文本
 * @returns {{ type: 'code'|'string'|'comment', start: number, end: number, content?: string }[]}
 *   区间按源码顺序排列、不重叠；string 区间的 content 是**解转义后的字面量内容**
 *   （raw 字符串为原文），comment 区间的 content 是注释原文。
 */
export function lexRust(src) {
  const segs = [];
  let i = 0;
  let codeStart = 0;
  const flushCode = (end) => {
    if (end > codeStart) segs.push({ type: 'code', start: codeStart, end });
  };
  while (i < src.length) {
    const two = src.slice(i, i + 2);
    // 行注释
    if (two === '//') {
      flushCode(i);
      const nl = src.indexOf('\n', i);
      const end = nl === -1 ? src.length : nl;
      segs.push({ type: 'comment', start: i, end, content: src.slice(i, end) });
      i = end;
      codeStart = i;
      continue;
    }
    // 块注释（Rust 允许嵌套）
    if (two === '/*') {
      flushCode(i);
      let depth = 0;
      let j = i;
      while (j < src.length) {
        if (src[j] === '/' && src[j + 1] === '*') { depth++; j += 2; continue; }
        if (src[j] === '*' && src[j + 1] === '/') {
          depth--;
          j += 2;
          if (depth === 0) break;
          continue;
        }
        j++;
      }
      segs.push({ type: 'comment', start: i, end: j, content: src.slice(i, j) });
      i = j;
      codeStart = i;
      continue;
    }
    // 原始字符串 r"..." / r#"..."#
    RAW_STRING_RE.lastIndex = i;
    const raw = RAW_STRING_RE.exec(src);
    if (raw) {
      flushCode(i);
      const close = '"' + raw[1];
      const bodyStart = i + raw[0].length;
      const closeAt = src.indexOf(close, bodyStart);
      const end = closeAt === -1 ? src.length : closeAt + close.length;
      const content = closeAt === -1 ? src.slice(bodyStart) : src.slice(bodyStart, closeAt);
      segs.push({ type: 'string', start: i, end, content });
      i = end;
      codeStart = i;
      continue;
    }
    // 字符字面量 'x'
    CHAR_LITERAL_RE.lastIndex = i;
    const chr = CHAR_LITERAL_RE.exec(src);
    if (chr) {
      flushCode(i);
      const end = i + chr[0].length;
      segs.push({ type: 'string', start: i, end, content: unescapeRust(chr[0].slice(1, -1)) });
      i = end;
      codeStart = i;
      continue;
    }
    // 普通字符串 "..."
    if (src[i] === '"') {
      flushCode(i);
      let j = i + 1;
      let terminated = false;
      while (j < src.length) {
        const c = src[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '"') { j++; terminated = true; break; }
        if (c === '\n') break; // Rust 字符串不可跨行：未闭合即止
        j++;
      }
      const rawText = src.slice(i, j);
      segs.push({
        type: 'string',
        start: i,
        end: j,
        content: terminated ? unescapeRust(rawText.slice(1, -1)) : rawText,
      });
      i = j;
      codeStart = i;
      continue;
    }
    i++;
  }
  flushCode(src.length);
  return segs;
}

/**
 * 把字符串/注释区间替换成空格（保留换行与长度）→ 得到「只在代码里找」的安全文本。
 * @param {string} src
 * @param {{type: string, start: number, end: number}[]} segs lexRust 的结果
 * @returns {string} 与 src 等长、同换行的掩码文本
 */
export function maskNonCode(src, segs) {
  const out = src.split('');
  for (const s of segs) {
    if (s.type === 'code') continue;
    for (let k = s.start; k < s.end; k++) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  }
  return out.join('');
}

/** 行号换算（offset → 1-based 行号）。 */
function lineOf(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** 预计算每行起始 offset。 */
function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

/** 在掩码文本里找与 openIdx 处 '(' 配对的 ')'（字符串/注释已被掩码 → 括号计数只算代码）。 */
function matchParens(masked, openIdx) {
  let depth = 0;
  for (let k = openIdx; k < masked.length; k++) {
    const c = masked[k];
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return { start: openIdx + 1, end: k };
    }
  }
  return null;
}

/**
 * 收集源码里的 panic 调用（**代码区**的 `panic!` 宏调用，注释/字符串里的不算）。
 * @param {string} text Rust 源码文本
 * @returns {{ index: number, line: number, endLine: number, message: string }[]}
 *   message = 该次调用**参数区内的全部字符串字面量内容**按出现顺序拼接
 *   （即编译期真正展示给用户的文案；format 占位与实参不进 message）。
 */
export function collectPanics(text) {
  const segs = lexRust(text);
  const masked = maskNonCode(text, segs);
  const starts = lineStarts(text);
  const out = [];
  const re = /\bpanic\s*!/g;
  let m;
  while ((m = re.exec(masked)) !== null) {
    let k = m.index + m[0].length;
    while (k < masked.length && /\s/.test(masked[k])) k++;
    if (masked[k] !== '(') continue;
    const args = matchParens(masked, k);
    if (!args) continue;
    const message = segs
      .filter((s) => s.type === 'string' && s.start >= args.start && s.end <= args.end)
      .map((s) => s.content ?? '')
      .join('');
    out.push({
      index: m.index,
      line: lineOf(starts, m.index),
      endLine: lineOf(starts, args.end),
      message,
    });
  }
  return out;
}

// ---------------------------------------------------------------- 规则判定

/**
 * 对一段 Rust 源码跑本门禁的规则判定（纯函数面，供单测直测）。
 * @param {string} text Rust 源码文本
 * @returns {{ ruleId: string, line: number, endLine: number, message: string, fix: string }[]} 违规条目
 */
export function checkPanicText(text) {
  const findings = [];
  const panics = collectPanics(text);
  if (panics.length !== EXPECTED_PANIC_COUNT) {
    const where = panics.length ? `（行 ${panics.map((p) => p.line).join(', ')}）` : '';
    findings.push({
      ruleId: RULE_IDS.PANIC_COUNT,
      line: panics.length ? panics[0].line : 0,
      endLine: 0,
      message: `panic! 出现 ${panics.length} 处${where}，期望恰 ${EXPECTED_PANIC_COUNT} 处`,
      fix:
        `build.rs 的 panic 面固定为三处：grammar-policy.json 缺失/不可读（tracked 策略单源）、` +
        `grammars-core-manifest.json 缺失（gen-licenses 产物）与 queries 资产目录缺失（gen-sources 产物）。` +
        `新增 panic 必须归类并带对应指针，否则把计数改成 ${panics.length + 1} 并同步本门禁期望值。`,
    });
  }
  const matchedCount = new Map(PANIC_RULES.map((r) => [r.id, 0]));
  for (const p of panics) {
    const rule = PANIC_RULES.find((r) => p.message.includes(r.matcher));
    if (!rule) {
      findings.push({
        ruleId: RULE_IDS.PANIC_RULE,
        line: p.line,
        endLine: p.endLine,
        message: `panic 文案无法归类到三处既定缺失面（policy / manifest / queries）`,
        fix:
          `三处 panic 的文案字面量须分别含缺失面指针：grammar-policy.json、` +
          `grammars-core-manifest.json、queries 资产目录；新增缺失面应同步扩展 PANIC_RULES 与计数。`,
      });
      continue;
    }
    matchedCount.set(rule.id, (matchedCount.get(rule.id) ?? 0) + 1);
    for (const marker of rule.markers) {
      if (p.message.includes(marker.needle)) continue;
      findings.push({
        ruleId: RULE_IDS.PANIC_MARKERS,
        line: p.line,
        endLine: p.endLine,
        message: `${rule.label} panic 文案缺「${marker.needle}」${marker.desc}`,
        fix:
          `把「${marker.needle}」写进 panic 的**字符串字面量**里（写在注释里无效——编译期错误输出不含注释）。` +
          (rule.id === 'POLICY'
            ? `策略文件 panic 只需指明 grammar-policy.json（tracked 单源，不适用 gen 指针）。`
            : `缺失面 panic 文案须同时给 pnpm gen:sources 与 node tools/grammar-builder/gen-sources.mjs --refresh 双指针并带「不入库」语义词。`),
      });
    }
  }
  for (const rule of PANIC_RULES) {
    const count = matchedCount.get(rule.id) ?? 0;
    if (count === 1) continue;
    findings.push({
      ruleId: RULE_IDS.PANIC_RULE,
      line: 0,
      endLine: 0,
      message: `${rule.label} panic 出现 ${count} 处，期望恰 1 处`,
      fix:
        `三处 panic 必须分别对应 policy（grammar-policy.json 缺失）、manifest（grammars-core-manifest.json 缺失）、` +
        `queries（queries 资产目录缺失），各恰一处。`,
    });
  }
  return findings;
}

/**
 * 主入口：对仓内真实 build.rs 跑门禁。
 * @returns {{ ruleId: string, line: number, endLine: number, message: string, fix: string }[]} 全部违规
 */
export function run() {
  const abs = path.join(REPO_ROOT, TARGET_REL);
  return checkPanicText(fs.readFileSync(abs, 'utf8'));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const findings = run();
  if (findings.length === 0) {
    console.log(
      `[check-build-panic-msg] ${TARGET_REL} 过门禁（${EXPECTED_PANIC_COUNT} 处 panic：` +
        `${PANIC_RULES.map((r) => r.label).join(' / ')}；` +
        `policy 含 grammar-policy.json 指针，manifest/queries 含 ` +
        `${REQUIRED_MARKERS.map((m) => m.needle).join(' + ')}）`,
    );
    process.exit(0);
  }
  for (const f of findings) {
    const loc = f.line > 0 ? `${TARGET_REL}:${f.line}` : TARGET_REL;
    console.error(`[check-build-panic-msg] ${loc} [${f.ruleId}] ${f.message}`);
    console.error(`  ${f.fix}`);
  }
  console.error(`[check-build-panic-msg] ${findings.length} 条违规（退出码 1）`);
  process.exit(1);
}
