//! fetch handler 主分发：`/api/*` → 参数直提 → core 域 handler →
//! CoreResponse → worker Response。路由面与 native 适配层 `routes/mod.rs`
//! 的 api_router（裁剪形态）对齐后按能力矩阵裁剪（见 crate 文档路由表）。
//!
//! 鉴权（native auth_mw 同构）：health 免鉴权；tree/file/mounts 为 Bearer 组
//! ——要求 `Authorization: Bearer`（constant-time 比较在 core::auth）；OPTIONS
//! 预检放行。worker 形态装配 fail-closed（终审 I-1）后 core.token 恒有值，
//! native 的「无 token 部署免鉴权」分支在 worker 不可达。
//!
//! 资产面（Task 3）：run_worker_first=["/api/*"] 下命中资产由平台直出、worker
//! 不经手；进到本层的非 /api/* 请求即资产缺失（not_found_handling="none"）——
//! C1 前科纪律按扩展名分流（[`crate::http::is_asset_path`]）。
//!
//! 判定面（资产面 → 路径匹配 → 鉴权门 → 方法匹配、file Range 编排、资产缺失分流）的完整
//! 决策在 host 可测的 [`crate::route`]；本模块只抽取请求输入、按
//! [`DispatchDecision`] 执行 handler 与响应构造。

use futures_util::StreamExt;
use worker::{Env, Request, Response};

use vviewer_core::error::CoreError;
use vviewer_core::{file, health, kroki as kroki_domain, mounts as mounts_domain, tree};
use vviewer_storage::RangeSpec;

use crate::http::strip_base_path;
use crate::response::{json_error, to_worker};
use crate::route::{self, DispatchDecision, FallbackPlan, FileRangePlan, RouteKind};
use crate::state::WorkerState;

// body 闸门常量（BE-2 下沉 core 单源——native DefaultBodyLimit 与本层流式
// 累计闸同值引用；语义注记见各 core 常量）
use kroki_domain::KROKI_BODY_LIMIT;
use mounts_domain::MOUNTS_BODY_LIMIT;

/// fetch 入口分发（entry.rs 调用）：抽取请求输入（path/method/Authorization，
/// 头读取按 [`route::needs_auth_header`] 门控）→ [`route::decide`] 判定 →
/// 按 [`DispatchDecision`] 执行 handler/响应构造。
pub async fn handle(req: Request, env: &Env, state: &'static WorkerState) -> worker::Result<Response> {
    let url = req.url()?;
    let path = strip_base_path(&state.base_path, url.path()).to_owned();
    let method = req.method();
    let expected = state.core.token.as_deref();
    // 头读取门控：资产面 / health / token=None / OPTIONS 不读 Authorization
    // （与旧 authorize 早退分支同序——头读取失败面不扩大）
    let authorization = if route::needs_auth_header(&path, &method, expected) {
        req.headers().get("authorization")?
    } else {
        None
    };

    match route::decide(&path, &method, expected, authorization.as_deref()) {
        // 非 /api/* = 资产缺失面（Task 3 run_worker_first 后，命中资产平台直出、
        // 仅缺失路径进本分支）——C1 前科纪律：按扩展名分流，SPA fallback 只服务
        // 非资产路径。**鉴权门之前**：资产面无鉴权语义（native 形态 ServeDir 同样
        // 在 Bearer 组之外），404 不得以 401 伪装
        DispatchDecision::Assets => {
            // binding fetch 需绝对 URL（相对路径被 workerd fetch 语义拒绝——冒烟
            // 实证）；origin 取原请求的 ASCII 序列化（url 2.5.8 的 Origin 无 Display）
            let origin = url.origin().ascii_serialization();
            assets_fallback(env, &origin, &path).await
        }
        DispatchDecision::Unauthorized => unauthorized(),
        // DELETE /api/mounts/{index} 的 index 段解析失败（parse 语义在
        // route::mount_index）
        DispatchDecision::InvalidMountIndex => json_error(400, "invalid mount index"),
        // 已挂路径方法不匹配（对齐 native axum MethodRouter：405 + allow 头 + 空体）
        DispatchDecision::MethodNotAllowed { allow } => method_not_allowed(allow),
        DispatchDecision::Route(kind) => match kind {
            RouteKind::Health => to_worker(health::handle(&state.core)),
            RouteKind::Tree => {
                let (p, root) = match query_tree(&url) {
                    Ok(v) => v,
                    Err(msg) => return json_error(400, msg),
                };
                respond(tree::list(&state.core, root, p.as_deref()).await)
            }
            RouteKind::File => file(req, state).await,
            RouteKind::MountsManifest => to_worker(mounts_domain::manifest(&state.core)),
            RouteKind::MountsRegister => mounts_register(req, state).await,
            // kroki 转发（spec 2026-10-23 §8.2）：转发不算计算——Bearer 组内
            // （鉴权门在 dispatch 入口统一），上游 host 只来自部署侧 VV_KROKI_HOST
            RouteKind::Kroki => kroki_proxy(req, state).await,
            RouteKind::MountsUnregister { index: Some(index) } => {
                to_worker(mounts_domain::unregister(&state.core, index))
            }
            // decide 已把 index 解析失败归入 InvalidMountIndex；防御性臂与枚举对称
            RouteKind::MountsUnregister { index: None } => {
                json_error(400, "invalid mount index")
            }
            // /api 未匹配路径统一 JSON 404（native api_not_found 同构）；search/
            // events/ticket/compute 未挂载亦落此（能力矩阵：不挂载语义）
            RouteKind::NotFound => json_error(404, "not found"),
        },
    }
}

/// core 域结局统一出口：Ok → 响应重建；Err → JSON 错误响应（native
/// `AppError: From<CoreError>` 的 IntoResponse 同构——状态与消息面原样）。
fn respond(res: Result<vviewer_core::CoreResponse, CoreError>) -> worker::Result<Response> {
    match res {
        Ok(res) => to_worker(res),
        Err(err) => json_error(err.0.as_u16(), err.1),
    }
}

/// 非 /api/* 的资产缺失兜底（Task 3，native `serve_index` 的 Workers 对应物；
/// 分流决策在 [`route::fallback_plan`]）：
/// - 资产扩展名路径（.wasm/.scm/.mjs/.css）→ 404 不回 HTML（C1 前科：query
///   loader 只查 res.ok 误载 HTML 静默降级——200 index.html 兜底即复刻该缺陷）；
/// - 其余缺失路径 → 经 ASSETS binding 取 index.html 回退（SPA fallback）。
///   binding fetch 需绝对 URL（相对路径被 workerd fetch 语义拒绝——冒烟实证），
///   origin 取自原请求。响应**读体重建**：binding 返回的 Response 头不可变
///   （冒烟实证 TypeError），且 native 同款禁缓存纪律（BUG-15 server 子项：
///   磁盘缓存启发式命中会让 SW 离线缺陷被新鲜窗口掩盖）必须后置补头；
/// - 无 assets binding 的裸 worker 形态（Task 2 最小 wrangler.toml 之类）整体
///   404 JSON（资产面错误风格与本层一致）。
async fn assets_fallback(env: &Env, origin: &str, path: &str) -> worker::Result<Response> {
    let assets = env.assets("ASSETS").ok();
    match route::fallback_plan(path, assets.is_some()) {
        FallbackPlan::AssetNotFound => json_error(404, "asset not found"),
        FallbackPlan::NotFound => json_error(404, "not found"),
        FallbackPlan::ServeIndex => {
            let Some(assets) = assets else {
                return json_error(404, "not found");
            };
            match assets.fetch(format!("{origin}/index.html"), None).await {
                Ok(mut res) if res.status_code() == 200 => {
                    let bytes = res.bytes().await?;
                    let mut res = Response::from_bytes(bytes)?;
                    res.headers_mut()
                        .set("content-type", "text/html; charset=utf-8")?;
                    res.headers_mut().set("cache-control", "no-cache")?;
                    Ok(res)
                }
                _ => json_error(404, "not found"),
            }
        }
    }
}

/// 401 短路响应（原 authorize 拒绝臂，auth_mw 同构）：`www-authenticate: Bearer`
/// 头 + JSON 错误体 `{"error":"unauthorized"}`。
fn unauthorized() -> worker::Result<Response> {
    let mut res = json_error(401, "unauthorized")?;
    res.headers_mut().set("www-authenticate", "Bearer")?;
    Ok(res)
}

/// 405 方法不匹配（native axum MethodRouter 同构）：`allow` 头（由
/// [`route::DispatchDecision::MethodNotAllowed`] 逐字给出，与 axum 输出同序）
/// + 空体。
fn method_not_allowed(allow: &'static str) -> worker::Result<Response> {
    let mut res = Response::empty()?.with_status(405);
    res.headers_mut().set("allow", allow)?;
    Ok(res)
}

/// tree/file 的 Query 提取（path/root；未知参数忽略——serde_urlencoded 同
/// 语义）。root 非法（非数字）→ Err 消息（调用方回 400 JSON——native axum
/// `Query` 拒绝同为 400，body 形态取本层 JSON 错误风格）。重复同名参数后者
/// 生效（与 serde_urlencoded 同序）。
fn query_tree(url: &worker::Url) -> Result<(Option<String>, usize), &'static str> {
    let mut path = None;
    let mut root = None;
    for (k, v) in url.query_pairs() {
        match &*k {
            "path" => path = Some(v.into_owned()),
            "root" => {
                root = Some(v.parse::<usize>().map_err(|_| "invalid root query parameter")?);
            }
            _ => {}
        }
    }
    Ok((path, root.unwrap_or(0)))
}

/// `GET /api/file`：头读取/If-Range → Range 语法 416 前置闸
/// （[`route::file_pre_reject`]，定位前拒绝非法语法，size 未知形态
/// `bytes */*`）→ 定位 → Range 定界（[`route::file_range_plan`]）→ 窗读取与
/// 响应组装（core）→ 流直通。
async fn file(req: Request, state: &'static WorkerState) -> worker::Result<Response> {
    let url = req.url()?;
    let (p, root) = match query_tree(&url) {
        Ok(v) => v,
        Err(msg) => return json_error(400, msg),
    };

    // If-Range（BUG-47）：本服务器从不下发 ETag/Last-Modified，客户端携带的
    // 任何 If-Range 值都不可能匹配 → 按 RFC 9110 §13.1.5 忽略 Range 回 200
    let if_range_present = req.headers().has("if-range")?;
    let range_header = req.headers().get("range")?;

    // C2 parity（native 8c5fe16）：Range 语法非法与文件存在性无关（RFC 9110
    // §14.2 请求语法错误），locate 之前即 416——否则语法非法 + 缺失文件时 404
    // 抢答。size 未知形态 Content-Range: bytes */*。
    if route::file_pre_reject(if_range_present, range_header.as_deref()) {
        return range_not_satisfiable_unbounded();
    }

    let located = file::locate(&state.core, root, p.as_deref()).await;
    let located = match located {
        Ok(located) => located,
        Err(err) => return respond(Err(err)),
    };
    let size = located.size();

    let window = match route::file_range_plan(if_range_present, range_header.as_deref(), size) {
        FileRangePlan::Full => None,
        FileRangePlan::Partial { start, len } => Some(RangeSpec { start, len }),
        FileRangePlan::NotSatisfiable => return range_not_satisfiable(size),
    };

    respond(file::read(located, window).await)
}

/// 416 统一响应（native range_not_satisfiable 同构）：Content-Range:
/// bytes *\/size + JSON error。
fn range_not_satisfiable(size: u64) -> worker::Result<Response> {
    let mut res = json_error(416, "range not satisfiable")?;
    res.headers_mut()
        .set("content-range", &format!("bytes */{size}"))?;
    Ok(res)
}

/// 416（size 未知形态，C2 parity）：语法非法在 locate 之前即判，尚无 size 可
/// 回——Content-Range 用 RFC 9110 §14.4 的 incomplete-length 形态 `bytes */*`
/// （native range_not_satisfiable_unbounded 同构）。
fn range_not_satisfiable_unbounded() -> worker::Result<Response> {
    let mut res = json_error(416, "range not satisfiable")?;
    res.headers_mut().set("content-range", "bytes */*")?;
    Ok(res)
}

/// `POST /api/mounts`：body 闸门（64KB → 413）→ JSON 解析（失败 400）→
/// core 注册（指纹幂等，201/200）。
async fn mounts_register(mut req: Request, state: &'static WorkerState) -> worker::Result<Response> {
    // 1-10：显式 Content-Length 超限先拒（不读 body）；分块面走流式累计闸。
    // worker::Headers::get 即 Result<Option<String>>（无 HeaderValue 折叠面）
    if let Some(len) = req
        .headers()
        .get("content-length")?
        .and_then(|v| v.parse::<usize>().ok())
    {
        if len > MOUNTS_BODY_LIMIT {
            return json_error(413, "payload too large");
        }
    }
    // 流式累计闸：块到即判，超限不再先全读 body（worker 0.9.0 源码核对：
    // Request::stream() → ByteStream = Stream<Item = Result<Vec<u8>>>）。
    // stream() 对无 body 请求报错而旧 text() 面解析为空串——按无 body=空
    // 缓冲对齐旧语义（serde 400），不 5xx 短路
    let mut acc = 0usize;
    let mut buf: Vec<u8> = Vec::new();
    if let Ok(mut stream) = req.stream() {
        while let Some(chunk) = stream.next().await {
            let chunk = chunk?;
            if !crate::http::payload_fits(&mut acc, chunk.len(), MOUNTS_BODY_LIMIT) {
                return json_error(413, "payload too large");
            }
            buf.extend_from_slice(&chunk);
        }
    }
    let body = String::from_utf8_lossy(&buf).into_owned();
    let cfg: vviewer_core::mounts::MountConfig = match serde_json::from_str(&body) {
        Ok(cfg) => cfg,
        // axum Json 拒绝的 status 对齐（400）；消息含 serde 字段名（配置值
        // 可能携带凭据，不回显）
        Err(e) => return json_error(400, format!("invalid mount config: {e}")),
    };
    respond(mounts_domain::register(&state.core, cfg))
}

/// `POST /api/kroki`（spec 2026-10-23 §8.2）：body 闸门（1MB → 413，
/// mounts_register 同款双闸）→ JSON 解析 `{lang, source}`（失败 400）→ core
/// 转发（lang 白名单 + host 拼接 + binding fetch，见 [`crate::kroki`]）→
/// JSON `{svg}`；core 错误出口 `json_error` 形态（状态与消息面原样，与
/// `respond` 的 `From<CoreError>` 映射同构）。
async fn kroki_proxy(mut req: Request, state: &'static WorkerState) -> worker::Result<Response> {
    // body 闸门（mounts_register 同款：显式 Content-Length 超限先拒 + 流式累计闸）
    if let Some(len) = req
        .headers()
        .get("content-length")?
        .and_then(|v| v.parse::<usize>().ok())
    {
        if len > KROKI_BODY_LIMIT {
            return json_error(413, "payload too large");
        }
    }
    let mut acc = 0usize;
    let mut buf: Vec<u8> = Vec::new();
    if let Ok(mut stream) = req.stream() {
        while let Some(chunk) = stream.next().await {
            let chunk = chunk?;
            if !crate::http::payload_fits(&mut acc, chunk.len(), KROKI_BODY_LIMIT) {
                return json_error(413, "payload too large");
            }
            buf.extend_from_slice(&chunk);
        }
    }
    let body = String::from_utf8_lossy(&buf).into_owned();
    let parsed: kroki_domain::KrokiRequest = match serde_json::from_str(&body) {
        Ok(parsed) => parsed,
        // axum Json 拒绝的 status 对齐（400）；消息含 serde 字段名（源码本体
        // 不回显——与 mounts 的凭据不回显同纪律）
        Err(e) => return json_error(400, format!("invalid kroki request: {e}")),
    };
    let rendered =
        kroki_domain::render(&state.kroki, &parsed.lang, parsed.source.as_bytes()).await;
    let svg = match rendered {
        Ok(svg) => svg,
        Err(err) => return json_error(err.0.as_u16(), err.1),
    };
    // 上游 SVG 字节即响应面：非 UTF-8 以 500 短路（native handler 同款消息）
    let svg = match String::from_utf8(svg) {
        Ok(svg) => svg,
        Err(_) => return json_error(500, "kroki 响应非 UTF-8"),
    };
    Response::from_json(&serde_json::json!({ "svg": svg }))
}
