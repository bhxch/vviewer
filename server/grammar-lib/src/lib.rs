//! vviewer grammar 动态库（发布双版本 spec §5.6）：纯 tree-sitter 高亮引擎 +
//! 版本化 C ABI。
//!
//! 独立于 vviewer-core 的自包含 crate：
//! - build.rs 按 grammars-core-manifest.json（grammar-policy.json 的 core 子集）
//!   源码编译原生 grammar 并生成 grammar_entries.rs；queries 三件套仍来自
//!   `packages/vviewer-highlight/assets/queries`；
//! - 纯函数入口 [`run_highlight`] / [`supported_languages`]；
//! - C ABI（ABI 版本 [`GRAMMAR_ABI_VERSION`] = 1）：
//!   - `vv_grammar_abi_version() -> u32`（常量，主程序加载时校验）
//!   - `vv_grammar_supported_languages() -> *mut c_char`（JSON 字符串数组）
//!   - `vv_grammar_highlight(req_json: *const c_char) -> *mut c_char`
//!     （请求 `{"lang","text"}`；成功为紧凑 JSON `{intervals,captures,baseLine}`，
//!     失败为 `{"error":{"code","message"}}`）
//!   - `vv_grammar_free(ptr: *mut c_char)`（释放上述返回字符串，null 安全）
//!
//! 所有 FFI 返回字符串由 `CString::into_raw` 分配，调用方必须经
//! [`vv_grammar_free`] 释放（`CString::from_raw` 成对，不得跨分配器 free）。
//!
//! 错误 JSON 的 `code` 对应 HTTP 语义（主程序加载器据此映射）：
//! `bad_request` → 400（非法 JSON / 缺字段 / 不支持语言）、
//! `payload_too_large` → 413（区间数超限）、
//! `internal` → 500（查询执行/迭代/序列化失败或 panic）。

mod highlight;
mod queries;

pub use highlight::{run_highlight, HighlightResponse, Utf16Index, MAX_INTERVALS};
pub use queries::{generated_count, is_supported, supported_languages};

use std::ffi::{c_char, CStr, CString};
use std::fmt;

use serde::{Deserialize, Serialize};

/// grammar 动态库 C ABI 版本：主程序加载时必须与此一致（不匹配视同加载失败）。
pub const GRAMMAR_ABI_VERSION: u32 = 1;

/// 自包含错误类型（不依赖 vviewer-core）：稳定 `code` + 可读 `message`。
/// FFI 错误 envelope 为 `{"error":{"code","message"}}`；code 与 HTTP 状态映射
/// 见 crate 文档。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CoreError {
    pub code: &'static str,
    pub message: String,
}

impl CoreError {
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self { code: "bad_request", message: message.into() }
    }

    pub fn payload_too_large(message: impl Into<String>) -> Self {
        Self { code: "payload_too_large", message: message.into() }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self { code: "internal", message: message.into() }
    }
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for CoreError {}

#[derive(Serialize)]
struct ErrorEnvelope<'a> {
    error: &'a CoreError,
}

/// C ABI 错误 JSON：`{"error":{"code","message"}}`。
fn error_json(err: &CoreError) -> String {
    serde_json::to_string(&ErrorEnvelope { error: err }).expect("error envelope serializes")
}

/// 字符串 → 调用方持有的 C 字符串（`CString::into_raw`）。serde_json 输出把
/// 控制字符（含 NUL）转义为 `\uXXXX`，实际不会含 NUL；兜底仍返回合法错误 JSON。
fn into_c_string(json: String) -> *mut c_char {
    match CString::new(json) {
        Ok(s) => s.into_raw(),
        Err(_) => CString::new(error_json(&CoreError::internal("response contains NUL")))
            .expect("static error JSON has no NUL")
            .into_raw(),
    }
}

/// 从 `catch_unwind` 载荷提取可读 panic 消息（`&str` / `String` 两类常见形态）。
fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    if let Some(s) = payload.downcast_ref::<&str>() {
        (*s).to_string()
    } else if let Some(s) = payload.downcast_ref::<String>() {
        s.clone()
    } else {
        "non-string panic payload".to_string()
    }
}

/// 统一 FFI 边界守卫：闭包（含惰性注册表初始化与序列化）内任何 panic 都在此
/// 收敛为 `{"error":{"code":"internal","message":...}}` 紧凑 JSON，绝不跨
/// `extern "C"` 展开导致进程 abort；正常路径序列化为紧凑 JSON。
fn ffi_response<T, F>(f: F) -> *mut c_char
where
    T: Serialize,
    F: FnOnce() -> Result<T, CoreError>,
{
    let json = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| match f() {
        Ok(value) => serde_json::to_string(&value)
            .unwrap_or_else(|e| error_json(&CoreError::internal(format!("序列化响应失败: {e}")))),
        Err(err) => error_json(&err),
    })) {
        Ok(json) => json,
        Err(payload) => error_json(&CoreError::internal(format!(
            "grammar-lib panicked: {}",
            panic_message(&*payload)
        ))),
    };
    into_c_string(json)
}

/// 支持语言表 FFI 包装（可注入闭包供单测模拟 Lazy 初始化 panic）。
fn supported_languages_c<F>(get: F) -> *mut c_char
where
    F: FnOnce() -> Vec<&'static str>,
{
    ffi_response(|| Ok::<_, CoreError>(get()))
}

/// 返回 C ABI 版本号（当前 = [`GRAMMAR_ABI_VERSION`] = 1）。
#[no_mangle]
pub extern "C" fn vv_grammar_abi_version() -> u32 {
    GRAMMAR_ABI_VERSION
}

/// 返回支持语言名的 JSON 字符串数组（排序）；调用方经 [`vv_grammar_free`] 释放。
/// 惰性注册表首次初始化/序列化若 panic，经 [`ffi_response`] 收敛为 `internal`
/// 错误 envelope（不跨 FFI 展开）。
#[no_mangle]
pub extern "C" fn vv_grammar_supported_languages() -> *mut c_char {
    supported_languages_c(supported_languages)
}

#[derive(Deserialize)]
struct HighlightRequestJson {
    #[serde(default)]
    lang: Option<String>,
    #[serde(default)]
    text: Option<String>,
}

/// C 字符串请求 → 纯函数高亮（null 指针 / 非 UTF-8 / 非法 JSON / 缺字段均为
/// `bad_request` 错误，不 panic）。
fn highlight_from_c(req_json: *const c_char) -> Result<HighlightResponse, CoreError> {
    if req_json.is_null() {
        return Err(CoreError::bad_request("request pointer is null"));
    }
    // SAFETY: 调用方契约要求非 null 指针指向 NUL 结尾的有效 C 字符串。
    let raw = unsafe { CStr::from_ptr(req_json) };
    let req_str = raw
        .to_str()
        .map_err(|_| CoreError::bad_request("request is not valid UTF-8"))?;
    let req: HighlightRequestJson = serde_json::from_str(req_str)
        .map_err(|e| CoreError::bad_request(format!("invalid request JSON: {e}")))?;
    let lang = req
        .lang
        .as_deref()
        .filter(|l| !l.is_empty())
        .ok_or_else(|| CoreError::bad_request("missing lang"))?;
    let text = req.text.ok_or_else(|| CoreError::bad_request("missing text"))?;
    run_highlight(lang, &text)
}

/// 高亮请求入口：`req_json` 为 `{"lang":"...","text":"..."}` 的 C 字符串。
/// 成功返回紧凑 JSON `{intervals,captures,baseLine}`，失败返回
/// `{"error":{"code","message"}}`；返回指针经 [`vv_grammar_free`] 释放。
/// 内部 panic 由 [`ffi_response`] 捕获并转成 `internal` 错误（不跨 FFI 边界展开）。
#[no_mangle]
pub extern "C" fn vv_grammar_highlight(req_json: *const c_char) -> *mut c_char {
    ffi_response(|| highlight_from_c(req_json))
}

/// 释放本库返回的字符串（[`vv_grammar_supported_languages`] /
/// [`vv_grammar_highlight`]）；`ptr` 为 null 时为空操作。指针必须来自本库且
/// 未被重复释放。
///
/// `not_unsafe_ptr_arg_deref` 面向安全 Rust 误传裸指针的 API；本函数是 C ABI
/// 导出（null 安全 + 入参契约文档化），保持 safe `extern "C"` 签名与其余符号
/// 一致（C 侧与函数表加载方无差别使用）。
#[allow(clippy::not_unsafe_ptr_arg_deref)]
#[no_mangle]
pub extern "C" fn vv_grammar_free(ptr: *mut c_char) {
    if !ptr.is_null() {
        // SAFETY: 入参契约要求 ptr 为 into_c_string 返回且尚未释放的指针。
        unsafe {
            drop(CString::from_raw(ptr));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use std::ffi::{CStr, CString};

    const RUST_SAMPLE: &str = "// 示例：emoji 😀 与中文混排\nfn main() {\n    let msg = \"你好 world 😀\";\n    println!(\"{msg}\");\n}\n";

    /// 读取 FFI 返回字符串并释放（malloc/free 成对）。
    fn ffi_string(ptr: *mut std::ffi::c_char) -> String {
        assert!(!ptr.is_null(), "FFI 返回指针不应为空");
        let owned = unsafe { CStr::from_ptr(ptr) }.to_str().expect("FFI 输出应为 UTF-8").to_owned();
        vv_grammar_free(ptr);
        owned
    }

    #[test]
    fn abi_version_is_1() {
        assert_eq!(vv_grammar_abi_version(), 1);
    }

    #[test]
    fn supported_languages_excludes_copyleft() {
        let langs = supported_languages();
        // §5.1 策略中 class != core 的语言不得进入 grammar 库（含 4 个点名的 copyleft）
        for banned in [
            "blueprint", "drools", "gas", "groovy", "hare", "jinja2", "jq", "nginx", "prolog",
            "slint", "spade", "vala",
        ] {
            assert!(!langs.contains(&banned), "非 core grammar 不应进入 grammar 库: {banned}");
        }
        assert!(langs.contains(&"rust"), "core grammar 应注册");
        let mut sorted = langs.clone();
        sorted.sort_unstable();
        assert_eq!(langs, sorted, "supported_languages 应排序");
        let ffi: Value =
            serde_json::from_str(&ffi_string(vv_grammar_supported_languages())).expect("FFI JSON 数组");
        let ffi_list: Vec<&str> =
            ffi.as_array().expect("JSON 数组").iter().map(|v| v.as_str().expect("字符串")).collect();
        assert_eq!(ffi_list, langs, "FFI 与纯函数语言表一致");
    }

    #[test]
    fn highlight_rust_returns_intervals() {
        let resp = run_highlight("rust", RUST_SAMPLE).expect("rust 高亮应成功");
        assert!(!resp.intervals.is_empty(), "区间非空");
        assert!(!resp.captures.is_empty(), "捕获表非空");
        assert_eq!(resp.base_line, 0, "无 range 时 baseLine=0");
        let has_keyword =
            resp.captures.iter().any(|c| c == "keyword" || c.starts_with("keyword."));
        assert!(has_keyword, "应含 keyword 类捕获: {:?}", resp.captures);
        let utf16_len = RUST_SAMPLE.encode_utf16().count() as u64;
        for &[s, e, ci] in &resp.intervals {
            assert!(s < e, "左闭右开非空: {s},{e}");
            assert!(e <= utf16_len, "UTF-16 偏移不越界: {e} > {utf16_len}");
            assert!((ci as usize) < resp.captures.len(), "捕获索引越界: {ci}");
        }
        let err = run_highlight("drools", "x").unwrap_err();
        assert_eq!(err.code, "bad_request");
        assert!(err.message.contains("unsupported language"), "错误消息: {}", err.message);
        // 纯函数在注册表初始化后仍返回 &'static str
        let _: &'static str = supported_languages()[0];
    }

    #[test]
    fn ffi_roundtrip_json() {
        // supported_languages：JSON 字符串数组
        let langs: Value =
            serde_json::from_str(&ffi_string(vv_grammar_supported_languages())).expect("JSON 数组");
        assert!(langs.is_array() && !langs.as_array().unwrap().is_empty());
        assert!(langs.as_array().unwrap().iter().any(|v| v == "rust"));

        // 成功请求：紧凑 JSON，形状 {intervals,captures,baseLine}，与纯函数结果一致
        let req = CString::new(
            serde_json::json!({ "lang": "rust", "text": RUST_SAMPLE }).to_string(),
        )
        .unwrap();
        let body = ffi_string(vv_grammar_highlight(req.as_ptr()));
        assert!(!body.contains('\n'), "响应应为紧凑 JSON: {body}");
        let raw: Value = serde_json::from_str(&body).expect("响应 JSON");
        assert_eq!(raw["baseLine"], 0);
        assert!(raw["intervals"].is_array() && raw["captures"].is_array());
        let parsed: HighlightResponse = serde_json::from_str(&body).expect("HighlightResponse");
        assert_eq!(parsed, run_highlight("rust", RUST_SAMPLE).unwrap());

        // 错误 envelope：未知语言
        let req = CString::new(r#"{"lang":"drools","text":"x"}"#).unwrap();
        let err: Value =
            serde_json::from_str(&ffi_string(vv_grammar_highlight(req.as_ptr()))).unwrap();
        assert_eq!(err["error"]["code"], "bad_request");
        assert!(err["error"]["message"].as_str().unwrap().contains("unsupported language"));

        // 错误 envelope：非法 JSON / 缺字段 / 类型错 / 空 lang
        for bad in [
            "{not json",
            r#"{"text":"x"}"#,
            r#"{"lang":"rust"}"#,
            r#"{"lang":"rust","text":null}"#,
            r#"{"lang":123,"text":"x"}"#,
            r#"{"lang":"","text":"x"}"#,
        ] {
            let req = CString::new(bad).unwrap();
            let err: Value =
                serde_json::from_str(&ffi_string(vv_grammar_highlight(req.as_ptr()))).unwrap();
            assert_eq!(err["error"]["code"], "bad_request", "输入: {bad}");
            assert!(err["error"]["message"].as_str().is_some());
        }
        // 非 UTF-8 C 字符串：bad_request（不 panic）
        let invalid_utf8 = CString::new(vec![0xffu8, 0xfe]).unwrap();
        let err: Value =
            serde_json::from_str(&ffi_string(vv_grammar_highlight(invalid_utf8.as_ptr()))).unwrap();
        assert_eq!(err["error"]["code"], "bad_request");
        assert!(err["error"]["message"].as_str().unwrap().contains("UTF-8"));
        // null 指针：bad_request（不 panic）
        let err: Value =
            serde_json::from_str(&ffi_string(vv_grammar_highlight(std::ptr::null()))).unwrap();
        assert_eq!(err["error"]["code"], "bad_request");

        // null free 安全
        vv_grammar_free(std::ptr::null_mut());
    }

    /// vv_grammar_supported_languages 的 panic 守卫：惰性注册表初始化若意外
    /// panic，不得跨 extern "C" 展开或毒化调用方，须收敛为 `internal` 错误
    /// envelope；`&str` 与 `String` 两种 panic 载荷均保留消息。
    #[test]
    fn supported_languages_ffi_panic_is_contained() {
        let ptr = supported_languages_c(|| -> Vec<&'static str> {
            panic!("simulated lazy init failure")
        });
        let value: Value = serde_json::from_str(&ffi_string(ptr)).expect("panic 守卫应返回 JSON");
        assert_eq!(value["error"]["code"], "internal");
        assert!(
            value["error"]["message"]
                .as_str()
                .expect("message")
                .contains("simulated lazy init failure"),
            "panic 消息应保留: {value}"
        );

        let ptr = supported_languages_c(|| -> Vec<&'static str> {
            panic!("{}", String::from("owned panic payload"))
        });
        let value: Value =
            serde_json::from_str(&ffi_string(ptr)).expect("panic 守卫应返回 JSON");
        assert_eq!(value["error"]["code"], "internal");
        assert!(
            value["error"]["message"]
                .as_str()
                .expect("message")
                .contains("owned panic payload"),
            "String 载荷消息应保留: {value}"
        );

        // 正常路径不受守卫影响：符号返回 JSON 数组
        let langs: Value =
            serde_json::from_str(&ffi_string(vv_grammar_supported_languages())).expect("JSON 数组");
        assert!(langs.as_array().expect("数组").iter().any(|v| v == "rust"));
    }
}
