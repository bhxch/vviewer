# e2e 真实资源验证、功能点覆盖度 95% 与组合场景补强 — 设计

日期：2026-12-21
范围：`apps/web/e2e`（新增 helper/spec）、`apps/web/src/lib/fontPresets.ts`、
`packages/vviewer-highlight/src/vscodeIcon.ts`、`apps/web/src/lib/vsixImport.ts`、`docs/e2e`
状态：已批准（用户指令立项，2026-12-21）

## 1. 意图与动机

用户要求（2026-12-21）：

1. 对当前版本做**全面 e2e 验证**；
2. 在现有 e2e 基础上继续扩大功能点，**功能点覆盖度 ≥95%**，并覆盖**功能的组合使用**；
3. 允许获取**真实存在的外部资源**做测试验证——仍以 **URL 在运行期引入、不提交二进制**；
4. **OpenVSX 插件用真实的**；**字体真实验证是否生效**；**tree-sitter 做冒烟测试**；
5. 尽可能通过 e2e **发现问题并解决问题**。

## 2. 基线（2026-12-21 实测）

- 执行：`node .temp/e2e-gate/run.mjs --label baseline-2026-12-21`
  （`build:e2e:variants` + `build:e2e` + 全量 chromium/mobile）。
- 结果：**1883 passed / 4 failed / 293 skipped**，用时 21.1m。
- 4 条 failed 全部是本机沙箱环境限制：浏览器无代理凭据、无法访问
  `cdn.jsdelivr.net`（错误文本 `Failed to fetch dynamically imported module:
  https://cdn.jsdelivr.net/npm/@file-viewer/assets-…`）。涉及
  `b-foreign-office` FO-04、`b-foreign-office-2` FO2-01/FO2-04、
  `b-user-feedback` UFB-03a——均为依赖 CDN 资产的 foreign 渲染组；CI 直连网络
  下既有基线为绿，非产品回归。
- 293 skipped 构成：绝大多数为 mobile project 对桌面专属用例的设计性跳过
  （`test.skip(project.name !== 'chromium')`）；chromium 侧约 60 条 =
  真网软锚（CDN-01/04、DSV-04/06、WTS-01、OVX-05、SWR-ROUTE-05/06/08/09/10、
  GRF 真网锚）在离线判定下 skip ＋ 设计性 `test.fixme`（SHELL-07 FS Access 原生
  选择器、PWA-06/2 触摸惯性、BUG-37 yaml CI 敏感）。
- 既有测试里已发现的两处**真实世界缺陷**（详见 §4.7，均待修复）：
  1. `FONT_PRESETS` 四个 single 型字体（JetBrains Mono / Fira Code / Iosevka /
     Inter）的 jsdelivr + unpkg URL 均为 404（版本段写法少了 `@`）；既有测试
     用 mock 源按同一错误 URL 拦截，掩盖了缺陷。
  2. 真实 VS Code 图标主题（`vscode.vscode-theme-seti`、`file-icons.file-icons`）
     的 `fonts[].src` 是官方对象形态 `[{ path, format }]`，而
     `vscodeIcon.ts` 只认字符串形态 → 字体被丢弃、字形不渲染（`file-icons`
     因 `fontId` 引用悬空则整包拒绝）；`contributes.iconThemes[].label` 的
     `%themeLabel%` NLS 占位符也未解析。

## 3. 方案比较与选定

### 3.1 真实资源如何进入测试

| 方案 | 做法 | 取舍 |
|---|---|---|
| A 浏览器直连真网 | playwright config 注入代理凭据让浏览器出网 | 本机需代理、CI 无代理；会让既有「应失败/应降级」的离线用例意外出网，破坏确定性；不选 |
| **B Node 侧抓取 + `page.route` 下发（选定）** | 测试进程内用 Playwright `request.newContext({ proxy })` 按 env 代理抓取真实 URL（CI 无代理即直连），缓存后经 `page.route` fulfill 给浏览器 | 浏览器保持离线/确定性、SW block 可控；真实字节走完整产品管线；本机/CI 同一路径；不提交任何二进制 |
| C 提交真实夹具 | 把字体/vsix/源码入库 | 用户明确「url 引入不提交」；否决 |

### 3.2 覆盖度口径

- **功能点（FP）**：用户可观察的产品能力/行为（如「打开 .png 渲染图片」「en locale
  错误卡无汉字」「挂载行失败留痕可复制」），登记在
  `docs/e2e/coverage-matrix.md`，每条带源码/文档依据。
- **covered**：至少一条 e2e 黑盒用例以可证伪断言覆盖该 FP 的核心用户行为；
  **partial**：只覆盖多分支中的一支（核心仍算覆盖，但单列深度缺口）；
  **gap**：无 e2e；**excluded**：不可自动化（原生选择器/真机手势/OS 权限）或设计
  非目标（SVG 图标主题、后台自动更新等），须写明理由。
- **功能点覆盖率** = (covered + partial) / (FP 总数 − excluded)，目标 **≥95%**；
  另列「partial→covered 深化项」与「组合场景矩阵」覆盖率。
- 口径诚实性由 matrix 文档的自查节约束：每条 gap 必须落到新用例或 excluded 理由。

## 4. 设计

### 4.1 `apps/web/e2e/realResources.ts`（共用 helper，非 spec）

- `readProxyFromEnv()`：解析 `HTTPS_PROXY`/`https_proxy`/`HTTP_PROXY`/`http_proxy`/
  `ALL_PROXY`/`all_proxy`（`http://user:pass@host:port` → `{ server, username,
  password }`，凭据 `decodeURIComponent`）；无代理 env 返回 `undefined`（CI 直连）。
- `fetchReal(url, opts)`：Playwright `request.newContext({ proxy, timeout })` 发起
  GET，跟随重定向（APIRequestContext 默认），返回 `{ status, headers, body(Buffer) }`；
  模块级缓存（同一 worker 进程内同 URL 只抓一次）+ in-flight 去重；失败抛
  `RealResourceError`（含 URL 与底层原因）。
- `realReachable(probeUrl, timeoutMs)`：短超时探测，供 `test.skip(true, 原因)` 判据。
  不得用于掩盖 404/布局漂移：探测只判「网络是否可达」，资源 404 应让用例红。
- `routeReal(page, urlPrefix | predicate)`：注册 `page.route`，命中 URL 用 `fetchReal`
  取真实响应并 `fulfill`（透传 `status` 与 `content-type`/CORS 等响应头；剔除
  `content-encoding`/`content-length`/`transfer-encoding`/`connection` 等逐跳头——
  APIRequestContext 返回已解压 body）。上游失败时 `fulfill(502)` 让 UI 断言给出
  可见错误。返回命中日志数组供因果断言。
- `routeRealMap(page, prefix, resolver)`：同一前缀下按 URL 取真实字节（字体 CSS 相对
  引用的 `@import`/woff2 切片、OpenVSX 多端点、CDN 语法包文件）。
- 约定：用到 `page.route` 拦截外部资源的 spec 一律 `test.use({ serviceWorkers:
  'block' })`；真实资源用例「仅 chromium project」执行避免双 project 重复抓取
  （`testInfo.project.name !== 'chromium'` skip，WTS-01 先例）；离线/不可达
  → skip 并注明原因。

### 4.2 真实 OpenVSX（`b-real-openvsx.spec.ts`，OVX-06..）

真实包：`zhuangtongfa.material-theme`（One Dark Pro，5 主题，~344KB）、
`zhuangtongfa.material-theme@3.20.6`→`3.20.7`（更新闭环）、
`vscode.vscode-theme-seti`（iconTheme，55KB，真实 `seti.woff`）、
`file-icons.file-icons`（iconTheme，597KB，多字体 fontId）、
`esbenp.prettier-vscode`（无主题，manifest 预检拒绝，3.6MB 整包不得下载）。

- OVX-06 真实颜色主题安装（标识形态）→ 应用 → `style#vv-code-theme` 出现真实主题
  颜色、代码 token computed 色随之变化。
- OVX-07 真实图标主题安装（`vscode.vscode-theme-seti`，走真实 vsix 对象型 `src`
  与 `%themeLabel%` NLS）→ 应用 → 树行 `.vv-file-icon` 字形、图标 FontFace 注册、
  主题名解析为 NLS 值（非 `%themeLabel%`）。
- OVX-08 真实多字体图标主题（`file-icons.file-icons`）→ 应用 → `fontId` 命中的
  字形与 per-definition 字族渲染（覆盖多字体路径）。
- OVX-09 真实更新闭环：装 `zhuangtongfa.material-theme@3.20.6` → 检查更新读真实
  最新版 → 更新 → 版本 pill 刷到 3.20.7、引用 id 不变、注入主题刷新。
- OVX-10 真实非主题扩展（`esbenp.prettier-vscode`）→ 预检拒绝，零 `.vsix` 请求。
- OVX-11 真实输入形态覆盖：页面 URL 形态安装真实主题 + 不存在的扩展返回真实
  HTTP 404 错误面（不崩、不落库）。
- OVX-12（迁移）既有 OVX-05 真网冒烟改为 helper 下发，本机可跑（真实字节不变）。

### 4.3 真实字体生效（`b-real-fonts.spec.ts`，FNT-21..）

真实字体 URL：`https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2`
（21KB）、`https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/style.css`（含
`@import` 与切片 woff2）、`https://unpkg.com/@fontsource/fira-code@5.3.0/files/fira-code-latin-400-normal.woff2`。

- FNT-21 真实网络字体（URL 通道）添加 → 应用代码槽 → **生效三证**：
  `document.fonts` 中 face `status === 'loaded'` 且
  `document.fonts.check('16px "…"') === true`；computed `font-family` 首项命中；
  canvas 测量同串在真实字体 vs 回退字体下宽度不等（证明字形字节真被使用）；
  reload 后 IDB 恢复仍生效；删除后回落默认栈且 face 注销。
- FNT-22 真实预设一键添加（JetBrains Mono / Inter single 型 jsdelivr 源）→ 生效
  三证（直接暴露并回归 §4.7-1 的 URL 缺陷）。
- FNT-23 真实 CSS 型预设（LXGW WenKai，jsdelivr style.css + @import + 切片）→
  link 载入 `loadState=ready` 徽标、`document.fonts` 出现对应族、应用 UI 字体槽后
  中文样张 canvas 宽度与回退字体不等（真实中国字形生效）。
- FNT-24 真实字节上传通道（Node 取回的 woff2 经 `setInputFiles` 上送）→ 生效三证。
- FNT-25 真实字体来源健康检查：逐条 `fetchReal` 7 个预设的全部 14 个源 URL，
  断言 2xx 且 content-type 为字体/CSS（把「源 URL 漂移」变成确定性红灯，覆盖
  jsdelivr / unpkg / npmmirror 三源）。
- FNT-26 真实字体 × 代码字号 × 行高 × reload 组合（字号 16 + 行高 24 + 真实字体
  computed/宽度 + 行点击映射不错位）。

### 4.4 tree-sitter 冒烟（`b-real-tree-sitter.spec.ts`，TSS-01..）

真实源码：`raw.githubusercontent.com` 固定 tag 的文件（Rust/TS/Python/Java/Go/C/
C++/Bash/HTML/CSS/JSON/YAML/OCaml 等），经 helper 抓取后注入。

- TSS-01 CI 11 语核心矩阵（javascript/typescript/bash/html/css/json/python/rust/
  java/yaml/ocaml 中分批）：逐语言断言状态栏 `高亮: tree-sitter`、存在 `ts-*`
  span、`hljs-*` 为 0、无错误卡、内容行数与源一致。
- TSS-02 本地扩展语言矩阵（c/cpp/go/vue 等，按当前盘面 manifest 有无 grammar
  决定 skip）：真实源码 tree-sitter 生效（含 scanner 语法）。
- TSS-03 真实 CDN 语法包端到端：设置 custom grammar CDN 指向已发布 npm 包
  `https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p3/grammars/`，
  路由改同源 manifest 移除 `java`；打开真实 Java 源码 → CDN 层真实 manifest +
  `java.wasm` 命中、tree-sitter 生效、无 hljs 兜底（替换既有全 mock 的 GRF/CDPX）。
- TSS-04 真实源码 × 大纲 × 文件内搜索组合：真实 Rust/Go 源码 → tree-sitter 生效，
  右栏大纲出现结构条目，`/` 搜索命中词跳转后 ts-* 仍完整、行号一致。
- TSS-05 真实运行时直链：`web-tree-sitter.wasm` 从真实 jsdelivr 抓取（helper
  内校验 wasm 魔数 `0061736d`）并由 route 下发初始化解码链（补 WTS-01 仅探测 URL
  不实际启动的缺口）。

### 4.5 真实媒体 / URL 源（`b-real-resources.spec.ts`，RRL-01..）

- RRL-01 真实 PNG（raw.githubusercontent 公开图）+ 真实 1 页 PDF（W3C dummy.pdf）
  经「打开 URL」源打开：图片 naturalWidth>0、PDF canvas 就位、零错误卡、无
  Content-Type 依赖（raw 返回 octet-stream 时按签名/扩展名派发）。
- RRL-02 真实 DOCX/XLSX/PPTX/ZIP 经 URL 源打开：各落对应渲染容器，无错误卡。
- RRL-03 真实 markdown 外部图片：外链真实 PNG（经「允许外部图片」档 + route 真实
  字节）→ 图片自然尺寸就位、零外链拦截错误；禁止档对照为占位。
- RRL-04 真实源码经 URL 源打开（text/plain octet-stream）：识别语言并高亮，内容
  与源字节一致（校验长度/首尾行）。

### 4.6 组合场景与功能点缺口补强

依据六簇测绘（`docs/e2e/coverage-matrix.md` §3 组合矩阵）落地：

| 编号 | 落点 | 组合/缺口 | 核心断言 |
|---|---|---|---|
| COMBO-01 | `b-real-combos.spec.ts` | 真实 OpenVSX 颜色主题 × 真实字体 × 真实源码 tree-sitter × 字号 | token 颜色随真实主题变化、字体宽/族生效、ts-* 完整、行高随字号 |
| LZ-30 | `b-layout-zen-deep.spec.ts` | zen × 全局搜索 / 文件内搜索 / 灯箱 / 导出面板 | 逐层 Esc 只关浮层不退 zen；退出后状态复原 |
| STR-AUTO-01 | `b-sse-size-backfill.spec.ts` | autoRefresh 运行期关闭/打开 × SSE changed × 手动刷新 | 关闭期不重渲不回填；手动刷新仍有效；重开恢复 |
| STR-WATCH-01 | 同上 | watch-error 状态栏正向提示 + 重连复位 | 提示出现、连接恢复后消失 |
| ENC-03 | `b-encoding-detect.spec.ts` | UTF-16BE / UTF-32BE / UTF-8 BOM + GB18030 精确矩阵 | 编码行正确、解码无乱码、搜索命中 |
| PWA-10 | `fix-pwa.spec.ts` | manifest / theme-color / 图标运行期契约 | 4 图标 200 + PNG 魔数、display/mode 在场 |
| PWA-11 | `fix-pwa.spec.ts` | 离线深链 + `/api/*` 不入缓存 | 离线导航仍出壳、缓存无 /api 条目 |
| GIT-13 | `b-git-panel.spec.ts` | worktree `.git` 文件形态 | 树内 `.git` 文件且 gitdir 收敛子树内 → Git 段出现 |
| TSL-01 | `b-real-combos.spec.ts` | tree-sitter × 大纲 × 搜索（见 TSS-04） | 见 TSS-04 |

### 4.7 已定位缺陷与修复

1. **字体预设 single 型 URL 404**（`apps/web/src/lib/fontPresets.ts`）
   - 现状：`fontsourceSingle` 生成 `https://cdn.jsdelivr.net/npm/@fontsource/x/5.3.0/files/…`
     与 unpkg 同形，实际 404；正确为 `…/@fontsource/x@5.3.0/files/…`。
   - 修复：URL 构造改 `@${ver}`；`fontPresets.test.ts` 收紧断言（single 型 URL
     必须含 `@\d+\.\d+\.\d+/`；删除 `|\/` 兜底）；同步 `b-fonts-preset-sources.spec.ts`
     顶部常量镜像；新增 FNT-25 真网健康锚与 FNT-22 真实预设 e2e。
2. **图标主题 fonts[].src 对象形态不支持**（`packages/vviewer-highlight/src/vscodeIcon.ts`）
   - 现状：`sanitizeFonts` 只接受字符串 src；VS Code 官方主题标准为
     `[{ path, format }]`（真实 seti / file-icons 均如此）→ 字体丢失、字形不渲染、
     fontId 悬空整主题被拒。
   - 修复：`src` 元素支持字符串与 `{ path, format? }` 对象（`path` 仍过
     `isRelativeFontSrc` 白名单），格式沿既有 `format` 字段；单测补对象形态与
     fontId 保留；e2e OVX-07/08 真实扩展回归。
3. **NLS 占位符标签未解析**（`apps/web/src/lib/vsixImport.ts`）
   - 现状：真实扩展 `contributes.iconThemes[].label = "%themeLabel%"`（seti）原样
     上屏。
   - 修复：`readVsixContributions` 读取 `extension/package.nls.json`（若存在），
     `%key%` 命中则替换（缺键/坏 JSON 回落原 label）；单测补 NLS 解析与回退；
     e2e OVX-07 断真实标签。
4. **外网 CDN 依赖用例本机不可跑**（基线 4 failed）
   - 现状：foreign 渲染组 4 条用例直接由浏览器拉 `cdn.jsdelivr.net`；
   - 处置：用 `realResources.routeReal` 在相关 spec 的 CDN 资产请求上走 Node 代理
     抓取下发（真实字节不变），使本机与 CI 同绿；并迁移 OVX-05 等真网软锚到 helper。
     （若个别用例改造成本过高，保留 skip 并在 matrix 登记，不影响产品结论。）

## 5. 功能点覆盖矩阵（交付物）

`docs/e2e/coverage-matrix.md`：

- §1 口径（FP/covered/partial/gap/excluded、覆盖率公式、声称的 95% 计算过程）；
- §2 FP 台账（按六簇：外壳来源挂载 Git / 代码高亮搜索计算 / Markdown 图表导出 /
  媒体 Office PDF hex archive foreign / 设置主题字体图标 i18n a11y / PWA SW 移动布局触屏性能；
  每行：编号、功能点、依据、e2e 锚、状态）；
- §3 组合矩阵（源×查看器、主题×字体×高亮、locale×设置、移动×核心流、离线×缓存、
  remote×compute、多源×搜索）；
- §4 剩余缺口/排除项与触发条件。

## 6. 非目标与边界

- 不支持 SVG 形态图标主题（spec 2026-10-31 §2.1 明确非目标）；真实 OpenVSX
  图标主题测试使用字体形态扩展（seti / file-icons）。
- 不引入后台自动更新、不改变 OpenVSX base 可配置。
- 不把任何外部资源二进制提交入库；只在测试源码中出现 URL 常量。
- 不新增 CI 门禁脚本/分片拓扑变更；新 spec 自动进入现有 --list/分片。

## 7. 验收与门禁

1. 新增/更新 spec 场景编号全局唯一（`tools/e2e-scenario-id-guard.mjs check`）。
2. 定向门禁：新增与修改的 spec 全绿（chromium+mobile 各自适用项目）。
3. 全量门禁：`node .temp/e2e-gate/run.mjs --label final` 全量通过（或仅剩已登记
   excluded/skip，且基线 4 failed 处置有据）。
4. 单元测试：`pnpm --filter web exec vitest run` 与受影响包测试全绿；lint/typecheck。
5. 文档：`docs/e2e/coverage-matrix.md` 覆盖率 ≥95%（计算过程可复算）；新增域文档
   场景行与 `docs/e2e/README.md` §2.1 索引同步。
6. 缺陷修复均带先红后绿的回归锚（单元或 e2e）。
