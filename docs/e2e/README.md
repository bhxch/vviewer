# e2e 场景文档索引

## 1. 目的与来源

本目录（`docs/e2e/`）把 vviewer 首轮黑盒 e2e 评测的结果转写为可独立复现的场景文档，作为后续修复验收与回归执行的统一依据。唯一事实来源：

- 源报告：`docs/report/e2e/e2e-test-report-2026-10-08.md`（被测版本 `main` @ `a4714811`，2026-10-08）。
- 报告口径：**106 个测试点、10 个功能域**，全部实跑（无 skipped，1 点受阻 SHELL-07）；结果分布 72 pass / 24 partial / 9 fail / 1 blocked；最终缺陷 **26 条**（23 verified + 3 unconfirmed，唯一 high 为 BUG-01）；另载 10 条已裁决偏差（不计缺陷，报告 §2.4）。
- 各域文档只收录报告中有依据的内容（复现步骤、期望/实测、证据截图名），不补充报告之外的 spec 行为；verified / unconfirmed 的区分原样保留。
- 报告的证据目录（`.temp/e2e-data/` 测试数据、`.temp/e2e-artifacts/<域名>/` 截图）为评测当时存证；复测环境按各域文档第 4 节转录的数据清单与构造规格重建。

## 2. 域索引

| 域 | 文档 | 场景数 | 关联缺陷 |
| --- | --- | --- | --- |
| 应用外壳与文件来源（M1） | [app-shell-sources.md](app-shell-sources.md) | 15（SHELL-01~15 + SHELL-01b 兄弟号；含续编 SHELL-14 与 2026-12-22 S-A2/A5 补锚 §2.2） | BUG-03、BUG-04、BUG-05、BUG-07、BUG-08、BUG-19、BUG-25 |
| 代码查看与高亮降级链（M2） | [code-highlight-degrade.md](code-highlight-degrade.md) | 16（HL-01~12、WTS-01、WTS-03、WTS-04；HL-12 续编） | BUG-04、BUG-06、BUG-07、BUG-20 |
| 主题三层与外观（M2/M7） | [theme-system.md](theme-system.md) | 7（THEME-01~07）+ THEME-08（外观页删除导入主题）、THEME-09（导入校验其余错误面，2026-12-23 补） | BUG-06（佐证观察，非本域缺陷） |
| Markdown 与 HTML 文档渲染（M3） | [markdown-html-docs.md](markdown-html-docs.md) | 16（MD-01~13、MD-14~16） | BUG-06（现象归属）、BUG-17 |
| 文件内搜索（M3/M4） | [in-file-search.md](in-file-search.md) | 7（FSEARCH-01~07） | BUG-18、BUG-23 |
| 图片、音视频、PDF 与 Office（M4） | [media-office-viewer.md](media-office-viewer.md) | 23（MEDIA-01~23；13 D10 元数据续编、14~23 B 簇补锚 2026-12-23） | BUG-01、BUG-14 |
| hex/结构树与压缩包（M4） | [binary-hex-archive.md](binary-hex-archive.md) | 19（BIN-01~10、BIN-11；BIN-12~19 B 簇补锚 2026-12-23） | BUG-12、BUG-13、BUG-16（跨域） |
| 后端档 1 文件服务（M5） | [server-file-service.md](server-file-service.md) | 13（SRV-01~13） | BUG-02、BUG-04、BUG-05 |
| 后端档 2 计算卸载与全局搜索（M6） | [compute-global-search.md](compute-global-search.md) | 21（CMP-01~21，CMP-16~21 续编） | BUG-09、BUG-10、BUG-11、BUG-21、BUG-22 |
| PWA、移动端与性能预算（M7） | [pwa-mobile-performance.md](pwa-mobile-performance.md) | 14（PWA-01~14；PWA-13/14 为 2026-12-23 残余收口 Task 18 补——真离线失败面与字体/主题组合、移动三格式首帧与堆预算） | BUG-06、BUG-15、BUG-16、BUG-24、BUG-26 |
| **合计** | 10 份 | **134**（报告 106 测试点 + 续编 SHELL-14/SHELL-15/CMP-16~21/BIN-11/BIN-12~19/HL-12/MEDIA-13/MEDIA-14~23） | BUG-01~BUG-26 全部 26 条 |

域排序沿用源报告 §8 附录顺序；场景编号一律沿用报告测试点编号。首轮 10 域之外，后续特性 spec 驱动的域文档同落本目录（场景编号自成体系、与首轮测试点编号不连续，各域文档第 1 节载明 spec/plan 出处与现状脚本，体例同为「目的与来源 / 场景清单 / 验收行为 / 环境与数据」），不并入上表口径。

### 2.1 特性域文档（spec 驱动续编）

本轮测绘差距落库（2026-11-03）新增/补节的六域，2026-11-04/07 五计划流水线与 2026-11-07 残余批的新特性补强新增的八域，以及 2026-11-19 e2e 补强批新增的八域：

| 域 | 文档 | 场景编号 | 来源 spec |
| --- | --- | --- | --- |
| 渲染器自选与内容探测（更多渲染器/签名改派/编码精判） | [renderer-picker-signature-encoding.md](renderer-picker-signature-encoding.md) | OWM-01~07、SIG-01~04、ENC-01~07（ENC-03~07 续编；ENC-07 chardet 白名单语言 2026-12-23 补） | 2026-10-28-renderer-picker-signature-encoding-design.md |
| 侧栏多根与壳层动作（源头行/空态引导/徽标消歧） | [sidebar-shell-actions.md](sidebar-shell-actions.md) | SRC-01~08（FTSRC-01~04 既有域另收） | 2026-10-31-sidebar-roots-design.md |
| 图标主题与 Open VSX 通道 | [icon-themes-openvsx.md](icon-themes-openvsx.md) | ICON-01~12、OVX-01~13（OVX-05 迁移 helper 下发；OVX-06~11 真实插件；ICON-11/12 + OVX-12/13 为 2026-12-23 残余收口批补——vsix 直导错误面/reload 持久、vsix 直链与拒绝面、元数据异常/原子回滚） | 2026-10-31-icon-themes-design.md + 2026-12-21-e2e-real-resource-coverage-design.md |
| 代码大纲与右面板切换 | [code-outline-panel-switch.md](code-outline-panel-switch.md) | OUT-01~10 | 2026-10-31-code-outline-panel-switch-design.md |
| Git 信息面板 | [git-panel.md](git-panel.md) | GIT-01~14（GIT-13 `.git` 文件形态：worktree gitdir 指向子树外保守负例 2026-12-21 补 + 子树内 gitdir 实体正例 GIT-13/正 2026-12-22 D1 补；GIT-14 远端来源 Git 面板 × SSE changed 实时刷新 2026-12-22 补；直连 S3/DAV/Git 来源 Git 段显隐由 GITX-48 承接 2026-12-22） | 2026-10-31-git-panel-design.md |
| 图表官方服务器档与 kroki 回落（diagram 域续编） | [diagram-server-kroki.md](diagram-server-kroki.md)（既有文档补节，不新建） | DSV-07a/07b、08~10、DM-13（07 = DM-11/12 落库承接拆行；DM-13 = DIA-CHAIN-01 md 围栏 math 失败终态） | 2026-10-23-renderer-lang-override-markpad-alignment-design.md §8 + 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §9.3 |
| file-viewer 桥接渲染器跨边界（嵌套附件回流/远端 R1/确认门/归档条目/CDN 资产失败收口/生命周期：销毁·SSE 重渲染·512MB 默认门·检索降级） | [file-viewer-foreign-bridge.md](file-viewer-foreign-bridge.md) | FOM-NEST-01~05、FOM-REMOTE-01、FOM-CONFIRM-01、FOM-ZIP-01、FOM-CDN-01、FOM-SHP-01、FOM-LIFE-01~04（14；FOM-LIFE 2026-12-23 补） | 2026-11-04-file-viewer-integration-design.md §6.1/§6.3/§6.4 + 计划 3/4（fv-plan3-foreign-wave1、fv-plan4-foreign-wave2） |
| 另存为管线与下载确认门（picker-first 顺序/无 FS Access 降级/取消语义/tee 降级面） | [save-as-pipeline.md](save-as-pipeline.md) | SAV-PROBE-02、SAV-DONE-CLOSE-01、SAV-CANCEL-PUMP-01、SAV-CANCEL-RENDER-01、SAV-PICKER-CANCEL-01、SAV-PICKER-FIRST-01、SAV-NOFSA-01、SAV-NOFSA-CONF-01、SAV-LOCAL-NOFSA-01、SAV-NORANGE-01、SAV-CONF-EQ-01、SAV-CONF-EQ-CTRL-01、SAV-CONF-UNKNOWN-01、SAV-CONF-LOCAL-01、SAV-CONF-KEY-01、SAV-CONF-KEY-02、SAV-MENU-CONF-01、SAV-MENU-CONF-02、SAV-MENU-STATUS-01、SAV-DISABLED-DIR-01、SAV-DISABLED-ERR-01、SAV-DEGRADE-WRITABLE-01、SAV-DEGRADE-WRITE-01（23） | 2026-11-04-file-viewer-integration-design.md §6.4 + 计划 2（fv-plan2-bridge-datasource） |
| pdf Range transport 补强（本地 1MB 阈值两侧读形态/memo 记忆/进度卡缺席断言/M1 失败收口；PDF 内搜索跨页精确计数/大小写开关/缩放后重搜） | [pdf-range-transport.md](pdf-range-transport.md) | PDFX-LOCAL-01~02、PDFX-MEMO-01~05、PDFX-CARD-01~02、PDFX-M1-01~02、PDFX-FIX-01（12）；域正主 PDF-RANGE-08~10 搜索锚 + PDF-RANGE-11 加密 PDF 错误面（2026-12-23 补，同文件 b-pdf-range.spec.ts；11 用 inline 加密夹具不受夹具门禁） | 2026-11-04-file-viewer-integration-design.md §6.6（决策⑫）+ 计划 5（fv-plan5-pdf-range）+ 2026-12-22 残余收口批 Task 15（M-E5/M-E2） |
| SW 运行时缓存路由与换版清理（URL→缓存族归属/产物层路由表/配额逐出/旧 REV 清理/同源与跨域 CDN 档 grammar 均命中 vv-grammars- 族——L9 已修，原「跨域不命中」锚随 3bb4ab9 翻转 + 换版本地数据保持） | [sw-runtime-cache.md](sw-runtime-cache.md) | SWR-ROUTE-01~13/16/17、SWR-TABLE-01~03、SWR-MIRROR-01、SWR-EXP-01、SWR-CLEAN-01~03、SWR-DATA-01~02、SWR-AUTO-01（27；SWR-DATA-02/SWR-AUTO-01 为 2026-12-23 残余收口 Task 18 补——换版四件数据保持+precache 单份 / autoUpdate 自动 reload 接管） | 残余 A7/A8（2026-11-07，commit 5694d93）+ L9 CDN 档 grammar 入缓存（2026-11-29，commit 3bb4ab9）+ `apps/web/vite.config.ts` runtimeCaching/genSwCleanup + `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §10.2（P5 组三 SW 产物层） |
| SSE 变更后 size 回填（≤1MB 失效域/回填失败回落/多 tab 分组/缩小面/手动刷新通道/autoRefresh 运行期/watch-error 提示/路径过滤与目录 tab 全店刷新） | [sse-size-backfill.md](sse-size-backfill.md) | STR-NEST-01、STR-BACKFILL-01~03、STR-SHRINK-01、STR-CHANNEL-01、STR-AUTO-01、STR-WATCH-01、STR-FILTER-01、STR-CROSS-01~03、STR-DIRECT-01、STR-TREE-01（14；STR-CROSS/DIRECT 为 D8 补、STR-TREE-01 为 2026-12-23 残余收口 Task 18 补——树重建展开态复位用户语义） | 残余 A1（2026-11-07，commit e8bbdd6）+ plan-e2e-strengthen 工作流 STR 域 focus 段 |
| 图表文件渲染器 29 型铺开（本地/npm/wasm/CDN/kroki/官方各档 + 大小门/单跳失败文案/sanitize + 在飞守卫 view 腿/文件域主题重画） | [diagram-file-renderers.md](diagram-file-renderers.md) | DIA-LOCAL-01、DIA-KROKI-01~02、DIA-C4-01、DIA-CDN-01、DIA-SIZE-01、DIA-SRC-01、DIA-SAN-01、DIA-SERVER-01、DIA-OFFICIAL-01、DIA-X-06、DIA-X-10（12 场景编号 → 37 个 test；X-06/X-10 原排除项 2026-12-23 升格） | 2026-11-04-file-viewer-integration-design.md §5.1/§5.2 + 计划 1（fv-plan1-hygiene-diagram-file）+ 2026-12-22 残余收口批 Task 15（M-D9） |
| 扩展名绑定与抢占秩序（绑定清单一致性/签名改派绕行/探测链尾兜底/补空位扩展名/嵌套归档深度门） | [extension-bindings.md](extension-bindings.md) | BND-01~10（10） | 2026-11-04-file-viewer-integration-design.md §4（批次一卫生批）+ 计划 1（fv-plan1-hygiene-diagram-file） |
| 路径规范化与穿越防御（bridge sibling 解析/markdown 相对图越界拒绝与缺失/超限/MIME 三降级/嵌套附件名合成/归档条目穿越面） | [path-normalization.md](path-normalization.md) | PAT-01~12（12；PAT-10~12 相对图片缺失 404 / >20MB / MIME 嗅探 2026-12-23 补） | 残余 A4（2026-11-07 残余清理批一，commit 9471efd）+ 本轮测绘 PAT 域缺口清单 + 2026-12-22-residuals-closure §6.2 M-B5 |
| 用户反馈八项验收（代码自动换行/手机 PDF 适宽/pptx·docx 默认渲染器/旧浏览器 PDF/默认渲染器设置/平板段右栏折叠/图片拖动平移） | [user-feedback-2026-11-09.md](user-feedback-2026-11-09.md) | UFB-01a~e、UFB-02a~c、UFB-03a~b、UFB-04、UFB-04b、UFB-05、UFB-05b、UFB-06、UFB-06/csv、UFB-07a~c、UFB-08a~d（23） | 2026-11-09 用户反馈（无 spec，根因与修复对照见文档 §2） |
| Git 远端直连 store 与凭据库（GitHub/GitLab 直连：截断防线四处、prefix 下钻与回补、raw→blobs 兜底、分页退化、凭据三级匹配与轮换/删除生命周期、响应形态异常四缝） | [git-direct-stores.md](git-direct-stores.md) | GITX-01~31、GITX-32~42、GITX-45~48（46 编号；GITX-48 直连来源 Git 面板三态 = S-E4 补锚 2026-12-22） | 2026-11-19-e2e-strengthening.md §3.1 |
| CDN 档位预设与校验面（unpkg/cn 预设档 URL 形态、切档生效时机、版本解析信息面与缓存、engines/foreign/多基输入校验、脏 localStorage 归位、非法 custom 值回落缺省 base、foreign 自定义域真资产成功面/全阻断双向） | [cdn-profiles-ext.md](cdn-profiles-ext.md) | CDPX-01~13、CDPX-14~19、CDPX-20~21（21 编号；20/21 B-40 补锚 2026-12-23） | 2026-11-19-e2e-strengthening.md §3.2 + 2026-11-12-cdn-packages-and-presets-design.md §3.2 |
| grammar 资产分层链的多基合并与跳层（同源层与 CDN 层 first-wins 成对计数、中间层跳层后续层、三基合并、串行到达序） | [grammar-multi-base.md](grammar-multi-base.md) | GRF-09~12（4，续 GRF- 段） | 2026-11-19-e2e-strengthening.md §3.3 |
| 代码高亮引擎降级两态与 compute 路由四条短路分支（远程 tree-sitter 兜住 / 显式 remote 失败错误卡 / auto 回退 hljs / policy=local / 语言未宣告 / 别名命中 / 来源无服务端 path / 服务端无 compute 能力 / MetaPanel 排序 / >2MB 远程懒 chunk 路由 / 真实注入嵌入高亮） | [render-engine-degrade.md](render-engine-degrade.md) | ENG-RM-01/02、ENG-RF-01/02、ENG-MP-01、ENG-PC-01、ENG-AD-01、ENG-AL-01、ENG-SP-01、ENG-CP-01、ENG-INJ-01/02（12；ENG-INJ C-B6 补锚 2026-12-23） | 2026-11-19-e2e-strengthening.md §3.4 + 2026-11-12-code-renderer-engine-fixes-design.md §4 + 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §9.1（P4 组二渲染管线）+ 2026-12-22-residuals-closure-design.md §6.2（C 簇） |
| Markdown 外链媒体放行面 + 相对链接跨 store 面（AV 扩展名分流、srcset 双分支、会话免确认的图片回填与 AV 元素替换两分支、跨 store 同名路径不接管、外链 `<a>` 真实点击原生导航） | [markdown-external-media.md](markdown-external-media.md) | MDX-04~07、MDL-05/06（6 编号；MDX- 续段 + MDL-05 跨 store 同名路径——MDL-01~04 无域文档行，不在本行计；MDL-06 外链真实点击 2026-12-23 补） | 2026-11-19-e2e-strengthening.md §3.5 + 2026-11-12-markdown-links-and-external-images-design.md §3.1/§6 + 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §9.2 + 2026-12-22-residuals-closure-design.md §6.2 M-B6 |
| S3/DAV 直连挂载链（失败重试、path-style 与虚拟主机、prefix 语义、三族错误文案、prefix 变更清理、分页页数上限、无续传 token 静默终止、DAV 记录删除链） | [mounts-direct-stores.md](mounts-direct-stores.md) | MMX-01~09、MMX-10~16、MMX-18~20（19 编号） | 2026-11-19-e2e-strengthening.md §3.6 + 2026-10-19-directory-mounting-design.md §4/§5 |
| zen 非 toggleZen 退出路径与 601–900px / ≤600px 断点几何（LZ-30 zen×浮层 Esc 矩阵续 2026-12-21；LZ-31 窄视口抽屉×overlay 2026-12-22；LZ-32~34 抽屉遮罩/点外关闭/Esc 浮层→抽屉→zen 链 2026-12-23 D7 P-C4） | [shell-zen-breakpoints.md](shell-zen-breakpoints.md) | LZ-16/17/19/21/22/23、LZ-24~29、LZ-30~35、mLZ-07（19 编号，续 LZ- 段；LZ-35/mLZ-07 为 2026-12-23 残余收口 Task 18 补——zen×HTML 沙箱/代码大纲、mobile 天然 coarse × zen 显式锚） | 2026-11-19-e2e-strengthening.md §3.7 + 2026-11-12-shell-toc-and-collapse-design.md + 2026-12-22-residuals-closure-design.md §6.1 D7 |
| 字体预设源矩阵（npmmirror 中文源一键添加、403 失败形态的自然语义、源矩阵契约、LXGW URL 形态）+ 真实字体生效（FNT-21~26，2026-12-21 补）+ 上传格式矩阵（FNT-27，2026-12-23 补） | [fonts-preset-sources.md](fonts-preset-sources.md) | FNT-12~15、FNT-16~20、FNT-21~27（16 编号，续 FNT- 段） | 2026-11-19-e2e-strengthening.md §3.8 + 2026-11-12-cdn-packages-and-presets-design.md §3.3 |
| 源级错误常驻留痕面（树源行错误徽标 + 行内详情块可复制、恢复后徽标消失、挂载行状态列常驻；源级重试钮 L3 与节点级常驻面 L8 已并入——TSE-06/07；重试失败详情自动重开 C5 已并入——TSE-08） | [source-error-surface.md](source-error-surface.md) | TSE-01~09、TSE-12、TSE-15（11） | 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §7（P2 常驻错误面）+ 计划 Task 14 + L1-L9 收官批 L3（commit c1b2926）/ L8（commit 615e150+0215f0c）+ 候选 1-6 批 C5（2026-11-29 计划 Task 5） |
| 壳层目录视图（左栏树\|目录切换器、目录视图装配件、zen 目录入口、目录视图零污染） | [shell-toc.md](shell-toc.md) | TOC-01~07、TOC-08~11、mTOC-01~03（14 编号，续 TOC- 段） | 2026-11-12-shell-toc-and-collapse-design.md + 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §8.1（P3 组一壳层缺口）+ 计划 Task 16 |
| 触屏适配档案（auto/touch/desktop 三态、档案常显与加大目标、中缝把手热区升档 24px、滚动箭头 24×24、触屏档案 × zen、触屏真实手势：把手拖宽/tab 指针拖排/长按菜单/pointercancel 清理/失连自愈） | [touch-profile.md](touch-profile.md) | TP-01~07、TP-08~09、TP-10、TP-11~15、TP-16（16 编号；TP-11~15 为 2026-12-23 残余收口 D9 补 + 评审 F3 钉腿，TP-16 为同批 Task 18 补——状态栏 ≤600px 档 40px 让位 + 右浮钮 ≥40） | 2026-11-12-touch-profile-design.md + 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §8.2（P3 组一壳层缺口）+ 计划 Task 18 + 2026-12-22-residuals-closure-design.md §6.1 D9 |
| 设置中心（十四组导航与组序守恒、草稿双视图、导入导出、存储管理（八分类）、关于分节、键盘焦点） | [settings-center.md](settings-center.md) | SC-01~09、SC-10~19、SC-20~21、SC-22~23、SC-24、SC-26、SC-29~34（32 编号，含 SC-06/2；SC-32~34 嵌套校验/多组放弃/导入负路径 2026-12-23 补，SC-09 扩 IDB 种子） | 2026-10-19-settings-center-design.md + 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §8.3（P3 组一壳层缺口）+ 计划 Task 19/20 |
| i18n 语言与 chrome 面（locale 切换管线 + en locale 无汉字扫描：设置中心 14 组逐组扫（含「打开方式」组）/ 融合菜单 + tab 管理面板 / 错误卡 + 降级卡 / 动态设置错误面与动态设置态） | [i18n-locale.md](i18n-locale.md) | I18N-01~25（26 编号段——I18N-25 为 2026-12-23 补的六面动态设置态，含既有 I18N-01~05 收册、I18N-22 补录、I18N-24 续编） | 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §8.4（P3 组一 i18n 缺口）+ 计划 Task 25 |
| VSCode 扩展 webview 侧冒烟（产物 chunk 全 200 / 就绪握手 / 渲染面与动态令牌 / 目录面板 / 引擎徽标 / 相对链接与外链往返 / 大文件闸） | [vscode-webview-smoke.md](vscode-webview-smoke.md) | VSW-01~08（8 编号） | 2026-11-20-e2e-defect-closure-and-gap-fill-design.md §11.2（P6 组四 vscode e2e）+ 计划 Task 35 |
| 真实资源验证域（真实 OpenVSX 插件 / 真实字体生效 / 真实源码 tree-sitter 与 CDN 语法包 / 真实媒体 URL 源 / 真实组合） | [real-resources.md](real-resources.md) | OVX-06~11（OVX-05 迁移）、FNT-21~26、TSS-01~05、RRL-01~04、COMBO-01、MRK-COMBO-01（23 编号） | 2026-12-21-e2e-real-resource-coverage-design.md |
| 全页可达性 axe 扫描域（wcag2a+wcag21a 零违规 + AA 对比度扩展：空壳/md/code/面板/设置中心十四组/错误面/动态弹层/en+dark） | [a11y-axe.md](a11y-axe.md) | A11Y-01~18（18 编号；A11Y-16~18 AA 对比度/动态弹层/en+dark 为 2026-12-23 补，A11Y-16 首捕真缺陷已修 3029a810） | a11y 重构 spec Task 2 + 2026-12-21 真实资源补强批（A11Y-15） |
| 功能点覆盖矩阵（非场景域；六簇 335 FP 台账 + 组合矩阵 + 残余缺口，目标 ≥95%） | [coverage-matrix.md](coverage-matrix.md) | 335 FP（**终值** covered 330 / partial 3 / gap 0 / excluded 2；核心覆盖 333/333 = 100.00%；严格 covered-only 330/333 = 99.10%；2026-12-23 终算——Phase 1 批 6 条 gap 与 14 条 partial 翻账后 §2 行全量重算，§4.2 清零、§4.3 真残余收敛；逐批中间值见矩阵 §1.2） | 2026-12-21-e2e-real-resource-coverage-design.md §5 |
| `?token=` URL 引导交换（既有 app-shell-sources.md 补节；同步剥离/Bearer 交换/lastServer 登记/泄漏面零 token/错误链/reload 恢复接管） | [app-shell-sources.md](app-shell-sources.md) §2.1 | TKN-01~04（4 编号） | 2026-12-22-residuals-closure-design.md §6.1 D3（修 spec-deviations #2） |
| GPL 可选 CAD / 3D 渲染器（opt-in 设置、整包 manifest 契约、真实可选包 + demo 站样例渲染） | [gpl-renderers.md](gpl-renderers.md) | GPLR-01~12（夹具，CI 恒跑）、GPLR-20~24（真实包 + 真实样例，本地条件跑、缺包/离线 skip） | 2026-12-29-gpl-optional-cad-3d-renderers-design.md + 2026-12-30-gpl-renderers-test-completion-design.md |

上表 file-viewer 五计划流水线与 2026-11-07 残余批的八行来自两个来源批次：2026-11-04/07 的 file-viewer 五计划流水线（计划 1~5，spec `2026-11-04-file-viewer-integration-design.md`），以及 2026-11-07 残余批的新特性补强（残余 A1/A2/A4/A7/A8 等已落库修复的回归锚）；两批文档编号自成体系、与首轮测试点编号不连续，各文档第 1 节载明 spec/plan 出处与现状脚本。

上表末八行来自 2026-11-19 e2e 补强批（plan `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.1~§3.8 的八域落点表；各域文档头注另载所涉 design spec 与门禁复核补面），编号段自成体系（GITX-/CDPX-/GRF-（续 09）/ENG- 子段/MDX-（续 04）/MMX-/LZ-（续 16）/FNT-（续 12）），与首轮测试点编号不连续；各文档第 1 节载明 spec/plan 出处、现状脚本与编号段续接关系。

表末 `TSE-` 一行来自 2026-11-20/21 e2e 缺陷收官批的 **P2 常驻错误面**（spec `2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §7 + 计划 Task 14）：新起编号段 `TSE-`（Tree Source Error，与既有 `SRC-` 段不混用），钉红线 I「绝不静默截断」的**常驻承载**面——树源行错误徽标 + 行内详情块（可复制），以及挂载行状态列的持久化留痕。

表末 `TOC-` 一行来自 2026-11-20/21 e2e 缺陷收官批的 **P3 组一壳层缺口**（spec `2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.1 + 计划 Task 16）：**新建域文档**（该域此前散在既有 spec 里、无域文档），收录既有 TOC-01~07 / mTOC-01~03 与本轮新增的 TOC-08~10（左栏视图零污染：目录条目数随源换 / 切文件后目录视图保持且树 hidden 保留实例 / 切回树后目录卸载）。TOC-08~10 的落定过程**暴露并修掉一处产品缺陷**（切文件时左栏目录视图被目录数据的瞬时空态静默踢回树视图）——修法与断言翻转面见该文档 §3.1。**TOC-11 为 2026-11-22 追加**（渲染失败通道）：切到渲染失败（读失败 → 错误卡）的 tab 后左栏须归位树视图——修复前该分支无目录空态上报 → 左栏滞留在空目录视图且回不去树视图（死胡同）——修法与断言翻转面见该文档 §3.1 末条与 §3.3 第 3 条。

表末 `TP-` 一行来自同一批的 **P3 组一壳层缺口**（spec `2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.2 + 计划 Task 18）：**新建域文档**（该域此前散在 `b-touch-profile.spec.ts` 里、无域文档），收录既有 TP-01~07（触屏档案三态切换 / 档案常显 / 加大目标 / matchMedia 热更新）与本轮新增的 TP-08/09（触控目标断言）：TP-08 把标签栏滚动箭头 `.vv-tabbar-arrow` 的 **24×24 钉成现状锚**（用户裁决 5：只扩 `.vv-colhandle`，箭头放大会溢出/盖行），TP-09 钉中缝把手 `.vv-colhandle` 在触屏档案下热区 **6px → 24px**（WCAG 2.2 AA 2.5.8 底线档，视觉线宽不变）且强制桌面档仍 6px 的双档对照。TP-09 **限 chromium project 断**——把手只在 ≥901px 段可见，mobile 375px 下恒隐（理由与翻红路径实测见该文档 §2.1/§3.1/§3.3）。

表末 `SC-` 一行来自同一批的 **P3 组一壳层缺口**（spec `2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.3 + 计划 Task 19/20）：**新建域文档**（该域此前散在 `b-settings-center.spec.ts` 与 `b-settings-center-deep.spec.ts` 两个 spec 文件里、无域文档），收录既有 SC-01~19（十四组导航骨架 / 草稿双视图 / 应用订阅链 / 导入导出 / 脏态关闭三选 / 存储**八分类**矩阵（含 `icon-themes`「导入图标主题」）/ 关于分节 / 性能锚；SC-29/30 见上表行）与本轮新增的 **SC-20/21（设置中心组序守恒）**：SC-20 钉「左导航 `data-gid` 序列 = e2e 期望清单，且切组与切 en locale（**关闭并重开面板**——组名是挂载期取值）后恒等」，SC-21 钉「期望清单与产品 `data-gid` 一一对应、无重复无缺漏、**来源独立于产品实现**」。配套的 SC-01 翻转面（组序断言由手写中文组名数组改为 `data-gid` 稳定 id 序列——用户裁决 6）与两条新增断言的**实测翻红探针**见该文档 §3.1/§3.2/§3.3。

表末 `I18N-` 一行来自同一批的 **P3 组一 i18n 缺口**（spec `2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §8.4 + 计划 Task 25）：**新建域文档**（该域此前散在 `b-i18n-locale.spec.ts` 里、无域文档），一并收册既有 **I18N-01~05**（locale 切换管线：默认 zh-CN / 切 en 即时翻英 / reload 持久化 / 切回 zh-CN / 减少动效三态）与本轮新增的 **I18N-06~10（en locale chrome 面）**：I18N-06 钉「设置中心**十四组**逐组扫（`data-gid` 定位）零汉字」（**含 `renderers`「打开方式」组**——该组渲染器 label 族已于 2026-11-21 在 apps/web 装配层键化，见下段），I18N-07 钉「融合菜单首层 + 三个子菜单 + `Alt+W` tab 管理面板零汉字」，I18N-08 钉「失败渲染（截断 SVG）→ 错误卡整面零汉字」，I18N-09/10 钉「降级卡（超大输入降级为源码视图）整面零汉字」与「错误卡动作钮上的渲染器 label 取 en 目录值」——本轮 i18n 化面 = **错误卡族 + 内置渲染器 label 族**，其余包内中文族仍属遗留 L1（边界见该文档 §3.1）。CJK 判定只算**汉字**（不含 `＋` / `…` / `·` 等全角符号），白名单按**元素选择器**排除（不做字符串黑名单），扫描用 `innerText`（不含 `<style>` 内容）——扫描型断言的**实测翻红探针**（八处注入点）与白名单登记见该文档 §2.1/§3.3。

**渲染器 label 族的键化（2026-11-21 追加）**：内置 9 个渲染器（code / html / image / av / docx / xlsx / pptx / hex / archive）的 label 此前是包内中文字面量（`'代码/文本'` / `'Word 文档（简化视图）'` 等）→ en locale 下「打开方式」组下拉与错误卡动作钮恒含汉字，该组此前只能跳过不扫。现按既有 `FOREIGN_LABEL_KEYS` 先例键化：`apps/web/src/lib/rendererLabels.ts` 给出 9 个渲染器 id → `viewer.renderer.*` 目录键映射，渲染器对象经 `get label()` getter 派生（读取时刻求值 → locale 切换即生效），包装点在 `apps/web/src/lib/viewer.ts` 的 `registry.install` 装配处；**包内中文字面量保留为包独立消费的缺省**（依赖方向不反转）。**故 `renderers` 组不再跳过、未扫组清空**（用例常量 `UNSCANNED_GROUP_IDS` 为空集），I18N-06 改为十四组逐组扫并另加「候选 label 取 en 目录值」的正断言防空断言。

表末 `VSW-` 一行来自同一批的 **P6 组四 vscode e2e**（spec `2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §11.2 + 计划 Task 35）：**新建域文档 + 该 package 的首个 e2e 装置**——VSCode 扩展 webview 侧此前**零黑盒覆盖**（`main.ts` / `assemble.ts` / `toc.ts` / `highlight.ts` / `links.ts`），本域以独立 playwright config（双根 URL 静态伺服：产物根 + 夹具根；夹具页以绝对路径引 `/main.js` 固定 chunk 解析基准）补上首个冒烟：VSW-01 钉「产物面零 4xx/5xx + **chunk 请求 > 0 且全 200**」（chunk 404 会被误判成「webview 侧渲染成功」），VSW-02~05 钉握手/渲染面/目录/引擎徽标，VSW-06/07 钉相对链接与外链的宿主往返，VSW-08 钉大文件闸。**覆盖面严格限定 webview 侧**（宿主侧需真 VSCode API，不覆盖）；该域**不计入** `apps/web/e2e` 的 files 计数（独立 config），`apps/vscode/dist/webview` **不进**全局 `CONSUMER_SURFACES`（改由 CI job 就地断言产物面在位）。VSW-06 首跑即红并**修掉一处产品缺陷**（`main.ts` 宿主消息路由漏 `file-stat` 一型 → 相对链接存在性探测悬空 → 点击零反馈；修法与断言面见该文档 §3.1）。

**2026-12-21 真实资源 / 覆盖补强批落点**：新增域文档 [real-resources.md](real-resources.md)（OVX-05 迁移 + OVX-06~11 / FNT-21~26 / TSS-01~05 / RRL-01~04 / COMBO-01，真实 URL 表 + 不提交声明 + 缺陷修复 SHA）、[a11y-axe.md](a11y-axe.md)（A11Y-01~15）与 [coverage-matrix.md](coverage-matrix.md)（六簇 335 FP 台账、核心覆盖率 97.90%（2026-12-22 簇 5 补强 + 终审复核 + Task 16 余量补强：covered 257 / partial 69 / gap 7 / excluded 2，核心 326/333 = 97.90%，严格 covered-only 257/333 = 77.18%）、组合矩阵、残余缺口）；既有域文档同步续编：`icon-themes-openvsx.md`（OVX-05 迁移/06..11）、`fonts-preset-sources.md`（FNT-21~26 + single URL 订正）、`code-highlight-degrade.md`（TSS-01~05）、`shell-zen-breakpoints.md`（LZ-30）、`settings-center.md`（SC-29/30 + 八分类订正）、`i18n-locale.md`（I18N-22/24）、`tab-actions-enrichment.md`（TAX-11~13）、`theme-system.md`（THEME-08）、`markdown-html-docs.md`（MD-18 / EXP-COMB-01）、`pwa-mobile-performance.md`（PWA-10~12）、`sse-size-backfill.md`（STR-AUTO-01 / STR-WATCH-01）、`git-panel.md`（GIT-13）、`renderer-picker-signature-encoding.md`（ENC-03~05）。

**2026-12-22 簇 5 缺口补强落点（该轮中间值；Task 16 后终值见下段）**：`coverage-matrix.md` 重算（P-B9/P-C4/P-E5/P-G6 gap→partial；终审 6 条 covered→partial 后 covered 256 / partial 67 / gap 10 / excluded 2，簇 5 核心 51/53 = 96.23%，总核心 323/333 = 97.00%，严格 covered-only 256/333 = 76.88%）；`sw-runtime-cache.md`（SWR-DATA-01 换版本地数据保持）、`shell-zen-breakpoints.md`（LZ-31 窄视口抽屉×overlay）、`touch-profile.md`（TP-10 触屏档案×zen）、`sse-size-backfill.md`（STR-FILTER-01 路径过滤+目录 tab 全店刷新）；`fonts-preset-sources.md` addPreset 锚行号订正 `:153→:201`。

**2026-12-22 残余收口批落点（D3）**：既有首轮域文档 `app-shell-sources.md` 补 §2.1 续编节（新编号段 `TKN-`，`?token=` URL 引导交换 TKN-01~04——同源剥离/跨源 `?server=`/错误 token 401 链/reload 会话恢复接管，泄漏面四扫：非 document 请求 URL/console/全 DOM 序列化/存储 dump）。落库即解除 `docs/spec-deviations.md` #2（`?token=` URL 引导交换未实现，2026-10-08 首轮裁决的维持项）；与 restore 快照恢复的并发仲裁实测钉形（连接后到常态 + 连接先到 merge 兜底）见该文档 §2.1。

**2026-12-23 残余收口批落点（D9，Task 8）**：`touch-profile.md` 续编 TP-11~15（触屏真实手势——CDP touch 把手拖宽 clamp/落盘/reload、tab 指针拖排原位拒/区尾受理/越区回弹、长按菜单互斥含 pending slop 容忍腿、pointercancel 清理、失连自愈；P-E4 gap→covered，溢出条受理门让位 SCRL-08 滚动语义的裁决与 Chromium pan 认领判据实证见该文档 §3.4）；`markdown-html-docs.md` 新 §13 续编 LE-13~15（灯箱双指 pinch/抬一指接续平移/宿主不滚、多渲染实例 owner 隔离；P-H4 pinch gap→covered、M-C3 partial→covered；**灯箱长按登记非目标**——产品无对应菜单，理由在 §13 注）；新增共享 CDP 触摸装置 `apps/web/e2e/touch.ts`（helper 形态可跨 spec 导入，探针实证语义载头注）。矩阵重算归收口批终段。

**2026-12-23 残余收口批落点（D12，Task 19 T 簇 partial 补锚）**：T 簇 12 条 partial 逐条补锚——`settings-center.md`（SC-32 嵌套节校验 / SC-33 多组同改整体放弃 / SC-34 导入负路径三型、SC-09 扩 IDB 四 store 种子；T-SC3/5/8/12）、`theme-system.md`（THEME-09 导入校验其余错误面；T-TH10）、`fonts-preset-sources.md`（FNT-27 上传格式矩阵 ttf/otf/woff + 损坏文件；T-FN5）、`icon-themes-openvsx.md`（ICON-11/12 vsix 直导错误面与 reload 持久、OVX-12/13 直链形态/拒绝面/元数据异常/原子回滚；T-IC4/8/9）、`i18n-locale.md`（I18N-25 en 动态设置态六面；T-I18N5）、`a11y-axe.md`（A11Y-16~18 AA 对比度 / 动态弹层 / en+dark；T-A11Y3——**A11Y-16 首捕真缺陷已修 `3029a810`**：存储禁用行行级 opacity 混底 < AA，文本弱化改 token）、`tabbar-menu.md`（MEN-06 菜单主题 ✓ ↔ 设置中心联动双写；T-TB4）。矩阵 §2 T 簇 12 行翻 covered（§1.1 计数重算归 Task 20 收口）。

首轮之后落库的其余特性域文档（cdn-diagram-engines、code-scan-resilience、error-card-open-as、filetree-src-remove、grammar-spa-fallback、io-degrade-matrix、jsonl-degrade-chain、multiroot-file-channel、override-lang、quickopen-multisource、susp-verification、tab-actions-enrichment、workspace-enrichment）：出处与编号段见各文档头注与 §2 场景清单，不在此重复转录。

跨域归属说明（按各域文档第 1 节口径）：

- **BUG-04 / BUG-05 / BUG-06 / BUG-07** 为跨域合并条目，在多个域文档各有一节「本域视角」的验收小节；根因全貌以报告 §5 对应条目为准。
- **BUG-16** 主体在 pwa-mobile-performance（PWA-08）；binary-hex-archive 第 3 节单列其 hex 视图跨域回归验收，本域矩阵行不计。
- **BUG-08 / BUG-25 / BUG-26** 为 unconfirmed（BUG-25、BUG-26 复核判误报/不可复现，报告 §1.2），对应场景文档已标注；处理方式见第 4 节。

## 3. 使用方式

### 3.1 手工黑盒执行

1. **环境准备**（报告 §2.1/§2.2，各域文档第 4 节均有转录）：
   - 前置执行 `pnpm gen:grammars`（偏差 #10 强制前置：grammar wasm 资产不入库、构建期生成）；
   - 构建前端 production build 与 release 二进制；**GRF 域（grammar SPA-fallback/layers）用例需 CDN 注入产物：本地构建用 `pnpm --filter web build:e2e`（与 CI 同参 `VV_GRAMMAR_CDN`，2026-10-16 裁决档②）**——忘走它时 GRF-01/02 假红即构建注入守卫报警；
   - 主实例：`vviewer serve --root .temp/e2e-data --web-dist apps/web/build --port 8391 --compute`，`/api/health` 应返回 `capabilities=["file-server","compute"]`；
   - 测试数据按各域文档第 4 节的清单与构造规格重建于 `.temp/e2e-data/`；server-file-service 域需按其 §4.1 实例矩阵另起辅助实例。
2. **逐场景执行**：每份域文档第 2 节为场景清单表（编号 | 前置条件 | 步骤 | 期望 | 关联缺陷），按行执行；「期望」列中「修复后验收判据」与「实测现状」并存时，以实测现状核对环境是否与报告一致，以验收判据作为回归期望。
3. **断言与证据**：DOM 断言优先页内 eval；对 36 万 span 级超大 DOM 禁用 agent-browser 无障碍 snapshot（报告 §3.3：曾两次致渲染进程无响应，属工具副作用）；截图建议存 `.temp/e2e-artifacts/<域名>/`，复核截图存 `.temp/e2e-artifacts/verify/`，与报告口径一致。
4. **环境受限项**（执行前先读报告 §3.3 与 §7.1 的 10 项未覆盖范围）：headless 无法驱动 FS Access 原生对话框（SHELL-07 blocked）；合成拖拽的 `webkitGetAsEntry()` 恒为 null（真实文件夹拖拽未覆盖）；设备仿真不启用触摸（`maxTouchPoints=0`），触摸须 CDP `Input.dispatchTouchEvent` 且先经 `Emulation.setTouchEmulationEnabled` 开启；移动端/真机相关结论（BUG-19/25/26、hex 性能数字）以真机补测为最终定论。

### 3.2 后续 Playwright 脚本与场景编号的对应约定

仓库现自带套件位于 `apps/web/e2e/`（m1~m7、m3-search、mobile 共 9 个 spec + `drawer.ts`/`serverHarness.ts` 两个 helper；报告 §6 交叉验证轮：chromium + mobile 两项目，72 项 64 passed / 1 flaky / 7 skipped，与黑盒互补而非冗余——该套件未覆盖黑盒发现的主要缺陷面）。后续把本目录场景落成 Playwright 脚本时，约定：

1. **一域一文件，文件名带域前缀**：新脚本按场景编号前缀组织（`shell` / `hl` / `theme` / `md` / `fsearch` / `media` / `bin` / `srv` / `cmp` / `pwa`，如 `shell.spec.ts`），不得写入既有 m1~m7/mobile 文件，避免与现存用例口径混淆；公共装置复用 `serverHarness.ts` 等既有 helper。
2. **测试标题以场景编号开头**：`test('SHELL-11: j/k 逐行滚动、gg/G 跳顶底、Ctrl+P 快速打开', …)`，保证从测试名可直接反查场景文档第 2 节的对应行与报告原始结果。
3. **编号一一对应**：一个 test 对应一个场景编号；场景内含多个独立子断言时（如 SHELL-04 的成功/404/CORS 三场景），拆为多个用例并在标题中携带编号后缀（如 `SHELL-04/404`），不合并为无编号用例。
4. **缺陷场景的落法**：现状为 fail/partial 的场景，修复合入前以 `test.fixme` / `skip` 落占位并在标题或注释标注缺陷号（如 `test.fixme('BUG-03 …')`）；缺陷修复 PR 中转为正式断言，即第 4 节的回归验收。
5. **unconfirmed 场景**（SHELL-14、PWA-06 惯性项等）：先落探针用例按报告复现步骤复核证实现状，再决定转正式断言或关闭，不直接按报告原结论写断言（BUG-25/26 已被复核判误报/不可复现）。
6. **已知 flaky 区分（分诊谱系）**：套件/全量跑批失败时先与本清单比对区分，勿归为新缺陷。条目 = 场景号（spec:行）+ 失败形态 + 判据 + 登记日期；判据口径 = 空载复跑绿 / 基线绿——载荷敏感型仅在满载跑批现形，空载复跑绿即判 flaky、不追修：
   - `m3-search.spec.ts:107`（M3 搜索域）：mobile 项目「关闭后重开」的 `.vv-search-input` 焦点断言，预先存在的计时型 flaky（报告 §6）。判据：复跑绿。登记：2026-10-08（报告首轮即载）。
   - `PWA-08/2`（mobile 首帧预算采样，hex 场景）：hex 预算余量仅 ~35ms，持续脆性；载荷敏感，2026-11-27/28 两轮全量均现。判据：空载复跑绿。登记：2026-11-27 起现形、2026-11-29 终审修复波落库。
   - `FO-04`（foreign-office wasm 挂载链）：45s 挂载超时（wordperfect-wp6.wpd），载荷敏感；本机首见 2026-11-29 全量。判据：空载复跑绿（7.9s）+ 2026-11-19 基线绿。登记：2026-11-29。
   - `m6.spec.ts:240`（M6 域）：policy=remote 高亮执行位置断言，跨端不稳。判据：复跑绿（跨端不稳型，非产品缺陷）。登记：2026-11-29 全量。
   - `BUG-58` 回归锚 `t-pwa.spec.ts:550`（PWA/移动端域）：2026-11-29 全量跑批现形 flaky。判据：复跑绿。登记：2026-11-29。
   - `MC-14`（`b-md-corpus-markpad.spec.ts:147`，chromium + mobile）：批量渲染 `all_languages_test.md` 的 `.vv-markdown` 30s 可见超时；高载荷下渲染贴边（基线 18.4/18.8s，2026-12-22 全量首跑 30.6s、重试 24.5/27.0s，隔离复跑首跑亦超时、重试绿）。判据：重试绿 / 基线绿（载荷敏感型，宿主 load 高时现形）。登记：2026-12-22。
   - `MM-15`（`b-mounts-deep.spec.ts:538`，chromium）：S3 分页 `listReqs` 轮询期望 2 实收 4（多出一次 tree 列举链，偶发竞态）；判据：重试 #1 绿 + 隔离 `--repeat-each=5` 双 project 10/10 绿 + 基线绿（457ms）。登记：2026-12-22。
   - `OWX-05`（`b-error-card-open-as.spec.ts:452`，mobile）：「hex 阶段不应有全量 200」——恢复期 image 渲染器的全量读在点击前 dispatch（spec 自注「语义内行为，计量只看点击之后」），但计量按**响应到达时刻**采样：满载下该响应落到 `clickT` 之后被计入点击后窗口；重试 #1 绿。判据：隔离复跑 18/18 双 project 首跑即绿（21.9s；载荷敏感型，满载跑批现形）。登记：2026-12-23（final-full 全量首现）。
7. **helper 可跨 spec 导入、spec 之间不可互导**（2026-11-21 P5 组三订正）：**helper 文件**（不带 `.spec.` / `.test.` 后缀）可被多个 spec 导入复用——既有形态：`helpers.ts` / `drawer.ts` / `settings-center.ts` / `b-markdown-html-docs-helpers.ts` / `b-stream-resilience-helpers.ts`（SCAN/JVL/DEG 三域共用，见 `code-scan-resilience.md` §4.1）/ `sw-route-helpers.ts`（SW 产物层路由解析器，见 `sw-runtime-cache.md` §4.1）。**spec 文件之间不得互相 import**——spec 顶层即注册用例，跨 spec import 会重复注册并污染报告；该禁令由 eslint `no-restricted-imports` 守卫机器化（`group: ['**/*.spec', '**/*.spec.ts']` **双 glob**——本仓 import 一律无扩展名（`'./y.spec'` 形态），单 `**/*.spec.ts` 恒不命中；覆盖 `apps/web/e2e/**`、`apps/web/e2e-server/**` 与 `apps/vscode/e2e/**` **三个目录**），**已生效**（落地于 P6 计划 Task 38，commit 1bacfeb；实现见 `eslint.config.js:231-251`，规则置于 `patterns` 子对象内——`group` 非顶层选项，ESLint 10 顶层写法会直接崩 lint）。**helper 文件不带 `.spec.` 后缀 → Playwright 默认 `testMatch` 不收 → 不计入 `--list` 的 files 计数**（`tools/e2e-list-guard.mjs` 的用例守恒口径不受影响；本轮抽出前后实测 `--list` 的 **files 计数恒为 110**（2026-11-21 当时快照——该计数随 spec 增删变动，非承诺值），用例总数随各批任务增减——2026-11-21 SWR 域补两条后为 `Total: 2080 tests in 110 files`）。

## 4. 修复验收约定

- **唯一验收基准**：每条缺陷的修复验收以对应域场景文档**第 3 节「关联缺陷的验收行为」**为准。该节逐条给出「缺陷现状」（含报告证据与复核结论）与「修复后应有行为」（回归验收判据，含「回归不破坏」护栏项）；报告 §5 是现状事实的出处，场景文档第 3 节是可执行判据的出处。
- **跨域缺陷**：合并条目（BUG-04/05/06/07）与跨域回归条目（BUG-16）在多个域文档各有一节验收——根因修复验证以归属域为主（BUG-06 → code-highlight-degrade；BUG-16 → pwa-mobile-performance；BUG-04/05 → 各并入域按各自验收点核对），其余域的「本域视角」小节作为回归观察点，各域均须通过各自的验收项。
- **PR 标注**：修复 PR 应注明缺陷号与对应场景编号（如 `BUG-03 / SHELL-11`）；验收按第 3 节「修复后应有行为」逐项核对，并覆盖条目内全部「回归不破坏」护栏项。
- **unconfirmed 缺陷**（BUG-08/25/26）：修复前先按报告复现步骤复核证实现状；BUG-25/26 复核已判误报/不可复现，其第 3 节为「现状正确行为的回归保护」口径，无修复对象。
- **已裁决偏差不算缺陷**：报告 §2.4 的十条偏差（如 #1 HTML 沙箱形态、#2 token 手动粘贴、#7 压缩包前端解包、#10 grammar 资产构建期生成）在各域文档第 1/4 节已标注涉及场景，回归执行时不得作为缺陷报。

---

*本索引只做汇总与导航，不新增事实；首轮 10 域的场景数、缺陷归属、结果分布均转录自 `docs/report/e2e/e2e-test-report-2026-10-08.md` 与本目录 10 份域文档；§2.1 特性域文档的场景编号与来源转录自各域文档本体。*

**2026-12-22 Task 16 余量缺口与组合补强落点**：`coverage-matrix.md` 再重算（T-SC14 gap→covered、B-36/S-E4 gap→partial；covered 257 / partial 69 / gap 7 / excluded 2，核心 326/333 = 97.90%，严格 covered-only 257/333 = 77.18%，含 excluded 参考 326/335 = 97.31%）；新增 `SC-31`（`settings-center.md`：关于节版本不一致 warn、持久化申请 deny/grant 两分支、关于↔存储互链、许可/致谢外链）、`BIN-11`（`binary-hex-archive.md`：截断 zip/伪 zip 错误面，残余 zip64/200MB/rar/7z 等）、`MRK-COMBO-01`（`real-resources.md` + 矩阵 §3：真实外链 PNG × markdown 渲染/TOC/KaTeX/mermaid/搜索/灯箱组合）、`GIT-14`（`git-panel.md`：远端来源 Git 面板 × 服务端 watcher SSE changed 实时刷新，残余直连 S3/DAV/Git 挂载来源）。

**2026-12-23 残余收口批 C 簇 partial 补锚落点（Task 13）**：`coverage-matrix.md` 七条 C 簇 partial → covered（C-A7/B6/C9/F5/F6/G7/K2；covered 265 / partial 62 / gap 6 / excluded 2，核心 327/333 = 98.20% 不变，严格 covered-only 265/333 = 79.58%）；新增场景：`HL-12`（code-highlight-degrade.md §11，换行 × tree-sitter）、`ENG-INJ-01/02`（render-engine-degrade.md，真实嵌入高亮——markdown 腿按 manifest 门控）、`SWR-ROUTE-17`（sw-runtime-cache.md，grammar CDN 产品路径活体：SW 启用 + mock CDN）、`CMP-18/19/20`（compute-global-search.md，混合多源归属 / glob 黑盒 / 服务端限制——504 为不可构造残余登记 §4.3）、`ENC-07`（renderer-picker-signature-encoding.md，chardet 白名单语言矩阵）；产品变更两件：C-F5 本地 glob 过滤（`vviewer-core` compileGlob，rg `-g` 同语义 + 对拍单测）与 rg 单目录 current_dir 相对候选修复（`server/core/src/search.rs`，含 `/` 的 glob 包含过滤恒空缺陷——CMP-19 暴露后修复）。

**2026-12-23 残余收口批 M 簇 partial 补锚落点（Task 14）**：`coverage-matrix.md` 五条 M 簇 partial → covered（M-B5/B6/B7/C7/C8；covered 270 / partial 57 / gap 6 / excluded 2，核心 327/333 = 98.20% 不变，严格 covered-only 270/333 = 81.08%；M-C5 页型枚举按 §6.2 处置保留 partial 并落 §4.3 登记专行）；新增场景：`PAT-10~12`（path-normalization.md，markdown 相对图片缺失 404 / >20MB / MIME 嗅探三降级——21MB File 页内构造单 store 注入）、`MDL-06`（markdown-external-media.md，外链 `<a>` 真实点击原生导航：无接管代币/无 target/rel/同 tab 离场，mock 域零出网）、`CMP-21`（compute-global-search.md，双引擎扩展语法/HTML/媒体 remote/local 指纹对拍，e2e-server）、`EXP-COMB-02~05`（markdown-html-docs.md §14，已放行外链图导出策略 / 搜索高亮态 / 图表源码视图态 / 打印不可用降级——「零强拉」按请求形态判 fetch/xhr ≠ image 元素加载）；产品零变更（纯测试锚批次）。

**2026-12-23 残余收口批 P 簇 partial 补锚落点（Task 18）**：`coverage-matrix.md` 八条 P 簇 partial → covered（P-A4/A8/B9/C7/D8/E5/F5/G7；covered 298 / partial 29 / gap 6 / excluded 2，核心 327/333 = 98.20% 不变，严格 covered-only 298/333 = 89.49%；P-B6/P-F3 两条登记维持 partial 并落 §4.3 登记专行——P-B6 为 SW 作用域内 QuotaExceeded 缝、P-F3 为惯性合成时序敏感）；新增场景：`SWR-AUTO-01` / `SWR-DATA-02`（sw-runtime-cache.md，autoUpdate 自动 reload 接管——`registration.update()` 等价通道 + sessionStorage 加载计数 / 换版 kv tabs·workspaces·themes·iconThemes 四件保持 + precache 单份落定轮询）、`PWA-13`（pwa-mobile-performance.md §2.1，setOffline 真离线失败面 + IDB 字体/导入主题离线恢复组合）、`PWA-14`（同文件，移动 md/PDF/Office 三件套首帧量级上限 + 堆预算保守绝对上限）、`TP-16`（touch-profile.md，状态栏 ≤600px 档 40px 让位双档对照 + `.vv-right-toggle` ≥40）、`LZ-35`（shell-zen-breakpoints.md，zen × HTML 沙箱/代码大纲——zen 目录入口放行 + 关闭侧零污染，chromium 桌面几何面）、`mLZ-07`（同文件，mobile 天然 coarse × zen 显式锚）、`STR-TREE-01`（sse-size-backfill.md，树重建展开态复位用户语义）；**装置纪律实录**：precache 落定读数（接管窗内旧 REV SW 在途 fetch 短暂双写 index.html 缓存键并复活旧族，落定后单份恒 1——SWR-DATA-02 轮询到落定态）与移动端抽屉纪律（抽屉开着时 `.vv-drawer-toggle` 被本体盖住、点击永不落地——PWA-13/STR-TREE-01 依 BUG-61 文件打开自动收抽屉）。产品零变更（纯测试锚批次）。矩阵行内残余引用与 §3 组合矩阵三行同步订正。

**2026-12-23 覆盖矩阵终算与残余收口落点（Task 20，批次收官）**：`coverage-matrix.md` 终算——Phase 1 产品欠账/gap 清零批（Task 1~12）的 20 条矩阵行按 §2 行实况统一翻账（6 条 gap→covered：S-F3/C-F7/C-F10/P-E4/P-H4/T-FN12；14 条 partial→covered：S-A2/S-A3/S-A5/S-B11/S-C2/S-D2/S-E1/S-E4/S-G5/S-G6/M-C3/B-36/P-C4/P-G6；3 条 partial 书面登记维持 M-C5/P-B6/P-F3），§4.2 gap 表清零（留六条关闭记录）、§4.3 残余表收敛为真残余 + 显式非目标（已收口/陈旧行 13 行删除；C-C6 真网 CDN 版本解析、S-G5 md/图片/hex 注册表候选缺失、S-C1 QuickOpen 直连源/大目录上限、P-H4 灯箱长按非目标四处摘出专行），§1.2 汇总表/计算过程按脚本解析 §2 全部 335 行重算：**covered 330 / partial 3 / gap 0 / excluded 2，核心 333/333 = 100.00%，严格 covered-only 330/333 = 99.10%（≥90% 硬门槛与 ≥95% 力争值均达标）**。同批文档/代码小项：`sw-runtime-cache.md` SWR-ROUTE-17 ② 断言口径同步（仅 wasm 请求作 SW 归属断言，与 spec 实况一致）、`markdown-external-media.md` + MDL-06 用例注措辞收窄（URL 变更 + 落地文本为直接断言，无弹窗为反证、missing 提示为离场结构性推论）、`globalSearch.ts` C-F5 本地 glob 不接线注记（无 UI 入口 BUG-21 P2）、`b-md-export.spec.ts` waitPrintRemoved 死参清理。矩阵本轮零产品变更、零测试行为变更。
