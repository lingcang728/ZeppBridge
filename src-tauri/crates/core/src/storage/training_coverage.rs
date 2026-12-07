//! Evidence for complete workout days, independent of generic daily metrics.
//! Versioned app metadata avoids interpreting older, weaker coverage ledgers.
use super::*;
use crate::fetcher::{sport_history_key, FetchedRecord};
use crate::normalizer::DATA_ARRAY_KEYS;
use chrono::TimeZone;

const PREFIX: &str = "workout_day_complete_v1:";

#[derive(Serialize, Deserialize)]
pub(crate) struct WorkoutDayEvidence {
    day: String,
    start: i64,
    end: i64,
    ids: BTreeSet<String>,
}

/// `data.next` and the workouts of one list page. `None` = unknown envelope, no
/// cursor, or a record that could not be read: such a page proves nothing.
fn read_page(payload: &serde_json::Value) -> Option<(i64, Vec<Workout>)> {
    let data = payload.get("data")?;
    let next = data.get("next").and_then(serde_json::Value::as_i64)?;
    let items = DATA_ARRAY_KEYS
        .iter()
        .find_map(|key| data.get(*key).and_then(serde_json::Value::as_array))?;
    if items.is_empty() {
        return Some((next, Vec::new()));
    }
    let parsed = Normalizer::normalize_workouts_with_sport(payload, Some("run")).ok()?;
    (parsed.len() == items.len()).then_some((next, parsed))
}

/// Local days lying entirely inside `[start, end]`, up to yesterday, each with
/// the workouts that started on it.
fn evidence_for_days(
    start: DateTime<Utc>,
    end: DateTime<Utc>,
    workouts: &[Workout],
) -> Vec<WorkoutDayEvidence> {
    let mut result = Vec::new();
    let mut day = start.with_timezone(&Local).date_naive();
    let last = end
        .with_timezone(&Local)
        .date_naive()
        .min(Local::now().date_naive());
    while day < last {
        let next_day = day + Duration::days(1);
        if let (Some(a), Some(b)) = (
            Local
                .from_local_datetime(&day.and_hms_opt(0, 0, 0).unwrap())
                .single(),
            Local
                .from_local_datetime(&next_day.and_hms_opt(0, 0, 0).unwrap())
                .single(),
        ) {
            if a.with_timezone(&Utc) >= start && b.with_timezone(&Utc) <= end {
                result.push(WorkoutDayEvidence {
                    day: day.to_string(),
                    start: a.timestamp(),
                    end: b.timestamp(),
                    ids: workouts
                        .iter()
                        .filter(|w| w.start_time >= a && w.start_time < b)
                        .map(|w| w.workout_id.clone())
                        .collect(),
                });
            }
        }
        day = next_day;
    }
    result
}

/// What one retained page proves on its own. The feed lists workouts newest
/// first down to `next`, so nothing between `next` (or the window start, on a
/// terminal page) and its newest workout can be missing from it. Days after the
/// newest workout are left out: they may belong to an earlier page that is no
/// longer stored.
fn stored_page_evidence(
    start: DateTime<Utc>,
    payload: &serde_json::Value,
) -> Vec<WorkoutDayEvidence> {
    let Some((next, workouts)) = read_page(payload) else {
        return vec![];
    };
    let Some(newest) = workouts.iter().map(|w| w.start_time).max() else {
        return vec![];
    };
    let from = match DateTime::from_timestamp(next.saturating_add(1), 0) {
        Some(cursor) if next > start.timestamp() => cursor,
        _ => start,
    };
    evidence_for_days(from, newest, &workouts)
}

/// Reject unknown envelopes, skipped records, missing pages and stalled cursors.
/// This deliberately requires an explicit terminal cursor, not just HTTP success.
///
/// Page keys are content hashes (`sport_history_key`), so they no longer carry
/// the request cursor. The chain is checked from the payloads instead: each
/// page's `next` must move strictly back from the previous one (the first page
/// is requested at the window end), and only the last page may be terminal.
/// Official API pages (`official:sports:*`) never match the key and never
/// count as evidence.
pub(crate) fn workout_day_evidence(records: &[FetchedRecord]) -> Vec<WorkoutDayEvidence> {
    let Some(first) = records.first() else {
        return vec![];
    };
    let start = first.raw.start_utc;
    let Some(end) = first.raw.end_utc else {
        return vec![];
    };
    let mut cursor = end.timestamp();
    let mut workouts = Vec::new();
    for (index, record) in records.iter().enumerate() {
        if record.incomplete
            || record.raw.stream != "workouts"
            || record.raw.start_utc != start
            || record.raw.end_utc != Some(end)
            || record.raw.source_key != sport_history_key("run", &record.raw.payload)
        {
            return vec![];
        }
        let Some((next, parsed)) = read_page(&record.raw.payload) else {
            return vec![];
        };
        workouts.extend(parsed);
        let terminal = next <= 0 || next <= start.timestamp();
        if terminal != (index + 1 == records.len()) || (!terminal && next >= cursor) {
            return vec![];
        }
        cursor = next;
    }
    evidence_for_days(start, end, &workouts)
}

impl Database {
    /// Derive the evidence again from the workout list pages still stored, so a
    /// library synced before a fix to the rules above does not have to fetch its
    /// history once more. Newest page first: the latest answer about a day wins,
    /// and a day it disagrees with the library about gets no evidence.
    pub(super) fn rebuild_workout_day_evidence(&self) -> Result<()> {
        let pages: Vec<(i64, String)> = {
            let mut stmt = self.conn.prepare(
                "SELECT id, start_utc FROM raw_records
                 WHERE stream = 'workouts' AND source_key GLOB 'sport_history:*'
                 ORDER BY fetched_at DESC, id DESC",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.collect::<rusqlite::Result<_>>()?
        };
        let mut decided = BTreeSet::new();
        for (id, start) in pages {
            let Ok(start) = DateTime::parse_from_rfc3339(&start) else {
                continue;
            };
            let Some((stored, zipped)) = self.raw_payload(id)? else {
                continue;
            };
            // An unreadable page proves nothing; the replay has already quarantined it.
            let Ok(text) = decode_raw_payload(stored, zipped) else {
                continue;
            };
            let Ok(payload) = serde_json::from_str(&text) else {
                continue;
            };
            let mut evidence = stored_page_evidence(start.with_timezone(&Utc), &payload);
            evidence.retain(|item| decided.insert(item.day.clone()));
            self.record_workout_day_evidence(&evidence)?;
        }
        Ok(())
    }

    fn workout_ids_on_day(&self, day: &str) -> Result<BTreeSet<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT workout_id FROM workouts WHERE date(start_time, 'localtime') = ?1")?;
        let rows = stmt.query_map([day], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub(crate) fn record_workout_day_evidence(
        &self,
        evidence: &[WorkoutDayEvidence],
    ) -> Result<()> {
        for item in evidence {
            // Also catches failed writes and locally retained workouts omitted by cloud.
            let key = format!("{PREFIX}{}", item.day);
            if self.workout_ids_on_day(&item.day)? == item.ids {
                let value = serde_json::to_string(item)
                    .map_err(|e| ZeppBridgeError::ParseError(e.to_string()))?;
                // 每轮同步都会把同样的证据再记一遍：原样的不算「数据变了」。
                if self.get_app_meta(&key)?.as_deref() != Some(value.as_str()) {
                    self.set_app_meta(&key, &value)?;
                    note_content_change();
                }
            } else if self
                .conn
                .execute("DELETE FROM app_meta WHERE key = ?1", [key])?
                > 0
            {
                note_content_change();
            }
        }
        Ok(())
    }

    pub(crate) fn complete_workout_days(&self, start: &str, end: &str) -> Result<BTreeSet<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT value FROM app_meta WHERE key BETWEEN ?1 AND ?2")?;
        let rows = stmt.query_map(
            params![format!("{PREFIX}{start}"), format!("{PREFIX}{end}")],
            |r| r.get::<_, String>(0),
        )?;
        let mut days = BTreeSet::new();
        for row in rows {
            let Ok(item) = serde_json::from_str::<WorkoutDayEvidence>(&row?) else {
                continue;
            };
            let Ok(day) = NaiveDate::parse_from_str(&item.day, "%Y-%m-%d") else {
                continue;
            };
            let a = Local
                .from_local_datetime(&day.and_hms_opt(0, 0, 0).unwrap())
                .single();
            let b = Local
                .from_local_datetime(&(day + Duration::days(1)).and_hms_opt(0, 0, 0).unwrap())
                .single();
            // Timezone changes or removed/moved workouts invalidate the evidence.
            if a.map(|v| v.timestamp()) == Some(item.start)
                && b.map(|v| v.timestamp()) == Some(item.end)
                && self.workout_ids_on_day(&item.day)? == item.ids
            {
                days.insert(item.day);
            }
        }
        Ok(days)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(next: serde_json::Value, items: serde_json::Value) -> FetchedRecord {
        let start = Utc.with_ymd_and_hms(2023, 11, 1, 12, 0, 0).unwrap();
        let end = start + Duration::days(30);
        let payload = serde_json::json!({"data":{"items":items,"next":next}});
        FetchedRecord {
            raw: RawRecord {
                stream: "workouts".into(),
                source_key: sport_history_key("run", &payload),
                source_scope: SourceScope::Device,
                device_id: None,
                start_utc: start,
                end_utc: Some(end),
                payload,
                capability: CapabilityStatus::Verified,
            },
            incomplete: false,
            incomplete_reason: None,
        }
    }

    #[test]
    fn workout_evidence_requires_terminal_pagination_and_recognized_records() {
        let end = Utc
            .with_ymd_and_hms(2023, 12, 1, 12, 0, 0)
            .unwrap()
            .timestamp();
        let empty = serde_json::json!([]);
        assert!(!workout_day_evidence(&[page((-1).into(), empty.clone())]).is_empty());
        for next in [
            serde_json::Value::Null,
            end.into(),
            (end + 1).into(),
            (end - 100).into(),
        ] {
            assert!(workout_day_evidence(&[page(next, empty.clone())]).is_empty());
        }
        assert!(!workout_day_evidence(&[
            page((end - 100).into(), empty.clone()),
            page((-1).into(), empty.clone()),
        ])
        .is_empty());
        // A second page whose cursor does not move back is a stalled feed.
        assert!(workout_day_evidence(&[
            page((end - 100).into(), empty.clone()),
            page((end - 100).into(), empty.clone()),
            page((-1).into(), empty.clone()),
        ])
        .is_empty());
        assert!(
            workout_day_evidence(&[page((-1).into(), serde_json::json!([{"invalid":true}]))])
                .is_empty()
        );
        let mut incomplete = page((-1).into(), empty.clone());
        incomplete.incomplete = true;
        assert!(workout_day_evidence(&[incomplete]).is_empty());
        let mut unknown = page((-1).into(), empty);
        unknown.raw.payload = serde_json::json!({"data":{"next":-1}});
        assert!(workout_day_evidence(&[unknown]).is_empty());
    }

    /// The shape the cloud really returns: `data.summary` with numeric-string ids.
    fn summary_page(next: i64, starts: &[i64]) -> FetchedRecord {
        let items: Vec<_> = starts
            .iter()
            .map(|at| {
                serde_json::json!({"trackid": at.to_string(), "end_time": (at + 1800).to_string(), "type": 1})
            })
            .collect();
        let mut record = page(next.into(), serde_json::json!([]));
        record.raw.payload = serde_json::json!({"data":{"summary":items,"next":next}});
        record.raw.source_key = sport_history_key("run", &record.raw.payload);
        record
    }

    fn noon(year: i32, month: u32, day: u32) -> i64 {
        Local
            .with_ymd_and_hms(year, month, day, 12, 0, 0)
            .unwrap()
            .timestamp()
    }

    #[test]
    fn workout_evidence_reads_the_real_summary_envelope() {
        assert!(!workout_day_evidence(&[summary_page(-1, &[])]).is_empty());
        let ran = noon(2023, 11, 10);
        let evidence = workout_day_evidence(&[summary_page(-1, &[ran])]);
        let day = evidence.iter().find(|e| e.day == "2023-11-10").unwrap();
        assert_eq!(day.ids, BTreeSet::from([ran.to_string()]));
        assert!(evidence
            .iter()
            .all(|e| e.day == "2023-11-10" || e.ids.is_empty()));
        // A window that stopped before its last page proves no day at all.
        assert!(workout_day_evidence(&[summary_page(ran, &[ran])]).is_empty());
        let rest = noon(2023, 11, 5);
        let evidence =
            workout_day_evidence(&[summary_page(ran, &[ran]), summary_page(-1, &[rest])]);
        assert!(evidence
            .iter()
            .any(|e| e.day == "2023-11-05" && e.ids.contains(&rest.to_string())));
    }

    #[test]
    fn stored_page_proves_only_what_lies_between_its_cursor_and_its_newest_workout() {
        let days = |record: &FetchedRecord| -> Vec<String> {
            stored_page_evidence(record.raw.start_utc, &record.raw.payload)
                .into_iter()
                .map(|e| e.day)
                .collect()
        };
        let (first, last) = (noon(2023, 11, 10), noon(2023, 11, 14));
        // Terminal page: from the window start up to the day before the newest workout.
        let terminal = days(&summary_page(-1, &[last, first]));
        assert!(terminal.contains(&"2023-11-05".to_string()));
        assert_eq!(terminal.last().unwrap(), "2023-11-13");
        // More pages to come: nothing on or before the cursor's own day is claimed.
        assert_eq!(
            days(&summary_page(first, &[last, first])),
            ["2023-11-11", "2023-11-12", "2023-11-13"]
        );
        assert!(days(&summary_page(-1, &[])).is_empty());
        let mut unreadable = summary_page(-1, &[last]);
        unreadable.raw.payload["data"]["summary"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"invalid": true}));
        assert!(days(&unreadable).is_empty());
    }

    #[test]
    fn replaying_retained_pages_gives_an_older_library_its_evidence() {
        let db = Database::in_memory().unwrap();
        let (a, b) = (noon(2023, 11, 10), noon(2023, 11, 14));
        db.insert_raw_record(&summary_page(-1, &[b, a]).raw)
            .unwrap();
        db.reprocess_raw_records().unwrap();
        let complete = db
            .complete_workout_days("2023-11-01", "2023-11-30")
            .unwrap();
        assert!(complete.contains("2023-11-10") && complete.contains("2023-11-13"));
        assert!(!complete.contains("2023-11-14"));
        // The newest page decides: it lists a workout this library does not have.
        let raw = summary_page(-1, &[b, noon(2023, 11, 12), a]).raw;
        db.insert_raw_record(&raw).unwrap();
        db.rebuild_workout_day_evidence().unwrap();
        let complete = db
            .complete_workout_days("2023-11-01", "2023-11-30")
            .unwrap();
        assert!(complete.contains("2023-11-11"));
        assert!(!complete.contains("2023-11-12"));
    }

    #[test]
    fn workout_evidence_only_trusts_legacy_pages_keyed_by_their_content() {
        let empty = serde_json::json!([]);
        // The key must be the content hash of this very payload.
        let mut stale = page((-1).into(), empty.clone());
        stale.raw.source_key = page((-2).into(), empty.clone()).raw.source_key;
        assert!(workout_day_evidence(&[stale]).is_empty());
        // Official API pages are split per workout and carry no cursor:
        // they never prove that a day had no other workouts.
        let mut official = page((-1).into(), empty);
        official.raw.source_key = "official:sports:1789908976".into();
        assert!(workout_day_evidence(&[official]).is_empty());
    }

    #[test]
    fn workout_evidence_only_covers_full_local_days_and_matching_rows() {
        let end = Utc
            .with_ymd_and_hms(2023, 12, 1, 12, 0, 0)
            .unwrap()
            .timestamp();
        let record = page((-1).into(), serde_json::json!([]));
        let start = record.raw.start_utc.timestamp();
        let evidence = workout_day_evidence(&[record]);
        assert!(evidence.iter().all(|d| d.start >= start && d.end <= end));
        assert!(evidence.iter().all(|d| d.end > d.start));
        let db = Database::in_memory().unwrap();
        db.record_workout_day_evidence(&evidence).unwrap();
        assert_eq!(
            db.complete_workout_days("2023-11-01", "2023-12-02")
                .unwrap()
                .len(),
            evidence.len()
        );
        let item = &evidence[0];
        let ts = DateTime::from_timestamp(item.start + 3600, 0)
            .unwrap()
            .to_rfc3339();
        db.conn.execute("INSERT INTO workouts(workout_id, workout_type, start_time, end_time, source_scope) VALUES ('extra','run',?1,?1,'device')", [&ts]).unwrap();
        assert!(!db
            .complete_workout_days("2023-11-01", "2023-12-02")
            .unwrap()
            .contains(&item.day));
        db.record_workout_day_evidence(&evidence).unwrap();
        assert!(db
            .get_app_meta(&format!("{PREFIX}{}", item.day))
            .unwrap()
            .is_none());
    }
}
