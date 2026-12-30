//! effective-languages：导出 grammar-lib 实际注册的可高亮语言集（单行 JSON）。
//!
//! 与 `supported_languages()` 同源（排序返回已注册语言，含 build.rs 编译与
//! queries.rs 查询编译两道收窄的真值）——e2e-prep 在 cargo build 后运行本 bin，
//! 产出 `{"languages":[...]}` 交给 `tools/gen-e2e-compute-langs.mjs --effective-langs`
//! 随 artifact 下发给 e2e-server 断言（Task 12 ⑤，取代纯 JS 启发式判据）。

fn main() {
    let languages = vviewer_grammars::supported_languages();
    println!("{}", serde_json::json!({ "languages": languages }));
}
