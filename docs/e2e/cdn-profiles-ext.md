# CDN 档位预设与校验面扩展 e2e — 场景（CDPX 域）

> 来源：spec `docs/superpowers/specs/2026-11-14-spec-C-cdn-packages-and-presets-design.md` §3.2（settings.cdn 三作用面档位预设与包拆分）+ plan `docs/superpowers/plans/2026-11-14-spec-C-cdn-packages-and-presets.md`（Task 3 产品侧落地）；e2e 计划 `docs/superpowers/plans/2026-11-19-e2e-strengthening.md` §3.2（CDPX-01~13 场景表 + 装置硬约束 + 决策 D3/D7/D9/D11）。
>
> 脚本：`apps/web/e2e/b-cdn-profiles-ext.spec.ts`（CDPX-01~21，24 个 test——CDPX-04 拆三子情形、CDPX-07 拆两子情形；CDPX-14~19 为复核补面；CDPX-20/21 为 2026-12-23 残余收口批 Task 17 增补，B-40 CDN 自定义域成功面/全阻断双向锚）。
> **2026-11-21 缺陷收官轮（D-2）**：CDPX-04/缓存热子情形的断言已从「钉现状（钮是空操作）」翻成「期望（钮绕开缓存强制重解析）」——翻转面见 §1.3。
> 既有同族脚本：`apps/web/e2e/b-cdn-profiles.spec.ts`（CDNP-01~05，custom 档运行时翻转）、`apps/web/e2e/b-grammar-layers.spec.ts`（资产三层链与多基合并）、`apps/web/e2e/b-sw-runtime-cache.spec.ts`（SW 路由面）——本域不与既有 spec 交叉注册，只复用其装置形态与断言口径。

## 1. 目的与来源

spec C §3.2 落地了 `settings.cdn` 的三作用面档位预设（grammars 四档 `default|unpkg|cn|custom`、engines/foreign 两档 `default|custom`），产品侧代码齐备，但 e2e 覆盖面只到 **custom 档**（CDNP-01~05）：unpkg/cn 两个**预设档**的运行时 URL 形态、档位切换的生效时机、版本解析信息面与其独立缓存、三个 custom 输入框的校验错误态、脏 localStorage 的归位面，此前**零浏览器端回归锚**。本域补齐该空白（CDPX-01~13 共 13 场景 + 复核补面 CDPX-14~19 共 6 场景）：

1. **预设档 URL 形态**（CDPX-01/02/05）——unpkg 档走 `https://unpkg.com/@bhxch/vviewer-grammars-full-p1/grammars/`（无版本段的 latest 重定向形态），cn 档走 `https://registry.npmmirror.com/@bhxch/vviewer-grammars-full-p1/latest/files/grammars/`（npmmirror files 通道）；两档形态不同、不可混。此前只有真网软锚（`b-grammar-layers.spec.ts:345-349`）与产物路由字面，产品路由（`cdnProfiles.ts:86-93`）无行为锚。
2. **切档生效时机**（CDPX-03）——「切档保存后立即重建，当前已打开文档在下次渲染时生效」这条提示文案（`zh-CN/settings.ts:495`）此前无锚：重建确实发生（rebuild 证据）与「已打开文档不被立即重算」两件事必须分别可证伪。
3. **版本解析信息面与缓存**（CDPX-04/05/06/07）——`resolveCdnPackVersions`（`cdnProfiles.ts:159-181`）是纯信息面（运行时 URL 恒重定向形态），其「显示解析值 / 手动重解析 / 结果独立缓存（`vviewer:cdn-versions`）」三件事此前零锚。
4. **校验面**（CDPX-08/09/10）——三个 custom 输入框（engines host / foreign host / grammars 多基）各自的实时校验错误态与 `aria-invalid`，此前只有 CDNP-02 覆盖 grammars 单段全非法。
5. **脏值归位与非法值回落**（CDPX-11/12/16/17）——手改 localStorage 注入枚举外档位/畸形 custom 值的归位面，以及「custom 档 + 非法自定义值」应用后的**真实生效语义**（现状是回落构建期 default base，非 CDN 层缺席）；engines/foreign 侧的非法值回落（免刷新 / 装配级快照两条路径）此前零锚。
6. **条件渲染与草稿隔离的分支面**（CDPX-18/19）——版本信息面与 cnWarn 的负向渲染条件（default/custom 档不出现）、「只切草稿不应用 → 运行时不变」的档位隔离面。

### 1.1 实现锚（源码）

| 面 | 锚 |
| --- | --- |
| 档位解析 | `apps/web/src/lib/cdnProfiles.ts:86-88` unpkgGrammarsBases、`:91-93` npmmirrorGrammarsBases、`:100-114` resolveGrammarCdnBases、`:49-55` parseMultiBase、`:62-65` grammarsMultiBaseOk、`:70-72` enginesHostOk、`:75-77` foreignBaseOk |
| 版本解析 | `cdnProfiles.ts:30` CDN_VERSIONS_CACHE_KEY、`:159-181` resolveCdnPackVersions（`:164-166` 缓存优先 / force 通道跳过缓存）、`:186-201` clearCacheSegment（force 失败删段）、`:203-222` readCache/writeCache、`:224-237` resolvePackVersion（unpkg=`package.json` / cn=npmmirror `/latest`） |
| 资产分层 | `apps/web/src/lib/grammarLayers.ts:66-86` fetchGrammarManifest（`:70` 403 warn 文案 / `:82-84` catch warn）、`:95-118` assembleGrammarLayers（`:104-107` cdnBase 多基展开） |
| 运行时 base | `apps/web/src/lib/highlightClient.ts:388-402` create()（`resolveGrammarCdnBases(loadSettings(), env)`）、`:392-396` null 分支 warn、`:328-338` 清单感知门（`hasGrammar`） |
| 重建触发 | `apps/web/src/lib/AppShell.svelte:886-889` 前值捕获、`:912-914` grammars diff → `recreateHighlightClient({force:true})`；`apps/web/src/lib/highlightRecreate.ts` 门控谓词（force 无条件真） |
| 设置面板 | `apps/web/src/lib/settings/CdnSection.svelte:17-25` 三档校验派生、`:39-50` 输入回调、`:59-73` resolveVersions（`:59` force 形参）+ `$effect`、`:78-83`/`:124-128`/`:149-153` 三个 select 档位集、`:106-118` 版本信息面 + 重解析钮（`:116` 传 `force=true` + `disabled={resolving}`）、`:119`/`:170`/`:171` 三条提示行 |
| 设置归位 | `apps/web/src/lib/stores/settings.ts:71-80` 档位白名单、`:333-347` normalizeSettings 的 cdn 节归位、`:152` `vviewer:settings` 键 |
| 降级注记 | `packages/vviewer-render-text/src/code/renderCode.ts:566`（`no-grammar-hljs` 注记）、`apps/web/src/lib/ViewerPane.svelte:1291`（`.vv-status-engine-note` 渲染）、`apps/web/src/lib/i18n/catalogs/zh-CN/viewer.ts:55-56/65` 引擎段与注记文案 |
| 文案 | `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts:493-501`（grammarsError / hostError / 三条提示 / cnWarn / versionLabel / versionUnknown / versionFailed / versionRefresh） |

### 1.2 计划 r4 三处关键修订（本域落地口径）

1. **CDPX-03 改为可证伪设计**：原写法「两层都提供 java」下，无论是否重渲染，引擎段恒为 tree-sitter、unpkg 侧 wasm 命中恒为 0——「保持原状不自动翻转」与「被重渲染」两种实现都能过（违反 e2e 硬约定 §13「断言必须能失败」）。现改为「**同源剥离 java + unpkg 提供 java**」：切档前 doc1 落 hljs 兜底 + `no-grammar-hljs` 注记；切档并应用后若被重渲染必翻成 tree-sitter ⇒ 断言红；同时断言 unpkg 的 `manifest.json` 已被请求（证明 rebuild 确实发生，故「未重算」非空断言）。doc1 的断言须在切 tab / 开 doc2 之前完成（tab 激活可能触发重渲染）。
2. **CDPX-04「解析期间按钮 disabled」改为延迟 mock**：`CdnSection.svelte:116` 的 `disabled={resolving}` 只在 `await resolveCdnPackVersions` 期间为真，瞬时 mock 下该窗口在 Playwright 首次轮询前即已闭合，原写法按字面落地大概率红。故 package.json 的 fulfill 前显式延迟（默认 300ms；disabled 子情形提到 1500ms 以保证轮询窗口可观测——**无延迟时该断言不可观测，不得断言**）。拆三子情形：缓存热 → 计数仍 1 / 清 localStorage 后 → 1→2 / 解析期间 disabled（**2026-11-21 D-2 缺陷收官轮已翻转「缓存热」子情形——计数仍 1 是当时的现状锚，现改为「钮绕开缓存强制重解析」，见 §1.3**）。
3. **CDPX-11 显式豁免「abort 缺省层」域级约定**：原约定与本条「请求命中构建期 default base」的期望自相矛盾（abort 掉就没有可断言的命中）。改为 mock 记录命中 URL 后 abort——**命中即证明回落缺省 base，abort 亦算命中**；`bad.test` 同为记录 + abort，据此断言零命中。

### 1.3 2026-11-21 缺陷收官轮的断言翻转（D-2 ·「重新解析」钮绕开版本缓存）

来源：spec `docs/superpowers/specs/2026-11-20-e2e-defect-closure-and-gap-fill-design.md` §6.2（裁决 M3）+ plan `docs/superpowers/plans/2026-11-20-e2e-defect-closure-and-gap-fill.md` Task 2（`d2-cdn-force`）。

**翻转面（断言方向从「现状锚」改成「期望」）**：

| 场景 | 翻前（现状锚 / 钉现状） | 翻后（期望断言） |
| --- | --- | --- |
| CDPX-04/缓存热 | 点钮零 fetch：请求计数**仍为 1**、版本行仍显示 `9.9.9`（钮在缓存热时是空操作） | 点钮绕开版本缓存强制重解析：请求计数 **1→2**、版本行**翻成新值** `8.8.8`、且 `localStorage['vviewer:cdn-versions']` 的 unpkg 分段被**覆盖写**为 `{count:1,versions:['8.8.8']}`（仍是 `9.9.9` ⇒ 按钮是空操作 ⇒ 红） |

- **产品侧**：`resolveCdnPackVersions(profile, count, force = false)` 加 force 通道——`force=true` 跳过 `readCache` 直走 fetch 循环；成功则**覆盖写**该 profile 分段（`writeCache` 现有形态即「读全量 → 改一个分段 → 写回」）；失败则**删除**该 profile 分段（新增 `clearCacheSegment`）——避免「UI 显示解析失败、下次切档回来却命中旧缓存显示旧版本」的状态不一致。`force=false`（缺省）行为**逐字节不变**（切档 `$effect` 仍走缓存优先语义）。
- **接线**：`CdnSection.svelte:116` 的「重新解析」钮传 `force=true`；切档 `$effect`（`:69-73`）不传。
- **缓存值 shape 不动**（仍为 `{count, versions}`）——CDPX-06 的深等值断言（`{unpkg:{count:1,versions:['9.9.9']}}`）继续成立。
- **失败删段语义由单测覆盖**（`apps/web/src/lib/cdnProfiles.test.ts` 的 force 用例）：强制重解析失败 → 返回 `null` + 该 profile 分段被删。
- **本轮未新增 e2e 用例**（P1 纪律：全部是翻转既有断言）；CDPX-04/清缓存后、CDPX-05、CDPX-06、CDPX-07/②、CDPX-14 的语义与断言均不变（复核实跑全绿）。

## 2. 场景清单

| 编号 | 前置条件 | 步骤 | 期望 |
| --- | --- | --- | --- |
| CDPX-01 | `serviceWorkers: 'block'`；abort `**/cdn.grammars.test/**`（断构建期缺省层）；同源 manifest mock **剥离 java**；mock `**/unpkg.com/**`：manifest → `{grammars:{java:{file:'java.wasm'}}}`、java.wasm → 真实字节（`request.get('/grammars/java.wasm')`）+ ACAO:* | 设置中心 → 网络资源 → grammars 档位选 unpkg → **应用** → 关闭 → 注入 .java 并打开 | ① 请求 URL 精确断言：host=`unpkg.com`、pathname=`/@bhxch/vviewer-grammars-full-p1/grammars/manifest.json`、无版本段、无查询串；② wasm 同形态（`…-p1/grammars/java.wasm`）；③ 状态栏「高亮: tree-sitter」；④ `__vvLastHighlightOk===true` 且 `__vvLastHighlightLang==='java'`；⑤ 无 `.vv-error-card` |
| CDPX-02 | 同 CDPX-01 装置，但 mock `**/registry.npmmirror.com/**` → manifest 403（白名单未批形态） | grammars 档位选「中国源（npmmirror）」→ 应用 | ① 请求 pathname=`/@bhxch/vviewer-grammars-full-p1/latest/files/grammars/manifest.json`（cn 档形态与 unpkg 档不同，不可混）；② console 中**含 `registry.npmmirror.com` 的** `… HTTP 403, skipping this asset layer` **恰一条**（按 host 分流，缺省层 warn 不计入）；③ 高亮降级「高亮: hljs 兜底」且 `__vvLastHighlightOk===false`；④ 面板 cnWarn 行可见，文案「中国源需 npmmirror 白名单（申请中），落地前不可用」；⑤ 无错误卡、无未捕获异常 |
| CDPX-03 | 同源剥离 java + unpkg 提供 java（**可证伪设计**，见 §1.2-1）；一次注入两个 .java（`Hello.java`/`Hello2.java`，同 label 二次注入会被 storeId 去重吞掉） | ① 先开 doc1（此刻档位 default，CDN 层为缺省域且被 abort）→ 记切档前基线；② 切档 unpkg → 应用（不刷新）→ 立刻断言 doc1；③ 再开 doc2 | ② 段可证伪：切档后 doc1 仍「高亮: hljs 兜底」且 `.vv-status-engine-note` 仍在场（若被重渲染必翻成 tree-sitter ⇒ 红）；同时断言 unpkg `manifest.json` 已被请求（rebuild 发生的证据）；③ 段：doc2「高亮: tree-sitter」+ `ok===true`/`lang==='java'` + unpkg 侧 `java.wasm` 命中 ≥1（路径 `…-p1/grammars/java.wasm`） |
| CDPX-04/缓存热 | mock unpkg `package.json` → 200 **请求序版本值** `['9.9.9','8.8.8','7.7.7']`（application/json + ACAO:*，**fulfill 前延迟**）；计数该 URL 请求数 | 设置中心 → 网络资源 → grammars 档位选 unpkg（**草稿变更即触发 `$effect` 解析，无需应用**）→ 等显示 9.9.9 → 点「重新解析」 | **D-2 修复后（翻转面见 §1.3）**：钮走 force 通道**绕开版本缓存强制重解析** → 该 package.json URL 的请求计数由 1 增至 **2**，版本行**翻成新值** `8.8.8`（仍是 `9.9.9` ⇒ 按钮是空操作 ⇒ 红），且 `localStorage['vviewer:cdn-versions']` 的 unpkg 分段被**覆盖写**为 `{count:1,versions:['8.8.8']}` |
| CDPX-04/清缓存后 | 同上装置 | 等显示 9.9.9 → `localStorage.removeItem('vviewer:cdn-versions')` → 点「重新解析」 | 请求计数由 1 增至 **2**；版本行仍显示 `9.9.9`；无「解析失败」 |
| CDPX-04/解析期间 | 同上装置，**package.json fulfill 前延迟 1500ms**（撑开 resolving 窗口） | grammars 档位选 unpkg（触发解析） | 延迟 mock 生效窗口内「重新解析」钮 `toBeDisabled()` 为真；版本行处于「解析中…」且**不得**出现「解析失败」；解析结束后按钮恢复 enabled、版本行显示 `9.9.9`，仍无「解析失败」 |
| CDPX-05 | mock unpkg `package.json` → **404**（子包未发布形态）；同时 mock unpkg manifest/wasm 以观察运行时 URL | grammars 档位选 unpkg → 应用 → 打开 .java 文件 | 「子包版本」行显示「解析失败（运行中使用缺省重定向地址）」且**不显示任何版本号**；运行时 CDN 请求 pathname=`/@bhxch/vviewer-grammars-full-p1/grammars/manifest.json`（**无 `@version` 段**——解析值只供核对 latest，不改运行时 URL） |
| CDPX-06 | mock unpkg `package.json` → 200 `{version:'9.9.9'}` | 选 unpkg → 等显示 9.9.9 → 应用并关闭 → **再次打开设置中心**并切到网络资源组（CDN 节重新挂载 → `$effect` 再跑） | 第二次打开时 package.json 请求计数**不增加**（缓存命中、零 fetch），版本行仍显示 `9.9.9`；`localStorage['vviewer:cdn-versions']` 解析后为 `{unpkg:{count:1,versions:['9.9.9']}}`；`localStorage['vviewer:settings'].cdn` 仍只有 6 键（版本结果不扩 settings.cdn 字段集） |
| CDPX-07/① | mock `**/registry.npmmirror.com/**/latest` → 200 `{version:'8.8.8'}` | grammars 档位选「中国源（npmmirror）」 | ① 请求 URL 精确断言 `https://registry.npmmirror.com/@bhxch/vviewer-grammars-full-p1/latest`（**不带 `/files` 段**）；② 版本行显示 `8.8.8`；③ **不得**请求 `…/latest/files/…` 形态的版本解析 URL（解析与运行时是两条 URL） |
| CDPX-07/② | 同 ① 装置 → 换 mock 为 403 + 清版本缓存 | 点「重新解析」 | 版本行显示「解析失败（运行中使用缺省重定向地址）」；仍走 registry `/latest` 端点（不是 `/files` 形态） |
| CDPX-08 | — | 网络资源 → 「图表引擎 CDN 档位」选 custom → 「图表引擎自定义地址」依次填 `http://cdn.example.com/npm/` 与 `https://cdn.example.com/npm`（缺尾斜杠） | 两种非法输入下均出现 `role="status"` 错误行，文案「地址不合法：需为以 / 结尾的 https 地址」；输入框 `aria-invalid="true"`（**错误行与 aria-invalid 必须同时在场**）；改为 `https://cdn.example.com/npm/` 后错误行消失、`aria-invalid` 不再为 `true` |
| CDPX-09 | — | 「外部文档资产 CDN 档位」选 custom → 「外部文档资产自定义地址」填 `https://assets.example.com/fv`（缺尾斜杠） | `role="status"` 错误行可见且文案为「地址不合法：需为以 / 结尾的 https 地址」；**foreign** 输入框 `aria-invalid="true"`；补尾斜杠后错误行消失。断言必须定位到 foreign 输入框（`label:has(input[aria-label="外部文档资产自定义地址"]) + .vv-settings-note`）——engines 档同文案，不得互相顶替 |
| CDPX-10 | — | 「语法高亮 CDN 档位」选 custom → 「语法高亮自定义地址」填 `https://a.test/grammars/|https://b.test/wasm/` | `role="status"` 错误行可见，文案「地址不合法：每段需以 /grammars/ 结尾，多段以 | 分隔」；把第二段改成 `https://b.test/grammars/` 后错误行消失且 `aria-invalid` 复位（every 语义 + 实时校验双向） |
| CDPX-11 | **域级唯一例外**：缺省层改「记录命中 URL 后 abort」，`bad.test` 同为记录 + abort | 网络资源 → grammars 档位选 custom → 自定义地址填 `https://bad.test/wasm/`（错误态可见，表单视图不阻断应用）→ 点「应用」 | ① **应用后**缺省层路由命中 `https://cdn.grammars.test/grammars/manifest.json`（命中即证明回落构建期 default base——abort 亦算命中；启动期命中不作数，故按阶段分流计数）；② `bad.test` 路由**零命中**（非法值不得拼进运行时 URL）；③ console 中**不出现** `custom grammar CDN bases failed validation` warn（该 null 分支在应用链路上不可达——`loadSettings → normalizeSettings` 已把非法 custom 归空串） |
| CDPX-12 | `page.addInitScript` 预置 `localStorage['vviewer:settings']={cdn:{grammars:'evil-profile',grammarsCustom:'https://x.test/wasm/',engines:'unpkg',enginesCustom:'http://x.test/',foreign:'custom',foreignCustom:'not-a-url'}}` | 打开设置中心 → 网络资源组 | grammars 档位 select 值 `default`（枚举外归位）；grammars 自定义输入框在 default 档下不渲染，切 custom 后为空（畸形值已归空串）；engines 档位 select 值 `default`（engines 无 unpkg 档）；foreign 档位 `custom` 但自定义输入框为空；面板无错误行；全程无未捕获异常；**CDN 层不得向 `x.test` 发起任何请求** |
| CDPX-13 | unpkg 请求一律 abort（面板切 unpkg 会触发版本解析，守零外网） | 网络资源组：读三个 select 的 option 值集合 → grammars 选 unpkg 并应用 → 关闭 → 重新打开设置中心 | grammars option 值集合**恰为** `['default','unpkg','cn','custom']`；engines 与 foreign **恰为** `['default','custom']`（不得出现 unpkg/cn）；三条提示文案在场（「语法高亮切档保存后立即重建，当前已打开文档在下次渲染时生效」/「外部文档资产基座为装配级快照：保存后刷新页面生效」/「自定义域资源在线直取、不进入离线缓存；档位变更后建议刷新页面」）；应用后 `localStorage['vviewer:settings'].cdn.grammars==='unpkg'`，刷新后重开设置中心档位仍为 unpkg |
| CDPX-14 | mock unpkg `package.json` 形态可变（mock 每次请求现读）：先 200 带 version → 再把 version 置空（body `{}`） | grammars 档位选 unpkg → 对照版本行显示 9.9.9 → 切「200 无 version 字段」+ 清版本缓存 → 点「重新解析」 | 版本行显示「解析失败（运行中使用缺省重定向地址）」且**版本号随失败分支消失**（对照成功分支的 9.9.9）——钉 `cdnProfiles.ts:195` 的「200 但响应体无 version 字段」分支（非 2xx 分支由 CDPX-05/404、CDPX-07/403 覆盖） |
| CDPX-15 | mock `**/a.test/**`（custom 域 manifest 伺服 + 命中记录） | grammars 档位选 custom → 「语法高亮自定义地址」填 `https://a.test/grammars`（**缺尾斜杠**）→ 应用 → 打开 .java | ① 面板**无** `role="status"` 错误行、`aria-invalid` 非 `true`——`parseMultiBase`（`cdnProfiles.ts:49-55`）逐基补 `/` 后判合法（grammars 侧真实口径，与 engines/foreign 的「必须以 / 结尾」相反）；② 运行时 manifest URL 恰为 `https://a.test/grammars/manifest.json`（未归一时为 `…/grammarsmanifest.json` → 红）——钉归一面 |
| CDPX-16 | mock `**/cdn-engines.test/**`（记录，非法 custom 域）+ `**/cdn.jsdelivr.net/**`（记录 + 伺服 excalidraw stub） | 「图表引擎 CDN 档位」选 custom → 填 `http://cdn-engines.test/npm/`（非法）→ 应用 → 打开含 excalidraw 围栏的 md | ① 引擎 import 命中**缺省** jsdelivr 域（`…/@excalidraw/utils@0.1.5/+esm`）且 stub 探针 svg 出图；② 非法 custom 域**零命中**——运行时经 `loadSettings` 归位（`enginesCustom=''`）→ `resolveEnginesHost` 返 undefined → 回落缺省引擎域 |
| CDPX-17 | mock `**/x.test/**`（记录，非法 custom 域）+ `**/cdn.jsdelivr.net/**`（记录） | 「外部文档资产 CDN 档位」选 custom → 填 `not-a-url`（非法）→ 应用 → **刷新**（foreign 是装配级快照）→ 打开真 PPTX | foreign 资产请求落**缺省** jsdelivr 链（URL 含 `/npm/@file-viewer/`）；非法 custom 域**零命中**——钉 `resolveForeignBase`（`cdnProfiles.ts:132-135`）经归位后回落缺省三层链 |
| CDPX-18 | unpkg / npmmirror 请求一律 abort（守零外网） | 网络资源组：default 档 → custom 档 → cn 档 → unpkg 档，逐档读条件渲染面 | 版本信息面行与「重新解析」钮**仅** unpkg/cn 档渲染（default/custom 档不出现）；cnWarn 警示行**仅** cn 档渲染（default/custom/unpkg 档不出现）——钉 `CdnSection.svelte:101-118` 的条件分支 |
| CDPX-19 | mock unpkg（记录）+ 缺省层 abort（记录） | grammars 档位切 unpkg（**只切草稿不应用**）→ 断言落盘值未变 → 放弃草稿关面板 → 打开 .java | ① 草稿不落盘（已生效值不得为 unpkg）；② 运行时 CDN 层仍命中**构建期缺省 base**，unpkg 的 manifest/wasm **零命中**——钉「档位只在「应用」后落盘生效」的草稿/应用隔离 |
| CDPX-20（Task 17，B-40） | **域内唯一真网例外（离线 skip 容错）**：镜像域路由 `**/foreign-mirror.test/**` 按 `/viewer/<rest>` 回源真实 jsdelivr assets-standard@3.4.2 同路径（fetchReal 模块缓存）；缺省 jsdelivr foreign 域全 abort（零兜底证明） | foreign 档选 custom → 填 `https://foreign-mirror.test/viewer/` → 应用 → 刷新（装配级快照）→ 打开真 PPTX | ① presentation 引擎逐页幻灯片渲染成功（`.pptx-viewer-shell` + `.slide`）——自定义域不但被命中还能完整承载 foreign 资产链（CDNP-04 的 404 伺服之上的成功面增量）；② 镜像域命中含 `/vendor/` 资产；③ 零错误卡 |
| CDPX-21（Task 17，B-40） | `**/cdn.jsdelivr.net/**` 全 abort（foreign 资产唯一缺省域） | 注入 eml + 真 PPTX → 先开 eml 再开 pptx | ① 零资产组（email 随 dist 打包）照常渲染（Subject 内容级，阻断不误伤无外呼渲染器）；② 资产组（presentation → assets-standard pptx worker）收口失败有界错误卡（detail 指向 worker 失败——pptx 引擎自有诊断面两态「PPTX Worker 启动失败。」/「PPTX Worker 运行失败。」（viewer.js 实查，阻断下实测命中运行态条）；wordperfect 走桥接层 `foreign worker bootstrap failed` 由 FOM-CDN-01 锚归因）、`.pptx-viewer-shell` 缺席——阻断面双向锚 |

## 3. 验收行为

- **档位 URL 形态是本域主轴**：CDPX-01/02/05/07 用「pathname 逐字比对」钉住形态（不只是「包含某段」），使 unpkg 档（`/@bhxch/vviewer-grammars-full-p1/grammars/`）与 cn 档（`/@bhxch/vviewer-grammars-full-p1/latest/files/grammars/`）不可互串；CDPX-05 另钉「运行时 URL 恒不带 `@version` 段」——版本解析值只供核对 latest，不进运行时 URL（`cdnProfiles.ts:8-12` 的重定向形态纪律）。
- **CDPX-03 的双向可证伪**：断言集同时覆盖两个方向——「rebuild 确实发生」（unpkg manifest 被请求）与「已打开文档未被重算」（doc1 仍 hljs + 注记仍在场）。缺任一半都会让本条失去判别力：只钉前者则「未重算」是空断言；只钉后者则「不重建」也能过。
- **CDPX-11 断言方向待决策 D3 拍板**：现按「回落构建期 default base」钉现状（`loadSettings → normalizeSettings` 把非法 custom 归空串 → `resolveGrammarCdnBases` 走 `custom+空串` 分支 → 等价 default base）。若后续改链路（如让 null 分支可达并省略 CDN 层），本条反转。`highlightClient.ts:392-396` 的注释与 null 分支声称「CDN 层缺席 + warn」，与实际生效语义不符——登记为待处理缺陷（见 §3.2）。
- **console 断言一律按 host 分流**：构建期缺省层被 abort 时仍会走 `grammarLayers.ts:82-84` 的 catch，产出一条含 `cdn.grammars.test` URL 的 warn（文案 `failed to load, skipping this asset layer`）。故本域**禁止任何全局 warn 计数断言**，只收含目标域名的条目（形态照 `b-grammar-layers.spec.ts:311-322`）；CDPX-02 的「恰一条」亦按 `registry.npmmirror.com` 分流后计数。
- **CDPX-04 的三子情形分工（D-2 修复后）**：缓存热子情形钉「钮绕开缓存强制重解析」（请求计数 1→2 + 版本行翻成新值 + 缓存分段被覆盖写），清缓存子情形钉「缓存缺失也会重发」，解析期间子情形钉「按钮在 await 期间 disabled」。**缓存热的「重发」用「请求序版本值」双判据**：mock 的 package.json 按请求序依次返回 9.9.9 → 8.8.8 → 7.7.7；强制重解析那次点击若真的发了请求，版本行会从 9.9.9 翻成 8.8.8（仍是 9.9.9 ⇒ 按钮是空操作 ⇒ 红）+ 计数 1→2；缓存分段被覆盖写为 `{count:1,versions:['8.8.8']}`（仍是 9.9.9 ⇒ 未覆盖写 ⇒ 红）。版本行取值差异是**用户可见行为**，不依赖计数归因。
- **CDPX-04/解析期间的 disabled 断言依赖延迟 mock**：`resolving` 只在 `await resolveCdnPackVersions` 期间为真，瞬时 mock 下窗口在 Playwright 首次轮询前即闭合。延迟量默认 300ms、disabled 子情形提到 1500ms——**无延迟 mock 时该断言不可观测，不得断言**。
- **版本行的失败/成功分支用「两态取值差异」判别**（CDPX-05/07-②/14）：失败文案本身不含数字，故「行内无数字」是恒真断言；三处改为「先对照成功分支取值（9.9.9 / 8.8.8）→ 切失败形态 → 断言失败文案在场且旧取值消失」，使断言真正区分两态。
- **URL 形态一律整条 URL 逐字比对**：命中集合由 `page.route` 的 host glob 约束（如 unpkg.com 域的双星 glob），单列 `expect(parsed.host).toBe(...)` 会被 glob 自证（恒真）——故 host 不单列断言，改用整条 URL 比对（scheme+host+path 一次钉全，仍可因 scheme/path 不符而红）；「无版本段」改集合面断言（命中集合里不得有任何带版本段的 URL）。
- **CDPX-03 的「未被重算」加网络侧硬证据**：状态栏文本断言之外，另断言 unpkg 的 `java.wasm` 请求**零命中**——doc1 若被重渲染，java 会从 unpkg 层解析到并必拉该 wasm（同源已剥离 java，wasm 别无来处）；零命中即「未被重算」的可观测判别面。
- **CDPX-08/09/10 的错误行定位**：三个 custom 输入框的错误行文案有重叠（engines 与 foreign 同为 hostError），故错误行一律用 `label:has(input[aria-label="…"]) + .vv-settings-note[role="status"]` 的相邻兄弟选择器定位到**对应输入框**，并与 `aria-invalid` 同时断言（错误行与 aria-invalid 必须同时在场，禁只断言其一）。
- **CDPX-12 的「输入框为空」判定**：grammars 档位归位 default 时自定义输入框**不渲染**（条件块未挂载——非 hidden 保留形态，故用 `toHaveCount(0)`），切 custom 后断言其值为空串；foreign 档位 `custom` 在枚举内故保留，其自定义值因形态非法被归位为空串。
- **CDPX-15 钉的是 grammars 侧真实口径（与错误文案字面不一致）**：`grammarsMultiBaseOk` 基于 `parseMultiBase` 的归一后判 every，故 `https://a.test/grammars`（缺尾斜杠）判**合法**；而错误文案写「每段需以 /grammars/ 结尾」。本域按实现口径钉（无错误行 + 运行时 base 被补斜杠），文案与实现的不一致另记为待订正项（不改产品代码）。
- **回归护栏**：`b-cdn-profiles.spec.ts`（CDNP-01~05）与 `b-grammar-layers.spec.ts`（资产三层链、多基合并）为同族互证锚——本域任何对 `cdnProfiles.ts` / `grammarLayers.ts` / `CdnSection.svelte` 的改动须同跑该三族。

### 3.1 本域发现的疑似产品缺陷（未在本域修，交后续处理）

| 编号 | 位置 | 现象 | 证据 |
| --- | --- | --- | --- |
| CDPX-D1（D9）· **已修（D-2，2026-11-21）** | `apps/web/src/lib/settings/CdnSection.svelte:116` + `cdnProfiles.ts:159-181` | 「重新解析」钮在版本缓存热时曾是**空操作**（`resolveCdnPackVersions` 先 `readCache`，`cached.count===count` 直接 return；按钮无 cache-bust）——用户点「重新解析」永远拿不到新版本。**修法**：`resolveCdnPackVersions` 加 `force` 通道（跳过缓存 / 成功覆盖写分段 / 失败删段），按钮传 `force=true` | 修前证据：CDPX-04/缓存热用例断言请求计数仍为 1（现状口径）。修后：断言翻成「计数 1→2 + 版本行翻成新值 + 缓存分段被覆盖写」（§1.3）；`clearCacheSegment` 的删段语义由 `cdnProfiles.test.ts` 的 force 用例覆盖 |
| CDPX-D2（D3 注释面） | `apps/web/src/lib/highlightClient.ts:392-396` | 注释与 null 分支声称「custom 档校验失败 → CDN 层缺席 + warn」，但应用链路上 `loadSettings → normalizeSettings`（`stores/settings.ts:340-347`）已把非法 `grammarsCustom` 归空串 → 实际语义是**回落构建期 default base**，null 分支不可达 | CDPX-11 实测：应用后缺省层 `https://cdn.grammars.test/grammars/manifest.json` 被命中，且无 `custom grammar CDN bases failed validation` warn |
| CDPX-D3（文案 vs 实现） | `apps/web/src/lib/i18n/catalogs/zh-CN/settings.ts:493`（`settings.cdn.grammarsError`「地址不合法：每段需以 /grammars/ 结尾，多段以 \| 分隔」）+ `apps/web/src/lib/cdnProfiles.ts:49-55`（parseMultiBase 逐基补 `/`） | 错误文案承诺「每段需以 /grammars/ 结尾」，但真实校验（`grammarsMultiBaseOk` 基于**归一后**的值）判 `https://a.test/grammars`（缺尾斜杠）**合法** → 用户填无尾斜杠值时看不到任何提示，运行时 base 被静默补斜杠。engines/foreign 侧口径相反（`enginesHostOk` 要求以 `/` 结尾），三档校验口径不一致 | CDPX-15 实测：填 `https://a.test/grammars` 无 `role="status"` 错误行、`aria-invalid` 非 `true`，而运行时 manifest URL 为 `https://a.test/grammars/manifest.json`（补斜杠生效）；单测 `cdnProfiles.test.ts:57` 亦确认 `grammarsMultiBaseOk('https://a.test/grammars') === true`（注释自陈「尾斜杠归一后合法」） |

## 4. 环境与数据

| 项 | 值 |
| --- | --- |
| 套件 | default 套件（`apps/web/e2e/`，Playwright；`apps/web/playwright.config.ts`） |
| project | chromium + mobile（双 project 全跑；唯一例外 **CDPX-20 chromium-only**——真网镜像面，mobile 复跑无增量，`testInfo.skip(project !== 'chromium')`） |
| 预览面 | `vite preview`（`http://127.0.0.1:4173`，config 的 `webServer`）+ `apps/web/build` 产物；同源 `/grammars/manifest.json`、`/grammars/java.wasm` 经 APIRequestContext 取真实产物（不走 page.route） |
| 外网依赖 | **零外网**：unpkg / npmmirror / 缺省层 / 脏值域全部经 `page.route` mock 或 abort；本域无真网锚——**唯一例外 CDPX-20**（2026-12-23 Task 17）：镜像域按 `/viewer/<rest>` 回源真实 jsdelivr assets-standard（fetchReal 模块缓存），语义是「自定义域端到端成功面」——假字节伺服只能证明请求命中、证明不了资产装载成功；离线 realReachable 容错 skip（FO 系同款），例外理由在 §2 场景行显式钉 |
| SW | `test.use({ serviceWorkers: 'block' })`（文件级）——SW 的 `/grammars/*.wasm` 路径型 CacheFirst 会吞掉跨域请求且不经 page.route（同 `b-grammar-layers.spec.ts:23-28` 口径） |
| 桌面跳过 | 仅 CDPX-20（chromium-only，真网镜像面）；其余全部双 project 覆盖（≤900px 抽屉适配由 `helpers.openFile` 承接，≤600px 右栏本域不涉及） |
| 用例时限 | 240s（CDPX-20——真网回源 + foreign 资产链全装载）/ 180s（CDPX-16/17——引擎 import 与 foreign 资产链加载）/ 120s（CDPX-01/02/03/04×3/05/06/07×2/11/13/14/15/19/21——含 highlight 初始化、settings 面板往返与多层请求等待；21 另含 pptx worker 阻断面收口）/ 90s（CDPX-08/09/10/12/18——纯面板与归位面） |
| 构建前置 | `VV_GRAMMAR_CDN=https://cdn.grammars.test/grammars/`（CI e2e job 已设，`.github/workflows/ci.yml:211`；本地 `pnpm --filter web build:e2e`）——**缺此注入则构建期缺省层不存在**，CDPX-11 的缺省层回落断言不成立 |
| 构建期缺省 | `VV_GRAMMAR_PACK_COUNT` 未注入 → `vite.config.ts:868` 兜底 `'1'`（unpkg/cn 档恒单基 `-p1`，决策 D7）；`VV_NPM_SCOPE` 未注入 → 兜底 `'@bhxch'`（`vite.config.ts:873`）→ 子包名 `@bhxch/vviewer-grammars-full-p1` |
| 语料 | 无外部语料依赖：`.java` 载荷页内构造（`JAVA_SRC`，短小且语法特征明确——tree-sitter 与 hljs 均可识别）；java.wasm 字节取同源构建产物（`request.get('/grammars/java.wasm')`） |
| 装置复用 | `helpers.ts`（waitAppMounted / openDirText / openFile）、`settings-center.ts`（openCdnGroup / applySettings / closeSettings）；域内自建 `selectCdnProfile`（**只切草稿不应用**——`settings-center.ts` 的 `set*Custom` 皆自带应用） |
| 仓库树消费面 | 本域**不在模块求值期读仓库树文件** → 无需 `tools/check-e2e-surfaces.mjs` 的 CONSUMER_SURFACES 登记 |
