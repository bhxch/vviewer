//! comrak markdown 渲染（Task 2）：GFM 全扩展 + wikilink 预处理（多端发布
//! 阶段二 Task 3 随 compute 域自适配层迁入，native feature 门控；axum 提取壳
//! 留适配层 routes/compute.rs）。
//!
//! 裁剪（M6 计划级裁决）：comrak 数学扩展（math_dollars/math_code）不启用、
//! 无数学掩码；输出必经前端既有净化管线（DOMPurify 同类），服务端 unsafe
//! 只是保证 raw HTML/生成的 wikilink 锚元素不被 comrak 转义。

use comrak::{markdown_to_html, Options};
use http::StatusCode;
use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::CoreResponse;

/// `POST /api/compute/markdown` 请求体。
#[derive(Deserialize)]
pub struct MarkdownRequest {
    pub text: String,
    #[serde(default)]
    pub options: MarkdownOptions,
}

#[derive(Deserialize, Default)]
pub struct MarkdownOptions {
    #[serde(default)]
    pub wikilinks: bool,
}

#[derive(Serialize)]
pub struct MarkdownResponse {
    pub html: String,
}

/// body `{text, options?: {wikilinks?}}` → `{html}`（200 JSON）。
/// text 超过 5MB（UTF-8 字节）返回 413；原始请求体由适配层 DefaultBodyLimit 兜底。
pub fn markdown(req: MarkdownRequest) -> Result<CoreResponse, CoreError> {
    if req.text.len() > MARKDOWN_MAX_BYTES {
        return Err(CoreError::payload_too_large(format!(
            "markdown text exceeds {}MB limit",
            MARKDOWN_MAX_BYTES / 1024 / 1024
        )));
    }
    let html = render(&req.text, req.options.wikilinks);
    Ok(CoreResponse::json(StatusCode::OK, &MarkdownResponse { html }))
}

/// markdown 渲染输入上限（UTF-8 字节）：超限请求 413。
pub const MARKDOWN_MAX_BYTES: usize = 5 * 1024 * 1024;

/// GFM 全扩展渲染：table/strikethrough/tasklist/autolink/footnotes/
/// description_lists/shortcodes + heading id（comrak 的 header_id_prefix）。
/// hardbreaks 保持 false（单换行是软换行，GitHub 语义）。
pub fn render(text: &str, wikilinks: bool) -> String {
    let mut options = Options::default();
    let ext = &mut options.extension;
    ext.table = true;
    ext.strikethrough = true;
    ext.tasklist = true;
    ext.autolink = true;
    ext.footnotes = true;
    ext.description_lists = true;
    ext.shortcodes = true;
    // ==mark== / ++ins++（spec §4.1，markpad 同款）；行内脚注 ^[note]。三者均为
    // comrak 0.56 Extension 选项（inline_footnotes 并非 Parse 选项，上游文档示例
    // 即 options.extension.inline_footnotes）。与前端 markdown-it mark/ins/deflist
    // 插件对齐（金标互引见 tests highlight_and_insert_extensions /
    // inline_footnote_renders 及 packages/vviewer-render-text/test/markdownEngine.test.ts
    // Task 2 用例）。
    ext.highlight = true;
    ext.insert = true;
    ext.inline_footnotes = true;
    // heading id 用 GitHub 同款前缀命名空间，避免嵌入页面时撞 DOM id。
    // header_id_prefix_in_href（BUG-39 清偿，2026-10-17）：comrak 0.56 默认自产锚
    // href 不带前缀（仿 GitHub 依赖其前端 JS 做 hash→前缀映射），本仓库前端无该
    // 逻辑，纯远程档自产锚 href 与 heading id 自不一致（页内锚死链）——开启后
    // href 与 id 同带前缀，自一致；前端 remapHeadingHashLinks 再把作者无前缀
    // 页内链接映射到命名空间 id（渲染期 DOM 改写，GitHub 映射的确定性等价形态）。
    ext.header_id_prefix = Some("user-content-".to_string());
    ext.header_id_prefix_in_href = true;
    options.render.r#unsafe = true; // raw HTML 透传——净化职责在前端管线
    options.render.hardbreaks = false;

    let prepared = apply_latex_delimiters(text);
    let prepared = if wikilinks { apply_wikilinks(&prepared) } else { prepared };
    // 服务端图表围栏后处理（spec §2.5）：原生集（graphviz/dot/svgbob）替换为内联
    // SVG div；解析失败/非原生语言原样保留（客户端管线接手）。
    crate::compute::diagrams::replace_diagram_fences(&markdown_to_html(&prepared, &options))
}

/// 行首围栏判定：Some((围栏字符, 数量))。开围栏 = 行首 ≤3 空格缩进 + 3+ 个反引号
/// （info 串不得含反引号——否则按 CommonMark 是行内码起点，不算围栏）或 3+ 个波浪线
/// （info 串任意）；闭围栏（open=false）= 同形态且行内仅剩空白。
fn fence_of(body: &str, open: bool) -> Option<(char, usize)> {
    let stripped = body.trim_start_matches(' ');
    if body.len() - stripped.len() > 3 {
        return None;
    }
    let mut chars = stripped.chars();
    let ch = chars.next()?;
    if ch != '`' && ch != '~' {
        return None;
    }
    // 数量按字符数=字节数（`/~ 均单字节），下述切片索引安全
    let count = 1 + chars.take_while(|&c| c == ch).count();
    if count < 3 {
        return None;
    }
    let rest = &stripped[count..];
    if open {
        if ch == '`' && rest.contains('`') {
            return None;
        }
        Some((ch, count))
    } else {
        (rest.chars().all(|c| c == ' ' || c == '\t')).then_some((ch, count))
    }
}

/// LaTeX 定界符前置改写（Task 1b，markpad local_commands.rs markdown_ext
/// process_latex_delimiters 同款语义；前端对偶实现见
/// packages/vviewer-render-text/src/markdown/engine.ts protectLatexDelimiters）：
/// `\(..\)`→`$..$`、`\[..\]`→`$$..$$`——comrak 按 CommonMark 消费 `\(`/`\[` 的
/// 反斜杠转义，数学定界符到不了解析器，先于解析统一成上游 math 词汇 $/$$
/// （数学渲染归前端管线 katex 步，本crate 数学扩展不启用）。
///
/// 跳过规则：围栏码块（fence_of 行语义，```/~~~）整段透传；单反引号行内码 span
/// （状态跨行持续）内透传。继承性边界（markpad Task 14 审查补记同款，只记录不改
/// 行为）：双反引号行内码翻转两次后失同步、4 空格缩进码块不跟踪，其中的
/// `\[…\]`/`\(…\)` 仍会被转换。未闭合数学：缓冲内容原样回填、开定界符不还原
/// （markpad 同款）。先于 apply_wikilinks（原始用户文本最先改写，wikilink 锚
/// HTML 产物不被本状态机触碰）。
fn apply_latex_delimiters(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut fence: Option<(char, usize)> = None;
    let mut in_inline_code = false;
    let mut in_display = false;
    let mut in_inline = false;

    // CRLF/CR 入口归一化（修复轮 1/m1，与前端 protectLatexDelimiters 同款）：按
    // \n 切行残留的 \r 会卡死闭围栏判定（fence_of 仅容空白）；CommonMark 本就视
    // \r\n 为换行，归一化不改渲染语义
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalized.split('\n').collect();
    for (li, line) in lines.iter().enumerate() {
        if li > 0 {
            out.push('\n');
        }
        match fence {
            Some((ch, len)) => {
                out.push_str(line);
                if let Some((c2, n2)) = fence_of(line, false) {
                    if c2 == ch && n2 >= len {
                        fence = None;
                    }
                }
            }
            None => {
                if let Some((ch, len)) = fence_of(line, true) {
                    fence = Some((ch, len));
                    out.push_str(line);
                    continue;
                }
                // 非围栏行：` 行内码翻转 → 码内透传 → 数学进出（markpad 状态机同款）
                let mut chars = line.chars().peekable();
                while let Some(c) = chars.next() {
                    if c == '`' && !in_display && !in_inline {
                        in_inline_code = !in_inline_code;
                        out.push('`');
                        continue;
                    }
                    if in_inline_code {
                        out.push(c);
                        continue;
                    }
                    let next = chars.peek().copied();
                    if !in_display && !in_inline {
                        match (c, next) {
                            ('\\', Some('[')) => {
                                in_display = true;
                                out.push_str("$$");
                                chars.next();
                            }
                            ('\\', Some('(')) => {
                                in_inline = true;
                                out.push('$');
                                chars.next();
                            }
                            _ => out.push(c),
                        }
                    } else if in_display {
                        if c == '\\' && next == Some(']') {
                            in_display = false;
                            out.push_str("$$");
                            chars.next();
                        } else {
                            // 数学内容流式直出（不改写即缓冲目的的全部语义）：闭定界符
                            // 在闭合处补写。此前字符缓冲至闭合/EOF 回填——未闭合/远闭合
                            // 的 \[（stress-test.md:679「\[ not a link」字面示例实证）会
                            // 把数百行正文搬进缓冲在 EOF 拼成一行，markdown 结构整段失效
                            //（围栏标记行拼接、表格并入一行）。与前端同步修复。
                            out.push(c);
                        }
                    } else if c == '\\' && next == Some(')') {
                        in_inline = false;
                        out.push('$');
                        chars.next();
                    } else {
                        out.push(c);
                    }
                }
            }
        }
    }
    out
}

/// `[[target|text]]` / `[[target]]` → `<a class="vv-wikilink" data-target="…">text</a>`。
///
/// comrak 之前的文本预处理（不引 regex 依赖，单遍扫描）：无闭合 `]]` 的 `[[`
/// 与空 target 原样保留；target/label 仅做 HTML 转义保证属性与标签边界完整
/// （markdown 内联格式仍可能在 label 中被 comrak 解析，与 GitHub wikilink 行
/// 为一致）；data-target 非 URL 语义，链接净化由前端管线负责。
fn apply_wikilinks(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 32);
    let mut rest = text;
    while let Some(open) = rest.find("[[") {
        out.push_str(&rest[..open]);
        let after = &rest[open + 2..];
        match after.find("]]") {
            Some(close) => {
                let inner = &after[..close];
                let (target, label) = match inner.find('|') {
                    Some(pipe) => (&inner[..pipe], &inner[pipe + 1..]),
                    None => (inner, inner),
                };
                if target.is_empty() {
                    // `[[]]`：无链接语义，原样保留整段
                    out.push_str(&rest[..open + 2 + close + 2]);
                } else {
                    out.push_str("<a class=\"vv-wikilink\" data-target=\"");
                    out.push_str(&escape_html(target));
                    out.push_str("\">");
                    out.push_str(&escape_html(label));
                    out.push_str("</a>");
                }
                rest = &after[close + 2..];
            }
            None => {
                // 无闭合 `]]`：`[[` 原样保留，从其后继续找下一个候选
                out.push_str("[[");
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// HTML 文本/属性值转义：& < > "（属性用双引号包裹，转义后不会提前终止）。
fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wikilink_text_form_and_bare_form() {
        let html = render("see [[docs/index|首页]] and [[notes]]\n", true);
        assert!(html.contains(r#"<a class="vv-wikilink" data-target="docs/index">首页</a>"#), "{html}");
        assert!(html.contains(r#"<a class="vv-wikilink" data-target="notes">notes</a>"#), "{html}");
    }

    #[test]
    fn wikilink_disabled_by_default_and_escapes_attrs() {
        assert!(!render("[[x]]\n", false).contains("vv-wikilink"));
        assert!(render("[[x]]\n", true).contains("vv-wikilink"));
        // 引号不提前终止属性；尖括号转义不产生伪标签
        let html = render("[[a\"<b>|t]]\n", true);
        assert!(html.contains(r#"data-target="a&quot;&lt;b&gt;""#), "{html}");
        assert!(!html.contains(r#"data-target="a""#), "{html}");
    }

    #[test]
    fn wikilink_unclosed_and_empty_target_preserved() {
        assert!(render("a [[open b\n", true).contains("a [[open b"));
        assert!(render("[[]] x\n", true).contains("[[]]"));
    }

    #[test]
    fn gfm_extensions_render() {
        let html = render("| a | b |\n|---|---|\n| 1 | 2 |\n", true);
        assert!(html.contains("<table") && html.contains("<th>a</th>"), "{html}");
        let html = render("- [x] done\n- [ ] todo\n", true);
        assert!(html.contains("checkbox") && html.contains("checked"), "{html}");
        let html = render("x[^1]\n\n[^1]: note\n", true);
        assert!(html.contains("footnote-ref") && html.contains("footnotes"), "{html}");
        let html = render("~~gone~~\n", true);
        assert!(html.contains("<del>gone</del>"), "{html}");
    }

    #[test]
    fn soft_breaks_stay_soft_and_raw_html_passes_through() {
        assert_eq!(render("a\nb\n", true), "<p>a\nb</p>\n");
        assert!(render("<div class=\"x\">raw</div>\n", true).contains(r#"<div class="x">raw</div>"#));
    }

    #[test]
    fn heading_anchor_href_matches_id_including_prefix_and_duplicates() {
        // BUG-39：自产锚 href 与 heading id 必须自一致（header_id_prefix_in_href），
        // 且重名标题按 GFM -1 起去重时 id 与 href 同步——无前缀时代 href 缺前缀、
        // 作者页内链接指向裸 slug 均死链。
        let html = render("# 中文标题\n\n## 中文标题\n\n[跳转](#中文标题)\n", true);
        assert!(html.contains(r##"<h1 id="user-content-中文标题">"##), "{html}");
        assert!(html.contains(r##"<h2 id="user-content-中文标题-1">"##), "{html}");
        assert!(
            html.contains(r##"href="#user-content-中文标题" aria-label"##),
            "{html}"
        );
        assert!(
            html.contains(r##"href="#user-content-中文标题-1" aria-label"##),
            "{html}"
        );
        // 作者页内链接保持作者视角的裸 slug hash（comrak 按惯例百分号编码非 ASCII，
        // 解码映射归前端 remapHeadingHashLinks 的 decode 路径）
        assert!(
            html.contains(r##"href="#%E4%B8%AD%E6%96%87%E6%A0%87%E9%A2%98""##),
            "{html}"
        );
    }

    #[test]
    fn render_replaces_native_diagram_fence() {
        let html = render("```dot\ndigraph { a -> b }\n```", false);
        assert!(html.contains("data-vv-diagram=\"server\""), "{html}");
    }

    #[test]
    fn latex_delimiters_rewritten() {
        // Task 1b：\(..\)→$..$、\[..\]→$$..$$（comrak 数学扩展未启用，改写产物为
        // 字面文本；管线 katex 步在前端接力渲染）
        let html = render("\\(a^2\\)\n", true);
        assert!(html.contains("$a^2$"), "{html}");
        assert!(!html.contains("\\("), "{html}");
        let html = render("\\[b_2\\]\n", true);
        assert!(html.contains("$$b_2$$"), "{html}");
        assert!(!html.contains("\\["), "{html}");
    }

    #[test]
    fn latex_delimiters_skip_fences_and_inline_code() {
        let html = render("```\n\\(x\\)\n```\n", true);
        assert!(html.contains("\\(x\\)"), "{html}");
        assert!(!html.contains("$x$"), "{html}");
        let html = render("~~~\n\\(x\\)\n~~~\n", true);
        assert!(html.contains("\\(x\\)"), "{html}");
        let html = render("前 `\\(x\\)` 后\n", true);
        assert!(html.contains("\\(x\\)"), "{html}");
    }

    #[test]
    fn latex_delimiters_noop_without_delimiters() {
        let src = "价格 $100 与 $200，普通 (括号)\n";
        assert_eq!(apply_latex_delimiters(src), src);
        assert_eq!(apply_latex_delimiters("no math"), "no math");
    }

    #[test]
    fn latex_delimiters_unclosed_keeps_content_without_closer() {
        // markpad 同款：未闭合时开定界符已消耗（不还原）、内容原样。数学内容流式
        // 直出后跨行块级公式输出与缓冲版逐字符一致
        assert_eq!(apply_latex_delimiters("未闭 \\(abc"), "未闭 $abc");
        assert_eq!(apply_latex_delimiters("跨行 \\[a\nb"), "跨行 $$a\nb");
    }

    #[test]
    fn latex_delimiters_unclosed_display_keeps_fence_lines_intact() {
        // 保护单测：字面「\[ not a link」开启 display 后，后续围栏标记行必须原样
        // 独立成行（stress-test.md:679 语料实证的回归锚——缓冲版曾把后续正文搬进
        // 缓冲在 EOF 拼成一行，围栏/表格结构失效）。与前端 protectLatexDelimiters
        // 同步修复。
        let src = "\\[ not a link\n```text\nv = 1\n```\n正文段落\n";
        assert_eq!(
            apply_latex_delimiters(src),
            "$$ not a link\n```text\nv = 1\n```\n正文段落\n"
        );
    }

    #[test]
    fn latex_delimiters_crlf_fences_close_and_rewrite_outside() {
        // CRLF 残留 \r 不得卡死闭围栏判定；归一化后围栏内保留、围栏外转换
        assert_eq!(
            apply_latex_delimiters("```\r\n\\(x\\)\r\n```\r\n\\(a\\)"),
            "```\n\\(x\\)\n```\n$a$"
        );
    }

    #[test]
    fn description_list_renders() {
        // 描述列表（ext.description_lists，既有开启项）：此前无锚，补双侧对称锚——
        // 本地对偶金标：packages/vviewer-render-text/test/markdownSanitize.test.ts Task 2
        // 用例「术语\n: 定义一行」产 <dl>/<dt>/<dd>，两侧断言互为锚。探针记档：
        // comrak 不支持 PHP Markdown Extra 的「; term」紧凑形态（分号留在 dt
        // 文本内，实测 <dt>; 术语</dt>），锚用双端共通的 term 行 + : 定义形态。
        let html = render("术语\n: 定义", false);
        assert!(html.contains("<dl>"), "{html}");
        assert!(html.contains("<dt>术语</dt>"), "{html}");
        assert!(html.contains("<dd>定义</dd>"), "{html}");
    }

    #[test]
    fn baseline_description_list_structure() {
        // 基线冻结（comrak 1.2.0 实测，2026-12-03）：description list 的完整嵌套形态。
        // 本仓既有断言全是 `contains` 子串 → `<dd>` 内是否多包一层 <p>、loose/tight
        // 形态等结构差异不会让测试变红（plan Review Focus #5）。故此处锁全串，
        // 用作 comrak 1.2.0 升级前后的 diff 锚点。
        //
        // ① 1.x 的正确行为变了（v1.2.0「Description lists have been specced」，
        // 上游 CHANGELOG）：「`:` 现在遵循 list marker 规则」——它可以单独成行
        // （`a\n:` 现在是描述列表）、内容可以从下一行开始、其后 5+ 空格产出缩进代码。
        // 0.56.0 把这些形状当普通段落（或把 5 空格当内容），1.2.0 改判为描述列表。
        // 归类 ① → 接受并锁定 1.2.0 的形态。
        //
        // 未变的形态（0.56.0 ≡ 1.2.0，逐字节同）：紧贴 / 中间空行 / 多项无空行 /
        // 4 空格内容 / 列表后接空行再接普通段落 / 列表项内 / 分号形 / 嵌套。
        assert_eq!(
            render("术语\n: 定义", false),
            "<dl>\n<dt>术语</dt>\n<dd>定义</dd>\n</dl>\n"
        );
        assert_eq!(
            render("术语\n\n: 定义", false),
            "<dl>\n<dt>术语</dt>\n<dd>\n<p>定义</p>\n</dd>\n</dl>\n"
        );
        assert_eq!(
            render("术语\n: 定义一\n: 定义二", false),
            "<dl>\n<dt>术语</dt>\n<dd>定义一</dd>\n<dd>定义二</dd>\n</dl>\n"
        );
        // 「`:` 单独成行」——0.56.0 出普通段落，1.2.0 出描述列表（空 dd）
        assert_eq!(render("a\n:\n", false), "<dl>\n<dt>a</dt>\n<dd></dd>\n</dl>\n");
        // 「`:` 单独成行」+ 后续段落
        assert_eq!(
            render("a\n:\nb\n", false),
            "<dl>\n<dt>a</dt>\n<dd></dd>\n</dl>\n<p>b</p>\n"
        );
        // 「描述项内容从下一行开始」——0.56.0 出普通段落，1.2.0 出描述列表
        assert_eq!(
            render("术语\n:\n  定义\n", false),
            "<dl>\n<dt>术语</dt>\n<dd>定义</dd>\n</dl>\n"
        );
        // 「描述项内容 5 空格 → 缩进代码」——0.56.0 当普通内容，1.2.0 出 <pre><code>
        assert_eq!(
            render("术语\n:     缩进代码\n", false),
            "<dl>\n<dt>术语</dt>\n<dd>\n<pre><code>缩进代码\n</code></pre>\n</dd>\n</dl>\n"
        );
        // 「details 间空行 ⇒ item 变 loose」（v1.2.0 CHANGELOG 明载）的**上游被改变体**
        // ——0.56.0 全 tight 且 `d` 惰性续接进上一个 dd（`cd`），1.2.0 整个 item 变 loose
        // （每个 dd 内多包一层 <p>，`d` 独立成段不再续接）。
        // ⚠️ 本仓（markdown-it-deflist）的 loose 判定与之**不同**（只有含空行的那一个
        // item 变 loose）→ 该形状 remote/local 仍分叉，故**不进** e2e 四维夹具。
        assert_eq!(
            render("a\n: b\n: c\n\n  d\n: e\n\nf\n: g\n", false),
            concat!(
                "<dl>\n<dt>a</dt>\n<dd>\n<p>b</p>\n</dd>\n<dd>\n<p>c</p>\n<p>d</p>\n</dd>\n<dd>\n<p>e</p>\n",
                "</dd>\n<dt>f</dt>\n<dd>g</dd>\n</dl>\n",
            )
        );
        // 同一条 bullet 的**外层列表变体**：「描述列表后的空行不再惰性续接」——0.56.0 出
        // 裸文本续接（`</dl>c`），1.2.0 出独立段落（`</dl><p>c</p>`）。
        // 该形状 1.2.0 与本地 markdown-it-deflist **两端收敛** → 已进 e2e 四维夹具。
        assert_eq!(
            render("- a\n  : b\n\n  c\n", false),
            "<ul>\n<li>\n<dl>\n<dt>a</dt>\n<dd>b</dd>\n</dl>\n<p>c</p>\n</li>\n</ul>\n"
        );
    }

    #[test]
    fn baseline_footnote_semantics() {
        // 基线冻结（comrak 1.2.0 实测，2026-12-03）：脚注域（ext.footnotes +
        // ext.inline_footnotes，本仓两者均开启）的引用/定义匹配语义。
        //
        // ① 1.x 的正确行为变了（v1.1.0「Footnotes have been specced」，上游 CHANGELOG）：
        //   · 未定义引用的标签**按源书写解析**（标签内的强调号会被解析，0.56.0 把
        //     节点还原成原始文本、不重解析强调）；
        //   · 重名标签「首个定义优先」（0.56.0 每个定义都渲染，且产出重复的
        //     <li id="fn-x">）；
        //   · 嵌套在其它定义里的定义会被找到（若它只被未引用的定义引用，则被丢弃）；
        //   · 标签按**源书写**匹配（`[^&#97;]` 不再匹配 `[^a]`；`` [^`b`] `` 现在
        //     匹配 `` [^`b`] ``）；
        //   · 脚注**按阅读序编号**（v1.1.0「Footnotes are numbered in reading
        //     order；references inside definitions are numbered after the
        //     references thereto」；0.56.0 按**首次引用遭遇顺序**编号，见下）；
        //   · 空脚注定义的 <li> 后新增换行。
        // 归类 ① → 接受并锁定 1.2.0 的形态。
        //
        // 未变的形态（0.56.0 ≡ 1.2.0，逐字节同）：未定义引用本身留字面量（标签外的
        // 强调照常解析）/ 定义内空行不终止定义 / 定义内引用编号在其引用之后 /
        // 行内脚注 ^[] 与未闭合 ^[…] 留字面量。
        //
        // ⚠️ 「脚注按阅读序编号」这条 bullet 的**所选样例**（`见[^b] 再[^a]` + 定义
        // `[^a]: 甲` / `[^b]: 乙`）在 0.56.0 与 1.2.0 **恰好一致**（两版都按正文首个
        // 被引用者编号），因而**掩盖**了同一条 bullet 的真实 diff——上游自己的形状
        // （`[^a]: see[^b]` / `[^b]: bee` / 正文 `Text[^a].`）才暴露它。
        //
        // ⚠️ **编号序的准确口径**（fix 轮次 4 订正，勿再写成「定义序」；fix 轮次 5
        // 给首句补限定词）：三版都**不是**按「定义在源码里的先后」编号，而是按
        // **首次引用遭遇顺序**——即「第一次遇到 `[^x]` 引用的那个 x 拿到 1 号」。
        // ⚠️ 该概括**对 0.56.0 与本地成立，但对 1.2.0 过宽**：1.2.0 的**首趟只收
        // 「不在任何脚注定义体内」的引用**（与引用在源码里的位置无关——blockquote 等
        // 容器内的引用同样会被收）→ 这些引用全部排在**任何**定义体引用之前
        // ——这正是上游形状（`[^a]: see[^b]` / `[^b]: bee` / 正文 `Text[^a].`）在 1.2.0
        // 下给 a→1 的原因（见下方 1.2.0 条目）。逐版机制：
        //   · 0.56.0：`find_footnote_references` 按 AST 遍历序给引用分配 ix
        //     （comrak 0.56.0 src/parser/mod.rs），定义体里的引用与正文引用
        //     混在同一次遍历里按遇见的先后分配 → 首句的概括在此**成立**。
        //   · 1.2.0：`number_footnote_references`（comrak 1.2.0
        //     src/parser/mod.rs）分两趟——首趟**只收根层引用**（定义体内的引用此刻
        //     不进 `order`），次趟才按 `order` 的顺序**逐个展开各定义体**里的引用
        //     （上游 CHANGELOG：「references inside definitions are numbered after
        //     the references thereto」）→ 首句的概括在此**不成立**，须以本条为准。
        // **决定性反例**（定义序为 a→b、正文依次引用 b、a）：本地与两版 comrak
        // **都**给 b→1、a→2——若按「定义序」应给 a→1、b→2。故「定义序」这个标签
        // 对本地**不成立**；本地实为「首次引用遭遇序」。
        //   · 本地 markdown-it-footnote：`footnote_ref` 内联规则在**首次遇到**
        //     某个 label 引用时把它压入 `env.footnotes.list` 并分配下标——与
        //     0.56.0 同为「首次引用遭遇序」，故本地 ≡ 0.56.0。
        //   · 上游那个形状（`[^a]: see[^b]` / `[^b]: bee` / 正文 `Text[^a].`）：
        //     本地 `fn1`→`bee`（b 先遭遇）、`fn2`→`see[^b]`，正文 `Text[^a]`
        //     指向 `[^a]` 却显示 `[2]`；0.56.0 同（b→1、a→2）；1.2.0 相反
        //     （a→1、b→2，正文编号 1）→ 该形状 remote/local **仍分叉**，
        //     故**不进** e2e 四维夹具。
        //
        // ⚠️ 另注：源码里 `[^a]` 的**定义**在前、在前的是 `[^b]` 的**引用**
        // （不是「`[^b]` 的定义在前」）——措辞订正见 fix 轮次 4。
        assert_eq!(
            render("[^a]: see[^b]\n[^b]: bee\n\nText[^a].\n", false),
            concat!(
                "<p>Text<sup class=\"footnote-ref\"><a href=\"#fn-a\" id=\"fnref-a\" data-footnote-ref>1</a></sup>.</p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-a\">\n",
                "<p>see<sup class=\"footnote-ref\"><a href=\"#fn-b\" id=\"fnref-b\" data-footnote-ref>2</a></sup> <a href=\"#fnref-a\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n<li id=\"fn-b\">\n",
                "<p>bee <a href=\"#fnref-b\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"2\" aria-label=\"Back to reference 2\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );

        // 未定义引用 + 标签内含强调（0.56.0 出 `[^*b*]` 字面，1.2.0 解析强调）
        assert_eq!(render("[^*b*]\n", false), "<p>[^<em>b</em>]</p>\n");
        // 重名标签：只渲染首个定义（0.56.0 渲染两个 <li id="fn-x">）
        assert_eq!(
            render("a[^x] b[^x]\n\n[^x]: 第一\n\n[^x]: 第二\n", false),
            concat!(
                "<p>a<sup class=\"footnote-ref\"><a href=\"#fn-x\" id=\"fnref-x\" data-footnote-ref>1</a></sup> b<sup class=\"footnote-ref\"><a href=\"#fn-x\" id=\"fnref-x-2\" data-footnote-ref>1</a></sup></p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-x\">\n",
                "<p>第一 <a href=\"#fnref-x\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a> <a href=\"#fnref-x-2\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1-2\" aria-label=\"Back to reference 1-2\">↩<sup class=\"footnote-ref\">2</sup></a></p>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );
        // v1.1.0「容器内的空行 / 只有空格的行不再结束一个脚注定义」的**上游自带形状**
        // （上游 footnotes.md example 16）：0.56.0 把容器内的空行当作定义的结束
        // → `[^b]: Inside a footnote definition.` 变成普通代码块（<pre><code>），
        // 1.2.0 把它认作脚注定义 → 产出 fn-b 脚注。
        assert_eq!(
            render(
                "> A[^a] and B[^b].\n>\n> [^a]: Inside a block quote.\n>\n>     [^b]: Inside a footnote definition.\n",
                false
            ),
            concat!(
                "<blockquote>\n",
                "<p>A<sup class=\"footnote-ref\"><a href=\"#fn-a\" id=\"fnref-a\" data-footnote-ref>1</a></sup> and B<sup class=\"footnote-ref\"><a href=\"#fn-b\" id=\"fnref-b\" data-footnote-ref>2</a></sup>.</p>\n",
                "</blockquote>\n<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-a\">\n",
                "<p>Inside a block quote. <a href=\"#fnref-a\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n<li id=\"fn-b\">\n",
                "<p>Inside a footnote definition. <a href=\"#fnref-b\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"2\" aria-label=\"Back to reference 2\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );
        // 同一条 bullet 的另一被改变体：「只有空格的行」也不再结束定义（顶层）
        // ⚠️ **本条不是上游自带 example**（上游 footnotes.md 的 36 条 example 中
        // 无「只有空格的行」的顶层形态——上游 ex16 只覆盖**容器内**的形态，见上方
        // 断言）→ 它是**自选变体**，不是「上游被改变体」的覆盖缺口：同一条上游
        // bullet 已被 ex16（容器内形态）覆盖。保留本断言的理由：实测两版对该顶层
        // 变体**确有差异**（0.56.0 让空格行结束定义 → 第二段退化为 <pre><code>；
        // 1.2.0 不结束 → 第二段成为该定义的第二段），断言有效且能守住这一位。
        assert_eq!(
            render("见[^d]\n\n[^d]: 第一段\n   \n    第二段\n", false),
            concat!(
                "<p>见<sup class=\"footnote-ref\"><a href=\"#fn-d\" id=\"fnref-d\" data-footnote-ref>1</a></sup></p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-d\">\n<p>第一段</p>\n",
                "<p>第二段 <a href=\"#fnref-d\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );
        // 嵌套定义：只被未引用定义引用的嵌套定义被丢弃（0.56.0 把它嵌进父 <li>）
        assert_eq!(
            render("见[^n]\n\n[^n]: 外层\n\n    [^m]: 内层\n", false),
            concat!(
                "<p>见<sup class=\"footnote-ref\"><a href=\"#fn-n\" id=\"fnref-n\" data-footnote-ref>1</a></sup></p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-n\">\n",
                "<p>外层 <a href=\"#fnref-n\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );
        // 标签按源书写匹配：实体不解码 → `[^&#97;]` 不匹配 `[^a]`（0.56.0 匹配）
        assert_eq!(render("见[^&#97;]\n\n[^a]: 定义\n", false), "<p>见[^a]</p>\n");
        // 标签按源书写匹配：code span 内的反引号进 label（0.56.0 留字面）
        assert_eq!(
            render("见[^`b`]\n\n[^`b`]: 定义\n", false),
            concat!(
                "<p>见<sup class=\"footnote-ref\"><a href=\"#fn-%60b%60\" id=\"fnref-%60b%60\" data-footnote-ref>1</a></sup></p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-%60b%60\">\n",
                "<p>定义 <a href=\"#fnref-%60b%60\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );
        // 只被未引用定义引用的定义被丢弃（0.56.0 渲染它）
        assert_eq!(
            render("见[^u]\n\n[^u]: 顶层\n\n    [^v]: 只被未引用定义引用\n", false),
            concat!(
                "<p>见<sup class=\"footnote-ref\"><a href=\"#fn-u\" id=\"fnref-u\" data-footnote-ref>1</a></sup></p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-u\">\n",
                "<p>顶层 <a href=\"#fnref-u\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );
        // 空脚注定义：<li> 后新增换行（0.56.0 是 <li id="fn-e"><a …>）
        assert_eq!(
            render("见[^e]\n\n[^e]:\n", false),
            concat!(
                "<p>见<sup class=\"footnote-ref\"><a href=\"#fn-e\" id=\"fnref-e\" data-footnote-ref>1</a></sup></p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-e\">\n",
                "<a href=\"#fnref-e\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a>\n",
                "</li>\n</ol>\n</section>\n",
            )
        );
    }

    /// 穷尽扫描：comrak 1.2.0 `docs/extensions/` 中**本仓已开启扩展**的 275 条上游
    /// 自带 example，逐条跑 0.56.0 vs 1.2.0（逐字段复刻本仓 Options）→ **25 条
    /// 上游自己认账的「被改变体」**。本测试把 25 条**逐条**锁成 1.2.0 的形态
    /// （全串 `assert_eq!`）。
    ///
    /// **形状取自上游文档自己的 example**（不是自选形状）——自选样例可能恰落在两版
    /// 一致的族里，把 bullet 误记成「未变」（该失效模式已在本任务被复审两次抓到：
    /// `numbering-reading-order`、`loose-middle-blank`、`def-blank-line-inside`、
    /// `tasklist-entity-marker`、`table-backslash-pipe` 五处均如此）。
    ///
    /// 期望值取自**本仓路径**实测（`render()` = apply_latex_delimiters + comrak 1.2.0
    /// 加本仓 Options，再加 replace_diagram_fences）；实测这 25 条里两个前置处理
    /// （`apply_latex_delimiters` 与 `replace_diagram_fences`）均为恒等变换——无 CRLF、
    /// 无 latex 定界符、无 `language-*` 围栏——故与原始 comrak 输出逐字相同。
    #[test]
    fn baseline_upstream_changed_bodies() {
        const CASES: &[(&str, &str, &str)] = &[
        // autolink ex8
        (
            "autolink ex8",
            "(www.a.com) *www.b.com* _www.c.com_ ~www.d.com~",
            "<p>(<a href=\"http://www.a.com\">www.a.com</a>) <em><a href=\"http://www.b.com\">www.b.com</a></em> <em><a href=\"http://www.c.com\">www.c.com</a></em> <del><a href=\"http://www.d.com\">www.d.com</a></del></p>\n",
        ),
        // autolink ex20
        (
            "autolink ex20",
            "foo\\@bar.com foo&#64;bar.com",
            "<p>foo@bar.com foo@bar.com</p>\n",
        ),
        // autolink ex28
        (
            "autolink ex28",
            "www.a.com_ __http://b.com__",
            "<p><a href=\"http://www.a.com\">www.a.com</a>_ <strong><a href=\"http://b.com\">http://b.com</a></strong></p>\n",
        ),
        // autolink ex42
        (
            "autolink ex42",
            "- [ ] www.a.com\n- [x]https://b.com",
            concat!(
                "<ul>\n",
                "<li><input type=\"checkbox\" disabled=\"\" /> <a href=\"http://www.a.com\">www.a.com</a></li>\n",
                "<li>[x]<a href=\"https://b.com\">https://b.com</a></li>\n</ul>\n",
            ),
        ),
        // table ex18
        (
            "table ex18",
            "| a | b |\n| - | - |\n| c\\\\| d |\n| e\\\\\\| f |",
            concat!(
                "<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n",
                "<td>c\\</td>\n<td>d</td>\n</tr>\n<tr>\n<td>e\\| f</td>\n<td></td>\n</tr>\n</tbody>\n",
                "</table>\n",
            ),
        ),
        // table ex48
        (
            "table ex48",
            "p\n      |a|b|\n|-|-|\n|c|d|\n  |e|\n#",
            concat!(
                "<p>p</p>\n<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n<tbody>\n",
                "<tr>\n<td>c</td>\n<td>d</td>\n</tr>\n<tr>\n<td>e</td>\n<td></td>\n</tr>\n</tbody>\n",
                "</table>\n",
                "<h1 id=\"user-content--1\"><a href=\"#user-content--1\" aria-label=\"Link to heading ''\" data-heading-content=\"\" class=\"anchor\"></a></h1>\n",
            ),
        ),
        // strikethrough ex5
        (
            "strikethrough ex5",
            "~~a ~b~~ c~~",
            "<p><del>a ~b~~ c</del></p>\n",
        ),
        // strikethrough ex28
        (
            "strikethrough ex28",
            "~~a~ *b*\n\n~a~~ and *b* and ~c~",
            "<p>~~a~ <em>b</em></p>\n<p>~a~~ and <em>b</em> and <del>c</del></p>\n",
        ),
        // tasklist ex6
        (
            "tasklist ex6",
            "- [x]*foo*",
            "<ul>\n<li>[x]<em>foo</em></li>\n</ul>\n",
        ),
        // tasklist ex20
        (
            "tasklist ex20",
            "- &#91;x] foo",
            "<ul>\n<li>[x] foo</li>\n</ul>\n",
        ),
        // footnotes ex7
        (
            "footnotes ex7",
            "A[^&#97;] and B[^`b`].\n\n[^a]: Plain.\n[^`b`]: Backticks.",
            concat!(
                "<p>A[^a] and B<sup class=\"footnote-ref\"><a href=\"#fn-%60b%60\" id=\"fnref-%60b%60\" data-footnote-ref>1</a></sup>.</p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-%60b%60\">\n",
                "<p>Backticks. <a href=\"#fnref-%60b%60\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            ),
        ),
        // footnotes ex12
        (
            "footnotes ex12",
            "A[^a].\n\n[^a]:",
            concat!(
                "<p>A<sup class=\"footnote-ref\"><a href=\"#fn-a\" id=\"fnref-a\" data-footnote-ref>1</a></sup>.</p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-a\">\n",
                "<a href=\"#fnref-a\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a>\n",
                "</li>\n</ol>\n</section>\n",
            ),
        ),
        // footnotes ex16
        (
            "footnotes ex16",
            concat!(
                "> A[^a] and B[^b].\n>\n> [^a]: Inside a block quote.\n>\n",
                ">     [^b]: Inside a footnote definition.",
            ),
            concat!(
                "<blockquote>\n",
                "<p>A<sup class=\"footnote-ref\"><a href=\"#fn-a\" id=\"fnref-a\" data-footnote-ref>1</a></sup> and B<sup class=\"footnote-ref\"><a href=\"#fn-b\" id=\"fnref-b\" data-footnote-ref>2</a></sup>.</p>\n",
                "</blockquote>\n<section class=\"footnotes\" data-footnotes>\n<ol>\n",
                "<li id=\"fn-a\">\n",
                "<p>Inside a block quote. <a href=\"#fnref-a\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n<li id=\"fn-b\">\n",
                "<p>Inside a footnote definition. <a href=\"#fnref-b\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"2\" aria-label=\"Back to reference 2\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            ),
        ),
        // footnotes ex17
        (
            "footnotes ex17",
            "A[^a].\n\n[^a]: First.\n\n[^a]: Second.",
            concat!(
                "<p>A<sup class=\"footnote-ref\"><a href=\"#fn-a\" id=\"fnref-a\" data-footnote-ref>1</a></sup>.</p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-a\">\n",
                "<p>First. <a href=\"#fnref-a\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            ),
        ),
        // footnotes ex18
        (
            "footnotes ex18",
            "A[^a] and B[^*b*].",
            "<p>A[^a] and B[^<em>b</em>].</p>\n",
        ),
        // footnotes ex23
        (
            "footnotes ex23",
            "[^a]: See B[^b].\n[^b]: Beta.\n\nA[^a].",
            concat!(
                "<p>A<sup class=\"footnote-ref\"><a href=\"#fn-a\" id=\"fnref-a\" data-footnote-ref>1</a></sup>.</p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-a\">\n",
                "<p>See B<sup class=\"footnote-ref\"><a href=\"#fn-b\" id=\"fnref-b\" data-footnote-ref>2</a></sup>. <a href=\"#fnref-a\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n<li id=\"fn-b\">\n",
                "<p>Beta. <a href=\"#fnref-b\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"2\" aria-label=\"Back to reference 2\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            ),
        ),
        // footnotes ex24
        (
            "footnotes ex24",
            "A[^c].\n\n[^a]: Not referred to.\n[^b]: Only referred to from[^a].\n[^c]: Gamma.",
            concat!(
                "<p>A<sup class=\"footnote-ref\"><a href=\"#fn-c\" id=\"fnref-c\" data-footnote-ref>1</a></sup>.</p>\n",
                "<section class=\"footnotes\" data-footnotes>\n<ol>\n<li id=\"fn-c\">\n",
                "<p>Gamma. <a href=\"#fnref-c\" class=\"footnote-backref\" data-footnote-backref data-footnote-backref-idx=\"1\" aria-label=\"Back to reference 1\">↩</a></p>\n",
                "</li>\n</ol>\n</section>\n",
            ),
        ),
        // footnotes ex35
        (
            "footnotes ex35",
            "|Tot.....[^_a_]|\n\n[^~~is~~1]",
            "<p>|Tot.....[^<em>a</em>]|</p>\n<p>[^<del>is</del>1]</p>\n",
        ),
        // description-lists ex14
        (
            "description-lists ex14",
            "apple\n:   red fruit\n\n    crisp",
            "<dl>\n<dt>apple</dt>\n<dd>\n<p>red fruit</p>\n<p>crisp</p>\n</dd>\n</dl>\n",
        ),
        // description-lists ex17
        (
            "description-lists ex17",
            "apple\n:     red fruit",
            "<dl>\n<dt>apple</dt>\n<dd>\n<pre><code>red fruit\n</code></pre>\n</dd>\n</dl>\n",
        ),
        // description-lists ex18
        (
            "description-lists ex18",
            "apple\n:\n  red fruit",
            "<dl>\n<dt>apple</dt>\n<dd>red fruit</dd>\n</dl>\n",
        ),
        // description-lists ex19
        (
            "description-lists ex19",
            "apple\n:\n\n  red fruit",
            "<dl>\n<dt>apple</dt>\n<dd></dd>\n</dl>\n<p>red fruit</p>\n",
        ),
        // description-lists ex30
        (
            "description-lists ex30",
            "apple\n: red fruit\n\n  crisp",
            "<dl>\n<dt>apple</dt>\n<dd>\n<p>red fruit</p>\n<p>crisp</p>\n</dd>\n</dl>\n",
        ),
        // description-lists ex31
        (
            "description-lists ex31",
            concat!(
                "apple\n: red fruit\n: computer company\n\n  famous for its logo\n\norange\n",
                ": orange fruit",
            ),
            concat!(
                "<dl>\n<dt>apple</dt>\n<dd>\n<p>red fruit</p>\n</dd>\n<dd>\n",
                "<p>computer company</p>\n<p>famous for its logo</p>\n</dd>\n<dt>orange</dt>\n",
                "<dd>orange fruit</dd>\n</dl>\n",
            ),
        ),
        // description-lists ex38
        (
            "description-lists ex38",
            "- apple\n  : red fruit\n\n  crisp",
            concat!(
                "<ul>\n<li>\n<dl>\n<dt>apple</dt>\n<dd>red fruit</dd>\n</dl>\n<p>crisp</p>\n</li>\n",
                "</ul>\n",
            ),
        ),
        ];
        // ⚠️ **不逐条 panic**：裸 `assert_eq!` 在循环里遇到首个不匹配即 panic，
        // 该轮**后续 24 行不再求值** → 一处写错会掩盖其余（fix 轮次 4 评审 Minor 5）。
        // 故改为**先收集全部 mismatch、再统一失败**：一行不匹配时，其余 24 行仍
        // 全部求值，失败信息里逐条列出所有不符的 (name, 实际, 期望)。
        //
        // 取舍说明（为何不用「逐条 #[test]」）：逐条 `#[test]` 需要把 25 条数据
        // 拆成 25 个独立测试函数（宏或手写），会让「25 条同属一次穷尽扫描」的
        // 语义散开、也让报告里的「一条测试覆盖 25 条」这一口径失真；而
        // 「收集全部 mismatch 再统一失败」保留了单一测试单元 + 单一数据表，
        // 同时达到评审要求的「一处写错不掩盖其余」。
        let mut mismatches: Vec<String> = Vec::new();
        for (name, src, expected) in CASES {
            let actual = render(src, false);
            if actual != *expected {
                mismatches.push(format!(
                    "{name}:\n  expected: {expected:?}\n  actual:   {actual:?}"
                ));
            }
        }
        assert!(
            mismatches.is_empty(),
            "{} / {} 条上游 example 形状的全串基线不匹配：\n{}",
            mismatches.len(),
            CASES.len(),
            mismatches.join("\n")
        );
    }

    #[test]
    fn baseline_tasklist_and_table_cell_escapes() {
        // 基线冻结（comrak 1.2.0 实测，2026-12-04）：tasklist marker 与 table 单元格
        // 反斜杠的两条 v1.0.0-rc.2 变更（上游自带形状）。
        //
        // ① tasklist rc.2「Tasklist markers must appear literally in the source」——
        //   marker 必须是**字面**的 `[` `]`；实体引用 `&#91;` 不算（0.56.0 仍把它当
        //   marker → 渲染成勾选框；1.2.0 出字面 `[x] foo`）。
        //   上游自带形状见上游 tasklist.md example 20（`- &#91;x] foo`）。
        assert_eq!(
            render("- &#91;x] foo\n", false),
            "<ul>\n<li>[x] foo</li>\n</ul>\n"
        );
        // ① table rc.2「Backslashes before pipes in table cells now count as paired
        //   correctly」——pipe 前的反斜杠按**成对**正确计数：`c\\|` 的反斜杠与 `|` 成对
        //   → pipe 是内容的一部分、该行到此结束（0.56.0 出 `<td>c\| d</td><td></td>`，
        //   1.2.0 出 `<td>c\</td><td>d</td>`）；而 `e\\\|`（三个反斜杠）里最后一个
        //   反斜杠落单 → pipe 仍是分隔符。
        //   上游自带形状见上游 table.md example 18。
        assert_eq!(
            render("| a | b |\n| - | - |\n| c\\\\| d |\n| e\\\\\\| f |\n", false),
            concat!(
                "<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n",
                "<td>c\\</td>\n<td>d</td>\n</tr>\n<tr>\n<td>e\\| f</td>\n<td></td>\n</tr>\n</tbody>\n",
                "</table>\n",
            )
        );
    }

    #[test]
    fn baseline_autolink_and_strikethrough_semantics() {
        // 基线冻结（comrak 1.2.0 实测，2026-12-03）：autolink / strikethrough /
        // 行内 code span 的行内解析语义（本仓 ext.autolink / ext.strikethrough 均开启）。
        //
        // ① 1.x 的正确行为变了（v1.0.0-rc.2 的 Parser changes，上游 CHANGELOG）：
        //   · 含实体的邮箱不再自动链接（0.56.0 解码实体后链接）；
        //   · 域名在剥离尾部标点后判定 → `_www.example.com_` 现在自动链接（0.56.0 不链）；
        //   · 删除线分隔符不匹配不再中断行内处理 → `~~a~ *b*` 里的强调照常解析；
        //   · CRLF 在块内容里归一化 → code span 内的 CR 不再泄漏。
        // 归类 ① → 接受并锁定 1.2.0 的形态。
        //
        // ⚠️ 其中 `_www.example.com_` 一条是**本次升级新增的 remote/local 分叉**
        // （本地 markdown-it 的 linkify 默认 fuzzyLink=false，不链裸 www；实测即使
        // 开 fuzzyLink，`_www…_` 内的 www 仍不被链接 → 无法在不改本地产品行为的前提
        // 下对齐）。详见 task-10-report.md「Fix 轮次 1」的遗留疑虑登记。

        // 含实体的邮箱不再自动链接
        assert_eq!(render("foo&#x40;bar.com\n", false), "<p>foo@bar.com</p>\n");
        // 剥离尾部标点后判定域名 → 裸 www 现在自动链接
        assert_eq!(
            render("_www.example.com_\n", false),
            "<p><em><a href=\"http://www.example.com\">www.example.com</a></em></p>\n"
        );
        // 删除线分隔符不匹配不再中断行内处理
        assert_eq!(render("~~a~ *b*\n", false), "<p>~~a~ <em>b</em></p>\n");
        // CRLF 归一化：code span 内不再泄漏 CR
        assert_eq!(render("`a\r\nb`\n", false), "<p><code>a b</code></p>\n");
    }

    #[test]
    fn baseline_heading_id_and_empty_title() {
        // 基线冻结（comrak 1.2.0 实测，2026-12-02）：header id 的前缀、重名去重序列、
        // 以及**空标题**的 id 值。
        //
        // 升级 diff（第 ① 类：1.x 的正确行为变了 → 接受并更新基线）：
        // comrak 1.2.0 的 `Anchorizer::new()` 用 `HashSet::from([String::new()])`
        // **预占空串**（0.56.0 为 `HashSet::new()`），两版 `anchorize` 循环体与
        // `next_suffix` 语义逐字相同、仅初始 ids 差一个空串。空标题的 base slug 是
        // 空串 → 1.x 起空串已被占 → 首个候选空串不中 → 走 `-1` 后缀：
        //   0.56.0：`user-content-` / `user-content--1` / `user-content--2`
        //   1.2.0 ：`user-content--1` / `user-content--2` / `user-content--3`
        // 非空标题（中文重名、中英混合）的 id 序列两版逐字相同。
        //
        // ⚠️ 本条**不是**本次升级唯一的差异——同批判定的其余差异见
        // `baseline_description_list_structure`（v1.2.0 描述列表 spec）、
        // `baseline_footnote_semantics`（v1.1.0 脚注 spec）与
        // `baseline_autolink_and_strikethrough_semantics`（v1.0.0-rc.2 行内解析）。
        // 0.56.0→1.2.0 跨 v1.0.0/v1.1.0/v1.2.0 三个 minor，其 CHANGELOG 明载
        // 多个扩展的输出变更；覆盖面见 task-10-report.md「Fix 轮次 1」的 dualprobe
        // 全量 dump。
        //
        // 前端同批对齐（双引擎指纹 D8）：packages/vviewer-markdown-engine/src/engine.ts
        // 的 GfmAnchorizer 初始 ids 改为 `new Set<string>([''])`（预占空串）。
        //
        // 值取自本机 comrak 1.2.0 实测，非猜测；不使用 trim()/contains 放宽。
        assert_eq!(
            render("# 中文标题\n\n# 中文标题\n\n# \n", false),
            concat!(
                "<h1 id=\"user-content-中文标题\">中文标题",
                "<a href=\"#user-content-中文标题\" aria-label=\"Link to heading '中文标题'\"",
                " data-heading-content=\"中文标题\" class=\"anchor\"></a></h1>\n",
                "<h1 id=\"user-content-中文标题-1\">中文标题",
                "<a href=\"#user-content-中文标题-1\" aria-label=\"Link to heading '中文标题'\"",
                " data-heading-content=\"中文标题\" class=\"anchor\"></a></h1>\n",
                "<h1 id=\"user-content--1\">",
                "<a href=\"#user-content--1\" aria-label=\"Link to heading ''\"",
                " data-heading-content=\"\" class=\"anchor\"></a></h1>\n",
            )
        );
        // 连续空标题的去重序列（前端 GfmAnchorizer 须与之一致：见
        // packages/vviewer-markdown-engine/src/engine.ts 的 ids 预占空串改动）
        assert_eq!(
            render("# \n\n# \n\n# \n", false),
            concat!(
                "<h1 id=\"user-content--1\">",
                "<a href=\"#user-content--1\" aria-label=\"Link to heading ''\"",
                " data-heading-content=\"\" class=\"anchor\"></a></h1>\n",
                "<h1 id=\"user-content--2\">",
                "<a href=\"#user-content--2\" aria-label=\"Link to heading ''\"",
                " data-heading-content=\"\" class=\"anchor\"></a></h1>\n",
                "<h1 id=\"user-content--3\">",
                "<a href=\"#user-content--3\" aria-label=\"Link to heading ''\"",
                " data-heading-content=\"\" class=\"anchor\"></a></h1>\n",
            )
        );
    }

    #[test]
    fn highlight_and_insert_extensions() {
        // ==mark== / ++ins++（spec §4.1，markpad 同款）；本地对偶金标：
        // packages/vviewer-render-text/test/markdownEngine.test.ts「扩展语法（Task 2）」
        // mark/ins 用例——形态一致以两侧断言互为锚。
        let html = render("==mark== 与 ++ins++", false);
        assert!(html.contains("<mark>mark</mark>"), "{html}");
        assert!(html.contains("<ins>ins</ins>"), "{html}");
    }

    #[test]
    fn inline_footnote_renders() {
        // 行内脚注 ^[note]（ext.inline_footnotes，Extension 选项）；本地对偶金标：
        // packages/vviewer-render-text/test/markdownEngine.test.ts 脚注用例（[^1] 定义式，
        // markdown-it 脚注插件）——footnote-ref 形态一致以两侧断言互为锚。
        let html = render("正文^[注内容]续", false);
        assert!(html.contains("footnote-ref"), "{html}");
        assert!(html.contains("注内容"), "{html}");
    }

    #[test]
    fn inline_footnote_empty_kept_literal() {
        // 空 ^[] / 空白 ^[ ]：comrak 0.56 保持字面（实测探针输出 <p>前^[]后</p>，
        // 不产 footnote-ref、不产尾注节）。本地 markdown-it-footnote 同输入产出
        // footnote-ref + 空尾注条目——双端该边界形态不同，按等价面口径（class +
        // DOM 结构层）记档差异、各锁现状，不强行对齐（详见 Task 4 报告修复轮节）。
        for src in ["前^[]后", "前^[ ]后"] {
            let html = render(src, false);
            assert!(html.contains(src), "{html}");
            assert!(!html.contains("footnote-ref"), "{html}");
            assert!(!html.contains("footnotes"), "{html}");
        }
    }
}
