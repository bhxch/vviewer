# e2e 功能点覆盖矩阵（六簇 335 FP 台账 + 组合矩阵 + 残余缺口）

> 来源：2026-12-21 真实资源与覆盖补强批（spec `docs/superpowers/specs/2026-12-21-e2e-real-resource-coverage-design.md`）。六簇测绘报告（只读 Explore 产出，存于工作区 `.superpowers/sdd/2026-12-21-e2e-real-resource-coverage/surveys/`）：`shell-sources-mounts-git.md`（49）、`code-highlight-search-compute.md`（77）、`markdown-diagram-export.md`（45）、`media-office-pdf-hex-archive-foreign.md`（46）、`pwa-sw-mobile-layout-touch.md`（54）、`settings-theme-fonts-icons-i18n-a11y.md`（64），合计 **335 FP**。
>
> 本矩阵逐条复核测绘结论（以当前源码 / spec 标题 / 定向门禁实测为准，不照单全收），并把本批新增锚（OVX-05 迁移、OVX-06~11、FNT-21~26、TSS-01~05、RRL-01~04、COMBO-01、ENC-03~05、STR-AUTO-01、STR-WATCH-01、GIT-13、LZ-30、PWA-10~12、A11Y-15、SC-29/30、THEME-08、I18N-24、EXP-COMB-01、MD-18）回写到对应 FP；既有实现 **I18N-22** 为**本批收录/补录域文档**（非本批新增测试锚，不计入新增锚清单）。**ID 采用「簇前缀-原测绘 ID」**（`S-` 外壳、`C-` 代码、`M-` Markdown、`B-` 二进制/媒体（原数字号）、`P-` PWA/移动、`T-` 设置主题字体 i18n a11y）。2026-12-22 簇 5 缺口补强追加 **SWR-DATA-01 / LZ-31 / TP-10 / STR-FILTER-01**（P-B9/C4/E5/G6 `gap→partial`）；2026-12-22 Task 16 追加 **SC-31 / BIN-11 / MRK-COMBO-01 / GIT-14**（T-SC14 `gap→covered`、B-36 `gap→partial`、S-E4 `gap→partial`；MRK-COMBO-01 入 §3 组合矩阵），计数同步重算见 §1.2。

## 1. 口径与汇总

### 1.1 定义

- **功能点（FP）**：用户可观察的产品能力 / 行为（如「打开 .png 渲染图片」「en locale 错误卡无汉字」「挂载行失败留痕可复制」），逐条带源码 / 文档依据与 e2e 锚。
- **covered**：至少一条 e2e 黑盒用例以可证伪断言覆盖该 FP 的**核心用户行为**。
- **partial**：只覆盖多分支中的一支 / 缺关键分支（核心仍算覆盖，深度缺口在 §4 单列）。
- **gap**：无 e2e 锚。
- **excluded**：不可自动化（原生选择器 / 真机手势 / OS 权限）或产品设计非目标 / n/a，须写明理由。
- **功能点核心覆盖率** = `(covered + partial) / (FP 总数 − excluded)`，目标 **≥95%**。
- **透明性**：同时报告严格 covered-only 占比与 partial 数；partial 仍计入分子（其核心行为有锚），但残余深度缺口不得被掩盖（§4 逐项登记）。

### 1.2 汇总（可复算）

| 簇 | FP 总数 | covered | partial | gap | excluded | 核心分母（FP−excluded） | 核心覆盖 (covered+partial)/分母 | 严格 covered-only / 分母 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 簇 1 外壳/来源/挂载/Git/侧栏/另存为（S-） | 49 | 49 | 0 | 0 | 0 | 49 | 49/49 = 100.00% | 49/49 = 100.00% |
| 簇 2 代码/高亮/搜索/计算/流式/SSE/编码（C-） | 77 | 77 | 0 | 0 | 0 | 77 | 77/77 = 100.00% | 77/77 = 100.00% |
| 簇 3 Markdown/外链/灯箱导出/图表/PDF（M-） | 45 | 44 | 1 | 0 | 0 | 45 | 45/45 = 100.00% | 44/45 = 97.78% |
| 簇 4 媒体/Office/PDF/hex/压缩包/foreign（B-） | 46 | 45 | 0 | 0 | 1 | 45 | 45/45 = 100.00% | 45/45 = 100.00% |
| 簇 5 PWA/SW/移动布局/触屏/性能/SSE（P-） | 54 | 51 | 2 | 0 | 1 | 53 | 53/53 = 100.00% | 51/53 = 96.23% |
| 簇 6 设置/主题/字体/图标/i18n/a11y（T-） | 64 | 64 | 0 | 0 | 0 | 64 | 64/64 = 100.00% | 64/64 = 100.00% |
| **合计** | **335** | **330** | **3** | **0** | **2** | **333** | **333/333 = 100.00%** | **330/333 = 99.10%** |

**计算过程（可复算，2026-12-23 终算）**：

- FP 总数 = 49 + 77 + 45 + 46 + 54 + 64 = **335**。
- excluded = 2（B-31 hex 只读 n/a；P-A3 PWA 安装提示产品未实现，见 §4.1）。
- 核心分母 = 335 − 2 = **333**。
- covered + partial + gap + excluded = 330 + 3 + 0 + 2 = **335 ✓**（逐簇核对：49+0+0+0 = 49；77+0+0+0 = 77；44+1+0+0 = 45；45+0+0+1 = 46；51+2+0+1 = 54；64+0+0+0 = 64）。
- **核心覆盖率 = (covered + partial) / (FP 总数 − excluded) = (330 + 3) / 333 = 333 / 333 = 100.00% ≥ 95%（达标）**。
- **严格 covered-only 占比 = 330 / 333 = 0.991… = 99.10% ≥ 90%（达标，超出「力争 ≥95%」目标）**。95% 门槛对应 333 × 0.95 = 316.35 → 至少 317 条；实测 330 条（高出门槛 13.65 条 ≈ +4.10pp）。90% 硬门槛对应 333 × 0.90 = 299.7 → 至少 300 条，330 条高出 30 条。
- 保留 partial 的 3 条均为书面登记项（M-C5 页型枚举黑盒无入口 / P-B6 QuotaExceeded 缝 / P-F3 惯性合成时序敏感），理由与触发条件见 §4.3 专行；若把 excluded 也计入总分母作参考，总覆盖 = (330 + 3) / 335 = 333/335 = 99.40%。
- **逐簇透明性（终算）**：六簇核心覆盖全部 **100.00%**；严格 covered-only 最低为簇 5（PWA/SW/移动布局/触屏/性能/SSE）**51/53 = 96.23%**（P-B6/P-F3 两条登记 partial）与簇 3 **44/45 = 97.78%**（M-C5 登记 partial），其余四簇 100%。全部残余深度缺口与非目标登记见 §4.3（§4.2 gap 已清零）。
- **2026-12-22 簇 5 缺口补强**：P-B9/P-C4/P-E5/P-G6 由 gap 转 **partial**（SWR-DATA-01 / LZ-31 / TP-10 / STR-FILTER-01），簇 5 核心 47/53 → 51/53 = 96.23%，该轮总核心 323/333 = 97.00%。**终审复核（同日）**：另有 6 条带未锚分支的 covered 改判 **partial**（M-C8、B-17、T-IC8、T-IC9、T-I18N5、T-A11Y3，残余见 §4.3），该轮终值 **covered 256 / partial 67 / gap 10 / excluded 2**（核心 323/333 = 97.00% 不变；严格 covered-only 256/333 = 76.88%）。**余量缺口与组合补强 III（Task 16，同日）**：T-SC14 gap→covered（SC-31：版本不一致 warn、持久化申请 deny/grant 两分支、关于↔存储互链、许可/致谢外链）；B-36 gap→partial（BIN-11：截断 zip/伪 zip 错误面；残余 zip64/200MB/rar/7z/cab/cpio 真渲染）；S-E4 gap→partial（GIT-14：远端来源 Git 面板 × 服务端 watcher SSE changed 刷新；残余直连 S3/DAV/Git 挂载来源）；终值 **covered 257 / partial 69 / gap 7 / excluded 2**，核心 **326/333 = 97.90%**，严格 covered-only **257/333 = 77.18%**，含 excluded 参考 **326/335 = 97.31%**。MRK-COMBO-01（真实外链 PNG × markdown 渲染/TOC/KaTeX/mermaid/搜索/灯箱）新增组合锚，无 FP 状态翻转，见 §3。**2026-12-22 残余收口批（D10）**：B-12 gap→**covered**（渲染实例 getMeta 扩展 width/height/duration 产品面落地 + MEDIA-13 尺寸/时长行锚；字幕/音轨残余转 §4.3 登记）；同批顺带产品修复 `.vv-artplayer` stacking context（ArtPlayer 内层越抽屉 z 20，MEDIA-13 mobile 命中测试实证）。本轮终值 **covered 258 / partial 69 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**，严格 covered-only **258/333 = 77.48%**。

- **2026-12-23 残余收口批（C 簇 partial 补锚，Task 13）**：C-A7/B6/C9/F5/F6/G7/K2 七条 partial → **covered**（HL-12 换行×tree-sitter、ENG-INJ-01/02 真实嵌入高亮、SWR-ROUTE-17 产品路径活体、CMP-19 glob 黑盒 + C-F5 本地 glob 落地、CMP-18 混合多源归属、CMP-20 服务端限制、ENC-07 chardet 白名单语言）。批内产品变更两件：C-F5 本地 glob 过滤（`vviewer-core` compileGlob，rg `-g` 同语义）与 **rg 单目录 current_dir 相对候选修复**（`server/core/src/search.rs`——绝对目标下含 `/` 的包含 glob 恒空的产品缺陷，路径 glob 黑盒锚暴露后修复，Rust 真进程回归承载）。G7 的 504 端到端为不可构造残余（§4.3 登记），G7 状态按其余限制面已锚判 covered。本轮终值 **covered 265 / partial 62 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**（不变），严格 covered-only **265/333 = 79.58%**，含 excluded 参考 **327/335 = 97.61%**。
- **2026-12-23 残余收口批（M 簇 partial 补锚 I，Task 14）**：M-B5/B6/B7/C7/C8 五条 partial → **covered**（PAT-10~12 相对图片缺失/超限/MIME 降级、MDL-06 外链 `<a>` 真实点击原生导航、CMP-21 双引擎扩展语法/HTML/媒体指纹对拍（e2e-server）、EXP-COMB-02 已放行外链图导出策略、EXP-COMB-03/04/05 导出搜索高亮态/图表源码视图态/打印不可用降级）；M-C5 页型枚举按 §6.2 处置保留 partial 并落登记理由（UI 固定 A4 为产品面，黑盒无入口，§4.3 专行）。本轮终值 **covered 270 / partial 57 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**（不变），严格 covered-only **270/333 = 81.08%**，含 excluded 参考 **327/335 = 97.61%**。产品零变更（纯测试锚批次）。
- **2026-12-23 残余收口批（M 簇 partial 补锚 II + PDF 夹具接入，Task 15）**：M-D7/D9/E2/E5 四条 partial → **covered**（CDN-05 8 引擎真网经 routeRealPrefix Node 下发实渲染；DIA-X-06 view 守卫腿 e2e + 负向对照证判别力、DIA-X-10 文件域主题即时重画——allowRemote 闸按产品不可达 additive 缝登记 §4.3 专行；PDF-RANGE-01/03/05/07 随夹具自动生成接入门禁/CI 不再静默 skip；PDF-RANGE-08~10 搜索锚——跨页精确计数/大小写开关/缩放后重搜）。本轮终值 **covered 274 / partial 53 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**（不变），严格 covered-only **274/333 = 82.28%**，含 excluded 参考 **327/335 = 97.61%**。产品零变更（纯测试锚批次；DIA-X-06 负向对照的产品源码临时摘除已还原）。
- **2026-12-23 残余收口批（B 簇 partial 补锚 I：媒体/文档，Task 16）**：B-1/4/5/6/7/9/14/17/19/22 十条 partial → **covered**（MEDIA-14 八格式解码矩阵 / MEDIA-15 SVG foreignObject·外链剥除·内链保留 / MEDIA-16 EXIF Orientation 1~8 全矩阵像素级判向 / MEDIA-17·18 decode 缝确定性驱动——10s 超时放行+迟到兜底卡、切 tab 取消静默+重派零污染 / MEDIA-19·20 mov·webm·ogg 视频分派与 aac·opus 音频分派 + blob Content-Type MIME 表对照 / MEDIA-21 flac·aac·m4a·opus·oga·weba 音频控件播放面 / MEDIA-22 xlsx 220 列截断·空表·xls·xlsm / MEDIA-23 畸形 OOXML 三件错误卡；B-14 由 Task 15 的 PDF-RANGE-08~10 逐腿覆盖直接翻行、零新锚；B-17 走 PDF-RANGE-11 加密 PDF 错误面）。**批内产品变更一件**：口令保护 PDF 原样重抛 pdfjs PasswordException 曾以裸英文「No password given」上卡，改挂 `doc.pdf-encrypted` 有码码面上行（render-doc 码单源 4 码 + pdf.ts catch 映射 + 双端 catalogs 四文件；口令输入登记非目标，§4.3 专行）。本轮终值 **covered 284 / partial 43 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**（不变），严格 covered-only **284/333 = 85.29%**，含 excluded 参考 **327/335 = 97.61%**。
- **2026-12-23 残余收口批（B 簇 partial 补锚 II：二进制/归档/foreign，Task 17）**：B-26/30/37/40/41/42 六条 partial → **covered**（BIN-12 结构树其余 magic 七格式逐字段 + BIN-13 EOCD 尾窗；BIN-14/15 hex 窗口搜索中途取消/供数失败收口——延迟 Range 假服务器装置把忙碌窗口撑到可观测；BIN-16 zip64 真渲染 + BIN-17 加密 zip64 哨兵错误卡 + BIN-18 200MB 上限 zip-n·archive-n 双分支 + BIN-19 7z/cpio 真渲染（嵌入常量经产品 libarchive wasm Node 路径预校）；FO2-15~18 四组桥接面（heic/heif 分派、pgp/gpg/jws 真实解析、ppt/pot legacy 分流、design psb/eps/ai 分派）；FO-10 mount 串行交叉窗；FOM-LIFE-01~04 生命周期四腿（销毁/SSE 重渲染/512MB 默认门/检索降级）；CDPX-20/21 CDN 自定义域真资产端到端与全阻断双向；FO-00/FO2-00 语料一致性强断言三面）。**残余登记 §4.3**：B-36 rar/cab 真渲染（无本地生成器 + wasm 静默拒读）；B-26 截断后缀（budgetMs 黑盒不可控）；B-30 worker URL 缺失/ErrorResponse（单测缝）；B-37 真渲染级（HEVC 语料/design 真 wasm）；B-41 signal 中途 abort 腿。产品零变更（纯测试锚批次）。本轮终值 **covered 290 / partial 37 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**（不变），严格 covered-only **290/333 = 87.09%**，含 excluded 参考 **327/335 = 97.61%**。
- **2026-12-23 残余收口批（P 簇 partial 补锚，Task 18）**：P-A4/A8/B9/C7/D8/E5/F5/G7 八条 partial → **covered**（SWR-AUTO-01 autoUpdate 自动 reload 接管——`registration.update()` 等价通道 + sessionStorage 加载计数证「未经测试导航的自行 reload」；PWA-13 setOffline 真离线失败面 + IDB 字体/导入主题离线恢复组合；SWR-DATA-02 换版四件数据保持 + precache 单份轮询到落定态；TP-16 状态栏 ≤600px 档 40px 让位双档对照 + 右浮钮 ≥40；LZ-35 zen × HTML 沙箱/代码大纲（zen 目录入口放行 + 关闭侧零污染，chromium 桌面几何面）；mLZ-07 mobile 天然 coarse × zen 显式锚；PWA-14 移动 md/PDF/Office 首帧量级上限 + 堆预算保守绝对上限；STR-TREE-01 树重建展开态复位用户语义）；**P-B6/P-F3 两条登记维持 partial**（理由与触发条件见 §4.3 专行：P-B6 为 SW 作用域内 QuotaExceeded 缝不可诚实触达；P-F3 为惯性合成时序敏感）。**装置纪律实录**：SWR-DATA-02 的 precache 落定读数（接管窗内旧 REV SW 在途 fetch 短暂双写 index.html 缓存键并复活旧族，旧 REV SW 终止后 activate 清理落定——首轮门禁实测 t+5s 起恒 1）；移动端抽屉纪律（抽屉开着时 `.vv-drawer-toggle` 被本体盖住、点击永不落地——PWA-13/STR-TREE-01 依 BUG-61 文件打开自动收抽屉）。产品零变更（纯测试锚批次）。本轮终值 **covered 298 / partial 29 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**（不变），严格 covered-only **298/333 = 89.49%**，含 excluded 参考 **327/335 = 97.61%**。
- **2026-12-23 残余收口批（T 簇 partial 补锚，Task 19，Phase 2 收官）**：T 簇 12 条 partial → **covered**（SC-32 嵌套节校验五节径 / SC-33 多组同改整体放弃 BF#5 / SC-34 导入负路径三型 / SC-09 扩 IDB 四 store 种子（T-SC3/5/8/12）；THEME-09 导入校验其余错误面（T-TH10）；FNT-27 上传格式矩阵 ttf/otf/woff+损坏文件（T-FN5）；ICON-11/12 vsix 直导错误面三型+reload 持久、OVX-12/13 vsix 直链形态+四类拒绝+元数据异常四型+网络失败引导+多主题原子回滚（T-IC4/8/9）；I18N-25 en 动态设置态六面（T-I18N5）；A11Y-16~18 AA color-contrast 十四组×亮暗+动态弹层六态+en/dark 全扫（T-A11Y3）；MEN-06 菜单主题 ✓ ↔ 设置中心联动双写（T-TB4））。**批内产品变更一件**：A11Y-16 首捕真缺陷——存储禁用行行级 `opacity: 0.5` 把 muted 文本混底到亮 2.04:1 / 暗 2.43:1（最差 2.04:1，< 4.5 AA；token 配对机检测不到 opacity 混底故漏网），去行级 opacity 改 token 弱化（`3029a810`，A11Y-16 computed opacity=1 锚回归）。本轮终值 **covered 310 / partial 17 / gap 6 / excluded 2**，核心 **327/333 = 98.20%**（不变），严格 covered-only **310/333 = 93.09%**，含 excluded 参考 **327/335 = 97.61%**。
- **2026-12-23 覆盖矩阵终算与残余收口（Task 20，批次收官）**：Phase 1 产品欠账/gap 清零批（Task 1~12）的 20 条矩阵行按 §2 行实况统一翻账——**6 条 gap → covered**（S-F3 PTH-01..06 / C-F7 CMP-16 / C-F10 CMP-14+15 / P-E4 TP-11..15 / P-H4 LE-13/14（灯箱长按登记非目标 §4.3）/ T-FN12 FNT-12 ⑨ 正断言翻转）；**14 条 partial → covered**（S-A2 SHELL-01b / S-A3 SHELL-03④ / S-A5 SHELL-15+TKN-01..04 / S-B11 TAX-03/persist / S-C2 CMP-17+16 / S-D2 MM-20 / S-E1 GIT-13/正 / S-E4 GITX-48 / S-G5 UFB-06/csv / S-G6 ENC-06 / M-C3 LE-13..15 / B-36 BIN-11+BIN-16..19（rar/cab 不可自动化登记 §4.3）/ P-C4 LZ-31 扩展+LZ-32..34 / P-G6 STR-CROSS-01..03+STR-DIRECT-01）；**3 条 partial 书面登记维持**（M-C5 / P-B6 / P-F3，理由与触发条件 §4.3 专行）。§4.2 gap 表清零（留六条关闭记录）；§4.3 残余表收敛为真残余 + 显式非目标登记（删除已收口行；C-C6 真网 CDN 版本解析、S-G5 md/图片/hex 注册表候选缺失、S-C1 QuickOpen 直连源/大目录上限摘出单列）；§1.2 汇总表/计算过程/逐簇透明性按 §2 行全量重算（本轮零产品变更、零测试变更，纯台账收口）。**终值 covered 330 / partial 3 / gap 0 / excluded 2**，核心 **333/333 = 100.00%**，严格 covered-only **330/333 = 99.10%**，含 excluded 参考 **333/335 = 99.40%**。
- 相对六簇测绘报告的状态翻转：**15 条升级为 covered**（C-K1；M-B8；B-23；P-A2、P-A6、P-B10、P-G4、P-G5；T-SC6、T-SC11、T-TH11、T-FN6、T-FN11、T-IC5、T-IC10），**6 条原升级后经终审复核改判 partial**（M-C8、B-17、T-IC8、T-IC9、T-I18N5、T-A11Y3——未锚分支残余见 §4.3）；**2 条定性为 excluded**（B-31、P-A3）；**P-D8 维持 partial**（LZ-30 仅锚全局搜索/文件内搜索/灯箱三浮层，HTML 沙箱/导出/代码大纲 zen 组合残余见 §4.3）；其余 partial/gap 维持原判但更新锚与残余说明（如 S-E1 增 GIT-13、S-G6 增 ENC-03..05、C-B1 增 TSS-01..03、C-C9 增 TSS-04、P-F5 增 PWA-12、T-TB3 补 TAX-11..13 域文档）。

## 2. FP 台账

> 每行：状态四类纯值（`covered` / `partial` / `gap` / `excluded`）；「e2e 锚」列只列可证伪的黑盒用例/场景编号（无锚即 `—` 或注明仅单测）。

### 2.1 簇 1：应用外壳 / 文件来源 / 挂载 / Git / 侧栏 / 编码 / 另存为（`S-`，49 FP）

来源：`surveys/shell-sources-mounts-git.md`（A 应用外壳 10、B 侧栏/多根/工作区/标签页 14、C QuickOpen/全局搜索 2、D 挂载与凭据 7、E Git 面板 4、F 路径规范化 3、G 扩展名/打开方式/签名/编码 6、H 另存为 3）。

#### A. 应用外壳与打开来源（10）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-A1 | 应用壳 HTML 直出、样式/占位符无泄漏 | app-shell-sources.md；t-app-shell-html | `t-app-shell-html` SHELL-HTML-01 | covered |
| S-A2 | 打开文件夹（FS Access / 回退 input）有可见反馈、取消提示 | openFlow.svelte.ts；b-app-shell-sources / t-shell | BUG-19/25（AbortError 取消提示）；SHELL-01b（2026-12-22 S-A2 补锚：注入 fake `showDirectoryPicker` 句柄——目录 tab + 树两行 + 内容真实渲染 + picker 实参 `{mode:'read'}` 捕获断言） | covered |
| S-A3 | 打开单个文件 / 拖入文件新建 tab（含无扩展名） | openFlow.svelte.ts；t-shell SHELL-03 | SHELL-03（含 2026-12-22 S-A3 补锚步骤④：同一 DataTransfer 两 File 一次 drop → 逐个新建 tab、切换后内容各归各 store 不串扰）；无扩展名腿既有承接 | covered |
| S-A4 | 文件 URL 打开：有效 / 404 / CORS / HTML 回退 / 尾斜杠拒绝 | openFlow.svelte.ts openUrl；t-shell | SHELL-04/valid,404,cors；BUG-29/30；RRL-01/04（真实 URL 源打开） | covered |
| S-A5 | 连接服务器（地址+token）、同 base 重连、挂载对账 | serverConnect；mountsSync；app-shell-sources | MM-09/10；SHELL-15（2026-12-22 S-A5 补锚：连接表单错误 token 401 逐字节 + 网络失败 unreachable 逐字节 + 失败零痕迹）；TKN-01..04（`?token=` URL 引导：同源剥离 / 跨源 `?server=` / 错误 token 泄漏四扫 / reload 会话恢复，D3） | covered |
| S-A6 | 目录树自然排序、点击打开/追加 tab、目录 tab 去重 | FileTree.svelte；tabsModel.svelte.ts；t-shell | SHELL-01/02/06 | covered |
| S-A7 | 排除规则预设生效、跨刷新持久 | app-shell-sources.md；b-app-shell-sources | BUG-05；SHELL-09/2 | covered |
| S-A8 | 状态栏通用元数据 + 属性面板字段（语言/编码/大小/行） | ViewerPane；MetaPanel；b-app-shell-sources | BUG-04；SHELL-12/utf8bom/video/BUG-32 | covered |
| S-A9 | 全局键位：j/k/gg/G、Ctrl+P、Ctrl+Shift+F、Alt+W、Ctrl+,、Ctrl+Alt+M、Alt+Z | AppShell.svelte；TabBar.svelte | SHELL-11；MEN-01/05；TAX-07；LZ-12/13；SC-30 | covered |
| S-A10 | Zen 退出路径、601–900 / ≤600 断点、双抽屉独立 | shell-zen-breakpoints.md | SHELL-10/10-2；LZ-16..30；mLZ-01..06 | covered |

#### B. 侧栏 / 多根 / 工作区 / 标签页（14）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-B1 | 侧栏多根源头行：折叠、hover/键盘移除钮、0 目录空态引导 | FileTree.svelte；sidebar-shell-actions.md | SRC-01..04/07/08；FTSRC-01..04 | covered |
| S-B2 | 跨源同名 tab 徽标消歧（大小写敏感、单文件/目录、remote 不对称） | tabBadge.ts；b-sidebar-roots | SRC-05/remote/dir、SRC-06 | covered |
| S-B3 | 源级/节点级错误留痕：徽标、行内详情、复制、重试、节点多错并存 | sourceErrors；source-error-surface.md | TSE-01..09/12/15；MMX-20 | covered |
| S-B4 | 左栏树\|目录切换、大纲互斥、切 tab 零污染、渲染失败归位、zen 目录入口 | shell-toc.md；b-shell-toc | TOC-01..11、TOC-06/07 几何；mTOC-01..03 | covered |
| S-B5 | 工作区新建/重命名/删除（confirm）、Alt+W 管理与搜索过滤、跨组激活 | workspaceStore；workspace-enrichment.md | WS-01..03；WSX-11 | covered |
| S-B6 | 工作区快照恢复：多组序、活动组、pinned、localfiles 占位、remote 重连 | workspaceStore；tabsModel；t-workspace | WS-04..07；WSX-07/08/12/13/14；TA-05 | covered |
| S-B7 | RemoteSourceModal 错误语义：断线/越界 400/401 token 失效/路径后缀提示+重试 | RemoteSourceModal；workspace-enrichment.md | WSX-09/10/15 | covered |
| S-B8 | Tab 基础生命周期：打开/切换/关闭/空态 | tabsModel；t-shell | SHELL-06 | covered |
| S-B9 | Tab 右键六动作 + 置灰 +「打开方式」子菜单 + ✓ 流转 | TabContextMenu.svelte；tabs.ctx.* | TA-01..09；TAX-14 | covered |
| S-B10 | 关闭撤销栈（10 层 LIFO）、组内不泄漏、pinned 豁免、remote 占位捕获 | tabsModel；tab-actions-enrichment.md | TA-03/05/06/07/08；TAX-01/04/05/06/08/09/11..14 | covered |
| S-B11 | 拖拽重排与 pinned 区边界（原位拒、区尾受理、越区回弹） | tab-actions-enrichment.md；b-tab-actions-enrichment | TA-02；TAX-02/03/10；TAX-03/persist（2026-12-22 S-B11 补锚：普通区改序拖拽 + pinned 区尾受理 + waitSnapshotTabs 落盘 + reload 快照恢复组序与 pinned 区双持久） | covered |
| S-B12 | 复制标签页（含目录 tab、继承 overrideRenderer） | tabsModel.svelte.ts duplicate | TA-04；TAX-12/13 | covered |
| S-B13 | TabBar 滚动：箭头显隐/连滚/滚轮/拖缘/触屏/激活滚入 | tabScroll.ts；b-tabbar-scroll | SCRL-01..08 | covered |
| S-B14 | 融合菜单（工作区/打开三通道/刷新/连接/主题/管理/设置/专注）+ 子菜单 + 互斥 | TabBarMenu.svelte；tabbar-menu.md | MEN-01..05、MOB-01；TAX-14 | covered |

#### C. QuickOpen 与全局搜索（2）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-C1 | QuickOpen 多源扫描、按 storeId 打开、排除规则、空源不拖垮、单目录失败降级 | quickOpen.ts；quickopen-multisource.md | QO-01..05；BUG-27；SHELL-11；BUG-31（大目录上限/排序/直连源扫描已列残余深度） | covered |
| S-C2 | 全局搜索：本地/远程 ripgrep/auto 降级、>2MB 过滤、2000 上限引导、非法正则有码文案、命中跳大文件 | globalSearch.ts；GlobalSearchPanel；quickopen-multisource §4 | CMP-10/11/13；SCAN-09；I18N-20；CMP-17（2026-12-22 S-C2 补锚：Aa 开关 4→2 实匹配、`.*` 正则语义、两来源同名路径不并组各归各源打开）；CMP-16（挂载根降级横幅 zh/en 逐字节 + 零 `/api/` 请求 + 本地补扫两分组） | covered |

#### D. 挂载（local/remote/direct）与凭据（7）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-D1 | 目录管理页骨架、双入口、四组渲染、Esc、表单校验/L1 userinfo 拒绝/跨机作用域 | mountsManager.ts；MountsManager.svelte | MM-01..04 | covered |
| S-D2 | 代理挂载：打开、同 base 重连幂等、删除失效帧、断连恢复重建 tab | mountsSync；mounts-direct-stores.md | MM-05/09/10；MM-20（2026-12-22 S-D2 补锚：编辑代理挂载——表单全量预填回填、改 label 进指纹重注册 DELETE+POST 各恰一次、他机注册编辑阻断 offsite 文案 + 零注销零重注册） | covered |
| S-D3 | S3/DAV 直连：探测保存打开、virtual-host/path-style、prefix、归一、分页上限、畸形响应、Range 退化、错误文案 | directS3/directDav；mounts-direct-stores.md | MM-06/07/08/11..19；MMX-01..19（大目录/千页/真实 S3 未跑） | covered |
| S-D4 | Git 直连：GitHub/GitLab 清单、BFS/截断/上限、prefix 下钻回补、raw→blobs 兜底、错误四分岔、形态异常 | directGit；git-direct-stores.md | GIT-01..06；GITX-01..47（全 mock 响应） | covered |
| S-D5 | Git 凭据库：三级匹配、主机归一、通配、重提轮换/删除即时释放、表单校验 | mountsSync；mountsManager | GITX-13..19/35/36/41..46；GIT-02；MM-18 | covered |
| S-D6 | 直连挂载恢复/改名/prefix 变更/记录删除落占位/使用中删除 | mountsSync；openFlow；mounts-deep | MM-08；MM-12/13/14/19；MMX-06/09/10；GIT-05/06；GITX-40 | covered |
| S-D7 | 挂载行状态列：失败 error 常驻、行内详情复制、成功探测复位 | sourceErrors；source-error-surface.md | TSE-05/15；MMX-20 | covered |

#### E. Git 信息面板（4）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-E1 | .git 探测（含 .git 文件/负缓存）、信息卡字段、无仓库无 Git 段 | gitProbe.ts；git-panel.md | GIT-01/04；GIT-13（worktree 子树外保守负例 + 主仓正对照）；**GIT-13/正（2026-12-22 D1：子树内 `.git` 文件 gitdir 正例——先读 `.git` 形态判别 + 前缀模型三关命中，Git 段出现 + 信息卡 main/clean/短 hash 可读；`sub/.git/HEAD` 从未发生负证旧缺陷读法）** | covered |
| S-E2 | modified/untracked/clean diff、历史 ≤50、blame hover | gitDiff.ts；GitSection；GitDiffView | GIT-02/03/05/06/07/08 | covered |
| S-E3 | detached HEAD、blame/diff 截断、untracked diff 提示 | git-panel.md | GIT-09..12 | covered |
| S-E4 | Git 面板配合远端/直连来源、SSE 变更后刷新 | gitProbe.ts；serverConnect.svelte.ts | GIT-14（远端来源 Git 面板 × 服务端 watcher SSE changed 同 tab clean→modified）；GITX-48（2026-12-22 S-E4 补锚：直连三态——S3 桶带 `.git` 对象 probe 两读证据 + Git 钮出现 / DAV 无 `.git` 切换器不出现 / GitHub 清单外零 `.git` 探测读短路面 + 业务读在场） | covered |

#### F. 路径规范化与越权（3）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-F1 | 桥接 sibling 解析：`..` 段拒读、根逃逸拒、契约外输入、read 抛错兜 null、合法 sibling 字节精确 | path-normalization.md §3.1 | PAT-01..05 | covered |
| S-F2 | markdown 相对图越界、zip/tar 条目穿越、嵌套附件下载名合成 | path-normalization.md §3.1 | PAT-06..09 | covered |
| S-F3 | 通用路径规范化：重复斜杠、`.`、反斜杠、百分号编码、Unicode 归一、tab 路径身份去重 | pathNorm.ts；path-normalization.md §3.3（销账记，含三条边界登记） | PTH-01..06（2026-12-22 D4：markdown 链接/图片变体拼写命中同一 store 文件、URL `..`/NUL 拒绝门零建 store 零 fetch、SSE 规范键命中、恢复去重活动对齐）；pathNorm.test.ts 13 例 | covered |

#### G. 扩展名绑定 / 打开方式 / 签名 / 编码（6）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-G1 | 扩展名绑定、archive 清单一致、剔除项不绑定、签名改派、generated 补空位、嵌套深度门 | registry.ts；extension-bindings.md | BND-01..10 | covered |
| S-G2 | 未知扩展名内容探测→签名改派 / hex 兜底 | renderer-picker-signature-encoding.md | SIG-01..04；OPEN-01/02；BUG-07 | covered |
| S-G3 | 打开方式三入口（MetaPanel/状态栏/Tab 右键）、更多渲染器、override 即时重渲染+快照恢复 | openWith.ts；renderer-picker-signature-encoding.md | OPEN-03/04/06/08；BUG-69；OWM-01..07；TA-09 | covered |
| S-G4 | 错误卡片「以 hex/纯文本打开」：级联替换、动态排序、不落快照、流式 Range | error-card-open-as.md | OWX-01..09（远端流式仅 mock） | covered |
| S-G5 | 默认渲染器偏好（按扩展名设置） | rendererDefaults.ts；user-feedback-2026-11-09.md UFB-06 | UFB-05/06；RRL-02（docx/xlsx/pptx 默认渲染器设置）；UFB-06/csv（2026-12-22 S-G5 补锚：非 Office csv 改「代码」即生效 + 落盘 + reload 回显 + 改回恢复）；md/图片/hex 无注册表候选为产品面登记（§4.3 专行） | covered |
| S-G6 | 编码探测（BOM / 严格 UTF-8 / GB18030 回退 / shift_jis 精判）+ 状态栏/属性面板显示 | detect/encoding；renderer-picker-signature-encoding.md | ENC-01..07；SHELL-12/utf8bom；BUG-04/32；HL-06；DEG-06；ENC-06（2026-12-22 S-G6 补锚：同一 GB18030 / UTF-16LE BOM 件在 code/markdown/hex 的编码面——状态栏与属性面板同帧一致、hex 无 meta 支路收敛为不显示不误报） | covered |

#### H. 另存为 / 下载确认门（3）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| S-H1 | 菜单另存为：远端重下泵、zip 条目、picker-first、无 FS Access 兜底、置灰（占位/目录/错误卡） | saveAs.ts；save-as-pipeline.md | SA-01..03；SAV-PICKER-FIRST/NOFSA/LOCAL-NOFSA/DISABLED/NORANGE（S3/DAV/Git/URL 源另存缺） | covered |
| S-H2 | 下载确认门：阈值/等界/未知 size/本地不拦/作用域键/菜单 confirm | save-as-pipeline.md §2.3 | DL-CONF-01a/01b/02/03；SAV-CONF-*、SAV-MENU-CONF-01/02、SAV-MENU-STATUS-01 | covered |
| S-H3 | 进度/完成卡、取消语义、拒绝提示、tee 写失败降级 | saveAs.ts；DownloadProgressCard.svelte | DL-PROG-01/02、DL-SAVE-01；SAV-PROBE-02、SAV-DONE-CLOSE-01、SAV-CANCEL-*、SAV-PICKER-CANCEL/DENIED、SAV-DEGRADE-* | covered |

### 2.2 簇 2：代码 / 文本 / 高亮 / 搜索 / 计算卸载 / 流式 / JSONL / SSE / 编码（`C-`，77 FP）

来源：`surveys/code-highlight-search-compute.md`（A 代码/文本查看与分派 8、B tree-sitter/hljs 引擎与主题 8、C 语法资产分层与 CDN 档位 9、D 代码大纲 3、E 文件内搜索 6、F 全局搜索与排除 10、G 计算策略/服务端卸载 8、H JSONL 5、I IO/流式/降级 6、J SSE 4、K 编码与语言探测 5、L overrides 与设置 3、M 主题/字体交叉 2）。

#### A. 代码/文本查看与分派（8）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-A1 | 代码渲染器按扩展名/文件名/无扩展名 shebang/内容嗅探接管；未支持扩展进错误卡+打开方式 | dispatcher.ts；detect/{extension,magic}.ts；code/index.ts；code-highlight-degrade.md | b-code-highlight-degrade BUG-07；b-code-engine-recovery OWX-E1、ENG-N1/N2；b-server-highlight-search HL-05；b-file-detect-signature SIG-01~04；b-corpus-code-text HLD/LCD；TSS-01..03（真实源码语言矩阵） | covered |
| C-A2 | 三态阈值：≤2MiB tree-sitter 整文件 / ≤200MiB 可视区懒高亮 / >200MiB 纯文本+提示 | code/strategy.ts；code-highlight-degrade §6 | t-hl HL-04/2；BUG-20；HL-03；PERF-LAZY；m2 6MB；IO-11（恰界 2/20/200MiB 未逐点钉） | covered |
| C-A3 | 大文件 chunk 高亮虚拟滚动：行号/行内容零错位、单行超长 chunk 边界 | code/{chunks,renderCodeWindowed,wrap}.ts；lines.ts | t-hl HL-03/2、HL-08；b-code-highlight-degrade HL-03；FSEARCH-02 | covered |
| C-A4 | 解析/滚动期主线程响应性（交互耗时、rAF 帧率、首屏时限） | worker.ts；renderCodeWindowed.ts；code-highlight-degrade HL-11 | t-hl HL-11/2；b-code-highlight-degrade HL-11；OUT-07 | covered |
| C-A5 | 状态栏/属性面板元数据：语言、编码、大小、行数、引擎、执行位置 | renderCode getMeta；MetaPanel.svelte；override-lang.md；render-engine-degrade.md | BUG-04；HL-06/07；SRV-05；m6；ENG-RM/RF | covered |
| C-A6 | 错误卡降级：重试、以纯文本/hex/其他渲染器打开、open-as 临时不落快照 | errorRenderer.ts；dispatcher.ts；error-card-open-as.md | OWX-01~09；ENG-RF-01；OWM-01~07 | covered |
| C-A7 | 代码字号/行高/换行/字体与行点击映射；HTML 源码↔渲染视图切换 | code/wrap.ts；html.ts；fonts.ts；theme-system.md | FNT-01/04/05/26；FNT-21..26；COMBO-01；m3 html；FSEARCH-05/BUG-44；HL-12（换行 × tree-sitter 组合：开关切换行几何折叠/还原、折行形态 ts-* 不回退、gutter 逻辑行映射不变） | covered |
| C-A8 | 真实开源语料批量分派（hljs-detect / linguist / jsonl）：不崩、不落 hex/错误卡、深断言高亮 span | b-corpus-code-text；fetch-e2e-corpus.mjs | CORPUS-00、HLD-*、LCD-*、CJL-D1~D4 | covered |

#### B. tree-sitter / hljs 引擎与主题（8）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-B1 | 本地 tree-sitter 主路径：.wasm 请求、ts-* span、状态栏 tree-sitter | core-parse.ts；worker.ts；highlightClient.ts | HL-01/01-2/10/10-2；m2；HL-05；TSS-01/02/03（CI 10 语 + 本地 go/c/cpp 真实源码；yaml 按 BUG-37 排除） | covered |
| C-B2 | hljs 整文件/行级兜底与自动探测；清单外语言注记 | code/strategy.ts；renderCode.ts | m2 sample.mint；BUG-65；OUT-04；THEME-06；HLD-D | covered |
| C-B3 | 懒 chunk 解析 cancelAll：切 tab 取消在飞解析，切回重发正常着色 | client.ts；highlightClient.ts；code-highlight-degrade HL-09 | HL-09；t-hl HL-03/2（远程 abort 未锚） | covered |
| C-B4 | worker init 看门狗（15s）、毒化/空清单重建恢复、CDN 档切重建门 | highlightClient.ts；highlightRecreate.ts；worker.ts | BUG-35；ENG-R1/R2/R3；CDPX-03/04；CDNP-05 | covered |
| C-B5 | 病态/超时查询护栏：不得交付半截高亮 | core-parse.ts queryBudget/queryBudgetGuard；WTS-04 | WTS-04 | covered |
| C-B6 | injections 查询展开与内嵌语言高亮；别名命中 grammar | queries.ts；core-parse.ts；queries.rs；render-engine-degrade §1 | GRF-04/08；ENG-AL-01；ENG-INJ-01/02（真实嵌入高亮：html 内 `<script>/<style>` 内嵌 js/css 各归其子语法捕获类、markdown 围栏按信息串装配子语法——CI 无 markdown 语腿按 manifest 门控 skip） | covered |
| C-B7 | 捕获主题映射 CSS 变量/类；切主题零重解析、类名哈希稳定、hljs 变量跟随 | theme.ts；vscode.ts；theme-system.md | THEME-02~07；m7 hljs；COMBO-01（真实主题×tree-sitter 计算色） | covered |
| C-B8 | 搜索命中叠加在已高亮行 DOM（词级 mark + 行级背景），关闭立即消退 | lines.ts overlaySearchHits；renderCode.ts | BUG-18/23；m3-search；751:1（lazy chunk 与搜索叠加仅部分） | covered |

#### C. 语法资产分层与 CDN 档位（9）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-C1 | 资产三层同源→服务端→CDN first-wins；跨层缺层不阻塞 | grammarLayers.ts；highlightClient.ts；grammar-multi-base.md | b-grammar-layers 分层链 1；GRF-09；b-grammar-layers-server | covered |
| C-C2 | 层失败告警每层每会话恰一条；per-language 降级隔离不交叉污染 | grammarLayers.ts；highlightClient.ts；grammar-spa-fallback.md | 分层链 2；GRF-07/08；GRF-10 | covered |
| C-C3 | SPA HTML fallback 嗅探：manifest/wasm/queries 200 text/html 视同缺失 | grammarLayers.ts；core-parse.ts；grammar-spa-fallback.md | GRF-01~08（runtime wasm 的 HTML 兜底未覆盖） | covered |
| C-C4 | 多基 `\|` 子包合并、各取 base 不混流、p1→pN 串行到达 | cdnProfiles.ts；grammar-multi-base.md | 分层链 3/4；GRF-11/12；CDPX-10/15 | covered |
| C-C5 | CDN 档位 UI 与校验：grammars 4 档、engines/foreign 2 档、错误行/aria-invalid、落盘、草稿不生效 | cdnProfiles.ts；CdnSection.svelte；cdn-profiles-ext.md | CDNP-01~05；CDPX-08~19 | covered |
| C-C6 | unpkg/cn URL 精确形态、版本解析/独立缓存/强制重解析/失败回落提示/cn 白名单 403 | cdnProfiles.ts；cdn-profiles-ext.md | CDPX-01/02/04/05/06/07/14/18/19（全部 mock；真网版本解析未锚） | covered |
| C-C7 | engines/foreign custom 域资产注入与非法值回落缺省 | cdnProfiles.ts；foreignAssets.ts | CDNP-03/04；CDPX-16/17 | covered |
| C-C8 | 运行时 web-tree-sitter CDN 直链版本段/文件名与锁文件一致 | highlightDefault.ts；core-parse.ts；code-highlight-degrade §7 | WTS-01；TSS-05（默认直链 200 + wasm 魔数；锁文件精确版本 0.27.3 上游字节 sha256 与仓内 runtime 相同） | covered |
| C-C9 | 语法 CDN 资产 SW 路由归属/不截胡/注册序；非 jsdelivr 自定义域不入缓存 | vite.config.ts GRAMMAR_CDN_RUNTIME_CACHING | SWR-ROUTE-04/08/09；TSS-04；SWR-ROUTE-11/12/13/16（L9 三档归属/custom 负对照/活体/判别后缀负向）；SWR-ROUTE-17（C-C9 补锚：产品路径活体——SW 启用 + mock CDN、同源清单删 java + cdn 层补 java、wasm 恰入 vv-grammars- 族、manifest 零持有者、tree-sitter 渲染）；SWR-TABLE-03（注册序产物层不变量）；SWR-ROUTE-08 真网软锚 skip 面为环境事实（不可达 skip 非行为缺口） | covered |

#### D. 代码大纲（3）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-D1 | tags.scm 大纲树：depth/kind、引用过滤与 depth 重算、点击跳转、滚动跟随 | outline.ts；queries.ts；core-parse.ts；code-outline-panel-switch.md | OUT-01/02/06/12 | covered |
| C-D2 | 切换器显隐矩阵、右栏默认落位/touched 跨文件保持、在飞 outline 跨 tab 失效 | AppShell.svelte；code-outline-panel-switch.md | OUT-03/08/10 | covered |
| C-D3 | 无 outline 情形（窗口/hljs/无 tags 语言）、2000 行截断+全部展开、≈2MB 性能、深嵌套缩进钳制 | renderCodeWindowed.ts；outline.ts | OUT-04/05/07/09/11 | covered |

#### E. 文件内搜索（6）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-E1 | `/` 打开、计数 n/N、Enter/Shift+Enter 循环、Esc 关闭还原与焦点回落、重开复位 | SearchPanel.svelte；search.ts；in-file-search.md | t-fsearch FSEARCH-01；m3-search 4 例 | covered |
| C-E2 | 大小写敏感开关即时重搜，导航作用于新集合 | search.ts；renderCode | t-fsearch FSEARCH-03；b-in-file-search BUG-23 | covered |
| C-E3 | code/markdown 渲染/HTML/PDF 各视图命中表现、视图切换计数刷新 | search.ts；html.ts | t-fsearch FSEARCH-04/06；FSEARCH-05/07；m4 pdf（JSONL/CSV/hex 搜索未锚） | covered |
| C-E4 | >2MB lazy chunk 稀疏命中滚动定位与虚拟滚动一致 | renderCodeWindowed.ts search/gotoMatch；codeIndexStream.ts | FSEARCH-02；IO-04 | covered |
| C-E5 | 远端窗口/后台全文扫描：进度条、Esc 取消、换 query 属主接管、补块失败续扫、同键短路、重拉停机闩、渐进入窗 | renderCodeWindowed.ts；codeWindowedScan；code-scan-resilience.md | SCAN-01~11；IO-09/10 | covered |
| C-E6 | 全局搜索命中深行 revealLine 驱动续读后行渲染+行级高亮 | renderCodeWindowed.ts revealLine；renderCode.ts jumpToLine | SCAN-09；b-compute-global-search-server 751:1 | covered |

#### F. 全局搜索与排除（10）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-F1 | 纯前端本地扫描：按文件分组、>2MB/二进制过滤、零 `/api/` 请求、进度 | compute/search.ts grepStoreLocal；globalSearch.ts；GlobalSearchPanel；compute-global-search.md | CMP-10 | covered |
| C-F2 | 上限 2000 文件/200MB/1000 命中、truncated 终帧、纯前端服务器模式引导、远程不引导 | compute/search.ts；globalSearch.ts；compute-global-search.md BUG-11 | CMP-11；b-compute-global-search-server >1000；BUG-57（200MB 字节上限无 e2e） | covered |
| C-F3 | 远程 `/api/search` NDJSON：rg 主路径、rg 缺失 grep 降级、双缺 501 前端 auto 回退本地 | search.rs；globalSearch.ts remoteGrep | m6；501 降级/取消；WSX-03/04 | covered |
| C-F4 | 大小写/正则开关、非法正则错误码译文（zh/en） | compute/search.ts；codedErrors.ts；compute-global-search.md | Aa/`.*`；CMP-13；I18N-20 | covered |
| C-F5 | glob 过滤（`rg -g`） | search.rs rg_args；compute/search.ts | CMP-07（basename）/CMP-19（路径 globstar/锚定/双星/含·排除共存黑盒）；本地同语义：C-F5 本地 glob 落地（compileGlob）+ vviewer-core grep.test 对拍单测 + server 真进程回归 glob_path_form_matches_root_relative（含 C-F5 批修复：rg 单目录 current_dir 相对候选——绝对目标下路径 glob 恒空的产品缺陷）；无 UI 入口维持 BUG-21 P2 注记 | covered |
| C-F6 | 多源/multiroot：跨根默认、root 限定、帧 root 归属与 basePath 换算、混合本地+远程补扫 | globalSearch.ts；search.rs root；compute-global-search.md；multiroot-file-channel.md | WSX-01/02；MRF-07/08；CMP-17（同名路径不并组 + 各归各源打开）；CMP-18（混合本地 + 同根双源：单请求无 path + 本地补扫、basePath 剥前缀归属与各归各源打开） | covered |
| C-F7 | 挂载根（s3/dav/mount root）降级提示：不进远端请求、本地补扫、`search.mountDegradedHint` 横幅 | globalSearch.ts；mounts-direct-stores.md | CMP-16（2026-12-22 D6：s3 直连挂载根 + Ctrl+Shift+F → 横幅 zh/en 目录值逐字节 count(1)、零 `/api/` 请求、本地补扫两分组、ListObjects ≥2 + 对象 GET 在场正对照防空）；globalSearch.test.ts 单测保留 | covered |
| C-F8 | 命中点击打开并定位到行+高亮、分组与 `<mark>` 预览 | GlobalSearchPanel；renderCode.ts jumpToLine | 751:1；SCAN-09；m6 | covered |
| C-F9 | 搜索取消/连续重发不失败堆积、无 rg 进程残留 | search.rs pump kill_on_drop；GlobalSearchPanel | 取消/连续重发用例 | covered |
| C-F10 | 排除规则 `excludedPatterns` 对树/QuickOpen/全局搜索的一致语义与持久化 | excludeMatch.ts；TreeNodeRow/quickOpen/globalSearch.ts（本地谓词 + 远端 `exclude` 字段下发 + 旧服务端客户端事后过滤） | SHELL-09/2；QO-03；CMP-14（2026-12-22 D5：设置排除 `node_modules`/`*.log` → 树整棵子树隐藏 / QuickOpen 只剩正例 / 本地与远程搜索无命中 + reload 持久 + 逐条删除恢复）；CMP-15（e2e-server：请求体 `exclude` 形态捕获 + 无排除基线不带字段）；excludeMatch/grep.test 单测 | covered |

#### G. 计算策略/服务端卸载（8）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-G1 | health capabilities/`computeLanguages` 宣告与能力门（无 --compute 恒本地） | health.rs；queries.rs；router.ts；render-engine-degrade.md | CMP-01/2；m6；ENG-CP-01 | covered |
| C-G2 | 四道短路门：策略 local / 能力 / 宣告集合 / 来源无 path；别名命中 | router.ts decideComputeRoute；highlightClient；globalSearch | ENG-PC-01、ENG-AD-01、ENG-SP-01、ENG-AL-01；m6 local | covered |
| C-G3 | 远程高亮 POST `/api/compute/highlight`、紧凑 intervals 解码、执行位置标注 | computeResult.ts；highlightClient.ts；routes/compute.rs；highlight.rs | HL-10/3；m6；CMP-03/2 | covered |
| C-G4 | 远程 >2MB 懒 chunk：文件通道 206 + compute body range/baseLine 对齐 | highlightClient.ts；highlight.rs；compute-global-search BUG-10 | ENG-RM-02；3MB remote/auto 双护栏 | covered |
| C-G5 | 远程失败两态：auto 回退本地/hljs+注记；显式 remote 错误卡不静默降级 | router.ts；computeResult.ts；renderCode.ts；render-engine-degrade.md | ENG-RM-01、ENG-RF-01/02；brainfuck/php；BUG-56 | covered |
| C-G6 | 服务端高亮会话缓存 (path,mtime,size,lang,range) + cacheId 命中极小帧 | highlight.rs CACHE/cacheId | CMP-02/2（浏览器重开 cacheId 交互仅此一例） | covered |
| C-G7 | 服务端限制：10s 超时、20MB 全文上限、range lineCount ≤5000、text+range 400、5MB markdown 413、超长单行 | highlight.rs；routes/compute.rs | CMP-20（text 413 / lineCount 5001·0 400 / text+range 400 / 5000 上限值正控 / chunk 读块 413 / >20MB 文件 range 小窗 200 / markdown 5MB 413）；BUG-36（超长单行 200 且低于 10s 预算）；504 端到端残余见 §4.3（BUG-36 修复后无已知确定性 >10s 构造面，504 路径由单元测试 parse_timeout_returns_504_with_injected_deadline 注入 deadline 承载） | covered |
| C-G8 | 服务端 markdown/diagram 路由与 remote/local 对拍 | markdown.rs；diagrams.rs；compute-global-search.md | 围栏 md/html；CMP-05；b-compute-diagrams | covered |

#### H. JSONL（5）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-H1 | 行卡片解析/pretty、折叠 40 行/展开上限 400、超长行 >1MB 徽标+64K 预览、高亮字符上限 | jsonl/{parse,index}.ts；jsonl-degrade-chain.md | CJL-D1/D2；JVL-01；OWM-02/06 | covered |
| C-H2 | 256KB 块窗口索引、行数渐进、回看零 IO、并行预取、视口外卡片回收 | indexStream.ts；window.ts；index.ts | JVL-04/05/06/08；IO-05；DEG-04 | covered |
| C-H3 | 失败重拉停机闩/用户重试、SSE changed 增量重渲染 | jsonl/index.ts；io-degrade-matrix.md | JVL-07；DEG-07 | covered |
| C-H4 | 小文件委派 code、size 未知转全量、非 UTF-8 流内嗅探降级 gb18030、语料批量接管 | jsonl/index.ts；blockStream.ts；jsonl-degrade-chain BUG-105 | JVL-03；DEG-06；CJL-*（畸形行/空行/嵌套折叠未单锚） | covered |
| C-H5 | >512MB 构造即知零读停机 + 上限提示条 | blockStream.ts；jsonl/index.ts | JVL-02；IO-11 | covered |

#### I. IO/流式/降级（6）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-I1 | 读策略：head 8KB 探测、FULL_LIMIT 1MB 全量/窗口分流、redetectWithFull | dispatcher.ts；blockStream.ts；io-degrade-matrix.md | DEG-05/06；IO-08 | covered |
| C-I2 | 按需块读：hex/code/jsonl/搜索扫描精确 Range 区间、首屏 ≤1MB、滚动续读到 EOF | blockStream.ts；codeIndexStream.ts；renderCodeWindowed.ts；io-degrade-matrix.md | IO-01/02/04/05/06/07/09 | covered |
| C-I3 | 降级矩阵：!rangeCapable 全量、Range-less 200-only、探针 206 块 200 超长切全量、size 未知流式/全量回退 | blockStream.ts；dispatcher.ts；io-degrade-matrix.md | DEG-01~04、DEG-09 | covered |
| C-I4 | 流内 UTF-8 嗅探判非→停喂+全量补拉+重渲 | blockStream.ts；dispatcher.ts；io-degrade-matrix.md | DEG-06；JVL-03 | covered |
| C-I5 | 取消/滚动交错不悬挂、停机闩、>512MB 零读 | blockStream.ts；renderCodeWindowed.ts；io-degrade-matrix.md | IO-10/11；SCAN-03/10；JVL-07 | covered |
| C-I6 | 服务端 Range 契约：206/416/后缀/多区间/If-Range/root×Range | range.rs；routes/file.rs；server-file-service.md | SRV-08；MRF-05；BUG-47 | covered |

#### J. SSE（4）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-J1 | 一次性 ticket SSE 握手、心跳 15s、changed 帧、root 过滤、帧风暴聚合 | events.rs；watch/hub.rs；sse-size-backfill.md | changed 帧、SRV-13；t-srv；WSX-06；MRF-08（断开重连/心跳缺帧未锚） | covered |
| C-J2 | SSE changed 增量重渲染免全量（hex/jsonl/code） | dispatcher.ts；renderCodeWindowed.ts；jsonl/index.ts | IO-03；DEG-07/08 | covered |
| C-J3 | >1MB 面 size 回填：父目录 tree、分组合并、失败回退、缩小不发提示、手动刷新同通道 | refreshPaths；AppShell.svelte；sse-size-backfill.md | IO-03a；STR-NEST-01、STR-BACKFILL-01~03、STR-SHRINK-01、STR-CHANNEL-01、STR-AUTO-01、STR-WATCH-01 | covered |
| C-J4 | watcher 故障降级→自愈 recovered、auto/manual 刷新切换 | watch/{health,hub,recovery}.rs；sse-size-backfill.md | SRV-06/2、SRV-07/2；BUG-05/SRV-07、BUG-08/SHELL-14；STR-AUTO-01；STR-WATCH-01 | covered |

#### K. 编码与语言探测（5）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-K1 | BOM（UTF-8/16LE/16BE/32LE/32BE）+ 严格 UTF-8 否则 gb18030 | encoding.ts；server detect.rs | ENC-01..05（UTF-16BE / UTF-32BE / UTF-8 BOM+中文+搜索）；BUG-04（gb18030 / UTF-16LE）；SHELL-12/utf8bom；HL-06/07；DEG-06 | covered |
| C-K2 | chardet 精判（gb18030 样本翻 shift_jis 等，置信度≥90 + 白名单） | encodingRefine.ts | ENC-01；ENC-07（cp1252/euc-kr/big5 白名单语言产品路径精判翻转 + 解码无乱码；同组字节真探针单测承载校准回归） | covered |
| C-K3 | decodeText 多解码器无 U+FFFD 扩散、BOM 消费 | decodeText.ts；code/strategy.ts DECODERS | BUG-04；DEG-06；ENC-01..05 | covered |
| C-K4 | 扩展名/文件名映射、shebang、NUL/文本性判定、magic 签名、hljs 自动探测；`.pl` 误识回归 | detect/{extension,magic,index}.ts；langdetect.ts；strategy.ts | BUG-07；BUG-65；SIG-01~04；HLD/HLD-D（别名/扩展名全表对拍 partial） | covered |
| C-K5 | 服务端 `X-VV-Lang`/`X-VV-Encoding` 与前端检测一致、跨源 expose 头 | server detect.rs；routes/file.rs；render-engine-degrade.md | HL-05/06/07；X-VV 检测头；SRV-05/2 | covered |

#### L. overrides 与设置（3）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-L1 | overrideLang：MetaPanel 设/清、手动徽标、状态栏入口、快照恢复、duplicate 继承、右键 tab 作用目标 | openFlow setHighlightLang；MetaPanel；ViewerPane；override-lang.md | LANG-01~06；ENG-MP-01 | covered |
| C-L2 | overrideRenderer/open-with 更多渲染器/错误卡 open-as/会话恢复 | openWith.ts；openFlow；error-card-open-as.md | OWM-01~07；OWX；b-ext-bindings | covered |
| C-L3 | excludedPatterns 设置/树/QuickOpen 排除与跨刷新持久 | FileTree；TreeNodeRow；quickOpen；settingsDraft | SHELL-09/2；QO-03；b-app-shell-sources；SC 2000 项 | covered |

#### M. 主题/字体交叉（2）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| C-M1 | 主题亮暗/系统跟随、代码主题槽位、markdown 围栏与 .rs 同色、切主题类名稳定/零重解析 | theme.ts；vscode/theme.ts；theme-system.md | THEME-02~07；m7；COMBO-01（真实主题×真实字体×tree-sitter×字号 18） | covered |
| C-M2 | 预设网络字体多源（jsdelivr/unpkg/npmmirror）一键添加、失败可见/恢复、IDB 存储、配额/脏值 | fontPresets.ts；fontsStore.ts；fonts-preset-sources.md | FNT-01~11；FNT-12~20；b-fonts；FNT-21..26（真实网络字体生效三证/预设/上传/来源健康） | covered |

### 2.3 簇 3：Markdown / 外链 / 灯箱与导出 / 图表 / PDF（`M-`，45 FP）

来源：`surveys/markdown-diagram-export.md`（A Markdown 文档渲染与语法扩展 14、B 外链/相对链接/安全与双引擎 8、C 灯箱与 Markdown 导出 9、D 图表 9、E PDF 查看与范围传输 5）。

#### A. Markdown 文档渲染与语法扩展（14）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| M-A1 | GFM 表格、任务列表 disabled、删除线、引用/基础围栏 | engine.ts；markdown-html-docs §2 | t-md MD-01/01-2；m3 全要素；MC-30；m6 comrak | covered |
| M-A2 | YAML front matter 剥离与非法 YAML 原文回退 | frontMatter.ts；MD-06 | MD-06；MC-29 | covered |
| M-A3 | Callout 已知类型/未知类型兜底与标题回退 | enrich convertCallouts；MD-02 | MD-02；SY-02；b-md-syntax；MC-30 | covered |
| M-A4 | Callout 折叠 `+`/`-`、保守后缀解析、标题内 wikilink 不触折叠 | enrich.ts；SY-01..04 | b-md-syntax；SY-01/03/04 | covered |
| M-A5 | KaTeX 行内/块级、`\(\)`/`\[\]`、mhchem、非法公式、金额 `$`、CRLF、katex CSS 排印 | pipeline.ts；MD-03；SY-07/08/11 | MD-03；b-md-syntax；SY-07/08/11；MC-29/30；multisource katex | covered |
| M-A6 | 扩展语法 `==mark==`/`++ins++`/描述列表/行内脚注/定义脚注编组 | engine.ts 插件；SY-06 | b-md-syntax；SY-06；MC-31/32 | covered |
| M-A7 | Wikilink：锚跳、嵌入图、跨文件升级/降级、代码与链接上下文豁免 | convertWikilinks；relativeLinks；SY-05 | b-md-syntax；SY-04/05；MC-32；MDL-04 | covered |
| M-A8 | HTML 文档渲染：sandbox 无 allow-scripts、净化、五类外域加载向量、源码/渲染双视图 | sanitize.ts；MD-10/11/12；BUG-17/40 | t-md MD-10/12/BUG-40；b-markdown-html-docs-bug-regressions；MD-11 server | covered |
| M-A9 | 标题 id：h1-h6 全覆盖、GFM slug、重名序列、作者 raw HTML id 撞名让位、hash 重映射 | markdownRenderer assignHeadingIds/remapHeadingHashLinks | MD-14/15/16/BUG-39；m6 | covered |
| M-A10 | TOC 提取/点击滚动/active 跟随、左右栏目录切换、目录与代码大纲互斥 | extractToc；MD-07 | MD-07；m3 TOC；TOC-01..11/mTOC；OUT-03 | covered |
| M-A11 | 代码围栏：tree-sitter 主路径→hljs→plain、语言别名/徽标即复制、单按钮复制 | pipeline runHighlight/copyCode；highlightDefault；MD-05/08；SY-09/10 | MD-05/08；b-md-syntax；SY-09/10；MC-28；grammar-layers；WTS-01/04；THEME-05 | covered |
| M-A12 | Markdown 渲染视图搜索（mark 包裹/Enter/还原）+ HTML 源码搜索 + 大小写开关 | createDomSearcher；in-file-search.md | m3-search；FSEARCH-05/07；BUG-18/23 | covered |
| M-A13 | `.mp4/.mp3` 链接/图片转内联 `video/audio`，原 `a` 不保留 | convertMediaElements；MD-13 | MD-13；LE-09；MDX-04/07 | covered |
| M-A14 | 真实语料批量稳定性、非 UTF-8/GBK、CRLF、大文档、异步图表/公式全终态 | markdown-html-docs §7-8 | MC-01..36；MS-01..13；SY-11 | covered |

#### B. 外链、相对链接、安全与双引擎（8）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| M-B1 | 外链图片三档 `manual/blocked/auto`、域名白名单优先、零外域请求、点击后恰一条请求 | sanitize.ts；markdown-external-media.md | MDX-01/02/03①②③；BUG-40；RRL-03（真实 PNG manual 占位→点击放行） | covered |
| M-B2 | manual 占位按扩展名分图片/视频/音频；点击放行 AV 走元素替换而非回填 `src` | enrich.ts；MDX-04 | MDX-04①/②；LE-09 | covered |
| M-B3 | `srcset` 整串迁移 vs 逐候选过滤；会话免确认图片回填/AV 替换；跨文件会话 | sanitize.ts；enrich loadedExternalSrcs；MDX-05..07 | MDX-05/06/07 | covered |
| M-B4 | 相对链接同目录/上级/hash/缺失提示/wikilink/跨 store 不接管 | markdownLinks.ts；relativeLinks.ts；MDL-01..05 | MDL-01..05 | covered |
| M-B5 | 相对图片解析：`./`/`../`、越界拒绝、blob URL、20MB 上限与缺失 404 降级 | markdownImages.ts | PAT-06（越界拒绝 + 正常对照）；PAT-10（缺失 404：src 字面量 + 不物化 blob + 破图 naturalWidth 0 + 不落错误卡）；PAT-11（>20MB：21MB File 页内构造 → src 字面量、blob 计数恰 1）；PAT-12（未知扩展名：空串 MIME blob 嗅探解码与已知扩展名对照同权） | covered |
| M-B6 | 外链 `<a>` 不接管/点击导航语义；HTML 与服务端模式下外域资源零请求 | relativeLinks.ts；sanitize.ts；MDL-03 | MDL-03（分类面）；**MDL-06（web 真实点击：无接管代币 + 无 target/rel 注入 + 同 tab 导航离场无弹窗，mock 域零出网）**；MD-11（web HTML/markdown 零外域请求）；服务端模式 MD-11（`b-markdown-html-docs-server.spec.ts` 两例零请求）；VSW-07（vscode 宿主面独立锚） | covered |
| M-B7 | 本地 markdown-it 与远程 comrak 双引擎路由/GFM/标题 id 一致性 | markdownRenderer.ts；t-md BUG-39 | m6；BUG-39；CMP-03；CMP-05（GFM 指纹）/CMP-05/2（dl + id/href 维度）；**CMP-21（扩展语法 mark/ins/自动链接 + 原始 HTML/data-* 属性/raw img 占位 + 媒体替换与外链占位的 remote/local 指纹一致；刻意排除分叉面清单生效）** | covered |
| M-B8 | Markdown >20MB `MARKUP_MAX_BYTES` 降级卡/源码视图/无导出句柄 | markdownRenderer.ts；export.test 单测 | MD-18（21MB md：降级卡 detail 含 20MB、纯文本源码可见、无 `.meta-export` 句柄、无 `.vv-markdown`） | covered |

#### C. 灯箱与 Markdown 导出（9）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| M-C1 | 灯箱开/关/Esc/遮罩/点击语义、环绕导航、缩放步进/归位/拖拽平移、滚轮 | lightbox.ts；MD-09；§6 | b-md-lightbox 4 例；m3；MD-09；LE-05/07；LZ-30（zen 内 Esc） | covered |
| M-C2 | 灯箱深面：同 src 身份定位、图表 svg/kroki img 入画廊、输入守卫、a11y 焦点/aria、媒体不入画廊、移动按钮链、单例清理 | lightbox.ts；collectGallery；§6 LE-01..09 | LE-01/02/03/04/06/08/09；m3 tab destroy | covered |
| M-C3 | 灯箱触屏双指捏合/单指接续、多渲染实例 owner 代币互不误删 | lightbox.ts | LE-13（2026-12-22 D9：双指 pinch 张合缩放、松手不误关）；LE-14（抬一指接续平移不跳变 + 灯箱双指手势不滚宿主）；LE-15（多渲染实例 owner——两 markdown 各开灯箱互不影响、切换无幽灵 overlay、复开视图态复位） | covered |
| M-C4 | 导出 HTML：文件名、自包含样式、图片 blob→data URI、静态 TOC、剥离交互壳、KaTeX 20 woff2、mermaid svg | export.ts；katexExportCss.ts；b-md-export | b-md-export；LE-10/12；MC-29；EXP-COMB-01（字体变量+字号+无交互壳） | covered |
| M-C5 | 导出 PDF/打印：`@page A4`、打印保护、隐藏 iframe srcdoc、print 不可用提示、页型 A3/letter/legal/dynamic | collectPrintHtml；markdownExport.ts；§6 | b-md-export PDF（`@page { size: A4 portrait; margin: 12mm; }` + `data-vv-page="a4"` + 分页保护 + print iframe srcdoc）；EXP-COMB-05（print 不可用降级通知）；EXP-COMB-02（PDF srcdoc 自包含同链）；**页型枚举登记 partial（理由与触发条件见 §4.3）** | partial |
| M-C6 | 导出亮/暗主题 WYSIWYG：`data-vv-mode`/`data-theme-mode`、主题变量注入、KaTeX 不丢 | MetaPanel.stampMode/currentStyleCss；LE-10 | LE-10 | covered |
| M-C7 | 媒体导出降级源地址链接；外链 manual 占位壳剔除；已放行外链图片导出策略 | demoteMediaToLinks/stripInteractiveShells；resolveExportImage；LE-09 | LE-09；b-md-export blocked placeholder（壳剥净 + 拦截标记归零）；**EXP-COMB-02（已放行外链图：HTML 与 PDF srcdoc 均保留原外链 URL 不内联不剥除，产品装配零 fetch 强拉——请求形态判据 fetch/xhr ≠ image 元素加载）** | covered |
| M-C8 | 导出组合：自定义字体变量、打印主题/字体、搜索高亮态、图表源码视图态、打印不可用降级 | MetaPanel（含 `vv-font` 注入）；getExportDocument | EXP-COMB-01（自定义字体变量+代码字号 16 写入 HTML 与 PDF srcdoc、`@page A4`、无交互壳）；**EXP-COMB-03（搜索高亮态：产物 mark.vv-search-hit + active 与实时 DOM 同态）**；**EXP-COMB-04（图表源码视图态：视图态剥源码面板 / 源码态保留且文本逐字一致）**；**EXP-COMB-05（打印不可用降级：printAvailable 探测点 → onUnavailable 通知不静默 + srcdoc 成品已装配）** | covered |
| M-C9 | 导出区句柄门控（非 markdown tab 清空，切回恢复）与大文档性能锚 | ViewerPane；MetaPanel；LE-11/12 | b-md-export；LE-11/12 | covered |

#### D. 图表（md 围栏、图表文件、引擎与服务端）（9）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| M-D1 | 30 类图表注册表、别名归一、`local/kroki/server/official/source` 模式裁决 | diagrams.ts；effectiveModeOf；diagram-server-kroki.md；diagram-file-renderers.md | b-md-diagrams；DM-04/05；MC-29；b-diagram-file-2 | covered |
| M-D2 | 本地引擎 mermaid/graphviz(viz-js)/nomnoml/math/svgbob(wasm) 真渲染、源码切换 | diagramEngines.ts；MD-04；CDN-03 | b-md-diagrams；MD-04；MC-29/31/32；CDN-03；DIA-LOCAL-01 | covered |
| M-D3 | 回退链 local→kroki→official→错误卡/源码；settings 白名单负注入；effectiveModeOf 降级 | pipeline.ts；DM-01/02/05/13；cdn-diagram-engines.md | DM-01/02/05/11/12/13、DSV-08..10；CDN-02；DIA-KROKI-02/C4-01 | covered |
| M-D4 | PlantUML/C4 官方服务器显式档、kroki 失败回落官方、自建 krokiHost 隐私不回落、官方→kroki 中间跳 | createPlantumlUrl；pipeline.ts；DSV §2 | DM-11/12；DSV-08/09/10；DIA-C4-01/official-retry；DIA-OFFICIAL-01 | covered |
| M-D5 | 服务端图表 `/api/compute/diagram`、`/api/kroki` 代发、能力协商 UI、未连接回落 local/client | pipeline.ts；viewer.ts；DSV §2 | DSV-01/02/05；DSV-03a/03b；b-compute-diagrams ①~④；DIA-SERVER-01 | covered |
| M-D6 | 图表主题联动、图/源码惰性高亮、多图性能与纯 web 本地路由 | applyTheme；wireDiagramToggle；DSV T7；DM-06/08/09/10 | DM-06/08/09/10；T7；SC 深测 | covered |
| M-D7 | CDN 直链 8 引擎（excalidraw/bpmn/vega/vegalite/wavedrom/bytefield/dbml/d2）、失败回退、custom host 注入 | cdnEngines.ts；CDN-01..05；DSV-04/06 | **CDN-05/<type> ×8（2026-12-23 残余收口批：8 型真网经 routeRealPrefix Node 下发实渲染——svg first() + 产物文本锚 + 终态后 route 台账含本型包名 token + 零 kroki；不可达 realReachable skip 如实注明）**；CDN-01/04、DSV-04/06 直连真网；CDN-02 回退链；DIA-CDN-01 abort 形态；custom host mock | covered |
| M-D8 | 图表文件 29 型/33 扩展名：打开即渲染、图/源码、kroki-only 单跳/双跳、10MiB 边界、source 档、大小门 | diagramFile.ts；diagram-file-renderers.md | DIA-FILE-01..05；b-diagram-file-2 35 test | covered |
| M-D9 | 图表 SVG 消毒、style 片段白名单、`allowRemote=false` 外联闸、文件域主题重画与在飞 token 守卫 | sanitize.ts；diagramFile.ts；pipeline.ts；DIAF §3.4；DIA-X-06/10 | DIA-SAN-01；DSV-01；**DIA-X-06（2026-12-23：view 守卫腿 e2e——迟到 error 落定于源码视图零 kroki 挂载 + 缓存探测腿 + 负向对照证判别力；token 腿微任务窗 UI 不可达，jsdom 手控 promise 门钉死）**；**DIA-X-10（文件域主题即时重画，T7 同构异面）**；allowRemote 闸产品路径不可达（装配零注入 additive 缝）——单测承载，登记见 §4.3 专行 | covered |

#### E. PDF 查看与范围传输（5）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| M-E1 | PDF 多页渲染、页码指示、auto/fit/manual 缩放、200% 重绘、懒渲染、错误卡与重试/降级 | pdf.ts；MEDIA-07/11 | MEDIA-07/11；m4 PDF canvas；错误卡；RRL-01 真实 PDF URL 源 | covered |
| M-E2 | Range transport：linearized 渐进、size 未知全量补拉、非 Range store 退化、S3 直连、取消、中段读失败 | createPdfRangeTransport；dispatcher.ts；pdf-range-transport.md | PDF-RANGE-01/02/03/05/06/07；PDFX-MEMO/M1；**夹具在场性已接入（2026-12-23）：本地门禁执行器缺夹具自动 `uv run` 生成 + CI e2e-prep-corpus 生成（同缓存键），01/03/05/07 在门禁/CI 实跑不再静默 skip（实跑 11 passed 含四面）——裸环境仍按 existsSync 守卫 skip（文案带再生命令）** | covered |
| M-E3 | 本地 1MB 阈值两侧读形态、>1MB 走 ≤64KB 窗段、≤1MB 整读、进度卡缺席/正向对照 | pdf.ts；localFiles.ts；PDF §3.1 | PDFX-LOCAL-01/02、CARD-01/02；PDF-RANGE-04/07 | covered |
| M-E4 | size 未知 memo 记忆/重试零重复下载、transfer 防毒化、worker 不可达/404/握手失败回落 | memoizedFullRead；PDF §3.2/3.4 | PDFX-MEMO-01..05；PDF-RANGE-06；PDF-RANGE-02 | covered |
| M-E5 | PDF 取消静默、mid-load 失败 worker 零泄漏/请求停止、文档已开后懒页静默、PDF 内搜索跨页跳转 | pdf.ts；pdfText.ts；FSEARCH-06；pdf-range-transport.md §5 | PDF-RANGE-05；PDFX-M1-01/02；**PDF-RANGE-08~10（2026-12-23：跨页精确计数——标题串 12 命中 Enter 步进逐页 wrap 闪现落点 + 页前缀行单页计数自夹具字节推导；大小写开关——同 query 12→0→12 仅 caseSensitive 透传链可致；缩放后重搜——200% 重绘后计数恒 12 + 命中页闪现在）** | covered |

### 2.4 簇 4：媒体 / Office / PDF / hex / 压缩包 / foreign（`B-`，46 FP）

来源：`surveys/media-office-pdf-hex-archive-foreign.md`（原数字号 1~46：A 图片/音视频 12、B PDF 5、C Office 6、D hex/结构树 8、E 压缩包 5、F foreign 桥接 6、G SUSP/WSX/扩展名边界 4）。

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| B-1 | 图片基础渲染与格式集合 png/jpeg/gif/webp/avif/bmp/ico/svg | render-media/src/image.ts | MEDIA-01（PNG）；t-media MEDIA-01；SIG-02（无扩展名 webp）；m4/m1 pixel.png；RRL-01（真实 PNG URL 源）；**MEDIA-14（八格式解码矩阵——png/jpeg/gif/webp/avif/bmp/ico/svg natural 尺寸逐一对照，全程序化/inline 夹具，2026-12-23 Task 16）** | covered |
| B-2 | 图片滚轮缩放 1.1×/0.9×、10/0.1 限位、双击复位 | image.ts attachZoom | MEDIA-01；t-media MEDIA-01 | covered |
| B-3 | 鼠标拖动平移、触屏单指拖动/双指捏合 | image.ts pointer events | UFB-08a/b/c | covered |
| B-4 | SVG 消毒（script/foreignObject/on*/javascript:/外链 href/src） | image.ts sanitizeSvg | MEDIA-02（script/onload/javascript:）；OWX-02/04；**MEDIA-15（foreignObject 整段移除、外链 href/xlink:href 剥除、内链 #local/#base 外科手术式保留，2026-12-23 Task 16）** | covered |
| B-5 | EXIF Orientation 方向显示 | image.ts；MEDIA-06 | MEDIA-06（Orientation=6）；**MEDIA-16（Orientation 1~8 全值矩阵：natural 翻转 + canvas 四角象限色像素级判向——镜像/180°/转置族内部可辨，2026-12-23 Task 16）** | covered |
| B-6 | 图片解码失败/超时/取消 Abort、错误卡 | image.ts observeImageDecode；media.decode-failed | t-media BUG-53；OWX-09；**MEDIA-17（10s 超时放行——img 照常挂载 + 迟到 error 渲染器内构兜底卡 2 钮）/MEDIA-18（切 tab abort 静默零卡 + 切回重派零污染；decode 观测缝确定性构造——blob 源黑盒不可达，PDFX-MEMO worker patch 同款先例，2026-12-23 Task 16）** | covered |
| B-7 | 音视频类型分派与 MIME 表（mov/mpeg/weba 等） | av.ts MIME/VIDEO_EXTS/streamProtocolOf | BND-02/03；SIG-01；**MEDIA-19（mov/webm/ogg → ArtPlayer 视频分支 + blob Content-Type 三值逐字节 + mov 真解码推进）/MEDIA-20（aac/opus → 原生 audio 音频分支 + MIME + readyState=4，2026-12-23 Task 16）** | covered |
| B-8 | mp4 ArtPlayer 挂载/readyState/播放推进/结束 | av.ts buildArtConfig | m4 artplayer；MEDIA-03；t-media MEDIA-03；I18N-16 | covered |
| B-9 | 音频原生 `<audio controls>` 播放/暂停 | av.ts | MEDIA-05（mp3/wav）；t-media BUG-52；**MEDIA-21（flac/aac/m4a/opus/oga/weba 六格式 controls + readyState=4 + duration>0 + blob Content-Type 六值，2026-12-23 Task 16）** | covered |
| B-10 | HLS(m3u8/ts) 直连、分片 URL 改写、flv/ts mpegts、缺失分片错误卡 | av.ts HLS/mpegts loader；BUG-01 | e2e-server MEDIA-04/BUG-01；e2e-server t-media MEDIA-04；I18N-16 | covered |
| B-11 | 媒体损坏错误卡（重试/降级/以 hex 打开/不阻塞其他 tab） | av.ts showMediaError；BUG-14/52/54 | MEDIA-11/BUG-14；t-media BUG-52/53/54；SUSP-09/10；OWX-01 | covered |
| B-12 | 媒体元数据（大小/编码/时长/分辨率/字幕/音轨） | image.ts/av.ts getMeta 扩展 width/height/duration（2026-12-22 D10，有限正数才暴露）；字幕/音轨不做（残余见 §4.3） | MEDIA-13（PNG 尺寸行、WAV/mp4 时长行、切 tab 清空、文本/二进制无行）；SRV-05（状态栏通用 size/encoding） | covered |
| B-13 | PDF 渲染、翻页页码、缩放、适宽、懒渲染/回收 | pdf.ts；MEDIA-07 | m4 PDF；MEDIA-07；UFB-02a/b/c；I18N-12 | covered |
| B-14 | PDF 文本搜索/大小写/跨页跳转/高亮 | pdf.ts；pdfText.ts | m4 PDF 搜索；FSEARCH-06；**PDF-RANGE-08~10（跨页精确计数与 Enter 步进跳转/大小写开关 12→0→12/缩放后重搜恒 12——Task 15 逐腿落齐，2026-12-23 Task 16 纯记账翻行，零新锚）** | covered |
| B-15 | Range transport 分流（>1MB 窗段/≤1MB data/size 未知 memo/非 range 回退） | pdf.ts；pdf-range-transport.md | b-pdf-range PDF-RANGE-00~07；b-pdf-range-2 PDFX-LOCAL/MEMO/CARD/FIX | covered |
| B-16 | pdf worker 失败回落/握手失败/零泄漏/读失败卡/取消 | pdf.ts；PDFX 文档 | PDFX-MEMO-03/04/05、M1-01/02；PDF-RANGE-05/06；MEDIA-11 | covered |
| B-17 | PDF 通过 URL/真实公网文件打开、密码/加密 PDF | openFlow openUrl；pdf.ts | RRL-01（真实 W3C dummy.pdf 经 URL 源打开：`.vv-pdf` canvas 就位、零错误卡、hits 命中）；**PDF-RANGE-11（加密 PDF：inline 口令保护夹具 → `doc.pdf-encrypted` 有码错误卡——本批产品修复 pdfjs PasswordException 裸英文上卡 + 零未捕获异常；口令输入非目标登记 §4.3 专行，2026-12-23 Task 16）** | covered |
| B-18 | docx 简化视图（mammoth）正文/清理/错误码 | docx.ts；ooxml.ts；MEDIA-08/12 | t-media MEDIA-08；m4 office；MEDIA-12；I18N-13（docx 外链图片策略无锚） | covered |
| B-19 | xlsx 多 sheet、200 行截断、空表 | xlsx.ts | t-media MEDIA-09（多 sheet 页签 + 250 行截断）；m4 office；I18N-13；**MEDIA-22（220 列截断 + 第 205 列 GL 标记出界、空 sheet 提示、旧版 xls BIFF8 / xlsm 同通道逐格对照——SheetJS 运行时生成夹具，2026-12-23 Task 16）** | covered |
| B-20 | pptx 文本提纲、页码、空页、无 slide 错误码 | pptx.ts；doc.pptx-invalid | t-media MEDIA-10；m4 office；UFB-03b；I18N-13（空页文案未锚） | covered |
| B-21 | docx/xlsx/pptx 默认 foreign 版式还原 + 打开方式切换 | foreignRenderers.ts word/presentation/spreadsheet | UFB-03a/05/05b/06；FO-05（rtf 往返） | covered |
| B-22 | 损坏/畸形 OOXML 错误卡（docx/xlsx/pptx） | ooxml.ts；errors.ts | MEDIA-12（docx 非 ZIP 有码卡）；UFB-03b；**MEDIA-23（docx ZIP 签名过预检后损坏——不落签名码面走解析库错误 / xlsx·pptx 非 ZIP 三件 generic 卡 + 重试恒首 + 错误只作用于各自 tab，2026-12-23 Task 16）** | covered |
| B-23 | Office 文件经 URL 引入打开、CORS、状态栏 | openUrl + urlStore | RRL-02（真实 DOCX/XLSX/PPTX/ZIP 经 URL 源：`.vv-docx`/`.vv-xlsx`/`.vv-pptx`/`.vv-archive` 各就位、零错误卡、hits 命中） | covered |
| B-24 | hex 三列 dump、固定行高、虚拟滚动、大文件末偏移 | hex.ts；BIN-01/02/BUG-55 | t-bin BIN-01/02/BUG-55；m4 hex；BIN-04 | covered |
| B-25 | hex 流式 Range 首屏/续读/SSE 增量/搜索窗口 | hexSource.ts；io-degrade-matrix.md | IO-01/02/03/03a/04；DEG-09 | covered |
| B-26 | 结构树 magic 解析 PNG/ELF/JPEG/GIF/PDF/ZIP/GZIP/PE/Mach-O/Java class、EOCD 尾窗 | struct.ts；STRUCT_TAIL_BYTES | t-bin BIN-03（PNG）；BIN-04（ELF）；**BIN-12（其余 magic 七格式逐字段）+ BIN-13（EOCD 尾窗：>8KB 归档 EOCD 在 head 外仍出节点，2026-12-23 Task 17）**；截断后缀残余 §4.3 | covered |
| B-27 | 跳转 0x 偏移/flash/clamp；hex/文本搜索/大小写/截断/两档高亮 | hex.ts parseGoto/parseSearchInput/searchScan | t-hex-enhance HEX-GOTO-01、SEARCH-01/02/03、PERF-01（搜索取消中途无锚） | covered |
| B-28 | 检查器值表/字节序翻转/点击与键盘字节映射 | inspector.ts；hex.ts | HEX-INSP-01/02；FNT-04 | covered |
| B-29 | 字号/行高联动 lineMetrics（codeSize 改变重渲） | hex.ts；字体系统 | FNT-04（20→36px、跳转常数同步）；FNT-26 | covered |
| B-30 | hex 错误/worker 失败/i18n/取消 | hex.ts；client.ts | I18N-11；**BIN-14（窗口搜索中途取消「已取消」+ 忙碌复位 + 后续搜索可用）+ BIN-15（供数失败「搜索数据读取失败」收口，2026-12-23 Task 17）**；worker URL 缺失/ErrorResponse 两腿残余 §4.3（缝契约/收口单测钉死，e2e 无构造面） | covered |
| B-31 | 只读属性（无字节编辑） | hex.ts 无写回 | — | excluded |
| B-32 | zip/tar 条目树、条目点击开 tab、嵌套深度 3 拒绝 | archive.ts；zipStore.ts；BIN-05/06/07/09 | m4 zip/tar；t-bin BIN-05；BND-10；RRL-02（真实 ZIP 条目树） | covered |
| B-33 | 加密混合 zip：完整树、逐条锁标、加密条目报错、明文可读 | zipStore.ts BUG-12；BIN-08 | BIN-08/BUG-12；e2e-server t-bin BIN-08/6；I18N-19 | covered |
| B-34 | 改名 zip magic 预检（树/URL 入口、非 Content-Type、不循环） | BUG-13；BIN-10 | BIN-10；e2e-server BIN-10；t-bin BIN-10/2 | covered |
| B-35 | 绑定清单 26 扩展名、剔除项 zst/zipx、无扩展名 gz/7z 签名 | ARCHIVE_BINDINGS；BIN-10/文档 | BND-04/05/06；SIG-03/04 | covered |
| B-36 | 健壮性：路径穿越 `..` 规范化、损坏/截断 zip（EOCD 缺失）、zip64、200MB 上限、rar/7z/cab/cpio 真渲染 | zipStore.ts；normalizeArchiveEntryPath | PAT-07（路径穿越规范化）；BIN-11（截断 zip + 伪 zip 错误卡）；**BIN-16（zip64 真渲染）/ BIN-17（加密 zip64 哨兵错误卡）/ BIN-18（200MB 上限 zip-n·archive-n 双分支）/ BIN-19（7z·cpio 真渲染，2026-12-23 Task 17）**；rar/cab 真渲染不可自动化（无本地生成器 + wasm 静默拒读，登记 §4.3——BND-04 绑定路由面 + BIN-11 同构 libarchive 错误面已锚） | covered |
| B-37 | 20 组扩展名桥接渲染（email/epub/ofd/chm/word/presentation/spreadsheet/iwork/hangul/wordperfect/data/design/image/geo/typst/dicom/signature/eda/drawing/midi） | foreignRenderers.ts；file-viewer-foreign-bridge.md | FO-01~10；FO2-01~18；UFB-03a/05/05b；BND-07（资产基座层选）；**FO2-15（heic/heif 分派面）/ FO2-16（pgp/gpg armor 字面真解析 + jws 结构检查）/ FO2-17（ppt/pot legacy 分流面）/ FO2-18（design psb/eps/ai 分派面，2026-12-23 Task 17）**；真渲染级残余 §4.3 | covered |
| B-38 | 嵌套附件回流、深度 3、下载兜底原名、渲染失败卡、png/docx 回流 | bridge.ts；foreignRenderers.ts | FOM-NEST-01~05 | covered |
| B-39 | foreign × 远端 R1 非流式全量物化、确认门、归档条目派发 foreign | bridge.ts streaming:false | FOM-REMOTE-01、FOM-CONFIRM-01、FOM-ZIP-01（R2 S3/WebDAV 缺口） | covered |
| B-40 | CDN 资产三层链/worker blob 引导桥/失败错误卡/自定义档回落 | foreignAssets.ts；foreignWorkerBridge.ts；cdnProfiles.ts | FOM-CDN-01；CDNP-04；CDPX-09/17；**CDPX-20（custom 域真资产端到端：镜像域回源 pptx 幻灯片面）+ CDPX-21（全阻断双向：零资产组照常 + 资产组引导失败错误卡，2026-12-23 Task 17）**；SWR 相关；BND-07；67c71799 | covered |
| B-41 | foreign 缩放、open-as 往返、销毁/取消、SSE 重渲染、512MB 防线、检索禁用态、mount 串行 | foreignZoom.ts；foreignRenderers.ts | FO-05/09；FO2-02；**FO-10（mount 串行交叉窗）+ FOM-LIFE-01（销毁/切回复渲染）+ FOM-LIFE-02（SSE 重渲染 BEFORE→AFTER）+ FOM-LIFE-03（512MB 默认门：600MB 声明出门泵零请求）+ FOM-LIFE-04（检索降级「此视图不支持搜索」，2026-12-23 Task 17）**；signal 中途 abort 腿 §4.3 | covered |
| B-42 | 语料一致性（FIXTURES ⊆ manifest） | b-foreign-office FO-00/FO2-00 | **FO-00/FO2-00 强断言三面：manifest 源 files 非空（双空恒真封死）+ FIXTURES ⊆ manifest.files + manifest 每条目在盘（2026-12-23 Task 17）** | covered |
| B-43 | 10 条存疑定档探针（含损坏 mp4 open-as hex、远端 buffer 零 Range） | susp-verification.md | SUSP-01~07、SUSP-09/10 | covered |
| B-44 | WSX 多根来源、服务端 root 通道、快照恢复、远端源错误语义 | workspace-enrichment.md；WSX | e2e-server WSX-01~06；WSX-07~15；WS-OC；MRF-01~08 | covered |
| B-45 | 扩展名绑定/默认渲染器/未注册扩展名兜底/编码探测 | viewer.ts；detect/ | BND-01~10；OPEN-01~03；ENC-01~05 | covered |
| B-46 | Markdown 外链媒体（图片/视频/音频三档、srcset、会话免确认） | markdown-external-media.md；enrich.ts | MDX-01~03、MDL-01~05；MDX-04~07；RRL-03（真实 PNG manual→点击） | covered |

### 2.5 簇 5：PWA / SW / 移动布局 / 触屏 / 性能 / SSE 自动刷新（`P-`，54 FP）

来源：`surveys/pwa-sw-mobile-layout-touch.md`（A PWA/SW 生命周期与安装 8、B 离线缓存/运行时路由/换版清理/配额 10、C 移动视口与抽屉 7、D 布局/zen/分栏 8、E 触屏档案 5、F 性能预算 5、G SSE 自动刷新 7、H 移动端触屏交互 4）。

#### A. PWA / Service Worker 生命周期与安装（8）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-A1 | SW 注册、activated、controller、precache >10 且含 `index.html` 单源 | +layout registerSW；vite.config；check-pwa-build；PWA-01 | m7 PWA；t-pwa PWA-01/2；fix-pwa BUG-15；check-pwa-build | covered |
| P-A2 | manifest（name/display/start_url/scope/4 图标含 maskable）与 `theme-color` meta | vite.config；app.html；check-pwa-build | PWA-10（运行期 manifest：display standalone / start_url·scope 非空 / icons ≥4 含 maskable / 逐图标 200 + PNG 魔数 / theme-color 亮暗双条）；SWR-TABLE-02 | covered |
| P-A3 | PWA 安装提示 / beforeinstallprompt / standalone 检测 | 源码零实现（全仓无 beforeinstallprompt/appinstalled） | — | excluded |
| P-A4 | SW autoUpdate 换版接管（skipWaiting/clientsClaim 自动 reload） | vite.config autoUpdate；+layout | t-pwa BUG-60；SWR-CLEAN-01（手动 reload 接管）；SWR-DATA-01（换版 + reload 后本地数据保持）；**SWR-AUTO-01（2026-12-23 残余收口 Task 18：`registration.update()` 触发换版检查 → 页面加载计数再增长证「未经测试导航的自行 reload」——vite-plugin-pwa autoUpdate 分支 `activated(isUpdate)` → `location.reload()` 与产物 sw.js 烘焙的 skipWaiting/clientsClaim 合链；首装守卫计数恰 1 + 新 REV 接管信号 + 落点健康会话 + 旧族清零）** | covered |
| P-A5 | 离线应用壳 reload / 重新导航 / 在线 reload 基线 | PWA-02；t-pwa；fix-pwa | BUG-15 离线 reload；t-pwa PWA-02/2、PWA-02/3 | covered |
| P-A6 | 离线深链/任意导航兜底 + `/api/*` 严格网络优先不入缓存 | vite.config navigateFallback + denylist；PWA-04 | PWA-11（离线 deep link `/deep/link/path?x=1` 仍出应用壳、无 #main-frame-error、全缓存无 `/api/*` 条目 + 正扫防空；修复 9d60182f/faef7430） | covered |
| P-A7 | 离线语法高亮全链（manifest precache + grammar/runtime CacheFirst + 离线 cold 文件） | t-pwa PWA-03/BUG-58/59；fix-pwa BUG-06；t-hl | t-pwa PWA-03、03/2、03/3、BUG-58、BUG-59；fix-pwa BUG-06；t-hl 离线用例 | covered |
| P-A8 | 离线树展开/文件打开的失败提示（BUG-24）与离线字体/主题组合 | PWA-04；pwa-mobile-performance §3 BUG-24；SUSP-07；TSE-01/07 | TSE-01/07 在线失败通道；SUSP-07；**PWA-13（2026-12-23 残余收口 Task 18：`context.setOffline(true)` 真离线——展开未加载目录 → 状态栏一次性提示「目录 other 加载失败」（tree.node.loadFailed）+ `.vv-tree-node-badge` 常驻留痕 + treeitem aria-expanded 回滚 false；离线打开文件 → 有码错误卡「无法预览此文件」；离线 reload → SW 兜底出壳 + IDB 字体 FontFace loaded + `style#vv-font` 16px + 导入主题注入 `style#vv-code-theme`——离线字体/主题组合面）** | covered |

#### B. 离线缓存 / 运行时路由 / 换版清理 / 配额（10）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-B1 | 9 条 runtimeCaching URL→缓存族唯一归属、CacheFirst、仅 200、GET、maxEntries+purgeOnQuotaError | vite.config；sw-runtime-cache.md §1.1 | SWR-ROUTE-01~04、07、13、16；SWR-TABLE-01 | covered |
| P-B2 | 路由注册顺序（grammar CDN 展开区先于 jsdelivr 通配；foreign 先于 engines） | sw-runtime-cache §1.2；vite.config | SWR-TABLE-03、SWR-MIRROR-01、SWR-ROUTE-11/12 | covered |
| P-B3 | 真网 CDN 路由归属（jsdelivr foreign/engines、unpkg grammars、css 字体切片排除） | SWR-ROUTE-05/06/08/09/10 | 同左（可达性探测失败即 skip，软锚） | covered |
| P-B4 | 同源/跨域 wasm 路由（worker-wasm、foreign 预留槽、svgbob、queries） | SWR-ROUTE-01/02/04/13 | 同左 | covered |
| P-B5 | LRU 过期配额（vv-runtime 共用 4 条，逐出非全清） | vite.config；SWR 文档 §2 SWR-EXP-01 | SWR-EXP-01；SWR-TABLE-01（仅 runtime 族实测逐出） | covered |
| P-B6 | 配额溢出运行期兜底 `purgeOnQuotaError` 与存储估算/清理真实性 | storageHealth.ts；StorageSection.svelte；SC-06/06-2/07/15/16/09；sw-runtime-cache §4.4 登记 | 设置中心存储分类清除、estimate mock、恢复出厂注销 SW；SWR-TABLE-01（配置面：逐路由 `purgeOnQuotaError=true` + maxEntries）；SWR-EXP-01（LRU 逐出运行期）；**QuotaExceeded 捕获路径本身维持 partial——2026-12-23 残余收口 Task 18 登记（SW 作用域内 `cache.put` 失败分支，e2e 无诚实注入缝；理由与触发条件见 §4.3 专行与 sw-runtime-cache.md §4.4）** | partial |
| P-B7 | 换版跨 REV 清理 `vv-*` 缓存（含 worker-wasm）+ current 清单双向不变量 | vite.config genSwCleanup；t-pwa BUG-60；SWR-CLEAN-01~03 | t-pwa BUG-60；SWR-CLEAN-01/02/03 | covered |
| P-B8 | 运行时旧名 `tree-sitter.wasm` 不再被认领（产物+路由表） | SWR 文档 WTS-03；vite.config | WTS-03（纯产物层） | covered |
| P-B9 | 换版 + 本地数据保持（设置/会话快照/workspace/IDB 字体主题在 autoUpdate reload 后不丢） | +layout autoUpdate；session；AppShell restore | SWR-DATA-01（设置 + IDB 字体 + FontFace 保持）；**SWR-DATA-02（2026-12-23 残余收口 Task 18：播种 kv `tabs`/kv `workspaces`/`themes`/`iconThemes` 四件换版——kv tabs 与 themes/iconThemes 逐字节保留、workspaces 经 restore 占位链重写后身份保留（w9/来源 storeId/tab 名路径）+ 占位 tab `big.bin` 在标签栏（会话跨换版恢复用户语义）；precache 单份轮询到落定态：缓存名恰 1 + index.html 恰 1 条 + 旧 REV 运行时族清零——接管窗内旧 REV SW 在途 fetch 双写 index.html 缓存键（其 manifest revision 即 BUILD_REVISION）属瞬态，落定后单份）** | covered |
| P-B10 | 预缓存 20MiB 预算与清单条目运行期可取回 | check-pwa-build；计划 SWR-TABLE-04 | PWA-12（运行期实扫 workbox-precache-*：条目 >10、零缺失、总量 ≤20MiB、index.html 恰 1、字节非空） | covered |

#### C. 移动视口与抽屉（7）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-C1 | 375×667 无横向溢出 + 深层 blockquote + 服务器表单折行 | PWA-05；BUG-62；app.css | b-pwa-mobile-performance PWA-05；t-pwa BUG-62 | covered |
| P-C2 | 左抽屉开合/滑入几何；≤900px 点树文件自动收起（BUG-61） | shellDrawers.ts；AppShell；drawer.ts | mobile.spec 抽屉；t-pwa BUG-61；t-shell SHELL-10；LZ-21 | covered |
| P-C3 | 双抽屉≤600 独立开合（左树/右 TOC·属性）与 ℹ 入口 | shellDrawers.ts；AppShell | t-shell SHELL-10/2；mobile.spec 右栏入口；UFB-07c；mTOC-01 | covered |
| P-C4 | 抽屉 + 设置/搜索/快速打开/融合菜单叠加组合；遮罩/Esc/点外关闭语义 | AppShell OVERLAY_SELECTOR；`.vv-drawer-backdrop`（semantic-components §2 登记，2026-12-22 D7） | LZ-31（375×667 双 project：设置中心/快速打开/全局搜索叠加——overlay 可见抽屉保持、遮罩垫底在场、Esc 只关浮层；融合菜单叠加窄视口不可达——锚拦截面触发钮被抽屉本体 z20 覆盖 + 点遮罩收抽屉后菜单可开）；LZ-32（点遮罩关抽屉 + 撤场可重复 + 无横向溢出）；LZ-33（Esc 链 overlay→抽屉→zen + 双抽屉同关 + zen 中遮罩撤场退出还原）；LZ-34（桌面宽视口全程无遮罩） | covered |
| P-C5 | 601–900px 平板段几何（左抽屉、右栏流内、折叠钮、调宽把手隐） | app.css；LZ-21；UFB-07a/b | LZ-21；UFB-07a/b；SHELL-10 | covered |
| P-C6 | 移动端真实树路径（开目录→抽屉→开文件→渲染，各渲染器） | mobile.spec；m1~m7 | mobile.spec；m1–m7 全经 drawer.ts 适配，双 project | covered |
| P-C7 | 手机状态栏/浮钮叠压让位、抽屉触控目标 ≥40px | app.css；AppShell；TP-04 | TP-04 浮钮包围盒；**TP-16（2026-12-23 残余收口 Task 18：mobile 375px `.vv-statusbar` padding-left/right 恰 40px（≤600px 档让位规则）+ chromium 1280px 基态恰 10px（双档对照证断点门控）+ `.vv-right-toggle` 包围盒 ≥40×40（`html[data-touch='on']` 升档的未锚兄弟钮））** | covered |

#### D. 布局 / zen / 分栏（8）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-D1 | 双栏折叠/展开、中缝拖拽、clamp、双击重置、持久化 | layout.ts；AppShell | LZ-01/02；LZ-08/09 | covered |
| P-D2 | 标签栏隐藏/边缘热区临时条/1.5s 收回/右键菜单 | layout.ts chromeVisible；AppShell | LZ-03/04/07；LZ-11；b-tabbar-menu | covered |
| P-D3 | zen 进出、正交字段、chrome 全覆盖、reload 落 zen | layout.ts；shell-zen-breakpoints.md | LZ-05/06；LZ-29；mLZ-01..04 | covered |
| P-D4 | Esc/返回键优先级状态机（overlay > zenSide > zen）与 overlay 矩阵 | layout.ts zenEscAction/zenPopAction；zenGuard | LZ-12/13/15；LZ-19；mLZ-02/05；LZ-30 | covered |
| P-D5 | zen 目录入口双浮钮（显隐门、同侧关/异侧切、断点分流） | AppShell；TOC-04/05/05-2 | TOC-04/05/05-2；LZ-22..28；mTOC-02/03 | covered |
| P-D6 | zen 退出统一副作用层（toast 收回、history 守卫消费、设置重置） | AppShell；D-5 修复 | LZ-16/17、SZB-D1、SZB-D2；mLZ-06 | covered |
| P-D7 | 左/右栏目录切换、零污染、空态归位、渲染失败归位 | shell-toc.md；AppShell leftViewEff/rightViewEff | TOC-01~11、TOC-06/07 | covered |
| P-D8 | zen + 全局搜索 / 文件内搜索 / 灯箱预览 / HTML 沙箱 / 导出 / 代码大纲组合 | OVERLAY_SELECTOR 等 | LZ-30（全局搜索/文件内搜索/灯箱三浮层逐层 Esc 只关浮层；导出面板为 MetaPanel in-flow 非浮层不纳入）；**LZ-35（2026-12-23 残余收口 Task 18，chromium——桌面右栏 in-flow 几何面：zen 中 `.vv-html-frame` 沙箱 iframe 照常渲染（非浮层 viewer 内容面）；代码大纲经 `.vv-zen-toc-right` 目录入口放行——`.vv-outline` 5 行在 zen 放行的右面板照常渲染、栏内切换器隐藏（锁目录视图）、Esc 只关侧、退出后 rightView 会话态零污染大纲回归；mobile 的 zen 目录入口走右抽屉通道由 LZ-23/mTOC-03 承载几何面，用例级取舍登记）** | covered |

#### E. 触屏档案（5）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-E1 | auto/touch/desktop 三态判定、`data-touch` 唯一写点、落盘、matchMedia 热更新 | touchProfile.ts/.svelte.ts；layout.ts；touch-profile.md | TP-01、TP-02、TP-03、TP-07 | covered |
| P-E2 | 触屏常显（源行删除、工作区操作簇/关闭钮、侧栏移除钮） | app.css；TP-05/06；SRC-08 | TP-05、TP-06；SRC-08；FTSRC | covered |
| P-E3 | 触控目标加大（菜单 8px、抽屉钮 ≥40、colhandle 24px、箭头 24px、节点徽标 24px） | app.css；TSE-12；TP-04/08/09 | TP-04、TP-08、TP-09；TSE-12 | covered |
| P-E4 | 触屏档案下真实拖拽调宽 / 触摸拖拽 tab 重排 / 长按菜单 | AppShell startDrag；TabBar pointer 状态机（2026-12-22 D9） | TP-11（把手 CDP touch 真拖宽 +400/-400 clamp、拖拽中不写盘、落盘 reload 恢复）；TP-12（tab 指针拖排四腿：原位拒/普通区受理/越入 pinned 拒/pinned 越区尾拒）；TP-13（长按菜单与拖拽互斥、松手不重排不关菜单）；TP-14（pointercancel pending/drag 两态清理）；TP-15（失连自愈——被拖 tab 卸载后状态机残态清理防楔死，评审 F3 钉腿）；溢出条受理门让位 SCRL-08 滚动语义（touch-profile.md §3.4） | covered |
| P-E5 | 触屏档案 × zen / 移动抽屉 / 双 project 组合 | touch-profile.md §3.3（TP 全程非 zen） | TP-10（chromium 强制 touch 档 × zen 全链）；**mLZ-07（2026-12-23 残余收口 Task 18，mobile project 天然 coarse 直证面：抽屉头部 `.vv-drawer-zen` 进 zen → data-touch 保持 + 双浮钮（drawer/right toggle）被 zen chrome 隐藏 → `.vv-zen-exit` 浮钮退出 → data-touch 仍 on + layout.zen=false 落盘 → reload 后 touch 档与 zen=false 双持久；前置探针守卫 coarse 为假 skip 备案）**；zen 期触屏拖拽/长按（P-E4）已由 TP-11~14 承载 | covered |

#### F. 性能预算（5）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-F1 | 1MB hex 首帧（桌面<200/移动<500ms）+ 3MB 文本（桌面<300/移动<800ms）；hex 虚拟滚动 | PWA-08；BUG-16；t-pwa | t-pwa PWA-08/2；b-pwa-mobile-performance PWA-08/BUG-16；fix-pwa BUG-16；HEX-PERF-01 | covered |
| P-F2 | 媒体打开到起播 <1s、移动全屏进出 | PWA-07/PWA-09；samples/m4/sample.mp4 | t-pwa PWA-09/2；b-pwa-mobile-performance PWA-07、PWA-09；mobile.spec；MEDIA-03 | covered |
| P-F3 | 触摸虚拟滚动 1:1 + 快滑惯性 | PWA-06；BUG-26 unconfirmed；§3 | b-pwa-mobile-performance PWA-06（1:1 硬门，惯性只记录）；t-pwa PWA-06/2 fixme；**2026-12-23 残余收口 Task 18 登记维持 partial——惯性续滚依赖合成器动量交接的三重时序（手势速度采样/帧调度/滚动接管时机），域内实测虚拟容器与原生容器对照逐轮漂移（0~1263px），单轮确定性断言必 flaky（理由与触发条件见 §4.3 专行与 pwa-mobile-performance.md §5.1）** | partial |
| P-F4 | 其它交互/渲染性能锚（设置面板、主题切换、大纲、大文件、jsonl 首屏） | SC-19、THEME-07、OUT-07、HL-11、OPEN-07 | 同左 | covered |
| P-F5 | 移动端 markdown/PDF/Office/图片首帧与内存预算；SW 预缓存运行期体积 | PWA-05/08 文档；check-pwa-build 20MiB | PWA-12（precache 运行期完整性与 ≤20MiB 预算、index.html 恰 1）；**PWA-14（2026-12-23 残余收口 Task 18，mobile：markdown 800KB/PDF/docx 三件套移动首帧 paint probe（同 PWA-08 口径，宽松量级上限 5000/8000/8000ms——打红挂死与异常退化，首轮实测 908/483/408ms）+ 堆预算保守绝对上限（`performance.memory.usedJSHeapSize` 峰值 <300MB，首轮实测 20MB；memory API 缺席读数 0 恒过并在用例注内声明不虚报）——图片首帧已由 MEDIA 域矩阵覆盖）** | covered |

#### G. SSE 自动刷新（7）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-G1 | 服务端连接 + `/api/events` SSE changed → `refreshPaths` → 重渲染/树重建 | serverConnect；tabsModel；sse-size-backfill §6.4 | m5 SSE；IO-03/03a；DEG-07/08；STR-* | covered |
| P-G2 | >1MB 面 size 回填（成功/失败/缺 size/缩小/父目录分组/恰一轮渲染） | tabsModel；sse-size-backfill §2、§3.1 | STR-BACKFILL-01/02/03、STR-SHRINK-01、STR-NEST-01、STR-AUTO-01 | covered |
| P-G3 | 手动刷新通道（TabBarMenu「刷新当前文件」）与 SSE 等价 | TabBarMenu；STR-CHANNEL-01 | STR-CHANNEL-01；STR-AUTO-01 | covered |
| P-G4 | `autoRefresh=false` 时 SSE changed 整条丢弃且手动刷新不受限 | serverConnect；openFlow；AutoRefreshSection；sse-size-backfill §5 | STR-AUTO-01（关闭期零业务读/零 tree/零重渲/无提示；手动刷新仍拉父目录+回填 3.0 MB+重渲+增长提示；重开后 SSE 恢复 4.0 MB） | covered |
| P-G5 | watch-error → 状态栏「自动刷新不可用」正向提示与重连复位；watchHealth 复位顺序 | serverConnect；watchHealth.test；ViewerPane | STR-WATCH-01（watch-error 帧 → 提示出现、旧 SSE 关闭且 1.2s 不自动重连；reload 会话恢复重连后提示消失 + 新 SSE 挂连）；MM-06 等负向 | covered |
| P-G6 | 路径过滤（不命中 tab 不刷新/不回填）、活动目录 tab 手动全店刷新、跨 1MB 边界、direct 挂载 S3/DAV watch | sse-size-backfill §5（残余两条已销账） | STR-FILTER-01（unrelated changed 防空门 + 零业务读/零回填 + 正对照 + 活动目录 tab 全店刷新）；STR-CROSS-01/02/03（2026-12-22 D8：900KB 失效后改写 1.5MB 经父目录回填新鲜 size + 增长提示恰一次、再变更仍回填、缩回 <1MB 全量读）；STR-DIRECT-01（direct S3 无 SSE、手动刷新可用、无未捕获错误——语义锚按产品现状登记） | covered |
| P-G7 | 树重建展开态复位耦合（changed 后 FileTree 重挂、根重列） | AppShell；STR §6.4(1) | **STR-TREE-01（2026-12-23 残余收口 Task 18：changed 后根列举防空门 + 用户展开态复位（treeitem aria-expanded 回 false、子行撤场，closest('li') 读法同 TSE-07）+ 打开 tab 不受扰 + 重展开 listChildren 重拉子行回归（复位≠树坏））** | covered |

#### H. 移动端触屏交互（4）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| P-H1 | 触摸滑动 markdown/代码正文与虚拟滚动 | mobile.spec；PWA-06 | mobile.spec 触摸滑动 md；PWA-06 | covered |
| P-H2 | 标签栏横向滚动（箭头/连滚/滚轮/拖拽带/触屏 swipe/激活滚入） | TabBar；tabbar-scroll | SCRL-01~08（SCRL-08 仅 mobile） | covered |
| P-H3 | 图片单指拖动/双指捏合、灯箱拖动、PDF 横向拖动、触屏 PDF 适宽 | UFB-02a/b、UFB-08a~d；b-md-lightbox | UFB-02a/b、08a~d；b-md-lightbox 单指平移（灯箱 pinch 归 P-H4） | covered |
| P-H4 | 触屏拖拽松手判定、灯箱 pinch 缩放、长按/双指手势与滚动嵌套 | lightbox.ts；markdown-html-docs.md §13 | LE-13（2026-12-22 D9：双指 pinch 张开 scale>2 / 合拢回落 / 两次松手 overlay 仍开）；LE-14（抬一指接续平移不跳变 + 灯箱双指手势不滚宿主 `.vv-viewer-scroll.scrollTop` 恒等）；灯箱长按登记非目标（产品无对应菜单——动作全量在控制件条+键盘集，域文档 §13 注） | covered |

### 2.6 簇 6：设置中心 / 主题 / 字体 / 图标与 OpenVSX / i18n / a11y / 反馈 / TabBar（`T-`，64 FP）

来源：`surveys/settings-theme-fonts-icons-i18n-a11y.md`（SC 设置中心 16、TH 主题 12、FN 字体 12、IC 图标与 OpenVSX 10、I18N 5、A11Y 3、UFB 2、TB 4）。

#### 设置中心（16）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| T-SC1 | 双入口（菜单「设置」/Ctrl+,）、dialog、十四组定稿序、data-gid 守恒、切组/关闭 | SettingsCenter.svelte；settings-groups.ts | SC-01；SC-20/21 | covered |
| T-SC2 | 草稿深拷贝、脏态、表单↔JSON 双视图、非法 JSON 阻断/文本不丢 | SettingsCenter.svelte | SC-02 | covered |
| T-SC3 | JSON 校验三分类（未知/类型/clamp）+ 四舍五入落值 + 行号栏 | settingsDraft.ts | SC-13；SC-32（iconThemes/cdn/layout/markdown/storage 五嵌套节点径违规逐条可见 + 归一化放行，2026-12-23 补） | covered |
| T-SC4 | 应用链 mergeDraftOnto + 外部直写共存（不复活） | SettingsCenter.svelte；settingsDraft.ts | SC-03/12；SC-12 | covered |
| T-SC5 | 放弃/脏态关闭三选、Esc 连按不绕过、✕/Esc 同通道 | SettingsCenter.svelte | SC-05/18；SC-33（外观+字体+布局三组各改一笔整体放弃，三组全回默认+落盘键缺省，BF#5 专例，2026-12-23 补） | covered |
| T-SC6 | 左导航 ↑↓ 切组、挂载焦点/关闭还原、导入弹层 Esc 分层 | SettingsCenter.svelte | SC-30（ArrowDown/ArrowUp 含首尾循环、视图随组切换、Esc 关闭后焦点回面板外 connected 元素） | covered |
| T-SC7 | 导入 merge/replace、字段级 diff、modes 增量、类型违规不部分应用 | SettingsCenter.svelte；settingsDraft.ts | SC-04；SC-11 | covered |
| T-SC8 | 高 schemaVersion 警告尽力合并、缺 settings 报错弹层、非法 JSON 导入 | settingsDraft.ts | SC-14；SC-34（不可解析 JSON `(JSON)` 径报错弹层 / 顶层非对象「必须是 JSON 对象」/ schemaVersion 非法字符串字面警告不阻断尽力合并，2026-12-23 补） | covered |
| T-SC9 | 导出文件名/形状（schemaVersion+exportedAt+settings）、导入重建草稿 | settingsDraft.ts | SC-17（复杂字段往返未断言） | covered |
| T-SC10 | 存储分类清除：设置/会话/句柄/主题/字体/运行时缓存/挂载禁用 | StorageSection.svelte；storageHealth.ts | SC-06/06-2/09；SC-15/16；b-save-as 阈值输入 | covered |
| T-SC11 | 存储第八分类「导入图标主题」清除 + 引用回落 | StorageSection.svelte（八分类 icon-themes） | SC-29（导入 json+woff 图标主题 → 存储行清除确认「回落「无」」→ IDB 空/槽位 none/树图标消失 caret 回归/字体 face 注销/重开面板读回 none） | covered |
| T-SC12 | 恢复出厂（全分类 + caches + SW + reload 默认） | StorageSection.svelte；storageHealth.ts | SC-09（2026-12-23 扩容：IDB 四 store 种子——themes/iconThemes/fonts 清空断言（种子前置防空恒真）+ mounts no-op 保留（Spec 5 前向兼容，factoryReset 不含该分类）） | covered |
| T-SC13 | 关于：health 摘要、estimate 用量/细分/刷新、persist 状态 | AboutSection.svelte | SC-07 | covered |
| T-SC14 | 关于：申请持久化按钮（grant/deny）、前后端版本不一致 warn、关于↔存储互链、许可/致谢外链 | AboutSection.svelte | SC-31（deny→persistDenied + grant→persistGranted 两分支；版本不一致 warn 逐字含前端 package version 与服务端 9.9.9-mismatch；关于→存储互链 data-gid=storage；许可/致谢外链 href/target/rel）；SC-07（persisted 状态） | covered |
| T-SC15 | 关于构建信息块 commit/tag/源码链（aria 逐字/target/rel）+ 无 git/无 tag 变体 | AboutSection.svelte；buildInfo.ts | SC-24/26；SC-22/23 | covered |
| T-SC16 | 其余组控件：代码视图换行、图表 host/via/mermaid/modes、默认渲染器、Markdown 外链档/白名单、布局、搜索排除、计算策略、CDN 档位、存储阈值 | 各 settings/*Section.svelte | UFB-01b/06；SC-10/11；DSV-03a/03b；b-markdown-links-media；SC-03；touch-profile；shell-zen-breakpoints；SHELL-09/13-1；CDNP/CDPX；b-save-as（autoRefresh 行为面仅键值级） | covered |

#### 主题系统（12）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| T-TH1 | themeMode 三态、菜单/设置双写、localStorage、刷新恢复 | theme.ts；session.ts；theme-system.md | THEME-01；SC-08；MEN-01 | covered |
| T-TH2 | system 跟随 prefers-color-scheme 双向、BUG-49 槽位不串 | theme.ts | THEME-02；BUG-49 | covered |
| T-TH3 | 首帧预置脚本（dark/light/system 无 FOUC） | app.html/theme.ts | BUG-51×3 | covered |
| T-TH4 | 214 主题全量可选、零重解析、滚动保持、落 DOM 耗时 | theme.ts | THEME-03/2、07/2；THEME-03、THEME-07 | covered |
| T-TH5 | 亮/暗代码主题双槽独立记忆、刷新恢复 | theme.ts | THEME-04；BUG-49 | covered |
| T-TH6 | markdown rust 围栏与独立 .rs 同主题同色、切主题联动 | theme.ts；pipeline | THEME-05 | covered |
| T-TH7 | hljs 兜底 9 个 `--hljs-*` 全量跟随 + 视口 span 计算色 | theme.ts | THEME-06；THEME-06/2 | covered |
| T-TH8 | VSCode 内置外观（Dark/Light Modern）tokenColors 接管、不匹配提醒、回 default | theme.ts | B-THEME-1、B-THEME-4 | covered |
| T-TH9 | 导入颜色主题 JSON/VSIX、应用、IDB+刷新恢复 | vsixImport；theme | B-THEME-2、B-THEME-3 | covered |
| T-TH10 | 主题导入校验/部分失败（type 非法译文、坏 JSON、vsix 无 themes、超 1MB） | vscode.ts；vsixImport.ts | ICON-10（type 越界 zh）；I18N-18（type 越界 en）；THEME-09（坏 JSON 逐条记 / vsix 无 themes 整包拒 / 超 1MB 体积闸先于解析，2026-12-23 补） | covered |
| T-TH11 | 外观页删除已导入颜色主题并回落被引用槽 | AppearanceSection.svelte；theme store | THEME-08（导入 Export Test → 选亮色槽应用注入 #123456 → 删除确认 → 槽回 default / IDB 0 / 注入回 onelight → reload 仍持久 default 无死引用） | covered |
| T-TH12 | 捕获类名归约（数字/布尔/存储类着色随主题变） | vscode.ts | BUG-50 | covered |

#### 字体系统（12）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| T-FN1 | UI/代码字号 clamp/取整/行高公式、body 继承、代码行盒与 j 步长、hex 行高/定位 | fonts.ts；theme.ts | BF#1/#2；FNT-01/04；FNT-26 | covered |
| T-FN2 | markdown 行内 code 相对字号与 family 联动 | fonts.ts | FNT-05 | covered |
| T-FN3 | 预设/自定义/逗号栈/family 转义对抗/`style#vv-font` 注入 | fonts.ts；theme.ts | FNT-03；BF#4 | covered |
| T-FN4 | URL 添加：https 门禁、fetch、30MB、FontFace 装载校验、重名/逗号/哨兵、错误重试/忽略 | fontsStore.ts | FNT-07/08；BF#3；FNT-21（真实字节 URL 全链） | covered |
| T-FN5 | 本地上传 woff2（样张/体积/下拉/FontFace/同名/30MB） | fontsStore.ts；FontsSection | FNT-06；FNT-24；FNT-27（ttf/otf/woff 真字节逐一入库（样张/FontFace/下拉）+ 损坏文件「字体解析失败」拒收零入库，2026-12-23 补） | covered |
| T-FN6 | IDB 持久化、reload 重建、停用/再启用 | fontsStore.ts | FNT-09；FNT-21/23/24/26（真实字体 reload 后 faces loaded/宽度差/样张仍就绪；css 停用重探测见 FNT-12/13） | covered |
| T-FN7 | 删除回落：槽位草稿回落、M2 放弃后悬空、存储清除回落 | fontsStore.ts；FontsSection | BF#3/#5；SC-06；FNT-21（删除后 face 注销 + 回默认栈） | covered |
| T-FN8 | 配额超限引导文案 + 不落库 | fontsStore.ts | FNT-10 | covered |
| T-FN9 | 预设 jsdelivr single/css 添加、下拉、启停、删除 | fontsStore；FontsSection | BF 预设一键添加；FNT-22/23 | covered |
| T-FN10 | 预设源矩阵（css 3 源/single 2 源）、npmmirror/unpkg/LXGW URL 形态、403/404 语义、loadState 徽标、reload、多族到达序、同族互斥、family 遮蔽 | fontPresets.ts；fontsStore；fonts-preset-sources.md | FNT-12~20；FNT-11；FNT-25（7 族 17 源真网健康） | covered |
| T-FN11 | 真实字体生效验证：真网下载、`document.fonts.load/check`、status、canvas 宽度差、实际渲染计算字体族、reload、删除后宽度回落 | fontsStore；theme | FNT-21/22/23/24/26（含 URL/预设 single/CSS 预设/上传四通道与 reload/删除回路） | covered |
| T-FN12 | 来源标签可见（FontsSection 管理列表消费 `sourceLabel`，2026-12-22 D2 落地） | fontsStore.ts:sourceLabel；FontsSection.svelte | FNT-12 ⑨ 正断言（列表显示 `npmmirror` 且与 IDB sourceLabel 一致）；FNT-16 ⑦（unpkg/npmmirror 同族各显各源——非按 family 硬编码）；FNT-18 ⑥（reload 后来源标签持久） | covered |

#### 图标主题与 OpenVSX（10）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| T-IC1 | seti 预置 + scopes（tree/tabs/quickOpen/search）门控 | iconTheme.svelte.ts；icon-themes-openvsx.md | ICON-01/02/03 | covered |
| T-IC2 | 匹配链优先级（fileNames > 多级后缀 > languageIds 反向表 > _file；表外静默零位移） | vscodeIcon.ts | ICON-06/07/07表外/08 | covered |
| T-IC3 | folder/caret 替代、hidesExplorerArrows、损坏字体回退、未命中零位移、json+woff 导入、删除回落 none | vscodeIcon.ts；iconTheme | ICON-04/04附/05 | covered |
| T-IC4 | 手动 .vsix 直导、source 投影、主题校验失败文案（zh/en） | vsixImport.ts；iconTheme | ICON-09/10；I18N-18；ICON-11（缺字体/坏 JSON/超 1MB 错误面三型逐字节 title 清单，2026-12-23 补）；ICON-12（reload 后 IDB 重建 + 设置槽位持久 + 字形恢复，2026-12-23 补） | covered |
| T-IC5 | 图标主题字体真实加载（FontFace loaded/computed fontFamily/字形宽度）与存储清除 | vscodeIcon；iconTheme；AppearanceSection | OVX-07（真实 seti：glyph/FontFace loaded/computed family/reload/删除）；OVX-08（多字体 face≥2）；SC-29（存储清除 face 注销） | covered |
| T-IC6 | OVX mock 安装（图标/颜色）、manifest 预检拒非主题零整包、30MB 拒绝不部分入库 | openVsx.ts；vsixImport.ts | OVX-01/02/04；OVX-03 颜色阶段 | covered |
| T-IC7 | OVX mock 更新闭环（图标+颜色 v1→v2、id 不变、运行时刷新、降级不提示） | openVsx.ts | OVX-03 | covered |
| T-IC8 | OVX 输入三形态（页面 URL/标识/vsix 直链）、`@version` 固定、http/外域/非法输入拒绝 | openVsx.ts | 标识 OVX-06/07/08/10；页面 URL OVX-11；`@version` 固定 OVX-09；OVX-12（vsix 直链形态安装 + http/外域/非法输入/域内形态不识别四类拒绝且零网络请求，2026-12-23 补） | covered |
| T-IC9 | OVX 元数据/manifest 异常（404/缺 manifest/download/version/不可解析）、网络失败引导、全部检查、多主题更新原子回滚、双通道包 | openVsx.ts | OVX-11（真实 404 错误面）；OVX-09（真实更新闭环）；OVX-10（真实预检拒）；OVX-01..04 mock 面；OVX-13（缺 manifest/download/version/manifest 不可解析四型 + route.abort 网络失败引导逐字 + 多主题更新原子回滚（临时记录零残留 reload 旁证），2026-12-23 补） | covered |
| T-IC10 | OVX 真网真实插件（颜色应用/图标主题/更新/版本固定/URL 形态/预检/失败面） | openVsx.ts；vsixImport.ts；vscodeIcon.ts | OVX-05（迁移后 helper 真字节）；OVX-06（颜色主题真生效）；OVX-07/08（真实图标主题）；OVX-09（真更新）；OVX-10（真预检拒）；OVX-11（真 URL 形态+404） | covered |

#### i18n / a11y / 用户反馈 / TabBar（13）

| ID | 功能点 | 依据 | e2e 锚 | 状态 |
| --- | --- | --- | --- | --- |
| T-I18N1 | locale zh↔en、html[lang]、持久化 reload、面板就地翻英（组名重开翻英） | i18n-locale.md；i18n/index.svelte.ts | I18N-01~04；SC-20 | covered |
| T-I18N2 | reduceMotion 三态 data 属性/移除 | i18n-locale.md | I18N-05 | covered |
| T-I18N3 | en 下设置 14 组 / 融合菜单 / tab 面板零汉字 | i18n-locale.md | I18N-06/07 | covered |
| T-I18N4 | en 错误卡族、降级卡、动作钮、hex/pdf/office/jsonl/html/diagram/md/av/code、主题导入失败/加密/非法正则/GitLab401/挂载探测 | i18n-locale.md | I18N-08~23（含 I18N-22 本批收册域文档） | covered |
| T-I18N5 | en 下动态设置态：字体 loadState 徽标/错误行/删除确认、图标导入错误、OVX 提示与错误、存储确认、关于构建链接 aria | i18n-locale.md | I18N-24（字体 404 错误行；OVX 404 note）；I18N-25（六面补全：图标导入错误 / OVX 安装成功提示 / 关于构建链接 aria 逐字节 / 字体删除确认 / loadState 徽标 `Load failed` / 存储清除确认 aria+后果文案，2026-12-23 补） | covered |
| T-A11Y1 | axe（wcag2a+wcag21a）空壳/md/code/设置默认/QuickOpen/目录/搜索/菜单/源级·节点级错误详情 | a11y-axe.md；b-a11y-axe | A11Y-01~08/12/13 | covered |
| T-A11Y2 | axe 设置中心 语言/CDN/Markdown/关于 组（+默认外观组） | a11y-axe.md | A11Y-09/10/11/14（A11Y-04） | covered |
| T-A11Y3 | axe 其余 9 组（字体/代码/图表/打开方式/布局/搜索/自动刷新/计算/存储）+ 确认/导入/错误弹层/导入主题/图标/OVX 行 + en/dark；AA 对比度/键盘/焦点陷阱 | a11y-axe.md | A11Y-15（剩余九组 wcag2a+wcag21a）；A11Y-16（十四组×亮/暗 AA color-contrast 零违规 + 禁用行 opacity=1 回归锚——首捕真缺陷修复 3029a810）；A11Y-17（动态弹层六态 A 档+AA 双扫描 + 暗三代表态）；A11Y-18（en 设置中心/存储组/清除弹层 + dark 空壳/设置中心全扫）；SC-30 键盘/焦点（2026-12-23 补） | covered |
| T-UFB1 | 换行（状态栏/设置/Alt+Z/HTML 源码/滚动/搜索）、手机 PDF 适宽与拖拽、PDF Iterator 构建选择 | user-feedback-2026-11-09.md | UFB-01a~e、02a~c、04/04b | covered |
| T-UFB2 | Office 默认渲染器（pptx/docx/xlsx）、「打开方式」设置、右栏折叠、图片平移/捏合/灯箱 | user-feedback-2026-11-09.md | UFB-03a/b、05/05b、06、07a~c、08a~d | covered |
| T-TB1 | 融合菜单 8 首层行触达、三子菜单手风琴、三关闭通道、与 tab 右键互斥、管理▾、移动端超高 | tabbar-menu.md | MEN-01~05、MOB-01；TAX-14 | covered |
| T-TB2 | tab 条滚动：箭头/连滚/滚轮/激活滚入/滚动条隐藏/拖拽自动滚/触屏滑动 | tabbar-scroll | SCRL-01~08 | covered |
| T-TB3 | tab 动作：撤销栈容量/LIFO/豁免、拖拽/pinned/中键/焦点/快照/重连/复制/override/溢出菜单 | t-tab-actions；tab-actions-enrichment.md | TA-01~08；TAX-01~14（TAX-11~13 本批补录域文档） | covered |
| T-TB4 | 菜单主题 ✓ 态与设置中心主题改动联动、菜单/设置双写一致性 | tabbar-menu；theme-system | THEME-01、SC-08、MEN-01；MEN-06（设置中心改亮暗 → 菜单 ✓ 回显 / 菜单选择 → 设置中心控件读回，双向交替不串态，2026-12-23 补） | covered |

## 3. 组合场景矩阵

> 组合场景 = 两个及以上功能面在同一运行时会话/同一用例内叠加，验证「互不覆盖、状态同帧一致、退出后复原」。本批新增/补强的组合锚已加粗标注；「残余」列为已识别的组合缺口（§4 亦有登记）。

| 组合轴 / 组合面 | 已锚组合（场景/断言） | 新覆盖 / 强化（本批） | 残余组合缺口 |
| --- | --- | --- | --- |
| 源类型 × 查看器 / 真实资源 × 产品管线（OpenVSX 主题 / 图标主题 × 字体 × 源码 × 媒体） | **OVX-06**（真 One Dark Pro 安装→应用→`--ui-bg`/body 底色）、**OVX-07/08**（真 seti/file-icons→树字形/FontFace loaded/computed family→reload/删除）、**OVX-09**（固定 3.20.6→检查更新→最新版→引用 id 不变）、**OVX-11**（页面 URL 形态→404 面）、**FNT-21..26**（真实字体 URL/预设/上传→生效三证→reload→删除）、**TSS-01..05**（真实源码 10 语 + 本地扩展 + 真 p3 CDN 语法包 + runtime wasm sha）、**RRL-01..04**（真实 PNG/PDF/Office/ZIP/C 源码经 URL 源 + 真实外链图 manual→点击）、**COMBO-01**（真主题×真字体×真 Rust tree-sitter×字号 18，两段独立 apply）、**OVX-05**（迁移 helper 真字节）、**MRK-COMBO-01**（真实外链 PNG × markdown 渲染/TOC/KaTeX/mermaid/搜索/灯箱） | 全部为**本批新增/迁移** | ~~bpmn/vega/vegalite/bytefield/dbml 真 CDN 引擎~~（**已收口**：CDN-05 八型真网 routeRealPrefix，2026-12-23 Task 15）；~~真实加密 PDF~~（**已收口**：PDF-RANGE-11 inline 口令保护夹具，2026-12-23 Task 16）；尚余：真实 Kroki/PlantUML SVG（官方/kroki 档现有锚为 mock 拦截面——DIA-KROKI-01/DIA-OFFICIAL-01 分工，真网形态未锚）；真实 420MB 级大文件 |
| 真实外链图 × Markdown 渲染链（TOC / KaTeX / mermaid / 搜索 / 灯箱） | **MRK-COMBO-01**（真实外链 PNG 经 `routeRealPrefix` 下发：manual 档占位零请求 → 点击放行 `naturalWidth > 0` → 同源 `img.md-lightbox` 开灯箱 → Esc 关闭；同文档 TOC 两条目、`.katex`、本地 mermaid svg、`/` 搜索 comboNeedle 命中 ≥1；全程零错误卡/零 pageerror）、**EXP-COMB-02/03**（搜索命中态 × 导出叠加已锚——mock 外链图放行后导出策略分流、搜索 mark 态导出保真） | MRK-COMBO-01 Task 16 新增；EXP-COMB-02/03 残余收口批补「×导出」腿 | 真实外链视频/音频 × markdown 渲染链组合；搜索命中态 × 灯箱叠加 |
| 主题 × 字体 × 高亮 × 字号 × 换行 | **COMBO-01**（真实 One Dark Pro × RealMono × tree-sitter → `--vv-ts-keyword` #c678dd 计算色 / computed fontFamily 首项 / faces loaded + 宽度差 / 字号 18 → line-height 27 / 首屏行体快照不变）、**FNT-26**（真实字体×字号 16×行高 24×`j` 步长/行映射）、**HL-12**（换行 × tree-sitter：开关切换行几何折叠/还原、折行形态 ts-* 不回退、gutter 逻辑行映射）、THEME-02~07（三态/双槽/零重解析/markdown 围栏同色）、THEME-05（围栏与 .rs 同色）、BUG-50（捕获归约）、C-A7（字号/行高/换行/行映射） | COMBO-01 / FNT-26 真实资源批新增；HL-12 残余收口批补锚（tree-sitter DOM × 换行组合清账） | 搜索命中叠加 × 真实主题/字体；暗色导出 × 自定义字体（LE-10 只锚暗色导出，EXP-COMB-01 用默认亮态） |
| 主题 × 导出 / 字体 × 导出 | **EXP-COMB-01**（自定义网络字体 ExportFont + 代码字号 16 → HTML 导出与 PDF srcdoc 均含 `--vv-code-font` 变量与 `--vv-code-font-size: 16px` / `@page A4` / 无交互壳 / KaTeX+mermaid 成品）、LE-10（暗色 WYSIWYG 双标）、LE-11/12（句柄门控/大文档）、**EXP-COMB-02**（导出 × 已放行外链图：URL 保留策略 + 零 fetch 强拉 + PDF srcdoc 同链）、**EXP-COMB-03**（导出 × 搜索高亮态：mark + active 与实时 DOM 同态）、**EXP-COMB-04**（导出 × 图表源码视图态：视图可见性分叉）、**EXP-COMB-05**（导出 × print 不可用降级通知） | EXP-COMB-01 真实资源批新增；EXP-COMB-02..05 残余收口批（Task 14，M-C7/C8）新增 | 暗色 × 自定义字体组合（LE-10 只锚暗色导出，EXP-COMB-01 用默认亮态） |
| zen × 浮层 × 输入焦点 | LZ-12（mounts/quickopen/settings 逐层 Esc 只关浮层）、LZ-13（输入框聚焦态组合键仍切 zen）、LZ-15（状态栏 picker 入册）、**LZ-30**（zen 内全局搜索→文件内搜索→灯箱逐层 Esc 只关浮层，无浮层 Esc 退 zen 且双栏/tab 栏/内容复原）、mLZ-06（移动返回键链）、**LZ-31**（375×667 抽屉打开时叠加设置中心/快速打开/全局搜索，Esc 只关浮层、抽屉保持、遮罩垫底）、**LZ-32/33/34**（抽屉遮罩/点外关闭 + Esc 链 overlay→抽屉→zen + 桌面无遮罩，2026-12-23 D7）、**LE-13/14**（灯箱双指 pinch × 不滚宿主嵌套面，D9） | LZ-30 本批新增；LZ-31 Task 15 新增 + Task 6 扩三腿；LZ-32..34 Task 6 新增；灯箱 `#md-lightbox-overlay` 入册 OVERLAY_SELECTOR 修复 a69c0b3c | 导出面板非浮层（MetaPanel in-flow，LZ-30 注记不构造浮层行为——按登记处理）；~~抽屉 × 融合菜单/全局搜索叠加与遮罩/点外关闭~~（**已收口**：P-C4 由 LZ-31 扩展 + LZ-32/33/34 承接，融合菜单拦截面见 §2 P-C4 行）；~~灯箱 pinch × 滚动嵌套~~（**已收口**：LE-14 宿主不滚锚） |
| PWA 离线 × 深链 × 缓存 × 资源 | **PWA-10**（运行期 manifest/theme-color/4 图标 PNG 魔数）、**PWA-11**（SW 接管后离线深链出壳 + 全缓存无 `/api/*` 条目，深链 reroute 9d60182f/faef7430）、**PWA-12**（precache 运行期逐条完整性 + ≤20MiB + index.html 恰 1）、**SWR-DATA-01**（REV 换版后设置+IDB 字体+FontFace 保持、正常出壳）、PWA-01/02/03/04、BUG-15/24、BUG-58/59、SWR-ROUTE/TABLE/CLEAN、WTS-03 | PWA-10/11/12 本批新增；SWR-DATA-01 Task 15 新增；离线深链路由修复 | ~~离线 × 字体/主题/图标主题导入态（P-A8）；SW 换版 × 会话快照/workspace/主题记录保持（P-B9）；离线树展开失败面~~ **已收口（2026-12-23 残余收口 Task 18：PWA-13 离线失败面×字体/主题组合、SWR-DATA-02 换版四件数据保持）**；配额溢出运行期（P-B6 登记维持 §4.3） |
| 设置草稿 / 应用 / 放弃 / 校验 / 键盘 | SC-02（表单↔JSON）、SC-03（多组一次应用）、SC-12（外部直写共存）、SC-05/18（脏态三选/Esc 负路径）、SC-13（三分类校验）、SC-11（导入增量）、**SC-29**（导入图标主题→存储第八分类清除→槽回 none/树图标消失 caret 回归/font face 注销/放弃脏态），**SC-30**（左导航 ArrowDown/Up 含循环 + Esc 焦点还原 `.vv-viewer-host`）、**THEME-08**（导入主题→选槽→删除确认→回落默认→reload 无死引用）、**SC-32**（五嵌套节校验径）、**SC-33**（三组各改一笔整体放弃）、**MEN-06**（菜单 ✓ ↔ 设置中心联动双写） | SC-29 / SC-30 / SC-31 / THEME-08 本批新增（SC-31 关于节版本不一致/持久化 grant+deny/互链/许可致谢外链，Task 16）；SC-32/33/MEN-06 残余收口批 Task 19 补锚 | ~~多组同改后整体放弃专例~~（**已收口** SC-33）、~~settings 嵌套校验~~（**已收口** SC-32）、~~菜单主题 ✓ × 设置改动交叉联动~~（**已收口** MEN-06，2026-12-23 Task 19） |
| locale × 设置 / 动态错误面 | I18N-01~06（zh↔en 切换/持久化/十四组逐组扫）、I18N-07（菜单/tab 面板）、I18N-20（全局搜索非法正则 en 码）、I18N-22（直连族 GitLab 401 en）、I18N-23（挂载探测面 en）、**I18N-24**（en 动态字体 404 错误行 + OVX 404 note/title）、**I18N-25**（en 动态六面：图标导入错误 / OVX 安装成功提示 / 关于构建链接 aria 逐字节 / 字体删除确认 / loadState 徽标 / 存储清除确认 aria+后果）、SC-20（切 en 重开面板组序守恒） | I18N-24 本批新增；I18N-25 残余收口批 Task 19 补锚；I18N-22 本批补录文档 | ~~en 动态图标导入错误/存储清除确认/关于构建链接 aria/字体删除确认等动态面未逐一覆盖~~（**已收口**：I18N-25 六面补全，2026-12-23 Task 19） |
| 多源 / 挂载 × 全局搜索 / QuickOpen | WSX-01/02（多根搜索归属/root 限定）、MRF-07/08（多根文件通道）、QO-01..05（QuickOpen 多源扫描）、CMP-10/11/13（纯前端 grep/上限/非法正则）、**CMP-17**（Aa/.* 实匹配 + 同名路径不并组）、**CMP-18**（混合本地 + 同根双源归属端到端：单请求无 path + 本地补扫、basePath 剥前缀归属与各归各源打开）、**CMP-14**（排除规则三入口一致 + reload 持久）、**CMP-16**（挂载根降级横幅 + 零远端请求）、m6 / 501 降级、SCAN-09 | CMP-17 S-C2 批 / CMP-18 残余收口批补锚（混合多源归属清账，C-F6 翻 covered）；CMP-14/CMP-16 残余收口批补锚（排除三入口 + 挂载根横幅，C-F10/C-F7 翻 covered） | ~~挂载根降级提示（C-F7 gap）~~、~~排除规则×全局搜索语义（C-F10 gap）~~ **已收口（CMP-16 / CMP-14+15，2026-12-23）**；QuickOpen 直连源/大目录上限（S-C1 covered 深度残余，§4.3 专行） |
| 编码 × 渲染器 / 搜索 / 流式 | **ENC-03..05**（UTF-16BE / UTF-32BE BOM、UTF-8 BOM+中文+`/`搜索 1/1）、ENC-01/02、**ENC-06**（同一 GB18030/UTF-16LE BOM 件 × code/markdown/hex 跨渲染器编码展示一致，2026-12-23 S-G6 补锚）、**ENC-07**（chardet 白名单语言 cp1252/euc-kr/big5）、BUG-04、SHELL-12/utf8bom、HL-06/07、DEG-06（流内嗅探→gb18030 重渲）、FSEARCH-*（文件内搜索各视图）、MC-33 | ENC-03..05 本批新增；ENC-06/07 残余收口批补锚 | 编码 × 打开方式 override × 另存为组合（survey 候选 7）；~~编码 × hex/markdown override 跨渲染器（S-G6 partial）~~ **已收口（ENC-06）**；JSONL/CSV/hex 搜索面（C-E3 残余） |
| 移动 × 核心流 / 触屏 / 抽屉 / 性能 | m1~m7 + mobile.spec 双 project 全渲染器流、PWA-05/07/09、mobile PWA-06、TP-01..10（触屏档案常显/加大目标 + TP-10 触屏×zen）、LZ-21..23、**LZ-31**（窄视口抽屉×overlay 三浮层 + 遮罩）、**TP-11..15**（触屏真实手势：把手拖宽/tab 指针拖排/长按菜单/pointercancel/失连自愈）、**LE-13/14**（灯箱 pinch + 接续平移 + 不滚宿主）、TOC/mTOC、SC/主题/字体/i18n/a11y 双 project 全跑、UFB-02/08（PDF 适宽/图片平移捏合） | A11Y-15 / SC-29 / SC-30 / THEME-08 / I18N-24 / EXP-COMB-01 / MD-18 / PWA-10~12 等双 project 跑；TP-10 / LZ-31 Task 15 新增；TP-11..15 / LE-13..15 残余收口批 Task 8 新增 | ~~触屏档案下真实拖拽调宽/触摸重排/长按（P-E4 gap）~~（**已收口** TP-11..15，D9）；~~灯箱 pinch/触屏拖拽松手（P-H4 gap）~~（**已收口** LE-13/14；灯箱长按登记非目标 §4.3）；~~移动端 touch×zen 显式锚（P-E5）~~ **已收口（mLZ-07，2026-12-23 Task 18）**；~~抽屉遮罩/点外语义（P-C4）~~ **已收口（LZ-32/33/34，Task 6）**；~~移动 markdown/PDF/Office 首帧与 heap 预算（P-F5）~~ **已收口（PWA-14，同批）** |
| 持久化 / 会话恢复 / 重连 / reload | SC-03/12/16/17、WS-04~07、WSX-07/08/12~14、STR-AUTO-01（重开自动刷新恢复）、STR-WATCH-01（reload 会话恢复重连复位 watch 提示）、FNT-21/23/24/26（真实字体 IDB reload）、OVX-07（图标主题 reload）、THEME-08（主题删除 reload 持久）、PWA-11/12（离线 reload/深度）、**SWR-DATA-01**（REV 换版后设置+IDB 字体+FontFace 保持）、**TP-10**（touch 档 + zen=false reload 持久） | STR-AUTO-01、STR-WATCH-01、OVX-07、FNT-21/23/24/26、THEME-08 本批新增；SWR-DATA-01 / TP-10 Task 15 新增 | ~~SW 换版 × 会话快照/workspace/主题记录保持（P-B9）~~ **已收口（SWR-DATA-02，2026-12-23 Task 18）**；~~自动 reload 换版竞态~~ **已收口（SWR-AUTO-01，同批）**；URL 源 tab 重载恢复（S-A4 残余） |
| 流式 / 降级 / 真实大文件组合 | IO-01..11、DEG-01..09、SCAN-01~11、JVL-01..08、PDF-RANGE/PDFX、RRL-01..04、TSS-01..05、MD-18（>20MB markdown 降级） | MD-18 本批新增（21MB Markdown 降级卡/源码/无导出句柄/无 .vv-markdown） | 5MB gb18030 流式 × 搜索 × SSE 共存（survey 候选 8）；JSONL 边角 × 搜索；真实大 PDF Range 传输（真实 dummy.pdf 仅 13KB 整读） |
| remote × compute × 大文件 × 取消 × 失败回退 | ENG-RM/RF/PC/AD/AL/SP/CP、HL-10/3、m6、CMP-02/2/03/2、3MB range 双护栏、**CMP-20**（服务端限制端到端：413/400/5001/空 range/chunk 413/markdown 413/大文件 range 可用） | CMP-20 残余收口批补锚（range 边界清账，C-G7 翻 covered；504 残余 §4.3 登记） | 远程 range chunk 渲染中切 tab/关 tab/快速滚动 abort 与旧代际隔离；504 端到端（不可构造残余，§4.3） |
| 全局搜索 × 多来源 × 正则/大小写/排除 | CMP-13、I18N-20、Aa/.* API、WSX-01/02、MRF-07/08 | I18N-22/24 补 en 错误面；无多源组合新增 | 见「多源 / 挂载 × 全局搜索」行 |
| 编码 / 语言 × tree-sitter 真实矩阵 × CDN 档 | **TSS-01..04**（真实源码 10 语 + 本地扩展 + 同源 manifest 删 java + custom CDN p3 真包）、**TSS-05**（runtime wasm 真网+sha）、**ENG-INJ-01/02**（真实嵌入高亮：html 内嵌 js/css、markdown 围栏注入）、GRF-09~12、CDPX、CDNP、SWR | TSS-01..05 真实资源批新增；ENG-INJ-01/02 残余收口批补锚（injections 真高亮清账，C-B6 翻 covered） | yaml CI 敏感排除（BUG-37）；ENG-INJ-02 markdown 腿按 manifest 门控（CI 11 语盘面 skip） |
| tree-sitter × 大纲 × 搜索 | **TSS-01..05**（真实源码 10 语 + 本地扩展 + p3 真 CDN 语法包 + runtime wasm sha 的 tree-sitter 冒烟）、C-D1..D3（tags.scm 大纲独立锚：OUT-01..12）、C-E1..E6（文件内搜索独立锚：FSEARCH*/SCAN-09） | TSS-01..05 本批新增（仅 tree-sitter 源码冒烟，不含大纲/搜索组合）；大纲与搜索各自独立有锚 | **tree-sitter × 大纲 × 搜索的组合场景未锚**（同一真实源码下 tree-sitter 生效 + 大纲条目 + `/` 搜索跳转后 `ts-*` 仍完整的组合；原 TSS-04 设想未实现，见 §4.3 组合残余） |

## 4. 排除项、残余缺口与触发条件

### 4.1 excluded（2 条，不计入核心覆盖率分母）

| ID | 功能点 | 排除理由 |
| --- | --- | --- |
| B-31 | hex 只读属性（无字节编辑） | 产品无字节编辑能力（`hex.ts` 无写回），非可测行为——n/a |
| P-A3 | PWA 安装提示 / beforeinstallprompt / standalone 检测 | 产品零实现（全仓无 `beforeinstallprompt`/`appinstalled`，仅 i18n 文案提及「装为 PWA」）；设计非目标，不造壳测不存在的能力。若未来实现安装流程，需新立场景并解除排除 |

### 4.2 gap（**0 条，已清零**——2026-12-23 终算；原 6 条的关闭记录）

原 2026-12-22 基线的 7 条 gap（S-F3 / C-F7 / C-F10 / B-12 / P-E4 / P-H4 / T-FN12）全部关闭：B-12 由 2026-12-22 残余收口批（D10）先期转 covered（MEDIA-13）；其余六条由 2026-12-22/23 批次转 covered，关闭记录如下（逐条锚见 §2 各行）：

| ID（原 gap） | 关闭方式 | 关闭锚 | 关闭批次 |
| --- | --- | --- | --- |
| S-F3 | 产品落地共享路径规范化（`pathNorm.ts` 归一 + 身份键，接线 URL/markdown/SSE/恢复四通道） | PTH-01..06 | 2026-12-22 D4（Task 4） |
| C-F7 | 纯 e2e 补锚（产品已有 `search.mountDegradedHint`） | CMP-16（zh/en 双腿 + 零 `/api/` 请求 + 正对照防空） | 2026-12-22 D6（Task 11） |
| C-F10 | 产品三入口统一（`excludeMatch.ts` 共享语义 + 本地谓词 + `/api/search exclude` 字段 + 旧服务端事后过滤） | CMP-14（三入口一致 + reload 持久）+ CMP-15（API exclude 黑盒） | 2026-12-22 D5（Task 5） |
| P-E4 | 产品 tab 指针状态机（触屏/笔拖排 + 长按菜单互斥）+ e2e | TP-11..15（CDP touch 五腿——含 TP-15 失连自愈钉腿） | 2026-12-22 D9（Task 8） |
| P-H4 | 灯箱 pinch e2e（产品已实现）；长按分支登记非目标 | LE-13/14（pinch/接续/不误关/不滚宿主）；非目标登记 markdown-html-docs.md §13 + §4.3 专行 | 2026-12-22 D9（Task 8） |
| T-FN12 | 产品修复（FontsSection 管理列表消费 `sourceLabel`）+ 现状锚翻转正断言 | FNT-12 ⑨ 正断言 + FNT-16 ⑦ / FNT-18 ⑥ | 2026-12-22 D2（Task 2） |

### 4.3 残余深度缺口与登记（2026-12-23 终算收敛：真残余 + 显式非目标；partial 仅存 3 条登记项）

| ID / 簇 | 残余深度缺口 | 触发条件 |
| --- | --- | --- |
| C-G7（504 残余登记，2026-12-23 残余收口批） | `/api/compute/highlight` 的 10s 响应侧超时（504）端到端不可构造：BUG-36 修复（Utf16Index 前缀表，O(n²)→O(n·log n)）后无已知确定性 >10s 解析输入（区间病态输入先撞 MAX_INTERVALS=2M 的 413）；CMP-20 已锚其余限制面（413/400/5001/空 range/chunk 413/markdown 413），504 路径由单元测试 `parse_timeout_returns_504_with_injected_deadline`（注入 200ms deadline）承载 | 若未来出现已知 >10s 的确定性病态输入（如某 grammar 上游回归），补端到端 504 锚；upstream grammar 修复后同步摘除 |
| B-12 | B-12 已 covered（MEDIA-13：尺寸/时长行）但仅覆盖浏览器解码层可得面——**字幕轨/音轨枚举**（`videoTracks`/`audioTracks`/`TextTrack` 容器解析与切换 UI）产品未实现（2026-12-22 D10 明示不做），`getMeta` 无对应字段 | 产品实现字幕/音轨枚举后补真实媒体 e2e（多音轨 mp4/带字幕轨件 + 属性面板行断言） |
| C-C6（真网 CDN 版本解析登记，2026-12-23 终算摘出单列） | `unpkg`/`cn` 档的**真网 CDN 版本解析**未锚：CDPX-01/02/04/05/06/07/14/18/19 全部 mock 拦截面承载（URL 精确形态、版本解析逻辑、独立缓存、强制重解析、失败回落提示、cn 白名单 403 的**逻辑分支**均已锚），但「同一解析逻辑对真实 unpkg/cdn.jsdelivr 响应」的真网腿无锚（真网可达性环境依赖，与 P-B3 软锚分工不同——C-C6 未布真网用例） | CI/门禁环境提供 unpkg 真网白名单（或经 `routeRealPrefix` Node 抓取方案 B，CDN-05 同款）后补真网版本解析软锚；版本解析逻辑回归由 CDPX mock 面持续承载 |
| S-G5（md/图片/hex 默认渲染器登记，2026-12-23 终算摘出单列） | 默认渲染器偏好对 `md`/图片/`hex` 三类扩展名**产品面不存在**：注册表对这三类无 `altExtensions` 候选声明（全仓仅 docx/pptx/xlsx/xlsm/xls/csv 有候选），「打开方式」行集由注册表派生，且 `registry.byExtension` 对无候选扩展名不应用偏好（登记语义：未知扩展名走探测链）。csv 为唯一非 Office 多渲染器行，UFB-06/csv 已锚「非 Office 默认渲染器生效 + 持久 + 改回恢复」机制面 | 任一渲染器为三类扩展名声明 `altExtensions` 候选（产品面扩展）后补对应默认渲染器 e2e 并翻销本行 |
| S-C1（covered 深度残余，2026-12-23 终算摘出单列） | QuickOpen **直连源扫描**（S3/DAV/Git 源的文件候选入 QuickOpen）与大目录**上限/排序**形态未单列锚（QO-01..05 锚本地/远端多源扫描主线；BUG-31 登记为大目录上限观察项） | QuickOpen 直连源扫描产品面深化（或大目录上限裁决）时补对应 QO 锚；现行主线行为由 QO-01..05/SHELL-11 回归承载 |
| P-H4（灯箱长按非目标登记，2026-12-23 终算） | P-H4 已 covered（LE-13/14：pinch/接续/不误关/不滚宿主）；**灯箱长按菜单**为登记非目标——产品无对应菜单（灯箱动作全量在控制件条 + 键盘集，长按菜单无增量语义且与捏合第二指落点冲突），黑盒无入口 | 产品未来为灯箱增加长按菜单后补 CDP 长按 e2e 并翻销本行（markdown-html-docs.md §13 注同源登记） |
| B-36（rar/cab 真渲染残余——B-36 已 covered，2026-12-23 Task 17 补锚 + 终算翻账） | zip64 真渲染/加密哨兵错误卡、200MB 上限双分支、7z/cpio 真渲染已锚（BIN-16~19）；**rar/cab 真渲染**不可自动化：本机无 rar 压缩器（专有格式），7-Zip 26.04 CAB 打包 `E_NOTIMPL`，rar4/CAB-stored 手工构造经 libarchive wasm **静默拒读**（无错误信息可迭代），不提交外部二进制（spec §6.4 夹具纪律）——.rar/.cab 的扩展名路由面由 BND-04 绑定清单锚间接覆盖；其错误面（垃圾字节命名 .rar/.cab → libarchive 分支「无法识别的压缩包格式」错误卡）与 BIN-11 fake.zip 同一 libarchive 分支面同构，已被 BIN-11 覆盖，不重复设锚 | 获得可用 rar/cab 生成器（或上游语料源圈定小体量样件经授权入库）后补真渲染锚 |
| C-B1 / C-D1 / C-E1（组合） | **tree-sitter × 大纲 × 搜索组合**：TSS-01..05 仅 tree-sitter 源码冒烟（含真实源码矩阵与 CDN 语法包/runtime wasm）；C-D1..D3 大纲与 C-E1..E6 文件内搜索各自独立有锚，但同一真实源码下「tree-sitter 生效 + 大纲条目出现 + `/` 搜索跳转后 `ts-*` 仍完整、行号一致」的组合场景未锚（原 TSS-04 设想的「大纲×搜索组合」未实现） | 补真实源码 × 大纲 × 文件内搜索组合用例（可复用 TSS 源码与 OUT/FSEARCH 断言） |
| B-26/30/37/41/42 深度残余（2026-12-23 残余收口批 Task 17 后的余量） | 六条已按 §6.2 补锚翻 covered（BIN-12~19、FO2-15~18、FO-10、FOM-LIFE-01~04、CDPX-20/21、FO-00/FO2-00 强断言）；**余量三件如实登记**：① B-26 EOCD **截断后缀**（解析预算耗尽 `structTruncatedSuffix`）——`budgetMs` 黑盒不可控（默认 2s 无确定性耗尽输入），`struct.test.ts` 单测钉死；② B-30 worker **URL 缺失**（注入缝为非 vite 宿主专用，apps/web 不注入；e2e 拦 worker chunk 复现历史挂死本体无断言价值，`hexWorkerUrl.test.ts` 缝契约）与 worker **ErrorResponse 异常收口**（`client.test.ts` 钉死，e2e 无确定性构造面）；③ B-37 **真渲染级**：heic/heif 真解码需 HEVC 位流语料（无本地生成器）、design 组真 wasm 渲染仅锚 psd（其余扩展名分派面已锚 FO2-18）；B-41 signal **中途 abort** 腿（渲染进行中取消，dispatcher 泵装置覆盖 abort 贯穿、桥接侧无独立可观测面） | ① 出现确定性 >2s 解析输入后补 truncated e2e；② 非 vite 宿主（VSCode 扩展 webview）冒烟覆盖缝面时补；③ HEVC 语料入库后补 heic 真解码；④ 桥接层暴露 signal 可观测面后补 |
| P-B6（QuotaExceeded 缝登记，2026-12-23 残余收口批 Task 18） | `purgeOnQuotaError` 的**配置面**（SWR-TABLE-01 逐路由 `purgeOnQuotaError=true`+maxEntries）与 **LRU 逐出运行期**（SWR-EXP-01）已锚；残余 = workbox `ExpirationPlugin` 的 QuotaExceededError **捕获路径本身**——运行在 SW 作用域内的 `cache.put` 失败分支：`caches.open().put` 的 mock 需注入 SW 作用域（产品/装置均无此缝），真实配额溢出需写入 GB 级数据（门禁预算不可行，CI 磁盘配额因机而异） | workbox 暴露可注入 quota 缝（plugin 钩子测试导出）或 Chrome 提供配额注入 API 后补端到端锚并翻 covered |
| P-F3（惯性时序敏感登记，2026-12-23 残余收口批 Task 18） | 1:1 跟手硬门已锚（PWA-06）；**快滑惯性续滚**不做正式断言——依赖合成器动量交接三重时序（手势速度采样/帧调度/滚动接管时机），域内实测虚拟滚动路径惯性逐轮漂移（0~数百 px）、markdown 原生容器对照 0~1263px 不稳定，与 BUG-26 复核结论（5 中 4 有惯性、1/5 偶发无）互证：单轮确定性断言必 flaky（实测记录见 PWA-06 用例 `[perf]` 输出） | 浏览器提供确定性 fling 注入通道（CDP 合成动量 API）或产品侧显式接管 touchend 动量计算后补硬门并翻 covered |
| M-C5（页型枚举登记，2026-12-23 残余收口批） | 非 A4 页型（a3/letter/legal/dynamic）无 e2e：UI 固定 A4 为产品面（`MetaPanel.onExportPdf` 硬编码 `collectPrintHtml(printSource, { page: 'a4' })`，导出区仅两钮无页型选择器），`PAGE_SIZES` 其余页型与 dynamic 回写机制仅 `export.test.ts` 单测可达，黑盒无入口；A4 主面 + print 不可用降级已锚（b-md-export PDF / EXP-COMB-05 / EXP-COMB-02） | 产品新增页型选择 UI 后补「页型 → `@page` 模板」黑盒锚；既有 `@page A4` + `data-vv-page="a4"` 断言不重复 |
| M-D9·allowRemote（外联闸登记，2026-12-23 残余收口批 Task 15） | `allowRemote=false` 外联闸为 spec H T5 的**包内 additive 缝**且产品装配零注入（`apps/web/src/lib/viewer.ts` setDiagramOptions 无该字段、全仓 apps/web 零生产者——RF 1 兼容锚设计使然），黑盒 e2e 无入口；两分支行为由包内单测钉死（`packages/vviewer-markdown/test/allowRemote.test.ts`：缺省 undefined 既有链不变 / false 直落源码块零 kroki URL） | 装配未来接入 allowRemote（如离线偏好设置）后，按 CDN-02 同款拦截面补 e2e 锚并翻 covered（cdn-diagram-engines.md §5 同源登记） |
| B-17（口令输入登记，2026-12-23 残余收口批 Task 16） | PDF-RANGE-11 已锚加密 PDF 错误面（`doc.pdf-encrypted` 有码卡 + 零未捕获异常，§4.3 原残余行收口）；**口令输入 UI（密码框/解锁交互）为登记非目标**——产品不提供口令输入（错误卡明示不支持即终态），黑盒无入口 | 产品未来提供口令输入后补「输错口令 → INCORRECT_PASSWORD 面」与解锁成功链 e2e |
| C-M2 / C-K1 / C-B1 | 真实字体多源健康覆盖 7 族 17 源；BOM 全矩阵已锚（gb18030 由 BUG-04/DEG-06 覆盖）；tree-sitter 矩阵 CI 10 语（yaml 按 BUG-37 排除） | 记录性说明，无未闭合主分支 |

### 4.4 自查

- **恒真性**：covered/partial 至少一条可证伪断言（正断言先行 + 负断言），无「空扫描面 / 零请求」恒真项（见各域文档 §恒真性自查）。本矩阵不把单测计作 e2e 锚。
- **不照单全收**：测绘报告给出 335 条 FP；本批按源码与定向门禁实测更新了 20+ 条状态（如 P-A2/A6/B10、P-G4/5、S-E1、C-B1/C-C8/C-K1/C-M1/M2、B-23、T-SC6/11、T-TH11、T-FN6/11、T-IC5/10 等）；其中 M-C8、B-17、T-IC8、T-IC9、T-I18N5、T-A11Y3 经终审复核由 covered 改判 partial（未锚分支登记 §4.3）；P-D8 经复核维持 partial 并补残余登记；另把 2 条判定为 excluded（B-31、P-A3）。
- **Task 16 翻转**：T-SC14 gap→covered（SC-31）、B-36/S-E4 gap→partial（BIN-11/GIT-14），MRK-COMBO-01 补真实外链图 × markdown 组合锚；**2026-12-23 残余收口批 Task 16 增量：B-1/4/5/6/7/9/14/17/19/22 十条 partial→covered（MEDIA-14~23 + PDF-RANGE-11；B-14 纯记账零新锚）**；§1.2 计数已同步重算（covered 284 / partial 43 / gap 6 / excluded 2）。
- **Task 19 翻转（T 簇 Phase 2 收官）**：T-SC3/5/8/12、T-TH10、T-FN5、T-IC4/8/9、T-I18N5、T-A11Y3、T-TB4 十二条 partial→covered（锚见 §1.2 该批条目）；§1.2 计数已同步（covered 310 / partial 17 / gap 6 / excluded 2；核心分母与逐簇计数的全量重算归 Task 20 收口）。
- **Task 20 终算（批次收官）**：Phase 1 批（Task 1~12）落地的 20 条矩阵行按 §2 行实况统一翻账（6 条 gap→covered、14 条 partial→covered，锚清单见 §1.2 终算条目），§4.2 gap 表清零留关闭记录、§4.3 残余表收敛（陈旧/已收口行删除 13 行——S-E4、P-C4、P-G6、S-E1、S-A2/S-A3/S-A5、S-B11/S-C1/S-C2/S-D2/S-G5/S-G6 合并行、C-A7..C-K2、M-C3..M-E5、T-SC3..T-TB4、T-IC8..T-A11Y3、P-B9、P-E5、P-D8；其中纯收口记录行 2 行（trigger 列为「—」的 T-SC3..T-TB4 与 T-IC8..T-A11Y3），其余 11 行为随收口删除的陈旧残余行；另 B-36 行原位改写（ID cell 翻账注记，非删除）；C-C6 / S-G5 / S-C1 / P-H4 长按四处摘出专行）；**§1.2 汇总表/计算过程/逐簇透明性按脚本解析 §2 全部 335 行重算**（covered 330 / partial 3 / gap 0 / excluded 2，核心 333/333 = 100.00%，严格 covered-only 330/333 = 99.10%），并与 §1.1 表逐簇核对一致；本轮零产品变更、零测试变更，纯台账收口。
- **可复算**：§1.2 的每簇计数与 §2 各表状态值一一对应；任何新增/翻转锚应同步本矩阵与对应域文档。
