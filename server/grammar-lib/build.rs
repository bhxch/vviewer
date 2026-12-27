//! grammar-lib/build.rs：按 core 许可策略子集编译原生 grammar + 生成
//! grammar_entries.rs（发布双版本 spec §5.6）。
//!
//! 语言清单来自 gen-licenses 按 grammar-policy.json 过滤后的
//! grammars-core-manifest.json（仅 class=core；缺失显式 panic 指向 gen-licenses）。
//! grammar 源树由 tools/grammar-builder fetch 管线产出（VV_GRAMMAR_SOURCES，
//! 缺省 ../tools/grammar-builder/out/grammars——解析锚定本 crate 的父目录
//! server/，相对路径语义以 server crate 为基准）。源缺失的语言跳过编译
//! （partial 构建，本地开发友好）；CI 全量门禁以 GENERATED_COUNT==manifest
//! 条目数收口。工程手法沿用 Markpad build.rs（C++ scanner、-std=gnu11、vue
//! 符号 -D 改名），见 spec §2.2。
//!
//! 注意：本 crate 恒编译 grammar（无 native feature 门控——动态库的存在意义即
//! 承载原生 grammar；主程序侧按是否加载动态库决定是否启用高亮）。

use std::collections::HashSet;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(serde::Deserialize)]
struct GrammarEntry {
    name: String,
    dir: String,
    subpath: String,
    #[serde(rename = "cSymbol")]
    c_symbol: String,
}

#[derive(serde::Deserialize)]
struct ManifestFile {
    grammars: Vec<GrammarEntry>,
}

#[derive(serde::Deserialize)]
struct PolicyEntry {
    grammar: String,
    class: String,
}

#[derive(serde::Deserialize)]
struct PolicyFile {
    policies: Vec<PolicyEntry>,
}

/// 非 core 策略语言名集合（spec §5.1 单源 grammar-policy.json）：其查询资产不得
/// 拷入/内嵌进 core 动态库（否则 generated_parents 会把 gpl/exclude 语言查询
/// 一并 include_str! 进二进制）。查询父目录（ecma/_typescript 等）不在策略表内，
/// 另由 [`reachable_query_dirs`] 的继承可达性过滤：只保留从 core 语言经
/// `; inherits:` 可达的目录，不被任何 core 语言继承的孤立 helper（如 jinja/
/// codeql/protobuf）同样不进入动态库。
fn non_core_grammars() -> HashSet<String> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tools/grammar-builder/grammar-policy.json");
    let text = fs::read_to_string(&path).unwrap_or_else(|e| {
        panic!(
            "grammar-policy.json 缺失或不可读（{}）：发放许可策略单一事实源（spec §5.1）: {e}",
            path.display()
        )
    });
    let policy: PolicyFile = serde_json::from_str(&text).expect("grammar-policy.json");
    policy.policies.into_iter().filter(|p| p.class != "core").map(|p| p.grammar).collect()
}

fn main() {
    println!("cargo:rerun-if-changed=../grammars-core-manifest.json");
    println!("cargo:rerun-if-changed=../../tools/grammar-builder/grammar-policy.json");
    println!("cargo:rerun-if-env-changed=VV_GRAMMAR_SOURCES");

    // core manifest 为 gen-licenses 生成物（不入库）：运行时读取 + 缺失显式 panic
    // 指向 gen——include_str! 的编译期失败文案无指向性，且会使下方存在性检查
    // 沦为死代码（宏先炸），故必须运行时读取（cargo:rerun-if-changed 语义不变）。
    let manifest_path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../grammars-core-manifest.json");
    if !manifest_path.exists() {
        panic!(
            "grammars-core-manifest.json 缺失（构建源头化后不入库）：先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）生成全量 manifest，再跑 node tools/grammar-builder/gen-licenses.mjs"
        );
    }
    let manifest: Vec<GrammarEntry> = serde_json::from_str::<ManifestFile>(
        &fs::read_to_string(&manifest_path).expect("grammars-core-manifest.json 可读"),
    )
    .expect("grammars-core-manifest.json")
    .grammars;
    // 源树解析锚定本 crate 的父目录 server/ 而非 build script cwd：
    // VV_GRAMMAR_SOURCES 的相对路径语义以 server crate 为基准（README「相对
    // server crate 路径」契约）；绝对路径经 join 语义原样使用。
    let sources_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join(
        env::var("VV_GRAMMAR_SOURCES")
            .unwrap_or_else(|_| "../tools/grammar-builder/out/grammars".into()),
    );
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let excluded = non_core_grammars();

    copy_queries(&out_dir, &manifest, &excluded);

    let mut built: Vec<&GrammarEntry> = Vec::new();
    let mut missing: Vec<&str> = Vec::new();
    let mut cpp_scanners = 0usize;
    for e in &manifest {
        let rel = if e.subpath.is_empty() {
            e.dir.clone()
        } else {
            format!("{}/{}", e.dir, e.subpath)
        };
        let src = sources_root.join(&rel).join("src");
        if !src.join("parser.c").exists() {
            missing.push(&e.name);
            continue;
        }
        // grammar_dir = 源仓库根（不含 subpath），subpath 由 compile_grammar 内部拼接
        // （Markpad 原版契约；否则 ocaml 等带 subpath 语言路径双拼）
        if compile_grammar(e, &sources_root.join(&e.dir)) {
            cpp_scanners += 1;
        }
        built.push(e);
    }
    if !missing.is_empty() {
        println!(
            "cargo:warning=grammar 源缺失 {}/{}（partial 构建）：缺 [{}, ...]；全量获取：先 pnpm gen:sources（源清单再生）再 node tools/grammar-builder/build.mjs --fetch",
            built.len(),
            manifest.len(),
            missing.iter().take(8).cloned().collect::<Vec<_>>().join(","),
        );
    }

    generate_entries(&out_dir, &built, &excluded);
    // 含 C++ scanner 的 grammar（yaml/vue/ruby 等）需要 C++ 标准库，按 target 发链接
    // 指令：linux/android（及其余 unix 系）→ libstdc++、apple 系 → libc++、
    // windows/msvc 跳过（msvc 链接器默认拉入 CRT 的 C++ 运行时，无需显式指令；
    // windows-gnu 保守回退 stdc++）。无 C++ scanner 编译时不发，保持链接图干净。
    if cpp_scanners > 0 {
        let os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
        let msvc = env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
        let lib: Option<&str> = match os.as_str() {
            "macos" | "ios" => Some("c++"),
            "windows" if msvc => None,
            _ => Some("stdc++"),
        };
        if let Some(lib) = lib {
            println!("cargo:rustc-link-lib=dylib={lib}");
        }
    }
}

/// 解析查询文件头部的 `; inherits: a,b`（仅扫描首个非注释/非空行之前的头部
/// 注释区）。口径与 grammar-lib/src/queries.rs 的 `parse_inherits` 一致——两者
/// 分属构建脚本与库源码，规则需同步维护。
fn parse_inherits(content: &str) -> Vec<&str> {
    for line in content.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("; inherits:") {
            return rest.split(',').map(str::trim).filter(|s| !s.is_empty()).collect();
        }
        // 头部注释区结束即停（inherits 必须在首个指令/模式之前）
        if !line.starts_with(';') && !line.is_empty() {
            return Vec::new();
        }
    }
    Vec::new()
}

/// 从 core manifest 语言经 `; inherits:` 链可达的查询目录集合（含 manifest
/// 语言自身）。查询资产拷贝与 PARENT_ASSETS 生成只覆盖该集合：未被任何 core
/// 语言继承的孤立 helper 目录（jinja/codeql/protobuf 等）不随动态库嵌入。
fn reachable_query_dirs(root: &Path, manifest: &[GrammarEntry]) -> HashSet<String> {
    let mut reachable: HashSet<String> = manifest.iter().map(|e| e.name.clone()).collect();
    let mut pending: Vec<String> = reachable.iter().cloned().collect();
    while let Some(name) = pending.pop() {
        for kind in ["highlights.scm", "injections.scm", "locals.scm"] {
            let Ok(content) = fs::read_to_string(root.join(&name).join(kind)) else {
                continue;
            };
            for parent in parse_inherits(&content) {
                if reachable.insert(parent.to_string()) {
                    pending.push(parent.to_string());
                }
            }
        }
    }
    reachable
}

/// 查询三件套拷入 OUT_DIR/queries/<name>/（缺失文件物化为空串，使生成代码的
/// include_str! 恒可解析）。目录键用 manifest `name`（与 generate_entries /
/// queries.rs 注册表键一致；`dir` 仅用于定位源树）。仅拷贝从 core 语言可达的
/// 目录（见 [`reachable_query_dirs`]）并排除非 core 策略语言。
/// 追踪双层：目录级指令感知该目录内文件的新建/删除（此前不存在的
/// injections/locals.scm 落盘或移除时目录 mtime 变化，逐文件指令对新出现/已
/// 消失的路径无从追踪）；逐文件指令感知深层内容修改（目录级指令不感知）。
/// 双层并存，cargo 对重复路径去重。
/// assets/queries 为 gen-sources 产物不入库（spec F）：目录缺失显式 panic 指向
/// pnpm gen:sources。manifest 语言的缺失目录在此物化空串三件套（上游 helix
/// 删除了查询目录的语言，如 requirements/robots-txt）——与上方「缺失文件物化
/// 空串」同一设计语义，保证 generate_entries 的 include_str! 恒可解析
/// （spec F T3 实测订正）。
fn copy_queries(out_dir: &Path, manifest: &[GrammarEntry], excluded: &HashSet<String>) {
    let root =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/vviewer-highlight/assets/queries");
    if !root.exists() {
        panic!(
            "queries 资产目录缺失（构建源头化后不入库）：{}——先跑 pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）",
            root.display()
        );
    }
    // 每次重跑清空旧查询拷贝：策略变化 / 语言移出后不残留过期目录
    // （否则 generated_parents 会再次 include_str! 已被排除的查询资产）。
    let queries_out = out_dir.join("queries");
    if queries_out.exists() {
        fs::remove_dir_all(&queries_out).expect("清理 OUT_DIR/queries");
    }
    let reachable = reachable_query_dirs(&root, manifest);
    for dir in fs::read_dir(&root).expect("queries 资产目录") {
        let dir = dir.unwrap().path();
        if !dir.is_dir() {
            continue;
        }
        let name = dir.file_name().unwrap().to_str().unwrap();
        // gpl/exclude 语言与他人未继承的孤立 helper 查询资产不进 core 动态库
        if excluded.contains(name) || !reachable.contains(name) {
            continue;
        }
        println!("cargo:rerun-if-changed={}", dir.display());
        let dest = out_dir.join("queries").join(name);
        fs::create_dir_all(&dest).unwrap();
        for kind in ["highlights.scm", "injections.scm", "locals.scm"] {
            let src = dir.join(kind);
            if src.exists() {
                // 仅对存在的文件发指令：cargo 把不存在的路径视为永远变化，
                // 无守卫会导致 build script 每次构建重跑、全部 grammar 重编。
                println!("cargo:rerun-if-changed={}", src.display());
            }
            let text = fs::read_to_string(&src).unwrap_or_default();
            fs::write(dest.join(kind), text).unwrap();
        }
    }
    for e in manifest {
        let dest = out_dir.join("queries").join(&e.name);
        if dest.is_dir() {
            continue;
        }
        fs::create_dir_all(&dest).unwrap();
        for kind in ["highlights.scm", "injections.scm", "locals.scm"] {
            fs::write(dest.join(kind), "").unwrap();
        }
    }
}

/// scanner 编译单元可达面（src/ 顶层与 src/tree_sitter/）是否出现 bsearch 字样
/// （vendored libc 同名实现的检测口，见 compile_grammar 内 LNK2005 注）。
fn scanner_sources_mention_bsearch(src_dir: &Path) -> bool {
    fn dir_has(dir: &Path) -> bool {
        let Ok(rd) = fs::read_dir(dir) else {
            return false;
        };
        rd.flatten()
            .map(|e| e.path())
            .filter(|p| {
                matches!(
                    p.extension().and_then(|x| x.to_str()),
                    Some("c") | Some("h")
                )
            })
            .any(|p| fs::read_to_string(&p).map(|s| s.contains("bsearch")).unwrap_or(false))
    }
    dir_has(src_dir) || dir_has(&src_dir.join("tree_sitter"))
}

/// 编译单个 grammar：parser.c + scanner.c 走 cc；C++ scanner 走 cc（平台原生
/// C++ 编译器），vue 内嵌 html scanner 符号编译期 -D 改名。
/// 返回是否编译了 C++ scanner（供 main 决定 C++ 标准库链接指令）。
fn compile_grammar(e: &GrammarEntry, grammar_dir: &Path) -> bool {
    let src_dir = if e.subpath.is_empty() {
        grammar_dir.join("src")
    } else {
        grammar_dir.join(&e.subpath).join("src")
    };
    let lib_name = format!("tree_sitter_{}", e.name.replace('-', "_"));
    println!("cargo:rerun-if-changed={}", src_dir.join("parser.c").display());

    let mut build = cc::Build::new();
    // BUG-33（high，2026-10-10 探索复核确认、2026-10-17 定位）：vendored
    // tree-sitter-djot（treeman/tree-sitter-djot@759a618）的 C 外部扫描器在 -O2
    // 下存在 UB——release 构建对最小输入（"# Heading\n"）即 SIGSEGV 于
    // push_block 的 array_push（contents=NULL 直接写，gdb 实证），单请求杀死整个
    // 进程（文件服务+compute 同时不可用）；debug/-O0 构建同一输入全部正常。
    // 缓解：djot 的 C 编译单元（parser.c+scanner.c）锁定 -O0——扫描器单语言成本
    // 可忽略，djot 解析语义以 -O0（无优化）为准。真正修复 = 上游升级/修 scanner
    // 后摘除此 pin（回归守卫：tests/grammar_lib_real.rs
    // real_library_djot_minimal_inputs_do_not_crash、
    // e2e-server/t-cmp.spec.ts BUG-33）。
    if e.name == "djot" {
        build.opt_level(0);
    }
    build.file(src_dir.join("parser.c"));
    let p = src_dir.join("scanner.c");
    if p.exists() {
        build.file(p);
    }
    // LNK2005（v0.1.5 Windows 发布首撞，2026-12-24）：部分 grammar 源树 vendor 了
    // 与 libc 同名的非 static 实现——实锤 tree-sitter-perl：tsp_unicode.h 首行
    // `#include "bsearch.c"`（libiberty BSD 版，全局 bsearch 定义；scanner.c 包含
    // 该头）。Linux/macOS 静态链接下用户定义仅遮蔽 libc 同名符号；MSVC 把用户
    // .obj 与 CRT 库成员的同名强符号判 LNK2005 重定义。修法 = 编译期 -D 改名：
    // 定义与 vendored 头内三处调用同 TU 一致改名（vue scanner -D 改名同法先例），
    // 行为等价、零源码改动。判定扫 scanner 编译单元可达面，其它 grammar 未来
    // vendor 同名 libc 符号时自动覆盖。wasm 侧无碍，不重复处理。
    let _bsearch_rename = if scanner_sources_mention_bsearch(&src_dir) {
        let renamed = format!("vv_ts_local_bsearch_{}", e.name.replace('-', "_"));
        build.define("bsearch", renamed.as_str());
        Some(renamed)
    } else {
        None
    };
    build
        .flag_if_supported("-std=gnu11")
        .flag("-w")
        .include(&src_dir)
        .include(grammar_dir)
        .include(src_dir.parent().unwrap())
        .warnings(false)
        .compile(&lib_name);

    let scanner_cc = src_dir.join("scanner.cc");
    if !scanner_cc.exists() {
        println!("cargo:rustc-link-lib=static={lib_name}");
        return false;
    }
    println!("cargo:rerun-if-changed={}", scanner_cc.display());
    // C++ scanner 统一走 cc（平台原生 C++ 编译器：windows-msvc cl / macos clang++ /
    // linux g++）——按目标平台自选编译器与归档工具，产物天然被本平台链接器接纳。
    // vue scanner.cc 内嵌 html scanner 未改名符号（与独立 html grammar 的 scanner
    // 静态库重定义冲突）改为编译期 -D 改名：定义与内部引用同 TU 一致改名，外置
    // 扫描器经 TSLanguage 函数指针调用、无跨对象符号引用，改名零副作用。
    let mut cpp = cc::Build::new();
    cpp.cpp(true)
        .file(&scanner_cc)
        .flag_if_supported("-std=gnu++17")
        .warnings(false)
        .opt_level_str("s")
        .include(&src_dir)
        .include(grammar_dir)
        .include(src_dir.parent().unwrap());
    // -include cstdint（Markpad 注释：scanner 依赖 int32_t 而不自含头）：
    // gcc/clang 用 -include，msvc 用 /FI——两族强制包含旗标不通用，按 target 分发
    let target_env = env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if target_env == "msvc" {
        cpp.flag("/FIcstdint");
    } else {
        cpp.flag("-include").flag("cstdint");
    }
    if e.name == "vue" {
        // define 的 &str 借用需存活到 compile，改名值先物化为具主字符串
        let renames: Vec<(&str, String)> = [
            "tree_sitter_html_external_scanner_create",
            "tree_sitter_html_external_scanner_destroy",
            "tree_sitter_html_external_scanner_scan",
            "tree_sitter_html_external_scanner_serialize",
            "tree_sitter_html_external_scanner_deserialize",
        ]
        .iter()
        .map(|sym| (*sym, format!("vviewer_vue_{sym}")))
        .collect();
        for (sym, renamed) in &renames {
            cpp.define(sym, renamed.as_str());
        }
    }
    // cc 自动产出 lib{lib_name}_scanner.a 并发 rustc-link-lib/search 指令；链接序在
    // 主 C 库之后（C 库的 language 结构经函数指针调 scanner，无符号级反向依赖）
    cpp.compile(&format!("{lib_name}_scanner"));
    true
}

/// 生成 OUT_DIR/grammar_entries.rs：extern 声明 + entries/parents + 计数。
fn generate_entries(out_dir: &Path, built: &[&GrammarEntry], excluded: &HashSet<String>) {
    let q = out_dir.join("queries");
    let mut s = String::from(
        "// @generated by grammar-lib/build.rs — 手改无效\n// （不写 use：本文件由 queries.rs 以 include! 并入模块，LanguageFn 由宿主模块导入）\n\n",
    );
    for e in built {
        s.push_str(&format!("unsafe extern \"C\" {{ fn {}() -> *const (); }}\n", e.c_symbol));
    }
    s.push_str("\n/// 语言条目：(name, LanguageFn, highlights, injections, locals)。\n");
    s.push_str("pub fn generated_entries() -> Vec<(&'static str, LanguageFn, &'static str, &'static str, &'static str)> {\n    vec![\n");
    for e in built {
        let dir = q.join(&e.name);
        s.push_str(&format!(
            "        (\"{name}\", unsafe {{ LanguageFn::from_raw({sym}) }}, include_str!(r#\"{d}/highlights.scm\"#), include_str!(r#\"{d}/injections.scm\"#), include_str!(r#\"{d}/locals.scm\"#)),\n",
            name = e.name,
            sym = e.c_symbol,
            d = dir.display(),
        ));
    }
    s.push_str("    ]\n}\n\n/// 非语言的查询目录（; inherits 展开目标）：三件套（资产缺失的文件由 copy_queries 物化为空串）。\n");
    s.push_str("pub fn generated_parents() -> Vec<(&'static str, &'static str, &'static str, &'static str)> {\n    vec![\n");
    for dir in fs::read_dir(&q).unwrap() {
        let dir = dir.unwrap().path();
        let name = dir.file_name().unwrap().to_str().unwrap().to_string();
        if built.iter().any(|e| e.name == name) || excluded.contains(&name) {
            continue;
        }
        s.push_str(&format!(
            "        (\"{name}\", include_str!(r#\"{d}/highlights.scm\"#), include_str!(r#\"{d}/injections.scm\"#), include_str!(r#\"{d}/locals.scm\"#)),\n",
            name = name,
            d = dir.display(),
        ));
    }
    s.push_str("    ]\n}\n\n");
    s.push_str(&format!("pub const GENERATED_COUNT: usize = {};\n", built.len()));
    fs::write(out_dir.join("grammar_entries.rs"), s).unwrap();
}
