//! 关联的 unstrap 备份文件夹：手机上的自动备份经 Syncthing 之类同步到电脑，这里认出最新的一份、
//! 自动导入。合并规则就是手动导入那一套（`storage::imports`：只补空档、Zepp 为准、整批可撤销）。
//!
//! 设置和「上次看到哪一份」记在 `app_meta`（一条 JSON），不另建表。

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use super::imports::ImportReport;
use super::Database;
use crate::import::ImportSource;
use crate::models::error::Result;

const UNSTRAP_FOLDER_KEY: &str = "unstrap_folder";
/// 文件改动后至少这么久没再变才读：同步软件可能还在往里写。
const SETTLE_SECONDS: i64 = 30;
/// 记多少个自动导入的批次：撤销其中任何一批都会停下自动导入。
const REMEMBERED_BATCHES: usize = 60;

/// 一份备份文件的指纹：同名、同大小、同修改时间就是同一份。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupStamp {
    pub file: String,
    pub size: u64,
    pub modified: i64,
}

/// 上一次自动导入的结果。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FolderImport {
    pub stamp: BackupStamp,
    pub at: String,
    pub added: usize,
    pub health_added: usize,
    /// 这份文件读不了；换一份、或者它变了才再试。
    pub failed: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct UnstrapFolder {
    pub path: Option<String>,
    /// 撤销过它导入的某一批之后停下：下一份备份里还是那些数据，接着导等于撤不掉。
    #[serde(default)]
    pub paused: bool,
    #[serde(default)]
    pub last: Option<FolderImport>,
    #[serde(default)]
    batches: Vec<i64>,
}

/// 文件夹里最新的一份 `unstrap-backup-*.zip`（不进子文件夹）；还在写的、空的不算。
pub fn newest_backup(
    dir: &Path,
    now: DateTime<Utc>,
) -> std::io::Result<Option<(PathBuf, BackupStamp)>> {
    let mut best: Option<(PathBuf, BackupStamp)> = None;
    for entry in std::fs::read_dir(dir)? {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_ascii_lowercase();
        if !lower.starts_with("unstrap-backup-") || !lower.ends_with(".zip") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let modified = meta
            .modified()
            .ok()
            .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
            .map(|since| since.as_secs() as i64);
        let (true, Some(modified)) = (meta.is_file() && meta.len() > 0, modified) else {
            continue;
        };
        // 修改时间在未来（手机时钟快）也收：只有「刚刚改过」才等。
        if (0..SETTLE_SECONDS).contains(&(now.timestamp() - modified)) {
            continue;
        }
        let stamp = BackupStamp {
            file: name,
            size: meta.len(),
            modified,
        };
        // 文件名里带日期；修改时间相同（整个文件夹一起复制过来）时按名字取后面的。
        let newer = best.as_ref().is_none_or(|(_, current)| {
            (stamp.modified, &stamp.file) > (current.modified, &current.file)
        });
        if newer {
            best = Some((entry.path(), stamp));
        }
    }
    Ok(best)
}

impl Database {
    pub fn unstrap_folder(&self) -> Result<UnstrapFolder> {
        Ok(self
            .get_app_meta(UNSTRAP_FOLDER_KEY)?
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default())
    }

    fn save_unstrap_folder(&self, folder: &UnstrapFolder) -> Result<()> {
        self.set_app_meta(UNSTRAP_FOLDER_KEY, &serde_json::to_string(folder)?)
    }

    /// 关联一个文件夹；`None` 取消关联。已经导入的数据不动。
    pub fn set_unstrap_folder(&self, path: Option<&str>) -> Result<UnstrapFolder> {
        let previous = self.unstrap_folder()?;
        let folder = UnstrapFolder {
            path: path.map(str::to_owned),
            paused: false,
            last: None,
            batches: previous.batches,
        };
        self.save_unstrap_folder(&folder)?;
        Ok(folder)
    }

    /// 撤销之后想接着自动导入：从下一份备份开始，已经看过的那份不重新导。
    pub fn resume_unstrap_folder(&self) -> Result<UnstrapFolder> {
        let mut folder = self.unstrap_folder()?;
        folder.paused = false;
        self.save_unstrap_folder(&folder)?;
        Ok(folder)
    }

    /// 记下一份备份的导入结果；`None` 是这份读不了。
    /// `path` 是动手时关联的文件夹：途中换了文件夹就不记到新的上。
    pub fn record_folder_import(
        &self,
        path: &str,
        stamp: BackupStamp,
        report: Option<&ImportReport>,
        now: DateTime<Utc>,
    ) -> Result<UnstrapFolder> {
        let mut folder = self.unstrap_folder()?;
        if let Some(batch) = report.and_then(|report| report.batch_id) {
            folder.batches.push(batch);
            let extra = folder.batches.len().saturating_sub(REMEMBERED_BATCHES);
            folder.batches.drain(..extra);
        }
        if folder.path.as_deref() == Some(path) {
            folder.last = Some(FolderImport {
                stamp,
                at: now.to_rfc3339(),
                added: report.map_or(0, |report| report.added),
                health_added: report.map_or(0, |report| report.health_added),
                failed: report.is_none(),
            });
        }
        self.save_unstrap_folder(&folder)?;
        Ok(folder)
    }

    /// 撤销一批时调用：是自动导入的那些批次之一就停下。
    pub(super) fn pause_unstrap_folder_for(&self, batch_id: i64) -> Result<()> {
        let mut folder = self.unstrap_folder()?;
        if !folder.paused && folder.batches.contains(&batch_id) {
            folder.paused = true;
            self.save_unstrap_folder(&folder)?;
        }
        Ok(())
    }
}

/// 要不要读：关联着、没停下、有一份没看过的。
pub fn pending_backup(
    folder: &UnstrapFolder,
    now: DateTime<Utc>,
) -> std::io::Result<Option<(PathBuf, BackupStamp)>> {
    let Some(path) = folder.path.as_deref().filter(|_| !folder.paused) else {
        return Ok(None);
    };
    let seen = folder.last.as_ref().map(|last| &last.stamp);
    Ok(newest_backup(Path::new(path), now)?.filter(|(_, stamp)| seen != Some(stamp)))
}

pub const SOURCE: ImportSource = ImportSource::Unstrap;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::{read_import_file, ParsedFile};
    use std::io::Write;

    struct Dir(PathBuf);
    impl Dir {
        fn new() -> Self {
            let path =
                std::env::temp_dir().join(format!("zb-unstrap-folder-{}", crate::unique_suffix()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
        fn backup(&self, name: &str, heart_rate: &str) -> PathBuf {
            let path = self.0.join(name);
            let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
            let options: zip::write::SimpleFileOptions = Default::default();
            zip.start_file("heart_rate.csv", options).unwrap();
            zip.write_all(heart_rate.as_bytes()).unwrap();
            zip.finish().unwrap();
            path
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    const HR: &str = "epoch,bpm,source\n1700000000,61,0\n1700000060,63,0\n";
    const MORE: &str = "epoch,bpm,source\n1700000000,61,0\n1700000060,63,0\n1700000120,64,0\n";

    /// 文件都是刚写的：拿一个足够晚的「现在」，让它们算写完了。
    fn later() -> DateTime<Utc> {
        Utc::now() + chrono::Duration::hours(1)
    }

    fn import(db: &Database, folder: &UnstrapFolder) -> Option<ImportReport> {
        let (path, stamp) = pending_backup(folder, later()).unwrap()?;
        let parsed: ParsedFile = read_import_file(SOURCE, &path).unwrap();
        let report = db
            .import_activities(SOURCE, Some(&stamp.file), parsed, later())
            .unwrap();
        db.record_folder_import(
            folder.path.as_deref().unwrap(),
            stamp,
            Some(&report),
            later(),
        )
        .unwrap();
        Some(report)
    }

    #[test]
    fn only_the_newest_finished_backup_counts() {
        let dir = Dir::new();
        assert!(newest_backup(&dir.0, later()).unwrap().is_none());
        std::fs::write(dir.0.join("notes.zip"), b"x").unwrap();
        std::fs::write(dir.0.join("unstrap-backup-2026-11-20.zip"), b"").unwrap();
        dir.backup("unstrap-backup-2026-11-21.zip", HR);
        dir.backup("unstrap-backup-2026-11-22.zip", HR);
        // 还在往里写的同步临时文件不认。
        std::fs::write(
            dir.0.join(".syncthing.unstrap-backup-2026-11-23.zip.tmp"),
            b"x",
        )
        .unwrap();
        let (_, stamp) = newest_backup(&dir.0, later()).unwrap().unwrap();
        assert_eq!(stamp.file, "unstrap-backup-2026-11-22.zip");
        // 刚写完的先等一会儿。
        assert!(newest_backup(&dir.0, Utc::now()).unwrap().is_none());
    }

    #[test]
    fn a_backup_is_imported_once_and_a_newer_one_only_adds_what_is_missing() {
        let dir = Dir::new();
        let db = Database::in_memory().unwrap();
        db.set_unstrap_folder(Some(&dir.0.to_string_lossy()))
            .unwrap();
        dir.backup("unstrap-backup-2026-11-21.zip", HR);
        let first = import(&db, &db.unstrap_folder().unwrap()).unwrap();
        assert_eq!(first.health_added, 2);
        // 同一份不再读。
        assert!(import(&db, &db.unstrap_folder().unwrap()).is_none());
        dir.backup("unstrap-backup-2026-11-22.zip", MORE);
        let second = import(&db, &db.unstrap_folder().unwrap()).unwrap();
        assert_eq!(second.health_added, 1);
        assert_eq!(db.unstrap_folder().unwrap().last.unwrap().health_added, 1);
    }

    /// 撤销了它导入的一批，就不再自动导：下一份备份里还是那些数据。
    #[test]
    fn undoing_an_automatic_batch_pauses_the_folder_until_it_is_resumed() {
        let dir = Dir::new();
        let db = Database::in_memory().unwrap();
        db.set_unstrap_folder(Some(&dir.0.to_string_lossy()))
            .unwrap();
        dir.backup("unstrap-backup-2026-11-21.zip", HR);
        let report = import(&db, &db.unstrap_folder().unwrap()).unwrap();
        db.undo_import_batch(report.batch_id.unwrap(), later())
            .unwrap();
        let count: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM metric_samples", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);

        dir.backup("unstrap-backup-2026-11-22.zip", MORE);
        assert!(db.unstrap_folder().unwrap().paused);
        assert!(import(&db, &db.unstrap_folder().unwrap()).is_none());
        db.resume_unstrap_folder().unwrap();
        assert_eq!(
            import(&db, &db.unstrap_folder().unwrap())
                .unwrap()
                .health_added,
            3
        );
        // 手动导入的批次撤销不影响它。
        let manual = db
            .import_activities(SOURCE, None, ParsedFile::default(), later())
            .unwrap();
        assert_eq!(manual.batch_id, None);
        assert!(!db.unstrap_folder().unwrap().paused);
    }

    #[test]
    fn a_backup_that_cannot_be_read_is_not_retried_until_it_changes() {
        let dir = Dir::new();
        let db = Database::in_memory().unwrap();
        let path = dir.0.to_string_lossy().into_owned();
        db.set_unstrap_folder(Some(&path)).unwrap();
        std::fs::write(dir.0.join("unstrap-backup-2026-11-21.zip"), b"broken").unwrap();
        let (_, stamp) = pending_backup(&db.unstrap_folder().unwrap(), later())
            .unwrap()
            .unwrap();
        let folder = db
            .record_folder_import(&path, stamp, None, later())
            .unwrap();
        assert!(folder.last.as_ref().unwrap().failed);
        assert!(pending_backup(&folder, later()).unwrap().is_none());
        assert_eq!(db.set_unstrap_folder(None).unwrap().path, None);
    }
}
