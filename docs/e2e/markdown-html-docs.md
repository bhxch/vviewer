# Markdown 与 HTML 文档渲染（M3） — e2e 场景

> 来源：`docs/report/e2e/e2e-test-report-2026-10-08.md`（被测版本 `main` @ `a47148114dd4962b1b32bcf3fe190702356fb3c8`）。本档为该报告 M3 域内容的忠实转写，不引入报告之外的行为声明。
> 证据目录：`.temp/e2e-artifacts/markdown-html-docs/`（16 张截图）、复核截图 `.temp/e2e-artifacts/verify/`（复核会话 `vv-verify-markdown-html-docs-MD-11`）。

## 1. 域描述与覆盖范围

本域验证 markdown 渲染管线（五步管线：GFM 表格/任务列表/callout/KaTeX/mermaid/front matter/围栏高亮）、TOC、代码块复制、图片灯箱、HTML 沙箱与净化、HTML 渲染/源码双视图、媒体链接增强。

报告第 4 节矩阵行原文摘录：

> markdown-html-docs｜13 测试点｜通过 12｜缺陷 1（0 fail / 1 partial）｜受阻 0｜**基本完整**｜五步管线（GFM 表格/任务列表/callout/KaTeX/mermaid/front matter/围栏高亮）、TOC 三断言、HTML 沙箱、源码/渲染双视图全部通过；唯一缺陷 MD-11 外部图片外泄网络请求（BUG-17，隐私类）。围栏高亮走 hljs 兜底现象归属 BUG-06

通过/缺陷情况：

- **12 pass / 1 partial**：MD-01~MD-10、MD-12、MD-13 均 pass；仅 MD-11（危险 HTML 净化）为 partial，对应唯一缺陷 **BUG-17**（medium · verified，外部 http 图片仍被浏览器实际发起 GET 请求，跟踪像素可回传访客 IP）。
- **跨域现象归属**：MD-05 实测 rust 围栏由 hljs 兜底着色（`language-rust hljs` + 8 span），该现象归属 **BUG-06**（本地 tree-sitter wasm 主路径整链失效，主体在 code-highlight-degrade / pwa-mobile-performance 域）；MD-05 测试点本身判 pass（降级链下游着色正确）。
- **已裁决偏差（不计缺陷）**：偏差 #1——HTML 沙箱实现为 `sandbox="allow-same-origin"`（无 allow-scripts）而非 opaque origin；脚本执行维度安全等价、父页面可读 contentDocument。涉及 MD-10。
- 报告 6 节：仓库自带 Playwright 套件的 m3 项（markdown 渲染与搜索）通过，与本域黑盒结论互相印证。

## 2. 场景清单

统一前置：vviewer 主实例已启动（`vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute`，报告 2.2 节），浏览器已连接服务器并加载文件树。编号沿用报告测试点编号（MD-01~MD-13，报告无缺号，无需续编）。

| 编号 | 前置条件 | 步骤 | 期望 | 关联缺陷 |
| --- | --- | --- | --- | --- |
| MD-01 | 数据集含 `samples/m3/demo.md`（含 GFM 表格、任务列表、删除线） | 1) 文件树点击 demo.md 打开渲染视图；2) 检查表格是否渲染为 HTML 表格；3) 检查任务列表 checkbox 数量与可交互性；4) 检查删除线文本元素 | 表格渲染为 HTML 表格（报告实测 ×1）；任务列表渲染 2 个 checkbox 且均为 disabled（不可勾选）；删除线文本渲染为 `del` 元素（视觉删除线）；无错误卡片 | — |
| MD-02 | 打开含多种类型 callout（≥6 种，含 caution 与未知类型）的 markdown 文件 | 1) 打开渲染视图；2) 逐个检查 callout 卡片的类型标识与边框颜色；3) 检查未知类型 callout 的兜底表现 | 各已知类型 callout 渲染为带类型色边框的卡片（报告实测 5 类型 + caution 各异色边，共 6 种）；未知类型以灰色兜底样式渲染，应用不崩 | — |
| MD-03 | 打开含行内与块级数学公式的 markdown；另备含非法公式的样例 | 1) 打开渲染视图，检查 `.katex` 元素数量；2) 打开含非法公式的样例，检查非法公式处理与页面状态 | 行内 + 块级公式均渲染（报告实测 `.katex`×2）；非法公式以原文保留显示，应用不崩溃 | — |
| MD-04 | 打开含合法 mermaid 块的 markdown；另备含非法 mermaid 块的样例 | 1) 打开渲染视图，检查 mermaid 块渲染产物；2) 打开含非法 mermaid 块的样例，检查其呈现与后续管线（代码块语言徽标复制入口）是否可用 | 合法块渲染为 `svg.flowchart`；非法块以错误样式呈现、不崩溃，且不阻塞后续管线（语言徽标复制入口不受阻） | — |
| MD-05 | 已执行 `pnpm gen:grammars`（偏差 #10 强制前置）；打开含 rust 围栏代码块的 markdown | 1) 打开渲染视图；2) 检查围栏代码块 `pre code` 的 className 与内部语法着色 span | 围栏代码块获得语法着色：报告实测 `language-rust hljs` + 8 个 hljs span；渲染管线不出错。tree-sitter 未生效的现象归属 BUG-06 | BUG-06（现象归属；本测试点判 pass） |
| MD-06 | 打开带 YAML front matter 的 markdown；另备 front matter 非法（不合语法）的样例 | 1) 打开渲染视图，检查正文是否出现 front matter 元数据；2) 打开非法样例，检查渲染结果与页面状态 | front matter 元数据不出现在渲染正文；front matter 非法时按原文渲染，应用不崩溃 | — |
| MD-07 | 打开含 h1–h4 多级标题的 markdown（报告实测 TOC 9 项；报告未点名载体文件，可复用 demo.md 或按第 4 节说明构造） | 1) 数右侧 TOC 项数，与正文各标题逐项对照；2) 点击任一 TOC 项，读取滚动位置变化；3) 滚动正文，观察 TOC active 高亮是否跟随 | TOC 项数与正文 h1–h4 标题一致（实测 9 项）；点击 TOC 项滚动至对应标题（实测 scrollTop 0→1623）；滚动时 active 高亮随视口所在章节跟随 | — |
| MD-08 | 打开含代码块的 markdown（报告实测代码块 98 字符） | 1) hook `navigator.clipboard.writeText`；2) 点击代码块顶栏语言徽标（单 button.md-code-lang：有语言显示语言词，徽标即复制单入口，spec 2026-10-23 §5）；3) 读取捕获的写入内容，与对应代码块 `textContent`（去尾部换行）比对并观察徽标反馈 | writeText 被调用，写入内容与对应代码块 textContent 去尾换行后逐字符一致（报告实测 98 字符吻合）；徽标翻转「已复制」，1.5s 后回原词 | — |
| MD-09 | 打开含图片的 markdown 渲染视图 | 1) 点击图片，检查灯箱 overlay 打开；2) 按 Esc 关闭；3) 再次点开，点击遮罩关闭 | 灯箱打开；Esc 与点击遮罩两条关闭路径均生效（报告实测开/关三路径全部通过） | — |
| MD-10 | 数据集含 `samples/m3/page.html` | 1) 文件树点击 page.html 打开渲染视图；2) eval 读 iframe 的 sandbox 属性；3) 经 contentDocument 统计 script 元素与 on* 属性；4) 检查行内样式是否保留 | iframe 带 sandbox 属性且不含 allow-scripts（报告实测 `sandbox="allow-same-origin"`，形态为偏差 #1 已裁决项：脚本执行维度安全等价、父页面可读 contentDocument）；内联脚本不执行（实测 script 统计 0）；行内样式保留 | —（沙箱形态见偏差 #1） |
| MD-11 | 打开含内联 script、on* 事件属性、`javascript:` 链接、外部 http 图片（带 onerror）与外链 https 的危险 HTML（报告复现步骤中的 danger.html，构造方式见第 4 节） | 1) 打开渲染视图；2) eval 读 iframe.contentDocument，统计 script 元素数、on* 属性数、hrefs、imgSrc；3) 检查正文是否出现 alert 文本；4) 检查 network requests 中是否有对外请求（检索 external.example）；5) 清空网络日志后重开文件二次验证 | 脚本/事件属性/`javascript:` 净化（script=0、on* 属性=0、`javascript:` href 被移除、正文无 alert 文本）；外部资源不发起任何网络加载。当前实测：script/on*/javascript: 净化达标，但 `img src=http://external.example.com/track.png` 保留在 DOM 且浏览器实际发起 GET，本点判 partial | BUG-17 |
| MD-12 | 数据集含 `samples/m3/page.html` | 1) 打开 page.html；2) 切「源码」视图，按 / 搜索标签名，观察命中计数与行高亮；3) 切回渲染视图重复搜索，观察结果 | 渲染/源码双视图可切换且内容完整；源码视图中 / 搜索命中计数正确（报告实测 1/7→2/7）且当前命中行高亮。报告记录的 low 瑕疵：渲染视图中搜索恒无结果（未单列缺陷编号） | —（渲染视图搜索无结果为报告已记录的 low 瑕疵） |
| MD-13 | 打开含指向 `.mp4`/`.mp3` 链接的 markdown 渲染视图 | 1) 定位正文中的媒体链接；2) 检查其渲染形态；3) 检查原链接是否仍以 `a` 元素存在 | `.mp4`/`.mp3` 链接渲染为内联 video/audio controls 占位；原链接不再以 `a` 元素存在 | — |

## 3. 关联缺陷的验收行为

### BUG-17【medium · verified】markdown/HTML 渲染视图中外部 http 图片仍被浏览器实际发起 GET 请求

**缺陷现状**（报告第 5 节证据）：

- 涉及域 markdown-html-docs，对应测试点 MD-11（单点）。高危向量全部达标：script=0、on* 属性=0、`javascript:` href 被移除、正文无 alert 文本。
- 但 `img src=http://external.example.com/track.png` 保留在 DOM，且浏览器实际发起 GET (Image)，紧跟该页 `/api/file` 请求之后；清空网络日志后重开文件二次复现。
- 对照组：with-script.html 的外链脚本无任何 cdn 请求（外链脚本维度当前已达标）。
- 复核会话 `vv-verify-markdown-html-docs-MD-11` 独立复现，统计结果与报告完全一致（`md11-danger-dom.png`）；external.example.com 为不可解析保留域名、DNS 失败无状态码，不影响「请求被浏览器实际发起」的结论。
- 仲裁备注：medium——脚本执行/事件导航等高危向量已正确阻断，残余为图片类隐私外泄（跟踪像素可回传访客 IP），非崩溃/核心不可用/错误结果。

**修复后应有行为**（回归验收判据）：

1. 重复 MD-11 场景：净化后 DOM 中不存在可发起外部加载的图片资源——外部 http(s) 图片的原始 src 不保留（或被替换为不可加载占位）；network requests 检索 `external.example` 零命中。
2. 清空网络日志后重新打开同一文件，二次复验仍零命中（覆盖报告所测的重开路径）。
3. 高危向量不回退：script 元素数=0、on* 属性数=0、`javascript:` href 仍被移除、正文无 alert 文本。
4. 外部脚本仍不发起网络加载（with-script.html 对照：无 cdn 请求），与报告现行达标项一致。

### BUG-06【medium · verified】本地 tree-sitter wasm 主路径完全失效（本域关联现象：MD-05 围栏走 hljs 兜底）

**缺陷现状**（报告第 4 节矩阵行、第 5 节 BUG-06、附录 8.4 MD-05）：

- BUG-06 主体归属 code-highlight-degrade 与 pwa-mobile-performance（HL-01 + HL-10 + PWA-03 合并）；报告矩阵明确本域「围栏高亮走 hljs 兜底现象归属 BUG-06」，MD-05 实测 rust 围栏仅获得 `language-rust hljs` + 8 span。
- 根因摘录：自动与本地策略下前端运行时从不请求/消费 grammar wasm（全会话零 `.wasm` 网络请求、仅 manifest fetch、manifest 34 项 abi 全 null、`vv-grammars-*` 运行时缓存从未创建），仅「远程」策略经 `POST /api/compute/highlight` 获得 tree-sitter（rs=98 个 ts-* span）。HL-05/HL-01 复核数值：自动/本地/远程三策略 ts-* span 为 0/0/98。

**修复后应有行为**（对本域场景的回归验收判据，取自 BUG-06「期望」字段）：

1. 自动/本地策略下打开含 rust 围栏的 markdown，围栏代码块获得 tree-sitter 高亮（`pre code` 内出现 ts-* span，数量 > 0），而非仅 hljs 兜底。
2. 打开过程网络层出现 grammar wasm 按需 fetch，并按 CacheFirst 写入 `vv-grammars-*` 运行时缓存。
3. 断网后重新渲染含围栏 markdown，仍可 tree-sitter 高亮（缓存命中）。

> 注：本节仅覆盖该缺陷在本域场景的验收面；完整验收（sample.rs 独立文件、9 语言缓存矩阵、离线打开代码文件等）见 code-highlight-degrade 域场景文档。

### BUG-39【medium · verified → 已修复（2026-10-17）】双引擎 heading id 方案不一致：远程 comrak 统一 user-content- 前缀而前端无 hash→前缀映射，远程档页内锚大量死链

**缺陷现状**（报告第 5 节 BUG-39；已于 2026-10-17 清偿，以下为修复前实测存档）：

- 修复前：本地 slugifyHeading 无前缀、重名 `-2` 起、全标点回退 `section`；远程 comrak 0.56.0 统一 `user-content-` 前缀、重名 `-1` 起，且自产内嵌 anchor「id 带前缀、href 不带」自不一致。报告实测远程档页内锚 16 条中 13 条死链、comrak 自产 anchor 11/12 指向不存在 id；纯远程档作者页内锚 hash 变而 scrollTop 不动。
- 修法（方向裁决：统一 `user-content-` 前缀命名空间，GitHub 同款）：server 开 comrak `header_id_prefix_in_href`（`server/core/src/compute/markdown.rs:74-80`）；本地引擎 `GfmAnchorizer` 同款分配 id 并把标题内 `a.anchor` href 收口为最终 id；前端 `remapHeadingHashLinks`（`packages/vviewer-markdown/src/markdownRenderer.ts`）把作者无前缀页内链接映射到命名空间 id。

**回归验收行为**（现状正确行为的回归保护；用例 `apps/web/e2e/t-md.spec.ts` BUG-39，chromium project）：

1. 远程半真跑（非本地兜底）：状态栏含「渲染: 远程」（BUG-39 内 `.vv-statusbar` 断言）——远程引擎未被降级成本地。
2. 远程半 heading id 序列逐字为 `['user-content-中文标题一', 'user-content-中文标题一-1', 'user-content-english-title-here']`（`expect(remoteIds).toEqual([...])`）——comrak 侧命名空间 + 重名 `-1` 序列 + 英文 slug 形态。
3. 远程标题内自产锚 href 与所在标题 id 自一致（`expect(anchorHref.href).toBe('#' + anchorHref.id)`）。
4. 远程半零死链：正文内全部 `a[href^="#"]` 的目标 id 均存在（`expect(deadRemote).toEqual([])`）。
5. 远程半页内锚点击后 scrollTop 增长（`expect.poll(scrollOf).toBeGreaterThan(beforeRemote)`）。
6. 双引擎同型：本地半 heading id 序列逐字等于远程半序列（`expect(localIds).toEqual(remoteIds)`）。
7. 本地半页内锚点击后 scrollTop 增长（`expect.poll(scrollLocal).toBeGreaterThan(beforeLocal)`）。
8. 两端均零错误卡片（远程半 `rpage.locator('.vv-error-card')` 计数 0、本地半 `page.locator('.vv-error-card')` 计数 0）——渲染管线未降级。
9. CI 面（2026-12-20 收口 CI 盲区）：e2e job 设 job 级 env `VV_E2E_SERVER_BIN` 指向 e2e-prep 下发的 debug 产物 + `test -x "$VV_E2E_SERVER_BIN"` 在位自检（排在 `chmod` 步之后）；BUG-39 在 CI 下缺件直接抛错红（不再 skip）。chromium 的 BUG-39 应计入 passed；mobile 的 BUG-39 仍 skipped（`testInfo.project.name !== 'chromium'` 守卫在二进制守卫之前，属预期）。

**恒真性自查（每条断言对应的「产品改动会打红」）**：

| 断言 | 什么产品改动会让它变红 |
| --- | --- |
| 状态栏「渲染: 远程」 | 远程渲染降级回本地引擎（状态栏不再显示「渲染: 远程」；后续 id 断言也失去「远程」意义） |
| 远程 id 序列逐字 `user-content-中文标题一` / `-1` / `user-content-english-title-here`（`expect(remoteIds).toEqual([...])`） | 服务端 comrak 的 `header_id_prefix` / `header_id_prefix_in_href` 关闭或前缀改变；Anchorizer 重名去重序列变化（`-1` 起改 `-2` 起）；英文 slug 规则变化 |
| 远程标题内锚 href === `#` + id（`anchorHref.href === '#' + anchorHref.id`） | 富化侧 href 收口失效或 comrak `header_id_prefix_in_href` 关闭（自产锚回到无前缀 href） |
| 远程半零死链 `expect(deadRemote).toEqual([])` | `remapHeadingHashLinks` 失效；富化侧生成 id 与作者页内 hash 不同型（作者链接目标 id 不存在） |
| 远程页内锚点击 scrollTop 增长（`expect.poll(scrollOf).toBeGreaterThan(beforeRemote)`） | 锚目标不在滚动容器内 / hash 路由失效 / 滚动定位未触发 |
| 双引擎同型 `expect(localIds).toEqual(remoteIds)` | 任一引擎锚化器在计序集合（h1-h4 vs h1-h6）、baseSlug、去重序列上任一处不同型 |
| 本地页内锚点击 scrollTop 增长（`expect.poll(scrollLocal).toBeGreaterThan(beforeLocal)`） | 本地渲染管线 hash 路由失效 / 锚目标缺失 |
| 两端零错误卡片（远程半 `rpage` / 本地半 `page` 各 `locator('.vv-error-card')` 计数 0） | 渲染管线降级出错误卡（远程或本地任一半） |

> 注：BUG-39 的远程半在 CI 真跑依赖 `apps/web/e2e/e2eServerBin.ts` 的二进制解析（解析序：`VV_E2E_SERVER_BIN` 绝对路径 → 本地 debug/release 两档按 mtime 取较新）。该用例不再依赖「release 二进制存在」——CI e2e-prep 只产 debug（`cargo build --manifest-path server/Cargo.toml`），经 artifact `e2e-server-bin` 下发到 `server/target/debug/vviewer`，e2e job 以 job 级 env 指向它。本地全量 301 语 debug 二进制冷启动实测约 40-51s，故用例内 `waitHealthy(REMOTE, 180_000)` + `test.setTimeout(300_000)`。

## 4. 测试数据与边界

**运行前置**（报告 2.1/2.2 节）：

- grammar wasm 资产不入库，测试/复测前必须先执行 `pnpm gen:grammars`（偏差 #10；本域仅 MD-05/BUG-06 验收直接依赖）。
- 主实例：`vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute`。

**本域直接载体文件**：

| 文件 | 用途 | 说明 |
| --- | --- | --- |
| `samples/m3/demo.md` | MD-01 明确使用；MD-02~MD-08 报告未逐一指认载体文件名 | 报告数据集表列 m3 含 demo.md。MD-02~08 的证据摘要给出了门槛数值（callout 6 类、`.katex`×2、TOC 9 项、98 字符代码块）；若复用 demo.md 而其不含相应元素，按下方构造方式补造对应元素后复测 |
| `samples/m3/page.html` | MD-10（沙箱）、MD-12（源码/渲染双视图） | 报告数据集表列 m3 含 page.html |
| `danger.html` | MD-11 / BUG-17 | 报告复现步骤给出内容构成：内联 script、外部 http 图片（带 onerror，`src=http://external.example.com/track.png`）、`javascript:` 链接、外链 https。报告未单独给出该文件路径；按报告 2.3 惯例属各域另造样例（存于 `.temp/e2e-data/domain-<域名>/`），复测时按上述构成自造即可 |
| `with-script.html` | BUG-17 中的对照件 | 数据集文件（内联 + 外链 script），用于验证外链脚本不发起网络加载 |

**数据集中的相关文件**（报告 2.3 节，本域场景未直接使用，列出避免误读）：`with-event-attrs.html`（on* 属性 + `javascript:` 链接，可作 MD-11 危险向量的素材基础）、`deep-quotes.md`（12 层嵌套 blockquote，用于 PWA-05 移动端流程）。

**非法输入构造**：MD-03/MD-04/MD-06 的非法样例（非法公式、非法 mermaid 块、非法 YAML front matter）为本轮各域另造样例，报告未给出文件名（证据 `md03-math-invalid.png`、`md04-mermaid-bad.png`、`md06-front-matter-invalid.png`）；复测时在 md 文件内嵌入对应类型的非法内容即可，判据以场景期望为准（原文保留 / 错误样式 / 原文渲染，均不崩溃且不阻塞管线）。

**边界与注意事项**：

- `external.example.com` 为不可解析保留域名，请求 DNS 失败、无状态码；验收判据是「请求被浏览器实际发起」（网络层出现该 GET，且时序上紧跟该页 `/api/file` 请求之后），不是响应状态码。
- 沙箱形态（偏差 #1，已裁决不计缺陷）：实现为 `sandbox="allow-same-origin"`（无 allow-scripts）而非 opaque origin，父页面可读 iframe.contentDocument——MD-10/MD-11 的 eval 统计手法依赖该形态。
- MD-05 的判 pass 口径：hljs 兜底属预期降级链下游；本地 tree-sitter 未生效不在此重复计缺陷，验收归属 BUG-06（见第 3 节）。

## 5. syntax-deep 补强场景（SY-01~SY-11，2026-10-22 第二轮 default 套件）

扩展语法（KaTeX 与扩展语法域）的负路径、边界与组合交互补强，载体 `apps/web/e2e/b-syntax-deep.spec.ts`。与第 2 节分工：MD-02/MD-03/MD-08 及 b-md-syntax 已锚 happy path，本表只补缺口；夹具全部 spec 内联构造（不落 samples/，避免扰动 b-md-syntax 依赖 `samples/md/syntax-sampler.md` 的计数断言环境）。通道与 b-md-syntax 组一致（injectDir + openTreeFile，chromium/mobile 双 project）。时序契约：renderMarkdown 全管线 await 完成才挂载，`.vv-markdown` 可见即 enrich + 五步管线就绪，计数 0 断言无假绿窗口。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| SY-01 | callout 折叠后缀保守解析：`[!note]+x`（后缀非空白）与 `[!note] -5 度`（正文负号） | 均仍转 note 卡片但不带 foldable/collapsed，原文留在标题；点击标题无折叠切换（内容恒可见） | enrich convertCallouts 折叠后缀须 `]` 后隔空白紧跟 `+`/`-` 且后随空白/行尾，未知写法从保守 |
| SY-02 | 未知类型 callout 兜底（MD-02 折叠组合面）：`[!custom]` 空标题 | 转 `.markdown-alert-custom` 卡片、标题回退类型大写名 `Custom`、内容区正文完好、应用不崩 | enrich 未知类型仍转卡片（默认样式类 + 大写名回退） |
| SY-03 | 折叠方向与多卡独立：`[!warning]+` 默认展开可点击收起再展开；相邻 `[!tip]-` 保持收起 | + 卡初始展开 → 点击收起 → 再点复原；- 卡全程收起不受牵连（toggle 只作用自身卡片容器） | enrich 标题 click 监听按 container 切换 collapsed |
| SY-04 | 折叠 callout 标题内 wikilink 锚跳组合：`> [!note]- 折叠标题含 [[#落点]]` | 标题内 `[[#落点]]` 同获改写为 a（href 经 remapHeadingHashLinks 收口 `#user-content-落点`）；点击按链接语义导航（hash 变化 + 落点 heading 入视口）且折叠态保持（不触发标题折叠切换） | enrich 先 callout 后 wikilink 的注册顺序 + 标题 click 对 `closest('a')` 的豁免 |
| SY-05 | wikilink 上下文混排：列表项 `[[#列表落点]]` 可点；引用块内 `[[Ref.md]]` 降级；已有链接文本内 `[[#内部]]` 字面 | 列表内 a[data-wikilink] href 收口前缀且点击入视口；引用块内 `.md-wikilink-dead`（title「跨文件 wikilink 不支持」）且块内无 a；链接内字面保留不嵌套造链接（A 祖先豁免） | enrich convertWikilinks 跳过 PRE/CODE/SCRIPT/STYLE/A 祖先 + 降级 span title 注记 |
| SY-06 | 空行内脚注边界：`前^[]后 与 前^[ ]后` | 照产 sup.footnote-ref（[1]/[2] 并轨编号）+ section.footnotes 两个空尾注条目（仅回链，`^[]` 字面不泄漏）——markdown-it-footnote 4.0 内建现状，与 comrak 字面形态的双端分歧按 vitest 等价面口径各锁现状 | markdownEngine.test「空内容 ^[]」探针的 e2e 面 |
| SY-07 | 金额 $ 与转义 \$ 不触发公式：`$100 与 $200`、`成本 \$5。` 与真公式 `$E = mc^2$` 同段 | 金额字面全部可见（开/闭定界符紧邻空白不配对）；`\$` 转义消费为字面 `$`；全文恰一处行内 .katex、无 display 形态 | pipeline scanMathSegments 行内定界符空白规则 |
| SY-08 | mhchem 块级组合 + 非法段：`$$\ce{SO4^2- + Ba^2+ -> BaSO4 v}$$`、`\[ \ce{2H2 + O2 -> 2H2O} \]`、`$\frac{1}{2$` | 双形态各产 .katex-display（`\[..\]` 经 protectLatexDelimiters 改写为 $$ 词汇）；非法公式整段原文保留、同文档合法段照常、不崩；`.katex` computed font-family 含 KaTeX（katex.min.css 动态加载排印生效，0d767ae） | pipeline katex 步 throwOnError 单节点容错 + katex.min.css 惰性加载 |
| SY-09 | 代码豁免面组合：```text 围栏内 `==高亮==`/`[[#锚]]`/`$E=mc^2$`/`> [!note]-`/`\[ 非数学 \]` + 行内码同款 | 围栏与行内码内全部字面保留；文档级 mark/[data-wikilink]/.markdown-alert/.katex 计数全零；徽标取围栏原始语言 `text` | protectLatexDelimiters fence 透传 + enrich/katex 的 PRE/CODE 祖先跳过 |
| SY-10 | 无语言代码块徽标与复制（MD-08 无语言变体，154c0c1 顶栏迁移后回归；spec 2026-10-23 §5 徽标即复制单入口）：``` 无语言围栏 | 徽标显示「复制」（单 button.md-code-lang：无语言判词回退「复制」，data-md-lang 空串、hljs 侦测类不污染取词源；原独立复制钮已退役，徽标本体即复制钮）；点击徽标 hook clipboard.writeText，写入内容与 code textContent 去尾换行逐字符一致，反馈「已复制」1.5s 后回原词 | pipeline copyCode 徽标取词源 data-md-lang + 徽标即复制单入口语义 |
| SY-11 | CRLF 回归锚：全 `\r\n` 行距文档含 `\[ E = h\nu \]` 块级、```rust 围栏、围栏后 `\(\alpha\)` 行内 | 围栏正常闭合（rust 徽标在、代码不含围栏后行）；围栏后行内数学渲染（全文 .katex×2、display×1）；首行标题完好——修复前 `\r` 卡死闭围栏判定会吞掉后半文档 | protectLatexDelimiters 入口 `\r\n?→\n` 归一化（1b3f43d 服务端对偶同语义的前端回归锚） |

> 注：SY-08 的 katex 步容错是「文本节点」粒度——同一节点内合法与非法公式混排时合法部分一并保留原文（scanMathSegments 分段后整体 try/catch）；场景构造按独立段落规避，该粒度属设计内行为不计缺陷。

## 6. lightbox-export-deep 补强场景（LE-01~LE-12，2026-10-22 第三轮 default 套件）

灯箱与导出域的边界、负路径、组合交互与性能锚补强，载体 `apps/web/e2e/b-md-lightbox-export-deep.spec.ts`。与第 2 节及 b-md-lightbox / b-md-export 主路径分工：开-导航-关、缩放步进、平移、导出内容全断言、句柄门控（txt）、PDF iframe 模板已锚，本表只补缺口（5-2/5-4/5-5 修复面的 e2e 锚、a11y 基线、限幅边界、kroki img 画廊、T1 关闭语义负路径、移动端按钮链、媒体组合、暗色导出、非 markdown 视图族、时长锚）。夹具全部 spec 内联构造（同第 5 节惯例，不新增 samples/，既有采样经 readFileSync 复用不修改）；kroki 场景 settings 直写 krokiHost + page.route 伺服（b-md-diagrams 同款通道）。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| LE-01 | 同 src 元素身份定位：两张同 src 图点第二张/第一张 | 点第二张开 2/2、点第一张开 1/2（修复前按 src 查找恒 0，两图都开成 1/2） | lightbox openLightbox 元素引用 findIndex（itemEls 副表，5-5） |
| LE-02 | 图表 svg 点击直开灯箱 | 点 `.md-diagram-view svg` 直开、计数 4/4 落末位、svg 宿主显示、img 克隆隐藏 | runLightbox 对 svg 同款接线（5-4，画廊共集） |
| LE-03 | 输入守卫：raw HTML `<input>` 聚焦按 Esc/←→ | overlay 不关、计数不变；焦点移出后 Esc 恢复关闭 | lightbox onKey 输入控件直通守卫（5-2） |
| LE-04 | a11y 基线：对话框语义与焦点管理 | role=dialog、aria-modal=true、开启后 activeElement=overlay、计数 aria-live=polite、Esc 关闭时对触发图调用 focus()（原型包装 spy，img 无 tabindex 不可经 activeElement 观察） | buildOverlay 5-3 基线 + removeLightboxOverlay 焦点还原 |
| LE-05 | 缩放限幅边界：+ 连按/− 连按/=/f/滚轮 | + ×10 顶格 scale(8) 后不再增长、− ×17 底格 scale(0.2) 后不再缩小、= 同 +、f 复位 1:1、滚轮上/下放大缩小 | clampZoom(0.2–8) + ZOOM_STEP 键盘/滚轮同规 |
| LE-06 | kroki img 形态画廊条目导航 | 画廊 2 条（本地图 + kroki img），next 到 kroki 条目且克隆 src 为 kroki URL | collectGallery 收所有 img（含 .md-diagram-view 内），kroki img 管线后置创建不经净化拦截 |
| LE-07 | 点击关闭语义负路径 | 点克隆图/next/放大钮均不关（控制件生效），点 stage 空白关 | overlay click 仅 target=overlay/stage 关（T1 裁决） |
| LE-08 | 灯箱全按钮链（移动端触达基准） | next 三步到图表条目、放大钮 scale(1.25)、重置钮 1:1、关闭钮摘除 overlay，全程无键盘 | bar 按钮组 aria-label（上一张/下一张/放大/缩小/重置视图/关闭） |
| LE-09 | 媒体占位组合：不入画廊 + 单张收敛 + 导出降级 | video/audio 占位不进画廊（唯一 img 单张：prev/next/count 全 hidden、计数仍 1/1）；导出产物无 video/audio、媒体降级为源地址超链接（文本取 aria-label）、图片 data URI 保留 | enrich 媒体替换 + collectGallery 仅 img/svg + demoteMediaToLinks（MD-13 导出面，spec 非目标项行为锚） |
| LE-10 | 暗色主题导出 WYSIWYG | 亮色导出根双标 light；设置中心切暗后导出根双标 dark（data-vv-mode + data-theme-mode），主题变量定义形态注入恒在，KaTeX 20 woff2 两段均嵌 | stampMode 双属性（8b7732a 暗色提权回归）+ currentStyleCss 注入链 |
| LE-11 | 非 markdown 视图族句柄清空 | 图片 tab / 二进制 hex tab 下 `.meta-export` 消失，切回 markdown 两钮恢复（既有覆盖仅 txt） | ViewerPane cleanup setExportHandle(null) 对全部非 markdown 渲染器生效 |
| LE-12 | 大文档导出时长锚（chromium-only，桌面基准） | 150 段落 + 20 围栏 + 8 公式 + 5 图，管线就绪后导出 60s 内完成、文件名 `<原名>.html` | collectExportHtml 装配链数量级退化防线（克隆/内联/KaTeX 排印）；上限为实测宽裕倍数，CI 负载波动不假红 |

> 注：LE-04 的焦点还原断言经 `HTMLElement/SVGElement.prototype.focus` 包装 spy（addInitScript 应用脚本前注册），属观察装置不改产品行为；LE-05 限幅按当前值倍乘后钳制的实现口径，按键次数（10/17）按 1.25/0.8 幂精确推得，顶格/底格后各再按一次锚「输入被钳制」而非中间值。LE-12 仅 chromium project（性能锚桌面基准，TA-02 惯例，mobile 同断言无增量信息）。

## 7. corpus-markpad 真实语料批量渲染补强场景（MC-01~MC-36，2026-10-22 第四轮 default 套件）

全新测试维度：以 bhxch/Markpad 公开仓 27 个真实 md 文件（`tools/fetch-e2e-corpus.mjs` 下载至 `apps/web/e2e/fixtures/markpad-md/`，清单与 sha256 见该目录 `manifest.json`；个别文件缺失时逐用例 `fs.existsSync` 容错 skip）驱动渲染管线的稳定性与功能覆盖。载体 `apps/web/e2e/b-md-corpus-markpad.spec.ts`。规模口径：手写场景 9 个（MC-28~MC-36）；MC-01~MC-27 为域特殊设计要求的 for..of 逐文件程序化生成，每例只打开 1 个文件。注入通道与第 5/6 节一致（injectDir + openTreeFile），语料以 `readFileSync` 原始字节 → base64 注入（`TextFileSpec.b64` 直通绕过 utf-8 编码——samples/encoding-* 为 GBK/Shift-JIS/CP1252 非 UTF-8 文件，解码属产品编码层职责）；树内按 basename 拍平（27 个已核对唯一）。时序契约：`target.classList.add('vv-markdown')` 在管线完成后、`replaceChildren` 挂载前才加（markdownRenderer.ts:520），旧实例 destroy 即清空容器（:448）——`.vv-markdown` 可见即本文件挂载完成，逐文件打开无假绿窗口。外部依赖环境无关化（mockExternalNoise，2026-10-24 扩为全组统一装置）：kroki 用 fulfill 而非 abort（img 加载成功，不产生资源级 console error 污染汇总锚断言面；abort 的降级源码面板形态已由 b-md-diagrams 覆盖）；jsdelivr 用 abort——CDN 直链引擎（excalidraw/bpmn/vega/vegalite 等）的 +esm 模块图百级请求、vega-embed 实测 27s+，真网加载曾顶穿 `.vv-markdown` 30s 时限（MC-15/29/35 CI 稳定挂），abort 使管线确定性即时降级 kroki img，真网语义由 b-cdn-diagram-engines CDN-01 专锚承接。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| MC-01~MC-27 | 批量组：27 个真实语料逐文件打开渲染（最大 121KB stress-test） | `.vv-markdown` 可见（含 4 个非 UTF-8 编码文件——替换字符不阻断管线）；全程零 pageerror；零错误卡（语料全部 < 20MB MARKUP_MAX_BYTES，code.ts:74） | 渲染管线稳定性锚，断言只锚稳定性不锚语料内容；断言红即语料触发降级，交分诊不放宽 |
| MC-28 | all_languages_test.md 多语言围栏高亮批量面（282 个带语言围栏，ada→zig；dot/latex/mermaid/dbml 各 1 走图表通道——dbml 为 2026-10-23 spec §10 扩容入册） | `pre code` 恰 278 + `.md-diagram` 恰 4（dbml 经 jsdelivr abort 确定性降级 kroki img，与「CDN 引擎成功出 svg」同等合法终态）；bash 围栏徽标 `md-code-lang`=bash 且块内有着色 span（tree-sitter 命中或 hljs 兜底均算，MD-05 判据不锚引擎） | 语料 sha 锚定于 manifest 的结构计数 + highlight 步 data-md-lang 徽标契约 |
| MC-29 | demo_features.md 图表矩阵 + kroki 兜底 + front matter 剥离（2026-10-23 spec §6/§7 注册表翻转后口径） | front matter（author 值 Markpad Team）不泄漏进正文；12 图表围栏（latex 为 math 注册表别名）→ 12 `.md-diagram`；仍 kroki 型 plantuml/ditaa ×2 出 img（fulfill svg）；local 型 mermaid/graphviz-dot/nomnoml/svgbob ×4 出引擎 svg（svgbob 为本地 wasm）；CDN 三类 vegalite/bpmn/excalidraw 经 jsdelivr abort 走 kroki img（断言 svg 或 img 皆可——终态不得停在空视图或错误卡）；全文 katex-display 恰 7（正文 4 + diagram-view 内 math 通道 3）；csharp 围栏、rust 徽标照常 | diagrams.ts 注册表（dot=graphviz 别名、latex=math 别名、本地启用集 + CDN 直链八类）+ f807636 运行时回退链 + MD-06 front matter 剥离判据 |
| MC-30 | testfile.md GFM 全家桶 | 五种 callout（note/tip/important/warning/caution）各 1；任务列表 3 checkbox 前 2 勾选且全 disabled；表格 1 张 3 行；删除线 del×1；rust/javascript/python 围栏各 1；行内+块级公式各 1（.katex×2、display×1） | enrich convertCallouts 类型小写归一 + MD-01 表格/任务列表/删除线判据 |
| MC-31 | stress-test.md 121KB 大文档完整性 | 脚注 sup.footnote-ref×4 编组进 section.footnotes（li×3）；`pre code` 恰 72（markdown-it fence token 权威口径：74 围栏 = 60 text + 11 语言 + 3 mermaid，后者走图表通道，另有 1 个 4 空格缩进代码块）；`.md-diagram`×3 全出本地 mermaid svg；表格 ≥5（下限锚，609 个 \| 行拆数十张，精确数无行为价值） | markdown-it-footnote 编组 + diagrams 本地渲染 + 大输入不截断 |
| MC-32 | markdown-syntax.md wikilink 分流与脚注 | 跨文件 wikilink×2（`[[stress-test#…]]` 裸语法）降级 span.md-wikilink-dead；页内锚 wikilink×2（`[[#…]]`/`[[#^…]]`）转 a[data-wikilink]；行内码/表格内同款字样豁免；脚注 [^ref]×2 + ^[inline]×1 → sup×3 编组 li×2；mermaid×4 全出 svg | enrich convertWikilinks 的 A/PRE/CODE 祖先豁免 + 锚型/跨文件分流（SY-05 同源契约） |
| MC-33 | encoding-gbk.md 非 UTF-8 语料稳定性 | GBK 原始字节注入后渲染容器就绪、正文列表结构可见、零 pageerror、零错误卡（产品无编码标注 UI 的稳定契约锚点，只锚稳定性） | 注入层字节无损（b64 直通）+ 渲染管线对非 UTF-8 输入不崩 |
| MC-34~MC-36 | 汇总锚：整批 27 文件按 basename 避让分 3 批（9+9+9，单用例 ≤10 次打开）逐文件打开渲染 | 每批聚合收集页面级 console error 断言白名单外为零；pageerror 全程为零；末尾零错误卡 | 白名单四项：① kroki——MC-29/35 装置层 fulfill 的远端图表服务域（环境无关噪音）；② cdn.jsdelivr.net——CDN 直链引擎 abort 降级的资源级 error（URL 含该域，白名单滤除）；③ Failed to load resource 且 url 为图片——语料自带相对图片（export_pipeline_test.md 的 ../../pics/codeblock.png）在注入会话无宿主文件，保留原 src 走 404 是产品既有降级契约（markdownImages.ts L3-4）；④ favicon——preview 静态壳资源面（装置已 fulfill 204，双保险） |

## 8. corpus-multisource 多源语料批量渲染与分派场景（MS/HLD/LCD/CJL，2026-10-23 第五轮 default 套件）

语料从单一 markpad（master 浮动引用）扩充为 **7 源逐源锁定 commit sha**（`tools/fetch-e2e-corpus.mjs` 重写为 SOURCES 常量表：markpad-md 27 / mermaid-docs 70 / katex-docs 13 / k8s-docs 38 / hljs-detect 120 / linguist-samples 100 / cookbook-jsonl 5，共 373 文件 ≈5.6MB）。布局 `apps/web/e2e/fixtures/corpus/<source-id>/<仓库内相对路径>`，清单权威为 `corpus/manifest.json`（schema：sources[id,repo,commit,truncatedByMaxFiles,files[path,size,sha256]] + counts + failures）。下载机制保留幂等/重试/HTML 嗅探（sha 优先仲裁——linguist Blade 样本正文本身以 DOCTYPE 开头）/git blob sha 校验/防越界；大仓树列举逐响应检查 truncated，truncated 即分层 BFS，无静默截断；maxFiles 按 tree 顺序截断并在源级记 `truncatedByMaxFiles`。载体 `apps/web/e2e/b-md-corpus-multisource.spec.ts`（MS 系）与 `apps/web/e2e/b-corpus-code-text.spec.ts`（HLD/LCD/CJL 系）。**断言口径：一律锚结构/下限并运行时扫语料实证，不硬锚精确计数**（第四轮 MC-28 教训）；korpi/图片 404/favicon console 白名单沿用第 7 节口径。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| MS-01~07 | mermaid-docs 7 滚动批（70 文件，≤10 文件/例） | 逐文件 `.vv-markdown` 渲染完成 + svg ≥ 可渲染围栏下限 52（54 顶层 mermaid 围栏 −2 预检 parse 失败；49 个 mermaid-example 前缀围栏经状态机排除保持 pre code）+ 零 pageerror + console 白名单外为零 | 图表管线注册表接管语义（上轮 MC-28/29 实证）；manifest sha 锚定 |
| MS-08~09 | katex-docs 2 滚动批（13 文件，含 support_table/supported 千级公式） | `.katex` 达公式下限（$$ 对全额 + 行内对半，运行时语料扫描），批 2 下限另计 | scanMathSegments 四形态；throwOnError 按设计保留原文 |
| MS-10~13 | k8s-docs 4 滚动批（38 文件） | pre code ≥ yaml 围栏实算 80、表格 ≥ 分隔行实算 18、语言徽标+高亮 span 存在性（首个有围栏文件） | 代码围栏本地高亮契约 |
| MS 深断言 ×6 | mermaid intro/index（10 围栏全 svg + example 前缀同文件对照）、mermaid accessibility（11 围栏 + accTitle→svg 内 <title>）、katex support_table（.katex ≥400 + 15 对 display + \def 源码列字面保留）、katex supported（.katex ≥400 + .katex-display 恰 5 + td 归属 + \tag 产物；9 对 $$ 中 4 对内文 `\\` 被 CommonMark 转义折叠为非法控制序列——管线实证恒 5，已固化单测）、k8s pod-lifecycle（yaml 高亮 + front matter 不泄漏）、k8s deployment（95 围栏全落 pre code + 列表项内缩进围栏 li pre code） | 各文件具体能力逐锚 | 管线 vitest 离线复现（复核员独立复跑逐字吻合）；markdownPipeline.test.ts:185-207 转义×throwOnError 回归锚 |
| CORPUS-00 | manifest 不可读守卫 | 整组 skip（对基建轮次容错）；批内 basename 冲突（k8s 三个 _index.md）派生唯一注入名 + `.vv-tree-name` 精确匹配 | 注入装置健壮性 |
| HLD 批量+深断言 | hljs-detect 120 文件（实为 .txt/.js 扩展名，定档时"无扩展名"前提经实测勘误） | ≤10 文件/例批量打开：`.vv-code-pre` 容器出现 + 不落 hex/错误卡 + 零 pageerror；深断言锚状态栏「代码/文本 +（txt）」+ hljs highlightAuto 按内容探测高亮 span（txt 不在语言表→lang=null 通道） | dispatcher.ts:326 + code.ts:2513-2519/1070-1072 |
| LCD 批量+深断言 | linguist-samples 100 文件按 18 白名单扩展名分组 | 代码/配置扩展名→代码渲染器容器、md→`.vv-markdown`；每组首文件「语言: <lang>」扩展名精确表；深断言 ×4（py/rs/go span、yaml/toml 容器不锚 span、csv 语言 csv、md 管线就绪「渲染: 本地」） | detectLanguage 扩展表（languages.json 17 项映射 node 直查实证）；code.ts:2514 扩展表 + csv grammar 在打包清单 |
| CJL 批量+深断言 | cookbook-jsonl 5 文件（maxBytes=5MB 先滤后截，实测 27KB~549KB） | jsonl 渲染器接管（`.vv-jsonl`）+ 行数指示 `[1-9]\d*`（排除「已加载 0 行」初始瞬态占位卡，jsonl/index.ts:373-377 设计内）+ 首卡 body 非空 + 打开方式「JSON Lines」+ 不落 code/hex；深断言：最大 549KB 样本 `.vv-code-pre` 恒零（未委托 code）；折叠初始恰 40 行（JSONL_COLLAPSE_LINES）→展开收敛至权威解析 350 行且展开钮消失 | parse.ts:52-72 权威解析算法镜像（离线复演选定 drone_training.jsonl） |

## 9. 标题 id 补强场景（MD-15，2026-12-13 补测批）

标题 id 分配的浏览器面守卫。与第 2 节分工：第 2 节 MD-01~MD-13 是源报告测试点的忠实转写，本表只补「报告无依据、按产品改动补的守卫」；编号沿用 MD- 系列（plan `docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md` §2.2 簇 4 候选裁决表）。载体 `apps/web/e2e/t-md.spec.ts`（本批新增用例）。通道与第 5 节一致（injectDir + openTreeFile，chromium/mobile 双 project；纯客户端断言，零 server 依赖）。时序契约：`.vv-markdown` 类名在管线完成后才加、id 分配先于 `replaceChildren` 挂载（`packages/vviewer-markdown/src/markdownRenderer.ts:678` 起的固定顺序），故标题计数断言 3 即无假绿窗口。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| MD-15 | 空标题（`# `）×2 + 纯标点标题（`# !!!`）×1 | 三个 h1 各带非空 id；三 id 同属「空 base slug 家族」（去数字后缀后基名同为 `user-content-`，各带 `--N` 数字后缀）；三 id 互不相同（集合大小 = 3）；无「未预占空串」的裸形态 `user-content-`；标题内 `a.anchor` href 与所在标题 id 自一致；无错误卡片 | `GfmAnchorizer` ids 初始集预占空串（`packages/vviewer-markdown-engine/src/engine.ts:84`）+ baseSlug 仅保留空白/连字符/字母/附标/数字/连接标点（`:89`，`'!!!'` 被滤空）+ anchorize 的 uniq 顺延（`:97`）；富化侧 `assignHeadingIds`（`packages/vviewer-markdown/src/markdownRenderer.ts:341`，调用点 `:678`）同款分配并把 `a.anchor` href 收口为最终 id |

> 注：MD-15 的断言**不写死具体序号**（`--1`/`--2`/`--3` 随实现演化），只锚「同族 + 数字后缀 + 互不相同」；核心可证伪点是三 id 互不相同——空串预占失效时首个空标题退化为裸形态 `user-content-`（负断言转红），去重逻辑失效时出现重复 id（集合大小 ≠ 3 转红）。远程 comrak 1.2.0 侧同形态（`user-content--1`）由 `apps/web/e2e-server/t-cmp.spec.ts` 的 CMP-05/2 双引擎对拍覆盖（e2e-server 套件需 `--compute` 同源实例）；本场景只锚本地管线形态，不依赖 server。

## 10. 标题 id 覆盖 h1-h6 补强场景（MD-14，2026-12-13 补测批）

标题 id **覆盖范围**的浏览器面守卫（与第 9 节的「id 取值形态」分工）。缺口来源（plan `docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md` §2.2 簇 4 候选裁决表）：`6552e6a` 把 `assignHeadingIds` 的 id 覆盖从 h1-h4 扩到 h1-h6（修本地 h5/h6 死链与双引擎计序分叉），当时只在 `apps/web/e2e-server/t-cmp.spec.ts` 的 D8 双引擎对拍里被守住——该文件自 `902cad1`（2026-11-21 e2e-server 接 CI）起经 `VV_E2E_SERVER_BIN` 取 CI 下发的 debug 产物，D8 对拍在 CI e2e-server job 真跑；而 `apps/web/e2e` 主套件里的标题 id 对拍（BUG-39）当时硬编码 release 二进制 → **CI 恒 skip**（2026-12-20 已收口：主套件统一走 `apps/web/e2e/e2eServerBin.ts` 解析，e2e job 设 `VV_E2E_SERVER_BIN` 指向 debug 产物，见 §3 BUG-39 小节）→ **此前把 `assignHeadingIds` 退回 h1-h4，`apps/web/e2e` 主套件全绿**（h5/h6 无任何主套件黑盒断言）。载体 `apps/web/e2e/t-md.spec.ts`（与 MD-15 同文件、同通道：injectDir + openTreeFile，chromium/mobile 双 project；纯客户端断言，零 server 依赖、零外网）。时序契约同第 9 节：id 分配先于 `replaceChildren` 挂载（`packages/vviewer-markdown/src/markdownRenderer.ts:678` 起的固定顺序），`.vv-markdown` 类名在管线完成后才加 → 标题计数断言无假绿窗口。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| MD-14 | 本地管线 h1-h6 标题 id 全覆盖：同名组计数与远程一致 + 锚 href 自一致 + id 唯一 + 无死链 | 夹具含 h1~h6 每级一个标题 + 同名组（h2「同名标题」/ h5「同名标题」/ h2「同名标题」，h5 刻意夹在两个同名 h2 之间以打断计序）：① h1~h6 每级标题元素在场（h2 因同名组为 2 个，合计 7 个）；② 7 个标题逐个有非空 id 且全在 `user-content-` 命名空间（h5/h6 退化为无 id 即红）；③ id 序列逐字为 `user-content-一级标题` / `user-content-同名标题` / `user-content-三级标题` / `user-content-四级标题` / `user-content-同名标题-1` / `user-content-六级标题` / `user-content-同名标题-2`——同名组按 comrak Anchorizer 同款序列（首现无后缀、重名 -1 起顺延、跨 h1-h6 统一计序），即本地与远程逐字一致；④ 每个标题内引擎自产锚 `a.anchor` 恰 1 个且 href === `#` + 该标题 id（自一致由构造保证）；⑤ 7 个标题 id 互不重复（Set 大小 == 数组长度，防重复 DOM id）；⑥ 页内锚共 8 个（7 个标题自产锚 + 1 个作者页内链接）全部命中场内 id（零死链），作者链接经 `remapHeadingHashLinks` 收口为 `#user-content-六级标题`；⑦ 点击作者页内锚后 hash 落到该 id 且落点标题进入滚动容器可视带（锚可达）；⑧ 无错误卡片 | `assignHeadingIds`（`packages/vviewer-markdown/src/markdownRenderer.ts:341`）：id 覆盖必须为 h1-h6（避让集 `:344` + 计序集合 `:347`），且计序集合须与引擎侧同为 h1-h6（`packages/vviewer-markdown-engine/src/engine.ts:117` `installHeadingAnchors` 按 `heading_close` 对 h1-h6 一视同仁计序——两端集合不一致则同名标题的 id 序列与远程分叉，6552e6a 根因②）；`a.anchor` href 收口为最终 id（`:365-369`）；`remapHeadingHashLinks`（`:380`）把作者页内锚 hash 映射到 `user-content-` 命名空间；`GfmAnchorizer`（`engine.ts:77`，comrak Anchorizer 同款：`baseSlug` `:89` / `anchorize` 去重 `:97`） |

> 注：MD-14 的「与远程一致」在本地面的可观测形态是 **id 序列逐字锚定**——远程 comrak 1.2.0 侧由 `apps/web/e2e-server/t-cmp.spec.ts` 的 D8 双引擎对拍守住（需 `--compute` 同源实例；CI 侧经 `VV_E2E_SERVER_BIN` 用 e2e-prep 下发的 debug 产物，本地缺省 debug/release 按 mtime 取较新），本用例只锚本地管线形态、不依赖 server。断言面**不含 TOC 层级**：`extractToc` 仍只收 h1-h4 是**产品决定**（`markdownRenderer.ts:404-411` 注释明写不得因 id 覆盖到 h1-h6 而放宽），不在本用例范围。

## 11. 重复 DOM id 撞名收口场景（MD-16，2026-12-20 缺陷修复批）

作者 raw HTML 标题自带 id 与引擎为 markdown 标题生成的 id 撞名的**浏览器面**守卫（缺陷来源：2026-12-11 批簇 4 登记的「重复 DOM id 缺陷」；修复方案 plan `docs/superpowers/plans/2026-12-15-dup-dom-id-heading-author-id.md`）。缺陷机制：`assignHeadingIds` 前两轮只把非标题元素 id 收进避让集 `used`，作者 raw HTML 标题的 id 要到第二轮轮到自身才进 `used`——作者标题位于文档后部时，本地档前面已生成的 `user-content-<slug>` 不知避让；远程档 comrak 看不见 raw HTML 的 id（HTML block 分支，`server/core/src/compute/markdown.rs:79-80` 开 `header_id_prefix`），服务端产出即撞名（与文档序无关）。同类另一半：无 id 的 raw HTML 标题在第二轮获生成 id 后与文档后部的作者显式 id 撞名（单测覆盖）。修法：共享富化管线 `packages/vviewer-markdown/src/markdownRenderer.ts` 的 `assignHeadingIds`（`:372`）追加第三轮「撞名收口」（`:400-426`）——作者/外部显式 id 优先原样保留，引擎侧（第二轮生成的 id 集 `generated`，或 h1-h6 且标题内后代含引擎自产锚 `a.anchor[data-heading-content]`）让位改名 `<原 id>-N`；锚 href 收口轮（`:427-431`）在其后，保证锚 href 与最终 id 自一致。修法位于共享管线，本地档与远程档同一函数、同一判别式，双端同步生效；远程档（comrak 1.2.0 预填 id 形态、包裹 div、未闭合行内 span 标题等边界）由单测 `packages/vviewer-markdown/test/headingIds.test.ts` 覆盖，本用例走注入通道本地管线。

编号：本条为 markdown 域续编 **MD-16**。旧计划表 `docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md:216` 的 MD-16 候选（「仅含图片的标题本地取 `user-content--1`」）未落地 → 本项占用 MD-16，该图片标题候选顺延 **MD-17**；brief 建议的 SC-27 在旧计划表 `:199` 已分配给设置中心域（标 ✅ 但未落地，不占用），且本项属 markdown 域，故不用 SC 段。

载体 `apps/web/e2e/t-md.spec.ts`（与 MD-14/MD-15 同文件、同通道：injectDir + openTreeFile，chromium/mobile 双 project；纯客户端断言，零 server 依赖、零外网）。时序契约同第 9/10 节：id 分配先于 `replaceChildren` 挂载（`markdownRenderer.ts:740` 起固定顺序），`.vv-markdown` 类名在管线完成后才加 → 标题计数断言无假绿窗口。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| MD-16 | 作者 raw HTML 标题自带 id 与正文同名标题（`# 撞名标题` + `<h2 id="user-content-撞名标题">撞名标题</h2>`） | ① `.vv-markdown` 内 h1/h2 各 1 且 h2 文本为「撞名标题」；② 作者 h2 id 原样保留 `user-content-撞名标题`；③ 引擎侧 h1 id 非空且 ≠ 作者 id（不写死后缀具体序号）；④ `.vv-markdown` 内 `[id]` 全局唯一（先立 `ids.length >= 2` 防空断言）；⑤ h1 恰 1 个 `a.anchor` 且 href === `#` + h1.id，作者 h2 `a.anchor` 计数 0（raw HTML 标题无引擎自产锚）；⑥ 页内锚零死链（先立 `inPageAnchorCount >= 1`）；⑦ 无错误卡片 | `assignHeadingIds`（`packages/vviewer-markdown/src/markdownRenderer.ts:372`）第三轮撞名收口（`:400-426`）：作者/外部显式 id 优先，引擎侧让位 `<原 id>-N`；判别式 `matches('h1, …, h6')` 且标题内后代含 `a.anchor[data-heading-content]`（本地 `packages/vviewer-markdown-engine/src/engine.ts:135`；远程 comrak 1.2.0 `html.rs:845-858`）+ 第二轮生成集 `generated`；锚 href 收口为最终 id（`:427-431`，在撞名轮之后） |

**恒真性自查（断言 → 什么产品改动会打红）**：

| 断言 | 打红的产品改动 |
| --- | --- |
| ① 正向在场（h1/h2 各 1、h2 文本「撞名标题」） | 渲染管线降级/标题未渲染（后续断言防空基线） |
| ② 作者 h2 id = `user-content-撞名标题` 原样保留 | 撞名收口改到作者侧（覆盖作者显式 id，违反裁决 A「作者显式 id 优先」） |
| ③ h1 id 非空且 ≠ 作者 id | 引擎侧未让位（h1 沿用 `user-content-撞名标题`，撞名未收口） |
| ④ `.vv-markdown` 内 `[id]` 全局唯一（先立 `ids.length >= 2`） | 撞名收口轮被删 / 判别式写错 / 漏 `generated` 分支 → 退回重复 DOM id；`ids.length` 计数打红 = `[id]` 面为空时负断言恒真 |
| ⑤ h1 恰 1 个 `a.anchor` 且 href === `#` + h1.id；h2 `a.anchor` 计数 0 | 改名发生在锚 href 收口之后（次序错，href 仍指旧 id——旧 id 由作者 h2 持有，仍可命中，故由自一致断言而非零死链抓）；引擎锚规则失效/漏产；误给作者 raw HTML 标题塞锚 |
| ⑥ 页内锚零死链（先立 `inPageAnchorCount >= 1`） | 锚 href 指向文档内不存在的 id——**不变量守卫**；注意它抓不到「href 先写、改名在后」的次序错（旧 id `user-content-撞名标题` 仍由作者 h2 持有），该次序错归 ⑤ |
| ⑦ `.vv-error-card` 计数 0 | 渲染管线崩溃/降级为错误卡 |

**打红归属逐格（「删掉第三轮撞名收口」时各形态是否转红）**：本地档·作者在**前**改前已是 `H2#user-content-撞名标题` / `H1#user-content-撞名标题-1`（无重复）→ 删第三轮仍绿，属**非回归守卫**；本地档·作者在**后**、远程档·作者在前/在后均改前重复 → 删第三轮红。单测 `headingIds.test.ts` 逐格同口径标注（非标题元素避让本地形态改前已绿同为非回归守卫；远程包裹 div / 未闭合 span 标题 / 作者手写 `class="anchor"` 无 `data-heading-content` 为判别式回归锚）。

> 注：断言面不写死 h1 名后缀具体序号（`-1` 等形式随实现演化，MD-15 同款口径）。远程档形态（comrak 1.2.0 预填 id + 锚；含作者前/后、包裹 div、未闭合 span 标题等边界）由 `packages/vviewer-markdown/test/headingIds.test.ts` 按住，本场景只锚本地管线形态、不依赖 server。

## 12. 大 Markdown 降级与导出字体组合（MD-18 / EXP-COMB-01，2026-12-21 真实资源补强批）

| 编号 | 脚本 / 落点 | 场景与期望 | 契约依据 |
| --- | --- | --- | --- |
| MD-18 | `apps/web/e2e/b-markdown-html-docs-pipeline.spec.ts:253`（双 project） | 页内构造 21MB 行结构化（39B `'a'` + `'\n'`）`big.md`（>`MARKUP_MAX_BYTES` = 20MB）经 `__vvOpenDirImpl` 注入并打开：① `.vv-error-card.vv-oversize-card` 可见、标题/详情非空且 detail 含 `20MB`；② `.vv-degraded-content pre.vv-code-pre` 可见且页内读长度 > 1024 / 首段以 `aaaa` 开头（纯文本源码视图）；③ `.meta-export-btn` 与 `.meta-export` 计数 0（降级实例无 `getExportDocument`，导出句柄不可用）；④ 无 `.vv-markdown`（未走富文本管线）、唯一错误卡即超大降级卡（`.vv-error-card` 恰 1）、tab 仍 active、壳句柄存续不崩 | `markdownRenderer.ts` `MARKUP_MAX_BYTES` 降级路径；与 I18N-09（超大 .html 降级 + {mode} 标签）互补 |
| EXP-COMB-01 | `apps/web/e2e/b-md-export.spec.ts:255`（nested describe，`serviceWorkers:'block'`，双 project） | 字体节经 mock URL `https://fonts.mock/export-font.woff2`（真 woff2 字节 `WOFF2_B64` + CORS 头）添加 `ExportFont` → 代码字体族选 `ExportFont` + 代码字号 16 回车 → 应用（`style#vv-font` 含 `--vv-code-font-size: 16px;`）；打开采样 md 导出：① HTML 下载内容匹配 `--vv-code-font:` 含 `ExportFont` 与 `--vv-code-font-size:\s*16px;`；自包含成品（doctype/title/KaTeX 2/mermaid svg 1），交互壳剥净（copyBadgeBtn/toggle/mediaLoadBtn 计数 0、copyBadgeSpan > 0、无 `meta-export-btn`）；② PDF 隐藏 print iframe srcdoc 含 `@page { size: A4 portrait; margin: 12mm; }` + 同字体变量正则 + 同无交互壳断言 | `MetaPanel.currentStyleCss` 样式合成（`style#vv-code-theme` + `style#vv-font`）；导出组合主干（自定义字体变量 + 字号）；搜索高亮态/图表源码态/打印不可用降级等子态仍留白（见 `coverage-matrix.md` §4.3） |

> 注：MD-18/EXP-COMB-01 均不依赖 server，纯客户端断言；EXP-COMB-01 以 mock woff2（非真网）验证导出样式变量注入，不引入外部网络依赖。

## 13. 灯箱触屏 pinch 与多渲染实例 owner（LE-13~15，2026-12-23 残余收口 Task 8，D9 P-H4/M-C3）

载体 `apps/web/e2e/b-md-lightbox.spec.ts`（新增 describe「触屏 pinch 与多实例 owner」）。此前 M-C3 为 partial（仅 `lightbox.test.ts` 单测 + e2e 鼠标 pan/LE-08 按钮链）、P-H4 为 gap（无 pinch 断言，图片查看器仅 UFB-08c）；CDP 触摸合成走 `e2e/touch.ts` 共享 helper（`Input.dispatchTouchEvent`，UFB-08c `touchGesture` 的可导入版——spec 互导禁令故抽 helper，语义实证见其头注）。

| 编号 | 场景 | 期望（用户可见结果） | 契约依据 |
| --- | --- | --- | --- |
| LE-13 | 双指捏合缩放（mobile，CDP 双指 touchStart→插值 move→touchEnd）：±40→±100 张开、±100→±50 合拢 | 张开 scale > 2（指距 ×2.5 → `zoomAt`，限幅 8 内）、合拢后 scale 回落、两次松手 overlay 均仍开（dragMoved 吞 click，捏合松手不误关） | `lightbox.ts` 指针手势段（`pointers` Map 双指捏合数学 + overlay/stage `touch-action: none`——无此声明则页面级手势认领 pointercancel，探针实证） |
| LE-14 | 捏合抬一指接续平移 + 宿主不滚（mobile；长文档 30 段+图+90 段，宿主 `.vv-viewer-scroll` 可滚） | ① 双指张开后 `touchEnd` 只列一指（CDP 语义：所列=抬起）→ 灯箱 `rebase()` 以剩余指针现位为 panFrom；② 剩余指平移 +60/+30 → `translate = 基准 + 位移`（不跳变，漏 rebase 则基准错位指距量级即红）；③ 松手 overlay 仍开；④ 手势前后 `.vv-viewer-scroll.scrollTop` 恒等（灯箱手势不滚宿主） | `onPointerUp` 的 `pointers.size === 1 → rebase()` 接续语义；`touch-action: none` 把双指/单指手势全收进指针通道 |
| LE-15 | 多渲染实例 owner 隔离（双 project）：owner-a.md（2 图）/ owner-b.md（3 图，计数徽标兼作归属判别面） | ① A 灯箱开着 Ctrl+P 切到 b.md → A 渲染实例 destroy → `removeLightboxOverlay(ownerA)` 命中自身代币摘除，overlay 不泄入 b.md 视图（无幽灵单例）；② B 开灯箱：单例归属换 B、视图态复位（计数 1/3、scale 1）；③ Esc 后切回 a.md 再开灯箱照常（计数 1/2）——两文档灯箱互不影响 | `LIGHTBOX_OWNER_ATTR` 「最后打开者即 owner、仅 owner 的 destroy 可摘」（U3）；`markdownRenderer.destroy` → `removeLightboxOverlay(doc, lightboxOwner)` 接线 |

> 注：
> - **P-H4 长按分支登记非目标（excluded）**：灯箱内长按无对应产品菜单（右键/长按菜单不在灯箱交互面内——灯箱手势面只承载 pan/pinch/关闭/导航/缩放键集），spec D9 授权「灯箱长按若产品无对应菜单 → 登记为非目标」。理由：灯箱是全屏模态查看器，菜单动作（导航/缩放/关闭）已全量在控制件条与键盘集上（LE-08 移动端按钮链已锚无键盘依赖），长按菜单无增量语义、反与捏合第二指落点冲突。
> - **owner 跨例 skip 路径（非 owner destroy 不摘）在应用内不可达**：app 为单 `ViewerPane` 实例拓扑（切 tab 即 destroy 旧实例），destroy 恒为 overlay 当前 owner 自身——跨例 skip 由 `packages/vviewer-lightbox/test/lightbox.test.ts:172` 单测直测（`removeLightboxOverlay owner 校验`），e2e 锚产品可达面（自身 destroy 摘除防泄漏 + 单例复用复位 + 两文档互不影响）。
> - LE-14 的图须滚到视口中部再 tap：文档尾部的图经最大滚动只落视口底缘，中心点被固定浮钮 `.vv-drawer-toggle`（触屏 40px 档）盖住 → tap 的 receives-events 永不过（诊断实证）——故长文档构图「图上文下」，`sc.scrollTop` 定位到视口中部。

## 14. 导出组合子态与已放行外链图导出策略（EXP-COMB-02..05，2026-12-23 残余收口 Task 14，M-C7/M-C8）

载体 `apps/web/e2e/b-md-export.spec.ts`（新增 describe「导出组合子态」，与 §12 EXP-COMB-01 主干同文件、同通道：injectDir + openTreeFile + openExportArea，chromium/mobile 双 project）。与主干的分工：EXP-COMB-01 锁自包含性与壳剥离全断言面，本节四条只锚「导出克隆文档对运行态的组合保真 / 策略分流」，probe 只取本条判据所需字段。

| 编号 | 脚本 / 落点 | 场景与期望 | 契约依据 |
| --- | --- | --- | --- |
| EXP-COMB-02 | `b-md-export.spec.ts`（nested describe，`serviceWorkers:'block'`，双 project） | manual 档文档（本地图 + 外链图 `https://media.mock/allowed-comb02.png`）：① 点击「加载图片」放行（`mediaHits` 恰 1 条 image 请求、`naturalWidth>0`、占位壳退场）；② 导出 HTML：产物 img src 序列逐项 = `[data:image/png 内联（本地图 blob→data URI）, 'https://media.mock/allowed-comb02.png'（外链原 URL 原样保留）]`、无 `data-vv-blocked-external`、无 `.md-ext-media`；③ 导出 PDF srcdoc 同策略（外链 URL + data URI + `@page A4` 均在）；④ **产品装配零强拉**：全程 `mediaFetches`（非 image 形态的 media.mock 请求）恒 0 | `resolveExportImage` 外域 http(s) 返回 null 不强拉（CORS 不可控）→ `inlineImages` 对 null 保留原 URL；「零强拉」按请求形态判（fetch/xhr ≠ image 元素加载）——导出克隆 img 换属主文档触发 Chromium update-the-image-data 重载、PDF srcdoc 真实文档加载外链 img 均为 image 形态噪声（用例内注载明），不可计入判据 |
| EXP-COMB-03 | 同文件（双 project） | 打开导出采样 → `/` 开文件内搜索 → 搜「质能方程」（计数 1/1）→ Enter 置 active → 高亮态在场时导出 HTML：产物 `mark.vv-search-hit` 计数与实时 DOM 一致（≥1）、`mark.vv-search-hit-active` 恰 1 且文本「质能方程」逐字一致；导出点击不关面板不清高亮（Esc 才还原） | `getExportDocument` 克隆挂载后 DOM——搜索 mark 是 DOM 的一部分且不在剥离清单（`STRIP_SELECTORS` 无 mark）；导出快照按当前高亮态保真（现状契约锚，产品改为剥离时本条转红强制裁决） |
| EXP-COMB-04 | 同文件（双 project） | 图表 wrapper 两段导出对照：① 默认视图态导出 → 产物 `.md-diagram-source` 计数 0（视图可见 → 源码面板是切换备胎 → 剥）、`.md-diagram-view` 保留、toggle 归零；② `.md-diagram-toggle` 切源码视图（view hidden、source 可见）再导出 → 产物 `.md-diagram-source` 计数 1 且 `code` 文本与实时逐字一致、隐藏 `.md-diagram-view` 一并保留、toggle 两态均归零 | `stripInteractiveShells` 对图表 wrapper 按**视图可见性**分叉：`view !== null && sourcePane !== null && !view.hasAttribute('hidden')` 才剥 sourcePane——源码视图态下面板是唯一内容，剥离即丢内容 |
| EXP-COMB-05 | 同文件（双 project；addInitScript 把 srcdoc iframe 的 `contentWindow` 读面置 null——`printAvailable` 特性检测点，仅本用例页面作用域） | 点击导出 PDF：① `.meta-export-notice` 终态含「无法唤起打印」（`viewer.export.printUnavailable`，printStarted 先行、onload 后 onUnavailable 覆写、不再含「已唤起系统打印」——不静默）；② srcdoc 探针记录到装配成品（`@page A4` + KaTeX woff2 全嵌）且生命周期走完（onload→finally remove） | `printDocument` 降级通道：`printAvailable(iframe.contentWindow)` 探测（contentWindow 缺失/print 非函数）→ catch → onUnavailable 通知降级（MetaPanel 注入 toast，不静默）；headless 下 print 恒可用、该分支黑盒不可达，故以读面置 null 的装置钉产品分支（装置只改探测点入参，分支逻辑真实执行） |

> 注（M-C5 登记理由，§4.3 同源）：**非 A4 页型（a3/letter/legal/dynamic）不布 e2e，M-C5 以 partial 登记**——UI 固定 A4 为产品面（`MetaPanel.onExportPdf` 硬编码 `collectPrintHtml(printSource, { page: 'a4' })`，导出区仅两钮无页型选择器），`PAGE_SIZES` 其余页型与 dynamic 回写机制仅 `export.test.ts` 单测可达，黑盒无入口。触发条件：产品新增页型选择 UI 后补「页型 → `@page` 模板」黑盒锚（既有 `@page A4` + `data-vv-page="a4"` 断言已在「导出 PDF」用例，不重复）。M-C8 的三条子态（搜索高亮态 / 图表源码视图态 / 打印不可用降级）由本节 EXP-COMB-03/04/05 补锚后，M-C8 翻 covered。
