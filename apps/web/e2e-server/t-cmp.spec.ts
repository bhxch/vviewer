import { menuConnectServer } from '../e2e/tabbar-menu';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { stopServer, waitHealthy } from '../e2e/serverHarness';
import { SERVER_BIN as BIN } from './serverBin';
import { assertInstanceMatches } from './instance';

/**
 * compute-global-search 域补缺 · 本轮新增（t- 前缀，docs/e2e/compute-global-search.md）。
 * 缺口口径见 e2e 域盘点（2026-10-10）：既有覆盖 b-compute-global-search-server.spec.ts
 * 已锚定 CMP-02 主链路 / CMP-03 指示 / CMP-04 / CMP-06~12，本文件只补四条缺口，不重写：
 *
 * - CMP-01/2：/api/health 的 computeLanguages 宣告端到端锚点——设计文档
 *   （2026-10-09-full-grammar-alignment-design.md L56/L125）阶段 1 验收「health 宣告
 *   全量语言集」，此前仅 server 单测覆盖（queries.rs 排序+抽样、health.rs 排序+抽样），
 *   两个 e2e 套件零断言。Task 7（spec §5.6）起 grammar 动态库加载成功即宣告
 *   compute-highlight 与排序 computeLanguages（与 --compute 解耦）：compute 实例与
 *   主实例（无 --compute）都宣告同一份「本次构建实际生效」语言集——断言集合相等 +
 *   canonical 排序 + 集内抽样；--compute 只决定是否追加 compute 能力。CI 期望由
 *   grammar-lib 自身 `supported_languages()` 产出（effective-languages bin 真值），
 *   本地无该产物时回退启发式（tools/gen-e2e-compute-langs.mjs）。
 * - CMP-02/2：BUG-10 验收 2「关标签重开二次打开可观测更快」——服务端响应缓存
 *   （highlight.rs 64 条 LRU）+ cacheId 会话校验协议（2026-10-17 spec 未决 #6
 *   清偿）：重开同 (path,lang,range) 回传令牌命中极小帧，不重复传输 intervals
 *   本体。断言按阶段 4 range chunk 契约重锚（同签名 chunk 二次体 < 首次 50%）。
 * - CMP-03/2：BUG-22 验收 3 路由矩阵重锚定——原矩阵「rs/go/c/cpp/java/sql→hljs 兜底·
 *   本地」系阶段 1（injections 接线）/阶段 3（auto 不限大小走服务端，文档 L67/L131）
 *   之前的实测；按新契约这些 server-served 宣告集内语言在 auto 下应走 tree-sitter·远程。
 *   既有用例（b-compute-global-search-server.spec.ts:308）仅抽样 py，本用例补原本地组。
 * - CMP-05：同文档 remote/local 两次渲染 DOM 指纹一致（验收①②）——既有覆盖仅有
 *   comrak 直连（m6.spec.ts:180）与 remote 渲染（m6.spec.ts:218），无本地对照。
 *   样例为无围栏 GFM（表格/任务列表/删除线）：围栏会触发本地二级高亮扰动指纹；
 *   数学内容属偏差 #6 已裁决范围，样例不含。comrak 与本地 markdown-it 产物均经
 *   同一 sanitize+enrich 管线（apps/web/src/lib/viewer.ts:104）。首轮执行分诊：
 *   remote 轮护栏全过，local 轮 del 断言 0 命中——删除线双引擎标签不一致
 *   （本地 <s> vs 远程 <del>，同 CAND-md-F1 缺陷类）直接破坏指纹一致验收①②，
 *   整用例转 fixme（CAND-cmp-F1，断言原强度保留）。
 * - CMP-20（C-G7 服务端限制端到端，2026-12-23 残余收口）：highlight 20MB text 413、
 *   range 结构 400 两形态（5001/0 与 text+range）、lineCount 5000 上限值正控、
 *   chunk 读块 413（>20MB 单行 + path+range）、>20MB 文件 range 小窗 200、
 *   markdown 5MB 413（504 的残余登记与单元测试承载见用例注释）
 * - CMP-21（M-B7 双引擎扩展语法/HTML/媒体对拍，2026-12-23 残余收口）：mark/ins/
 *   自动链接（角形态+裸 URL）/原始 HTML（块内行内 + data-* 属性 + raw img 净化占位）/
 *   媒体替换（a→video/audio + 外域 preload=none guard）的外键指纹 remote/local 同形
 *   ——CMP-05/2 头注的「刻意排除」分叉面清单继续生效（样例只用两端收敛形状）
 *
 * 拓扑：主实例 :4174（webServer 自带，无 compute）承担 CMP-01 对照半；
 * 同源 --compute 实例 :4191（beforeAll ensureServe 拉起，afterAll 停止，同
 * b-compute-global-search-server.spec.ts:46-47 模式）承担宣告/矩阵/指纹——同源部署
 * X-VV-Lang 无需 CORS expose，宣告门语义完整（跨源边界见该文件 CMP-02 描述组
 * jsonc 用例注释）。夹具 tcmp- 前缀写入共享 fixture 根，与既有 cg- 前缀互不干扰。
 *
 * 端口占用全局唯一（2026-11 修订）：此前本文件取 :4181，与
 * b-grammar-layers-server 的服务端实例（:4181，仅 --cors-origin、**无 --compute**）
 * **重号**——辅助实例「健康即复用」的语义下，先跑文件的残留进程会让本文件静默改用
 * 无 --compute 的实例 → CMP-01 的 capabilities 断言（无 compute 与 --compute 追加位）
 * 必红。故迁至 :4191（e2e-server 与 web e2e 两套件均未占用），并加
 * 「复用前校验能力集」（./instance.ts）。套件端口占用全表见
 * b-grammar-layers-server.spec.ts 头部注释。
 * ⚠ 端口选取约束：**4190 不可用**——它属 WHATWG fetch 的 bad ports 清单
 * （ManageSieve），Node undici 与 Chromium 的 fetch 直接拒连（报 "bad port"），
 * 症状是 health 轮询永不返回、beforeAll 静默超时。新增端口须避开该清单
 * （4045/4190/5060/5061/6000/6566/6665-6669/6697/10080 等）。
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const WEB_DIST = join(repoRoot, 'apps/web/build');
const FIXTURE = process.env.VV_E2E_SERVER_FIXTURE ?? join(repoRoot, '.temp/e2e-server-fixture');
const BASE = 'http://127.0.0.1:4174'; // webServer 主实例（无 compute）
const PORT_COMPUTE = 4191; // 同源 --compute 实例（本轮专用，端口全局唯一）
const COMPUTE_BASE = `http://127.0.0.1:${PORT_COMPUTE}`;

function spawnServe(port: number, extraArgs: string[]): ChildProcess {
  return spawn(
    BIN,
    ['serve', '--root', FIXTURE, '--web-dist', WEB_DIST, '--port', String(port), ...extraArgs],
    { stdio: ['ignore', 'inherit', 'inherit'] }
  );
}

let computeServer: ChildProcess | null = null;

test.beforeAll(async () => {
  // ---- 夹具（tcmp- 前缀，幂等） ----
  mkdirSync(FIXTURE, { recursive: true });
  // CMP-05：无围栏 GFM 样例（表格 + 任务列表 + 删除线；不含数学——偏差 #6 已裁决范围）
  writeFileSync(
    join(FIXTURE, 'tcmp-md-gfm.md'),
    [
      '# 指纹样例',
      '',
      '普通段落，含 **粗体**、*斜体* 与 ~~删除线文本~~。',
      '',
      '| 设备 | 状态 |',
      '| --- | --- |',
      '| 传感器 A | 在线 |',
      '| 传感器 B | 离线 |',
      '',
      '- [x] 已完成任务',
      '- [ ] 待办任务',
      ''
    ].join('\n')
  );
  // CMP-05/2 夹具（D8 的 id/href 维度对拍）：description list + 重名中文标题
  // + **空标题** + 本次升级判定的其余「两端同形」形状。
  //
  // 本仓 comrak 0.56.0→1.2.0 跨 v1.0.0/v1.1.0/v1.2.0 三个 minor，其 CHANGELOG
  // 明载多个**已开启**扩展的输出变更。逐形状双版本对拍后判读（详见
  // task-10-report.md「Fix 轮次 1」的 dualprobe 全量 dump）：
  //   · description lists（v1.2.0 spec）：「`:` 遵循 list marker 规则」→ `a` + 单独
  //     的 `:` 行、描述项内容从下一行开始、内容 5 空格成缩进代码——这四种形状 0.56.0
  //     与 1.2.0 输出**不同**，且 1.2.0 的输出**与本地 markdown-it-deflist 同形**
  //     → 双端收敛，用例得以覆盖。
  //   · description lists（v1.2.0 spec）「描述列表后的空行不再惰性续接」→ 列表项内的
  //     描述列表 + 空行 + 后续文本：0.56.0 出裸文本续接（`</dl>c`），1.2.0 出独立段落
  //     （`</dl><p>c</p>`）——1.2.0 与本地**同形** → 双端收敛，用例得以覆盖。
  //   · tasklist rc.2「marker 必须字面出现」——实体引用 `&#91;` 不算 marker：
  //     0.56.0 仍渲染成勾选框（`<input type="checkbox" checked>` + enrich 归一的
  //     `li.task-list-item`/`ul.contains-task-list` 类名），1.2.0 出字面 `[x] foo`
  //     ——1.2.0 与本地 markdown-it-task-lists **逐字相同** → 双端收敛，用例得以覆盖。
  //   · tasklist rc.2 的另两条上游自带形状（`- [x]*foo*` 与 autolink 的
  //     `foo\@bar.com foo&#64;bar.com`）、以及描述列表 rc.2 的
  //     `apple` + `:   red fruit` + 缩进续行——均为上游自带 example、且 1.2.0 与本地
  //     **收敛** → 双端收敛，用例得以覆盖。
  //   · autolink（v1.0.0-rc.2）：含实体的邮箱不再自动链接 → 1.2.0 与本地同形。
  //   · strikethrough（v1.0.0-rc.2）：分隔符不匹配不再中断行内处理 → 与本地同形。
  //   · 空标题 id（v1.2.0 spec）：Anchorizer 预占空串 → 空标题 id 走 -1 后缀。
  //
  // **刻意排除**的形状（放进本夹具会因「既有的、已裁决的」双引擎不等深同构而假红，
  // 与本次升级无关；登记见 task-10-report.md「Fix 轮次 1」遗留疑虑）：
  //   · 脚注域（未定义引用的标签解析 / 重名标签 / 嵌套定义 / 标签按源书写匹配 /
  //     空定义换行 / **按阅读序编号**）——comrak 与 markdown-it-footnote 的脚注深层形态
  //     本就不等深同构（等价面=class + DOM 结构层，勿跨端互锚 id 形态，见
  //     packages/vviewer-markdown-engine/src/engine.ts 头注）；且 1.2.0 的阅读序编号与
  //     本地的引用序编号**顺序相反** → 该族形状 remote/local 仍分叉。
  //   · 描述列表的「details 间空行 ⇒ item 变 loose」——1.2.0 让**整个 item** 变 loose
  //     （每个 dd 内多包一层 <p>），本地 markdown-it-deflist 只让含空行的那一个 item 变
  //     loose → 该形状 remote/local 仍分叉（structure 维度）。
  //   · `_www.example.com_`——1.2.0 新增裸 www 自动链接，本地 linkify 无此能力
  //     （对齐需改本地产品行为）。
  //   · emoji 短码标题——本地不装短码插件（既有分歧）。
  writeFileSync(
    join(FIXTURE, 'tcmp-md-desc-heading.md'),
    [
      // ── I-2 新增样本（h5/h6 的 id 覆盖 + 计序集合一致性）──
      // 置于夹具**最前**：其一，下面 h1-h4 样本的**前置块上下文**（`## 子标题`
      // 紧邻首个 dl）保持逐字不变——dl 族对「块前空行 ⇒ item 变 loose」敏感
      // （0.56.0/1.2.0/本地三方语义各异，见上方「刻意排除」条目），把标题样本
      // 插在 dl 块**之间**会给 dl 引入无关变量。
      //   · `###### 六级标题`——**唯一**标题名的 h6：修复前本地富化侧只给 h1-h4
      //     赋 id → h6 拿不到 id → 其 a.anchor 的 href 指向**不存在的目标**
      //     （死链），ids 维度取到空串；远程 comrak 是**全文一个** Anchorizer
      //     （h1-h6 一视同仁，`comrak-1.2.0/src/html.rs:820`）→ 给
      //     `user-content-六级标题` → 两端 id 序列分叉。
      //   · `# A` / `##### A` / `# A`——**同名组 + 中间那个 h5**：h5 与 h1 同名时
      //     参与同一 base 的计序。修复前本地富化侧跳过 h5 → 第三个标题得
      //     `user-content-a-1`；远程 comrak 全文计序 → `user-content-a-2`
      //     → 两端 id 序列分叉（引擎侧锚化器本就覆盖 h1-h6，两端**富化侧**的
      //     计序集合才是分叉源）。
      '# A',
      '',
      '##### A',
      '',
      '# A',
      '',
      '###### 六级标题',
      '',
      '# 中文标题',
      '',
      '# 中文标题',
      '',
      '# ',
      '',
      '## 子标题',
      '',
      '术语',
      ': 定义',
      '',
      'a',
      ':',
      '',
      'b',
      ':',
      'c',
      '',
      '术语',
      ':',
      '  定义',
      '',
      '术语',
      ':     缩进代码',
      '',
      'foo&#x40;bar.com',
      '',
      '~~a~ *b*',
      '',
      '- a',
      '  : b',
      '',
      '  c',
      '',
      '- &#91;x] foo',
      '',
      '- [x]*foo*',
      '',
      'foo\\@bar.com foo&#64;bar.com',
      '',
      'apple',
      ':   red fruit',
      '',
      '    crisp',
      ''
    ].join('\n')
  );
  // CMP-02/2 占位载体（>2MiB，同 b-compute 的 cg-code-3mb.js 口径）
  writeFileSync(join(FIXTURE, 'tcmp-code-3mb.js'), 'const vv = 1; // c\n'.repeat(160_000));
  // CMP-21（M-B7 双引擎扩展语法/HTML/媒体对拍）载体——**刻意只用两端收敛的形状**
  // （CMP-05/2 头注的「刻意排除」清单继续生效：脚注深层形态 / 描述列表 loose item /
  // `_www` 裸 www / emoji 短码 / 数学内容（偏差 #6）均不入样例）：
  //   · ==mark== / ++ins++：comrak ext.highlight/ext.insert ↔ 本地 markdown-it-mark/ins
  //     （两端同为 <mark>/<ins> 裸元素，无属性）
  //   · 自动链接角形态 <https://…>：markdown-it 内建 autolink 规则 ↔ comrak CommonMark
  //     内建；裸 URL：markdown-it linkify ↔ comrak ext.autolink（两端同 href 同文本）
  //   · 原始 HTML（块级 + 行内 + data-* 属性）：两端均透传（本地 html:true /
  //     comrak render.unsafe=true，markdown.rs 注释「净化职责在前端管线」）→ 同一
  //     sanitize 管线收口
  //   · 媒体链接与外链图片：引擎产物同为 <a href> / <img src>，媒体替换与占位构建
  //     均在共享 enrich 管线（引擎无关）——AV 外域链接经 enrich 的
  //     applyExternalMediaGuard 上 preload=none（不发起加载，零请求面）
  writeFileSync(
    join(FIXTURE, 'tcmp-md-ext-html-media.md'),
    [
      '# 扩展语法与媒体对拍样例',
      '',
      '行内 ==高亮词== 与 ++插入词++ 两种扩展形态。',
      '',
      '自动链接：<https://links.mock/auto-link> 与裸 URL https://links.mock/bare-link 直达。',
      '',
      '原始 HTML 块：<details><summary>折叠摘要</summary>块内 <kbd>Ctrl</kbd> 与 <b>粗</b>混排。</details>',
      '',
      '行内原始 HTML：<span data-vv-cmp21="probe">行内探针</span> 与 <img src="https://media.mock/raw21.png" alt="原始图" />。',
      '',
      '媒体链接：[演示视频](https://media.mock/demo21.mp4) 与 [朗读音频](https://media.mock/tone21.mp3)。',
      '',
      '外链图片占位：![外链图](https://media.mock/pic21.png)。',
      ''
    ].join('\n')
  );
  // CMP-03/2：原矩阵「hljs 兜底·本地」组抽样（canonical 名已对生成物
  // server/target/release/build/*/out/grammar_entries.rs 核验在 301 集内）
  writeFileSync(join(FIXTURE, 'tcmp-matrix.rs'), 'fn main() {\n    let a = 42;\n    println!("v={a}");\n}\n');
  writeFileSync(join(FIXTURE, 'tcmp-matrix.go'), 'package main\n\nimport "fmt"\n\nfunc main() {\n\ta := 42\n\tfmt.Println(a)\n}\n');
  writeFileSync(join(FIXTURE, 'tcmp-matrix.c'), '#include <stdio.h>\n\nint main(void) {\n    int a = 42;\n    printf("%d\\n", a);\n    return 0;\n}\n');
  writeFileSync(join(FIXTURE, 'tcmp-matrix.cpp'), '#include <iostream>\n\nint main() {\n    int a = 42;\n    std::cout << a << std::endl;\n    return 0;\n}\n');
  writeFileSync(join(FIXTURE, 'tcmp-matrix.java'), 'public class TcmpMatrix {\n    public static void main(String[] args) {\n        int a = 42;\n        System.out.println(a);\n    }\n}\n');
  writeFileSync(join(FIXTURE, 'tcmp-matrix.sql'), 'SELECT id, name FROM devices WHERE status = 1;\n');
  // BUG-56 载体：4 行 jsonc（∉ 服务端 301 宣告集；显式 remote 策略下 POST
  // /api/compute/highlight 真实 400——宣告门只在 auto 前置拦截，remote 不拦）
  writeFileSync(
    join(FIXTURE, 'tcmp-remote-fail.jsonc'),
    '{\n  "vv": "remote-fail", // jsonc\n  "n": 1\n}\n'
  );
  // BUG-57 载体：60 行 "vvneedle line N"（单文件命中数超服务端 RG_MAX_COUNT=50；
  // vvneedle 为本 spec 专属词，避免共享 fixture 其他夹具干扰命中计数）
  writeFileSync(
    join(FIXTURE, 'tcmp-many60.txt'),
    Array.from({ length: 60 }, (_, i) => `vvneedle line ${i + 1}`).join('\n') + '\n'
  );
  // CMP-20（C-G7 服务端限制端到端，2026-12-23 残余收口）载体：
  // - 5100 行 js：lineCount 5000（上限值）正控（>5000 即 400 的上界在场证据）
  // - 21MB 单行（无换行）：path+range 读块超 20MB → chunk 413（超长单行的块读上限面）
  // - ~21MB 多行：>20MB 文件 range 模式可用（「整文件 413 但懒高亮可用」的阶段目标面）
  writeFileSync(
    join(FIXTURE, 'tcmp-limit-5100.js'),
    Array.from({ length: 5100 }, (_, i) => `const a${i} = ${i};`).join('\n') + '\n'
  );
  writeFileSync(join(FIXTURE, 'tcmp-limit-oneline-21mb.txt'), 'x'.repeat(21 * 1024 * 1024));
  writeFileSync(
    join(FIXTURE, 'tcmp-limit-big-multiline.js'),
    ('const vv = 1; // limit-pad\n'.repeat(1_000_000))
  );

  // ---- 同源 compute 实例（重试安全复用，同 b-server-file-service 口径；复用前
  //      校验能力集——端口上若是非 compute 实例（他 spec 残留进程），显式报错而非
  //      静默改用：静默改用会让 CMP-01 的 capabilities 断言以语义漂移的形态红） ----
  if (!(await assertInstanceMatches(COMPUTE_BASE, true, 'tcmp 同源 compute 实例'))) {
    computeServer = spawnServe(PORT_COMPUTE, ['--compute']);
    await waitHealthy(COMPUTE_BASE);
  }
});

test.afterAll(async () => {
  await stopServer(computeServer, 'tcmp-compute');
});

/** 同源连接（页面即 compute 实例伺服；策略经 localStorage 预注入，同 m6 gotoWithPolicy） */
async function connectSameOriginCompute(page: Page, policy: 'auto' | 'remote' | 'local'): Promise<void> {
  await page.addInitScript((p) => {
    localStorage.setItem('vviewer:settings', JSON.stringify({ computePolicy: p }));
  }, policy);
  await page.goto(COMPUTE_BASE + '/');
  await menuConnectServer(page);
  await page.getByLabel('服务器地址').fill(COMPUTE_BASE);
  await page.getByRole('button', { name: '连接', exact: true }).click();
  await expect(page.locator('.vv-tree-row', { hasText: 'tcmp-' }).first()).toBeVisible({ timeout: 10_000 });
}

async function openFile(page: Page, name: string): Promise<void> {
  await page.locator('.vv-tree-row', { hasText: name }).first().click();
  await expect(page.locator('.vv-tab.active', { hasText: name })).toBeVisible({ timeout: 10_000 });
}

/**
 * 服务端应宣告的语言集期望值：**本次构建实际生效集**（grammar-lib build.rs 已编译 ∩
 * queries.rs 已注册——与服务端注册判据同源，算口见
 * tools/gen-e2e-compute-langs.mjs，输入为 gen-licenses 产出的
 * server/grammars-core-manifest.json）。
 *
 * 口径沿革（2026-11）：此前取 server/grammars-manifest.json 的「有查询资产」条目数
 * （**全量** manifest → 284 条），该口径只在全量构建下成立——CI 的服务端二进制是
 * 17 语 partial 构建（e2e-prep 只 fetch 17 语源树，2026-11-27 起含 djot——BUG-33
 * 回归守卫所需），且 manifest 刻意不下发
 * （e2e-repo-tree 说明）→ CI 侧期望恒为 null、断言退化为「长度 > 0」（真断言从未
 * 执行）；若改为下发 manifest，又会因 284 ≠ 17 而必红。故改为「本次构建实际生效集」。
 *
 * 期望值来源：
 * - CI：e2e-prep 在 cargo build（含 grammar-lib cdylib）后跑 effective-languages bin
 *   导出该清单、随 artifact 下发（VV_E2E_COMPUTE_LANGS 指向文件）——由 grammar-lib
 *   自身 `supported_languages()` 产出真值，与被测二进制同源；
 * - 本地：同一脚本就地按启发式判据（build.rs/queries.rs 同款）计算（无 CI 的
 *   effective-langs 文件时回退；刚变更源树集合后需重建二进制，否则期望与二进制不
 *   一致——这正是「宣告集必须等于实际生效集」的语义）；
 * - 两者都不可得（core manifest 缺失，未跑 gen-licenses）→ null（不断言具体集合）。
 *
 * 失败分流（2026-11-22 修订）：脚本**刻意区分失败等级**（tools/gen-e2e-compute-langs.mjs
 * 退出码 0 成功 / 2 core manifest 不在位 / 3 校验目标缺失 / 4 清单漂移），调用方不得一律吞掉：
 * 原先 catch {} 把「脚本自身崩溃 / JSON 解析失败 / 空集 / 清单形态漂移」与「manifest 缺失」
 * 同等降级为 null → 集合相等断言被**无声丢掉**（正是 d583c9f 声称要消灭的「真断言从未
 * 执行」）。故本地路径仅退出码 2（脚本自述的本地降级面）才 return null，其余一律 rethrow
 * ——「期望值算不出来」= 断言面破损，必须让用例红，不许降级为「长度 > 0」。
 */
function expectedComputeLanguages(): string[] | null {
  // ① CI：e2e-prep 下发的「本次构建实际生效集」
  const shippedPath = process.env.VV_E2E_COMPUTE_LANGS;
  if (shippedPath) {
    if (!existsSync(shippedPath)) {
      throw new Error(
        `VV_E2E_COMPUTE_LANGS 指向的文件不存在：${shippedPath}\n` +
          '  · CI 侧由 e2e-prep 的「导出本次构建生效的 compute 语言集」步产出并随 artifact 下发\n' +
          '  · 缺件即断言面破损（不可降级为「长度 > 0」——那会让 CMP-01/2 恒空跑）'
      );
    }
    const shipped = JSON.parse(readFileSync(shippedPath, 'utf8')) as { languages?: string[] };
    const languages = shipped.languages ?? [];
    if (languages.length === 0) {
      throw new Error(`下发的 compute 语言集为空：${shippedPath}（构建输入面破损）`);
    }
    return languages;
  }
  // ② 本地：同脚本就地计算（判据与 prep 侧同源）
  //    失败按退出码分流：仅 2（core manifest 不在位——脚本自述的本地降级面）才降级为 null，
  //    其余非零退出码与解析异常一律 rethrow（见函数头「失败分流」注）。
  let out: string;
  try {
    out = execFileSync(process.execPath, [join(repoRoot, 'tools', 'gen-e2e-compute-langs.mjs')], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    const status = (err as { status?: number | null }).status ?? null;
    const stderr = String((err as { stderr?: Buffer | string }).stderr ?? '').trim();
    if (status === 2) {
      // core manifest 缺失（未跑 gen-licenses）→ 不断言具体集合（其余断言照常）
      return null;
    }
    throw new Error(
      '期望值计算失败 → 断言面破损，不得降级为「长度 > 0」（集合相等断言必须真执行）。\n' +
        `  · 脚本：node tools/gen-e2e-compute-langs.mjs（退出码 ${status ?? '未知'}）\n` +
        `  · stderr：${stderr === '' ? '(空)' : stderr}\n` +
        '  · 退出码 2 = core manifest 不在位（本地降级面，已按「不断言具体集合」处理）；\n' +
        '    其余退出码（1 脚本崩溃 / 3 校验目标缺失 / 4 清单漂移）与解析异常 = 构建面破损',
      { cause: err }
    );
  }
  let local: { languages?: string[] };
  try {
    local = JSON.parse(out) as { languages?: string[] };
  } catch (err) {
    throw new Error(
      '期望值计算失败 → 断言面破损，不得降级为「长度 > 0」（集合相等断言必须真执行）。\n' +
        `  · 脚本输出非 JSON：${(err as Error).message}\n` +
        `  · stdout 片段：${out.slice(0, 200)}`,
      { cause: err }
    );
  }
  const languages = local.languages ?? [];
  if (languages.length === 0) {
    // 空集 = 构建输入面破损（与 CI 侧同口径：下发的语言集为空即显式 throw）
    throw new Error(
      '期望值计算失败 → 断言面破损，不得降级为「长度 > 0」（集合相等断言必须真执行）。\n' +
        '  · 脚本算出的「本次构建实际生效集」为空（构建输入面破损——先跑 node tools/grammar-builder/gen-licenses.mjs 并重建二进制/grammar 库）'
    );
  }
  return languages;
}

test('CMP-01/2: grammar 库在场时 --compute 与无 --compute 实例均宣告本次构建实际生效的可高亮语言集（集合相等 + 排序 + 集内抽样）', async () => {
  test.setTimeout(60_000);
  // ① compute 实例（:4191）：capabilities 追加 compute（-highlight 由 grammar 库恒定宣告）+ computeLanguages
  const withCompute = (await (await fetch(`${COMPUTE_BASE}/api/health`)).json()) as {
    capabilities: string[];
    computeLanguages?: string[];
  };
  expect(withCompute.capabilities).toEqual([
    'file-server',
    'kroki-proxy',
    'compute',
    'compute-highlight'
  ]);
  const langs = withCompute.computeLanguages;
  expect(Array.isArray(langs)).toBe(true);
  // 集合断言以 **本次构建实际生效集**为准（评审 important ① + 2026-11 口径修订）：
  // 服务端按 grammar-lib build.rs「已编译 ∩ 有查询资产」注册语言（partial 构建跳过
  // 无源树的条目；queries.rs 剔除空 highlights）——硬编码具体数字必随 pin/构建集
  // 漂移而红，而全量 manifest 口径在 CI 的 partial 构建下必红。故按集合相等断言。
  const expected = expectedComputeLanguages();
  if (expected === null) {
    // 期望集不可得——**唯一合法成因**：脚本退出码 2（core manifest 缺失，未跑
    // gen-licenses）→ 不断言具体集合（其余断言照常）。其余任何失败都已在 helper 内
    // rethrow（断言面破损）。
    expect(langs!.length).toBeGreaterThan(0);
  } else {
    expect([...langs!].sort()).toEqual([...expected].sort());
  }
  expect(JSON.stringify(langs)).toBe(JSON.stringify([...langs!].sort())); // canonical 排序（health.rs 同口径）
  for (const name of ['rust', 'python', 'go', 'cpp', 'java', 'sql']) {
    expect(langs).toContain(name);
  }

  // ② 对照（:4174 主实例，无 --compute）：kroki-proxy 恒宣告、无 compute；Task 7 起
  //    grammar 库同目录加载，同样宣告 compute-highlight 与同一份 computeLanguages
  //    （与 --compute 解耦；字段不再省略）。
  const bare = (await (await fetch(`${BASE}/api/health`)).json()) as {
    capabilities: string[];
    computeLanguages?: string[];
  };
  expect(bare.capabilities).toEqual(['file-server', 'kroki-proxy', 'compute-highlight']);
  expect(bare.computeLanguages).toEqual(langs);
});

test(
  'CMP-02/2: 同文件关标签重开二次打开可观测更快（(path,mtime,size) 服务端缓存 + cacheId 会话校验极小帧）',
  async ({ page }) => {
    // 验收 2（BUG-10）：「同文件关标签重开，二次打开可观测地更快」。实现落点
    // （spec 未决 #6 清偿，2026-10-17）：服务端响应缓存早已落地（highlight.rs 64 条
    // LRU，键 (canonical_path, mtime, size, lang, startLine, lineCount)），本轮补
    // cacheId 会话校验协议——客户端重开同 (path,lang,range) 时回传上次响应令牌，
    // 服务端校验一致即回 `{"cached":true,"cacheId","baseLine"}` 极小帧，不再重复
    // 传输 intervals 本体（客户端复用其会话缓存，apps/web highlightRouter.ts）。
    // 断言按阶段 4 range 契约重锚（原「17MB 整文件单 POST」系阶段 4 之前的旧
    // 形态；3MB 文件现行走可视区 chunk 请求），验收意图不变：同签名 chunk 的
    // 二次响应体 < 首次 50%（intervals 本体 → 极小帧）。
    test.setTimeout(300_000);
    // 收集每次高亮 POST 响应体大小，按请求签名 (path|startLine|lineCount) 分组
    const postBodies = new Map<string, number[]>();
    page.on('response', async (r) => {
      if (r.request().method() === 'POST' && r.url().includes('/api/compute/highlight')) {
        const raw = r.request().postData() ?? '';
        let sig = raw;
        try {
          const b = JSON.parse(raw) as {
            path?: string;
            range?: { startLine: number; lineCount: number };
          };
          sig = `${b.path ?? ''}|${b.range?.startLine ?? ''}|${b.range?.lineCount ?? ''}`;
        } catch {
          // 签名解析失败保底用原文
        }
        try {
          const size = (await r.body()).length;
          postBodies.set(sig, [...(postBodies.get(sig) ?? []), size]);
        } catch {
          // body 可能已不可取（页面导航），跳过该次
        }
      }
    });

    await connectSameOriginCompute(page, 'remote');
    for (let round = 0; round < 2; round++) {
      const postCount = () => [...postBodies.values()].reduce((n, a) => n + a.length, 0);
      const before = postCount();
      await openFile(page, 'tcmp-code-3mb.js');
      await expect(page.locator('.vv-statusbar')).toContainText('执行: 远程', { timeout: 120_000 });
      await expect.poll(postCount, { timeout: 10_000 }).toBeGreaterThan(before);
      // 关标签重开（复现验收「同文件关标签重开」口径；关闭钮 aria-label 见 TabBar.svelte:31）
      // 关闭钮：2026-11-11 a11y 真修（49bc813「tab role 落位」）后为 **aria-hidden 纯指针
      // 字形 span**（键盘关闭走 Delete/右键菜单）——旧的 button+aria-label 锚已失效，
      // 定位器恒空 → 本用例 300s 超时（server 档不在 CI，该漂移长期未被发现）
      await page
        .locator('.vv-tab', { hasText: 'tcmp-code-3mb.js' })
        .locator('.vv-tab-close')
        .click();
      await expect(page.locator('.vv-tab', { hasText: 'tcmp-code-3mb.js' })).toHaveCount(0);
    }

    // 二次打开命中会话缓存：至少一个 chunk 签名两轮各一次 POST，且二次响应体
    // 显著小于首次（首次=intervals 本体，二次=服务端确认极小帧）
    const pairs = [...postBodies.entries()].filter(([, sizes]) => sizes.length >= 2);
    expect(pairs.length, '至少一个 chunk 签名被二次请求').toBeGreaterThan(0);
    for (const [sig, sizes] of pairs) {
      expect(sizes[0]!, `签名 ${sig} 首次为 intervals 本体`).toBeGreaterThan(1_000);
      expect(sizes[1]!, `签名 ${sig} 二次命中缓存极小帧`).toBeLessThan(sizes[0]! * 0.5);
    }
  }
);

test('CMP-03/2: 路由矩阵重锚定——原「hljs 兜底·本地」组 rs/go/c/cpp/java/sql 在 auto 下走 tree-sitter·远程', async ({
  page
}) => {
  test.setTimeout(180_000);
  await connectSameOriginCompute(page, 'auto');
  const sb = page.locator('.vv-statusbar');

  // 阶段 3 契约：auto 下 server-served 文件不限大小走服务端，前提过宣告门
  //（capabilities 含 compute + 语言已在 computeLanguages 宣告，六种语言均集内）。
  // 修复前矩阵（报告 §2.4 时代）这些语言落「hljs 兜底 · 执行: 本地」。
  for (const name of [
    'tcmp-matrix.rs',
    'tcmp-matrix.go',
    'tcmp-matrix.c',
    'tcmp-matrix.cpp',
    'tcmp-matrix.java',
    'tcmp-matrix.sql'
  ]) {
    await openFile(page, name);
    await expect(sb).toContainText('高亮: tree-sitter', { timeout: 30_000 }); // 修复前：高亮: hljs 兜底
    await expect(sb).toContainText('执行: 远程', { timeout: 30_000 }); // 修复前：执行: 本地
    await expect(sb).not.toContainText('hljs');
  }
});

/**
 * 抓 .vv-markdown 的 DOM 指纹：
 * - structure：tag+类名结构序列（类名排序归一化）
 * - text：空白规范化全文
 * - ids：h1-h6 的 id 属性序列（**D8 的 id 维度**）
 * - anchors：标题内 `a.anchor` 的 href 序列（**D8 的 href 维度**）
 *
 * ids/anchors 两维是 2026-12-02 补的：原指纹只比「结构 + 文本」，**不比较 id/href
 * 属性** → 空标题的 id 分叉（远程 comrak 1.2.0 `user-content--1` vs 本地
 * `user-content-`）根本不会让 CMP-05 变红，D8 在 id 维度上实际没被守住。
 *
 * **ids 维度的取样范围是 h1-h6（2026-12-06 I-2 修）**：此前取 h1-h4，恰与
 * 「富化侧只给 h1-h4 赋 id」这一缺陷**同形对齐** → 死链（h5/h6 的 a.anchor
 * href 指向不存在的目标）落在取样范围外，守卫失效。取样范围须覆盖**两端计序
 * 集合的全集**（comrak 的 Anchorizer 对 h1-h6 一视同仁）。
 */
type MdFingerprint = { structure: string[]; text: string; ids: string[]; anchors: string[] };

async function readMarkdownFingerprint(page: Page): Promise<MdFingerprint> {
  return page.evaluate(() => {
    const root = document.querySelector('.vv-markdown');
    if (!root) throw new Error('.vv-markdown 不存在');
    const structure = Array.from(root.querySelectorAll('*')).map((el) => {
      const cls =
        typeof el.className === 'string' && el.className.trim() !== ''
          ? '.' + el.className.trim().split(/\s+/).sort().join('.')
          : '';
      return el.tagName.toLowerCase() + cls;
    });
    const text = (root.textContent ?? '').replace(/\s+/g, ' ').trim();
    const ids = Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((el) => el.id);
    const anchors = Array.from(root.querySelectorAll('a.anchor')).map(
      (el) => el.getAttribute('href') ?? ''
    );
    return { structure, text, ids, anchors };
  });
}

test(
  'CMP-05 [BUG-67]: 同文档 remote/local 两次渲染 DOM 指纹一致（无围栏 GFM：表格/任务列表/删除线）',
  async ({ browser }) => {
    // BUG-67（=CAND-cmp-F1，2026-10-10 分诊转 fixme，2026-10-17 清偿转正）：
    // 根因是本地 markdown-it 15.0.2 把 ~~x~~ 渲染为 <s>（v13 起默认 del→s）而远程
    // comrak 出 <del>（server/src/compute/markdown.rs ext.strikethrough），双引擎
    // DOM 指纹必然差一个标签。修复：本地引擎 renderer rule 把 strikethrough_open/
    // close 输出 <del>（packages/vviewer-render-text/src/markdown/engine.ts，GFM 规范推荐
    // 标签，与 comrak 对齐）；sanitize 为 DOMPurify 默认标签表（del/s 均在表内）、
    // enrich 无 del/s 归一需求——标签级对齐后指纹一致。
    // 跨域编号对照（勿再互改）：同一删除线缺陷按 md 域权威清单定档 BUG-66——锚点
    // t-md.spec.ts 'BUG-66 [探索]'（场景用例 'MD-01/2 [CAND-md-F1]' 判据同源）。
    // 按 BUG-67 检索落本条，按 BUG-66/CAND-md-F1 检索落 t-md 侧锚点；他域锚点
    // 编号归承载域清单，双向不改写。
    test.setTimeout(180_000);
    const fingerprints: MdFingerprint[] = [];

    for (const policy of ['remote', 'local'] as const) {
      const page = await browser.newPage();
      await connectSameOriginCompute(page, policy);
      await openFile(page, 'tcmp-md-gfm.md');

      // 引擎指示随策略切换（验收①②口径：计算: 远程 / 计算: 本地）
      const sb = page.locator('.vv-statusbar');
      await expect(sb).toContainText(policy === 'remote' ? '渲染: 远程' : '渲染: 本地', { timeout: 30_000 });
      await expect(sb).not.toContainText(policy === 'remote' ? '渲染: 本地' : '渲染: 远程');

      // 关键结构护栏先行（等待渲染管线含 enrich 落定再采指纹）
      const md = page.locator('.vv-markdown');
      await expect(md.locator('table tr')).toHaveCount(3); // 表头 1 + 数据 2
      await expect(md.locator('li.task-list-item')).toHaveCount(2); // comrak li 无类由前端 enrich 归一化（m6.spec.ts:186-188）
      await expect(md.locator('input[type="checkbox"]')).toHaveCount(2);
      await expect(md.locator('del')).toHaveCount(1);
      fingerprints.push(await readMarkdownFingerprint(page));
      await page.close();
    }

    // 验收①②：remote（comrak）与 local（markdown-it）经同一 sanitize+enrich 管线，指纹一致
    expect(fingerprints[1]!.structure).toEqual(fingerprints[0]!.structure);
    expect(fingerprints[1]!.text).toBe(fingerprints[0]!.text);
  }
);

test(
  'CMP-05/2 [D8]: description list + 重名标题 + 空标题的 remote/local 对拍（id/href 维度同形）',
  async ({ browser }) => {
    // D8（双引擎指纹协议是 comrak 升级的硬约束）在 **id/href 维度** 上的守护用例。
    //
    // 为何要新开一条而非扩 CMP-05：CMP-05 的样例是「表格 + 任务列表 + 删除线」，
    // 既不含 description list 也不含 heading id → 结构与文本一致，但**比不到 id**。
    //
    // 本仓 comrak 0.56.0→1.2.0 **跨 v1.0.0/v1.1.0/v1.2.0 三个 minor**，其上游
    // CHANGELOG 明载多个**已开启**扩展的输出变更。逐形状双版本对拍 + 本地引擎三方
    // 对拍后判读（完整 dump 见 task-10-report.md「Fix 轮次 1」），本仓**已判定的
    // 差异**如下——本条覆盖其中「两端收敛」的部分：
    //   · description lists（v1.2.0 spec）：「`:` 遵循 list marker 规则」→ `a` + 单独
    //     的 `:` 行、描述项内容从下一行开始、内容 5 空格成缩进代码——0.56.0 与 1.2.0
    //     输出**不同**，1.2.0 的输出与本地 markdown-it-deflist **同形**。
    //   · autolink（v1.0.0-rc.2）：含实体的邮箱不再自动链接 → 与本地同形。
    //   · strikethrough（v1.0.0-rc.2）：分隔符不匹配不再中断行内处理 → 与本地同形。
    //   · 空标题 heading id（v1.2.0 spec）：Anchorizer::new() 用
    //     HashSet::from([String::new()]) 预占空串 → 空标题 id 走 -1 后缀
    //     （远程 `user-content--1` vs 未同步的本地 `user-content-` → 分叉）。
    // 而原指纹只比「结构 + 文本」，这些差异**不会**让任何既有用例变红（D8 在 id
    // 维度实际裸奔）。
    //
    // 本条比四个维度：结构序列 + 规范化文本 + h1-h4 的 id 序列 + 标题内 a.anchor
    // 的 href 序列（后两维即 readMarkdownFingerprint 的 ids/anchors 字段）。
    test.setTimeout(180_000);
    const fingerprints: MdFingerprint[] = [];

    for (const policy of ['remote', 'local'] as const) {
      const page = await browser.newPage();
      await connectSameOriginCompute(page, policy);
      await openFile(page, 'tcmp-md-desc-heading.md');

      // 引擎指示随策略切换（验收①②口径：计算: 远程 / 计算: 本地）
      const sb = page.locator('.vv-statusbar');
      await expect(sb).toContainText(policy === 'remote' ? '渲染: 远程' : '渲染: 本地', { timeout: 30_000 });
      await expect(sb).not.toContainText(policy === 'remote' ? '渲染: 本地' : '渲染: 远程');

      // 关键结构护栏先行（等待渲染管线含 enrich 落定再采指纹）
      const md = page.locator('.vv-markdown');
      // h1 计数 5（**I-2 新增样本带来的变化**）：原 3 个（`# 中文标题` ×2 + 空标题）
      // + 新增的 `# A` ×2 = 5。
      await expect(md.locator('h1')).toHaveCount(5);
      await expect(md.locator('h2')).toHaveCount(1);
      // **I-2 新增样本带来的变化**：h5 ×1（`##### A`）+ h6 ×1（`###### 六级标题`）
      // ——修复前本地 h5/h6 拿不到 id，其 a.anchor 的 href 指向不存在的目标（死链）。
      await expect(md.locator('h5')).toHaveCount(1);
      await expect(md.locator('h6')).toHaveCount(1);
      // a.anchor 计数 8（**I-2 新增样本带来的变化**）：原 4 个（3×h1 + 1×h2）
      // + 新增 4 个标题（2×h1 + 1×h5 + 1×h6）= 8。
      await expect(md.locator('a.anchor')).toHaveCount(8);
      // 描述列表：紧贴形态 + 「`:` 单独成行」形态（后者 0.56.0 走普通段落）
      await expect(md.locator('dl')).toHaveCount(4);
      await expect(md.locator('dl > dt')).toHaveCount(7);
      await expect(md.locator('dl > dd')).toHaveCount(7);
      // 「描述项内容 5 空格 → 缩进代码」形态（0.56.0 当普通内容）
      await expect(md.locator('dl pre code')).toHaveCount(1);
      // 含实体的邮箱不再自动链接（v1.0.0-rc.2）
      await expect(md.locator('a[href^="mailto:"]')).toHaveCount(0);
      // 删除线分隔符不匹配不再中断行内处理 → 强调照常解析。
      // 计数 2 = ① `~~a~ *b*` 的段落 1 个（<p>~~a~ <em>b</em></p>）
      //        + ② `- [x]*foo*` 1 个（该列表项与相邻项之间有空行 → loose list
      //          → 项内容被 <p> 包裹 → <li><p>[x]<em>foo</em></p></li>）
      await expect(md.locator('p em')).toHaveCount(2);
      fingerprints.push(await readMarkdownFingerprint(page));
      await page.close();
    }

    // 验收①② + D8：remote（comrak 1.2.0）与 local（markdown-it + GfmAnchorizer）
    // 经同一 sanitize+enrich 管线，四维度全同形
    expect(fingerprints[1]!.structure).toEqual(fingerprints[0]!.structure);
    expect(fingerprints[1]!.text).toBe(fingerprints[0]!.text);
    // id 维度：重名中文标题 -1 去重 + **空标题 -1 后缀**（comrak 1.2.0 预占空串语义）
    // + **I-2 新增样本**：h5/h6 也参与计序且必须拿到 id。
    //
    // 计序语义（两端同源）：comrak 的 Anchorizer 是**全文一个**、对 h1-h6 一视同仁
    // （`comrak-1.2.0/src/html.rs:820`），本地富化侧 `assignHeadingIds` 的计序集合
    // 必须同为 h1-h6——否则同名标题的 -N 后缀两端分叉：
    //   · `# A` / `##### A` / `# A` → `a` / `a-1` / `a-2`（h5 参与中间的 -1 槽位）
    //   · `# `（空标题）→ base 空串被 comrak 1.2.0 预占 → `-1` 后缀
    expect(fingerprints[1]!.ids).toEqual(fingerprints[0]!.ids);
    expect(fingerprints[0]!.ids).toEqual([
      'user-content-a',
      'user-content-a-1',
      'user-content-a-2',
      'user-content-六级标题',
      'user-content-中文标题',
      'user-content-中文标题-1',
      'user-content--1',
      'user-content-子标题'
    ]);
    // href 维度：标题内锚 href 与 heading id 自一致（BUG-39 语义）
    expect(fingerprints[1]!.anchors).toEqual(fingerprints[0]!.anchors);
    expect(fingerprints[0]!.anchors).toEqual([
      '#user-content-a',
      '#user-content-a-1',
      '#user-content-a-2',
      '#user-content-六级标题',
      '#user-content-中文标题',
      '#user-content-中文标题-1',
      '#user-content--1',
      '#user-content-子标题'
    ]);
  }
);

test(
  'CMP-21 [M-B7]: 双引擎扩展语法/HTML/媒体对拍——mark/ins/自动链接/原始 HTML/媒体替换/外链占位 remote/local 指纹一致',
  async ({ browser }) => {
    // M-B7（残余收口 §6.2）的收口锚：CMP-05（无围栏 GFM 三形态）与 CMP-05/2
    // （description list + id/href 维度）之外的三族双端收敛面——**扩展语法**（mark/
    // ins/自动链接）、**原始 HTML**（块内行内 + data-* 属性 + raw img 经净化占位）、
    // **媒体**（a→video/audio 替换 + 外链图 manual 占位）。三族产物均经同一
    // sanitize+enrich 管线（引擎无关的下游），指纹一致即双端同形；任何一端引擎
    // 输出漂移（如 comrak 升级改 mark/ins 标签、本地引擎换插件形态）即本条转红。
    // 刻意排除的分叉面（CMP-05/2 头注清单）继续生效：脚注深层形态 / dl loose item /
    // `_www` 裸 www / emoji 短码 / 数学（偏差 #6）不入样例。
    test.setTimeout(180_000);
    const fingerprints: MdFingerprint[] = [];

    for (const policy of ['remote', 'local'] as const) {
      const page = await browser.newPage();
      await connectSameOriginCompute(page, policy);
      await openFile(page, 'tcmp-md-ext-html-media.md');

      // 引擎指示随策略切换（验收①②口径：渲染: 远程 / 渲染: 本地）
      const sb = page.locator('.vv-statusbar');
      await expect(sb).toContainText(policy === 'remote' ? '渲染: 远程' : '渲染: 本地', {
        timeout: 30_000
      });
      await expect(sb).not.toContainText(policy === 'remote' ? '渲染: 本地' : '渲染: 远程');

      // 关键结构护栏先行（等待渲染管线含 enrich 落定再采指纹）：
      // 扩展语法三形态（mark/ins/自动链接 ×2）
      const md = page.locator('.vv-markdown');
      await expect(md.locator('p mark', { hasText: '高亮词' })).toHaveCount(1);
      await expect(md.locator('p ins', { hasText: '插入词' })).toHaveCount(1);
      await expect(md.locator('a[href="https://links.mock/auto-link"]')).toHaveCount(1);
      await expect(md.locator('a[href="https://links.mock/bare-link"]')).toHaveCount(1);
      // 原始 HTML（行内形态透传 + data-* 属性保留 + raw img 经净化占位）
      await expect(md.locator('span[data-vv-cmp21="probe"]')).toHaveCount(1);
      await expect(md.locator('details summary', { hasText: '折叠摘要' })).toHaveCount(1);
      await expect(md.locator('kbd', { hasText: 'Ctrl' })).toHaveCount(1);
      // raw img 与 markdown 图两处外域 img 均被 manual 档拦截占位（净化管线引擎无关）
      await expect(md.locator('img[data-vv-blocked-external]')).toHaveCount(2);
      await expect(md.locator('.md-ext-media')).toHaveCount(2);
      // 媒体链接：a→video/audio 元素替换（原 a 不保留）+ 外域 guard（preload=none）
      const video = md.locator('video[controls][preload="none"][src="https://media.mock/demo21.mp4"]');
      await expect(video).toHaveCount(1);
      const audio = md.locator('audio[controls][preload="none"][src="https://media.mock/tone21.mp3"]');
      await expect(audio).toHaveCount(1);
      await expect(md.locator('a[href$=".mp4"], a[href$=".mp3"]')).toHaveCount(0);

      fingerprints.push(await readMarkdownFingerprint(page));
      await page.close();
    }

    // 验收①②：remote（comrak）与 local（markdown-it）经同一 sanitize+enrich 管线，
    // 扩展语法/HTML/媒体三族的结构序列与规范化文本全同形
    expect(fingerprints[1]!.structure).toEqual(fingerprints[0]!.structure);
    expect(fingerprints[1]!.text).toBe(fingerprints[0]!.text);
  }
);

// ── 代码高亮域探索复核确认缺陷回归占位（2026-10-10 编号勘误轮补落；即 t-hl.spec.ts
// 「BUG-33~38/65 批次」节注释所指的本文件落点）──
// BUG-33 / BUG-36 根因在 server/src/compute/highlight.rs（服务端 compute 高亮链路），
// 按根因归属落本文件（README §3.2.1 一域一文件；需 spawn 二进制 / 直呼 compute API 的
// 断言归 e2e-server）。来源标注 [探索]：hl 域探索复核会话独立复现确认。注意两条缺陷态
// 缺陷态会破坏/拖垮共享 :4191 compute 实例；两条均已于 2026-10-17 修复转正。

test('BUG-33 [探索]: lang=djot 高亮含命中内容文本不再 SIGSEGV——单请求不杀死服务进程（djot C 编译单元 -O0 缓解）', async () => {
  // 2026-10-10 复核成立（severity high，text/path/range 三模式全触发）；2026-10-17
  // 定位并缓解转正。根因（gdb release 实证）：vendored tree-sitter-djot
  // （treeman/tree-sitter-djot@759a618）的 C 外部扫描器在 -O2 下存在 UB——最小输入
  // "# Heading\n" 即 SIGSEGV 于 scanner 的 push_block（array_push 对 contents=NULL
  // 直接写），单请求杀死整个进程；debug/-O0 构建同一输入全部正常（优化暴露型 UB，
  // 非 Rust 层可捕获：parse_with_timeout/catch_unwind 对段错误均无效）。
  // 修复：build.rs 将 djot 的 C 编译单元（parser.c+scanner.c）锁定 -O0（djot 解析
  // 语义以 -O0 为准，单语言成本可忽略）；真正修复 = 上游升级/修 scanner 后摘除 pin
  // （回归守卫：server/tests/grammar_lib_real.rs
  // real_library_djot_minimal_inputs_do_not_crash + 本用例）。
  // 响应侧超时（HIGHLIGHT_TIMEOUT）与进程存活判据保留为回归面。
  test.setTimeout(120_000);
  // 双就绪门：懒编译完成前请求呈连接失败假象，轮询无害高亮至 200 再触发（上限 30s）
  let warmOk = false;
  for (let i = 0; i < 30 && !warmOk; i++) {
    try {
      const warm = await fetch(`${COMPUTE_BASE}/api/compute/highlight`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'const a = 1;\n', lang: 'javascript' })
      });
      warmOk = warm.ok;
    } catch {
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }
  expect(warmOk).toBe(true);
  // 缺陷触发（最小触发文本之一；text 模式即达 C 层，path/range 同根因不重复展开）
  const res = await fetch(`${COMPUTE_BASE}/api/compute/highlight`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '# Heading\n', lang: 'djot' })
  });
  // 修复判据 1：djot 高亮正常返回（缺陷态：服务端进程立即 SIGSEGV，本请求连接层失败）
  expect(res.status).toBe(200);
  // 修复判据 2：服务端进程仍存活——文件服务+compute 不被单请求带走（缺陷态：/api/health
  // 连接失败、退出码 139）
  expect((await fetch(`${COMPUTE_BASE}/api/health`)).ok).toBeTruthy();
});

test('BUG-36 [探索]: 服务端 compute 高亮多区间超长单行不触超时——456KB 单行 json 200 且远低于 10s 预算', async () => {
  // 2026-10-10 复核成立（medium，text/path/range 三模式同病）；2026-10-17 清偿转正。
  // 根因：Utf16Index::to_utf16 按行建表 + 行内逐字符累加为 O(行长)（行长=全文时
  // 每次 O(n)），区间数 O(n) 的单行输入整体 O(n²)——实测 minified 形态 50KB
  // /2.6 万区间即 10s+（解析线程满核空转、响应 504，纯文本对照线性）。
  // 修复：Utf16Index 改字符边界前缀表（2×u32/字符，末尾哨兵），查询二分
  // O(log n)——release 实测多区间单行 285KB/14.9 万区间 15.0s → 0.21s（~70x，
  // 区间数翻倍耗时线性）。区间数上限 MAX_INTERVALS=2M 与 10s 响应预算不变。
  // 判据：单行 ~456KB json 200 且耗时显著低于 10s 预算；阈值 9.5s 仅拦截超时
  // 形态，二次方→线性的量化断言归性能套件。
  test.setTimeout(60_000);
  const name = 'tcmp-oneline-446kb.json';
  // 单行（无换行符）~456KB json 缺陷形态载体（测试体内自建，幂等，不动 beforeAll 夹具）
  writeFileSync(join(FIXTURE, name), '{"k":"' + 'x'.repeat(456_000) + '"}');
  const t0 = Date.now();
  const res = await fetch(`${COMPUTE_BASE}/api/compute/highlight`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: name, lang: 'json' })
  });
  expect(res.status).toBe(200);
  expect(Date.now() - t0).toBeLessThan(9_500);
});

// ── 计算卸载与全局搜索域探索复核确认缺陷回归占位（2026-10-10 编号勘误轮补落）──
// BUG-56 / BUG-57 由 cmp 域缺陷清单（2026-10-10 探索复核）确认，全仓库此前无任何占位
// 锚点（rg 两 e2e 目录全量核对），按清单落位规则新增于本文件（需 spawn 二进制 / API
// 断言的归 e2e-server；复用上方 :4191 同源 compute 实例拓扑与 helper）。来源标注
// [探索]：缺陷由探索/复核会话独立复现确认；已于 2026-10-17 修复转正。

test(
  'BUG-56 [探索]: 显式 remote 策略远程高亮失败后 engine 置终值——状态栏不停留「解析中…」、不补出「执行: 远程」（与大文件 chunk 失败路径口径一致）',
  async ({ page }) => {
    // 2026-10-10 复核成立（low）；2026-10-17 清偿转正。缺陷态：整文件主路径
    // jsonc（∉ 301 宣告集）显式 remote 下 POST /api/compute/highlight 真实 400
    // （RemoteComputeError → 错误卡片）后直接 return，engine 停留初始 'pending'
    // （状态栏「高亮: 解析中…」永久驻留）且 computeWhere 停留请求期回填的
    // 'remote'（:242 补出「执行: 远程」不自愈）——与大文件 chunk 失败路径
    // （engine='plain' + computeWhere=null，状态栏「纯文本」、无执行段）口径不一。
    // 修复：packages/vviewer-render-text/src/code.ts 整文件 tree-sitter 主路径
    // RemoteComputeError catch 分支补置终值（engine='plain' + computeWhere=null，
    // 错误卡片语义不变）。转正判据即下方末条断言：失败后状态栏不停留「解析中」。
    test.setTimeout(60_000);
    const statuses: number[] = [];
    page.on('response', (r) => {
      if (r.url().includes('/api/compute/highlight')) statuses.push(r.status());
    });
    await connectSameOriginCompute(page, 'remote');
    await openFile(page, 'tcmp-remote-fail.jsonc');

    // 护栏（缺陷态已成立，与 CMP-04 ④ 同口径）：错误卡片出现 + 真实 400
    await expect(page.locator('.vv-error-card')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.vv-error-card')).toContainText('远程高亮失败: HTTP 400');
    expect(statuses).toContain(400);

    // 转正判据（缺陷态失败：t15 状态栏仍逐字驻留「高亮: 解析中… · 执行: 远程…」）：
    // 失败后 engine 置终值——状态栏不再停留「解析中…」，与大文件 chunk 失败路径
    // （「纯文本」、无执行段）同口径
    await expect(page.locator('.vv-statusbar')).not.toContainText('解析中', { timeout: 10_000 });
    await expect(page.locator('.vv-statusbar')).not.toContainText('执行: 远程');
  }
);

test(
  'BUG-57 [探索]: 服务端档全局搜索单文件命中不设限——60 命中全量返回，与纯前端路径一致（截断统一由 1000 全局上限 + truncated 终帧承担）',
  async ({ page }) => {
    // 2026-10-10 复核成立（low）；2026-10-17 清偿转正。缺陷态：search.rs 定义
    // RG_MAX_COUNT=50 作为 rg --max-count（grep 路径 -m），单文件命中行超 50 即
    // 静默截断，终帧 truncated 仅由全局 1000 上限驱动——单文件 50 触达无任何信号，
    // 与纯前端 grepStoreLocal（同查询 60 条）双路径不一致。
    // 修复（两方向中取「放开」）：rg_args 去 --max-count、grep_args 去 -m，单文件
    // 命中不设限；截断语义统一由 pump 的 MAX_MATCHES=1000（truncated:true 终帧）
    // 承担——与纯前端 grepStoreLocal 的 1000 命中上限完全同构。服务端单测：
    // search.rs rg_grep_args_have_no_per_file_count_cap + tests/search.rs
    // per_file_matches_are_not_capped（60 行全量返回）。
    test.setTimeout(60_000);

    // API 半：60 帧全量返回（缺陷态恰 50 帧 + 终帧 truncated=false 双双违背）
    const res = await fetch(`${COMPUTE_BASE}/api/search`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pattern: 'vvneedle', caseSensitive: false, regex: false })
    });
    expect(res.ok).toBeTruthy();
    const frames = (await res.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const fileFrames = frames.filter(
      (f) => typeof f.file === 'string' && f.file.endsWith('tcmp-many60.txt')
    );
    expect(fileFrames.length, '60 个命中行全量返回（缺陷态 50）').toBe(60);
    expect(frames[frames.length - 1]?.truncated).toBe(false);

    // UI 半：远程 store 同查询——「60 个命中」（缺陷态「50 个命中」且无不完整提示）
    await connectSameOriginCompute(page, 'auto');
    await page.keyboard.press('Control+Shift+F');
    await expect(page.locator('.vv-gsearch')).toBeVisible();
    await page.getByLabel('全局搜索内容').fill('vvneedle');
    await expect(page.locator('.vv-gsearch-status')).toContainText('60 个命中', {
      timeout: 15_000
    });
    await page.keyboard.press('Escape');
  }
);

// ---------------------------------------------------------------- CMP-20
// C-G7 补锚（2026-12-23 残余收口）：服务端限制端到端黑盒——矩阵 C-G7 残余
// 「BUG-33/BUG-36（504/413/5001/空 range 无 e2e）」。既有锚：BUG-36（本文件，
// 超长单行 200 且低于 10s 预算）。本组钉四道业务闸的真实 HTTP 面（release/debug
// 二进制经 :4191 同源 compute 实例）：
//   ① text 模式 20MB → 413 JSON（COMPUTE_HIGHLIGHT_BODY_LIMIT=48MB 先过 axum——
//     413 来自业务闸而非 body 限额，error 文案判别）；
//   ② range 结构校验：lineCount=5001 / 0 → 400（文案含 1..=5000）；text+range →
//     400（「range requires path mode」——空 range/带 range 的 text 均拒）；
//   ③ 正控：lineCount=5000（上限值）→ 200 + baseLine 透传（闸只拦越界不拦上界）；
//   ④ chunk 读块上限：>20MB 单行文件 path+range 读一行 → 413「chunk exceeds」
//     （整文件模式不设该路径的 413——range 模式内存有界，上限只对产出块）；
//   ⑤ >20MB 文件 range 小窗读 200（「整文件 413 但懒高亮可用」的阶段目标面）；
//   ⑥ markdown 5MB → 413 JSON（COMPUTE_BODY_LIMIT=6MB 内过 axum，业务闸文案判别）。
// **504 不在本组锚面**：HIGHLIGHT_TIMEOUT(10s) 的确定性触发需要「真实解析 >10s」
// 的输入——BUG-36 修复（Utf16Index 前缀表，O(n²)→O(n·log n)）后已无已知构造面，
// 区间数病态输入先撞 MAX_INTERVALS=2M 的 413。504 路径由单元测试
// parse_timeout_returns_504_with_injected_deadline（注入 deadline）承载，e2e 残余
// 如实登记于 coverage-matrix §4.3 / compute-global-search.md（若未来出现已知
// >10s 构造面再补端到端锚）。
test('CMP-20 [C-G7]: 服务端限制端到端——text 413 / range 400 两形态 / 5000 正控 / chunk 413 / 大文件 range 可用 / markdown 413', async () => {
  test.setTimeout(120_000);
  const postHl = async (body: Record<string, unknown>): Promise<Response> =>
    fetch(`${COMPUTE_BASE}/api/compute/highlight`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
  const errOf = async (r: Response): Promise<string> =>
    ((await r.json()) as { error: string }).error;

  // ① text 模式 20MB 上限（21MB > 20MB；body 48MB 限额内 → 413 来自业务闸）
  const big413 = await postHl({ text: 'a'.repeat(21 * 1024 * 1024), lang: 'javascript' });
  expect(big413.status).toBe(413);
  expect(await errOf(big413)).toContain('text exceeds 20MB limit');

  // ② range 结构校验（先于模式分流与 path 解析——载体用 5100 行正控文件）
  const r5001 = await postHl({
    path: 'tcmp-limit-5100.js',
    lang: 'javascript',
    range: { startLine: 0, lineCount: 5001 }
  });
  expect(r5001.status).toBe(400);
  expect(await errOf(r5001)).toContain('range.lineCount must be in 1..=5000, got 5001');

  const r0 = await postHl({
    path: 'tcmp-limit-5100.js',
    lang: 'javascript',
    range: { startLine: 0, lineCount: 0 }
  });
  expect(r0.status).toBe(400);
  expect(await errOf(r0)).toContain('range.lineCount must be in 1..=5000, got 0');

  const textRange = await postHl({
    text: 'const a = 1;\n',
    lang: 'javascript',
    range: { startLine: 0, lineCount: 1 }
  });
  expect(textRange.status).toBe(400);
  expect(await errOf(textRange)).toContain('range requires path mode');

  // ③ 正控：lineCount=5000（上限值本身合法）→ 200，区间相对 chunk 首行 baseLine=0
  const r5000 = await postHl({
    path: 'tcmp-limit-5100.js',
    lang: 'javascript',
    range: { startLine: 0, lineCount: 5000 }
  });
  expect(r5000.status).toBe(200);
  expect(((await r5000.json()) as { baseLine: number }).baseLine).toBe(0);

  // ④ chunk 读块上限：21MB 单行 + path+range 读第 1 行 → 413「chunk exceeds」
  //    （defect 态对照：非 range 的整文件模式同文件 → 413「file exceeds」——
  //    两文案判别证明 ④ 走的是流式扫行路径的产出块闸）
  const chunk413 = await postHl({
    path: 'tcmp-limit-oneline-21mb.txt',
    lang: 'javascript',
    range: { startLine: 0, lineCount: 1 }
  });
  expect(chunk413.status).toBe(413);
  expect(await errOf(chunk413)).toContain('chunk exceeds 20MB limit');
  const file413 = await postHl({ path: 'tcmp-limit-oneline-21mb.txt', lang: 'javascript' });
  expect(file413.status).toBe(413);
  expect(await errOf(file413)).toContain('file exceeds 20MB limit');

  // ⑤ >20MB 多行文件 range 小窗读 → 200（懒高亮阶段目标：大文件可用性不被整文件
  //    上限全拒；窗口 3 行，区间基准 baseLine=5）
  const bigWindow = await postHl({
    path: 'tcmp-limit-big-multiline.js',
    lang: 'javascript',
    range: { startLine: 5, lineCount: 3 }
  });
  expect(bigWindow.status).toBe(200);
  expect(((await bigWindow.json()) as { baseLine: number }).baseLine).toBe(5);

  // ⑥ markdown 5MB 上限（5MB+100B；body 6MB 限额内 → 413 来自业务闸）+ 小文正控
  const md413 = await fetch(`${COMPUTE_BASE}/api/compute/markdown`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'a'.repeat(5 * 1024 * 1024 + 100) })
  });
  expect(md413.status).toBe(413);
  expect(((await md413.json()) as { error: string }).error).toContain(
    'markdown text exceeds 5MB limit'
  );
  const mdOk = await fetch(`${COMPUTE_BASE}/api/compute/markdown`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '# ok\n\n正文。\n' })
  });
  expect(mdOk.status).toBe(200);
  expect(((await mdOk.json()) as { html: string }).html).toContain('<h1');
});
