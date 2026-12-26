import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  // SvelteKit 虚拟模块桩（$app/env / $app/paths）：根 vitest 无 svelte 插件，二者不可
  // 求值——apps/web 中仅 highlightClient.ts 与 viewer.ts 引用（此前两者零直测面）。
  // 桩值取浏览器构建语义（browser=true；base=''）。
  resolve: {
    alias: {
      '$app/env': fileURLToPath(new URL('./tools/vitest-stubs/app-env.ts', import.meta.url)),
      '$app/paths': fileURLToPath(new URL('./tools/vitest-stubs/app-paths.ts', import.meta.url))
    }
  },
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'packages/*/src/**/*.test.ts',
      'tools/*/test/**/*.test.ts',
      'apps/web/src/**/*.test.ts',
      // apps/web 根级用例（构建期 Node 侧模块与其同目录的直测，如 vite.gitInfo.test.ts）
      'apps/web/*.test.ts',
      'apps/vscode/src/**/*.test.ts',
      'apps/vscode/test/**/*.test.ts',
      // 桌面端打包变体辅助脚本（release-variants spec Task 16）
      'apps/desktop/scripts/test/**/*.test.ts'
    ],
    environment: 'jsdom',
    // fail-fast 双保险（占位文件不入库）：扩展名清单占位由 `pnpm install` 的 postinstall
    // 生成（tools/grammar-builder/gen-placeholder.mjs），缺失时 core barrel 的静态
    // re-export 解析失败 → 依赖 core 的每个测试文件以「Failed to resolve import」失败
    // （0 用例执行，症状与根因隔得远）。本 setup 把该情形前置成带修复指引的显式错误
    // （与 typecheck 侧的 tools/check-generated-in-place.mjs 同源同措辞）。
    setupFiles: ['./tools/vitest-stubs/generated-in-place.ts', './tools/vitest-stubs/jsdom31-blob-compat.ts'],
    // 门禁稳定性下限（全仓）：vitest 缺省 testTimeout=5s / hookTimeout=10s，在
    // 「全量 226 文件并发 + CI 机器负载」下把正常但偏慢的用例判红——实测
    // pipeline.diagrams 用例（5s 缺省）于负载下红（Test timed out in 5000ms），
    // 而该用例单跑仅数百毫秒（判定逻辑未变，是并发下的时间预算不足）。
    // 抬到 30s（与仓内窗口流式重型用例的显式上限同档）：只放宽「慢但正确」的
    // 容差，不改任何断言语义（真挂死仍会红，只是判红更晚）。
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // 关掉 vitest 的「上次结果缓存」——它只用于给测试文件排序（vitest@5
    // BaseSequencer.sort：上轮失败优先 → 上轮耗时长的优先；缓存缺失时回落「大文件
    // 优先」，见 node_modules/vitest/dist/chunks/index.DpLw24bj.js:13385-13413；该
    // 缓存的唯一消费点就是排序，见同文件 :13398-13399）。
    // 缓存文件是 node_modules/.vite/vitest/<project-hash>/results.json：**CI 的 vitest
    // 门禁是冷缓存首跑（该文件不存在）→ 走「大文件优先」（code.test.ts 178KB /
    // dispatcher.test.ts 89KB / jsonl-render.test.ts 70KB 同批起跑）；本地热缓存跑走
    // 「上轮耗时长的优先」**——同一份代码的两种跑次顺序，重文件是否同批起跑不同 →
    // 并发形态不同 → 时间预算吃紧的用例暴露面不同（本轮报告的「8 次全量跑里第 1 次
    // 红、其后 7 次绿」即此形态：首跑与其后各跑的顺序不是同一套）。
    // 关掉后每次跑都是同一顺序（大文件优先 = CI 冷缓存首跑的顺序），门禁行为可复现，
    // CI 首跑不再是「另一种顺序」的盲区。代价：失去「上轮失败的文件优先跑」这一便利
    // 排序（单次全量门禁无重试诉求，不影响判红语义）。
    cache: false,
    // vitest 的 css-disable 对 *.css?raw 一并 stub 成空串（enforce:pre 早于 vite 的
    // ?raw 资产处理，css.exclude 亦不可逃）；md-export Task 2b 的 katexExportCss
    // 需真实读取 katex.min.css 文本——按 id 精准放行 katex 系 css，其余维持 stub
    // （全量 css:true 会让普通 css 导入走 postcss 编译链，无谓拖慢）
    css: { include: [/katex/] },
    server: {
      deps: {
        // svgbob wasm glue（wasm-bindgen --target web 产物，gen:svgbob-wasm 构建期
        // 生成）external 交 node 原生 ESM 加载：经 vite transform 时 glue 内
        // new URL('svgbob_wasm_bg.wasm', import.meta.url) 的资产引用会被静态改写成
        // dev server 虚拟 URL（实测 http://localhost:3000/packages/...，jsdom 下
        // fetch 无真服务直接失败）；原生加载保持 import.meta.url 为 file://，wasm
        // 解析到同目录真实文件（测试内对 file: fetch 兜底读盘，见
        // diagramEngines.test.ts）。该目录为 gen 产物独占命名，不涉其他模块。
        external: [/svgbob-wasm-gen/]
      }
    }
  }
});
