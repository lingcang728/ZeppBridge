//! SQLite schema 与迁移。
//!
//! 单独成文件的理由是它的读法和别处不一样：这里的每一段都是**追加**的历史，
//! 已经发布出去的迁移步骤永远不能再改——用户库里已经按当时的 DDL 建好了表，
//! 回头改动只会让老库和新库长得不一样。要改结构就往后加一个版本。
//!
//! 版本号是 `PRAGMA user_version`，当前值见 `super::CURRENT_SCHEMA_VERSION`。
//! 迁移由 `Database::open_migrated` 在拿到跨进程写锁并生成一份升级前备份之后
//! 调用，所以这里可以假定自己是唯一的写者。

use super::*;

mod body_age;
mod daily;
mod food;
mod sleep_versions;
mod strength;

impl Database {
    pub(super) fn reject_newer_schema(conn: &Connection) -> Result<()> {
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        if version > CURRENT_SCHEMA_VERSION {
            return Err(ZeppBridgeError::DataUnavailable(format!(
                "Database schema v{version} is newer than supported v{CURRENT_SCHEMA_VERSION}. Upgrade ZeppBridge before opening this database."
            )));
        }
        Ok(())
    }

    /// 迁移的事务边界。
    ///
    /// 这里面的每一步单独看都是幂等的，但**合起来不是原子的**，而且版本号
    /// 在过程中会先倒退再走回来：`PRAGMA user_version = 5` 那一行不在任何
    /// `if version < N` 守卫里，所以一个 v19 的库每次启动都要从 5 一路重新
    /// 盖到 19。在这中间断电或被强杀，磁盘上留下的就是「schema 已经是新的、
    /// 版本号却写着 8」——只读连接（CLI / MCP）看到版本对不上直接拒绝启动，
    /// 而用户完全不知道发生了什么。
    ///
    /// 包进一个事务之后，这个中间态对别的连接和对下一次启动都不存在：要么
    /// 整套迁移落地，要么一个字节都没写。DDL 在 SQLite 里是事务性的，
    /// `user_version` 存在头页里，同样跟着回滚。
    ///
    /// `journal_mode = WAL` 这类不能在事务里跑的 pragma 由 `from_connection`
    /// 在调用这里**之前**设好，不要往 `migrate_steps` 里加。
    pub(super) fn migrate(&self) -> Result<()> {
        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        match self.migrate_steps() {
            Ok(()) => {
                if self.conn.is_autocommit() {
                    // SQLite 自己把事务回滚掉了（I/O 错误、磁盘满、损坏都会
                    // 触发）。这时候一个改动都没落地，不能当成升级成功——那会
                    // 让下一步拿着旧 schema 当新的用。
                    return Err(ZeppBridgeError::DataUnavailable(
                        "数据库升级被中断，没有任何改动写入。请确认磁盘空间和文件权限后重试。"
                            .into(),
                    ));
                }
                self.conn.execute_batch("COMMIT;")?;
                Ok(())
            }
            Err(error) => {
                if !self.conn.is_autocommit() {
                    let _ = self.conn.execute_batch("ROLLBACK;");
                }
                Err(error)
            }
        }
    }

    fn migrate_steps(&self) -> Result<()> {
        Self::reject_newer_schema(&self.conn)?;
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at TEXT NOT NULL
            );",
        )?;
        let version: i64 = self
            .conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))?;

        // Repair a missing or historical four-column key before the old v4
        // IF NOT EXISTS statement can recreate it and reject two devices.
        if version >= 7 {
            let columns: i64 = self.conn.query_row(
                "SELECT COUNT(*) FROM pragma_index_info('uq_daily_metric_key')",
                [],
                |row| row.get(0),
            )?;
            if columns == 0 || columns == 4 {
                self.conn.execute_batch(
                    "DROP INDEX IF EXISTS uq_daily_metric_key;
                     CREATE UNIQUE INDEX uq_daily_metric_key
                         ON daily_metrics(date, metric, unit, source_scope, COALESCE(device_id, ''));",
                )?;
            }
        }

        if version < 1 {
            self.conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS source_accounts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    source_type TEXT NOT NULL,
                    region_host TEXT NOT NULL,
                    external_user_hash TEXT NOT NULL,
                    auth_state TEXT NOT NULL,
                    capabilities TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS raw_records (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    stream TEXT NOT NULL,
                    source_key TEXT NOT NULL,
                    source_scope TEXT NOT NULL,
                    device_id TEXT,
                    start_utc TEXT NOT NULL,
                    end_utc TEXT,
                    payload TEXT NOT NULL,
                    payload_hash TEXT NOT NULL,
                    fetched_at TEXT NOT NULL,
                    UNIQUE(stream, source_key)
                );
                CREATE TABLE IF NOT EXISTS metric_samples (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    metric TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    value REAL NOT NULL,
                    unit TEXT NOT NULL,
                    source_scope TEXT NOT NULL,
                    device_id TEXT,
                    raw_record_id INTEGER,
                    FOREIGN KEY(raw_record_id) REFERENCES raw_records(id)
                );
                CREATE TABLE IF NOT EXISTS daily_metrics (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    date TEXT NOT NULL,
                    metric TEXT NOT NULL,
                    value REAL NOT NULL,
                    unit TEXT NOT NULL,
                    source_scope TEXT NOT NULL,
                    device_id TEXT,
                    raw_record_id INTEGER,
                    FOREIGN KEY(raw_record_id) REFERENCES raw_records(id)
                );
                CREATE TABLE IF NOT EXISTS sleep_sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sleep_id TEXT NOT NULL UNIQUE,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    score INTEGER,
                    duration_minutes INTEGER NOT NULL,
                    deep_minutes INTEGER NOT NULL,
                    light_minutes INTEGER NOT NULL,
                    rem_minutes INTEGER NOT NULL,
                    awake_minutes INTEGER NOT NULL,
                    source_scope TEXT NOT NULL,
                    device_id TEXT,
                    raw_record_id INTEGER,
                    FOREIGN KEY(raw_record_id) REFERENCES raw_records(id)
                );
                CREATE TABLE IF NOT EXISTS workouts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    workout_id TEXT NOT NULL UNIQUE,
                    workout_type TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    distance_meters REAL,
                    calories INTEGER,
                    avg_hr INTEGER,
                    max_hr INTEGER,
                    training_load REAL,
                    vo2max REAL,
                    source_scope TEXT NOT NULL,
                    device_id TEXT,
                    raw_record_id INTEGER,
                    FOREIGN KEY(raw_record_id) REFERENCES raw_records(id)
                );
                CREATE TABLE IF NOT EXISTS sleep_stages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sleep_id TEXT NOT NULL,
                    stage TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    FOREIGN KEY(sleep_id) REFERENCES sleep_sessions(sleep_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS workout_samples (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    workout_id TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    heart_rate INTEGER,
                    pace REAL,
                    speed REAL,
                    cadence REAL,
                    altitude REAL,
                    FOREIGN KEY(workout_id) REFERENCES workouts(workout_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS route_points (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    workout_id TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    latitude REAL NOT NULL,
                    longitude REAL NOT NULL,
                    altitude REAL,
                    FOREIGN KEY(workout_id) REFERENCES workouts(workout_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS sync_state (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    stream TEXT NOT NULL UNIQUE,
                    last_sync TEXT,
                    cursor TEXT,
                    status TEXT NOT NULL,
                    error TEXT,
                    needs_reauth INTEGER NOT NULL DEFAULT 0,
                    records_written INTEGER NOT NULL DEFAULT 0,
                    capability TEXT NOT NULL DEFAULT 'verified',
                    message TEXT,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_metric_samples_metric_timestamp
                    ON metric_samples(metric, timestamp);
                CREATE INDEX IF NOT EXISTS idx_daily_metrics_date_metric
                    ON daily_metrics(date, metric);
                CREATE INDEX IF NOT EXISTS idx_raw_records_fetched_at
                    ON raw_records(fetched_at);
                PRAGMA user_version = 1;",
            )?;
            self.conn.execute(
                "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(1, ?1)",
                [Utc::now().to_rfc3339()],
            )?;
        } else {
            // Databases created by the initial MVP may have the core tables but
            // lack the richer sync columns.  Add only missing columns so the
            // migration remains idempotent.
            self.ensure_table_columns(
                "sync_state",
                &[
                    ("cursor", "TEXT"),
                    ("needs_reauth", "INTEGER NOT NULL DEFAULT 0"),
                    ("records_written", "INTEGER NOT NULL DEFAULT 0"),
                    ("capability", "TEXT NOT NULL DEFAULT 'verified'"),
                    ("message", "TEXT"),
                ],
            )?;
            self.ensure_table_columns("raw_records", &[("payload_hash", "TEXT")])?;
        }

        // C9: ancient libraries can carry duplicate metric_samples that make
        // the historical unique-index CREATE below fail. Dedupe first; do not
        // rewrite that published DDL.
        if version < 28 {
            self.conn.execute_batch(
                "DELETE FROM metric_samples
                 WHERE id NOT IN (
                     SELECT MIN(id) FROM metric_samples
                     GROUP BY metric, timestamp, unit, source_scope, COALESCE(device_id, '')
                 );",
            )?;
        }

        // Expression indexes are needed because SQLite treats NULLs as distinct
        // in ordinary UNIQUE constraints.  COALESCE makes a missing device id a
        // deterministic part of the canonical key.
        //
        // The daily_metrics unique-key rebuild is destructive (DELETE + DROP +
        // CREATE INDEX). Running it on every launch of a 1GB library is how
        // a force-killed startup left a truncated file and flash-crashed the
        // next double-click. Only do that work when upgrading older schemas.
        if version < 4 {
            self.conn.execute_batch(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_metric_sample_key
                     ON metric_samples(metric, timestamp, unit, source_scope, COALESCE(device_id, ''));
                  DELETE FROM daily_metrics WHERE id NOT IN (
                      SELECT MIN(id) FROM daily_metrics
                      GROUP BY date, metric, unit, source_scope);
                  DROP INDEX IF EXISTS uq_daily_metric_key;
                  CREATE UNIQUE INDEX uq_daily_metric_key
                     ON daily_metrics(date, metric, unit, source_scope);
                 CREATE TABLE IF NOT EXISTS app_meta (
                     key TEXT PRIMARY KEY,
                     value TEXT NOT NULL,
                     updated_at TEXT NOT NULL
                 );
                 PRAGMA user_version = 4;",
            )?;
        } else {
            self.conn.execute_batch(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_metric_sample_key
                     ON metric_samples(metric, timestamp, unit, source_scope, COALESCE(device_id, ''));
                 CREATE UNIQUE INDEX IF NOT EXISTS uq_daily_metric_key
                     ON daily_metrics(date, metric, unit, source_scope);
                 CREATE TABLE IF NOT EXISTS app_meta (
                     key TEXT PRIMARY KEY,
                     value TEXT NOT NULL,
                     updated_at TEXT NOT NULL
                 );",
            )?;
        }
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(2, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(3, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.ensure_table_columns(
            "sleep_sessions",
            &[("rem_available", "INTEGER NOT NULL DEFAULT 1")],
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(4, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.ensure_table_columns("sleep_sessions", &[("synced_at", "TEXT")])?;
        self.ensure_table_columns(
            "workouts",
            &[
                ("synced_at", "TEXT"),
                ("gps_available", "INTEGER NOT NULL DEFAULT 0"),
                ("sample_count", "INTEGER NOT NULL DEFAULT 0"),
            ],
        )?;
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS device_identities (
                alias TEXT PRIMARY KEY,
                name TEXT,
                firmware TEXT,
                serial TEXT,
                device_id TEXT,
                timezone TEXT,
                updated_at TEXT NOT NULL
            );",
        )?;
        if let Err(error) = self.conn.execute(
            "UPDATE sleep_sessions
             SET synced_at = (
                 SELECT fetched_at FROM raw_records
                 WHERE raw_records.id = sleep_sessions.raw_record_id
             )
             WHERE synced_at IS NULL",
            [],
        ) {
            if !is_corrupt_sqlite(&error) {
                return Err(error.into());
            }
        }
        if let Err(error) = self.conn.execute(
            "UPDATE workouts
             SET synced_at = (
                 SELECT fetched_at FROM raw_records
                 WHERE raw_records.id = workouts.raw_record_id
             )
             WHERE synced_at IS NULL",
            [],
        ) {
            if !is_corrupt_sqlite(&error) {
                return Err(error.into());
            }
        }
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(5, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 5;")?;
        self.ensure_table_columns(
            "workouts",
            &[("zepp_source", "TEXT"), ("zepp_type", "INTEGER")],
        )?;
        self.ensure_table_columns("workout_samples", &[("stride", "REAL")])?;
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_pauses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                workout_id TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                kind TEXT NOT NULL,
                FOREIGN KEY(workout_id) REFERENCES workouts(workout_id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_workout_samples_workout
                ON workout_samples(workout_id, timestamp);
            CREATE INDEX IF NOT EXISTS idx_route_points_workout
                ON route_points(workout_id, timestamp);
            PRAGMA user_version = 6;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(6, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // daily_metrics' canonical key predates device attribution, so two
        // devices reporting the same metric on the same day collide and one
        // silently overwrites the other. metric_samples already keys on
        // COALESCE(device_id, '') (version 4); bring daily_metrics in line.
        // Widening a unique key can never surface a duplicate, so unlike the
        // version-4 rebuild this needs no DELETE. Gate it on the version so a
        // large library does not rebuild the index on every launch.
        if version < 7 {
            self.conn.execute_batch(
                "DROP INDEX IF EXISTS uq_daily_metric_key;
                 CREATE UNIQUE INDEX uq_daily_metric_key
                     ON daily_metrics(date, metric, unit, source_scope, COALESCE(device_id, ''));
                 PRAGMA user_version = 7;",
            )?;
        }
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(7, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // Per-kilometre splits are derived from the raw detail payload, so the
        // table starts empty and fills in on the next normalizer replay.
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_splits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                workout_id TEXT NOT NULL,
                split_index INTEGER NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                distance_m REAL NOT NULL,
                duration_seconds INTEGER NOT NULL,
                pace_min_per_km REAL,
                avg_hr INTEGER,
                max_hr INTEGER,
                elevation_gain_m REAL,
                elevation_loss_m REAL,
                partial INTEGER NOT NULL,
                FOREIGN KEY(workout_id) REFERENCES workouts(workout_id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_workout_splits_workout
                ON workout_splits(workout_id, split_index);
            PRAGMA user_version = 8;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(8, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // `wc` has been in every band payload all along; nights already stored
        // backfill on the next normalizer replay.
        self.ensure_table_columns("sleep_sessions", &[("wake_count", "INTEGER")])?;
        self.conn.execute_batch("PRAGMA user_version = 9;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(9, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // Running power and form come from the same detail payload the samples
        // already carry, so the columns start empty and fill in on the replay
        // that the revision bump triggers.
        self.ensure_table_columns(
            "workout_samples",
            &[
                ("power_watts", "REAL"),
                ("ground_contact_ms", "REAL"),
                ("vertical_oscillation_mm", "REAL"),
                ("vertical_ratio_pct", "REAL"),
                ("equivalent_pace_s", "REAL"),
            ],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 10;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(10, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // Keep Zepp's raw numeric fact, our interpretation, and a user's local
        // correction as separate layers. Existing rows are classified from the
        // evidence already stored; the revision bump then replays retained raw
        // records using the current normalizer without changing cloud sync time.
        self.ensure_table_columns(
            "workouts",
            &[
                ("workout_type_source", "TEXT NOT NULL DEFAULT 'missing'"),
                ("workout_type_override", "TEXT"),
                ("workout_type_conflict", "TEXT"),
            ],
        )?;
        if version < 11 {
            self.conn.execute_batch(
                "UPDATE workouts
                    SET workout_type_source = CASE
                        WHEN zepp_type IS NOT NULL AND workout_type LIKE 'unknown:%' THEN 'unknown_code'
                        WHEN zepp_type IS NOT NULL THEN 'numeric_mapped'
                        WHEN workout_type <> 'unknown' THEN 'string_field'
                        ELSE 'missing'
                    END;",
            )?;
        }
        self.conn.execute_batch("PRAGMA user_version = 11;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(11, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // Per-stream provenance: fetch / parse / write are three different
        // things that can fail independently, and collapsing them into one
        // status is how "the data is stale" becomes unanswerable. The table
        // starts empty; `data_health` falls back to raw_records.fetched_at so
        // an upgraded library does not claim it has never fetched anything.
        //
        // The raw_record_id indexes make the "retained but never normalized"
        // count a lookup instead of four full scans of the canonical tables.
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS stream_provenance (
                stream TEXT PRIMARY KEY,
                last_fetch_ok_at TEXT,
                last_fetch_error_at TEXT,
                last_fetch_error_kind TEXT,
                last_fetch_error_message TEXT,
                last_parse_ok_at TEXT,
                last_parse_error_at TEXT,
                last_parse_error_kind TEXT,
                last_parse_error_message TEXT,
                last_write_ok_at TEXT,
                last_write_error_at TEXT,
                last_write_error_kind TEXT,
                last_write_error_message TEXT,
                last_written_records INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_metric_samples_raw
                ON metric_samples(raw_record_id);
            CREATE INDEX IF NOT EXISTS idx_daily_metrics_raw
                ON daily_metrics(raw_record_id);
            CREATE INDEX IF NOT EXISTS idx_sleep_sessions_raw
                ON sleep_sessions(raw_record_id);
            CREATE INDEX IF NOT EXISTS idx_workouts_raw
                ON workouts(raw_record_id);
            CREATE INDEX IF NOT EXISTS idx_raw_records_stream
                ON raw_records(stream);
            PRAGMA user_version = 12;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(12, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // The user-correction layer. Kept in its own tables so a normalizer
        // replay can rewrite ZeppBridge's interpretation without touching what
        // the user told us, and so a correction is always displayable as
        // "you filled this in" rather than as a recognition result.
        //
        // Both tables answer real reports: a custom Zepp training template
        // arrives as a numeric code the bundled catalog does not know, and some
        // accounts' device responses carry no product-name field at all, so no
        // amount of matching can name the watch.
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_code_labels (
                zepp_type INTEGER PRIMARY KEY,
                label TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS device_model_overrides (
                device_key TEXT PRIMARY KEY,
                catalog_id TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            PRAGMA user_version = 13;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(13, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 历史覆盖账本。「请求过」「拿到了」「写进去了」和「云端没有返回」是
        // 四种不同的状态；只记一个「已同步到某年某月」会让它们长得一模一样，
        // 于是既没法断点续传，也没法诚实回答「我的历史到底补全了没有」。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS coverage_ledger (
                stream TEXT NOT NULL,
                chunk_start TEXT NOT NULL,
                chunk_end TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                requested_at TEXT,
                fetched_at TEXT,
                persisted_at TEXT,
                records INTEGER NOT NULL DEFAULT 0,
                error TEXT,
                updated_at TEXT NOT NULL,
                PRIMARY KEY(stream, chunk_start)
            );
            CREATE INDEX IF NOT EXISTS idx_coverage_ledger_status
                ON coverage_ledger(status, chunk_start DESC);
            PRAGMA user_version = 14;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(14, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 压缩后的原始报文。
        //
        // 原始报文是整个库里最占地方的东西：这台机器上 2000 多条 raw_records
        // 就吃掉了一 GB 出头，而它们是 JSON 文本，deflate 之后只剩 18%。
        //
        // 新增一列而不是改 `payload`：已发布的 DDL 不能改，而且旧行必须原样
        // 可读。读的时候优先用 `payload_zip`，没有就退回 `payload`。
        self.ensure_table_columns("raw_records", &[("payload_zip", "BLOB")])?;
        self.conn.execute_batch("PRAGMA user_version = 15;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(15, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 补拉的尝试次数。
        //
        // 没有这一列时，`failed` 和 `pending` 在待办查询里完全等价：一块失败
        // 之后立刻回到队首，下一轮必然再选中它，后面的块永远轮不上。记下尝试
        // 次数，才能把「这一轮已经试过」和「以后还可以再试」分开，也才能让
        // 确定性失败（比如报文能拿到但一条都解析不出来）在自动重试若干次后
        // 停下来等用户显式重试，而不是无限空转。
        self.ensure_table_columns(
            "coverage_ledger",
            &[
                ("attempts", "INTEGER NOT NULL DEFAULT 0"),
                ("last_attempt_at", "TEXT"),
                // 失败原因的稳定码。没有它，界面就只能显示后端那句中文原文——
                // 英文用户在补拉账本里看到的就是一行中文。
                ("error_code", "TEXT"),
            ],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 16;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(16, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 睡眠阶段的原始 mode 值。
        //
        // 认不出来的 mode 以前被归成 `awake`，现在归成 `unknown`——但只知道
        // 「有一段认不出来」推不动任何事。留下云端给的那个数字，下一次才有
        // 得查。旧行 `NULL`：它们是在这一列存在之前写进去的，谎称一个值和
        // 当初谎称 `awake` 是同一个错误。
        self.ensure_table_columns("sleep_stages", &[("raw_mode", "INTEGER")])?;
        self.conn.execute_batch("PRAGMA user_version = 17;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(17, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 清掉被当成设备记下来的固件版本号。
        //
        // 有用户报告侧边栏里多出三个点不动也删不掉的「未识别数据源」，标签是
        // `0.91.20.5`、`0.91.17.5` 这样的字符串。那不是设备，是固件版本：
        // Zepp 某些报文在 `deviceId` / `sn` 位置上放的就是它，而抽取逻辑只认
        // 字段名不看值。写入侧的闸已经加在 `looks_like_firmware_version`，这里
        // 负责把已经落库的那些行删掉——否则它们会一直挂在界面上，而用户没有
        // 任何入口能删。
        //
        // 判据必须和写入侧是同一个：这里直接调 `looks_like_firmware_version`，
        // 而不是用 SQL 再写一遍。SQLite 没有正则，GLOB 写出来的近似式比那个
        // 函数松（`[0-9]*.[0-9]*.[0-9]*` 里的 `*` 会跨过点，把 `1.a.b.2.3` 也
        // 算进去），两套判据一旦不一致，就会出现「写得进来、却被迁移删掉」的
        // 行。所以先取出来，在 Rust 里筛，再按精确 alias 删。
        //
        // 只删 device_identities 里的行。带这些 alias 的数据行不动：那些采样
        // 是真的，只是被挂到了一个不存在的设备名下，删数据会把真实记录一起
        // 删掉。它们会在下一次同步时重新归到正确的设备上。
        let phantom_aliases: Vec<String> = {
            let mut stmt = self.conn.prepare("SELECT alias FROM device_identities")?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            rows.filter_map(std::result::Result::ok)
                .filter(|alias| super::looks_like_firmware_version(alias))
                .collect()
        };
        for alias in &phantom_aliases {
            self.conn
                .execute("DELETE FROM device_identities WHERE alias = ?1", [alias])?;
        }
        self.conn.execute_batch("PRAGMA user_version = 18;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(18, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 云端一直在给、而我们一直没取的运动汇总字段。
        //
        // 审计了一遍原始报文：workouts 流有 198 个字段，我们只读了 26 个；
        // 剔掉恒为 -1/0/"" 的保留槽位之后，仍有 66 个带真实数据的字段被丢掉。
        // 下面这些是其中用户能直接感知的那部分。
        //
        // 爬升为什么要存云端那份：解析器自己从海拔序列按 1 米噪声底也能算一个，
        // 但两者对不上（实测一次健走：云端 59 m，我们 37 m），而用户在 Zepp App
        // 里看到的是云端那个。以云端为准、我们算的做回退。
        self.ensure_table_columns(
            "workouts",
            &[
                ("min_hr", "INTEGER"),
                ("total_steps", "INTEGER"),
                ("moving_seconds", "INTEGER"),
                ("elevation_gain_m", "REAL"),
                ("elevation_loss_m", "REAL"),
                ("max_altitude_m", "REAL"),
                ("min_altitude_m", "REAL"),
                ("training_effect", "REAL"),
                ("anaerobic_training_effect", "REAL"),
                ("rpe", "INTEGER"),
                ("avg_cadence_spm", "REAL"),
                ("max_cadence_spm", "REAL"),
                ("avg_stride_cm", "REAL"),
            ],
        )?;
        // 心率区间分布。
        //
        // 单独一张表而不是往 workouts 里塞一个 JSON 列：这是一组有序的
        // (上限, 秒数)，要按区间聚合和排序。塞进 JSON 就得在 SQL 之外再解一次。
        //
        // 边界值一起存。区间边界来自用户在表上的设定，会随设定变化，所以
        // 「Z2 待了多久」这句话只有连着当时的边界才有意义。
        // v26 removes the redundant index; do not rebuild it on later launches.
        if version < 26 {
            self.conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS workout_hr_zones (
                workout_id TEXT NOT NULL,
                zone_index INTEGER NOT NULL,
                upper_bound_bpm INTEGER NOT NULL,
                seconds INTEGER NOT NULL,
                PRIMARY KEY (workout_id, zone_index)
            );
            CREATE INDEX IF NOT EXISTS idx_workout_hr_zones_workout
                ON workout_hr_zones(workout_id);",
            )?;
        }
        self.conn.execute_batch("PRAGMA user_version = 19;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(19, ?1)",
            [Utc::now().to_rfc3339()],
        )?;

        // v20：云端业务错误码单存一列。
        //
        // `classify_business_code` 把 HTTP 200 + 非成功 code 变成了
        // `CloudRejected`，但那个 code 只进了一句给人看的中文里。而我们
        // 现在需要的恰恰是那个数字：本机那 1075 条留存报文全是
        // `code = 1`，没有任何一个失败码可供观测，所以不能凭空把某个数字
        // 映成「需要重新登录」。它得从遇到这件事的用户那里回来，
        // 而诊断报告只发白名单字段——所以它必须是一个字段，不能是
        // 一句话里的子串。对应反馈库的 `0007_cloud_rejection.sql`。
        self.ensure_table_columns("stream_provenance", &[("last_error_code", "INTEGER")])?;
        self.conn.execute_batch("PRAGMA user_version = 20;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(20, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v21：手表自己记的圈。
        //
        // 和 `workout_splits` 是**两回事**，所以单独一张表而不是加一个
        // 类型列：splits 是我们本地按每公里切出来的，圈是手表在运动当时
        // 记下来的——按圈键、按距离自动分段，或者按训练课的间歇。
        // 一次 5820 m 的跑步可以同时有 5 段公里分段和 14 个 415 m 的圈；
        // 把它们塞进同一张表，「每公里配速」那张图就会突然变成别的东西。
        //
        // 表从空的开始，下一次归一化重放时填上——原始报文里一直有。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_laps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                workout_id TEXT NOT NULL,
                lap_index INTEGER NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                distance_m REAL NOT NULL,
                duration_seconds INTEGER NOT NULL,
                avg_hr INTEGER,
                max_hr INTEGER,
                FOREIGN KEY(workout_id) REFERENCES workouts(workout_id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_workout_laps_workout
                ON workout_laps(workout_id, lap_index);
            PRAGMA user_version = 21;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(21, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // Cloud code 7 is trail running (issue #24), not the device-protocol
        // open-water code. Repair stored interpretations even when retention
        // has removed their raw payloads. Overrides, metrics and provenance
        // stay intact; explicitly named swimming records are not affected.
        if version < 22 {
            self.conn.execute_batch(
                "UPDATE workouts SET workout_type = 'trail_running'
                 WHERE zepp_type = 7
                   AND workout_type = 'open_water_swimming'
                   AND workout_type_source = 'numeric_mapped';",
            )?;
        }
        self.conn.execute_batch("PRAGMA user_version = 22;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(22, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // Earlier migrations are intentionally idempotent and still stamp
        // their historical versions on every launch, so the current schema
        // marker is restored only after all of them have run.
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS life_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL, category TEXT NOT NULL,
            start_date TEXT NOT NULL, end_date TEXT,
            notes TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
            CHECK(end_date IS NULL OR end_date >= start_date)
        );
        CREATE INDEX IF NOT EXISTS idx_life_events_dates ON life_events(start_date, end_date);
        PRAGMA user_version = 23;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(23, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 归一化失败的 raw 进隔离表，而不是盖章跳过或连坐回滚整条报文。
        // 逻辑键是 (raw_record_id, revision=当前解析器修订号)：新修订号对不上
        // 旧隔离行，会再试一次。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS raw_quarantine (
                raw_record_id INTEGER PRIMARY KEY,
                stream TEXT NOT NULL,
                source_key TEXT NOT NULL,
                error TEXT NOT NULL,
                revision TEXT NOT NULL,
                quarantined_at TEXT NOT NULL,
                FOREIGN KEY(raw_record_id) REFERENCES raw_records(id) ON DELETE CASCADE
            );
            PRAGMA user_version = 24;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(24, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v25: index child rows for detail reads and foreign-key cascades.
        self.conn.execute_batch(
            "CREATE INDEX IF NOT EXISTS idx_sleep_stages_sleep
                ON sleep_stages(sleep_id, start_time);
             CREATE INDEX IF NOT EXISTS idx_workout_pauses_workout
                ON workout_pauses(workout_id, start_time);
             PRAGMA user_version = 25;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(25, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v26: unique-key prefixes already cover these lookup indexes.
        self.conn.execute_batch(
            "DROP INDEX IF EXISTS idx_metric_samples_metric_timestamp;
             DROP INDEX IF EXISTS idx_daily_metrics_date_metric;
             DROP INDEX IF EXISTS idx_workout_hr_zones_workout;
             CREATE INDEX IF NOT EXISTS idx_daily_metrics_metric_date
                 ON daily_metrics(metric, date);
             PRAGMA user_version = 26;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(26, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v27: 深睡 / 浅睡 / 清醒与 REM 同一套「有没有给」标志。
        //
        // 旧行 DEFAULT 1：以前存进去的 0 继续是「测到了，是 0」，不能事后
        // 改口成「没给」。新写入按 Option::is_some 落标志。
        self.ensure_table_columns(
            "sleep_sessions",
            &[
                ("deep_available", "INTEGER NOT NULL DEFAULT 1"),
                ("light_available", "INTEGER NOT NULL DEFAULT 1"),
                ("awake_available", "INTEGER NOT NULL DEFAULT 1"),
            ],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 27;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(27, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v28: metric_samples were deduped above; give workout_hr_zones the
        // same ON DELETE CASCADE the other workout children already have.
        if version < 28 {
            self.conn.execute_batch(
                "CREATE TABLE workout_hr_zones_v28 (
                    workout_id TEXT NOT NULL,
                    zone_index INTEGER NOT NULL,
                    upper_bound_bpm INTEGER NOT NULL,
                    seconds INTEGER NOT NULL,
                    PRIMARY KEY (workout_id, zone_index),
                    FOREIGN KEY(workout_id) REFERENCES workouts(workout_id) ON DELETE CASCADE
                );
                INSERT INTO workout_hr_zones_v28
                    SELECT workout_id, zone_index, upper_bound_bpm, seconds
                    FROM workout_hr_zones
                    WHERE workout_id IN (SELECT workout_id FROM workouts);
                DROP TABLE workout_hr_zones;
                ALTER TABLE workout_hr_zones_v28 RENAME TO workout_hr_zones;",
            )?;
        }
        self.conn.execute_batch("PRAGMA user_version = 28;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(28, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v29: 跑步明细拉取失败次数。没有上限的话，永久 404 的运动会占满
        // 每一次同步的待拉取队列，把整次同步的截止时间耗光。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_detail_fetch_attempts (
                workout_id TEXT NOT NULL,
                source TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (workout_id, source)
            );
             PRAGMA user_version = 29;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(29, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v30: normalization is an attempt/result, not ownership of a canonical row.
        if version < 30 {
            // Repair retained canonical history even if its raw payload expired.
            self.conn.execute(
                "DELETE FROM daily_metrics WHERE value = 255 AND metric IN (
                    'readiness', 'physical_readiness', 'mental_readiness',
                    'hrv_readiness', 'rhr_readiness', 'skin_temp_readiness',
                    'afib_readiness', 'ahi_readiness')",
                [],
            )?;
        }
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS raw_normalization (
                raw_record_id INTEGER PRIMARY KEY,
                revision TEXT NOT NULL,
                records_written INTEGER NOT NULL,
                FOREIGN KEY(raw_record_id) REFERENCES raw_records(id) ON DELETE CASCADE
             );
             CREATE TRIGGER IF NOT EXISTS invalidate_raw_normalization
             AFTER UPDATE OF payload_hash ON raw_records
             BEGIN
                DELETE FROM raw_normalization WHERE raw_record_id = NEW.id;
                DELETE FROM raw_quarantine WHERE raw_record_id = NEW.id;
             END;
             PRAGMA user_version = 30;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(30, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v31：为官方/旧连接器双源交付预留来源、账号、原始对象和投递回执。
        // 官方数据尚未默认写入这些表；字段先建立契约，fixture 与后续 provider
        // 共用。全部是 ensure_table_columns + CREATE IF NOT EXISTS 的增量 DDL，
        // 按本文件的约定不加 if version 守卫，每次启动幂等重跑。
        // 已知留白（记入 beta1 known-limitations）：uq_metric_sample_key /
        // uq_daily_metric_key 等唯一索引尚未把 provider 纳入键，官方写入
        // 真正落地前需要另加一次索引重建迁移；在那之前双源同键写入会互相
        // 覆盖，所以官方来源现在只能写进本步新建的独立表。
        self.ensure_table_columns(
            "raw_records",
            &[
                ("provider", "TEXT NOT NULL DEFAULT 'legacy'"),
                ("account_id", "TEXT"),
                ("channel", "TEXT NOT NULL DEFAULT 'legacy_pull'"),
                ("received_at", "TEXT"),
                ("parsed_at", "TEXT"),
                ("persisted_at", "TEXT"),
            ],
        )?;
        self.ensure_table_columns(
            "metric_samples",
            &[
                ("provider", "TEXT NOT NULL DEFAULT 'legacy'"),
                ("account_id", "TEXT"),
            ],
        )?;
        self.ensure_table_columns(
            "daily_metrics",
            &[
                ("provider", "TEXT NOT NULL DEFAULT 'legacy'"),
                ("account_id", "TEXT"),
            ],
        )?;
        self.ensure_table_columns(
            "sleep_sessions",
            &[
                ("provider", "TEXT NOT NULL DEFAULT 'legacy'"),
                ("account_id", "TEXT"),
                ("rem_seconds", "INTEGER"),
                ("nap_total_seconds", "INTEGER"),
                ("unmeasurable_seconds", "INTEGER"),
                ("validation", "TEXT"),
            ],
        )?;
        self.ensure_table_columns(
            "workouts",
            &[
                ("provider", "TEXT NOT NULL DEFAULT 'legacy'"),
                ("account_id", "TEXT"),
            ],
        )?;
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS raw_objects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                provider TEXT NOT NULL,
                account_id TEXT,
                object_key TEXT NOT NULL,
                content BLOB NOT NULL,
                sha256 TEXT NOT NULL,
                byte_len INTEGER NOT NULL,
                received_at TEXT NOT NULL,
                parsed_at TEXT,
                UNIQUE(provider, account_id, object_key, sha256)
            );
            CREATE TABLE IF NOT EXISTS delivery_receipts (
                event_key TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                account_id TEXT,
                channel TEXT NOT NULL,
                received_at TEXT NOT NULL,
                persisted_at TEXT,
                cursor TEXT,
                status TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS official_activity_pings (
                summary_id TEXT PRIMARY KEY,
                account_id TEXT,
                received_at TEXT NOT NULL,
                status TEXT NOT NULL,
                payload_hash TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS backfill_requests (
                request_key TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                account_id TEXT,
                stream TEXT NOT NULL,
                chunk_start TEXT NOT NULL,
                chunk_end TEXT NOT NULL,
                requested_at TEXT,
                status TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                error_code TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_raw_objects_provider_received
                ON raw_objects(provider, received_at);
            CREATE INDEX IF NOT EXISTS idx_delivery_receipts_status
                ON delivery_receipts(status, received_at);
            PRAGMA user_version = 31;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(31, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v32：AI 分析任务与模板（BETA1 A7-P1）。
        //
        // `payload` 存完整的 AiTask / AiTaskTemplate JSON（schema_version=1）；
        // 其余列是列表排序、授权筛选（mcp_shared）和预览用的索引列，让
        // `ai_task_list` 与 MCP 授权路径不必逐行解析 JSON。
        // 内置模板由 `BUILTIN_TEMPLATE_SEEDS` 种入：行内中文只是兜底文案，
        // 界面按 payload 里的 `name_code` / `prompt_code` 取本地化文本。
        // 全部是 CREATE IF NOT EXISTS + INSERT OR IGNORE，无 if 守卫，
        // 每次启动幂等重跑；被删的内置行会自愈回来。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS ai_tasks (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT '',
                template_id TEXT,
                payload TEXT NOT NULL,
                workout_count INTEGER NOT NULL DEFAULT 0,
                mcp_shared INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS ai_task_templates (
                id TEXT PRIMARY KEY,
                builtin INTEGER NOT NULL DEFAULT 0,
                name TEXT NOT NULL DEFAULT '',
                payload TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            PRAGMA user_version = 32;",
        )?;
        for seed in crate::ai_tasks::BUILTIN_TEMPLATE_SEEDS.iter() {
            self.conn.execute(
                "INSERT OR IGNORE INTO ai_task_templates
                    (id, builtin, name, payload, created_at, updated_at)
                 VALUES (?1, 1, ?2, ?3, ?4, ?4)",
                params![
                    seed.id,
                    seed.name,
                    seed.payload,
                    crate::ai_tasks::BUILTIN_SEED_TIMESTAMP
                ],
            )?;
        }
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(32, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v33：补上「查询写法能走索引、索引却不存在」的两条边。
        //
        // workouts 的本地日范围筛选在配上 `start_time >= ? AND < ?` 宽限界
        // 之后落在 start_time 上（列表 `ORDER BY start_time` 同样受益）；
        // 以前没有索引，每一次范围查询和排序都是全表扫。ai_tasks 的
        // `WHERE mcp_shared = 1` 是 MCP 授权路径每次请求都要跑的过滤。
        // 两条都是 CREATE IF NOT EXISTS，幂等重跑，不动任何已发布 DDL。
        self.conn.execute_batch(
            "CREATE INDEX IF NOT EXISTS idx_workouts_start
                 ON workouts(start_time);
             CREATE INDEX IF NOT EXISTS idx_ai_tasks_mcp
                 ON ai_tasks(mcp_shared);
             PRAGMA user_version = 33;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(33, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v34：官方睡眠接入（第九轮批次 ③）。
        //
        // 同一晚两边都有时两份都存（官方 `sleep_id` 是 `official:<开始秒>`，不撞键），
        // 界面、导出、周报读这个视图：和某一晚官方会话有重叠的旧通道会话不显示——
        // 官方有 REM 真值和小睡，以它为准。只是加一个视图，不动任何已发布的表和索引；
        // 2.x（v30）不读它，照旧读 sleep_sessions。
        self.conn.execute_batch(
            "CREATE VIEW IF NOT EXISTS sleep_sessions_shown AS
                SELECT s.* FROM sleep_sessions s
                WHERE s.provider = 'official'
                   OR NOT EXISTS (
                       SELECT 1 FROM sleep_sessions o
                       WHERE o.provider = 'official'
                         AND o.start_time < s.end_time AND o.end_time > s.start_time);
             CREATE INDEX IF NOT EXISTS idx_sleep_sessions_provider_start
                 ON sleep_sessions(provider, start_time);
             PRAGMA user_version = 34;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(34, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v35：训练计划写入（官方 `POST /users/-/workouts`）。
        //
        // 官方没有读取接口，「手表上现在有什么」只能靠这里的发布账本：
        // - `training_plan_drafts`：人、粘贴的 AI 回复、MCP 写进来的计划原文；
        // - `training_plan_workouts`：发布后生效的逐条训练。行只增不改，`id` 就是
        //   V2 的 `workoutId`；换计划只是翻 `active`，所以账本里的旧推送永远能还原；
        // - `training_plan_publishes`：每一次推送的整窗快照、发出去的报文和结果。
        //   **先写这一行再发请求**，发完再补结果。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS training_plan_drafts (
                id TEXT PRIMARY KEY,
                origin TEXT NOT NULL,
                document TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS training_plan_workouts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                draft_id TEXT NOT NULL,
                workout_date TEXT NOT NULL,
                workout TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_training_plan_workouts_active
                 ON training_plan_workouts(active, workout_date);
             CREATE TABLE IF NOT EXISTS training_plan_publishes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL,
                draft_id TEXT,
                window_start TEXT NOT NULL,
                window_ids TEXT NOT NULL DEFAULT '[]',
                body TEXT NOT NULL,
                activated TEXT NOT NULL DEFAULT '[]',
                deactivated TEXT NOT NULL DEFAULT '[]',
                state TEXT NOT NULL,
                http_status INTEGER,
                error_code TEXT,
                undone INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                finished_at TEXT
             );
             PRAGMA user_version = 35;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(35, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // 全新建的库（进来时 user_version = 0）默认开长期归档：记录属于用户，默认不自动清理
        // （首次建库推荐长期保留）。已有的库不动——它们没写过这个键时
        // 一直是「只留最近 N 天」，改默认值等于替用户改了设置；2.x 共用的真实库也就不受影响。
        if version == 0 {
            self.conn.execute(
                "INSERT OR IGNORE INTO app_meta(key, value, updated_at) VALUES(?1, '1', ?2)",
                params![super::ARCHIVE_ENABLED_KEY, Utc::now().to_rfc3339()],
            )?;
        }
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS ai_exchanges (
                id TEXT PRIMARY KEY, task_id TEXT NOT NULL, provider TEXT NOT NULL,
                question TEXT NOT NULL, days_before INTEGER NOT NULL, categories TEXT NOT NULL,
                workout_ids TEXT NOT NULL DEFAULT '[]', personal_note TEXT NOT NULL DEFAULT '',
                sent_at TEXT NOT NULL, md_path TEXT NOT NULL, plan_draft_id TEXT,
                received_at TEXT, publish_id INTEGER
             );
             CREATE INDEX IF NOT EXISTS idx_ai_exchanges_sent ON ai_exchanges(sent_at);
             PRAGMA user_version = 36;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(36,?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v37：训练计划多窗口推送（2026-10 精修批次 1）。
        //
        // 一次发布要把计划覆盖到的每个 7 天窗口都推一遍，每个窗口一行：
        // - `batch_id`：同一批共用批里第一行的 `id`；更早的行是 NULL（一行就是一批）。
        // - `role`：`window` 正常整窗 / `clear` 当前窗口发空数组 / `placeholder` 未来窗口
        //   的占位清空。占位行要单独认出来：它在窗口前一天留了一条占位训练。
        // 只加列，不改已发布的 DDL；旧行读出来 batch_id 为 NULL、role 为 'window'。
        self.ensure_table_columns(
            "training_plan_publishes",
            &[
                ("batch_id", "INTEGER"),
                ("role", "TEXT NOT NULL DEFAULT 'window'"),
            ],
        )?;
        self.conn.execute_batch(
            "CREATE INDEX IF NOT EXISTS idx_training_plan_publishes_batch
                 ON training_plan_publishes(batch_id);
             PRAGMA user_version = 37;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(37,?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v38：已保存的任务能置顶（2026-10 精修批次 5.3）。只加一列，旧行默认不置顶；
        // 「30 天没动过收进更早」按 updated_at 现算，不落库。
        self.ensure_table_columns("ai_tasks", &[("pinned", "INTEGER NOT NULL DEFAULT 0")])?;
        self.conn.execute_batch("PRAGMA user_version = 38;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(38,?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v39（3.0.4）：
        // - `workout_samples.distance_m`：手表自己的累计距离（#139，FIT 的
        //   `record.distance`）。只加列，旧行为空，推修订号后的重放补上。
        // - `workout_fit_overrides`：用户拿修正过的 .fit 顶替一条运动（#140）。
        //   和运动类型纠正一样是第 3 层「用户的本地纠正」：只在本机，不回传云端，
        //   重放不动它。**故意不挂外键到 workouts**：摘要报文重放会删了再插
        //   运动行，挂了 CASCADE 修正会跟着没。`original_*` 是最近一次云端给的
        //   值，撤销修正时原样放回。
        self.ensure_table_columns("workout_samples", &[("distance_m", "REAL")])?;
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_fit_overrides (
                workout_id TEXT PRIMARY KEY,
                file_name TEXT,
                sha256 TEXT NOT NULL,
                byte_len INTEGER NOT NULL,
                fit BLOB NOT NULL,
                imported_at TEXT NOT NULL,
                fit_start_time TEXT NOT NULL,
                fit_end_time TEXT NOT NULL,
                fit_distance_m REAL,
                fit_moving_seconds INTEGER,
                fit_avg_hr INTEGER,
                fit_max_hr INTEGER,
                original_end_time TEXT,
                original_distance_m REAL,
                original_moving_seconds INTEGER,
                original_avg_hr INTEGER,
                original_max_hr INTEGER
             );
             PRAGMA user_version = 39;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(39,?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v40（3.0.6，#143）：
        // - `raw_quarantine.empty_response`：云端明确回了空集合（这段时间没有）。数据健康
        //   把它和「看不懂」分开报——以前心率接口逐日回空，几千条全算成「隔离」，像是出了错。
        //   旧行默认 0，推修订号后的重放按报文重新判。
        // - `workouts.gear_id`：Zepp 摘要里的 `gearId`（用户给这次运动选的鞋）。只有编号，
        //   云端不给鞋名，不编。旧行为空，重放补上。
        self.ensure_table_columns(
            "raw_quarantine",
            &[("empty_response", "INTEGER NOT NULL DEFAULT 0")],
        )?;
        self.ensure_table_columns("workouts", &[("gear_id", "TEXT")])?;
        self.conn.execute_batch("PRAGMA user_version = 40;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(40,?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v41（3.0.6）：不改结构，只修一次覆盖账本。3.0 之前的保留期清理删了数据却没改账本，
        // 那些月份一直标着「已写入」，补拉永远跳过（见 `reopen_chunks_without_raw`）。
        // 修复守在 `version < 41` 里：一次性的，不该每次启动都扫一遍。版本号不能放进去——
        // 上面那几行 `user_version = 40` 每次启动都会重写，这里必须每次都写回 41。
        if version < 41 {
            let reopened = self.reopen_chunks_without_raw()?;
            if reopened > 0 {
                tracing::info!("覆盖账本：{reopened} 个月标着已写入但本地没有数据，已改回待补拉");
            }
        }
        self.conn.execute_batch("PRAGMA user_version = 41;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(41,?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v42（批次 7：让理解留在本地）。
        //
        // `workout_feedback`：跑后打分，用户对一次运动「感觉怎么样」。
        // 和运动类型纠正一样是用户自己的东西：**不挂外键到 workouts**（重放会删了再插运动行），
        // 保留期清理和重放都不碰它。`plan_workout_id` 指向只增不改的计划行，所以计划以后
        // 改了，这条打分仍然对得上当时推到手表的那一份。`state`：`rated` 打了分 / `dismissed`
        // 没打就关掉了（同一条不再问）。评分 1–5 = 太轻松 → 太难。`adjustment`：因为这次打分
        // 对计划做了什么（目前只有 `lighter_10`：下次同类减 10%，起草后由用户确认再发）。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_feedback (
                workout_id TEXT PRIMARY KEY,
                plan_workout_id INTEGER,
                state TEXT NOT NULL CHECK(state IN ('rated', 'dismissed')),
                rating INTEGER CHECK(rating BETWEEN 1 AND 5),
                tags TEXT NOT NULL DEFAULT '[]',
                note TEXT,
                adjustment TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                CHECK(state = 'dismissed' OR rating IS NOT NULL)
             );
             CREATE INDEX IF NOT EXISTS idx_workout_feedback_plan
                 ON workout_feedback(plan_workout_id);
             -- AI 记忆收件箱：AI 只能提议（proposed），用户确认才算数（accepted）。
             -- 拒绝的留着（rejected）：同一句话不会被反复提议。来源 user / mcp，
             -- source_name 是 MCP 客户端自报的名字（Claude Desktop、Cursor……），只用来显示。
             CREATE TABLE IF NOT EXISTS coach_notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                text TEXT NOT NULL,
                state TEXT NOT NULL CHECK(state IN ('proposed', 'accepted', 'rejected')),
                source TEXT NOT NULL CHECK(source IN ('user', 'mcp')),
                source_name TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                decided_at TEXT
             );
             CREATE INDEX IF NOT EXISTS idx_coach_notes_state ON coach_notes(state, id);
             -- 主观层（批次 7）：跑鞋、每次运动的感受、伤病、比赛。全是用户自己写的，
             -- 和打分一样不挂外键到 workouts，重放、保留期清理都不碰。
             -- 跑鞋：`sport` 是鞋的用途（running / trail / walking / hiking）；`zepp_gear_id`
             -- 把 Zepp 摘要里的 gearId 认到这双鞋（云端只给编号不给名字）；`start_km` 是登记前
             -- 已经跑过的里程；`retire_km` 是提醒退役的里程（默认 700，常见 600–800）。
             CREATE TABLE IF NOT EXISTS shoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                sport TEXT NOT NULL,
                is_default INTEGER NOT NULL DEFAULT 0,
                zepp_gear_id TEXT,
                start_km REAL NOT NULL DEFAULT 0,
                retire_km REAL NOT NULL DEFAULT 700,
                started_on TEXT NOT NULL,
                retired_on TEXT,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
             );
             -- 一次运动的感受：自己的 RPE（1–10，手表记的在 workouts.rpe，不覆盖它）、
             -- 酸痛部位（人形图上的部位编号，JSON 数组）、穿哪双鞋。`shoe_mode`：
             -- auto 按 Zepp 编号 / 默认鞋认，none 明说没穿登记过的鞋，chosen 指定 `shoe_id`。
             CREATE TABLE IF NOT EXISTS workout_annotations (
                workout_id TEXT PRIMARY KEY,
                rpe INTEGER CHECK(rpe BETWEEN 1 AND 10),
                soreness TEXT NOT NULL DEFAULT '[]',
                shoe_mode TEXT NOT NULL DEFAULT 'auto' CHECK(shoe_mode IN ('auto', 'none', 'chosen')),
                shoe_id INTEGER,
                updated_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS injuries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                body_part TEXT,
                severity INTEGER CHECK(severity BETWEEN 1 AND 3),
                start_date TEXT NOT NULL,
                end_date TEXT,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                CHECK(end_date IS NULL OR end_date >= start_date)
             );
             -- 比赛：报了名的、跑完的。`result_seconds` 是用户填的成绩（官方成绩优先于手表），
             -- `workout_id` 是认到的那次运动。
             CREATE TABLE IF NOT EXISTS races (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                race_date TEXT NOT NULL,
                sport TEXT NOT NULL,
                distance_m REAL,
                goal_seconds INTEGER,
                priority TEXT NOT NULL DEFAULT 'a' CHECK(priority IN ('a', 'b', 'c')),
                result_seconds INTEGER,
                workout_id TEXT,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_races_date ON races(race_date);
             PRAGMA user_version = 42;",
        )?;
        // 纪元：给一段日子起名（「备战首马」「伤后恢复」），图表铺一层底色。就是生活事件多一个标记。
        self.ensure_table_columns("life_events", &[("epoch", "INTEGER NOT NULL DEFAULT 0")])?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(42,?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_local_state (
                workout_id TEXT PRIMARY KEY,
                type_override TEXT,
                hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0, 1))
             );
             INSERT OR IGNORE INTO workout_local_state(workout_id, type_override)
                SELECT workout_id, workout_type_override FROM workouts WHERE workout_type_override IS NOT NULL;
             CREATE TABLE IF NOT EXISTS workout_edit_history (
                id TEXT PRIMARY KEY, before_json TEXT NOT NULL, after_json TEXT NOT NULL,
                created_at TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0
             );
             CREATE VIEW IF NOT EXISTS workouts_visible AS SELECT * FROM workouts w
                WHERE NOT EXISTS (SELECT 1 FROM workout_local_state s WHERE s.workout_id = w.workout_id AND s.hidden = 1);
             CREATE VIEW IF NOT EXISTS workouts_hidden AS SELECT * FROM workouts w
                WHERE EXISTS (SELECT 1 FROM workout_local_state s WHERE s.workout_id = w.workout_id AND s.hidden = 1);
             CREATE TRIGGER IF NOT EXISTS restore_local_workout_type AFTER INSERT ON workouts
                WHEN EXISTS (SELECT 1 FROM workout_local_state s WHERE s.workout_id = NEW.workout_id)
                BEGIN UPDATE workouts SET workout_type_override = (SELECT type_override FROM workout_local_state WHERE workout_id = NEW.workout_id)
                      WHERE workout_id = NEW.workout_id; END;
             CREATE TABLE IF NOT EXISTS workout_detail_requests (
                workout_id TEXT PRIMARY KEY, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
                requested_at TEXT, retry_after TEXT, error_code TEXT
             );
             PRAGMA user_version = 43;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(43, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v44（批次 7：信匣里的数据来信）。每周数据来信和时间胶囊都是写下那一刻的快照：
        // 以后重解析、补拉改了派生数据，旧信也不跟着变——信就是当时寄出的样子。
        // `period_key` 只给每周来信用（`weekly:<那周最后一天>`），同一周只寄一封。
        // 胶囊的 `note` 是用户写给将来的话，`open_on`（本地日）之前界面拿不到原文。
        // 和打分、跑鞋一样是用户自己的东西，重放、保留期清理都不碰。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS data_letters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL CHECK(kind IN ('weekly', 'capsule')),
                period_key TEXT UNIQUE,
                written_at TEXT NOT NULL,
                open_on TEXT,
                opened_at TEXT,
                note TEXT NOT NULL DEFAULT '',
                body TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_data_letters_kind ON data_letters(kind, id);
             PRAGMA user_version = 44;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(44, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v45（批次 7：Prompt 库）。任务提示词每次被改掉前的那一句。不挂外键到 ai_tasks：
        // 撤销删除是把任务原样存回去，历史要跟着回来。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS ai_prompt_versions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT NOT NULL,
                prompt TEXT NOT NULL,
                replaced_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_ai_prompt_versions_task ON ai_prompt_versions(task_id, id);
             PRAGMA user_version = 45;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(45, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v46（批次 7：多源导入）。GPX / FIT / Strava 整包 / Apple 健康导入的运动照常写进
        // workouts（raw_record_id 为空，重放不碰），这里记它们来自哪一批、哪种来源，
        // 整批撤销按 batch_id 删。撤销过的批次留一行（undone_at），运动已删。
        // 导入的运动是用户自己带进来的，保留期清理不删。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS import_batches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source TEXT NOT NULL CHECK(source IN ('gpx', 'fit', 'strava', 'apple_health')),
                file_name TEXT,
                imported_at TEXT NOT NULL,
                added INTEGER NOT NULL,
                duplicates INTEGER NOT NULL,
                unreadable INTEGER NOT NULL,
                undone_at TEXT
             );
             CREATE TABLE IF NOT EXISTS workout_imports (
                workout_id TEXT PRIMARY KEY,
                batch_id INTEGER NOT NULL,
                source TEXT NOT NULL,
                name TEXT
             );
             CREATE INDEX IF NOT EXISTS idx_workout_imports_batch ON workout_imports(batch_id);
             PRAGMA user_version = 46;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(46, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v47（3.1.1：隐藏设备）。用户在设备列表里藏起来的设备，按设备 key（device_id 或
        // 序列号，大小写不敏感，和 device_model_overrides 同一套）记一行。只藏列表：
        // 样本、图表、导出都不看这张表。没有外键，设备从账号里消失了这行也留着无害。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS device_local_state (
                device_key TEXT PRIMARY KEY,
                hidden INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
             );
             PRAGMA user_version = 47;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(47, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v48（3.1.2：小睡阶段）。官方睡眠的 `napStage` 是带阶段的片段（浅 / 深 / REM / 清醒），
        // 和夜间同一套码。单独一张表而不是塞进 sleep_stages：那张表是「这一晚」的阶段条，
        // 混进下午的片段会把整晚的时间轴拉到第二天下午。随所属的睡眠会话级联删除。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sleep_nap_stages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sleep_id TEXT NOT NULL,
                stage TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                raw_mode INTEGER,
                FOREIGN KEY(sleep_id) REFERENCES sleep_sessions(sleep_id) ON DELETE CASCADE
             );
             CREATE INDEX IF NOT EXISTS idx_sleep_nap_stages_sleep
                ON sleep_nap_stages(sleep_id, start_time);
             PRAGMA user_version = 48;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(48, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v49（3.1.2：本地 AI 的改动账本）。MCP 写工具（伤病、生活事件、比赛、跑鞋、运动标注、
        // 改类型、教练档案）每写一次记一行：改之前和改之后的快照，桌面端据此逐条撤销。
        // 同步和导出不进这张表——它们是动作，不改记录。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS mcp_writes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tool TEXT NOT NULL,
                kind TEXT NOT NULL,
                target_id TEXT NOT NULL,
                label TEXT NOT NULL DEFAULT '',
                before_json TEXT,
                after_json TEXT NOT NULL,
                source_name TEXT,
                created_at TEXT NOT NULL,
                undone_at TEXT
             );
             CREATE INDEX IF NOT EXISTS idx_mcp_writes_target ON mcp_writes(kind, target_id);
             PRAGMA user_version = 49;",
        )?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(49, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v50（Beta 实验室：unstrap 备份导入）。import_batches.source 的 CHECK 加上 'unstrap'。
        // SQLite 改不了 CHECK，只能照原样重建再搬数据；workout_imports.source 没有约束，不动。
        if version < 50 {
            self.conn.execute_batch(
                "CREATE TABLE import_batches_v50 (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    source TEXT NOT NULL CHECK(source IN ('gpx', 'fit', 'strava', 'apple_health', 'unstrap')),
                    file_name TEXT,
                    imported_at TEXT NOT NULL,
                    added INTEGER NOT NULL,
                    duplicates INTEGER NOT NULL,
                    unreadable INTEGER NOT NULL,
                    undone_at TEXT
                 );
                 INSERT INTO import_batches_v50(id, source, file_name, imported_at, added, duplicates, unreadable, undone_at)
                    SELECT id, source, file_name, imported_at, added, duplicates, unreadable, undone_at FROM import_batches;
                 DROP TABLE import_batches;
                 ALTER TABLE import_batches_v50 RENAME TO import_batches;",
            )?;
        }
        self.conn.execute_batch("PRAGMA user_version = 50;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(50, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v51（Beta 实验室：unstrap 健康样本导入）。导入的样本 / 日值 / 睡眠记着自己是哪一批，
        // 整批撤销按它删，保留期清理和「最新数据」都跳过它；批次另记补进来几条健康数据。
        // 按列是否存在来加（不按版本号）：v50 重建 import_batches 时会丢掉这一列，降版本重跑也要补回来。
        {
            for table in ["metric_samples", "daily_metrics", "sleep_sessions"] {
                self.ensure_table_columns(table, &[("import_batch_id", "INTEGER")])?;
            }
            self.ensure_table_columns(
                "import_batches",
                &[("health_added", "INTEGER NOT NULL DEFAULT 0")],
            )?;
            self.conn.execute_batch(
                "CREATE INDEX IF NOT EXISTS idx_metric_samples_import
                    ON metric_samples(import_batch_id) WHERE import_batch_id IS NOT NULL;
                 CREATE INDEX IF NOT EXISTS idx_daily_metrics_import
                    ON daily_metrics(import_batch_id) WHERE import_batch_id IS NOT NULL;
                 CREATE INDEX IF NOT EXISTS idx_sleep_sessions_import
                    ON sleep_sessions(import_batch_id) WHERE import_batch_id IS NOT NULL;",
            )?;
        }
        self.conn.execute_batch("PRAGMA user_version = 51;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(51, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v52（#163：力量训练逐组明细与汇总兜底）。detail 的 62 列 lap 解进 workout_strength_sets，
        // 汇总流的组数、总次数、组间总休息与动作列表落 workouts 列，配合修订号重放让老库自动补齐。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_strength_sets (
                workout_id TEXT NOT NULL,
                set_index INTEGER NOT NULL,
                action_code INTEGER NOT NULL,
                exercise_key TEXT,
                muscle_group TEXT,
                reps INTEGER NOT NULL,
                weight_value REAL,
                weight_unit TEXT NOT NULL CHECK(weight_unit IN ('kg', 'lb')),
                weight_kg REAL,
                duration_ms INTEGER,
                avg_hr INTEGER,
                calories_kcal REAL,
                PRIMARY KEY (workout_id, set_index),
                FOREIGN KEY(workout_id) REFERENCES workouts(workout_id) ON DELETE CASCADE
             );",
        )?;
        self.ensure_table_columns(
            "workouts",
            &[
                ("strength_total_sets", "INTEGER"),
                ("strength_total_reps", "INTEGER"),
                ("strength_rest_seconds", "INTEGER"),
                ("strength_groups_json", "TEXT"),
            ],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 52;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(52, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.ensure_table_columns("workout_fit_overrides", &[("original_series_json", "TEXT")])?;
        self.ensure_table_columns(
            "route_points",
            &[("segment_start", "INTEGER NOT NULL DEFAULT 0")],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 53;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(53, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v54：骑行踏频（转/分），云端汇总的 avg_cadence / max_cadence。和步频分两列存，
        // 单位不同不能混。配合修订号重放，老骑行记录自动补齐。
        self.ensure_table_columns(
            "workouts",
            &[("avg_cadence_rpm", "REAL"), ("max_cadence_rpm", "REAL")],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 54;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(54, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v55：睡前日志与睡醒心情（Zepp App 的 manualData，type=sleep）。一行一个醒来那天的本地日期。
        // `behaviors` 是 Zepp 的 sb 码（JSON 字符串数组，"1"–"18"），`mood` 是 sf 码（"1"–"5"）。
        // 用户自己的东西：不挂外键到 sleep_sessions，重放、保留期清理都不碰。
        // `pending_upload` / `cloud_synced_at`：原先给写回 Zepp 用，现在只拉不写，两列不再读写（DDL 不改）。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sleep_journal (
                date TEXT PRIMARY KEY,
                behaviors TEXT NOT NULL DEFAULT '[]',
                mood TEXT CHECK(mood IS NULL OR mood IN ('1', '2', '3', '4', '5')),
                source TEXT NOT NULL CHECK(source IN ('zepp', 'local')),
                pending_upload INTEGER NOT NULL DEFAULT 0,
                cloud_synced_at TEXT,
                updated_at TEXT NOT NULL
             );",
        )?;
        self.conn.execute_batch("PRAGMA user_version = 55;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(55, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v56（第一封来信）。data_letters.kind 的 CHECK 加上 'first'：SQLite 改不了 CHECK，照原样重建再搬数据，
        // id 和自增序号都不变。按表的定义判断要不要重建（不按版本号），降版本重跑也不会重复。
        let letters_sql: String = self.conn.query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'data_letters'",
            [],
            |row| row.get(0),
        )?;
        if !letters_sql.contains("'first'") {
            self.conn.execute_batch(
                "CREATE TABLE data_letters_v56 (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL CHECK(kind IN ('weekly', 'capsule', 'first')),
                    period_key TEXT UNIQUE,
                    written_at TEXT NOT NULL,
                    open_on TEXT,
                    opened_at TEXT,
                    note TEXT NOT NULL DEFAULT '',
                    body TEXT NOT NULL
                 );
                 INSERT INTO data_letters_v56(id, kind, period_key, written_at, open_on, opened_at, note, body)
                    SELECT id, kind, period_key, written_at, open_on, opened_at, note, body FROM data_letters;
                 DELETE FROM sqlite_sequence WHERE name = 'data_letters_v56';
                 INSERT INTO sqlite_sequence(name, seq)
                    SELECT 'data_letters_v56', seq FROM sqlite_sequence WHERE name = 'data_letters';
                 DROP TABLE data_letters;
                 ALTER TABLE data_letters_v56 RENAME TO data_letters;
                 CREATE INDEX IF NOT EXISTS idx_data_letters_kind ON data_letters(kind, id);",
            )?;
        }
        // 第一封来信只寄给新库。升级上来的库只要同步过（有过成功同步的时间、或存着云端报文）、
        // 或者信匣里已经有信，就记一笔「跳过」；从没同步过的旧库不算，之后第一次同步照样收到。
        if (1..56).contains(&version) && self.library_was_in_use()? {
            self.set_app_meta(FIRST_LETTER_META_KEY, FIRST_LETTER_SKIPPED)?;
        }
        self.conn.execute_batch("PRAGMA user_version = 56;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(56, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v57：泳池一趟的泳姿、划水、SWOLF、池边休息（`decoder::PoolLength` 的 JSON）。
        // 普通的圈、导入的圈是 NULL。已有的库靠重放原始报文补上。
        self.ensure_table_columns("workout_laps", &[("pool_json", "pool_json TEXT")])?;
        self.conn.execute_batch("PRAGMA user_version = 57;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(57, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v58（力量进步）：动作的本地名、归并和肌群修正，一行一个 Zepp 原始动作编号。
        // 只改「怎么看」，`workout_strength_sets` 里的编号一个字不动；重放、保留期清理都不碰。
        // `merge_into` 只走一层：写入时保证目标自己没有再并到别处。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS strength_action_local (
                action_code INTEGER PRIMARY KEY CHECK(action_code > 0),
                alias TEXT,
                merge_into INTEGER CHECK(merge_into IS NULL OR (merge_into > 0 AND merge_into <> action_code)),
                muscle_group TEXT,
                updated_at TEXT NOT NULL
             );",
        )?;
        self.conn.execute_batch("PRAGMA user_version = 58;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(58, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v59：数据清洗（隐藏小睡、裁剪运动）的覆盖表与视图，修正 .fit 的逐组选哪一份。
        // 原有的行不动；视图在 `ensure_overlay_schema` 里按内容比对，变了才重建。
        self.ensure_overlay_schema()?;
        self.conn.execute_batch("PRAGMA user_version = 59;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(59, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v60：运动在 Zepp 里的标题（`sport_title`）和备注（明细的 `memo.summary`），泳池游泳的
        // 整场汇总（`decoder::swim_summary::SwimSummary` 的 JSON）。已有的库靠重放原始报文补上。
        self.ensure_table_columns(
            "workouts",
            &[
                ("sport_title", "TEXT"),
                ("memo_summary", "TEXT"),
                ("swim_summary_json", "TEXT"),
            ],
        )?;
        // `workouts_visible` 按列名逐个列出，加了列要重建才看得见。
        self.ensure_overlay_schema()?;
        self.conn.execute_batch("PRAGMA user_version = 60;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(60, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v61：导入来源加上 'xunji'（训记 Open API）和 'manual'（手动录入的体重 / 体成分）。
        // 和 v50 一样照原样重建 import_batches 再搬数据（连同 v51 补的 health_added）。
        if version < 61 {
            self.conn.execute_batch(
                "CREATE TABLE import_batches_v61 (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    source TEXT NOT NULL CHECK(source IN ('gpx', 'fit', 'strava', 'apple_health', 'unstrap', 'xunji', 'manual')),
                    file_name TEXT,
                    imported_at TEXT NOT NULL,
                    added INTEGER NOT NULL,
                    duplicates INTEGER NOT NULL,
                    unreadable INTEGER NOT NULL,
                    undone_at TEXT,
                    health_added INTEGER NOT NULL DEFAULT 0
                 );
                 INSERT INTO import_batches_v61(id, source, file_name, imported_at, added, duplicates, unreadable, undone_at, health_added)
                    SELECT id, source, file_name, imported_at, added, duplicates, unreadable, undone_at, health_added FROM import_batches;
                 DROP TABLE import_batches;
                 ALTER TABLE import_batches_v61 RENAME TO import_batches;",
            )?;
        }
        // 从训记导入的力量训练，动作是训记自己的中文名，没有 Zepp 动作编号可查，名字只能跟着组存。
        // Zepp 同步来的组这一列一直为空（名字按编号查动作目录）。
        self.ensure_table_columns("workout_strength_sets", &[("exercise_label", "TEXT")])?;
        // 本机删掉的同步样本（错误的称重）：样本从 metric_samples 搬到这里，重放 / 重新同步时同一指标
        // 同一时刻的样本不再写回去（`insert_metric_sample_with_raw`）；恢复就是原样搬回去。
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS metric_sample_hidden (
                metric TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                value REAL NOT NULL,
                unit TEXT NOT NULL,
                source_scope TEXT NOT NULL,
                device_id TEXT,
                raw_record_id INTEGER,
                hidden_at TEXT NOT NULL,
                PRIMARY KEY (metric, timestamp)
             );",
        )?;
        self.conn.execute_batch("PRAGMA user_version = 61;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(61, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v62：允许为训记负编号设置本地名称、肌群和归并。未选动作与解码失败仍不可编辑。
        if version < 62 {
            self.conn.execute_batch(
                "CREATE TABLE strength_action_local_v62 (
                    action_code INTEGER PRIMARY KEY CHECK(action_code NOT IN (0, -1)),
                    alias TEXT,
                    merge_into INTEGER CHECK(merge_into IS NULL OR
                        (merge_into NOT IN (0, -1) AND merge_into <> action_code)),
                    muscle_group TEXT,
                    updated_at TEXT NOT NULL
                 );
                 INSERT INTO strength_action_local_v62
                    SELECT action_code, alias, merge_into, muscle_group, updated_at
                    FROM strength_action_local;
                 DROP TABLE strength_action_local;
                 ALTER TABLE strength_action_local_v62 RENAME TO strength_action_local;",
            )?;
        }
        self.conn.execute_batch("PRAGMA user_version = 62;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(62, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v63：训记的自重组带上「自重」标记（不然没有重量的组只能显示「未记录」）；训记的组还能
        // 补进时间重叠的那条手表运动（保留手表的心率和汇总，组数用训记的），补进去的组单独存一份，
        // 重放、重新同步写完云端的组后再盖上，撤销那一批就放回云端的组。
        self.ensure_table_columns("workout_strength_sets", &[("bodyweight", "INTEGER")])?;
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS workout_strength_overlays (
                workout_id TEXT PRIMARY KEY,
                batch_id INTEGER NOT NULL,
                source TEXT NOT NULL,
                sets_json TEXT NOT NULL,
                original_json TEXT NOT NULL,
                created_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_workout_strength_overlays_batch
                ON workout_strength_overlays(batch_id);",
        )?;
        self.conn.execute_batch("PRAGMA user_version = 63;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(63, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v64：运动历史摘要里的功率、上下坡、训练课程、个人纪录、外接设备
        // （`decoder::workout_cloud_summary::WorkoutCloudSummary` 的 JSON）。已有的库靠重放补上。
        self.ensure_table_columns("workouts", &[("cloud_summary_json", "TEXT")])?;
        // `workouts_visible` 按列名逐个列出，加了列要重建才看得见。
        self.ensure_overlay_schema()?;
        self.conn.execute_batch("PRAGMA user_version = 64;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(64, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v65：训练计划里只存本机的条目（走路、滑雪这类手表收不下的，issue #190）。和能发的
        // 训练同表，换计划、撤销一起翻 `active`；`local = 1` 的行存的是 `LocalWorkout`，
        // 不进发给手表的报文，读能发的训练时一律带 `local = 0`。
        self.ensure_table_columns(
            "training_plan_workouts",
            &[("local", "INTEGER NOT NULL DEFAULT 0")],
        )?;
        self.conn.execute_batch("PRAGMA user_version = 65;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(65, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        // v66：手表给每一圈算好的运动用时、配速、步频、步幅、消耗和间歇课的段落类型
        // （`decoder::LapStats` 的 JSON）。导入的圈是 NULL。已有的库靠重放原始报文补上。
        self.ensure_table_columns("workout_laps", &[("stats_json", "TEXT")])?;
        self.conn.execute_batch("PRAGMA user_version = 66;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(66, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.migrate_v67_food()?;
        self.conn.execute_batch("PRAGMA user_version = 67;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(67, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.migrate_v68_daily()?;
        self.conn.execute_batch("PRAGMA user_version = 68;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(68, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.migrate_v69_strength()?;
        self.conn.execute_batch("PRAGMA user_version = 69;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(69, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.migrate_v70_body_age()?;
        self.conn.execute_batch("PRAGMA user_version = 70;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(70, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.migrate_v71_sleep_versions()?;
        self.conn.execute_batch("PRAGMA user_version = 71;")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES(71, ?1)",
            [Utc::now().to_rfc3339()],
        )?;
        self.ensure_cloud_sync_metadata()?;
        Ok(())
    }
}
