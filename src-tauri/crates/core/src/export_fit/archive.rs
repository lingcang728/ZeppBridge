//! 全部运动一次打包成 zip，一次运动一个 `.fit`。
//!
//! 按时段的导出有一年上限，而且会把整段的逐秒序列一次读进内存；换平台要带走的是
//! 好几年的运动，所以这里逐条读、逐条编码、边写边放。用户在本机隐藏的运动不带。

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

use super::*;
use crate::models::error::{Result, ZeppBridgeError};
use crate::models::types::{ExportDetail, ExportScope, ExportSelection};
use crate::storage::Database;

/// 一次打包的结果。三个数加起来等于本机看得见的运动总数。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
pub struct FitArchive {
    /// 写进 zip 的文件数。
    pub exported: usize,
    /// 本机没有逐秒明细、也没有力量组，写不出 FIT 的运动。
    pub without_detail: usize,
    /// 有明细但这一条转换失败的运动，不拦其余的。
    pub failed: usize,
}

fn zip_error(error: zip::result::ZipError) -> ZeppBridgeError {
    match error {
        zip::result::ZipError::Io(error) => ZeppBridgeError::IoError(error),
        other => ZeppBridgeError::IoError(std::io::Error::other(other)),
    }
}

/// 把本机全部可见运动写成 `path` 这个 zip。`progress` 每处理完一条收到 `(已处理, 总数)`。
///
/// 先写同目录的临时文件，成功才改名：中途出错不会留下半个 zip，也不会弄坏同名的旧文件。
/// 一条都写不出来时不产出文件，`exported` 为 0。
pub fn write_fit_archive(
    db: &Database,
    path: &Path,
    progress: impl FnMut(usize, usize),
) -> Result<FitArchive> {
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("fit.zip");
    let temp = path.with_file_name(format!(
        ".{name}.tmp-{}-{}",
        std::process::id(),
        crate::unique_suffix()
    ));
    let result = write_entries(db, &temp, progress).and_then(|archive| {
        if archive.exported > 0 {
            std::fs::rename(&temp, path)?;
        }
        Ok(archive)
    });
    if !matches!(&result, Ok(archive) if archive.exported > 0) {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

fn write_entries(
    db: &Database,
    temp: &Path,
    mut progress: impl FnMut(usize, usize),
) -> Result<FitArchive> {
    let ids = db.visible_workout_ids()?;
    let mut zip = zip::ZipWriter::new(BufWriter::new(File::create(temp)?));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    let mut used_names = BTreeMap::new();
    let mut archive = FitArchive::default();

    for (index, workout_id) in ids.iter().enumerate() {
        let selection = ExportSelection {
            scope: Some(ExportScope::Workout {
                workout_id: workout_id.clone(),
            }),
            start_date: None,
            end_date: None,
            data_types: vec!["workouts".to_owned()],
            detail: ExportDetail::Full,
            include_hidden: false,
        };
        match db.build_ai_export_value(&selection) {
            Ok((export, _)) => match encode_workout(&export["data"]["workouts"][0]) {
                Ok(Some((bytes, _))) => {
                    let name = unique_file_name(
                        &mut used_names,
                        file_name_for(&export["data"]["workouts"][0]),
                    );
                    zip.start_file(name, options).map_err(zip_error)?;
                    zip.write_all(&bytes)?;
                    archive.exported += 1;
                }
                Ok(None) => archive.without_detail += 1,
                Err(_) => archive.failed += 1,
            },
            // 库读不了是整件事失败；单独一条数据坏了只算它自己。
            Err(error @ ZeppBridgeError::DatabaseError(_)) => return Err(error),
            Err(_) => archive.failed += 1,
        }
        progress(index + 1, ids.len());
    }

    let mut file = zip.finish().map_err(zip_error)?;
    file.flush()?;
    file.get_ref().sync_all()?;
    Ok(archive)
}
