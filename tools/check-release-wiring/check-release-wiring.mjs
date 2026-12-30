// check-release-wiring.mjs — 发布链接线门禁（评审 critical ① + important ④）。
//
// 背景（两条同源缺陷）：
// ① 随 npm 发布的 @bhxch/vviewer-markdown 把默认 grammar base 钉死在占位版本
//    `0.0.0-FIRST-TAG`——npm 版本不可变，该版本永不存在 → 6 层 manifest 全 404 →
//    引擎初始化异常被 catch 吞掉 → 外部消费者静默降级 hljs；且**全仓无任何 CI/release
//    门禁校准该版本号**（首发 tag 定稿也需改源码，漏改即永久失效）。
// ② VV_GRAMMAR_PACK_COUNT 在任何 workflow 里都没被注入（恒为缺省 '1'）→ 生产构建的
//    unpkg/cn 两档恒只展开 p1 一个子包（静默丢掉 5/6 语言，缺层仅 console.warn）；
//    且 apps/web 的 npm scope 写死 @bhxch，与发布变量 vars.NPM_SCOPE 不连通。
//
// 本门禁把「三处口径」锁成一条链：
//   ① .github/workflows/release.yml 的 workflow 级 VV_NPM_PACKAGE_COUNT（子包数真相源）
//   ② packages/vviewer-markdown 的 GRAMMAR_PACK_COUNT / GRAMMAR_PACK_SCOPE（包内默认）
//   ③ apps/web 的 VV_NPM_SCOPE / VV_GRAMMAR_PACK_COUNT 注入（release + pages 两个构建面）
// 任一漂移即红（退出码 1）。纯文本解析（不引 yaml 依赖）——只认本仓既定的
// `KEY: 'value'` / `KEY=value` 两种写法，命中不了即报「未接线」而非静默通过。
//
// 用法：node tools/check-release-wiring/check-release-wiring.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..');

/** 受检文件（相对仓库根）——单一清单，改动即改这里。 */
export const CHECKED_FILES = {
  ci: '.github/workflows/ci.yml',
  release: '.github/workflows/release.yml',
  pages: '.github/workflows/pages-deploy.yml',
  vscodeBuild: '.github/workflows/vscode-build.yml',
  grammar: '.github/workflows/grammar.yml',
  markdownDefault: 'packages/vviewer-markdown/src/highlightDefault.ts',
  webProfiles: 'apps/web/src/lib/cdnProfiles.ts'
};

/**
 * 读 workflow 级 `KEY: 'value'` 形式的 env 值（引号可有可无）。
 * @param {string} text workflow 文本
 * @param {string} key env 名
 * @returns {string | null} 值（未命中 null）
 */
export function readWorkflowEnvValue(text, key) {
  const re = new RegExp(`^\\s*${key}:\\s*['"]?([^'"\n#]+?)['"]?\\s*$`, 'm');
  const m = re.exec(text);
  return m ? m[1].trim() : null;
}

/**
 * 读 `echo "KEY=VALUE" >> "$GITHUB_ENV"` 形式的注入（注入面存在性）。
 * @param {string} text workflow 文本
 * @param {string} key env 名
 * @returns {boolean} 是否存在该注入
 */
export function hasEnvInjection(text, key) {
  return new RegExp(`echo\\s+"${key}=`, 'm').test(text);
}

/**
 * 读 `vars.KEY || 'fallback'` 形态的缺省字面量（发布变量回落值）。
 * @param {string} text workflow 文本
 * @param {string} key 仓库变量名
 * @returns {string | null} 回落字面量（未命中 null）
 */
export function readScopeFallback(text, key = 'NPM_SCOPE') {
  const m = new RegExp(`vars\\.${key}\\s*\\|\\|\\s*'([^']+)'`).exec(text);
  return m ? m[1] : null;
}

/**
 * 读 TS 源码里的 `export const NAME = <数字>`（包内层数常量）。
 * @param {string} text 源码文本
 * @param {string} name 常量名
 * @returns {number | null} 数值（未命中 null）
 */
export function readNumericConst(text, name) {
  const m = new RegExp(`export const ${name}\\s*=\\s*(\\d+)`).exec(text);
  return m ? Number(m[1]) : null;
}

/**
 * 读 TS 源码里的字符串常量（取声明体内**最后一个**字符串字面量——声明体可含类型
 * 标注里的字面量名，如 `env?: { VV_NPM_SCOPE?: string }`，取末位才是缺省值）。
 * @param {string} text 源码文本
 * @param {string} name 常量名
 * @returns {string | null} 字面量（未命中 null）
 */
export function readStringConst(text, name) {
  const decl = new RegExp(`export const ${name}\\s*=([\\s\\S]{0,400}?);`).exec(text);
  if (!decl) return null;
  const literals = [...decl[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
  return literals.length > 0 ? literals[literals.length - 1] : null;
}

/**
 * 剥注释（行注释 + 块注释）——占位版本扫描只看代码面：注释里的历史版本号是**说明**
 * （如「此前钉死 0.0.0-FIRST-TAG」），不是生效值，误判即门禁噪声。
 * @param {string} text 源码文本
 * @returns {string} 去注释后的文本
 */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/**
 * 占位版本段检测：npm 版本不可变，占位版本号永不存在于线上 → 层全 404 静默降级。
 * @param {string} text 源码文本（注释已由 stripComments 剥离）
 * @returns {string[]} 命中的占位标记
 */
export function findPlaceholderVersions(text) {
  const hits = [];
  const patterns = [
    /FIRST-TAG/g,
    /0\.0\.0-[A-Za-z-]+/g,
    /@latest\b/g
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) hits.push(m[0]);
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Task 17：online/offline 发布编排静态接线（vsix reusable / Release 资产 / Pages）
// ---------------------------------------------------------------------------

/**
 * 取 jobs.<job> 的块文本（2 空格 job 边界；不含注释/空行截断）。
 * @param {string} text workflow 文本
 * @param {string} job job 名
 * @returns {string | null} 块文本（未命中 null）
 */
export function findJobBlock(text, job) {
  const lines = text.split('\n');
  const escaped = job.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRe = new RegExp(`^  ${escaped}:\\s*$`);
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (startRe.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  const block = [lines[start]];
  for (let j = start + 1; j < lines.length; j += 1) {
    const line = lines[j];
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(line) || /^[^ \t#]/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

/**
 * 读 job 的 `needs:`（inline 数组或单值；本仓 workflow 均用 inline 形态）。
 * @param {string} text workflow 文本
 * @param {string} job job 名
 * @returns {string[] | null} needs 列表（无 job/无 needs → null）
 */
export function findJobNeeds(text, job) {
  const block = findJobBlock(text, job);
  if (block === null) return null;
  const m = /^\s{4}needs:\s*(.+)$/m.exec(block);
  if (!m) return null;
  const raw = m[1].trim();
  if (raw.startsWith('[')) {
    return raw
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
  }
  return [raw.replace(/^['"]|['"]$/g, '')];
}

/**
 * 读 `on.workflow_call.inputs` 的键集。
 * @param {string} text workflow 文本
 * @returns {string[]} input 名列表
 */
export function readWorkflowCallInputs(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*)workflow_call:\s*$/.exec(lines[i]);
    if (!m) continue;
    const base = m[1].length;
    let inputsIndent = -1;
    const out = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j];
      if (line.trim() === '' || line.trim().startsWith('#')) continue;
      const ind = line.length - line.trimStart().length;
      if (ind <= base) break;
      if (inputsIndent < 0) {
        if (/^\s*inputs:\s*$/.test(line) && ind === base + 2) inputsIndent = ind + 2;
        continue;
      }
      if (ind < inputsIndent) break;
      if (ind === inputsIndent) {
        const km = /^\s*([A-Za-z0-9_]+):/.exec(line);
        if (km) out.push(km[1]);
      }
    }
    return out;
  }
  return [];
}

/**
 * 取包含字符偏移 idx 的 shell 命令文本：按行向前/向后并入以 `\` 结尾的续行
 * （YAML `run: |` 块内多条命令按行分隔，故不跨到非续行）。
 * @param {string} text 文本
 * @param {number} idx 字符偏移
 * @returns {{ start: number, end: number, text: string }} 命令片段
 */
function shellCommandAt(text, idx) {
  let start = text.lastIndexOf('\n', idx - 1) + 1;
  while (start > 0) {
    const prevStart = text.lastIndexOf('\n', start - 2) + 1;
    if (!/\\\s*$/.test(text.slice(prevStart, start - 1))) break;
    start = prevStart;
  }
  const lineEnd = (from) => {
    const nl = text.indexOf('\n', from);
    return nl < 0 ? text.length : nl;
  };
  let end = lineEnd(idx);
  while (end < text.length) {
    const lineStart = text.lastIndexOf('\n', end - 1) + 1;
    if (!/\\\s*$/.test(text.slice(lineStart, end))) break;
    end = lineEnd(end + 1);
  }
  return { start, end, text: text.slice(start, end) };
}

/**
 * 产物内许可检查步接线断言：同一 shell 命令内须以 `check-notices.mjs` 为入口，
 * 携带 `--check-bundle <dir> --expect <expect>`，可附带 `--rust-metadata <path>`
 * （须在同一命令内出现）。纯文本匹配（含 `\` 续行与换行）。
 * @param {string} text 待检文本（job 块或 workflow 全文）
 * @param {string} dir bundle 目录
 * @param {'js'|'rust'} expectKind --expect 取值
 * @param {string[]} [metadataPaths] 须随该调用传入的 --rust-metadata 路径
 * @returns {boolean} 是否满足
 */
export function hasBundleCheck(text, dir, expectKind, metadataPaths = []) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const marker = new RegExp(
    `--check-bundle\\s+${esc(dir)}\\s+--expect\\s+${esc(expectKind)}(?=[\\s\\\\]|$)`
  ).exec(text);
  if (!marker) return false;
  const command = shellCommandAt(text, marker.index);
  if (!command.text.slice(0, marker.index - command.start).includes('check-notices.mjs')) {
    return false;
  }
  return metadataPaths.every((p) =>
    new RegExp(`--rust-metadata\\s+${esc(p)}(?=[\\s\\\\]|$)`).test(command.text)
  );
}

/**
 * 顺序断言：afterNeedle 须出现在 beforeNeedle 之后；任一锚点缺失也记为问题
 * （不再静默跳过）。
 * @param {string[]} problems 问题清单（原地追加）
 * @param {string} jobLabel job 标签（报错前缀）
 * @param {string} text 待检 job 块文本
 * @param {string} beforeNeedle 前置锚点（生成/合并步命令）
 * @param {string} afterNeedle 后置锚点（检查步）
 * @param {string} orderMessage afterNeedle 早于 beforeNeedle 时的报错文案
 */
function assertOrderedAfter(problems, jobLabel, text, beforeNeedle, afterNeedle, orderMessage) {
  const beforeIdx = text.indexOf(beforeNeedle);
  const afterIdx = text.indexOf(afterNeedle);
  if (beforeIdx < 0 || afterIdx < 0) {
    const missing = [];
    if (beforeIdx < 0) missing.push(beforeNeedle);
    if (afterIdx < 0) missing.push(afterNeedle);
    problems.push(`${jobLabel} 顺序断言缺锚点：${missing.join(' / ')}`);
    return;
  }
  if (afterIdx < beforeIdx) problems.push(orderMessage);
}

/** rust-licenses job 检查步共用的 metadata 路径清单（server + desktop 闭包）。 */
const RUST_LICENSES_METADATA_PATHS = [
  'rust-license-work/server-metadata.json',
  'rust-license-work/desktop-metadata.json'
];

/**
 * ci.yml / release.yml 的 rust-licenses job 共用断言：cargo metadata --locked、
 * license-bundle --rust-only、产物内许可检查步（含 metadata）与检查步顺序。
 * @param {string[]} problems 问题清单（原地追加）
 * @param {string} job rust-licenses job 块文本
 * @param {string} workflowName workflow 文件名（ci.yml / release.yml）
 * @param {[string, string][]} [extraNeedles] 额外须含的 [文本, 标签] 对
 */
function collectRustLicensesProblems(problems, job, workflowName, extraNeedles = []) {
  const prefix = `${workflowName} rust-licenses job`;
  for (const [needle, label] of [
    [
      'cargo metadata --manifest-path server/Cargo.toml --format-version 1 --locked',
      'server workspace cargo metadata --locked'
    ],
    [
      'cargo metadata --manifest-path apps/desktop/src-tauri/Cargo.toml --format-version 1 --locked',
      'desktop 壳 cargo metadata --locked'
    ],
    ['license-bundle.mjs', 'license-bundle.mjs 调用'],
    ['--rust-only', '--rust-only 标记'],
    ...extraNeedles
  ]) {
    if (!job.includes(needle)) {
      problems.push(`${prefix} 缺 ${label}`);
    }
  }
  if (!hasBundleCheck(job, 'rust-licenses', 'rust', RUST_LICENSES_METADATA_PATHS)) {
    problems.push(
      `${prefix} 缺 check-notices.mjs --check-bundle rust-licenses --expect rust（--rust-metadata 须覆盖 server+desktop metadata）`
    );
  }
  assertOrderedAfter(
    problems,
    prefix,
    job,
    'license-bundle.mjs',
    '--check-bundle',
    `${prefix} 的 --check-bundle 须在 license-bundle.mjs 之后`
  );
}

/** ci.yml 的静态接线检查（纯函数：web job --check-bundle + PR rust-licenses job） */
export function collectCiProblems(text) {
  const problems = [];
  if (text === undefined || text === null) return ['缺 ci.yml（PR 阶段产物内许可检查）'];
  const webJob = findJobBlock(text, 'web');
  if (!webJob) {
    problems.push('ci.yml 缺 web job');
  } else if (!hasBundleCheck(webJob, 'apps/web/build/licenses', 'js')) {
    problems.push(
      'ci.yml web job 缺 check-notices.mjs --check-bundle apps/web/build/licenses --expect js（产物内许可覆盖/版权行硬检查）'
    );
  }
  const rustLicensesJob = findJobBlock(text, 'rust-licenses');
  if (!rustLicensesJob) {
    problems.push('ci.yml 缺 rust-licenses job（PR 阶段 Rust 闭包许可覆盖）');
  } else {
    collectRustLicensesProblems(problems, rustLicensesJob, 'ci.yml', [
      ['server/Cargo.lock', 'cargo registry 缓存键含 server/Cargo.lock'],
      ['apps/desktop/src-tauri/Cargo.lock', 'cargo registry 缓存键含 apps/desktop/src-tauri/Cargo.lock']
    ]);
  }
  // e2e-prep-server：compute 生效语言集须由 grammar-lib 自身注册真值导出（Task 12 ⑤）
  const e2ePrepServerJob = findJobBlock(text, 'e2e-prep-server');
  if (!e2ePrepServerJob) {
    problems.push('ci.yml 缺 e2e-prep-server job（compute 生效语言集须由 grammar-lib 真值导出）');
  } else {
    for (const [needle, label] of [
      [
        'effective-languages',
        'effective-languages（grammar-lib 注册真值 helper 构建/运行）'
      ],
      [
        '--effective-langs',
        '--effective-langs（gen-e2e-compute-langs.mjs 以 grammar-lib 真值为输入）'
      ]
    ]) {
      if (!e2ePrepServerJob.includes(needle)) {
        problems.push(`ci.yml e2e-prep-server job 缺 ${label}`);
      }
    }
  }
  return problems;
}

/** vscode-build.yml 的静态接线检查（纯函数） */
export function collectVscodeBuildProblems(text) {
  const problems = [];
  if (text === undefined || text === null) return ['缺 vscode-build.yml（vsix reusable workflow）'];
  if (!/^\s*workflow_call:\s*$/m.test(text)) {
    problems.push('vscode-build.yml 缺 workflow_call 触发器（reusable workflow）');
  }
  const inputs = readWorkflowCallInputs(text);
  for (const name of [
    'variant',
    'version',
    'cdn_bases',
    'cdn_packages',
    'cdn_version'
  ]) {
    if (!inputs.includes(name)) problems.push(`vscode-build.yml 缺 inputs.${name}`);
  }
  for (const envKey of ['VV_VSCODE_VARIANT', 'VV_VSCODE_VERSION', 'VV_VSCODE_CDN_VERSION', 'VV_VSCODE_CDN_BASES']) {
    if (!text.includes(envKey)) problems.push(`vscode-build.yml 未注入 ${envKey}`);
  }
  if (!text.includes('pnpm --filter @bhxch/vviewer-vscode build')) {
    problems.push('vscode-build.yml 未复用既有扩展构建命令（pnpm --filter @bhxch/vviewer-vscode build）');
  }
  if (!text.includes('apps/vscode/scripts/check-size.mjs')) {
    problems.push('vscode-build.yml 缺 check-size.mjs 体积门复检（online 50MiB / offline 500MiB）');
  }
  if (!/name:\s*vsix-\$\{\{\s*inputs\.variant\s*\}\}/.test(text)) {
    problems.push('vscode-build.yml 未上传 artifact vsix-${{ inputs.variant }}');
  }
  if (!/gen-sources\.mjs|gen:sources/.test(text)) {
    problems.push('vscode-build.yml online 准备缺 gen-sources（不编译 lite wasm）');
  }
  if (!/languages:\s*all/.test(text)) {
    problems.push('vscode-build.yml offline 须 setup-grammars languages: all（全 core grammar）');
  }
  if (!text.includes('fetch-foreign-assets.mjs')) {
    problems.push('vscode-build.yml offline 缺 fetch-foreign-assets.mjs（Task 14 工具）');
  }
  if (!text.includes('fetch-cdn-engines.mjs')) {
    problems.push('vscode-build.yml offline 缺 fetch-cdn-engines.mjs（Task 14 工具）');
  }
  // online grammar CDN 组装 fail-fast 守卫（NPM_SCOPE 未配置 → publish-npm 跳过 → 必须显式失败）
  if (!text.includes("inputs.variant == 'online'")) {
    problems.push('vscode-build.yml online 专属步骤缺 if: inputs.variant == \'online\' 条件');
  }
  if (!text.includes('CDN_PACKAGES') || !text.includes('CDN_VERSION')) {
    problems.push('vscode-build.yml online 缺 CDN_PACKAGES/CDN_VERSION 输入校验');
  }
  if (!/if \[ -z "\$\{CDN_PACKAGES\}" \][\s\S]{0,600}?exit\s+1/.test(text)) {
    problems.push(
      'vscode-build.yml online fail-fast 守卫缺失（NPM_SCOPE 未配置导致 publish-npm 跳过时须 exit 1 并报明原因）'
    );
  }
  if (!text.includes('vars.NPM_SCOPE')) {
    problems.push('vscode-build.yml online fail-fast 文案须点明 vars.NPM_SCOPE 未配置原因');
  }
  const buildJob = findJobBlock(text, 'build');
  if (!buildJob) {
    problems.push('vscode-build.yml 缺 build job');
  } else if (!hasBundleCheck(buildJob, 'apps/vscode/dist/licenses', 'js')) {
    problems.push(
      'vscode-build.yml build job 缺 check-notices.mjs --check-bundle apps/vscode/dist/licenses --expect js（vsix licenses 产物内许可检查）'
    );
  } else {
    assertOrderedAfter(
      problems,
      'vscode-build.yml build job',
      buildJob,
      'pnpm --filter @bhxch/vviewer-vscode build',
      '--check-bundle apps/vscode/dist/licenses',
      'vscode-build.yml build job 的 --check-bundle 须在扩展构建之后'
    );
  }
  return problems;
}

/** pages-deploy.yml 的静态接线检查（纯函数） */
export function collectPagesProblems(text) {
  const problems = [];
  if (text === undefined || text === null) return ['缺 pages-deploy.yml'];
  if (!text.includes('build:online')) {
    problems.push('pages-deploy.yml 须构建 online 变体（pnpm --filter web build:online）');
  }
  if (!/gen-sources\.mjs|gen:sources/.test(text)) {
    problems.push('pages-deploy.yml 缺 gen-sources 步骤（languages/themes/扩展名生成物）');
  }
  if (/uses:\s*\.\/\.github\/actions\/setup-grammars/.test(text) || /languages:\s*lite/.test(text)) {
    problems.push('pages-deploy.yml 不再调用 setup-grammars lite wasm（保留 gen-sources 步骤）');
  }
  if (!text.includes('build/licenses/')) {
    problems.push('pages-deploy.yml 缺构建产物 licenses/ 在位断言（/licenses/ 可访问）');
  }
  return problems;
}

/** grammar.yml 的 artifact 契约检查（纯函数） */
export function collectGrammarArtifactProblems(text) {
  const problems = [];
  if (text === undefined || text === null) return ['缺 grammar.yml'];
  for (const [needle, label] of [
    ['cp -r server/grammar-licenses', 'grammar-licenses/'],
    ['cp server/grammars-core-manifest.json', 'grammars-core-manifest.json'],
    ['cp tools/grammar-builder/languages.toml', 'languages.toml'],
    ['cp tools/grammar-builder/build-list.json', 'build-list.json'],
    ['artifacts/grammar-wasm/sources', 'sources/（GPL 源树）'],
    ['cp server/GRAMMAR_LICENSES.md', 'GRAMMAR_LICENSES.md']
  ]) {
    if (!text.includes(needle)) {
      problems.push(`grammar.yml artifact 缺 ${label}（publish-npm / Release GPL 资产输入）`);
    }
  }
  return problems;
}

/**
 * release.yml 的静态接线检查（纯函数）。
 * @param {string} release release.yml 文本
 * @param {string} vscodeBuild vscode-build.yml 文本
 * @returns {string[]} 问题清单
 */
export function collectReleaseOrchestrationProblems(release, vscodeBuild) {
  const problems = [];
  if (release === undefined || release === null) return ['缺 release.yml'];
  // ...（vscode job）
  const vscodeJob = findJobBlock(release, 'vscode');
  if (!vscodeJob) {
    problems.push('release.yml 缺 vscode job（调用 vsix reusable workflow）');
  } else {
    if (!vscodeJob.includes('./.github/workflows/vscode-build.yml')) {
      problems.push('release.yml vscode job 未调用 ./.github/workflows/vscode-build.yml');
    }
    const needs = findJobNeeds(release, 'vscode') ?? [];
    if (!needs.includes('publish-npm')) {
      problems.push('release.yml vscode job 缺 needs: publish-npm（online CDN 版本须取 publish-npm outputs）');
    }
    if (!/if:\s*\$\{\{\s*!cancelled\(\)\s*\}\}/.test(vscodeJob)) {
      problems.push(
        'release.yml vscode job 缺 if: ${{ !cancelled() }}（publish-npm 跳过时 offline 仍需照跑）'
      );
    }
    if (!/variant:\s*\[online,\s*offline\]/.test(vscodeJob)) {
      problems.push('release.yml vscode job matrix 须含 variant: [online, offline]');
    }
    if (!/needs\[['"]publish-npm['"]\]\.outputs\.packages/.test(vscodeJob)) {
      problems.push(
        'release.yml vscode job 未传 cdn_packages（needs.publish-npm.outputs.packages，online CDN 多基）'
      );
    }
    if (!/needs\[['"]publish-npm['"]\]\.outputs\.version/.test(vscodeJob)) {
      problems.push(
        'release.yml vscode job 未传 cdn_version（needs.publish-npm.outputs.version，online CDN 版本）'
      );
    }
  }
  // online fail-fast：reusable workflow 守卫（点明 NPM_SCOPE）由 collectVscodeBuildProblems 检查
  if (vscodeBuild && !/vars\.NPM_SCOPE/.test(vscodeBuild)) {
    problems.push('online vsix fail-fast 守卫缺 vars.NPM_SCOPE 原因说明（NPM_SCOPE 未配置时 publish-npm 跳过）');
  }

  // ...（商店上传 job 移入 release.yml）
  for (const [job, pat] of [
    ['publish-openvsx', 'OVSX_PAT'],
    ['publish-marketplace', 'VSCE_PAT']
  ]) {
    const block = findJobBlock(release, job);
    if (!block) {
      problems.push(`release.yml 缺 ${job} job（自 publish-vscode.yml 移入，仅消费 online vsix）`);
      continue;
    }
    const needs = findJobNeeds(release, job) ?? [];
    if (!needs.includes('vscode')) problems.push(`release.yml ${job} job 缺 needs: vscode`);
    if (!block.includes("vars.PUBLISH_GATE == 'on'")) {
      problems.push(`release.yml ${job} job 缺 if: vars.PUBLISH_GATE == 'on' 门控`);
    }
    if (!block.includes('vsix-online')) {
      problems.push(`release.yml ${job} job 须只消费 vsix-online artifact`);
    }
    if (!block.includes(pat)) {
      problems.push(`release.yml ${job} job 缺 ${pat} 注入`);
    }
    if (!new RegExp(`if \\[ -z "\\$\\{${pat}\\}" \\][\\s\\S]{0,400}?exit 0`).test(block)) {
      problems.push(`release.yml ${job} job 缺 PAT 空值脚本守卫（${pat} 未配置时跳过上传）`);
    }
  }

  // ...（web matrix online/offline）
  const webJob = findJobBlock(release, 'web');
  if (!webJob) {
    problems.push('release.yml 缺 web job');
  } else {
    if (!/variant:\s*\[online,\s*offline\]/.test(webJob)) {
      problems.push('release.yml web job matrix 须含 variant: [online, offline]');
    }
    if (!webJob.includes('build:online') || !webJob.includes('build:offline')) {
      problems.push('release.yml web job 须分别调用 build:online / build:offline');
    }
    if (!webJob.includes('fetch-foreign-assets.mjs')) {
      problems.push('release.yml web offline 缺 fetch-foreign-assets.mjs（Task 14 工具产物）');
    }
    if (!webJob.includes('fetch-cdn-engines.mjs')) {
      problems.push('release.yml web offline 缺 fetch-cdn-engines.mjs（Task 14 工具产物）');
    }
    if (
      !/web-release-gate\.mjs --variant online --dir apps\/web\/build --zip\s+\S+/.test(webJob) ||
      !/web-release-gate\.mjs --variant offline --dir apps\/web\/build --zip\s+\S+/.test(webJob)
    ) {
      problems.push(
        'release.yml web job 缺 web-release-gate.mjs --variant <online|offline> --zip 实包门禁'
      );
    }
    if (!webJob.includes('name: web-dist-${{ matrix.variant }}')) {
      problems.push('release.yml web job 须上传 web-dist-${{ matrix.variant }} artifact');
    }
  }

  // ...（server slim 主二进制）
  const serverJob = findJobBlock(release, 'server');
  if (!serverJob) {
    problems.push('release.yml 缺 server job');
  } else {
    if (!/gen-sources\.mjs|gen:sources/.test(serverJob)) {
      problems.push(
        'release.yml server job 缺 gen-sources（server/core/src/detect.rs include_str! languages.json）'
      );
    }
    if (/uses:\s*\.\/\.github\/actions\/setup-grammars/.test(serverJob)) {
      problems.push('release.yml server job 不应调用 setup-grammars（slim 主二进制无 grammar 编译）');
    }
    if (!serverJob.includes('cargo build --release')) {
      problems.push('release.yml server job 缺 cargo build --release');
    }
    if (!serverJob.includes('vviewer-linux-x86_64')) {
      problems.push('release.yml server job 缺 vviewer-linux-x86_64 产物上传');
    }
    if (!serverJob.includes('check-release-gates.mjs') || !serverJob.includes('--server-binary')) {
      problems.push('release.yml server job 缺 check-release-gates.mjs --server-binary（spec §8 ≤80MiB 硬门）');
    }
  }

  // ...（grammar-lib 四平台 core 库）
  const grammarLibJob = findJobBlock(release, 'grammar-lib');
  if (!grammarLibJob) {
    problems.push('release.yml 缺 grammar-lib job');
  } else {
    for (const [needle, label] of [
      ['vviewer-grammar-lib', 'vviewer-grammar-lib crate 构建'],
      ['./.github/actions/setup-grammars', 'setup-grammars（源树/查询）'],
      ['languages: all', 'setup-grammars languages: all'],
      ['gen-licenses.mjs', 'gen-licenses（core manifest 输入）'],
      ['libvviewer-grammars.so', 'Linux 规范名 libvviewer-grammars.so'],
      ['libvviewer-grammars.dylib', 'macOS 规范名 libvviewer-grammars.dylib'],
      ['vviewer-grammars.dll', 'Windows 规范名 vviewer-grammars.dll'],
      ['ld_classic', 'macOS arm64 经典链接器 RUSTFLAGS（-ld_classic）'],
      ['grammar-lib-${{ matrix.artifact }}', 'grammar-lib artifact 上传'],
      ['check-release-gates.mjs', 'check-release-gates.mjs（spec §8 ≤300MiB 硬门）'],
      ['--grammar-lib', '--grammar-lib 体积门口径']
    ]) {
      if (!grammarLibJob.includes(needle)) {
        problems.push(`release.yml grammar-lib job 缺 ${label}`);
      }
    }
  }

  // ...（desktop 平台×变体）
  const desktopJob = findJobBlock(release, 'desktop');
  if (!desktopJob) {
    problems.push('release.yml 缺 desktop job');
  } else {
    if (!desktopJob.includes('package-variant.mjs')) {
      problems.push('release.yml desktop job 未使用 Task 16 package-variant.mjs');
    }
    if (!desktopJob.includes('VV_DESKTOP_VARIANT')) {
      problems.push('release.yml desktop job 缺 VV_DESKTOP_VARIANT 变体注入');
    }
    if (!/variant:\s*online/.test(desktopJob) || !/variant:\s*offline/.test(desktopJob)) {
      problems.push('release.yml desktop matrix 须覆盖 online 与 offline 两变体');
    }
    if (!desktopJob.includes('web-dist-${{ matrix.variant }}')) {
      problems.push('release.yml desktop job 须按变体下载 web-dist-${{ matrix.variant }}');
    }
    if (!desktopJob.includes('grammar-lib-${{ matrix.artifact }}')) {
      problems.push('release.yml desktop offline 须下载同平台 grammar-lib-${{ matrix.artifact }}');
    }
    if (!desktopJob.includes('--grammar-lib')) {
      problems.push('release.yml desktop offline 缺 --grammar-lib（grammar 库同目录落位）');
    }
    if (!desktopJob.includes('desktop-${{ matrix.artifact }}-${{ matrix.variant }}')) {
      problems.push('release.yml desktop job 须上传 desktop-<platform>-<variant> artifact');
    }
    if (!desktopJob.includes('collect')) {
      problems.push('release.yml desktop job 缺 package-variant.mjs collect 归集（offline _offline 命名）');
    }
    if (!(/\bneeds:\s*\[[^\]]*\brust-licenses\b/).test(desktopJob)) {
      problems.push('release.yml desktop job needs 缺 rust-licenses（desktop 安装包须含 licenses/rust）');
    }
    if (!desktopJob.includes('merge-rust-licenses.mjs') || !desktopJob.includes('apps/web/build/licenses')) {
      problems.push('release.yml desktop job 缺 merge-rust-licenses.mjs 并入 resources licenses/rust');
    }
    if (!hasBundleCheck(desktopJob, 'apps/web/build/licenses', 'js')) {
      problems.push(
        'release.yml desktop job 缺 check-notices.mjs --check-bundle apps/web/build/licenses --expect js（产物内许可覆盖/版权行硬检查）'
      );
    } else {
      assertOrderedAfter(
        problems,
        'release.yml desktop job',
        desktopJob,
        'merge-rust-licenses.mjs',
        '--check-bundle apps/web/build/licenses',
        'release.yml desktop job 的 --check-bundle 须在 merge-rust-licenses.mjs 之后'
      );
    }
    if (!desktopJob.includes('check-release-gates.mjs --license-dir apps/web/build/licenses')) {
      problems.push('release.yml desktop job 缺 licenses/ ≤10MiB 硬门（check-release-gates.mjs）');
    }
    if (!desktopJob.includes('check-release-gates.mjs --desktop-dir dist')) {
      problems.push('release.yml desktop job 缺 desktop 安装包体积硬门（check-release-gates.mjs --desktop-dir）');
    }
    if (!desktopJob.includes('ld_classic')) {
      problems.push('release.yml desktop job 缺 macOS arm64 经典链接器 RUSTFLAGS（-ld_classic）');
    }
    if (!desktopJob.includes('RUNNER_TEMP/desktop-tauri-config.json') && !desktopJob.includes('${RUNNER_TEMP:-$(pwd -W')) {
      problems.push(
        'release.yml desktop job 的 Tauri 配置覆盖须落 $RUNNER_TEMP（避免 Windows Git Bash $PWD MSYS 路径并保持工作区干净）'
      );
    }
    if (/desktop-tauri-config\.json/.test(desktopJob) && desktopJob.includes('"$PWD/desktop-tauri-config.json"')) {
      problems.push('release.yml desktop job 不得用 $PWD/desktop-tauri-config.json（Windows Git Bash 为 MSYS 路径）');
    }
  }

  // ...（publish-npm core split + GPL optional）
  const publishNpmJob = findJobBlock(release, 'publish-npm');
  if (!publishNpmJob) {
    problems.push('release.yml 缺 publish-npm job');
  } else {
    if (!/(VV_NPM_PACKAGE_CLASS:\s*core|VV_NPM_PACKAGE_CLASS=core)/.test(publishNpmJob)) {
      problems.push('release.yml publish-npm 未显式设置 VV_NPM_PACKAGE_CLASS: core');
    }
    if (!/(VV_NPM_PACKAGE_CLASS:\s*gpl|VV_NPM_PACKAGE_CLASS=gpl)/.test(publishNpmJob)) {
      problems.push('release.yml publish-npm 未设置 VV_NPM_PACKAGE_CLASS: gpl（GPL 可选包）');
    }
    if (!publishNpmJob.includes('vviewer-grammars-gpl')) {
      problems.push('release.yml publish-npm 缺 vviewer-grammars-gpl 包发布');
    }
    if (!publishNpmJob.includes('dist-npm-gpl')) {
      problems.push('release.yml publish-npm 缺 dist-npm-gpl（GPL 包输出/去重门）');
    }
    for (const key of ['VV_NPM_LICENSES_DIR', 'VV_GRAMMAR_SOURCES', 'VV_LANGUAGES_TOML']) {
      if (!new RegExp(`(?:^|[\\s'"])${key}\\s*[:=]`).test(publishNpmJob)) {
        problems.push(`release.yml publish-npm 缺 ${key}（core 许可/GPL 源码输入）`);
      }
    }
    if (!publishNpmJob.includes('check-release-gates.mjs') || !publishNpmJob.includes('--gpl-dir')) {
      problems.push('release.yml publish-npm 缺 check-release-gates.mjs --gpl-dir（GPL ≤50MiB / 许可目录硬门）');
    }
  }

  // ...（publish-packages 许可全文）
  const publishPackagesJob = findJobBlock(release, 'publish-packages');
  if (!publishPackagesJob) {
    problems.push('release.yml 缺 publish-packages job');
  } else {
    if (!publishPackagesJob.includes('license-bundle.mjs')) {
      problems.push(
        'release.yml publish-packages 缺 license-bundle.mjs（打包前生成仓库根 LICENSES/）'
      );
    }
    if (!publishPackagesJob.includes('check-release-gates.mjs') || !publishPackagesJob.includes('--license-dir')) {
      problems.push('release.yml publish-packages 缺 check-release-gates.mjs --license-dir（源码包 LICENSES ≤10MiB）');
    }
  }

  // ...（grammar-assets：core 快照 + GPL 包/源码构建输入闭合 §5.5 B）
  const grammarAssetsJob = findJobBlock(release, 'grammar-assets');
  if (!grammarAssetsJob) {
    problems.push('release.yml 缺 grammar-assets job（GPL 资产须不依赖 NPM_SCOPE 恒产出）');
  } else {
    const gaNeeds = findJobNeeds(release, 'grammar-assets') ?? [];
    if (!gaNeeds.includes('grammar')) {
      problems.push('release.yml grammar-assets job needs 须含 grammar');
    }
    for (const forbidden of ['publish-npm', 'publish-packages', 'vscode']) {
      if (gaNeeds.includes(forbidden)) {
        problems.push(`release.yml grammar-assets job 不得依赖 ${forbidden}（NPM_SCOPE 未配置时仍须产出 GPL/core 资产）`);
      }
    }
    if (/^\s*if:\s*.*NPM_SCOPE/m.test(grammarAssetsJob)) {
      problems.push('release.yml grammar-assets job 不得以 NPM_SCOPE 为 if 条件（NPM_SCOPE 未配置时仍须产出）');
    }
    if (/@bhxch\/vviewer-grammars-gpl/.test(grammarAssetsJob)) {
      problems.push('release.yml grammar-assets 包名不得硬编码 @bhxch scope（须用 vars.NPM_SCOPE 回落）');
    }
    for (const [pattern, label] of [
      [/grammar-wasm-core\.tar\.zst/, 'core 快照 grammar-wasm-core.tar.zst'],
      [/vviewer-grammars-gpl-source-/, 'GPL 源码 tar'],
      [/cp .*SOURCE-MANIFEST\.json/, 'GPL SOURCE-MANIFEST.json'],
      [/cp -r dist-gpl\/queries/, 'GPL 查询源（SOURCE/queries）'],
      [/cp .*cxx-runtime-shim\.cc/, '构建输入 shim（cxx-runtime-shim.cc，§5.5 B）'],
      [/cp .*tools\/grammar-builder\/build\.mjs/, '构建脚本（tools/grammar-builder，§5.5 B）'],
      [/cp .*MPL-2\.0\.txt/, 'helix MPL-2.0 全文（GPL 查询源许可）'],
      [/cp .*dist-core\/MPL-2\.0\.txt.*dist-core\/LICENSE-README\.md/, 'core 快照 helix MPL 全文与修改声明（stage-core）'],
      [/cp .*dist-gpl\/MPL-2\.0\.txt.*dist-gpl\/LICENSE-README\.md/, 'GPL 包 helix MPL 全文与修改声明（stage-gpl）'],
      [/tools\/grammar-builder\/canonical-license-map\.mjs/, 'canonical-license-map.mjs（gen-licenses 相对 import 依赖）'],
      [/stage-gpl-source\/SOURCE\/package\.json/, 'GPL 源码包 SOURCE/package.json（独立重建依赖声明）'],
      [/cp .*helix-pin\.json/, 'helix-pin.json（gen-sources pin 锚）'],
      [/cp -r .*canonical-licenses/, 'canonical-licenses 整目录（gen-licenses 回退全文）'],
      [/cp .*languages\.toml/, 'languages.toml（gen-sources 源清单）'],
      [/cp .*build-list\.json/, 'build-list.json（gen-sources 构建清单）'],
      [/check-release-gates\.mjs[^\n]*--gpl-dir/, 'check-release-gates.mjs（GPL ≤50MiB / 许可目录硬门）']
    ]) {
      if (!pattern.test(grammarAssetsJob)) {
        problems.push(`release.yml grammar-assets job 缺 ${label}`);
      }
    }
  }

  // ...（rust-licenses：spec §5.5 C Rust crate 许可全文）
  const rustLicensesJob = findJobBlock(release, 'rust-licenses');
  if (!rustLicensesJob) {
    problems.push('release.yml 缺 rust-licenses job（cargo metadata + license-bundle --rust-only）');
  } else {
    collectRustLicensesProblems(problems, rustLicensesJob, 'release.yml', [
      ['name: rust-licenses', 'rust-licenses artifact 上传']
    ]);
  }

  // ...（gpl-renderers：GPL 可选 CAD/3D 渲染器包构建 + 运行态/源码 tar + 硬门 + artifact）
  const gplRenderersJob = findJobBlock(release, 'gpl-renderers');
  if (!gplRenderersJob) {
    problems.push(
      'release.yml 缺 gpl-renderers job（GPL 可选 CAD / 3D 渲染器包须不依赖 NPM_SCOPE 恒产出）'
    );
  } else {
    if (/^\s*if:\s*.*NPM_SCOPE/m.test(gplRenderersJob)) {
      problems.push('release.yml gpl-renderers job 不得以 NPM_SCOPE 为 if 条件（NPM_SCOPE 未配置时仍须产出）');
    }
    for (const [pattern, label] of [
      [
        /tools\/gpl-renderers-builder\/build\.mjs[^\n]*--version[^\n]*--out\s+dist-gpl-renderers/,
        'build.mjs 构建调用（--version "$VERSION" --out dist-gpl-renderers）'
      ],
      [/--work-dir\s+\S+/, 'build.mjs --work-dir（工作目录隔离）'],
      [
        /tar --zstd -cf "vviewer-gpl-renderers-\$\{VERSION\}\.tar\.zst"[^\n]*manifest\.json[^\n]*dist[^\n]*assets[^\n]*LICENSES[^\n]*THIRD_PARTY_NOTICES\.md[^\n]*SOURCE-MANIFEST\.json/,
        '运行态 tar（manifest.json dist assets LICENSES THIRD_PARTY_NOTICES.md SOURCE-MANIFEST.json）'
      ],
      [
        /tar --zstd -cf "vviewer-gpl-renderers-source-\$\{VERSION\}\.tar\.zst"/,
        '源码 tar 命名 vviewer-gpl-renderers-source-${VERSION}.tar.zst'
      ],
      [/cp -r dist-gpl-renderers\/SOURCE\b/, '源码 tar 含 SOURCE/'],
      [/cp -r dist-gpl-renderers\/LICENSES\b/, '源码 tar 含 LICENSES/'],
      [/cp .*dist-gpl-renderers\/SOURCE-MANIFEST\.json/, '源码 tar 含 SOURCE-MANIFEST.json'],
      [
        /check-release-gates\.mjs[^\n]*--gpl-renderers-dir\s+dist-gpl-renderers/,
        'check-release-gates.mjs --gpl-renderers-dir dist-gpl-renderers（npm 包 ≤200MiB）'
      ],
      [
        /check-release-gates\.mjs[^\n]*--gpl-renderers-source-dir\s+\S+/,
        'check-release-gates.mjs --gpl-renderers-source-dir（源码包 ≤150MiB）'
      ],
      [/name:\s*gpl-renderers-assets/, 'artifact 上传 gpl-renderers-assets'],
      [/vviewer-gpl-renderers-\*\.tar\.zst/, 'artifact 含 vviewer-gpl-renderers-*.tar.zst'],
      [/^ {12}dist-gpl-renderers\s*$/m, 'artifact 含 dist-gpl-renderers（供 publish-gpl-renderers 直接发布）']
    ]) {
      if (!pattern.test(gplRenderersJob)) {
        problems.push(`release.yml gpl-renderers job 缺 ${label}`);
      }
    }
  }

  // ...（publish-gpl-renderers：GPL 可选 CAD/3D 渲染器包独立 OIDC 发布 + contentHash 幂等门）
  const publishGplRenderersJob = findJobBlock(release, 'publish-gpl-renderers');
  if (!publishGplRenderersJob) {
    problems.push('release.yml 缺 publish-gpl-renderers job（GPL 可选 CAD / 3D 渲染器 npm 包发布）');
  } else {
    if (!/if:\s*vars\.NPM_SCOPE\s*!=\s*''/.test(publishGplRenderersJob)) {
      problems.push("release.yml publish-gpl-renderers job 缺 if: vars.NPM_SCOPE != '' 门控");
    }
    const pgrNeeds = findJobNeeds(release, 'publish-gpl-renderers') ?? [];
    if (!pgrNeeds.includes('gpl-renderers')) {
      problems.push('release.yml publish-gpl-renderers job 缺 needs: gpl-renderers');
    }
    if (
      !/permissions:\s*\n\s*contents:\s*read\s*\n\s*id-token:\s*write/.test(publishGplRenderersJob)
    ) {
      problems.push(
        'release.yml publish-gpl-renderers 缺 permissions contents: read + id-token: write（OIDC provenance 必需）'
      );
    }
    if (/^\s*registry-url:/m.test(publishGplRenderersJob)) {
      problems.push('release.yml publish-gpl-renderers 的 setup-node 不得设 registry-url（干扰 OIDC 换凭据）');
    }
    if (/@bhxch\/vviewer-gpl-renderers/.test(publishGplRenderersJob)) {
      problems.push(
        'release.yml publish-gpl-renderers 包名不得硬编码 @bhxch scope（须用 vars.NPM_SCOPE）'
      );
    }
    for (const [pattern, label] of [
      [
        /actions\/download-artifact[\s\S]{0,120}?name:\s*gpl-renderers-assets/,
        '下载 artifact gpl-renderers-assets'
      ],
      [/\$\{NPM_SCOPE\}\/vviewer-gpl-renderers/, '包名 ${NPM_SCOPE}/vviewer-gpl-renderers'],
      [/npm install -g npm@\^11\.5\.1/, 'npm CLI ≥11.5.1 升级（OIDC trusted publishing）'],
      [
        /npm view\s+"\$\{PKG\}@\$\{VERSION\}"\s+version/,
        '同版本存在性判定（npm view "${PKG}@${VERSION}" version）'
      ],
      [
        /npm view\s+"\$\{PKG\}@\$\{VERSION\}"\s+contentHash/,
        '线上 contentHash 读取（npm view "${PKG}@${VERSION}" contentHash）'
      ],
      [/dist-gpl-renderers\/package\.json/, '本地 package.json contentHash 读取'],
      [/\[\s*"\$REMOTE_HASH"\s*=\s*"\$LOCAL_HASH"\s*\]/, '线上/本地 contentHash 相等跳过'],
      [/exit 1/, 'contentHash 漂移 fail（exit 1）'],
      [
        /npm publish\s+\.\/dist-gpl-renderers\s+--access public\s+--provenance/,
        'npm publish ./dist-gpl-renderers --access public --provenance'
      ]
    ]) {
      if (!pattern.test(publishGplRenderersJob)) {
        problems.push(`release.yml publish-gpl-renderers job 缺 ${label}`);
      }
    }
  }

  // ...（release 聚合资产）
  const releaseJob = findJobBlock(release, 'release');
  if (!releaseJob) {
    problems.push('release.yml 缺 release 聚合 job');
  } else {
    const needs = findJobNeeds(release, 'release') ?? [];
    for (const need of [
      'grammar',
      'grammar-assets',
      'rust-licenses',
      'web',
      'server',
      'grammar-lib',
      'desktop',
      'vscode',
      'publish-npm',
      'publish-packages',
      'gpl-renderers',
      'publish-gpl-renderers'
    ]) {
      if (!needs.includes(need)) {
        problems.push(`release.yml release job needs 缺 ${need}`);
      }
    }
    if (!/if:\s*\$\{\{[^\n]*!cancelled\(\)/.test(releaseJob)) {
      problems.push(
        'release.yml release job 缺 if: ${{ !cancelled() }}（publish-npm/publish-packages 跳过时仍须建 Release）'
      );
    }
    for (const guarded of ['publish-npm', 'publish-packages', 'publish-gpl-renderers']) {
      const escaped = guarded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const guardRe = new RegExp(
        `(?:needs\\.${escaped}|needs\\[['"]${escaped}['"]\\])\\.result\\s*!=\\s*'failure'`
      );
      if (!guardRe.test(releaseJob)) {
        problems.push(
          `release.yml release job if 缺 needs.${guarded}.result != 'failure' 结果守卫（跳过可放行、失败不得建 Release）`
        );
      }
    }
    for (const asset of [
      'vviewer-linux-x86_64',
      'vviewer-offline-linux-x86_64.tar.zst',
      'libvviewer-grammars-linux-x86_64.so',
      'vviewer-web-dist.zip',
      'vviewer-web-dist-offline.zip',
      'vviewer-vscode-',
      'vviewer-vscode-offline-',
      'grammar-wasm-core.tar.zst',
      'vviewer-grammars-gpl-',
      'vviewer-grammars-gpl-source-',
      'vviewer-rust-licenses-',
      'artifacts/desktop-*'
    ]) {
      if (!releaseJob.includes(asset)) {
        problems.push(`release.yml release job 资产清单缺 ${asset}`);
      }
    }
    for (const [pattern, label] of [
      [
        /cp\s+"?artifacts\/gpl-renderers-assets\/vviewer-gpl-renderers-\$\{VERSION\}\.tar\.zst"?\s+release-assets\//,
        'GPL 渲染器运行态 tar 拷贝（vviewer-gpl-renderers-${VERSION}.tar.zst）'
      ],
      [
        /cp\s+"?artifacts\/gpl-renderers-assets\/vviewer-gpl-renderers-source-\$\{VERSION\}\.tar\.zst"?\s+release-assets\//,
        'GPL 渲染器源码 tar 拷贝（vviewer-gpl-renderers-source-${VERSION}.tar.zst）'
      ],
      [/artifacts\/gpl-renderers-assets\//, 'artifacts/gpl-renderers-assets/ artifact 输入路径'],
      [/GPL 可选 CAD \/ 3D 渲染器/, 'release notes 的 GPL 可选 CAD / 3D 渲染器说明（GPLv3 §6(d)）']
    ]) {
      if (!pattern.test(releaseJob)) {
        problems.push(`release.yml release job 缺 ${label}`);
      }
    }
    if (!releaseJob.includes('merge-rust-licenses.mjs') || !releaseJob.includes('artifacts/rust-licenses')) {
      problems.push('release.yml release job 缺 merge-rust-licenses.mjs（offline LICENSES/rust 合并）');
    }
    if (!releaseJob.includes('check-release-gates.mjs')) {
      problems.push('release.yml release job 上传前须跑 check-release-gates.mjs（spec §8 硬门）');
    }
    if (!releaseJob.includes('--allow-missing-online-vsix')) {
      problems.push('release.yml release job 缺 --allow-missing-online-vsix（NPM_SCOPE 未配置分支）');
    }
    if (!releaseJob.includes('if [ -f artifacts/vsix-online/vviewer-vscode.vsix ]')) {
      problems.push('release.yml release job 缺 vsix-online 缺失时的条件跳过分支');
    }
    if (!releaseJob.includes('offline-stage/LICENSES')) {
      problems.push('release.yml offline server 包缺 LICENSES/（§5.2/§5.5）');
    }
    if (!hasBundleCheck(releaseJob, 'offline-stage/LICENSES', 'js')) {
      problems.push(
        'release.yml release 聚合 job 缺 check-notices.mjs --check-bundle offline-stage/LICENSES --expect js（产物内许可覆盖/版权行硬检查）'
      );
    } else {
      assertOrderedAfter(
        problems,
        'release.yml release 聚合 job',
        releaseJob,
        'check-release-gates.mjs',
        '--check-bundle offline-stage/LICENSES',
        'release.yml release 聚合 job 的 --check-bundle 须在 check-release-gates.mjs 之后'
      );
    }
    if (!releaseJob.includes('offline-stage/README.md')) {
      problems.push('release.yml offline server 包缺 README.md');
    }
    if (/grammar-wasm\.tar\.zst/.test(stripComments(releaseJob))) {
      problems.push(
        'release.yml 仍产出旧资产 grammar-wasm.tar.zst（§5.2 替代为 grammar-wasm-core.tar.zst，不再含 copyleft）'
      );
    }
    if (!releaseJob.includes('--notes') || !/源码|GPL/.test(releaseJob)) {
      problems.push('release.yml GPL 资产须在 release notes 说明源码获取（GPLv3 §6(d)）');
    }
    if (!releaseJob.includes('gh release upload') || !releaseJob.includes('--clobber')) {
      problems.push('release.yml release job 缺重跑幂等 gh release upload --clobber');
    }
    if (!releaseJob.includes('gh workflow run pages-deploy.yml')) {
      problems.push('release.yml release job 缺发布后触发 pages-deploy.yml');
    }
    if (!/plan-release-assets\.mjs[^\n]*--release-dir\s+\S+/.test(releaseJob)) {
      problems.push(
        'release.yml release job 上传前须跑 plan-release-assets.mjs --release-dir 校验实际组装目录'
      );
    }
  }
  return problems;
}

/** 汇总 Task 17 编排静态接线问题（纯函数；未传入的 workflow 文本跳过，不报缺失） */
export function collectOrchestrationProblems(files) {
  const problems = [];
  if (files.ci !== undefined) problems.push(...collectCiProblems(files.ci));
  if (files.vscodeBuild !== undefined) problems.push(...collectVscodeBuildProblems(files.vscodeBuild));
  if (files.pages !== undefined) problems.push(...collectPagesProblems(files.pages));
  if (files.grammar !== undefined) problems.push(...collectGrammarArtifactProblems(files.grammar));
  if (files.release !== undefined) {
    problems.push(...collectReleaseOrchestrationProblems(files.release, files.vscodeBuild));
  }
  return problems;
}

/**
 * 汇总门禁问题（纯函数：输入为文件文本，输出为问题清单——空清单 = 通过）。
 * 允许部分输入：未传入（undefined）的文本跳过对应检查，不报缺失。
 * @param {{ci?: string, release?: string, pages?: string, markdownDefault?: string, webProfiles?: string, vscodeBuild?: string, grammar?: string}} files
 * @returns {string[]} 问题描述
 */
export function collectProblems(files) {
  const problems = [];

  // ① 发布链子包数（真相源）
  const releaseText = files.release;
  const packCount =
    releaseText !== undefined ? readWorkflowEnvValue(releaseText, 'VV_NPM_PACKAGE_COUNT') : null;
  if (releaseText !== undefined) {
    if (packCount === null) {
      problems.push('release.yml 未声明 workflow 级 VV_NPM_PACKAGE_COUNT（子包数真相源缺失）');
    } else if (!/^\d+$/.test(packCount) || Number(packCount) < 1) {
      problems.push(`release.yml 的 VV_NPM_PACKAGE_COUNT 非法：${packCount}`);
    }
  }

  // ② 包内默认（markdown 包）
  const markdownText = files.markdownDefault;
  let pkgCount = null;
  let pkgScope = null;
  if (markdownText !== undefined) {
    pkgCount = readNumericConst(markdownText, 'GRAMMAR_PACK_COUNT');
    if (pkgCount === null) {
      problems.push('highlightDefault.ts 未声明 GRAMMAR_PACK_COUNT（包内默认层数常量缺失）');
    }
    pkgScope = readStringConst(markdownText, 'GRAMMAR_PACK_SCOPE');
    if (pkgScope === null) {
      problems.push('highlightDefault.ts 未声明 GRAMMAR_PACK_SCOPE（包内默认 scope 常量缺失）');
    }
    const placeholders = findPlaceholderVersions(stripComments(markdownText));
    if (placeholders.length > 0) {
      problems.push(
        `highlightDefault.ts 含占位/钉死版本段：${[...new Set(placeholders)].join(', ')}——` +
          'npm 版本不可变，占位版本永不存在 → 层全 404 静默降级 hljs'
      );
    }
  }

  // ③ 三处层数口径一致
  if (packCount !== null && pkgCount !== null && Number(packCount) !== pkgCount) {
    problems.push(`子包数漂移：release.yml=${packCount} vs 包内 GRAMMAR_PACK_COUNT=${pkgCount}`);
  }

  // ④ 构建面注入（release + pages 两处；未传入的文本跳过）
  for (const [label, text] of [
    ['release.yml', releaseText],
    ['pages-deploy.yml', files.pages]
  ]) {
    if (text === undefined) continue;
    if (!hasEnvInjection(text, 'VV_GRAMMAR_PACK_COUNT')) {
      problems.push(`${label} 未注入 VV_GRAMMAR_PACK_COUNT（unpkg/cn 档恒按缺省 1 展开，静默丢层）`);
    }
    if (!hasEnvInjection(text, 'VV_NPM_SCOPE')) {
      problems.push(`${label} 未注入 VV_NPM_SCOPE（scope 与发布变量不连通）`);
    }
  }

  // ⑤ scope 口径一致（发布回落值 = 包内常量 = web 缺省值；未传入的文本跳过）
  for (const [label, text] of [
    ['release.yml', releaseText],
    ['pages-deploy.yml', files.pages]
  ]) {
    if (text === undefined) continue;
    const scope = readScopeFallback(text);
    if (scope === null) {
      problems.push(`${label} 未给 vars.NPM_SCOPE 回落字面量（scope 缺省不可知）`);
    } else if (pkgScope !== null && scope !== pkgScope) {
      problems.push(`scope 漂移：${label} 回落 ${scope} vs 包内 GRAMMAR_PACK_SCOPE=${pkgScope}`);
    }
  }
  if (files.webProfiles !== undefined) {
    const webScope = readStringConst(files.webProfiles, 'GRAMMAR_PACK_SCOPE');
    if (webScope === null) {
      problems.push('cdnProfiles.ts 未声明 GRAMMAR_PACK_SCOPE（web 侧 scope 常量缺失）');
    } else if (pkgScope !== null && webScope !== pkgScope) {
      problems.push(`scope 漂移：cdnProfiles.ts ${webScope} vs 包内 GRAMMAR_PACK_SCOPE=${pkgScope}`);
    }
  }

  // ⑥ Task 17 编排静态接线（vscode-build / Release 资产 / Pages / grammar artifact）
  // 仅在传入新受检文件时执行（纯函数旧调用面保持兼容；checkRepo 读全量文件恒启用）。
  // 未传入的 orchestration 文件由 collectOrchestrationProblems 跳过，不报缺失。
  if (files.vscodeBuild !== undefined || files.grammar !== undefined || files.ci !== undefined) {
    problems.push(...collectOrchestrationProblems(files));
  }

  return problems;
}

/**
 * 读仓内受检文件并跑门禁。
 * @param {string} repoRoot 仓库根
 * @returns {{problems: string[], files: Record<string, string>}}
 */
export function checkRepo(repoRoot = REPO_ROOT) {
  const files = {};
  for (const [key, rel] of Object.entries(CHECKED_FILES)) {
    files[key] = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
  }
  return { problems: collectProblems(files), files };
}

// CLI 直跑形态
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const { problems } = checkRepo();
  if (problems.length > 0) {
    console.error('[release-wiring] 发布链接线门禁不通过：');
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
  } else {
    console.log(
      '[release-wiring] 发布链接线门禁通过（子包数 / scope / 占位版本三处口径一致；vsix reusable / Release 资产 / Pages 编排静态接线一致）'
    );
  }
}
