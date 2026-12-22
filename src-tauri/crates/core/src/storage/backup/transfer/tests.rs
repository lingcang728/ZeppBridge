use super::*;

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("zeppbridge-transfer-{name}"));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn library(data_dir: &Path, marker: &str) {
    let db = Database::new(database_path(data_dir)).unwrap();
    db.set_app_meta("transfer_marker", marker).unwrap();
}

fn marker(data_dir: &Path) -> Option<String> {
    Database::new(database_path(data_dir))
        .unwrap()
        .get_app_meta("transfer_marker")
        .unwrap()
}

fn photo(data_dir: &Path, name: &str, bytes: &[u8]) {
    let dir = data_dir.join("food-photos");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join(name), bytes).unwrap();
}

fn entries(package: &Path) -> Vec<String> {
    let mut names: Vec<String> = open_package(package)
        .unwrap()
        .file_names()
        .map(str::to_string)
        .collect();
    names.sort();
    names
}

/// 照原包改写一份：`change` 返回 None 就去掉那个文件。
fn rewrite(package: &Path, change: impl Fn(&str, Vec<u8>) -> Option<Vec<u8>>) -> PathBuf {
    let target = package.with_file_name("rewritten.zip");
    let mut from = open_package(package).unwrap();
    let mut to = ZipWriter::new(File::create(&target).unwrap());
    for index in 0..from.len() {
        let mut entry = from.by_index(index).unwrap();
        let name = entry.name().to_string();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        if let Some(bytes) = change(&name, bytes) {
            to.start_file(name, SimpleFileOptions::default()).unwrap();
            to.write_all(&bytes).unwrap();
        }
    }
    to.finish().unwrap();
    target
}

#[test]
fn a_package_moves_the_library_photos_and_preferences_to_another_computer() {
    let old = temp_dir("old");
    let new = temp_dir("new");
    library(&old, "from-old");
    library(&new, "from-new");
    photo(&old, "ab12-review.webp", b"review");
    photo(&old, "ab12-thumb.webp", b"thumb");
    let preferences = Preferences::from([("zeppbridge-theme".to_string(), "light".to_string())]);

    let package = old.join("move.zip");
    let bytes = export_transfer(&old, &package, Some(&preferences), "3.5.0").unwrap();
    assert_eq!(bytes, std::fs::metadata(&package).unwrap().len());
    // 导出不留临时快照，也不会在备份列表里多出一份。
    assert!(list_backups(&old).unwrap().is_empty());
    assert_eq!(std::fs::read_dir(backup_dir(&old)).unwrap().count(), 0);

    let preview = inspect_transfer(&new, &package).unwrap();
    assert_eq!(preview.compatibility, RestoreCompatibility::SameSchema);
    assert_eq!(preview.photos, 1);
    assert!(preview.has_preferences);

    let staged = stage_transfer(&new, &package, "3.5.0").unwrap();
    assert_eq!(staged.preferences, preferences);
    assert_eq!(marker(&new).as_deref(), Some("from-new"), "重启之前不动库");

    let outcome = apply_pending_restore(&new).unwrap();
    assert!(outcome.succeeded, "{}", outcome.message);
    assert_eq!(marker(&new).as_deref(), Some("from-old"));
    assert_eq!(
        std::fs::read(new.join("food-photos").join("ab12-review.webp")).unwrap(),
        b"review"
    );
    // 换入后只剩回滚点，包里解出来的那份已经清掉。
    let left = list_backups(&new).unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].kind, BackupKind::PreRestore);
}

#[test]
fn only_the_allow_list_ever_leaves_the_computer() {
    let dir = temp_dir("allow-list");
    library(&dir, "x");
    for name in ["credentials.json", "official.json", "devices.json"] {
        std::fs::write(dir.join(name), b"secret").unwrap();
    }
    photo(&dir, "ab12-review.webp", b"review");
    photo(&dir, "notes.txt", b"not a photo");
    let package = dir.join("move.zip");
    export_transfer(&dir, &package, None, "3.5.0").unwrap();
    assert_eq!(
        entries(&package),
        ["food-photos/ab12-review.webp", "transfer.json", "zepp.db"]
    );
    assert!(
        !inspect_transfer(&dir, &package).unwrap().has_preferences,
        "没勾选就不写偏好"
    );
}

#[test]
fn a_damaged_foreign_or_newer_package_is_refused_and_leaves_nothing_behind() {
    let dir = temp_dir("refused");
    library(&dir, "mine");
    let package = dir.join("move.zip");
    export_transfer(&dir, &package, None, "3.5.0").unwrap();

    let foreign = dir.join("foreign.zip");
    std::fs::write(&foreign, b"not a zip").unwrap();
    assert!(matches!(
        inspect_transfer(&dir, &foreign),
        Err(TransferError::NotAPackage)
    ));

    let tampered = rewrite(&package, |name, mut bytes| {
        if name == DATABASE_ENTRY {
            let last = bytes.len() - 1;
            bytes[last] ^= 0xff;
        }
        Some(bytes)
    });
    assert!(matches!(
        stage_transfer(&dir, &tampered, "3.5.0"),
        Err(TransferError::Damaged)
    ));

    let missing = rewrite(&package, |name, bytes| {
        (name != DATABASE_ENTRY).then_some(bytes)
    });
    assert!(matches!(
        inspect_transfer(&dir, &missing),
        Err(TransferError::Damaged)
    ));

    let newer = rewrite(&package, |name, bytes| {
        if name != HEADER_ENTRY {
            return Some(bytes);
        }
        let mut header: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        header["format_version"] = 99.into();
        Some(serde_json::to_vec(&header).unwrap())
    });
    assert!(matches!(
        inspect_transfer(&dir, &newer),
        Err(TransferError::Newer)
    ));

    assert!(pending_restore(&dir).is_none());
    assert!(list_backups(&dir).unwrap().is_empty());
    assert_eq!(marker(&dir).as_deref(), Some("mine"));
}

#[test]
fn a_package_cannot_write_outside_the_photo_folder_or_replace_a_photo() {
    let dir = temp_dir("escape");
    library(&dir, "x");
    photo(&dir, "ab12-review.webp", b"from package");
    let package = dir.join("move.zip");
    export_transfer(&dir, &package, None, "3.5.0").unwrap();
    let hostile = dir.join("hostile.zip");
    {
        let mut from = open_package(&package).unwrap();
        let mut to = ZipWriter::new(File::create(&hostile).unwrap());
        for index in 0..from.len() {
            to.raw_copy_file(from.by_index_raw(index).unwrap()).unwrap();
        }
        for name in [
            "food-photos/../escaped.webp",
            "food-photos/deep/x.webp",
            "food-photos/run.exe",
            "official.json",
        ] {
            to.start_file(name, SimpleFileOptions::default()).unwrap();
            to.write_all(b"bad").unwrap();
        }
        to.finish().unwrap();
    }
    photo(&dir, "ab12-review.webp", b"already here");
    stage_transfer(&dir, &hostile, "3.5.0").unwrap();
    assert!(!dir.join("escaped.webp").exists());
    assert!(!dir.join("official.json").exists());
    let kept: Vec<_> = std::fs::read_dir(dir.join("food-photos"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(kept, ["ab12-review.webp"]);
    assert_eq!(
        std::fs::read(dir.join("food-photos").join("ab12-review.webp")).unwrap(),
        b"already here"
    );
}

#[test]
fn cancelling_removes_the_unpacked_snapshot_but_keeps_the_rollback() {
    let dir = temp_dir("cancel");
    library(&dir, "x");
    let package = dir.join("move.zip");
    export_transfer(&dir, &package, None, "3.5.0").unwrap();
    stage_transfer(&dir, &package, "3.5.0").unwrap();
    assert_eq!(list_backups(&dir).unwrap().len(), 2);
    cancel_pending_restore(&dir).unwrap();
    let left = list_backups(&dir).unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].kind, BackupKind::PreRestore);
}
