# ZeppBridge architecture summary

This page describes the product boundaries and current implementation of [v3.4.1](https://github.com/lingcang728/ZeppBridge/releases).

[简体中文](architecture.zh-CN.md)

## Core Boundaries

- All four outlets (Tauri desktop, local REST, CLI, MCP) are thin adapters over `zeppbridge-core`; units, timezone (`health_today`), provenance (`device` / `user_fused` / `unknown`), and missing-value semantics are single-sourced in `src-tauri/crates/core/src/contract.rs`.
- SQLite migrations in `src-tauri/crates/core/src/storage/migrations.rs` are strictly append-only (validated by unit tests).
- Official OAuth (via Cloudflare relay holding `client_secret`, REST polling only) and Advanced data complement each other; distinct device sources are never silently fused, and unrecognized payloads remain raw.
- Insights and weekly reports emit deterministic facts and personal-baseline evidence only—no population norms and no medical conclusions.
- Heart-rate zones are never estimated from age (no `220 - age`) and have no default preset; only measured local bases are offered.

## Non-Obvious Zepp API & Decoding Semantics

- **Four non-interchangeable event surfaces**:
  - `/v2/users/me/events` (ms `from`/`to`): HRV, readiness, Charge, respiratory rate, skin temp, BP, lactate threshold, Food.
  - `/users/{id}/events` (ms): `blood_oxygen` (**must omit `subType`** to receive `click`, `odi`, and `osa_event` together), `all_day_stress`, `PaiHealthInfo`.
  - `/users/{id}/events/dateString` (ISO date + `timeZone`): nightly `blood_oxygen/odi`, `osa_event`.
  - `/users/me/fileInfo/events`: COS file index only (not wired to avoid expanding host allow-list).
- **Workout detail sentinels & semantics**: `runPosture` sentinels `65535` (GCT, VO) and `255` (vertical stride ratio) map to `null`, never `0`. `equivPace` is grade-adjusted pace (not `1/speed`), filtered on read to 60–3600 s/km.
- **Unverified raw-only streams**: `Charge/insight_data` and `Charge/stress_data` (protobuf) stay raw-only; stress reads `all_day_stress`.
- **Capability probing requires controls**: `/v2/users/me/events` returns HTTP 200 `[]` for nonexistent stream names, so probes always pair a positive control (`hrv_sdnn/real_data`) and a nonexistent negative control.
