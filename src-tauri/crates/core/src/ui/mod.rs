//! 界面的只读一侧：不带 Tauri 的那一半命令。
//!
//! 桌面命令（src-tauri/src/commands）是这里的适配器：查询、返回形状和错误码都在 core，
//! 命令那边只管 Tauri 的状态和线程。

pub mod devices;
pub mod error;
pub mod reads;
pub mod status;
