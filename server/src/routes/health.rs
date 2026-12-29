//! `GET /api/health`：免鉴权能力发现。
//!
//! 业务体（Health 结构 + 宣告逻辑）随多端发布阶段二 Task 1 迁入
//! `vviewer-core::health`；本模块只留 axum 适配：State 提取 → core handler →
//! CoreResponse → axum Response。模块内单测经本适配层走与线上同一路径
//! （断言零变化——行为锁）。

use axum::extract::State;
use axum::response::Response;

use crate::adapt;
use crate::state::AppState;

/// 延迟解析 grammar 语言表（spec 2026-12-24 §5.6 启动时序缓解）：装配期
/// [`crate::state::AppState::with_grammar_backend`] 不再同步求值语言表（会触发
/// grammar Lazy 注册表初始化，release 全量实测 ~12s，逼近桌面 15s 就绪窗口）。
/// 后端存在且核语言表为空时，在 blocking 线程池等待/读取语言表并写回本次请求的
/// state 副本，供 core health 宣告 `compute-highlight` + `computeLanguages`；
/// 装配链后台预热线程与本次等待共享同一 Lazy 初始化。
#[cfg(feature = "native")]
async fn resolve_lazy_grammar_languages(mut state: AppState) -> AppState {
    if state.core.grammar_languages.is_none() {
        if let Some(backend) = state.grammar_backend.clone() {
            let langs = tokio::task::spawn_blocking(move || backend.supported_languages())
                .await
                .unwrap_or_else(|e| {
                    tracing::warn!("grammar language table initialization task failed: {e}");
                    Vec::new()
                });
            // 空/失败语言表不宣告能力（否则 health 含 compute-highlight + 空
            // computeLanguages，前端 auto 会把空集当「未知」对每个语言先发 doomed
            // 远程请求）；保留 None 以便下次 health 重试解析。
            if !langs.is_empty() {
                state.core.set_grammar_languages(Some(langs));
            }
        }
    }
    state
}

/// axum 适配：`GET /api/health` 无请求参数，直接以业务核状态调用 core handler。
pub async fn health(State(state): State<AppState>) -> Response {
    #[cfg(feature = "native")]
    let state = resolve_lazy_grammar_languages(state).await;
    adapt::to_axum(vviewer_core::health::handle(&state.core))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::response::IntoResponse;
    use std::path::PathBuf;

    async fn health_json(state: AppState) -> serde_json::Value {
        let res = health(State(state)).await;
        let bytes = to_bytes(res.into_response().into_body(), 64 * 1024)
            .await
            .expect("body");
        serde_json::from_slice(&bytes).expect("json")
    }

    fn base_state() -> AppState {
        AppState::new(PathBuf::from("."), None, None, false, None)
    }

    #[tokio::test]
    async fn no_compute_omits_language_list() {
        let v = health_json(base_state()).await;
        // kroki-proxy 恒宣告（spec 2026-10-23 §8.2，转发不算计算）
        assert_eq!(v["capabilities"], serde_json::json!(["file-server", "kroki-proxy"]));
        assert!(v.get("computeLanguages").is_none());
    }

    #[cfg(feature = "native")]
    #[tokio::test]
    async fn compute_advertises_capability_and_diagrams_without_language_list() {
        let v = health_json(base_state().with_compute(true)).await;
        assert!(v["capabilities"].as_array().unwrap().contains(&serde_json::json!("compute")));
        assert!(v.get("computeLanguages").is_none(), "--compute 不再附带语言表: {v}");
        assert_eq!(v["diagrams"], serde_json::json!(["graphviz", "svgbob"]));
    }

    #[cfg(feature = "native")]
    #[tokio::test]
    async fn grammar_languages_advertise_compute_highlight_and_sorted_languages() {
        struct FakeBackend(Vec<String>);
        impl crate::grammar_lib::GrammarBackend for FakeBackend {
            fn supported_languages(&self) -> Vec<String> {
                self.0.clone()
            }
            fn highlight(
                &self,
                _lang: &str,
                _text: &str,
            ) -> Result<crate::grammar_lib::HighlightResponse, crate::grammar_lib::GrammarLibError>
            {
                Ok(crate::grammar_lib::HighlightResponse {
                    intervals: vec![],
                    captures: vec![],
                    base_line: 0,
                })
            }
        }
        let backend = FakeBackend(vec!["rust".into(), "python".into(), "java".into()]);
        let state = base_state()
            .with_grammar_backend(Some(std::sync::Arc::new(backend)));
        assert!(
            state.core.grammar_languages.is_none(),
            "装配期不得同步求值语言表（health 首次请求惰性解析）"
        );
        let v = health_json(state).await;
        let caps = v["capabilities"].as_array().unwrap();
        assert!(caps.contains(&serde_json::json!("compute-highlight")), "{v}");
        assert!(!caps.contains(&serde_json::json!("compute")), "无 --compute 不宣告 compute: {v}");
        assert_eq!(v["computeLanguages"], serde_json::json!(["java", "python", "rust"]));
    }

    #[tokio::test]
    async fn empty_grammar_language_table_omits_highlight_capability() {
        struct EmptyBackend;
        impl crate::grammar_lib::GrammarBackend for EmptyBackend {
            fn supported_languages(&self) -> Vec<String> {
                Vec::new()
            }
            fn highlight(
                &self,
                _lang: &str,
                _text: &str,
            ) -> Result<crate::grammar_lib::HighlightResponse, crate::grammar_lib::GrammarLibError>
            {
                Ok(crate::grammar_lib::HighlightResponse {
                    intervals: vec![],
                    captures: vec![],
                    base_line: 0,
                })
            }
        }
        let state = base_state().with_grammar_backend(Some(std::sync::Arc::new(EmptyBackend)));
        let v = health_json(state).await;
        let caps = v["capabilities"].as_array().unwrap();
        assert!(!caps.contains(&serde_json::json!("compute-highlight")), "{v}");
        assert!(v.get("computeLanguages").is_none(), "空语言表不得宣告 computeLanguages: {v}");
    }

    #[tokio::test]
    async fn search_engine_omitted_when_both_engines_missing() {
        let state = base_state()
            .with_rg_path(Some("/nonexistent/rg-for-test".to_string()))
            .with_grep_path(Some("/nonexistent/grep-for-test".to_string()));
        let v = health_json(state).await;
        assert!(v.get("searchEngine").is_none());
    }

    #[tokio::test]
    async fn search_engine_announces_forced_grep() {
        let grep = crate::routes::search::probe("grep").expect("CI 需要系统 grep");
        let state = base_state()
            .with_rg_path(Some("/nonexistent/rg-for-test".to_string()))
            .with_grep_path(Some(grep));
        let v = health_json(state).await;
        assert_eq!(v["searchEngine"], "grep");
    }

    #[tokio::test]
    async fn single_root_omits_roots_field() {
        let v = health_json(base_state()).await;
        assert!(v.get("roots").is_none(), "单根部署应省略 roots 字段: {v}");
        assert!(v.get("rootPaths").is_none(), "单根部署应省略 rootPaths 字段: {v}");
    }

    #[tokio::test]
    async fn no_mounts_omits_fs_roots_and_mount_fields() {
        // 无挂载部署（历史形状）：fsRoots/mounts 字段整体省略（零变化契约）
        let v = health_json(base_state()).await;
        assert!(v.get("fsRoots").is_none(), "{v}");
        assert!(v.get("mounts").is_none(), "{v}");
    }

    #[tokio::test]
    async fn multi_root_advertises_roots_count() {
        let state = base_state().with_roots(vec![PathBuf::from("."), PathBuf::from(".")]);
        let v = health_json(state).await;
        assert_eq!(v["roots"], 2, "多根应宣告根数量");
    }

    #[tokio::test]
    async fn multi_root_no_token_advertises_root_paths() {
        let state = base_state().with_roots(vec![PathBuf::from("."), PathBuf::from("server")]);
        let v = health_json(state).await;
        let paths = v["rootPaths"].as_array().expect("多根免鉴权应宣告 rootPaths");
        assert_eq!(paths.len(), 2, "rootPaths 与 roots 数量一致: {v}");
        // canonicalize 已把 "." 解析为绝对路径（canonical 宣告语义）
        let first = paths[0].as_str().expect("str");
        assert!(first.starts_with('/'), "首根为 canonical 绝对路径: {first}");
        assert!(paths[1].as_str().expect("str").ends_with("server"));
    }

    #[tokio::test]
    async fn token_deployment_omits_root_paths() {
        // health 免鉴权可读：token 鉴权部署宣告路径 = 向未认证对端泄漏目录结构
        let state = AppState::new(PathBuf::from("."), None, Some("tok".to_string()), false, None)
            .with_roots(vec![PathBuf::from("."), PathBuf::from(".")]);
        let v = health_json(state).await;
        assert_eq!(v["roots"], 2, "数量宣告不受 token 影响");
        assert!(v.get("rootPaths").is_none(), "token 部署应省略 rootPaths: {v}");
    }
}
