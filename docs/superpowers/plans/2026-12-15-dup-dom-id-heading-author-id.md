# 重复 DOM id 缺陷修复方案：作者 raw HTML 标题自带 id 与生成 id 撞名（2026-12-15）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 消除「作者 raw HTML 标题自带 id」与「引擎为 markdown 标题生成的 id」撞名产生的**重复 DOM id**（`getElementById` 指向不确定、锚落点不确定）。

**Architecture:** 单一改动点——共享富化管线 `packages/vviewer-markdown/src/markdownRenderer.ts` 的 `assignHeadingIds`：在既有两轮（收集避让集 → 生成/保留 id）之后**追加第三轮「撞名收口」**：当一个「引擎产物标题」（带引擎自产锚 `a.anchor[data-heading-content]`）的 id 与一个「非引擎产物元素」（作者 raw HTML 标题 / 任意非标题元素）的 id 相同时，**引擎侧让位改名**，作者 id 原样保留。

**Tech Stack:** TypeScript strict（`packages/vviewer-markdown`）、jsdom（vitest `environment: 'jsdom'`）、Playwright（chromium + mobile 双 project）。

**裁决依据（已定，不重开）：** 采用「A. 生成侧避让作者 id」——作者显式 id 优先，生成侧让位。理由：既有代码注释已声明「作者 id 不被标题占用」；净化器剥 id 会丢功能（作者刻意指定 id 做外部锚点）且净化器越权改语义。

---

## 0. 事实核实结论（本方案的每一处结论均经源码 + 运行时实测核对）

### 0.1 缺陷机制（已用真实模块在 jsdom 复现）

**本地档**（`packages/vviewer-markdown/src/markdownRenderer.ts:341` 的 `assignHeadingIds`）：

- 第一轮（`:342-345`）收集避让集 `used`：遍历 `[id]` 元素，**排除 heading 自身**（`:344` 的 `if (!el.matches('h1, h2, h3, h4, h5, h6')) used.add(el.id)`）——即**只收非标题元素的 id**。
- 第二轮（`:346-364`）遍历 heading：
  - 标题**自带 id**（作者 raw HTML）→ `used.add(h.id)` + `anchorizer.reserve(h.id)` + `continue`（`:349-354`）——**不改名**。
  - 标题**无 id** → `anchorizer.anchorize(...)` 生成 `user-content-<slug>`，若 `used` 已含该串则追加 `-1`/`-2` 后缀避让（`:355-360`）。
- **缺陷**：作者标题的 id **只在第二轮「轮到它自己」时才进 `used`**。若该作者标题在文档**后部**，前面已生成的标题不知道它存在 → 生成出同名 id。

实测（jsdom + 真实模块 `assignHeadingIds`）：

| 输入 DOM | 现行输出 | 重复 id |
|---|---|---|
| `<h1>A</h1><h2 id="user-content-a">A</h2>`（作者在后） | `H1#user-content-a` `H2#user-content-a` | `['user-content-a']` |
| `<h2 id="user-content-a">A</h2><h1>A</h1>`（作者在前） | `H2#user-content-a` `H1#user-content-a-1` | 无 |

→ **文档序依赖**已确认，与计划书所述一致。

### 0.2 可达路径（已核实）

- 作者 raw HTML 原样透传：`packages/vviewer-markdown-engine/src/engine.ts:49` 的 `new MarkdownIt({ html: true, ... })`。
- 净化器不剥 `id`：`packages/vviewer-sanitize/src/sanitize.ts:603-607` 的 `MARKDOWN_SANITIZE_CONFIG` 只 `FORBID_TAGS: ['meta']`，无 id 相关禁项；DOMPurify 默认放行 `id` 属性。实测 `sanitizeHtml('<h2 id="user-content-a">A</h2>')` 后 id 仍在。
- 调用点：`packages/vviewer-markdown/src/markdownRenderer.ts:678`（`assignHeadingIds(doc)`，在 `remapHeadingHashLinks(doc)`（`:679`）之前、`target.replaceChildren(...)` 挂载之前）。

### 0.3 双端一致性：远程档同形态，且**修法必须分档处理**（本方案与初始 brief 的关键分歧）

远程档链路：`apps/web/src/lib/viewer.ts:529` `remoteMarkdown()` → `POST /api/compute/markdown` → 服务端 `server/core/src/compute/markdown.rs:54` `render()` → **comrak 1.2.0**（`server/Cargo.lock` pin `1.2.0`，`server/core/Cargo.toml:71` `default-features = false, features = ["shortcodes"]`）→ HTML 回前端 → `apps/web/src/lib/viewer.ts:569` `computeRouter.routeMarkdown(...)` → 注入 `setMarkdownBackend` → 与本地档**同一条** `renderMarkdownInto` 管线（`packages/vviewer-markdown/src/markdownRenderer.ts:641` 起）→ 同样过 `assignHeadingIds`（`:678`）。

**关键事实（实测，编译 comrak 1.2.0 跑真实 `markdown_to_html`）**：

1. comrak 开了 `header_id_prefix = "user-content-"` + `header_id_prefix_in_href`（`server/core/src/compute/markdown.rs:79-80`），故**远程档每个 markdown 标题由服务端预填了 id**：
   `<h1 id="user-content-a">A<a href="#user-content-a" ... class="anchor"></a></h1>`。
2. comrak 的 `reserve_written_ids`（comrak-1.2.0 `src/html.rs:530-566`）只对 **AST 节点**（`NodeValue::Heading` 且带 `explicit_id`，`html.rs:518`）预留 id。作者 raw HTML 的 `<h2 id="...">` 走 HTML block 分支，**comrak 看不见它**（且服务端 comrak 未开 `attributes` feature，`explicit_id` 返回 `None`，见 `html.rs:526`）。
3. → **远程档的重复 id 在服务端 HTML 里就已产生**，与本地档同形态，且**与文档序无关**（comrak 侧不感知作者 id）：
   `<h2 id="user-content-a">A</h2>` + `# A` → comrak 输出 `<h1 id="user-content-a">` 与 `<h2 id="user-content-a">` —— **两个同名 id**。
4. → **初始 brief 给出的「第一轮预收全部 heading id（含 heading 自身）」这一改法，在远程档无效**：远程档下所有 markdown 标题**已带 id**，第二轮全部走 `if (h.id)` 分支 `continue`，压根不进入生成路径；预收 `used` 不会改名任何元素。实测：远程档 HTML 过一遍「预收版」`assignHeadingIds` 后重复 id 依然是 `['user-content-a']`。
5. → **远程档要修，必须有「改已有 id」的机制**。而 `assignHeadingIds` 的既有语义是「有 id 的标题保留原值」（`:318-319` 注释），不能整体改名——否则作者显式 id 会被覆盖，与裁决 A 冲突。

**结论（方案选型的决定性依据）：** 修法必须能区分「**引擎产物标题**」与「**作者/外部 id**」，并只让**引擎侧**让位。本方案用**引擎自产锚 `a.anchor[data-heading-content]`** 作判别标记：

- 本地档 markdown-it 引擎为每个 markdown 标题产出自产锚：`packages/vviewer-markdown-engine/src/engine.ts:135`（`class="anchor"` + `data-heading-content`）。
- 远程档 comrak 同样产出自产锚：comrak-1.2.0 `src/html.rs:845-858`（`class="anchor"` + `data-heading-content`，锚块）。
- 作者 raw HTML 标题**没有**这个自产锚。

→ 判别式（2026-12-20 评审订正）`el.matches('h1, h2, h3, h4, h5, h6') && el.querySelector('a.anchor[data-heading-content]') !== null` 在**两端一致地**区分「引擎产物」与「作者/外部产物」；再与第二轮生成集 `generated` 取或。`matches` 前置不可省（防包裹容器误判，见 §0.5），标题内保持**后代选择器**（不收紧为直接子代，见 §3.1/§4）。既有代码已在同文件用 `h.querySelector('a.anchor')` 作同类判别，本方案沿用同一标记族，不引入新约定。

### 0.4 双端一致性验收（实测矩阵）

在沙箱里以同一逻辑文档分别喂「本地档形态」（markdown-it 真输出）与「远程档形态」（comrak 1.2.0 真输出），跑拟议实现：

| 逻辑文档 | 本地档结果 | 远程档结果 | 两端一致 | 重复 |
|---|---|---|---|---|
| 作者在后 | `H1#user-content-a-1` `H2#user-content-a` | 同左 | ✅ | 无 |
| 作者在前 | `H2#user-content-a` `H1#user-content-a-1` | 同左 | ✅ | 无 |
| 两同名标题 + 作者 id | `H1#user-content-a-2` `H2#user-content-a` `H1#user-content-a-1` | 同左 | ✅ | 无 |
| 作者 id + 非标题元素 id 同名 | `DIV#user-content-a` `H1#user-content-a-1` | 同左 | ✅ | 无 |
| 无作者 id（回归） | `H1#user-content-a` `H2#user-content-a-1` `H1#user-content-a-2` | 同左 | ✅ | 无 |
| 无 id raw HTML 标题 + 作者显式 id（两序） | `H2#user-content-foo-1` `H2#user-content-foo`（作者在前则 `foo` / `foo-1`） | 同左 | ✅ | 无 |

**要点**：作者在前 / 在后**归一**到同一形态（`user-content-a` / `user-content-a-1`），消除文档序依赖；两端逐字一致。

### 0.5 评审反例（2026-12-20 实测）与修订后的判别式

- **包裹容器（远程）**：`<div id="user-content-a">\n\n# A\n\n</div>` 经 comrak 输出 `<div id="user-content-a"><h1 id="user-content-a">A<a … data-heading-content="A" class="anchor"></a></h1></div>`。若判别式不限定 heading，div 的 `querySelector` 命中内部 h1 的锚 → div 被当引擎产物 → h1 不改名 → 仍重复。修订后（`matches(heading)` 前置）：div 保留 `user-content-a`，h1 改名 `user-content-a-1`。本地档同文档走第一轮避让（div id 进 used）已得 `DIV#a` / `H1#a-1`（改前已绿，非回归守卫）。
- **无 id 的 raw HTML 标题撞文档后部作者显式 id**：`<h2>Foo</h2>\n\n<h2 id="user-content-foo">Bar</h2>` 修订前得两个 `user-content-foo`；修订后（`generated` 集认引擎侧）得 `H2#user-content-foo-1` / `H2#user-content-foo`，交换两序得 `foo` / `foo-1`（归一）。
- **未闭合行内 HTML 标题**：`# A <span>` 的引擎自产锚在 DOM 中落在 `span` 内（非 h1 直接子代）——判别式必须保持标题内后代选择器，不得收紧为直接子代。
- 随机 100 例碰撞偏向 fuzz：仅锚判别版漏 6 例，修订版 0 例。

---

## 1. 方案（选定路线 + 为什么选它 + 为什么选别的）

### 1.1 选定路线：**共享管线内追加「撞名收口」第三轮**（不改前两轮语义）

在 `assignHeadingIds` 现有两轮之后、锚 href 收口轮（`:365-369`）之前，插入一轮：

```
第三轮（撞名收口；第二轮另建 generated 集记下「本函数生成 id」的标题）：
  const isEngineHeading = (el) =>
    el.matches('h1, h2, h3, h4, h5, h6') &&
    el.querySelector('a.anchor[data-heading-content]') !== null;   // 包裹容器不误判；保持后代选择器
  const isEngineOwned = (el) => generated.has(el) || isEngineHeading(el);
  const claimed = new Set([LIGHTBOX_OVERLAY_ID]);
  const domIds = new Set();
  for (const el of root.querySelectorAll('[id]')) {
    domIds.add(el.id);
    if (!isEngineOwned(el)) claimed.add(el.id);   // 作者/外部显式 id 优先，不改名
  }
  for (const h of headings) {
    if (!h.id || !isEngineOwned(h)) continue;      // 作者标题保留原 id
    if (!claimed.has(h.id)) { claimed.add(h.id); continue; }
    let n = 1, cand = `${h.id}-${n}`;
    while (claimed.has(cand) || domIds.has(cand)) { n += 1; cand = `${h.id}-${n}`; }
    h.id = cand; claimed.add(cand); domIds.add(cand);
  }
```

> 评审订正（2026-12-20）：判别式加 `matches('h1, …, h6')` 前置（防远程包裹 div 被误判为引擎产物）且保持标题内**后代选择器**（不收紧直接子代）；另补 `generated` 集，把第二轮生成 id 的标题（含无 id 的 raw HTML 标题——它们无引擎锚）也认定为引擎侧，覆盖同一缺陷类另一半（§0.5）。实现见 `packages/vviewer-markdown/src/markdownRenderer.ts:400-426`。

**为什么选它：**

1. **单点修复，双端同步**：改在共享管线一处，`renderMarkdownInto` 的本地档与远程档两条分支都过它（`packages/vviewer-markdown/src/markdownRenderer.ts:641-679`）——**远程档自动修好**，无需改服务端 Rust。
2. **满足裁决 A 的语义**：作者显式 id **原样保留**，让位的是引擎侧产物——不丢功能、不越权改语义，与既有注释「作者 id 不被标题占用」（`:315-317`）一致。
3. **不改前两轮语义 ⇒ 既有行为零回归**：现有单测夹具（`packages/vviewer-render-text/test/markdownRenderer.test.ts:83-107`）与 MD-14/MD-15 断言的 id 序列**逐字不变**（实测「无作者 id（回归）」行与现行输出一致）。
4. **消除文档序依赖**：作者在前/在后归一（实测矩阵第 1、2 行）。
5. **幂等**：第三轮只改「与他人撞名」的引擎标题；改完不再撞；第二次调用无操作（实测两次调用输出一致）。

### 1.2 为什么**不**选其他路线

| 备选 | 否决理由（均经核实） |
|---|---|
| **B1. 净化器剥 heading 的 `id`** | 丢功能：作者刻意指定 id 做外部锚点（裁决已排除）；且净化器越权改语义——`packages/vviewer-sanitize/src/sanitize.ts` 的职责是安全净化，不是内容语义改写。 |
| **B2. brief 建议的「第一轮预收全部 heading id 进 `used`」** | **远程档无效**（§0.3 第 4 点，已实测）：远程档所有标题已带 id，第二轮不走生成路径；预收 `used` 不会改名任何元素 → 远程档重复 id 依旧存在。且本地档下它把「作者在前」的 `user-content-a-1` 也保住了（不改名）但**不解决**远程档，两端行为分叉。 |
| **B3. 改服务端 comrak 侧（让 comrak 预留作者 raw HTML id）** | comrak 走 HTML block 分支不产节点，作者 id 在 comrak 侧**不可见**（§0.3 第 2 点）；要修得改 comrak 上游或改服务端渲染流程，超出「一处共享管线修复」的边界，且会引入 Rust 侧改动 + 服务端测试面。 |
| **B4. 改 `packages/vviewer-markdown-engine/src/engine.ts` 的 `installHeadingAnchors`** | 该函数只产**锚 href**（`:135`），不产标题元素 id（远程档才由 comrak 预填 id）——本地档改它治不了远程档，且本地档 id 由富化侧 `assignHeadingIds` 分配（职责分层在此）。 |
| **B5. 在 `assignHeadingIds` 里整体重命名所有带 id 的标题** | 违反「作者显式 id 保留原值」（`:318-319` 注释与既有单测 `markdownRenderer.test.ts:99` 断言 `custom-id` 原样保留）⇒ 既有单测红，且丢作者锚点功能。 |

### 1.3 与「不预收 used」的关系（实现要点）

第三轮只处理**已存在的重复**；第一轮仍只收非标题元素 id（`:343-345` 语义不变）——**不要**在第一轮把 heading 的 id 也塞进 `used`。理由（实测）：

- 若第一轮预收作者标题 id（brief 的 B2），本地档「两同名标题 + 作者 id」会得到 `user-content-a-1` / `user-content-a` / `user-content-a-1-1`——**尾部出现 `-1-1` 双后缀**，形态劣化；而选定路线得到 `user-content-a-2` / `user-content-a` / `user-content-a-1`，与远程档 comrak 形态逐字一致（comrak 对同名标题给 `-1`，见 §0.3 与实测矩阵第 3 行）。

---

## 2. 要改的文件清单

| 文件 | 改什么 | 规模 |
|---|---|---|
| `packages/vviewer-markdown/src/markdownRenderer.ts` | ① `assignHeadingIds` 函数体追加第三轮「撞名收口」；② **订正该函数的长注释**（`:311-340`）：把「预填排除 heading 自身，否则会被自己的 id 判为冲突而改名」（`:318-319`）的表述改为准确语义，并写明「为何由『预收』改为『收口轮』」（远程档 comrak 预填 id 使预收无效）；③ 在 `:315-317` 补写第三轮的判别标记来源（`a.anchor[data-heading-content]`，与 `:367` 的既有判别同族） | +25 行左右（含注释） |
| `packages/vviewer-markdown/test/headingIds.test.ts`（**新建**） | 单测：两种文档序 + 非标题元素 id 仍避让 + 幂等 + 远程档形态（comrak 预填 id）+ 回归（无作者 id 时序列不变） | 新文件 ~180 行 |
| `apps/web/e2e/t-md.spec.ts` | 新增 e2e 锚（编号 **MD-16**，见 §3.3 编号裁决）：作者 raw HTML 标题自带 id 与同名标题撞名 → 断言文档内 id 全局唯一 + 引擎自产锚 href 自一致 + 无死链 | +~70 行 |
| `docs/e2e/markdown-html-docs.md` | 追加 §11「重复 DOM id 撞名场景（MD-16）」：场景行 + **恒真性自查行**（每条断言对应「什么产品改动会打红」） | +~12 行 |
| `docs/e2e/README.md` | §2.1 特性域文档表：markdown 域编号列由 `MD-01~13、MD-14~15` 改为 `MD-01~13、MD-14~16`；场景数 15 → 16 | 1 行 |

**不需改**：`packages/vviewer-markdown-engine/`（本地引擎不改）、`server/`（服务端不改）、`packages/vviewer-sanitize/`（净化器不改）、`apps/web/src/lib/i18n/catalogs/en/*.ts`（**en 目录值不得改动**——本项无文案改动）。

---

## 3. 关键实现细节（易错点）

### 3.1 实现锚点与顺序（`packages/vviewer-markdown/src/markdownRenderer.ts`）

- 插入位置：**第二轮循环结束之后、锚 href 收口轮（`:365-369`）之前**。
  - 必须在收口轮**之前**：收口轮把 `a.anchor` 的 href 改写为 `#${h.id}`（`:368`）——若先收口再改名，锚 href 会指向旧 id（死链）。
  - 必须在第二轮**之后**：第三轮要判别「引擎产物 vs 作者产物」，而引擎产物身份由 `a.anchor[data-heading-content]` 决定（第二轮不碰锚）。
- 判别式（评审订正版）：`el.matches(HEADING_SELECTOR) && el.querySelector('a.anchor[data-heading-content]') !== null`，再与第二轮生成集 `generated` 取或（`isEngineOwned`）。
  - **`matches(HEADING_SELECTOR)` 前置不可省**：`querySelector` 是后代搜索——远程档 `<div id="user-content-a"><h1 id="user-content-a">…<a class="anchor" data-heading-content="A"></a></h1></div>` 的 div 会命中内部锚，不加前置就被误判为引擎产物、h1 不改名、仍重复（§0.5 实测）。
  - **用 `data-heading-content` 而非仅 `class="anchor"`**：作者 raw HTML 里手写 `class="anchor"` 的可能性虽低，但 `data-heading-content` 是两端引擎都稳定产出的属性（本地 `engine.ts:135`；远程 comrak `html.rs:845-858`），更严格。
  - **保持标题内后代选择器，不收紧为直接子代**：未闭合行内 raw HTML 标题（如 `# A <span>`）的锚在 DOM 中落在 `span` 内（非 h1 直接子代）——直接子代会把真实 markdown 标题误判为作者侧（§0.5 实测）；§4 风险表已同步删除直接子代表述。
- 改名目标串：`<原 id>-N`（N 从 1 起，取首个**全文未被占用**者）。**不要**用 `user-content-` 前缀重新走 `anchorize`——那会破坏 comrak 已定的序列（远程档 comrak 对同名标题已分配 `-1`，见 §0.3）。
  - 实测：本地档「两同名标题 + 作者 id」在第三轮改名后为 `user-content-a-2` / `user-content-a` / `user-content-a-1`，与远程档 comrak 形态逐字一致 → **两端同形**（这是 D8 双引擎对拍的口径要求）。
- **不要**动第一轮（`:343-345`）的「只收非标题元素 id」语义，也**不要**动第二轮的「有 id 的标题保留原值」分支（`:349-354`）——它们是既有行为的锚（§1.3）。

### 3.2 单测写法（`packages/vviewer-markdown/test/headingIds.test.ts`，新建）

- 装置：jsdom + `DOMParser`（`vitest.config.ts` 已设 `environment: 'jsdom'`）。导入 `assignHeadingIds`（`../src/markdownRenderer`）；本地形态直接用**真实本地引擎输出**（`createMarkdownEngine().render` → `sanitizeHtml` → `DOMParser`，与 `renderMarkdownInto` 净化后段同形）。
- **两类夹具形态必须区分**（否则「双端一致」是同一串的空转，且裸 DOM 测不到真实判别）：
  - 本地态：markdown 标题经 `engine.ts:135` 产锚（`a.anchor[data-heading-content]`），标题无 id（第二轮生成）；作者 raw HTML 标题 `<h2 id="user-content-a">A</h2>` 无锚。管线本地形态的标题必经引擎锚；裸 `<h1>A</h1>`（无锚、无引擎 id）不是管线可达形态（修订版 `generated` 集也能处理它，但单测本地夹具统一用真实引擎输出）。
  - 远程态：手写 comrak 1.2.0 输出串（`<h1 id="user-content-a">A<a href="#user-content-a" aria-label="Link to heading 'A'" data-heading-content="A" class="anchor"></a></h1>` + `<h2 id="user-content-a">A</h2>`），与 `server/core/src/compute/markdown.rs` 的 `baseline_heading_id_and_empty_title` 冻结基线逐字同形；comrak 升级改锚形态时对应用例会红提示复核。
- 覆盖用例（15 例，含评审反例）：本地/远程 × 作者前/后；两同名+作者；无 id raw HTML 标题 vs 作者显式 id 两序；无 id markdown 标题（本地生成/远程预填）vs 作者显式 id 两序；非标题元素 id 避让（本地改前已绿 / 远程第三轮让位）；本地包裹 div（非回归）；远程包裹 div（`matches` 前置回归锚）；未闭合行内 span 标题（后代选择器回归锚）；作者手写 `class="anchor"` 无 `data-heading-content`（属性判别回归锚）；无作者 id 序列不变；幂等（同时比对 `a.anchor` href）；双端一致性（同一逻辑文档的本地形态与 comrak 形态逐字一致，基于不同输入）。
- **恒真性自查（逐格；「删第三轮」时是否转红）**：

  | 用例 | 删第三轮是否转红 | 打红的产品改动 |
  |---|---|---|
  | 本地·作者在后 | 红 | 第三轮被删/判别式错 → 退回重复 id |
  | 本地·作者在前 | 绿（改前已 `H2#a` / `H1#a-1` 无重复）→ 非回归守卫 | 第三轮误改 → 序列漂移 |
  | 远程·作者在后 | 红 | 同上（服务端 comrak 产出即撞名） |
  | 远程·作者在前 | 红 | 同上（与文档序无关） |
  | 两同名+作者 | 红 | 第三轮被删或候选避让错 → 重复/错形 |
  | 无 id raw HTML 标题 vs 作者 id | 作者在后红 / 作者在前绿（非回归守卫） | 漏 `generated` 集 → 后序仍重复 |
  | 无 id markdown 标题 vs 作者 id | 作者在后红 / 作者在前绿（非回归守卫） | 同上（两端形态一致） |
  | 非标题元素 id 避让 | 本地绿（非回归守卫，第一轮已避）/ 远程红 | 第一轮语义被改坏（本地）；远程不改名 |
  | 远程包裹 div | 红 | 判别式漏 `matches(heading)` → div 被当引擎产物 → 仍重复 |
  | 未闭合 span 标题 | 远程红 / 本地绿（非回归守卫） | 判别收紧直接子代 → 远程 h1 被误判作者侧 → 仍重复 |
  | 作者手写 `class="anchor"` 无 `data-heading-content` | 绿 | 判别去掉 `data-heading-content` → 作者 id 被改 |
  | 无作者 id 回归 | 绿（改前改后逐字相同） | 第三轮误伤无撞名标题 → MD-14/MD-15 序列漂移 |
  | 幂等（含 href） | 红（重复） | 第三轮非幂等 → 第二次再改名/锚 href 变 |
  | 双端一致性 | 红（重复） | 本地/远程结果分叉 |

### 3.3 e2e 锚设计（`apps/web/e2e/t-md.spec.ts`）

- **编号裁决：MD-16**（**不用 brief 建议的 SC-27**）。
  - `SC-27` 已在旧计划表分配给设置中心域（`docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md:199`，标 ✅ 做但未落地；`docs/e2e/settings-center.md` 与 `b-settings-center.spec.ts` 均无 SC-27 落地锚）→ 不占用；且本项属 markdown 域，故改用 MD 段续编。
  - `MD-16` 原为旧计划 `:216` 的候选（「仅含图片的标题本地取 `user-content--1`」，未实施）→ 本项占用 MD-16；旧计划 MD-16 行已注明改用途，图片标题候选顺延 **MD-17**（全仓未占用）。
  - **全局唯一**：`tools/e2e-scenario-id-guard.mjs` 判「同一编号出现在 ≥2 个 spec 文件即红」；MD-16 现仅出现在 `t-md.spec.ts`（本项新增）→ 合规。
- **落点**：`apps/web/e2e/t-md.spec.ts`（markdown-html-docs 域既有落点，MD-14/MD-15 同文件同通道）。
  - **不用** `b-about-build-info.spec.ts`（那是设置中心/关于节域，与 markdown 域无关）。
- **注入通道**：复用该文件既有的 `injectDir` + `openTreeFile`（`apps/web/e2e/t-md.spec.ts:9` 导入自 `./b-markdown-html-docs-helpers`），纯客户端、零 server 依赖、零外网。
- **夹具**（markdown 源，注意 raw HTML 块需与标题间留空行，否则会被并入段落）：

  ```md
  # 撞名标题

  <h2 id="user-content-撞名标题">撞名标题</h2>
  ```

  - 本地档（markdown-it `html: true`）→ `<h1>撞名标题<a ... class="anchor"></a></h1>` + `<h2 id="user-content-撞名标题">撞名标题</h2>` → 撞名。
  - 远程档（comrak 预填）→ `<h1 id="user-content-撞名标题">` + `<h2 id="user-content-撞名标题">` → 撞名。
  - 用 CJK 而非 ASCII：CJK slug 保留（`engine.ts:89` 的 `baseSlug` 保留 `\p{L}`），id 形态可读且不易与其他形状混淆。
- **断言清单**（全部用 Playwright `expect`，无固定 sleep；flaky 风险点用 `expect.poll` 自动重试）：
  1. **正向在场（防空断言）**：`.vv-markdown h1` 计数 = 1、`.vv-markdown h2` 计数 = 1；h2 文本 = 「撞名标题」。
  2. **作者 id 原样保留**：`h2` 的 id = `user-content-撞名标题`（裁决 A 的语义锚）。
  3. **引擎侧 id 与作者 id 不同**：`h1` 的 id ≠ `user-content-撞名标题`。
  4. **文档内 id 全局唯一**：`page.evaluate` 收集 `.vv-markdown` 内全部 `[id]` → 断言 `new Set(ids).size === ids.length` 且 `ids.length >= 2`（**正向计数先立，防「面为空则无重复」恒真**）。
  5. **引擎自产锚 href 与标题 id 自一致**：`.vv-markdown h1 a.anchor` 的 href = `#${h1.id}`；且 h2（作者 raw HTML，**无引擎自产锚**）不应被凭空塞进锚 → h1 `a.anchor` 计数 = 1、h2 `a.anchor` 计数 = 0。**此条抓「改名发生在锚 href 收口之后」的次序错**（href 仍指旧 id，而旧 id 由作者 h2 持有——零死链抓不到）。
  6. **无死链（不变量守卫）**：`.vv-markdown` 内所有 `a[href^="#"]` 的目标 id 均在文档内存在（`querySelector('[id="..."]')` 非空），先立正向计数 `inPageAnchorCount >= 1`。**注意它抓不到「href 先写、改名在后」的次序错**（旧 id `user-content-撞名标题` 仍由作者 h2 持有仍可命中）——次序错归第 5 条自一致断言。
  7. **无错误卡片**：`.vv-error-card` 计数 = 0。
- **不要**在本用例里断言「h1 的 id 恰为 `user-content-撞名标题-1`」这类逐字后缀——后缀形态随实现演化（MD-15 已有先例：「不写死具体序号」，`docs/e2e/markdown-html-docs.md:180`）。**逐字断言只钉「id 唯一 + 作者 id 保留 + 锚自一致 + 无死链」这四条不变量。**
- **双引擎一致性**：本用例跑在本地档（`injectDir` 走 auto 策略的本地管线）。远程档形态由**单测**覆盖（§3.2 末条），并在 e2e 注释里写明「修法位于共享富化管线（`packages/vviewer-markdown/src/markdownRenderer.ts`），本地档与远程档同一函数、同一判别式，双端同步生效」。

### 3.4 域文档登记（`docs/e2e/markdown-html-docs.md`）

- 追加 §11，含**场景行**（编号 / 场景 / 期望 / 契约依据）+ **恒真性自查行**（逐条断言 → 什么产品改动会打红）。
- 契约依据列引 `packages/vviewer-markdown/src/markdownRenderer.ts` 的 `assignHeadingIds` 及其第三轮判别式，并注明远程档 comrak 预填 id 的事实（`server/core/src/compute/markdown.rs:79-80`）。
- 同步 `docs/e2e/README.md` §2.1 的 markdown 域编号列与场景数。

---

## 4. 风险与回退

| 风险 | 影响 | 缓解 | 回退 |
|---|---|---|---|
| **第三轮误伤无撞名标题** → 既有 id 序列漂移 | MD-14/MD-15 与既有单测红 | 判别式要求「与**非引擎产物**元素同 id」才动手；单测钉「无作者 id 时序列逐字不变」 | 单独 revert 第三轮（改动集中在一个函数内） |
| **作者 raw HTML 里手写了 `class="anchor"` + `data-heading-content`** | 该作者标题被误判为引擎产物 → 撞名时它的 id 被改名 | 判别式要求标题元素自身（`matches(h1…h6)`）且标题内后代含 `a.anchor[data-heading-content]`（作者手写极难同时满足且落在标题内）；**不收紧为直接子代**（会误判 `# A <span>` 这类未闭合行内 HTML 的真实 markdown 标题）；文档写明该边界 | 语义仲裁（作者手写引擎锚属极低概率边界） |
| **`data-heading-content` 属性被净化器剥掉** → 判别式失效 | 远程档不修 | 已核实 `MARKDOWN_SANITIZE_CONFIG`（`packages/vviewer-sanitize/src/sanitize.ts:603-607`）无剥 data-* 规则，且 `ALLOW_DATA_ATTR: true`；本地档实测净化后属性仍在 | 判别式回退到 `a.anchor`（更宽但仍两端一致） |
| **远程档 comrak 形态与手写模拟形态漂移**（未来 comrak 升级改锚形态） | 远程档单测的模拟输入不再代表真实输出 | 模拟形态取自 comrak-1.2.0 真实输出逐字比对（§0.3）；升级 comrak 时该单测会红 → 提示复核 | 更新模拟串 |
| **改动波及所有 markdown 渲染**（`assignHeadingIds` 是所有 markdown 文档的必经点） | 大面积渲染回归 | 改动只在「引擎产物 id 与非引擎产物 id 撞名」时生效，其余路径逐字不变；本地单测 + 域文档双锚 | revert 单函数 |
| **e2e 端口 4173 与并行任务争用 / `--no-build` 跑旧产物** | 门禁假红或证明不了修复进产物 | 设计阶段不跑 playwright；实现阶段串行跑 `node .temp/e2e-gate/run.mjs --label dupdomid --spec e2e/t-md.spec.ts`（**去掉 `--no-build`**——改了 `markdownRenderer.ts` 须让 gate 触发 `pnpm --filter web build:e2e` 重建产物；`--no-build` 仅用于确认产物晚于本次改动后的复跑）。本次实现阶段因并行任务占 4173 端口按任务纪律未运行 playwright | 换 label 串行重跑 |

**回退粒度**：全部改动落在 `assignHeadingIds` 一个函数 + 一个新单测文件 + 一个 e2e 用例 + 两处文档。回退 = revert 单个 commit（`fix(markdown): 消除作者 raw HTML 标题 id 与生成 id 撞名产生的重复 DOM id`），无需回退服务端或引擎。

---

## 5. 验证方式

### 5.1 类型检查与静态自检（**本阶段不跑 playwright**）

```bash
cd /share/rw/repo/server/vviewer
# 类型检查（仓内聚合脚本：packages/* + apps/vscode + apps/web/e2e tsconfig + web 侧）
pnpm typecheck
# Lint（仓内 eslint 全量）
pnpm lint
```

**判据**：两者均零 error（`pnpm typecheck` 退出码 0；`pnpm lint` 退出码 0、无新增 warning）。

### 5.2 单测（实现阶段）

```bash
cd /share/rw/repo/server/vviewer
# 新增单测（packages/vviewer-markdown）
npx vitest run packages/vviewer-markdown/test/headingIds.test.ts
# 既有相关单测零回归
npx vitest run packages/vviewer-markdown/ packages/vviewer-render-text/
npx vitest run packages/vviewer-markdown-engine/
```

**判据**：
- 新单测全绿，且**幂等断言**（两次调用输出一致）、**两端一致性断言**（本地形态与远程形态结果逐字相同）、**回归断言**（无作者 id 时序列与现行输出一致：`user-content-a` / `user-content-a-1` / `user-content-a-2`）。
- `packages/vviewer-render-text/test/markdownRenderer.test.ts` **32 例全绿**（当前基线：实测 32 passed）——该文件含「既有 id 保留」断言（`:99` 期望 `custom-id` 原样保留）与 overlay 避让断言（`:166`），是最强回归闸。

### 5.3 e2e（实现阶段；本阶段按纪律不跑）

```bash
cd /share/rw/repo/server/vviewer
# 本地门禁执行器（禁裸 build；--no-build 复用现有产物）
node .temp/e2e-gate/run.mjs --label dupdomid --spec e2e/t-md.spec.ts
```

**必须去掉 `--no-build`**：该选项跳过 `pnpm --filter web build:e2e` 重建，playwright 走 `vite preview` 服务 `apps/web/build`（当前产物时间戳早于本次改动）→ 改了 `markdownRenderer.ts` 不重建，MD-16 会假红且证明不了修复进产物。`--no-build` 仅用于确认产物晚于本次改动后的复跑。**注（实施 2026-12-20）**：本批因并行任务占用 4173 端口按任务纪律未运行 playwright，只做 typecheck/lint/单测/变异验证与静态自检；e2e 由后续串行门禁执行。

**判据**：
- 新用例 MD-16 在 chromium 与 mobile **两个 project 均 passed**（`apps/web/playwright.config.ts` 的双 project 配置）。
- `t-md.spec.ts` 内既有用例（MD-01/01-2/10/12/14/15 等）**零回归**。
- 门禁日志落 `.temp/e2e-gate/logs/dupdomid.log`。

### 5.4 场景编号守卫与文档一致性

```bash
cd /share/rw/repo/server/vviewer
node tools/e2e-scenario-id-guard.mjs check
```

**判据**：退出码 0（MD-16 只出现在 `apps/web/e2e/t-md.spec.ts` 一个文件；不与既有 31 条 baseline 真重号冲突）。

### 5.5 双端一致性（可选，需服务端 release 产物）

若本地有 `server/target/release/vviewer`（本机当前有，2026-11-19 构建，**早于 comrak 1.2.0 升级（2026-12-03）**，故**不能**用它验证远程档形态），需先 `cargo build --release --manifest-path server/Cargo.toml` 再跑 e2e-server 套件的 D8 对拍（`apps/web/e2e-server/t-cmp.spec.ts`）。**注意**：该套件在 CI 因「只产 debug 产物」被 skip（`docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md:311` 登记的 CI 盲区），故远程档以 §3.2 单测的 comrak 形态模拟为准，本项不依赖 e2e-server。

---

## 6. 任务清单（实现阶段逐条执行）

- [ ] **T1** 改 `packages/vviewer-markdown/src/markdownRenderer.ts`：在 `assignHeadingIds` 第二轮之后、锚 href 收口轮之前插入第三轮「撞名收口」；判别式 `a.anchor[data-heading-content]`；引擎侧改名 `<id>-N`（首个未占用）。
- [ ] **T2** 同文件：订正 `assignHeadingIds` 的长注释（`:311-340`）——「预填排除 heading 自身」改为准确语义；写明第三轮的存在理由（远程档 comrak 预填 id ⇒ 预收 used 无效）与判别标记来源。
- [ ] **T3** 新建 `packages/vviewer-markdown/test/headingIds.test.ts`：两种文档序 + 非标题元素 id 避让 + 幂等 + 远程档（comrak 形态）无重复 + 回归（无作者 id 序列不变）+ 两端逐字一致。断言前置正向在场。
- [ ] **T4** `apps/web/e2e/t-md.spec.ts` 追加 MD-16 用例（injectDir + openTreeFile 通道）：作者 id 保留 + 引擎 id 不同 + 全文 id 唯一（先立正向计数）+ 锚 href 自一致 + 零死链 + 无错误卡片。注释写明「修法位于共享富化管线，双端同步生效」。
- [ ] **T5** `docs/e2e/markdown-html-docs.md` 追加 §11（场景行 + 恒真性自查行）；`docs/e2e/README.md` §2.1 markdown 域编号列与场景数同步；`docs/superpowers/plans/2026-12-11-e2e-post-enrichment-gap-fill.md` 的 MD-16 候选行注明改用途（图片标题候选顺延 MD-17）。
- [ ] **T6** 验证：`pnpm typecheck` + `pnpm lint` + `npx vitest run packages/vviewer-markdown/ packages/vviewer-render-text/ packages/vviewer-markdown-engine/` + `node tools/e2e-scenario-id-guard.mjs check` 全绿。
- [ ] **T7** 提交（原子化，Conventional Commits）：
  `fix(markdown): 消除作者 raw HTML 标题 id 与生成 id 撞名产生的重复 DOM id`
  只 add 上述五个文件（实现 + 单测 + e2e + 两处文档）。

---

## 7. 与初始 brief 的偏差登记（**供裁决复核**）

| brief 结论 | 核实结果 | 本方案处置 |
|---|---|---|
| 「在第一轮收集 used 时，把所有 heading 的 id 也预先收进 used」 | 该改法**只对本地档有效**；远程档所有标题已由 comrak 预填 id（`server/core/src/compute/markdown.rs:79-80`），第二轮不走生成路径 → **远程档重复 id 依旧**（已实测） | 改为**第三轮「撞名收口」**：能改名已有 id → 双端同修 |
| 「修法只需改一处，双端自动同步」 | 结论**成立但机制不同**：共享管线一处改动确实双端生效，但必须用「能区分引擎产物/作者产物」的机制（如 `a.anchor[data-heading-content]`），否则远程档无从下手 | 本方案按此机制落地 |
| 「远程 comrak 亦同形态」 | **成立**，且更重：远程档重复 id 由**服务端 comrak 产出**（comrak 看不见 raw HTML 的 id），且**与文档序无关** | 单测覆盖远程档形态；e2e 注释写明双端生效 |
| 「在 packages/vviewer-markdown/test/ 下补测试」 | 成立 | 照此落点新建 `headingIds.test.ts` |
| 「新增一条黑盒用例（建议编号 SC-27）」 | **SC-27 已在旧计划表 :199 分配给设置中心域、未落地不占用**；本项属 markdown 域 | 改用 markdown 域 **MD-16**（旧计划 :216 候选未实施，已在旧计划注明改用途、图片标题候选顺延 MD-17） |

---

## 8. 评审订正与落地记录（2026-12-20）

评审 6 条必须修正项逐条落地：

1. **判别式判错对象**：`isEngineHeading` 限定为 `el.matches('h1, h2, h3, h4, h5, h6') && el.querySelector('a.anchor[data-heading-content]') !== null`；保持标题内后代选择器（不收紧直接子代）；§3.1 与 §4 的矛盾表述已删改。
2. **同一缺陷类另一半**：第二轮建 `generated` 集，`isEngineOwned = generated.has(el) || isEngineHeading(el)`；第三轮以 `claimed` + `domIds` 集合收口——无 id raw HTML 标题获生成 id 后撞后部作者显式 id 的场景已修（§0.5）。
3. **单测夹具形态**：`headingIds.test.ts` 本地夹具走真实本地引擎输出、远程夹具走 comrak 1.2.0 形态串（两类不同输入）；一致性断言比对本地形态与远程形态；幂等断言同时比对 `a.anchor` href。裸 `<h1>` 非管线可达形态已在 §3.2 写明。
4. **打红映射**：自一致断言（`h1 a.anchor` href === `#${h1.id}`）抓次序错；零死链仅作不变量守卫（旧 id 仍由作者 h2 持有，抓不到次序错）。单测与 e2e 的「删第三轮是否转红」已逐格标注（§3.2 表 + `docs/e2e/markdown-html-docs.md` §11）。
5. **验证命令**：§4/§5.3 已去掉 `--no-build`；本次实现阶段按任务纪律未跑 playwright（并行任务占 4173 端口）。
6. **SC-27 事实引用**：§3.3/§7 已改为「旧计划表 :199 分配给设置中心域、未落地不占用」；旧计划 `:216` 的 MD-16 行已注明改用途（图片标题候选顺延 MD-17）。

**落地验证记录**：`npx vitest run packages/vviewer-markdown/test/headingIds.test.ts` 15 passed；既有 `packages/vviewer-markdown/`、`packages/vviewer-render-text/`、`packages/vviewer-markdown-engine/` 回归通过；变异验证（删第三轮 12/15 红、去 `matches` 前置 2 红、收紧直接子代 1 红、去 `data-heading-content` 1 红、去 `generated` 集 1 红）全部按预期翻红；typecheck / lint / 场景编号守卫（MD-16 仅 `t-md.spec.ts` 一处）通过。`server/target/release/vviewer` 为 2026-11-19 构建（早于 comrak 1.2.0 升级 2026-12-03），不可用于验证远程档形态；远程档以单测的 comrak 1.2.0 形态模拟为准。
