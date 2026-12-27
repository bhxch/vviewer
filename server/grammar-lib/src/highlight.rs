//! 纯 tree-sitter 高亮引擎（独立于主程序 crate；HTTP/cache/path/range 适配留
//! 主程序侧 `highlight_route`，见 spec §5.6）。
//!
//! 关键点：
//! - tree-sitter 节点偏移是 UTF-8 字节偏移，前端区间是 UTF-16 代码单元偏移，
//!   响应前经 [`Utf16Index`]（字符边界前缀表 + 二分，O(log n)/查询）转换；
//! - injections 已接线：injection_callback 经 `queries::config_ref` 从全局注册表
//!   解析注入语言的 HighlightConfiguration；
//! - 响应紧凑编码：`{intervals: [[s,e,ci],...], captures: [name,...]}`——区间用
//!   三元数组、捕获名去重为索引表；无 range 时 `baseLine` 恒 0。

use serde::{Deserialize, Serialize};
use tree_sitter_highlight::{HighlightEvent, Highlighter};

use crate::queries::{self, HIGHLIGHT_NAMES};
use crate::CoreError;

/// 区间数上限：超过即 413（防御病态输入——UTF-16 转换与 JSON 序列化都是
/// O(intervals)，2M 区间远超正常源文件的必要精度，放行会拖垮内存与响应）。
pub const MAX_INTERVALS: usize = 2_000_000;

/// 响应体：区间三元组（UTF-16 起止偏移 + 捕获名索引，左闭右开）。
/// 无 range（整文件/text）：`baseLine` = 0（与历史响应口径一致）。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HighlightResponse {
    pub intervals: Vec<[u64; 3]>,
    pub captures: Vec<String>,
    #[serde(rename = "baseLine")]
    pub base_line: u64,
}

// ---------- 字节 → UTF-16 偏移转换 ----------

/// 字符边界前缀表：第 i 项 = 第 i 个字符的（起始字节偏移 → UTF-16 偏移），
/// 末尾追加哨兵 (text.len(), utf16 总长) 覆盖「clamp 到文本末尾」的查询；
/// 查询二分定位 O(log n)，非字符边界向下取整到所属字符起点（防御性兜底）。
/// 旧实现按行建表 + 行内逐字符累加（O(行长)）：多区间超长单行（区间数与行长
/// 同为 O(n)）整体 O(n²)——BUG-36 实测 minified 单行 js 50KB/2.6 万区间即拖满
/// 10s 预算（解析线程满核空转、响应 504）。表内存 O(字符数)（2×u32/字符），
/// 与区间转换的总体复杂度同阶。
pub struct Utf16Index {
    boundary_bytes: Vec<u32>,
    boundary_utf16: Vec<u32>,
}

impl Utf16Index {
    /// 单遍扫描文本建表：字符边界偏移 + 累计 UTF-16 长度（BMP 外字符计 2）。
    pub fn new(text: &str) -> Self {
        let mut boundary_bytes = Vec::with_capacity(text.len() + 1);
        let mut boundary_utf16 = Vec::with_capacity(text.len() + 1);
        let mut utf16 = 0u32;
        for (byte, ch) in text.char_indices() {
            boundary_bytes.push(byte as u32);
            boundary_utf16.push(utf16);
            utf16 += ch.len_utf16() as u32;
        }
        boundary_bytes.push(text.len() as u32);
        boundary_utf16.push(utf16);
        Self { boundary_bytes, boundary_utf16 }
    }

    /// 字节偏移 → UTF-16 代码单元偏移。`byte` 越界时按 clamp 处理，
    /// 非字符边界向下取整（tree-sitter 偏移理论上恒在边界上，防御性兜底）。
    pub fn to_utf16(&self, text: &str, byte: usize) -> usize {
        let byte = byte.min(text.len());
        // 二分：最后一个 <= byte 的字符边界（哨兵 = 文本末尾，覆盖 clamp 查询）
        let i = self.boundary_bytes.partition_point(|&b| (b as usize) <= byte) - 1;
        self.boundary_utf16[i] as usize
    }
}

// ---------- 核心高亮 ----------

/// 对文本执行主语法高亮并产出紧凑响应（同步阻塞纯函数，调用方负责线程与
/// range/baseLine 等上层语义）。
pub fn run_highlight(lang: &str, text: &str) -> Result<HighlightResponse, CoreError> {
    let config = queries::config_ref(lang).ok_or_else(|| {
        CoreError::bad_request(format!(
            "unsupported language: {lang} (supported: {:?})",
            queries::supported_languages()
        ))
    })?;

    let mut highlighter = Highlighter::new();
    let events = highlighter
        .highlight(
            config,
            text.as_bytes(),
            None, // encoding：UTF-8 默认（0.27 新增参数，UTF-16LE/BE 显式传入才需要）
            None, // cancellation flag：响应侧超时即放弃结果，无需协作取消
            |injected: &str| queries::config_ref(injected),
        )
        .map_err(|e| CoreError::internal(format!("highlight query 执行失败: {e}")))?;

    let names = &*HIGHLIGHT_NAMES;
    let mut intervals: Vec<[u64; 3]> = Vec::new();
    let mut captures: Vec<String> = Vec::new();
    let mut stack: Vec<usize> = Vec::new();
    let index = Utf16Index::new(text);

    for event in events {
        let event =
            event.map_err(|e| CoreError::internal(format!("highlight 迭代失败: {e}")))?;
        match event {
            HighlightEvent::HighlightStart(h) => stack.push(h.0),
            HighlightEvent::HighlightEnd => {
                stack.pop();
            }
            HighlightEvent::Source { start, end } => {
                // 仅取最内层捕获（嵌套时里层优先，与 helix/web 前端语义一致）
                let Some(&h) = stack.last() else { continue };
                let Some(name) = names.get(h) else { continue };
                if end <= start {
                    continue;
                }
                // 区间数上限：超限即断（惰性迭代器在此停止消费，解析不再推进）
                if intervals.len() >= MAX_INTERVALS {
                    return Err(CoreError::payload_too_large(format!(
                        "highlight intervals exceed {MAX_INTERVALS}"
                    )));
                }
                let ci = match captures.iter().position(|n| n == name) {
                    Some(i) => i,
                    None => {
                        captures.push(name.clone());
                        captures.len() - 1
                    }
                };
                let s = index.to_utf16(text, start) as u64;
                let e = index.to_utf16(text, end) as u64;
                intervals.push([s, e, ci as u64]);
            }
        }
    }
    Ok(HighlightResponse { intervals, captures, base_line: 0 })
}

#[cfg(test)]
mod tests {
    use super::*;

    const RUST_SAMPLE: &str = r#"// 示例：emoji 😀 与中文混排
fn main() {
    let msg = "你好 world 😀";
    println!("{msg}");
}
"#;

    fn highlight_rust(text: &str) -> HighlightResponse {
        run_highlight("rust", text).expect("rust 高亮应成功")
    }

    #[test]
    fn rust_sample_yields_intervals_with_keyword_class_capture() {
        let resp = highlight_rust(RUST_SAMPLE);
        assert!(!resp.intervals.is_empty(), "区间非空");
        assert!(!resp.captures.is_empty(), "捕获表非空");
        // 存在 keyword 类捕获（fn/let 关键字）
        let has_keyword = resp.captures.iter().any(|c| c == "keyword" || c.starts_with("keyword."));
        assert!(has_keyword, "应含 keyword 类捕获: {:?}", resp.captures);
        // fn 关键字位置：第 2 行 "fn" —— 找到覆盖它的 keyword 区间
        let fn_byte = RUST_SAMPLE.find("fn main").unwrap();
        let idx = Utf16Index::new(RUST_SAMPLE);
        let fn_u16 = idx.to_utf16(RUST_SAMPLE, fn_byte) as u64;
        assert!(
            resp.intervals.iter().any(|&[s, e, ci]| s <= fn_u16 && fn_u16 + 2 <= e && {
                let cap = &resp.captures[ci as usize];
                cap == "keyword" || cap.starts_with("keyword.function") || cap.starts_with("keyword.")
            }),
            "fn 应有 keyword 区间: {:?}",
            resp.intervals
        );
    }

    #[test]
    fn intervals_are_utf16_offsets_and_monotonic() {
        let resp = highlight_rust(RUST_SAMPLE);
        let utf16_len = RUST_SAMPLE.encode_utf16().count() as u64;
        for &[s, e, _ci] in &resp.intervals {
            assert!(s < e, "左闭右开非空: {s},{e}");
            assert!(e <= utf16_len, "不越界: {e} > {utf16_len}");
        }
        // 区间按起始位置有序（tree-sitter 事件序）
        let starts: Vec<u64> = resp.intervals.iter().map(|i| i[0]).collect();
        let mut sorted = starts.clone();
        sorted.sort_unstable();
        assert_eq!(starts, sorted, "事件序应单调");
    }

    #[test]
    fn utf16_ascii_identity() {
        let text = "fn main() {}\nlet x = 1;\n";
        let idx = Utf16Index::new(text);
        for (b, _) in text.char_indices() {
            assert_eq!(idx.to_utf16(text, b), b, "ASCII 字节偏移即 UTF-16 偏移 @{b}");
        }
        assert_eq!(idx.to_utf16(text, text.len()), text.encode_utf16().count());
    }

    #[test]
    fn utf16_cjk_three_bytes_to_one_unit() {
        let text = "你好，世界"; // 全 3 字节 BMP 字符
        let idx = Utf16Index::new(text);
        assert_eq!(idx.to_utf16(text, 0), 0);
        assert_eq!(idx.to_utf16(text, 3), 1, "一个 CJK 字符 = 1 个 UTF-16 单元");
        assert_eq!(idx.to_utf16(text, 9), 3);
        assert_eq!(idx.to_utf16(text, text.len()), 5, "总长 5 个单元");
    }

    #[test]
    fn utf16_emoji_counts_as_surrogate_pair() {
        let text = "a😀b"; // 😀 = 4 字节 = 2 个 UTF-16 单元
        let idx = Utf16Index::new(text);
        assert_eq!(idx.to_utf16(text, 1), 1);
        assert_eq!(idx.to_utf16(text, 5), 3, "emoji 代理对 +2");
        assert_eq!(idx.to_utf16(text, 6), 4);
        assert_eq!(idx.to_utf16(text, text.len()), 4);
    }

    #[test]
    fn utf16_multiline_mixed_content() {
        let text = "fn main() {\n    let s = \"中文😀ok\";\n}\n";
        let idx = Utf16Index::new(text);
        // 第 2 行行首：第 1 行 "fn main() {\n" = 11 字节 = 11 单元
        assert_eq!(idx.to_utf16(text, 11), 11);
        // 第 3 行行首（跨 CJK + emoji 行累计）
        let line3 = text.find("}\n").unwrap();
        let expect = text[..line3].encode_utf16().count();
        assert_eq!(idx.to_utf16(text, line3), expect, "跨行累计按 UTF-16 计");
        // 每个字符边界上与逐步编码一致
        for (b, _) in text.char_indices() {
            assert_eq!(idx.to_utf16(text, b), text[..b].encode_utf16().count(), "@{b}");
        }
    }

    #[test]
    fn utf16_clamps_and_walks_back_to_boundary() {
        let text = "中文abc";
        let idx = Utf16Index::new(text);
        assert_eq!(idx.to_utf16(text, 2), 0, "中间字节向下取整到字符边界");
        assert_eq!(idx.to_utf16(text, 100), 5, "越界 clamp 到文本末尾");
    }

    /// BUG-36 回归：多区间超长单行（区间数 O(n)、行长 O(n)）的区间换算不得
    /// 随行长二次退化。以 minified 单行 JS 为输入（原 BUG-36 实测形态：
    /// ASCII 下 UTF-16 偏移 == 字节偏移）：对高亮产出的每个区间断言 s<e 且
    /// e ≤ 全长（前缀表逐点正确性由下方 step_by 恒等扫描锁定；旧行内累加实现
    /// 在该形态下 50KB 即拖满 10s 预算）。
    #[test]
    fn utf16_single_line_many_intervals_stays_linear_and_correct() {
        let text = "const vv=1;let ab=2;ab+=3;console.log(vv,ab);".repeat(2_000); // ~90KB 单行
        let resp = run_highlight("javascript", &text).expect("javascript 高亮应成功");
        assert!(resp.intervals.len() > 10_000, "区间数应 O(n): {}", resp.intervals.len());
        let total = text.encode_utf16().count() as u64;
        for &[s, e, _] in &resp.intervals {
            assert!(s < e && e <= total, "区间合法: {s},{e}");
        }
        let idx = Utf16Index::new(&text);
        for (byte, _) in text.char_indices().step_by(97) {
            assert_eq!(idx.to_utf16(&text, byte), byte, "@{byte}");
        }
        assert_eq!(idx.to_utf16(&text, text.len()), text.len());
    }

    #[test]
    fn unknown_language_is_bad_request() {
        let err = run_highlight("nope", "x").unwrap_err();
        assert_eq!(err.code, "bad_request");
        assert!(err.message.contains("unsupported language"));
    }

    #[test]
    fn intervals_over_limit_is_payload_too_large() {
        // 重复行快速膨胀区间：先量 100 行的区间数（同构行区间数恒定），
        // 按比例放大到刚过 MAX_INTERVALS，避免盲目构造超大输入拖慢测试。
        let line = "let v = 1;\n";
        let per100 =
            run_highlight("rust", &line.repeat(100)).expect("样例高亮应成功").intervals.len();
        assert!(per100 > 0, "样例行应产出区间");
        let big = line.repeat((MAX_INTERVALS / per100 + 2) * 100);
        let err = run_highlight("rust", &big).unwrap_err();
        assert_eq!(err.code, "payload_too_large", "超限语义 413: {err:?}");
        assert!(err.message.contains("intervals"), "错误指明区间超限: {err:?}");
    }
}
