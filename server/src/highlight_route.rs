//! `POST /api/compute/highlight`：服务端语法高亮 HTTP 适配层（spec
//! 2026-12-24 §5.6）。tree-sitter 解析与语言注册表在 grammar 动态库
//! （[`GrammarBackend`]）；本模块承接请求校验、path guard、range 切片、
//! 响应缓存/cacheId、`spawn_blocking` 与响应侧超时。
//!
//! 关键语义（与原 `vviewer_core::compute::highlight` 逐项保持一致）：
//! - 未知语言 400（校验后端宣告的 `supported_languages`）；text/path 超 20MB
//!   413；区间超限由后端返回 `payload_too_large` → 413；解析超
//!   [`HIGHLIGHT_TIMEOUT`] 504（响应侧放弃等待，不中断阻塞线程）；
//! - path 模式走 [`vviewer_core::guard::resolve_at`]（canonicalize 越界校验）
//!   并按 `(canonical_path, mtime_ms, size, lang, start_line, line_count)`
//!   缓存响应（64 条 LRU 简易淘汰）；缓存条目带 cacheId 令牌：客户端回传
//!   一致令牌即 `{"cached":true,"cacheId","baseLine"}` 极小帧；
//! - range 请求流式扫行、区间相对 chunk 首行，响应带 `baseLine`
//!   （= startLine）；
//! - 响应紧凑编码：`{intervals: [[s,e,ci],...], captures: [name,...]}`，
//!   后台返回（[`HighlightResponse`]）已按 UTF-16 偏移编码；无 range/text
//!   模式 `baseLine = 0`。

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use axum::http::StatusCode;
use serde::Deserialize;
use vviewer_core::error::CoreError;
use vviewer_core::state::CoreState;
use vviewer_core::CoreResponse;

use crate::grammar_lib::{GrammarBackend, GrammarLibError};

/// 响应体（grammar 库交付形状：区间三元组 UTF-16 偏移 + 捕获名索引）。
pub use crate::grammar_lib::HighlightResponse;

/// text/path 输入上限（UTF-8 字节）：超限 413。
pub const HIGHLIGHT_MAX_BYTES: usize = 20 * 1024 * 1024;

/// range.lineCount 上限：懒高亮按可视区请求，5000 行远超最大视口预算；
/// 超限 400（grammar 库内区间数上限之外的第一道闸，防单次请求解析量失控）。
pub const MAX_RANGE_LINES: u64 = 5000;

/// 缓存准入上限：区间数超过它的响应不进缓存（单条数十 MB，会迅速挤掉
/// 64 条 LRU 里的全部常规条目，命中率归零）。
pub const CACHE_MAX_INTERVALS: usize = 500_000;

/// 同步解析的响应侧超时：超限放弃等待返回 504（不中断线程）。
pub const HIGHLIGHT_TIMEOUT: Duration = Duration::from_secs(10);

/// 可视区行范围（serde rename 对齐前端驼峰契约；行号 0 起）。
#[derive(Debug, Copy, Clone, Deserialize, PartialEq, Eq)]
pub struct HighlightRange {
    #[serde(rename = "startLine")]
    pub start_line: u64,
    #[serde(rename = "lineCount")]
    pub line_count: u64,
}

#[derive(Deserialize)]
pub struct HighlightRequest {
    /// 服务端相对路径（走 guard；与 text 同时给出时优先 path）。
    #[serde(default)]
    pub path: Option<String>,
    /// 直接高亮的文本（≤ 20MB）。
    #[serde(default)]
    pub text: Option<String>,
    /// 语言名（grammar 库宣告表键）。
    #[serde(default)]
    pub lang: Option<String>,
    /// 可视区行范围（仅 path 模式接受；缺省 = 整文件）。
    #[serde(default)]
    pub range: Option<HighlightRange>,
    /// 多根索引（仅 path 模式；缺省 0 号根，越界 400）。
    #[serde(default)]
    pub root: Option<usize>,
    /// 会话缓存校验令牌（CMP-02/2，可选）：客户端对同一 (path,lang,range) 重开
    /// 时回传上次响应的 cacheId——与缓存条目一致则响应
    /// `{"cached":true,"cacheId","baseLine"}` 极小帧；不一致/缓存缺失照常回完整响应。
    #[serde(default, rename = "cacheId")]
    pub cache_id: Option<String>,
}

// ---------- backend 调用与错误映射 ----------

fn map_backend_error(e: GrammarLibError) -> CoreError {
    match e {
        GrammarLibError::BadRequest(m) => CoreError::bad_request(m),
        GrammarLibError::PayloadTooLarge(m) => CoreError::payload_too_large(m),
        GrammarLibError::Internal(m) => CoreError::internal(m),
        GrammarLibError::Load(m) => CoreError::internal(format!("grammar library error: {m}")),
    }
}

/// 对文本执行主语法高亮（阻塞，调用方放 spawn_blocking）：委托 grammar 后端，
/// 错误 envelope 映射回既有 HTTP 语义（bad_request→400 / payload_too_large→413
/// / internal→500）。
fn run_highlight(
    backend: &dyn GrammarBackend,
    lang: &str,
    text: &str,
) -> Result<HighlightResponse, CoreError> {
    backend.highlight(lang, text).map_err(map_backend_error)
}

// ---------- path 模式响应缓存 ----------

/// 缓存键必须含 lang：同 (path,mtime,size) 换语言请求结果不同。
/// 末两位 (start_line, line_count) 为 range 维度：无 range 用 (0, u64::MAX)
/// 占位——合法 lineCount ∈ 1..=[`MAX_RANGE_LINES`]，占位键与具体 range 键互不命中。
type CacheKey = (PathBuf, u64, u64, String, u64, u64);

/// 条目除响应本体外携带 cache_id（会话缓存校验令牌：键 + 响应内容进程内哈希）。
struct CacheEntry {
    resp: HighlightResponse,
    cache_id: String,
}

struct CacheInner {
    entries: HashMap<CacheKey, Arc<CacheEntry>>,
    order: VecDeque<CacheKey>,
}

pub struct HighlightCache {
    inner: Mutex<CacheInner>,
    hits: AtomicU64,
    misses: AtomicU64,
}

const CACHE_CAP: usize = 64;

static CACHE: LazyLock<HighlightCache> = LazyLock::new(|| HighlightCache {
    inner: Mutex::new(CacheInner { entries: HashMap::new(), order: VecDeque::new() }),
    hits: AtomicU64::new(0),
    misses: AtomicU64::new(0),
});

/// 缓存条目的会话校验令牌：缓存键全维 + 响应内容哈希。令牌只在同进程会话内
/// 比对（服务重启后旧 id 不匹配 → 完整响应，恰是期望语义）。
fn cache_id_for(key: &CacheKey, resp: &HighlightResponse) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    key.0.hash(&mut h);
    key.1.hash(&mut h);
    key.2.hash(&mut h);
    key.3.hash(&mut h);
    key.4.hash(&mut h);
    key.5.hash(&mut h);
    resp.base_line.hash(&mut h);
    for c in &resp.captures {
        c.hash(&mut h);
    }
    for interval in &resp.intervals {
        h.write_u64(interval[0]);
        h.write_u64(interval[1]);
        h.write_u64(interval[2]);
    }
    format!("{:016x}", h.finish())
}

impl HighlightCache {
    fn get(&self, key: &CacheKey) -> Option<Arc<CacheEntry>> {
        let mut inner = self.inner.lock().unwrap();
        let hit = inner.entries.get(key).cloned();
        if hit.is_some() {
            // LRU touch：移到访问序末尾
            if let Some(pos) = inner.order.iter().position(|k| k == key) {
                inner.order.remove(pos);
            }
            inner.order.push_back(key.clone());
            self.hits.fetch_add(1, Ordering::Relaxed);
        } else {
            self.misses.fetch_add(1, Ordering::Relaxed);
        }
        hit
    }

    fn insert(&self, key: CacheKey, resp: HighlightResponse) -> String {
        let cache_id = cache_id_for(&key, &resp);
        // 超大响应跳过缓存（请求仍正常返回）；同样回 cacheId。
        if resp.intervals.len() <= CACHE_MAX_INTERVALS {
            let mut inner = self.inner.lock().unwrap();
            let entry = Arc::new(CacheEntry { resp, cache_id: cache_id.clone() });
            if inner.entries.insert(key.clone(), entry).is_none() {
                inner.order.push_back(key);
            }
            while inner.entries.len() > CACHE_CAP {
                let Some(evict) = inner.order.pop_front() else { break };
                inner.entries.remove(&evict);
            }
        }
        cache_id
    }

    /// 条目数（测试断言用）。
    #[cfg(test)]
    fn len(&self) -> usize {
        self.inner.lock().unwrap().entries.len()
    }
}

/// 缓存命中/未命中计数（E2E 与集成测试观测钩子）。
#[doc(hidden)]
pub fn cache_stats() -> (u64, u64) {
    (CACHE.hits.load(Ordering::Relaxed), CACHE.misses.load(Ordering::Relaxed))
}

/// 清空缓存并归零计数（测试隔离用）。
#[doc(hidden)]
pub fn cache_reset() {
    CACHE.inner.lock().unwrap().entries.clear();
    CACHE.inner.lock().unwrap().order.clear();
    CACHE.hits.store(0, Ordering::Relaxed);
    CACHE.misses.store(0, Ordering::Relaxed);
}

// ---------- handler ----------

fn too_large(what: &str) -> CoreError {
    CoreError::payload_too_large(format!(
        "{what} exceeds {}MB limit",
        HIGHLIGHT_MAX_BYTES / 1024 / 1024
    ))
}

/// 解析任务的响应侧超时包装：deadline 内未完成 → 504（解析线程不中断）。
async fn parse_with_timeout(
    timeout: Duration,
    handle: tokio::task::JoinHandle<Result<HighlightResponse, CoreError>>,
) -> Result<HighlightResponse, CoreError> {
    match tokio::time::timeout(timeout, handle).await {
        Ok(Ok(Ok(resp))) => Ok(resp),
        Ok(Ok(Err(e))) => Err(e),
        Ok(Err(join_err)) => {
            Err(CoreError::internal(format!("highlight task panicked: {join_err}")))
        }
        Err(_) => Err(CoreError(
            StatusCode::GATEWAY_TIMEOUT,
            format!(
                "highlight timed out after {}ms (parsing thread finishes in background)",
                timeout.as_millis()
            ),
        )),
    }
}

/// 完整高亮响应序列化（附带 `cacheId` 会话令牌）：HighlightResponse 本身不带
/// 令牌字段，仅在线 Wire JSON 上合并；text 模式无缓存条目不走此处。
fn full_highlight_body(resp: &HighlightResponse, cache_id: &str) -> CoreResponse {
    let mut body = serde_json::to_value(resp).expect("HighlightResponse serializes");
    body["cacheId"] = serde_json::Value::String(cache_id.to_string());
    CoreResponse::json(StatusCode::OK, &body)
}

/// mtime → epoch 毫秒（取不到则 0，仍参与键区分大小/路径）。
fn mtime_ms(meta: &std::fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// [`read_line_chunk`] 的结果。
#[derive(Debug, PartialEq, Eq)]
enum ChunkRead {
    Ok { chunk: String, lines: u64 },
    StartBeyondEof { total: u64 },
    TooLarge,
}

/// 流式扫行（path+range 模式）：跳过 start_line 行后读至多 line_count 行，
/// `\n` join 为 chunk 文本——全程不整读文件，内存有界。行语义与 wc -l 同口径，
/// 行号 0 起；tokio `next_line` 剥离 `\r\n` 行尾，残留 `\r` 由调用方对 chunk
/// 沿用整文件路径的 replace 归一。
async fn read_line_chunk(
    path: &std::path::Path,
    start_line: u64,
    line_count: u64,
) -> std::io::Result<ChunkRead> {
    use tokio::io::AsyncBufReadExt;
    let file = tokio::fs::File::open(path).await?;
    let mut lines = tokio::io::BufReader::new(file).lines();
    let mut skipped: u64 = 0;
    while skipped < start_line {
        match lines.next_line().await? {
            Some(_) => skipped += 1,
            None => return Ok(ChunkRead::StartBeyondEof { total: skipped }),
        }
    }
    let mut bytes: u64 = 0;
    let mut chunk: Vec<String> = Vec::new();
    while (chunk.len() as u64) < line_count {
        match lines.next_line().await? {
            Some(l) => {
                bytes += l.len() as u64 + 1;
                chunk.push(l);
                if bytes > HIGHLIGHT_MAX_BYTES as u64 {
                    return Ok(ChunkRead::TooLarge);
                }
            }
            None => break, // 不足 line_count：越过文件尾，自然截断（200）
        }
    }
    if chunk.is_empty() {
        return Ok(ChunkRead::StartBeyondEof { total: start_line });
    }
    Ok(ChunkRead::Ok { chunk: chunk.join("\n"), lines: chunk.len() as u64 })
}

/// body `{path?, text?, lang, range?}` → `{intervals, captures, baseLine}`。
/// 错误语义：缺 lang / 未知语言 / 非法 range / 缺 path+text / 非 UTF-8 → 400；
/// text/path 或 chunk 超 20MB、后端区间超限 → 413；解析超时 → 504。
/// range 仅 path 模式接受；lineCount ∈ 1..=[`MAX_RANGE_LINES`]；startLine ≥
/// 文件实际行数 → 400 并报实际行数；lineCount 越过文件尾 → 自然截断（200）。
pub async fn highlight(
    state: &CoreState,
    backend: Arc<dyn GrammarBackend>,
    req: HighlightRequest,
    timeout: Duration,
) -> Result<CoreResponse, CoreError> {
    let Some(lang) = req.lang.as_deref().filter(|l| !l.is_empty()) else {
        return Err(CoreError::bad_request("missing lang"));
    };
    // 热路径只做成员判定（真实库实现读缓存表、不克隆整份语言表）；仅错误路径
    // 取完整语言表拼可读消息。判定放 spawn_blocking：首次调用会同步触发 grammar
    // Lazy 全量初始化（release ~12s），不得占住 async worker 线程。
    {
        let check_backend = Arc::clone(&backend);
        let check_lang = lang.to_owned();
        tokio::task::spawn_blocking(move || {
            if check_backend.supports(&check_lang) {
                return Ok(());
            }
            let supported = check_backend.supported_languages();
            Err(CoreError::bad_request(format!(
                "unsupported language: {check_lang} (supported: {supported:?})"
            )))
        })
        .await
        .map_err(|e| CoreError::internal(format!("grammar language check task failed: {e}")))??;
    }

    // range 结构校验（先于模式分流）：仅 path 模式接受（text+range → 400）
    if let Some(range) = req.range {
        if range.line_count == 0 || range.line_count > MAX_RANGE_LINES {
            return Err(CoreError::bad_request(format!(
                "range.lineCount must be in 1..={MAX_RANGE_LINES}, got {}",
                range.line_count
            )));
        }
        if req.path.as_deref().filter(|p| !p.is_empty()).is_none() {
            return Err(CoreError::bad_request(
                "range requires path mode (text + range is not supported)",
            ));
        }
    }

    // path 模式：guard 解析（400/403/404）→ 元数据 → 缓存查询 → 读文件/流式扫行
    let mut cache_key: Option<CacheKey> = None;
    let (text, base_line): (String, u64) =
        if let Some(path) = req.path.as_deref().filter(|p| !p.is_empty()) {
            let canonical =
                vviewer_core::guard::resolve_at(state, Some(path), req.root.unwrap_or(0)).await?;
            let meta = match tokio::fs::metadata(&canonical).await {
                Ok(m) if m.is_file() => m,
                Ok(_) => return Err(CoreError::bad_request("path is not a file")),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    return Err(CoreError::not_found("path not found"))
                }
                Err(e) => return Err(CoreError::internal(e.to_string())),
            };
            // 整文件模式保留 20MB 上限；range 模式流式扫行内存有界，不设上限
            if req.range.is_none() && meta.len() > HIGHLIGHT_MAX_BYTES as u64 {
                return Err(too_large("file"));
            }
            let (start_line, line_count) = match req.range {
                Some(r) => (r.start_line, r.line_count),
                None => (0, u64::MAX),
            };
            let key = (canonical.clone(), mtime_ms(&meta), meta.len(), lang.to_string(), start_line, line_count);
            if let Some(cached) = CACHE.get(&key) {
                if req.cache_id.as_deref() == Some(cached.cache_id.as_str()) {
                    return Ok(CoreResponse::json(
                        StatusCode::OK,
                        &serde_json::json!({
                            "cached": true,
                            "cacheId": cached.cache_id,
                            "baseLine": cached.resp.base_line,
                        }),
                    ));
                }
                return Ok(full_highlight_body(&cached.resp, &cached.cache_id));
            }
            let file_text: String = match req.range {
                Some(r) => match read_line_chunk(&canonical, r.start_line, r.line_count).await {
                    Ok(ChunkRead::Ok { chunk, .. }) => chunk,
                    Ok(ChunkRead::StartBeyondEof { total }) => {
                        return Err(CoreError::bad_request(format!(
                            "range.startLine {} is beyond end of file: {} lines",
                            r.start_line, total
                        )))
                    }
                    Ok(ChunkRead::TooLarge) => return Err(too_large("chunk")),
                    Err(e) if e.kind() == std::io::ErrorKind::InvalidData => {
                        return Err(CoreError::bad_request("file is not valid UTF-8"))
                    }
                    Err(e) => return Err(CoreError::internal(e.to_string())),
                },
                None => {
                    let bytes = tokio::fs::read(&canonical)
                        .await
                        .map_err(|e| CoreError::internal(e.to_string()))?;
                    match String::from_utf8(bytes) {
                        Ok(t) => t,
                        Err(_) => return Err(CoreError::bad_request("file is not valid UTF-8")),
                    }
                }
            };
            cache_key = Some(key);
            let base_line = req.range.map_or(0, |r| r.start_line);
            (file_text, base_line)
        } else if let Some(text) = req.text {
            if text.len() > HIGHLIGHT_MAX_BYTES {
                return Err(too_large("text"));
            }
            (text, 0)
        } else {
            return Err(CoreError::bad_request("path or text is required"));
        };

    // CRLF/CR → LF 归一化（两模式统一在解析前归一，与客户端口径一致）
    let text = text.replace("\r\n", "\n").replace('\r', "\n");

    // 同步解析：阻塞线程执行，响应侧超时（无法中断线程本身）
    let lang_owned = lang.to_string();
    let backend_for_task = Arc::clone(&backend);
    let handle =
        tokio::task::spawn_blocking(move || run_highlight(&*backend_for_task, &lang_owned, &text));
    let mut result = parse_with_timeout(timeout, handle).await?;
    result.base_line = base_line;

    if let Some(key) = cache_key {
        let cache_id = CACHE.insert(key, result.clone());
        return Ok(full_highlight_body(&result, &cache_id));
    }
    Ok(CoreResponse::json(StatusCode::OK, &result))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 缓存计数断言与其他用例串行（全局静态缓存跨用例共享）。
    fn serial_lock() -> std::sync::MutexGuard<'static, ()> {
        static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());
        SERIAL.lock().unwrap_or_else(|p| p.into_inner())
    }

    #[test]
    fn cache_skips_responses_over_interval_cap() {
        let _g = serial_lock();
        cache_reset();
        let key: CacheKey =
            (PathBuf::from("/tmp/huge.rs"), 1, 1, "rust".into(), 0, u64::MAX);
        CACHE.insert(
            key.clone(),
            HighlightResponse {
                intervals: vec![[0, 1, 0]; CACHE_MAX_INTERVALS + 1],
                captures: vec![],
                base_line: 0,
            },
        );
        assert_eq!(CACHE.len(), 0, "超 50 万区间的响应不进缓存");
        CACHE.insert(
            key.clone(),
            HighlightResponse {
                intervals: vec![[0, 1, 0]; CACHE_MAX_INTERVALS],
                captures: vec![],
                base_line: 0,
            },
        );
        assert_eq!(CACHE.len(), 1, "阈值内正常缓存");
        assert!(CACHE.get(&key).is_some());
        cache_reset();
    }

    #[test]
    fn cache_id_token_depends_on_key_and_content() {
        let _g = serial_lock();
        cache_reset();
        let key: CacheKey =
            (PathBuf::from("/tmp/tok.js"), 5, 100, "rust".into(), 0, u64::MAX);
        let resp = HighlightResponse {
            intervals: vec![[0, 4, 0], [4, 9, 1]],
            captures: vec!["keyword".into(), "string".into()],
            base_line: 7,
        };
        let id = CACHE.insert(key.clone(), resp.clone());
        assert_eq!(id.len(), 16, "令牌为 16 位 hex: {id}");
        assert_eq!(cache_id_for(&key, &resp), id);
        let mut other = resp.clone();
        other.base_line = 8;
        assert_ne!(CACHE.insert(key.clone(), other), id, "内容变化令牌必变");
        let key_b: CacheKey =
            (PathBuf::from("/tmp/tok.js"), 6, 100, "rust".into(), 0, u64::MAX);
        assert_ne!(CACHE.insert(key_b, resp), id, "键变化令牌必变");
        cache_reset();
    }

    #[test]
    fn cache_hit_miss_and_lru_eviction() {
        let _g = serial_lock();
        cache_reset();
        let key: CacheKey = (PathBuf::from("/tmp/a.rs"), 1, 2, "rust".into(), 0, u64::MAX);
        assert!(CACHE.get(&key).is_none(), "未插入时 miss");
        for i in 0..(CACHE_CAP as u64) {
            CACHE.insert(
                (PathBuf::from(format!("/tmp/k{i}")), 0, i, "rust".into(), 0, u64::MAX),
                HighlightResponse { intervals: vec![], captures: vec![], base_line: 0 },
            );
        }
        assert_eq!(CACHE.len(), CACHE_CAP);
        let hit0 = CACHE
            .get(&(PathBuf::from("/tmp/k0"), 0, 0, "rust".into(), 0, u64::MAX))
            .is_some();
        assert!(hit0);
        CACHE.insert(
            (PathBuf::from("/tmp/new"), 0, 9, "rust".into(), 0, u64::MAX),
            HighlightResponse { intervals: vec![], captures: vec![], base_line: 0 },
        );
        assert_eq!(CACHE.len(), CACHE_CAP, "上限 64");
        assert!(
            CACHE.get(&(PathBuf::from("/tmp/k0"), 0, 0, "rust".into(), 0, u64::MAX)).is_some(),
            "LRU touch 后 0 号保留"
        );
        assert!(
            CACHE.get(&(PathBuf::from("/tmp/k1"), 0, 1, "rust".into(), 0, u64::MAX)).is_none(),
            "最久未用的 1 号被淘汰"
        );
        let (hits, misses) = cache_stats();
        assert!(hits >= 2 && misses >= 2, "计数观测: hits={hits} misses={misses}");
        cache_reset();
        assert_eq!(cache_stats(), (0, 0));
        assert_eq!(CACHE.len(), 0);
    }

    #[test]
    fn cache_key_includes_lang_same_path_no_cross_hit() {
        let _g = serial_lock();
        cache_reset();
        let path = PathBuf::from("/tmp/poly.gl");
        let rust_key: CacheKey = (path.clone(), 7, 100, "rust".into(), 0, u64::MAX);
        let py_key: CacheKey = (path.clone(), 7, 100, "python".into(), 0, u64::MAX);
        let rust_resp = HighlightResponse {
            intervals: vec![[0, 1, 0]],
            captures: vec!["keyword".into()],
            base_line: 0,
        };
        let py_resp = HighlightResponse {
            intervals: vec![[0, 2, 0]],
            captures: vec!["string".into()],
            base_line: 0,
        };
        CACHE.insert(rust_key.clone(), rust_resp.clone());
        assert!(CACHE.get(&py_key).is_none(), "异 lang 不得互命中");
        CACHE.insert(py_key.clone(), py_resp.clone());
        assert_eq!(CACHE.get(&rust_key).unwrap().resp, rust_resp, "rust 键仍是 rust 响应");
        assert_eq!(CACHE.get(&py_key).unwrap().resp, py_resp, "python 键是 python 响应");
        cache_reset();
    }

    #[test]
    fn cache_key_range_dimension_no_cross_hit() {
        let _g = serial_lock();
        cache_reset();
        let whole: CacheKey = (PathBuf::from("/tmp/r.rs"), 1, 10, "rust".into(), 0, u64::MAX);
        let r03: CacheKey = (PathBuf::from("/tmp/r.rs"), 1, 10, "rust".into(), 0, 3);
        let whole_resp =
            HighlightResponse { intervals: vec![[0, 9, 0]], captures: vec![], base_line: 0 };
        let range_resp =
            HighlightResponse { intervals: vec![[0, 2, 0]], captures: vec![], base_line: 0 };
        CACHE.insert(whole.clone(), whole_resp.clone());
        assert!(CACHE.get(&r03).is_none(), "range 键不得命中无 range 条目");
        CACHE.insert(r03.clone(), range_resp.clone());
        assert_eq!(CACHE.get(&whole).unwrap().resp, whole_resp, "无 range 键仍是整文件响应");
        cache_reset();
    }

    #[tokio::test]
    async fn read_line_chunk_skip_truncate_and_beyond_eof() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("chunk.txt");
        std::fs::write(&p, "l0\nl1\nl2\nl3\n").unwrap();
        let ChunkRead::Ok { chunk, lines } = read_line_chunk(&p, 1, 2).await.unwrap() else {
            panic!("应为 Ok");
        };
        assert_eq!((chunk, lines), ("l1\nl2".to_string(), 2));
        let ChunkRead::Ok { chunk, lines } = read_line_chunk(&p, 2, 10).await.unwrap() else {
            panic!("应为 Ok");
        };
        assert_eq!((chunk, lines), ("l2\nl3".to_string(), 2));
        assert_eq!(
            read_line_chunk(&p, 4, 1).await.unwrap(),
            ChunkRead::StartBeyondEof { total: 4 }
        );
        let empty = dir.path().join("empty.txt");
        std::fs::write(&empty, "").unwrap();
        assert_eq!(
            read_line_chunk(&empty, 0, 3).await.unwrap(),
            ChunkRead::StartBeyondEof { total: 0 }
        );
        let crlf = dir.path().join("crlf.txt");
        std::fs::write(&crlf, "a\r\nb\r\n").unwrap();
        let ChunkRead::Ok { chunk, lines } = read_line_chunk(&crlf, 0, 5).await.unwrap() else {
            panic!("应为 Ok");
        };
        assert_eq!((chunk, lines), ("a\nb".to_string(), 2));
    }

    #[tokio::test(start_paused = true)]
    async fn parse_timeout_returns_504_with_injected_deadline() {
        let handle =
            tokio::spawn(std::future::pending::<Result<HighlightResponse, CoreError>>());
        let task = tokio::spawn(parse_with_timeout(Duration::from_millis(200), handle));
        tokio::time::advance(Duration::from_secs(1)).await;
        let err = task.await.unwrap().unwrap_err();
        assert_eq!(err.0, StatusCode::GATEWAY_TIMEOUT);
        assert!(
            err.1.contains("timed out after 200ms"),
            "报错应携带注入的 deadline: {}",
            err.1
        );
    }
}
