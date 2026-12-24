#![cfg(feature = "native")]
// serial() 是真实库用例的进程级串行闸：std MutexGuard 有意贯穿用例全程
// （#[tokio::test] current_thread runtime，无跨线程 yield 风险）。
#![allow(clippy::await_holding_lock)]
//! Task 7：真实 grammar 动态库端到端断言（`VV_GRAMMAR_LIB` 环境变量门控）。
//!
//! 环境变量未设置/为空时各用例早退跳过（CI 默认不要求预构建 cdylib）；设置
//! `VV_GRAMMAR_LIB=<cdylib 路径>` 时加载真实库并断言：
//! - C ABI 版本/四符号加载成功（`LoadedGrammarLib::load` + `abi_version`）；
//! - `supported_languages` 与 `vviewer_grammars` crate 完全一致；
//! - `highlight` 输出与 crate 纯函数一致、错误 envelope 一致；
//! - 真实后端经 HTTP 路由（health 宣告 + highlight 200/400）；
//! - java 高亮、html→js 注入、djot 最小输入（BUG-33 回归）在真实库保持。
//!
//! 真实库 `Lazy` 注册表首次初始化成本高（debug 构建约数十秒）且两套副本
//! （cdylib / rlib）各自初始化：用例经进程级互斥串行并共享 `OnceLock` 实例，
//! 避免并发首访交叉等待。

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

use axum::body::Body;
use axum::http::{Request, StatusCode};
use serde_json::Value;
use tower::ServiceExt;

use vviewer::grammar_lib::{
    GrammarBackend, GrammarLibError, HighlightResponse, LoadedGrammarLib, GRAMMAR_ABI_VERSION,
};
use vviewer::state::AppState;

const RUST_SAMPLE: &str = r#"//! 示例源码：中文注释与 emoji 😀 混排
fn main() {
    let msg = "你好 world 😀";
    println!("{msg}");
}
"#;

static REAL_LIB: OnceLock<Option<Arc<LoadedGrammarLib>>> = OnceLock::new();

fn real_lib() -> Option<Arc<LoadedGrammarLib>> {
    REAL_LIB
        .get_or_init(|| {
            let path = std::env::var("VV_GRAMMAR_LIB").ok()?;
            if path.trim().is_empty() {
                return None;
            }
            let lib = LoadedGrammarLib::load(Path::new(&path))
                .unwrap_or_else(|e| panic!("VV_GRAMMAR_LIB={path} 加载失败: {e}"));
            Some(Arc::new(lib))
        })
        .clone()
}

/// 真实库两套副本的 Lazy 初始化不可交叉等待：用例串行执行。
fn serial() -> MutexGuard<'static, ()> {
    static SERIAL: Mutex<()> = Mutex::new(());
    SERIAL.lock().unwrap_or_else(|p| p.into_inner())
}

fn sorted_crate_languages() -> Vec<String> {
    let mut langs: Vec<String> =
        vviewer_grammars::supported_languages().into_iter().map(str::to_string).collect();
    langs.sort_unstable();
    langs
}

#[test]
fn real_library_abi_and_languages_match_crate() {
    let _guard = serial();
    let Some(lib) = real_lib() else {
        eprintln!("VV_GRAMMAR_LIB 未设置：跳过真实 grammar 库用例");
        return;
    };
    assert_eq!(lib.abi_version(), GRAMMAR_ABI_VERSION, "ABI 版本应为 1");
    let langs = lib.supported_languages();
    assert_eq!(langs, sorted_crate_languages(), "FFI 语言表应与 grammar-lib crate 一致");
    let mut sorted = langs.clone();
    sorted.sort_unstable();
    assert_eq!(langs, sorted, "supported_languages 应已排序");
    assert!(langs.iter().any(|l| l == "rust"), "core 集应包含 rust");
    assert!(!langs.iter().any(|l| l == "drools"), "非 core/GPL 语法不得进入库");
}

#[test]
fn real_library_highlight_matches_crate_and_error_envelope() {
    let _guard = serial();
    let Some(lib) = real_lib() else {
        eprintln!("VV_GRAMMAR_LIB 未设置：跳过真实 grammar 库用例");
        return;
    };
    let ffi = lib.highlight("rust", RUST_SAMPLE).expect("rust 高亮应成功");
    let direct = vviewer_grammars::run_highlight("rust", RUST_SAMPLE).expect("crate rust 高亮");
    assert_eq!(ffi.intervals, direct.intervals, "区间应与 grammar-lib crate 一致");
    assert_eq!(ffi.captures, direct.captures, "捕获表应与 crate 一致");
    assert_eq!(ffi.base_line, direct.base_line, "baseLine 应与 crate 一致");
    assert!(!ffi.intervals.is_empty());
    assert!(
        ffi.captures.iter().any(|c| c == "keyword" || c.starts_with("keyword.")),
        "应含 keyword 类捕获: {:?}",
        ffi.captures
    );
    let utf16_len = RUST_SAMPLE.encode_utf16().count() as u64;
    for &[s, e, ci] in &ffi.intervals {
        assert!(s < e && e <= utf16_len, "UTF-16 区间合法: {s},{e} <= {utf16_len}");
        assert!((ci as usize) < ffi.captures.len(), "捕获索引越界: {ci}");
    }

    let err = lib.highlight("drools", "x").unwrap_err();
    match err {
        GrammarLibError::BadRequest(msg) => {
            assert!(msg.contains("unsupported language"), "错误消息应含 unsupported language: {msg}")
        }
        other => panic!("未知语言应为 BadRequest，实际: {other:?}"),
    }
    let crate_err = vviewer_grammars::run_highlight("drools", "x").unwrap_err();
    assert_eq!(crate_err.code, "bad_request", "crate 错误码应与 FFI envelope 同源");
}

#[test]
fn real_library_preserves_java_and_html_injection() {
    let _guard = serial();
    let Some(lib) = real_lib() else {
        eprintln!("VV_GRAMMAR_LIB 未设置：跳过真实 grammar 库用例");
        return;
    };
    let java = lib.highlight("java", "class A { int x = 1; }").expect("java 高亮");
    assert!(!java.intervals.is_empty(), "java 应产出区间");

    let with_js = "<html><body><script>let x = 1;</script></body></html>";
    let without_js = "<html><body><p>plain</p></body></html>";
    let n1 = lib.highlight("html", with_js).expect("html 高亮").intervals.len();
    let n2 = lib.highlight("html", without_js).expect("html 高亮").intervals.len();
    assert!(n1 > n2, "html→js 注入后区间应更多: {n1} vs {n2}");
}

/// BUG-33 回归守卫（djot C 外部扫描器 -O2 UB）：最小输入经真实动态库均正常返回。
/// CI e2e-prep（17 语 partial 集）按本测试名筛选执行；djot 不在当前构建集时跳过。
#[test]
fn real_library_djot_minimal_inputs_do_not_crash() {
    let _guard = serial();
    let Some(lib) = real_lib() else {
        eprintln!("VV_GRAMMAR_LIB 未设置：跳过真实 grammar 库用例");
        return;
    };
    if !lib.supported_languages().iter().any(|l| l == "djot") {
        eprintln!("djot 不在当前 grammar 库集（partial 构建）：跳过 BUG-33 守卫");
        return;
    }
    for text in ["# Heading\n", "text **bold**\n", "`code`\n", "x\n", "Heading\n"] {
        let resp = lib.highlight("djot", text).unwrap_or_else(|e| panic!("djot {text:?}: {e}"));
        assert_eq!(resp.base_line, 0, "djot 整文本 baseLine 应为 0");
    }
}

#[tokio::test]
async fn real_library_backend_serves_health_and_highlight_over_http() {
    let _guard = serial();
    let Some(lib) = real_lib() else {
        eprintln!("VV_GRAMMAR_LIB 未设置：跳过真实 grammar 库用例");
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let backend: Arc<dyn GrammarBackend> = lib.clone();
    let state = AppState::new(dir.path().to_path_buf(), None, None, false, None)
        .with_grammar_backend(Some(backend));
    let app = vviewer::build_router(state);

    let res = app
        .clone()
        .oneshot(Request::builder().uri("/api/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let health: Value = serde_json::from_slice(&bytes).unwrap();
    let caps = health["capabilities"].as_array().unwrap();
    assert!(caps.iter().any(|c| c == "compute-highlight"), "caps={caps:?}");
    let langs: Vec<String> = health["computeLanguages"]
        .as_array()
        .expect("computeLanguages")
        .iter()
        .map(|v| v.as_str().unwrap().to_string())
        .collect();
    assert_eq!(langs, sorted_crate_languages());

    let req = |lang: &str| {
        Request::builder()
            .method("POST")
            .uri("/api/compute/highlight")
            .header("content-type", "application/json")
            .body(Body::from(
                serde_json::json!({ "text": RUST_SAMPLE, "lang": lang }).to_string(),
            ))
            .unwrap()
    };
    let res = app.clone().oneshot(req("rust")).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    let expected: HighlightResponse = lib.highlight("rust", RUST_SAMPLE).unwrap();
    assert_eq!(body["intervals"], serde_json::to_value(&expected.intervals).unwrap());
    assert_eq!(body["captures"], serde_json::to_value(&expected.captures).unwrap());
    assert_eq!(body["baseLine"], 0);

    let res = app.oneshot(req("drools")).await.unwrap();
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert!(
        body["error"].as_str().unwrap().contains("unsupported language"),
        "未知语言应 400 unsupported: {body}"
    );
}
