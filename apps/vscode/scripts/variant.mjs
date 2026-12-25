// variant.mjs — VSCode 构建变体（online / offline）公共解析（Task 13）。
//
// 单一环境契约：
// - `VV_VSCODE_VARIANT=online|offline`（默认 online；`--variant` CLI 参数优先）
// - 非 offline 一律归 online（与 src/buildVariant.ts 的 normalizeVscodeVariant 同语义）
// - 离线 vsix 文件名带 `-offline`（独立扩展 ID / 不覆盖商店 online 版安装）
// - `VV_VSCODE_CDN_BASES` 多基解析与 host/remoteConfig.ts 的 parseCdnBases 同语义

/** 归一构建变体：仅显式 offline 落 offline，其余 online。 */
export function normalizeVariant(value) {
  return typeof value === 'string' && value.trim().toLowerCase() === 'offline'
    ? 'offline'
    : 'online';
}

/** 读取 CLI `--variant <v>` / `--variant=<v>`；未给返回 null。 */
export function parseVariantArg(argv = []) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--variant') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error('[vscode] --variant 缺少参数值（online|offline）');
      return value;
    }
    if (typeof arg === 'string' && arg.startsWith('--variant=')) {
      return arg.slice('--variant='.length);
    }
  }
  return null;
}

/** 变体裁决：CLI 参数 > 环境变量 > online。 */
export function resolveVariant({ env = process.env, argv = process.argv.slice(2) } = {}) {
  const fromArg = parseVariantArg(argv);
  return normalizeVariant(fromArg ?? env.VV_VSCODE_VARIANT);
}

/** 变体对应的 .vsix 输出文件名。 */
export function vsixFileName(variant) {
  return normalizeVariant(variant) === 'offline'
    ? 'vviewer-vscode-offline.vsix'
    : 'vviewer-vscode.vsix';
}

/**
 * CDN 多基解析（与 src/host/remoteConfig.ts::parseCdnBases 同语义）：支持 `|`、逗号与
 * 空白分隔；trim、去空、去重、规范尾斜杠（目录前缀契约）。
 */
export function parseCdnBases(raw) {
  if (typeof raw !== 'string') return [];
  const out = [];
  for (const part of raw.split(/[|,\s]+/)) {
    const trimmed = part.trim();
    if (trimmed === '') continue;
    const normalized = trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
    if (!out.includes(normalized)) out.push(normalized);
  }
  return out;
}
