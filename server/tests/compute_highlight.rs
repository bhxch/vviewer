// 裁剪形态（worker，--no-default-features）断言面为死路径：compute 域随
// native feature 编译裁剪（多端发布阶段二 Task 3 门控语义），本文件整体
// 门禁化（修复轮 1 评审 M-1；断言零变化——native 形态照常全量运行）。
#![cfg(feature = "native")]
// await_holding_lock：serial_lock() 是进程级响应缓存的测试串行化闸（文件头注释），
// 守卫有意贯穿用例全程（#[tokio::test] current_thread runtime，无跨线程 yield 风险）。
#![allow(clippy::await_holding_lock)]
//! Task 7 集成测试：POST /api/compute/highlight（HTTP 适配层 + 注入 grammar 后端）。
//!
//! 覆盖：text 模式响应透传、未知语言 400、20MB 上限 413、path 模式 + 缓存
//! 命中/cacheId 会话帧、path 穿越 403、range 切片语义、鉴权与路由挂载拆分
//! （有后端即挂载，与 --compute 解耦）；真实 grammar 解析语义由
//! `grammar_lib_real.rs` 环境变量门控用例覆盖。

use std::os::unix::fs::symlink;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;
use vviewer::grammar_lib::{GrammarBackend, GrammarLibError, HighlightResponse};
use vviewer::highlight_route::{cache_reset, cache_stats};
use vviewer::state::AppState;

struct Fixture {
    _dir: tempfile::TempDir,
    app: axum::Router,
}

/// 全局响应缓存是进程级静态：依赖 cache_reset/计数的用例必须串行，
/// 否则并发用例的 reset 会让对方的 miss/hit 计数快照失效（与单测模块同约定）。
fn serial_lock() -> std::sync::MutexGuard<'static, ()> {
    static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());
    SERIAL.lock().unwrap_or_else(|p| p.into_inner())
}

/// 确定性假后端：对 `fn` / `let` / `class` 关键字产出 UTF-16 区间（keyword*
/// 捕获；偏移由 `encode_utf16` 计数，与真实 grammar 库单位一致），覆盖 HTTP 层
/// 的归一化/range/cache 语义；以 `backend-*` 语言名注入错误 envelope 验证
/// 400/413/500 映射。
struct FakeBackend {
    languages: Vec<String>,
}

impl FakeBackend {
    fn new() -> Self {
        Self::with_languages(&["rust", "python", "java", "html", "djot"])
    }

    fn with_languages(langs: &[&str]) -> Self {
        Self { languages: langs.iter().map(|s| s.to_string()).collect() }
    }
}

impl GrammarBackend for FakeBackend {
    fn supported_languages(&self) -> Vec<String> {
        self.languages.clone()
    }

    fn highlight(&self, lang: &str, text: &str) -> Result<HighlightResponse, GrammarLibError> {
        if !self.languages.iter().any(|l| l == lang) {
            return Err(GrammarLibError::BadRequest(format!("unsupported language: {lang}")));
        }
        match lang {
            "backend-bad-request" => {
                return Err(GrammarLibError::BadRequest("backend bad request".into()))
            }
            "backend-payload-too-large" => {
                return Err(GrammarLibError::PayloadTooLarge("backend too large".into()))
            }
            "backend-internal" => return Err(GrammarLibError::Internal("backend internal".into())),
            _ => {}
        }
        if text.is_empty() {
            return Ok(HighlightResponse { intervals: vec![], captures: vec![], base_line: 0 });
        }
        let mut captures: Vec<String> = Vec::new();
        let mut intervals: Vec<[u64; 3]> = Vec::new();
        for (needle, cap) in [("fn", "keyword.function"), ("let", "keyword"), ("class", "keyword")] {
            let mut from = 0;
            while let Some(rel) = text[from..].find(needle) {
                let start = from + rel;
                let end = start + needle.len();
                let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
                let prev_ok = start == 0 || !is_ident(text.as_bytes()[start - 1]);
                let next_ok = end == text.len() || !is_ident(text.as_bytes()[end]);
                if prev_ok && next_ok {
                    let ci = match captures.iter().position(|c| c == cap) {
                        Some(i) => i,
                        None => {
                            captures.push(cap.to_string());
                            captures.len() - 1
                        }
                    };
                    let s = text[..start].encode_utf16().count() as u64;
                    let e = text[..end].encode_utf16().count() as u64;
                    intervals.push([s, e, ci as u64]);
                }
                from = end;
            }
        }
        intervals.sort_by_key(|i| (i[0], i[1]));
        Ok(HighlightResponse { intervals, captures, base_line: 0 })
    }
}

fn fixture(compute: bool, token: Option<&str>) -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let state =
        AppState::new(dir.path().to_path_buf(), None, token.map(str::to_string), false, None)
            .with_compute(compute)
            .with_grammar_backend(Some(Arc::new(FakeBackend::new())));
    let app = vviewer::build_router(state);
    Fixture { _dir: dir, app }
}

fn fixture_without_backend(compute: bool, token: Option<&str>) -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let state =
        AppState::new(dir.path().to_path_buf(), None, token.map(str::to_string), false, None)
            .with_compute(compute);
    let app = vviewer::build_router(state);
    Fixture { _dir: dir, app }
}

async fn post_json(
    app: axum::Router,
    uri: &str,
    authorization: Option<&str>,
    body: Value,
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method("POST")
        .uri(uri)
        .header("content-type", "application/json");
    if let Some(auth) = authorization {
        builder = builder.header("authorization", auth);
    }
    let res = app
        .oneshot(builder.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = res.status();
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, body)
}

const RUST_SAMPLE: &str = r#"//! 示例源码：中文注释与 emoji 😀 混排
fn main() {
    let msg = "你好 world";
    println!("{msg}");
}
"#;

// ---------- text 模式 ----------

#[tokio::test]
async fn highlight_rust_text_yields_intervals_with_keyword_capture() {
    let f = fixture(true, None);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "text": RUST_SAMPLE, "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let intervals = body["intervals"].as_array().expect("intervals 数组");
    assert!(!intervals.is_empty(), "区间非空");
    // 三元组形状
    for iv in intervals {
        let t = iv.as_array().unwrap();
        assert_eq!(t.len(), 3, "三元组: {iv}");
        assert!(t[0].is_u64() && t[1].is_u64() && t[2].is_u64(), "{iv}");
    }
    let captures: Vec<&str> =
        body["captures"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
    assert!(
        captures.iter().any(|c| *c == "keyword" || c.starts_with("keyword.")),
        "应含 keyword 类捕获: {captures:?}"
    );
    // UTF-16 偏移不越界：样本含 CJK/emoji（字节长 125 > UTF-16 长 93），
    // FakeBackend 按 `encode_utf16` 计数产出；断言响应在字节/UTF-16 口径间不被错换算
    let utf16_len = RUST_SAMPLE.encode_utf16().count();
    for iv in intervals {
        let t = iv.as_array().unwrap();
        assert!(t[1].as_u64().unwrap() <= utf16_len as u64, "区间在 UTF-16 长度内: {iv}");
    }
}

#[tokio::test]
async fn highlight_empty_text_ok() {
    let f = fixture(true, None);
    let (status, body) =
        post_json(f.app, "/api/compute/highlight", None, json!({ "text": "", "lang": "rust" }))
            .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["intervals"].as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn highlight_unknown_lang_400() {
    let f = fixture(true, None);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "text": "x", "lang": "brainfuck" }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(body["error"].as_str().unwrap().contains("unsupported language"), "{body}");
}

#[tokio::test]
async fn highlight_missing_lang_400() {
    let f = fixture(true, None);
    let (status, body) =
        post_json(f.app, "/api/compute/highlight", None, json!({ "text": "x" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(body["error"].is_string(), "{body}");
}

#[tokio::test]
async fn highlight_missing_path_and_text_400() {
    let f = fixture(true, None);
    let (status, body) =
        post_json(f.app, "/api/compute/highlight", None, json!({ "lang": "rust" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(body["error"].as_str().unwrap().contains("path or text"), "{body}");
}

#[tokio::test]
async fn highlight_over_20mb_text_413() {
    let f = fixture(true, None);
    let big = "a".repeat(20 * 1024 * 1024 + 1);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "text": big, "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert!(body["error"].is_string(), "413 应有 JSON error: {body}");
}

// ---------- 后端结果透传与错误映射 ----------

#[tokio::test]
async fn highlight_backend_errors_map_to_existing_http_statuses() {
    let dir = tempfile::tempdir().unwrap();
    let backend = FakeBackend::with_languages(&[
        "backend-bad-request",
        "backend-payload-too-large",
        "backend-internal",
    ]);
    let state = AppState::new(dir.path().to_path_buf(), None, None, false, None)
        .with_grammar_backend(Some(Arc::new(backend)));
    let app = vviewer::build_router(state);
    for (lang, expected) in [
        ("backend-bad-request", StatusCode::BAD_REQUEST),
        ("backend-payload-too-large", StatusCode::PAYLOAD_TOO_LARGE),
        ("backend-internal", StatusCode::INTERNAL_SERVER_ERROR),
    ] {
        let (status, body) =
            post_json(app.clone(), "/api/compute/highlight", None, json!({ "text": "x", "lang": lang }))
                .await;
        assert_eq!(status, expected, "lang={lang}: {body}");
        assert!(body["error"].is_string(), "lang={lang}: {body}");
    }
}

#[tokio::test]
async fn highlight_response_serializes_backend_payload_compactly() {
    let f = fixture(true, None);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "text": "fn main() {}\n", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["intervals"], json!([[0, 2, 0]]));
    assert_eq!(body["captures"], json!(["keyword.function"]));
    assert_eq!(body["baseLine"], 0);
    assert!(body.get("cacheId").is_none(), "text 模式无会话令牌: {body}");
}

// ---------- path 模式 + 缓存 ----------

#[tokio::test]
async fn highlight_path_mode_parses_and_second_call_hits_cache() {
    let _serial = serial_lock();
    let f = fixture(true, None);
    let dir = f._dir.path();
    std::fs::write(dir.join("main.rs"), RUST_SAMPLE).unwrap();
    cache_reset();
    let before = cache_stats();

    let (status, body) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({ "path": "main.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(!body["intervals"].as_array().unwrap().is_empty());
    let after_first = cache_stats();
    assert!(
        after_first.1 > before.1,
        "首次未命中（miss 计数增加）: {before:?} → {after_first:?}"
    );

    // mtime/size 不变：第二次应命中缓存（响应一致 + hits 计数增加）
    let (status2, body2) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "main.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status2, StatusCode::OK);
    assert_eq!(body, body2, "缓存响应与首次一致");
    let after_second = cache_stats();
    assert!(after_second.0 > after_first.0, "命中计数增加: {after_first:?} → {after_second:?}");
    cache_reset();
}

#[tokio::test]
async fn highlight_path_mode_404_when_missing() {
    let f = fixture(true, None);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "no/such.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
}

#[tokio::test]
async fn highlight_path_mode_traversal_rejected() {
    let f = fixture(true, None);
    let dir = f._dir.path();
    // `..` 段：清洗即拒（400）
    let (status, _) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({ "path": "../outside.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "`..` 段应 400");

    // symlink 指向 root 外：canonicalize 越界（403）
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("secret.rs"), "fn f() {}\n").unwrap();
    symlink(outside.path().join("secret.rs"), dir.join("leak.rs")).unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "leak.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "symlink 越界应 403: {body}");
}

#[tokio::test]
async fn highlight_path_mode_directory_400_and_overlarge_file_413() {
    let f = fixture(true, None);
    let dir = f._dir.path();
    std::fs::create_dir(dir.join("sub")).unwrap();
    let (status, _) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({ "path": "sub", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "目录不是文件");

    let big = "x".repeat(20 * 1024 * 1024 + 1);
    std::fs::write(dir.join("big.rs"), &big).unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "big.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{body}");
}

// ---------- path 模式 CRLF 归一化（与客户端 renderCode 口径一致） ----------

#[tokio::test]
async fn highlight_path_mode_crlf_intervals_on_normalized_text() {
    let _serial = serial_lock();
    let f = fixture(true, None);
    let dir = f._dir.path();
    // CRLF 文件：客户端按归一化（LF）文本渲染行，服务端若在含 \r 原文上换算
    // Utf16Index，第二行起区间整体右移（每个前导 \r +1）
    let crlf = "fn main() {\r\n    let x = 1;\r\n}\r\n";
    std::fs::write(dir.join("crlf.rs"), crlf).unwrap();
    cache_reset();

    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "crlf.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");

    // 归一化文本中第二行 "let" 的 UTF-16 起点应为 16；若未归一化会是 17（\r 入账）
    let normalized = crlf.replace("\r\n", "\n");
    let let_start = normalized.find("let x").unwrap() as u64;
    assert_eq!(let_start, 16, "归一化后 let 起点（防用例自身漂移）");
    let captures: Vec<&str> =
        body["captures"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
    let intervals = body["intervals"].as_array().unwrap();
    let has_let_keyword = intervals.iter().any(|iv| {
        let t = iv.as_array().unwrap();
        let (s, e, ci) = (t[0].as_u64().unwrap(), t[1].as_u64().unwrap(), t[2].as_u64().unwrap() as usize);
        s == let_start && e == let_start + 3 && (captures[ci] == "keyword" || captures[ci].starts_with("keyword."))
    });
    assert!(
        has_let_keyword,
        "\"let\" 应有起点恰在归一化位置 {let_start} 的 keyword 区间: {intervals:?}"
    );
    cache_reset();
}

// ---------- 开关与鉴权 ----------

#[tokio::test]
async fn highlight_mounted_with_backend_without_compute_flag() {
    let f = fixture(false, None);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "text": "fn f() {}\n", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "有后端无需 --compute 即挂载: {body}");
}

#[tokio::test]
async fn highlight_404_without_backend_even_with_compute_flag() {
    let f = fixture_without_backend(true, None);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "text": "x", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "无后端 --compute 不挂载 highlight: {body}");
    assert!(body["error"].is_string());
}

#[tokio::test]
async fn highlight_requires_bearer_when_token_configured() {
    let f = fixture(true, Some("tok-1"));
    let (status, _) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({ "text": "fn f() {}\n", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        Some("Bearer tok-1"),
        json!({ "text": "fn f() {}\n", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

/// BUG-10 收尾：highlight 响应按 Accept-Encoding: gzip 协商压缩（intervals 可达
/// 十余 MB，浏览器默认携带该头）。仅断言协商生效（header + gzip magic），
/// 压缩本体由 tower-http CompressionLayer 保证。
#[tokio::test]
async fn highlight_response_gzip_when_requested() {
    let _guard = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    let res = f
        .app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/compute/highlight")
                .header("content-type", "application/json")
                .header("accept-encoding", "gzip")
                .body(Body::from(json!({ "text": RUST_SAMPLE, "lang": "rust" }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers().get("content-encoding").unwrap(), "gzip");
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    // gzip magic：1f 8b
    assert_eq!(&bytes[0..2], &[0x1f, 0x8b]);
}

/// 对照：不带 Accept-Encoding: gzip 时响应不压缩（原样 JSON）。
#[tokio::test]
async fn highlight_response_identity_without_gzip_accept() {
    let _guard = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    let res = f
        .app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/compute/highlight")
                .header("content-type", "application/json")
                .body(Body::from(json!({ "text": RUST_SAMPLE, "lang": "rust" }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert!(res.headers().get("content-encoding").is_none());
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    assert_eq!(&bytes[0..1], b"{");
}

// ---------- range 协议（阶段 4 Task 1：服务端按可视区高亮契约） ----------

/// 8 行 rust fixture（0 起行号，wc -l 口径，末行带换行）：line 5 "fn target() {"、
/// line 6 "    let x = 1;"——range 切片后 chunk 内 keyword 偏移可精确预算
/// （fn@0..2、let@18..21）。
const RANGE_SAMPLE: &str = "//! lazy range fixture\nfn a() {}\nfn b() {}\nfn c() {}\nfn d() {}\nfn target() {\n    let x = 1;\n}\n";

/// chunk（line 5 起 3 行，\n join）内的两个 keyword 区间断言（精确 UTF-16 偏移）。
fn assert_chunk_keyword_intervals(body: &Value) {
    let captures: Vec<&str> =
        body["captures"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
    let is_keyword = |ci: u64| {
        let c = captures[ci as usize];
        c == "keyword" || c.starts_with("keyword.")
    };
    let intervals = body["intervals"].as_array().unwrap();
    let has_fn = intervals.iter().any(|iv| {
        let t = iv.as_array().unwrap();
        t[0].as_u64() == Some(0) && t[1].as_u64() == Some(2) && is_keyword(t[2].as_u64().unwrap())
    });
    assert!(has_fn, "chunk 首行 \"fn\" 应有恰在 [0,2) 的 keyword 区间: {body}");
    let has_let = intervals.iter().any(|iv| {
        let t = iv.as_array().unwrap();
        t[0].as_u64() == Some(18) && t[1].as_u64() == Some(21) && is_keyword(t[2].as_u64().unwrap())
    });
    assert!(has_let, "chunk 次行 \"let\" 应有恰在 [18,21) 的 keyword 区间: {body}");
}

/// 用例 1：range 首段 {0,3} → 200、baseLine==0、区间非空。
#[tokio::test]
async fn highlight_range_first_window_baseline_zero() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("win.rs"), RANGE_SAMPLE).unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 3 } }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["baseLine"].as_u64(), Some(0), "首段 baseLine=0: {body}");
    assert!(!body["intervals"].as_array().unwrap().is_empty(), "区间非空: {body}");
}

/// 用例 2：range 中段 {5,3} → 200、baseLine==5、区间相对 chunk 首行
/// （fn@0..2、let@18..21 均落在对应行的 UTF-16 长度内）。
#[tokio::test]
async fn highlight_range_middle_window_offsets_relative_to_chunk() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("win.rs"), RANGE_SAMPLE).unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 5, "lineCount": 3 } }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["baseLine"].as_u64(), Some(5), "baseLine=startLine: {body}");
    assert_chunk_keyword_intervals(&body);
}

/// 用例 3：lineCount 越过文件尾（startLine=末 2 行、lineCount=10）→ 200 截断，
/// 响应与 lineCount=2 的精确请求完全一致（截断语义的行为锚），区间不越 chunk。
#[tokio::test]
async fn highlight_range_overruns_file_tail_truncates() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("win.rs"), RANGE_SAMPLE).unwrap();
    let (status, body) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 6, "lineCount": 10 } }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (status2, body2) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 6, "lineCount": 2 } }),
    )
    .await;
    assert_eq!(status2, StatusCode::OK);
    // 截断语义锚：语义载荷（intervals/captures/baseLine）与精确请求一致。
    // cacheId 是会话校验令牌（键含 range 维度，两种 lineCount 键不同故令牌不同），
    // 不在截断语义比较面内。
    for field in ["intervals", "captures", "baseLine"] {
        assert_eq!(
            body[field], body2[field],
            "越界请求截断后 {field} 应与精确请求一致: {body} vs {body2}"
        );
    }
    assert_ne!(body["cacheId"], body2["cacheId"], "range 键不同 → 会话令牌不同");
    assert_eq!(body["baseLine"].as_u64(), Some(6));
    // chunk = "    let x = 1;\n}"（UTF-16 长 16）：区间不越界
    let utf16_len = "    let x = 1;\n}".encode_utf16().count();
    for iv in body["intervals"].as_array().unwrap() {
        let t = iv.as_array().unwrap();
        assert!(t[1].as_u64().unwrap() <= utf16_len as u64, "区间不越 chunk: {iv}");
    }
}

/// 用例 4：startLine 越界（== 总行数、远超）→ 400 且报实际行数；
/// 边界对照 startLine=末行（7）合法 → 200。
#[tokio::test]
async fn highlight_range_start_line_beyond_eof_400() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("win.rs"), RANGE_SAMPLE).unwrap();
    for start in [8u64, 100] {
        let (status, body) = post_json(
            f.app.clone(),
            "/api/compute/highlight",
            None,
            json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": start, "lineCount": 1 } }),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "startLine={start}: {body}");
        assert!(
            body["error"].as_str().unwrap().contains("8 lines"),
            "错误应携带实际行数: {body}"
        );
    }
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 7, "lineCount": 1 } }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "末行合法: {body}");
    assert_eq!(body["baseLine"].as_u64(), Some(7));
}

/// 用例 5：lineCount=0 → 400；lineCount=5001 → 400；lineCount=5000（上限值，
/// 文件仅 8 行自然截断）→ 200。
#[tokio::test]
async fn highlight_range_line_count_bounds() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("win.rs"), RANGE_SAMPLE).unwrap();
    for line_count in [0u64, 5001] {
        let (status, body) = post_json(
            f.app.clone(),
            "/api/compute/highlight",
            None,
            json!({
                "path": "win.rs", "lang": "rust",
                "range": { "startLine": 0, "lineCount": line_count }
            }),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "lineCount={line_count}: {body}");
        assert!(body["error"].is_string(), "{body}");
    }
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 5000 } }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "上限值 5000 合法（自然截断）: {body}");
    assert_eq!(body["baseLine"].as_u64(), Some(0));
}

/// 用例 6：text 模式带 range → 400（仅 path 模式接受 range）。
#[tokio::test]
async fn highlight_range_with_text_mode_400() {
    let f = fixture(true, None);
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({
            "text": "fn f() {}\n", "lang": "rust",
            "range": { "startLine": 0, "lineCount": 3 }
        }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert!(body["error"].as_str().unwrap().contains("range"), "{body}");
}

/// 用例 7：CRLF 文件 range 的区间与 LF 版本完全一致（归一化口径与整文件路径同源）。
#[tokio::test]
async fn highlight_range_crlf_intervals_match_lf() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    let dir = f._dir.path();
    let lf = "fn a() {\n    let x = 1;\n}\n";
    std::fs::write(dir.join("lf.rs"), lf).unwrap();
    std::fs::write(dir.join("crlf.rs"), lf.replace('\n', "\r\n")).unwrap();
    let (_, lf_body) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({ "path": "lf.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 3 } }),
    )
    .await;
    let (_, crlf_body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "crlf.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 3 } }),
    )
    .await;
    assert!(!lf_body["intervals"].as_array().unwrap().is_empty(), "LF 区间非空（防双空相等）");
    assert_eq!(lf_body["intervals"], crlf_body["intervals"], "CRLF 区间应与 LF 一致");
    assert_eq!(lf_body["captures"], crlf_body["captures"]);
    assert_eq!(lf_body["baseLine"], crlf_body["baseLine"]);
}

/// 用例 8：多字节行（中文 + emoji）range：区间 UTF-16 偏移相对 chunk 换算正确
/// （"fn" 应在 16..18 = 首行 UTF-16 长 15 + 换行 1；字节口径会是 22——锁定单位）。
#[tokio::test]
async fn highlight_range_multibyte_utf16_offsets() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    let src = "let s = \"你好😀\";\nfn g() {}\n";
    std::fs::write(f._dir.path().join("cjk.rs"), src).unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "cjk.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 2 } }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["baseLine"].as_u64(), Some(0));
    let captures: Vec<&str> =
        body["captures"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
    let has_fn = body["intervals"].as_array().unwrap().iter().any(|iv| {
        let t = iv.as_array().unwrap();
        t[0].as_u64() == Some(16)
            && t[1].as_u64() == Some(18)
            && {
                let c = captures[t[2].as_u64().unwrap() as usize];
                c == "keyword" || c.starts_with("keyword.")
            }
    });
    assert!(has_fn, "\"fn\" 应在 chunk UTF-16 偏移 [16,18): {body}");
}

/// 用例 9：无 range 的旧请求 → baseLine==0 且与 text 模式同内容响应完全一致
/// （回归锚：无 range 路径行为不变）。
#[tokio::test]
async fn highlight_without_range_legacy_anchor_base_line_zero() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("win.rs"), RANGE_SAMPLE).unwrap();
    let (status, body) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({ "path": "win.rs", "lang": "rust" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["baseLine"].as_u64(), Some(0), "无 range baseLine=0: {body}");
    let (status2, body2) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "text": RANGE_SAMPLE, "lang": "rust" }),
    )
    .await;
    assert_eq!(status2, StatusCode::OK);
    // 回归锚：path 无 range 与 text 同内容的语义载荷一致。text 模式无缓存条目
    // 不带 cacheId（path 模式带），令牌字段不在语义比较面内。
    for field in ["intervals", "captures", "baseLine"] {
        assert_eq!(
            body[field], body2[field],
            "path 无 range 与 text 同内容 {field} 应一致（回归锚）: {body} vs {body2}"
        );
    }
    assert!(
        body.get("cacheId").is_some(),
        "path 模式完整响应带会话令牌: {body}"
    );
    cache_reset();
}

/// 用例 10：LRU 键含 range 维度——同 range 二次命中缓存，不同 range / 无 range
/// 均不互命中（计数精确断言）。
#[tokio::test]
async fn highlight_range_lru_keyed_by_range_dimension() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("win.rs"), RANGE_SAMPLE).unwrap();
    let range_a = json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 3 } });
    let range_b = json!({ "path": "win.rs", "lang": "rust", "range": { "startLine": 5, "lineCount": 3 } });
    let no_range = json!({ "path": "win.rs", "lang": "rust" });
    let before = cache_stats();

    let (s, first_a) = post_json(f.app.clone(), "/api/compute/highlight", None, range_a.clone()).await;
    assert_eq!(s, StatusCode::OK, "{first_a}");
    let (_, second_a) = post_json(f.app.clone(), "/api/compute/highlight", None, range_a.clone()).await;
    assert_eq!(first_a, second_a, "同 range 二次响应一致（命中缓存）");
    let (s, first_b) = post_json(f.app.clone(), "/api/compute/highlight", None, range_b.clone()).await;
    assert_eq!(s, StatusCode::OK, "不同 range 不得命中 A 的条目: {first_b}");
    let (_, second_b) = post_json(f.app.clone(), "/api/compute/highlight", None, range_b.clone()).await;
    assert_eq!(first_b, second_b);
    let (s, _) = post_json(f.app.clone(), "/api/compute/highlight", None, no_range.clone()).await;
    assert_eq!(s, StatusCode::OK, "无 range 占位键不得命中 range 条目");
    let (_, third_a) = post_json(f.app, "/api/compute/highlight", None, range_a).await;
    assert_eq!(third_a, first_a);

    let (hits, misses) = cache_stats();
    assert_eq!((hits - before.0, misses - before.1), (3, 3), "命中 3 次（A×2、B×1）miss 3 次");
    cache_reset();
}

/// 裁决补充：空文件（0 行）任何 range → 400（含实际行数 0）。
#[tokio::test]
async fn highlight_range_empty_file_400() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("empty.rs"), "").unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "empty.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 3 } }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert!(body["error"].as_str().unwrap().contains("0 lines"), "报实际行数: {body}");
}

/// 平价补充：range 模式非 UTF-8 文件 → 400（与整文件路径的 InvalidData 语义一致，
/// 不因流式读行走 500）。
#[tokio::test]
async fn highlight_range_invalid_utf8_400() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("bin.rs"), b"\xff\xfe\x00bad").unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "bin.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 3 } }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
}

/// 修复轮 1（chunk 字节上限）：minified 单行即超 20MB + range → 413
/// （输入合法但产出过大，不截断——截断会让窗口无声缩水）。
#[tokio::test]
async fn highlight_range_oversize_single_line_413() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    let big = "let x=1;".repeat(20 * 1024 * 1024 / 8 + 1); // 一行 ~20MB+8B，无换行
    std::fs::write(f._dir.path().join("min.rs"), &big).unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "min.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 1 } }),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{body}");
    assert!(body["error"].as_str().unwrap().contains("exceeds"), "{body}");
    cache_reset();
}

/// 修复轮 1（chunk 字节上限）：多行单行合规、累计超 20MB → 413
/// （5015 字节/行 × 5000 行 ≈ 24MB；lineCount=5000 在合法区间内）。
#[tokio::test]
async fn highlight_range_oversize_cumulative_lines_413() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    let line = format!("let s = \"{}\";\n", "x".repeat(5000)); // 5015 字节/行
    std::fs::write(f._dir.path().join("fat.rs"), line.repeat(5000)).unwrap();
    let (status, body) = post_json(
        f.app,
        "/api/compute/highlight",
        None,
        json!({ "path": "fat.rs", "lang": "rust", "range": { "startLine": 0, "lineCount": 5000 } }),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{body}");
    assert!(body["error"].as_str().unwrap().contains("exceeds"), "{body}");
    cache_reset();
}

/// 修复轮 2（字节上限只约束产出窗口，不约束跳行距离）：~26MB 大文件（>20MB
/// 服务端上限，行小而多）深处小窗口正常 200 且 baseLine 正确——这正是
/// 「>20MB 文件懒高亮」的目标行为；对照：同文件无 range 走整文件路径仍 413。
#[tokio::test]
async fn highlight_range_deep_window_on_oversize_file_200() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    let line = "let a = 1; let b = 2; let c = 3; let d = 4;\n"; // 44 字节/行
    let total_lines = 600_000u64; // ~26.4MB
    std::fs::write(f._dir.path().join("deep.rs"), line.repeat(total_lines as usize)).unwrap();
    let (status, body) = post_json(
        f.app.clone(),
        "/api/compute/highlight",
        None,
        json!({
            "path": "deep.rs", "lang": "rust",
            "range": { "startLine": 500_000u64, "lineCount": 10 }
        }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "深窗口不得因跳行距离被拒: {body}");
    assert_eq!(body["baseLine"].as_u64(), Some(500_000), "{body}");
    assert!(!body["intervals"].as_array().unwrap().is_empty(), "区间非空: {body}");
    // 对照：无 range 走整文件路径，文件 > 20MB 仍 413（range 是超限文件唯一服务路径）
    let (status, _) = post_json(f.app, "/api/compute/highlight", None, json!({ "path": "deep.rs", "lang": "rust" })).await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    cache_reset();
}

/// CMP-02/2 会话缓存令牌经 HTTP 层保持：path 首次响应带 cacheId，回传
/// 相同 cacheId 命中缓存返回 `{cached:true, cacheId, baseLine}` 极小帧。
#[tokio::test]
async fn highlight_path_cache_id_returns_minimal_cached_frame() {
    let _serial = serial_lock();
    cache_reset();
    let f = fixture(true, None);
    std::fs::write(f._dir.path().join("memo.rs"), RANGE_SAMPLE).unwrap();
    let body = json!({ "path": "memo.rs", "lang": "rust" });
    let (status, first) = post_json(f.app.clone(), "/api/compute/highlight", None, body.clone()).await;
    assert_eq!(status, StatusCode::OK, "{first}");
    let cache_id = first["cacheId"].as_str().expect("path 响应带 cacheId").to_string();
    assert!(!first["intervals"].as_array().unwrap().is_empty());

    let mut second_req = body.clone();
    second_req["cacheId"] = json!(cache_id);
    let (status, second) = post_json(f.app, "/api/compute/highlight", None, second_req).await;
    assert_eq!(status, StatusCode::OK, "{second}");
    assert_eq!(
        second,
        json!({ "cached": true, "cacheId": cache_id, "baseLine": 0 }),
        "回传一致 cacheId 应得极小确认帧"
    );
    cache_reset();
}
