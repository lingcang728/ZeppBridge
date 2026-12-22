//! 原始报文入库与归一化落库（从 storage/mod.rs 按领域拆出，逻辑不变）。

use super::*;

const BAND_SLEEP_ARCHIVED_PREFIX: &str = "band_data:sleep_archived:";
const OFFICIAL_SLEEP_ARCHIVED_PREFIX: &str = "official:sleep:archived:";

pub(super) fn is_archived_sleep_source_key(source_key: &str) -> bool {
    source_key.starts_with(BAND_SLEEP_ARCHIVED_PREFIX)
        || source_key.starts_with(OFFICIAL_SLEEP_ARCHIVED_PREFIX)
}

fn archived_sleep_source_key(source_key: &str, payload_hash: &str) -> String {
    let short_hash = &payload_hash[..payload_hash.len().min(12)];
    if let Some(rest) = source_key.strip_prefix("official:sleep:") {
        let rest = rest.strip_prefix("day:").unwrap_or(rest);
        format!("{OFFICIAL_SLEEP_ARCHIVED_PREFIX}{rest}:{short_hash}")
    } else if let Some(rest) = source_key.strip_prefix("band_data:detail:") {
        format!("{BAND_SLEEP_ARCHIVED_PREFIX}{rest}:{short_hash}")
    } else {
        format!("{BAND_SLEEP_ARCHIVED_PREFIX}{source_key}:{short_hash}")
    }
}

fn spans_overlap(
    left: (DateTime<Utc>, DateTime<Utc>),
    right: (DateTime<Utc>, DateTime<Utc>),
) -> bool {
    left.0 < right.1 && left.1 > right.0
}

/// 这份报文里和一条日指标同一个槽位（同设备、同醒来日）的睡眠；同日几段取最长的。
/// 条目自己没写设备时，睡眠会从摘要里补上序列号，日指标不补，所以缺设备的只比日期。
fn slot_sleep<'a>(metric: &DailyMetric, sessions: &'a [SleepSession]) -> Option<&'a SleepSession> {
    sessions
        .iter()
        .filter(|session| {
            (metric.device_id.is_none() || session.device_id == metric.device_id)
                && session
                    .end_time
                    .with_timezone(&chrono::Local)
                    .date_naive()
                    .to_string()
                    == metric.date
        })
        .max_by_key(|session| session.duration_minutes)
}

/// 序列化好的报文和它的校验和。
///
/// 校验和永远针对**未压缩**的 JSON。压缩是存储细节，不该改变「这份报文是什么」
/// 的身份。
pub(super) struct SerializedPayload {
    pub(super) json: String,
    pub(super) hash: String,
}

impl SerializedPayload {
    pub(super) fn of(record: &RawRecord) -> Result<Self> {
        let json = serde_json::to_string(&record.payload)
            .map_err(|error| ZeppBridgeError::ParseError(error.to_string()))?;
        let mut hasher = Sha256::new();
        hasher.update(json.as_bytes());
        let hash = hex::encode(hasher.finalize());
        Ok(Self { json, hash })
    }
}

impl Database {
    /// Stored identity aliases link a historical workout to its own device.
    /// A user-assigned device model wins over an old identity display name.
    pub(super) fn workout_device_catalog_id(&self, device_id: &str) -> Result<Option<String>> {
        let profile = self.lookup_device_profile(device_id)?;
        let mut keys = vec![device_id];
        if let Some(profile) = profile.as_ref() {
            keys.extend(profile.device_id.as_deref());
            keys.extend(profile.serial.as_deref());
        }
        if let Some(assigned) = self.device_model_override(&keys)? {
            return Ok(Some(assigned.catalog_id));
        }
        Ok(profile.and_then(|profile| {
            crate::device_catalog::match_catalog(&crate::device_catalog::CatalogMatchInput {
                device_names: profile.name.as_deref().into_iter().collect(),
                ..Default::default()
            })
            .map(|matched| matched.entry.catalog_id.clone())
        }))
    }

    pub(super) fn ensure_table_columns(&self, table: &str, columns: &[(&str, &str)]) -> Result<()> {
        let mut stmt = self.conn.prepare(&format!("PRAGMA table_info({table})"))?;
        let existing = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        for (name, definition) in columns {
            if !existing.iter().any(|value| value == name) {
                self.conn.execute(
                    &format!("ALTER TABLE {table} ADD COLUMN {name} {definition}"),
                    [],
                )?;
            }
        }
        Ok(())
    }

    /// 旧通道的静息心率写在睡眠槽位里。同一天已经留着更长的一段睡眠时，短的那段算出来的
    /// 静息心率不作数，免得白天误判把夜里的值顶掉。
    fn resting_hr_from_shorter_sleep(
        &self,
        metric: &DailyMetric,
        sessions: &[SleepSession],
    ) -> Result<bool> {
        let Some(own) = slot_sleep(metric, sessions) else {
            return Ok(false);
        };
        Ok(self.conn.query_row(
            "SELECT EXISTS(
                SELECT 1 FROM sleep_sessions
                WHERE sleep_id LIKE 'band:%'
                  AND COALESCE(device_id, '') = COALESCE(?1, '')
                  AND date(end_time, 'localtime') = ?2
                  AND duration_minutes > ?3)",
            params![own.device_id, metric.date, own.duration_minutes],
            |row| row.get(0),
        )?)
    }

    /// 覆盖同一条睡眠原始报文之前，如果云端的新报文不再包含原来某段「时间完全不重叠」的
    /// 睡眠（例如多设备或白天误判把当天主睡眠槽位顶掉），先把旧报文归档成只保留睡眠的快照，
    /// 再把那些被顶替的睡眠行挂到归档报文名下。
    ///
    /// 时间有重叠的修订（改入睡/醒来时间、续睡延长）不触发归档，不会在正常日子里多写副本。
    pub(super) fn archive_displaced_sleep_raw(
        &self,
        record: &RawRecord,
        serialized: &SerializedPayload,
    ) -> Result<()> {
        if record.stream != "sleep" || is_archived_sleep_source_key(&record.source_key) {
            return Ok(());
        }
        struct StoredRawSnapshot {
            id: i64,
            source_scope: String,
            device_id: Option<String>,
            start_utc: String,
            end_utc: Option<String>,
            payload: String,
            payload_zip: Option<Vec<u8>>,
            payload_hash: String,
            fetched_at: String,
            provider: String,
            account_id: Option<String>,
            channel: String,
            received_at: Option<String>,
            parsed_at: Option<String>,
        }
        let existing: Option<StoredRawSnapshot> = self
            .conn
            .query_row(
                "SELECT id, source_scope, device_id, start_utc, end_utc,
                        payload, payload_zip, payload_hash, fetched_at,
                        provider, account_id, channel, received_at, parsed_at
                 FROM raw_records
                 WHERE stream = 'sleep' AND source_key = ?1",
                [&record.source_key],
                |row| {
                    Ok(StoredRawSnapshot {
                        id: row.get(0)?,
                        source_scope: row.get(1)?,
                        device_id: row.get(2)?,
                        start_utc: row.get(3)?,
                        end_utc: row.get(4)?,
                        payload: row.get(5)?,
                        payload_zip: row.get(6)?,
                        payload_hash: row.get(7)?,
                        fetched_at: row.get(8)?,
                        provider: row.get(9)?,
                        account_id: row.get(10)?,
                        channel: row.get(11)?,
                        received_at: row.get(12)?,
                        parsed_at: row.get(13)?,
                    })
                },
            )
            .optional()?;
        let Some(existing) = existing else {
            return Ok(());
        };
        if existing.payload_hash == serialized.hash {
            return Ok(());
        }
        let owned: Vec<(String, String, String)> = {
            let mut stmt = self.conn.prepare(
                "SELECT sleep_id, start_time, end_time
                 FROM sleep_sessions
                 WHERE raw_record_id = ?1",
            )?;
            let rows = stmt.query_map([existing.id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };
        if owned.is_empty() {
            return Ok(());
        }
        let incoming_spans: Vec<(DateTime<Utc>, DateTime<Utc>)> = if record
            .source_key
            .starts_with(crate::official::fetch::SOURCE_PREFIX)
        {
            Normalizer::normalize_official_sleep(&record.payload)
                .into_iter()
                .map(|night| (night.session.start_time, night.session.end_time))
                .collect()
        } else {
            let zone = self.device_time_zone().ok().flatten();
            Normalizer::normalize_band_data_in_zone(&record.payload, zone.as_deref())
                .map(|band| {
                    band.sleep_sessions
                        .into_iter()
                        .map(|session| (session.start_time, session.end_time))
                        .collect()
                })
                .unwrap_or_default()
        };
        let mut displaced_ids = Vec::new();
        for (sleep_id, start_text, end_text) in owned {
            let Ok(start) = parse_datetime(&start_text, "sleep_sessions.start_time") else {
                continue;
            };
            let Ok(end) = parse_datetime(&end_text, "sleep_sessions.end_time") else {
                continue;
            };
            if !incoming_spans
                .iter()
                .any(|span| spans_overlap((start, end), *span))
            {
                displaced_ids.push(sleep_id);
            }
        }
        if displaced_ids.is_empty() {
            return Ok(());
        }
        let archive_key = archived_sleep_source_key(&record.source_key, &existing.payload_hash);
        self.conn.execute("SAVEPOINT archive_displaced_sleep", [])?;
        let outcome = (|| -> Result<()> {
            self.conn.execute(
                "INSERT OR IGNORE INTO raw_records
                    (stream, source_key, source_scope, device_id, start_utc, end_utc,
                     payload, payload_zip, payload_hash, fetched_at,
                     provider, account_id, channel, received_at, parsed_at)
                 VALUES ('sleep', ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    archive_key,
                    existing.source_scope,
                    existing.device_id,
                    existing.start_utc,
                    existing.end_utc,
                    existing.payload,
                    existing.payload_zip,
                    existing.payload_hash,
                    existing.fetched_at,
                    existing.provider,
                    existing.account_id,
                    existing.channel,
                    existing.received_at,
                    existing.parsed_at,
                ],
            )?;
            let archive_id: i64 = self.conn.query_row(
                "SELECT id FROM raw_records WHERE stream = 'sleep' AND source_key = ?1",
                [&archive_key],
                |row| row.get(0),
            )?;
            self.conn.execute(
                "INSERT OR IGNORE INTO raw_normalization(raw_record_id, revision, records_written)
                 VALUES (?1, ?2, ?3)",
                params![archive_id, NORMALIZER_REVISION, displaced_ids.len() as i64],
            )?;
            for sleep_id in &displaced_ids {
                self.conn.execute(
                    "UPDATE sleep_sessions SET raw_record_id = ?1
                     WHERE sleep_id = ?2 AND raw_record_id = ?3",
                    params![archive_id, sleep_id, existing.id],
                )?;
                // 静息心率和睡眠同在一个槽位里：主睡眠挪走时它也跟着走，否则会随旧报文
                // 一起清掉，当天只剩白天那一小段算出来的值。
                self.conn.execute(
                    "UPDATE daily_metrics SET raw_record_id = ?1
                     WHERE raw_record_id = ?3 AND metric = 'resting_hr'
                       AND date = (SELECT date(end_time, 'localtime')
                                   FROM sleep_sessions WHERE sleep_id = ?2)",
                    params![archive_id, sleep_id, existing.id],
                )?;
            }
            Ok(())
        })();
        match outcome {
            Ok(()) => {
                self.conn.execute("RELEASE archive_displaced_sleep", [])?;
                Ok(())
            }
            Err(error) => {
                let _ = self.conn.execute("ROLLBACK TO archive_displaced_sleep", []);
                let _ = self.conn.execute("RELEASE archive_displaced_sleep", []);
                Err(error)
            }
        }
    }

    pub fn insert_raw_record(&self, record: &RawRecord) -> Result<i64> {
        let serialized = SerializedPayload::of(record)?;
        self.insert_serialized_raw(record, &serialized, &Utc::now().to_rfc3339())
    }

    /// `fetched_at` 是这份报文**从云端拿到**的时间。平时就是现在；把旧报文
    /// 整理成按日报文时沿用原来那条的时间——本地整理不能冒充一次云端拉取。
    pub(super) fn insert_serialized_raw(
        &self,
        record: &RawRecord,
        serialized: &SerializedPayload,
        fetched_at: &str,
    ) -> Result<i64> {
        let SerializedPayload {
            json: payload,
            hash: payload_hash,
        } = serialized;
        // 内容一字不差：只刷元数据和 `fetched_at`，不压缩、不重写 blob。SET 里不能
        // 出现 `payload_hash`——`invalidate_raw_normalization` 触发器按「UPDATE OF
        // payload_hash」触发，值没变也会把归一化记录和隔离记录一起删掉。
        let refreshed = self
            .conn
            .prepare_cached(
                "UPDATE raw_records SET
                    source_scope = ?3, device_id = ?4, start_utc = ?5, end_utc = ?6,
                    fetched_at = ?7
                 WHERE stream = ?1 AND source_key = ?2 AND payload_hash = ?8",
            )?
            .execute(params![
                record.stream,
                record.source_key,
                record.source_scope.as_str(),
                record.device_id,
                record.start_utc.to_rfc3339(),
                record.end_utc.map(|value| value.to_rfc3339()),
                fetched_at,
                payload_hash,
            ])?;
        if refreshed > 0 {
            return self
                .conn
                .query_row(
                    "SELECT id FROM raw_records WHERE stream = ?1 AND source_key = ?2",
                    params![record.stream, record.source_key],
                    |row| row.get(0),
                )
                .map_err(Into::into);
        }
        let payload_zip = compress_payload(payload)?;
        self.conn.execute(
            "INSERT INTO raw_records
                (stream, source_key, source_scope, device_id, start_utc, end_utc,
                 payload, payload_zip, payload_hash, fetched_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, '', ?7, ?8, ?9)
             ON CONFLICT(stream, source_key) DO UPDATE SET
                source_scope = excluded.source_scope,
                device_id = excluded.device_id,
                start_utc = excluded.start_utc,
                end_utc = excluded.end_utc,
                payload = '',
                payload_zip = excluded.payload_zip,
                payload_hash = excluded.payload_hash,
                fetched_at = excluded.fetched_at",
            params![
                record.stream,
                record.source_key,
                record.source_scope.as_str(),
                record.device_id,
                record.start_utc.to_rfc3339(),
                record.end_utc.map(|value| value.to_rfc3339()),
                payload_zip,
                payload_hash,
                fetched_at,
            ],
        )?;
        self.conn
            .query_row(
                "SELECT id FROM raw_records WHERE stream = ?1 AND source_key = ?2",
                params![record.stream, record.source_key],
                |row| row.get(0),
            )
            .map_err(Into::into)
    }

    /// 同一份报文又拉了一遍：内容一字不差、已经按当前解析器归一化过、也没被隔离。
    ///
    /// 这时重写 blob、先删再插一遍派生行都是白做——自动同步每 15 分钟重拉 30 天，
    /// 除了今天，其余 29 天几乎总是原样回来。只把 `fetched_at` 刷成现在：「最近
    /// 一次从云端拿到它」这个事实仍然要对。
    ///
    /// 返回这条报文上次归一化写下的主计数，报告里的「写入 N 条」才不会因为跳过
    /// 而掉成 0。
    ///
    /// `sleep` 以前不走这条路：它的主计数（睡眠段）和 `raw_normalization` 记的
    /// 总行数（还含手环心率和补充日指标）不是一回事。代价是每次同步都把 30 天的
    /// `band_data` 整批删掉重插——真实库副本上一轮就是约 27 万行手环心率（3.1.1
    /// 反馈「每次同步都重写约 2.7 万条」）。现在睡眠段数直接按 `raw_record_id`
    /// 数出来，和重新归一化时报的主计数是同一个数。
    pub(super) fn touch_unchanged_raw(
        &self,
        record: &RawRecord,
        serialized: &SerializedPayload,
    ) -> Result<Option<(i64, i64)>> {
        let unchanged = self
            .conn
            .prepare_cached(
                "SELECT r.id,
                        CASE WHEN r.stream = 'sleep'
                             THEN (SELECT COUNT(*) FROM sleep_sessions s WHERE s.raw_record_id = r.id)
                             ELSE n.records_written END
                 FROM raw_records r
                 JOIN raw_normalization n
                   ON n.raw_record_id = r.id AND n.revision = ?4
                 WHERE r.stream = ?1 AND r.source_key = ?2 AND r.payload_hash = ?3
                   AND NOT EXISTS (SELECT 1 FROM raw_quarantine q WHERE q.raw_record_id = r.id)",
            )?
            .query_row(
                params![
                    record.stream,
                    record.source_key,
                    serialized.hash,
                    NORMALIZER_REVISION
                ],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
            )
            .optional()?;
        if let Some((id, _)) = unchanged {
            self.conn
                .prepare_cached("UPDATE raw_records SET fetched_at = ?2 WHERE id = ?1")?
                .execute(params![id, Utc::now().to_rfc3339()])?;
        }
        Ok(unchanged)
    }

    /// 同一份**明确为空**的报文又拉了一遍（某天心率 `items` 为空）：按当前解析器
    /// 已经判过「云端没有」，再归一化一遍结论也一样。以前每次同步都把它重新入库、
    /// 删掉隔离记录再隔离一次。返回上次的结论原话，调用方照旧报「云端无数据」。
    pub(super) fn touch_unchanged_empty_raw(
        &self,
        record: &RawRecord,
        serialized: &SerializedPayload,
    ) -> Result<Option<String>> {
        let unchanged = self
            .conn
            .prepare_cached(
                "SELECT r.id, q.error
                 FROM raw_records r
                 JOIN raw_quarantine q
                   ON q.raw_record_id = r.id AND q.revision = ?4 AND q.empty_response = 1
                 WHERE r.stream = ?1 AND r.source_key = ?2 AND r.payload_hash = ?3",
            )?
            .query_row(
                params![
                    record.stream,
                    record.source_key,
                    serialized.hash,
                    NORMALIZER_REVISION
                ],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()?;
        let Some((id, error)) = unchanged else {
            return Ok(None);
        };
        self.conn
            .prepare_cached("UPDATE raw_records SET fetched_at = ?2 WHERE id = ?1")?
            .execute(params![id, Utc::now().to_rfc3339()])?;
        // 存的是 Display（「数据不可用: 响应 items 为空」），还原成原来的细节。
        let detail = error
            .strip_prefix("数据不可用: ")
            .unwrap_or(&error)
            .to_string();
        Ok(Some(detail))
    }

    pub fn normalize_and_persist_raw(
        &self,
        raw_record_id: i64,
        stream: &str,
        source_key: &str,
        payload: &serde_json::Value,
    ) -> Result<NormalizationCounts> {
        note_content_change();
        // 官方开放平台的报文沿用旧通道的流名，靠 source_key 前缀区分（storage/official.rs）。
        if source_key.starts_with(crate::official::fetch::SOURCE_PREFIX) {
            return self.normalize_official_raw(raw_record_id, source_key, payload);
        }
        let mut counts = NormalizationCounts::default();
        match stream {
            "heart_rate" => {
                let rows = Normalizer::normalize_heart_rate(payload)?;
                counts.primary_records = rows.len() as i64;
                self.clear_normalized_for_raw(raw_record_id, stream)?;
                for row in rows {
                    self.insert_metric_sample_with_raw(&row, Some(raw_record_id))?;
                }
            }
            "hrv" => {
                let rows = Normalizer::normalize_hrv(payload)?;
                counts.primary_records = rows.len() as i64;
                self.clear_normalized_for_raw(raw_record_id, stream)?;
                for row in rows {
                    self.insert_metric_sample_with_raw(&row, Some(raw_record_id))?;
                }
            }
            // Optional wellness streams. Their payload shapes are not verified
            // field by field yet, so normalization is best-effort and must
            // never fail. Raw is already committed before this runs; a later
            // persist error no longer deletes the response.
            "wellness" => {
                let batch = Normalizer::normalize_wellness(source_key, payload);
                if source_key.starts_with("wellness:blood_pressure:")
                    && batch.metric_samples.is_empty()
                    && !batch.diagnostics.is_empty()
                {
                    return Err(ZeppBridgeError::DataUnavailable(
                        batch.diagnostics.join("; "),
                    ));
                }
                counts.primary_records = (batch.daily_metrics.len()
                    + batch.metric_samples.len()
                    + batch.food_day_rows()) as i64;
                // 饮食的日合计由全部留存报文凑成，不属于哪一份：这里既不清也不写，
                // 写完之后由调用方重算（`food.rs`）。
                if !food::is_food_key(source_key) {
                    self.clear_normalized_for_raw(raw_record_id, "daily_summary")?;
                }
                self.clear_normalized_for_raw(raw_record_id, "heart_rate")?;
                for row in batch.daily_metrics {
                    self.insert_daily_metric_with_raw(&row, Some(raw_record_id))?;
                }
                for row in batch.metric_samples {
                    self.insert_metric_sample_with_raw(&row, Some(raw_record_id))?;
                }
            }
            // 体重 / 体成分。和 wellness 一样是尽力而为：`summary` 的字段随
            // 记录来源变，认不出来的只写进 diagnostics，不让整条流失败。
            // 原始报文已先提交，归一化失败也不会把它回滚掉。
            "weight" => {
                let batch = Normalizer::normalize_weight(payload);
                counts.primary_records = batch.metric_samples.len() as i64;
                self.clear_normalized_for_raw(raw_record_id, stream)?;
                for row in batch.metric_samples {
                    self.insert_metric_sample_with_raw(&row, Some(raw_record_id))?;
                }
            }
            "daily_summary" => {
                let rows = Normalizer::normalize_daily_summary(payload)?;
                counts.primary_records = rows.len() as i64;
                self.clear_normalized_for_raw(raw_record_id, stream)?;
                for row in rows {
                    self.insert_daily_metric_with_raw(&row, Some(raw_record_id))?;
                }
            }
            "sleep" => {
                let zone = self.device_time_zone().ok().flatten();
                let band = Normalizer::normalize_band_data_in_zone(payload, zone.as_deref())?;
                let sleep_only_archive = source_key.starts_with(BAND_SLEEP_ARCHIVED_PREFIX);
                if sleep_only_archive {
                    counts.primary_records = band.sleep_sessions.len() as i64;
                    let mut accepted = Vec::new();
                    for row in band.sleep_sessions {
                        if self.insert_sleep_session_checked(&row, Some(raw_record_id))? {
                            accepted.push(row);
                        }
                    }
                    // 归档报文只带回它那晚的睡眠和同槽位的静息心率，步数等以新报文为准。
                    for row in band.daily_metrics {
                        if row.metric == "resting_hr"
                            && slot_sleep(&row, &accepted).is_some()
                            && !self.resting_hr_from_shorter_sleep(&row, &accepted)?
                        {
                            self.insert_daily_metric_with_raw(&row, Some(raw_record_id))?;
                        }
                    }
                } else {
                    if band.sleep_sessions.is_empty()
                        && band.heart_rate_samples.is_empty()
                        && band.daily_metrics.is_empty()
                    {
                        let detail = if band.diagnostics.is_empty() {
                            "band_data 没有可识别记录".to_string()
                        } else {
                            band.diagnostics.join("; ")
                        };
                        return Err(ZeppBridgeError::DataUnavailable(detail));
                    }
                    counts.primary_records = band.sleep_sessions.len() as i64;
                    counts.band_heart_rate_records = band.heart_rate_samples.len() as i64;
                    counts.supplemental_daily_records = band.daily_metrics.len() as i64;
                    self.clear_normalized_for_raw(raw_record_id, stream)?;
                    for row in &band.sleep_sessions {
                        let _ = self.insert_sleep_session_checked(row, Some(raw_record_id))?;
                    }
                    for row in band.heart_rate_samples {
                        self.insert_metric_sample_with_raw(&row, Some(raw_record_id))?;
                    }
                    for row in band.daily_metrics {
                        if row.metric == "resting_hr"
                            && self.resting_hr_from_shorter_sleep(&row, &band.sleep_sessions)?
                        {
                            continue;
                        }
                        self.insert_daily_metric_with_raw(&row, Some(raw_record_id))?;
                    }
                    self.harvest_device_identities(payload)?;
                }
            }
            "workouts" => {
                let sport = source_key
                    .strip_prefix("sport_history:")
                    .and_then(|value| value.split(':').next());
                let rows =
                    Normalizer::normalize_workouts_with_device_context(payload, sport, |id| {
                        self.workout_device_catalog_id(id)
                    })?;
                counts.primary_records = rows.len() as i64;
                // 先算出新行，再只删「这条报文以前产出、现在不再产出」的那些。
                // 别的流是「先清空，再插」；workouts 不能那么做，见
                // `clear_workouts_for_raw_except`。
                let strength_summaries = Normalizer::extract_workout_strength_summaries(payload);
                let history_extras = Normalizer::extract_workout_history_extras(payload);
                let keep: Vec<String> = rows.iter().map(|row| row.workout_id.clone()).collect();
                self.clear_workouts_for_raw_except(raw_record_id, &keep)?;
                for row in rows {
                    self.insert_workout_with_raw(&row, Some(raw_record_id))?;
                    if let Some(summary) = strength_summaries.get(&row.workout_id) {
                        self.upsert_workout_strength_summary(&row.workout_id, summary)?;
                    }
                    self.upsert_workout_history_extras(
                        &row.workout_id,
                        history_extras.get(&row.workout_id),
                    )?;
                }
                self.settle_strength_logs()?;
                self.harvest_device_identities(payload)?;
            }
            "workout_detail" => {
                let workout_id = workout_id_from_detail_key(source_key).ok_or_else(|| {
                    ZeppBridgeError::ConfigError("workout_detail source_key 无效".into())
                })?;
                if !self.workout_exists(&workout_id)? {
                    return Err(ZeppBridgeError::DataUnavailable(
                        "detail 对应的训练摘要还不存在".into(),
                    ));
                }
                let summary_end = self.workout_end_time(&workout_id)?;
                let summary_distance = self.workout_distance_meters(&workout_id)?;
                let decoded = decode_workout_detail(payload, summary_end, summary_distance)?;
                self.set_workout_memo(
                    &workout_id,
                    crate::decoder::workout_detail::memo_summary(payload).as_deref(),
                )?;
                // 用户导入过修正 .fit 的运动，云端明细只留在 raw_records 里（#140）。
                self.apply_cloud_series(&workout_id, &decoded)?;
                counts.primary_records = (decoded.samples.len()
                    + decoded.route.len()
                    + decoded.pauses.len()
                    + decoded.strength_sets.len()) as i64;
            }
            other => return Err(ZeppBridgeError::ConfigError(format!("未知同步流: {other}"))),
        }
        // Keep the processing result even when another raw payload later
        // replaces all canonical rows through their natural-key upserts.
        self.conn.execute(
            "INSERT INTO raw_normalization(raw_record_id, revision, records_written)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(raw_record_id) DO UPDATE SET
                revision = excluded.revision, records_written = excluded.records_written",
            params![
                raw_record_id,
                NORMALIZER_REVISION,
                counts.primary_records
                    + counts.band_heart_rate_records
                    + counts.supplemental_daily_records
            ],
        )?;
        Ok(counts)
    }

    pub(super) fn clear_normalized_for_raw(&self, raw_record_id: i64, stream: &str) -> Result<()> {
        match stream {
            "heart_rate" | "hrv" | "weight" => {
                self.conn.execute(
                    "DELETE FROM metric_samples WHERE raw_record_id = ?1",
                    [raw_record_id],
                )?;
            }
            "daily_summary" => {
                self.conn.execute(
                    "DELETE FROM daily_metrics WHERE raw_record_id = ?1",
                    [raw_record_id],
                )?;
            }
            "sleep" => {
                self.conn.execute(
                    "DELETE FROM metric_samples WHERE raw_record_id = ?1",
                    [raw_record_id],
                )?;
                self.conn.execute(
                    "DELETE FROM daily_metrics WHERE raw_record_id = ?1",
                    [raw_record_id],
                )?;
                // 睡眠会话不在这里整批清空：时间重叠的修正由 `drop_superseded_band_sleep` 替换，
                // 时间不重叠的另一段保留。
            }
            // workouts 的清理不在这里：它必须先知道哪些行马上会被重新插回来。
            // 见 `clear_workouts_for_raw_except`。
            "workouts" => {}
            "workout_detail" => {}
            _ => {}
        }
        Ok(())
    }

    /// 同一天里再拉一次，键只带日期、不变，窗口的起点却跟着「现在」往后挪了几小时：
    /// 起点之前的样本不在新报文里，只是没再问，不是云端删了。归一化之前先让它们和这份
    /// 报文脱钩，免得被当成旧产出清掉——只拉最近几天的同步不会顺手重拉前一片，清掉就
    /// 一直缺到下一次整库重放。
    pub(super) fn keep_samples_outside_window(
        &self,
        raw_record_id: i64,
        record: &RawRecord,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE metric_samples SET raw_record_id = NULL
             WHERE raw_record_id = ?1 AND (timestamp < ?2 OR timestamp >= ?3)",
            params![
                raw_record_id,
                record.start_utc.to_rfc3339(),
                record.end_utc.map_or("9999".into(), |end| end.to_rfc3339()),
            ],
        )?;
        Ok(())
    }

    /// 删掉这条报文以前产出、而这一次归一化不再产出的运动汇总行。
    ///
    /// 为什么不能像别的流那样「先全删再插」：`workout_samples`、`route_points`、
    /// `workout_pauses`、`workout_splits` 四张表都以 `ON DELETE CASCADE` 挂在
    /// `workouts` 上。删掉一条马上就要插回来的汇总行，级联会把这条运动的逐秒
    /// 序列和 GPS 轨迹一起带走——而它们来自 `workout_detail`，那条流在一次
    /// 局部重放里根本不会被重放（v17→v18 就只重放 workouts 和 sleep）。结果是
    /// 升级报告成功，用户的历史轨迹全没了。
    ///
    /// 汇总行本身不需要先删：`insert_workout_with_raw` 是 upsert，而且它读旧行
    /// 是有意的——`merge_workout_type` 靠那一行才能在纠正旧的归一化结果的同时
    /// 保住用户自己改过的类型。先删一遍恰恰把这个机制废掉了。
    pub(super) fn clear_workouts_for_raw_except(
        &self,
        raw_record_id: i64,
        keep: &[String],
    ) -> Result<()> {
        if keep.is_empty() {
            self.conn.execute(
                "DELETE FROM workouts WHERE raw_record_id = ?1",
                [raw_record_id],
            )?;
            return Ok(());
        }
        // 参数个数跟着这次产出的运动条数走，不手拼 IN 列表——这些值来自
        // 云端报文，不是编译期常量。
        let placeholders = (2..=keep.len() + 1)
            .map(|index| format!("?{index}"))
            .collect::<Vec<_>>()
            .join(", ");
        let mut parameters: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(keep.len() + 1);
        parameters.push(&raw_record_id);
        for workout_id in keep {
            parameters.push(workout_id);
        }
        self.conn.execute(
            &format!(
                "DELETE FROM workouts
                 WHERE raw_record_id = ?1 AND workout_id NOT IN ({placeholders})"
            ),
            parameters.as_slice(),
        )?;
        Ok(())
    }
}
