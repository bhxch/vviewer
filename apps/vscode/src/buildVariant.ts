// buildVariant.ts — VSCode 扩展构建变体（online / offline）单一裁决面。
//
// 纯 .ts 模块：host 与 webview 共源。构建期由 esbuild define 注入
// `__VV_VSCODE_VARIANT__`（Task 13 接线）；未注入时回落 Node 侧环境变量
// `VV_VSCODE_VARIANT`；均缺省 → online（店铺默认包）。
declare const __VV_VSCODE_VARIANT__: string | undefined;

export type VscodeVariant = 'online' | 'offline';

/** 变体归一：仅显式 offline（大小写/空白不敏感）落 offline，其余一律 online。 */
export function normalizeVscodeVariant(value: unknown): VscodeVariant {
  return typeof value === 'string' && value.trim().toLowerCase() === 'offline' ? 'offline' : 'online';
}

function defaultEnv(): Record<string, string | undefined> {
  try {
    if (typeof __VV_VSCODE_VARIANT__ !== 'undefined') {
      return { VV_VSCODE_VARIANT: __VV_VSCODE_VARIANT__ };
    }
  } catch {
    /* define 缺席：回落进程环境 */
  }
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env ?? {};
}

/** 解析构建变体（显式 env 优先；缺省读构建期 define / 进程环境）。 */
export function resolveBuildVariant(
  env: Record<string, string | undefined> = defaultEnv()
): VscodeVariant {
  return normalizeVscodeVariant(env['VV_VSCODE_VARIANT']);
}

/** 当前运行时构建变体（webview 侧调用以设置远程资产策略）。 */
export function currentBuildVariant(): VscodeVariant {
  return resolveBuildVariant();
}
