# vviewer server 部署指南

面向使用者的精简版：把 vviewer 文件服务器跑起来，让浏览器（本地或局域网）查看一个目录。
完整参数说明与安全细节见 [server/README.md](../server/README.md)。

## 三步部署

```bash
# 0. 干净克隆首次：生成源清单/查询/主题/扩展名清单（生成物不入库；需联网；缺它
#    构建会报错并提示 pnpm gen:sources）
pnpm install
pnpm gen:sources

# 1. 构建（仓库根执行）
pnpm build:all        # = pnpm build（前端 → apps/web/build）+ cargo build --release（→ server/target/release/vviewer）

# 2. 启动（本机使用：无需 token）
./server/target/release/vviewer serve --root /path/to/your/data --web-dist apps/web/build

# 3. 打开 http://127.0.0.1:8321，点 TopBar「连接服务器」，输入地址后连接
```

发布物为 slim 主二进制 `vviewer` + 前端静态目录（`--web-dist` 指定）；需要服务端 Rust
高亮时另加可选 grammar 动态库（`libvviewer-grammars.so`，见下节）。本地构建完整说明见
[server/README.md](../server/README.md)。

## 联网版 / 离线版与 grammar 动态库

每个 GitHub Release 同时提供联网版（online，默认名）与离线版（offline，名称含
`-offline` / `_offline`）资产：

| 资产 | 用途 |
| --- | --- |
| `vviewer-linux-x86_64` | online server 主体（slim，无内置 grammar） |
| `vviewer-web-dist.zip` | online web 前端（无内置 grammar/queries/foreign/引擎；运行时走 npm CDN） |
| `libvviewer-grammars-linux-x86_64.so` | 独立 core grammar 动态库（online server 按需自配） |
| `vviewer-offline-linux-x86_64.tar.zst` | **offline server 单一离线包**：`vviewer` + `libvviewer-grammars.so`（同目录）+ `web-dist/` + `LICENSES/` + README |
| `vviewer-web-dist-offline.zip` | offline web 前端（内置 core grammar/queries、7 个允许的图表引擎、foreign 合并树、`licenses/`） |
| `VViewer_<ver>_offline_<arch>…` | offline 桌面安装包（含 grammar 库与 offline web dist；online 桌面保持无 `_offline_` 原名） |
| `vviewer-grammars-gpl-<ver>.tar.zst` / `...-source-...tar.zst` / `vviewer-rust-licenses-<ver>.tar.zst` | GPL 可选 grammar 包与对应源码、Rust crate 许可全文（许可位置与体积门限见根 README「发布产物」） |

offline server 解包即用：

```bash
tar --zstd -xf vviewer-offline-linux-x86_64.tar.zst -C /opt/vviewer-offline
/opt/vviewer-offline/vviewer serve --root /srv/data --web-dist /opt/vviewer-offline/web-dist
```

同目录的 `libvviewer-grammars.so` 启动时自动加载（health 宣告 `compute-highlight` +
`computeLanguages`，`POST /api/compute/highlight` 启用），**无需 `--compute`**。online
server 使用独立 grammar 库时：把 `libvviewer-grammars-linux-x86_64.so` 复制为可执行同目录的
规范名 `libvviewer-grammars.so`（或经 `--grammar-lib` / TOML `grammar_lib` /
`VV_GRAMMAR_LIB` 指定）。库缺失/损坏/ABI 不匹配只告警并继续启动（不返回非零退出码），
health 不再宣告 `compute-highlight`/`computeLanguages`，前端自动回落本地 wasm/hljs；
`--compute` 仍只控制 markdown/diagram 端点与 `compute` 能力宣告（不再附带高亮）。

**本地构建**：主二进制只需 `pnpm gen:sources` 产出的 `languages.json`；grammar 动态库需
全量 grammar 源树 + `gen-licenses` 产出的 core manifest：

```bash
pnpm gen:sources
node tools/grammar-builder/build.mjs --fetch
node tools/grammar-builder/gen-licenses.mjs
cargo build --release --manifest-path server/Cargo.toml -p vviewer-grammar-lib
```

grammar 动态库原生编译源树，**不需要** `build.mjs --self-build --all`（该步仅构建 offline
web/vsix 高亮所需的 wasm 资产）。

前端变体：`pnpm --filter web build:online`（联网版）/ `build:offline`（离线版；另需
`tools/offline-assets` 产物，见 `tools/offline-assets/README.md` 且 offline wasm 需先
`--fetch` + `--self-build --all`）。GPL 可选 grammar 默认不内置、不进入 server 动态库；前端
用户可通过设置中心「网络资源 → 语法高亮（grammar CDN）→ 自定义」显式指向自托管 GPL 包
（自定义档会替换构建期 core 多基：online 版须在多基中同时保留 core 分包基址或自托管/服务端
层 core + GPL base；offline web-dist 同源层已内建 core，可只填 GPL base；详见根
[`README.md`](../README.md)）。旧版本补救步骤见
[`release-license-runbook.md`](release-license-runbook.md)。

## 出站 TLS：运行镜像必须自带系统 CA 证书包

vviewer 的**出站 HTTPS**（kroki 图渲染转发、kroki 上游、S3/WebDAV 静态挂载）
走 reqwest 的 rustls 后端。自 reqwest 0.13 起，TLS 信任源是**操作系统的 CA 证书库**
（不再是编译期内置的 webpki 根）——所以**运行镜像必须自带 CA 证书包**：

- Debian/Ubuntu 系：`apt-get install ca-certificates`
- Alpine：`apk add ca-certificates`
- RHEL/Fedora 系：`ca-certificates`（通常已预装）

**CA 信任源不可用时服务直接拒绝启动**（不是静默降级），stderr 打印根因后以退出码 2 结束。
两种根因的处置面不同，**不要混为一谈**：

- **镜像没装 CA 证书包**（`ca-certificates` 缺失）——装包即可（上面的三条命令）；
- **包装了，但 CA 库为空 / 加载失败**（库目录为空、证书文件损坏、加载器报错等）——
  装包解决不了，须排查系统信任库本身的内容与可读性，或改用 `SSL_CERT_FILE`
  指定一份可用的 CA bundle。

两条路径落到**同一句** stderr（服务侧不区分「没装」与「装了但库为空」——根因都表现为
「加载不到任何信任锚」）。**两处的形态不同，但都展开 source 链**（含内层根因）：

> **已实测复现（2026-12-06，SSL_CERT_FILE/DIR 指向不存在路径 → 两条 stderr 逐字一致、exit 2）**
> ——即下方两段样例**均已本机实跑复现**，不再是按代码路径推导的形态。

kroki 侧（冠「TLS 信任源初始化失败」根因提示）：

```
error: kroki http client init: TLS 信任源初始化失败（reqwest 0.13 起 TLS 信任源为系统信任库；
常见根因为系统 CA 证书库缺失/为空/加载失败——运行镜像需安装 ca-certificates，或用
SSL_CERT_FILE 指定 CA bundle）：builder error ← unexpected error: No CA certificates were loaded from the system
```

storage 侧（静态挂载的 S3/WebDAV，冠 `http transport init:` 前缀）：

```
error: http transport init: http client build: builder error ← unexpected error: No CA certificates were loaded from the system
```

**两处的差异只是前缀与提示语**（kroki 侧多一句「装 ca-certificates / 设 SSL_CERT_FILE」
的根因提示，storage 侧无）——**展开形态同款**（`顶层 ← 内层根因`，共用同一个展开
helper）。此前 storage 侧**不展开** source 链（只印顶层笼统的 "builder error"、
看不到内层根因），与 kroki 侧不一致；收口档 B-2 已把两处统一为同一展开实现。
注意：带静态挂载的部署里 **storage 侧先失败**（挂载装配早于 kroki 装配），故先看到
的是 storage 那一行。

用自签证书或内部 CA 的部署（如内网 kroki 上游、私有 S3 端点），把根证书装进系统
信任库即可（`/usr/local/share/ca-certificates/` 下放 `.crt` 后执行
`update-ca-certificates`）；也可用 `SSL_CERT_FILE` 指向自备的 CA bundle 文件。
**`SSL_CERT_DIR` 指向自备哈希证书目录是上游 `rustls-native-certs` 声明支持的
环境变量，但本仓实测并未单独验证过它**：实测中 `SSL_CERT_DIR` 指向的是**空目录**，
实际生效的是 `SSL_CERT_FILE`（对照 C：改 `SSL_CERT_FILE` 指向私有 CA 后握手成功）。
故**优先用 `SSL_CERT_FILE`**；若部署要依赖 `SSL_CERT_DIR`，须自行复测。

## 多数据根（--root 多值）

一个实例可同时暴露多个目录，`--root` 重复传参即可：

```bash
./server/target/release/vviewer serve \
  --root /srv/docs --root /srv/code --web-dist apps/web/build
```

多根语义（单根部署完全不受影响，API 形状与历史逐字节一致）：

- **目录树/文件**：`/api/tree`、`/api/file` 接受可选 `root=<n>` 参数（0 起），
  缺省 = 0 号根；前端在 workspace 里添加「后端路径」来源时可选择根与根内子目录。
- **跨根搜索**：`/api/search` 不带 `root`（且不带 `path`）时**缺省跨全部根**搜索，
  命中帧携带命中根索引 `"root": <idx>`，文件路径相对各自根；`root=<n>` 限定单根时
  帧不带 root 字段（此时才允许携带 `path`）。
- **SSE 变更推送**：多根部署的 `changed` 帧按根分组下发，每帧带 `"root": <idx>`；
  单根帧形状不变。
- **health 宣告**：多根部署 `GET /api/health` 附 `roots: <根数量>`（仅数量，不暴露
  根路径）；单根省略该字段。

根之间应是相互独立的目录：嵌套根（根 B 在根 A 内）的路径归属按索引序取首个命中
前缀，B 内路径会被归到 A——请避免嵌套。

跨文件搜索依赖 ripgrep（rg）——**可选**：缺失时自动降级系统 grep（功能差异：无大文件跳过、结果顺序不保证、正则为 ERE 方言、无列定位）；两者皆缺时搜索退回浏览器内执行。`GET /api/health` 经 `searchEngine` 字段宣告实际引擎。

## 局域网使用

```bash
./server/target/release/vviewer serve --root /path/to/data --web-dist apps/web/build \
  --allow-lan --token-gen
# 启动即打印随机令牌，如：a1b2c3…（64 位 hex）
```

其他设备访问 `http://<本机IP>:8321`，连接时填该地址 + 令牌。
`--allow-lan` 不配 token 会拒绝启动——局域网暴露必须鉴权。

## 纯 API 模式（前端托管在别处）

前端已经部署在静态站点（如 `https://viewer.example.com`）时，server 只出 API：

```bash
./server/target/release/vviewer serve --root /path/to/data --cors-origin https://viewer.example.com --token-gen
```

`--cors-origin` 填前端站点的精确 origin（协议+域名+端口）。前端 TopBar 里填本服务地址连接。

## systemd 常驻

```ini
# /etc/systemd/system/vviewer.service
[Unit]
Description=vviewer file server
After=network.target

[Service]
User=viewer
ExecStart=/opt/vviewer/vviewer serve --root /srv/vviewer-data --web-dist /opt/vviewer/web --token-gen
# 需要服务端高亮时把 libvviewer-grammars.so 放 /opt/vviewer/ 同目录，或加：
# ExecStart=/opt/vviewer/vviewer serve --root /srv/vviewer-data --web-dist /opt/vviewer/web --grammar-lib /opt/vviewer/libvviewer-grammars.so --token-gen
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
```

`--token-gen` 每次重启换新令牌（journal 里查）；要固定令牌见 server/README.md 的
Environment 传参写法。

## 日志与轮转

默认日志走 stdout（tracing 格式化）。默认过滤 `info,notify=error`：notify crate
的扫描 WARN（如数据根存在指向外部的 symlink、权限不足目录时的轮询报错）默认
静默，需要排查时用 `RUST_LOG` 覆盖：

```bash
RUST_LOG=info,notify=warn ./server/target/release/vviewer serve --root /path/to/data
```

长时间常驻二选一：

1. **systemd/journald（推荐）**：日志进 journald，自带大小上限与轮转
   （`journald.conf` 的 `SystemMaxUse` 等）；
2. **`--log-file <PATH>`**：服务端直接写文件，超过 10MB 自动滚动为
   `<PATH>.old`（单备份覆盖式）。

⚠️ 不要用 `nohup … > file 2>&1` 裸重定向到文件：无轮转无上限。数据根内存在
越界 symlink / 不可读目录时，旧版本曾出现日志无界增长与 CPU 空转（BUG-68，
2026-10-10 已修复并默认过滤 notify 扫描告警）；即便修复后，裸重定向也使任何
未预期的日志增长直达磁盘。

数据根内的不可读目录（权限拒绝，非 symlink）**已跳过子树**（2026-12-22，
D11）：watcher 建监听改为逐目录注册，不可读子树整棵跳过，其余可读目录保持
实时监听（健康仍为 Ok，不再降级轮询消耗 CPU）；新建目录、不可读目录 chmod
转可读后由事件驱动补挂恢复监听。两个仍需知悉的边界：**root 目录自身不可读**
仍走既有失败/降级路径（健康非 Ok，恢复权限后自愈）；目录**尚不可读期间**其
内部变更事件丢失（转可读后恢复，不可读期间请按需刷新页面）。

## 常见问题

**连接提示「鉴权失败：令牌缺失或错误（HTTP 401）」**
服务器配了 `--token`/`--token-gen`，连接时必须填同样的令牌。`--token-gen` 的令牌在启动
stdout（systemd 下在 journal：`journalctl -u vviewer | grep -E '^[0-9a-f]{64}$'`）。

**连接提示「无法连接 …：网络错误或地址不可达」**
地址写全 `http://IP:端口`；确认服务在跑（`curl http://127.0.0.1:8321/api/health` 应返回
JSON）；跨设备访问检查防火墙放行端口。地址不带 scheme 会自动补 `http://`。

**目录树为空或看不到隐藏文件**
`--hidden` 会隐藏 dot 开头文件；默认显示全部。树为空检查 `--root` 是否指对目录。

**浏览器控制台 CORS 报错、连接不上**
前端与 server 不同源（静态托管 vs API）时，server 必须加
`--cors-origin <前端完整origin>`；同源部署（`--web-dist`）不需要。

**文件改了但页面没自动刷新**
自动刷新依赖 inotify（Linux）。网络文件系统（NFS/SMB 挂载目录）上 watcher 收不到事件，
刷新需手动重开 tab；root 目录本身被删后 watcher 失效，重启服务恢复。watcher 故障期间
服务器会推送 `watch-degraded` 降级帧（PollWatcher 轮询续推 changed）、恢复后推
`watch-recovered`，不再使用旧 `watch-error` 帧。

**升级/重新部署后高亮或离线行为异常（白屏、高亮全走 hljs、无 .wasm 请求）**
浏览器可能残留旧版本 Service Worker：旧 SW 与新构建产物失配时会静默吞掉全部运行时
路由（precache 有 html 键缺失的历史版本尤其如此）。**升级部署后请对站点做一次硬刷新
（Ctrl+Shift+R），异常仍存则在 DevTools → Application → Storage 清除站点数据后重开**。
干净环境下本地 tree-sitter 主路径已验证正常（复测记录见 docs/e2e/code-highlight-degrade.md §5）。

**Windows 上路径带 `\` 会怎样**
路径校验按 `/` 分段，`\` 不是分隔符：`..\` 穿越形态经 canonicalize 越界校验一律 403；
Windows 主机上合法反斜杠路径 canonicalize 正常解析返回 200；POSIX 主机上 `\` 按字面
文件名处理得 404。建议统一用 `/` 或直接从目录树点击导航。

**安全边界**
服务只读；路径穿越（`../`、编码绕过、symlink 出 root）一律 403。但请理解：给谁 token
就等于把 `--root` 下所有文件（含 `--hidden` 隐藏项）读权限交给他；TOCTOU 窗口在多用户
主机上不可忽略，敏感环境请用专用低权限账户运行。

## ADR：不做 RustEmbed 内嵌前端产物（M7 收官裁决）

**背景**：发布物当前为 `vviewer` 二进制 + `apps/web/build/` 静态目录（`--web-dist` 指定）。
社区常见做法是用 `rust-embed`/`include_dir` 把前端产物编译进二进制，得到真正的"单文件"分发。

**裁决：不做。** 理由：

1. **`--web-dist` 已满足单二进制分发语义**。发布即"一个可执行文件 + 一个静态目录"两个
   产物，拷贝/打包成本与单文件方案无实质差异；真正追求单文件的场景（如 curl | sh 一把梭）
   不是本项目的目标形态。
2. **内嵌引入构建顺序耦合**。cargo build 需要前置 `pnpm build`（产物进入编译期资源），
   `pnpm build:all` 的两步顺序从"约定"升级为"硬依赖"；开发期每次改前端都要重编 Rust 才能
   在二进制里看到效果（或引入 debug 期双路径读取逻辑），构建系统复杂度净增。
3. **收益面窄**。grammar wasm（online 版不内置、运行时从 CDN 拉；offline 版构建期生成 core
   全量）、libarchive wasm 等运行时资产本就无法全部内嵌（体积与按需加载设计），内嵌只省
   "拷贝一个目录"，改善有限。

**后果**：`--web-dist` 保持唯一前端挂载通道；未来若出现明确的单文件分发需求（如单文件
Demo 发布），再评估 include_dir 仅内嵌 index.html 占位页的折中方案。
