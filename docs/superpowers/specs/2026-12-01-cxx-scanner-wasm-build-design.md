# 设计：C++ 外置 scanner 的 wasm 自建通道（cxx 分支）+ vendored 机制清零 + v0.1.5 发布

- 日期：2026-12-01
- 状态：已拍板，进入 writing-plans
- 前序：2026-10-09-full-grammar-alignment-design.md（wasm 集缺口首次登记）、2026-11-30 npm
  发布批（九语法缺口定性：4 个 .cc + 4 个 wasm 禁用符号 + 1 个缺文件）

## 1. 背景与目标

wasm 侧 301 语言集当前实产 292（291 自建 + 1 vendored vue），failure-list 9 条。其中
4 个语法——**astro、haskell-persistent、lean、org**——因上游带 C++ 外置 scanner
（`src/scanner.cc`），而 tree-sitter cli 0.27 的 wasm 工具链只把 `scanner.c` 传进编译
命令，`scanner.cc` 被静默跳过 → 链接期 `tree_sitter_<name>_external_scanner_*` 未定义
→ cli 建后加载校验拒绝（failure-list 四条报错形态一致）。

yaml 之所以已自建成，是上游已把 scanner 从 .cc 换成 .c；vue 是 0.1.13 时代 vendored
遗留（仓库唯一不可再生输入）。wasi-sdk 自带 clang++，C++ 编译能力本身在场——缺的只是
cli 没把 .cc 接进命令行。

**目标**：绕开 cli、在 build.mjs 内新增 cxx 自建分支（自调 wasi-sdk clang + 复刻 cli
链接契约 + 微量 C++ 运行时 shim），4 语法恢复自建；vue 同批迁入自建；**vendored 机制
整体删除**，仓库不再有不可再生输入；npm 发 v0.1.5（wasm 292→296）。

### 已拍板的决策（brainstorm 记录 2026-11-30）

1. **方案 A：手工 cxx 通道**（否决 B vendored 预编译——不可再生、版本与 helix pin
   漂移、违背构建源头化）。
2. **vue 同批迁移**：cxx 通道打通后恢复自建，fixtures/ 与全部 vendored 接线删除。
3. **同批发布 v0.1.5**：构建修好→门禁全绿→发布→CDN 生效，一轮做完。

## 2. 根因与契约（全部实证，钉死不改）

### 2.1 cli 0.27.1 wasm 构建契约（crates/loader/src/loader.rs `compile_parser_to_wasm` 逐字）

```
clang --target=wasm32-wasip1 -o <tmp> -fPIC -shared --no-wasm-opt -Os \
  -Wl,--export=tree_sitter_<name> \
  -Wl,--allow-undefined \
  -Wl,--no-entry \
  -nostdlib \
  -fno-exceptions \
  -fvisibility=hidden \
  -I . parser.c [scanner]        # scanner 只认 scanner.c（根因）
wasm-opt <tmp> -Os -o <tmp>      # binaryen，随后原子 rename 落位
```

**cxx 分支唯一受控偏差**：追加 `-Wl,--export=__wasm_call_ctors`。原因（builder-check
Q2 实证裁决）：astro/vue 的 `tag.h` 含非平凡全局静态（`TAG_TYPES_BY_TAG_NAME` map），
静态构造器必须执行；web-tree-sitter 0.25.10 侧模块加载路径 `postInstantiation`
（tree-sitter.cjs:990-997）**见导出即调**（先 `__wasm_apply_data_relocs` 后 ctors，顺序
正确）；cli 自建产物无 ctor 故从不导出，此偏差对 C 路径零影响。判别实验：不加则
`<br>`（void）被吞闭合标签、`<script>` 内容里的 `<div>` 被解析成真实元素（假阴性教训：
浅层 hasError:false 不足以验收，须以 void/rawtext 特征结构断言）。

要点：

- **现产物只 export 语言函数本身**（实测 yaml.wasm exports = `tree_sitter_yaml` +
  `__wasm_apply_data_relocs`）。`external_scanner_*` 不需要导出——它们编译进同一模块，
  经 TSLanguage 结构里的函数指针间接调用（imports 含 `__indirect_function_table` 佐证）。
- `-nostdlib`：无任何 libc 链入；`isw*`/`mem*`/`malloc` 等未定义符号成为 import，由
  web-tree-sitter 0.25.10 提供三分量（实证解码）：① `wasmImports` 字面表（memory/
  table/栈基/回调/wasi syscall）；② 主模块 `tree-sitter.wasm` 全量导出经
  `mergeLibSymbols(wasmExports, "main")` 注入（malloc/free/calloc/realloc/mem*/str*/
  isw*/tow* 等 C 函数）；③ 闭包兜底 `resolveSymbol`（如 JS 版 `abort`，yaml 的
  `env.abort`/`env.__assert_fail` 由此存活）。**未知名 → 惰性 stub，调用即炸**——
  所以建后 import 门禁必须以「①∪②∪{abort,__assert_fail}」为权威白名单（见 §3.1）。
- `-fPIC -shared` 产出含 dylink.0 节，web-tree-sitter 0.25.10 实测可载（现网 292 产物
  同链路在跑）。
- 工具链钉版：wasi-sdk **34.0**、binaryen **132**（cli 0.27.1 内置 pin），缓存于
  `~/.cache/tree-sitter/{wasi-sdk,binaryen}`（build.mjs `isToolchainWarm` 已同款解析）。
  loader 支持 `TREE_SITTER_WASI_SDK_PATH` / `TREE_SITTER_BINARYEN_PATH` 覆写。

### 2.2 scanner.cc 的 C++ 依赖面（builder-check Q1/Q2 裁决后修订）

| 语法 | scanner | C++ 依赖 | 静态状态 |
| --- | --- | --- | --- |
| lean | scanner.cc | `new`/`delete` | 无 |
| org | scanner.cc | `std::vector`、`iswspace` | 无 |
| haskell-persistent | scanner.cc | `std::vector`、`new`/`delete` | 无（`<cassert>`/`<stdio.h>` 仅 include 未调用） |
| astro | scanner.cc | `std::vector`/`std::string`/`<algorithm>` + `tolower`/`wmemchr` | **有**：`tag.h` 的 `static const map<string,TagType>` |
| vue | scanner.cc | `#include "./tree_sitter_html/scanner.cc"`（整仓拷贝布局保留） | **有**：同上（html tag.h） |

- 无静态状态的 3 个：scanner 对象经 `external_scanner_create`（parse 期惰性 `new`），
  与模块 ctor 无关。
- 有静态 map 的 2 个（astro/vue）：依赖 §2.1 的 `__wasm_call_ctors` 导出偏差 +
  shim 的 `__cxa_atexit`/`__dso_handle`（ctor 注册析构用，runtime 不供给）。
- 全部无异常；无白名单外 libc 符号残留（`tolower`/`wmemchr` 由 shim 供给，见 §2.3）。

### 2.3 C++ 运行时符号的补齐：自写 shim（终稿，builder-check 四问裁决后定形）

wasi-sdk 34 的 **wasm32-wasip1 sysroot 不带任何 libc++/libc++abi 库文件**（.a 仅
wasip2/3 有且无 PIC 变体）。shim = `tools/grammar-builder/shim/cxx-runtime-shim.cc`
入库，**独立两步编译**（先 `-c -fPIC -fno-exceptions -Os` 出 .o，不带
`-fvisibility=hidden`；再与 parser.c/scanner.cc 同入一条链接命令），符号清单：

| 层 | 符号 | 实现语义 | 需求方 |
| --- | --- | --- | --- |
| 1 | `operator new/new[]/delete/delete[]`（含 sized） | malloc/free + null→abort | lean/org/hs-persistent + 全体 |
| 2 | `__cxa_atexit`（no-op 返 0）+ `__dso_handle` | wasm 侧模块标准做法（永不卸载） | astro/vue 的静态 ctor |
| 3 | `wmemchr` / `tolower` | <cwchar>/<cctype> 原语义直实现 | astro/vue（tag.h find/tolower） |
| 4 | `std::__2::__libcpp_verbose_abort` → abort | fail-fast，不格式化（免 stdio import 面） | 5/5（头内联 noeh throw 路径） |
| 5 | `basic_string<char>` 三成员：`__init_copy_ctor_external`/`copy`/`push_back` | **探针布局直实现**（见下） | astro/vue |

**wasm-ld PIC 铁律（正反两面实证，builder-check Q2 深挖产物）**：preemptible
（default 可见性）引用只被**强**定义就地捕获。显式实例化定义恒发 weak（`W`，
`-D_LIBCPP_BUILDING_LIBRARY`/`-Wl,--export=<名>`/hidden 属性均无效；operator 族是强
符号 T 所以能捕获）。而 `<string>` 对 char 特化的成员有无条件 extern template 清单
（`_LIBCPP_STRING_*_EXTERN_TEMPLATE_LIST`，旧 `extern template` 停用旋钮已从本版移除）
→ 任何 TU 的隐式实例化都被压制。故三成员**不可**走「头内定义 + 实例化」路线，只能以
asm 标签强符号 + 布局直实现。

**布局（探针实证**：wasi-sdk 34 头 + node:wasi 实跑字节转储）——basic_string<char>
共 12 字节：short（size≤10）= `data[11]@0`（NUL 在 data[size]）+ meta@11 =
`(is_long<<7)|size`，容量 10；long（size≥11）= `data*@0 + size@4 + cap|0x80000000@8`；
is_long 统一取 meta@11 的 bit7。容量记账自洽即可（scanner.o 内联路径只读
size/is_long/data；astro/vue 实测 import 面恰为这三成员，不触其余 extern 抽走成员）。

**operator new/delete 的默认可见性是 Itanium ABI 强制**（clang 对 hidden 属性报
"visibility does not match previous declaration"）→ 产物多导出 6 个 operator 符号，
**实证无害**：运行时只查语言函数，cli 产物本身也带额外导出（`__wasm_apply_data_relocs`）。

**判别级验收（2026-12-01 全绿）**：5/5 建成且 web-tree-sitter 0.25.10 实载实解析，
且以**特征结构断言**（浅层 hasError 不足以验收，见 §2.1 判别实验）：vue
template_element+script_element+raw_text（脚本内 `<b>` 不成元素）+ attribute 树、
astro frontmatter+raw_text+void `<br>`、org section/headline/body、hs-persistent
entity_definition/field_definition/attributes、lean def/theorem+binary_expression，
全部 hasError: false。import 面全部收敛：`malloc/free/abort/iswspace/towupper/
iswalnum/memcmp` ⊆ 白名单，C++ mangled import 清零。

体积：lean.wasm 15.6MB 有定性（parser.c 本体 90MB，全集最大语法；与 kotlin 5.8MB
线性一致），超 8MB 告警面仅提示不入库无碍。

这是「构建源头化」形态：源码入库，产物不入库。

### 2.4 前端与 e2e 影响面（查证为空）

- manifest 的 `source: 'vendored'` 字段：apps/web、packages、e2e **无任何消费方**
  （rg 实测零命中）→ 删除安全。
- e2e 无以 astro/lean/org/haskell-persistent 为对象的用例（rg 实测零命中）；4 语言
  上线不新增用例义务，但全量 e2e 门禁照跑（2032 用例）防口径漂移。
- 服务端 Rust 侧 301 不动（cc 平台本就全量编译）。
- highlight queries：4 语言均在 helix-pin 内，查询资产已在库，运行时走既有加载路径。

## 3. 方案设计

### 3.1 build.mjs cxx 分支

`buildTarget` 内按 scanner 形态分流（检测 `src/scanner.cc|cpp` 是否存在）：

- **C 路径（现状，291 项）**：不动——`ensureTreeSitterConfig` + `tree-sitter build --wasm`。
- **cxx 路径（本批 4 + vue）**：
  1. 工具链定位：与 `isToolchainWarm` 同源解析（env 覆写 → `~/.cache/tree-sitter`），
     取 `wasi-sdk/bin/clang` 与 `binaryen/bin/wasm-opt`。
  2. **两步构建**（shim 单独编译，不带 `-fvisibility=hidden`——三成员强符号须 default
     可见才能捕获 preemptible 引用；grammar 侧 flags 按 §2.1 逐字 + `__wasm_call_ctors`
     导出偏差）：shim.cc → shim.o（缓存于 outDir 同级，变更后重编）；parser.c +
     scanner.cc + shim.o → `<tmp>.wasm`；`wasm-opt -Os` → 原子 rename 落位。
  3. **建后 import 门禁**（builder-check Q3 裁决：`-Wl,--allow-undefined` 让
     wasm-ld 把未解析符号静默转为 import 且退出码 0，链接层无错误可拦；cli 的 C 路径
     靠其内建加载校验，cxx 路径必须自带等价门）：`WebAssembly.Module.imports()` 全集
     对权威白名单校验——白名单 = 运行时 `wasmImports` 字面键 ∪ 主模块
     `tree-sitter.wasm` 导出名 ∪ `{abort, __assert_fail}`（闭包兜底，yaml 生产在跑
     的先例），三份来源在构建期从运行时 wasm 实际提取（钉定 web-tree-sitter 0.25.10
     与 tree-sitter.wasm，升级运行时须重提取）。违例 → 删产物 + 记 failure-list
     （与 cli C 路径的 "Available symbols" 报错语义对齐）。
  4. 失败语义与现状一致：删坏产物、记 failure-list、继续其他条目。
  5. `ensureTreeSitterConfig` 对 cxx 路径跳过（不走 cli，无需 tree-sitter.json）。

实现形态：独立导出函数（如 `buildCxxWasm({ name, srcDir, outFile, toolchain })`），
保持 build.mjs 现有可单测形态（execFile 注入 stub）。

**冷工具链预热（builder-check Q4 裁决）**：现有预热单飞串行跑 `buildTarget` 靠 cli
下载工具链，cxx 目标排在前面且缓存冷时会以 ENOENT 空败。修正：预热队列**优先 C 路径
目标**（冷缓存期跳过 cxx 目标）；纯 cxx 选择面且缓存冷 → 确定性显式报错并给出补救指引
（先跑任一 C 语法自建，或设 `TREE_SITTER_WASI_SDK_PATH`/`TREE_SITTER_BINARYEN_PATH`）。
全量/CI 构建恒有 C 目标，实际只有本地纯 cxx 点名首跑才会命中该报错。

### 3.2 vendored 删除清单（机械清点）

| 触点 | 动作 |
| --- | --- |
| `tools/grammar-builder/fixtures/vue.wasm` | 删文件，fixtures/ 目录删除 |
| build.mjs：`listVendoredPrebuilts`、vendored 短路拷贝、`vendoredNames`/`vendored` 计数、`VV_VENDORED_DIR`、`writeManifest` 的 `vendoredNames` 参数与 `source` 字段 | 删 |
| `writeManifest` schema：`{ file, abi: null, sha256, aliases }` | source 字段移除，注释同步 |
| `tools/grammar-builder/test/build.test.ts` vendored 用例 | 删，换 cxx 路径单测（stub execFile 断言命令行形态：flags 逐字、三源文件、wasm-opt 调用、失败删产物记 failure） |
| `tools/grammar-builder/test/gen-sources.test.ts` vendored 引用 | 查并同步 |
| `tools/grammar-builder/README.md`：§vendored 例外（93-104 行段）、§口径差（106+ 行段）、manifest schema 行、测试清单行 | §vendored 删；§口径差重写（wasm 集 = 296，缺口 9→5）；schema/测试行同步 |
| `.github/workflows/release.yml:539`、`weekly-cache-bust.yml:33`、`ci.yml` 中 vendored 注释 | 文案更新（纯注释） |

### 3.3 口径账

- wasm 全量集：292 → **296**（+astro/+haskell-persistent/+lean/+org；vue 由 vendored 转
  自建总数不变）。
- failure-list：9 → **5**（剩 4 禁用符号 + 1 缺文件，见 §5 非目标）。
- lite 集：34 项总数不变（33 自建 + 1 vendored → 34 全自建）。
- npm：pack-npm FFD 自动重均衡（保底 6 包接线 fd48567 已容量自适应，无硬总数断言）；
  v0.1.5 全量重发布 + purge jsdelivr（v0.1.4 同款流程）。

## 4. 交付顺序与验收

| # | 交付 | 验收 |
| --- | --- | --- |
| 1 | ~~lean→5 语法 spike~~ **已完成（2026-12-01，§2.1/§2.3 实证）** | 判别级特征结构断言全绿（void/rawtext/ctor）✓ |
| 2 | build.mjs cxx 分支 + shim 入库 + 单测 + import 门禁 | vitest 全绿（stub 断言两步命令行契约 + 门禁违例路径） |
| 3 | 4 语言 + vue 全建（`--languages` 点名 --force） | failure-list 9→5；manifest 296 条；5 产物判别级验证同 #1 |
| 4 | vendored 删除（§3.2 清单） | rg 全仓 vendored/fixtures 仅剩历史 spec 文档；vitest 全绿 |
| 5 | README/CI 注释同步 | 文档口径一致 |
| 6 | 本地门禁 | `pnpm vitest run` + e2e 门禁（.temp/e2e-gate/run.mjs，2032 用例）全绿 |
| 7 | 推送 main + CI 全绿 | gh run 结论 success |
| 8 | tag v0.1.5 发布 | 各包 0.1.5 上线；`npm view` 幂等门过；jsdelivr latest purge 后 4 语言 wasm 200 可达；pack-npm dry-run 验证 lean 15.6MB 不击穿每包容量门 |

### 7.1 builder-check 裁决记录（2026-12-01，四问全部实证闭环）

1. **Q1（tolower/wmemchr）**：成立——ctor 活化后 `tolower`/`wmemchr` 路径真实可达
   （此前被 wasm-opt DCE 掩蔽），shim 第 3 层补齐，实测 import 归零。
2. **Q2（ctor/extern template）**：成立——`TAG_TYPES_BY_TAG_NAME` 静态 map 依赖
   `__wasm_call_ctors` 导出偏差 + shim 第 2 层；三成员 extern template 压制 + wasm-ld
   强定义捕获规则 → shim 第 5 层 asm 强符号 + 探针布局直实现。判别实验揭穿了浅层
   hasError 的假阴性。
3. **Q3（import 门禁）**：采纳方案①（保持 `--allow-undefined` + 建后
   `WebAssembly.Module.imports()` 白名单校验）；白名单权威 = §3.1 三分量提取式
   （钉定运行时，升级须重提取）；shim fatal 路径用 `abort`（闭包兜底存活，yaml 先例）。
4. **Q4（冷启动）**：预热队列优先 C 目标；纯 cxx 冷缓存确定性报错 + 补救指引（§3.1）。

## 5. 非目标与反目标

- **非目标**：剩余 5 条 failure-list（djot/ink 等 4 个禁用符号、wit 缺文件）——需改
  scanner 源码（补丁层）或上游跟进，另批处理；触发条件已在案。
- **非目标**：web-tree-sitter 0.27 运行时升级（另行评估，见 vviewer-highlight
  package.json 注记）。
- **反目标**：任何形式的生成 wasm 入库（vendored 复活、产物提交）；绕过 failure-list
  优雅降级语义（构建失败必须可见可查）。

## 6. 风险与对策

| 风险 | 对策 |
| --- | --- |
| shim 初始集不全（astro 的 std::string 头内联可能引入额外符号） | 链接器 undefined 报错确定性暴露；shim 扩展纪律「只增不删、一一对应真实报错」；astro 排最后建 |
| clang 版本漂移（wasi-sdk 34.0 由 cli pin） | 与 cli 共享同一缓存目录与版本；若未来 cli 升级换 wasi-sdk，shim/flags 契约随 cli 契约重验（README 记重验条件） |
| wasm-opt 对 dylink.0 产物的处理差异 | 与 cli 现链路完全同款（binaryen 132、`-Os`、原地），292 现网产物已证 |
| vue 的 html scanner include 布局 | 整仓拷贝已保留仓库布局（fetchOneGrammar 设计如此），spike 内 vue 排第二验证 |
| e2e 口径漂移（292 硬编码残留） | 实测无硬编码计数（rg 零命中）；门禁全量跑兜底 |
