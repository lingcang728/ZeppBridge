//! 换机包：把整个资料库带到另一台电脑，或在重装系统后找回来。
//!
//! 一个 zip，里面只有白名单里的东西：
//! - `transfer.json`：格式版本、生成时间、程序和数据库版本、整库快照的 SHA-256；
//! - `zepp.db`：SQLite Backup API 生成的一致性快照；
//! - `food-photos/…`：饮食存图（在数据目录里、不在库里）；
//! - `preferences.json`：界面偏好，用户可以不带。
//!
//! 登录凭据不在白名单里，所以永远不会被带出去，换机后要重新登录。
//!
//! 恢复不另起一套：快照解到备份目录，走 [`stage_restore`] 的校验、回滚快照和
//! 「下次启动时换入」。换入或取消之后，这份临时快照随即删掉。

use super::*;
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const FORMAT: &str = "zeppbridge-transfer";
const FORMAT_VERSION: u32 = 1;
const HEADER_ENTRY: &str = "transfer.json";
const DATABASE_ENTRY: &str = "zepp.db";
const PREFERENCES_ENTRY: &str = "preferences.json";
/// 数据目录里跟着库走的文件夹。库里只存编号，不带上它们图就没了。
const CARRIED_DIRS: [&str; 1] = [crate::storage::food_photos::FOOD_PHOTO_DIR];
/// 从换机包里解出来的快照用这个前缀，换入或取消后由它认出来删掉。
const TRANSFER_PREFIX: &str = "transfer-";
/// 说明和偏好都是几 KB 的小 JSON；再大就不是我们写的。
const SMALL_ENTRY_LIMIT: u64 = 4 * 1024 * 1024;
const PHOTO_LIMIT: u64 = 16 * 1024 * 1024;

/// 界面偏好：键值都是字符串，原样搬。哪些键可以搬由界面的名单决定。
pub type Preferences = BTreeMap<String, String>;

/// 带走之前给用户看的规模。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct TransferSummary {
    pub workouts: i64,
    pub nights: i64,
    pub photos: u64,
    /// 库加存图的大小；压缩后的包只会更小。
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct TransferHeader {
    format: String,
    format_version: u32,
    snapshot: BackupManifest,
    #[serde(default)]
    photos: u64,
}

/// 选中一个换机包之后、替换之前的核对。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TransferPreview {
    pub created_at: String,
    pub app_version: String,
    pub schema_version: i64,
    pub current_schema_version: i64,
    pub coverage: BackupCoverage,
    pub table_counts: BTreeMap<String, i64>,
    pub current_table_counts: BTreeMap<String, i64>,
    pub photos: u64,
    pub has_preferences: bool,
    pub compatibility: RestoreCompatibility,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StagedTransfer {
    pub pending: PendingRestore,
    /// 包里带的界面偏好；没带就是空的。
    pub preferences: Preferences,
}

/// 换机包读不了的原因。界面各有一句话，不能都说成「文件坏了」。
#[derive(Debug)]
pub enum TransferError {
    /// 不是换机包。
    NotAPackage,
    /// 是换机包，但缺东西或校验值对不上。
    Damaged,
    /// 来自更新版本的 ZeppBridge。
    Newer,
    Other(ZeppBridgeError),
}

impl<E: Into<ZeppBridgeError>> From<E> for TransferError {
    fn from(error: E) -> Self {
        Self::Other(error.into())
    }
}

type TransferResult<T> = std::result::Result<T, TransferError>;

pub fn is_transfer_snapshot(id: &str) -> bool {
    id.starts_with(TRANSFER_PREFIX)
}

/// 删掉从换机包解出来的临时快照。别的快照一律不碰。
pub(super) fn discard_transfer_snapshot(data_dir: &Path, id: &str) {
    if is_transfer_snapshot(id) && validate_backup_id(id).is_ok() {
        let _ = std::fs::remove_file(snapshot_path(data_dir, id));
        let _ = std::fs::remove_file(manifest_path(data_dir, id));
    }
}

/// 存图文件名只会是字母、数字、`-`、`_` 加一个图片后缀；其余的既不带走也不解出来。
fn is_photo_name(name: &str) -> bool {
    let Some((stem, extension)) = name.rsplit_once('.') else {
        return false;
    };
    !stem.is_empty()
        && name.len() <= 128
        && stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        && matches!(extension, "webp" | "jpg" | "jpeg" | "png")
}

/// 要带走的存图：`(包里的名字, 磁盘路径, 字节数)`。
fn carried_files(data_dir: &Path) -> Vec<(String, PathBuf, u64)> {
    let mut files = Vec::new();
    for dir in CARRIED_DIRS {
        let Ok(entries) = std::fs::read_dir(data_dir.join(dir)) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if meta.is_file() && is_photo_name(&name) && meta.len() <= PHOTO_LIMIT {
                files.push((format!("{dir}/{name}"), entry.path(), meta.len()));
            }
        }
    }
    files.sort();
    files
}

pub fn transfer_summary(data_dir: &Path) -> Result<TransferSummary> {
    let path = database_path(data_dir);
    if !path.exists() {
        return Ok(TransferSummary::default());
    }
    let db = Database::open_read_only_any_version(path.clone())?;
    let count = |table: &str| -> i64 {
        db.conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .unwrap_or(0)
    };
    let files = carried_files(data_dir);
    let photo_bytes: u64 = files.iter().map(|(_, _, bytes)| bytes).sum();
    let photos = files
        .iter()
        .filter(|(name, _, _)| name.contains("-review."))
        .count() as u64;
    Ok(TransferSummary {
        workouts: count("workouts"),
        nights: count("sleep_sessions"),
        photos,
        bytes: std::fs::metadata(&path)?.len() + photo_bytes,
    })
}

/// 把换机包写到 `target`，返回包的字节数。
///
/// 先写到旁边的临时文件，全部写完再改名：中途断电或拔掉移动硬盘，不会留下一个
/// 看起来完整、其实打不开的包。
pub fn export_transfer(
    data_dir: &Path,
    target: &Path,
    preferences: Option<&Preferences>,
    app_version: &str,
) -> Result<u64> {
    let source_path = database_path(data_dir);
    if !source_path.exists() {
        return Err(ZeppBridgeError::DataUnavailable(
            "本机还没有数据库，没有可带走的内容".into(),
        ));
    }
    let stamp = Utc::now();
    let id = transfer_id(stamp);
    let dir = backup_dir(data_dir);
    std::fs::create_dir_all(&dir)?;
    // 快照先落在数据目录：移动硬盘上直接跑 SQLite 又慢又不可靠。后缀不是 `.db`，
    // 备份列表不会在这几秒里把它认领成一份备份。
    let snapshot = dir.join(format!("{id}.partial"));
    let staging = target.with_extension("part");

    let result = (|| -> Result<u64> {
        {
            let source = rusqlite::Connection::open(&source_path)?;
            let mut destination = rusqlite::Connection::open(&snapshot)?;
            rusqlite::backup::Backup::new(&source, &mut destination)?.run_to_completion(
                i32::MAX,
                std::time::Duration::ZERO,
                None,
            )?;
        }
        let manifest = describe_snapshot(
            &snapshot,
            &id,
            BackupKind::Manual,
            &stamp.to_rfc3339(),
            app_version,
        )?;
        if !manifest.integrity_ok {
            return Err(ZeppBridgeError::DataUnavailable(
                "生成的换机包没有通过完整性检查".into(),
            ));
        }
        let files = carried_files(data_dir);
        let header = TransferHeader {
            format: FORMAT.into(),
            format_version: FORMAT_VERSION,
            snapshot: manifest,
            photos: files
                .iter()
                .filter(|(name, _, _)| name.contains("-review."))
                .count() as u64,
        };

        let mut zip = ZipWriter::new(BufWriter::new(File::create(&staging)?));
        // 库里的原始报文本来就压过：最快一档够用，再高只是多等。
        let packed = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(1))
            .large_file(true);
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        zip.start_file(HEADER_ENTRY, packed).map_err(zip_failed)?;
        zip.write_all(&encode(&header)?)?;
        if let Some(preferences) = preferences {
            zip.start_file(PREFERENCES_ENTRY, packed)
                .map_err(zip_failed)?;
            zip.write_all(&encode(preferences)?)?;
        }
        zip.start_file(DATABASE_ENTRY, packed).map_err(zip_failed)?;
        std::io::copy(&mut BufReader::new(File::open(&snapshot)?), &mut zip)?;
        for (name, path, _) in files {
            zip.start_file(name, stored).map_err(zip_failed)?;
            std::io::copy(&mut File::open(path)?, &mut zip)?;
        }
        let file = zip
            .finish()
            .map_err(zip_failed)?
            .into_inner()
            .map_err(|error| error.into_error())?;
        file.sync_all()?;
        let bytes = file.metadata()?.len();
        drop(file);
        std::fs::rename(&staging, target)?;
        Ok(bytes)
    })();

    let _ = remove_sqlite_group(&snapshot);
    if result.is_err() {
        let _ = std::fs::remove_file(&staging);
    }
    result
}

/// 只读包里的说明，和当前库并排给用户核对。不写任何东西。
pub fn inspect_transfer(data_dir: &Path, package: &Path) -> TransferResult<TransferPreview> {
    let mut archive = open_package(package)?;
    let header = read_header(&mut archive)?;
    if archive.index_for_name(DATABASE_ENTRY).is_none() {
        return Err(TransferError::Damaged);
    }
    let current_schema_version = current_schema_version(data_dir);
    let snapshot = header.snapshot;
    let compatibility = if snapshot.schema_version > current_schema_version {
        RestoreCompatibility::FutureSchemaRefused
    } else if snapshot.schema_version == current_schema_version {
        RestoreCompatibility::SameSchema
    } else {
        RestoreCompatibility::OlderSchemaWillMigrate
    };
    Ok(TransferPreview {
        created_at: snapshot.created_at,
        app_version: snapshot.app_version,
        schema_version: snapshot.schema_version,
        current_schema_version,
        coverage: snapshot.coverage,
        table_counts: snapshot.table_counts,
        current_table_counts: current_table_counts(data_dir),
        photos: header.photos,
        has_preferences: archive.index_for_name(PREFERENCES_ENTRY).is_some(),
        compatibility,
    })
}

/// 解出快照和存图，核对校验值，再排队恢复。真正的替换在下次启动时发生。
///
/// 存图只补本机没有的：编号是随机的，同名就是同一张；取消恢复后多出来的几张图
/// 没有库里的记录指着它，不会显示。
pub fn stage_transfer(
    data_dir: &Path,
    package: &Path,
    app_version: &str,
) -> TransferResult<StagedTransfer> {
    let mut archive = open_package(package)?;
    let header = read_header(&mut archive)?;
    if header.snapshot.schema_version > current_schema_version(data_dir) {
        return Err(TransferError::Newer);
    }
    let preferences = if archive.index_for_name(PREFERENCES_ENTRY).is_some() {
        let bytes = read_small(&mut archive, PREFERENCES_ENTRY)?;
        serde_json::from_slice(&bytes).map_err(|_| TransferError::Damaged)?
    } else {
        Preferences::new()
    };

    let id = transfer_id(Utc::now());
    std::fs::create_dir_all(backup_dir(data_dir))?;
    // 解到一半的库不能叫 `.db`：备份列表会把它认领成一份备份。
    let partial = backup_dir(data_dir).join(format!("{id}.partial"));
    let staged = (|| -> TransferResult<PendingRestore> {
        extract(
            &mut archive,
            DATABASE_ENTRY,
            &partial,
            header.snapshot.bytes,
        )?;
        if file_sha256(&partial)? != header.snapshot.sha256 {
            return Err(TransferError::Damaged);
        }
        std::fs::rename(&partial, snapshot_path(data_dir, &id))?;
        // 清单从解出来的库重新算，不照抄包里写的：版本和完整性以库本身为准。
        let manifest = describe_snapshot(
            &snapshot_path(data_dir, &id),
            &id,
            BackupKind::Manual,
            &header.snapshot.created_at,
            &header.snapshot.app_version,
        )?;
        if !manifest.integrity_ok {
            return Err(TransferError::Damaged);
        }
        if manifest.schema_version > current_schema_version(data_dir) {
            return Err(TransferError::Newer);
        }
        write_manifest(data_dir, &manifest)?;
        extract_photos(&mut archive, data_dir)?;
        Ok(stage_restore(data_dir, &id, app_version)?)
    })();
    match staged {
        Ok(pending) => Ok(StagedTransfer {
            pending,
            preferences,
        }),
        Err(error) => {
            let _ = std::fs::remove_file(&partial);
            discard_transfer_snapshot(data_dir, &id);
            Err(error)
        }
    }
}

fn transfer_id(at: chrono::DateTime<Utc>) -> String {
    format!("{TRANSFER_PREFIX}{}", at.format("%Y%m%dT%H%M%S%3fZ"))
}

fn zip_failed(error: zip::result::ZipError) -> ZeppBridgeError {
    ZeppBridgeError::IoError(error.into())
}

fn encode<T: Serialize>(value: &T) -> Result<Vec<u8>> {
    serde_json::to_vec_pretty(value)
        .map_err(|error| ZeppBridgeError::ParseError(format!("无法生成换机包说明: {error}")))
}

type Package = ZipArchive<BufReader<File>>;

fn open_package(path: &Path) -> TransferResult<Package> {
    ZipArchive::new(BufReader::new(File::open(path)?)).map_err(|_| TransferError::NotAPackage)
}

fn read_header(archive: &mut Package) -> TransferResult<TransferHeader> {
    if archive.index_for_name(HEADER_ENTRY).is_none() {
        return Err(TransferError::NotAPackage);
    }
    let bytes = read_small(archive, HEADER_ENTRY)?;
    // 先只认格式名和版本：更新的格式可能加了看不懂的字段，要说「请升级」而不是「坏了」。
    let value: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|_| TransferError::NotAPackage)?;
    if value["format"] != FORMAT {
        return Err(TransferError::NotAPackage);
    }
    if value["format_version"].as_u64() > Some(u64::from(FORMAT_VERSION)) {
        return Err(TransferError::Newer);
    }
    serde_json::from_value(value).map_err(|_| TransferError::Damaged)
}

fn read_small(archive: &mut Package, name: &str) -> TransferResult<Vec<u8>> {
    let entry = archive.by_name(name).map_err(|_| TransferError::Damaged)?;
    let mut bytes = Vec::new();
    entry
        .take(SMALL_ENTRY_LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| TransferError::Damaged)?;
    if bytes.len() as u64 > SMALL_ENTRY_LIMIT {
        return Err(TransferError::Damaged);
    }
    Ok(bytes)
}

/// 解一个文件。读的那头出错算包坏了，写的那头出错（磁盘满）照实报。
fn extract(archive: &mut Package, name: &str, target: &Path, limit: u64) -> TransferResult<()> {
    let entry = archive.by_name(name).map_err(|_| TransferError::Damaged)?;
    let mut entry = entry.take(limit + 1);
    let mut out = BufWriter::new(File::create(target)?);
    let mut buffer = vec![0u8; 256 * 1024];
    let mut written = 0u64;
    loop {
        let read = entry
            .read(&mut buffer)
            .map_err(|_| TransferError::Damaged)?;
        if read == 0 {
            break;
        }
        written += read as u64;
        if written > limit {
            return Err(TransferError::Damaged);
        }
        out.write_all(&buffer[..read])?;
    }
    out.flush()?;
    Ok(())
}

fn extract_photos(archive: &mut Package, data_dir: &Path) -> TransferResult<()> {
    let names: Vec<String> = archive.file_names().map(str::to_string).collect();
    for name in names {
        let Some((dir, file)) = name.split_once('/') else {
            continue;
        };
        if !CARRIED_DIRS.contains(&dir) || !is_photo_name(file) {
            continue;
        }
        let folder = data_dir.join(dir);
        std::fs::create_dir_all(&folder)?;
        let target = folder.join(file);
        if target.exists() {
            continue;
        }
        if let Err(error) = extract(archive, &name, &target, PHOTO_LIMIT) {
            let _ = std::fs::remove_file(&target);
            return Err(error);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
