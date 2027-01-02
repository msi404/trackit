use super::{Jira, number, valid_key};
use crate::{
    application::workspace::Cache,
    error::{AppError, Result},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{
    DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits, codecs::jpeg::JpegEncoder,
};
use imagesize::ImageType;
use reqwest::{Response, StatusCode};
use std::io::Cursor;

const MAX_SOURCE_BYTES: usize = 64 * 1024 * 1024;
const MAX_PREVIEW_BYTES: usize = 10 * 1024 * 1024;
const MAX_PREVIEW_PIXELS: usize = 32_000_000;
const PREVIEW_EDGE: u32 = 4096;

#[derive(Debug, PartialEq, serde::Serialize)]
pub struct ImagePreview {
    pub src: String,
    pub reduced: bool,
}

impl Jira {
    /// Only fetch images listed on a saved ticket or a scope-checked story in this session.
    /// Never use a download URL from the webview or an attachment's metadata.
    pub async fn preview_attachment(
        &self,
        cache: &Cache,
        key: &str,
        id: &str,
    ) -> Result<ImagePreview> {
        if cache.site != self.auth.site || cache.account_id != self.account_id {
            return Err(AppError::Disconnected);
        }
        let numeric_id = number(id)?;
        let in_story = self
            .planning_images
            .get(key)
            .is_some_and(|story| story.contains(cache, id));
        if !valid_key(key)
            || (!in_story
                && !cache
                    .snapshots
                    .iter()
                    .flat_map(|s| &s.issues)
                    .filter(|issue| issue.key == key)
                    .filter_map(|issue| issue.details.as_ref()?.attachments.as_ref())
                    .flatten()
                    .any(|file| file.image && file.id == id))
        {
            return Err(AppError::NotFound);
        }
        match self.original_preview(numeric_id).await {
            Ok(preview) => return Ok(preview),
            Err(AppError::ImageTooLarge) => {}
            Err(error) => return Err(error),
        }

        // Some sites supply only a small thumbnail, regardless of the requested size.
        let src = match self.thumbnail(numeric_id, "2048").await {
            Err(AppError::ImageTooLarge) => self.thumbnail(numeric_id, "1024").await?,
            result => result?,
        };
        Ok(ImagePreview { src, reduced: true })
    }

    async fn original_preview(&self, id: u64) -> Result<ImagePreview> {
        let response = self
            .attachment_request("content", id)
            .send()
            .await
            .map_err(|_| AppError::Network)?;
        let bytes = bounded_bytes(response, MAX_SOURCE_BYTES).await?;
        tokio::task::spawn_blocking(move || render_preview(&bytes))
            .await
            .map_err(|_| AppError::UnsupportedImage)?
    }

    fn attachment_request(&self, resource: &str, id: u64) -> reqwest::RequestBuilder {
        self.http
            .get(format!("{}/attachment/{resource}/{id}", self.base))
            .query(&[("redirect", "false")])
            .basic_auth(&self.auth.email, Some(&self.auth.token))
    }

    async fn thumbnail(&self, id: u64, size: &str) -> Result<String> {
        let response = self
            .attachment_request("thumbnail", id)
            .query(&[
                ("width", size),
                ("height", size),
                ("fallbackToDefault", "false"),
            ])
            .send()
            .await
            .map_err(|_| AppError::Network)?;
        if response.status() == StatusCode::NOT_FOUND {
            return Err(AppError::NoThumbnail);
        }
        raster_url(response, MAX_PREVIEW_BYTES).await
    }
}

fn render_preview(bytes: &[u8]) -> Result<ImagePreview> {
    match data_url(bytes) {
        Ok(src) => {
            return Ok(ImagePreview {
                src,
                reduced: false,
            });
        }
        Err(AppError::ImageTooLarge) => {}
        Err(error) => return Err(error),
    }

    // Decode only originals that cannot go straight to the webview. Check the
    // decoder's own allocation estimate before allocating the pixel buffer.
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| AppError::ImageTooLarge)?;
    let prefer_png = reader.format() == Some(ImageFormat::Png);
    const MAX_DECODED_BYTES: u64 = 320 * 1024 * 1024;
    let mut limits = Limits::default();
    limits.max_alloc = Some(MAX_DECODED_BYTES);
    limits.max_image_width = Some(65536);
    limits.max_image_height = Some(65536);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| AppError::ImageTooLarge)?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > 80_000_000
        || decoder.total_bytes() > MAX_DECODED_BYTES
    {
        return Err(AppError::ImageTooLarge);
    }
    let orientation = decoder.orientation().ok();
    let original = DynamicImage::from_decoder(decoder).map_err(|_| AppError::ImageTooLarge)?;
    let mut preview = if width.max(height) > PREVIEW_EDGE {
        let scaled = original.thumbnail(PREVIEW_EDGE, PREVIEW_EDGE);
        drop(original);
        scaled
    } else {
        original
    };
    if let Some(orientation) = orientation {
        preview.apply_orientation(orientation);
    }
    // Keep text and transparency lossless when the resized PNG fits the IPC budget.
    if prefer_png || preview.color().has_alpha() {
        let mut buffer = vec![0; MAX_PREVIEW_BYTES];
        let mut cursor = Cursor::new(buffer.as_mut_slice());
        if preview.write_to(&mut cursor, ImageFormat::Png).is_ok() {
            let len = cursor.position() as usize;
            return Ok(ImagePreview {
                src: data_url(&buffer[..len])?,
                reduced: true,
            });
        }
    }
    let mut encoded = Vec::new();
    JpegEncoder::new_with_quality(&mut encoded, 94)
        .encode_image(&preview.into_rgb8())
        .map_err(|_| AppError::ImageTooLarge)?;
    Ok(ImagePreview {
        src: data_url(&encoded)?,
        reduced: true,
    })
}

#[test]
fn large_screenshot_generates_a_readable_local_preview() {
    use image::{
        ExtendedColorType, ImageEncoder,
        codecs::png::{CompressionType, FilterType, PngEncoder},
    };
    let mut source = Vec::new();
    PngEncoder::new_with_quality(
        &mut source,
        CompressionType::Uncompressed,
        FilterType::NoFilter,
    )
    .write_image(
        &vec![200; 5120 * 1024 * 3],
        5120,
        1024,
        ExtendedColorType::Rgb8,
    )
    .unwrap();
    assert!(source.len() > MAX_PREVIEW_BYTES);
    let preview = render_preview(&source).unwrap();
    assert!(preview.reduced);
    let bytes = STANDARD
        .decode(preview.src.strip_prefix("data:image/png;base64,").unwrap())
        .unwrap();
    assert!(bytes.len() <= MAX_PREVIEW_BYTES);
    let size = imagesize::blob_size(&bytes).unwrap();
    assert_eq!((size.width, size.height), (4096, 819));
}

pub(super) async fn raster_url(response: Response, limit: usize) -> Result<String> {
    data_url(&bounded_bytes(response, limit).await?)
}

async fn bounded_bytes(mut response: Response, limit: usize) -> Result<Vec<u8>> {
    match response.status() {
        StatusCode::OK => {}
        StatusCode::UNAUTHORIZED => return Err(AppError::Unauthorized),
        StatusCode::FORBIDDEN => return Err(AppError::Forbidden),
        StatusCode::NOT_FOUND => return Err(AppError::NotFound),
        StatusCode::TOO_MANY_REQUESTS => return Err(AppError::RateLimit),
        s if s.is_server_error() || s == StatusCode::REQUEST_TIMEOUT => {
            return Err(AppError::Network);
        }
        _ => return Err(AppError::InvalidResponse),
    }
    if response.content_length().is_some_and(|n| n > limit as u64) {
        return Err(AppError::ImageTooLarge);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| AppError::Network)? {
        if chunk.len() > limit - bytes.len() {
            return Err(AppError::ImageTooLarge);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn data_url(bytes: &[u8]) -> Result<String> {
    if bytes.len() > MAX_PREVIEW_BYTES {
        return Err(AppError::ImageTooLarge);
    }
    // Check the actual bytes. User-controlled names and MIME types can be misleading.
    let kind = match imagesize::image_type(bytes) {
        Ok(ImageType::Jpeg) => "jpeg",
        Ok(ImageType::Png) => "png",
        Ok(ImageType::Webp) => "webp",
        Ok(ImageType::Gif) => "gif",
        _ => return Err(AppError::UnsupportedImage),
    };
    let size = imagesize::blob_size(bytes).map_err(|_| AppError::UnsupportedImage)?;
    if size.width == 0 || size.height == 0 {
        return Err(AppError::UnsupportedImage);
    }
    if size.width.saturating_mul(size.height) > MAX_PREVIEW_PIXELS {
        return Err(AppError::ImageTooLarge);
    }
    Ok(format!(
        "data:image/{kind};base64,{}",
        STANDARD.encode(bytes)
    ))
}
