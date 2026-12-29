#!/usr/bin/env node
// npm 打包器（阶段 2 资产链，spec §3；spec C 2026-11-14 拆分模式；2026-12-24 core/GPL 拆包）：
// 按许可证分类（grammar-policy.json → gen-licenses 产出的 index.json / core manifest）过滤
// manifest，把构建产物重排为可发布的 npm 包布局——
//   outDir/package.json            包元数据（name/version/files/license/description/repository）
//   outDir/grammars/manifest.json  grammar 清单（移入 grammars/，与 *.wasm 同目录；仅本包语言）
//   outDir/grammars/*.wasm         wasm（逐字节拷贝）
//   outDir/queries/<lang>/*.scm    查询资产（仅 .scm 拷贝，仅供独立消费；客户端不从 CDN 取 queries）
//   outDir/GRAMMAR_LICENSES.md     包内许可索引（仅本包语言；指向 LICENSES/<lang>/）
//   outDir/LICENSES/               逐语言 LICENSE（+ licenseMismatch 的 LICENSE-canonical.txt）与 README.md
//   outDir/THIRD_PARTY_NOTICES.md  第三方组件可读索引（随包）
//   outDir/LICENSE-README.md       helix 查询资产 MPL-2.0 修改声明（随包）
//   outDir/MPL-2.0.txt             MPL-2.0 全文（随包）
//   outDir/SOURCE/<lang>/          （仅 gpl）上游 pin 源树整树
//   outDir/SOURCE/BUILDING.md      （仅 gpl）构建脚本路径/工具链版本来源/编译参数
//   outDir/SOURCE-MANIFEST.json    （仅 gpl）wasm sha256 ↔ 源码 ↔ 上游 URL/commit ↔ license
//   package.json.contentHash       打包内容确定性哈希（覆盖除 package.json 外全部文件；manifest 剔除
//                                  generatedAt 后归一纳入；版本号不参与）——publish 门据此
//                                  跳过零变化发包：内容不变时复用已发布版本，CDN URL 稳定
// 包类别（VV_NPM_PACKAGE_CLASS，缺省 core | gpl）：
//   core：仅 class=core（不含 gpl/exclude）；files 白名单见 NPM_FILES_FIELD；
//         license 'SEE LICENSE IN GRAMMAR_LICENSES.md'；支持 VV_NPM_SPLIT=1 拆分子包 p1..pN。
//   gpl ：仅 class=gpl 的单包（VV_NPM_SPLIT=1 拒绝）；files 白名单见 NPM_GPL_FILES_FIELD；
//         license 'SEE LICENSE IN LICENSES/README.md'；同包附 SOURCE/ 源码。
// 布局契约（控制台裁决 2026-10-09，ledger「布局契约统一」条，绑定）：客户端 manifest URL =
// `${base}manifest.json`、wasm URL = `${base}${file}` 同 base（grammarLayers.ts 装配），
// 因此 manifest 必须与 wasm 同目录。manifest 条目注 base: './'（同目录相对）——客户端消费时
// layer.base 覆写条目 base，此字段仅包独立消费（node_modules 直读）可读。
// 用法（Task 5 publish job；本地示例见下）：
//   VV_NPM_PACKAGE_NAME=@scope/vviewer-grammars-full \
//   VV_NPM_PACKAGE_VERSION=0.0.0 VV_NPM_OUT=/tmp/dist-npm node tools/grammar-builder/pack-npm.mjs
//   # GPL 可选单包：
//   VV_NPM_PACKAGE_CLASS=gpl VV_NPM_PACKAGE_NAME=@scope/vviewer-grammars-gpl \
//   VV_NPM_PACKAGE_VERSION=0.0.0 VV_NPM_OUT=/tmp/dist-npm-gpl node tools/grammar-builder/pack-npm.mjs
// 拆分模式（spec C：jsdelivr 按包 150MB 准入 403 → 体积均衡拆子包 p1..pN，每包 ≤50MB）：
//   VV_NPM_PACKAGE_NAME=@scope/vviewer-grammars-full VV_NPM_SPLIT=1 \
//   VV_NPM_PACKAGE_VERSION=0.0.0 VV_NPM_OUT=/tmp/dist-npm node tools/grammar-builder/pack-npm.mjs
//   （VV_NPM_SPLIT_LIMIT_MB 覆写每包门禁 MB 供测试/演练；缺省 50；
//    VV_NPM_SPLIT_MIN_PACKS 覆写保底包数供测试/演练；缺省 6）
//   子包落 outDir/p1..pN/，包名 `${name}-p${i}`（i 从 1）；语言条目与其 wasm、queries/<lang>/、
//   queries 的 inherits 闭包父查询目录、LICENSES/<lang>/ 恒落同一子包（自包含）；装箱 = first-fit-decreasing 体积均衡，
//   产出不足保底包数（缺省 6）时清空重装为「最轻能容包」均衡细分——N 稳定少漂移
//   （上游 wasm 体积收缩不改三处接线），容量超限自然加包。
//   门禁两段（spec C 拍板）：①单件前提——单语言载荷（wasm+queries）> 每包门禁即整体抛错
//   （不产任何包，独占成包照样破镜像站低准入线）；②装箱门禁——每包解包总字节
//   （wasm+queries+manifest+许可/通知+README）≤ 每包门禁，写盘后实走复核。
// 输入路径可覆写：VV_GRAMMARS_OUT（默认 apps/web/static/grammars，与 build.mjs 同名同义）、
// VV_QUERIES_DIR（默认 packages/vviewer-highlight/assets/queries）、
// VV_NPM_LICENSES_DIR、VV_NPM_CORE_MANIFEST、VV_GRAMMAR_SOURCES、VV_LANGUAGES_TOML、
// VV_THIRD_PARTY_NOTICES、VV_LICENSE_README、VV_MPL_FILE。outDir 应指向空目录（脚本不清理
// 既有内容；已含打包产物时 fail-fast 拒跑——ledger H8；拆分模式对根目录按含 p* 子目录同口径拒跑）。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse as parseToml } from 'smol-toml';
import { OFFLINE_NO_WASM_CORE_GAPS } from './offline-core-gaps.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

/** 包类别（spec §5.1/§5.2）：core = 主分发（宽松+MPL）；gpl = copyleft 可选单包（随附源码） */
export const NPM_PACKAGE_CLASSES = Object.freeze(['core', 'gpl']);

/** npm files 白名单（core）：queries 仅供独立消费，客户端不取；许可全文/索引/通知随包（分发义务） */
export const NPM_FILES_FIELD = [
  'grammars',
  'queries',
  'GRAMMAR_LICENSES.md',
  'LICENSES/',
  'THIRD_PARTY_NOTICES.md',
  'LICENSE-README.md',
  'MPL-2.0.txt',
];

/** npm files 白名单（gpl）：core 白名单 + 对应源码树与机器可读清单（GPLv3 §6(d) 同包提供源码） */
export const NPM_GPL_FILES_FIELD = [...NPM_FILES_FIELD, 'SOURCE', 'SOURCE-MANIFEST.json'];

/** manifest 条目 base：与 manifest 同目录的相对前缀（布局契约见文件头） */
export const MANIFEST_ENTRY_BASE = './';

/** 拆分模式每包解包体积门禁缺省：50MB（spec C 2026-11-14 拍板——jsdelivr 150MB 之外镜像站可能限制更低，50MB 留 3 倍余量） */
export const DEFAULT_PACK_LIMIT_BYTES = 50 * 1024 * 1024;

/** 拆分模式保底包数缺省：6（2026-11-30 拍板——FFD 产出不足 6 包时均衡细分补足至 6，
 * 上游 wasm 集体积收缩不再引发三处接线随动；容量超限自然加包，届时声明值随之人工上调）。
 * 与 release.yml 的 VV_NPM_PACKAGE_COUNT 声明值同源对齐（漂移由 CI 装箱 fail-fast 兜底）。 */
export const DEFAULT_MIN_SPLIT_PACKS = 6;

/** GPL 可选单包硬门（spec 2026-12-24 §8：GPL 包含源码 ≤50 MiB；解包字节口径） */
export const DEFAULT_GPL_LIMIT_BYTES = 50 * 1024 * 1024;

/** 单产物许可目录硬门（spec §8：licenses/LICENSES 目录 ≤10 MiB） */
export const LICENSE_DIR_LIMIT_BYTES = 10 * 1024 * 1024;

/** 按 env 解析输入/输出路径（与 build.mjs 的 env 名对齐；main(env) 可注入测试）。
 * 包内 GRAMMAR_LICENSES.md 由本脚本按选中的语言重新生成（不再消费外部 licenseFile 输入）。 */
export function resolvePathsFrom(env = process.env) {
  return {
    grammarsDir: env.VV_GRAMMARS_OUT ?? path.join(repoRoot, 'apps/web/static/grammars'),
    queriesDir: env.VV_QUERIES_DIR ?? path.join(repoRoot, 'packages/vviewer-highlight/assets/queries'),
    outDir: env.VV_NPM_OUT,
    repoPkgJson: path.join(repoRoot, 'package.json'),
    packageClass: env.VV_NPM_PACKAGE_CLASS ?? 'core',
    licensesDir: env.VV_NPM_LICENSES_DIR ?? path.join(repoRoot, 'server/grammar-licenses'),
    coreManifest: env.VV_NPM_CORE_MANIFEST ?? path.join(repoRoot, 'server/grammars-core-manifest.json'),
    grammarSourcesDir: env.VV_GRAMMAR_SOURCES ?? path.join(repoRoot, 'tools/grammar-builder/out/grammars'),
    languagesToml: env.VV_LANGUAGES_TOML ?? path.join(repoRoot, 'tools/grammar-builder/languages.toml'),
    thirdPartyNotices: env.VV_THIRD_PARTY_NOTICES ?? path.join(repoRoot, 'THIRD_PARTY_NOTICES.md'),
    licenseReadme: env.VV_LICENSE_README ?? path.join(repoRoot, 'packages/vviewer-highlight/assets/LICENSE-README.md'),
    mplFile: env.VV_MPL_FILE ?? path.join(repoRoot, 'packages/vviewer-highlight/assets/MPL-2.0.txt'),
  };
}

/** 根 package.json 的 repository 字段（string 或 {url} 形态归一为 string；缺失返回 null） */
function readRepository(pkgJsonPath) {
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch {
    return null;
  }
  const r = pkg.repository;
  if (typeof r === 'string') return r;
  if (r && typeof r.url === 'string') return r.url;
  return null;
}

/** 递归收集文件（相对稳定序），返回 [{ file, bytes }]；符号链接按目标类型展开 */
function walkFiles(dir) {
  const out = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    const p = path.join(dir, e.name);
    let stat;
    try {
      stat = fs.statSync(p);
    } catch {
      continue; // 断链跳过（同许可目录遍历口径）
    }
    if (stat.isDirectory()) out.push(...walkFiles(p));
    else if (stat.isFile()) out.push({ file: p, bytes: stat.size });
  }
  return out;
}

/**
 * 打包内容确定性哈希（sha256 前 16 hex）：wasm 字节 + 查询树 + license 全参与；
 * package.json（含版本号）不参与；grammars/manifest.json 以归一化形态纳入——
 * 剔除 generatedAt 时间戳（唯一跨构建非稳定字段），键按字典序重排。同内容
 * 跨构建/跨版本哈希稳定，publish 门据此跳过零变化发包（阶段 4 终审后裁决）。
 */
function contentHashOf(outDir) {
  const h = createHash('sha256');
  const files = walkFiles(outDir)
    .map((f) => ({ file: f.file, rel: path.relative(outDir, f.file).split(path.sep).join('/') }))
    .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  for (const f of files) {
    // 顶层 p<N>/ 树是拆分产物（同 outDir 先 split 再全量）：不属本包，跳过（否则子包
    // package.json 版本变化污染全量 contentHash，内容去重门恒不成立）。
    if (f.rel === 'package.json' || f.rel === 'grammars/manifest.json' || /^p\d+\//.test(f.rel)) continue;
    h.update(f.rel);
    h.update('\0');
    h.update(fs.readFileSync(f.file));
    h.update('\0');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'grammars', 'manifest.json'), 'utf8'));
  delete manifest.generatedAt;
  h.update('grammars/manifest.json');
  h.update('\0');
  h.update(stableStringify(manifest));
  h.update('\0');
  return h.digest('hex').slice(0, 16);
}

/**
 * 稳定序列化（键递归排序）——内容哈希的 manifest 归一用。
 *
 * 此前用 `JSON.stringify(manifest, Object.keys(manifest).sort())`（数组 replacer）——
 * 数组 replacer 是**逐层**属性白名单：顶层键之外的嵌套对象的属性全部被过滤 →
 * manifest 的 grammars 条目实得 `{}`（条目内容根本没进哈希）→ manifest 侧变更被误判
 * 为「零变化」跳过发包，CDN 侧 manifest 陈旧（评审 minor）。
 */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/* ---------------------- class 分类 / 许可全文 / 源码随包 helpers ---------------------- */

function assertPackageClass(packageClass, label = 'packNpm') {
  if (!NPM_PACKAGE_CLASSES.includes(packageClass)) {
    throw new Error(
      `${label}: packageClass 非法: ${JSON.stringify(packageClass)}（允许 ${NPM_PACKAGE_CLASSES.join(' | ')}）`,
    );
  }
}

/** 读 JSON 文件（缺失/非法 JSON 显式报错，含生成器指引）。 */
function readJsonInput(filePath, label) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`packNpm: ${label} 缺失: ${filePath}（先跑 gen-licenses.mjs 或检查环境变量覆写）`);
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(
      `packNpm: ${label} JSON 解析失败: ${filePath}（${err instanceof Error ? err.message : String(err)}）`,
      { cause: err },
    );
  }
}

/** 读 licensesDir/index.json（Task 1 产物）：grammar → { class, license, licenseMismatch, ... } */
function loadLicenseIndex(licensesDir) {
  const indexPath = licensesDir ? path.join(licensesDir, 'index.json') : null;
  const index = readJsonInput(indexPath, '许可证索引 index.json');
  if (!Array.isArray(index?.grammars)) {
    throw new Error(`packNpm: 许可证索引结构非法（缺 grammars 数组）: ${indexPath}`);
  }
  return new Map(index.grammars.map((e) => [e.grammar, e]));
}

/** 读 core manifest（Task 1 产物）的 core 语言名集。 */
function loadCoreManifestNames(coreManifest) {
  const manifest = readJsonInput(coreManifest, 'core manifest');
  if (!Array.isArray(manifest?.grammars)) {
    throw new Error(`packNpm: core manifest 结构非法（缺 grammars 数组）: ${coreManifest}`);
  }
  const names = manifest.grammars
    .map((g) => (typeof g === 'string' ? g : g?.name))
    .filter((n) => typeof n === 'string' && n !== '');
  if (!names.length) throw new Error(`packNpm: core manifest 无语言条目: ${coreManifest}`);
  return new Set(names);
}

/**
 * 按 class 过滤 manifest 条目（单一事实源 = index.json class + core manifest）：
 *   core：仅 class=core 且在 core manifest 语言名集内（gpl/exclude 排除；两份产物漂移即抛错）；
 *   gpl：仅 class=gpl；exclude 不进任何包。
 */
function selectClassEntries({ manifestEntries, packageClass, indexByGrammar, coreNames, langs, label = 'packNpm' }) {
  assertPackageClass(packageClass, label);
  if (packageClass === 'core') {
    if (!coreNames) throw new Error(`${label}: core manifest 未加载`);
    for (const name of coreNames) {
      const idx = indexByGrammar.get(name);
      if (!idx) {
        throw new Error(`${label}: core manifest 与 index 不一致（core manifest 语言缺 index 条目: ${name}）`);
      }
      if (idx.class !== 'core') {
        throw new Error(
          `${label}: core manifest 与 index 不一致（core manifest 语言在 index 非 core: ${name}/${idx.class}）`,
        );
      }
    }
  }
  const selected = {};
  for (const [lang, entry] of Object.entries(manifestEntries)) {
    if (langs && !langs.has(lang)) continue;
    const idx = indexByGrammar.get(lang);
    if (!idx) {
      throw new Error(`${label}: manifest 语言缺许可证索引条目: ${lang}（index.json 与 manifest 不一致）`);
    }
    if (packageClass === 'core') {
      if (idx.class !== 'core') continue;
      if (!coreNames.has(lang)) {
        throw new Error(`${label}: core manifest 与 index 不一致（class=core 语言不在 core manifest: ${lang}）`);
      }
      selected[lang] = entry;
    } else if (idx.class === 'gpl') {
      selected[lang] = entry;
    }
  }
  if (!Object.keys(selected).length) {
    throw new Error(
      `${label}: ${packageClass} 类无可用 manifest 语言（manifest 共 ${Object.keys(manifestEntries).length} 条）`,
    );
  }
  if (packageClass === 'core' && !langs) {
    // core 快照须覆盖 policy 全量 core 集（减文档化无 wasm 缺口）：某个 core wasm 构建
    // 失败从 manifest 缺席时不得静默少发（验收 1「core 集与生成物一致」）。
    const gapSet = new Set(OFFLINE_NO_WASM_CORE_GAPS);
    const missing = [...indexByGrammar.values()]
      .filter((idx) => idx.class === 'core' && !gapSet.has(idx.grammar) && !selected[idx.grammar])
      .map((idx) => idx.grammar)
      .sort();
    if (missing.length) {
      throw new Error(
        `${label}: core 快照缺 policy class=core 语言 wasm（构建失败漏发；文档化缺口=${OFFLINE_NO_WASM_CORE_GAPS.join('/')}）: ${missing.join(', ')}`,
      );
    }
  }
  if (packageClass === 'gpl' && !langs) {
    // GPL 可选包须覆盖 policy 全量 class=gpl 集：某个 gpl wasm 构建失败从 manifest
    // 缺席时不得静默少发（验收 1「gpl 集与生成物一致」），点名缺件 fail-fast。
    const missing = [...indexByGrammar.values()]
      .filter((idx) => idx.class === 'gpl')
      .map((idx) => idx.grammar)
      .filter((grammar) => !selected[grammar])
      .sort();
    if (missing.length) {
      throw new Error(
        `${label}: GPL 包缺 policy class=gpl 语言 wasm（构建失败漏发，不得静默缺包）: ${missing.join(', ')}`,
      );
    }
  }
  return selected;
}

/** 固定许可/通知随包文件存在性校验（包内路径固定：包根同名文件）。 */
function resolveNoticeInputs({ thirdPartyNotices, licenseReadme, mplFile }) {
  const inputs = [
    ['THIRD_PARTY_NOTICES.md', thirdPartyNotices],
    ['LICENSE-README.md', licenseReadme],
    ['MPL-2.0.txt', mplFile],
  ];
  for (const [label, p] of inputs) {
    if (!p || !fs.existsSync(p)) throw new Error(`packNpm: ${label} 缺失: ${p}`);
  }
  return { thirdPartyNotices, licenseReadme, mplFile };
}

/** 逐语言许可全文来源解析：LICENSES/<lang>/LICENSE 必需；licenseMismatch 另一并取 canonical 伴生全文。 */
function licenseEntriesFor({ selectedEntries, licensesDir, indexByGrammar, packageClass, label = 'packNpm' }) {
  if (!licensesDir || !fs.existsSync(licensesDir)) {
    throw new Error(`${label}: 许可证目录缺失: ${licensesDir}（先跑 gen-licenses.mjs 或设 VV_NPM_LICENSES_DIR）`);
  }
  const out = [];
  for (const lang of Object.keys(selectedEntries).sort()) {
    const idx = indexByGrammar.get(lang);
    const dir = path.join(licensesDir, lang);
    const licenseSrc = path.join(dir, 'LICENSE');
    if (!fs.existsSync(licenseSrc)) {
      throw new Error(`${label}: ${lang} 许可全文缺失: ${licenseSrc}（先跑 gen-licenses.mjs 或检查 VV_NPM_LICENSES_DIR）`);
    }
    let canonicalSrc = null;
    const localCanonical = path.join(dir, 'LICENSE-canonical.txt');
    if (fs.existsSync(localCanonical)) canonicalSrc = localCanonical;
    else if (idx.licenseMismatch) {
      throw new Error(
        `${label}: ${lang} licenseMismatch 缺 canonical 伴生全文: ${localCanonical}（index.canonicalCompanionFile=${idx.canonicalCompanionFile ?? 'null'}；先跑 gen-licenses.mjs 或检查 VV_NPM_LICENSES_DIR）`,
      );
    }
    const localCopyright = path.join(dir, 'COPYRIGHT');
    const copyrightSrc = fs.existsSync(localCopyright) ? localCopyright : null;
    if (packageClass === 'gpl' && (typeof idx.license !== 'string' || idx.license.trim() === '')) {
      throw new Error(`${label}: gpl 语言缺 policy license: ${lang}`);
    }
    out.push({ lang, idx, licenseSrc, canonicalSrc, copyrightSrc });
  }
  return out;
}

function licenseRelFiles(lic) {
  const files = [`LICENSES/${lic.lang}/LICENSE`];
  if (lic.canonicalSrc) files.push(`LICENSES/${lic.lang}/LICENSE-canonical.txt`);
  if (lic.copyrightSrc) files.push(`LICENSES/${lic.lang}/COPYRIGHT`);
  return files;
}

/** 包根 GRAMMAR_LICENSES.md：仅本包语言行、指向包内 LICENSES/<lang>/（不列其它 class 语言）。 */
function renderGrammarLicensesMd(licenseEntries, packageClass) {
  const intro =
    packageClass === 'gpl'
      ? 'GPL 可选包 grammar 许可证索引：各语言许可全文见 `LICENSES/<grammar>/`，对应源码见 `SOURCE/` 与 `SOURCE-MANIFEST.json`。'
      : 'core 包 grammar 许可证索引：各语言许可全文见 `LICENSES/<grammar>/`。';
  const rows = licenseEntries.map((lic) => {
    const e = lic.idx;
    const files = licenseRelFiles(lic).join(' + ');
    const mismatch = e.licenseMismatch ? 'mismatch（canonical 伴生全文见 LICENSE-canonical.txt）' : '—';
    return `| ${lic.lang} | ${e.class} | ${e.license ?? '—'} | ${files} | ${e.licenseSource ?? '—'} | ${mismatch} |`;
  });
  const notes = [];
  if (licenseEntries.some((lic) => lic.idx.canonicalCopyrightPlaceholder)) {
    notes.push(
      'canonical 标准模板（MIT/ISC/MIT-0/BSD 等）保留版权占位行 `<year> <copyright holders>`，不臆造版权人；' +
        '包内 `LICENSES/<grammar>/COPYRIGHT`（如可得）与仓库 `server/grammar-licenses/index.json` 记录上游版权行/作者/来源。',
    );
  }
  if (licenseEntries.some((lic) => lic.idx.upstreamSource)) {
    notes.push('逐语言上游 URL/commit 见 `LICENSES/README.md` 的 upstream 列与 `LICENSES/<grammar>/COPYRIGHT`。');
  }
  return [
    '# Grammar Licenses',
    '',
    intro,
    '策略单源：仓库 `tools/grammar-builder/grammar-policy.json`；本文件由 `pack-npm.mjs` 按本包语言生成。',
    `覆盖 ${licenseEntries.length} 个 grammar。`,
    ...(notes.length > 0 ? ['', ...notes] : []),
    '',
    '| grammar | class | license | files | license source | mismatch |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

/** 许可族归类（用于 GPL 包按实际语言动态分组说明；不硬编码语言名） */
function licenseFamilyOf(license) {
  const raw = typeof license === 'string' ? license.trim() : '';
  if (/^AGPL/i.test(raw)) return 'AGPL-3.0';
  if (/^LGPL/i.test(raw)) return 'LGPL-2.1';
  if (/^GPL/i.test(raw) || /^GNU GPL/i.test(raw) || /^GPLv3/i.test(raw)) return 'GPL-3.0';
  if (/^EUPL/i.test(raw)) return 'EUPL-1.2';
  return raw !== '' ? raw : 'UNKNOWN';
}

/** 包内 LICENSES/README.md：多许可声明 + 逐语言明细（GPL 包亦为 package.json license 字段指向文件）。 */
export function renderLicensesReadme(licenseEntries, packageClass, upstreamByLang = null) {
  const rows = licenseEntries.map((lic) => {
    const e = lic.idx;
    const files = licenseRelFiles(lic).join('<br>');
    const upstream = upstreamByLang?.get(lic.lang) ?? e.upstreamSource ?? null;
    const upCell = upstream
      ? `${upstream.url ?? upstream.git}@${upstream.commit ?? upstream.rev}${upstream.subpath ? ` (${upstream.subpath})` : ''}`
      : '—';
    const canonicalNote = e.canonicalCopyrightPlaceholder ? '是（模板含版权占位符，见 COPYRIGHT）' : '否';
    return `| ${lic.lang} | ${e.class} | ${e.license ?? '—'} | ${e.declaredLicense || '—'} | ${
      e.licenseMismatch ? '是（附 LICENSE-canonical.txt）' : '否'
    } | ${canonicalNote} | ${files} | ${upCell} |`;
  });
  const lines = [
    '# Grammar Licenses（包内许可全文目录）',
    '',
    packageClass === 'gpl'
      ? '本包为 GPL 可选 grammar 包（class=gpl），**按语言分别许可**（多许可并存：GPL/AGPL/LGPL/EUPL 及与上游声明不一致按更严格口径归档的语言）。各语言上游许可全文位于 `LICENSES/<grammar>/LICENSE`；上游许可文本与 policy 许可不一致或非全文时（licenseMismatch），另附 policy 对应 SPDX 许可的 canonical 全文 `LICENSES/<grammar>/LICENSE-canonical.txt`；可得时另附 `COPYRIGHT`（版权行/作者/上游 URL@commit）。'
      : '本包为 core grammar 包（宽松/MPL 许可），按语言分别许可。各语言许可全文位于 `LICENSES/<grammar>/LICENSE`；licenseMismatch 语言另附 canonical 全文 `LICENSES/<grammar>/LICENSE-canonical.txt`；可得时另附 `COPYRIGHT`（版权行/作者/上游 URL@commit）。',
    '',
    'canonical 标准模板（MIT/ISC/MIT-0/BSD 等）保留版权占位行 `<year> <copyright holders>`（不臆造版权人）；`COPYRIGHT` 与仓库 `server/grammar-licenses/index.json` 记录上游版权行/作者/来源 URL 与 pin commit（可得时）。`canonicalCompanionFile`/`canonicalTemplateFile` 字段语义见仓库 index.json。',
    '',
    '| grammar | class | license | declared | licenseMismatch | canonical 占位符 | files | upstream |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ];
  if (packageClass === 'gpl') {
    const groups = new Map();
    for (const lic of licenseEntries) {
      const family = licenseFamilyOf(lic.idx.license);
      const list = groups.get(family) ?? [];
      list.push(lic.lang);
      groups.set(family, list);
    }
    const groupList = [...groups.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([family, langs]) => `${family}（${langs.sort().join('、')}）`);
    lines.push(
      '## 许可族与特别说明',
      '',
      `- 本包按语言分别许可，实际许可族：${groupList.length > 0 ? groupList.join('；') : '—'}。各语言许可全文见对应 \`LICENSES/<grammar>/\`（含 licenseMismatch 的 canonical 伴生全文）；按相应许可提供对应源码，未加额外限制。`,
      '- 对应源码：`SOURCE/<grammar>/`（上游 pin commit 源树整树，构建输入）与 `SOURCE/BUILDING.md`（构建管线、工具链版本来源与编译参数）；机器可读映射 `SOURCE-MANIFEST.json`（wasm sha256 ↔ 源码路径 ↔ 上游 URL/commit ↔ 许可）。',
      ...(groups.has('AGPL-3.0')
        ? [
            `- AGPL-3.0（${groups.get('AGPL-3.0').slice().sort().join('、')}）：适用 AGPLv3 网络条款说明——若经网络向用户提供修改后的程序，须向这些用户提供对应源码；本包当前仅用于前端高亮，不进入 server 库。`,
          ]
        : []),
      ...(groups.has('LGPL-2.1')
        ? [
            `- LGPL-2.1（${groups.get('LGPL-2.1').slice().sort().join('、')}）：wasm 以独立文件运行时加载、可替换；重建/替换方法见 \`SOURCE/BUILDING.md\`（不进入 server 库，避免静态组合重链接义务）。`,
          ]
        : []),
      ...(groups.has('EUPL-1.2')
        ? [
            `- EUPL-1.2（${groups.get('EUPL-1.2').slice().sort().join('、')}）：按 EUPL 提供对应源码并注明修改（本包源码为上游 pin 原样，未修改）。`,
          ]
        : []),
      '- `MPL-2.0.txt` 与 `LICENSE-README.md` 为随包附带的 MPL-2.0 全文及 helix 查询资产修改声明；`THIRD_PARTY_NOTICES.md` 为第三方组件可读索引。',
      '',
    );
  } else {
    lines.push(
      '## 特别说明',
      '',
      '- `MPL-2.0.txt` 与 `LICENSE-README.md` 随包附带 MPL-2.0 全文及 helix 查询资产修改声明。',
      '- `THIRD_PARTY_NOTICES.md` 为第三方组件可读索引；`GRAMMAR_LICENSES.md` 为指向本目录的包内许可索引。',
      '',
    );
  }
  return lines.join('\n');
}

/** 解析 gen-sources 产物 languages.toml 的 [[grammar]] source（git/rev/subpath）→ Map<name, ...>。 */
function loadGrammarSources(languagesToml, label = 'packNpm') {
  if (!languagesToml || !fs.existsSync(languagesToml)) {
    throw new Error(
      `${label}: languages.toml 缺失: ${languagesToml}（gpl 包 SOURCE-MANIFEST 需要上游 URL/commit——先跑 gen-sources 或设 VV_LANGUAGES_TOML）`,
    );
  }
  let doc;
  try {
    doc = parseToml(fs.readFileSync(languagesToml, 'utf8'));
  } catch (err) {
    throw new Error(
      `${label}: languages.toml 解析失败: ${languagesToml}（${err instanceof Error ? err.message : String(err)}）`,
      { cause: err },
    );
  }
  const map = new Map();
  for (const g of doc.grammar ?? []) {
    if (!g || typeof g.name !== 'string') continue;
    const src = g.source ?? {};
    if (typeof src.git !== 'string' || typeof src.rev !== 'string') continue;
    map.set(g.name, {
      git: src.git,
      rev: src.rev,
      subpath: typeof src.subpath === 'string' ? src.subpath : '',
    });
  }
  return map;
}

function resolveGplUpstreams({ languagesToml, licenseEntries, label = 'packNpm' }) {
  const sources = loadGrammarSources(languagesToml, label);
  const out = new Map();
  const missing = [];
  for (const lic of licenseEntries) {
    const s = sources.get(lic.lang);
    if (!s) missing.push(lic.lang);
    else out.set(lic.lang, s);
  }
  if (missing.length) {
    throw new Error(
      `${label}: SOURCE-MANIFEST 缺上游 URL/commit（languages.toml 无 [[grammar]] source）: ${missing.join(', ')}`,
    );
  }
  return out;
}

function copyLicenseFiles({ licenseEntries, outDir }) {
  for (const lic of licenseEntries) {
    const destDir = path.join(outDir, 'LICENSES', lic.lang);
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(lic.licenseSrc, path.join(destDir, 'LICENSE'));
    if (lic.canonicalSrc) fs.copyFileSync(lic.canonicalSrc, path.join(destDir, 'LICENSE-canonical.txt'));
    if (lic.copyrightSrc) fs.copyFileSync(lic.copyrightSrc, path.join(destDir, 'COPYRIGHT'));
  }
}

function copyGplSources({ licenseEntries, grammarSourcesDir, outDir, label = 'packNpm' }) {
  if (!grammarSourcesDir || !fs.existsSync(grammarSourcesDir)) {
    throw new Error(`${label}: GPL 源码树根缺失: ${grammarSourcesDir}（先跑 build.mjs --fetch 或设 VV_GRAMMAR_SOURCES）`);
  }
  for (const lic of licenseEntries) {
    const src = path.join(grammarSourcesDir, lic.lang);
    if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) {
      throw new Error(
        `${label}: GPL 源码树缺失: ${src}（先跑 build.mjs --fetch --languages ${lic.lang} 或设 VV_GRAMMAR_SOURCES）`,
      );
    }
    fs.cpSync(src, path.join(outDir, 'SOURCE', lic.lang), { recursive: true, dereference: true });
  }
}

function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

/** tree-sitter-cli 声明版本（版本来源 = 仓库 package.json devDependencies；无则 unknown）。 */
function treeSitterCliVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const v = pkg?.devDependencies?.['tree-sitter-cli'];
    return typeof v === 'string' && v !== '' ? v : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** SOURCE/BUILDING.md：构建脚本路径、工具链版本来源与编译参数（重建 GPL wasm 所需说明）。 */
function renderBuildingMd({ licenseEntries, upstreamByLang }) {
  const langList = licenseEntries.map((l) => l.lang).join(', ');
  const upstreamRows = licenseEntries.map((lic) => {
    const up = upstreamByLang?.get(lic.lang) ?? lic.idx.upstreamSource ?? null;
    if (!up) return `| ${lic.lang} | — | — | — |`;
    return `| ${lic.lang} | ${up.url ?? up.git} | ${up.commit ?? up.rev} | ${up.subpath || '—'} |`;
  });
  return [
    '# Building the GPL grammar wasm from SOURCE/',
    '',
    `本包 GPL 语言：${langList}。\`SOURCE/<grammar>/\` 为对应上游 pin commit 源树整树（未修改），pin 映射见 \`SOURCE-MANIFEST.json\`。`,
    '',
    '## 构建管线（vviewer 仓库 tools/grammar-builder/）',
    '',
    '- `tools/grammar-builder/gen-sources.mjs`：从 helix pin（`tools/grammar-builder/helix-pin.json`）生成 `languages.toml`、`build-list.json` 与查询/主题资产',
    '- `tools/grammar-builder/build.mjs`：`--fetch` 按 `languages.toml` 的 `[[grammar]]` git+rev 浅取源树；`--self-build` 编译 wasm（C 外置 scanner 走 tree-sitter-cli，C++ 外置 scanner 走 cxx 两步自建通道）',
    '- `tools/grammar-builder/gen-licenses.mjs`：按 `tools/grammar-builder/grammar-policy.json` 生成 `GRAMMAR_LICENSES.md`、`server/grammar-licenses/` 与 `server/grammars-core-manifest.json`',
    '- `tools/grammar-builder/shim/cxx-runtime-shim.cc`：C++ 外置 scanner cxx 通道的运行时微量 shim（源码入库）',
    '',
    '## 工具链版本来源',
    '',
    `- tree-sitter-cli：vviewer 仓库 \`package.json\` devDependencies 声明 \`"tree-sitter-cli": "${treeSitterCliVersion()}"\`；构建钉定仓库内 \`node_modules/.bin/tree-sitter\`（裸 PATH 可能命中不兼容旧版）`,
    '- wasi-sdk：由 tree-sitter-cli 0.27 首次构建时自动下载解压到 `~/.cache/tree-sitter/wasi-sdk`（版本随 tree-sitter-cli 发布；可用 `TREE_SITTER_WASI_SDK_PATH` 覆写）',
    '- binaryen：同上自动下载到 `~/.cache/tree-sitter/binaryen`（提供 `wasm-opt`；可用 `TREE_SITTER_BINARYEN_PATH` 覆写）',
    '',
    '## 编译参数',
    '',
    '- C 外置 scanner：`tree-sitter build --wasm`（cli ≥0.26 免 emcc，使用同源 wasi-sdk/binaryen）',
    '- C++ 外置 scanner（两步，`build.mjs` cxx 通道）：先单独编译 shim，再与 `parser.c`/scanner 链接（`<c_symbol>` 为 manifest 的 cSymbol，如 `tree_sitter_jq`）；随后 `wasm-opt -Os` 与建后 import 白名单门禁（完整参数以 `build.mjs` 为准）：',
    '  ```bash',
    '  clang --target=wasm32-wasip1 -c -o <out>.shim.o -fPIC -fno-exceptions -Os shim/cxx-runtime-shim.cc',
    '  clang --target=wasm32-wasip1 -o <out>.tmp.wasm -fPIC -shared --no-wasm-opt -Os \\',
    '    -Wl,--export=<c_symbol> -Wl,--export=__wasm_call_ctors -Wl,--allow-undefined -Wl,--no-entry \\',
    '    -nostdlib -fno-exceptions -fvisibility=hidden -I . parser.c <scanner.cc|cpp> <out>.shim.o',
    '  wasm-opt -Os <out>.tmp.wasm -o <out>.tmp.wasm && mv <out>.tmp.wasm <out>.wasm',
    '  ```',
    '',
    '## 重建步骤（在解包后的 SOURCE/ 目录执行）',
    '',
    '`SOURCE/package.json` 声明构建脚本依赖（`smol-toml`、`tree-sitter-cli`、`web-tree-sitter`，版本与 vviewer 发版仓库一致），`SOURCE/packages/vviewer-highlight/package.json` 供 `build.mjs` 定位运行时 wasm。',
    '',
    '```bash',
    'pnpm install',
    'node tools/grammar-builder/gen-sources.mjs',
    'node tools/grammar-builder/build.mjs --fetch --languages ' + langList.replace(/, /g, ','),
    'node tools/grammar-builder/build.mjs --self-build --languages ' + langList.replace(/, /g, ','),
    '```',
    '',
    '离线重建：可将 `SOURCE/<grammar>/` 放回 `tools/grammar-builder/out/grammars/<grammar>/` 后跳过 `--fetch`。',
    '',
    '## 上游 pin',
    '',
    '| grammar | upstream git | commit | subpath |',
    '| --- | --- | --- | --- |',
    ...upstreamRows,
    '',
  ].join('\n');
}

/** SOURCE-MANIFEST.json：wasm sha256 ↔ 源码路径 ↔ 上游 URL/commit ↔ 许可。 */
function renderSourceManifest({ licenseEntries, upstreamByLang, grammarsDir, selectedEntries }) {
  return {
    schemaVersion: 1,
    note: 'GPL 可选包源码对应清单：wasm sha256 ↔ 源码路径 ↔ 上游 URL/commit ↔ license（由 pack-npm.mjs 生成）',
    grammars: licenseEntries.map((lic) => {
      const lang = lic.lang;
      const manifestEntry = selectedEntries[lang];
      const up = upstreamByLang.get(lang);
      return {
        grammar: lang,
        wasm: { file: `grammars/${manifestEntry.file}`, sha256: sha256File(path.join(grammarsDir, manifestEntry.file)) },
        source: {
          dir: `SOURCE/${lang}`,
          upstream: { url: up.git, commit: up.rev, subpath: up.subpath },
        },
        license: {
          spdx: lic.idx.license,
          declared: lic.idx.declaredLicense || null,
          mismatch: Boolean(lic.idx.licenseMismatch),
          licenseSource: lic.idx.licenseSource ?? null,
          files: licenseRelFiles(lic),
        },
      };
    }),
  };
}

/** 解析 .scm 头部 `; inherits: a, b` 指令（与 ctx core-parse parseHeader 同语义：仅头部注释区）。 */
function parseQueryInheritsText(text) {
  if (typeof text !== 'string') return [];
  const parents = [];
  let headerEnded = false;
  for (const line of text.split('\n')) {
    if (!headerEnded) {
      const trimmed = line.trim();
      if (trimmed === '') continue;
      if (trimmed.startsWith(';')) {
        const match = /^;\s*inherits\s*:\s*(.+)$/i.exec(trimmed);
        if (match) {
          for (const part of match[1].split(',')) {
            const name = part.trim();
            if (name !== '') parents.push(name);
          }
        }
        continue;
      }
      headerEnded = true;
    }
  }
  return parents;
}

function readQueryInheritsOf(lang, queriesDir) {
  const dir = path.join(queriesDir, lang);
  const read = (name) => {
    try {
      return fs.readFileSync(path.join(dir, name), 'utf8');
    } catch {
      return undefined;
    }
  };
  const highlights = parseQueryInheritsText(read('highlights.scm'));
  const injections = parseQueryInheritsText(read('injections.scm'));
  const tags = parseQueryInheritsText(read('tags.scm'));
  const primary = highlights.length > 0 ? highlights : injections;
  return [...new Set([...primary, ...tags])];
}

/**
 * grammar → 查询目录名候选（`languages.toml` 的 `[[language]]` 映射：helix 查询树按
 * language 名存放，grammar 名常与之不同，如 jinja2←jinja/nunjucks、proto←protobuf、
 * markdown_inline←markdown.inline）。文件缺失/无 [[language]] 时返回空表，调用方回落
 * 同名目录（测试/精简夹具兼容）。
 */
export function loadQueryDirAliases(languagesToml) {
  const map = new Map();
  if (!languagesToml || !fs.existsSync(languagesToml)) return map;
  let doc;
  try {
    doc = parseToml(fs.readFileSync(languagesToml, 'utf8'));
  } catch {
    return map;
  }
  for (const lang of doc.language ?? []) {
    if (!lang || typeof lang.name !== 'string' || lang.name === '') continue;
    const grammar = typeof lang.grammar === 'string' && lang.grammar !== '' ? lang.grammar : lang.name;
    const list = map.get(grammar) ?? [];
    if (!list.includes(lang.name)) list.push(lang.name);
    map.set(grammar, list);
  }
  return map;
}

/** 语言 grammar 的查询目录种子：[grammar, ...languages.toml 别名语言名]（去重）。 */
export function queryDirSeedsFor(lang, aliases) {
  const mapped = aliases?.get(lang) ?? [];
  const out = new Set([lang]);
  for (const dir of mapped) out.add(dir);
  return [...out];
}

/**
 * 语言查询 inherits 闭包（含自身）：递归展开 highlights/injections/tags 声明的父查询目录，
 * 仅收存在目录的项（缺父目录忽略）；拆分模式把闭包随语言装入同一子包（自包含，不依赖其它子包）。
 */
export function queryClosureForLang(lang, queriesDir, cache = new Map()) {
  if (cache.has(lang)) return cache.get(lang);
  const closure = new Set();
  const queue = [lang];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || !current.trim() || current.includes('/') || current.includes('\\') || current.includes('..')) {
      continue;
    }
    if (closure.has(current)) continue;
    const dir = path.join(queriesDir, current);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    closure.add(current);
    for (const parent of readQueryInheritsOf(current, queriesDir)) {
      if (!closure.has(parent)) queue.push(parent);
    }
  }
  cache.set(lang, closure);
  return closure;
}

/**
 * 只读输入探测：packNpm / packNpmSplit 共享的校验与 manifest 读取（不写任何盘）。
 * 错误语义与消息与单包同源同序（grammarsDir → 无 wasm → manifest → 引用悬空 → queriesDir → license）。
 */
function probeInputs({ grammarsDir, queriesDir }) {
  if (!grammarsDir || !fs.existsSync(grammarsDir)) throw new Error(`packNpm: grammarsDir 不存在: ${grammarsDir}`);
  const allWasmFiles = fs.readdirSync(grammarsDir).filter((f) => f.endsWith('.wasm')).sort();
  if (!allWasmFiles.length) throw new Error(`packNpm: grammarsDir 无 *.wasm: ${grammarsDir}`);
  const manifestIn = path.join(grammarsDir, 'manifest.json');
  if (!fs.existsSync(manifestIn)) throw new Error(`packNpm: manifest.json 缺失: ${manifestIn}（先跑 build.mjs --self-build？）`);
  const manifest = JSON.parse(fs.readFileSync(manifestIn, 'utf8'));
  const manifestEntries = manifest.grammars ?? {};
  const dangling = Object.values(manifestEntries).map((e) => e.file).filter((f) => !allWasmFiles.includes(f));
  if (dangling.length) throw new Error(`packNpm: manifest 引用的 wasm 缺失: ${dangling.join(', ')}（清单与目录不一致）`);
  if (!queriesDir || !fs.existsSync(queriesDir)) throw new Error(`packNpm: queriesDir 不存在: ${queriesDir}`);
  return { allWasmFiles, manifest, manifestEntries };
}

/**
 * 布局组装核：packNpm（全量）与 packNpmSplit（语言子集）共用，抽公共函数不复制实现。
 * langs: undefined = 全量（单包语义逐字节不变）；Set = 语言子集（拆分子包——仅本包 wasm +
 * queries/<lang>/ 及其 inherits 闭包父查询目录 + manifest 本包条目；语言条目与其 wasm/闭包恒同包）。
 * 返回 { files, bytes, contentHash }——files/bytes 覆盖包内全部文件，Task 5 publish job 用于发布日志。
 * 残包拦截：grammarsDir 缺失/无 wasm/manifest 缺失/manifest 引用悬空/queriesDir 缺失/
 * name|version|outDir 缺失/装箱语言不在 manifest 中/许可索引或 core manifest 缺失，任一命中即抛错
 * （publish 前即失败，不产出不完整包）。
 */
function packNpmCore({
  grammarsDir,
  queriesDir,
  outDir,
  name,
  version,
  repoPkgJson = resolvePathsFrom().repoPkgJson,
  licensesDir = resolvePathsFrom().licensesDir,
  coreManifest = resolvePathsFrom().coreManifest,
  grammarSourcesDir = resolvePathsFrom().grammarSourcesDir,
  languagesToml = resolvePathsFrom().languagesToml,
  thirdPartyNotices = resolvePathsFrom().thirdPartyNotices,
  licenseReadme = resolvePathsFrom().licenseReadme,
  mplFile = resolvePathsFrom().mplFile,
  packageClass = 'core',
  langs,
  description,
  gplLimitBytes = DEFAULT_GPL_LIMIT_BYTES,
  licenseDirLimitBytes = LICENSE_DIR_LIMIT_BYTES,
}) {
  assertPackageClass(packageClass);
  const { allWasmFiles, manifest, manifestEntries } = probeInputs({ grammarsDir, queriesDir });
  if (!outDir) throw new Error('packNpm: outDir 必填');
  if (!name || !version) throw new Error('packNpm: name 与 version 必填');
  // outDir fail-fast（ledger H8）：已含打包产物（上次运行的 package.json）时拒跑——
  // 脚本不清理既有内容，陈旧混包（新旧 wasm/queries 混杂）是最危险的失败形态
  if (fs.existsSync(path.join(outDir, 'package.json'))) {
    throw new Error(`packNpm: outDir 非空（已含打包产物）：请清空或换目录: ${outDir}`);
  }
  if (langs) {
    const missing = [...langs].filter((lang) => !manifestEntries[lang]);
    if (missing.length) throw new Error(`packNpm: 装箱语言不在 manifest 中: ${missing.join(', ')}（装箱单与清单不一致）`);
  }
  // 写盘前完成全部分类/许可/源码校验（fail-fast 不产出残包）
  const indexByGrammar = loadLicenseIndex(licensesDir);
  const coreNames = packageClass === 'core' ? loadCoreManifestNames(coreManifest) : null;
  const selectedEntries = selectClassEntries({
    manifestEntries,
    packageClass,
    indexByGrammar,
    coreNames,
    langs,
  });
  const licenseEntries = licenseEntriesFor({ selectedEntries, licensesDir, indexByGrammar, packageClass });
  const notices = resolveNoticeInputs({ thirdPartyNotices, licenseReadme, mplFile });
  const queryAliases = loadQueryDirAliases(languagesToml);
  let upstreamByLang = null;
  if (packageClass === 'gpl') {
    upstreamByLang = resolveGplUpstreams({ languagesToml, licenseEntries });
    for (const lic of licenseEntries) {
      const src = grammarSourcesDir ? path.join(grammarSourcesDir, lic.lang) : '';
      if (!grammarSourcesDir || !fs.existsSync(src) || !fs.statSync(src).isDirectory()) {
        throw new Error(
          `packNpm: GPL 源码树缺失: ${src || grammarSourcesDir}（先跑 build.mjs --fetch --languages ${lic.lang} 或设 VV_GRAMMAR_SOURCES）`,
        );
      }
    }
  } else if (languagesToml && fs.existsSync(languagesToml)) {
    // core 包若在位 languages.toml 则填 LICENSES/README 的 upstream 列（缺失不致命）
    upstreamByLang = loadGrammarSources(languagesToml);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const pkgGrammars = path.join(outDir, 'grammars');
  fs.mkdirSync(pkgGrammars, { recursive: true });
  const selectedWasm = new Set(Object.values(selectedEntries).map((e) => e.file));
  const wasmFiles = allWasmFiles.filter((f) => selectedWasm.has(f));
  for (const f of wasmFiles) fs.copyFileSync(path.join(grammarsDir, f), path.join(pkgGrammars, f));
  // manifest 移入 grammars/（与 wasm 同目录）并逐条注入 base；顶层元数据原样保留；
  // 条目键序保持 manifest 原序（contentHashOf 归一化只重排顶层键，grammars 内序参与哈希）
  const packedManifest = {
    ...manifest,
    grammars: Object.fromEntries(Object.entries(selectedEntries).map(([lang, e]) => [lang, { ...e, base: MANIFEST_ENTRY_BASE }])),
  };
  const manifestOut = path.join(pkgGrammars, 'manifest.json');
  fs.writeFileSync(manifestOut, JSON.stringify(packedManifest, null, 2) + '\n');
  // queries 拷贝：仅 .scm（ledger H8——queries/ 混入的非 scm 资产不进包）；目录层级保持。
  // 拆分/gpl = 仅本包语言目录逐个拷（无 queries 目录的语言合法跳过）；
  // core 单包 = 整树减去 gpl/exclude 语言目录（保留继承辅助目录，但不泄漏 copyleft 查询）
  const scmFilter = (src) => fs.statSync(src).isDirectory() || src.endsWith('.scm');
  if (langs || packageClass === 'gpl') {
    const langList = langs ? [...langs].sort() : licenseEntries.map((l) => l.lang).sort();
    const queryDirs = new Set();
    const closureCache = new Map();
    for (const lang of langList) {
      if (!selectedEntries[lang]) continue;
      for (const seed of queryDirSeedsFor(lang, queryAliases)) {
        for (const dirName of queryClosureForLang(seed, queriesDir, closureCache)) queryDirs.add(dirName);
      }
    }
    for (const dirName of [...queryDirs].sort()) {
      const srcDir = path.join(queriesDir, dirName);
      if (fs.existsSync(srcDir) && fs.statSync(srcDir).isDirectory()) {
        fs.cpSync(srcDir, path.join(outDir, 'queries', dirName), { recursive: true, filter: scmFilter, dereference: true });
      }
    }
  } else {
    const excludedQueryDirs = new Set();
    for (const [grammar, idx] of indexByGrammar) {
      if (idx.class === 'core') continue;
      // gpl/exclude 语法名本身 + 其别名语言查询目录（jinja2 的 jinja/nunjucks 等）
      // 一并排除：core 包不得泄漏 copyleft 语言的查询资产。
      excludedQueryDirs.add(grammar);
      for (const dirName of queryDirSeedsFor(grammar, queryAliases)) excludedQueryDirs.add(dirName);
    }
    const qRoot = path.resolve(queriesDir);
    const filter = (src) => {
      const rel = path.relative(qRoot, path.resolve(src));
      if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        const first = rel.split(path.sep)[0];
        if (first && excludedQueryDirs.has(first)) return false;
      }
      return scmFilter(src);
    };
    fs.cpSync(queriesDir, path.join(outDir, 'queries'), { recursive: true, filter, dereference: true });
  }
  // 固定许可/通知文件（包内路径固定）
  fs.copyFileSync(notices.thirdPartyNotices, path.join(outDir, 'THIRD_PARTY_NOTICES.md'));
  fs.copyFileSync(notices.licenseReadme, path.join(outDir, 'LICENSE-README.md'));
  fs.copyFileSync(notices.mplFile, path.join(outDir, 'MPL-2.0.txt'));
  // 逐语言许可全文（+ mismatch canonical 伴生全文）与包内许可索引
  copyLicenseFiles({ licenseEntries, outDir });
  fs.mkdirSync(path.join(outDir, 'LICENSES'), { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'LICENSES', 'README.md'),
    renderLicensesReadme(licenseEntries, packageClass, upstreamByLang),
  );
  fs.writeFileSync(path.join(outDir, 'GRAMMAR_LICENSES.md'), renderGrammarLicensesMd(licenseEntries, packageClass));
  // GPL 单包：对应源码整树 + 构建说明 + 机器可读清单（GPLv3 §6(d) 同包提供源码）
  if (packageClass === 'gpl') {
    copyGplSources({ licenseEntries, grammarSourcesDir, outDir });
    fs.writeFileSync(path.join(outDir, 'SOURCE', 'BUILDING.md'), renderBuildingMd({ licenseEntries, upstreamByLang }));
    fs.writeFileSync(
      path.join(outDir, 'SOURCE-MANIFEST.json'),
      JSON.stringify(renderSourceManifest({ licenseEntries, upstreamByLang, grammarsDir, selectedEntries }), null, 2) + '\n',
    );
  }

  // README（npm 页）：包级说明（布局契约/CDN 引用/配套运行时），源 GRAMMARS-NPM-README.md。
  // 参与内容哈希——README 变更即触发该包随 tag 发新版本（与 pack-packages 同口径）。
  fs.copyFileSync(path.join(here, 'GRAMMARS-NPM-README.md'), path.join(outDir, 'README.md'));

  // 体积硬门（spec §8，写盘后按实际字节复核；超限清理 outDir 不残留残包）：
  // ① 所有 grammar 包（core 单包/拆分子包/gpl）LICENSES 目录 ≤10MiB；
  // ② GPL 可选单包（含 SOURCE/ 源码）解包总字节 ≤50MiB（不含 package.json 元数据）。
  const licenseDirBytes = walkFiles(path.join(outDir, 'LICENSES')).reduce((sum, f) => sum + f.bytes, 0);
  if (licenseDirBytes > licenseDirLimitBytes) {
    fs.rmSync(outDir, { recursive: true, force: true });
    throw new Error(
      `packNpm: 许可目录超限（spec §8 ≤10MiB）：LICENSES ${(licenseDirBytes / 1024 / 1024).toFixed(2)}MB > ${(licenseDirLimitBytes / 1024 / 1024).toFixed(2)}MB`,
    );
  }
  if (packageClass === 'gpl') {
    const gplBytes = walkFiles(outDir).reduce(
      (sum, f) => (path.relative(outDir, f.file) === 'package.json' ? sum : sum + f.bytes),
      0,
    );
    if (gplBytes > gplLimitBytes) {
      fs.rmSync(outDir, { recursive: true, force: true });
      throw new Error(
        `packNpm: GPL 可选包解包体积超限（spec §8 ≤50MiB，含 SOURCE/ 源码）：${(gplBytes / 1024 / 1024).toFixed(2)}MB > ${(gplLimitBytes / 1024 / 1024).toFixed(2)}MB`,
      );
    }
  }

  const repository = readRepository(repoPkgJson);
  const contentHash = contentHashOf(outDir);
  const pkg = {
    name,
    version,
    private: false,
    files: packageClass === 'gpl' ? [...NPM_GPL_FILES_FIELD] : [...NPM_FILES_FIELD],
    ...(repository ? { repository } : {}),
    license: packageClass === 'gpl' ? 'SEE LICENSE IN LICENSES/README.md' : 'SEE LICENSE IN GRAMMAR_LICENSES.md',
    description:
      description ??
      (packageClass === 'gpl'
        ? 'vviewer grammar wasm GPL 可选包（copyleft 可选语言，随附许可全文与对应源码）'
        : 'vviewer grammar wasm core 集（宽松/MPL 许可，自建，manifest+queries+许可全文）'),
    contentHash,
  };
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

  // 统计面同样排除同 outDir 下其它包的拆分产物 p<N>/（files/bytes 只计本包文件）
  const packageFiles = walkFiles(outDir).filter(
    (f) => !/^p\d+\//.test(path.relative(outDir, f.file).split(path.sep).join('/')),
  );
  const bytes = packageFiles.reduce((s, f) => s + f.bytes, 0);
  return { files: packageFiles.length, bytes, contentHash };
}

/**
 * 单包打包（缺省模式，行为逐字节不变——Task 5 publish job 全量包沿用）。
 */
export function packNpm(opts) {
  return packNpmCore(opts);
}

/**
 * 拆分模式（spec C：jsdelivr 按包 150MB 准入 403 → 体积均衡拆子包恢复默认全球档可用）。
 * first-fit-decreasing 体积均衡装箱——按语言载荷（wasm + 其 queries 目录全部 .scm）降序
 * 逐语言放入首个能容纳的子包，放不下开新包（包数 N 最小化由 FFD 近似达成，不追求最优装箱
 * NP 完全解）。子包落 outDir/p<i>/，包名 `${name}-p${i}`（i 从 1），每包布局与单包契约同构。
 * 门禁两段（spec C 拍板）：
 *   ①单件前提——单语言载荷 > packLimitBytes 整体抛错（装箱前逐语言预检，fail-fast 不产任何包：
 *     独占成包放行即破门禁本意——门禁保护的是镜像站低准入线，60MB 独占包照样超限）；
 *   ②装箱门禁——每包解包总字节（wasm+queries+manifest+license+README）≤ packLimitBytes，
 *     写盘后实走复核（FFD 按载荷装箱不含包级固定开销，复核兜底硬门）。
 * 返回 [{ outDir, name, contentHash, bytes, langs }]（langs 字典序）。
 */
export function packNpmSplit({
  grammarsDir,
  queriesDir,
  outDir,
  name,
  version,
  repoPkgJson = resolvePathsFrom().repoPkgJson,
  licensesDir = resolvePathsFrom().licensesDir,
  coreManifest = resolvePathsFrom().coreManifest,
  grammarSourcesDir = resolvePathsFrom().grammarSourcesDir,
  languagesToml = resolvePathsFrom().languagesToml,
  thirdPartyNotices = resolvePathsFrom().thirdPartyNotices,
  licenseReadme = resolvePathsFrom().licenseReadme,
  mplFile = resolvePathsFrom().mplFile,
  packageClass = 'core',
  packLimitBytes = DEFAULT_PACK_LIMIT_BYTES,
  minPacks = DEFAULT_MIN_SPLIT_PACKS,
}) {
  if (packageClass === 'gpl') {
    throw new Error(
      'packNpmSplit: gpl 包不支持拆分（VV_NPM_SPLIT 对 gpl 拒绝——GPL 可选包为单包，连同 SOURCE/ 源码一并分发）',
    );
  }
  assertPackageClass(packageClass, 'packNpmSplit');
  if (!outDir) throw new Error('packNpmSplit: outDir 必填');
  if (!name || !version) throw new Error('packNpmSplit: name 与 version 必填');
  if (!Number.isFinite(packLimitBytes) || packLimitBytes <= 0) {
    throw new Error(`packNpmSplit: packLimitBytes 非法: ${packLimitBytes}`);
  }
  if (!Number.isInteger(minPacks) || minPacks < 1) {
    throw new Error(`packNpmSplit: minPacks 非法: ${minPacks}`);
  }
  // 只读探测（不写盘——门禁第 1 段预检失败即零产物）
  const { allWasmFiles, manifest, manifestEntries } = probeInputs({ grammarsDir, queriesDir });
  // 拆分仅装箱 core 语言（gpl/exclude 不进 core 子包）
  const indexByGrammar = loadLicenseIndex(licensesDir);
  const coreNames = loadCoreManifestNames(coreManifest);
  const selectedEntries = selectClassEntries({
    manifestEntries,
    packageClass,
    indexByGrammar,
    coreNames,
    label: 'packNpmSplit',
  });
  const licenseEntries = licenseEntriesFor({ selectedEntries, licensesDir, indexByGrammar, packageClass, label: 'packNpmSplit' });
  const notices = resolveNoticeInputs({ thirdPartyNotices, licenseReadme, mplFile });
  // 拆分按 manifest 键装箱：目录含 manifest 未引用的 wasm 时拒绝（静默丢弃即残包；单包模式照旧全量拷入）
  const referenced = new Set(Object.values(manifestEntries).map((e) => e.file));
  const unref = allWasmFiles.filter((f) => !referenced.has(f));
  if (unref.length) {
    throw new Error(`packNpmSplit: 目录含 manifest 未引用的 wasm: ${unref.join(', ')}（拆分按 manifest 键装箱，静默丢弃即残包）`);
  }
  // 语言载荷 = wasm 字节 + 语言 inherits 闭包（自身 + 父查询目录）全部 .scm 字节
  // （闭包随语言装入同一子包，预算按闭包计；同包内多语言共享父目录只计一次）
  const queryAliases = loadQueryDirAliases(languagesToml);
  const seedClosureCache = new Map();
  const closureCache = new Map();
  const closureOf = (lang) => {
    let closure = closureCache.get(lang);
    if (!closure) {
      closure = new Set();
      for (const seed of queryDirSeedsFor(lang, queryAliases)) {
        for (const dirName of queryClosureForLang(seed, queriesDir, seedClosureCache)) closure.add(dirName);
      }
      closureCache.set(lang, closure);
    }
    return closure;
  };
  const wasmBytesCache = new Map();
  const queryDirBytesCache = new Map();
  const wasmBytesOf = (lang) => {
    let bytes = wasmBytesCache.get(lang);
    if (bytes === undefined) {
      bytes = fs.statSync(path.join(grammarsDir, selectedEntries[lang].file)).size;
      wasmBytesCache.set(lang, bytes);
    }
    return bytes;
  };
  const queryDirBytesOf = (dirName) => {
    let bytes = queryDirBytesCache.get(dirName);
    if (bytes === undefined) {
      bytes = 0;
      const qDir = path.join(queriesDir, dirName);
      if (fs.existsSync(qDir)) {
        for (const f of walkFiles(qDir)) if (f.file.endsWith('.scm')) bytes += f.bytes;
      }
      queryDirBytesCache.set(dirName, bytes);
    }
    return bytes;
  };
  const payloadBytesOf = (langSet) => {
    let total = 0;
    const dirs = new Set();
    for (const lang of langSet) {
      if (!selectedEntries[lang]) continue;
      total += wasmBytesOf(lang);
      for (const dirName of closureOf(lang)) dirs.add(dirName);
    }
    for (const dirName of dirs) total += queryDirBytesOf(dirName);
    return total;
  };
  const items = Object.keys(selectedEntries)
    .map((lang) => ({ lang, load: payloadBytesOf(new Set([lang])) }))
    .sort((a, b) => (a.load !== b.load ? b.load - a.load : a.lang < b.lang ? -1 : 1));
  if (!items.length) throw new Error('packNpmSplit: manifest 无语言条目，无可装箱内容');
  const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;
  // 门禁第 1 段：单语言载荷 > packLimitBytes 整体抛错（不产任何包）
  for (const it of items) {
    if (it.load > packLimitBytes) {
      throw new Error(
        `packNpmSplit: 单语言载荷超限（门禁第 1 段）：${it.lang} 载荷 ${mb(it.load)} > 每包门禁 ${mb(packLimitBytes)}` +
          `——独占成包仍破镜像站准入线，fail-fast 不产任何包`,
      );
    }
  }
  // first-fit-decreasing：载荷降序放入首个能容纳的子包。放置判断按**真实构造口径**——
  // 包解包字节 = README + 固定 notices + manifest（与 packNpmCore 写盘同构：键序=manifest 原序、
  // null,2 缩进 + 尾换行）+ 包内许可索引/全文 + Σ语言载荷。预算与第 2 段复核口径一致，压线时
  // FFD 自动开新包而非复核抛错；manifest/索引构造开销 O(语言数×包数) 次序列化，发布链一次性
  // 成本可接受
  const licenseByLang = new Map(licenseEntries.map((lic) => [lic.lang, lic]));
  const readmeBytes = fs.statSync(path.join(here, 'GRAMMARS-NPM-README.md')).size;
  const fixedNoticeBytes =
    fs.statSync(notices.thirdPartyNotices).size +
    fs.statSync(notices.licenseReadme).size +
    fs.statSync(notices.mplFile).size;
  const licenseCopyBytesOf = (langSet) => {
    let total = 0;
    for (const lang of langSet) {
      const lic = licenseByLang.get(lang);
      if (!lic) continue;
      total += fs.statSync(lic.licenseSrc).size;
      if (lic.canonicalSrc) total += fs.statSync(lic.canonicalSrc).size;
      if (lic.copyrightSrc) total += fs.statSync(lic.copyrightSrc).size;
    }
    return total;
  };
  const generatedBytesOf = (langSet) => {
    const entries = [...langSet].sort().map((lang) => licenseByLang.get(lang)).filter(Boolean);
    return (
      Buffer.byteLength(renderGrammarLicensesMd(entries, 'core'), 'utf8') +
      Buffer.byteLength(renderLicensesReadme(entries, 'core', null), 'utf8')
    );
  };
  const manifestBytesOf = (langSet) =>
    // UTF-8 字节数（Buffer）：manifest 顶层 note 等含多字节中文字符——UTF-16 code
    // unit 数低估（每中文字符差 1B），与第 2 段真实字节复核口径对齐（de1b262 意图）
    Buffer.from(
      JSON.stringify(
        {
          ...manifest,
          grammars: Object.fromEntries(
            Object.entries(selectedEntries)
              .filter(([lang]) => langSet.has(lang))
              .map(([lang, e]) => [lang, { ...e, base: MANIFEST_ENTRY_BASE }]),
          ),
        },
        null,
        2,
      ),
      'utf8',
    ).length + 1;
  const packOverheadOf = (langSet) =>
    readmeBytes + fixedNoticeBytes + manifestBytesOf(langSet) + generatedBytesOf(langSet) + licenseCopyBytesOf(langSet);
  const bins = []; // { langs: Set<string>, load: Σ载荷（含 inherits 闭包并集） }
  const fits = (langSet) => packOverheadOf(langSet) + payloadBytesOf(langSet) <= packLimitBytes;
  for (const it of items) {
    const bin = bins.find((b) => {
      const trial = new Set(b.langs);
      trial.add(it.lang);
      return fits(trial);
    });
    if (bin) {
      bin.langs.add(it.lang);
      bin.load = payloadBytesOf(bin.langs);
    } else {
      const langs = new Set([it.lang]);
      bins.push({ langs, load: payloadBytesOf(langs) });
    }
  }
  // 保底包数：FFD 产出不足 minPacks 时清空重装——「最轻能容包」均衡细分补足至
  // min(minPacks, 语言数)（语言数少于保底数时逐语言成包，声明漂移由 CI 装箱 fail-fast
  // 兜底）。上游 wasm 集体积收缩时 N 稳定不再改三处接线；容量超限时 FFD 原语义自然加包。
  // 放置判断与 FFD 同口径（真实构造字节预算），放不下即抛错（fail-fast 不产任何包）。
  if (bins.length < minPacks) {
    const target = Math.min(minPacks, items.length);
    bins.length = 0;
    for (let i = 0; i < target; i++) bins.push({ langs: new Set(), load: 0 });
    for (const it of items) {
      let dest = null;
      for (const bin of bins) {
        const trial = new Set(bin.langs);
        trial.add(it.lang);
        if (!fits(trial)) continue;
        if (dest === null || bin.load < dest.load) dest = bin;
      }
      if (!dest) {
        throw new Error(
          `packNpmSplit: 保底 ${target} 包均衡装箱放不下 ${it.lang}（载荷 ${mb(it.load)}）——` +
            `容量与保底包数矛盾，请下调 VV_NPM_SPLIT_MIN_PACKS 或提高每包门禁`,
        );
      }
      dest.langs.add(it.lang);
      dest.load = payloadBytesOf(dest.langs);
    }
  }
  // outDir fail-fast（ledger H8 拆分同口径）：根目录已含拆分子包（p* 目录）或单包产物时拒跑——
  // 脚本不清理既有内容，陈旧混包（新旧子包混杂/子包与单包混杂）是最危险的失败形态
  if (fs.existsSync(outDir)) {
    const stalePacks = fs.readdirSync(outDir).filter((n) => /^p\d+$/.test(n));
    if (stalePacks.length) {
      throw new Error(`packNpmSplit: outDir 非空（已含拆分子包 ${stalePacks.sort().join(', ')}）：请清空或换目录: ${outDir}`);
    }
    if (fs.existsSync(path.join(outDir, 'package.json'))) {
      throw new Error(`packNpmSplit: outDir 非空（已含单包打包产物）：请清空或换目录: ${outDir}`);
    }
  }
  // 逐包组装：每包独立跑 packNpmCore 尾段（布局组装/哈希逻辑复用不复制）
  const results = [];
  for (const [i, bin] of bins.entries()) {
    const subName = `${name}-p${i + 1}`;
    const subOut = path.join(outDir, `p${i + 1}`);
    const r = packNpmCore({
      grammarsDir,
      queriesDir,
      outDir: subOut,
      name: subName,
      version,
      repoPkgJson,
      licensesDir,
      coreManifest,
      grammarSourcesDir,
      languagesToml,
      thirdPartyNotices,
      licenseReadme,
      mplFile,
      packageClass: 'core',
      langs: bin.langs,
      description: `vviewer grammar wasm 拆分子包 ${i + 1}/${bins.length}（体积均衡装箱，manifest+queries）`,
    });
    results.push({ outDir: subOut, name: subName, contentHash: r.contentHash, bytes: r.bytes, langs: [...bin.langs].sort() });
  }
  // 门禁第 2 段：每包解包总字节（wasm+queries+manifest+license+README；package.json 元数据不在
  // 门禁口径）≤ packLimitBytes——写盘后实走复核（FFD 预算与复核同口径，此为防御性硬门兜底）
  for (const [i, bin] of bins.entries()) {
    const subOut = path.join(outDir, `p${i + 1}`);
    const packedTotal = walkFiles(subOut).reduce(
      (s, f) => (path.relative(subOut, f.file) === 'package.json' ? s : s + f.bytes),
      0,
    );
    if (packedTotal > packLimitBytes) {
      throw new Error(
        `packNpmSplit: 装箱门禁超限（第 2 段）：p${i + 1}（${[...bin.langs].join(', ')}）解包 ${mb(packedTotal)} > 每包门禁 ${mb(packLimitBytes)}`,
      );
    }
  }
  return results;
}

export async function main(env = process.env) {
  const required = [
    ['VV_NPM_PACKAGE_NAME', env.VV_NPM_PACKAGE_NAME],
    ['VV_NPM_PACKAGE_VERSION', env.VV_NPM_PACKAGE_VERSION],
    ['VV_NPM_OUT', env.VV_NPM_OUT],
  ];
  const missing = required.filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    throw new Error(
      `packNpm: 缺少环境变量 ${missing.join(', ')}（publish job 设置）。` +
        `本地示例：VV_NPM_PACKAGE_NAME=@scope/vviewer-grammars-full VV_NPM_PACKAGE_VERSION=0.0.0 ` +
        `VV_NPM_OUT=/tmp/dist-npm node tools/grammar-builder/pack-npm.mjs`,
    );
  }
  const paths = resolvePathsFrom(env);
  const packageClass = paths.packageClass;
  assertPackageClass(packageClass);
  if (packageClass === 'gpl' && env.VV_NPM_SPLIT === '1') {
    throw new Error(
      'packNpm: gpl 包不支持拆分（VV_NPM_SPLIT=1 对 gpl 拒绝——GPL 可选包为单包，连同 SOURCE/ 源码一并分发）',
    );
  }
  // 拆分模式（spec C）：VV_NPM_SPLIT=1 → packNpmSplit 产 outDir/p1..pN 子包集；
  // VV_NPM_SPLIT_LIMIT_MB 覆写每包门禁 MB（缺省 50）、VV_NPM_SPLIT_MIN_PACKS 覆写保底
  // 包数（缺省 6）。返回拆分结果数组（逐包 name/contentHash/langs）。
  if (env.VV_NPM_SPLIT === '1') {
    let packLimitBytes;
    if (env.VV_NPM_SPLIT_LIMIT_MB != null && env.VV_NPM_SPLIT_LIMIT_MB !== '') {
      const mbNum = Number(env.VV_NPM_SPLIT_LIMIT_MB);
      if (!Number.isFinite(mbNum) || mbNum <= 0) throw new Error(`packNpm: VV_NPM_SPLIT_LIMIT_MB 非法: ${env.VV_NPM_SPLIT_LIMIT_MB}`);
      packLimitBytes = mbNum * 1024 * 1024;
    }
    let minPacks;
    if (env.VV_NPM_SPLIT_MIN_PACKS != null && env.VV_NPM_SPLIT_MIN_PACKS !== '') {
      const mpNum = Number(env.VV_NPM_SPLIT_MIN_PACKS);
      if (!Number.isInteger(mpNum) || mpNum <= 0) throw new Error(`packNpm: VV_NPM_SPLIT_MIN_PACKS 非法: ${env.VV_NPM_SPLIT_MIN_PACKS}`);
      minPacks = mpNum;
    }
    const results = packNpmSplit({
      ...paths,
      name: env.VV_NPM_PACKAGE_NAME,
      version: env.VV_NPM_PACKAGE_VERSION,
      ...(packLimitBytes !== undefined ? { packLimitBytes } : {}),
      ...(minPacks !== undefined ? { minPacks } : {}),
    });
    for (const r of results) {
      console.log(
        `[pack-npm] split ${r.name}: ${r.langs.length} langs -> ${r.outDir}` +
          ` (${r.name}@${env.VV_NPM_PACKAGE_VERSION}) contentHash=${r.contentHash}`,
      );
    }
    console.log(`[pack-npm] split 完成：${results.length} 包 -> ${paths.outDir}`);
    return results;
  }
  let gplLimitBytes;
  if (env.VV_NPM_GPL_LIMIT_MB != null && env.VV_NPM_GPL_LIMIT_MB !== '') {
    const mbNum = Number(env.VV_NPM_GPL_LIMIT_MB);
    if (!Number.isFinite(mbNum) || mbNum <= 0) throw new Error(`packNpm: VV_NPM_GPL_LIMIT_MB 非法: ${env.VV_NPM_GPL_LIMIT_MB}`);
    gplLimitBytes = mbNum * 1024 * 1024;
  }
  let licenseDirLimitBytes;
  if (env.VV_NPM_LICENSE_DIR_LIMIT_MB != null && env.VV_NPM_LICENSE_DIR_LIMIT_MB !== '') {
    const mbNum = Number(env.VV_NPM_LICENSE_DIR_LIMIT_MB);
    if (!Number.isFinite(mbNum) || mbNum <= 0) throw new Error(`packNpm: VV_NPM_LICENSE_DIR_LIMIT_MB 非法: ${env.VV_NPM_LICENSE_DIR_LIMIT_MB}`);
    licenseDirLimitBytes = mbNum * 1024 * 1024;
  }
  const r = packNpm({
    ...paths,
    name: env.VV_NPM_PACKAGE_NAME,
    version: env.VV_NPM_PACKAGE_VERSION,
    ...(gplLimitBytes !== undefined ? { gplLimitBytes } : {}),
    ...(licenseDirLimitBytes !== undefined ? { licenseDirLimitBytes } : {}),
  });
  console.log(
    `[pack-npm] ${r.files} files, ${(r.bytes / 1024 / 1024).toFixed(1)}MB -> ${paths.outDir}` +
      ` (${env.VV_NPM_PACKAGE_NAME}@${env.VV_NPM_PACKAGE_VERSION}) contentHash=${r.contentHash}`,
  );
  return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
