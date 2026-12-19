/**
 * e2e 主套件（apps/web/e2e）server 二进制路径解析（**唯一入口**）。
 *
 * 背景（CI 盲区，2026-12-20 收口）：t-md.spec.ts 的 BUG-39 曾硬编码
 * `server/target/release/vviewer` 并以 existsSync 守卫 skip 非构建态——而 CI
 * e2e-prep 的 Rust 构建是 `cargo build --manifest-path server/Cargo.toml`（无
 * --release），只产 `server/target/debug/vviewer` 并经 artifact `e2e-server-bin`
 * 下发到 e2e job → 该用例在 CI 恒 skip，远程 comrak 与本地引擎的 heading id
 * 对拍在 CI 从未执行。
 *
 * 解析序（本模块在 import 期只做路径与 stat 元数据解析，**不做存在性 throw**：
 * `playwright test --list` 会在 CI=true 下加载全部 spec，模块求值期抛错会让用例
 * 守恒基线在 prep 侧整批崩掉；存在性守卫与 CI 缺件抛错在用例体内）：
 *   1. env `VV_E2E_SERVER_BIN`（**必须绝对路径**，照 e2e-server 套件同款口径——
 *      CI 的 run 步 cwd 是仓库根，而 `pnpm --filter web exec` 的进程 cwd 是
 *      apps/web，相对路径在两侧解析不一致）；
 *   2. 缺省：debug 与 release 两档产物都在位时**按 mtime 取较新**（旧版「release
 *      存在即优先」会让过期的 release 二进制长期顶替当前源码对应的 debug 产物：
 *      本机 2026-11-19 的 release 仍是旧 comrak 0.56.0 逻辑，而源码已于
 *      2026-12-03 升到 1.2.0）；仅一档存在则取该档；两档都不存在则返回 debug
 *      缺省路径（source === 'none'，由调用方守卫给出指引）。
 *
 * 与 `apps/web/e2e-server/serverBin.ts` 的区别：那边是 e2e-server 套件的入口
 * （无 debug 回落，缺省固定 release，靠 CI job env 指向 debug）；本文件是主套件
 * 入口，多了「本地 debug/release 按 mtime 择优」回落。两者共用同一个 env 变量名
 * `VV_E2E_SERVER_BIN`，CI 两个 job 各自注入绝对路径。
 */
import { statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 由本文件位置推导仓库根（playwright 进程 cwd 是 apps/web，不可用 process.cwd） */
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

export type ServerBinSource = 'env' | 'debug' | 'release' | 'none';

export interface ResolvedServerBin {
  /** 选中的 server 二进制绝对路径 */
  bin: string;
  /** 选路来源：env（VV_E2E_SERVER_BIN）| debug | release | none（两档均缺，bin 为 debug 缺省位） */
  source: ServerBinSource;
  /** 选路理由（人读；console.debug 留证用） */
  reason: string;
  /** 选中文件的 mtime（毫秒）；文件不在位为 null */
  mtimeMs: number | null;
}

function statMtimeMs(path: string): number | null {
  try {
    const st = statSync(path);
    return st.isFile() ? st.mtimeMs : null;
  } catch {
    return null;
  }
}

/**
 * 解析 server 二进制路径。纯路径 + stat 元数据，不抛存在性错误。
 *
 * @param env 环境变量源（默认 process.env；可注入供自测）
 * @param repoRoot 仓库根（默认由本文件位置推导）
 * @throws Error 仅当 VV_E2E_SERVER_BIN 已设但**不是绝对路径**（配置错误，须 loud）
 */
export function resolveServerBin(
  env: NodeJS.ProcessEnv = process.env,
  repoRoot: string = REPO_ROOT
): ResolvedServerBin {
  const debug = join(repoRoot, 'server/target/debug/vviewer');
  const release = join(repoRoot, 'server/target/release/vviewer');
  const envBin = env.VV_E2E_SERVER_BIN;
  if (envBin !== undefined && envBin !== '') {
    if (!isAbsolute(envBin)) {
      throw new Error(
        `VV_E2E_SERVER_BIN 必须是绝对路径，实际为：${envBin}（playwright 进程 cwd 是 apps/web，` +
          'CI 的 run 步 cwd 是仓库根——相对路径两侧解析不一致；CI 侧应给 github.workspace 展开的绝对路径）'
      );
    }
    return {
      bin: envBin,
      source: 'env',
      reason: 'VV_E2E_SERVER_BIN 显式指定',
      mtimeMs: statMtimeMs(envBin)
    };
  }
  const debugMtime = statMtimeMs(debug);
  const releaseMtime = statMtimeMs(release);
  if (debugMtime !== null && releaseMtime !== null) {
    if (debugMtime >= releaseMtime) {
      return {
        bin: debug,
        source: 'debug',
        reason: `两档均在位，debug 较新（${new Date(debugMtime).toISOString()} ≥ ${new Date(releaseMtime).toISOString()}）`,
        mtimeMs: debugMtime
      };
    }
    return {
      bin: release,
      source: 'release',
      reason: `两档均在位，release 较新（${new Date(releaseMtime).toISOString()} > ${new Date(debugMtime).toISOString()}）`,
      mtimeMs: releaseMtime
    };
  }
  if (debugMtime !== null) {
    return { bin: debug, source: 'debug', reason: '仅 debug 产物在位', mtimeMs: debugMtime };
  }
  if (releaseMtime !== null) {
    return { bin: release, source: 'release', reason: '仅 release 产物在位', mtimeMs: releaseMtime };
  }
  return { bin: debug, source: 'none', reason: 'debug/release 两档产物均不在位', mtimeMs: null };
}

/** 模块加载期解析一次（纯路径 + stat，不抛）；用例体内再做存在/可执行守卫 */
export const SERVER_BIN_INFO: ResolvedServerBin = resolveServerBin();

/** 选中的 server 二进制绝对路径（等价于 SERVER_BIN_INFO.bin） */
export const SERVER_BIN: string = SERVER_BIN_INFO.bin;
