//! 应用元数据与用户偏好（从 storage/mod.rs 按领域拆出，逻辑不变）。

use super::*;

/// 上一次成功的整窗（≥ `INCREMENTAL_SYNC_DAYS`）同步是什么时候。
const LAST_FULL_WINDOW_SYNC_AT_KEY: &str = "last_full_window_sync_at";
const HEADLESS_OFFICIAL_SYNC_KEY: &str = "headless_official_sync";
/// 上一轮同步因为时间用完而没轮到的流，逗号分隔；下一轮先做它们。
const DEFERRED_SYNC_STREAMS_KEY: &str = "sync_deferred_streams";

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficialSyncAttempt {
    pub finished_at: DateTime<Utc>,
    pub outcome: String,
    pub error_code: Option<String>,
}

/// 新手引导看到第几版，见 [`Database::tour_version`]。
const TOUR_VERSION_KEY: &str = "tour_version";
/// 哪一版的更新来信点过「知道了」，见 [`Database::update_notice_seen`]。
const UPDATE_NOTICE_SEEN_KEY: &str = "update_notice_seen";

impl Database {
    /// 这个库在此之前用过没有：同步成功过、存着云端报文，或信匣里已经有信。
    /// 报文表读坏了也算用过（有内容才会坏），不让它拦住迁移。
    pub(super) fn library_was_in_use(&self) -> Result<bool> {
        if self.get_app_meta(LAST_CLOUD_SYNC_AT_KEY)?.is_some() {
            return Ok(true);
        }
        match self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM data_letters) OR EXISTS(SELECT 1 FROM raw_records)",
            [],
            |row| row.get(0),
        ) {
            Ok(used) => Ok(used),
            Err(error) if is_corrupt_sqlite(&error) => Ok(true),
            Err(error) => Err(error.into()),
        }
    }

    pub(super) fn ensure_cloud_sync_metadata(&self) -> Result<()> {
        if self.get_app_meta(LAST_CLOUD_SYNC_AT_KEY)?.is_some()
            || self.get_app_meta(LAST_CLOUD_SYNC_OUTCOME_KEY)?.is_some()
        {
            return Ok(());
        }
        let latest_fetch =
            self.conn
                .query_row("SELECT MAX(fetched_at) FROM raw_records", [], |row| {
                    row.get::<_, Option<String>>(0)
                });
        match latest_fetch {
            Ok(Some(timestamp)) => {
                self.set_app_meta(LAST_CLOUD_SYNC_AT_KEY, &timestamp)?;
                self.set_app_meta(LAST_CLOUD_SYNC_OUTCOME_KEY, "updated")?;
            }
            Ok(None) => {}
            Err(error) if is_corrupt_sqlite(&error) => {
                // A truncated library can still boot; the next cloud sync
                // rewrites this metadata.
            }
            Err(error) => return Err(error.into()),
        }
        Ok(())
    }

    /// 新手引导看到第几版（0 = 没看过）。界面那份记在 WebView 的 localStorage 里，
    /// WebView 数据被清掉、换了目录时会丢；库还在，就不该把引导再走一遍。
    pub fn tour_version(&self) -> Result<i64> {
        Ok(self
            .get_app_meta(TOUR_VERSION_KEY)?
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(0)
            .max(0))
    }

    /// 只进不退：旧版应用写进来的小版本号不会把新的盖掉。
    pub fn record_tour_version(&self, version: i64) -> Result<i64> {
        let latest = self.tour_version()?.max(version);
        self.set_app_meta(TOUR_VERSION_KEY, &latest.to_string())?;
        Ok(latest)
    }

    /// 哪一版的更新来信已经点过「知道了」。界面那份记在 WebView 的 localStorage 里，
    /// 存储写不进去或被还原时，每次开机都会再弹一遍；库里这份让它认得出来。
    pub fn update_notice_seen(&self) -> Result<Option<String>> {
        Ok(self
            .get_app_meta(UPDATE_NOTICE_SEEN_KEY)?
            .filter(|value| !value.trim().is_empty()))
    }

    /// 记下点过「知道了」的版本；空串不记。
    pub fn record_update_notice_seen(&self, version: &str) -> Result<Option<String>> {
        let version = version.trim();
        if !version.is_empty() {
            self.set_app_meta(UPDATE_NOTICE_SEEN_KEY, version)?;
        }
        self.update_notice_seen()
    }

    pub(crate) fn set_app_meta(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO app_meta(key, value, updated_at)
             VALUES(?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, value, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }

    pub(crate) fn get_app_meta(&self, key: &str) -> Result<Option<String>> {
        self.conn
            .query_row("SELECT value FROM app_meta WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()
            .map_err(Into::into)
    }

    pub fn cloud_sync_metadata(&self) -> Result<(Option<String>, Option<String>)> {
        Ok((
            self.get_app_meta(LAST_CLOUD_SYNC_AT_KEY)?,
            self.get_app_meta(LAST_CLOUD_SYNC_OUTCOME_KEY)?,
        ))
    }

    pub fn headless_official_sync_attempt(&self) -> Result<Option<OfficialSyncAttempt>> {
        self.get_app_meta(HEADLESS_OFFICIAL_SYNC_KEY)?
            .map(|value| serde_json::from_str(&value).map_err(Into::into))
            .transpose()
    }

    /// 调用方持有写锁。只记录结论，不保存令牌、账户编号或响应内容。
    pub fn record_headless_official_sync(&self, attempt: &OfficialSyncAttempt) -> Result<()> {
        if self
            .headless_official_sync_attempt()?
            .is_some_and(|previous| previous.finished_at > attempt.finished_at)
        {
            return Ok(());
        }
        self.set_app_meta(HEADLESS_OFFICIAL_SYNC_KEY, &serde_json::to_string(attempt)?)
    }

    pub fn latest_official_sleep_fetch_at(&self) -> Result<Option<String>> {
        self.conn
            .query_row(
                "SELECT MAX(fetched_at) FROM raw_records WHERE stream = 'sleep' AND provider = ?1",
                [crate::official::fetch::PROVIDER],
                |row| row.get(0),
            )
            .map_err(Into::into)
    }

    pub fn record_cloud_sync(
        &self,
        finished_at: &str,
        outcome: &str,
        records_written: i64,
    ) -> Result<()> {
        // An attempt is not proof that the initial data fetch succeeded.
        // Keep failed/cancelled outcomes visible without consuming first-run sync.
        if matches!(outcome, "updated" | "no_new_data" | "partial")
            && (records_written > 0 || self.get_app_meta(LAST_CLOUD_SYNC_AT_KEY)?.is_some())
        {
            self.set_app_meta(LAST_CLOUD_SYNC_AT_KEY, finished_at)?;
        }
        self.set_app_meta(LAST_CLOUD_SYNC_OUTCOME_KEY, outcome)
    }

    /// 定时同步这一次该不该拉整窗：上一次成功的整窗同步已经超过
    /// [`crate::contract::FULL_WINDOW_REFRESH_HOURS`]，或者从来没有过。
    pub fn full_window_refresh_due(&self, now: DateTime<Utc>) -> Result<bool> {
        let last = self
            .get_app_meta(LAST_FULL_WINDOW_SYNC_AT_KEY)?
            .and_then(|value| DateTime::parse_from_rfc3339(&value).ok());
        Ok(match last {
            Some(at) => {
                now.signed_duration_since(at.with_timezone(&Utc))
                    >= Duration::hours(crate::contract::FULL_WINDOW_REFRESH_HOURS)
            }
            None => true,
        })
    }

    /// 一次覆盖了整窗、且没有任何流失败的同步刚结束。
    pub(crate) fn record_full_window_refresh(&self, at: DateTime<Utc>) -> Result<()> {
        self.set_app_meta(LAST_FULL_WINDOW_SYNC_AT_KEY, &at.to_rfc3339())
    }

    /// 上一轮没轮到的流（见 [`DEFERRED_SYNC_STREAMS_KEY`]）。
    pub(crate) fn deferred_sync_streams(&self) -> Result<Vec<String>> {
        Ok(self
            .get_app_meta(DEFERRED_SYNC_STREAMS_KEY)?
            .map(|value| {
                value
                    .split(',')
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default())
    }

    /// 这一轮结束时记下没轮到的流；全部轮到了就清空。
    pub(crate) fn set_deferred_sync_streams(&self, streams: &[&str]) -> Result<()> {
        self.set_app_meta(DEFERRED_SYNC_STREAMS_KEY, &streams.join(","))
    }

    pub fn user_prefs(&self) -> Result<UserPrefs> {
        Ok(UserPrefs {
            demo_mode: self.is_demo_library()?,
            ai_profile_note: self.ai_profile_note()?,
            retention_days: self
                .read_pref_days(RETENTION_DAYS_KEY, UserPrefs::DEFAULT_RETENTION_DAYS)?,
            history_sync_days: self.read_history_days()?,
            archive_enabled: self.get_app_meta(ARCHIVE_ENABLED_KEY)?.as_deref() == Some("1"),
        })
    }

    pub(super) fn read_history_days(&self) -> Result<i64> {
        match self.get_app_meta(HISTORY_SYNC_DAYS_KEY)? {
            Some(value) => Ok(value
                .parse::<i64>()
                .ok()
                .and_then(|days| UserPrefs::clamp_history_days(days).ok())
                .unwrap_or(UserPrefs::DEFAULT_HISTORY_SYNC_DAYS)),
            None => Ok(UserPrefs::DEFAULT_HISTORY_SYNC_DAYS),
        }
    }

    pub fn set_user_prefs(&self, prefs: &UserPrefs) -> Result<UserPrefs> {
        let retention_days =
            UserPrefs::clamp_days(prefs.retention_days).map_err(ZeppBridgeError::ConfigError)?;
        // 补拉范围和保留期各有各的上限：保留期决定本机留多久，补拉决定往回
        // 取多远。共用一个 365 天上限时，「把三年前的记录拿回来」根本没法表达。
        let history_sync_days = UserPrefs::clamp_history_days(prefs.history_sync_days)
            .map_err(ZeppBridgeError::ConfigError)?;
        self.set_app_meta(RETENTION_DAYS_KEY, &retention_days.to_string())?;
        self.set_app_meta(HISTORY_SYNC_DAYS_KEY, &history_sync_days.to_string())?;
        self.set_app_meta(
            ARCHIVE_ENABLED_KEY,
            if prefs.archive_enabled { "1" } else { "0" },
        )?;
        Ok(UserPrefs {
            demo_mode: self.is_demo_library()?,
            ai_profile_note: self.ai_profile_note()?,
            retention_days,
            history_sync_days,
            archive_enabled: prefs.archive_enabled,
        })
    }

    pub(super) fn read_pref_days(&self, key: &str, default: i64) -> Result<i64> {
        match self.get_app_meta(key)? {
            Some(value) => Ok(value
                .parse::<i64>()
                .ok()
                .and_then(|days| UserPrefs::clamp_days(days).ok())
                .unwrap_or(default)),
            None => Ok(default),
        }
    }
}
