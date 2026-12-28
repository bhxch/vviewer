// offline-core-gaps.mjs — 文档化的 core 无 wasm 缺口单源（spec 2026-12-24）。
//
// 这 5 个语言在 grammar-policy.json 中 class=core（服务端 grammar-lib 从源树编译），
// 但 web/VSCode 的 wasm 通道永不产出（见 tools/grammar-builder/README.md「wasm 集与
// 服务端集的口径差」）：offline web/vscode 打包与 tools/web-release-gate 均按
// 「policy core − 缺口 = manifest∩core」做完整性断言。缺口已可构建时须同步更新本表
// （消费端 fail-fast 会直接点名本表）。
export const OFFLINE_NO_WASM_CORE_GAPS = Object.freeze([
  'djot',
  'gitcommit',
  'ink',
  'nim',
  'wit'
]);
