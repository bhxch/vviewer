# VViewer Desktop（Tauri 2 薄壳）

三平台桌面端：Rust 壳 spawn server sidecar（端口粘性优先——复用上次成功端口；
被占或无记录回退内核分配随机端口）→ 解析 `VV_READY port=<n>` 就绪行 → 窗口
导航 `http://127.0.0.1:<n>/`。前端构建产物以 Tauri resource 打包，启动时经
`--web-dist` 传给 server；单实例；退出回收子进程。

薄壳纪律：无 IPC、无原生菜单、无托盘、无自动更新；sidecar 只绑 127.0.0.1、
无 token。前端页面由 server 伺服（非 tauri:// 协议面）。

## 目录

```
apps/desktop/
├── package.json            # @tauri-apps/cli devDep（pnpm tauri 入口）
├── scripts/
│   └── package-variant.mjs # online/offline 变体打包辅助（plan/stage/collect）
└── src-tauri/
    ├── tauri.conf.json     # externalBin sidecar / resources web-dist / 产物矩阵
    ├── Cargo.toml          # 独立 workspace（锁文件同目录入库）
    ├── build.rs            # tauri-build + 注入 VV_TARGET_TRIPLE
    ├── src/main.rs         # 启动编排（spawn/就绪/导航/错误窗/单实例/回收）
    ├── src/ready.rs        # 就绪协议解析与等待（TDD 单测 15 例）
    ├── src/sticky.rs       # 粘性端口持久化读/写（AppConfigDir 下 desktop-shell.json）
    ├── binaries/           # sidecar 落位（见其 README.md；产物不入库）
    └── icons/              # 占位图标（正式图标可用 `pnpm tauri icon` 重制）
```

## 本地开发

前置：Rust、pnpm、[Tauri 2 系统依赖](https://v2.tauri.app/start/prerequisites/)
（Linux 需 webkit2gtk-4.1 开发包）。

```sh
# 1. 前端构建产物（resource 与 --web-dist 都指向它）
pnpm --filter web build
# 2. server 构建并复制为 sidecar 命名（triple 以本机为准）
cargo build --release --manifest-path server/Cargo.toml
cp server/target/release/vviewer \
   apps/desktop/src-tauri/binaries/vviewer-server-$(rustc --print host-tuple)
# 3. 起桌面壳
pnpm --filter desktop dev
```

打包 release 产物：`pnpm --filter desktop build`（Linux 出 .AppImage+.deb /
macOS 出 .dmg / Windows 出 NSIS .exe；跨平台 targets 列表由 bundler 按宿主
过滤，未支持目标仅告警跳过）。

## online / offline 变体打包（release-variants Task 16）

桌面端随 GitHub Release 出两套安装包（spec 2026-12-24 §5.2/§5.4/§5.7）：

| 变体 | web dist 源 | sidecar | grammar 动态库 | 安装包命名 |
| --- | --- | --- | --- | --- |
| online（默认） | `vviewer-web-dist.zip`（无 grammars/queries/foreign-assets/engines） | slim server 二进制 | **不打包** | 既有名 `VViewer_<ver>_<arch>…`（无 `offline` 标记） |
| offline | `vviewer-web-dist-offline.zip`（含 `grammars/` `queries/` `foreign-assets/` `engines/` `licenses/`） | 同上 | core grammar 库（规范名，sidecar 同目录） | `VViewer_<ver>_offline_<arch>…`（版本号后插入 `_offline_`） |

### 辅助脚本 `scripts/package-variant.mjs`

环境变量 `VV_DESKTOP_VARIANT=online|offline`（亦可用 `--variant`）；子命令：

- `plan`（或 `--plan`）：dry-run，校验输入并输出 JSON 计划（目标资源清单
  `targetResources`、Tauri 配置覆盖 `tauriConfigOverride`、预期安装包名
  `installerNames`、web dist zip 资产名）；`--out <file>` 落盘计划、
  `--config-out <file>` 落盘配置覆盖。不写 staging 文件。
- `stage`：按计划落位——sidecar 复制为 externalBin 源名
  `src-tauri/binaries/vviewer-server-<triple>[.exe]`（`bundledName`，保留可执行位）；
  offline 另把动态库归一到规范名复制到 `src-tauri/variant-staging/offline/`
  （已 gitignore）并写出 Tauri `--config` 覆盖 JSON（`--config-out`）；
  online 清理陈旧 offline staging 且拒绝 `--grammar-lib`。
- `collect`：归集 Tauri `bundle/` 下 `.deb/.AppImage/.dmg/.exe` 到 `--dist-dir`；
  offline 统一改名为 `_offline` 标记（二次改名/前缀不符即 fail-fast），online
  保持原名并拒绝带 `_offline_` 的文件。

常见输入：

- `--target-triple <triple>`（如 `x86_64-unknown-linux-gnu` /
  `aarch64-apple-darwin` / `x86_64-pc-windows-msvc`）
- `--sidecar <built vviewer binary>`；`--web-dist <dir>` 必须等于
  `tauri.conf.json` resources 源路径 `apps/web/build`（脚本校验变体拓扑与
  `licenses/`）
- 命名区分：`bundledName` = `vviewer-server-<triple>[.exe]`（仅 `binaries/` 落位/
  externalBin 源名）；`installedName` = `vviewer-server[.exe]`（Tauri 2.13.1
  bundler `copy_binaries` / NSIS `generate_binaries_data` 剥离 `-<triple>` 后的
  实际安装名；`plan.sidecar.installedName`、`targetResources.sidecar.destination`
  与 sidecar 同目录不变式均以安装名为准）
- offline：`--grammar-lib <path>`（必填，缺失/空文件/扩展名与平台不符 fail-fast；
  Cargo 产物 `libvviewer_grammars.so` / `.dylib` / `vviewer_grammars.dll` 可直传，
  脚本复制为规范名）
- `--version <ver>`（写入 Tauri 配置覆盖，决定安装包版本名；缺省读
  `src-tauri/tauri.conf.json`）
- `--src-tauri <dir>`（默认 `apps/desktop/src-tauri`；测试夹具可用临时目录）

### grammar 库同目录落位（Tauri 布局语义）

server 加载器只查可执行文件同目录（`server/src/grammar_lib.rs` 候选名：
Linux `libvviewer-grammars.so`/`libvviewer_grammars.so`/`libvviewer-grammars-linux-x86_64.so`；
macOS `libvviewer-grammars.dylib`/`libvviewer_grammars.dylib`；Windows
`vviewer-grammars.dll`/`vviewer_grammars.dll`）。Tauri 的 `externalBin` sidecar
安装名剥离 triple 后为 `vviewer-server[.exe]`，总在主程序同目录，但
`bundle.resources` 在 Linux/macOS 落资源目录
（`/usr/lib/<name>` / `Contents/Resources`），与 exe 目录不同——因此 offline
配置覆盖按平台把库直接放进 exe 目录（与 sidecar 同目录）：

| 平台 | sidecar 安装目录 | 库目的路径 | Tauri 机制（`--config` 覆盖） |
| --- | --- | --- | --- |
| Linux deb/AppImage | `/usr/bin` | `/usr/bin/libvviewer-grammars.so` | `bundle.linux.deb.files` + `bundle.linux.appimage.files`（键=目的路径，值=staging 绝对源路径） |
| macOS | `Contents/MacOS` | `MacOS/libvviewer-grammars.dylib`（相对 `Contents`） | `bundle.macOS.files` |
| Windows | exe 安装根 | `vviewer-grammars.dll`（资源根） | `bundle.resources` 映射（Windows `resource_dir` == exe 目录）；同映射把 web dist 显式落到 `web-dist/` |

- offline sidecar 启动参数保持现状（`serve --port … --emit-ready-line
  --web-dist <resource> --root …`，不传 `--grammar-lib`/`--compute`）：库在同目录
  即被 server 自动加载并启用 Rust 高亮（health 宣告 compute-highlight）；
- online 无库：server 正常启动，日志告警 "grammar library not found"，
  health 无高亮能力，前端回落 CDN wasm / hljs；
- Windows offline 的 `web-dist/` resource 由 `main.rs::resolve_web_dist` 首选
  候选消费（候选序：`VV_WEB_DIST` → `$RESOURCE/web-dist` →
  `$RESOURCE/_up_/_up_/web/build` → 仓库 `apps/web/build`）。

### release.yml 接线命令（Task 17 引用；本任务不改 release.yml）

```sh
# matrix.triple 示例：x86_64-unknown-linux-gnu / aarch64-apple-darwin / x86_64-pc-windows-msvc
# web job 产物：online 为 vviewer-web-dist.zip，offline 为 vviewer-web-dist-offline.zip；
# 对应变体解包到 apps/web/build 后执行（资源源路径固定）。
VERSION="${GITHUB_REF_NAME#v}"

# 1) 构建 sidecar（per-target；Windows 产物带 .exe）
cargo build --release --manifest-path server/Cargo.toml --target "$TRIPLE"
SIDECAR="server/target/$TRIPLE/release/vviewer"
[ "$RUNNER_OS" = "Windows" ] && SIDECAR="$SIDECAR.exe"

# 1b) macOS arm64：sidecar 与 grammar-lib 均需经典链接器 RUSTFLAGS（ld 对 cc scanner
#     目标对齐检查）
#   export RUSTFLAGS='-C link-arg=-Wl,-ld_classic'

# 2) offline 额外构建 core grammar 动态库（cdylib）
#    Linux:  server/target/$TRIPLE/release/libvviewer_grammars.so
#    macOS:  server/target/$TRIPLE/release/libvviewer_grammars.dylib
#    Windows: server/target/$TRIPLE/release/vviewer_grammars.dll
#    （需先生成 server/grammars-core-manifest.json 且有 grammar 源树，见 Task 5）
cargo build --release --manifest-path server/Cargo.toml -p vviewer-grammar-lib --target "$TRIPLE"

# 0b) 解包 web dist 到 apps/web/build 前先清空旧目录（unzip/Expand-Archive -Force
#     不删除旧变体残留文件；Windows PowerShell Expand-Archive -Force 同样只覆盖同名项）
rm -rf apps/web/build && mkdir -p apps/web/build
#    unzip -q vviewer-web-dist*.zip -d apps/web/build（或 Windows Expand-Archive -Force）

# 3) stage：落位 sidecar(+库) 并写 Tauri 配置覆盖（含 version 烙印）
#    临时配置写 RUNNER_TEMP（CI）或 Windows 原生路径（本地 Git Bash 的 $PWD 为
#    /d/... MSYS 路径，直接传给 native node/tauri 会错位；$(pwd -W) 给 Windows 路径）
CONFIG_OUT="${RUNNER_TEMP:-$(pwd -W 2>/dev/null || pwd)}/desktop-tauri-config.json"
VV_DESKTOP_VARIANT=online node apps/desktop/scripts/package-variant.mjs stage \
  --target-triple "$TRIPLE" \
  --sidecar "$SIDECAR" \
  --web-dist apps/web/build \
  --version "$VERSION" \
  --config-out "$CONFIG_OUT"
# offline：同一命令改用 VV_DESKTOP_VARIANT=offline 并追加：
#   --grammar-lib "server/target/$TRIPLE/release/<platform-cdylib-name>"

# 4) Tauri 打包（deb+AppImage / dmg / NSIS 按宿主；配置覆盖已含 version）
pnpm --filter desktop exec tauri build \
  --target "$TRIPLE" \
  --config "$CONFIG_OUT"

# 5) 归集安装包（offline 文件名自动插入 _offline；online 保持原名）
VV_DESKTOP_VARIANT=online node apps/desktop/scripts/package-variant.mjs collect \
  --bundle-dir "apps/desktop/src-tauri/target/$TRIPLE/release/bundle" \
  --dist-dir dist \
  --version "$VERSION"
# offline：VV_DESKTOP_VARIANT=offline（同一 collect 命令）
```

## 运行期路径解析

| 项 | 候选序 |
| --- | --- |
| server sidecar | ① `<主程序目录>/vviewer-server[.exe]`（**release 实际形态**：Tauri 2.13.1 bundler `copy_binaries`/NSIS `generate_binaries_data` 剥离 externalBin 名的 `-<triple>` 后落盘裸名）② `<主程序目录>/vviewer-server-<triple>[.exe]`（兼容/手动布局兜底）③ `src-tauri/binaries/vviewer-server-<triple>[.exe]`（dev） |
| 前端产物 | ① `VV_WEB_DIST` 环境变量 ② `$RESOURCE/web-dist`（offline Windows 覆盖映射落点）③ `$RESOURCE/_up_/_up_/web/build`（默认 resources 打包形态：`../../web/build/` 中 `..` 按官方规则净化为 `_up_`）④ 仓库内 `apps/web/build`（dev） |
| grammar 动态库 | 由 server sidecar 自行解析：显式 `--grammar-lib`/配置 > `VV_GRAMMAR_LIB` > **可执行文件同目录**规范名候选（offline 桌面安装包由打包脚本放到 sidecar 同目录；online 不打包 → 降级无 Rust 高亮） |
| 浏览根 | `HOME`（无则 `USERPROFILE`） |

server 额外参数固定：`serve --port <粘性|0> --emit-ready-line`（粘性=上次成功
端口，应用配置目录下 `desktop-shell.json`；被占回退内核分配）。

## 手动冒烟清单

九步主路径 + 故障路径抽查，GUI 无法在 CI 内验证，发布前按下表人工冒烟（dev 与
打包产物各过一遍）：

| # | 步骤 | 预期 |
| --- | --- | --- |
| 1 | 启动应用（`pnpm --filter desktop dev` 或安装产物后启动） | 窗口出现并加载页面；启动期间无空白卡死（就绪上限 15s） |
| 2 | 观察窗口地址内容 | 页面来自 `http://127.0.0.1:<端口>/`（端口=粘性复用或内核分配），标题 VViewer |
| 3 | 在页面中打开一个本地目录 | 目录列表正常渲染（浏览根=家目录） |
| 4 | `j`/`k` 上下移动条目 | 键位导航生效 |
| 5 | 不关窗，再次启动同一应用 | 不出现第二个实例，既有窗口被唤起置前（单实例） |
| 6 | 关闭窗口退出 | `pgrep -f vviewer-server` 无残留（子进程被回收） |
| 7 | 启动后 `kill -TERM <壳pid>`（unix-only；Windows 的 ctrlc 只映射 CTRL_C/CTRL_BREAK，无 SIGTERM 面） | 应用退出且 `pgrep -f vviewer-server` 无残留（信号路径回收子进程） |
| 8 | 改一项设置 → 完全退出 → 重启 | 设置保留（origin 稳定生效）；`ss -tlnp`/`lsof -iTCP -sTCP:LISTEN`（Windows 用 `netstat -ano`）可见 vviewer-server 监听端口与上次一致 |
| 9 | 人为占用粘性端口（如 `nc -l 127.0.0.1 <port>`）→ 启动 | 应用正常可用（回退随机端口）、无错误窗；旧粘性端口的既往设置本次不可见；本会话新改的设置在下次启动保留（回退端口已写回成为新粘性，D6） |

故障路径抽查（**发布前必过项**，非可选）：

> 这是 C1/C2 类运行期缺陷（插件未注册、平台路径解析落空等——编译期与
> 单测均无法暴露、只在目标平台真实运行时触发）的唯一抓取手段。门禁：
> **至少 Linux 一平台本地必过**；**Windows/macOS 每平台 CI 首跑出包后人工
> 过一遍**（此后回归可抽查）。

- 临时改名为 sidecar 缺失 → 启动弹原生错误窗（含 stderr 摘要），「重启服务」
  恢复改名后可重启成功；「退出」则应用退出且无残留进程。点击后错误窗立即可
  交互（异步重启），就绪后原窗导航。
- `pkill -f vviewer-server`（模拟运行中崩溃）→ 错误窗弹出，可重启恢复。
