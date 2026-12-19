//! worker 路由分发决策纯函数面（host 恒编译、native 单测覆盖）：
//! `dispatch.rs` 被 `#[cfg(target_family = "wasm")]` 门控无法 host 单测，
//! 「资产面 → 鉴权门 → 路由匹配」的完整决策次序抽出至此，dispatch 只按
//! [`DispatchDecision`] 执行 handler/响应构造——host 单测锁住组合语义，
//! 防止 dispatch 静默退化（次序交换、漏接谓词、鉴权门被绕过等）。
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

/// 完整分发决策：资产面 → 鉴权门 → 路由匹配三步次序的单源。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DispatchDecision {
    /// 非 `/api/*` 资产缺失面（不经鉴权；dispatch 转 `assets_fallback`）
    Assets,
    /// 鉴权门拒绝（401 + `www-authenticate: Bearer`）
    Unauthorized,
    /// `DELETE /api/mounts/{index}` 的 index 段解析失败（400 invalid mount index）
    InvalidMountIndex,
    /// 进入路由匹配（含未匹配 → [`RouteKind::NotFound`]）
    Route(RouteKind),
}

/// `/api` 路径判定：`/api` 本身与 `/api/*` 为 true（dispatch 原资产面分流
/// `path != "/api" && !path.starts_with("/api/")` 的反面；大小写敏感、按段）。
fn is_api_path(path: &str) -> bool {
    path == "/api" || path.starts_with("/api/")
}

/// 鉴权分组谓词：仅 `/api/*` 且非 `/api/health` 的路径进 Bearer 组——非 /api
/// 路径走资产面（原实现隐含「输入必为 /api*」前置条件，此处显式并入，防止
/// 重排调用把静态资产误拦 401）。health 是唯一鉴权豁免路径。
fn requires_auth(path: &str) -> bool {
    is_api_path(path) && path != "/api/health"
}

/// 是否需要读取 `Authorization` 头：与旧 `authorize` 早退分支同序——资产面 /
/// health / `token = None`（fail-closed 装配后不可达，纯类型防御）/ `OPTIONS`
/// 预检均不读头（请求头读取失败面不扩大）。dispatch 仅在 true 时执行
/// `req.headers().get("authorization")?`，随后把结果交 [`decide`]。
pub fn needs_auth_header(path: &str, method: &Method, expected: Option<&str>) -> bool {
    requires_auth(path) && expected.is_some() && *method != Method::Options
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

/// 方法+路径 → 路由类别（逐臂镜像 dispatch 原 match，判定次序与语义不动）：
/// health/tree/file/mounts 的 GET|HEAD、mounts 的 POST、kroki 的 POST、
/// mounts/{index} 的 DELETE；其余一切组合 → [`RouteKind::NotFound`]。
fn match_route(path: &str, method: &Method) -> RouteKind {
    match method {
        Method::Get | Method::Head if path == "/api/health" => RouteKind::Health,
        Method::Get | Method::Head if path == "/api/tree" => RouteKind::Tree,
        Method::Get | Method::Head if path == "/api/file" => RouteKind::File,
        Method::Get | Method::Head if path == "/api/mounts" => RouteKind::MountsManifest,
        Method::Post if path == "/api/mounts" => RouteKind::MountsRegister,
        Method::Post if path == "/api/kroki" => RouteKind::Kroki,
        Method::Delete if path.starts_with("/api/mounts/") => RouteKind::MountsUnregister {
            // 既有 `str::parse::<usize>()` 语义原样保留（"+1" → Ok(1)；
            // ""/"-1"/" 1"/"1/2" → Err → None）
            index: path["/api/mounts/".len()..].parse::<usize>().ok(),
        },
        _ => RouteKind::NotFound,
    }
}

/// 完整分发决策（资产面 → 鉴权门 → 路由匹配，次序不可交换）：
/// 1. 非 `/api*` → [`DispatchDecision::Assets`]（不经鉴权）；
/// 2. `/api/*` 且非 health 在 `expected` 为 Some 且非 OPTIONS 时校验
///    `authorization`（[`auth::bearer_token`] → [`auth::check`]），不符 →
///    [`DispatchDecision::Unauthorized`]；
/// 3. 路由匹配（[`match_route`]）；`DELETE /api/mounts/{index}` 的 index
///    解析失败 → [`DispatchDecision::InvalidMountIndex`]。
///
/// `expected` 即 `core.token.as_deref()`：`None` 全放行（fail-closed 装配后
/// 不可达的纯类型防御，与旧 `authorize` 同语义）。`authorization` 由调用方按
/// [`needs_auth_header`] 决定是否读取（false 时传 `None`）。
pub fn decide(
    path: &str,
    method: &Method,
    expected: Option<&str>,
    authorization: Option<&str>,
) -> DispatchDecision {
    if !is_api_path(path) {
        return DispatchDecision::Assets;
    }
    if auth_rejected(path, method, expected, authorization) {
        return DispatchDecision::Unauthorized;
    }
    match match_route(path, method) {
        RouteKind::MountsUnregister { index: None } => DispatchDecision::InvalidMountIndex,
        kind => DispatchDecision::Route(kind),
    }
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

    /// 鉴权分组谓词只对 `/api/*` 且非 health 的路径为真：非 /api 静态资产面
    /// 一律 false（防重排调用把资产误拦 401）；health 精确匹配是唯一豁免
    /// （`/api/health/`、`/api/healthz` 仍入 Bearer 组）。
    #[test]
    fn requires_auth_is_api_scoped_and_excludes_health_only() {
        for p in [
            "/",
            "/index.html",
            "/docs/api/health",
            "/API/health",
            "/apifoo",
            "/api2/health",
        ] {
            assert!(!requires_auth(p), "{p}");
        }
        assert!(!requires_auth("/api/health"));
        for p in [
            "/api",
            "/api/",
            "/api/tree",
            "/api/typo",
            "/api/mounts/0",
            "/api/health/",
            "/api/healthz",
            "/api//health",
        ] {
            assert!(requires_auth(p), "{p}");
        }
    }

    /// 路由匹配全矩阵：每条路径遍历 `worker::Method::all()` 全 10 变体（含
    /// Put/Patch/Connect/Trace/Report）——合法鉴权下锁定方法+路径 → 路由类别
    /// 的每一个格子；未挂载 /api/* 路径任意方法 → NotFound；非 /api* 路径
    /// 任意方法 → Assets（资产面先于鉴权/路由）。
    #[test]
    fn decide_route_matrix_exhaustive_over_all_methods() {
        use DispatchDecision::Route;
        use RouteKind::{
            File, Health, Kroki, MountsManifest, MountsRegister, MountsUnregister, NotFound, Tree,
        };

        type Expect = fn(&Method) -> DispatchDecision;
        let route_cases: &[(&str, Expect)] = &[
            ("/api/health", |m| match m {
                Method::Get | Method::Head => Route(Health),
                _ => Route(NotFound),
            }),
            ("/api/tree", |m| match m {
                Method::Get | Method::Head => Route(Tree),
                _ => Route(NotFound),
            }),
            ("/api/file", |m| match m {
                Method::Get | Method::Head => Route(File),
                _ => Route(NotFound),
            }),
            ("/api/mounts", |m| match m {
                Method::Get | Method::Head => Route(MountsManifest),
                Method::Post => Route(MountsRegister),
                _ => Route(NotFound),
            }),
            ("/api/kroki", |m| match m {
                Method::Post => Route(Kroki),
                _ => Route(NotFound),
            }),
            ("/api/mounts/0", |m| match m {
                Method::Delete => Route(MountsUnregister { index: Some(0) }),
                _ => Route(NotFound),
            }),
            ("/api/mounts/abc", |m| match m {
                Method::Delete => DispatchDecision::InvalidMountIndex,
                _ => Route(NotFound),
            }),
            ("/api", |_| Route(NotFound)),
            ("/api/", |_| Route(NotFound)),
            ("/api/typo", |_| Route(NotFound)),
            ("/api/search", |_| Route(NotFound)),
            ("/api/events", |_| Route(NotFound)),
            ("/api/ticket", |_| Route(NotFound)),
            ("/api/compute/diagram", |_| Route(NotFound)),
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

    /// 组合次序锁：资产面 → 鉴权门 → 路由匹配。锁住评审点名的组合面——
    /// 未匹配 /api/* 无头 401 / 合法 Bearer 404、OPTIONS 预检放行鉴权但仍
    /// 404、health 免鉴权不代表方法匹配、mounts 非法 index 在鉴权之后才判、
    /// 非 /api 无头必走 Assets、token=None 纯类型防御全放行。
    #[test]
    fn decide_combines_asset_gate_auth_gate_and_route_in_order() {
        use DispatchDecision::{Assets, InvalidMountIndex, Route, Unauthorized};

        // 资产面最先：非 /api 路径无头、有 token、任意方法均 Assets
        for path in ["/", "/index.html", "/docs/api/health", "/API/health", "/apifoo"] {
            for method in Method::all() {
                assert_eq!(
                    decide(path, &method, Some(TOKEN), None),
                    Assets,
                    "{path} {method:?}",
                );
            }
        }
        // 未匹配 /api/* 仍先吃鉴权门
        assert_eq!(decide("/api/typo", &Method::Get, Some(TOKEN), None), Unauthorized);
        assert_eq!(
            decide("/api/typo", &Method::Get, Some(TOKEN), GOOD_AUTH),
            Route(RouteKind::NotFound),
        );
        // OPTIONS 预检放行鉴权，但仍落路由匹配 → NotFound（404），头内容无关
        assert_eq!(
            decide("/api/tree", &Method::Options, Some(TOKEN), None),
            Route(RouteKind::NotFound),
        );
        assert_eq!(
            decide("/api/tree", &Method::Options, Some(TOKEN), Some("Basic x")),
            Route(RouteKind::NotFound),
        );
        // health 免鉴权不意味着方法匹配：GET 无头 → Health，POST 无头 → 404
        assert_eq!(
            decide("/api/health", &Method::Get, Some(TOKEN), None),
            Route(RouteKind::Health),
        );
        assert_eq!(
            decide("/api/health", &Method::Post, Some(TOKEN), None),
            Route(RouteKind::NotFound),
        );
        // DELETE /api/mounts/abc：无头先 401；合法 Bearer 才判 InvalidMountIndex
        assert_eq!(
            decide("/api/mounts/abc", &Method::Delete, Some(TOKEN), None),
            Unauthorized,
        );
        assert_eq!(
            decide("/api/mounts/abc", &Method::Delete, Some(TOKEN), GOOD_AUTH),
            InvalidMountIndex,
        );
        // token=None（fail-closed 装配后不可达）：api 路径全放行照常路由
        assert_eq!(
            decide("/api/tree", &Method::Get, None, None),
            Route(RouteKind::Tree),
        );
        assert_eq!(
            decide("/api/health", &Method::Get, None, None),
            Route(RouteKind::Health),
        );
        assert_eq!(
            decide("/api/typo", &Method::Get, None, None),
            Route(RouteKind::NotFound),
        );
        assert_eq!(decide("/", &Method::Get, None, None), Assets);
    }

    /// `needs_auth_header` 与 `decide` 的鉴权条件必须同源：直接锁早退分支
    /// （health / OPTIONS / token=None / 资产面不读头），再以全矩阵不变量
    /// 交叉验证——false 时头内容不影响决策，true 时缺头/坏头必拒、合法
    /// Bearer 必过鉴权（且仍须路由匹配）。
    #[test]
    fn needs_auth_header_matches_decide_auth_bypass_branches() {
        use DispatchDecision::{Route, Unauthorized};

        assert!(needs_auth_header("/api/tree", &Method::Get, Some(TOKEN)));
        assert!(needs_auth_header("/api/typo", &Method::Delete, Some(TOKEN)));
        assert!(needs_auth_header("/api/mounts/abc", &Method::Delete, Some(TOKEN)));
        assert!(!needs_auth_header("/api/health", &Method::Get, Some(TOKEN)));
        assert!(!needs_auth_header("/api/tree", &Method::Options, Some(TOKEN)));
        assert!(!needs_auth_header("/api/tree", &Method::Get, None));
        for p in ["/", "/index.html", "/docs/api/health", "/API/health", "/apifoo"] {
            assert!(!needs_auth_header(p, &Method::Get, Some(TOKEN)), "{p}");
        }
        for method in Method::all() {
            let expect = method != Method::Options;
            assert_eq!(
                needs_auth_header("/api/tree", &method, Some(TOKEN)),
                expect,
                "{method:?}",
            );
            assert!(!needs_auth_header("/api/health", &method, Some(TOKEN)), "{method:?}");
            assert!(!needs_auth_header("/", &method, Some(TOKEN)), "{method:?}");
        }
        assert_eq!(
            decide("/api/tree", &Method::Get, Some(TOKEN), GOOD_AUTH),
            Route(RouteKind::Tree),
        );

        let paths = [
            "/api/health",
            "/api/tree",
            "/api/file",
            "/api/mounts",
            "/api/kroki",
            "/api/mounts/0",
            "/api/mounts/abc",
            "/api/typo",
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
                        assert_ne!(
                            good_header, Unauthorized,
                            "{path} {method:?} {expected:?}",
                        );
                    } else {
                        assert_eq!(no_header, bad_header, "{path} {method:?} {expected:?}");
                        assert_eq!(no_header, good_header, "{path} {method:?} {expected:?}");
                    }
                }
            }
        }
    }

    /// Bearer 校验语义：scheme 大小写不敏感（RFC 7235）+ 尾随空白 trim +
    /// constant-time 全串比较；缺头/空头/非 Bearer/错 token 一律 401；错
    /// token 对未匹配路径同样 401，对 health 不构成拒绝。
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
        assert_eq!(
            decide("/api/typo", &Method::Get, Some(TOKEN), Some("Bearer wrong")),
            Unauthorized,
        );
        assert_eq!(
            decide("/api/health", &Method::Get, Some(TOKEN), Some("Bearer wrong")),
            Route(RouteKind::Health),
        );
    }

    /// mounts index 解析沿用 `str::parse::<usize>()` 语义（"+1"/"007" 合法，
    /// 空/负/空白/多段/尾斜杠/溢出非法 → InvalidMountIndex）；解析只挂在
    /// DELETE + `/api/mounts/` 前缀臂，缺尾段 `/api/mounts` 或非 DELETE 方法
    /// 落 NotFound；无头仍先 401。
    #[test]
    fn match_route_parses_mount_index_with_usize_semantics() {
        use DispatchDecision::{InvalidMountIndex, Route, Unauthorized};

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
            assert_eq!(
                match_route(path, &delete),
                RouteKind::MountsUnregister { index: Some(index) },
                "{path}",
            );
        }
        for path in [
            "/api/mounts/",
            "/api/mounts/abc",
            "/api/mounts/-1",
            "/api/mounts/1/2",
            "/api/mounts/ 1",
            "/api/mounts/1 ",
            "/api/mounts/0/",
            "/api/mounts/99999999999999999999999999999",
        ] {
            assert_eq!(with_auth(path, &delete), InvalidMountIndex, "{path}");
            assert_eq!(
                match_route(path, &delete),
                RouteKind::MountsUnregister { index: None },
                "{path}",
            );
        }
        assert_eq!(with_auth("/api/mounts", &delete), Route(RouteKind::NotFound));
        assert_eq!(
            with_auth("/api/mounts/abc", &Method::Get),
            Route(RouteKind::NotFound),
        );
        assert_eq!(
            with_auth("/api/mounts/abc", &Method::Post),
            Route(RouteKind::NotFound),
        );
        assert_eq!(decide("/api/mounts/abc", &delete, Some(TOKEN), None), Unauthorized);
    }

    /// 近邻路径与 HEAD 同臂：尾斜杠/后缀变体不命中精确路由（带合法 Bearer
    /// 落 404），但它们仍是 `/api` 非 health 路径（无头 → 401，不是 404
    /// 也不是 health 豁免）；HEAD 与 GET 同臂。
    #[test]
    fn near_miss_api_paths_fall_through_to_not_found() {
        use DispatchDecision::{Route, Unauthorized};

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
            assert_eq!(
                decide(path, method, Some(TOKEN), GOOD_AUTH),
                Route(RouteKind::NotFound),
                "{path} {method:?}",
            );
        }
        for path in ["/api/health/", "/api/healthz", "/api//health"] {
            assert_eq!(
                decide(path, &Method::Get, Some(TOKEN), None),
                Unauthorized,
                "{path}",
            );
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

    /// base-path 剥离（dispatch 入口）串联决策：剥后归位 `/api/*` 才进鉴权门
    /// 与路由表；前缀本身剥成 `/` → 资产面；近邻前缀不误剥（仍非 /api →
    /// 资产面）；未剥的 `/docs/api/health` 不是 `/api*` → 资产面。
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
