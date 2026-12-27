//! 共享应用状态与 ticket 存储。
//!
//! 多端发布阶段二：业务状态核已迁 vviewer-core::state（Task 1 数据类型 +
//! Task 2 运行时挂载容器/register/unregister/root_at 与挂载配置构造面）；
//! ticket 域已迁 vviewer-core::tickets（Task 3：一次性 ticket 表 + 签发）。
//! 本模块持有 axum 特有面（静态/前端目录、CORS、watch hub、ticket 表实例）
//! 并保留 builder 与既有路径 re-export（调用点/测试零改动）。

use std::path::{Path, PathBuf};
use std::sync::Arc;

use vviewer_core::state::CoreState;
use vviewer_storage::transport::HttpTransport;

// 业务数据类型与挂载域随 Task 1/2 core 抽取迁入 vviewer-core（多端发布阶段
// 二）；ticket 域随 Task 3 迁入——原 `crate::state` 路径 re-export 保持既有
// 调用点/测试零改动。
pub use vviewer_core::state::{MountMeta, RootSpec};
pub use vviewer_core::mounts::{
    build_mount, mount_fingerprint, MountConfig, MountKind, MountRoot, RegistrationError,
    RuntimeMount, UnregisterError,
};
pub use vviewer_core::tickets::TicketStore;

/// 传给所有 axum handler 的共享状态（适配层面）：业务状态核 [`CoreState`]
/// （多端发布阶段二迁入 vviewer-core）+ axum 特有面。经 Deref 直达核字段
/// （`state.roots`/`state.token` 等既有调用点零改动——迁移期兼容缝，Task 2/3
/// 域抽取逐步把消费方迁到 core 后再评估收紧）。
///
/// **Task 4 收口裁决：保留 + 注记**（「有真实消费方则保留」口径）。迁移完成后
/// 剩余消费方全部在适配层内部，清点如下：
/// - `auth.rs`：`state.token`（Bearer 中间件读核令牌）；
/// - `routes/mod.rs`：`state.compute`（--compute 路由挂载门）；
/// - 适配层自有字段不经 Deref：`state.grammar_backend`（`routes/mod.rs` 高亮
///   路由挂载门、`routes/compute.rs` 处理器后端传递）；其宣告语言表经
///   `CoreState::set_grammar_languages` 原地写入核 `grammar_languages` 供
///   health 消费；
/// - 本模块 builder 群与 `AsRef<Path>`：Deref(Mut) 直改核字段（迁移期即如此，
///   其中 `with_runtime_*` 因核 builder 为 `mut self` 形态无法经 Deref 调用，
///   是显式桥而非缝的产物——Task 2 台账）；
/// - 测试面零消费（集成测试只走 builder 构造 + HTTP 断言；core 单测持裸
///   `CoreState`）。
///
/// 缝的收益：适配层读写核状态免 `.core` 前缀噪声；边界纪律（新业务代码不得
/// 绕 core 域 handler 直改核字段——核字段只经 builder 与 core handler 变更）
/// 由评审维持，不再设编译期屏障。
#[derive(Clone)]
pub struct AppState {
    /// 业务状态核（vviewer-core::state）：配置/多根容器/令牌/引擎覆盖 +
    /// 运行时挂载容器（Task 2 迁入）+ health 宣告缝注入面。
    pub core: CoreState,
    /// `--web-dist` 前端静态产物目录；未指定时 `/` 返回占位页。
    pub web_dist: Option<PathBuf>,
    /// `--cors-origin` 精确 origin；None = 不加 CORS 层。
    pub cors_origin: Option<String>,
    /// 一次性 ticket 表（SSE 升级用）。
    pub tickets: TicketStore,
    /// kroki 转发域状态（spec 2026-10-23 §8.2）：host 仅来自部署侧配置（SSRF
    /// 防线——客户端永不可指定上游），http 接缝为 native reqwest 实现（new 给
    /// core 缺省 host，serve 装配链经 [`AppState::with_kroki_host`] 覆盖为校验
    /// 后值；测试经 [`AppState::with_kroki`] 注入 mock）。随 native feature 门控
    /// ——裁剪形态 workspace 全图零 reqwest（routes/kroki 同款门）；worker 形态
    /// 的 kroki 装配在 worker crate（FetchKrokiHttp），不经本结构。
    #[cfg(feature = "native")]
    pub kroki: vviewer_core::kroki::KrokiState,
    /// kroki 转发域 native 传输的**客户端构造失败根因**（`None` = 构造成功）。
    ///
    /// reqwest 0.13 起 TLS 信任源为系统信任库（`rustls-platform-verifier`）：
    /// 客户端构造期同步加载**系统 CA 证书库**，库缺失/为空/加载失败即构造失败
    /// （0.12 的 webpki 根编译期内置，无此失败面——故 0.12 的启动期不可能失败）。
    /// 失败根因存此字段（不 panic），由 serve 装配链映射为**启动期配置错误**
    /// （与 storage 侧 `http transport init:` 同款：stderr 提示 + exit 2），
    /// 请求面另以同一根因落地（见 [`crate::routes::kroki::ReqwestKrokiHttp`]）。
    #[cfg(feature = "native")]
    pub kroki_init_error: Option<String>,
    /// root 变更广播中心（启动时创建一次，共享 watcher + debounce 聚合）；
    /// native feature 门控（worker 形态无此字段）。
    #[cfg(feature = "native")]
    pub changes: Arc<crate::watch::ChangeHub>,
    /// grammar 动态库后端（spec 2026-12-24 §5.6）：加载成功才 Some——
    /// `/api/compute/highlight` 路由挂载的唯一门槛（与 `--compute` 解耦）；
    /// 同时把语言表经 [`CoreState::set_grammar_languages`] 原地写入核供 health 宣告。
    #[cfg(feature = "native")]
    pub grammar_backend: Option<Arc<dyn crate::grammar_lib::GrammarBackend>>,
}

impl std::ops::Deref for AppState {
    type Target = CoreState;
    fn deref(&self) -> &CoreState {
        &self.core
    }
}

impl std::ops::DerefMut for AppState {
    fn deref_mut(&mut self) -> &mut CoreState {
        &mut self.core
    }
}

// health `searchEngine` 宣告注入已随 Task 3 search 域收编 core 退役：
// core::health 直调 `vviewer_core::search::resolve_paths`（与 /api/search
// 同一选择链，零漂移）。

impl AppState {
    pub fn new(
        root: PathBuf,
        web_dist: Option<PathBuf>,
        token: Option<String>,
        hidden: bool,
        cors_origin: Option<String>,
    ) -> Self {
        let mut core = CoreState::new(root, token, hidden);
        // health 宣告装配：版本随主 crate。compute/searchEngine 两个能力宣告
        // 缝（Task 1 预埋 fn 指针）均已随 Task 3 域收编 core 退役——health 在
        // core 内直调（native 门控），适配层零注入。
        core.version = env!("CARGO_PKG_VERSION");
        // 多根聚合 watch：每根一个 watcher 线程（单根即历史单 watcher 形状）；
        // watch 域随 native feature 门控（worker 形态无 watch hub、events 路由
        // 不挂载）
        #[cfg(feature = "native")]
        let changes = {
            let canonicals: Vec<PathBuf> =
                core.roots.iter().map(|r| r.canonical.clone()).collect();
            crate::watch::ChangeHub::spawn(&canonicals)
        };
        // kroki 转发域缺省装配（spec 2026-10-23 §8.2）：host 为 core 缺省，
        // serve 装配链经 with_kroki_host 覆盖为部署侧校验后值
        #[cfg(feature = "native")]
        let (kroki, kroki_init_error) = {
            // 构造失败（系统 CA 证书库不可用）不 panic：根因存入
            // `kroki_init_error`（装配链据此判启动期配置错误退出），接缝换成
            // 同根因的占位传输（请求面以同一根因落地，不静默成功）。
            match crate::routes::kroki::ReqwestKrokiHttp::new() {
                Ok(http) => {
                    let http: Arc<dyn vviewer_core::kroki::KrokiHttp> = Arc::new(http);
                    (
                        vviewer_core::kroki::KrokiState {
                            host: vviewer_core::kroki::DEFAULT_KROKI_HOST.to_string(),
                            http,
                        },
                        None,
                    )
                }
                Err(reason) => {
                    let http: Arc<dyn vviewer_core::kroki::KrokiHttp> =
                        Arc::new(crate::routes::kroki::UnavailableKrokiHttp::new(reason.clone()));
                    (
                        vviewer_core::kroki::KrokiState {
                            host: vviewer_core::kroki::DEFAULT_KROKI_HOST.to_string(),
                            http,
                        },
                        Some(reason),
                    )
                }
            }
        };
        Self {
            core,
            web_dist,
            cors_origin,
            tickets: TicketStore::default(),
            #[cfg(feature = "native")]
            kroki,
            #[cfg(feature = "native")]
            kroki_init_error,
            #[cfg(feature = "native")]
            changes,
            #[cfg(feature = "native")]
            grammar_backend: None,
        }
    }

    /// builder：覆盖多根列表（workspace 阶段 1 地基）。逐个 canonicalize，
    /// 失败回退原路径——与 [`AppState::new`] 同款；`root`/`root_canonical`
    /// 兼容视图同步为 0 号根。ChangeHub 重建为挂载全部根（旧 hub 随 drop 停止）。
    pub fn with_roots(mut self, roots: Vec<PathBuf>) -> Self {
        // M4 顺序防御：本方法**整体重建** roots 为纯 fs 根列表——若此前已追加
        // 挂载段（with_mounts 先行），挂载会被静默丢弃。以「当前 roots 全为 fs
        // 根」为不变式在 debug 构建即炸（正常装配链 with_roots 先行，或从未
        // with_mounts，恒满足；with_mounts 为纯追加可重复调用，无需断言）。
        debug_assert_eq!(
            self.fs_roots,
            self.roots.len(),
            "with_roots 会整体重建 fs 根列表并丢弃已追加挂载，须在 with_mounts 之前调用"
        );
        debug_assert!(!roots.is_empty(), "roots 不得为空：至少需要一个根");
        self.roots = roots
            .into_iter()
            .map(|raw| {
                let canonical =
                    std::fs::canonicalize(&raw).unwrap_or_else(|_| raw.clone());
                RootSpec::fs_root(raw, canonical, self.hidden)
            })
            .collect();
        if let Some(first) = self.roots.first() {
            // 先克隆再赋值：字段经 DerefMut 直达核，赋值窗口内不得同时持根借用
            let raw = first.raw.clone();
            let canonical = first.canonical.clone();
            self.root = raw;
            self.root_canonical = canonical;
        }
        self.fs_roots = self.roots.len();
        #[cfg(feature = "native")]
        {
            // ChangeHub 重建为挂载全部根（旧 hub 随 drop 停止）
            let canonicals: Vec<PathBuf> =
                self.roots.iter().map(|r| r.canonical.clone()).collect();
            self.changes = crate::watch::ChangeHub::spawn(&canonicals);
        }
        self
    }

    /// builder：追加静态挂载根（**须在 `with_roots` 之后调用**——`with_roots`
    /// 整体重建 fs 根列表；顺序契约以 debug_assert 锚定）。根序 = fs 根 + 挂载序
    /// （spec §2）；ChangeHub 不重建
    /// （挂载根 watch 能力 = false，无事件面）。注入形态为已构造 backend + 元
    /// 信息——测试可注入 MockTransport 构造的 S3/WebDAV（与 with_roots 的既有
    /// builder 模式同款）；无调用 = 纯 fs 部署，形状零变化。
    pub fn with_mounts(mut self, mounts: Vec<MountRoot>) -> Self {
        self.roots.extend(
            mounts
                .into_iter()
                .map(|m| RootSpec::mount(m.meta, m.backend)),
        );
        self
    }

    /// builder：注入运行时注册用 transport（测试注入 MockTransport，免真实
    /// 网络；未注入时首次注册懒建 reqwest——native 门控，阶段三 Task 1 自 core
    /// 挪出门控内）。容器在核 [`CoreState`]（Task 2 迁入），经核 builder
    /// [`CoreState::with_transport`] 注入（同一槽位，委托非平行实现）。
    pub fn with_runtime_transport(mut self, transport: Arc<dyn HttpTransport>) -> Self {
        self.core = self.core.with_transport(transport);
        self
    }

    /// builder：预置运行时挂载项（测试注入；与 [`CoreState::register_mount`]
    /// 同一容器，rootIndex 寻址语义一致——静态段之后按槽位序）。
    pub fn with_runtime_mounts(self, mounts: Vec<RuntimeMount>) -> Self {
        self.core.runtime_mounts.lock().unwrap().extend(mounts.into_iter().map(Some));
        self
    }

    /// builder：`--compute` 启用服务端计算端点（new 默认 false，既有测试零改动）。
    pub fn with_compute(mut self, compute: bool) -> Self {
        self.compute = compute;
        self
    }

    /// builder：注入 grammar 动态库后端（spec 2026-12-24 §5.6）。Some 时同时把
    /// 后端宣告的语言表排序写入核 `grammar_languages`（health 宣告
    /// `compute-highlight` + `computeLanguages`）；None 清除（无高亮能力）。
    #[cfg(feature = "native")]
    pub fn with_grammar_backend(
        mut self,
        backend: Option<Arc<dyn crate::grammar_lib::GrammarBackend>>,
    ) -> Self {
        match backend {
            Some(backend) => {
                let langs = backend.supported_languages();
                self.grammar_backend = Some(backend);
                self.core.set_grammar_languages(Some(langs));
            }
            None => {
                self.grammar_backend = None;
                self.core.set_grammar_languages(None);
            }
        }
        self
    }

    /// builder：注入 kroki 转发域整态（spec 2026-10-23 §8.2；测试经此注入
    /// mock KrokiHttp——与 with_runtime_transport 的 MockTransport 注入同款
    /// 缝）。host 语义见 [`AppState::with_kroki_host`]。
    ///
    /// **同时清掉 `kroki_init_error`**：本 builder 换掉的是整个 kroki 域整态
    /// （含 http 接缝），故 `AppState::new()` 期间因 reqwest 客户端构造失败
    /// （系统 CA 证书库不可用）而留下的启动期配置错误对注入后的态**已失效**——
    /// 留着会让装配链继续按「TLS 信任源初始化失败」判启动期配置错误，与注入
    /// 的可用接缝自相矛盾。
    #[cfg(feature = "native")]
    pub fn with_kroki(mut self, kroki: vviewer_core::kroki::KrokiState) -> Self {
        self.kroki = kroki;
        self.kroki_init_error = None;
        self
    }

    /// builder：覆盖 kroki 上游 host（http 接缝保持缺省 reqwest 实现）——serve
    /// 装配链专用：传入值已过启动校验链（非空 + http(s):// 前缀，spec 2026-10-23
    /// §8.2 的 SSRF 防线），本 builder 不再校验。
    #[cfg(feature = "native")]
    pub fn with_kroki_host(mut self, host: String) -> Self {
        self.kroki.host = host;
        self
    }

    /// builder：注入 ripgrep 路径（None = PATH 探测；测试注入不存在路径模拟 501）。
    pub fn with_rg_path(mut self, rg_path: Option<String>) -> Self {
        self.rg_path = rg_path;
        self
    }

    /// builder：注入 grep 路径（None = PATH 探测；测试注入不存在路径模拟 grep 缺失）。
    pub fn with_grep_path(mut self, grep_path: Option<String>) -> Self {
        self.grep_path = grep_path;
        self
    }
}

/// 供 Path 转发的便捷引用。
impl AsRef<Path> for AppState {
    fn as_ref(&self) -> &Path {
        &self.root
    }
}
