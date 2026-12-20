//! worker 路由分发决策纯函数面（host 恒编译、native 单测覆盖）：
//! `dispatch.rs` 被 `#[cfg(target_family = "wasm")]` 门控无法 host 单测，
//! 「资产面 → 路径匹配 → 鉴权门 → 方法匹配」的完整决策次序抽出至此，
//! dispatch 只按 [`DispatchDecision`] 执行 handler/响应构造——host 单测锁住
//! 组合语义，防止 dispatch 静默退化（次序交换、漏接谓词、鉴权门被绕过等）。
//!
//! 行为对齐 native axum（2026-12-20 裁决，修复两处两端差异）：未匹配
//! `/api/*` 路径 fallback 404 **不经鉴权**（native fallback 在 auth_mw 之外）；
//! 已挂路径的错误方法回 405 + axum 逐字 allow 头（native MethodRouter 语义）。
//!
//! 路径入参约定：`path` 为 `Url::path()`（已去 query）经
//! [`crate::http::strip_base_path`] 裁剪后的形态（见 `dispatch::handle`）。
//!
//! 本模块只覆盖**判定**：路由类别、鉴权放行/拒绝、`Authorization` 头读取
//! 门控、mount index 解析、file Range 编排、资产缺失面分流。响应构造
//! （401/404/400/416 的 JSON 体与响应头、assets binding fetch、
//! ReadableStream 直通、头读取错误面）仍是 wasm 绑定面，不在此模块。

use worker::Method;

use vviewer_core::auth;
use vviewer_core::range::{has_multiple_ranges, parse_range, should_pre_reject_range};

use crate::http::is_asset_path;

/// 命中路由的处理器类别（方法+路径匹配结果；逐臂镜像 `dispatch::handle`
/// 原 match 臂）。`MountsUnregister.index = None` 表示 index 段解析失败
/// （沿用 `str::parse::<usize>()` 语义 → 400 invalid mount index）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RouteKind {
    Health,
    Tree,
    File,
    MountsManifest,
    MountsRegister,
    MountsUnregister { index: Option<usize> },
    Kroki,
    NotFound,
}

/// 完整分发决策：路径匹配 → 鉴权门 → 方法匹配三步次序的单源。
///
/// **对齐 native axum（2026-12-20 裁决）**——native 的 `.fallback(api_not_found)`
/// 在 `auth_mw` 之外、`get/post/delete` MethodRouter 自动 405：
/// - 未匹配任何已挂路由的 `/api/*` 路径落 fallback → `Route(NotFound)`（404，
///   **不经鉴权**——无头也 404，与 native 一致）；
/// - 已挂路径（含 `/api/mounts/{index}` 单段模板）先过鉴权门（`/api/health`
///   公开、OPTIONS 预检豁免），再方法匹配——方法不符 → `MethodNotAllowed`
///   （405 + allow 头 + 空体，与 native axum MethodRouter 逐字节同形态）；
///   无头 + 错误方法在保护路径上仍是 401（auth_mw 先于方法分发，native 实测）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DispatchDecision {
    /// 非 `/api/*` 资产缺失面（不经鉴权；dispatch 转 `assets_fallback`）
    Assets,
    /// 鉴权门拒绝（401 + `www-authenticate: Bearer`）
    Unauthorized,
    /// `DELETE /api/mounts/{index}` 的 index 段解析失败（400 invalid mount index）
    InvalidMountIndex,
    /// 已挂路径的方法不匹配（405 + native axum 同款 allow 头、空体）
    MethodNotAllowed { allow: &'static str },
    /// 进入路由匹配（含未匹配 → [`RouteKind::NotFound`]）
    Route(RouteKind),
}

/// `/api` 路径判定：`/api` 本身与 `/api/*` 为 true（dispatch 原资产面分流
/// `path != "/api" && !path.starts_with("/api/")` 的反面；大小写敏感、按段）。
fn is_api_path(path: &str) -> bool {
    path == "/api" || path.starts_with("/api/")
}

/// 路径级匹配（不看方法）：逐字镜像 native axum 已挂路由表——health/tree/file/
/// mounts/kroki 精确路径 + `/api/mounts/{index}` 单段模板（`{index}` 只匹配一个
/// 非空段；空段 `/api/mounts/`、多段 `/api/mounts/a/b`、尾斜杠 `/api/mounts/0/`
/// 不命中 → fallback 404）。worker 未挂载的 native 路由（search/events/ticket/
/// compute）不在表内 → 与 native 未启用 `--compute` 时 compute 路径同形态
/// （fallback 404 不经鉴权）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PathMatch {
    Health,
    Tree,
    File,
    Mounts,
    MountsIndex,
    Kroki,
}

impl PathMatch {
    /// 保护路径（Bearer 组内）：health 是唯一公开路由（native `public` router）。
    fn is_protected(self) -> bool {
        self != PathMatch::Health
    }
}

fn path_match(path: &str) -> Option<PathMatch> {
    match path {
        "/api/health" => Some(PathMatch::Health),
        "/api/tree" => Some(PathMatch::Tree),
        "/api/file" => Some(PathMatch::File),
        "/api/mounts" => Some(PathMatch::Mounts),
        "/api/kroki" => Some(PathMatch::Kroki),
        _ => {
            let rest = path.strip_prefix("/api/mounts/")?;
            if !rest.is_empty() && !rest.contains('/') {
                Some(PathMatch::MountsIndex)
            } else {
                None
            }
        }
    }
}

/// `DELETE /api/mounts/{index}` 的 index 段解析（`str::parse::<usize>()` 语义
/// 原样保留：`"+1"`/`"007"` 合法；空/负/空白/多段/溢出非法）。
fn mount_index(path: &str) -> Option<usize> {
    path.strip_prefix("/api/mounts/")?.parse::<usize>().ok()
}

/// 是否需要读取 `Authorization` 头：仅**已挂保护路径**（`path_match` 命中且
/// 非 health）且 `token = None` 以外且非 `OPTIONS` 预检——未匹配路径走
/// fallback 404 不读头（native fallback 在 auth_mw 之外，请求头读取失败面
/// 不扩大）。dispatch 仅在 true 时执行 `req.headers().get("authorization")?`，
/// 随后把结果交 [`decide`]。
pub fn needs_auth_header(path: &str, method: &Method, expected: Option<&str>) -> bool {
    path_match(path).is_some_and(PathMatch::is_protected)
        && expected.is_some()
        && *method != Method::Options
}

/// 鉴权判定（原 `authorize` 的校验体）：期望 token 在场时，`Authorization`
/// 头必须解析为 Bearer（scheme 大小写不敏感）且与期望值 constant-time 相等；
/// `authorization` 为 None（缺头/按 [`needs_auth_header`] 未读取）→ 拒。
fn authorized(expected: &str, authorization: Option<&str>) -> bool {
    authorization
        .and_then(auth::bearer_token)
        .is_some_and(|provided| auth::check(provided, expected))
}

/// 鉴权门是否拒绝：仅「需读头」组合（[`needs_auth_header`]）且校验不过。
fn auth_rejected(
    path: &str,
    method: &Method,
    expected: Option<&str>,
    authorization: Option<&str>,
) -> bool {
    needs_auth_header(path, method, expected)
        && expected.is_some_and(|expected| !authorized(expected, authorization))
}

/// 已挂路径的方法分派（native MethodRouter 同构）：合法方法 → 路由类别；
/// 其余方法 → 405 + axum 逐字 allow 头（`/api/mounts` 路由定义为
/// `post(...).get(...)` → `"POST,GET,HEAD"`；get 路由 `"GET,HEAD"`）。
fn route_for(path: &str, pm: PathMatch, method: &Method) -> DispatchDecision {
    use DispatchDecision::{InvalidMountIndex, MethodNotAllowed as MNA, Route};
    use RouteKind as K;
    use PathMatch as P;
    match pm {
        P::Health => match method {
            Method::Get | Method::Head => Route(K::Health),
            _ => MNA { allow: "GET,HEAD" },
        },
        P::Tree => match method {
            Method::Get | Method::Head => Route(K::Tree),
            _ => MNA { allow: "GET,HEAD" },
        },
        P::File => match method {
            Method::Get | Method::Head => Route(K::File),
            _ => MNA { allow: "GET,HEAD" },
        },
        P::Mounts => match method {
            Method::Get | Method::Head => Route(K::MountsManifest),
            Method::Post => Route(K::MountsRegister),
            _ => MNA { allow: "POST,GET,HEAD" },
        },
        P::Kroki => match method {
            Method::Post => Route(K::Kroki),
            _ => MNA { allow: "POST" },
        },
        P::MountsIndex => match method {
            Method::Delete => match mount_index(path) {
                Some(index) => Route(K::MountsUnregister { index: Some(index) }),
                None => InvalidMountIndex,
            },
            _ => MNA { allow: "DELETE" },
        },
    }
}

/// 完整分发决策（资产面 → 路径匹配 → 鉴权门 → 方法匹配，次序不可交换）：
/// 1. 非 `/api*` → [`DispatchDecision::Assets`]（不经鉴权）；
/// 2. 路径未匹配已挂路由表 → [`DispatchDecision::Route`]`(NotFound)`（404，
///    不经鉴权——native fallback 在 auth_mw 之外）；
/// 3. 已挂保护路径（非 health）在 `expected` 为 Some 且非 OPTIONS 时校验
///    `authorization`（[`auth::bearer_token`] → [`auth::check`]），不符 →
///    [`DispatchDecision::Unauthorized`]；
/// 4. 方法分派（[`route_for`]）：合法 → 路由类别；`DELETE /api/mounts/{index}`
///    index 解析失败 → [`DispatchDecision::InvalidMountIndex`]；其余 →
///    [`DispatchDecision::MethodNotAllowed`]。
///
/// `expected` 即 `core.token.as_deref()`：`None` 全放行（native 无 token 部署
/// 免鉴权语义；worker 装配 fail-closed 后不可达的纯类型防御）。
/// `authorization` 由调用方按 [`needs_auth_header`] 决定是否读取（false 时传 `None`）。
pub fn decide(
    path: &str,
    method: &Method,
    expected: Option<&str>,
    authorization: Option<&str>,
) -> DispatchDecision {
    if !is_api_path(path) {
        return DispatchDecision::Assets;
    }
    let Some(pm) = path_match(path) else {
        return DispatchDecision::Route(RouteKind::NotFound);
    };
    if auth_rejected(path, method, expected, authorization) {
        return DispatchDecision::Unauthorized;
    }
    route_for(path, pm, method)
}

/// `/api/file` locate 前置语法闸（C2 parity）：Range 语法非法在文件存在性之前
/// 即拒 416（size 未知形态 `bytes */*`）——委托 [`should_pre_reject_range`]；
/// If-Range 在场 / 多区间 / 越界合法语法 / 空 Range 头均放行（交 locate 后由
/// [`file_range_plan`] 定界）。
pub fn file_pre_reject(if_range_present: bool, range_header: Option<&str>) -> bool {
    should_pre_reject_range(if_range_present, range_header)
}

/// `/api/file` locate 后的 Range 定界计划（If-Range 优先 → 多区间忽略 →
/// 语法+定界）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileRangePlan {
    /// 200 全量：无 Range / If-Range 在场（RFC 9110 §13.1.5 忽略 Range）/
    /// 多区间（RFC 9110 §14.2 忽略 Range，BUG-47）
    Full,
    /// 206 窗口 `(start, len)`
    Partial { start: u64, len: u64 },
    /// 416 `Content-Range: bytes */{size}`（语法合法但不可满足）
    NotSatisfiable,
}

/// locate 后（size 已知）的 Range 定界纯判定——镜像 dispatch 原内联分支
/// （If-Range 优先；多区间 filter；`parse_range` 的 Ok(Some)/Ok(None)/Err）。
/// `Ok(None)` 防御性归 Full（现 `parse_range` 空串走 Err）。
pub fn file_range_plan(
    if_range_present: bool,
    range_header: Option<&str>,
    size: u64,
) -> FileRangePlan {
    if if_range_present {
        return FileRangePlan::Full;
    }
    let Some(header) = range_header.filter(|h| !has_multiple_ranges(h)) else {
        return FileRangePlan::Full;
    };
    match parse_range(header, size) {
        Ok(Some((start, len))) => FileRangePlan::Partial { start, len },
        Ok(None) => FileRangePlan::Full,
        Err(()) => FileRangePlan::NotSatisfiable,
    }
}

/// 非 `/api/*` 资产缺失面的分流计划（`not_found_handling = "none"` 下进到
/// worker 的非 /api 请求即资产缺失）：
/// - 资产扩展名路径缺失（[`is_asset_path`]：`.wasm/.scm/.mjs/.css`，大小写
///   不敏感）→ [`FallbackPlan::AssetNotFound`]（404 "asset not found"；C1
///   前科纪律：不得以 200 index.html 兜底）；
/// - 其余路径有 ASSETS binding → [`FallbackPlan::ServeIndex`]（SPA fallback
///   经 binding fetch `index.html`）；
/// - 无 ASSETS binding（裸 worker 形态）→ [`FallbackPlan::NotFound`]。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FallbackPlan {
    AssetNotFound,
    ServeIndex,
    NotFound,
}

/// 资产缺失分流判定：资产扩展名判定先于 binding 是否在场（资产路径即使有
/// binding 也必须 404 不回 HTML）。
pub fn fallback_plan(path: &str, has_assets_binding: bool) -> FallbackPlan {
    if is_asset_path(path) {
        FallbackPlan::AssetNotFound
    } else if has_assets_binding {
        FallbackPlan::ServeIndex
    } else {
        FallbackPlan::NotFound
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http::strip_base_path;

    const TOKEN: &str = "tok";
    const GOOD_AUTH: Option<&str> = Some("Bearer tok");

    /// `/api` 路径判定按段且大小写敏感：`/api`、`/api/*` 命中；近邻前缀
    /// （`/apifoo`、`/api2`）、大小写变体、未剥 base 前缀与根路径均不命中。
    #[test]
    fn is_api_path_requires_exact_api_segment() {
        for p in ["/api", "/api/", "/api/health", "/api/tree", "/api//health", "/api/mounts/0"] {
            assert!(is_api_path(p), "{p}");
        }
        for p in [
            "/apifoo",
            "/api2",
            "/API",
            "/API/health",
            "/",
            "/index.html",
            "/docs/api/health",
            "",
        ] {
            assert!(!is_api_path(p), "{p}");
        }
    }

    /// 路径级匹配逐字镜像 native axum 路由表：精确路由 + `/api/mounts/{index}`
    /// 单段模板（空段/多段/尾斜杠不命中）；未挂载 native 路由与近邻路径均 None。
    #[test]
    fn path_match_mirrors_native_route_table() {
        assert_eq!(path_match("/api/health"), Some(PathMatch::Health));
        assert_eq!(path_match("/api/tree"), Some(PathMatch::Tree));
        assert_eq!(path_match("/api/file"), Some(PathMatch::File));
        assert_eq!(path_match("/api/mounts"), Some(PathMatch::Mounts));
        assert_eq!(path_match("/api/kroki"), Some(PathMatch::Kroki));
        for p in ["/api/mounts/0", "/api/mounts/abc", "/api/mounts/+1", "/api/mounts/007"] {
            assert_eq!(path_match(p), Some(PathMatch::MountsIndex), "{p}");
        }
        for p in [
            "/api",
            "/api/",
            "/api/typo",
            "/api/health/",
            "/api/healthz",
            "/api/tree/",
            "/api/mounts/",
            "/api/mounts/0/",
            "/api/mounts/a/b",
            "/api//health",
            "/api/search",
            "/api/events",
            "/api/ticket",
            "/api/compute/highlight",
            "/",
            "/index.html",
            "/apifoo",
            "/API/health",
        ] {
            assert_eq!(path_match(p), None, "{p}");
        }
    }

    /// `needs_auth_header`：仅已挂保护路径（非 health）且 token 在场且非
    /// OPTIONS 才读头——未匹配路径（fallback 404 不经鉴权）不读头；资产面不读头。
    #[test]
    fn needs_auth_header_only_for_matched_protected_paths() {
        for p in ["/api/tree", "/api/file", "/api/mounts", "/api/mounts/0", "/api/kroki"] {
            assert!(needs_auth_header(p, &Method::Get, Some(TOKEN)), "{p}");
            assert!(needs_auth_header(p, &Method::Put, Some(TOKEN)), "{p}");
            assert!(!needs_auth_header(p, &Method::Get, None), "{p}");
            assert!(!needs_auth_header(p, &Method::Options, Some(TOKEN)), "{p}");
        }
        // health 公开、OPTIONS 豁免
        assert!(!needs_auth_header("/api/health", &Method::Get, Some(TOKEN)));
        // 未匹配 /api/* 路径不读头（native fallback 在 auth_mw 之外）
        for p in ["/api/typo", "/api/mounts/", "/api/mounts/a/b", "/api/health/", "/api"] {
            assert!(!needs_auth_header(p, &Method::Get, Some(TOKEN)), "{p}");
        }
        for p in ["/", "/index.html", "/docs/api/health", "/API/health", "/apifoo"] {
            assert!(!needs_auth_header(p, &Method::Get, Some(TOKEN)), "{p}");
        }
    }

    /// 路由全矩阵：每条已挂路径遍历 `worker::Method::all()` 全 10 变体（含
    /// Put/Patch/Connect/Trace/Report，合法鉴权下）：合法方法 → 路由类别；
    /// 其余方法 → 405 + axum 逐字 allow 头；未匹配 /api/* 路径任意方法 →
    /// Route(NotFound)；非 /api* 路径任意方法 → Assets。
    #[test]
    fn decide_route_matrix_exhaustive_over_all_methods() {
        use DispatchDecision::{MethodNotAllowed as MNA, Route};
        use RouteKind::{
            File, Health, Kroki, MountsManifest, MountsRegister, MountsUnregister, NotFound, Tree,
        };

        type Expect = fn(&Method) -> DispatchDecision;
        let route_cases: &[(&str, Expect)] = &[
            ("/api/health", |m| match m {
                Method::Get | Method::Head => Route(Health),
                _ => MNA { allow: "GET,HEAD" },
            }),
            ("/api/tree", |m| match m {
                Method::Get | Method::Head => Route(Tree),
                _ => MNA { allow: "GET,HEAD" },
            }),
            ("/api/file", |m| match m {
                Method::Get | Method::Head => Route(File),
                _ => MNA { allow: "GET,HEAD" },
            }),
            ("/api/mounts", |m| match m {
                Method::Get | Method::Head => Route(MountsManifest),
                Method::Post => Route(MountsRegister),
                _ => MNA { allow: "POST,GET,HEAD" },
            }),
            ("/api/kroki", |m| match m {
                Method::Post => Route(Kroki),
                _ => MNA { allow: "POST" },
            }),
            ("/api/mounts/0", |m| match m {
                Method::Delete => Route(MountsUnregister { index: Some(0) }),
                _ => MNA { allow: "DELETE" },
            }),
            ("/api/mounts/abc", |m| match m {
                Method::Delete => DispatchDecision::InvalidMountIndex,
                _ => MNA { allow: "DELETE" },
            }),
        ];
        let not_found_cases = [
            "/api",
            "/api/",
            "/api/typo",
            "/api/mounts/",
            "/api/mounts/0/",
            "/api/mounts/a/b",
            "/api/health/",
            "/api/search",
            "/api/events",
            "/api/ticket",
            "/api/compute/diagram",
        ];
        let asset_cases = [
            "/",
            "/index.html",
            "/apifoo",
            "/API/health",
            "/docs/api/health",
        ];

        for (path, expect) in route_cases {
            for method in Method::all() {
                assert_eq!(
                    decide(path, &method, Some(TOKEN), GOOD_AUTH),
                    expect(&method),
                    "path={path} method={method:?}",
                );
            }
        }
        for path in not_found_cases {
            for method in Method::all() {
                assert_eq!(
                    decide(path, &method, Some(TOKEN), GOOD_AUTH),
                    Route(NotFound),
                    "path={path} method={method:?}",
                );
            }
        }
        for path in asset_cases {
            for method in Method::all() {
                assert_eq!(
                    decide(path, &method, Some(TOKEN), GOOD_AUTH),
                    DispatchDecision::Assets,
                    "path={path} method={method:?}",
                );
            }
        }
    }

    /// 对齐 native axum 的组合次序锁：资产面 → 路径匹配（未匹配 404 不经鉴权）
    /// → 鉴权门 → 方法匹配（405 + allow）。逐条对应 native 实测矩阵。
    #[test]
    fn decide_combines_asset_path_auth_and_method_in_native_order() {
        use DispatchDecision::{Assets, InvalidMountIndex, MethodNotAllowed as MNA, Route, Unauthorized};
        use RouteKind::{NotFound, Tree};

        // 资产面最先：非 /api 路径无头、有 token、任意方法均 Assets
        for path in ["/", "/index.html", "/docs/api/health", "/API/health", "/apifoo"] {
            for method in Method::all() {
                assert_eq!(decide(path, &method, Some(TOKEN), None), Assets, "{path} {method:?}");
            }
        }
        // (a) 未匹配 /api/*：无头/坏头/合法头一律 404（native fallback 在鉴权外）
        for auth in [None, Some("Bearer wrong"), GOOD_AUTH] {
            for method in Method::all() {
                assert_eq!(
                    decide("/api/typo", &method, Some(TOKEN), auth),
                    Route(NotFound),
                    "{method:?} {auth:?}",
                );
            }
        }
        // (b) 已挂路径 + 错误方法：保护路径无头先 401、合法头 405；health 公开 405
        assert_eq!(decide("/api/tree", &Method::Put, Some(TOKEN), None), Unauthorized);
        assert_eq!(
            decide("/api/tree", &Method::Put, Some(TOKEN), Some("Bearer wrong")),
            Unauthorized,
        );
        assert_eq!(
            decide("/api/tree", &Method::Put, Some(TOKEN), GOOD_AUTH),
            MNA { allow: "GET,HEAD" },
        );
        assert_eq!(
            decide("/api/health", &Method::Post, Some(TOKEN), None),
            MNA { allow: "GET,HEAD" },
        );
        // OPTIONS 预检豁免鉴权，但方法不匹配 → 405（native 实测 /api/tree 无头 405）
        for auth in [None, Some("Basic x"), GOOD_AUTH] {
            assert_eq!(
                decide("/api/tree", &Method::Options, Some(TOKEN), auth),
                MNA { allow: "GET,HEAD" },
                "{auth:?}",
            );
        }
        assert_eq!(
            decide("/api/health", &Method::Options, Some(TOKEN), None),
            MNA { allow: "GET,HEAD" },
        );
        assert_eq!(
            decide("/api/nope", &Method::Options, Some(TOKEN), None),
            Route(NotFound),
        );
        // mounts 各路由 allow 头与 native 一致
        assert_eq!(
            decide("/api/mounts", &Method::Delete, Some(TOKEN), GOOD_AUTH),
            MNA { allow: "POST,GET,HEAD" },
        );
        assert_eq!(
            decide("/api/mounts/0", &Method::Get, Some(TOKEN), None),
            Unauthorized,
        );
        assert_eq!(
            decide("/api/mounts/0", &Method::Get, Some(TOKEN), GOOD_AUTH),
            MNA { allow: "DELETE" },
        );
        assert_eq!(
            decide("/api/kroki", &Method::Get, Some(TOKEN), None),
            Unauthorized,
        );
        assert_eq!(
            decide("/api/kroki", &Method::Get, Some(TOKEN), GOOD_AUTH),
            MNA { allow: "POST" },
        );
        // 非法 index 只在 DELETE 且合法鉴权后才判（GET 落 405 不落 400）
        assert_eq!(
            decide("/api/mounts/abc", &Method::Get, Some(TOKEN), GOOD_AUTH),
            MNA { allow: "DELETE" },
        );
        assert_eq!(
            decide("/api/mounts/abc", &Method::Delete, Some(TOKEN), None),
            Unauthorized,
        );
        assert_eq!(
            decide("/api/mounts/abc", &Method::Delete, Some(TOKEN), GOOD_AUTH),
            InvalidMountIndex,
        );
        // health 免鉴权不意味着方法匹配
        assert_eq!(decide("/api/health", &Method::Get, Some(TOKEN), None), Route(RouteKind::Health));
        // token=None（native 无 token 部署语义）：保护路径放行照常鉴路由/方法
        assert_eq!(decide("/api/tree", &Method::Get, None, None), Route(Tree));
        assert_eq!(decide("/api/health", &Method::Get, None, None), Route(RouteKind::Health));
        assert_eq!(decide("/api/typo", &Method::Get, None, None), Route(NotFound));
        assert_eq!(
            decide("/api/tree", &Method::Put, None, None),
            MNA { allow: "GET,HEAD" },
        );
        assert_eq!(decide("/", &Method::Get, None, None), Assets);
    }

    /// `needs_auth_header` 与 `decide` 的鉴权条件必须同源：直接锁归口（保护
    /// 路径非 OPTIONS 才读头），再以全矩阵不变量交叉验证——true 时缺头/坏头
    /// 必拒、合法 Bearer 必过鉴权；false 时头内容不影响决策（含未匹配路径与
    /// OPTIONS 预检）。
    #[test]
    fn needs_auth_header_matches_decide_auth_bypass_branches() {
        use DispatchDecision::Unauthorized;

        let paths = [
            "/api/health",
            "/api/tree",
            "/api/file",
            "/api/mounts",
            "/api/kroki",
            "/api/mounts/0",
            "/api/mounts/abc",
            "/api/typo",
            "/api/mounts/",
            "/api/mounts/a/b",
            "/api",
            "/api/",
            "/api/health/",
            "/api/healthz",
            "/",
            "/index.html",
            "/API/health",
            "/apifoo",
        ];
        for path in paths {
            for method in Method::all() {
                for expected in [None, Some(TOKEN)] {
                    let need = needs_auth_header(path, &method, expected);
                    let no_header = decide(path, &method, expected, None);
                    let bad_header = decide(path, &method, expected, Some("Bearer wrong"));
                    let good_header = decide(path, &method, expected, GOOD_AUTH);
                    if need {
                        assert_eq!(no_header, Unauthorized, "{path} {method:?} {expected:?}");
                        assert_eq!(bad_header, Unauthorized, "{path} {method:?} {expected:?}");
                        assert_ne!(good_header, Unauthorized, "{path} {method:?} {expected:?}");
                    } else {
                        assert_eq!(no_header, bad_header, "{path} {method:?} {expected:?}");
                        assert_eq!(no_header, good_header, "{path} {method:?} {expected:?}");
                    }
                }
            }
        }
    }

    /// Bearer 校验语义：scheme 大小写不敏感（RFC 7235）+ 尾随空白 trim +
    /// constant-time 全串比较；缺头/空头/非 Bearer/错 token 一律 401；未匹配
    /// 路径任何头都 404（鉴权不参与）；health 不受头影响。
    #[test]
    fn decide_bearer_token_forms_and_mismatches() {
        use DispatchDecision::{Route, Unauthorized};

        let ok = Route(RouteKind::Tree);
        assert_eq!(decide("/api/tree", &Method::Get, Some(TOKEN), Some("Bearer tok")), ok);
        assert_eq!(decide("/api/tree", &Method::Get, Some(TOKEN), Some("bearer tok")), ok);
        assert_eq!(
            decide("/api/tree", &Method::Get, Some(TOKEN), Some("BEARER  tok ")),
            ok,
        );
        for bad in [
            None,
            Some(""),
            Some("Bearer"),
            Some("Bearer "),
            Some("Basic tok"),
            Some("Bearer wrong"),
            Some("Bearer tok2"),
            Some("Bearer  wrong"),
            Some("tok"),
        ] {
            assert_eq!(
                decide("/api/tree", &Method::Get, Some(TOKEN), bad),
                Unauthorized,
                "{bad:?}",
            );
        }
        for bad in [Some("Bearer wrong"), GOOD_AUTH] {
            assert_eq!(
                decide("/api/typo", &Method::Get, Some(TOKEN), bad),
                Route(RouteKind::NotFound),
                "{bad:?}",
            );
            assert_eq!(
                decide("/api/health", &Method::Get, Some(TOKEN), bad),
                Route(RouteKind::Health),
                "{bad:?}",
            );
        }
    }

    /// mounts index 解析沿用 `str::parse::<usize>()` 语义（"+1"/"007" 合法，
    /// 空/负/空白/多段/尾斜杠/溢出非法 → InvalidMountIndex）；非 DELETE 方法
    /// 落 405 allow DELETE（不解析 index），无头仍先 401。
    #[test]
    fn match_route_parses_mount_index_with_usize_semantics() {
        use DispatchDecision::{InvalidMountIndex, MethodNotAllowed as MNA, Route, Unauthorized};

        let delete = Method::Delete;
        let with_auth = |path: &str, method: &Method| decide(path, method, Some(TOKEN), GOOD_AUTH);

        for (path, index) in [
            ("/api/mounts/0", 0usize),
            ("/api/mounts/42", 42),
            ("/api/mounts/+1", 1),
            ("/api/mounts/007", 7),
        ] {
            assert_eq!(
                with_auth(path, &delete),
                Route(RouteKind::MountsUnregister { index: Some(index) }),
                "{path}",
            );
            assert_eq!(mount_index(path), Some(index), "{path}");
        }
        for path in [
            "/api/mounts/abc",
            "/api/mounts/-1",
            "/api/mounts/ 1",
            "/api/mounts/1 ",
            "/api/mounts/99999999999999999999999999999",
        ] {
            assert_eq!(with_auth(path, &delete), InvalidMountIndex, "{path}");
            assert_eq!(mount_index(path), None, "{path}");
            assert_eq!(with_auth(path, &Method::Get), MNA { allow: "DELETE" }, "{path}");
            assert_eq!(with_auth(path, &Method::Post), MNA { allow: "DELETE" }, "{path}");
            assert_eq!(decide(path, &delete, Some(TOKEN), None), Unauthorized, "{path}");
        }
        // 空段/多段/尾斜杠不命中模板 → fallback 404（不经鉴权）
        for path in ["/api/mounts/", "/api/mounts/1/2", "/api/mounts/0/"] {
            assert_eq!(with_auth(path, &delete), Route(RouteKind::NotFound), "{path}");
            assert_eq!(decide(path, &delete, Some(TOKEN), None), Route(RouteKind::NotFound), "{path}");
        }
        // 精确路径 /api/mounts 不接受 DELETE / PUT 等：405 allow POST,GET,HEAD
        assert_eq!(
            with_auth("/api/mounts", &delete),
            MNA { allow: "POST,GET,HEAD" },
        );
        assert_eq!(
            with_auth("/api/mounts", &Method::Put),
            MNA { allow: "POST,GET,HEAD" },
        );
    }

    /// 近邻路径不命中路由表（带合法 Bearer / 无头均 404，不经鉴权——与 native
    /// fallback 一致）；HEAD 与 GET 同臂。
    #[test]
    fn near_miss_api_paths_fall_through_to_not_found_without_auth() {
        use DispatchDecision::Route;

        for (path, method) in [
            ("/api/health/", &Method::Get),
            ("/api/healthz", &Method::Get),
            ("/api/tree/", &Method::Get),
            ("/api/file/", &Method::Get),
            ("/api/mounts/", &Method::Get),
            ("/api/mounts/", &Method::Post),
            ("/api/kroki/", &Method::Post),
            ("/api//health", &Method::Get),
        ] {
            for auth in [None, GOOD_AUTH] {
                assert_eq!(
                    decide(path, method, Some(TOKEN), auth),
                    Route(RouteKind::NotFound),
                    "{path} {method:?} {auth:?}",
                );
            }
        }
        assert_eq!(
            decide("/api/health", &Method::Head, Some(TOKEN), None),
            Route(RouteKind::Health),
        );
        assert_eq!(
            decide("/api/tree", &Method::Head, Some(TOKEN), GOOD_AUTH),
            Route(RouteKind::Tree),
        );
        assert_eq!(
            decide("/api/file", &Method::Head, Some(TOKEN), GOOD_AUTH),
            Route(RouteKind::File),
        );
        assert_eq!(
            decide("/api/mounts", &Method::Head, Some(TOKEN), GOOD_AUTH),
            Route(RouteKind::MountsManifest),
        );
    }

    /// base-path 剥离（dispatch 入口）串联决策：剥后归位 `/api/*` 才进路径
    /// 匹配；前缀本身剥成 `/` → 资产面；近邻前缀不误剥（仍非 /api → 资产面）；
    /// 未剥的 `/docs/api/health` 不是 `/api*` → 资产面。
    #[test]
    fn base_path_strip_chains_into_dispatch_decision() {
        use DispatchDecision::{Assets, Route, Unauthorized};

        let get = Method::Get;

        let p = strip_base_path("/docs", "/docs/api/health");
        assert_eq!(p, "/api/health");
        assert_eq!(decide(p, &get, Some(TOKEN), None), Route(RouteKind::Health));

        let p = strip_base_path("/docs", "/docs/api/tree");
        assert_eq!(decide(p, &get, Some(TOKEN), None), Unauthorized);
        assert_eq!(decide(p, &get, Some(TOKEN), GOOD_AUTH), Route(RouteKind::Tree));

        let p = strip_base_path("/docs", "/docs/api/mounts/3");
        assert_eq!(
            decide(p, &Method::Delete, Some(TOKEN), GOOD_AUTH),
            Route(RouteKind::MountsUnregister { index: Some(3) }),
        );

        let p = strip_base_path("/docs", "/docs");
        assert_eq!(p, "/");
        assert_eq!(decide(p, &get, Some(TOKEN), None), Assets);

        let p = strip_base_path("/docs", "/docsx/api/health");
        assert_eq!(decide(p, &get, Some(TOKEN), None), Assets);

        assert_eq!(decide("/docs/api/health", &get, Some(TOKEN), None), Assets);

        let p = strip_base_path("", "/api/health");
        assert_eq!(decide(p, &get, Some(TOKEN), None), Route(RouteKind::Health));
    }

    /// file 前置语法闸（C2 parity）：仅非法 Range 语法且无 If-Range/多区间时
    /// locate 前即拒；空头/合法语法/越界语法/If-Range 在场/多区间均放行。
    #[test]
    fn file_pre_reject_gates_syntax_only() {
        assert!(file_pre_reject(false, Some("bytes=x-y")));
        assert!(file_pre_reject(false, Some("units=0-1")));
        assert!(file_pre_reject(false, Some("bytes=-")));
        assert!(!file_pre_reject(false, Some("bytes=0-1")));
        assert!(!file_pre_reject(false, Some("")));
        assert!(!file_pre_reject(false, None));
        assert!(!file_pre_reject(true, Some("bytes=x-y")));
        assert!(!file_pre_reject(false, Some("bytes=0-1,3-4")));
        assert!(!file_pre_reject(false, Some("bytes=999999-")));
    }

    /// file locate 后 Range 定界编排：If-Range 优先（忽略 Range 回 200）→
    /// 多区间忽略（BUG-47）→ 单区间命中 Partial（尾钳制）→ 不可满足
    /// NotSatisfiable；空 Range 头前置闸放行但定界 Err → NotSatisfiable。
    #[test]
    fn file_range_plan_mirrors_if_range_and_multirange_order() {
        use FileRangePlan::{Full, NotSatisfiable, Partial};

        let size = 11;
        assert_eq!(file_range_plan(false, None, size), Full);
        assert_eq!(file_range_plan(false, Some("bytes=0-1"), size), Partial { start: 0, len: 2 });
        assert_eq!(file_range_plan(false, Some("bytes=6-"), size), Partial { start: 6, len: 5 });
        assert_eq!(file_range_plan(false, Some("bytes=-4"), size), Partial { start: 7, len: 4 });
        assert_eq!(file_range_plan(false, Some("bytes=2-999"), size), Partial { start: 2, len: 9 });

        assert_eq!(file_range_plan(false, Some("bytes=11-"), size), NotSatisfiable);
        assert_eq!(file_range_plan(false, Some("bytes=-0"), size), NotSatisfiable);
        assert_eq!(file_range_plan(false, Some("bytes=5-4"), size), NotSatisfiable);
        assert_eq!(file_range_plan(false, Some("bytes=x-y"), size), NotSatisfiable);
        assert_eq!(file_range_plan(false, Some(""), size), NotSatisfiable);

        assert_eq!(file_range_plan(true, Some("bytes=0-1"), size), Full);
        assert_eq!(file_range_plan(true, Some("bytes=999999-"), size), Full);
        assert_eq!(file_range_plan(true, Some("bytes=x-y"), size), Full);
        assert_eq!(file_range_plan(false, Some("bytes=0-1,3-4"), size), Full);
    }

    /// 资产缺失分流（C1 纪律）：资产扩展名路径（大小写不敏感）无论是否有
    /// binding 都 AssetNotFound 不回 HTML；SPA 路由形态有 binding → ServeIndex、
    /// 无 binding → NotFound。
    #[test]
    fn fallback_plan_splits_asset_404_spa_index_and_no_binding() {
        use FallbackPlan::{AssetNotFound, NotFound, ServeIndex};

        for p in [
            "/grammars/rust.wasm",
            "/grammars/113/injections.scm",
            "/_app/immutable/chunks/diagram.mjs",
            "/_app/immutable/assets/layout.css",
            "/assets/LOGO.WASM",
        ] {
            assert_eq!(fallback_plan(p, true), AssetNotFound, "{p}");
            assert_eq!(fallback_plan(p, false), AssetNotFound, "{p}");
        }
        for p in ["/", "/workspace/docs", "/grammars/manifest.json", "/a.wasm/b"] {
            assert_eq!(fallback_plan(p, true), ServeIndex, "{p}");
            assert_eq!(fallback_plan(p, false), NotFound, "{p}");
        }
    }
}
