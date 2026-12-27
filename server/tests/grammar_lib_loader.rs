//! Task 6：grammar 动态库加载器候选查找/失败语义与 CLI/配置入口。
//!
//! 不依赖真实 grammar cdylib：候选路径与优先级走纯函数；加载失败路径用不存在
//! 路径/非法文件覆盖；真实库端到端在 Task 7 `grammar_lib_real.rs`。
#![cfg(feature = "native")]

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use vviewer::assembly::ServeArgs;
use vviewer::config::{load_file_config, resolve_config};
use vviewer::grammar_lib::{
    candidate_paths, load_grammar_lib, lookup_paths, GrammarBackend, GrammarLibError,
    HighlightResponse, LoadedGrammarLib, GRAMMAR_ABI_VERSION,
};

#[test]
fn candidate_names_priority_and_source_precedence() {
    let dir = Path::new("/opt/vviewer");
    #[cfg(target_os = "linux")]
    {
        let names: Vec<String> = candidate_paths(dir)
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            names,
            vec![
                "libvviewer-grammars.so",
                "libvviewer_grammars.so",
                "libvviewer-grammars-linux-x86_64.so",
            ],
            "Linux 候选顺序：规范连字符名 → Cargo 下划线名 → 带平台后缀回退名"
        );
        assert!(candidate_paths(dir).iter().all(|p| p.parent() == Some(dir)));
    }
    #[cfg(target_os = "macos")]
    {
        let names: Vec<String> = candidate_paths(dir)
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            names,
            vec!["libvviewer-grammars.dylib", "libvviewer_grammars.dylib"]
        );
    }
    #[cfg(target_os = "windows")]
    {
        let names: Vec<String> = candidate_paths(dir)
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["vviewer-grammars.dll", "vviewer_grammars.dll"]);
    }

    // explicit（CLI/文件）> env > exe_dir 候选（环境变量空/空白不参与查找）
    let explicit = Path::new("/explicit/libgrammar.so");
    assert_eq!(
        lookup_paths(Some(explicit), Some("/env/libgrammar.so"), Some(dir)),
        vec![explicit.to_path_buf()]
    );
    assert_eq!(
        lookup_paths(None, Some("/env/libgrammar.so"), Some(dir)),
        vec![PathBuf::from("/env/libgrammar.so")]
    );
    assert_eq!(lookup_paths(None, None::<&str>, Some(dir)), candidate_paths(dir));
    assert!(lookup_paths(None, Some(""), Some(dir)).is_empty());
    assert!(lookup_paths(None, Some("   "), Some(dir)).is_empty());
}

#[test]
fn missing_explicit_path_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("does-not-exist.so");
    assert!(load_grammar_lib(Some(&missing), None::<&str>, Some(dir.path())).is_none());
    // explicit 失败不回退 env/exe_dir
    assert!(
        load_grammar_lib(Some(&missing), Some("/env/libgrammar.so"), Some(dir.path())).is_none()
    );
}

#[test]
fn empty_env_value_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    assert!(load_grammar_lib(None, Some(""), Some(dir.path())).is_none());
    assert!(load_grammar_lib(None, Some("  \t "), Some(dir.path())).is_none());
}

#[test]
fn bad_env_path_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    let bad = dir.path().join("wrong/libgrammar.so");
    assert!(load_grammar_lib(None, Some(bad.to_string_lossy().as_ref()), Some(dir.path())).is_none());
}

#[test]
fn no_candidates_in_exe_dir_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    assert!(load_grammar_lib(None, None::<&str>, Some(dir.path())).is_none());
}

#[test]
fn missing_exe_dir_skips_candidates_but_keeps_explicit_and_env() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("does-not-exist.so");
    // exe_dir 缺失（current_exe 失败场景）：不回落 cwd，候选阶段直接跳过
    assert!(lookup_paths(None, None::<&str>, None).is_empty());
    assert!(load_grammar_lib(None, None::<&str>, None).is_none());
    // 显式与环境变量路径仍按原优先级生效
    assert_eq!(
        lookup_paths(Some(&missing), Some("/env/libgrammar.so"), None),
        vec![missing.clone()]
    );
    assert_eq!(
        lookup_paths(None, Some("/env/libgrammar.so"), None),
        vec![PathBuf::from("/env/libgrammar.so")]
    );
    assert!(load_grammar_lib(Some(&missing), None::<&str>, None).is_none());
    assert!(load_grammar_lib(None, Some(missing.to_string_lossy().as_ref()), None).is_none());
}

/// VV_GRAMMAR_LIB 用 var_os 读取：非 UTF-8 路径按原样进入候选路径，不被静默
/// 当作「未设置」而回落 exe_dir 候选。
#[cfg(unix)]
#[test]
fn non_utf8_env_value_is_preserved_as_path() {
    use std::ffi::OsString;
    use std::os::unix::ffi::OsStringExt;
    let raw = OsString::from_vec(vec![b'/', b't', b'm', b'p', b'/', 0xff, b'.', b's', b'o']);
    let paths = lookup_paths(None, Some(raw.as_os_str()), Some(Path::new("/opt/exe")));
    assert_eq!(paths, vec![PathBuf::from(&raw)]);
    // 非 UTF-8 路径加载失败返回 None，且没有回退 exe_dir 候选
    assert!(load_grammar_lib(None, Some(raw.as_os_str()), Some(Path::new("/opt/exe"))).is_none());
}

#[test]
fn invalid_library_file_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    // 按候选顺序放入非法文件：加载失败只告警返回 None，不 panic
    std::fs::write(dir.path().join("libvviewer-grammars.so"), b"not a shared library").unwrap();
    assert!(load_grammar_lib(None, None::<&str>, Some(dir.path())).is_none());
}

// ---------- CLI/配置入口（--grammar-lib / TOML grammar_lib：CLI > 文件；
// 合并产物作为显式路径优先于 env 与同目录候选） ----------

fn serve_args(root: PathBuf, grammar_lib: Option<PathBuf>) -> ServeArgs {
    ServeArgs {
        root: vec![root],
        web_dist: None,
        port: None,
        emit_ready_line: false,
        token: None,
        token_gen: false,
        allow_lan: false,
        hidden: false,
        cors_origin: None,
        compute: false,
        log_file: None,
        grammar_lib,
        kroki_host: None,
    }
}

#[test]
fn config_grammar_lib_parses_and_merges_cli_over_file() {
    let dir = tempfile::tempdir().unwrap();
    let cfg_path = dir.path().join("config.toml");
    std::fs::write(
        &cfg_path,
        "root = [\"/tmp\"]\ngrammar_lib = \"/from-file/libgrammar.so\"\n",
    )
    .unwrap();
    let file = load_file_config(&cfg_path).unwrap();
    assert_eq!(file.grammar_lib.as_deref(), Some("/from-file/libgrammar.so"));

    // CLI 显式值覆盖文件值
    let resolved = resolve_config(
        serve_args(dir.path().to_path_buf(), Some(PathBuf::from("/from-cli/libgrammar.so"))),
        Some(file.clone()),
    )
    .unwrap();
    assert_eq!(
        resolved.grammar_lib.as_deref(),
        Some(Path::new("/from-cli/libgrammar.so"))
    );

    // CLI 未给出时采用文件值
    let resolved = resolve_config(
        serve_args(dir.path().to_path_buf(), None),
        Some(file),
    )
    .unwrap();
    assert_eq!(
        resolved.grammar_lib.as_deref(),
        Some(Path::new("/from-file/libgrammar.so"))
    );

    // CLI/文件都缺省 → None（由加载器再查 VV_GRAMMAR_LIB 与 exe_dir）
    let resolved = resolve_config(serve_args(dir.path().to_path_buf(), None), None).unwrap();
    assert_eq!(resolved.grammar_lib, None);
}

// ---------- fixture cdylib：ABI/符号校验与响应解析（rustc 现场编译最小 C ABI） ----------

fn fixture_dir() -> &'static tempfile::TempDir {
    static DIR: OnceLock<tempfile::TempDir> = OnceLock::new();
    DIR.get_or_init(|| tempfile::tempdir().expect("fixture tempdir"))
}

/// 用当前工具链 rustc 把最小 C ABI 源码编译为 cdylib（不依赖嵌套 cargo/外部
/// 编译器；产物落在进程级 tempdir，随测试进程退出回收）。
fn compile_fixture(name: &str, source: &str) -> PathBuf {
    let dir = fixture_dir();
    let ext = if cfg!(target_os = "windows") {
        "dll"
    } else if cfg!(target_os = "macos") {
        "dylib"
    } else {
        "so"
    };
    let src = dir.path().join(format!("{name}.rs"));
    let out = dir.path().join(format!("{name}.{ext}"));
    std::fs::write(&src, source).expect("write fixture source");
    let rustc = std::env::var_os("RUSTC").unwrap_or_else(|| "rustc".into());
    let status = std::process::Command::new(rustc)
        .args(["--edition=2021", "--crate-type=cdylib", "--crate-name", name, "-C", "opt-level=0", "-o"])
        .arg(&out)
        .arg(&src)
        .status()
        .expect("spawn rustc for grammar fixture");
    assert!(status.success(), "rustc 编译 fixture {name} 失败");
    out
}

fn full_fixture() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| {
        compile_fixture(
            "vv_fixture_full",
            r##"
use std::ffi::{c_char, CStr, CString};

fn leak(s: &str) -> *mut c_char {
    CString::new(s).unwrap().into_raw()
}

#[no_mangle]
pub extern "C" fn vv_grammar_abi_version() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn vv_grammar_supported_languages() -> *mut c_char {
    leak(r#"["rust","python"]"#)
}

#[no_mangle]
pub extern "C" fn vv_grammar_highlight(req: *const c_char) -> *mut c_char {
    let text = if req.is_null() {
        ""
    } else {
        unsafe { CStr::from_ptr(req) }.to_str().unwrap_or("")
    };
    if text.contains("\"null-ptr\"") {
        return std::ptr::null_mut();
    }
    if text.contains("\"err-bad\"") {
        return leak(r#"{"error":{"code":"bad_request","message":"bad input"}}"#);
    }
    if text.contains("\"err-large\"") {
        return leak(r#"{"error":{"code":"payload_too_large","message":"too many intervals"}}"#);
    }
    if text.contains("\"err-internal\"") {
        return leak(r#"{"error":{"code":"internal","message":"boom"}}"#);
    }
    if text.contains("\"err-other\"") {
        return leak(r#"{"error":{"code":"weird","message":"odd"}}"#);
    }
    if text.contains("\"invalid-json\"") {
        return leak("not json");
    }
    if text.contains("\"bad-shape\"") {
        return leak(r#"{"intervals":"oops"}"#);
    }
    leak(r#"{"intervals":[[0,2,0]],"captures":["keyword"],"baseLine":3}"#)
}

#[no_mangle]
pub extern "C" fn vv_grammar_free(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe { drop(CString::from_raw(ptr)); }
    }
}
"##,
        )
    })
}

fn flaky_fixture() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| {
        compile_fixture(
            "vv_fixture_flaky",
            r##"
use std::ffi::{c_char, CString};
use std::sync::atomic::{AtomicUsize, Ordering};

static CALLS: AtomicUsize = AtomicUsize::new(0);

fn leak(s: &str) -> *mut c_char {
    CString::new(s).unwrap().into_raw()
}

#[no_mangle]
pub extern "C" fn vv_grammar_abi_version() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn vv_grammar_supported_languages() -> *mut c_char {
    match CALLS.fetch_add(1, Ordering::SeqCst) {
        0 => leak(r#"{"error":{"code":"internal","message":"transient failure"}}"#),
        1 => leak(r#"["rust"]"#),
        _ => leak(r#"["python","java"]"#),
    }
}

#[no_mangle]
pub extern "C" fn vv_grammar_highlight(_req: *const c_char) -> *mut c_char {
    leak(r#"{"error":{"code":"internal","message":"unused"}}"#)
}

#[no_mangle]
pub extern "C" fn vv_grammar_free(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe { drop(CString::from_raw(ptr)); }
    }
}
"##,
        )
    })
}

#[test]
fn fixture_abi_mismatch_is_load_error() {
    let path = compile_fixture(
        "vv_fixture_abi2",
        r#"
#[no_mangle]
pub extern "C" fn vv_grammar_abi_version() -> u32 { 2 }
"#,
    );
    let err = LoadedGrammarLib::load(&path).err().expect("ABI 版本不符应加载失败");
    assert_eq!(err.code(), "load");
    match err {
        GrammarLibError::Load(msg) => {
            assert!(msg.contains("ABI version mismatch"), "{msg}");
            assert!(msg.contains("expected 1, got 2"), "{msg}");
        }
        other => panic!("应为 Load，实际: {other:?}"),
    }
}

#[test]
fn fixture_missing_symbol_is_load_error() {
    let path = compile_fixture(
        "vv_fixture_missing_highlight",
        r#"
use std::ffi::{c_char, CString};
fn leak(s: &str) -> *mut c_char { CString::new(s).unwrap().into_raw() }
#[no_mangle]
pub extern "C" fn vv_grammar_abi_version() -> u32 { 1 }
#[no_mangle]
pub extern "C" fn vv_grammar_supported_languages() -> *mut c_char { leak("[]") }
#[no_mangle]
pub extern "C" fn vv_grammar_free(ptr: *mut c_char) {
    if !ptr.is_null() { unsafe { drop(CString::from_raw(ptr)); } }
}
"#,
    );
    let err = LoadedGrammarLib::load(&path).err().expect("缺符号应加载失败");
    assert_eq!(err.code(), "load");
    match err {
        GrammarLibError::Load(msg) => {
            assert!(msg.contains("missing symbol vv_grammar_highlight"), "{msg}");
        }
        other => panic!("应为 Load，实际: {other:?}"),
    }
}

#[test]
fn fixture_languages_and_supports_parse_ffi() {
    let lib = LoadedGrammarLib::load(full_fixture()).expect("full fixture 应加载成功");
    assert_eq!(lib.abi_version(), GRAMMAR_ABI_VERSION);
    assert_eq!(lib.supported_languages(), vec!["rust".to_string(), "python".to_string()]);
    assert!(lib.supports("rust"));
    assert!(lib.supports("python"));
    assert!(!lib.supports("javascript"));
}

#[test]
fn fixture_highlight_parses_success_and_error_envelopes() {
    let lib = LoadedGrammarLib::load(full_fixture()).expect("full fixture 应加载成功");
    let ok = lib.highlight("rust", "fn main").expect("成功响应应解析");
    assert_eq!(
        ok,
        HighlightResponse {
            intervals: vec![[0, 2, 0]],
            captures: vec!["keyword".to_string()],
            base_line: 3,
        }
    );

    match lib.highlight("err-bad", "x").unwrap_err() {
        GrammarLibError::BadRequest(m) => assert_eq!(m, "bad input"),
        other => panic!("应为 BadRequest，实际: {other:?}"),
    }
    match lib.highlight("err-large", "x").unwrap_err() {
        GrammarLibError::PayloadTooLarge(m) => assert_eq!(m, "too many intervals"),
        other => panic!("应为 PayloadTooLarge，实际: {other:?}"),
    }
    match lib.highlight("err-internal", "x").unwrap_err() {
        GrammarLibError::Internal(m) => assert_eq!(m, "boom"),
        other => panic!("应为 Internal，实际: {other:?}"),
    }
    match lib.highlight("err-other", "x").unwrap_err() {
        GrammarLibError::Internal(m) => assert_eq!(m, "weird: odd"),
        other => panic!("应为 Internal(weird: odd)，实际: {other:?}"),
    }
    match lib.highlight("invalid-json", "x").unwrap_err() {
        GrammarLibError::Internal(m) => assert!(m.contains("invalid response JSON"), "{m}"),
        other => panic!("应为 Internal，实际: {other:?}"),
    }
    match lib.highlight("bad-shape", "x").unwrap_err() {
        GrammarLibError::Internal(m) => assert!(m.contains("invalid highlight response"), "{m}"),
        other => panic!("应为 Internal，实际: {other:?}"),
    }
    match lib.highlight("null-ptr", "x").unwrap_err() {
        GrammarLibError::Internal(m) => assert!(m.contains("null pointer"), "{m}"),
        other => panic!("应为 Internal，实际: {other:?}"),
    }
}

#[test]
fn fixture_languages_failure_is_not_cached_and_retries() {
    let lib = LoadedGrammarLib::load(flaky_fixture()).expect("flaky fixture 应加载成功");
    // 首次返回错误 envelope（valid JSON）：不得把空表写入缓存
    assert!(lib.supported_languages().is_empty(), "错误 envelope 应返回空表");
    // 第二次重试成功；第三次走缓存（不返回 fixture 的后续变化列表）
    assert_eq!(lib.supported_languages(), vec!["rust".to_string()], "失败不毒化缓存，下次重试");
    assert_eq!(
        lib.supported_languages(),
        vec!["rust".to_string()],
        "成功结果应缓存（后续 FFI 返回变化不覆盖）"
    );
    assert!(lib.supports("rust"));
    assert!(!lib.supports("python"));
}

// ---------- 坏库/无库：服务启动成功 + highlight 路由不存在（统一 JSON 404） ----------

/// 坏 grammar 库不阻断 serve 启动：真实二进制以 `--grammar-lib <bad>` 启动
/// 仍输出就绪行并伺服 /api/health；health 不宣告 compute-highlight /
/// computeLanguages，POST /api/compute/highlight 落统一 404。
#[test]
fn bad_library_server_starts_and_highlight_route_is_404() {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpStream;
    use std::process::{Child, Command, Stdio};
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    struct KillOnDrop(Child);
    impl Drop for KillOnDrop {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    fn http(port: u16, req: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        stream.write_all(req.as_bytes()).unwrap();
        let mut resp = String::new();
        stream.read_to_string(&mut resp).unwrap();
        resp
    }

    let root = tempfile::tempdir().unwrap();
    let libdir = tempfile::tempdir().unwrap();
    let bad = libdir.path().join("libvviewer-grammars.so");
    std::fs::write(&bad, b"not a shared library").unwrap();

    let child = Command::new(env!("CARGO_BIN_EXE_vviewer"))
        .args(["serve", "--port", "0", "--root"])
        .arg(root.path())
        .arg("--grammar-lib")
        .arg(&bad)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("spawn vviewer serve");
    let mut child = KillOnDrop(child);

    let stdout = child.0.stdout.take().unwrap();
    let (tx, rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if tx.send(line).is_err() {
                break;
            }
        }
    });
    let deadline = Instant::now() + Duration::from_secs(15);
    let port = loop {
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(line) => {
                if let Some(p) = line.strip_prefix("VV_READY port=") {
                    break p.parse::<u16>().expect("ready port");
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => panic!("server exited before VV_READY"),
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        assert!(Instant::now() < deadline, "15s 内未收到 VV_READY 行");
        if let Some(status) = child.0.try_wait().unwrap() {
            panic!("server exited before VV_READY: {status}");
        }
    };

    // 健康检查（connect 重试兜底 accept 启动窗口）
    let health_deadline = Instant::now() + Duration::from_secs(10);
    let health = loop {
        if let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) {
            stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
            stream
                .write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
                .unwrap();
            let mut resp = String::new();
            let _ = stream.read_to_string(&mut resp);
            break resp;
        }
        assert!(Instant::now() < health_deadline, "health 端口未就绪");
        std::thread::sleep(Duration::from_millis(100));
    };
    assert!(health.starts_with("HTTP/1.1 200"), "health 应 200: {health}");
    assert!(!health.contains("compute-highlight"), "无可用库不得宣告 compute-highlight: {health}");
    assert!(!health.contains("computeLanguages"), "无可用库不得宣告 computeLanguages: {health}");

    let body = r#"{"text":"fn f() {}","lang":"rust"}"#;
    let resp = http(
        port,
        &format!(
            "POST /api/compute/highlight HTTP/1.1\r\nHost: 127.0.0.1\r\n\
             Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        ),
    );
    assert!(resp.starts_with("HTTP/1.1 404"), "无后端 highlight 应 404: {resp}");
    assert!(resp.contains("\"error\""), "404 应为统一 JSON error: {resp}");
}
