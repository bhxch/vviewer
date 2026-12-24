//! 服务端计算模块（M6）：markdown/diagram 渲染端点的实现体。
//!
//! 多端发布阶段二 Task 3 自适配层 `vviewer/src/compute` 迁入，`#[cfg(feature =
//! "native")]` 门控——`--no-default-features`（worker 形态）时本模块编译不存在
//! （comrak/layout-rs/svgbob 重依赖一并裁剪，路由不挂载、health 不宣告
//! compute/diagrams，由适配层与 core::health 的门控语义协同）。
//!
//! 高亮计算已随发布双版本 spec §5.6（Task 7）迁出：tree-sitter 解析在
//! `vviewer-grammar-lib` 动态库，HTTP 适配/缓存/range 在 `vviewer::highlight_route`；
//! 本模块仅保留 markdown/diagram。

pub mod diagrams;
pub mod markdown;
