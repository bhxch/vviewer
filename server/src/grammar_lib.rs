//! grammar 动态库运行时加载器（发布双版本 spec 2026-12-24 §5.6）。
//!
//! 主程序经 `libloading` 加载按 core 许可策略编译的 grammar 动态库，校验
//! C ABI 版本（[`GRAMMAR_ABI_VERSION`] = 1）与四符号（abi_version /
//! supported_languages / highlight / free）后，以 [`GrammarBackend`] 形式
//! 向高亮计算面提供能力。查找优先级：
//!
//! 1. 显式路径（CLI `--grammar-lib` 或 TOML `grammar_lib`，合并 CLI > 文件）；
//! 2. 环境变量 `VV_GRAMMAR_LIB`；
//! 3. 可执行文件同目录候选名（平台规范名 → Cargo 下划线名 → Release 带平台
//!    后缀回退名）。
//!
//! 缺失/加载失败/ABI 不匹配/缺符号：记录日志（含路径与原因）并返回 `None`，
//! 绝不阻断启动（不返回非零退出码）；无库时高亮能力不宣告（spec §5.6）。
//!
//! 本模块 [`HighlightResponse`] 与前端响应结构同形（`{intervals, captures,
//! baseLine}`），独立于 vviewer-core——Task 7 已移除 core 的 tree-sitter
//! 高亮实现，本模块与 `highlight_route` 承载全部高亮计算面。

use std::ffi::{c_char, CStr, CString, OsStr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use serde::{Deserialize, Serialize};

/// grammar 动态库 C ABI 版本：必须与库的 `vv_grammar_abi_version()` 一致。
pub const GRAMMAR_ABI_VERSION: u32 = 1;

/// 高亮响应体：区间三元组（UTF-16 起止偏移 + 捕获名索引，左闭右开）。
/// `baseLine` 沿用现有 JSON 驼峰契约（无 range 的语义下恒 0）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HighlightResponse {
    pub intervals: Vec<[u64; 3]>,
    pub captures: Vec<String>,
    #[serde(rename = "baseLine")]
    pub base_line: u64,
}

/// 高亮后端错误：加载失败或 FFI 错误 envelope 分类（code/message 对应
/// grammar-lib 的 `bad_request` / `payload_too_large` / `internal`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GrammarLibError {
    Load(String),
    BadRequest(String),
    PayloadTooLarge(String),
    Internal(String),
}

impl GrammarLibError {
    /// 稳定错误码（HTTP 映射面：`bad_request`→400、`payload_too_large`→413、
    /// 其余→500）。
    pub fn code(&self) -> &'static str {
        match self {
            Self::Load(_) => "load",
            Self::BadRequest(_) => "bad_request",
            Self::PayloadTooLarge(_) => "payload_too_large",
            Self::Internal(_) => "internal",
        }
    }

    pub fn message(&self) -> &str {
        match self {
            Self::Load(m) | Self::BadRequest(m) | Self::PayloadTooLarge(m) | Self::Internal(m) => m,
        }
    }
}

impl std::fmt::Display for GrammarLibError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code(), self.message())
    }
}

impl std::error::Error for GrammarLibError {}

/// grammar 动态库能力抽象（Task 7 路由/健康消费）。
pub trait GrammarBackend: Send + Sync {
    /// 库宣告的支持语言表（排序；库实现已排序，加载器不重排）。
    fn supported_languages(&self) -> Vec<String>;

    /// 语言是否受支持（默认委托 [`Self::supported_languages`]；真实库实现直接
    /// 读缓存表判定，避免请求热路径每次克隆整份语言表）。
    fn supports(&self, lang: &str) -> bool {
        self.supported_languages().iter().any(|l| l == lang)
    }

    /// 对 `text` 按 `lang` 高亮（UTF-16 偏移区间 + 捕获名表）。
    fn highlight(&self, lang: &str, text: &str) -> Result<HighlightResponse, GrammarLibError>;
}

type AbiVersionFn = unsafe extern "C" fn() -> u32;
type SupportedLanguagesFn = unsafe extern "C" fn() -> *mut c_char;
type HighlightFn = unsafe extern "C" fn(*const c_char) -> *mut c_char;
type FreeFn = unsafe extern "C" fn(*mut c_char);

/// 已加载的 grammar 库：`libloading::Library` 持有 + 四符号函数表。
///
/// 函数指针在加载时从 `Symbol` 拷出（解除 `Symbol` 对 `Library` 的借用），
/// `_library` 字段与函数表同生命周期持有——只要本结构存活，指针即有效。
pub struct LoadedGrammarLib {
    _library: libloading::Library,
    abi_version_fn: AbiVersionFn,
    supported_languages_fn: SupportedLanguagesFn,
    highlight_fn: HighlightFn,
    free_fn: FreeFn,
    /// `supported_languages()` 结果缓存（spec §5.6：启用后缓存为宣告集）。
    languages_cache: OnceLock<Vec<String>>,
}

/// 解析 grammar 库错误 envelope `{"error":{"code","message"}}` → 分类错误；
/// 无 `error` 字段返回 `None`。未知 code 归 [`GrammarLibError::Internal`] 并保留
/// 原 code 前缀，避免丢失诊断信息。
fn error_from_envelope(value: &serde_json::Value) -> Option<GrammarLibError> {
    let err = value.get("error")?;
    let code = err.get("code").and_then(|v| v.as_str()).unwrap_or("internal");
    let message = err
        .get("message")
        .and_then(|v| v.as_str())
        .unwrap_or("grammar library error")
        .to_string();
    Some(match code {
        "bad_request" => GrammarLibError::BadRequest(message),
        "payload_too_large" => GrammarLibError::PayloadTooLarge(message),
        "internal" | "" => GrammarLibError::Internal(message),
        other => GrammarLibError::Internal(format!("{other}: {message}")),
    })
}

impl LoadedGrammarLib {
    /// 加载并校验 C ABI（四符号齐备 + 版本 = [`GRAMMAR_ABI_VERSION`]）。
    ///
    /// 失败返回 [`GrammarLibError::Load`]（原因含符号名/版本差异）；调用方
    /// [`load_grammar_lib`] 负责附路径并告警降级。
    pub fn load(path: &Path) -> Result<Self, GrammarLibError> {
        // SAFETY: 仅按用户配置/候选路径加载动态库；符号签名与 grammar-lib
        // C ABI 一致，ABI 版本与符号缺失均在下方校验。
        let library = unsafe { libloading::Library::new(path) }
            .map_err(|e| GrammarLibError::Load(format!("failed to open shared library: {e}")))?;

        // 先取 ABI 版本函数并校验版本（版本不符视同加载失败，且优先于其余
        // 符号缺失报错——旧 ABI 库可能缺少新符号）。
        let abi_version_fn = unsafe {
            *library
                .get::<AbiVersionFn>(b"vv_grammar_abi_version\0")
                .map_err(|e| {
                    GrammarLibError::Load(format!(
                        "missing symbol vv_grammar_abi_version: {e}"
                    ))
                })?
        };
        // SAFETY: 符号已校验存在且签名匹配 C ABI；调用无参数纯函数。
        let abi = unsafe { abi_version_fn() };
        if abi != GRAMMAR_ABI_VERSION {
            return Err(GrammarLibError::Load(format!(
                "ABI version mismatch: expected {GRAMMAR_ABI_VERSION}, got {abi}"
            )));
        }

        let (supported_languages_fn, highlight_fn, free_fn) = unsafe {
            let supported = *library
                .get::<SupportedLanguagesFn>(b"vv_grammar_supported_languages\0")
                .map_err(|e| {
                    GrammarLibError::Load(format!(
                        "missing symbol vv_grammar_supported_languages: {e}"
                    ))
                })?;
            let highlight = *library
                .get::<HighlightFn>(b"vv_grammar_highlight\0")
                .map_err(|e| {
                    GrammarLibError::Load(format!("missing symbol vv_grammar_highlight: {e}"))
                })?;
            let free = *library
                .get::<FreeFn>(b"vv_grammar_free\0")
                .map_err(|e| {
                    GrammarLibError::Load(format!("missing symbol vv_grammar_free: {e}"))
                })?;
            (supported, highlight, free)
        };

        Ok(Self {
            _library: library,
            abi_version_fn,
            supported_languages_fn,
            highlight_fn,
            free_fn,
            languages_cache: OnceLock::new(),
        })
    }

    /// 校验过的 ABI 版本（恒为 [`GRAMMAR_ABI_VERSION`]）。
    pub fn abi_version(&self) -> u32 {
        // SAFETY: 与加载时校验同一符号，无参数纯函数。
        unsafe { (self.abi_version_fn)() }
    }

    /// 读取并缓存支持语言表。仅成功结果写入缓存：FFI 错误 envelope / 非 UTF-8 /
    /// 非法 JSON 不解码为「永久空表」——告警后返回 `None`（下次调用重试）。
    fn cached_languages(&self) -> Option<&Vec<String>> {
        if let Some(langs) = self.languages_cache.get() {
            return Some(langs);
        }
        // SAFETY: 符号签名匹配 C ABI，无参数调用。
        let ptr = unsafe { (self.supported_languages_fn)() };
        let json = match self.take_ffi_string(ptr) {
            Ok(json) => json,
            Err(e) => {
                tracing::warn!("grammar library vv_grammar_supported_languages failed: {e}");
                return None;
            }
        };
        let value: serde_json::Value = match serde_json::from_str(&json) {
            Ok(value) => value,
            Err(e) => {
                tracing::warn!(
                    "grammar library vv_grammar_supported_languages returned invalid JSON: {e}"
                );
                return None;
            }
        };
        if let Some(err) = error_from_envelope(&value) {
            tracing::warn!("grammar library vv_grammar_supported_languages failed: {err}");
            return None;
        }
        let langs: Vec<String> = match serde_json::from_value(value) {
            Ok(langs) => langs,
            Err(e) => {
                tracing::warn!(
                    "grammar library vv_grammar_supported_languages returned invalid language list: {e}"
                );
                return None;
            }
        };
        // 并发首访竞争时 set 可能失败（另一线程已写入等价表）：取缓存值即可。
        let _ = self.languages_cache.set(langs);
        self.languages_cache.get()
    }

    /// 读取 FFI 返回字符串并成对调用 `vv_grammar_free`（即使非 UTF-8 也释放）。
    fn take_ffi_string(&self, ptr: *mut c_char) -> Result<String, GrammarLibError> {
        if ptr.is_null() {
            return Err(GrammarLibError::Internal(
                "grammar library returned null pointer".into(),
            ));
        }
        // SAFETY: 库契约保证非 null 返回指针指向 NUL 结尾字符串；读取期间库
        // 由 self 持有存活，读取完成立即释放。
        let text = unsafe { CStr::from_ptr(ptr) }.to_str().map(str::to_owned);
        // SAFETY: ptr 来自本库分配且未被释放；vv_grammar_free 对非 null 指针
        // 成对释放，调用后不再使用。
        unsafe { (self.free_fn)(ptr) };
        text.map_err(|e| {
            GrammarLibError::Internal(format!("grammar library returned invalid UTF-8: {e}"))
        })
    }
}

impl GrammarBackend for LoadedGrammarLib {
    fn supported_languages(&self) -> Vec<String> {
        self.cached_languages().cloned().unwrap_or_default()
    }

    fn supports(&self, lang: &str) -> bool {
        self.cached_languages()
            .is_some_and(|langs| langs.iter().any(|l| l == lang))
    }

    fn highlight(&self, lang: &str, text: &str) -> Result<HighlightResponse, GrammarLibError> {
        let req = serde_json::json!({ "lang": lang, "text": text }).to_string();
        // serde_json 序列化将 NUL 转义为 `\u0000`，Err 分支实际不可达；保留为
        // 防御性错误映射（避免未来序列化实现变化引入跨 FFI 截断）。
        let req_c = CString::new(req).map_err(|_| {
            GrammarLibError::BadRequest("highlight request contains NUL byte".into())
        })?;
        // SAFETY: req_c 为 NUL 结尾有效 C 字符串；符号签名匹配 C ABI。
        let ptr = unsafe { (self.highlight_fn)(req_c.as_ptr()) };
        let json = self.take_ffi_string(ptr)?;

        let value: serde_json::Value = serde_json::from_str(&json).map_err(|e| {
            GrammarLibError::Internal(format!("invalid response JSON from grammar library: {e}"))
        })?;
        if let Some(err) = error_from_envelope(&value) {
            return Err(err);
        }
        serde_json::from_value::<HighlightResponse>(value).map_err(|e| {
            GrammarLibError::Internal(format!("invalid highlight response from grammar library: {e}"))
        })
    }
}

/// 平台候选动态库名（按优先级排序）：
/// - Linux：规范连字符名 → Cargo 产物下划线名 → Release 独立资产平台后缀名；
/// - macOS：`.dylib` 对应两变体；
/// - Windows：`vviewer-grammars.dll` / `vviewer_grammars.dll`。
#[cfg(target_os = "linux")]
pub fn candidate_library_names() -> &'static [&'static str] {
    &[
        "libvviewer-grammars.so",
        "libvviewer_grammars.so",
        "libvviewer-grammars-linux-x86_64.so",
    ]
}

#[cfg(target_os = "macos")]
pub fn candidate_library_names() -> &'static [&'static str] {
    &["libvviewer-grammars.dylib", "libvviewer_grammars.dylib"]
}

#[cfg(target_os = "windows")]
pub fn candidate_library_names() -> &'static [&'static str] {
    &["vviewer-grammars.dll", "vviewer_grammars.dll"]
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn candidate_library_names() -> &'static [&'static str] {
    &["libvviewer-grammars.so", "libvviewer_grammars.so"]
}

/// 可执行文件同目录候选路径表（顺序即候选优先级）。
pub fn candidate_paths(exe_dir: &Path) -> Vec<PathBuf> {
    candidate_library_names()
        .iter()
        .map(|name| exe_dir.join(name))
        .collect()
}

/// 纯路径解析（查找优先级）：explicit（CLI/文件）> 环境变量 > `exe_dir` 候选。
///
/// `env_value` 接受任意 [`OsStr`]（调用方用 `var_os` 读取，非 UTF-8 路径按原样
/// 转为 [`PathBuf`]，不静默当作「未设置」回落 `exe_dir`）。环境变量设为空串/
/// 纯空白视为显式配置错误——返回空表（不回落 `exe_dir`），由
/// [`load_grammar_lib`] 告警并返回 `None`。`exe_dir` 为 `None`（无法解析可执行
/// 路径）时跳过候选名阶段，返回空表。
pub fn lookup_paths<S: AsRef<OsStr> + ?Sized>(
    explicit: Option<&Path>,
    env_value: Option<&S>,
    exe_dir: Option<&Path>,
) -> Vec<PathBuf> {
    if let Some(path) = explicit {
        return vec![path.to_path_buf()];
    }
    if let Some(value) = env_value {
        let value: &OsStr = value.as_ref();
        if value.is_empty() || value.to_str().is_some_and(|s| s.trim().is_empty()) {
            return Vec::new();
        }
        return vec![PathBuf::from(value)];
    }
    exe_dir.map(candidate_paths).unwrap_or_default()
}

/// 按 spec §5.6 查找顺序加载 grammar 动态库（启动时调用一次）。
///
/// - explicit（CLI/配置文件）→ 环境变量 `VV_GRAMMAR_LIB` → `exe_dir` 候选名；
///   显式/环境变量路径失败不回退低优先级来源（避免掩盖配置错误）；exe_dir
///   候选逐个尝试（不存在跳过，存在但坏库告警后试下一候选）；`exe_dir` 为
///   `None`（无法解析可执行路径）跳过候选阶段。
/// - 缺失/加载失败/ABI 不匹配/缺符号：记录 info/warn（含路径与原因）并返回
///   `None`，不阻断启动。
pub fn load_grammar_lib<S: AsRef<OsStr> + ?Sized>(
    explicit: Option<&Path>,
    env_value: Option<&S>,
    exe_dir: Option<&Path>,
) -> Option<Arc<dyn GrammarBackend>> {
    let paths = lookup_paths(explicit, env_value, exe_dir);
    if paths.is_empty() {
        if env_value.is_some() {
            tracing::warn!("VV_GRAMMAR_LIB is set but empty; grammar library disabled");
        }
        return None;
    }

    let from_candidate_dir = explicit.is_none() && env_value.is_none();
    let mut tried_existing = false;
    for path in &paths {
        if from_candidate_dir && !path.exists() {
            continue;
        }
        tried_existing = true;
        match LoadedGrammarLib::load(path) {
            Ok(lib) => {
                tracing::info!("grammar library loaded from {}", path.display());
                return Some(Arc::new(lib));
            }
            Err(e) => {
                tracing::warn!(
                    "grammar library at {} failed to load: {}",
                    path.display(),
                    e.message()
                );
            }
        }
    }

    if from_candidate_dir && !tried_existing {
        match exe_dir {
            Some(dir) => tracing::warn!(
                "grammar library not found in {} (searched candidates: {}); highlight compute disabled",
                dir.display(),
                candidate_library_names().join(", ")
            ),
            None => tracing::warn!(
                "grammar library not found (executable directory unavailable; searched candidates: {}); highlight compute disabled",
                candidate_library_names().join(", ")
            ),
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_envelope_maps_codes_and_messages() {
        let bad = serde_json::json!({"error":{"code":"bad_request","message":"bad input"}});
        assert_eq!(error_from_envelope(&bad), Some(GrammarLibError::BadRequest("bad input".into())));
        let large = serde_json::json!({"error":{"code":"payload_too_large","message":"too many"}});
        assert_eq!(
            error_from_envelope(&large),
            Some(GrammarLibError::PayloadTooLarge("too many".into()))
        );
        let internal = serde_json::json!({"error":{"code":"internal","message":"boom"}});
        assert_eq!(error_from_envelope(&internal), Some(GrammarLibError::Internal("boom".into())));
        let empty_code = serde_json::json!({"error":{"code":"","message":"legacy"}});
        assert_eq!(error_from_envelope(&empty_code), Some(GrammarLibError::Internal("legacy".into())));
        let unknown = serde_json::json!({"error":{"code":"weird","message":"odd"}});
        assert_eq!(
            error_from_envelope(&unknown),
            Some(GrammarLibError::Internal("weird: odd".into()))
        );
        let no_message = serde_json::json!({"error":{"code":"bad_request"}});
        assert_eq!(
            error_from_envelope(&no_message),
            Some(GrammarLibError::BadRequest("grammar library error".into()))
        );
        assert_eq!(error_from_envelope(&serde_json::json!({"intervals":[]})), None);
        assert_eq!(error_from_envelope(&serde_json::json!(["rust"])), None);
    }
}
