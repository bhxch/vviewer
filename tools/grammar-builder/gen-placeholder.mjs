#!/usr/bin/env node
// gen-placeholder.mjs — 扩展名清单**占位文件**写入器（`pnpm install` 的 postinstall 钩子）。
//
// 为什么需要它：core barrel（packages/vviewer-core/src/index.ts）静态 re-export
// `./registry/generated-extensions`，该模块**缺失**时整个 barrel 的导入方
// （web/vscode 构建、vitest、tsc）全部以「模块解析失败」而红，干净克隆无任何可用
// 起点（且无修复指引）。而清单本身是**生成物**——不得入库（入库即与 helix pin
// 漂移，且绕过构建源头化 spec F）。
//
// 于是两者分离：
//   · **占位**（本脚本写）：空集，模块图可解析，清单相关断言优雅 skip；
//   · **真实清单**（gen-sources.mjs 写）：`pnpm gen:sources` 就地覆写，需联网。
//
// 铁律：**绝不覆盖已存在的真实清单**。开发者跑过 `pnpm gen:sources` 后再执行
// `pnpm install` 是常规动作——若此处无条件覆写，会抹掉真实清单，使 e2e 前置
// （gen:sources）失效且症状隐蔽（清单退化为空集，扩展名兜底面静默变窄）。
// 故判定：文件不存在 → 写占位；已存在且为空集占位 → 幂等跳过；已存在且为真实
// 清单 → 原样保留。
//
// 该脚本**不依赖网络**（纯本地写文件），因此 postinstall 在离线/受限环境同样可用。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

/** 占位文件路径（与 gen-sources.mjs 的 PATHS.generatedExtensions 同一目标） */
export const PLACEHOLDER_PATH = path.join(
  repoRoot,
  'packages/vviewer-core/src/registry/generated-extensions.ts'
);

/** 空集占位标记（与生成形态的区分依据：生成物是内联 JSON 数组，非空） */
const PLACEHOLDER_MARKER = 'export const GENERATED_EXTENSIONS: readonly string[] = [];';

/** 占位内容（逐字入库前的注释保留要点：勿手改 / 真实清单来源 / 缺失后果） */
export const PLACEHOLDER_CONTENT = `// 由 tools/grammar-builder/gen-placeholder.mjs 写入（pnpm install 的 postinstall 钩子）；
// 勿手改。真实清单由 \`pnpm gen:sources\`（构建源头化，helix pin 派生；需联网）
// 就地覆写本文件生成。
//
// —— **提交面占位**（构建源头化 spec F 的落地形，评审 important ⑫）——
// 本文件**不入库**（.gitignore 排除），占位由 postinstall 生成、真实清单由
// gen:sources 覆写。存在理由：core barrel 静态 re-export 本模块，文件缺失时整个
// barrel 的导入方（web/vscode 构建、vitest、tsc）全部因「模块解析失败」而红，
// 干净克隆无任何可用起点。
//
// 占位语义：**空集**——真实清单未生成时的行为面：
//   · 扩展名兜底面为空（installFallbackExtensions 不补位）——未知扩展名回落通用渲染器；
//   · 依赖该清单的断言（apps/vscode 扩展名清单域）**跳过**而非红（见 extensions.test.ts
//     的「生成物在位」守卫）。
// 因此：**生成内容不得入库**（入库即与 pin 漂移，且绕过构建源头化）。
${PLACEHOLDER_MARKER}
`;

/**
 * 确保占位文件在位。
 * @param {string} target 目标路径（默认仓库内真实位置；单测可注入临时路径）
 * @returns {'created'|'already-placeholder'|'kept-generated'} 处置结果
 */
export function ensurePlaceholder(target = PLACEHOLDER_PATH) {
  if (fs.existsSync(target)) {
    const current = fs.readFileSync(target, 'utf8');
    // 已是空集占位 → 幂等跳过（不重写，避免无谓的 mtime 抖动）
    if (current.includes(PLACEHOLDER_MARKER)) return 'already-placeholder';
    // 真实清单在盘 → 绝不覆盖（抹掉清单会使扩展名兜底面静默变窄）
    return 'kept-generated';
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, PLACEHOLDER_CONTENT);
  return 'created';
}

// 直接执行（postinstall 钩子入口）：无参数即写仓库内真实位置
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const result = ensurePlaceholder();
  // 静默成功（postinstall 输出会淹没 install 日志）；仅在异常处置时留痕
  if (result === 'kept-generated') {
    console.log('[gen-placeholder] 已存在真实清单，保留不覆盖');
  }
}
