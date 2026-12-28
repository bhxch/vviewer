//! serve 装配链（自 bin `main.rs` 升 lib 面——装配可测化）：CLI 语义无关的
//! 启动装配面——启动校验链（[`validate_startup`]）、静态挂载装配
//! （[`build_mount_roots`]` + 缺省 transport 的 native 门控双版本）、serve
//! 编排与就绪行。bin（`main.rs`）薄壳化为 clap 解析 + 调 [`serve`]；装配
//! 行为经 lib 面供单元/集成测试直达（断言随迁零改动）。函数体逐字搬移，
//! 行为零改变（CLI 语义/exit code/ready_line 输出/token 红线原样）。

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use vviewer_storage::transport::HttpTransport;
// reqwest 唯一入口符号：native 门控内才存在（storage default-features =
// false，终审 I-1）——与 core 侧 default_transport 同形，静态装配专用。
#[cfg(feature = "native")]
use vviewer_storage::transport::ReqwestTransport;

use crate::config::{MountConfig, DEFAULT_PORT};
use crate::state::{build_mount, MountRoot};

pub struct ServeArgs {
    pub root: Vec<PathBuf>,
    pub web_dist: Option<PathBuf>,
    /// CLI 显式值；None=未提供（配置文件 port 可补默认，合并见 config::resolve_config）
    pub port: Option<u16>,
    /// 就绪行显式 opt-in（1-14 修订，桌面薄壳粘性端口前提）：显式端口默认不输出，
    /// 置 true 即输出 `VV_READY port=<n>`（--port 0 内核分配路径恒输出）。布尔
    /// 开关无显式 false 通道，与文件值 OR 合并（allow_lan 先例，resolve_config）。
    pub emit_ready_line: bool,
    pub token: Option<String>,
    pub token_gen: bool,
    pub allow_lan: bool,
    pub hidden: bool,
    pub cors_origin: Option<String>,
    pub compute: bool,
    pub log_file: Option<PathBuf>,
    /// grammar 动态库路径（spec 2026-12-24 §5.6）：CLI/文件合并产物；None=
    /// 未显式指定（加载器继续查 VV_GRAMMAR_LIB 与可执行文件同目录候选）。
    pub grammar_lib: Option<PathBuf>,
    /// kroki 转发上游 host（spec 2026-10-23 §8.2）：CLI 显式值；None=未提供
    /// （文件通道与 core 缺省在 resolve_config 合并——`From<ResolvedConfig>`
    /// 恒填 Some，合法性校验在 validate_startup）。
    pub kroki_host: Option<String>,
}

// 台账 1-1：token 明文不得经 Debug 外泄（日志/panic 消息面），存在性标记
// （Some("[redacted]")/None）保留供排障；其余字段原样。与 config.rs 的
// FileConfig/ResolvedConfig 手工 Debug 同款纪律（同一锁测覆盖三面）。
impl std::fmt::Debug for ServeArgs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ServeArgs")
            .field("root", &self.root)
            .field("web_dist", &self.web_dist)
            .field("port", &self.port)
            .field("emit_ready_line", &self.emit_ready_line)
            .field("token", &self.token.as_ref().map(|_| "[redacted]"))
            .field("token_gen", &self.token_gen)
            .field("allow_lan", &self.allow_lan)
            .field("hidden", &self.hidden)
            .field("cors_origin", &self.cors_origin)
            .field("compute", &self.compute)
            .field("log_file", &self.log_file)
            .field("grammar_lib", &self.grammar_lib)
            .field("kroki_host", &self.kroki_host)
            .finish()
    }
}

/// 启动校验链的纯检查部分（自 serve() 提取以便单测；错误消息与检查顺序逐字保持
/// 既有行为，serve() 外层统一加 "error: " 前缀并映射 exit 2）。
/// `token` 为解析后的最终令牌（--token-gen 已生成）；`--config` 合并产物经同一条
/// 链校验——数据来源多一路，校验规则零改动（spec 2026-10-19 §2.1）。
pub fn validate_startup(args: &ServeArgs, token: Option<&str>) -> Result<(), String> {
    if token.is_some_and(str::is_empty) {
        return Err("--token must not be empty".to_string());
    }

    if args.allow_lan && token.is_none() {
        return Err(
            "--allow-lan exposes the server to your network and requires --token or --token-gen"
                .to_string(),
        );
    }

    // '*'（及一切通配形态）不是合法的精确 origin：HeaderValue 校验拦不住它，
    // 直传 tower-http `AllowOrigin::list` 会在 bind 前库内 panic（exit 101，BUG-45）。
    // 按 main.rs「配置错误返回 exit code（不 panic）」约定与 SRV-10 前例，
    // 启动即拒并指认参数与补救（通配 CORS 本就不在本服务威胁模型内，不提供替代值）。
    if let Some(origin) = &args.cors_origin {
        if origin.contains('*') {
            return Err(format!(
                "--cors-origin does not support wildcard '{origin}'; pass an exact origin (e.g. http://127.0.0.1:8080)"
            ));
        }
    }

    // kroki 转发上游 host（spec 2026-10-23 §8.2）：SSRF 防线——host 只来自
    // 部署侧配置，形态非法启动即拒 fail-closed（不留运行时静默兜底）；CLI 与
    // TOML [kroki] host 两通道共用本规则（合并产物经同一条链，spec §2.1）。
    if let Some(host) = &args.kroki_host {
        if host.trim().is_empty() {
            return Err("--kroki-host must not be empty".to_string());
        }
        if !host.starts_with("http://") && !host.starts_with("https://") {
            return Err(format!(
                "--kroki-host must start with http:// or https:// (got \"{host}\")"
            ));
        }
    }

    if args.root.is_empty() {
        return Err("at least one --root is required".to_string());
    }

    for root in &args.root {
        if !root.is_dir() {
            return Err(format!("--root is not a directory: {}", root.display()));
        }
    }

    if let Some(dist) = &args.web_dist {
        if !dist.is_dir() {
            return Err(format!("--web-dist is not a directory: {}", dist.display()));
        }
    }

    Ok(())
}

/// 桌面薄壳就绪行（plan 2026-10-19 Global Constraints：bind 成功后向 stdout 输出
/// 恰好一行 `VV_READY port=<n>`，n=listener 实测端口，--port 0 时为内核分配值；
/// 1-14 收窄 + 粘性端口修订：--port 0 恒输出，显式端口默认静默、经
/// `--emit-ready-line` 显式 opt-in）。纯净行无前缀装饰——壳侧解析器按行首
/// 精确匹配；wire 格式由单测锁定。
fn ready_line(port: u16) -> String {
    format!("VV_READY port={port}")
}

/// 静态挂载装配（spec §2 启动链）：reqwest transport 建一次全挂载共享，逐项
/// 委托 [`crate::state::build_mount`]（阶段二下沉——运行时注册消费同一构造；
/// per-kind 必填校验在其内）。错误消息加挂载序号前缀，serve 统一 exit 2。
pub fn build_mount_roots(
    mounts: &[MountConfig],
) -> Result<Vec<MountRoot>, String> {
    if mounts.is_empty() {
        return Ok(Vec::new());
    }
    // reqwest transport 实例全挂载共享一个 Arc（连接池复用；无挂载不构建）
    let transport = default_http_transport()?;
    mounts
        .iter()
        .enumerate()
        .map(|(i, m)| {
            build_mount(m, transport.clone())
                .map_err(|e| format!("mount #{i}: {e}"))
        })
        .collect()
}

/// 静态挂载缺省 transport（native：reqwest 连接池建一次全挂载共享；行为与
/// 挪出门控前逐语句一致）。裁剪形态无 reqwest——worker 部署不经本 crate
/// （worker 复用的是 core + storage），静态挂载面随 native 裁剪，报配置错误。
#[cfg(feature = "native")]
fn default_http_transport() -> Result<Arc<dyn HttpTransport>, String> {
    Ok(Arc::new(
        ReqwestTransport::new()
            .map_err(|e| format!("http transport init: {}", e.message()))?,
    ))
}

/// 静态挂载缺省 transport（裁剪形态：无 reqwest，静态挂载不可用）。
#[cfg(not(feature = "native"))]
fn default_http_transport() -> Result<Arc<dyn HttpTransport>, String> {
    // 1-9：裁剪形态本分支不可达（server bin 恒 native、worker 部署不经本 crate
    // ——workers 计划终审论证在案）；运行时配置错误保留为防御性护栏，
    // debug 构建额外断言暴露误用。
    debug_assert!(false, "trimmed-form default_http_transport unreachable in server bin");
    Err("http transport requires the `native` feature (static mounts are native-only)".into())
}

/// kroki 传输初始化的**启动期闸门**：客户端构造失败（reqwest 0.13 起 TLS
/// 信任源为系统信任库，系统 CA 证书库缺失/为空/加载失败即失败）→ 按**配置
/// 错误**拒启动（stderr 打印根因 + exit 2，与 storage 侧 `http transport
/// init:` 同款语义）。不带坏掉的 kroki 接缝开服——health 恒宣告 `kroki-proxy`
/// 能力，带着不可用的转发面开服等于宣告一个不可用的能力。
///
/// 纯函数（吃根因可选值）以便单测不依赖宿主 CA 证书库状态。
#[cfg(feature = "native")]
fn kroki_init_gate(reason: Option<&str>) -> Result<(), i32> {
    match reason {
        Some(reason) => {
            eprintln!("error: kroki http client init: {reason}");
            Err(2)
        }
        None => Ok(()),
    }
}

/// 启动服务；配置错误返回 exit code（不 panic）。
pub fn serve(args: ServeArgs, mounts: Vec<MountConfig>) -> Result<(), i32> {
    let generated = if args.token_gen {
        let t = crate::generate_token();
        println!("{t}");
        Some(t)
    } else {
        None
    };

    // 启动校验链（纯检查部分提取为 validate_startup；消息与检查顺序逐字保持既有行为）
    if let Err(msg) = validate_startup(&args, generated.as_deref().or(args.token.as_deref())) {
        eprintln!("error: {msg}");
        return Err(2);
    }
    let token = generated.or(args.token);

    let roots: Vec<PathBuf> = args.root;

    if let Err(e) = crate::logging::init_tracing(args.log_file.as_deref()) {
        eprintln!("error: --log-file 不可用: {e}");
        return Err(2);
    }

    // grammar 动态库加载（spec 2026-12-24 §5.6）：启动时尝试一次，成功持有
    // handle 至 serve 结束（Task 7 接入 AppState/路由/健康宣告）；缺失/失败
    // 由加载器告警降级，不阻断启动。路径优先级：CLI/文件显式 > VV_GRAMMAR_LIB
    // > 可执行文件同目录候选。
    #[cfg(feature = "native")]
    let grammar_backend = {
        // current_exe 失败时不回退 "."（cwd 候选可能误命中无关动态库）：跳过 exe_dir
        // 候选阶段并告警，显式/环境变量路径仍按原优先级生效。
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|dir| dir.to_path_buf()));
        if exe_dir.is_none() {
            tracing::warn!(
                "failed to resolve current executable path; skipping executable-directory grammar library candidates"
            );
        }
        // 用 var_os 读取：非 UTF-8 路径按原样传入加载器（不静默视为未设置而回落 exe_dir）。
        let env_grammar_lib = std::env::var_os("VV_GRAMMAR_LIB");
        crate::grammar_lib::load_grammar_lib(
            args.grammar_lib.as_deref(),
            env_grammar_lib.as_deref(),
            exe_dir.as_deref(),
        )
    };
    // 后台预热 grammar Lazy 注册表（release 全量初始化实测 ~12s）：不阻塞 bind 与
    // VV_READY 行（桌面壳 15s 就绪窗口）；health 首次请求经 blocking 线程等待同一
    // Lazy 完成并宣告语言表（routes/health.rs）。加载失败/无库时无预热线程。
    #[cfg(feature = "native")]
    if let Some(backend) = &grammar_backend {
        let warm = Arc::clone(backend);
        match std::thread::Builder::new().name("grammar-warm".into()).spawn(move || {
            let count = warm.supported_languages().len();
            tracing::info!("grammar language table initialized ({count} languages)");
        }) {
            Ok(_) => {}
            Err(e) => tracing::warn!("failed to spawn grammar warm-up thread: {e}"),
        }
    }

    // 挂载后端构造（spec §2：per-kind 必填校验在此，配置错误 exit 2；reqwest
    // transport 实例全挂载共享一个 Arc）
    let mount_roots = match build_mount_roots(&mounts) {
        Ok(m) => m,
        Err(e) => {
            eprintln!("error: {e}");
            return Err(2);
        }
    };

    // bind：--allow-lan ? 0.0.0.0 : 127.0.0.1
    let ip: std::net::IpAddr = if args.allow_lan {
        std::net::Ipv4Addr::UNSPECIFIED.into()
    } else {
        std::net::Ipv4Addr::LOCALHOST.into()
    };
    let resolved_port = args.port.unwrap_or(DEFAULT_PORT);
    // 1-14：内核分配判定——解析链上 resolved_port == 0 即内核分配（显式
    // --port 0；未提供端口默认 DEFAULT_PORT=8321 非 0，不触发）。测试构建
    // 就绪行整体静默，判定随之免编译（免 unused 告警）。
    #[cfg(not(test))]
    let kernel_assigned = resolved_port == 0;
    let sock = SocketAddr::new(ip, resolved_port);

    let state = crate::state::AppState::new(
        roots[0].clone(),
        args.web_dist,
        token,
        args.hidden,
        args.cors_origin,
    )
    .with_roots(roots)
    .with_mounts(mount_roots)
    .with_compute(args.compute);
    // grammar 后端接入（spec §5.6）：成功加载 → 挂 highlight 路由并在 health
    // 宣告 compute-highlight/computeLanguages；None 保持无高亮能力。
    #[cfg(feature = "native")]
    let state = state.with_grammar_backend(grammar_backend);
    // kroki 转发装配（spec 2026-10-23 §8.2）：host 为部署侧配置的校验后值
    // （合并已补 core 缺省），http 接缝为 native reqwest 实现；随 native
    // feature 门控（裁剪形态 worker 部署不经本 crate，装配面不存在）。
    //
    // reqwest 0.13 起 TLS 信任源为系统信任库，客户端构造期即加载系统 CA 证书库
    // ——库缺失/为空/加载失败即构造失败（0.12 的 webpki 根编译期内置，无此失败
    // 面，故旧版的 `.expect(...)` 断言"构建不可失败"在 0.13 已不成立）。此处把
    // 该失败映射为**启动期配置错误**（与 storage 侧 `http transport init:` 同款
    // 语义：stderr 提示根因 + exit 2），不 panic、不静默降级——kroki 转发是本服务
    // 的常备能力（health 恒宣告 `kroki-proxy`），带着坏掉的 TLS 信任源开服等于
    // 宣告一个不可用的能力。
    #[cfg(feature = "native")]
    let state = state.with_kroki_host(args.kroki_host.unwrap_or_else(|| {
        vviewer_core::kroki::DEFAULT_KROKI_HOST.to_string()
    }));
    #[cfg(feature = "native")]
    kroki_init_gate(state.kroki_init_error.as_deref())?;
    let app = crate::build_router(state.clone());
    let tickets = state.tickets;

    let runtime = tokio::runtime::Runtime::new().map_err(|e| {
        eprintln!("error: failed to start tokio runtime: {e}");
        2
    })?;
    runtime.block_on(async move {
        // ticket 过期定期清理（签发时另有惰性清理兜底）
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(crate::TICKET_SWEEP_INTERVAL);
            loop {
                interval.tick().await;
                tickets.sweep();
            }
        });

        let listener = tokio::net::TcpListener::bind(sock)
            .await
            .map_err(|e| {
                eprintln!("error: failed to bind {sock}: {e}");
                2
            })?;
        // --port 0（桌面薄壳随机端口前提）：内核分配，实测地址以 listener.local_addr
        // 为准——listening 日志与就绪行同源，不再打印配置值 0
        let local = listener.local_addr().map_err(|e| {
            eprintln!("error: failed to read listener local address: {e}");
            2
        })?;
        tracing::info!("vviewer listening on http://{local}");
        // 1-14 修订（桌面薄壳粘性端口前提）：就绪行输出门——内核分配端口
        // （--port 0，壳消费面）恒输出；显式端口面向人读默认静默，`--emit-ready-line`
        // 为显式 opt-in 通道（存量调用面不加 flag 输出零变化）。wire 格式与解析
        // 契约不变（ready_line 单测锁）。
        #[cfg(not(test))]
        if kernel_assigned || args.emit_ready_line {
            println!("{}", ready_line(local.port()));
        }
        axum::serve(listener, app).await.map_err(|e| {
            eprintln!("error: server failure: {e}");
            2
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{self, resolve_config};
    use crate::state::MountKind;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use tower::ServiceExt;

    fn args(token: Option<String>) -> ServeArgs {
        ServeArgs {
            root: vec![PathBuf::from("/nonexistent-root-for-test")],
            web_dist: None,
            port: None,
            emit_ready_line: false,
            token,
            token_gen: false,
            allow_lan: false,
            hidden: false,
            cors_origin: None,
            compute: false,
            log_file: None,
            grammar_lib: None,
            kroki_host: None,
        }
    }

    fn s3_cfg(field: &str) -> MountConfig {
        let mut m = MountConfig {
            kind: MountKind::S3,
            label: Some("docs".into()),
            endpoint: Some("http://127.0.0.1:9000".into()),
            bucket: Some("b1".into()),
            prefix: Some("sub".into()),
            access_key_id: Some("ak".into()),
            secret_access_key: Some("sk".into()),
            username: None,
            password: None,
            path_style: None,
            region: None,
        };
        match field {
            "endpoint" => m.endpoint = None,
            "bucket" => m.bucket = None,
            "access_key_id" => m.access_key_id = None,
            "secret_access_key" => m.secret_access_key = None,
            _ => {}
        }
        m
    }

    /// reqwest 0.13 的 TLS 信任源语义变更回归锁：kroki 传输客户端构造失败
    /// （系统 CA 证书库缺失/为空/加载失败）必须被当作**启动期配置错误**拒掉
    /// （exit 2 + 根因可读），而非 panic——0.12 的 webpki 根内置故 `.expect()`
    /// 断言成立，0.13 该断言已失效（升级引入的回归，见 Task 11 评审 Important）。
    #[cfg(feature = "native")]
    #[test]
    fn kroki_client_init_failure_is_startup_config_error() {
        // 构造失败 → exit 2（配置错误路径），不是 panic
        assert_eq!(
            kroki_init_gate(Some("TLS 信任源初始化失败：No CA certificates were loaded from the system")),
            Err(2)
        );
        // 构造成功 → 放行
        assert_eq!(kroki_init_gate(None), Ok(()));
    }

    #[test]
    fn empty_token_is_rejected() {
        // 空 token 启动即拒（exit 2），先于 root 校验（root 故意指向不存在路径）
        assert_eq!(serve(args(Some(String::new())), Vec::new()), Err(2));
    }

    #[test]
    fn empty_root_list_is_rejected() {
        // 多值 --root 后缺根同样启动即拒（exit 2）
        let mut a = args(None);
        a.root.clear();
        assert_eq!(serve(a, Vec::new()), Err(2));
    }

    #[test]
    fn wildcard_cors_origin_is_rejected_cleanly() {
        // BUG-45：'*' 直传 AllowOrigin::list 会在 bind 前库内 panic（exit 101）；
        // 修复后启动即以配置错误退出（exit 2），且先于 root 校验无关紧要——
        // args() 的 root 故意指向不存在路径，只要 Err(2) 即达验收。
        let mut a = args(None);
        a.cors_origin = Some("*".to_string());
        assert_eq!(serve(a, Vec::new()), Err(2));
        // 通配形态变体同拒（防御不限于裸 '*'）
        let mut a = args(None);
        a.cors_origin = Some("http://*.example.com".to_string());
        assert_eq!(serve(a, Vec::new()), Err(2));
    }

    // ---------- 启动校验链直测（config 文件侧形态，台账 3-13/3-14） ----------

    /// 3-13：文件侧 allow_lan=false ≡ 缺省（不做「显式拒绝」）——false 不绕过
    /// 「allow_lan 必须 token」校验的否全面，也不新增面（config.rs 链测只锁
    /// true 的拒绝面，此处锁 false≡缺省的合并+校验直测）。
    #[test]
    fn file_allow_lan_false_equals_absent() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = vec![dir.path().to_path_buf()];
        let file_false =
            config::FileConfig { allow_lan: Some(false), ..Default::default() };

        // 合并面：false 与缺省同落 allow_lan=false（不产生「显式拒绝」形态）
        let resolved_false =
            resolve_config(ServeArgs { root: root.clone(), ..args(None) }, Some(file_false))
                .unwrap();
        let resolved_absent =
            resolve_config(ServeArgs { root: root.clone(), ..args(None) }, None).unwrap();
        assert!(!resolved_false.allow_lan);
        assert_eq!(resolved_false.allow_lan, resolved_absent.allow_lan);

        // 校验链面：无 CLI --allow-lan、无 token——两形态同过，不因 allow_lan 拒绝
        let a_false: ServeArgs = resolved_false.into();
        let a_absent: ServeArgs = resolved_absent.into();
        assert_eq!(validate_startup(&a_false, None), Ok(()));
        assert_eq!(validate_startup(&a_absent, None), Ok(()));
    }

    // ---------- kroki host 校验（spec 2026-10-23 §8.2：非法值 fail-closed） ----------

    /// kroki 上游 host 形态非法启动即拒：空白串（同 --token 空串先例）与非
    /// http(s):// 前缀（SSRF 防线——host 只接受绝对 http(s) URL）皆 fail-closed；
    /// 合法形态（含尾部斜杠，core 拼接时归一）通过。
    #[test]
    fn invalid_kroki_host_is_rejected() {
        let mut a = args(None);
        a.kroki_host = Some(String::new());
        assert_eq!(validate_startup(&a, None), Err("--kroki-host must not be empty".to_string()));
        let mut a = args(None);
        a.kroki_host = Some("   ".into());
        assert_eq!(validate_startup(&a, None), Err("--kroki-host must not be empty".to_string()));
        let mut a = args(None);
        a.kroki_host = Some("kroki.io".into());
        let err = validate_startup(&a, None).unwrap_err();
        assert!(err.contains("http:// or https://"), "got: {err}");
        assert!(err.contains("kroki.io"), "got: {err}");
        // 合法形态通过（root 须真实目录——本用例只在 kroki 校验上收口）
        let dir = tempfile::tempdir().expect("tempdir");
        let mut a = args(None);
        a.root = vec![dir.path().to_path_buf()];
        a.kroki_host = Some("https://kroki.io/".into());
        assert_eq!(validate_startup(&a, None), Ok(()));
    }

    /// 3-14：web_dist 指向文件（非目录）→ 校验链报错且消息含 is_dir 语义
    /// （消息以现状为准，锁现状文案）。
    #[test]
    fn web_dist_pointing_at_file_is_rejected() {
        let root_dir = tempfile::tempdir().expect("tempdir");
        let file_tmp = tempfile::tempdir().expect("tempdir");
        let web_dist = file_tmp.path().join("not-a-dir.txt");
        std::fs::write(&web_dist, b"x").expect("write file");

        let mut a = args(None);
        a.root = vec![root_dir.path().to_path_buf()];
        a.web_dist = Some(web_dist.clone());
        let err = validate_startup(&a, None).unwrap_err();
        assert!(err.contains("--web-dist is not a directory"), "got: {err}");
        assert!(err.contains(web_dist.to_string_lossy().as_ref()), "got: {err}");
    }

    // ---------- 挂载后端构造（per-kind 必填校验，错误消息含字段名） ----------

    #[test]
    fn s3_mount_requires_endpoint_bucket_and_keys() {
        let transport: Arc<dyn HttpTransport> = Arc::new(
            vviewer_storage::transport::MockTransport::new(),
        );
        for field in ["endpoint", "bucket", "access_key_id", "secret_access_key"] {
            let err = build_mount(&s3_cfg(field), transport.clone()).unwrap_err();
            assert!(err.contains(field), "field={field} err={err}");
            assert!(err.contains("s3 mount"), "field={field} err={err}");
        }
        // 全字段齐备 → 构造成功，元信息齐面（凭据不入 meta）
        let root = build_mount(&s3_cfg(""), transport).unwrap();
        let meta = &root.meta;
        assert_eq!(meta.kind, "s3");
        assert_eq!(meta.label.as_deref(), Some("docs"));
        assert_eq!(meta.bucket.as_deref(), Some("b1"));
        assert_eq!(meta.prefix, "sub");
        // 元信息结构面即无凭据字段（spec §2：凭据不入 health/mounts 回显/日志）
        let dbg = format!("{meta:?}");
        assert!(!dbg.contains("sk"), "meta 无凭据字段: {dbg}");
        // 远端能力降级（Global Constraints）
        let caps = root.backend.capabilities();
        assert!(!caps.watch && !caps.search);
    }

    #[test]
    fn webdav_mount_requires_endpoint_and_account_pair() {
        let transport: Arc<dyn HttpTransport> = Arc::new(
            vviewer_storage::transport::MockTransport::new(),
        );
        let mut cfg = MountConfig {
            kind: MountKind::WebDav,
            label: None,
            endpoint: Some("https://dav.example.com".into()),
            bucket: None,
            prefix: None,
            access_key_id: None,
            secret_access_key: None,
            username: Some("u".into()),
            password: Some("p".into()),
            path_style: None,
            region: None,
        };
        let root = build_mount(&cfg, transport.clone()).unwrap();
        assert_eq!(root.meta.kind, "webdav");
        assert_eq!(root.meta.bucket, None, "webdav 无 bucket");
        assert_eq!(root.meta.prefix, "");

        for field in ["endpoint", "username", "password"] {
            let saved = match field {
                "endpoint" => cfg.endpoint.take(),
                "username" => cfg.username.take(),
                _ => cfg.password.take(),
            };
            let err = build_mount(&cfg, transport.clone()).unwrap_err();
            assert!(err.contains(field), "field={field} err={err}");
            match field {
                "endpoint" => cfg.endpoint = saved,
                "username" => cfg.username = saved,
                _ => cfg.password = saved,
            }
        }
    }

    #[test]
    fn empty_mount_list_builds_nothing() {
        assert!(build_mount_roots(&[]).unwrap().is_empty());
    }

    #[test]
    fn mount_construction_error_is_indexed() {
        let err = build_mount_roots(&[s3_cfg("bucket"), s3_cfg("")]).unwrap_err();
        assert!(err.contains("mount #0"), "err={err}");
    }

    // ---------- 评审 M1/I1：展示面 endpoint userinfo 剥除 ----------
    // display_endpoint 的纯函数用例随实现下沉 storage crate（lib.rs tests）；
    // 此处保留装配链两线分离的集成锚。

    /// 两条线分离核实：meta/health 展示面剥除凭据，backend 连接面仍用原
    /// endpoint（凭据是连接所需——剥了会静默连不上）。
    #[tokio::test]
    async fn mount_meta_strips_userinfo_while_backend_keeps_original() {
        use vviewer_storage::transport::{http_response, MockTransport};

        let transport = Arc::new(
            MockTransport::new().with_route("HEAD", "b1", |_| {
                http_response(200, &[("content-length", "0")], b"")
            }),
        );
        let cfg = MountConfig {
            kind: MountKind::S3,
            label: None,
            endpoint: Some("http://ak:sk@127.0.0.1:9000".into()),
            bucket: Some("b1".into()),
            prefix: None,
            access_key_id: Some("AKIAIOSFODNN7EXAMPLE".into()),
            secret_access_key: Some("wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into()),
            username: None,
            password: None,
            path_style: None,
            region: None,
        };
        let root = build_mount(&cfg, transport.clone()).unwrap();

        // 展示面（health 摘要/Debug 的数据源）已剥除
        assert_eq!(root.meta.endpoint, "http://127.0.0.1:9000");
        let dbg = format!("{:?}", root.meta);
        assert!(!dbg.contains("ak:sk"), "{dbg}");

        // 连接面：stat 实际请求仍带原 endpoint（userinfo 在 URL 中）
        root.backend.stat(std::path::Path::new("a.txt")).await.unwrap();
        let reqs = transport.recorded_requests();
        assert_eq!(
            reqs[0].url,
            "http://ak:sk@127.0.0.1:9000/b1/a.txt",
            "backend 用原 endpoint"
        );
    }

    // ---------- serve 全链路带挂载端到端（台账 3-6） ----------

    /// 3-6：serve 全链路带挂载端到端（config→装配链→builder→router→三 API→
    /// tree/file 经挂载根）。MockTransport 免真实网络（`:505-541` 先例）：
    /// build_mount_roots 的缺省 transport 为 reqwest 不可注入，其逐项构造体
    /// （build_mount，装配链构造面以「合并产物过 build_mount_roots」烟测）
    /// 与 HTTP 面装置照既有先例以 build_mount + MockTransport 等价装配。
    #[tokio::test]
    async fn mounts_full_chain_config_to_router() {
        use vviewer_storage::transport::{http_response, MockTransport};

        const FULL_BODY: &[u8] = b"0123456789ABCDEFGHIJ"; // 20B
        /// S3 mock 列表页（ListObjectsV2 字面结构，与 tests/mounts_api.rs 同源缩略）。
        const LIST_PAGE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <IsTruncated>false</IsTruncated>
  <Contents><Key>sub/a.txt</Key><LastModified>2019-02-19T21:48:39.000Z</LastModified><Size>20</Size></Contents>
  <CommonPrefixes><Prefix>sub/dir/</Prefix></CommonPrefixes>
</ListBucketResult>"#;

        // config 面：TOML [[mount]] 字面形态（endpoint 携 userinfo——展示面
        // 剥除锚；region 为 3-17 可选字段，缺省 None）
        let file = config::FileConfig {
            mounts: vec![MountConfig {
                kind: MountKind::S3,
                label: Some("docs".into()),
                endpoint: Some("http://ak:sk@127.0.0.1:9000".into()),
                bucket: Some("b1".into()),
                prefix: Some("sub".into()),
                access_key_id: Some("AKIAIOSFODNN7EXAMPLE".into()),
                secret_access_key: Some("wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into()),
                username: None,
                password: None,
                path_style: Some(true),
                region: None,
            }],
            ..Default::default()
        };
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("local.txt"), b"local-root\n").unwrap();
        let resolved = resolve_config(
            ServeArgs { root: vec![dir.path().to_path_buf()], ..args(None) },
            Some(file),
        )
        .unwrap();
        assert_eq!(resolved.mounts.len(), 1);

        // 装配链构造面：合并产物过 build_mount_roots（构造零网络——缺省
        // reqwest transport 建连池不发起请求，s3_cfg 缺字段先例同路径）
        assert_eq!(build_mount_roots(&resolved.mounts).unwrap().len(), 1);

        // backend 构造：build_mount（装配链逐项构造体）+ MockTransport 路由
        let transport = Arc::new(
            MockTransport::new()
                .with_route("HEAD", "a.txt", |_| {
                    http_response(
                        200,
                        &[
                            ("content-length", "20"),
                            ("last-modified", "Fri, 24 May 2013 00:00:00 GMT"),
                        ],
                        b"",
                    )
                })
                .with_route("HEAD", "b1", |_| http_response(404, &[], b""))
                .with_route("GET", "list-type=2", |_| {
                    http_response(200, &[("content-type", "application/xml")], LIST_PAGE)
                })
                .with_route("GET", "a.txt", |req: &vviewer_storage::HttpRequest| {
                    let range = req
                        .headers
                        .iter()
                        .find(|(k, _)| k.eq_ignore_ascii_case("range"))
                        .map(|(_, v)| v.as_str());
                    match range {
                        Some("bytes=2-5") => http_response(
                            206,
                            &[("content-range", "bytes 2-5/20"), ("content-length", "4")],
                            b"2345",
                        ),
                        _ => http_response(200, &[("content-length", "20")], FULL_BODY),
                    }
                }),
        );
        let mount_root = build_mount(&resolved.mounts[0], transport.clone()).unwrap();
        // 展示面剥 userinfo（凭据不入 meta——装配链既有锚测同断言）
        assert_eq!(mount_root.meta.endpoint, "http://127.0.0.1:9000");

        // builder→router：serve() 同序装配（with_roots 先行、with_mounts 追加）
        let state = crate::state::AppState::new(
            resolved.root[0].clone(),
            resolved.web_dist.clone(),
            resolved.token.clone(),
            resolved.hidden,
            resolved.cors_origin.clone(),
        )
        .with_roots(resolved.root.clone())
        .with_mounts(vec![mount_root])
        .with_compute(resolved.compute)
        .with_runtime_transport(transport);
        let app = crate::build_router(state);

        // 三 API（无 token 部署免鉴权——spec §3 字面口径）：POST 201 注册，
        // rootIndex 自 fs_roots+静态段起算（fs 1 + 静态 1 → 2）
        let body = serde_json::json!({
            "kind": "s3",
            "label": "runtime-docs",
            "endpoint": "http://127.0.0.1:9000",
            "bucket": "b1",
            "prefix": "sub",
            "access_key_id": "ak",
            "secret_access_key": "sk",
            "path_style": true
        });
        let req = Request::builder()
            .method("POST")
            .uri("/api/mounts")
            .header("content-type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let res = app.clone().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::CREATED);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&bytes).unwrap()["rootIndex"],
            2,
            "{bytes:?}"
        );

        // 幂等：同指纹重注册 → 200 既有索引，不重复分配
        let req = Request::builder()
            .method("POST")
            .uri("/api/mounts")
            .header("content-type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let res = app.clone().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK, "幂等命中 200");
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&bytes).unwrap()["rootIndex"],
            2
        );

        // GET 清单：静态段（1）+ 运行时段（2）分段、endpoint 剥 userinfo、无凭据
        let res = app.clone().oneshot(Request::builder().uri("/api/mounts").body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        let v: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(v["fsRoots"], 1, "{v}");
        assert_eq!(v["staticMounts"].as_array().unwrap().len(), 1, "{v}");
        assert_eq!(v["staticMounts"][0]["rootIndex"], 1, "{v}");
        assert_eq!(v["runtimeMounts"][0]["rootIndex"], 2, "{v}");
        assert_eq!(v["runtimeMounts"][0]["endpoint"], "http://127.0.0.1:9000", "{v}");
        let text = String::from_utf8(bytes.to_vec()).unwrap();
        assert!(!text.contains("ak:sk"), "{text}");
        assert!(!text.contains("AKIAIOSFODNN7EXAMPLE"), "{text}");

        // DELETE 运行时项 → 204 + tombstone（清单不含已删项）
        let req = Request::builder()
            .method("DELETE")
            .uri("/api/mounts/2")
            .body(Body::empty())
            .unwrap();
        let res = app.clone().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::NO_CONTENT);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        assert!(bytes.is_empty());
        let res = app.clone().oneshot(Request::builder().uri("/api/mounts").body(Body::empty()).unwrap()).await.unwrap();
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&bytes).unwrap()["runtimeMounts"]
                .as_array()
                .unwrap()
                .len(),
            0,
            "{bytes:?}"
        );

        // tree 经挂载根（root=1 = 静态 S3）：目录优先、prefix 拼接
        let res = app.clone().oneshot(Request::builder().uri("/api/tree?root=1").body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        let tree: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        let names: Vec<&str> = tree["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, vec!["dir", "a.txt"], "目录优先: {tree}");

        // file 经挂载根：全量 200
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/file?root=1&path=a.txt")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        assert_eq!(bytes.as_ref(), FULL_BODY);

        // file Range：206 窗（backend 收到路由层已钳制的窗）
        let req = Request::builder()
            .uri("/api/file?root=1&path=a.txt")
            .header("range", "bytes=2-5")
            .body(Body::empty())
            .unwrap();
        let res = app.oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        assert_eq!(bytes.as_ref(), b"2345");
    }

    // ---------- 就绪协议（plan 2026-10-19 Task 1） ----------

    /// wire 契约锁定：壳侧（Task 2）按行首 strip_prefix("VV_READY port=") 解析，
    /// 输出不得携带时间戳/等级等任何装饰。
    #[test]
    fn ready_line_wire_format_is_exact() {
        assert_eq!(ready_line(8321), "VV_READY port=8321");
        assert_eq!(ready_line(0), "VV_READY port=0");
        assert_eq!(ready_line(u16::MAX), "VV_READY port=65535");
    }
}
