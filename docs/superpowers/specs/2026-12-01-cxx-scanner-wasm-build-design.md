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

要点：

- **现产物只 export 语言函数本身**（实测 yaml.wasm exports = `tree_sitter_yaml` +
  `memory`）。`external_scanner_*` 不需要导出——它们编译进同一模块，经 TSLanguage
  结构里的函数指针间接调用（imports 含 `__indirect_function_table` 佐证）。
- `-nostdlib`：无任何 libc 链入；`isw*`/`mem*`/`malloc` 等未定义符号成为 import，由
  web-tree-sitter 0.25.10 运行时提供（报错里 "Available symbols" 即该白名单）。
- `-fPIC -shared` 产出含 dylink.0 节，web-tree-sitter 0.25.10 实测可载（现网 292 产物
  同链路在跑）。
- 工具链钉版：wasi-sdk **34.0**、binaryen **132**（cli 0.27.1 内置 pin），缓存于
  `~/.cache/tree-sitter/{wasi-sdk,binaryen}`（build.mjs `isToolchainWarm` 已同款解析）。
  loader 支持 `TREE_SITTER_WASI_SDK_PATH` / `TREE_SITTER_BINARYEN_PATH` 覆写。

### 2.2 scanner.cc 的 C++ 依赖面（4 + vue 全查）

| 语法 | scanner | C++ 依赖 | 风险点 |
| --- | --- | --- | --- |
| lean | scanner.cc | 仅 `new`/`delete` | 最轻，spike 首选 |
| org | scanner.cc | `std::vector`、`iswspace` | 无 |
| haskell-persistent | scanner.cc | `std::vector`、`new`/`delete` | `<cassert>`/`<stdio.h>` 仅 include **未调用**（实测 rg 零调用点），不撞禁用符号墙 |
| astro | scanner.cc | `std::vector`/`std::string`/`<algorithm>` | 最重，最后建 |
| vue | scanner.cc | `#include "./tree_sitter_html/scanner.cc"`（整仓拷贝布局保留，include 可达） | html scanner 的依赖随之并入 |

- 4 个 scanner 均**无 `static` 状态**（实测 rg 零命中）→ 无静态构造陷阱（运行时不调
  `_initialize`，模块级 ctor 不会执行；无 static 即无此依赖）。
- 全部无异常、无白名单外 libc 符号（djot/ink 挂的是 `isalnum`/`exit`，本批 4 个不涉及）。

### 2.3 C++ 运行时符号的补齐：自写 shim（非 libc++）——已 spike 实证

wasi-sdk 34 的 **wasm32-wasip1 sysroot 不带任何 libc++/libc++abi**（C++ 运行时仅
wasip2/wasip3 有且无 PIC 变体）——链接现成库不可行。方案：仓库入库一个微量 shim 源文件
`tools/grammar-builder/shim/cxx-runtime-shim.cc`，与 parser.c、scanner.cc 同进一条
clang 命令：

- `operator new(std::size_t)` / `operator new[](std::size_t)` → `malloc`，null 时
  `abort()`（abort 在运行时白名单内）
- `operator delete(void*)` / `operator delete[](void*)` 及 sized 变体 → `free`
- 视链接结果按需增补（如 `__cxa_pure_virtual` → abort）：**只增不删，每条增补须对应
  一次真实的 undefined-symbol 报错**（确定性闭环，failure-list 语义兜底）。

**Spike 实证（2026-12-01，5 语法全链通过）**：

- 同一颗 clang 二进制 + .cc 扩展名即走 C++ 前端，scanner.cc 零改动编译干净；
- **shim 终稿 = 库文件替代供给面**（三层符号，封闭集）：
  1. operator new/delete/new[]/delete[]（含 sized 变体）→ malloc/free + abort——lean/
     org/haskell-persistent 所需；
  2. `std::__2::__libcpp_verbose_abort` → abort（不格式化输出，避免 stdio import 面）；
  3. `basic_string<char>` 三成员（`__init_copy_ctor_external` / `copy` / `push_back`）
     以**逐成员显式实例化定义**补发——关键发现：<string> 头内**模板定义体本来就在**
     （2599/3429/3006 行），char 特化被头的 `extern template` 库文件供给模式压掉本地
     实例化，故缺的是实例化不是定义；定义体由同一头自动实例化，布局/语义构造性正确、
     零手推。不整类实例化（避免拉出十余个未引用成员）。所有内部助手
     （`__grow_by_without_replace` 等）均为 `HIDE_FROM_ABI` 强制内联，无级联。
     `__libcpp_verbose_abort` 定义须带 `noexcept`（与头内声明匹配）。
- astro/vue 的完整非白名单 import 面实测恰为第 2+3 层的 4 符号，astro 的 std::string
  用法未引入任何额外符号；**5/5 建成且 web-tree-sitter 0.25.10 实载实解析通过**：
  astro（frontmatter+element）、haskell-persistent（entity_definition）、org（section+
  headline）、lean（module+declaration）、vue（component + template/script 两个 element
  子树），全部 hasError: false——C++ scanner 真实工作；
- **operator new/delete 的默认可见性是 Itanium ABI 强制**（clang 对 hidden 属性报
  "visibility does not match previous declaration"，源码层不可消除）→ 产物多导出 6 个
  operator 符号，**实证无害**：运行时只查语言函数，cli 产物本身也带额外导出
  （`__wasm_apply_data_relocs`，yaml 参照实测同形）；
- imports 全部收敛到运行时白名单（`memory/__indirect_function_table/__memory_base/
  __table_base` + `malloc/free/calloc/realloc/abort/isw*/mem*/str*` 子集）；
- 体积：lean.wasm 15.6MB 有定性（parser.c 本体 90MB，全集最大语法；与 kotlin 5.8MB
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
     取 `wasi-sdk/bin/clang` 与 `binaryen/bin/wasm-opt`。预热单飞逻辑天然覆盖（cxx
     构建同样依赖工具链就位判定）。
  2. 一条 clang 命令按 §2.1 逐字复刻 flags，源文件为 `parser.c + scanner.cc + shim.cc`
     （clang 二进制同一颗，.cc 扩展名自动走 C++ 前端；`-nostdlib` 压掉全部默认库，
     clang/clang++ driver 差异消失）。
  3. `wasm-opt -Os` 同款后处理，原子 rename 落位（复刻 cli 的 temp+rename 语义）。
  4. 失败语义与现状一致：删坏产物、记 failure-list、继续其他条目。
  5. `ensureTreeSitterConfig` 对 cxx 路径跳过（不走 cli，无需 tree-sitter.json；
     源树里历史 shim 残留无害）。

实现形态：独立导出函数（如 `buildCxxWasm({ name, srcDir, outFile, toolchain })`），
保持 build.mjs 现有可单测形态（execFile 注入 stub）。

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
| 1 | ~~lean spike~~ **已完成（2026-12-01，见 §2.3 实证）** | web-tree-sitter 实载实解析 hasError: false ✓ |
| 2 | build.mjs cxx 分支 + shim 入库 + 单测 | vitest 全绿（stub 断言命令行逐字契约）；lean 正式路径重建产物与 spike 同质 |
| 3 | 4 语言 + vue 全建（`--languages` 点名 --force） | failure-list 9→5；manifest 296 条；4+vue 产物运行时加载验证同 #1（astro std::string 若引入新 undefined 符号，按 shim 纪律增补闭环） |
| 4 | vendored 删除（§3.2 清单） | rg 全仓 vendored/fixtures 仅剩历史 spec 文档；vitest 全绿 |
| 5 | README/CI 注释同步 | 文档口径一致 |
| 6 | 本地门禁 | `pnpm vitest run` + e2e 门禁（.temp/e2e-gate/run.mjs，2032 用例）全绿 |
| 7 | 推送 main + CI 全绿 | gh run 结论 success |
| 8 | tag v0.1.5 发布 | 各包 0.1.5 上线；`npm view` 幂等门过；jsdelivr latest purge 后 4 语言 wasm 200 可达；pack-npm dry-run 验证 lean 15.6MB 不击穿每包容量门 |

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
