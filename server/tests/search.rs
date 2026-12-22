//! Task 4 集成测试：POST /api/search（ripgrep NDJSON 流式）。
//!
//! 真 rg 子进程断言：命中帧形状 / 单文件不截断（BUG-57）/ glob / 大小写 /
//! 字面量与正则 / path 限定与越界 403 / pattern 校验 400 / 双缺 501 /
//! rg 缺失 fallback grep / Bearer。

use axum::body::Body;
use axum::http::{Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;
use vviewer::state::AppState;

struct Fixture {
    _dir: tempfile::TempDir,
    state: AppState,
}

fn fixture(token: Option<&str>) -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::write(root.join("a.txt"), "hello world\nneedle here\nno match\nNEEDLE UP\n").unwrap();
    std::fs::create_dir(root.join("sub")).unwrap();
    std::fs::write(root.join("sub/b.rs"), "needle in b\n").unwrap();
    // 多字节行：断言字节偏移 → 1 起字符列换算（"中文needle" 的 n 在第 3 列）
    std::fs::write(root.join("zh.txt"), "中文needle\n").unwrap();
    // 字面量 vs 正则区分：'a.c' 字面量只命中第 2 行，正则命中两行
    std::fs::write(root.join("lit.txt"), "abc\na.c\n").unwrap();
    // BUG-57：单文件命中不设限——60 个命中行全量返回
    let many: String = "needle line\n".repeat(60);
    std::fs::write(root.join("many.txt"), many).unwrap();
    // --max-filesize 2M：略超 2MiB 的大文件即使含命中也跳过
    let mut big = "x".repeat(2 * 1024 * 1024);
    big.push_str("\nneedle in big\n");
    std::fs::write(root.join("big.txt"), big).unwrap();

    let state = AppState::new(dir.path().to_path_buf(), None, token.map(str::to_string), false, None);
    Fixture { _dir: dir, state }
}

/// 截断场景独立 fixture：25 个文件 × 60 命中行（总命中 1500 > 上限 1000，
/// 必然触发 MAX_MATCHES 截断终帧）。
fn big_fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    for i in 0..25 {
        let content: String = "needle line\n".repeat(60);
        std::fs::write(dir.path().join(format!("t{i:02}.txt")), content).unwrap();
    }
    let state = AppState::new(dir.path().to_path_buf(), None, None, false, None);
    Fixture { _dir: dir, state }
}

/// workspace 多根 fixture：两个 tempdir 各含一个 needle 文件（文件名互异，
/// 按相对路径即可断言命中归属哪个根）。
struct DualFixture {
    _d0: tempfile::TempDir,
    _d1: tempfile::TempDir,
    state: AppState,
}

fn dual_fixture() -> DualFixture {
    let d0 = tempfile::tempdir().unwrap();
    let d1 = tempfile::tempdir().unwrap();
    std::fs::write(d0.path().join("r0.txt"), "needle in root0\n").unwrap();
    std::fs::write(d1.path().join("r1.txt"), "needle in root1\n").unwrap();
    let state = AppState::new(d0.path().to_path_buf(), None, None, false, None)
        .with_roots(vec![d0.path().to_path_buf(), d1.path().to_path_buf()]);
    DualFixture { _d0: d0, _d1: d1, state }
}

async fn post_search(state: AppState, body: Value) -> (StatusCode, Vec<Value>) {
    let app = vviewer::build_router(state);
    let res = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/search")
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = res.status();
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let frames: Vec<Value> = String::from_utf8(bytes.to_vec())
        .unwrap()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str(l).expect("每行必须是合法 JSON"))
        .collect();
    (status, frames)
}

fn match_frames(frames: &[Value]) -> Vec<&Value> {
    frames.iter().filter(|f| f.get("file").is_some()).collect()
}

fn done_frame(frames: &[Value]) -> &Value {
    frames.last().expect("必须有终帧")
}

fn file_names(frames: &[&Value]) -> Vec<String> {
    let mut names: Vec<String> = frames
        .iter()
        .map(|f| f["file"].as_str().unwrap().to_string())
        .collect();
    names.dedup();
    names
}

// ---------- 环境守卫：无 rg 的机器跳过真子进程断言 ----------

fn rg_available() -> bool {
    vviewer::routes::search::probe_rg().is_some()
}

// ---------- 基本命中 ----------

#[tokio::test]
async fn streams_match_frames_and_done() {
    if !rg_available() {
        return;
    }
    let f = fixture(None);
    let (status, frames) = post_search(f.state, json!({ "pattern": "needle" })).await;
    assert_eq!(status, StatusCode::OK);
    let hits = match_frames(&frames);
    assert!(!hits.is_empty());
    // 相对 root 的路径、1 起行列、行文本（无换行符）
    let first = hits.iter().find(|h| h["file"] == "a.txt").unwrap();
    assert_eq!(first["line"], 2);
    assert_eq!(first["col"], 1);
    assert_eq!(first["text"], "needle here");
    // 多字节行：字节偏移 6 → 字符列 3
    let zh = hits.iter().find(|h| h["file"] == "zh.txt").unwrap();
    assert_eq!(zh["line"], 1);
    assert_eq!(zh["col"], 3);
    assert_eq!(zh["text"], "中文needle");
    // 大文件（>2MiB）被跳过
    assert!(!file_names(&hits).iter().any(|n| n == "big.txt"));
    // 终帧
    let done = done_frame(&frames);
    assert_eq!(done["done"], true);
    assert_eq!(done["truncated"], false);
}

// ---------- BUG-57：单文件命中数不设限（截断统一由 MAX_MATCHES 承担） ----------

#[tokio::test]
async fn per_file_matches_are_not_capped() {
    if !rg_available() {
        return;
    }
    let f = fixture(None);
    let (_, frames) = post_search(f.state, json!({ "pattern": "needle" })).await;
    let hits = match_frames(&frames);
    let many_count = hits.iter().filter(|h| h["file"] == "many.txt").count();
    assert_eq!(many_count, 60, "60 个命中行应全量返回（无 --max-count 压制）");
    let many_lines: Vec<u64> = hits
        .iter()
        .filter(|h| h["file"] == "many.txt")
        .map(|h| h["line"].as_u64().unwrap())
        .collect();
    assert_eq!(many_lines, (1..=60).collect::<Vec<_>>(), "行 1..=60 全保留");
    // 全 fixture 总命中 < 1000：不触发全局截断
    let done = done_frame(&frames);
    assert_eq!(done["truncated"], false);
}

// ---------- 大小写 ----------

#[tokio::test]
async fn case_insensitive_by_default_and_flag_is_respected() {
    if !rg_available() {
        return;
    }
    let f = fixture(None);
    // 默认不敏感：needle 命中 "needle here" 与 "NEEDLE UP"
    let (_, frames) = post_search(f.state, json!({ "pattern": "NEEDLE" })).await;
    let a_lines: Vec<u64> = match_frames(&frames)
        .iter()
        .filter(|h| h["file"] == "a.txt")
        .map(|h| h["line"].as_u64().unwrap())
        .collect();
    assert_eq!(a_lines, vec![2, 4]);

    let f2 = fixture(None);
    let (_, frames) =
        post_search(f2.state, json!({ "pattern": "NEEDLE", "caseSensitive": true })).await;
    let a_lines: Vec<u64> = match_frames(&frames)
        .iter()
        .filter(|h| h["file"] == "a.txt")
        .map(|h| h["line"].as_u64().unwrap())
        .collect();
    assert_eq!(a_lines, vec![4], "caseSensitive 只命中字面相同行");
}

// ---------- 字面量 vs 正则 ----------

#[tokio::test]
async fn literal_by_default_and_regex_opt_in() {
    if !rg_available() {
        return;
    }
    // 默认字面量：'a.c' 只命中 "a.c" 行
    let f = fixture(None);
    let (_, frames) = post_search(f.state, json!({ "pattern": "a.c" })).await;
    let lit_hits: Vec<u64> = match_frames(&frames)
        .iter()
        .filter(|h| h["file"] == "lit.txt")
        .map(|h| h["line"].as_u64().unwrap())
        .collect();
    assert_eq!(lit_hits, vec![2]);

    // regex: true → 默认正则引擎，'a.c' 命中 abc 与 a.c
    let f2 = fixture(None);
    let (_, frames) = post_search(f2.state, json!({ "pattern": "a.c", "regex": true })).await;
    let lit_hits: Vec<u64> = match_frames(&frames)
        .iter()
        .filter(|h| h["file"] == "lit.txt")
        .map(|h| h["line"].as_u64().unwrap())
        .collect();
    assert_eq!(lit_hits, vec![1, 2]);
}

// ---------- glob 过滤 ----------

#[tokio::test]
async fn glob_filters_files() {
    if !rg_available() {
        return;
    }
    let f = fixture(None);
    let (_, frames) = post_search(f.state, json!({ "pattern": "needle", "glob": "*.rs" })).await;
    let hits = match_frames(&frames);
    assert_eq!(file_names(&hits), vec!["sub/b.rs".to_string()]);
}

/// C-F5 修复回归（2026-12-23 残余收口）：rg 单目录以 current_dir 进入（相对候选）
/// 后，`-g` 的**路径 glob**（含 `/`）按根相对语义可用。缺陷态（目录以 canonical
/// 绝对路径为目标）：globset 对绝对候选整体匹配 + 锚定前缀整树剪枝 → 含 `/` 的
/// 包含 glob 恒空（basename glob 不受影响）。锚定（`pkg/*` 不吃 `deep/pkg/*`）、
/// 双星全子树（`pkg/**` 只含根锚定的 pkg 子树）、首部双星跨深度三面各一断言。
#[tokio::test]
async fn glob_path_form_matches_root_relative() {
    if !rg_available() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::create_dir_all(root.join("pkg")).unwrap();
    std::fs::create_dir_all(root.join("deep/pkg")).unwrap();
    std::fs::write(root.join("pkg/a.txt"), "needle in pkg\n").unwrap();
    std::fs::write(root.join("deep/pkg/b.txt"), "needle in deep pkg\n").unwrap();
    let state = AppState::new(root.to_path_buf(), None, None, false, None);

    // 锚定单星：`pkg/*` 只命中根下 pkg 的直接子级（deep/pkg 不吃——`*` 不跨段）
    let (_, frames) = post_search(state.clone(), json!({ "pattern": "needle", "glob": "pkg/*" })).await;
    assert_eq!(file_names(&match_frames(&frames)), vec!["pkg/a.txt".to_string()]);

    // 双星全子树：`pkg/**` 根锚定的 pkg 子树（同样不含 deep/pkg——锚定语义）
    let (_, frames) = post_search(state.clone(), json!({ "pattern": "needle", "glob": "pkg/**" })).await;
    assert_eq!(file_names(&match_frames(&frames)), vec!["pkg/a.txt".to_string()]);

    // 首部双星：`**/pkg/*` 命中任意深度的 pkg 直接子级（双文件、排序后比对）
    let (_, frames) =
        post_search(state.clone(), json!({ "pattern": "needle", "glob": "**/pkg/*" })).await;
    let mut names = file_names(&match_frames(&frames));
    names.sort();
    assert_eq!(names, vec!["deep/pkg/b.txt".to_string(), "pkg/a.txt".to_string()]);

    // 回归不破坏：basename glob 与无 glob 两形态照常
    let (_, frames) = post_search(state.clone(), json!({ "pattern": "needle", "glob": "*.txt" })).await;
    let mut names = file_names(&match_frames(&frames));
    names.sort();
    assert_eq!(names, vec!["deep/pkg/b.txt".to_string(), "pkg/a.txt".to_string()]);
    let (_, frames) = post_search(state.clone(), json!({ "pattern": "needle" })).await;
    assert_eq!(file_names(&match_frames(&frames)).len(), 2);
}

// ---------- path 限定与越界 ----------

#[tokio::test]
async fn path_scopes_search() {
    if !rg_available() {
        return;
    }
    let f = fixture(None);
    let (_, frames) = post_search(f.state, json!({ "pattern": "needle", "path": "sub" })).await;
    let hits = match_frames(&frames);
    assert_eq!(file_names(&hits), vec!["sub/b.rs".to_string()]);
}

#[cfg(unix)]
#[tokio::test]
async fn path_escaping_root_is_403() {
    if !rg_available() {
        return;
    }
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("secret.txt"), "needle outside").unwrap();
    let f = fixture(None);
    #[cfg(unix)]
    std::os::unix::fs::symlink(outside.path(), f._dir.path().join("link")).unwrap();
    let (status, frames) =
        post_search(f.state, json!({ "pattern": "needle", "path": "link" })).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    // 错误响应是单个 {"error": ...} JSON 体（非 NDJSON 帧）
    assert_eq!(frames.len(), 1);
    assert!(frames[0].get("error").is_some());
}

// ---------- pattern 校验 ----------

#[tokio::test]
async fn empty_pattern_is_400() {
    let f = fixture(None);
    let (status, _) = post_search(f.state, json!({ "pattern": "" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn overlong_pattern_is_400() {
    let f = fixture(None);
    let (status, _) = post_search(f.state, json!({ "pattern": "a".repeat(257) })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// ---------- 1000 命中截断 ----------

#[tokio::test]
async fn truncates_at_1000_matches() {
    if !rg_available() {
        return;
    }
    let f = big_fixture();
    let (status, frames) = post_search(f.state, json!({ "pattern": "needle" })).await;
    assert_eq!(status, StatusCode::OK);
    let hits = match_frames(&frames);
    assert_eq!(hits.len(), 1000, "恰好 1000 帧后停止");
    let done = done_frame(&frames);
    assert_eq!(done["done"], true);
    assert_eq!(done["truncated"], true);
}

// ---------- rg+grep 双缺 → 501（spec A：单注 rg 在有 grep 机器会走 fallback） ----------

#[tokio::test]
async fn missing_rg_and_grep_is_501() {
    let f = fixture(None);
    let state = f
        .state
        .with_rg_path(Some("/nonexistent/rg-for-test".to_string()))
        .with_grep_path(Some("/nonexistent/grep-for-test".to_string()));
    let (status, frames) = post_search(state, json!({ "pattern": "needle" })).await;
    assert_eq!(status, StatusCode::NOT_IMPLEMENTED);
    assert_eq!(frames.len(), 1);
    assert!(frames[0].get("error").is_some());
}

// ---------- rg 缺失 + grep 存在 → 200（fallback 全链路） ----------

#[tokio::test]
async fn missing_rg_falls_back_to_grep() {
    let Some(grep) = vviewer::routes::search::probe("grep") else {
        return;
    };
    let f = fixture(None);
    let state = f
        .state
        .with_rg_path(Some("/nonexistent/rg-for-test".to_string()))
        .with_grep_path(Some(grep));
    let (status, frames) = post_search(state, json!({ "pattern": "needle" })).await;
    assert_eq!(status, StatusCode::OK);
    let hits = match_frames(&frames);
    let first = hits.iter().find(|h| h["file"] == "a.txt").unwrap();
    assert_eq!(first["line"], 2);
    assert_eq!(first["col"], 1, "grep 路径 col 恒 1");
    assert_eq!(first["text"], "needle here");
    // 已知差异（spec §2.2）：grep 无 --max-filesize，>2MiB 的 big.txt 照常命中
    assert!(
        hits.iter().any(|h| h["file"] == "big.txt"),
        "grep 无大文件跳过：fallback 行为差异用测试固化"
    );
    let done = done_frame(&frames);
    assert_eq!(done["done"], true);
}

// ---------- workspace 多根 ----------

/// 多根下 root 缺省且有 path：path 无基准根（歧义）→ 400。
#[tokio::test]
async fn multi_root_path_without_root_is_400() {
    let f = dual_fixture();
    let (status, frames) =
        post_search(f.state, json!({ "pattern": "needle", "path": "." })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(frames.len(), 1);
    assert!(
        frames[0]["error"]
            .as_str()
            .is_some_and(|e| e.contains("path requires an explicit root")),
        "错误信息应指明 path 需要显式 root: {frames:?}"
    );
}

/// root 缺省 = 跨全部根：两根文件都命中，命中帧各带 root 索引（0 起）。
#[tokio::test]
async fn multi_root_search_spans_all_roots_and_tags_frames() {
    if !rg_available() {
        return;
    }
    let f = dual_fixture();
    let (status, frames) = post_search(f.state, json!({ "pattern": "needle" })).await;
    assert_eq!(status, StatusCode::OK);
    let hits = match_frames(&frames);
    let h0 = hits.iter().find(|h| h["file"] == "r0.txt").expect("0 号根应命中");
    assert_eq!(h0["root"], 0, "跨根命中帧应携带 root: 0");
    let h1 = hits.iter().find(|h| h["file"] == "r1.txt").expect("1 号根应命中");
    assert_eq!(h1["root"], 1, "跨根命中帧应携带 root: 1");
    let done = done_frame(&frames);
    assert_eq!(done["done"], true);
}

/// root=Some(i)：仅该根参与，命中帧无 root 字段（与单根部署同形状）。
#[tokio::test]
async fn root_scoped_search_hits_only_that_root_without_root_field() {
    if !rg_available() {
        return;
    }
    let f = dual_fixture();
    let (status, frames) =
        post_search(f.state, json!({ "pattern": "needle", "root": 1 })).await;
    assert_eq!(status, StatusCode::OK);
    let hits = match_frames(&frames);
    assert!(!hits.is_empty(), "1 号根应有命中");
    assert!(
        hits.iter().all(|h| h["file"] == "r1.txt"),
        "root=1 只应命中 1 号根: {hits:?}"
    );
    assert!(
        hits.iter().all(|h| h.get("root").is_none()),
        "限定单根的命中帧不应有 root 字段: {hits:?}"
    );
}

// ---------- Bearer 鉴权 ----------

#[tokio::test]
async fn search_requires_bearer_when_token_configured() {
    if !rg_available() {
        return;
    }
    let f = fixture(Some("tok-1"));
    let app = vviewer::build_router(f.state.clone());
    let res = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/search")
                .header("content-type", "application/json")
                .body(Body::from(json!({ "pattern": "needle" }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

// WSX 观察 1 锁测：root 越界 400 文案为 guard::root_out_of_range 单一事实源形状。
// 防御分支（parser_roots 取根）不可达——resolve_at 前置拒绝先命中，此处锚可达面。
#[tokio::test]
async fn root_out_of_range_rejects_with_canonical_message() {
    let f = dual_fixture();
    let (status, frames) = post_search(
        f.state,
        json!({ "pattern": "needle", "root": 999 }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(frames.len(), 1);
    assert_eq!(frames[0]["error"], "root index out of range: 999");
}
