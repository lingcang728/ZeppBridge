# ZeppBridge 架构摘要

[English](architecture.md)

本文描述 v3.4.1 的产品边界与当前实现。

## 核心边界

- 桌面端、本机 REST、CLI、MCP 均为 `zeppbridge-core` 的薄适配层；单位、时区（`health_today`）、来源（`device` / `user_fused` / `unknown`）与缺失值语义只在 `src-tauri/crates/core/src/contract.rs` 定义一次。
- SQLite 迁移（`src-tauri/crates/core/src/storage/migrations.rs`）严格只追加（由单元测试守护）。
- 官方 OAuth（经 Cloudflare 中继加 `client_secret`，仅 REST 轮询）与高级数据互补；不同设备来源不静默融合，未核对结构保留原始报文。
- 洞察与周报只产基于个人基线的确定性事实与证据，不做医学结论；心率区间不用年龄公式（如 `220 - age`）且不设默认算法。

## 非显而易见的 Zepp 接口与解码陷阱

- **四套事件面不可混用**：
  - `/v2/users/me/events`（毫秒 `from`/`to`）：HRV、准备度、Charge、呼吸率、皮温、血压、乳酸阈、饮食。
  - `/users/{id}/events`（毫秒）：`blood_oxygen`（必须**不带 `subType`** 才能拿全 `click` / `odi` / `osa_event`）、`all_day_stress`、`PaiHealthInfo`。
  - `/users/{id}/events/dateString`（ISO 日期 + `timeZone`）：夜间 `blood_oxygen/odi`、`osa_event`。
  - `/users/me/fileInfo/events`：仅返回 COS 文件索引（未接入，避免扩大域名白名单）。
- **运动明细哨兵值**：`runPosture` 的 `65535`（触地时间、垂直振幅）与 `255`（步幅比）一律转 `null` 绝不为 `0`；`equivPace` 是坡度等效配速（非 `1/speed`），读出时过滤在 60–3600 s/km。
- **仅存原文的流**：`Charge/insight_data` 与 `Charge/stress_data`（protobuf）未核对不入规范表，压力读 `all_day_stress`。
- **能力探测必须带正负对照**：`/v2/users/me/events` 对不存在的流名也返回 200 空列表，探测必须配正对照（`hrv_sdnn/real_data`）和不存在流名负对照。
