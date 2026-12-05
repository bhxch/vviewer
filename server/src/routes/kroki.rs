//! `POST /api/kroki` 薄适配（spec 2026-10-23 §8.2）：转发业务体在
//! [`vviewer_core::kroki`]（双形态恒编译进——worker 适配见 worker crate 的
//! `FetchKrokiHttp`），本模块只留 axum 提取/响应重建与 native reqwest 传输
//! 实现。整体随 native feature 门控（reqwest 门控纪律：裁剪形态 workspace
//! 全图零 reqwest，与 compute/events 同款）。
//!
//! 错误映射（BE-2 单源）：上游非 2xx 经 [`vviewer_core::kroki::upstream_error`]
//! （4xx → bad_request、其余 → internal，消息透传上游 body 前 200 字节——
//! UTF-8 字符边界安全截断）；网络错/读体错映射（消息源不同构）留本传输侧。

use std::time::Duration;

use axum::extract::State;
use axum::Json;
use serde::Serialize;
use vviewer_core::error::CoreError;
use vviewer_core::kroki::KrokiRequest;

use crate::error::AppError;
use crate::state::AppState;

/// 响应 `{svg}`。
#[derive(Serialize)]
pub struct KrokiResponse {
    pub svg: String,
}

/// body `{lang, source}` → `{svg}`。Bearer 保护组内（转发不算计算——不要求
/// `--compute`，路由挂载在 compute 门控之外见 routes/mod.rs）；lang 白名单与
/// host 拼接在 core（SSRF 防线：上游 host 只来自部署侧配置）。
pub async fn proxy(
    State(state): State<AppState>,
    Json(req): Json<KrokiRequest>,
) -> Result<Json<KrokiResponse>, AppError> {
    let bytes =
        vviewer_core::kroki::render(&state.kroki, &req.lang, req.source.as_bytes()).await?;
    let svg = String::from_utf8(bytes)
        .map_err(|_| CoreError::internal("kroki 响应非 UTF-8"))?;
    Ok(Json(KrokiResponse { svg }))
}

/// [`vviewer_core::kroki::KrokiHttp`] 的 native 实现（reqwest + rustls）：30s
/// 请求级超时；禁跟随重定向（[`reqwest::redirect::Policy::none`]）——部署侧
/// 上游是唯一合法出站目标，重定向即异常：默认策略会把 302→GET 改写重发出站
/// 目标，构成内网响应中继面，故 3xx 一律不跟随、按非 2xx 错误面落地（非成功
/// 态且非 4xx → internal，消息透传上游状态与 body 前 200 字节）；非 2xx/
/// 网络错映射 CoreError（4xx → bad_request、5xx/网络错 → internal）。
///
/// **构造可失败**（reqwest 0.13 的 TLS 信任源语义变更）：0.13 的 `rustls`
/// feature 走 `rustls-platform-verifier`——客户端构造期即加载**系统 CA 证书
/// 库**，库缺失/为空/加载失败时 `Client::builder().build()` 返回 Err（根因
/// 文本 "No CA certificates were loaded from the system"）。0.12 的
/// `rustls-tls`（编译期内置 webpki 根）无此失败面，故此处**不再 `.expect(...)`**
/// ——与 storage 侧 `ReqwestTransport::new`（`Result` + 根因映射）同款形态：
/// 失败经装配链映射为**启动期配置错误**（`http transport init:` 同款语义：
/// stderr 提示根因 + exit 2），不 panic、不静默降级。
pub struct ReqwestKrokiHttp {
    client: reqwest::Client,
}

impl ReqwestKrokiHttp {
    /// 构造 native 传输客户端；失败返回**根因可读**的错误文本（不 panic）。
    ///
    /// 失败面唯一：TLS 信任源（系统 CA 证书库）不可用——见 [`ReqwestKrokiHttp`]
    /// 文档与 [`describe_client_build_error`]。
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| describe_client_build_error(&e))?;
        Ok(Self { client })
    }
}

/// 客户端构造失败时的占位传输：保留同一根因，请求期以该根因落地
/// （不静默成功、不 panic）——装配链（[`crate::assembly::serve`]）已在启动期把
/// 该失败映射为配置错误退出，故本型只在绕过装配链的直用面（集成测试自建接缝）
/// 兜底。
pub(crate) struct UnavailableKrokiHttp {
    reason: String,
}

impl UnavailableKrokiHttp {
    pub(crate) fn new(reason: String) -> Self {
        Self { reason }
    }
}

#[async_trait::async_trait]
impl vviewer_core::kroki::KrokiHttp for UnavailableKrokiHttp {
    async fn post_text(&self, _url: String, _body: Vec<u8>) -> Result<Vec<u8>, CoreError> {
        Err(CoreError::internal(format!("kroki 请求失败: {}", self.reason)))
    }
}

/// reqwest 客户端构造失败的根因描述。
///
/// reqwest 的顶层 Display 对构造类失败只有笼统的 "builder error"——真因在
/// source 链里（rustls 的 `General("No CA certificates were loaded from the
/// system")` 一类）。此函数展开整条 source 链，并冠以「系统 CA 证书库」根因
/// 提示，使启动期错误面能看出是**信任库/证书加载**问题，而非泛泛的构建失败
/// （部署侧对策：镜像装 `ca-certificates`，或用 `SSL_CERT_FILE` 指定 CA bundle）。
///
/// 展开动作**委派** storage 侧的 [`vviewer_storage::transport::describe_error_chain`]
/// ——收口档 B-2：kroki 侧与 storage 侧此前形态不一致（此处展开、storage 侧不展开），
/// 运维排障时看到的东西不同；两处现共用同一个展开函数，形态一致。
fn describe_client_build_error(err: &(dyn std::error::Error + 'static)) -> String {
    format!(
        "TLS 信任源初始化失败（reqwest 0.13 起 TLS 信任源为系统信任库；常见根因为系统 \
         CA 证书库缺失/为空/加载失败——运行镜像需安装 ca-certificates，或用 SSL_CERT_FILE \
         指定 CA bundle）：{}",
        vviewer_storage::transport::describe_error_chain(err)
    )
}

#[async_trait::async_trait]
impl vviewer_core::kroki::KrokiHttp for ReqwestKrokiHttp {
    async fn post_text(&self, url: String, body: Vec<u8>) -> Result<Vec<u8>, CoreError> {
        let resp = self
            .client
            .post(url)
            .header(reqwest::header::CONTENT_TYPE, "text/plain")
            .body(body)
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| CoreError::internal(format!("kroki 请求失败: {e}")))?;
        let status = resp.status();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| CoreError::internal(format!("kroki 读响应失败: {e}")))?;
        if !status.is_success() {
            return Err(vviewer_core::kroki::upstream_error(status.as_u16(), &bytes));
        }
        Ok(bytes.to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vviewer_core::kroki::KrokiHttp;

    /// reqwest 顶层 Display 对构造类失败只有 "builder error"（真因在 source
    /// 链里）——本测试锁定错误文本**含根因**：系统 CA 证书库为空/加载失败是
    /// 部署侧可据以行动的根因（装 ca-certificates / 设 SSL_CERT_FILE）。
    #[test]
    fn client_build_error_message_contains_root_cause() {
        // 模拟 reqwest 的 builder 失败：顶层 Display 笼统，source 链里才是根因
        let inner = std::io::Error::other("No CA certificates were loaded from the system");
        let msg = describe_client_build_error(&inner);
        assert!(msg.contains("No CA certificates were loaded from the system"), "{msg}");
        // 且指向部署侧对策
        assert!(msg.contains("ca-certificates"), "{msg}");
        assert!(msg.contains("SSL_CERT_FILE"), "{msg}");
    }

    /// **链展开形态**的回归锁（与上一条互补）：上一条只断「含根因」，退化为
    /// `err.to_string()`（只取顶层 Display）时**仍全绿**——本条锁**形态**：
    /// 顶层笼统文本（"builder error"）与内层根因**同时**出现在展开串里，且
    /// 顺序为「顶层 ← 内层」。
    ///
    /// 锁的是**展开**而非某个字面量：根因文本取自上游 rustls-platform-verifier
    /// 的 `rustls::Error::General("No CA certificates were loaded from the
    /// system")`，其外层 reqwest `Error` 的 Display 逐字为 "builder error"
    /// （reqwest 0.13.5 `src/error.rs:260`）——上游改文案时本条随「根因文本
    /// 换字面量」一起更新即可（形态断言不变）。
    #[test]
    fn client_build_error_message_expands_source_chain() {
        // 模拟 reqwest 的真实形态：顶层 Display 笼统、source 链里才是根因
        let inner = std::io::Error::other("No CA certificates were loaded from the system");
        let outer = ChainedError {
            top: "builder error".to_string(),
            inner,
        };
        let msg = describe_client_build_error(&outer);
        // 形态：顶层笼统文本与内层根因**同时**在串里（退化到只取顶层即红）
        assert!(msg.contains("builder error"), "{msg}");
        assert!(msg.contains("No CA certificates were loaded from the system"), "{msg}");
        // 顺序：顶层在前、内层在后，中间以 " ← " 连接（展开的方向不可反）
        let top = msg.find("builder error").expect("顶层文本在位");
        let root = msg
            .find("No CA certificates were loaded from the system")
            .expect("根因在位");
        assert!(top < root, "顶层应在前：{msg}");
        assert!(
            msg[top..root].contains(" ← "),
            "顶层与根因之间应有展开连接符：{msg}"
        );
    }

    /// 顶层 Display 笼统、source 链里是真因的错误形态（复刻 reqwest 的
    /// `Error::new(Kind::Builder, Some(cause))`：Display 逐字 "builder error"，
    /// 真因在 `source()` 里）。
    #[derive(Debug)]
    struct ChainedError {
        top: String,
        inner: std::io::Error,
    }

    impl std::fmt::Display for ChainedError {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(&self.top)
        }
    }

    impl std::error::Error for ChainedError {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            Some(&self.inner)
        }
    }

    /// 构造失败时的占位接缝必须把同一根因落到请求面（不静默成功、不 panic）。
    #[tokio::test]
    async fn unavailable_seam_reports_root_cause() {
        let seam = UnavailableKrokiHttp::new("TLS 信任源初始化失败：根因".to_string());
        let err = seam
            .post_text("http://example.invalid/svg".to_string(), Vec::new())
            .await
            .expect_err("占位接缝必须报错");
        assert!(err.1.contains("根因"), "{err:?}");
    }
}
