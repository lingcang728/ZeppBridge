# unstrap Backup Mapping Invariants

Code authority: `src-tauri/crates/core/src/import/unstrap.rs`, `import/unstrap_health.rs`, `storage/imports.rs`, `storage/import_health.rs`, and `export_unstrap/`.

- **Gap-fill only, Zepp wins**: never overwrite existing Zepp rows for the same minute, day, or overlapping sleep/workout. Tag imported rows with `device_id = "unstrap"`, `source_scope = "device"`, and `import_batch_id`.
- **Freshness isolation**: `stream_freshness` ignores rows with non-null `import_batch_id` so imported backups never fool cloud sync into thinking the cloud has no newer data. Retention cleanup and raw replay never touch imported rows.
- **Dates & sentinels**: CSV `epoch` is UTC seconds; daily tables require their own `date` column (skip the whole table if absent—never infer local day from timezone). `activity_minute.csv` sentinel `255` is unreadable; import only complete interior days with non-zero totals. Drop out-of-range vitals (HR 25–250 bpm, SpO₂ 50–100%, RMSSD 1–400 ms).
- **Separate HRV & no derived scores**: import `hrv.csv` (RMSSD only, GDSP 73) to `hrv_rmssd`, never mix `hrv_sdnn.csv`; skip unstrap's own derived scores (readiness, PAI, OSA, sleep score) and per-minute metrics requiring aggregation.
- **Folder auto-import**: ignore files modified within 30 s; read-only; pause permanently if the user undoes any auto-imported batch.
- **Export to unstrap**: omit today for once-per-day immutable tables (`resting_hr`, `daily_max_hr`, `strap_readiness`); keep `hrv` (RMSSD) and `hrv_sdnn` separate; leave missing cells blank, never `0`.
