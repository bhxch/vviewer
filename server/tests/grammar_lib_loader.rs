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
