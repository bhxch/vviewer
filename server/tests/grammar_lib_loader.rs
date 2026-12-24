//! Task 6：grammar 动态库加载器候选查找/失败语义与 CLI/配置入口。
//!
//! 不依赖真实 grammar cdylib：候选路径与优先级走纯函数；加载失败路径用不存在
//! 路径/非法文件覆盖；真实库端到端在 Task 7 `grammar_lib_real.rs`。
#![cfg(feature = "native")]

use std::path::{Path, PathBuf};

use vviewer::assembly::ServeArgs;
use vviewer::config::{load_file_config, resolve_config};
use vviewer::grammar_lib::{candidate_paths, load_grammar_lib, lookup_paths};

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
        lookup_paths(Some(explicit), Some("/env/libgrammar.so"), dir),
        vec![explicit.to_path_buf()]
    );
    assert_eq!(
        lookup_paths(None, Some("/env/libgrammar.so"), dir),
        vec![PathBuf::from("/env/libgrammar.so")]
    );
    assert_eq!(lookup_paths(None, None, dir), candidate_paths(dir));
    assert!(lookup_paths(None, Some(""), dir).is_empty());
    assert!(lookup_paths(None, Some("   "), dir).is_empty());
}

#[test]
fn missing_explicit_path_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("does-not-exist.so");
    assert!(load_grammar_lib(Some(&missing), None, dir.path()).is_none());
    // explicit 失败不回退 env/exe_dir
    assert!(
        load_grammar_lib(Some(&missing), Some("/env/libgrammar.so"), dir.path()).is_none()
    );
}

#[test]
fn empty_env_value_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    assert!(load_grammar_lib(None, Some(""), dir.path()).is_none());
    assert!(load_grammar_lib(None, Some("  \t "), dir.path()).is_none());
}

#[test]
fn bad_env_path_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    let bad = dir.path().join("wrong/libgrammar.so");
    assert!(load_grammar_lib(None, Some(bad.to_string_lossy().as_ref()), dir.path()).is_none());
}

#[test]
fn no_candidates_in_exe_dir_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    assert!(load_grammar_lib(None, None, dir.path()).is_none());
}

#[test]
fn invalid_library_file_returns_none() {
    let dir = tempfile::tempdir().unwrap();
    // 按候选顺序放入非法文件：加载失败只告警返回 None，不 panic
    std::fs::write(dir.path().join("libvviewer-grammars.so"), b"not a shared library").unwrap();
    assert!(load_grammar_lib(None, None, dir.path()).is_none());
}

// ---------- CLI/配置入口（--grammar-lib / TOML grammar_lib，CLI > 文件 > env） ----------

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
