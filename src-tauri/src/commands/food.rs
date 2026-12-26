//! 记一餐：自己记的饮食、照片、条码查询、交给 AI 核对。
//!
//! 应用不向任何模型发请求：交给 AI 只是把提示词和图放进剪贴板，用户自己去粘。唯一会联网的是
//! [`food_barcode_lookup`]，用户点了「查询」才发，发出去的只有条码。

use crate::app_state::AppState;
use crate::clipboard_files::{self, ClipboardError};
use crate::commands::{spawn_independent_read, spawn_independent_write};
use crate::ipc_error::AppError;
use chrono::{Local, NaiveDate, Utc};
use std::path::Path;
use zeppbridge_core::food_lookup;
use zeppbridge_core::storage::food_local::{
    FoodEntryInput, FoodProfile, FoodQuickList, FoodRejected, FoodSaved,
};
use zeppbridge_core::storage::food_photos::{
    clean_image, decode_base64, encode_base64, remove_photo_files, store_photo, PhotoKind,
};
use zeppbridge_core::storage::food_products::FoodProduct;
use zeppbridge_core::storage::write_lock::WritePurpose;
use zeppbridge_core::storage::FoodDay;

/// 提示词的上限：应用自己写的那份只有几 KB。
const MAX_PROMPT_BYTES: usize = 64 * 1024;

fn rejected(why: FoodRejected) -> AppError {
    AppError::new(why.code(), why.message())
}

fn unreadable_photo() -> AppError {
    AppError::new("err.food.photo", "这张图片读不了，换一张 JPEG、PNG 或 WebP")
}

fn day(date: &str) -> Result<NaiveDate, AppError> {
    NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| rejected(FoodRejected::Time))
}

/// 某一天吃了什么：Zepp 的和自己记的，隐藏的也在里面。
#[tauri::command]
pub async fn food_day(
    state: tauri::State<'_, AppState>,
    date: String,
) -> std::result::Result<FoodDay, AppError> {
    let date = day(&date)?;
    spawn_independent_read(state.data_dir.clone(), move |db| db.food_day(date)).await
}

/// 界面压好的两份图（base64，不带 `data:` 前缀）。
#[derive(Debug, Clone, serde::Deserialize)]
pub struct FoodPhotoInput {
    pub thumb: String,
    pub review: String,
}

/// 保存一餐（一次确认的几样是一批，可以整批撤销）。
#[tauri::command]
pub async fn food_save(
    state: tauri::State<'_, AppState>,
    entries: Vec<FoodEntryInput>,
    photo: Option<FoodPhotoInput>,
) -> std::result::Result<FoodSaved, AppError> {
    let data_dir = state.data_dir.clone();
    // 图先落盘再登记；没登记成的收走，不留没人认领的文件。
    let stored = match photo {
        None => None,
        Some(photo) => {
            let thumb = decode_base64(&photo.thumb).map_err(|_| unreadable_photo())?;
            let review = decode_base64(&photo.review).map_err(|_| unreadable_photo())?;
            for (bytes, kind) in [(&thumb, PhotoKind::Thumb), (&review, PhotoKind::Review)] {
                clean_image(bytes, kind).map_err(|_| unreadable_photo())?;
            }
            Some(store_photo(&data_dir, &thumb, &review)?)
        }
    };
    let photo_id = stored.as_ref().map(|photo| photo.id.clone());
    let outcome = spawn_independent_write(data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.save_food_entries(&entries, stored.as_ref(), Utc::now())
    })
    .await;
    let saved = outcome.and_then(|outcome| outcome.map_err(rejected));
    match (&saved, photo_id) {
        (Err(_), Some(id)) => remove_photo_files(&data_dir, &[id]),
        (Ok(_), _) => clear_handoff(&data_dir),
        _ => {}
    }
    saved
}

/// 改一条。返回它还在不在。
#[tauri::command]
pub async fn food_update(
    state: tauri::State<'_, AppState>,
    id: i64,
    entry: FoodEntryInput,
) -> std::result::Result<bool, AppError> {
    let outcome =
        spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
            db.update_food_entry(id, &entry, Utc::now())
        })
        .await?;
    outcome.map(|found| found.is_some()).map_err(rejected)
}

/// 删一条自己记的。这一批的最后一条走了，图也跟着走。
#[tauri::command]
pub async fn food_delete(
    state: tauri::State<'_, AppState>,
    id: i64,
) -> std::result::Result<bool, AppError> {
    let photos =
        spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
            db.delete_food_entry(id, Utc::now())
        })
        .await?;
    remove_photo_files(&state.data_dir, photos.as_deref().unwrap_or_default());
    Ok(photos.is_some())
}

/// 撤销刚保存的那一批。
#[tauri::command]
pub async fn food_undo_batch(
    state: tauri::State<'_, AppState>,
    batch_id: i64,
) -> std::result::Result<bool, AppError> {
    let photos =
        spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
            db.undo_food_batch(batch_id, Utc::now())
        })
        .await?;
    remove_photo_files(&state.data_dir, photos.as_deref().unwrap_or_default());
    Ok(photos.is_some())
}

/// 把重复的一条从列表和合计里拿掉，或者放回来。
#[tauri::command]
pub async fn food_set_hidden(
    state: tauri::State<'_, AppState>,
    date: String,
    key: String,
    hidden: bool,
) -> std::result::Result<bool, AppError> {
    let date = day(&date)?;
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.set_food_hidden(date, &key, hidden)
    })
    .await
}

#[tauri::command]
pub async fn food_quick_list(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<FoodQuickList, AppError> {
    spawn_independent_read(state.data_dir.clone(), move |db| {
        db.food_quick_list(Local::now().date_naive())
    })
    .await
}

#[tauri::command]
pub async fn food_favorite_save(
    state: tauri::State<'_, AppState>,
    profile: FoodProfile,
) -> std::result::Result<i64, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.save_food_favorite(&profile, Utc::now())
    })
    .await?
    .map_err(rejected)
}

#[tauri::command]
pub async fn food_favorite_delete(
    state: tauri::State<'_, AppState>,
    id: i64,
) -> std::result::Result<bool, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.delete_food_favorite(id)
    })
    .await
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct FoodPhotoData {
    pub mime: &'static str,
    pub data: String,
}

/// 一张存好的图。文件不在了（只恢复了数据库）为空。
#[tauri::command]
pub async fn food_photo(
    state: tauri::State<'_, AppState>,
    id: String,
    review: bool,
) -> std::result::Result<Option<FoodPhotoData>, AppError> {
    let kind = if review {
        PhotoKind::Review
    } else {
        PhotoKind::Thumb
    };
    spawn_independent_read(state.data_dir.clone(), move |db| {
        let Some((path, photo)) = db.food_photo_file(&id, kind)? else {
            return Ok(None);
        };
        Ok(Some(FoodPhotoData {
            mime: photo.mime,
            data: encode_base64(&std::fs::read(path)?),
        }))
    })
    .await
}

/// 这个条码自己以前记过没有；只读本机。
#[tauri::command]
pub async fn food_known_barcode(
    state: tauri::State<'_, AppState>,
    barcode: String,
) -> std::result::Result<Option<FoodProfile>, AppError> {
    spawn_independent_read(state.data_dir.clone(), move |db| {
        db.known_food_barcode(barcode.trim())
    })
    .await
}

/// 按条码查一次商品。查过的留在本机，再查同一个不联网。
#[tauri::command]
pub async fn food_barcode_lookup(
    state: tauri::State<'_, AppState>,
    barcode: String,
) -> std::result::Result<FoodProduct, AppError> {
    let barcode = barcode.trim().to_string();
    let code = barcode.clone();
    let cached = spawn_independent_read(state.data_dir.clone(), move |db| {
        db.cached_food_product(&code)
    })
    .await?;
    if let Some(product) = cached {
        return Ok(product);
    }
    let product = food_lookup::lookup(&barcode)
        .await
        .map_err(|error| AppError::new(error.code(), error.message()))?;
    let copy = product.clone();
    // 记不进缓存不影响这一次的结果，下次再查就是了。
    let _ = spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.cache_food_product(&copy, Utc::now())
    })
    .await;
    Ok(product)
}

fn handoff_dir(data_dir: &Path) -> std::path::PathBuf {
    data_dir.join("exports").join("food-handoff")
}

/// 交接用的那两个文件只活到下一次交接或保存。
fn clear_handoff(data_dir: &Path) {
    let _ = std::fs::remove_dir_all(handoff_dir(data_dir));
}

/// 提示词和图一起以「文件」放进剪贴板，用户在自己的 AI 里按一次粘贴。
///
/// 图给新截的（`review`，还没保存），或者已经存着的那张（`photo_id`）。
#[tauri::command]
pub async fn food_handoff_copy(
    state: tauri::State<'_, AppState>,
    prompt: String,
    review: Option<String>,
    photo_id: Option<String>,
) -> std::result::Result<(), AppError> {
    if prompt.trim().is_empty() || prompt.len() > MAX_PROMPT_BYTES {
        return Err(AppError::new("err.ai_handoff.file", "找不到要交出去的文件"));
    }
    let image = match (review, photo_id) {
        (Some(review), _) => decode_base64(&review).map_err(|_| unreadable_photo())?,
        (None, Some(id)) => spawn_independent_read(state.data_dir.clone(), move |db| {
            let file = db.food_photo_file(&id, PhotoKind::Review)?;
            Ok(file.map(|(path, _)| std::fs::read(path)).transpose()?)
        })
        .await?
        .ok_or_else(unreadable_photo)?,
        (None, None) => return Err(unreadable_photo()),
    };
    let image = clean_image(&image, PhotoKind::Review).map_err(|_| unreadable_photo())?;
    let dir = handoff_dir(&state.data_dir);
    clear_handoff(&state.data_dir);
    let prompt_path = dir.join("zeppbridge-meal.md");
    let image_path = dir.join(format!("meal.{}", image.format));
    std::fs::create_dir_all(&dir)
        .and_then(|_| std::fs::write(&prompt_path, prompt))
        .and_then(|_| std::fs::write(&image_path, &image.bytes))
        .map_err(|error| AppError::from(zeppbridge_core::models::ZeppBridgeError::from(error)))?;
    clipboard_files::copy_files(&[prompt_path.as_path(), image_path.as_path()]).map_err(|error| {
        match error {
            ClipboardError::Unsupported => AppError::new(
                "err.ai_handoff.unsupported",
                "这个系统上还不能把文件放进剪贴板",
            ),
            ClipboardError::Busy => AppError::new(
                "err.ai_handoff.clipboard",
                "剪贴板正被别的程序占用，稍后再试",
            ),
        }
    })
}
