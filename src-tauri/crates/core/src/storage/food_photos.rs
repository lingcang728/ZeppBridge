//! 饮食配图：每批最多一张，存两份——256px 的缩略图给界面看，长边 1280px 的核对图只给 AI 核对用。
//!
//! 缩放和重新编码在界面里做（画到画布上再编码，拍摄信息本来就带不过来）；这里不信任它，落盘前
//! 再把容器拆开重写一遍，EXIF、XMP、注释这些元数据块一律丢掉：手机照片的 EXIF 里可能有定位。
//! 不是 WebP / JPEG、尺寸或体积超限的不收。
//!
//! 文件在数据目录的 `food-photos/`（`<编号>-thumb.<格式>`、`<编号>-review.<格式>`），库里只有编号和
//! 尺寸。跟着批次走，撤销时一起删。备份、换机要带图片的，带上这个目录就行。

use super::Database;
use crate::models::error::Result;
use crate::models::ZeppBridgeError;
use base64::Engine as _;
use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::path::{Path, PathBuf};

/// 数据目录里放图的文件夹。
pub const FOOD_PHOTO_DIR: &str = "food-photos";

/// 两份各自的长边上限（像素）与体积上限。
pub const THUMB_EDGE: u32 = 256;
pub const REVIEW_EDGE: u32 = 1280;
const THUMB_BYTES: usize = 200 * 1024;
const REVIEW_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhotoKind {
    Thumb,
    Review,
}

impl PhotoKind {
    fn suffix(self) -> &'static str {
        match self {
            Self::Thumb => "thumb",
            Self::Review => "review",
        }
    }

    fn limits(self) -> (u32, usize) {
        match self {
            Self::Thumb => (THUMB_EDGE, THUMB_BYTES),
            Self::Review => (REVIEW_EDGE, REVIEW_BYTES),
        }
    }
}

/// 已经写进数据目录、还没登记进库的一张图。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredPhoto {
    pub id: String,
    pub format: &'static str,
    pub width: u32,
    pub height: u32,
    /// 核对图的字节数。
    pub bytes: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoodPhoto {
    pub id: String,
    pub mime: &'static str,
    pub width: u32,
    pub height: u32,
}

/// 去掉元数据之后的图。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleanImage {
    pub bytes: Vec<u8>,
    pub format: &'static str,
    pub width: u32,
    pub height: u32,
}

/// 图在前端、MCP 和这里之间走 base64。
pub fn encode_base64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// 解不开就当成读不了的图。
pub fn decode_base64(text: &str) -> Result<Vec<u8>> {
    if text.len() > REVIEW_BYTES * 4 / 3 + 8 {
        return Err(rejected());
    }
    base64::engine::general_purpose::STANDARD
        .decode(text)
        .map_err(|_| rejected())
}

fn rejected() -> ZeppBridgeError {
    ZeppBridgeError::ConfigError("这张图片读不了，换一张 JPEG、PNG 或 WebP".into())
}

fn mime(format: &str) -> &'static str {
    if format == "jpg" {
        "image/jpeg"
    } else {
        "image/webp"
    }
}

fn u24(bytes: &[u8]) -> u32 {
    u32::from(bytes[0]) | u32::from(bytes[1]) << 8 | u32::from(bytes[2]) << 16
}

/// WebP：只留画面和颜色，`EXIF` / `XMP ` 和不认识的块丢掉，`VP8X` 里对应的标志一起清零。
fn clean_webp(bytes: &[u8]) -> Option<CleanImage> {
    if bytes.len() < 20 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(b"RIFF\0\0\0\0WEBP");
    let mut size: Option<(u32, u32)> = None;
    let mut painted = false;
    let mut at = 12;
    while at + 8 <= bytes.len() {
        let tag = &bytes[at..at + 4];
        let len = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().ok()?) as usize;
        let body = bytes.get(at + 8..(at + 8).checked_add(len)?)?;
        let mut keep = body.to_vec();
        match tag {
            b"VP8X" => {
                if len < 10 {
                    return None;
                }
                // 位 2 = XMP，位 3 = EXIF，位 1 = 动图（动图块不留）。
                keep[0] &= !0b0000_1110;
                size = Some((u24(&body[4..7]) + 1, u24(&body[7..10]) + 1));
            }
            b"VP8 " => {
                if len < 10 || body[3..6] != [0x9d, 0x01, 0x2a] {
                    return None;
                }
                let edge =
                    |i: usize| u32::from(u16::from_le_bytes([body[i], body[i + 1]]) & 0x3fff);
                size.get_or_insert((edge(6), edge(8)));
                painted = true;
            }
            b"VP8L" => {
                if len < 5 || body[0] != 0x2f {
                    return None;
                }
                let bits = u32::from_le_bytes(body[1..5].try_into().ok()?);
                size.get_or_insert(((bits & 0x3fff) + 1, (bits >> 14 & 0x3fff) + 1));
                painted = true;
            }
            b"ALPH" | b"ICCP" => {}
            _ => keep.clear(),
        }
        if !keep.is_empty() {
            out.extend_from_slice(tag);
            out.extend_from_slice(&(len as u32).to_le_bytes());
            out.extend_from_slice(&keep);
            if len % 2 == 1 {
                out.push(0);
            }
        }
        at += 8 + len + len % 2;
    }
    let riff = (out.len() - 8) as u32;
    out[4..8].copy_from_slice(&riff.to_le_bytes());
    let (width, height) = size.filter(|_| painted)?;
    Some(CleanImage {
        bytes: out,
        format: "webp",
        width,
        height,
    })
}

/// JPEG：`APP1`–`APP15`（EXIF、XMP、厂商私货）和注释丢掉；`APP2` 的色彩描述、`APP14` 的 Adobe
/// 颜色变换留着，丢了颜色会变。
fn clean_jpeg(bytes: &[u8]) -> Option<CleanImage> {
    if bytes.len() < 4 || bytes[..2] != [0xff, 0xd8] {
        return None;
    }
    let mut out = vec![0xff, 0xd8];
    let mut size = None;
    let mut at = 2;
    loop {
        if *bytes.get(at)? != 0xff {
            return None;
        }
        let marker = *bytes.get(at + 1)?;
        if marker == 0xff {
            at += 1;
            continue;
        }
        let len = u16::from_be_bytes([*bytes.get(at + 2)?, *bytes.get(at + 3)?]) as usize;
        let segment = bytes.get(at..at + 2 + len)?;
        let body = segment.get(4..)?;
        let metadata = match marker {
            0xe2 => !body.starts_with(b"ICC_PROFILE\0"),
            0xee => !body.starts_with(b"Adobe"),
            0xe1..=0xef | 0xfe => true,
            _ => false,
        };
        if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
            let edge = |i: usize| {
                Some(u32::from(u16::from_be_bytes([
                    *body.get(i)?,
                    *body.get(i + 1)?,
                ])))
            };
            size = Some((edge(3)?, edge(1)?));
        }
        if !metadata {
            out.extend_from_slice(segment);
        }
        at += 2 + len;
        if marker == 0xda {
            // 扫描数据到第一个结束标记为止；结束标记后面跟着的东西（有的手机塞第二张图）不要。
            let rest = bytes.get(at..)?;
            // 扫描数据里的 0xFF 都带着 0x00 填充，所以 `FF D9` 只会是结束。
            let end = rest.windows(2).position(|pair| pair == [0xff, 0xd9])? + 2;
            out.extend_from_slice(&rest[..end]);
            break;
        }
    }
    let (width, height) = size?;
    Some(CleanImage {
        bytes: out,
        format: "jpg",
        width,
        height,
    })
}

/// 查格式、尺寸、体积，并去掉元数据。
pub fn clean_image(bytes: &[u8], kind: PhotoKind) -> Result<CleanImage> {
    let (edge, max_bytes) = kind.limits();
    if bytes.len() > max_bytes {
        return Err(rejected());
    }
    clean_webp(bytes)
        .or_else(|| clean_jpeg(bytes))
        .filter(|image| {
            image.width > 0 && image.height > 0 && image.width.max(image.height) <= edge
        })
        .ok_or_else(rejected)
}

fn photo_file(data_dir: &Path, id: &str, format: &str, kind: PhotoKind) -> PathBuf {
    data_dir
        .join(FOOD_PHOTO_DIR)
        .join(format!("{id}-{}.{format}", kind.suffix()))
}

/// 两份都去掉元数据写进数据目录。登记进库失败时用 [`remove_photo_files`] 收走。
pub fn store_photo(data_dir: &Path, thumb: &[u8], review: &[u8]) -> Result<StoredPhoto> {
    let thumb = clean_image(thumb, PhotoKind::Thumb)?;
    let review = clean_image(review, PhotoKind::Review)?;
    if thumb.format != review.format {
        return Err(rejected());
    }
    let mut random = [0u8; 12];
    getrandom::getrandom(&mut random)
        .map_err(|error| ZeppBridgeError::ConfigError(format!("取不到随机数: {error}")))?;
    let id = hex::encode(random);
    std::fs::create_dir_all(data_dir.join(FOOD_PHOTO_DIR))?;
    let written = [(&thumb, PhotoKind::Thumb), (&review, PhotoKind::Review)]
        .into_iter()
        .try_for_each(|(image, kind)| {
            std::fs::write(photo_file(data_dir, &id, image.format, kind), &image.bytes)
        });
    if let Err(error) = written {
        remove_photo_files(data_dir, std::slice::from_ref(&id));
        return Err(error.into());
    }
    Ok(StoredPhoto {
        id,
        format: review.format,
        width: review.width,
        height: review.height,
        bytes: review.bytes.len(),
    })
}

/// 删掉这些图的两份文件。删不掉只记一笔：库里已经没有它了。
pub fn remove_photo_files(data_dir: &Path, ids: &[String]) {
    for id in ids {
        for format in ["webp", "jpg"] {
            for kind in [PhotoKind::Thumb, PhotoKind::Review] {
                match std::fs::remove_file(photo_file(data_dir, id, format, kind)) {
                    Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                        tracing::warn!("饮食配图没删掉: {error}");
                    }
                    _ => {}
                }
            }
        }
    }
}

impl Database {
    pub(super) fn insert_food_photo(
        &self,
        batch_id: i64,
        photo: &StoredPhoto,
        now: DateTime<Utc>,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO food_photos(id, import_batch_id, format, width, height, bytes, created_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                photo.id,
                batch_id,
                photo.format,
                photo.width,
                photo.height,
                photo.bytes as i64,
                now.to_rfc3339()
            ],
        )?;
        Ok(())
    }

    /// 从库里去掉一批的图，返回它的编号（文件由调用方在提交之后删）。
    pub(super) fn drop_food_photo(&self, batch_id: i64) -> Result<Vec<String>> {
        let ids: Vec<String> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id FROM food_photos WHERE import_batch_id = ?1")?;
            let rows = stmt.query_map([batch_id], |row| row.get(0))?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        self.conn.execute(
            "DELETE FROM food_photos WHERE import_batch_id = ?1",
            [batch_id],
        )?;
        Ok(ids)
    }

    /// 一张图的文件在哪。登记过但文件不在了（比如只恢复了数据库）为 `None`。
    pub fn food_photo_file(
        &self,
        id: &str,
        kind: PhotoKind,
    ) -> Result<Option<(PathBuf, FoodPhoto)>> {
        let row: Option<(String, u32, u32)> = self
            .conn
            .query_row(
                "SELECT format, width, height FROM food_photos WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        let (Some((format, width, height)), Some(dir)) = (row, self.data_dir()) else {
            return Ok(None);
        };
        let path = photo_file(&dir, id, &format, kind);
        Ok(path.is_file().then(|| {
            (
                path,
                FoodPhoto {
                    id: id.to_string(),
                    mime: mime(&format),
                    width,
                    height,
                },
            )
        }))
    }
}
